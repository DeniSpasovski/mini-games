import { describe, expect, it } from '@rstest/core';
import {
  Box3,
  BoxGeometry,
  CanvasTexture,
  Group,
  InstancedBufferAttribute,
  Matrix4,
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
  joinPieceGeometry,
  kindOfCorners,
  KindsMesh,
  type Piece,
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

  it('keeps every corner, normal and finish where it was', () => {
    const { root, a, b } = car();
    a.material.color.setRGB(0.2, 0.4, 0.6);
    a.material.envMapIntensity = 1.4;
    b.material.roughness = 0.3;
    b.material.metalness = 0.9;
    const g = joinGeometry(root, [a, b], true);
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
    const look = g.getAttribute('look');
    expect(look.getY(0)).toBeCloseTo(0.4, 4);
    expect(look.getW(0) * 4).toBeCloseTo(1.4, 3);
    expect(look.getX(last)).toBe(1);
    const finish = g.getAttribute('finish');
    expect(finish.getX(0)).toBe(1);
    expect(finish.getX(last)).toBeCloseTo(0.3, 4);
    expect(finish.getY(last)).toBeCloseTo(0.9, 4);
  });

  it('knows which thing each corner of a set belongs to', () => {
    const m = new MeshStandardMaterial();
    const plane = new PlaneGeometry();
    // (a corner no triangle uses)
    plane.setIndex([0, 1, 3]);
    const kinds: Piece[][] = [
      [
        [new BoxGeometry(), m],
        [plane, m],
      ],
      [[new BoxGeometry(9, 9, 9), m]],
    ];
    const g = joinPieceGeometry(kinds.flat());
    const ids = kindOfCorners(kinds);
    const place = g.getAttribute('position');
    expect(ids.count).toBe(place.count);
    for (let i = 0; i < ids.count; i++)
      expect(ids.getX(i)).toBe(Math.abs(place.getX(i)) > 1 ? 1 : 0);
  });

  it('is as big as the things its copies show', () => {
    const m = new MeshStandardMaterial();
    const kinds: Piece[][] = [
      [[new BoxGeometry(0.2, 0.2, 0.2), m]],
      [[new BoxGeometry(2, 2, 2), m]],
    ];
    const g = joinPieceGeometry(kinds.flat());
    g.setAttribute(
      'instVariant',
      new InstancedBufferAttribute(new Float32Array([0, 1, 1]), 1),
    );
    const mesh = new KindsMesh(g, m, 3, kinds);
    mesh.setMatrixAt(0, new Matrix4().makeTranslation(3, 0, 0));
    mesh.setMatrixAt(1, new Matrix4().makeScale(0.1, 0.1, 0.1));
    mesh.count = 2; // (the third is not drawn)
    const box = new Box3().setFromObject(mesh);
    expect(box.min.x).toBeCloseTo(-0.1);
    expect(box.max.x).toBeCloseTo(3.1);
    expect(box.max.y).toBeCloseTo(0.1);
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
