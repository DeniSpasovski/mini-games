import { describe, expect, test } from '@rstest/core';
import { Vector3 } from 'three';
import { ALL_CARS } from '../../src/games/rally/cars';
import { engineWave } from '../../src/games/rally/game/engine-sound';
import {
  electricSound,
  motorLoad,
  motorTones,
} from '../../src/games/rally/game/motor-sound';
import {
  Drivetrain,
  regenTorque,
} from '../../src/games/rally/physics/drivetrain';
import { topSpeed } from '../../src/games/rally/physics/gearing';
import { SURFACES } from '../../src/games/rally/physics/surfaces';
import type {
  CarPhysicsDef,
  GroundProvider,
} from '../../src/games/rally/physics/types';
import { PHYSICS_HZ, Vehicle } from '../../src/games/rally/physics/vehicle';

/** An electric drive (`engine.electric`) in a car we have: 1,400 kW on all four wheels, one gear. */
const base = ALL_CARS.find((c) => c.id === 'ford_gt3')!.physics;
const EV: CarPhysicsDef = {
  ...base,
  mass: 2300,
  gearings: undefined,
  engine: {
    torqueCurve: [
      [0, 2360],
      [5700, 2360],
      [7000, 1921],
      [9000, 1494],
      [12000, 1120],
      [15000, 896],
      [16000, 0],
    ],
    idleRpm: 0,
    redlineRpm: 16000,
    inertia: 0.05,
    engineBrake: 0,
    launchRpm: 0,
    electric: { regen: 700, regenPower: 300 },
  },
  gearbox: {
    ratios: [1],
    reverse: 1,
    finalDrive: 5,
    shiftTime: 0,
    efficiency: 0.95,
    upshiftRpm: Infinity,
    downshiftRpm: 0,
  },
  drivetrain: {
    frontSplit: 0.35,
    centerLock: 0,
    frontDiffLock: 0,
    rearDiffLock: 0,
  },
};

const flat = (surface = SURFACES.tarmac): GroundProvider => ({
  sampleGround(_x, _z, out) {
    out.height = 0;
    out.normal.set(0, 1, 0);
    out.surface = surface;
    return out;
  },
});

const DT = 1 / PHYSICS_HZ;

function car(def = EV, surface = SURFACES.tarmac): Vehicle {
  const v = new Vehicle(def, flat(surface));
  v.reset(new Vector3(0, 0, 0), 0);
  drive(v, 2);
  return v;
}

/** Steps until `done` (or the time is up); returns the seconds taken. */
function drive(v: Vehicle, seconds: number, done?: () => boolean): number {
  for (let i = 0; i < seconds * PHYSICS_HZ; i++) {
    v.step(DT);
    if (done?.()) return i * DT;
  }
  return seconds;
}

const forward = (v: Vehicle) => v.velocity.dot(v.forward) * 3.6;

describe('electric drive', () => {
  test('pulls hard from standstill in its one gear', () => {
    const v = car();
    v.controls.throttle = 1;
    const t = drive(v, 10, () => forward(v) >= 100);
    expect(t).toBeGreaterThan(1.5);
    expect(t).toBeLessThan(4);
    expect(v.drivetrain.gear).toBe(1);
    expect(v.drivetrain.clutchSlipping).toBe(false);
  });

  test('stands still with the motor at rest', () => {
    const v = car();
    expect(v.drivetrain.rpm).toBeLessThan(5);
    expect(Math.abs(forward(v))).toBeLessThan(0.1);
  });

  test('lifting off slows it far more than coasting, and never into reverse', () => {
    const speedAfterLift = (def: CarPhysicsDef, seconds: number) => {
      const v = car(def);
      v.controls.throttle = 1;
      drive(v, 10, () => forward(v) >= 100);
      v.controls.throttle = 0;
      let low = Infinity;
      drive(v, seconds, () => {
        low = Math.min(low, forward(v));
        return false;
      });
      return { end: forward(v), low };
    };
    const noRegen = {
      ...EV,
      engine: { ...EV.engine, electric: { regen: 0, regenPower: 0 } },
    };
    expect(speedAfterLift(EV, 3).end).toBeLessThan(
      speedAfterLift(noRegen, 3).end - 25,
    );
    const stop = speedAfterLift(EV, 25);
    expect(stop.low).toBeGreaterThan(-0.5);
    expect(stop.end).toBeLessThan(10);
  });

  test('lifting off on gravel does not lock the wheels', () => {
    const strong = {
      ...EV,
      engine: { ...EV.engine, electric: { regen: 1500, regenPower: 900 } },
    };
    const v = car(strong, SURFACES.gravel);
    v.controls.throttle = 1;
    drive(v, 15, () => forward(v) >= 140);
    v.controls.throttle = 0;
    drive(v, 1);
    let slowest = 1;
    drive(v, 2, () => {
      for (const w of v.wheels)
        slowest = Math.min(slowest, (w.omega * w.radius) / v.speed);
      return false;
    });
    expect(slowest).toBeGreaterThan(0.75);
  });

  test('drives backwards on the brake pedal', () => {
    const v = car();
    v.controls.brake = 1;
    drive(v, 2);
    expect(v.drivetrain.gear).toBe(-1);
    expect(forward(v)).toBeLessThan(-5);
  });

  test('recovery always works against the wheels, and is capped by power', () => {
    for (const gear of [1, -1])
      for (const omega of [40, -40]) {
        const d = new Drivetrain(EV);
        d.setGear(gear);
        d.update(DT, 0, omega);
        expect(d.wheelTorque * omega).toBeLessThan(0);
      }
    const e = EV.engine.electric!;
    expect(Math.abs(regenTorque(e, 0))).toBe(0);
    expect(regenTorque(e, 2000)).toBe(e.regen);
    expect(regenTorque(e, 15000)).toBeLessThan(e.regen / 2);
  });

  test('the Nevera matches the measured runs of the real car', () => {
    const v = car(ALL_CARS.find((c) => c.id === 'rimac_nevera')!.physics);
    v.setTyre('tarmac');
    v.controls.throttle = 1;
    const to200 = drive(v, 10, () => forward(v) >= 200);
    const to300 = to200 + drive(v, 15, () => forward(v) >= 300);
    const to400 = to300 + drive(v, 25, () => forward(v) >= 400);
    // Real: 4.42 / 9.22 / 21.31 s with a foot of roll-out.
    expect(to200).toBeGreaterThan(4.2);
    expect(to200).toBeLessThan(5);
    expect(to300).toBeGreaterThan(8.8);
    expect(to300).toBeLessThan(10);
    expect(to400).toBeGreaterThan(20);
    expect(to400).toBeLessThan(23);
  });

  test('recovery follows its own front share', () => {
    const frontShare = (regenFront?: number) => {
      const electric = { regen: 400, regenPower: 300, regenFront };
      const v = car({ ...EV, engine: { ...EV.engine, electric } });
      v.controls.throttle = 1;
      drive(v, 10, () => forward(v) >= 150);
      v.controls.throttle = 0;
      drive(v, 0.5);
      const [fl, fr, rl, rr] = v.wheels.map((w) => w.driveTorque);
      return (fl + fr) / (fl + fr + rl + rr);
    };
    expect(frontShare(0.8)).toBeCloseTo(0.8, 1);
    expect(frontShare()).toBeCloseTo(EV.drivetrain.frontSplit, 1);
  });

  test('top speed stays inside the motor speed limit', () => {
    const v = topSpeed(EV) * 3.6;
    expect(v).toBeGreaterThan(300);
    expect(v).toBeLessThan(420);
  });
});

describe('electric drive sound', () => {
  const snd = electricSound(
    { polePairs: 4, gears: [10, 22], level: 1 },
    'stripped',
  );
  const sum = (rpm: number, load: number) =>
    motorTones(snd.motor!, rpm, load).reduce((a, t) => a + t.gain, 0);
  const level = (rpm: number, throttle: number) =>
    sum(rpm, motorLoad(EV.engine, rpm, throttle));

  test('is silent at rest, loud under load, faint while recovering', () => {
    expect(level(0, 1)).toBe(0);
    expect(level(4000, 1)).toBeGreaterThan(2 * level(4000, 0));
    expect(level(4000, 0)).toBeGreaterThan(sum(4000, 0));
  });

  test('flat out the motors work hard at any speed, forwards and backwards', () => {
    for (let rpm = 500; rpm <= 14000; rpm += 500) {
      expect(motorLoad(EV.engine, rpm, 1)).toBeGreaterThan(0.85);
      expect(motorLoad(EV.engine, rpm, 1)).toBeLessThanOrEqual(1);
      expect(motorLoad(EV.engine, -rpm, 1)).toBe(motorLoad(EV.engine, rpm, 1));
      expect(motorLoad(EV.engine, rpm, 0)).toBeLessThan(0.35);
    }
  });

  test('the pitch follows the motor, the same in reverse', () => {
    const at = (rpm: number) => motorTones(snd.motor!, rpm, 1).map((t) => t.hz);
    at(4000).forEach((hz, i) => expect(hz).toBeCloseTo(2 * at(2000)[i]));
    expect(at(-2000)).toEqual(at(2000));
  });

  test('no tone is negative or out of hearing at top speed', () => {
    for (let rpm = 0; rpm <= 20000; rpm += 250)
      for (const t of motorTones(snd.motor!, rpm, 1)) {
        expect(t.gain).toBeGreaterThanOrEqual(0);
        if (t.hz > 12000) expect(t.gain).toBe(0);
      }
  });

  test('the unused combustion fields still build a valid wave', () => {
    const w = engineWave(snd);
    expect([...w.real, ...w.imag].every(Number.isFinite)).toBe(true);
  });
});
