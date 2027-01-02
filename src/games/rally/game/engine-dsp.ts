import { Rng } from '../../../shared/rng';
import type { CarDef } from '../cars/shared/types';
import { firing } from './engine-sound';

/**
 * The engine as an exhaust and intake model, run sample by sample in an AudioWorklet (game/audio.ts; DOM-free, so
 * tests render it in node):
 *  - every firing is its own pressure pulse (a steep blow-down front, its decay, a rarefaction and a burst of combustion
 *    noise; the steep front carries the upper harmonics, the decay the body), with
 *    cycle-to-cycle variation of level, timing and shape (seeded per car) and per-cylinder offsets (`roughness`);
 *    on load the pulses are sharp and loud, on a closed throttle weak, two-way and uneven (`overrun()`); an ignition
 *    cut skips firings
 *  - per bank: header primaries and a tail pipe as waveguides (round trip 2L / c of hot gas, a lossy reflection at
 *    the collector and the open end) = the pipe resonances that make each car's tone; a turbine smooths the pulses
 *    of a turbo car; banks meet in one pipe, an X-pipe or stay true dual (two tips, two outputs,
 *    the second a longer run away: `tipLag`)
 *  - a silencer: a chamber (notches) plus absorption (low-pass), then the jet noise of the gas leaving the tip (pulsed
 *    by the flow, after any turbine or silencer: a trace; the rasp is the pulses' steep fronts) and radiation off the tip
 *  - intake: suction pulses at each intake valve through the runner and the airbox resonance, induction hiss and
 *    valve-train ticks, and the bare valve gear and fan of an air-cooled engine (the engine bay output)
 * Outputs: exhaust tip A, exhaust tip B (the same pipe twice on a single system), engine bay.
 */

/** Speed of sound in the hot gas (m/s): ~600 at the ports, ~480 down the tail pipe. */
const C_HEADER = 600;
const C_TAIL = 480;

/** Everything EngineDsp needs, as plain data (cloned into the worklet). Times in seconds, angles in crank degrees. */
export interface EngineDspConfig {
  sampleRate: number;
  /** Per cylinder: firing angle in the 720° cycle, bank, extra delay to its collector (s, unequal headers). */
  angles: number[];
  banks: number[];
  headerDelay: number[];
  /** Per cylinder: static level and timing offsets (seeded `roughness`). */
  cylGain: number[];
  cylShift: number[];
  /** Per cylinder: level offset on a closed throttle (-1..1, evenly spread, seeded order). */
  cylOverrun: number[];
  /** Pulse length (deg): bigger cylinders blow down longer and softer. Front steepness (ms, scaled by load). */
  pulseDeg: number;
  attack: number;
  /** Exhaust pulses on load: how much longer than `pulseDeg` (1 = not). */
  stretch: number;
  /** Strength of the header and the tail-pipe echo (1 = full). */
  echo: [number, number];
  /** Cycle-to-cycle variation (0..1); main thread scales it up at idle. */
  jitter: number;
  seed: number;
  /** Round trips: header primaries, each bank's tail pipe; share of each bank sent into the other (0 dual .. 0.5 one pipe). */
  headerTrip: number;
  tailTrip: number[];
  cross: number;
  /** How much later bank B's sound leaves its tip (s). With equal runs two even banks cancel each other's (deep) note. */
  tipLag: number;
  /** 0 open .. 1 heavy road silencer; 0 = no turbine .. 1 = the exhaust drives a turbine. */
  muffler: number;
  turbine: number;
  /** Exhaust openness (combustion rasp) and induction level, 0..1; airbox resonance (Hz). */
  rasp: number;
  /** How much one firing differs from the next, x the usual (1). */
  loose: number;
  /** The jet noise's power, x the usual (1). */
  gasRush: number;
  intake: number;
  airbox: number;
  /** Bare valve gear and cooling fan of an air-cooled engine, 0 = none (`CarSoundDef.clatter`). */
  clatter: number;
  /** Jet noise gain at full load and `jetRpm` (set by engineDspConfig() from a short render, see jetGain()); it grows
   * with the rpm (gas speed). */
  jet: number;
  jetRpm: number;
}

/** Per frame from the main thread: targets the DSP eases to. */
export interface EngineDspInput {
  rpm: number;
  /** 0 overrun .. 1 full load. */
  load: number;
  /** Chance a firing is skipped (shift cut, rev limiter, misfire). */
  cut: number;
  /** Cycle-to-cycle variation multiplier (idle, a tired engine). */
  vary: number;
  /** Doppler factor on the engine speed. */
  pitch: number;
}

/**
 * Self-contained on purpose: audio.ts turns this class into the worklet's source with toString(), so it reads nothing
 * outside itself (no imports, module constants or helpers) and avoids syntax a build could rewrite into helpers
 * (class fields, destructuring, spread, for-of).
 */
export class EngineDsp {
  declare sr: number;
  declare rnd: number;
  declare tRpm: number;
  declare tLoad: number;
  declare cut: number;
  declare vary: number;
  declare pitch: number;
  // The revs glide from one update to the next over the time between two: left (samples), step per sample, samples since.
  declare glide: number;
  declare dRpm: number;
  declare dPitch: number;
  declare since: number;
  declare rpmTo: number;
  declare pitchTo: number;
  declare rpm: number;
  declare load: number;
  declare kRpm: number;
  declare kLoad: number;
  declare phase: number;
  declare cycle: number;
  declare next: number;
  declare nextAt: number;
  declare evA: Float64Array;
  declare evKind: Int8Array;
  declare evCyl: Int8Array;
  declare nev: number;
  declare cfg: EngineDspConfig;
  // Active pulses (a small pool): time since start (samples), rise (samples), level, noise share, kind, bank.
  declare np: number;
  declare pT: Float32Array;
  declare pTau: Float32Array;
  declare pAtk: Float32Array;
  declare pAmp: Float32Array;
  declare pNoise: Float32Array;
  declare pKind: Int8Array;
  declare pBank: Int8Array;
  // Waveguides: one ring per bank and stage, shared write index.
  declare mask: number;
  declare w: number;
  declare hBuf: Float32Array[];
  declare tBuf: Float32Array[];
  declare cBuf: Float32Array[];
  declare dh: number;
  declare dt: number[];
  declare dc: number;
  declare rh: number;
  declare rt: number;
  declare aLoss: number;
  declare aTurb: number;
  declare aMuf: number;
  declare st: Float64Array;
  declare iBuf: Float32Array;
  declare di: number;
  declare bq: Float64Array;
  declare aHiss: number;
  declare aHissHi: number;
  declare aBay: number;
  declare aFlow: number;
  declare aJet: number;
  declare aJetLo: number;
  // Tip B hears its bank later (longer pipe run): its delay line and lag (samples; 0 = one pipe).
  declare oBuf: Float32Array;
  declare lagB: number;

  constructor(cfg: EngineDspConfig) {
    const sr = cfg.sampleRate;
    this.cfg = cfg;
    this.sr = sr;
    this.rnd = cfg.seed | 0 || 1;
    this.tRpm = 0;
    this.tLoad = 0;
    this.cut = 0;
    this.vary = 1;
    this.pitch = 1;
    this.glide = 0;
    this.dRpm = 0;
    this.dPitch = 0;
    this.since = 0;
    this.rpmTo = 0;
    this.pitchTo = 1;
    this.rpm = 0;
    this.load = 0;
    this.kRpm = 1 - Math.exp(-1 / (0.015 * sr));
    this.kLoad = 1 - Math.exp(-1 / (0.03 * sr));
    // Events per 720° cycle: firing (0), intake valve opening ~20° past the overlap TDC (1), and the valve train's
    // ticks as the exhaust valve opens / the intake valve closes (2).
    const n = cfg.angles.length;
    const ev: number[][] = [];
    const wrap = (a: number) => ((a % 720) + 720) % 720;
    for (let i = 0; i < n; i++) {
      ev.push([wrap(cfg.angles[i] + cfg.cylShift[i]), 0, i]);
      ev.push([wrap(cfg.angles[i] + 380), 1, i]);
      ev.push([wrap(cfg.angles[i] + 140), 2, i]);
      ev.push([wrap(cfg.angles[i] + 570), 2, i]);
    }
    ev.sort((a, b) => a[0] - b[0]);
    this.nev = ev.length;
    this.evA = new Float64Array(this.nev);
    this.evKind = new Int8Array(this.nev);
    this.evCyl = new Int8Array(this.nev);
    for (let i = 0; i < this.nev; i++) {
      this.evA[i] = ev[i][0];
      this.evKind[i] = ev[i][1];
      this.evCyl[i] = ev[i][2];
    }
    this.phase = 0;
    this.cycle = 0;
    this.next = 0;
    this.nextAt = this.evA[0];
    const P = 64;
    this.np = 0;
    this.pT = new Float32Array(P);
    this.pTau = new Float32Array(P);
    this.pAtk = new Float32Array(P);
    this.pAmp = new Float32Array(P);
    this.pNoise = new Float32Array(P);
    this.pKind = new Int8Array(P);
    this.pBank = new Int8Array(P);
    // Delay lines long enough for a 6 m tail pipe (25 ms) at 96 kHz.
    let size = 1;
    while (size < 0.05 * sr) size *= 2;
    this.mask = size - 1;
    this.w = 0;
    this.hBuf = [new Float32Array(size), new Float32Array(size)];
    this.tBuf = [new Float32Array(size), new Float32Array(size)];
    this.cBuf = [new Float32Array(size), new Float32Array(size)];
    this.dh = Math.max(1, Math.round(cfg.headerTrip * sr));
    this.dt = [
      Math.max(1, Math.round(cfg.tailTrip[0] * sr)),
      Math.max(1, Math.round(cfg.tailTrip[1] * sr)),
    ];
    // Silencer chamber: ~0.45 m expansion box = notches every ~530 Hz.
    this.dc = Math.max(1, Math.round((0.9 / 480) * sr));
    // Reflections (negative: an area jump / open end): the collector, then the tip (a silencer soaks part of it up).
    this.rh = -0.42 * cfg.echo[0];
    this.rt = -0.5 * (1 - 0.45 * cfg.muffler) * cfg.echo[1];
    const onePole = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / sr);
    this.aLoss = onePole(3200);
    this.aTurb = onePole(1100);
    this.aMuf = onePole(500 + 5200 * Math.pow(1 - cfg.muffler, 1.5));
    this.aHiss = onePole(1800);
    this.aHissHi = onePole(5000);
    // Filter states: per bank (stride 12) header loss, turbine, tail loss, muffler 1, muffler 2, radiation prev, dc x, dc y,
    // flow envelope, jet noise band (two low-poles over a high one);
    // [24, 25] the engine bay's dc block, [26] the induction hiss high-pass, [27] the bay's direct path low-pass,
    // [28] the hiss low-pass, [29-31] the bare valve gear and fan (high- and low-pass).
    this.st = new Float64Array(32);
    this.aBay = onePole(1400);
    this.aFlow = onePole(700);
    // The rasp band: ~450 Hz - 2.6 kHz (a broadband hiss would sit over the engine instead of in it).
    this.aJet = onePole(2600);
    this.aJetLo = onePole(450);
    this.oBuf = new Float32Array(size);
    this.lagB = Math.round(cfg.tipLag * sr);
    // Intake runner (~0.3 m, open both ends) and the airbox resonance (2-pole band-pass, RBJ).
    this.iBuf = new Float32Array(size);
    this.di = Math.max(1, Math.round((0.6 / 343) * sr));
    const w0 = (2 * Math.PI * cfg.airbox) / sr;
    const alpha = Math.sin(w0) / (2 * 2.5);
    const a0 = 1 + alpha;
    this.bq = new Float64Array([
      alpha / a0,
      0,
      -alpha / a0,
      (-2 * Math.cos(w0)) / a0,
      (1 - alpha) / a0,
      0,
      0,
      0,
      0,
    ]);
  }

  set(p: EngineDspInput): void {
    // One update a frame: a jump at each would turn a pull into a row of separate notes at a low frame rate.
    const n = Math.min(this.since, 0.1 * this.sr);
    this.since = 0;
    this.glide = n;
    this.rpmTo = p.rpm;
    this.pitchTo = p.pitch;
    if (n > 0) {
      this.dRpm = (p.rpm - this.tRpm) / n;
      this.dPitch = (p.pitch - this.pitch) / n;
    } else {
      this.tRpm = p.rpm;
      this.pitch = p.pitch;
    }
    this.tLoad = p.load;
    this.cut = p.cut;
    this.vary = p.vary;
  }

  /** Uniform 0..1 (xorshift32). */
  rand(): number {
    let s = this.rnd;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.rnd = s;
    return (s >>> 0) / 4294967296;
  }

  /** Roughly unit-variance noise (sum of three uniforms). */
  gauss(): number {
    return (this.rand() + this.rand() + this.rand() - 1.5) * 2;
  }

  /** Start a pulse `late` samples ago (sub-sample timing), after `delay` samples. */
  spawn(
    kind: number,
    bank: number,
    amp: number,
    tau: number,
    noise: number,
    late: number,
    delay: number,
    attack: number,
  ): void {
    if (this.np >= this.pT.length) return;
    const i = this.np++;
    this.pKind[i] = kind;
    this.pBank[i] = bank;
    this.pAmp[i] = amp;
    this.pTau[i] = Math.max(1, tau);
    this.pAtk[i] = Math.max(0.5, attack);
    this.pNoise[i] = noise;
    this.pT[i] = late - delay;
  }

  /**
   * 0..1 how much of a closed-throttle overrun this is: gone by a third of throttle and at idle speed. The cylinder is
   * under vacuum as its exhaust valve opens, so the gas first rushes back in, then is pumped out: a two-way pulse with
   * little of the firing note left in it. Cylinders fill unevenly, and now and then leftover fuel burns late (the
   * burble). One soft pulse per firing instead would leave a near-pure tone at the firing rate.
   */
  overrun(): number {
    const closed = Math.max(0, 1 - 3 * this.load);
    const speed = this.rpm / this.cfg.jetRpm;
    return closed * Math.min(1, Math.max(0, (speed - 0.3) / 0.3));
  }

  trigger(kind: number, cyl: number, late: number): void {
    const cfg = this.cfg;
    const rpm = Math.max(300, this.rpm);
    const load = this.load;
    const v = this.vary * cfg.jitter;
    // Crank degrees -> samples at this speed.
    const degS = this.sr / (rpm * 6);
    const over = this.overrun();
    // Blow-down length: crank degrees at speed, but at most a few ms (the gas empties in its own time at idle). Long pulses
    // put the weight on the lowest firing note (short ones sound an octave high); an overrun's gas rush is over sooner.
    const tau =
      Math.min(cfg.pulseDeg * degS, 0.0055 * cfg.attack * this.sr) *
      (1 - 0.56 * over);
    // The blow-down front steepens with the pressure (load; the rasp is this edge, not noise): ~0.2 ms flat out, ~1.2 ms at idle, ~0.5 ms on the overrun; bigger
    // cylinders a little slower. Independent of rpm, so a low idle still has its bark.
    const attack =
      cfg.attack * (0.17 + 1.03 * (1 - load) - 0.7 * over) * 0.001 * this.sr;
    if (kind === 0) {
      const bank = cfg.banks[cyl];
      const delay =
        (cfg.headerDelay[cyl] + 0.002) * this.sr +
        this.gauss() * v * 0.4 * cfg.loose * degS;
      if (this.rand() < this.cut * (1 - over)) {
        // No spark: the piston only pumps the charge out, a soft dull pulse (an overrun pumps already).
        this.spawn(
          0,
          bank,
          0.16 * cfg.cylGain[cyl],
          tau * 1.7,
          0,
          late,
          delay,
          attack * 3,
        );
        return;
      }
      // Cycle-to-cycle variation of a real engine: a few % at load, ~10% at a rough idle.
      let amp =
        cfg.cylGain[cyl] *
        (0.22 + 0.78 * load) *
        Math.max(
          0.4,
          1 + this.gauss() * (0.03 + 0.06 * v) * Math.sqrt(cfg.loose),
        );
      const shape =
        (1.3 - 0.4 * load) *
        (1 + (cfg.stretch - 1) * load) *
        Math.max(0.6, 1 + this.gauss() * 0.06 * v * cfg.loose);
      const noise =
        (0.01 + 0.09 * cfg.rasp * load) *
        (1 + 0.4 * Math.abs(this.gauss()) * v);
      let lag = 0;
      if (over > 0) {
        // The two-way pulse is louder than one soft one: held to about its level (within ~2 dB as the throttle opens).
        amp *= 1 - 0.75 * over * (1 - 3 * load);
        amp *= 1 + 0.5 * over * cfg.cylOverrun[cyl];
        if (this.rand() < 0.2 * over) amp *= 2;
        lag = 0.3 * tau * over;
        this.spawn(0, bank, -1.3 * over * amp, tau, 0, late, delay, attack);
      }
      this.spawn(0, bank, amp, tau * shape, noise, late, delay + lag, attack);
    } else if (kind === 1) {
      const amp = cfg.intake * (0.12 + 0.88 * load) * (1 + 0.1 * this.gauss());
      this.spawn(1, 0, amp, tau * 1.8, 0, late, 0, 0);
    } else {
      const amp = 0.005 * (0.3 + rpm / 8000) * (1 + 0.3 * this.gauss());
      this.spawn(2, 0, amp, 0.0004 * this.sr, 1, late, 0, 0);
    }
  }

  /** Render n samples: exhaust tip A, tip B, engine bay. */
  process(
    outA: Float32Array,
    outB: Float32Array,
    outBay: Float32Array,
    n: number,
  ): void {
    const cfg = this.cfg;
    const sr = this.sr;
    const mask = this.mask;
    const st = this.st;
    const bq = this.bq;
    const T = cfg.turbine;
    const m = cfg.cross;
    const km = 0.55 * cfg.muffler;
    const outGain = 0.78 * (1 - 0.4 * cfg.muffler);
    const jet = cfg.jet * this.load * Math.min(1, this.rpm / cfg.jetRpm);
    this.since += n;
    for (let i = 0; i < n; i++) {
      if (this.glide > 0) {
        this.glide--;
        this.tRpm += this.dRpm;
        this.pitch += this.dPitch;
        if (this.glide <= 0) {
          this.tRpm = this.rpmTo;
          this.pitch = this.pitchTo;
        }
      }
      this.rpm += (this.tRpm - this.rpm) * this.kRpm;
      this.load += (this.tLoad - this.load) * this.kLoad;
      const dphi = (this.rpm * 6 * this.pitch) / sr;
      this.phase += dphi;
      while (dphi > 0 && this.phase >= this.nextAt) {
        const k = this.next;
        this.trigger(
          this.evKind[k],
          this.evCyl[k],
          (this.phase - this.nextAt) / dphi,
        );
        this.next = k + 1;
        if (this.next >= this.nev) {
          this.next = 0;
          this.cycle += 720;
        }
        this.nextAt = this.cycle + this.evA[this.next];
      }
      if (this.phase > 72000) {
        this.phase -= 72000;
        this.cycle -= 72000;
        this.nextAt -= 72000;
      }

      // Pulses.
      let e0 = 0;
      let e1 = 0;
      let bay = 0;
      let tick = 0;
      for (let p = 0; p < this.np;) {
        const t = this.pT[p];
        this.pT[p] = t + 1;
        if (t < 0) {
          p++;
          continue;
        }
        const x = t / this.pTau[p];
        const kind = this.pKind[p];
        let end: boolean;
        if (kind === 0) {
          // Steep front (attack), exponential decay over the blow-down, then the rarefaction.
          const r = (x - 2.2) / 1.6;
          const decay = Math.exp(-x);
          const v =
            this.pAmp[p] *
            ((1 - Math.exp(-t / this.pAtk[p])) * decay * 1.6 -
              (r > 0 ? 0.3 * r * Math.exp(1 - r) : 0) +
              this.pNoise[p] * (this.rand() * 2 - 1) * Math.exp(-2 * x));
          if (this.pBank[p] === 0) e0 += v;
          else e1 += v;
          end = x > 12.5;
        } else if (kind === 1) {
          // Suction as the valve opens, the runner's rebound after it, and the rush of air (the induction roar).
          const r = (x - 2) / 1.5;
          bay -=
            this.pAmp[p] *
            (x * Math.exp(1 - x) -
              (r > 0 ? 0.6 * r * Math.exp(1 - r) : 0) -
              0.45 * (this.rand() * 2 - 1) * Math.exp(-x / 1.5));
          end = x > 12;
        } else {
          const v = this.pAmp[p] * (this.rand() * 2 - 1) * Math.exp(-x);
          bay += v;
          tick += v;
          end = x > 8;
        }
        if (end) {
          const l = --this.np;
          this.pT[p] = this.pT[l];
          this.pTau[p] = this.pTau[l];
          this.pAtk[p] = this.pAtk[l];
          this.pAmp[p] = this.pAmp[l];
          this.pNoise[p] = this.pNoise[l];
          this.pKind[p] = this.pKind[l];
          this.pBank[p] = this.pBank[l];
        } else p++;
      }

      // Exhaust per bank: header waveguide, turbine.
      const w = this.w;
      let y0 = 0;
      let y1 = 0;
      for (let b = 0; b < 2; b++) {
        const s = b * 12;
        const hb = this.hBuf[b];
        st[s] += (hb[(w - this.dh) & mask] - st[s]) * this.aLoss;
        let y = (b === 0 ? e0 : e1) + this.rh * st[s];
        hb[w] = y;
        if (T > 0) {
          st[s + 1] += (y - st[s + 1]) * this.aTurb;
          y += (st[s + 1] - y) * 0.6 * T;
        }
        if (b === 0) y0 = y;
        else y1 = y;
      }
      // Banks meet, then each tail pipe, silencer and tip.
      for (let b = 0; b < 2; b++) {
        const s = b * 12;
        const z = b === 0 ? (1 - m) * y0 + m * y1 : (1 - m) * y1 + m * y0;
        const tb = this.tBuf[b];
        st[s + 2] += (tb[(w - this.dt[b]) & mask] - st[s + 2]) * this.aLoss;
        const y = z + this.rt * st[s + 2];
        tb[w] = y;
        const cb = this.cBuf[b];
        cb[w] = y;
        const c = y - km * cb[(w - this.dc) & mask];
        st[s + 3] += (c - st[s + 3]) * this.aMuf;
        st[s + 4] += (st[s + 3] - st[s + 4]) * this.aMuf;
        // Jet noise at the tip: a burst with each pulse as the gas rushes out (the pipe's pressure, followed fast), on load.
        // A slow follower leaves a steady hiss under the engine that reads as static.
        st[s + 8] +=
          (Math.abs(z) * Math.sqrt(Math.abs(z)) - st[s + 8]) * this.aFlow;
        st[s + 9] +=
          ((this.rand() * 2 - 1) * st[s + 8] * jet - st[s + 9]) * this.aJet;
        st[s + 11] += (st[s + 9] - st[s + 11]) * this.aJet;
        st[s + 10] += (st[s + 11] - st[s + 10]) * this.aJetLo;
        const tip = st[s + 4] + st[s + 11] - st[s + 10];
        // Radiation off the tip (lifts the highs a little), then a DC block.
        const r = tip - 0.7 * st[s + 5];
        st[s + 5] = tip;
        const dcy = r - st[s + 6] + 0.997 * st[s + 7];
        st[s + 6] = r;
        st[s + 7] = dcy;
        const o = dcy * outGain;
        if (b === 0) outA[i] = o;
        else if (this.lagB === 0) outB[i] = o;
        else {
          this.oBuf[w] = 0.8 * o;
          outB[i] = this.oBuf[(w - this.lagB) & mask];
        }
      }

      // Intake: runner waveguide, airbox resonance, induction hiss (load x speed).
      const ib = this.iBuf;
      const ir = bay + 0.35 * ib[(w - this.di) & mask];
      ib[w] = ir;
      const yb =
        bq[0] * ir +
        bq[1] * bq[5] +
        bq[2] * bq[6] -
        bq[3] * bq[7] -
        bq[4] * bq[8];
      bq[6] = bq[5];
      bq[5] = ir;
      bq[8] = bq[7];
      bq[7] = yb;
      const hissIn =
        (this.rand() * 2 - 1) *
        this.load *
        cfg.intake *
        0.02 *
        (0.3 + this.rpm / 9000);
      st[26] += (hissIn - st[26]) * this.aHiss;
      st[28] += (hissIn - st[26] - st[28]) * this.aHissHi;
      // The pulses' noise and the valve ticks reach the bay muffled by the airbox and the bonnet.
      st[27] += (ir - st[27]) * this.aBay;
      const bx = 0.7 * yb + 0.3 * st[27];
      const by = bx - st[24] + 0.995 * st[25];
      st[24] = bx;
      st[25] = by;
      // Air-cooled: no water jacket or closed bay around the valve gear, and a fan blowing over the fins (flow ~ rpm squared).
      let bare = 0;
      if (cfg.clatter > 0) {
        const fan =
          (this.rand() * 2 - 1) * 0.07 * (this.rpm / 5000) * (this.rpm / 5000);
        const air = fan + 9 * tick;
        st[29] += (air - st[29]) * this.aJetLo;
        st[30] += (air - st[29] - st[30]) * this.aLoss;
        st[31] += (st[30] - st[31]) * this.aLoss;
        bare = cfg.clatter * (0.4 + 0.6 * this.load) * 1.3 * st[31];
      }
      outBay[i] = 0.8 * by + st[28] + bare;
      this.w = (w + 1) & mask;
    }
  }
}

/** The worklet config for a car (seeded: the same car always sounds the same). */
export function engineDspConfig(
  car: CarDef,
  sampleRate: number,
): EngineDspConfig {
  const cfg = pipeConfig(car, sampleRate);
  cfg.jet = jetGain(cfg, cfg.jetRpm);
  return cfg;
}

/**
 * The jet noise as a share of the tip's power at full load: up to 4% for an open race exhaust (more is heard as
 * static). Set from a render, since the pipe pressure that drives it differs ~3x between layouts (a dual
 * V8's separate banks vs one collector), which would hand all the rasp to the dual-pipe cars.
 */
function jetGain(cfg: EngineDspConfig, rpm: number): number {
  const power = (jet: number): number => {
    const dsp = new EngineDsp({ ...cfg, jet });
    dsp.set({ rpm, load: 1, cut: 0, vary: 1, pitch: 1 });
    dsp.rpm = rpm;
    dsp.load = 1;
    const n = 128;
    const a = new Float32Array(n);
    const b = new Float32Array(n);
    const bay = new Float32Array(n);
    const settle = Math.round(0.05 * cfg.sampleRate);
    const total = Math.round(0.2 * cfg.sampleRate);
    let sum = 0;
    for (let i = 0; i < total; i += n) {
      dsp.process(a, b, bay, n);
      if (i < settle) continue;
      for (let j = 0; j < n; j++) sum += (a[j] + b[j]) ** 2;
    }
    return sum;
  };
  // The jet's power per unit gain, measured loud (at gain 1 it is a hair over the engine's own, lost in the noise).
  const engine = power(0);
  const unit = Math.max(1e-12, (power(100) - engine) / 1e4);
  const share = 0.04 * cfg.gasRush * cfg.rasp * (1 - 0.6 * cfg.muffler);
  return Math.sqrt((share / (1 - share)) * (engine / unit));
}

/** The car's engine and pipes as DSP data (no jet noise yet). */
function pipeConfig(car: CarDef, sampleRate: number): EngineDspConfig {
  const s = car.sound;
  const f = firing(s.layout);
  const n = f.angles.length;
  // The car id goes into the seeds: two cars with the same engine size still get their own cylinders and jitter.
  let id = 0;
  for (let i = 0; i < car.id.length; i++)
    id = (id * 31 + car.id.charCodeAt(i)) | 0;
  const rng = new Rng((Math.round(s.displacement * 1000) + n * 7 + 1) ^ id);
  const rough = s.roughness ?? 0.05;
  const cylGain: number[] = [];
  const cylShift: number[] = [];
  const headerDelay: number[] = [];
  // No two cylinders blow alike, least of all through an open race exhaust: the notes between the firing orders (the
  // growl). Identical ones give a clean, high, synthetic note.
  // Fewer cylinders, less of it: a four with one weak pair sounds like a misfire.
  // A turbo evens a four out further: the recorded rally cars and WRX have next to nothing once or twice a cycle.
  const even = n === 4 && s.turbo ? 0.3 : 1;
  const uneven = (0.12 + 0.24 * s.exhaust) * Math.min(1, n / 8) * even;
  // Levels spread evenly over -1..1, then shuffled: every car gets the same amount of growl / burble.
  const spread = (): number[] => {
    const a = f.angles.map((_, i) => (2 * i) / Math.max(1, n - 1) - 1);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      const swap = a[i];
      a[i] = a[j];
      a[j] = swap;
    }
    return a;
  };
  const cylLoad = spread();
  const cylOverrun = spread();
  const p = s.pipes;
  // The V8 with a crossover (RS6) has its turbos on short manifolds of equal length.
  const unequal = p.layout === 'xpipe' ? 0 : 1;
  for (let i = 0; i < n; i++) {
    cylGain.push(1 + cylLoad[i] * (rough * 2 + uneven));
    cylShift.push((rng.next() - 0.5) * (rough * 20 + 10 * uneven));
    // Header primaries differ by up to ~0.3 m.
    headerDelay.push(
      (unequal * f.headers[i]) / 24000 + 0.0012 * uneven * rng.next(),
    );
  }
  // A flat-plane V8's banks are two even fours: with equal runs their deep note cancels, with very unequal ones the firing
  // note does. A cross-plane's banks are uneven already: a little less.
  const extra =
    p.layout === 'single' ? 0.06 : s.layout === 'v8flat' ? 0.25 : 0.2;
  // Pulse length on load and pipe echoes per layout, set on recordings of real cars (each note of the cycle against the
  // firing one). A four has one deep note, the firing: short pulses and strong echoes lift the octave over it. A boxer's
  // long echo lifts the once-a-cycle beat instead, a V8's chug. A small twin is thin and raspy. An open V8's firings
  // overlap: long pulses or echoes bury its firing note under the deep ones.
  const few = n <= 4;
  // A mild beat leaves the boxer's firing note bare: with every pulse alike it is a machine's tone. The recorded ones vary
  // from firing to firing, have softer fronts and more rush of gas between the pulses.
  const boxer = s.layout === 'flat4';
  const [stretch, echo]: [number, [number, number]] =
    n === 2
      ? [0.4, [0.1, 1.2]]
      : s.layout === 'flat4'
        ? [1.7, [0.2, 0.4]]
        : n === 4
          ? [1.7, [0.2, 0.8]]
          : s.layout === 'v8' && p.layout === 'dual'
            ? [0.35, [0.2, 0.4]]
            : s.layout === 'v8flat'
              ? [0.5, [0.3, 0.5]]
              : [1, [1, 1]];
  // Narrow intake runners and an open airbox ring higher than a road car's big silenced box; a turbo car breathes
  // through the compressor, which muffles the pulses.
  const airbox =
    (s.cabin === 'stripped' ? 260 : 170) * (s.turbo ? 0.85 : 1) +
    40 * Math.min(1, 2 / s.displacement);
  return {
    sampleRate,
    angles: f.angles,
    banks: f.banks,
    // The table's unequal-header delays are degrees at ~4000 rpm (24° per ms).
    headerDelay,
    cylGain,
    cylShift,
    cylOverrun,
    pulseDeg: 32 + 78 * (s.displacement / n),
    stretch,
    echo,
    attack: Math.sqrt(s.displacement / n / 0.5) * (boxer ? 1.6 : 1),
    jitter: Math.min(1, 0.35 + rough * 4),
    seed: (Math.round(s.displacement * 977) + n * 131 + 7) ^ (id >>> 3),
    headerTrip: (2 * p.header) / C_HEADER,
    tailTrip: [(2 * p.tail) / C_TAIL, (2 * (p.tail + extra)) / C_TAIL],
    tipLag: p.layout === 'single' ? 0 : extra / C_TAIL,
    cross: p.layout === 'single' ? 0.5 : p.layout === 'xpipe' ? 0.3 : 0,
    muffler: p.muffler,
    turbine: s.turbo ? 1 : 0,
    // A four's longer pulses carry a longer burst of noise: less of it, or it hisses.
    rasp: s.exhaust * (few ? 0.6 : 1),
    loose: boxer ? 5 : 1,
    gasRush: boxer ? 1.5 : 1,
    intake: s.intake * (s.turbo ? 0.45 : 1),
    airbox,
    clatter: s.clatter ?? 0,
    jet: 0,
    jetRpm: car.physics.engine.redlineRpm * 0.75,
  };
}
