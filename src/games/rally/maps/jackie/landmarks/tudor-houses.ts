/**
 * Kew Gardens' Tudor houses: their roofs as the laser scan has them (tudor-roofs.json, most are pairs under one shared
 * roof), dressed after the street: half-timbered gables, a tiled strip over a white ground floor, grouped brown-framed
 * sashes, one chimney on the party wall. And the three-storey row on Burns Street.
 *
 * Seen in street pictures: the fronts of 4079184 - 4079190 and the gables of 4079182 / 83. The other fronts and every
 * back and side are guessed from those.
 */
import { Matrix4 } from 'three';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';
import {
  panel,
  roofUv,
  shade,
  type Out,
  type P2,
  type V3,
  type Win,
} from './kew-draw';
import type { HouseStyle } from './kew-styles';
import {
  at,
  corners,
  grow,
  lineAt,
  roofFaces,
  roofHeight,
  roofLine,
  type Lin,
  type Rect,
  type Ridge,
} from './tudor-roof';
import measured from './tudor-roofs.json';

/** One measured building (scripts/realmap/nyc_tudor.py says what each number is). */
interface Measured {
  bins: number[];
  x: number;
  z: number;
  front: number;
  ground: number;
  w: number;
  d: number;
  wings: number[][];
  front_ridge?: number[];
  stem?: number[];
  hip?: number[];
  gables?: number[];
  through?: boolean;
}

/** How a front is dressed. */
type Dress =
  /** A half-timbered gable with a clipped top in the middle of a brick front. */
  | 'centre'
  /** The same with brick up to the eaves. */
  | 'centre-high'
  /** Two half-timbered gables over a strip of tiles and a white ground floor. */
  | 'twin'
  /** One tall white gable, timbers only in its top. */
  | 'white'
  /** One half-timbered gable over brick. */
  | 'timber'
  /** Brick all over (the ridge runs along the street). */
  | 'brick'
  | 'garage';

const DRESS: Record<number, Dress> = {
  4079069: 'timber',
  4079071: 'brick',
  4079073: 'timber',
  4079074: 'timber',
  4079076: 'timber',
  4079078: 'timber',
  4079079: 'garage',
  4079181: 'brick',
  4079182: 'centre-high',
  4079184: 'twin',
  4079186: 'white',
  4079187: 'twin',
  4079189: 'centre',
  4079191: 'brick',
  4521553: 'garage',
  4521557: 'garage',
};

const FOOT = 2.5;
/** Top of the ground floor. */
const SPLIT = 3.1;
/** Flat clay tiles: the shingle courses are grey, the style's colour tints them. */
const TILE: MatKey = 'shingles';
/** How far the roofs stand over the walls, and how thick their edge is. */
const OVER = 0.35;
const EDGE = 0.2;
/** Walls end this far under the roof's top: what is nailed to them stays below it. */
const UNDER = 0.15;
/** The timbered face stands this far in front of the brick. */
const PROUD = 0.05;
const WOOD = '#543c31';
const SASH = '#8b8078';
/** Panes as dark as the street's (kew-blocks.ts has the same glass). */
const PANE = '#727a84';

/** The height of the land at world x, z. */
type Land = (x: number, z: number) => number;

interface House {
  o: Out;
  st: HouseStyle;
  m: Matrix4;
  ridges: Ridge[];
  /** The land along the front over the house's ground (its lowest side): the ground floor stands on it. */
  f: number;
}

const turned = (m: Matrix4, a: number, x: number, z: number): Matrix4 =>
  m.clone().multiply(new Matrix4().makeRotationY(a).setPosition(x, 0, z));

/** A house's frame: x to the right seen from the street, y up from the ground, z to the street. */
function frame(x: number, y: number, z: number, front: number): Matrix4 {
  const a = (front * Math.PI) / 180;
  const nx = Math.sin(a);
  const nz = -Math.cos(a);
  return new Matrix4().set(nz, 0, nx, x, 0, 1, 0, y, -nx, 0, nz, z, 0, 0, 0, 1);
}

// ---------------------------------------------------------------------------------------------------------------
// Roofs.

/** Both slopes of a ridge at height `R` over u = `c`. */
const across = (R: number, k: number, c: number): Lin[] => [
  [k, 0, R - k * c],
  [-k, 0, R + k * c],
];
/** And over v = `c` (along the street). */
const along = (R: number, k: number, c: number): Lin[] => [
  [0, k, R - k * c],
  [0, -k, R + k * c],
];

/** Height where the clipped top of a centre gable starts, and its slope. */
const CLIP_AT = 9;
const CLIP_SLOPE = 1.1;
/** From the peak of a twin gable to its outer wall. */
const GABLE_SIDE = 2.4;

function ridgesOf(g: Measured, dress: Dress): Ridge[] {
  const out: Ridge[] = [];
  const [hk, h0, h1] = g.hip ?? [0, 0, 0];
  const fr = g.front_ridge;
  if (fr) {
    const [R, k, v] = fr;
    const planes = along(R, k, v);
    if (g.hip && !g.stem)
      planes.push([hk, 0, R - hk * h0], [-hk, 0, R + hk * h1]);
    out.push({ planes, within: [] });
  }
  if (g.stem) {
    const [R, k, u] = g.stem;
    const planes = across(R, k, u);
    if (g.hip) planes.push([0, hk, R - hk * h0], [0, -hk, R + hk * h1]);
    out.push({ planes, within: fr ? [[0, -1, fr[2]]] : [] });
  }
  if (g.gables && fr) {
    const [u, top, k] = g.gables;
    const R = g.through ? top : Math.min(top, fr[0]);
    for (const c of u < 0.5 ? [u] : [-u, u]) {
      const planes = across(R, k, c);
      if (dress.startsWith('centre'))
        planes.push([0, -CLIP_SLOPE, CLIP_AT + CLIP_SLOPE * (g.d / 2)]);
      const within: Lin[] = g.through ? [] : [[0, 1, -fr[2]]];
      // Twin gables stop short of the corners: the main roof comes down beside them.
      if (dress === 'twin') {
        const out = Math.sign(c);
        within.push([-out, 0, out * c + GABLE_SIDE]);
      }
      out.push({ planes, within });
    }
  }
  return out;
}

const slopeUv = (pts: V3[], n: V3): P2[] => roofUv(pts, n);

/** The roof over one rectangle of the plan: slopes, their underside and the boards along the edge. */
function roof(h: House, rect: Rect, edge = WOOD): void {
  const { o, m, st, ridges } = h;
  for (const { plane, pts } of roofFaces(ridges, rect)) {
    const n: V3 = [-plane[0], 1, -plane[1]];
    const p = pts.map(([u, v]): V3 => [u, at(plane, u, v), v]);
    const flat = Math.abs(plane[0]) + Math.abs(plane[1]) < 0.05;
    const side = n[0] > 0.1 ? 0.95 : n[2] < -0.1 ? 0.92 : 1;
    if (flat) o.poly('roofing', p, '#8f8c86', n, m);
    else o.poly(TILE, p, shade(st.tiles, side), n, m, slopeUv(p, n));
    if (!flat)
      o.poly(
        'paint',
        p.map(([x, y, z]): V3 => [x, y - EDGE, z]),
        shade(edge, 0.8),
        [-n[0], -n[1], -n[2]],
        m,
      );
  }
  const c = corners(rect);
  c.forEach((a, i) => {
    const b = c[(i + 1) % 4];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [du, dv] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const line = roofLine(ridges, a, b);
    for (let k = 1; k < line.length; k++) {
      const [s, t] = [line[k - 1], line[k]];
      const q = ([d, y]: P2, drop: number): V3 => [
        a[0] + du * d,
        y - drop,
        a[1] + dv * d,
      ];
      o.poly(
        'paint',
        [q(s, 0), q(t, 0), q(t, EDGE), q(s, EDGE)],
        edge,
        [dv, 0, -du],
        m,
      );
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Walls.

interface Wall {
  /** Its plane: x along the wall, z out of it. */
  m: Matrix4;
  s0: number;
  s1: number;
  /** The roof over it, as (x, height). */
  line: P2[];
}

/** The four walls of a rectangle: front, right, back, left. */
function wallsOf(h: House, [u0, v0, u1, v1]: Rect): Wall[] {
  const mk = (a: number, x: number, z: number, p: P2, q: P2): Wall => {
    const line = roofLine(h.ridges, p, q);
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return {
      m: turned(h.m, a, x, z),
      s0: -len / 2,
      s1: len / 2,
      line: line.map(([s, y]): P2 => [s - len / 2, y - UNDER]),
    };
  };
  const uc = (u0 + u1) / 2;
  const vc = (v0 + v1) / 2;
  return [
    mk(0, uc, v1, [u0, v1], [u1, v1]),
    mk(Math.PI / 2, u1, vc, [u1, v1], [u1, v0]),
    mk(Math.PI, uc, v0, [u1, v0], [u0, v0]),
    mk(-Math.PI / 2, u0, vc, [u0, v0], [u0, v1]),
  ];
}

const hole = (w: Win): P2[] => [
  [w.s0, w.y0],
  [w.s1, w.y0],
  [w.s1, w.y1],
  [w.s0, w.y1],
];

/** The wall's outline between two places, from `y0` up to the roof. */
function outline(w: Wall, a: number, b: number, y0: number): P2[] {
  const top = w.line.filter(([s]) => s > a + 0.01 && s < b - 0.01);
  return [
    [a, y0],
    [b, y0],
    [b, lineAt(w.line, b)],
    ...top.reverse(),
    [a, lineAt(w.line, a)],
  ];
}

/** `n` sashes side by side round `c`, if the wall has room for them under its roof. */
function sashes(w: Wall, c: number, n: number, y0: number, y1: number): Win[] {
  const half = (n * 0.82) / 2;
  const [s0, s1] = [c - half, c + half];
  if (s0 < w.s0 + 0.3 || s1 > w.s1 - 0.3) return [];
  const top = Math.min(lineAt(w.line, s0), lineAt(w.line, s1));
  return top > y1 + 0.25 ? [{ s0, s1, y0, y1 }] : [];
}

/** Double-hung sashes side by side in their hole, in a flat brown frame. */
function drawSashes(o: Out, w: Win, m: Matrix4, z0: number): void {
  const { s0, s1, y0, y1 } = w;
  const d = z0 - 0.13;
  const dark = shade(WOOD, 0.75);
  for (const [s, n] of [
    [s0, 1],
    [s1, -1],
  ])
    o.poly(
      'paint',
      [
        [s, y0, z0],
        [s, y1, z0],
        [s, y1, d],
        [s, y0, d],
      ],
      dark,
      [n, 0, 0],
      m,
    );
  o.poly(
    'paint',
    [
      [s0, y1, z0],
      [s1, y1, z0],
      [s1, y1, d],
      [s0, y1, d],
    ],
    dark,
    [0, -1, 0],
    m,
  );
  const uv: P2[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  o.poly(
    'glass',
    hole(w).map(([s, y]): V3 => [s, y, d]),
    PANE,
    [0, 0, 1],
    m,
    uv,
  );
  const z = d + 0.03;
  const n = Math.max(1, Math.round((s1 - s0) / 0.82));
  const step = (s1 - s0) / n;
  const ym = (y0 + y1) / 2;
  o.face('paint', s0, ym - 0.03, s1, ym + 0.03, z, SASH, m);
  o.face('paint', s0, y1 - 0.05, s1, y1, z, SASH, m);
  o.face('paint', s0, y0, s1, y0 + 0.07, z, SASH, m);
  for (let i = 0; i <= n; i++) {
    const s = s0 + i * step;
    const a = i ? s - 0.06 : s;
    const b = i < n ? s + 0.06 : s;
    o.face('paint', a, y0, b, y1, z, i && i < n ? WOOD : SASH, m);
  }
  // The frame on the wall's face and its sill.
  const f = z0 + 0.03;
  const t = 0.1;
  o.face('paint', s0 - t, y1, s1 + t, y1 + t, f, WOOD, m);
  o.face('paint', s0 - t, y0, s0, y1, f, WOOD, m);
  o.face('paint', s1, y0, s1 + t, y1, f, WOOD, m);
  o.ledge(
    'paint',
    [s0 - t - 0.04, y0 - 0.1, z0],
    [s1 + t + 0.04, y0, z0 + 0.08],
    WOOD,
    m,
  );
}

/** A flat timber from (x0, y0) to (x1, y1) on the face at `z`. */
function beam(
  o: Out,
  m: Matrix4,
  [x0, y0]: P2,
  [x1, y1]: P2,
  z: number,
  width: number,
): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 0.1) return;
  const nx = (-(y1 - y0) / len) * (width / 2);
  const ny = ((x1 - x0) / len) * (width / 2);
  const f = z + 0.02;
  o.poly(
    'paint',
    [
      [x0 - nx, y0 - ny, f],
      [x1 - nx, y1 - ny, f],
      [x1 + nx, y1 + ny, f],
      [x0 + nx, y0 + ny, f],
    ],
    WOOD,
    [0, 0, 1],
    m,
  );
}

/** A half-timbered face: from `a` to `b` along the wall, from `y0` up to the roof. */
interface Timber {
  a: number;
  b: number;
  y0: number;
  /** Heights of the cross beams. */
  rails: number[];
}

/** White render and timbers over the wall, round its windows. */
function timbered(h: House, w: Wall, t: Timber, wins: Win[]): void {
  const { o, st } = h;
  const mine = wins.filter(
    (q) => q.y0 > t.y0 && q.s0 > t.a - 0.01 && q.s1 < t.b + 0.01,
  );
  const shape = outline(w, t.a, t.b, t.y0);
  panel(o, 'render', shape, mine.map(hole), st.stucco, w.m, PROUD);
  // Its lower edge, seen from below.
  o.poly(
    'paint',
    [
      [t.a, t.y0, 0],
      [t.b, t.y0, 0],
      [t.b, t.y0, PROUD],
      [t.a, t.y0, PROUD],
    ],
    WOOD,
    [0, -1, 0],
    w.m,
  );
  const clear = (x: number, y: number) =>
    !mine.some((q) => x > q.s0 - 0.1 && x < q.s1 + 0.1 && y > q.y0 && y < q.y1);
  const line = (s: number) => lineAt(w.line, s);
  beam(o, w.m, [t.a, t.y0 + 0.1], [t.b, t.y0 + 0.1], PROUD, 0.2);
  // Cross beams, between the slopes of the roof and the windows.
  for (const y of t.rails) {
    const N = 24;
    const step = (t.b - t.a) / N;
    let from: number | null = null;
    for (let i = 0; i <= N; i++) {
      const s = t.a + i * step;
      const on =
        i < N && line(s + step / 2) > y + 0.1 && clear(s + step / 2, y);
      if (on && from === null) from = s;
      if (!on && from !== null) {
        beam(o, w.m, [from, y], [s, y], PROUD, 0.14);
        from = null;
      }
    }
  }
  // Studs, stopped by the windows.
  const n = Math.max(1, Math.round((t.b - t.a) / 0.72));
  for (let i = 0; i <= n; i++) {
    const s = t.a + 0.07 + ((t.b - t.a - 0.14) * i) / n;
    const top = line(s);
    let y = t.y0;
    const cut = mine
      .filter((q) => s > q.s0 - 0.12 && s < q.s1 + 0.12)
      .sort((p, q) => p.y0 - q.y0);
    for (const q of cut) {
      if (q.y0 - 0.1 - y > 0.2)
        beam(o, w.m, [s, y], [s, q.y0 - 0.1], PROUD, 0.12);
      y = q.y1 + 0.1;
    }
    if (top - y > 0.25) beam(o, w.m, [s, y], [s, top], PROUD, 0.12);
  }
  // Boards under the roof's slopes.
  const up = shape.slice(2);
  for (let i = 1; i < up.length; i++) {
    const drop = (p: P2): P2 => [p[0], p[1] - 0.14];
    beam(o, w.m, drop(up[i - 1]), drop(up[i]), PROUD + 0.005, 0.22);
  }
}

/** A wall with its windows, plain below and half-timbered where `t` says. */
function wall(
  h: House,
  w: Wall,
  key: MatKey,
  color: string,
  wins: Win[],
  timber: Timber[] = [],
  doors: Win[] = [],
): void {
  const { o } = h;
  const cut = [...wins, ...doors].map(hole);
  panel(o, key, outline(w, w.s0, w.s1, -FOOT), cut, color, w.m);
  for (const t of timber) timbered(h, w, t, wins);
  for (const q of wins) {
    const on = timber.some((t) => q.y0 > t.y0 && q.s0 > t.a && q.s1 < t.b);
    drawSashes(o, q, w.m, on ? PROUD : 0);
  }
  for (const q of doors) door(o, q, w.m);
}

function door(o: Out, d: Win, m: Matrix4): void {
  const t = 0.12;
  o.box('paint', [d.s0, d.y0, -0.14], [d.s1, d.y1, -0.08], '#5a3b2c', m);
  const pane = {
    s0: d.s0 + 0.18,
    s1: d.s1 - 0.18,
    y0: d.y1 - 0.75,
    y1: d.y1 - 0.2,
  };
  o.face('paint', pane.s0, pane.y0, pane.s1, pane.y1, -0.07, '#3d4247', m);
  for (const s of [d.s0 - t, d.s1])
    o.box('paint', [s, d.y0 - 0.05, 0], [s + t, d.y1 + t, 0.05], WOOD, m);
  o.box('paint', [d.s0, d.y1, 0], [d.s1, d.y1 + t, 0.05], WOOD, m);
  // Brick steps.
  for (const [out, y] of [
    [0.9, d.y0 - 0.2],
    [0.55, d.y0],
  ])
    o.box(
      'paleBrick',
      [d.s0 - 0.3, -FOOT, 0],
      [d.s1 + 0.3, y, out],
      '#8f6a5c',
      m,
    );
}

const doorAt = (c: number, f: number): Win => ({
  s0: c - 0.5,
  s1: c + 0.5,
  y0: f + 0.05,
  y1: f + 2.25,
});

/** A strip of tiles along a wall: from `y1` on it down to `y0`, `out` in front. */
function strip(
  h: House,
  m: Matrix4,
  s0: number,
  s1: number,
  y0: number,
  y1: number,
  out: number,
): void {
  const { o, st } = h;
  const p: V3[] = [
    [s0, y1, 0],
    [s1, y1, 0],
    [s1, y0, out],
    [s0, y0, out],
  ];
  const n: V3 = [0, out, y1 - y0];
  o.poly(TILE, p, st.tiles, n, m, slopeUv(p, n));
  o.poly(
    'paint',
    p.map(([x, y, z]): V3 => [x, y - 0.04, z]),
    shade(WOOD, 0.8),
    [0, -out, y0 - y1],
    m,
  );
  o.box('paint', [s0, y0 - 0.14, out - 0.04], [s1, y0, out], WOOD, m);
  for (const [s, k] of [
    [s0, -1],
    [s1, 1],
  ])
    o.poly(
      'paint',
      [
        [s, y1, 0],
        [s, y0, out],
        [s, y0 - 0.1, out],
        [s, y0 - 0.1, 0],
      ],
      WOOD,
      [k, 0, 0],
      m,
    );
}

const ATTIC: P2 = [6.95, 8.15];
const groundOf = ({ f }: House): P2 => [f + 0.85, f + 2.35];
const firstOf = ({ f }: House): P2 => [3.95 + 0.7 * f, 5.3 + 0.7 * f];
const splitOf = ({ f }: House): number => SPLIT + 0.8 * f;

/** Windows of a wall nobody has a picture of: evenly spread on each floor the roof leaves room for. */
function spread(h: House, w: Wall, n = 2): Win[] {
  const len = w.s1 - w.s0;
  const count = Math.max(1, Math.round(len / 4.2));
  const out: Win[] = [];
  for (const [y0, y1] of [groundOf(h), firstOf(h)])
    for (let i = 0; i < count; i++)
      out.push(...sashes(w, w.s0 + (len * (i + 0.5)) / count, n, y0, y1));
  return [...out, ...attic(w)];
}

/** The place of a wall's highest point. */
const peakOf = (w: Wall): P2 =>
  w.line.reduce((a, b) => (b[1] > a[1] + 0.01 ? b : a), [0, w.line[0][1]]);

const endsOf = (w: Wall): number =>
  Math.max(w.line[0][1], w.line[w.line.length - 1][1]);

/** A window high in a gable end. */
function attic(w: Wall): Win[] {
  const [s, y] = peakOf(w);
  return y > endsOf(w) + 1.5 ? sashes(w, s, 2, ...ATTIC) : [];
}

/** A gable end: half-timbered from its eaves up, as wide as the roof is higher than that. */
function gableEnd(h: House, w: Wall): Timber[] {
  const low = endsOf(w);
  const [s, top] = peakOf(w);
  if (top < low + 2) return [];
  const y0 = Math.max(splitOf(h) + 0.2, Math.min(low - 0.3, 6.3));
  const reach = (end: number): number => {
    let x = s;
    const step = Math.sign(end - s) * 0.05;
    while (Math.abs(end - x) > 0.06 && lineAt(w.line, x + step) > y0 + 0.02)
      x += step;
    return Math.abs(end - x) > 0.06 ? x : end;
  };
  return [{ a: reach(w.s0), b: reach(w.s1), y0, rails: [] }];
}

// ---------------------------------------------------------------------------------------------------------------
// Fronts.

function front(h: House, g: Measured, w: Wall, dress: Dress): void {
  const { o, st } = h;
  const brick = (wins: Win[], t: Timber[] = [], doors: Win[] = []) =>
    wall(h, w, 'paleBrick', st.brick, wins, t, doors);
  const row = (at: [number, number][], [y0, y1]: P2) =>
    at.flatMap(([c, n]) => sashes(w, c, n, y0, y1));
  if (dress === 'centre' || dress === 'centre-high') {
    const half = 3.3;
    const ground = row(
      [
        [-4.35, 1],
        [-1.45, 2],
        [1.45, 2],
        [4.35, 1],
      ],
      groundOf(h),
    );
    const wins = [
      ...ground,
      ...row(
        [
          [-1.45, 2],
          [1.45, 2],
        ],
        [4, 5.4],
      ),
      ...row(
        [
          [-1.05, 1],
          [1.05, 1],
        ],
        [7.1, 8.4],
      ),
    ];
    const y0 = dress === 'centre' ? splitOf(h) + 0.2 : 5.75;
    const rails = [3.95, 5.65, 6.9].filter((y) => y > y0 + 0.3);
    brick(wins, [{ a: -half, b: half, y0, rails }]);
    return;
  }
  if (dress === 'twin') {
    const u = g.gables![0];
    // White below the tiles, mirrored about the party wall: windows outside, doors inside.
    const out = g.w / 2 - 1.95;
    const wins = [
      ...row(
        [
          [-out, 3],
          [out, 3],
        ],
        groundOf(h),
      ),
      ...row(
        [
          [-u, 2],
          [u, 2],
        ],
        firstOf(h),
      ),
    ];
    const doors = [doorAt(-1.25, h.f), doorAt(1.25, h.f)];
    const t: Timber = { a: w.s0, b: w.s1, y0: splitOf(h), rails: [5.5] };
    wall(h, w, 'render', st.stucco, wins, [t], doors);
    strip(
      h,
      w.m,
      w.s0 - OVER,
      w.s1 + OVER,
      splitOf(h) - 0.35,
      splitOf(h) + 0.45,
      0.65,
    );
    return;
  }
  if (dress === 'white') {
    const wins = [
      ...row(
        [
          [-1.7, 2],
          [1.7, 2],
        ],
        groundOf(h),
      ),
      ...row([[0, 3]], firstOf(h)),
      ...row([[0, 1]], [6.9, 8.2]),
    ];
    const high = { a: -2, b: 2, y0: 8.45, rails: [] };
    wall(h, w, 'render', st.stucco, wins, [high]);
    return;
  }
  if (dress === 'garage') {
    const d: Win = { s0: -1.25, s1: 1.25, y0: h.f, y1: h.f + 2.15 };
    panel(
      o,
      'paleBrick',
      outline(w, w.s0, w.s1, -FOOT),
      [hole(d)],
      st.brick,
      w.m,
    );
    o.face('paint', d.s0, d.y0, d.s1, d.y1, -0.12, '#6e5344', w.m);
    for (const y of [0.55, 1.1, 1.6])
      o.face(
        'paint',
        d.s0,
        h.f + y - 0.03,
        d.s1,
        h.f + y + 0.03,
        -0.11,
        '#4b382e',
        w.m,
      );
    for (const [a, b] of [
      [d.s0 - 0.12, d.s0],
      [d.s1, d.s1 + 0.12],
    ])
      o.box('paint', [a, h.f, 0], [b, d.y1 + 0.12, 0.04], WOOD, w.m);
    return;
  }
  if (dress === 'timber') {
    const us = g.gables ? [-g.gables[0], g.gables[0]] : [peakOf(w)[0]];
    const doors = g.gables
      ? [doorAt(-0.75, h.f), doorAt(0.75, h.f)]
      : [doorAt(2.3, h.f)];
    const clear = (q: Win) =>
      doors.every((d) => q.s1 < d.s0 - 0.2 || q.s0 > d.s1 + 0.2);
    const wins = us.flatMap((u) => [
      ...row([[u + (g.gables ? Math.sign(u) * 0.3 : -0.9), 3]], groundOf(h)),
      ...row([[u, 3]], firstOf(h)),
      ...row([[u, 2]], ATTIC),
    ]);
    const half = g.gables ? w.s1 - 3.9 : w.s1;
    const t: Timber = {
      a: -half,
      b: half,
      y0: splitOf(h) + 0.1,
      rails: [5.65, 6.75],
    };
    brick(wins.filter(clear), [t], doors);
    return;
  }
  const n = Math.max(2, Math.round((w.s1 - w.s0) / 3.4));
  const step = (w.s1 - w.s0) / n;
  const c = Array.from({ length: n }, (_, i) => w.s0 + step * (i + 0.5));
  const mid = Math.floor(n / 2);
  const ground = c.flatMap((s, i) =>
    i === mid ? [] : sashes(w, s, 2, ...groundOf(h)),
  );
  brick(
    [
      ...ground,
      ...row(
        c.map((s) => [s, 2]),
        firstOf(h),
      ),
    ],
    [],
    [doorAt(c[mid], h.f)],
  );
  strip(h, turned(w.m, 0, c[mid], 0), -0.95, 0.95, h.f + 2.5, h.f + 2.95, 0.75);
}

/** A brick chimney through the roof at (u, v), its top `top` over the ground. */
function chimney(h: House, u: number, v: number, top: number): void {
  const { o, st, m } = h;
  const y0 = roofHeight(h.ridges, u, v) - 1.5;
  const col = shade(st.brick, 0.8);
  o.box('paleBrick', [u - 0.55, y0, v - 0.4], [u + 0.55, top, v + 0.4], col, m);
  o.box(
    'paint',
    [u - 0.63, top, v - 0.48],
    [u + 0.63, top + 0.12, v + 0.48],
    '#4f4a46',
    m,
  );
}

/** The outer walls of twin gables, where they stand out of the main roof. */
function cheeks(h: House, g: Measured): void {
  const { o, m, st } = h;
  const [u, R, k] = g.gables!;
  const [top, slope, v] = g.front_ridge!;
  const y = Math.min(R, top) - k * GABLE_SIDE;
  const back = v + (top - y) / slope;
  const v1 = g.d / 2;
  for (const out of [-1, 1]) {
    const x = out * (u + GABLE_SIDE);
    const foot = top - slope * (v1 - v);
    o.poly(
      'render',
      [
        [x, y, back],
        [x, y, v1 + PROUD],
        [x, foot, v1 + PROUD],
      ],
      st.stucco,
      [out, 0, 0],
      m,
    );
    const [a, b] = [x - 0.02, x + out * 0.14].sort((p, q) => p - q);
    o.box('paint', [a, y - 0.16, back], [b, y + 0.03, v1 + OVER], WOOD, m);
  }
}

/** A low wing: a small gable to the street where it stands forward, else a roof leaning on the house. */
function lowWing(h: House, g: Measured, rect: Rect, mean: number): void {
  const white = DRESS[g.bins[0]] === 'white';
  const key: MatKey = white ? 'render' : 'paleBrick';
  const color = white ? h.st.stucco : h.st.brick;
  const [u0, v0, u1, v1] = rect;
  const k = 1.15;
  let ridges: Ridge[];
  const gabled = v1 > g.d / 2 + 0.5;
  if (gabled) {
    const R = mean + (k * (u1 - u0)) / 4;
    ridges = [{ planes: across(R, k, (u0 + u1) / 2), within: [] }];
  } else {
    const s = 0.45;
    const lean: Lin =
      u0 >= g.w / 2 - 0.3
        ? [-s, 0, mean + (s * (u0 + u1)) / 2]
        : u1 <= -g.w / 2 + 0.3
          ? [s, 0, mean - (s * (u0 + u1)) / 2]
          : v1 <= -g.d / 2 + 0.3
            ? [0, s, mean - (s * (v0 + v1)) / 2]
            : [0, -s, mean + (s * (v0 + v1)) / 2];
    ridges = [{ planes: [lean], within: [] }];
  }
  const w: House = { ...h, ridges };
  const hidden = (x: Wall) => {
    const p: [number, number, number] = [x.m.elements[12], 0, x.m.elements[14]];
    const e = h.m.elements;
    const [dx, dz] = [p[0] - e[12], p[2] - e[14]];
    const u = dx * e[0] + dz * e[2];
    const v = dx * e[8] + dz * e[10];
    return Math.abs(u) < g.w / 2 - 0.2 && Math.abs(v) < g.d / 2 - 0.2;
  };
  wallsOf(w, rect).forEach((x, i) => {
    if (hidden(x)) return;
    const wide = x.s1 - x.s0;
    if (!gabled && i === 0 && wide > 1.3) {
      // The way in beside the house.
      const d = doorAt(0, h.f);
      if (Math.min(...x.line.map((p) => p[1])) > 2.5) {
        wall(w, x, key, color, [], [], [d]);
        return;
      }
    }
    const t =
      gabled && i === 0
        ? [{ a: x.s0, b: x.s1, y0: splitOf(h), rails: [] }]
        : [];
    const wins = wide > 2.6 ? sashes(x, 0, 2, ...groundOf(h)) : [];
    // The white house is entered through its side wings.
    const doors = white && i === 0 ? [doorAt(0, h.f)] : [];
    wall(w, x, key, color, wins, t, doors);
  });
  roof(w, grow(rect, 0.25));
}

/** The land along the front of a house `w` wide and `d` deep, over the house's own ground. */
function frontLand(m: Matrix4, w: number, d: number, land: Land): number {
  const e = m.elements;
  const at = [-0.4, -0.15, 0.15, 0.4].map((k) => {
    const [u, v] = [k * w, d / 2 + 0.6];
    return land(e[12] + e[0] * u + e[8] * v, e[14] + e[2] * u + e[10] * v);
  });
  return Math.max(0, at.reduce((a, b) => a + b) / at.length - e[13]);
}

function building(o: Out, g: Measured, st: HouseStyle, land: Land): void {
  const dress = DRESS[g.bins[0]];
  const m = frame(g.x, g.ground, g.z, g.front);
  const h: House = {
    o,
    st,
    m,
    f: frontLand(m, g.w, g.d, land),
    ridges: ridgesOf(g, dress),
  };
  const main: Rect = [-g.w / 2, -g.d / 2, g.w / 2, g.d / 2];
  // Parts under the main roof's own slopes, and low wings with a roof of their own.
  const parts: Rect[] = [main];
  for (const [u0, v0, u1, v1, y] of g.wings) {
    const under = roofHeight(h.ridges, (u0 + u1) / 2, (v0 + v1) / 2);
    const bay = v1 > g.d / 2 + 0.5 && u1 - u0 < 4.5;
    if (!bay && y > under - 1.2) parts.push([u0, v0, u1, v1]);
    else lowWing(h, g, [u0, v0, u1, v1], y);
  }
  // The part nearest the street has the front.
  const first = parts
    .filter(([u0, , u1]) => u1 - u0 > 4.5)
    .reduce((a, b) => (b[3] > a[3] ? b : a));
  parts.forEach((rect) => {
    wallsOf(h, rect).forEach((w, side) => {
      if (rect === first && side === 0) return front(h, g, w, dress);
      if (dress === 'garage') return wall(h, w, 'paleBrick', st.brick, []);
      const white = dress === 'white';
      const t = dress === 'brick' ? [] : gableEnd(h, w);
      wall(
        h,
        w,
        white ? 'render' : 'paleBrick',
        white ? st.stucco : st.brick,
        spread(h, w),
        white ? [] : t,
      );
    });
    roof(h, grow(rect, OVER));
  });
  if (dress === 'garage') return;
  if (dress === 'twin') cheeks(h, g);
  const top = g.front_ridge?.[0] ?? g.stem![0];
  const v = g.front_ridge ? g.front_ridge[2] - 0.5 : -g.d / 6;
  if (g.front_ridge)
    chimney(h, g.gables || g.bins.length > 1 ? 0 : 2.5, v, top + 1.3);
  else chimney(h, g.stem![2] + 0.6, v, top + 0.8);
}

// ---------------------------------------------------------------------------------------------------------------
// The row on Burns Street: three storeys, a flat roof behind tiled slopes, a gable through the roof on two houses.

const ROW = { deck: 12.8, eaves: 10.2, slope: 1.25, gable: 14.3, pitch: 1.2 };

function rowHouse(
  o: Out,
  s: { rect: number[] },
  base: number,
  st: HouseStyle,
  land: Land,
): void {
  const [x, z, long, short, ang] = s.rect;
  // The long side runs from the street to the back.
  const out = (st.front * Math.PI) / 180;
  let front = (Math.atan2(Math.cos(ang), -Math.sin(ang)) * 180) / Math.PI;
  if (Math.cos((front * Math.PI) / 180 - out) < 0) front += 180;
  const g: Rect = [-short / 2, -long / 2, short / 2, long / 2];
  const { deck, eaves, slope, gable, pitch } = ROW;
  const ridges: Ridge[] = [
    {
      planes: [
        [0, 0, deck],
        [0, slope, eaves + (slope * long) / 2],
        [0, -slope, eaves + (slope * long) / 2],
      ],
      within: [],
    },
  ];
  if (st.gabled) ridges.push({ planes: across(gable, pitch, 0), within: [] });
  const m = frame(x, base, z, front);
  const h: House = { o, st, m, f: frontLand(m, short, long, land), ridges };
  wallsOf(h, g).forEach((w, i) => {
    const wins: Win[] = [];
    if (i === 1 || i === 3) return wall(h, w, 'paleBrick', st.brick, wins);
    const q = short / 4 - 0.1;
    // The land falls to the back: a storey more there.
    const floors = i ? [1, 4.1, 7.2] : [0.9, 3.7, 6.4].map((y) => h.f + y);
    for (const [k, y] of floors.entries())
      for (const c of [-q, q])
        if (i || k || c < 0) wins.push(...sashes(w, c, 2, y, y + 1.35));
    if (st.gabled) wins.push(...sashes(w, 0, 2, 10.3, 11.5));
    const doors = i === 0 ? [doorAt(q, h.f)] : [];
    const t: Timber[] =
      st.gabled && i === 0 ? [{ a: w.s0, b: w.s1, y0: 9.9, rails: [] }] : [];
    wall(h, w, 'paleBrick', st.brick, wins, t, doors);
    if (i === 0)
      strip(h, turned(w.m, 0, q, 0), -0.95, 0.95, h.f + 2.5, h.f + 2.95, 0.75);
  });
  // No overhang to the neighbours.
  roof(h, [g[0], g[1] - OVER, g[2], g[3] + OVER]);
}

const GROUPS = measured as Measured[];

/** Draws the building a Tudor house belongs to, once for all of its houses. */
export function buildTudor(
  o: Out,
  s: { bin: number; rect: number[] },
  base: number,
  st: HouseStyle,
  land: Land,
): void {
  const g = GROUPS.find((q) => q.bins.includes(s.bin));
  if (!g) rowHouse(o, s, base, st, land);
  else if (g.bins[0] === s.bin) building(o, g, st, land);
}
