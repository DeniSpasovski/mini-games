import { expect, test } from '@rstest/core';
import {
  landNormal,
  upNormals,
} from '../../src/games/rally/world/surface-normals';

test('paving on a climb faces as it lies, whichever way it is wound', () => {
  // 1 in 10 up along +x
  const pos = [0, 0, 0, 10, 1, 0, 10, 1, 1];
  for (const idx of [
    [0, 1, 2],
    [0, 2, 1],
  ]) {
    const n = upNormals(pos, idx);
    for (let k = 0; k < 9; k += 3) {
      expect(n[k] / n[k + 1]).toBeCloseTo(-0.1, 5);
      expect(n[k + 1]).toBeGreaterThan(0.99);
      expect(n[k + 2]).toBeCloseTo(0, 5);
    }
  }
});

test('a triangle with no area faces up', () => {
  expect([...upNormals([0, 0, 0, 1, 0, 0, 2, 0, 0], [0, 1, 2])]).toEqual([
    0, 1, 0, 0, 1, 0, 0, 1, 0,
  ]);
});

test('a layer on a slope faces as the land does', () => {
  const [x, y, z] = landNormal((x, z) => 0.2 * x - 0.1 * z, 5, 7);
  expect(x / y).toBeCloseTo(-0.2, 5);
  expect(z / y).toBeCloseTo(0.1, 5);
});
