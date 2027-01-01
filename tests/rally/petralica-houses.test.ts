import { expect, test } from '@rstest/core';
import { Bucket } from '../../src/games/rally/maps/ajvatovci/start-row/build/kit';
import {
  FENCE_T,
  onwardOf,
  turnsOf,
  type P,
} from '../../src/games/rally/maps/petralica/ginovci/layout';
import {
  PAVED,
  PLANTS,
  onPaved,
} from '../../src/games/rally/maps/petralica/valley/gardens';
import {
  HOUSE_PLANS,
  STREET_HOUSES,
} from '../../src/games/rally/maps/petralica/valley/house-plans';
import {
  buildHouses,
  inHouse,
  SOLIDS,
} from '../../src/games/rally/maps/petralica/valley/houses';
import {
  FENCES,
  stageOf,
} from '../../src/games/rally/maps/petralica/valley/layout';

import { villageRow } from '../../src/games/rally/maps/petralica/village';

const name = (o: (typeof SOLIDS)[number]) => o.b.id - 900000;

/** The corners of a part's plan, `k` of its size. */
const corners = ({ x, z, hx, hz, angle }: (typeof SOLIDS)[number], k = 1) => {
  const [c, s] = [Math.cos(angle) * k, Math.sin(angle) * k];
  return [
    [hx, hz],
    [hx, -hz],
    [-hx, -hz],
    [-hx, hz],
  ].map(([u, v]): P => [x + u * c - v * s, z + u * s + v * c]);
};

test('the houses stand behind the fences of the street', () => {
  const near = SOLIDS.flatMap((o) =>
    corners(o).flatMap((p) => {
      const at = stageOf(...p);
      return at && Math.abs(at.t) < FENCE_T + 0.3
        ? [`${name(o)} at ${at.s.toFixed(0)} m, ${at.t.toFixed(1)} m`]
        : [];
    }),
  );
  expect(near).toEqual([]);
});

test('no house stands in another, but for those joined on the map', () => {
  const bad = new Set<string>();
  const inside = (
    o: { x: number; z: number; hx: number; hz: number; angle: number },
    [x, z]: P,
  ) => {
    const [c, s] = [Math.cos(o.angle), Math.sin(o.angle)];
    const [dx, dz] = [x - o.x, z - o.z];
    return (
      Math.abs(dx * c + dz * s) < o.hx - 0.8 &&
      Math.abs(dz * c - dx * s) < o.hz - 0.8
    );
  };
  const plan = (row: number) => {
    const b =
      row < 20000
        ? villageRow(row)
        : HOUSE_PLANS.find((o) => o.h.row === row)!.b;
    return { ...b, hx: b.w / 2 + 0.8, hz: b.d / 2 + 0.8 };
  };
  const joined = (a: number, b: number) =>
    corners(plan(a) as never).some((p) => inside(plan(b), p));
  for (const a of SOLIDS)
    for (const b of SOLIDS)
      if (
        a.b !== b.b &&
        corners(a, 0.97).some((p) => inside(b, p)) &&
        !joined(name(a), name(b)) &&
        !joined(name(b), name(a))
      )
        bad.add([name(a), name(b)].sort().join(' / '));
  expect([...bad]).toEqual([]);
});

test('no fence of the street crosses their concrete', () => {
  const bad: string[] = [];
  for (const f of FENCES)
    for (const line of [
      ...turnsOf(f).map(({ a, b }) => [a, b]),
      ...onwardOf(f),
    ])
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        // (up to a wall it may step over the path at its foot)
        for (let d = 1; d < l - 2.1; d += 0.5) {
          const x = a[0] + ((b[0] - a[0]) * d) / l;
          const z = a[1] + ((b[1] - a[1]) * d) / l;
          if (onPaved(x, z, 0)) {
            bad.push(
              `${f.side * f.from} at ${d.toFixed(1)} of ${l.toFixed(1)}`,
            );
            break;
          }
        }
      }
  expect(bad).toEqual([]);
});

test('nothing grows in a wall or on the concrete', () => {
  expect(PAVED.length).toBeGreaterThan(STREET_HOUSES.length);
  expect(
    PLANTS.filter(([x, z]) => inHouse(x, z, 0) || onPaved(x, z, 0)),
  ).toEqual([]);
});

test('the houses stay light enough for a phone', () => {
  const bucket = new Bucket();
  const flat = { height: () => 0 } as never;
  for (const _ of buildHouses(bucket, flat, () => 'a')) void _;
  expect(bucket.triangles).toBeLessThan(170_000);
});
