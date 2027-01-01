/**
 * Graphics quality presets. Picked with `?quality=low|medium|high` or saved in
 * localStorage by the in-game menu. Everything perf-sensitive reads from here.
 */
export interface QualitySettings {
  name: QualityName;
  /** Cap for devicePixelRatio. */
  maxPixelRatio: number;
  /** Render scale Auto goes no lower than this share of it (0.5 if left out). */
  minAutoScale?: number;
  antialias: boolean;
  shadowMapSize: number;
  /** Half-size of the shadow camera box around the focus point (m). */
  shadowExtent: number;
  /**
   * The sun shadow's soft edge (three's PCF: 5 taps on a disc this many texels wide, rotated per pixel): about 10-13 cm
   * of penumbra on every tier, the sun's own half-degree blur a few metres under a crown.
   */
  shadowRadius: number;
  /**
   * Trees cast into the shadow map within this distance of the camera (m); the shadow map fades out before a tree
   * past it could shade the ground (game/rally-game.ts `nearShadowFade`).
   */
  treeShadowDistance: number;
  /** The fine tree shapes near the camera (WebGPU, trees/refine.ts). */
  fineTrees: boolean;
  /** The far shadow map (engine/far-shadow.ts): size (0 = off) and half-size of its box (m). */
  farShadowSize: number;
  farShadowExtent: number;
  /** Terrain chunks are drawn up to this distance (m). */
  viewDistance: number;
  /** Multiplies every asset LOD distance (and therefore draw distance) and the terrain LOD bands. */
  lodScale: number;
  /**
   * The procedural trees' lodScale (trees/draw.ts: divides their screen-height thresholds): lower = impostors and
   * coarser branches closer. Trees are the biggest GPU cost of a forest stage, so medium / low bring them in further
   * than the other assets; the full-detail distance (trees/species.ts) never moves.
   */
  treeLodScale: number;
  /**
   * Most layers of the trees' far pictures (3 a tree model): 256 is what every WebGL 2 / WebGPU device can do. Over it
   * the most alike models share a picture (trees/pictures.ts).
   */
  treePictureLayers: number;
  /** Sharpest levels of those pictures and (WebGL) the leaves left out: with one out they take a quarter of the memory. */
  treePictureSkip: number;
  /** In a race on a map with `NetworkDef.loadFirst`: only its side roads this near the stage road are there (m, `roadsNear`). Undefined = all. */
  roadsWithin?: number;
  /** Trees are drawn up to this distance (m); past it the canopy shell (world/far-forest.ts). */
  forestDistance: number;
  /** Multiplies detail-layer (grass) density, 0 disables it. */
  detailDensity: number;
  /** Grass density within world/scatter.ts `NEAR_BOOST_ROAD` m of the stage road (x the map's, up to catalog `NEAR_GRASS`). */
  grassNear: number;
  /** Max dust particles alive. */
  particles: number;
}

export type QualityName = 'low' | 'medium' | 'high';

export const QUALITY: Record<QualityName, QualitySettings> = {
  low: {
    name: 'low',
    maxPixelRatio: 1,
    antialias: false,
    shadowMapSize: 1024,
    shadowExtent: 30,
    shadowRadius: 2,
    treeShadowDistance: 70,
    fineTrees: false,
    farShadowSize: 1024,
    farShadowExtent: 160,
    viewDistance: 800,
    lodScale: 0.5,
    treeLodScale: 0.35,
    treePictureLayers: 256,
    treePictureSkip: 1,
    roadsWithin: 250,
    forestDistance: 400,
    detailDensity: 0.35,
    grassNear: 1,
    particles: 600,
  },
  medium: {
    name: 'medium',
    maxPixelRatio: 1.1,
    antialias: true,
    shadowMapSize: 2048,
    shadowExtent: 48,
    shadowRadius: 2.5,
    treeShadowDistance: 80,
    fineTrees: true,
    farShadowSize: 2048,
    farShadowExtent: 220,
    viewDistance: 1200,
    lodScale: 0.8,
    treeLodScale: 0.5,
    treePictureLayers: Infinity,
    treePictureSkip: 0,
    forestDistance: 500,
    detailDensity: 0.7,
    grassNear: 2,
    particles: 1200,
  },
  high: {
    name: 'high',
    maxPixelRatio: 2,
    antialias: true,
    shadowMapSize: 5120,
    shadowExtent: 110,
    shadowRadius: 3,
    treeShadowDistance: 165,
    fineTrees: true,
    farShadowSize: 3072,
    farShadowExtent: 300,
    viewDistance: 2400,
    lodScale: 1.3,
    treeLodScale: 1.3,
    treePictureLayers: Infinity,
    treePictureSkip: 0,
    forestDistance: 600,
    detailDensity: 1,
    grassNear: 5,
    particles: 2000,
  },
};

/** The least a phone or tablet is drawn at: its screen has 2.5 to 3 pixels a point, so one alone is a blur (render scale Auto goes down from here, to about one). */
const PHONE_PIXEL_RATIO = 1.5;

/** A phone or tablet (as in the other games' renderers): a finger is its main pointer. */
export const onPhone = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

const KEY = 'rally.quality';
/** Measured pick (menu FPS probe), used only while the player has no choice of their own. */
const AUTO_KEY = 'rally.quality.auto';

function readKey(key: string): QualityName | null {
  try {
    const v = localStorage.getItem(key);
    return v && Object.prototype.hasOwnProperty.call(QUALITY, v)
      ? (v as QualityName)
      : null;
  } catch {
    return null;
  }
}

/** True while nothing picked a quality yet (no URL param, no saved choice, no earlier measurement). Phones start on Low. */
export function needsAutoQuality(): boolean {
  return (
    !onPhone() &&
    !new URLSearchParams(location.search).get('quality') &&
    !readKey(KEY) &&
    !readKey(AUTO_KEY)
  );
}

/** Median frame time (ms) of the medium-quality menu -> preset. An old phone or an integrated GPU drops to low; 100+ fps earns high. */
export function qualityForFrameMs(ms: number, integrated = false): QualityName {
  if (integrated || ms > 1000 / 40) return 'low';
  if (ms < 1000 / 100) return 'high';
  return 'medium';
}

/** The graphics card's name as the browser reports it ('' when hidden). A page on WebGPU (null) asks a WebGL context for it. */
export function gpuName(page: WebGL2RenderingContext | null): string {
  const gl =
    page ??
    document
      .createElement('canvas')
      .getContext('webgl2', { powerPreference: 'high-performance' });
  if (!gl) return '';
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(
    gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
  );
  if (!page) gl.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

/**
 * A GPU that shares memory with the CPU (Intel UHD / HD / Iris, AMD "Radeon Graphics" / Vega / 780M): too slow for
 * medium on a forest stage whatever the menu's frame time says. Arc, RX cards, NVIDIA, Apple and phones are not.
 */
export function isIntegratedGpu(name: string): boolean {
  const n = name.toLowerCase();
  if (n.includes('intel')) return !/\barc\b/.test(n);
  if (!n.includes('radeon') || /\brx\b|\bpro\b|\bfirepro\b/.test(n))
    return false;
  return /radeon(\(tm\))? graphics|vega \d|\b\d{3}m\b/.test(n);
}

export function saveAutoQuality(name: QualityName): void {
  try {
    // A manual choice made meanwhile always wins.
    if (!localStorage.getItem(KEY)) localStorage.setItem(AUTO_KEY, name);
  } catch {
    // storage unavailable - the probe just runs again next visit
  }
}

/** What is left of Low for a phone whose page died on it (game/crash-guard.ts): memory first, whatever it looks like. */
const LEAST: Partial<QualitySettings> = {
  maxPixelRatio: 1,
  farShadowSize: 0,
  viewDistance: 600,
  lodScale: 0.35,
  treePictureLayers: 128,
  treePictureSkip: 2,
  roadsWithin: 150,
  forestDistance: 300,
  detailDensity: 0.2,
};

/** `q`, `steps` lighter: Low first, then less than Low. */
export function lighterQuality(
  q: QualitySettings,
  steps: number,
): QualitySettings {
  if (steps <= 0) return q;
  const low = q.name === 'low' ? steps : steps - 1;
  return low > 0 ? { ...QUALITY.low, ...LEAST } : QUALITY.low;
}

let lighter = 0;
/** Every `loadQuality` of this page that the address does not overrule is this many steps lighter. */
export function lightenQuality(steps: number): void {
  lighter = steps;
}

export function loadQuality(): QualitySettings {
  const fromUrl = new URLSearchParams(location.search).get('quality');
  const phone = onPhone();
  let name = fromUrl as QualityName | null;
  // (a phone's memory decides, not its speed: a frame time measured by an older build does not count)
  if (!name) name = readKey(KEY) ?? (phone ? null : readKey(AUTO_KEY));
  if (!name || !Object.prototype.hasOwnProperty.call(QUALITY, name))
    name = phone ? 'low' : 'medium';
  if (!phone) return QUALITY[name];
  const q = lighterQuality(QUALITY[name], fromUrl ? 0 : lighter);
  const maxPixelRatio = Math.max(
    q.maxPixelRatio,
    q.farShadowSize ? PHONE_PIXEL_RATIO : 1,
  );
  return {
    ...q,
    maxPixelRatio,
    minAutoScale: Math.min(1, 1 / Math.min(devicePixelRatio, maxPixelRatio)),
  };
}

export function saveQuality(name: QualityName): void {
  try {
    localStorage.setItem(KEY, name);
  } catch {
    // storage unavailable - fine, quality just won't persist
  }
}
