import { describe, expect, it } from '@rstest/core';
import {
  BatchedMesh,
  BoxGeometry,
  type DataTexture,
  Matrix4,
  MeshBasicMaterial,
  PerspectiveCamera,
  WebGPUCoordinateSystem,
} from 'three';
import {
  batchList,
  cullBatch,
  quickBatch,
} from '../../src/games/rally/engine/gpu/batches';
import { Rng } from '../../src/shared/rng';

// The draw list of a batch on WebGPU (engine/gpu/batches.ts) against three's own: the same pieces, whatever the order.

const mat = new MeshBasicMaterial();
function batch(): BatchedMesh {
  const rng = new Rng(7);
  const b = new BatchedMesh(300, 500, 500, mat);
  b.sortObjects = false;
  const models = [1, 3, 9].map((s) => b.addGeometry(new BoxGeometry(s, s, s)));
  for (let i = 0; i < 300; i++)
    b.setMatrixAt(
      b.addInstance(models[i % 3]),
      new Matrix4()
        .makeRotationY(rng.next() * 6)
        .setPosition(rng.next() * 400 - 200, 0, rng.next() * 400 - 200),
    );
  b.position.set(5, -2, 8);
  b.updateMatrixWorld(true);
  return b;
}
type Lists = {
  _mergedDrawCount: number;
  _mergedDrawStarts: Int32Array;
  _mergedDrawInstanceCounts: Int32Array;
  _updateDrawParameters(...a: unknown[]): void;
};
/** "piece@start of its model" of everything drawn. */
function drawn(b: BatchedMesh, list: DataTexture): string[] {
  const l = b as unknown as Lists;
  const ids = list.image.data as unknown as Uint32Array;
  const out: string[] = [];
  let at = 0;
  for (let d = 0; d < l._mergedDrawCount; d++)
    for (let k = 0; k < l._mergedDrawInstanceCounts[d]; k++)
      out.push(`${ids[at++]}@${l._mergedDrawStarts[d]}`);
  return out.sort();
}
function look(yaw: number): PerspectiveCamera {
  const c = new PerspectiveCamera(60, 1.6, 0.5, 150);
  c.coordinateSystem = WebGPUCoordinateSystem;
  c.rotation.y = yaw;
  c.updateProjectionMatrix();
  c.updateMatrixWorld(true);
  return c;
}
const three = (b: BatchedMesh, c: PerspectiveCamera) => {
  const list = batchList(b, 0);
  (b as unknown as Lists)._updateDrawParameters(
    c,
    b.geometry,
    mat,
    'merged',
    list,
  );
  return drawn(b, list);
};

describe('batches on WebGPU', () => {
  it('draws the pieces three would, in one draw a model', () => {
    const a = batch();
    const b = batch();
    expect(quickBatch(b)).toBe(true);
    for (let yaw = 0; yaw < 6; yaw += 0.7) {
      const cam = look(yaw);
      const list = batchList(b, 0);
      expect(cullBatch(b, cam, mat, list)).toBeLessThanOrEqual(3);
      const got = drawn(b, list);
      expect(got.length).toBeGreaterThan(0);
      expect(got).toEqual(three(a, cam));
    }
  });

  it('follows pieces that are hidden, shown and moved', () => {
    const a = batch();
    const b = batch();
    quickBatch(b);
    const cam = look(1);
    const list = batchList(b, 0);
    cullBatch(b, cam, mat, list);
    const before = drawn(b, list);
    for (const m of [a, b]) {
      for (let i = 0; i < 300; i += 2) m.setVisibleAt(i, false);
      m.setMatrixAt(1, new Matrix4().setPosition(0, 0, 0));
    }
    cullBatch(b, cam, mat, list);
    expect(drawn(b, list)).not.toEqual(before);
    expect(drawn(b, list)).toEqual(three(a, cam));
  });

  it('still tells three that its list is to be worked out again', () => {
    // (three's full way skips an object that looks unchanged: the batch then drew the shadow pass's list for a frame)
    const b = batch();
    quickBatch(b);
    const list = batchList(b, 0);
    cullBatch(b, look(1), mat, list);
    const { version } = list;
    const renderer = { isWebGPURenderer: true };
    (b.onBeforeRender as (r: unknown) => void)(renderer);
    expect(list.version).toBeGreaterThan(version);
  });

  it('uploads its list only when it is another one', () => {
    const b = batch();
    quickBatch(b);
    const list = batchList(b, 0);
    cullBatch(b, look(1), mat, list);
    const { version } = list;
    cullBatch(b, look(1), mat, list);
    expect(list.version).toBe(version);
    cullBatch(b, look(3), mat, list);
    expect(list.version).toBeGreaterThan(version);
    // (a shadow pass inside the frame has its own)
    expect(batchList(b, 1)).not.toBe(list);
  });
});
