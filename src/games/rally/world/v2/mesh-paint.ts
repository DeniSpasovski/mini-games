/**
 * The network mesh's paint: way and stage lines, lane lines, arrows, crossings, plaza paint, painted medians and gores.
 */
import { newPathQuery } from '../real-data';
import { mouthBlendAt } from '../road-mesh';
import {
  type LinePaint,
  type LineSet,
  LINE_SETS,
  type RoadProps,
  SURFACINGS,
  type SurfacingId,
} from './props';
import { type RoadTexture } from '../../maps/shared/types';
import { type RGB } from '../bridge-mesh';
import { type World } from '../world';
import { inPolygon, type Projection } from './alignment';
import { type NetField, PLAZA_UNDER } from './field';
import {
  type Junction,
  hostCut,
  type Network,
  type Plaza,
  runsOf,
  scaleAt,
  ST_DECK,
  type Way,
  worldT,
} from './network';
import { SHADER_LINES, stageLineTable } from './stage-line-shader';
import {
  FAR_ROW_MAX,
  FAR_ROW_PLAN,
  FAR_ROW_RISE,
  type Frame,
  MERGE_LINE_GAP,
  PAINT_LIFT,
  Tiles,
  farFromStage,
  frameAt,
  lat,
  PIT_LIFT,
  PIT_MIN,
} from './mesh-base';
import { deckSpan } from './mesh-barriers';

// --- paint ----------------------------------------------------------------------------------------------------------------

const WHITE = 0.92;
/** Faded, dirty parkway yellow (drive videos), times the paint tile. */
const YELLOW: RGB = [0.8, 0.64, 0.3];
/** NYC bus lane red, faded (2024 aerial), times the paint tile. */
const BUS_RED: RGB = [0.62, 0.26, 0.22];
/** Paint tile repeat along a line (m; `road_paint`). */
const PAINT_TILE = 4;

/**
 * A way's own paint height `own` carried onto a plaza: the plaza's paving, where the way runs at its level (NaN else -
 * a road down in the trench or in the hall under it has no paint up there).
 */
function paintOnPlaza(
  field: NetField,
  x: number,
  z: number,
  own: number,
): number {
  let p = field.plazaPaving(x, z);
  // (where a street runs on over the plaza, on that street's pavement)
  const st = p === undefined ? undefined : field.streetOnPlaza(x, z);
  if (p !== undefined && st !== undefined && st > p) p = st;
  return p === undefined || Math.abs(p - own) > PLAZA_PAINT_GRADE ? NaN : p;
}
const PLAZA_PAINT_GRADE = 0.6;
/** Plaza paint off the plaza's own field: on a road within this of the plaza's level (m; the trench is far deeper). */
const PLAZA_PAINT_DROP = 2;
/** A paint quad's largest height step between its corners (m): past it the paving steps under it, no quad there. */
const PAINT_STEP_MAX = 0.4;

export function paintStrip(
  net: Network,
  w: Way,
  tiles: Tiles,
  sFrom: number,
  sTo: number,
  t: number,
  width: number,
  yellow: boolean | RGB,
  hidden?: (x: number, z: number, h: number) => boolean,
  plaza?: NetField,
): void {
  if (sTo - sFrom < 0.3) return;
  // (on a survey plaza: on its paving, none over its open cut)
  const H = (fr: Frame, t: number, x: number, z: number) =>
    plaza
      ? paintOnPlaza(plaza, x, z, net.surfaceAt(w, fr.i, fr.f, t))
      : net.surfaceAt(w, fr.i, fr.f, t);
  const tint = yellow === true ? YELLOW : yellow || undefined;
  const n = Math.max(1, Math.ceil((sTo - sFrom) / 2));
  const fr0 = frameAt(w, sFrom);
  const acc = tiles.at('paint', fr0.x, fr0.z);
  // row points first (x, h, z, v per edge), their vertices only for the rows drawn
  const pts: number[][] = [];
  const gaps = new Set<number>();
  const hs: number[][] = [];
  for (let k = 0; k <= n; k++) {
    const fr = frameAt(w, sFrom + ((sTo - sFrom) * k) / n);
    const r: number[] = [];
    const rh: number[] = [];
    hs.push(rh);
    for (const dt of [-width / 2, width / 2]) {
      const [x, z] = lat(fr, t + dt);
      const h0 = H(fr, t + dt, x, z);
      rh.push(h0);
      if (Number.isNaN(h0)) gaps.add(k);
      r.push(x, (Number.isNaN(h0) ? 0 : h0) + PAINT_LIFT, z, fr.s / PAINT_TILE);
    }
    pts.push(r);
  }
  const drawn = (k: number) => {
    if (gaps.has(k) || gaps.has(k + 1)) return false;
    // (no strip standing up where the paving under it steps: a kerb, a slab edge)
    const [a0, a1] = hs[k];
    const [b0, b1] = hs[k + 1];
    if (
      Math.max(Math.abs(a0 - b0), Math.abs(a1 - b1), Math.abs(a0 - a1)) >
      PAINT_STEP_MAX
    )
      return false;
    if (hidden) {
      const fr = frameAt(w, sFrom + ((sTo - sFrom) * (k + 0.5)) / n);
      const [x, z] = lat(fr, t);
      if (hidden(x, z, H(fr, t, x, z))) return false;
    }
    return true;
  };
  const segs = Array.from({ length: n }, (_, k) => drawn(k));
  // past STAGE_NEAR (`thinRows`): one quad over rows that lie on the straight line between its ends
  const kept: number[] = [0];
  // (each row past STAGE_NEAR: a long strip can pass the stage road between its ends)
  const far = pts.map((r) => !plaza && farFromStage(net, r[0], r[2]));
  for (let a = 0; a < n;) {
    let c = a + 1;
    if (far[a] && segs[a])
      for (let e = a + 2; e <= n; e++) {
        if (
          !segs[e - 1] ||
          !far[e - 1] ||
          !far[e] ||
          (e - a) * ((sTo - sFrom) / n) > FAR_ROW_MAX
        )
          break;
        let ok = true;
        for (let m = a + 1; m < e && ok; m++) {
          const f = (m - a) / (e - a);
          for (let q = 0; q < 8 && ok; q += 4) {
            const [ax, ay, az] = pts[a].slice(q, q + 3);
            const [ex, ey, ez] = pts[e].slice(q, q + 3);
            const [mx, my, mz] = pts[m].slice(q, q + 3);
            ok =
              Math.hypot(ax + (ex - ax) * f - mx, az + (ez - az) * f - mz) <=
                FAR_ROW_PLAN &&
              Math.abs(ay + (ey - ay) * f - my) <= FAR_ROW_RISE;
          }
        }
        if (!ok) break;
        c = e;
      }
    kept.push(c);
    a = c;
  }
  const rows = new Map<number, number[]>();
  const rowAt = (k: number) => {
    let r = rows.get(k);
    if (!r) {
      const p = pts[k];
      r = [0, 4].map((q) => {
        const v = acc.v(p[q], p[q + 1], p[q + 2], q ? 1 : 0, p[q + 3], WHITE);
        if (tint) acc.col.splice(v * 3, 3, ...tint);
        return v;
      });
      rows.set(k, r);
    }
    return r;
  };
  for (let i = 0; i + 1 < kept.length; i++) {
    const [k, e] = [kept[i], kept[i + 1]];
    if (e === k + 1 && !segs[k]) continue;
    const r0 = rowAt(k);
    const r1 = rowAt(e);
    acc.quad(r0[0], r0[1], r1[0], r1[1]);
  }
}

export function wayPaint(
  net: Network,
  field: NetField,
  w: Way,
  tiles: Tiles,
): void {
  if (w.tpl.pave === 'terrain' || net.wornLines.bare.includes(w.id)) return;
  const L = w.al.length;
  wayLines(
    net,
    field,
    w,
    tiles,
    w.cut0 + (w.cut0 > 0 ? 1.5 : 0),
    L - w.cut1 - (w.cut1 > 0 ? 1.5 : 0),
  );
  // cut back to a survey plaza's rim: its lines run on over the plaza's paving to its own junctions (the survey has the
  // lanes painted through)
  if (!w.plazaCut || w.plazaLined) return;
  const [p0, p1] = w.plazaCut;
  const a0 = p0 + (p0 > 0 ? 1.5 : 0);
  const b1 = L - p1 - (p1 > 0 ? 1.5 : 0);
  if (w.cut0 >= L) {
    wayLines(net, field, w, tiles, a0, b1, true);
    return;
  }
  if (w.cut0 > p0) wayLines(net, field, w, tiles, a0, w.cut0, true);
  if (w.cut1 > p1) wayLines(net, field, w, tiles, L - w.cut1, b1, true);
}

/** The map's old lines on the paving (`NetworkDef.wornLines`), in the worn paint: a band along each, a row a metre. */
export function wornLines(net: Network, field: NetField, tiles: Tiles): void {
  for (const line of net.wornLines.lines) {
    const pts: [number, number][] = [];
    for (let i = 1; i + 1 < line.length; i += 2) {
      const [x, z] = [line[i], line[i + 1]];
      const [px, pz] = pts[pts.length - 1] ?? [x, z];
      const n = Math.max(1, Math.ceil(Math.hypot(x - px, z - pz)));
      for (let k = pts.length ? 1 : n; k <= n; k++)
        pts.push([px + ((x - px) * k) / n, pz + ((z - pz) * k) / n]);
    }
    const acc = tiles.at('paint', pts[0][0], pts[0][1]);
    let v = 0;
    let prev: [number, number] | undefined;
    pts.forEach(([x, z], k) => {
      const [ax, az] = pts[Math.max(0, k - 1)];
      const [bx, bz] = pts[Math.min(pts.length - 1, k + 1)];
      const d = Math.hypot(bx - ax, bz - az) || 1;
      const nx = ((bz - az) / d) * (line[0] / 2);
      const nz = (-(bx - ax) / d) * (line[0] / 2);
      if (k) v += Math.hypot(x - ax, z - az);
      const at = [-1, 1].map((sd) => [x + nx * sd, z + nz * sd]);
      const hs = at.map(([px, pz]) => field.top(px, pz)?.h);
      // (none off the paving)
      if (hs.includes(undefined)) {
        prev = undefined;
        return;
      }
      const ids = at.map(([px, pz], u) =>
        acc.v(px, hs[u]! + PAINT_LIFT, pz, u, v / PAINT_TILE, WHITE),
      ) as [number, number];
      if (prev) acc.idx.push(prev[0], ids[0], ids[1], prev[0], ids[1], prev[1]);
      prev = ids;
    });
  }
}

/** The map's own lines on way `w` (`PaintEdits.dashed`). */
export function dashedLines(net: Network, w: Way, tiles: Tiles): void {
  for (const d of net.paintEdits.dashed ?? []) {
    if (d.way !== w.id) continue;
    // (in the one mesh of the way's own lines, `Tiles.pinned`)
    const home = frameAt(w, w.cut0);
    const into = tiles.pinned(home.x, home.z);
    for (let a = d.from; a < d.to; a += d.every)
      paintStrip(net, w, into, a, Math.min(d.to, a + d.dash), d.t, 0.12, false);
  }
}

/** White lines traced on the aerial (`PaintEdits.traced`), on the lanes or else the paved gap under them. */
export function aerialLines(net: Network, field: NetField, tiles: Tiles): void {
  const surf = (x: number, z: number) =>
    field.top(x, z)?.h ??
    field
      .gapSkins()
      .find((s) => s.has(x, z))
      ?.height(x, z);
  for (const p of net.paintEdits.traced ?? [])
    for (let k = 0; k + 3 < p.length; k += 2)
      paintLine(tiles, surf, p[k], p[k + 1], p[k + 2], p[k + 3], 0.12, false);
}

/** Points on a corner's line at most this far apart (m), and its width. */
const CORNER_STEP = 0.6;
const CORNER_W = 0.13;

/** The edge lines round a junction's corners, from one arm's to the next one's (`Template.cornerLines`). */
export function cornerLines(field: NetField, j: Junction, tiles: Tiles): void {
  if (j.mouth || !j.arms.some((a) => a.way.tpl.cornerLines)) return;
  const n = j.poly.length / 2;
  const at = (k: number): [number, number] => {
    const q = (((k % n) + n) % n) * 2;
    return [j.poly[q], j.poly[q + 1]];
  };
  const nearest = ([x, z]: [number, number]) => {
    let best = 0;
    for (let k = 1; k < n; k++) {
      const [ax, az] = at(k);
      const [bx, bz] = at(best);
      if (Math.hypot(ax - x, az - z) < Math.hypot(bx - x, bz - z)) best = k;
    }
    return best;
  };
  /** Where an arm's paving and its line end at the junction, on its left (1) or right (-1) going out. */
  const side = (a: Junction['arms'][number], out: 1 | -1) => {
    const w = a.way;
    const fr = frameAt(w, a.atEnd ? w.al.length - w.cut1 : w.cut0);
    const sg = a.atEnd ? -out : out;
    const line = w.sec.paint.find((p) => !p.dash && p.t * sg > 0.5);
    if (!line) return undefined;
    const edge =
      (sg > 0 ? w.sec.paveL : w.sec.paveR) *
      scaleAt(w, fr.i, fr.f, sg > 0 ? 0 : 1);
    const [x, z] = lat(fr, sg * edge);
    // (its own line stops 1.5 m short of the junction, `wayPaint`)
    const into = a.atEnd ? -1.5 : 1.5;
    const [lx, lz] = lat(fr, line.t);
    return {
      corner: [x, z] as [number, number],
      from: [lx + fr.tx * into, lz + fr.tz * into] as [number, number],
      inset: edge - Math.abs(line.t),
    };
  };
  const angle = (a: Junction['arms'][number]) => Math.atan2(a.dz, a.dx);
  const arms = [...j.arms].sort((a, b) => angle(a) - angle(b));
  arms.forEach((a, i) => {
    const b = arms[(i + 1) % arms.length];
    // (left of an arm going out is (dz, -dx): the corner towards the next arm round is on its right)
    const p = side(a, -1);
    const q = side(b, 1);
    if (!p || !q || a === b) return;
    const [k0, k1] = [nearest(p.corner), nearest(q.corner)];
    /** The outline's points from the one corner to the other, one way round or the other. */
    const run = (step: 1 | -1) => {
      const steps = ((((k1 - k0) * step) % n) + n) % n;
      return Array.from({ length: steps + 1 }, (_, q) => at(k0 + q * step));
    };
    const length = (pts: [number, number][]) =>
      pts.reduce(
        (l, [x, z], k) =>
          k ? l + Math.hypot(x - pts[k - 1][0], z - pts[k - 1][1]) : 0,
        0,
      );
    const [r0, r1] = [run(1), run(-1)];
    const edge = length(r0) < length(r1) ? r0 : r1;
    const total = length(edge) || 1;
    // The line: the paving's edge moved in, from the one arm's inset to the other's.
    const mid = [j.nodes[0].x, j.nodes[0].z];
    const line: [number, number][] = [p.from];
    let s = 0;
    edge.forEach(([x, z], k) => {
      const [ax, az] = edge[Math.max(0, k - 1)];
      const [bx, bz] = edge[Math.min(edge.length - 1, k + 1)];
      s += k ? Math.hypot(x - ax, z - az) : 0;
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 1e-6) return;
      const inset = p.inset + ((q.inset - p.inset) * s) / total;
      const [nx, nz] = [(bz - az) / l, -(bx - ax) / l];
      const sg = (mid[0] - x) * nx + (mid[1] - z) * nz > 0 ? 1 : -1;
      line.push([x + nx * inset * sg, z + nz * inset * sg]);
    });
    line.push(q.from);
    paintBand(field, j, line, tiles);
  });
}

/** A white band along a line over a junction's paving. */
function paintBand(
  field: NetField,
  j: Junction,
  line: [number, number][],
  tiles: Tiles,
): void {
  const pts: [number, number][] = [line[0]];
  for (const [x, z] of line.slice(1)) {
    const [px, pz] = pts[pts.length - 1];
    const l = Math.hypot(x - px, z - pz);
    if (l < 0.05) continue;
    const n = Math.ceil(l / CORNER_STEP);
    for (let k = 1; k <= n; k++)
      pts.push([px + ((x - px) * k) / n, pz + ((z - pz) * k) / n]);
  }
  const acc = tiles.at('paint', j.nodes[0].x, j.nodes[0].z);
  let v = 0;
  let prev: [number, number] | undefined;
  pts.forEach(([x, z], k) => {
    const [ax, az] = pts[Math.max(0, k - 1)];
    const [bx, bz] = pts[Math.min(pts.length - 1, k + 1)];
    const d = Math.hypot(bx - ax, bz - az) || 1;
    const nx = ((bz - az) / d) * (CORNER_W / 2);
    const nz = (-(bx - ax) / d) * (CORNER_W / 2);
    if (k) v += Math.hypot(x - ax, z - az);
    const ids = [-1, 1].map((sd, u) => {
      const [qx, qz] = [x + nx * sd, z + nz * sd];
      const h = field.junctionHeight(j, qx, qz);
      return acc.v(qx, h + PAINT_LIFT, qz, u, v / PAINT_TILE, WHITE);
    }) as [number, number];
    if (prev) acc.idx.push(prev[0], ids[0], ids[1], prev[0], ids[1], prev[1]);
    prev = ids;
  });
}

/** An island's line lies this far out from its kerb (m) and is this wide. */
const RING_OUT = 0.1;
const RING_W = 0.14;

/** White lines round the islands of the channels the map names (`PaintEdits.ringed`), on the paving beside the kerb. */
export function islandRings(net: Network, field: NetField, tiles: Tiles): void {
  for (const c of net.channels) {
    const named = net.paintEdits.ringed?.some(
      ([x, z]) => Math.hypot(c.cx - x, c.cz - z) < 10,
    );
    if (!named) continue;
    for (const il of c.islands) {
      const o = il.outline;
      const n = o.length / 2;
      let turn = 0;
      for (let i = 0, j = n - 1; i < n; j = i++)
        turn += o[j * 2] * o[i * 2 + 1] - o[i * 2] * o[j * 2 + 1];
      const out = turn > 0 ? 1 : -1;
      const acc = tiles.at('paint', c.cx, c.cz);
      let u = 0;
      let prev: { ids: number[]; p: number[][] } | undefined;
      // (once round and back to the first point)
      for (let k = 0; k <= n; k++) {
        const at = (q: number) => [o[(q % n) * 2], o[(q % n) * 2 + 1]];
        const [x, z] = at(k);
        const [ax, az] = at(k + n - 1);
        const [bx, bz] = at(k + 1);
        // (the outward normal of the two edges meeting here)
        const l = Math.hypot(bx - ax, bz - az) || 1;
        const nx = (out * (bz - az)) / l;
        const nz = (out * -(bx - ax)) / l;
        if (k) u += Math.hypot(x - ax, z - az);
        const p = [RING_OUT - RING_W / 2, RING_OUT + RING_W / 2].map((d) => [
          x + nx * d,
          z + nz * d,
        ]);
        const ids = p.map(([px, pz], side) => {
          const top = field.top(px, pz);
          const h =
            top && !field.channelAt(px, pz)?.island
              ? top.h
              : field.channelLevel(c, px, pz);
          return acc.v(px, h + PAINT_LIFT, pz, side, u / PAINT_TILE, WHITE);
        });
        if (prev) {
          // (wound to face up whichever way the outline runs)
          const [a0, a1] = prev.p;
          const [b0, b1] = p;
          const up = (q: number[], r: number[]) =>
            (q[1] - a0[1]) * (r[0] - a0[0]) - (q[0] - a0[0]) * (r[1] - a0[1]) >
            0;
          const [i0, i1] = prev.ids;
          if (up(b0, b1)) acc.idx.push(i0, ids[0], ids[1]);
          else acc.idx.push(i0, ids[1], ids[0]);
          if (up(b1, a1)) acc.idx.push(i0, ids[1], i1);
          else acc.idx.push(i0, i1, ids[1]);
        }
        prev = { ids, p };
      }
    }
  }
}

/** Classes whose deck ends carry a strip-seal expansion joint across the pavement (the limited-access roads, ramps). */
const JOINT_CLASSES = /^(motorway|trunk)/;
/** A strip-seal joint: the dark rubber seal between steel edges, and an elastomer header strip each side of it (m). */
const JOINT_SLOT = 0.1;
const JOINT_HEADER = 0.22;
const JOINT_SLOT_RGB: RGB = [0.07, 0.07, 0.075];
const JOINT_HEADER_RGB: RGB = [0.3, 0.3, 0.29];
const JOINT_NEAR = new Map<number, Projection>();

/**
 * Strip-seal joints across a limited-access way's pavement where its deck meets the ground (`deckSpan`'s ends): a dark
 * seal between two darker header strips, square to the way. None where the deck runs on into the next way piece's.
 */
export function deckJoints(
  net: Network,
  field: NetField,
  w: Way,
  tiles: Tiles,
): void {
  // (a v1 map's bridge has its own: bridge-mesh.ts)
  if (net.onKeptDeck(w)) return;
  if (!JOINT_CLASSES.test(w.kind) || w.tpl.pave === 'terrain') return;
  const L = w.al.length;
  for (const [i0, i1] of runsOf(w.st, ST_DECK)) {
    const span = net.bridgeOf(w)
      ? ([w.al.s[i0], w.al.s[i1]] as [number, number])
      : deckSpan(net, field, w, i0, i1);
    if (!span) continue;
    for (const [s, out] of [
      [span[0], -1],
      [span[1], 1],
    ] as const) {
      if (s < w.cut0 + 0.5 || s > L - w.cut1 - 0.5) continue;
      const fr = frameAt(w, s);
      const y0 = net.surfaceAt(w, fr.i, fr.f, 0);
      // (a way piece ending on its deck: the next piece's deck carries on there, no joint)
      if (s < 1 || s > L - 1) {
        const px = fr.x + fr.tx * out * 2;
        const pz = fr.z + fr.tz * out * 2;
        let on = false;
        for (const [qi, p] of net.nearLines(
          px,
          pz,
          4,
          JOINT_NEAR,
          (q) => q === w,
        )) {
          const q = net.ways[qi];
          if (
            q.st[p.i] === ST_DECK &&
            Math.abs(net.surfaceAt(q, p.i, p.f, p.t) - y0) < 0.6
          )
            on = true;
        }
        if (on) continue;
      }
      const surf = (x: number, z: number) => {
        const top = field.top(x, z, y0 + 0.5);
        if (!top || top.surface === 'grass' || Math.abs(top.h - y0) > 0.4)
          return undefined;
        return top.h;
      };
      const lo = -w.sec.paveR + 0.05;
      const hi = w.sec.paveL - 0.05;
      for (const [d, width, rgb] of [
        [-(JOINT_SLOT + JOINT_HEADER) / 2, JOINT_HEADER, JOINT_HEADER_RGB],
        [0, JOINT_SLOT, JOINT_SLOT_RGB],
        [(JOINT_SLOT + JOINT_HEADER) / 2, JOINT_HEADER, JOINT_HEADER_RGB],
      ] as const) {
        const f2 = frameAt(w, Math.min(L, Math.max(0, s + d)));
        paintLine(tiles, surf, ...lat(f2, lo), ...lat(f2, hi), width, rgb);
      }
    }
  }
}

/** A city street shorter than this between its junctions' cuts (m) paints no lane dashes (`wayLines`). */
const SHORT_LINK = 24;

/** A crosswalk's bars lie this far out from its arm's cut (m, `crossings`), its road's lines stop this far off them. */
const LADDER: [number, number] = [0.6, 3.6];
const LADDER_CLEAR = 0.6;

/** Where the crosswalks beside a mouth on through road w lie along it (`Junction.mouth.hostArms`). */
function hostCrossings(net: Network, w: Way): [number, number][] {
  if (w.tpl.kerbH <= 0 || w.tpl.sidewalkW <= 0) return [];
  const L = w.al.length;
  return [false, true].flatMap((atEnd): [number, number][] => {
    const cut = hostCut(net, w, atEnd);
    if (!cut) return [];
    const a = cut + LADDER[0] - LADDER_CLEAR;
    const b = cut + LADDER[1] + LADDER_CLEAR;
    return [atEnd ? [L - b, L - a] : [a, b]];
  });
}

/** Whether (x, z) lies where a junction's marks are traced (`NetworkDef.tracedMarks`). */
const inTraced = (net: Network, x: number, z: number): boolean =>
  net.tracedMarks.some((m) => inPolygon(m.area, x, z));

/** Where a city street runs through a junction painted as traced: its own lines stop there. */
function tracedRuns(net: Network, w: Way): [number, number][] {
  if (!net.tracedMarks.length || w.tpl.kerbH <= 0) return [];
  const out: [number, number][] = [];
  const { n, x, z, s } = w.al;
  for (let i = 0; i < n; i++) {
    if (!inTraced(net, x[i], z[i])) continue;
    const last = out[out.length - 1];
    if (last && s[i] - last[1] < 3) last[1] = s[i];
    else out.push([s[i], s[i]]);
  }
  return out;
}

/** Way w's lines over [s0, s1]: on its pavement, or `onPlaza` on the survey plaza's paving it is cut back from. */
function wayLines(
  net: Network,
  field: NetField,
  w: Way,
  tiles: Tiles,
  s0: number,
  s1: number,
  onPlaza = false,
): void {
  if (s1 - s0 < 2) return;
  const pf = onPlaza ? field : undefined;
  // a merge end's lines stop where it runs under its host (only its outer edge stays, as the taper)
  const hidden =
    w.merge0 || w.merge1
      ? (x: number, z: number, h: number) => {
          const o = field.pavedByOther(x, z, h, w, MERGE_LINE_GAP);
          return !!o && (o.tpl.rank > w.tpl.rank || w.into.includes(o));
        }
      : undefined;
  // a pavement edge line is broken (3 m in 9) where a ramp merges in / splits off alongside
  const rampBeside = (s: number, t: number) => {
    const fr = frameAt(w, s);
    const out = t + Math.sign(t) * 1.2;
    const [x, z] = lat(fr, out);
    const o = field.pavedByOther(
      x,
      z,
      net.surfaceAt(w, fr.i, fr.f, t),
      w,
      0,
      0.6,
    );
    if (!o || !(o.into.includes(w) || w.into.includes(o))) return false;
    // (solid beside the ramp's painted gore and its Jersey divider: `paintGore` / `divider` patches)
    const near = new Map<number, Projection>();
    net.nearLines(x, z, 12, near);
    const p = near.get(o.index);
    if (!p) return true;
    const sd = p.t > 0 ? 0 : 1;
    return ![
      ...(net.paintGoreSpans.get(`${o.id}/${sd}`) ?? []),
      ...net.dividerRuns(o, sd),
    ].some(([a, b]) => p.s >= a - 1 && p.s <= b + 1);
  };
  // (a city street's short link between two junctions keeps no lane dashes: two loose dashes between the junctions'
  // paving read as lines ending in the middle of it - Union Tpke at Austin St, 7 140 m)
  const shortLink =
    !onPlaza &&
    w.tpl.kerbH > 0 &&
    !w.stage &&
    !w.corr &&
    w.cut0 > 0 &&
    w.cut1 > 0 &&
    w.al.length - w.cut0 - w.cut1 < SHORT_LINK &&
    // (not one that runs on as its own bridge: `Network.atKeptDeck`)
    !w.nodes.some((id) => {
      const node = net.nodes.get(id);
      return (
        node?.ends.length === 2 && node.ends.some((e) => net.onKeptDeck(e.way))
      );
    });
  // (none across a through road's crosswalks beside a mouth: painted over, they read as strokes through its bars)
  const crossings = onPlaza
    ? []
    : [...hostCrossings(net, w), ...tracedRuns(net, w)];
  for (const line of w.sec.paint) {
    if (shortLink && line.dash) continue;
    const ts = line.double ? [line.t - 0.11, line.t + 0.11] : [line.t];
    // (an edge line a `noEdgeLine` patch leaves out over part of the way: painted only on the rest)
    const gaps = [
      ...(line.edge
        ? (net.noEdgeLines.get(`${w.id}/${line.t > 0 ? 0 : 1}`) ?? [])
        : []),
      ...crossings,
    ];
    // (and where the map's real lines differ, `PaintEdits.bare`)
    const side = line.t > 0.5 ? 'left' : line.t < -0.5 ? 'right' : 'centre';
    const bare = (net.paintEdits.bare ?? [])
      .filter((b) => b.way === w.id && b.line === side)
      .map((b): [number, number] => [b.from ?? 0, b.to ?? Infinity]);
    const left = [...gaps, ...bare];
    const runs = left.length ? keepRuns(s0, s1, left) : [[s0, s1]];
    const home = bare.length ? frameAt(w, s0) : undefined;
    const into = home ? tiles.pinned(home.x, home.z) : tiles;
    for (const t of ts)
      for (const [s0, s1] of runs) {
        if (
          !line.dash &&
          line.edge &&
          (w.merge0 || w.merge1 || w.tpl.rank >= 6)
        ) {
          // (the map's lane-drop dots, `rampLineDots`: a dot at the start of each step)
          const ramp = w.tpl.carriagePaint?.ramp;
          const dots =
            net.rampLineDots ?? (ramp && { every: ramp[2], dash: ramp[1] });
          const step = dots?.every ?? 3;
          let runFrom = s0;
          for (let a = s0; a < s1; a += step) {
            const b = Math.min(s1, a + step);
            const beside = rampBeside((a + b) / 2, t);
            if (beside) {
              if (runFrom < a)
                paintStrip(
                  net,
                  w,
                  into,
                  runFrom,
                  a,
                  t,
                  line.w,
                  line.color === 'yellow',
                  hidden,
                  pf,
                );
              if (dots || Math.round(a / 3) % 3 === 0)
                paintStrip(
                  net,
                  w,
                  into,
                  a,
                  dots ? Math.min(b, a + dots.dash) : b,
                  t,
                  ramp?.[0] ?? line.w,
                  line.color === 'yellow',
                  hidden,
                  pf,
                );
              runFrom = b;
            }
          }
          if (runFrom < s1)
            paintStrip(
              net,
              w,
              into,
              runFrom,
              s1,
              t,
              line.w,
              line.color === 'yellow',
              hidden,
              pf,
            );
          continue;
        }
        if (!line.dash) {
          paintStrip(
            net,
            w,
            into,
            s0,
            s1,
            t,
            line.w,
            line.color === 'yellow',
            hidden,
            pf,
          );
          continue;
        }
        // a white lane line in the tight curves of a template with `solidLaneRadius`: double solid there
        const solid =
          line.color === 'white' ? solidLaneRuns(w, s0, s1, net.stage) : [];
        // (and the map's own double solid stretches of the stage road, `solidLanes`, merged with the curves')
        if (line.color === 'white' && w.stage && net.solidLanes.length)
          solid.splice(
            0,
            solid.length,
            ...mergeRuns([
              ...solid,
              ...net.solidLanes.map((r): [number, number] => [
                Math.max(s0, r.from),
                Math.min(s1, r.to),
              ]),
            ]),
          );
        for (const [a, b] of solid)
          for (const d of [-SOLID_GAP / 2, SOLID_GAP / 2])
            paintStrip(net, w, into, a, b, t + d, line.w, false, hidden, pf);
        const dashLen = line.dashLen ?? 3;
        const every = line.dashEvery ?? 12;
        const inSolid = (a: number) =>
          solid.some(([u, v]) => a + dashLen > u && a < v);
        for (let a = Math.ceil(s0 / every) * every; a < s1; a += every)
          if (!inSolid(a))
            paintStrip(
              net,
              w,
              into,
              a,
              Math.min(s1, a + dashLen),
              t,
              line.w,
              false,
              hidden,
              pf,
            );
      }
  }
}

/**
 * The network stage way's pavement edges at each of the stage Road's samples (m, left and right of its line): the
 * template's pavement times the way's scale on that side (`scaleAt`: surveyed widths, a lane added along the road).
 * The stage way runs on the samples' own distances (`Network.addStage`), so sample i lies on the way at its `dist`.
 */
export function stageEdges(
  net: Network,
  samples: readonly { dist: number }[],
): { l: Float64Array; r: Float64Array } {
  const w = net.stage;
  const l = new Float64Array(samples.length);
  const r = new Float64Array(samples.length);
  samples.forEach((p, k) => {
    const fr = frameAt(w, p.dist);
    l[k] = w.sec.paveL * scaleAt(w, fr.i, fr.f, 0);
    r[k] = w.sec.paveR * scaleAt(w, fr.i, fr.f, 1);
  });
  return { l, r };
}

/** A lined road tile's plain twin (`Surfacing.plain`), the tile the stage ribbon lays under painted lines. */
export function plainTwin(tex: RoadTexture): RoadTexture | undefined {
  return SURFACINGS[tex as SurfacingId]?.plain?.tile as RoadTexture | undefined;
}

/** The stage road's painted lines (`stageLines`): rows this far apart (m), the shortest piece kept (m). */
const STAGE_LINE_ROW = 0.5;
const STAGE_LINE_MIN = 1;
/** A paint piece shorter than this is left out (m). */
const STAGE_LINE_PIECE = 0.05;
/** Over the ribbon: v1's road paint lift over the land the ribbon lies on (world/road-markings.ts LIFT). */
const STAGE_LINE_LIFT = 0.036;
/** An edge line stops where another paving lies this far past the edge (m), or a mouth's blend passes this weight. */
const STAGE_LINE_PROBE = 0.6;
const STAGE_LINE_MOUTH = 0.2;
/**
 * A lane beside the stage road (`stageLines`): looked for this far past the edge (m), running within this |cos| of
 * the road, its paving within this gap of the edge (m).
 */
const STAGE_LANE_PROBE = 1.5;
const STAGE_LANE_COS = 0.94;
const STAGE_LANE_GAP = 0.6;

/**
 * Roads 2.5 (`NetworkDef.stageOnNetwork`): the stage road's lines as paint on its curve, where its paving's tile had them
 * (`Surfacing.plain`: the ribbon lays the plain twin). Each edge line keeps `inset` m in from its own pavement edge (a
 * road widening on one side moves that line alone), the centre line lies on the lane boundary (the reference line of a
 * two-way road), so the lines are no longer a share of the road's width. An edge line stops where the edge opens: a
 * side road's mouth, a lane or a landmark's paving beside it.
 */
export function stageLines(
  world: World,
  net: Network,
  field: NetField,
  tiles: Tiles,
): void {
  const w = net.stage;
  const hf = world.analytic;
  const edgeL = (fr: Frame) => w.sec.paveL * scaleAt(w, fr.i, fr.f, 0);
  const edgeR = (fr: Frame) => w.sec.paveR * scaleAt(w, fr.i, fr.f, 1);
  // (a stretch's edge line stops where the edge opens: a mouth, a lane or a landmark's paving beside it)
  // (an older side road with a seam at the edge, `seamMouths`: its paving just past the edge)
  const seam = (fr: Frame, t: number, sg: number, inset: number) => {
    const o = t + sg * (inset + STAGE_LINE_PROBE);
    return (
      net.seamMouths.size > 0 &&
      mouthBlendAt(world, fr.x + fr.tz * o, fr.z - fr.tx * o, 'only') >= 1
    );
  };
  const open = (fr: Frame, t: number, sg: number, inset: number) => {
    const o = t + sg * (inset + STAGE_LINE_PROBE);
    const ox = fr.x + fr.tz * o;
    const oz = fr.z - fr.tx * o;
    return (
      seam(fr, t, sg, inset) ||
      mouthBlendAt(world, fr.x + fr.tz * t, fr.z - fr.tx * t) >=
        STAGE_LINE_MOUTH ||
      field.pavedByOther(ox, oz, hf.height(ox, oz), w, 0, 0.6) ||
      world.landmarks.some((l) => l.surfaceAt?.(ox, oz) === 'tarmac')
    );
  };
  // a lane running on beside the edge (a third lane paved as its own way): the stage lateral of its outer edge
  const near = new Map<number, Projection>();
  const laneOut = (fr: Frame, sg: number, edge: number) => {
    const ox = fr.x + fr.tz * sg * (edge + STAGE_LANE_PROBE);
    const oz = fr.z - fr.tx * sg * (edge + STAGE_LANE_PROBE);
    let out: number | undefined;
    for (const [qi, p] of net.nearLines(
      ox,
      oz,
      STAGE_LANE_PROBE + 1,
      near,
      (q) => q === w || q.internal || !!q.tpl.footpath,
    )) {
      const q = net.ways[qi];
      const al = q.al;
      const i = Math.min(al.n - 2, p.i);
      if (Math.abs(fr.tx * al.tx[i] + fr.tz * al.tz[i]) < STAGE_LANE_COS)
        continue;
      const cx = al.x[i] + (al.x[i + 1] - al.x[i]) * p.f;
      const cz = al.z[i] + (al.z[i + 1] - al.z[i]) * p.f;
      const c = sg * ((cx - fr.x) * fr.tz - (cz - fr.z) * fr.tx);
      const half = (q.sec.paveL + q.sec.paveR) / 2;
      // (a lane against the edge, not a road beyond a verge)
      if (c - half > edge + STAGE_LANE_GAP) continue;
      out = Math.max(out ?? -Infinity, c + half);
    }
    return out;
  };
  for (const sp of w.props.spans) {
    const pr = sp.props;
    const set: LineSet | undefined = pr.lines
      ? LINE_SETS[pr.lines]
      : SURFACINGS[pr.material].plain;
    if (!set) continue;
    const n = Math.max(1, Math.round((sp.to - sp.from) / STAGE_LINE_ROW));
    const rows = Array.from({ length: n + 1 }, (_, k) =>
      frameAt(w, sp.from + ((sp.to - sp.from) * k) / n),
    );
    const lines: StageLine[] = [];
    for (const side of [0, 1] as const) {
      const sg = side === 0 ? 1 : -1;
      const at = (fr: Frame) =>
        sg * ((side === 0 ? edgeL : edgeR)(fr) - set.inset);
      const gap =
        pr.gap === 'both' || pr.gap === (side === 0 ? 'left' : 'right');
      const edge = (fr: Frame) => (side === 0 ? edgeL : edgeR)(fr);
      // a lane or a widening paved beside the edge (its own way): the edge line runs on, inset from the stage road's
      // edge (the owner's drawing at the big hairpin: lanes keep their width where the paving widens)
      const beside = (fr: Frame) => laneOut(fr, sg, edge(fr)) !== undefined;
      lines.push({
        at,
        paint: side === 0 ? set.left : set.right,
        // (a stretch's own lines open where its data says, a tile's where the edge opens)
        shown: (fr) =>
          !gap &&
          (!!pr.lines || beside(fr) || !open(fr, at(fr), sg, set.inset)),
      });
    }
    lines.push(...laneLines(w, pr, set, edgeL, edgeR));
    for (const [slot, line] of lines.entries()) {
      const shown = rows.map((fr) => line.shown?.(fr) ?? true);
      // runs of shown rows, each cut into the line's paint pieces, each piece one strip
      for (let a = 0; a < rows.length;) {
        if (!shown[a]) {
          a++;
          continue;
        }
        let b = a;
        while (b + 1 < rows.length && shown[b + 1]) b++;
        const s0 = rows[a].s;
        const s1 = rows[b].s;
        a = b + 1;
        if (s1 - s0 < STAGE_LINE_MIN) continue;
        const origin = line.dashFromRun ? s0 : 0;
        for (const [p0, p1] of paintPieces(
          line.paint,
          line.period ?? set.period,
          s0,
          s1,
          origin,
        ))
          // (`?lines=shader`, dev only: the ribbon's shader draws it from the line table)
          if (SHADER_LINES)
            stageLineTable(world).piece(
              (s) => frameAt(w, s),
              line.at as (fr: never) => number,
              slot,
              (line.width ?? set.width) / 2,
              set.fresh ? -set.tone : set.tone,
              p0,
              p1,
            );
          else stagePaint(w, hf, tiles, line.at, set, line.width, p0, p1);
      }
    }
  }
}

/** One line of the stage road: its lateral (m, + left) at a row, its paint, where it shows (default everywhere). */
interface StageLine {
  at: (fr: Frame) => number;
  paint: LinePaint;
  shown?: (fr: Frame) => boolean;
  /** Its width and the metres its pieces repeat over (default the set's), and whether its dashes start where its run
   * does (lane lines) or at the road's 0. */
  width?: number;
  period?: number;
  dashFromRun?: boolean;
}

/** A double centre line: each line this far off the lane boundary and this wide (m; Vodno's first crossroad). */
const DOUBLE_LINE = { off: 0.12, width: 0.13 };
/** A line between two lanes of one direction shows where the lane it opens is this share of a lane wide. */
const LANE_ROOM = 0.45;

/**
 * A stretch's lines between its lanes (`RoadProps.lanes`): the line where the directions meet (`centre`: single,
 * double or none) and the lines between lanes of one direction. With the template's lanes the directions meet on the
 * reference line; where one direction has lanes the template does not (a lane added along the road) the other keeps
 * its lanes, `laneW` each from its own edge, and the gaining side shares the rest - so the lines follow the lanes, not
 * a share of the road's width, whether the road was widened by its lanes (`Way.kx`) or by the map's own widths.
 */
export function laneLines(
  w: Way,
  pr: RoadProps,
  set: LineSet,
  edgeL: (fr: Frame) => number,
  edgeR: (fr: Frame) => number,
): StageLine[] {
  const [f, b] = pr.lanes;
  const [f0, b0] = w.tpl.lanes;
  const out: StageLine[] = [];
  const meet: (fr: Frame) => number =
    w.sec.oneway || (f === f0 && b === b0)
      ? () => 0
      : b === b0
        ? (fr) => edgeL(fr) - b * pr.laneW
        : f === f0
          ? (fr) => f * pr.laneW - edgeR(fr)
          : () => 0;
  if (!w.sec.oneway && f > 0 && b > 0) {
    const kind = pr.centre ?? 'single';
    if (kind === 'single') out.push({ at: meet, paint: set.centre });
    else if (kind === 'double')
      for (const d of [-DOUBLE_LINE.off, DOUBLE_LINE.off])
        out.push({
          at: (fr) => meet(fr) + d,
          paint: set.centre,
          width: DOUBLE_LINE.width,
        });
  }
  // the lanes of each direction share its part of the road; a line between them shows where the lane it opens is wide
  // enough (`LANE_ROOM`)
  const parts: [
    number,
    number,
    (fr: Frame) => number,
    (fr: Frame) => number,
  ][] = w.sec.oneway
    ? [[f, f0, (fr) => -edgeR(fr), edgeL]]
    : [
        [f, f0, (fr) => -edgeR(fr), meet],
        [b, b0, meet, edgeL],
      ];
  for (const [nl, nl0, lo, hi] of parts)
    for (let k = 1; k < nl; k++)
      out.push({
        at: (fr) => lo(fr) + ((hi(fr) - lo(fr)) * k) / nl,
        paint: set.lane,
        dashFromRun: true,
        shown: (fr) =>
          hi(fr) - lo(fr) - Math.min(nl - 1, nl0) * pr.laneW >=
          LANE_ROOM * pr.laneW,
      });
  return out;
}

/**
 * The pieces of `paint` (repeating every `period` m from `origin`, default the road's 0) inside [s0, s1]: one piece
 * for a solid line.
 */
export function paintPieces(
  paint: LinePaint,
  period: number,
  s0: number,
  s1: number,
  origin = 0,
): [number, number][] {
  if (paint === 'solid') return [[s0, s1]];
  const out: [number, number][] = [];
  for (
    let k = Math.floor((s0 - origin) / period);
    origin + k * period < s1;
    k++
  )
    for (const [a, b] of paint) {
      const from = Math.max(s0, origin + k * period + a);
      const to = Math.min(s1, origin + k * period + b);
      if (to - from >= STAGE_LINE_PIECE) out.push([from, to]);
    }
  return out;
}

/** One strip of paint along `w` from s0 to s1 at the lateral `at` gives (rows every STAGE_LINE_ROW m). */
function stagePaint(
  w: Way,
  hf: World['analytic'],
  tiles: Tiles,
  at: (fr: Frame) => number,
  set: LineSet,
  lineWidth: number | undefined,
  s0: number,
  s1: number,
): void {
  const n = Math.max(1, Math.ceil((s1 - s0) / STAGE_LINE_ROW));
  const fr0 = frameAt(w, s0);
  const width = lineWidth ?? set.width;
  const acc = tiles.at(set.fresh ? 'paintFresh' : 'paint', fr0.x, fr0.z);
  let prev: [number, number] | undefined;
  for (let k = 0; k <= n; k++) {
    const fr = k === 0 ? fr0 : frameAt(w, s0 + ((s1 - s0) * k) / n);
    const t = at(fr);
    const ids = [-width / 2, width / 2].map((d) => {
      const x = fr.x + fr.tz * (t + d);
      const z = fr.z - fr.tx * (t + d);
      return acc.v(
        x,
        hf.height(x, z) + STAGE_LINE_LIFT,
        z,
        d < 0 ? 0 : 1,
        fr.s / PAINT_TILE,
        set.tone,
      );
    }) as [number, number];
    // (the right point first: wound to face up as the way's rows)
    if (prev) acc.idx.push(prev[0], ids[0], ids[1], prev[0], ids[1], prev[1]);
    prev = ids;
  }
}

/** [s0, s1] less the runs `gaps` leaves out (each kept run at least 0.5 m long). */
function keepRuns(
  s0: number,
  s1: number,
  gaps: [number, number][],
): [number, number][] {
  let out: [number, number][] = [[s0, s1]];
  for (const [a, b] of gaps)
    out = out.flatMap(([u, v]): [number, number][] =>
      b <= u || a >= v
        ? [[u, v]]
        : [
            ...(a > u ? [[u, a] as [number, number]] : []),
            ...(b < v ? [[b, v] as [number, number]] : []),
          ],
    );
  return out.filter(([u, v]) => v - u >= 0.5);
}

/** A turn arrow's length, its stem's width, the head's length and width (m; NYC street arrows). */
const ARROW_L = 4.2;
const ARROW_STEM = 0.22;
const ARROW_HEAD_L = 1.3;
const ARROW_HEAD_W = 0.95;
/** Turn arrows stand this far before a way's end (the stop line), a second set ARROW_AGAIN further back (m). */
const ARROW_BEFORE = 9;
const ARROW_AGAIN = 30;

/**
 * One arrow glyph as convex pieces in (u along the lane, v to its left), m: a stem and a head per direction of
 * `turn` (an OSM turn:lanes entry, e.g. "through;right"); empty for none.
 */
export function arrowGlyph(turn: string): [number, number][][] {
  const out: [number, number][][] = [];
  const st = ARROW_STEM / 2;
  const head = (u: number, v: number, du: number, dv: number) => {
    // a head at (u, v) pointing along (du, dv)
    const n = Math.hypot(du, dv);
    const ax = du / n;
    const ay = dv / n;
    const bu = u - ax * ARROW_HEAD_L;
    const bv = v - ay * ARROW_HEAD_L;
    out.push([
      [u, v],
      [bu - ay * (ARROW_HEAD_W / 2), bv + ax * (ARROW_HEAD_W / 2)],
      [bu + ay * (ARROW_HEAD_W / 2), bv - ax * (ARROW_HEAD_W / 2)],
    ]);
    return [bu, bv] as const;
  };
  const kinds = turn.split(';').map((k) => k.trim());
  const bend = ARROW_L - ARROW_HEAD_L - 0.9;
  let stem = 0;
  for (const k of kinds) {
    if (k === 'through') {
      head(ARROW_L, 0, 1, 0);
      stem = Math.max(stem, ARROW_L - ARROW_HEAD_L);
    } else if (k === 'left' || k === 'right') {
      const sg = k === 'left' ? 1 : -1;
      const [, bv] = head(bend + st, sg * 1.75, 0, sg);
      out.push([
        [bend - st, 0],
        [bend + st, 0],
        [bend + st, bv],
        [bend - st, bv],
      ]);
      stem = Math.max(stem, bend + st);
    } else if (
      k === 'slight_left' ||
      k === 'slight_right' ||
      k.startsWith('merge_to')
    ) {
      const sg = k === 'slight_left' || k === 'merge_to_left' ? 1 : -1;
      const [bu, bv] = head(ARROW_L - 0.2, sg * 0.9, 1, sg * 0.6);
      out.push([
        [bend - 0.6, -st],
        [bend - 0.6, st],
        [bu, bv + st],
        [bu, bv - st],
      ]);
      stem = Math.max(stem, bend - 0.6);
    }
  }
  if (stem > 0)
    out.push([
      [0, -st],
      [stem, -st],
      [stem, st],
      [0, st],
    ]);
  return out;
}

/** On a survey plaza the lane is as wide as its paving there: the lateral midway between the kerbs either side of `t`. */
const PLAZA_LANE = 5;
function plazaLane(net: Network, fr: Frame, t: number): number {
  const open = (u: number) => {
    const [x, z] = lat(fr, u);
    return net.plazas.some(
      (pl) =>
        inPolygon(pl.area, x, z) &&
        !pl.islands.some(
          (il) => il.kind !== 'painted' && inPolygon(il.pts, x, z),
        ),
    );
  };
  if (!open(t)) return t;
  const kerb = (sg: 1 | -1) => {
    for (let o = 0.1; o < PLAZA_LANE; o += 0.1) if (!open(t + sg * o)) return o;
    return undefined;
  };
  const a = kerb(1);
  const b = kerb(-1);
  return a === undefined || b === undefined ? t : t + (a - b) / 2;
}

/**
 * Turn arrows from OSM `turn:lanes` (`TagSet.turnFwd` / `turnBack`) in each lane before a way's ends at a junction:
 * one set ARROW_BEFORE m before the stop line, a second ARROW_AGAIN m further back on a long approach (drive videos,
 * the Kew Gardens streets). Lanes from the way's own lane lines, counted from the centre (one-way: from its left).
 */
export function turnArrows(
  net: Network,
  field: NetField,
  w: Way,
  tiles: Tiles,
): void {
  const { turnFwd, turnBack } = w.tags;
  if (w.stage || w.tpl.pave === 'terrain' || (!turnFwd && !turnBack)) return;
  const L = w.al.length;
  // (cut back to a survey plaza's rim: out to its own junctions, on the plaza's paving)
  const s0 = w.plazaCut ? w.plazaCut[0] : w.cut0;
  const s1 = L - (w.plazaCut ? w.plazaCut[1] : w.cut1);
  const onPlaza = (s: number) => s < w.cut0 || s > L - w.cut1;
  const sec = w.sec;
  const centre = sec.oneway
    ? sec.paveL
    : (sec.paint.find((p) => p.color === 'yellow')?.t ?? 0);
  const bounds = [...new Set(sec.paint.map((p) => +p.t.toFixed(2)))];
  const lanesOf = (dir: 1 | -1, n: number): number[] => {
    // the lane line laterals on this direction's side, from its left (the centre) outwards
    const edges = [centre, ...bounds.filter((t) => (t - centre) * dir < -0.3)]
      .concat(dir === 1 ? [-sec.paveR] : [sec.paveL])
      .sort((a, b) => (b - a) * dir);
    const uniq = edges.filter(
      (t, i) => i === 0 || Math.abs(t - edges[i - 1]) > 1.5,
    );
    const out: number[] = [];
    for (let i = 0; i + 1 < uniq.length && out.length < n; i++)
      out.push((uniq[i] + uniq[i + 1]) / 2);
    return out;
  };
  const place = (turns: string, dir: 1 | -1, end: number) => {
    const list = turns.split('|');
    const lanes = lanesOf(dir, list.length);
    if (lanes.length < list.length) return;
    for (const back of [ARROW_BEFORE, ARROW_BEFORE + ARROW_AGAIN]) {
      const sTip = end - dir * back;
      const sTail = sTip - dir * ARROW_L;
      if (sTail < s0 + 2 || sTail > s1 - 2 || sTip < s0 + 2 || sTip > s1 - 2)
        continue;
      for (let i = 0; i < list.length; i++) {
        const glyph = arrowGlyph(list[i]);
        if (!glyph.length) continue;
        let t0 = lanes[i];
        const at = (u: number, v: number) => {
          const fr = frameAt(w, sTail + dir * u);
          const t = t0 + dir * v;
          const [x, z] = lat(fr, t);
          const own = net.surfaceAt(w, fr.i, fr.f, t);
          const h = onPlaza(fr.s) ? paintOnPlaza(field, x, z, own) : own;
          return { x, z, h: h + PAINT_LIFT * 1.5 };
        };
        if (list.length === 1 && onPlaza((sTail + sTip) / 2))
          t0 = plazaLane(net, frameAt(w, (sTail + sTip) / 2), t0);
        const mid = at(ARROW_L / 2, 0);
        if (
          Number.isNaN(mid.h) ||
          Number.isNaN(at(0, 0).h) ||
          Number.isNaN(at(ARROW_L, 0).h)
        )
          continue;
        const o = field.pavedByOther(mid.x, mid.z, mid.h, w, 0.5);
        if (o && o.tpl.rank > w.tpl.rank) continue;
        const acc = tiles.at('paint', mid.x, mid.z);
        for (const poly of glyph) {
          // (the paint tile's length runs along the piece's longer side, the piece's width within the tile's solid middle:
          // its wear chips lie across, as on a line, none cuts a head in two)
          const us = poly.map((q) => q[0]);
          const vs0 = poly.map((q) => q[1]);
          const [u0, v0] = [Math.min(...us), Math.min(...vs0)];
          const [du, dv] = [Math.max(...us) - u0, Math.max(...vs0) - v0];
          const vs = poly.map(([u, v]) => {
            const p = at(u, v);
            const [short, long] =
              du >= dv ? [(v - v0) / dv, u] : [(u - u0) / du, v];
            return acc.v(
              p.x,
              p.h,
              p.z,
              0.1 + 0.8 * short,
              long / PAINT_TILE,
              WHITE,
            );
          });
          // (front faces up: a piece counter-clockwise in (u, v) is so seen from above, either direction - a turn of
          // 180 degrees; a clockwise one is wound the other way)
          let area = 0;
          for (let k = 0; k < poly.length; k++) {
            const [u0, v0] = poly[k];
            const [u1, v1] = poly[(k + 1) % poly.length];
            area += u0 * v1 - u1 * v0;
          }
          for (let k = 1; k + 1 < vs.length; k++)
            if (area > 0) acc.tri(vs[0], vs[k], vs[k + 1]);
            else acc.tri(vs[0], vs[k + 1], vs[k]);
        }
      }
    }
  };
  // (a through road runs uncut into a mouth's junction: its arrows stand before its crosswalk beside the mouth)
  if (turnFwd && !w.merge1) place(turnFwd, 1, s1 - hostCut(net, w, true));
  if (turnBack && !sec.oneway && !w.merge0)
    place(turnBack, -1, s0 + hostCut(net, w, false));
}

/** The two lines of a double solid lane line, centre to centre (m). */
const SOLID_GAP = 0.22;
/** A tight curve's double solid line runs on this far past it (m); straights shorter than SOLID_JOIN keep it. */
const SOLID_HOLD = 30;
const SOLID_JOIN = 150;
/** Runs [a, b] sorted and joined where they overlap (empty ones dropped). */
function mergeRuns(runs: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of runs
    .filter(([a, b]) => b > a)
    .sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Shortest double solid run (m, holds included): a lone short bend stays dashed. */
const SOLID_MIN = 200;

/**
 * Stretches [s0, s1] of way `w` between from / to where its lane line is double solid (`Template.solidLaneRadius`). The
 * stage road's other carriageway (`corr`) takes the stage road's curves at its station: one corridor, the line in the
 * same bends (drive videos, both directions); its own OSM line wobbles where the ramps join.
 */
export function solidLaneRuns(
  w: Way,
  from: number,
  to: number,
  stage?: Way,
): [number, number][] {
  const R = w.tpl.solidLaneRadius;
  if (!R) return [];
  const { n, s, k } = w.al;
  const corr = stage && stage !== w ? w.corr : undefined;
  const step = stage ? stage.al.length / Math.max(1, stage.al.n - 1) : 1;
  const runs: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    let ki = k[i];
    if (corr) {
      // (off the corridor: no stage curve to follow, dashed)
      if (Number.isNaN(corr[i])) continue;
      ki = stage!.al.k[Math.min(stage!.al.n - 1, Math.round(corr[i] / step))];
    }
    if (Math.abs(ki) * R <= 1) continue;
    const a = Math.max(from, s[i] - SOLID_HOLD);
    const b = Math.min(to, s[i] + SOLID_HOLD);
    if (b <= a) continue;
    const last = runs[runs.length - 1];
    if (last && a - last[1] < SOLID_JOIN) last[1] = Math.max(last[1], b);
    else runs.push([a, b]);
  }
  // a single short bend keeps its dashed line (drive video 0:10-0:16, the start bend); the long winding runs get it
  return runs.filter(([a, b]) => b - a >= SOLID_MIN);
}

/** Crosswalks (NYC ladder) and stop bars on the arms of a junction with sidewalks. */
/** A crossing's ladder runs along its arm unless the way at the cut turns further from it than this (cos, ~20 deg). */
const CROSSING_BEND = 0.94;
/** A way shorter than this between its junctions (m) gets one crossing, at its far end: two ladders side by side with a
 * stop bar between them otherwise (80th Road between Kew Gardens Road and Queens Blvd, 7 420 m): one ladder, its stop bar
 * and the other ladder take 12 m, and two ladders 2 m apart still read as one doubled. */
const CROSSING_ONE = 15;
/** A survey plaza's OSM crossing across the same street this close to a junction arm's ladder (m) is that crossing: the
 * arm paints none (two ladders 4.7 m apart one behind the other on Kew Gardens Road at the Queens Blvd plaza, 7 420 m). */
const CROSSING_TWIN = 6;

/** The nearest point to (x, z) on the segments of a polyline (flat x, z) running across direction (dx, dz) (within 60
 * deg of square to it), and its distance: a crossing over the same street, not one over the next arm round the corner. */
function acrossNearest(
  pts: number[],
  x: number,
  z: number,
  dx: number,
  dz: number,
): { d: number; x: number; z: number } {
  let best = { d: Infinity, x, z };
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const ax = pts[k];
    const az = pts[k + 1];
    const ex = pts[k + 2] - ax;
    const ez = pts[k + 3] - az;
    const l2 = ex * ex + ez * ez || 1e-9;
    if (Math.abs(ex * dx + ez * dz) > 0.5 * Math.sqrt(l2)) continue;
    const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
    const px = ax + ex * u;
    const pz = az + ez * u;
    const d = Math.hypot(px - x, pz - z);
    if (d < best.d) best = { d, x: px, z: pz };
  }
  return best;
}

export function crossings(
  net: Network,
  field: NetField,
  j: Junction,
  tiles: Tiles,
  onPlaza = false,
): void {
  const pf = onPlaza ? field : undefined;
  // (a mouth on a through road, `throughJunctions`: across that road too, each side of the mouth - no stop bar on it)
  const hostArms = j.mouth?.hostArms ?? [];
  for (const a of [...j.arms, ...hostArms]) {
    const w = a.way;
    if (w.tpl.kerbH <= 0 || w.tpl.sidewalkW <= 0) continue;
    // never painted on a higher-ranked road's pavement (a street whose OSM line bends onto the parkway beside it)
    const hidden = (x: number, z: number, h: number) => {
      const o = field.pavedByOther(x, z, h, w);
      return !!o && o.tpl.rank > w.tpl.rank;
    };
    const L = w.al.length;
    const room = onPlaza
      ? L - (w.plazaCut?.[0] ?? w.cut0) - (w.plazaCut?.[1] ?? w.cut1)
      : L - w.cut0 - w.cut1;
    if (room - (hostArms.includes(a) ? a.cut : 0) < 9) continue;
    const at = (d: number) => (a.atEnd ? L - a.cut - d : a.cut + d);
    const sec = w.sec;
    // ladder bars along the street, 0.6 m wide every 1.2 m across the pavement
    // (off a plaza: square to the junction's edge, straight out along the arm from the way's point at the cut - a way
    // bending into its node drew them skewed, fanned or with bars of growing length, Kew Gardens 7 000 / 7 140 m)
    const fr0 = frameAt(w, at(0));
    const h0 = net.surfaceAt(w, fr0.i, fr0.f, 0);
    // (out along the arm; where the way leaves its node at a sharp bend, along the way itself at the cut - the arm's
    // line would swing the ladder across the next arm's crossing, Kew Gardens 7 420 m)
    const sgo = a.atEnd ? -1 : 1;
    const bent = fr0.tx * sgo * a.dx + fr0.tz * sgo * a.dz < CROSSING_BEND;
    const ox = bent ? fr0.tx * sgo : a.dx;
    const oz = bent ? fr0.tz * sgo : a.dz;
    // (the way's own lateral: left of its running direction)
    const [vx, vz] = a.atEnd ? [-ox, -oz] : [ox, oz];
    const pt = (d: number, t: number): [number, number] => [
      fr0.x + ox * d + vz * t,
      fr0.z + oz * d - vx * t,
    ];
    const surf = (x: number, z: number) => {
      const top = field.top(x, z, h0 + 0.5);
      if (!top || top.surface === 'grass' || Math.abs(top.h - h0) > 0.5)
        return undefined;
      return hidden(x, z, top.h) ? undefined : top.h;
    };
    // (the plaza's own crossing over this arm, from OSM: painted by the plaza)
    const [mx, mz] = pt(2.1, (sec.paveL - sec.paveR) / 2);
    // (how far out along the arm that crossing lies: the stop bar stands behind it)
    let twinD: number | undefined;
    for (const p of net.plazas) {
      if (mx < p.minX - 10 || mx > p.maxX + 10) continue;
      if (mz < p.minZ - 10 || mz > p.maxZ + 10) continue;
      for (const c of p.crosswalks) {
        const n = acrossNearest(c, mx, mz, ox, oz);
        if (n.d < CROSSING_TWIN)
          twinD = 2.1 + (n.x - mx) * ox + (n.z - mz) * oz;
      }
    }
    const twin = twinD !== undefined;
    // (a junction painted as traced has its own)
    if (!onPlaza && inTraced(net, mx, mz)) continue;
    if (!onPlaza && !twin && (a.atEnd || room >= CROSSING_ONE)) {
      // (whole bars only, and none where most of them would lie off the pavement - over a trench beside the street,
      // broken stubs of bars at Austin St's portal, 7 140 m)
      const bars: number[] = [];
      let all = 0;
      for (let t = -sec.paveR + 0.45; t < sec.paveL - 0.3; t += 1.2) {
        all++;
        let whole = true;
        for (const d of [LADDER[0], 2.1, LADDER[1]])
          for (const e of [0, 0.6])
            if (surf(...pt(d, t + e)) === undefined) whole = false;
        if (whole) bars.push(t);
      }
      if (bars.length >= Math.max(2, all * CROSSING_KEEP))
        for (const t of bars)
          paintLine(
            tiles,
            surf,
            ...pt(LADDER[0], t + 0.3),
            ...pt(LADDER[1], t + 0.3),
            0.6,
            false,
          );
    }
    if (hostArms.includes(a)) continue;
    // stop bar across the lanes coming in
    let tIn0: number;
    let tIn1: number;
    if (sec.oneway) {
      if (!a.atEnd) continue;
      tIn0 = -sec.paveR;
      tIn1 = sec.paveL;
    } else if (a.atEnd) {
      tIn0 = -sec.paveR;
      tIn1 = 0;
    } else {
      tIn0 = 0;
      tIn1 = sec.paveL;
    }
    const b0 = Math.min(at(4.3), at(4.75));
    const b1 = Math.max(at(4.3), at(4.75));
    // (in 0.6 m pieces across: each one is tested against the higher road's pavement on its own)
    const lo = Math.min(tIn0, tIn1) + 0.15;
    const hi = Math.max(tIn0, tIn1) - 0.15;
    if (!onPlaza) {
      // (behind the plaza's own crossing where it has one: never left standing in front of it, 2 438,-1 747)
      const bar = twinD !== undefined ? twinD + 2.8 : 4.525;
      // (none where most of it would lie off the pavement: stubs of a bar over the trench beside the street, Austin
      // St's portal, 7 140 m)
      let on = 0;
      let all = 0;
      for (let t = lo; t <= hi; t += 0.3, all++)
        if (surf(...pt(bar, t)) !== undefined) on++;
      if (on >= all * CROSSING_KEEP)
        paintLine(tiles, surf, ...pt(bar, lo), ...pt(bar, hi), 0.45, false);
      continue;
    }
    const pieces = Math.max(1, Math.round((hi - lo) / 0.6));
    for (let k = 0; k < pieces; k++)
      paintStrip(
        net,
        w,
        tiles,
        b0,
        b1,
        lo + ((k + 0.5) * (hi - lo)) / pieces,
        (hi - lo) / pieces,
        false,
        hidden,
        pf,
      );
  }
}

/** A marked crossing's zebra (`NetworkDef.zebras`): 0.5 m bars every metre, 3 m long; worn off its road's edges by this. */
const ZEBRA_BAR = 0.5;
const ZEBRA_STEP = 1;
const ZEBRA_LEN = 3;
const ZEBRA_IN = 0.35;
/** The road whose line passes this close to the crossing's point is the one it crosses (m). */
const ZEBRA_REACH = 4;
/** A map's own ribbon lies this far over the ground (m; world/road-mesh.ts). */
const RIBBON_LIFT = 0.03;

/** White bars across the road at each of the map's marked crossings (`NetworkDef.zebras`). */
export function zebras(
  world: World,
  net: Network,
  field: NetField,
  tiles: Tiles,
): void {
  const near = new Map<number, Projection>();
  const half = ZEBRA_LEN / 2 + 0.5;
  for (const [x, z] of net.zebras) {
    net.nearLines(x, z, ZEBRA_REACH, near, (w) => w.internal || !!w.stage);
    let way: Way | undefined;
    let best: Projection | undefined;
    for (const [wi, p] of near)
      if (!best || Math.abs(p.t) < Math.abs(best.t))
        [way, best] = [net.ways[wi], p];
    if (!way || !best) {
      // (`within`: its street may be left out, bare ground there)
      if (net.pathsKept && !net.within) laneZebra(world, x, z, tiles);
      continue;
    }
    const w = way;
    // (a crossing mapped on a junction's own node: just outside the junction)
    const s = Math.min(
      w.al.length - w.cut1 - half,
      Math.max(w.cut0 + half, best.s),
    );
    if (s < w.cut0 + half) continue;
    const fr = frameAt(w, s);
    const h0 = net.surfaceAt(w, fr.i, fr.f, 0);
    zebraBars(
      tiles,
      (px, pz) => {
        const top = field.top(px, pz, h0 + 0.5);
        return !top || top.surface === 'grass' || Math.abs(top.h - h0) > 0.5
          ? undefined
          : top.h;
      },
      fr,
      -w.sec.paveR,
      w.sec.paveL,
      (t) => worldT(w, fr.i, fr.f, t),
    );
  }
}

/** The zebra of a crossing on a paved lane left to the map's own ribbon (`NetworkDef.pathsKept`), square to the lane. */
function laneZebra(world: World, x: number, z: number, tiles: Tiles): void {
  const paths = world.gen.paths;
  if (!paths) return;
  const q = paths.query(x, z, newPathQuery(), 'tarmac');
  if (!q.found || q.distance > ZEBRA_REACH || paths.paths[q.path].bridge)
    return;
  const a = { x: 0, z: 0 };
  const b = { x: 0, z: 0 };
  const half = ZEBRA_LEN / 2;
  paths.pointAt(q.path, Math.max(0, q.along - half), a);
  paths.pointAt(q.path, Math.min(paths.lengths[q.path], q.along + half), b);
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  if (l < half) return;
  zebraBars(
    tiles,
    (px, pz) => world.heightfield.height(px, pz) + RIBBON_LIFT,
    {
      x: (a.x + b.x) / 2,
      z: (a.z + b.z) / 2,
      tx: (b.x - a.x) / l,
      tz: (b.z - a.z) / l,
    },
    -q.halfWidth,
    q.halfWidth,
  );
}

/** A zebra's bars at `fr`, from paving edge `t0` to `t1` (m, + = left; `at` gives a bar's own place across). */
function zebraBars(
  tiles: Tiles,
  surf: (x: number, z: number) => number | undefined,
  fr: { x: number; z: number; tx: number; tz: number },
  t0: number,
  t1: number,
  at = (t: number) => t,
): void {
  const l = ZEBRA_LEN / 2;
  const a = t0 + ZEBRA_IN;
  const b = t1 - ZEBRA_IN;
  const n = Math.floor((b - a - ZEBRA_BAR) / ZEBRA_STEP);
  const first = (a + b - n * ZEBRA_STEP) / 2;
  for (let k = 0; k <= n; k++) {
    const u = at(first + k * ZEBRA_STEP);
    const cx = fr.x + fr.tz * u;
    const cz = fr.z - fr.tx * u;
    paintLine(
      tiles,
      surf,
      cx - fr.tx * l,
      cz - fr.tz * l,
      cx + fr.tx * l,
      cz + fr.tz * l,
      ZEBRA_BAR,
      false,
    );
  }
}

/** A painted island's hatch: yellow bars at 45 degrees to its longest edge, this far apart and wide (m). */
const HATCH_STEP = 2.4;
const HATCH_W = 0.3;
/** ... inside a yellow outline this wide (m). */
const OUTLINE_W = 0.15;
/** A plaza crosswalk's NYC ladder: bars LADDER_BAR wide every LADDER_STEP along the crossing, LADDER_LEN long (m). */
const LADDER_STEP = 1.2;
const LADDER_BAR = 0.6;
const LADDER_LEN = 3;

/**
 * A survey plaza's markings: each painted island (NYC planimetric median 360010) as a yellow outline + hatch, each OSM
 * zebra crossing as ladder bars; on the paving under them (plaza field or the road through it), inside the area and
 * off the raised islands.
 */
export function plazaPaint(field: NetField, pl: Plaza, tiles: Tiles): void {
  const raised = pl.islands.filter(
    (il) => il.kind !== 'painted' && il.pts.length >= 6,
  );
  const surf = (x: number, z: number): number | undefined => {
    // (a crossing running on past the area: on the street there, or the city street space)
    // (never on a lawn there: no bars across the grass corner, Kew Gardens 7 420 m)
    if (!inPolygon(pl.area, x, z)) {
      const t = field.top(x, z);
      if (t) return t.surface !== 'grass' ? t.h : undefined;
      return field.underDrawn(x, z);
    }
    if (raised.some((il) => inPolygon(il.pts, x, z))) return undefined;
    let h = field.plazaHeight(x, z);
    if (h === undefined) {
      // (off the plaza's own field: on a road at its level, never one down in the trench below it)
      const t = field.top(x, z)?.h;
      const near = field.plazaNear(x, z);
      if (
        t !== undefined &&
        (near === undefined || Math.abs(t - near) < PLAZA_PAINT_DROP)
      )
        h = t;
    }
    // (on the paving drawn on top where it lies higher than that road: bars under it showed as stubs, Austin St's
    // portal, 7 140 m)
    const top = field.plazaDrawn(x, z, PLAZA_UNDER);
    if (h !== undefined && top !== undefined && top > h) h = top;
    // (no street paint on a parkway lane the survey area reaches over)
    if (h !== undefined && field.limitedAt(x, z, h)) return undefined;
    return h;
  };
  markings(
    tiles,
    surf,
    pl.islands.filter((il) => il.kind === 'painted').map((il) => il.pts),
    pl.crosswalks,
    // (the Queens Blvd junction's channelizing islands are hatched white)
    false,
  );
  tracedLines(tiles, surf, pl.lines);
}

/** Where a traced mark on the street space looks for a lane's edge, up to this step over it (m). */
const MARK_STEP = 0.2;
/** ... and a walk up to this far (m) over it is none there. */
const MARK_WALK = 0.3;
const MARK_BESIDE = [
  [0.4, 0],
  [-0.4, 0],
  [0, 0.4],
  [0, -0.4],
] as const;

/**
 * Painted medians outside the survey plazas (`NetworkDef.paintedMedians`): hatched on the highest paving under them (a
 * street on its deck, not the road below).
 */
export function paintedMedians(
  net: Network,
  field: NetField,
  tiles: Tiles,
): void {
  const own = net.paintedMedians.filter((p) => {
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < p.length; k += 2) {
      cx += p[k];
      cz += p[k + 1];
    }
    cx /= p.length / 2;
    cz /= p.length / 2;
    // (a plaza with painted islands of its own has it already)
    return !net.plazas.some(
      (pl) =>
        pl.islands.some((il) => il.kind === 'painted') &&
        inPolygon(pl.area, cx, cz),
    );
  });
  const surf = streetPaving(field);
  markings(tiles, surf, own, [], true, net.busLanes);
  // (beside a deck the street's paving over a trench wall's top is the city street space's, `streetOver`)
  // (stepping up to a lane's edge halfway there, no stripe broken in two: Union Tpke at Park Lane's bridge)
  // (never on a walk's level where its rounded corner leaves the street, beside a bridge)
  const street = (x: number, z: number) => {
    const h = surf(x, z);
    const u = field.underDrawn(x, z);
    return h !== undefined &&
      u !== undefined &&
      h - u < MARK_WALK &&
      field.top(x, z)?.surface === 'concrete'
      ? undefined
      : h;
  };
  const traced = (x: number, z: number) => {
    const u = field.underDrawn(x, z);
    const h = street(x, z);
    if (u === undefined || (h !== undefined && h >= u - PIT_MIN)) return h;
    let lane = u;
    for (const [dx, dz] of MARK_BESIDE) {
      const q = street(x + dx, z + dz);
      if (q !== undefined && q < u + MARK_STEP) lane = Math.max(lane, q);
    }
    return (u + lane) / 2 + PIT_LIFT;
  };
  for (const m of net.tracedMarks) {
    markings(tiles, traced, [], m.crosswalks ?? []);
    tracedLines(tiles, traced, m.lines ?? []);
  }
}

/** The street's paving at (x, z), its highest one. */
function streetPaving(
  field: NetField,
): (x: number, z: number) => number | undefined {
  // (never across the parkway's lanes or its shoulder to the wall: an outline drawn over the stage road, 6 300 m)
  return (x, z) => {
    const t = field.top(x, z);
    // (nor on the grass of the raised median the hatch runs round)
    if (!t || t.surface === 'grass') return undefined;
    const h = t.h;
    const lim = field.limitedAt(x, z, h, 1.2, 1.5);
    return lim && lim.tpl.rank >= 9 ? undefined : h;
  };
}

/** Lines traced on the aerial: white, or `yellow`, OUTLINE_W wide unless given. */
function tracedLines(
  tiles: Tiles,
  surf: (x: number, z: number) => number | undefined,
  lines: { pts: number[]; yellow?: boolean; width?: number }[],
): void {
  for (const { pts, yellow, width } of lines)
    for (let k = 0; k + 3 < pts.length; k += 2)
      paintLine(
        tiles,
        surf,
        pts[k],
        pts[k + 1],
        pts[k + 2],
        pts[k + 3],
        width ?? OUTLINE_W,
        !!yellow,
      );
}

/** A painted gore's chevrons: this far apart along it (m). */
const CHEVRON_STEP = 4;

/**
 * Painted gores (`NetworkDef.paintedGores`): a white outline and chevrons on the highest paving under them, each
 * chevron's point on the gore's middle line toward its tip, its arms running on to the two edges (NYC gore markings).
 */
export function paintedGores(
  net: Network,
  field: NetField,
  tiles: Tiles,
): void {
  const surf = (x: number, z: number) => field.top(x, z)?.h;
  for (const p of net.paintedGores) {
    const m = p.length / 2;
    if (m < 3) continue;
    for (let k = 0; k < m; k++) {
      const q = (k + 1) % m;
      paintLine(
        tiles,
        surf,
        p[k * 2],
        p[k * 2 + 1],
        p[q * 2],
        p[q * 2 + 1],
        OUTLINE_W,
        false,
      );
    }
    // the gore's axis: from its tip (first vertex) to the middle of the far end
    let fx = 0;
    let fz = 0;
    let far = -1;
    for (let k = 1; k < m; k++) {
      const d = Math.hypot(p[k * 2] - p[0], p[k * 2 + 1] - p[1]);
      if (d > far) far = d;
    }
    let n = 0;
    for (let k = 1; k < m; k++)
      if (Math.hypot(p[k * 2] - p[0], p[k * 2 + 1] - p[1]) > far * 0.8) {
        fx += p[k * 2];
        fz += p[k * 2 + 1];
        n++;
      }
    fx /= n;
    fz /= n;
    const L = Math.hypot(fx - p[0], fz - p[1]);
    if (L < 2) continue;
    const ux = (fx - p[0]) / L;
    const uz = (fz - p[1]) / L;
    // the outline's cross section at d along the axis: [lo, hi] across it (undefined past the outline)
    const across = (d: number): [number, number] | undefined => {
      const ts: number[] = [];
      for (let k = 0; k < m; k++) {
        const q = (k + 1) % m;
        const da = (p[k * 2] - p[0]) * ux + (p[k * 2 + 1] - p[1]) * uz - d;
        const db = (p[q * 2] - p[0]) * ux + (p[q * 2 + 1] - p[1]) * uz - d;
        if (da < 0 === db < 0) continue;
        const f = da / (da - db);
        const x = p[k * 2] + (p[q * 2] - p[k * 2]) * f - p[0];
        const z = p[k * 2 + 1] + (p[q * 2 + 1] - p[k * 2 + 1]) * f - p[1];
        ts.push(-x * uz + z * ux);
      }
      if (ts.length < 2) return undefined;
      return [Math.min(...ts), Math.max(...ts)];
    };
    const at = (d: number, t: number): [number, number] => [
      p[0] + ux * d - uz * t,
      p[1] + uz * d + ux * t,
    ];
    for (let d = CHEVRON_STEP / 2; d < L - 0.5; d += CHEVRON_STEP) {
      const c = across(d);
      if (!c || c[1] - c[0] < 0.6) continue;
      const mid = (c[0] + c[1]) / 2;
      const half = (c[1] - c[0]) / 2 - OUTLINE_W;
      // (the point toward the tip, where traffic meets it; the arms run on away from it at 45 degrees to each edge)
      for (const sg of [-1, 1]) {
        const e = across(d + half);
        if (!e) continue;
        const edge = sg < 0 ? e[0] + OUTLINE_W : e[1] - OUTLINE_W;
        const [ax, az] = at(d, mid);
        const [bx, bz] = at(d + Math.abs(edge - mid), edge);
        paintLine(tiles, surf, ax, az, bx, bz, HATCH_W, false);
      }
    }
  }
}

/** A marking line's sample step and its shortest piece left after the paving clips it (m). */
const PAINT_STEP = 0.3;
const PAINT_MIN_RUN = 0.5;

/** A straight painted line from a to b, `width` wide, on the surface `surf` gives (undefined = none there). */
function paintLine(
  tiles: Tiles,
  surf: (x: number, z: number) => number | undefined,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  width: number,
  yellow: boolean | RGB,
): void {
  const L = Math.hypot(bx - ax, bz - az);
  if (L < PAINT_MIN_RUN) return;
  // (sampled finely: a line never spans land or an island between two paved points; the pieces the paving clips
  // it into are kept from PAINT_MIN_RUN long - no loose bits)
  const n = Math.max(1, Math.ceil(L / PAINT_STEP));
  const ox = (-(bz - az) / L) * (width / 2);
  const oz = ((bx - ax) / L) * (width / 2);
  const acc = tiles.at('paint', ax, az);
  // (a bus lane's red under the lane lines on it)
  const lift = yellow === BUS_RED ? PAINT_LIFT / 2 : PAINT_LIFT;
  const runs: [number, number, number, number][][] = [];
  let run: [number, number, number, number][] | undefined;
  for (let k = 0; k <= n; k++) {
    const x = ax + ((bx - ax) * k) / n;
    const z = az + ((bz - az) * k) / n;
    const h = surf(x, z);
    // (and none across a step in the paving: a kerb, a slab edge)
    if (
      h === undefined ||
      (run && Math.abs(h - run[run.length - 1][2]) > PAINT_STEP * 0.3)
    ) {
      run = undefined;
      if (h === undefined) continue;
    }
    if (!run) runs.push((run = []));
    run.push([x, z, h, (L * k) / n]);
  }
  for (const r of runs) {
    if (r.length < 2 || r[r.length - 1][3] - r[0][3] < PAINT_MIN_RUN) continue;
    let prev: [number, number, number, number] | undefined;
    for (const [x, z, h, s] of r) {
      const d = s / PAINT_TILE;
      const a = acc.v(x - ox, h + lift, z - oz, 0, d, WHITE);
      const b = acc.v(x + ox, h + lift, z + oz, 1, d, WHITE);
      if (yellow) {
        const c = yellow === true ? YELLOW : yellow;
        acc.col.splice(a * 3, 3, ...c);
        acc.col.splice(b * 3, 3, ...c);
      }
      if (prev) {
        // (face up whichever way the line runs)
        const up = (x - prev[2]) * oz - (z - prev[3]) * ox > 0;
        if (up) acc.idx.push(prev[0], prev[1], b, prev[0], b, a);
        else acc.idx.push(prev[0], b, prev[1], prev[0], a, b);
      }
      prev = [a, b, x, z];
    }
  }
}

/** Yellow-hatched painted islands and NYC ladder crosswalks on the surface `surf` gives (undefined = none there). */
export function markings(
  tiles: Tiles,
  surf: (x: number, z: number) => number | undefined,
  painted: number[][],
  crosswalks: number[][],
  hatchYellow = true,
  bus: number[][] = [],
): void {
  const line = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    width: number,
    yellow: boolean | RGB,
  ) => paintLine(tiles, surf, ax, az, bx, bz, width, yellow);
  for (const [ax, az, bx, bz, w] of bus) line(ax, az, bx, bz, w, BUS_RED);
  for (const p of painted) {
    if (p.length < 6) continue;
    const m = p.length / 2;
    let best = 0;
    let dir = 0;
    for (let k = 0; k < m; k++) {
      const q = (k + 1) % m;
      const dx = p[q * 2] - p[k * 2];
      const dz = p[q * 2 + 1] - p[k * 2 + 1];
      const l = Math.hypot(dx, dz);
      if (l > best) {
        best = l;
        dir = Math.atan2(dz, dx);
      }
      line(
        p[k * 2],
        p[k * 2 + 1],
        p[q * 2],
        p[q * 2 + 1],
        OUTLINE_W,
        hatchYellow,
      );
    }
    // hatch lines across the island at 45 degrees: each cut by the outline into its inside runs
    const hx = Math.cos(dir + Math.PI / 4);
    const hz = Math.sin(dir + Math.PI / 4);
    const nx = -hz;
    const nz = hx;
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < m; k++) {
      const o = p[k * 2] * nx + p[k * 2 + 1] * nz;
      lo = Math.min(lo, o);
      hi = Math.max(hi, o);
    }
    for (let o = lo + HATCH_STEP / 2; o < hi; o += HATCH_STEP) {
      const ts: number[] = [];
      for (let k = 0; k < m; k++) {
        const q = (k + 1) % m;
        const oa = p[k * 2] * nx + p[k * 2 + 1] * nz - o;
        const ob = p[q * 2] * nx + p[q * 2 + 1] * nz - o;
        if (oa < 0 === ob < 0) continue;
        const f = oa / (oa - ob);
        const x = p[k * 2] + (p[q * 2] - p[k * 2]) * f;
        const z = p[k * 2 + 1] + (p[q * 2 + 1] - p[k * 2 + 1]) * f;
        ts.push(x * hx + z * hz);
      }
      ts.sort((a, b) => a - b);
      for (let k = 0; k + 1 < ts.length; k += 2) {
        const t0 = ts[k] + OUTLINE_W;
        const t1 = ts[k + 1] - OUTLINE_W;
        if (t1 - t0 < 0.3) continue;
        line(
          nx * o + hx * t0,
          nz * o + hz * t0,
          nx * o + hx * t1,
          nz * o + hz * t1,
          HATCH_W,
          hatchYellow,
        );
      }
    }
  }
  for (const cw of crosswalks) {
    for (let k = 0; k + 3 < cw.length; k += 2) {
      const [ax, az, bx, bz] = [cw[k], cw[k + 1], cw[k + 2], cw[k + 3]];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      const ux = (bx - ax) / L;
      const uz = (bz - az) / L;
      for (let d = LADDER_STEP / 2; d < L; d += LADDER_STEP) {
        const x = ax + ux * d;
        const z = az + uz * d;
        const h = LADDER_LEN / 2;
        line(x + uz * h, z - ux * h, x - uz * h, z + ux * h, LADDER_BAR, false);
      }
    }
  }
}

/** A crosswalk keeps its bars only with at least this share of them on paving end to end. */
const CROSSING_KEEP = 0.6;
