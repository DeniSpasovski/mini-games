import { inPolygon } from '../../world/v2/alignment';
import type { PathDef } from '../shared/types';

/** The land with roads: every road ends on this line (x, z pairs, m), up to 3 km from the stage (the A2 short of its interchange). */
const ROADS = [
  790, -2430, 1800, -2420, 2260, -2390, 2420, -2350, 2600, -2270, 3090, -1930,
  3310, -1730, 3500, -1300, 3590, -1140, 3800, -650, 3830, -410, 3830, -250,
  3790, 0, 3740, 80, 3740, 140, 3850, 310, 3900, 460, 3930, 970, 4080, 1500,
  4140, 1800, 4110, 2060, 4110, 2320, 4110, 2460, 4060, 2560, 3930, 2730, 3740,
  2830, 3290, 2830, 2940, 2750, 2310, 2760, 2040, 2780, 1590, 2880, 1230, 2920,
  750, 3010, 160, 3070, -340, 3080, -840, 3040, -1480, 2940, -2170, 2890, -2810,
  2760, -3080, 2680, -3210, 2610, -3320, 2500, -3400, 2340, -3510, 1970, -3600,
  1750, -3790, 1090, -3980, 530, -3990, 290, -3930, 180, -3620, -260, -3230,
  -560, -3020, -750, -2710, -870, -2320, -950, -1630, -1240, -1260, -1330, -490,
  -1330, 10, -1250, 380, -1130, 360, -1160, 360, -1510, 380, -1790, 460, -2120,
  530, -2290, 610, -2420,
];

/**
 * The roads a race can reach or shows close by: the stage's surroundings north of the A2. They are built before the start,
 * the others when the car comes near them (`NetworkDef.loadFirst`).
 */
export const LOAD_FIRST = [
  950, -810, 1660, -810, 2030, -780, 2160, -750, 2410, -650, 2570, -550, 2700,
  -390, 2900, 90, 3080, 380, 3360, 950, 3420, 1110, 3520, 1520, 3520, 1970,
  3480, 2260, 3400, 2430, 2840, 2580, 2520, 2610, 2320, 2710, 1850, 2650, 1620,
  2570, 1410, 2470, 1150, 2350, 770, 2120, -90, 1320, -380, 1130, -490, 1040,
  -650, 960, -920, 910, -1140, 830, -1340, 790, -1570, 780, -1690, 710, -1870,
  500, -1830, 400, -1700, 290, -1550, 230, -1390, 210, -1240, 160, -1130, 90,
  -900, -180, -810, -210, -670, -350, -490, -430, -430, -520, -220, -660, -10,
  -710, 490, -780,
];

/** Where a segment crosses the line's outline: the shares of it from its start, in order. */
function crossings(ax: number, az: number, bx: number, bz: number): number[] {
  const out: number[] = [];
  const n = ROADS.length;
  for (let i = 0; i < n; i += 2) {
    const [px, pz] = [ROADS[i], ROADS[i + 1]];
    const [ex, ez] = [ROADS[(i + 2) % n] - px, ROADS[(i + 3) % n] - pz];
    const [dx, dz] = [bx - ax, bz - az];
    const det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-9) continue;
    const t = ((px - ax) * ez - (pz - az) * ex) / det;
    const u = ((px - ax) * dz - (pz - az) * dx) / det;
    if (t > 0 && t < 1 && u >= 0 && u < 1) out.push(t);
  }
  return out.sort((a, b) => a - b);
}

/** A road's parts inside the line. Canals and drains run on, but not the few metres of one under a road that is gone. */
export function insideLimits(p: PathDef): PathDef[] {
  if (p.surface === 'water') {
    const [x, z] = p.pts;
    const [ex, ez] = p.pts.slice(-2);
    const gone = !inPolygon(ROADS, x, z) && Math.hypot(ex - x, ez - z) < 20;
    return gone ? [] : [p];
  }
  const parts: number[][] = [];
  let part: number[] = [];
  let cut = false;
  const end = () => {
    if (part.length > 2) parts.push(part);
    part = [];
  };
  for (let i = 0; i < p.pts.length; i += 2) {
    const [x, z] = [p.pts[i], p.pts[i + 1]];
    if (i) {
      const [ax, az] = [p.pts[i - 2], p.pts[i - 1]];
      for (const t of crossings(ax, az, x, z)) {
        const inside = part.length > 0;
        cut = true;
        part.push(ax + (x - ax) * t, az + (z - az) * t);
        if (inside) end();
      }
    }
    if (inPolygon(ROADS, x, z)) part.push(x, z);
  }
  end();
  if (parts.length === 1 && !cut) return [p];
  return parts.map((pts) => ({ ...p, pts }));
}
