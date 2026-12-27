import { expect, test } from '@rstest/core';
import { vergeEnds } from '../../src/games/rally/world/v2/mesh-ways';

const s = [0, 10, 20, 30, 40, 50];
const at = (...on: number[]) => s.map((_, k) => on.includes(k));

test('the strip runs on 2 m behind a guard rail and ends there', () => {
  const ends = vergeEnds(s, at(0, 1, 2), at(3, 4, 5));
  expect(ends[1]).toEqual([10, 2]);
  expect(ends[2]).toEqual([2, -8]);
  expect(ends[3]).toBeUndefined();
});

test('with no rail it ends at the kerb', () => {
  const ends = vergeEnds(s, at(1, 2, 3), at());
  expect(ends[0]).toBeUndefined();
  expect(ends[1]).toEqual([0, 10]);
  expect(ends[2]).toEqual([10, 0]);
  expect(ends[3]).toBeUndefined();
});

test('it is whole where the road runs on as another way', () => {
  const ends = vergeEnds(s, at(0, 1, 2, 3, 4, 5), at(), [true, false]);
  expect(ends[0]![0]).toBeGreaterThan(2);
  expect(ends[4]).toEqual([10, 0]);
});
