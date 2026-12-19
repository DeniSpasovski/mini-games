import { expect, rs, test } from '@rstest/core';
import { jackieMap } from '../../src/games/rally/maps/jackie/map';
import { tileSamples } from '../../src/games/rally/world/terrain-samples';
import { World } from '../../src/games/rally/world/world';

/**
 * The road-opening pass of a road network map's coarse terrain tiles (TerrainGrid `openRoads`): its samples come from
 * a shared half-step grid, and land no way reaches is left as it is (NetField `quiet`).
 */
const noCtx: unknown = new Proxy(
  {},
  {
    get: (_, p) =>
      p === 'measureText'
        ? (t: string) => ({ width: t.length * 10 })
        : p === 'createImageData' || p === 'getImageData'
          ? (w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            })
          : () => noCtx,
    set: () => true,
  },
);
rs.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
  noCtx as never,
);

/** The same samples (half vertex steps) and rule as `TerrainGrid.vertices`, asked one vertex at a time. */
const AROUND: [number, number][] = [];
for (let b = -2; b <= 2; b++)
  for (let a = -2; a <= 2; a++) {
    const r2 = a * a + b * b;
    if (r2 > 0 && (r2 <= 5 || (r2 === 8 && a === b))) AROUND.push([a, b]);
  }

test('jackie coarse tiles open the roads from the shared half-step grid', () => {
  const world = new World(jackieMap);
  const gen = world.gen;
  const field = gen.netField!;
  const road = world.road;
  let lowered = 0;
  for (const [s, d, span] of [
    [1200, 2, 2],
    [4600, 4, 4],
    [6800, 8, 8],
  ]) {
    const p = road.at(s);
    const q = 64 / d;
    const g = {
      x: Math.floor(p.x / 64) * 64,
      z: Math.floor(p.z / 64) * 64,
      d,
      nx: span * q + 1,
      nz: span * q + 1,
      chunkStep: q,
    };
    const open = tileSamples(world, g);
    const closed = tileSamples(world, { ...g, closed: true });
    for (let j = 0; j < g.nz; j++)
      for (let i = 0; i < g.nx; i++) {
        const v = j * g.nx + i;
        const x = g.x + i * d;
        const z = g.z + j * d;
        const h0 = closed.pos[v * 3 + 1];
        let h = h0;
        if (!field.quiet(x - d, z - d, x + d, z + d))
          for (const [a, b] of AROUND) {
            const sx = x + (a * d) / 2;
            const sz = z + (b * d) / 2;
            const y = gen.meshHeight(sx, sz);
            if (y >= h) continue;
            const r = (d / 2) * Math.hypot(a, b);
            if (h0 - y > 0.35 * r || field.occupied(sx, sz, 0.5)) h = y;
          }
        const got = open.pos[v * 3 + 1];
        // (only ever lowers; the grid keeps float32 heights)
        expect(got).toBeLessThanOrEqual(h0 + 1e-4);
        expect(Math.abs(got - h)).toBeLessThan(1e-3);
        if (got < h0 - 0.05) lowered++;
      }
  }
  // (the parkway's cuts and walls are in these tiles: the pass did open something)
  expect(lowered).toBeGreaterThan(50);
});

test('jackie land no way reaches keeps its height', () => {
  const world = new World(jackieMap);
  const field = world.gen.netField!;
  // A quiet 64 m chunk somewhere on the map: its LOD3 tile is the same open or closed.
  const b = world.map.bounds;
  let found = 0;
  for (let z = b.minZ + 512; z < b.maxZ - 512 && found < 2; z += 320)
    for (let x = b.minX + 512; x < b.maxX - 512 && found < 2; x += 320) {
      const gx = Math.floor(x / 64) * 64;
      const gz = Math.floor(z / 64) * 64;
      if (!field.quiet(gx - 8, gz - 8, gx + 72, gz + 72)) continue;
      found++;
      const g = { x: gx, z: gz, d: 8, nx: 9, nz: 9, chunkStep: 8 };
      const open = tileSamples(world, g);
      const closed = tileSamples(world, { ...g, closed: true });
      expect([...open.pos]).toEqual([...closed.pos]);
    }
  expect(found).toBe(2);
});

test('jackie far ground never stands over the stage road', () => {
  // world/far-ground.ts: 32 m vertices. Without the opening pass it stood up to 5 m over the sunken parkway and
  // buried the road ahead whenever the streamed tiles fell behind at speed.
  const world = new World(jackieMap);
  const road = world.stageRoad;
  const tiles = new Map<string, Float32Array>();
  let worst = -Infinity;
  for (let s = 0; s <= road.length; s += 8) {
    const p = road.at(s);
    const cx = Math.floor(p.x / 64);
    const cz = Math.floor(p.z / 64);
    let h = tiles.get(`${cx},${cz}`);
    if (!h) {
      const r = tileSamples(world, {
        x: cx * 64,
        z: cz * 64,
        d: 32,
        nx: 3,
        nz: 3,
        chunkStep: 2,
      });
      h = Float32Array.from({ length: 9 }, (_, v) => r.pos[v * 3 + 1]);
      tiles.set(`${cx},${cz}`, h);
    }
    const fx = (p.x - cx * 64) / 32;
    const fz = (p.z - cz * 64) / 32;
    const i = Math.min(1, Math.floor(fx));
    const j = Math.min(1, Math.floor(fz));
    const u = fx - i;
    const w = fz - j;
    const y =
      (h[j * 3 + i] * (1 - u) + h[j * 3 + i + 1] * u) * (1 - w) +
      (h[j * 3 + 3 + i] * (1 - u) + h[j * 3 + 4 + i] * u) * w;
    worst = Math.max(worst, y - p.y);
  }
  expect(worst).toBeLessThan(1.5);
});
