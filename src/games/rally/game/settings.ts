import { MAX_LIVERY } from '../cars/shared/livery';
import { clampCarNumber } from '../cars/shared/rally-badge';
import { onPhone } from '../engine/quality';
import { SEASONS, type Season } from '../season';
import { type Weather, weatherParam } from '../weather';
import type { CameraMode } from './camera-rig';
import { PAD_STEER_MODES, type PadSteerMode } from './pad-steering';
import { TIMES_OF_DAY, type TimeOfDayId } from './time-of-day';

/**
 * Player options + last menu selection, persisted in localStorage
 * (`rally.settings`). Graphics quality lives in engine/quality.ts (own key,
 * also read by the tool pages).
 */
export interface RallySettings {
  /** Master volume 0..1. */
  volume: number;
  /** Main menu music volume 0..1, 0 = off (own slider; the race has no music). */
  musicVolume: number;
  /** Gearbox at the start of a stage (G toggles in game). */
  automatic: boolean;
  /** Traction / stability assist at the start of a stage (T toggles in game). */
  traction: boolean;
  /** Anti-lock brakes at the start of a stage (B toggles in game). */
  abs: boolean;
  /** Start number on the door plates and some race liveries' bonnets (1..99; the rally name comes from the map). */
  carNumber: number;
  /** Starting camera (C cycles in game). */
  camera: CameraMode;
  /** How the controller stick turns the wheels (game/pad-steering.ts). */
  padSteering: PadSteerMode;
  /** Phones / tablets: a floating steering stick or left / right buttons (touch-controls.ts). */
  touchSteering: TouchSteering;
  /** How far trees, buildings and props are drawn (multiplies the graphics preset's LOD distances). */
  objectDistance: ObjectDistance;
  /** Share of the screen's pixels the game renders (sharp high-DPI screens: fewer pixels, more frames per second). */
  renderScale: RenderScale;
  /** Most frames drawn a second (engine/frame-limit.ts). */
  frameLimit: FrameRateLimit;
  /** Daytime bloom (High graphics only): soft light spread from the sun, sky and bright paint. */
  bloom: BloomLevel;
  /** Screen-space ambient occlusion (High graphics only): contact darkening in corners, under cars and plants. */
  /** Stored under its own key: an old `ao` was often just the old default, so only a pick made here counts. */
  ambientOcclusion: boolean;
  /** Motion blur (High graphics only): the road and the trees streak with speed, the car stays sharp. */
  motionBlur: MotionBlurLevel;
  /** Keep the data a stage load generates on this device (world/gen-cache.ts): a stage played before loads faster,
   * at up to a few hundred MB of disk, so off unless picked. */
  stageCache: boolean;
  /** Last selection in the menu, preselected next time. */
  map: string;
  car: string;
  /** Season, time of day and weather picked on the stage screen, for every stage; '' = each stage's own. */
  season: Season | '';
  time: TimeOfDayId | '';
  weather: Weather;
  /** Picked livery number per car id (cars/shared/livery.ts; a car not listed wears its first). */
  liveries: Record<string, number>;
  /** Phones: saved since render scale starts on Auto there. Before that a stored 100 % was just the old default. */
  scaleAuto: boolean;
}

export const DEFAULT_SETTINGS: RallySettings = {
  volume: 0.5,
  musicVolume: 0.2,
  automatic: true,
  traction: true,
  abs: true,
  carNumber: 7,
  camera: 'chase',
  padSteering: 'buildup',
  touchSteering: 'stick',
  objectDistance: 'normal',
  renderScale: onPhone() ? 'auto' : '100',
  // (a phone at its screen's 90-120 Hz gets hot, then slow)
  frameLimit: onPhone() ? '60' : 'off',
  bloom: 'off',
  ambientOcclusion: false,
  motionBlur: 'off',
  stageCache: false,
  map: '',
  car: '',
  season: '',
  time: '',
  weather: 'dry',
  liveries: {},
  scaleAuto: true,
};

export type TouchSteering = 'stick' | 'buttons';
const TOUCH_STEERING: readonly TouchSteering[] = ['stick', 'buttons'];

export type ObjectDistance = 'normal' | 'far' | 'max';

/** Object draw distance option -> multiplier on the quality preset's `lodScale` (objects only, not terrain). */
export const OBJECT_DISTANCE: Record<ObjectDistance, number> = {
  normal: 1,
  far: 1.5,
  max: 2,
};

export type RenderScale = 'auto' | '100' | '85' | '70' | '50';

/**
 * Render scale option -> multiplier on the pixel ratio (`RallyGame.applySettings`). Auto
 * finds the most that holds 60 frames a second (game/auto-scale.ts).
 */
export const RENDER_SCALE: Record<RenderScale, number> = {
  auto: 1,
  '100': 1,
  '85': 0.85,
  '70': 0.7,
  '50': 0.5,
};

export type FrameRateLimit = 'off' | '30' | '60' | '120';

/** Frame rate limit option -> frames a second, 0 = none. */
export const FRAME_LIMIT: Record<FrameRateLimit, number> = {
  off: 0,
  '30': 30,
  '60': 60,
  '120': 120,
};

export type BloomLevel = 'off' | 'soft' | 'strong';

/** Bloom option -> how much of the blurred picture is mixed back in (engine/post-fx.ts). */
export const BLOOM_MIX: Record<BloomLevel, number> = {
  off: 0,
  soft: 0.02,
  strong: 0.04,
};

export type MotionBlurLevel = 'off' | 'low' | 'high';

/** Motion blur option -> how long the camera's shutter stays open (s, engine/motion-blur.ts). */
export const MOTION_SHUTTER: Record<MotionBlurLevel, number> = {
  off: 0,
  low: 1 / 180,
  high: 1 / 90,
};

const KEY = 'rally.settings';

const CAMERAS: readonly CameraMode[] = ['chase', 'chase_far', 'hood', 'bumper'];
const DISTANCES = Object.keys(OBJECT_DISTANCE) as ObjectDistance[];
const BLOOMS = Object.keys(BLOOM_MIX) as BloomLevel[];
const MOTION_BLURS = Object.keys(MOTION_SHUTTER) as MotionBlurLevel[];
const SCALES = Object.keys(RENDER_SCALE) as RenderScale[];
const LIMITS = Object.keys(FRAME_LIMIT) as FrameRateLimit[];

const TIME_IDS = TIMES_OF_DAY.map((t) => t.id);

function oneOf<T extends string, D extends string>(
  v: unknown,
  allowed: readonly T[],
  def: T | D,
): T | D {
  return allowed.includes(v as T) ? (v as T) : def;
}

/** Car ids with a whole livery number; everything else is dropped. */
function sanitizeLiveries(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(
    Object.entries(raw).filter(
      ([car, n]) =>
        /^[a-z0-9_]{1,40}$/.test(car) &&
        Number.isSafeInteger(n) &&
        n >= 0 &&
        n <= MAX_LIVERY,
    ),
  );
}

/** Stored JSON -> settings: each field falls back to its default when missing or invalid. */
export function sanitizeSettings(raw: unknown): RallySettings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<
    string,
    unknown
  >;
  const d = DEFAULT_SETTINGS;
  const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
  return {
    volume:
      typeof o.volume === 'number' && Number.isFinite(o.volume)
        ? Math.min(1, Math.max(0, o.volume))
        : d.volume,
    musicVolume:
      typeof o.musicVolume === 'number' && Number.isFinite(o.musicVolume)
        ? Math.min(1, Math.max(0, o.musicVolume))
        : d.musicVolume,
    automatic: bool(o.automatic, d.automatic),
    traction: bool(o.traction, d.traction),
    abs: bool(o.abs, d.abs),
    carNumber:
      typeof o.carNumber === 'number'
        ? clampCarNumber(o.carNumber)
        : d.carNumber,
    camera: oneOf(o.camera, CAMERAS, d.camera),
    padSteering: oneOf(o.padSteering, PAD_STEER_MODES, d.padSteering),
    touchSteering: oneOf(o.touchSteering, TOUCH_STEERING, d.touchSteering),
    objectDistance: oneOf(o.objectDistance, DISTANCES, d.objectDistance),
    renderScale:
      onPhone() && !o.scaleAuto && o.renderScale === '100'
        ? 'auto'
        : oneOf(o.renderScale, SCALES, d.renderScale),
    frameLimit: oneOf(o.frameLimit, LIMITS, d.frameLimit),
    bloom: oneOf(o.bloom, BLOOMS, d.bloom),
    ambientOcclusion: bool(o.ambientOcclusion, d.ambientOcclusion),
    motionBlur: oneOf(o.motionBlur, MOTION_BLURS, d.motionBlur),
    stageCache: bool(o.stageCache, d.stageCache),
    map: typeof o.map === 'string' ? o.map : d.map,
    car: typeof o.car === 'string' ? o.car : d.car,
    season: oneOf(o.season, SEASONS, d.season),
    time: oneOf(o.time, TIME_IDS, d.time),
    // (a weather this build does not offer: dry)
    weather: weatherParam(typeof o.weather === 'string' ? o.weather : null),
    liveries: sanitizeLiveries(o.liveries),
    scaleAuto: true,
  };
}

export function loadSettings(): RallySettings {
  try {
    const raw = localStorage.getItem(KEY);
    return sanitizeSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Merge `patch` into the stored settings and return the result. */
export function saveSettings(patch: Partial<RallySettings>): RallySettings {
  const s = { ...loadSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage unavailable - settings just won't persist
  }
  return s;
}
