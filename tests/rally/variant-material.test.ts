import { expect, test } from '@rstest/core';
import { MeshLambertMaterial, MeshStandardMaterial } from 'three';
import {
  lodFadeMaterial,
  variantMaterial,
} from '../../src/games/rally/engine/materials';

const PLANT = { RALLY_WIND: 0.1, RALLY_FOLIAGE: 0.25, RALLY_GROUND: 1 };

test('a variant copy keeps the wind, leaf light and ground look of its plant', () => {
  for (const base of [new MeshStandardMaterial(), new MeshLambertMaterial()]) {
    base.defines = { ...base.defines, ...PLANT };
    const set = variantMaterial(base);
    expect(set.defines).toMatchObject(base.defines);
    expect(set.defines).not.toBe(base.defines);
    expect(lodFadeMaterial(set).defines).toMatchObject(PLANT);
  }
});
