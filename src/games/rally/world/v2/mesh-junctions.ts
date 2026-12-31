/** The network mesh's junctions: islands, plaza surfaces, junction and channel surfaces. */
import { ShapeUtils, Vector2 } from 'three';
import { texLength } from '../road-mesh';
import { type RoadTexture } from '../../maps/shared/types';
import { inPolygon, polygonDistance } from './alignment';
import { type NetField, PLAZA_UNDER } from './field';
import {
  DECK_DEPTH,
  type Junction,
  type NetChannel,
  type Network,
  type Plaza,
  type Way,
} from './network';
import { portalLine, streetMouth } from './mesh-tunnels';
import {
  Acc,
  CONC,
  CUT_EDGE_FILL,
  CUT_FAR,
  type MatId,
  PORTAL_BAND,
  Parts,
  SIDEWALK_TEX,
  TEX,
  Tiles,
  PLAZA_KERB,
} from './mesh-base';
import { barrierFoot } from './mesh-street-space';
import { plazaPaint } from './mesh-paint';
import { pavedMat, sideTexture } from './mesh-ways';
import {
  type JunctionTracks,
  TRACK_CELL,
  TRACK_CELL_FREE,
  type TrackPoint,
} from './junction-tracks';
import { junctionOf, SURFACINGS } from './props';
import type { WornEdges } from './worn-edges';

// --- junctions ---------------------------------------------------------------------------------------------------------

/** Triangulate a flat outline and split the triangles until no edge is longer than `max` m. */

/**
 * A survey plaza (`NetworkDef.plazas`): one paved surface over its area on the plaza's height field (none over the open
 * cut below), its islands / sidewalks raised by PLAZA_KERB with a kerb face round them.
 */
/** A raised plaza island narrower than this on average (2 area / perimeter, m) or smaller (m²) is a clip sliver. */
const ISLAND_MIN_W = 1.2;
const ISLAND_MIN_AREA = 10;
/** An island's top keeps to its own level within this (m): no part of it follows the paving down a drop. */
const ISLAND_STEP = 1;
/** ... within this distance of the open cut (m); further away a long island follows the paving's slope. */
const ISLAND_NEAR_CUT = 4;
/** An island kerb face's step along its edge (m). */
export const KERB_STEP = 0.75;

/**
 * The plaza's raised islands drawn: the planimetric layers overlap (an island and the sidewalk over it, the same
 * polygon twice) and leave clip slivers, so the largest go first, a piece mostly inside one already kept is dropped
 * (two coplanar tops fight) and slivers are dropped.
 */
function raisedIslands(pl: Plaza): Plaza['islands'] {
  const size = (p: number[]) => {
    let a = 0;
    let l = 0;
    for (let k = 0, n = p.length; k < n; k += 2) {
      const q = (k + 2) % n;
      a += p[k] * p[q + 1] - p[q] * p[k + 1];
      l += Math.hypot(p[q] - p[k], p[q + 1] - p[k + 1]);
    }
    return { a: Math.abs(a) / 2, w: l ? Math.abs(a) / l : 0 };
  };
  const all = pl.islands
    .filter((il) => il.kind !== 'painted' && il.pts.length >= 6)
    .map((il) => ({ il, ...size(il.pts) }))
    .filter((c) => c.a >= ISLAND_MIN_AREA && c.w >= ISLAND_MIN_W)
    .sort((a, b) => b.a - a.a);
  const kept: Plaza['islands'] = [];
  for (const { il } of all) {
    const n = il.pts.length / 2;
    const covered = kept.some((o) => {
      let k = 0;
      for (let i = 0; i < il.pts.length; i += 2)
        if (
          inPolygon(o.pts, il.pts[i], il.pts[i + 1]) ||
          polygonDistance(o.pts, il.pts[i], il.pts[i + 1]) < 0.3
        )
          k++;
      return k > n / 2;
    });
    if (!covered) kept.push(il);
  }
  return kept;
}

/** How far (x, z) lies inside the open cut below a plaza (m, < 0 on the paving side): wall lines and portal line. */
export function cutMargin(
  net: Network,
  field: NetField,
  x: number,
  z: number,
): number {
  const line = streetMouth(net, x, z) ?? portalLine(net, x, z);
  const lat = field.cutLateral(x, z, !!line);
  if (lat === -Infinity) {
    // (over the bore past its portal line: the true distance to that line too - a flat -CUT_FAR put the clip on the
    // inner vertex of every grid edge across it, the paving's edge in 1 m steps past the headwall fence, Queens Blvd
    // west hall portal)
    if (!line) return -CUT_FAR;
    const along =
      -((x - line.x) * line.tx + (z - line.z) * line.tz) * line.inward;
    if (along < 0) return Math.max(along, -CUT_FAR);
    // (just behind it, where the field's nearest sample is still the bore's: inside the walls a metre on into the cut)
    if (
      along < PORTAL_BAND &&
      field.cutLateral(
        x - line.tx * line.inward * PORTAL_BAND,
        z - line.tz * line.inward * PORTAL_BAND,
        true,
      ) > 0
    )
      return along;
    return -CUT_FAR;
  }
  // (away from a portal the wall lines alone: their true distance on the paving side too - a flat -CUT_FAR there put
  // the clip on the inner vertex of every grid edge across the line, the paving's edge in 1 m teeth over the coping,
  // Austin St 7 140 m)
  if (!line) return lat;
  const along =
    -((x - line.x) * line.tx + (z - line.z) * line.tz) * line.inward;
  // (outside both, the nearer of the two: past the wall lines over the bore just behind the portal line the line is
  // the edge - the wall line's distance there put the clip 0.5 m out over the cut, teeth past the headwall fence,
  // Queens Blvd west hall portal)
  return lat < 0 && along < 0 ? Math.max(lat, along) : Math.min(lat, along);
}

/** A paving triangle steeper than 60 degrees and over PAVE_STEP_MAX m tall hangs between two levels - a corner took
 * the road down in the cut or under a deck, the others the street level - and would stand as a wall: none drawn. */
const PAVE_STEP_MAX = 1;

export function hanging(
  pts: [number, number][],
  hs: (number | undefined)[],
  a: number,
  b: number,
  c: number,
): boolean {
  const ha = hs[a];
  const hb = hs[b];
  const hc = hs[c];
  if (ha === undefined || hb === undefined || hc === undefined) return false;
  if (Math.max(ha, hb, hc) - Math.min(ha, hb, hc) <= PAVE_STEP_MAX)
    return false;
  // (steeper than 60 degrees: its normal under half way up)
  const ux = pts[b][0] - pts[a][0];
  const uy = hb - ha;
  const uz = pts[b][1] - pts[a][1];
  const vx = pts[c][0] - pts[a][0];
  const vy = hc - ha;
  const vz = pts[c][1] - pts[a][1];
  const ny = uz * vx - ux * vz;
  return (
    Math.abs(ny) < 0.5 * Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx)
  );
}

/** A cut edge vertex takes the height between its edge's two ends only within this of each other (m): past it the
 * outside end is down in the trench and the paving would hang into it - the inside end's height. */
const CLIP_STEP_MAX = 1;

/**
 * The paving side (margin < 0) of triangle t, cut along margin 0 by linear interpolation: one triangle or two. A new
 * vertex takes the height between its edge's two ends (the inside one's own, or the outside one's where it has none).
 */
export function clipToCut(
  acc: Acc,
  pts: [number, number][],
  hs: (number | undefined)[],
  cm: number[],
  t: number[],
  ids: number[],
  rise: number,
  tex: number,
  up: boolean,
): void {
  const poly: number[] = [];
  for (let e = 0; e < 3; e++) {
    const a = t[e];
    const b = t[(e + 1) % 3];
    if (cm[a] <= 0) {
      if (ids[a] < 0) return;
      poly.push(ids[a]);
    }
    if (cm[a] <= 0 !== cm[b] <= 0) {
      const f = cm[a] / (cm[a] - cm[b]);
      const x = pts[a][0] + (pts[b][0] - pts[a][0]) * f;
      const z = pts[a][1] + (pts[b][1] - pts[a][1]) * f;
      const ha = hs[a];
      const hb = hs[b];
      const h =
        ha !== undefined &&
        hb !== undefined &&
        Math.abs(hb - ha) <= CLIP_STEP_MAX
          ? ha + (hb - ha) * f
          : cm[a] <= 0
            ? ha
            : hb;
      if (h === undefined) return;
      const id = acc.v(x, h + rise, z, x / tex, z / tex);
      if (up) acc.up.push(id);
      poly.push(id);
    }
  }
  if (poly.length < 3) return;
  // (the outline keeps the triangle's own winding: the same test as the caller's on its first three corners)
  const X = (v: number) => acc.pos[v * 3];
  const Z = (v: number) => acc.pos[v * 3 + 2];
  const Y = (v: number) => acc.pos[v * 3 + 1];
  const order = (p: number, q: number, r: number) => {
    // (and none of its pieces hanging between two levels either)
    if (
      hanging(
        [
          [X(p), Z(p)],
          [X(q), Z(q)],
          [X(r), Z(r)],
        ],
        [Y(p), Y(q), Y(r)],
        0,
        1,
        2,
      )
    )
      return;
    const cross = (X(q) - X(p)) * (Z(r) - Z(p)) - (Z(q) - Z(p)) * (X(r) - X(p));
    if (cross < 0) acc.tri(p, q, r);
    else acc.tri(p, r, q);
  };
  order(poly[0], poly[1], poly[2]);
  if (poly.length === 4) order(poly[0], poly[2], poly[3]);
}

export function plazaSurface(
  net: Network,
  field: NetField,
  pl: Plaza,
  tiles: Tiles,
): void {
  const cx = (pl.minX + pl.maxX) / 2;
  const cz = (pl.minZ + pl.maxZ) / 2;
  // an island also stands where the plaza leaves the land to the roads (a median strip in a verge beside them), on
  // that land, or on a street's pavement where the survey's median divides its roadways (Queens Blvd's raised
  // medians between the main lanes and the service roads) - never on a road down in the trench
  // (on the highest paving under it at the plaza's level - the plaza, a street running onto it, a road through it - so
  // no asphalt stands up through the island's top)
  const islandH = (x: number, z: number) => {
    // (an outline point just past the paved area: the plaza's rim there, not the land beyond - teeth up the bank)
    const base =
      field.plazaDrawn(x, z, 0) ??
      field.streetOnPlaza(x, z) ??
      field.plazaNear(x, z);
    const ref = base ?? field.ground(x, z);
    const road = field.top(x, z, ref + 0.5)?.h;
    let h: number | undefined;
    for (const v of [base, road])
      if (v !== undefined && Math.abs(v - ref) < 1)
        h = Math.max(h ?? -Infinity, v);
    if (h !== undefined) return h;
    return field.onPaving(x, z, 0.3) ? undefined : field.ground(x, z);
  };
  const fill = (
    poly: number[],
    mat: MatId,
    rise: number,
    tex: number,
    height: (x: number, z: number) => number | undefined = (x, z) =>
      field.plazaHeight(x, z),
    holes: number[][] = [],
    up = false,
    under: number[][] = [],
    cut?: (x: number, z: number) => number,
    edgeFill = CUT_EDGE_FILL,
  ) => {
    const acc = tiles.at(mat, cx, cz);
    const { pts, tris } = triangulate(poly, 1.5, holes);
    // (under the end of a street running onto it the plaza stays just below that street's pavement)
    const hs = pts.map(([x, z]) => {
      const h = height(x, z);
      return h === undefined ? h : field.underStreet(x, z, h);
    });
    // (clipped to the open cut's edge: a vertex just outside it without a height of its own takes the plaza's nearest)
    const cm = cut ? pts.map(([x, z]) => cut(x, z)) : undefined;
    if (cm)
      for (let k = 0; k < pts.length; k++)
        if (hs[k] === undefined && cm[k] < 0 && cm[k] > -edgeFill)
          hs[k] = field.plazaNear(pts[k][0], pts[k][1]);
    const ids = pts.map(([x, z], k) =>
      hs[k] === undefined
        ? -1
        : acc.v(x, (hs[k] as number) + rise, z, x / tex, z / tex),
    );
    if (up) for (const i of ids) if (i >= 0) acc.up.push(i);
    for (const [a, b, c] of tris) {
      // (one across the cut's edge is clipped first, its corner down in the cut left out - a whole triangle dropped
      // as hanging left 1.5 m teeth along the headwall fence, Queens Blvd west hall portal; the pieces are checked)
      if (cm && (cm[a] > 0 || cm[b] > 0 || cm[c] > 0)) {
        clipToCut(acc, pts, hs, cm, [a, b, c], ids, rise, tex, up);
        continue;
      }
      if (hanging(pts, hs, a, b, c)) continue;
      if (ids[a] < 0 || ids[b] < 0 || ids[c] < 0) continue;
      const [ax, az] = pts[a];
      const [bx, bz] = pts[b];
      const [qx, qz] = pts[c];
      // (only a triangle wholly on the island: one reaching past its outline would leave a gap in the paving)
      const on = (u: number[], x: number, z: number) =>
        inPolygon(u, x, z) || polygonDistance(u, x, z) < 0.05;
      if (under.some((u) => on(u, ax, az) && on(u, bx, bz) && on(u, qx, qz)))
        continue;
      const cross = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
      if (cross < 0) acc.tri(ids[a], ids[b], ids[c]);
      else acc.tri(ids[a], ids[c], ids[b]);
    }
  };
  // (the raised islands are holes in the paving: nothing lies under their tops to show through at a distance)
  const holes: number[][] = [];
  const inside = (p: number[], q: number[]) => {
    for (let k = 0; k < p.length; k += 2)
      if (inPolygon(q, p[k], p[k + 1])) return true;
    return false;
  };
  // (none under a carriageway's own barrier: the survey's median there is the parkway's, asphalt to the barrier foot)
  const raised = raisedIslands(pl).filter((il) => {
    for (let k = 0; k < il.pts.length; k += 2) {
      const [x, z] = [il.pts[k], il.pts[k + 1]];
      if (barrierFoot(net, x, z, islandH(x, z)) !== undefined) return false;
    }
    return true;
  });
  for (const il of raised) {
    let ok = true;
    for (let k = 0; k < il.pts.length && ok; k += 2)
      if (
        !inPolygon(pl.area, il.pts[k], il.pts[k + 1]) ||
        polygonDistance(pl.area, il.pts[k], il.pts[k + 1]) < 0.05
      )
        ok = false;
    if (ok && holes.every((h) => !inside(il.pts, h) && !inside(h, il.pts)))
      holes.push(il.pts);
  }
  fill(
    pl.area,
    'junction',
    0,
    TEX,
    (x, z) => field.plazaDrawn(x, z, PLAZA_UNDER),
    holes,
    true,
    // (and none under an island that could not be a hole - one on the plaza's edge)
    raised.filter((il) => !holes.includes(il.pts)).map((il) => il.pts),
    // (its edge over the trench: straight along the portal line and the wall lines, not the field's 1 m cells)
    (x, z) => cutMargin(net, field, x, z),
    // (and a vertex on its outline just past the field's cells: the plaza's nearest)
    Infinity,
  );
  const kerb = tiles.at('kerb', cx, cz);
  for (const il of raised) {
    // (one level per island: where the paving under it drops away - an island over a tunnel portal, the ramp down in
    // its cut beside the slab - the top ends rather than draping down into the cut)
    const m = il.pts.length / 2;
    const at: number[] = [];
    for (let k = 0; k < m; k++) {
      const h = islandH(il.pts[k * 2], il.pts[k * 2 + 1]);
      if (h !== undefined) at.push(h);
    }
    at.sort((a, b) => a - b);
    const ref = at[at.length >> 1];
    // (clipped to the open cut's edge like the paving: an island never hangs out over the road down in the cut)
    const cut = (x: number, z: number) => cutMargin(net, field, x, z);
    // (a long island follows the paving's slope; only near the cut its top keeps the one level)
    const topH = (x: number, z: number) => {
      const h = islandH(x, z);
      return h === undefined ||
        (Math.abs(h - ref) > ISLAND_STEP && cut(x, z) > -ISLAND_NEAR_CUT)
        ? undefined
        : h;
    };
    fill(
      il.pts,
      il.kind === 'planted' ? 'lawn' : 'island',
      PLAZA_KERB + 0.01,
      SIDEWALK_TEX,
      topH,
      [],
      true,
      [],
      cut,
      // (over the bore behind the opening too: its edge the portal line, no bites out of it - Austin St)
      Infinity,
    );
    // the kerb face: along each edge in short steps on the top's own heights (no teeth where the top's fill bends
    // between the outline's corners), its foot down under the paving beside it
    const foot = (x: number, z: number, h: number) => {
      const p = field.plazaDrawn(x, z, PLAZA_UNDER);
      const pave = Math.min(p ?? h, field.underStreet(x, z, h));
      return Math.min(h, pave) - 0.05;
    };
    let area = 0;
    for (let k = 0; k < m; k++) {
      const q = (k + 1) % m;
      area +=
        il.pts[k * 2] * il.pts[q * 2 + 1] - il.pts[q * 2] * il.pts[k * 2 + 1];
    }
    const ccw = area > 0;
    for (let k = 0; k < m; k++) {
      const [ax, az] = [il.pts[k * 2], il.pts[k * 2 + 1]];
      const q = (k + 1) % m;
      const [bx, bz] = [il.pts[q * 2], il.pts[q * 2 + 1]];
      const L = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(L / KERB_STEP));
      // (the face (a, b, up) turns to the edge's left seen from above: outward on a clockwise outline in x, z)
      const out = !ccw;
      let prev: [number, number] | undefined;
      for (let e = 0; e <= n; e++) {
        const x = ax + ((bx - ax) * e) / n;
        const z = az + ((bz - az) * e) / n;
        const h = cut(x, z) > 0 ? undefined : topH(x, z);
        if (h === undefined) {
          prev = undefined;
          continue;
        }
        const u = e / n;
        const lo = kerb.v(x, foot(x, z, h), z, u, 0, 0.9);
        const hi = kerb.v(x, h + PLAZA_KERB, z, u, 0.15, 0.95);
        if (prev) {
          const [p0, p1] = prev;
          // (one face, turned out of the island: two windings on shared corners would cancel its normals)
          if (out) kerb.idx.push(p0, lo, hi, p0, hi, p1);
          else kerb.idx.push(p0, hi, lo, p0, p1, hi);
        }
        prev = [lo, hi];
      }
    }
  }
  plazaPaint(field, pl, tiles);
}

/** The ground may bend this much under a long edge of a draped pad (m); the paving lies 3 cm over it. */
const PAD_BEND = 0.01;

/**
 * Which edges of a pad draped on the ground stay as short as the ways' columns (`triangulate`'s `needs`): on its outline
 * (it meets the ways in the same points), in a worn edge's band, and where the ground bends under them. The flat middle
 * takes edges twice as long.
 */
function drapedPad(
  field: NetField,
  j: Junction,
  poly: number[],
  worn: WornEdges | undefined,
): (a: [number, number], b: [number, number]) => boolean {
  const height = ([x, z]: [number, number]) => field.junctionHeight(j, x, z);
  return (a, b) => {
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 2 * TRACK_CELL) return true;
    const at = (f: number): [number, number] => [
      a[0] + (b[0] - a[0]) * f,
      a[1] + (b[1] - a[1]) * f,
    ];
    const mid = at(0.5);
    if (polygonDistance(poly, mid[0], mid[1]) < 0.01) return true;
    if (worn && [a, mid, b].some(([x, z]) => worn.band(j, x, z))) return true;
    const from = height(a);
    const rise = height(b) - from;
    return [0.25, 0.5, 0.75].some(
      (f) => Math.abs(height(at(f)) - from - rise * f) > PAD_BEND,
    );
  };
}

export function triangulate(
  poly: number[],
  max: number,
  holes: number[][] = [],
  /** An edge over `max` is split only where this says it must be (default: every one). */
  needs?: (a: [number, number], b: [number, number]) => boolean,
): { pts: [number, number][]; tris: number[][] } {
  const ring = (p: number[]) => {
    const r: Vector2[] = [];
    for (let k = 0; k < p.length; k += 2) r.push(new Vector2(p[k], p[k + 1]));
    return r;
  };
  const contour = ring(poly);
  const hs = holes.map(ring);
  const faces = ShapeUtils.triangulateShape(contour, hs);
  const pts: [number, number][] = [contour, ...hs].flatMap((r) =>
    r.map((v): [number, number] => [v.x, v.y]),
  );
  const key = new Map<string, number>();
  const mid = (a: number, b: number) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    let m = key.get(k);
    if (m === undefined) {
      m = pts.length;
      pts.push([(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2]);
      key.set(k, m);
    }
    return m;
  };
  // (an edge is split by its own length alone: the triangles on both sides of it share its middle point, so no crack
  // opens there on a curved surface)
  const len = (p: number, q: number) =>
    Math.hypot(pts[p][0] - pts[q][0], pts[p][1] - pts[q][1]);
  // (asked once an edge: both its triangles see it, round after round)
  const asked = new Map<string, boolean>();
  const must = (p: number, q: number) => {
    if (!needs) return true;
    const k = p < q ? `${p},${q}` : `${q},${p}`;
    let v = asked.get(k);
    if (v === undefined) asked.set(k, (v = needs(pts[p], pts[q])));
    return v;
  };
  let tris = faces.map((f) => [...f]);
  for (let round = 0; round < 5; round++) {
    let split = false;
    const out: number[][] = [];
    for (const t of tris) {
      const long = t.map((p, k) => {
        const q = t[(k + 1) % 3];
        return len(p, q) > max && must(p, q);
      });
      const n = long.filter(Boolean).length;
      if (!n) {
        out.push(t);
        continue;
      }
      split = true;
      // (turned so that a -> b is split; with two, b -> c as well)
      const k = n === 2 ? (long.indexOf(false) + 1) % 3 : long.indexOf(true);
      const [a, b, c] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]];
      const ab = mid(a, b);
      if (n === 1) {
        out.push([a, ab, c], [ab, b, c]);
        continue;
      }
      const bc = mid(b, c);
      if (n === 2) {
        out.push([ab, b, bc]);
        if (len(a, bc) < len(ab, c)) out.push([a, ab, bc], [a, bc, c]);
        else out.push([a, ab, c], [ab, bc, c]);
        continue;
      }
      const ca = mid(c, a);
      out.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
    }
    tris = out;
    if (!split) break;
  }
  return { pts, tris };
}

/** A junction pad's corners on a plaza's paving, where the pad reaches past the plaza's edge, lie this far under it (m). */
const PLAZA_PAD_SINK = 0.03;

/** Whether the driven ground lies well under the triangle `tri` (corner heights `ys`) somewhere in it: drawn, it
 * would stand on top of the road there. */
function overGround(
  field: NetField,
  tri: [number, number][],
  ys: number[],
): boolean {
  const mx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
  const mz = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
  const my = (ys[0] + ys[1] + ys[2]) / 3;
  return [-1, 0, 1, 2].some((k) => {
    const f = k < 0 ? 0 : 0.8;
    const [x, z] = tri[Math.max(0, k)];
    const y = my + (ys[Math.max(0, k)] - my) * f;
    const top = field.top(mx + (x - mx) * f, mz + (z - mz) * f, y);
    return !!top && y - top.h > 0.04;
  });
}

/** A corner's sidewalk whose middle lies on a car park (`pavedLots`): the lot opens there. */
function cornerOnLot(field: NetField, poly: number[]): boolean {
  let x = 0;
  let z = 0;
  for (let k = 0; k < poly.length; k += 2) {
    x += poly[k];
    z += poly[k + 1];
  }
  return field.onLot((x * 2) / poly.length, (z * 2) / poly.length);
}

/** A corner's sidewalk that lies on the survey's roadbed all along. */
function cornerInStreet(field: NetField, poly: number[]): boolean {
  for (let k = 0; k < poly.length; k += 2)
    if (!field.roadbed(poly[k], poly[k + 1])) return false;
  return true;
}

/** The slope from a sidewalk corner's back edge down onto the survey's sidewalk behind it: its reach and step along (m). */
const APRON_OUT = 0.9;
const APRON_STEP = 0.6;
/** ... for a drop up to this much (m), its foot this much under the sidewalk it lands on. */
const APRON_DROP = 0.25;
const APRON_FOOT = 0.01;

/**
 * Behind a sidewalk corner, where the survey's sidewalk carries on (`NetField.underDrawn`, a little lower): sloping
 * down onto it from the corner's edge a-b, no step across the sidewalk.
 */
function cornerApron(
  field: NetField,
  acc: Acc,
  top: (x: number, z: number) => number,
  [ax, az]: [number, number],
  [bx, bz]: [number, number],
  cx: number,
  cz: number,
): void {
  const l = Math.hypot(bx - ax, bz - az);
  if (l < 0.3) return;
  // (out from the junction's middle)
  let [ox, oz] = [(bz - az) / l, (ax - bx) / l];
  if (ox * ((ax + bx) / 2 - cx) + oz * ((az + bz) / 2 - cz) < 0)
    [ox, oz] = [-ox, -oz];
  const n = Math.max(1, Math.round(l / APRON_STEP));
  let prev: [number, number] | undefined;
  for (let k = 0; k <= n; k++) {
    const x = ax + ((bx - ax) * k) / n;
    const z = az + ((bz - az) * k) / n;
    const [px, pz] = [x + ox * APRON_OUT, z + oz * APRON_OUT];
    const h = top(x, z);
    // (at its ends the foot can reach onto the street's own sidewalk: just under that)
    const t = field.top(px, pz, h + 1);
    const g =
      t && t.surface !== 'grass' ? Math.min(h, t.h) : field.underDrawn(px, pz);
    if (
      g === undefined ||
      field.roadbed(px, pz) ||
      h - g > APRON_DROP ||
      h < g
    ) {
      prev = undefined;
      continue;
    }
    const v = (vx: number, vh: number, vz: number) =>
      acc.v(vx, vh, vz, vx / SIDEWALK_TEX, vz / SIDEWALK_TEX);
    const row: [number, number] = [v(x, h, z), v(px, g - APRON_FOOT, pz)];
    if (prev) {
      const up = (bx - ax) * oz - (bz - az) * ox < 0;
      if (up) acc.quad(prev[0], prev[1], row[0], row[1]);
      else acc.quad(prev[1], prev[0], row[1], row[0]);
    }
    prev = row;
  }
}

/** How far off a corner's outline the middle of the sidewalk that ends on it can lie (m). */
const CORNER_ON = 0.15;

/** The sidewalk corner a way's strip ends on, its middle at (x, z): one that is drawn (`junctionSurface`). */
export function cornerAt(
  field: NetField,
  w: Way,
  x: number,
  z: number,
): boolean {
  return field.net.junctions.some(
    (j) =>
      x > j.minX - 1 &&
      x < j.maxX + 1 &&
      z > j.minZ - 1 &&
      z < j.maxZ + 1 &&
      j.arms.some((a) => a.way === w) &&
      j.corners.some(
        (c) =>
          polygonDistance(c.poly, x, z) < CORNER_ON &&
          !cornerInStreet(field, c.poly),
      ),
  );
}

export function junctionSurface(
  field: NetField,
  j: Junction,
  tiles: Tiles,
  parts: Parts,
  /** A stage mouth's junction asphalt (`mouthTexture`), or the side ways' own tile (`sideJunctionTexture`). */
  mouth?: RoadTexture,
  /** A stage mouth's stage road tile (`mouthTextures`): the pad is its material at full junction weight. */
  stageTex?: RoadTexture,
  /** Its roads' wheel tracks run through it (`junction-tracks.ts`, `NetworkDef.wornJunctions`). */
  tracks?: JunctionTracks,
): void {
  if (j.poly.length < 6) return;
  const cx = (j.minX + j.maxX) / 2;
  const cz = (j.minZ + j.maxZ) / 2;
  let bridged = false;
  const fill = (
    poly: number[],
    mat: MatId,
    rise: number,
    tex: number,
    down = false,
    jw?: number,
    along?: (x: number, z: number) => TrackPoint,
    /** Its own height, `rise` in it (a sidewalk corner, `NetField.cornerHeight`). */
    top?: (x: number, z: number) => number,
  ) => {
    const acc = tiles.at(mat, cx, cz);
    // (a tile with painted edge lines has no dusty band: they would come out as dashes round the corners)
    const worn =
      jw === undefined || (stageTex && SURFACINGS[stageTex].lines)
        ? undefined
        : field.net.worn;
    // (draped on the ground: as fine as the ways' own columns, so the two meet in the same points; as fine for a worn
    // edge's band, `WornEdges.band`)
    const { pts, tris } = triangulate(
      poly,
      field.net.drape || worn ? TRACK_CELL : along ? TRACK_CELL_FREE : 2.5,
      [],
      field.net.drape && !top && !down && rise === 0
        ? drapedPad(field, j, poly, worn)
        : undefined,
    );
    const hs = pts.map(([x, z]) =>
      top ? top(x, z) - rise : field.junctionHeight(j, x, z),
    );
    const ids = pts.map(([x, z], k) => {
      const h = hs[k];
      // a road more than a storey below the junction: this junction spans it (a street grid over a trench) -
      // unless a tunnel slab already carries it
      if (
        !down &&
        rise === 0 &&
        field.top(x, z, h - 3) &&
        field.slabAt(x, z) === undefined &&
        // (nor a deck's structure: a skewed bridge's end under the junction - Myrtle Ave at 82nd Ave)
        !field.net.overDeck(x, z)
      )
        bridged = true;
      const edge = worn?.band(j, x, z);
      if (edge) {
        // (a worn edge: the stage tile's own dusty rim along it, fading into the junction asphalt)
        const v = acc.v(x, h + rise, z, edge.d / WORN_ROAD_W, edge.s / tex);
        acc.jw[v] = jw! * edge.clean;
        return v;
      }
      const p = along?.(x, z);
      const v = acc.v(x, h + rise, z, p ? p.u : x / tex, (p ? p.s : z) / tex);
      if (p) acc.jw[v] = p.jw;
      else if (jw !== undefined) acc.jw[v] = jw;
      return v;
    });
    // (is the plaza's paving drawn there: not past the open cut's edge, where it is clipped away, `plazaSurface`)
    const onPlaza = (x: number, z: number) =>
      field.plazaDrawn(x, z, 0) !== undefined &&
      !(cutMargin(field.net, field, x, z) > 0);
    // (a corner of a pad triangle on the plaza's edge: just under the plaza's paving)
    const sunk = new Map<number, number>();
    const under = (k: number) => {
      let v = sunk.get(k);
      if (v === undefined) {
        const [x, z] = pts[k];
        v = acc.v(x, hs[k] + rise - PLAZA_PAD_SINK, z, x / tex, z / tex);
        if (jw !== undefined) acc.jw[v] = jw;
        sunk.set(k, v);
      }
      return v;
    };
    for (const [a, b, c] of tris) {
      if (hanging(pts, hs, a, b, c)) continue;
      // face up (down for a soffit)
      const [ax, az] = pts[a];
      const [bx, bz] = pts[b];
      const [qx, qz] = pts[c];
      // (none on a plaza's paving: the plaza is drawn there, a pad over it fights it from afar; one reaching past the
      // plaza's edge stays, else a gap is left beside it)
      let [ia, ib, ic] = [ids[a], ids[b], ids[c]];
      if (
        !down &&
        field.plazaDrawn((ax + bx + qx) / 3, (az + bz + qz) / 3, 0) !==
          undefined
      ) {
        const on = [a, b, c].map((k) => onPlaza(pts[k][0], pts[k][1]));
        if (on.every(Boolean)) continue;
        // (nor where it would stand on top of a road)
        const ys = [a, b, c].map(
          (k, n) => hs[k] + rise - (on[n] ? PLAZA_PAD_SINK : 0),
        );
        if (overGround(field, [pts[a], pts[b], pts[c]], ys)) continue;
        [ia, ib, ic] = [a, b, c].map((k, n) => (on[n] ? under(k) : ids[k]));
      }
      const cross = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
      if (cross < 0 !== down) acc.tri(ia, ib, ic);
      else acc.tri(ia, ic, ib);
    }
    return acc;
  };
  // (a stage mouth: the stage road's material wholly its junction asphalt, sampled by world XZ exactly as the stage
  // ribbon samples it where it blends into the mouth - one surface, no seam along the stage edge; a v1 side road
  // junction: the tile by world XZ)
  if (j.mouth && mouth && stageTex)
    fill(j.poly, `roadj:${stageTex}>${mouth}`, 0, texLength(mouth), false, 1);
  else if (mouth && tracks)
    fill(
      j.poly,
      `roadj:${mouth}>${junctionOf(mouth) as RoadTexture}`,
      0,
      texLength(mouth),
      false,
      undefined,
      (x, z) =>
        tracks.at(
          x,
          z,
          (a) => sideTexture(a.way, a.atEnd ? a.way.al.length : 0),
          mouth,
        ),
    );
  else if (mouth) fill(j.poly, `road:${mouth}`, 0, texLength(mouth));
  else {
    // (one surface per junction: its highest-class road's asphalt)
    let top = j.arms[0]?.way;
    for (const a of j.arms)
      if (a.way.tpl.rank > (top?.tpl.rank ?? -1)) top = a.way;
    // (its paving at its end on the junction, `props.ts`)
    let end = 0;
    for (const a of j.arms) if (a.way === top && a.atEnd) end = top.al.length;
    const own = top ? pavedMat(top, end) : 'asphalt';
    // (a junction at the stage road's run-on takes the street asphalt: the parkway tile reads flat over a whole box)
    fill(
      j.poly,
      own === 'asphalt' || top?.stageLook
        ? 'junction'
        : own === 'motorway'
          ? 'junctionMw'
          : 'junctionHw',
      0,
      TEX,
    );
  }
  if (bridged) {
    fill(j.poly, 'kerb', -DECK_DEPTH, TEX, true);
    const p = parts.at(cx, cz);
    const pts: { x: number; z: number; bot: number; top: number }[] = [];
    const m = j.poly.length / 2;
    for (let k = 0; k <= m; k++) {
      const x = j.poly[(k % m) * 2];
      const z = j.poly[(k % m) * 2 + 1];
      const h = field.junctionHeight(j, x, z);
      pts.push({ x, z, bot: h - DECK_DEPTH, top: h + 0.02 });
    }
    p.conc.wall(pts, CONC);
  }
  for (const c of j.corners) {
    // (a corner reaching onto a plaza's paving: the plaza's surveyed islands stand there, a corner would overlap
    // them or stand loose on the plaza)
    let onPlaza = false;
    for (let k = 0; k < c.poly.length && !onPlaza; k += 2)
      onPlaza = field.plazaDrawn(c.poly[k], c.poly[k + 1], 0) !== undefined;
    if (onPlaza || cornerOnLot(field, c.poly)) continue;
    // (one wholly out on the survey's roadbed: the street runs on there, as the streets' own sidewalks do not stand in
    // it, `wayEdges` - Union Tpke along the parkway wall, 7 170 m)
    if (cornerInStreet(field, c.poly)) continue;
    const top = (x: number, z: number) => field.cornerHeight(j, c, x, z);
    const acc = fill(
      c.poly,
      'sidewalk',
      c.rise,
      SIDEWALK_TEX,
      false,
      undefined,
      undefined,
      field.net.levelCorners ? top : undefined,
    );
    // kerb face along the junction side
    const kerb = tiles.at('kerb', cx, cz);
    const n = c.kerbN;
    const m = c.poly.length / 2;
    // (which way the outline turns: each face wound to look out of the sidewalk - two windings on shared corners cancel
    // its normals, a black kerb)
    let turn = 0;
    for (let i = 0, q = m - 1; i < m; q = i++)
      turn +=
        c.poly[q * 2] * c.poly[i * 2 + 1] - c.poly[i * 2] * c.poly[q * 2 + 1];
    for (let k = 0; k + 1 < n; k++) {
      const [ax, az] = [c.poly[k * 2], c.poly[k * 2 + 1]];
      const [bx, bz] = [c.poly[k * 2 + 2], c.poly[k * 2 + 3]];
      const ha = field.junctionHeight(j, ax, az);
      const hb = field.junctionHeight(j, bx, bz);
      const a0 = kerb.v(ax, ha - 0.02, az, 0, 0, 0.9);
      const a1 = kerb.v(ax, top(ax, az), az, 0, 0.15, 0.95);
      const b0 = kerb.v(bx, hb - 0.02, bz, 1, 0, 0.9);
      const b1 = kerb.v(bx, top(bx, bz), bz, 1, 0.15, 0.95);
      if (turn > 0) kerb.idx.push(a0, b1, b0, a0, a1, b1);
      else kerb.idx.push(a0, b0, b1, a0, b1, a1);
    }
    // outer edge drops
    for (let k = n - 1; k < m; k++) {
      const p = k;
      const q = (k + 1) % m;
      if (q === 0) break;
      const [ax, az] = [c.poly[p * 2], c.poly[p * 2 + 1]];
      const [bx, bz] = [c.poly[q * 2], c.poly[q * 2 + 1]];
      const ha = top(ax, az);
      const hb = top(bx, bz);
      const a0 = acc.v(ax, ha, az, 0, 0, 0.7);
      const a1 = acc.v(ax, ha - 0.3, az, 0, 0.1, 0.6);
      const b0 = acc.v(bx, hb, bz, 1, 0, 0.7);
      const b1 = acc.v(bx, hb - 0.3, bz, 1, 0.1, 0.6);
      // (row 0 is the top here)
      if (turn > 0) acc.idx.push(a0, b0, b1, a0, b1, a1);
      else acc.idx.push(a0, b1, b0, a0, a1, b1);
      if (field.net.levelCorners)
        cornerApron(field, acc, top, [ax, az], [bx, bz], cx, cz);
    }
  }
}

/** The width of road the tile's dusty rim is laid for along a mouth's worn edge (m): its rim comes about half a metre in. */
const WORN_ROAD_W = 10;

/** A planted island's soil lies this far under its kerb stones' top (m). */
const ISLAND_SOIL = 0.03;
/** A channel's fill dips this far under the pavements round it at its rim (m): no two pavings in one plane there. */
const CHANNEL_DIP = 0.03;
/**
 * A channel's paving, islands and beds are split into edges of CHANNEL_CELL m. With `NetworkDef.leanIslands` only where
 * the level bends: an edge over it whose middle lies more than CHANNEL_BEND m off the straight line, or any edge over
 * CHANNEL_SPAN m (all nearly flat: split evenly they cost Glasbach 4 000 triangles).
 */
const CHANNEL_CELL = 2.5;
const CHANNEL_BEND = 0.01;
const CHANNEL_SPAN = 5;

/**
 * A space lanes enclose (`Network.channels`, roads 2.5 step 3): its fill paved in the asphalt of the road beside it,
 * level with the pavements' edges from the gap's rim inwards and dipping under them outside it; its islands raised a
 * kerb's height with a kerb face all round - concrete, or kerb stones round a planted bed (`Channel.islands` bed).
 */
export function channelSurface(
  field: NetField,
  c: NetChannel,
  tiles: Tiles,
  lean: boolean,
): void {
  const cx = (c.minX + c.maxX) / 2;
  const cz = (c.minZ + c.maxZ) / 2;
  const tile = c.way && sideTexture(c.way, c.way.al.length / 2);
  const mat: MatId = tile
    ? `road:${tile}`
    : c.way && pavedMat(c.way, c.way.al.length / 2) !== 'asphalt'
      ? 'junctionHw'
      : 'junction';
  const tex = tile ? texLength(tile) : TEX;
  // (rise: per point index of the triangulation - its outline's points first, then each hole's, then the split points)
  const slab = (
    poly: number[],
    m: MatId,
    rise: (k: number) => number,
    ts: number,
    max: number,
    holes: number[][] = [],
  ) => {
    const acc = tiles.at(m, cx, cz);
    const level = (x: number, z: number) => field.channelLevel(c, x, z);
    const bends = (a: [number, number], b: [number, number]) => {
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > CHANNEL_SPAN) return true;
      const mid = level((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      const line = (level(a[0], a[1]) + level(b[0], b[1])) / 2;
      return Math.abs(mid - line) > CHANNEL_BEND;
    };
    const { pts, tris } = triangulate(
      poly,
      max,
      holes,
      lean ? bends : undefined,
    );
    const ids = pts.map(([x, z], k) =>
      acc.v(x, field.channelLevel(c, x, z) + rise(k), z, x / ts, z / ts),
    );
    for (const [a, b, q] of tris) {
      const [ax, az] = pts[a];
      const [bx, bz] = pts[b];
      const [qx, qz] = pts[q];
      const cross = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
      if (cross < 0) acc.tri(ids[a], ids[b], ids[q]);
      else acc.tri(ids[a], ids[q], ids[b]);
    }
  };
  for (const ring of c.gap) slab(ring, mat, () => 0, tex, CHANNEL_CELL);
  // (the strip from the gap's rim out under the pavements: level at the gap, dipped at the far side)
  for (const ring of c.fill) {
    const holes = c.gap.filter((g) => inPolygon(ring, g[0], g[1]));
    const n = ring.length / 2;
    slab(ring, mat, (k) => (k < n ? -CHANNEL_DIP : 0), tex, Infinity, holes);
  }
  const kerb = tiles.at('kerb', cx, cz);
  for (const il of c.islands) {
    // (a small island: concrete all over; a big one: its kerb stones round a planted bed, the soil just under their top)
    if (il.bed) {
      // (lean: the rim is the kerb stones' top, one mesh fewer)
      const rim = lean ? 'kerb' : 'island';
      slab(il.outline, rim, () => c.kerbH, SIDEWALK_TEX, Infinity, [il.bed]);
      slab(il.bed, 'lawn', () => c.kerbH - ISLAND_SOIL, TEX, CHANNEL_CELL);
    } else
      slab(il.outline, 'island', () => c.kerbH, SIDEWALK_TEX, CHANNEL_CELL);
    const o = il.outline;
    const n = o.length / 2;
    // (which way the outline turns: each face wound to look out of the island - two windings on shared corners would
    // cancel its normals)
    let turn = 0;
    for (let i = 0, j = n - 1; i < n; j = i++)
      turn += o[j * 2] * o[i * 2 + 1] - o[i * 2] * o[j * 2 + 1];
    let u = 0;
    for (let k = 0; k < n; k++) {
      const [ax, az] = [o[k * 2], o[k * 2 + 1]];
      const [bx, bz] = [o[((k + 1) % n) * 2], o[((k + 1) % n) * 2 + 1]];
      const ha = field.channelLevel(c, ax, az);
      const hb = field.channelLevel(c, bx, bz);
      const l = Math.hypot(bx - ax, bz - az);
      const a0 = kerb.v(ax, ha - 0.05, az, u, 0, 0.9);
      const a1 = kerb.v(ax, ha + c.kerbH, az, u, 0.15, 0.95);
      const b0 = kerb.v(bx, hb - 0.05, bz, u + l, 0, 0.9);
      const b1 = kerb.v(bx, hb + c.kerbH, bz, u + l, 0.15, 0.95);
      u += l;
      if (turn > 0) kerb.idx.push(a0, b1, b0, a0, a1, b1);
      else kerb.idx.push(a0, b0, b1, a0, b1, a1);
    }
  }
}
