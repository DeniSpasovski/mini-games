import { describe, expect, test } from '@rstest/core';
import { Vector3 } from 'three';
import { ALL_CARS } from '../../src/games/rally/cars';
import { StageTimer } from '../../src/games/rally/game/stage';
import { testMap } from '../../src/games/rally/maps/test/map';
import { SURFACES } from '../../src/games/rally/physics/surfaces';
import type { GroundProvider } from '../../src/games/rally/physics/types';
import type { TyreId } from '../../src/games/rally/physics/tyres';
import { PHYSICS_HZ, Vehicle } from '../../src/games/rally/physics/vehicle';
import { RUT, rutAcross } from '../../src/games/rally/world/ruts';
import { World } from '../../src/games/rally/world/world';

const HALF = 3.5;
/** A straight gravel road along +z, with the deep tracks or flat. */
const road = (tracks: boolean): GroundProvider => ({
  sampleGround(_x, _z, out) {
    out.height = 0;
    out.normal.set(0, 1, 0);
    out.surface = SURFACES.gravel;
    return out;
  },
  ...(tracks && {
    rut(x, z, wet, out) {
      const r = rutAcross(z + 500, x, HALF - Math.abs(x), 0, wet);
      out.h = r.h;
      out.gx = r.slope;
      out.gz = 0;
      out.hold = RUT.hold[0] + (RUT.hold[1] - RUT.hold[0]) * wet;
      return out;
    },
  }),
});

/** Metres to the side after `s` seconds at `kmh` with the wheel held at `steer`. */
function aside(o: {
  tracks: boolean;
  wet?: number;
  steer?: number;
  kmh?: number;
  s?: number;
  tyre?: TyreId;
}): number {
  const v = new Vehicle(
    ALL_CARS.find((c) => c.id === 'skoda_rally')!.physics,
    road(o.tracks),
  );
  v.setWet(o.wet ?? 0);
  v.setTyre(o.tyre ?? 'gravel');
  v.reset(new Vector3(0, 0, 0), 0);
  for (let i = 0; i < PHYSICS_HZ; i++) v.step(1 / PHYSICS_HZ);
  const speed = (o.kmh ?? 60) / 3.6;
  v.velocity.set(0, 0, speed);
  for (const w of v.wheels) w.omega = speed / w.radius;
  for (let i = 0; i < (o.s ?? 1.2) * PHYSICS_HZ; i++) {
    v.controls.steer = o.steer ?? 0;
    v.controls.throttle = v.speed < speed ? 0.5 : 0;
    v.step(1 / PHYSICS_HZ);
  }
  return Math.abs(v.position.x);
}

describe('deep wheel tracks (?earth=march)', () => {
  test('a run on them never becomes the best time', () => {
    const kept = new Map<string, string>();
    const before = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => kept.get(k) ?? null,
        setItem: (k: string, v: string) => kept.set(k, v),
      },
    });
    try {
      const world = new World(testMap);
      const finish = (ranked: boolean) => {
        const timer = new StageTimer(world, 'test.ruts', ranked);
        timer.countdown = 0;
        timer.update(1 / 60, 0, 0, 0, 1, 0);
        for (let a = world.stage.start - 9; a < world.stage.finish + 5; a++) {
          const s = world.road.at(a);
          timer.update(1 / 20, s.x, s.z, s.tx, s.tz, 20);
        }
        expect(timer.phase).toBe('finished');
        return timer.best;
      };
      expect(finish(false)).toBeNull();
      expect(kept.size).toBe(0);
      expect(finish(true)).not.toBeNull();
      expect(kept.size).toBe(1);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: before,
      });
    }
  });

  test('a slope is the slope of the height', () => {
    for (let v = 0; v < 300; v += 13.7)
      for (let x = -3; x < 3; x += 0.037) {
        const at = (d: number) => rutAcross(v, x + d, 2, 0.4, 0.5).h;
        expect(rutAcross(v, x, 2, 0.4, 0.5).slope).toBeCloseTo(
          (at(1e-4) - at(-1e-4)) / 2e-4,
          2,
        );
      }
  });

  test('hold the car against a little steering, more so on soaked ground', () => {
    expect(aside({ tracks: false, steer: 0.05 })).toBeGreaterThan(0.8);
    expect(aside({ tracks: true, steer: 0.05 })).toBeLessThan(0.2);
    expect(aside({ tracks: false, wet: 1, steer: 0.1 })).toBeGreaterThan(1.5);
    expect(aside({ tracks: true, wet: 1, steer: 0.1 })).toBeLessThan(0.2);
    expect(aside({ tracks: true, steer: 0.1 })).toBeGreaterThan(0.5);
  });

  test('always let go of a car that steers hard, whatever its tyres', () => {
    for (const wet of [0, 1])
      for (const kmh of [30, 60, 100])
        for (const tyre of ['gravel', 'tarmac'] as const)
          expect(
            aside({ tracks: true, wet, kmh, tyre, steer: 0.35, s: 2 }),
            `${tyre} at ${kmh} km/h, wet ${wet}`,
          ).toBeGreaterThan(0.8);
  });

  test('lead a car hands off, steadily, at speed', () => {
    for (const wet of [0, 1])
      for (const kmh of [70, 110, 140])
        expect(aside({ tracks: true, wet, kmh, s: 6 })).toBeLessThan(0.45);
  });
});
