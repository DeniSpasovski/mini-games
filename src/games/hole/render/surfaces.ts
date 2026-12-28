import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
  RepeatWrapping,
} from 'three';
import { hash3 } from '../../../shared/rng';
import { SURFACES, type Surface } from '../items/surfaces';

/**
 * The surface detail atlas: one grey tile per `SURFACES` entry in a texture array, drawn here in code (no image
 * files). A texel of 128 leaves the colour as it is, darker / lighter texels shade it. Every tile repeats without
 * seams, and mipmaps fade it to plain far from the camera.
 */
const SIZE = 256;

/** Smooth tileable noise 0..1: `cells` lattice steps across the tile. */
function noise(x: number, y: number, cells: number, seed: number): number {
  const u = (x / SIZE) * cells;
  const v = (y / SIZE) * cells;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fu = u - i;
  const fv = v - j;
  const a = fu * fu * (3 - 2 * fu);
  const b = fv * fv * (3 - 2 * fv);
  const at = (p: number, q: number): number =>
    hash3(p % cells, q % cells, seed) / 4294967296;
  return (
    (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) +
    (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
  );
}

/** Brightness of one tile's pixel around 1 (= unchanged). */
const TILES: Record<Surface, (x: number, y: number) => number> = {
  none: () => 1,
  // tufts: two sizes of blotches and short bright blades
  grass: (x, y) =>
    1 +
    (noise(x, y, 8, 1) - 0.5) * 0.12 +
    (noise(x, y, 32, 2) - 0.5) * 0.14 +
    (noise(x, y, 96, 3) - 0.5) * 0.16,
  asphalt: (x, y) =>
    1 +
    (noise(x, y, 6, 4) - 0.5) * 0.08 +
    (noise(x, y, 128, 5) - 0.5) * 0.2 +
    (hash3(x >> 1, y >> 1, 6) % 97 === 0 ? 0.22 : 0),
  // 4 x 4 slabs, each its own tone, with dark joints
  paving: (x, y) => {
    const s = SIZE / 4;
    const joint = x % s < 3 || y % s < 3;
    const slab = hash3(Math.floor(x / s), Math.floor(y / s), 7) / 4294967296;
    return joint
      ? 0.8
      : 1.02 + (slab - 0.5) * 0.1 + (noise(x, y, 64, 8) - 0.5) * 0.06;
  },
  dirt: (x, y) =>
    1 +
    (noise(x, y, 5, 9) - 0.5) * 0.24 +
    (noise(x, y, 24, 10) - 0.5) * 0.12 +
    (noise(x, y, 80, 11) > 0.78 ? 0.12 : 0),
  // wind ripples
  sand: (x, y) =>
    1 +
    Math.sin(((y + noise(x, y, 6, 12) * 40) / SIZE) * Math.PI * 2 * 12) * 0.04 +
    (noise(x, y, 128, 13) - 0.5) * 0.08,
  // four planks with stretched grain
  wood: (x, y) => {
    const s = SIZE / 4;
    const plank = Math.floor(y / s);
    const tone = hash3(plank, 0, 14) / 4294967296;
    const grain = noise(x, y * 8 + plank * 31, 8, 15);
    const end = (x + hash3(plank, 1, 16)) % SIZE < 3;
    return y % s < 3 || end
      ? 0.74
      : 1.02 + (tone - 0.5) * 0.14 + (grain - 0.5) * 0.18;
  },
  // running bond, light mortar
  brick: (x, y) => {
    const h = SIZE / 8;
    const w = SIZE / 4;
    const row = Math.floor(y / h);
    const u = (x + (row % 2) * (w / 2)) % SIZE;
    if (y % h < 4 || u % w < 4) return 1.3;
    return 0.96 + (hash3(Math.floor(u / w), row, 17) / 4294967296 - 0.5) * 0.24;
  },
  // rows of rounded tiles, darker under each overlap
  roof: (x, y) => {
    const h = SIZE / 8;
    const w = SIZE / 8;
    const row = Math.floor(y / h);
    const u = ((x + (row % 2) * (w / 2)) % w) / w;
    const v = (y % h) / h;
    const lap = v + Math.sin(u * Math.PI) * 0.22;
    return lap > 1 ? 0.76 : 0.94 + lap * 0.14 - (u < 0.06 ? 0.12 : 0);
  },
  // basket weave
  fabric: (x, y) => {
    const s = 16;
    const over = (Math.floor(x / s) + Math.floor(y / s)) % 2;
    const t = ((over ? x : y) % s) / s;
    return (
      0.92 + Math.sin(t * Math.PI) * 0.12 + (noise(x, y, 64, 18) - 0.5) * 0.06
    );
  },
};

let atlas: DataArrayTexture | null = null;

/** The shared atlas (drawn on first use; layer = index in `SURFACES`). */
export function surfaceAtlas(): DataArrayTexture {
  if (atlas) return atlas;
  const data = new Uint8Array(SIZE * SIZE * SURFACES.length);
  SURFACES.forEach((name, layer) => {
    const px = new Float32Array(SIZE * SIZE);
    let sum = 0;
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++)
        sum += px[y * SIZE + x] = TILES[name](x, y);
    // every tile averages to "unchanged", so far away (top mip) the colour is the builder's
    const k = (128 * SIZE * SIZE) / sum;
    const at = layer * SIZE * SIZE;
    for (let i = 0; i < px.length; i++)
      data[at + i] = Math.max(0, Math.min(255, Math.round(px[i] * k)));
  });
  atlas = new DataArrayTexture(data, SIZE, SIZE, SURFACES.length);
  atlas.format = RedFormat;
  atlas.wrapS = atlas.wrapT = RepeatWrapping;
  atlas.magFilter = LinearFilter;
  atlas.minFilter = LinearMipmapLinearFilter;
  atlas.generateMipmaps = true;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  return atlas;
}
