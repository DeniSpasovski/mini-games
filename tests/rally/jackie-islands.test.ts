import { expect, test } from '@rstest/core';
import {
  EAST_TRIANGLE_AT,
  jackieMap,
  PLANTED_TRIANGLE_AT,
} from '../../src/games/rally/maps/jackie/map';
import {
  islandCentroid,
  replaceIsland,
} from '../../src/games/rally/maps/shared/islands';

/**
 * The Jackie's survey plazas swap two islands for their own shapes, named by where the island lies (its centroid), so a
 * survey re-run that shifts or reorders the outline still finds them: both swaps must take.
 */
test('The Jackie: both survey island swaps take', () => {
  const plazas = jackieMap.network!.plazas!;
  const near = (at: [number, number], kind: string) =>
    plazas.flatMap((p) =>
      (p.islands ?? []).filter((il) => {
        const [x, z] = islandCentroid(il.pts);
        return il.kind === kind && Math.hypot(x - at[0], z - at[1]) < 8;
      }),
    );
  // Kew Gardens: the sidewalk strip widened out to the trench wall (the triangle reaches 2 739 / -1 838)
  const kew = near(EAST_TRIANGLE_AT, 'sidewalk');
  expect(kew.length).toBe(1);
  expect(kew[0].pts).toContain(-1838.2);
  // Queens Blvd east: the kerbed triangle is planted, its kerb pulled in off the bus lane
  const qb = near(PLANTED_TRIANGLE_AT, 'planted');
  expect(qb.length).toBe(1);
  expect(qb[0].pts.slice(0, 2)).toEqual([2727.88, -1776.38]);
});

test('replaceIsland throws when no island of that kind lies near the point', () => {
  const islands = [{ kind: 'island', pts: [0, 0, 10, 0, 10, 10, 0, 10] }];
  expect(
    replaceIsland(islands, 'island', [5, 6], () => ({ kind: 'x', pts: [] }))[0]
      .kind,
  ).toBe('x');
  expect(() => replaceIsland(islands, 'island', [9, 9], (il) => il)).toThrow();
  expect(() =>
    replaceIsland(islands, 'sidewalk', [5, 5], (il) => il),
  ).toThrow();
});
