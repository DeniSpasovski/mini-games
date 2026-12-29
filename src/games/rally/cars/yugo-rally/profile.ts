import type { CarProfile } from '../shared/types';

/**
 * Boxy profile (cars/shared/profile-body.ts): the fallback body when the GLB can't load and the street car of the
 * city maps. Baked from the GLB - do not edit by hand:
 *   node scripts/car-model/side-profile.mjs public/models/cars/yugo_rally.glb --axles 0.9,-1.25 --wheel 0.29
 */
export const profile: CarProfile = {
  width: 1.69,
  axles: [0.9, -1.25],
  wheel: 0.29,
  outline: [
    -1.879, 0.215, -1.639, 0.205, -1.599, 0.165, -1.519, 0.485, -1.359, 0.605,
    -1.179, 0.615, -0.969, 0.465, -0.919, 0.165, 0.561, 0.155, 0.631, 0.485,
    0.791, 0.605, 0.971, 0.615, 1.181, 0.465, 1.231, 0.165, 1.551, 0.165, 1.561,
    0.475, 1.521, 0.485, 1.511, 0.715, 1.471, 0.765, 0.581, 0.905, 0.091, 1.305,
    -0.139, 1.355, -1.369, 1.325, -1.749, 0.905, -1.809, 0.785, -1.819, 0.485,
    -1.879, 0.475,
  ],
  glass: [
    -1.779, 0.825, -1.709, 0.825, -1.679, 0.855, 0.351, 0.835, 0.361, 0.865,
    0.581, 0.885, 0.581, 0.935, 0.141, 1.295, 0.021, 1.305, 0.011, 1.275,
    -0.989, 1.275, -1.209, 1.265, -1.229, 1.235, -1.479, 1.235, -1.779, 0.875,
  ],
  lamps: { front: [0.507, 0.727, 0.496, 0.62], rear: [0.36, 0.68, 0.48, 0.68] },
};
