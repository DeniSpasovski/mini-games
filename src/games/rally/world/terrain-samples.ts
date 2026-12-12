import { CHUNK_CELLS } from './heightfield';
import type { TerrainAnswer } from './terrain-jobs';
import { TerrainGrid } from './terrain-renderer';
import type { World } from './world';

/**
 * What the terrain worker answers (terrain-worker.ts; tests call it directly): a 1 m heightfield chunk with the drawn
 * cut under the road slabs at every vertex of its LOD0 tile, as TerrainRenderer.buildGeometry reads `gen.sink`.
 */
export function chunkSamples(
  world: World,
  cx: number,
  cz: number,
): Pick<TerrainAnswer, 'chunk' | 'sink'> {
  const chunk = world.heightfield.build(cx, cz);
  const n = CHUNK_CELLS + 1;
  const sink = new Float64Array(n * n);
  const cut = world.gen.sink;
  if (cut) {
    const cs = world.heightfield.chunkSize;
    const cell = world.heightfield.cell;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++)
        sink[j * n + i] = cut(cx * cs + i * cell, cz * cs + j * cell);
  }
  return { chunk, sink };
}

/** A coarse tile's vertices, sampled as TerrainRenderer.sample does (with room for its skirts). */
export function tileSamples(
  world: World,
  g: {
    x: number;
    z: number;
    d: number;
    nx: number;
    nz: number;
    chunkStep: number;
    closed?: boolean;
  },
): NonNullable<TerrainAnswer['tile']> {
  const { x, z, d, nx, nz, chunkStep, closed } = g;
  const vcount = nx * nz + 2 * (nx + nz);
  const pos = new Float32Array(vcount * 3);
  const nor = new Float32Array(vcount * 3);
  const spl = new Uint8Array(vcount * 4);
  const grid = new TerrainGrid(world.gen, x, z, d, nx, nz, chunkStep, !closed);
  grid.heights(0, nz + 2);
  grid.vertices(0, nz, pos, nor, spl);
  return { pos, nor, spl };
}
