import { expect, rs, test } from '@rstest/core';
import { type Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { testMap } from '../../src/games/rally/maps/test/map';
import type {
  TerrainAnswer,
  TerrainJobs,
} from '../../src/games/rally/world/terrain-jobs';
import { TerrainRenderer } from '../../src/games/rally/world/terrain-renderer';
import {
  chunkSamples,
  tileSamples,
} from '../../src/games/rally/world/terrain-samples';
import { World } from '../../src/games/rally/world/world';

// The real terrain material draws its textures on a canvas (no DOM here).
rs.mock('../../src/games/rally/world/terrain-material', () => ({
  getTerrainMaterial: () => new MeshBasicMaterial(),
  setGroundTint: () => {},
  setGroundMoisture: () => {},
  setCulvertHoles: () => {},
  setLowWater: () => {},
  GRAVEL_SHARP: 0.5,
  GRAVEL_SPEC: 0.5,
  RELIEF_FADE: 0.55,
}));

interface Tile {
  cx: number;
  cz: number;
  span: number;
  lod: number;
  mesh: Mesh;
}
const tilesOf = (t: TerrainRenderer): Map<number, Tile> =>
  (t as unknown as { tiles: Map<number, Tile> }).tiles;

/** The worker as the streamer sees it: answers from its own World, a few frames late (one in five fails). */
function fakeJobs(world: World) {
  const queue: { due: number; run: () => void }[] = [];
  let frame = 0;
  let n = 0;
  const answer = (
    make: () => Omit<TerrainAnswer, 'id'>,
    done: (r: TerrainAnswer | null) => void,
  ): boolean => {
    const k = n++;
    queue.push({
      due: frame + 1 + (k % 3),
      run: () => done(k % 5 === 4 ? null : { id: k, ...make() }),
    });
    return true;
  };
  const jobs = {
    ready: true,
    failed: false,
    chunk: (cx: number, cz: number, done: (r: TerrainAnswer | null) => void) =>
      answer(() => chunkSamples(world, cx, cz), done),
    tile: (
      g: Parameters<TerrainJobs['tile']>[0],
      done: (r: TerrainAnswer | null) => void,
    ) => answer(() => ({ tile: tileSamples(world, g) }), done),
  };
  const tick = (): void => {
    frame++;
    for (let i = queue.length - 1; i >= 0; i--)
      if (queue[i].due <= frame) queue.splice(i, 1)[0].run();
  };
  return { jobs: jobs as unknown as TerrainJobs, tick, sent: () => n };
}

test('tiles built from the terrain worker are the tiles built inline', () => {
  const inline = new TerrainRenderer(new World(testMap), { viewDistance: 600 });
  const worldB = new World(testMap);
  const fake = fakeJobs(new World(testMap));
  const viaJobs = new TerrainRenderer(worldB, {
    viewDistance: 600,
    jobs: fake.jobs,
  });
  const road = worldB.road;
  for (let s = 50; s < Math.min(road.length, 1250); s += 150) {
    const p = road.at(s);
    const focus = new Vector3(p.x, p.y + 1.5, p.z);
    for (let i = 0; i < 2000 && !inline.update(focus, 1e9); i++);
    // a small budget: the near tiles may fall back inline, the rest wait for their answers across frames
    for (let i = 0; i < 2000 && !viaJobs.update(focus, 0.5); i++) fake.tick();
    expect(viaJobs.pending).toBe(0);
    const a = tilesOf(inline);
    const b = tilesOf(viaJobs);
    expect([...b.keys()].sort()).toEqual([...a.keys()].sort());
    for (const [k, t] of a) {
      const u = b.get(k)!;
      expect(u.lod).toBe(t.lod);
      const pa = t.mesh.geometry.attributes.position.array;
      const pb = u.mesh.geometry.attributes.position.array;
      const sa = t.mesh.geometry.attributes.splat.array;
      const sb = u.mesh.geometry.attributes.splat.array;
      expect(pb).toEqual(pa);
      expect(sb).toEqual(sa);
    }
  }
  expect(fake.sent()).toBeGreaterThan(20);
}, 120000);
