import { describe, expect, test } from '@rstest/core';
import { Vector3 } from 'three';
import { getCar } from '../../src/games/rally/cars';
import {
  SURFACES,
  type SurfaceId,
} from '../../src/games/rally/physics/surfaces';
import type {
  GroundProvider,
  GroundSample,
} from '../../src/games/rally/physics/types';
import { PHYSICS_HZ, Vehicle } from '../../src/games/rally/physics/vehicle';
import { Roofs } from '../../src/games/rally/world/roofs';

/** Puddles on a flat wet road (PHYSICS.md "Puddles"): drag by depth and speed, hydroplaning. */
const DT = 1 / PHYSICS_HZ;

interface Road {
  surface?: SurfaceId;
  /** Water (m) under the left / right wheels. */
  left?: number;
  right?: number;
  /** Under a roof 0..1. */
  roofed?: number;
  /** The map has a river somewhere: `waterLevel` says NaN here. */
  river?: boolean;
}

/** A Skoda at `kmh` on a soaked road that is one long puddle. */
function car(kmh: number, road: Road): Vehicle {
  const ground: GroundProvider = {
    sampleGround(_x: number, _z: number, out: GroundSample) {
      out.height = 0;
      out.normal.set(0, 1, 0);
      out.surface = SURFACES[road.surface ?? 'tarmac'];
      return out;
    },
    puddle: (x) => (x > 0 ? (road.left ?? 0) : (road.right ?? 0)),
    roofed: () => road.roofed ?? 0,
    ...(road.river ? { waterLevel: () => NaN } : {}),
  };
  const v = new Vehicle(getCar('skoda_rally').physics, ground);
  v.setTyre('mixed');
  v.setWet(1);
  v.reset(new Vector3(0, 0, 0), 0);
  for (let i = 0; i < PHYSICS_HZ; i++) v.step(DT);
  v.velocity.set(0, 0, kmh / 3.6);
  for (const w of v.wheels) w.omega = kmh / 3.6 / w.radius;
  return v;
}

/** km/h lost to the water over `metres`, against the same road without it (off the pedals). */
function lost(kmh: number, road: Road, metres = 3): number {
  const end = (r: Road) => {
    const v = car(kmh, r);
    const z = v.position.z;
    while (v.position.z < z + metres) v.step(DT);
    return v.speed * 3.6;
  };
  return end({ ...road, left: 0, right: 0 }) - end(road);
}

/** Sideways pull (m/s2, mean over a second) with the wheels turned: how far the car's path bends. */
function cornering(kmh: number, road: Road): number {
  const v = car(kmh, road);
  v.controls = { throttle: 0, brake: 0, steer: 0.4, handbrake: 0 };
  for (let i = 0; i < PHYSICS_HZ; i++) v.step(DT);
  return Math.abs(v.velocity.x);
}

/** Share of the tyres' braking or driving force (N) left in a puddle `d` deep, a quarter second after the pedal. */
function pedal(kmh: number, d: number, throttle: number, brake: number) {
  const force = (depth: number) => {
    const v = car(kmh, both(depth));
    v.controls = { throttle, brake, steer: 0, handbrake: 0 };
    let sum = 0;
    for (let i = 0; i < PHYSICS_HZ / 4; i++) {
      v.step(DT);
      for (const w of v.wheels) sum += Math.abs(w.fx);
    }
    return sum;
  };
  return force(d) / force(0);
}

const both = (d: number): Road => ({ left: d, right: d });

describe('puddle drag', () => {
  test('a shallow puddle is barely felt, a deep one is, more the faster the car', () => {
    const rows = [0.005, 0.015, 0.03].map((d) =>
      [50, 80, 110].map((k) => lost(k, both(d))),
    );
    console.info(
      `[puddle, 3 m long] km/h lost at 50 / 80 / 110: ${rows.map((r) => r.map((x) => x.toFixed(2)).join(' / ')).join(' | ')} (0.5, 1.5, 3 cm deep)`,
    );
    expect(rows[0][1]).toBeLessThan(0.6);
    expect(rows[2][1]).toBeGreaterThan(rows[0][1] * 4);
    expect(rows[2][1]).toBeGreaterThan(rows[2][0]);
    expect(rows[2][1]).toBeLessThan(6);
  });

  test('the rear wheels run in the cleared track: at speed they meet less of the water', () => {
    /** Water force (N) on a car that is all in a 1.5 cm pool, sliding sideways at `side` m/s. */
    const force = (kmh: number, side = 0) => {
      const g = (depth: number) => {
        const v = car(kmh, both(depth));
        v.velocity.x = side;
        const was = v.velocity.z;
        v.step(DT);
        return ((was - v.velocity.z) / DT) * v.def.mass;
      };
      return g(0.015) - g(0);
    };
    const perV2 = (kmh: number, side?: number) =>
      force(kmh, side) / (kmh / 3.6) ** 2;
    // (slow, the water is back before the rear wheels come)
    expect(perV2(80) / perV2(15)).toBeLessThan(0.75);
    expect(perV2(80) / perV2(15)).toBeGreaterThan(0.5);
    // (sliding, they plough water of their own)
    expect(perV2(80, 4)).toBeGreaterThan(perV2(80) * 1.2);
  });

  test('the seeded pools on asphalt: a tug at 105 km/h, not a brake', () => {
    /** Each metre of 1.5 km at 105 km/h: the braking (g), and the deepest water met (m). */
    const drive = (puddle?: GroundProvider['puddle']) => {
      const v = new Vehicle(getCar('skoda_rally').physics, {
        sampleGround(_x, _z, out) {
          out.height = 0;
          out.normal.set(0, 1, 0);
          out.surface = SURFACES.tarmac;
          return out;
        },
        puddle,
      });
      v.setTyre('tarmac_wet');
      v.setWet(1);
      v.reset(new Vector3(0, 0, 0), 0);
      for (let i = 0; i < PHYSICS_HZ; i++) v.step(DT);
      const g: number[] = [];
      let deepest = 0;
      for (let z = 0; z < 1500; z++) {
        v.position.z = z;
        v.velocity.set(0, 0, 105 / 3.6);
        v.angularVelocity.set(0, 0, 0);
        for (const w of v.wheels) w.omega = 105 / 3.6 / w.radius;
        v.step(DT);
        g.push((105 / 3.6 - v.velocity.z) / DT / 9.81);
        for (const w of v.wheels) deepest = Math.max(deepest, w.puddle);
      }
      return { g, deepest };
    };
    const bare = drive(() => 0);
    const wet = drive();
    const most = Math.max(...wet.g.map((x, i) => x - bare.g[i]));
    console.info(
      `[puddle] hardest pull at 105 km/h on soaked asphalt: ${most.toFixed(2)} g, ${(wet.deepest * 100).toFixed(1)} cm`,
    );
    expect(wet.deepest).toBeGreaterThan(0.01);
    expect(wet.deepest).toBeLessThanOrEqual(0.02);
    expect(most).toBeGreaterThan(0.1);
    expect(most).toBeLessThan(0.35);
  });

  test('the same on a map with a river elsewhere (its water level is NaN here)', () => {
    expect(lost(80, { ...both(0.03), river: true })).toBeCloseTo(
      lost(80, both(0.03)),
      6,
    );
  });

  test('water under the left wheels only pulls the car to the left', () => {
    const v = car(80, { left: 0.03 });
    for (let i = 0; i < PHYSICS_HZ / 10; i++) v.step(DT);
    // (+X is the left: the nose swings toward it)
    expect(v.forward.x).toBeGreaterThan(0);
  });
});

describe('hydroplaning', () => {
  test.each(['tarmac', 'tarmac_gravel', 'gravel'] as const)(
    'on %s a deep puddle takes most of the steering at speed, a shallow one little',
    (surface) => {
      const at = (kmh: number, d: number) =>
        cornering(kmh, { surface, ...both(d) }) / cornering(kmh, { surface });
      const [slow, shallow, deep] = [
        at(60, 0.03),
        at(130, 0.005),
        at(130, 0.03),
      ];
      console.info(
        `[hydroplaning ${surface}] steering left: 3 cm at 60 km/h ${slow.toFixed(2)}, at 130 km/h ${deep.toFixed(2)}; 0.5 cm at 130 km/h ${shallow.toFixed(2)}`,
      );
      expect(deep).toBeLessThan(0.55);
      // (gravel: its muddy bottom costs grip at any speed)
      expect(slow).toBeGreaterThan(surface === 'gravel' ? 0.5 : 0.75);
      expect(shallow).toBeGreaterThan(0.85);
    },
  );

  test('braking and power go too', () => {
    const [deep, shallow] = [pedal(130, 0.03, 0, 1), pedal(130, 0.005, 0, 1)];
    console.info(
      `[hydroplaning] braking force left at 130 km/h: 3 cm ${deep.toFixed(2)}, 0.5 cm ${shallow.toFixed(2)}`,
    );
    expect(deep).toBeLessThan(0.45);
    expect(shallow).toBeGreaterThan(0.85);
    const power = pedal(130, 0.03, 1, 0);
    console.info(
      `[hydroplaning] driving force left in 3 cm: ${power.toFixed(2)}`,
    );
    expect(power).toBeLessThan(0.7);
  });
});

describe('a wet day under a roof', () => {
  /** Hardest braking (m/s2, mean over half a second from 80 km/h) under so much roof. */
  const stop = (roofed: number, water = 0) => {
    const v = car(80, { ...both(water), roofed });
    v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: 0 };
    const was = v.speed;
    for (let i = 0; i < PHYSICS_HZ / 2; i++) v.step(DT);
    return (was - v.speed) * 2;
  };
  const dryRoad = () => {
    const v = car(80, {});
    v.setWet(0);
    v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: 0 };
    const was = v.speed;
    for (let i = 0; i < PHYSICS_HZ / 2; i++) v.step(DT);
    return (was - v.speed) * 2;
  };

  test('the road grips as on a dry day there, and half way in half as much more', () => {
    const [wet, half, roof, dry] = [stop(0), stop(0.5), stop(1), dryRoad()];
    expect(wet).toBeLessThan(dry * 0.9);
    expect(roof).toBeCloseTo(dry, 1);
    expect(half).toBeGreaterThan(wet);
    expect(half).toBeLessThan(roof);
  });

  test('a place is under the roof inside its outline and below it', () => {
    const roofs = new Roofs([
      { ax: 0, az: 0, bx: 0, bz: 40, radius: 5, top: 6 },
    ]);
    expect(roofs.at(0, 0, 20)).toBe(1);
    expect(roofs.at(3, 0, 44)).toBe(roofs.at(-3, 0, 44));
    expect(roofs.at(4.5, 0, 20)).toBeCloseTo(0.5, 5);
    expect(roofs.at(5.5, 0, 20)).toBe(0);
    // (on the deck above it)
    expect(roofs.at(0, 7, 20)).toBe(0);
  });
});
