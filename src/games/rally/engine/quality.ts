/**
 * Graphics quality presets. Picked with `?quality=low|medium|high` or saved in
 * localStorage by the in-game menu. Everything perf-sensitive reads from here.
 */
export interface QualitySettings {
  name: QualityName;
  /** Cap for devicePixelRatio. */
  maxPixelRatio: number;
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
  /**
   * Trees within this distance of the camera (m) cast the shadow of their leaves, not of a smooth crown (WebGPU,
   * trees/gpu/); 0 = none.
   */
  leafShadowDistance: number;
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
    shadowExtent: 45,
    shadowRadius: 1.5,
    treeShadowDistance: 70,
    leafShadowDistance: 0,
    fineTrees: false,
    farShadowSize: 1024,
    farShadowExtent: 160,
    viewDistance: 1100,
    lodScale: 0.7,
    treeLodScale: 0.35,
    treePictureLayers: 256,
    forestDistance: 400,
    detailDensity: 0.35,
    grassNear: 1,
    particles: 600,
  },
  medium: {
    name: 'medium',
    maxPixelRatio: 1.25,
    antialias: true,
    shadowMapSize: 2048,
    shadowExtent: 60,
    shadowRadius: 2,
    treeShadowDistance: 95,
    leafShadowDistance: 30,
    fineTrees: true,
    farShadowSize: 2048,
    farShadowExtent: 220,
    viewDistance: 1700,
    lodScale: 1,
    treeLodScale: 0.5,
    treePictureLayers: Infinity,
    forestDistance: 500,
    detailDensity: 0.7,
    grassNear: 2,
    particles: 1200,
  },
  high: {
    name: 'high',
    maxPixelRatio: 2,
    antialias: true,
    shadowMapSize: 4096,
    shadowExtent: 75,
    shadowRadius: 3,
    treeShadowDistance: 100,
    leafShadowDistance: 35,
    fineTrees: true,
    farShadowSize: 2048,
    farShadowExtent: 280,
    viewDistance: 2400,
    lodScale: 1.3,
    treeLodScale: 1.3,
    treePictureLayers: Infinity,
    forestDistance: 600,
    detailDensity: 1,
    grassNear: 5,
    particles: 2000,
  },
};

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

/** True while nothing picked a quality yet (no URL param, no saved choice, no earlier measurement). */
export function needsAutoQuality(): boolean {
  return (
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

export function loadQuality(): QualitySettings {
  const fromUrl = new URLSearchParams(location.search).get('quality');
  let name = fromUrl as QualityName | null;
  if (!name) name = readKey(KEY) ?? readKey(AUTO_KEY);
  return QUALITY[
    name && Object.prototype.hasOwnProperty.call(QUALITY, name)
      ? name
      : 'medium'
  ];
}

export function saveQuality(name: QualityName): void {
  try {
    localStorage.setItem(KEY, name);
  } catch {
    // storage unavailable - fine, quality just won't persist
  }
}
