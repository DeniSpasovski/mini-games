import { afterEach, describe, expect, test } from '@rstest/core';
import {
  atOnce,
  inSlices,
  sliceBudget,
} from '../../src/games/rally/engine/slices';

/** Work of `n` steps that notes each one in `log`. */
function* work(
  name: string,
  n: number,
  log: string[],
): Generator<void, string> {
  for (let i = 0; i < n; i++) {
    log.push(`${name}${i}`);
    yield;
  }
  return name;
}

const usual = sliceBudget.ms;
afterEach(() => {
  sliceBudget.ms = usual;
});

describe('work in slices', () => {
  test('one job after the other, each with its own result', async () => {
    const log: string[] = [];
    const done = await Promise.all([
      inSlices(work('a', 3, log)),
      inSlices(work('b', 2, log)),
    ]);
    expect(done).toEqual(['a', 'b']);
    expect(log).toEqual(['a0', 'a1', 'a2', 'b0', 'b1']);
  });

  test('a frame ends when its share is used up', async () => {
    let frames = 0;
    const g = globalThis as { requestAnimationFrame?: unknown };
    g.requestAnimationFrame = (f: () => void) => {
      frames++;
      setTimeout(f, 0);
      return 0;
    };
    try {
      sliceBudget.ms = 0;
      await inSlices(work('a', 4, []));
      expect(frames).toBe(5);
    } finally {
      delete g.requestAnimationFrame;
    }
  });

  test('a failed job does not hold up the next', async () => {
    const bad = inSlices(
      (function* (): Generator<void, void> {
        yield;
        throw new Error('no');
      })(),
    );
    const good = inSlices(work('b', 1, []));
    await expect(bad).rejects.toThrow('no');
    expect(await good).toBe('b');
  });

  test('all of it now', () => {
    expect(atOnce(work('a', 2, []))).toBe('a');
  });
});
