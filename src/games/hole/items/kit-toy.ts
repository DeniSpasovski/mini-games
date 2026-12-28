import type { BoxOpts, CylOpts, Mat, Mesher, Vec3 } from './kit';
import { PAL } from './kit';

/**
 * Toy Emporium building helpers on top of the Mesher. Builders work in
 * **fractions** of the catalog size (w, d, h), so one recipe fits an XS and an
 * XXL item and the built size always matches the catalog.
 *
 * Conventions: vehicles / long items run along X, plush and shelves face +Z.
 */
export const T = {
  ...PAL,
  pink: 0xe86aa6,
  hotPink: 0xff5fa2,
  purple: 0x8b5cd6,
  teal: 0x2fb5a8,
  sky: 0x7cc8f0,
  navy: 0x2a3a7a,
  brown: 0x8a5a3a,
  tan: 0xd9b98c,
  cocoa: 0x6b4128,
  panda: 0xf7f5f0,
  gray: 0xa9adb3,
  grayDark: 0x7e838b,
  rose: 0xf4b6c0,
  lime: 0x9bd44a,
  gold: 0xe8b83a,
  steel: 0x9aa7b3,
  steelDark: 0x5f6b77,
  cardboard: 0xc79a62,
  cardboardDark: 0xa87b45,
  plastic: 0xf0efe8,
  tile: 0xe9e2d0,
} as const;

/** Colours cycled by "mixed stock" parts (boxes on shelves, bricks in bins). */
export const STOCK = [
  T.red,
  T.blue,
  T.yellow,
  T.green,
  T.orange,
  T.purple,
  T.pink,
  T.teal,
];

export interface Frac {
  m: Mesher;
  w: number;
  d: number;
  h: number;
  /** Box in fractions: centre (cx, cz), bottom y0, size (bw, bh, bd). */
  box(
    cx: number,
    y0: number,
    cz: number,
    bw: number,
    bh: number,
    bd: number,
    color: number,
    o?: BoxOpts,
  ): void;
  /** Cylinder: radii as a fraction of min(w, d); y / height as fractions of h (axis x / z: length as fraction of w / d). */
  cyl(
    cx: number,
    y0: number,
    cz: number,
    rb: number,
    rt: number,
    ch: number,
    sides: number,
    color: number,
    o?: CylOpts,
  ): void;
  /** Two crossed boxes that read as a rounded block. */
  puff(
    cx: number,
    y0: number,
    cz: number,
    bw: number,
    bh: number,
    bd: number,
    color: number,
    paint?: boolean,
  ): void;
  at(
    cx: number,
    y0: number,
    cz: number,
    fn: () => void,
    rotY?: number,
    rotX?: number,
    rotZ?: number,
  ): void;
}

export function F(m: Mesher, w: number, d: number, h: number): Frac {
  const mn = Math.min(w, d);
  const f: Frac = {
    m,
    w,
    d,
    h,
    box: (cx, y0, cz, bw, bh, bd, c, o) =>
      m.box(cx * w, y0 * h, cz * d, bw * w, bh * h, bd * d, c, o),
    cyl: (cx, y0, cz, rb, rt, ch, sides, c, o) => {
      const axis = o?.axis ?? 'y';
      const len = axis === 'x' ? ch * w : axis === 'z' ? ch * d : ch * h;
      m.cyl(cx * w, y0 * h, cz * d, rb * mn, rt * mn, len, sides, c, o);
    },
    puff: (cx, y0, cz, bw, bh, bd, c, paint = false) => {
      // core + a taller, narrower block: a rounded silhouette from 2 boxes (no shared planes)
      m.box(
        cx * w,
        (y0 + bh * 0.12) * h,
        cz * d,
        bw * w,
        bh * 0.76 * h,
        bd * d,
        c,
        {
          paint,
        },
      );
      m.box(cx * w, y0 * h, cz * d, bw * 0.8 * w, bh * h, bd * 0.8 * d, c, {
        paint,
      });
    },
    at: (cx, y0, cz, fn, ry, rx, rz) =>
      m.xf(cx * w, y0 * h, cz * d, fn, ry, rx, rz),
  };
  return f;
}

/** Absolute (metre) helpers for small details that must stay a minimum size. */
export const EPS = 0.012;

/** Studs on a brick top: `nx` x `nz` six-sided pegs. */
export function studs(
  f: Frac,
  y0: number,
  nx: number,
  nz: number,
  color: number,
  paint = false,
  spanX = 0.8,
  spanZ = 0.8,
  hFrac = 0.18,
): void {
  const r = Math.min(spanX / nx / 2.8, spanZ / nz / 2.8);
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const cx = nx === 1 ? 0 : -spanX / 2 + (spanX / (nx - 1)) * i;
      const cz = nz === 1 ? 0 : -spanZ / 2 + (spanZ / (nz - 1)) * j;
      f.m.cyl(
        cx * f.w,
        y0 * f.h,
        cz * f.d,
        r * Math.min(f.w, f.d),
        r * 0.92 * Math.min(f.w, f.d),
        hFrac * f.h,
        6,
        color,
        { paint },
      );
    }
}

/** Wheel with a tyre and a hub, axis along Z at (x, y) (fractions); `r` = radius fraction of h. */
export function wheel(
  f: Frac,
  x: number,
  yc: number,
  z: number,
  r: number,
  wd: number,
  tyre: number = T.rubber,
  hub: number = T.light,
): void {
  const rr = r * f.h;
  f.m.cyl(x * f.w, yc * f.h, z * f.d, rr, rr, wd * f.d, 8, tyre, { axis: 'z' });
  const sgn = z >= 0 ? 1 : -1;
  const ww = wd * f.d;
  f.m.cyl(
    x * f.w,
    yc * f.h,
    z * f.d + sgn * (ww / 2 + 0.004),
    rr * 0.5,
    rr * 0.5,
    0.012,
    8,
    hub,
    { axis: 'z' },
  );
}

/** A window band (glass box) slightly proud of a side. */
export function glass(
  f: Frac,
  cx: number,
  y0: number,
  cz: number,
  bw: number,
  bh: number,
  bd: number,
): void {
  f.box(cx, y0, cz, bw, bh, bd, T.glassDark);
}

// ---------------------------------------------------------------- round parts
/** An ellipsoid (or egg) with its own turn, in the Mesher's metres; `decal`s lie on it. */
export interface Blob {
  c: Vec3;
  r: Vec3;
  /** 0..~0.4: the top narrows. */
  taper: number;
  /** Turn: yaw, pitch, roll. */
  rot: Vec3;
}

export interface EllOpts {
  /** Facets around at full detail (simple detail: 8). */
  seg?: number;
  /** Rows pole to pole at full detail. */
  rings?: number;
  taper?: number;
  ry?: number;
  rx?: number;
  rz?: number;
  paint?: boolean;
  mat?: Mat;
}

/** Ellipsoid with exactly the facets asked for (`Mesher.ball` adds its own at full detail). */
export function ell(
  m: Mesher,
  cx: number,
  cy: number,
  cz: number,
  ax: number,
  ay: number,
  az: number,
  color: number,
  o: EllOpts = {},
): Blob {
  const blob: Blob = {
    c: [cx, cy, cz],
    r: [ax, ay, az],
    taper: o.taper ?? 0,
    rot: [o.ry ?? 0, o.rx ?? 0, o.rz ?? 0],
  };
  if (m.lod === 1) {
    // the simple mesh (far items, every shadow): 20 to 42 triangles, tiny parts left out
    const r = Math.max(ax, ay, az);
    if (r < 0.064) return blob;
    m.xf(
      cx,
      cy,
      cz,
      () =>
        m.ball(0, 0, 0, ax, ay, az, color, {
          seg: r > 0.29 ? 7 : r > 0.15 ? 6 : 5,
          rings: r > 0.29 ? 4 : 3,
          taper: blob.taper,
          paint: o.paint,
          mat: o.mat,
        }),
      ...blob.rot,
    );
    return blob;
  }
  const n = o.rings ?? 7;
  const sections = Array.from({ length: n + 1 }, (_, k) => {
    const phi = (k / n) * Math.PI;
    const s = k === 0 || k === n ? 0 : Math.sin(phi);
    const y = -Math.cos(phi);
    const f = 1 - blob.taper * (y * 0.5 + 0.5);
    return { at: y * ay, w: 2 * ax * s * f, h: 2 * az * s * f };
  });
  m.xf(
    cx,
    cy,
    cz,
    () =>
      m.loft(sections, color, {
        axis: 'y',
        seg: o.seg ?? 12,
        paint: o.paint,
        mat: o.mat,
        caps: false,
      }),
    ...blob.rot,
  );
  return blob;
}

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Point and normal of `b` in the direction `d` (unit, before the blob's turn), lifted by `lift` of the radius. */
function onBlob(b: Blob, d: Vec3, lift: number): [Vec3, Vec3] {
  const f = 1 - b.taper * (d[1] * 0.5 + 0.5);
  const k = 1 + lift;
  return [
    [d[0] * b.r[0] * f * k, d[1] * b.r[1] * k, d[2] * b.r[2] * f * k],
    norm([d[0] / b.r[0], d[1] / b.r[1], d[2] / b.r[2]]),
  ];
}

/**
 * A flat patch that follows a blob's surface (belly, eye patch, pad, highlight): an ellipse of angular
 * radii `au` x `av` around the direction `dir`. Takes the material of the Mesher's default.
 */
export function decal(
  m: Mesher,
  b: Blob,
  dir: Vec3,
  au: number,
  av: number,
  color: number,
  lift = 0.012,
  seg = 12,
  /** Also on the simple mesh, however small. */
  keep = false,
): void {
  if (m.lod === 1 && !keep && Math.max(au, av) < 0.65) return;
  const d = norm(dir);
  const t1 = norm(cross(Math.abs(d[1]) > 0.98 ? [0, 0, -1] : [0, 1, 0], d));
  const t2 = cross(d, t1);
  const n = m.lod === 0 ? seg : 6;
  const rows = m.lod === 0 && Math.max(au, av) > 0.3 ? 2 : 1;
  const at = (i: number, k: number): [Vec3, Vec3] => {
    const th = (i / n) * Math.PI * 2;
    const u = Math.cos(th) * au * (k / rows);
    const v = Math.sin(th) * av * (k / rows);
    const a = Math.hypot(u, v);
    const s = a > 1e-6 ? Math.sin(a) / a : 1;
    const p: Vec3 = [0, 1, 2].map(
      (j) => d[j] * Math.cos(a) + (t1[j] * u + t2[j] * v) * s,
    ) as Vec3;
    return onBlob(b, p, lift);
  };
  m.xf(
    b.c[0],
    b.c[1],
    b.c[2],
    () => {
      for (let k = 0; k < rows; k++)
        for (let i = 0; i < n; i++) {
          const p = [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)];
          const face = (x: number, y: number, z: number): void =>
            m.tri(p[x][0], p[y][0], p[z][0], color, p[z][1], false, undefined, [
              p[x][1],
              p[y][1],
              p[z][1],
            ]);
          if (k > 0) face(0, 1, 2);
          face(0, 2, 3);
        }
    },
    ...b.rot,
  );
}

/** A stitched seam: dashes along the great circle from `from` to `to` over a blob (full detail only). */
export function stitches(
  m: Mesher,
  b: Blob,
  from: Vec3,
  to: Vec3,
  count: number,
  color: number,
  width = 0.035,
  lift = 0.022,
): void {
  if (m.lod !== 0) return;
  const a = norm(from);
  const z = norm(to);
  const ang = Math.acos(
    Math.max(-1, Math.min(1, a[0] * z[0] + a[1] * z[1] + a[2] * z[2])),
  );
  if (ang < 1e-3) return;
  const side = norm(cross(a, z));
  const dirAt = (t: number, w: number): Vec3 =>
    norm(
      [0, 1, 2].map(
        (j) =>
          (a[j] * Math.sin((1 - t) * ang) + z[j] * Math.sin(t * ang)) /
            Math.sin(ang) +
          side[j] * w,
      ) as Vec3,
    );
  m.xf(
    b.c[0],
    b.c[1],
    b.c[2],
    () => {
      for (let i = 0; i < count; i++) {
        const t0 = i / count;
        const t1 = (i + 0.62) / count;
        const p = [
          onBlob(b, dirAt(t0, -width / 2), lift),
          onBlob(b, dirAt(t1, -width / 2), lift),
          onBlob(b, dirAt(t1, width / 2), lift),
          onBlob(b, dirAt(t0, width / 2), lift),
        ];
        const n = p[0][1];
        m.quad(p[0][0], p[1][0], p[2][0], p[3][0], color, n, false, undefined, [
          n,
          p[1][1],
          p[2][1],
          p[3][1],
        ]);
      }
    },
    ...b.rot,
  );
}

/** A soft tube along `path` with a radius per point (tails, trunks, tentacles, necks); ends close to a point if 0. */
export function tube(
  m: Mesher,
  path: Vec3[],
  radii: number[],
  color: number,
  seg = 8,
  paint = false,
): void {
  const n = m.lod === 0 ? seg : 3;
  const pts =
    m.lod === 0 || path.length < 3
      ? path.map((p, i): [Vec3, number] => [p, radii[i]])
      : path
          .map((p, i): [Vec3, number] => [p, radii[i]])
          .filter((_, i) => i % 3 === 0 || i === path.length - 1);
  let up: Vec3 = [0, 0, 1];
  const rings = pts.map(([p, r], i) => {
    const a = pts[Math.max(0, i - 1)][0];
    const b = pts[Math.min(pts.length - 1, i + 1)][0];
    const t = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    let s = cross(t, up);
    if (Math.hypot(...s) < 1e-3) s = cross(t, [1, 0, 0]);
    s = norm(s);
    up = cross(s, t);
    const u = up;
    return Array.from({ length: n }, (_, k): [Vec3, Vec3] => {
      const th = (k / n) * Math.PI * 2;
      const nr: Vec3 = [0, 1, 2].map(
        (j) => s[j] * Math.cos(th) + u[j] * Math.sin(th),
      ) as Vec3;
      return [
        [p[0] + nr[0] * r, p[1] + nr[1] * r, p[2] + nr[2] * r],
        r > 0 ? nr : t,
      ];
    });
  });
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < n; k++) {
      const l = (k + 1) % n;
      const q = [rings[i][k], rings[i][l], rings[i + 1][l], rings[i + 1][k]];
      const hint: Vec3 = [0, 1, 2].map(
        (j) => q[0][1][j] + q[1][1][j] + q[2][1][j] + q[3][1][j],
      ) as Vec3;
      const face = (x: number, y: number, z: number): void =>
        m.tri(q[x][0], q[y][0], q[z][0], color, hint, paint, undefined, [
          q[x][1],
          q[y][1],
          q[z][1],
        ]);
      if (pts[i][1] > 0) face(0, 1, 2);
      if (pts[i + 1][1] > 0) face(0, 2, 3);
    }
}

/** A darker (k < 1) or lighter shade of a colour. */
export function shade(color: number, k: number): number {
  const c = (s: number) =>
    Math.max(0, Math.min(255, Math.round(((color >> s) & 255) * k)));
  return (c(16) << 16) | (c(8) << 8) | c(0);
}
