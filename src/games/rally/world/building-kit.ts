import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  MeshStandardMaterial,
} from 'three';
import { farShadowCaster } from './far-shadow';

/** Growing vertex buffers and the few shapes the building meshes are made of (building-mesh.ts, period-building.ts). */

export interface Acc {
  pos: number[];
  nor: number[];
  col: number[];
  uv: number[];
  idx: number[];
}
export const newAcc = (): Acc => ({
  pos: [],
  nor: [],
  col: [],
  uv: [],
  idx: [],
});

const _c = new Color();
export function rgb(hex: string, k = 1): [number, number, number] {
  _c.set(hex);
  return [_c.r * k, _c.g * k, _c.b * k];
}

export function tri(
  a: Acc,
  p: [number, number, number][],
  n: [number, number, number],
  c: [number, number, number][],
  uv?: [number, number][],
): void {
  const v0 = a.pos.length / 3;
  p.forEach((q, i) => {
    a.pos.push(...q);
    a.nor.push(...n);
    a.col.push(...c[i]);
    a.uv.push(...(uv ? uv[i] : [0, 0]));
  });
  for (let i = 0; i < p.length - 2; i++) a.idx.push(v0, v0 + i + 1, v0 + i + 2);
}

/** Quad/polygon `p` wound so its front faces along `n` (roof undersides and edges). */
export function face(
  a: Acc,
  p: [number, number, number][],
  n: [number, number, number],
  c: [number, number, number],
): void {
  const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
  const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
  const cx = e1[1] * e2[2] - e1[2] * e2[1];
  const cy = e1[2] * e2[0] - e1[0] * e2[2];
  const cz = e1[0] * e2[1] - e1[1] * e2[0];
  const q = cx * n[0] + cy * n[1] + cz * n[2] < 0 ? [...p].reverse() : p;
  tri(
    a,
    q,
    n,
    q.map(() => c),
  );
}

export function toMesh(
  parts: [Acc, number][],
  mat: MeshStandardMaterial,
  casts = true,
): Mesh {
  let nv = 0;
  let ni = 0;
  for (const [a] of parts) {
    nv += a.pos.length / 3;
    ni += a.idx.length;
  }
  const pos = new Float32Array(nv * 3);
  const nor = new Float32Array(nv * 3);
  const col = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const layer = new Float32Array(nv);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0;
  let i = 0;
  for (const [a, l] of parts) {
    pos.set(a.pos, v * 3);
    nor.set(a.nor, v * 3);
    col.set(a.col, v * 3);
    uv.set(a.uv, v * 2);
    const k = a.pos.length / 3;
    layer.fill(l, v, v + k);
    for (const q of a.idx) idx[i++] = q + v;
    v += k;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setAttribute('layer', new BufferAttribute(layer, 1));
  g.setIndex(new BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  const m = new Mesh(g, mat);
  m.castShadow = casts;
  if (casts) farShadowCaster(m);
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  return m;
}

/** Axis-aligned box (rotated about Y by `angle` like the footprints) as plain coloured faces. */
export function box(
  a: Acc,
  cx: number,
  cz: number,
  w: number,
  d: number,
  y0: number,
  y1: number,
  angle: number,
  c: [number, number, number],
): void {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const P = (u: number, v: number, y: number): [number, number, number] => [
    cx + u * ca - v * sa,
    y,
    cz + u * sa + v * ca,
  ];
  const hw = w / 2;
  const hd = d / 2;
  // Four sides (outward), then the top.
  const corners: [number, number][] = [
    [-hw, -hd],
    [-hw, hd],
    [hw, hd],
    [hw, -hd],
  ];
  for (let i = 0; i < 4; i++) {
    const [u0, v0] = corners[i];
    const [u1, v1] = corners[(i + 1) % 4];
    const p0 = P(u0, v0, y0);
    const p1 = P(u1, v1, y0);
    const e = [p1[0] - p0[0], p1[2] - p0[2]];
    const l = Math.hypot(e[0], e[1]) || 1;
    tri(
      a,
      [p0, p1, P(u1, v1, y1), P(u0, v0, y1)],
      [-e[1] / l, 0, e[0] / l],
      [c, c, c, c],
    );
  }
  tri(
    a,
    [P(-hw, -hd, y1), P(-hw, hd, y1), P(hw, hd, y1), P(hw, -hd, y1)],
    [0, 1, 0],
    [c, c, c, c],
  );
}
