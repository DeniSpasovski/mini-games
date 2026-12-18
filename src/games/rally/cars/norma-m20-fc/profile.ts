import type { CarProfile } from '../shared/types';

/**
 * Boxy profile (cars/shared/profile-body.ts): the fallback body when the GLB can't load and the street car of the
 * city maps. Baked from the GLB - do not edit by hand:
 *   node scripts/car-model/side-profile.mjs public/models/cars/norma_m20_fc.glb --axles 1.586,-1.149 --wheel 0.2875
 */
export const profile: CarProfile = {
  width: 1.89,
  axles: [1.586, -1.149],
  wheel: 0.2875,
  outline: [
    -2.149, 0.685, -1.979, 0.665, -1.969, 0.035, -1.479, 0.035, -1.459, 0.395,
    -1.369, 0.535, -1.199, 0.615, -1.029, 0.595, -0.879, 0.475, -0.829, 0.355,
    -0.819, 0.035, 1.251, 0.035, 1.281, 0.405, 1.391, 0.555, 1.531, 0.615,
    1.711, 0.595, 1.841, 0.495, 1.911, 0.325, 1.921, 0.055, 2.411, 0.075, 2.451,
    0.195, 2.431, 0.315, 2.281, 0.495, 2.021, 0.625, 1.221, 0.705, 0.151, 0.685,
    0.131, 1.055, 0.041, 1.155, -0.149, 1.165, -0.299, 1.105, -0.629, 0.805,
    -1.109, 0.755, -1.579, 0.645, -1.629, 1.025, -1.869, 1.135, -2.149, 1.165,
  ],
  glass: [],
  lamps: { front: [0.7, 0.82, 0.42, 0.54], rear: [0.56, 0.64, 0.28, 0.38] },
};
