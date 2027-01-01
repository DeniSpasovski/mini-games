import { expect, test } from '@rstest/core';
import { DirectionalLight, Vector3, Vector4 } from 'three';
import { between } from '../../src/games/rally/engine/gpu/car-shadow';

const light = (at: Vector3, sun: Vector3, half: number, away: number) => {
  const l = new DirectionalLight();
  l.target.position.copy(at);
  l.position.copy(at).addScaledVector(sun, away);
  const cam = l.shadow.camera;
  cam.left = cam.bottom = -half;
  cam.right = cam.top = half;
  cam.near = 0;
  cam.far = away * 2;
  cam.updateProjectionMatrix();
  l.updateMatrixWorld();
  l.target.updateMatrixWorld();
  l.shadow.updateMatrices(l);
  return l.shadow.matrix;
};

// Every shader finds its place in the car's shadow map from the one it has in the sun's.
test('a place in the sun map is the same place in the car map', () => {
  const sun = new Vector3(0.4, 0.5, -0.7).normalize();
  const wide = light(new Vector3(40, 3, -12), sun, 110, 300);
  const car = light(new Vector3(12, 1, 5), sun, 2.6, 10);
  const stretch = new Vector4(0, 0, 0, 7);
  const shift = new Vector4(0, 0, 0, 7);
  between(wide, car, stretch, shift);
  for (const p of [
    new Vector3(12, 1, 5),
    new Vector3(13, 0, 6.5),
    new Vector3(8, -2, 9),
  ]) {
    const from = p.clone().applyMatrix4(wide);
    const to = p.clone().applyMatrix4(car);
    // (down the map, as the shaders count)
    expect(from.x * stretch.x + shift.x).toBeCloseTo(to.x, 4);
    expect((1 - from.y) * stretch.y + shift.y).toBeCloseTo(1 - to.y, 4);
    expect(from.z * stretch.z + shift.z).toBeCloseTo(to.z, 4);
  }
  expect([stretch.w, shift.w]).toEqual([7, 7]);
});
