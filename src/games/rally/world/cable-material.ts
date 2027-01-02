import { LineBasicMaterial } from 'three';
import { gpuMaterial } from '../engine/gpu/switch';
import { addWorldUniforms } from '../engine/world-shading';

/** Metres from the eye at which a cable starts to thin out: nearer, its one-pixel line is about as wide as the cable. */
const FULL = 80;

/**
 * Overhead cables (power lines, catenary). A line is one pixel wide however far it is, a real cable far less than that: it
 * lets the sky through as 1 / distance. At full strength the lines of a far valley joined into a black band on the horizon.
 */
export function cableMaterial(color: string): LineBasicMaterial {
  const m = new LineBasicMaterial({
    color,
    transparent: true,
    depthWrite: false,
  });
  gpuMaterial(m, 'cable', { full: FULL });
  m.onBeforeCompile = (shader) => {
    addWorldUniforms(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vAway;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvAway = length( mvPosition.xyz );',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAway;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>\ndiffuseColor.a *= min( ${FULL.toFixed(1)} / vAway, 1.0 );`,
      );
  };
  m.customProgramCacheKey = () => 'cable';
  return m;
}
