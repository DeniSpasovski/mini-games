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

// ---------------------------------------------------------------- flat prints and shop stock
/** A flat rectangle facing +Z, centred on (x, y) at depth z (labels, stickers, screens). */
export function print(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  color: number,
  paint = false,
): void {
  const [a, b] = [w / 2, h / 2];
  m.quad(
    [x - a, y - b, z],
    [x + a, y - b, z],
    [x + a, y + b, z],
    [x - a, y + b, z],
    color,
    [0, 0, 1],
    paint,
  );
}

/** A flat rectangle facing up. */
export function topPrint(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  color: number,
): void {
  const [a, b] = [w / 2, d / 2];
  m.quad(
    [x - a, y, z - b],
    [x + a, y, z - b],
    [x + a, y, z + b],
    [x - a, y, z + b],
    color,
    [0, 1, 0],
  );
}

/** A flat n-gon facing +Z (or up with `up`): round stickers, dials, button caps. */
export function dot(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  r: number,
  color: number,
  n = 8,
  up = false,
): void {
  const at = (i: number): Vec3 => {
    const a = (i / n) * Math.PI * 2;
    return up
      ? [x + Math.cos(a) * r, y, z - Math.sin(a) * r]
      : [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
  };
  for (let i = 0; i < n; i++)
    m.tri([x, y, z], at(i), at(i + 1), color, up ? [0, 1, 0] : [0, 0, 1]);
}

export type Goods =
  | 'box'
  | 'ball'
  | 'teddy'
  | 'jar'
  | 'rings'
  | 'rocket'
  | 'robot'
  | 'car'
  | 'game';

const FUR = [0xb4793f, 0xf7f5f0, 0xe86aa6, 0x9aa3ad, 0xe8ad55, 0x7cc8f0];

/**
 * One toy standing on a shelf: it fills `w` x `h` x `d` with its front at `z + d / 2`, base at `y`.
 * `c` = its colour, `i` varies the print. About 20-150 triangles (a box of 10 on the simple mesh).
 */
export function goods(
  m: Mesher,
  kind: Goods,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  c: number,
  i: number,
  /** Box fronts with the window only (long shelf runs). */
  plain = false,
): void {
  const full = m.lod === 0;
  const front = z + d / 2;
  const r = Math.min(w, h, d) / 2;
  const alt = STOCK[(i * 3 + 2) % STOCK.length];
  const other = alt === c ? T.white : alt;
  if (kind === 'box') {
    m.box(x, y, z, w, h, d, c, { hard: true });
    if (!full) return;
    // a window with the toy in it, a name band, a stripe on the lid
    print(m, x, y + h * 0.38, front + 0.006, w * 0.76, h * 0.56, T.white);
    if (plain) return;
    dot(m, x, y + h * 0.36, front + 0.012, Math.min(w, h) * 0.22, other, 6);
    print(m, x, y + h * 0.83, front + 0.006, w * 0.86, h * 0.18, T.yellow);
    return;
  }
  if (kind === 'game') {
    // a flat game box lid facing the shopper, two or three stacked
    const n = 2 + (i % 2);
    for (let k = 0; k < (full ? n : 1); k++) {
      const bh = full ? h / n : h;
      const col = k % 2 ? other : c;
      m.box(x, y + k * bh, z, w * (1 - k * 0.06), bh * 0.94, d, col, {
        hard: true,
      });
      if (full)
        print(
          m,
          x - w * 0.12,
          y + (k + 0.47) * bh,
          front + 0.006,
          w * 0.45,
          bh * 0.45,
          T.white,
        );
    }
    return;
  }
  if (!full) {
    const fur = kind === 'teddy' ? FUR[i % FUR.length] : c;
    m.box(
      x,
      y,
      z,
      w * 0.72,
      h * (kind === 'teddy' ? 0.55 : 0.8),
      d * 0.6,
      fur,
      {
        hard: true,
      },
    );
    if (kind === 'teddy')
      m.box(x, y + h * 0.55, z, w * 0.6, h * 0.4, d * 0.55, fur, {
        hard: true,
      });
    return;
  }
  if (kind === 'ball') {
    ell(m, x, y + r, z, r, r, r, c, { seg: 7, rings: 4, mat: 'plastic' });
    dot(m, x, y + r, z + r * 1.01, r * 0.42, T.white, 7);
  } else if (kind === 'teddy') {
    // two soft balls; ears, muzzle and face are flat discs
    const fur = FUR[i % FUR.length];
    const k = Math.min(h, w * 1.25);
    const soft = { seg: 7, mat: 'plush' as const };
    const f = z + k * 0.26;
    ell(m, x, y + k * 0.27, z, k * 0.27, k * 0.29, k * 0.23, fur, {
      ...soft,
      rings: 3,
    });
    ell(m, x, y + k * 0.68, z, k * 0.31, k * 0.26, k * 0.25, fur, {
      ...soft,
      rings: 4,
    });
    for (const sx of [-1, 1]) {
      dot(m, x + sx * k * 0.23, y + k * 0.89, z + 0.006, k * 0.12, fur, 7);
      dot(m, x + sx * k * 0.19, y + k * 0.11, f + 0.006, k * 0.1, T.tan, 6);
      dot(m, x + sx * k * 0.12, y + k * 0.73, f + 0.006, k * 0.048, T.black, 5);
    }
    dot(m, x, y + k * 0.6, f + 0.012, k * 0.13, T.tan, 7);
    dot(m, x, y + k * 0.63, f + 0.019, k * 0.045, T.black, 5);
  } else if (kind === 'jar') {
    m.cyl(x, y, z, r, r, h * 0.72, 7, c, { hard: true, mat: 'glass' });
    m.cyl(x, y + h * 0.72, z, r * 0.8, r * 0.8, h * 0.14, 7, T.red, {
      hard: true,
    });
    print(m, x, y + h * 0.36, z + r * 0.96, r * 1.1, h * 0.28, T.white);
  } else if (kind === 'rings') {
    for (let k = 0; k < 3; k++) {
      const rr = r * (1 - k * 0.22);
      m.cyl(
        x,
        y + k * h * 0.28,
        z,
        rr,
        rr * 0.9,
        h * 0.2,
        7,
        STOCK[(i + k * 2) % 8],
        {
          hard: true,
        },
      );
    }
    dot(m, x, y + h * 0.84 + 0.008, z, r * 0.3, T.yellow, 6, true);
  } else if (kind === 'rocket') {
    m.cyl(x, y + h * 0.14, z, r * 0.62, r * 0.62, h * 0.54, 8, T.white, {
      hard: true,
    });
    m.cyl(x, y + h * 0.68, z, r * 0.62, 0, h * 0.32, 8, c, { hard: true });
    for (const sx of [-1, 1])
      m.box(x + sx * r * 0.65, y, z, r * 0.3, h * 0.36, r * 0.25, c, {
        hard: true,
        taper: 0.4,
      });
    dot(m, x, y + h * 0.45, z + r * 0.66, r * 0.3, T.sky, 7);
  } else if (kind === 'robot') {
    m.box(x, y, z, w * 0.3, h * 0.14, d * 0.5, T.steelDark, { hard: true });
    m.box(x, y + h * 0.14, z, w * 0.66, h * 0.46, d * 0.6, c, { hard: true });
    m.box(x, y + h * 0.6, z, w * 0.5, h * 0.32, d * 0.5, T.light, {
      hard: true,
    });
    const f = z + d * 0.25 + 0.006;
    for (const sx of [-1, 1])
      dot(m, x + sx * w * 0.11, y + h * 0.77, f, w * 0.06, T.navy, 6);
    print(m, x, y + h * 0.37, z + d * 0.3 + 0.006, w * 0.3, h * 0.2, T.yellow);
    m.box(x, y + h * 0.92, z, w * 0.07, h * 0.08, w * 0.07, T.red, {
      hard: true,
    });
  } else {
    // a little car, side on
    m.box(x, y + h * 0.14, z, w, h * 0.34, d * 0.7, c, { hard: true });
    m.box(x - w * 0.06, y + h * 0.48, z, w * 0.52, h * 0.3, d * 0.62, T.sky, {
      hard: true,
    });
    for (const sx of [-1, 1]) {
      dot(
        m,
        x + sx * w * 0.29,
        y + h * 0.17,
        z + d * 0.35 + 0.006,
        h * 0.17,
        T.rubber,
        8,
      );
    }
  }
}

/** Rounded body along X: `w` long, `h` tall, `d` deep, standing on y0. A soft box on the simple mesh. */
export function pill(
  m: Mesher,
  x: number,
  y0: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
  paint = false,
  round = 0.4,
  nose = 0.7,
): void {
  if (m.lod === 1) {
    m.box(x, y0, z, w * 0.96, h, d * 0.96, color, { paint });
    return;
  }
  const e = Math.min(w * 0.18, h * 0.4, d * 0.4);
  const sec = (at: number, k: number) => ({
    at,
    w: d * k,
    h: h * k,
    y: y0 + (h * (1 - k)) / 2,
    round,
    side: z,
  });
  m.loft(
    [
      sec(x - w / 2, nose),
      sec(x - w / 2 + e * 0.35, 0.93),
      sec(x - w / 2 + e, 1),
      sec(x + w / 2 - e, 1),
      sec(x + w / 2 - e * 0.35, 0.93),
      sec(x + w / 2, nose),
    ],
    color,
    { axis: 'x', seg: 12, paint },
  );
}

/** Rounded block built bottom to top (torsos, heads): `w` x `d`, the top `top` times as wide. */
export function pod(
  m: Mesher,
  x: number,
  y0: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
  paint = false,
  top = 1,
  round = 0.4,
): void {
  if (m.lod === 1) {
    m.box(x, y0, z, w * 0.96, h, d * 0.96, color, { paint, taper: top });
    return;
  }
  const sec = (t: number, k: number) => ({
    at: y0 + h * t,
    w: w * k * (1 + (top - 1) * t),
    h: d * k * (1 + (top - 1) * t),
    y: z,
    round,
    side: x,
  });
  m.loft(
    [
      sec(0, 0.72),
      sec(0.07, 0.93),
      sec(0.18, 1),
      sec(0.82, 1),
      sec(0.93, 0.93),
      sec(1, 0.72),
    ],
    color,
    { axis: 'y', seg: 12, paint },
  );
}

/** A flat convex outline in x / y, `t` thick around z (fins, wings, stars). */
export function prism(
  m: Mesher,
  pts: [number, number][],
  t: number,
  color: number,
  paint = false,
): void {
  const n = pts.length;
  const cx = pts.reduce((a, p) => a + p[0], 0) / n;
  const cy = pts.reduce((a, p) => a + p[1], 0) / n;
  const at = (i: number, z: number): Vec3 => [pts[i % n][0], pts[i % n][1], z];
  for (const s of [-1, 1])
    for (let i = 0; i < n; i++)
      m.tri(
        [cx, cy, (s * t) / 2],
        at(i, (s * t) / 2),
        at(i + 1, (s * t) / 2),
        color,
        [0, 0, s],
        paint,
      );
  for (let i = 0; i < n; i++) {
    const hint: Vec3 = [
      (pts[i][0] + pts[(i + 1) % n][0]) / 2 - cx,
      (pts[i][1] + pts[(i + 1) % n][1]) / 2 - cy,
      0,
    ];
    m.quad(
      at(i, -t / 2),
      at(i + 1, -t / 2),
      at(i + 1, t / 2),
      at(i, t / 2),
      color,
      hint,
      paint,
    );
  }
}

/** Five-point sticker facing +Z (or lying flat with `up`). Full mesh only. */
export function star(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  r: number,
  color: number,
  up = false,
): void {
  if (m.lod === 1) return;
  const at = (i: number): Vec3 => {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const k = i % 2 ? r * 0.45 : r;
    return up
      ? [x + Math.cos(a) * k, y, z - Math.sin(a) * k]
      : [x + Math.cos(a) * k, y + Math.sin(a) * k, z];
  };
  for (let i = 0; i < 10; i++)
    m.tri([x, y, z], at(i), at(i + 1), color, up ? [0, 1, 0] : [0, 0, 1]);
}

/** A capsule on the full mesh, an open five-sided stick on the simple one. */
export function stick(
  m: Mesher,
  a: Vec3,
  b: Vec3,
  r: number,
  color: number,
  o: { paint?: boolean; mat?: 'metal'; seg?: number } = {},
): void {
  if (m.lod === 0) {
    m.capsule(a, b, r, color, o);
    return;
  }
  const v: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...v);
  m.xf(
    a[0],
    a[1],
    a[2],
    () => m.cyl(0, 0, 0, r, r, len, 4, color, { ...o, caps: false }),
    Math.atan2(v[0], v[2]),
    Math.acos(v[1] / len),
  );
}

/**
 * Inflated ring lying flat: ring radius `R`, tube `a` across and `b` tall, centre height `y`.
 * `color(i)` per segment round the ring gives stripes and icing.
 */
export function torus(
  m: Mesher,
  cx: number,
  y: number,
  cz: number,
  R: number,
  a: number,
  b: number,
  color: (i: number, j: number) => number,
  paint: (i: number, j: number) => boolean = () => false,
): void {
  const nu = m.lod === 0 ? 20 : 10;
  const nv = m.lod === 0 ? 7 : 4;
  const at = (i: number, j: number): [Vec3, Vec3] => {
    const u = (i / nu) * Math.PI * 2;
    const v = (j / nv) * Math.PI * 2;
    const rr = R + Math.cos(v) * a;
    return [
      [cx + Math.cos(u) * rr, y + Math.sin(v) * b, cz + Math.sin(u) * rr],
      [
        (Math.cos(u) * Math.cos(v)) / a,
        Math.sin(v) / b,
        (Math.sin(u) * Math.cos(v)) / a,
      ],
    ];
  };
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      const hint = at(i + 0.5, j + 0.5)[1];
      const col = color(Math.floor((i * 24) / nu), Math.floor((j * 8) / nv));
      const pa = paint(Math.floor((i * 24) / nu), Math.floor((j * 8) / nv));
      const face = (x: number, k: number, z: number): void =>
        m.tri(q[x][0], q[k][0], q[z][0], col, hint, pa, undefined, [
          q[x][1],
          q[k][1],
          q[z][1],
        ]);
      face(0, 1, 2);
      face(0, 2, 3);
    }
}
