import { ShapeUtils, Vector2, type Matrix4 } from 'three';
import type { Frame } from '../../ajvatovci/start-row/build/kit';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';

/** The drawing helpers of the hand-built houses (kew-blocks.ts, row-houses.ts): local wall-plane coordinates. */

export type V3 = [number, number, number];
export type P2 = [number, number];

/** A window hole: along the wall s0..s1, up y0..y1. */
export interface Win {
  s0: number;
  s1: number;
  y0: number;
  y1: number;
}

export class Out {
  constructor(readonly f: Frame) {}

  /** Convex polygon facing `want` (local), UVs in metres from (x, y) or (x, z) for horizontal faces. */
  poly(
    key: MatKey,
    pts: V3[],
    color: string,
    want: V3,
    m: Matrix4,
    uv?: P2[],
  ): void {
    for (let i = 1; i + 1 < pts.length; i++) {
      const a = pts[0];
      let b = pts[i];
      let c = pts[i + 1];
      const ua = uv ? uv[0] : uvOf(a, want);
      let ub = uv ? uv[i] : uvOf(b, want);
      let uc = uv ? uv[i + 1] : uvOf(c, want);
      const n = cross(sub(b, a), sub(c, a));
      if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] < 0) {
        [b, c] = [c, b];
        [ub, uc] = [uc, ub];
      }
      this.f.tri(key, a, b, c, color, [ua, ub, uc], {
        matrix: m,
        rawUv: !!uv,
      });
    }
  }

  /** Front-facing rectangle (x0, y0)-(x1, y1) at depth z on the plane (trim seen only from outside). */
  face(
    key: MatKey,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z: number,
    color: string,
    m: Matrix4,
  ): void {
    this.poly(
      key,
      [
        [x0, y0, z],
        [x1, y0, z],
        [x1, y1, z],
        [x0, y1, z],
      ],
      color,
      [0, 0, 1],
      m,
    );
  }

  /** Box seen from the front only: front face and top (sills, ledges). */
  ledge(key: MatKey, a: V3, b: V3, color: string, m: Matrix4): void {
    this.face(key, a[0], a[1], b[0], b[1], b[2], color, m);
    this.poly(
      key,
      [
        [a[0], b[1], a[2]],
        [b[0], b[1], a[2]],
        [b[0], b[1], b[2]],
        [a[0], b[1], b[2]],
      ],
      color,
      [0, 1, 0],
      m,
    );
    this.poly(
      key,
      [
        [a[0], a[1], a[2]],
        [b[0], a[1], a[2]],
        [b[0], a[1], b[2]],
        [a[0], a[1], b[2]],
      ],
      color,
      [0, -1, 0],
      m,
    );
  }

  box(key: MatKey, a: V3, b: V3, color: string, m: Matrix4): void {
    this.f.box(key, a, b, color, { matrix: m });
  }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const uvOf = (p: V3, n: V3): P2 =>
  Math.abs(n[1]) > 0.7
    ? [p[0], p[2]]
    : Math.abs(n[0]) > 0.7
      ? [p[2], p[1]]
      : [p[0], p[1]];

/** A flat wall piece (s, h outline with rectangular holes) on the plane, facing out (+z). */
export function panel(
  o: Out,
  key: MatKey,
  outline: P2[],
  holes: P2[][],
  color: string,
  m: Matrix4,
  z = 0,
): void {
  const faces = ShapeUtils.triangulateShape(
    outline.map(([s, h]) => new Vector2(s, h)),
    holes.map((q) => q.map(([s, h]) => new Vector2(s, h))),
  );
  const all = [...outline, ...holes.flat()];
  for (const [i, j, k] of faces) {
    const t = [all[i], all[j], all[k]].map(([s, h]): V3 => [s, h, z]);
    o.poly(key, t, color, [0, 0, 1], m);
  }
}

export const shade = (hex: string, k: number): string => {
  const v = parseInt(hex.slice(1), 16);
  const c = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x) =>
    Math.max(0, Math.min(255, Math.round(x * k))),
  );
  return `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
};

export const roofUv = (p: V3[], want: V3): P2[] => {
  // u along the eaves, v up the slope (metres).
  const horiz = Math.abs(want[2]) > Math.abs(want[0]);
  return p.map(([x, y, z]): P2 =>
    horiz ? [x, Math.hypot(y, z)] : [z, Math.hypot(y, x)],
  );
};

export function casement(
  o: Out,
  w: Win,
  st: { frame: string },
  m: Matrix4,
  wallCol: string,
): void {
  const { s0, s1, y0, y1 } = w;
  const d = -0.14;
  const rc = shade(wallCol, 0.8);
  o.poly(
    'paint',
    [
      [s0, y0, 0],
      [s0, y1, 0],
      [s0, y1, d],
      [s0, y0, d],
    ],
    rc,
    [1, 0, 0],
    m,
  );
  o.poly(
    'paint',
    [
      [s1, y0, 0],
      [s1, y1, 0],
      [s1, y1, d],
      [s1, y0, d],
    ],
    rc,
    [-1, 0, 0],
    m,
  );
  o.poly(
    'paint',
    [
      [s0, y1, 0],
      [s1, y1, 0],
      [s1, y1, d],
      [s0, y1, d],
    ],
    shade(rc, 0.7),
    [0, -1, 0],
    m,
  );
  o.poly(
    'paint',
    [
      [s0, y0, 0],
      [s1, y0, 0],
      [s1, y0, d],
      [s0, y0, d],
    ],
    '#cfc8b8',
    [0, 1, 0],
    m,
  );
  o.poly(
    'glass',
    [
      [s0, y0, d],
      [s1, y0, d],
      [s1, y1, d],
      [s0, y1, d],
    ],
    '#ffffff',
    [0, 0, 1],
    m,
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  );
  const f = 0.05;
  const z = d + 0.035;
  o.face('paint', s0, y0, s1, y0 + f, z, st.frame, m);
  o.face('paint', s0, y1 - f, s1, y1, z, st.frame, m);
  o.face('paint', s0, y0, s0 + f, y1, z, st.frame, m);
  o.face('paint', s1 - f, y0, s1, y1, z, st.frame, m);
  // Casement leaves: a mullion per 0.5 m and a transom.
  const n = Math.max(2, Math.round((s1 - s0) / 0.5));
  for (let i = 1; i < n; i++) {
    const x = s0 + ((s1 - s0) * i) / n;
    o.face('paint', x - 0.025, y0, x + 0.025, y1, z, st.frame, m);
  }
  const yt = y1 - (y1 - y0) * 0.28;
  o.face('paint', s0, yt - 0.025, s1, yt + 0.025, z, st.frame, m);
  o.box(
    'paint',
    [s0 - 0.06, y0 - 0.08, 0],
    [s1 + 0.06, y0, 0.06],
    '#cfc8b8',
    m,
  );
}

/**
 * A hipped roof over the rectangle |x| <= rx, |z| <= rz of the frame `m` (x the long side): eaves at `yE`, the ridge
 * along x at `ridge`, and the soffit under the eaves.
 */
export function hipRoof(
  o: Out,
  m: Matrix4,
  rx: number,
  rz: number,
  yE: number,
  ridge: number,
  tiles: string,
  soffit: string,
  key: MatKey = 'tiles',
): void {
  const ridgeHalf = Math.max(0, rx - rz);
  const tl = (p: V3[], want: V3, col: string) =>
    o.poly(key, p, col, want, m, roofUv(p, want));
  tl(
    [
      [-rx, yE, rz],
      [rx, yE, rz],
      [ridgeHalf, ridge, 0],
      [-ridgeHalf, ridge, 0],
    ],
    [0, 1, 1],
    tiles,
  );
  tl(
    [
      [-rx, yE, -rz],
      [rx, yE, -rz],
      [ridgeHalf, ridge, 0],
      [-ridgeHalf, ridge, 0],
    ],
    [0, 1, -1],
    shade(tiles, 0.92),
  );
  tl(
    [
      [rx, yE, -rz],
      [rx, yE, rz],
      [ridgeHalf, ridge, 0],
    ],
    [1, 1, 0],
    shade(tiles, 0.96),
  );
  tl(
    [
      [-rx, yE, -rz],
      [-rx, yE, rz],
      [-ridgeHalf, ridge, 0],
    ],
    [-1, 1, 0],
    shade(tiles, 0.96),
  );
  o.poly(
    'paint',
    [
      [-rx, yE, -rz],
      [rx, yE, -rz],
      [rx, yE, rz],
      [-rx, yE, rz],
    ],
    soffit,
    [0, -1, 0],
    m,
  );
}
