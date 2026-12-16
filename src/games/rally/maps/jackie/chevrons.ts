import type { PropPlacement, RoadDef } from '../shared/types';
import { newRoadQuery, Road } from '../../world/road';

/**
 * A row of curve chevrons (W1-8) on the outside of one bend: from / to in metres along that carriageway's stage, driven
 * its way, and the spacing (m). Read off the drive videos of both carriageways.
 */
export interface ChevronRow {
  from: number;
  to: number;
  every: number;
}

/**
 * One carriageway: its stage line (control points), surveyed widths ([m, width], as the network reads them: never
 * wider than the template), the template's pavement left / right of the line (m) and its rows.
 */
export interface ChevronLine {
  cps: number[][];
  widths?: number[][];
  pave: [number, number];
  rows: ChevronRow[];
}

/** Behind the outside barrier: this far out from the pavement edge (m). */
const OUT = 1.6;
/** In a median wider than this between the two pavements (m): this far out from the pavement edge, else its middle. */
const MEDIAN_WIDE = 2.6;
const MEDIAN_OUT = 1.2;
/** A board faces the driver this far back along the road (m): turned to the line of sight, as the real ones are. */
const SIGHT = 40;

/** The pavement edges left / right of the line at m: the template narrowed to the survey. */
function paveAt(line: ChevronLine, m: number): [number, number] {
  const [l, r] = line.pave;
  const k = Math.min(1, widthAt(line.widths, m) / (l + r));
  return [l * k, r * k];
}

function widthAt(w: number[][] | undefined, m: number): number {
  if (!w?.length) return Infinity;
  let i = 0;
  while (i + 1 < w.length && w[i + 1][0] <= m) i++;
  if (i + 1 >= w.length || m <= w[0][0]) return w[i][1];
  const [m0, a] = w[i];
  const [m1, b] = w[i + 1];
  return a + ((b - a) * (m - m0)) / (m1 - m0);
}

const lineRoad = (cps: number[][]): Road =>
  new Road(
    { points: cps.map(([x, z]) => [x, z]), width: 7.2 } as RoadDef,
    () => 0,
  );

/**
 * The chevrons of both carriageways of a divided road as world props: each row on the outside of its bend (behind
 * the barrier on the right, in the median on the left), each board turned to its own carriageway's traffic, so every
 * stage on the road shows them all (the other carriageway's from behind).
 */
export function chevronProps(a: ChevronLine, b: ChevronLine): PropPlacement[] {
  const roads = [lineRoad(a.cps), lineRoad(b.cps)];
  const out: PropPlacement[] = [];
  [a, b].forEach((line, k) => {
    const road = roads[k];
    const other = roads[1 - k];
    const otherLine = k === 0 ? b : a;
    const q = newRoadQuery();
    for (const row of line.rows) {
      // the bend's way: + = turning left, the boards on the right pointing left (variant 0)
      let turn = 0;
      for (let m = row.from; m <= row.to; m += 2) turn += road.at(m).curvature;
      const left = turn < 0;
      for (let m = row.from; m <= row.to + 0.1; m += row.every) {
        const s = road.at(m);
        const [l, r] = paveAt(line, m);
        let lat = r + OUT;
        if (left) {
          // the median: the other carriageway's pavement edge on that side (its left too)
          other.query(s.x, s.z, q);
          const free = q.found
            ? q.distance - l - paveAt(otherLine, q.along)[0]
            : Infinity;
          lat = free > MEDIAN_WIDE ? l + MEDIAN_OUT : l + free / 2;
        }
        const side = left ? 1 : -1;
        const x = s.x + s.tz * lat * side;
        const z = s.z - s.tx * lat * side;
        const back = road.at(Math.max(0, m - SIGHT));
        out.push({
          asset: 'chevron_sign_w18',
          x,
          z,
          rotY: (Math.atan2(back.x - x, back.z - z) * 180) / Math.PI,
          variant: left ? 1 : 0,
          // (the median's: in its Jersey, wherever the network puts it)
          ...(left ? { onBarrier: 4 } : {}),
        });
      }
    }
  });
  return out;
}
