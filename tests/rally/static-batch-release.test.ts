import { expect, test } from '@rstest/core';
import {
  BoxGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  type BufferAttribute,
} from 'three';
import { releaseStaticRoad } from '../../src/games/rally/world/static-batch';

/** What `WebGLRenderer` does once an attribute is on the graphics card. */
const upload = (m: Mesh) => {
  for (const a of [m.geometry.index!, ...Object.values(m.geometry.attributes)])
    (a as BufferAttribute).onUploadCallback();
};

test('the still road meshes give their arrays back once drawn, at any depth; the others keep them', () => {
  const material = new MeshBasicMaterial();
  const make = () => new Mesh(new BoxGeometry(2, 2, 2), material);
  const [still, hooked, changing] = [make(), make(), make()];
  const copies = new InstancedMesh(new BoxGeometry(), material, 3);
  hooked.userData.beforeRender = () => {};
  const position = changing.geometry.attributes.position as BufferAttribute;
  position.setUsage(DynamicDrawUsage);
  const road = new Group().add(
    new Group().add(still),
    hooked,
    changing,
    copies,
  );
  releaseStaticRoad(road);
  expect(still.geometry.attributes.position.array).toHaveLength(72);
  for (const m of [still, hooked, changing, copies]) upload(m);
  expect(still.geometry.attributes.position.array).toBeInstanceOf(Float32Array);
  expect(still.geometry.attributes.position.array).toHaveLength(0);
  expect(still.geometry.index!.array).toHaveLength(0);
  expect(still.geometry.boundingSphere!.radius).toBeCloseTo(Math.sqrt(3));
  expect(position.array).toHaveLength(72);
  for (const m of [hooked, copies])
    expect(m.geometry.attributes.position.array).toHaveLength(72);
});
