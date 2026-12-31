import { describe, expect, test } from '@rstest/core';
import { getCar } from '../../src/games/rally/cars';
import { Autopilot } from '../../src/games/rally/game/autopilot';
import { petralicaMap } from '../../src/games/rally/maps/petralica/map';
import {
  applySetup,
  SETUP_FOR_TYRE,
} from '../../src/games/rally/physics/car-setup';
import { PHYSICS_HZ, Vehicle } from '../../src/games/rally/physics/vehicle';
import { World } from '../../src/games/rally/world/world';

/** The brook over the hill track (`maps/petralica/brook-crossing.ts`): felt by every wheel, no trouble for a car at speed. */
describe('petralica: the brook crossing', () => {
  const world = new World(petralicaMap);
  const { stones } = world.landmarks.find((l) => l.stones)!;
  const { tyre } = petralicaMap.stages[0];

  test.each([
    ['skoda_rally', 0],
    ['skoda_rally', 1],
    ['zastava_101', 0],
    ['zastava_101', 1],
    ['bimmer_gt2', 0],
    ['bimmer_gt2', 1],
  ])('%s drives through (wet %d)', (id, wet) => {
    const v = new Vehicle(
      applySetup(getCar(id).physics, SETUP_FOR_TYRE[tyre]),
      world,
    );
    v.setTyre(tyre);
    v.setWet(wet);
    const from = world.roadSpawn(5300);
    v.reset(from.position, from.heading);
    const pilot = new Autopilot(world.stageRoad);
    pilot.reset(5300);
    let air = 0;
    let up = 1;
    let deepest = 0;
    const over = [0, 0, 0, 0];
    const missed = [0, 0, 0, 0];
    for (let i = 0; i < 40 * PHYSICS_HZ && pilot.along < 5480; i++) {
      pilot.drive(v, v.controls);
      v.step(1 / PHYSICS_HZ);
      if (pilot.along < 5415 || pilot.along > 5445) continue;
      air = Math.max(air, v.airTime);
      up = Math.min(up, v.up.y);
      deepest = Math.max(deepest, v.waterDepth);
      v.wheels.forEach((w, k) => {
        const { x, z } = w.contactPoint;
        if (!w.contact || !(stones!(x, z) > 0.002)) return;
        over[k]++;
        if (w.surface.id !== 'gravel_loose') missed[k]++;
      });
    }
    console.info(
      `[brook] ${id} wet ${wet}: air ${air.toFixed(2)} s, up ${up.toFixed(2)}, on stones ${over.join('/')}, water ${(deepest * 100).toFixed(1)} cm, ${(v.speed * 3.6).toFixed(0)} km/h`,
    );
    expect(pilot.along).toBeGreaterThanOrEqual(5480);
    expect(Math.min(...over)).toBeGreaterThan(10);
    expect(missed).toEqual([0, 0, 0, 0]);
    expect(air).toBeLessThan(0.15);
    expect(up).toBeGreaterThan(0.9);
    expect(deepest).toBeGreaterThan(0.01);
    expect(deepest).toBeLessThan(wet ? 0.08 : 0.05);
  });
});
