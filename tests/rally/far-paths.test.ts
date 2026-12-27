import { describe, expect, test } from '@rstest/core';
import type { PathDef } from '../../src/games/rally/maps/shared/types';
import { farPaths } from '../../src/games/rally/world/v2/far-paths';
import type { NetworkData } from '../../src/games/rally/world/v2/types';

/** A stage road along x = 0 and one network street from it out to x = 220. */
const net = {
  stage: {
    cps: [
      [0, -500],
      [0, 500],
    ],
    spans: [],
    length: 1000,
  },
  nodes: [
    [1, 0, 0, 0, 500],
    [2, 220, 0, 0, -1],
  ],
  edges: [{ nodes: [1, 2], pts: [] }],
} as unknown as NetworkData;

const street = (pts: number[], more: Partial<PathDef> = {}): PathDef => ({
  kind: 'residential',
  width: 6,
  surface: 'tarmac',
  pts,
  ...more,
});

describe('the roads past the network', () => {
  test('a street is cut where the network ends and runs on under its paving', () => {
    const [p, ...rest] = farPaths([street([0, 0, 600, 0])], net, 195);
    expect(rest).toEqual([]);
    expect(p.pts[0]).toBeLessThan(220);
    expect(p.pts[0]).toBeGreaterThan(205);
    expect(p.pts.slice(-2)).toEqual([600, 0]);
    expect(p.far).toBeUndefined();
  });

  test('nothing beside the stage road, no dirt', () => {
    expect(
      farPaths(
        [
          street([50, 100, 150, 100]),
          street([500, 0, 600, 0], { surface: 'dirt' }),
        ],
        net,
        195,
      ),
    ).toEqual([]);
  });

  test('a street far out stays whole, drawn lightly', () => {
    const p = street([500, 0, 600, 0]);
    expect(farPaths([p], net, 195)).toEqual([{ ...p, far: true }]);
  });
});
