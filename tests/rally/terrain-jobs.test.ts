import { expect, rs, test } from '@rstest/core';
import { type Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { jackieMap } from '../../src/games/rally/maps/jackie/map';
import type { MapDef } from '../../src/games/rally/maps/shared/types';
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
  setPlough: () => {},
  setTurfLook: () => {},
  setBankShade: () => {},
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

/** A map's page world and its worker's own, built once for all tests here (The Jackie's takes seconds). */
const built = new Map<MapDef, { page: World; worker: World }>();
const worldsOf = (map: MapDef) => {
  let w = built.get(map);
  if (!w)
    built.set(map, (w = { page: new World(map), worker: new World(map) }));
  return w;
};

/** Bit for bit the same numbers (`toEqual` on a tile's thousands of vertices takes a second). */
const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  const bytes = (v: ArrayLike<number>) => {
    const t = v as Float32Array;
    return Buffer.from(t.buffer, t.byteOffset, t.byteLength);
  };
  return bytes(a).equals(bytes(b));
};

/**
 * Drives the inline and the worker-fed renderer over the same stretch and checks they hold the same tiles, vertex for
 * vertex: the test map, and The Jackie (a road network map: its far tiles come from the worker, `openRoads` and all).
 */
function sameTiles(map: MapDef, from: number, to: number, step: number) {
  const { page, worker } = worldsOf(map);
  const inline = new TerrainRenderer(page, { viewDistance: 600 });
  const fake = fakeJobs(worker);
  const viaJobs = new TerrainRenderer(page, {
    viewDistance: 600,
    jobs: fake.jobs,
  });
  const road = page.road;
  for (let s = from; s < Math.min(road.length, to); s += step) {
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
      expect(same(pb, pa), `tile ${k}: positions`).toBe(true);
      expect(same(sb, sa), `tile ${k}: splat`).toBe(true);
    }
  }
  expect(fake.sent()).toBeGreaterThan(20);
}

test('tiles built from the terrain worker are the tiles built inline', () => {
  sameTiles(testMap, 50, 1250, 150);
}, 120000);

test('a loading screen never waits for the worker on a map without a far ground', () => {
  const { page: world, worker } = worldsOf(testMap);
  // (ready, and never answers: `tick` is not called)
  const fake = fakeJobs(worker);
  const t = new TerrainRenderer(world, { viewDistance: 600, jobs: fake.jobs });
  const p = world.road.at(50);
  const focus = new Vector3(p.x, p.y + 1.5, p.z);
  for (let i = 0; i < 400 && !t.update(focus, 40); i++);
  expect(t.pending).toBe(0);
  expect(fake.sent()).toBe(0);
}, 120000);

test('The Jackie: the stage opens once the ground near and the low-detail ground are there', () => {
  const { page: world, worker } = worldsOf(jackieMap);
  const fake = fakeJobs(worker);
  const t = new TerrainRenderer(world, { viewDistance: 600, jobs: fake.jobs });
  const p = world.road.at(400);
  const focus = new Vector3(p.x, p.y + 1.5, p.z);
  t.request(focus, 150);
  t.update(focus, 40);
  expect(t.ready(150)).toBe(false);
  for (let i = 0; i < 4000 && !t.ready(150, true); i++) {
    fake.tick();
    t.update(focus, 40);
  }
  const { far } = t as unknown as { far: { whole: boolean } };
  expect(far.whole || t.pending === 0).toBe(true);
  const near = [...tilesOf(t).values()].filter((x) => x.lod === 0);
  expect(near.length).toBeGreaterThan(8);
  for (let i = 0; i < 4000 && t.pending; i++) {
    fake.tick();
    t.update(focus, 40);
  }
  expect(t.pending).toBe(0);
}, 120000);

test('The Jackie: tiles built from the terrain worker are the tiles built inline', () => {
  // the start, the cemetery cut and the Queens Blvd tunnel
  sameTiles(jackieMap, 200, 7400, 3500);
}, 900000);
