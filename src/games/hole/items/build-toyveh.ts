import type { Builder } from './build-small';
import type { Mesher, Vec3 } from './kit';
import { F, STOCK, T, dot, ell, shade, tube, type Frac } from './kit-toy';

/**
 * Toy Emporium builders, part 2: toy vehicles and rides, fairground, robots,
 * rockets, outdoor / inflatables and the big store trucks. Fractions of w x d x h;
 * vehicles run along X and face +X, robots and floats face +Z (floats along X).
 */
/** Recipes are drawn by proportion and fitted to the catalog size. */
const mk =
  (fn: (f: Frac, v: number) => void): Builder =>
  (m, v, w, d, h) =>
    m.fitted(w, d, h, (mm) => fn(F(mm, w, d, h), v));

// ---------------------------------------------------------------- shared shapes (metres)

const TREAD = 0x565b66;

/** Rounded body along X: `w` long, `h` tall, `d` deep, standing on y0. A soft box on the simple mesh. */
function pill(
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
function pod(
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

/** A capsule on the full mesh, an open five-sided stick on the simple one. */
function stick(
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

/** A flat convex outline in x / y, `t` thick around z (fins, wings, stars). */
function prism(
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
function star(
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

/** Round bolt heads on a face looking +Z. Full mesh only. */
function bolts(
  m: Mesher,
  z: number,
  r: number,
  color: number,
  ...at: [number, number][]
): void {
  if (m.lod === 1) return;
  for (const [x, y] of at) dot(m, x, y, z, r, color, 6);
}

/** Toy wheel on an axle along Z: fat rounded tyre with tread bars, hub cap and boss. */
function tyre(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  r: number,
  wd: number,
  hub: number = T.light,
  treads = true,
): void {
  const sgn = z >= 0 ? 1 : -1;
  if (m.lod === 1) {
    m.cyl(x, y, z, r, r, wd, 8, T.rubber, { axis: 'z' });
    return;
  }
  m.lathe(
    x,
    y,
    z,
    [
      [r * 0.55, -wd / 2],
      [r * 0.9, -wd / 2],
      [r, -wd * 0.3],
      [r, wd * 0.3],
      [r * 0.9, wd / 2],
      [r * 0.55, wd / 2],
    ],
    T.rubber,
    { axis: 'z', seg: treads ? 12 : 10, mat: 'matte' },
  );
  const face = z + sgn * (wd / 2 + 0.006);
  for (let i = 0; i < (treads ? 9 : 0); i++) {
    const a = (i / 9) * Math.PI * 2;
    const p = (da: number, dz: number): Vec3 => [
      x + Math.cos(a + da) * (r * 1.035),
      y + Math.sin(a + da) * (r * 1.035),
      z + dz,
    ];
    m.quad(
      p(-0.11, -wd * 0.28),
      p(0.11, -wd * 0.28),
      p(0.11, wd * 0.28),
      p(-0.11, wd * 0.28),
      TREAD,
      [Math.cos(a), Math.sin(a), 0],
    );
  }
  dot2(m, x, y, face, r * 0.56, hub, sgn, 10);
  dot2(m, x, y, face + sgn * 0.008, r * 0.18, T.steelDark, sgn, 6);
}

/** A disc facing +Z (`sgn` 1) or -Z (-1). */
function dot2(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  r: number,
  color: number,
  sgn: number,
  n = 8,
): void {
  const at = (i: number): Vec3 => {
    const a = (i / n) * Math.PI * 2;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
  };
  for (let i = 0; i < n; i++)
    m.tri([x, y, z], at(i), at(i + 1), color, [0, 0, sgn]);
}

/** Wheel placed in fractions: centre (x, y, z), radius as a fraction of h, width of d. */
function roll(
  f: Frac,
  x: number,
  y: number,
  z: number,
  r: number,
  wd: number,
  hub?: number,
  treads?: boolean,
): void {
  tyre(f.m, x * f.w, y * f.h, z * f.d, r * f.h, wd * f.d, hub, treads);
}

/**
 * Inflated ring lying flat: ring radius `R`, tube `a` across and `b` tall, centre height `y`.
 * `color(i)` per segment round the ring gives stripes and icing.
 */
function torus(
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
  const nu = m.lod === 0 ? 24 : 10;
  const nv = m.lod === 0 ? 8 : 4;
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

// ---------------------------------------------------------------- vehicles

interface CarOpts {
  body: number;
  paint?: boolean;
  g: number;
  bodyH: number;
  cabX: number;
  cabW: number;
  cabH: number;
  r: number;
  wheelX: number;
  number?: number;
}

/** Chunky toy car: rounded body and roof, window band, bumpers, fat wheels, lamps, a sticker. */
function car(f: Frac, o: CarOpts): void {
  const { w, d, h, m } = f;
  const paint = !!o.paint;
  const y1 = o.g + o.bodyH;
  pill(m, 0, o.g * h, 0, 0.96 * w, o.bodyH * h, 0.82 * d, o.body, paint);
  const cabH = 1 - y1;
  // glass band, pillars and a domed roof
  pod(
    m,
    o.cabX * w,
    (y1 - 0.02) * h,
    0,
    o.cabW * w,
    cabH * 0.72 * h,
    0.7 * d,
    T.glassDark,
    false,
    0.84,
  );
  pod(
    m,
    o.cabX * w,
    (y1 + cabH * 0.62) * h,
    0,
    o.cabW * 0.88 * w,
    cabH * 0.38 * h,
    0.66 * d,
    o.body,
    paint,
    0.8,
  );
  f.box(o.cabX, y1, 0, 0.05, cabH * 0.66, 0.72, o.body, { paint });
  for (const sx of [-1, 1])
    f.box(sx * 0.48, o.g, 0, 0.05, 0.09, 0.66, T.steel, { mat: 'metal' });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) roll(f, sx * o.wheelX, o.r, sz * 0.43, o.r, 0.15);
  for (const sz of [-1, 1]) {
    ell(
      m,
      0.478 * w,
      (o.g + o.bodyH * 0.6) * h,
      sz * 0.24 * d,
      0.02 * w,
      0.07 * h,
      0.07 * d,
      T.lamp,
      { seg: 8, rings: 4 },
    );
    f.box(-0.485, o.g + o.bodyH * 0.45, sz * 0.24, 0.02, 0.08, 0.14, T.red);
  }
  // racing stripe over the bonnet, a star on each door
  f.box(0.31, y1 - 0.02, 0, 0.26, 0.075, 0.14, T.white, { hard: true });
  star(
    m,
    o.cabX * w,
    (o.g + o.bodyH * 0.52) * h,
    0.412 * d,
    o.bodyH * 0.34 * h,
    o.number ?? T.white,
  );
}

/** Toy lorry: rounded cab with a big windscreen and a load box. */
function truck(
  f: Frac,
  cab: number,
  load: number,
  paint = false,
  long = 0.62,
): void {
  const { w, d, h, m } = f;
  const cw = 1 - long - 0.03;
  const cx = 0.5 - cw / 2;
  f.box(0, 0.13, 0, 0.96, 0.09, 0.66, T.dark);
  pill(m, cx * w, 0.19 * h, 0, cw * w, 0.3 * h, 0.82 * d, cab, paint);
  pod(
    m,
    (cx - cw * 0.08) * w,
    0.46 * h,
    0,
    cw * 0.8 * w,
    0.25 * h,
    0.74 * d,
    T.glassDark,
    false,
    0.86,
  );
  pod(
    m,
    (cx - cw * 0.1) * w,
    0.68 * h,
    0,
    cw * 0.76 * w,
    0.11 * h,
    0.74 * d,
    cab,
    paint,
    0.8,
  );
  pill(
    m,
    (-0.5 + long / 2) * w,
    0.22 * h,
    0,
    long * w,
    0.78 * h,
    0.84 * d,
    load,
    false,
    0.22,
    0.86,
  );
  for (const x of [0.5 - cw * 0.45, -0.5 + long * 0.18, -0.5 + long * 0.68])
    for (const sz of [-1, 1]) roll(f, x, 0.14, sz * 0.43, 0.14, 0.15);
  for (const sz of [-1, 1])
    ell(
      m,
      0.485 * w,
      0.3 * h,
      sz * 0.26 * d,
      0.016 * w,
      0.05 * h,
      0.07 * d,
      T.lamp,
      { seg: 8, rings: 4 },
    );
  f.box(0.493, 0.2, 0, 0.03, 0.07, 0.7, T.steel, { mat: 'metal' });
}

/** Ladder lying on two posts along X. */
function ladder(f: Frac, x0: number, x1: number, y: number): void {
  const len = x1 - x0;
  for (const sz of [-1, 1])
    f.box((x0 + x1) / 2, y, sz * 0.16, len, 0.04, 0.05, T.light, {
      mat: 'metal',
    });
  const n = f.m.lod === 0 ? 7 : 3;
  for (let i = 0; i < n; i++)
    f.box(
      x0 + (len * (i + 0.5)) / n,
      y + 0.006,
      0,
      0.022,
      0.025,
      0.3,
      T.steel,
      { hard: true },
    );
}

function fireEngine(f: Frac, long: number): void {
  const { w, d, h, m } = f;
  truck(f, T.red, T.red, false, long);
  ladder(f, -0.47, -0.47 + long * 0.94, 1.0);
  f.box(-0.4, 0.94, 0, 0.05, 0.08, 0.2, T.steelDark);
  // a white stripe, hose reel and beacon
  f.box(-0.5 + long / 2, 0.42, 0.425, long * 0.84, 0.09, 0.012, T.white, {
    hard: true,
  });
  m.cyl(
    -0.3 * w,
    0.68 * h,
    0.43 * d,
    0.14 * h,
    0.14 * h,
    0.03 * d,
    12,
    T.gold,
    { axis: 'z' },
  );
  dot(m, -0.3 * w, 0.68 * h, 0.458 * d, 0.06 * h, T.dark);
  ell(m, 0.31 * w, 0.82 * h, 0, 0.035 * w, 0.07 * h, 0.09 * d, 0x3aa0ff, {
    seg: 8,
    rings: 4,
  });
}

/** Toy locomotive and two wagons: boiler with brass bands, flared chimney, cab, cow catcher. */
function train(f: Frac, load: number): void {
  const { w, d, h, m } = f;
  const mn = Math.min(w, d);
  f.box(0.19, 0.17, 0, 0.6, 0.1, 0.66, T.navy);
  m.cyl(0.29 * w, 0.46 * h, 0, 0.34 * mn, 0.34 * mn, 0.34 * w, 14, T.blue, {
    axis: 'x',
  });
  for (const x of [0.17, 0.3, 0.43])
    m.cyl(x * w, 0.46 * h, 0, 0.355 * mn, 0.355 * mn, 0.016 * w, 14, T.gold, {
      axis: 'x',
      mat: 'metal',
      hard: true,
    });
  m.cyl(0.47 * w, 0.46 * h, 0, 0.22 * mn, 0.16 * mn, 0.03 * w, 12, T.dark, {
    axis: 'x',
  });
  m.lathe(
    0.37 * w,
    0.66 * h,
    0,
    [
      [0.1 * mn, 0],
      [0.09 * mn, 0.13 * h],
      [0.17 * mn, 0.24 * h],
      [0.12 * mn, 0.27 * h],
    ],
    T.dark,
    { seg: 10 },
  );
  ell(m, 0.24 * w, 0.73 * h, 0, 0.05 * w, 0.12 * h, 0.14 * d, T.gold, {
    seg: 10,
    rings: 4,
  });
  pod(
    m,
    0.02 * w,
    0.2 * h,
    0,
    0.19 * w,
    0.62 * h,
    0.82 * d,
    T.red,
    false,
    1,
    0.25,
  );
  pod(
    m,
    0.02 * w,
    0.8 * h,
    0,
    0.24 * w,
    0.2 * h,
    0.9 * d,
    T.yellow,
    false,
    0.7,
  );
  f.box(0.02, 0.52, 0.415, 0.11, 0.2, 0.012, T.glassDark, { hard: true });
  prism2(f, 0.49, 0.06, 0.24, 0.6, T.red);
  for (const [x, c] of [
    [-0.19, T.green],
    [-0.39, T.yellow],
  ]) {
    pill(
      m,
      x * w,
      0.19 * h,
      0,
      0.17 * w,
      0.28 * h,
      0.76 * d,
      c,
      false,
      0.25,
      0.86,
    );
    for (let i = 0; i < (m.lod === 0 ? 3 : 1); i++)
      ell(
        m,
        (x + (i - 1) * 0.045) * w,
        (0.5 + (i % 2) * 0.08) * h,
        (i - 1) * 0.12 * d,
        0.042 * w,
        0.11 * h,
        0.15 * d,
        STOCK[(i + load) % 8],
        { seg: 8, rings: 4 },
      );
    f.box(x + 0.095, 0.24, 0, 0.03, 0.04, 0.08, T.dark);
  }
  for (const [x, r] of [
    [0.39, 0.1],
    [0.15, 0.12],
    [0.01, 0.12],
    [-0.135, 0.084],
    [-0.245, 0.084],
    [-0.335, 0.084],
    [-0.445, 0.084],
  ])
    for (const sz of [-1, 1]) roll(f, x, r, sz * 0.43, r, 0.1, T.yellow, false);
}

/** A pointed cow catcher at the front of a locomotive. */
function prism2(
  f: Frac,
  x: number,
  y: number,
  bh: number,
  bd: number,
  color: number,
): void {
  f.box(x - 0.025, y, 0, 0.05, bh * 0.6, bd, color, { taper: 0.6 });
}

function helicopter(f: Frac, color: number, seat: boolean): void {
  const { w, d, h, m } = f;
  ell(m, 0.08 * w, 0.4 * h, 0, 0.25 * w, 0.26 * h, 0.4 * d, color, {
    seg: 14,
    rings: 8,
  });
  ell(
    m,
    0.22 * w,
    0.44 * h,
    0,
    0.14 * w,
    0.19 * h,
    0.34 * d,
    seat ? T.glass : T.glassDark,
    { seg: 12, rings: 7, mat: 'glass' },
  );
  tube(
    m,
    [
      [-0.1 * w, 0.42 * h, 0],
      [-0.3 * w, 0.47 * h, 0],
      [-0.47 * w, 0.54 * h, 0],
    ],
    [0.16 * h, 0.09 * h, 0.05 * h],
    color,
    8,
  );
  prism(
    m,
    [
      [-0.5 * w, 0.48 * h],
      [-0.42 * w, 0.5 * h],
      [-0.45 * w, 0.82 * h],
      [-0.5 * w, 0.82 * h],
    ],
    0.08 * d,
    T.yellow,
  );
  m.cyl(-0.46 * w, 0.6 * h, 0.07 * d, 0.1 * h, 0.1 * h, 0.04 * d, 8, T.light, {
    axis: 'z',
  });
  m.cyl(0.04 * w, 0.62 * h, 0, 0.06 * h, 0.05 * h, 0.3 * h, 8, T.steel, {
    mat: 'metal',
  });
  for (const a of [0.25, 0.25 + Math.PI / 2])
    m.xf(
      0.04 * w,
      (a > 1 ? 0.945 : 0.885) * h,
      0,
      () => m.box(0, 0, 0, 0.74 * w, 0.03 * h, 0.14 * d, T.dark),
      a * 0.5 - 0.2,
    );
  ell(m, 0.055 * w, 0.962 * h, 0, 0.036 * w, 0.04 * h, 0.08 * d, T.red, {
    seg: 8,
    rings: 4,
  });
  for (const sz of [-1, 1]) {
    stick(
      m,
      [-0.2 * w, 0.04 * h, sz * 0.4 * d],
      [0.34 * w, 0.04 * h, sz * 0.4 * d],
      0.035 * h,
      T.steelDark,
    );
    for (const x of [-0.06, 0.2])
      stick(
        m,
        [x * w, 0.05 * h, sz * 0.4 * d],
        [x * w, 0.24 * h, sz * 0.22 * d],
        0.022 * h,
        T.steel,
      );
  }
  star(m, 0.0, 0.4 * h, 0.405 * d, 0.1 * h, T.white);
}

// ---------------------------------------------------------------- robots

/** Glossy toy robot facing +Z: rounded trunk with a dashboard, goggle eyes, ribbed limbs, grip hands. */
export function humanoid(
  f: Frac,
  body: number,
  trim: number,
  eye: number,
  paint: boolean,
  detail = 0,
): void {
  const { w, d, h, m } = f;
  const full = m.lod === 0;
  const zf = (k: number) => k * d;
  for (const sx of [-1, 1]) {
    pod(
      m,
      sx * 0.21 * w,
      0,
      zf(0.07),
      0.32 * w,
      0.11 * h,
      0.66 * d,
      T.dark,
      false,
      0.78,
    );
    m.cyl(sx * 0.21 * w, 0.09 * h, 0, 0.11 * w, 0.11 * w, 0.29 * h, 10, trim, {
      mat: 'metal',
    });
    if (full) {
      for (const y of [0.16, 0.25])
        m.cyl(
          sx * 0.21 * w,
          y * h,
          0,
          0.13 * w,
          0.13 * w,
          0.03 * h,
          10,
          T.steel,
          { hard: true, mat: 'metal' },
        );
      bolts(
        m,
        zf(0.39),
        0.022 * w,
        T.light,
        [sx * 0.15 * w, 0.045 * h],
        [sx * 0.27 * w, 0.045 * h],
      );
    }
  }
  pod(m, 0, 0.34 * h, 0, 0.56 * w, 0.34 * h, 0.66 * d, body, paint, 1.1);
  // dashboard: screen, dial and three push buttons
  const face = zf(0.36) + 0.02;
  f.box(0, 0.45, 0.335, 0.36, 0.17, 0.05, T.light, { bevel: 0.02 });
  f.box(-0.06, 0.515, 0.36, 0.18, 0.08, 0.016, eye, { glow: true, hard: true });
  dot(m, 0.1 * w, 0.555 * h, face, 0.045 * w, T.white, 10);
  if (full) {
    f.box(0.1, 0.55, 0.372, 0.012, 0.04, 0.008, T.red, { hard: true });
    for (let i = 0; i < 3; i++)
      dot(m, (-0.1 + i * 0.1) * w, 0.48 * h, face, 0.028 * w, STOCK[i], 8);
    bolts(
      m,
      zf(0.335),
      0.02 * w,
      T.light,
      [-0.22 * w, 0.64 * h],
      [0.22 * w, 0.64 * h],
      [-0.2 * w, 0.39 * h],
      [0.2 * w, 0.39 * h],
    );
  }
  // shoulders, arms and grips
  for (const sx of [-1, 1]) {
    if (full)
      ell(m, sx * 0.36 * w, 0.6 * h, 0, 0.11 * w, 0.085 * h, 0.2 * d, trim, {
        seg: 10,
        rings: 6,
      });
    else f.box(sx * 0.36, 0.53, 0, 0.2, 0.14, 0.36, trim);
    stick(
      m,
      [sx * 0.39 * w, 0.58 * h, 0],
      [sx * 0.43 * w, 0.42 * h, zf(0.06)],
      0.05 * w,
      T.steel,
      { mat: 'metal' },
    );
    stick(
      m,
      [sx * 0.43 * w, 0.42 * h, zf(0.06)],
      [sx * 0.43 * w, 0.3 * h, zf(0.2)],
      0.075 * w,
      body,
      { paint },
    );
    for (const k of [-1, 1])
      f.box(sx * 0.43 + k * 0.045, 0.21, 0.22, 0.04, 0.09, 0.2, T.dark);
  }
  // head: neck, rounded skull, ear discs, goggle eyes, grille, antenna
  m.cyl(0, 0.66 * h, 0, 0.11 * w, 0.11 * w, 0.08 * h, 8, T.steel, {
    mat: 'metal',
  });
  pod(m, 0, 0.72 * h, 0, 0.46 * w, 0.21 * h, 0.5 * d, body, paint, 0.92, 0.55);
  for (const sx of [-1, 1]) {
    if (full) {
      m.cyl(
        sx * 0.245 * w,
        0.82 * h,
        0,
        0.055 * h,
        0.055 * h,
        0.05 * w,
        10,
        trim,
        { axis: 'x' },
      );
    }
    m.cyl(
      sx * 0.11 * w,
      0.845 * h,
      zf(0.25),
      0.075 * w,
      0.075 * w,
      0.04 * d,
      12,
      T.white,
      { axis: 'z' },
    );
    dot(m, sx * 0.105 * w, 0.845 * h, zf(0.27) + 0.006, 0.048 * w, eye, 10);
    if (full)
      dot(m, sx * 0.09 * w, 0.855 * h, zf(0.27) + 0.012, 0.016 * w, T.white, 6);
  }
  f.box(0, 0.745, 0.25, 0.24, 0.045, 0.02, T.dark, { hard: true });
  if (full)
    for (let i = -2; i <= 2; i++)
      f.box(i * 0.042, 0.752, 0.264, 0.014, 0.03, 0.012, T.light, {
        hard: true,
      });
  if (full)
    m.cyl(0, 0.92 * h, 0, 0.018 * w, 0.018 * w, 0.06 * h, 6, T.steel, {
      mat: 'metal',
    });
  if (full)
    ell(m, 0, 0.98 * h, 0, 0.05 * w, 0.028 * h, 0.09 * d, T.red, {
      seg: 8,
      rings: 5,
    });
  else f.box(0, 0.95, 0, 0.09, 0.05, 0.14, T.red);
  if (detail >= 1) {
    pod(
      m,
      0,
      0.42 * h,
      zf(-0.38),
      0.42 * w,
      0.26 * h,
      0.16 * d,
      trim,
      false,
      0.85,
    );
    for (const sx of [-1, 1]) {
      if (full) {
        m.cyl(
          sx * 0.11 * w,
          0.66 * h,
          zf(-0.4),
          0.06 * w,
          0.06 * w,
          0.09 * h,
          8,
          T.steelDark,
        );
      }
      if (full)
        ell(m, sx * 0.39 * w, 0.66 * h, 0, 0.1 * w, 0.055 * h, 0.22 * d, body, {
          seg: 10,
          rings: 5,
          paint,
        });
    }
  }
  if (detail >= 2) {
    for (const sx of full ? [-1, 1] : []) {
      // shoulder launchers and glowing knee lamps
      m.cyl(
        sx * 0.39 * w,
        0.72 * h,
        zf(0.02),
        0.07 * w,
        0.07 * w,
        0.34 * d,
        10,
        T.steelDark,
        { axis: 'z' },
      );
      dot(m, sx * 0.39 * w, 0.72 * h, zf(0.196), 0.045 * w, eye, 8);
      f.box(sx * 0.21, 0.3, 0.2, 0.17, 0.06, 0.07, eye, { glow: true });
    }
    star(m, 0, 0.405 * h, face, 0.05 * w, T.yellow);
  }
}

// ---------------------------------------------------------------- floats

/** Swim ring animal: a glossy ring with a neck, head and tail. */
function floatAnimal(
  f: Frac,
  body: number,
  beak: number,
  extra: 'duck' | 'swan' | 'flamingo' | 'unicorn',
): void {
  const { w, d, h, m } = f;
  torus(
    m,
    -0.08 * w,
    0.18 * h,
    0,
    0.28 * Math.min(w, d),
    0.17 * Math.min(w, d),
    0.18 * h,
    () => body,
  );
  const long = extra !== 'duck';
  const top = long ? 0.82 : 0.72;
  tube(
    m,
    [
      [0.2 * w, 0.2 * h, 0],
      [0.31 * w, 0.36 * h, 0],
      [0.27 * w, 0.54 * h, 0],
      [0.3 * w, top * h, 0],
    ],
    long
      ? [0.2 * h, 0.1 * h, 0.085 * h, 0.09 * h]
      : [0.24 * h, 0.17 * h, 0.14 * h, 0.14 * h],
    body,
    10,
  );
  const hr = long ? 0.16 : 0.22;
  ell(m, 0.32 * w, top * h, 0, hr * 0.85 * w, hr * 0.75 * h, hr * d, body, {
    seg: 14,
    rings: 8,
  });
  ell(
    m,
    (0.32 + hr * 0.8) * w,
    (top - 0.03) * h,
    0,
    0.07 * w,
    0.045 * h,
    0.09 * d,
    beak,
    { seg: 8, rings: 5 },
  );
  for (const sz of [-1, 1]) {
    ell(
      m,
      0.38 * w,
      (top + 0.05) * h,
      sz * hr * 0.86 * d,
      0.026 * w,
      0.034 * h,
      0.022 * d,
      T.black,
      { seg: 8, rings: 4 },
    );
    ell(
      m,
      -0.12 * w,
      0.36 * h,
      sz * 0.31 * d,
      0.19 * w,
      0.13 * h,
      0.07 * d,
      extra === 'unicorn' ? T.sky : shade(body, 0.94),
      { seg: 10, rings: 5, rz: 0.25 },
    );
  }
  tube(
    m,
    [
      [-0.36 * w, 0.24 * h, 0],
      [-0.46 * w, 0.34 * h, 0],
      [-0.5 * w, 0.52 * h, 0],
    ],
    [0.13 * h, 0.08 * h, 0],
    extra === 'unicorn' ? T.purple : body,
    8,
  );
  if (extra === 'unicorn') {
    m.cyl(0.35 * w, (top + 0.09) * h, 0, 0.04 * w, 0.004, 0.2 * h, 8, T.gold, {
      mat: 'metal',
    });
    for (const [i, c] of [T.hotPink, T.purple, T.sky].entries())
      ell(
        m,
        (0.24 - i * 0.025) * w,
        (top + 0.04 - i * 0.14) * h,
        0,
        0.07 * w,
        0.09 * h,
        0.09 * d,
        c,
        { seg: 8, rings: 5 },
      );
  }
  if (extra === 'flamingo')
    ell(
      m,
      0.29 * w,
      (top + 0.11) * h,
      0,
      0.05 * w,
      0.07 * h,
      0.06 * d,
      T.rose,
      { seg: 8, rings: 4 },
    );
  if (extra === 'swan')
    ell(
      m,
      0.29 * w,
      (top + 0.1) * h,
      0,
      0.045 * w,
      0.05 * h,
      0.07 * d,
      T.gold,
      { seg: 8, rings: 4 },
    );
}

/** Inflatable boat: fat tube rim round a floor. */
function raft(f: Frac, family: boolean): void {
  const { w, d, h, m } = f;
  const hull = family ? T.blue : T.yellow;
  f.box(0, 0, 0, 0.78, 0.18, 0.62, T.sky);
  const r = 0.34 * h;
  for (const [y, c] of [
    [r, hull],
    [0.68 * h, family ? T.yellow : T.red],
  ] as [number, number][]) {
    const rr = y > r ? r * 0.55 : r;
    const x = 0.5 * w - r;
    const z = 0.5 * d - r;
    const path: Vec3[] = [
      [-x * 0.7, y, -z],
      [x * 0.7, y, -z],
      [x, y, -z * 0.55],
      [x, y, z * 0.55],
      [x * 0.7, y, z],
      [-x * 0.7, y, z],
      [-x, y, z * 0.55],
      [-x, y, -z * 0.55],
      [-x * 0.7, y, -z],
    ];
    if (m.lod === 0)
      tube(
        m,
        path,
        path.map(() => rr),
        c,
        8,
        c === hull,
      );
    else {
      for (const sz of [-1, 1])
        m.box(0, y - rr, sz * z, 2 * x * (y > r ? 0.9 : 1), 2 * rr, 2 * rr, c, {
          paint: c === hull,
        });
      for (const sx of [-1, 1])
        m.box(sx * x, y - rr * 0.9, 0, 1.8 * rr, 1.8 * rr, 2 * (z - rr), c, {
          paint: c === hull,
        });
    }
  }
  for (const x of family ? [-0.18, 0.18] : [0])
    f.box(x, 0.3, 0, 0.11, 0.36, 0.66, T.orange, { bevel: 0.1 });
  // a paddle across the boat
  stick(
    m,
    [0.06 * w, 0.93 * h, -0.42 * d],
    [0.02 * w, 0.93 * h, 0.42 * d],
    0.035 * h,
    T.woodDark,
  );
  for (const sz of [-1, 1])
    ell(
      m,
      (0.04 - sz * 0.02) * w,
      0.93 * h,
      sz * 0.42 * d,
      0.05 * w,
      0.045 * h,
      0.1 * d,
      T.red,
      { seg: 8, rings: 4 },
    );
}

/** A striped inflatable ball. */
function stripedBall(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  r: number,
  cols: number[],
  /** This colour takes the instance paint. */
  painted?: number,
): void {
  if (m.lod === 1) {
    m.ball(x, y, z, r, r, r, cols[0], {
      seg: 7,
      rings: 4,
      paint: cols[0] === painted,
    });
    return;
  }
  const nu = 12;
  const nv = 8;
  const at = (i: number, j: number): [Vec3, Vec3] => {
    const u = (i / nu) * Math.PI * 2;
    const v = (j / nv) * Math.PI;
    const n: Vec3 = [
      Math.sin(v) * Math.cos(u),
      Math.cos(v),
      Math.sin(v) * Math.sin(u),
    ];
    return [[x + n[0] * r, y + n[1] * r, z + n[2] * r], n];
  };
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      const hint = at(i + 0.5, j + 0.5)[1];
      const col =
        j === 0 || j === nv - 1
          ? T.white
          : cols[Math.floor(i / 2) % cols.length];
      const face = (a: number, b: number, c: number): void =>
        m.tri(
          q[a][0],
          q[b][0],
          q[c][0],
          col,
          hint,
          col === painted,
          undefined,
          [q[a][1], q[b][1], q[c][1]],
        );
      if (j > 0) face(0, 1, 2);
      if (j < nv - 1) face(0, 2, 3);
    }
}

// ---------------------------------------------------------------- builders

export const TOYVEH_BUILDERS: Record<string, Builder> = {
  // ---------------------------------------------------------------- toy vehicles
  toy_car_mini: mk((f) =>
    car(f, {
      body: T.red,
      paint: true,
      g: 0.2,
      bodyH: 0.34,
      cabX: -0.08,
      cabW: 0.5,
      cabH: 0.3,
      r: 0.22,
      wheelX: 0.3,
    }),
  ),
  toy_truck: mk((f) => {
    truck(f, T.red, T.yellow, true);
    star(f.m, -0.19 * f.w, 0.62 * f.h, 0.426 * f.d, 0.15 * f.h, T.red);
    bolts(
      f.m,
      0.426 * f.d,
      0.022 * f.h,
      T.cardboardDark,
      [-0.44 * f.w, 0.34 * f.h],
      [-0.44 * f.w, 0.86 * f.h],
      [0.06 * f.w, 0.34 * f.h],
      [0.06 * f.w, 0.86 * f.h],
    );
  }),
  toy_fire_truck: mk((f) => fireEngine(f, 0.66)),
  train_engine: mk((f) => train(f, 0)),
  rc_car: mk((f) => {
    car(f, {
      body: T.red,
      paint: true,
      g: 0.18,
      bodyH: 0.3,
      cabX: -0.1,
      cabW: 0.42,
      cabH: 0.3,
      r: 0.22,
      wheelX: 0.31,
      number: T.yellow,
    });
    // spoiler and a long aerial with a flag bead
    f.box(-0.44, 0.58, 0, 0.1, 0.05, 0.84, T.dark);
    for (const sz of [-1, 1])
      f.box(-0.43, 0.44, sz * 0.28, 0.035, 0.15, 0.05, T.dark);
    stick(
      f.m,
      [-0.34 * f.w, 0.45 * f.h, -0.3 * f.d],
      [-0.44 * f.w, 0.96 * f.h, -0.3 * f.d],
      0.012 * f.h,
      T.steel,
    );
    ell(
      f.m,
      -0.445 * f.w,
      0.97 * f.h,
      -0.3 * f.d,
      0.025 * f.w,
      0.035 * f.h,
      0.035 * f.d,
      T.yellow,
      { seg: 6, rings: 4 },
    );
  }),
  rc_monster_truck: mk((f) => {
    const { w, d, h, m } = f;
    pill(m, 0, 0.36 * h, 0, 0.86 * w, 0.26 * h, 0.6 * d, T.green);
    pod(
      m,
      -0.06 * w,
      0.6 * h,
      0,
      0.46 * w,
      0.24 * h,
      0.56 * d,
      T.glassDark,
      false,
      0.84,
    );
    pod(
      m,
      -0.07 * w,
      0.8 * h,
      0,
      0.42 * w,
      0.14 * h,
      0.54 * d,
      T.green,
      false,
      0.78,
    );
    for (let i = -1; i <= 1; i++)
      ell(
        m,
        0.04 * w,
        0.95 * h,
        i * 0.16 * d,
        0.035 * w,
        0.035 * h,
        0.05 * d,
        T.lamp,
        { seg: 8, rings: 4 },
      );
    for (const sx of [-1, 1]) {
      f.box(sx * 0.33, 0.24, 0, 0.07, 0.08, 0.66, T.steelDark);
      stick(
        m,
        [sx * 0.33 * w, 0.28 * h, 0],
        [sx * 0.2 * w, 0.46 * h, 0],
        0.04 * h,
        T.yellow,
      );
      for (const sz of [-1, 1])
        roll(f, sx * 0.34, 0.26, sz * 0.4, 0.26, 0.2, T.yellow);
    }
    // flame flashes along the side
    for (let i = 0; i < 3; i++)
      prism(
        m,
        [
          [(0.14 - i * 0.14) * w, 0.43 * h],
          [(0.28 - i * 0.14) * w, 0.49 * h],
          [(0.14 - i * 0.14) * w, 0.55 * h],
          [(0.18 - i * 0.14) * w, 0.49 * h],
        ],
        0.012,
        i % 2 ? T.orange : T.yellow,
      );
    f.box(0.45, 0.42, 0, 0.07, 0.1, 0.5, T.steel, { mat: 'metal' });
  }),
  drone: mk((f) => {
    const { w, d, h, m } = f;
    const full = m.lod === 0;
    ell(m, 0, 0.42 * h, 0, 0.17 * w, 0.24 * h, 0.17 * d, T.white, {
      seg: 14,
      rings: 8,
    });
    ell(m, 0, 0.58 * h, 0, 0.1 * w, 0.14 * h, 0.1 * d, T.red, {
      seg: 10,
      rings: 6,
    });
    if (full) {
      ell(m, 0, 0.24 * h, 0.13 * d, 0.06 * w, 0.14 * h, 0.06 * d, T.dark, {
        seg: 8,
        rings: 5,
      });
      dot(m, 0, 0.24 * h, 0.195 * d, 0.03 * w, T.sky, 8);
    }
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = sx * 0.33 * w;
        const z = sz * 0.33 * d;
        stick(
          m,
          [sx * 0.1 * w, 0.42 * h, sz * 0.1 * d],
          [x, 0.46 * h, z],
          0.035 * w,
          T.steelDark,
        );
        m.cyl(
          x,
          0.32 * h,
          z,
          0.07 * w,
          0.08 * w,
          0.4 * h,
          full ? 10 : 5,
          sz > 0 ? T.red : T.dark,
        );
        if (full)
          m.cyl(x, 0.72 * h, z, 0.018 * w, 0.018 * w, 0.14 * h, 6, T.steel);
        // two-bladed rotor
        m.xf(
          x,
          (0.84 + (sx * sz > 0 ? 0.03 : 0)) * h,
          z,
          () => {
            if (!full) {
              m.box(0, 0, 0, 0.34 * w, 0.02 * h, 0.05 * d, T.light, {
                hard: true,
              });
              return;
            }
            for (const k of [-1, 1])
              ell(
                m,
                k * 0.085 * w,
                0,
                0,
                0.085 * w,
                0.03 * h,
                0.032 * d,
                T.light,
                { seg: 8, rings: 4 },
              );
          },
          sx * sz * 0.55,
        );
        if (full)
          ell(
            m,
            x,
            (0.88 + (sx * sz > 0 ? 0.04 : 0)) * h,
            z,
            0.028 * w,
            0.07 * h,
            0.028 * d,
            T.red,
            { seg: 6, rings: 4 },
          );
      }
    for (const sx of [-1, 1])
      stick(
        m,
        [sx * 0.12 * w, 0.06 * h, -0.16 * d],
        [sx * 0.12 * w, 0.06 * h, 0.16 * d],
        0.018 * w,
        T.dark,
      );
  }),
  rc_helicopter: mk((f) => helicopter(f, T.red, false)),
  toy_plane: mk((f) => {
    const { w, d, h, m } = f;
    tube(
      m,
      [
        [0.42 * w, 0.42 * h, 0],
        [0.26 * w, 0.43 * h, 0],
        [-0.1 * w, 0.42 * h, 0],
        [-0.46 * w, 0.5 * h, 0],
      ],
      [0.2 * h, 0.27 * h, 0.23 * h, 0.07 * h],
      T.white,
      12,
    );
    ell(m, 0.42 * w, 0.42 * h, 0, 0.06 * w, 0.21 * h, 0.07 * d, T.red, {
      seg: 10,
      rings: 6,
    });
    ell(m, 0.14 * w, 0.62 * h, 0, 0.12 * w, 0.14 * h, 0.075 * d, T.glassDark, {
      seg: 10,
      rings: 6,
      mat: 'glass',
    });
    // rounded wings and tail planes
    for (const sz of [-1, 1]) {
      ell(
        m,
        0.04 * w,
        0.38 * h,
        sz * 0.27 * d,
        0.13 * w,
        0.055 * h,
        0.25 * d,
        T.red,
        { seg: 12, rings: 7 },
      );
      ell(
        m,
        0.04 * w,
        0.4 * h,
        sz * 0.46 * d,
        0.075 * w,
        0.06 * h,
        0.05 * d,
        T.yellow,
        { seg: 8, rings: 5 },
      );
      ell(
        m,
        -0.4 * w,
        0.5 * h,
        sz * 0.12 * d,
        0.075 * w,
        0.04 * h,
        0.12 * d,
        T.red,
        { seg: 10, rings: 5 },
      );
      star(m, 0.04 * w, 0.448 * h, sz * 0.3 * d, 0.055 * w, T.white, true);
      m.cyl(
        0.0,
        0.1 * h,
        sz * 0.14 * d,
        0.1 * h,
        0.1 * h,
        0.04 * d,
        8,
        T.rubber,
        { axis: 'z' },
      );
      stick(
        m,
        [0.02 * w, 0.14 * h, sz * 0.12 * d],
        [0.05 * w, 0.34 * h, sz * 0.06 * d],
        0.025 * h,
        T.steel,
      );
      for (let i = 0; i < 3; i++)
        dot(
          m,
          (0.1 - i * 0.09) * w,
          0.46 * h,
          sz > 0 ? (0.098 - i * 0.003) * d : -0.2 * d,
          0.014 * w,
          T.sky,
          8,
        );
    }
    prism(
      m,
      [
        [-0.48 * w, 0.52 * h],
        [-0.34 * w, 0.52 * h],
        [-0.45 * w, 1.0 * h],
        [-0.5 * w, 1.0 * h],
      ],
      0.035 * d,
      T.red,
    );
    for (const a of [0.6, 0.6 + Math.PI])
      m.xf(
        0.485 * w,
        0.42 * h,
        0,
        () =>
          ell(m, 0, 0.17 * h, 0, 0.012 * w, 0.17 * h, 0.025 * d, T.dark, {
            seg: 8,
            rings: 5,
          }),
        0,
        a,
      );
    ell(m, 0.49 * w, 0.42 * h, 0, 0.022 * w, 0.06 * h, 0.022 * d, T.yellow, {
      seg: 8,
      rings: 4,
    });
  }),
  train_set_loop: mk((f) => {
    const { w, d, h, m } = f;
    f.box(0, 0, 0, 1, 0.34, 1, T.green, { bevel: 0.08 });
    // an oval of rails with sleepers
    const rx = 0.38;
    const rz = 0.36;
    const oval = (a: number, k: number): Vec3 => [
      Math.cos(a) * rx * k * w,
      0.37 * h,
      Math.sin(a) * rz * k * d,
    ];
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const p = oval(a, 1);
      m.xf(
        p[0],
        0.34 * h,
        p[2],
        () =>
          m.box(0, 0, 0, 0.16 * w, 0.04 * h, 0.035 * d, T.woodDark, {
            hard: true,
          }),
        -Math.atan2(Math.sin(a) * rx, Math.cos(a) * rz),
      );
    }
    for (const k of [0.9, 1.1]) {
      const path = Array.from({ length: 25 }, (_, i) =>
        oval((i / 24) * Math.PI * 2, k),
      );
      tube(
        m,
        path,
        path.map(() => 0.035 * h),
        T.steel,
        5,
      );
    }
    for (const [x, c] of [
      [-0.13, T.blue],
      [0.02, T.yellow],
      [0.17, T.red],
    ]) {
      pill(
        m,
        x * w,
        0.45 * h,
        rz * d,
        0.13 * w,
        0.24 * h,
        0.12 * d,
        c,
        false,
        0.35,
        0.85,
      );
      for (const sz of [-1, 1])
        for (const sx of [-0.04, 0.04])
          m.cyl(
            (x + sx) * w,
            0.46 * h,
            (rz + sz * 0.065) * d,
            0.07 * h,
            0.07 * h,
            0.022 * d,
            8,
            T.gold,
            { axis: 'z' },
          );
    }
    pod(
      m,
      0.19 * w,
      0.66 * h,
      rz * d,
      0.07 * w,
      0.2 * h,
      0.1 * d,
      T.red,
      false,
      0.9,
    );
    m.cyl(0.13 * w, 0.66 * h, rz * d, 0.022 * w, 0.03 * w, 0.14 * h, 8, T.dark);
    // station house, hill with a tunnel look and round trees
    pod(
      m,
      0.08 * w,
      0.32 * h,
      -0.08 * d,
      0.2 * w,
      0.34 * h,
      0.16 * d,
      T.cream,
      false,
      1,
      0.2,
    );
    m.cyl(0.08 * w, 0.64 * h, -0.08 * d, 0.15 * w, 0.012, 0.36 * h, 4, T.red);
    f.box(0.08, 0.34, 0.005, 0.05, 0.2, 0.012, T.brown, { hard: true });
    for (const [x, z, k] of [
      [-0.18, -0.1, 1],
      [-0.08, 0.06, 0.75],
      [-0.24, 0.1, 0.6],
    ]) {
      m.cyl(x * w, 0.32 * h, z * d, 0.012 * w, 0.012 * w, 0.2 * h, 6, T.brown);
      ell(
        m,
        x * w,
        (0.48 + 0.2 * k) * h,
        z * d,
        0.075 * k * w,
        0.26 * k * h,
        0.075 * k * d,
        T.leaf,
        { seg: 10, rings: 6, mat: 'foliage' },
      );
    }
  }),
  race_track_set: mk((f) => {
    const { w, d, h, m } = f;
    f.box(0, 0, 0, 1, 0.06, 1, T.navy, { bevel: 0.1 });
    // an orange track loop with a raised bridge and kerbs
    const at = (i: number): Vec3 => {
      const a = (i / 28) * Math.PI * 2;
      const up = Math.max(0, -Math.sin(a)) ** 2;
      return [
        Math.cos(a) * 0.38 * w,
        (0.1 + 0.62 * up) * h,
        Math.sin(a) * 0.34 * d,
      ];
    };
    for (let i = 0; i < 28; i++) {
      const p = at(i);
      const q = at(i + 1);
      const side = (v: Vec3, k: number): Vec3 => {
        const l = Math.hypot(v[0] / w, v[2] / d) || 1;
        return [v[0] * (1 + (k * 0.11) / l), v[1], v[2] * (1 + (k * 0.11) / l)];
      };
      m.quad(
        side(p, -1),
        side(p, 1),
        side(q, 1),
        side(q, -1),
        T.orange,
        [0, 1, 0],
      );
      for (const k of [-1, 1]) {
        const a = side(p, k);
        const b = side(q, k);
        m.quad(
          a,
          b,
          [b[0], b[1] + 0.09 * h, b[2]],
          [a[0], a[1] + 0.09 * h, a[2]],
          i % 2 ? T.white : T.red,
          [a[0] * k, 0, a[2] * k],
        );
        m.quad(
          a,
          b,
          [b[0], b[1] + 0.09 * h, b[2]],
          [a[0], a[1] + 0.09 * h, a[2]],
          i % 2 ? T.white : T.red,
          [-a[0] * k, 0, -a[2] * k],
        );
      }
    }
    for (const x of [-0.14, 0.14])
      m.cyl(
        x * w,
        0.05 * h,
        -0.32 * d,
        0.03 * w,
        0.02 * w,
        0.62 * h,
        8,
        T.yellow,
      );
    for (const [x, z, c] of [
      [-0.12, 0.34, T.sky],
      [0.14, 0.34, T.lime],
    ]) {
      pill(m, x * w, 0.15 * h, z * d, 0.14 * w, 0.09 * h, 0.11 * d, c);
      pod(
        m,
        (x - 0.01) * w,
        0.22 * h,
        z * d,
        0.06 * w,
        0.08 * h,
        0.08 * d,
        T.glassDark,
        false,
        0.7,
      );
      for (const sz of [-1, 1])
        for (const sx of [-0.045, 0.045])
          tyre(
            m,
            (x + sx) * w,
            0.14 * h,
            (z + sz * 0.058) * d,
            0.038 * h,
            0.022 * d,
          );
    }
    // start arch with chequered flags
    for (const z of [0.22, 0.46])
      m.cyl(0.3 * w, 0.05 * h, z * d, 0.02 * w, 0.02 * w, 0.82 * h, 8, T.white);
    f.box(0.3, 0.84, 0.34, 0.05, 0.16, 0.3, T.white, { bevel: 0.03 });
    for (let i = 0; i < 5; i++)
      f.box(
        0.3,
        i % 2 ? 0.845 : 0.91,
        0.22 + i * 0.06,
        0.056,
        0.06,
        0.05,
        T.dark,
        { hard: true },
      );
  }),
  ride_on_car: mk((f) => {
    car(f, {
      body: T.red,
      paint: true,
      g: 0.16,
      bodyH: 0.34,
      cabX: -0.05,
      cabW: 0.48,
      cabH: 0.3,
      r: 0.18,
      wheelX: 0.31,
    });
  }),
  ride_on_jeep: mk((f) => {
    const { w, d, h, m } = f;
    pill(
      m,
      0,
      0.22 * h,
      0,
      0.94 * w,
      0.3 * h,
      0.8 * d,
      T.green,
      true,
      0.25,
      0.84,
    );
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        roll(f, sx * 0.32, 0.18, sz * 0.43, 0.18, 0.15);
        pill(
          m,
          sx * 0.32 * w,
          0.36 * h,
          sz * 0.43 * d,
          0.24 * w,
          0.08 * h,
          0.14 * d,
          T.dark,
          false,
          0.6,
          0.6,
        );
      }
    // windscreen frame, seats, wheel, roll cage and a paint roof
    for (const sz of [-1, 1]) {
      f.box(0.08, 0.5, sz * 0.34, 0.035, 0.26, 0.05, T.dark);
      stick(
        m,
        [-0.3 * w, 0.5 * h, sz * 0.34 * d],
        [-0.28 * w, 0.86 * h, sz * 0.34 * d],
        0.024 * h,
        T.dark,
      );
      pod(
        m,
        -0.18 * w,
        0.5 * h,
        sz * 0.18 * d,
        0.1 * w,
        0.24 * h,
        0.24 * d,
        T.tan,
      );
    }
    f.box(0.08, 0.56, 0, 0.02, 0.18, 0.64, T.glass, {
      hard: true,
      glass: true,
    });
    f.box(0.08, 0.74, 0, 0.04, 0.035, 0.74, T.dark);
    m.cyl(
      -0.0 * w,
      0.56 * h,
      0.18 * d,
      0.075 * h,
      0.075 * h,
      0.022 * w,
      10,
      T.dark,
      { axis: 'x' },
    );
    pod(
      m,
      -0.1 * w,
      0.84 * h,
      0,
      0.46 * w,
      0.16 * h,
      0.76 * d,
      T.yellow,
      true,
      0.82,
    );
    for (const sz of [-1, 1])
      ell(
        m,
        0.47 * w,
        0.4 * h,
        sz * 0.24 * d,
        0.022 * w,
        0.065 * h,
        0.085 * d,
        T.lamp,
        { seg: 8, rings: 4 },
      );
    for (let i = -2; i <= 2; i++)
      f.box(0.475, 0.3, i * 0.05, 0.012, 0.16, 0.022, T.dark, { hard: true });
    m.cyl(-0.485 * w, 0.42 * h, 0, 0.13 * h, 0.13 * h, 0.04 * w, 12, T.rubber, {
      axis: 'x',
    });
    star(m, -0.04 * w, 0.37 * h, 0.405 * d, 0.1 * h, T.white);
  }),
  go_kart: mk((f) => {
    const { w, d, h, m } = f;
    pill(m, 0, 0.1 * h, 0, 0.94 * w, 0.12 * h, 0.6 * d, T.dark, false, 0.2);
    pill(
      m,
      0.3 * w,
      0.17 * h,
      0,
      0.34 * w,
      0.2 * h,
      0.52 * d,
      T.red,
      true,
      0.55,
      0.5,
    );
    for (const sz of [-1, 1])
      pill(
        m,
        -0.04 * w,
        0.14 * h,
        sz * 0.3 * d,
        0.4 * w,
        0.18 * h,
        0.2 * d,
        T.red,
        true,
        0.5,
      );
    pod(
      m,
      -0.22 * w,
      0.2 * h,
      0,
      0.22 * w,
      0.2 * h,
      0.4 * d,
      T.dark,
      false,
      1,
      0.5,
    );
    m.xf(
      -0.32 * w,
      0.34 * h,
      0,
      () => pod(m, 0, 0, 0, 0.07 * w, 0.48 * h, 0.36 * d, T.dark, false, 0.8),
      0,
      0,
      0.22,
    );
    stick(
      m,
      [0.14 * w, 0.3 * h, 0],
      [0.02 * w, 0.62 * h, 0],
      0.03 * h,
      T.steel,
    );
    m.xf(
      0.01 * w,
      0.66 * h,
      0,
      () => torus(m, 0, 0, 0, 0.13 * h, 0.035 * h, 0.035 * h, () => T.dark),
      0,
      0,
      -1.0,
    );
    // engine block with a silver exhaust, rear wing with number disc
    pod(
      m,
      -0.42 * w,
      0.2 * h,
      0,
      0.13 * w,
      0.28 * h,
      0.34 * d,
      T.steelDark,
      false,
      0.8,
    );
    stick(
      m,
      [-0.4 * w, 0.34 * h, -0.2 * d],
      [-0.48 * w, 0.62 * h, -0.2 * d],
      0.045 * h,
      T.steel,
      { mat: 'metal' },
    );
    pill(
      m,
      -0.45 * w,
      0.82 * h,
      0,
      0.1 * w,
      0.12 * h,
      0.82 * d,
      T.yellow,
      false,
      0.3,
      0.8,
    );
    for (const sz of [-1, 1])
      f.box(-0.45, 0.4, sz * 0.22, 0.03, 0.44, 0.045, T.steel);
    for (const sx of [-0.33, 0.33])
      for (const sz of [-1, 1])
        roll(
          f,
          sx,
          sx < 0 ? 0.17 : 0.14,
          sz * 0.43,
          sx < 0 ? 0.17 : 0.14,
          sx < 0 ? 0.17 : 0.13,
          T.yellow,
        );
    m.cyl(0.32 * w, 0.355 * h, 0, 0.09 * h, 0.09 * h, 0.03 * h, 12, T.white);
    star(m, 0.32 * w, 0.4 * h, 0, 0.065 * h, T.red, true);
  }),
  ride_on_fire_engine: mk((f) => fireEngine(f, 0.62)),
  ride_on_helicopter: mk((f) => helicopter(f, T.blue, true)),
  kiddie_train_ride: mk((f) => train(f, 3)),
  carousel_mini: carousel,
  carousel_big: carousel,
  ferris_wheel_mini: ferris,
  ferris_wheel_giant: ferris,
  railway_table: mk((f) => railway(f, 3)),
  model_railway: mk((f) => railway(f, 6)),
  railway_world: mk((f) => railway(f, 9)),
  // ---------------------------------------------------------------- robots
  wind_up_robot: mk((f) => {
    const { w, d, h, m } = f;
    for (const sx of [-1, 1])
      pod(
        m,
        sx * 0.2 * w,
        0,
        0.06 * d,
        0.3 * w,
        0.14 * h,
        0.66 * d,
        T.red,
        false,
        0.8,
      );
    pod(m, 0, 0.13 * h, 0, 0.74 * w, 0.4 * h, 0.74 * d, T.steel, false, 0.9);
    pod(
      m,
      0,
      0.54 * h,
      0,
      0.56 * w,
      0.33 * h,
      0.56 * d,
      T.sky,
      false,
      0.86,
      0.55,
    );
    // chest plate with a gear and two lamps
    f.box(0, 0.2, 0.37, 0.4, 0.24, 0.06, T.yellow, { bevel: 0.015 });
    dot(m, -0.06 * w, 0.32 * h, 0.4 * d + 0.006, 0.09 * w, T.steelDark, 8);
    dot(m, -0.06 * w, 0.32 * h, 0.4 * d + 0.012, 0.035 * w, T.white, 6);
    dot(m, 0.12 * w, 0.37 * h, 0.4 * d + 0.006, 0.035 * w, T.red, 6);
    dot(m, 0.12 * w, 0.27 * h, 0.4 * d + 0.006, 0.035 * w, T.green, 6);
    for (const sx of [-1, 1]) {
      m.cyl(
        sx * 0.14 * w,
        0.72 * h,
        0.27 * d,
        0.1 * w,
        0.1 * w,
        0.06 * d,
        10,
        T.white,
        { axis: 'z' },
      );
      dot(m, sx * 0.13 * w, 0.72 * h, 0.3 * d + 0.006, 0.06 * w, T.black, 8);
      ell(
        m,
        sx * 0.43 * w,
        0.34 * h,
        0.08 * d,
        0.075 * w,
        0.14 * h,
        0.13 * d,
        T.red,
        { seg: 8, rings: 5 },
      );
    }
    m.cyl(0, 0.86 * h, 0, 0.03 * w, 0.03 * w, 0.09 * h, 6, T.steelDark);
    ell(m, 0, 0.96 * h, 0, 0.08 * w, 0.05 * h, 0.14 * d, T.red, {
      seg: 8,
      rings: 5,
    });
    // butterfly key sticking out of the side
    m.cyl(
      -0.43 * w,
      0.36 * h,
      -0.08 * d,
      0.03 * h,
      0.03 * h,
      0.14 * w,
      6,
      T.gold,
      { axis: 'x', mat: 'metal' },
    );
    for (const k of [-1, 1])
      ell(
        m,
        -0.49 * w,
        (0.36 + k * 0.13) * h,
        -0.08 * d,
        0.03 * w,
        0.11 * h,
        0.17 * d,
        T.gold,
        { seg: 10, rings: 5, mat: 'metal' },
      );
  }),
  robot_toy: mk((f) => humanoid(f, T.red, T.steel, T.yellow, true)),
  robot_action: mk((f) => humanoid(f, T.blue, T.light, T.lime, false, 1)),
  robot_big: mk((f) => humanoid(f, T.orange, T.steelDark, T.sky, true, 2)),
  robot_giant: mk((f) => humanoid(f, T.teal, T.steelDark, T.yellow, false, 2)),
  robot_mech_walker: mk((f) => {
    const { w, d, h, m } = f;
    for (const sx of [-1, 1]) {
      pod(
        m,
        sx * 0.3 * w,
        0,
        0.08 * d,
        0.3 * w,
        0.09 * h,
        0.66 * d,
        T.dark,
        false,
        0.75,
      );
      for (const k of [-1, 1])
        f.box(sx * 0.3 + k * 0.08, 0, 0.4, 0.09, 0.05, 0.2, T.yellow);
      stick(
        m,
        [sx * 0.3 * w, 0.08 * h, -0.02 * d],
        [sx * 0.33 * w, 0.3 * h, 0.2 * d],
        0.05 * w,
        T.steel,
        { mat: 'metal' },
      );
      stick(
        m,
        [sx * 0.33 * w, 0.3 * h, 0.2 * d],
        [sx * 0.26 * w, 0.52 * h, -0.06 * d],
        0.065 * w,
        T.steelDark,
      );
      ell(
        m,
        sx * 0.34 * w,
        0.3 * h,
        0.21 * d,
        0.075 * w,
        0.055 * h,
        0.095 * d,
        T.yellow,
        { seg: 10, rings: 5 },
      );
    }
    pod(
      m,
      0,
      0.48 * h,
      -0.02 * d,
      0.74 * w,
      0.28 * h,
      0.86 * d,
      T.green,
      false,
      0.92,
    );
    ell(m, 0, 0.76 * h, 0.02 * d, 0.26 * w, 0.2 * h, 0.34 * d, T.glass, {
      seg: 16,
      rings: 9,
      mat: 'glass',
    });
    m.cyl(0, 0.74 * h, 0.02 * d, 0.27 * w, 0.27 * w, 0.04 * h, 16, T.steelDark);
    // hazard stripes, vents and two side cannons
    for (let i = -3; i <= 3; i++)
      f.box(
        i * 0.082,
        0.52,
        0.41,
        0.042,
        0.08,
        0.014,
        i % 2 ? T.dark : T.yellow,
        { hard: true },
      );
    for (let i = 0; i < 3; i++)
      f.box(0, 0.63 + i * 0.035, 0.408, 0.3, 0.016, 0.014, T.dark, {
        hard: true,
      });
    for (const sx of [-1, 1]) {
      m.cyl(
        sx * 0.42 * w,
        0.64 * h,
        0.04 * d,
        0.075 * w,
        0.075 * w,
        0.62 * d,
        12,
        T.green,
        { axis: 'z' },
      );
      m.cyl(
        sx * 0.42 * w,
        0.64 * h,
        0.4 * d,
        0.05 * w,
        0.06 * w,
        0.14 * d,
        10,
        T.dark,
        { axis: 'z' },
      );
      dot(m, sx * 0.42 * w, 0.64 * h, 0.472 * d, 0.035 * w, T.orange, 8);
    }
    m.cyl(
      0.2 * w,
      0.76 * h,
      -0.34 * d,
      0.012 * w,
      0.012 * w,
      0.2 * h,
      6,
      T.steel,
    );
    ell(m, 0.2 * w, 0.97 * h, -0.34 * d, 0.035 * w, 0.03 * h, 0.05 * d, T.red, {
      seg: 8,
      rings: 4,
    });
    star(m, 0, 0.71 * h, 0.428 * d, 0.05 * w, T.white);
  }),
  robot_dog: mk((f) => {
    const { w, d, h, m } = f;
    pill(
      m,
      -0.06 * w,
      0.28 * h,
      0,
      0.62 * w,
      0.34 * h,
      0.6 * d,
      T.steel,
      false,
      0.6,
    );
    pod(
      m,
      0.29 * w,
      0.52 * h,
      0,
      0.3 * w,
      0.34 * h,
      0.56 * d,
      T.light,
      false,
      0.85,
      0.6,
    );
    pod(
      m,
      0.43 * w,
      0.54 * h,
      0,
      0.14 * w,
      0.16 * h,
      0.36 * d,
      T.light,
      false,
      0.8,
      0.5,
    );
    ell(m, 0.495 * w, 0.66 * h, 0, 0.028 * w, 0.045 * h, 0.075 * d, T.dark, {
      seg: 8,
      rings: 5,
    });
    for (const sz of [-1, 1]) {
      ell(
        m,
        0.41 * w,
        0.76 * h,
        sz * 0.2 * d,
        0.035 * w,
        0.055 * h,
        0.075 * d,
        T.lime,
        { seg: 8, rings: 5 },
      );
      ell(
        m,
        0.23 * w,
        0.82 * h,
        sz * 0.3 * d,
        0.06 * w,
        0.16 * h,
        0.08 * d,
        T.red,
        { seg: 10, rings: 6, rz: 0.35 },
      );
      for (const x of [-0.26, 0.14]) {
        ell(
          m,
          x * w,
          0.4 * h,
          sz * 0.32 * d,
          0.07 * w,
          0.11 * h,
          0.08 * d,
          T.steelDark,
          { seg: 10, rings: 5 },
        );
        stick(
          m,
          [x * w, 0.38 * h, sz * 0.34 * d],
          [(x + 0.02) * w, 0.07 * h, sz * 0.34 * d],
          0.04 * h,
          T.steelDark,
        );
        pod(
          m,
          (x + 0.05) * w,
          0,
          sz * 0.34 * d,
          0.14 * w,
          0.09 * h,
          0.2 * d,
          T.red,
          false,
          0.7,
        );
      }
      for (const x of [-0.18, -0.06, 0.06])
        dot2(
          m,
          x * w,
          0.47 * h,
          sz * (0.3 * d + 0.012),
          0.022 * w,
          T.sky,
          sz,
          6,
        );
    }
    f.box(0.19, 0.5, 0, 0.05, 0.14, 0.46, T.red, { bevel: 0.05 });
    tube(
      m,
      [
        [-0.36 * w, 0.54 * h, 0],
        [-0.46 * w, 0.72 * h, 0],
        [-0.47 * w, 0.92 * h, 0],
      ],
      [0.045 * h, 0.035 * h, 0.03 * h],
      T.dark,
      6,
    );
    ell(m, -0.47 * w, 0.94 * h, 0, 0.04 * w, 0.06 * h, 0.08 * d, T.red, {
      seg: 8,
      rings: 5,
    });
  }),
  robo_truck: mk((f) => {
    const { w, d, h, m } = f;
    truck(f, T.blue, T.red, false, 0.55);
    // folded robot: head on the load bed, chrome shoulders and exhaust stacks
    pod(
      m,
      -0.2 * w,
      0.98 * h,
      0,
      0.22 * w,
      0.22 * h,
      0.4 * d,
      T.steel,
      false,
      0.85,
      0.55,
    );
    for (const sz of [-1, 1]) {
      ell(
        m,
        -0.085 * w,
        1.1 * h,
        sz * 0.09 * d,
        0.02 * w,
        0.035 * h,
        0.05 * d,
        T.yellow,
        { seg: 8, rings: 4 },
      );
      m.cyl(
        0.02 * w,
        0.55 * h,
        sz * 0.4 * d,
        0.035 * w,
        0.035 * w,
        0.56 * h,
        8,
        T.steel,
        { mat: 'metal' },
      );
      ell(
        m,
        -0.38 * w,
        1.0 * h,
        sz * 0.26 * d,
        0.1 * w,
        0.09 * h,
        0.16 * d,
        T.blue,
        { seg: 12, rings: 6 },
      );
    }
    star(m, -0.22 * w, 0.62 * h, 0.427 * d, 0.14 * h, T.yellow);
    bolts(
      m,
      0.427 * d,
      0.025 * h,
      T.light,
      [-0.43 * w, 0.36 * h],
      [-0.43 * w, 0.86 * h],
      [-0.03 * w, 0.36 * h],
      [-0.03 * w, 0.86 * h],
    );
  }),
  rocket_display: rocket,
  rocket_big: rocket,
  rocket_giant: rocket,
  spaceship_display: mk((f) => {
    // a starfighter on three legs: nose cone, canopy, swept wings with red tips, tail fin, twin engines
    const { w, d, h, m } = f;
    for (const [x, z] of [
      [0.28, 0],
      [-0.28, -0.2],
      [-0.28, 0.2],
    ]) {
      stick(
        m,
        [x * w, 0.04 * h, z * d],
        [x * w, 0.34 * h, z * d],
        0.025 * h,
        T.steel,
        { mat: 'metal' },
      );
      m.cyl(x * w, 0, z * d, 0.055 * d, 0.04 * d, 0.05 * h, 10, T.steelDark);
    }
    tube(
      m,
      [
        [-0.42 * w, 0.34 * h, 0],
        [-0.2 * w, 0.35 * h, 0],
        [0.16 * w, 0.35 * h, 0],
        [0.36 * w, 0.33 * h, 0],
        [0.5 * w, 0.32 * h, 0],
      ],
      [0.15 * h, 0.19 * h, 0.17 * h, 0.1 * h, 0.01 * h],
      T.light,
      14,
    );
    ell(m, 0.14 * w, 0.49 * h, 0, 0.17 * w, 0.14 * h, 0.11 * d, T.glass, {
      seg: 14,
      rings: 8,
      mat: 'glass',
    });
    ell(m, 0.45 * w, 0.325 * h, 0, 0.055 * w, 0.055 * h, 0.035 * d, T.red, {
      seg: 10,
      rings: 6,
    });
    for (const sz of [-1, 1]) {
      // swept wing, drawn flat and laid down
      m.xf(
        0,
        0.33 * h,
        0,
        () =>
          prism(
            m,
            [
              [0.14 * w, sz * 0.1 * d],
              [-0.14 * w, sz * 0.5 * d],
              [-0.34 * w, sz * 0.5 * d],
              [-0.34 * w, sz * 0.1 * d],
            ],
            0.05 * h,
            T.light,
          ),
        0,
        Math.PI / 2,
      );
      pill(
        m,
        -0.24 * w,
        0.31 * h,
        sz * 0.48 * d,
        0.26 * w,
        0.07 * h,
        0.06 * d,
        T.red,
        false,
        0.8,
        0.5,
      );
      f.box(-0.18, 0.355, sz * 0.24, 0.14, 0.014, 0.07, T.blue, { hard: true });
      m.cyl(
        -0.38 * w,
        0.35 * h,
        sz * 0.16 * d,
        0.11 * h,
        0.11 * h,
        0.2 * w,
        12,
        T.steelDark,
        { axis: 'x' },
      );
      m.cyl(
        -0.49 * w,
        0.35 * h,
        sz * 0.16 * d,
        0.085 * h,
        0.07 * h,
        0.03 * w,
        10,
        T.orange,
        { axis: 'x', glow: true },
      );
      star(m, -0.24 * w, 0.385 * h, sz * 0.34 * d, 0.045 * d, T.red, true);
    }
    prism(
      m,
      [
        [-0.4 * w, 0.44 * h],
        [-0.18 * w, 0.44 * h],
        [-0.38 * w, h],
        [-0.46 * w, h],
      ],
      0.04 * d,
      T.red,
    );
    dot(m, -0.34 * w, 0.66 * h, 0.022 * d + 0.006, 0.05 * h, T.white, 10);
  }),
  // ---------------------------------------------------------------- outdoor / inflatables
  beach_ball: mk((f) => {
    const cols = [T.red, T.white, T.blue, T.white, T.yellow, T.white];
    stripedBall(f.m, 0, 0.5 * f.h, 0, 0.5 * f.h, cols, T.red);
  }),
  water_gun: mk((f) => {
    const { w, d, h, m } = f;
    pill(
      m,
      -0.02 * w,
      0.42 * h,
      0,
      0.74 * w,
      0.32 * h,
      0.66 * d,
      T.sky,
      false,
      0.8,
    );
    m.cyl(0.39 * w, 0.58 * h, 0, 0.09 * h, 0.09 * h, 0.18 * w, 10, T.orange, {
      axis: 'x',
    });
    ell(m, -0.05 * w, 0.84 * h, 0, 0.2 * w, 0.16 * h, 0.45 * d, T.lime, {
      seg: 12,
      rings: 7,
    });
    m.xf(
      -0.24 * w,
      0.02 * h,
      0,
      () => pod(m, 0, 0, 0, 0.15 * w, 0.46 * h, 0.5 * d, T.pink),
      0,
      0,
      0.25,
    );
    f.box(0.02, 0.24, 0, 0.05, 0.2, 0.22, T.yellow);
    f.box(-0.06, 0.2, 0, 0.18, 0.05, 0.32, T.pink);
    ell(m, -0.42 * w, 0.58 * h, 0, 0.05 * w, 0.1 * h, 0.2 * d, T.orange, {
      seg: 8,
      rings: 5,
    });
    star(m, 0.06 * w, 0.58 * h, 0.335 * d, 0.1 * h, T.yellow);
  }),
  sand_bucket: mk((f) => {
    const { w, h, m } = f;
    m.lathe(
      0,
      0,
      0,
      [
        [0.33 * w, 0],
        [0.37 * w, 0.06 * h],
        [0.46 * w, 0.72 * h],
        [0.5 * w, 0.76 * h],
        [0.46 * w, 0.82 * h],
      ],
      T.red,
      { seg: 14, caps: false },
    );
    m.cyl(0, 0.62 * h, 0, 0.44 * w, 0.44 * w, 0.06 * h, 14, T.tan, {
      mat: 'matte',
    });
    ell(m, 0.03 * w, 0.68 * h, -0.04 * w, 0.3 * w, 0.14 * h, 0.3 * w, T.tan, {
      seg: 10,
      rings: 5,
      mat: 'matte',
    });
    const path: Vec3[] = Array.from({ length: 9 }, (_, i) => {
      const a = (i / 8) * Math.PI;
      return [
        -Math.cos(a) * 0.48 * w,
        (0.74 + Math.sin(a) * 0.24) * h,
        0.1 * w * Math.sin(a),
      ];
    });
    tube(
      m,
      path,
      path.map(() => 0.025 * w),
      T.yellow,
      6,
    );
    star(m, 0, 0.4 * h, 0.43 * w, 0.13 * h, T.yellow);
    // a little spade stuck in the sand
    stick(
      m,
      [0.14 * w, 0.66 * h, 0.06 * w],
      [0.3 * w, 0.98 * h, 0.08 * w],
      0.035 * w,
      T.blue,
    );
    ell(m, 0.31 * w, 0.99 * h, 0.08 * w, 0.08 * w, 0.03 * h, 0.05 * w, T.blue, {
      seg: 8,
      rings: 4,
    });
  }),
  skateboard: mk((f) => {
    const { w, d, h, m } = f;
    pill(
      m,
      0,
      0.5 * h,
      0,
      0.82 * w,
      0.22 * h,
      0.82 * d,
      T.purple,
      false,
      0.25,
      0.9,
    );
    for (const sx of [-1, 1])
      m.xf(
        sx * 0.4 * w,
        0.58 * h,
        0,
        () =>
          pill(
            m,
            sx * 0.045 * w,
            -0.06 * h,
            0,
            0.14 * w,
            0.2 * h,
            0.76 * d,
            T.purple,
            false,
            0.8,
            0.6,
          ),
        0,
        0,
        sx * 0.3,
      );
    f.box(0, 0.72, 0, 0.72, 0.03, 0.7, T.dark, { hard: true });
    for (let i = -1; i <= 1; i++)
      star(
        m,
        i * 0.2 * w,
        0.79 * h,
        0,
        0.22 * d,
        i ? T.orange : T.yellow,
        true,
      );
    for (const x of [-0.3, 0.3]) {
      f.box(x, 0.28, 0, 0.08, 0.22, 0.5, T.steel, { mat: 'metal' });
      for (const sz of [-1, 1]) {
        m.cyl(
          x * w,
          0.22 * h,
          sz * 0.38 * d,
          0.22 * h,
          0.22 * h,
          0.2 * d,
          10,
          T.orange,
          { axis: 'z' },
        );
        dot2(
          m,
          x * w,
          0.22 * h,
          sz * (0.48 * d + 0.006),
          0.09 * h,
          T.white,
          sz,
          8,
        );
      }
    }
  }),
  soccer_ball: mk((f) => {
    const { w, h, m } = f;
    const r = 0.5 * h;
    const b = ell(m, 0, r, 0, 0.5 * w, r, 0.5 * w, T.white, {
      seg: 14,
      rings: 10,
    });
    // black pentagons at the icosahedron corners
    const g = 1.618;
    for (const [x, y, z] of [
      [0, 1, g],
      [0, 1, -g],
      [0, -1, g],
      [1, g, 0],
      [-1, g, 0],
      [1, -g, 0],
      [g, 0, 1],
      [g, 0, -1],
      [-g, 0, 1],
      [-g, 0, -1],
      [-1, -g, 0],
      [0, -1, -g],
    ]) {
      if (y < -0.9 * g) continue;
      const l = Math.hypot(x, y, z);
      const n: Vec3 = [x / l, y / l, z / l];
      const t1: Vec3 = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [-n[2], 0, n[0]];
      const tl = Math.hypot(...t1);
      const u: Vec3 = [t1[0] / tl, 0, t1[2] / tl];
      const v: Vec3 = [
        n[1] * u[2] - n[2] * u[1],
        n[2] * u[0] - n[0] * u[2],
        n[0] * u[1] - n[1] * u[0],
      ];
      const at = (i: number): Vec3 => {
        const a = (i / 5) * Math.PI * 2;
        const p: Vec3 = [0, 1, 2].map(
          (k) => n[k] + (u[k] * Math.cos(a) + v[k] * Math.sin(a)) * 0.33,
        ) as Vec3;
        const pl = Math.hypot(...p);
        return [
          (p[0] / pl) * 1.015 * b.r[0],
          r + (p[1] / pl) * 1.015 * r,
          (p[2] / pl) * 1.015 * b.r[2],
        ];
      };
      const c: Vec3 = [
        n[0] * 1.03 * b.r[0],
        r + n[1] * 1.03 * r,
        n[2] * 1.03 * b.r[2],
      ];
      for (let i = 0; i < 5; i++) m.tri(c, at(i), at(i + 1), T.black, n);
    }
  }),
  tricycle: mk((f) => {
    const { w, d, h, m } = f;
    roll(f, 0.32, 0.23, 0, 0.23, 0.2, T.yellow);
    for (const sz of [-1, 1])
      roll(f, -0.34, 0.15, sz * 0.38, 0.15, 0.18, T.yellow);
    stick(
      m,
      [-0.34 * w, 0.15 * h, -0.34 * d],
      [-0.34 * w, 0.15 * h, 0.34 * d],
      0.025 * h,
      T.steel,
    );
    tube(
      m,
      [
        [0.26 * w, 0.82 * h, 0],
        [0.18 * w, 0.5 * h, 0],
        [-0.04 * w, 0.4 * h, 0],
        [-0.34 * w, 0.17 * h, 0],
      ],
      [0.04 * h, 0.05 * h, 0.05 * h, 0.04 * h],
      T.red,
      8,
    );
    for (const sz of [-1, 1])
      stick(
        m,
        [0.25 * w, 0.76 * h, sz * 0.12 * d],
        [0.32 * w, 0.24 * h, sz * 0.12 * d],
        0.028 * h,
        T.red,
      );
    pill(
      m,
      -0.2 * w,
      0.5 * h,
      0,
      0.28 * w,
      0.12 * h,
      0.4 * d,
      T.blue,
      false,
      0.7,
      0.55,
    );
    f.box(-0.2, 0.3, 0, 0.05, 0.22, 0.09, T.steel);
    stick(
      m,
      [0.24 * w, 0.88 * h, -0.4 * d],
      [0.24 * w, 0.88 * h, 0.4 * d],
      0.03 * h,
      T.steel,
      { mat: 'metal' },
    );
    for (const sz of [-1, 1]) {
      stick(
        m,
        [0.24 * w, 0.88 * h, sz * 0.3 * d],
        [0.24 * w, 0.88 * h, sz * 0.46 * d],
        0.048 * h,
        T.yellow,
      );
      f.box(
        0.36 - sz * 0.04,
        0.2 + sz * 0.06,
        sz * 0.17,
        0.1,
        0.05,
        0.14,
        T.dark,
      );
    }
    ell(m, 0.29 * w, 0.93 * h, 0, 0.05 * w, 0.06 * h, 0.09 * d, T.gold, {
      seg: 8,
      rings: 5,
      mat: 'metal',
    });
  }),
  kick_scooter: mk((f) => {
    const { w, d, h, m } = f;
    pill(
      m,
      -0.08 * w,
      0.09 * h,
      0,
      0.66 * w,
      0.055 * h,
      0.6 * d,
      T.blue,
      false,
      0.3,
      0.8,
    );
    f.box(-0.1, 0.143, 0, 0.46, 0.012, 0.44, T.dark, { hard: true });
    for (let i = 0; i < 3; i++)
      f.box(-0.24 + i * 0.13, 0.154, 0, 0.04, 0.008, 0.36, T.yellow, {
        hard: true,
      });
    stick(
      m,
      [0.34 * w, 0.14 * h, 0],
      [0.38 * w, 0.92 * h, 0],
      0.03 * h,
      T.steel,
      { mat: 'metal' },
    );
    stick(
      m,
      [0.28 * w, 0.11 * h, 0],
      [0.35 * w, 0.2 * h, 0],
      0.028 * h,
      T.blue,
    );
    stick(
      m,
      [0.38 * w, 0.93 * h, -0.42 * d],
      [0.38 * w, 0.93 * h, 0.42 * d],
      0.028 * h,
      T.blue,
    );
    for (const sz of [-1, 1])
      stick(
        m,
        [0.38 * w, 0.93 * h, sz * 0.3 * d],
        [0.38 * w, 0.93 * h, sz * 0.47 * d],
        0.045 * h,
        T.dark,
      );
    roll(f, 0.42, 0.09, 0, 0.09, 0.3, T.yellow);
    roll(f, -0.42, 0.09, 0, 0.09, 0.3, T.yellow);
  }),
  swim_ring: mk((f) => {
    const { w, h, m } = f;
    torus(
      m,
      0,
      0.5 * h,
      0,
      0.33 * w,
      0.17 * w,
      0.5 * h,
      (i) => (i % 6 < 3 ? T.red : T.white),
      (i) => i % 6 < 3,
    );
    // valve
    m.cyl(0.33 * w, 0.96 * h, 0, 0.035 * w, 0.03 * w, 0.14 * h, 8, T.white);
  }),
  ball_bin: mk((f) => {
    const { w, h, m } = f;
    m.lathe(
      0,
      0,
      0,
      [
        [0.42 * w, 0],
        [0.47 * w, 0.08 * h],
        [0.5 * w, 0.52 * h],
        [0.46 * w, 0.54 * h],
      ],
      T.blue,
      { seg: 14, caps: false },
    );
    m.cyl(0, 0.3 * h, 0, 0.45 * w, 0.45 * w, 0.06 * h, 10, T.navy);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ell(
        m,
        Math.cos(a) * 0.27 * w,
        0.54 * h,
        Math.sin(a) * 0.27 * w,
        0.16 * w,
        0.18 * h,
        0.16 * w,
        STOCK[i],
        { seg: 10, rings: 6 },
      );
    }
    stripedBall(m, 0.02 * w, 0.8 * h, 0, 0.2 * h, [T.red, T.white]);
    for (let i = -1; i <= 1; i++)
      star(
        m,
        i * 0.2 * w,
        0.28 * h,
        (0.485 - Math.abs(i) * 0.04) * w + 0.006,
        0.09 * h,
        T.yellow,
      );
  }),
  bike_kids: mk((f) => {
    const { w, d, h, m } = f;
    for (const x of [-0.34, 0.34]) {
      for (const sz of [0]) roll(f, x, 0.27, sz, 0.27, 0.22, T.light);
      pill(
        m,
        x * w,
        0.5 * h,
        0,
        0.26 * w,
        0.06 * h,
        0.3 * d,
        T.red,
        true,
        0.8,
        0.4,
      );
    }
    // stabilisers
    for (const sz of [-1, 1]) {
      roll(f, -0.43, 0.09, sz * 0.34, 0.09, 0.14, T.yellow);
      stick(
        m,
        [-0.34 * w, 0.27 * h, sz * 0.1 * d],
        [-0.43 * w, 0.09 * h, sz * 0.3 * d],
        0.018 * h,
        T.steel,
      );
    }
    const rod = (a: [number, number], b: [number, number]) =>
      stick(
        m,
        [a[0] * w, a[1] * h, 0.0],
        [b[0] * w, b[1] * h, 0.0],
        0.034 * h,
        T.red,
        { paint: true },
      );
    rod([-0.34, 0.28], [-0.13, 0.62]);
    rod([-0.13, 0.62], [0.24, 0.66]);
    rod([0.24, 0.68], [0.0, 0.3]);
    rod([0.0, 0.3], [-0.14, 0.66]);
    rod([0.34, 0.27], [0.23, 0.8]);
    pill(
      m,
      -0.17 * w,
      0.7 * h,
      0,
      0.22 * w,
      0.09 * h,
      0.3 * d,
      T.dark,
      false,
      0.8,
      0.5,
    );
    stick(
      m,
      [0.22 * w, 0.88 * h, -0.4 * d],
      [0.22 * w, 0.88 * h, 0.4 * d],
      0.026 * h,
      T.steel,
      { mat: 'metal' },
    );
    stick(
      m,
      [0.23 * w, 0.78 * h, 0],
      [0.22 * w, 0.88 * h, 0],
      0.028 * h,
      T.steel,
    );
    for (const sz of [-1, 1])
      stick(
        m,
        [0.22 * w, 0.88 * h, sz * 0.3 * d],
        [0.22 * w, 0.88 * h, sz * 0.46 * d],
        0.045 * h,
        T.dark,
      );
    pod(m, 0.3 * w, 0.7 * h, 0, 0.14 * w, 0.17 * h, 0.4 * d, T.tan, false, 1.2);
  }),
  pool_float_duck: mk((f) => floatAnimal(f, T.yellow, T.orange, 'duck')),
  pool_float_swan: mk((f) => floatAnimal(f, T.white, T.orange, 'swan')),
  pool_float_flamingo: mk((f) => floatAnimal(f, T.hotPink, T.dark, 'flamingo')),
  pool_float_unicorn: mk((f) => floatAnimal(f, T.white, T.rose, 'unicorn')),
  pool_float_donut: mk((f) => {
    const { w, h, m } = f;
    const R = 0.31 * w;
    const a = 0.19 * w;
    // baked ring below, wavy pink icing above (paint), sprinkles on top
    torus(
      m,
      0,
      0.5 * h,
      0,
      R,
      a,
      0.5 * h,
      (i, j) =>
        j <= 3 && !(j === 3 && i % 2) && !(j === 0 && i % 2) ? T.pink : T.tan,
      (i, j) => j <= 3 && !(j === 3 && i % 2) && !(j === 0 && i % 2),
    );
    if (m.lod === 0)
      for (let i = 0; i < 18; i++) {
        const u = (i / 18) * Math.PI * 2 + ((i * 7) % 5) * 0.05;
        const off = (((i * 5) % 7) / 7 - 0.5) * 1.1;
        m.xf(
          Math.cos(u) * (R + a * off * 0.7),
          0.5 * h + 0.5 * h * Math.sqrt(1 - (off * 0.7) ** 2),
          Math.sin(u) * (R + a * off * 0.7),
          () =>
            m.box(
              0,
              -0.01,
              0,
              0.055 * w,
              0.03 * h + 0.012,
              0.018 * w,
              STOCK[(i * 3) % 8] === T.pink ? T.white : STOCK[(i * 3) % 8],
              { hard: true },
            ),
          i * 2.1,
        );
      }
  }),
  paddling_pool: mk((f) => {
    const { w, h, m } = f;
    m.cyl(0, 0, 0, 0.44 * w, 0.44 * w, 0.16 * h, 16, T.blue);
    m.cyl(0, 0.16 * h, 0, 0.42 * w, 0.42 * w, 0.42 * h, 16, T.water);
    for (const [y, c] of [
      [0.24, T.sky],
      [0.68, T.blue],
    ] as [number, number][])
      torus(m, 0, y * h, 0, 0.42 * w, 0.08 * w, 0.28 * h, () => c);
    for (const [x, z, r] of [
      [0.16, 0.08, 0.07],
      [-0.14, -0.12, 0.05],
    ])
      stripedBall(m, x * w, 0.66 * h, z * w, r * w, [T.red, T.yellow, T.white]);
  }),
  kids_goal: mk((f) => {
    const { w, d, h, m } = f;
    const r = 0.028 * w;
    const front = 0.34 * d;
    const back = -0.4 * d;
    for (const sx of [-1, 1]) {
      const x = sx * 0.47 * w;
      stick(m, [x, r, front], [x, 0.95 * h, front], r, T.white);
      stick(m, [x, 0.92 * h, front - r], [x, r, back], r * 0.6, T.white);
      stick(m, [x, r, front], [x, r, back], r * 0.6, T.white);
    }
    stick(
      m,
      [-0.47 * w, 0.95 * h, front],
      [0.47 * w, 0.95 * h, front],
      r * 0.9,
      T.white,
    );
    stick(m, [-0.47 * w, r, back], [0.47 * w, r, back], r * 0.78, T.white);
    // net: cords down the sloping back
    const n = m.lod === 0 ? 9 : 4;
    for (let i = 1; i < n; i++) {
      const x = (-0.47 + (0.94 * i) / n) * w;
      m.xf(
        x,
        0.48 * h,
        (front + back) / 2,
        () =>
          m.box(
            0,
            0,
            0,
            0.012 * w,
            0.012,
            Math.hypot(0.94 * h, front - back),
            T.light,
            { hard: true },
          ),
        0,
        -Math.atan2(0.94 * h, front - back),
      );
    }
    for (let k = 1; k < 4; k++)
      m.box(
        0,
        0.95 * h * (1 - k / 4),
        front + (back - front) * (k / 4) - 0.012,
        0.94 * w,
        0.012 * w,
        0.012 * w,
        T.light,
        { hard: true },
      );
    stripedBall(m, 0.2 * w, 0.1 * h, 0.4 * d, 0.1 * h, [T.red, T.white]);
  }),
  inflatable_raft: mk((f) => raft(f, false)),
  raft_family: mk((f) => raft(f, true)),
  inflatable_kayak: mk((f) => {
    const { w, d, h, m } = f;
    for (const sz of [-1, 1])
      tube(
        m,
        [
          [-0.5 * w, 0.55 * h, sz * 0.03 * d],
          [-0.34 * w, 0.36 * h, sz * 0.24 * d],
          [0, 0.34 * h, sz * 0.3 * d],
          [0.34 * w, 0.36 * h, sz * 0.24 * d],
          [0.5 * w, 0.55 * h, sz * 0.03 * d],
        ],
        [0.05 * h, 0.3 * h, 0.34 * h, 0.3 * h, 0.05 * h],
        T.yellow,
        10,
      );
    f.box(0, 0.06, 0, 0.72, 0.2, 0.46, T.orange, { bevel: 0.1 });
    for (const x of [-0.14, 0.18])
      pod(
        m,
        x * w,
        0.24 * h,
        0,
        0.09 * w,
        0.4 * h,
        0.34 * d,
        T.dark,
        false,
        0.8,
      );
    stick(
      m,
      [0.06 * w, 0.86 * h, -0.46 * d],
      [-0.02 * w, 0.86 * h, 0.46 * d],
      0.04 * h,
      T.steel,
    );
    for (const sz of [-1, 1])
      ell(
        m,
        (0.02 - sz * 0.04) * w,
        0.86 * h,
        sz * 0.45 * d,
        0.045 * w,
        0.14 * h,
        0.1 * d,
        T.red,
        { seg: 8, rings: 5 },
      );
  }),
  trampoline: mk((f) => {
    const { w, h, m } = f;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = Math.cos(a) * 0.43 * w;
      const z = Math.sin(a) * 0.43 * w;
      stick(m, [x, 0.03 * h, z], [x, 0.5 * h, z], 0.018 * w, T.steelDark);
      stick(m, [x, 0.55 * h, z], [x, 0.96 * h, z], 0.022 * w, T.blue);
      ell(m, x, 0.96 * h, z, 0.03 * w, 0.06 * h, 0.03 * w, T.yellow, {
        seg: 8,
        rings: 4,
      });
    }
    m.cyl(0, 0.48 * h, 0, 0.4 * w, 0.4 * w, 0.05 * h, 18, 0x2f3340, {
      mat: 'matte',
    });
    torus(m, 0, 0.53 * h, 0, 0.43 * w, 0.055 * w, 0.07 * h, (i) =>
      i % 4 < 2 ? T.blue : T.sky,
    );
    star(m, 0, 0.53 * h + 0.012, 0, 0.14 * w, T.yellow, true);
  }),
  backyard_slide: mk((f) => {
    const { w, d, h, m } = f;
    // ladder, platform with rails, a curved blue chute
    for (const sz of [-1, 1]) {
      stick(
        m,
        [-0.48 * w, 0.04 * h, sz * 0.3 * d],
        [-0.34 * w, 0.96 * h, sz * 0.3 * d],
        0.035 * h,
        T.yellow,
      );
      stick(
        m,
        [-0.22 * w, 0.04 * h, sz * 0.3 * d],
        [-0.22 * w, 0.9 * h, sz * 0.3 * d],
        0.035 * h,
        T.yellow,
      );
      tube(
        m,
        [
          [-0.24 * w, 0.72 * h, sz * 0.36 * d],
          [-0.02 * w, 0.52 * h, sz * 0.36 * d],
          [0.2 * w, 0.24 * h, sz * 0.36 * d],
          [0.48 * w, 0.18 * h, sz * 0.36 * d],
        ],
        [0.045 * h, 0.045 * h, 0.045 * h, 0.045 * h],
        T.red,
        6,
      );
    }
    for (let i = 0; i < 4; i++)
      f.box(-0.45 + i * 0.03, 0.12 + i * 0.14, 0, 0.05, 0.05, 0.56, T.red);
    f.box(-0.28, 0.6, 0, 0.16, 0.08, 0.76, T.red, { bevel: 0.04 });
    const path: [number, number][] = [
      [-0.22, 0.66],
      [-0.02, 0.45],
      [0.2, 0.17],
      [0.48, 0.11],
    ];
    for (let i = 0; i < 3; i++) {
      const [x0, y0] = path[i];
      const [x1, y1] = path[i + 1];
      m.quad(
        [x0 * w, y0 * h, 0.36 * d],
        [x1 * w, y1 * h, 0.36 * d],
        [x1 * w, y1 * h, -0.36 * d],
        [x0 * w, y0 * h, -0.36 * d],
        T.blue,
        [0, 1, 0],
      );
      m.quad(
        [x0 * w, y0 * h - 0.06, 0.36 * d],
        [x1 * w, y1 * h - 0.06, 0.36 * d],
        [x1 * w, y1 * h - 0.06, -0.36 * d],
        [x0 * w, y0 * h - 0.06, -0.36 * d],
        T.navy,
        [0, -1, 0],
      );
    }
    for (const sz of [-1, 1])
      stick(
        m,
        [0.4 * w, 0.02 * h, sz * 0.3 * d],
        [0.4 * w, 0.12 * h, sz * 0.3 * d],
        0.035 * h,
        T.yellow,
      );
    ell(m, -0.34 * w, 0.98 * h, 0, 0.05 * w, 0.08 * h, 0.24 * d, T.red, {
      seg: 10,
      rings: 5,
    });
  }),
  bounce_house: mk((f) => {
    const { w, d, h, m } = f;
    pod(m, 0, 0, 0, 0.94 * w, 0.2 * h, 0.94 * d, T.blue, false, 0.98, 0.25);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = sx * 0.38 * w;
        const z = sz * 0.38 * d;
        // three stacked rolls
        for (const [y, c] of [
          [0.18, T.yellow],
          [0.36, T.red],
          [0.54, T.yellow],
        ] as [number, number][]) {
          const r = 0.105 * Math.min(w, d);
          if (m.lod === 1) m.cyl(x, y * h, z, r, r, 0.18 * h, 6, c);
          else
            m.lathe(
              x,
              y * h,
              z,
              [
                [r * 0.72, 0],
                [r, 0.05 * h],
                [r, 0.13 * h],
                [r * 0.72, 0.18 * h],
              ],
              c,
              { seg: 10, caps: false },
            );
        }
        m.cyl(x, 0.72 * h, z, 0.11 * w, 0.004, 0.28 * h, 8, T.blue);
        if (m.lod === 0)
          ell(m, x, 0.99 * h, z, 0.026 * w, 0.03 * h, 0.026 * d, T.gold, {
            seg: 6,
            rings: 4,
          });
      }
    // tube rails, striped roof and a front step
    const rail = (y: number, sx: number, sz: number) =>
      m.cyl(
        sx * 0.38 * w,
        y * h - (sx ? 0.045 * h : 0),
        sz * 0.38 * d,
        0.045 * h,
        0.045 * h,
        sx ? 0.72 * d : 0.72 * w,
        8,
        T.sky,
        { axis: sx ? 'z' : 'x' },
      );
    for (const y of m.lod === 0 ? [0.3, 0.55] : [0.55]) {
      rail(y, 0, -1);
      if (y > 0.4) rail(y, 0, 1);
      for (const sx of [-1, 1]) rail(y, sx, 0);
    }
    for (let i = 0; i < 5; i++) {
      const y = (0.6 + Math.sin(((i + 0.5) / 5) * Math.PI) * 0.12) * h;
      m.cyl(
        0,
        y + 0.05 * h,
        (-0.26 + i * 0.13) * d,
        0.062 * d,
        0.062 * d,
        0.66 * w,
        m.lod === 0 ? 10 : 6,
        i % 2 ? T.white : T.red,
        { axis: 'x', paint: i % 2 === 0 },
      );
    }
    pill(
      m,
      0,
      0.02 * h,
      0.46 * d,
      0.34 * w,
      0.14 * h,
      0.14 * d,
      T.yellow,
      false,
      0.6,
    );
    for (const sx of m.lod === 0 ? [-1, 1] : [])
      stripedBall(m, sx * 0.14 * w, 0.29 * h, 0.08 * d, 0.085 * h, [
        STOCK[sx + 1],
        T.white,
      ]);
    star(m, 0, 0.12 * h, 0.472 * d + 0.012, 0.07 * h, T.white);
  }),
  pool_float_whale: mk((f) => {
    const { w, d, h, m } = f;
    const body = ell(
      m,
      0.08 * w,
      0.34 * h,
      0,
      0.42 * w,
      0.34 * h,
      0.45 * d,
      T.blue,
      { seg: 18, rings: 10 },
    );
    ell(m, 0.08 * w, 0.2 * h, 0, 0.4 * w, 0.2 * h, 0.47 * d, 0xdceaff, {
      seg: 16,
      rings: 8,
    });
    tube(
      m,
      [
        [-0.24 * w, 0.34 * h, 0],
        [-0.38 * w, 0.44 * h, 0],
        [-0.42 * w, 0.72 * h, 0],
      ],
      [0.2 * h, 0.1 * h, 0.07 * h],
      T.blue,
      10,
    );
    for (const sz of [-1, 1]) {
      ell(
        m,
        -0.42 * w,
        0.78 * h,
        sz * 0.16 * d,
        0.075 * w,
        0.06 * h,
        0.17 * d,
        T.blue,
        { seg: 10, rings: 6 },
      );
      ell(
        m,
        0.38 * w,
        0.46 * h,
        sz * 0.34 * d,
        0.028 * w,
        0.06 * h,
        0.04 * d,
        T.black,
        { seg: 8, rings: 5 },
      );
      ell(
        m,
        0.385 * w,
        0.49 * h,
        sz * 0.375 * d,
        0.01 * w,
        0.02 * h,
        0.012 * d,
        T.white,
        { seg: 6, rings: 4 },
      );
      ell(
        m,
        0.08 * w,
        0.22 * h,
        sz * 0.42 * d,
        0.12 * w,
        0.06 * h,
        0.08 * d,
        T.blue,
        { seg: 10, rings: 5 },
      );
    }
    // blow spout
    stick(
      m,
      [0.14 * w, 0.64 * h, 0],
      [0.14 * w, 0.86 * h, 0],
      0.045 * h,
      0x9cd3ff,
    );
    for (const [x, y] of [
      [0.08, 0.92],
      [0.2, 0.92],
      [0.14, 0.97],
    ])
      ell(m, x * w, y * h, 0, 0.04 * w, 0.045 * h, 0.07 * d, 0xcfeaff, {
        seg: 8,
        rings: 5,
      });
    bolts(m, body.r[2] + 0.006, 0.02 * w, T.white);
  }),
  inflatable_pool_big: mk((f) => {
    // a ring of inflated tubes round a water disc, with a duck and a ball floating in it
    const { w, h, m } = f;
    m.cyl(0, 0, 0, 0.45 * w, 0.45 * w, 0.14 * h, 16, T.blue);
    m.cyl(0, 0.14 * h, 0, 0.4 * w, 0.4 * w, 0.42 * h, 16, T.water);
    torus(m, 0, 0.24 * h, 0, 0.425 * w, 0.072 * w, 0.24 * h, (i) =>
      i % 2 ? T.white : T.sky,
    );
    torus(m, 0, 0.64 * h, 0, 0.42 * w, 0.064 * w, 0.22 * h, (i) =>
      i % 2 ? T.sky : T.white,
    );
    ell(
      m,
      0.08 * w,
      0.66 * h,
      0.05 * w,
      0.085 * w,
      0.14 * h,
      0.065 * w,
      T.yellow,
      { seg: 10, rings: 6 },
    );
    ell(
      m,
      0.14 * w,
      0.84 * h,
      0.05 * w,
      0.045 * w,
      0.14 * h,
      0.045 * w,
      T.yellow,
      { seg: 10, rings: 6 },
    );
    ell(
      m,
      0.185 * w,
      0.82 * h,
      0.05 * w,
      0.022 * w,
      0.035 * h,
      0.024 * w,
      T.orange,
      { seg: 6, rings: 4 },
    );
    dot(m, 0.15 * w, 0.87 * h, 0.095 * w + 0.012, 0.008 * w, T.black, 6);
    stripedBall(m, -0.15 * w, 0.66 * h, -0.1 * w, 0.075 * w, [
      T.red,
      T.white,
      T.yellow,
    ]);
    // ladder
    for (const z of [-0.07, 0.07])
      stick(
        m,
        [-0.49 * w, 0.02 * h, z * w],
        [-0.42 * w, 0.98 * h, z * w],
        0.012 * w,
        T.steel,
      );
    for (let i = 0; i < 3; i++)
      f.box(-0.47 + i * 0.018, 0.2 + i * 0.26, 0, 0.02, 0.05, 0.14, T.white);
  }),
  giant_inflatable_slide: mk((f) => {
    // a red tower with four yellow turrets and a flag, a blue stepped chute with yellow rails, a landing cushion
    const { w, d, h, m } = f;
    pod(
      m,
      -0.3 * w,
      0,
      0,
      0.36 * w,
      0.62 * h,
      0.9 * d,
      T.red,
      false,
      0.94,
      0.25,
    );
    for (const sx of [-0.43, -0.17])
      for (const sz of [-0.36, 0.36]) {
        m.cyl(
          sx * w,
          0.6 * h,
          sz * d,
          0.075 * d,
          0.075 * d,
          0.14 * h,
          10,
          T.yellow,
        );
        m.cyl(sx * w, 0.73 * h, sz * d, 0.09 * d, 0.004, 0.12 * h, 10, T.blue);
      }
    m.cyl(-0.3 * w, 0.6 * h, 0, 0.006 * w, 0.006 * w, 0.4 * h, 6, T.white);
    prism(
      m,
      [
        [-0.294 * w, 0.88 * h],
        [-0.2 * w, 0.93 * h],
        [-0.294 * w, 0.99 * h],
      ],
      0.02 * d,
      T.yellow,
    );
    tube(
      m,
      [
        [-0.14 * w, 0.56 * h, 0],
        [0.02 * w, 0.44 * h, 0],
        [0.24 * w, 0.17 * h, 0],
        [0.42 * w, 0.1 * h, 0],
      ],
      [0.09 * h, 0.09 * h, 0.09 * h, 0.09 * h],
      T.blue,
      8,
    );
    for (const sz of [-1, 1]) {
      const rail: Vec3[] = [
        [-0.14 * w, 0.64 * h, sz * 0.26 * d],
        [0.02 * w, 0.53 * h, sz * 0.26 * d],
        [0.24 * w, 0.26 * h, sz * 0.26 * d],
        [0.44 * w, 0.17 * h, sz * 0.26 * d],
      ];
      tube(
        m,
        rail,
        rail.map(() => 0.085 * h),
        T.yellow,
        8,
      );
    }
    for (let k = 0; k < 4; k++)
      f.box(-0.08 + k * 0.1, 0, 0, 0.1, 0.46 - k * 0.13, 0.4, T.sky, {
        bevel: 0.2,
      });
    pill(m, 0.42 * w, 0, 0, 0.16 * w, 0.13 * h, 0.72 * d, T.sky, false, 0.6);
    // bouncy wall pads and a star on the tower
    for (let i = 0; i < 3; i++)
      pill(
        m,
        -0.3 * w,
        (0.1 + i * 0.17) * h,
        0.44 * d,
        0.3 * w,
        0.12 * h,
        0.1 * d,
        i % 2 ? T.red : T.yellow,
        false,
        0.9,
        0.6,
      );
    star(m, -0.3 * w, 0.33 * h, 0.495 * d, 0.07 * h, T.white);
  }),
  // ---------------------------------------------------------------- store trucks
  delivery_truck_box: mk((f) => {
    const { w, d, h, m } = f;
    truck(f, T.blue, T.white, false, 0.72);
    for (const sz of [-1, 1])
      f.box(-0.14, 0.34, sz * 0.423, 0.62, 0.07, 0.012, T.blue, { hard: true });
    // a teddy face and stars on the side of the load box
    const x = -0.14 * w;
    const y = 0.66 * h;
    const z = 0.426 * d;
    for (const sx of [-1, 1])
      dot(m, x + sx * 0.14 * h, y + 0.13 * h, z, 0.075 * h, T.brown, 10);
    dot(m, x, y, z + 0.006, 0.18 * h, T.brown, 14);
    dot(m, x, y - 0.06 * h, z + 0.012, 0.085 * h, T.tan, 10);
    for (const sx of [-1, 1])
      dot(m, x + sx * 0.07 * h, y + 0.04 * h, z + 0.012, 0.022 * h, T.black, 6);
    dot(m, x, y - 0.03 * h, z + 0.018, 0.03 * h, T.black, 6);
    for (const sx of [-1, 1])
      star(m, x + sx * 0.44 * h, y, z, 0.09 * h, sx > 0 ? T.yellow : T.red);
  }),
  shipping_container: mk((f) => {
    f.box(0, 0.03, 0, 0.97, 0.94, 0.94, T.blue, { bevel: 0.06 });
    for (let i = 0; i < 8; i++)
      for (const sz of [-1, 1])
        f.box(
          -0.42 + i * 0.12,
          0.09,
          sz * 0.478,
          0.055,
          0.82,
          0.024,
          shade(T.blue, 0.8),
          { bevel: 0.03 },
        );
    for (let i = 0; i < 7; i++)
      f.box(
        -0.36 + i * 0.12,
        0.965,
        0,
        0.055,
        0.035,
        0.84,
        shade(T.blue, 0.86),
        { bevel: 0.03 },
      );
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        f.box(sx * 0.475, 0, sz * 0.47, 0.05, 0.99, 0.06, T.navy, {
          bevel: 0.04,
        });
    // doors with locking bars on the front end
    for (const z of [-0.26, -0.1, 0.1, 0.26])
      f.box(0.49, 0.1, z, 0.02, 0.8, 0.025, T.light, { hard: true });
  }),
  semi_trailer: mk((f) => {
    const { w, d, h, m } = f;
    pill(m, 0.4 * w, 0.17 * h, 0, 0.19 * w, 0.3 * h, 0.82 * d, T.red);
    pod(
      m,
      0.39 * w,
      0.44 * h,
      0,
      0.15 * w,
      0.24 * h,
      0.76 * d,
      T.glassDark,
      false,
      0.88,
    );
    pod(
      m,
      0.385 * w,
      0.66 * h,
      0,
      0.14 * w,
      0.13 * h,
      0.76 * d,
      T.red,
      false,
      0.8,
    );
    pill(
      m,
      -0.1 * w,
      0.22 * h,
      0,
      0.77 * w,
      0.78 * h,
      0.86 * d,
      T.white,
      false,
      0.2,
      0.9,
    );
    f.box(0.05, 0.12, 0, 0.82, 0.08, 0.62, T.dark);
    for (const x of [0.42, 0.29, -0.3, -0.4])
      for (const sz of [-1, 1]) roll(f, x, 0.13, sz * 0.43, 0.13, 0.13);
    for (const sz of [-1, 1]) {
      f.box(-0.1, 0.36, sz * 0.434, 0.66, 0.08, 0.012, T.red, { hard: true });
      m.cyl(
        0.29 * w,
        0.4 * h,
        sz * 0.4 * d,
        0.025 * w,
        0.025 * w,
        0.56 * h,
        8,
        T.steel,
        { mat: 'metal' },
      );
      ell(
        m,
        0.49 * w,
        0.3 * h,
        sz * 0.26 * d,
        0.008 * w,
        0.045 * h,
        0.07 * d,
        T.lamp,
        { seg: 8, rings: 4 },
      );
    }
    for (let i = 0; i < 5; i++)
      star(
        m,
        (-0.34 + i * 0.13) * w,
        0.66 * h,
        0.437 * d,
        (i % 2 ? 0.07 : 0.11) * h,
        [T.yellow, T.blue, T.red, T.green, T.orange][i],
      );
  }),
};

function carousel(
  m: Parameters<Builder>[0],
  _v: number,
  w: number,
  d: number,
  h: number,
): void {
  const R = Math.min(w, d) / 2;
  const full = m.lod === 0;
  m.cyl(0, 0, 0, R, R * 0.98, 0.09 * h, 20, T.red);
  m.cyl(0, 0.09 * h, 0, R * 0.93, R * 0.93, 0.04 * h, 20, T.cream);
  m.cyl(0, 0.13 * h, 0, R * 0.17, R * 0.14, 0.58 * h, 12, T.gold, {
    mat: 'metal',
  });
  if (full)
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const rr = R + 0.012;
      m.xf(
        Math.cos(a) * rr,
        0.045 * h,
        Math.sin(a) * rr,
        () => dot(m, 0, 0, 0, R * 0.028, i % 2 ? T.yellow : T.white, 6),
        Math.PI / 2 - a,
      );
    }
  // six horses on barley poles
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const x = Math.cos(a) * R * 0.66;
    const z = Math.sin(a) * R * 0.66;
    const c = [T.white, T.pink, T.sky, T.cream, T.purple, T.lime][i];
    const y = (0.3 + (i % 2) * 0.07) * h;
    m.cyl(x, 0.12 * h, z, R * 0.018, R * 0.018, 0.6 * h, 6, T.gold, {
      mat: 'metal',
    });
    m.xf(
      x,
      y,
      z,
      () => {
        const s = R * 0.2;
        if (!full) {
          m.box(0, -s * 0.5, 0, s * 1.8, s, s * 0.9, c);
          m.box(s * 0.95, s * 0.4, 0, s * 0.7, s * 0.7, s * 0.45, c, {
            hard: true,
          });
          return;
        }
        ell(m, 0, 0, 0, s, s * 0.55, s * 0.48, c, { seg: 8, rings: 5 });
        stick(m, [s * 0.6, s * 0.2, 0], [s * 0.95, s * 0.85, 0], s * 0.24, c, {
          seg: 6,
        });
        ell(m, s * 1.12, s * 0.86, 0, s * 0.4, s * 0.25, s * 0.25, c, {
          seg: 6,
          rings: 4,
        });
        {
          // mane, saddle, legs and tail
          m.box(s * 0.68, s * 0.55, 0, s * 0.2, s * 0.75, s * 0.3, STOCK[i], {
            hard: true,
          });
          m.box(0, s * 0.42, 0, s * 0.7, s * 0.18, s, STOCK[(i + 2) % 8], {
            hard: true,
          });
          for (const lx of [-0.55, 0.6])
            m.box(s * lx, -s, 0, s * 0.22, s * 0.7, s * 0.6, c, {
              hard: true,
            });
          m.box(-s * 1.1, -s * 0.3, 0, s * 0.25, s * 0.6, s * 0.3, STOCK[i], {
            hard: true,
          });
        }
      },
      -a - Math.PI / 2,
    );
  }
  // striped tent roof with a scalloped valance and a flag
  const n = 16;
  const at = (i: number, r: number, y: number): Vec3 => {
    const a = (i / n) * Math.PI * 2;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  };
  const profile: [number, number][] = [
    [R * 0.99, 0.69 * h],
    [R * 0.66, 0.76 * h],
    [R * 0.3, 0.86 * h],
    [R * 0.03, 0.93 * h],
  ];
  for (let i = 0; i < n; i++) {
    const col = i % 2 ? T.white : T.red;
    for (let k = 0; k + 1 < profile.length; k++) {
      const [r0, y0] = profile[k];
      const [r1, y1] = profile[k + 1];
      m.quad(
        at(i, r0, y0),
        at(i + 1, r0, y0),
        at(i + 1, r1, y1),
        at(i, r1, y1),
        col,
        [at(i + 0.5, 1, 0)[0], 1, at(i + 0.5, 1, 0)[2]],
      );
    }
    const alt = i % 2 ? T.red : T.yellow;
    m.quad(
      at(i, R * 0.99, 0.69 * h),
      at(i + 1, R * 0.99, 0.69 * h),
      at(i + 1, R * 0.99, 0.63 * h),
      at(i, R * 0.99, 0.63 * h),
      alt,
      at(i + 0.5, 1, 0),
    );
    m.tri(
      at(i, R * 0.99, 0.63 * h),
      at(i + 1, R * 0.99, 0.63 * h),
      at(i + 0.5, R * 0.99, 0.57 * h),
      alt,
      at(i + 0.5, 1, 0),
    );
    // underside, seen between the poles
    m.tri(
      [0, 0.7 * h, 0],
      at(i, R * 0.98, 0.688 * h),
      at(i + 1, R * 0.98, 0.688 * h),
      T.cream,
      [0, -1, 0],
    );
    if (full && i % 4 === 0) {
      const p = at(i, R * 0.99, 0.69 * h);
      ell(m, p[0], p[1], p[2], R * 0.03, R * 0.03, R * 0.03, T.lamp, {
        seg: 6,
        rings: 4,
      });
    }
  }
  ell(m, 0, 0.935 * h, 0, R * 0.07, R * 0.07, R * 0.07, T.gold, {
    seg: 10,
    rings: 6,
    mat: 'metal',
  });
  m.cyl(0, 0.93 * h, 0, R * 0.012, R * 0.012, 0.07 * h, 6, T.gold);
  m.tri(
    [0.01, h, 0],
    [0.01, 0.965 * h, 0],
    [R * 0.22, 0.982 * h, 0],
    T.yellow,
    [0, 0, 1],
  );
  m.tri(
    [0.01, h, 0],
    [0.01, 0.965 * h, 0],
    [R * 0.22, 0.982 * h, 0],
    T.yellow,
    [0, 0, -1],
  );
}

function ferris(
  m: Parameters<Builder>[0],
  _v: number,
  w: number,
  d: number,
  h: number,
): void {
  const R = Math.min(w * 0.45, h * 0.41);
  const hub = h - R - 0.04 * h;
  const full = m.lod === 0;
  // striped base, ticket booth and A-frame legs
  m.box(0, 0, 0, 0.94 * w, 0.045 * h, d, T.navy, { bevel: 0.1 });
  m.box(0, 0.045 * h, 0, 0.86 * w, 0.015 * h, 0.9 * d, T.steel);
  for (const sz of [-1, 1])
    for (const sx of [-1, 1])
      stick(
        m,
        [sx * 0.24 * w, 0.05 * h, sz * 0.43 * d],
        [sx * 0.008 * w, hub, sz * 0.43 * d],
        0.014 * w,
        T.white,
      );
  m.box(0.3 * w, 0.06 * h, 0.34 * d, 0.1 * w, 0.11 * h, 0.22 * d, T.yellow);
  m.cyl(0.3 * w, 0.17 * h, 0.34 * d, 0.075 * w, 0.004, 0.07 * h, 8, T.red);
  // two rims, spokes and a lit hub
  const seg = full ? 24 : 10;
  const rim = (a: number, r: number, z: number): Vec3 => [
    Math.cos(a) * r,
    hub + Math.sin(a) * r,
    z,
  ];
  for (const sz of [-0.3, 0.3]) {
    const z = sz * d;
    for (const [r, c] of [
      [R, T.pink],
      [R * 0.62, T.sky],
    ] as [number, number][]) {
      if (!full && r < R) continue;
      const path = Array.from({ length: seg + 1 }, (_, i) =>
        rim((i / seg) * Math.PI * 2, r, z),
      );
      if (full)
        tube(
          m,
          path,
          path.map(() => 0.018 * R),
          c,
          5,
        );
      else
        for (let i = 0; i < seg; i++)
          m.quad(
            rim((i / seg) * Math.PI * 2, r * 1.02, z),
            rim(((i + 1) / seg) * Math.PI * 2, r * 1.02, z),
            rim(((i + 1) / seg) * Math.PI * 2, r * 0.97, z),
            rim((i / seg) * Math.PI * 2, r * 0.97, z),
            c,
            [0, 0, 1],
          );
    }
    for (let i = 0; i < 6; i++)
      m.xf(
        0,
        hub,
        z,
        () =>
          m.box(
            0,
            -0.011 * R,
            0,
            2 * R,
            0.022 * R + i * 0.006,
            0.012 * d + i * 0.01,
            T.light,
            { hard: true },
          ),
        0,
        0,
        (i / 6) * Math.PI,
      );
  }
  m.cyl(0, hub, 0, 0.11 * R, 0.11 * R, 0.92 * d, 12, T.gold, {
    axis: 'z',
    mat: 'metal',
  });
  dot(m, 0, hub, 0.462 * d, 0.07 * R, T.red, 10);
  if (full)
    for (let i = 0; i < 24; i += 2) {
      const p = rim((i / 24) * Math.PI * 2, R, 0.3 * d + 0.03 * R);
      dot(m, p[0], p[1], p[2], 0.028 * R, i % 4 ? T.lamp : T.white, 6);
    }
  // gondolas: round tubs under little roofs
  const n = 10;
  for (let i = 0; i < n; i++) {
    const [x, y] = rim((i / n) * Math.PI * 2 + 0.2, R, 0);
    const col = STOCK[i % 8];
    if (!full) {
      m.box(x, y - 0.17 * R, 0, 0.2 * R, 0.15 * R, 0.5 * d, col);
      continue;
    }
    m.cyl(x, y - 0.19 * R, 0, 0.09 * R, 0.13 * R, 0.11 * R, 10, col);
    for (const sx of [-1, 1])
      m.box(
        x + sx * 0.1 * R,
        y - 0.08 * R,
        0,
        0.014 * R,
        0.11 * R,
        0.014 * R,
        T.steelDark,
        { hard: true },
      );
    m.cyl(
      x,
      y + 0.02 * R,
      0,
      0.15 * R,
      0.02 * R,
      0.07 * R,
      10,
      shade(col, 1.15),
    );
  }
}

function rocket(
  m: Parameters<Builder>[0],
  _v: number,
  w: number,
  d: number,
  h: number,
): void {
  const mn = Math.min(w, d);
  const r = (k: number) => k * mn;
  const full = m.lod === 0;
  m.lathe(
    0,
    0,
    0,
    [
      [r(0.21), 0],
      [r(0.16), 0.07 * h],
    ],
    T.steelDark,
    { seg: 14, mat: 'metal' },
  );
  m.lathe(
    0,
    0,
    0,
    [
      [r(0.19), 0.07 * h],
      [r(0.29), 0.17 * h],
      [r(0.32), 0.34 * h],
      [r(0.3), 0.52 * h],
      [r(0.265), 0.62 * h],
    ],
    T.white,
    { seg: 18, caps: false },
  );
  m.lathe(
    0,
    0,
    0,
    [
      [r(0.265), 0.62 * h],
      [r(0.215), 0.74 * h],
      [r(0.13), 0.86 * h],
      [r(0.04), 0.945 * h],
      [0, 0.955 * h],
    ],
    T.red,
    { seg: 18, caps: false },
  );
  ell(m, 0, 0.965 * h, 0, r(0.05), 0.035 * h, r(0.05), T.gold, {
    seg: 8,
    rings: 5,
    mat: 'metal',
  });
  for (const [y, k] of [
    [0.17, 0.3],
    [0.61, 0.275],
  ]) {
    m.cyl(0, y * h, 0, r(k), r(k), 0.022 * h, 18, T.gold, {
      hard: true,
      mat: 'metal',
      caps: false,
    });
    if (full)
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        m.xf(
          Math.cos(a) * r(k + 0.008),
          (y + 0.011) * h,
          Math.sin(a) * r(k + 0.008),
          () => dot(m, 0, 0, 0, r(0.017), T.steel, 6),
          Math.PI / 2 - a,
        );
      }
  }
  // two portholes facing front
  for (const [y, k, s] of [
    [0.45, 0.315, 0.12],
    [0.28, 0.305, 0.07],
  ]) {
    m.cyl(0, y * h, r(k - 0.01), r(s), r(s), r(0.05), 14, T.gold, {
      axis: 'z',
      mat: 'metal',
    });
    m.cyl(
      0,
      y * h,
      r(k + 0.012),
      r(s * 0.72),
      r(s * 0.66),
      r(0.03),
      14,
      T.sky,
      { axis: 'z', mat: 'glass' },
    );
    dot(
      m,
      -r(s * 0.25),
      y * h + r(s * 0.25),
      r(k + 0.028) + 0.012,
      r(s * 0.14),
      T.white,
      6,
    );
  }
  // swept fins with rounded pods
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    m.xf(
      0,
      0,
      0,
      () => {
        prism(
          m,
          [
            [r(0.24), 0.34 * h],
            [r(0.67), 0.13 * h],
            [r(0.67), 0.02 * h],
            [r(0.22), 0.11 * h],
          ],
          r(0.07),
          T.red,
        );
        stick(
          m,
          [r(0.66), 0.025 * h, 0],
          [r(0.66), 0.16 * h, 0],
          r(0.045),
          T.yellow,
        );
      },
      a,
    );
  }
  for (let i = -1; i <= 1; i++)
    star(
      m,
      i * r(0.11),
      0.56 * h,
      r(0.3 - Math.abs(i) * 0.02) + 0.012,
      r(0.045),
      i ? T.blue : T.red,
    );
}

function railway(f: Frac, density: number): void {
  const { w, d, h, m } = f;
  const full = m.lod === 0;
  // a table with legs, a grass top, a double oval of track
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      f.box(sx * 0.44, 0, sz * 0.42, 0.04, 0.42, 0.06, T.woodDark);
  f.box(0, 0.4, 0, 1, 0.12, 1, T.wood, { bevel: 0.12 });
  f.box(0, 0.52, 0, 0.95, 0.06, 0.94, T.green, { hard: true });
  const top = 0.58;
  const oval = (a: number, k: number): Vec3 => [
    Math.cos(a) * 0.4 * k * w,
    (top + 0.012) * h,
    Math.sin(a) * 0.38 * k * d,
  ];
  const n = full ? 36 : 12;
  for (const k of [0.94, 1.06]) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const b = ((i + 1) / n) * Math.PI * 2;
      m.quad(
        oval(a, k - 0.018),
        oval(a, k + 0.018),
        oval(b, k + 0.018),
        oval(b, k - 0.018),
        T.steelDark,
        [0, 1, 0],
      );
    }
  }
  if (full)
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const p = oval(a, 1);
      m.xf(
        p[0],
        top * h,
        p[2],
        () =>
          m.box(0, 0, 0, 0.065 * w, 0.011, 0.016 * d, T.woodDark, {
            hard: true,
          }),
        -Math.atan2(Math.sin(a) * 0.4, Math.cos(a) * 0.38),
      );
    }
  // train on the front straight
  for (const [i, c] of [T.red, T.blue, T.yellow, T.green].entries()) {
    const a = Math.PI / 2 - (i - 1.5) * 0.19;
    const p = oval(a, 1);
    const yaw = -Math.atan2(Math.cos(a) * 0.38, -Math.sin(a) * 0.4);
    m.xf(
      p[0],
      (top + 0.04) * h,
      p[2],
      () => {
        pill(m, 0, 0, 0, 0.062 * w, 0.12 * h, 0.075 * d, c, false, 0.35, 0.8);
        if (i === 0)
          m.cyl(
            0.014 * w,
            0.11 * h,
            0,
            0.012 * w,
            0.016 * w,
            0.08 * h,
            8,
            T.dark,
          );
      },
      yaw,
    );
  }
  // hills, houses, trees
  ell(m, -0.14 * w, top * h, -0.06 * d, 0.16 * w, 0.4 * h, 0.2 * d, 0x6fae54, {
    seg: 14,
    rings: 8,
    mat: 'matte',
  });
  ell(
    m,
    -0.12 * w,
    0.93 * h,
    -0.05 * d,
    0.055 * w,
    0.075 * h,
    0.07 * d,
    T.white,
    { seg: 8, rings: 5, mat: 'matte' },
  );
  const houses = [
    [0.08, 0.08],
    [0.2, -0.1],
    [0.04, -0.18],
    [-0.02, 0.18],
    [-0.24, 0.16],
    [0.2, 0.12],
    [0.12, -0.02],
    [-0.02, -0.02],
    [-0.16, -0.22],
  ];
  for (let i = 0; i < Math.min(density, houses.length); i++) {
    const [x, z] = houses[i];
    const bh = (0.13 + (i % 3) * 0.05) * h;
    m.box(
      x * w,
      top * h,
      z * d,
      0.075 * w,
      bh,
      0.09 * d,
      [T.cream, T.sky, T.tan, T.rose][i % 4],
    );
    m.cyl(
      x * w,
      top * h + bh,
      z * d,
      0.062 * w,
      0.004,
      0.11 * h,
      4,
      i % 2 ? T.red : T.navy,
    );
  }
  for (let i = 0; i < density; i++) {
    const a = (i / density) * Math.PI * 2 + 0.4;
    const x = Math.cos(a) * (0.27 - (i % 2) * 0.05) * w;
    const z = Math.sin(a) * 0.24 * d;
    ell(
      m,
      x,
      (top + 0.13) * h,
      z,
      0.026 * w,
      0.14 * h,
      0.04 * d,
      i % 2 ? T.darkGreen : T.leaf,
      { seg: 7, rings: 4, mat: 'foliage' },
    );
  }
  if (density >= 6) {
    m.cyl(
      0.3 * w,
      top * h,
      -0.02 * d,
      0.024 * w,
      0.018 * w,
      0.34 * h,
      8,
      T.stone,
    );
    m.cyl(
      0.3 * w,
      (top + 0.34) * h,
      -0.02 * d,
      0.032 * w,
      0.004,
      0.08 * h,
      8,
      T.red,
    );
  }
}
