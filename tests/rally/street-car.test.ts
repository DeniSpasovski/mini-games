import { oldTractor } from '../../src/games/rally/assets/builders/old-tractor-model';
import { beforeAll, describe, expect, rs, test } from '@rstest/core';
import { Texture } from 'three';
import { STREET_CAR_COUNT } from '../../src/games/rally/assets/builders/street-car-models';
import {
  ambulance,
  ambulanceUs,
  fireTruck,
  fireTruckMk,
  policeCar,
  STREET_CAR_FIXED,
  STREET_CAR_MIX,
  streetCar,
  taxi,
} from '../../src/games/rally/assets/builders/vehicles';
import { loadVehicles } from '../../src/games/rally/assets/builders/vehicle-data';
import { getAssetMeta } from '../../src/games/rally/assets/catalog';

// Materials draw their textures on a canvas (no DOM here).
rs.mock('../../src/games/rally/engine/textures', () => ({
  getTexture: () => new Texture(),
}));

beforeAll(() => loadVehicles('ambulance', 'fire', 'us', 'tractor'));

/**
 * City-map street cars are the pack models with their own triangles (assets/builders/street-car-models.ts): a full model
 * up close, ~2k triangles at LOD 1 and ~1k far away, since a city map parks hundreds of them.
 */
const tris = (b: ReturnType<typeof streetCar>) =>
  b.parts.reduce(
    (n, p) => n + p.geometry.getAttribute('position').count / 3,
    0,
  );

describe('street cars', () => {
  test.each(
    Array.from({ length: getAssetMeta('street_car').variants }, (_, i) => i),
  )('variant %i: one part, within budget', (variant) => {
    const near = streetCar({ seed: 1, variant, lod: 0 });
    const mid = streetCar({ seed: 1, variant, lod: 1 });
    const far = streetCar({ seed: 1, variant, lod: 2 });
    expect(near.parts.length).toBe(1);
    // The model plus its rounded wheels (wheel-rounding.ts).
    expect(tris(near)).toBeLessThan(9000);
    expect(tris(near)).toBeGreaterThan(3000);
    expect(tris(mid)).toBeLessThan(2500);
    expect(tris(far)).toBeLessThan(1500);
  });

  test('variants: the models, then the cars a map places (white hatch, dark sedan, white minivan, red hatch)', () => {
    expect(STREET_CAR_COUNT).toBe(10);
    expect(STREET_CAR_FIXED).toBe(10);
    expect(getAssetMeta('street_car').variants).toBe(STREET_CAR_COUNT + 4);
    expect(Math.max(...STREET_CAR_MIX)).toBeLessThan(STREET_CAR_COUNT);
    expect(Math.min(...STREET_CAR_MIX)).toBeGreaterThanOrEqual(0);
  });

  test('fire engines: their own models, one part, a few thousand triangles at LOD 1', () => {
    for (const [b, id, near] of [
      [fireTruck, 'fire_truck', 25000],
      [fireTruckMk, 'fire_truck_mk', 13000],
    ] as const) {
      const lod0 = b({ seed: 1, variant: 0, lod: 0 });
      expect(lod0.parts.length, id).toBe(1);
      expect(lod0.parts[0].geometry.getAttribute('uv'), id).toBeDefined();
      expect(lod0.parts[0].geometry.getAttribute('color'), id).toBeUndefined();
      expect(tris(lod0), id).toBeLessThan(near);
      expect(tris(lod0), id).toBeGreaterThan(8000);
      expect(tris(b({ seed: 1, variant: 0, lod: 1 })), id).toBeLessThan(4600);
      expect(tris(b({ seed: 1, variant: 0, lod: 2 })), id).toBeLessThan(3700);
    }
  });

  test('fire engines face +X, stand on the ground and have their real size', () => {
    for (const [b, id, length] of [
      [fireTruck, 'fire_truck', 9],
      [fireTruckMk, 'fire_truck_mk', 8],
    ] as const) {
      const g = b({ seed: 1, variant: 0, lod: 1 }).parts[0].geometry;
      g.computeBoundingBox();
      const box = g.boundingBox!;
      expect(box.min.y, id).toBeCloseTo(0, 1);
      expect(box.max.x - box.min.x, id).toBeCloseTo(length, 0);
      expect(box.max.z - box.min.z, id).toBeLessThan(3);
      expect(box.max.y, id).toBeLessThan(3.5);
      // The cab (low, nose) is at +X, the ladder and the bodywork behind: the highest points sit behind the middle.
      const pos = g.getAttribute('position');
      let topX = 0;
      let top = 0;
      for (let i = 0; i < pos.count; i++)
        if (pos.getY(i) > top) {
          top = pos.getY(i);
          topX = pos.getX(i);
        }
      expect(topX, id).toBeLessThan(2);
    }
  });

  test('old tractor: one light part facing +X, its real size', () => {
    const [near, mid, far] = [0, 1, 2].map((lod) =>
      oldTractor({ seed: 1, variant: 0, lod }),
    );
    expect(near.parts.length).toBe(1);
    expect(tris(near)).toBeLessThan(12000);
    expect(tris(mid)).toBeLessThan(6000);
    expect(tris(far)).toBeLessThan(3000);
    const g = near.parts[0].geometry;
    g.computeBoundingBox();
    const box = g.boundingBox!;
    expect(box.min.y).toBeCloseTo(0, 1);
    expect(box.max.x - box.min.x).toBeCloseTo(2.9, 1);
    expect(box.max.z - box.min.z).toBeCloseTo(1.6, 1);
    // The big wheels are at the back: the tyres' tops there are the widest points above 1 m.
    const pos = g.getAttribute('position');
    let x = 0;
    let n = 0;
    for (let i = 0; i < pos.count; i++)
      if (pos.getY(i) > 1 && Math.abs(pos.getZ(i)) > 0.5) {
        x += pos.getX(i);
        n++;
      }
    expect(x / n).toBeLessThan(-0.4);
  });

  test('taxi: the model plus its add-ons', () => {
    const near = taxi({ seed: 1, variant: 0, lod: 0 });
    // The taxi's lit roof sign is a part of its own.
    expect(near.parts.length).toBe(3);
    expect(tris(near)).toBeLessThan(9500);
    expect(taxi({ seed: 1, variant: 0, lod: 2 }).parts.length).toBe(1);
  });

  test('police car and ambulances: their own models, one part, real size, facing +X', () => {
    for (const [b, id, length, height, near, mid, far] of [
      [policeCar, 'police_car', 5.2, 1.9, 10500, 3500, 1500],
      [ambulanceUs, 'ambulance_us', 6.9, 2.6, 11000, 3500, 1500],
      [ambulance, 'ambulance', 5.15, 2.4, 35000, 12000, 2600],
    ] as const) {
      const lod0 = b({ seed: 1, variant: 0, lod: 0 });
      expect(lod0.parts.length, id).toBe(1);
      const g = lod0.parts[0].geometry;
      expect(g.getAttribute('uv'), id).toBeDefined();
      expect(g.getAttribute('color'), id).toBeUndefined();
      expect(tris(lod0), id).toBeGreaterThan(8000);
      expect(tris(lod0), id).toBeLessThan(near);
      expect(tris(b({ seed: 1, variant: 0, lod: 1 })), id).toBeLessThan(mid);
      expect(tris(b({ seed: 1, variant: 0, lod: 2 })), id).toBeLessThan(far);
      g.computeBoundingBox();
      const box = g.boundingBox!;
      expect(box.min.y, id).toBeCloseTo(0, 1);
      expect(box.max.y, id).toBeCloseTo(height, 0);
      expect(box.max.x - box.min.x, id).toBeCloseTo(length, 0);
      expect(box.max.z - box.min.z, id).toBeLessThan(2.7); // mirrors included
    }
  });
});
