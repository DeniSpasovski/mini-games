import type { BuildingDef, PadDef, PropPlacement } from '../shared/types';

/**
 * Ajvatovci village corrections to the baked footprints (checked by eye against aerial photos along the stage road).
 * The footprint data set misses the newer farm halls and houses by the road and took a few swimming pools and an
 * empty yard for houses.
 */

/**
 * Baked footprints that are no building: pools (766 + 773, 925), a bare yard (931), a tree clump (972), and the two
 * houses the data made of the long roadside barn (688, 689: the barn is added below) and a roofless shed in the
 * scrub south of it (686).
 */
const DROP = new Set([766, 773, 925, 931, 972, 686, 688, 689]);

type Box = [
  x: number,
  z: number,
  w: number,
  d: number,
  angle: number,
  h: number,
  floors: number,
  type: BuildingDef['type'],
];

/** Footprints that sit beside the real building: placed again on it. */
const MOVE: Record<number, Box> = {
  850: [1254.5, -187, 13, 12, 1.571, 6.2, 2, 'house'],
  933: [1367, -190.5, 19.5, 12, 1.571, 6.2, 2, 'house'],
};

/**
 * Buildings by the stage road the footprint data lacks: id (from 900 000, clear of the baked ids), centre, long side,
 * short side, angle, wall height, floors, type. Each is drawn as its own model (./farms), not as a box.
 */
const ADD: [id: number, ...box: Box][] = [
  // ~1 390 m, after the first split: the long stock barn beside the road, its gable towards it.
  [900027, -515.1, -134.8, 38.9, 9.6, 0.086, 3.85, 1, 'flat'],
  // ~2 850 m: concrete farm complex, two flat-roofed blocks + a white hall, north of the road.
  [900001, 814, -157, 18, 10, 2.02, 6.5, 2, 'flat'],
  [900002, 827.5, -148, 21, 21, 0.52, 9, 3, 'flat'],
  [900003, 854, -144, 21, 12, 0.47, 5, 1, 'flat'],
  // ~3 240 m: the teal sheet-roofed shed behind the junction.
  [900004, 1231, -198, 26, 13, 0.08, 4.5, 1, 'flat'],
  // ~3 290 m: the green-roofed house, the long tiled barn behind it and the L-shaped barn by the road.
  [900006, 1278.7, -179.4, 14, 13, 1.571, 6.2, 2, 'house'],
  [900011, 1279, -205, 19.5, 6, 1.76, 3.3, 1, 'house'],
  [900013, 1293.25, -188, 15, 7, 0, 3.3, 1, 'house'],
  [900015, 1305, -179.5, 25, 8.5, 1.55, 3.3, 1, 'house'],
  // ~3 400 m: the dark-roofed modern house south of the road.
  [900017, 1400, -158.5, 17, 13, 1.62, 6.5, 2, 'flat'],
  // ~3 480 m: the big farm hall north of the road, one L-shaped building under white sheet roofs (the main hall, its
  // wing south to the road flush with its east end and a lower annex on its west end), and the white-roofed block
  // south of the road.
  [900018, 1523.5, -231.5, 50, 27, -0.11, 6, 1, 'flat'],
  [900020, 1540.49, -209.73, 21, 20.21, -0.11, 6, 1, 'flat'],
  [900021, 1490.8, -233.75, 14.5, 12.5, -0.11, 4, 1, 'flat'],
  [900023, 1504.8, -159.9, 17.3, 11, 1.63, 6.5, 2, 'flat'],
  // ~3 600 m: farm building in a fenced yard south of the road.
  [900025, 1611.1, -181, 16, 10, 0.855, 5, 1, 'flat'],
];

const box = (b: Box, id: number, along: number): BuildingDef => ({
  id,
  x: b[0],
  z: b[1],
  w: b[2],
  d: b[3],
  angle: b[4],
  h: b[5],
  floors: b[6],
  type: b[7],
  source: 'manual',
  along,
});

/** The baked buildings with the village corrections applied. */
export function villageBuildings(baked: BuildingDef[]): BuildingDef[] {
  const out: BuildingDef[] = [];
  for (const b of baked) {
    if (DROP.has(b.id)) continue;
    const m = MOVE[b.id];
    out.push(m ? box(m, b.id, b.along) : b);
  }
  // `along` only orders / filters by stage distance: the nearest road point is close enough for that.
  const nearest = (x: number, z: number) => {
    let best = baked[0];
    let bd = Infinity;
    for (const b of baked) {
      const d = (b.x - x) ** 2 + (b.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best.along;
  };
  for (const [id, ...b] of ADD) out.push(box(b, id, nearest(b[0], b[1])));
  return out;
}

/** The roadside barn (900027) and the gate across its drive, from its south-west corner along the road. */
export const BARN = { x: -515.1, z: -134.8, w: 38.9, d: 9.6, angle: 0.086 };
export const BARN_GATE: [[number, number], [number, number]] = [
  [-534.9, -131.6],
  [-537.7, -126.2],
];
/** Its gravel yard and drive (flat [x0, z0, ...]). */
export const BARN_YARD = [
  -542.5, -136, -535, -131.5, -496, -130, -495, -141, -489, -139, -488, -120,
  -494, -107, -517, -101, -533, -96, -537, -84, -560, -72, -569, -72, -561, -92,
  -555, -107, -549.5, -121, -548, -126,
];

/**
 * The barn's yard levelled at the barn's floor, clear of the road's verge (which keeps the land's own shape).
 */
export function barnYardPad(): PadDef {
  return {
    name: 'barn_yard',
    polygon: [
      -534, -130, -495, -127, -492, -110, -518, -103, -538, -92, -547, -106,
      -541, -122,
    ],
    blend: 6,
    bank: 3,
    level: { at: [BARN.x, BARN.z], lift: 0.02 },
  };
}

/** The young orchard south-east of the road at ~3 620 m (placed by eye): its parcel and the direction of its rows. */
export const ORCHARD_POLY = [1632, -228, 1683, -236, 1700, -150, 1686, -145];
export const ORCHARD_ANGLE = 1.16;

/** The added buildings' footprints (the village farms landmark draws them: ./farms). */
export const VILLAGE_ADDED = ADD.map(([id, ...b]) => box(b, id, 0));

/** Ids for tests. */
export const VILLAGE_FIX = {
  drop: [...DROP],
  move: Object.keys(MOVE).map(Number),
  added: ADD.map((a) => a[0]),
};

/** Garden swimming pools (placed by eye from aerial photos): x, z, rotY (deg), scale; the 8 x 4 m pool. */
const POOLS: readonly [number, number, number, number][] = [
  [1093.5, -103.4, 0, 1.3],
  [1315, -198, -2, 1.1],
  [1267, -219.4, -90, 1.3],
  [940.5, -153.5, 6, 1.05],
];

export const VILLAGE_POOLS: PropPlacement[] = POOLS.map(
  ([x, z, rotY, scale]) => ({
    asset: 'swimming_pool',
    x,
    z,
    rotY,
    variant: 0,
    scale,
  }),
);

/** Pool (x, z, rotY, scale) local frame: the half sizes of its coping plus `m` metres, and a test for a world point. */
function poolBox(
  [x, z, rotY, scale]: readonly [number, number, number, number],
  m: number,
) {
  const a = (rotY * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const hu = (8 + 0.7) * scale * 0.5 + m;
  const hv = (4 + 0.7) * scale * 0.5 + m;
  return {
    corners: [
      [-hu, -hv],
      [hu, -hv],
      [hu, hv],
      [-hu, hv],
    ].flatMap(([u, v]) => [x + u * c + v * s, z - u * s + v * c]),
    inside: (px: number, pz: number) => {
      const [dx, dz] = [px - x, pz - z];
      return Math.abs(dx * c - dz * s) < hu && Math.abs(dx * s + dz * c) < hv;
    },
  };
}

/** In a garden pool or within `m` metres of its coping (nothing grows or stands there). */
export function inPool(x: number, z: number, m: number): boolean {
  return POOLS.some(
    (p) =>
      // (asked for every plant of the map: most are nowhere near)
      Math.hypot(x - p[0], z - p[1]) < 5 * p[3] + 1.5 * m &&
      poolBox(p, m).inside(x, z),
  );
}

/**
 * A level terrace under each pool (its coping is only 0.16 m high: on a sloping garden the land ran over one side),
 * a metre round the coping, at the land's height at its middle.
 */
export function villagePoolPads(): PadDef[] {
  return POOLS.map((p) => ({
    name: 'pool',
    polygon: poolBox(p, 1).corners,
    blend: 4,
    firm: true,
    level: { at: [p[0], p[1]], lift: 0.02 },
  }));
}
