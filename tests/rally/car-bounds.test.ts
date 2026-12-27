import { expect, test } from '@rstest/core';
import {
  Box3,
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  SkinnedMesh,
  SphereGeometry,
} from 'three';
import { carBounds } from '../../src/games/rally/engine/gpu/post-real';

// The box the anti-aliasing over time moves with the car: whatever road lies in it smears.
test('the crew, joints and painted shadows do not stretch the car box', () => {
  const root = new Group();
  root.position.set(10, 2, -5);
  const body = new Mesh(new BoxGeometry(2, 1, 4), new MeshBasicMaterial());
  // (a crew member's geometry is the standing figure: it reaches under the road)
  const crew = new SkinnedMesh(
    new BoxGeometry(0.5, 2.8, 0.5),
    new MeshBasicMaterial(),
  );
  const shadow = new Mesh(
    new BoxGeometry(6, 0.1, 8),
    new MeshBasicMaterial({ depthWrite: false }),
  );
  shadow.position.y = -0.6;
  // (suspension joints: one ball 1 m in radius, each instance scaled down to its place)
  const joints = new InstancedMesh(
    new SphereGeometry(1),
    new MeshBasicMaterial(),
    1,
  );
  joints.setMatrixAt(0, new Matrix4().makeScale(0.05, 0.05, 0.05));
  root.add(body, crew, shadow, joints);

  const box = carBounds(root, new Box3());
  expect(box.min.toArray()).toEqual([-1, -0.5, -2]);
  expect(box.max.toArray()).toEqual([1, 0.5, 2]);
});
