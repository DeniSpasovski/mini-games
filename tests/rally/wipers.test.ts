import { expect, test } from '@rstest/core';
import { Box3, Mesh, Object3D, PlaneGeometry } from 'three';
import {
  cutWipers,
  turnWipers,
  WiperMotor,
} from '../../src/games/rally/cars/shared/wipers';

/** The wipers' motor (cars/shared/wipers.ts): a wipe now and then on dust, steadily in rain, parks when switched off. */
function run(m: WiperMotor, mode: 0 | 1 | 2 | 3, seconds: number): number[] {
  const out: number[] = [];
  // How far up the glass (the crank's turn of the phase the motor gives, as `turnWipers` turns a blade).
  for (let t = 0; t < seconds; t += 0.02)
    out.push(0.5 - 0.5 * Math.cos(2 * Math.PI * m.update(0.02, mode)));
  return out;
}

/** Wipes started in `f` (rising out of the park). */
const wipes = (f: number[]): number =>
  f.filter((v, i) => v > 0 && (i === 0 || f[i - 1] === 0)).length;

test('on dust: one wipe at once, then one every few seconds', () => {
  const f = run(new WiperMotor(), 1, 10);
  expect(f[0]).toBeGreaterThan(0);
  expect(Math.max(...f)).toBeGreaterThan(0.99);
  expect(wipes(f)).toBe(3);
});

test('in rain it wipes without a pause, quicker in a downpour', () => {
  const steady = run(new WiperMotor(), 2, 10);
  const fast = run(new WiperMotor(), 3, 10);
  // The blades only pass through the park, never rest there.
  expect(steady.some((v, i) => v === 0 && steady[i + 1] === 0)).toBe(false);
  expect(fast.filter((v) => v > 0.99).length).toBeGreaterThan(
    steady.filter((v) => v > 0.99).length,
  );
});

test('switched off mid-wipe, it finishes the wipe and parks', () => {
  const m = new WiperMotor();
  run(m, 2, 0.3);
  const f = run(m, 0, 2);
  expect(f[0]).toBeGreaterThan(0);
  expect(f[f.length - 1]).toBe(0);
  expect(wipes([0, ...f])).toBe(1);
});

test('a built wiper lies on the glass and turns up it', () => {
  // A flat windscreen raked back from the bonnet (z +0.8 at its foot, y 0.9).
  const car = new Object3D();
  const glass = new Mesh(new PlaneGeometry(1.4, 0.8));
  glass.userData.partName = 'glass';
  glass.rotation.x = -Math.PI / 2 + 1.0;
  glass.position.set(0, 0.9 + 0.4 * Math.sin(1.0), 0.8 - 0.4 * Math.cos(1.0));
  car.add(glass);
  const n = [0, Math.sin(1.0), Math.cos(1.0)] as [number, number, number];
  const wipers = cutWipers(car, {
    parts: [],
    build: true,
    arms: [
      {
        pivot: [-0.1, 0.9, 0.8],
        axis: n,
        blade: [
          [0, 0.77],
          [0.45, 0.77],
        ],
        sweep: 100,
      },
    ],
  });
  expect(wipers).toHaveLength(1);
  expect(wipers[0].built.length).toBe(1);
  const box = () => new Box3().setFromObject(wipers[0].pivot);
  const parked = box();
  // Parked across the glass's foot; nothing far below it.
  expect(parked.max.x).toBeGreaterThan(0.4);
  expect(parked.min.y).toBeGreaterThan(0.85);
  turnWipers(wipers, 0.5);
  car.updateMatrixWorld(true);
  const up = box();
  expect(up.max.y).toBeGreaterThan(parked.max.y + 0.2);
});

test('each stroke is reported once, for its sound', () => {
  const m = new WiperMotor();
  let strokes = 0;
  for (let t = 0; t < 5.4; t += 1 / 60) {
    m.update(1 / 60, 2);
    if (m.stroke) strokes++;
  }
  expect(strokes).toBe(5);
  m.update(1 / 60, 0);
  expect(m.stroke).toBeUndefined();
});
