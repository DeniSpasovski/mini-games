import { expect, test } from '@rstest/core';
import {
  BatchedMesh,
  BoxGeometry,
  type Camera,
  Matrix4,
  MeshBasicMaterial,
  PerspectiveCamera,
  type WebGLRenderer,
} from 'three';
import { skipIdleBatches } from '../../src/games/rally/world/static-batch';

/** A batch of two boxes, 100 m apart, and a renderer that notes each draw: whether the tile list went with it. */
function setUp() {
  const box = new BoxGeometry();
  const b = new BatchedMesh(2, 100, 200, new MeshBasicMaterial());
  const g = b.addGeometry(box);
  for (const x of [0, 100])
    b.setMatrixAt(b.addInstance(g), new Matrix4().makeTranslation(x, 0, 0));
  const list = (b as unknown as { _indirectTexture: { version: number } })
    ._indirectTexture;
  const draws: string[] = [];
  let onCard = -1;
  const renderer = {
    renderBufferDirect() {
      draws.push(list.version === onCard ? 'kept' : 'sent');
      onCard = list.version;
    },
  } as unknown as WebGLRenderer;
  skipIdleBatches(renderer);
  const look = (x: number, z: number) => {
    const c = new PerspectiveCamera(30, 1, 0.1, 50);
    c.position.set(x, 0, z);
    c.updateMatrixWorld();
    b.onBeforeRender(
      renderer,
      null!,
      c as Camera,
      b.geometry,
      b.material as MeshBasicMaterial,
      null!,
    );
    renderer.renderBufferDirect(
      c,
      null!,
      b.geometry,
      b.material as MeshBasicMaterial,
      b,
      null!,
    );
  };
  return { draws, look };
}

test('a batch sends its tile list only when other tiles come into view', () => {
  const { draws, look } = setUp();
  look(0, 10);
  look(0, 10);
  look(0, 12);
  expect(draws).toEqual(['sent', 'kept', 'kept']);
  look(100, 10);
  look(100, 10);
  look(0, 10);
  expect(draws.slice(3)).toEqual(['sent', 'kept', 'sent']);
});

test('with no tile in view it is not drawn, and its list stays good', () => {
  const { draws, look } = setUp();
  look(0, 10);
  look(50, 10);
  look(0, 10);
  expect(draws).toEqual(['sent', 'kept']);
});
