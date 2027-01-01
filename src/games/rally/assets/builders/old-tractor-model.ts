import { MeshStandardMaterial, SRGBColorSpace, TextureLoader } from 'three';
import type { AssetBuilder } from '../types';
import atlasUrl from './old-tractor.jpg';
import { vehicleModel } from './street-car-models';
import { vehicleData } from './vehicle-data';

/**
 * The old farm tractor (credit: THIRD-PARTY.md): red sheet metal, grey castings and rims, no name plate. Faces +X, origin on
 * the ground under the middle, real size; baked by `scripts/car-model/bake-old-tractor.mjs` with a texture of its own.
 */
let material: MeshStandardMaterial | undefined;

function tractorMaterial(): MeshStandardMaterial {
  if (material) return material;
  let map = null;
  // (tests have no DOM: no texture)
  if (typeof document !== 'undefined') {
    map = new TextureLoader().load(atlasUrl);
    // glTF uv: origin top left.
    map.flipY = false;
    map.anisotropy = 4;
    map.colorSpace = SRGBColorSpace;
  }
  material = new MeshStandardMaterial({ map, roughness: 0.6, metalness: 0.15 });
  material.name = 'old_tractor';
  return material;
}

export const oldTractor: AssetBuilder = ({ lod }) => {
  const geometry = vehicleModel(
    vehicleData('tractor').OLD_TRACTOR_DATA,
    0,
    lod,
  ).geometry('#ffffff');
  geometry.deleteAttribute('color');
  return { parts: [{ geometry, material: tractorMaterial() }] };
};
