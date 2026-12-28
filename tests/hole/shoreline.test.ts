import { expect, test } from '@rstest/core';
import { COLORS, generateCity } from '../../src/games/hole/map/generate';
import { CANAL_Y } from '../../src/games/hole/map/spawn';
import { coastRadius, type GroundRect } from '../../src/games/hole/map/types';
import { drawnIsland } from '../../src/games/hole/render/shoreline';

/** The first islands plus some where the canal, a bridge or the harbour meets the new sand. */
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 23, 31, 77, 94, 345, 628, 894, 962];

test('City Island as drawn: no road ends over the water, and the canal reaches the sea', () => {
  for (const seed of SEEDS) {
    const map = generateCity({ seed });
    const before = structuredClone({ coast: map.coast, rects: map.rects });
    const island = drawnIsland(map);
    expect({ coast: map.coast, rects: map.rects }).toEqual(before);
    const sand = (x: number, z: number): number =>
      coastRadius(island.coast, Math.atan2(z, x)) - Math.hypot(x, z);

    for (const r of map.rects) {
      if (r.color !== COLORS.road && r.color !== COLORS.sidewalk) continue;
      for (const x of [r.x0, r.x1])
        for (const z of [r.z0, r.z1])
          expect(
            sand(x, z),
            `island ${seed}: road corner ${x}, ${z}`,
          ).toBeGreaterThan(2);
    }

    const canal = island.rects.filter((r) => r.y === CANAL_Y);
    const ends = (pick: (r: GroundRect) => [number, number]): number =>
      Math.min(...canal.map((r) => sand(...pick(r))));
    const mid = (a: number, b: number): number => (a + b) / 2;
    const [x0, x1, z0, z1] = [
      ends((r) => [r.x0, mid(r.z0, r.z1)]),
      ends((r) => [r.x1, mid(r.z0, r.z1)]),
      ends((r) => [mid(r.x0, r.x1), r.z0]),
      ends((r) => [mid(r.x0, r.x1), r.z1]),
    ];
    // both ends of the line it runs along
    expect(
      Math.min(Math.max(x0, x1), Math.max(z0, z1)),
      `island ${seed}: canal end`,
    ).toBeLessThan(1);
  }
}, 60_000);
