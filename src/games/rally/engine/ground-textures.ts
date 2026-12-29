import { groundPixels } from './ground-pixels';
import { groundTile } from './texture-prefetch';
import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGFormat,
  SRGBColorSpace,
  type Texture,
} from 'three';
import { freePicture } from './free-arrays';
import { earthMarch } from './earth';
import { gpuBackend } from './gpu/switch';
import { imageTexture } from './image-texture';
import { loadQuality } from './quality';
import { urlParam } from './url-param';
import grassSpringUrl from './ground/grass_spring.webp';
import grassSummerUrl from './ground/grass_summer.webp';
import grassAutumnUrl from './ground/grass_autumn.webp';
import soilUrl from './ground/soil.webp';
import gravelUrl from './ground/gravel.webp';
// (128 px, a few KB: built into the code, so it is there with no download)
import gravelTiny from './ground/gravel.tiny.webp?inline';
import rockUrl from './ground/rock.webp';
import litterUrl from './ground/litter.webp';
import leavesUrl from './ground/leaves.webp';
import stubbleUrl from './ground/stubble.webp';
import needlesUrl from './ground/needles.webp';
import rubbleUrl from './ground/rubble.webp';
import asphaltUrl from './ground/asphalt.webp';
import grassSpringBig from './ground/grass_spring.1024.webp';
import grassSummerBig from './ground/grass_summer.1024.webp';
import grassAutumnBig from './ground/grass_autumn.1024.webp';
import soilBig from './ground/soil.1024.webp';
import gravelBig from './ground/gravel.1024.webp';
import rockBig from './ground/rock.1024.webp';
import litterBig from './ground/litter.1024.webp';
import leavesBig from './ground/leaves.1024.webp';
import stubbleBig from './ground/stubble.1024.webp';
import needlesBig from './ground/needles.1024.webp';
import rubbleBig from './ground/rubble.1024.webp';
import asphaltBig from './ground/asphalt.1024.webp';
import grassSpringN from './ground/grass_spring_n.webp';
import grassSummerN from './ground/grass_summer_n.webp';
import grassAutumnN from './ground/grass_autumn_n.webp';
import soilN from './ground/soil_n.webp';
import gravelN from './ground/gravel_n.webp';
import rockN from './ground/rock_n.webp';
import litterN from './ground/litter_n.webp';
import leavesN from './ground/leaves_n.webp';
import stubbleN from './ground/stubble_n.webp';
import needlesN from './ground/needles_n.webp';
import rubbleN from './ground/rubble_n.webp';
import asphaltN from './ground/asphalt_n.webp';
import gravelHigh from './ground/gravel_h.webp';
import soilHigh from './ground/soil_h.webp';

/**
 * Terrain scans (Poly Haven, the asphalt ambientCG, CC0): one texture array, a layer per ground material, read by the terrain material
 * (world/terrain-material.ts). Each tile is a whole scan; `GROUND_SCAN` is its size on the ground in metres, so the
 * shader maps world metres / scan size straight to the texture coordinate.
 */
export const GROUND_LAYER = {
  grassSpring: 0,
  grassSummer: 1,
  grassAutumn: 2,
  soil: 3,
  gravel: 4,
  rock: 5,
  litter: 6,
  leaves: 7,
  stubble: 8,
  needles: 9,
  rubble: 10,
  /** The roads' own grain close up, WebGPU only (engine/gpu/asphalt.ts). */
  asphalt: 11,
} as const;
export type GroundLayer = keyof typeof GROUND_LAYER;

/** Size of each scan on the ground (m), in layer order (the GLSL `GS_*` constants in terrain-material.ts). */
export const GROUND_SCAN: Record<GroundLayer, number> = {
  grassSpring: 2.0,
  grassSummer: 2.51,
  grassAutumn: 2.0,
  soil: 1.3,
  gravel: 2.0,
  rock: 1.8,
  litter: 1.5,
  leaves: 1.26,
  stubble: 2.0,
  needles: 2.0,
  rubble: 3.0,
  asphalt: 1.7,
};

/** Mean linear luminance of each tile (scripts/ground/bake.py prints it): the terrain shader's brightness reference. */
export const GROUND_MEAN: Record<GroundLayer, number> = {
  grassSpring: 0.077,
  grassSummer: 0.077,
  grassAutumn: 0.077,
  soil: 0.127,
  gravel: 0.145,
  rock: 0.22,
  litter: 0.144,
  leaves: 0.128,
  stubble: 0.09,
  needles: 0.105,
  rubble: 0.15,
  asphalt: 0.193,
};

const URLS = [
  grassSpringUrl,
  grassSummerUrl,
  grassAutumnUrl,
  soilUrl,
  gravelUrl,
  rockUrl,
  litterUrl,
  leavesUrl,
  stubbleUrl,
  needlesUrl,
  rubbleUrl,
  asphaltUrl,
];
/** The same tiles at the scans' own size (1.3-3 mm a texel): High. */
const BIG_URLS = [
  grassSpringBig,
  grassSummerBig,
  grassAutumnBig,
  soilBig,
  gravelBig,
  rockBig,
  litterBig,
  leavesBig,
  stubbleBig,
  needlesBig,
  rubbleBig,
  asphaltBig,
];
/**
 * The scans' own normal maps (OpenGL: +y up the image), same layers: the relief of the near terrain. Each file is x and
 * y as two grey halves side by side (scripts/ground/bake.py: lossy WebP keeps grey at full resolution, red / green at half).
 */
const NORMAL_URLS = [
  grassSpringN,
  grassSummerN,
  grassAutumnN,
  soilN,
  gravelN,
  rockN,
  litterN,
  leavesN,
  stubbleN,
  needlesN,
  rubbleN,
  asphaltN,
];
/** Side of a normal tile, and of a colour tile on Medium and Low. */
const SIZE = 512;
const colourTiles = (): [string[], number] =>
  loadQuality().name === 'high' ? [BIG_URLS, 1024] : [URLS, SIZE];

/**
 * Ground roughness (the colour tiles' alpha) and the gravel road's scan normals: on unless the URL says `groundpbr=0`
 * (the flat 0.96 roughness and colour-only gravel road relief, for comparison).
 */
export const GROUND_PBR = urlParam('groundpbr') !== '0';

/** The layers this page's renderer reads: the last, the asphalt, is WebGPU's alone. */
const drawn = (urls: string[]): string[] =>
  gpuBackend() ? urls : urls.slice(0, GROUND_LAYER.asphalt);

let array: DataArrayTexture | undefined;
let normals: DataArrayTexture | undefined;
const decoding: Promise<unknown>[] = [];

/** Set while a page draws one scan only (`groundFirst`): the other layers wait for `groundRest`. */
let only: GroundLayer | undefined;
let held: (() => void)[] = [];
let changed: ((tex: DataArrayTexture) => void) | undefined;
/** The gravel scan's mean colour: what `groundFirst` shows before the first image is in. */
const FIRST_FILL = [121, 101, 77];

/**
 * For a page that draws one scan only (the menu's gravel pad), before anything makes the arrays: only that layer is
 * loaded (the gravel's built-in tiny copy, then 512 px, then the quality's size), and the rest wait for `groundRest`. `onChange` runs after
 * every upload-worthy change (WebGPU needs an `initTexture` for a texture already on screen).
 */
export function groundFirst(
  layer: GroundLayer,
  onChange: (tex: DataArrayTexture) => void,
): void {
  only = layer;
  changed = onChange;
}

/** Fetch the layers `groundFirst` held back: before anything else than its one scan is drawn. */
export function groundRest(): void {
  only = undefined;
  for (const load of held) load();
  held = [];
}

/**
 * Both arrays once their images are in. WebGPU does not upload them again for an object already on screen: whoever
 * draws the ground before this has to `initTexture` them after it.
 */
export async function groundDecoded(): Promise<DataArrayTexture[]> {
  const both = [groundArray(), groundNormalArray()];
  await Promise.all(decoding);
  return both;
}
/**
 * The array; layers fill in as their images decode (mid grey until then, and in headless tests). Alpha = the scan's
 * roughness (scripts/ground/bake.py `ROUGH`), 0.96 until it decodes.
 */
export function groundArray(): DataArrayTexture {
  const [urls, size] = colourTiles();
  return (array ??= loadArray(
    drawn(urls),
    size,
    110,
    SRGBColorSpace,
    4,
    8,
    drawn(URLS),
    only === 'gravel' ? gravelTiny : undefined,
  ));
}

/**
 * The scans' normals (flat until they decode): x and y only (RG8, half the colour array's fetch; the terrain shader
 * rebuilds z), 4x anisotropic (their relief fades out within the detail distance anyway).
 */
export function groundNormalArray(): DataArrayTexture {
  return (normals ??= loadArray(
    // (`EARTH_LAYER`: heights where the others have normals)
    earthMarch() ? [...NORMAL_URLS, gravelHigh, soilHigh] : drawn(NORMAL_URLS),
    SIZE,
    128,
    NoColorSpace,
    2,
    4,
  ));
}

/** Placeholder alpha of the colour array: roughness 0.96, the terrain's flat value. */
const ROUGH_FILL = 245;

function loadArray(
  urls: string[],
  size: number,
  fill: number,
  colorSpace: string,
  channels: 2 | 4 = 4,
  anisotropy = 8,
  /** Smaller copies of `urls`, shown first for a `groundFirst` layer, and `tiny` of it before those. */
  small = urls,
  tiny?: string,
): DataArrayTexture {
  const data = new Uint8Array(size * size * channels * urls.length).fill(fill);
  if (channels === 4) {
    for (let i = 3; i < data.length; i += 4) data[i] = ROUGH_FILL;
    if (only !== undefined) {
      const layer = size * size * 4;
      const end = (GROUND_LAYER[only] + 1) * layer;
      for (let i = end - layer; i < end; i += 4) data.set(FIRST_FILL, i);
    }
  }
  const tex = new DataArrayTexture(data, size, size, urls.length);
  if (channels === 2) tex.format = RGFormat;
  tex.colorSpace = colorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  if (typeof document === 'undefined' || typeof Image === 'undefined')
    return tex;
  const canvas = document.createElement('canvas');
  const here = (w: number, h: number) => {
    if (canvas.width !== w) [canvas.width, canvas.height] = [w, h];
    return canvas.getContext('2d', { willReadFrequently: true });
  };
  const layerBytes = size * size * channels;
  const texels = async (
    url: string,
    worker: boolean,
  ): Promise<Uint8Array | undefined> => {
    const made = worker && (await groundTile({ url, size, channels }));
    if (made) return made;
    const img = new Image();
    img.src = url;
    await img.decode();
    return groundPixels(img, { size, channels }, here);
  };
  // One upload once every layer asked for has decoded.
  const load = (
    layers: number[],
    from = urls,
    worker = true,
  ): Promise<unknown> =>
    Promise.all(
      layers.map(
        async (layer) => [await texels(from[layer], worker), layer] as const,
      ),
    ).then(
      (made) => {
        for (const [px, layer] of made)
          if (px) data.set(px, layer * layerBytes);
        tex.needsUpdate = true;
        changed?.(tex);
      },
      () => undefined,
    );
  const all = urls.map((_, i) => i);
  if (only === undefined) decoding.push(load(all).then(() => freePicture(tex)));
  else {
    const first = GROUND_LAYER[only];
    const steps: string[][] = [];
    if (tiny) steps.push(urls.map((url, i) => (i === first ? tiny : url)));
    if (small[first] !== urls[first]) steps.push(small);
    steps.push(urls);
    decoding.push(
      steps.reduce<Promise<unknown>>(
        // (one picture at a time: here, sooner than a worker has started)
        (done, from) => done.then(() => load([first], from, false)),
        Promise.resolve(),
      ),
    );
    held.push(() => decoding.push(load(all.filter((i) => i !== first))));
  }
  return tex;
}

const scans = new Map<GroundLayer, Texture>();
/** One scan as a plain repeating texture, for meshes that wear a ground material (the rocks). */
export function groundScan(id: GroundLayer): Texture {
  let tex = scans.get(id);
  if (!tex) {
    const [urls, size] = colourTiles();
    tex = imageTexture(urls[GROUND_LAYER[id]], size, size, `ground:${id}`);
    scans.set(id, tex);
  }
  return tex;
}
