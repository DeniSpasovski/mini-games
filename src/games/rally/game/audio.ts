import { EventAudio, type SoundEvents } from './event-audio';
import { Samples } from './samples';
import { SceneAudio, type SceneSound } from './scene-audio';
import { NO_SLIDE, TyreAudio } from './tyre-audio';
import { Quaternion, Vector3 } from 'three';
import { isMutedByUrl } from '../../../shared/mute-param';
import { Rng } from '../../../shared/rng';
import type { CarDef, CarSoundDef } from '../cars/shared/types';
import type { SurfaceId } from '../physics/surfaces';
import type { TunnelAcoustics } from '../world/world';
import type { CameraMode } from './camera-rig';
import { EngineDsp, type EngineDspConfig, engineDspConfig } from './engine-dsp';
import { engineWave } from './engine-sound';
import { motorLoad, motorTones } from './motor-sound';
import type { AudioTape } from './replay/audio-tape';

/**
 * Rolling noise per surface: hard-ground roll (level, band centre Hz, Q), how uneven the ride makes it (`rough`),
 * and the loose-ground crunch (level, centre Hz). update() blends these per side by the wheels' surfaces.
 */
const ROLL_SOUND: Record<
  SurfaceId,
  {
    roll: number;
    freq: number;
    q: number;
    rough: number;
    crunch: number;
    crunchFreq: number;
  }
> = {
  tarmac: {
    roll: 1,
    freq: 850,
    q: 0.9,
    rough: 0.12,
    crunch: 0,
    crunchFreq: 900,
  },
  tarmac_gravel: {
    roll: 0.75,
    freq: 1000,
    q: 0.7,
    rough: 0.3,
    crunch: 0.45,
    crunchFreq: 1100,
  },
  rock: {
    roll: 0.7,
    freq: 1200,
    q: 0.6,
    rough: 0.6,
    crunch: 0.4,
    crunchFreq: 1500,
  },
  gravel: {
    roll: 0.2,
    freq: 700,
    q: 0.7,
    rough: 0.45,
    crunch: 1,
    crunchFreq: 900,
  },
  gravel_loose: {
    roll: 0.15,
    freq: 650,
    q: 0.7,
    rough: 0.5,
    crunch: 1.15,
    crunchFreq: 760,
  },
  dirt: {
    roll: 0.35,
    freq: 450,
    q: 0.8,
    rough: 0.4,
    crunch: 0.55,
    crunchFreq: 520,
  },
  // Soft swish through the blades.
  grass: {
    roll: 0.25,
    freq: 1600,
    q: 0.5,
    rough: 0.35,
    crunch: 0.3,
    crunchFreq: 2200,
  },
  // Clods breaking up under the wheel: low, dull and uneven.
  plough: {
    roll: 0.25,
    freq: 380,
    q: 0.8,
    rough: 0.7,
    crunch: 0.7,
    crunchFreq: 460,
  },
  mud: {
    roll: 0.3,
    freq: 300,
    q: 0.9,
    rough: 0.5,
    crunch: 0.5,
    crunchFreq: 380,
  },
  // Squeaky packed crunch.
  snow: {
    roll: 0.3,
    freq: 1400,
    q: 0.6,
    rough: 0.3,
    crunch: 0.7,
    crunchFreq: 1700,
  },
  // Hard city surfaces (road engine v2): patched asphalt a little rougher than tarmac, concrete slab joints, smooth paint.
  asphalt_city: {
    roll: 1,
    freq: 800,
    q: 0.9,
    rough: 0.2,
    crunch: 0,
    crunchFreq: 900,
  },
  concrete: {
    roll: 1.05,
    freq: 950,
    q: 0.9,
    rough: 0.18,
    crunch: 0,
    crunchFreq: 900,
  },
  paint: {
    roll: 0.9,
    freq: 900,
    q: 1,
    rough: 0.04,
    crunch: 0,
    crunchFreq: 900,
  },
};

/**
 * How a slide sounds per surface: grain scrub (gain, band-pass centre Hz + Hz per m/s, Q), low rumble
 * and tarmac squeal (all 0..1.5 multipliers). update() blends these by the surfaces under the wheels.
 */
const SLIDE_SOUND: Record<
  SurfaceId,
  {
    scrub: number;
    freq: number;
    freqSpeed: number;
    q: number;
    rumble: number;
    squeal: number;
  }
> = {
  gravel: { scrub: 1, freq: 700, freqSpeed: 22, q: 0.9, rumble: 1, squeal: 0 },
  gravel_loose: {
    scrub: 1.2,
    freq: 600,
    freqSpeed: 20,
    q: 0.8,
    rumble: 1.2,
    squeal: 0,
  },
  // Soft swish, little low end.
  grass: {
    scrub: 0.45,
    freq: 2200,
    freqSpeed: 15,
    q: 0.6,
    rumble: 0.2,
    squeal: 0,
  },
  dirt: {
    scrub: 0.9,
    freq: 500,
    freqSpeed: 18,
    q: 0.9,
    rumble: 1.1,
    squeal: 0,
  },
  // Hard and tight: scrape plus a little squeal.
  rock: {
    scrub: 0.7,
    freq: 1500,
    freqSpeed: 25,
    q: 1.4,
    rumble: 0.4,
    squeal: 0.5,
  },
  tarmac: {
    scrub: 0.15,
    freq: 1200,
    freqSpeed: 20,
    q: 1,
    rumble: 0.1,
    squeal: 1,
  },
  tarmac_gravel: {
    scrub: 0.5,
    freq: 900,
    freqSpeed: 20,
    q: 1,
    rumble: 0.4,
    squeal: 0.5,
  },
  asphalt_city: {
    scrub: 0.2,
    freq: 1100,
    freqSpeed: 20,
    q: 1,
    rumble: 0.18,
    squeal: 0.9,
  },
  // Concrete: a higher, harsher squeal.
  concrete: {
    scrub: 0.15,
    freq: 1450,
    freqSpeed: 22,
    q: 1.2,
    rumble: 0.12,
    squeal: 1.1,
  },
  paint: {
    scrub: 0.1,
    freq: 1300,
    freqSpeed: 20,
    q: 1.1,
    rumble: 0.05,
    squeal: 1.2,
  },
  // Dull wet squelch.
  plough: {
    scrub: 0.8,
    freq: 380,
    freqSpeed: 14,
    q: 0.8,
    rumble: 1.7,
    squeal: 0,
  },
  mud: { scrub: 0.8, freq: 350, freqSpeed: 8, q: 0.7, rumble: 1.6, squeal: 0 },
  // Muffled squeaky crunch.
  snow: {
    scrub: 0.5,
    freq: 1800,
    freqSpeed: 10,
    q: 0.7,
    rumble: 0.3,
    squeal: 0,
  },
};

/** The turbo whistle heard from outside: a rally car recorded from the roadside has next to none of it. */
const WHISTLE_OUTSIDE = 0.25;

/** Surfaces of loose stones: the gravel recordings play here (not on snow, mud or grass, which crunch too). */
const STONY: SurfaceId[] = [
  'gravel',
  'gravel_loose',
  'dirt',
  'rock',
  'tarmac_gravel',
];

/**
 * Where the listener is: behind the car, far behind (duller) or on board (a cabin). The positional sources already make
 * the engine bay and tyres louder on board and the tips quieter far behind; these only shade that.
 */
const LISTENER: Record<
  CameraMode,
  {
    all: number;
    exhaust: number;
    tone: number;
    intake: number;
    whine: number;
    wind: number;
    /** Rain on the roof and the road around (on board: drumming on the roof). */
    rain: number;
    /** 0..1 how much of a closed cabin the listener sits in (body boom, highs cut). */
    cabin: number;
  }
> = {
  chase: {
    all: 1,
    exhaust: 1,
    tone: 1,
    intake: 1,
    whine: 1,
    wind: 1,
    rain: 1,
    cabin: 0,
  },
  chase_far: {
    all: 0.9,
    exhaust: 1,
    tone: 0.8,
    intake: 1,
    whine: 0.8,
    wind: 0.7,
    rain: 0.9,
    cabin: 0,
  },
  hood: {
    all: 1,
    exhaust: 0.7,
    tone: 0.7,
    intake: 1,
    whine: 1.1,
    wind: 1.3,
    rain: 1.7,
    cabin: 1,
  },
  bumper: {
    all: 1,
    exhaust: 0.6,
    tone: 0.65,
    intake: 0.9,
    whine: 0.8,
    wind: 1.5,
    rain: 1.2,
    cabin: 0,
  },
};

/**
 * An electric car has no engine to cover the air: at the other cars' level, wind (a hiss climbing with speed) and tyre roll
 * drown the motors. Its wind also stays a low roar.
 */
const EV_WIND = 0.3;
const EV_ROLL = 0.6;

/** Everything the synth reads each frame (rally-game.ts fills it). */
export interface CarSoundFrame {
  rpm: number;
  /** Throttle the engine sees (0 during a rev-limiter cut). */
  throttle: number;
  /** Throttle pedal (lift-off: pops, anti-lag, wastegate). */
  pedal: number;
  gear: number;
  /** Ground speed (m/s). */
  speed: number;
  /** Wheel revolutions per second (gear whine). */
  wheelHz: number;
  /** Fastest sliding contact patch (m/s). */
  slide: number;
  /** 0..1 loose ground under the wheels. */
  loose: number;
  impact: number;
  /** Weight of each surface under the wheels (sums to ~1). */
  surfaces: Partial<Record<SurfaceId, number>>;
  /** Fraction of ground speed a braked wheel is behind (0 when not braking hard). */
  lock: number;
  // Optional (the game loop fills them, the car viewer's sound debugger leaves most out):
  /** Per wheel: tyres per side, suspension knocks and bottoming. */
  wheels?: WheelSound[];
  /** Foot brake 0..1 (pad noise, low-speed squeal). */
  brake?: number;
  /** Car and camera in the world: positional sources (exhaust tips, engine bay, each side's tyres) and Doppler. */
  view?: { carPos: Vec; carQuat: Quat; camPos: Vec; camQuat: Quat };
  /** Distance (m) to a reflecting bank / wall left and right of the car (Infinity = open), the early reflections. */
  walls?: { left: number; right: number };
  /** 0..1 how closed in by trees the car is: the scatter off trunks. */
  forest?: number;
  /** Recorded background, spectators and gravel (scene-audio.ts). */
  scene?: SceneSound;
  /** What happened since the last frame (event-audio.ts). */
  events?: SoundEvents;
}

type Vec = { x: number; y: number; z: number };
type Quat = Vec & { w: number };

/** One wheel as the tyre and suspension sounds see it (`left` = the car's left). */
export interface WheelSound {
  left: boolean;
  contact: boolean;
  surface: SurfaceId;
  /** Sliding speed of the contact patch (m/s). */
  slide: number;
  /** How much faster than the car the wheel turns (m/s): wheelspin. */
  spin?: number;
  /** Suspension compression (m) and penetration past full bump (m, > 0 = on the bump stop). */
  compression: number;
  bumpStop: number;
}

/** Positional sources: exhaust tip A / B, engine bay, left / right tyres (TYRE_L + 1). */
const SOURCES = 5;
const TIP_A = 0;
const TIP_B = 1;
const BAY = 2;
const TYRE_L = 3;

/**
 * Camera per mode in the car's frame for the car viewer (no `view` in the frame): the reference the positional levels
 * are normalised to (the chase view is the reference mix). Rough copies of camera-rig.ts.
 */
const NOMINAL_CAM: Record<CameraMode, [number, number, number]> = {
  chase: [0, 1.4, -6],
  chase_far: [0, 2.4, -10],
  hood: [0, 0.62, 0.15],
  bumper: [0, 0.05, 2.05],
};
/** A camera facing the car's nose (three cameras look down their -z). */
const FACING_NOSE = new Quaternion(0, 1, 0, 0);
/** Level vs distance (1 at 2 m, half at 6 m), relative to the chase camera's distance and clamped (place()). */
const distGain = (d: number): number => 2 / (2 + 0.5 * Math.max(0, d - 2));

/** The worklet engine's module (a Blob URL, built once): EngineDsp's source plus the processor around it. */
let engineModule: string | undefined;
function engineModuleUrl(): string {
  engineModule ??= URL.createObjectURL(
    new Blob(
      [
        `const Dsp = (${EngineDsp.toString()});
registerProcessor('rally-engine', class extends AudioWorkletProcessor {
  constructor(o) { super(); this.d = new Dsp(o.processorOptions); this.port.onmessage = (e) => this.d.set(e.data); }
  process(inputs, out) { this.d.process(out[0][0], out[1][0], out[2][0], out[0][0].length); return true; }
});`,
      ],
      { type: 'text/javascript' },
    ),
  );
  return engineModule;
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** 1 at idle with the pedal up, 0 from 1.8 x idle rpm or on the throttle. */
const idle0 = (rpm: number, idleRpm: number, throttle: number): number =>
  clamp01(1 - (rpm - idleRpm) / (idleRpm * 0.8)) * (1 - throttle);

/**
 * Synthesised car audio (the only sample files are the surroundings', scene-audio.ts), tuned per car by `CarDef.sound` (cars/shared/types.ts):
 *  - engine: `EngineDsp` (engine-dsp.ts, an AudioWorklet): per-firing pulses through the headers, turbine, bank merge,
 *    tail pipe and silencer, plus the intake; misfires (`sputter`), idle lope of a race cam. Fallback without
 *    AudioWorklet: the firing-order PeriodicWave (engine-sound.ts) through a waveshaper with pulsed rasp / intake noise
 *  - positional sources (place()): exhaust tips, engine bay and each side's tyres around the camera, distance level,
 *    air absorption, Doppler
 *  - turbo: whistle (pitch = shaft speed, freewheels down after a lift) + spool hiss; a compressor-surge flutter on a
 *    lift, under anti-lag bangs where fitted; overrun pops; shift clunks
 *    and ignition cuts (sequential box), straight-cut gear whine; rev limiter stutter
 *  - rain (setWeather): a bed of drop ticks, drumming on the roof on board, wet tyre hiss in place of the tarmac roll
 *  - wind; per side tyre roll + loose-ground crunch (tyres()); tyre slide (loose ground = crackling scrub + rumble,
 *    tarmac = squeal), locked-wheel squeal / plough, impact thumps
 *  - mechanics(): suspension knocks, bump-stop hits, body rattle, brake pads; early reflections off banks / walls
 *  - tunnels (setEnclosure): bass build-up, stereo slap echo off each wall, a diffuse tail that grows with the
 *    tunnel length, a whoosh at each headwall
 * The graph is built straight away; browsers may keep the context suspended until a user gesture (autoplay
 * rules), so every gesture retries resume() until it runs. Silent until the game loop calls setPaused(false)
 * (a failed load never beeps); pause / hidden tab suspend the context. M toggles mute; `?mute=1` starts muted
 * (see `src/shared/mute-param.ts`).
 */
export class CarAudio {
  private readonly car: CarDef;
  private readonly sound: CarSoundDef;
  private readonly idleRpm: number;
  private readonly redline: number;
  private ctx?: BaseAudioContext;
  /** Rendering a replay export (`renderAudioTape`): no gestures, no suspend / resume, always plays. */
  private readonly offline: boolean;
  /** Set while a replay export renders its frames: the calls are taped, not played (`AudioTape`). */
  private tape?: AudioTape;
  private master?: GainNode;
  /** Every source mixes here (before the tunnel EQ / echo). */
  private mix?: GainNode;
  private oscA?: OscillatorNode;
  private oscB?: OscillatorNode;
  private engineFilter?: BiquadFilterNode;
  private engineGain?: GainNode;
  private raspGain?: GainNode;
  private raspFilter?: BiquadFilterNode;
  private intakeGain?: GainNode;
  private intakeFilter?: BiquadFilterNode;
  private whistle?: OscillatorNode;
  private whistleGain?: GainNode;
  private whistleBand?: BiquadFilterNode;
  private whistleBandGain?: GainNode;
  private spoolGain?: GainNode;
  private spoolFilter?: BiquadFilterNode;
  private whine?: OscillatorNode;
  private whineGain?: GainNode;
  private windGain?: GainNode;
  private windFilter?: BiquadFilterNode;
  /** Per side (left, right): hard-ground roll and loose-ground crunch, each through its own band. */
  private rollGain: GainNode[] = [];
  private rollFilter: BiquadFilterNode[] = [];
  private crunchGain: GainNode[] = [];
  private crunchFilter: BiquadFilterNode[] = [];
  /** Slide / lock-up sounds, shared, split to the sides by how much each side slides. */
  private slideSide: GainNode[] = [];
  /** Slow random ride unevenness per side (0..1) and each wheel's last compression / bump-stop / knock time. */
  private bumpy = [0.5, 0.5];
  private compPrev = [NaN, NaN, NaN, NaN];
  private stopPrev = [0, 0, 0, 0];
  private knockAt = [0, 0, 0, 0];
  /** Suspension activity (m/s, eased): body rattle on rough ground. */
  private rough = 0;
  /** The worklet engine (engine-dsp.ts) once its module loaded; before that, or without AudioWorklet, the PeriodicWave. */
  private dsp?: AudioWorkletNode;
  private bayGain?: GainNode;
  /** Positional sources (SOURCES): level norm -> air absorption -> panner; positions in the car's frame. */
  private srcIn: GainNode[] = [];
  private srcAir: BiquadFilterNode[] = [];
  private srcPan: PannerNode[] = [];
  private readonly srcLocal: Vector3[];
  /** Each source's distance from the chase camera (the level reference). */
  private readonly chaseDist: number[];
  private mode: CameraMode = 'chase';
  /** Worklet engine levels (engineNorm()). */
  private dspNorm: EngineLevels = {
    gain: 1,
    idleDb: -20,
    offDb: -20,
    mid: 0.5,
    idleTarget: -9,
    offTarget: -7,
  };
  /** Settles once the worklet engine runs or is given up on (a replay export waits for it before rendering). */
  ready: Promise<void> = Promise.resolve();
  /** Exhaust one-shots (bangs) to both tips; the engine bay (intake, turbo, gearbox); each side's tyres. */
  private tail?: GainNode;
  private bay?: GainNode;
  private tyreBus: GainNode[] = [];
  /** Electric drive: one oscillator per tone of motor-sound.ts. */
  private motor: { osc: OscillatorNode; gain: GainNode }[] = [];
  /** Gear-pair mesh whine (pitch steps with each gear), body rattle, brake pads. */
  private meshWhine?: OscillatorNode;
  private meshGain?: GainNode;
  private rattleGain?: GainNode;
  private padGain?: GainNode;
  private padSqueal?: OscillatorNode;
  private padSquealGain?: GainNode;
  private squealStop = false;
  /** Early reflections off a bank / wall each side (frame.walls). */
  private wallDelay: DelayNode[] = [];
  private wallGain: GainNode[] = [];
  private forest = 0;
  /** The recorded surroundings, and the crashes, scrapes, water, wipers and beeps. */
  private scene?: SceneAudio;
  private events?: EventAudio;
  private recordedTyres?: TyreAudio;
  private enclosure = 0;
  /** Doppler factor (eased) from how fast the exhaust moves away from the camera. */
  private doppler = 1;
  private lastDist = NaN;
  private readonly ratios: number[];
  private readonly reverseRatio: number;
  /** Driveline lash: the time the pedal was last up (a stab from it clunks the slack out). */
  private liftAt = 0;
  private readonly qa = new Quaternion();
  private readonly qb = new Quaternion();
  private readonly va = new Vector3();
  private scrubGain?: GainNode;
  private scrubFilter?: BiquadFilterNode;
  private rumbleGain?: GainNode;
  private squealGain?: GainNode;
  private squealFilter?: BiquadFilterNode;
  private lockSquealGain?: GainNode;
  private lockSquealFilter?: BiquadFilterNode;
  private ploughGain?: GainNode;
  private rainGain?: GainNode;
  private roofGain?: GainNode;
  private hissGain?: GainNode;
  private hissFilter?: BiquadFilterNode;
  /** Rain rate (mm/h) and how wet the road is 0..1 (`setWeather`). */
  private rain = 0;
  private wet = 0;
  /** Tunnel: low-mid build-up on the dry mix, the send to the echo, its tail level and the two wall slaps. */
  private tunnelEq?: BiquadFilterNode;
  private tunnelSend?: GainNode;
  private tunnelTail?: GainNode;
  private slapL?: DelayNode;
  private slapR?: DelayNode;
  private slapBackL?: GainNode;
  private slapBackR?: GainNode;
  private noise?: AudioBuffer;
  /** Pink noise (wind, tyre roll, gravel bed): softer than white, so it reads as air and rubber, not hiss. */
  private pink?: AudioBuffer;
  /** Cabin body: floor boom, panel box, closed-door high cut (setListener). */
  private cabinBoom?: BiquadFilterNode;
  private cabinBox?: BiquadFilterNode;
  private cabinHigh?: BiquadFilterNode;
  /** Open-air / forest reflections send (faded out inside tunnels). */
  private openSend?: GainNode;
  private cabinNow = -1;
  private gust = 0.5;
  /** `?mute=1` starts muted (bots / tests); M still toggles. */
  muted = isMutedByUrl();
  volume = 0.5;

  /** Not playing (loading / pause menu): keep the context suspended. */
  private paused = true;
  private listener = LISTENER.chase;

  // Per-frame state.
  private lastT = 0;
  private boost = 0;
  /** Turbo shaft speed 0..1 (follows boost up, freewheels down slowly). */
  private shaft = 0;
  private lope = 0;
  private gear = 0;
  /** Seconds left of the ignition cut of a shift. */
  private shiftCut = 0;
  /** Seconds left of a misfire (`CarSoundDef.sputter`). */
  private misfire = 0;
  private lastThrottle = 0;
  /** Seconds since the pedal was lifted (Infinity while on it). */
  private offTime = Infinity;
  private pedalUp = false;
  private enclosed = false;

  /** `weather`: rain rate (mm/h) and road wetness of the run (`weather.ts`); the rain sounds are built only when either is above 0. */
  constructor(
    car: CarDef,
    weather = { rain: 0, wet: 0 },
    /** A replay export's offline context (`renderAudioTape`): built on it straight away, at the default volume. */
    offline?: OfflineAudioContext,
  ) {
    this.rain = weather.rain;
    this.wet = weather.wet;
    this.car = car;
    this.sound = car.sound;
    // An electric motor has no idle; the engine levels below divide by it.
    this.idleRpm = Math.max(1, car.physics.engine.idleRpm);
    this.redline = car.physics.engine.redlineRpm;
    this.ratios = car.physics.gearbox.ratios;
    this.reverseRatio = car.physics.gearbox.reverse;
    // Where the sources sit in the car's frame (origin = centre of mass, +x = the car's left, +z = the nose).
    const p = car.physics;
    const ground = -p.comHeight;
    const pipes = car.sound.pipes;
    const side = pipes.exit === 'side';
    const tipZ = car.sound.rearEngine
      ? p.rear.z - 0.8
      : side
        ? p.rear.z + 0.75
        : p.rear.z - 0.95;
    const tipX = side ? p.rear.track / 2 + 0.12 : 0.3;
    const mid = (p.front.z + p.rear.z) / 2;
    this.srcLocal = [
      new Vector3(tipX, ground + 0.3, tipZ),
      new Vector3(-tipX, ground + 0.3, tipZ),
      new Vector3(
        0,
        ground + 0.6,
        car.sound.rearEngine ? p.rear.z - 0.35 : p.front.z - 0.05,
      ),
      new Vector3(p.front.track / 2, ground + 0.25, mid),
      new Vector3(-p.front.track / 2, ground + 0.25, mid),
    ];
    const chase = new Vector3(...NOMINAL_CAM.chase);
    this.chaseDist = this.srcLocal.map((v) => v.distanceTo(chase));
    this.offline = !!offline;
    if (offline) {
      this.muted = false;
      this.paused = false;
      this.start(offline);
      return;
    }
    const gestures = ['keydown', 'pointerdown', 'touchend', 'click'] as const;
    const unlock = () => {
      this.start();
      // Started inside the gesture even while paused (loading, countdown): a context that ran once may resume later
      // without one, and a key held from the countdown sends only repeats, which do not count as a gesture.
      // `sync` then suspends it again if nothing should play.
      const ctx = this.ctx;
      if (ctx instanceof AudioContext && ctx.state === 'suspended')
        void ctx.resume().then(
          () => this.sync(),
          () => {},
        );
      if (this.ctx?.state === 'running')
        for (const g of gestures) window.removeEventListener(g, unlock, true);
    };
    for (const g of gestures) window.addEventListener(g, unlock, true);
    document.addEventListener('visibilitychange', () => this.sync());
    // A gesture earlier on the page (the menu's "Start stage") usually allows it now.
    this.start();
  }

  /** AudioContext state ('none' before it exists), for the car viewer's sound debugger. */
  get state(): string {
    return this.ctx?.state ?? 'none';
  }

  /** Pause / resume all sound (game pause menu). */
  setPaused(p: boolean): void {
    this.paused = p;
    this.sync();
  }

  /** A replay export renders: tape every frame's calls instead of playing them, silent until set back to undefined. */
  setTape(tape: AudioTape | undefined): void {
    this.tape = tape;
    this.sync();
  }

  /** Camera mode = where the listener is (on board hears more intake and gearbox, less exhaust). */
  setListener(mode: CameraMode): void {
    if (this.tape) return this.tape.listener(mode);
    this.listener = LISTENER[mode];
    this.mode = mode;
    const c = this.listener.cabin;
    if (!this.ctx || !this.cabinBoom || c === this.cabinNow) return;
    this.cabinNow = c;
    const t = this.ctx.currentTime;
    // A stripped rally / race shell booms (floor, gearbox, bare panels) and lets the highs through; a road car's
    // deadened cabin is boxy and cuts them.
    const bare = this.sound.cabin === 'stripped';
    this.cabinBoom.gain.setTargetAtTime(c * (bare ? 7 : 4), t, 0.1);
    this.cabinBox!.gain.setTargetAtTime(c * (bare ? 2 : 3), t, 0.1);
    this.cabinHigh!.gain.setTargetAtTime(c * (bare ? -3.5 : -10), t, 0.1);
  }

  /** Engine synth in use (car viewer's sound debugger). */
  get engineMode(): 'worklet' | 'periodic' | 'none' {
    return this.dsp ? 'worklet' : this.oscA ? 'periodic' : 'none';
  }

  /** Run the context only while playing and visible. */
  private sync(): void {
    const ctx = this.ctx;
    if (!ctx || this.offline || !(ctx instanceof AudioContext)) return;
    if (ctx.state === 'closed') return;
    const want =
      !this.paused && !this.tape && document.visibilityState === 'visible';
    // Re-checked when a resume / suspend lands: a pause while one was under way (the pause key also being the gesture
    // that unblocked the sound) left the engine running behind the pause menu.
    if (want && ctx.state !== 'running')
      void ctx.resume().then(
        () => this.sync(),
        () => {},
      );
    if (!want && ctx.state === 'running')
      void ctx.suspend().then(() => this.sync());
  }

  private start(offline?: OfflineAudioContext): void {
    if (this.ctx) return;
    let ctx: BaseAudioContext;
    try {
      ctx = offline ?? new AudioContext();
    } catch {
      return;
    }
    this.ctx = ctx;
    const snd = this.sound;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(ctx.destination);
    // Bangs and tunnels stack up: a gentle compressor keeps the peaks from clipping.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    // Brick-wall limiter after it: nothing stacked (bang + impact + tunnel) can clip the output.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 4;
    limiter.ratio.value = 10;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    comp.connect(limiter).connect(this.master);
    // Nothing below ~30 Hz is heard from a car on these speakers, but an idling engine's sub-cycle rumble would still
    // drive the compressor and pump the whole mix: cut it before the dynamics.
    const bus = ctx.createBiquadFilter();
    bus.type = 'highpass';
    bus.frequency.value = 32;
    bus.Q.value = 0.7;
    bus.connect(comp);
    this.mix = ctx.createGain();
    const mix = this.mix;

    // Tunnel: concrete walls build up the low mids, each wall sends a slap back (its own delay per ear, a
    // flutter between the walls), and a long tunnel adds a diffuse tail; all faded in by setEnclosure().
    this.tunnelEq = ctx.createBiquadFilter();
    this.tunnelEq.type = 'peaking';
    this.tunnelEq.frequency.value = 150;
    this.tunnelEq.Q.value = 0.8;
    this.tunnelEq.gain.value = 0;
    // Cabin vs outside (setListener): floor boom + panel box and a high cut when the listener sits inside.
    const peak = (f: number, q: number, type: BiquadFilterType = 'peaking') => {
      const n = ctx.createBiquadFilter();
      n.type = type;
      n.frequency.value = f;
      n.Q.value = q;
      n.gain.value = 0;
      return n;
    };
    this.cabinBoom = peak(90, 1.2);
    this.cabinBox = peak(230, 0.9);
    this.cabinHigh = peak(2600, 0.7, 'highshelf');
    mix
      .connect(this.cabinBoom)
      .connect(this.cabinBox)
      .connect(this.cabinHigh)
      .connect(this.tunnelEq)
      .connect(bus);
    // Open air: a short dark scatter of trunks and ground (about 0.7 s), a light send, off inside tunnels.
    this.openSend = ctx.createGain();
    this.openSend.gain.value = 0.06;
    const air = ctx.createConvolver();
    air.buffer = openAirImpulse(ctx);
    // High-passed: the engine's body (a periodic wave) must not get a comb filter from the reflections.
    const airHp = ctx.createBiquadFilter();
    airHp.type = 'highpass';
    airHp.frequency.value = 400;
    this.tunnelEq
      .connect(airHp)
      .connect(this.openSend)
      .connect(air)
      .connect(bus);
    this.tunnelSend = ctx.createGain();
    this.tunnelSend.gain.value = 0;
    this.tunnelEq.connect(this.tunnelSend);
    this.tunnelTail = ctx.createGain();
    const verb = ctx.createConvolver();
    verb.buffer = tunnelImpulse(ctx);
    this.tunnelSend.connect(this.tunnelTail).connect(verb).connect(bus);
    const ears = ctx.createChannelMerger(2);
    ears.connect(bus);
    const slap = (ear: number): [DelayNode, GainNode] => {
      const d = ctx.createDelay(0.2);
      d.delayTime.value = 0.03;
      const back = ctx.createGain();
      back.gain.value = 0.3;
      d.connect(back).connect(d);
      this.tunnelSend!.connect(d);
      d.connect(ears, 0, ear);
      return [d, back];
    };
    [this.slapL, this.slapBackL] = slap(0);
    [this.slapR, this.slapBackR] = slap(1);

    // Early reflections off a rock cut / bank / wall beside the road (frame.walls): one echo per side at the wall's
    // round trip, high-passed so the engine's body is not combed.
    const wallSend = ctx.createBiquadFilter();
    wallSend.type = 'highpass';
    wallSend.frequency.value = 160;
    this.tunnelEq.connect(wallSend);
    for (let e = 0; e < 2; e++) {
      const d = ctx.createDelay(0.25);
      d.delayTime.value = 0.05;
      const g = ctx.createGain();
      g.gain.value = 0;
      wallSend.connect(d).connect(g).connect(ears, 0, e);
      this.wallDelay.push(d);
      this.wallGain.push(g);
    }

    // Positional sources: distance level + air absorption (place()) and a panner each, into the mix. The panner only
    // pans (no roll-off of its own); the distance level is relative to the chase camera (the reference mix) and on board the engine bay / tyres come up next to the crew.
    for (let i = 0; i < SOURCES; i++) {
      const g = ctx.createGain();
      g.gain.value = Math.SQRT2;
      const air = ctx.createBiquadFilter();
      air.type = 'lowpass';
      air.frequency.value = 20000;
      air.Q.value = 0.5;
      const pan = ctx.createPanner();
      pan.panningModel = 'equalpower';
      pan.distanceModel = 'linear';
      pan.rolloffFactor = 0;
      g.connect(air).connect(pan).connect(mix);
      this.srcIn.push(g);
      this.srcAir.push(air);
      this.srcPan.push(pan);
    }
    this.tail = ctx.createGain();
    this.tail.gain.value = 0.5;
    this.tail.connect(this.srcIn[TIP_A]);
    this.tail.connect(this.srcIn[TIP_B]);
    this.bay = ctx.createGain();
    this.bay.connect(this.srcIn[BAY]);
    for (let e = 0; e < 2; e++) {
      const b = ctx.createGain();
      b.connect(this.srcIn[TYRE_L + e]);
      this.tyreBus.push(b);
    }
    this.place(undefined, ctx.currentTime, 0);

    // Engine: the firing-order wave, a second copy a few cents off (the other tailpipe / bank, slow beating).
    const wave = engineWave(snd);
    const periodic = ctx.createPeriodicWave(wave.real, wave.imag);
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 1.5;
    const body = ctx.createBiquadFilter();
    body.type = 'lowshelf';
    body.frequency.value = 170;
    // Two channels from here on (exhaust tip A / B): the PeriodicWave's mono is copied to both.
    body.channelCount = 2;
    body.channelCountMode = 'explicit';
    body.channelInterpretation = 'speakers';
    // Big displacement = weight down low; a small engine is thin (-2 dB at 1.3 l, +7 dB at 4 l).
    body.gain.value = (snd.displacement - 1.9) * 3.4;
    const shaper = ctx.createWaveShaper();
    shaper.curve = distortionCurve(5 + 14 * snd.exhaust);
    this.oscA = ctx.createOscillator();
    this.oscA.setPeriodicWave(periodic);
    this.oscA.frequency.value = 8;
    this.oscB = ctx.createOscillator();
    this.oscB.setPeriodicWave(periodic);
    this.oscB.frequency.value = 8;
    this.oscB.detune.value = 9;
    const gB = ctx.createGain();
    gB.gain.value = 0.35;
    this.oscA.connect(shaper);
    this.oscB.connect(gB).connect(shaper);
    shaper.connect(body).connect(this.engineFilter).connect(this.engineGain);
    const tips = ctx.createChannelSplitter(2);
    this.engineGain.connect(tips);
    tips.connect(this.srcIn[TIP_A], 0);
    tips.connect(this.srcIn[TIP_B], 1);
    this.oscA.start();
    this.oscB.start();
    this.bayGain = ctx.createGain();
    this.bayGain.gain.value = 0;
    this.bayGain.connect(this.bay);

    // Noise sources.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const samples = new Samples(ctx);
    this.scene = new SceneAudio(samples, mix);
    this.events = new EventAudio(samples, mix, this.noise);
    this.pink = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const pk = this.pink.getChannelData(0);
    {
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let sum = 0;
      for (let i = 0; i < pk.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        pk[i] = b0 + b1 + b2 + w * 0.1848;
        sum += pk[i] * pk[i];
      }
      // Scaled to the white noise's RMS, so the gains below mean the same for both.
      const k = 0.577 / Math.sqrt(sum / pk.length);
      for (let i = 0; i < pk.length; i++) pk[i] *= k;
    }
    const loop = (buf?: AudioBuffer) => {
      const s = ctx.createBufferSource();
      s.buffer = buf ?? this.noise!;
      s.loop = true;
      s.start(0, Math.random() * 2);
      return s;
    };
    const filter = (type: BiquadFilterType, f: number, q = 1) => {
      const n = ctx.createBiquadFilter();
      n.type = type;
      n.frequency.value = f;
      n.Q.value = q;
      return n;
    };
    const silentTo = (dest: AudioNode) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(dest);
      return g;
    };
    const silent = () => silentTo(mix);
    const bay = this.bay;

    // Exhaust rasp + intake roar of the PeriodicWave engine: noise pulsed by the engine wave (the gain follows the
    // pressure), so the hiss fires with the cylinders instead of sitting under the engine. The worklet engine has its own.
    const pulsed = ctx.createGain();
    pulsed.gain.value = 0;
    this.oscA.connect(pulsed.gain);
    loop().connect(pulsed);
    this.raspFilter = filter('bandpass', 1800, 0.9);
    this.raspGain = silentTo(this.tail);
    pulsed.connect(this.raspFilter).connect(this.raspGain);
    this.intakeFilter = filter('bandpass', 400, 1.4);
    this.intakeGain = silentTo(bay);
    pulsed.connect(this.intakeFilter).connect(this.intakeGain);
    if (snd.motor) {
      for (let i = 0; i < motorTones(snd.motor, 0, 0).length; i++) {
        const osc = ctx.createOscillator();
        const gain = silentTo(bay);
        osc.connect(gain);
        osc.start();
        this.motor.push({ osc, gain });
      }
    } else this.loadEngine(ctx, body, [shaper, pulsed]);

    if (snd.turbo) {
      // Whistle: a narrow band of noise (airy, never a clean beep) with a faint tone at its centre.
      this.whistle = ctx.createOscillator();
      this.whistle.frequency.value = 2000;
      this.whistleGain = silentTo(bay);
      this.whistle.connect(this.whistleGain);
      this.whistle.start();
      this.whistleBand = filter('bandpass', 2000, 18);
      this.whistleBandGain = silentTo(bay);
      loop().connect(this.whistleBand).connect(this.whistleBandGain);
      this.spoolFilter = filter('bandpass', 3000, 1.5);
      this.spoolGain = silentTo(bay);
      loop().connect(this.spoolFilter).connect(this.spoolGain);
    }
    if (snd.gearWhine > 0) {
      // Crown wheel (road speed) and the engaged gear pair (engine speed x its teeth: steps at each shift).
      this.whine = ctx.createOscillator();
      this.whine.type = 'triangle';
      this.whine.frequency.value = 100;
      this.whineGain = silentTo(bay);
      this.whine.connect(this.whineGain);
      this.whine.start();
      this.meshWhine = ctx.createOscillator();
      this.meshWhine.type = 'triangle';
      this.meshWhine.frequency.value = 500;
      this.meshGain = silentTo(bay);
      this.meshWhine.connect(this.meshGain);
      this.meshWhine.start();
    }

    // Wind over the body (around the listener).
    this.windFilter = filter('bandpass', 700, 0.6);
    this.windGain = silent();
    loop(this.pink).connect(this.windFilter).connect(this.windGain);
    // Per side: tyre / road roll (peaks around 1 kHz: tread air pumping and block impacts, above the engine's body)
    // and the loose-ground crunch, a pink noise broken into stone-sized grains.
    const bed = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const bd = bed.getChannelData(0);
    let be = 0;
    for (let i = 0; i < bd.length; i++) {
      if (Math.random() < 1 / 420) be = 0.4 + Math.random() * 0.6;
      be *= 0.994;
      bd[i] = pk[i] * (0.25 + 1.6 * be);
    }
    for (let e = 0; e < 2; e++) {
      this.rollFilter.push(filter('bandpass', 900, 0.8));
      this.rollGain.push(silentTo(this.tyreBus[e]));
      loop(this.pink).connect(this.rollFilter[e]).connect(this.rollGain[e]);
      this.crunchFilter.push(filter('bandpass', 900, 0.7));
      this.crunchGain.push(silentTo(this.tyreBus[e]));
      loop(bed).connect(this.crunchFilter[e]).connect(this.crunchGain[e]);
      this.slideSide.push(silentTo(this.tyreBus[e]));
    }
    const slideBus = ctx.createGain();
    for (const s of this.slideSide) slideBus.connect(s);
    this.recordedTyres = new TyreAudio(samples, slideBus);

    // Slide on loose ground: grainy scrub (noise broken into random pops, so it crackles
    // like stones being ploughed instead of hissing) plus a low rumble of the tyre pushing a wedge.
    const grains = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const g = grains.getChannelData(0);
    let env = 0;
    for (let i = 0; i < g.length; i++) {
      if (Math.random() < 1 / 260) env = 0.5 + Math.random() * 0.5;
      env *= 0.9965;
      g[i] = (Math.random() * 2 - 1) * (0.12 + env);
    }
    const grainSrc = ctx.createBufferSource();
    grainSrc.buffer = grains;
    grainSrc.loop = true;
    grainSrc.start();
    this.scrubFilter = filter('bandpass', 1100, 0.9);
    this.scrubGain = silentTo(slideBus);
    grainSrc.connect(this.scrubFilter).connect(this.scrubGain);
    this.rumbleGain = silentTo(slideBus);
    loop().connect(filter('lowpass', 260)).connect(this.rumbleGain);

    // Slide on tarmac: resonant squeal (narrow band-passed noise whose centre wobbles).
    this.squealFilter = filter('bandpass', 1500, 14);
    this.squealGain = silentTo(slideBus);
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 7;
    const wobbleDepth = ctx.createGain();
    wobbleDepth.gain.value = 90;
    wobble.connect(wobbleDepth).connect(this.squealFilter.frequency);
    wobble.start();
    loop().connect(this.squealFilter).connect(this.squealGain);
    // Locked-wheel braking. Hard ground: a lower, steadier squeal whose pitch falls as the car slows.
    // Loose ground: a juddering plough (low noise with a ~12 Hz amplitude wobble, like wheels
    // stuttering over the stones they push).
    this.lockSquealFilter = filter('bandpass', 900, 9);
    this.lockSquealGain = silentTo(slideBus);
    loop().connect(this.lockSquealFilter).connect(this.lockSquealGain);
    const ploughAm = ctx.createGain();
    ploughAm.gain.value = 0.55;
    const judder = ctx.createOscillator();
    judder.type = 'triangle';
    judder.frequency.value = 12;
    const judderDepth = ctx.createGain();
    judderDepth.gain.value = 0.45;
    judder.connect(judderDepth).connect(ploughAm.gain);
    judder.start();
    this.ploughGain = silentTo(slideBus);
    loop()
      .connect(filter('lowpass', 520))
      .connect(ploughAm)
      .connect(this.ploughGain);

    // Body rattle: panels, trim and loose kit shaken by a rough road (grains of noise, a stripped shell louder).
    this.rattleGain = silent();
    const rattleSrc = ctx.createBufferSource();
    rattleSrc.buffer = grains;
    rattleSrc.loop = true;
    rattleSrc.start(0, 1.3);
    rattleSrc.connect(filter('bandpass', 2300, 1.3)).connect(this.rattleGain);
    // Brake pads: a dry hiss on the discs (front wheels) and, now and then, the squeal of a nearly stopped car.
    const pads = ctx.createGain();
    for (const b of this.tyreBus) pads.connect(b);
    this.padGain = silentTo(pads);
    loop(this.pink)
      .connect(filter('bandpass', 3600, 0.9))
      .connect(this.padGain);
    const pitch = new Rng(
      Math.round(snd.displacement * 977) + this.redline,
    ).next();
    this.padSqueal = ctx.createOscillator();
    this.padSqueal.frequency.value = 2700 + 1600 * pitch;
    this.padSquealGain = silentTo(pads);
    this.padSqueal.connect(this.padSquealGain);
    this.padSqueal.start();

    // Rain: a dense field of tiny drop impacts (each a click that dies in ~1 ms), bright around the car, duller and
    // lower on the roof; wet tyres hiss (high band noise). Dry runs build none of it.
    if (this.rain > 0 || this.wet > 0)
      this.buildRain(ctx, loop, filter, silent);
    this.lastT = ctx.currentTime;
    this.sync();
  }

  private buildRain(
    ctx: BaseAudioContext,
    loop: () => AudioNode,
    filter: (type: BiquadFilterType, f: number, q?: number) => BiquadFilterNode,
    silent: () => GainNode,
  ): void {
    const ticks = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const tk = ticks.getChannelData(0);
    const rng = new Rng(0x7a1d);
    let drop = 0;
    for (let i = 0; i < tk.length; i++) {
      if (rng.next() < 1 / 40) drop = 0.3 + rng.next() * 0.7;
      drop *= 0.93;
      tk[i] = (rng.next() * 2 - 1) * (0.05 + drop);
    }
    const tickSrc = ctx.createBufferSource();
    tickSrc.buffer = ticks;
    tickSrc.loop = true;
    tickSrc.start();
    this.rainGain = silent();
    tickSrc.connect(filter('highpass', 1800, 0.5)).connect(this.rainGain);
    this.roofGain = silent();
    tickSrc.connect(filter('bandpass', 700, 0.6)).connect(this.roofGain);
    this.hissFilter = filter('highpass', 2500, 0.6);
    this.hissGain = silent();
    loop().connect(this.hissFilter).connect(this.hissGain);
  }

  /** Rain rate (mm/h, 0 = none falling) and how wet the road is (0..1); `weather.ts`. */
  setWeather(rain: number, wet: number): void {
    if (this.tape) return this.tape.weather(rain, wet);
    this.rain = rain;
    this.wet = wet;
  }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    return this.muted;
  }

  /** A replay export loads the recordings before it renders. */
  async prepareScene(scenes: SceneSound[]): Promise<void> {
    await Promise.all([
      this.scene?.prepare(scenes),
      this.events?.prepare(),
      this.recordedTyres?.prepare(),
    ]);
  }

  /** 0..1 loose stones under the wheels. */
  private stones(s: CarSoundFrame): number {
    let crunch = 0;
    for (const id of STONY)
      crunch += ROLL_SOUND[id].crunch * (s.surfaces[id] ?? 0);
    return Math.min(1, crunch);
  }

  private sceneUpdate(s: CarSoundFrame, t: number): void {
    this.scene!.update(
      s.scene!,
      {
        speed: s.speed,
        crunch: this.stones(s) * (this.sound.motor ? EV_ROLL : 1),
        rain: this.rain,
        enclosure: this.enclosure,
      },
      t,
    );
  }

  /**
   * The portal around the car (World.tunnelAt), undefined in the open: echo level, a slap off each wall at its
   * distance (narrow = tighter, stronger flutter), a tail that grows with the tunnel length, bass build-up.
   */
  setEnclosure(tunnel: TunnelAcoustics | undefined, speed = 0): void {
    if (this.tape) return this.tape.enclosure(tunnel, speed);
    const ctx = this.ctx;
    if (!ctx || !this.tunnelSend) return;
    const t = ctx.currentTime;
    const f = tunnel?.enclosure ?? 0;
    this.enclosure = f;
    this.tunnelSend.gain.setTargetAtTime(f * 0.5, t, 0.12);
    this.tunnelEq!.gain.setTargetAtTime(f * 6, t, 0.15);
    // Trees close by scatter more back (frame.forest).
    this.openSend!.gain.setTargetAtTime(
      0.06 * (1 - f) * (1 + 1.5 * this.forest),
      t,
      0.2,
    );
    // Crossing a headwall: the pressure whump of the opening going past.
    const inside = f > 0;
    if (inside !== this.enclosed && speed > 6)
      this.whoosh(Math.min(1, speed / 35));
    this.enclosed = inside;
    if (!tunnel) return;
    this.tunnelTail!.gain.setTargetAtTime(
      0.25 + 0.75 * Math.min(1, tunnel.length / 90),
      t,
      0.2,
    );
    const width = tunnel.wallL + tunnel.wallR;
    const back = Math.min(0.45, Math.max(0.15, 0.55 - width * 0.02));
    this.slapL!.delayTime.setTargetAtTime(slapDelay(tunnel.wallL), t, 0.1);
    this.slapR!.delayTime.setTargetAtTime(slapDelay(tunnel.wallR), t, 0.1);
    this.slapBackL!.gain.setTargetAtTime(back, t, 0.1);
    this.slapBackR!.gain.setTargetAtTime(back, t, 0.1);
  }

  update(s: CarSoundFrame): void {
    if (this.tape) return this.tape.update(s);
    const ctx = this.ctx;
    // A suspended context (pause, hidden tab, sound blocked) keeps currentTime still: every setTargetAtTime would
    // pile up in the params' timelines and each call gets slower (ms per frame after a few minutes). An offline
    // context is suspended at each frame on purpose (`renderAudioTape`) and moves on after.
    if (!ctx || !this.oscA || (ctx.state !== 'running' && !this.offline))
      return;
    const t = ctx.currentTime;
    const dt = Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    const snd = this.sound;
    const lis = this.listener;
    const { rpm, throttle, pedal, speed } = s;
    const rpmN = clamp01(rpm / this.redline);
    // 1 while the engine turns at idle or more; fades to 0 as a switched-off engine spins down.
    const turning = snd.motor ? 0 : clamp01(rpm / this.idleRpm);

    // Pedal lift (pops, anti-lag, compressor surge) and gear changes (ignition cut + clunk).
    if (pedal > 0.5) {
      // Back on the power after a lift in a low gear: the driveline takes up its lash with a knock.
      if (
        !snd.motor &&
        !this.pedalUp &&
        this.offTime > 0.25 &&
        this.offTime < 20 &&
        s.gear >= 1 &&
        s.gear <= 3 &&
        t - this.liftAt > 0.4
      ) {
        this.liftAt = t;
        this.clunk(0.12 + 0.1 * Math.random());
      }
      this.pedalUp = true;
      this.offTime = Infinity;
    } else if (pedal < 0.15 && this.pedalUp) {
      this.pedalUp = false;
      this.offTime = 0;
      // Blow-off on a boosted lift (`turbo.bov`): a compressor-surge flutter, a vent's "pssh" or a recirculating valve's
      // faint rush back into the intake. Anti-lag cracks the throttle back open right after: shorter, weaker.
      if (snd.turbo && this.boost > 0.45) {
        const b = this.boost * (snd.turbo.antiLag ? 0.75 : 1);
        if (snd.turbo.bov === 'flutter') this.flutter(b);
        else if (snd.turbo.bov === 'vent') this.vent(b, true);
        else this.vent(b * 0.35, false);
      }
    }
    if (this.offTime !== Infinity) this.offTime += dt;
    if (s.gear !== this.gear) {
      const up = s.gear > this.gear && this.gear >= 1;
      const seq = snd.gearbox === 'sequential';
      if (this.gear !== 0 && s.gear !== 0 && !snd.motor) {
        this.shiftCut = seq ? 0.07 : 0.16;
        this.clunk(seq ? 1 : 0.25, seq);
        // Flat upshift: the cut fires unburnt fuel into the hot exhaust.
        if (up && pedal > 0.6 && (snd.turbo?.antiLag || snd.pops > 0.4))
          this.bang(0.4 + 0.4 * Math.random(), 0.6);
      }
      this.gear = s.gear;
    }
    this.shiftCut = Math.max(0, this.shiftCut - dt);
    const limiter = rpm > this.redline * 0.985 && pedal > 0.7 && throttle < 0.2;

    // Overrun crackle off a high-rpm lift; anti-lag keeps banging (and the turbo spinning) while off the pedal.
    const off = pedal < 0.12 && rpmN > 0.4 && speed > 2;
    const als = !!snd.turbo?.antiLag && off && rpm > 3000 && this.offTime < 3;
    let popRate = off ? snd.pops * 14 * Math.exp(-this.offTime / 0.8) : 0;
    if (limiter) popRate += snd.pops * 6;
    if (Math.random() < popRate * dt)
      this.bang(
        (0.15 + 0.45 * Math.random()) * snd.pops,
        0.2 + 0.3 * Math.random(),
      );
    if (als && Math.random() < 8 * dt)
      this.bang(0.55 + 0.45 * Math.random(), 0.75);

    // Misfires of a tired, carburetted engine: a skipped firing or two (the level drops for 1-2 cycles), now and then
    // a spit back through the carburettor. Most at idle and when the throttle opens at low rpm.
    const sputter = snd.sputter ?? 0;
    this.misfire = Math.max(0, this.misfire - dt);
    if (sputter > 0 && turning > 0.95) {
      const lowRpm = clamp01(1 - rpm / (this.redline * 0.5));
      const tipIn =
        Math.max(0, throttle - this.lastThrottle) / Math.max(dt, 1e-3);
      const rate =
        sputter *
        (0.6 +
          3 * idle0(rpm, this.idleRpm, throttle) +
          Math.min(6, tipIn * 0.8) * lowRpm);
      if (this.misfire === 0 && Math.random() < rate * dt) {
        this.misfire = ((1 + Math.random()) * 120) / rpm;
        if (Math.random() < 0.3)
          this.bang((0.08 + 0.12 * Math.random()) * sputter, 0.35);
      }
    }
    this.lastThrottle = throttle;

    // Idle lope of a race cam + a little combustion jitter everywhere.
    this.lope += (Math.random() * 2 - 1 - this.lope) * Math.min(1, dt * 7);
    const idle = idle0(rpm, this.idleRpm, throttle);
    const wob = this.lope * (0.004 + snd.cam * 0.05 * idle);
    const cycle = (rpm / 120) * (1 + wob) * (this.misfire > 0 ? 0.985 : 1);

    // Engine level and tone: bigger engines and open exhausts are louder and darker at rest, brighter on load.
    // Loudness follows displacement: a 1.3 l is ~60% of a 4 l V8.
    const size = 0.5 + 0.22 * snd.displacement;
    // The worklet's pulses already grow with the cylinders: a smaller spread (a 5.4 l V8 ~3 dB over a 1.6 l four).
    const dspSize = 0.75 + 0.1 * snd.displacement;
    const lope = 1 + snd.cam * 0.35 * this.lope * idle;
    const dark = Math.min(1.2, Math.max(0.8, 1.3 - 0.1 * snd.displacement));
    const tone =
      ((250 + 900 * snd.exhaust) * dark +
        throttle * (1100 + 1500 * snd.exhaust) +
        rpm * 0.15) *
      lis.tone;
    if (this.dsp) {
      // Worklet engine: the cut, misfire and load live in the pulses themselves; it gets the rpm, load and the Doppler
      // shift of the listener. Its overrun / idle is (rightly) far quieter than full load: lifted part-way here, so
      // the car does not vanish off the throttle.
      this.dsp.port.postMessage({
        rpm: cycle * 120,
        load: Math.max(throttle, als ? 0.35 : 0),
        cut:
          this.shiftCut > 0 ? 0.9 : limiter ? 0.55 : this.misfire > 0 ? 1 : 0,
        vary: 1 + idle + 2 * sputter,
        pitch: this.doppler,
      });
      // Off the throttle the engine model is far below full load; the level follows a per-car target instead that
      // only rises with the throttle (engineNorm()).
      const lift = 1 - throttle;
      const n = this.dspNorm;
      const hi = clamp01(
        (rpm - this.idleRpm) / (0.6 * this.redline - this.idleRpm),
      );
      const bare =
        ((1 - hi) * n.idleDb + hi * n.offDb) *
        (1 -
          (throttle < 0.5
            ? n.mid * throttle * 2
            : n.mid + (1 - n.mid) * (throttle * 2 - 1)));
      const target = ((1 - hi) * n.idleTarget + hi * n.offTarget) * lift;
      const comp = 10 ** ((target - bare) / 20);
      const level = 2.1 * n.gain * dspSize * lope * turning * lis.all;
      this.engineGain!.gain.setTargetAtTime(
        level * (0.7 + 0.4 * snd.exhaust) * comp * lis.exhaust,
        t,
        0.03,
      );
      this.bayGain!.gain.setTargetAtTime(
        level * (1 + lift * (1 - hi)) * lis.intake,
        t,
        0.03,
      );
      // The pipes already shape the spectrum: the low-pass only darkens the overrun and the far / on-board views.
      this.engineFilter!.frequency.setTargetAtTime(
        Math.min(18000, tone * 2.4),
        t,
        0.04,
      );
    } else {
      this.oscA.frequency.setTargetAtTime(cycle, t, 0.02);
      this.oscB!.frequency.setTargetAtTime(cycle, t, 0.02);
      const cut =
        (this.shiftCut > 0 ? 0.3 : 1) *
        (limiter ? 0.45 : 1) *
        (this.misfire > 0 ? 0.3 : 1);
      this.engineGain!.gain.setTargetAtTime(
        (0.12 + 0.13 * throttle + 0.05 * rpmN) *
          size *
          (0.7 + 0.4 * snd.exhaust) *
          cut *
          lope *
          turning *
          lis.exhaust *
          lis.all,
        t,
        cut < 1 ? 0.012 : 0.04,
      );
      this.engineFilter!.frequency.setTargetAtTime(tone, t, 0.04);
      this.raspGain!.gain.setTargetAtTime(
        snd.exhaust *
          0.08 *
          (0.25 + 0.75 * throttle) *
          Math.min(1, rpmN * 1.5) *
          cut *
          lis.exhaust *
          lis.all,
        t,
        0.04,
      );
      this.raspFilter!.frequency.setTargetAtTime(1300 + rpm * 0.22, t, 0.05);
      this.intakeGain!.gain.setTargetAtTime(
        snd.intake *
          0.11 *
          throttle *
          (0.3 + 0.7 * rpmN) *
          cut *
          lis.intake *
          lis.all,
        t,
        0.04,
      );
      this.intakeFilter!.frequency.setTargetAtTime(200 + rpm * 0.07, t, 0.05);
    }

    // Turbo spools with load above ~40% rpm, anti-lag holds it up off the throttle. Boost drops fast on a lift, the
    // shaft freewheels down over a second or so: its whistle (pitch = shaft speed, not engine rpm) falls after the
    // lift instead of stopping. Louder with air flowing through the compressor.
    if (snd.turbo) {
      const target = als ? 0.7 : throttle * clamp01((rpmN - 0.3) / 0.3);
      const tc = target > this.boost ? 0.45 : 0.3;
      this.boost += (target - this.boost) * Math.min(1, dt / tc);
      const b = this.boost;
      const stc = b > this.shaft ? 0.45 : 1.4;
      this.shaft += (b - this.shaft) * Math.min(1, dt / stc);
      const sh = this.shaft;
      const flow = als ? 0.7 : throttle;
      const pitch = 1800 + sh * 4200;
      this.whistle!.frequency.setTargetAtTime(pitch, t, 0.05);
      this.whistleBand!.frequency.setTargetAtTime(pitch, t, 0.05);
      // A road car's airbox and intake silencer muffle the compressor; a rally car's open intake does not.
      const airbox = snd.cabin === 'road' ? 0.4 : 1;
      const outside = lis.cabin > 0 ? 1 : WHISTLE_OUTSIDE;
      const whistle =
        outside *
        sh *
        sh *
        (0.35 + 0.65 * flow) *
        airbox *
        lis.intake *
        lis.all;
      this.whistleGain!.gain.setTargetAtTime(whistle * 0.004, t, 0.05);
      // A Q 18 band keeps ~1% of the noise power: x 0.25 sits it just under a pure tone of the same gain.
      this.whistleBandGain!.gain.setTargetAtTime(whistle * 0.25, t, 0.05);
      this.spoolGain!.gain.setTargetAtTime(
        b * flow * 0.03 * airbox * lis.intake * lis.all,
        t,
        0.05,
      );
      this.spoolFilter!.frequency.setTargetAtTime(2000 + b * 2000, t, 0.05);
    }
    if (snd.motor) {
      const load = motorLoad(this.car.physics.engine, rpm, throttle);
      const tones = motorTones(snd.motor, rpm, load);
      this.motor.forEach(({ osc, gain }, i) => {
        osc.frequency.setTargetAtTime(tones[i].hz * this.doppler, t, 0.02);
        gain.gain.setTargetAtTime(tones[i].gain * lis.whine * lis.all, t, 0.04);
      });
    }
    // Straight-cut gears: crown wheel mesh (~41 teeth) at the wheel speed, loud on drive and on overrun.
    if (this.whine) {
      this.whine.frequency.setTargetAtTime(
        Math.max(20, s.wheelHz * 41),
        t,
        0.03,
      );
      this.whineGain!.gain.setTargetAtTime(
        snd.gearWhine *
          0.015 *
          Math.min(1, speed / 12) *
          (0.5 + 0.5 * Math.max(throttle, off ? 0.7 : 0)) *
          lis.whine *
          lis.all,
        t,
        0.05,
      );
      // The engaged gear pair: input pinion teeth (fewer on a tall ratio) x engine speed. Steps at every shift.
      const ratio =
        s.gear > 0
          ? this.ratios[s.gear - 1]
          : s.gear < 0
            ? this.reverseRatio
            : 0;
      const teeth = ratio ? Math.round(56 / (1 + ratio)) : 0;
      this.meshWhine!.frequency.setTargetAtTime(
        Math.max(30, (rpm / 60) * teeth),
        t,
        0.006,
      );
      this.meshGain!.gain.setTargetAtTime(
        ratio && this.shiftCut === 0
          ? snd.gearWhine *
              (s.gear < 0 ? 0.025 : 0.007) *
              clamp01(rpm / (this.idleRpm * 2)) *
              (0.4 + 0.6 * Math.max(throttle, off ? 0.6 : 0)) *
              lis.whine *
              lis.all
          : 0,
        t,
        0.01,
      );
    }

    // Gusts: a slow mean-reverting random walk modulates the wind level and its tone.
    this.gust = clamp01(
      this.gust + (0.5 - this.gust) * dt * 0.4 + (Math.random() - 0.5) * dt * 3,
    );
    this.windGain!.gain.setTargetAtTime(
      Math.min(0.16, (speed / 45) ** 2 * 0.08) *
        (0.7 + 0.6 * this.gust) *
        (snd.motor ? EV_WIND : 1) *
        lis.wind *
        lis.all,
      t,
      0.1,
    );
    this.windFilter!.frequency.setTargetAtTime(
      (400 + speed * (snd.motor ? 4 : 14)) * (0.85 + 0.3 * this.gust),
      t,
      0.1,
    );
    this.tyres(s, t, dt);
    // (a muted game fetches no sound file)
    if (s.scene && !this.muted) this.sceneUpdate(s, t);
    // Rain: louder the harder it falls (~2 mm/h light, ~8 heavy); the roof drums mostly on board.
    if (this.rainGain) {
      const pour = Math.min(1, Math.sqrt(this.rain / 8));
      const onBoard = lis.rain > 1.1 ? 1 : 0;
      this.rainGain.gain.setTargetAtTime(
        0.05 * pour * lis.rain * lis.all,
        t,
        0.3,
      );
      this.roofGain!.gain.setTargetAtTime(
        0.09 * pour * (0.25 + onBoard) * lis.all,
        t,
        0.3,
      );
      this.hissGain!.gain.setTargetAtTime(
        Math.min(0.12, speed * 0.004) *
          this.wet *
          (1 - 0.5 * s.loose) *
          lis.all,
        t,
        0.1,
      );
      this.hissFilter!.frequency.setTargetAtTime(1800 + speed * 30, t, 0.1);
    }

    // Blend the slide sound profile of the surfaces under the wheels (weights sum to ~1).
    const p = { scrub: 0, freq: 0, freqSpeed: 0, q: 0, rumble: 0, squeal: 0 };
    let total = 0;
    for (const id in s.surfaces) {
      const w = s.surfaces[id as SurfaceId] ?? 0;
      const sl = SLIDE_SOUND[id as SurfaceId];
      if (!sl || w <= 0) continue;
      total += w;
      p.scrub += sl.scrub * w;
      p.freq += sl.freq * w;
      p.freqSpeed += sl.freqSpeed * w;
      p.q += sl.q * w;
      p.rumble += sl.rumble * w;
      p.squeal += sl.squeal * w;
    }
    if (total > 0) for (const k in p) p[k as keyof typeof p] /= total;
    else p.scrub = p.rumble = p.squeal = 0;
    // Which side the slide is on (frame.wheels): the scrub pans to the sliding tyres.
    let sl = 0;
    let sr = 0;
    let spin = 0;
    for (const w of s.wheels ?? []) {
      if (!w.contact) continue;
      spin = Math.max(spin, w.spin ?? 0);
      if (w.left) sl = Math.max(sl, w.slide);
      else sr = Math.max(sr, w.slide);
    }
    const share = sl + sr > 0.5 ? sl / (sl + sr) : 0.5;
    this.slideSide[0].gain.setTargetAtTime(share, t, 0.08);
    this.slideSide[1].gain.setTargetAtTime(1 - share, t, 0.08);
    const slide = s.slide;
    const over = Math.max(0, slide - 1.5);
    const grip = Math.min(1, over / 6);
    const locked =
      Math.min(1, Math.max(0, s.lock - 0.06) / 0.2) * Math.min(1, speed / 2);
    // The recordings: a spinning wheel throws stones back even at a standstill, a sliding one ploughs through them.
    const stones = this.stones(s);
    const spinning = Math.min(1, Math.max(0, spin - 0.8) / 5);
    const synth =
      s.scene?.tyres === false
        ? this.recordedTyres!.update(NO_SLIDE, t)
        : this.recordedTyres!.update(
            {
              squeal:
                Math.min(1, p.squeal) *
                Math.max(
                  Math.min(1, Math.max(0, slide - 3) / 7) *
                    Math.min(1, speed / 6),
                  locked,
                ),
              slide:
                stones *
                Math.max(grip * Math.min(1, speed / 4), locked) *
                (1 - 0.7 * spinning),
              spin: stones * spinning,
              fast: Math.max(slide, spin),
            },
            t,
          );
    if (s.scene?.tyres === false) synth.squeal = synth.slide = 1;
    this.scrubGain!.gain.setTargetAtTime(
      Math.min(0.45, over * 0.07) *
        p.scrub *
        Math.min(1, speed / 4) *
        (1 - stones * (1 - synth.slide)),
      t,
      0.06,
    );
    this.scrubFilter!.frequency.setTargetAtTime(
      p.freq + speed * p.freqSpeed + over * 40,
      t,
      0.1,
    );
    this.scrubFilter!.Q.setTargetAtTime(p.q, t, 0.1);
    this.rumbleGain!.gain.setTargetAtTime(grip * 0.45 * p.rumble, t, 0.1);
    this.squealGain!.gain.setTargetAtTime(
      Math.min(0.16, Math.max(0, slide - 3) * 0.024) *
        p.squeal *
        Math.min(1, speed / 6) *
        synth.squeal,
      t,
      0.05,
    );
    this.squealFilter!.Q.setTargetAtTime(10 + grip * 8, t, 0.1);
    this.lockSquealGain!.gain.setTargetAtTime(
      locked * 0.22 * Math.min(1, p.squeal) * synth.squeal,
      t,
      0.04,
    );
    this.lockSquealFilter!.frequency.setTargetAtTime(500 + speed * 14, t, 0.1);
    this.ploughGain!.gain.setTargetAtTime(
      locked * 0.45 * Math.min(1, p.rumble),
      t,
      0.05,
    );
    // Stones thrown up by the tyres: ticks off the underbody and arches, more on loose ground and in slides.
    const stoneRate =
      Math.min(1, speed / 25) * s.loose * (6 + 14 * Math.min(1, over / 6));
    if (Math.random() < stoneRate * dt)
      this.stone(0.4 + 0.6 * Math.random(), s.scene?.tyres !== false);
    const hit = s.impact > 3000 ? Math.min(1, s.impact / 20000) : 0;
    if (hit > 0) this.thump(hit);
    if (s.events && !this.muted)
      this.events!.update(s.events, hit, this.listener.cabin > 0, t);
    this.mechanics(s, t, dt);
    this.place(s.view, t, dt);
    // Early reflections: a bank / rock cut / wall within ~20 m sends an echo back from its side.
    const walls = s.walls;
    for (let e = 0; e < 2; e++) {
      const d = walls ? (e === 0 ? walls.left : walls.right) : Infinity;
      const near = Number.isFinite(d) ? clamp01(1 - d / 20) : 0;
      // (a slow glide: a fast one bends the echo's pitch)
      if (near > 0)
        this.wallDelay[e].delayTime.setTargetAtTime((2 * d) / 343, t, 0.25);
      this.wallGain[e].gain.setTargetAtTime(
        0.3 * near * (this.enclosed ? 0 : 1),
        t,
        0.1,
      );
    }
    this.forest = s.forest ?? 0;
  }

  /**
   * Loads the worklet engine (engine-dsp.ts) and swaps it in for the PeriodicWave one (`fallback`: the nodes feeding
   * the engine chain) once it runs. Stays on the PeriodicWave engine where AudioWorklet is missing (old browsers,
   * insecure origins) or the module fails.
   */
  private loadEngine(
    ctx: BaseAudioContext,
    body: BiquadFilterNode,
    fallback: AudioNode[],
  ): void {
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return;
    const cfg = engineDspConfig(this.car, ctx.sampleRate);
    this.dspNorm = engineNorm(cfg, this.idleRpm, this.redline, this.sound.cam);
    this.ready = ctx.audioWorklet.addModule(engineModuleUrl()).then(
      () => {
        if (ctx.state === 'closed') return;
        const node = new AudioWorkletNode(ctx, 'rally-engine', {
          numberOfInputs: 0,
          numberOfOutputs: 3,
          outputChannelCount: [1, 1, 1],
          processorOptions: cfg,
        });
        const tips = ctx.createChannelMerger(2);
        node.connect(tips, 0, 0);
        node.connect(tips, 1, 1);
        node.connect(this.bayGain!, 2);
        for (const n of fallback) n.disconnect();
        this.oscA?.stop();
        this.oscB?.stop();
        tips.connect(body);
        // The pulses already carry the engine size (longer, softer blow-downs): only a touch of the shelf, and a
        // plain low-pass (the waveshaper engine's resonant one rang on the worklet's harmonics).
        body.gain.value = Math.min(
          3,
          Math.max(-2, (this.sound.displacement - 1.9) * 1.2),
        );
        this.engineFilter!.Q.value = 0.7;
        this.dsp = node;
      },
      () => {},
    );
  }

  /**
   * Puts the sources around the listener: the camera (frame.view, else this camera mode's nominal place behind / in
   * the car), level by distance relative to the chase view, air absorption, and the Doppler shift of the exhaust.
   */
  private place(view: CarSoundFrame['view'], t: number, dt: number): void {
    const v = this.va;
    const car = this.qa;
    const camInv = this.qb;
    let cam: Vec;
    if (view) {
      car.set(view.carQuat.x, view.carQuat.y, view.carQuat.z, view.carQuat.w);
      camInv
        .set(view.camQuat.x, view.camQuat.y, view.camQuat.z, view.camQuat.w)
        .invert();
      cam = view.camPos;
    } else {
      car.identity();
      camInv.copy(FACING_NOSE).invert();
      const c = NOMINAL_CAM[this.mode];
      cam = { x: c[0], y: c[1], z: c[2] };
    }
    let tips = 0;
    for (let i = 0; i < SOURCES; i++) {
      v.copy(this.srcLocal[i]).applyQuaternion(car);
      if (view) v.add(view.carPos);
      v.set(v.x - cam.x, v.y - cam.y, v.z - cam.z).applyQuaternion(camInv);
      const d = v.length();
      const pan = this.srcPan[i];
      pan.positionX.setTargetAtTime(v.x, t, 0.02);
      pan.positionY.setTargetAtTime(v.y, t, 0.02);
      pan.positionZ.setTargetAtTime(v.z, t, 0.02);
      const level = Math.min(
        1.8,
        Math.max(0.25, distGain(d) / distGain(this.chaseDist[i])),
      );
      // Equal-power panning leaves a centred source at -3 dB per ear: x sqrt 2 restores the reference level.
      this.srcIn[i].gain.setTargetAtTime(level * Math.SQRT2, t, 0.03);
      this.srcAir[i].frequency.setTargetAtTime(
        Math.min(20000, Math.max(1200, 22000 / (1 + d / 30))),
        t,
        0.05,
      );
      if (i === TIP_A || i === TIP_B) tips += d / 2;
    }
    // Receding exhaust = lower pitch (only a trackside camera sees much of it; the chase camera rides along). A camera
    // cut jumps the distance: no speed, the pitch stays where it is.
    let target = 1;
    if (view && dt > 0 && Number.isFinite(this.lastDist)) {
      const away = (tips - this.lastDist) / dt;
      target =
        Math.abs(away) > 200
          ? this.doppler
          : Math.min(1.15, Math.max(0.87, 343 / (343 + away)));
    }
    this.doppler += (target - this.doppler) * Math.min(1, dt * 6);
    // (the audio clock stands still on some frames: keep the distance until it moves)
    if (!view) this.lastDist = NaN;
    else if (dt > 0) this.lastDist = tips;
  }

  /**
   * Tyres per side (frame.wheels; without them both sides use the blended surfaces): roll and loose-ground crunch from
   * each side's surfaces, a slow random unevenness and the suspension's movement on top, the band rising with speed.
   */
  private tyres(s: CarSoundFrame, t: number, dt: number): void {
    const lis = this.listener;
    const speed = s.speed;
    const susp = [0, 0];
    if (s.wheels)
      for (let i = 0; i < s.wheels.length && i < 4; i++) {
        const w = s.wheels[i];
        const prev = this.compPrev[i];
        if (dt > 0 && Number.isFinite(prev))
          susp[w.left ? 0 : 1] += Math.abs(w.compression - prev) / dt;
      }
    let rough = 0;
    for (let e = 0; e < 2; e++) {
      let roll = 0;
      let freq = 0;
      let q = 0;
      let bumpy = 0;
      let crunch = 0;
      let crunchFreq = 0;
      let n = 0;
      const add = (id: SurfaceId, w: number) => {
        const r = ROLL_SOUND[id];
        if (!r || w <= 0) return;
        n += w;
        roll += r.roll * w;
        freq += r.freq * w;
        q += r.q * w;
        bumpy += r.rough * w;
        crunch += r.crunch * w;
        crunchFreq += r.crunchFreq * w;
      };
      if (s.wheels) {
        for (const w of s.wheels)
          if (w.contact && w.left === (e === 0)) add(w.surface, 1);
      } else
        for (const id in s.surfaces)
          add(id as SurfaceId, s.surfaces[id as SurfaceId] ?? 0);
      if (n > 0) {
        roll /= n;
        freq /= n;
        q /= n;
        bumpy /= n;
        crunch /= n;
        crunchFreq /= n;
      }
      // Uneven ground: a random walk around 1 (faster and wider on rough surfaces), plus the wheels moving.
      const b =
        this.bumpy[e] +
        (1 - this.bumpy[e]) * dt * 1.5 +
        (Math.random() - 0.5) * dt * (1 + 8 * bumpy);
      this.bumpy[e] = Math.min(1.6, Math.max(0.45, b));
      const move = Math.min(1.2, susp[e] * 0.5);
      rough += susp[e];
      const mod = this.bumpy[e] * (1 + move);
      // Two uncorrelated sides: each at 1 / sqrt 2 of the roll level, so both together add up to it.
      const side = Math.SQRT1_2 * (n > 0 ? 1 : 0) * lis.all;
      this.rollGain[e].gain.setTargetAtTime(
        side *
          Math.min(0.09, speed * 0.0028) *
          roll *
          (this.sound.motor ? EV_ROLL : 1) *
          (1 - 0.6 * this.wet) *
          mod,
        t,
        0.06,
      );
      this.rollFilter[e].frequency.setTargetAtTime(
        Math.min(
          4000,
          freq * (0.7 + speed * 0.012) * (0.92 + 0.08 * this.bumpy[e]),
        ),
        t,
        0.1,
      );
      this.rollFilter[e].Q.setTargetAtTime(Math.max(0.4, q), t, 0.1);
      this.crunchGain[e].gain.setTargetAtTime(
        side * Math.min(0.22, speed * 0.008) * crunch * mod,
        t,
        0.06,
      );
      this.crunchFilter[e].frequency.setTargetAtTime(
        Math.min(
          5000,
          crunchFreq * (0.7 + speed * 0.015) * (0.9 + 0.1 * this.bumpy[e]),
        ),
        t,
        0.1,
      );
    }
    this.rough += (rough - this.rough) * Math.min(1, dt * 4);
  }

  /**
   * Suspension knocks (a wheel's travel changing fast), bump-stop hits, body rattle on rough roads, brake pad hiss and
   * a nearly stopped car's squeal.
   */
  private mechanics(s: CarSoundFrame, t: number, dt: number): void {
    const lis = this.listener;
    const speed = s.speed;
    if (s.wheels && dt > 0)
      for (let i = 0; i < s.wheels.length && i < 4; i++) {
        const w = s.wheels[i];
        const prev = this.compPrev[i];
        this.compPrev[i] = w.compression;
        const side = w.left ? 0 : 1;
        if (w.bumpStop > 0 && this.stopPrev[i] <= 0)
          this.knock(Math.min(1, 0.5 + w.bumpStop * 25), side, true);
        this.stopPrev[i] = w.bumpStop;
        if (!Number.isFinite(prev)) continue;
        const vc = Math.abs(w.compression - prev) / dt;
        if (vc > 0.8 && vc < 20 && t - this.knockAt[i] > 0.1) {
          this.knockAt[i] = t;
          this.knock(Math.min(1, (vc - 0.8) / 2.5), side, false);
        }
      }
    const bare = this.sound.cabin === 'stripped' ? 1 : 0.45;
    this.rattleGain!.gain.setTargetAtTime(
      bare *
        Math.min(0.05, this.rough * 0.02) *
        Math.min(1, speed / 8) *
        (0.6 + 0.4 * s.loose) *
        (0.4 + 0.6 * lis.cabin) *
        lis.all,
      t,
      0.08,
    );
    const brake = s.brake ?? 0;
    this.padGain!.gain.setTargetAtTime(
      brake * Math.min(1, speed / 15) * 0.012 * (1 - 0.5 * s.loose) * lis.all,
      t,
      0.05,
    );
    // One squeal chance per stop (race pads more often), only in the last few m/s.
    if (speed > 6)
      this.squealStop =
        Math.random() < (this.sound.cabin === 'stripped' ? 0.5 : 0.3);
    const squeal =
      this.squealStop && brake > 0.15 && speed > 0.3 && speed < 4 ? 1 : 0;
    this.padSquealGain!.gain.setTargetAtTime(
      squeal * 0.004 * (1 - 0.6 * s.loose) * lis.all,
      t,
      squeal ? 0.15 : 0.04,
    );
  }

  /** A suspension knock (damper / top mount) or a bump-stop hit (`bottom`: heavier, with a metallic clank), from one side. */
  private knock(strength: number, side: number, bottom: boolean): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const lis = this.listener;
    const f = ctx.createBiquadFilter();
    f.type = bottom ? 'lowpass' : 'bandpass';
    f.frequency.value = bottom ? 280 : 160 + 140 * Math.random();
    f.Q.value = bottom ? 0.7 : 1.3;
    const g = ctx.createGain();
    const len = bottom ? 0.2 : 0.09;
    g.gain.setValueAtTime(strength * (bottom ? 0.55 : 0.22) * lis.all, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    this.burst(t, len + 0.02)
      .connect(f)
      .connect(g)
      .connect(this.tyreBus[side]);
    if (!bottom) return;
    const cf = ctx.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.value = 800 + 300 * Math.random();
    cf.Q.value = 4;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(strength * 0.25 * lis.all, t);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    this.burst(t, 0.08).connect(cf).connect(cg).connect(this.tyreBus[side]);
  }

  /** Blow-off valve venting to air (`open`: a bright "pssh") or recirculating (a faint, dull rush into the intake). */
  private vent(strength: number, open: boolean): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const lis = this.listener;
    const f = ctx.createBiquadFilter();
    f.type = open ? 'highpass' : 'bandpass';
    f.frequency.setValueAtTime(open ? 1600 : 900, t);
    f.frequency.exponentialRampToValueAtTime(open ? 1100 : 500, t + 0.4);
    f.Q.value = open ? 0.7 : 0.8;
    const g = ctx.createGain();
    const len = 0.25 + 0.25 * strength;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(
      strength * 0.2 * lis.intake * lis.all,
      t + 0.012,
    );
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    this.burst(t, len + 0.05)
      .connect(f)
      .connect(g)
      .connect(this.bay!);
  }

  /** A looped-noise burst (one-shot sounds), started at a random point of the buffer. */
  private burst(at: number, length: number): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise!;
    // Looped: a late start point plus a long burst would otherwise run off the 2 s buffer and cut out.
    s.loop = true;
    s.start(at, Math.random() * 1.5);
    s.stop(at + length);
    return s;
  }

  private lastThump = 0;
  private thump(strength: number): void {
    const ctx = this.ctx!;
    if (ctx.currentTime - this.lastThump < 0.15) return;
    this.lastThump = ctx.currentTime;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(strength * 0.9, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    this.burst(ctx.currentTime, 0.4).connect(f).connect(g).connect(this.mix!);
  }

  /**
   * Exhaust bang / pop: a sharp noise crack, darker and with a low thud for anti-lag (`dark` 1), bright crackle
   * for overrun pops (`dark` ~0.2).
   */
  private bang(strength: number, dark: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 3800 - dark * 2900;
    f.Q.value = 0.7;
    const g = ctx.createGain();
    const len = 0.03 + dark * 0.09;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(strength * 0.7, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    this.burst(t, len + 0.02)
      .connect(f)
      .connect(g)
      .connect(this.tail!);
    if (dark < 0.5) return;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.1);
    const og = ctx.createGain();
    og.gain.setValueAtTime(strength * 0.45, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    o.connect(og).connect(this.tail!);
    o.start(t);
    o.stop(t + 0.12);
  }

  /** Gearbox shift / driveline lash: a dull knock (sequential dog box: plus the dog clack) or a soft clutch shift. */
  private clunk(strength: number, dog = false): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 320;
    f.Q.value = 1.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(strength * 0.35, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    this.burst(t, 0.08).connect(f).connect(g).connect(this.bay!);
    if (!dog) return;
    // Dog rings engaging: a hard metallic clack on top of the knock.
    const cf = ctx.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.value = 2400 + 600 * Math.random();
    cf.Q.value = 3;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(strength * 0.5, t + 0.004);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.022);
    this.burst(t, 0.03).connect(cf).connect(cg).connect(this.bay!);
  }

  /**
   * Compressor surge on a lift ("stu-tu-tu"): the throttle shuts on a spinning compressor, the boosted air bounces
   * back through it in puffs. A train of short airy puffs, ~24 a second slowing to ~12, each a little weaker; heard
   * from the intake side.
   */
  private flutter(boost: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const lis = this.listener;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 650 + 300 * boost;
    f.Q.value = 0.9;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    const level = boost * 0.28 * lis.intake * lis.all;
    const len = 0.45 + 0.35 * boost;
    let at = t + 0.02;
    let rate = 22 + 4 * Math.random();
    while (at < t + len) {
      const a = level * Math.exp(-(at - t) / (0.3 * len)) + 1e-4;
      env.gain.setValueAtTime(1e-4, at);
      env.gain.linearRampToValueAtTime(a, at + 0.004);
      env.gain.exponentialRampToValueAtTime(1e-4, at + 0.6 / rate);
      at += (1 / rate) * (0.92 + 0.16 * Math.random());
      rate = Math.max(11, rate * 0.94);
    }
    this.burst(t, len + 0.1)
      .connect(f)
      .connect(env)
      .connect(this.bay!);
  }

  /**
   * One stone hit: a few ms noise tick plus (now and then) a short tink, random pitch and side. Inside the cabin
   * it is duller but not quieter: the stones hit the floor pan and arches right under the crew.
   */
  private stone(level: number, recorded: boolean): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const lis = this.listener;
    const inside = lis.all;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    pan.connect(this.mix!);
    if (
      recorded &&
      this.recordedTyres!.stone(level * inside, pan, 9000 - 5000 * lis.cabin)
    )
      return;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = (1800 + Math.random() * 3200) * (1 - 0.4 * lis.cabin);
    f.Q.value = 1.5;
    const g = ctx.createGain();
    const len = 0.012 + Math.random() * 0.02;
    g.gain.setValueAtTime(level * 0.09 * inside, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + len);
    this.burst(t, len + 0.01)
      .connect(f)
      .connect(g)
      .connect(pan);
    if (Math.random() < 0.35) {
      const o = ctx.createOscillator();
      o.frequency.value = 2200 + Math.random() * 3800;
      const og = ctx.createGain();
      og.gain.setValueAtTime(level * 0.02 * inside, t);
      og.gain.exponentialRampToValueAtTime(
        0.0003,
        t + 0.05 + Math.random() * 0.05,
      );
      o.connect(og).connect(pan);
      o.start(t);
      o.stop(t + 0.11);
    }
  }

  /** Passing a tunnel headwall: a low air whump. */
  private whoosh(strength: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1400, t);
    f.frequency.exponentialRampToValueAtTime(140, t + 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(strength * 0.22, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    this.burst(t, 0.55).connect(f).connect(g).connect(this.mix!);
  }

  dispose(): void {
    if (this.ctx instanceof AudioContext) void this.ctx.close();
  }
}

function distortionCurve(k: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return c;
}

/** Impulse response of the tunnel tail: stereo noise with an exponential decay (~1.2 s to -60 dB), dark-ish. */
function tunnelImpulse(ctx: BaseAudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 1.3);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate;
      // One-pole low-pass on the noise: concrete swallows the highs.
      lp += (Math.random() * 2 - 1 - lp) * 0.35;
      d[i] = lp * Math.exp(-t * 5.3) * 0.6;
    }
  }
  return buf;
}

/**
 * Impulse response of open ground with trees: a dark, quickly dying diffuse tail (~0.7 s), a different noise per ear.
 */
function openAirImpulse(ctx: BaseAudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.7);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate;
      lp += (Math.random() * 2 - 1 - lp) * 0.18;
      d[i] = lp * Math.exp(-t * 9) * 0.5;
    }
  }
  return buf;
}

/** Round trip to a wall at the speed of sound (s), within the delay line's 0.2 s. */
const slapDelay = (wall: number): number => Math.min(0.19, (2 * wall) / 343);

/** A car's worklet engine levels (engineNorm()); dB relative to full load at 60% of the redline. */
interface EngineLevels {
  /** Scales full load to a common level. */
  gain: number;
  /** The bare model off the throttle at idle / at 60% of the redline. */
  idleDb: number;
  offDb: number;
  /** How far (0..1, in dB) half throttle is from the overrun towards full load. */
  mid: number;
  /** Where idle / overrun should sit. */
  idleTarget: number;
  offTarget: number;
}

/**
 * Levels of a car's worklet engine, from short renders: `gain` scales full load at 60% of the redline to a common
 * loudness (clamped: a heavy silencer stays a little quieter, an open pipe a little louder); idle and overrun aim at -9
 * and -7 dB under it (a race cam idles up to ~3 dB louder), lifted at most 18 dB, where the bare model is 15-28 dB down.
 * Ear-weighted: a one-pole high-pass (~250 Hz) stands in for the ear's weak low end, so a four's 30 Hz idle is not
 * taken for loud.
 */
function engineNorm(
  cfg: EngineDspConfig,
  idleRpm: number,
  redline: number,
  cam: number,
): EngineLevels {
  const n = 128;
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  const bay = new Float32Array(n);
  const k = Math.exp((-2 * Math.PI * 250) / cfg.sampleRate);
  const rms = (rpm: number, load: number): number => {
    const dsp = new EngineDsp(cfg);
    dsp.set({ rpm, load, cut: 0, vary: 1, pitch: 1 });
    dsp.rpm = rpm;
    dsp.load = load;
    let hx = 0;
    let hy = 0;
    let sum = 0;
    let count = 0;
    const settle = Math.round(cfg.sampleRate * 0.06);
    const total = Math.round(cfg.sampleRate * 0.24);
    for (let i = 0; i < total; i += n) {
      dsp.process(a, b, bay, n);
      for (let j = 0; j < n; j++) {
        const x = a[j] + b[j];
        hy = k * (hy + x - hx);
        hx = x;
        if (i >= settle) sum += hy * hy;
      }
      if (i >= settle) count += n;
    }
    return Math.max(1e-6, Math.sqrt(sum / Math.max(1, count)));
  };
  const r6 = redline * 0.6;
  const full = rms(r6, 1);
  const db = (x: number) => Math.min(-1, 20 * Math.log10(x / full));
  const offDb = db(rms(r6, 0));
  const idleDb = db(rms(idleRpm, 0));
  const mid = Math.min(0.95, Math.max(0.05, 1 - db(rms(r6, 0.5)) / offDb));
  const lift = (target: number, bare: number) => Math.min(target, bare + 18);
  return {
    gain: Math.min(2.8, Math.max(0.5, 0.06 / full)),
    idleDb,
    offDb,
    mid,
    idleTarget: lift(-9 + 3 * Math.min(1, cam), idleDb),
    offTarget: lift(-7, offDb),
  };
}
