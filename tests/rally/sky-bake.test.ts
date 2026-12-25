import { describe, expect, test } from '@rstest/core';
import {
  bakeSkyTile,
  HeightCache,
  PROBE_CELL,
  PROBE_FLOATS,
  RAY_AZ,
  RAY_EL,
  rayIndex,
  TILE_PROBES,
  type SkyScene,
} from '../../src/games/rally/world/sky-bake';

const SKY = 0.32;
const GROUND = 0.2;

/** A sky and a sunlit ground of one brightness each. */
const open = new Float32Array(RAY_AZ * RAY_EL * 3);
for (let a = 0; a < 360; a += 2)
  for (let e = -88; e < 90; e += 2) {
    const r = Math.cos((e * Math.PI) / 180);
    const k = rayIndex(
      Math.cos((a * Math.PI) / 180) * r,
      Math.sin((e * Math.PI) / 180),
      Math.sin((a * Math.PI) / 180) * r,
    );
    open.fill(e > 0 ? SKY : GROUND, k * 3, k * 3 + 3);
  }

function bake(scene: Partial<SkyScene>, trees: number[] = []) {
  const height = scene.height ?? (() => 0);
  const probes = bakeSkyTile(
    {
      tx: 0,
      tz: 0,
      trees: new Float32Array(trees),
      light: {
        open,
        groundSun: [GROUND * 0.8, GROUND * 0.8, GROUND * 0.8],
        groundSky: [GROUND * 0.2, GROUND * 0.2, GROUND * 0.2],
        leaf: [0.6, 1, 0.4],
        sun: [0.6, 0.7, 0.4],
      },
    },
    { height, buildings: scene.buildings ?? [] },
    new HeightCache(height),
  );
  /** The change in the light on a face at probe i, j turned to (x, y, z). */
  return (i: number, j: number, n: [number, number, number], layer = 0) => {
    const o = (layer * TILE_PROBES ** 2 + j * TILE_PROBES + i) * PROBE_FLOATS;
    return (
      0.886227 * probes[o + 1] +
      1.023328 *
        (probes[o + 4] * n[1] + probes[o + 5] * n[2] + probes[o + 6] * n[0])
    );
  };
}

describe('sky probes', () => {
  test('open flat land keeps the plain sky light exactly', () => {
    const e = bake({});
    for (const n of [
      [0, 1, 0],
      [1, 0, 0],
      [0, -1, 0],
    ] as [number, number, number][])
      for (const layer of [0, 1])
        expect(Math.abs(e(5, 9, n, layer))).toBeLessThan(1e-5);
  });

  test('a wall takes light off the side that faces it, not off the other', () => {
    // A long 12 m building east (+x) of the probe at 64, 64.
    const e = bake({
      buildings: [{ x: 84, z: 64, w: 120, d: 12, angle: Math.PI / 2, h: 12 }],
    });
    expect(e(8, 8, [1, 0, 0])).toBeLessThan(-0.05);
    expect(Math.abs(e(8, 8, [-1, 0, 0]))).toBeLessThan(
      Math.abs(e(8, 8, [1, 0, 0])) / 3,
    );
  });

  test('a hill to the north darkens faces turned north', () => {
    const e = bake({ height: (_x, z) => Math.max(0, (20 - z) * 0.9) });
    expect(e(8, 5, [0, 0, -1])).toBeLessThan(e(8, 5, [0, 0, 1]) - 0.02);
  });

  test('a closed wood is darker and greener below than at the tree tops', () => {
    const trees: number[] = [];
    for (let x = -70; x < 200; x += 5)
      for (let z = -70; z < 200; z += 5) trees.push(x, z, 3, 11, 5);
    const e = bake({}, trees);
    const floor = e(8, 8, [0, 1, 0]);
    const plain = Math.PI * SKY;
    expect(floor / plain).toBeLessThan(-0.2);
    // (never near black: an open road's exposure still has to read it)
    expect(floor / plain).toBeGreaterThan(-0.6);
    expect(e(8, 8, [0, 1, 0], 1)).toBeGreaterThan(floor / 3);
  });

  test('the height cache gives the lattice whatever block it starts in', () => {
    const f = (x: number, z: number) => x + 1000 * z;
    const g = new HeightCache(f).grid(-21, 13, 40);
    for (const [i, j] of [
      [0, 0],
      [39, 0],
      [20, 25],
      [39, 39],
    ])
      expect(g[j * 40 + i]).toBe(
        f((i - 21) * PROBE_CELL, (j + 13) * PROBE_CELL),
      );
  });
});
