import { smoothstep } from '../../../../shared/noise';
import type { PathDef, PropPlacement } from '../shared/types';

/** The A2 motorway beside the start and Ilinden: its carriageways and slip roads on the v1 ground, and its posts. */

/** The A2's paving (m): a lane, the strip to the median, the hard shoulder; a slip road's left and right of its line. */
const A2_LANE = 3.5;
const A2_SHOULDER = [0.4, 2.2];
const A2_LINK = [2.6, 3.4];
const A2_LINK_LANE = 4;
/** A slip road tapers into the carriageway over this length (m), beside it it lies this far over the hard shoulder. */
const A2_TAPER = 55;
const A2_LAP = 2.8;
/** Its lane runs beside the carriageway at most this far before it is that road's third (m). */
const A2_BESIDE = 150;

/** A line `right(i)` m to the right of a path's (negative: left), point by point. */
function shiftRight(pts: number[], right: (i: number) => number): number[] {
  const n = pts.length;
  return pts.map((v, i) => {
    const k = i - (i % 2);
    const [a, b] = [Math.max(0, k - 2), Math.min(n - 2, k + 2)];
    const dx = pts[b] - pts[a];
    const dz = pts[b + 1] - pts[a + 1];
    const l = Math.hypot(dx, dz) || 1;
    // (right of travel = (-tz, tx))
    return v + (i % 2 ? dx / l : -dz / l) * right(k / 2);
  });
}

const motorwayLanes = (p: PathDef) => Math.max(2, Math.round(p.width / 3.7));

/** The paved shoulder right of its lanes (m): beside a third, the lane from one slip road to the next, a slip road's. */
const shoulderRight = (p: PathDef) =>
  motorwayLanes(p) > 2 ? A2_LINK[1] - A2_LINK_LANE / 2 : A2_SHOULDER[1];
/** A carriageway's paving to the right of its line (m), which runs in the middle of two lanes: a third is on the right. */
const rightHalf = (p: PathDef) =>
  (motorwayLanes(p) - 1) * A2_LANE + shoulderRight(p);

/** The same line with a point at least every `step` m (its own points kept). */
function densify(pts: number[], step: number): number[] {
  const out = [pts[0], pts[1]];
  for (let i = 2; i + 1 < pts.length; i += 2) {
    const [x, z] = [pts[i - 2], pts[i - 1]];
    const n = Math.max(
      1,
      Math.ceil(Math.hypot(pts[i] - x, pts[i + 1] - z) / step),
    );
    for (let k = 1; k <= n; k++)
      out.push(x + ((pts[i] - x) * k) / n, z + ((pts[i + 1] - z) * k) / n);
  }
  return out;
}

/** The nearest place on a path within `reach` m: how far right of it (x, z) lies, its direction there, how far past its end. */
function nearestOn(pts: number[], x: number, z: number, reach: number) {
  let best: { right: number; tx: number; tz: number; past: number } | undefined;
  let d = reach;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const [ax, az] = [pts[i], pts[i + 1]];
    const l = Math.hypot(pts[i + 2] - ax, pts[i + 3] - az) || 1;
    const [tx, tz] = [(pts[i + 2] - ax) / l, (pts[i + 3] - az) / l];
    const s = Math.min(l, Math.max(0, (x - ax) * tx + (z - az) * tz));
    const [ox, oz] = [x - ax - tx * s, z - az - tz * s];
    if (Math.hypot(ox, oz) >= d) continue;
    d = Math.hypot(ox, oz);
    best = {
      right: oz * tx - ox * tz,
      tx,
      tz,
      past: Math.abs(ox * tx + oz * tz),
    };
  }
  return best;
}

/**
 * A slip road's line beside its carriageway (`main`): the open data has it close to the carriageway's own middle where
 * it runs as the acceleration or exit lane, on the road that lane lies beside the driving lanes, in the shoulder's place.
 */
function besideCarriageway(link: PathDef, main: PathDef[]): PathDef {
  const pts = densify(link.pts, 5);
  const n = pts.length / 2;
  /** m to the right the line has to go. */
  const push = Array.from({ length: n }, (_, i) => {
    const [x, z] = [pts[i * 2], pts[i * 2 + 1]];
    let need = 0;
    for (const m of main) {
      const half = rightHalf(m);
      const at = nearestOn(m.pts, x, z, half + A2_LINK[0]);
      if (!at || at.past > 1) continue;
      const k = Math.min(n - 2, i) * 2;
      const [dx, dz] = [pts[k + 2] - pts[k], pts[k + 3] - pts[k + 1]];
      if (dx * at.tx + dz * at.tz < 0.7 * Math.hypot(dx, dz)) continue;
      // (from its end on the carriageway, the merge)
      let merge = Infinity;
      let beside = half + A2_LINK[0] - A2_LAP;
      for (const q of [0, n * 2 - 2]) {
        const [ex, ez] = [pts[q], pts[q + 1]];
        // (none where its lane runs on as the carriageway's third: edge to edge with that)
        const on = main.find(
          (o) =>
            motorwayLanes(o) > motorwayLanes(m) && nearestOn(o.pts, ex, ez, 1),
        );
        const d = Math.hypot(x - ex, z - ez);
        if (on) {
          if (d < A2_BESIDE) beside = rightHalf(on) - A2_LINK[1];
        } else if (nearestOn(m.pts, ex, ez, 1)) merge = Math.min(merge, d);
      }
      const f = smoothstep(0, A2_TAPER, merge);
      need = Math.max(need, beside + A2_LINK[0] * (2 * f - 2) - at.right);
    }
    return need;
  });
  // (eased in and out)
  const smooth = push.map((_, i) => {
    let [sum, w] = [0, 0];
    for (let k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++) {
      sum += push[k];
      w++;
    }
    return sum / w;
  });
  return { ...link, pts: shiftRight(pts, (i) => smooth[i]) };
}

/**
 * The lay-by west of the Ilinden exit: a service road in the open data, it leaves the carriageway and comes back to it as
 * a slip road does (as a side street it cut the motorway in two with its junctions). Its network edge, and round it.
 */
export const LAYBY = '1349987532.0';
const LAYBY_BOX = [-2280, 440, -1985, 482];

function inLayby(p: PathDef): boolean {
  const [x0, z0, x1, z1] = LAYBY_BOX;
  return (
    p.kind === 'service' &&
    p.pts.every((v, i) => (i % 2 ? v > z0 && v < z1 : v > x0 && v < x1))
  );
}

/**
 * The slip lane off the A2 into the petrol station west of Ilinden (petrol/): a service road in the open data, on the
 * carriageway's own line at first. A slip road until it is clear of the shoulder, then the station's own lane.
 */
const STATION_SLIP = [-3658, 895.3];
const STATION_SLIP_END = [-3741, 905.7];
/** The way up from it to the frontage street: a curve on the aerial, where the open data has a straight line. */
const STATION_LINK = [-3733.6, 905.9];
const STATION_CURVE = [-3720, 905.8, -3731, 902.5, -3738, 896.5, -3743.5, 888];

const startsAt = (p: PathDef, [x, z]: number[]) =>
  p.kind === 'service' && Math.hypot(p.pts[0] - x, p.pts[1] - z) < 1;

/** The open data's paths with the station's slip lane as a slip road (last: it joins the carriageway laid before it). */
export function stationSlip(paths: PathDef[]): PathDef[] {
  const slips: PathDef[] = [];
  const rest = paths.map((p) => {
    if (startsAt(p, STATION_LINK)) return { ...p, pts: STATION_CURVE };
    if (!startsAt(p, STATION_SLIP)) return p;
    let end = 0;
    while (
      end + 2 < p.pts.length &&
      Math.hypot(
        p.pts[end] - STATION_SLIP_END[0],
        p.pts[end + 1] - STATION_SLIP_END[1],
      ) > 1
    )
      end += 2;
    slips.push({
      ...p,
      kind: 'motorway_link',
      width: 4.1,
      pts: p.pts.slice(0, end + 2),
    });
    return { ...p, pts: p.pts.slice(end) };
  });
  return [...rest, ...slips];
}

/**
 * The A2 and its slip roads as wide as they are (aerial photos): the open data's line runs down the middle of the lanes,
 * the hard shoulder lies outside them, so the ribbon's own middle is a little to the right.
 */
export function motorwayPaths(paths: PathDef[]): PathDef[] {
  const main = paths.filter((p) => p.kind === 'motorway' && p.width > 5);
  return paths.map((path) => {
    const p = inLayby(path) ? { ...path, kind: 'motorway_link' } : path;
    if (p.kind === 'motorway_link' && p.width < 5) {
      const link = besideCarriageway(p, main);
      const [l, r] = A2_LINK;
      return {
        ...link,
        pts: shiftRight(link.pts, () => (r - l) / 2),
        width: l + r,
        levelBeside: true,
      };
    }
    if (!main.includes(p)) return p;
    const left = A2_LANE + A2_SHOULDER[0];
    const right = rightHalf(p);
    return {
      ...p,
      pts: shiftRight(p.pts, () => (right - left) / 2),
      width: left + right,
    };
  });
}

/** Reflector posts along the A2, every 50 m behind the rail outside the hard shoulder (none on a slip road). */
export function motorwayPosts(paths: PathDef[]): PropPlacement[] {
  const out: PropPlacement[] = [];
  const slip = paths.filter((p) => p.kind === 'motorway_link');
  for (const p of paths) {
    if (p.kind !== 'motorway' || p.bridge) continue;
    const side = p.width / 2 + 1.05;
    let next = 25;
    for (let i = 0; i + 3 < p.pts.length; i += 2) {
      const [x, z] = [p.pts[i], p.pts[i + 1]];
      const [dx, dz] = [p.pts[i + 2] - x, p.pts[i + 3] - z];
      const l = Math.hypot(dx, dz);
      for (; next < l; next += 50) {
        const t = next / l;
        const px = x + dx * t - (dz / l) * side;
        const pz = z + dz * t + (dx / l) * side;
        if (slip.some((s) => nearestOn(s.pts, px, pz, s.width / 2 + 0.5)))
          continue;
        out.push({
          asset: 'marker_post_mk',
          // (one mesh for all: without it every placement is a variant with its own draw calls)
          variant: 0,
          x: px,
          z: pz,
          rotY: (Math.atan2(-dx, -dz) * 180) / Math.PI,
        });
      }
      next -= l;
    }
  }
  return out;
}

/** The lit stretch of the A2, from Ilinden's slip roads west (x, m), and how far apart its masts stand (m). */
const LIT = [-4430, -1290];
const MAST_EVERY = 41;

/** Twin-arm lamp masts in the middle of the A2's median, an arm over each carriageway (none under an overpass). */
export function motorwayLamps(paths: PathDef[]): PropPlacement[] {
  // (the other motorway on the map lies south of z 2000)
  const main = paths.filter(
    (p) => p.kind === 'motorway' && p.width > 5 && p.pts[1] < 2000,
  );
  const decks = paths.filter((p) => p.bridge && p.kind !== 'motorway');
  // (the carriageway to Skopje, east to west: one line of masts over its pieces)
  const west = main
    .filter((p) => p.pts[0] > p.pts[p.pts.length - 2])
    .sort((a, b) => b.pts[0] - a.pts[0]);
  const out: PropPlacement[] = [];
  let next = 0;
  for (const p of west)
    for (let i = 0; i + 3 < p.pts.length; i += 2) {
      const [x, z] = [p.pts[i], p.pts[i + 1]];
      const [dx, dz] = [p.pts[i + 2] - x, p.pts[i + 3] - z];
      const l = Math.hypot(dx, dz);
      // (counted from where the lamps begin)
      if (x + dx > LIT[1]) continue;
      if (x > LIT[1]) next = (l * (LIT[1] - x)) / dx;
      for (; next < l; next += MAST_EVERY) {
        const [ax, az] = [x + (dx * next) / l, z + (dz * next) / l];
        if (ax < LIT[0]) continue;
        const other = main
          .filter((q) => !west.includes(q))
          .map((q) => nearestOn(q.pts, ax, az, 40))
          .find((q) => q);
        if (!other) continue;
        // (half way to the other carriageway, which lies as far to its right as this one to its own)
        const half = other.right / 2;
        const [px, pz] = [ax + other.tz * half, az - other.tx * half];
        if (decks.some((q) => nearestOn(q.pts, px, pz, q.width / 2 + 5)))
          continue;
        out.push({
          asset: 'twin_lamp',
          variant: 0,
          x: px,
          z: pz,
          rotY: (Math.atan2(-dz, dx) * 180) / Math.PI,
        });
      }
      next -= l;
    }
  return out;
}

/**
 * The A2's signs at Ilinden [variant of `motorway_sign_mk`, x, z, rotY]. What they say is the open data's (exit 29, the
 * slip roads' destinations, 120 km/h); the boards 1000 and 500 m before the exit stand where such boards do.
 */
const SIGNS: [number, number, number, number][] = [
  // to Skopje
  [0, -316.1, 901.6, 54],
  [1, -750.2, 652.3, 67],
  [2, -1561, 466.5, 82],
  [4, -1591, 421, 180],
  [5, -2236.8, 419.1, 88],
  // to Kumanovo
  [0, -2834.6, 565, -67],
  [1, -2354.4, 450.2, -87],
  [2, -1744, 478, -95],
  [3, -1727.3, 508, 0],
  [5, -1194.3, 559.4, -100],
];

export const motorwaySigns = (): PropPlacement[] =>
  SIGNS.map(([variant, x, z, rotY]) => ({
    asset: 'motorway_sign_mk',
    variant,
    x,
    z,
    rotY,
  }));
