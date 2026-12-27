import { describe, expect, test } from '@rstest/core';
import {
  BufferAttribute,
  BufferGeometry,
  DataUtils,
  Mesh,
  Vector3,
} from 'three';
import {
  GRIDS,
  PlantGround,
  ShaderPlants,
  uniforms,
} from '../../src/games/rally/world/shader-plants';
import type { Grid } from '../../src/games/rally/world/shader-plants';
import type { World } from '../../src/games/rally/world/world';

const KINDS = ['near', 'wide'] as const;
const wrap = (v: number, n: number) => ((v % n) + n) % n;

/** Ground whose tall grass tells its own place (no multiple of a map's side: the same texel must differ a side further). */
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
  const maps = [uniforms.tPlants.value!, uniforms.tPlantsWide.value!];
  const shown = maps.map(
    (m) => new Uint8Array((m.image.data as Uint8Array).length),
  );
  const at = new Vector3(1000, 0, 1000);
  const version = [-1, -1];
  return {
    /** One frame after the camera moved; the texels it sampled. */
    frame(dx = 0, dz = 0): number {
      at.x += dx;
      at.z += dz;
      sampled = 0;
      plants.update(at);
      maps.forEach((m, i) => {
        if (m.version !== version[i]) shown[i].set(m.image.data as Uint8Array);
        version[i] = m.version;
      });
      return sampled;
    },
    /** Texels in reach where the plants drawn are another place's. */
    wrong(): number {
      let n = 0;
      KINDS.forEach((kind, i) => {
        const { texels, texel, reach } = GRIDS[kind];
        const first = (v: number) => Math.ceil((v - reach) / texel) * texel;
        for (let z = first(at.z); z < at.z + reach; z += texel)
          for (let x = first(at.x); x < at.x + reach; x += texel)
            if (
              Math.hypot(x - at.x, z - at.z) <= reach &&
              shown[i][
                (wrap(z / texel, texels) * texels + wrap(x / texel, texels)) * 4
              ] !== cover(x + texel / 2, z + texel / 2)
            )
              n++;
      });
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
      const { near, wide } = GRIDS;
      expect(most).toBeLessThanOrEqual(
        2 * 2 * (4 * near.texels + (4 / wide.texel) * wide.texels),
      );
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

test('ground the terrain worker has not brought yet is not built for the wide map', () => {
  // (a 1 m chunk is 64 m wide, 10-25 ms to build: further out than the near map reaches, the slope comes without it)
  let furthest = 0;
  const at = new Vector3(500, 0, 500);
  const scatter = {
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
    plantAt: (x: number, z: number, out: Float32Array, steep?: unknown) => {
      out.fill(0);
      if (!steep)
        furthest = Math.max(furthest, Math.abs(x - at.x), Math.abs(z - at.z));
    },
  };
  const land = { height: (x: number) => x / 2 };
  const plants = new ShaderPlants({
    map: { environment: {} },
    scatter,
    heightfield: land,
    analytic: land,
  } as unknown as World);
  plants.update(at);
  expect(furthest).toBeGreaterThan(GRIDS.near.reach);
  expect(furthest).toBeLessThanOrEqual(GRIDS.near.texels / 2);
});

describe('the ground under the shader plants', () => {
  const land = (x: number, z: number) =>
    400 + 30 * Math.sin(x / 40) + 0.2 * z + 2 * Math.cos(z / 9);
  /** A ground tile as world/terrain-renderer.ts lays it out: its grid, then the skirt round it. */
  const tile = (x0: number, z0: number, side: number, step: number) => {
    const n = side / step + 1;
    const pos: number[] = [];
    const add = (i: number, j: number, down: number) =>
      pos.push(i * step, land(x0 + i * step, z0 + j * step) - down, j * step);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) add(i, j, 0);
    for (let k = 0; k < 4 * n; k++) add(k % n, 0, 2);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    const m = new Mesh(g);
    m.position.set(x0, 0, z0);
    return m;
  };
  const read = (
    g: PlantGround,
    { texels: n, texel }: Grid,
    x: number,
    z: number,
  ) => {
    const d = g.texture.image.data as Uint16Array;
    const at = wrap(z / texel, n) * n + wrap(x / texel, n);
    return DataUtils.fromHalfFloat(d[at]) + g.base;
  };

  test.each(KINDS)(
    'is the drawn tiles, near and coarse, wherever the camera has gone (%s)',
    (kind) => {
      const grid = GRIDS[kind];
      const { reach } = grid;
      const g = new PlantGround(grid);
      // (tiles that come before and after the first frame)
      for (let z = -256; z < 256; z += 64)
        for (let x = -256; x < 0; x += 64) g.put(tile(x, z, 64, 1));
      g.follow(0, 0, 402);
      for (let z = -256; z < 256; z += 128)
        for (let x = 0; x < 512; x += 128) g.put(tile(x, z, 128, 2));
      for (const [cx, cz, y] of [
        [0, 0, 402],
        [4, 0, 410],
        [8, -4, 440],
        [120, 40, 380],
        [-60, -44, 400],
      ]) {
        g.follow(cx, cz, y);
        let worst = 0;
        for (let z = cz - reach; z < cz + reach; z += 2)
          for (let x = cx - reach; x < cx + reach; x += 2)
            worst = Math.max(worst, Math.abs(read(g, grid, x, z) - land(x, z)));
        // (half floats are exact to 3 cm up to 64 m from the base, and a coarse tile has 2 m between its vertices)
        expect(worst, `at ${cx}, ${cz}`).toBeLessThan(0.1);
      }
    },
  );
});
