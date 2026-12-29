/**
 * The recorded sounds round the car (CC0 loops, `assets/sounds/`, cut by `scripts/rally/sounds.py`), played by
 * `CarAudio` next to its synth: the stage's background (birds / a summer countryside), the spectators (applause
 * that follows how many stand near, a cheer as the car arrives) and, in the car viewer only, a recorded gravel roll
 * to compare with the synth. Files are fetched on first use; until then, or if one fails, nothing plays.
 */
import applause from '../assets/sounds/crowd-applause.mp3';
import birds from '../assets/sounds/ambience-birds.mp3';
import cheer1 from '../assets/sounds/crowd-cheer-1.mp3';
import cheer2 from '../assets/sounds/crowd-cheer-2.mp3';
import gravel from '../assets/sounds/gravel-roll.mp3';
import summer from '../assets/sounds/ambience-summer.mp3';

export type AmbienceKind = 'birds' | 'summer';

/** What each frame tells about the surroundings (`CarSoundFrame.scene`). */
export interface SceneSound {
  /** The stage's background; undefined = none (night, a city parkway). */
  ambience?: AmbienceKind;
  /** How much crowd each ear hears, 0..1 (`world/crowd-sound.ts`). */
  crowd?: { left: number; right: number };
  /** Play the recorded gravel roll under the synth tyres. */
  gravel?: boolean;
}

/** Seconds a looped file is padded by on both sides (`PAD` in sounds.py). */
const PAD = 0.2;

/** `loop` = the seamless length (s) inside the padded file, 0 for a one-shot. Lengths as in sounds.py. */
const FILES = {
  birds: { url: birds, loop: 25 },
  summer: { url: summer, loop: 40 },
  applause: { url: applause, loop: 20 },
  gravel: { url: gravel, loop: 6 },
  cheer1: { url: cheer1, loop: 0 },
  cheer2: { url: cheer2, loop: 0 },
} as const;
type Name = keyof typeof FILES;

/** Levels at full strength (the files are all at -20 dB RMS). */
const AMBIENCE_GAIN = 0.45;
const APPLAUSE_GAIN = 1.6;
const CHEER_GAIN = 1.8;
const GRAVEL_GAIN = 1.2;
/** A cheer starts above this crowd level with the car moving, at most once per CHEER_GAP seconds. */
const CHEER_AT = 0.45;
const CHEER_GAP = 7;

export interface SceneDrive {
  /** Ground speed (m/s). */
  speed: number;
  /** 0..1+ loose-stone crunch of the surfaces under the wheels. */
  crunch: number;
  /** Rain rate (mm/h): birds fall quiet. */
  rain: number;
  /** 0..1 inside a tunnel. */
  enclosure: number;
}

export class SceneAudio {
  private readonly buffers = new Map<Name, AudioBuffer>();
  private readonly loading = new Map<Name, Promise<void>>();
  private readonly loops = new Map<
    Name,
    { src: AudioBufferSourceNode; gain: GainNode }
  >();
  private sides?: [GainNode, GainNode];
  private cheerAt = -Infinity;
  private cheerNext = 0;
  private level = 0;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
  ) {}

  /** Fetch and decode what these frames will need (a replay export waits for it before rendering). */
  async prepare(scenes: SceneSound[]): Promise<void> {
    const need = new Set<Name>();
    for (const s of scenes) {
      if (s.ambience) need.add(s.ambience);
      if (s.crowd && (s.crowd.left > 0 || s.crowd.right > 0))
        for (const n of ['applause', 'cheer1', 'cheer2'] as const) need.add(n);
      if (s.gravel) need.add('gravel');
    }
    await Promise.all([...need].map((n) => this.load(n)));
  }

  update(scene: SceneSound, drive: SceneDrive, t: number): void {
    const { speed } = drive;
    // Background: under the engine at speed, gone in a tunnel, quieter in the rain.
    const quiet =
      (1 - 0.7 * Math.min(1, speed / 30)) *
      (1 - drive.enclosure) *
      (1 - 0.8 * Math.min(1, drive.rain / 4));
    for (const kind of ['birds', 'summer'] as const)
      this.drive(
        kind,
        scene.ambience === kind ? AMBIENCE_GAIN * quiet : 0,
        t,
        0.5,
      );

    const left = scene.crowd?.left ?? 0;
    const right = scene.crowd?.right ?? 0;
    const level = Math.max(left, right);
    if (level > 0 || this.loops.has('applause')) this.applause(left, right, t);
    if (level > 0) {
      void this.load('cheer1');
      void this.load('cheer2');
    }
    if (
      level >= CHEER_AT &&
      this.level < CHEER_AT &&
      speed > 6 &&
      t - this.cheerAt > CHEER_GAP
    )
      this.cheer(left, right, t);
    this.level = level;

    const roll = scene.gravel
      ? GRAVEL_GAIN * Math.min(1, speed / 25) * Math.min(1, drive.crunch)
      : 0;
    const g = this.drive('gravel', roll, t, 0.08);
    g?.src.playbackRate.setTargetAtTime(
      0.85 + Math.min(0.5, speed / 80),
      t,
      0.2,
    );
  }

  private load(name: Name): Promise<void> {
    let p = this.loading.get(name);
    if (!p) {
      p = fetch(FILES[name].url)
        .then(async (res) => {
          if (!res.ok) return;
          const data = await res.arrayBuffer();
          this.buffers.set(name, await this.ctx.decodeAudioData(data));
        })
        .catch(() => {});
      this.loading.set(name, p);
    }
    return p;
  }

  /** A loop at `level`, started (and fetched) the first time it is wanted. */
  private drive(name: Name, level: number, t: number, ease: number) {
    let l = this.loops.get(name);
    if (!l) {
      if (level <= 0) return undefined;
      const buf = this.buffers.get(name);
      if (!buf) {
        void this.load(name);
        return undefined;
      }
      l = this.start(name, buf, this.out);
    }
    l.gain.gain.setTargetAtTime(level, t, ease);
    return l;
  }

  private start(name: Name, buf: AudioBuffer, to?: AudioNode) {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = PAD;
    src.loopEnd = PAD + FILES[name].loop;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    if (to) gain.connect(to);
    src.start(0, PAD);
    const l = { src, gain };
    this.loops.set(name, l);
    return l;
  }

  /** One applause loop into a left and a right level. */
  private applause(left: number, right: number, t: number): void {
    if (!this.sides) {
      const buf = this.buffers.get('applause');
      if (!buf) {
        void this.load('applause');
        return;
      }
      const { gain } = this.start('applause', buf);
      gain.gain.value = 1;
      this.sides = [this.side(-0.8), this.side(0.8)];
      for (const s of this.sides) gain.connect(s);
    }
    this.sides[0].gain.setTargetAtTime(APPLAUSE_GAIN * left, t, 0.15);
    this.sides[1].gain.setTargetAtTime(APPLAUSE_GAIN * right, t, 0.15);
  }

  /** A gain into one side of the mix. */
  private side(pan: number): GainNode {
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    gain.connect(p).connect(this.out);
    return gain;
  }

  private cheer(left: number, right: number, t: number): void {
    const buf = this.buffers.get(this.cheerNext ? 'cheer2' : 'cheer1');
    if (!buf) return;
    this.cheerNext = 1 - this.cheerNext;
    this.cheerAt = t;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const gain = this.ctx.createGain();
    gain.gain.value = CHEER_GAIN * Math.max(left, right);
    const p = this.ctx.createStereoPanner();
    p.pan.value = 0.7 * ((right - left) / Math.max(0.01, right + left));
    src.connect(gain).connect(p).connect(this.out);
    src.onended = () => {
      gain.disconnect();
      p.disconnect();
    };
    src.start(t);
  }
}
