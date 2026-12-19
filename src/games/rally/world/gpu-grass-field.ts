import type { GrassSpot, ScatterField } from './scatter';
import type { TerrainSampler } from './heightfield';

/**
 * The ground under the GPU grass (`?grass=gpu`, engine/gpu-grass.ts), DOM-free: square tiles of a grid window round the
 * camera, each texel = ground height, grass plants per m², straw share and metres clear of the road.
 */

/** Texel size (m), texels per tile side, tiles per window side: an 896 m window (past the far ring from anywhere in the middle tile). */
export const TEXEL = 2;
export const TILE = 32;
export const TILES = 14;
export const WINDOW = TILE * TILES;
/**
 * A second, heights-only window of 1 m texels round the camera (224 m: 96 m ahead at least, a margin over the 60 m the shader reads) for the near ring: at 2 m a few in a hundred
 * cards stand off the banks and ditch lips the 1 m terrain draws.
 */
export const NEAR_TEXEL = 1;
export const NEAR_TILES = 7;
export const NEAR_WINDOW = TILE * NEAR_TILES;

export class GrassField {
  private spot: GrassSpot = { density: 0, dry: 0, clearance: 0 };
  private heights = new Float32Array((TILE + 1) * (TILE + 1));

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

  /** Fill `out` (TILE² x RGBA) with the tile whose first texel is (tx * TILE, tz * TILE), a row a step. */
  *tile(tx: number, tz: number, out: Float32Array): Generator<void, void> {
    const h = this.heights;
    const n = TILE + 1;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++)
        h[j * n + i] = this.ground.height(
          (tx * TILE + i + 0.5) * TEXEL,
          (tz * TILE + j + 0.5) * TEXEL,
        );
      yield;
    }
    const spot = this.spot;
    for (let j = 0; j < TILE; j++) {
      for (let i = 0; i < TILE; i++) {
        const k = (j * TILE + i) * 4;
        const y = h[j * n + i];
        const slope =
          Math.hypot(h[j * n + i + 1] - y, h[(j + 1) * n + i] - y) / TEXEL;
        this.scatter.grassAt(
          (tx * TILE + i + 0.5) * TEXEL,
          (tz * TILE + j + 0.5) * TEXEL,
          1 - 1 / Math.sqrt(1 + slope * slope),
          spot,
        );
        out[k] = y;
        out[k + 1] = slope > 0.55 ? 0 : spot.density;
        // (straw per m², not its share: the shader divides after blending texels, so an empty one beside it
        // does not turn the verge green)
        out[k + 2] = out[k + 1] * spot.dry;
        out[k + 3] = spot.clearance;
      }
      yield;
    }
  }
}
