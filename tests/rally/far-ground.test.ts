import { expect, rs, test } from '@rstest/core';
import { MeshBasicMaterial } from 'three';
import { FarGround } from '../../src/games/rally/world/far-ground';
import type {
  TerrainAnswer,
  TerrainJobs,
} from '../../src/games/rally/world/terrain-jobs';

// The real terrain material draws its textures on a canvas (no DOM here).
rs.mock('../../src/games/rally/world/terrain-material', () => ({
  getTerrainMaterial: () => new MeshBasicMaterial(),
}));

/** A worker that answers every strip at once with a flat grid. */
function instantJobs() {
  const sent: { z: number; nz: number }[] = [];
  const jobs = {
    ready: true,
    failed: false,
    tile(
      g: { z: number; nx: number; nz: number },
      done: (r: TerrainAnswer | null) => void,
    ) {
      sent.push({ z: g.z, nz: g.nz });
      const v = g.nx * g.nz;
      done({
        id: 0,
        tile: {
          pos: new Float32Array(v * 3).fill(1),
          nor: new Float32Array(v * 3),
          spl: new Uint8Array(v * 4),
        },
      });
      return true;
    },
  } as unknown as TerrainJobs;
  return { jobs, sent };
}

/** Drawn (non-degenerate) triangles of the mesh's current index. */
function drawn(f: FarGround): number {
  const idx = f.mesh.geometry.index!.array;
  let n = 0;
  for (let i = 0; i < idx.length; i += 3)
    if (idx[i] !== idx[i + 1] || idx[i] !== idx[i + 2]) n++;
  return n;
}

/** Run updates until the index has been swapped in (SWAP_MS apart). */
function settle(f: FarGround, now: { t: number }) {
  for (let i = 0; i < 40; i++) {
    now.t += 300;
    f.update();
  }
}

test('far ground fills the whole map, nearest strip first, and leaves out chunks a streamed tile covers', () => {
  const now = { t: 1000 };
  rs.spyOn(performance, 'now').mockImplementation(() => now.t);
  const lim = { x0: -3, x1: 4, z0: -10, z1: 9 }; // 8 x 20 chunks
  const { jobs, sent } = instantJobs();
  const f = new FarGround(lim, 64, jobs, 6 * 64); // focus in chunk row 6
  settle(f, now);
  // the strip holding the focus went first; every strip was asked for once
  expect(sent[0].z).toBe(6 * 64);
  expect(sent.length).toBe(5);
  const perChunk = 4 * 2; // 2 x 2 quads, 2 triangles each
  const all = 8 * 20 * perChunk;
  expect(drawn(f)).toBe(all);
  // a streamed tile over 2 x 2 chunks: those cells go; uncovering brings them back
  for (const [cx, cz] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ])
    f.cover(cx, cz, true);
  settle(f, now);
  expect(drawn(f)).toBe(all - 4 * perChunk);
  f.cover(1, 1, false);
  settle(f, now);
  expect(drawn(f)).toBe(all - 3 * perChunk);
  // outside the map: ignored
  f.cover(100, 100, true);
  settle(f, now);
  expect(drawn(f)).toBe(all - 3 * perChunk);
  // vertices are in world space, heights from the worker
  const p = f.mesh.geometry.attributes.position.array;
  expect(p[0]).toBe(-3 * 64);
  expect(p[1]).toBe(1);
  expect(p[2]).toBe(-10 * 64);
});
