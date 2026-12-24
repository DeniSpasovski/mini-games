import { CylinderGeometry, Matrix4 } from 'three';
import type { StaticCollider } from '../../../physics/types';
import type { PadDef } from '../../shared/types';
import {
  boxCollider,
  cylinderCollider,
  flatTop,
  gabledBox,
  placeAt,
  turnedBoxCollider,
  type Local,
  type V2,
  type V3,
} from './common';
import { mapBoard } from './finish-corner';
import {
  bin,
  lampPost,
  logRail,
  picnicTable,
  post,
  strut,
  wallSeg,
} from './park';
import { inPolygon, toWorld, type Area, type Site } from './sites';
import { fbox, win, type Body } from './start-towers';

/**
 * The hikers' houses across the road from the finish car park and the concrete lane in front of them, one-off models in place
 * of the baked boxes (OSM ways 1490517139, 1490517138, 413119889, 1076264101). The lane leaves the road at the west end and
 * runs east above it, a log fence on its lower side; the houses stand in a row on its upper side:
 *  - the pavilion: green steel glazing between block walls under a dark lean-to roof, on a mossy dry-stone wall ~4 m high that
 *    turns round its west corner; steps up the bank at that end;
 *  - a white house under red sheet, a house with a green upper floor under grey sheet, a beer garden under a pale roof.
 * The pavilion, its wall, the lane and the west end are from ground views; of the houses behind only the roofs (aerial) and the
 * green upper floor (from the car park) can be seen, so their fronts are kept plain.
 * House frames: x along the row (to the east), z across it (-z = the lane's side), y up from the terrace, metres.
 */
interface House extends Body {
  site: Site;
  /** The baked box it replaces (data.json building id). */
  id: number;
  /** The terrace's level (world m). */
  level: number;
  /** The levelled ground past the walls (m): west, east, front (negative = it stops inside, behind the front wall), back. */
  margin: [number, number, number, number];
}
/** A cut stump, standing straight. */
const STUMP = new CylinderGeometry(0.19, 0.21, 0.95, 10);
const YAW = 0.245;
const FRONT: House = {
  id: 3940,
  site: { x: 519, z: -309.1, yaw: YAW },
  hw: 5.85,
  hd: 3,
  level: 234.1,
  margin: [0.5, 0.4, -1.5, 0.6],
};
const BACK: House = {
  id: 3943,
  // (OSM's box runs into the pavilion: 6.4 m wide in the aerial)
  site: { x: 528.2, z: -303.6, yaw: YAW },
  hw: 3.2,
  hd: 4.8,
  level: 234.1,
  margin: [0.4, 0.4, -1.5, 1.2],
};
const DINER: House = {
  id: 3945,
  site: { x: 537.4, z: -299.2, yaw: YAW },
  hw: 5.7,
  hd: 5.7,
  level: 234.2,
  // (the beer garden's level runs in under its east wall)
  margin: [0.4, -0.7, -1.5, 1.2],
};
const GARDEN: House = {
  id: 3916,
  site: { x: 552.9, z: -299.2, yaw: 0.16 },
  hw: 8.8,
  hd: 3.8,
  level: 233.4,
  margin: [0.6, 1.5, 1.6, 4.2],
};
const HOUSES = [FRONT, BACK, DINER, GARDEN];
export const HUT_IDS: ReadonlySet<number> = new Set(HOUSES.map((h) => h.id));

/** The levelled ground's corners in the house's frame. */
const terrace = (h: House): V2[] => {
  const [w, e, n, s] = h.margin;
  return [
    [-h.hw - w, -h.hd - n],
    [h.hw + e, -h.hd - n],
    [h.hw + e, h.hd + s],
    [-h.hw - w, h.hd + s],
  ];
};

/** The lane's centre line (world x, z, level): from the stage road past the houses to the two forest tracks at its east end. */
const LANE: V3[] = [
  [511.2, 229.4, -316.3],
  // (level with the falling road here: higher, the ground stepped up through the slab)
  [515.6, 229.2, -315.5],
  [520.3, 229.95, -314.3],
  [526.5, 230.6, -312.7],
  [532.2, 230.95, -310.6],
  [538.4, 231.15, -308.2],
  [546.4, 231.35, -308.7],
  [555, 231.5, -307.8],
  [564.5, 231.6, -305.4],
  [573, 231.8, -301.2],
  [581, 232, -296],
];
const LANE_HALF = 1.5;
/** Its mouth on the road: the corner is cut across on both sides (the road's edge, then the lane's two edges). */
const MOUTH: V2[] = [
  [503.6, -313.95],
  [507.4, -315],
  [511.4, -316.15],
  [515.2, -317.2],
];
/** The left (road side) and right (house side) edges of the lane at centre point `i`, `off` m past its edge. */
const laneEdge = (i: number, side: 1 | -1, off = 0): V2 => {
  const p = LANE[Math.max(0, i - 1)];
  const q = LANE[Math.min(LANE.length - 1, i + 1)];
  const len = Math.hypot(q[0] - p[0], q[2] - p[2]);
  const w = (LANE_HALF + off) * side;
  return [
    LANE[i][0] - ((q[2] - p[2]) / len) * w,
    LANE[i][2] + ((q[0] - p[0]) / len) * w,
  ];
};
const laneOutline = (off: number): V2[] => [
  ...LANE.map((_, i) => laneEdge(i, -1, off)).slice(1),
  ...LANE.map((_, i) => laneEdge(i, 1, off))
    .slice(1)
    .reverse(),
];
const LANE_AREA: V2[] = [...laneOutline(0.5), ...MOUTH];
const onLane = (x: number, z: number): boolean =>
  inPolygon(laneOutline(0), x, z) ||
  inPolygon([...MOUTH, laneEdge(1, 1)], x, z);
export const hutSurface = (x: number, z: number): 'tarmac' | undefined =>
  x > 503 && x < 581 && z > -318 && z < -293 && onLane(x, z)
    ? 'tarmac'
    : undefined;

/** The steps up the bank at the pavilion's west end: foot, head (world x, z). */
const STEPS: [V2, V2] = [
  [506, -310.8],
  [510.4, -305.5],
];
const STEPS_Y: [number, number] = [230.2, 234.05];

/** A levelled quad along a -> b, `half` wide, sloping from `ya` to `yb`. */
export const slope = (
  name: string,
  polygon: V2[],
  a: V2,
  b: V2,
  ya: number,
  yb: number,
  blend: number,
): PadDef => ({
  name,
  polygon: polygon.flat(),
  blend,
  level: ya,
  lift: 0,
  tilt: { from: a, to: b, lift: [0, yb - ya] },
  firm: true,
});
export const HUT_PADS: PadDef[] = [
  ...HOUSES.map((h): PadDef => ({
    name: `hut_${h.id}`,
    polygon: terrace(h).flatMap(([x, z]) => toWorld(h.site, x, z)),
    blend: h === GARDEN ? 6 : 1.5,
    level: h.level,
    lift: 0,
    firm: true,
  })),
  ...LANE.slice(1, -1).map(([x, y, z], k) => {
    const i = k + 1;
    const [x1, y1, z1] = LANE[i + 1];
    return slope(
      `hut_lane_${i}`,
      [
        laneEdge(i, -1, 0.5),
        laneEdge(i + 1, -1, 0.5),
        laneEdge(i + 1, 1, 0.4),
        laneEdge(i, 1, 0.4),
      ],
      [x, z],
      [x1, z1],
      y,
      y1,
      1.5,
    );
  }),
  // The mouth, level with the road along it.
  {
    name: 'hut_lane_mouth',
    // (in under the wall's foot, so its bank starts beside the slab)
    polygon: [
      ...MOUTH,
      laneEdge(1, -1, 0.3),
      laneEdge(1, 1, 0.3),
      [512.6, -313.2],
      [506.4, -313],
      [502.6, -313.2],
    ].flat(),
    blend: 1.5,
    bend: true,
    frontage: [498.9, -315.7, 506.7, -317.7, 514.3, -319.9, 522, -322.2],
    lift: 0.02,
    hold: true,
    firm: true,
  },
  // The ground between the lane and the two houses, at the lane's level in under their front walls.
  ...([BACK, DINER] as const).map((h): PadDef => {
    const x = h.hw + 0.5;
    const [z0, z1] = [-h.hd - 1.8, -h.hd + 0.4];
    const q = [
      [-x, z0],
      [x, z0],
      [x, z1],
      [-x, z1],
    ].map(([lx, lz]) => toWorld(h.site, lx, lz));
    const y = h === BACK ? 230.8 : 231.15;
    return slope(`hut_front_${h.id}`, q, q[0], q[1], y - 0.12, y + 0.12, 1);
  }),
  slope(
    'hut_steps',
    [
      [505.1, -310],
      [506.9, -311.6],
      [511.3, -306.3],
      [509.5, -304.7],
    ],
    ...STEPS,
    ...STEPS_Y,
    1.5,
  ),
];

/** The grass bank between the lane and the road (`MapDef.terrain.lawns`). */
export const HUT_LAWN = {
  pts: [
    ...[2, 3, 4, 5, 6, 7].map((i) => laneEdge(i, -1, 0.2)),
    [555.6, -325.4],
    [545.4, -324.6],
    [537.4, -322.6],
    [529.6, -320.2],
    [522.6, -318.1],
    [517.8, -316.8],
  ].flat(),
  wet: 0.45,
};

/** World-aligned frame of the lane and what stands along it. */
const O: Site = { x: 531, z: -311, yaw: 0 };
const AT_WORLD: Site = { x: 0, z: 0, yaw: 0 };
export const HUT_AREAS: Area[] = [
  ...HOUSES.map((h): Area => {
    const [a, , c] = terrace(h);
    const front = h === GARDEN ? a[1] : -h.hd - 1.4;
    return { site: h.site, rect: [a[0], c[0], front, c[1]] };
  }),
  { site: O, poly: LANE_AREA.map(([x, z]): V2 => [x - O.x, z - O.z]) },
  {
    site: O,
    poly: (
      [
        [504.5, -310.2],
        [507.1, -312.4],
        [512, -306.6],
        [509.4, -304],
      ] as V2[]
    ).map(([x, z]): V2 => [x - O.x, z - O.z]),
  },
];

/** The shrubs on the bank between the lane and the road, the trees over the wall (asset, world x, z, scale). */
export const HUT_PLANTS = (
  [
    ['bush', 523.6, -316.7, 1.15],
    ['scrub_bush', 525.6, -315.9, 1.2],
    ['bush', 527.6, -316.4, 1.3],
    ['bush', 530, -315.2, 1.2],
    ['scrub_bush', 532.4, -314.6, 1.25],
    ['bush', 535.2, -314, 1.15],
    ['scrub_bush', 538.2, -313.2, 1.1],
    ['bush', 541.8, -312.6, 1.2],
    ['bush', 548.6, -312, 1.1],
    ['locust_tree', 528.6, -314.2, 0.8],
    ['locust_tree', 536.8, -315.4, 0.95],
    ['walnut_tree', 545.6, -314.4, 0.95],
    ['locust_tree', 555.4, -314, 0.9],
    // (the overgrown bank down to the road)
    ['bush', 526.4, -317.6, 1.2],
    ['scrub_bush', 529.2, -317.9, 1.2],
    ['bush', 532, -318.3, 1.3],
    ['locust_tree', 534.4, -317.6, 0.6],
    ['bush', 536.4, -318.6, 1.2],
    ['scrub_bush', 539.4, -319, 1.25],
    ['bush', 540.6, -316, 1.2],
    ['bush', 542.6, -318.6, 1.3],
    ['locust_tree', 545, -319, 0.7],
    ['bush', 546.6, -316.4, 1.2],
    ['bush', 548.6, -319.2, 1.3],
    ['bush', 551.4, -316.2, 1.3],
    ['scrub_bush', 552, -319.6, 1.2],
    // (between the map board and the wall)
    ['bush', 509.9, -311.4, 0.9],
    ['scrub_bush', 510.4, -309.6, 0.85],
    ['bush', 505.6, -306.6, 0.9],
    ['scrub_bush', 503.8, -307.8, 1.1],
    ['oak_tree', 506.6, -303.4, 0.9],
    // (the thick hedge along the road east of the houses: listed, the car park's clear ground reaches across here)
    ['bush', 556.4, -327.2, 1.2],
    ['scrub_bush', 559, -327, 1.25],
    ['bush', 561.6, -327.3, 1.3],
    ['scrub_bush', 564.2, -326.8, 1.1],
    ['bush', 566.8, -327.1, 1.25],
    ['scrub_bush', 569.4, -326.7, 1.3],
    ['bush', 572, -326.9, 1.15],
    ['bush', 574.6, -326.4, 1.2],
    ['bush', 557.8, -324.4, 1.3],
    ['young_tree', 560.6, -323.6, 1],
    ['bush', 563.4, -324.2, 1.2],
    ['young_tree', 566.2, -322.8, 1.2],
    ['scrub_bush', 568.6, -324, 1.3],
    ['young_tree', 571.4, -322.4, 1.1],
    ['bush', 574, -323.6, 1.3],
    ['locust_tree', 558.6, -320.4, 0.75],
    ['hornbeam_tree', 564.6, -318.8, 0.7],
    ['locust_tree', 570.8, -317.8, 0.85],
    ['walnut_tree', 576.4, -316.4, 0.75],
  ] as [string, number, number, number][]
).map(([asset, x, z, scale]) => ({ asset, site: AT_WORLD, x, z, scale }));

const RENDER = '#e4dfd2';
const FRAME = '#5b3b22';
const BOARD = '#7b5330';
const BEAM = '#4d3320';
/** The dry-stone walls: dark and mossy, paler where the top courses were laid again. */
const MOSSY = '#7d7b66';
const PALE_STONE = '#d8cdb9';
const PANE = '#8399a6';
const GREEN = '#2c6b48';
const DARK_SHEET = '#5c4f47';

/** The pavilion's wall in its frame, from the bank at the west end round the corner to the white house (x, z of the foot). */
const WALL: V2[] = [
  [-8.1, 0.6],
  [-8.2, -1.6],
  [-7.7, -2.9],
  [-6.7, -3.6],
  [-5.4, -3.85],
  [-1.6, -3.85],
  [2.4, -3.85],
  [6.2, -3.85],
  [6.9, -3.5],
  [7.15, -1.6],
];
/** How far it leans back over its height (m). */
const BATTER = 0.45;

/** The log fence on the lane's lower side (world), and the lamps and bins behind it. */
const FENCE: V2[] = [2, 3, 4, 5, 6, 7, 8].map((i) => laneEdge(i, -1, 0.3));

/** The beer garden's posts (local x, z of their house). */
const GARDEN_POSTS: [number, number][] = [-3.4, 0.5, 4.4, 8.3].flatMap(
  (x): [number, number][] => [
    [x, -3.4],
    [x, 3.4],
  ],
);

export function hutColliders(
  ground: (x: number, z: number) => number,
): StaticCollider[] {
  /** A thin box along a -> b (world), `h` m over the lower ground of its ends. */
  const run = (a: V2, b: V2, h: number, t: number): StaticCollider =>
    turnedBoxCollider(
      AT_WORLD,
      (a[0] + b[0]) / 2,
      (a[1] + b[1]) / 2,
      Math.atan2(b[1] - a[1], b[0] - a[0]),
      Math.hypot(b[0] - a[0], b[1] - a[1]) / 2,
      t,
      Math.min(ground(...a), ground(...b)) - 0.5,
      h + 0.5,
    );
  const body = (h: House, height: number): StaticCollider =>
    boxCollider(h.site, [-h.hw, h.hw, -h.hd, h.hd], h.level - 4, height + 4);
  const wall = WALL.map(([x, z]) => toWorld(FRONT.site, x, z));
  return [
    body(FRONT, 3.4),
    body(BACK, 5),
    body(DINER, 5),
    ...wall.slice(1).map((b, i) => run(wall[i], b, 4, 0.2)),
    ...FENCE.slice(1).map((b, i) => run(FENCE[i], b, 1, 0.1)),
    boxCollider(GARDEN.site, [-8.6, -4.6, 0.6, 3.6], GARDEN.level - 2, 5),
    ...GARDEN_POSTS.map(([x, z]) =>
      cylinderCollider(GARDEN.site, x, z, GARDEN.level - 2, 0.15, 5),
    ),
  ];
}

/**
 * A dry-stone retaining wall along `pts` (local x, z of its foot; the bank behind it on the left hand going along): the face
 * from `foot` up to `top`, leaning back `batter` m, its upper `pale` m in lighter stone, and a stone top `deep` m wide.
 */
function stoneWall(
  l: Local,
  pts: V2[],
  foot: (x: number, z: number) => number,
  top: number,
  o: { batter?: number; pale?: number; deep?: number } = {},
): void {
  const { batter = BATTER, pale = 0, deep = 0.9 } = o;
  // (the outward normal at each point: the mean of its two runs')
  const out = pts.map((_, i): V2 => {
    const p = pts[Math.max(0, i - 1)];
    const q = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [(q[1] - p[1]) / len, -(q[0] - p[0]) / len];
  });
  const at = (i: number, y: number, back = 0): V3 => {
    const low = foot(...pts[i]);
    const t = Math.max(0, (y - low) / Math.max(0.5, top - low));
    const w = batter * t + back;
    return [pts[i][0] - out[i][0] * w, y, pts[i][1] - out[i][1] * w];
  };
  let run = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const len = Math.hypot(
      pts[i + 1][0] - pts[i][0],
      pts[i + 1][1] - pts[i][1],
    );
    const n: V3 = [out[i][0] + out[i + 1][0], 0.1, out[i][1] + out[i + 1][1]];
    const face = (y0: [number, number], y1: number, c: string): void => {
      const [a, b] = [at(i, y0[0]), at(i + 1, y0[1])];
      const [d, e] = [at(i, y1), at(i + 1, y1)];
      l.fan('drystone', [a, b, e, d], c, n, (p) => [
        p === a || p === d ? run : run + len,
        p[1],
      ]);
    };
    const mid = top - pale;
    face([foot(...pts[i]) - 0.4, foot(...pts[i + 1]) - 0.4], mid, MOSSY);
    if (pale) face([mid, mid], top, PALE_STONE);
    l.fan(
      'drystone',
      [at(i, top), at(i + 1, top), at(i + 1, top, deep), at(i, top, deep)],
      pale ? PALE_STONE : MOSSY,
      [0, 1, 0],
      (p) => [p[0], p[2]],
    );
    run += len;
  }
}

/** A timber rail with X-braced bays between two points at floor level `y`. */
function rail(
  l: Local,
  a: [number, number],
  b: [number, number],
  y: number,
): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.round(len / 1.8));
  const at = (i: number): [number, number] => [
    a[0] + ((b[0] - a[0]) * i) / n,
    a[1] + ((b[1] - a[1]) * i) / n,
  ];
  for (let i = 0; i <= n; i++)
    post(l, ...at(i), y - 0.1, y + 1.02, 0.1, 'timberPost', BEAM);
  wallSeg(l, a, b, y + 0.95, y + 1.05, 0.12, 'timber', BOARD);
  wallSeg(l, a, b, y + 0.12, y + 0.2, 0.08, 'timber', BOARD);
  for (let i = 0; i < n; i++) {
    const [p, q] = [at(i), at(i + 1)];
    strut(
      l,
      [p[0], y + 0.2, p[1]],
      [q[0], y + 0.95, q[1]],
      0.06,
      'timber',
      BOARD,
    );
    strut(
      l,
      [p[0], y + 0.95, p[1]],
      [q[0], y + 0.2, q[1]],
      0.06,
      'timber',
      BOARD,
    );
  }
}

/** Steel-framed panes on a face: `cols` across a0..a1, the rows' heights given by `ys`. */
function steelGlazing(
  l: Local,
  h: Body,
  f: 'n' | 's' | 'e' | 'w',
  a0: number,
  a1: number,
  ys: number[],
  cols: number,
): void {
  fbox(l, h, f, 'glass', a0, a1, -0.03, 0, ys[0], ys[ys.length - 1], PANE);
  for (let i = 0; i <= cols; i++) {
    const a = a0 + ((a1 - a0) * i) / cols;
    fbox(
      l,
      h,
      f,
      'paint',
      a - 0.045,
      a + 0.045,
      0,
      0.05,
      ys[0],
      ys[ys.length - 1],
      GREEN,
    );
  }
  for (const y of ys)
    fbox(l, h, f, 'paint', a0, a1, 0, 0.045, y - 0.04, y + 0.04, GREEN);
}

/**
 * The pavilion: glass in green steel frames along the lane, grey block walls at its ends, a green glazed screen with a door
 * on the west side, a dark corrugated lean-to roof, highest over the front and far out over it.
 */
function pavilion(l: Local): void {
  const { hw, hd } = FRONT;
  const b: Body = { hw, hd };
  const EF = 2.75;
  const EB = 2.15;
  const eave = (z: number): number => EF + ((EB - EF) * (z + hd)) / (2 * hd);
  const BLOCK = '#b3b3ad';
  // Floor, back and east walls, the block end at the west corner of the front.
  l.box('concrete', [-hw - 0.1, -1.2, -hd - 0.1], [hw, 0.04, hd], '#a8a49a');
  l.box('wall', [-hw, 0, hd - 0.2], [hw, EB, hd], BLOCK);
  const gable = (x0: number, x1: number, z0: number, z1: number): void => {
    for (const [x, n] of [
      [x0, -1],
      [x1, 1],
    ])
      l.fan(
        'wall',
        [
          [x, 0, z0],
          [x, 0, z1],
          [x, eave(z1), z1],
          [x, eave(z0), z0],
        ],
        BLOCK,
        [n, 0, 0],
        (p) => [p[2], p[1]],
      );
    for (const [z, n] of [
      [z0, -1],
      [z1, 1],
    ])
      l.fan(
        'wall',
        [
          [x0, 0, z],
          [x1, 0, z],
          [x1, eave(z), z],
          [x0, eave(z), z],
        ],
        BLOCK,
        [0, 0, n],
        (p) => [p[0], p[1]],
      );
  };
  gable(hw - 0.2, hw, -hd, hd);
  gable(-hw, -hw + 1.75, -hd, -hd + 1.1);
  // (the courses of the block wall: thin joints)
  for (let y = 0.2; y < EF - 0.1; y += 0.2)
    l.box(
      'paint',
      [-hw - 0.004, y, -hd - 0.004],
      [-hw + 1.754, y + 0.012, -hd + 1.104],
      '#96968f',
    );
  // The glass front: a low light sill, a tall pane and a top light in each bay, terracotta pots on the sill.
  const g0 = -hw + 1.75;
  const g1 = hw - 0.2;
  l.box('paint', [g0, 0, -hd], [g1, 0.22, -hd + 0.12], '#d9d8d0');
  steelGlazing(l, b, 'n', g0, g1, [0.22, 1.25, 1.9, EF - 0.06], 8);
  for (const [i, x] of [-3.4, -2.6, -2.3, -0.9, 0.5, 0.9, 2.6, 4.1].entries())
    l.box(
      'paint',
      [x - 0.13, 0.02, -hd - 0.42],
      [x + 0.13, 0.26 + (i % 3) * 0.05, -hd - 0.16],
      i % 3 ? '#a9583a' : '#96492f',
    );
  // The west screen: panelled below, glazed above, the door at its front end.
  const w0 = -hd + 1.1;
  l.box('paint', [-hw - 0.03, 0, w0], [-hw + 0.03, 0.75, hd - 0.2], GREEN);
  steelGlazing(l, b, 'w', w0, hd - 0.2, [0.75, 1.45, EB], 7);
  fbox(l, b, 'w', 'paint', w0 + 1.02, w0 + 1.12, 0, 0.07, 0, EB, '#235a3b');
  fbox(
    l,
    b,
    'w',
    'metal',
    w0 + 0.86,
    w0 + 0.98,
    0.05,
    0.1,
    1.0,
    1.06,
    '#c9c9c4',
  );
  // A dark room behind the glass.
  l.box('paint', [g0, 0.05, -hd + 0.5], [g1, EB, -hd + 0.55], '#22282a');
  l.box('paint', [-hw + 0.5, 0.05, w0], [-hw + 0.55, EB, hd - 0.2], '#22282a');
  // The roof: corrugated sheet on green steel, far out over the front and the west end.
  const [z0, z1] = [-hd - 1.05, hd + 0.35];
  const [x0, x1] = [-hw - 1.1, hw + 0.4];
  const roof: V3[] = [
    [x0, eave(z0) + 0.14, z0],
    [x1, eave(z0) + 0.14, z0],
    [x1, eave(z1) + 0.14, z1],
    [x0, eave(z1) + 0.14, z1],
  ];
  const uv = (p: V3): V2 => [p[0], p[2]];
  l.fan('sheet', roof, DARK_SHEET, [0, 1, 0], uv);
  l.slab(roof, [0, 1, 0], uv, {
    under: 0.05,
    soffit: '#6f6a64',
    fascia: '#4a403a',
  });
  for (let x = x0 + 0.25; x < x1; x += 1.45)
    strut(
      l,
      [x, eave(z0) + 0.05, z0 + 0.05],
      [x, eave(z1) + 0.05, z1 - 0.05],
      0.08,
      'paint',
      GREEN,
    );
  // Whitewashed retaining walls in steps behind the west yard, a paved yard in front of the screen.
  l.box(
    'wall',
    [-hw - 1.6, -0.5, hd + 0.1],
    [-hw - 0.05, 1.05, hd + 0.8],
    '#e2e1da',
  );
  l.box(
    'wall',
    [-hw - 1.4, -0.5, hd + 0.8],
    [-hw - 0.05, 2.0, hd + 1.4],
    '#d6d5cd',
  );
  l.box(
    'concrete',
    [-hw - 2, -0.5, -2.2],
    [-hw - 0.1, 0.05, hd + 0.1],
    '#b9b3a4',
  );
}

/** The white house: one storey over a stone base that runs down to the lane, red sheet on a gable roof, a chimney. */
function backWing(l: Local): void {
  const h = BACK;
  const { hw, hd } = h;
  l.box('render', [-hw, -4, -hd], [hw, 0.1, hd], RENDER);
  gabledBox(
    l,
    -hw,
    hw,
    -hd,
    hd,
    2.7,
    4.3,
    { key: 'render', color: RENDER },
    true,
    { roofColor: '#b04a3c' },
  );
  l.box(
    'drystone',
    [-hw - 0.05, -4, -hd - 0.05],
    [hw + 0.05, -1.6, hd + 0.05],
    '#a8a08c',
  );
  // (to the lane: a cellar door, two windows over it)
  win(l, h, 'n', -2.2, -1.1, -3.35, -1.3, { frame: FRAME, door: true });
  for (const a of [-1.5, 1.5])
    win(l, h, 'n', a - 0.55, a + 0.55, 0.9, 2.1, { frame: FRAME });
  for (const a of [-2.4, 0.4, 3])
    win(l, h, 's', a * 0.7 - 0.45, a * 0.7 + 0.45, 1.0, 2.1, { frame: FRAME });
  l.box('brick', [1.2, 3, 1.4], [1.8, 5.1, 2], '#b5705a');
  l.box('wall', [1.1, 5.1, 1.3], [1.9, 5.2, 2.1], '#c9c4ba');
}

/** The house beside it: a plain lower floor on the lane, a green boarded floor over it, a low grey sheet roof. */
function diner(l: Local): void {
  const h = DINER;
  const { hw, hd } = h;
  const E = 2.7;
  const LOW = -3.05;
  l.box('render', [-hw, LOW - 1, -hd], [hw, 0, hd], '#d9d4c6');
  l.box(
    'concrete',
    [-hw - 0.08, -0.12, -hd - 0.5],
    [hw + 0.08, 0.04, hd],
    '#b5b0a5',
  );
  // The lower front: a wide timber door, a window each side.
  win(l, h, 'n', -1.1, 1.1, LOW, LOW + 2.2, { frame: FRAME, door: true });
  for (const a of [-3.8, 3.8])
    win(l, h, 'n', a - 0.8, a + 0.8, LOW + 1.2, LOW + 2.2, { frame: FRAME });
  // The upper floor: green boards, a row of windows, white corner boards.
  const GREEN_BOARD = '#7f9a76';
  l.box('timber', [-hw, 0, -hd], [hw, E, hd], GREEN_BOARD);
  for (const x of [-hw, hw])
    for (const z of [-hd, hd]) post(l, x, z, 0, E, 0.16, 'paint', '#dcdccf');
  for (const a of [-4.2, -1.4, 1.4, 4.2])
    win(l, h, 'n', a - 0.65, a + 0.65, 0.85, 2.15, { frame: '#e4e3da' });
  for (const f of ['e', 'w'] as const)
    for (const a of [-3.4, 0, 3.4])
      win(l, h, f, a - 0.6, a + 0.6, 0.85, 2.15, { frame: '#e4e3da' });
  // A low gable roof of grey sheet, its ridge along the row.
  const O2 = 0.7;
  const R = E + 1.55;
  for (const s of [-1, 1]) {
    const e = E - (O2 * (R - E)) / hd;
    const pts: V3[] = [
      [-hw - O2, e + 0.05, s * (hd + O2)],
      [hw + O2, e + 0.05, s * (hd + O2)],
      [hw + O2, R + 0.05, 0],
      [-hw - O2, R + 0.05, 0],
    ];
    const uv = (p: V3): V2 => [p[0], p[2]];
    l.fan('sheet', pts, '#8f9696', [0, 1, s * 0.3], uv);
    l.slab(pts, [0, 1, s * 0.3], uv, { soffit: '#8a7a66', fascia: '#6a706f' });
    l.fan(
      'timber',
      [
        [s * hw, E - 0.02, -hd],
        [s * hw, E - 0.02, hd],
        [s * hw, R, 0],
      ],
      GREEN_BOARD,
      [s, 0, 0],
      (p) => [p[2], p[1]],
    );
  }
  l.box('metal', [2.4, E + 0.4, 2.2], [2.75, R + 0.9, 2.55], '#9aa0a3');
}

/** The beer garden: a paved terrace, tables under a pale translucent roof on timber posts, a boarded bar, a white awning. */
function beerGarden(l: Local): void {
  const { hw, hd } = GARDEN;
  flatTop(l, terrace(GARDEN), 0.05, 'pavers', '#cfc6b8');
  const [nw, ne] = terrace(GARDEN);
  rail(l, [nw[0] + 0.2, nw[1] + 0.25], [ne[0] - 0.2, ne[1] + 0.25], 0.05);
  const eave = 2.6;
  const top = 3.5;
  for (const [x, z] of GARDEN_POSTS)
    post(
      l,
      x,
      z,
      -0.3,
      z < 0 ? eave - 0.1 : top - 0.1,
      0.16,
      'timberPost',
      BEAM,
    );
  for (const [z, y] of [
    [-3.4, eave - 0.1],
    [3.4, top - 0.1],
  ])
    wallSeg(l, [-3.6, z], [8.6, z], y - 0.2, y, 0.12, 'timber', BEAM);
  for (let x = -3.4; x <= 8.4; x += 1.95)
    strut(
      l,
      [x, eave - 0.02, -3.7],
      [x, top - 0.02, 3.7],
      0.09,
      'timber',
      BEAM,
    );
  const roof: V3[] = [
    [-3.8, eave + 0.05, -3.9],
    [hw + 0.1, eave + 0.05, -3.9],
    [hw + 0.1, top + 0.05, 3.9],
    [-3.8, top + 0.05, 3.9],
  ];
  const uv = (p: V3): [number, number] => [p[0], p[2]];
  l.fan('sheet', roof, '#c9d6d8', [0, 1, 0], uv);
  l.slab(roof, [0, 1, 0], uv, { soffit: '#dfe6e4', fascia: BEAM });
  // The bar at the west end: boards, a hatch over a counter, the awning in front of it and over it.
  l.box('timber', [-hw + 0.2, -0.3, 0.6], [-4.6, 2.4, 3.6], BOARD);
  l.box('paint', [-hw + 0.6, 1.05, 0.55], [-5.0, 2.1, 0.62], '#2a211a');
  l.box('timber', [-hw + 0.5, 0.98, 0.2], [-4.9, 1.05, 0.62], BEAM);
  const aw: V3[] = [
    [-hw, 2.5, -2.2],
    [-3.9, 2.5, -2.2],
    [-3.9, 2.95, 3.8],
    [-hw, 2.95, 3.8],
  ];
  l.fan('paint', aw, '#f1efe8', [0, 1, 0], uv);
  l.slab(aw, [0, 1, 0], uv, {
    under: 0.05,
    soffit: '#dcd9d0',
    fascia: '#e8e5dc',
  });
  for (const x of [-hw + 0.15, -4.05])
    post(l, x, -2.05, 0, 2.5, 0.07, 'metal', '#b9bdbf');
  for (const x of [-1.6, 2.4, 6.4])
    for (const z of [-1.7, 1.5]) picnicTable(l, x, 0.05, z, 0);
  // The wall behind the terrace.
  wallSeg(
    l,
    [-hw, hd + 4],
    [hw + 1, hd + 4],
    -0.4,
    0.7,
    0.4,
    'drystone',
    MOSSY,
  );
}

/** The lane's old concrete: a strip in slabs of about 3 m, each its own grey, on the ground's own heights. */
function drawLane(l: Local, ground: (x: number, z: number) => number): void {
  // (over the terrain mesh, flat between its 1 m points, but not up the foot of a bank beside it)
  const top = ([x, z]: V2, up: number): V3 => {
    const y = ground(x, z);
    const [x0, z0] = [Math.floor(x), Math.floor(z)];
    const [u, v] = [x - x0, z - z0];
    const [a, b, c, d] = [
      ground(x0, z0),
      ground(x0 + 1, z0),
      ground(x0, z0 + 1),
      ground(x0 + 1, z0 + 1),
    ];
    // (a cell's two triangles, whichever way it is split)
    const mesh = Math.max(
      u > v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v,
      u + v < 1
        ? a + (b - a) * u + (c - a) * v
        : d + (c - d) * (1 - u) + (b - d) * (1 - v),
    );
    return [
      x - O.x,
      Math.max(y, Math.min(y + 0.3, mesh)) - l.baseY + up,
      z - O.z,
    ];
  };
  const mix = (a: V2, b: V2, t: number): V2 => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ];
  let slab = 0;
  const quad = (q: V2[], up: number[], color: string): void =>
    l.fan(
      'concrete',
      q.map((p, i) => top(p, up[i])),
      color,
      [0, 1, 0],
      (p) => [p[0], p[2]],
    );
  const tone = (k: number): string => {
    const v = 176 + (((k * 37) % 11) - 5) * 3;
    return `rgb(${v},${v - 9},${v - 26})`;
  };
  // The mouth: fanned from the road's edge (level with it) to the lane.
  const heads = [0, 1 / 3, 2 / 3, 1].map((t) =>
    mix(laneEdge(1, 1, -0.5), laneEdge(1, -1), t),
  );
  const DEEP = 8;
  const WIDE = 5;
  for (let i = 0; i + 1 < MOUTH.length; i++)
    for (let j = 0; j < WIDE; j++) {
      const at = (e: number, k: number): V2 =>
        mix(
          mix(MOUTH[i], MOUTH[i + 1], e / WIDE),
          mix(heads[i], heads[i + 1], e / WIDE),
          k / DEEP,
        );
      for (let k = 0; k < DEEP; k++)
        quad(
          [at(j, k), at(j + 1, k), at(j + 1, k + 1), at(j, k + 1)],
          [k, k, k + 1, k + 1].map((v) => (v ? 0.045 : 0.012)),
          tone(i),
        );
    }
  for (let i = 1; i + 1 < LANE.length; i++) {
    const [la, lb] = [laneEdge(i, -1), laneEdge(i + 1, -1)];
    const [ra, rb] = [laneEdge(i, 1), laneEdge(i + 1, 1)];
    const len = Math.hypot(lb[0] - la[0], lb[1] - la[1]);
    const n = Math.max(1, Math.round(len * 2));
    for (let k = 0; k < n; k++) {
      if (k % 6 === 0) slab++;
      const [t0, t1] = [k / n, (k + 1) / n];
      const [l0, l1] = [mix(la, lb, t0), mix(la, lb, t1)];
      const [r0, r1] = [mix(ra, rb, t0), mix(ra, rb, t1)];
      for (let c = 0; c < 6; c++)
        quad(
          [
            mix(l0, r0, c / 6),
            mix(l1, r1, c / 6),
            mix(l1, r1, (c + 1) / 6),
            mix(l0, r0, (c + 1) / 6),
          ],
          [0.045, 0.045, 0.045, 0.045],
          tone(slab),
        );
    }
  }
}

/** What stands along the lane: the log fence, lamps and bins, the direction post, the notices on the wall, the map board, the steps. */
function drawLaneside(
  l: Local,
  ground: (x: number, z: number) => number,
): void {
  const L = (x: number, z: number, h = 0): V3 => [
    x - O.x,
    ground(x, z) - l.baseY + h,
    z - O.z,
  ];
  const rel = (p: V2): V2 => [p[0] - O.x, p[1] - O.z];
  const gy = (x: number, z: number): number =>
    ground(x + O.x, z + O.z) - l.baseY;
  logRail(l, FENCE.map(rel), gy, 1.05, true);
  for (const [i, off] of [
    [3, 0.9],
    [6, 0.9],
    [8, 0.9],
  ]) {
    const [x, y, z] = L(...laneEdge(i, -1, off));
    lampPost(l, x, y, z, -YAW, 4.6, 0.9);
  }
  for (const [x, z] of [
    [518.9, -316.9],
    [533.4, -313.4],
  ]) {
    const [lx, y, lz] = L(x, z);
    bin(l, lx, y, lz, -YAW + Math.PI, '#8d9490');
  }
  // The yellow post with two red arrows at the lane's start.
  {
    const [x, y, z] = L(517.2, -317.1);
    const m = placeAt(x, y, z, Math.PI - 0.35);
    l.box('metal', [-0.045, -0.4, -0.045], [0.045, 2.35, 0.045], '#d8a92c', m);
    for (const [y0, w] of [
      [1.82, 0.62],
      [2.12, 0.62],
    ]) {
      l.box(
        'paint',
        [-0.12, y0, 0.05],
        [w - 0.1, y0 + 0.22, 0.075],
        '#b2352c',
        m,
      );
      l.box(
        'paint',
        [w - 0.18, y0 + 0.03, 0.05],
        [w - 0.02, y0 + 0.19, 0.074],
        '#b2352c',
        m,
      );
      l.box(
        'paint',
        [0, y0 + 0.09, 0.075],
        [0.34, y0 + 0.13, 0.08],
        '#ecd9d2',
        m,
      );
    }
  }
  // The steps up to the pavilion's west yard: rough stone treads, a log handrail on the bank's side.
  {
    const [a, b] = STEPS;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const yaw = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    const n = Math.round((STEPS_Y[1] - STEPS_Y[0]) / 0.18);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const y = STEPS_Y[0] + ((STEPS_Y[1] - STEPS_Y[0]) * (i + 1)) / n;
      const w = 0.7 + ((i * 13) % 5) * 0.03;
      const v = 168 + ((i * 29) % 7) * 5;
      l.box(
        'drystone',
        [-len / n / 2 - 0.05, -0.55, -w],
        [len / n / 2 + 0.05, 0.02, w],
        `rgb(${v},${v - 6},${v - 20})`,
        placeAt(
          a[0] + (b[0] - a[0]) * t - O.x,
          y - l.baseY,
          a[1] + (b[1] - a[1]) * t - O.z,
          yaw,
        ),
      );
    }
    const side: V2 = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
    const at = (t: number, h: number): V3 => [
      a[0] + (b[0] - a[0]) * t - side[0] - O.x,
      STEPS_Y[0] + (STEPS_Y[1] - STEPS_Y[0]) * t - l.baseY + h,
      a[1] + (b[1] - a[1]) * t - side[1] - O.z,
    ];
    for (const t of [0, 0.33, 0.66, 1])
      strut(l, at(t, -0.4), at(t, 1), 0.11, 'timberPost', BEAM);
    strut(l, at(-0.02, 0.95), at(1.02, 0.95), 0.1, 'timberPost', BOARD);
  }
  // The map board at the wall's foot, a cut stump with a trail mark beside it.
  {
    const [x, y, z] = L(508.4, -312.9);
    mapBoard(l, x, y, z, Math.PI + 0.5, 1.45);
    const [sx, sy, sz] = L(506.6, -312.9);
    l.add(
      'bark',
      STUMP,
      '#8a7a66',
      new Matrix4().makeTranslation(sx, sy + 0.28, sz),
    );
    l.box(
      'paint',
      [sx - 0.11, sy + 0.42, sz - 0.215],
      [sx + 0.11, sy + 0.64, sz - 0.2],
      '#c23a30',
    );
    l.box(
      'paint',
      [sx - 0.05, sy + 0.48, sz - 0.222],
      [sx + 0.05, sy + 0.58, sz - 0.21],
      '#f0efe8',
    );
  }
}

export function buildFinishHuts(
  at: (site: Site, tile: string) => Local,
  ground: (x: number, z: number) => number,
): void {
  /** The ground in a house's frame. */
  const under = (h: House, l: Local) => (x: number, z: number) =>
    ground(...toWorld(h.site, x, z)) - l.baseY;
  const front = at(FRONT.site, 'finish-huts');
  pavilion(front);
  /** The ground at the wall's foot: the lane's side of it. */
  const foot =
    (h: House, l: Local) =>
    (x: number, z: number): number =>
      Math.min(under(h, l)(x, z), under(h, l)(x, z - 0.7));
  stoneWall(front, WALL, foot(FRONT, front), 0.02, { pale: 0.85, deep: 1.1 });
  // The notices on it: a tall white board of print, a little hung askew, and a small white arrow.
  {
    const face = (y: number): number => -3.85 + BATTER * (1 + y / 3.7) - 0.06;
    const m = placeAt(-3.6, -2, face(-2), Math.PI).multiply(
      placeAt(0, 0, 0).makeRotationZ(0.07),
    );
    front.box('paint', [-0.55, -0.85, 0], [0.55, 0.85, 0.04], '#e3e8e6', m);
    // (a heading of two short green lines, then close rows of small print broken into words)
    for (let i = 0; i < 26; i++) {
      const y = 0.72 - i * 0.056;
      if (i === 3 || i === 4) continue;
      const head = i < 3;
      const end = head ? 0.24 : 0.44 - ((i * 7) % 5) * 0.05;
      for (let k = 0, x = -end; x < end - 0.04; k++) {
        const w = Math.min(end - x, 0.06 + ((i * 5 + k * 11) % 7) * 0.02);
        front.box(
          'paint',
          [x, y, 0.04],
          [x + w, y + (head ? 0.026 : 0.017), 0.043],
          head ? '#7fae9f' : '#a9b3b1',
          m,
        );
        x += w + 0.025;
      }
    }
    const a = placeAt(0.1, -1.35, face(-1.35), Math.PI);
    front.box('paint', [-0.2, -0.05, 0], [0.24, 0.05, 0.03], '#eceae2', a);
    front.box('paint', [-0.3, -0.03, 0], [-0.2, 0.03, 0.03], '#eceae2', a);
  }
  const back = at(BACK.site, 'finish-huts');
  backWing(back);
  // (the bank between it and the next house)
  stoneWall(
    back,
    [
      [BACK.hw - 0.2, -BACK.hd + 0.5],
      [BACK.hw + 1.6, -BACK.hd + 0.7],
    ],
    foot(BACK, back),
    0.05,
    { batter: 0.1 },
  );
  diner(at(DINER.site, 'finish-huts'));
  const garden = at(GARDEN.site, 'finish-huts');
  beerGarden(garden);
  {
    const [a, b, c, d] = terrace(GARDEN);
    stoneWall(garden, [d, a, b, c], foot(GARDEN, garden), 0.1, {
      batter: 0.15,
      deep: 0.4,
    });
  }
  const l = at(O, 'finish-lane');
  drawLane(l, ground);
  drawLaneside(l, ground);
}
