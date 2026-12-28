import { COLORS } from '../map/generate';
import { CANAL_Y } from '../map/spawn';
import {
  coastRadius,
  insideIsland,
  type GroundRect,
  type MapData,
} from '../map/types';

/** Sand left between a road end and the water (m). */
const MARGIN = 4;
/** The shore is pushed out evenly this far to either side of a road corner, then eases back to the coast (m). */
const FLAT = 13;
const EASE = 30;
/** Points of the drawn coast per point of `map.coast`. */
const ROUND = 3;

const smooth = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/**
 * The island as it is drawn: the coast pushed out where a road of the street grid would end over the water, and the
 * canal carried on through the new sand to the sea. Only the picture changes. The hole, the items and the scores keep
 * to the map itself.
 */
export function drawnIsland(map: MapData): MapData {
  const coast = shoreline(map);
  return { ...map, coast, rects: openCanal(map.rects, coast) };
}

function shoreline(map: MapData): number[] {
  const { coast } = map;
  const n = coast.length;
  const corners: { x: number; z: number; push: number }[] = [];
  for (const r of map.rects) {
    if (r.color !== COLORS.road && r.color !== COLORS.sidewalk) continue;
    for (const x of [r.x0, r.x1])
      for (const z of [r.z0, r.z1]) {
        const push =
          Math.hypot(x, z) + MARGIN - coastRadius(coast, Math.atan2(z, x));
        if (push > 0) corners.push({ x, z, push });
      }
  }
  const pushed = coast.map((r, i) => {
    const a = (i / n) * Math.PI * 2;
    const px = Math.cos(a) * r;
    const pz = Math.sin(a) * r;
    let push = 0;
    for (const c of corners) {
      const d = Math.hypot(px - c.x, pz - c.z);
      push = Math.max(push, c.push * smooth((FLAT + EASE - d) / EASE));
    }
    return r + push;
  });
  // rounded off: a smooth curve through the points instead of corners
  return Array.from({ length: n * ROUND }, (_, k) => {
    const i = Math.floor(k / ROUND);
    const t = (k % ROUND) / ROUND;
    const [a, b, c, d] = [n - 1, 0, 1, 2].map((o) => pushed[(i + o) % n]);
    return (
      b +
      0.5 *
        t *
        (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
    );
  });
}

/** The ground rects with both ends of the canal lengthened to the coast. */
function openCanal(rects: GroundRect[], coast: number[]): GroundRect[] {
  const water = rects.filter((r) => r.y === CANAL_Y);
  if (!water.length) return rects;
  const longest = water.reduce((a, b) =>
    Math.max(b.x1 - b.x0, b.z1 - b.z0) > Math.max(a.x1 - a.x0, a.z1 - a.z0)
      ? b
      : a,
  );
  const alongZ = longest.z1 - longest.z0 > longest.x1 - longest.x0;
  const span = (r: GroundRect) =>
    alongZ
      ? { from: r.z0, to: r.z1, side: r.x0 }
      : { from: r.x0, to: r.x1, side: r.z0 };
  const { side } = span(longest);
  // the canal and the bridges over it
  const line = rects.filter(
    (r) =>
      (r.y === CANAL_Y || r.color === COLORS.road) &&
      Math.abs(span(r).side - side) < 0.1,
  );
  const out = [...rects];
  for (const dir of [-1, 1]) {
    const start =
      dir < 0
        ? Math.min(...line.map((r) => span(r).from))
        : Math.max(...line.map((r) => span(r).to));
    let end = start;
    const dry = (t: number): boolean => {
      const [x, z] = alongZ ? [side + 5, t] : [t, side + 5];
      return insideIsland(coast, x, z, 0.3);
    };
    while (dry(end + dir * 0.25)) end += dir * 0.25;
    if (end === start) continue;
    const [from, to] = dir < 0 ? [end, start] : [start, end];
    out.push(
      alongZ
        ? { ...longest, z0: from, z1: to }
        : { ...longest, x0: from, x1: to },
    );
  }
  return out;
}
