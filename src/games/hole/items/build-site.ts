import type { Builder } from './build-small';
import type { Mesher, Vec3 } from './kit';
import {
  HEAP_COLORS,
  S,
  bar,
  barZ,
  beacon,
  beam,
  bucket,
  cab,
  exhaust,
  grille,
  hazardX,
  hazardZ,
  hull,
  ladder,
  lamps,
  pallet,
  pod,
  railX,
  railZ,
  ram,
  track,
  wheel,
} from './kit-site';
import type { Surface } from './surfaces';

/**
 * Construction Site: materials, hand tools, crew, site furniture and heaps (mostly tiers 1-14).
 * Metres at the catalog size, pivot at the ground centre; machines run along X, workers and signs face +Z.
 */

const P = { paint: true };
const W = S.white;

// ------------------------------------------------------------------------------------------- heaps

/** Deterministic 0..1 noise from two integers. */
const rnd = (a: number, b: number): number => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** One tipped pile: a cone with a rounded crest, slumping ridges down its sides and a ragged foot. */
function pile(
  m: Mesher,
  cx: number,
  cz: number,
  r: number,
  h: number,
  colors: [number, number, number],
  surf: Surface,
  seed: number,
) {
  const seg = m.lod === 0 ? 20 : 11;
  const profile: [number, number][] =
    m.lod === 0
      ? [
          [1, 0],
          [0.86, 0.11],
          [0.68, 0.32],
          [0.47, 0.6],
          [0.29, 0.81],
          [0.14, 0.95],
        ]
      : [
          [1, 0],
          [0.6, 0.45],
          [0.24, 0.87],
        ];
  const point = (i: number, k: number): Vec3 => {
    const a = ((k % seg) / seg) * Math.PI * 2;
    const [pr, ph] = profile[i];
    // ridges run down the slope: a few slow waves round the pile plus a little grit
    const ridge =
      1 +
      0.09 * Math.sin(a * 3 + seed) +
      0.06 * Math.sin(a * 7 + seed * 2.3 + i * 0.6) +
      (rnd(seed + (k % seg), i) - 0.5) * (i ? 0.09 : 0.14);
    return [
      cx + Math.cos(a) * r * pr * ridge,
      i ? h * ph * (1 + (rnd(k % seg, seed + i) - 0.5) * 0.07) : 0,
      cz + Math.sin(a) * r * pr * ridge,
    ];
  };
  const last = profile.length - 1;
  const tip: Vec3 = [cx, h, cz];
  const normal = (i: number, k: number): Vec3 => {
    const around = sub(point(i, k + 1), point(i, k - 1 + seg));
    const up = sub(
      i < last ? point(i + 1, k) : tip,
      i > 0 ? point(i - 1, k) : point(0, k),
    );
    const n = cross(up, around);
    const l = Math.hypot(...n) || 1;
    return [n[0] / l, n[1] / l, n[2] / l];
  };
  // darker furrows and pale crests that follow the ridges, blended from vertex to vertex
  const tone = (i: number, k: number): number => {
    const a = ((k % seg) / seg) * Math.PI * 2;
    const furrow =
      0.5 -
      0.32 * Math.sin(a * 3 + seed) -
      0.24 * Math.sin(a * 7 + seed * 2.3 + i * 0.6);
    const height = i / (last + 1);
    const dark = Math.max(0, Math.min(1, furrow)) * (1 - height) * 0.75;
    const base = mixColor(colors[0], colors[2], height * height);
    return mixColor(base, colors[1], dark);
  };
  // the kit has no public way to shape a surface: set the part's material the way its own shapes do
  m['style'](colors[0], { surf, mat: 'matte' });
  for (let k = 0; k < seg; k++) {
    const mid = ((k + 0.5) / seg) * Math.PI * 2;
    const hint: Vec3 = [Math.cos(mid), 0.8, Math.sin(mid)];
    const face = (...at: [number, number][]): void =>
      m.tri(
        point(...at[0]),
        point(...at[1]),
        at[2] ? point(...at[2]) : tip,
        colors[0],
        hint,
        false,
        undefined,
        at[2]
          ? at.map((q) => normal(...q))
          : [...at.map((q) => normal(...q)), [0, 1, 0]],
        at[2]
          ? at.map((q) => tone(...q))
          : [...at.map((q) => tone(...q)), colors[2]],
      );
    for (let i = 0; i < last; i++) {
      face([i, k], [i, k + 1], [i + 1, k + 1]);
      face([i, k], [i + 1, k + 1], [i + 1, k]);
    }
    face([last, k], [last, k + 1]);
  }
  m['unstyle']();
}

/** Colour `a` moved `t` (0..1) of the way to colour `b`. */
const mixColor = (a: number, b: number, t: number): number =>
  [16, 8, 0].reduce((out, shift) => {
    const from = (a >> shift) & 255;
    const to = (b >> shift) & 255;
    return out | (Math.round(from + (to - from) * t) << shift);
  }, 0);
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Edible landscape: tipped piles of dirt, sand or gravel (the variant), fitted to w x d x h. */
function heap(
  m: Mesher,
  v: number,
  w: number,
  d: number,
  h: number,
  big = false,
) {
  const colors = HEAP_COLORS[v % 3];
  const surf: Surface = (['dirt', 'sand', 'asphalt'] as const)[v % 3];
  m.fitted(w, d, h, (q) => {
    pile(q, 0, 0, 1, 1.05, colors, surf, 3 + v);
    pile(q, 0.66, 0.22, 0.62, 0.62, colors, surf, 11 + v);
    pile(q, -0.55, -0.3, 0.6, 0.5, colors, surf, 23 + v);
    // lumps that rolled to the foot: clods, stones for gravel
    const lumps = q.lod === 0 ? (big ? 11 : 6) : big ? 3 : 0;
    for (let i = 0; i < lumps; i++) {
      const a = i * 2.39 + v;
      const s = 0.045 + rnd(i, v) * (big ? 0.05 : 0.07);
      q.ball(
        Math.cos(a) * 1.02,
        s * 0.5,
        Math.sin(a) * 0.9,
        s,
        s * 0.75,
        s,
        v % 3 === 2 ? S.rubble : colors[i % 2],
        { hard: true, jitter: 0.25, seed: i, seg: 5, rings: 3, mat: 'matte' },
      );
    }
  });
}

// ------------------------------------------------------------------------------------- small pieces

/** A soft filled sack: a flat cushion. */
function sack(
  m: Mesher,
  x: number,
  y0: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
) {
  m.ball(x, y0 + h / 2, z, w / 2, h / 2, d / 2, color, {
    square: 4.5,
    mat: 'matte',
    surf: 'fabric',
  });
}

/** Straps round a stack along Z: a band over the top and down both sides. */
function straps(
  m: Mesher,
  xs: number[],
  y0: number,
  h: number,
  d: number,
  color: number,
) {
  for (const x of xs) {
    m.box(x, y0 + h - 0.004, 0, 0.045, 0.014, d + 0.024, color, { hard: true });
    for (const s of [-1, 1])
      m.box(x, y0, s * (d / 2 + 0.008), 0.045, h, 0.012, color, { hard: true });
  }
}

/** Shipping container along X, `len` long, 2.44 x 2.6: corrugated sides and roof, corner posts, doors at -X. */
function container(m: Mesher, len: number) {
  const Wd = 2.44;
  const H = 2.6;
  m.box(0, 0.05, 0, len - 0.16, H - 0.15, Wd - 0.12, W, P);
  for (const sz of [-1, 1]) {
    m.box(0, 0, (sz * (Wd - 0.1)) / 2, len, 0.16, 0.1, S.steelDark);
    m.box(0, H - 0.15, (sz * (Wd - 0.1)) / 2, len, 0.15, 0.1, S.steelDark);
    for (const sx of [-1, 1]) {
      m.box(
        (sx * (len - 0.12)) / 2,
        0,
        (sz * (Wd - 0.1)) / 2,
        0.13,
        H,
        0.11,
        S.steelDark,
      );
      // corner castings
      m.box(
        (sx * (len - 0.18)) / 2,
        H - 0.12,
        (sz * (Wd - 0.18)) / 2,
        0.18,
        0.13,
        0.18,
        S.dark,
      );
    }
    // corrugation ribs, proud of the side
    const n = Math.max(3, Math.round(len / (m.lod === 0 ? 0.45 : 0.7)));
    for (let i = 1; i < n; i++)
      m.box(
        -len / 2 + (len * i) / n,
        0.16,
        (sz * (Wd - 0.1)) / 2,
        (len / n) * 0.45,
        H - 0.31,
        0.07,
        W,
        { paint: true, bevel: 0.025 },
      );
  }
  // end frames and roof ribs
  for (const sx of [-1, 1])
    m.box(
      (sx * (len - 0.1)) / 2,
      H - 0.14,
      0,
      0.11,
      0.13,
      Wd - 0.1,
      S.steelDark,
    );
  const r = Math.max(3, Math.round(len / 0.9));
  for (let i = 1; i < r; i++)
    m.box(-len / 2 + (len * i) / r, H - 0.11, 0, 0.3, 0.09, Wd - 0.3, W, P);
  // doors with lock bars at the -X end
  m.box(-len / 2 + 0.02, 0.2, 0, 0.06, H - 0.4, Wd - 0.3, W, P);
  for (const z of [-0.85, -0.35, 0.35, 0.85]) {
    m.box(-len / 2 - 0.02, 0.25, z, 0.04, H - 0.5, 0.05, S.galv);
    if (m.lod === 0)
      m.box(-len / 2 - 0.045, 1.1, z + 0.09, 0.03, 0.06, 0.24, S.galv);
  }
}

/** A portable cabin floor: skids, painted walls, windows with frames and a flat roof with a rim. */
function cabinShell(
  m: Mesher,
  y0: number,
  w: number,
  h: number,
  d: number,
  color: number,
  o: { paint?: boolean; windows: number[]; back?: number[]; door?: number },
) {
  m.box(0, y0 + 0.15, 0, w, h, d, color, { paint: o.paint });
  m.box(0, y0 + 0.15 + h, 0, w + 0.1, 0.14, d + 0.1, S.grey);
  for (const sx of m.lod === 0 ? [-1, 1] : [])
    for (const sz of [-1, 1])
      m.box(
        sx * (w / 2 - 0.04),
        y0 + 0.1,
        sz * (d / 2 - 0.04),
        0.14,
        h + 0.08,
        0.14,
        S.steelDark,
      );
  const win = (x: number, sz: number) => {
    const z = sz * (d / 2);
    if (m.lod === 0)
      m.box(x, y0 + 1.02, z + sz * 0.012, 1.1, 0.96, 0.024, S.white);
    m.box(x, y0 + 1.1, z + sz * 0.03, 0.96, 0.8, 0.016, S.pane, {
      mat: 'glass',
    });
    if (m.lod === 0) {
      m.box(x, y0 + 1.1, z + sz * 0.045, 0.06, 0.8, 0.012, S.white);
      m.box(x, y0 + 0.96, z + sz * 0.05, 1.16, 0.06, 0.1, S.galv);
    }
  };
  for (const x of o.windows) win(x, 1);
  for (const x of o.back ?? []) win(x, -1);
  if (o.door !== undefined) {
    m.box(o.door, y0 + 0.2, d / 2 + 0.014, 0.9, 1.98, 0.028, S.steelDark);
    m.box(o.door, y0 + 1.5, d / 2 + 0.036, 0.4, 0.42, 0.012, S.pane, {
      mat: 'glass',
    });
    m.box(o.door + 0.28, y0 + 1.1, d / 2 + 0.042, 0.1, 0.05, 0.03, S.chrome);
  }
}

const BUILDERS: Record<string, Builder> = {
  // ---------------------------------------------------------------- tier 1
  brick(m) {
    m.box(0, 0, 0, 0.24, 0.074, 0.12, S.brick, { paint: true, bevel: 0.008 });
    for (const x of [-0.072, 0, 0.072])
      m.box(x, 0.074, 0, 0.044, 0.006, 0.062, 0x7a3a2a, { hard: true });
  },
  concrete_block(m) {
    m.box(0, 0, 0, 0.4, 0.19, 0.2, S.concrete, { surf: 'sand' });
    for (const s of [-1, 1]) {
      m.box(s * 0.095, 0.19, 0, 0.135, 0.008, 0.125, S.concreteLight);
      m.box(s * 0.095, 0.198, 0, 0.1, 0.004, 0.09, 0x55534e, { hard: true });
    }
  },
  hard_hat(m) {
    m.cyl(0, 0, 0.012, 0.128, 0.122, 0.022, 14, W, P);
    m.box(0, 0.001, 0.105, 0.14, 0.013, 0.075, W, P);
    m.ball(0, 0.02, -0.004, 0.118, 0.13, 0.112, W, { half: true, paint: true });
    // the ridge over the crown and a badge
    m.ball(0, 0.03, -0.004, 0.028, 0.13, 0.118, W, {
      half: true,
      paint: true,
      square: 2.6,
    });
    m.box(0, 0.055, 0.103, 0.05, 0.035, 0.016, S.white);
  },
  paint_bucket(m) {
    m.cyl(0, 0, 0, 0.13, 0.148, 0.32, 12, W, { paint: true, caps: false });
    m.cyl(0, 0.3, 0, 0.153, 0.153, 0.026, 12, S.chrome, { caps: false });
    // wet paint inside, a run down the side, a label
    m.cyl(0, 0.3, 0, 0.14, 0.14, 0.012, 12, W, P);
    m.box(-0.07, 0.2, 0.128, 0.04, 0.105, 0.018, W, P);
    m.box(0.02, 0.09, 0.143, 0.12, 0.1, 0.012, S.white);
    for (const s of m.lod === 0 ? [-1, 1] : []) {
      beam(
        m,
        s * 0.146,
        0.27,
        s * 0.12,
        0.345,
        0,
        0.014,
        0.014,
        0.014,
        S.dark,
        {
          pins: false,
        },
      );
    }
    m.box(0, 0.342, 0, 0.25, 0.014, 0.016, S.dark);
    m.box(0, 0.338, 0, 0.09, 0.022, 0.032, S.timber);
  },
  jerrycan(m) {
    m.box(0, 0, 0, 0.36, 0.37, 0.17, W, { paint: true, bevel: 0.035 });
    // pressed cross on both faces
    for (const s of [-1, 1])
      for (const a of [-0.72, 0.72])
        m.xf(
          -0.01,
          0.18,
          s * (a > 0 ? 0.086 : 0.093),
          () => m.box(0, -0.014, 0, 0.3, 0.028, 0.012, W, P),
          0,
          0,
          a,
        );
    for (const x of [-0.12, -0.02]) m.box(x, 0.37, 0, 0.034, 0.05, 0.05, W, P);
    m.box(-0.07, 0.42, 0, 0.17, 0.036, 0.05, W, P);
    m.cyl(0.11, 0.37, 0, 0.034, 0.028, 0.06, 8, S.black);
    m.cyl(0.11, 0.43, 0, 0.038, 0.038, 0.028, 8, S.chrome);
  },
  road_cone(m) {
    m.box(0, 0, 0, 0.4, 0.045, 0.4, S.rubber);
    m.lathe(
      0,
      0.045,
      0,
      [
        [0.165, 0],
        [0.135, 0.035],
        [0.03, 0.66],
        [0.018, 0.675],
      ],
      S.hivis,
      { mat: 'plastic' },
    );
    const r = (y: number) => 0.135 - (0.105 * (y - 0.08)) / 0.625 + 0.007;
    for (const [y, hh] of [
      [0.27, 0.13],
      [0.49, 0.085],
    ])
      m.cyl(0, y, 0, r(y), r(y + hh), hh, 10, S.reflect, {
        caps: false,
        mat: 'plastic',
      });
  },
  toolbox(m) {
    m.box(0, 0, 0, 0.5, 0.16, 0.24, W, P);
    m.box(0, 0.16, 0, 0.51, 0.02, 0.246, S.steelDark);
    pod(m, -0.245, 0.245, 0.18, 0.23, 0.23, W, { paint: true, soft: 0.04 });
    for (const x of [-0.15, 0.15])
      m.box(x, 0.12, 0.128, 0.05, 0.07, 0.014, S.chrome);
    for (const s of [-1, 1])
      m.box(s * 0.11, 0.225, 0, 0.028, 0.036, 0.032, S.black);
    m.box(0, 0.246, 0, 0.26, 0.022, 0.04, S.black);
  },
  worker(m) {
    // faces +Z: boots, trousers, hi-vis vest with bright bands, arms, head with a hard hat
    const full = m.lod === 0;
    for (const s of [-1, 1]) {
      m.box(s * 0.092, 0, 0.032, 0.14, 0.12, 0.25, S.hair, { bevel: 0.04 });
      m.box(s * 0.09, 0.115, 0, 0.135, 0.7, 0.17, S.darkBlue);
      // arm: sleeve angled out from the shoulder, then the gloved hand
      m.xf(
        s * 0.2,
        1.34,
        0,
        () => {
          m.box(0, -0.46, 0, 0.09, 0.48, 0.12, S.cab);
          if (full) m.box(0, -0.58, 0, 0.085, 0.11, 0.09, S.beacon);
        },
        0,
        0,
        s * 0.03,
      );
    }
    m.box(0, 0.86, 0, 0.36, 0.52, 0.22, W, P);
    m.box(0, 0.98, 0, 0.372, 0.05, 0.232, S.reflect, { hard: true });
    if (!full) {
      m.box(0, 1.36, 0, 0.22, 0.2, 0.2, S.skin);
      m.box(0, 1.55, 0.015, 0.29, 0.04, 0.29, S.yellow);
      m.box(0, 1.59, 0, 0.24, 0.17, 0.24, S.yellow);
      return;
    }
    m.box(0, 0.8, 0, 0.31, 0.07, 0.2, S.black);
    for (const s of [-1, 1])
      m.box(s * 0.09, 1.03, 0.114, 0.045, 0.34, 0.012, S.reflect, {
        hard: true,
      });
    m.ball(0, 1.49, 0, 0.115, 0.125, 0.11, S.skin, { mat: 'matte' });
    for (const s of [-1, 1])
      m.box(s * 0.042, 1.49, 0.104, 0.026, 0.03, 0.012, S.black, {
        hard: true,
      });
    m.cyl(0, 1.55, 0.022, 0.15, 0.145, 0.028, 14, S.yellow, { mat: 'plastic' });
    m.ball(0, 1.58, 0, 0.128, 0.18, 0.122, S.yellow, {
      half: true,
      mat: 'plastic',
    });
  },
  cement_bag(m) {
    sack(m, 0, 0, 0, 0.6, 0.14, 0.4, 0xd9cfb8);
    m.box(0, 0.13, 0, 0.2, 0.016, 0.26, S.red, { hard: true });
    m.box(0, 0.146, 0, 0.14, 0.006, 0.08, S.white, { hard: true });
    for (const s of [-1, 1])
      m.box(s * 0.272, 0.04, 0, 0.03, 0.06, 0.33, 0xb8ad94);
  },
  oil_drum(m) {
    m.cyl(0, 0, 0, 0.285, 0.285, 0.86, 14, W, P);
    for (const y of [0.01, 0.27, 0.56, 0.82])
      m.cyl(0, y, 0, 0.3, 0.3, 0.035, 14, W, { paint: true, caps: false });
    m.cyl(0, 0.86, 0, 0.25, 0.25, 0.016, 14, S.steelDark, { mat: 'metal' });
    m.cyl(0.13, 0.875, 0, 0.045, 0.045, 0.014, 8, S.chrome);
    m.cyl(-0.1, 0.875, 0.08, 0.026, 0.026, 0.012, 8, S.chrome);
  },
  hazard_sign(m) {
    for (const s of [-1, 1]) {
      m.box(s * 0.24, 0, 0, 0.1, 0.06, 0.4, S.rubber);
      m.box(s * 0.24, 0.06, 0, 0.035, 0.42, 0.035, S.galv);
    }
    // a warning triangle: red rim, white field, a mark
    const tri = (
      w: number,
      y0: number,
      h: number,
      z: number,
      t: number,
      c: number,
    ) => m.hip(0, y0, z, w, t, h, 0.02, c, false, { hard: true });
    tri(0.62, 0.44, 0.66, 0, 0.03, S.red);
    tri(0.44, 0.52, 0.47, 0.022, 0.012, S.white);
    m.box(0, 0.68, 0.034, 0.045, 0.16, 0.01, S.black, { hard: true });
    m.box(0, 0.6, 0.034, 0.045, 0.045, 0.01, S.black, { hard: true });
  },
  sandbag(m) {
    sack(m, 0, 0, 0, 0.56, 0.16, 0.36, 0xcdb58a);
    m.box(0.29, 0.045, 0, 0.06, 0.07, 0.12, 0xb89f74);
    m.box(0.265, 0.035, 0, 0.022, 0.092, 0.15, S.timberDark);
  },
  temp_light(m) {
    m.box(0, 0, 0, 0.6, 0.22, 0.6, S.dark, { bevel: 0.08 });
    m.box(0, 0.22, 0, 0.4, 0.06, 0.4, S.hivis);
    m.cyl(0, 0.28, 0, 0.042, 0.042, 2.6, 8, S.galv, { mat: 'metal' });
    m.box(0, 2.0, 0.08, 0.3, 0.76, 0.2, S.black, { bevel: 0.06 });
    [
      [2.62, S.red],
      [2.4, 0x9a7a20],
      [2.18, 0x2f6a34],
    ].forEach(([y, c], i) => {
      m.cyl(0, y, 0.19, 0.078, 0.078, 0.024, 10, c, { axis: 'z', glow: !i });
      m.box(0, y + 0.075, 0.215, 0.2, 0.022, 0.09, S.black);
    });
    m.xf(
      0,
      3.05,
      0,
      () => {
        m.box(0, 0, 0, 0.55, 0.035, 0.5, S.darkBlue);
        for (const x of [-0.13, 0, 0.13])
          m.box(x, 0.035, 0, 0.012, 0.006, 0.46, S.galv, { hard: true });
      },
      0,
      -0.35,
      0,
    );
  },
  heap_xs(m, v, w, d, h) {
    heap(m, v, w, d, h);
  },
  sledgehammer(m) {
    m.box(0.33, 0, 0, 0.17, 0.11, 0.11, S.steelDark, {
      mat: 'metal',
      bevel: 0.025,
    });
    for (const s of [-1, 1])
      m.box(0.33 + s * 0.092, 0.012, 0, 0.022, 0.086, 0.086, S.galv);
    m.cyl(-0.05, 0.055, 0, 0.022, 0.024, 0.64, 8, S.timber, { axis: 'x' });
    m.cyl(-0.38, 0.055, 0, 0.033, 0.03, 0.14, 8, S.hivis, { axis: 'x' });
  },
  // ---------------------------------------------------------------- tier 2
  plate_compactor(m) {
    pod(m, -0.38, 0.46, 0, 0.09, 0.52, S.steelDark, { soft: 0.05 });
    pod(m, -0.22, 0.3, 0.09, 0.4, 0.4, S.yellow, { soft: 0.08 });
    pod(m, -0.14, 0.2, 0.4, 0.56, 0.32, S.red, { soft: 0.07 });
    m.cyl(0.03, 0.56, 0.07, 0.05, 0.05, 0.035, 10, S.black);
    exhaust(m, 0.16, 0.54, -0.1, 0.18, 0.022);
    for (const s of m.lod === 0 ? [-1, 1] : [1])
      bar(m, -0.14, 0.35, -0.47, 0.97, s * 0.17, 0.035, 0.035, S.dark);
    m.cyl(-0.475, 0.975, 0, 0.026, 0.026, 0.46, 8, S.black, { axis: 'z' });
  },
  kerb_stack(m) {
    let y = pallet(m, 0.98, 0.62);
    for (let layer = 0; layer < 3; layer++, y += 0.12)
      for (const z of [-0.225, -0.075, 0.075, 0.225])
        m.box(
          layer % 2 ? 0.012 : -0.012,
          y,
          z,
          0.94,
          0.114,
          0.138,
          layer % 2 ? S.concreteLight : S.concrete,
          { taper: 0.93, surf: 'sand' },
        );
    straps(m, [-0.28, 0.28], 0.14, 0.355, 0.6, S.darkBlue);
  },
  shovel(m) {
    hull(
      m,
      [
        [0.25, 0.006, 0.05, 0.14],
        [0.34, 0, 0.026, 0.23],
        [0.46, 0, 0.022, 0.2],
        [0.5, 0, 0.012, 0.1],
      ],
      S.steel,
      { mat: 'metal' },
    );
    for (const s of m.lod === 0 ? [-1, 1] : [])
      m.box(0.37, 0.022, s * 0.108, 0.17, 0.03, 0.012, S.steelDark);
    m.cyl(0.23, 0.038, 0, 0.026, 0.02, 0.1, 8, S.steelDark, { axis: 'x' });
    m.cyl(-0.11, 0.038, 0, 0.019, 0.019, 0.6, 8, S.timber, { axis: 'x' });
    // D grip
    m.box(-0.485, 0.02, 0, 0.035, 0.036, 0.13, S.hivis);
    for (const s of m.lod === 0 ? [-1, 1] : [])
      beam(
        m,
        -0.4,
        0.038,
        -0.478,
        0.038,
        s * 0.05,
        0.022,
        0.022,
        0.026,
        S.hivis,
        {
          pins: false,
        },
      );
  },
  rebar_bundle(m) {
    const bars: [number, number, number][] = [];
    for (const z of [-0.11, -0.055, 0, 0.055, 0.11]) bars.push([0.028, z, 0]);
    for (const z of [-0.0825, -0.0275, 0.0275, 0.0825])
      bars.push([0.078, z, 1]);
    for (const z of [-0.05, 0.005, 0.06]) bars.push([0.128, z, 0]);
    for (const [y, z, k] of bars.filter((_, i) => m.lod === 0 || i % 2 === 0))
      m.cyl(
        k ? 0.015 : -0.01,
        y,
        z,
        0.026,
        0.026,
        0.99,
        m.lod === 0 ? 6 : 4,
        k ? 0x8a4a2e : S.rust,
        {
          axis: 'x',
        },
      );
    for (const x of [-0.3, 0.3]) {
      m.box(x, 0.004, 0, 0.026, 0.018, 0.29, S.black, { hard: true });
      m.box(x, 0.15, 0, 0.026, 0.01, 0.17, S.black, { hard: true });
    }
    for (const s of [-1, 1])
      m.box(s * 0.507, 0.06, 0, 0.02, 0.05, 0.1, S.hivis);
  },
  barricade(m) {
    for (const x of [-0.45, 0.45]) {
      barZ(m, -0.25, 0, 0, 0.92, x, 0.05, 0.05, S.galv);
      barZ(m, 0.25, 0, 0, 0.92, x, 0.05, 0.03, S.galv);
      for (const s of [-1, 1])
        m.box(x, 0, s * 0.24, 0.1, 0.035, 0.09, S.rubber);
    }
    for (const [y, hh] of [
      [0.68, 0.22],
      [0.33, 0.15],
    ]) {
      m.box(0, y, 0.04, 1.04, hh, 0.035, S.white);
      for (const x of [-0.36, -0.06, 0.24])
        m.xf(
          x,
          y + hh / 2,
          0.063,
          () => m.box(0, -hh * 0.42, 0, 0.12, hh * 0.84, 0.008, W, P),
          0,
          0,
          -0.5,
        );
    }
    m.box(-0.4, 0.9, 0.04, 0.09, 0.035, 0.08, S.black);
    m.cyl(-0.4, 0.955, 0.04, 0.045, 0.045, 0.05, 10, S.beacon, {
      axis: 'z',
      glow: true,
    });
  },
  // ---------------------------------------------------------------- tier 3
  brick_pallet(m) {
    const y = pallet(m, 1.18, 1.0);
    m.box(0, y, 0, 1.08, 0.66, 0.92, W, {
      paint: true,
      surf: 'brick',
      bevel: 0.014,
    });
    // the top course laid brick by brick, one course part used
    if (m.lod > 0) m.box(0, y + 0.664, 0, 1.06, 0.13, 0.9, W, P);
    for (let i = 0; i < (m.lod === 0 ? 4 : 0); i++)
      for (let j = 0; j < 6; j++) {
        if (i === 3 && j > 3) continue;
        m.box(
          -0.405 + i * 0.27,
          y + 0.664,
          -0.385 + j * 0.154,
          0.25,
          0.14,
          0.134,
          W,
          { paint: true, bevel: 0.012 },
        );
      }
    for (const x of [-0.27, 0.27]) {
      straps(m, [x], y, 0.806, 0.925, S.darkBlue);
    }
  },
  generator(m) {
    // an open frame round the engine block
    for (const s of [-1, 1]) {
      if (m.lod > 0) {
        m.box(0, 0.05, s * 0.3, 1.14, 0.725, 0.04, S.dark);
        continue;
      }
      m.box(0, 0.02, s * 0.3, 1.16, 0.07, 0.07, S.steelDark);
      for (const x of [-0.545, 0.545]) {
        m.box(x, 0, s * 0.3, 0.1, 0.02, 0.12, S.rubber);
        m.box(x, 0.09, s * 0.315, 0.045, 0.64, 0.045, S.dark);
      }
      m.box(0, 0.73, s * 0.315, 1.135, 0.045, 0.045, S.dark);
    }
    pod(m, -0.46, 0.46, 0.45, 0.7, 0.54, W, { paint: true, soft: 0.1 });
    pod(m, -0.44, 0.05, 0.1, 0.46, 0.5, S.steelDark, { soft: 0.08 });
    m.box(0.28, 0.14, 0, 0.34, 0.32, 0.5, W, P);
    m.box(0.29, 0.2, 0.255, 0.28, 0.2, 0.012, S.black);
    for (let i = 0; i < 3; i++)
      m.cyl(
        0.2 + i * 0.09,
        0.32,
        0.268,
        0.025,
        0.025,
        0.014,
        8,
        i ? S.white : S.red,
        {
          axis: 'z',
        },
      );
    m.cyl(-0.28, 0.7, 0.1, 0.06, 0.06, 0.035, 10, S.black);
    exhaust(m, -0.34, 0.2, -0.3, 0.3, 0.035);
  },
  cement_mixer(m, _v, w, d, h) {
    m.fitted(w, d, h, (m) => {
      wheel(m, -0.4, 0.33, 0.18, 0.09, { hub: S.hivis });
      wheel(m, -0.4, -0.33, 0.18, 0.09, { hub: S.hivis });
      m.box(-0.1, 0.18, 0, 0.7, 0.08, 0.6, S.steelDark);
      m.box(0.35, 0, 0, 0.07, 0.26, 0.5, S.steelDark);
      pod(m, -0.52, -0.18, 0.26, 0.58, 0.34, S.hivis, { soft: 0.09 });
      for (const s of [-1, 1])
        bar(m, 0.0, 0.24, 0.05, 0.75, s * 0.38, 0.07, 0.05, S.steelDark);
      m.xf(
        0.05,
        0.75,
        0,
        () => {
          m.lathe(
            0,
            0,
            0,
            [
              [0.2, -0.34],
              [0.34, -0.2],
              [0.37, 0],
              [0.25, 0.24],
              [0.21, 0.36],
              [0.23, 0.39],
            ],
            W,
            { paint: true, mat: 'plastic', caps: false },
          );
          m.cyl(0, -0.345, 0, 0.19, 0.19, 0.02, 12, S.steelDark);
          m.cyl(0, -0.06, 0, 0.385, 0.385, 0.05, 14, S.steelDark, {
            caps: false,
          });
          m.cyl(0, 0.3, 0, 0.2, 0.2, 0.02, 12, S.concreteDark);
        },
        0,
        0,
        -0.5,
      );
      m.cyl(0.02, 0.75, 0.4, 0.13, 0.13, 0.04, 12, S.black, { axis: 'z' });
    });
  },
  water_barrier(m) {
    m.box(0, 0, 0, 1.2, 0.26, 0.48, W, { paint: true, bevel: 0.07 });
    // one moulded wall with three crenels
    hull(
      m,
      [
        [-0.585, 0.23, 0.73, 0.28],
        [-0.27, 0.23, 0.75, 0.3],
        [-0.18, 0.23, 0.55, 0.3],
        [-0.1, 0.23, 0.55, 0.3],
        [-0.01, 0.23, 0.74, 0.3],
        [0.17, 0.23, 0.74, 0.3],
        [0.26, 0.23, 0.55, 0.3],
        [0.34, 0.23, 0.55, 0.3],
        [0.43, 0.23, 0.75, 0.3],
        [0.585, 0.23, 0.73, 0.28],
      ],
      W,
      { paint: true, round: 0.3 },
    );
    m.box(0, 0.09, 0.243, 1.0, 0.09, 0.012, S.reflect, { hard: true });
    for (const x of [-0.41, 0.41])
      m.cyl(x, 0.75, 0, 0.055, 0.055, 0.06, 10, S.black);
  },
  ibc_tank(m) {
    pallet(m, 1.2, 1.0);
    m.box(0, 0.14, 0, 1.1, 0.93, 0.9, S.plastic, { bevel: 0.14 });
    m.box(0, 0.15, 0, 1.07, 0.5, 0.87, S.water, { bevel: 0.14 });
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        m.box(sx * 0.578, 0.14, sz * 0.478, 0.032, 0.98, 0.032, S.galv);
    for (const sz of [-1, 1])
      for (const x of m.lod === 0 ? [-0.2, 0.2] : [])
        m.box(x, 0.14, sz * 0.478, 0.028, 0.98, 0.028, S.galv);
    for (const y of m.lod === 0 ? [0.45, 0.78, 1.09] : [1.09]) {
      for (const sz of [-1, 1])
        m.box(0, y, sz * 0.478, 1.18, 0.03, 0.03, S.galv);
      for (const sx of [-1, 1])
        m.box(sx * 0.578, y, 0, 0.03, 0.03, 0.98, S.galv);
    }
    m.cyl(0, 1.06, 0, 0.13, 0.13, 0.1, 12, S.red);
    m.cyl(0.58, 0.22, 0, 0.05, 0.05, 0.08, 8, S.red, { axis: 'x' });
  },
  portaloo(m) {
    for (const s of [-1, 1]) m.box(0, 0, s * 0.45, 1.2, 0.12, 0.2, S.dark);
    m.box(0, 0.1, 0, 1.12, 1.95, 1.12, W, { paint: true, bevel: 0.08 });
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        m.box(sx * 0.545, 0.1, sz * 0.545, 0.1, 1.96, 0.1, W, P);
    m.vault(0, 2.05, 0, 1.2, 1.2, 0.22, S.white, { mat: 'plastic' });
    m.box(0, 0.18, 0.572, 0.76, 1.76, 0.025, W, P);
    m.box(0, 0.18, 0.588, 0.66, 1.66, 0.012, W, P);
    m.box(0.26, 1.0, 0.604, 0.05, 0.14, 0.025, S.chrome);
    m.box(0, 1.6, 0.602, 0.2, 0.12, 0.012, S.white);
    for (const s of [-1, 1])
      for (let i = 0; i < 3; i++)
        m.box(s * 0.566, 1.66 + i * 0.09, 0, 0.012, 0.04, 0.6, S.dark, {
          hard: true,
        });
    m.cyl(-0.38, 2.1, -0.38, 0.055, 0.055, 0.2, 8, S.dark);
  },
  // ---------------------------------------------------------------- tier 4
  block_pallet(m) {
    const y = pallet(m, 1.3, 1.1);
    const n = m.lod === 0 ? 3 : 1;
    for (let k = 0; k < 4; k++)
      for (let i = 0; i < n; i++)
        for (const s of [-1, 1])
          m.box(
            (i - (n - 1) / 2) * 0.4 + (k % 2 ? 0.012 : -0.012),
            y + k * 0.21,
            s * 0.25,
            1.2 / n - 0.015,
            0.2,
            0.485,
            (i + k) % 3 ? S.concrete : S.concreteLight,
            { surf: 'sand', bevel: 0.012 },
          );
    if (m.lod === 0)
      for (const x of [-0.4, 0, 0.4])
        for (const z of [-0.25, 0.25])
          m.box(x, y + 0.83, z, 0.22, 0.014, 0.16, 0x55534e, { hard: true });
    straps(m, [-0.2, 0.2], y, 0.845, 1.0, S.hivis);
  },
  gas_cage(m) {
    m.box(0, 0, 0, 1.3, 0.07, 0.8, S.steelDark);
    const cols = [S.red, S.blue, S.grey, S.orange];
    [-0.45, -0.15, 0.15, 0.45].forEach((x, i) => {
      m.cyl(x, 0.07, 0, 0.125, 0.125, 1.28, 10, cols[i], {
        caps: false,
        mat: 'plastic',
      });
      m.ball(x, 1.35, 0, 0.125, 0.11, 0.125, cols[i], { half: true });
      if (m.lod > 0) return;
      m.cyl(x, 1.44, 0, 0.035, 0.035, 0.08, 8, S.chrome);
      m.box(x, 1.51, 0, 0.11, 0.025, 0.04, S.black);
    });
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        m.box(sx * 0.635, 0.07, sz * 0.385, 0.035, 1.53, 0.035, S.hivis);
    for (const y of m.lod === 0 ? [0.75, 1.57] : [1.57]) {
      for (const sz of [-1, 1])
        m.box(0, y, sz * 0.385, 1.3, 0.03, 0.03, S.hivis);
      for (const sx of [-1, 1])
        m.box(sx * 0.635, y, 0, 0.03, 0.03, 0.8, S.hivis);
    }
    // mesh sides as thin bars, so the bottles stay bright
    for (const sz of m.lod === 0 ? [-1, 1] : [])
      for (const x of [-0.3, 0, 0.3])
        m.box(x, 0.07, sz * 0.392, 0.016, 1.5, 0.012, S.hivis, { hard: true });
  },
  tarp_pallet(m) {
    const y = pallet(m, 1.3, 1.06);
    // one sheet pulled over an uneven load, hanging loose at the foot
    hull(
      m,
      [
        [-0.64, y, 0.66, 1.04],
        [-0.52, y, 1.0, 1.0],
        [-0.14, y, 1.08, 0.98],
        [0.06, y, 0.84, 0.96],
        [0.3, y, 0.96, 0.98],
        [0.52, y, 0.88, 1.0],
        [0.64, y, 0.56, 1.04],
      ],
      W,
      { paint: true, round: 0.3 },
    );
    m.box(0, 0.19, 0, 1.34, 0.12, 1.1, W, { paint: true, surf: 'fabric' });
    // ratchet straps lie over the sheet
    for (const [x, top] of [
      [-0.36, 1.03],
      [0.4, 0.92],
    ]) {
      m.box(x, top, 0, 0.05, 0.05, 0.72, S.yellow);
      for (const s of [-1, 1])
        m.box(x, y, s * 0.525, 0.05, top - y - 0.1, 0.014, S.yellow);
    }
  },
  wheelbarrow(m) {
    wheel(m, 0.55, 0, 0.18, 0.11, { hub: S.hivis });
    for (const s of [-1, 1]) {
      bar(m, 0.55, 0.18, -0.68, 0.5, s * 0.22, 0.038, 0.038, S.steelDark);
      m.box(-0.25, 0, s * 0.2, 0.045, 0.34, 0.045, S.steelDark);
      m.cyl(-0.66, 0.495, s * 0.22, 0.032, 0.032, 0.15, 8, S.black, {
        axis: 'x',
      });
    }
    // the tray: deeper at the front, with its rim and a load of mortar
    hull(
      m,
      [
        [-0.36, 0.46, 0.64, 0.5],
        [-0.18, 0.31, 0.64, 0.56],
        [0.3, 0.33, 0.64, 0.52],
        [0.5, 0.48, 0.66, 0.42],
      ],
      W,
      { paint: true, round: 0.35 },
    );
    m.ball(0.06, 0.63, 0, 0.34, 0.07, 0.22, S.concreteDark, {
      half: true,
      jitter: 0.12,
      seed: 4,
      mat: 'matte',
      surf: 'sand',
    });
  },
  // ---------------------------------------------------------------- tier 5
  manhole_rings(m) {
    for (const y of [0, 0.62]) {
      m.cyl(0, y, 0, 0.73, 0.73, 0.6, 16, S.concrete, { surf: 'sand' });
      m.cyl(0, y + 0.48, 0, 0.75, 0.75, 0.12, 16, S.concreteLight, {
        caps: false,
      });
    }
    m.cyl(0, 1.22, 0, 0.55, 0.55, 0.012, 16, 0x2c2b28);
    m.cyl(0, 1.232, 0, 0.66, 0.66, 0.012, 16, S.concreteDark, { caps: false });
    // a square cover slab set across the top
    m.box(0.22, 1.25, 0.12, 0.9, 0.06, 0.9, S.concreteLight, { surf: 'sand' });
    for (const x of [0, 0.44])
      m.box(x, 1.31, 0.12, 0.12, 0.012, 0.05, S.steelDark);
  },
  scaffold_tower(m) {
    const a = 0.72;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        m.box(sx * 0.7, 0, sz * 0.7, 0.14, 0.15, 0.09, S.black);
        m.cyl(sx * a, 0.15, sz * a, 0.037, 0.037, 4.05, 8, S.galv, {
          mat: 'metal',
        });
      }
    for (const y of [0.4, 1.4, 2.4, 3.4, 4.1]) {
      for (const sz of [-1, 1]) m.box(0, y, sz * a, 1.44, 0.045, 0.045, S.galv);
      for (const sx of [-1, 1]) m.box(sx * a, y, 0, 0.045, 0.045, 1.44, S.galv);
    }
    for (let i = 0; i < 3; i++)
      for (const sz of [-1, 1])
        bar(
          m,
          -a * (i % 2 ? -1 : 1),
          0.45 + i,
          a * (i % 2 ? -1 : 1),
          1.38 + i,
          sz * (a + 0.05),
          0.04,
          0.034,
          S.yellow,
        );
    for (const y of [2.44, 3.44])
      m.box(0, y, 0, 1.38, 0.055, 1.38, S.ply, { surf: 'wood' });
    for (const sz of [-1, 1])
      m.box(0, 3.49, sz * 0.66, 1.38, 0.16, 0.035, S.hivis);
    ladder(m, 0.2, 0.815, 0.2, 3.4, S.hivis, 0.4);
  },
  cable_drum(m) {
    const n = m.lod === 0 ? 18 : 10;
    for (const s of [-1, 1]) {
      m.cyl(0, 0.8, s * 0.45, 0.8, 0.8, 0.1, n, S.timber, {
        axis: 'z',
        surf: 'wood',
      });
      if (m.lod > 0) continue;
      m.cyl(0, 0.8, s * 0.506, 0.6, 0.6, 0.012, 18, S.timberDark, {
        axis: 'z',
      });
      m.cyl(0, 0.8, s * 0.518, 0.56, 0.56, 0.012, 18, S.timber, {
        axis: 'z',
        surf: 'wood',
      });
      m.cyl(0, 0.8, s * 0.54, 0.13, 0.13, 0.04, 10, S.steel, { axis: 'z' });
    }
    m.cyl(0, 0.8, 0, 0.56, 0.56, 0.8, n, S.black, { axis: 'z' });
    // turns of cable
    for (const z of m.lod === 0 ? [-0.3, -0.15, 0, 0.15, 0.3] : [0])
      m.cyl(0, 0.8, z, 0.6, 0.6, m.lod === 0 ? 0.11 : 0.7, n, S.hivis, {
        axis: 'z',
        caps: false,
        mat: 'plastic',
      });
    for (const s of [-1, 1])
      m.hip(s * 0.62, 0, 0, 0.24, 0.9, 0.14, 0.4, S.timberDark);
  },
  mini_dumper(m) {
    for (const s of [-1, 1]) track(m, -0.05, s * 0.3, 1.3, 0.28, 0.2);
    m.box(-0.05, 0.28, 0, 1.18, 0.16, 0.56, S.steelDark);
    hull(
      m,
      [
        [0.04, 0.46, 0.9, 0.6],
        [0.2, 0.44, 0.9, 0.66],
        [0.7, 0.56, 0.95, 0.72],
      ],
      W,
      P,
    );
    m.ball(0.38, 0.88, 0, 0.27, 0.12, 0.27, S.dirt, {
      half: true,
      jitter: 0.18,
      seed: 3,
      surf: 'dirt',
      mat: 'matte',
    });
    pod(m, -0.68, -0.18, 0.44, 0.84, 0.46, W, { paint: true, soft: 0.12 });
    grille(m, -0.69, 0.52, 0, 0.22, 0.3);
    for (const s of [-1, 1])
      bar(m, -0.55, 0.8, -0.79, 1.27, s * 0.2, 0.038, 0.038, S.black);
    m.box(-0.6, 0.9, 0, 0.1, 0.1, 0.3, S.dark);
    m.cyl(-0.78, 1.28, 0, 0.022, 0.022, 0.47, 8, S.black, { axis: 'z' });
  },
  // ---------------------------------------------------------------- tier 6
  excavator_bucket(m) {
    bucket(m, -0.7, 0, 0, 1.55, 1.0, 1.14, S.machine, { teeth: 5 });
    for (const s of [-1, 1]) {
      hull(
        m,
        [
          [-0.66, 0.78, 1.04, 0.07, s * 0.22],
          [-0.45, 0.82, 1.1, 0.07, s * 0.22],
          [-0.22, 0.6, 0.86, 0.07, s * 0.22],
        ],
        S.steelDark,
      );
      m.cyl(-0.45, 0.98, s * 0.22, 0.06, 0.06, 0.18, 8, S.galv, { axis: 'z' });
    }
  },
  walk_roller(m) {
    for (const x of [-0.45, 0.45]) {
      m.cyl(x, 0.28, 0, 0.28, 0.28, 0.8, 16, S.steel, {
        axis: 'z',
        mat: 'metal',
      });
      for (const s of [-1, 1])
        m.cyl(x, 0.28, s * 0.41, 0.09, 0.09, 0.02, 8, S.dark, { axis: 'z' });
    }
    pod(m, -0.66, 0.66, 0.42, 0.66, 0.62, W, { paint: true, soft: 0.1 });
    pod(m, -0.2, 0.34, 0.64, 0.92, 0.42, S.dark, { soft: 0.1 });
    exhaust(m, 0.22, 0.9, -0.12, 0.22, 0.03);
    for (const s of [-1, 1])
      bar(m, -0.6, 0.62, -0.91, 1.1, s * 0.2, 0.038, 0.038, S.black);
    m.cyl(-0.91, 1.11, 0, 0.028, 0.028, 0.48, 8, S.black, { axis: 'z' });
  },
  light_tower(m) {
    pod(m, -0.8, 0.8, 0.34, 1.25, 1.0, W, { paint: true, soft: 0.18 });
    for (const s of [-1, 1]) wheel(m, 0, s * 0.55, 0.3, 0.16);
    m.box(0.92, 0.3, 0, 0.34, 0.08, 0.1, S.dark);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        m.box(sx * 0.72, 0.04, sz * 0.42, 0.08, 0.36, 0.08, S.galv);
        m.box(sx * 0.72, 0, sz * 0.42, 0.18, 0.05, 0.18, S.dark);
      }
    m.cyl(-0.3, 1.24, 0, 0.085, 0.085, 2.3, 10, S.galv, { mat: 'metal' });
    m.cyl(-0.3, 3.5, 0, 0.06, 0.06, 2.25, 10, S.galv, { mat: 'metal' });
    m.box(-0.3, 5.7, 0, 0.12, 0.1, 1.24, S.dark);
    for (const z of [-0.45, -0.15, 0.15, 0.45]) {
      m.box(-0.22, 5.8, z, 0.17, 0.36, 0.27, S.dark, { bevel: 0.05 });
      m.box(-0.128, 5.84, z, 0.014, 0.28, 0.21, S.lamp, { glow: true });
    }
    grille(m, 0.805, 0.55, 0, 0.45, 0.6);
    m.box(-0.35, 0.6, 0.52, 0.5, 0.4, 0.012, S.steelDark);
  },
  lumber_bundle(m) {
    for (const x of [-0.6, 0.6]) m.box(x, 0, 0, 0.1, 0.1, 1.0, S.timberDark);
    for (let i = 0; i < 3; i++)
      for (const [j, z] of [-0.4, -0.2, 0, 0.2, 0.4].entries())
        m.box(
          (rnd(i, j) - 0.5) * 0.08,
          0.1 + i * 0.232,
          z,
          1.82,
          0.224,
          0.184,
          (i + j) % 2 ? S.timber : 0xd9b07a,
          { surf: 'wood', bevel: 0.016 },
        );
    for (const x of [-0.5, 0.5]) straps(m, [x], 0.1, 0.7, 0.99, S.darkBlue);
  },
  formwork_stack(m) {
    for (const x of [-0.6, 0.6]) m.box(x, 0, 0, 0.1, 0.1, 1.1, S.timberDark);
    for (let i = 0; i < 6; i++) {
      const y = 0.1 + i * 0.15;
      const off = (rnd(i, 3) - 0.5) * 0.05;
      m.box(off, y, 0, 1.84, 0.12, 1.04, i % 2 ? S.red : S.yellow);
      m.box(off, y + 0.12, 0, 1.76, 0.014, 0.96, S.ply, { surf: 'wood' });
      for (const x of m.lod === 0 ? [-0.6, 0, 0.6] : [])
        m.box(off + x, y + 0.03, 0.525, 0.12, 0.06, 0.012, S.dark, {
          hard: true,
        });
    }
    for (const x of [-0.45, 0.45])
      m.box(x, 0.994, 0, 0.1, 0.02, 0.98, S.steelDark);
  },
  // ---------------------------------------------------------------- tier 7
  heap_s(m, v, w, d, h) {
    heap(m, v, w, d, h);
  },
  compressor(m) {
    pod(m, -0.62, 0.82, 0.34, 1.14, 1.16, W, { paint: true, soft: 0.28 });
    for (const s of [-1, 1]) {
      wheel(m, 0.1, s * 0.55, 0.3, 0.14);
      for (let i = 0; i < 5; i++)
        m.box(-0.35 + i * 0.13, 0.66, s * 0.605, 0.05, 0.3, 0.012, S.dark, {
          hard: true,
        });
    }
    m.box(-0.8, 0.3, 0, 0.6, 0.08, 0.1, S.dark);
    m.box(-0.98, 0, 0, 0.08, 0.34, 0.08, S.dark);
    m.cyl(-1.06, 0.36, 0, 0.07, 0.07, 0.04, 8, S.steelDark);
    grille(m, 0.83, 0.5, 0, 0.42, 0.72);
    m.cyl(0.35, 0.58, 0.59, 0.16, 0.16, 0.08, 14, S.black, { axis: 'z' });
    exhaust(m, 0.45, 1.08, -0.3, 0.2, 0.06);
    m.box(0, 1.13, 0, 0.3, 0.05, 0.16, S.steelDark);
  },
  jersey_barrier(m) {
    const prof: [number, number, number][] = [
      [0, 0.09, 0.6],
      [0.09, 0.3, 0.44],
      [0.3, 0.82, 0.22],
    ];
    for (const [y0, y1, w] of prof)
      m.box(0, y0, 0, 2.2, y1 - y0, w, S.concrete, {
        surf: 'sand',
        taper: y0 === 0.09 ? 1 : 1,
      });
    for (const s of [-1, 1])
      for (const x of [-0.8, -0.27, 0.27, 0.8])
        m.xf(
          x,
          0.56,
          s * 0.117,
          () => m.box(0, -0.17, 0, 0.16, 0.34, 0.012, S.hivis, { hard: true }),
          0,
          0,
          -0.55,
        );
    for (const x of [-0.7, 0.7]) {
      m.box(x, 0.82, 0, 0.1, 0.03, 0.08, S.steelDark);
    }
  },
  rebar_cage(m) {
    const full = m.lod === 0;
    for (const x of full
      ? [-1.05, -0.7, -0.35, 0, 0.35, 0.7, 1.05]
      : [-1.05, 0, 1.05]) {
      m.box(x, 0.02, 0, 0.024, 0.024, 0.76, S.rust, { hard: true });
      m.box(x, 0.75, 0, 0.024, 0.024, 0.76, S.rust, { hard: true });
      for (const s of [-1, 1])
        m.box(x, 0.02, s * 0.37, 0.024, 0.75, 0.024, S.rust, { hard: true });
    }
    for (const [y, z] of [
      [0, -0.37],
      [0, 0.37],
      [0, -0.12],
      [0, 0.12],
      [0.76, -0.37],
      [0.76, 0.37],
      [0.76, 0],
      [0.39, -0.37],
      [0.39, 0.37],
    ].slice(0, full ? 9 : 6))
      m.cyl(0, y + 0.02, z, 0.022, 0.022, 2.2, 6, 0x8a4a2e, { axis: 'x' });
    for (const s of [-1, 1])
      m.box(s * 1.1, 0.77, 0.37, 0.03, 0.04, 0.05, S.hivis);
  },
  // ---------------------------------------------------------------- tier 8
  concrete_pipes(m) {
    const full = m.lod === 0;
    const n = full ? 18 : 8;
    for (const s of [-1, 1]) {
      m.cyl(0, 0.62, s * 0.55, 0.54, 0.54, 2.4, n, S.concrete, {
        axis: 'x',
        surf: 'sand',
        caps: !full,
      });
      for (const e of [-1, 1]) {
        if (!full) {
          m.cyl(e * 1.204, 0.62, s * 0.55, 0.4, 0.4, 0.012, n, 0x2c2b28, {
            axis: 'x',
          });
          continue;
        }
        m.cyl(e * 1.12, 0.62, s * 0.55, 0.57, 0.57, 0.2, n, S.concreteLight, {
          axis: 'x',
          caps: false,
        });
        // the bore: a ring face with a dark hole
        m.cyl(e * 1.19, 0.62, s * 0.55, 0.53, 0.53, 0.012, n, S.concreteDark, {
          axis: 'x',
        });
        m.cyl(e * 1.204, 0.62, s * 0.55, 0.4, 0.4, 0.012, n, 0x2c2b28, {
          axis: 'x',
        });
      }
    }
    for (const x of [-0.8, 0.8]) {
      m.box(x, 0, 0, 0.16, 0.1, 2.1, S.timberDark);
      for (const s of full ? [-1, 1] : [])
        m.box(x, 0.1, s * 1.02, 0.16, 0.14, 0.1, S.timber);
    }
  },
  scissor_lift(m) {
    pod(m, -1.15, 1.15, 0.15, 0.5, 1.0, W, { paint: true, soft: 0.12 });
    for (const x of [-0.82, 0.82])
      for (const s of [-1, 1]) wheel(m, x, s * 0.45, 0.22, 0.16);
    for (let k = 0; k < 3; k++)
      for (const s of [-1, 1]) {
        const y = 0.5 + k * 0.2;
        bar(m, -0.9, y, 0.9, y + 0.2, s * 0.42, 0.065, 0.05, S.steelDark);
        bar(m, 0.9, y, -0.9, y + 0.2, s * 0.35, 0.065, 0.05, S.galv);
      }
    m.box(0, 1.1, 0, 2.4, 0.12, 1.1, W, P);
    hazardZ(m, 0, 1.11, 0.57, 0.09, 2.3, 12);
    for (const s of [-1, 1]) {
      railX(m, -1.15, 1.15, s * 0.52, 1.22, 1.08, S.hivis);
      railZ(m, s * 1.15, -0.5, 0.5, 1.222, 1.08, S.hivis);
    }
    m.box(0.9, 1.22, 0.3, 0.22, 0.55, 0.16, S.dark);
    beacon(m, -1.15, 2.3, -0.52, 0.06);
  },
  mini_excavator(m) {
    for (const s of [-1, 1]) track(m, -0.15, s * 0.42, 1.6, 0.36, 0.3);
    m.box(-1.06, 0.05, 0, 0.12, 0.34, 1.2, W, P);
    for (const s of [-1, 1])
      bar(m, -1.0, 0.24, -0.62, 0.3, s * 0.22, 0.07, 0.07, S.steelDark);
    m.cyl(-0.18, 0.36, 0, 0.36, 0.36, 0.14, 14, S.dark);
    pod(m, -0.72, 0.34, 0.5, 1.02, 1.0, W, { paint: true, soft: 0.2 });
    pod(m, -0.84, -0.56, 0.5, 0.98, 1.02, S.dark, { soft: 0.14 });
    for (const x of [-0.6, -0.04])
      for (const z of [-0.02, 0.44]) m.box(x, 1.0, z, 0.05, 1.15, 0.05, S.dark);
    pod(m, -0.72, 0.08, 2.14, 2.24, 0.62, W, { paint: true, z: 0.21 });
    m.box(-0.46, 1.01, 0.21, 0.28, 0.14, 0.32, S.black);
    m.box(-0.58, 1.14, 0.21, 0.09, 0.4, 0.34, S.black);
    exhaust(m, -0.5, 1.0, -0.36, 0.42, 0.045);
    beam(m, 0.2, 0.85, 0.72, 2.0, -0.26, 0.17, 0.2, 0.16, W, P);
    beam(m, 0.72, 2.0, 1.0, 2.28, -0.26, 0.2, 0.16, 0.12, W, P);
    beam(m, 1.0, 2.3, 1.18, 0.62, -0.26, 0.14, 0.09, 0.1, W, P);
    ram(m, 0.42, 0.75, 0.82, 1.78, -0.26, 0.045);
    ram(m, 0.86, 2.3, 1.14, 1.75, -0.16, 0.03);
    bucket(m, 0.95, 0.08, -0.26, 0.4, 0.5, 0.46, S.steelDark, { teeth: 3 });
  },
  skid_steer(m) {
    for (const x of [-0.52, 0.52])
      for (const s of [-1, 1])
        wheel(m, x, s * 0.64, 0.34, 0.28, { hub: S.white });
    pod(m, -0.9, 0.7, 0.28, 0.98, 1.0, W, { paint: true, soft: 0.16 });
    pod(m, -0.95, -0.45, 0.6, 1.25, 0.82, W, { paint: true, soft: 0.14 });
    grille(m, -0.96, 0.66, 0, 0.42, 0.55);
    cab(m, 0.02, 0.9, 0, 0.92, 1.05, 0.88, S.cab, { glass0: 0.14 });
    beacon(m, -0.2, 1.93, 0, 0.08);
    for (const s of [-1, 1]) {
      beam(m, -0.82, 1.62, 0.1, 1.45, s * 0.55, 0.16, 0.14, 0.1, W, P);
      beam(m, 0.1, 1.45, 0.98, 0.5, s * 0.55, 0.14, 0.12, 0.08, W, P);
      ram(m, -0.55, 0.9, 0.1, 1.38, s * 0.55, 0.04);
    }
    bucket(m, 0.85, 0.02, 0, 0.45, 0.55, 1.6, S.steelDark, { teeth: 0 });
  },
  pipe_stack(m) {
    for (const x of [-0.9, 0.9]) {
      m.box(x, 0, 0, 0.12, 0.1, 1.6, S.timberDark);
      for (const s of m.lod === 0 ? [-1, 1] : [])
        m.box(x, 0.1, s * 0.74, 0.12, 0.2, 0.08, S.timber);
    }
    const rows: [number, number[]][] = [
      [0.275, [-0.54, -0.18, 0.18, 0.54]],
      [0.585, [-0.36, 0, 0.36]],
      [0.895, [-0.18, 0.18]],
    ];
    for (const [y, zs] of rows)
      for (const z of zs) {
        m.cyl(0, y, z, 0.174, 0.174, 2.5, m.lod === 0 ? 14 : 6, S.hivis, {
          axis: 'x',
          mat: 'plastic',
        });
        for (const e of m.lod === 0 ? [-1, 1] : [])
          m.cyl(e * 1.257, y, z, 0.12, 0.12, 0.012, 10, 0x5a2e12, {
            axis: 'x',
          });
      }
  },
  // ---------------------------------------------------------------- tier 9
  site_forklift(m) {
    for (const s of [-1, 1]) {
      wheel(m, 0.4, s * 0.52, 0.32, 0.24);
      wheel(m, -0.85, s * 0.52, 0.27, 0.22);
    }
    pod(m, -1.2, 0.55, 0.28, 0.98, 0.98, W, { paint: true, soft: 0.14 });
    pod(m, -1.52, -1.0, 0.25, 1.12, 1.06, S.dark, { soft: 0.22 });
    hazardX(m, -1.53, 0.45, 0, 0.14, 0.8, 6);
    for (const x of [0.35, -0.85])
      for (const s of [-1, 1])
        m.box(x, 0.95, s * 0.46, 0.065, 1.2, 0.065, S.dark);
    for (const z of [-0.45, -0.22, 0, 0.22, 0.45])
      m.box(-0.25, 2.13, z, 1.3, 0.05, 0.06, S.dark);
    m.box(-0.55, 0.97, 0, 0.3, 0.14, 0.4, S.black);
    m.box(-0.68, 1.1, 0, 0.1, 0.42, 0.42, S.black);
    bar(m, 0.2, 0.96, -0.02, 1.34, 0, 0.05, 0.05, S.black);
    for (const s of [-1, 1])
      m.box(0.68, 0.12, s * 0.32, 0.11, 2.05, 0.09, S.steelDark);
    for (const y of [0.9, 2.05])
      m.box(0.68, y, 0, 0.08, 0.1, 0.62, S.steelDark);
    ram(m, 0.66, 0.3, 0.66, 1.9, 0, 0.05);
    m.box(0.79, 0.14, 0, 0.09, 0.62, 0.86, S.dark);
    for (const s of [-1, 1])
      m.box(1.15, 0.12, s * 0.26, 0.7, 0.055, 0.13, S.steel, { mat: 'metal' });
    beacon(m, -0.6, 2.18, 0, 0.07);
  },
  road_plate(m) {
    m.box(0, 0, 0, 3.0, 0.05, 1.6, S.steelDark, { mat: 'metal' });
    // tread bars pressed into the steel, lifting eyes, painted corners
    for (let i = 0; i < (m.lod === 0 ? 9 : 0); i++)
      for (let j = 0; j < 5; j++)
        m.xf(
          -1.12 + i * 0.28,
          0.05,
          -0.56 + j * 0.28,
          () => m.box(0, 0, 0, 0.17, 0.01, 0.035, S.steel, { hard: true }),
          (i + j) % 2 ? 0.78 : -0.78,
        );
    for (const x of [-1.37, 1.37]) {
      m.box(x, 0.05, 0, 0.1, 0.03, 0.22, S.galv);
      for (const s of [-1, 1])
        m.box(x, 0.05, s * 0.68, 0.18, 0.006, 0.16, S.hivis, { hard: true });
    }
  },
  container_10(m) {
    container(m, 3.0);
  },
  compact_roller(m) {
    m.cyl(0.95, 0.5, 0, 0.5, 0.5, 1.3, 18, S.steel, {
      axis: 'z',
      mat: 'metal',
    });
    for (const s of [-1, 1]) wheel(m, -0.9, s * 0.52, 0.45, 0.36);
    for (const s of [-1, 1]) m.box(0.95, 0.42, s * 0.68, 0.2, 0.55, 0.06, W, P);
    m.box(0.9, 0.95, 0, 0.62, 0.22, 1.42, W, P);
    pod(m, -1.45, -0.15, 0.55, 1.22, 0.78, W, { paint: true, soft: 0.2 });
    m.box(0.15, 0.6, 0, 0.7, 0.3, 0.4, S.dark);
    for (const x of [-0.95, -0.3])
      for (const s of [-1, 1])
        m.box(x, 1.18, s * 0.46, 0.065, 1.18, 0.065, S.dark);
    pod(m, -1.12, -0.14, 2.32, 2.42, 1.15, W, { paint: true });
    m.box(-0.75, 1.2, 0, 0.3, 0.16, 0.42, S.black);
    m.box(-0.9, 1.34, 0, 0.1, 0.38, 0.44, S.black);
    exhaust(m, -1.25, 1.18, -0.24, 0.55, 0.05);
    beacon(m, -0.62, 2.42, 0, 0.07);
  },
  // ---------------------------------------------------------------- tier 10
  sign_board(m) {
    for (const s of [-1, 1]) {
      m.box(s * 1.4, 0, 0, 0.3, 0.12, 0.6, S.concrete);
      m.box(s * 1.4, 0.12, 0, 0.12, 2.68, 0.12, S.galv);
    }
    m.box(0, 0.98, 0.09, 3.3, 1.74, 0.05, S.darkBlue);
    m.box(0, 1.04, 0.122, 3.18, 1.62, 0.016, S.white);
    m.box(0, 2.3, 0.138, 3.18, 0.36, 0.015, S.hivis);
    // round site-rule discs and the drawing of the finished building
    [S.blue, S.blue, S.yellow, S.red].forEach((c, i) => {
      m.cyl(-1.25 + i * 0.42, 1.36, 0.14, 0.17, 0.17, 0.02, 14, c, {
        axis: 'z',
      });
      m.box(-1.25 + i * 0.42, 1.31, 0.158, 0.1, 0.1, 0.008, S.white, {
        hard: true,
      });
    });
    m.box(0.95, 1.14, 0.14, 1.0, 1.04, 0.014, S.water);
    for (const [x, h] of [
      [0.68, 0.6],
      [0.98, 0.86],
      [1.26, 0.45],
    ]) {
      m.box(x, 1.14, 0.156, 0.24, h, 0.012, S.cream, { hard: true });
      for (let y = 1.22; y < 1.1 + h; y += 0.18)
        m.box(x, y, 0.168, 0.18, 0.06, 0.006, S.glassDark, { hard: true });
    }
    for (const y of [1.78, 1.96, 2.14])
      m.box(-0.62, y, 0.14, 1.5 - (y - 1.78), 0.07, 0.012, S.dark, {
        hard: true,
      });
  },
  skip_bin(m) {
    hull(
      m,
      [
        [-1.66, 0.82, 1.2, 1.72],
        [-0.95, 0.06, 1.2, 1.5],
        [0.95, 0.06, 1.2, 1.5],
        [1.66, 0.82, 1.2, 1.72],
      ],
      W,
      { paint: true, round: 0.08 },
    );
    // rim, ribs, lifting lugs
    for (const s of [-1, 1]) {
      m.box(0, 1.16, s * 0.86, 3.4, 0.1, 0.09, S.steelDark);
      for (const x of [-0.7, 0, 0.7])
        m.box(x, 0.16, s * 0.776, 0.1, 1.0, 0.05, W, P);
      for (const x of [-1.25, 1.25])
        m.cyl(x, 0.92, s * 0.9, 0.08, 0.08, 0.14, 10, S.dark, { axis: 'z' });
    }
    for (const s of [-1, 1])
      m.box(s * 1.66, 1.16, 0, 0.09, 0.1, 1.72, S.steelDark);
    for (const x of [-0.8, 0.8]) m.box(x, 0, 0, 0.15, 0.08, 1.2, S.dark);
    // what got thrown in
    for (const [x, z, rx, ry, c, sd] of [
      [-0.6, 0, 0.8, 0.26, S.rubble, 4],
      [0.55, 0.2, 0.6, 0.22, S.brick, 6],
      [0.8, -0.3, 0.5, 0.18, S.dirt, 9],
    ])
      m.ball(x, 1.18, z, rx, ry, 0.55, c, {
        half: true,
        jitter: 0.22,
        seed: sd,
        mat: 'matte',
        surf: 'dirt',
      });
    bar(m, -0.2, 1.28, 1.2, 1.5, -0.3, 0.07, 0.2, S.timber);
    bar(m, -1.3, 1.45, -0.1, 1.25, 0.35, 0.05, 0.14, S.timberDark);
  },
  site_dumper(m) {
    for (const x of [0.85, -0.95])
      for (const s of [-1, 1])
        wheel(m, x, s * 0.7, 0.56, 0.44, { hub: S.white });
    m.box(-0.1, 0.45, 0, 2.6, 0.38, 0.86, S.steelDark);
    // the skip: flared, open, heaped
    hull(
      m,
      [
        [0.24, 1.0, 1.66, 1.4],
        [0.5, 0.82, 1.66, 1.56],
        [1.3, 0.95, 1.72, 1.72],
        [1.7, 1.3, 1.74, 1.78],
      ],
      W,
      { paint: true, round: 0.1 },
    );
    m.ball(0.95, 1.66, 0, 0.62, 0.3, 0.66, S.dirt, {
      half: true,
      jitter: 0.16,
      seed: 8,
      surf: 'dirt',
      mat: 'matte',
    });
    pod(m, -1.72, -0.5, 0.82, 1.45, 1.0, W, { paint: true, soft: 0.2 });
    grille(m, -1.73, 0.92, 0, 0.36, 0.66);
    m.box(-0.62, 1.45, 0, 0.34, 0.14, 0.46, S.black);
    m.box(-0.8, 1.56, 0, 0.1, 0.44, 0.48, S.black);
    bar(m, -0.1, 1.2, -0.3, 1.72, 0, 0.06, 0.06, S.black);
    for (const s of [-1, 1])
      m.box(-0.95, 1.4, s * 0.52, 0.09, 1.25, 0.09, S.hivis);
    m.box(-0.95, 2.6, 0, 0.11, 0.1, 1.13, S.hivis);
    exhaust(m, -1.45, 1.42, -0.34, 0.5, 0.06);
  },
  fence_panel(m) {
    for (const s of [-1, 1]) {
      m.box(s * 1.6, 0, 0, 0.3, 0.14, 0.7, S.dark, { bevel: 0.05 });
      m.cyl(s * 1.7, 0.08, 0, 0.04, 0.04, 1.94, 8, S.galv, { mat: 'metal' });
    }
    m.box(0, 1.96, 0, 3.45, 0.055, 0.055, S.galv);
    m.box(0, 0.12, 0, 3.4, 0.055, 0.055, S.galv);
    for (let x = -1.28; x < 1.3; x += m.lod === 0 ? 0.32 : 0.86)
      m.box(x, 0.17, 0, 0.022, 1.79, 0.022, S.galv, { hard: true });
    m.box(0, 0.17, 0.001, 3.35, 1.78, 0.012, S.galv, { glass: true });
    m.box(0, 0.98, 0.04, 2.2, 0.34, 0.012, S.hivis);
    m.box(0, 1.08, 0.052, 1.6, 0.13, 0.008, S.white, { hard: true });
  },
  // ---------------------------------------------------------------- tier 11
  heap_m(m, v, w, d, h) {
    heap(m, v, w, d, h);
  },
  water_bowser(m) {
    m.box(-0.15, 0.5, 0, 2.8, 0.2, 1.2, S.steelDark);
    for (const x of [-0.3, 0.55])
      for (const s of [-1, 1]) wheel(m, x, s * 0.74, 0.42, 0.28);
    m.lathe(
      -0.1,
      1.4,
      0,
      [
        [0.35, -1.6],
        [0.66, -1.5],
        [0.75, -1.3],
        [0.75, 1.3],
        [0.66, 1.5],
        [0.35, 1.6],
      ],
      S.blue,
      { axis: 'x', mat: 'plastic' },
    );
    for (const x of [-0.9, 0.7])
      m.cyl(x, 1.4, 0, 0.775, 0.775, 0.14, 18, S.galv, {
        axis: 'x',
        caps: false,
      });
    m.box(1.7, 0.45, 0, 0.6, 0.1, 0.12, S.dark);
    m.cyl(1.98, 0, 0, 0.05, 0.05, 0.5, 8, S.galv);
    m.cyl(-0.1, 2.1, 0, 0.27, 0.27, 0.1, 12, S.dark);
    m.cyl(-1.75, 0.95, 0.3, 0.06, 0.06, 0.18, 8, S.chrome, { axis: 'x' });
    lamps(m, -1.56, 0.56, 0.45, 0.1, S.red);
  },
  steel_beams(m) {
    for (const x of [-1.4, 1.4]) m.box(x, 0, 0, 0.15, 0.1, 1.4, S.timberDark);
    for (const x of [-1.2, 1.2]) m.box(x, 0.4, 0, 0.1, 0.15, 1.4, S.timberDark);
    const beam = (x: number, y: number, z: number) => {
      const o = { mat: 'metal' as const, bevel: 0.01 };
      m.box(x, y, z, 3.98, 0.035, 0.28, S.primer, o);
      m.box(x, y + 0.035, z, 3.98, 0.23, 0.04, S.primer, o);
      m.box(x, y + 0.265, z, 3.98, 0.035, 0.28, S.primer, o);
    };
    [-0.5, -0.17, 0.17, 0.5].forEach((z, i) =>
      beam(i % 2 ? 0.06 : -0.05, 0.1, z),
    );
    [-0.33, 0, 0.33].forEach((z, i) => beam(i % 2 ? -0.04 : 0.05, 0.55, z));
    for (const x of [-0.6, 0.7])
      m.box(x, 0.852, 0, 0.07, 0.018, 0.95, S.hivis, { hard: true });
  },
  // ---------------------------------------------------------------- tier 12
  trench_box(m) {
    for (const s of [-1, 1]) {
      m.box(0, 0.12, s * 1.05, 4.4, 2.16, 0.3, S.blue);
      m.box(0, 2.26, s * 1.05, 4.42, 0.14, 0.33, S.darkBlue);
      m.box(0, 0, s * 1.05, 4.36, 0.14, 0.14, S.galv, { mat: 'metal' });
      for (const x of m.lod === 0 ? [-1.8, -0.9, 0, 0.9, 1.8] : [-1.8, 1.8])
        m.box(x, 0.12, s * 1.215, 0.14, 2.12, 0.05, S.darkBlue);
      for (const x of [-1.9, 1.9])
        m.box(x, 2.38, s * 1.05, 0.2, 0.02, 0.2, S.yellow);
    }
    for (const x of [-1.4, 1.4])
      for (const y of [0.8, 1.9]) {
        m.cyl(x, y, 0, 0.11, 0.11, 1.82, m.lod === 0 ? 14 : 6, S.steel, {
          axis: 'z',
          mat: 'metal',
        });
        if (m.lod === 0)
          m.cyl(x, y, 0, 0.15, 0.15, 0.5, 10, S.yellow, { axis: 'z' });
      }
  },
  fuel_tank(m) {
    pod(m, -2.15, 2.15, 0.18, 1.9, 1.9, S.darkGreen, { soft: 0.3 });
    for (const x of [-1.4, 1.4]) m.box(x, 0, 0, 0.3, 0.2, 2.0, S.dark);
    m.box(1.3, 0.6, 0.972, 0.9, 1.0, 0.06, S.grey);
    m.cyl(1.3, 1.05, 1.02, 0.17, 0.17, 0.04, 12, S.black, { axis: 'z' });
    ladder(m, -1.6, 0.995, 0, 1.93);
    m.xf(
      -0.3,
      1.25,
      0.962,
      () => m.box(0, -0.26, 0, 0.52, 0.52, 0.012, S.orange),
      0,
      0,
      Math.PI / 4,
    );
    for (const x of [-0.8, 0.9]) {
      m.cyl(x, 1.88, 0, 0.2, 0.2, 0.08, 12, S.steelDark);
      m.box(x, 1.96, 0, 0.22, 0.02, 0.06, S.yellow);
    }
    railX(m, -2.0, 0, -0.75, 1.9, 0.28, S.hivis, 0.05);
  },
  tandem_roller(m) {
    for (const x of [-1.55, 1.55]) {
      m.cyl(x, 0.6, 0, 0.6, 0.6, 1.7, 20, S.steel, {
        axis: 'z',
        mat: 'metal',
      });
      for (const s of [-1, 1]) {
        m.cyl(x, 0.6, s * 0.86, 0.2, 0.2, 0.03, 10, S.dark, { axis: 'z' });
        m.box(x, 0.55, s * 0.92, 0.22, 0.62, 0.08, W, P);
      }
      pod(m, x - 0.55, x + 0.55, 1.14, 1.45, 1.92, W, {
        paint: true,
        soft: 0.12,
      });
    }
    pod(m, -1.05, 1.05, 0.8, 1.78, 1.45, W, { paint: true, soft: 0.3 });
    for (const s of [-1, 1])
      for (let i = 0; i < 4; i++)
        m.box(-0.75 + i * 0.16, 1.05, s * 0.73, 0.07, 0.45, 0.012, S.dark, {
          hard: true,
        });
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        m.box(sx * 0.62, 1.77, sz * 0.62, 0.07, 1.14, 0.07, S.dark);
    pod(m, -0.85, 0.85, 2.89, 3.0, 1.62, W, { paint: true });
    m.box(-0.12, 1.77, 0, 0.36, 0.3, 0.46, S.black);
    m.box(-0.3, 2.05, 0, 0.1, 0.42, 0.48, S.black);
    m.box(0.42, 1.77, 0, 0.14, 0.52, 0.44, S.dark);
    exhaust(m, -0.95, 1.7, -0.5, 0.8, 0.07);
    beacon(m, 0.3, 3.0, 0, 0.08);
  },
  // ---------------------------------------------------------------- tier 13 / 14
  lumber_stack(m) {
    for (const x of [-2, 0, 2]) m.box(x, 0, 0, 0.15, 0.12, 1.4, S.timberDark);
    for (let i = 0; i < 4; i++) {
      const y = 0.12 + i * 0.32;
      for (const [j, z] of [-0.51, -0.17, 0.17, 0.51].entries())
        m.box(
          (rnd(i, j) - 0.5) * 0.12,
          y,
          z,
          5.06,
          0.27,
          0.32,
          (i + j) % 2 ? S.timber : 0xd9b07a,
          { surf: 'wood' },
        );
      if (i < 3)
        for (const x of [-1.5, 0, 1.5])
          m.box(x, y + 0.27, 0, 0.1, 0.052, 1.38, S.timberDark);
    }
    // a wrapped pack on top
    m.box(-1.2, 1.352, 0, 1.6, 0.048, 1.3, S.water);
  },
  container_20(m) {
    container(m, 6.06);
  },
  site_cabin(m) {
    for (const s of [-1, 1]) m.box(0, 0, s * 0.9, 6.0, 0.15, 0.2, S.dark);
    cabinShell(m, 0, 5.9, 2.2, 2.4, W, {
      paint: true,
      windows: [-0.6, 0.8, 2.2],
      back: [-1.6, 1.6],
      door: -2.2,
    });
    m.box(-2.2, 0, 1.2, 1.0, 0.15, 0.14, S.galv);
    // roof: ribs, an air unit and a vent
    for (let x = -2.4; x <= 2.41; x += 1.2)
      m.box(x, 2.49, 0, 0.14, 0.04, 2.3, S.light);
    m.box(1.8, 2.49, -0.5, 0.8, 0.18, 0.7, S.white);
    m.cyl(1.8, 2.67, -0.5, 0.25, 0.25, 0.04, 12, S.dark);
    m.cyl(-1.8, 2.49, 0.4, 0.16, 0.2, 0.16, 10, S.steelDark);
    m.box(-3.0, 1.55, 0.4, 0.08, 0.5, 0.6, S.light);
  },
  office_cabins(m) {
    for (let k = 0; k < 2; k++) {
      const y = k * 2.75;
      m.xf(0, 0, -0.25, () =>
        cabinShell(m, y - 0.02, 6.5, 2.42, 2.4, k ? S.cream : S.white, {
          windows: [-2.2, -0.6, 1.0],
          back: [-1.8, 0, 1.8],
          door: 2.4,
        }),
      );
    }
    m.box(0, 2.69, 1.24, 6.6, 0.08, 0.5, S.galv);
    railX(m, -3.3, 3.3, 1.47, 2.77, 1.0, S.hivis);
    // the outside stair
    bar(m, -3.3, 0.1, -1.0, 2.7, 1.22, 0.1, 0.56, S.steelDark);
    for (let i = 1; i < (m.lod === 0 ? 10 : 1); i++)
      m.box(-3.3 + i * 0.23, i * 0.26 + 0.1, 1.22, 0.28, 0.05, 0.6, S.galv);
    for (const x of [-3.2, 3.2]) m.box(x, 0, 1.25, 0.1, 2.69, 0.1, S.galv);
    m.box(0, 5.44, -0.25, 3.0, 0.36, 0.1, S.hivis);
    for (const x of [-1.8, 1.8]) {
      m.box(x, 5.42, -0.6, 0.9, 0.34, 0.7, S.white);
      m.cyl(x, 5.76, -0.6, 0.27, 0.27, 0.04, 12, S.dark);
    }
  },
  // ---------------------------------------------------------------- heaps
  heap_l(m, v, w, d, h) {
    heap(m, v, w, d, h);
  },
  heap_xl(m, v, w, d, h) {
    heap(m, v, w, d, h, true);
  },
  heap_xxl(m, v, w, d, h) {
    heap(m, v, w, d, h, true);
  },
  spoil_mountain(m, v, w, d, h) {
    heap(m, v, w, d, h, true);
  },
  mining_tyre(m) {
    // a spare haul-truck tyre standing on its tread, chocked with timber blocks
    m.lathe(
      0,
      2.0,
      0,
      [
        [1.15, -0.62],
        [1.55, -0.75],
        [1.86, -0.62],
        [1.9, -0.45],
        [1.9, 0.45],
        [1.86, 0.62],
        [1.55, 0.75],
        [1.15, 0.62],
      ],
      S.rubber,
      { axis: 'z', mat: 'matte', seg: 24, caps: false },
    );
    for (let i = 0; i < 18; i++)
      m.xf(
        0,
        2.0,
        0,
        () => {
          for (const s of [-1, 1])
            m.xf(
              0,
              1.94 + (s > 0 ? 0.008 : 0),
              s * 0.3,
              () => m.box(0, -0.06, 0, 0.3, 0.12, 0.55, S.lugs, { hard: true }),
              s * 0.45,
            );
        },
        0,
        0,
        ((i + 0.5) / 18) * Math.PI * 2,
      );
    m.cyl(0, 2.0, 0, 1.17, 1.17, 1.0, 18, S.steelDark, {
      axis: 'z',
      mat: 'metal',
    });
    m.cyl(0, 2.0, 0.55, 0.85, 0.85, 0.12, 18, S.machine, { axis: 'z' });
    m.cyl(0, 2.0, 0.65, 0.4, 0.3, 0.14, 12, S.steelDark, { axis: 'z' });
    for (let i = 0; i < 8; i++)
      m.cyl(
        Math.cos((i / 8) * Math.PI * 2) * 0.62,
        2.0 + Math.sin((i / 8) * Math.PI * 2) * 0.62,
        0.63,
        0.07,
        0.07,
        0.06,
        6,
        S.galv,
        { axis: 'z' },
      );
    for (const s of [-1, 1])
      m.hip(s * 1.55, 0, 0, 0.62, 1.4, 0.42, 0.45, S.timberDark);
  },
  cement_silo(m) {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        m.box(sx * 1.25, 0, sz * 1.25, 0.6, 0.12, 0.6, S.concrete);
        m.box(sx * 1.25, 0.12, sz * 1.25, 0.2, 5.0, 0.2, S.steelDark);
      }
    for (const sz of [-1, 1])
      bar(m, -1.16, 0.5, 1.16, 3.4, sz * 1.25, 0.11, 0.09, S.steelDark);
    for (const sx of [-1, 1])
      barZ(m, -1.16, 3.4, 1.16, 0.5, sx * 1.25, 0.11, 0.09, S.steelDark);
    m.cyl(0, 2.6, 0, 0.3, 1.78, 2.5, 18, S.galv, { mat: 'metal' });
    m.cyl(0, 5.1, 0, 1.76, 1.76, 11.9, 18, S.white, { mat: 'metal' });
    for (const y of [5.1, 8.0, 11.0, 14.0, 16.8])
      m.cyl(0, y, 0, 1.8, 1.8, 0.16, 18, S.steel, { caps: false });
    m.cyl(0, 11.2, 0, 1.79, 1.79, 1.6, 18, S.hivis, { caps: false });
    m.lathe(
      0,
      17.0,
      0,
      [
        [1.76, 0],
        [1.55, 0.3],
        [0.9, 0.46],
        [0, 0.5],
      ],
      S.galv,
      { mat: 'metal' },
    );
    pod(m, 0.1, 0.9, 17.35, 17.9, 0.7, S.steelDark, { z: -0.4 });
    railX(m, -1.1, 1.1, 0.95, 17.4, 0.6, S.hivis, 0.06);
    railX(m, -1.1, 1.1, -1.05, 17.4, 0.6, S.hivis, 0.06);
    ladder(m, -0.6, 1.86, 5.1, 17.4, S.galv, 0.5);
    m.cyl(-1.92, 0.2, 0, 0.09, 0.09, 16.9, 8, S.galv, { mat: 'metal' });
    pod(m, -0.45, 0.45, 0, 1.4, 0.55, S.machine);
    hazardZ(m, 0, 0.1, 0.29, 0.25, 0.9, 6);
  },
};

/**
 * The simple mesh (shadows, far items) of these small, numerous pieces: fewer sides on round parts, and no thin
 * plates or tiny fittings.
 */
const lean =
  (build: Builder): Builder =>
  (m, v, w, d, h) => {
    if (m.lod === 0) return build(m, v, w, d, h);
    const { ball, box, cyl } = m;
    m.ball = (x, y, z, rx, ry, rz, color, o) =>
      ball.call(m, x, y, z, rx, ry, rz, color, {
        ...o,
        seg: Math.min(o?.seg ?? 6, 6),
        rings: Math.min(o?.rings ?? 3, 3),
      });
    m.cyl = (x, y0, z, r0, r1, hh, sides, color, o) => {
      const r = Math.max(r0, r1);
      if (r < 0.05 && hh < 0.12) return;
      cyl.call(
        m,
        x,
        y0,
        z,
        r0,
        r1,
        hh,
        Math.min(sides, r > 0.3 ? 10 : r > 0.12 ? 6 : 5),
        color,
        o,
      );
    };
    m.box = (x, y0, z, bw, bh, bd, color, o) => {
      const [a, b, c] = [bw, bh, bd].sort((p, q) => p - q);
      if (!o?.paint && (c < 0.12 || (a < 0.03 && b < 0.2))) return;
      box.call(m, x, y0, z, bw, bh, bd, color, o);
    };
    build(m, v, w, d, h);
    m.ball = ball;
    m.box = box;
    m.cyl = cyl;
  };

export const SITE_BUILDERS: Record<string, Builder> = Object.fromEntries(
  Object.entries(BUILDERS).map(([id, build]) => [id, lean(build)]),
);
