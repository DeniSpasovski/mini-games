import { isMutedByUrl } from '../../../shared/mute-param';
import type { SimEvent } from '../sim/types';
import { TILE_SPLASH_S } from '../render/arena';
import type { LevelId } from './levels';

/** Blast voices playing at once; more are dropped (the loudest already covers them). */
export const MAX_BLAST_VOICES = 4;
/** Blasts closer together than this merge into one louder voice. */
export const BLAST_MERGE_S = 0.05;

/**
 * The designed sounds (mono OGG, synthesised by `scripts/kaboom/bake-sfx.py`; direction in DETAILS.md -> Audio).
 * Variants of one sound are `name_0`, `name_1` ...; a sound with a single file has no suffix.
 */
const SAMPLE_URLS: Record<string, string> = {
  boom_0: new URL('../assets/audio/boom_0.ogg', import.meta.url).href,
  boom_1: new URL('../assets/audio/boom_1.ogg', import.meta.url).href,
  boom_2: new URL('../assets/audio/boom_2.ogg', import.meta.url).href,
  pop: new URL('../assets/audio/pop.ogg', import.meta.url).href,
  crate_0: new URL('../assets/audio/crate_0.ogg', import.meta.url).href,
  crate_1: new URL('../assets/audio/crate_1.ogg', import.meta.url).href,
  crate_2: new URL('../assets/audio/crate_2.ogg', import.meta.url).href,
  place: new URL('../assets/audio/place.ogg', import.meta.url).href,
  thud_0: new URL('../assets/audio/thud_0.ogg', import.meta.url).href,
  thud_1: new URL('../assets/audio/thud_1.ogg', import.meta.url).href,
  splash: new URL('../assets/audio/splash.ogg', import.meta.url).href,
  ko: new URL('../assets/audio/ko.ogg', import.meta.url).href,
  blip: new URL('../assets/audio/blip.ogg', import.meta.url).href,
  pickup: new URL('../assets/audio/pickup.ogg', import.meta.url).href,
  count: new URL('../assets/audio/count.ogg', import.meta.url).href,
  go: new URL('../assets/audio/go.ogg', import.meta.url).href,
  win: new URL('../assets/audio/win.ogg', import.meta.url).href,
  lose: new URL('../assets/audio/lose.ogg', import.meta.url).href,
  click: new URL('../assets/audio/click.ogg', import.meta.url).href,
  tick: new URL('../assets/audio/tick.ogg', import.meta.url).href,
  crowd_bed: new URL('../assets/audio/crowd_bed.ogg', import.meta.url).href,
  crowd_ooh: new URL('../assets/audio/crowd_ooh.ogg', import.meta.url).href,
  crowd_cheer: new URL('../assets/audio/crowd_cheer.ogg', import.meta.url).href,
  crowd_groan: new URL('../assets/audio/crowd_groan.ogg', import.meta.url).href,
  crowd_hey: new URL('../assets/audio/crowd_hey.ogg', import.meta.url).href,
};
/** The blast event the audio reads (size, place, chain link). */
type BlastEvent = Extract<SimEvent, { type: 'tntExploded' }>;
/** Variants per sound (1 when missing). */
const VARIANTS: Record<string, number> = { boom: 3, crate: 3, thud: 2 };
/** Random pitch (playback rate) spread of a sample: +-6 %. */
const PITCH_JITTER = 0.06;
/** A chain climbs C major pentatonic: link n pops on step n (rates from the baked C5 pop). */
const CHAIN_SCALE = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2];
/** Gap between two chain pops, so a chain is a quick run, not a pile. */
const CHAIN_POP_S = 0.07;
/** Convolver send of a blast per level (the quarry rings, the sea deck is open). */
const BLAST_WET: Record<LevelId, number> = {
  quarry: 0.4,
  valley: 0.15,
  sea: 0.22,
};
/** Looping noise bed per level under the crowd: filter, cut-off, gain, slow swell (Hz) and its depth. */
const BED: Record<
  LevelId,
  {
    type: BiquadFilterType;
    hz: number;
    gain: number;
    lfo: number;
    depth: number;
  }
> = {
  quarry: { type: 'bandpass', hz: 380, gain: 0.035, lfo: 0.11, depth: 0.5 },
  valley: { type: 'lowpass', hz: 1200, gain: 0.02, lfo: 0.17, depth: 0.6 },
  sea: { type: 'lowpass', hz: 520, gain: 0.06, lfo: 0.09, depth: 0.8 },
};
/** Crowd murmur level: calm, and how much excitement (0..1) adds on top. */
const CROWD_CALM = 0.1;
const CROWD_EXCITED = 0.28;
/** Excitement lost per second. */
const CROWD_COOL = 0.35;
/** Least seconds between two crowd reactions of one kind. */
const CROWD_GAP: Record<string, number> = {
  crowd_ooh: 2.5,
  crowd_cheer: 1.2,
  crowd_groan: 2,
  crowd_hey: 1,
};

/**
 * WebAudio, direction "toy-box slapstick in one key, the crowd as the room". The context is created lazily on the
 * first user gesture (iOS needs that) and the designed samples load after it; until a sample is decoded (or if it
 * fails) its sound falls back to a small oscillator / noise synth. `?mute=1` never creates the context, so tests and
 * the editor stay silent and download nothing. Blasts are the only sound that can come in dozens at once, so they are
 * capped (`MAX_BLAST_VOICES`) and merged (`BLAST_MERGE_S`): forty TNT in a chain are a few loud booms plus a rising
 * run of pops, not forty voices. A limiter on the master keeps merged blasts loud without clipping.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  volume = 0.7;
  private readonly muted = isMutedByUrl();
  private lastBoom = -1;
  private pendingBoom = 0;
  private activeBooms = 0;
  private lastCrate = -1;
  private nextPop = 0;
  /** Where the player is (cells): blasts near it are louder. */
  private readonly listener = { x: 0, y: 0 };
  private readonly buffers = new Map<string, AudioBuffer>();
  private sampling = false;
  private reverb: ConvolverNode | null = null;
  private bed: { level: LevelId; gain: GainNode; stop: () => void } | null =
    null;
  private crowd: GainNode | null = null;
  private excitement = 0;
  private readonly lastCrowd = new Map<string, number>();
  private bedTimer = 0;
  /** The level on screen: sets what a falling block sounds like and which ambience plays. */
  level: LevelId = 'quarry';
  private ambientIn = 3;

  /** Call from a touch / click / key handler. */
  unlock(): void {
    if (this.muted) return;
    try {
      if (!this.ctx) {
        const AC =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        const lim = this.ctx.createDynamicsCompressor();
        lim.threshold.value = -3;
        lim.knee.value = 2;
        lim.ratio.value = 20;
        lim.attack.value = 0.002;
        lim.release.value = 0.18;
        this.master.connect(lim).connect(this.ctx.destination);
        const n = this.ctx.sampleRate;
        this.noise = this.ctx.createBuffer(1, n, n);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        this.reverb = this.ctx.createConvolver();
        this.reverb.buffer = this.impulse(this.ctx, 0.9);
        this.reverb.connect(this.master);
        void this.loadSamples();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      this.master!.gain.value = this.volume;
    } catch {
      this.ctx = null;
    }
  }

  /** A short decaying-noise room tail. */
  private impulse(ctx: AudioContext, dur: number): AudioBuffer {
    const n = Math.floor(ctx.sampleRate * dur);
    const b = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = b.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      lp += (Math.random() * 2 - 1 - lp) * 0.35;
      d[i] = lp * Math.pow(1 - i / n, 3.5);
    }
    return b;
  }

  /** Fetch + decode every sample once; a failed file leaves its synth fallback. */
  private async loadSamples(): Promise<void> {
    const ctx = this.ctx;
    if (this.sampling || !ctx) return;
    this.sampling = true;
    await Promise.all(
      Object.entries(SAMPLE_URLS).map(async ([id, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          this.buffers.set(
            id,
            await ctx.decodeAudioData(await res.arrayBuffer()),
          );
        } catch {
          /* synth fallback */
        }
      }),
    );
  }

  /**
   * Play a random variant at `rate` x (1 +- `jitter`) and about +-1.5 dB. `wet` = convolver send. False if not loaded
   * (the caller then plays its synth).
   */
  private sample(
    name: string,
    gain: number,
    delay = 0,
    wet = 0,
    rate = 1,
    jitter = PITCH_JITTER,
  ): boolean {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.volume <= 0) return false;
    const n = VARIANTS[name] ?? 1;
    const buf = this.buffers.get(
      n > 1 ? `${name}_${Math.floor(Math.random() * n)}` : name,
    );
    if (!buf) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter);
    const g = ctx.createGain();
    g.gain.value = gain * (0.85 + Math.random() * 0.3);
    src.connect(g).connect(this.master);
    if (wet > 0 && this.reverb) {
      const s = ctx.createGain();
      s.gain.value = wet;
      g.connect(s).connect(this.reverb);
    }
    src.start(ctx.currentTime + delay);
    return true;
  }

  /** The player's cell position, set before each tick's events. */
  setListener(x: number, y: number): void {
    this.listener.x = x;
    this.listener.y = y;
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType = 'sine',
    gain = 0.3,
    slideTo?: number,
    delay = 0,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.volume <= 0) return;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  /** A burst of filtered noise (the body of a bang, a crate cracking). */
  private burst(
    dur: number,
    gain: number,
    from: number,
    to: number,
    delay = 0,
    type: BiquadFilterType = 'lowpass',
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise || this.volume <= 0) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(from, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, to), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0, Math.random() * 0.4);
    src.stop(t0 + dur + 0.05);
  }

  /** The crowd reacts (ooh / cheer / groan / hey), at most once per `CROWD_GAP` per kind, and gets excited. */
  private cheer(kind: string, gain: number, excite: number, delay = 0): void {
    const now = performance.now() / 1000;
    if (now - (this.lastCrowd.get(kind) ?? -99) < CROWD_GAP[kind]) return;
    this.lastCrowd.set(kind, now);
    this.excitement = Math.min(1, this.excitement + excite);
    this.sample(kind, gain, delay, 0.25, 1, 0.03);
  }

  /** A chain link: a wood pop one scale step higher per link, queued `CHAIN_POP_S` apart (late ones dropped). */
  private chainPop(depth: number, near: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const at = Math.max(ctx.currentTime, this.nextPop);
    if (at - ctx.currentTime > 0.45) return;
    const rate = CHAIN_SCALE[Math.min(depth - 1, CHAIN_SCALE.length - 1)];
    if (this.sample('pop', 0.75 * near, at - ctx.currentTime, 0.1, rate, 0))
      this.nextPop = at + CHAIN_POP_S;
  }

  /** A blast. Several in the same few milliseconds merge into one louder voice; at most `MAX_BLAST_VOICES` play. */
  boom(e?: BlastEvent): void {
    // closer and longer blasts are louder and lower
    let near = 1;
    let size = 1;
    let rate = 1;
    let reach = 1;
    if (e) {
      const d = Math.hypot(
        e.x + 0.5 - this.listener.x,
        e.y + 0.5 - this.listener.y,
      );
      near = 0.45 + 0.55 / (1 + (d / 6) ** 2);
      reach = Math.max(e.arms[0], e.arms[1], e.arms[2], e.arms[3]);
      size = Math.min(1.3, 0.8 + 0.1 * reach);
      rate = 1 - 0.025 * Math.min(reach, 6);
      if (e.chainDepth > 0) this.chainPop(e.chainDepth, near);
    }
    const now = performance.now() / 1000;
    if (now - this.lastBoom < BLAST_MERGE_S) {
      this.pendingBoom = Math.min(0.6, this.pendingBoom + 0.12);
      return;
    }
    if (this.activeBooms >= MAX_BLAST_VOICES) return;
    const merged = this.pendingBoom;
    const power = (1 + merged) * near * size;
    this.pendingBoom = 0;
    this.lastBoom = now;
    this.activeBooms++;
    window.setTimeout(() => this.activeBooms--, 700);
    this.excitement = Math.min(1, this.excitement + 0.12);
    if (reach >= 4 || merged >= 0.24) this.cheer('crowd_ooh', 0.55, 0.3, 0.15);
    if (this.sample('boom', 1.6 * power, 0, BLAST_WET[this.level] * near, rate))
      return;
    this.burst(0.5, 0.9 * power, 1600, 90);
    this.tone(105 * rate, 0.55, 'sine', 1.1 * power, 34);
    this.tone(55 * rate, 0.35, 'triangle', 0.7 * power, 28, 0.02);
  }

  place(): void {
    if (this.sample('place', 0.8)) return;
    this.tone(220, 0.09, 'triangle', 0.25, 110);
    this.burst(0.05, 0.12, 2500, 800, 0, 'highpass');
  }

  crate(): void {
    const now = performance.now() / 1000;
    if (now - this.lastCrate < 0.04) return;
    this.lastCrate = now;
    if (this.sample('crate', 1.1)) return;
    this.burst(0.16, 0.22, 3200, 400, 0, 'bandpass');
    this.tone(180 + Math.random() * 80, 0.08, 'square', 0.06);
  }

  ko(): void {
    this.cheer('crowd_cheer', 0.5, 0.5, 0.35);
    if (this.sample('ko', 0.8)) return;
    this.tone(520, 0.4, 'sawtooth', 0.14, 110);
    this.tone(260, 0.5, 'sine', 0.2, 70, 0.05);
  }

  /** A sudden-death wall lands `delay` seconds from now. */
  thud(delay = 0): void {
    if (this.sample('thud', 1.0, delay, BLAST_WET[this.level] * 0.5)) return;
    this.tone(90, 0.28, 'sine', 0.4, 40, delay);
    this.burst(0.25, 0.3, 500, 70, delay);
  }

  /** Sea Deck: a tile breaks loose (a creak), then hits the water `TILE_SPLASH_S` later (a splash). */
  splash(): void {
    this.tone(110, 0.22, 'sawtooth', 0.05, 70);
    if (this.sample('splash', 1.0, TILE_SPLASH_S)) return;
    this.burst(0.5, 0.3, 2200, 350, TILE_SPLASH_S, 'bandpass');
    this.tone(150, 0.3, 'sine', 0.2, 55, TILE_SPLASH_S);
  }

  /**
   * Level ambience, a random call every few seconds: songbirds in the Green Valley, a gull and a slap of water on the
   * Sea Deck, nothing in the Quarry, over the crowd murmur and a looping noise bed per level. `dt` = frame seconds.
   */
  ambient(dt: number): void {
    if (!this.ctx) return;
    this.excitement = Math.max(0, this.excitement - CROWD_COOL * dt);
    this.ambientBed();
    if (this.level === 'quarry') return;
    this.ambientIn -= dt;
    if (this.ambientIn > 0) return;
    if (this.level === 'valley') {
      const base = 2300 + Math.random() * 1200;
      for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++)
        this.tone(base, 0.07, 'sine', 0.035, base * 1.35, i * 0.1);
      this.ambientIn = 2.5 + Math.random() * 4;
    } else {
      if (Math.random() < 0.45) {
        this.tone(1500, 0.3, 'triangle', 0.05, 1050);
        this.tone(1250, 0.35, 'triangle', 0.045, 900, 0.32);
      } else {
        this.burst(0.4, 0.05, 700, 220, 0, 'bandpass');
      }
      this.ambientIn = 2 + Math.random() * 5;
    }
  }

  /**
   * The level's noise bed (quarry wind, leaves, slow waves) and the crowd murmur, which swells with `excitement`;
   * both fade out when `ambient` stops being called (pause).
   */
  private ambientBed(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise || this.volume <= 0) return;
    if (this.bed && this.bed.level !== this.level) this.stopBed();
    const c = BED[this.level];
    if (!this.bed) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = c.type;
      f.frequency.value = c.hz;
      const g = ctx.createGain();
      g.gain.value = 0;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = c.lfo;
      const depth = ctx.createGain();
      depth.gain.value = c.gain * c.depth;
      lfo.connect(depth).connect(g.gain);
      src.connect(f).connect(g).connect(this.master);
      src.start();
      lfo.start();
      this.bed = {
        level: this.level,
        gain: g,
        stop: () => {
          src.stop();
          lfo.stop();
        },
      };
    }
    const murmur = this.buffers.get('crowd_bed');
    if (!this.crowd && murmur) {
      const src = ctx.createBufferSource();
      src.buffer = murmur;
      src.loop = true;
      this.crowd = ctx.createGain();
      this.crowd.gain.value = 0;
      src.connect(this.crowd).connect(this.master);
      src.start(0, Math.random() * murmur.duration);
    }
    const t = ctx.currentTime;
    this.bed.gain.gain.setTargetAtTime(c.gain, t, 0.6);
    this.crowd?.gain.setTargetAtTime(
      CROWD_CALM + CROWD_EXCITED * this.excitement,
      t,
      0.25,
    );
    window.clearTimeout(this.bedTimer);
    this.bedTimer = window.setTimeout(() => {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      this.bed?.gain.gain.setTargetAtTime(0, now, 0.2);
      this.crowd?.gain.setTargetAtTime(0, now, 0.2);
    }, 400);
  }

  private stopBed(): void {
    const b = this.bed;
    this.bed = null;
    if (!b || !this.ctx) return;
    b.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    window.setTimeout(b.stop, 800);
  }

  /** 3, 2, 1 on one low marimba note; GO a fifth up, and the crowd shouts. */
  countdown(n: number): void {
    if (n === 0) this.cheer('crowd_hey', 0.6, 0.4);
    if (this.sample(n === 0 ? 'go' : 'count', n === 0 ? 0.9 : 0.8, 0, 0, 1, 0))
      return;
    this.tone(n === 0 ? 880 : 440, n === 0 ? 0.5 : 0.18, 'square', 0.12);
  }

  /** Sudden death starts: two alternating sirens. */
  siren(): void {
    for (let i = 0; i < 4; i++)
      this.tone(i % 2 ? 520 : 780, 0.16, 'square', 0.1, undefined, i * 0.17);
  }

  /** A power-up pops out of a crate. */
  blip(): void {
    if (this.sample('blip', 0.6, 0, 0, 1, 0)) return;
    this.tone(1175, 0.1, 'triangle', 0.14);
  }

  /** Somebody grabbed a power-up: a quick rising arpeggio. */
  pickup(): void {
    if (this.sample('pickup', 0.8, 0, 0, 1, 0)) return;
    [660, 880, 1320].forEach((f, i) =>
      this.tone(f, 0.12, 'triangle', 0.2, undefined, i * 0.06),
    );
  }

  win(): void {
    this.cheer('crowd_cheer', 0.7, 1, 0.3);
    if (this.sample('win', 0.9, 0, 0, 1, 0)) return;
    [523, 659, 784, 1047].forEach((f, i) =>
      this.tone(f, 0.24, 'triangle', 0.22, undefined, i * 0.08),
    );
  }

  lose(): void {
    this.cheer('crowd_groan', 0.6, 0.2, 0.2);
    if (this.sample('lose', 0.9, 0, 0, 1, 0)) return;
    [392, 330, 262].forEach((f, i) =>
      this.tone(f, 0.3, 'triangle', 0.2, undefined, i * 0.14),
    );
  }

  click(): void {
    if (this.sample('click', 0.6)) return;
    this.tone(700, 0.05, 'square', 0.08);
  }

  /** Menu highlight moved: a short quiet tick. */
  tick(): void {
    if (this.sample('tick', 0.4)) return;
    this.tone(520, 0.04, 'square', 0.04);
  }

  /** Play the sounds of one tick's events. */
  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'tntPlaced':
          this.place();
          break;
        case 'tntExploded':
          this.boom(e);
          break;
        case 'blockBroken':
          this.crate();
          break;
        case 'playerKo':
          this.ko();
          break;
        case 'blockFell':
          if (this.level === 'sea') this.splash();
          else this.thud(0.3);
          break;
        case 'itemAppeared':
          this.blip();
          break;
        case 'itemTaken':
          this.pickup();
          break;
        default:
          break;
      }
    }
  }
}
