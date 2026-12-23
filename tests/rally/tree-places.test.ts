import { describe, expect, test } from '@rstest/core';
import { TREE_ROWS } from '../../src/games/rally/trees/gpu/layout';
import { PAGE, TreePlaces } from '../../src/games/rally/trees/gpu/places';

// Where the WebGPU trees stand in their buffer (trees/gpu/places.ts): a mistake here loses trees or draws them twice.

interface T {
  id: number;
  slot: number;
}
const F = TREE_ROWS * 4;
const write = (t: T, data: Float32Array, at: number) => {
  data.fill(0, at, at + F);
  data[at] = t.id;
  data[at + 3] = 1;
  return t.slot;
};
const chunk = (from: number, n: number, slot = 0): T[] =>
  Array.from({ length: n }, (_, i) => ({ id: from + i, slot }));

/** Ids standing in the buffer. */
const standing = (p: TreePlaces): number[] => {
  const ids: number[] = [];
  for (let i = 0; i < p.room; i++)
    if (p.data[i * F + 3] > 0) ids.push(p.data[i * F]);
  return ids.sort((a, b) => a - b);
};
const make = (pages: number) => {
  const ranges: [number, number][] = [];
  const p: TreePlaces = new TreePlaces(
    pages * PAGE,
    3,
    (at, n) => ranges.push([at, n]),
    () => p.grow(p.room * 2),
  );
  return { p, ranges };
};

describe('places of the WebGPU trees', () => {
  test('every tree of every chunk stands once, counted by variant', () => {
    const { p } = make(8);
    p.put('a', chunk(1, 100, 0), write);
    p.put('b', [...chunk(1001, 10, 1), ...chunk(1011, 5, 2)], write);
    expect(standing(p)).toEqual(
      [...chunk(1, 100), ...chunk(1001, 15)].map((t) => t.id),
    );
    expect([...p.perVariant]).toEqual([100, 10, 5]);
    expect(p.trees).toBe(115);
  });

  test('a chunk without trees is remembered and takes no page', () => {
    const { p } = make(2);
    expect(p.put('a', chunk(1, 5, -1), write)).toBe(false);
    expect(p.has('a')).toBe(true);
    expect(p.freePages).toBe(2);
    expect(p.take('a')).toBe(false);
  });

  test('pages given up are used again only after a pass has seen them empty', () => {
    const { p } = make(4);
    p.put('a', chunk(1, PAGE * 2), write);
    p.take('a');
    expect(standing(p)).toEqual([]);
    expect([...p.perVariant]).toEqual([0, 0, 0]);
    expect(p.freePages).toBe(2);
    p.passed();
    expect(p.freePages).toBe(4);
  });

  test('every number that changes is announced for the upload', () => {
    const { p, ranges } = make(4);
    p.put('a', chunk(1, PAGE + 1), write);
    const before = p.data.slice();
    ranges.length = 0;
    p.take('a');
    p.put('b', chunk(500, 3), write);
    const covered = new Uint8Array(p.data.length);
    for (const [at, n] of ranges) covered.fill(1, at, at + n);
    p.data.forEach((v, i) => {
      if (v !== before[i]) expect(covered[i]).toBe(1);
    });
  });

  test('more trees than room: it grows and none is lost', () => {
    const { p } = make(2);
    p.put('a', chunk(1, PAGE + 10), write);
    p.put('b', chunk(1000, PAGE * 3), write);
    expect(p.room).toBeGreaterThanOrEqual(PAGE * 5);
    expect(standing(p).length).toBe(PAGE * 4 + 10);
    expect(new Set(standing(p)).size).toBe(PAGE * 4 + 10);
  });
});
