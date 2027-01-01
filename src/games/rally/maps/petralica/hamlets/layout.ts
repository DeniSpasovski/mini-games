import { hash3 } from '../../../../../shared/rng';
import { LOT } from '../properties/layout';
import type { BuildingDef, PadDef } from '../../shared/types';
import { inside } from '../../ajvatovci/farms';
import type { FarmModel } from '../../ajvatovci/farms/models';
import { nearPolygon, offLine, streetAt, type P } from '../ginovci/layout';

/**
 * The two hamlets round the first split, laid out by eye from aerial and street-level photos: the old farmhouses in their
 * wood right of the hazelnut farm (1.75-1.85 km), and the houses along the road after the split (2.1-2.35 km). World
 * metres (x east, z south); `s` = metres along the stage, `t` = metres to the left of its middle line. Pure: no three.js.
 */

/** Clay roofs as tints over the tile's own orange (they take the red down): old and brown, weathered, new. */
const OLD = '#a6dcf5';
const CLAY = '#d2f2f8';
const NEW = '#ffffff';

/** An old village house, a room or two deep. */
export interface Cottage {
  kind: 'cottage';
  /** Bare rubble stone, or lime render (`color`) over it. */
  stone?: boolean;
  color: string;
  roof: string;
  /** Old split stone on the roof instead of clay tiles. */
  slabs?: boolean;
  /** A hip roof; else gables. */
  hip?: boolean;
  /** A lean-to porch on wooden posts along its front. */
  porch?: boolean;
  /** No windows, a wide plank door. */
  store?: boolean;
}

export type Model =
  | Cottage
  | FarmModel
  /** Clay-plastered stone, dark stone with an open porch, the new white house, the long stone barn, the lean-to (houses.ts). */
  | { kind: 'mudHouse' }
  | { kind: 'porchHouse' }
  | { kind: 'villa' }
  | { kind: 'stoneBarn' }
  | { kind: 'leanTo' };

export interface Home {
  b: BuildingDef;
  m: Model;
  /** The long wall with the door: +1 = local +z. */
  front: 1 | -1;
}

/** First id of these (the ones of ginovci/ and village.json stay below). */
const FIRST_ID = 960000;
/** How far the roof reaches past the walls, both ends together (the photos show the roof). */
const EAVES = 0.8;
let next = FIRST_ID;

/** `[x, z, roof length, roof depth, angle, floors, wall height]` */
type Plan = [number, number, number, number, number, number, number];
const home = (
  [x, z, w, d, angle, floors, h]: Plan,
  m: Model,
  front: 1 | -1 = 1,
): Home => ({
  b: {
    id: next++,
    x,
    z,
    w: w - EAVES,
    d: d - EAVES,
    angle,
    h,
    floors,
    type: 'house',
    source: 'manual',
    along: 0,
  },
  m,
  front,
});
/** One along the road: `near` = its wall's distance from the middle line, `w` x `d` = its walls. */
const beside = (
  s: number,
  side: 1 | -1,
  near: number,
  w: number,
  d: number,
  h: number,
  m: Model,
): Home => {
  const p = streetAt(s, side * (near + d / 2));
  return home(
    [p.x, p.z, w + EAVES, d + EAVES, Math.atan2(p.tz, p.tx), 1, h],
    m,
    side,
  );
};
const cottage = (m: Omit<Cottage, 'kind'>): Cottage => ({
  kind: 'cottage',
  ...m,
});
const WHITE = '#ebe6da';
const CREAM = '#e2d3b4';
const EARTH = '#cbb08a';

export const HOMES: Home[] = [
  // Right of the hazelnut farm: the house by the road, the row behind the yard, the ones deep in the wood.
  home(
    [-387.8, 2463.5, 13.6, 7, 0.73, 1, 3],
    cottage({ color: CREAM, roof: CLAY, porch: true }),
    -1,
  ),
  home(
    [-345.9, 2463.8, 15.4, 7, 0.38, 1, 3.1],
    cottage({ color: WHITE, roof: CLAY, porch: true }),
    -1,
  ),
  home([-326.8, 2446.2, 14, 6.2, 1.8, 1, 2.9], { kind: 'porchHouse' }),
  home(
    [-306.5, 2440.4, 8.8, 6.6, 1.35, 1, 3],
    cottage({ stone: true, color: '#ffffff', roof: OLD, hip: true }),
  ),
  home(
    [-313.2, 2448.4, 5, 4.2, 1.5, 1, 2.3],
    cottage({ stone: true, color: '#ffffff', roof: CLAY, store: true }),
  ),
  home(
    [-307.6, 2452.9, 6.6, 3.6, -0.3, 1, 2.1],
    cottage({
      stone: true,
      color: '#ffffff',
      roof: '#a4a39c',
      slabs: true,
      store: true,
    }),
  ),
  home(
    [-295.3, 2446.5, 5, 4.8, 0.5, 1, 2.3],
    cottage({ color: EARTH, roof: CLAY, store: true }),
  ),
  home(
    [-299.6, 2459, 4.8, 3.8, 0.2, 1, 2.2],
    cottage({ stone: true, color: '#ffffff', roof: OLD, store: true }),
  ),
  home(
    [-312.2, 2468.5, 17.4, 4.8, -0.1, 1, 2.3],
    cottage({
      stone: true,
      color: '#ffffff',
      roof: '#aaa79f',
      slabs: true,
      store: true,
    }),
    -1,
  ),
  home(
    [-361.4, 2480.2, 7.6, 5.4, 0.35, 1, 2.4],
    cottage({
      stone: true,
      color: '#ffffff',
      roof: '#b0ada4',
      slabs: true,
      store: true,
    }),
  ),
  home(
    [-330.9, 2484.6, 9, 5.8, -0.25, 1, 2.8],
    cottage({ color: WHITE, roof: NEW, hip: true }),
    -1,
  ),
  home(
    [-306.9, 2482.1, 7.6, 5.4, 0, 1, 2.7],
    cottage({ stone: true, color: '#ffffff', roof: NEW }),
  ),
  home(
    [-335, 2495.2, 14.8, 7.8, 0, 2, 5.3],
    cottage({ stone: true, color: WHITE, roof: NEW, hip: true, porch: true }),
  ),
  home(
    [-347.9, 2504.3, 10.8, 7, 0.2, 1, 3],
    cottage({ color: CREAM, roof: NEW, hip: true }),
  ),
  home(
    [-359.7, 2496.8, 3.6, 3.2, 0.2, 1, 2.1],
    cottage({ stone: true, color: '#ffffff', roof: CLAY, store: true }),
  ),
  home(
    [-369.8, 2490.8, 5.4, 4.4, 1.2, 1, 2.2],
    cottage({ stone: true, color: '#ffffff', roof: OLD, store: true }),
  ),
  home(
    [-358.4, 2515.4, 19, 5.2, 0.36, 1, 2.5],
    cottage({ stone: true, color: '#ffffff', roof: CLAY, store: true }),
  ),
  home([-340.6, 2525, 14, 10, 0.42, 2, 5.5], {
    kind: 'house',
    walls: WHITE,
    roof: NEW,
  }),
  home(
    [-357.3, 2536.4, 7.8, 6, 0.05, 1, 2.6],
    cottage({ color: CREAM, roof: NEW }),
    -1,
  ),
  home(
    [-343.3, 2539.4, 7, 6.4, 0.1, 1, 2.6],
    cottage({ stone: true, color: '#ffffff', roof: NEW, hip: true }),
    -1,
  ),

  // After the split, at the road: the new white house in its fenced yard, the old one across from it with its lean-to, the
  // long barn.
  home([-188.6, 2144.6, 21.6, 14, 0.19, 1, 3.2], { kind: 'villa' }),
  beside(2165, 1, 5.2, 9.2, 8, 4.4, { kind: 'mudHouse' }),
  beside(2176.2, 1, 5, 10.4, 4.2, 2, { kind: 'leanTo' }),
  beside(2226.5, 1, 5, 21.4, 5, 2.15, { kind: 'stoneBarn' }),
  // Behind them, and up the grass track.
  home(
    [-214, 2100.6, 8.6, 7.4, 0.3, 1, 3],
    cottage({ stone: true, color: '#ffffff', roof: '#a19c92', slabs: true }),
  ),
  home([-201.6, 2084.8, 15.4, 11.4, -0.25, 2, 5.6], {
    kind: 'house',
    walls: '#f1efe8',
    roof: CLAY,
  }),
  home(
    [-179.7, 2041, 14, 8.6, -0.06, 1, 3.3],
    cottage({ color: WHITE, roof: CLAY, hip: true, porch: true }),
  ),
  home(
    [-180.5, 2054.2, 8.4, 5.8, -0.1, 1, 2.6],
    cottage({
      stone: true,
      color: '#ffffff',
      roof: '#c4bba6',
      slabs: true,
      store: true,
    }),
  ),
  home(
    [-194.9, 2009.2, 14.6, 6, -0.06, 1, 2.8],
    cottage({ stone: true, color: '#ffffff', roof: OLD, store: true }),
  ),
  home([-194.9, 2002.4, 6.6, 4.8, -0.06, 1, 2.4], {
    kind: 'barn',
    walls: EARTH,
    roof: '#a97a72',
  }),
  home([-180.8, 2007.2, 6.8, 6, -0.12, 1, 2.6], {
    kind: 'shed',
    walls: '#c9c6bd',
    roof: '#e9e8e2',
  }),
  home([-192.8, 1980.3, 14.4, 10.4, -0.06, 2, 5.7], {
    kind: 'house',
    walls: '#efeae0',
    roof: CLAY,
  }),
  home(
    [-114.5, 2075.3, 13.4, 5.6, 0.2, 1, 2.6],
    cottage({ stone: true, color: '#ffffff', roof: CLAY, store: true }),
  ),
];
/** The open porch of the long stone house in the farm's yard: metres of its north end (local -x). */
export const PORCH = 3;
export const VILLA = HOMES.find((h) => h.m.kind === 'villa')!;

/** The ground levelled for those that would stand on a tall plinth downhill (`terrain.pads`), wider on the villa's yard side. */
export function hamletPads(): PadDef[] {
  return HOMES.filter(
    ({ b, m }) => m.kind === 'villa' || m.kind === 'house' || b.d * b.w > 80,
  ).map(({ b, m }, i) => {
    const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
    const own = m.kind === 'villa';
    const edge = own ? 0.7 : 1.4;
    const [hw, hd] = [b.w / 2 + edge, b.d / 2 + edge];
    const yard = own ? 3 : 0;
    return {
      name: `hamlet house ${i}`,
      polygon: [
        [-hw, -hd],
        [hw, -hd],
        [hw, hd + yard],
        [-hw, hd + yard],
      ].flatMap(([u, v]) => [b.x + u * c - v * s, b.z + u * s + v * c]),
      blend: 6,
      bank: 3,
      firm: true,
      level: { at: [b.x, b.z], lift: own ? -0.45 : 0 },
    };
  });
}

/** The hamlets (x0, z0, x1, z1). */
const AREAS: [number, number, number, number][] = [
  [-412, 2404, -284, 2556],
  [-262, 1966, -96, 2198],
];
export const inHamlets = (x: number, z: number, m = 0): boolean =>
  AREAS.some(
    ([x0, z0, x1, z1]) => x > x0 - m && z > z0 - m && x < x1 + m && z < z1 + m,
  );

// ----- Fences -----

/** Points beside the stage: metres along, metres left. */
export const by = (...points: P[]): P[] =>
  points.map(([s, t]) => {
    const p = streetAt(s, t);
    return [p.x, p.z];
  });
/** Every few metres along the stage. */
const along = (from: number, to: number, t: number): P[] => {
  const n = Math.max(1, Math.round((to - from) / 4));
  return by(
    ...Array.from({ length: n + 1 }, (_, i): P => [
      from + ((to - from) * i) / n,
      t,
    ]),
  );
};

export interface Fence {
  line: P[];
  /** Black posts on a weathered concrete base; concrete posts; wooden posts; split pales side by side. */
  look: 'black' | 'concrete' | 'stakes' | 'pales';
}
/** The villa's yard: along the road, then round by the fields. */
export const YARD_T = -4.9;
export const [YARD_FROM, YARD_TO] = [2110, 2163];
const YARD_BACK: P[] = [
  [-160, 2186],
  [-136.5, 2140],
];
/** Its gates (m along): for cars, for people. */
export const YARD_GATES = [
  [2119, 2123.4],
  [2151, 2152.4],
] as const;
export const YARD: P[] = [
  ...along(YARD_FROM, YARD_TO, YARD_T),
  YARD_BACK[1],
  YARD_BACK[0],
];
const [YARD_START, YARD_END] = by([YARD_FROM, YARD_T], [YARD_TO, YARD_T]);

/** The pale paving from the road through the gate to the villa's garage doors. */
export const DRIVE: P[] = [
  ...by([YARD_GATES[0][0], -2.75], [YARD_GATES[0][1], -2.75]),
  ...by([YARD_GATES[0][1], -6]),
  [-196.6, 2150],
  [-188, 2151.6],
  [-190, 2161],
  ...by([YARD_GATES[0][0], -6]),
];

export const FENCES: Fence[] = [
  { look: 'black', line: along(YARD_FROM, YARD_GATES[0][0], YARD_T) },
  {
    look: 'black',
    line: along(YARD_GATES[0][1], YARD_GATES[1][0], YARD_T),
  },
  { look: 'black', line: along(YARD_GATES[1][1], YARD_TO, YARD_T) },
  {
    look: 'concrete',
    line: [YARD_END, YARD_BACK[1], YARD_BACK[0], YARD_START],
  },
  // The plum garden before the old house, to its corner.
  {
    look: 'stakes',
    line: [...by([2136, 24], [2136, 5.4]), ...along(2137, 2160, 5.4)],
  },
  // The orchard, from the pines round to the barn.
  {
    look: 'stakes',
    line: [...by([2198.5, 13], [2198.5, 5.2]), ...along(2199.5, 2215.6, 5.2)],
  },
  // From the barn past the plank pen to the track.
  {
    look: 'pales',
    line: [...along(2238, 2250, 5.4), ...by([2251.5, 16])],
  },
  // Across the road, the walnuts' field.
  {
    look: 'stakes',
    line: [...by([2182, -22]), ...along(2182, 2210, -5.2), ...by([2210, -20])],
  },
  // The first hamlet's grass lane: from the plank-gated yard's corner round to the house behind it.
  {
    look: 'concrete',
    line: [
      LOT[LOT.length - 1],
      ...by([1797, -6.8], [1797, -22]),
      [-352, 2457.6],
    ],
  },
];

/** In the yard behind the plank gate: the new gazebo (its corners `r` out, side `door` open) and the well's concrete box. */
export const GAZEBO = { x: -360, z: 2435.2, yaw: 0.35, r: 1.75, door: 4 };
export const WELL = { x: -352.2, z: 2435.8, yaw: 0.5, half: 0.8 };

// ----- Ground -----

/** The grass tracks (not ploughed, nothing grows on them), 3 m wide. */
export const TRACKS: P[][] = [
  by([1786, -3], [1788, -12]).concat([
    [-377, 2457],
    [-366, 2466],
    [-352, 2473],
    [-346, 2487],
    [-354, 2496.5],
    [-363, 2503],
    [-372, 2509],
    [-375, 2526],
  ]),
  by([2262, 3], [2262, 9]).concat([
    [-162, 2025],
    [-172, 2010],
    [-180, 1998],
    [-181, 1984],
  ]),
];
/** Bare earth where they meet the road: along the stage, from the road out. */
export const MOUTHS = [
  { from: 2255, to: 2269, side: 1, deep: 10, soil: 'pale' },
  { from: 1827, to: 1838, side: -1, deep: 8.5, soil: 'red' },
] as const;

/** Rocky gravel from the road through the plank gate into the farm's yard: along the stage and off its middle. */
export const GRAVEL = { mouth: 1832.4, gate: 1832, end: 1834.8, deep: 15.2 };
/** Its middle (m along) and half its width, `v` m off the road's middle. */
export const gravelAt = (v: number): { u: number; half: number } => ({
  u:
    v < 7
      ? GRAVEL.mouth + ((GRAVEL.gate - GRAVEL.mouth) * (v - 3)) / 4
      : GRAVEL.gate +
        ((GRAVEL.end - GRAVEL.gate) * (v - 7)) / (GRAVEL.deep - 7),
  half: v < 7 ? 3.4 - 0.35 * (v - 3) : 2,
});
export const gravelRing = [1, -1].flatMap((s) =>
  (s > 0 ? [3.4, 5, 7, 11, 14.6] : [14.6, 11, 7, 5, 3.4]).map((v): P => {
    const { u, half } = gravelAt(v);
    const p = streetAt(u + s * (half - 0.3), -v);
    return [p.x, p.z];
  }),
);
/** No grass under it. */
export const hamletCover = [{ cover: 'bare', poly: gravelRing.flat() }];

/** Mown and grazed, green through the summer (`terrain.lawns`). */
export const hamletLawns = [
  YARD,
  // The yard behind the plank gate, the lane, the lawns between the houses.
  [
    [-355, 2413],
    [-319, 2429],
    [-323, 2447],
    [-329, 2458],
    [-350, 2456],
    [-375, 2452],
    [-376, 2437],
  ],
  [
    [-404, 2474],
    [-392, 2473],
    [-372, 2484],
    [-366, 2502],
    [-368, 2514],
    [-386, 2505],
    [-400, 2490],
  ],
].map((poly) => ({
  pts: poly.flat(),
  wet: 0.5,
  holes: [gravelRing.flat()],
}));

// ----- Trees -----

export type Tree = [x: number, z: number, asset: string, scale: number];

const clear = (x: number, z: number, m: number): boolean =>
  HOMES.every(({ b }) => !inside(b, x, z, m)) &&
  TRACKS.every((line) => offLine(line, x, z) > 1.6 + m / 2) &&
  FENCES.every(({ line }) => offLine(line, x, z) > 0.9) &&
  offLine([...LOT, LOT[0]], x, z) > 0.9 &&
  Math.hypot(x - GAZEBO.x, z - GAZEBO.z) > GAZEBO.r + m &&
  !nearPolygon(YARD, x, z, 1);
/** The stage's middle line past the hamlets. */
const ROAD = [along(1700, 1900, 0), along(2060, 2420, 0)];
const offRoad = (x: number, z: number): number =>
  Math.min(...ROAD.map((line) => offLine(line, x, z)));

/** Trees grown wild over a plot, one to `cell` x `cell` m, off the houses, the tracks and the road. */
function grove(
  seed: number,
  poly: P[],
  cell: number,
  kinds: (readonly [asset: string, scale: number])[],
  open: P[][] = [],
): Tree[] {
  const out: Tree[] = [];
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  for (let i = 0; Math.min(...xs) + i * cell < Math.max(...xs); i++)
    for (let k = 0; Math.min(...zs) + k * cell < Math.max(...zs); k++) {
      const r = (n: number) => (hash3(i, k, n, seed) % 1000) / 1000;
      const x = Math.min(...xs) + (i + 0.1 + 0.8 * r(1)) * cell;
      const z = Math.min(...zs) + (k + 0.1 + 0.8 * r(2)) * cell;
      const [asset, scale] = kinds[hash3(i, k, 3, seed) % kinds.length];
      if (
        nearPolygon(poly, x, z, 0) &&
        !open.some((p) => nearPolygon(p, x, z, 0)) &&
        offRoad(x, z) > 6.2 &&
        clear(x, z, 2.4)
      )
        out.push([x, z, asset, scale * (0.8 + 0.4 * r(4))]);
    }
  return out;
}

const WOOD = [
  ['locust_tree', 0.8],
  ['walnut_tree', 0.8],
  ['oak_tree', 0.85],
  ['fruit_tree', 1.2],
  ['locust_tree', 0.65],
  ['pale_tree', 0.7],
  ['thicket_shrub', 1.4],
  ['fruit_tree', 1],
] as const;
const GARDEN = [
  ['fruit_tree', 1.1],
  ['fruit_tree', 0.9],
  ['walnut_tree', 0.65],
  ['thicket_shrub', 1.1],
  ['hazelnut_tree', 0.9],
] as const;
const THICKET = [
  ['thicket_shrub', 1.4],
  ['hazelnut_tree', 0.95],
  ['pack_bush', 1.6],
  ['fruit_tree', 0.9],
] as const;
const lawns = hamletLawns.map(({ pts }) =>
  Array.from({ length: pts.length / 2 }, (_, i): P => [
    pts[i * 2],
    pts[i * 2 + 1],
  ]),
);

/** Trees by the road, one by one: metres along, metres left. */
const single = (...rows: [number, number, string, number][]): Tree[] =>
  rows
    .map(([s, t, asset, scale]): Tree => {
      const p = streetAt(s, t);
      return [p.x, p.z, asset, scale];
    })
    .filter(([x, z]) => clear(x, z, 1.6));

export const TREES: Tree[] = [
  // The wood the first hamlet stands in, its gardens thinner towards the yard.
  ...grove(
    3101,
    [
      [-352, 2461],
      [-318, 2432],
      [-300, 2428],
      [-286, 2444],
      [-286, 2540],
      [-326, 2554],
      [-372, 2552],
      [-398, 2536],
      [-408, 2500],
      [-408, 2468],
      [-398, 2456],
      [-380, 2470],
      [-366, 2478],
    ],
    5.6,
    [...WOOD],
    lawns,
  ),
  // The bank above the road before the yard, grown over; the thicket past its gate.
  ...grove(
    3102,
    by([1803, -6.6], [1825, -6.6], [1825, -9], [1803, -9.5]),
    1.7,
    [
      ['pack_bush', 1],
      ['thicket_shrub', 0.6],
      ['pack_bush', 1.25],
    ],
  ),
  // The farm yard's two tall ones: the mulberry, three trunks under one crown, by its west fence, the old oak on its south one.
  [-364.7, 2428.4, 'walnut_tree', 1.05],
  [-365.4, 2431, 'walnut_tree', 1.35],
  [-364.3, 2433.8, 'walnut_tree', 1],
  [-373.6, 2441.2, 'oak_tree', 1.45],
  ...grove(3103, by([1839, -5.5], [1868, -5.5], [1866, -22], [1842, -16]), 3, [
    ...THICKET,
    ['locust_tree', 0.5],
  ]),
  // The leaning oak at the lane's mouth.
  ...single(
    [1780, -8, 'oak_tree', 0.95],
    [1776, -12.5, 'oak_tree', 0.8],
    [1781.5, -14, 'fruit_tree', 1.2],
  ),
  // After the split. Left: the hedge up to the plum garden, the plums, the old house's back.
  ...grove(3111, by([2078, 5.8], [2133, 5.8], [2133, 10], [2078, 11]), 2.6, [
    ...THICKET,
  ]),
  ...grove(3112, by([2138, 7], [2157, 7], [2157, 26], [2138, 26]), 5, [
    ['fruit_tree', 1.15],
    ['fruit_tree', 0.95],
  ]),
  ...grove(3113, by([2160, 17], [2186, 13], [2192, 34], [2160, 36]), 4.2, [
    ...GARDEN,
  ]),
  // The big mulberry and the two pines before the white house.
  ...single(
    [2184.5, 7.2, 'walnut_tree', 0.95],
    [2192, 8.4, 'black_pine', 0.95],
    [2195.6, 7, 'black_pine', 0.82],
    [2189.5, 6.4, 'fruit_tree', 0.8],
  ),
  // The orchard in rows, thicker behind the barn; the gardens round the houses above.
  ...[2202, 2206.5, 2211].flatMap((s) =>
    [8.5, 13, 17.5, 22].flatMap((t) => single([s, t, 'fruit_tree', 0.75])),
  ),
  ...grove(3114, by([2213, 12], [2252, 12], [2252, 42], [2213, 34]), 4.4, [
    ...GARDEN,
  ]),
  ...grove(
    3115,
    [
      [-214, 1998],
      [-166, 2018],
      [-170, 2030],
      [-196, 2030],
      [-214, 2020],
    ],
    6.5,
    [...GARDEN],
  ),
  ...grove(3116, by([2238, 6.6], [2251, 6.6], [2251, 12], [2238, 12]), 2.8, [
    ...THICKET,
  ]),
  // The oaks where the road leaves the hamlet, over it from both sides.
  ...single(
    [2274, 7.4, 'oak_tree', 1.15],
    [2279, 9.5, 'oak_tree', 0.9],
    [2292, 7.2, 'oak_tree', 1.3],
    [2298, -7, 'oak_tree', 1.1],
    [2288, -7.6, 'locust_tree', 0.8],
  ),
  // Right: walnuts past the yard, their field, the thicket and its pen.
  ...single(
    [2168.5, -7, 'walnut_tree', 0.95],
    [2174, -8.5, 'walnut_tree', 0.8],
    [2179.5, -7.2, 'locust_tree', 0.7],
  ),
  ...grove(3117, by([2184, -7], [2208, -7], [2208, -20], [2184, -22]), 6, [
    ['walnut_tree', 0.7],
    ['fruit_tree', 1],
  ]),
  ...grove(3118, by([2228, -6], [2270, -6], [2268, -12], [2230, -16]), 3.2, [
    ...THICKET,
    ['walnut_tree', 0.7],
    ['locust_tree', 0.6],
  ]),
  ...grove(
    3119,
    [
      [-104, 2060],
      [-98, 2090],
      [-108, 2092],
      [-126, 2068],
      [-122, 2058],
    ],
    5,
    [...GARDEN],
  ),
];

/** The laurels planted along the villa's fence: metres along. */
export const LAURELS = Array.from(
  { length: 33 },
  (_, i) => YARD_FROM + 1.6 + i * 1.55,
).filter((s) => YARD_GATES.every(([a, b]) => s < a - 1 || s > b + 1));
export const LAUREL_T = YARD_T - 1.4;

/** Parked: x, z, colour, yaw. */
export const CARS: [number, number, number, number][] = [
  [-338.5, 2447, 9, -0.5],
  [-168.4, 2045.4, 3, 0.3],
];
/** Split wood under the eaves and by the doors. */
export const WOOD_HEAPS: P[] = [
  [-381, 2471],
  [-353, 2459],
  [-339, 2503.5],
  [-189, 2033],
  [-204, 2101],
];
/** Old bricks and tiles stacked on the grass across from the barn. */
export const STACKS: [number, number, number][] = [
  [-159, 2082.6, 0.2],
  [-160.6, 2082.2, 0.15],
  [-157.2, 2083.4, 0.5],
];

/** A test for (x, z) within `m` of anything built here. */
export function built(x: number, z: number, m: number): boolean {
  if (!inHamlets(x, z, 8)) return false;
  return (
    HOMES.some(({ b }) => inside(b, x, z, m + 0.6)) ||
    FENCES.some(({ line }) => offLine(line, x, z) < 0.35 + m) ||
    WOOD_HEAPS.some(([hx, hz]) => Math.hypot(x - hx, z - hz) < 1.5 + m) ||
    STACKS.some(([hx, hz]) => Math.hypot(x - hx, z - hz) < 0.8 + m) ||
    Math.hypot(x - GAZEBO.x, z - GAZEBO.z) < GAZEBO.r + 0.9 + m ||
    Math.hypot(x - WELL.x, z - WELL.z) < 1.3 + m ||
    CARS.some(([hx, hz]) => Math.hypot(x - hx, z - hz) < 2.2 + m)
  );
}
