/**
 * The wheel tracks through a junction of side roads (`NetworkDef.wornJunctions`), as roads wear: the main road
 * keeps its tracks right through, round its own curve, and every road joining it keeps its own up to the main road's
 * edge and fades into it there. One pad paves the whole junction, so nothing overlaps; only where its texture lies is
 * decided here, per vertex: along the main road's curve, or along the road joining it, with the weight of the plain
 * junction asphalt (world-aligned, road-mesh.ts `BLEND_FADE`) at 1 wherever the two meet.
 */
import { ShapeUtils, Vector2 } from 'three';
import { type RoadTexture } from '../../maps/shared/types';
import { cutAt, NOT_NEARER, polygonDistance, smoothstep } from './alignment';
import { unionOutline } from './junction';
import { type Junction, type JunctionArm, type Way } from './network';

/** The pad's triangles are this small where its roads' tracks run through it (m). */
export const TRACK_CELL = 0.7;
/** ... off kept land, where the pad does not lie on a grid of ground (m). */
export const TRACK_CELL_FREE = 1.25;
/** Two arms of one OSM way (or name) are the main road up to this much less in line than another pair (cos). */
const SAME_ROAD = 0.3;
/** ... and a pair of unequal widths this much less likely, per metre. */
const WIDTH_STEP = 0.15;
/** Samples along the main road's curve through the junction. */
const CURVE = 32;
/** The plain asphalt at the main road's edge, reaching this far into it and out of it (m) ... */
const EDGE_IN = 1.2;
const EDGE_OUT = 0.7;
/** ... and this far up the road joining it, fading into that road's own tracks (m). */
const JOIN_FADE = 5;
/** Along either road the plain edge starts this far inside the pad (m): at the cut the pad is the road's own surface. */
const EASE_IN = 1.5;
/** The main road's dusty edge stays where it is the pad's own edge, within this of it (m). */
const RIM = 0.9;

/** An arm's end on the junction: its middle there, its direction in, its half width and its way's length there. */
export interface End<A extends WayEnd = JunctionArm> {
  arm: A;
  x: number;
  z: number;
  /** Into the junction. */
  dx: number;
  dz: number;
  hw: number;
  /** Metres along the way's texture at the cut, and how they run on going in (+1 / -1). */
  s: number;
  dir: number;
}

/** Where a pad vertex's texture lies: across (0 = left edge) and along (m), and the plain asphalt's weight. */
export interface TrackPoint {
  u: number;
  s: number;
  jw: number;
}

/** One end of a way. */
export type WayEnd = Pick<JunctionArm, 'way' | 'atEnd'>;

export const endOf = <A extends WayEnd>(
  arm: A,
  { turn, at }: Laid = AS_DRAWN,
): End<A> => {
  const { way, atEnd } = arm;
  const s = atEnd ? way.al.length - way.cut1 : way.cut0;
  const p = cutAt(way.al, s, { x: 0, z: 0, tx: 0, tz: 0 });
  const dir = atEnd ? 1 : -1;
  // (the pavement's own middle and half width: its two sides may differ)
  const off = (way.sec.paveL - way.sec.paveR) / 2;
  return {
    arm,
    x: p.x + p.tz * off,
    z: p.z - p.tx * off,
    dx: p.tx * dir,
    dz: p.tz * dir,
    hw: (way.sec.paveL + way.sec.paveR) / 2,
    s: at + s * turn,
    dir: dir * turn,
  };
};

/** The two arms that are the junction's main road: the most in line, one road's own two ways before others. */
export function mainPair(ends: End[]): [End, End] | undefined {
  let best: [End, End] | undefined;
  let score = 0;
  for (let i = 0; i < ends.length; i++)
    for (let k = i + 1; k < ends.length; k++) {
      const [a, b] = [ends[i], ends[k]];
      const [p, q] = [a.arm.way, b.arm.way];
      if (p === q) continue;
      const same =
        p.id.split('.')[0] === q.id.split('.')[0] ||
        (!!p.name && p.name === q.name);
      const sc =
        -(a.dx * b.dx + a.dz * b.dz) +
        (same ? SAME_ROAD : 0) -
        WIDTH_STEP * Math.abs(a.hw - b.hw);
      if (sc > score) [best, score] = [[a, b], sc];
    }
  return best;
}

/** A road's middle as points: x, z, tangent, half width, metres along. */
export type Line = number[][];

/** The main road through the junction, one curve from an arm's end to the other's. */
export function mainCurve(a: End, b: End): Line {
  const line: Line = [];
  const reach = Math.hypot(b.x - a.x, b.z - a.z);
  let length = 0;
  for (let k = 0; k <= CURVE; k++) {
    const t = k / CURVE;
    const h1 = t * (1 - t) * (1 - t) * reach;
    const h2 = t * t * (1 - t) * reach;
    const f = t * t * (3 - 2 * t);
    const x = a.x + (b.x - a.x) * f + a.dx * h1 + b.dx * h2;
    const z = a.z + (b.z - a.z) * f + a.dz * h1 + b.dz * h2;
    const p = line[k - 1];
    if (p) length += Math.hypot(x - p[0], z - p[1]);
    line.push([x, z, 0, 0, a.hw + (b.hw - a.hw) * t, length]);
  }
  line.forEach((q, k) => {
    const p = line[Math.max(0, k - 1)];
    const n = line[Math.min(CURVE, k + 1)];
    const l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1;
    q[2] = (n[0] - p[0]) / l;
    q[3] = (n[1] - p[1]) / l;
  });
  return line;
}

/** A line's boxes, RUN segments each: min x, min z, max x, max z; and how long it was when they were made. */
const runsOf = new WeakMap<Line, { n: number; box: Float64Array }>();
const RUN = 8;
function runBoxes(line: Line): Float64Array {
  const known = runsOf.get(line);
  if (known?.n === line.length) return known.box;
  const runs = Math.ceil((line.length - 1) / RUN);
  const box = new Float64Array(runs * 4);
  for (let r = 0; r < runs; r++) {
    const o = r * 4;
    box.set([Infinity, Infinity, -Infinity, -Infinity], o);
    for (let k = r * RUN; k <= Math.min(line.length - 1, (r + 1) * RUN); k++) {
      const [x, z] = line[k];
      box[o] = Math.min(box[o], x);
      box[o + 1] = Math.min(box[o + 1], z);
      box[o + 2] = Math.max(box[o + 2], x);
      box[o + 3] = Math.max(box[o + 3], z);
    }
  }
  runsOf.set(line, { n: line.length, box });
  return box;
}

/** (x, z) against a road's middle: metres along and to its left, and its half width there. */
export function onCurve(
  line: Line,
  x: number,
  z: number,
): { s: number; t: number; hw: number } {
  let best = Infinity;
  let far = Infinity;
  const out = { s: 0, t: 0, hw: 1 };
  const box = line.length > RUN * 2 ? runBoxes(line) : undefined;
  if (box) {
    // (no further than the nearest box's far corner: whole runs past that are skipped from the first on)
    for (let o = 0; o < box.length; o += 4) {
      const dx = Math.max(x - box[o], box[o + 2] - x);
      const dz = Math.max(z - box[o + 1], box[o + 3] - z);
      far = Math.min(far, dx * dx + dz * dz);
    }
    far = far * NOT_NEARER + 1e-6;
  }
  for (let k = 0; k + 1 < line.length; k++) {
    if (box && k % RUN === 0) {
      const o = (k / RUN) * 4;
      const dx = Math.max(0, box[o] - x, x - box[o + 2]);
      const dz = Math.max(0, box[o + 1] - z, z - box[o + 3]);
      if (dx * dx + dz * dz > far + 1e-6) {
        k += RUN - 1;
        continue;
      }
    }
    const p = line[k];
    const q = line[k + 1];
    const ex = q[0] - p[0];
    const ez = q[1] - p[1];
    const l2 = ex * ex + ez * ez || 1e-9;
    const f = Math.min(
      1,
      Math.max(0, ((x - p[0]) * ex + (z - p[1]) * ez) / l2),
    );
    const dx = x - p[0] - ex * f;
    const dz = z - p[1] - ez * f;
    if (dx * dx + dz * dz > far) continue;
    const d = Math.hypot(dx, dz);
    if (d >= best) continue;
    best = d;
    far = d * d * NOT_NEARER;
    const tx = p[2] + (q[2] - p[2]) * f;
    const tz = p[3] + (q[3] - p[3]) * f;
    out.s = p[5] + (q[5] - p[5]) * f;
    out.t = dx * tz - dz * tx >= 0 ? d : -d;
    out.hw = p[4] + (q[4] - p[4]) * f;
  }
  return out;
}

/** The outline's raster (m), and how far off a road's own edge it can lie. */
const OUTLINE_CELL = 0.2;
const EDGE_SNAP = 0.35;
/** The outline's points at most this far apart (m). */
const EDGE_STEP = 0.8;
/** A corner between two roads: the outline turns inwards by more than this (rad) within CORNER_REACH m of it. */
const CORNER_TURN = 0.35;
const CORNER_REACH = 0.9;

/** The point of the polylines nearest to (x, z), within `reach` m of it. */
function nearestOn(
  lines: number[][][],
  x: number,
  z: number,
  reach: number,
): [number, number] | undefined {
  let best = reach;
  let at: [number, number] | undefined;
  for (const line of lines)
    for (let m = 0; m + 1 < line.length; m++) {
      const [ax, az] = line[m];
      const dx = line[m + 1][0] - ax;
      const dz = line[m + 1][1] - az;
      const k = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9);
      const f = Math.min(1, Math.max(0, k));
      const d = Math.hypot(x - ax - dx * f, z - az - dz * f);
      if (d < best) [best, at] = [d, [ax + dx * f, az + dz * f]];
    }
  return at;
}

/**
 * The outline of a junction's pad from its roads as they lie: the main road's curve, each joining road with its own bend up
 * to it, the short ways between a cluster's nodes (`inner`), and a rounded corner between two roads as wide as at a stage
 * mouth (`Network.stageMouth`). It meets each road exactly at that road's end row. (From straight arms, `junctionOutline`,
 * a pad stood up to half a metre off a bending road's edge: a notch.) Undefined with no main road.
 */
export function roadOutline(
  arms: JunctionArm[],
  inner: number[][],
): number[] | undefined {
  const ends = arms.map((a) => endOf(a));
  const main = mainPair(ends);
  if (!main) return undefined;
  const line = mainCurve(...main);
  const edges: number[][][] = [1, -1].map((sg) =>
    line.map(([x, z, tx, tz, hw]) => [x + tz * hw * sg, z - tx * hw * sg]),
  );
  // (a short way that is the main road's own middle: the curve stands for it)
  const beside = inner.filter((p) => {
    const q = p.length / 4;
    for (let k = 0; k < q; k++) {
      const o = p.length - 2 - k * 2;
      const m = onCurve(
        line,
        (p[k * 2] + p[o]) / 2,
        (p[k * 2 + 1] + p[o + 1]) / 2,
      );
      if (Math.abs(m.t) > m.hw * 0.6) return true;
    }
    return false;
  });
  const parts = [[...edges[0], ...[...edges[1]].reverse()].flat(), ...beside];
  // (each road's two corners at its end)
  const stops: number[][] = [];
  for (const e of ends) {
    const cut = e.arm.atEnd ? e.arm.way.cut1 : e.arm.way.cut0;
    const sides = ([1, -1] as const).map((side) => {
      const edge: number[][] = [];
      for (let c = cut; c > 0; c -= 0.5) edge.push(e.arm.end!(side, c, 0));
      edge.push(e.arm.end!(side, 0, 0));
      return edge;
    });
    stops.push(sides[0][0], sides[1][0]);
    if (main.includes(e)) continue;
    parts.push([...sides[0], ...[...sides[1]].reverse()].flat());
    edges.push(...sides);
  }
  const raw = unionOutline(parts, OUTLINE_CELL);
  const n = raw.length / 2;
  if (n < 3) return undefined;
  let ring: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const q = (k + 1) % n;
    const ex = raw[q * 2] - raw[k * 2];
    const ez = raw[q * 2 + 1] - raw[k * 2 + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(ex, ez) / EDGE_STEP));
    for (let i = 0; i < steps; i++) {
      let p: [number, number] = [
        raw[k * 2] + (ex * i) / steps,
        raw[k * 2 + 1] + (ez * i) / steps,
      ];
      const end = ends.find((e) => {
        const along = (p[0] - e.x) * e.dx + (p[1] - e.z) * e.dz;
        const t = (p[0] - e.x) * e.dz - (p[1] - e.z) * e.dx;
        return Math.abs(along) < EDGE_SNAP && Math.abs(t) < e.hw - EDGE_SNAP;
      });
      if (end) {
        const along = (p[0] - end.x) * end.dx + (p[1] - end.z) * end.dz;
        p = [p[0] - end.dx * along, p[1] - end.dz * along];
      } else p = nearestOn(edges, p[0], p[1], EDGE_SNAP) ?? p;
      const l = ring[ring.length - 1];
      if (!l || Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.05) ring.push(p);
    }
  }
  // (the raster rounds a road's corners off)
  const fixed = new Set<[number, number]>();
  for (const [x, z] of stops) {
    let best = 1;
    let at: [number, number] | undefined;
    for (const p of ring) {
      const d = Math.hypot(p[0] - x, p[1] - z);
      if (d < best && !fixed.has(p)) [best, at] = [d, p];
    }
    if (!at) continue;
    [at[0], at[1]] = [x, z];
    fixed.add(at);
  }
  // --- the corners between the roads
  const m = ring.length;
  const ccw = ShapeUtils.area(ring.map(([x, z]) => new Vector2(x, z))) > 0;
  /** The point `d` m along the outline from point k (dir +1 / -1), and how many points lie before it. */
  const walk = (k: number, d: number, dir: 1 | -1) => {
    let i = k;
    for (let guard = 0; guard < m; guard++) {
      const q = (i + dir + m) % m;
      const l = Math.hypot(ring[q][0] - ring[i][0], ring[q][1] - ring[i][1]);
      if (d <= l) {
        const f = d / (l || 1);
        return {
          x: ring[i][0] + (ring[q][0] - ring[i][0]) * f,
          z: ring[i][1] + (ring[q][1] - ring[i][1]) * f,
          passed: guard,
        };
      }
      d -= l;
      i = q;
    }
    return { x: ring[i][0], z: ring[i][1], passed: 0 };
  };
  const turns = ring.map((p, k) => {
    if (fixed.has(p)) return 0;
    const a = walk(k, CORNER_REACH, -1);
    const b = walk(k, CORNER_REACH, 1);
    const [ux, uz, wx, wz] = [p[0] - a.x, p[1] - a.z, b.x - p[0], b.z - p[1]];
    const turn = Math.atan2(ux * wz - uz * wx, ux * wx + uz * wz);
    return ccw ? -turn : turn;
  });
  const near = (k: number, dir: 1 | -1, stop: (i: number) => boolean) => {
    let d = 0;
    for (let i = k; ;) {
      const q = (i + dir + m) % m;
      d += Math.hypot(ring[q][0] - ring[i][0], ring[q][1] - ring[i][1]);
      if (q === k || stop(q)) return d;
      i = q;
    }
  };
  const corners = turns.flatMap((t, k) => {
    if (t < CORNER_TURN) return [];
    // (one corner per bend: its sharpest point)
    for (const dir of [1, -1] as const)
      for (let i = k, d = 0; d < 2 * CORNER_REACH;) {
        const q = (i + dir + m) % m;
        d += Math.hypot(ring[q][0] - ring[i][0], ring[q][1] - ring[i][1]);
        if (d < 2 * CORNER_REACH && (turns[q] > t || (turns[q] === t && q < k)))
          return [];
        i = q;
      }
    return [k];
  });
  const width = Math.max(...ends.map((e) => e.hw * 2));
  const back = Math.min(8, Math.max(4, width * 1.4));
  const gone = new Set<number>();
  const arcs = new Map<number, [number, number][]>();
  for (const k of corners) {
    const reach = ([-1, 1] as const).map((dir) => {
      const end = near(k, dir, (i) => fixed.has(ring[i])) - 0.02;
      const other = near(k, dir, (i) => corners.includes(i));
      return Math.max(0, Math.min(back, end, other * 0.48));
    });
    const a = walk(k, reach[0], -1);
    const b = walk(k, reach[1], 1);
    const [cx, cz] = ring[k];
    for (let i = 1; i <= a.passed; i++) gone.add((k - i + m) % m);
    for (let i = 1; i <= b.passed; i++) gone.add((k + i) % m);
    const steps = 8;
    arcs.set(
      k,
      Array.from({ length: steps + 1 }, (_, i): [number, number] => {
        const t = i / steps;
        const [p, q, r] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
        return [p * a.x + q * cx + r * b.x, p * a.z + q * cz + r * b.z];
      }),
    );
  }
  ring = ring.flatMap((p, k) => arcs.get(k) ?? (gone.has(k) ? [] : [p]));
  return ring.flat();
}

/** How a way's texture is laid along it: `at` + `turn` x the metres along the way (-1: turned half round). */
export interface Laid {
  turn: number;
  at: number;
}
const AS_DRAWN: Laid = { turn: 1, at: 0 };

/**
 * The texture of a road cut into several ways, laid along it in one go: ways drawn towards each other in the map data
 * have the same wheel track on the same side through every junction, and the metres along it run on from one to the
 * next (the asphalt's patches and tone go by them: a step across the road where they start afresh). `joints` = the
 * pairs of way ends that meet with no junction between them; `starts` = the ways whose texture runs on from another road's.
 */
export function layTracks(
  junctions: readonly Junction[],
  joints: readonly (readonly [WayEnd, WayEnd])[],
  starts: ReadonlyMap<Way, Laid> = new Map(),
): Map<Way, Laid> {
  type Meet = { way: Way; dir: number; s: number };
  const next = new Map<Way, { from: Meet; to: Meet; length: number }[]>();
  const meet = (a: End<WayEnd>, b: End<WayEnd>, length: number) => {
    const [p, q] = [a, b].map((e) => ({ way: e.arm.way, dir: e.dir, s: e.s }));
    for (const [from, to] of [
      [p, q],
      [q, p],
    ])
      next.set(from.way, [...(next.get(from.way) ?? []), { from, to, length }]);
  };
  for (const j of junctions) {
    if (j.mouth) continue;
    const main = mainPair(j.arms.map((a) => endOf(a)));
    if (main) meet(...main, mainCurve(...main)[CURVE][5]);
  }
  for (const [a, b] of joints) meet(endOf(a), endOf(b), 0);
  const laid = new Map<Way, Laid>();
  for (const w of [...starts.keys(), ...next.keys()]) {
    if (laid.has(w)) continue;
    laid.set(w, starts.get(w) ?? AS_DRAWN);
    const queue = [w];
    for (const p of queue)
      for (const { from, to, length } of next.get(p) ?? []) {
        if (laid.has(to.way)) continue;
        const { turn, at } = laid.get(p)!;
        const on = turn * from.dir;
        const back = -on * to.dir;
        laid.set(to.way, {
          turn: back,
          at: at + turn * from.s + on * length - back * to.s,
        });
        queue.push(to.way);
      }
  }
  return laid;
}

export class JunctionTracks {
  private ends: End[];
  private main?: [End, End];
  /** The main road's curve (`mainCurve`). */
  private line: Line = [];
  private length = 0;

  constructor(
    private j: Junction,
    /** Metres of road per repeat of the tile. */
    private tile: number,
    laid: Map<Way, Laid>,
  ) {
    this.ends = j.arms.map((a) => endOf(a, laid.get(a.way)));
    this.main = mainPair(this.ends);
    if (!this.main) return;
    this.line = mainCurve(...this.main);
    this.length = this.line[CURVE][5];
  }

  /** The plain asphalt's weight on a joining road, by the distance from the main road's edge. */
  private joining(out: number): number {
    return 1 - smoothstep(EDGE_OUT, EDGE_OUT + JOIN_FADE, out);
  }

  /** The plain asphalt's weight at (x, z) on the way of one of its arms, outside the pad. */
  onArm(arm: JunctionArm, x: number, z: number): number {
    if (!this.main) return 1;
    if (this.main.some((e) => e.arm === arm)) return 0;
    const m = onCurve(this.line, x, z);
    return this.joining(Math.abs(m.t) - m.hw);
  }

  /** Where the pad's texture lies at (x, z); `tex` = the pad's tile (a road in another tile joins it plain). */
  at(
    x: number,
    z: number,
    tileOf: (a: JunctionArm) => RoadTexture | undefined,
    tex: RoadTexture,
  ): TrackPoint {
    if (!this.main) return { u: 0.5, s: 0, jw: 1 };
    const [a, b] = this.main;
    const m = onCurve(this.line, x, z);
    const out = Math.abs(m.t) - m.hw;
    if (out <= EDGE_OUT * 0.5) {
      const near = Math.min(m.s, this.length - m.s);
      const rim = polygonDistance(this.j.poly, x, z);
      const jw =
        smoothstep(-EDGE_IN, -0.2, out) *
        smoothstep(0, EASE_IN, near) *
        // (its own edge where the pad ends there too; past it, a rounded corner's paving is plain)
        Math.max(smoothstep(0.1, RIM, rim), smoothstep(0.05, 0.4, out));
      // (along: stretched to the second arm's own tile there, so the tracks run on without a step)
      const end = a.s + a.dir * this.length;
      const off = (b.s - end) / this.tile;
      const s =
        a.s +
        a.dir * m.s +
        (off - Math.round(off)) * this.tile * (m.s / (this.length || 1));
      const u = 0.5 - (m.t * a.dir) / m.hw / 2;
      return { u: Math.min(1, Math.max(0, u)), s, jw };
    }
    // the road joining there: the one whose own line runs through the point, the nearest
    let best = Infinity;
    let pick: { u: number; s: number; jw: number } | undefined;
    for (const e of this.ends) {
      if (e === a || e === b) continue;
      const px = x - e.x;
      const pz = z - e.z;
      const along = px * e.dx + pz * e.dz;
      const t = px * e.dz - pz * e.dx;
      const past = Math.max(0, Math.abs(t) - e.hw);
      if (along < -0.5) continue;
      const score = past * 4 + along;
      if (score >= best) continue;
      best = score;
      const edge =
        smoothstep(-EDGE_IN, -0.2, Math.abs(t) - e.hw) *
        smoothstep(0, EASE_IN, along);
      pick = {
        u: Math.min(1, Math.max(0, 0.5 - (t * e.dir) / e.hw / 2)),
        s: e.s + e.dir * along,
        jw: tileOf(e.arm) === tex ? Math.max(edge, this.joining(out)) : 1,
      };
    }
    return pick ?? { u: 0.5, s: 0, jw: 1 };
  }
}
