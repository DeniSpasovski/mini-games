/**
 * The recorded surroundings, played by `CarAudio` next to its synth: the stage's background, the spectators (they talk
 * while they wait, clap and cheer as the car goes by) and the gravel under the tyres.
 */
import type { Loop, SampleName, Samples } from './samples';

export const AMBIENCES = [
  'birds',
  'summer',
  'pasture',
  'crickets',
  'city',
] as const;
export type AmbienceKind = (typeof AMBIENCES)[number];

/** What each frame tells about the surroundings (`CarSoundFrame.scene`). */
export interface SceneSound {
  /** The stage's background; undefined = none. */
  ambience?: AmbienceKind;
  /** How much crowd each ear hears, 0..1 (`world/crowd-sound.ts`). */
  crowd?: { left: number; right: number };
  /** False: leave out the recorded gravel (the car viewer's switch, to compare with the synth alone). */
  gravel?: boolean;
}

/**
 * Levels at full strength (the files are all at -20 dB RMS). The surroundings are far off and stay well under the car: the
 * backgrounds ~18 dB under its idle, a crowd at the road ~12 dB under it.
 */
const AMBIENCE_GAIN: Record<AmbienceKind, number> = {
  birds: 0.09,
  summer: 0.14,
  pasture: 0.18,
  crickets: 0.13,
  city: 0.11,
};
const MURMUR_GAIN = 0.4;
const CLAP_GAIN = 0.75;
const CHEER_GAIN = 0.75;
const GRAVEL_GAIN = 0.7;
/** The crowd claps above CLAP_AT with the car moving (again every CLAP_EVERY s), cheers above CHEER_AT. */
const CLAP_AT = 0.15;
const CLAP_EVERY = 3.4;
const CHEER_AT = 0.45;
const CHEER_GAP = 7;
/** Slower than this (m/s) the car isn't worth a clap. */
const PASSING = 6;

export interface SceneDrive {
  /** Ground speed (m/s). */
  speed: number;
  /** 0..1+ loose-stone crunch of the surfaces under the wheels. */
  crunch: number;
  /** Rain rate (mm/h): birds and insects fall quiet. */
  rain: number;
  /** 0..1 inside a tunnel. */
  enclosure: number;
}

const needs = (s: SceneSound): SampleName[] => [
  ...(s.ambience ? [s.ambience] : []),
  ...(s.crowd && (s.crowd.left > 0 || s.crowd.right > 0)
    ? (['murmur', 'applause', 'cheer1', 'cheer2'] as const)
    : []),
];

export class SceneAudio {
  private readonly loops = new Map<SampleName, Loop>();
  /** The murmur's level in each ear. */
  private sides?: [GainNode, GainNode];
  private clapAt = -Infinity;
  private cheerAt = -Infinity;
  private cheerNext = 0;
  private level = 0;

  constructor(
    private readonly samples: Samples,
    private readonly out: AudioNode,
  ) {}

  /** Fetch and decode what these frames will need (a replay export waits for it before rendering). */
  async prepare(scenes: SceneSound[]): Promise<void> {
    const need = new Set<SampleName>(['gravel', ...scenes.flatMap(needs)]);
    await Promise.all([...need].map((n) => this.samples.load(n)));
  }

  update(scene: SceneSound, drive: SceneDrive, t: number): void {
    const { speed } = drive;
    // Background: under the engine at speed, gone in a tunnel, quieter in the rain.
    const quiet =
      (1 - 0.7 * Math.min(1, speed / 30)) *
      (1 - drive.enclosure) *
      (1 - 0.8 * Math.min(1, drive.rain / 4));
    for (const kind of AMBIENCES)
      this.drive(
        kind,
        scene.ambience === kind ? AMBIENCE_GAIN[kind] * quiet : 0,
        t,
        0.5,
      );
    this.crowd(scene.crowd?.left ?? 0, scene.crowd?.right ?? 0, speed, t);

    const roll =
      scene.gravel === false
        ? 0
        : GRAVEL_GAIN * Math.min(1, speed / 25) * Math.min(1, drive.crunch);
    const g = this.drive('gravel', roll, t, 0.08);
    g?.src.playbackRate.setTargetAtTime(
      0.85 + Math.min(0.5, speed / 80),
      t,
      0.2,
    );
  }

  /** A loop at `level`, started (and fetched) the first time it is wanted. */
  private drive(name: SampleName, level: number, t: number, ease: number) {
    let l = this.loops.get(name);
    if (!l) {
      if (level <= 0) return undefined;
      l = this.samples.loop(name, this.out);
      if (!l) return undefined;
      this.loops.set(name, l);
    }
    l.gain.gain.setTargetAtTime(level, t, ease);
    return l;
  }

  private crowd(left: number, right: number, speed: number, t: number): void {
    const level = Math.max(left, right);
    if (level > 0) {
      this.sides ??= this.murmur();
      for (const n of ['applause', 'cheer1', 'cheer2'] as const)
        void this.samples.load(n);
    }
    // They stop talking as the car comes through.
    const talk = MURMUR_GAIN * (1 - 0.6 * Math.min(1, speed / PASSING));
    this.sides?.[0].gain.setTargetAtTime(talk * left, t, 0.3);
    this.sides?.[1].gain.setTargetAtTime(talk * right, t, 0.3);

    const pan = 0.7 * ((right - left) / Math.max(0.01, right + left));
    const passing = speed > PASSING;
    if (passing && level >= CLAP_AT && t - this.clapAt > CLAP_EVERY) {
      const rate = 0.95 + Math.random() * 0.1;
      const gain = CLAP_GAIN * level;
      if (this.samples.shot('applause', this.out, { gain, pan, rate }))
        this.clapAt = t;
    }
    if (
      passing &&
      level >= CHEER_AT &&
      this.level < CHEER_AT &&
      t - this.cheerAt > CHEER_GAP
    ) {
      const name = this.cheerNext ? 'cheer2' : 'cheer1';
      const gain = CHEER_GAIN * level;
      if (this.samples.shot(name, this.out, { gain, pan })) {
        this.cheerNext = 1 - this.cheerNext;
        this.cheerAt = t;
      }
    }
    this.level = level;
  }

  /** The murmur loop into a left and a right level. */
  private murmur(): [GainNode, GainNode] | undefined {
    const { ctx } = this.samples;
    const split = ctx.createGain();
    const l = this.samples.loop('murmur', split);
    if (!l) return undefined;
    l.gain.gain.value = 1;
    const side = (pan: number) => {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      split.connect(gain).connect(p).connect(this.out);
      return gain;
    };
    return [side(-0.8), side(0.8)];
  }
}
