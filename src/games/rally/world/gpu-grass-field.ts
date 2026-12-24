import { newGrassSpot, type ScatterField } from './scatter';
import type { TerrainSampler } from './heightfield';

/**
 * The ground under the GPU grass (engine/gpu/grass.ts), DOM-free: square tiles of a grid window round the
 * camera, each texel = ground height, grass plants per m², straw per m² and `packClear`. The wide window has the tall
 * straw per m² in place of the height, and the metres inside a standing crop (`ScatterField.cropDepth`) last.
 */

/** Texel size (m), texels per tile side, tiles per window side: a 448 m window (past the last cards from anywhere in the middle tile). */
export const TEXEL = 2;
export const TILE = 32;
export const TILES = 7;
export const WINDOW = TILE * TILES;
/**
 * A second, heights-only window of 1 m texels round the camera (224 m: 96 m ahead at least, a margin over the 60 m the shader reads) for the cards near the camera: at 2 m a few in a hundred
 * cards stand off the banks and ditch lips the 1 m terrain draws.
 */
export const NEAR_TEXEL = 1;
export const NEAR_TILES = 7;
export const NEAR_WINDOW = TILE * NEAR_TILES;

/** A third, coarse one, a kilometre round the camera, for the grass drawn by the ground's shader (engine/gpu/sward.ts). */
export const WIDE_TEXEL = 8;
export const WIDE_TILES = 10;
export const WIDE_WINDOW = TILE * WIDE_TILES;
/** Metres clear of the road (in 1/16) and, in the fraction, the share of tall straw in the straw (x TALL_SHARE). */
export const CLEAR_STEPS = 16;
export const TALL_SHARE = 0.98;
export const packClear = (clear: number, tall: number): number =>
  Math.floor(clear * CLEAR_STEPS) + tall * TALL_SHARE;
/**
 * Tint and size of the three sorts of grass at a texel (`GrassSpot.looks`), three bytes to a float: the tint of the green
 * grass, of the short and of the tall straw, then the three sizes. A sort that does not grow there has size 0.
 */
export const TINT_STEPS = 100;
export const SIZE_STEPS = 50;
export function packLooks(looks: Float32Array, out: Float32Array, at: number) {
  const byte = (v: number, steps: number) =>
    Math.min(255, Math.round(v * steps));
  const three = (a: number, b: number, c: number) => a + b * 256 + c * 65536;
  for (let k = 0; k < 3; k++)
    out[at + k] = three(
      byte(looks[k * 4], TINT_STEPS),
      byte(looks[k * 4 + 1], TINT_STEPS),
      byte(looks[k * 4 + 2], TINT_STEPS),
    );
  out[at + 3] = three(
    byte(looks[3], SIZE_STEPS),
    byte(looks[7], SIZE_STEPS),
    byte(looks[11], SIZE_STEPS),
  );
}

export type GrassWindow = 'near' | 'mid' | 'wide';
/** Floats a tile of a window takes: heights only, or the cover and then the looks. */
export const tileFloats = (window: GrassWindow): number =>
  TILE * TILE * (window === 'near' ? 1 : 8);

export class GrassField {
  private spot = newGrassSpot();
  private heights = new Float32Array((TILE + 1) * (TILE + 1));
  /** A crop stands on the map in its season. */
  get hasCrop(): boolean {
    return this.scatter.cropRules.length > 0;
  }

  constructor(
    private scatter: ScatterField,
    private ground: Pick<TerrainSampler, 'height'>,
  ) {}

  /** Fill `out` (TILE²) with the near window's tile (tx, tz): ground heights, a row a step. */
  *nearTile(tx: number, tz: number, out: Float32Array): Generator<void, void> {
    for (let j = 0; j < TILE; j++) {
      for (let i = 0; i < TILE; i++)
        out[j * TILE + i] = this.ground.height(
          (tx * TILE + i + 0.5) * NEAR_TEXEL,
          (tz * TILE + j + 0.5) * NEAR_TEXEL,
        );
      yield;
    }
  }

  /** Fill `out` with tile (tx, tz) of a window. */
  fill(
    window: GrassWindow,
    tx: number,
    tz: number,
    out: Float32Array,
  ): Generator<void, void> {
    return window === 'near'
      ? this.nearTile(tx, tz, out)
      : this.tile(tx, tz, out, window === 'wide' ? WIDE_TEXEL : TEXEL);
  }

  /** Fill `out` (`tileFloats`) with the tile whose first texel is (tx * TILE, tz * TILE), a row a step. */
  *tile(
    tx: number,
    tz: number,
    out: Float32Array,
    texel = TEXEL,
  ): Generator<void, void> {
    const h = this.heights;
    const n = TILE + 1;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++)
        h[j * n + i] = this.ground.height(
          (tx * TILE + i + 0.5) * texel,
          (tz * TILE + j + 0.5) * texel,
        );
      yield;
    }
    const spot = this.spot;
    for (let j = 0; j < TILE; j++) {
      for (let i = 0; i < TILE; i++) {
        const k = (j * TILE + i) * 4;
        const y = h[j * n + i];
        const slope =
          Math.hypot(h[j * n + i + 1] - y, h[(j + 1) * n + i] - y) / texel;
        this.scatter.grassAt(
          (tx * TILE + i + 0.5) * texel,
          (tz * TILE + j + 0.5) * texel,
          1 - 1 / Math.sqrt(1 + slope * slope),
          spot,
        );
        out[k] = y;
        out[k + 1] = spot.density;
        // (straw per m², not its share: the shader divides after blending texels, so an empty one beside it
        // does not turn the verge green)
        out[k + 2] = out[k + 1] * spot.dry;
        if (texel === WIDE_TEXEL) {
          out[k] = out[k + 2] * spot.tall;
          out[k + 3] = this.scatter.cropDepth(
            (tx * TILE + i + 0.5) * texel,
            (tz * TILE + j + 0.5) * texel,
          );
        } else out[k + 3] = packClear(spot.clearance, spot.tall);
        packLooks(spot.looks, out, TILE * TILE * 4 + k);
      }
      yield;
    }
  }
}
