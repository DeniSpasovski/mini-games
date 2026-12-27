import { isMutedByUrl } from '../../../shared/mute-param';
import {
  CRITTERS,
  type CritterId,
  type PlayerView,
  type SimEvent,
  type TntView,
} from '../sim/types';
import { TILE_SPLASH_S } from '../render/arena';
import { BEAT_S, SIXTEENTH_S, fuseWeight, tickEvery } from './fuse-beat';
import type { LevelId } from './levels';

/** Blast voices playing at once; more are dropped (the loudest already covers them). */
export const MAX_BLAST_VOICES = 4;
/** Blasts closer together than this merge into one louder voice. */
export const BLAST_MERGE_S = 0.05;

/**
 * The designed sounds (mono OGG, synthesised by `scripts/kaboom/bake-sfx.py`; direction in SOUND-DIRECTION.md).
 * Variants of one sound are `name_0`, `name_1` ...; a sound with a single file has no suffix.
 */
const SAMPLE_URLS: Record<string, string> = {
  boom_0: new URL('../assets/audio/boom_0.ogg', import.meta.url).href,
  boom_1: new URL('../assets/audio/boom_1.ogg', import.meta.url).href,
  boom_2: new URL('../assets/audio/boom_2.ogg', import.meta.url).href,
  boom_3: new URL('../assets/audio/boom_3.ogg', import.meta.url).href,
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
  round_win: new URL('../assets/audio/round_win.ogg', import.meta.url).href,
  win: new URL('../assets/audio/win.ogg', import.meta.url).href,
  round_lose: new URL('../assets/audio/round_lose.ogg', import.meta.url).href,
  lose: new URL('../assets/audio/lose.ogg', import.meta.url).href,
  siren: new URL('../assets/audio/siren.ogg', import.meta.url).href,
  click: new URL('../assets/audio/click.ogg', import.meta.url).href,
  tick: new URL('../assets/audio/tick.ogg', import.meta.url).href,
  fuse_tick: new URL('../assets/audio/fuse_tick.ogg', import.meta.url).href,
  fuse_sizzle: new URL('../assets/audio/fuse_sizzle.ogg', import.meta.url).href,
  music_low: new URL('../assets/audio/music_low.ogg', import.meta.url).href,
  music_tune: new URL('../assets/audio/music_tune.ogg', import.meta.url).href,
  music_drums: new URL('../assets/audio/music_drums.ogg', import.meta.url).href,
  music_crowd: new URL('../assets/audio/music_crowd.ogg', import.meta.url).href,
  mole_ko: new URL('../assets/audio/mole_ko.ogg', import.meta.url).href,
  mole_win: new URL('../assets/audio/mole_win.ogg', import.meta.url).href,
  mole_up: new URL('../assets/audio/mole_up.ogg', import.meta.url).href,
  badger_ko: new URL('../assets/audio/badger_ko.ogg', import.meta.url).href,
  badger_win: new URL('../assets/audio/badger_win.ogg', import.meta.url).href,
  badger_up: new URL('../assets/audio/badger_up.ogg', import.meta.url).href,
  beaver_ko: new URL('../assets/audio/beaver_ko.ogg', import.meta.url).href,
  beaver_win: new URL('../assets/audio/beaver_win.ogg', import.meta.url).href,
  beaver_up: new URL('../assets/audio/beaver_up.ogg', import.meta.url).href,
  hedgehog_ko: new URL('../assets/audio/hedgehog_ko.ogg', import.meta.url).href,
  hedgehog_win: new URL('../assets/audio/hedgehog_win.ogg', import.meta.url)
    .href,
  hedgehog_up: new URL('../assets/audio/hedgehog_up.ogg', import.meta.url).href,
  armadillo_ko: new URL('../assets/audio/armadillo_ko.ogg', import.meta.url)
    .href,
  armadillo_win: new URL('../assets/audio/armadillo_win.ogg', import.meta.url)
    .href,
  armadillo_up: new URL('../assets/audio/armadillo_up.ogg', import.meta.url)
    .href,
  raccoon_ko: new URL('../assets/audio/raccoon_ko.ogg', import.meta.url).href,
  raccoon_win: new URL('../assets/audio/raccoon_win.ogg', import.meta.url).href,
  raccoon_up: new URL('../assets/audio/raccoon_up.ogg', import.meta.url).href,
  capybara_ko: new URL('../assets/audio/capybara_ko.ogg', import.meta.url).href,
  capybara_win: new URL('../assets/audio/capybara_win.ogg', import.meta.url)
    .href,
  capybara_up: new URL('../assets/audio/capybara_up.ogg', import.meta.url).href,
  otter_ko: new URL('../assets/audio/otter_ko.ogg', import.meta.url).href,
  otter_win: new URL('../assets/audio/otter_win.ogg', import.meta.url).href,
  otter_up: new URL('../assets/audio/otter_up.ogg', import.meta.url).href,
  crowd_bed: new URL('../assets/audio/crowd_bed.ogg', import.meta.url).href,
  crowd_ooh: new URL('../assets/audio/crowd_ooh.ogg', import.meta.url).href,
  crowd_cheer: new URL('../assets/audio/crowd_cheer.ogg', import.meta.url).href,
  crowd_groan: new URL('../assets/audio/crowd_groan.ogg', import.meta.url).href,
  crowd_hey: new URL('../assets/audio/crowd_hey.ogg', import.meta.url).href,
};
/** The blast event the audio reads (size, place, chain link). */
type BlastEvent = Extract<SimEvent, { type: 'tntExploded' }>;
/** Variants per sound (1 when missing). */
const VARIANTS: Record<string, number> = { boom: 4, crate: 3, thud: 2 };
/** Random pitch (playback rate) spread of a sample: +-5 %. */
const PITCH_JITTER = 0.05;
/** Audio wrapped round both ends of a loop file (`LOOP_PAD` in the bake), and each loop's length. */
const LOOP_PAD_S = 0.05;
const LOOP_S = {
  crowd_bed: 6,
  fuse_sizzle: 2,
  music_low: 32,
  music_tune: 32,
  music_drums: 8,
  music_crowd: 8,
} as const;
type LoopName = keyof typeof LOOP_S;
/**
 * The mix: gain (dB) per sound, the blast at 0. The bake levels every file to one loudness (drums and low sounds sit a
 * little under it, peak-capped), so these numbers put each sound its SOUND-DIRECTION.md distance below a blast.
 */
const MIX: Record<string, number> = {
  boom: 0,
  thud: -1.5,
  splash: -6.5,
  win: -5.5,
  lose: -6,
  round_win: -7.5,
  round_lose: -8.5,
  siren: -6,
  ko: -6,
  count: -5,
  go: -4.5,
  pop: -7.5,
  pickup: -11.5,
  blip: -15.5,
  crate: -12,
  place: -7.5,
  fuse_tick: -11,
  fuse_sizzle: -21,
  click: -15.5,
  tick: -18.5,
  crowd_ooh: -11.5,
  crowd_cheer: -11.5,
  crowd_groan: -11.5,
  crowd_hey: -11.5,
};
/** The critters' voices (`<critter>_<call>`). */
const VOICE_MIX = { ko: -10.5, win: -9.5, up: -13.5 } as const;
for (const c of CRITTERS)
  for (const [call, db] of Object.entries(VOICE_MIX)) MIX[`${c}_${call}`] = db;
/** What the band plays: its part per scene (dB per stem, `crowd` in a match is scaled by the excitement). */
export type BandScene = 'off' | 'menu' | 'match' | 'sudden';
const STEMS = ['low', 'tune', 'drums', 'crowd'] as const;
const BAND: Record<
  Exclude<BandScene, 'off'>,
  Record<(typeof STEMS)[number], number>
> = {
  menu: { low: -15.5, tune: -17.5, drums: -15, crowd: -24 },
  match: { low: -16.5, tune: -22.5, drums: -12, crowd: -18 },
  sudden: { low: -14.5, tune: -18, drums: -9.5, crowd: -16 },
};
const BAR_S = 4 * BEAT_S;
/** The band starts this long after it is asked to; GO waits as long, so its chord is the loop's first beat. */
const BAND_LEAD_S = 0.03;
/** A round's stinger lets the last blast and yelp land first (s). */
const ROUND_STING_S = 0.45;
/** The bot match behind the menu plays this much down (dB). */
const MENU_WORLD_DB = -9;
const dB = (x: number): number => 10 ** (x / 20);
/** Fixed gain after the volume: a lone near blast peaks just over the limiter (which only shaves its first crack). */
const MAKEUP = 2;
/** After the limiter: room for what gets past its 1 ms attack, so nothing clips at full volume. */
const OUTPUT_TRIM_DB = -2.5;
/** A blast pulls everything but the blasts down this much (dB), in about 10 ms, back over about 0.4 s. */
const DUCK_DB = -7;
/** A chain climbs C major pentatonic: link n pops on step n (rates from the baked C4 pop). */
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
const CROWD_CALM = dB(-21.5);
const CROWD_EXCITED = dB(-13.5) - CROWD_CALM;
/** Excitement lost per second. */
const CROWD_COOL = 0.35;
/** Least seconds between two crowd reactions of one kind. */
const CROWD_GAP: Record<string, number> = {
  crowd_ooh: 2.5,
  crowd_cheer: 1.2,
  crowd_groan: 2,
  crowd_hey: 1,
};

/** A gain that glides to its target; `to` schedules only when the target really moves, so it can be called every frame. */
class Fader {
  readonly node: GainNode;
  private target = 0;

  constructor(ctx: AudioContext, out: AudioNode) {
    this.node = ctx.createGain();
    this.node.gain.value = 0;
    this.node.connect(out);
  }

  to(v: number, tau: number): void {
    if (v === this.target) return;
    if (v > 0 && Math.abs(v - this.target) < 0.03 * v) return;
    this.target = v;
    this.node.gain.setTargetAtTime(v, this.node.context.currentTime, tau);
  }
}

/**
 * WebAudio, direction "the Bowl Band" (SOUND-DIRECTION.md). The context is created lazily on the first user gesture
 * (iOS needs that) and the designed samples load after it; until a sample is decoded (or if it fails) its sound falls
 * back to a small oscillator / noise synth (music, fuse and voices stay silent). `?mute=1` never creates the context, so
 * tests and the editor stay silent and download nothing. Blasts are the only sound that can come in dozens at once, so
 * they are capped (`MAX_BLAST_VOICES`) and merged (`BLAST_MERGE_S`): forty TNT in a chain are a few loud booms plus a
 * rising run of pops, not forty voices. Levels are one table (`MIX`); a blast ducks everything else and a limiter after
 * the makeup gain keeps merged blasts loud without clipping (SOUND-DIRECTION.md -> Mix).
 *
 * Per frame while the game runs: `ambient`, `band`, `fuses`; `rest` when it stops (pause, loading).
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Everything but the blasts: ducked by a blast. */
  private duck: GainNode | null = null;
  /** The synth fallbacks, scaled back by `MAKEUP` (they were voiced for the plain master). */
  private synth: GainNode | null = null;
  private synthBlast: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  volume = 0.7;
  private readonly muted = isMutedByUrl();
  private lastBoom = -1;
  /** The blast voice new blasts merge into, its gain before merging and what they added so far. */
  private boomVoice: GainNode | null = null;
  private boomGain = 0;
  private merged = 0;
  private activeBooms = 0;
  private lastCrate = -1;
  private nextPop = 0;
  /** Where the player is (cells): blasts near it are louder. */
  private readonly listener = { x: 0, y: 0 };
  private readonly buffers = new Map<string, AudioBuffer>();
  private sampling = false;
  /** The band's files have settled (loaded or failed). */
  private bandReady = false;
  private sleepTimer = 0;
  private reverb: ConvolverNode | null = null;
  private bed: { level: LevelId; gain: Fader; stop: () => void } | null = null;
  private crowd: Fader | null = null;
  private sizzle: Fader | null = null;
  /** The playing stems (`STEMS` order); `at` = context time of the loop's first beat. */
  private run: {
    out: GainNode;
    stems: (Fader | null)[];
    sources: AudioBufferSourceNode[];
    at: number;
  } | null = null;
  private scene: BandScene = 'off';
  /** Seconds into the loop the band starts from (the bar a pause stopped it in). */
  private bandFrom = 0;
  /** Context time a stinger ends: the band waits for it. */
  private stingerEnd = 0;
  private musicOn = true;
  /** The clock of the sixteenth grid (context time of a beat 1), and the last slot a fuse tick was decided for. */
  private gridAt = 0;
  private lastSlot = NaN;
  private lastKo = -1;
  private koVoices = 0;
  private excitement = 0;
  private readonly lastCrowd = new Map<string, number>();
  /** The level on screen: sets what a falling block sounds like and which ambience plays. */
  level: LevelId = 'quarry';
  private ambientIn = 3;
  /** The bot match behind the menu: its blasts and walls play low, without voices, ticks or a crowd reacting. */
  quiet = false;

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
        lim.threshold.value = -2;
        lim.knee.value = 0;
        lim.ratio.value = 20;
        lim.attack.value = 0.001;
        lim.release.value = 0.12;
        const trim = this.ctx.createGain();
        trim.gain.value = dB(OUTPUT_TRIM_DB);
        this.master.connect(lim).connect(trim).connect(this.ctx.destination);
        this.duck = this.ctx.createGain();
        this.duck.connect(this.master);
        this.synth = this.ctx.createGain();
        this.synth.gain.value = 1 / MAKEUP;
        this.synth.connect(this.duck);
        this.synthBlast = this.ctx.createGain();
        this.synthBlast.gain.value = 1.6 / MAKEUP;
        this.synthBlast.connect(this.master);
        const n = this.ctx.sampleRate;
        this.noise = this.ctx.createBuffer(1, n, n);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        this.reverb = this.ctx.createConvolver();
        this.reverb.buffer = this.impulse(this.ctx, 0.9);
        this.reverb.connect(this.master);
        void this.loadSamples();
      }
      this.wake();
      this.master!.gain.value = this.volume * MAKEUP;
    } catch {
      this.ctx = null;
    }
  }

  /** The page is hidden: everything holds still (frames stop, so nothing else would silence the loops). */
  sleep(): void {
    window.clearTimeout(this.sleepTimer);
    // the pause fades run out first, or their tails would play when the page is back
    this.sleepTimer = window.setTimeout(
      () => void this.ctx?.suspend().catch(() => undefined),
      300,
    );
  }

  /** The page is back (or a gesture came): run again, also when a suspend is still on its way. */
  wake(): void {
    if (document.hidden) return;
    window.clearTimeout(this.sleepTimer);
    void this.ctx?.resume().catch(() => undefined);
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
    const load = async (id: string): Promise<void> => {
      try {
        const res = await fetch(SAMPLE_URLS[id]);
        if (!res.ok) return;
        this.buffers.set(
          id,
          await ctx.decodeAudioData(await res.arrayBuffer()),
        );
      } catch {
        /* synth fallback */
      }
    };
    const ids = Object.keys(SAMPLE_URLS);
    const isBand = (id: string): boolean => id.startsWith('music_');
    for (const id of ids) if (!isBand(id)) void load(id);
    await Promise.all(ids.filter(isBand).map(load));
    this.bandReady = true;
  }

  /** Start a baked loop `from` seconds into it at context time `at`; null while its file is missing. */
  private loop(
    name: LoopName,
    out: AudioNode,
    at = 0,
    from = 0,
  ): AudioBufferSourceNode | null {
    const buf = this.buffers.get(name);
    if (!this.ctx || !buf) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = LOOP_PAD_S;
    src.loopEnd = LOOP_PAD_S + LOOP_S[name];
    src.connect(out);
    src.start(at, LOOP_PAD_S + (from % LOOP_S[name]));
    return src;
  }

  /**
   * Play a random variant at `rate` x (1 +- `jitter`) and about +-1.5 dB, `gain` on top of its `MIX` level. `wet` =
   * convolver send. Blasts and chain pops skip the duck bus. Returns the voice's gain, null if not loaded (the caller then
   * plays its synth).
   */
  private sample(
    name: string,
    gain: number,
    delay = 0,
    wet = 0,
    rate = 1,
    jitter = PITCH_JITTER,
  ): GainNode | null {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.duck || this.volume <= 0) return null;
    const n = VARIANTS[name] ?? 1;
    const buf = this.buffers.get(
      n > 1 ? `${name}_${Math.floor(Math.random() * n)}` : name,
    );
    if (!buf) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter);
    const g = ctx.createGain();
    g.gain.value = gain * dB(MIX[name] ?? 0) * (0.85 + Math.random() * 0.3);
    src
      .connect(g)
      .connect(name === 'boom' || name === 'pop' ? this.master : this.duck);
    if (wet > 0 && this.reverb) {
      const s = ctx.createGain();
      s.gain.value = wet;
      g.connect(s).connect(this.reverb);
    }
    src.start(ctx.currentTime + delay);
    return g;
  }

  /** The player's cell position, set before each tick's events. */
  setListener(x: number, y: number): void {
    this.listener.x = x;
    this.listener.y = y;
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v * MAKEUP;
  }

  /** 0..1: how loud somebody else's small sound at cell (x, y) is; your own are 1. */
  private nearness(x: number, y: number): number {
    const d = Math.hypot(x + 0.5 - this.listener.x, y + 0.5 - this.listener.y);
    return 0.3 + 0.7 / (1 + (d / 5) ** 2);
  }

  /** A critter's call. */
  private voice(
    who: CritterId,
    call: keyof typeof VOICE_MIX,
    gain = 1,
    delay = 0,
  ): void {
    this.sample(`${who}_${call}`, gain, delay, 0.12, 1, 0.03);
  }

  /** A blast ducks everything else: down `DUCK_DB` in about 10 ms, back over about 0.4 s. */
  private duckForBlast(): void {
    const ctx = this.ctx;
    const g = this.duck?.gain;
    if (!ctx || !g) return;
    const t = ctx.currentTime;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
    else {
      // Firefox: cancelling alone would jump back to the value before the ramp (a click)
      const v = g.value;
      g.cancelScheduledValues(t);
      g.setValueAtTime(v, t);
    }
    g.setTargetAtTime(dB(DUCK_DB), t, 0.004);
    g.setTargetAtTime(1, t + 0.08, 0.13);
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType = 'sine',
    gain = 0.3,
    slideTo?: number,
    delay = 0,
    out = this.synth,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !out || this.volume <= 0) return;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(out);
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
    out = this.synth,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !out || !this.noise || this.volume <= 0) return;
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
    src.connect(f).connect(g).connect(out);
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

  /** A chain link: a "pomp" one scale step higher per link, queued `CHAIN_POP_S` apart (late ones dropped). */
  private chainPop(depth: number, near: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const at = Math.max(ctx.currentTime, this.nextPop);
    if (at - ctx.currentTime > 0.45) return;
    const rate = CHAIN_SCALE[Math.min(depth - 1, CHAIN_SCALE.length - 1)];
    if (this.sample('pop', near, at - ctx.currentTime, 0.1, rate, 0))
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
      near = 0.6 + 0.4 / (1 + (d / 7) ** 2);
      reach = Math.max(e.arms[0], e.arms[1], e.arms[2], e.arms[3]);
      size = Math.min(1.3, 0.8 + 0.1 * reach);
      rate = 1 - 0.025 * Math.min(reach, 6);
      if (e.chainDepth > 0 && !this.quiet) this.chainPop(e.chainDepth, near);
    }
    const now = performance.now() / 1000;
    if (now - this.lastBoom < BLAST_MERGE_S) {
      this.merged = Math.min(0.6, this.merged + 0.12);
      const ctx = this.ctx;
      if (ctx)
        this.boomVoice?.gain.setTargetAtTime(
          this.boomGain * (1 + this.merged),
          ctx.currentTime,
          0.005,
        );
      if (this.merged >= 0.24 && !this.quiet)
        this.cheer('crowd_ooh', 1, 0.3, 0.2);
      return;
    }
    if (this.activeBooms >= MAX_BLAST_VOICES) return;
    const power = near * size * (this.quiet ? dB(MENU_WORLD_DB) : 1);
    this.merged = 0;
    this.lastBoom = now;
    this.activeBooms++;
    window.setTimeout(() => this.activeBooms--, 700);
    if (!this.quiet) {
      this.excitement = Math.min(1, this.excitement + 0.12);
      this.duckForBlast();
      if (reach >= 4) this.cheer('crowd_ooh', 1, 0.3, 0.2);
    }
    this.boomVoice = this.sample(
      'boom',
      power,
      0,
      BLAST_WET[this.level] * near,
      rate,
    );
    if (this.boomVoice) {
      this.boomGain = this.boomVoice.gain.value;
      return;
    }
    const out = this.synthBlast;
    this.burst(0.5, 0.9 * power, 1600, 90, 0, 'lowpass', out);
    this.tone(105 * rate, 0.55, 'sine', 1.1 * power, 34, 0, out);
    this.tone(55 * rate, 0.35, 'triangle', 0.7 * power, 28, 0.02, out);
  }

  place(gain = 1): void {
    if (this.sample('place', gain)) return;
    this.tone(220, 0.09, 'triangle', 0.25, 110);
    this.burst(0.05, 0.12, 2500, 800, 0, 'highpass');
  }

  crate(gain = 1): void {
    const now = performance.now() / 1000;
    if (now - this.lastCrate < 0.04) return;
    this.lastCrate = now;
    if (this.sample('crate', gain)) return;
    this.burst(0.16, 0.22, 3200, 400, 0, 'bandpass');
    this.tone(180 + Math.random() * 80, 0.08, 'square', 0.06);
  }

  /** A knock-out: the trombones fall (once for several in a blast), then the critter yelps; at most 3 yelps at once. */
  ko(who?: CritterId): void {
    const now = performance.now() / 1000;
    const first = now - this.lastKo > 0.25;
    if (first) {
      this.lastKo = now;
      this.koVoices = 0;
    }
    if (who && this.koVoices < 3)
      this.voice(who, 'ko', 1, 0.12 + 0.09 * this.koVoices++);
    if (!first) return;
    this.cheer('crowd_cheer', 0.8, 0.5, 0.35);
    if (this.sample('ko', 1, 0.05, 0, 1, 0)) return;
    this.tone(520, 0.4, 'sawtooth', 0.14, 110);
    this.tone(260, 0.5, 'sine', 0.2, 70, 0.05);
  }

  /** A sudden-death wall lands `delay` seconds from now. */
  thud(delay = 0, gain = 1): void {
    if (this.sample('thud', gain, delay, BLAST_WET[this.level] * 0.5)) return;
    this.tone(90, 0.28, 'sine', 0.4, 40, delay);
    this.burst(0.25, 0.3, 500, 70, delay);
  }

  /** Sea Deck: a tile breaks loose (a creak), then hits the water `TILE_SPLASH_S` later (a splash). */
  splash(gain = 1): void {
    this.tone(110, 0.22, 'sawtooth', 0.05 * gain, 70);
    if (this.sample('splash', gain, TILE_SPLASH_S)) return;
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
   * `rest` fades both out.
   */
  private ambientBed(): void {
    const ctx = this.ctx;
    if (!ctx || !this.synth || !this.duck || !this.noise || this.volume <= 0)
      return;
    if (this.bed && this.bed.level !== this.level) this.stopBed();
    const c = BED[this.level];
    if (!this.bed) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = c.type;
      f.frequency.value = c.hz;
      const g = new Fader(ctx, this.synth);
      // the swell has its own gain: added to the fader it would keep sounding after a fade to 0
      const swell = ctx.createGain();
      const lfo = ctx.createOscillator();
      lfo.frequency.value = c.lfo;
      const depth = ctx.createGain();
      depth.gain.value = c.depth;
      lfo.connect(depth).connect(swell.gain);
      src.connect(f).connect(swell).connect(g.node);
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
    if (!this.crowd && this.buffers.has('crowd_bed')) {
      this.crowd = new Fader(ctx, this.duck);
      this.loop('crowd_bed', this.crowd.node, 0, Math.random() * 6);
    }
    this.bed.gain.to(c.gain, 0.6);
    this.crowd?.to(CROWD_CALM + CROWD_EXCITED * this.excitement, 0.25);
  }

  /** The game stops: paused (the band goes on later from the bar it is in) or a match loading (it starts over). */
  rest(paused: boolean): void {
    this.bed?.gain.to(0, 0.2);
    this.crowd?.to(0, 0.2);
    this.sizzle?.to(0, 0.05);
    this.stopBand(paused);
    if (!paused) this.scene = 'off';
  }

  setMusic(on: boolean): void {
    this.musicOn = on;
    if (!on) this.stopBand(true);
  }

  private stopBand(keepPlace: boolean): void {
    const run = this.run;
    this.run = null;
    if (!keepPlace) this.bandFrom = 0;
    if (!run || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (keepPlace)
      this.bandFrom =
        (Math.floor(Math.max(0, t - run.at) / BAR_S) * BAR_S) %
        LOOP_S.music_low;
    run.out.gain.setTargetAtTime(0, t, 0.06);
    for (const s of run.sources) s.stop(t + 0.4);
  }

  /**
   * The band's part for this frame. The stems start together, on the beat, once a stinger is over; between `match` and
   * `sudden` only their levels move, any other change starts the tune over. It loops on `BEAT_S`, the fuse ticks' clock.
   */
  band(scene: BandScene): void {
    if (scene !== this.scene) {
      const goesOn = this.scene === 'match' && scene === 'sudden';
      this.scene = scene;
      if (!goesOn) this.stopBand(false);
    }
    const ctx = this.ctx;
    if (scene === 'off' || !ctx || !this.duck) return;
    if (!this.run) {
      if (!this.musicOn || !this.bandReady) return;
      const start = Math.max(ctx.currentTime + BAND_LEAD_S, this.stingerEnd);
      const out = ctx.createGain();
      out.connect(this.duck);
      const sources: AudioBufferSourceNode[] = [];
      const stems = STEMS.map((name) => {
        const f = new Fader(ctx, out);
        const src = this.loop(`music_${name}`, f.node, start, this.bandFrom);
        if (!src) return null;
        sources.push(src);
        return f;
      });
      this.run = { out, stems, sources, at: start - this.bandFrom };
      this.gridAt = this.run.at;
      this.lastSlot = NaN;
    }
    const part = BAND[scene];
    for (let i = 0; i < STEMS.length; i++) {
      const name = STEMS[i];
      // the stand claps along when it is excited
      const k =
        name === 'crowd' && scene === 'match'
          ? Math.min(1, Math.max(0, (this.excitement - 0.2) / 0.4))
          : 1;
      this.run.stems[i]?.to(k * dB(part[name]), k === 1 ? 0.02 : 0.3);
    }
  }

  /**
   * The burning TNT, every frame (null = none matter now): one sizzle that grows with how many burn near you, and one
   * tick voice for all of them on the sixteenth grid, set by the TNT that matters most (`fuseWeight`). It reads the live
   * fuses, so a TNT set off early falls silent at once and the fast-forward ticks faster by itself.
   */
  fuses(tnts: readonly TntView[] | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.duck) return;
    let sum = 0;
    let best = 0;
    let left = 0;
    if (tnts)
      for (const t of tnts) {
        if (!t.active) continue;
        const w = fuseWeight(
          t.fuse,
          Math.hypot(t.x + 0.5 - this.listener.x, t.y + 0.5 - this.listener.y),
        );
        sum += w;
        if (w > best) {
          best = w;
          left = t.fuse;
        }
      }
    if (!this.sizzle && best > 0 && this.buffers.has('fuse_sizzle')) {
      this.sizzle = new Fader(ctx, this.duck);
      this.loop('fuse_sizzle', this.sizzle.node);
    }
    this.sizzle?.to(Math.min(1.4, Math.sqrt(sum)) * dB(MIX.fuse_sizzle), 0.04);
    if (best <= 0) return;
    const now = ctx.currentTime;
    const slot = Math.ceil((now + 0.005 - this.gridAt) / SIXTEENTH_S);
    const at = this.gridAt + slot * SIXTEENTH_S;
    // decided just ahead of the slot (a slow frame still makes it), once per slot
    if (slot === this.lastSlot || at - now > 0.06) return;
    this.lastSlot = slot;
    const every = tickEvery(left);
    if (slot % every !== 0) return;
    const rate = every === 4 ? 1 : every === 2 ? 9 / 8 : 5 / 4;
    this.sample('fuse_tick', best, at - now, 0, rate, 0);
  }

  private stopBed(): void {
    const b = this.bed;
    this.bed = null;
    if (!b || !this.ctx) return;
    b.gain.to(0, 0.1);
    window.setTimeout(b.stop, 800);
  }

  /** 3, 2, 1: the tune's three knocks; GO: its chord, and the crowd shouts. */
  countdown(n: number): void {
    if (n === 0) this.cheer('crowd_hey', 1, 0.4);
    if (
      n === 0
        ? this.sample('go', 1, BAND_LEAD_S, 0, 1, 0)
        : this.sample('count', 1, 0, 0, 1, 0)
    )
      return;
    this.tone(n === 0 ? 523 : 262, n === 0 ? 0.5 : 0.18, 'square', 0.12);
  }

  /** Play a stinger of `s` seconds; the band waits for its end. False if its file is missing. */
  private stinger(name: string, s: number, delay = 0): boolean {
    if (this.ctx) this.stingerEnd = this.ctx.currentTime + delay + s;
    return this.sample(name, 1, delay, 0, 1, 0) !== null;
  }

  /** Sudden death starts: one bar of low brass alarm, then the band comes back at full strength. */
  siren(): void {
    this.stopBand(false);
    if (this.stinger('siren', BAR_S)) return;
    for (let i = 0; i < 4; i++)
      this.tone(i % 2 ? 277 : 262, 0.3, 'square', 0.1, undefined, i * BEAT_S);
  }

  /** A power-up pops out of a crate. */
  blip(gain = 1): void {
    if (this.sample('blip', gain, 0, 0, 1, 0)) return;
    this.tone(392, 0.1, 'triangle', 0.14 * gain);
  }

  /** Somebody grabbed a power-up: the tune's "ka-BOOM", and your critter is pleased. */
  pickup(gain = 1, who?: CritterId): void {
    if (who) this.voice(who, 'up', 1, 0.2);
    if (this.sample('pickup', gain, 0, 0, 1, 0)) return;
    [330, 392, 523].forEach((f, i) =>
      this.tone(f, 0.12, 'triangle', 0.2 * gain, undefined, i * 0.09),
    );
  }

  /** You won the round, or the whole match: the head of the tune, then your critter whoops. */
  win(who: CritterId, match: boolean): void {
    const wait = match ? 0 : ROUND_STING_S;
    this.lastCrowd.delete('crowd_cheer'); // the last KO's cheer never swallows the win's
    this.cheer('crowd_cheer', 1, 1, wait + 1);
    this.voice(who, 'win', 1, wait + (match ? 1.5 : 1.25));
    if (match ? this.stinger('win', 3.1) : this.stinger('round_win', 1.7, wait))
      return;
    [262, 262, 262, 330, 392, 523].forEach((f, i) =>
      this.tone(f, 0.2, 'triangle', 0.22, undefined, wait + i * 0.2),
    );
  }

  /** You lost it: the tune slides off, and the winner whoops. */
  lose(who: CritterId, match: boolean): void {
    const wait = match ? 0 : ROUND_STING_S;
    this.cheer('crowd_groan', 1, 0.2, 0.2);
    this.voice(who, 'win', 0.6, wait + (match ? 2.7 : 1.6));
    if (
      match ? this.stinger('lose', 3.1) : this.stinger('round_lose', 1.8, wait)
    )
      return;
    [262, 262, 208, 131].forEach((f, i) =>
      this.tone(f, 0.3, 'triangle', 0.2, undefined, wait + i * 0.25),
    );
  }

  /** Nobody won the round / the match. */
  draw(): void {
    this.cheer('crowd_ooh', 1, 0.3);
  }

  click(): void {
    if (this.sample('click', 1)) return;
    this.tone(700, 0.05, 'square', 0.08);
  }

  /** Menu highlight moved: a short quiet tick. */
  tick(): void {
    if (this.sample('tick', 1)) return;
    this.tone(520, 0.04, 'square', 0.04);
  }

  /** Play the sounds of one tick's events. */
  onEvents(
    events: readonly SimEvent[],
    players: readonly PlayerView[] = [],
  ): void {
    const world = this.quiet ? dB(MENU_WORLD_DB) : 1;
    for (const e of events) {
      switch (e.type) {
        case 'tntPlaced':
          if (!this.quiet)
            this.place(e.owner === 0 ? 1 : this.nearness(e.x, e.y));
          break;
        case 'tntExploded':
          this.boom(e);
          break;
        case 'blockBroken':
          this.crate(world * this.nearness(e.x, e.y));
          break;
        case 'playerKo':
          if (!this.quiet) this.ko(players[e.id]?.critter);
          break;
        case 'blockFell':
          if (this.level === 'sea') this.splash(world);
          else this.thud(0.3, world);
          break;
        case 'itemAppeared':
          if (!this.quiet) this.blip(this.nearness(e.x, e.y));
          break;
        case 'itemTaken':
          if (this.quiet) break;
          if (e.id === 0) this.pickup(1, players[0]?.critter);
          else this.pickup(0.7 * this.nearness(e.x, e.y));
          break;
        default:
          break;
      }
    }
  }
}
