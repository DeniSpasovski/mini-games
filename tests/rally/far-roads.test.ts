import { describe, expect, test } from '@rstest/core';
import {
  insideLimits,
  LOAD_FIRST,
} from '../../src/games/rally/maps/ajvatovci/limits';
import { ajvatovciMap } from '../../src/games/rally/maps/ajvatovci/map';
import petralica from '../../src/games/rally/maps/petralica/data.json';
import { petralicaMap } from '../../src/games/rally/maps/petralica/map';
import { inPolygon } from '../../src/games/rally/world/v2/alignment';
import { chunkArrays } from '../../src/games/rally/world/v2/chunk-meshes';
import { netChunks } from '../../src/games/rally/world/v2/net-chunks';
import type { PathDef } from '../../src/games/rally/maps/shared/types';
import type { ChunkMesh } from '../../src/games/rally/world/v2/chunk-meshes';
import { World } from '../../src/games/rally/world/world';

/** The roads a race does not come to are built on the way (world/far-roads.ts): none may be left out or drawn twice. */
describe('ajvatovci loads the roads of its race first', () => {
  const world = new World(ajvatovciMap, ajvatovciMap.stages[0]);
  const net = world.gen.net!;
  const { first, far } = netChunks(net)!;

  test('each road and junction is in one part', () => {
    for (const of of [...net.ways, ...net.junctions])
      expect(
        [first, ...far.map((c) => c.part)].filter((p) => p.has(of)),
      ).toHaveLength(1);
  });

  test('all of the race loads, and well under all the roads', () => {
    const early = net.ways.filter((w) => first.has(w));
    const km = (ways: typeof early) =>
      ways.reduce((a, w) => a + w.al.length, 0);
    expect(km(early) / km(net.ways)).toBeLessThan(0.6);
    for (const w of net.ways) {
      const mid = w.al.n >> 1;
      if (w.stage || inPolygon(LOAD_FIRST, w.al.x[mid], w.al.z[mid]))
        expect(first.has(w)).toBe(true);
    }
  });

  test('a race on Low loads the roads by its stage alone', () => {
    const low = new World(ajvatovciMap, ajvatovciMap.stages[0]).gen.net!;
    low.loadWithin = 250;
    const part = netChunks(low)!.first;
    const km = (of: typeof part, ways: typeof low.ways) =>
      ways.reduce((a, w) => a + (of.has(w) ? w.al.length : 0), 0);
    expect(km(part, low.ways)).toBeLessThan(0.5 * km(first, net.ways));
    for (const w of low.ways) if (w.stage) expect(part.has(w)).toBe(true);
  });

  test('a far piece is built as plain arrays, on the ground', () => {
    const job = chunkArrays(world, 0);
    let r = job.next();
    while (!r.done) r = job.next();
    const meshes = r.value as ChunkMesh[];
    expect(meshes.some((m) => m.name.startsWith('net:road'))).toBe(true);
    const [cx, cz] = far[0].points;
    for (const { attributes, index } of meshes) {
      const { array, size } = attributes.position;
      expect(Math.max(...index.slice(0, 3000))).toBeLessThan(
        array.length / size,
      );
      for (let i = 0; i < array.length; i += size * 97) {
        expect(Math.hypot(array[i] - cx, array[i + 2] - cz)).toBeLessThan(2000);
        const h = world.gen.height(array[i], array[i + 2]);
        expect(Math.abs(array[i + 1] - h)).toBeLessThan(0.6);
      }
    }
  });
});

test('petralica: every road in reach of the stage loads with it', () => {
  const world = new World(petralicaMap, petralicaMap.stages[0]);
  const net = world.gen.net!;
  const { first, far } = netChunks(net)!;
  expect(far.length).toBeGreaterThan(0);
  const route = petralica.route as [number, number][];
  for (const w of net.ways) {
    if (first.has(w)) continue;
    for (let i = 0; i < w.al.n; i++) {
      const [x, z] = [w.al.x[i], w.al.z[i]];
      // (beyond the 250 m a race reaches)
      expect(
        Math.min(...route.map(([a, b]) => Math.hypot(a - x, b - z))),
      ).toBeGreaterThan(250);
    }
  }
});

test('a road is cut where it leaves the map’s own land', () => {
  const road = {
    kind: 'residential',
    width: 5,
    surface: 'tarmac',
    pts: [1000, -500, 1000, 1500, 1000, 9000],
  } as PathDef;
  const parts = insideLimits(road);
  expect(parts).toHaveLength(1);
  const { pts } = parts[0];
  expect(pts.slice(0, 5)).toEqual(road.pts.slice(0, 5));
  expect(pts.at(-1)!).toBeGreaterThan(2900);
  expect(pts.at(-1)!).toBeLessThan(3000);
  const drain = { ...road, surface: 'water' } as PathDef;
  expect(insideLimits(drain)).toEqual([drain]);
});
