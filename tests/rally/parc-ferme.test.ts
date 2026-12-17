import { describe, expect, test } from '@rstest/core';
import { Vector3 } from 'three';
import { galichicaMap } from '../../src/games/rally/maps/galichica/map';
import { jackieMap } from '../../src/games/rally/maps/jackie/map';
import { petralicaMap } from '../../src/games/rally/maps/petralica/map';
import {
  lotContains,
  lotLocal,
  lotWorld,
} from '../../src/games/rally/maps/shared/service-lot';
import { SURFACES } from '../../src/games/rally/physics/surfaces';
import type { GroundSample } from '../../src/games/rally/physics/types';
import { testMap } from '../../src/games/rally/maps/test/map';
import { vodnoMap } from '../../src/games/rally/maps/vodno/map';
import { newPathQuery } from '../../src/games/rally/world/real-data';
import { newRoadQuery } from '../../src/games/rally/world/road';
import { SERVICE_PARK_ASSETS } from '../../src/games/rally/world/service-park';
import { World } from '../../src/games/rally/world/world';

/**
 * Parcs fermés: a small row of team cars on a lay-by beside the road behind a stage start (ServicePark.ferme): the Test
 * map (4 cars, left of the run-up), Galichica West (6, Ohrid side) and Galichica East / Prespa to Ohrid (5, Prespa side).
 * Each car has its team's tent behind it and its crew round it. The Jackie parks its cars along the two roads beside the
 * start instead.
 */
const CASES: [string, () => World, number][] = [
  ['test', () => new World(testMap), 4],
  ['galichica_west', () => new World(galichicaMap, 'galichica_west'), 6],
  ['galichica_east', () => new World(galichicaMap, 'galichica_east'), 5],
  ['prespa_ohrid', () => new World(galichicaMap, 'prespa_ohrid'), 5],
];

describe.each(CASES)('parc fermé: %s', (_, make, cars) => {
  const world = make();
  const park = world.servicePark!;
  const def = world.stageDef.servicePark!;

  test(`${cars} team cars, one on each ground sheet`, () => {
    expect(park).toBeDefined();
    expect(park.bays).toBe(cars);
    const teamCars = park.instances.filter((i) => i.asset === 'team_car');
    expect(teamCars.length).toBe(cars);
    expect(
      park.instances.filter((i) => i.asset === 'ground_sheet').length,
    ).toBe(cars);
    // Parked in a row on the lot, no trucks, vans or pickups.
    for (const car of teamCars)
      expect(def.lots.some((l) => lotContains(l, car.x, car.z, 0.5))).toBe(
        true,
      );
    for (const asset of ['service_truck', 'service_van', 'pickup'])
      expect(park.instances.some((i) => i.asset === asset)).toBe(false);
  });

  test("a tent of the car's team behind each car, the crew round it", () => {
    // (variant 12 = the white timekeeper tent of the start control, not a team's)
    const tents = park.instances.filter(
      (i) => i.asset === 'gazebo' && i.variant !== 12,
    );
    expect(tents.length).toBe(cars);
    for (const tent of tents)
      expect(def.lots.some((l) => lotContains(l, tent.x, tent.z, 0.5))).toBe(
        true,
      );
    const team = park.instances.filter((i) =>
      ['driver', 'crew', 'mechanic'].includes(i.asset),
    );
    expect(team.length).toBeGreaterThanOrEqual(cars * 3);
    for (const person of team)
      expect(
        def.lots.some((l) => lotContains(l, person.x, person.z, 0.5)),
      ).toBe(true);
  });

  test('only park assets; a crowd, a photographer and visitors on the public edge', () => {
    for (const i of park.instances)
      expect(SERVICE_PARK_ASSETS).toContain(i.asset);
    expect(park.instances.some((i) => i.asset === 'spectator')).toBe(true);
    expect(park.instances.some((i) => i.asset === 'photographer')).toBe(true);
  });

  test('the lot keeps off the stage road, nothing stands on it', () => {
    const q = newRoadQuery();
    for (const lot of def.lots)
      for (const [u, v] of [
        [0, 0],
        [lot.length, 0],
        [0, lot.width],
        [lot.length, lot.width],
      ]) {
        const c = Math.cos(lot.heading);
        const s = Math.sin(lot.heading);
        const x = lot.x + (u - lot.length / 2) * c - (v - lot.width / 2) * s;
        const z = lot.z + (u - lot.length / 2) * s + (v - lot.width / 2) * c;
        world.stageRoad.query(x, z, q);
        expect(q.distance - q.halfWidth).toBeGreaterThan(2.5);
      }
    for (const i of park.instances) {
      world.stageRoad.query(i.x, i.z, q);
      // (the start control's rescue vehicles may wait on the run-up behind the start, a closed road)
      if (/ambulance|fire_truck/.test(i.asset) && q.along < world.stage.start)
        continue;
      expect(q.distance).toBeGreaterThan(q.halfWidth + 1);
    }
  });

  test('gravel runs level from the tape to the road: no bump, no grass between them', () => {
    const q = newRoadQuery();
    const out: GroundSample = {
      height: 0,
      normal: new Vector3(),
      surface: SURFACES.tarmac,
    };
    for (const lot of def.lots)
      for (const f of [0.25, 0.5, 0.75]) {
        const u = lot.length * f;
        const [x0, z0] = lotWorld(lot, u, 0);
        const h0 = world.analytic.height(x0, z0);
        // From the public edge to 2.7 m short of the road's edge (its own shoulder dips closer in).
        for (let v = 0; v > -12; v -= 0.5) {
          const [x, z] = lotWorld(lot, u, v);
          world.stageRoad.query(x, z, q);
          if (q.distance - q.halfWidth < 2.7) break;
          expect(Math.abs(world.analytic.height(x, z) - h0)).toBeLessThan(0.15);
          world.sampleGround(x, z, out);
          expect(out.surface.id).toBe('gravel');
        }
      }
  });

  test('deterministic', () => {
    expect(make().servicePark!.instances).toEqual(park.instances);
  });

  test('the cars stand at the level of the road beside them', () => {
    const q = newRoadQuery();
    for (const car of park.instances.filter((i) => i.asset === 'team_car')) {
      world.stageRoad.query(car.x, car.z, q);
      expect(Math.abs(car.y - q.height)).toBeLessThan(1);
    }
  });
});

describe('parc fermé: jackie (parallel on the roads beside the start)', () => {
  const world = new World(jackieMap);
  const park = world.servicePark!;
  const def = world.parkDef!;
  const cars = park.instances.filter((i) => i.asset === 'team_car');

  test('the lots are placed in stage terms, one each side of the start, public edge to the stage', () => {
    expect(world.stageDef.servicePark!.lots.length).toBe(0);
    expect(world.stageDef.servicePark!.placed!.length).toBe(2);
    const rq = newRoadQuery();
    const sides = def.lots.map((lot) => {
      const near = lotWorld(lot, lot.length / 2, 0);
      const far = lotWorld(lot, lot.length / 2, lot.width);
      world.stageRoad.query(near[0], near[1], rq);
      const dNear = rq.distance;
      const side = Math.sign(rq.lateral);
      world.stageRoad.query(far[0], far[1], rq);
      expect(rq.distance).toBeGreaterThan(dNear + lot.width - 0.5);
      return side;
    });
    expect(sides[0]).toBe(-sides[1]);
  });

  test('the left lot is on the opposite carriageway, past the lane merging into the stage', () => {
    const net = world.gen.netField!.net;
    const opposite = net.ways.find((w) => w.id === '886750772.0')!;
    const lot = def.lots[1];
    const [x, z] = lotWorld(lot, lot.length / 2, lot.width / 2);
    let d = Infinity;
    for (let i = 0; i < opposite.al.n; i++)
      d = Math.min(d, Math.hypot(opposite.al.x[i] - x, opposite.al.z[i] - z));
    expect(d).toBeLessThan(5);
  });

  test('5 cars on each of the two lots, nose to tail, no sheets', () => {
    expect(def.lots.length).toBe(2);
    expect(cars.length).toBe(10);
    for (const lot of def.lots)
      expect(cars.filter((c) => lotContains(lot, c.x, c.z, 0.5)).length).toBe(
        5,
      );
    expect(park.instances.some((i) => i.asset === 'ground_sheet')).toBe(false);
    expect(
      new Set(cars.map((c) => c.rotY.toFixed(1))).size,
    ).toBeLessThanOrEqual(2);
  });

  test('every car stands on a road of the network beside the start, off the stage road, a crowd by them', () => {
    const rq = newRoadQuery();
    for (const car of cars) {
      expect(world.gen.netField!.occupied(car.x, car.z, 0)).toBe(true);
      world.stageRoad.query(car.x, car.z, rq);
      expect(rq.distance).toBeGreaterThan(rq.halfWidth + 6);
      expect(Math.abs(rq.along - world.stageDef.timing.start)).toBeLessThan(25);
    }
    expect(park.instances.some((i) => i.asset === 'spectator')).toBe(true);
    expect(park.instances.some((i) => i.asset === 'photographer')).toBe(true);
  });

  test('a team tent behind the cars and the crew round them', () => {
    const tents = park.instances.filter((i) => i.asset === 'gazebo_long');
    expect(tents.length).toBe(10);
    for (const tent of tents)
      expect(def.lots.some((l) => lotContains(l, tent.x, tent.z, 0.5))).toBe(
        true,
      );
    const team = park.instances.filter((i) =>
      ['driver', 'crew', 'mechanic'].includes(i.asset),
    );
    expect(team.length).toBeGreaterThanOrEqual(25);
  });

  test('every ramp onto or off the stage road is closed by a row of barriers clear of its edge', () => {
    const rows = world.junctionInstances();
    const mouths = world.netMouths();
    expect(mouths.length).toBeGreaterThanOrEqual(10);
    const rq = newRoadQuery();
    const gate = world.stageDef.servicePark!.gates![0];
    for (const b of rows) {
      world.stageRoad.query(b.x, b.z, rq);
      // (the lane gate ends at the nose of the lane's kerbed island, on the hatch beside it, not at a ramp mouth)
      const atGate = Math.abs(rq.along - gate.along) < 1.5;
      expect(rq.distance - rq.halfWidth).toBeGreaterThanOrEqual(
        atGate ? 0.8 : 3.9,
      );
    }
    for (const { w } of mouths)
      expect(
        rows.some((b) =>
          Array.from(w.al.x).some(
            (x, i) => Math.hypot(x - b.x, w.al.z[i] - b.z) < 4,
          ),
        ),
      ).toBe(true);
  });

  test('police cars and fire engines wait in the closed ramps, behind the rows, clear of the stage', () => {
    const all = world.junctionInstances();
    const police = all.filter((i) => i.asset === 'police_car');
    const fire = all.filter((i) => i.asset === 'fire_truck');
    expect(police.length).toBeGreaterThanOrEqual(6);
    expect(fire.length).toBeGreaterThanOrEqual(2);
    const rq = newRoadQuery();
    for (const v of [...police, ...fire]) {
      world.stageRoad.query(v.x, v.z, rq);
      expect(rq.distance - rq.halfWidth).toBeGreaterThan(4);
      expect(world.gen.netField!.occupied(v.x, v.z, 0)).toBe(true);
    }
  });

  test('the lane beside the start is closed at the Jersey tip, nobody stands past the barrier', () => {
    const gate = world.stageDef.servicePark!.gates![0];
    const rq = newRoadQuery();
    // (`lateral` is left of travel: gate offsets are right-hand)
    const rightOf = (x: number, z: number): number => {
      world.stageRoad.query(x, z, rq);
      return -rq.lateral;
    };
    const row = world.junctionInstances().filter((b) => {
      world.stageRoad.query(b.x, b.z, rq);
      return (
        b.asset === 'road_barrier' && Math.abs(rq.along - gate.along) < 1.5
      );
    });
    expect(row.length).toBeGreaterThanOrEqual(3);
    const sides = row.map((b) => rightOf(b.x, b.z));
    expect(Math.min(...sides)).toBeGreaterThan(gate.from - 0.5);
    expect(Math.max(...sides)).toBeLessThan(gate.to + 0.5);
    // Nobody in the lane further along than the row, from the park or the corner fans.
    const people = [...park.instances, ...world.cornerFans].filter(
      (i) => i.asset === 'spectator' || i.asset === 'photographer',
    );
    expect(people.length).toBeGreaterThan(10);
    for (const i of people) {
      const side = rightOf(i.x, i.z);
      const past = rq.along > gate.along && rq.along < gate.along + 150;
      expect(past && side > gate.from - 1 && side < gate.to + 1).toBe(false);
    }
  });

  test('deterministic', () => {
    expect(new World(jackieMap).servicePark!.instances).toEqual(park.instances);
  });
});

describe('parc fermé: vodno (parallel on the side street behind the start)', () => {
  const world = new World(vodnoMap);
  const park = world.servicePark!;
  const def = world.stageDef.servicePark!;
  const cars = park.instances.filter((i) => i.asset === 'team_car');

  test('6 cars nose to tail on one lot, each with its tent, chest and crew', () => {
    expect(def.lots.length).toBe(1);
    expect(cars.length).toBe(6);
    expect(park.instances.filter((i) => i.asset === 'gazebo_long').length).toBe(
      6,
    );
    expect(park.instances.filter((i) => i.asset === 'tool_chest').length).toBe(
      6,
    );
    expect(
      park.instances.filter((i) => ['crew', 'mechanic'].includes(i.asset))
        .length,
    ).toBeGreaterThanOrEqual(12);
    expect(park.instances.some((i) => i.asset === 'ground_sheet')).toBe(false);
    for (const car of cars)
      expect(lotContains(def.lots[0], car.x, car.z, 0.5)).toBe(true);
  });

  test('every car stands on the side street, off the stage road and well before the start line', () => {
    const pq = newPathQuery();
    const rq = newRoadQuery();
    for (const car of cars) {
      const hit = world.gen.paths!.query(car.x, car.z, pq);
      expect(hit.found && pq.distance < pq.halfWidth).toBe(true);
      world.stageRoad.query(car.x, car.z, rq);
      expect(rq.distance).toBeGreaterThan(rq.halfWidth + 20);
      expect(rq.along).toBeLessThan(world.stageDef.timing.start - 100);
    }
    expect(park.instances.some((i) => i.asset === 'spectator')).toBe(true);
  });

  test('deterministic', () => {
    expect(new World(vodnoMap).servicePark!.instances).toEqual(park.instances);
  });
});

describe('recovery tow trucks', () => {
  const TOW: [string, () => World, number][] = [
    ['test', () => new World(testMap), 1],
    ['galichica_west', () => new World(galichicaMap, 'galichica_west'), 1],
    ['galichica_east', () => new World(galichicaMap, 'galichica_east'), 0],
    ['vodno', () => new World(vodnoMap), 1],
  ];

  test.each(TOW)(
    '%s: %i tow truck(s) past the cars, off the road',
    (_, make, n) => {
      const world = make();
      const park = world.servicePark!;
      const def = world.stageDef.servicePark!;
      const tows = park.instances.filter((i) => i.asset === 'service_tow');
      expect(tows.length).toBe(n);
      const rq = newRoadQuery();
      for (const tow of tows) {
        const lot = def.lots.find(
          (l) => l.tow && lotContains(l, tow.x, tow.z),
        )!;
        expect(lot).toBeDefined();
        // In the stretch at the lot's far end, clear of every car.
        const [u] = lotLocal(lot, tow.x, tow.z);
        expect(u).toBeGreaterThan(lot.length - 9.5);
        for (const car of park.instances.filter((i) => i.asset === 'team_car'))
          expect(Math.hypot(car.x - tow.x, car.z - tow.z)).toBeGreaterThan(5);
        world.stageRoad.query(tow.x, tow.z, rq);
        expect(rq.distance).toBeGreaterThan(rq.halfWidth + 3);
        // A marshal stands beside it.
        expect(
          park.instances.some(
            (i) =>
              i.asset === 'marshal' && Math.hypot(i.x - tow.x, i.z - tow.z) < 4,
          ),
        ).toBe(true);
      }
    },
  );
});

describe('stages without a park', () => {
  test('Petralica has none (yet): only the start control', () => {
    for (const s of petralicaMap.stages) {
      expect(s.servicePark?.lots.length ?? 0).toBe(0);
      expect(s.servicePark?.placed?.length ?? 0).toBe(0);
      expect(s.servicePark?.startControl).toBe(true);
    }
  });

  test('Galichica West and East only get their own side', () => {
    const west = new World(galichicaMap, 'galichica_west').stageDef
      .servicePark!;
    const east = new World(galichicaMap, 'galichica_east').stageDef
      .servicePark!;
    expect(west.lots[0].x).toBeLessThan(0);
    expect(east.lots[0].x).toBeGreaterThan(0);
  });
});
