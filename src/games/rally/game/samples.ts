/**
 * The recorded sounds (`assets/sounds/`, cut by `scripts/rally/sounds.py`): fetched and decoded on first use, played as
 * seamless loops or one-shots. Until a file is in, or if it fails, nothing plays.
 */
import applause from '../assets/sounds/crowd-applause.mp3';
import birds from '../assets/sounds/ambience-birds.mp3';
import cheer1 from '../assets/sounds/crowd-cheer-1.mp3';
import cheer2 from '../assets/sounds/crowd-cheer-2.mp3';
import city from '../assets/sounds/ambience-city.mp3';
import crash1 from '../assets/sounds/crash-1.mp3';
import crash2 from '../assets/sounds/crash-2.mp3';
import crash3 from '../assets/sounds/crash-3.mp3';
import crickets from '../assets/sounds/ambience-crickets.mp3';
import gravel from '../assets/sounds/gravel-roll.mp3';
import murmur from '../assets/sounds/crowd-murmur.mp3';
import pasture from '../assets/sounds/ambience-pasture.mp3';
import scrape from '../assets/sounds/scrape.mp3';
import slide from '../assets/sounds/gravel-slide.mp3';
import spin from '../assets/sounds/gravel-spin.mp3';
import splash from '../assets/sounds/splash.mp3';
import squeal from '../assets/sounds/tyre-squeal.mp3';
import stone1 from '../assets/sounds/stone-1.mp3';
import stone2 from '../assets/sounds/stone-2.mp3';
import stone3 from '../assets/sounds/stone-3.mp3';
import summer from '../assets/sounds/ambience-summer.mp3';
import wiper from '../assets/sounds/wiper.mp3';

/** Seconds a looped file is padded by on both sides (`PAD` in sounds.py). */
const PAD = 0.2;
const HALF_RATE = 22050;

/**
 * `loop` = the seamless length (s) inside the padded file, 0 for a one-shot. Lengths as in sounds.py. `half` = kept in
 * memory at half the sample rate: the long loops with next to nothing above 11 kHz (the goat bells have).
 */
const FILES = {
  birds: { url: birds, loop: 25, half: true },
  summer: { url: summer, loop: 36, half: true },
  pasture: { url: pasture, loop: 40 },
  crickets: { url: crickets, loop: 25, half: true },
  city: { url: city, loop: 30, half: true },
  murmur: { url: murmur, loop: 30, half: true },
  gravel: { url: gravel, loop: 10 },
  squeal: { url: squeal, loop: 5 },
  slide: { url: slide, loop: 4 },
  spin: { url: spin, loop: 4 },
  scrape: { url: scrape, loop: 4 },
  stone1: { url: stone1, loop: 0 },
  stone2: { url: stone2, loop: 0 },
  stone3: { url: stone3, loop: 0 },
  applause: { url: applause, loop: 0 },
  cheer1: { url: cheer1, loop: 0 },
  cheer2: { url: cheer2, loop: 0 },
  crash1: { url: crash1, loop: 0 },
  crash2: { url: crash2, loop: 0 },
  crash3: { url: crash3, loop: 0 },
  splash: { url: splash, loop: 0 },
  wiper: { url: wiper, loop: 0 },
} as const;
export type SampleName = keyof typeof FILES;

export class Samples {
  private readonly buffers = new Map<SampleName, AudioBuffer>();
  private readonly loading = new Map<SampleName, Promise<void>>();

  constructor(readonly ctx: BaseAudioContext) {}

  load(name: SampleName): Promise<void> {
    let p = this.loading.get(name);
    if (!p) {
      p = fetch(FILES[name].url)
        .then(async (res) => {
          if (!res.ok) return;
          const data = await res.arrayBuffer();
          const ctx =
            'half' in FILES[name]
              ? new OfflineAudioContext(1, 1, HALF_RATE)
              : this.ctx;
          this.buffers.set(name, await ctx.decodeAudioData(data));
        })
        .catch(() => {});
      this.loading.set(name, p);
    }
    return p;
  }

  /** A running loop into a gain at 0, undefined (and fetched) while its file isn't in. */
  loop(name: SampleName, to: AudioNode): Loop | undefined {
    const buf = this.buffers.get(name);
    if (!buf) {
      void this.load(name);
      return undefined;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = PAD;
    src.loopEnd = PAD + FILES[name].loop;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(to);
    src.start(0, PAD);
    return { src, gain };
  }

  /** Play a one-shot now; false (and fetched) while its file isn't in. */
  shot(
    name: SampleName,
    to: AudioNode,
    { gain = 1, pan = 0, rate = 1, lowpass = 0 },
  ): boolean {
    const buf = this.buffers.get(name);
    if (!buf) {
      void this.load(name);
      return false;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    const nodes: AudioNode[] = [g, p];
    if (lowpass > 0) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lowpass;
      nodes.unshift(f);
    }
    let last: AudioNode = src;
    for (const n of nodes) last = last.connect(n);
    last.connect(to);
    src.onended = () => {
      for (const n of nodes) n.disconnect();
    };
    src.start();
    return true;
  }
}

export interface Loop {
  src: AudioBufferSourceNode;
  gain: GainNode;
}
