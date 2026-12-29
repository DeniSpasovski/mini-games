import { afterAll, beforeAll, expect, rs, test } from '@rstest/core';
import { type BufferAttribute, Matrix4, type Mesh } from 'three';
import { testMap } from '../../src/games/rally/maps/test/map';
import type { ScatterInstance } from '../../src/games/rally/world/scatter';
import {
  moveBoard,
  stageSignMeshJob,
} from '../../src/games/rally/world/stage-sign-mesh';
import { releaseStaticRoad } from '../../src/games/rally/world/static-batch';
import { World } from '../../src/games/rally/world/world';

// The boards' print is painted on a canvas: one that takes every call and does nothing.
beforeAll(() => {
  const ctx: unknown = new Proxy(() => ctx, {
    get: (_, k) => (k === Symbol.toPrimitive ? () => 1 : ctx),
    set: () => true,
  });
  rs.stubGlobal('document', {
    createElement: () => ({ width: 1, height: 1, getContext: () => ctx }),
  });
});
afterAll(() => {
  rs.unstubAllGlobals();
});

test('a split board can still be knocked over after the page let the road go', () => {
  const world = new World(testMap);
  const job = stageSignMeshJob(world);
  let step = job.next();
  while (!step.done) step = job.next();
  const group = step.value!;
  const attributes = () =>
    (group.children as Mesh[]).flatMap((m) => [
      m.geometry.index!,
      ...(Object.values(m.geometry.attributes) as BufferAttribute[]),
    ]);
  releaseStaticRoad(group);
  // What three does once an attribute is on the graphics card, and what it checks before it sends a changed one again.
  const size = new Map<BufferAttribute, [version: number, bytes: number]>();
  for (const a of attributes().filter(Boolean)) {
    size.set(a, [a.version, a.array.byteLength]);
    a.onUploadCallback();
  }
  const stand = world.signs.boards.find((b) => b.stand)?.stand;
  expect(moveBoard(stand as ScatterInstance, new Matrix4())).toBe(true);
  let moved = 0;
  for (const [a, [version, bytes]] of size) {
    if (a.version === version) continue;
    moved++;
    expect(a.array.byteLength).toBe(bytes);
  }
  expect(moved).toBeGreaterThan(0);
});
