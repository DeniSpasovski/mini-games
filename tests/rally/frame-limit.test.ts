import { describe, expect, test } from '@rstest/core';
import { FrameLimit } from '../../src/games/rally/engine/frame-limit';

/** Ten seconds on a screen of `hz`: frames drawn a second, and the longest wait between two in frames of the screen. */
function run(hz: number, fps: number) {
  const limit = new FrameLimit();
  limit.fps = fps;
  let drawn = 0;
  let last = 0;
  let wait = 0;
  for (let i = 1; i <= hz * 10; i++) {
    if (!limit.due((i * 1000) / hz)) continue;
    drawn++;
    wait = Math.max(wait, i - last);
    last = i;
  }
  return { fps: drawn / 10, wait };
}

describe('frame rate limit', () => {
  test('off: every frame of the screen', () => {
    expect(run(144, 0)).toEqual({ fps: 144, wait: 1 });
  });

  test('a screen at the limit (a hair fast or slow too) skips no frame', () => {
    for (const hz of [59.94, 60, 60.3])
      expect(run(hz, 60).wait, `${hz} Hz`).toBe(1);
  });

  test('a multiple of the limit: evenly every second or fourth frame', () => {
    expect(run(120, 60).wait).toBe(2);
    expect(run(120, 60).fps).toBeCloseTo(60, 0);
    expect(run(120, 30).wait).toBe(4);
  });

  test('any other screen: the limit on average, never over it', () => {
    for (const hz of [90, 144, 165]) {
      const { fps } = run(hz, 60);
      expect(fps, `${hz} Hz`).toBeLessThanOrEqual(60.2);
      expect(fps, `${hz} Hz`).toBeGreaterThan(55);
    }
  });

  test('after a pause it goes on, without a burst to catch up', () => {
    const limit = new FrameLimit();
    limit.fps = 60;
    limit.due(0);
    expect(limit.due(5000)).toBe(true);
    let drawn = 0;
    for (let i = 1; i <= 120; i++) if (limit.due(5000 + i * 8.333)) drawn++;
    expect(drawn).toBeLessThanOrEqual(61);
  });
});
