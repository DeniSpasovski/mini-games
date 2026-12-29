import { readFileSync } from 'node:fs';
import { describe, expect, test } from '@rstest/core';
import {
  CABIN_SWATCHES,
  SWATCH_SLOTS,
  swatchUv,
} from '../../src/games/rally/cars/shared/cabin-swatches';

const CARS = ['bimmer_gt2'];

describe('code-built cabins', () => {
  test('the finishes fit the strip', () => {
    expect(Object.keys(CABIN_SWATCHES).length).toBeLessThanOrEqual(
      SWATCH_SLOTS,
    );
    expect(swatchUv('carbonmatte')).toBeUndefined();
  });

  test.each(CARS)('%s: every cabin vertex points at a finish', (id) => {
    const b = readFileSync(`public/models/cars/${id}.glb`);
    const length = b.readUInt32LE(12);
    const json = JSON.parse(b.toString('utf8', 20, 20 + length));
    const part = json.meshes[0].primitives.find(
      (p: { material: number }) => json.materials[p.material].name === 'cabin',
    );
    const uv = json.accessors[part.attributes.TEXCOORD_0];
    const from =
      28 + length + (json.bufferViews[uv.bufferView].byteOffset ?? 0);
    const used = new Set<number>();
    for (let i = 0; i < uv.count; i++)
      used.add(b.readFloatLE(from + i * 8) * SWATCH_SLOTS - 0.5);
    for (const slot of used) {
      expect(Math.abs(slot - Math.round(slot))).toBeLessThan(1e-3);
      expect(Math.round(slot)).toBeLessThan(Object.keys(CABIN_SWATCHES).length);
    }
  });
});
