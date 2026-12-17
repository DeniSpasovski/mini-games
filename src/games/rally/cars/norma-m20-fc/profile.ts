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
    -2.129, 0.725, -1.969, 0.725, -1.949, 0.035, -1.629, 0.035, -1.619, 0.135,
    -1.579, 0.135, -1.489, 0.115, -1.479, 0.035, -1.459, 0.395, -1.369, 0.535,
    -1.199, 0.615, -1.029, 0.595, -0.879, 0.475, -0.829, 0.355, -0.819, 0.035,
    1.251, 0.035, 1.281, 0.405, 1.391, 0.555, 1.531, 0.615, 1.711, 0.595, 1.841,
    0.495, 1.911, 0.325, 1.921, 0.055, 2.411, 0.075, 2.451, 0.195, 2.431, 0.315,
    2.291, 0.485, 2.061, 0.615, 1.261, 0.695, 0.151, 0.685, 0.091, 1.055,
    -0.029, 1.155, -0.239, 1.095, -0.459, 0.895, -0.769, 0.715, -1.599, 0.565,
    -1.659, 0.565, -1.699, 1.035, -2.149, 1.075,
  ],
  glass: [],
  lamps: { front: [0.7, 0.82, 0.42, 0.54], rear: [0.56, 0.64, 0.28, 0.38] },
};
