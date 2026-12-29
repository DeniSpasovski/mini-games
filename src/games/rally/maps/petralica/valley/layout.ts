import type { BarrierRule, PadDef } from '../../shared/types';
import data from '../data.json';
import { villageHouses } from '../village';
import {
  DARK_GREEN,
  FENCE_T,
  nearPolygon,
  RED_BROWN,
  STREET_END,
  turnTest,
  type FenceRun,
  type P,
} from '../ginovci/layout';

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

/** Where a point lies along the stage here: `null` further than 60 m off it. */
export function stageOf(x: number, z: number): { s: number; t: number } | null {
  if (x < AREA[0] || z < AREA[1] || x > AREA[2] || z > AREA[3]) return null;
  let best = 60;
  let at: { s: number; t: number } | null = null;
  for (const { a, tx, tz, l, s } of LEGS) {
    const [dx, dz] = [x - a[0], z - a[1]];
    const u = Math.max(0, Math.min(l, dx * tx + dz * tz));
    const d = Math.hypot(dx - tx * u, dz - tz * u);
    if (d >= best) continue;
    best = d;
    at = { s: s + u, t: (dx * tz - dz * tx > 0 ? 1 : -1) * d };
  }
  return at;
}

/** The point `s` metres along and `t` left of the middle line. */
export const beside = (s: number, t: number): P => {
  const leg = LEGS.find((g) => s <= g.s + g.l) ?? LEGS[LEGS.length - 1];
  const { a, tx, tz } = leg;
  return [a[0] + tx * (s - leg.s) + tz * t, a[1] + tz * (s - leg.s) - tx * t];
};

// ----- The village street, on to the crossing -----

/** The gate of the gravelled drive on the right: from, to (m along). */
const DRIVE_GATE = [684.5, 689];
/** The drive, from the road back to the small white house behind. */
export const DRIVE: P[] = (
  [
    [684.7, 2.7],
    [688.8, 2.7],
    [688.8, 5.2],
    [685.4, 12],
    [681, 21.5],
    [678.6, 24.5],
    [673, 24.5],
    [675.4, 18.5],
    [682.2, 10],
    [684.7, 5.2],
  ] as P[]
).map(([s, t]) => beside(s, -t));

/** The two houses on it, one floor and white: the front one with bare brick gables, its door to the drive. */
export const DRIVE_HOUSES = [
  {
    b: villageHouses[154],
    m: { kind: 'house', walls: '#efece4', roof: '#a6dcf5', gable: true },
  },
  {
    b: villageHouses[607],
    m: { kind: 'barn', walls: '#f1efe9', roof: '#a6dcf5' },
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
  { side: 1, from: 281, to: 341, kind: 'mesh', turn: [[0, 12], null] },
  { side: 1, from: 341, to: 377, kind: 'iron', gates: [359] },
  { side: 1, from: 377, to: 404, kind: 'stone', gates: [394] },
  {
    side: 1,
    from: 404,
    to: 425,
    kind: 'greenIron',
    gates: [420],
  },
  { side: 1, from: 425, to: 434, kind: 'mesh', turn: [null, [1.8, 7.5]] },
  {
    side: 1,
    from: 452,
    to: 479,
    kind: 'mesh',
    base: 0.3,
    paint: RED_BROWN,
    turn: [[0, 12], null],
  },
  { side: 1, from: 479, to: 509, kind: 'block', gates: [502] },
  { side: 1, from: 509, to: 539.1, kind: 'iron', gates: [520] },
  { side: 1, from: 545, to: 566, kind: 'block' },
  { side: 1, from: 566, to: 584, kind: 'mesh' },
  {
    side: 1,
    from: 584,
    to: 605,
    kind: 'iron',
    gates: [597],
  },
  {
    side: 1,
    from: 605,
    to: 620,
    kind: 'mesh',
    base: 0.45,
    paint: RED_BROWN,
    turn: [null, [5.4, 12]],
  },
  {
    side: 1,
    from: 638,
    to: 650,
    kind: 'parkStone',
    turn: [[-5.7, 11.1], null],
  },
  { side: 1, from: 650, to: 668, kind: 'white', gates: [660] },
  { side: 1, from: 668, to: 692, kind: 'mesh' },
  // The little park with the cobble piers.
  { side: 1, from: 692, to: 704, kind: 'parkStone', turn: [null, [0, 12]] },
  // Old wire on rusty posts, most of it overgrown.
  {
    side: 1,
    from: 800,
    to: 878,
    kind: 'mesh',
    paint: RED_BROWN,
    turn: [
      [0, 8.6],
      [0, 12],
    ],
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
  },
  { side: -1, from: 280, to: 319, kind: 'iron', turn: [[-1, 4.5], null] },
  { side: -1, from: 319, to: 352, kind: 'stone', gates: [327, 346] },
  { side: -1, from: 352, to: 376, kind: 'mesh' },
  { side: -1, from: 376, to: 403, kind: 'white', gates: [388] },
  { side: -1, from: 403, to: 430, kind: 'iron', gates: [413] },
  { side: -1, from: 430, to: 463, kind: 'greenIron', gates: [447] },
  { side: -1, from: 463, to: 496, kind: 'stone', gates: [474] },
  { side: -1, from: 496, to: 520, kind: 'mesh' },
  { side: -1, from: 520, to: 547, kind: 'mesh', base: true },
  { side: -1, from: 547, to: 574, kind: 'white', gates: [557] },
  { side: -1, from: 574, to: 613, kind: 'mesh', turn: [null, [4.3, 11]] },
  {
    side: -1,
    from: 633,
    to: 645,
    kind: 'mesh',
    base: 0.8,
    paint: '#6f5a4a',
    turn: [[-8, 11.9], null],
  },
  { side: -1, from: 645, to: 657, kind: 'iron', gates: [647] },
  {
    side: -1,
    from: 657,
    to: 669,
    kind: 'mesh',
    base: 0.3,
    paint: '#8d8378',
    turn: [null, [0, 7.8]],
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
    turn: [null, [-5.6, 12.6]],
  },
  // Past the lane: a low old wall with red-brown mesh frames, the gate to the house in it.
  {
    side: -1,
    from: 713,
    to: 721.5,
    kind: 'mesh',
    base: 0.45,
    paint: RED_BROWN,
    turn: [[-1.3, 6], null],
  },
  {
    side: -1,
    from: 721.5,
    to: 723.3,
    kind: 'mesh',
    gate: true,
    paint: RED_BROWN,
    gates: [722],
  },
  {
    side: -1,
    from: 723.3,
    to: 735,
    kind: 'mesh',
    base: 0.45,
    paint: RED_BROWN,
    turn: [null, [0, 12]],
  },
  {
    side: -1,
    from: 812,
    to: 842,
    kind: 'mesh',
    base: 0.2,
    paint: RED_BROWN,
    turn: [
      [0, 12],
      [0, 12],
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
  'bush' | 'cypress' | 'clipped',
][] = [
  [1, 232, 250, 'bush'],
  [1, 282, 309, 'clipped'],
  [1, 312, 340, 'bush'],
  [1, 453, 478, 'clipped'],
  [1, 550, 583, 'cypress'],
  [1, 607, 618, 'cypress'],
  [1, 640, 649, 'bush'],
  [1, 669, 691, 'clipped'],
  [1, 836, 876, 'bush'],
  [-1, 303, 318, 'bush'],
  [-1, 353, 375, 'cypress'],
  [-1, 497, 515, 'bush'],
  [-1, 521, 546, 'clipped'],
  [-1, 575, 612, 'bush'],
  [-1, 690, 698.5, 'bush'],
];

/** The stretches whose gardens are full of trees: side, from, to. */
export const GARDENS: [1 | -1, number, number][] = [
  [1, 232, 264],
  [1, 282, 432],
  [1, 454, 534],
  [1, 552, 618],
  [1, 640, 704],
  [1, 802, 880],
  [-1, 280, 516],
  [-1, 522, 612],
  [-1, 634, 668],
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
].map(([from, to]) => ({
  kind: 'edge',
  side: 'left',
  offset: 0.62,
  width: 0.3,
  from,
  to,
}));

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
export const TUNNEL = { s: 791, t: 31 };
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
  if (Math.hypot(s - TUNNEL.s, (t - TUNNEL.t) * 1.6) < 7 + m) return true;
  if (s > APRON.from && s < APRON.to && t > 0 && t < APRON.deep + m)
    return m > 0.3 || t < APRON.deep - 3;
  if (nearPolygon(YARD, x, z, m) || nearPolygon(NEW_APRON, x, z, m))
    return true;
  if (nearPolygon(DRIVE, x, z, m)) return true;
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
