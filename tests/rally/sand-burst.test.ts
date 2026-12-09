import { expect, test } from '@rstest/core';
import { Vector3 } from 'three';
import { getAssetMeta } from '../../src/games/rally/assets/catalog';
import { emitSandBurst } from '../../src/games/rally/game/sand-burst';

/** A sand drum bursts into the car's own dust and gravel pools: puffs and grains, thrown with the car. */
test('a sand drum burst emits puffs and grains that travel with the car', () => {
  const calls: { puff: number[][]; grain: number[][] } = {
    puff: [],
    grain: [],
  };
  const rec =
    (to: number[][]) =>
    (p: Vector3, vx: number, vy: number, vz: number, size: number) =>
      to.push([p.x, p.y, p.z, vx, vy, vz, size]);
  const car = new Vector3(0, 0, 25);
  emitSandBurst(
    { emit: rec(calls.puff) },
    { emit: rec(calls.grain) },
    new Vector3(3, 0.5, 40),
    car,
    1,
  );
  expect(calls.puff.length).toBeGreaterThan(4);
  expect(calls.grain.length).toBeGreaterThan(10);
  // thrown ahead on average, and up
  const mean = (a: number[][], k: number) =>
    a.reduce((s, c) => s + c[k], 0) / a.length;
  expect(mean(calls.puff, 5)).toBeGreaterThan(8);
  expect(mean(calls.grain, 4)).toBeGreaterThan(1);
  // a low budget emits fewer, never none
  const few: number[][] = [];
  emitSandBurst({ emit: rec(few) }, { emit: rec([]) }, new Vector3(), car, 0.1);
  expect(few.length).toBeGreaterThan(0);
  expect(few.length).toBeLessThan(calls.puff.length);
});

test('the sand barrel is breakable (bursts, slows the car), not solid', () => {
  const m = getAssetMeta('sand_barrel');
  expect(m.colliders).toBeUndefined();
  expect(m.breakable).toMatchObject({ burst: 'sand' });
  expect(m.breakable?.slow).toBeLessThan(1);
});
