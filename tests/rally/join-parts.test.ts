import { describe, expect, it } from '@rstest/core';
import {
  BoxGeometry,
  CanvasTexture,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { castSolid } from '../../src/games/rally/cars/shared/car-shadow';
import {
  fixedMeshes,
  isPlain,
  joinGeometry,
} from '../../src/games/rally/cars/shared/join-parts';
import { SHADOW_ONLY_LAYER } from '../../src/games/rally/engine/layers';

/** The corners a mesh draws, triangle by triangle, in `root`'s space. */
function corners(g: BufferGeometry, m?: Mesh, root?: Group): Vector3[] {
  const out: Vector3[] = [];
  const n = g.index ? g.index.count : g.getAttribute('position').count;
  for (let i = 0; i < n; i++) {
    const v = new Vector3().fromBufferAttribute(
      g.getAttribute('position'),
      g.index ? g.index.getX(i) : i,
    );
    out.push(m ? root!.worldToLocal(m.localToWorld(v)) : v);
  }
  return out;
}

describe('the parts of a car body joined', () => {
  const car = () => {
    const root = new Group();
    root.position.set(4, 1, -2);
    const a = new Mesh(new BoxGeometry(2, 1, 4), new MeshStandardMaterial());
    const b = new Mesh(
      new PlaneGeometry().toNonIndexed(),
      new MeshStandardMaterial(),
    );
    b.position.set(0.5, 2, 0);
    b.rotation.x = 0.7;
    const wheel = new Group();
    wheel.userData.moves = true;
    const rim = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    wheel.add(rim);
    root.add(a, b, wheel);
    for (const m of [a, b, rim]) m.castShadow = true;
    root.updateMatrixWorld(true);
    return { root, a, b, rim };
  };

  it('keeps every corner, normal and part number where it was', () => {
    const { root, a, b } = car();
    const g = joinGeometry(root, [a, b], (m) => (m === a ? 0 : 1));
    const want = [
      ...corners(a.geometry, a, root),
      ...corners(b.geometry, b, root),
    ];
    const got = corners(g);
    expect(got.length).toBe(want.length);
    got.forEach((v, i) => expect(v.distanceTo(want[i])).toBeLessThan(1e-5));
    const last = g.getAttribute('position').count - 1;
    const n = new Vector3().fromBufferAttribute(g.getAttribute('normal'), last);
    expect(n.y).toBeCloseTo(-Math.sin(0.7));
    expect(n.z).toBeCloseTo(Math.cos(0.7));
    expect(g.getAttribute('part').getX(0)).toBe(0);
    expect(g.getAttribute('part').getX(last)).toBe(1);
  });

  it('casts as one mesh, what moves on its own', () => {
    const { root, a, b, rim } = car();
    expect(fixedMeshes(root)).toEqual([a, b]);
    castSolid(root);
    expect([a, b, rim].map((m) => m.castShadow)).toEqual([false, false, true]);
    const solid = root.children.find((o) => o.name === 'body shadow') as Mesh;
    expect(solid.layers.mask).toBe(1 << SHADOW_ONLY_LAYER);
    expect(solid.castShadow).toBe(true);
    expect(corners(solid.geometry).length).toBe(36 + 6);
  });

  it('takes only plain finishes', () => {
    expect(isPlain(new MeshStandardMaterial({ color: 0x141516 }))).toBe(true);
    expect(isPlain(new MeshPhysicalMaterial({ clearcoat: 0.6 }))).toBe(true);
    const paint = new MeshPhysicalMaterial();
    paint.userData.carPaint = true;
    for (const m of [
      paint,
      new MeshStandardMaterial({ transparent: true }),
      new MeshStandardMaterial({ emissive: 0x202020 }),
      new MeshStandardMaterial({
        map: new CanvasTexture(document.createElement('canvas')),
      }),
    ])
      expect(isPlain(m)).toBe(false);
  });
});
