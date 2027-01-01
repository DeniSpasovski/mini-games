import {
  hang,
  onWall as slimWall,
  opening,
  roof,
  type Look,
} from '../house-kit';
import { CylinderGeometry, IcosahedronGeometry } from 'three';
import {
  gableRoof,
  gutter,
  onWall,
  shell,
  windowOn,
  type Side,
  type Site,
} from '../../ajvatovci/farms/build';
import { Local, type V3 } from '../../ajvatovci/hilltop/build/shapes';
import { BAYS, POST_PORCH, POST_WALL, TERRACE, type House } from './layout';

/**
 * The three buildings at Ginovci's junction, from street-level photos (by eye): the market on the right of the
 * start, the post office on the left, the long building with the porch behind the green. Each in its own frame: x
 * along the front, z out of it, y up from the floor. No real names on them: the signs are the plain words.
 */

const BROWN = '#5a3b26';
const CONCRETE = '#c9c5bb';

type Span = [number, number];

/** A board with one of the two words (lot_sign_village: market over post office), facing +z. */
function wordSign(
  l: Local,
  word: 'market' | 'post',
  [x0, x1]: Span,
  [y0, y1]: Span,
  z: number,
): void {
  l.box(
    'paint',
    [x0 - 0.04, y0 - 0.04, z - 0.05],
    [x1 + 0.04, y1 + 0.04, z],
    '#54585c',
  );
  const v0 = word === 'market' ? 0.5 : 0;
  l.fan(
    'villageSigns',
    [
      [x0, y0, z + 0.012],
      [x1, y0, z + 0.012],
      [x1, y1, z + 0.012],
      [x0, y1, z + 0.012],
    ],
    '#ffffff',
    [0, 0, 1],
    (p) => [(p[0] - x0) / (x1 - x0), v0 + ((p[1] - y0) / (y1 - y0)) * 0.5],
  );
}

/** A glazed front in a plane z: a frame round `n` panes, an optional grille of bars before them. */
function glazing(
  l: Local,
  [x0, x1]: Span,
  [y0, y1]: Span,
  z: number,
  n: number,
  frame: string,
  o: { grille?: boolean; transom?: number } = {},
): void {
  const f = 0.07;
  const bar = (a: Span, b: Span, d = 0.06) =>
    l.box('paint', [a[0], b[0], z - 0.05], [a[1], b[1], z + d], frame);
  bar([x0, x1], [y0, y0 + f]);
  bar([x0, x1], [y1 - f, y1]);
  const w = (x1 - x0 - f) / n;
  for (let i = 0; i <= n; i++) bar([x0 + i * w, x0 + i * w + f], [y0, y1]);
  if (o.transom) bar([x0, x1], [o.transom, o.transom + f]);
  for (let i = 0; i < n; i++) {
    const [a, b] = [x0 + i * w + f, x0 + (i + 1) * w];
    l.fan(
      'glass',
      [
        [a, y0 + f, z + 0.01],
        [b, y0 + f, z + 0.01],
        [b, y1 - f, z + 0.01],
        [a, y1 - f, z + 0.01],
      ],
      '#ffffff',
      [0, 0, 1],
      (p) => [(p[0] - a) / (b - a), (p[1] - y0) / (y1 - y0)],
    );
  }
  if (!o.grille) return;
  const c = '#2a2c2e';
  for (let x = x0 + 0.1; x < x1; x += 0.17)
    l.box('metal', [x - 0.008, y0, z + 0.09], [x + 0.008, y1, z + 0.106], c);
  for (const y of [y0 + 0.05, (y0 + y1) / 2, y1 - 0.05])
    l.box('metal', [x0, y - 0.012, z + 0.085], [x1, y + 0.012, z + 0.11], c);
}

/** A gable to the front: its two roof planes (ridge along z from `z0` to `z1`), the boards under their front edge. */
function frontGable(
  l: Local,
  o: {
    /** The eaves (x, y) on either side and the ridge between them. */
    left: Span;
    ridge: Span;
    right: Span;
    z0: number;
    z1: number;
    color: string;
    /** The boards along the rake: how deep, their colour and the edge strip's over them. */
    board: number;
    boards: string;
    edge: string;
    timber?: boolean;
  },
): void {
  const { ridge, z0, z1 } = o;
  for (const [x, y] of [o.left, o.right]) {
    const eave: V3[] =
      x < ridge[0]
        ? [
            [x, y, z0],
            [x, y, z1],
          ]
        : [
            [x, y, z1],
            [x, y, z0],
          ];
    l.roof(
      [
        ...eave,
        [ridge[0], ridge[1], eave[1][2]],
        [ridge[0], ridge[1], eave[0][2]],
      ],
      { color: o.color, trim: [0], soffit: '#8d8478' },
    );
    for (const [d0, d1, dz, key, c] of [
      [-0.12, 0.06, 0.05, 'metal', o.edge],
      [
        -0.12 - o.board,
        -0.1,
        0.02,
        o.timber ? 'timberPost' : 'paint',
        o.boards,
      ],
    ] as const)
      for (const k of [1, -1])
        l.fan(
          key,
          [
            [x, y + d0, z1 + (k > 0 ? dz : -0.04)],
            [ridge[0], ridge[1] + d0, z1 + (k > 0 ? dz : -0.04)],
            [ridge[0], ridge[1] + d1, z1 + (k > 0 ? dz : -0.04)],
            [x, y + d1, z1 + (k > 0 ? dz : -0.04)],
          ],
          c,
          [0, 0, k],
          (p) => [p[0], p[1]],
        );
  }
  l.box(
    'tiles',
    [ridge[0] - 0.13, ridge[1] - 0.03, z0],
    [ridge[0] + 0.13, ridge[1] + 0.09, z1],
    o.color,
  );
}

/** A stack of beer crates, `n` high: slatted sides, the bottles' necks in the top one. */
export function crates(
  l: Local,
  x: number,
  z: number,
  n: number,
  color: string,
  y0 = 0,
): void {
  const [W, D, H] = [0.2, 0.15, 0.27];
  for (let i = 0; i < n; i++) {
    const y = y0 + i * (H + 0.012);
    // (each one set down a little off the one below)
    const o = 0.012 * Math.sin(i * 5.3 + x * 7);
    const [x0, x1, z0, z1] = [x + o - W, x + o + W, z - D, z + D];
    l.box(
      'paint',
      [x0 + 0.012, y, z0 + 0.012],
      [x1 - 0.012, y + H - 0.04, z1 - 0.012],
      '#1d1a17',
    );
    for (const [a, b] of [
      [0, 0.08],
      [0.11, 0.17],
      [0.21, H],
    ])
      for (const s of [1, -1]) {
        const zf = s > 0 ? z1 : z0;
        const xf = s > 0 ? x1 : x0;
        l.box('paint', [x0, y + a, zf - 0.012], [x1, y + b, zf + 0.012], color);
        l.box('paint', [xf - 0.012, y + a, z0], [xf + 0.012, y + b, z1], color);
      }
    // The label's pale field on the long side.
    l.box(
      'paint',
      [x - 0.09, y + 0.1, z1 + 0.008],
      [x + 0.09, y + 0.19, z1 + 0.018],
      '#e8e4da',
    );
    if (i < n - 1) continue;
    for (let a = 0; a < 5; a++)
      for (let b = 0; b < 4; b++)
        l.add(
          'paint',
          new CylinderGeometry(0.012, 0.016, 0.1, 5).translate(
            x0 + 0.045 + a * 0.078,
            y + H - 0.02,
            z0 + 0.04 + b * 0.073,
          ),
          '#4b2d14',
        );
  }
}

/** A hanging basket of geraniums. */
function basket(l: Local, x: number, y: number, z: number, pot: string): void {
  l.box(
    'metal',
    [x - 0.006, y, z - 0.006],
    [x + 0.006, y + 0.45, z + 0.006],
    '#3b3d3f',
  );
  l.add(
    'paint',
    new CylinderGeometry(0.14, 0.1, 0.17, 10).translate(x, y - 0.08, z),
    pot,
  );
  for (const [dx, dy, dz, r, c] of [
    [0, 0.05, 0, 0.17, '#4d7a33'],
    [0.09, 0.08, 0.07, 0.09, '#c8203a'],
    [-0.1, 0.06, 0.05, 0.08, '#d63350'],
    [0.01, 0.14, -0.05, 0.09, '#c8203a'],
  ] as const)
    l.add(
      'leaf',
      new IcosahedronGeometry(r, 1).translate(x + dx, y + dy, z + dz),
      c,
    );
}

/**
 * The market: three small gables in a row onto the street, the last one's roof running on down over a glazed terrace;
 * shop windows with plain posters, a cold-store door, two fridges, and beer crates stacked along the front.
 */
export function market(l: Local, { b, m }: House, site: Site): void {
  const [W, D] = [b.w / 2, b.d / 2];
  const h = b.h;
  const y0 = 0.12;
  const wall = m.walls;
  const [t0, t1] = [TERRACE, W];
  l.box('wall', [-W, site.foot, -D], [t1, y0, D + 0.02], CONCRETE);
  l.box('render', [-W, y0, -D], [t0, h, D], wall);

  const roofs = BAYS.map(([x0, x1, top], i) => {
    const last = i === BAYS.length - 1;
    return {
      x0,
      x1,
      left: [x0, h + 0.1] as Span,
      ridge: [(x0 + x1) / 2, top] as Span,
      right: (last ? [t1 + 0.5, h - 0.35] : [x1, h + 0.1]) as Span,
      last,
    };
  });
  for (const r of roofs) {
    frontGable(l, {
      ...r,
      z0: -D - 0.3,
      z1: D + 0.75,
      color: m.roof,
      board: r.last ? 0.2 : 0.16,
      boards: r.last ? '#4a4a50' : '#e6e2d8',
      edge: r.last ? '#3d3d43' : '#8f9294',
    });
    // The wall up to the roof, front and back.
    const at = (x: number) => {
      const [a, c] = x < r.ridge[0] ? [r.left, r.ridge] : [r.ridge, r.right];
      return a[1] + ((x - a[0]) / (c[0] - a[0])) * (c[1] - a[1]) - 0.1;
    };
    for (const k of [1, -1])
      l.fan(
        'render',
        [
          [r.x0, h - 0.01, k * D],
          [r.x1, h - 0.01, k * D],
          [r.x1, Math.max(h, at(r.x1)), k * D],
          [r.ridge[0], at(r.ridge[0]), k * D],
          [r.x0, h, k * D],
        ],
        wall,
        [0, 0, k],
        (p) => [p[0], p[1]],
      );
    // The gutter down between two gables.
    if (!r.last)
      l.box(
        'metal',
        [r.x1 - 0.05, 0.1, D + 0.02],
        [r.x1 + 0.05, h, D + 0.12],
        '#7d8184',
      );
  }

  // First gable: two tall windows; second: the shop front with its door; plain posters behind the glass.
  const [a, c, s] = BAYS;
  const poster = (
    x0: number,
    x1: number,
    lo: number,
    hi: number,
    color: string,
    band: string,
  ) => {
    l.box('paint', [x0, lo, D + 0.012], [x1, hi, D + 0.022], color);
    const mid = lo + (hi - lo) * 0.36;
    l.box(
      'paint',
      [x0 + 0.08, mid, D + 0.02],
      [x1 - 0.08, mid + (hi - lo) * 0.3, D + 0.028],
      band,
    );
  };
  const gold = '#7a5a33';
  for (const x of [a[0] + 0.55, a[0] + 1.95]) {
    glazing(l, [x, x + 1], [0.75, 2.4], D, 1, gold);
    poster(
      x + 0.16,
      x + 0.84,
      0.95,
      2.2,
      x < a[0] + 1 ? '#e2c24a' : '#7fae74',
      '#f3efe2',
    );
  }
  const [g0, g1] = [c[0] + 0.35, c[1] - 0.3];
  glazing(l, [g0, g1], [0.75, 2.45], D, 3, gold, { transom: 2.05 });
  poster(g0 + 0.12, g0 + 1.05, 0.9, 1.98, '#8dbb84', '#f3efe2');
  poster(g1 - 1.1, g1 - 0.14, 0.9, 1.98, '#e2c24a', '#c2453a');
  l.box('brick', [g0, y0, D], [g1, 0.75, D + 0.05], '#c98a6c');
  // Third: the white door, the fridges against the wall, the board over them.
  const door = s[0] + 0.55;
  glazing(l, [door, door + 1.05], [y0, 2.35], D, 1, '#efeeea', { transom: 2 });
  for (const [x, color] of [
    [s[0] + 2.1, '#aeb3b6'],
    [s[0] + 3.05, '#c4cbd2'],
  ] as const) {
    l.box('paint', [x, y0, D + 0.04], [x + 0.85, y0 + 1.95, D + 0.72], color);
    l.box(
      'metal',
      [x + 0.08, y0 + 0.9, D + 0.72],
      [x + 0.11, y0 + 1.3, D + 0.76],
      '#54585b',
    );
  }
  wordSign(l, 'market', [s[0] + 0.75, s[0] + 3.95], [2.95, 3.48], D + 0.06);

  // Beer crates along the front, in stacks of uneven height.
  const orange = '#d2562a';
  const green = '#1d5a3a';
  for (const [x, dz, n, color] of [
    [a[0] + 0.5, 0.24, 3, green],
    [a[0] + 0.95, 0.24, 5, green],
    [a[0] + 1.4, 0.24, 5, green],
    [a[0] + 1.85, 0.24, 4, green],
    [a[0] + 1.2, 0.58, 2, green],
    [c[0] - 0.35, 0.24, 6, orange],
    [c[0] + 0.1, 0.24, 5, orange],
    [c[0] + 0.1, 0.58, 2, orange],
    [c[0] + 1.25, 0.24, 7, orange],
    [c[0] + 1.7, 0.24, 3, orange],
    [c[1] - 0.95, 0.24, 7, orange],
    [c[1] - 0.5, 0.24, 8, orange],
    [c[1] - 0.05, 0.24, 7, orange],
    [c[1] - 0.72, 0.58, 3, orange],
  ] as const)
    crates(l, x, D + dz, n, color);

  // The terrace: timber posts under the long eave, clear screens over white panels, baskets along the eave.
  const eave = (x: number) => {
    const r = roofs[roofs.length - 1];
    return (
      r.ridge[1] +
      ((x - r.ridge[0]) / (r.right[0] - r.ridge[0])) *
        (r.right[1] - r.ridge[1]) -
      0.14
    );
  };
  const post = (x: number, z: number) =>
    l.box(
      'timberPost',
      [x - 0.07, y0, z - 0.07],
      [x + 0.07, eave(x), z + 0.07],
      '#b98a5c',
    );
  const n = 4;
  for (let i = 0; i <= n; i++)
    post(t1 - 0.1, -D + 0.1 + ((2 * D - 0.2) * i) / n);
  post((t0 + t1) / 2, D - 0.1);
  const screen = (p: V3, q: V3, want: V3) => {
    const top = (v: V3) => eave(v[0]) - 0.08;
    const face = (
      key: 'paint' | 'railGlass',
      lo: number,
      hi: (v: V3) => number,
      color: string,
    ) => {
      for (const k of [1, -1])
        l.fan(
          key,
          [
            [p[0], lo, p[2]],
            [q[0], lo, q[2]],
            [q[0], hi(q), q[2]],
            [p[0], hi(p), p[2]],
          ],
          color,
          [want[0] * k, 0, want[2] * k],
          (v) => [v[0] + v[2], v[1]],
        );
    };
    face('paint', y0, () => 0.85, '#e4e3de');
    face('railGlass', 0.85, top, '#cfd8d8');
    for (const y of [0.83, top(p) < top(q) ? top(p) : top(q)])
      l.box(
        'timber',
        [Math.min(p[0], q[0]) - 0.03, y - 0.04, Math.min(p[2], q[2]) - 0.03],
        [Math.max(p[0], q[0]) + 0.03, y + 0.04, Math.max(p[2], q[2]) + 0.03],
        '#a97c50',
      );
  };
  screen([t0, 0, D - 0.1], [t1 - 0.1, 0, D - 0.1], [0, 0, 1]);
  screen([t1 - 0.1, 0, -D + 0.1], [t1 - 0.1, 0, D - 0.1], [1, 0, 0]);
  l.box('render', [t0, y0, -D], [t1 - 0.1, h - 0.3, -D + 0.12], wall);
  for (let i = 0; i < 5; i++)
    basket(
      l,
      t1 + 0.22,
      eave(t1) - 0.5,
      -D + 1 + i * 1.3,
      ['#7fb23a', '#c43a6a', '#e8e4da'][i % 3],
    );
}

/**
 * The post office: a low white house under old tiles, gables to the sides; at the front's right end a porch gable with
 * weathered boards along its edge over the open entrance and a glazed room behind bars, a low wall with a railing.
 */
export function postOffice(l: Local, { b, m }: House, site: Site): void {
  const [W, D] = [b.w / 2, b.d / 2];
  const h = b.h;
  const y0 = 0.3;
  const { x0, x1, out } = POST_PORCH;
  const zf = D + out;
  const white = m.walls;
  const free = site.free;
  shell(l, b, 'render', white, y0, h, site.foot);
  const yE = gableRoof(l, b, h, 0.42, 0.55, m.roof, {
    tiles: true,
    wallKey: 'render',
    wall: white,
  });
  for (const k of [1, -1]) gutter(l, b, k * (D + 0.55), yE, free, '#8a8f92');
  // Chimneys of bare brick.
  for (const [x, z] of [
    [-2.6, 0.4],
    [3.4, -0.5],
  ])
    l.box(
      'brick',
      [x - 0.28, h + 1, z - 0.28],
      [x + 0.28, h + 2.75, z + 0.28],
      '#c98a6c',
    );

  // The porch's floor, the glazed room at its right, the pillar and the lintel of the entrance.
  const room = x0 + 2.75;
  l.box('wall', [x0, site.foot, D], [x1, y0, zf], CONCRETE);
  l.box('render', [room, y0, D - 0.1], [x1, h, zf - 0.02], white);
  l.box('render', [x0, y0, zf - 0.4], [x0 + 0.5, h, zf - 0.02], white);
  l.box('render', [x0, 2.55, zf - 0.4], [room, h, zf - 0.02], white);
  glazing(l, [room + 0.3, x1 - 0.35], [y0 + 0.25, 2.5], zf, 2, BROWN, {
    grille: true,
    transom: 1.95,
  });
  // The entrance door and the window beside it, in the shade behind.
  glazing(l, [x0 + 1.2, x0 + 2.4], [y0, 2.4], D + 0.02, 2, BROWN, {
    transom: 2,
  });
  const over = 1.05;
  const mid = (x0 + x1) / 2;
  const half = (x1 - x0) / 2;
  const slope = 0.42;
  const top = h + 0.12 + half * slope;
  frontGable(l, {
    left: [x0 - over, top - (half + over) * slope],
    ridge: [mid, top],
    right: [x1 + over, top - (half + over) * slope],
    // (back into the main roof, where the two meet)
    z0: D - (top - h) / Math.tan(0.42) - 0.2,
    z1: zf + 0.95,
    color: m.roof,
    board: 0.42,
    boards: '#a3988a',
    edge: '#a9b9bd',
    timber: true,
  });
  for (const [z, k] of [
    [zf - 0.02, 1],
    [zf - 0.4, -1],
  ])
    l.fan(
      'render',
      [
        [x0, h - 0.01, z],
        [x1, h - 0.01, z],
        [x1, h + 0.05, z],
        [mid, top - 0.1, z],
        [x0, h + 0.05, z],
      ],
      white,
      [0, 0, k],
      (p) => [p[0], p[1]],
    );
  wordSign(
    l,
    'post',
    [mid - 1.35, mid + 1.35],
    [h - 0.12, h + 0.33],
    zf + 0.04,
  );
  // A planter before the room, two steps down to the gate.
  l.box(
    'wall',
    [x0 + 0.65, y0, zf - 1.5],
    [x0 + 1.1, y0 + 0.45, zf - 0.45],
    '#dcd8cf',
  );
  l.box(
    'wall',
    [x0 + 0.6, site.foot, zf],
    [room, y0 - 0.14, zf + 0.35],
    CONCRETE,
  );

  // The rest of the front, the street side: brown windows behind bars, a side door with the meter boxes.
  for (const x of [-W + 1.5, -W + 3.9])
    glazing(l, [x - 0.8, x + 0.8], [0.95, 2.45], D + 0.02, 2, BROWN, {
      grille: true,
    });
  const side: Side = { axis: 'x', sign: 1 };
  windowOn(l, b, side, 1.9, 1.75, 1.3, 1.6, { frame: BROWN, free });
  windowOn(l, b, side, 0.2, 2.15, 0.5, 0.7, { frame: BROWN, free });
  onWall(l, b, side, 'paint', [-2.4, -1.4], [y0, 2.4], [0, 0.05], '#55301f');
  onWall(l, b, side, 'paint', [-0.9, -0.35], [1.3, 2], [0, 0.18], '#c3c5c2');
  for (const x of [-W + 2, 0.5, W - 2])
    windowOn(l, b, { axis: 'z', sign: -1 }, x, 1.75, 1.2, 1.2, {
      frame: BROWN,
      free,
    });

  // The low wall: piers, a railing on it, the gate before the entrance, the rusty letter box.
  const z = zf + POST_WALL;
  const [w0, w1] = [-W, x1 + 0.7];
  const [gate0, gate1] = [x0 + 0.35, x0 + 2.85];
  const rust = '#4a3a32';
  const y = (x: number, at: number) => site.ground(x, at);
  const rail = (p: Span, q: Span, base: number) => {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = Math.round(len / 0.13);
    const lo = Math.min(y(...p), y(...q)) + base;
    const [ax, bx] = [Math.min(p[0], q[0]), Math.max(p[0], q[0])];
    const [az, bz] = [Math.min(p[1], q[1]), Math.max(p[1], q[1])];
    for (const dy of [0.06, 0.58])
      l.box(
        'metal',
        [ax - 0.015, lo + dy, az - 0.015],
        [bx + 0.015, lo + dy + 0.03, bz + 0.015],
        rust,
      );
    for (let i = 0; i <= n; i++) {
      const [x, v] = [
        p[0] + ((q[0] - p[0]) * i) / n,
        p[1] + ((q[1] - p[1]) * i) / n,
      ];
      l.box(
        'metal',
        [x - 0.008, lo, v - 0.008],
        [x + 0.008, lo + 0.62, v + 0.008],
        rust,
      );
    }
  };
  const pier = (x: number, v: number, tall = 1.15) => {
    const g = y(x, v);
    l.box(
      'wall',
      [x - 0.19, g - 0.4, v - 0.19],
      [x + 0.19, g + tall, v + 0.19],
      '#b9b3a6',
    );
  };
  const low = (p: Span, q: Span) => {
    const g = Math.min(y(...p), y(...q));
    l.box(
      'wall',
      [Math.min(p[0], q[0]) - 0.1, g - 0.4, Math.min(p[1], q[1]) - 0.1],
      [Math.max(p[0], q[0]) + 0.1, g + 0.45, Math.max(p[1], q[1]) + 0.1],
      '#bdb7a9',
    );
    rail(p, q, 0.45);
  };
  low([w0, z], [gate0 - 0.2, z]);
  rail([gate0, z], [gate1, z], 0.12);
  low([gate1 + 0.2, z], [w1, z]);
  low([w1, z], [w1, D - 0.5]);
  for (const x of [w0, gate0 - 0.1, gate1 + 0.1, w1]) pier(x, z);
  pier(w1, D - 0.5);
  const g = y(gate0, z);
  l.box(
    'paint',
    [gate0 - 0.34, g + 1, z + 0.2],
    [gate0 + 0.02, g + 1.42, z + 0.45],
    '#8a4a30',
  );
}

/**
 * The long building behind the green: one floor, white, a tiled gable roof with a small gable of its own over the porch
 * before the door, brown posts under it; lower rooms under older tiles at its left end.
 */
export function porchHouse(l: Local, { b, m, front }: House, site: Site): void {
  const s: Side = { axis: 'z', sign: front };
  const [W, D] = [b.w / 2, b.d / 2];
  const y0 = 0.35;
  const brown = '#5b3f31';
  const look: Look = {
    far: false,
    frame: '#efeeea',
    shutter: '#e2e0d8',
    seed: 5,
    up: true,
  };
  const [x0, x1] = [-W + 5.6, W];
  /** A part of it from x = `a` to `c`, in a frame of its own. */
  const part = (a: number, c: number, d: number, h: number) => {
    const x = (a + c) / 2;
    const [co, si] = [Math.cos(l.site.yaw), Math.sin(l.site.yaw)];
    return {
      b: { ...b, w: c - a, d, h },
      l: new Local(
        l.frame.bucket,
        l.frame.tile,
        { x: l.site.x + x * co, z: l.site.z + x * si, yaw: l.site.yaw },
        l.baseY,
      ),
    };
  };
  const wall = { key: 'render', color: m.walls } as const;
  const main = part(x0, x1, b.d, b.h);
  shell(main.l, main.b, 'render', m.walls, y0, b.h, site.foot);
  roof(main.l, main.b, { clay: '#b56d4b', clip: 0, pitch: 0.44 }, wall);
  const low = part(-W, x0, b.d - 3, 2.7);
  shell(low.l, low.b, 'render', m.walls, y0, 2.7, site.foot);
  roof(low.l, low.b, { clay: '#80604f', clip: 0, pitch: 0.36 }, wall);
  // Its front, left to right: windows with their bars, the door and the wide panes under the porch, one barred window.
  const face = { ...b, w: b.w };
  for (const [u, w] of [
    [-3.1, 1.25],
    [-1.5, 1.25],
  ])
    opening(l, face, s, u, [1.05, 2.65], w, look, { leaves: 3 });
  opening(
    l,
    face,
    s,
    1.5,
    [0.5, 2.6],
    1.9,
    { ...look, frame: brown },
    { box: false },
  );
  opening(
    l,
    face,
    s,
    3.35,
    [y0, 2.6],
    1.15,
    { ...look, frame: brown },
    { box: false },
  );
  opening(
    l,
    face,
    s,
    5,
    [0.5, 2.6],
    1.5,
    { ...look, frame: brown },
    { box: false },
  );
  const end: Side = { axis: 'x', sign: 1 };
  const bars = (side: Side, u: number) => {
    opening(l, face, side, u, [1.3, 2.45], 1, look, { box: false });
    for (let k = -0.4; k < 0.45; k += 0.16)
      slimWall(
        l,
        face,
        side,
        'metal',
        [u + k - 0.01, u + k + 0.01],
        [1.25, 2.5],
        [0.1, 0.12],
        '#2f3235',
      );
  };
  bars(s, 7.9);
  for (const u of [-3, 2.6]) bars(end, u);
  hang(l, face, s, 'ac', 6.75, 2.35);
  for (const u of [-6.5, -2, 3, 7])
    opening(l, face, { axis: 'z', sign: -front }, u, [1.4, 2.4], 1, look);
  for (const u of [-W + 1.5, -W + 3.9])
    opening(low.l, low.b, s, u + W - 2.8, [1, 2.3], 1.15, look);

  // The porch: a tiled gable out over two steps, on brown posts.
  const deep = 2.4;
  const [p0, p1] = [0.1, 6];
  onWall(
    l,
    b,
    s,
    'wall',
    [p0 - 0.2, p1 + 0.2],
    [site.foot, y0 - 0.04],
    [0, deep],
    '#b8b4aa',
  );
  onWall(
    l,
    b,
    s,
    'wall',
    [p0 - 0.2, p1 + 0.2],
    [site.foot, 0.14],
    [0, deep + 0.35],
    '#b0aca2',
  );
  const ph = 2.75;
  const mid = part(p0, p1, D + deep, ph);
  // (its ridge runs back into the main roof)
  const [co, si] = [Math.cos(l.site.yaw), Math.sin(l.site.yaw)];
  const back = (front * (D + deep)) / 2;
  const gl = new Local(
    l.frame.bucket,
    l.frame.tile,
    {
      x: mid.l.site.x - back * si,
      z: mid.l.site.z + back * co,
      yaw: l.site.yaw,
    },
    l.baseY,
  );
  roof(
    gl,
    mid.b,
    { clay: '#b56d4b', clip: 0, pitch: 0.44, cross: true },
    wall,
    0.35,
  );
  onWall(
    l,
    b,
    s,
    'paint',
    [p0, p1],
    [ph - 0.24, ph - 0.02],
    [deep - 0.18, deep],
    brown,
  );
  for (const u of [p0 + 0.1, p0 + 2, p1 - 2, p1 - 0.1])
    onWall(
      l,
      b,
      s,
      'paint',
      [u - 0.08, u + 0.08],
      [y0 - 0.04, ph - 0.2],
      [deep - 0.18, deep - 0.02],
      brown,
    );
}
