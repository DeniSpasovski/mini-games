import { describe, expect, rs, test } from '@rstest/core';
import { Texture, Vector3 } from 'three';
import { loadSimready } from '../../src/games/rally/assets/builders/simready';
import {
  loadVehicles,
  VEHICLE_ASSETS,
} from '../../src/games/rally/assets/builders/vehicle-data';
import { getAsset } from '../../src/games/rally/assets/library';
import { SideProfile } from '../../src/games/rally/game/setup-clearance';
import { getAssetMeta } from '../../src/games/rally/assets/catalog';
import { CARS, getCar } from '../../src/games/rally/cars';
import {
  carSize,
  footprint,
  heel,
  parkLayout,
  setupShot,
  shotPosition,
  shownIn,
  givesWay,
  inTheWay,
  teamForPaint,
  type ParkItem,
  type SetupShot,
} from '../../src/games/rally/game/setup-park-layout';
import { setupTabs } from '../../src/games/rally/game/setup-screen';
import { stageProfile } from '../../src/games/rally/game/stage-profile';

// Materials draw their textures on a canvas (no DOM here).
rs.mock('../../src/games/rally/engine/textures', () => ({
  getTexture: () => new Texture(),
}));

const car = carSize(getCar('skoda_rally').physics);
const PEOPLE = new Set([
  'mechanic',
  'crew',
  'driver',
  'visitor',
  'photographer',
]);

describe('setup screen service park', () => {
  const items = parkLayout(car, 0);

  test('places known assets, none of them inside the car', () => {
    for (const it of items) {
      expect(getAssetMeta(it.asset), it.asset).toBeDefined();
      const inside =
        // (the mechanic doing the gearbox lies under it)
        !it.gearOnly &&
        Math.abs(it.x) < car.halfWidth + 0.15 &&
        Math.abs(it.z) < car.halfLength + 0.15;
      expect(inside, `${it.asset} at ${it.x}, ${it.z}`).toBe(false);
    }
  });

  test('stands the mechanics at the car', () => {
    const mechanics = items.filter((i) => i.asset === 'mechanic');
    expect(mechanics.length).toBeGreaterThanOrEqual(4);
    for (const m of mechanics) {
      const dx = Math.max(0, Math.abs(m.x) - car.halfWidth);
      const dz = Math.max(0, Math.abs(m.z) - car.halfLength);
      expect(Math.hypot(dx, dz)).toBeLessThan(0.6);
    }
  });

  test('stacks the spare wheels clear of everyone, for every car', () => {
    for (const def of CARS) {
      const layout = parkLayout(carSize(def.physics), 0);
      for (const s of layout.filter((i) => i.spares))
        for (const p of layout.filter((i) => PEOPLE.has(i.asset)))
          expect(
            Math.hypot(s.x - p.x, s.z - p.z),
            `${def.id}: ${s.spares} by ${p.asset} ${p.variant}`,
          ).toBeGreaterThan(0.7);
    }
  });

  /** Distance of `it` from the sight line of a shot (on the ground), between the camera and the car. */
  const offSight = (it: ParkItem, shot: SetupShot): number => {
    const pose = setupShot(shot, car);
    const [cx, , cz] = shotPosition(pose);
    const [lx, , lz] = pose.look;
    const dx = lx - cx;
    const dz = lz - cz;
    const t = ((it.x - cx) * dx + (it.z - cz) * dz) / (dx * dx + dz * dz);
    // (behind the camera, or past the near side of the car: not in the way)
    if (t < 0 || t > 1 - car.halfWidth / pose.dist) return Infinity;
    return Math.hypot(cx + dx * t - it.x, cz + dz * t - it.z);
  };

  test('keeps the sight line to the car clear in the close shots', () => {
    for (const shot of ['tyres', 'susp', 'gear'] as const) {
      const inWay = items.filter(
        (i) =>
          PEOPLE.has(i.asset) && shownIn(i, shot) && offSight(i, shot) < 0.45,
      );
      expect(inWay, shot).toEqual([]);
    }
  });

  test('leaves out only a truck in the way and what is at the lens', () => {
    const foot = { x: 4, z: 0, hx: 1, hz: 2, rotY: 0 };
    const put = (asset: string): ParkItem => ({
      asset,
      variant: 0,
      x: 4,
      z: 0,
      rotY: 0,
    });
    const truck = put('service_truck');
    // From +X the truck is in the way, from -X it stands behind the car, and from +Z it is to one side.
    expect(inTheWay(truck, foot, 9, 0, car)).toBe(true);
    expect(inTheWay(truck, foot, -9, 0, car)).toBe(false);
    expect(inTheWay(truck, foot, 0, 9, car)).toBe(false);
    // People and tents stay, unless the camera stands on them.
    expect(inTheWay(put('crew'), foot, 9, 0, car)).toBe(false);
    expect(inTheWay(put('crew'), foot, 5.5, 0, car)).toBe(true);
    expect(inTheWay(put('mechanic'), foot, 5.5, 0, car)).toBe(false);
  });

  test('keeps all but the team truck in the picture through a whole turn', async () => {
    await loadSimready('park', 'yard');
    await loadVehicles(...items.flatMap((i) => VEHICLE_ASSETS[i.asset] ?? []));
    const placed = items.map((item) => {
      const { geometry } = getAsset(item.asset, item.variant, 1).parts[0];
      geometry.computeBoundingBox();
      return { item, foot: footprint(item, geometry.boundingBox!) };
    });
    const pose = setupShot('park', car);
    const left = new Set<ParkItem>();
    for (let deg = 0; deg < 360; deg++) {
      const yaw = pose.yaw + (deg * Math.PI) / 180;
      const [x, , z] = shotPosition({ ...pose, yaw });
      for (const { item, foot } of placed)
        if (inTheWay(item, foot, x, z, car)) left.add(item);
    }
    expect([...left].map((i) => `${i.asset} ${i.x}`)).toEqual([
      `service_truck ${-(car.halfWidth + 7.4)}`,
    ]);
    // A square or upright window stands further back on the same line: nothing may come between there either.
    for (const back of [1.3, 1.7, 2.1, 3, 3.7]) {
      const [x, , z] = shotPosition({ ...pose, dist: pose.dist * back });
      for (const { item, foot } of placed) {
        const solid = { ...item, asset: 'service_truck' };
        if (Math.hypot(item.x, item.z) > 8)
          expect(inTheWay(solid, foot, x, z, car), item.asset).toBe(false);
      }
    }
  });

  test('keeps the kneeling mechanics out of the park', () => {
    for (const def of CARS) {
      const size = carSize(def.physics);
      const corner = Math.hypot(size.halfLength, size.halfWidth);
      const layout = parkLayout(size, 0);
      // (the car's corners, and the back feet of the mechanics kneeling at it)
      const reach = Math.max(
        corner,
        ...layout
          .filter((i) => !givesWay(i) && !i.gearOnly)
          .map((i) => Math.hypot(...heel(i))),
      );
      const hit = layout.filter(
        (i) => givesWay(i) && Math.hypot(i.x, i.z) < reach + 0.3,
      );
      expect(hit, def.id).toEqual([]);
    }
  });

  test('puts a mechanic under the gearbox end, only for the gearing', () => {
    for (const [id, end] of [
      ['skoda_rally', 1],
      ['porsche_911_930', -1],
    ] as const) {
      const leaning = parkLayout(carSize(getCar(id).physics), 0).filter(
        (i) => i.gearOnly,
      );
      expect(leaning).toHaveLength(1);
      expect(Math.sign(leaning[0].z)).toBe(end);
      expect(shownIn(leaning[0], 'gear')).toBe(true);
      for (const shot of ['park', 'tyres', 'susp'] as const)
        expect(shownIn(leaning[0], shot)).toBe(false);
    }
  });

  test('dresses the crew in the team nearest the car paint', () => {
    expect(teamForPaint('#c4262e')).toBe(1);
    expect(teamForPaint('#1f4fb5')).toBe(0);
  });
});

describe('crew clearance', () => {
  test('stands a figure back by how far it reaches into the car', () => {
    const car = new SideProfile(0.2);
    // A flat side of the car at x = 1, from 0.4 to 0.6 m up.
    const v = (y: number, z: number) => new Vector3(1, y, z);
    car.add(v(0.4, -1), v(0.6, -1), v(0.4, 1));
    car.add(v(0.6, -1), v(0.6, 1), v(0.4, 1));
    const reach = (x: number, y: number) =>
      car.standOff([new Vector3(x, y, 0)], 1);
    expect(reach(0.7, 0.5)).toBeCloseTo(0.3);
    // (up on the stands too; nothing under the car or on its other side)
    expect(reach(0.7, 0.72)).toBeCloseTo(0.3);
    expect(reach(0.7, 0.2)).toBe(0);
    expect(car.standOff([new Vector3(-0.7, 0.5, 0)], -1)).toBe(0);
    expect(reach(1.2, 0.5)).toBe(0);
  });
});

describe('stage profile', () => {
  // 100 m up 10 m, then 100 m down 4 m.
  const route = [0, 100, 0, 100, 110, 0, 200, 106, 0];

  test('adds up the rises and marks the splits', () => {
    const p = stageProfile(route, 1, 300, 50);
    expect(p.climb).toBeCloseTo(10);
    expect(p.splits).toEqual([150]);
    expect(p.line.split(' ')).toHaveLength(3);
  });

  test('does not blow a flat road up into hills', () => {
    const p = stageProfile([0, 5, 0, 100, 5.5, 0, 200, 5, 0], 0, 300, 50);
    const ys = p.line.split(' ').map((s) => Number(s.split(',')[1]));
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(1);
  });
});

describe('setup tabs', () => {
  const picks = {
    tyre: 'gravel',
    setup: 'soft',
    gearing: 'medium',
  } as const;
  const tabs = (carId: string) =>
    setupTabs({
      car: getCar(carId),
      picks,
      recommended: picks,
      tyreChoices: ['gravel_hard', 'gravel'],
      surfaces: ['gravel'],
      wet: 0,
    });

  test('lists every option, the pick and the recommendation marked', () => {
    const [tyres, suspension, gearing] = tabs('skoda_rally');
    expect(tyres.options.map((o) => o.patch.tyre)).toEqual([
      'gravel_hard',
      'gravel',
    ]);
    expect(tyres.options.map((o) => o.on)).toEqual([false, true]);
    expect(tyres.options.map((o) => o.recommended)).toEqual([false, true]);
    expect(suspension.options).toHaveLength(3);
    expect(gearing.options).toHaveLength(3);
  });

  test('shows a fixed gearbox as one standard option', () => {
    const [, , gearing] = tabs('zastava_101');
    expect(gearing.options).toHaveLength(1);
    expect(gearing.options[0].patch).toEqual({});
    expect(gearing.current).toBe('Standard');
  });
});
