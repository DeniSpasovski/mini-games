import { expect, test } from '@rstest/core';
import {
  area,
  type ArmGeo,
  closeSlots,
  filletOutline,
  simple,
} from '../../src/games/rally/world/v2/junction';

/**
 * Kerb returns on a cluster's paved outline (`filletOutline`): an inside corner gets a fillet, paving only grows, the
 * outline stays simple; a narrow slot (a gore, < 30 deg) and the outside corners stay as they were.
 */
const arm = (ox: number, oz: number, dx: number, dz: number): ArmGeo => ({
  ox,
  oz,
  dx,
  dz,
  hwL: 4,
  hwR: 4,
  swL: 3,
  swR: 3,
  radius: 4.5,
  maxCut: 30,
  cut: 10,
});

test('an inside corner gets a kerb return; outside corners stay', () => {
  // an L: two streets meeting square, the notch (inside corner) at (8, 8)
  const L = [0, 0, 30, 0, 30, 8, 8, 8, 8, 30, 0, 30];
  const out = filletOutline(L, [arm(4, 4, 1, 0), arm(4, 4, 0, 1)]);
  expect(out.length).toBeGreaterThan(L.length);
  expect(simple(out)).toBe(true);
  expect(Math.abs(area(out))).toBeGreaterThan(Math.abs(area(L)));
  // the notch point itself is gone, the five outside corners are kept
  const has = (x: number, z: number) =>
    out.some((_, k) => k % 2 === 0 && out[k] === x && out[k + 1] === z);
  expect(has(8, 8)).toBe(false);
  for (const [x, z] of [
    [0, 0],
    [30, 0],
    [30, 8],
    [8, 30],
    [0, 30],
  ])
    expect(has(x, z)).toBe(true);
  // the same ring wound the other way: the same fillet
  const R: number[] = [];
  for (let k = L.length - 2; k >= 0; k -= 2) R.push(L[k], L[k + 1]);
  expect(filletOutline(R, [arm(4, 4, 1, 0)]).length).toBe(out.length);
});

test('a narrow slot (a gore between side-by-side arms) stays sharp', () => {
  // a V notch 20 deg wide
  const t = Math.tan((10 * Math.PI) / 180) * 20;
  const V = [0, 0, 40, 0, 40, 20 - t, 20, 20, 40, 20 + t, 40, 40, 0, 40];
  expect(filletOutline(V, [arm(5, 20, 1, 0)])).toEqual(V);
});

test('a narrow slot between two arms running side by side is paved over', () => {
  // a block with a 1 m wide, 6 m deep slot cut in from its right edge (x = 20) at z 9.5..10.5
  const P = [0, 0, 20, 0, 20, 9.5, 14, 9.5, 14, 10.5, 20, 10.5, 20, 20, 0, 20];
  const out = closeSlots(P);
  expect(out.length).toBe(P.length - 4);
  expect(Math.abs(area(out))).toBe(400);
  // a wide bay stays
  const B = [0, 0, 20, 0, 20, 6, 14, 6, 14, 14, 20, 14, 20, 20, 0, 20];
  expect(closeSlots(B)).toEqual(B);
});
