import type { PathDef } from '../shared/types';
import type { EdgeData } from '../../world/v2/types';

/**
 * Ajvatovci's streets that the baked network (network.json: a corridor round the stage and Ilinden) has no good edge for,
 * as network edges on the v1 map's own lines: the ground is shaped to those, so the paving lies on tarmac all along.
 */

let nextNode = -2;

/** A new node where an edge is cut or ends (not OSM's: counted down from -2, -1 is the stage road's ends). */
export const cutNode = (): number => nextNode--;

/** An edge's piece between two of its points, its ends at `nodes`. */
export const piece = (
  e: EdgeData,
  id: string,
  from: number,
  to: number,
  nodes: [number, number],
): EdgeData => ({
  ...e,
  id,
  pts: e.pts.slice(from * 2, to * 2 + 2),
  nodes,
  // (tag runs count its segments from its start)
  tags: e.tags
    .filter(([at], i) => at < to && (e.tags[i + 1]?.[0] ?? e.pts.length) > from)
    .map(([at, set]) => [Math.max(0, at - from), set]),
});

/** An edge with a point at (x, z) on its line, the one it has there if it has one: the edge, and that point's number. */
export function withPoint(
  e: EdgeData,
  x: number,
  z: number,
): { e: EdgeData; v: number } {
  let at = 0;
  let best = Infinity;
  for (let i = 0; i + 3 < e.pts.length; i += 2) {
    const d = segmentDistance(e.pts, i, x, z);
    if (d < best) [best, at] = [d, i / 2];
  }
  for (const v of [at, at + 1])
    if (Math.hypot(e.pts[v * 2] - x, e.pts[v * 2 + 1] - z) < 0.5)
      return { e, v };
  const v = at + 1;
  return {
    e: {
      ...e,
      pts: [...e.pts.slice(0, v * 2), x, z, ...e.pts.slice(v * 2)],
      // (tag runs go by the segment they start at)
      tags: e.tags.map(([from, set]) => [from >= v ? from + 1 : from, set]),
    },
    v,
  };
}

/** Distance from (x, z) to a line's segment that starts at coordinate `i`. */
export function segmentDistance(
  pts: number[],
  i: number,
  x: number,
  z: number,
) {
  const [ax, az] = [pts[i], pts[i + 1]];
  const [dx, dz] = [pts[i + 2] - ax, pts[i + 3] - az];
  const k = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
  const t = Math.max(0, Math.min(1, k));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

/** Whether (x, z) lies within `reach` m of a line. */
export function onLine(
  pts: number[],
  x: number,
  z: number,
  reach: number,
): boolean {
  for (let i = 0; i + 3 < pts.length; i += 2)
    if (segmentDistance(pts, i, x, z) < reach) return true;
  return false;
}

/** A line from its other end. */
export const reversed = (pts: number[]): number[] =>
  pts.map((_, i) => pts[pts.length - 2 - i + 2 * (i % 2)]);

/** The ids of the streets made of the v1 map's paths start with this. */
export const PATH_STREET = 'v1-';

/** A path's point this close to a drawn edge is that edge's to draw (m). */
const COVER = 3;
/** A street gets at least this far off every edge drawn (m). */
const CLEAR = 4.5;
/** A path that ends this close to the stage road's middle comes in to it (m). */
const STAGE_END = 13;
/** ... at its end if that is this close to it, else on along its own line for up to this (m). */
const ON_STAGE = 0.8;
const STAGE_AHEAD = 25;
/** Drawn for less than this, it only crosses the edge there: a junction (m). */
const CROSSING = 14;
/** Two ends this close are one node (m). */
const SNAP = 0.8;
/** A cut this close to an edge's end is that end (m). */
const AT_END = 4;
/** A shorter street is left out (m). */
const MIN_STREET = 5;

/** Between two points of a street (m): `onItsLine`. */
const LINE_STEP = 6;

const SEG = 64;
/** An edge is listed in the cells this near its line (m): past `CLEAR`, and half a step along it. */
const CELL_PAD = 7;
const cell = (x: number, z: number) =>
  Math.floor(x / SEG) * 100003 + Math.floor(z / SEG);

/** The edges by the cells their lines pass: only those near a point are asked. */
class EdgeGrid {
  private readonly cells = new Map<number, Set<EdgeData>>();

  add(e: EdgeData): void {
    for (const key of this.keys(e)) {
      const at = this.cells.get(key);
      if (at) at.add(e);
      else this.cells.set(key, new Set([e]));
    }
  }

  delete(e: EdgeData): void {
    for (const key of this.keys(e)) this.cells.get(key)?.delete(e);
  }

  /** The edge whose line passes (x, z) within `reach` m, the nearest one. */
  nearest(
    x: number,
    z: number,
    reach: number,
    but?: EdgeData,
  ): EdgeData | undefined {
    let best = reach;
    let found: EdgeData | undefined;
    for (const e of this.cells.get(cell(x, z)) ?? []) {
      if (e === but) continue;
      for (let i = 0; i + 3 < e.pts.length; i += 2) {
        const d = segmentDistance(e.pts, i, x, z);
        if (d < best) [best, found] = [d, e];
      }
    }
    return found;
  }

  private keys(e: EdgeData): Set<number> {
    const keys = new Set<number>();
    along(e.pts, 4, (x, z) => {
      for (const dx of [-CELL_PAD, CELL_PAD])
        for (const dz of [-CELL_PAD, CELL_PAD]) keys.add(cell(x + dx, z + dz));
    });
    return keys;
  }
}

/** Walks a line's points, none more than `step` m from the last. */
function along(
  pts: number[],
  step: number,
  visit: (x: number, z: number, own: boolean) => void,
): void {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const [x, z] = [pts[i], pts[i + 1]];
    const [dx, dz] = [pts[i + 2] - x, pts[i + 3] - z];
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / step));
    for (let k = 0; k < n; k++) visit(x + (dx * k) / n, z + (dz * k) / n, !k);
  }
  visit(pts[pts.length - 2], pts[pts.length - 1], true);
}

/**
 * An edge with points no more than `LINE_STEP` m apart: the network's curve goes through every point, and between a long
 * straight and a short bend it swung metres wide of the line, into the house beside it.
 */
function onItsLine(e: EdgeData): EdgeData {
  const pts: number[] = [];
  const segment: number[] = [0];
  along(e.pts, LINE_STEP, (x, z, own) => {
    if (own && pts.length) segment.push(pts.length / 2);
    pts.push(x, z);
  });
  // (tag runs go by the segment they start at)
  return { ...e, pts, tags: e.tags.map(([at, set]) => [segment[at], set]) };
}

const lengthOf = (pts: number[]): number => {
  let l = 0;
  for (let i = 2; i < pts.length; i += 2)
    l += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return l;
};

/** Where a line that ends near the stage road's middle gets to it: on along its last metres, or the nearest point. */
function ontoStage(
  pts: number[],
  atEnd: boolean,
  stage: number[],
): [number, number] {
  const n = pts.length;
  const [x, z] = atEnd ? [pts[n - 2], pts[n - 1]] : pts;
  const [px, pz] = atEnd ? [pts[n - 4], pts[n - 3]] : [pts[2], pts[3]];
  const l = Math.hypot(x - px, z - pz) || 1;
  const [dx, dz] = [(x - px) / l, (z - pz) / l];
  let best = Infinity;
  let near: [number, number] = [x, z];
  let ahead: number | undefined;
  for (let i = 0; i + 3 < stage.length; i += 2) {
    const [ax, az] = [stage[i], stage[i + 1]];
    const [ex, ez] = [stage[i + 2] - ax, stage[i + 3] - az];
    const k = ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1);
    const t = Math.max(0, Math.min(1, k));
    const d = Math.hypot(x - ax - ex * t, z - az - ez * t);
    if (d < best) [best, near] = [d, [ax + ex * t, az + ez * t]];
    const cross = dx * ez - dz * ex;
    if (Math.abs(cross) < 1e-6) continue;
    const on = ((ax - x) * ez - (az - z) * ex) / cross;
    const u = ((ax - x) * dz - (az - z) * dx) / cross;
    if (u >= 0 && u <= 1 && on >= 0 && on < (ahead ?? STAGE_AHEAD)) ahead = on;
  }
  return best > ON_STAGE && ahead !== undefined
    ? [x + dx * ahead, z + dz * ahead]
    : near;
}

/** A motorway's carriageway or slip road: one way. */
const isMotorway = (kind: string): boolean => kind.startsWith('motorway');

/** The stretches of a path no drawn edge runs along: to the middle of the street where they meet one. */
function openRuns(path: PathDef, drawn: EdgeGrid, stage: number[]): number[][] {
  const steps: {
    x: number;
    z: number;
    own: boolean;
    on: boolean;
  }[] = [];
  along(path.pts, 2, (x, z, own) =>
    steps.push({ x, z, own, on: !!drawn.nearest(x, z, COVER) }),
  );
  const n = steps.length;
  // the runs of steps on an edge that are only a crossing or the path's own end on it stay the path's
  const open = steps.map((s) => !s.on);
  for (let i = 0; i < n; i++) {
    if (!steps[i].on || (i && steps[i - 1].on)) continue;
    let j = i;
    while (j + 1 < n && steps[j + 1].on) j++;
    let length = 0;
    for (let k = i; k < j; k++)
      length += Math.hypot(
        steps[k + 1].x - steps[k].x,
        steps[k + 1].z - steps[k].z,
      );
    if (length < CROSSING) for (let k = i; k <= j; k++) open[k] = true;
  }
  const runs: number[][] = [];
  for (let i = 0; i < n; i++) {
    if (!open[i] || (i && open[i - 1])) continue;
    let j = i;
    while (j + 1 < n && open[j + 1]) j++;
    // (never clear of an edge: the same road, a few metres off)
    const clear = steps
      .slice(i, j + 1)
      .some(({ x, z }) => !drawn.nearest(x, z, CLEAR));
    const run: number[] = [];
    for (let k = Math.max(0, i - 1); k <= Math.min(n - 1, j + 1); k++) {
      const s = steps[k];
      if (s.own || k < i || k > j || k === i || k === j) run.push(s.x, s.z);
    }
    if (lengthOf(run) < MIN_STREET || !clear) continue;
    // where it comes in to the stage road it runs on to its middle, a mouth there (`Network.stageMouth`)
    if (i === 0 && onLine(stage, run[0], run[1], STAGE_END))
      run.unshift(...ontoStage(run, false, stage));
    const [ex, ez] = run.slice(-2);
    if (j === n - 1 && onLine(stage, ex, ez, STAGE_END))
      run.push(...ontoStage(run, true, stage));
    runs.push(run);
  }
  return runs;
}

/**
 * `edges` and an edge for every stretch of `paths` that none of those `isDrawn` runs along. Where two of them meet, or
 * one comes in to a street, both are cut at one node, so the network draws a junction there.
 */
export function withPathStreets(
  edges: EdgeData[],
  isDrawn: (e: EdgeData) => boolean,
  paths: PathDef[],
  stage: number[],
  tagsOf: (path: PathDef) => number,
): EdgeData[] {
  const notDrawn = edges.filter((e) => !isDrawn(e));
  const all = new Set(edges.filter(isDrawn));
  const grid = new EdgeGrid();
  for (const e of all) grid.add(e);
  const put = (e: EdgeData): void => {
    all.add(e);
    grid.add(e);
  };
  const take = (e: EdgeData): void => {
    all.delete(e);
    grid.delete(e);
  };
  const streets = paths.flatMap((path, i) =>
    openRuns(path, grid, stage).map((pts, k): EdgeData => ({
      id: `${PATH_STREET}${i}.${k}`,
      kind: path.kind,
      ...(isMotorway(path.kind) && { oneway: true }),
      pts,
      nodes: [cutNode(), cutNode()],
      tags: [[0, tagsOf(path)]],
    })),
  );
  /** Cuts the edge at (x, z) if it has no node there: the node, and where it stands. */
  const nodeOn = (
    e: EdgeData,
    x: number,
    z: number,
  ): [number, number, number] => {
    const { e: cut, v } = withPoint(e, x, z);
    const last = cut.pts.length / 2 - 1;
    const head = lengthOf(cut.pts.slice(0, v * 2 + 2));
    const tail = lengthOf(cut.pts.slice(v * 2));
    if (head < AT_END && head <= tail) return [e.nodes[0], e.pts[0], e.pts[1]];
    if (tail < AT_END)
      return [e.nodes[1], e.pts[e.pts.length - 2], e.pts[e.pts.length - 1]];
    const node = cutNode();
    take(e);
    put(piece(cut, `${e.id}a`, 0, v, [e.nodes[0], node]));
    put(piece(cut, `${e.id}b`, v, last, [node, e.nodes[1]]));
    return [node, cut.pts[v * 2], cut.pts[v * 2 + 1]];
  };
  for (const street of streets) {
    // its ends go on the node of what they meet; an edge that meets it part way comes in to its own node there
    const e: EdgeData = {
      ...street,
      pts: [...street.pts],
      nodes: [...street.nodes],
    };
    for (const end of [0, 1] as const) {
      const at = end ? e.pts.length - 2 : 0;
      const host = grid.nearest(e.pts[at], e.pts[at + 1], COVER);
      // (a lane that ends beside a motorway does not come in to it)
      if (!host || (host.kind === 'motorway' && !isMotorway(e.kind))) continue;
      const [node, x, z] = nodeOn(host, e.pts[at], e.pts[at + 1]);
      e.nodes[end] = node;
      e.pts[at] = x;
      e.pts[at + 1] = z;
    }
    if (e.nodes[0] === e.nodes[1] && e.pts.length < 6) continue;
    put(e);
    // the streets already laid that it crosses, or that end on it part way
    let part = e;
    for (let v = 1; v < part.pts.length / 2 - 1; v++) {
      const [x, z] = part.pts.slice(v * 2, v * 2 + 2);
      const host = grid.nearest(x, z, SNAP, part);
      if (!host) continue;
      const [node, nx, nz] = nodeOn(host, x, z);
      if (Math.hypot(nx - x, nz - z) > AT_END) continue;
      const last = part.pts.length / 2 - 1;
      take(part);
      const pts = [...part.pts];
      [pts[v * 2], pts[v * 2 + 1]] = [nx, nz];
      const moved = { ...part, pts };
      put(piece(moved, `${part.id}a`, 0, v, [part.nodes[0], node]));
      part = piece(moved, `${part.id}b`, v, last, [node, part.nodes[1]]);
      put(part);
      v = 0;
    }
  }
  return [
    ...notDrawn,
    ...[...all].map((e) => (e.id.startsWith(PATH_STREET) ? onItsLine(e) : e)),
  ];
}
