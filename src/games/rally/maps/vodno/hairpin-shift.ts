import type { StageDef } from '../shared/types';
import { laneShift } from './crossroad';

/**
 * The big hairpin (1 700-2 100 m) on the network map: the route (OpenStreetMap's line, which `vodnoBase` keeps) runs
 * 1-5 m west of the tarmac on the aerial here, half on the dirt verge on the way in and over the dirt island at the
 * apex. The stage line moves onto the tarmac: its right edge on the road's west edge, round the island's kerb and
 * along the exit leg's inner edge (traced on the aerial). Metres the line moves left (east on the way in, outward
 * round the bend) at distances along the route's control points, eased between. Light (no world code): the map info
 * draws the same line (./info.ts).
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

/** The stage line's shift (m right) off the route: the first crossroad's lane, then onto the tarmac at the hairpin. */
export const stageShift = (along: number): number =>
  laneShift(along) - hairpinOut(along);

/** Route metres from `HAIRPIN_TO` on are past the hairpin: the stage line is this much longer (`stageAlong`). */
export const HAIRPIN_FROM = 1600;
export const HAIRPIN_TO = 2200;
export const HAIRPIN_GAIN = 5.58;

/** `stageAlong` for a distance away from the hairpin (before `HAIRPIN_FROM` or past `HAIRPIN_TO`). */
function alongAway<T extends number | undefined>(along: T): T {
  if (along === undefined || along <= HAIRPIN_FROM) return along;
  if (along >= HAIRPIN_TO) return (along + HAIRPIN_GAIN) as T;
  throw new Error(`vodno: ${along} m is at the hairpin, use stageAlong`);
}

/** The stages on the network map's stage line (their corner fans' metres), for the map and its light info alike. */
export const stageLineStages = (stages: StageDef[]): StageDef[] =>
  stages.map((t) => ({
    ...t,
    cornerFans: t.cornerFans && {
      ...t.cornerFans,
      from: alongAway(t.cornerFans.from),
      to: alongAway(t.cornerFans.to),
    },
  }));
