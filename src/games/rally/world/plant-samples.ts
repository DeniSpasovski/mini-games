import type { World } from './world';

/** A part of the map of what grows: its first corner (m), and how many texels of `texel` m each way. */
export interface PlantBox {
  x: number;
  z: number;
  nx: number;
  nz: number;
  texel: number;
}

const wrap = (v: number, n: number) => ((v % n) + n) % n;

/**
 * How steep the land is (1 - its normal's y) by heights `CELL` m apart, each worked out when first asked for. The 1 m
 * heightfield builds a whole chunk for one place it does not have yet, 10-25 ms: the terrain worker brings them near the
 * camera only.
 */
class Steepness {
  private static readonly CELL = 4;
  private static readonly SIDE = 128;
  private height = new Float32Array(Steepness.SIDE ** 2);
  /** Which node each height is of. */
  private node = new Float64Array(Steepness.SIDE ** 2).fill(Number.NaN);

  constructor(private land: World['analytic']) {}

  private at(i: number, j: number): number {
    const { SIDE, CELL } = Steepness;
    const k = wrap(j, SIDE) * SIDE + wrap(i, SIDE);
    const id = j * 1e6 + i;
    if (this.node[k] !== id) {
      this.node[k] = id;
      this.height[k] = this.land.height(i * CELL, j * CELL);
    }
    return this.height[k];
  }

  readonly of = (x: number, z: number): number => {
    const { CELL } = Steepness;
    const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    const [a, b] = [this.at(i, j), this.at(i + 1, j)];
    const [c, d] = [this.at(i, j + 1), this.at(i + 1, j + 1)];
    const dx = (b + d - a - c) / 2 / CELL;
    const dz = (c + d - a - b) / 2 / CELL;
    return 1 - 1 / Math.sqrt(1 + dx * dx + dz * dz);
  };
}

/**
 * What grows, texel by texel (r tall grass, g crop, b reeds: cover; a the tall grass's height / 2 m), for the map round the
 * camera (world/shader-plants.ts): the terrain worker samples it while driving, the page at a start.
 */
export class PlantSampler {
  private steep: Steepness;
  private out = new Float32Array(4);

  constructor(private world: Pick<World, 'scatter' | 'analytic'>) {
    this.steep = new Steepness(world.analytic);
  }

  /** The texel whose first corner is (x, z) into `data` from `at` on. */
  texel(
    x: number,
    z: number,
    texel: number,
    data: Uint8Array,
    at: number,
  ): void {
    const { out } = this;
    this.world.scatter.plantAt(
      x + texel / 2,
      z + texel / 2,
      out,
      this.steep.of,
    );
    for (let k = 0; k < 4; k++)
      data[at + k] = Math.round(Math.min(1, out[k]) * 255);
  }

  /** A box row by row. */
  box(b: PlantBox): Uint8Array {
    const data = new Uint8Array(b.nx * b.nz * 4);
    for (let j = 0, at = 0; j < b.nz; j++)
      for (let i = 0; i < b.nx; i++, at += 4)
        this.texel(b.x + i * b.texel, b.z + j * b.texel, b.texel, data, at);
    return data;
  }
}
