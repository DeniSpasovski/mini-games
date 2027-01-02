import { Vector2 } from 'three';
import {
  rectOutline,
  ringWalls,
  arc,
  type Local,
  type V2,
  type V3,
} from './common';
import type { PadDef } from '../../shared/types';
import { toWorld, type Site } from './sites';
import { CORNER_HOUSE, opening } from './start-blocks';
import { ac, fbox, footOf, win, type Body, type Face } from './start-towers';

/**
 * The yellow block of flats at the corner before the two blocks (baked building 9's footprint), from the street
 * pictures: five floors of pale yellow render over the yard, brown window frames, a rounded north corner, maroon bays
 * with balconies, a brown flat roof with dark roof boxes; a small flat-roofed yellow garage in the parking yard at its
 * north end. Local frame: x along the block (towards its north end), z across it (-z = the road side), y up from the
 * block's ground at its centre.
 */
export const CORNER_SITE: Site = {
  x: CORNER_HOUSE.x,
  z: CORNER_HOUSE.z,
  yaw: CORNER_HOUSE.angle,
};
export const CORNER: Body = { hw: CORNER_HOUSE.w / 2, hd: CORNER_HOUSE.d / 2 };
const FLOOR = 2.9;
const FLOORS = 5;
/** The roof boxes' top. */
export const CORNER_TOP = FLOORS * FLOOR + 1.9;

const YELLOW = '#ecd88f';
const PLINTH = '#bcab80';
const MAROON = '#80423a';
const FRAME = '#6b4330';
const SHUTTER = '#d8d3c4';
const ROOF = '#6a4838';
const ROOF_BOX = '#4b352b';
const RAIL = '#8b9094';
const GARAGE_WALL = '#dcbb58';
/** The rounded north corner on the road side: its radius (m). */
const ROUND = 3.2;

/** The garage in the yard, local x0, x1, z0, z1. */
export const GARAGE = [15, 20.2, -0.8, 3.6] as const;
/** The yard's outline (world x, z): along the street's verge, then back past the block's north end. */
const yardOutline = (): [number, number][] => [
  [1510.6, -1047.4],
  [1508.9, -1043.5],
  [1506.5, -1036.4],
  [1505.4, -1031],
  [1514.6, -1030],
  [1520.5, -1029],
  [1523.5, -1043],
  [1517, -1049],
];

/** The parking yard is level with the street's foot, under the block's terrace. */
export const YARD_PAD: PadDef = {
  name: 'corner_yard',
  polygon: yardOutline().flat(),
  // (a soft grassy bank into the slope behind it, no rock face)
  blend: 7,
  bank: 3,
  level: { at: [1500.3, -1038.3], lift: -0.4, road: true },
  // (no `hold`: that carries its level to the road's edge, a step there instead of the road's own bank)
  firm: true,
};

/** The cars parked in the yard: model variant, local x, z, turn from the block's axis. */
export const YARD_CARS = [
  { variant: 0, x: 26.5, z: -9.5, turn: 1.45 },
  { variant: 7, x: 21, z: -8.6, turn: 1.75 },
];

/** The young trees between the fence and the block's street face: local x, z, scale. */
export const YARD_TREES: [x: number, z: number, scale: number][] = [
  [-9.5, -6.0, 1.3],
  [-7.2, -5.6, 1],
  [-4.6, -6.1, 1.45],
  [-2.2, -5.7, 1.15],
  [1.4, -6.2, 1.35],
  [3.3, -5.6, 0.95],
  [6.4, -6.0, 1.2],
  [9.6, -6.3, 1.4],
  [11.8, -6.8, 1.1],
];

/** Scrub on the bank up from the yard to the next block's ground: world x, z, scale. */
export const BANK_BUSHES: [x: number, z: number, scale: number][] = [
  [1525.5, -1029.5, 1.4],
  [1527, -1032, 1.7],
  [1526, -1035, 1.5],
  [1528.5, -1036.5, 1.8],
  [1527.5, -1039.5, 1.6],
  [1529.5, -1041.5, 1.4],
  [1527, -1044, 1.7],
  [1525.5, -1047, 1.3],
  [1523, -1029, 1.5],
];

/** A balcony on face `f` between a0 and a1: a slab `depth` out, steel rails on posts round it. */
function balcony(
  l: Local,
  b: Body,
  f: Face,
  a0: number,
  a1: number,
  depth: number,
  y: number,
): void {
  fbox(l, b, f, 'render', a0, a1, 0, depth, y - 0.24, y, YELLOW);
  for (const h of [0.45, 0.74, 1.04])
    fbox(
      l,
      b,
      f,
      'metal',
      a0,
      a1,
      depth - 0.07,
      depth - 0.03,
      y + h,
      y + h + 0.04,
      RAIL,
    );
  const n = Math.max(2, Math.round((a1 - a0) / 1.1));
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0 - 0.04) * i) / n;
    fbox(
      l,
      b,
      f,
      'metal',
      a,
      a + 0.04,
      depth - 0.07,
      depth - 0.03,
      y,
      y + 1.08,
      RAIL,
    );
  }
  for (const a of [a0, a1 - 0.04])
    for (const h of [0.52, 1.04])
      fbox(
        l,
        b,
        f,
        'metal',
        a,
        a + 0.04,
        0,
        depth - 0.05,
        y + h,
        y + h + 0.04,
        RAIL,
      );
}

/** The block's outline: the rectangle with its road-side north corner rounded. */
function outline(): V2[] {
  const { hw, hd } = CORNER;
  return [
    [-hw, -hd],
    ...arc(hw - ROUND, -hd + ROUND, ROUND, -Math.PI / 2, 0, 6),
    [hw, hd],
    [-hw, hd],
  ];
}

/** Windows round the rounded corner: one on every other chord, on each floor. */
function roundWindows(l: Local): void {
  const pts = arc(
    CORNER.hw - ROUND,
    -CORNER.hd + ROUND,
    ROUND,
    -Math.PI / 2,
    0,
    6,
  );
  for (let i = 1; i < 6; i += 2) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const wall = {
      o: [(ax + bx) / 2, 0, (az + bz) / 2] as V3,
      n: [(bz - az) / len, 0, -(bx - ax) / len] as V3,
    };
    for (let k = 0; k < FLOORS; k++)
      opening(l, wall, -0.3, k * FLOOR + 0.9, 0.3, k * FLOOR + 2.3, {
        frame: FRAME,
      });
  }
}

/** Flat lid over the outline at height y. */
function lid(l: Local, pts: V2[], y: number, color: string, up: number): void {
  l.fan(
    'paint',
    pts.map(([x, z]): V3 => [x, y, z]),
    color,
    [0, up, 0],
    (p) => [p[0], p[2]],
  );
}

export function buildCornerHouse(
  l: Local,
  ground: (x: number, z: number) => number,
): void {
  const b = CORNER;
  const { hw, hd } = b;
  const lo = footOf(l, b, ground);
  const top = FLOORS * FLOOR;
  const pts = outline();
  ringWalls(l, pts, lo - 0.3, top, 'render', YELLOW);
  ringWalls(
    l,
    pts.map(([x, z]): V2 => [x * 1.003, z * 1.006]),
    lo - 0.3,
    0.7,
    'render',
    PLINTH,
  );
  roundWindows(l);

  for (let k = 0; k < FLOORS; k++) {
    const y = k * FLOOR;
    const sill = y + 0.9;
    const head = y + 2.3;
    // The road face (north to south): window columns, the maroon bay with balconies, windows again.
    for (const a of [6.8, 3.6, 0.4, -10.2]) {
      win(l, b, 'n', a - 0.65, a + 0.65, sill, head, { frame: FRAME });
      fbox(
        l,
        b,
        'n',
        'paint',
        a - 0.75,
        a + 0.75,
        0,
        0.12,
        head + 0.08,
        head + 0.3,
        SHUTTER,
      );
    }
    fbox(l, b, 'n', 'render', -7.6, -2.4, 0, 0.06, y, y + FLOOR, MAROON);
    win(l, b, 'n', -7.0, -5.6, y + 0.05, head, { frame: FRAME, door: true });
    win(l, b, 'n', -4.4, -3.1, sill, head, { frame: FRAME });
    if (k > 0) balcony(l, b, 'n', -7.6, -2.4, 0.95, y);
    if (k >= 3) balcony(l, b, 'n', -hw + 0.1, -8.4, 1.1, y);
    // The north end: the maroon bay with its balconies.
    fbox(l, b, 'e', 'render', -0.4, hd - 0.4, 0, 0.06, y, y + FLOOR, MAROON);
    win(l, b, 'e', 0.3, 1.8, y + 0.05, head, { frame: FRAME, door: true });
    win(l, b, 'e', 2.8, 4.1, sill, head, { frame: FRAME });
    if (k > 0) balcony(l, b, 'e', -0.4, hd - 0.4, 1.1, y);
    // The back and the south end.
    for (const a of [-8.5, -4.5, -0.5, 3.5, 8])
      win(l, b, 's', a - 0.65, a + 0.65, sill, head, { frame: FRAME });
    for (const a of [-2.6, 2.2])
      win(l, b, 'w', a - 0.6, a + 0.6, sill, head, { frame: FRAME });
  }
  ac(l, b, 'n', 5.2, FLOOR + 0.4);
  ac(l, b, 'n', 1.9, 3 * FLOOR + 0.4);
  ac(l, b, 'n', -8.8, 2 * FLOOR + 0.4);
  for (const a of [-8.1, 2.1, 8.2])
    fbox(l, b, 'n', 'metal', a - 0.06, a + 0.06, 0.03, 0.15, lo, top, FRAME);

  // The brown roof: a slab out over the walls, dark roof boxes set back on it.
  const eave = pts.map(([x, z]): V2 => [x * 1.045, z * 1.09]);
  ringWalls(l, eave, top, top + 0.35, 'paint', ROOF);
  lid(l, eave, top, '#d8cfb8', -1);
  lid(l, eave, top + 0.35, '#8c8a86', 1);
  for (const [x0, x1] of [
    [-9.5, -6.5],
    [-3, 0],
    [3.5, 6.5],
  ]) {
    l.box('render', [x0, top + 0.35, -hd + 0.6], [x1, top + 1.7, -1], ROOF_BOX);
    l.box(
      'paint',
      [x0 - 0.2, top + 1.7, -hd + 0.3],
      [x1 + 0.2, top + 1.9, -0.8],
      ROOF,
    );
    l.panel(
      'paint',
      { o: [0, 0, -hd + 0.6], n: [0, 0, -1] },
      rectOutline(
        -(x0 + x1) / 2 - 0.45,
        top + 0.7,
        -(x0 + x1) / 2 + 0.45,
        top + 1.45,
      ),
      '#2a2e33',
      { off: 0.02 },
    );
  }
  garage(l, ground);
  yard(l, ground);
}

/** Ground height at a local point, above the block's base. */
function groundAt(
  l: Local,
  x: number,
  z: number,
  ground: (x: number, z: number) => number,
): number {
  const [wx, wz] = toWorld(CORNER_SITE, x, z);
  return ground(wx, wz) - l.baseY;
}

function garage(l: Local, ground: (x: number, z: number) => number): void {
  const [x0, x1, z0, z1] = GARAGE;
  const y = groundAt(l, (x0 + x1) / 2, (z0 + z1) / 2, ground);
  l.box('render', [x0, y - 0.4, z0], [x1, y + 2.7, z1], GARAGE_WALL);
  l.box(
    'paint',
    [x0 - 0.25, y + 2.7, z0 - 0.25],
    [x1 + 0.25, y + 2.95, z1 + 0.25],
    '#8a7650',
  );
  l.box('paint', [x0 + 0.7, y, z0 - 0.04], [x0 + 3.3, y + 2.2, z0], '#77706a');
}

/** The yard's gravel, draped on the ground. */
function yard(l: Local, ground: (x: number, z: number) => number): void {
  const out = yardOutline().map(
    ([x, z]) => new Vector2(x - CORNER_SITE.x, z - CORNER_SITE.z),
  );
  l.frame.polygon('gravel', out, 0.03, '#c9c0ae', {
    lift: (x, z) => ground(CORNER_SITE.x + x, CORNER_SITE.z + z),
    step: 2,
  });
}
