import { afterEach, describe, expect, test } from '@rstest/core';
import type { Vector3 } from 'three';
import type {
  LandcoverDef,
  RoadDef,
  ScatterRule,
} from '../../src/games/rally/maps/shared/types';
import type { TerrainSampler } from '../../src/games/rally/world/heightfield';
import { Landcover } from '../../src/games/rally/world/real-data';
import { Road } from '../../src/games/rally/world/road';
import {
  ScatterField,
  type ScatterContext,
} from '../../src/games/rally/world/scatter';
import { tellShaderGrass } from '../../src/games/rally/world/shader-grass';

const flat: TerrainSampler = {
  chunkSize: 64,
  height: () => 0,
  normal: (_x, _z, out: Vector3) => out.set(0, 1, 0),
};

// Along z = 40, far from what the tests look at (z < 0).
const road = new Road(
  {
    points: [
      [-300, 40],
      [0, 40],
      [300, 40],
    ],
    width: 6,
    shoulder: 0.5,
    ditch: 0,
    crown: 0,
    smoothing: 0,
    surface: 'gravel',
  } as RoadDef,
  () => 0,
);

/** Meadow west of x = 0, wood east of it. */
const landcover = () =>
  new Landcover({
    originX: -64,
    originZ: -64,
    cell: 64,
    cols: 2,
    rows: 2,
    rle: btoa(String.fromCharCode(0, 1, 1, 1, 0, 1, 1, 1)),
    zones: [{ cover: 'meadow' }, { cover: 'wood' }],
    splat: {},
  } as LandcoverDef);

const grass = (rule: Partial<ScatterRule>): ScatterRule => ({
  asset: 'tall_grass',
  density: 1500,
  detail: true,
  scale: [1, 1],
  ...rule,
});

/** Tall grass on the meadow, beside the road also in the wood; a bush among it. */
const field = (more: Partial<ScatterContext> = {}) =>
  new ScatterField(
    flat,
    road,
    7,
    [
      grass({ cover: ['meadow', 'wood'], maxRoadDist: 3.5 }),
      grass({ cover: ['meadow'], minRoadDist: 3.5 }),
      { asset: 'bush', cover: ['meadow'], density: 20, scale: [1, 1] },
    ],
    () => true,
    () => false,
    flat,
    { landcover: landcover(), ...more },
  );

afterEach(() => tellShaderGrass(false));

describe('tall grass', () => {
  test('stands as cards on WebGL and as none where the ground draws it', () => {
    const cards = (f: ScatterField) =>
      f.detail(-1, -1).filter((i) => i.asset === 'tall_grass').length;
    tellShaderGrass(false);
    const webgl = field();
    tellShaderGrass(true);
    const webgpu = field();
    expect(cards(webgl)).toBeGreaterThan(1000);
    expect(cards(webgpu)).toBe(0);
    // The other plants stand where they did.
    expect(webgpu.chunk(-1, -1).instances).toEqual(
      webgl.chunk(-1, -1).instances,
    );
    expect(webgl.chunk(-1, -1).instances.length).toBeGreaterThan(3);
  });

  test('gets thin and low towards the end of its cover', () => {
    tellShaderGrass(true);
    const f = field();
    const out = new Float32Array(4);
    /** Mean cover and height (m) of the texels `x` m from the wood. */
    const at = (x: number) => {
      let cover = 0;
      let height = 0;
      let n = 0;
      for (let z = -60; z < -4; z++) {
        f.plantAt(-x, z + 0.5, out);
        if (out[0] <= 0) continue; // a bald spot
        cover += out[0];
        height += out[3] * 2;
        n++;
      }
      return { cover: cover / n, height: height / n };
    };
    const [edge, near, inside] = [at(0.5), at(1.5), at(6.5)];
    expect(edge.height).toBeLessThan(inside.height * 0.65);
    expect(edge.cover).toBeLessThan(inside.cover * 0.8);
    expect(near.height).toBeGreaterThan(edge.height);
    expect(near.height).toBeLessThan(inside.height);
    f.plantAt(1.5, -30.5, out);
    expect(out[0]).toBe(0);
  });

  test('does not grow on the face of a rock cut', () => {
    tellShaderGrass(true);
    // (the verge along the road's edge, z = 37)
    const cover = (f: ScatterField, x: number) => {
      const out = new Float32Array(4);
      let sum = 0;
      for (let k = 0; k < 40; k++) {
        f.plantAt(x - k / 4, 35, out);
        sum += out[0];
      }
      return sum;
    };
    const open = field();
    const cut = field({ cutAt: (x) => (x < -50 ? 1 : 0) });
    expect(cover(open, -53)).toBeGreaterThan(1);
    expect(cover(cut, -53)).toBe(0);
    expect(cover(cut, -5)).toBe(cover(open, -5));
  });
});
