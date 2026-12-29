import { describe, expect, test } from '@rstest/core';
import { inside } from '../../src/games/rally/maps/ajvatovci/farms';
import {
  FENCE_T,
  streetAt,
} from '../../src/games/rally/maps/petralica/ginovci/layout';
import { petralicaMap } from '../../src/games/rally/maps/petralica/map';
import { valleyLandmark } from '../../src/games/rally/maps/petralica/valley';
import {
  beside,
  BRIDGE,
  FENCES,
  KERB,
  RAILING,
  RAILS,
  stageOf,
} from '../../src/games/rally/maps/petralica/valley/layout';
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
      expect(rq.distance).toBeGreaterThan(rq.halfWidth + 1.5);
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
        expect(villageHouses.some((b) => inside(b, p.x, p.z, 0.3))).toBe(false);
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
