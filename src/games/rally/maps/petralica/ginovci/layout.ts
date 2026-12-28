import type { BuildingDef } from '../../shared/types';
import type { FarmModel } from '../../ajvatovci/farms/models';
import { STREET_FENCE } from '../../../assets/builders/yard-fences';
import data from '../data.json';
import { VILLAGE_ID } from '../village';

/**
 * Ginovci round the start: the old main road behind it and the first 230 m of the village street, laid out by eye from
 * aerial and street-level photos. World metres (x east, z south). Pure: no three.js. `s` = metres along the stage from
 * the junction (the start line is at 40), `t` = metres to the left of its middle line.
 */

export type P = [number, number];

const ROUTE = data.route as P[];

/** A point `s` m along the stage's points and `t` m left of them, with the direction there. */
export function streetAt(
  s: number,
  t = 0,
): { x: number; z: number; tx: number; tz: number } {
  let left = s;
  for (let i = 1; ; i++) {
    const [ax, az] = ROUTE[i - 1];
    const [bx, bz] = ROUTE[i];
    const l = Math.hypot(bx - ax, bz - az);
    if (left > l && i + 1 < ROUTE.length) {
      left -= l;
      continue;
    }
    const tx = (bx - ax) / l;
    const tz = (bz - az) / l;
    return { x: ax + tx * left + tz * t, z: az + tz * left - tx * t, tx, tz };
  }
}

/** The main road's middle line near the junction: its z at `x`, and its direction (east). */
const MAIN = { x: -1316.7, z: 3879.4, slope: -0.0727 };
export const mainRoadZ = (x: number): number =>
  MAIN.z + (x - MAIN.x) * MAIN.slope;
/** Half its paving (m), and its yaw (local +X along it, eastwards). */
export const MAIN_HALF = 3.65;
export const MAIN_YAW = -Math.atan(MAIN.slope);

// ----- Buildings -----

/**
 * Clay roofs, as tints over the tile's own orange (they take the red down, not up): old and brown, weathered, new.
 */
const OLD = '#a6dcf5';
const CLAY = '#d2f2f8';
const NEW = '#ffffff';
const WHITE = '#efece4';
const CREAM = '#e9dcbd';
const PEACH = '#e8cdb0';
const SAGE = '#d9dfcf';
const RED_GUTTER = '#8a2f28';

export interface House {
  b: BuildingDef;
  m: FarmModel;
  /** The long wall with the door: +1 = local +z. */
  front: 1 | -1;
  /** Outside stairs up to the first floor along the front wall, from this end of it. */
  stairs?: 1 | -1;
  /** One of the buildings of shops.ts instead of a farm house. */
  as?: 'market' | 'postOffice' | 'porchHouse';
}

/** x, z, roof length and depth, angle, floors. */
type Plan = [number, number, number, number, number, number];
let next = VILLAGE_ID + 50000;
function house(
  [x, z, w, d, angle, floors]: Plan,
  m: Partial<FarmModel>,
  front: 1 | -1,
  o: { stairs?: 1 | -1; as?: House['as']; h?: number } = {},
): House {
  const kind = m.kind ?? 'house';
  const eaves = kind === 'house' ? 1.2 : 0.8;
  return {
    b: {
      id: next++,
      x,
      z,
      w: w - eaves,
      d: d - eaves,
      angle,
      h: o.h ?? (floors > 1 ? 6.3 : 3.4),
      floors,
      type: 'house',
      source: 'manual',
      along: 0,
    },
    m: { kind, walls: WHITE, roof: CLAY, ...m },
    front,
    stairs: o.stairs,
    as: o.as,
  };
}

const E = 0.12;

/**
 * The market on the right of the start: its front stands `MARKET_T` m off the street's middle line, from its glazed
 * terrace at `MARKET_FROM` m along to `MARKET_END`.
 */
const MARKET_FROM = 17.5;
export const MARKET_END = 36;
const MARKET_T = 7.6;
const MARKET_DEEP = 7;
const MARKET_W = MARKET_END - MARKET_FROM;
/** Its three gables, first to last coming back down the street (x0, x1, ridge height), then the terrace from here (x). */
export const BAYS: [number, number, number][] = [
  [-MARKET_W / 2, -5.75, 3.75],
  [-5.75, -1.25, 4.05],
  [-1.25, 4.25, 4.7],
];
export const TERRACE = 4.25;

function marketHouse(): House {
  const p = streetAt(
    (MARKET_FROM + MARKET_END) / 2,
    -(MARKET_T + MARKET_DEEP / 2),
  );
  return {
    b: {
      id: next++,
      x: p.x,
      z: p.z,
      w: MARKET_W,
      d: MARKET_DEEP,
      angle: Math.atan2(-p.tz, -p.tx),
      h: 2.75,
      floors: 1,
      type: 'house',
      source: 'manual',
      along: 0,
    },
    m: { kind: 'house', walls: '#e2dccd', roof: '#8fa9b8' },
    front: 1,
    as: 'market',
  };
}

/** The street's asphalt ends this far from its middle line (m); the paving beside it starts a little under it. */
const STREET_HALF = 2.7;
/** The worn asphalt before the market, from the street to its front. */
export const APRON: P[] = [
  [MARKET_FROM, STREET_HALF - 0.1],
  [MARKET_END, STREET_HALF - 0.1],
  [MARKET_END, MARKET_T],
  [MARKET_FROM, MARKET_T],
].map(([s, t]): P => {
  const p = streetAt(s, -t);
  return [p.x, p.z];
});

/** The old tractor parked on the grass past the terrace, behind the timekeepers' tent, its nose to the street. */
export const TRACTOR = ((): { x: number; z: number; yaw: number } => {
  const p = streetAt(15.2, -12);
  return { x: p.x, z: p.z, yaw: Math.atan2(p.tx, p.tz) - 0.2 };
})();

/** The post office's porch: from x0 to x1 along its front, `out` m deep; its wall stands `POST_WALL` m before that. */
export const POST_PORCH = { x0: -0.6, x1: 5.9, out: 1.8 };
export const POST_WALL = 1;

export const HOUSES: House[] = [
  // Right of the start, the market; left of it, the post office and the store behind; past the green the long house.
  marketHouse(),
  house([-1317.2, 3850.4, 13, 10.2, E, 1], { roof: OLD, walls: '#ffffff' }, 1, {
    as: 'postOffice',
    h: 3.1,
  }),
  house([-1336, 3851, 21, 14.5, E, 1], { roof: NEW }, 1, {
    as: 'porchHouse',
    h: 3.6,
  }),
  house([-1318, 3841.6, 13, 6.6, E, 1], { kind: 'barn', roof: CLAY }, -1, {
    h: 2.9,
  }),
  // Beside its parking: the big dark-roofed house; across the main road, the white one with its outside stairs.
  house([-1363, 3847.5, 19.5, 13, E, 2], { roof: OLD, walls: CREAM }, 1),
  house([-1359, 3912, 14, 12.4, 0, 2], { roof: CLAY }, -1, { stairs: 1 }),
  // West side, from the junction.
  house(
    [-1311, 3824.6, 18, 13, E + Math.PI / 2, 2],
    { roof: CLAY, gutter: RED_GUTTER },
    -1,
    { stairs: 1 },
  ),
  house([-1293.4, 3815.6, 11.6, 6.2, E, 1], { kind: 'barn', roof: CLAY }, 1, {
    h: 2.9,
  }),
  house([-1287, 3787, 9.4, 9, E, 1], { roof: OLD, walls: CREAM }, 1),
  house([-1290.5, 3770, 27, 12, E, 2], { roof: '#d8d0d0', walls: PEACH }, 1),
  house([-1280, 3747, 12, 9.6, 0.1, 2], { roof: CLAY, walls: CREAM }, 1),
  house([-1279, 3733.5, 10, 7, 0, 1], { kind: 'barn', roof: '#97968f' }, 1, {
    h: 2.8,
  }),
  house([-1270, 3712, 14, 12.4, E, 2], { roof: NEW, gutter: RED_GUTTER }, 1, {
    stairs: 1,
  }),
  house([-1277, 3690, 12.4, 11, E, 2], { roof: OLD, walls: SAGE }, 1),
  house([-1274, 3672.6, 14.4, 12.4, 0.1, 2], { roof: CLAY, walls: PEACH }, 1),
  // East side.
  house([-1284.2, 3851.6, 15.2, 12, 0.2, 2], { roof: CLAY }, 1, { stairs: 1 }),
  house([-1278.6, 3842.2, 15.5, 7.6, E, 1], { roof: OLD, walls: CREAM }, -1),
  house([-1273.7, 3822.5, 7, 6.6, E, 1], { kind: 'barn', roof: OLD }, -1, {
    h: 2.7,
  }),
  house([-1262.5, 3828.5, 15, 12, 0.17, 2], { roof: CLAY, walls: SAGE }, 1),
  house(
    [-1265.6, 3808.2, 18.5, 7.6, -1.02, 1],
    { roof: CLAY, walls: CREAM },
    -1,
    { h: 3.3 },
  ),
  house([-1259, 3787, 6.4, 5.4, 0.17, 1], { kind: 'barn', roof: OLD }, 1, {
    h: 2.6,
  }),
  house(
    [-1249.6, 3790.5, 15.5, 10.4, 0.17, 1],
    {
      kind: 'house',
      sheet: true,
      roof: '#a9aaa6',
      walls: '#d9d5cb',
    },
    1,
    { h: 3.6 },
  ),
  house([-1245, 3769.3, 23.5, 7.6, 0.27, 1], { roof: OLD }, 1, { h: 3.2 }),
  house([-1232.6, 3670.6, 14.6, 9, 0.12, 2], { roof: CLAY }, 1),
  // The sheds: beside the kiosk on the main road, the long store behind the tunnels.
  house(
    [-1284, 3868.9, 8.6, 4.4, MAIN_YAW * -1, 1],
    {
      kind: 'barn',
      roof: NEW,
      walls: '#d98a4a',
    },
    1,
    { h: 2.5 },
  ),
  house([-1238, 3847.5, 24, 6.8, 0, 1], { kind: 'barn', roof: OLD }, 1, {
    h: 2.8,
  }),
];

export const POST_OFFICE = HOUSES.find((h) => h.as === 'postOffice')!;

export const MARKET = HOUSES.find((h) => h.as === 'market')!;
/** The beer crates and fridges along the market's front, as POST_SOLIDS. */
export const MARKET_STACKS: [number, number, number, number] = [
  (TERRACE - MARKET_W / 2) / 2,
  MARKET_DEEP / 2 + 0.36,
  (TERRACE + MARKET_W / 2) / 2,
  0.36,
];

/** What stands before the post office, in its own frame: middle x, z and half sizes (the porch room, a pillar, the wall). */
export const POST_SOLIDS: [number, number, number, number][] = (() => {
  const [W, D] = [POST_OFFICE.b.w / 2, POST_OFFICE.b.d / 2];
  const { x0, x1, out } = POST_PORCH;
  const z = D + out + POST_WALL;
  const room = x0 + 2.75;
  const right = x1 + 0.7;
  return [
    [(room + x1) / 2, D + out / 2, (x1 - room) / 2, out / 2],
    [x0 + 0.25, D + out - 0.2, 0.25, 0.2],
    [(right - W) / 2, z, (right + W) / 2, 0.15],
    [right, (z + D - 0.5) / 2, 0.15, (z - D + 0.5) / 2],
  ];
})();

/** The rows of village.json these stand in for (the same houses, placed before the street was). */
const ROWS = [
  380, 381, 382, 383, 384, 385, 386, 493, 494, 495, 496, 497, 498, 499, 500,
  501, 502, 503, 579, 580, 581, 582, 583,
];
export const REPLACED = new Set(ROWS.map((i) => VILLAGE_ID + i));

// ----- The street -----

/** The fences stand this far off the road's middle line (m), the poles just before them. */
export const FENCE_T = 4.8;
export const POLE_T = 4.25;

export type FenceKind =
  Exclude<keyof typeof STREET_FENCE, 'blueGate'> | 'block' | 'white' | 'mesh';

/** A run of one kind of fence along the street: side (+1 = left), from, to, and where its gates are (m along). */
export interface FenceRun {
  side: 1 | -1;
  from: number;
  to: number;
  kind: FenceKind;
  gates?: number[];
}

/**
 * The yard on the right at the start line, past the market, is open up to here (m along). The left
 * wall leaves a gap at the line for the foot of the start arch.
 */
export const START_YARD = 45;

export const FENCES: FenceRun[] = [
  { side: 1, from: 22, to: 37, kind: 'iron', gates: [32] },
  { side: 1, from: 43, to: 52, kind: 'block' },
  { side: 1, from: 52, to: 67, kind: 'stone', gates: [59.5] },
  { side: 1, from: 80, to: 101, kind: 'mesh' },
  { side: 1, from: 101, to: 110, kind: 'iron' },
  { side: 1, from: 110, to: 125, kind: 'stone', gates: [115, 118] },
  { side: 1, from: 126, to: 150, kind: 'greenIron', gates: [140] },
  { side: 1, from: 150, to: 168, kind: 'block', gates: [159] },
  { side: 1, from: 168, to: 195, kind: 'iron', gates: [184] },
  { side: 1, from: 195, to: 231, kind: 'mesh' },
  { side: -1, from: START_YARD, to: 57, kind: 'block', gates: [50] },
  { side: -1, from: 57, to: 69, kind: 'greenIron', gates: [66] },
  { side: -1, from: 94, to: 106, kind: 'block' },
  { side: -1, from: 106, to: 115, kind: 'stone', gates: [110] },
  { side: -1, from: 116, to: 128, kind: 'white', gates: [125] },
  { side: -1, from: 203, to: 227, kind: 'iron', gates: [216] },
];

/** The village street ends here, where the map's own fences take over (m along). */
export const STREET_END = 231;

// ----- Poles -----

export interface Pole {
  x: number;
  z: number;
  /** Unit direction of the line. */
  tx: number;
  tz: number;
  kind: 'concrete' | 'wood';
  lamp: boolean;
}

/** Along the street, on its left past the corner pole on its right; concrete with a lamp and older wooden ones between. */
const STREET_POLES = [11.4, 47, 78, 107, 138, 170, 202, 234, 268, 302, 336].map(
  (s, i): Pole => {
    const p = streetAt(s, i ? POLE_T : -4.5);
    const wood = i % 3 === 2;
    return { ...p, kind: wood ? 'wood' : 'concrete', lamp: !wood };
  },
);

/** Along the north side of the main road, clear of the lay-by and the mouths of the lanes. */
const MAIN_POLES = [
  -1570, -1532, -1494, -1457, -1420, -1385, -1346.5, -1288, -1252, -1215, -1178,
  -1141, -1104, -1067, -1030,
].map((x, i): Pole => {
  const d = Math.hypot(1, MAIN.slope);
  return {
    x,
    z: mainRoadZ(x) - (x > -1375 && x < -1318 ? 9.6 : 6.4),
    tx: 1 / d,
    tz: MAIN.slope / d,
    kind: i % 2 ? 'wood' : 'concrete',
    lamp: i % 2 === 0 && x > -1430 && x < -1170,
  };
});

export const POLE_LINES: Pole[][] = [STREET_POLES, MAIN_POLES];
/** The one on the right of the street's mouth, by the timekeepers' tent. */
export const CORNER_POLE = STREET_POLES[0];

// ----- The junction -----

/** The lay-by along the main road, worn asphalt too. */
export const LAYBY: P[] = [
  [-1376, mainRoadZ(-1376) - MAIN_HALF + 0.2],
  [-1370, mainRoadZ(-1370) - 7.6],
  [-1320.4, mainRoadZ(-1320.4) - 7.2],
  [-1319.5, mainRoadZ(-1319.5) - MAIN_HALF + 0.2],
];
/** The walk along the front of the long house. */
export const SHOP_WALK: P[] = [
  [-1346, 3856.6],
  [-1325.4, 3859],
  [-1325.6, 3860.9],
  [-1346.2, 3858.5],
];
/** The two little greens between the lot and the lay-by: the railed one with its paths, the one behind the bus stop. */
export const GREEN: P[] = [
  [-1340, 3863.4],
  [-1325, 3864.8],
  [-1320.8, 3867.8],
  [-1320.4, mainRoadZ(-1320.4) - 7.2],
  [-1339.8, mainRoadZ(-1339.8) - 7.4],
];
const STOP_GREEN: P[] = [
  [-1353, 3865.6],
  [-1341.6, 3866.4],
  [-1341.7, mainRoadZ(-1341.7) - 7.4],
  [-1352.8, mainRoadZ(-1352.8) - 7.5],
];
export const GREEN_PATHS: P[][] = [
  [
    [-1331.6, 3864.2],
    [-1331.4, 3868.6],
    [-1331.3, 3873.1],
  ],
  [
    [-1331.4, 3868.6],
    [-1326, 3868.8],
    [-1320.7, 3869.4],
  ],
];
/**
 * The lot between the post office, the long house and the greens: one stretch of worn asphalt from the main road to their
 * walls, open to the street.
 */
export const LOT: P[] = [
  [-1354.4, 3857.2],
  SHOP_WALK[3],
  SHOP_WALK[2],
  [-1324.9, 3857.6],
  [-1311.4, 3859.2],
  ...[21.4, 16, 10.5, 5].map((s): P => {
    const p = streetAt(s, STREET_HALF - 0.1);
    return [p.x, p.z];
  }),
  [-1319.5, mainRoadZ(-1319.5) - MAIN_HALF + 0.2],
  GREEN[3],
  GREEN[2],
  GREEN[1],
  GREEN[0],
  STOP_GREEN[1],
  STOP_GREEN[0],
  [-1354.4, 3865.5],
];

/** Barriers across the mouth of the street and the lot (the main road stays open): from this x, one every 2.2 m. */
const CLOSED_FROM = -1319.4;
export const CLOSED_COUNT = 5;
export const closedAt = (i: number): P => {
  const x = CLOSED_FROM + (i + 0.5) * 2.2;
  return [x, mainRoadZ(x) - MAIN_HALF - 2.1];
};

/** The concrete yard before the long red-roofed house. */
export const YARD: P[] = [
  [-1276.8, 3764.6],
  [-1266.6, 3764.8],
  [-1270.4, 3778.6],
  [-1278.4, 3777.6],
];

/** The bus shelter (its open side to the road), the stop's sign, the containers. */
export const SHELTER = { x: -1350.2, z: mainRoadZ(-1350.2) - 8.4 };
export const BUS_SIGN: P = [-1344.8, mainRoadZ(-1344.8) - 7.7];
export const CONTAINERS: { x: number; z: number; color: string }[] = [
  { x: -1353.6, z: mainRoadZ(-1353.6) - 8.4, color: '#6d7a70' },
  { x: -1355.5, z: mainRoadZ(-1355.5) - 8.5, color: '#d9772a' },
  { x: -1357.4, z: mainRoadZ(-1357.4) - 8.6, color: '#d9b52c' },
];

/** The blue sheet roof on posts over the yard of the first house (x0, z0, x1, z1), and its height. */
export const CANOPY = { x: -1298, z: 3826, w: 8, d: 9, h: 2.9, yaw: -0.12 };

/** Its six posts, as build.ts draws them. */
export function canopyPosts(): P[] {
  const [c, s] = [Math.cos(CANOPY.yaw), Math.sin(CANOPY.yaw)];
  return [-0.5, 0, 0.5].flatMap((u) =>
    [-0.5, 0.5].map((v): P => {
      const [x, z] = [u * CANOPY.w, v * CANOPY.d];
      return [CANOPY.x + x * c + z * s, CANOPY.z - x * s + z * c];
    }),
  );
}

/** Plastic tunnels (variant 0 = 18 m, 1 = 12 m), yaw in degrees. */
export const TUNNELS: { x: number; z: number; yaw: number; variant: 0 | 1 }[] =
  [
    { x: -1267.5, z: 3859.6, yaw: 0, variant: 0 },
    { x: -1249.4, z: 3859.4, yaw: 0, variant: 0 },
    { x: -1336, z: 3816, yaw: -4, variant: 1 },
    { x: -1301, z: 3694, yaw: 0, variant: 1 },
    { x: -1225, z: 3738, yaw: 8, variant: 1 },
  ];

// ----- Trees -----

const row = (a: P, b: P, n: number): P[] =>
  Array.from({ length: n }, (_, i): P => {
    // (planted by hand: neither the spacing nor the line is exact)
    const j = Math.sin(i * 12.9898 + a[0]) * 0.45;
    const k = (i + j * 0.4) / Math.max(1, n - 1);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k + j];
  });

/** Lombardy poplars: the rows of the grove across the road, singles and rows along its south side, and by the brook. */
export const POPLARS: P[] = [
  ...row([-1325, 3888], [-1322, 3924], 10),
  ...row([-1330.5, 3890], [-1327.5, 3926], 10),
  ...row([-1336, 3893], [-1333, 3926], 9),
  [-1339, 3888.4],
  ...row([-1402, 3892.6], [-1384, 3892.2], 5),
  ...row([-1160, 3875.6], [-1128, 3873.4], 8),
  ...row([-1097, 3871], [-1072, 3869.2], 6),
  ...row([-1040, 3866.4], [-1000, 3863.6], 9),
  ...row([-1012, 3874], [-1034, 3942], 15),
  ...row([-960, 3860.4], [-884, 3855], 16),
  ...row([-1580, 3962], [-1530, 4015], 14),
];

/** Walnuts and other old trees over the walls of the street and at the corner. */
export const OLD_TREES: { at: P; asset: string; scale: number }[] = [
  { at: [-1291.8, 3870.2], asset: 'walnut_tree', scale: 1.15 },
  { at: [-1279.6, 3830.4], asset: 'walnut_tree', scale: 1.05 },
  { at: [-1291.6, 3799.4], asset: 'walnut_tree', scale: 0.9 },
  { at: [-1274, 3758.6], asset: 'walnut_tree', scale: 0.95 },
  { at: [-1249, 3752.4], asset: 'walnut_tree', scale: 1 },
  { at: [-1306, 3841.4], asset: 'fruit_tree', scale: 1.1 },
  { at: [-1268, 3698.6], asset: 'fruit_tree', scale: 1 },
  { at: [-1240.5, 3716.6], asset: 'fruit_tree', scale: 1.1 },
];

/** Clipped cypress behind the fences: side, from, to (m along). */
export const HEDGES: [1 | -1, number, number][] = [
  [1, 44, 51],
  [1, 169, 181],
];

/** Is (x, z) within `m` of the polygon? */
export function nearPolygon(poly: P[], x: number, z: number, m: number) {
  let inside = false;
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j];
    const [bx, bz] = poly[i];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
      inside = !inside;
    const ex = bx - ax;
    const ez = bz - az;
    const k = Math.max(
      0,
      Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)),
    );
    d = Math.min(d, Math.hypot(ax + ex * k - x, az + ez * k - z));
  }
  return inside || d < m;
}
