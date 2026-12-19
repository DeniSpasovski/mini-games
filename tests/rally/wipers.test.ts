import { expect, test } from '@rstest/core';
import { WiperMotor } from '../../src/games/rally/cars/shared/wipers';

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
