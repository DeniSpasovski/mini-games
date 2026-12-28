import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from '@rstest/core';
import {
  Triangle,
  Vector3,
  type BufferGeometry,
  type Group,
  type Matrix4,
  type Mesh,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ALL_CARS } from '../../src/games/rally/cars';
import type { CarDef } from '../../src/games/rally/cars/shared/types';
import { NEAR } from '../../src/games/rally/game/camera-rig';

/**
 * The hood and bumper cameras sit outside each car's body (`cameras` in its CarDef, model space). One shared point
 * had them inside the cabin, under the bonnet or in the bumper on most cars.
 */

function addTriangles(out: Triangle[], g: BufferGeometry, m?: Matrix4): void {
  const pos = g.getAttribute('position');
  const idx = g.index;
  const n = idx ? idx.count : pos.count;
  const at = (i: number) => {
    const v = new Vector3().fromBufferAttribute(pos, idx ? idx.getX(i) : i);
    return m ? v.applyMatrix4(m) : v;
  };
  for (let i = 0; i < n; i += 3)
    out.push(new Triangle(at(i), at(i + 1), at(i + 2)));
}

/**
 * The shipped body's triangles in model space: the car's GLB (all authored there, `autoFit: false`), else the
 * hand-built body.
 */
async function bodyTriangles(car: CarDef): Promise<Triangle[]> {
  const out: Triangle[] = [];
  const file = `public/models/cars/${car.model.gltf?.file}`;
  if (!car.model.gltf || !existsSync(file)) {
    const b = car.model.custom!.build(car);
    for (const g of [b.paint, ...Object.values(b.parts)]) addTriangles(out, g);
    return out;
  }
  const buf = readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
  const scene = await new Promise<Group>((resolve, reject) =>
    new GLTFLoader().parse(
      ab as ArrayBuffer,
      '',
      (g) => resolve(g.scene),
      reject,
    ),
  );
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh) addTriangles(out, mesh.geometry, mesh.matrixWorld);
  });
  return out;
}

describe.each(ALL_CARS.map((c) => [c.id, c] as const))('%s', (_, car) => {
  test('the hood and bumper cameras are clear of the body', async () => {
    const tris = await bodyTriangles(car);
    const [y, z] = car.cameras.hood;
    const eye = new Vector3(0, y, z);
    const p = new Vector3();
    let near = Infinity;
    let topAhead = 0;
    let nose = 0;
    for (const t of tris) {
      near = Math.min(near, t.closestPointToPoint(eye, p).distanceTo(eye));
      for (const v of [t.a, t.b, t.c]) {
        // Between the mirrors: nothing ahead of the hood camera reaches up to it (roof, screen rail, scuttle).
        if (Math.abs(v.x) < 0.55 && v.z > z) topAhead = Math.max(topAhead, v.y);
        nose = Math.max(nose, v.z);
      }
    }
    expect(near).toBeGreaterThan(NEAR.car);
    expect(y - topAhead).toBeGreaterThan(0.06);
    expect(car.cameras.bumper[1]).toBeGreaterThan(nose);
    expect(car.cameras.bumper[1]).toBeLessThan(nose + 0.08);
  });
});
