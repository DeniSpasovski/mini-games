import { describe, expect, it } from '@rstest/core';
import {
  BoxGeometry,
  SphereGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from 'three';
import {
  castSolid,
  coarse,
} from '../../src/games/rally/cars/shared/car-shadow';
import { SHADOW_ONLY_LAYER } from '../../src/games/rally/engine/layers';
import { worldUniforms } from '../../src/games/rally/engine/world-shading';

describe('a car body casts as one solid', () => {
  const part = (name: string) => {
    const m = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    m.userData.partName = name;
    m.castShadow = true;
    return m;
  };

  it('casts panels with both faces and windows from along the sun', () => {
    const car = new Group();
    const body = part('body');
    const glass = part('glass');
    glass.position.set(0, 1, -1);
    car.add(body, glass);
    car.position.set(10, 0, 5);
    castSolid(car);
    expect(body.material.shadowSide).toBe(DoubleSide);
    expect(glass.castShadow).toBe(false);

    const window = glass.children[0] as Mesh;
    expect(window.castShadow).toBe(true);
    expect(window.layers.mask).toBe(1 << SHADOW_ONLY_LAYER);

    const sun = worldUniforms.wsSunDir.value.set(0.6, 0.8, 0);
    // (twice: the shift does not add up over frames)
    car.updateMatrixWorld();
    car.updateMatrixWorld();
    const at = new Vector3().setFromMatrixPosition(window.matrixWorld);
    const from = new Vector3().setFromMatrixPosition(glass.matrixWorld);
    expect(at.distanceTo(from)).toBeCloseTo(0.6);
    expect(from.sub(at).normalize().dot(sun)).toBeCloseTo(1);
  });
});

describe('its shadow on a coarse shadow map', () => {
  it('keeps the outline at a fraction of the triangles', () => {
    const fine = new SphereGeometry(1, 128, 64);
    const less = coarse(fine, 0.1);
    expect(less.index!.count).toBeLessThan(fine.index!.count / 4);
    fine.computeBoundingBox();
    less.computeBoundingBox();
    for (const side of ['min', 'max'] as const)
      expect(
        less.boundingBox![side].distanceTo(fine.boundingBox![side]),
      ).toBeLessThan(0.05);
  });

  it('draws a doubled panel once', () => {
    const one = new BoxGeometry();
    const two = one.clone();
    two.setIndex([...one.index!.array, ...one.index!.array]);
    expect(coarse(two, 0.03).index!.count).toBe(36);
  });
});
