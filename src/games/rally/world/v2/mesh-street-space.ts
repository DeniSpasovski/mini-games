/** The network mesh's city street space: under-street surfaces, medians, kerbed islands, bike lanes, parks. */
import { KERBED_FADE, KERBED_H, KERBED_IN, KERBED_STEP } from './kerbed-island';
import { Builder, type RGB } from '../bridge-mesh';
import { type World } from '../world';
import { inPolygon, type Projection } from './alignment';
import { type NetField, ROAD_UNDER } from './field';
import {
  BARRIER_OFF,
  barrierOff,
  type Network,
  type Under,
  ST_GROUND,
  type Way,
} from './network';
import { type NetPark, type NetworkDef } from './types';
import { mm, type StreetSpacePoints, underKey } from './street-space-bake';
import {
  KERB_STEP,
  clipToCut,
  cutMargin,
  hanging,
  triangulate,
} from './mesh-junctions';
import { netGeometry } from './mesh';
import {
  Acc,
  type MatId,
  Parts,
  SIDEWALK_TEX,
  TEX,
  Tiles,
  cellKey,
  frameAt,
  lat,
  PLAZA_KERB,
} from './mesh-base';
import { paintStrip } from './mesh-paint';
import { meshHeight } from './mesh-ways';

// --- city street space -------------------------------------------------------------------------------------------------

/** A street space vertex this far (m) under a drawn surface's top is kept ROAD_UNDER under it. */
const UNDER_POKE = 0.5;

/** The street space's height at (x, z), or near it (within 2 m) at the open cut's edge. */
function underNear(field: NetField, x: number, z: number): number | undefined {
  const h = field.underDrawn(x, z, true);
  if (h !== undefined) return h;
  for (const r of [0.75, 1.5, 2.25])
    for (let a = 0; a < 8; a++) {
      const v = field.underDrawn(
        x + r * Math.cos((a * Math.PI) / 4),
        z + r * Math.sin((a * Math.PI) / 4),
      );
      if (v !== undefined) return v;
    }
  return undefined;
}

/**
 * The cut margin and the height of the street space at each point (mm steps, NaN = no height): worked out from the
 * field, or read from the bake (street-space-bake.ts) by `underSurface`. Exported for the bake and its test.
 */
/** Street space within this far (m) of a parkway's corridor never stands over this much above its foot (m). */
export const CORRIDOR_RISE_REACH = 3;
const CORRIDOR_RISE = 0.3;
const CORRIDOR_EDGE = { h: 0 };
/** ... nor on a gore island: cut this far (m) past the island's pavement edges. */
const GORE_CUT = 1;
/** A street space point behind a cut wall is lifted to its top (`NetField.cutWallTop`) only past this much (m). */
const UNDER_WALL_LIFT = 0.15;
/** ... and kept under that top within this far of the wall's face (m: the ledge to the street's kerb; the land there is
 * cut down to the road in the cut, NetField `wallCut`). */
const UNDER_WALL_SINK_REACH = 1.6;
export function streetSpacePoints(
  net: Network,
  field: NetField,
  pts: [number, number][],
): StreetSpacePoints {
  const cm = new Float64Array(pts.length);
  const hs = new Float64Array(pts.length);
  pts.forEach(([x, z], k) => {
    // (never into a parkway's own corridor: its verges and median, `parkwayCorridor`)
    const corridor = field.parkwayCorridor(x, z, CORRIDOR_EDGE);
    // (nor on a gore island between a ramp and its road: grass to the pavements' edges, no strip of city paving left
    // along the barrier with a saw-tooth edge - the run-out past the finish, 7 650 m)
    const gore = field.goreIsland(x, z);
    const margin = Math.max(
      cutMargin(net, field, x, z),
      corridor,
      gore < 0 ? -Infinity : gore + GORE_CUT,
    );
    // (a vertex on the outline can fall just outside the field's cells: the height next to it)
    // (never up through a drawn surface: its field is smoothed between cells, the street over it has its own heights)
    const h =
      margin < 0 ? underNear(field, x, z) : field.underDrawn(x, z, true);
    // (nor rising beside it, in the strip out to a bridge's end wall: the street's slope down under the deck stood up
    // in pieces behind the parkway's barrier, Union Tpke 6 660-6 690 m; clipped there like the open cut, on the line
    // where it passes that rise - no 1 m teeth where whole cells were dropped)
    const rise =
      h !== undefined && corridor > -CORRIDOR_RISE_REACH
        ? h - CORRIDOR_EDGE.h - CORRIDOR_RISE
        : -Infinity;
    cm[k] = mm(Math.max(margin, rise));
    if (h === undefined) {
      hs[k] = NaN;
      return;
    }
    const t = field.top(x, z, h + UNDER_POKE);
    let cap = t && t.surface !== 'grass' ? t.h : Infinity;
    // (nor up through a plaza's paving: by the cut's edge too, where the paving runs on at its nearest height)
    if (net.plazas.some((pl) => inPolygon(pl.area, x, z))) {
      const p = field.plazaPaving(x, z) ?? field.plazaNear(x, z);
      if (p !== undefined && p < h + UNDER_POKE) cap = Math.min(cap, p);
    }
    // (at a motorway's median barrier under a deck: at its road, never climbing towards the deck)
    const foot = barrierFoot(net, x, z, h, true);
    if (foot !== undefined && (field.top(x, z)?.h ?? -Infinity) > foot + 2.5)
      cap = Math.min(cap, foot);
    // (nothing drawn over it behind a cut wall, the street beyond at the wall's top: just under that top, not sloping
    // down towards the road in the cut - the wall's cap stood up as a band with its face to the street - nor up through
    // the ledge on the wall between it and the street's kerb, Union Tpke 7 228 m)
    const wt = cap === Infinity ? field.cutWallTop(x, z) : undefined;
    const y =
      wt !== undefined &&
      (wt - ROAD_UNDER > h + UNDER_WALL_LIFT ||
        (h > wt - ROAD_UNDER / 2 &&
          field.cutWallTop(x, z, UNDER_WALL_SINK_REACH) === wt))
        ? wt - ROAD_UNDER
        : h;
    // (paved over the wall beside a street bridge's end)
    const end = wt === undefined ? undefined : net.bridgeEndStreet(x, z);
    const own = end ? y + (h - y) * end.k : y;
    hs[k] = mm(cap - ROAD_UNDER < own ? cap - ROAD_UNDER : own);
  });
  return { cm, hs };
}

/**
 * Every piece of street space's points, keyed for the bake (street-space-bake.ts): worked out during a whole build of
 * the road network, in its order (the field keeps a few lookups for reuse, so a point asked first elsewhere can come out
 * a little differently).
 */
export function streetSpaceBakeOf(
  world: World,
): { key: number; pts: StreetSpacePoints }[] {
  const capture: { key: number; pts: StreetSpacePoints }[] = [];
  const job = netGeometry(world, false, capture);
  while (!job.next().done);
  return capture;
}

/**
 * A piece of city street space (`NetworkDef.streetSpace`): one paved surface over it on NetField `underDrawn`, under
 * the roads, sidewalks, junctions and plazas there and level between them; clipped to the open cut's edge.
 */
export function underSurface(
  net: Network,
  field: NetField,
  u: Under,
  tiles: Tiles,
  bake?: Map<number, StreetSpacePoints[]>,
  capture?: { key: number; pts: StreetSpacePoints }[],
  stats?: { baked: number; live: number },
): void {
  const mat: MatId = u.kind === 'walk' ? 'underWalk' : 'underRoad';
  const tex = u.kind === 'walk' ? SIDEWALK_TEX : TEX;
  const acc = tiles.at(mat, (u.minX + u.maxX) / 2, (u.minZ + u.maxZ) / 2);
  const { pts, tris } = triangulate(u.area, 1, u.holes);
  const baked = bake?.get(underKey(u))?.find((b) => b.cm.length === pts.length);
  const live = baked ?? streetSpacePoints(net, field, pts);
  capture?.push({ key: underKey(u), pts: live });
  if (stats) stats[baked ? 'baked' : 'live']++;
  const cm = Array.from(live.cm);
  const hs = Array.from(live.hs, (h) => (Number.isNaN(h) ? undefined : h));
  // (the roadbed between ribbons paved in concrete where the roads beside it are, `NetworkDef.pavement`: no asphalt
  // band along a barrier on a concrete parkway)
  const accs = [acc];
  const idsOf: number[][] = [];
  const idsFor = (m: number) => {
    if (idsOf[m]) return idsOf[m];
    const a = m
      ? tiles.at('underConcrete', (u.minX + u.maxX) / 2, (u.minZ + u.maxZ) / 2)
      : acc;
    accs[m] = a;
    idsOf[m] = pts.map(([x, z], k) =>
      hs[k] === undefined ? -1 : a.v(x, hs[k] as number, z, x / tex, z / tex),
    );
    for (const i of idsOf[m]) if (i >= 0) a.up.push(i);
    return idsOf[m];
  };
  for (const [a, b, c] of tris) {
    if (hanging(pts, hs, a, b, c)) continue;
    const m =
      u.kind !== 'walk' &&
      concreteBed(
        net,
        (pts[a][0] + pts[b][0] + pts[c][0]) / 3,
        (pts[a][1] + pts[b][1] + pts[c][1]) / 3,
      )
        ? 1
        : 0;
    const ids = idsFor(m);
    const ac = accs[m];
    if (cm[a] > 0 || cm[b] > 0 || cm[c] > 0) {
      clipToCut(ac, pts, hs, cm, [a, b, c], ids, 0, tex, true);
      continue;
    }
    if (ids[a] < 0 || ids[b] < 0 || ids[c] < 0) continue;
    const [ax, az] = pts[a];
    const [bx, bz] = pts[b];
    const [qx, qz] = pts[c];
    const cross = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
    if (cross < 0) ac.tri(ids[a], ids[b], ids[c]);
    else ac.tri(ids[a], ids[c], ids[b]);
  }
}

/** The roadbed at (x, z) lies by a parkway paved in concrete (`NetworkDef.pavement`): the nearest way within reach. */
const CONCRETE_BED_REACH = 12;
const CONCRETE_NEAR = new Map<number, Projection>();
/**
 * Grid cells (NEAR_CELL m) within `reach` of a way segment that `keep` picks, per network and purpose: a street space
 * point outside them has no such segment near, so its per-point lookup is skipped (`concreteBed`, `barrierFoot`).
 */
const NEAR_CELL = 16;
const nearCells = new WeakMap<Network, Map<string, Set<number>>>();
function segsNear(
  net: Network,
  purpose: string,
  reach: number,
  keep: (w: Way, i: number) => boolean,
  x: number,
  z: number,
): boolean {
  let byPurpose = nearCells.get(net);
  if (!byPurpose) nearCells.set(net, (byPurpose = new Map()));
  let cells = byPurpose.get(purpose);
  if (!cells) {
    cells = new Set();
    const r = reach + 1;
    for (const w of net.ways)
      for (let i = 0; i + 1 < w.al.n; i++) {
        if (!keep(w, i)) continue;
        const { x: ax, z: az } = w.al;
        const x1 = Math.floor((Math.max(ax[i], ax[i + 1]) + r) / NEAR_CELL);
        const z1 = Math.floor((Math.max(az[i], az[i + 1]) + r) / NEAR_CELL);
        for (
          let cx = Math.floor((Math.min(ax[i], ax[i + 1]) - r) / NEAR_CELL);
          cx <= x1;
          cx++
        )
          for (
            let cz = Math.floor((Math.min(az[i], az[i + 1]) - r) / NEAR_CELL);
            cz <= z1;
            cz++
          )
            cells.add(cellKey(cx, cz));
      }
    byPurpose.set(purpose, cells);
  }
  return cells.has(
    cellKey(Math.floor(x / NEAR_CELL), Math.floor(z / NEAR_CELL)),
  );
}

function concreteBed(net: Network, x: number, z: number): boolean {
  // (no concrete segment within reach: the nearest way there is not paved in concrete)
  const concrete = (w: Way, i: number) =>
    !w.internal && net.pavementAt(w, i) === 'concrete';
  if (!segsNear(net, 'concrete', CONCRETE_BED_REACH, concrete, x, z))
    return false;
  let best: [Way, Projection] | undefined;
  for (const [wi, p] of net.nearLines(
    x,
    z,
    CONCRETE_BED_REACH,
    CONCRETE_NEAR,
  )) {
    const w = net.ways[wi];
    if (w.internal) continue;
    if (!best || p.d < best[1].d) best = [w, p];
  }
  if (!best) return false;
  const [w, p] = best;
  return net.pavementAt(w, p.i) === 'concrete';
}

/** Past a way's foot on a side with a barrier, this far (m): the barrier's and its foot's ground, no raised median. */
const MEDIAN_BARRIER_REACH = 1.5;
const BARRIER_NEAR = new Map<number, Projection>();

/** Under a deck this far (m) over a motorway: the street space there is the deck's street, not the barrier's foot. */
const BARRIER_DECK_CLEAR = 4;

/**
 * A motorway carriageway's own barrier stands at (x, z), a street space point at height h (or none yet): the way's
 * surface there - its asphalt runs to the barrier's foot, no survey median is raised under it, and the street space
 * under it stays at the road (not climbing to a deck over it). Undefined where no such barrier stands (with
 * `medianOnly`, no median barrier: its left side).
 */
export function barrierFoot(
  net: Network,
  x: number,
  z: number,
  h: number | undefined,
  medianOnly = false,
): number | undefined {
  // (no motorway segment with a barrier within reach)
  if (
    !segsNear(
      net,
      'barrier',
      MEDIAN_BARRIER_REACH + 8,
      (w) => w.kind === 'motorway' && !!(w.sec.barrier[0] || w.sec.barrier[1]),
      x,
      z,
    )
  )
    return undefined;
  for (const [wi, p] of net.nearLines(
    x,
    z,
    MEDIAN_BARRIER_REACH + 8,
    BARRIER_NEAR,
  )) {
    const w = net.ways[wi];
    const side = p.t >= 0 ? 0 : 1;
    // (a motorway carriageway's: a street's or a ramp's islands are the survey's own)
    if (!w.sec.barrier[side] || w.kind !== 'motorway') continue;
    if (medianOnly && side !== 0) continue;
    const foot = side === 0 ? w.sec.footL : w.sec.footR;
    if (Math.abs(p.t) > foot + MEDIAN_BARRIER_REACH) continue;
    const y = net.surfaceAt(w, p.i, p.f, p.t);
    if (h === undefined || (h > y - 1.5 && h < y + BARRIER_DECK_CLEAR))
      return y;
  }
  return undefined;
}

/** Which way an outline turns (its points in order, twice its signed area in x, z). */
function turnOf(pts: readonly (readonly [number, number])[]): number {
  let turn = 0;
  for (let i = 0, q = pts.length - 1; i < pts.length; q = i++)
    turn += pts[q][0] * pts[i][1] - pts[i][0] * pts[q][1];
  return turn;
}

/**
 * A piece of kerb face from (`a0` foot, `a1` top) to (`b0`, `b1`) along an outline, wound to look out of it: two
 * windings on shared corners cancel its normals, a black kerb.
 */
function kerbFace(
  acc: Acc,
  turn: number,
  [a0, a1]: readonly [number, number],
  [b0, b1]: readonly [number, number],
): void {
  if (turn > 0) acc.idx.push(a0, b1, b0, a0, a1, b1);
  else acc.idx.push(a0, b0, b1, a0, b1, a1);
}

/**
 * The street space's raised medians: a kerb high over its paving with a kerb face round them, never on a drawn road
 * (an OSM carriageway lying over the surveyed median keeps its lane) nor over the open cut.
 */
export function underMedians(
  net: Network,
  field: NetField,
  tiles: Tiles,
): void {
  const free = (x: number, z: number) => {
    if (cutMargin(net, field, x, z) > -0.3) return undefined;
    if (field.parkwayCorridor(x, z) > -0.3) return undefined;
    if (barrierFoot(net, x, z, field.underDrawn(x, z)) !== undefined)
      return undefined;
    const h = field.underDrawn(x, z);
    if (h === undefined) return undefined;
    const t = field.top(x, z, h + 0.5);
    return t && t.surface !== 'grass' && t.h > h - 0.5 ? undefined : h;
  };
  for (const m of net.underMedians) {
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < m.length; k += 2) {
      cx += m[k];
      cz += m[k + 1];
    }
    cx /= m.length / 2;
    cz /= m.length / 2;
    const acc = tiles.at('island', cx, cz);
    const { pts, tris } = triangulate(m, 1.5);
    const hs = pts.map(([x, z]) => free(x, z));
    const ids = pts.map(([x, z], k) =>
      hs[k] === undefined
        ? -1
        : acc.v(
            x,
            (hs[k] as number) + ROAD_UNDER + PLAZA_KERB,
            z,
            x / SIDEWALK_TEX,
            z / SIDEWALK_TEX,
          ),
    );
    for (const i of ids) if (i >= 0) acc.up.push(i);
    for (const [a, b, c] of tris) {
      if (hanging(pts, hs, a, b, c)) continue;
      if (ids[a] < 0 || ids[b] < 0 || ids[c] < 0) continue;
      const [ax, az] = pts[a];
      const [bx, bz] = pts[b];
      const [qx, qz] = pts[c];
      const cross = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
      if (cross < 0) acc.tri(ids[a], ids[b], ids[c]);
      else acc.tri(ids[a], ids[c], ids[b]);
    }
    // the kerb face along the outline (its direction is the survey's)
    const kerb = tiles.at('kerb', cx, cz);
    const n = m.length / 2;
    const turn = turnOf(
      Array.from({ length: n }, (_, k) => [m[k * 2], m[k * 2 + 1]] as const),
    );
    for (let k = 0; k < n; k++) {
      const [ax, az] = [m[k * 2], m[k * 2 + 1]];
      const q = (k + 1) % n;
      const [bx, bz] = [m[q * 2], m[q * 2 + 1]];
      const L = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(L / KERB_STEP));
      let prev: [number, number] | undefined;
      for (let e = 0; e <= steps; e++) {
        const x = ax + ((bx - ax) * e) / steps;
        const z = az + ((bz - az) * e) / steps;
        const h = free(x, z);
        if (h === undefined) {
          prev = undefined;
          continue;
        }
        const lo = kerb.v(x, h - 0.05, z, e / steps, 0, 0.9);
        const hi = kerb.v(
          x,
          h + ROAD_UNDER + PLAZA_KERB,
          z,
          e / steps,
          0.15,
          0.95,
        );
        if (prev) kerbFace(kerb, turn, prev, [lo, hi]);
        prev = [lo, hi];
      }
    }
  }
}

/**
 * Kerbed gore islands (`NetworkDef.kerbedIslands`): a kerb high over the paving under them (the way's `goreNose` paves
 * the whole wedge, no thin strip of land between the kerbs), mown grass with a concrete nose and a kerb face round them;
 * their open end (the wide one) drops to the land over KERBED_FADE.
 */
export function kerbedIslands(
  net: Network,
  field: NetField,
  tiles: Tiles,
): void {
  const al = net.stage.al;
  const frame = (s: number) => {
    let i = 0;
    while (i < al.n - 2 && al.s[i + 1] < s) i++;
    const f = Math.min(
      1,
      Math.max(0, (s - al.s[i]) / Math.max(1e-6, al.s[i + 1] - al.s[i])),
    );
    const tx = al.tx[i] + (al.tx[i + 1] - al.tx[i]) * f;
    const tz = al.tz[i] + (al.tz[i + 1] - al.tz[i]) * f;
    const l = Math.hypot(tx, tz) || 1;
    return {
      x: al.x[i] + (al.x[i + 1] - al.x[i]) * f,
      z: al.z[i] + (al.z[i + 1] - al.z[i]) * f,
      // (right of travel)
      rx: -tz / l,
      rz: tx / l,
    };
  };
  // (the paving under the island: the highest surface there, else the land)
  const base = (x: number, z: number) =>
    field.top(x, z)?.h ?? field.ground(x, z);
  for (const il of net.kerbedIslands) {
    const st = il.stations;
    if (st.length < 2) continue;
    const s0 = st[0][0];
    const s1 = st[st.length - 1][0];
    const rows: { s: number; a: number; b: number }[] = [];
    for (let s = s0; s < s1; s += KERBED_STEP) {
      let k = 0;
      while (k < st.length - 2 && st[k + 1][0] < s) k++;
      const f = (s - st[k][0]) / Math.max(1e-6, st[k + 1][0] - st[k][0]);
      rows.push({
        s,
        a: st[k][1] + (st[k + 1][1] - st[k][1]) * f,
        b: st[k][2] + (st[k + 1][2] - st[k][2]) * f,
      });
    }
    rows.push({ s: s1, a: st[st.length - 1][1], b: st[st.length - 1][2] });
    // each row: its outline on the paving (side a, side b) and its top a kerb high over it (down to the land at the open
    // end), set in from the outline by the kerb's sloped face (the parkway's edge kerb, the drive video's small kerb)
    const rowsAt = rows.map((r) => {
      const fr = frame(r.s);
      const fade = Math.min(1, (r.s - s0) / KERBED_FADE);
      const inset = Math.min(KERBED_IN, Math.abs(r.b - r.a) / 2);
      const dir = Math.sign(r.b - r.a) || 1;
      const at = (t: number) => {
        const x = fr.x + fr.rx * t;
        const z = fr.z + fr.rz * t;
        const h = base(x, z);
        return { x, z, h, top: h + KERBED_H * fade };
      };
      return {
        foot: [at(r.a), at(r.b)],
        top: [
          at(r.a + dir * inset),
          at((r.a + r.b) / 2),
          at(r.b - dir * inset),
        ],
      };
    });
    const cx = rowsAt[0].top[1].x;
    const cz = rowsAt[0].top[1].z;
    const lawn = tiles.at('lawn', cx, cz);
    const conc = tiles.at('edgeKerb', cx, cz);
    // (wound facing up as the street medians are: by the turn in x, z)
    const tri = (
      acc: Acc,
      a: number,
      b: number,
      c: number,
      pa: { x: number; z: number },
      pb: { x: number; z: number },
      pc: { x: number; z: number },
    ) => {
      const cross =
        (pb.x - pa.x) * (pc.z - pa.z) - (pb.z - pa.z) * (pc.x - pa.x);
      if (cross < 0) acc.tri(a, b, c);
      else acc.tri(a, c, b);
    };
    for (let k = 0; k + 1 < rows.length; k++) {
      const isNose = rows[k + 1].s > s1 - il.nose;
      const acc = isNose ? conc : lawn;
      const tex = isNose ? 4 : TEX;
      const id = (p: { x: number; z: number; top: number }) =>
        acc.v(p.x, p.top, p.z, p.x / tex, p.z / tex, isNose ? 0.82 : 1);
      const p0 = rowsAt[k].top;
      const p1 = rowsAt[k + 1].top;
      const r0 = p0.map(id);
      const r1 = p1.map(id);
      for (const i of [...r0, ...r1]) acc.up.push(i);
      for (let c = 0; c < 2; c++) {
        tri(acc, r0[c], r1[c], r1[c + 1], p0[c], p1[c], p1[c + 1]);
        tri(acc, r0[c], r1[c + 1], r0[c + 1], p0[c], p1[c + 1], p0[c + 1]);
      }
    }
    // the kerb's sloped face: up side a to the nose and back down side b, from the outline's foot to the top's edge
    const ring = [
      ...rowsAt.map((r) => [r.foot[0], r.top[0]] as const),
      ...rowsAt.map((r) => [r.foot[1], r.top[2]] as const).reverse(),
    ];
    let prev: [number, number] | undefined;
    let run = 0;
    const turn = turnOf(ring.map(([f]) => [f.x, f.z] as const));
    for (let k = 0; k < ring.length; k++) {
      const [f, t] = ring[k];
      if (k > 0)
        run += Math.hypot(f.x - ring[k - 1][0].x, f.z - ring[k - 1][0].z);
      // (uv as the edge kerb's: 4 m a unit, the scan's grimy foot at the road)
      const lo = conc.v(f.x, f.h - 0.03, f.z, run / 4, 0, 0.85);
      const hi = conc.v(t.x, t.top, t.z, run / 4, 0.06, 0.95);
      if (prev) kerbFace(conc, turn, prev, [lo, hi]);
      prev = [lo, hi];
    }
  }
}

// --- bike lanes ---------------------------------------------------------------------------------------------------------

/** A protected bike lane: green, this wide, this far in from the kerb, a white line on its traffic side (m). */
const BIKE_GREEN: RGB = [0.3, 0.62, 0.36];
const BIKE_W = 1.8;
const BIKE_IN = 0.3;
const BIKE_LINE = 0.12;
/** Roadways beside a lane's centreline: within this reach (m), parallel to it (|cos|). */
const BIKE_REACH = 28;
const BIKE_COS = 0.92;
/** A roadway this close to the centreline carries the lane at its own kerb on the lane's side (m). */
const BIKE_CENTRED = 4;
/** ... and a service road's median: another roadway within this far past its foot (m). */
const BIKE_MEDIAN = 6;

/**
 * Protected bike lanes (`NetworkDef.bikeLanes`, NYC DOT lines on the street centrelines): on the lane's side of the line,
 * the outermost parallel kerbed roadway carries it - a boulevard's service road along its median edge (the side facing
 * the centreline), a plain street at its kerb on that side. Painted on the drawn stretch of that roadway only.
 */
export function bikeLanes(net: Network, tiles: Tiles): void {
  const near = new Map<number, Projection>();
  const other = new Map<number, Projection>();
  // another parallel kerbed roadway just past way w's foot on side sg (+1 left) at sample i
  const beside = (w: Way, i: number, sg: number): boolean => {
    const tx = w.al.tx[i];
    const tz = w.al.tz[i];
    const t = sg * ((sg > 0 ? w.sec.footL : w.sec.footR) + BIKE_MEDIAN);
    net.nearLines(
      w.al.x[i] + tz * t,
      w.al.z[i] - tx * t,
      BIKE_MEDIAN,
      other,
      (q) => q === w || q.stage || !!q.internal || q.tpl.kerbH <= 0,
    );
    for (const [qi, q] of other) {
      const o = net.ways[qi];
      if (Math.abs(o.al.tx[q.i] * tx + o.al.tz[q.i] * tz) >= BIKE_COS)
        return true;
    }
    return false;
  };
  for (const ln of net.bikeLanes) {
    const side = ln[0];
    const n = (ln.length - 1) / 2;
    // runs of [way, its side (+1 left / -1 right), s from, s to]
    const runs: [Way, number, number, number][] = [];
    for (let k = 0; k + 1 < n; k++) {
      const [ax, az, bx, bz] = [
        ln[1 + k * 2],
        ln[2 + k * 2],
        ln[3 + k * 2],
        ln[4 + k * 2],
      ];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      const ux = (bx - ax) / L;
      const uz = (bz - az) / L;
      // the lane's side of the line (travel along it: right = (-uz, ux), +Z south)
      const rx = -uz * side;
      const rz = ux * side;
      for (let d = 1; d < L; d += 2) {
        const cx = ax + ux * d;
        const cz = az + uz * d;
        net.nearLines(
          cx,
          cz,
          BIKE_REACH,
          near,
          (w) => w.stage || !!w.internal || w.tpl.kerbH <= 0,
        );
        let best: [Way, number, number] | undefined;
        let bestOff = -Infinity;
        for (const [wi, p] of near) {
          const w = net.ways[wi];
          if (p.s < w.cut0 + 1 || p.s > w.al.length - w.cut1 - 1) continue;
          const i = p.i;
          const tx = w.al.tx[i];
          const tz = w.al.tz[i];
          if (Math.abs(tx * ux + tz * uz) < BIKE_COS) continue;
          // the way's centre relative to the line, along the lane's side
          const off = (w.al.x[i] - cx) * rx + (w.al.z[i] - cz) * rz;
          if (off < -BIKE_CENTRED || off <= bestOff) continue;
          // the way's side carrying the lane: facing the line, or the lane's side for a centred street
          const lx = tz;
          const lz = -tx;
          let ws = Math.sign(rx * lx + rz * lz) || 1;
          // a boulevard's service road (another roadway beside it on one side only): its median side
          const l = beside(w, i, 1);
          const r = beside(w, i, -1);
          if (l !== r) ws = l ? 1 : -1;
          bestOff = off;
          best = [w, ws, p.s];
        }
        if (!best) continue;
        const [w, ws, s] = best;
        const r = runs[runs.length - 1];
        if (r && r[0] === w && r[1] === ws && Math.abs(s - r[3]) < 4) {
          r[2] = Math.min(r[2], s);
          r[3] = Math.max(r[3], s);
        } else runs.push([w, ws, s, s]);
      }
    }
    for (const [w, ws, s0, s1] of runs) {
      const pave = ws > 0 ? w.sec.paveL : w.sec.paveR;
      // (room for it and a travel lane: a one-way service road's pavement is both halves)
      if (w.sec.paveL + w.sec.paveR < BIKE_W + BIKE_IN + 3) continue;
      const a = Math.max(w.cut0 + 1, s0 - 1);
      const b = Math.min(w.al.length - w.cut1 - 1, s1 + 1);
      paintStrip(
        net,
        w,
        tiles,
        a,
        b,
        ws * (pave - BIKE_IN - BIKE_W / 2),
        BIKE_W,
        BIKE_GREEN,
      );
      paintStrip(
        net,
        w,
        tiles,
        a,
        b,
        ws * (pave - BIKE_IN - BIKE_W - BIKE_LINE / 2),
        BIKE_LINE,
        false,
      );
    }
  }
}

// --- parks --------------------------------------------------------------------------------------------------------------

/** A park path's lift over the drawn land (m: the 1 m terrain mesh between its vertices stays under it). */
const PATH_LIFT = 0.05;
/** A fountain basin: its rim (wall thickness, height over the land, water this far below the coping, the foundation
 * below the land) and the lobes of its quatrefoil outline (share of the radius) (m). */
const BASIN_WALL = 0.4;
const BASIN_H = 0.55;
const WATER_DOWN = 0.2;
const BASIN_FOOT = 0.3;
const BASIN_LOBE = 0.12;
const FOUNTAIN_STONE: RGB = [0.74, 0.7, 0.62];
const FOUNTAIN_WATER: RGB = [0.16, 0.22, 0.23];
/** The centrepiece: pedestal, bowl and finial (radius, top over the water, m). */
const TIERS: [r: number, top: number][] = [
  [0.7, 1.1],
  [1.8, 1.3],
  [0.3, 2.3],
];

/** A median's concrete pad above its land (`NetworkDef.medianPads`, convex outline, m). */
const PAD_LIFT = 0.05;
/** Texture repeat of an old footing's weathered cast concrete (m, the bridges' concrete). */
const PAD_OLD_TEX = 3;

/** A concrete pad in a median (`NetworkDef.medianPads`): a slab `rise` (a hand) over the land under it (a plane: it
 * follows the bed's fall), sides into the land. Returns its top. */
export function medianPad(
  field: NetField,
  pad: number[],
  tiles: Tiles,
  rise = PAD_LIFT,
): (x: number, z: number) => number {
  const n = pad.length / 2;
  if (n < 3) return () => -Infinity;
  const land = (x: number, z: number) =>
    field.ground(x, z) - field.meshSink(x, z);
  let cx = 0;
  let cz = 0;
  for (let k = 0; k < n; k++) {
    cx += pad[k * 2] / n;
    cz += pad[k * 2 + 1] / n;
  }
  // (a plane fitted to the land under it - the field's, not the sunk drawn terrain at the barriers - on a 0.5 m grid
  // between the centre and each edge: it follows the bed's fall)
  const A = [0, 0, 0, 0, 0, 0];
  const B = [0, 0, 0];
  for (let k = 0; k < n; k++) {
    const [ax, az] = [pad[k * 2], pad[k * 2 + 1]];
    const [bx, bz] = [pad[((k + 1) % n) * 2], pad[((k + 1) % n) * 2 + 1]];
    const m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5));
    for (let i = 0; i <= m; i++) {
      const ex = ax + ((bx - ax) * i) / m;
      const ez = az + ((bz - az) * i) / m;
      const r = Math.max(1, Math.ceil(Math.hypot(ex - cx, ez - cz) / 0.5));
      for (let j = 0; j <= r; j++) {
        const x = cx + ((ex - cx) * j) / r;
        const z = cz + ((ez - cz) * j) / r;
        // (the median's own land, not the carriageways' edges under its rim)
        if (field.occupied(x, z)) continue;
        const [u, v, h] = [x - cx, z - cz, field.ground(x, z)];
        A[0] += 1;
        A[1] += u;
        A[2] += v;
        A[3] += u * u;
        A[4] += u * v;
        A[5] += v * v;
        B[0] += h;
        B[1] += u * h;
        B[2] += v * h;
      }
    }
  }
  const plane = fitPlane(A, B);
  if (!plane) return () => -Infinity;
  const top = (x: number, z: number) =>
    plane[0] + plane[1] * (x - cx) + plane[2] * (z - cz) + rise;
  // (a footing standing proud of the land - an old pier's base, lidar - is weathered cast concrete, not paving slabs)
  const old = rise > 0.3;
  const tex = old ? PAD_OLD_TEX : SIDEWALK_TEX;
  const acc = tiles.at(old ? 'kerb' : 'sidewalk', cx, cz);
  // (its top a shade under fresh, its sides grimier down to a dark foot where the soil splashes)
  const cTop = old ? 0.88 : 1;
  const cUp = old ? 0.8 : 1;
  const cFoot = old ? 0.55 : 1;
  const uv = (x: number, z: number): [number, number] => [x / tex, z / tex];
  const c = acc.v(cx, top(cx, cz), cz, ...uv(cx, cz), cTop);
  for (let k = 0; k < n; k++) {
    const [ax, az] = [pad[k * 2], pad[k * 2 + 1]];
    const [bx, bz] = [pad[((k + 1) % n) * 2], pad[((k + 1) % n) * 2 + 1]];
    const a = acc.v(ax, top(ax, az), az, ...uv(ax, az), cTop);
    const b = acc.v(bx, top(bx, bz), bz, ...uv(bx, bz), cTop);
    // (facing up whichever way the map's outline turns)
    if ((ax - cx) * (bz - cz) - (az - cz) * (bx - cx) < 0)
      acc.idx.push(c, a, b);
    else acc.idx.push(c, b, a);
    // (the side faces away from the centre)
    const out =
      (bx - ax) * ((az + bz) / 2 - cz) - (bz - az) * ((ax + bx) / 2 - cx) > 0;
    // its side down into the land, every <= 1 m
    const L = Math.hypot(bx - ax, bz - az);
    const m = Math.max(1, Math.ceil(L));
    let prev: [number, number] | undefined;
    for (let i = 0; i <= m; i++) {
      const x = ax + ((bx - ax) * i) / m;
      const z = az + ((bz - az) * i) / m;
      const d = (L * i) / m / tex;
      const up = acc.v(x, top(x, z), z, d, 0, cUp);
      const dn = acc.v(
        x,
        land(x, z) - 0.2,
        z,
        d,
        (top(x, z) - land(x, z) + 0.2) / tex,
        cFoot,
      );
      if (prev) {
        if (out) acc.idx.push(prev[0], prev[1], dn, prev[0], dn, up);
        else acc.idx.push(prev[0], up, dn, prev[0], dn, prev[1]);
      }
      prev = [up, dn];
    }
  }
  return top;
}

/** Least squares plane h = a + b u + c v from its sums (A: n, Σu, Σv, Σu², Σuv, Σv²; B: Σh, Σuh, Σvh); undefined if flat-out. */
function fitPlane(
  A: number[],
  B: number[],
): [number, number, number] | undefined {
  const m = [
    [A[0], A[1], A[2]],
    [A[1], A[3], A[4]],
    [A[2], A[4], A[5]],
  ];
  const det = (q: number[][]) =>
    q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) -
    q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0]) +
    q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0]);
  const d = det(m);
  if (!(Math.abs(d) > 1e-9)) return undefined;
  const col = (k: number) =>
    det(m.map((r, i) => r.map((x, j) => (j === k ? B[i] : x))));
  return [col(0) / d, col(1) / d, col(2) / d];
}

/** The planting bed's lawn over its land, this far from a carriageway's median Jersey centre (m: in its upper face). */
const BED_TUCK = 0.05;
/** ... and this far over the land (m), a little under a pad's top within its outline. */
const BED_LIFT = 0.02;
const BED_UNDER_PAD = 0.2;

/**
 * A raised planting bed between the stage road and its other carriageway (`NetworkDef.medianBeds`): a lawn over the
 * field's raised land from one median Jersey to the other, so the 1 m terrain's step under the Jerseys never shows as
 * teeth along their backs.
 */
export function medianBed(
  net: Network,
  field: NetField,
  tiles: Tiles,
  pads: readonly (readonly [number[], (x: number, z: number) => number])[],
): void {
  const w = net.stage;
  const L = w.al.s[w.al.n - 1];
  const ACROSS = 0.5;
  let prev: number[] | undefined;
  let prevUnder: boolean[] = [];
  let acc: ReturnType<Tiles['at']> | undefined;
  for (let s = 0; s <= L; s += 1) {
    const fr = frameAt(w, s);
    if (!(net.medianBedRise(w, fr.i) > 0) || w.st[fr.i] !== ST_GROUND) {
      prev = undefined;
      continue;
    }
    const near = w.sec.paveL + barrierOff(w, 0, fr.i, fr.f) + BED_TUCK;
    // the far carriageway's pavement edge: where the land drops off the bed again
    let far = NaN;
    let last = field.ground(...lat(fr, near + 1));
    for (let t = near + 1.25; t < near + 20; t += 0.25) {
      const h = field.ground(...lat(fr, t));
      if (h < last - 0.3) {
        far = t - 0.125 - BARRIER_OFF - BED_TUCK;
        break;
      }
      last = h;
    }
    if (!(far > near + 1)) {
      prev = undefined;
      continue;
    }
    const m = Math.max(1, Math.ceil((far - near) / ACROSS));
    acc ??= tiles.at('lawn', fr.x, fr.z);
    const row: number[] = [];
    const under: boolean[] = [];
    for (let j = 0; j <= m; j++) {
      const t = near + ((far - near) * j) / m;
      const [x, z] = lat(fr, t);
      // (the Jersey's upper face holds the bed at its edges: the land just past it there)
      const tl = Math.min(Math.max(t, near + 0.25), far - 0.25);
      let y = field.ground(...lat(fr, tl)) + BED_LIFT;
      let u = false;
      for (const [pad, top] of pads)
        if (inPolygon(pad, x, z)) {
          y = Math.min(y, top(x, z) - BED_UNDER_PAD);
          u = true;
        }
      row.push(acc.v(x, y, z, x / 4, z / 4));
      under.push(u);
    }
    if (prev && prev.length === row.length) {
      for (let j = 0; j < m; j++)
        // (none under a pad: the lawn's polygon offset would draw it over the pad's top)
        if (!(prevUnder[j] && prevUnder[j + 1] && under[j] && under[j + 1]))
          acc.quad(prev[j], prev[j + 1], row[j], row[j + 1]);
    } else if (prev) {
      // (a row of another count: each new point to the nearest of the last row)
      for (let j = 0; j < m; j++) {
        const a = prev[Math.round((j * (prev.length - 1)) / m)];
        const b = prev[Math.round(((j + 1) * (prev.length - 1)) / m)];
        if (a === b) acc.tri(a, row[j], row[j + 1]);
        else acc.quad(a, b, row[j], row[j + 1]);
      }
    }
    prev = row;
    prevUnder = under;
  }
}

/** A small park (`NetworkDef.parks`): its footpaths paved on the drawn land, its fountains in stone. */
export function parkMesh(
  field: NetField,
  pk: NetPark,
  tiles: Tiles,
  parts: Parts,
): void {
  const land = (x: number, z: number) =>
    field.ground(x, z) - field.meshSink(x, z);
  const hw = pk.pathWidth / 2;
  for (const p of pk.paths) {
    const n = p.length / 2;
    if (n < 2) continue;
    const acc = tiles.at('sidewalk', p[0], p[1]);
    // points every <= 1 m, each with the mean normal of its segments
    const pts: [number, number][] = [];
    for (let k = 0; k + 1 < n; k++) {
      const [ax, az, bx, bz] = [
        p[k * 2],
        p[k * 2 + 1],
        p[k * 2 + 2],
        p[k * 2 + 3],
      ];
      const m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let i = 0; i < m; i++)
        pts.push([ax + ((bx - ax) * i) / m, az + ((bz - az) * i) / m]);
    }
    pts.push([p[n * 2 - 2], p[n * 2 - 1]]);
    let d = 0;
    let prev: [number, number] | undefined;
    for (let k = 0; k < pts.length; k++) {
      const [x, z] = pts[k];
      const [px, pz] = pts[Math.max(0, k - 1)];
      const [qx, qz] = pts[Math.min(pts.length - 1, k + 1)];
      const L = Math.hypot(qx - px, qz - pz) || 1;
      const ox = (-(qz - pz) / L) * hw;
      const oz = ((qx - px) / L) * hw;
      if (k) d += Math.hypot(x - pts[k - 1][0], z - pts[k - 1][1]);
      const a = acc.v(
        x - ox,
        land(x - ox, z - oz) + PATH_LIFT,
        z - oz,
        -hw / SIDEWALK_TEX,
        d / SIDEWALK_TEX,
      );
      const b = acc.v(
        x + ox,
        land(x + ox, z + oz) + PATH_LIFT,
        z + oz,
        hw / SIDEWALK_TEX,
        d / SIDEWALK_TEX,
      );
      // (left offset -> right: a then b; these rows face up in this order)
      if (prev) acc.idx.push(prev[0], prev[1], b, prev[0], b, a);
      prev = [a, b];
    }
  }
  for (const f of pk.fountains) fountain(f.x, f.z, f.r, land(f.x, f.z), parts);
}

/** A raised bed's stone edging: this thick (m), its top this far over the lawn (m). */
const BED_EDGE = 0.16;
const BED_EDGE_UP = 0.05;
/** ... its foot this far under the land (m), and its wall's thickness (m). */
const BED_FOOT = 0.15;
const BED_WALL = 0.25;
const BED_STONE: RGB = [0.66, 0.63, 0.58];
const BED_WALL_C: RGB = [0.3, 0.26, 0.22];
/** ... with village masonry, its rubble's colour. */
const BED_WALL_RUBBLE: RGB = [0.7, 0.66, 0.6];

/** A raised round flower bed (`NetworkDef.beds`): a lawn top in a stone edging, a higher dark wall along part of it. */
export function raisedBed(
  field: NetField,
  b: NonNullable<NetworkDef['beds']>[number],
  tiles: Tiles,
  parts: Parts,
  village: boolean,
): void {
  const land = (x: number, z: number) =>
    field.ground(x, z) - field.meshSink(x, z);
  const top = land(b.x, b.z) + b.h;
  const { stone } = parts.at(b.x, b.z);
  const { rubble } = parts.masonryAt(b.x, b.z);
  const N = 48;
  const at = (rad: number, a: number): [number, number] => [
    b.x + Math.cos(a) * rad,
    b.z + Math.sin(a) * rad,
  ];
  // the lawn: a fan inside the edging
  const lawn = tiles.at('lawn', b.x, b.z);
  const c = lawn.v(b.x, top, b.z, b.x / TEX, b.z / TEX);
  const ring: number[] = [];
  const ringXZ: [number, number][] = [];
  for (let k = 0; k < N; k++) {
    const [x, z] = at(b.r - BED_EDGE, (k / N) * Math.PI * 2);
    ring.push(lawn.v(x, top, z, x / TEX, z / TEX));
    ringXZ.push([x, z]);
  }
  for (let k = 0; k < N; k++) {
    const q = (k + 1) % N;
    const [ax, az] = ringXZ[k];
    const [bx, bz] = ringXZ[q];
    const cross = (ax - b.x) * (bz - b.z) - (az - b.z) * (bx - b.x);
    if (cross < 0) lawn.tri(c, ring[k], ring[q]);
    else lawn.tri(c, ring[q], ring[k]);
  }
  // the edging and the wall: two faces each way (the builders' meshes are one-sided) and a top
  const band = (
    from: number,
    to: number,
    rIn: number,
    rOut: number,
    y: number,
    col: RGB,
    into = stone,
  ) => {
    const n = Math.max(2, Math.ceil(((to - from) / (Math.PI * 2)) * N));
    const rows = (rad: number) => {
      const pts = [];
      for (let k = 0; k <= n; k++) {
        const [x, z] = at(rad, from + ((to - from) * k) / n);
        pts.push({ x, z, bot: land(x, z) - BED_FOOT, top: y });
      }
      return pts;
    };
    for (const rad of [rIn, rOut]) {
      const pts = rows(rad);
      into.wall(pts, col);
      into.wall([...pts].reverse(), col);
    }
    const lid = [rIn, rOut].map((rad) =>
      rows(rad).map((p) => [p.x, y, p.z] as [number, number, number]),
    );
    into.grid(lid, col);
    into.grid([...lid].reverse(), col);
  };
  band(0, Math.PI * 2, b.r - BED_EDGE, b.r, top + BED_EDGE_UP, BED_STONE);
  if (b.paving) bedPaving(field, b.paving, b.x, b.z, b.r, tiles);
  if (b.wall) {
    const deg = Math.PI / 180;
    band(
      b.wall.from * deg,
      b.wall.to * deg,
      b.r,
      b.r + BED_WALL,
      land(b.x, b.z) + b.wall.h,
      village ? BED_WALL_RUBBLE : BED_WALL_C,
      village ? rubble : stone,
    );
  }
}

/** A bed's paved yard: grid cells (m) and their lift over the land (m). */
const YARD_CELL = 0.2;
const YARD_LIFT = 0.04;

/** The paved yard round a raised bed: slabs on the land inside `poly`, up under the bed's edging. */
function bedPaving(
  field: NetField,
  poly: number[],
  cx: number,
  cz: number,
  r: number,
  tiles: Tiles,
): void {
  const xs = poly.filter((_, i) => i % 2 === 0);
  const zs = poly.filter((_, i) => i % 2 === 1);
  const x0 = Math.min(...xs);
  const z0 = Math.min(...zs);
  const nx = Math.ceil((Math.max(...xs) - x0) / YARD_CELL);
  const nz = Math.ceil((Math.max(...zs) - z0) / YARD_CELL);
  const acc = tiles.at('sidewalk', cx, cz);
  const ids = new Map<number, number>();
  const vert = (i: number, j: number) => {
    const key = j * (nx + 1) + i;
    let id = ids.get(key);
    if (id === undefined) {
      const x = x0 + i * YARD_CELL;
      const z = z0 + j * YARD_CELL;
      // (over the drawn terrain mesh, bilinear between its 1 m corners: on the land's own height it dipped under it)
      const y = meshHeight(field, x, z) + YARD_LIFT;
      id = acc.v(x, y, z, x / SIDEWALK_TEX, z / SIDEWALK_TEX);
      ids.set(key, id);
    }
    return id;
  };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * YARD_CELL;
      const z = z0 + (j + 0.5) * YARD_CELL;
      // (its inner edge hidden under the bed's raised edging)
      if (!inPolygon(poly, x, z) || Math.hypot(x - cx, z - cz) < r - 0.1)
        continue;
      const a = vert(i, j);
      const bq = vert(i + 1, j);
      const c = vert(i, j + 1);
      const d = vert(i + 1, j + 1);
      // (x right, z down the rows: these face up)
      acc.idx.push(a, c, bq, bq, c, d);
    }
}

/** A round stone fountain: a quatrefoil basin of radius r with its water, a tiered centrepiece. */
function fountain(
  cx: number,
  cz: number,
  r: number,
  g: number,
  parts: Parts,
): void {
  const { stone, conc } = parts.at(cx, cz);
  const N = 64;
  const ring = (rad: (a: number) => number, y: number) => {
    const out: [number, number, number][] = [];
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * Math.PI * 2;
      out.push([cx + Math.cos(a) * rad(a), y, cz + Math.sin(a) * rad(a)]);
    }
    return out;
  };
  // (both faces: the builders' meshes are one-sided)
  const sheet = (b: Builder, rows: [number, number, number][][], c: RGB) => {
    b.grid(rows, c);
    b.grid([...rows].reverse(), c);
  };
  const tube = (
    b: Builder,
    rad: (a: number) => number,
    bot: number,
    top: number,
    c: RGB,
  ) => {
    const pts = ring(rad, 0).map(([x, , z]) => ({ x, z, bot, top }));
    b.wall(pts, c);
    b.wall([...pts].reverse(), c);
  };
  const outer = (a: number) =>
    r * (1 - BASIN_LOBE + BASIN_LOBE * Math.abs(Math.cos(2 * a)));
  const inner = (a: number) => outer(a) - BASIN_WALL;
  const top = g + BASIN_H;
  const water = top - WATER_DOWN;
  tube(stone, outer, g - BASIN_FOOT, top, FOUNTAIN_STONE);
  tube(stone, inner, water - 0.05, top, FOUNTAIN_STONE);
  sheet(stone, [ring(inner, top), ring(outer, top)], FOUNTAIN_STONE);
  sheet(conc, [ring(() => 0.01, water), ring(inner, water)], FOUNTAIN_WATER);
  // the centrepiece: pedestal, a shallow bowl with its lip, the finial
  let base = water;
  for (const [tr, tt] of TIERS) {
    const y = water + tt;
    tube(stone, () => tr, base - 0.05, y, FOUNTAIN_STONE);
    sheet(stone, [ring(() => 0.01, y), ring(() => tr, y)], FOUNTAIN_STONE);
    base = y - (tr > 1 ? 0.2 : 0);
  }
}
