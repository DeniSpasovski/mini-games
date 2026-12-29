import { gpuBackend } from './gpu/switch';
import { loadQuality } from './quality';
import { urlParam } from './url-param';

/**
 * `?earth=march`: ground with real depth near the camera (engine/gpu/earth.ts). A trial: WebGPU on High only, off
 * unless the address asks for it.
 */
export const earthMarch = (): boolean =>
  urlParam('earth') === 'march' &&
  !!gpuBackend() &&
  loadQuality().name === 'high';

/** Layers of the ground's normal array that hold heights then (scripts/ground/bake-height.py), after the normals. */
export const EARTH_LAYER = { gravel: 12, soil: 13 } as const;
/** The widest cone in them (m per full height). */
export const EARTH_CONE = 0.25;
