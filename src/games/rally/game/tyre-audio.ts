/**
 * Recorded tyres over `CarAudio`'s synth ones: squeal on tarmac, sliding and wheelspin on loose stones, stones thrown at
 * the underbody. The synth gives way where a recording plays and does it alone until the files are in.
 */
import type { Loop, SampleName, Samples } from './samples';

export interface TyreSlide {
  /** 0..1, how hard the tyres squeal (hard ground), slide over stones, spin on stones. */
  squeal: number;
  slide: number;
  spin: number;
  /** Fastest sliding contact patch (m/s). */
  fast: number;
}

export const NO_SLIDE: TyreSlide = { squeal: 0, slide: 0, spin: 0, fast: 0 };

const LOOPS = ['squeal', 'slide', 'spin'] as const;
const STONES: SampleName[] = ['stone1', 'stone2', 'stone3'];
const GAIN = { squeal: 0.5, slide: 0.8, spin: 0.8 };
const STONE_GAIN = 0.22;
/** What is left of the synth slide under a recording. */
const SYNTH = 0.35;

export class TyreAudio {
  private readonly loops: Partial<Record<(typeof LOOPS)[number], Loop>> = {};

  constructor(
    private readonly samples: Samples,
    /** Both sides' sliding tyres. */
    private readonly slideBus: AudioNode,
  ) {
    void this.prepare();
  }

  async prepare(): Promise<void> {
    await Promise.all([...LOOPS, ...STONES].map((n) => this.samples.load(n)));
  }

  /** Returns how much of the synth's squeal and slide to play. */
  update(s: TyreSlide, t: number): { squeal: number; slide: number } {
    // The tyre sings higher the faster it slides; stones fly thicker.
    const pitch = {
      squeal: 0.88 + Math.min(0.25, s.fast * 0.015),
      slide: 0.85 + Math.min(0.35, s.fast * 0.02),
      spin: 0.85 + Math.min(0.4, s.fast * 0.02),
    };
    for (const n of LOOPS) {
      if (!this.loops[n] && s[n] > 0)
        this.loops[n] = this.samples.loop(n, this.slideBus);
      const l = this.loops[n];
      l?.gain.gain.setTargetAtTime(GAIN[n] * s[n], t, 0.06);
      l?.src.playbackRate.setTargetAtTime(pitch[n], t, 0.12);
    }
    return {
      squeal: this.loops.squeal ? SYNTH : 1,
      slide: this.loops.slide ? SYNTH : 1,
    };
  }

  /** One stone against the floor or an arch; false while the files aren't in. */
  stone(level: number, to: AudioNode, lowpass: number): boolean {
    const name = STONES[Math.floor(Math.random() * STONES.length)];
    return this.samples.shot(name, to, {
      gain: STONE_GAIN * level,
      rate: 1 + Math.random() * 0.8,
      lowpass,
    });
  }
}
