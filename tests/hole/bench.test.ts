import { expect, test } from '@rstest/core';
import { summarise } from '../../src/games/hole/game/bench';

test('a speed test row: averages, the slow frames and the most drawn', () => {
  const samples = Array.from({ length: 100 }, (_, i) => ({
    frameMs: i === 99 ? 120 : 20,
    workMs: 5,
    triangles: 1000 + i,
    calls: 30,
  }));
  const row = summarise({ map: 'city', level: 8 }, samples);
  expect(row.avgMs).toBeCloseTo(21, 5);
  expect(row.fps).toBeCloseTo(1000 / 21, 5);
  expect(row.p99Ms).toBe(20);
  expect(row.worstMs).toBe(120);
  expect(row.workMs).toBe(5);
  expect(row.triangles).toBe(1099);
  expect(row.calls).toBe(30);
});
