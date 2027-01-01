/**
 * What happens to the car, as sounds next to `CarAudio`'s engine and tyres: crashes, scraping along a barrier, water,
 * wipers (recorded) and the start beeps and knocked-over signs (synth).
 */
import type { Loop, SampleName, Samples } from './samples';

/** What a knocked-over prop sounds like: a thin plastic / wood post, a sign board, a drum full of sand. */
export type KnockKind = 'post' | 'board' | 'drum';

/** The start clock (short beeps, a long high one for GO) and the timing lines: tone (Hz), length (s), how many. */
const BEEPS = {
  count: [880, 0.13, 1],
  go: [1760, 0.7, 1],
  split: [1320, 0.16, 1],
  finish: [1320, 0.22, 2],
} as const;

/** Things that happened since the last frame (`CarSoundFrame.events`). */
export interface SoundEvents {
  /** The body is against an obstacle and slides along it this fast (m/s); undefined = it touches none. */
  scrape?: number;
  knocked?: KnockKind[];
  /** Water thrown up by the wheels, 0..1. */
  splash?: number;
  /** A wiper stroke starts and takes this long (s). */
  wipe?: number;
  beep?: keyof typeof BEEPS;
}

const EVENT_SAMPLES: SampleName[] = [
  'crash1',
  'crash2',
  'crash3',
  'scrape',
  'splash',
  'wiper',
];

const CRASH_GAIN = 2.2;
const SCRAPE_GAIN = 1.6;
const SPLASH_GAIN = 1.4;
/** Wipers from the car, and from outside it. */
const WIPER_GAIN = [0.6, 0.2];
/** A crash is heard at most this often (s), a splash too. */
const CRASH_GAP = 0.35;
const SPLASH_GAP = 0.7;
/** Length of the recorded wiper stroke (s, sounds.py). */
const WIPER_LENGTH = 1.2;

export class EventAudio {
  private scrape?: Loop;
  private crashAt = -Infinity;
  private splashAt = -Infinity;
  private heavy = 0;

  constructor(
    private readonly samples: Samples,
    private readonly out: AudioNode,
    /** White noise (CarAudio's). */
    private readonly noise: AudioBuffer,
  ) {
    void this.prepare();
  }

  async prepare(): Promise<void> {
    await Promise.all(EVENT_SAMPLES.map((n) => this.samples.load(n)));
  }

  /** `impact`: the crash's strength 0..1 (0 = none); `inside`: the listener is in the car. */
  update(e: SoundEvents, impact: number, inside: boolean, t: number): void {
    const { scrape = -1 } = e;
    if (impact > 0 && scrape >= 0) this.crash(impact, t);
    this.slide(Math.max(0, scrape), t);
    for (const k of e.knocked ?? []) this.knock(k);
    if (e.splash && e.splash > 0.1 && t - this.splashAt > SPLASH_GAP) {
      const gain = SPLASH_GAIN * e.splash;
      const rate = 0.9 + Math.random() * 0.25;
      if (this.samples.shot('splash', this.out, { gain, rate }))
        this.splashAt = t;
    }
    if (e.wipe)
      this.samples.shot('wiper', this.out, {
        gain: WIPER_GAIN[inside ? 0 : 1],
        rate: WIPER_LENGTH / e.wipe,
      });
    if (e.beep) this.beep(e.beep);
  }

  private crash(strength: number, t: number): void {
    if (t - this.crashAt < CRASH_GAP) return;
    this.crashAt = t;
    // A light touch is a duller, shorter clang; the two big ones take turns.
    const light = strength < 0.4;
    if (!light) this.heavy = 1 - this.heavy;
    const name = light ? 'crash3' : this.heavy ? 'crash1' : 'crash2';
    this.samples.shot(name, this.out, {
      gain: CRASH_GAIN * strength ** 0.7,
      rate: 0.9 + Math.random() * 0.2,
      lowpass: 1500 + 12000 * strength,
    });
  }

  private slide(speed: number, t: number): void {
    if (!this.scrape) {
      if (speed < 1) return;
      this.scrape = this.samples.loop('scrape', this.out);
      if (!this.scrape) return;
    }
    const k = speed < 1 ? 0 : Math.min(1, speed / 18);
    // (slow off: the body bounces along a rail, the scrape goes on)
    const { gain, src } = this.scrape;
    gain.gain.setTargetAtTime(SCRAPE_GAIN * k, t, k > 0 ? 0.02 : 0.09);
    if (k > 0) src.playbackRate.setTargetAtTime(0.75 + 0.4 * k, t, 0.1);
  }

  private beep(kind: keyof typeof BEEPS): void {
    const { ctx } = this.samples;
    const [hz, len, times] = BEEPS[kind];
    for (let i = 0; i < times; i++)
      this.tone(hz, len, ctx.currentTime + i * (len + 0.09));
  }

  private tone(hz: number, len: number, t: number): void {
    const { ctx } = this.samples;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = hz;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.005);
    g.gain.setValueAtTime(0.22, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.02);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + len + 0.03);
    o.onended = () => g.disconnect();
  }

  private knock(kind: KnockKind): void {
    if (kind === 'post') {
      this.ring([620, 1370], 0.1, 0.5);
      this.hit(2400, 0.07, 0.8);
    } else if (kind === 'board') {
      // The panel rattles on its posts as it goes over.
      this.ring([190, 430, 910, 1640], 0.3, 0.45);
      this.hit(1500, 0.12, 0.8);
      this.hit(900, 0.15, 0.4, 0.16);
    } else {
      this.ring([85, 140], 0.18, 0.9);
      this.hit(500, 0.2, 1);
      // The sand comes down.
      this.hit(5000, 0.7, 0.25, 0.08);
    }
  }

  /** Decaying tones, a little off pitch each time. */
  private ring(tones: number[], decay: number, level: number): void {
    const { ctx } = this.samples;
    const t = ctx.currentTime;
    const off = 0.92 + Math.random() * 0.16;
    tones.forEach((hz, i) => {
      const o = ctx.createOscillator();
      o.frequency.value = hz * off;
      const g = ctx.createGain();
      g.gain.setValueAtTime(level / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + decay * 2);
      o.connect(g).connect(this.out);
      o.start(t);
      o.stop(t + decay * 2);
      o.onended = () => g.disconnect();
    });
  }

  /** A burst of noise below `hz`. */
  private hit(hz: number, len: number, level: number, delay = 0): void {
    const { ctx } = this.samples;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = hz;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 1.5);
    s.stop(t + len + 0.02);
    s.onended = () => g.disconnect();
  }
}
