import { describe, expect, test } from '@rstest/core';
import {
  AutoScale,
  msFromGap,
  SCALE_STEPS,
} from '../../src/games/rally/game/auto-scale';

/** A drive on a graphics card that takes `cost` ms at full scale (a sixth of it whatever the scale); the scales it had. */
function drive(cost: (s: number) => number, seconds: number, fixed = 1 / 6) {
  const auto = new AutoScale();
  const seen = [auto.scale];
  let ms = cost(0);
  for (let t = 0; t < seconds; t += 1 / 60) {
    const full = cost(t);
    ms += (full * (fixed + (1 - fixed) * auto.scale ** 2) - ms) * 0.1;
    const s = auto.next(t * 1000, ms);
    if (s !== seen[seen.length - 1]) seen.push(s);
  }
  return { seen, ms };
}

describe('render scale Auto', () => {
  test('a frame that fits keeps every pixel', () => {
    expect(drive(() => 15.5, 60).seen).toEqual([1]);
  });

  test('a little too much: one step to a scale just under full, and it stays', () => {
    const { seen, ms } = drive(() => 18.7, 120);
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBeGreaterThanOrEqual(0.84);
    expect(ms).toBeLessThan(16);
  });

  test('far too much: there at once, not step by step', () => {
    const { seen, ms } = drive(() => 32, 60);
    expect(seen.length).toBeLessThanOrEqual(3);
    expect(ms).toBeLessThan(16.7);
  });

  test('a short peak changes nothing', () => {
    const { seen } = drive((t) => (t > 10 && t < 11.5 ? 22 : 14), 60);
    expect(seen).toEqual([1]);
  });

  test('it comes back up after a hard stretch', () => {
    const { seen } = drive((t) => (t < 20 ? 24 : 13), 90);
    expect(seen[seen.length - 1]).toBe(1);
  });

  test('a cost the pixels do not change keeps its sharpness, tried less and less often', () => {
    const { seen } = drive(() => 25, 800, 1);
    expect(seen.filter((s) => s === 1).length).toBeGreaterThan(1);
    expect(seen[seen.length - 1]).toBe(1);
    expect(seen.length).toBeLessThanOrEqual(7);
  });

  test('a road that gets harder right after a step down does not make it look useless', () => {
    for (const harder of [22, 24, 27]) {
      const { seen, ms } = drive((t) => (t < 2.2 ? 18 : harder), 60);
      expect(seen[seen.length - 1]).toBeLessThan(0.9);
      expect(ms).toBeLessThan(16.7);
    }
  });

  test('time that passes with no frame timed (paused, photo mode) counts for nothing', () => {
    const auto = new AutoScale();
    let t = 0;
    for (; t < 1500; t += 16) auto.next(t, 18);
    t += 60000;
    expect(auto.next(t, 18)).toBe(1);
    for (const end = t + 1500; t < end; t += 16)
      expect(auto.next(t, 18)).toBe(1);
  });

  test('a road that gets harder after a step down gets another one', () => {
    const { seen, ms } = drive((t) => (t < 15 ? 19 : 26), 60);
    expect(seen).toHaveLength(3);
    expect(ms).toBeLessThan(16.7);
  });

  test('its steps end at the smallest option', () => {
    expect(SCALE_STEPS[0]).toBe(1);
    expect(SCALE_STEPS[SCALE_STEPS.length - 1]).toBe(0.5);
  });
});

describe('render scale Auto on a phone', () => {
  const run = (
    gap: (scale: number, t: number) => number,
    wanted = 1000 / 60,
  ) => {
    const auto = new AutoScale(1, 0.7);
    for (let t = 0; t < 60000; t += 1000 / 60)
      auto.next(t, msFromGap(gap(auto.scale, t), wanted));
    return auto.scale;
  };

  test('without graphics times: frames on time change nothing, late ones cost pixels', () => {
    expect(run(() => 16.7)).toBe(1);
    expect(run((s) => Math.max(16.7, 24 * s * s))).toBeLessThan(1);
  });

  test('a frame rate limit of 30 is no late frame', () => {
    expect(run(() => 33.4, 1000 / 30)).toBe(1);
  });

  test('a 50 Hz screen that drops a frame now and then is not late', () => {
    expect(run(() => 20.6)).toBe(1);
  });

  test('never under the floor, on one of its steps', () => {
    expect(run((s) => 60 * s)).toBeGreaterThanOrEqual(0.7);
    expect(new AutoScale(0.5, 1 / 1.5).scale).toBe(0.7);
    expect(new AutoScale(0.5, 1).scale).toBe(1);
  });
});

describe('relief: what Auto takes off the distances once pixels are no help', () => {
  /** `cost` ms whatever the pixels, less with each step of relief. */
  const stuck = (cost: number[], seconds: number, most = 2, floor = 0.6) => {
    const auto = new AutoScale(1, floor, 0, most);
    const at: number[] = [];
    for (let t = 0; t < seconds; t += 1 / 60) {
      const was = auto.relief;
      auto.next(t * 1000, cost[auto.relief] * (0.9 + 0.1 * auto.scale ** 2));
      if (auto.relief !== was) at.push(Math.round(t));
    }
    return { auto, at };
  };

  test('a frame of geometry: one step, and no more once it fits', () => {
    const { auto, at } = stuck([22, 15, 12], 60);
    expect(auto.relief).toBe(1);
    expect(at[0]).toBeGreaterThanOrEqual(4);
  });

  test('never past the last step, and none where it is not allowed', () => {
    expect(stuck([40, 38, 36], 120).auto.relief).toBe(2);
    expect(stuck([40, 38, 36], 120, 0).auto.relief).toBe(0);
  });

  test('by the frame rate: relief that does not show is the last (a phone capped at 30)', () => {
    const run = (byRate: boolean) => {
      const auto = new AutoScale(1, 0.6, 0, 2);
      for (let t = 0; t < 60; t += 1 / 30) auto.next(t * 1000, 33.3, byRate);
      return auto.relief;
    };
    expect(run(true)).toBe(1);
    expect(run(false)).toBe(2);
  });

  test('a step down taken back is no room to spare', () => {
    const auto = new AutoScale(1, 0.6, 2, 2);
    let backs = 0;
    for (let t = 0; t < 30; t += 1 / 60) {
      const was = auto.scale;
      if (auto.next(t * 1000, 22) > was) {
        backs++;
        expect(auto.roomy).toBe(false);
      }
    }
    expect(backs).toBeGreaterThan(0);
  });

  test('not while pixels still help', () => {
    const auto = new AutoScale(1, 0.5, 0, 2);
    for (let t = 0; t < 60; t += 1 / 60)
      auto.next(t * 1000, 24 * (0.15 + 0.85 * auto.scale ** 2));
    expect(auto.relief).toBe(0);
    expect(auto.scale).toBeLessThan(0.9);
  });
});
