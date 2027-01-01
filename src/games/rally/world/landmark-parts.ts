import { Group, Mesh } from 'three';
import { type MaterialName, materialOf, nameOf } from './named-materials';
import {
  geometryBuffers,
  type PackedGeometry,
  packGeometry,
  unpackGeometry,
} from './v2/net-geometry';
import type { World } from './world';

/** A landmark's meshes as the terrain worker sends them (`Landmark.inWorker`): their materials by name. */
export interface LandmarkParts {
  name: string;
  meshes: {
    name: string;
    geometry: PackedGeometry;
    material: MaterialName;
    casts: boolean;
    /** Its layers (`farShadowCaster`). */
    layers: number;
    receives: boolean;
    order: number;
  }[];
}

/** By landmark id. */
export type Landmarks = Record<string, LandmarkParts>;

/** Builds every landmark of `world` that a worker can (after `nameMaterials`). */
export function* landmarkParts(world: World): Generator<void, Landmarks> {
  const out: Landmarks = {};
  for (const l of world.landmarks) {
    if (!l.inWorker) continue;
    const group = yield* l.build(world);
    if (!group) continue;
    out[l.id] = {
      name: group.name,
      meshes: (group.children as Mesh[]).map((m) => ({
        name: m.name,
        geometry: packGeometry(m.geometry),
        material: nameOf(m.material),
        casts: m.castShadow,
        layers: m.layers.mask,
        receives: m.receiveShadow,
        order: m.renderOrder,
      })),
    };
  }
  return out;
}

export const landmarkBuffers = (all: Landmarks): ArrayBuffer[] =>
  geometryBuffers(
    Object.values(all).flatMap((l) => l.meshes.map((m) => m.geometry)),
  );

/** The same group `Landmark.build` makes on the page. */
export function landmarkGroup(parts: LandmarkParts): Group {
  const group = new Group();
  group.name = parts.name;
  for (const p of parts.meshes) {
    const material = materialOf(p.material);
    if (!material) continue;
    const mesh = new Mesh(unpackGeometry(p.geometry), material);
    mesh.name = p.name;
    mesh.castShadow = p.casts;
    mesh.layers.mask = p.layers;
    mesh.receiveShadow = p.receives;
    mesh.renderOrder = p.order;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}
