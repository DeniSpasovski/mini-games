import { afterEach, describe, expect, it } from '@rstest/core';
import {
  holdWorldClock,
  runWorldClock,
  stepWorldClock,
  worldNow,
} from '../../src/games/rally/engine/world-clock';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('the world clock', () => {
  afterEach(runWorldClock);

  it('runs with real time', async () => {
    const t = worldNow();
    await wait(20);
    expect(worldNow() - t).toBeGreaterThan(10);
  });

  it('an export turns it by its frames only, whatever they take', async () => {
    holdWorldClock();
    const t = worldNow();
    await wait(20);
    expect(worldNow()).toBe(t);
    for (let i = 0; i < 60; i++) stepWorldClock(1 / 60);
    expect(worldNow() - t).toBeCloseTo(1000, 3);
  });

  it('goes on from where it stood', async () => {
    holdWorldClock();
    stepWorldClock(5);
    const t = worldNow();
    await wait(20);
    runWorldClock();
    expect(worldNow() - t).toBeGreaterThanOrEqual(0);
    expect(worldNow() - t).toBeLessThan(15);
  });
});
