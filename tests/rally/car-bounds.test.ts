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
  Vector3,
} from 'three';
import {
  carBounds,
  wheelPlane,
} from '../../src/games/rally/engine/gpu/post-real';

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

test('the underside of the box follows the wheels as the springs move', () => {
  // Nose down by 10 cm and leaning 4 cm to one side, over a 2.5 m wheelbase and a 1.6 m track.
  const wheels = [
    [0.8, 1.3],
    [-0.8, 1.3],
    [0.8, -1.2],
    [-0.8, -1.2],
  ].map(([x, z]) => new Vector3(x, -0.2 + 0.025 * x + 0.04 * z, z));
  const [height, across, along] = wheelPlane(wheels, new Vector3()).toArray();
  expect(height).toBeCloseTo(-0.2, 6);
  expect(across).toBeCloseTo(0.025, 6);
  expect(along).toBeCloseTo(0.04, 6);
});
