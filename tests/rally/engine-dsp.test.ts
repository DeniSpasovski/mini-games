import { describe, expect, test } from '@rstest/core';
import { ALL_CARS, getCar } from '../../src/games/rally/cars';
import type {
  CarDef,
  ExhaustDef,
} from '../../src/games/rally/cars/shared/types';
import {
  EngineDsp,
  engineDspConfig,
  type EngineDspConfig,
} from '../../src/games/rally/game/engine-dsp';

const SR = 48000;
/** Every car with a combustion engine: an electric one never plays this synth (its tones: electric-drive.test.ts). */
const ENGINE_CARS = ALL_CARS.filter((c) => !c.sound.motor);

/** Render `seconds` at a steady rpm / load; returns tip A + tip B (mono) after a 0.4 s settle. */
function render(
  cfg: EngineDspConfig,
  rpm: number,
  load: number,
  seconds = 0.6,
  opts: { cut?: number; vary?: number; dice?: number } = {},
): Float32Array {
  const dsp = new EngineDsp(cfg);
  if (opts.dice) dsp.rnd = opts.dice;
  dsp.set({ rpm, load, cut: opts.cut ?? 0, vary: opts.vary ?? 1, pitch: 1 });
  dsp.rpm = rpm;
  dsp.load = load;
  const settle = Math.round(0.4 * SR);
  const total = settle + Math.round(seconds * SR);
  const a = new Float32Array(128);
  const b = new Float32Array(128);
  const bay = new Float32Array(128);
  const out = new Float32Array(total - settle);
  for (let i = 0; i < total; i += 128) {
    dsp.process(a, b, bay, 128);
    for (let k = 0; k < 128; k++) {
      const j = i + k - settle;
      if (j >= 0 && j < out.length) out[j] = a[k] + b[k];
    }
  }
  return out;
}

const rms = (x: Float32Array): number =>
  Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

/** Goertzel power at f (Hz). */
function power(x: Float32Array, f: number): number {
  const w = (2 * Math.PI * f) / SR;
  const c = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < x.length; i++) {
    const s0 = x[i] + c * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return s1 * s1 + s2 * s2 - c * s1 * s2;
}

/** Share of the energy in the cycle harmonics (rpm / 120) that falls between the firing orders. */
function offOrder(x: Float32Array, rpm: number, cylinders: number): number {
  let off = 0;
  let all = 0;
  for (let k = 1; k <= 48; k++) {
    const p = power(x, (k * rpm) / 120);
    all += p;
    if (k % cylinders) off += p;
  }
  return off / all;
}

/** Share of the energy above `hz` (cycle harmonics up to 8 kHz). */
function highShare(x: Float32Array, rpm: number, hz: number): number {
  let hi = 0;
  let all = 0;
  for (let f = rpm / 120; f < 8000; f += rpm / 120) {
    const p = power(x, f);
    all += p;
    if (f > hz) hi += p;
  }
  return hi / all;
}

const withPipes = (car: CarDef, pipes: Partial<ExhaustDef>): CarDef => ({
  ...car,
  sound: { ...car.sound, pipes: { ...car.sound.pipes, ...pipes } },
});

describe('engine dsp', () => {
  test('the same car renders the same samples', () => {
    const cfg = engineDspConfig(getCar('skoda_rally'), SR);
    expect(render(cfg, 5000, 1, 0.2)).toEqual(render(cfg, 5000, 1, 0.2));
  });

  test('the class runs from its own source (the worklet module is built from EngineDsp.toString())', () => {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const Dsp = new Function(
      `return (${EngineDsp.toString()});`,
    )() as typeof EngineDsp;
    // The Fiat is the air-cooled one (`clatter`).
    for (const [id, load] of [
      ['audi_rs6', 1],
      ['audi_rs6', 0],
      ['pezetka', 1],
    ] as const) {
      const cfg = engineDspConfig(getCar(id), SR);
      const out = [new EngineDsp(cfg), new Dsp(cfg)].map((d) => {
        d.set({ rpm: 4000, load, cut: 0, vary: 1, pitch: 1 });
        const x = new Float32Array(128);
        const y = new Float32Array(128);
        const z = new Float32Array(128);
        for (let i = 0; i < 80; i++) d.process(x, y, z, 128);
        return [...x, ...y, ...z];
      });
      expect(out[1]).toEqual(out[0]);
    }
  });

  test('the revs climb evenly between two slow updates (a step at each is heard as separate notes)', () => {
    const d = new EngineDsp(engineDspConfig(getCar('subie_22b'), SR));
    const x = new Float32Array(128);
    const at: number[] = [];
    // 12 updates a second, 200 rpm apart.
    for (let i = 0; i < 345; i++) {
      const rpm = 4000 + 200 * Math.floor((i * 128) / SR / (1 / 12));
      if (rpm !== d.rpmTo) d.set({ rpm, load: 1, cut: 0, vary: 1, pitch: 1 });
      d.process(x, x, x, 128);
      if (i > 100) at.push(d.rpm);
    }
    const steps = at.slice(1).map((v, i) => v - at[i]);
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(3 * ((200 * 12 * 128) / SR));
  });

  test('every car renders a sane level, louder on load than on the overrun', () => {
    for (const car of ENGINE_CARS) {
      const cfg = engineDspConfig(car, SR);
      const rpm = car.physics.engine.redlineRpm * 0.7;
      const on = rms(render(cfg, rpm, 1, 0.3));
      const off = rms(render(cfg, rpm, 0, 0.3));
      expect(on, car.id).toBeGreaterThan(0.03);
      expect(on, car.id).toBeLessThan(0.8);
      expect(off, car.id).toBeLessThan(on * 0.6);
    }
  });

  // Idle must not be noise over a rumble (a "scraping" engine), full load more than one low harmonic (the rasp). Exhaust + engine bay as the game mixes them (bay at the idle / load lift of audio.ts).
  test('idle is engine, not noise; full load is more than a low hum', () => {
    const share = (x: Float32Array, hz: number) => {
      // RBJ high-pass, Q 0.7: energy above `hz` over all.
      const w = (2 * Math.PI * hz) / SR;
      const al = Math.sin(w) / 1.4;
      const c = Math.cos(w);
      const a0 = 1 + al;
      const [b0, b1, b2, a1, a2] = [
        (1 + c) / 2 / a0,
        -(1 + c) / a0,
        (1 + c) / 2 / a0,
        (-2 * c) / a0,
        (1 - al) / a0,
      ];
      let x1 = 0;
      let x2 = 0;
      let y1 = 0;
      let y2 = 0;
      let hi = 0;
      let all = 0;
      for (const v of x) {
        const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = v;
        y2 = y1;
        y1 = y;
        hi += y * y;
        all += v * v;
      }
      return hi / all;
    };
    const mix = (
      cfg: EngineDspConfig,
      rpm: number,
      load: number,
      vary: number,
      bay: number,
    ) => {
      const dsp = new EngineDsp(cfg);
      dsp.set({ rpm, load, cut: 0, vary, pitch: 1 });
      dsp.rpm = rpm;
      dsp.load = load;
      const a = new Float32Array(128);
      const b = new Float32Array(128);
      const z = new Float32Array(128);
      const out = new Float32Array(Math.round(0.8 * SR));
      for (let i = -Math.round(0.3 * SR); i < out.length; i += 128) {
        dsp.process(a, b, z, 128);
        for (let k = 0; k < 128; k++)
          if (i + k >= 0 && i + k < out.length)
            out[i + k] = a[k] + b[k] + bay * z[k];
      }
      return out;
    };
    for (const car of ENGINE_CARS) {
      const cfg = engineDspConfig(car, SR);
      const e = car.physics.engine;
      const idle = mix(cfg, e.idleRpm, 0, 2, 2);
      expect(share(idle, 4000), `${car.id} idle hiss`).toBeLessThan(0.02);
      const full = mix(cfg, e.redlineRpm * 0.75, 1, 1, 1);
      // Soft, rounded pulses land near 1%; a heavily silenced turbo boxer sits near 3%.
      expect(share(full, 800), `${car.id} full-load bite`).toBeGreaterThan(
        0.02,
      );
    }
  });

  test('off the throttle no car is a near-pure tone, nor a hiss', () => {
    let sum = 0;
    let count = 0;
    for (const car of ENGINE_CARS) {
      const cfg = engineDspConfig(car, SR);
      let tone = 0;
      const at = [0.55, 0.65, 0.75];
      for (const share of at) {
        const rpm = car.physics.engine.redlineRpm * share;
        const x = render(cfg, rpm, 0);
        // A gear change (ignition cut) on a closed throttle changes nothing: no spark was firing.
        const shift = rms(render(cfg, rpm, 0, 0.6, { cut: 0.9 })) / rms(x);
        expect(Math.abs(Math.log2(shift)), `${car.id} shift`).toBeLessThan(0.2);
        // Loudest partial over all of them, weighted towards 1 kHz like the ear.
        let top = 0;
        let all = 0;
        for (let f = rpm / 120; f < 4000; f += rpm / 120) {
          const p = power(x, f) * (f / (500 + f)) ** 4;
          top = Math.max(top, p);
          all += p;
        }
        tone += top / all / at.length;
        expect(highShare(x, rpm, 3000), `${car.id} hiss`).toBeLessThan(0.02);
      }
      expect(tone, car.id).toBeLessThan(0.5);
      sum += tone;
      count++;
    }
    expect(sum / count).toBeLessThan(0.36);
  });

  test('an ignition cut skips firings', () => {
    const cfg = engineDspConfig(getCar('skoda_rally'), SR);
    expect(rms(render(cfg, 5000, 1, 0.3, { cut: 1 }))).toBeLessThan(
      rms(render(cfg, 5000, 1, 0.3)) * 0.4,
    );
  });

  test('the tail pipe length moves the resonances', () => {
    const car = getCar('peugeot_206');
    const a = render(
      engineDspConfig(withPipes(car, { tail: 1.2 }), SR),
      4800,
      1,
    );
    const b = render(
      engineDspConfig(withPipes(car, { tail: 3.6 }), SR),
      4800,
      1,
    );
    let diff = 0;
    for (let k = 1; k <= 40; k++) {
      const f = (k * 4800) / 120;
      diff += Math.abs(
        Math.log10(power(a, f) + 1e-9) - Math.log10(power(b, f) + 1e-9),
      );
    }
    expect(diff / 40).toBeGreaterThan(0.15);
  });

  test('full throttle is engine notes, not noise (heard as static / a vacuum cleaner)', () => {
    // The same drive with other dice: what does not repeat is noise. Up to ~4 kHz (averages of 6 samples), weighted to the
    // highs like the ear (their difference). A hissing engine sits at 0.8-0.95.
    for (const car of ENGINE_CARS) {
      const cfg = engineDspConfig(car, SR);
      for (const at of [0.6, 0.8, 0.95]) {
        const rpm = car.physics.engine.redlineRpm * at;
        const takes = [11, 222, 3333].map((dice) => {
          const x = render(cfg, rpm, 1, 0.3, { dice });
          const y = new Float32Array(Math.floor(x.length / 6));
          for (let i = 0; i < y.length * 6; i++) y[Math.floor(i / 6)] += x[i];
          return y.map((v, i) => v - (i ? y[i - 1] : 0));
        });
        let all = 0;
        let random = 0;
        for (let i = 0; i < takes[0].length; i++) {
          const mean = (takes[0][i] + takes[1][i] + takes[2][i]) / 3;
          for (const x of takes) {
            all += x[i] ** 2 / 3;
            random += (x[i] - mean) ** 2 / 2;
          }
        }
        expect(random / all, `${car.id} at ${at}`).toBeLessThan(0.45);
      }
    }
  });

  test('an in-line four sings its firing note, not the octave over it', () => {
    for (const car of ENGINE_CARS.filter((c) => c.sound.layout === 'i4')) {
      const cfg = engineDspConfig(car, SR);
      const at = [0.45, 0.55, 0.7, 0.8, 0.94];
      let db = 0;
      for (const share of at) {
        const rpm = car.physics.engine.redlineRpm * share;
        const x = render(cfg, rpm, 1);
        db +=
          (10 * Math.log10(power(x, rpm / 30) / power(x, rpm / 15))) /
          at.length;
      }
      expect(db, car.id).toBeGreaterThan(3.5);
    }
  });

  test('a V8 with a crossover burbles a little at all revs, but its firing note leads (not a race V8 on dual pipes)', () => {
    const cfg = engineDspConfig(getCar('audi_rs6'), SR);
    const at = [0.6, 0.7, 0.8, 0.9, 0.96];
    let low = 0;
    let octave = 0;
    for (const rev of at) {
      const rpm = 6800 * rev;
      const x = render(cfg, rpm, 1);
      const note = (order: number) => power(x, (rpm * order) / 120);
      let under = 0;
      for (let k = 1; k < 8; k++) under += note(k);
      const share = under / (under + note(8) + note(16) + note(24));
      expect(share, `at ${rpm}`).toBeLessThan(0.45);
      low += share / at.length;
      octave += (10 * Math.log10(note(8) / note(16))) / at.length;
    }
    // Two road cars measured from the cabin: about 15-35% at full throttle.
    expect(low).toBeGreaterThan(0.15);
    expect(low).toBeLessThan(0.35);
    expect(octave).toBeGreaterThan(4);
  });

  test('two exhausts keep the deep note of one bank (equal ones cancel it: an octave too high)', () => {
    // Flat-plane race V8 on board, measured: one bank's firing note leads, both banks' note is 4-12 dB under it.
    const cfg = engineDspConfig(getCar('bimmer_gt2'), SR);
    let db = 0;
    const at = [5800, 6400, 7000, 7600];
    for (const rpm of at) {
      const x = render(cfg, rpm, 1);
      db +=
        (10 * Math.log10(power(x, rpm / 30) / power(x, rpm / 15))) / at.length;
    }
    expect(db).toBeGreaterThan(3);
  });

  test('the rasp bursts with each firing instead of hissing under the engine (heard as static)', () => {
    // Share of the jet noise's energy in the quieter half of the engine cycle: steady noise 0.5, a burst per firing ~0.05.
    let sum = 0;
    for (const car of ENGINE_CARS) {
      const cfg = engineDspConfig(car, SR);
      const rpm = car.physics.engine.redlineRpm * 0.75;
      const all = render(cfg, rpm, 1, 0.3);
      const pulses = render({ ...cfg, jet: 0 }, rpm, 1, 0.3);
      const cycle = (SR * 120) / rpm;
      const bins = new Float64Array(96);
      for (let i = 0; i < all.length; i++)
        bins[Math.floor(((i % cycle) / cycle) * 96)] +=
          (all[i] - pulses[i]) ** 2;
      const sorted = Array.from(bins).sort((a, b) => a - b);
      const total = sorted.reduce((a, b) => a + b);
      const quiet = sorted.slice(0, 48).reduce((a, b) => a + b) / total;
      expect(quiet, car.id).toBeLessThan(0.25);
      sum += quiet;
    }
    expect(sum / ENGINE_CARS.length).toBeLessThan(0.12);
  });

  test('a turbine smooths the pulses: less top end than the same engine without', () => {
    // Pulses only: the jet noise at the tip is set as a share of each config's power, turbine or not.
    const car = getCar('subie_22b');
    const turbo = render(
      { ...engineDspConfig(car, SR), jet: 0 },
      4800,
      1,
      0.6,
      { vary: 0 },
    );
    const na = render(
      {
        ...engineDspConfig(
          { ...car, sound: { ...car.sound, turbo: undefined } },
          SR,
        ),
        jet: 0,
      },
      4800,
      1,
      0.6,
      { vary: 0 },
    );
    expect(highShare(turbo, 4800, 1500)).toBeLessThan(
      highShare(na, 4800, 1500) * 0.8,
    );
  });

  test('a true dual cross-plane V8 burbles more than one with merged banks (Mustang vs RS6 exhaust)', () => {
    const car = getCar('ford_gt3');
    const dual = render(engineDspConfig(car, SR), 4800, 1, 0.6, { vary: 0 });
    const merged = render(
      engineDspConfig(withPipes(car, { layout: 'xpipe' }), SR),
      4800,
      1,
      0.6,
      { vary: 0 },
    );
    const sum = (x: Float32Array) => offOrder(x, 4800, 8);
    expect(sum(dual)).toBeGreaterThan(sum(merged) * 1.1);
    // The RS6 (hot-V turbos into a crossover, heavy silencer) is the smoother of the two real cars.
    const rs6 = render(engineDspConfig(getCar('audi_rs6'), SR), 4800, 1, 0.6, {
      vary: 0,
    });
    expect(sum(rs6)).toBeLessThan(sum(dual));
  });
});
