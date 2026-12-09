import type { RoadDef } from '../shared/types';
import { shiftedRoute } from '../shared/real-map';
import type { NetworkData } from '../../world/v2/types';
import { Road, newRoadQuery } from '../../world/road';
import { laneShift } from './crossroad';
import network from './network.json';

/**
 * The big hairpin (1 700-2 100 m) on the network map: the route (OpenStreetMap's line, which `vodnoBase` keeps) runs
 * 1-5 m west of the tarmac on the aerial here, half on the dirt verge on the way in and over the dirt island at the
 * apex. The stage line moves onto the tarmac: its right edge on the road's west edge, round the island's kerb and
 * along the exit leg's inner edge (traced on the aerial). Metres the line moves left (east on the way in, outward
 * round the bend) at distances along the route's control points, eased between.
 */
const HAIRPIN_OUT: [number, number][] = [
  [1700, 0],
  [1750, 0.8],
  [1776, 1.3],
  [1790, 2.8],
  [1804, 3.3],
  [1832, 3.4],
  [1855, 4.5],
  [1867, 4.8],
  [1879, 5.6],
  [1889, 5.5],
  [1897, 4.8],
  [1912, 4],
  [1928, 3.3],
  [1937, 2.3],
  [1953, 0.9],
  [1969, 1.9],
  [1983, 2.1],
  [1991, 2.2],
  [1997, 3.3],
  [2004, 4.3],
  [2010, 3.6],
  [2015, 2],
  [2020, 1],
  [2029, 1.1],
  [2039, 1],
  [2053, 0.8],
  [2067, 1],
  [2081, 0.5],
  [2095, 0],
];

function hairpinOut(along: number): number {
  const t = HAIRPIN_OUT;
  if (along <= t[0][0] || along >= t[t.length - 1][0]) return 0;
  let i = 1;
  while (t[i][0] < along) i++;
  const [a0, v0] = t[i - 1];
  const [a1, v1] = t[i];
  const f = (along - a0) / (a1 - a0);
  return v0 + (v1 - v0) * f * f * (3 - 2 * f);
}

const cps = (network as unknown as NetworkData).stage.cps;

/** The stage line of the network map: the route's, moved right at the first crossroad and onto the tarmac at the big hairpin. */
export const stageCps = shiftedRoute(
  cps,
  (along) => laneShift(along) - hairpinOut(along),
);

/** Distances along the road from here on (m, the route's line) are past the hairpin: they move by the length it gains. */
const FROM = 1600;
const TO = 2200;

const plan = (pts: [number, number][]): Road =>
  new Road(
    {
      points: pts.map(([x, z]) => ({ x, z })),
      width: 6,
      shoulder: 0,
      ditch: 0,
      crown: 0,
      smoothing: 0,
      surface: 'tarmac',
    } as RoadDef,
    () => 0,
  );

let table: Float64Array | undefined;
let gain = 0;
let roads: { old: Road; now: Road } | undefined;

/**
 * A distance along the route's line (`vodnoBase`'s road: where every rail, cut, sign and verge of the map is measured)
 * -> the same place on the network map's stage line. Before the hairpin they are equal; past it the stage line is
 * `gain` m longer; between, the point of the old line is found on the new one.
 */
export function stageAlong(along: number): number {
  if (!table) {
    const old = plan(shiftedRoute(cps, laneShift));
    const now = plan(stageCps);
    roads = { old, now };
    gain = now.length - old.length;
    table = new Float64Array(TO - FROM + 1);
    const q = newRoadQuery();
    for (let a = FROM; a <= TO; a++) {
      const p = old.at(a);
      now.queryRange(p.x, p.z, a - 40, a + 40, q);
      table[a - FROM] = q.along;
    }
  }
  if (along <= FROM) return along;
  if (along >= TO) return along + gain;
  const i = Math.floor(along - FROM);
  const f = along - FROM - i;
  return table[i] + (table[i + 1] - table[i]) * f;
}

/** `stageAlong` over a stretch's ends. */
export function stageSpan<T extends { from: number; to: number }>(r: T): T {
  return { ...r, from: stageAlong(r.from), to: stageAlong(r.to) };
}

/**
 * The network's nodes on the stage road (`[id, x, z, flags, m along or -1]`): their metres on the stage line, and
 * those by the moved stretch moved with it (the same offset from the line).
 */
export function stageNodes(
  nodes: [number, number, number, number, number][],
): [number, number, number, number, number][] {
  stageAlong(0);
  const { old, now } = roads!;
  const q = newRoadQuery();
  return nodes.map((n) => {
    const [id, x, z, flags, along] = n;
    if (along < 0) return n;
    const at = stageAlong(along);
    if (along <= FROM || along >= TO) return [id, x, z, flags, at];
    old.queryRange(x, z, along - 20, along + 20, q);
    const a = old.at(q.along);
    const b = now.at(stageAlong(q.along));
    const lat = (x - a.x) * a.tz - (z - a.z) * a.tx;
    return [id, b.x + b.tz * lat, b.z - b.tx * lat, flags, at];
  });
}
