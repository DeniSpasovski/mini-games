import { expect, test } from '@rstest/core';
import {
  BEAT_S,
  SIXTEENTH_S,
  fuseWeight,
  tickEvery,
} from '../../src/games/kaboom/game/fuse-beat';
import { MIN_FUSE_S } from '../../src/games/kaboom/sim/rules';

test('fuse ticks: a bar long, speeding up from beats to sixteenths', () => {
  expect(MIN_FUSE_S).toBe(4 * BEAT_S);
  const slots = MIN_FUSE_S / SIXTEENTH_S;
  const ticks: number[] = [];
  for (let k = 0; k < slots; k++)
    if (k % tickEvery(MIN_FUSE_S - k * SIXTEENTH_S) === 0) ticks.push(k);
  expect(ticks).toEqual([0, 4, 8, 10, 12, 13, 14, 15]);
});

test('fuse ticks: a near TNT about to blow leads, a far one stays quiet', () => {
  expect(fuseWeight(0.2, 0)).toBe(1);
  expect(fuseWeight(0.2, 1)).toBeGreaterThan(fuseWeight(1.8, 1));
  expect(fuseWeight(1.8, 1)).toBeGreaterThan(fuseWeight(0.2, 10));
  expect(fuseWeight(3, 0)).toBeGreaterThan(0);
});
