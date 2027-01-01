import { describe, expect, test } from '@rstest/core';
import { fitOf, inside } from '../../src/games/rally/maps/ajvatovci/farms';
import {
  nearPolygon,
  offLine,
} from '../../src/games/rally/maps/petralica/ginovci/layout';
import { hamletsLandmark } from '../../src/games/rally/maps/petralica/hamlets';
import {
  DRIVE,
  FENCES,
  GAZEBO,
  HOMES,
  PORCH,
  TRACKS,
  TREES,
  VILLA,
} from '../../src/games/rally/maps/petralica/hamlets/layout';
import { petralicaMap } from '../../src/games/rally/maps/petralica/map';
import { LOT } from '../../src/games/rally/maps/petralica/properties/layout';
import { villageHouses } from '../../src/games/rally/maps/petralica/village';
import { newRoadQuery } from '../../src/games/rally/world/road';
import { World } from '../../src/games/rally/world/world';

describe('petralica: the hamlets round the first split', () => {
  const world = new World(petralicaMap);
  const ground = world.analytic;
  const road = world.gen.road;
  const rq = newRoadQuery();

  test('nothing solid stands on the road or its edge', () => {
    for (const c of [
      ...hamletsLandmark.colliders(ground),
      ...hamletsLandmark.instances(ground),
    ]) {
      road.query(c.x, c.z, rq);
      expect(rq.distance).toBeGreaterThan(rq.halfWidth + 1.4);
    }
  });

  test('each house stands clear of the others and of the village’s', () => {
    const others = villageHouses.map((b) => ({ b }));
    for (const h of HOMES)
      for (const o of [...HOMES, ...others]) {
        if (o.b === h.b || Math.hypot(o.b.x - h.b.x, o.b.z - h.b.z) > 30)
          continue;
        const [c, s] = [Math.cos(h.b.angle), Math.sin(h.b.angle)];
        for (const u of [-0.5, 0, 0.5])
          for (const v of [-0.5, 0, 0.5]) {
            const [x, z] = [u * h.b.w, v * h.b.d];
            expect(
              inside(o.b, h.b.x + x * c - z * s, h.b.z + x * s + z * c, 0.3),
            ).toBe(false);
          }
      }
  });

  test('no fence, track or tree runs through a house', () => {
    for (const line of [
      ...FENCES.map((f) => f.line),
      ...TRACKS,
      [...LOT, LOT[0]],
    ])
      for (let i = 1; i < line.length; i++)
        for (let k = 0; k <= 10; k++) {
          const x = line[i - 1][0] + ((line[i][0] - line[i - 1][0]) * k) / 10;
          const z = line[i - 1][1] + ((line[i][1] - line[i - 1][1]) * k) / 10;
          for (const { b } of HOMES) expect(inside(b, x, z, 0.2)).toBe(false);
        }
    for (const [x, z] of TREES) {
      for (const { b } of HOMES) expect(inside(b, x, z, 1)).toBe(false);
      for (const { line } of FENCES)
        expect(offLine(line, x, z)).toBeGreaterThan(0.35);
    }
  });

  test('the long stone house and the gazebo stand inside the yard’s fence', () => {
    const house = HOMES.find(({ m }) => m.kind === 'porchHouse')!.b;
    const [c, n] = [Math.cos(house.angle), Math.sin(house.angle)];
    for (const u of [-0.5, 0.5])
      for (const v of [-0.5, 0.5]) {
        const [x, z] = [u * house.w, v * house.d];
        expect(
          nearPolygon(LOT, house.x + x * c - z * n, house.z + x * n + z * c, 0),
        ).toBe(true);
      }
    expect(nearPolygon(LOT, GAZEBO.x, GAZEBO.z, 0)).toBe(true);
    expect(offLine([...LOT, LOT[0]], GAZEBO.x, GAZEBO.z)).toBeGreaterThan(
      GAZEBO.r + 0.5,
    );
  });

  test('the long stone house is open under its north end but for the east wall and the post', () => {
    const { b } = HOMES.find(({ m }) => m.kind === 'porchHouse')!;
    const [c, n] = [Math.cos(b.angle), Math.sin(b.angle)];
    const hit = (u: number, v: number): boolean => {
      const [x, z] = [b.x + u * c - v * n, b.z + u * n + v * c];
      return hamletsLandmark.colliders(ground).some((o) => {
        if (o.kind !== 'box') return false;
        const [cr, sr] = [Math.cos(o.rot!), Math.sin(o.rot!)];
        const [dx, dz] = [x - o.x, z - o.z];
        return (
          Math.abs(dx * cr - dz * sr) < o.hx! &&
          Math.abs(dx * sr + dz * cr) < o.hz!
        );
      });
    };
    const [W, D] = [b.w / 2, b.d / 2];
    expect(hit(-W + PORCH / 2, 0)).toBe(false);
    expect(hit(-W + PORCH / 2, D - 0.2)).toBe(false);
    expect(hit(-W + 0.2, 0)).toBe(false);
    expect(hit(-W + 0.2, D - 0.2)).toBe(true);
    expect(hit(-W + PORCH / 2, -D + 0.2)).toBe(true);
    expect(hit(0, 0)).toBe(true);
  });

  test('the villa’s floor is level with its drive', () => {
    const { base } = fitOf(VILLA.b, ground);
    const doors = DRIVE.slice(3, 5);
    for (const [x, z] of doors)
      expect(Math.abs(ground.height(x, z) - base)).toBeLessThan(0.25);
  });
});
