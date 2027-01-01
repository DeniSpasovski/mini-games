import { describe, expect, test } from '@rstest/core';
import { QUALITY, lighterQuality } from '../../src/games/rally/engine/quality';
import { settle, type Visits } from '../../src/games/rally/game/crash-guard';

const marked = (tab: string, at: number): Visits => ({
  build: '',
  mark: { stage: 'jackie', tab, at },
  deaths: {},
});

describe('crash guard', () => {
  test('a page that was left took its mark away: no death', () => {
    expect(settle({ build: '', deaths: {} }, 'a', 1000).deaths).toEqual({});
  });
  test('the same tab finds its own mark: the page died', () => {
    const v = settle(marked('a', 1000), 'a', 2000);
    expect(v).toEqual({ build: '', deaths: { jackie: 1 } });
    expect(
      settle(
        { ...marked('a', 9000), ...v, mark: marked('a', 9000).mark },
        'a',
        9500,
      ).deaths,
    ).toEqual({ jackie: 2 });
  });
  test('a fresh mark of another tab is a game running there', () => {
    expect(settle(marked('b', 1000), 'a', 5000)).toEqual(marked('b', 1000));
    expect(settle(marked('b', 1000), 'a', 60000).deaths).toEqual({ jackie: 1 });
  });
  test('a mark from long ago is dropped, and counts for nothing', () => {
    expect(settle(marked('b', 0), 'a', 3600000)).toEqual({
      build: '',
      deaths: {},
    });
  });
  test('each death is a step lighter, down to one no quality names', () => {
    expect(lighterQuality(QUALITY.high, 0)).toBe(QUALITY.high);
    expect(lighterQuality(QUALITY.high, 1).name).toBe('low');
    const least = lighterQuality(QUALITY.high, 2);
    expect(least.viewDistance).toBeLessThan(QUALITY.low.viewDistance);
    expect(lighterQuality(QUALITY.low, 1)).toEqual(least);
  });
});
