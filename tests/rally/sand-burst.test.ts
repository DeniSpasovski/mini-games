import { expect, test } from '@rstest/core';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { getAssetMeta } from '../../src/games/rally/assets/catalog';
import {
  emitSandBurst,
  emitSandKick,
} from '../../src/games/rally/game/sand-burst';
import { Breakables } from '../../src/games/rally/world/breakables';
import type {
  ScatterField,
  ScatterInstance,
} from '../../src/games/rally/world/scatter';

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
  expect(getAssetMeta('sand_spill').colliders).toBeUndefined();
});

test('a hit sand drum vanishes and its hidden spill twin shows, reset hides it again', () => {
  const drum: ScatterInstance = {
    asset: 'sand_barrel',
    variant: 0,
    x: 5,
    y: 0,
    z: 5,
    rotY: 0,
    scale: 1,
    tiltX: 0,
    tiltZ: 0,
  };
  const spill: ScatterInstance = {
    ...drum,
    asset: 'sand_spill',
    scale: 0.001,
  };
  const chunk = { instances: [drum, spill], colliders: [], breakables: [drum] };
  const scatter = {
    chunkSize: 64,
    chunk: () => chunk,
  } as unknown as ScatterField;
  const b = new Breakables(scatter, () => 0);
  const hits = b.hit({
    position: new Vector3(5, 0.5, 4),
    quaternion: new Quaternion(),
    velocity: new Vector3(0, 0, 20),
    length: 4,
    width: 1.8,
  });
  expect(hits).toEqual([drum]);
  const drawn = new Map<ScatterInstance, Matrix4>();
  for (let i = 0; i < 90; i++)
    b.update(1 / 60, (inst, m) => drawn.set(inst, m.clone()));
  const scaleOf = (m: Matrix4) => new Vector3().setFromMatrixScale(m).toArray();
  expect(scaleOf(drawn.get(drum)!)).toEqual([0, 0, 0]);
  expect(scaleOf(drawn.get(spill)!)[0]).toBeGreaterThan(0.5);
  // a wheel through the spill ploughs it once; another wheel does too, a far wheel does not
  const at = new Vector3().setFromMatrixPosition(drawn.get(spill)!);
  expect(b.plough(0, at.x, at.z)).toBe(true);
  expect(b.plough(0, at.x, at.z)).toBe(false);
  expect(b.plough(1, at.x + 0.3, at.z)).toBe(true);
  expect(b.plough(2, at.x + 5, at.z)).toBe(false);
  const restored: ScatterInstance[] = [];
  b.reset((inst) => restored.push(inst));
  expect(restored).toEqual([drum, spill]);
});

test('a tyre ploughing sand kicks up a few puffs and grains', () => {
  const n = { puff: 0, grain: 0 };
  emitSandKick(
    { emit: () => n.puff++ },
    { emit: () => n.grain++ },
    new Vector3(),
    new Vector3(0, 0, 20),
    1,
  );
  expect(n.puff).toBeGreaterThan(0);
  expect(n.grain).toBeGreaterThan(n.puff);
});
