import { expect, test } from '@rstest/core';
import { REAL_EFFECTS, realFx } from '../../src/games/rally/engine/real-fx';

test('the realism effects are on, ?real=0 turns all off', () => {
  expect(Object.values(realFx(''))).toEqual(REAL_EFFECTS.map(() => 1));
  expect(Object.values(realFx('?real=0'))).toEqual(REAL_EFFECTS.map(() => 0));
});

test('each goes off, on or stronger alone', () => {
  const some = realFx('?taa=0&rays=2');
  expect([some.taa, some.rays, some.contact]).toEqual([0, 2, 1]);
  expect(realFx('?real=0&taa=1').taa).toBe(1);
  expect(realFx('?real=0&taa=1').raw).toBe(0);
  expect(realFx('?bounce=nonsense').bounce).toBe(0);
});
