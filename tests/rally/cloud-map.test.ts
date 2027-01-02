import { describe, expect, it } from '@rstest/core';
import {
  CLOUD_MAP as N,
  cloudRanks,
} from '../../src/games/rally/engine/cloud-map';

describe('the map of where the clouds stand', () => {
  const map = cloudRanks();

  it('puts cloud over the share of the land a cover asks for', () => {
    for (const cover of [0.15, 0.25, 0.4, 0.6]) {
      const under = map.filter((r) => r > 1 - cover).length / map.length;
      expect(under).toBeCloseTo(cover, 2);
    }
  });

  it('tiles: no step across its edges', () => {
    const step = (f: (k: number) => [number, number]) => {
      let sum = 0;
      for (let k = 0; k < N; k++) {
        const [a, b] = f(k);
        sum += Math.abs(map[a] - map[b]);
      }
      return sum / N;
    };
    const inside = step((k) => [k * N + 100, k * N + 101]);
    expect(step((k) => [k * N + N - 1, k * N])).toBeLessThan(inside * 1.6);
    expect(step((k) => [(N - 1) * N + k, k])).toBeLessThan(inside * 1.6);
  });
});
