import type { Builder } from './build-small';
import { castle, dino } from './build-toys';
import { plushToy } from './build-plush';
import { humanoid } from './build-toyveh';
import {
  F,
  STOCK,
  T,
  dot,
  ell,
  shade,
  star,
  studs,
  tube,
  type Frac,
} from './kit-toy';

/** Toy Emporium landmarks: the atrium centrepieces (tiers 18-25, one or two copies each). */
const mk =
  (fn: (f: Frac, v: number) => void): Builder =>
  (m, v, w, d, h) =>
    fn(F(m, w, d, h), v);

function layers(
  f: Frac,
  n: number,
  color: (i: number) => number,
  inset = 0.03,
): void {
  for (let i = 0; i < n; i++) {
    const k = 1 - (i % 2) * 0.02;
    f.box(
      0,
      (i / n) * 0.94,
      0,
      k - i * inset * 0.1,
      0.94 / n,
      k - i * inset * 0.1,
      color(i),
    );
  }
}

/** A dinosaur on a stone plinth. */
function statue(f: Frac, color: number, plates: number): void {
  const { m, w, d, h } = f;
  f.box(0, 0, 0, 1, 0.1, 1, T.stone, { bevel: h * 0.025 });
  m.xf(0, 0.09 * h, 0, () =>
    dino(m, 0.96 * w, d * 0.95, 0.91 * h, color, plates),
  );
}

export const LANDMARK_BUILDERS: Record<string, Builder> = {
  brick_tower_display: mk((f) => {
    layers(f, 12, (i) => STOCK[(i >> 1) % 8], 0.2);
    studs(f, 0.94, 3, 3, T.red, false, 0.6, 0.6, 0.06);
    f.box(0, 0.0, 0.5 + 0.01 / f.d, 0.2, 0.12, 0.03, T.yellow);
  }),
  brick_skyscraper_display: mk((f) => {
    f.box(0, 0, 0, 1, 0.45, 1, T.blue);
    f.box(0, 0.45, 0, 0.78, 0.35, 0.78, T.sky);
    f.box(0, 0.8, 0, 0.5, 0.17, 0.5, T.blue);
    f.cyl(0, 0.97, 0, 0.02, 0.01, 0.03, 6, T.red);
    const tiers: [number, number, number, number][] = [
      [0.05, 0.4, 0.5, 0.8],
      [0.47, 0.76, 0.39, 0.6],
      [0.82, 0.95, 0.25, 0.36],
    ];
    for (const [y0, y1, zf, wf] of tiers)
      for (let y = y0; y < y1 - 0.06; y += 0.09)
        for (const sz of [-1, 1])
          f.box(0, y, sz * (zf + 0.012 / f.d), wf, 0.04, 0.02, T.yellow);
  }),
  brick_castle_display: mk((f) => {
    castle(f, T.sand, T.red, 2);
  }),
  giant_gift_box: mk((f) => {
    const { m, w, d, h } = f;
    f.box(0, 0, 0, 0.96, 0.74, 0.96, T.red, { bevel: h * 0.03 });
    f.box(0, 0.7, 0, 1, 0.14, 1, T.darkRed, { bevel: h * 0.03 });
    // ribbon round the box and over the lid, spots in between
    f.box(0, 0.01, 0, 0.15, 0.85, 1.02, T.yellow);
    f.box(0, 0.015, 0, 1.02, 0.84, 0.15, T.yellow);
    for (const x of [-0.3, 0.3])
      for (const y of [0.18, 0.46])
        dot(
          m,
          x * w,
          (y + (x > 0 ? 0.08 : 0)) * h,
          0.48 * d + 0.012,
          0.065 * w,
          T.white,
          10,
        );
    // a big bow: two loops, two tails and a knot
    for (const sx of [-1, 1]) {
      ell(
        m,
        sx * 0.19 * w,
        0.93 * h,
        0,
        0.2 * w,
        0.055 * h,
        0.13 * d,
        T.yellow,
        { seg: 12, rings: 6, rz: sx * 0.35 },
      );
      tube(
        m,
        [
          [0, 0.87 * h, 0],
          [sx * 0.18 * w, 0.875 * h, 0.2 * d],
          [sx * 0.27 * w, 0.87 * h, 0.4 * d],
        ],
        [0.02 * h, 0.022 * h, 0.012 * h],
        T.yellow,
        6,
      );
    }
    ell(m, 0, 0.93 * h, 0, 0.09 * w, 0.07 * h, 0.09 * d, T.gold, {
      seg: 10,
      rings: 6,
    });
  }),
  dino_statue_trex: mk((f) => statue(f, T.green, T.orange)),
  dino_statue_brachio: mk((f) => {
    const { m, w, d, h } = f;
    const c = T.teal;
    const dark = shade(c, 0.72);
    f.box(0, 0, 0, 1, 0.09, 1, T.stone, { bevel: h * 0.025 });
    ell(m, -0.1 * w, 0.34 * h, 0, 0.26 * w, 0.17 * h, 0.36 * d, c, {
      seg: 14,
      rings: 8,
    });
    ell(m, -0.08 * w, 0.3 * h, 0, 0.2 * w, 0.12 * h, 0.37 * d, T.cream, {
      seg: 10,
      rings: 6,
    });
    tube(
      m,
      [
        [0.08 * w, 0.4 * h, 0],
        [0.22 * w, 0.55 * h, 0],
        [0.28 * w, 0.74 * h, 0],
        [0.33 * w, 0.89 * h, 0],
      ],
      [0.12 * h, 0.075 * h, 0.055 * h, 0.05 * h],
      c,
      10,
    );
    ell(m, 0.38 * w, 0.92 * h, 0, 0.11 * w, 0.075 * h, 0.2 * d, c, {
      seg: 12,
      rings: 7,
    });
    tube(
      m,
      [
        [-0.3 * w, 0.34 * h, 0],
        [-0.42 * w, 0.24 * h, 0],
        [-0.49 * w, 0.14 * h, 0],
      ],
      [0.11 * h, 0.06 * h, 0],
      c,
      8,
    );
    for (const sz of [-1, 1]) {
      for (const x of [-0.24, 0.05])
        m.cyl(
          x * w,
          0.08 * h,
          sz * 0.26 * d,
          0.06 * w,
          0.048 * w,
          0.24 * h,
          10,
          dark,
        );
      ell(
        m,
        0.41 * w,
        0.945 * h,
        sz * 0.18 * d,
        0.022 * w,
        0.025 * h,
        0.03 * d,
        T.white,
        { seg: 8, rings: 5 },
      );
      ell(
        m,
        0.425 * w,
        0.945 * h,
        sz * 0.205 * d,
        0.011 * w,
        0.014 * h,
        0.012 * d,
        T.black,
        { seg: 6, rings: 4 },
      );
    }
    for (let i = 0; i < 5; i++)
      ell(
        m,
        (-0.24 + i * 0.075) * w,
        (0.47 + Math.sin((i / 4) * Math.PI) * 0.04) * h,
        0,
        0.026 * w,
        0.038 * h,
        0.07 * d,
        T.yellow,
        { seg: 8, rings: 4 },
      );
  }),
  robot_colossus: mk((f) =>
    humanoid(f, T.blue, T.steelDark, T.yellow, false, 2),
  ),
  robot_titan: mk((f) => {
    humanoid(f, T.red, T.steelDark, T.sky, false, 2);
    for (const sx of [-1, 1])
      f.box(sx * 0.3, 0.9, -0.3, 0.1, 0.1, 0.12, T.yellow);
  }),
  robot_overlord: mk((f) => {
    humanoid(f, T.purple, T.dark, T.lime, false, 2);
    for (const sx of [-1, 1]) {
      f.box(sx * 0.3, 0.7, -0.36, 0.12, 0.28, 0.08, T.steel, { taper: 0.5 });
      f.box(sx * 0.12, 0.96, 0, 0.04, 0.04, 0.04, T.red);
    }
  }),
  landmark_big_ted: (m, _v, w, d, h) => {
    const f = F(m, w, d, h);
    // a stack of toy blocks with stars on their faces, Big Ted sitting on top
    const blocks: [number, number, number, number][] = [
      [0, 0.14, 1, T.red],
      [0.14, 0.12, 0.86, T.blue],
      [0.26, 0.1, 0.72, T.yellow],
    ];
    for (const [y, bh, k, c] of blocks) {
      f.box(0, y, 0, k, bh, k, c);
      for (let i = -2; i <= 2; i++) {
        const x = (i / 5) * k;
        const col = c === T.yellow ? T.red : T.yellow;
        star(m, x * w, (y + bh / 2) * h, (k / 2) * d + 0.05, bh * h * 0.3, col);
      }
    }
    const baseH = 0.36 * h;
    m.xf(0, baseH, -0.02 * d, () =>
      plushToy(m, 'brown_bear', w * 0.82, d * 0.82, h - baseH, 3),
    );
    // a golden medal with a star on the ribbon
    m.cyl(
      0,
      baseH + 0.215 * h,
      0.385 * d,
      0.055 * w,
      0.055 * w,
      0.02 * d,
      14,
      T.gold,
      {
        axis: 'z',
        mat: 'metal',
      },
    );
    star(m, 0, baseH + 0.245 * h, 0.32 * d, 0.038 * w, T.white);
  },
};
