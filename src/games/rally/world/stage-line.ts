import type { MapDef, RoadPoint, StageDef } from '../maps/shared/types';
import { Road } from './road';
import { scaleAt, type Network, type Way } from './v2/network';

/** A point of the driven line this close to the next one is dropped (m): the ways' joints. */
const JOINT = 0.5;

/**
 * `StageDef.line`: the stage road of a stage driven on other ways of the map's road network than its stage road (the
 * other carriageway of a divided road). The ways are the map's own, as the network built them for every stage: their
 * centre lines joined in driving order (each turned to run on from the one before) and their solved heights, without
 * the map road's own smoothing, and their real width where it is narrower than the map's road - the world under it is the same whichever stage is driven.
 */
export function stageLine(
  map: MapDef,
  net: Network,
  line: NonNullable<StageDef['line']>,
): { road: Road; ways: Way[] } {
  const ways = line.ways.map((id) => {
    const w = net.ways.find((q) => q.id === id);
    if (!w) throw new Error(`stage line: no way ${id}`);
    return w;
  });
  const pts: { x: number; z: number; y: number; width: number }[] = [];
  ways.forEach((w) => {
    const { n, x, z } = w.al;
    // (the narrower pavement half x 2, as the map's own `road.width`)
    const pave = 2 * Math.min(w.sec.paveL, w.sec.paveR);
    const at = (i: number) => ({
      x: x[i],
      z: z[i],
      y: w.y[i],
      width: Math.min(map.road.width, pave * scaleAt(w, i)),
    });
    let run = Array.from({ length: n }, (_, i) => at(i));
    // (driving order: the end nearer the line so far first; the first way from its end away from the next one)
    const ref =
      pts.length > 0
        ? pts[pts.length - 1]
        : ways[1] && nearestEnd(ways[1], run[0], run[n - 1]);
    if (ref) {
      const d0 = Math.hypot(run[0].x - ref.x, run[0].z - ref.z);
      const d1 = Math.hypot(run[n - 1].x - ref.x, run[n - 1].z - ref.z);
      if (d1 < d0) run = run.reverse();
    }
    for (const p of run) {
      const last = pts[pts.length - 1];
      if (last && Math.hypot(p.x - last.x, p.z - last.z) < JOINT) continue;
      pts.push(p);
    }
  });
  // (from `line.from` m along the first way on)
  for (let acc = 0, i = 1; line.from && i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    if (acc + d < line.from) {
      acc += d;
      continue;
    }
    const t = (line.from - acc) / (d || 1);
    const a = pts[i - 1];
    const b = pts[i];
    pts.splice(0, i, {
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
      y: a.y + (b.y - a.y) * t,
      width: a.width + (b.width - a.width) * t,
    });
    break;
  }
  // (the Road's control points: every ~4 m of the ways' samples, the last one kept)
  const cps: RoadPoint[] = [];
  let acc = Infinity;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0)
      acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    if (acc >= 4 || i === pts.length - 1) {
      const { x, z, width } = pts[i];
      cps.push({ x, z, width });
      acc = 0;
    }
  }
  // heights: the ways' own, at the nearest point of their joined centre line (walked along with the samples)
  let cur = 0;
  const height = (x: number, z: number): number => {
    let best = Infinity;
    let bi = cur;
    const lo = Math.max(0, cur - 40);
    const hi = Math.min(pts.length - 2, cur + 400);
    let bt = 0;
    for (let i = lo; i <= hi; i++) {
      const ax = pts[i].x;
      const az = pts[i].z;
      const dx = pts[i + 1].x - ax;
      const dz = pts[i + 1].z - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const d = (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2;
      if (d < best) {
        best = d;
        bi = i;
        bt = t;
      }
    }
    cur = bi;
    return pts[bi].y + (pts[bi + 1].y - pts[bi].y) * bt;
  };
  const road = new Road(
    {
      ...map.road,
      points: cps,
      runout: undefined,
      heights: undefined,
      spans: undefined,
      smoothing: 0,
      maxGrade: undefined,
      climb: undefined,
    },
    height,
  );
  return { road, ways };
}

function nearestEnd(
  w: Way,
  a: { x: number; z: number },
  b: { x: number; z: number },
): { x: number; z: number } {
  const { n, x, z } = w.al;
  const d = (p: { x: number; z: number }) =>
    Math.min(
      Math.hypot(x[0] - p.x, z[0] - p.z),
      Math.hypot(x[n - 1] - p.x, z[n - 1] - p.z),
    );
  // (the end of the first way that touches the second is the one it runs on from: drive from the other)
  return d(a) < d(b) ? b : a;
}
