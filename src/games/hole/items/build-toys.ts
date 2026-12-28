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
  pill,
  pod,
  print,
  prism,
  shade,
  star,
  stick,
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

/** A recipe drawn by proportion in metres and fitted to the catalog size. */
const fit =
  (
    fn: (m: Mesher, w: number, d: number, h: number, v: number) => void,
  ): Builder =>
  (m, v, w, d, h) =>
    m.fitted(w, d, h, (mm) => fn(mm, w, d, h, v));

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
  if (full && !long)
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
    const fits = Math.round(inner / (wide * roomy));
    // far away soft toys keep their fur colours and the gaps between them
    const soft = !full && stock === 'teddies';
    const n = full
      ? Math.max(2, Math.min(long ? 3 : top ? 5 : 6, fits))
      : soft
        ? 4
        : 2;
    const slot = inner / n;
    for (let i = 0; i < n; i++) {
      const at = i + r * 2 + seed;
      const listed = full || soft ? list[at % list.length] : 'box';
      const kind = long && listed === 'teddy' ? 'ball' : listed;
      const bw = slot * (full || soft ? 0.88 : 0.93);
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
        long,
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
  f.box(0, 0, 0, 1, bh, 1, T.red, { paint: hasPaint, bevel: f.h * 0.07 });
  studs(
    f,
    bh,
    nx,
    nz,
    T.red,
    hasPaint,
    nx > 1 ? 0.56 : 0,
    nz > 1 ? 0.56 : 0,
    1 - bh,
  );
}

/** A four-pane window facing +Z. */
function window4(m: Mesher, x: number, y: number, z: number, s: number): void {
  print(m, x, y, z, s * 1.2, s * 1.2, T.white);
  if (m.lod === 1) return;
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      print(
        m,
        x + sx * s * 0.24,
        y + sy * s * 0.24,
        z + 0.008,
        s * 0.4,
        s * 0.4,
        T.sky,
      );
}

function house(f: Frac, wall: number, roof: number, door: number): void {
  f.box(0, 0, 0, 1, 0.58, 1, wall, { bevel: f.h * 0.03 });
  f.m.gable(0, 0.58 * f.h, 0, f.w, f.d, 0.42 * f.h, roof);
  const z = 0.5 * f.d + 0.008;
  print(f.m, 0, 0.18 * f.h, z, 0.24 * f.w, 0.36 * f.h, T.white);
  print(f.m, 0, 0.17 * f.h, z + 0.008, 0.19 * f.w, 0.33 * f.h, door);
  dot(f.m, 0.055 * f.w, 0.17 * f.h, z + 0.016, 0.018 * f.w, T.gold, 6);
  for (const sx of [-1, 1])
    window4(f.m, sx * 0.3 * f.w, 0.38 * f.h, z, 0.19 * f.w);
}

/** Open-fronted dollhouse: furnished rooms on `floors` floors under a gable roof. */
function dollhouse(f: Frac, wall: number, roof: number, floors: number): void {
  const { m, w, d, h } = f;
  const top = floors === 1 ? 0.56 : floors === 2 ? 0.6 : 0.64;
  const fh = top / Math.min(2, floors);
  const inner = floors === 1 ? 0xffe4ee : 0xe4f0ff;
  f.box(0, 0, -0.44, 0.9, top, 0.1, wall);
  for (const sx of [-1, 1]) f.box(sx * 0.46, 0, 0, 0.08, top, 0.96, wall);
  print(
    m,
    0,
    (top / 2) * h,
    -0.39 * d + 0.008,
    0.82 * w,
    top * h * 0.94,
    inner,
  );
  const levels = Math.min(2, floors);
  for (let k = 0; k < levels; k++) {
    const y = k * fh;
    f.box(0, y, 0, 0.84, 0.045, 0.9, T.wood);
    const b = y + 0.045;
    if (m.lod === 1) {
      f.box((k % 2 ? -1 : 1) * 0.24, b, -0.18, 0.26, 0.1, 0.34, T.hotPink);
      continue;
    }
    // bed, table and chair, wardrobe: swapped between floors
    const sx = k % 2 ? -1 : 1;
    f.box(sx * 0.24, b, -0.18, 0.26, 0.06, 0.34, T.wood);
    f.box(sx * 0.24, b + 0.055, -0.14, 0.25, 0.04, 0.26, k ? T.sky : T.hotPink);
    f.box(sx * 0.24, b + 0.055, -0.3, 0.2, 0.06, 0.08, T.white);
    m.cyl(
      -sx * 0.2 * w,
      b * h,
      0.08 * d,
      0.02 * w,
      0.02 * w,
      0.09 * h,
      6,
      T.white,
    );
    m.cyl(
      -sx * 0.2 * w,
      (b + 0.09) * h,
      0.08 * d,
      0.1 * w,
      0.1 * w,
      0.015 * h,
      10,
      T.yellow,
    );
    f.box(-sx * 0.34, b, -0.26, 0.14, fh * 0.55, 0.16, k ? T.teal : T.purple);
    ell(
      m,
      -sx * 0.04 * w,
      (b + 0.06) * h,
      0.2 * d,
      0.055 * w,
      0.06 * h,
      0.07 * d,
      T.brown,
      { seg: 7, rings: 5 },
    );
    ell(
      m,
      -sx * 0.04 * w,
      (b + 0.14) * h,
      0.2 * d,
      0.04 * w,
      0.04 * h,
      0.05 * d,
      T.brown,
      { seg: 7, rings: 5 },
    );
    print(
      m,
      sx * 0.04 * w,
      (b + fh * 0.5) * h,
      -0.39 * d + 0.016,
      0.14 * w,
      fh * 0.3 * h,
      T.sky,
    );
  }
  m.gable(0, top * h, 0, w, floors === 3 ? d * 0.8 : d, (1 - top) * h, roof);
  // scallop trim along the front eave and a round attic window
  const z = (floors === 3 ? 0.4 : 0.5) * d;
  for (let i = 0; i < 7; i++)
    dot(m, (-0.4 + i * 0.133) * w, top * h, z + 0.012, 0.04 * w, T.white, 8);
  dot(m, 0, (top + (1 - top) * 0.46) * h, z + 0.012, 0.08 * w, T.white, 14);
  dot(m, 0, (top + (1 - top) * 0.46) * h, z + 0.02, 0.055 * w, T.sky, 12);
  if (floors === 3)
    for (const sx of [-1, 1]) {
      f.box(sx * 0.3, top, 0.33, 0.18, 0.18, 0.2, wall);
      window4(m, sx * 0.3 * w, (top + 0.09) * h, 0.43 * d + 0.008, 0.09 * w);
      m.cyl(
        sx * 0.3 * w,
        (top + 0.18) * h,
        0.33 * d,
        0.09 * w,
        0.004,
        0.11 * h,
        4,
        roof,
      );
    }
}

/** A boxed game: printed lid a little proud of the tray. */
function gameBox(
  f: Frac,
  color: number,
  art: number,
  kind: 'board' | 'puzzle',
): void {
  const { m, w, d, h } = f;
  f.box(0, 0, 0, 0.97, 0.66, 0.97, T.white);
  f.box(0, 0.4, 0, 1, 0.6, 1, color, { bevel: f.h * 0.14 });
  const y = h + 0.008;
  topPrint(m, 0, y, 0, 0.8 * w, 0.74 * d, art);
  if (kind === 'puzzle') {
    topPrint(m, 0, y + 0.008, 0.2 * d, 0.8 * w, 0.34 * d, T.lime);
    dot(m, 0.2 * w, y + 0.016, -0.18 * d, 0.1 * w, T.yellow, 12, true);
    dot(m, -0.14 * w, y + 0.016, 0.06 * d, 0.16 * w, T.green, 10, true);
  } else {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      topPrint(
        m,
        Math.cos(a) * 0.3 * w,
        y + 0.008,
        Math.sin(a) * 0.27 * d,
        0.11 * w,
        0.11 * d,
        STOCK[i % 8],
      );
    }
    star(m, 0, y + 0.016, 0, 0.17 * w, T.red, true);
  }
  print(m, 0, 0.7 * h, 0.5 * d + 0.008, 0.6 * w, 0.3 * h, T.white);
  for (let i = -1; i <= 1; i++)
    dot(m, i * 0.16 * w, 0.7 * h, 0.5 * d + 0.016, 0.09 * h, STOCK[i + 2], 8);
}

/** A brick set in its retail box: picture panel on top and front, bricks spilling over the lid. */
function setBox(f: Frac, color: number, kind: number): void {
  const { m, w, d, h } = f;
  f.box(0, 0, 0, 1, 0.78, 1, color, { bevel: h * 0.06 });
  const z = 0.5 * d + 0.008;
  print(m, -0.08 * w, 0.4 * h, z, 0.66 * w, 0.54 * h, T.sky);
  print(m, -0.08 * w, 0.22 * h, z + 0.008, 0.66 * w, 0.18 * h, T.green);
  print(
    m,
    -0.14 * w,
    0.4 * h,
    z + 0.016,
    0.2 * w,
    0.22 * h,
    kind ? T.yellow : T.red,
  );
  print(m, 0.04 * w, 0.34 * h, z + 0.016, 0.14 * w, 0.12 * h, T.white);
  dot(m, 0.36 * w, 0.58 * h, z, 0.1 * h, T.yellow, 10);
  topPrint(m, 0, 0.78 * h + 0.008, 0, 0.86 * w, 0.84 * d, T.white);
  const pieces: [number, number, number, number][] = [
    [-0.22, 0.12, 0.3, T.yellow],
    [0.2, -0.14, 0.34, kind ? T.red : T.blue],
    [0.18, 0.24, 0.22, T.green],
    ...(kind
      ? [[-0.18, -0.24, 0.24, T.orange] as [number, number, number, number]]
      : []),
  ];
  for (const [x, pz, s, c] of pieces) {
    f.box(x, 0.8, pz, s, 0.13, s * 0.6, c, { bevel: h * 0.025 });
    for (const k of [-0.25, 0.25])
      m.cyl(
        (x + k * s) * w,
        0.93 * h,
        pz * d,
        s * 0.16 * w,
        s * 0.16 * w,
        0.07 * h,
        8,
        c,
      );
  }
}

/** A car built from bricks: studded body, window blocks, fat wheels. */
function brickCar(f: Frac, color: number, glassC: number, big: boolean): void {
  const { m, w, d, h } = f;
  const bv = h * 0.035;
  f.box(0, 0.16, 0, 0.98, 0.16, 0.74, T.dark, { bevel: bv });
  f.box(0, 0.32, 0, 1, 0.18, 0.82, color, { bevel: bv });
  f.box(-0.08, 0.5, 0, 0.5, 0.26, 0.72, glassC, { bevel: bv });
  f.box(-0.08, 0.76, 0, 0.54, 0.16, 0.76, color, { bevel: bv });
  if (m.lod === 0) f.box(0.3, 0.5, 0, 0.32, 0.1, 0.72, color, { bevel: bv });
  for (const [x, y, n] of [
    [-0.08, 0.92, big ? 4 : 3],
    [0.3, 0.6, 2],
  ])
    for (let i = 0; m.lod === 0 && i < n; i++)
      for (const sz of [-1, 1])
        m.cyl(
          (x + (i - (n - 1) / 2) * (x > 0 ? 0.14 : 0.13)) * w,
          y * h,
          sz * 0.18 * d,
          0.045 * w,
          0.045 * w,
          0.08 * h,
          8,
          color,
        );
  for (const x of [-0.31, 0.31])
    for (const z of [-1, 1]) {
      if (m.lod === 0)
        wheel(f, x, 0.18, z * 0.44, 0.18, 0.12, T.rubber, T.light);
      else f.box(x, 0, z * 0.44, 0.18, 0.36, 0.12, T.rubber, { hard: true });
    }
  for (const sz of m.lod === 0 ? [-1, 1] : [])
    f.box(0.505, 0.36, sz * 0.24, 0.02, 0.09, 0.14, T.lamp);
}

/** A toy dinosaur walking along +X, filling about w x d x h: round body, big head, back plates. */
export function dino(
  m: Mesher,
  w: number,
  d: number,
  h: number,
  color: number,
  plates: number,
): void {
  const full = m.lod === 0;
  const dark = shade(color, 0.72);
  ell(m, -0.04 * w, 0.42 * h, 0, 0.27 * w, 0.24 * h, 0.36 * d, color, {
    seg: 10,
    rings: 6,
    rz: 0.2,
  });
  if (full)
    ell(m, 0.04 * w, 0.37 * h, 0, 0.2 * w, 0.17 * h, 0.375 * d, T.cream, {
      seg: 8,
      rings: 5,
      rz: 0.25,
    });
  tube(
    m,
    [
      [-0.2 * w, 0.4 * h, 0],
      [-0.34 * w, 0.28 * h, 0],
      [-0.44 * w, 0.24 * h, 0],
      [-0.52 * w, 0.32 * h, 0],
    ],
    [0.17 * h, 0.1 * h, 0.06 * h, 0],
    color,
    8,
  );
  tube(
    m,
    [
      [0.1 * w, 0.48 * h, 0],
      [0.18 * w, 0.62 * h, 0],
      [0.25 * w, 0.76 * h, 0],
    ],
    [0.18 * h, 0.14 * h, 0.13 * h],
    color,
    8,
  );
  ell(m, 0.32 * w, 0.82 * h, 0, 0.17 * w, 0.15 * h, 0.3 * d, color, {
    seg: 10,
    rings: 6,
  });
  ell(m, 0.42 * w, 0.77 * h, 0, 0.11 * w, 0.085 * h, 0.24 * d, color, {
    seg: 10,
    rings: 5,
  });
  for (const sz of [-1, 1]) {
    ell(
      m,
      -0.09 * w,
      0.24 * h,
      sz * 0.3 * d,
      0.1 * w,
      0.16 * h,
      0.13 * d,
      dark,
      { seg: 8, rings: 5 },
    );
    pod(
      m,
      -0.06 * w,
      0,
      sz * 0.3 * d,
      0.2 * w,
      0.1 * h,
      0.22 * d,
      dark,
      false,
      0.8,
      0.6,
    );
    if (full) {
      stick(
        m,
        [0.14 * w, 0.46 * h, sz * 0.3 * d],
        [0.26 * w, 0.36 * h, sz * 0.32 * d],
        0.035 * h,
        dark,
      );
    }
    ell(
      m,
      0.37 * w,
      0.89 * h,
      sz * 0.25 * d,
      0.035 * w,
      0.045 * h,
      0.05 * d,
      T.white,
      { seg: 7, rings: 5 },
    );
    if (full)
      ell(
        m,
        0.39 * w,
        0.89 * h,
        sz * 0.295 * d,
        0.018 * w,
        0.024 * h,
        0.012 * d,
        T.black,
        { seg: 6, rings: 4 },
      );
  }
  for (const [x, y, k] of [
    [0.18, 0.86, 0.8],
    [0.06, 0.66, 1],
    [-0.08, 0.66, 1.1],
    [-0.21, 0.56, 0.9],
    [-0.33, 0.42, 0.7],
  ])
    if (full || k >= 0.9)
      prism(
        m,
        [
          [(x - 0.05 * k) * w, (y - 0.04) * h],
          [(x + 0.05 * k) * w, y * h],
          [(x - 0.02) * w, (y + 0.12 * k) * h],
        ],
        0.07 * d,
        plates,
      );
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
    // a mat strewn with loose studded bricks
    f.box(0, 0, 0, 1, 0.14, 1, T.cardboardDark);
    const spots: [number, number, number, number, number][] = [
      [-0.24, -0.22, 0.34, 0.6, 0.3],
      [0.25, -0.2, 0.3, 0.46, 0.9],
      [0.02, 0.2, 0.4, 0.38, 2.0],
      [-0.28, 0.25, 0.28, 0.6, 2.6],
      [0.28, 0.24, 0.28, 0.72, 1.2],
    ];
    spots.forEach(([x, z, s, bh, r], i) => {
      const { m, w, d, h } = f;
      const c = STOCK[(i * 2) % 8];
      f.at(
        x,
        0.14,
        z,
        () => {
          m.box(0, 0, 0, s * w, bh * h, s * 0.56 * d, c, {
            bevel: h * 0.05,
          });
          for (const k of m.lod === 0 ? [-0.25, 0.25] : [])
            m.cyl(
              k * s * w,
              bh * h,
              0,
              s * 0.17 * w,
              s * 0.17 * w,
              0.14 * h,
              6,
              c,
            );
        },
        r,
      );
    });
  }),
  brick_tub: mk((f) => {
    const { m, w, h } = f;
    m.cyl(0, 0, 0, 0.45 * w, 0.49 * w, 0.66 * h, 14, T.blue);
    m.cyl(0, 0.66 * h, 0, 0.5 * w, 0.5 * w, 0.08 * h, 14, T.yellow, {
      caps: false,
    });
    m.cyl(0, 0.66 * h, 0, 0.45 * w, 0.45 * w, 0.02 * h, 10, T.navy);
    // bricks heaped over the rim
    for (let i = 0; i < 5; i++) {
      const a = i * 1.35;
      const rr = i === 4 ? 0 : 0.24 * w;
      const c = STOCK[(i + 1) % 8];
      m.xf(
        Math.cos(a) * rr,
        (i === 4 ? 0.78 : 0.68 + (i % 2) * 0.05) * h,
        Math.sin(a) * rr,
        () => {
          m.box(0, 0, 0, 0.3 * w, 0.14 * h, 0.2 * w, c, { bevel: h * 0.03 });
          for (const k of [-0.075, 0.075])
            m.cyl(k * w, 0.14 * h, 0, 0.055 * w, 0.055 * w, 0.05 * h, 6, c);
        },
        a * 1.7,
      );
    }
    star(m, 0, 0.34 * h, 0.475 * w + 0.008, 0.16 * h, T.white);
  }),
  brick_set_box: mk((f) => setBox(f, T.red, 0)),
  brick_set_box_big: mk((f) => setBox(f, T.blue, 1)),
  brick_bin: mk((f) => {
    openCrate(f, T.yellow, T.dark);
    const { m, w, d, h } = f;
    for (let i = 0; i < 9; i++) {
      const x = (((i % 3) - 1) * 0.26 + (i % 2) * 0.02) * w;
      const z = (Math.floor(i / 3) - 1) * 0.26 * d;
      const y = (0.48 + ((i * 2) % 3) * 0.12) * h;
      const c = STOCK[i % 8];
      m.box(
        x,
        0.46 * h,
        z,
        0.22 * w,
        y - 0.46 * h + (m.lod === 0 ? 0.14 : 0.22) * h,
        0.2 * d,
        c,
        {
          bevel: h * 0.03,
        },
      );
      if (m.lod === 0)
        m.cyl(x, y + 0.14 * h, z, 0.06 * w, 0.06 * w, 0.08 * h, 6, c);
    }
    star(m, 0, 0.3 * h, 0.5 * d + 0.008, 0.18 * h, T.red);
  }),
  brick_baseplate_big: mk((f) => {
    // a green base plate with a little brick town corner
    const { m, w, d, h } = f;
    f.box(0, 0, 0, 1, 0.3, 1, T.green, { bevel: 0.05 });
    for (let i = 0; i < 5; i++)
      for (let j = 0; m.lod === 0 && j < 5; j++) {
        const x = -0.4 + i * 0.2;
        const z = -0.4 + j * 0.2;
        // none under the builds
        if ((x < 0 && z < 0) || (x > 0 && z > -0.1) || (x > 0 && z < -0.1))
          continue;
        m.cyl(
          x * w,
          0.3 * h,
          z * d,
          0.055 * w,
          0.055 * w,
          0.14 * h,
          6,
          T.green,
        );
      }
    const tower = (
      x: number,
      z: number,
      s: number,
      rows: number[],
      rh: number,
    ) => {
      rows.forEach((c, i) =>
        f.box(
          x,
          0.3 + i * rh,
          z,
          s - (i % 2) * 0.012,
          rh,
          s - (i % 2) * 0.012,
          c,
          {
            bevel: rh * h * 0.14,
          },
        ),
      );
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          m.cyl(
            (x + sx * s * 0.25) * w,
            (0.3 + rows.length * rh) * h,
            (z + sz * s * 0.25) * d,
            s * 0.14 * w,
            s * 0.14 * w,
            0.1 * h,
            8,
            rows[rows.length - 1],
          );
    };
    tower(-0.24, -0.22, 0.34, [T.red, T.white, T.red], 0.2);
    tower(0.22, 0.2, 0.32, [T.yellow, T.blue], 0.18);
    tower(0.24, -0.26, 0.22, [T.blue, T.yellow, T.blue], 0.2);
  }),
  brick_car_small: mk((f) => brickCar(f, T.red, T.sky, false)),
  brick_house_small: mk((f) => {
    for (let i = 0; i < 5; i++)
      f.box(
        0,
        i * 0.1,
        0,
        0.98 - (i % 2) * 0.02,
        0.1,
        0.96 - (i % 2) * 0.02,
        i % 2 ? T.brick : T.cream,
        { bevel: f.h * 0.015 },
      );
    f.box(0, 0.5, 0, 0.98, 0.08, 0.98, T.white);
    f.m.gable(0, 0.58 * f.h, 0, f.w * 1.0, f.d * 1.0, 0.36 * f.h, T.blue);
    studs(f, 0.94, 6, 1, T.blue, false, 0.84, 0, 0.06);
    const z = 0.49 * f.d + 0.008;
    print(f.m, 0, 0.19 * f.h, z, 0.2 * f.w, 0.34 * f.h, T.yellow);
    for (const sx of [-1, 1])
      window4(f.m, sx * 0.3 * f.w, 0.3 * f.h, z, 0.19 * f.w);
    dot(f.m, 0.06 * f.w, 0.18 * f.h, z + 0.008, 0.02 * f.w, T.dark, 6);
  }),
  brick_dragon: mk((f) => {
    // a dragon built from studded bricks: feet, body, stepped tail and neck, head, wings, back spikes
    const { m, w, d, h } = f;
    const brick = (
      x: number,
      y: number,
      z: number,
      bw: number,
      bh: number,
      bd: number,
      c: number,
      stud = false,
    ) => {
      f.box(x, y, z, bw, bh, bd, c, { bevel: h * 0.018 });
      if (stud && m.lod === 0)
        for (const k of [-0.24, 0.24])
          m.cyl(
            (x + k * bw) * w,
            (y + bh) * h,
            z * d,
            0.028 * w,
            0.028 * w,
            0.035 * h,
            8,
            c,
          );
    };
    for (const sx of [-0.12, 0.2])
      for (const sz of [-1, 1])
        brick(sx, 0, sz * 0.17, 0.16, 0.1, 0.16, T.darkGreen);
    brick(0.04, 0.09, 0, 0.56, 0.29, 0.44, T.green, true);
    f.box(0.04, 0.11, 0, 0.5, 0.05, 0.47, T.cream);
    brick(-0.32, 0.12, 0, 0.19, 0.22, 0.3, T.green, true);
    brick(-0.43, 0.14, 0, 0.13, 0.16, 0.2, T.green);
    brick(-0.5, 0.16, 0, 0.1, 0.1, 0.12, T.orange);
    brick(0.3, 0.37, 0, 0.18, 0.2, 0.26, T.green);
    brick(0.37, 0.56, 0, 0.18, 0.23, 0.24, T.green);
    brick(0.43, 0.78, 0, 0.26, 0.2, 0.32, T.green, true);
    brick(0.55, 0.8, 0, 0.09, 0.12, 0.24, T.darkGreen);
    for (const sz of [-1, 1]) {
      ell(
        m,
        0.5 * w,
        0.91 * h,
        sz * 0.165 * d,
        0.032 * w,
        0.042 * h,
        0.028 * d,
        T.yellow,
        { seg: 8, rings: 5 },
      );
      dot(
        m,
        0.515 * w,
        0.915 * h,
        sz * 0.165 * d + 0.03 * d,
        0.012 * w,
        T.black,
        6,
      );
      m.cyl(
        0.37 * w,
        0.975 * h,
        sz * 0.09 * d,
        0.025 * w,
        0.003,
        0.09 * h,
        6,
        T.cream,
      );
      m.xf(
        0,
        0.34 * h,
        sz * 0.23 * d,
        () =>
          prism(
            m,
            [
              [-0.16 * w, 0],
              [0.18 * w, 0],
              [-0.04 * w, 0.52 * h],
              [-0.26 * w, 0.4 * h],
            ],
            0.035 * d,
            T.red,
          ),
        0,
        sz * 0.6,
      );
    }
    for (let i = 0; i < 4; i++)
      m.cyl(
        (-0.15 + i * 0.13) * w,
        0.355 * h,
        0,
        0.045 * w,
        0.004,
        (0.14 + (i % 2) * 0.05) * h,
        4,
        T.orange,
      );
  }),
  brick_car_big: mk((f) => brickCar(f, T.yellow, T.glassDark, true)),
  // ---------------------------------------------------------------- figures
  minifigure: mk((f) => {
    const { m, w, d, h } = f;
    const full = m.lod === 0;
    for (const sx of [-1, 1])
      m.box(sx * 0.21 * w, 0, 0.04 * d, 0.36 * w, 0.3 * h, 0.84 * d, T.navy, {
        bevel: w * 0.08,
      });
    m.box(0, 0.3 * h, 0, 0.66 * w, 0.32 * h, 0.76 * d, T.white, {
      paint: true,
      taper: 0.84,
    });
    for (const sx of [-1, 1]) {
      stick(
        m,
        [sx * 0.31 * w, 0.57 * h, 0],
        [sx * 0.43 * w, 0.4 * h, 0.14 * d],
        0.085 * w,
        T.white,
        { paint: true },
      );
      if (full)
        ell(
          m,
          sx * 0.43 * w,
          0.36 * h,
          0.18 * d,
          0.07 * w,
          0.045 * h,
          0.14 * d,
          T.yellow,
          { seg: 7, rings: 4 },
        );
    }
    m.cyl(0, 0.62 * h, 0, 0.3 * w, 0.3 * w, 0.21 * h, 10, T.yellow);
    if (full) {
      for (const sx of [-1, 1])
        dot(m, sx * 0.1 * w, 0.75 * h, 0.3 * w + 0.006, 0.04 * w, T.black, 6);
      print(m, 0, 0.675 * h, 0.3 * w + 0.004, 0.18 * w, 0.015 * h, T.black);
      print(m, 0, 0.45 * h, 0.38 * d * 0.92 + 0.006, 0.24 * w, 0.1 * h, T.sky);
    }
    ell(m, 0, 0.85 * h, -0.03 * d, 0.36 * w, 0.1 * h, 0.5 * d, T.hair, {
      seg: 10,
      rings: 5,
    });
    m.cyl(0, 0.93 * h, 0, 0.12 * w, 0.11 * w, 0.07 * h, 6, T.hair);
  }),
  action_figure: mk((f) => {
    const { m, w, d, h } = f;
    for (const sx of [-1, 1]) {
      stick(
        m,
        [sx * 0.16 * w, 0.42 * h, 0],
        [sx * 0.2 * w, 0.08 * h, 0],
        0.13 * w,
        T.navy,
      );
      m.box(sx * 0.21 * w, 0, 0.12 * d, 0.27 * w, 0.1 * h, 0.78 * d, T.yellow, {
        bevel: w * 0.06,
      });
    }
    m.box(0, 0.4 * h, 0, 0.48 * w, 0.32 * h, 0.56 * d, T.red, {
      taper: 1.3,
      bevel: w * 0.09,
    });
    f.box(0, 0.4, 0, 0.5, 0.05, 0.6, T.yellow, { hard: true });
    for (const sx of [-1, 1]) {
      stick(
        m,
        [sx * 0.36 * w, 0.67 * h, 0],
        [sx * 0.46 * w, 0.45 * h, 0.1 * d],
        0.085 * w,
        T.red,
      );
      ell(
        m,
        sx * 0.46 * w,
        0.42 * h,
        0.14 * d,
        0.09 * w,
        0.055 * h,
        0.17 * d,
        T.skin,
        { seg: 7, rings: 4 },
      );
    }
    ell(m, 0, 0.82 * h, 0, 0.22 * w, 0.11 * h, 0.38 * d, T.skin, {
      seg: 10,
      rings: 7,
    });
    ell(m, 0, 0.91 * h, -0.05 * d, 0.24 * w, 0.085 * h, 0.4 * d, T.hair, {
      seg: 10,
      rings: 5,
    });
    if (m.lod === 0) {
      for (const sx of [-1, 1])
        dot(
          m,
          sx * 0.08 * w,
          0.83 * h,
          0.38 * d + 0.006,
          0.035 * w,
          T.black,
          6,
        );
      star(m, 0, 0.6 * h, 0.36 * d + 0.008, 0.13 * w, T.yellow);
    }
    // a cape flaring behind
    m.quad(
      [-0.26 * w, 0.7 * h, -0.34 * d],
      [0.26 * w, 0.7 * h, -0.34 * d],
      [0.44 * w, 0.1 * h, -0.5 * d],
      [-0.44 * w, 0.1 * h, -0.5 * d],
      T.blue,
      [0, 0.3, -1],
    );
    m.quad(
      [-0.26 * w, 0.7 * h, -0.32 * d],
      [0.26 * w, 0.7 * h, -0.32 * d],
      [0.44 * w, 0.1 * h, -0.48 * d],
      [-0.44 * w, 0.1 * h, -0.48 * d],
      T.blue,
      [0, -0.3, 1],
    );
  }),
  blind_bag: mk((f) => {
    const { m, w, d, h } = f;
    // a puffed foil pouch with crimped seals and a question mark
    pod(m, 0, 0.1 * h, 0, 0.94 * w, 0.76 * h, d, T.purple, true, 0.9, 0.55);
    for (const y of [0, 0.86])
      f.box(0, y, 0, 1, 0.12, 0.3, T.gold, { mat: 'metal', hard: true });
    const z = 0.5 * d + 0.006;
    dot(m, 0, 0.46 * h, z, 0.27 * w, T.white, m.lod === 0 ? 12 : 8);
    if (m.lod === 1) return;
    for (const [i, [x, y, bw, bh]] of [
      [0, 0.57, 0.2, 0.05],
      [0.08, 0.51, 0.07, 0.08],
      [0.0, 0.45, 0.07, 0.06],
      [-0.09, 0.54, 0.06, 0.05],
      [0.0, 0.34, 0.07, 0.05],
    ].entries())
      print(m, x * w, y * h, z + 0.008 + i * 0.006, bw * w, bh * h, T.purple);
  }),
  dino_figure: fit((m, w, d, h) => dino(m, w, d, h, T.green, T.orange)),
  animal_figure: fit((m, w, d, h, v) => {
    // a cow, a pig or a panda standing
    const full = m.lod === 0;
    const body = [T.white, T.rose, T.panda][v % 3];
    const dark = v % 3 === 1 ? T.hotPink : T.dark;
    ell(m, -0.06 * w, 0.46 * h, 0, 0.36 * w, 0.24 * h, 0.4 * d, body, {
      seg: 10,
      rings: 6,
    });
    ell(m, 0.3 * w, 0.72 * h, 0, 0.2 * w, 0.24 * h, 0.32 * d, body, {
      seg: 10,
      rings: 6,
    });
    for (const x of [-0.26, 0.14])
      for (const sz of [-1, 1])
        m.cyl(x * w, 0, sz * 0.22 * d, 0.08 * w, 0.09 * w, 0.34 * h, 6, dark);
    for (const sz of [-1, 1]) {
      ell(
        m,
        0.26 * w,
        0.93 * h,
        sz * 0.24 * d,
        0.06 * w,
        0.09 * h,
        0.1 * d,
        v % 3 === 1 ? T.hotPink : T.black,
        { seg: 6, rings: 4 },
      );
      if (full)
        dot(
          m,
          0.38 * w,
          0.78 * h,
          sz * 0.2 * d + 0.12 * d,
          0.03 * w,
          T.black,
          6,
        );
    }
    ell(
      m,
      0.47 * w,
      0.66 * h,
      0,
      0.07 * w,
      0.09 * h,
      0.17 * d,
      v % 3 === 2 ? T.panda : T.hotPink,
      { seg: 8, rings: 4 },
    );
    if (v % 3 === 0 && full)
      for (const [x, y, z] of [
        [-0.14, 0.62, 0.3],
        [0.02, 0.4, 0.37],
        [-0.22, 0.68, -0.1],
      ])
        ell(m, x * w, y * h, z * d, 0.11 * w, 0.08 * h, 0.09 * d, T.black, {
          seg: 7,
          rings: 4,
        });
    stick(
      m,
      [-0.4 * w, 0.54 * h, 0],
      [-0.49 * w, 0.34 * h, 0],
      0.025 * w,
      dark,
    );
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
  dino_figure_big: fit((m, w, d, h) => dino(m, w, d, h, T.teal, T.yellow)),
  figure_gondola: mk((f) => shelf(f, 4, 'machines', T.light, T.red, 1)),
  figure_pyramid: mk((f) => {
    const { m, w, d, h } = f;
    f.box(0, 0, 0, 1, 0.28, 1, T.blue, { bevel: 0.1 });
    f.box(0, 0.28, 0, 0.7, 0.26, 0.7, T.red, { bevel: 0.1 });
    f.box(0, 0.54, 0, 0.42, 0.24, 0.42, T.yellow, { bevel: 0.08 });
    for (const [y, z] of [
      [0.14, 0.5],
      [0.41, 0.35],
    ])
      for (let i = -1; i <= 1; i++)
        star(m, i * 0.2 * w, y * h, z * d + 0.008, 0.08 * h, T.white);
    // little figures round the steps, a gold one on top
    const fig = (x: number, y: number, z: number, c: number, s: number) => {
      m.cyl(x, y, z, s * 0.34, s * 0.26, s, 6, c);
      ell(m, x, y + s * 1.3, z, s * 0.34, s * 0.34, s * 0.34, T.yellow, {
        seg: 6,
        rings: 4,
      });
    };
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      fig(
        Math.cos(a) * 0.41 * w,
        0.28 * h,
        Math.sin(a) * 0.41 * d,
        STOCK[i],
        0.13 * h,
      );
    }
    ell(m, 0, 0.91 * h, 0, 0.09 * w, 0.09 * h, 0.09 * d, T.gold, {
      seg: 8,
      rings: 5,
      mat: 'metal',
    });
    m.cyl(0, 0.78 * h, 0, 0.1 * w, 0.06 * w, 0.05 * h, 8, T.gold);
  }),
  dino_diorama: mk((f) => {
    // sand base, a smoking volcano, a palm, a nest of eggs and a T-rex
    const { m, w, d, h } = f;
    f.box(0, 0, 0, 1, 0.1, 1, T.sand, { bevel: 0.08 });
    m.lathe(
      -0.28 * w,
      0.1 * h,
      -0.22 * d,
      [
        [0.22 * w, 0],
        [0.13 * w, 0.4 * h],
        [0.08 * w, 0.82 * h],
      ],
      T.cocoa,
      { seg: 7, mat: 'matte', caps: false },
    );
    m.cyl(
      -0.28 * w,
      0.88 * h,
      -0.22 * d,
      0.075 * w,
      0.075 * w,
      0.03 * h,
      6,
      T.orange,
      { glow: true },
    );
    for (const [x, y, s] of m.lod === 1 ? [] : [[-0.24, 0.95, 0.05]])
      ell(m, x * w, y * h, -0.22 * d, s * w, s * h * 0.8, s * d, T.light, {
        seg: 6,
        rings: 3,
        mat: 'matte',
      });
    stick(
      m,
      [0.36 * w, 0.1 * h, -0.3 * d],
      [0.4 * w, 0.68 * h, -0.3 * d],
      0.03 * w,
      T.brown,
    );
    for (let i = 0; i < (m.lod === 0 ? 4 : 2); i++) {
      const a = (i / 5) * Math.PI * 2;
      ell(
        m,
        (0.4 + Math.cos(a) * 0.08) * w,
        0.69 * h,
        (-0.3 + Math.sin(a) * 0.1) * d,
        0.1 * w,
        0.02 * h,
        0.035 * d,
        T.leaf,
        { seg: 6, rings: 3, ry: -a, mat: 'foliage' },
      );
    }
    if (m.lod === 0)
      m.cyl(
        -0.3 * w,
        0.1 * h,
        0.3 * d,
        0.09 * w,
        0.1 * w,
        0.05 * h,
        6,
        T.woodDark,
      );
    for (const [x, z] of m.lod === 1
      ? []
      : [
          [-0.33, 0.28],
          [-0.27, 0.34],
          [-0.26, 0.25],
        ])
      ell(m, x * w, 0.18 * h, z * d, 0.03 * w, 0.055 * h, 0.038 * d, T.cream, {
        seg: 7,
        rings: 5,
      });
    m.xf(0.12 * w, 0.1 * h, 0.14 * d, () =>
      dino(m, 0.66 * w, 0.32 * d, 0.66 * h, T.green, T.orange),
    );
  }),
  // ---------------------------------------------------------------- small toys
  bouncy_ball: (m, _v, w) => {
    const r = w / 2;
    m.ball(0, r, 0, r, r, r, T.red, { paint: true, seg: 8, rings: 6 });
    if (m.lod === 1) return;
    // a white star on the crown
    star(m, 0, r * 2 + 0.003, 0, r * 0.56, T.white, true);
  },
  alphabet_block: mk((f) => {
    const { m, w, d, h } = f;
    m.box(0, 0, 0, w, h, d, T.yellow, { bevel: w * 0.12 });
    const zf = d / 2 + 0.006;
    const s = w * 0.66;
    print(m, 0, h / 2, zf, s, s, T.red);
    star(m, 0, h / 2, zf + 0.006, s * 0.4, T.white);
    topPrint(m, 0, h + 0.006, 0, s, s, T.blue);
    topPrint(m, 0, h + 0.012, 0, s * 0.6, s * 0.6, T.white);
    if (m.lod === 0) dot(m, 0, h + 0.018, 0, s * 0.22, T.green, 10, true);
    m.quad(
      [w / 2 + 0.006, h / 2 - s / 2, s / 2],
      [w / 2 + 0.006, h / 2 - s / 2, -s / 2],
      [w / 2 + 0.006, h / 2 + s / 2, -s / 2],
      [w / 2 + 0.006, h / 2 + s / 2, s / 2],
      T.green,
      [1, 0, 0],
    );
  }),
  rubber_duck: fit((m, w, d, h) => {
    ell(m, -0.05 * w, 0.3 * h, 0, 0.44 * w, 0.3 * h, 0.48 * d, T.yellow, {
      seg: 10,
      rings: 6,
    });
    ell(m, 0.17 * w, 0.74 * h, 0, 0.26 * w, 0.27 * h, 0.34 * d, T.yellow, {
      seg: 10,
      rings: 6,
    });
    ell(m, 0.43 * w, 0.68 * h, 0, 0.12 * w, 0.07 * h, 0.2 * d, T.orange, {
      seg: 8,
      rings: 4,
    });
    stick(
      m,
      [-0.38 * w, 0.36 * h, 0],
      [-0.48 * w, 0.58 * h, 0],
      0.07 * w,
      T.yellow,
    );
    for (const sz of [-1, 1]) {
      ell(
        m,
        0.3 * w,
        0.82 * h,
        sz * 0.29 * d,
        0.045 * w,
        0.055 * h,
        0.04 * d,
        T.black,
        { seg: 6, rings: 4 },
      );
      ell(
        m,
        -0.1 * w,
        0.36 * h,
        sz * 0.43 * d,
        0.22 * w,
        0.13 * h,
        0.09 * d,
        0xf7c41e,
        { seg: 8, rings: 4, rz: 0.2 },
      );
    }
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
  balloon_bunch: fit((m, w, d, h) => {
    m.box(0, 0, 0, 0.3 * w, 0.09 * h, 0.3 * d, T.dark, { bevel: w * 0.04 });
    const pos: [number, number, number][] = [
      [-0.27, 0.68, 0],
      [0.27, 0.7, 0.05],
      [0, 0.82, -0.2],
      [0.02, 0.62, 0.25],
    ];
    pos.forEach(([x, y, z], i) => {
      const c = i === 0 ? T.red : STOCK[i * 2];
      stick(
        m,
        [(i - 1.5) * 0.04 * w, 0.08 * h, 0],
        [x * w, (y - 0.15) * h, z * d],
        0.008 * w,
        T.light,
      );
      ell(m, x * w, y * h, z * d, 0.22 * w, 0.18 * h, 0.22 * d, c, {
        seg: 9,
        rings: 5,
        taper: -0.2,
        paint: i === 0,
      });
      if (m.lod === 0) {
        m.cyl(
          x * w,
          (y - 0.2) * h,
          z * d,
          0.03 * w,
          0.012 * w,
          0.025 * h,
          6,
          c,
          { paint: i === 0 },
        );
        ell(
          m,
          (x - 0.08) * w,
          (y + 0.08) * h,
          (z + 0.16) * d,
          0.035 * w,
          0.045 * h,
          0.035 * d,
          T.white,
          { seg: 6, rings: 4 },
        );
      }
    });
  }),
  candy_jar: mk((f) => {
    const { m, w, h } = f;
    m.lathe(
      0,
      0,
      0,
      [
        [0.4 * w, 0],
        [0.5 * w, 0.12 * h],
        [0.5 * w, 0.4 * h],
        [0.34 * w, 0.52 * h],
      ],
      T.glass,
      { seg: 12, mat: 'glass' },
    );
    m.cyl(0, 0.5 * h, 0, 0.36 * w, 0.36 * w, 0.06 * h, 12, T.red);
    // sweets heaped above the neck, under a knob lid
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4;
      const r = (i < 5 ? 0.24 : 0.1) * w;
      ell(
        m,
        Math.cos(a) * r,
        (i < 5 ? 0.62 : 0.76) * h,
        Math.sin(a) * r,
        0.15 * w,
        0.09 * h,
        0.15 * w,
        STOCK[i],
        { seg: 7, rings: 4 },
      );
    }
    m.cyl(0, 0.82 * h, 0, 0.22 * w, 0.2 * w, 0.08 * h, 10, T.red);
    ell(m, 0, 0.95 * h, 0, 0.1 * w, 0.05 * h, 0.1 * w, T.red, {
      seg: 8,
      rings: 4,
    });
    if (m.lod === 0) star(m, 0, 0.24 * h, 0.5 * w + 0.008, 0.11 * h, T.white);
  }),
  gumball_machine: mk((f) => {
    const { m, w, h } = f;
    m.lathe(
      0,
      0,
      0,
      [
        [0.44 * w, 0],
        [0.4 * w, 0.08 * h],
        [0.26 * w, 0.14 * h],
        [0.34 * w, 0.4 * h],
      ],
      T.red,
      { seg: 10, caps: false },
    );
    m.cyl(0, 0.4 * h, 0, 0.42 * w, 0.42 * w, 0.08 * h, 10, T.red);
    m.box(0, 0.19 * h, 0.3 * w, 0.24 * w, 0.14 * h, 0.14 * w, T.chrome, {
      bevel: w * 0.03,
    });
    if (m.lod === 0)
      dot(m, 0, 0.26 * h, 0.37 * w + 0.008, 0.055 * w, T.dark, 10);
    // the globe: open at the camera side of the top so the balls show
    for (let i = 0; i < (m.lod === 0 ? 9 : 4); i++) {
      const a = i * 2.4;
      const r = 0.34 * w * Math.sqrt((i + 0.5) / 9);
      ell(
        m,
        Math.cos(a) * r,
        (0.56 + (i % 3) * 0.045 + (1 - r / (0.34 * w)) * 0.14) * h,
        Math.sin(a) * r,
        0.13 * w,
        0.08 * h,
        0.13 * w,
        STOCK[i % 8],
        { seg: 6, rings: 4 },
      );
    }
    m.lathe(
      0,
      0,
      0,
      [
        [0.4 * w, 0.48 * h],
        [0.5 * w, 0.62 * h],
        [0.46 * w, 0.72 * h],
      ],
      T.glass,
      { seg: 10, mat: 'glass', caps: false },
    );
    for (const k of m.lod === 0 ? [0, 1, 2, 3] : [])
      stick(
        m,
        [
          Math.cos(k * 1.57 + 0.8) * 0.46 * w,
          0.71 * h,
          Math.sin(k * 1.57 + 0.8) * 0.46 * w,
        ],
        [
          Math.cos(k * 1.57 + 0.8) * 0.12 * w,
          0.9 * h,
          Math.sin(k * 1.57 + 0.8) * 0.12 * w,
        ],
        0.02 * w,
        T.red,
      );
    m.cyl(0, 0.88 * h, 0, 0.17 * w, 0.14 * w, 0.07 * h, 10, T.red);
    if (m.lod === 0)
      ell(m, 0, 0.96 * h, 0, 0.07 * w, 0.04 * h, 0.07 * w, T.gold, {
        seg: 8,
        rings: 4,
      });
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
  mascot_standee: fit((m, w, d, h) => {
    // a bear cut-out waving on a stand
    m.box(0, 0, 0, 0.9 * w, 0.05 * h, d, T.dark, { bevel: h * 0.012 });
    const z = d * 0.06;
    for (const sx of [-1, 1]) {
      pod(m, sx * 0.17 * w, 0.05 * h, 0, 0.24 * w, 0.2 * h, d * 0.14, T.brown);
      ell(
        m,
        sx * 0.31 * w,
        0.93 * h,
        0,
        0.13 * w,
        0.07 * h,
        d * 0.09,
        T.cocoa,
        { seg: 10, rings: 5 },
      );
    }
    ell(m, 0, 0.4 * h, 0, 0.34 * w, 0.23 * h, d * 0.12, T.brown, {
      seg: 10,
      rings: 6,
    });
    ell(m, 0, 0.74 * h, 0, 0.4 * w, 0.2 * h, d * 0.12, T.brown, {
      seg: 10,
      rings: 6,
    });
    stick(
      m,
      [-0.26 * w, 0.48 * h, 0],
      [-0.46 * w, 0.66 * h, 0],
      0.08 * w,
      T.brown,
    );
    stick(
      m,
      [0.26 * w, 0.48 * h, 0],
      [0.4 * w, 0.32 * h, 0],
      0.08 * w,
      T.brown,
    );
    dot(m, 0, 0.38 * h, d * 0.18 + 0.01, 0.19 * w, T.tan, 14);
    dot(m, 0, 0.7 * h, d * 0.18 + 0.01, 0.17 * w, T.tan, 14);
    for (const sx of [-1, 1])
      dot(m, sx * 0.14 * w, 0.79 * h, d * 0.18 + 0.02, 0.05 * w, T.black, 8);
    if (m.lod === 0)
      dot(m, 0, 0.725 * h, z + d * 0.14 + 0.02, 0.055 * w, T.black, 8);
    for (const sx of [-1, 1])
      prism(
        m,
        [
          [0, 0.57 * h],
          [sx * 0.2 * w, 0.62 * h],
          [sx * 0.2 * w, 0.52 * h],
        ],
        0.02,
        T.red,
      );
  }),
  // ---------------------------------------------------------------- games
  puzzle_piece: fit((m, w, d, h) => {
    // a chunky jigsaw piece: two knobs out, one hole in
    m.box(-0.06 * w, 0, -0.06 * d, 0.68 * w, h, 0.68 * d, T.blue, {
      bevel: h * 0.2,
    });
    for (const [x, z] of [
      [0.36, -0.06],
      [-0.06, 0.36],
    ]) {
      m.cyl(x * w, 0, z * d, 0.15 * w, 0.15 * w, 0.82 * h, 10, T.blue);
    }
    dot(m, -0.34 * w, h + 0.006, -0.06 * d, 0.11 * w, 0x274a86, 10, true);
    if (m.lod === 0)
      star(m, 0.02 * w, h + 0.008, -0.08 * d, 0.14 * w, T.yellow, true);
  }),
  spinning_top: mk((f) => {
    const { m, w, h } = f;
    m.lathe(
      0,
      0,
      0,
      [
        [0.03 * w, 0],
        [0.14 * w, 0.14 * h],
        [0.4 * w, 0.32 * h],
      ],
      T.red,
      { seg: 14, caps: false },
    );
    m.lathe(
      0,
      0,
      0,
      [
        [0.4 * w, 0.32 * h],
        [0.5 * w, 0.44 * h],
        [0.46 * w, 0.54 * h],
      ],
      T.yellow,
      { seg: 14, caps: false },
    );
    m.lathe(
      0,
      0,
      0,
      [
        [0.46 * w, 0.54 * h],
        [0.3 * w, 0.64 * h],
        [0.1 * w, 0.7 * h],
      ],
      T.blue,
      { seg: 14, caps: false },
    );
    m.cyl(0, 0.68 * h, 0, 0.07 * w, 0.06 * w, 0.24 * h, 8, T.gold);
    ell(m, 0, 0.93 * h, 0, 0.11 * w, 0.07 * h, 0.11 * w, T.red, {
      seg: 8,
      rings: 5,
    });
  }),
  jack_in_box: mk((f) => {
    const { m, w, d, h } = f;
    f.box(0, 0, 0, 0.98, 0.5, 0.98, T.red, { bevel: 0.06 });
    f.box(0, 0.5, 0, 0.92, 0.04, 0.92, T.yellow);
    print(m, 0, 0.26 * h, 0.49 * d + 0.008, 0.6 * w, 0.34 * h, T.blue);
    star(m, 0, 0.26 * h, 0.49 * d + 0.016, 0.13 * h, T.yellow);
    // spring, ruff, head and jester cap
    for (let i = 0; i < 4; i++)
      m.cyl(
        0,
        (0.54 + i * 0.04) * h,
        0,
        0.14 * w,
        0.14 * w,
        0.02 * h,
        10,
        T.steel,
        { mat: 'metal' },
      );
    m.cyl(0, 0.69 * h, 0, 0.26 * w, 0.14 * w, 0.06 * h, 10, T.white);
    ell(m, 0, 0.82 * h, 0, 0.19 * w, 0.09 * h, 0.19 * d, T.skin, {
      seg: 12,
      rings: 7,
    });
    for (const sx of [-1, 1]) {
      if (m.lod === 0)
        dot(
          m,
          sx * 0.07 * w,
          0.84 * h,
          0.19 * d + 0.006,
          0.028 * w,
          T.black,
          6,
        );
      stick(
        m,
        [sx * 0.08 * w, 0.89 * h, 0],
        [sx * 0.3 * w, 0.95 * h, 0],
        0.07 * w,
        sx < 0 ? T.green : T.purple,
      );
      ell(
        m,
        sx * 0.34 * w,
        0.955 * h,
        0,
        0.06 * w,
        0.03 * h,
        0.06 * d,
        T.yellow,
        { seg: 7, rings: 4 },
      );
    }
    ell(m, 0, 0.805 * h, 0.19 * d, 0.045 * w, 0.022 * h, 0.04 * d, T.red, {
      seg: 7,
      rings: 4,
    });
    // open lid leaning back, crank on the side
    m.xf(
      0,
      0.52 * h,
      -0.48 * d,
      () => m.box(0, 0, 0, 0.92 * w, 0.4 * h, 0.04 * d, T.red),
      0,
      -0.15,
    );
    stick(
      m,
      [0.49 * w, 0.26 * h, 0],
      [0.56 * w, 0.3 * h, 0.1 * d],
      0.025 * w,
      T.chrome,
    );
    ell(
      m,
      0.56 * w,
      0.3 * h,
      0.12 * d,
      0.05 * w,
      0.04 * h,
      0.05 * d,
      T.yellow,
      { seg: 6, rings: 4 },
    );
  }),
  puzzle_box: mk((f) => gameBox(f, T.blue, T.sky, 'puzzle')),
  board_game_box: mk((f) => gameBox(f, T.green, T.cream, 'board')),
  board_game_stack: mk((f) => {
    const { m, w, d, h } = f;
    const cols = [T.red, T.blue, T.green, T.yellow, T.purple];
    cols.forEach((c, i) => {
      const bw = (0.98 - i * 0.05) * w;
      const bd = (0.98 - i * 0.07 + (i % 2) * 0.03) * d;
      const x = (i % 2) * 0.03 * w - 0.01 * w;
      m.box(x, i * 0.2 * h, 0, bw, 0.12 * h, bd, c, { bevel: h * 0.015 });
      // lid, a little proud of the tray, with a label on the front
      m.box(x, (i * 0.2 + 0.11) * h, 0, bw * 1.02, 0.08 * h, bd * 1.02, c, {
        bevel: h * 0.02,
      });
      print(
        m,
        x,
        (i * 0.2 + 0.065) * h,
        bd / 2 + 0.008,
        bw * 0.4,
        0.07 * h,
        T.white,
      );
    });
    const t = 0.99 * h + 0.006;
    topPrint(m, -0.01 * w, t, 0, 0.56 * w, 0.46 * d, T.cream);
    star(m, -0.01 * w, t + 0.008, 0, 0.17 * w, T.purple, true);
  }),
  arcade_cabinet: mk((f) => {
    const { m, w, d, h } = f;
    pod(m, 0, 0, 0, w, 0.37 * h, 0.94 * d, T.navy, false, 1, 0.15);
    m.box(0, 0.36 * h, -0.1 * d, 0.96 * w, 0.58 * h, 0.76 * d, T.navy, {
      bevel: w * 0.08,
    });
    for (const sx of [-1, 1])
      f.box(sx * 0.465, 0.36, 0.08, 0.06, 0.5, 0.56, T.pink, { bevel: 0.04 });
    f.box(0, 0.54, 0.29, 0.72, 0.28, 0.05, T.dark);
    f.box(0, 0.565, 0.32, 0.62, 0.23, 0.02, 0x57d3ff, {
      glow: true,
      hard: true,
    });
    // a tiny game on screen
    const zs = 0.33 * d + 0.008;
    star(m, -0.12 * w, 0.72 * h, zs, 0.035 * h, T.yellow);
    print(m, 0.1 * w, 0.62 * h, zs, 0.14 * w, 0.02 * h, T.red);
    print(m, 0.14 * w, 0.74 * h, zs, 0.06 * w, 0.03 * h, T.purple);
    f.box(0, 0.36, 0.34, 0.84, 0.07, 0.34, T.dark, { bevel: 0.02 });
    stick(
      m,
      [-0.18 * w, 0.43 * h, 0.38 * d],
      [-0.18 * w, 0.5 * h, 0.38 * d],
      0.02 * w,
      T.chrome,
    );
    ell(
      m,
      -0.18 * w,
      0.515 * h,
      0.38 * d,
      0.06 * w,
      0.028 * h,
      0.06 * d,
      T.red,
      { seg: 8, rings: 5 },
    );
    for (const [x, c] of [
      [0.08, T.yellow],
      [0.22, T.green],
    ])
      m.cyl(x * w, 0.43 * h, 0.38 * d, 0.05 * w, 0.045 * w, 0.018 * h, 8, c);
    m.box(0, 0.86 * h, 0.08 * d, 0.94 * w, 0.14 * h, 0.52 * d, T.pink, {
      bevel: h * 0.03,
    });
    print(m, 0, 0.93 * h, 0.34 * d + 0.008, 0.66 * w, 0.07 * h, T.yellow);
    for (let i = -2; m.lod === 0 && i <= 2; i++)
      dot(
        m,
        i * 0.14 * w,
        0.93 * h,
        0.34 * d + 0.016,
        0.028 * w,
        STOCK[i + 2],
        6,
      );
    print(m, 0, 0.18 * h, 0.47 * d + 0.008, 0.3 * w, 0.1 * h, T.chrome);
  }),
  giant_dice: mk((f) => {
    const { m, w, d, h } = f;
    m.box(0, 0, 0, w, h, d, T.white, { bevel: w * 0.14 });
    const r = w * 0.085;
    const n = m.lod === 0 ? 10 : 6;
    for (const [x, z] of [
      [-0.24, -0.24],
      [0.24, 0.24],
      [0, 0],
      [-0.24, 0.24],
      [0.24, -0.24],
    ])
      dot(m, x * w, h + 0.008, z * d, r, T.red, n, true);
    for (const [x, y] of [
      [-0.22, 0.28],
      [0, 0.5],
      [0.22, 0.72],
    ])
      dot(m, x * w, y * h, d / 2 + 0.008, r, T.dark, n);
  }),
  chess_table: mk((f) => {
    const { m, w, d, h } = f;
    f.box(0, 0.68, 0, 1, 0.12, 1, T.woodDark, { bevel: 0.04 });
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        m.lathe(
          sx * 0.41 * w,
          0,
          sz * 0.41 * d,
          [
            [0.035 * w, 0],
            [0.055 * w, 0.2 * h],
            [0.04 * w, 0.4 * h],
            [0.06 * w, 0.68 * h],
          ],
          T.woodDark,
          { seg: 8 },
        );
    topPrint(m, 0, 0.8 * h + 0.008, 0, 0.9 * w, 0.9 * d, T.cream);
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 6; j++)
        if ((i + j) % 2 === 0)
          topPrint(
            m,
            (-0.375 + i * 0.15) * w,
            0.8 * h + 0.016,
            (-0.375 + j * 0.15) * d,
            0.15 * w,
            0.15 * d,
            T.black,
          );
    // pieces: a white and a black side, pawns plus a tall king each
    for (const [x, z, c, k] of [
      [-0.3, 0.3, T.white, 0],
      [-0.15, 0.3, T.white, 0],
      [0, 0.3, T.white, 0],
      [0.15, 0.3, T.white, 0],
      [-0.075, 0.375, T.white, 1],
      [-0.3, -0.3, T.black, 0],
      [-0.15, -0.3, T.black, 0],
      [0.15, -0.3, T.black, 0],
      [0.075, -0.375, T.black, 1],
    ] as const) {
      const ph = (k ? 0.18 : 0.12) * h;
      const y = 0.815 * h;
      m.cyl(x * w, y, z * d, 0.042 * w, 0.02 * w, ph * 0.75, 7, c);
      ell(
        m,
        x * w,
        y + ph * 0.82,
        z * d,
        0.028 * w,
        ph * 0.2,
        0.028 * d,
        k ? T.gold : c,
        { seg: 6, rings: 4 },
      );
    }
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
    const { m, w, d, h } = f;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        stick(
          m,
          [sx * 0.42 * w, 0.036 * w, sz * 0.42 * d],
          [sx * 0.4 * w, 0.42 * h, sz * 0.4 * d],
          0.035 * w,
          T.chrome,
        );
    f.box(0, 0.4, 0, 0.98, 0.24, 0.98, T.red, { bevel: 0.05 });
    f.box(0, 0.64, 0.1, 0.86, 0.035, 0.7, T.sky);
    for (const sx of [-1, 1])
      stick(
        m,
        [sx * 0.45 * w, 0.68 * h, -0.28 * d],
        [sx * 0.45 * w, 0.68 * h, 0.46 * d],
        0.025 * w,
        T.chrome,
      );
    for (const [x, z, c] of [
      [-0.2, -0.05, T.red],
      [0.2, -0.05, T.yellow],
      [0, 0.12, T.purple],
    ]) {
      m.cyl(x * w, 0.67 * h, z * d, 0.085 * w, 0.085 * w, 0.05 * h, 10, c);
      dot(m, x * w, 0.722 * h + 0.008, z * d, 0.045 * w, T.white, 8, true);
    }
    for (const sx of [-1, 1])
      m.xf(
        sx * 0.13 * w,
        0.675 * h,
        0.34 * d,
        () => m.box(0, 0, 0, 0.2 * w, 0.03 * h, 0.045 * d, T.yellow),
        sx * 0.4,
      );
    ell(
      m,
      0.3 * w,
      0.71 * h,
      0.2 * d,
      0.04 * w,
      0.035 * h,
      0.04 * w,
      T.chrome,
      { seg: 8, rings: 5, mat: 'metal' },
    );
    f.box(0, 0.64, -0.4, 0.98, 0.36, 0.18, T.navy, { bevel: 0.04 });
    print(m, 0, 0.83 * h, -0.31 * d + 0.008, 0.72 * w, 0.2 * h, T.yellow);
    for (let i = -1; i <= 1; i++)
      star(m, i * 0.22 * w, 0.83 * h, -0.31 * d + 0.016, 0.07 * h, T.red);
  }),
  foosball_table: mk((f) => {
    const { m, w, d, h } = f;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        m.box(
          sx * 0.43 * w,
          0,
          sz * 0.4 * d,
          0.11 * w,
          0.44 * h,
          0.14 * d,
          T.dark,
          { taper: 1.2 },
        );
    f.box(0, 0.42, 0, 0.99, 0.46, 0.94, T.woodDark, { bevel: 0.08 });
    f.box(0, 0.88, 0, 0.9, 0.04, 0.82, T.green);
    for (const sz of [-1, 1])
      f.box(0, 0.88, sz * 0.44, 0.99, 0.09, 0.06, T.wood);
    for (const sx of [-1, 1])
      f.box(sx * 0.47, 0.88, 0, 0.05, 0.09, 0.8, T.wood);
    topPrint(m, 0, 0.92 * h + 0.008, 0, 0.012 * w, 0.8 * d, T.white);
    for (const [i, x] of [-0.3, -0.1, 0.1, 0.3].entries()) {
      stick(
        m,
        [x * w, 0.985 * h, -0.5 * d],
        [x * w, 0.985 * h, 0.5 * d],
        0.012 * w,
        T.chrome,
      );
      for (const sz of [-1, 1])
        m.cyl(
          x * w,
          0.985 * h,
          sz * 0.52 * d,
          0.02 * w,
          0.02 * w,
          0.06 * d,
          6,
          T.dark,
          { axis: 'z' },
        );
      for (const z of i % 3 ? [-0.22, 0, 0.22] : [-0.15, 0.15]) {
        const c = i % 2 ? T.blue : T.red;
        f.box(x, 0.92, z, 0.04, 0.08, 0.07, c);
        ell(m, x * w, 1.015 * h, z * d, 0.022 * w, 0.035 * h, 0.035 * d, c, {
          seg: 6,
          rings: 4,
        });
      }
    }
    ell(
      m,
      0.02 * w,
      0.95 * h,
      0.1 * d,
      0.025 * w,
      0.03 * h,
      0.04 * d,
      T.white,
      { seg: 7, rings: 5 },
    );
  }),
  floor_puzzle_mat: mk((f) => {
    const { m, w, d, h } = f;
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++) {
        const x = (-0.375 + i * 0.25) * w;
        const z = (-0.333 + j * 0.333) * d;
        const c = STOCK[(i + j * 2) % 8];
        const top = h * (1 - ((i + j) % 2) * 0.08);
        m.box(x, 0, z, 0.245 * w, top, 0.326 * d, c);
        // jigsaw knobs and a picture on every tile
        if (i < 3)
          dot(m, x + 0.125 * w, h + 0.008 + j * 0.001, z, 0.04 * w, c, 8, true);
        if ((i + j) % 2) star(m, x, top + 0.014, z, 0.07 * w, T.white, true);
        else dot(m, x, top + 0.014, z, 0.06 * w, T.white, 10, true);
      }
  }),
  air_hockey_table: mk((f) => {
    const { m, w, d, h } = f;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        m.box(
          sx * 0.43 * w,
          0,
          sz * 0.38 * d,
          0.1 * w,
          0.52 * h,
          0.14 * d,
          T.steel,
          { taper: 1.2 },
        );
    f.box(0, 0.5, 0, 0.99, 0.34, 0.94, T.navy, { bevel: 0.1 });
    f.box(0, 0.84, 0, 0.86, 0.03, 0.78, T.sky);
    for (const sz of [-1, 1])
      f.box(0, 0.84, sz * 0.43, 0.96, 0.08, 0.08, T.red);
    for (const sx of [-1, 1])
      f.box(sx * 0.46, 0.84, 0, 0.06, 0.08, 0.77, T.red);
    const y = 0.87 * h + 0.008;
    topPrint(m, 0, y, 0, 0.012 * w, 0.76 * d, T.white);
    for (const [x, z, c] of [
      [-0.3, 0.1, T.red],
      [0.3, -0.1, T.yellow],
    ] as const) {
      m.cyl(x * w, 0.87 * h, z * d, 0.055 * w, 0.055 * w, 0.06 * h, 10, c);
      m.cyl(x * w, 0.93 * h, z * d, 0.022 * w, 0.028 * w, 0.07 * h, 8, c);
    }
    m.cyl(
      0.05 * w,
      0.87 * h,
      0.14 * d,
      0.028 * w,
      0.028 * w,
      0.03 * h,
      10,
      T.dark,
    );
    print(m, 0, 0.67 * h, 0.47 * d + 0.008, 0.5 * w, 0.1 * h, T.yellow);
  }),
  game_shelf: mk((f) => shelf(f, 4, 'games', T.woodDark, T.navy)),
  ball_pit: mk((f) => {
    const { m, w, d, h } = f;
    f.box(0, 0, 0, 0.96, 0.2, 0.96, T.sky);
    // padded tube walls
    for (const sz of [-1, 1])
      m.cyl(
        0,
        0.34 * h,
        sz * 0.43 * d,
        0.34 * h,
        0.34 * h,
        0.86 * w,
        10,
        T.blue,
        { axis: 'x' },
      );
    for (const sx of [-1, 1])
      m.cyl(
        sx * 0.43 * w,
        0.34 * h,
        0,
        0.33 * h,
        0.33 * h,
        0.86 * d,
        10,
        T.red,
        { axis: 'z' },
      );
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        ell(
          m,
          sx * 0.43 * w,
          0.62 * h,
          sz * 0.43 * d,
          0.075 * w,
          0.38 * h,
          0.075 * d,
          T.yellow,
          { seg: 10, rings: 6 },
        );
    const n = m.lod === 0 ? 5 : 3;
    for (let i = 0; i < n * n; i++) {
      const gap = 0.58 / (n - 1);
      const x = ((i % n) - (n - 1) / 2) * gap + ((i * 3) % 4) * 0.008;
      const z = (Math.floor(i / n) - (n - 1) / 2) * gap;
      const br = gap * 0.54;
      const y = (0.44 + ((i * 7) % 3) * 0.12) * h;
      const c = STOCK[(i * 3) % 8];
      if (m.lod === 1)
        m.box(
          x * w,
          y - 0.2 * h,
          z * d,
          br * 1.5 * w,
          0.42 * h,
          br * 1.5 * d,
          c,
        );
      else
        ell(m, x * w, y, z * d, br * w, 0.26 * h, br * d, c, {
          seg: 6,
          rings: 4,
        });
    }
  }),
  giant_board_game: mk((f) => {
    const { m, w, d, h } = f;
    f.box(0, 0, 0, 1, 0.34, 1, T.white, { bevel: 0.05 });
    // a winding path of coloured squares, two pawns and a die
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 6; j++)
        if (j % 2 === 0 || i === (j % 4 === 1 ? 5 : 0))
          topPrint(
            m,
            (-0.4 + i * 0.16) * w,
            0.34 * h + 0.008,
            (-0.4 + j * 0.16) * d,
            0.145 * w,
            0.145 * d,
            STOCK[(i + j * 2) % 8],
          );
    for (const [x, z, c] of [
      [-0.24, -0.08, T.red],
      [0.24, 0.24, T.blue],
    ] as const) {
      m.cyl(x * w, 0.34 * h, z * d, 0.05 * w, 0.015 * w, 0.46 * h, 10, c);
      ell(m, x * w, 0.85 * h, z * d, 0.035 * w, 0.15 * h, 0.035 * d, c, {
        seg: 10,
        rings: 6,
      });
    }
    m.box(0.08 * w, 0.34 * h, -0.08 * d, 0.09 * w, 0.4 * h, 0.09 * d, T.cream, {
      bevel: h * 0.08,
    });
    dot(m, 0.08 * w, 0.74 * h + 0.008, -0.08 * d, 0.02 * w, T.dark, 8, true);
  }),
  // ---------------------------------------------------------------- dolls
  doll_fashion: fit((m, w, d, h) => {
    m.cyl(0, 0, 0, 0.36 * w, 0.34 * w, 0.05 * h, 12, T.dark);
    for (const sx of [-1, 1])
      stick(
        m,
        [sx * 0.09 * w, 0.05 * h, 0],
        [sx * 0.08 * w, 0.38 * h, 0],
        0.06 * w,
        T.skin,
      );
    m.lathe(
      0,
      0.28 * h,
      0,
      [
        [0.36 * w, 0],
        [0.2 * w, 0.17 * h],
        [0.11 * w, 0.29 * h],
      ],
      T.hotPink,
      { seg: 12, paint: true, caps: false },
    );
    pod(
      m,
      0,
      0.56 * h,
      0,
      0.26 * w,
      0.13 * h,
      0.42 * d,
      T.hotPink,
      true,
      1.25,
      0.8,
    );
    for (const sx of [-1, 1])
      stick(
        m,
        [sx * 0.17 * w, 0.66 * h, 0],
        [sx * 0.4 * w, 0.48 * h, 0.1 * d],
        0.045 * w,
        T.skin,
      );
    ell(m, 0, 0.8 * h, 0, 0.2 * w, 0.11 * h, 0.34 * d, T.skin, {
      seg: 10,
      rings: 7,
    });
    ell(m, 0, 0.87 * h, -0.11 * d, 0.29 * w, 0.12 * h, 0.44 * d, T.gold, {
      seg: 10,
      rings: 6,
    });
    stick(
      m,
      [0, 0.86 * h, -0.34 * d],
      [0.02 * w, 0.66 * h, -0.42 * d],
      0.11 * w,
      T.gold,
    );
    if (m.lod === 0) {
      for (const sx of [-1, 1])
        dot(m, sx * 0.07 * w, 0.8 * h, 0.34 * d + 0.006, 0.028 * w, T.black, 6);
      ell(m, 0.12 * w, 0.95 * h, 0, 0.07 * w, 0.03 * h, 0.1 * d, T.hotPink, {
        seg: 6,
        rings: 4,
      });
    }
  }),
  baby_doll: fit((m, w, d, h) => {
    ell(m, 0, 0.3 * h, 0, 0.34 * w, 0.28 * h, 0.4 * d, T.rose, {
      seg: 12,
      rings: 7,
    });
    for (const sx of [-1, 1]) {
      stick(
        m,
        [sx * 0.2 * w, 0.12 * h, 0.1 * d],
        [sx * 0.3 * w, 0.08 * h, 0.44 * d],
        0.11 * w,
        T.rose,
      );
      stick(
        m,
        [sx * 0.28 * w, 0.42 * h, 0],
        [sx * 0.44 * w, 0.3 * h, 0.14 * d],
        0.085 * w,
        T.rose,
      );
      ell(
        m,
        sx * 0.45 * w,
        0.28 * h,
        0.17 * d,
        0.075 * w,
        0.06 * h,
        0.09 * d,
        T.skin,
        { seg: 7, rings: 4 },
      );
    }
    ell(m, 0, 0.73 * h, 0.02 * d, 0.33 * w, 0.26 * h, 0.4 * d, T.skin, {
      seg: 12,
      rings: 8,
    });
    ell(m, 0, 0.955 * h, -0.04 * d, 0.16 * w, 0.07 * h, 0.2 * d, T.gold, {
      seg: 8,
      rings: 4,
    });
    for (const sx of [-1, 1])
      dot(m, sx * 0.12 * w, 0.76 * h, 0.41 * d + 0.008, 0.045 * w, T.black, 8);
    ell(m, 0, 0.64 * h, 0.39 * d, 0.075 * w, 0.045 * h, 0.06 * d, T.sky, {
      seg: 8,
      rings: 4,
    });
  }),
  doll_stroller: mk((f) => {
    const { m, w, d, h } = f;
    pod(
      m,
      0.02 * w,
      0.32 * h,
      0,
      0.82 * w,
      0.28 * h,
      0.66 * d,
      T.pink,
      false,
      1.1,
    );
    m.xf(
      -0.24 * w,
      0.66 * h,
      0,
      () =>
        ell(m, 0, 0, 0, 0.24 * w, 0.24 * h, 0.36 * d, T.hotPink, {
          seg: 12,
          rings: 7,
        }),
      0,
      0,
      0.2,
    );
    ell(m, 0.16 * w, 0.6 * h, 0, 0.14 * w, 0.12 * h, 0.22 * d, T.skin, {
      seg: 8,
      rings: 5,
    });
    f.box(0.3, 0.56, 0, 0.26, 0.08, 0.6, T.white);
    for (const sz of [-1, 1]) {
      stick(
        m,
        [-0.34 * w, 0.4 * h, sz * 0.3 * d],
        [-0.47 * w, 0.95 * h, sz * 0.34 * d],
        0.025 * w,
        T.chrome,
      );
      stick(
        m,
        [-0.32 * w, 0.14 * h, sz * 0.38 * d],
        [0.2 * w, 0.4 * h, sz * 0.3 * d],
        0.022 * w,
        T.chrome,
      );
      stick(
        m,
        [0.32 * w, 0.14 * h, sz * 0.38 * d],
        [-0.2 * w, 0.4 * h, sz * 0.3 * d],
        0.022 * w,
        T.chrome,
      );
    }
    stick(
      m,
      [-0.47 * w, 0.96 * h, -0.34 * d],
      [-0.47 * w, 0.96 * h, 0.34 * d],
      0.035 * w,
      T.hotPink,
    );
    for (const x of [-0.34, 0.34])
      for (const z of [-1, 1]) wheel(f, x, 0.14, z * 0.43, 0.14, 0.08);
  }),
  tea_party_table: mk((f) => {
    const { m, w, d, h } = f;
    const full = m.lod === 0;
    m.cyl(0, 0.62 * h, 0, 0.47 * w, 0.47 * w, 0.08 * h, 18, T.pink);
    m.cyl(0, 0.7 * h, 0, 0.36 * w, 0.36 * w, 0.015 * h, 18, T.white);
    m.lathe(
      0,
      0,
      0,
      [
        [0.2 * w, 0],
        [0.07 * w, 0.12 * h],
        [0.1 * w, 0.62 * h],
      ],
      T.white,
      { seg: 10 },
    );
    const y = 0.72 * h;
    for (const a of [0, 1, 2, 3]) {
      const x = Math.cos(a * 1.57 + 0.4) * 0.27 * w;
      const z = Math.sin(a * 1.57 + 0.4) * 0.27 * d;
      if (full) m.cyl(x, y, z, 0.075 * w, 0.085 * w, 0.015 * h, 10, T.sky);
      m.cyl(x, y + 0.014 * h, z, 0.038 * w, 0.052 * w, 0.075 * h, 8, T.white);
    }
    // teapot and a cake
    ell(
      m,
      0,
      y + 0.11 * h,
      -0.04 * d,
      0.12 * w,
      0.11 * h,
      0.12 * d,
      T.hotPink,
      { seg: 10, rings: 6 },
    );
    ell(m, 0, y + 0.23 * h, -0.04 * d, 0.035 * w, 0.03 * h, 0.035 * d, T.gold, {
      seg: 7,
      rings: 4,
    });
    stick(
      m,
      [0.1 * w, y + 0.09 * h, -0.04 * d],
      [0.2 * w, y + 0.2 * h, -0.04 * d],
      0.022 * w,
      T.hotPink,
    );
    m.cyl(-0.02 * w, y, 0.14 * d, 0.075 * w, 0.075 * w, 0.07 * h, 10, T.cream);
    ell(
      m,
      -0.02 * w,
      y + 0.09 * h,
      0.14 * d,
      0.025 * w,
      0.028 * h,
      0.025 * d,
      T.red,
      { seg: 6, rings: 4 },
    );
    for (const sx of [-1, 1]) {
      m.cyl(sx * 0.47 * w, 0, 0, 0.03 * w, 0.03 * w, 0.42 * h, 8, T.white);
      m.cyl(
        sx * 0.47 * w,
        0.42 * h,
        0,
        0.09 * w,
        0.09 * w,
        0.09 * h,
        10,
        T.hotPink,
      );
    }
  }),
  dollhouse_small: mk((f) => dollhouse(f, T.rose, T.hotPink, 1)),
  toy_kitchen: mk((f) => {
    const { m, w, d, h } = f;
    f.box(0, 0, 0, 0.98, 0.5, 0.88, T.teal, { bevel: 0.05 });
    f.box(0, 0.5, 0, 1.0, 0.05, 0.92, T.white, { bevel: 0.015 });
    f.box(0, 0.55, -0.4, 0.98, 0.33, 0.1, T.teal);
    f.box(0, 0.88, -0.36, 1.0, 0.05, 0.2, T.white);
    // hob rings, sink and tap, a pot with its lid
    for (const x of [-0.3, -0.1])
      m.cyl(
        x * w,
        0.55 * h,
        0.14 * d,
        0.075 * w,
        0.075 * w,
        0.014 * h,
        12,
        T.dark,
      );
    m.cyl(
      -0.2 * w,
      0.55 * h,
      -0.14 * d,
      0.1 * w,
      0.11 * w,
      0.14 * h,
      12,
      T.red,
    );
    m.cyl(
      -0.2 * w,
      0.69 * h,
      -0.14 * d,
      0.115 * w,
      0.115 * w,
      0.02 * h,
      12,
      T.chrome,
    );
    ell(
      m,
      -0.2 * w,
      0.73 * h,
      -0.14 * d,
      0.025 * w,
      0.02 * h,
      0.025 * d,
      T.dark,
      { seg: 6, rings: 4 },
    );
    f.box(0.24, 0.55, 0.06, 0.3, 0.02, 0.44, T.steel, { mat: 'metal' });
    stick(
      m,
      [0.24 * w, 0.55 * h, -0.24 * d],
      [0.24 * w, 0.72 * h, -0.24 * d],
      0.018 * w,
      T.chrome,
    );
    stick(
      m,
      [0.24 * w, 0.72 * h, -0.24 * d],
      [0.24 * w, 0.7 * h, -0.02 * d],
      0.018 * w,
      T.chrome,
    );
    // oven door, knobs, clock and utensils
    const z = 0.44 * d + 0.008;
    print(m, -0.2 * w, 0.2 * h, z, 0.4 * w, 0.26 * h, T.white);
    print(m, -0.2 * w, 0.19 * h, z + 0.008, 0.3 * w, 0.16 * h, T.dark);
    print(m, 0.24 * w, 0.21 * h, z, 0.34 * w, 0.3 * h, T.plastic);
    for (let i = 0; i < 4; i++)
      dot(
        m,
        (-0.33 + i * 0.13) * w,
        0.42 * h,
        z,
        0.028 * w,
        i % 2 ? T.red : T.yellow,
        8,
      );
    dot(m, -0.2 * w, 0.77 * h, -0.35 * d + 0.008, 0.075 * w, T.yellow, 12);
    print(m, -0.2 * w, 0.79 * h, -0.35 * d + 0.016, 0.01 * w, 0.06 * h, T.dark);
    for (let i = 0; i < 3; i++)
      print(
        m,
        (0.1 + i * 0.11) * w,
        0.73 * h,
        -0.35 * d + 0.008,
        0.035 * w,
        0.2 * h,
        STOCK[i + 2],
      );
    for (let i = 0; i < 3; i++)
      ell(
        m,
        (-0.3 + i * 0.28) * w,
        0.965 * h,
        -0.36 * d,
        0.05 * w,
        0.045 * h,
        0.07 * d,
        STOCK[i * 2],
        { seg: 7, rings: 4 },
      );
  }),
  play_tent: mk((f) => {
    const { m, w, d, h } = f;
    const r = 0.5 * Math.min(w, d);
    // a six-sided striped tent with a door flap and a pennant
    const at = (i: number, k: number, y: number): Vec3 => {
      const a = ((i + 0.5) / 8) * Math.PI * 2 + Math.PI / 8;
      return [Math.cos(a) * k * w * 0.53, y * h, Math.sin(a) * k * d * 0.53];
    };
    for (let i = 0; i < 8; i++) {
      const c = i % 2 ? T.white : T.red;
      const paint = i % 2 === 0;
      const n = at(i + 0.5, 1, 0);
      m.quad(
        at(i, 1, 0),
        at(i + 1, 1, 0),
        at(i + 1, 0.86, 0.42),
        at(i, 0.86, 0.42),
        c,
        [n[0], 0.3, n[2]],
        paint,
      );
      m.tri(
        at(i, 0.86, 0.42),
        at(i + 1, 0.86, 0.42),
        [0, 0.9 * h, 0],
        c,
        [n[0], 0.8, n[2]],
        paint,
      );
      m.tri(
        at(i, 0.9, 0.44),
        at(i + 1, 0.9, 0.44),
        at(i + 0.5, 0.93, 0.35),
        T.yellow,
        [n[0], 0.5, n[2]],
      );
    }
    const z = 0.49 * d + 0.012;
    m.tri(
      [-0.18 * w, 0, z],
      [0.18 * w, 0, z],
      [0, 0.42 * h, z * 0.9],
      T.dark,
      [0, 0, 1],
    );
    m.cyl(0, 0.86 * h, 0, r * 0.04, r * 0.04, 0.14 * h, 6, T.wood);
    m.tri(
      [0.01, h, 0],
      [0.01, 0.92 * h, 0],
      [r * 0.42, 0.96 * h, 0],
      T.yellow,
      [0, 0, 1],
    );
    m.tri(
      [0.01, h, 0],
      [0.01, 0.92 * h, 0],
      [r * 0.42, 0.96 * h, 0],
      T.yellow,
      [0, 0, -1],
    );
  }),
  dollhouse_large: mk((f) => dollhouse(f, T.cream, T.purple, 2)),
  toy_castle: mk((f) => castle(f, T.stone, T.red, 1)),
  playhouse_cottage: mk((f) => {
    house(f, T.cream, T.red, T.blue);
    f.box(0.3, 0.6, -0.16, 0.12, 0.34, 0.12, T.brick);
    f.box(0.3, 0.94, -0.16, 0.15, 0.04, 0.15, T.white);
    f.box(0, 0, 0.56, 0.5, 0.05, 0.14, T.wood);
    const z = 0.5 * f.d + 0.008;
    for (const sx of [-1, 1]) {
      print(
        f.m,
        sx * 0.3 * f.w,
        0.22 * f.h,
        z + 0.016,
        0.22 * f.w,
        0.06 * f.h,
        T.woodDark,
      );
      for (let i = -1; i <= 1; i++)
        dot(
          f.m,
          (sx * 0.3 + i * 0.07) * f.w,
          0.26 * f.h,
          z + 0.024,
          0.025 * f.w,
          [T.red, T.yellow, T.hotPink][i + 1],
          6,
        );
    }
    dot(f.m, 0, 0.72 * f.h, z, 0.07 * f.w, T.sky, 12);
  }),
  dollhouse_mansion: mk((f) => dollhouse(f, T.cream, T.navy, 3)),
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
    const { m, w, d, h } = f;
    f.box(0, 0.1, 0.28, 0.9, 0.04, 0.44, T.steel, { mat: 'metal' });
    for (const sx of [-1, 1]) {
      stick(
        m,
        [sx * 0.4 * w, 0.12 * h, -0.36 * d],
        [sx * 0.4 * w, 0.94 * h, -0.42 * d],
        0.045 * w,
        T.blue,
      );
      m.cyl(
        sx * 0.42 * w,
        0.11 * h,
        -0.34 * d,
        0.11 * h,
        0.11 * h,
        0.14 * w,
        10,
        T.rubber,
        { axis: 'x' },
      );
      m.cyl(
        sx * 0.5 * w,
        0.11 * h,
        -0.34 * d,
        0.05 * h,
        0.05 * h,
        0.012,
        8,
        T.yellow,
        { axis: 'x' },
      );
    }
    for (const y of [0.3, 0.55, 0.8])
      stick(
        m,
        [-0.4 * w, y * h, -0.39 * d],
        [0.4 * w, y * h, -0.39 * d],
        0.03 * w,
        T.blue,
      );
    stick(
      m,
      [-0.4 * w, 0.95 * h, -0.42 * d],
      [0.4 * w, 0.95 * h, -0.42 * d],
      0.045 * w,
      T.dark,
    );
    parcel(m, 0, 0.14 * h, 0.1 * d, 0.7 * w, 0.3 * h, 0.7 * d, T.cardboard);
    parcel(
      m,
      0.02 * w,
      0.44 * h,
      0.04 * d,
      0.56 * w,
      0.24 * h,
      0.54 * d,
      T.red,
    );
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
    const { m, w, d, h } = f;
    f.box(0, 0.02, 0, 0.94, 0.96, 0.94, T.wood);
    for (const y of [0.0, 0.88]) f.box(0, y, 0, 1.0, 0.12, 1.0, T.woodDark);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        f.box(sx * 0.455, 0.11, sz * 0.455, 0.1, 0.77, 0.1, T.woodDark);
    const z = 0.47 * d + 0.012;
    for (const k of [-1, 1])
      m.xf(
        0,
        0.5 * h,
        z,
        () =>
          m.box(
            0,
            -0.03 * h,
            0,
            0.98 * w,
            0.06 * h,
            0.024 + k * 0.006,
            T.woodDark,
            { hard: true },
          ),
        0,
        0,
        k * 0.68,
      );
    print(m, 0, 0.5 * h, z + 0.028, 0.4 * w, 0.24 * h, T.white);
    star(m, 0, 0.5 * h, z + 0.036, 0.09 * h, T.red);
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
    const { m, w, d, h } = f;
    pill(
      m,
      -0.12 * w,
      0.14 * h,
      0,
      0.62 * w,
      0.3 * h,
      0.76 * d,
      T.yellow,
      false,
      0.3,
      0.8,
    );
    pod(m, -0.34 * w, 0.42 * h, 0, 0.2 * w, 0.14 * h, 0.7 * d, T.yellow);
    pod(m, -0.2 * w, 0.42 * h, 0, 0.12 * w, 0.22 * h, 0.34 * d, T.dark);
    for (const sz of [-1, 1])
      for (const x of [-0.34, 0.08])
        stick(
          m,
          [x * w, 0.42 * h, sz * 0.3 * d],
          [x * w, 0.95 * h, sz * 0.3 * d],
          0.022 * w,
          T.dark,
        );
    f.box(-0.13, 0.93, 0, 0.5, 0.07, 0.72, T.yellow, { bevel: 0.03 });
    ell(m, -0.13 * w, 1.02 * h, 0, 0.04 * w, 0.04 * h, 0.08 * d, T.orange, {
      seg: 8,
      rings: 4,
    });
    stick(m, [0.04 * w, 0.44 * h, 0], [0.0, 0.64 * h, 0], 0.012 * w, T.dark);
    for (const sz of [-1, 1])
      f.box(0.27, 0.04, sz * 0.24, 0.05, 0.98, 0.08, T.steelDark);
    for (const y of [0.3, 0.9]) f.box(0.29, y, 0, 0.04, 0.07, 0.5, T.steelDark);
    for (const sz of [-1, 1])
      f.box(0.4, 0.02, sz * 0.2, 0.22, 0.05, 0.1, T.chrome);
    parcel(m, 0.41 * w, 0.075 * h, 0, 0.18 * w, 0.3 * h, 0.6 * d, T.cardboard);
    for (const z of [-1, 1]) {
      wheel(f, -0.28, 0.16, z * 0.42, 0.16, 0.14, T.rubber, T.yellow);
      wheel(f, 0.14, 0.13, z * 0.42, 0.13, 0.14, T.rubber, T.yellow);
    }
  }),
  storefront_kiosk: mk((f) => {
    const { m, w, d, h } = f;
    f.box(0, 0, 0, 0.95, 0.42, 0.88, T.yellow, { bevel: 0.05 });
    f.box(0, 0.42, 0, 0.99, 0.05, 0.93, T.white, { bevel: 0.015 });
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        m.cyl(
          sx * 0.42 * w,
          0.47 * h,
          sz * 0.38 * d,
          0.025 * w,
          0.025 * w,
          0.34 * h,
          8,
          T.white,
        );
    // striped awning roof with a scalloped edge
    const n = 9;
    for (let i = 0; i < n; i++) {
      const x0 = (-0.5 + i / n) * w;
      const x1 = (-0.5 + (i + 1) / n) * w;
      const c = i % 2 ? T.white : T.red;
      for (const sz of [-1, 1]) {
        m.quad(
          [x0, 0.8 * h, sz * 0.5 * d],
          [x1, 0.8 * h, sz * 0.5 * d],
          [x1, h, 0],
          [x0, h, 0],
          c,
          [0, 1, sz],
        );
        m.tri(
          [x0, 0.8 * h, sz * 0.5 * d],
          [x1, 0.8 * h, sz * 0.5 * d],
          [(x0 + x1) / 2, 0.74 * h, sz * 0.5 * d],
          c,
          [0, 0, sz],
        );
      }
    }
    for (const sx of [-1, 1])
      m.tri(
        [sx * 0.5 * w, 0.8 * h, 0.5 * d],
        [sx * 0.5 * w, 0.8 * h, -0.5 * d],
        [sx * 0.5 * w, h, 0],
        T.red,
        [sx, 0, 0],
      );
    for (let i = 0; i < 4; i++)
      goods(
        m,
        (['teddy', 'jar', 'ball', 'robot'] as const)[i],
        (-0.3 + i * 0.2) * w,
        0.47 * h,
        0.14 * d,
        0.14 * w,
        0.2 * h,
        0.2 * d,
        STOCK[i * 2],
        i,
      );
    print(m, 0, 0.22 * h, 0.44 * d + 0.008, 0.6 * w, 0.22 * h, T.white);
    for (let i = -1; i <= 1; i++)
      star(m, i * 0.18 * w, 0.22 * h, 0.44 * d + 0.016, 0.08 * h, STOCK[i + 2]);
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
        shelfUnit(f.m, f.w / 3.01, f.d, f.h, 3, stock, T.light, sign, k, 1.8),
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
                // the back run shows mostly from above
                sz < 0 ? 2 : 3,
                stocks[(k + (sz > 0 ? 0 : 1)) % 2],
                T.light,
                T.red,
                k + (sz > 0 ? 1 : 0),
                3,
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
  const { m, w, d, h } = f;
  const r = Math.min(w, d);
  const sides = m.lod === 0 ? 12 : 7;
  f.box(0, 0, 0, 0.72, 0.4, 0.72, wall);
  for (let i = 0; m.lod === 0 && i < 5; i++)
    for (const sz of [-1, 1])
      f.box(-0.24 + i * 0.12, 0.4, sz * 0.32, 0.07, 0.07, 0.07, wall);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      // round towers with pointed roofs and gold finials
      m.cyl(
        sx * 0.37 * w,
        0,
        sz * 0.37 * d,
        0.12 * r,
        0.105 * r,
        0.68 * h,
        sides,
        wall,
      );
      m.cyl(
        sx * 0.37 * w,
        0.66 * h,
        sz * 0.37 * d,
        0.13 * r,
        0.13 * r,
        0.06 * h,
        sides,
        wall,
      );
      m.cyl(
        sx * 0.37 * w,
        0.72 * h,
        sz * 0.37 * d,
        0.135 * r,
        0.004,
        0.24 * h,
        sides,
        roof,
      );
      if (m.lod === 0)
        ell(
          m,
          sx * 0.37 * w,
          0.975 * h,
          sz * 0.37 * d,
          0.025 * r,
          0.025 * h,
          0.025 * r,
          T.gold,
          { seg: 6, rings: 4 },
        );
      print(
        m,
        sx * 0.37 * w,
        0.52 * h,
        sz * 0.37 * d + 0.118 * r,
        0.05 * r,
        0.1 * h,
        T.glassDark,
      );
    }
  m.cyl(0, 0.4 * h, -0.04 * d, 0.2 * r, 0.19 * r, 0.32 * h, sides, wall);
  m.cyl(0, 0.72 * h, -0.04 * d, 0.25 * r, 0.004, 0.24 * h, sides, roof);
  if (kind > 1) {
    stick(m, [0, 0.94 * h, -0.04 * d], [0, h, -0.04 * d], 0.008 * r, T.wood);
    prism(
      m,
      [
        [0, 0.95 * h],
        [0.14 * r, 0.975 * h],
        [0, h],
      ],
      0.006 * r,
      T.yellow,
    );
  }
  // arched gate, windows
  const z = 0.36 * d + 0.008;
  print(m, 0, 0.11 * h, z, 0.18 * w, 0.22 * h, T.woodDark);
  dot(m, 0, 0.22 * h, z + 0.012, 0.09 * w, T.woodDark, 12);
  for (const sx of [-1, 1])
    print(m, sx * 0.19 * w, 0.25 * h, z, 0.07 * w, 0.11 * h, T.glassDark);
}
