import { expect, test } from '@rstest/core';
import { Mesh } from 'three';
import { FAR_SHADOW_LAYER } from '../../src/games/rally/world/far-shadow';
import { loadMapDef } from '../../src/games/rally/maps';
import {
  landmarkBuffers,
  landmarkParts,
} from '../../src/games/rally/world/landmark-parts';
import { nameMaterials } from '../../src/games/rally/world/named-materials';
import { World } from '../../src/games/rally/world/world';

test('the landmarks a worker builds survive the way to the page', async () => {
  nameMaterials();
  const world = new World(await loadMapDef('petralica'), 'petralica');
  await world.streetSpaceReady;
  const inWorker = world.landmarks.filter((l) => l.inWorker);
  expect(inWorker.map((l) => l.id).length).toBeGreaterThan(1);
  // (what `LandmarkParts` has no room for)
  for (const l of inWorker) {
    const job = l.build(world);
    let r = job.next();
    while (!r.done) r = job.next();
    for (const m of r.value!.children) {
      expect(m).toBeInstanceOf(Mesh);
      expect(m.children).toEqual([]);
      expect(m.userData).toEqual({});
      expect([...m.position, ...m.rotation.toArray().slice(0, 3)]).toEqual([
        0, 0, 0, 0, 0, 0,
      ]);
      expect((m as Mesh).geometry.groups).toEqual([]);
    }
  }
  const job = landmarkParts(world);
  let r = job.next();
  while (!r.done) r = job.next();
  const parts = r.value;
  expect(Object.keys(parts)).toEqual(inWorker.map((l) => l.id));
  const buffers = landmarkBuffers(parts);
  expect(new Set(buffers).size).toBe(buffers.length);
  // (houses, poles and walls throw a shadow in the distance too: world/far-shadow.ts)
  const solid = Object.values(parts)
    .flatMap((l) => l.meshes)
    .filter((m) => m.casts && m.name.endsWith(' solid'));
  expect(solid.length).toBeGreaterThan(0);
  for (const m of solid)
    expect(m.layers & (1 << FAR_SHADOW_LAYER)).toBeTruthy();
  const names = Object.values(parts).flatMap((l) =>
    l.meshes.map((m) => m.material),
  );
  expect(structuredClone(names)).toEqual(names);
});
