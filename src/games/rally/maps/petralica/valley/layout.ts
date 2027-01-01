import type { BarrierRule, PadDef } from '../../shared/types';
import data from '../data.json';
import { villageRow } from '../village';
import {
  BLACK,
  DARK_GREEN,
  FENCE_T,
  nearPolygon,
  OLD_WOOD,
  RED_BROWN,
  STREET_END,
  turnTest,
  type FenceRun,
  type P,
} from '../ginovci/layout';
import { BARN, CORNER_SHOP, inOutbuilding } from '../ginovci/outbuilding-plans';

/**
 * The stage from the village street (ginovci/) to past the bridge over the motorway, laid out by eye from aerial and
 * street-level photos: the fences and trees of the houses along it, the railway works' cutting, a works yard, the newer
 * asphalt with its gravel shoulders, the bridge. World metres (x east, z south); `s` = metres along the stage, `t` =
 * metres to the left of its middle line. Pure: no three.js.
 */

/**
 * The stage road's middle line, every few metres. The road is drawn as a centripetal Catmull-Rom curve through the
 * route's points (world/road.ts), up to 0.8 m off the straight lines between them: gravel laid along those would bare one
 * edge of the asphalt and bury the other.
 */
const ROUTE: P[] = (() => {
  const pts = data.route as P[];
  const out: P[] = [pts[0]];
  let s = 0;
  for (let i = 1; i + 1 < pts.length && s < 1340; i++) {
    const [b, c] = [pts[i - 1], pts[i]];
    const [a, d] = [pts[i - 2] ?? b, pts[i + 1]];
    const l = Math.hypot(c[0] - b[0], c[1] - b[1]);
    s += l;
    const knot = (p: P, q: P) =>
      Math.hypot(q[0] - p[0], q[1] - p[1]) ** 0.5 || 1;
    const [ab, bc, cd] = [knot(a, b), knot(b, c), knot(c, d)];
    // Hermite tangents over the leg.
    const tangent = (k: 0 | 1): [number, number] => [
      ((b[k] - a[k]) / ab - (c[k] - a[k]) / (ab + bc) + (c[k] - b[k]) / bc) *
        bc,
      ((c[k] - b[k]) / bc - (d[k] - b[k]) / (bc + cd) + (d[k] - c[k]) / cd) *
        bc,
    ];
    const [tx, tz] = [tangent(0), tangent(1)];
    const n = Math.max(1, Math.round(l / 3));
    for (let j = 1; j <= n; j++) {
      const u = j / n;
      const at = (k: 0 | 1, [m0, m1]: [number, number]): number =>
        (2 * u ** 3 - 3 * u * u + 1) * b[k] +
        (u ** 3 - 2 * u * u + u) * m0 +
        (3 * u * u - 2 * u ** 3) * c[k] +
        (u ** 3 - u * u) * m1;
      out.push([at(0, tx), at(1, tz)]);
    }
  }
  return out;
})();
/** Half the road's width here (m). */
export const HALF = 2.8;
/** The landmark's part of the stage (m along). */
const FROM = STREET_END;
const TO = 1300;

const LEGS = (() => {
  const out: { a: P; tx: number; tz: number; l: number; s: number }[] = [];
  let s = 0;
  for (let i = 1; i < ROUTE.length && s < TO; i++) {
    const [a, b] = [ROUTE[i - 1], ROUTE[i]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s + l > FROM - 20)
      out.push({ a, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l, l, s });
    s += l;
  }
  return out;
})();
const AREA = LEGS.reduce(
  ([x0, z0, x1, z1], { a: [x, z] }) => [
    Math.min(x0, x - 60),
    Math.min(z0, z - 60),
    Math.max(x1, x + 60),
    Math.max(z1, z + 60),
  ],
  [Infinity, Infinity, -Infinity, -Infinity],
);

/** The legs within 60 m of each `CELL` metres square of the area, listed when first asked for (the ground asks for every point). */
const CELL = 16;
const COLS = Math.ceil((AREA[2] - AREA[0]) / CELL) + 1;
const cells = new Map<number, typeof LEGS>();
function legsNear(x: number, z: number): typeof LEGS {
  const i = Math.floor((x - AREA[0]) / CELL);
  const j = Math.floor((z - AREA[1]) / CELL);
  const key = j * COLS + i;
  let near = cells.get(key);
  if (near) return near;
  const cx = AREA[0] + (i + 0.5) * CELL;
  const cz = AREA[1] + (j + 0.5) * CELL;
  near = LEGS.filter(({ a, tx, tz, l }) => {
    const u = Math.max(0, Math.min(l, (cx - a[0]) * tx + (cz - a[1]) * tz));
    return Math.hypot(cx - a[0] - tx * u, cz - a[1] - tz * u) < 60 + CELL;
  });
  cells.set(key, near);
  return near;
}

/** Where a point lies along the stage here: `null` further than 60 m off it. */
export function stageOf(x: number, z: number): { s: number; t: number } | null {
  if (x < AREA[0] || z < AREA[1] || x > AREA[2] || z > AREA[3]) return null;
  let best = 60;
  let on = -1;
  let along = 0;
  let side = 1;
  const near = legsNear(x, z);
  for (let i = 0; i < near.length; i++) {
    const { a, tx, tz, l } = near[i];
    const dx = x - a[0];
    const dz = z - a[1];
    const u = Math.max(0, Math.min(l, dx * tx + dz * tz));
    const d = Math.hypot(dx - tx * u, dz - tz * u);
    if (d >= best) continue;
    best = d;
    on = i;
    along = u;
    side = dx * tz - dz * tx > 0 ? 1 : -1;
  }
  return on < 0 ? null : { s: near[on].s + along, t: side * best };
}

/** The point `s` metres along and `t` left of the middle line. */
export const beside = (s: number, t: number): P => {
  const leg = LEGS.find((g) => s <= g.s + g.l) ?? LEGS[LEGS.length - 1];
  const { a, tx, tz } = leg;
  return [a[0] + tx * (s - leg.s) + tz * t, a[1] + tz * (s - leg.s) - tx * t];
};

// ----- The village street, on to the crossing -----

/** The gate of the gravelled drive on the right: from, to (m along). */
const DRIVE_GATE = [683, 687.4];
/** The drive, from the road back to the small white house behind. */
export const DRIVE: P[] = (
  [
    [683.2, 2.7],
    [687.2, 2.7],
    [687.2, 5.2],
    [683.2, 12],
    [679.4, 21.5],
    [677.4, 24.5],
    [672.6, 24.5],
    [674.4, 18.5],
    [680.4, 10],
    [683.2, 5.2],
  ] as P[]
).map(([s, t]) => beside(s, -t));

/** The field lane on the right between two gardens, gravel with grass in it. */
export const LANE: P[] = (
  [
    [527.8, 2.7],
    [534, 2.7],
    [533.8, 6],
    [534.6, 14],
    [536.4, 22],
    [533.4, 22],
    [530.9, 13],
    [529.4, 6],
  ] as P[]
).map(([s, t]) => beside(s, -t));

/** The pale gravel before the shed at the crossroads, and the trodden ground before the brick houses: open to the road. */
export const SHED_YARD: P[] = (
  [
    [275, 2.7],
    [280, 2.7],
    [280.6, 17.2],
    [274.6, 17.2],
  ] as P[]
).map(([s, t]) => beside(s, -t));
export const OPEN_YARD: P[] = (
  [
    [582.4, 2.7],
    [602, 2.7],
    [600, 9.2],
    [583, 9],
  ] as P[]
).map(([s, t]) => beside(s, t));

/** What stands on open ground by the street: firewood, waste containers (s, t). */
export const WOOD: P[] = [
  [453.7, -7.4],
  [455.4, -7.9],
  [479.4, 9.2],
];
export const WASTE: P[] = [
  [482.4, -5.5],
  [485.1, -5.6],
];
/** The walnuts of the open grass on the left, the old tree by the firewood: s, t, scale. */
export const WALNUTS: [number, number, number][] = [
  [485.5, 10.6, 1.05],
  [476.6, 11.6, 0.85],
  [447, -7.2, 0.95],
];

/** Houses built close up instead of as boxes. The two on the drive, one floor and white: the front one with bare brick gables, its door to the drive. */
export const DRIVE_HOUSES = [
  {
    b: villageRow(154),
    m: { kind: 'house', walls: '#efece4', roof: '#a6dcf5', gable: true },
  },
  {
    b: villageRow(607),
    m: { kind: 'barn', walls: '#f1efe9', roof: '#a6dcf5' },
  },
  // (not on the drive: the open shed behind the gate at 490 m)
  {
    b: { ...villageRow(190), h: 3, floors: 1 },
    m: { kind: 'shed', walls: '#5f4a3a', roof: '#8a5b43' },
  },
  // (nor this one: the bungalow under painted sheet behind the wrought gate at 550 m)
  {
    b: { ...villageRow(194), h: 3.3, floors: 1 },
    m: {
      kind: 'house',
      walls: '#ddd3c0',
      roof: '#a9adae',
      painted: 'sheet',
      ridge: 5,
    },
  },
] as const;

/**
 * Fence runs, clear of the lanes that open onto the street: where one ends with no other to meet it turns back, along the
 * lane to the fences there, to a house or along the side of the plot.
 */
export const FENCES: FenceRun[] = [
  {
    side: 1,
    from: 231,
    to: 264,
    kind: 'mesh',
    base: 0.3,
    paint: '#3b3f3d',
    turn: [null, [6.6, 8.6]],
  },
  {
    side: 1,
    from: 281,
    to: 335,
    kind: 'mesh',
    turn: [[0, 12], null],
    on: [[[-1.4, 39.6]], null],
  },
  { side: 1, from: 335, to: 358, kind: 'mesh', base: 0.15, paint: '#3a3b3a' },
  { side: 1, from: 358, to: 361, kind: 'mesh', gate: true, paint: '#3a3b3a' },
  { side: 1, from: 361, to: 373, kind: 'mesh', base: 0.15, paint: '#3a3b3a' },
  // Wire on old concrete posts, on wooden ones, on pale ones.
  { side: 1, from: 373, to: 412, kind: 'mesh', paint: '#a39c8d' },
  { side: 1, from: 412, to: 421, kind: 'mesh', paint: '#7d5540' },
  { side: 1, from: 421, to: 434, kind: 'mesh', turn: [null, [1.8, 7.5]] },
  {
    side: 1,
    from: 452,
    to: 474,
    kind: 'mesh',
    base: 0.3,
    paint: RED_BROWN,
    turn: [
      [0, 12],
      [0, 9.5],
    ],
    on: [
      [
        [11, 12.4],
        [18.2, 16.6],
      ],
      [[0.2, 18.4]],
    ],
  },
  // (open grass under the walnuts)
  {
    side: 1,
    from: 507.5,
    to: 521,
    kind: 'mesh',
    base: 0.25,
    paint: DARK_GREEN,
    net: '#46603f',
    turn: [[0, 5.5], null],
    on: [[[-1.5, 9.7]], null],
  },
  { side: 1, from: 521, to: 523.5, kind: 'mesh', gate: true, paint: BLACK },
  { side: 1, from: 523.5, to: 533.1, kind: 'mesh' },
  { side: 1, from: 533.1, to: 539.1, kind: 'block' },
  { side: 1, from: 545, to: 557, kind: 'plaster' },
  { side: 1, from: 557, to: 562, kind: 'mesh', paint: DARK_GREEN },
  // (up to the brick house's wall; past it grass and gravel lie open to the road)
  { side: 1, from: 562, to: 566.5, kind: 'mesh', gate: true, paint: '#6b625a' },
  {
    side: 1,
    from: 566.5,
    to: 568.8,
    kind: 'mesh',
    paint: '#6b625a',
    turn: [null, [0.8, 1.7]],
  },
  // A low stone wall with a black gate, back to the house at both ends.
  {
    side: 1,
    from: 605,
    to: 611,
    kind: 'stone',
    turn: [[0, 10], null],
    on: [[[7.7, 10]], null],
  },
  { side: 1, from: 611, to: 614, kind: 'mesh', gate: true, paint: BLACK },
  { side: 1, from: 614, to: 620, kind: 'stone', turn: [null, [4.8, 6.6]] },
  {
    side: 1,
    from: 638,
    to: 645.2,
    kind: 'mesh',
    base: 0.35,
    paint: RED_BROWN,
    turn: [[0.3, 6.8], null],
  },
  // Blocks under a red coping, the white house's slatted gate, its clipped garden behind grey mesh.
  { side: 1, from: 645.2, to: 651.2, kind: 'block' },
  { side: 1, from: 651.2, to: 655, kind: 'mesh', gate: true, paint: '#b4b7b6' },
  { side: 1, from: 655, to: 692, kind: 'mesh', paint: '#8d9190' },
  // The little park with the cobble piers.
  {
    side: 1,
    from: 692,
    to: 704,
    kind: 'parkStone',
    turn: [null, [0, 12]],
    on: [null, [[-15.8, 9.3]]],
  },
  // Old wire on rusty posts, most of it overgrown.
  {
    side: 1,
    from: 800,
    to: 874,
    kind: 'mesh',
    paint: RED_BROWN,
    turn: [
      [0, 8.6],
      [0.8, 2.2],
    ],
    on: [[[5.2, 9.9]], null],
  },
  { side: -1, from: 231, to: 241, kind: 'mesh', paint: DARK_GREEN },
  // A vegetable plot behind netting on wooden posts.
  {
    side: -1,
    from: 241,
    to: 261,
    kind: 'mesh',
    paint: '#7d6e58',
    turn: [null, [0, 12]],
    on: [
      null,
      [
        [0, 31],
        [-21, 31],
      ],
    ],
  },
  // The shed's gravel yard at the lane, behind a low grey railing.
  {
    side: -1,
    from: 274.6,
    to: 280,
    kind: 'mesh',
    gate: true,
    paint: '#8b8f90',
    turn: [[1.4, 11.8], null],
  },
  // Vegetables behind old wooden posts, then the white house's fence and gate.
  {
    side: -1,
    from: 280,
    to: 294,
    kind: 'mesh',
    paint: OLD_WOOD,
    turn: [[0, 12], null],
    on: [[[-1.1, 12.7]], null],
  },
  {
    side: -1,
    from: 294,
    to: 306,
    kind: 'mesh',
    base: 0.3,
    paint: DARK_GREEN,
  },
  { side: -1, from: 306, to: 318, kind: 'iron', gates: [307, 309.5] },
  // (all roses and vines, up to the walls of the lean-to and the barn: outbuildings.ts)
  { side: -1, from: 318, to: 335.5, kind: 'mesh', paint: '#45403a' },
  {
    side: -1,
    from: 351.2,
    to: 384.6,
    kind: 'mesh',
    base: 0.2,
    paint: '#6a4a3a',
  },
  { side: -1, from: 384.6, to: 389.6, kind: 'mesh', gate: true, paint: BLACK },
  {
    side: -1,
    from: 389.6,
    to: 393,
    kind: 'mesh',
    base: 0.35,
    paint: '#2f3230',
    net: '#4d6648',
  },
  { side: -1, from: 393, to: 396.8, kind: 'mesh', gate: true, paint: BLACK },
  {
    side: -1,
    from: 396.8,
    to: 411,
    kind: 'mesh',
    base: 0.35,
    paint: '#2f3230',
    net: '#33453c',
  },
  { side: -1, from: 411, to: 420, kind: 'iron', gates: [413] },
  { side: -1, from: 420, to: 432.4, kind: 'mesh', base: 0.2, paint: '#4a4a48' },
  { side: -1, from: 432.4, to: 438.4, kind: 'iron', gates: [433] },
  {
    side: -1,
    from: 438.4,
    to: 449,
    kind: 'mesh',
    paint: OLD_WOOD,
    turn: [null, [-0.2, 5.9]],
  },
  // (open: firewood under the old tree)
  {
    side: -1,
    from: 461.5,
    to: 473.5,
    kind: 'stone',
    turn: [[0, 14], null],
    on: [[[8.2, 14]], null],
  },
  {
    side: -1,
    from: 473.5,
    to: 480.7,
    kind: 'mesh',
    gate: true,
    paint: '#2b2f31',
    turn: [null, [0, 4]],
    on: [
      null,
      [
        [0, 12],
        [-1, 12],
      ],
    ],
  },
  // (the waste containers stand in the gap)
  {
    side: -1,
    from: 486.7,
    to: 492.7,
    kind: 'mesh',
    gate: true,
    paint: RED_BROWN,
    turn: [[0, 4], null],
    on: [
      [
        [0, 7],
        [11.2, 7],
      ],
      null,
    ],
  },
  { side: -1, from: 492.7, to: 499, kind: 'mesh', paint: OLD_WOOD },
  {
    side: -1,
    from: 499,
    to: 503,
    kind: 'mesh',
    gate: true,
    paint: '#8a7a68',
    turn: [null, [0, 3]],
  },
  {
    side: -1,
    from: 508,
    to: 526,
    kind: 'mesh',
    paint: '#5a4a3c',
    turn: [
      [0, 9],
      [1.5, 12],
    ],
    on: [
      [
        [0, 19],
        [5.4, 20.8],
      ],
      [
        [3.4, 30],
        [-5.7, 29.5],
      ],
    ],
  },
  // (the field lane: LANE)
  {
    side: -1,
    from: 535,
    to: 547,
    kind: 'mesh',
    base: 0.3,
    turn: [[0.5, 12], null],
    on: [[[5.2, 17.1]], null],
  },
  // The wide wrought gate, then iron on a plinth as far as the parking.
  {
    side: -1,
    from: 547,
    to: 583,
    kind: 'iron',
    gates: [548, 551],
    turn: [null, [2.6, 7.6]],
  },
  {
    side: -1,
    from: 595,
    to: 613,
    kind: 'mesh',
    turn: [
      [-0.9, 7.3],
      [4.3, 11],
    ],
  },
  {
    side: -1,
    from: 633,
    to: 654.1,
    kind: 'mesh',
    base: 0.8,
    paint: '#6f5a4a',
    turn: [[-8, 11.9], null],
  },
  // (the corner shop's terrace)
  {
    side: -1,
    from: 666.5,
    to: 669,
    kind: 'mesh',
    base: 0.3,
    paint: '#8d8378',
    turn: [null, [0, 7.8]],
    on: [
      null,
      [
        [-4.5, 9.7],
        [-8.5, 13],
        [-17.5, 27],
      ],
    ],
  },
  // The low block wall with the winter's wood behind it, back along the lane from the drive's gate post; the drive's wide
  // gate; the garden held up by an old concrete wall.
  {
    side: -1,
    from: DRIVE_GATE[0],
    to: DRIVE_GATE[0],
    kind: 'firewood',
    turn: [[-5.9, 6.8], null],
  },
  {
    side: -1,
    from: DRIVE_GATE[0],
    to: DRIVE_GATE[1],
    kind: 'mesh',
    gate: true,
    paint: DARK_GREEN,
  },
  {
    side: -1,
    from: DRIVE_GATE[1],
    to: 699.2,
    kind: 'mesh',
    base: 0.6,
    paint: DARK_GREEN,
    turn: [null, [0.3, 6]],
  },
  // Past the lane: a low old wall with red-brown mesh frames, the gate to the house in it.
  {
    side: -1,
    from: 713,
    to: 715.6,
    kind: 'mesh',
    base: 0.45,
    paint: RED_BROWN,
    turn: [[-1.2, 5], null],
  },
  {
    side: -1,
    from: 715.6,
    to: 717.4,
    kind: 'mesh',
    gate: true,
    paint: RED_BROWN,
    gates: [716],
  },
  {
    side: -1,
    from: 717.4,
    to: 735,
    kind: 'mesh',
    base: 0.45,
    paint: RED_BROWN,
    turn: [null, [0, 12]],
    on: [
      null,
      [
        [0, 28],
        [-15.5, 28],
      ],
    ],
  },
  {
    side: -1,
    from: 812,
    to: 842,
    kind: 'mesh',
    base: 0.2,
    paint: RED_BROWN,
    turn: [
      [0, 9.6],
      [0, 12],
    ],
    on: [
      [[6.1, 9.9]],
      [
        [0, 17.6],
        [-8.2, 17.6],
      ],
    ],
  },
];

/** The wide iron gate under a tiled canopy, on the left (its middle along, how wide). */
export const GATE = { s: 542, w: 5 };

/** Hedges right behind their fence: side, from, to, plant. */
export const HEDGES: [
  1 | -1,
  number,
  number,
  'bush' | 'wild' | 'cypress' | 'clipped',
][] = [
  [1, 212, 230, 'bush'],
  [1, 282, 309, 'clipped'],
  [1, 312, 334, 'bush'],
  [1, 453, 473, 'clipped'],
  [1, 508.5, 520, 'cypress'],
  [1, 558, 561.5, 'bush'],
  [1, 606, 612, 'cypress'],
  [1, 639, 644, 'bush'],
  [1, 669, 691, 'clipped'],
  [1, 836, 872, 'bush'],
  [-1, 319, 325, 'cypress'],
  [-1, 326, 335, 'bush'],
  [-1, 352.5, 356, 'bush'],
  [-1, 439, 448, 'wild'],
  [-1, 510, 525, 'bush'],
  [-1, 536, 546, 'clipped'],
  [-1, 596, 612, 'wild'],
  [-1, 690, 698.5, 'bush'],
];

/** The stretches whose gardens are full of trees: side, from, to. */
export const GARDENS: [1 | -1, number, number][] = [
  [1, 232, 264],
  [1, 282, 432],
  [1, 454, 473],
  [1, 509, 522],
  [1, 558, 573],
  [1, 606, 618],
  [1, 640, 704],
  [1, 802, 880],
  [-1, 280, 334],
  [-1, 353, 448],
  [-1, 460, 480],
  [-1, 488, 498],
  [-1, 509, 525],
  [-1, 537, 582],
  [-1, 592, 612],

  [-1, 718, 735],
  [-1, 814, 868],
];

/** A strip of concrete slabs lies along the street's left edge, a hand of dirt between it and the asphalt. */
export const EDGING: BarrierRule[] = [
  [205, 266],
  [280, 436],
  [450, 534],
  [549, 622],
  [636, 708],
  // (on the right only along the field and up to the lane)
  [62, 98],
  [-128, -212],
  [-241, -262],
].map(([a, b]) => ({
  kind: 'edge',
  side: a < 0 ? 'right' : 'left',
  offset: 0.62,
  width: 0.3,
  from: Math.abs(a),
  to: Math.abs(b),
}));

/** Kitchen gardens in rows behind the fence: side, from, to (m along), near, far (m off the line). */
export const BEDS: [1 | -1, number, number, number, number][] = [
  [1, 238, 252.4, 6, 13],
  [-1, 284.5, 304, 6.2, 9.6],
  [1, 801.5, 811, 6, 9],
];
/** Between their rows (m). */
export const BED_ROW = 0.65;
/** Bean poles stacked for the winter at its near end (s, t). */
export const BEAN_POLES: P = [282.6, -7];
/** Maize up to the street on the left. */
export const MAIZE: P[] = [
  beside(526, 5.1),
  beside(537, 5.1),
  beside(537, 14.5),
  beside(526, 14.5),
];
/** The soil it stands on. */
export const MAIZE_SOIL: P[] = [
  beside(525.2, 4.9),
  beside(537.8, 4.9),
  beside(537.8, 15.3),
  beside(525.2, 15.3),
];

/** Is it in a bed, or within `m` of one? */
export const inBed = (s: number, t: number, m: number): boolean =>
  BEDS.some(
    ([side, from, to, near, far]) =>
      s > from - m && s < to + m && t * side > near - m && t * side < far + m,
  );

// ----- The railway works across the road at 765 m -----

/** Its bed, west to east; the stage crosses it at the fourth point. */
export const BED: P[] = [
  [-1190, 3211],
  [-1140, 3203],
  [-1085, 3193],
  [-1035, 3186],
  [-1005, 3178],
  [-950, 3165],
  [-900, 3155],
];
export const BED_HALF = 6.5;
/** East of the road it is cut into the slope: levels (m) where it begins, where it is deepest and where it runs out. */
const CUT: [P, number][] = [
  [[-1017, 3181.2], 15.5],
  [[-948, 3164.6], 17.8],
  [[-900, 3155], 24.6],
];

/** `line`'s two sides, `half` m off it, as one outline. */
function band(line: P[], half: number): P[] {
  const side = (k: number) =>
    line.map((p, i): P => {
      const [a, b] = [
        line[Math.max(0, i - 1)],
        line[Math.min(line.length - 1, i + 1)],
      ];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [p[0] + ((b[1] - a[1]) / l) * k, p[1] - ((b[0] - a[0]) / l) * k];
    });
  return [...side(half), ...side(-half).reverse()];
}

export function valleyPads(): PadDef[] {
  return CUT.slice(1).map(([to, high], i): PadDef => {
    const [from, low] = CUT[i];
    return {
      name: `petralica works cutting ${i}`,
      polygon: band([from, to], BED_HALF).flat(),
      blend: 6,
      level: 0,
      lift: 0,
      ramp: { from, to, lift: [low, high], linear: true },
    };
  });
}

/** Land cover: the works are the bed only, pasture round it (the data has one wide patch of bare ground). */
export const WORKS_COVER = [
  {
    cover: 'grass',
    poly: [-1200, 3120, -925, 3120, -925, 3240, -1200, 3240],
    over: ['bare', 'industrial'],
  },
  { cover: 'bare', poly: band(BED, BED_HALF + 1.5).flat() },
];

/** The block shed and the heap of red soil on the left past the crossing, the tunnel behind them. */
export const SHED = { s: 789, t: 12.5, w: 5.4, d: 4.2 };
export const HEAP = { s: 776, t: 10.5, r: 3.4, h: 1.7 };
/** Plastic tunnels: by the crossing, in the plot by the field lane: s, t, turned. */
export const TUNNELS: [number, number, number][] = [
  [791, 31, 0.5],
  [518, -16, 1.4],
  // (before the long house)
  [292, -12.4, 0],
];
/** The pale gravel apron on the left before the crossing: from, to (m along), how deep. */
export const APRON = { from: 712, to: 752, deep: 17 };

// ----- The works yard on the left at 900 m -----

/** Its front of white sheet metal: distance off the road's middle, the panels, and the gate between them, slid open. */
export const YARD_FRONT = {
  t: 8.2,
  panels: [
    [884, 895],
    [903.5, 915],
  ],
  gate: [895, 903.5],
} as const;
/** It turns back along both sides of the yard; the front of each is on the right going a -> b. */
export const YARD_SIDES: [P, P][] = [
  [beside(887.2, 20), beside(884, YARD_FRONT.t)],
  [beside(915, YARD_FRONT.t), beside(918.4, 20)],
];
/** The yard's gravel, down to the blue-roofed shed. */
export const YARD: P[] = [
  beside(882, HALF),
  beside(884, 9),
  beside(888, 22),
  beside(893, 40),
  [-942, 3044],
  [-921, 3042],
  beside(921, 24),
  beside(917.5, 9),
  beside(918, HALF),
];
/** Trucks with skips on their backs: x, z, which way they face. */
export const TRUCKS: [number, number, number][] = [
  [...beside(893.5, 17), 1.95],
  [...beside(908, 21), 1.25],
];
/** Stacks of slabs and pallets: along, off, turned, how many high. */
export const STACKS: [number, number, number, number][] = [
  [911, 11.5, 0.6, 6],
  [913.6, 11.7, 0.5, 4],
  [911.8, 14.2, 0.7, 5],
  [888, 12, 0.7, 3],
];
/** Piles of pallets, as `STACKS`: by a wall in the village, in the yard. */
export const PALLETS: [number, number, number, number][] = [
  [693, -FENCE_T - 1, 0.1, 9],
  [889.5, 10.2, 0.4, 7],
  [891, 10.4, 0.1, 5],
];
/** The apron of darker, newer asphalt across the road from it. */
export const NEW_APRON: P[] = [
  beside(897, -HALF + 0.3),
  beside(901.5, -3.6),
  beside(904.8, -5.2),
  beside(906.8, -8),
  beside(907.8, -12.5),
  beside(915.6, -13),
  beside(916.2, -8.4),
  beside(918, -5.4),
  beside(921, -3.7),
  beside(925, -HALF + 0.3),
];

// ----- The newer road to the bridge and on -----

/** Re-laid: smooth, without lines, with shoulders of crushed stone. */
export const NEW_ROAD = { from: 921, to: 1300 };
export const BRIDGE = { from: 1097, to: 1141 };
/** Mesh screens on its railings, over the lanes. */
export const SCREENS = [1107, 1133];
/** The kerb strips carry the guard rail: from the road's edge to their outer face (m), over the deck. */
export const KERB = { out: 1.2, tall: 0.12 };
export const RAILING = { off: 1.08, tall: 1.1, from: 1094.5, to: 1143.5 };

const RAIL = 0.27;
/** On the shoulders the rail stands further out than on the deck, and bends in to meet it. */
const OUT = 1.05;
const rail = (
  side: 'left' | 'right',
  from: number,
  to: number,
  offset: number,
  end?: number,
): BarrierRule => ({
  kind: 'guardrail',
  side,
  offset,
  from,
  to,
  ...(end && {
    endAt: beside(to, (side === 'left' ? 1 : -1) * (HALF + end)),
  }),
});
export const RAILS: BarrierRule[] = [
  rail('right', 1040, 1086, OUT, RAIL),
  rail('right', 1086, 1149, RAIL, OUT),
  rail('right', 1149, 1212, OUT),
  rail('left', 1066, 1086, OUT, RAIL),
  rail('left', 1086, 1149, RAIL, OUT),
  rail('left', 1149, 1190, OUT),
];

// -----

/** Within `m` of a fence's turned side? */
export const onTurn = turnTest(FENCES);

/** Is there a fence, a hedge or something parked here (within `m`)? */
export function built(x: number, z: number, m: number): boolean {
  const o = stageOf(x, z);
  if (!o) return false;
  const { s, t } = o;
  const [side, d] = [Math.sign(t), Math.abs(t)];
  if (Math.hypot(s - SHED.s, t - SHED.t) < 3.6 + m) return true;
  if (Math.hypot(s - HEAP.s, t - HEAP.t) < HEAP.r + m) return true;
  if (TUNNELS.some(([a, b]) => Math.hypot(s - a, t - b) < 8.5 + m)) return true;
  if (s > APRON.from && s < APRON.to && t > 0 && t < APRON.deep + m)
    return m > 0.3 || t < APRON.deep - 3;
  if (nearPolygon(YARD, x, z, m) || nearPolygon(NEW_APRON, x, z, m))
    return true;
  if ([DRIVE, SHED_YARD, OPEN_YARD].some((p) => nearPolygon(p, x, z, m)))
    return true;
  if (m > 0.3 && nearPolygon(LANE, x, z, m)) return true;
  if (inBed(s, t, Math.min(m, 1.5))) return true;
  if (inOutbuilding([...BARN, ...CORNER_SHOP], x, z, m + 0.3)) return true;
  if ([...WOOD, ...WASTE].some(([a, b]) => Math.hypot(s - a, t - b) < 1.3 + m))
    return true;
  if (s > BRIDGE.from - 6 && s < BRIDGE.to + 6 && d < HALF + 1.6 + m)
    return true;
  // (grass grows up to the fence, nothing taller stands in the verge)
  const near = m < 0.35 ? FENCE_T - 0.35 : 0;
  if (onTurn(x, z, m)) return true;
  return FENCES.some(
    (f) =>
      f.side === side &&
      s > f.from - m &&
      s < f.to + m &&
      d > near &&
      d < FENCE_T + (m < 0.35 ? 0.2 : 0.9) + m,
  );
}
