import { describe, expect, test } from '@rstest/core';
import { FENCE_LEN } from '../../src/games/rally/assets/builders/yard-fences';
import { inside } from '../../src/games/rally/maps/ajvatovci/farms';
import {
  FENCES as STREET_FENCES,
  FENCE_T,
  HOUSES,
  offLine,
  onwardOf,
  REPLACED,
  streetAt,
  turnsOf,
} from '../../src/games/rally/maps/petralica/ginovci/layout';
import {
  BARN,
  CORNER_SHOP,
  inOutbuilding,
  OUTBUILDINGS,
} from '../../src/games/rally/maps/petralica/ginovci/outbuilding-plans';
import { petralicaMap } from '../../src/games/rally/maps/petralica/map';
import { valleyLandmark } from '../../src/games/rally/maps/petralica/valley';
import {
  beside,
  BRIDGE,
  DRIVE_HOUSES,
  FENCES,
  GATE,
  KERB,
  RAILING,
  RAILS,
  stageOf,
} from '../../src/games/rally/maps/petralica/valley/layout';
import {
  FRUIT_ROWS,
  PLANTS,
} from '../../src/games/rally/maps/petralica/valley/gardens';
import {
  HOUSE_IDS,
  HOUSE_PLANS,
} from '../../src/games/rally/maps/petralica/valley/house-plans';
import { villageHouses } from '../../src/games/rally/maps/petralica/village';
import { DECK_OVERHANG } from '../../src/games/rally/world/portals';
import { newRoadQuery } from '../../src/games/rally/world/road';
import { World } from '../../src/games/rally/world/world';

describe('petralica: from the village to the motorway bridge', () => {
  const world = new World(petralicaMap);
  const road = world.gen.road;
  const rq = newRoadQuery();

  test('its distances are the stage road’s', () => {
    for (let s = 240; s < 1290; s += 7) {
      const [x, z] = beside(s, 4);
      const at = stageOf(x, z)!;
      road.query(x, z, rq);
      expect(Math.abs(at.s - rq.along)).toBeLessThan(1.5);
      expect(Math.abs(at.t - rq.lateral)).toBeLessThan(0.15);
    }
  });

  test('nothing solid stands on the road or its edge', () => {
    for (const c of valleyLandmark.colliders(world.analytic)) {
      road.query(c.x, c.z, rq);
      expect(rq.distance).toBeGreaterThan(rq.halfWidth + 1.4);
    }
    for (const i of valleyLandmark.instances(world.analytic)) {
      road.query(i.x, i.z, rq);
      expect(rq.distance).toBeGreaterThan(rq.halfWidth + 1.4);
    }
  });

  test('the fences leave the side roads open and miss the houses', () => {
    for (const j of world.gen.junctions) {
      if (j.along < 240 || j.along > 900) continue;
      for (const f of FENCES)
        if (f.side === j.side)
          expect(
            j.along + j.width / 2 + 1.5 < f.from ||
              j.along - j.width / 2 - 1.5 > f.to,
          ).toBe(true);
    }
    for (const f of FENCES)
      for (let s = f.from; s <= f.to; s += 1) {
        const p = streetAt(s, f.side * FENCE_T);
        expect(
          [
            ...villageHouses.filter((b) => !HOUSE_IDS.has(b.id)),
            ...HOUSE_PLANS.map((h) => h.b),
          ].some((b) => inside(b, p.x, p.z, 0.3)),
        ).toBe(false);
        expect(
          inOutbuilding(
            [...OUTBUILDINGS, ...BARN, ...CORNER_SHOP],
            p.x,
            p.z,
            0,
          ),
        ).toBe(false);
      }
  });

  test('every fence ends at another, at the gate, or turns back from the street', () => {
    const all = [...STREET_FENCES, ...FENCES];
    for (const f of all)
      for (const [i, s] of [f.from, f.to].entries()) {
        const met = all.some(
          (o) =>
            o !== f &&
            o.side === f.side &&
            Math.abs((i ? o.from : o.to) - s) < 0.2,
        );
        // (or at the wall of a building at the street's edge)
        const wall = [...OUTBUILDINGS, ...BARN, ...CORNER_SHOP].some(
          (o) => o.side === f.side && Math.abs((i ? o.from : o.to) - s) < 0.2,
        );
        const shop = OUTBUILDINGS[0];
        const beside = f.side === shop.side && !i && s === shop.from;
        const gate =
          f.side === 1 && Math.abs(Math.abs(s - GATE.s) - GATE.w / 2) < 0.6;
        expect({
          s,
          side: f.side,
          ends: !met && !wall && !beside && !gate && !f.turn?.[i],
        }).toEqual({
          s,
          side: f.side,
          ends: false,
        });
      }
  });

  test('fences made of panels leave no gap at their end', () => {
    for (const f of [...STREET_FENCES, ...FENCES])
      if (f.kind !== 'mesh')
        expect((f.to - f.from) % FENCE_LEN).toBeLessThan(0.2);
  });

  test('the turned sides keep off the roads and out of the houses', () => {
    const { netField } = world.gen;
    const panels = [...world.scatter.fixedInstances()].filter(
      (i) => i.asset === 'yard_fence',
    );
    const houses = [
      ...villageHouses.filter(
        (b) => !REPLACED.has(b.id) && !HOUSE_IDS.has(b.id),
      ),
      ...[...HOUSES, ...HOUSE_PLANS].map((h) => h.b),
    ];
    let joined = 0;
    for (const { a, b, back } of [...STREET_FENCES, ...FENCES].flatMap(
      turnsOf,
    )) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // (it may end in a house's wall, never run on through it)
      const inHouse = (x: number, z: number) =>
        houses.some((h) => inside(h, x, z, 0));
      let inWall = 0;
      for (let d = 0.5; d < l - 0.5; d += 0.5) {
        const [x, z] = [
          a[0] + ((b[0] - a[0]) * d) / l,
          a[1] + ((b[1] - a[1]) * d) / l,
        ];
        expect(netField!.occupied(x, z, 0.2, false, true)).toBe(false);
        if (inHouse(x, z)) inWall += 0.5;
      }
      if (inWall) expect(inHouse(...back)).toBe(true);
      expect(inWall).toBeLessThan(2.3);
      // (a panel of the lanes' own fences begins where it ends)
      if (
        panels.some(
          (p) =>
            Math.hypot(p.x - back[0], p.z - back[1]) < 1.8 &&
            offLine([a, b], p.x, p.z) > 0.3,
        )
      )
        joined++;
    }
    expect(joined).toBeGreaterThanOrEqual(4);
  });

  test('no side fence stops in the open: it ends at a house’s wall or at the next fence', () => {
    const { netField } = world.gen;
    const panels = [...world.scatter.fixedInstances()].filter(
      (i) => i.asset === 'yard_fence',
    );
    const houses = [
      ...villageHouses.filter(
        (b) => !REPLACED.has(b.id) && !HOUSE_IDS.has(b.id),
      ),
      ...[...HOUSES, ...HOUSE_PLANS, ...DRIVE_HOUSES].map((h) => h.b),
    ];
    const open: string[] = [];
    for (const f of [...STREET_FENCES, ...FENCES]) {
      const onward = onwardOf(f);
      for (const line of onward)
        for (let i = 1; i < line.length; i++) {
          const [a, b] = [line[i - 1], line[i]];
          const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5);
          for (let k = 0; k <= n; k++)
            expect(
              netField!.occupied(
                a[0] + ((b[0] - a[0]) * k) / n,
                a[1] + ((b[1] - a[1]) * k) / n,
                0.2,
                false,
                true,
              ),
            ).toBe(false);
        }
      const ends = turnsOf(f).map(
        ({ back }) =>
          onward
            .find((l) => l[0][0] === back[0] && l[0][1] === back[1])
            ?.at(-1) ?? back,
      );
      for (const [x, z] of ends)
        if (
          !houses.some((h) => inside(h, x, z, 1.1)) &&
          !panels.some((p) => Math.hypot(p.x - x, p.z - z) < 1.9)
        )
          open.push(`${f.side * f.from}: ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
    expect(open).toEqual([]);
  });

  test('what grows in the gardens keeps off the streets', () => {
    const on = [...PLANTS, ...FRUIT_ROWS].filter(([x, z]) =>
      world.gen.netField!.occupied(x, z, 0.5, false, true),
    );
    expect(on).toEqual([]);
  });

  test('the garden beds are planted from end to end, no fence through them', () => {
    const maize = petralicaMap.scatter.find((r) => r.within)!.within!;
    // (the first is the one by the street, laid by hand)
    const beds = petralicaMap.terrain.tilled!.slice(1);
    expect(beds.length).toBe(maize.length - 1);
    expect(beds.length).toBeGreaterThan(30);
    const lines = [...STREET_FENCES, ...FENCES].flatMap((f) => [
      ...turnsOf(f).map(({ a, b }) => [a, b]),
      ...onwardOf(f),
    ]);
    const cs = world.scatter.chunkSize;
    for (const bed of beds) {
      const [ax, az, bx, bz, cx, cz] = bed;
      const [mx, mz] = [(ax + cx) / 2, (az + cz) / 2];
      const [long, deep] = [
        Math.hypot(bx - ax, bz - az),
        Math.hypot(cx - bx, cz - bz),
      ];
      const plants = [-1, 0, 1]
        .flatMap((i) =>
          [-1, 0, 1].flatMap((j) => [
            ...world.scatter.chunk(
              Math.floor(mx / cs) + i,
              Math.floor(mz / cs) + j,
            ).instances,
          ]),
        )
        .filter(
          (p) => p.asset === 'corn' && Math.hypot(p.x - mx, p.z - mz) < 9,
        );
      const rows = Math.floor((deep - 0.8) / 0.9);
      expect(plants.length).toBeGreaterThanOrEqual(
        Math.floor(long / 0.6) * rows * 0.6,
      );
      for (const line of lines)
        for (let i = -4; i <= 4; i++)
          for (const j of [-0.5, 0, 0.5])
            expect(
              offLine(
                line,
                mx + ((bx - ax) * i) / 8 + (cx - bx) * j,
                mz + ((bz - az) * i) / 8 + (cz - bz) * j,
              ),
            ).toBeGreaterThan(0.5);
    }
  });

  test('the bridge’s railings stand on its kerbs, past the guard rail', () => {
    expect(RAILING.off).toBeLessThan(KERB.out);
    expect(KERB.out).toBeGreaterThan(DECK_OVERHANG);
    expect(RAILING.from).toBeLessThan(BRIDGE.from);
    expect(RAILING.to).toBeGreaterThan(BRIDGE.to);
    for (const r of RAILS)
      if (r.from! < BRIDGE.to && r.to! > BRIDGE.from)
        expect(r.offset + 0.18).toBeLessThanOrEqual(DECK_OVERHANG);
  });
});
