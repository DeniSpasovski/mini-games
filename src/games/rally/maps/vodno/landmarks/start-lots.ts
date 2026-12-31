import { hash3 } from '../../../../../shared/rng';
import type { PadDef } from '../../shared/types';
import type { V2 } from './common';
import { toLocal, type Area, type Site } from './sites';

/**
 * The paved car parks round the start of the run-up that OSM maps as areas (the bake keeps only their aisles): the strip
 * along the apartment block north of the courts (way 1117610885), the club's lot by its clay court (1117610884) and the
 * residents' bays by the supermarket block (1090456365), the lot at the 560 m junction (37997768), and the yard beside the hall south of the start lot. Asphalt draped on the land (`lotAsphalt`), cars parked nose in
 * along the edges given as rows.
 */
interface Lot {
  name: string;
  outline: V2[];
  /**
   * Bay rows along an edge of the outline (world points a -> b): nose in to it (the cars' centres `inset` m in from it) or
   * parked `parallel` along it; `fill` = the share of bays taken.
   */
  rows: { a: V2; b: V2; inset: number; fill: number; parallel?: boolean }[];
  /** The village street runs through it: its asphalt, not the start lot's. */
  street?: boolean;
}

const LOTS: Lot[] = [
  {
    name: 'block-strip',
    outline: [
      [1618.9, -1196.7],
      [1622.0, -1200.0],
      [1610.6, -1208.0],
      [1572.0, -1236.2],
      [1537.6, -1190.2],
      [1540.0, -1188.1],
      [1541.5, -1186.3],
      [1546.1, -1186.7],
      [1569.6, -1220.2],
      [1572.2, -1224.6],
      [1575.0, -1226.0],
      [1578.8, -1224.4],
      [1593.2, -1214.3],
      [1593.3, -1211.7],
      [1593.3, -1208.1],
      [1593.8, -1205.4],
      [1596.0, -1203.9],
      [1600.3, -1210.2],
      [1607.1, -1205.2],
    ],
    rows: [
      // (the west arm: a row along its outer side, the aisle by the block; the south arm: cars along its outer side)
      { a: [1539.5, -1192.7], b: [1570.2, -1233.8], inset: 2.4, fill: 0.7 },
      {
        a: [1576, -1233.3],
        b: [1617.5, -1203.2],
        inset: 1.1,
        fill: 0.5,
        parallel: true,
      },
    ],
  },
  {
    name: 'club-lot',
    outline: [
      [1600.3, -1210.2],
      [1596.0, -1203.9],
      [1585.5, -1188.6],
      [1593.8, -1179.1],
      [1601.1, -1186.2],
      [1595.3, -1193.2],
      [1604.0, -1202.0],
      [1607.1, -1205.2],
    ],
    rows: [{ a: [1586.5, -1190], b: [1596.5, -1204.6], inset: 2.4, fill: 0.6 }],
  },
  {
    name: 'block-bays',
    outline: [
      [1523.3, -1221.4],
      [1548.0, -1206.0],
      [1541.6, -1195.7],
      [1534.7, -1199.9],
      [1538.0, -1205.2],
      [1520.1, -1216.3],
    ],
    rows: [
      { a: [1522.3, -1220.3], b: [1544.5, -1206.6], inset: 2.4, fill: 0.75 },
    ],
  },
  {
    // (OSM 37997768: the lot along the side street at the 560 m junction, bays on both long sides)
    name: 'junction-lot',
    street: true,
    outline: [
      [1815.0, -813.3],
      [1844.1, -763.0],
      [1856.2, -767.9],
      [1825.6, -823.9],
    ],
    rows: [
      { a: [1815.0, -813.3], b: [1844.1, -763.0], inset: 2.4, fill: 0.35 },
      { a: [1856.2, -767.9], b: [1825.6, -823.9], inset: 2.4, fill: 0.45 },
    ],
  },
  {
    // (not in OSM: the paved yard between the hall and the side street, cars nose in to the street's sidewalk)
    name: 'hall-yard',
    outline: [
      [1591, -1097],
      [1603.1, -1097],
      [1602.5, -1088],
      [1602.3, -1066],
      [1600, -1056],
      [1591, -1054],
    ],
    rows: [{ a: [1602.3, -1095], b: [1602.3, -1060], inset: 2.4, fill: 0.65 }],
  },
];

/**
 * The car parks on the steep part of the hillside are graded: an even slope between two points (world x, z, height in m),
 * as gentle as the streets beside them, so the parked cars stand on flat asphalt. The land banks up to each outline.
 */
const graded = (
  name: string,
  outline: V2[],
  from: [number, number, number],
  to: [number, number, number],
): PadDef => ({
  name,
  polygon: outline.flat(),
  blend: 4,
  level: 0,
  lift: 0,
  tilt: {
    from: [from[0], from[1]],
    to: [to[0], to[1]],
    lift: [from[2], to[2]],
  },
});

/**
 * The two sides of the lot on the side street (world x, z of the lot's start, its direction along and across), graded to
 * the street's height at each step along it (m along, height).
 */
function junctionSides(): PadDef[] {
  const [ax, az, tx, tz] = [1815, -813.3, 0.5009, 0.8655];
  const at = (u: number, v: number): V2 => [
    ax + tx * u + tz * v,
    az + tz * u - tx * v,
  ];
  const street: [number, number][] = [
    [-4, 4.6],
    [10, 4.74],
    [20, 4.69],
    [30, 4.46],
    [45, 4.05],
    [58, 3.68],
  ];
  // (the strips either side of the carriageway, across the lot)
  return [
    [-1, 4.5],
    [10.5, 15],
  ].flatMap(([v0, v1], side) =>
    street.slice(1).map(([u1, h1], i) => {
      const [u0, h0] = street[i];
      return graded(
        `lot-junction-${side}-${i}`,
        [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)],
        [...at(u0, 7), h0],
        [...at(u1, 7), h1],
      );
    }),
  );
}

export const START_LOTS_PADS: PadDef[] = [
  // (the block strip's west arm, against the apartment block's terrace)
  graded(
    'lot-block-west',
    [
      [1537.6, -1190.2],
      [1540, -1188.1],
      [1541.5, -1186.3],
      [1546.1, -1186.7],
      [1569.6, -1220.2],
      [1572.2, -1224.6],
      [1575, -1226],
      [1572, -1236.2],
    ],
    [1543, -1189, -18.35],
    [1572, -1230, -19.15],
  ),
  // (the block strip's south arm, falling to the east)
  graded(
    'lot-block-arm',
    [
      [1572, -1236.2],
      [1610.6, -1208],
      [1622, -1200],
      [1618.9, -1196.7],
      [1607.1, -1205.2],
      [1600.3, -1210.2],
      [1596, -1203.9],
      [1593.8, -1205.4],
      [1593.3, -1208.1],
      [1593.2, -1214.3],
      [1578.8, -1224.4],
      [1575, -1226],
    ],
    [1579, -1230, -19.2],
    [1615, -1203, -21.0],
  ),
  // (level with the courts beside it, down to the arm at its north end)
  graded(
    'lot-club',
    LOTS[1].outline,
    [1595, -1196, -19.45],
    [1602.5, -1209, -20.45],
  ),
  // (OSM 37997768, a lot with a side street through it: the land either side graded to the street, piece by piece along
  // it. The street's own strip is left alone - its profile follows the land.)
  ...junctionSides(),
  // (the hall yard: the street's own fall along it, rising gently towards the hall)
  graded(
    'lot-hall-yard',
    LOTS[4].outline,
    [1603, -1097, -14.2],
    [1568.8, -1060.7, -8.35],
  ),
];

/** (x, z) inside the outline (even-odd). */
const inside = (poly: V2[], x: number, z: number): boolean => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)
      c = !c;
  }
  return c;
};

export const START_LOTS_SITE: Site = { x: 1580, z: -1210, yaw: 0 };

/** The lots with the start lot's asphalt, and those on a street with the street's (`Lot.street`). */
export const START_LOT_SLABS = {
  lot: LOTS.filter((l) => !l.street).map((l) => l.outline),
  street: LOTS.filter((l) => l.street).map((l) => l.outline),
};

/** Scatter stays off the lots. */
export const START_LOTS_AREAS: Area[] = LOTS.map((l) => ({
  site: START_LOTS_SITE,
  poly: l.outline.map(([x, z]) => toLocal(START_LOTS_SITE, x, z)),
}));

/** The parked cars: world (x, z), the car's three.js yaw (the model faces +x), a variant of `street_car`. */
export const START_LOTS_CARS: {
  x: number;
  z: number;
  rotY: number;
  variant: number;
}[] = LOTS.flatMap((lot, li) =>
  lot.rows.flatMap((r, ri) => {
    const dx = r.b[0] - r.a[0];
    const dz = r.b[1] - r.a[1];
    const len = Math.hypot(dx, dz);
    const [tx, tz] = [dx / len, dz / len];
    // The normal into the lot.
    let [nx, nz] = [-tz, tx];
    const mx = (r.a[0] + r.b[0]) / 2;
    const mz = (r.a[1] + r.b[1]) / 2;
    if (!inside(lot.outline, mx + nx, mz + nz)) [nx, nz] = [tz, -tx];
    const pitch = r.parallel ? 6 : 2.6;
    const out: { x: number; z: number; rotY: number; variant: number }[] = [];
    const n = Math.floor(len / pitch);
    const pad = (len - n * pitch) / 2;
    for (let k = 0; k < n; k++) {
      const h = hash3(li, ri, k, 7333);
      if ((h % 100) / 100 >= r.fill) continue;
      const s = pad + (k + 0.5) * pitch;
      const x = r.a[0] + tx * s + nx * r.inset;
      const z = r.a[1] + tz * s + nz * r.inset;
      if (!inside(lot.outline, x, z)) continue;
      // Nose in to the edge (against the normal), or along the edge either way.
      const [fx, fz] = r.parallel
        ? h & 1
          ? [tx, tz]
          : [-tx, -tz]
        : [-nx, -nz];
      out.push({
        x,
        z,
        rotY: -Math.atan2(fz, fx) + (((h >>> 8) % 7) - 3) * 0.02,
        variant: (h >>> 12) % 10,
      });
    }
    return out;
  }),
);
