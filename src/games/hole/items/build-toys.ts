import { miniPlush, plushToy } from './build-plush';
import type { Builder } from './build-small';
import type { Mesher, Vec3 } from './kit';
import {
  F,
  STOCK,
  T,
  dot,
  ell,
  goods,
  print,
  studs,
  topPrint,
  tube,
  wheel,
  type Frac,
  type Goods,
} from './kit-toy';

/**
 * Toy Emporium builders, part 1: bricks, figures, small toys, games, dolls and
 * playhouses, store fixtures. Every recipe works in fractions of w x d x h (see
 * kit-toy.ts), so the built size equals the catalog size.
 */
const mk =
  (fn: (f: Frac, v: number) => void): Builder =>
  (m, v, w, d, h) =>
    fn(F(m, w, d, h), v);

/** What a shelf unit carries: the goods of each row, cycled. */
type Stock = 'mixed' | 'games' | 'teddies' | 'machines' | 'dolls' | 'boxes';

const STOCKS: Record<Stock, { rows: Goods[][]; colors: number[] }> = {
  mixed: {
    rows: [
      ['box', 'box', 'ball', 'box', 'rings'],
      ['car', 'box', 'teddy', 'jar', 'box'],
      ['ball', 'rocket', 'box', 'box', 'teddy'],
    ],
    colors: [T.red, T.blue, T.yellow, T.green, T.orange, T.purple],
  },
  games: {
    rows: [['game'], ['game', 'game', 'box'], ['game']],
    colors: [T.blue, T.red, T.green, T.purple, T.teal, T.orange],
  },
  teddies: {
    rows: [['teddy']],
    colors: [T.pink, T.blue, T.yellow],
  },
  machines: {
    rows: [
      ['robot', 'box', 'rocket'],
      ['car', 'robot', 'box'],
      ['box', 'car', 'box'],
    ],
    colors: [T.teal, T.red, T.yellow, T.navy, T.green, T.orange],
  },
  dolls: {
    rows: [
      ['box', 'teddy', 'box'],
      ['jar', 'box', 'box', 'rings'],
    ],
    colors: [T.hotPink, T.purple, T.pink, T.sky, T.teal],
  },
  boxes: {
    rows: [['box']],
    colors: STOCK,
  },
};

/**
 * Shelf unit facing +Z, standing from y0 and filling w x h x d (m): back with a header sign, rounded
 * end panels and terraced boards (each higher one set back), so the camera looking down sees toys on
 * every row and on the top deck, not a roof. The simple mesh shows each row as three blocks.
 */
function shelfUnit(
  m: Mesher,
  w: number,
  d: number,
  h: number,
  rows: number,
  stock: Stock,
  frame: number,
  sign: number,
  seed = 0,
  /** Slot width factor: long runs carry bigger, fewer goods. */
  roomy = 1,
): void {
  // long runs: fewer, plainer goods and square edges
  const long = roomy > 1;
  const { rows: kinds, colors } = STOCKS[stock];
  const full = m.lod === 0;
  const side = Math.min(0.09, w * 0.05);
  const inner = w - side * 2;
  const back = -d / 2 + d * 0.11;
  const deck = h * 0.74;
  const rh = (deck - h * 0.07) / (rows - 1);
  const step = Math.min(d * 0.2, (d * 0.6) / (rows - 1));
  m.box(0, 0, -d / 2 + d * 0.06, w - side, h * 0.93, d * 0.1, frame, {
    hard: true,
  });
  m.box(0, 0, 0, inner, h * 0.07, d * 0.94, T.dark, { hard: true });
  for (const sx of [-1, 1])
    m.box(sx * (w / 2 - side / 2), 0, 0, side, h * 0.6, d, frame, {
      bevel: side * 0.4,
      hard: long,
    });
  // header sign with a row of bright dots
  m.box(0, h * 0.86, -d / 2 + d * 0.08, w, h * 0.14, d * 0.16, sign, {
    bevel: h * 0.03,
    hard: long,
  });
  if (full)
    for (let k = -2; k <= 2; k++)
      dot(
        m,
        k * w * 0.15,
        h * 0.93,
        -d / 2 + d * 0.16 + 0.008,
        h * 0.035,
        k % 2 ? T.white : T.yellow,
        6,
      );
  for (let r = 0; r < rows; r++) {
    const top = r === rows - 1;
    const y = h * 0.07 + r * rh;
    const front = d * 0.47 - r * step;
    const depth = front - back;
    if (r > 0) {
      m.box(
        0,
        y - h * 0.025,
        (front + back) / 2,
        inner,
        h * 0.025,
        depth,
        T.white,
        {
          hard: true,
        },
      );
      if (full)
        print(m, 0, y - h * 0.0125, front + 0.007, inner, h * 0.02, sign);
    }
    const room = top ? h - y - h * 0.03 : rh - h * 0.045;
    const list = kinds[(r + seed) % kinds.length];
    const wide = list[0] === 'game' ? 0.55 : list[0] === 'teddy' ? 0.5 : 0.42;
    const n = full
      ? Math.max(2, Math.min(top ? 7 : 8, Math.round(inner / (wide * roomy))))
      : 3;
    const slot = inner / n;
    for (let i = 0; i < n; i++) {
      const at = i + r * 2 + seed;
      const listed = full ? list[at % list.length] : 'box';
      const kind = long && listed === 'teddy' ? 'ball' : listed;
      const bw = slot * (full ? 0.86 : 0.93);
      const bh = room * (0.72 + ((at * 5) % 4) * 0.08);
      const bd = Math.min(depth - d * 0.05, bw * (kind === 'game' ? 0.7 : 0.9));
      goods(
        m,
        kind,
        -inner / 2 + slot * (i + 0.5),
        y,
        front - d * 0.04 - bd / 2,
        bw,
        bh,
        bd,
        colors[(i * 5 + r * 3 + seed) % colors.length],
        at,
      );
    }
  }
}

const shelf = (
  f: Frac,
  rows: number,
  stock: Stock,
  frame: number = T.light,
  sign: number = T.red,
  seed = 0,
): void => shelfUnit(f.m, f.w, f.d, f.h, rows, stock, frame, sign, seed);

/** A cardboard parcel (or a gift in `color` without the label): tape over the top and down the front. */
function parcel(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
  label = true,
): void {
  m.box(x, y, z, w, h, d, color, { bevel: Math.min(w, h, d) * 0.06 });
  if (m.lod === 1) return;
  const tape = label ? 0xe8d9a8 : T.white;
  topPrint(m, x, y + h + 0.006, z, w * 0.14, d * 0.86, tape);
  print(m, x, y + h * 0.5, z + d / 2 + 0.006, w * 0.14, h * 0.86, tape);
  if (label)
    print(
      m,
      x + w * 0.27,
      y + h * 0.3,
      z + d / 2 + 0.006,
      w * 0.26,
      h * 0.24,
      T.white,
    );
}

function openCrate(f: Frac, wall: number, inner: number): void {
  f.box(0, 0, 0, 1, 0.08, 1, wall);
  f.box(0, 0.08, 0.46, 1, 0.5, 0.08, wall);
  f.box(0, 0.08, -0.46, 1, 0.5, 0.08, wall);
  f.box(-0.46, 0.08, 0, 0.08, 0.5, 0.84, wall);
  f.box(0.46, 0.08, 0, 0.08, 0.5, 0.84, wall);
  f.box(0, 0.08, 0, 0.82, 0.4, 0.82, inner);
}

function brickPiece(
  f: Frac,
  nx: number,
  nz: number,
  hasPaint = true,
  bh = 0.78,
): void {
  f.box(0, 0, 0, 1, bh, 1, T.red, { paint: hasPaint });
  studs(
    f,
    bh,
    nx,
    nz,
    T.red,
    hasPaint,
    nx > 1 ? 0.62 : 0,
    nz > 1 ? 0.62 : 0,
    1 - bh,
  );
}

function house(
  f: Frac,
  wall: number,
  roof: number,
  door: number,
  open = false,
): void {
  f.box(0, 0, 0, 1, 0.58, 1, wall);
  f.m.gable(0, 0.58 * f.h, 0, f.w, f.d, 0.42 * f.h, roof);
  f.box(0.05, 0, 0.5 + 0.012 / f.d, 0.2, 0.34, 0.03, door);
  for (const sx of [-1, 1])
    f.box(sx * 0.3, 0.26, 0.5 + 0.012 / f.d, 0.2, 0.22, 0.03, T.sky);
  void open;
}

export const TOY_BUILDERS: Record<string, Builder> = {
  // ---------------------------------------------------------------- bricks
  brick_2x2: mk((f) => brickPiece(f, 2, 2)),
  brick_2x4: mk((f) => brickPiece(f, 4, 2)),
  brick_plate: mk((f) => {
    f.box(0, 0, 0, 1, 0.5, 1, T.blue, { paint: true });
    studs(f, 0.5, 3, 3, T.blue, true, 0.62, 0.62, 0.5);
  }),
  brick_pile: mk((f) => {
    f.box(0, 0, 0, 1, 0.16, 1, T.cardboardDark);
    const spots: [number, number, number, number, number][] = [
      [-0.25, -0.2, 0.34, 0.5, 0.3],
      [0.25, -0.18, 0.3, 0.36, 0.9],
      [0, 0.22, 0.4, 0.28, 2.0],
      [-0.28, 0.25, 0.26, 0.5, 2.6],
      [0.3, 0.25, 0.26, 0.64, 1.2],
    ];
    spots.forEach(([x, z, s, , r], i) =>
      f.at(
        x,
        0.16,
        z,
        () =>
          f.m.box(
            0,
            0,
            0,
            s * f.w,
            (0.84 - i * 0.07) * f.h,
            s * 0.6 * f.d,
            STOCK[(i * 2) % 8],
          ),
        r,
      ),
    );
  }),
  brick_tub: mk((f) => {
    f.cyl(0, 0, 0, 0.5, 0.45, 0.82, 8, T.blue);
    f.cyl(0, 0.82, 0, 0.5, 0.5, 0.06, 8, T.yellow);
    for (let i = 0; i < 4; i++)
      f.box(
        ((i % 2) - 0.5) * 0.4,
        0.88,
        (Math.floor(i / 2) - 0.5) * 0.4,
        0.26,
        0.12 - (i % 2) * 0.02,
        0.26,
        STOCK[i + 1],
      );
  }),
  brick_set_box: mk((f, v) => {
    void v;
    f.box(0, 0, 0, 1, 0.8, 1, T.red);
    f.box(0, 0.8, 0, 0.8, 0.2, 0.8, T.yellow);
    f.box(-0.18, 0.8, 0.1, 0.26, 0.2, 0.3, T.blue);
    f.box(0.18, 0.8, -0.1, 0.3, 0.2, 0.26, T.green);
  }),
  brick_set_box_big: mk((f) => {
    f.box(0, 0, 0, 1, 0.78, 1, T.blue);
    f.box(0, 0.78, 0, 0.84, 0.22, 0.84, T.orange);
    f.box(-0.2, 0.78, 0.15, 0.24, 0.22, 0.24, T.red);
    f.box(0.2, 0.78, -0.12, 0.3, 0.22, 0.28, T.yellow);
    f.box(0, 0.78, -0.3, 0.2, 0.22, 0.14, T.green);
  }),
  brick_bin: mk((f) => {
    openCrate(f, T.yellow, T.dark);
    for (let i = 0; i < 9; i++)
      f.box(
        ((i % 3) - 1) * 0.27,
        0.46 + (i % 3) * 0.1,
        (Math.floor(i / 3) - 1) * 0.27,
        0.22,
        0.54 - (i % 3) * 0.1,
        0.22,
        STOCK[i % 8],
      );
  }),
  brick_baseplate_big: mk((f) => {
    f.box(0, 0, 0, 1, 0.4, 1, T.green);
    studs(f, 0.4, 5, 5, T.green, false, 0.84, 0.84, 0.18);
    f.box(-0.22, 0.4, -0.2, 0.34, 0.6, 0.3, T.red);
    f.box(0.2, 0.4, 0.2, 0.3, 0.45, 0.34, T.yellow);
    f.box(0.22, 0.4, -0.25, 0.2, 0.7, 0.2, T.blue);
  }),
  brick_car_small: mk((f) => {
    f.box(0, 0.18, 0, 1, 0.34, 0.9, T.red);
    f.box(-0.06, 0.52, 0, 0.5, 0.36, 0.78, T.sky);
    f.box(-0.06, 0.88, 0, 0.44, 0.12, 0.72, T.red);
    for (const x of [-0.32, 0.32])
      for (const z of [-1, 1]) wheel(f, x, 0.18, z * 0.42, 0.18, 0.12);
  }),
  brick_house_small: mk((f) => {
    for (let i = 0; i < 5; i++)
      f.box(
        0,
        i * 0.1,
        0,
        1 - (i % 2) * 0.02,
        0.1,
        1 - (i % 2) * 0.02,
        i % 2 ? T.brick : T.cream,
      );
    f.box(0, 0.5, 0, 0.98, 0.08, 0.98, T.white);
    f.m.gable(0, 0.58 * f.h, 0, f.w * 1.0, f.d * 1.0, 0.36 * f.h, T.blue);
    studs(f, 0.94, 6, 1, T.blue, false, 0.84, 0, 0.06);
    f.box(0.05, 0, 0.5 + 0.012 / f.d, 0.2, 0.34, 0.03, T.yellow);
  }),
  brick_dragon: mk((f) => {
    // a dragon built from bricks: feet, body, stepped tail, stepped neck, head, wings, back spikes
    for (const sx of [-0.12, 0.2])
      for (const sz of [-1, 1])
        f.box(sx, 0, sz * 0.17, 0.16, 0.1, 0.16, T.darkGreen);
    f.box(0.04, 0.08, 0, 0.56, 0.3, 0.44, T.green);
    f.box(0.04, 0.08, 0, 0.5, 0.05, 0.46, T.cream);
    f.box(-0.32, 0.12, 0, 0.2, 0.22, 0.3, T.green);
    f.box(-0.43, 0.14, 0, 0.14, 0.16, 0.2, T.green);
    f.box(-0.5, 0.16, 0, 0.1, 0.1, 0.12, T.darkGreen);
    f.box(0.3, 0.3, 0, 0.18, 0.34, 0.26, T.green);
    f.box(0.38, 0.55, 0, 0.18, 0.28, 0.24, T.green);
    f.box(0.42, 0.78, 0, 0.26, 0.2, 0.3, T.green);
    f.box(0.55, 0.8, 0, 0.1, 0.12, 0.2, T.darkGreen);
    for (const sz of [-1, 1]) {
      f.box(0.5, 0.88, sz * 0.16, 0.04, 0.05, 0.03, T.yellow);
      f.box(0.36, 0.96, sz * 0.08, 0.04, 0.04, 0.04, T.cream);
      f.box(0, 0.3, sz * 0.43, 0.34, 0.42, 0.05, T.red, { taper: 0.5 });
    }
    for (let i = 0; i < 4; i++)
      f.box(
        -0.15 + i * 0.14,
        0.38,
        0,
        0.06,
        0.1 + (i % 2) * 0.05,
        0.06,
        T.orange,
      );
  }),
  brick_car_big: mk((f) => {
    f.box(0, 0.18, 0, 1, 0.3, 0.9, T.yellow);
    f.box(-0.08, 0.48, 0, 0.5, 0.3, 0.76, T.glassDark);
    f.box(-0.08, 0.78, 0, 0.46, 0.22, 0.7, T.yellow);
    f.box(0.38, 0.48, 0, 0.2, 0.12, 0.84, T.orange);
    studs(f, 0.48, 6, 2, T.yellow, false, 0.8, 0.5, 0.1);
    for (const x of [-0.3, 0.32])
      for (const z of [-1, 1]) wheel(f, x, 0.18, z * 0.46, 0.18, 0.1);
  }),
  // ---------------------------------------------------------------- figures
  minifigure: mk((f) => {
    for (const sx of [-1, 1]) f.box(sx * 0.2, 0, 0, 0.36, 0.32, 0.8, T.navy);
    f.box(0, 0.32, 0, 0.84, 0.3, 0.8, T.white, { paint: true });
    for (const sx of [-1, 1])
      f.box(sx * 0.46, 0.34, 0, 0.12, 0.28, 0.5, T.white, { paint: true });
    f.cyl(0, 0.62, 0, 0.36, 0.34, 0.2, 8, T.yellow);
    f.box(0, 0.8, 0, 0.7, 0.14, 0.7, T.hair);
    f.cyl(0, 0.94, 0, 0.12, 0.1, 0.06, 6, T.hair);
  }),
  action_figure: mk((f) => {
    for (const sx of [-1, 1]) f.box(sx * 0.18, 0, 0, 0.3, 0.42, 0.6, T.navy);
    f.box(0, 0.42, 0, 0.7, 0.28, 0.7, T.red);
    for (const sx of [-1, 1]) f.box(sx * 0.42, 0.4, 0, 0.16, 0.3, 0.5, T.skin);
    f.box(0, 0.7, 0, 0.3, 0.22, 0.4, T.skin);
    f.box(0, 0.82, 0.0, 0.34, 0.18, 0.5, T.hair);
    f.box(0, 0.6, -0.4, 0.8, 0.4, 0.08, T.blue);
  }),
  blind_bag: mk((f) => {
    f.box(0, 0, 0, 1, 1, 1, T.purple, { paint: true });
    f.box(0, 0.88, 0.0, 0.9, 0.12, 0.8, T.gold);
    f.box(0, 0.35, 0.5 + 0.1, 0.5, 0.3, 0.2, T.white);
  }),
  dino_figure: mk((f) => {
    f.box(0, 0.12, 0, 0.7, 0.4, 0.7, T.green, { taper: 0.9 });
    f.box(-0.4, 0.14, 0, 0.3, 0.18, 0.3, T.darkGreen, { taper: 0.4 });
    f.box(0.3, 0.45, 0, 0.36, 0.55, 0.5, T.green);
    for (const z of [-1, 1])
      f.box(0.1, 0, z * 0.22, 0.2, 0.24, 0.2, T.darkGreen);
    f.box(0.38, 0.72, 0.26, 0.08, 0.08, 0.04, T.white);
  }),
  animal_figure: mk((f, v) => {
    const body = [T.white, T.rose, T.panda][v % 3];
    f.box(0, 0.25, 0, 0.8, 0.45, 0.6, body);
    f.box(0.4, 0.4, 0, 0.3, 0.6, 0.5, body);
    for (const x of [-0.3, 0.3])
      for (const z of [-1, 1]) f.box(x, 0, z * 0.2, 0.14, 0.26, 0.16, T.dark);
    if (v === 0) f.box(-0.1, 0.5, 0.33, 0.3, 0.2, 0.08, T.black);
    if (v === 1) f.box(0.55, 0.45, 0, 0.1, 0.1, 0.3, T.hotPink);
  }),
  figure_blister_pack: mk((f) => {
    const { m, w, d, h } = f;
    m.box(0, 0, -d * 0.2, w, h, d * 0.3, T.red, { bevel: w * 0.06 });
    const z = -d * 0.05 + 0.006;
    print(m, 0, h * 0.86, z, w * 0.84, h * 0.18, T.yellow);
    print(m, 0, h * 0.4, z, w * 0.84, h * 0.64, T.sky);
    // the figure stands proud of the card
    for (const sx of [-1, 1])
      m.box(
        sx * w * 0.09,
        h * 0.1,
        d * 0.2,
        w * 0.15,
        h * 0.22,
        d * 0.4,
        T.navy,
      );
    m.box(0, h * 0.32, d * 0.2, w * 0.42, h * 0.22, d * 0.45, T.green);
    m.ball(0, h * 0.63, d * 0.2, w * 0.17, h * 0.1, d * 0.3, T.skin, {
      seg: 7,
      rings: 4,
    });
  }),
  figure_display_case: mk((f) => {
    const { m, w, d, h } = f;
    m.box(0, 0, 0, w, h * 0.12, d, T.wood, { bevel: h * 0.03 });
    m.box(0, h * 0.12, -d * 0.4, w * 0.96, h * 0.82, d * 0.14, T.woodDark, {
      hard: true,
    });
    for (const sx of [-1, 1])
      m.box(
        sx * w * 0.47,
        h * 0.12,
        -d * 0.1,
        w * 0.05,
        h * 0.82,
        d * 0.7,
        T.gold,
      );
    m.box(0, h * 0.94, -d * 0.38, w, h * 0.06, d * 0.24, T.wood, {
      bevel: h * 0.02,
    });
    const kinds: Goods[] = ['robot', 'teddy', 'rocket'];
    // three terraced shelves
    for (let i = 0; i < 3; i++) {
      const y = h * (0.14 + i * 0.26);
      const front = d * (0.46 - i * 0.2);
      if (i)
        m.box(
          0,
          y - h * 0.025,
          front / 2 - d * 0.17,
          w * 0.89,
          h * 0.025,
          front + d * 0.34,
          T.light,
          {
            hard: true,
          },
        );
      for (let k = 0; k < 3; k++)
        goods(
          m,
          kinds[(i + k) % 3],
          (k - 1) * w * 0.29,
          y,
          front - d * 0.14,
          w * 0.22,
          h * 0.2,
          d * 0.22,
          STOCK[(i * 3 + k) % 8],
          i + k * 2,
        );
    }
  }),
  figure_shelf: mk((f) => shelf(f, 3, 'machines', T.woodDark, T.orange)),
  dino_figure_big: mk((f) => {
    f.box(0, 0.12, 0, 0.5, 0.38, 0.6, T.green);
    f.box(-0.38, 0.14, 0, 0.26, 0.16, 0.26, T.darkGreen, { taper: 0.4 });
    f.box(0.26, 0.42, 0, 0.3, 0.55, 0.42, T.green);
    f.box(0.4, 0.62, 0, 0.2, 0.3, 0.36, T.green);
    for (const z of [-1, 1])
      f.box(0.06, 0, z * 0.2, 0.18, 0.18, 0.2, T.darkGreen);
    for (let i = 0; i < 4; i++)
      f.box(
        -0.12 + i * 0.1,
        0.5,
        0,
        0.05,
        0.16 + (i % 2) * 0.1,
        0.07,
        T.orange,
      );
  }),
  figure_gondola: mk((f) => shelf(f, 4, 'machines', T.light, T.red, 1)),
  figure_pyramid: mk((f) => {
    f.box(0, 0, 0, 1, 0.3, 1, T.blue);
    f.box(0, 0.3, 0, 0.72, 0.3, 0.72, T.red);
    f.box(0, 0.6, 0, 0.44, 0.3, 0.44, T.yellow);
    f.box(0, 0.9, 0, 0.18, 0.1, 0.18, T.green);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.box(
        Math.cos(a) * 0.4,
        0.3,
        Math.sin(a) * 0.4,
        0.1,
        0.2 + (i % 2) * 0.06,
        0.1,
        STOCK[i],
      );
    }
  }),
  dino_diorama: mk((f) => {
    // sand base, a smoking volcano, a palm, a nest and a T-rex with a jaw full of teeth
    f.box(0, 0, 0, 1, 0.1, 1, T.sand);
    f.cyl(-0.3, 0.1, -0.25, 0.28, 0.1, 0.85, 8, T.cocoa);
    f.cyl(-0.3, 0.95, -0.25, 0.09, 0.09, 0.05, 8, T.orange, { glow: true });
    f.box(0.38, 0.1, -0.3, 0.04, 0.55, 0.06, T.cocoa);
    f.box(0.38, 0.64, -0.3, 0.2, 0.04, 0.06, T.leaf);
    f.box(0.38, 0.68, -0.3, 0.06, 0.04, 0.2, T.leaf);
    f.puff(-0.36, 0.1, 0.32, 0.1, 0.1, 0.1, T.cream);
    f.puff(-0.26, 0.1, 0.38, 0.08, 0.08, 0.08, T.cream);
    f.box(0.12, 0.26, 0.15, 0.3, 0.26, 0.22, T.green);
    f.box(-0.12, 0.28, 0.15, 0.22, 0.14, 0.14, T.green);
    f.box(-0.28, 0.3, 0.15, 0.16, 0.09, 0.09, T.darkGreen);
    for (const z of [0.07, 0.23])
      f.box(0.1, 0.1, z, 0.12, 0.16, 0.07, T.darkGreen);
    f.box(0.27, 0.46, 0.15, 0.12, 0.26, 0.14, T.green);
    f.box(0.34, 0.62, 0.15, 0.2, 0.16, 0.16, T.green);
    f.box(0.37, 0.6, 0.15, 0.14, 0.04, 0.12, T.darkGreen);
    f.box(0.47, 0.64, 0.15, 0.02, 0.04, 0.1, T.white);
    for (const sz of [-1, 1])
      f.box(0.38, 0.72, 0.15 + sz * 0.085, 0.03, 0.04, 0.02, T.black);
  }),
  // ---------------------------------------------------------------- small toys
  bouncy_ball: (m, _v, w) => {
    const r = w / 2;
    m.ball(0, r, 0, r, r, r, T.red, { paint: true, seg: 8, rings: 5 });
    if (m.lod === 1) return;
    // a white star on the crown
    for (let i = 0; i < 5; i++) {
      const at = (k: number, rr: number): Vec3 => {
        const a = (k / 10) * Math.PI * 2;
        return [Math.sin(a) * rr, r * 2 + 0.002, Math.cos(a) * rr];
      };
      const k = i * 2;
      m.tri(
        at(k - 1, r * 0.22),
        at(k, r * 0.55),
        at(k + 1, r * 0.22),
        T.white,
        [0, 1, 0],
      );
      m.tri(
        [0, r * 2 + 0.002, 0],
        at(k - 1, r * 0.22),
        at(k + 1, r * 0.22),
        T.white,
        [0, 1, 0],
      );
    }
  },
  alphabet_block: mk((f) => {
    f.box(0, 0, 0, 1, 1, 1, T.yellow);
    f.box(0, 0.3, 0.5 + 0.012 / f.d, 0.4, 0.4, 0.03, T.red);
    f.box(0.5 + 0.012 / f.w, 0.3, 0, 0.03, 0.4, 0.4, T.blue);
  }),
  rubber_duck: mk((f) => {
    f.puff(0, 0, 0, 0.9, 0.5, 1, T.yellow);
    f.puff(0.25, 0.42, 0, 0.5, 0.58, 0.56, T.yellow);
    f.box(0.4, 0.58, 0, 0.2, 0.1, 0.3, T.orange);
    f.box(0.38, 0.74, 0.3 + 0.01 / f.d, 0.08, 0.1, 0.04, T.black);
    f.box(-0.45, 0.2, 0, 0.1, 0.2, 0.4, T.yellow, { taper: 0.6 });
  }),
  packing_peanuts: (m, _v, w, d, h) =>
    m.fitted(w, d, h, (m) => {
      const r = h * 0.28;
      for (let i = 0; i < (m.lod === 0 ? 9 : 5); i++) {
        const a = i * 2.4;
        const k = 0.34 * Math.sqrt(i / 8);
        const x = Math.cos(a) * k * w;
        const z = Math.sin(a) * k * d;
        const lift = i < 3 ? h - r * 2 : i < 5 ? (h - r * 2) * 0.5 : 0;
        const y = r + lift + i * 0.007;
        const dx = Math.cos(i * 1.9) * w * 0.1;
        const dz = Math.sin(i * 1.9) * d * 0.1;
        m.capsule(
          [x - dx, y, z - dz],
          [x + dx, y, z + dz],
          r,
          i % 3 ? T.white : 0xf6ecd4,
          { seg: 6, mat: 'matte' },
        );
      }
    }),
  confetti_pile: mk((f) => {
    // loose paper squares and curls
    for (let i = 0; i < (f.m.lod === 0 ? 16 : 7); i++) {
      const a = i * 2.4;
      const r = 0.42 * Math.sqrt((i + 0.5) / 16);
      f.at(
        Math.cos(a) * r,
        (i % 4) * 0.2,
        Math.sin(a) * r,
        () =>
          f.m.box(0, 0, 0, 0.15 * f.w, 0.28 * f.h, 0.085 * f.d, STOCK[i % 8], {
            hard: true,
          }),
        i * 1.7,
      );
    }
    for (const sx of [-1, 1])
      f.box(sx * 0.44, 0, sx * 0.1, 0.1, 1, 0.1, T.gold, { hard: true });
    for (const sz of [-1, 1])
      f.box(sz * 0.05, 0, sz * 0.44, 0.1, 0.7, 0.1, T.pink, { hard: true });
  }),
  balloon_bunch: mk((f) => {
    f.box(0, 0, 0, 0.3, 0.1, 0.3, T.dark);
    f.box(0, 0.1, 0, 0.04, 0.4, 0.04, T.light);
    const pos: [number, number, number][] = [
      [-0.25, 0.5, 0],
      [0.25, 0.52, 0.05],
      [0, 0.62, -0.2],
      [0.02, 0.5, 0.25],
    ];
    pos.forEach(([x, y, z], i) =>
      f.puff(
        x,
        y,
        z,
        0.42,
        0.45 - (i === 2 ? 0.07 : 0),
        0.42,
        i === 0 ? T.red : STOCK[i * 2],
        i === 0,
      ),
    );
  }),
  candy_jar: mk((f) => {
    f.cyl(0, 0, 0, 0.5, 0.5, 0.5, 8, T.glass);
    f.cyl(0, 0.5, 0, 0.5, 0.5, 0.05, 8, T.red, { caps: false });
    for (let i = 0; i < 7; i++)
      f.box(
        ((i % 3) - 1) * 0.24,
        0.5 + (i % 3) * 0.08,
        (Math.floor(i / 3) - 0.8) * 0.34,
        0.22,
        0.34 - (i % 3) * 0.08,
        0.22,
        STOCK[i],
      );
    f.cyl(0, 0.92, 0.0, 0.2, 0.2, 0.08, 8, T.red);
  }),
  gumball_machine: mk((f) => {
    f.box(0, 0, 0, 0.8, 0.3, 0.8, T.red);
    f.box(0.02, 0.3, 0.1, 0.4, 0.18, 0.62, T.dark);
    f.cyl(0, 0.48, 0, 0.5, 0.5, 0.12, 8, T.red, { caps: false });
    for (let i = 0; i < 9; i++)
      f.puff(
        ((i % 3) - 1) * 0.28,
        0.5 + (i % 2) * 0.1,
        (Math.floor(i / 3) - 1) * 0.28,
        0.26,
        0.32 - (i % 2) * 0.06,
        0.26,
        STOCK[i % 8],
      );
    f.cyl(0, 0.9, 0, 0.14, 0.12, 0.1, 8, T.red);
  }),
  toy_basket: mk((f) => {
    const { m, w, d, h } = f;
    const full = m.lod === 0;
    // a woven basket with two painted bands, full of toys
    const wall = (at: number, k: number, hh: number) => ({
      at,
      w: w * k,
      h: d * k,
      round: hh,
    });
    m.loft([wall(0, 0.82, 0.35), wall(h * 0.45, 0.97, 0.35)], 0xc8904e, {
      axis: 'y',
      seg: 14,
    });
    m.loft([wall(h * 0.38, 0.99, 0.35), wall(h * 0.47, 1, 0.35)], T.red, {
      axis: 'y',
      seg: 14,
      caps: false,
    });
    if (full)
      for (let i = -2; i <= 2; i++)
        print(m, i * w * 0.16, h * 0.2, d * 0.462, w * 0.05, h * 0.3, 0xa9743a);
    // handle arching over
    const arch = Array.from({ length: 9 }, (_, i): Vec3 => {
      const a = (i / 8) * Math.PI;
      return [
        -Math.cos(a) * w * 0.45,
        h * 0.44 + Math.sin(a) * h * 0.53,
        -d * 0.12,
      ];
    });
    tube(
      m,
      arch,
      arch.map(() => h * 0.035),
      0x9c6a34,
      6,
    );
    const top = h * 0.45;
    ell(
      m,
      w * 0.22,
      top + h * 0.1,
      -d * 0.1,
      h * 0.22,
      h * 0.22,
      h * 0.22,
      T.blue,
      {
        seg: 8,
        rings: 5,
        mat: 'plastic',
      },
    );
    goods(
      m,
      'teddy',
      -w * 0.18,
      top - h * 0.1,
      0,
      w * 0.34,
      h * 0.55,
      d * 0.3,
      T.brown,
      0,
    );
    f.at(
      0.14,
      0.45,
      0.2,
      () => m.box(0, 0, 0, h * 0.26, h * 0.26, h * 0.26, T.yellow),
      0.5,
    );
  }),
  price_standee: mk((f) => {
    const { m, w, d, h } = f;
    const full = m.lod === 0;
    m.cyl(0, 0, 0, w * 0.34, w * 0.3, h * 0.05, 10, T.steelDark);
    m.cyl(0, h * 0.05, -d * 0.2, w * 0.045, w * 0.045, h * 0.55, 6, T.chrome);
    // a round sale sign with a burst
    const y = h - w * 0.5;
    const z = -d * 0.2;
    m.cyl(0, y, z, w * 0.5, w * 0.5, d * 0.16, 14, T.red, { axis: 'z' });
    const front = z + d * 0.08 + 0.008;
    dot(m, 0, y, front, w * 0.38, T.yellow, full ? 14 : 8);
    if (!full) return;
    dot(m, -w * 0.13, y + w * 0.12, front + 0.006, w * 0.09, T.red, 8);
    dot(m, w * 0.13, y - w * 0.12, front + 0.006, w * 0.09, T.red, 8);
    f.at(0, y / h, (front + 0.006) / d, () =>
      m.quad(
        [-w * 0.2, -w * 0.24, 0],
        [-w * 0.12, -w * 0.24, 0],
        [w * 0.2, w * 0.24, 0],
        [w * 0.12, w * 0.24, 0],
        T.red,
        [0, 0, 1],
      ),
    );
  }),
  spinner_rack: mk((f) => {
    const { m, w, h } = f;
    m.cyl(0, 0, 0, w * 0.45, w * 0.4, h * 0.05, 12, T.dark);
    m.cyl(0, h * 0.05, 0, w * 0.05, w * 0.05, h * 0.84, 6, T.chrome);
    // hoops hung with charms in every colour
    for (let i = 0; i < 3; i++) {
      const y = h * (0.28 + i * 0.24);
      const r = w * (0.42 - i * 0.05);
      if (m.lod === 0)
        m.cyl(0, y + h * 0.1, 0, r, r, h * 0.016, 12, T.chrome, { hard: true });
      const n = m.lod === 0 ? 9 : 3;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + i * 0.4;
        m.xf(
          Math.sin(a) * r,
          y,
          Math.cos(a) * r,
          () => {
            m.box(
              0,
              -h * 0.03,
              0,
              w * 0.15,
              h * 0.11,
              w * 0.06,
              STOCK[(k + i * 3) % 8],
              {
                hard: true,
              },
            );
            if (m.lod === 0)
              dot(m, 0, h * 0.025, w * 0.03 + 0.007, w * 0.045, T.white, 6);
          },
          a,
        );
      }
    }
    m.box(0, h * 0.9, 0, w, h * 0.012, w * 0.08, T.chrome, { hard: true });
    m.ball(0, h * 0.95, 0, w * 0.13, h * 0.05, w * 0.13, T.red, {
      seg: 8,
      rings: 4,
    });
  }),
  mascot_standee: mk((f) => {
    f.box(0, 0, 0, 0.9, 0.05, 0.7, T.dark);
    f.box(0, 0.05, 0, 0.7, 0.6, 0.12, T.brown);
    f.box(0, 0.62, 0, 0.8, 0.38, 0.1, T.brown);
    for (const sx of [-1, 1]) f.box(sx * 0.36, 0.9, 0, 0.26, 0.1, 0.1, T.cocoa);
    for (const sx of [-1, 1])
      f.box(sx * 0.2, 0.74, 0.1, 0.1, 0.08, 0.03, T.black);
    f.box(0, 0.64, 0.1, 0.3, 0.12, 0.03, T.tan);
  }),
  // ---------------------------------------------------------------- games
  puzzle_piece: mk((f) => {
    f.box(-0.05, 0, -0.05, 0.7, 1, 0.7, T.blue);
    f.box(0.35, 0, 0, 0.3, 1, 0.3, T.blue);
    f.box(-0.05, 0, 0.35, 0.3, 0.9, 0.3, T.blue);
    f.box(-0.42, 0, -0.1, 0.16, 0.8, 0.26, T.blue);
  }),
  spinning_top: mk((f) => {
    f.cyl(0, 0, 0, 0.04, 0.4, 0.3, 8, T.red);
    f.cyl(0, 0.3, 0, 0.5, 0.5, 0.3, 8, T.yellow);
    f.cyl(0, 0.6, 0, 0.3, 0.1, 0.4, 8, T.blue);
  }),
  jack_in_box: mk((f) => {
    f.box(0, 0, 0, 1, 0.6, 1, T.red);
    f.box(0, 0.6, 0, 0.9, 0.05, 0.9, T.yellow);
    f.box(0, 0.65, 0, 0.1, 0.2, 0.1, T.steel);
    f.puff(0, 0.8, 0, 0.5, 0.2, 0.5, T.yellow);
    f.box(0.0, 0.62, 0.5 + 0.012 / f.d, 0.5, 0.3, 0.03, T.blue);
  }),
  puzzle_box: mk((f) => {
    f.box(0, 0, 0, 1, 0.82, 1, T.blue);
    f.box(-0.2, 0.82, -0.1, 0.4, 0.18, 0.5, T.red);
    f.box(0.22, 0.82, 0.1, 0.4, 0.18, 0.5, T.yellow);
    f.box(0, 0.82, 0.38, 0.5, 0.18, 0.16, T.green);
  }),
  board_game_box: mk((f) => {
    f.box(0, 0, 0, 1, 0.84, 1, T.green);
    f.box(0, 0.84, 0, 0.82, 0.16, 0.84, T.yellow);
    f.box(0.1, 0.84, 0.0, 0.3, 0.16, 0.3, T.red);
  }),
  board_game_stack: mk((f) => {
    const cols = [T.red, T.blue, T.green, T.yellow, T.purple];
    cols.forEach((c, i) =>
      f.box(
        (i % 2) * 0.04,
        i * 0.2,
        0,
        1 - i * 0.05,
        0.19,
        1 - i * 0.07 + (i % 2) * 0.03,
        c,
      ),
    );
  }),
  arcade_cabinet: mk((f) => {
    f.box(0, 0, 0, 1, 0.36, 1, T.navy);
    f.box(0, 0.36, -0.08, 0.96, 0.58, 0.8, T.navy);
    f.box(0, 0.5, 0.3, 0.7, 0.3, 0.1, 0x57d3ff, { glow: true });
    f.box(0, 0.36, 0.34, 0.8, 0.08, 0.34, T.dark);
    f.box(-0.12, 0.44, 0.38, 0.1, 0.05, 0.1, T.red);
    f.box(0.14, 0.44, 0.38, 0.1, 0.05, 0.1, T.yellow);
    f.box(0, 0.94, -0.1, 0.9, 0.06, 0.7, T.pink);
  }),
  giant_dice: mk((f) => {
    f.box(0, 0, 0, 1, 1, 1, T.white);
    for (const [x, z] of [
      [-0.25, -0.25],
      [0.25, 0.25],
      [0, 0],
      [-0.25, 0.25],
      [0.25, -0.25],
    ])
      f.box(x, 1, z, 0.16, 0.01, 0.16, T.red);
    for (const y of [0.25, 0.65])
      f.box(0.25, y, 0.5 + 0.012 / f.d, 0.16, 0.16, 0.03, T.black);
  }),
  chess_table: mk((f) => {
    f.box(0, 0.7, 0, 1, 0.1, 1, T.woodDark);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        f.box(sx * 0.42, 0, sz * 0.42, 0.1, 0.7, 0.1, T.woodDark);
    f.box(0, 0.8, 0, 0.9, 0.01, 0.9, T.cream);
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 6; j++)
        if ((i + j) % 2 === 0)
          f.box(
            -0.375 + i * 0.15,
            0.81,
            -0.375 + j * 0.15,
            0.15,
            0.01,
            0.15,
            T.black,
          );
    // pieces: a white and a black side, pawns plus a tall king each
    for (const [x, z, c, h] of [
      [-0.3, 0.3, T.white, 0.12],
      [-0.15, 0.3, T.white, 0.12],
      [0, 0.3, T.white, 0.12],
      [0.15, 0.3, T.white, 0.12],
      [-0.075, 0.375, T.white, 0.18],
      [-0.3, -0.3, T.black, 0.12],
      [-0.15, -0.3, T.black, 0.12],
      [0.15, -0.3, T.black, 0.12],
      [0.075, -0.375, T.black, 0.18],
    ] as const)
      f.cyl(x, 0.82, z, 0.035, 0.028, h, 6, c);
  }),
  claw_machine: mk((f) => {
    const { m, w, d, h } = f;
    m.box(0, 0, 0, w, h * 0.34, d, T.purple, { bevel: w * 0.07 });
    m.box(0, h * 0.34, -d * 0.43, w * 0.88, h * 0.5, d * 0.08, 0xcfeaf7, {
      hard: true,
    });
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        m.box(
          sx * w * 0.45,
          h * 0.34,
          sz * d * 0.45,
          w * 0.08,
          h * 0.5,
          d * 0.08,
          T.pink,
        );
    // the lit crown: four beams round an open top, so the prizes show from above
    for (const sz of [-1, 1])
      m.box(0, h * 0.84, sz * d * 0.43, w, h * 0.13, d * 0.14, T.pink, {
        bevel: h * 0.025,
      });
    for (const sx of [-1, 1])
      m.box(sx * w * 0.43, h * 0.84, 0, w * 0.14, h * 0.13, d * 0.71, T.pink, {
        bevel: h * 0.025,
      });
    for (let i = -2; m.lod === 0 && i <= 2; i++) {
      dot(m, i * w * 0.17, h * 0.905, d * 0.5 + 0.008, h * 0.026, T.yellow, 8);
      dot(m, i * w * 0.17, h * 0.979, d * 0.43, w * 0.05, T.yellow, 8, true);
    }
    // prizes
    const kinds = ['bear', 'bunny', 'panda', 'bear', 'bunny'] as const;
    const fur = [T.brown, T.pink, T.panda, T.sky, T.gray];
    for (let i = 0; i < 3; i++)
      miniPlush(
        m,
        (i - 1) * w * 0.26,
        h * 0.34,
        i === 1 ? d * 0.14 : -d * 0.12,
        h * 0.25,
        fur[i],
        kinds[i],
        (i - 1) * 0.3,
      );
    // gantry and three-finger claw
    m.box(0, h * 0.86, 0, w * 0.74, h * 0.03, d * 0.05, T.chrome, {
      hard: true,
    });
    m.box(w * 0.08, h * 0.66, 0, w * 0.03, h * 0.2, d * 0.03, T.chrome, {
      hard: true,
    });
    for (let i = 0; m.lod === 0 && i < 3; i++)
      f.at(
        0.08,
        0.66,
        0,
        () =>
          m.capsule(
            [w * 0.03, 0, 0],
            [w * 0.12, -h * 0.06, 0],
            w * 0.018,
            T.chrome,
            {
              seg: 6,
            },
          ),
        (i / 3) * Math.PI * 2,
      );
    // coin desk
    m.box(0, h * 0.2, d * 0.5, w * 0.6, h * 0.08, d * 0.16, T.yellow, {
      bevel: h * 0.02,
    });
    m.cyl(
      -w * 0.14,
      h * 0.28,
      d * 0.52,
      w * 0.03,
      w * 0.03,
      h * 0.075,
      6,
      T.chrome,
    );
    m.ball(
      -w * 0.14,
      h * 0.35,
      d * 0.52,
      w * 0.055,
      w * 0.055,
      w * 0.055,
      T.red,
      {
        seg: 7,
        rings: 4,
      },
    );
    dot(m, w * 0.14, h * 0.28 + 0.008, d * 0.52, w * 0.05, T.green, 8, true);
  }),
  pinball_machine: mk((f) => {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        f.box(sx * 0.42, 0, sz * 0.4, 0.12, 0.4, 0.12, T.steel);
    f.box(0, 0.4, 0, 1, 0.24, 1, T.red);
    f.box(0, 0.64, 0.1, 0.9, 0.04, 0.7, T.sky);
    f.box(0, 0.64, -0.5 + 0.1, 0.98, 0.36, 0.2, T.navy, { taper: 0.9 });
    f.box(0, 0.8, -0.38, 0.7, 0.14, 0.04, T.yellow, { glow: true });
    f.box(0, 0.68, 0.0, 0.14, 0.04, 0.14, T.white, { glow: true });
  }),
  foosball_table: mk((f) => {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        f.box(sx * 0.44, 0, sz * 0.4, 0.1, 0.4, 0.14, T.dark);
    f.box(0, 0.4, 0, 1, 0.5, 0.96, T.woodDark);
    f.box(0, 0.9, 0, 0.9, 0.04, 0.84, T.green);
    for (const x of [-0.3, 0, 0.3]) {
      f.box(x, 0.94, 0, 0.03, 0.04, 1.0, T.steel);
      for (const z of [-0.25, 0.25])
        f.box(x, 0.8, z, 0.06, 0.2, 0.1, x < 0 ? T.red : T.blue);
    }
  }),
  floor_puzzle_mat: mk((f) => {
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++)
        f.box(
          -0.375 + i * 0.25,
          0,
          -0.333 + j * 0.333,
          0.24,
          1,
          0.32,
          STOCK[(i + j * 2) % 8],
        );
  }),
  air_hockey_table: mk((f) => {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        f.box(sx * 0.44, 0, sz * 0.38, 0.1, 0.5, 0.14, T.steel);
    f.box(0, 0.5, 0, 1, 0.34, 0.96, T.navy);
    f.box(0, 0.84, 0, 0.88, 0.04, 0.8, T.sky);
    f.box(0, 0.88, 0, 0.02, 0.08, 0.8, T.white);
    f.box(-0.3, 0.88, 0.1, 0.1, 0.12, 0.1, T.red);
    f.box(0.3, 0.88, -0.1, 0.1, 0.12, 0.1, T.yellow);
  }),
  game_shelf: mk((f) => shelf(f, 4, 'games', T.woodDark, T.navy)),
  ball_pit: mk((f) => {
    f.box(0, 0, 0, 1, 0.44, 1, T.blue);
    f.box(0, 0.1, 0, 0.9, 0.5, 0.9, T.sky);
    for (let i = 0; i < 16; i++) {
      const x = ((i % 4) - 1.5) * 0.22;
      const z = (Math.floor(i / 4) - 1.5) * 0.22;
      f.puff(
        x,
        0.5 + ((i * 7) % 3) * 0.1,
        z,
        0.2,
        0.5 - ((i * 7) % 3) * 0.1,
        0.2,
        STOCK[i % 8],
      );
    }
    f.box(0, 0.94, 0.48, 0.3, 0.06, 0.04, T.yellow);
  }),
  giant_board_game: mk((f) => {
    f.box(0, 0, 0, 1, 0.6, 1, T.white);
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 6; j++)
        if ((i + j) % 2 === 0)
          f.box(
            -0.4167 + i * 0.1667,
            0.6,
            -0.4167 + j * 0.1667,
            0.16,
            0.4,
            0.16,
            STOCK[(i * 3 + j) % 8],
          );
  }),
  // ---------------------------------------------------------------- dolls
  doll_fashion: mk((f) => {
    f.box(0, 0, 0, 0.7, 0.05, 0.7, T.dark);
    f.box(0, 0.05, 0, 0.18, 0.4, 0.2, T.skin);
    f.box(0, 0.3, 0, 0.7, 0.4, 0.6, T.hotPink, { paint: true, taper: 0.5 });
    f.box(0, 0.6, 0, 0.3, 0.14, 0.26, T.hotPink, { paint: true });
    f.box(0, 0.74, 0, 0.3, 0.14, 0.3, T.skin);
    f.box(0, 0.84, -0.05, 0.4, 0.16, 0.4, T.gold);
    for (const sx of [-1, 1])
      f.box(sx * 0.42, 0.55, 0, 0.1, 0.22, 0.14, T.skin);
  }),
  baby_doll: mk((f) => {
    f.puff(0, 0, 0, 0.8, 0.5, 0.6, T.rose);
    f.puff(0, 0.42, 0.05, 0.6, 0.58, 0.7, T.skin);
    f.box(0, 0.5, 0.4, 0.4, 0.1, 0.03, T.black);
    for (const sx of [-1, 1]) f.box(sx * 0.5, 0.3, 0, 0.1, 0.2, 0.2, T.skin);
  }),
  doll_stroller: mk((f) => {
    f.box(0, 0.3, 0, 0.9, 0.3, 0.7, T.pink);
    f.box(-0.3, 0.6, 0, 0.4, 0.3, 0.7, T.hotPink, { taper: 0.8 });
    f.box(-0.46, 0.6, 0, 0.04, 0.4, 0.8, T.steel);
    f.box(0.45, 0.6, 0.0, 0.1, 0.02, 0.8, T.steel);
    for (const x of [-0.38, 0.38])
      for (const z of [-1, 1]) wheel(f, x, 0.14, z * 0.4, 0.14, 0.08);
  }),
  tea_party_table: mk((f) => {
    f.cyl(0, 0.62, 0, 0.5, 0.5, 0.08, 8, T.pink);
    f.cyl(0, 0, 0, 0.12, 0.2, 0.62, 6, T.white);
    for (const a of [0, 1, 2, 3]) {
      const x = Math.cos(a * 1.57) * 0.34;
      const z = Math.sin(a * 1.57) * 0.34;
      f.box(x, 0.7, z, 0.14, 0.12, 0.14, T.white);
    }
    f.box(0, 0.7, 0, 0.2, 0.3, 0.2, T.hotPink);
    for (const sx of [-1, 1]) f.box(sx * 0.48, 0, 0, 0.12, 0.5, 0.12, T.pink);
  }),
  dollhouse_small: mk((f) => {
    f.box(0, 0, -0.44, 1, 0.58, 0.1, T.cream);
    for (const sx of [-1, 1]) f.box(sx * 0.46, 0, 0, 0.08, 0.58, 1, T.rose);
    f.box(0, 0, 0, 0.84, 0.05, 0.9, T.wood);
    f.m.gable(0, 0.58 * f.h, 0, f.w, f.d, 0.42 * f.h, T.hotPink);
    f.box(-0.2, 0.05, -0.2, 0.3, 0.18, 0.2, T.blue);
    f.box(0.2, 0.05, -0.1, 0.24, 0.26, 0.2, T.green);
    f.box(0, 0.05, 0.5 + 0.01 / f.d, 0.2, 0.3, 0.03, T.yellow);
  }),
  toy_kitchen: mk((f) => {
    f.box(0, 0, 0, 1, 0.5, 0.9, T.teal);
    f.box(0, 0.5, 0, 1.0, 0.04, 0.92, T.white);
    f.box(0, 0.54, -0.4, 1, 0.46, 0.12, T.teal);
    f.box(-0.2, 0.54, 0.0, 0.3, 0.1, 0.3, T.steel);
    f.box(0.2, 0.3, 0.46, 0.4, 0.16, 0.03, T.dark);
    f.box(0, 0.74, -0.34 + 0.02, 0.3, 0.2, 0.03, T.yellow);
    f.box(0.3, 0.54, -0.1, 0.16, 0.12, 0.16, T.red);
  }),
  play_tent: mk((f) => {
    f.box(0, 0, 0, 1, 0.5, 1, T.red, { paint: true, taper: 0.8 });
    f.box(0, 0.5, 0, 0.8, 0.46, 0.8, T.red, { paint: true, taper: 0.1 });
    f.box(0, 0.0, 0.4 + 0.1, 0.3, 0.5, 0.1, T.dark);
    f.box(0, 0.96, 0, 0.04, 0.04, 0.04, T.yellow);
  }),
  dollhouse_large: mk((f) => {
    f.box(0, 0, -0.44, 1, 0.6, 0.1, T.cream);
    for (const sx of [-1, 1]) f.box(sx * 0.46, 0, 0, 0.08, 0.6, 1, T.rose);
    f.box(0, 0.3, 0, 0.84, 0.05, 0.9, T.wood);
    f.box(0, 0, 0, 0.84, 0.05, 0.9, T.wood);
    f.m.gable(0, 0.6 * f.h, 0, f.w, f.d, 0.4 * f.h, T.purple);
    for (const [x, y] of [
      [-0.22, 0.05],
      [0.2, 0.05],
      [-0.2, 0.36],
      [0.22, 0.36],
    ])
      f.box(
        x,
        y,
        -0.2,
        0.26,
        0.12,
        0.2,
        STOCK[(((x + 1) * 10 + y * 5) % 8) | 0],
      );
    f.box(0.0, 0, 0.5 + 0.01 / f.d, 0.2, 0.26, 0.03, T.yellow);
  }),
  toy_castle: mk((f) => castle(f, T.stone, T.red, 1)),
  playhouse_cottage: mk((f) => {
    house(f, T.cream, T.red, T.blue);
    f.box(0.38, 0.5, 0.0, 0.1, 0.3, 0.1, T.brick);
    f.box(0, 0, 0.5 + 0.12, 0.7, 0.04, 0.2, T.wood);
  }),
  dollhouse_mansion: mk((f) => {
    f.box(0, 0, -0.44, 1, 0.64, 0.1, T.cream);
    for (const sx of [-1, 1]) f.box(sx * 0.46, 0, 0, 0.08, 0.64, 1, T.rose);
    for (const y of [0, 0.3]) f.box(0, y, 0, 0.84, 0.05, 0.9, T.wood);
    f.m.gable(0, 0.64 * f.h, 0, f.w, f.d * 0.8, 0.36 * f.h, T.navy);
    for (const sx of [-1, 1])
      f.box(sx * 0.3, 0.64, 0.4, 0.22, 0.2, 0.2, T.cream);
    for (const x of [-0.25, 0.1, 0.3])
      f.box(x, 0.05, -0.2, 0.2, 0.16, 0.2, STOCK[x > 0 ? 2 : 5]);
    f.box(0, 0, 0.5 - 0.01, 0.3, 0.3, 0.03, T.gold);
  }),
  play_castle_big: mk((f) => castle(f, T.sand, T.blue, 2)),
  // ---------------------------------------------------------------- store fixtures
  cardboard_box: mk((f) => {
    parcel(f.m, 0, 0, 0, f.w, f.h * 0.86, f.d, T.cardboard);
    // one flap stands open
    f.at(
      0,
      0.86,
      -0.5,
      () =>
        f.m.box(
          0,
          0,
          0.05 * f.d,
          f.w * 0.9,
          0.05 * f.h,
          f.d * 0.14,
          T.cardboardDark,
          {
            hard: true,
          },
        ),
      0,
      -1.1,
    );
    goods(
      f.m,
      'ball',
      0.2 * f.w,
      f.h * 0.7,
      0,
      f.w * 0.3,
      f.h * 0.3,
      f.d * 0.3,
      T.red,
      0,
    );
  }),
  hand_truck: mk((f) => {
    f.box(0, 0.1, 0.3, 0.9, 0.04, 0.4, T.steel);
    f.box(0, 0.14, -0.4, 0.9, 0.86, 0.08, T.blue);
    for (const sx of [-1, 1])
      f.box(sx * 0.4, 0.14, -0.38, 0.06, 0.86, 0.06, T.steel);
    wheel(f, 0, 0.1, 0.0, 0.1, 0.6, T.rubber, T.steel);
  }),
  shopping_cart_toys: mk((f) => {
    const { m, w, d, h } = f;
    const full = m.lod === 0;
    const wire = (a: Vec3, b: Vec3, r = h * 0.022) =>
      full
        ? tube(m, [a, b], [r, r], T.chrome, 5)
        : m.box(
            (a[0] + b[0]) / 2,
            Math.min(a[1], b[1]),
            (a[2] + b[2]) / 2,
            Math.abs(a[0] - b[0]) + r * 2,
            Math.abs(a[1] - b[1]) + r * 2,
            Math.abs(a[2] - b[2]) + r * 2,
            T.chrome,
            { hard: true },
          );
    const [y0, y1] = [h * 0.36, h * 0.74];
    m.box(0, y0 - h * 0.03, 0, w * 0.84, h * 0.05, d * 0.74, T.steel, {
      hard: true,
    });
    for (const sz of [-1, 1]) {
      wire(
        [-w * 0.46, y1, sz * d * 0.44],
        [w * 0.46, y1, sz * d * 0.44],
        h * 0.035,
      );
      for (let i = 0; full && i < 4; i++) {
        const x = -w * 0.4 + (i / 3) * w * 0.8;
        wire([x, y0, sz * d * 0.38], [x * 1.12, y1, sz * d * 0.44]);
      }
      wire(
        [-w * 0.34, h * 0.12, sz * d * 0.36],
        [-w * 0.34, y0, sz * d * 0.36],
      );
      wire([w * 0.34, h * 0.12, sz * d * 0.36], [w * 0.34, y0, sz * d * 0.36]);
      for (const sx of [-1, 1]) {
        if (!full)
          m.box(
            sx * w * 0.36,
            0,
            sz * d * 0.4,
            h * 0.14,
            h * 0.16,
            d * 0.12,
            T.dark,
            { hard: true },
          );
        else
          m.cyl(
            sx * w * 0.36,
            h * 0.08,
            sz * d * 0.4,
            h * 0.08,
            h * 0.08,
            d * 0.12,
            9,
            T.dark,
            {
              axis: 'z',
            },
          );
      }
    }
    for (const sx of [-1, 1])
      wire(
        [sx * w * 0.46, y1, -d * 0.44],
        [sx * w * 0.46, y1, d * 0.44],
        h * 0.035,
      );
    // red push handle
    for (const sz of [-1, 1])
      wire([-w * 0.46, y1, sz * d * 0.4], [-w * 0.48, h * 0.96, sz * d * 0.4]);
    m.capsule(
      [-w * 0.48, h * 0.96, -d * 0.44],
      [-w * 0.48, h * 0.96, d * 0.44],
      h * 0.04,
      T.red,
      {
        seg: 6,
      },
    );
    // the haul
    goods(
      m,
      'teddy',
      -w * 0.2,
      y0,
      -d * 0.02,
      w * 0.34,
      h * 0.62,
      d * 0.4,
      T.brown,
      0,
    );
    goods(
      m,
      'box',
      w * 0.2,
      y0,
      -d * 0.1,
      w * 0.3,
      h * 0.5,
      d * 0.34,
      T.blue,
      1,
    );
    ell(
      m,
      w * 0.14,
      y0 + h * 0.16,
      d * 0.2,
      h * 0.16,
      h * 0.16,
      h * 0.16,
      T.red,
      {
        seg: 8,
        rings: 5,
        mat: 'plastic',
      },
    );
  }),
  box_stack: mk((f) => {
    const { m, w, d, h } = f;
    parcel(m, 0, 0, 0, w, h * 0.38, d, T.cardboard);
    f.at(
      0.03,
      0.38,
      0.02,
      () => parcel(m, 0, 0, 0, w * 0.84, h * 0.34, d * 0.84, T.cardboardDark),
      0.18,
    );
    f.at(
      -0.04,
      0.72,
      -0.03,
      () => parcel(m, 0, 0, 0, w * 0.68, h * 0.28, d * 0.66, T.cardboard),
      -0.22,
    );
  }),
  pallet_boxes: mk((f) => {
    const { m, w, d, h } = f;
    for (let i = -2; i <= 2; i++)
      f.box(0, 0.08, i * 0.215, 1, 0.05, 0.14, T.wood, { hard: true });
    for (const sx of [-1, 0, 1])
      f.box(sx * 0.42, 0, 0, 0.12, 0.08, 0.96, T.woodDark, { hard: true });
    for (const sx of [-1, 1])
      parcel(
        m,
        sx * w * 0.245,
        h * 0.13,
        0,
        w * 0.47,
        h * 0.5,
        d * 0.92,
        sx > 0 ? T.cardboard : T.cardboardDark,
      );
    f.at(
      0.02,
      0.63,
      0,
      () => parcel(m, 0, 0, 0, w * 0.7, h * 0.37, d * 0.7, T.cardboard),
      0.15,
    );
  }),
  end_cap_display: mk((f) => shelf(f, 3, 'mixed', T.red, T.yellow)),
  display_table: mk((f) => {
    const { m, w, d, h } = f;
    const top = h * 0.52;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        m.box(
          sx * w * 0.4,
          0,
          sz * d * 0.4,
          w * 0.07,
          top,
          d * 0.08,
          T.woodDark,
          { hard: true },
        );
    // cloth with a scalloped hem
    m.box(0, top * 0.55, 0, w * 0.97, top * 0.45, d * 0.97, T.red, {
      bevel: h * 0.03,
    });
    m.box(0, top, 0, w, h * 0.07, d, T.white, { bevel: h * 0.025 });
    if (m.lod === 0)
      for (let i = 0; i < 7; i++)
        dot(
          m,
          (i - 3) * w * 0.135,
          top * 0.55,
          d * 0.485 + 0.008,
          w * 0.06,
          T.red,
          8,
        );
    const y = top + h * 0.07;
    goods(m, 'teddy', 0, y, -d * 0.12, w * 0.3, h - y, d * 0.3, T.brown, 0);
    goods(
      m,
      'box',
      -w * 0.31,
      y,
      -d * 0.2,
      w * 0.26,
      h * 0.3,
      d * 0.3,
      T.blue,
      2,
    );
    goods(
      m,
      'box',
      w * 0.32,
      y,
      -d * 0.18,
      w * 0.24,
      h * 0.36,
      d * 0.28,
      T.green,
      3,
    );
    goods(
      m,
      'car',
      -w * 0.24,
      y,
      d * 0.24,
      w * 0.3,
      h * 0.18,
      d * 0.2,
      T.yellow,
      1,
    );
    goods(
      m,
      'ball',
      w * 0.08,
      y,
      d * 0.26,
      w * 0.16,
      h * 0.2,
      d * 0.2,
      T.purple,
      1,
    );
    goods(
      m,
      'rings',
      w * 0.34,
      y,
      d * 0.2,
      w * 0.16,
      h * 0.3,
      d * 0.2,
      T.teal,
      4,
    );
  }),
  shipping_crate: mk((f) => {
    f.box(0, 0, 0, 1, 1, 1, T.wood);
    for (const y of [0.0, 0.88]) f.box(0, y, 0, 1.04, 0.12, 1.04, T.woodDark);
    for (const sx of [-1, 1])
      f.box(sx * 0.48, 0, 0, 0.1, 1, 1.04, T.woodDark, { hard: true });
    f.box(0, 0.3, 0.5 + 0.03, 0.5, 0.3, 0.02, T.white);
  }),
  gondola_shelf: mk((f, v) => {
    const sets: [Stock, number, number][] = [
      ['mixed', T.light, T.red],
      ['machines', T.sky, T.navy],
      ['teddies', T.plastic, T.orange],
      ['games', T.light, T.green],
      ['dolls', T.pink, T.hotPink],
    ];
    const [stock, frame, sign] = sets[v % sets.length];
    shelf(f, 4, stock, frame, sign, v);
  }),
  checkout_counter: mk((f) => {
    const { m, w, d, h } = f;
    m.box(0, 0, 0, w * 0.98, h * 0.08, d * 0.84, T.dark, { hard: true });
    m.box(0, h * 0.08, 0, w, h * 0.6, d * 0.9, T.blue, { bevel: h * 0.08 });
    m.box(0, h * 0.68, 0, w * 1.0, h * 0.08, d, T.white, { bevel: h * 0.03 });
    const y = h * 0.76;
    print(m, 0, h * 0.4, d * 0.45 + 0.008, w * 0.92, h * 0.12, T.yellow);
    for (let i = -2; i <= 2; i++)
      dot(m, i * w * 0.17, h * 0.4, d * 0.45 + 0.016, h * 0.045, T.red, 6);
    // belt, goods on it, till with a lit screen, bag, sweets
    m.box(-w * 0.2, y, d * 0.05, w * 0.5, h * 0.025, d * 0.62, T.dark, {
      hard: true,
    });
    goods(
      m,
      'box',
      -w * 0.34,
      y + h * 0.025,
      d * 0.04,
      w * 0.14,
      h * 0.2,
      d * 0.36,
      T.orange,
      1,
    );
    goods(
      m,
      'ball',
      -w * 0.14,
      y + h * 0.025,
      d * 0.08,
      w * 0.1,
      h * 0.2,
      d * 0.3,
      T.green,
      0,
    );
    m.box(w * 0.16, y, -d * 0.1, w * 0.17, h * 0.09, d * 0.5, T.steelDark);
    m.box(
      w * 0.16,
      y + h * 0.1,
      -d * 0.24,
      w * 0.16,
      h * 0.14,
      d * 0.1,
      T.dark,
    );
    print(
      m,
      w * 0.16,
      y + h * 0.17,
      -d * 0.19 + 0.008,
      w * 0.13,
      h * 0.09,
      0x57d3ff,
    );
    for (let i = 0; i < 6; i++)
      dot(
        m,
        w * (0.11 + (i % 3) * 0.05),
        y + h * 0.09 + 0.008,
        -d * 0.02 + Math.floor(i / 3) * d * 0.14,
        w * 0.014,
        i ? T.white : T.red,
        6,
        true,
      );
    goods(
      m,
      'jar',
      w * 0.4,
      y,
      d * 0.1,
      w * 0.12,
      h * 0.24,
      d * 0.34,
      T.pink,
      0,
    );
  }),
  box_pyramid: mk((f) => {
    const { m, w, d, h } = f;
    const bh = h / 3;
    for (let row = 0; row < 3; row++) {
      const n = 3 - row;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < (row === 2 ? 1 : 2); j++)
          parcel(
            m,
            (i - (n - 1) / 2) * w * 0.335,
            row * bh,
            row === 2 ? 0 : (j - 0.5) * d * 0.5,
            w * 0.32,
            bh,
            d * (row === 2 ? 0.5 : 0.49),
            STOCK[(i * 3 + row * 2 + j) % 8],
            false,
          );
    }
  }),
  forklift: mk((f) => {
    f.box(-0.1, 0.14, 0, 0.6, 0.3, 0.8, T.yellow);
    f.box(-0.16, 0.44, 0, 0.36, 0.5, 0.74, T.glassDark);
    f.box(-0.16, 0.94, 0, 0.44, 0.06, 0.8, T.yellow);
    f.box(0.36, 0.0, 0, 0.1, 1, 0.7, T.steel);
    for (const z of [-0.24, 0.24]) f.box(0.5, 0, z, 0.3, 0.06, 0.1, T.steel);
    for (const z of [-1, 1]) {
      wheel(f, -0.28, 0.15, z * 0.44, 0.15, 0.12);
      wheel(f, 0.2, 0.12, z * 0.44, 0.12, 0.12);
    }
  }),
  storefront_kiosk: mk((f) => {
    f.box(0, 0, 0, 0.96, 0.46, 0.9, T.yellow);
    f.box(0, 0.46, 0, 0.86, 0.04, 0.8, T.white);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        f.box(sx * 0.4, 0.46, sz * 0.36, 0.06, 0.34, 0.06, T.steel);
    f.box(0, 0.8, 0, 1, 0.2, 1, T.red, { taper: 0.9 });
    f.box(0, 0.5, 0.2, 0.7, 0.14, 0.3, T.hotPink);
    f.box(0.3, 0.5, -0.2, 0.2, 0.2, 0.2, T.blue);
  }),
  shelf_run: mk((f) => {
    // three gondolas joined, each with its own goods
    const sets: [Stock, number][] = [
      ['mixed', T.blue],
      ['machines', T.red],
      ['games', T.green],
    ];
    sets.forEach(([stock, sign], k) =>
      f.at((k - 1) / 3, 0, 0, () =>
        shelfUnit(f.m, f.w / 3.01, f.d, f.h, 3, stock, T.light, sign, k, 1.3),
      ),
    );
  }),
  aisle_shelf_double: mk((f) => {
    // two runs back to back
    const stocks = ['mixed', 'games'] as const;
    for (const sz of [-1, 1])
      f.at(
        0,
        0,
        sz * 0.25,
        () =>
          stocks.forEach((_, k) =>
            f.m.xf(((k - 0.5) * f.w) / 2, 0, 0, () =>
              shelfUnit(
                f.m,
                f.w / 2.01,
                f.d * 0.497,
                f.h,
                3,
                stocks[(k + (sz > 0 ? 0 : 1)) % 2],
                T.light,
                T.red,
                k + (sz > 0 ? 1 : 0),
                2.2,
              ),
            ),
          ),
        sz > 0 ? 0 : Math.PI,
      );
  }),
  // plush fixtures
  plush_wall_shelf: mk((f) => shelf(f, 3, 'teddies', T.pink, T.hotPink)),
  plush_pyramid: mk((f) => {
    const { m, w, d, h } = f;
    m.cyl(0, 0, 0, w * 0.5, w * 0.5, h * 0.16, 16, T.pink, { hard: true });
    m.cyl(0, h * 0.16, 0, w * 0.3, w * 0.3, h * 0.18, 12, T.hotPink, {
      hard: true,
    });
    const fur = [T.brown, T.gray, T.orange, T.pink, T.sky];
    const kinds = ['bear', 'bunny', 'bear', 'bunny', 'bear'] as const;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      miniPlush(
        m,
        Math.sin(a) * w * 0.34,
        h * 0.16,
        Math.cos(a) * d * 0.34,
        h * 0.38,
        fur[i],
        kinds[i],
        a,
      );
    }
    miniPlush(m, 0, h * 0.34, 0, h * 0.64, T.panda, 'panda');
  }),
  plush_throne: mk((f) => {
    const { m, w, d, h } = f;
    m.box(0, 0, d * 0.08, w * 0.96, h * 0.34, d * 0.82, T.purple, {
      bevel: h * 0.05,
    });
    m.box(0, h * 0.34, -d * 0.35, w * 0.84, h * 0.56, d * 0.28, T.purple, {
      bevel: d * 0.1,
    });
    m.box(0, h * 0.34, d * 0.1, w * 0.68, h * 0.1, d * 0.6, T.rose, {
      bevel: h * 0.045,
    });
    for (const sx of [-1, 1]) {
      m.capsule(
        [sx * w * 0.42, h * 0.46, -d * 0.2],
        [sx * w * 0.42, h * 0.46, d * 0.38],
        w * 0.07,
        T.hotPink,
        { seg: 10 },
      );
      m.box(
        sx * w * 0.42,
        h * 0.3,
        d * 0.1,
        w * 0.12,
        h * 0.16,
        d * 0.56,
        T.purple,
      );
      m.cyl(
        sx * w * 0.43,
        h * 0.34,
        -d * 0.36,
        w * 0.04,
        w * 0.04,
        h * 0.58,
        8,
        T.gold,
      );
      m.ball(
        sx * w * 0.43,
        h * 0.945,
        -d * 0.36,
        w * 0.07,
        h * 0.05,
        w * 0.07,
        T.gold,
        {
          seg: 8,
          rings: 5,
        },
      );
    }
    m.ball(0, h * 0.89, -d * 0.35, w * 0.24, h * 0.085, d * 0.11, T.gold, {
      seg: 10,
      rings: 5,
    });
    m.xf(0, h * 0.42, d * 0.04, () =>
      plushToy(m, 'brown_bear', w * 0.56, d * 0.6, h * 0.52, 1, T.yellow),
    );
  }),
};

export function castle(
  f: Frac,
  wall: number,
  roof: number,
  kind: number,
): void {
  f.box(0, 0, 0, 0.7, 0.4, 0.7, wall);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      f.box(sx * 0.4, 0, sz * 0.4, 0.2, 0.72, 0.2, wall, { taper: 0.9 });
      f.box(sx * 0.4, 0.72, sz * 0.4, 0.26, 0.16, 0.26, roof, { taper: 0.5 });
      f.box(sx * 0.4, 0.88, sz * 0.4, 0.12, 0.12, 0.12, roof, { taper: 0.1 });
    }
  f.box(0, 0.4, 0, 0.5, 0.3, 0.5, wall);
  f.box(0, 0.7, 0, 0.56, 0.06, 0.56, roof);
  for (let i = 0; i < 4; i++)
    f.box(-0.18 + i * 0.12, 0.76, 0.2, 0.07, 0.06, 0.07, roof);
  f.box(0, 0, 0.35 + 0.012 / f.d, 0.2, 0.26, 0.03, T.woodDark);
  for (const sx of [-1, 1])
    f.box(sx * 0.18, 0.2, 0.35 + 0.012 / f.d, 0.1, 0.12, 0.03, T.glassDark);
  if (kind === 2) {
    f.box(0, 0.4, 0.45, 0.14, 0.02, 0.2, T.wood);
    f.box(0, 0.76, -0.1, 0.1, 0.24, 0.1, wall);
    f.box(0, 0.94, -0.1, 0.16, 0.06, 0.16, roof);
  }
}
