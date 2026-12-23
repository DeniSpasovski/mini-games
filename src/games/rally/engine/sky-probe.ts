import {
  Box3,
  Color,
  Data3DTexture,
  Light,
  SphericalHarmonics3,
  Vector3,
  type WebGLCubeRenderTarget,
  type WebGLRenderer,
} from 'three';
import { rayIndex } from '../world/sky-bake';
import { gpuBackend, isGpu } from './gpu/switch';
import { readPixels } from './gpu/transfer';

/**
 * The daylight sky as one spherical harmonics probe for every lit material. three.js r188 stopped lighting with
 * `LightProbe`; its replacement, a probe grid, looks a 3D texture up seven times per pixel and only inside a box. This one
 * registers as a grid, so three recompiles the lit programs when it enters or leaves the scene, and world-shading.ts
 * puts nine uniforms (`wsProbe`) where the grid lookup would be: nothing here but the flag is ever read by a shader. What
 * changes from place to place comes on top (world/sky-grid.ts).
 */
export class SkyProbe extends Light {
  readonly isLightProbeGrid = true;
  readonly texture = new Data3DTexture();
  readonly boundingBox = new Box3();
  readonly resolution = new Vector3(1, 1, 1);
  readonly priority = 0;
  readonly sh = new SphericalHarmonics3();

  constructor() {
    super(0xffffff, 0);
  }
}

/** The light of a cube render target (8-bit linear) as spherical harmonics (three's r187 `LightProbeGenerator`). */
export async function cubeHarmonics(
  renderer: WebGLRenderer,
  cube: WebGLCubeRenderTarget,
  /** Also filled with the mean light along each of the sky grid's rays (world/sky-bake.ts `rayIndex`), RGB. */
  rays?: Float32Array,
): Promise<SphericalHarmonics3> {
  const size = cube.width;
  const data = new Uint8Array(size * size * 4);
  const sh = new SphericalHarmonics3();
  const basis = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const dir = new Vector3();
  const color = new Color();
  let total = 0;
  const hits = rays && new Float32Array(rays.length / 3);
  rays?.fill(0);
  const gpu = gpuBackend()?.canCompute(renderer) ?? false;
  for (let face = 0; face < 6; face++) {
    await (isGpu(renderer)
      ? readPixels(renderer, cube, 0, 0, size, size, data, face)
      : renderer.readRenderTargetPixelsAsync(
          cube,
          0,
          0,
          size,
          size,
          data,
          face,
        ));
    for (let i = 0; i < size * size; i++) {
      // WebGL's cube faces are mirrored in x.
      const u = (((i % size) + 0.5) * 2) / size - 1;
      const v = 1 - ((Math.floor(i / size) + 0.5) * 2) / size;
      if (gpu) {
        // (WebGPU's cube cameras look down the other end of x, upside down)
        if (face === 0) dir.set(-1, -v, -u);
        else if (face === 1) dir.set(1, -v, u);
        else if (face === 2) dir.set(-u, 1, v);
        else if (face === 3) dir.set(-u, -1, -v);
        else if (face === 4) dir.set(-u, -v, 1);
        else dir.set(u, -v, -1);
      } else if (face === 0) dir.set(1, v, -u);
      else if (face === 1) dir.set(-1, v, u);
      else if (face === 2) dir.set(u, 1, -v);
      else if (face === 3) dir.set(u, -1, v);
      else if (face === 4) dir.set(u, v, 1);
      else dir.set(-u, v, -1);
      const d2 = dir.lengthSq();
      const weight = 4 / (Math.sqrt(d2) * d2);
      total += weight;
      SphericalHarmonics3.getBasisAt(dir.normalize(), basis);
      color.setRGB(
        data[i * 4] / 255,
        data[i * 4 + 1] / 255,
        data[i * 4 + 2] / 255,
      );
      if (rays && hits) {
        const r = rayIndex(dir.x, dir.y, dir.z);
        hits[r] += weight;
        rays[r * 3] += color.r * weight;
        rays[r * 3 + 1] += color.g * weight;
        rays[r * 3 + 2] += color.b * weight;
      }
      for (let j = 0; j < 9; j++) {
        const c = sh.coefficients[j];
        c.x += basis[j] * color.r * weight;
        c.y += basis[j] * color.g * weight;
        c.z += basis[j] * color.b * weight;
      }
    }
  }
  if (rays && hits)
    for (let k = 0; k < rays.length; k++)
      rays[k] /= Math.max(1e-6, hits[Math.floor(k / 3)]);
  return sh.scale((4 * Math.PI) / total);
}
