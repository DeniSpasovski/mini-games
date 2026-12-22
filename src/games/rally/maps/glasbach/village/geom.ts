import { ShapeUtils, Vector2 } from 'three';
import type { Color } from 'three';
import {
  onWall,
  type Local,
  type V2,
  type V3,
  type Wall,
} from '../../ajvatovci/hilltop/build/shapes';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';

/** Small shapes of the village houses, written into a `Local` whose frame is the world itself. */

export type Paint = Color | string;

export const sub = (a: V3, b: V3): V3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Rectangle on a wall (s along it, y up), `off` metres out; `unitUv` = the texture once over it (glass, solar). */
export function quad(
  l: Local,
  key: MatKey,
  w: Wall,
  [s0, s1]: [number, number],
  [y0, y1]: [number, number],
  off: number,
  color: Paint,
  unitUv = false,
): void {
  const pts: V3[] = [
    onWall(w, s0, y0, off),
    onWall(w, s1, y0, off),
    onWall(w, s1, y1, off),
    onWall(w, s0, y1, off),
  ];
  const uvs: V2[] = unitUv
    ? [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]
    : [
        [s0, y0],
        [s1, y0],
        [s1, y1],
        [s0, y1],
      ];
  l.tri(key, pts[0], pts[1], pts[2], color, [uvs[0], uvs[1], uvs[2]], w.n);
  l.tri(key, pts[0], pts[2], pts[3], color, [uvs[0], uvs[2], uvs[3]], w.n);
}

/** A flat shape (s, y) on a wall, `off` out of it. */
export function shape(
  l: Local,
  key: MatKey,
  w: Wall,
  outline: V2[],
  off: number,
  color: Paint,
  uv = 1,
): void {
  const faces = ShapeUtils.triangulateShape(
    outline.map(([s, y]) => new Vector2(s, y)),
    [],
  );
  for (const f of faces) {
    const p = f.map((i) => outline[i]);
    const at = p.map(([s, y]) => onWall(w, s, y, off));
    const t = p.map(([s, y]): V2 => [s * uv, y * uv]);
    l.tri(key, at[0], at[1], at[2], color, [t[0], t[1], t[2]], w.n);
  }
}

/** A ring (or with r0 = 0 a disc) painted on a wall round (s, y). */
export function ring(
  l: Local,
  w: Wall,
  s: number,
  y: number,
  r0: number,
  r1: number,
  off: number,
  color: Paint,
  segments = 24,
): void {
  const at = (r: number, i: number) => {
    const a = (i / segments) * Math.PI * 2;
    return onWall(w, s + Math.cos(a) * r, y + Math.sin(a) * r, off);
  };
  const none: [V2, V2, V2] = [
    [0, 0],
    [0, 0],
    [0, 0],
  ];
  for (let i = 0; i < segments; i++) {
    l.tri('paint', at(r1, i), at(r1, i + 1), at(r0, i + 1), color, none, w.n);
    if (r0 > 0)
      l.tri('paint', at(r1, i), at(r0, i + 1), at(r0, i), color, none, w.n);
  }
}

/**
 * A narrow box along a wall that is only ever seen from the front and from above (a sill: `face` 1) or below (a gutter
 * or shutter box: `face` -1): those two faces alone.
 */
export function ledge(
  l: Local,
  key: MatKey,
  w: Wall,
  [s0, s1]: [number, number],
  [y0, y1]: [number, number],
  [o0, o1]: [number, number],
  color: Paint,
  face: 1 | -1 = 1,
): void {
  quad(l, key, w, [s0, s1], [y0, y1], o1, color);
  const y = face > 0 ? y1 : y0;
  l.fan(
    key,
    [
      onWall(w, s0, y, o0),
      onWall(w, s1, y, o0),
      onWall(w, s1, y, o1),
      onWall(w, s0, y, o1),
    ],
    color,
    [0, face, 0],
    (p) => [p[0] + p[2], p[1]],
  );
}

/** A bar of cross-section `wide` x `high` from `a` to `b` (ridge caps, gutters, posts, rails). */
export function beam(
  l: Local,
  key: MatKey,
  a: V3,
  b: V3,
  wide: number,
  high: number,
  color: Paint,
): void {
  const d = sub(b, a);
  if (Math.hypot(d[0], d[1], d[2]) < 0.02) return;
  const dir = unit(d);
  let side = cross(dir, [0, 1, 0]);
  if (Math.hypot(side[0], side[1], side[2]) < 1e-3) side = [1, 0, 0];
  side = unit(side);
  const up = unit(cross(side, dir));
  const at = (p: V3, i: number, j: number): V3 => [
    p[0] + (side[0] * i * wide) / 2 + (up[0] * j * high) / 2,
    p[1] + (side[1] * i * wide) / 2 + (up[1] * j * high) / 2,
    p[2] + (side[2] * i * wide) / 2 + (up[2] * j * high) / 2,
  ];
  const uv = (p: V3): V2 => [p[0] + p[2], p[1]];
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (let k = 0; k < 4; k++) {
    const [i0, j0] = corners[k];
    const [i1, j1] = corners[(k + 1) % 4];
    const want: V3 = [
      side[0] * (i0 + i1) + up[0] * (j0 + j1),
      side[1] * (i0 + i1) + up[1] * (j0 + j1),
      side[2] * (i0 + i1) + up[2] * (j0 + j1),
    ];
    l.fan(
      key,
      [at(a, i0, j0), at(b, i0, j0), at(b, i1, j1), at(a, i1, j1)],
      color,
      want,
      uv,
    );
  }
  for (const [p, k] of [
    [a, -1],
    [b, 1],
  ] as const)
    l.fan(
      key,
      corners.map(([i, j]) => at(p, i, j)),
      color,
      [dir[0] * k, dir[1] * k, dir[2] * k],
      uv,
    );
}
