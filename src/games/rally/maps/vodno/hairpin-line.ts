import type { RoadDef } from '../shared/types';
import { shiftedRoute } from '../shared/real-map';
import type { NetworkData } from '../../world/v2/types';
import { Road, newRoadQuery } from '../../world/road';
import { laneShift } from './crossroad';
import {
  HAIRPIN_FROM,
  HAIRPIN_GAIN,
  HAIRPIN_TO,
  stageShift,
} from './hairpin-shift';
import network from './network.json';

const cps = (network as unknown as NetworkData).stage.cps;

/** The stage line of the network map: the route's, moved right at the first crossroad and onto the tarmac at the big hairpin. */
export const stageCps = shiftedRoute(cps, stageShift);

const FROM = HAIRPIN_FROM;
const TO = HAIRPIN_TO;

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
let roads: { old: Road; now: Road } | undefined;

/**
 * A distance along the route's line (`vodnoBase`'s road: where every rail, cut, sign and verge of the map is measured)
 * -> the same place on the network map's stage line. Before the hairpin they are equal; past it the stage line is
 * `HAIRPIN_GAIN` m longer; between, the point of the old line is found on the new one.
 */
export function stageAlong(along: number): number {
  if (!table) {
    const old = plan(shiftedRoute(cps, laneShift));
    const now = plan(stageCps);
    roads = { old, now };
    table = new Float64Array(TO - FROM + 1);
    const q = newRoadQuery();
    for (let a = FROM; a <= TO; a++) {
      const p = old.at(a);
      now.queryRange(p.x, p.z, a - 40, a + 40, q);
      table[a - FROM] = q.along;
    }
  }
  if (along <= FROM) return along;
  if (along >= TO) return along + HAIRPIN_GAIN;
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
