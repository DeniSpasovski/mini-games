import type { CarProfile } from '../shared/types';

/**
 * Boxy profile (cars/shared/profile-body.ts): the fallback body when the GLB can't load and the street car of the
 * city maps. Baked from the GLB - do not edit by hand:
 *   node scripts/car-model/side-profile.mjs public/models/cars/norma_m20_fc.glb --axles 1.586,-1.149 --wheel 0.2875
 */
export const profile: CarProfile = {
  width: 1.902,
  axles: [1.586, -1.149],
  wheel: 0.2875,
  outline: [
    -2.106, 0.635, -1.976, 0.595, -1.966, 0.035, -1.486, 0.035, -1.456, 0.405,
    -1.356, 0.545, -1.206, 0.615, -1.026, 0.595, -0.886, 0.485, -0.826, 0.345,
    -0.816, 0.035, 1.254, 0.035, 1.284, 0.415, 1.394, 0.555, 1.534, 0.615,
    1.704, 0.595, 1.864, 0.465, 1.914, 0.065, 2.554, 0.075, 2.484, 0.355, 2.204,
    0.575, 1.174, 0.715, 0.834, 0.725, 0.824, 0.675, 0.774, 0.675, 0.204, 0.735,
    0.194, 0.885, 0.084, 0.895, 0.014, 1.085, -0.266, 1.045, -0.556, 0.805,
    -1.236, 0.715, -1.276, 0.655, -1.526, 0.615, -1.586, 0.675, -1.646, 0.945,
    -1.806, 0.955, -1.856, 0.895, -2.106, 0.915,
  ],
  glass: [],
  lamps: { front: [0.62, 0.76, 0.42, 0.54], rear: [0.56, 0.64, 0.28, 0.38] },
};
