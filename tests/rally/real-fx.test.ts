import { expect, test } from '@rstest/core';
import { REAL_EFFECTS, realFx } from '../../src/games/rally/engine/real-fx';

test('the realism effects are off without their flags', () => {
  expect(Object.values(realFx(''))).toEqual(REAL_EFFECTS.map(() => 0));
});

test('?real=1 turns all on, and each goes alone', () => {
  expect(Object.values(realFx('?real=1'))).toEqual(REAL_EFFECTS.map(() => 1));
  const some = realFx('?real=1&taa=0&rays=2');
  expect([some.taa, some.rays, some.contact]).toEqual([0, 2, 1]);
  expect(realFx('?taa=1').taa).toBe(1);
  expect(realFx('?taa=1').raw).toBe(0);
  expect(realFx('?bounce=nonsense').bounce).toBe(0);
});
