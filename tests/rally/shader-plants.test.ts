import { describe, expect, test } from '@rstest/core';
import { Vector3 } from 'three';
import {
  ShaderPlants,
  uniforms,
} from '../../src/games/rally/world/shader-plants';
import type { World } from '../../src/games/rally/world/world';

/** The map's side and how far from the camera plants are drawn (m). */
const SIZE = 256;
const FAR = 108;

/** Ground whose tall grass tells its own place (no multiple of the map's side: the same texel must differ a side further). */
const cover = (x: number, z: number) =>
  (((Math.floor(x) * 73856093) ^ (Math.floor(z) * 19349663)) >>> 0) % 251;

/** The plants of such a ground, as the graphics card has them, following a camera. */
function camera() {
  let sampled = 0;
  const world = {
    map: { environment: {} },
    scatter: {
      plantRules: [
        {
          rule: {
            asset: 'tall_grass',
            density: 100,
            detail: true,
            scale: [1, 1],
          },
          kind: 'tall',
        },
      ],
      plantAt(x: number, z: number, out: Float32Array) {
        sampled++;
        out.fill(0);
        out[0] = cover(x, z) / 255;
      },
    },
    heightfield: { height: () => 0 },
  };
  const plants = new ShaderPlants(world as unknown as World);
  const map = uniforms.tPlants.value!;
  const shown = new Uint8Array(SIZE * SIZE * 4);
  const at = new Vector3(1000, 0, 1000);
  let version = -1;
  const wrap = (v: number) => ((v % SIZE) + SIZE) % SIZE;
  return {
    /** One frame after the camera moved; the texels it sampled. */
    frame(dx = 0, dz = 0): number {
      at.x += dx;
      at.z += dz;
      sampled = 0;
      plants.update(at);
      if (map.version !== version) shown.set(map.image.data as Uint8Array);
      version = map.version;
      return sampled;
    },
    /** Square metres where the plants drawn are another place's. */
    wrong(): number {
      let n = 0;
      for (let z = Math.ceil(at.z - FAR); z < at.z + FAR; z++)
        for (let x = Math.ceil(at.x - FAR); x < at.x + FAR; x++)
          if (
            Math.hypot(x - at.x, z - at.z) <= FAR &&
            shown[(wrap(z) * SIZE + wrap(x)) * 4] !== cover(x, z)
          )
            n++;
      return n;
    },
  };
}

describe('the map of the shader plants', () => {
  // (a replay runs at up to twice the speed)
  test.each([
    [90, 60, 45],
    [200, 60, 45],
    [200, 60, 0],
    [110, 30, 45],
    [130, 30, 0],
    [240, 30, 45],
    [480, 60, 30],
    [150, 144, 45],
  ])(
    'is right all round at %i km/h and %i fps, heading %i',
    (kmh, fps, deg) => {
      const c = camera();
      c.frame();
      expect(c.wrong()).toBe(0);
      const step = kmh / 3.6 / fps;
      const a = (deg * Math.PI) / 180;
      let most = 0;
      for (let i = 0; i < 6 * fps; i++) {
        most = Math.max(most, c.frame(step * Math.cos(a), step * Math.sin(a)));
        if (i % 5 === 0) expect(c.wrong()).toBe(0);
      }
      // One frame never samples more than the ground of two steps.
      expect(most).toBeLessThanOrEqual(2 * 2 * 4 * SIZE);
    },
  );

  test('is right at once after a jump, and spread over frames at an ordinary speed', () => {
    const c = camera();
    c.frame();
    for (const d of [5, 17, 60, 300, -40]) {
      c.frame(d, -d / 2);
      expect(c.wrong(), `after ${d} m`).toBe(0);
    }
    c.frame();
    let most = 0;
    for (let i = 0; i < 300; i++) most = Math.max(most, c.frame(0.5));
    expect(most).toBeLessThanOrEqual(300);
  });
});
