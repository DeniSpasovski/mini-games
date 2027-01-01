import {
  DoubleSide,
  Material,
  MeshStandardMaterial,
  SRGBColorSpace,
  Texture,
  type BufferGeometry,
} from 'three';
import { loadPicture } from '../../engine/small-pictures';
import atlasUrl from './us-emergency.jpg';
import maskUrl from './us-emergency-mask.png';
import { vehicleModel, type StreetCarShape } from './street-car-models';
import { vehicleData } from './vehicle-data';

/**
 * The US police car and ambulance (credits: THIRD-PARTY.md): their own triangles, textures, lamps and lettering, one mesh
 * each in a shared atlas, the lettering decals cut out by the mask. Models face +X, origin on the ground under the middle,
 * real size; baked by `scripts/car-model/bake-us-emergency.mjs` into `us-emergency.data.ts`.
 */
export type UsEmergencyId = 'police_car' | 'ambulance_us';

/** The vehicle `id` at `lod` (0 near, wheels rounded); `geometry()` has position, normal and uv only. */
export function usEmergencyModel(
  id: UsEmergencyId,
  lod: number,
): StreetCarShape {
  const { US_EMERGENCY_DATA } = vehicleData('us');
  const index = US_EMERGENCY_DATA.findIndex((d) => d.id === id);
  const shape = vehicleModel(US_EMERGENCY_DATA, index, lod, true);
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

/** The one material of both vehicles. Without a DOM (tests) it has no textures. */
export function usEmergencyMaterial(): Material {
  if (material) return material;
  const load = (uri: string, srgb: boolean): Texture => {
    const t = loadPicture(uri);
    // glTF uv: origin top left.
    t.flipY = false;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = SRGBColorSpace;
    return t;
  };
  const dom = typeof document !== 'undefined';
  material = new MeshStandardMaterial({
    map: dom ? load(atlasUrl, true) : null,
    alphaMap: dom ? load(maskUrl, false) : null,
    alphaTest: 0.5,
    roughness: 0.42,
    metalness: 0.3,
    // The pack's patrol car is double sided (thin bars and the aerial).
    side: DoubleSide,
  });
  material.name = 'us_emergency';
  return material;
}
