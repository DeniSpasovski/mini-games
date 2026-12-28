import { PAL, type Mesher, type Vec3 } from './kit';

/**
 * Construction Site building helpers. The builders run with `Mesher.decoplanar` (builders.ts), so an
 * axis-aligned box face that lies in the plane of an earlier box's face is pulled in a few mm; cylinders,
 * balls and rotated boxes are not handled, keep them off other faces by hand (1-3 cm).
 *
 * Conventions: machines and vehicles run along X (front = +X), workers and signs face +Z, pivot at the
 * ground centre. Builders work in metres at the catalog size (w, d, h).
 */
export const S = {
  ...PAL,
  machine: 0xf2c230,
  machineDark: 0xc99a1e,
  steel: 0x7d8790,
  steelDark: 0x4f5862,
  galv: 0xb9c0c6,
  rust: 0x9a5a3a,
  primer: 0xa8483a,
  timber: 0xc79a62,
  timberDark: 0x9c7445,
  ply: 0xd8b98a,
  concrete: 0xb4b2ab,
  concreteDark: 0x8e8c86,
  concreteLight: 0xcfcdc6,
  dirt: 0x8a6a4a,
  dirtDark: 0x6e543b,
  sand: 0xe0c27a,
  gravel: 0x9a948a,
  rubble: 0x7e7a72,
  tarmac: 0x3a3d42,
  hivis: 0xf08a2b,
  hivisYellow: 0xd7e83a,
  reflect: 0xe8eef2,
  cab: 0x2f3438,
  beacon: 0xffa31a,
  mortar: 0xd8d2c4,
  water: 0x8fc4e8,
  plastic: 0xf0efe8,
  pane: 0x5b93bd,
  lugs: 0x33363a,
} as const;

/** Heap colours per variant: dirt, sand, gravel. */
export const HEAP_COLORS: [number, number, number][] = [
  [S.dirt, S.dirtDark, 0x9b7a55],
  [S.sand, 0xc9a964, 0xeed39a],
  [S.gravel, 0x7f7a72, 0xb2ada4],
];

/**
 * Wheel with its axis along Z at (x, z), standing on the ground (or centre height `y`): a rounded tyre,
 * tread lugs on big ones (full detail), a dished rim on the outer side.
 */
export function wheel(
  m: Mesher,
  x: number,
  z: number,
  r: number,
  width: number,
  o: { hub?: number; sides?: number; y?: number; tyre?: number } = {},
): void {
  const y = o.y ?? r;
  const s = z >= 0 ? 1 : -1;
  const tyre = o.tyre ?? S.rubber;
  const hub = o.hub ?? S.light;
  const hw = Math.max(0.01, width * 0.05);
  const face = z + s * (width / 2);
  if (m.lod === 1) {
    const sides = Math.min(o.sides ?? 8, 8);
    m.cyl(x, y, z, r, r, width, sides, tyre, { axis: 'z', mat: 'matte' });
    m.box(
      x,
      y - r * 0.4,
      face + s * (hw / 2 + 0.013),
      r * 0.8,
      r * 0.8,
      hw,
      hub,
      {
        hard: true,
      },
    );
    return;
  }
  const lugs = r >= 0.75;
  const R = lugs ? r * 0.95 : r;
  const half = width / 2;
  m.lathe(
    x,
    y,
    z,
    [
      [R * 0.6, -half],
      [R * 0.86, -half],
      [R, -half * 0.66],
      [R, half * 0.66],
      [R * 0.86, half],
      [R * 0.6, half],
    ],
    tyre,
    { axis: 'z', mat: 'matte', seg: r > 1 ? 18 : r > 0.75 ? 14 : 10 },
  );
  if (lugs) {
    const n = Math.min(18, Math.max(12, Math.round(r * 12)));
    for (let i = 0; i < n; i++)
      m.xf(
        x,
        y,
        z,
        () =>
          m.box(0, -r, 0, r * 0.17, r * 0.09, width * 0.84, S.lugs, {
            hard: true,
            mat: 'matte',
          }),
        0,
        0,
        (i / n) * Math.PI * 2,
      );
  }
  // rim: a raised ring, the dish inside it and the hub cap
  const sides = r > 1 ? 14 : 8;
  m.cyl(x, y, face + s * (hw / 2 + 0.004), R * 0.56, R * 0.56, hw, sides, hub, {
    axis: 'z',
    mat: 'metal',
    bevel: 0,
  });
  if (r >= 0.25) {
    m.cyl(
      x,
      y,
      face + s * (hw + 0.008),
      R * 0.38,
      R * 0.38,
      0.008,
      sides,
      S.steelDark,
      { axis: 'z', bevel: 0 },
    );
    m.cyl(x, y, face + s * (hw + 0.022), R * 0.16, R * 0.12, 0.02, 8, hub, {
      axis: 'z',
      bevel: 0,
    });
  }
}

/**
 * Crawler track along X centred on (x, z), `h` tall: a rounded belt with link pads, road wheels and the
 * drive sprocket on the outer side.
 */
export function track(
  m: Mesher,
  x: number,
  z: number,
  len: number,
  h: number,
  width: number,
  color: number = S.rubber,
): void {
  const r = h / 2;
  const L = len / 2;
  const belt: [number, number][] =
    m.lod === 0
      ? [
          [-L, 0.28],
          [-L + r * 0.16, 0.68],
          [-L + r * 0.46, 0.9],
          [-L + r, 0.98],
          [L - r, 0.98],
          [L - r * 0.46, 0.9],
          [L - r * 0.16, 0.68],
          [L, 0.28],
        ]
      : [
          [-L, 0.4],
          [-L + r * 0.6, 0.98],
          [L - r * 0.6, 0.98],
          [L, 0.4],
        ];
  hull(
    m,
    belt.map(([at, k]) => [
      x + at,
      (h * (0.98 - k)) / 2,
      (h * (0.98 + k)) / 2,
      width - 0.015,
      z,
    ]),
    color,
    { mat: 'matte', round: 0.15 },
  );
  const s = z >= 0 ? 1 : -1;
  const face = z + s * (width / 2);
  const n = m.lod === 0 ? Math.max(3, Math.round(len / h)) : 2;
  for (let i = 0; i < n; i++) {
    const wx = x - L + r + ((len - h) * i) / (n - 1);
    const end = i === 0 || i === n - 1;
    const wr = r * (end ? 0.64 : 0.4);
    m.cyl(
      wx,
      end ? r : r * 0.66,
      face + s * 0.022,
      wr,
      wr,
      0.03,
      8,
      S.steelDark,
      { axis: 'z', bevel: 0, mat: 'metal' },
    );
    if (m.lod === 0)
      m.cyl(
        wx,
        end ? r : r * 0.66,
        face + s * 0.048,
        wr * 0.42,
        wr * 0.42,
        0.02,
        8,
        S.galv,
        { axis: 'z', bevel: 0 },
      );
  }
  if (m.lod === 1) return;
  // link pads over the top run
  const links = Math.max(5, Math.round((len - h) / (h * 0.28)));
  for (let i = 0; i <= links; i++)
    m.box(
      x - L + r + ((len - h) * i) / links,
      h * 0.965,
      z,
      h * 0.13,
      h * 0.05 + 0.034,
      width * 1.04,
      S.lugs,
      { hard: true, mat: 'matte' },
    );
}

/** Cab: a painted waist, a glass house with corner posts, an overhanging roof with work lamps at +X. */
export function cab(
  m: Mesher,
  x: number,
  y0: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
  o: { paint?: boolean; glass0?: number; glass1?: number } = {},
): void {
  const paint = o.paint;
  const g0 = y0 + h * (o.glass0 ?? 0.4);
  const g1 = y0 + h * (o.glass1 ?? 0.88);
  const t = Math.min(w, d) * 0.07;
  m.box(x, y0, z, w, g0 - y0, d + 0.016, color, { paint });
  m.box(x, g0, z, w - t, g1 - g0, d - t, S.pane, { mat: 'glass', hard: true });
  for (const sx of m.lod === 0 ? [-1, 1] : [])
    for (const sz of [-1, 1])
      m.box(
        x + sx * (w / 2 - t * 0.6),
        g0,
        z + sz * (d / 2 - t * 0.6),
        t,
        g1 - g0,
        t,
        color,
        { paint },
      );
  m.box(x, g1, z, w * 1.04, y0 + h - g1, d * 1.04, color, { paint });
  if (m.lod === 1) return;
  // middle pillar, a roof panel and two work lamps
  for (const sz of [-1, 1])
    m.box(
      x - w * 0.12,
      g0,
      z + sz * (d / 2 - t * 0.45),
      t * 0.7,
      g1 - g0,
      t * 0.7,
      S.dark,
      { hard: true },
    );
  for (const sz of [-1, 1])
    m.box(
      x + w * 0.52,
      g1 + (y0 + h - g1) * 0.2,
      z + sz * d * 0.3,
      0.03,
      (y0 + h - g1) * 0.55,
      d * 0.18,
      S.lamp,
      { glow: true, hard: true },
    );
}

/** Rotating amber beacon on a cab roof. */
export function beacon(m: Mesher, x: number, y0: number, z: number, r = 0.1) {
  m.cyl(x, y0, z, r, r * 0.8, r * 1.4, 6, S.beacon, { glow: true });
}

/** Wooden pallet w x d (0.14 m tall): three runners and a deck. Returns the deck top height. */
export function pallet(m: Mesher, w: number, d: number, y0 = 0): number {
  for (const s of [-1, 0, 1])
    m.box(0, y0, (s * (d - 0.1)) / 2, w - 0.02, 0.1, 0.1, S.timberDark);
  m.box(0, y0 + 0.1, 0, w, 0.04, d, S.timber);
  return y0 + 0.14;
}

/** Hand rail along X at height `y` (posts every ~1.5 m). */
export function railX(
  m: Mesher,
  x0: number,
  x1: number,
  z: number,
  y: number,
  h = 1,
  color: number = S.hivis,
  t = 0.05,
): void {
  const n = Math.max(1, Math.round(Math.abs(x1 - x0) / 1.5));
  for (let i = 0; i <= n; i++)
    m.box(x0 + ((x1 - x0) * i) / n, y, z, t, h - t, t, color);
  m.box((x0 + x1) / 2, y + h - t, z, Math.abs(x1 - x0) + t, t, t * 1.2, color);
}

/** Hand rail along Z at height `y`. */
export function railZ(
  m: Mesher,
  x: number,
  z0: number,
  z1: number,
  y: number,
  h = 1,
  color: number = S.hivis,
  t = 0.05,
): void {
  const n = Math.max(1, Math.round(Math.abs(z1 - z0) / 1.5));
  for (let i = 0; i <= n; i++)
    m.box(x, y, z0 + ((z1 - z0) * i) / n, t, h - t, t, color);
  m.box(x, y + h - t, (z0 + z1) / 2, t * 1.2, t, Math.abs(z1 - z0) + t, color);
}

/**
 * A straight bar from (x0, y0) to (x1, y1) in the XZ-plane slice at `z` (a box rotated about Z):
 * booms, braces, ladders. `t` = thickness (y), `dz` = width along Z.
 */
export function bar(
  m: Mesher,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z: number,
  t: number,
  dz: number,
  color: number,
  o: { paint?: boolean; hard?: boolean } = {},
): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const a = Math.atan2(y1 - y0, x1 - x0);
  m.xf(
    (x0 + x1) / 2,
    (y0 + y1) / 2,
    z,
    () =>
      m.box(0, -t / 2, 0, len, t, dz, color, { paint: o.paint, hard: o.hard }),
    0,
    0,
    a,
  );
}

/** A bar from (z0, y0) to (z1, y1) in the slice at `x` (a box rotated about X). */
export function barZ(
  m: Mesher,
  z0: number,
  y0: number,
  z1: number,
  y1: number,
  x: number,
  t: number,
  dx: number,
  color: number,
): void {
  const len = Math.hypot(z1 - z0, y1 - y0);
  const a = Math.atan2(y1 - y0, z1 - z0);
  m.xf(
    x,
    (y0 + y1) / 2,
    (z0 + z1) / 2,
    () => m.box(0, -t / 2, 0, dx, t, len, color),
    0,
    -a,
    0,
  );
}

/**
 * Square lattice mast (tower crane, piling leader): four corner posts and zig-zag braces on the
 * +Z / -Z faces, from y0 up `h`, side `s`, post thickness `t`.
 */
export function mast(
  m: Mesher,
  x: number,
  z: number,
  y0: number,
  h: number,
  s: number,
  t: number,
  color: number,
  o: { paint?: boolean; step?: number } = {},
): void {
  const half = s / 2 - t / 2;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      m.box(x + sx * half, y0, z + sz * half, t, h, t, color, {
        paint: o.paint,
      });
  const step = o.step ?? s * 1.4;
  const n = Math.max(1, Math.floor(h / step));
  const dy = h / n;
  for (let i = 0; i < n; i++) {
    const ya = y0 + i * dy;
    const flip = i % 2 === 0 ? 1 : -1;
    // alternate the depth of the braces so neighbouring ones never share a plane where they meet
    const inset = i % 2 === 0 ? 0 : t * 0.12;
    for (const sz of [-1, 1])
      bar(
        m,
        x - flip * half,
        ya + t,
        x + flip * half,
        ya + dy,
        z + sz * (half - inset),
        t * 0.7,
        t * (i % 2 === 0 ? 0.8 : 0.5),
        color,
        { paint: o.paint },
      );
  }
}

/** Triangular-section lattice jib along X from x0 to x1 at height y0 (bottom chords), depth `s`, height `hh`. */
export function jib(
  m: Mesher,
  x0: number,
  x1: number,
  y0: number,
  s: number,
  hh: number,
  t: number,
  color: number,
  o: { paint?: boolean; step?: number } = {},
): void {
  const len = Math.abs(x1 - x0);
  const cx = (x0 + x1) / 2;
  for (const sz of [-1, 1])
    m.box(cx, y0, sz * (s / 2 - t / 2), len, t, t, color, { paint: o.paint });
  m.box(cx, y0 + hh - t, 0, len, t, t * 1.1, color, { paint: o.paint });
  const step = o.step ?? hh * 1.6;
  const n = Math.max(1, Math.floor(len / step));
  const dx = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const xa = x0 + i * dx;
    const flip = i % 2 === 0;
    bar(
      m,
      flip ? xa : xa + dx,
      y0 + t,
      flip ? xa + dx : xa,
      y0 + hh - t,
      0,
      t * 0.6,
      t * (i % 2 === 0 ? 0.7 : 0.45),
      color,
      { paint: o.paint },
    );
  }
}

/** Ladder up the +Z / -Z side of something: two rails and rungs, at (x, z), from y0 to y1. */
export function ladder(
  m: Mesher,
  x: number,
  z: number,
  y0: number,
  y1: number,
  color: number = S.galv,
  wid = 0.45,
): void {
  for (const s of [-1, 1])
    m.box(x + (s * wid) / 2, y0, z, 0.05, y1 - y0, 0.05, color);
  const n = Math.max(2, Math.floor((y1 - y0) / 0.6));
  for (let i = 1; i < n; i++)
    m.box(
      x,
      y0 + ((y1 - y0) * i) / n,
      z + 0.012,
      wid - 0.06,
      0.04,
      0.03,
      color,
    );
}

// ------------------------------------------------------------------------------------- machine parts

export interface Skin {
  paint?: boolean;
  /** 0 = nearly square (default 0.2), 1 = elliptic. */
  round?: number;
  mat?: 'matte' | 'plastic' | 'metal' | 'glass';
}

/** One cross-section of a body: x, bottom, top, width, z offset. */
export type Sec = [number, number, number, number, number?];

/** Bodies built so far on a Mesher: each is a few mm off the last, so their faces never share a plane. */
const bodies = new WeakMap<Mesher, number>();

/**
 * A one-piece body over cross-sections along X: a rectangle with chamfered edges (`round` = how deep),
 * flat along the run and smooth round the edges. Simple detail: plain rectangles.
 */
export function hull(
  m: Mesher,
  secs: Sec[],
  color: number,
  o: Skin = {},
): void {
  const k = (bodies.get(m) ?? 0) + 1;
  bodies.set(m, k);
  const off = ((k % 5) + 1) * 0.0057;
  const paint = !!o.paint;
  const round = m.lod === 0 ? (o.round ?? 0.2) : 0;
  /** Ring corners (y, z) and, for each, which way its flat face looks. */
  const ring = ([, y0, y1, w, z = 0]: Sec): [number, number][] => {
    const top = y1 + off;
    const hw = w / 2 + off;
    if (!round)
      return [
        [y0, z - hw],
        [top, z - hw],
        [top, z + hw],
        [y0, z + hw],
      ];
    const c = round * Math.min(top - y0, 2 * hw) * 0.55;
    return [
      [y0 + c, z - hw],
      [top - c, z - hw],
      [top, z - hw + c],
      [top, z + hw - c],
      [top - c, z + hw],
      [y0 + c, z + hw],
      [y0, z + hw - c],
      [y0, z - hw + c],
    ];
  };
  const rings = secs.map(ring);
  const n = rings[0].length;
  const at = (i: number, j: number): Vec3 => [
    secs[i][0],
    rings[i][j][0],
    rings[i][j][1],
  ];
  /** Faces of the ring in order: outward (y, z), one per flat side; chamfers sit between them. */
  const faces: [number, number][] = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  // the kit has no public extruder: set the part's material and paint the way its own shapes do
  m['style'](color, { paint: o.paint, mat: o.mat });
  for (let i = 0; i + 1 < secs.length; i++) {
    const dx = secs[i + 1][0] - secs[i][0] || 1e-6;
    /** Outward normal of flat side `f` over this span, tilted by the slope of the run. */
    const normal = (f: number): Vec3 => {
      const [fy, fz] = faces[f % 4];
      const a = i;
      const b = i + 1;
      const j = round ? (f % 4) * 2 : f % 4;
      const slope = fy
        ? (rings[b][j][0] - rings[a][j][0]) / dx
        : (rings[b][j][1] - rings[a][j][1]) / dx;
      const l = Math.hypot(1, slope);
      return [(-slope * (fy || fz)) / l, fy / l, fz / l];
    };
    for (let j = 0; j < n; j++) {
      const q = (j + 1) % n;
      // flat sides join corners 2f and 2f + 1; the chamfer after them blends into side f + 1
      const n0 = normal(round ? j >> 1 : j);
      const n1 = round && j % 2 ? normal((j >> 1) + 1) : n0;
      const hint: Vec3 = [n0[0] + n1[0], n0[1] + n1[1], n0[2] + n1[2]];
      m.quad(
        at(i, j),
        at(i + 1, j),
        at(i + 1, q),
        at(i, q),
        color,
        hint,
        paint,
        undefined,
        round ? [n0, n0, n1, n1] : undefined,
      );
    }
  }
  for (const [i, dir] of [
    [0, -1],
    [secs.length - 1, 1],
  ])
    for (let j = 1; j + 1 < n; j++)
      m.tri(at(i, 0), at(i, j), at(i, j + 1), color, [dir, 0, 0], paint);
  m['unstyle']();
}

/** A rounded housing from x0 to x1: engine covers, decks, counterweights. `soft` = how far the ends curve. */
export function pod(
  m: Mesher,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  w: number,
  color: number,
  o: Skin & { z?: number; soft?: number } = {},
): void {
  const z = o.z ?? 0;
  const k = Math.min(o.soft ?? 0.18, (x1 - x0) * 0.3, (y1 - y0) * 0.45);
  const secs: Sec[] =
    m.lod === 0
      ? [
          [x0, y0 + k * 0.4, y1 - k, w - k, z],
          [x0 + k * 0.35, y0, y1 - k * 0.3, w - k * 0.3, z],
          [x0 + k, y0, y1, w, z],
          [x1 - k, y0, y1, w, z],
          [x1 - k * 0.35, y0, y1 - k * 0.3, w - k * 0.3, z],
          [x1, y0 + k * 0.4, y1 - k, w - k, z],
        ]
      : [
          [x0, y0, y1 - k * 0.6, w - k * 0.6, z],
          [x0 + k, y0, y1, w, z],
          [x1 - k, y0, y1, w, z],
          [x1, y0, y1 - k * 0.6, w - k * 0.6, z],
        ];
  hull(m, secs, color, o);
}

/** A box-section arm from (x0, y0) to (x1, y1) at `z`, `t0` / `t1` thick at its ends and `w` wide. */
export function beam(
  m: Mesher,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z: number,
  t0: number,
  t1: number,
  w: number,
  color: number,
  o: Skin & { pins?: boolean } = {},
): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  m.xf(
    x0,
    y0,
    z,
    () =>
      hull(
        m,
        [
          [-t0 * 0.4, -t0 * 0.3, t0 * 0.3, w],
          [0, -t0 / 2, t0 / 2, w],
          [len, -t1 / 2, t1 / 2, w],
          [len + t1 * 0.4, -t1 * 0.3, t1 * 0.3, w],
        ],
        color,
        o,
      ),
    0,
    0,
    Math.atan2(y1 - y0, x1 - x0),
  );
  if (m.lod === 0 && o.pins !== false)
    for (const [x, y, t] of [
      [x0, y0, t0],
      [x1, y1, t1],
    ])
      m.cyl(x, y, z, t * 0.24, t * 0.24, w + 0.14, 8, S.steelDark, {
        axis: 'z',
        bevel: 0,
        mat: 'metal',
      });
}

/** Hydraulic ram: a dark barrel and a bright rod. */
export function ram(
  m: Mesher,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z: number,
  r: number,
): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (m.lod === 1) return bar(m, x0, y0, x1, y1, z, r * 1.6, r * 1.6, S.steel);
  m.xf(
    x0,
    y0,
    z,
    () => {
      m.cyl(len * 0.3, 0, 0, r, r, len * 0.6, 6, S.steelDark, {
        axis: 'x',
        bevel: 0,
        mat: 'metal',
      });
      m.cyl(len * 0.78, 0, 0, r * 0.6, r * 0.6, len * 0.44, 6, S.chrome, {
        axis: 'x',
        bevel: 0,
        mat: 'metal',
      });
    },
    0,
    0,
    Math.atan2(y1 - y0, x1 - x0),
  );
}

/** Black / yellow hazard stripes: `n` blocks across a face that looks along X (at x, spanning z). */
export function hazardX(
  m: Mesher,
  x: number,
  y0: number,
  z: number,
  h: number,
  wid: number,
  n = 8,
): void {
  const k = m.lod === 0 ? n : 4;
  for (let i = 0; i < k; i++)
    m.box(
      x,
      y0,
      z - wid / 2 + (wid * (i + 0.5)) / k,
      0.04,
      h,
      wid / k,
      i % 2 ? S.black : S.yellow,
      { hard: true },
    );
}

/** Hazard stripes on a face that looks along Z (at z, spanning x). */
export function hazardZ(
  m: Mesher,
  x: number,
  y0: number,
  z: number,
  h: number,
  len: number,
  n = 8,
): void {
  const k = m.lod === 0 ? n : 4;
  for (let i = 0; i < k; i++)
    m.box(
      x - len / 2 + (len * (i + 0.5)) / k,
      y0,
      z,
      len / k,
      h,
      0.04,
      i % 2 ? S.black : S.yellow,
      { hard: true },
    );
}

/** Lamps on a front (+X) or rear face at x. */
export function lamps(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  size = 0.18,
  color: number = S.lamp,
): void {
  for (const s of [-1, 1]) {
    if (m.lod === 0)
      m.box(x - 0.012, y - 0.02, s * z, 0.03, size + 0.04, size * 1.6, S.dark);
    m.box(x + 0.012, y, s * z, 0.03, size, size * 1.3, color, {
      glow: true,
      hard: true,
    });
  }
}

/** Radiator grille on a face that looks along +X. */
export function grille(
  m: Mesher,
  x: number,
  y0: number,
  z: number,
  h: number,
  wid: number,
): void {
  m.box(x, y0, z, 0.03, h, wid, S.dark, { hard: true });
  if (m.lod === 1) return;
  const n = 5;
  for (let i = 0; i < n; i++)
    m.box(
      x + 0.022,
      y0 + (h * (i + 0.25)) / n,
      z,
      0.02,
      (h / n) * 0.4,
      wid * 0.92,
      S.galv,
      { hard: true, mat: 'metal' },
    );
}

/** Upright exhaust pipe with a muffler and a dark tip. */
export function exhaust(
  m: Mesher,
  x: number,
  y0: number,
  z: number,
  h: number,
  r: number,
): void {
  if (m.lod === 1) {
    m.cyl(x, y0, z, r * 1.3, r * 1.1, h, 6, S.steelDark);
    return;
  }
  m.cyl(x, y0, z, r * 1.5, r * 1.5, h * 0.45, 8, S.steelDark, {
    mat: 'metal',
  });
  m.cyl(x, y0 + h * 0.45, z, r, r, h * 0.45, 8, S.galv, { mat: 'metal' });
  m.cyl(x, y0 + h * 0.9, z, r * 1.15, r * 1.15, h * 0.1, 8, S.black);
}

/** Toothed digging bucket opening towards +X: floor, curved back and two cheeks. */
export function bucket(
  m: Mesher,
  x: number,
  y0: number,
  z: number,
  len: number,
  h: number,
  wid: number,
  color: number,
  o: Skin & { teeth?: number; lip?: number } = {},
): void {
  const t = Math.min(len, wid) * 0.08;
  if (m.lod === 1)
    return hull(
      m,
      [
        [x, y0 + h * 0.25, y0 + h * 0.85, wid, z],
        [x + len * 0.3, y0, y0 + h, wid, z],
        [x + len, y0, y0 + h * 0.25, wid, z],
      ],
      color,
      o,
    );
  // back and floor as one bent plate
  hull(
    m,
    [
      [x, y0 + h * 0.3, y0 + h * 0.82, wid, z],
      [x + len * 0.14, y0 + h * 0.07, y0 + h * 0.34, wid, z],
      [x + len * 0.34, y0, y0 + t, wid, z],
      [x + len * 0.86, y0, y0 + t, wid, z],
    ],
    color,
    o,
  );
  m.box(x + len * 0.06, y0 + h * 0.34, z, t, h * 0.66, wid - t, color, {
    paint: o.paint,
  });
  for (const s of [-1, 1])
    hull(
      m,
      [
        [
          x + len * 0.02,
          y0 + h * 0.3,
          y0 + h * 0.8,
          t,
          z + s * (wid / 2 + 0.015),
        ],
        [x + len * 0.3, y0, y0 + h, t, z + s * (wid / 2 + 0.015)],
        [x + len * 0.845, y0, y0 + h * 0.28, t, z + s * (wid / 2 + 0.015)],
      ],
      color,
      o,
    );
  // the steel lip and its teeth
  m.box(x + len * 0.86, y0, z, len * 0.08, t * 2.3, wid + t, S.steelDark, {
    mat: 'metal',
  });
  const n = m.lod === 0 ? (o.teeth ?? 4) : 0;
  for (let i = 0; i < n; i++)
    m.box(
      x + len * 0.96,
      y0,
      z - wid / 2 + (wid * (i + 0.5)) / n,
      len * 0.14,
      t,
      (wid / n) * 0.34,
      o.lip ?? S.galv,
      { hard: true, mat: 'metal' },
    );
}

/** Lumpy load of rock / spoil in a body: a few overlapping mounds. */
export function rubbleLoad(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  color: number = S.dirt,
): void {
  const mound = (dx: number, dz: number, k: number, h: number, seed: number) =>
    m.ball(x + dx * rx, y, z + dz * rz, rx * k, ry * h, rz * k, color, {
      half: true,
      jitter: 0.16,
      seed,
      seg: 8,
      rings: 4,
      surf: 'dirt',
      mat: 'matte',
    });
  mound(0, 0, 0.92, 0.86, 7);
  mound(0.4, 0.2, 0.55, 1, 11);
  if (m.lod === 0) {
    mound(-0.45, -0.25, 0.5, 0.82, 17);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      const d = 0.25 + (i % 4) * 0.17;
      const s = Math.min(rx, rz) * (0.09 + (i % 3) * 0.035);
      m.ball(
        x + Math.cos(a) * d * rx,
        y + ry * (0.82 - d * 0.6),
        z + Math.sin(a) * d * rz,
        s,
        s * 0.75,
        s,
        i % 2 ? color : S.dirtDark,
        { hard: true, jitter: 0.3, seed: i, seg: 5, rings: 3, mat: 'matte' },
      );
    }
  }
}
