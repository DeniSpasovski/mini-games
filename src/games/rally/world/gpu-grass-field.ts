import { newGrassSpot, type ScatterField } from './scatter';
import type { TerrainSampler } from './heightfield';

/**
 * What grows round the camera, for the grass the ground's shader draws (engine/gpu/grass.ts, sward.ts), DOM-free: square
 * tiles of a grid window a kilometre each way, each texel = tall straw per m², grass plants per m², straw per m² and the
 * metres inside a standing crop (`ScatterField.cropDepth`).
 */

/** Texel size (m), texels per tile side, tiles per window side. */
export const WIDE_TEXEL = 8;
export const TILE = 32;
export const WIDE_TILES = 10;
export const WIDE_WINDOW = TILE * WIDE_TILES;
/** Floats a tile takes: what grows, then its looks. */
export const TILE_FLOATS = TILE * TILE * 8;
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

  /** Fill `out` (`TILE_FLOATS`) with the tile whose first texel is (tx * TILE, tz * TILE), a row a step. */
  *tile(tx: number, tz: number, out: Float32Array): Generator<void, void> {
    const texel = WIDE_TEXEL;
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
        out[k + 1] = spot.density;
        // (straw per m², not its share: the shader divides after blending texels, so an empty one beside it
        // does not turn the verge green)
        out[k + 2] = out[k + 1] * spot.dry;
        out[k] = out[k + 2] * spot.tall;
        out[k + 3] = this.scatter.cropDepth(
          (tx * TILE + i + 0.5) * texel,
          (tz * TILE + j + 0.5) * texel,
        );
        packLooks(spot.looks, out, TILE * TILE * 4 + k);
      }
      yield;
    }
  }
}
