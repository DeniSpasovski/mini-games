import { hash3 } from '../../../../shared/rng';
import type { BuildingDef, PathDef } from '../shared/types';
import {
  FENCES as START_FENCES,
  GREEN,
  HOUSES,
  LOT,
  nearPolygon,
  offLine,
  onwardOf,
  REPLACED,
  TUNNELS,
  turnsOf,
  YARD,
} from './ginovci/layout';
import { HOUSE_IDS, HOUSE_PLANS } from './valley/house-plans';
import { BEDS, beside, FENCES, MAIZE, MAIZE_SOIL } from './valley/layout';

/**
 * The villages' maize beds: dug rectangles beside every third house or so, where its plot has the room, their rows across
 * the street's direction; and the one right behind the street's edge. Soil under each (`terrain.tilled`), maize on it in
 * summer (map.ts).
 */

type P = [number, number];

/** The rows' direction (rad, from +X towards +Z): the `garden` cover's `angle`. */
export const ROWS_ANGLE = 0.38;
const [C, S] = [Math.cos(ROWS_ANGLE), Math.sin(ROWS_ANGLE)];
/** Only at houses this near the stage road (m). */
const REACH = 260;
/** Share of the houses with one. */
const SHARE = 0.4;
/** Kept clear of the walls, of the middle of the stage road and of the edges of the others (m). */
const WALLS = 1.6;
const STAGE = 7.5;
const PATHS = 2.8;
const FENCE = 0.6;
/** The maize's lattice (m), plant by plant: this far inside the bed, along the rows and across. */
export const CLUMPS: P = [0.6, 0.9];
const INSET: P = [0.3, 0.4];

const at = (x: number, z: number, u: number, v: number): P => [
  x + u * C - v * S,
  z + u * S + v * C,
];
/** The nearest point with a clump of the lattice in its middle: a bed there is planted evenly from end to end. */
const onLattice = (x: number, z: number): P =>
  at(
    0,
    0,
    Math.round((x * C + z * S) / CLUMPS[0]) * CLUMPS[0],
    Math.round((z * C - x * S) / CLUMPS[1]) * CLUMPS[1],
  );
const rect = (x: number, z: number, u: number, v: number): P[] => [
  at(x, z, -u, -v),
  at(x, z, u, -v),
  at(x, z, u, v),
  at(x, z, -u, v),
];

export function gardenBeds(
  buildings: BuildingDef[],
  paths: PathDef[],
  route: P[],
  /** Is it a garden's ground (the maize grows on no other)? */
  garden: (x: number, z: number) => boolean,
): { soil: number[][]; maize: number[][] } {
  const houses = [
    ...buildings.filter((b) => !REPLACED.has(b.id) && !HOUSE_IDS.has(b.id)),
    ...HOUSES.map((h) => h.b),
    // (with what is built on to them and the concrete round them)
    ...HOUSE_PLANS.map(({ h, b }) => {
      const out = [0, ...(h.wings ?? []).map((o) => o.out)];
      const more = 2 * (Math.max(...out) + (h.far ? 0 : 2));
      return { ...b, w: b.w + more, d: b.d + more };
    }),
  ];
  const lines = [
    { line: route, clear: STAGE },
    ...paths.map((p) => ({
      line: Array.from({ length: p.pts.length / 2 }, (_, i): P => [
        p.pts[i * 2],
        p.pts[i * 2 + 1],
      ]),
      clear: p.width / 2 + PATHS,
    })),
    // (the fences' sides, back along the plots)
    ...[...START_FENCES, ...FENCES].flatMap((run) =>
      [...turnsOf(run).map(({ a, b }) => [a, b]), ...onwardOf(run)].map(
        (line) => ({ line, clear: FENCE }),
      ),
    ),
  ];
  const beds: P[][] = [
    MAIZE_SOIL,
    // (the field lane and its end)
    [beside(525, -3), beside(539, -3), beside(539, -26), beside(525, -26)],
    YARD,
    LOT,
    GREEN,
    ...BEDS.map(([side, from, to, near, far]): P[] => [
      beside(from, side * near),
      beside(to, side * near),
      beside(to, side * far),
      beside(from, side * far),
    ]),
    ...TUNNELS.map((t) => rect(t.x, t.z, 9, 9)),
  ];
  const own = beds.length;
  const maize = [MAIZE];
  // (only what shows from the stage)
  const posts = route.filter((_, i) => i % 5 === 0);
  const shown = houses.filter((h) =>
    posts.some(([x, z]) => Math.hypot(x - h.x, z - h.z) < REACH),
  );
  for (const h of shown) {
    const rnd = (k: number) => (hash3(h.id, k, 17, 5) % 1000) / 1000;
    if (h.w > 24 || rnd(0) > SHARE) continue;
    const [u, v] = [4.7 + 3 * Math.floor(rnd(1) * 2), 2.6 + 2 * rnd(2)];
    const turn = Math.floor(rnd(3) * 4);
    const near = houses.filter((o) => Math.hypot(o.x - h.x, o.z - h.z) < 60);
    const by = lines.filter(({ line }) => offLine(line, h.x, h.z) < 45);
    for (let k = 0; k < 4; k++) {
      const a = h.angle + ((turn + k) * Math.PI) / 2;
      const off = (((turn + k) % 2 ? h.d : h.w) + 2 * Math.max(u, v)) / 2 + 2;
      const [x, z] = onLattice(
        h.x + Math.cos(a) * off,
        h.z + Math.sin(a) * off,
      );
      const free = [-1, -0.5, 0, 0.5, 1].every((i) =>
        [-1, 0, 1].every((j) => {
          const [px, pz] = at(x, z, i * u, j * v);
          return (
            garden(px, pz) &&
            near.every((o) => {
              const [c, s] = [Math.cos(o.angle), Math.sin(o.angle)];
              const [dx, dz] = [px - o.x, pz - o.z];
              return (
                Math.abs(dx * c + dz * s) > o.w / 2 + WALLS ||
                Math.abs(dz * c - dx * s) > o.d / 2 + WALLS
              );
            }) &&
            by.every(({ line, clear }) => offLine(line, px, pz) > clear) &&
            beds.every((b) => !nearPolygon(b, px, pz, 1.5))
          );
        }),
      );
      if (!free) continue;
      beds.push(rect(x, z, u, v));
      maize.push(rect(x, z, u - INSET[0], v - INSET[1]));
      break;
    }
  }
  return {
    soil: [MAIZE_SOIL, ...beds.slice(own)].map((p) => p.flat()),
    maize: maize.map((p) => p.flat()),
  };
}
