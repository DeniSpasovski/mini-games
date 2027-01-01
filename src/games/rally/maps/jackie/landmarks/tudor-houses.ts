/**
 * Kew Gardens' Tudor houses, drawn after the street: a steep half-timbered gable to the front, grouped dark-framed
 * casements, a pent roof or door hood over the ground floor and a tall brick chimney.
 */
import { Matrix4 } from 'three';
import { hash3 } from '../../../../../shared/rng';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';
import {
  casement,
  hipRoof,
  panel,
  roofUv,
  shade,
  type Out,
  type P2,
  type V3,
  type Win,
} from './kew-draw';
import type { HouseStyle } from './kew-styles';

/** A rectangle of the footprint, in the frame of its minimum-area rectangle. */
interface Wing {
  u: number;
  v: number;
  w: number;
  d: number;
}

interface House {
  s: { bin: number; rect: number[] };
  st: HouseStyle;
  base: number;
  ridge: number;
  /** Eaves height. */
  E: number;
}

/** A wing seen from the street: width along it, depth, and its frame (x right, y up, z out of the front). */
interface Front {
  W: number;
  D: number;
  m: Matrix4;
  /** How far forward its front wall stands. */
  ahead: number;
}

const FOOT = 2.5;
/** Top of the ground floor. */
const SPLIT = 3.1;
const TILE: MatKey = 'paleBrick';
const OVER = 0.35;
/** Wings narrower than this carry one gable over the whole front. */
const NARROW = 8.5;
const EAVES = '#cfc8b8';

/** A front gable of a wide house: its middle, width and peak. */
interface Bay {
  gx: number;
  gw: number;
  peak: number;
}

/** How far the wall under a wide house's gable stands forward. */
const BAY = 0.35;

const roll = (h: House, i: number): number =>
  hash3(h.s.bin, i, 5, 911) / 4294967296;

/** Room for windows between the ground floor and the eaves (not on the low cottages). */
const upstairs = (h: House): boolean => h.E >= SPLIT + 1.6;

function bays(h: House, f: Front): Bay[] {
  const { E, ridge } = h;
  if (f.W < NARROW) return [];
  const hw = f.W / 2;
  const side = roll(h, 7) > 0.5 ? 1 : -1;
  const big = Math.min(f.W * 0.55, 6.2);
  const out: Bay[] = [
    { gx: side * Math.max(0, hw - big / 2 - 0.5), gw: big, peak: ridge - 0.3 },
  ];
  if (f.W - big > 4.6) {
    const gw = Math.min(3.6, f.W - big - 1.4);
    out.push({
      gx: -side * (hw - gw / 2 - 0.5),
      gw,
      peak: E + (ridge - E) * 0.68,
    });
  }
  return out;
}

/** Where the front door goes: clear of the gable bays if the wall has room, else on the big bay's own wall. */
function doorPlace(h: House, f: Front): { x: number; bay?: Bay } {
  const hw = f.W / 2;
  const side = roll(h, 1) > 0.5 ? 1 : -1;
  const list = bays(h, f);
  const clear = (x: number) =>
    list.every((b) => Math.abs(x - b.gx) > b.gw / 2 + 0.55);
  const spots = [side * (hw - 0.95), -side * (hw - 0.95), 0];
  if (list.length === 2) {
    const [a, b] = list[0].gx < list[1].gx ? list : [list[1], list[0]];
    spots.push((a.gx + a.gw / 2 + b.gx - b.gw / 2) / 2);
  }
  const x = spots.find(clear);
  if (x !== undefined) return { x };
  const bay = list[0];
  return { x: bay.gx + side * (bay.gw / 2 - 0.75), bay };
}

const rect = (s0: number, y0: number, s1: number, y1: number): P2[] => [
  [s0, y0],
  [s1, y0],
  [s1, y1],
  [s0, y1],
];

function frontOf(h: House, wg: Wing): Front {
  const [cx, cz, , , ang] = h.s.rect;
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  const x = cx + wg.u * c - wg.v * sn;
  const z = cz + wg.u * sn + wg.v * c;
  const want = (h.st.front * Math.PI) / 180;
  const fx = Math.sin(want);
  const fz = -Math.cos(want);
  // The side of the rectangle that looks closest to the street.
  const sides: [number, number, number, number][] = [
    [-sn, c, wg.w, wg.d],
    [sn, -c, wg.w, wg.d],
    [c, sn, wg.d, wg.w],
    [-c, -sn, wg.d, wg.w],
  ];
  const [nx, nz, W, D] = sides.reduce((a, b) =>
    b[0] * fx + b[1] * fz > a[0] * fx + a[1] * fz ? b : a,
  );
  const m = new Matrix4().set(
    nz,
    0,
    nx,
    x,
    0,
    1,
    0,
    h.base,
    -nx,
    0,
    nz,
    z,
    0,
    0,
    0,
    1,
  ); // fmt: skip
  return { W, D, m, ahead: x * nx + z * nz + D / 2 };
}

/** One wall plane with its windows cut out and drawn. */
function wall(
  o: Out,
  h: House,
  m: Matrix4,
  key: MatKey,
  color: string,
  s0: number,
  s1: number,
  y0: number,
  y1: number,
  wins: Win[],
): void {
  panel(
    o,
    key,
    rect(s0, y0, s1, y1),
    wins.map((w) => rect(w.s0, w.y0, w.s1, w.y1)),
    color,
    m,
  );
  for (const w of wins) casement(o, w, h.st, m, color);
}

/** A timber surround on the street side's windows. */
function surround(o: Out, h: House, m: Matrix4, wins: Win[]): void {
  for (const w of wins) {
    beam(
      o,
      m,
      h.st.timber,
      w.s0 - 0.1,
      w.y1 + 0.05,
      w.s1 + 0.1,
      w.y1 + 0.05,
      0.1,
    ); // fmt: skip
    for (const x of [w.s0 - 0.05, w.s1 + 0.05])
      beam(o, m, h.st.timber, x, w.y0 - 0.06, x, w.y1 + 0.1, 0.1);
  }
}

/** Windows spread along a side or back wall, both floors. */
function plainWindows(len: number): Win[] {
  const n = Math.max(1, Math.floor((len - 1.5) / 3.4));
  const out: Win[] = [];
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (len / n) * (i + 0.5);
    out.push({ s0: x - 0.55, s1: x + 0.55, y0: 0.9, y1: 2.35 });
    out.push({ s0: x - 0.55, s1: x + 0.55, y0: 3.85, y1: 5.1 });
  }
  return out;
}

const turned = (m: Matrix4, a: number, x: number, z: number): Matrix4 =>
  m.clone().multiply(new Matrix4().makeRotationY(a).setPosition(x, 0, z));

/** Side and back walls, brick to the eaves. */
function sides(o: Out, h: House, f: Front): void {
  const { W, D, m } = f;
  for (const [len, mk] of [
    [D, turned(m, Math.PI / 2, W / 2, 0)],
    [D, turned(m, -Math.PI / 2, -W / 2, 0)],
    [W, turned(m, Math.PI, 0, -D / 2)],
  ] as const)
    wall(
      o,
      h,
      mk,
      'paleBrick',
      h.st.brick,
      -len / 2,
      len / 2,
      -FOOT,
      h.E,
      plainWindows(len).filter((w) => w.y1 < h.E - 0.2),
    );
}

/** A flat timber strip on a wall, from (x0, y0) to (x1, y1). */
function beam(
  o: Out,
  m: Matrix4,
  color: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width = 0.14,
): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const mm = m
    .clone()
    .multiply(
      new Matrix4()
        .makeTranslation(x0, y0, 0)
        .multiply(new Matrix4().makeRotationZ(Math.atan2(y1 - y0, x1 - x0))),
    );
  o.box('paint', [0, -width / 2, 0], [len, width / 2, 0.035], color, mm);
}

/** Upright studs every 0.6 m from `y0` up to `top(x)`, stopping at the windows. */
function studs(
  o: Out,
  m: Matrix4,
  color: string,
  s0: number,
  s1: number,
  y0: number,
  top: (x: number) => number,
  wins: Win[],
): void {
  const n = Math.max(1, Math.round((s1 - s0) / 0.6));
  for (let i = 0; i <= n; i++) {
    const x = s0 + ((s1 - s0) * i) / n;
    const y1 = top(x);
    const cut = wins
      .filter((w) => x > w.s0 - 0.12 && x < w.s1 + 0.12 && w.y0 < y1)
      .sort((a, b) => a.y0 - b.y0);
    let y = y0;
    for (const w of cut) {
      if (w.y0 - y > 0.2) beam(o, m, color, x, y, x, w.y0, 0.12);
      y = Math.max(y, w.y1);
    }
    if (y1 - y > 0.2) beam(o, m, color, x, y, x, y1, 0.12);
  }
}

/** A tiled slope from `y1` at the wall (z = z0) out and down to `y0` at z = z0 + `out`. */
function pent(
  o: Out,
  h: House,
  m: Matrix4,
  s0: number,
  s1: number,
  z0: number,
  out: number,
  y0: number,
  y1: number,
): void {
  const p: V3[] = [
    [s0, y1, z0],
    [s1, y1, z0],
    [s1, y0, z0 + out],
    [s0, y0, z0 + out],
  ];
  o.poly(TILE, p, h.st.tiles, [0, 1, 1], m, roofUv(p, [0, 1, 1]));
  o.poly('paint', p, shade(h.st.timber, 0.9), [0, -1, -1], m);
  o.box(
    'paint',
    [s0, y0 - 0.08, z0 + out - 0.05],
    [s1, y0, z0 + out],
    h.st.timber,
    m,
  ); // fmt: skip
}

function door(o: Out, h: House, m: Matrix4, x: number, hood: boolean): Win {
  const d: Win = { s0: x - 0.5, s1: x + 0.5, y0: 0.05, y1: 2.3 };
  o.box('paint', [d.s0, d.y0, -0.14], [d.s1, d.y1, -0.1], '#4a3428', m);
  for (const sx of [d.s0 - 0.07, d.s1])
    o.box('paint', [sx, 0, 0], [sx + 0.07, d.y1 + 0.07, 0.04], h.st.timber, m);
  o.box(
    'paint',
    [d.s0 - 0.35, -0.2, 0],
    [d.s1 + 0.35, 0.05, 0.7],
    '#a9a49a',
    m,
  ); // fmt: skip
  if (hood) pent(o, h, m, d.s0 - 0.4, d.s1 + 0.4, 0, 0.75, 2.45, 2.9);
  return d;
}

/** The street front below the eaves: ground floor, upper floor, their timbers. */
function frontWall(o: Out, h: House, f: Front): void {
  const { W, m } = f;
  const { st, E } = h;
  const hw = W / 2;
  const mk = turned(m, 0, 0, f.D / 2);
  const narrow = W < NARROW;
  const side = roll(h, 1) > 0.5 ? 1 : -1;
  const pentRoof = roll(h, 2) < 0.45 && upstairs(h);
  const white = st.upper === 'timber' && roll(h, 3) < 0.25;
  const place = doorPlace(h, f);
  const doorX = place.x;
  const winX = -side * (narrow ? 0.55 : hw * 0.45);
  const ww = Math.min(2.2, W - 2.4);
  const lower: Win[] = [
    { s0: winX - ww / 2, s1: winX + ww / 2, y0: 0.9, y1: 2.35 },
  ];
  if (!narrow) {
    const x = side * hw * 0.3;
    lower.push({ s0: x - 0.6, s1: x + 0.6, y0: 0.9, y1: 2.35 });
  }
  const onWall = !place.bay;
  // No window where the door stands.
  const open = onWall
    ? lower.filter((w) => w.s1 < doorX - 0.65 || w.s0 > doorX + 0.65)
    : lower;
  const key: MatKey = white ? 'render' : 'paleBrick';
  const col = white ? st.stucco : st.brick;
  panel(
    o,
    key,
    rect(-hw, -FOOT, hw, SPLIT),
    [
      ...open,
      ...(onWall
        ? [{ s0: doorX - 0.5, s1: doorX + 0.5, y0: 0.05, y1: 2.3 }]
        : []),
    ].map((w) => rect(w.s0, w.y0, w.s1, w.y1)),
    col,
    mk,
  );
  for (const w of open) casement(o, w, st, mk, col);
  surround(o, h, mk, open);
  // On a bay the door stands on the bay's wall, not behind it.
  door(o, h, turned(mk, 0, 0, onWall ? 0 : BAY), doorX, !pentRoof || !onWall);
  if (pentRoof) pent(o, h, mk, -hw, hw, 0, 0.6, SPLIT - 0.25, SPLIT + 0.3);

  const y0 = SPLIT + 0.7;
  const y1 = Math.min(E - 0.25, y0 + 1.25);
  const xs = !upstairs(h) ? [] : narrow ? [0] : [-hw * 0.48, hw * 0.48];
  const upper: Win[] = xs.map((x) => ({
    s0: x - Math.min(1.1, W / 2 - 0.8),
    s1: x + Math.min(1.1, W / 2 - 0.8),
    y0,
    y1,
  }));
  const timber = st.upper === 'timber';
  wall(
    o,
    h,
    mk,
    timber ? 'render' : 'paleBrick',
    timber ? st.stucco : st.brick,
    -hw,
    hw,
    SPLIT,
    E,
    upper,
  );
  surround(o, h, mk, upper);
  if (!timber) return;
  beam(o, mk, st.timber, -hw, SPLIT + 0.08, hw, SPLIT + 0.08, 0.2);
  beam(o, mk, st.timber, -hw, E - 0.1, hw, E - 0.1, 0.2);
  if (upstairs(h)) beam(o, mk, st.timber, -hw, y0 - 0.14, hw, y0 - 0.14, 0.12);
  studs(o, mk, st.timber, -hw + 0.08, hw - 0.08, SPLIT, () => E, upper);
}

/**
 * A front gable `gw` wide round x = `gx` on the plane z = `gz`: timbered face from the eaves to `peak`, its two roof
 * planes running back to `back` (`yE` their eaves).
 */
function gable(
  o: Out,
  h: House,
  m: Matrix4,
  gx: number,
  gw: number,
  gz: number,
  peak: number,
  back: number,
  yE: number,
): void {
  const { st, E } = h;
  const half = gw / 2;
  const mk = turned(m, 0, gx, gz);
  const rake = (x: number) =>
    peak - ((peak - yE) * Math.abs(x)) / (half + OVER) - 0.1;
  const outline: P2[] = [
    [-half, E],
    [half, E],
    [half, rake(half)],
    [0, rake(0)],
    [-half, rake(half)],
  ];
  const ww = Math.min(0.75, half - 0.5);
  const wins: Win[] =
    rake(ww) > E + 1.35 && ww > 0.35
      ? [
          {
            s0: -ww,
            s1: ww,
            y0: E + 0.3,
            y1: Math.min(E + 1.35, rake(ww) - 0.1),
          },
        ] // fmt: skip
      : [];
  const timber = st.upper === 'timber';
  const face = timber ? st.stucco : st.brick;
  panel(
    o,
    timber ? 'render' : 'paleBrick',
    outline,
    wins.map((w) => rect(w.s0, w.y0, w.s1, w.y1)),
    face,
    mk,
  );
  for (const w of wins) casement(o, w, st, mk, face);
  surround(o, h, mk, wins);
  if (timber) {
    beam(o, mk, st.timber, -half, E, half, E, 0.22);
    const collar = E + (peak - E) * 0.52;
    const cw = ((peak - collar) / (peak - yE)) * (half + OVER);
    beam(o, mk, st.timber, -cw, collar, cw, collar, 0.14);
    studs(o, mk, st.timber, -half + 0.25, half - 0.25, E, rake, wins);
  }
  for (const sx of [-1, 1]) {
    const face = turned(mk, 0, 0, 0.012);
    beam(o, face, st.timber, sx * half, rake(half), 0, rake(0), 0.24);
  }
  for (const sx of [-1, 1]) {
    const x = gx + sx * (half + OVER);
    const p: V3[] = [
      [x, yE, gz + OVER],
      [gx, peak, gz + OVER],
      [gx, peak, back],
      [x, yE, back],
    ];
    const want: V3 = [sx, 1, 0];
    const col = shade(st.tiles, sx > 0 ? 0.94 : 1);
    o.poly(TILE, p, col, want, m, roofUv(p, want));
    o.poly('paint', p, shade(st.timber, 0.9), [-sx, -1, 0], m);
    // The eaves board: without it a roof seen from the side reads as more brick wall.
    const [x0, x1] = [x - 0.04, x + 0.04];
    o.box('paint', [x0, yE - 0.14, back], [x1, yE + 0.04, gz + OVER], EAVES, m);
  }
}

/** Main roof of a narrow wing: one gable roof front to back, hipped at the rear. */
function narrowRoof(o: Out, h: House, f: Front): void {
  const { W, D, m } = f;
  const { st, E, ridge } = h;
  const rx = W / 2 + OVER;
  const rz = D / 2 + OVER;
  const yE = E - 0.25;
  const hip = -rz + Math.min(rx, rz);
  // No steeper than the gables in the street pictures.
  const peak = Math.min(ridge, E + rx * 1.3);
  gable(o, h, m, 0, W, D / 2, peak, hip, yE);
  const back: V3[] = [
    [-rx, yE, -rz],
    [rx, yE, -rz],
    [0, peak, hip],
  ];
  const want: V3 = [0, 1, -1];
  o.poly(TILE, back, shade(st.tiles, 0.9), want, m, roofUv(back, want));
}

/** The wall under a gable bay, stepped out with it: windows (the door's side left free) and its cheeks. */
function bayWalls(o: Out, h: House, f: Front, bay: Bay): void {
  const { m } = f;
  const { st, E } = h;
  const { gx, gw } = bay;
  const hd = f.D / 2;
  const step = turned(m, 0, gx, hd + BAY);
  const place = doorPlace(h, f);
  const door = place.bay?.gx === gx ? place.x - gx : null;
  const ground: Win[] = [{ s0: -0.9, s1: 0.9, y0: 0.9, y1: 2.35 }];
  if (door !== null) {
    // The window takes the half of the bay the door leaves.
    const x = -Math.sign(door) * (gw / 4);
    ground[0] = { s0: x - 0.6, s1: x + 0.6, y0: 0.9, y1: 2.35 };
  }
  wall(
    o,
    h,
    step,
    'paleBrick',
    st.brick,
    -gw / 2,
    gw / 2,
    -FOOT,
    SPLIT,
    ground,
  ); // fmt: skip
  surround(o, h, step, ground);
  const up = st.upper === 'timber';
  const y1 = Math.min(E - 0.25, SPLIT + 1.95);
  const wins: Win[] = upstairs(h)
    ? [{ s0: -0.9, s1: 0.9, y0: SPLIT + 0.7, y1 }]
    : [];
  const key: MatKey = up ? 'render' : 'paleBrick';
  wall(
    o,
    h,
    step,
    key,
    up ? st.stucco : st.brick,
    -gw / 2,
    gw / 2,
    SPLIT,
    E,
    wins,
  ); // fmt: skip
  surround(o, h, step, wins);
  if (up) {
    const y = SPLIT + 0.08;
    beam(o, step, st.timber, -gw / 2, y, gw / 2, y, 0.2);
    studs(
      o,
      step,
      st.timber,
      -gw / 2 + 0.08,
      gw / 2 - 0.08,
      SPLIT,
      () => E,
      wins,
    ); // fmt: skip
  }
  for (const sx of [-1, 1]) {
    const x = gx + (sx * gw) / 2;
    const cheek = turned(m, (sx * Math.PI) / 2, x, hd + BAY / 2);
    wall(o, h, cheek, 'paleBrick', st.brick, -BAY / 2, BAY / 2, -FOOT, E, []);
  }
}

function wideRoof(o: Out, h: House, f: Front): void {
  const { W, D, m } = f;
  const { st, E, ridge } = h;
  const yE = E - 0.25;
  const across = W >= D;
  hipRoof(
    o,
    across ? m : turned(m, Math.PI / 2, 0, 0),
    (across ? W : D) / 2 + OVER,
    (across ? D : W) / 2 + OVER,
    yE,
    ridge,
    st.tiles,
    shade(st.stucco, 0.75),
    TILE,
  );
  const hd = D / 2;
  const slope = (ridge - yE) / (Math.min(W / 2, hd) + OVER);
  for (const bay of bays(h, f)) {
    const back = Math.max(0, hd - (bay.peak - yE) / Math.max(slope, 0.6));
    bayWalls(o, h, f, bay);
    gable(o, h, m, bay.gx, bay.gw, hd + BAY, bay.peak, back, yE);
  }
}

function chimney(o: Out, h: House, f: Front): void {
  const { W, m } = f;
  const { st, E, ridge } = h;
  const side = hash3(h.s.bin, 5, 3, 911) / 4294967296 > 0.5 ? 1 : -1;
  const x = side * (W / 2 - 0.5);
  o.box(
    'paleBrick',
    [x - 0.35, E - 1, -0.55],
    [x + 0.35, ridge + 0.6, 0.35],
    st.brick,
    m,
  ); // fmt: skip
  o.box(
    'paint',
    [x - 0.42, ridge + 0.6, -0.62],
    [x + 0.42, ridge + 0.75, 0.42],
    '#8d8880',
    m,
  ); // fmt: skip
}

export function buildTudor(
  o: Out,
  s: { bin: number; rect: number[] },
  base: number,
  st: HouseStyle,
  ridge: number,
  wings: Wing[],
): void {
  const E = Math.min(st.eaves, ridge - 2.5);
  const h: House = { s, st, base, ridge, E };
  const fronts = wings.map((wg) => frontOf(h, wg));
  // The gable goes on the wing that stands furthest forward, so no other wing hides it.
  const main = fronts
    .filter((f) => f.W >= 4.5)
    .reduce((a, b) => (b.ahead > a.ahead + 0.5 ? b : a), fronts[0]);
  const slope = (ridge - E) / Math.max(1, Math.min(wings[0].w, wings[0].d) / 2);
  for (const f of fronts) {
    sides(o, h, f);
    if (f !== main) {
      const mk = turned(f.m, 0, 0, f.D / 2);
      wall(
        o,
        h,
        mk,
        'paleBrick',
        st.brick,
        -f.W / 2,
        f.W / 2,
        -FOOT,
        E,
        plainWindows(f.W).filter((w) => w.y1 < E - 0.2),
      ); // fmt: skip
      const across = f.W >= f.D;
      const short = Math.min(f.W, f.D);
      hipRoof(
        o,
        across ? f.m : turned(f.m, Math.PI / 2, 0, 0),
        Math.max(f.W, f.D) / 2 + OVER,
        short / 2 + OVER,
        E - 0.25,
        Math.min(ridge, E + (short / 2) * slope),
        st.tiles,
        shade(st.stucco, 0.75),
        TILE,
      );
      continue;
    }
    frontWall(o, h, f);
    if (f.W < NARROW) narrowRoof(o, h, f);
    else wideRoof(o, h, f);
    chimney(o, h, f);
  }
}
