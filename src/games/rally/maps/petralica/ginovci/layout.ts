import type { BuildingDef, PadDef } from '../../shared/types';
import type { FarmModel } from '../../ajvatovci/farms/models';
import { STREET_FENCE } from '../../../assets/builders/yard-fences';
import data from '../data.json';
import { VILLAGE_ID } from '../village';
import { DETAILS, type HouseDetail } from './house-details';

/**
 * Ginovci round the start: the old main road behind it and the first 230 m of the village street (its power poles run on
 * to 1 km), laid out by eye from aerial and street-level photos. World metres (x east, z south). Pure: no three.js.
 * `s` = metres along the stage from the junction (the start line is at 40), `t` = metres to the left of its middle line.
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
const OLD = '#88d1fc';
const CLAY = '#aeffff';
const NEW = '#b4f1fc';
const WHITE = '#efece4';
const CREAM = '#e9dcbd';
const SAGE = '#d9dfcf';
const RED_GUTTER = '#8a2f28';

export interface House {
  b: BuildingDef;
  m: FarmModel;
  /** The long wall with the door: +1 = local +z. */
  front: 1 | -1;
  /** Outside stairs up to the first floor along the front wall, from this end of it, split logs under them. */
  stairs?: 1 | -1;
  /** One of the buildings of shops.ts instead of a farm house. */
  as?: 'market' | 'postOffice' | 'porchHouse' | 'kiosk';
  /** Built close up as the valley's houses are (valley/houses.ts). */
  detail?: HouseDetail;
}

/** x, z, roof length and depth, angle, floors. */
type Plan = [number, number, number, number, number, number];
let next = VILLAGE_ID + 50000;
function house(
  [x, z, w, d, angle, floors]: Plan,
  m: Partial<FarmModel>,
  front: 1 | -1,
  o: {
    stairs?: 1 | -1;
    as?: House['as'];
    h?: number;
    detail?: HouseDetail;
  } = {},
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
    detail: o.detail,
  };
}

const E = 0.12;

/**
 * The market on the right of the start: its front stands `MARKET_T` m off the street's middle line, from its glazed
 * terrace at `MARKET_FROM` m along to `MARKET_END`.
 */
const MARKET_FROM = 20.2;
export const MARKET_END = 36.7;
const MARKET_T = 7.6;
const MARKET_DEEP = 7;
const MARKET_W = MARKET_END - MARKET_FROM;
/** Its three gables, first to last coming back down the street (x0, x1, ridge height), then the terrace from here (x). */
export const BAYS: [number, number, number][] = [
  [-MARKET_W / 2, 3.5 - MARKET_W / 2, 3.75],
  [3.5 - MARKET_W / 2, 8 - MARKET_W / 2, 4.05],
  [8 - MARKET_W / 2, 13.5 - MARKET_W / 2, 4.7],
];
export const TERRACE = 13.5 - MARKET_W / 2;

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
/** The paved yard on the left, from the white fence to the shop (m along). */
export const YARD_FROM = 110.7;
export const YARD_TO = 121.4;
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

/** The old tractor before the kiosk, behind the timekeepers' tent, its nose to the street. */
export const TRACTOR = { x: -1295.6, z: 3869.3, yaw: Math.PI - 0.1 };

/** The heap of split logs on the grass between the canal's railing and the yard's drive. */
export const HEAP: P = [-1302, 3872.8];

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
    { stairs: 1, detail: DETAILS.canopy },
  ),
  house([-1293.4, 3815.6, 11.6, 6.2, E, 1], { kind: 'barn', roof: CLAY }, 1, {
    h: 2.9,
    detail: DETAILS.outbuilding,
  }),
  house([-1287, 3787, 9.4, 9, E, 2], { roof: OLD }, 1, {
    detail: DETAILS.walnut,
  }),
  house([-1290.5, 3770, 27, 12, E, 2], { roof: CLAY }, 1, {
    detail: DETAILS.yard,
  }),
  house([-1280, 3747, 12, 9.6, 0.1, 1], { roof: CLAY }, 1, {
    h: 4.4,
    detail: DETAILS.gable,
  }),
  house([-1277.5, 3733.5, 6, 5, 0, 1], { kind: 'barn', roof: '#97968f' }, 1, {
    h: 2.4,
    detail: DETAILS.hut,
  }),
  house([-1270, 3712, 14, 12.4, E, 2], { roof: NEW }, 1, {
    stairs: 1,
    detail: DETAILS.grey,
  }),
  house([-1277, 3690, 12.4, 11, E, 2], { roof: OLD }, 1, {
    detail: DETAILS.brick,
  }),
  house([-1274, 3672.6, 14.4, 12.4, 0.1, 2], { roof: CLAY }, 1, {
    detail: DETAILS.ochre,
  }),
  // East side.
  house([-1284.2, 3851.6, 15.2, 12, 0.2, 2], { roof: CLAY }, 1, {
    stairs: 1,
    detail: DETAILS.market,
  }),
  house([-1278.6, 3842.2, 15.5, 7.6, E, 2], { roof: OLD }, -1, {
    h: 5.8,
    detail: DETAILS.loggia,
  }),
  house([-1273.7, 3822.5, 7, 6.6, E, 1], { kind: 'barn', roof: OLD }, -1, {
    h: 2.7,
    detail: DETAILS.mud,
  }),
  house([-1262.5, 3828.5, 15, 12, 0.17, 2], { roof: CLAY, walls: SAGE }, 1),
  house(
    [-1265.6, 3808.2, 18.5, 7.6, -1.02, 1],
    { roof: CLAY, walls: CREAM },
    -1,
    { h: 3.3, detail: DETAILS.blue },
  ),
  house([-1259, 3787, 6.4, 5.4, 0.17, 1], { kind: 'barn', roof: OLD }, 1, {
    h: 2.6,
    detail: DETAILS.planks,
  }),
  house([-1249.6, 3790.5, 15.5, 10.4, 0.17, 2], { roof: OLD }, 1, {
    detail: DETAILS.pink,
  }),
  house([-1245, 3769.3, 23.5, 7.6, 0.27, 1], { roof: OLD }, 1, {
    h: 3.2,
    detail: DETAILS.long,
  }),
  house([-1229.8, 3670.2, 14.6, 9, 0.12, 1], { roof: CLAY }, 1, {
    h: 3.2,
    detail: DETAILS.steep,
  }),
  // The kiosk on the main road with a shed behind it, the long store behind the tunnels.
  house([-1286, 3868.7, 6.2, 4.4, -MAIN_YAW, 1], { kind: 'barn' }, 1, {
    as: 'kiosk',
    h: 2.5,
  }),
  house(
    [-1279.4, 3868.4, 5.6, 4.2, -MAIN_YAW, 1],
    { kind: 'barn', roof: NEW },
    1,
    {
      h: 2,
    },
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
  | Exclude<keyof typeof STREET_FENCE, 'blueGate'>
  | 'block'
  | 'plaster'
  | 'white'
  | 'mesh';

/** A run of one kind of fence along the street: side (+1 = left), from, to, and where its gates are (m along). */
export interface FenceRun {
  side: 1 | -1;
  from: number;
  to: number;
  kind: FenceKind;
  gates?: number[];
  /** Mesh only: green, on a low concrete base; a number = an old, weathered one this high (m). */
  base?: boolean | number;
  /** Mesh only: the colour of its posts and rails. */
  paint?: string;
  /** Mesh only: stout piers of this colour instead of posts. */
  piers?: string;
  /** Mesh only: a tube-framed gate, the whole run. */
  gate?: boolean;
  /** Mesh only: a shade net of this colour tied behind it. */
  net?: string;
  /**
   * Mesh only: no mesh but painted timber along the street, two rails on posts with a cross of laths in every bay, up to a
   * concrete pillar at its end; its turned sides are wire.
   */
  timber?: boolean;
  /** Mesh only: no mesh but upright steel bars between two rails, chest-high. */
  bars?: boolean;
  /**
   * Where it turns the corner at its start / its end and runs on back from the street, to here: metres along from the
   * corner, metres back.
   */
  turn?: [start: P | null, end: P | null];
  /** From where a turned side ends, on along the plot to a house's wall or another fence (plain wire; points as `turn`). */
  on?: [start: P[] | null, end: P[] | null];
}

/** A run's two turned sides, each drawn a -> b with its front as the run's own from start to end. */
export function turnsOf({ side, from, to, turn }: FenceRun): {
  a: P;
  b: P;
  back: P;
}[] {
  return (turn ?? []).flatMap((far, i) => {
    if (!far) return [];
    const at = fromCorner({ side, from, to }, i);
    const [corner, back] = [at([0, 0]), at(far)];
    return [i ? { a: corner, b: back, back } : { a: back, b: corner, back }];
  });
}

/** A run's start (0) or end (1) as a frame: metres along from it, metres back from the street. */
function fromCorner(
  { side, from, to }: Pick<FenceRun, 'side' | 'from' | 'to'>,
  i: number,
): (p: P) => P {
  const c = streetAt(i ? to : from, side * FENCE_T);
  return ([along, off]) => [
    c.x + c.tx * along + c.tz * side * off,
    c.z + c.tz * along - c.tx * side * off,
  ];
}

/** The lines its turned sides run on along (`on`), each from the turned side's end. */
export function onwardOf(run: FenceRun): P[][] {
  return (run.on ?? []).flatMap((points, i) =>
    points ? [[run.turn![i]!, ...points].map(fromCorner(run, i))] : [],
  );
}

/** A test for points within `m` of a turned side (grass and the next fence, `m` small, come right up to its far end). */
export function turnTest(
  runs: FenceRun[],
): (x: number, z: number, m: number) => boolean {
  const sides = runs.flatMap(turnsOf);
  const onward = runs.flatMap(onwardOf);
  return (x, z, m) =>
    onward.some((line) => {
      const [x0, z0, x1, z1] = boxOf(line);
      const r = 0.12 + m;
      if (x < x0 - r || x > x1 + r || z < z0 - r || z > z1 + r) return false;
      return offLine(line, x, z) < r;
    }) ||
    sides.some(({ a, b, back }) => {
      const reach = 15 + m;
      if (Math.abs(x - back[0]) > reach || Math.abs(z - back[1]) > reach)
        return false;
      if (m < 0.35 && Math.hypot(x - back[0], z - back[1]) < 0.7) return false;
      return offLine([a, b], x, z) < 0.12 + m;
    });
}

/**
 * The yard on the right at the start line, past the market, is open up to here (m along). The left
 * wall leaves a gap at the line for the foot of the start arch.
 */
export const START_YARD = 45;

/** Old paint on mesh frames and gates. */
export const RED_BROWN = '#6b3c2f';
export const DARK_GREEN = '#234236';
/** Bare galvanised steel, black paint, weathered wood. */
export const STEEL = '#8b9196';
export const BLACK = '#1f2123';
export const OLD_WOOD = '#7d6e58';
const BLUE = '#54788f';
const OLIVE = '#77764f';

export const FENCES: FenceRun[] = [
  // (the corners run back into the walls of the houses behind - a panel's length at least - or along the side of the plot)
  {
    side: 1,
    from: 22,
    to: 37,
    kind: 'iron',
    gates: [32],
    turn: [
      [0, 5.2],
      [0, 10.1],
    ],
  },
  {
    side: 1,
    from: 43,
    to: 46.5,
    kind: 'mesh',
    gate: true,
    paint: RED_BROWN,
    turn: [[0, 4.5], null],
    on: [[[2.2, 8.9]], null],
  },
  { side: 1, from: 46.5, to: 52, kind: 'mesh', paint: RED_BROWN },
  {
    side: 1,
    from: 52,
    to: 67,
    kind: 'stone',
    gates: [59.5],
    turn: [null, [0, 3]],
  },
  // (open grass under the walnut before this) White laths before the lawn up to a pillar, then the open yard.
  {
    side: 1,
    from: 101,
    to: YARD_FROM - 0.3,
    kind: 'mesh',
    timber: true,
    paint: '#dcdad2',
    turn: [
      [0, 10.2],
      [0, 8.2],
    ],
  },
  { side: 1, from: 121.5, to: 139.5, kind: 'iron' },
  { side: 1, from: 139.5, to: 143, kind: 'mesh', gate: true, paint: STEEL },
  { side: 1, from: 143, to: 151, kind: 'mesh', paint: '#6d7472' },
  {
    side: 1,
    from: 151,
    to: 174,
    kind: 'mesh',
    base: 0.3,
    paint: DARK_GREEN,
    turn: [null, [0, 4.9]],
  },
  // (open under the carport)
  {
    side: 1,
    from: 186.5,
    to: 208,
    kind: 'mesh',
    base: 0.3,
    paint: DARK_GREEN,
    turn: [[0, 6], null],
    on: [[[-2.4, 6.1]], null],
  },
  { side: 1, from: 208, to: 231, kind: 'mesh' },
  {
    side: -1,
    from: START_YARD,
    to: 57,
    kind: 'rose',
    turn: [[0, 4.2], null],
  },
  {
    side: -1,
    from: 57,
    to: 69,
    kind: 'mesh',
    base: 0.15,
    paint: '#5a4038',
    turn: [null, [0, 3]],
  },
  {
    side: -1,
    from: 74,
    to: 78,
    kind: 'mesh',
    gate: true,
    paint: BLUE,
    bars: true,
    turn: [[-0.8, 3], null],
  },
  { side: -1, from: 78, to: 95, kind: 'mesh', paint: BLUE, bars: true },
  { side: -1, from: 95, to: 107, kind: 'mesh', paint: RED_BROWN },
  {
    side: -1,
    from: 107,
    to: 111,
    kind: 'mesh',
    gate: true,
    paint: RED_BROWN,
  },
  { side: -1, from: 111, to: 116, kind: 'mesh', paint: RED_BROWN },
  {
    side: -1,
    from: 116,
    to: 121,
    kind: 'mesh',
    gate: true,
    paint: '#1f2123',
    piers: OLIVE,
  },
  {
    side: -1,
    from: 121,
    to: 127,
    kind: 'mesh',
    paint: DARK_GREEN,
    piers: OLIVE,
    turn: [null, [0, 3]],
  },
  // (a mown field before the track at 210 m)
  {
    side: -1,
    from: 213,
    to: 231,
    kind: 'mesh',
    paint: DARK_GREEN,
    turn: [[0, 12], null],
    on: [
      [
        [0, 28.5],
        [9.8, 28.5],
      ],
      null,
    ],
  },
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
const STREET_POLES = [
  13.9, 47, 78, 107, 138, 170, 202, 234, 266, 302, 336, 370, 403, 435, 468, 502,
  535, 569, 603, 637, 671, 705, 755, 782, 818, 852, 880,
].map((s, i): Pole => {
  const p = streetAt(s, i ? POLE_T : -3.5);
  const wood = i % 3 === 2;
  return { ...p, kind: wood ? 'wood' : 'concrete', lamp: !wood && s < 860 };
});

/** From the last of them over the road and up its right, away over the pasture before the motorway. */
const PASTURE_POLES: Pole[] = [
  STREET_POLES[STREET_POLES.length - 1],
  ...[
    [896, -9.5],
    [932, -9.5],
    [968, -9.5],
    [1000, -14],
    [1026, -34],
    [1040, -64],
  ].map(([s, t], i): Pole => ({
    ...streetAt(s, t),
    kind: i % 3 === 1 ? 'concrete' : 'wood',
    lamp: false,
  })),
];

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

export const POLE_LINES: Pole[][] = [STREET_POLES, MAIN_POLES, PASTURE_POLES];
export const POLES = [...new Set(POLE_LINES.flat())];
/** The one on the right of the street's mouth, by the timekeepers' tent. */
export const CORNER_POLE = STREET_POLES[0];

// ----- The junction -----

/** The south-east corner of the park, where the lay-by and the lot meet. */
const PARK_CORNER: P = [-1317.4, mainRoadZ(-1317.4) - 7.2];
/** Own asphalt reaches in over the main road's gritty edge, up to its line (m). */
const OVER_EDGE = 0.33;
const MOUTH: P = [-1318.6, mainRoadZ(-1318.6) - MAIN_HALF + OVER_EDGE];
/** The lay-by along the main road, worn asphalt too. */
export const LAYBY: P[] = [
  [-1376, mainRoadZ(-1376) - MAIN_HALF + OVER_EDGE],
  [-1370, mainRoadZ(-1370) - 7.6],
  PARK_CORNER,
  MOUTH,
];
/** The walk along the front of the long house. */
export const SHOP_WALK: P[] = [
  [-1346, 3856.6],
  [-1325.4, 3859],
  [-1325.6, 3860.9],
  [-1346.2, 3858.5],
];
/** The little park between the lot and the lay-by (its lot side rounds into the street), the green behind the bus stop. */
export const GREEN: P[] = [
  [-1340, 3863.4],
  [-1327, 3864.6],
  [-1323.4, 3865.1],
  [-1320.6, 3866.3],
  [-1318.6, 3868.1],
  [-1317.6, 3870.2],
  PARK_CORNER,
  [-1339.8, mainRoadZ(-1339.8) - 7.4],
];
/** Its sides: along the lot and the street, along the main road. */
export const LOT_SIDE = GREEN.slice(0, 7);
export const ROAD_SIDE: P[] = [GREEN[6], GREEN[7]];
const STOP_GREEN: P[] = [
  [-1353, 3865.6],
  [-1341.6, 3866.4],
  [-1341.7, mainRoadZ(-1341.7) - 7.4],
  [-1352.8, mainRoadZ(-1352.8) - 7.5],
];
/** The park's fountain and the paved ring round it. */
export const FOUNTAIN: P = [-1325.4, 3869.2];
export const RING = 2.5;
/** Its ground: level with the main road, which climbs to the junction. */
const PARK_RAMP: NonNullable<PadDef['ramp']> = {
  from: [-1340, 3870],
  to: [-1321.5, 3870],
  lift: [-0.85, 0.36],
  linear: true,
};
export const parkLevel = (x: number): number =>
  -0.85 + 1.21 * Math.max(0, Math.min(1, (x + 1340) / 18.5));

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
  MOUTH,
  ...[...LOT_SIDE].reverse(),
  STOP_GREEN[1],
  STOP_GREEN[0],
  [-1354.4, 3865.5],
];

/** Barriers across the mouth of the street and the lot (the main road stays open): from this x, one every 2.2 m. */
const CLOSED_FROM = -1319.4;
export const CLOSED_COUNT = 4;
export const closedAt = (i: number): P => {
  const x = CLOSED_FROM + (i + 0.5) * 2.2;
  return [x, mainRoadZ(x) - MAIN_HALF - 2.1];
};

// ----- The canal and the market's yard -----

const beside = (s: number, t: number): P => {
  const p = streetAt(s, t);
  return [p.x, p.z];
};

/** The open bed of the canal at the corner: along the street, under the main road at one end, under the yard's at the other. */
export const CANAL: P[] = [
  [-1308.9, mainRoadZ(-1308.9) - MAIN_HALF - 0.55],
  [-1304.7, mainRoadZ(-1304.7) - MAIN_HALF - 0.55],
  [-1304, 3873.2],
  [-1304.1, 3872.2],
  [-1304.8, 3871.2],
  beside(13.1, -5.1),
  beside(13.1, -2.95),
  beside(8.7, -2.95),
];
/** Its walls: under the main road, on the yard's side, at the far end, along the street, at the corner (bed on the left). */
export const CANAL_ROAD: P[] = [CANAL[0], CANAL[1]];
export const CANAL_YARD: P[] = CANAL.slice(1, 6);
export const CANAL_END: P[] = [CANAL[5], CANAL[6]];
export const CANAL_STREET: P[] = [CANAL[6], CANAL[7]];
export const CANAL_CORNER: P[] = [CANAL[7], CANAL[0]];
export const CANAL_BED = -0.78;
/** The bit of ground left between the canal's corner and the two roads. */
export const CORNER_GROUND: P[] = [
  CANAL[7],
  CANAL[0],
  [-1308.9, mainRoadZ(-1308.9) - MAIN_HALF + 0.05],
  [-1311.4, mainRoadZ(-1311.4) - MAIN_HALF + 0.05],
  beside(8.7, -2.6),
];

/** The yard falls from the street to 75 cm under the main road where the walnut stands. */
const YARD_FALL: NonNullable<PadDef['ramp']> = {
  from: beside(17, -3),
  to: [-1293, 3871],
  lift: [0.42, -0.04],
  linear: true,
};
export const yardLevel = (x: number, z: number): number => {
  const { from, to, lift } = YARD_FALL;
  const [ex, ez] = [to[0] - from[0], to[1] - from[1]];
  const k = ((x - from[0]) * ex + (z - from[1]) * ez) / (ex * ex + ez * ez);
  return lift[0] + (lift[1] - lift[0]) * Math.max(0, Math.min(1, k));
};
const south = (x: number, d: number): P => [x, mainRoadZ(x) - d];
/** The stone wall that holds the main road's verge over the yard: its line, the yard on its left. */
export const VERGE_WALL: P[] = [
  south(-1294, 4),
  south(-1294, 4.6),
  south(-1293.6, 5.35),
  south(-1292.6, 5.6),
  south(-1286, 5.6),
  south(-1279.2, 5.6),
];
/** The verge behind it, at the main road's height. */
export const VERGE: P[] = [...VERGE_WALL, south(-1279.2, 3.9)];
export const vergeLevel = (x: number): number =>
  0.69 + 0.15 * Math.max(0, Math.min(1, (x + 1294) / 14));

/** The way into the yard: the street's asphalt as far as it was laid, off the street. */
export const YARD_MOUTH: P[] = [
  beside(MARKET_FROM, 0.1 - STREET_HALF),
  beside(14, 0.1 - STREET_HALF),
  beside(14, -5.3),
  beside(MARKET_FROM, -5.9),
];
/** An asphalt's edge broken off into the grass: `line` with bites and tongues of up to 15 cm, its ends where they were. */
function crumbled(line: P[]): P[] {
  const out: P[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(ex, ez);
    const n = Math.ceil(l / 0.3);
    for (let k = 1; k <= n; k++) {
      const [x, z] = [a[0] + (ex * k) / n, a[1] + (ez * k) / n];
      const end = i === line.length - 1 && k === n;
      const d = end
        ? 0
        : 0.08 * Math.sin(x * 5.1 + z * 3.7) +
          0.07 * Math.sin(z * 11 - x * 8.3);
      out.push([x + (ez / l) * d, z - (ex / l) * d]);
    }
  }
  return out;
}
/** The yard's own asphalt, older and darker, down from the main road. */
export const YARD_DRIVE: P[] = [
  ...crumbled([
    beside(14, -5.3),
    [-1303.2, 3870.6],
    [-1300.4, 3871.6],
    south(-1299.3, MAIN_HALF - OVER_EDGE),
  ]),
  ...crumbled([
    south(-1294.4, MAIN_HALF - OVER_EDGE),
    [-1294.2, 3871.2],
    [-1297, 3870.5],
    [-1298.6, 3869.7],
    [-1299.9, 3868.6],
    [-1300.9, 3867.3],
    [-1301.5, 3866],
    beside(MARKET_FROM, -5.9),
  ]),
];
/** Both, as one outline. */
export const DRIVE: P[] = [...YARD_MOUTH.slice(0, 2), ...YARD_DRIVE];

/** The timekeepers' tent (`controlTent`, stages.ts) stands on it. */
export const TENT: P = [-1300.6, 3869.4];

/** The levelled ground here (`terrain.pads`): the yard, the verge over it, the canal's bed, the park. */
export function ginovciPads(): PadDef[] {
  const pad = (
    name: string,
    outline: P[],
    blend: number,
    ramp: PadDef['ramp'],
    level = 0,
  ): PadDef => ({
    name,
    polygon: outline.flat(),
    blend,
    level,
    lift: 0,
    ramp,
    hold: true,
  });
  return [
    pad(
      'ginovci yard',
      [
        beside(13.5, -3.3),
        beside(20.5, -3.3),
        [-1299.8, 3864.8],
        [-1293.7, 3867.4],
        [-1290, 3864.4],
        [-1279, 3864.4],
        [-1276.4, 3868],
        south(-1277, 7),
        south(-1294, 6.9),
        south(-1303, 6.6),
        [-1304.6, 3871],
      ],
      3,
      YARD_FALL,
    ),
    // (the strip along the wall's foot, and the verge over it)
    pad(
      'ginovci wall foot',
      [
        south(-1279.2, 5.6),
        south(-1292.6, 5.6),
        south(-1293.6, 5.35),
        south(-1294, 4.6),
        south(-1294.6, 5.6),
        south(-1294.6, 7.5),
        south(-1279.2, 7.5),
      ],
      0.05,
      YARD_FALL,
    ),
    pad('ginovci verge', VERGE, 0.05, {
      from: [-1294, 3870],
      to: [-1280, 3870],
      lift: [0.69, 0.84],
      linear: true,
    }),
    pad('ginovci canal', CANAL, 0.05, undefined, CANAL_BED),
    pad('ginovci park', GREEN, 0.05, PARK_RAMP),
  ];
}

/** The concrete yard before the long red-roofed house and its shop, open to the street all along. */
export const YARD: P[] = (
  [
    [YARD_FROM, STREET_HALF - 0.1],
    [YARD_TO, STREET_HALF - 0.1],
    [YARD_TO, 12.8],
    [123.8, 15.2],
    [YARD_FROM, 13.2],
  ] as const
).map(([s, t]): P => {
  const p = streetAt(s, t);
  return [p.x, p.z];
});
/** The drain across its mouth: m along, and off the street's middle line. */
export const YARD_DRAIN = { from: 112, to: 116, t: 3.3 };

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

/** The plot behind the green fence, dug over: from, to (m along), near, far (m left of the middle line). */
export const PLOT = { from: 152, to: 172, near: 5.3, far: 13 };
export const PLOT_EDGE: P[] = (
  [
    [PLOT.from, PLOT.near],
    [PLOT.to, PLOT.near],
    [PLOT.to, PLOT.far],
    [PLOT.from, PLOT.far],
  ] as P[]
).map(([s, t]) => {
  const { x, z } = streetAt(s, t);
  return [x, z];
});

/** Plastic tunnels (variant 0 = 18 m, 1 = 12 m), yaw in degrees. */
export const TUNNELS: {
  x: number;
  z: number;
  yaw: number;
  variant: 0 | 1;
  scale?: number;
}[] = [
  { x: -1267.5, z: 3859.6, yaw: 0, variant: 0 },
  { x: -1249.4, z: 3859.4, yaw: 0, variant: 0 },
  { x: -1336, z: 3816, yaw: -4, variant: 1 },
  { x: -1301, z: 3694, yaw: 0, variant: 1 },
  { x: -1225, z: 3738, yaw: 8, variant: 1 },
  // (beside the brick hut)
  { x: -1275.5, z: 3725.8, yaw: 0, variant: 1, scale: 0.8 },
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
  { at: [-1292.5, 3870.8], asset: 'walnut_tree', scale: 1.15 },
  { at: [-1279.6, 3830.4], asset: 'walnut_tree', scale: 1.05 },
  { at: [-1291.6, 3799.4], asset: 'walnut_tree', scale: 0.9 },
  { at: [-1274, 3754.6], asset: 'walnut_tree', scale: 0.95 },
  { at: [-1249, 3752.4], asset: 'walnut_tree', scale: 1 },
  { at: [-1306, 3841.4], asset: 'fruit_tree', scale: 1.1 },
  { at: [-1268, 3698.6], asset: 'fruit_tree', scale: 1 },
  // (the spruce at the dug plot's end)
  { at: [-1266.6, 3739.4], asset: 'black_pine', scale: 0.5 },
  { at: [-1240.5, 3716.6], asset: 'fruit_tree', scale: 1.1 },
  // Grown wild along the field on the right.
  ...(
    [
      [143.5, -7.6, 'thicket_shrub', 1.5],
      [146.5, -10.2, 'locust_tree', 0.8],
      [149.5, -7.8, 'thicket_shrub', 1.3],
      [168.5, -7.6, 'thicket_shrub', 1.1],
      [171.5, -8.4, 'thicket_shrub', 1.3],
      [174, -9.2, 'thicket_shrub', 0.9],
      [194, -8.6, 'thicket_shrub', 1.1],
    ] as const
  ).map(([s, t, asset, scale]) => {
    const { x, z } = streetAt(s, t);
    return { at: [x, z] as P, asset, scale };
  }),
  // Hazels and roses hide the house behind its green fence.
  ...(
    [
      [215.5, -6.4, 'hazelnut_tree', 0.75],
      [218.6, -6.1, 'pack_bush', 1.5],
      [221.8, -6.5, 'hazelnut_tree', 0.7],
      [225, -6.2, 'pack_bush', 1.6],
      [228.4, -6.4, 'hazelnut_tree', 0.7],
    ] as const
  ).map(([s, t, asset, scale]) => {
    const p = streetAt(s, t);
    return { at: [p.x, p.z] as P, asset, scale };
  }),
];

/** Clipped cypress behind the fences: side, from, to (m along). */
export const HEDGES: [1 | -1, number, number][] = [[1, 44, 51]];

/** The steel frame before the house on the left where its cars stand: from, to (m along), near, far (m off the line). */
export const CARPORT = { from: 174.4, to: 186.1, near: 5, far: 9.2, h: 2.6 };

/** Each outline's box (x0, z0, x1, z1): most points asked for are far from it. */
const boxes = new WeakMap<P[], [number, number, number, number]>();
function boxOf(poly: P[]): [number, number, number, number] {
  let b = boxes.get(poly);
  if (!b) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, z] of poly) {
      b[0] = Math.min(b[0], x);
      b[1] = Math.min(b[1], z);
      b[2] = Math.max(b[2], x);
      b[3] = Math.max(b[3], z);
    }
    boxes.set(poly, b);
  }
  return b;
}

/** Metres from (x, z) to the stretch a -> b. */
function offStretch(a: P, b: P, x: number, z: number): number {
  const ex = b[0] - a[0];
  const ez = b[1] - a[1];
  const k = ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez);
  const u = Math.max(0, Math.min(1, k));
  return Math.hypot(a[0] + ex * u - x, a[1] + ez * u - z);
}

/** Is (x, z) within `m` of the polygon? (asked for every point of the ground: the box first, the edges last) */
export function nearPolygon(poly: P[], x: number, z: number, m: number) {
  const [x0, z0, x1, z1] = boxOf(poly);
  const r = Math.max(0, m);
  if (x < x0 - r || x > x1 + r || z < z0 - r || z > z1 + r) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j];
    const b = poly[i];
    if (
      a[1] > z !== b[1] > z &&
      x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  }
  if (inside || m <= 0) return inside;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    if (offStretch(poly[j], poly[i], x, z) < m) return true;
  return false;
}

/** Metres from the line. */
export function offLine(line: P[], x: number, z: number): number {
  let d = Infinity;
  for (let i = 1; i < line.length; i++)
    d = Math.min(d, offStretch(line[i - 1], line[i], x, z));
  return d;
}
/** More than 0.6 m inside the outline `p` (for a point in it). */
export const wellInside = (p: P[], x: number, z: number): boolean =>
  p.every((b, i) => {
    const a = p[(i || p.length) - 1];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const k = ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez);
    const u = Math.max(0, Math.min(1, k));
    return Math.hypot(a[0] + ex * u - x, a[1] + ez * u - z) > 0.6;
  });
