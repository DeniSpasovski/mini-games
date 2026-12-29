import { describe, expect, test } from '@rstest/core';
import { propertiesLandmark as landmark } from '../../src/games/rally/maps/petralica/properties';
import {
  fenceRuns,
  GATES,
  gateEnds,
  distToLine,
  LOT,
  ORCHARD,
  PAIR_HALF,
  pairToWorld,
  TANK_PAIRS,
  tankBase,
  ROAD_TREES,
  YARD_TREES,
} from '../../src/games/rally/maps/petralica/properties/layout';
import {
  CANAL,
  DRIVE,
  FOUNTAIN,
  LOT_SIDE,
  mainRoadZ,
  nearPolygon,
  OLD_TREES,
  parkLevel,
  ROAD_SIDE,
  streetAt,
} from '../../src/games/rally/maps/petralica/ginovci/layout';
import { ginovciLandmark } from '../../src/games/rally/maps/petralica/ginovci';
import { petralicaMap } from '../../src/games/rally/maps/petralica/map';
import { newRoadQuery } from '../../src/games/rally/world/road';
import { World } from '../../src/games/rally/world/world';

describe('petralica features', () => {
  const world = new World(petralicaMap);
  const road = world.gen.road;
  const rq = newRoadQuery();
  /** Distance from the stage road's centre line. */
  const off = (x: number, z: number) => road.query(x, z, rq).distance;

  test('lines stand off the stage road', () => {
    for (const run of fenceRuns())
      for (let i = 1; i < run.length; i++)
        for (let t = 0; t <= 1; t += 0.05) {
          const x = run[i - 1][0] + (run[i][0] - run[i - 1][0]) * t;
          const z = run[i - 1][1] + (run[i][1] - run[i - 1][1]) * t;
          expect(off(x, z)).toBeGreaterThan(5);
        }
    for (const g of GATES)
      for (const [x, z] of gateEnds(g)) expect(off(x, z)).toBeGreaterThan(5);
  });

  test('fixed scatter stands off the stage road', () => {
    for (const [x, z] of [...ROAD_TREES, ...YARD_TREES])
      expect(off(x, z)).toBeGreaterThan(6);
  });

  test('outlines close up', () => {
    const runs = fenceRuns();
    expect(runs.length).toBe(GATES.length);
    const length = (pts: [number, number][]) =>
      pts.reduce(
        (s, p, i) =>
          i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0,
        0,
      );
    const fence = runs.reduce((s, r) => s + length(r), 0);
    const rings = length([...ORCHARD, ORCHARD[0]]) + length([...LOT, LOT[0]]);
    const gates = GATES.reduce((s, g) => s + g.width, 0);
    expect(Math.abs(fence + gates - rings)).toBeLessThan(0.01);
  });

  test('props sit inside their outline, level', () => {
    const inside = (x: number, z: number) => {
      let c = false;
      for (let i = 0, j = ORCHARD.length - 1; i < ORCHARD.length; j = i++) {
        const [xi, zi] = ORCHARD[i];
        const [xj, zj] = ORCHARD[j];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)
          c = !c;
      }
      return c;
    };
    const ring = [...ORCHARD, ORCHARD[0]];
    const h = (x: number, z: number) => world.analytic.height(x, z);
    for (const pair of TANK_PAIRS) {
      const base = tankBase(pair, h);
      for (const u of [-1, 1])
        for (const v of [-1, 1]) {
          const [x, z] = pairToWorld(pair, u * PAIR_HALF[0], v * PAIR_HALF[1]);
          expect(inside(x, z)).toBe(true);
          expect(distToLine(x, z, ring)).toBeGreaterThan(0.8);
          expect(base - h(x, z)).toBeGreaterThanOrEqual(0.3 - 1e-6);
          expect(base - h(x, z)).toBeLessThan(1);
        }
    }
  });

  test('colliders stay off the road surface', () => {
    for (const c of landmark.colliders(world.analytic))
      expect(off(c.x, c.z)).toBeGreaterThan(4);
  });

  test('the canal at the start is a pit beside the street, off every road', () => {
    const net = world.gen.netField!;
    const mid = CANAL.reduce(
      ([a, b], [x, z]) => [a + x / CANAL.length, b + z / CANAL.length],
      [0, 0],
    );
    expect(world.gen.height(mid[0], mid[1])).toBeLessThan(-0.7);
    for (const s of [9, 11, 13]) {
      const p = streetAt(s, -2.5);
      expect(world.gen.height(p.x, p.z)).toBeGreaterThan(0.3);
    }
    // (a side road's wide curve would hang its asphalt into it)
    expect(net.occupied(mid[0], mid[1], 0, false, false, true)).toBe(false);
    for (const [x, z] of CANAL)
      expect(
        net.occupied(
          x + (mid[0] - x) * 0.15,
          z + (mid[1] - z) * 0.15,
          0,
          false,
          false,
          true,
        ),
      ).toBe(false);
  });

  test("the market's yard lies 70-80 cm under the main road, the park over the lot", () => {
    const [x, z] = OLD_TREES[0].at;
    const drop = world.gen.height(x, mainRoadZ(x)) - world.gen.height(x, z);
    expect(drop).toBeGreaterThan(0.7);
    expect(drop).toBeLessThan(0.8);
    const [ax, az] = LOT_SIDE[1];
    const step =
      world.gen.height(ax, az + 0.5) - world.gen.height(ax, az - 0.5);
    expect(step).toBeGreaterThan(0.25);
  });

  test("the park's railing is as high all along as it is drawn", () => {
    const [a, b] = ROAD_SIDE;
    const solids = ginovciLandmark.colliders!(world.analytic);
    for (const t of [0.05, 0.5, 0.95]) {
      const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const rail = solids.find(
        (c) => c.kind === 'box' && Math.hypot(c.x - x, c.z - z) < 1.1,
      )!;
      expect(Math.abs(rail.y + rail.h - parkLevel(x) - 0.8)).toBeLessThan(0.1);
    }
  });

  test('nothing grows on the yard or in the fountain; the tent has its place', () => {
    for (const at of [[-1300.4, 3871.6], FOUNTAIN])
      expect(ginovciLandmark.occupies!(at[0], at[1], 1.5)).toBe(true);
    const tent = world.servicePark?.instances.find((i) => i.asset === 'gazebo');
    expect(tent && nearPolygon(DRIVE, tent.x, tent.z, 0)).toBe(true);
  });
});
