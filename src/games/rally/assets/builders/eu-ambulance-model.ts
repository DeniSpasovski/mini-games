import {
  DoubleSide,
  Material,
  MeshStandardMaterial,
  SRGBColorSpace,
  type BufferGeometry,
} from 'three';
import { loadPicture } from '../../engine/small-pictures';
import atlasUrl from './eu-ambulance.jpg';
import { vehicleModel, type StreetCarShape } from './street-car-models';
import { vehicleData } from './vehicle-data';

/**
 * The European ambulance (credits: THIRD-PARTY.md): the model's own shape and textures with generic lettering, one mesh
 * in its own atlas, windows opaque. Faces +X, origin on the ground under the middle, real size; baked by
 * `scripts/car-model/bake-eu-ambulance.mjs` into `eu-ambulance.data.ts`.
 */
export function euAmbulanceModel(lod: number): StreetCarShape {
  const shape = vehicleModel(
    vehicleData('ambulance').EU_AMBULANCE_DATA,
    0,
    lod,
  );
  return {
    ...shape,
    geometry: (paintHex) => {
      const g: BufferGeometry = shape.geometry(paintHex);
      g.deleteAttribute('color');
      return g;
    },
  };
}

let material: Material | undefined;

/** Its one material. Without a DOM (tests) it has no texture. */
export function euAmbulanceMaterial(): Material {
  if (material) return material;
  let map = null;
  if (typeof document !== 'undefined') {
    map = loadPicture(atlasUrl);
    // glTF uv: origin top left.
    map.flipY = false;
    map.anisotropy = 4;
    map.colorSpace = SRGBColorSpace;
  }
  material = new MeshStandardMaterial({
    map,
    roughness: 0.42,
    metalness: 0.3,
    // The source is double sided (thin trim).
    side: DoubleSide,
  });
  material.name = 'eu_ambulance';
  return material;
}
