import { convexHull, inPolygon, polygonDistance } from './alignment';

/**
 * Junction geometry of the v2 road engine (the Cities: Skylines idea: the node owns the intersection, the ways are cut
 * back to it). An arm is a way leaving a node; the facing kerb lines of neighbouring arms meet at a corner, rounded by
 * a kerb return; each arm stops where its corners need it to (its `cut`); the polygon through the arm ends and the kerb
 * returns is the one paved surface of the junction. Divided roads crossing give several nodes a few metres apart: those
 * are merged into one cluster whose polygon is the hull of its arms' ends. Pure.
 */

export interface ArmGeo {
  /** Node position the arm leaves from. */
  ox: number;
  oz: number;
  /** Unit direction away from the node and its left normal (left = (dz, -dx)). */
  dx: number;
  dz: number;
  /** Pavement half widths left / right of the arm direction (m, to the kerb face). */
  hwL: number;
  hwR: number;
  /** Width of the paved side strip (kerb + lawn + sidewalk) beyond the kerb face, left / right (0 = none). */
  swL: number;
  swR: number;
  /** Kerb return radius at this arm's corners (m). */
  radius: number;
  /** A wide sweeping corner (`NetworkDef.sweepingCorners`): its arc in short steps. */
  sweeping?: boolean;
  /** Longest cut allowed (m). */
  maxCut: number;
  /** Result: distance from the node where the arm's own surface stops. */
  cut: number;
  /**
   * The way's own pavement edge point at distance c from the node, `extra` m past the kerb face on the arm's left (+1)
   * / right (-1): where the way's side strip starts (it runs square to the way, not to the arm's aimed line).
   */
  end?: (side: 1 | -1, c: number, extra: number) => [number, number];
}

export interface CornerGeo {
  /** Sidewalk corner outline (flat x, z): the first `kerbN` points are the kerb line (junction side). */
  poly: number[];
  kerbN: number;
  /** The two arms (indices into the junction's arm list) it joins. */
  a: number;
  b: number;
}

/** Mean width (m) under which a long chord corner is a sliver, not a corner (`clusterOutline`). */
const SLIVER_W = 0.6;

/** A chord corner with more than this share of its area on the cluster's paving stands in the road (`clusterOutline`). */
const ON_PAVING = 0.85;

/** The share of polygon p's area (sampled every 0.25 m) inside the paved outline. */
function pavedShare(p: number[], paved: number[]): number {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let k = 0; k < p.length; k += 2) {
    x0 = Math.min(x0, p[k]);
    x1 = Math.max(x1, p[k]);
    z0 = Math.min(z0, p[k + 1]);
    z1 = Math.max(z1, p[k + 1]);
  }
  let n = 0;
  let on = 0;
  for (let x = x0; x <= x1; x += 0.25)
    for (let z = z0; z <= z1; z += 0.25) {
      if (!inPolygon(p, x, z)) continue;
      n++;
      if (inPolygon(paved, x, z)) on++;
    }
  return n ? on / n : 0;
}

const leftX = (a: ArmGeo) => a.dz;
const leftZ = (a: ArmGeo) => -a.dx;

/** Math angle of an arm (ccw, north up): x east, z south. */
export function armAngle(a: { dx: number; dz: number }): number {
  return Math.atan2(-a.dz, a.dx);
}

/** Intersection of p + d t and q + e u: [t, u] or undefined when (nearly) parallel. */
function intersect(
  px: number,
  pz: number,
  dx: number,
  dz: number,
  qx: number,
  qz: number,
  ex: number,
  ez: number,
): [number, number] | undefined {
  const det = dx * -ez - dz * -ex;
  if (Math.abs(det) < 1e-6) return undefined;
  const rx = qx - px;
  const rz = qz - pz;
  const t = (rx * -ez - rz * -ex) / det;
  const u = (dx * rz - dz * rx) / det;
  return [t, u];
}

/** A point on an arm's left (+1) / right (-1) kerb line `c` m from its node. */
function edgePt(
  a: ArmGeo,
  side: 1 | -1,
  c: number,
  extra = 0,
): [number, number] {
  const hw = (side > 0 ? a.hwL : a.hwR) + extra;
  return [
    a.ox + a.dx * c + side * leftX(a) * hw,
    a.oz + a.dz * c + side * leftZ(a) * hw,
  ];
}

/** An arm's edge point at its cut: on its way's own edge where the arm knows it (`ArmGeo.end`). */
function cutPt(a: ArmGeo, side: 1 | -1, extra = 0): [number, number] {
  return a.end?.(side, a.cut, extra) ?? edgePt(a, side, a.cut, extra);
}

interface Gap {
  /** ccw gap between arm i and the next arm j (rad). */
  gap: number;
  /** Kerb corner on arm i's left / arm j's right line: distances along each arm, or undefined. */
  t?: number;
  u?: number;
  /** Fillet tangent length. */
  tl: number;
  kind: 'inner' | 'straight' | 'outer' | 'merge';
}

function gapsOf(arms: ArmGeo[]): Gap[] {
  const n = arms.length;
  const out: Gap[] = [];
  for (let i = 0; i < n; i++) {
    const a = arms[i];
    const b = arms[(i + 1) % n];
    let gap = armAngle(b) - armAngle(a);
    while (gap <= 1e-6) gap += Math.PI * 2;
    if (n === 1) gap = Math.PI * 2;
    const deg = (gap * 180) / Math.PI;
    if (deg > 165 && deg < 195) {
      out.push({ gap, kind: 'straight', tl: 0 });
      continue;
    }
    // Two arms leaving almost side by side (a ramp splitting off, a divided road's carriageways): their kerb lines
    // meet far out - no corner, the junction closes with a chord and the arms run on side by side.
    if (deg < 28) {
      out.push({ gap, kind: 'merge', tl: 0 });
      continue;
    }
    const [lx, lz] = edgePt(a, 1, 0);
    const [rx, rz] = edgePt(b, -1, 0);
    const hit = intersect(lx, lz, a.dx, a.dz, rx, rz, b.dx, b.dz);
    if (deg <= 165) {
      const r = Math.min(a.radius, b.radius);
      const tl = r / Math.tan(gap / 2);
      if (!hit) {
        out.push({ gap, kind: 'inner', t: a.maxCut, u: b.maxCut, tl: 0 });
        continue;
      }
      out.push({
        gap,
        kind: 'inner',
        t: Math.max(0, hit[0]),
        u: Math.max(0, hit[1]),
        tl: Math.min(tl, 12),
      });
    } else {
      // outer (reflex) corner: the facing lines meet behind the node
      const ok =
        hit &&
        hit[0] <= 0.5 &&
        hit[1] <= 0.5 &&
        hit[0] > -3 * Math.max(a.hwL, b.hwR) - 4 &&
        hit[1] > -3 * Math.max(a.hwL, b.hwR) - 4;
      out.push({
        gap,
        kind: 'outer',
        t: ok ? hit![0] : undefined,
        u: ok ? hit![1] : undefined,
        tl: 0,
      });
    }
  }
  return out;
}

/** Sort arms ccw. */
export function sortArms<T extends { dx: number; dz: number }>(arms: T[]): T[] {
  return [...arms].sort((p, q) => armAngle(p) - armAngle(q));
}

/**
 * Cuts of a single-node junction's arms (ccw-sorted `arms`, all leaving the same node): each arm stops past its kerb
 * corners + the kerb returns. Writes `cut`.
 */
export function junctionCuts(arms: ArmGeo[]): void {
  const n = arms.length;
  const gaps = gapsOf(arms);
  for (const a of arms) a.cut = 1;
  for (let i = 0; i < n; i++) {
    const g = gaps[i];
    const a = arms[i];
    const b = arms[(i + 1) % n];
    if (g.kind === 'inner') {
      a.cut = Math.max(a.cut, (g.t ?? 0) + g.tl + 0.5);
      b.cut = Math.max(b.cut, (g.u ?? 0) + g.tl + 0.5);
    }
  }
  for (let i = 0; i < n; i++) {
    const g = gaps[i];
    if (g.kind !== 'merge') continue;
    // the pair must at least clear each other's half width before they part
    const a = arms[i];
    const b = arms[(i + 1) % n];
    const need = Math.min(8, Math.max(a.hwL, b.hwR) + 1);
    a.cut = Math.max(a.cut, need);
    b.cut = Math.max(b.cut, need);
  }
  for (const a of arms) a.cut = Math.min(a.cut, a.maxCut, 30);
}

function bezier(
  p: [number, number],
  c: [number, number],
  q: [number, number],
  steps: number,
): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 1; k < steps; k++) {
    const t = k / steps;
    const a = (1 - t) * (1 - t);
    const b = 2 * (1 - t) * t;
    const d = t * t;
    out.push([a * p[0] + b * c[0] + d * q[0], a * p[1] + b * c[1] + d * q[1]]);
  }
  return out;
}

/**
 * Outline of a single-node junction (arms ccw-sorted, `cut` set): for each arm its right / left kerb points at the cut,
 * then the kerb return to the next arm. Also the sidewalk corners between arms that both have a side strip there.
 */
export function junctionOutline(arms: ArmGeo[]): {
  poly: number[];
  corners: CornerGeo[];
} {
  const n = arms.length;
  const gaps = gapsOf(arms);
  const poly: number[] = [];
  const corners: CornerGeo[] = [];
  for (let i = 0; i < n; i++) {
    const a = arms[i];
    const b = arms[(i + 1) % n];
    const g = gaps[i];
    // (the arm's end on its way's own edge points: the way's surface starts square to the way, not to the arm's aimed
    // line - no wedge of bare ground between them, Kew Gardens 7 000 m)
    const aR = cutPt(a, -1);
    const aL = cutPt(a, 1);
    poly.push(aR[0], aR[1], aL[0], aL[1]);
    // kerb path from a's left end to b's right end (exclusive)
    const path: [number, number][] = [];
    if (g.kind === 'inner' && g.t !== undefined && g.u !== undefined) {
      const ts = Math.min(a.cut, g.t + g.tl);
      const us = Math.min(b.cut, g.u + g.tl);
      const p0 = edgePt(a, 1, ts);
      const p1 = edgePt(b, -1, us);
      const c = edgePt(a, 1, g.t);
      if (ts < a.cut - 0.05) path.push(p0);
      path.push(...bezier(p0, c, p1, a.sweeping ? 18 : 7));
      if (us < b.cut - 0.05) path.push(p1);
    } else if (g.kind === 'outer' && g.t !== undefined) {
      path.push(edgePt(a, 1, g.t));
    }
    for (const p of path) poly.push(p[0], p[1]);
    // sidewalk corner
    if (a.swL > 0 && b.swR > 0 && (g.kind === 'inner' || g.kind === 'outer')) {
      // (the outer ends on the ways' own side strips: an arm aimed off its way's line left a wedge of bare ground
      // between the corner and the sidewalk, Kew Gardens 7 000 m)
      const aLo = cutPt(a, 1, a.swL);
      const bRo = cutPt(b, -1, b.swR);
      const [ox, oz] = edgePt(a, 1, 0, a.swL);
      const [qx, qz] = edgePt(b, -1, 0, b.swR);
      const hit = intersect(ox, oz, a.dx, a.dz, qx, qz, b.dx, b.dz);
      const cp: number[] = [aL[0], aL[1]];
      for (const p of path) cp.push(p[0], p[1]);
      const bR = cutPt(b, -1);
      cp.push(bR[0], bR[1], bRo[0], bRo[1]);
      if (
        hit &&
        hit[0] > -6 &&
        hit[0] < a.cut + 2 &&
        hit[1] > -6 &&
        hit[1] < b.cut + 2
      )
        cp.push(ox + a.dx * hit[0], oz + a.dz * hit[0]);
      cp.push(aLo[0], aLo[1]);
      if (simple(cp) && Math.abs(area(cp)) > 0.3)
        corners.push({
          poly: cp,
          a: i,
          b: (i + 1) % n,
          kerbN: path.length + 2,
        });
    } else if (a.swL > 0 && b.swR > 0 && g.kind === 'straight') {
      // a straight continuation (a class / width change): bridge the two sidewalks
      const aLo = cutPt(a, 1, a.swL);
      const bR = cutPt(b, -1);
      const bRo = cutPt(b, -1, b.swR);
      const cp = [aL[0], aL[1], bR[0], bR[1], bRo[0], bRo[1], aLo[0], aLo[1]];
      if (simple(cp) && Math.abs(area(cp)) > 0.3)
        corners.push({ poly: cp, a: i, b: (i + 1) % n, kerbN: 2 });
    }
  }
  return { poly, corners };
}

/** Signed area (math ccw > 0 with x east, z south flipped). */
export function area(p: number[]): number {
  let a = 0;
  const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++)
    a += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1];
  return a / 2;
}

/** No two non-adjacent edges cross. */
export function simple(p: number[]): boolean {
  const n = p.length / 2;
  if (n < 3) return false;
  const seg = (i: number) => [
    p[i * 2],
    p[i * 2 + 1],
    p[((i + 1) % n) * 2],
    p[((i + 1) % n) * 2 + 1],
  ];
  const cross = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
  ) => (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  for (let i = 0; i < n; i++) {
    const [a1, a2, b1, b2] = seg(i);
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [c1, c2, d1, d2] = seg(j);
      const d1x = cross(a1, a2, b1, b2, c1, c2);
      const d2x = cross(a1, a2, b1, b2, d1, d2);
      const d3x = cross(c1, c2, d1, d2, a1, a2);
      const d4x = cross(c1, c2, d1, d2, b1, b2);
      if (d1x * d2x < -1e-9 && d3x * d4x < -1e-9) return false;
    }
  }
  return true;
}

/**
 * Cluster of nodes (a divided road crossing another): arms leave from different nodes. The polygon is the hull of every
 * arm's kerb ends; an arm whose end still lies inside the hull is cut further back until it leaves it (else its own
 * surface would lie under the junction's). Corners: chords between neighbouring arms (sorted round the centroid).
 */
export function clusterOutline(
  arms: ArmGeo[],
  grow = true,
  paved?: number[],
): {
  poly: number[];
  corners: CornerGeo[];
} {
  let hull: [number, number][] = [];
  for (let round = 0; round < (grow ? 3 : 1); round++) {
    const pts: [number, number][] = [];
    for (const a of arms) {
      pts.push(edgePt(a, 1, a.cut), edgePt(a, -1, a.cut));
      pts.push([a.ox, a.oz]);
    }
    hull = convexHull(pts);
    if (!grow) break;
    const flat = hull.flat();
    let moved = false;
    for (const a of arms) {
      for (let k = 0; k < 40 && a.cut < a.maxCut; k++) {
        const l = edgePt(a, 1, a.cut);
        const r = edgePt(a, -1, a.cut);
        const inside = (q: [number, number]) =>
          inPolygon(flat, q[0], q[1]) &&
          polygonDistance(flat, q[0], q[1]) > 0.4;
        if (!inside(l) && !inside(r)) break;
        a.cut += 0.5;
        moved = true;
      }
    }
    if (!moved) break;
  }
  const poly = hull.flat();
  // corners between arms sorted round the centroid
  let cx = 0;
  let cz = 0;
  for (const a of arms) {
    cx += a.ox;
    cz += a.oz;
  }
  cx /= arms.length;
  cz /= arms.length;
  const ang = (a: ArmGeo) => {
    const [x, z] = [a.ox + a.dx * a.cut, a.oz + a.dz * a.cut];
    return Math.atan2(-(z - cz), x - cx);
  };
  const order = arms
    .map((_, i) => i)
    .sort((p, q) => ang(arms[p]) - ang(arms[q]));
  const corners: CornerGeo[] = [];
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    const j = order[(k + 1) % order.length];
    const a = arms[i];
    const b = arms[j];
    if (a.swL <= 0 || b.swR <= 0) continue;
    const aL = edgePt(a, 1, a.cut);
    const aLo = edgePt(a, 1, a.cut, a.swL);
    const bR = edgePt(b, -1, b.cut);
    const bRo = edgePt(b, -1, b.cut, b.swR);
    const [ox, oz] = edgePt(a, 1, 0, a.swL);
    const [qx, qz] = edgePt(b, -1, 0, b.swR);
    const hit = intersect(ox, oz, a.dx, a.dz, qx, qz, b.dx, b.dz);
    // only between arms that face each other across open ground (a short chord)
    if (Math.hypot(bR[0] - aL[0], bR[1] - aL[1]) > 40) continue;
    const tail: number[] = [bRo[0], bRo[1]];
    if (
      hit &&
      hit[0] > -6 &&
      hit[0] < a.cut + 2 &&
      hit[1] > -6 &&
      hit[1] < b.cut + 2
    )
      tail.push(ox + a.dx * hit[0], oz + a.dz * hit[0]);
    tail.push(aLo[0], aLo[1]);
    // the kerb follows the paved outline (its kerb returns) where it can, else the chord
    const kerb = paved ? kerbAlong(paved, a, b, aL, bR) : undefined;
    const chordCp = [aL[0], aL[1], bR[0], bR[1], ...tail];
    let cp = kerb ? [...kerb, ...tail] : chordCp;
    let kerbN = (kerb?.length ?? 4) / 2;
    if (
      kerb &&
      !(
        simple(cp) &&
        Math.abs(area(cp)) > 0.3 &&
        Math.abs(area(cp)) < Math.abs(area(chordCp)) * 1.5 + 4 &&
        !overPaving(cp, paved!)
      )
    ) {
      cp = chordCp;
      kerbN = 2;
    }
    // (a chord corner over twice a kerb return's length that is only a sliver - under SLIVER_W m wide on average - is
    // a strip of sidewalk drawn across the junction, not a corner: X2's 27 m one)
    const chord = Math.hypot(bR[0] - aL[0], bR[1] - aL[1]);
    if (
      kerbN === 2 &&
      chord > Math.PI * Math.max(a.radius, b.radius) &&
      Math.abs(area(cp)) / chord < SLIVER_W
    )
      continue;
    // (nor one lying almost wholly on the cluster's own paving: a wedge of sidewalk standing in the middle of the
    // junction, X2's 17 m one between the ramp and Cypress Hills St - a corner along the paving's edge keeps)
    if (kerbN === 2 && paved && pavedShare(cp, paved) > ON_PAVING) continue;
    if (simple(cp) && Math.abs(area(cp)) > 0.3)
      corners.push({ poly: cp, a: i, b: j, kerbN });
  }
  return { poly, corners };
}

/**
 * The paved outline's run from arm a's left kerb end to arm b's right kerb end (the shorter way round), starting at
 * `aL` and ending at `bR`: the kerb line of the sidewalk corner between them. Undefined when the run strays (longer
 * than 1.6x the chord + 3 m: a kerb return, not a walk round an arm).
 */
function kerbAlong(
  paved: number[],
  a: ArmGeo,
  b: ArmGeo,
  aL: [number, number],
  bR: [number, number],
): number[] | undefined {
  const n = paved.length / 2;
  if (n < 3) return undefined;
  const near = (q: [number, number]) => {
    let bi = 0;
    let bd = Infinity;
    for (let k = 0; k < n; k++) {
      const d = Math.hypot(paved[k * 2] - q[0], paved[k * 2 + 1] - q[1]);
      if (d < bd) {
        bd = d;
        bi = k;
      }
    }
    return [bi, bd] as const;
  };
  const [ia, da] = near(aL);
  const [ib, db] = near(bR);
  if (da > 2 || db > 2 || ia === ib) return undefined;
  const walk = (step: 1 | -1) => {
    const pts: number[] = [];
    let len = 0;
    let px = aL[0];
    let pz = aL[1];
    for (let k = ia; ; k = (k + step + n) % n) {
      if (k !== ia && k !== ib) {
        const x = paved[k * 2];
        const z = paved[k * 2 + 1];
        len += Math.hypot(x - px, z - pz);
        pts.push(x, z);
        px = x;
        pz = z;
      }
      if (k === ib) break;
    }
    len += Math.hypot(bR[0] - px, bR[1] - pz);
    return { pts, len };
  };
  const f = walk(1);
  const r = walk(-1);
  const w = f.len <= r.len ? f : r;
  const chord = Math.hypot(bR[0] - aL[0], bR[1] - aL[1]);
  if (w.len > chord * 1.6 + 3) return undefined;
  // drop the arm-end lip points past either cut (they lie on the arms' own surfaces)
  const along = (g: ArmGeo, x: number, z: number) =>
    (x - g.ox) * g.dx + (z - g.oz) * g.dz;
  const pts = w.pts;
  while (pts.length >= 2 && along(a, pts[0], pts[1]) > a.cut - 0.05)
    pts.splice(0, 2);
  while (
    pts.length >= 2 &&
    along(b, pts[pts.length - 2], pts[pts.length - 1]) > b.cut - 0.05
  )
    pts.splice(pts.length - 2, 2);
  return [aL[0], aL[1], ...pts, bR[0], bR[1]];
}

/** More than 4 % of polygon `p` (sampled on a 0.5 m grid) lies on the paved outline `paved`. */
function overPaving(p: number[], paved: number[]): boolean {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (let k = 0; k < p.length; k += 2) {
    x0 = Math.min(x0, p[k]);
    x1 = Math.max(x1, p[k]);
    z0 = Math.min(z0, p[k + 1]);
    z1 = Math.max(z1, p[k + 1]);
  }
  let n = 0;
  let on = 0;
  for (let z = z0 + 0.25; z < z1; z += 0.5)
    for (let x = x0 + 0.25; x < x1; x += 0.5) {
      if (!inPolygon(p, x, z)) continue;
      n++;
      if (inPolygon(paved, x, z) && polygonDistance(paved, x, z) > 0.3) on++;
    }
  return n > 0 && on > n * 0.04;
}

/** A notch in a paved outline narrower than this at its mouth (m) is paved over (`closeSlots`). */
const SLOT_W = 1.6;

/**
 * Narrow slots in a cluster's paved outline - the land between two arms running side by side into it (a ramp pair's
 * median, R2-1), at most SLOT_W across at the mouth and deeper than twice that - paved: the strip between them ends at
 * the junction's edge instead of running into its paving as a dirt groove.
 */
export function closeSlots(poly: number[]): number[] {
  let p = poly;
  for (let guard = 0; guard < 20; guard++) {
    const n = p.length / 2;
    if (n < 6) return p;
    const a0 = Math.abs(area(p));
    let done = true;
    for (let i = 0; i < n && done; i++) {
      let len = 0;
      for (let k = 1; k <= Math.min(16, n - 3); k++) {
        const j = (i + k) % n;
        const q = (i + k - 1) % n;
        len += Math.hypot(p[j * 2] - p[q * 2], p[j * 2 + 1] - p[q * 2 + 1]);
        if (k < 2) continue;
        const gap = Math.hypot(
          p[j * 2] - p[i * 2],
          p[j * 2 + 1] - p[i * 2 + 1],
        );
        if (gap > SLOT_W || len < gap * 2 + 2) continue;
        const mx = (p[i * 2] + p[j * 2]) / 2;
        const mz = (p[i * 2 + 1] + p[j * 2 + 1]) / 2;
        if (inPolygon(p, mx, mz)) continue;
        // drop the vertices between i and j
        const out: number[] = [];
        for (let m = 0; m < n; m++) {
          const d = (m - i + n) % n;
          if (d > 0 && d < k) continue;
          out.push(p[m * 2], p[m * 2 + 1]);
        }
        if (simple(out) && Math.abs(area(out)) > a0) {
          p = out;
          done = false;
          break;
        }
      }
    }
    if (done) return p;
  }
  return p;
}

/**
 * Kerb returns on a cluster's paved outline: every inside corner (a notch where two kerb lines meet, reflex for the
 * paving) is rounded with a fillet of the nearest arm's kerb return radius (3-6 m by class), shortened so it never
 * takes more than 45 % of either edge. Paving only grows (the fillet sits in the notch). Corners opening wider than
 * 165 deg (nearly straight) or narrower than 30 deg (a gore or a median slot between side-by-side arms) stay sharp.
 */
export function filletOutline(raw: number[], arms: ArmGeo[]): number[] {
  const poly = closeSlots(raw);
  const n = poly.length / 2;
  if (n < 4) return poly;
  const ccw = area(poly) > 0;
  const out: number[] = [];
  const radiusAt = (x: number, z: number): number => {
    let best = Infinity;
    let r = 3;
    for (const a of arms) {
      // distance to the arm's centre line from its node to its cut
      const t = Math.max(
        0,
        Math.min(a.cut, (x - a.ox) * a.dx + (z - a.oz) * a.dz),
      );
      const d = Math.hypot(a.ox + a.dx * t - x, a.oz + a.dz * t - z);
      if (d < best) {
        best = d;
        r = a.radius;
      }
    }
    return Math.min(6, r);
  };
  for (let i = 0; i < n; i++) {
    const px = poly[((i + n - 1) % n) * 2];
    const pz = poly[((i + n - 1) % n) * 2 + 1];
    const vx = poly[i * 2];
    const vz = poly[i * 2 + 1];
    const nx = poly[((i + 1) % n) * 2];
    const nz = poly[((i + 1) % n) * 2 + 1];
    const lu = Math.hypot(px - vx, pz - vz);
    const lw = Math.hypot(nx - vx, nz - vz);
    const cr = (vx - px) * (nz - vz) - (vz - pz) * (nx - vx);
    // reflex for the paving: turns against the ring's winding
    const reflex = ccw ? cr < -1e-9 : cr > 1e-9;
    if (!reflex || lu < 0.3 || lw < 0.3) {
      out.push(vx, vz);
      continue;
    }
    const ux = (px - vx) / lu;
    const uz = (pz - vz) / lu;
    const wx = (nx - vx) / lw;
    const wz = (nz - vz) / lw;
    const open = Math.acos(Math.max(-1, Math.min(1, ux * wx + uz * wz)));
    const deg = (open * 180) / Math.PI;
    if (deg > 165 || deg < 30) {
      out.push(vx, vz);
      continue;
    }
    const t = Math.min(
      radiusAt(vx, vz) / Math.tan(open / 2),
      0.45 * lu,
      0.45 * lw,
    );
    if (t < 0.25) {
      out.push(vx, vz);
      continue;
    }
    const a: [number, number] = [vx + ux * t, vz + uz * t];
    const b: [number, number] = [vx + wx * t, vz + wz * t];
    out.push(a[0], a[1]);
    for (const q of bezier(a, [vx, vz], b, 6)) out.push(q[0], q[1]);
    out.push(b[0], b[1]);
  }
  return out;
}

/**
 * Outline of the union of several polygons (a cluster: its nodes' own junction polygons, the short ways between them and
 * a lip into each arm): rasterised at `cell` m, the outer boundary traced (Moore neighbourhood) and simplified. Holes are
 * filled. Robust for any arrangement of overlapping polygons.
 */
export function unionOutline(polys: number[][], cell = 0.4): number[] {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const p of polys)
    for (let k = 0; k < p.length; k += 2) {
      minX = Math.min(minX, p[k]);
      maxX = Math.max(maxX, p[k]);
      minZ = Math.min(minZ, p[k + 1]);
      maxZ = Math.max(maxZ, p[k + 1]);
    }
  if (!Number.isFinite(minX)) return [];
  minX -= cell * 2;
  minZ -= cell * 2;
  const nx = Math.ceil((maxX - minX) / cell) + 4;
  const nz = Math.ceil((maxZ - minZ) / cell) + 4;
  const occ = new Uint8Array(nx * nz);
  for (const p of polys) {
    let a = Infinity;
    let b = -Infinity;
    let c = Infinity;
    let d = -Infinity;
    for (let k = 0; k < p.length; k += 2) {
      a = Math.min(a, p[k]);
      b = Math.max(b, p[k]);
      c = Math.min(c, p[k + 1]);
      d = Math.max(d, p[k + 1]);
    }
    const i0 = Math.max(0, Math.floor((a - minX) / cell));
    const i1 = Math.min(nx - 1, Math.ceil((b - minX) / cell));
    const j0 = Math.max(0, Math.floor((c - minZ) / cell));
    const j1 = Math.min(nz - 1, Math.ceil((d - minZ) / cell));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        if (occ[j * nx + i]) continue;
        if (inPolygon(p, minX + (i + 0.5) * cell, minZ + (j + 0.5) * cell))
          occ[j * nx + i] = 1;
      }
  }
  // largest component only
  const comp = new Int32Array(nx * nz).fill(-1);
  let best = -1;
  let bestSize = 0;
  let id = 0;
  const stack: number[] = [];
  for (let k = 0; k < occ.length; k++) {
    if (!occ[k] || comp[k] >= 0) continue;
    let size = 0;
    stack.push(k);
    comp[k] = id;
    while (stack.length) {
      const q = stack.pop()!;
      size++;
      const i = q % nx;
      const j = (q - i) / nx;
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
        const r = jj * nx + ii;
        if (occ[r] && comp[r] < 0) {
          comp[r] = id;
          stack.push(r);
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      best = id;
    }
    id++;
  }
  const on = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < nx && j < nz && comp[j * nx + i] === best;
  // start: the first cell of the component scanning rows
  let si = -1;
  let sj = -1;
  for (let k = 0; k < occ.length && si < 0; k++)
    if (comp[k] === best) {
      si = k % nx;
      sj = (k - si) / nx;
    }
  if (si < 0) return [];
  // Moore neighbourhood tracing (clockwise in grid coordinates)
  const dirs = [
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
  ];
  const pts: [number, number][] = [];
  let ci = si;
  let cj = sj;
  let back = 0; // came from the west
  for (let guard = 0; guard < nx * nz * 4; guard++) {
    pts.push([minX + (ci + 0.5) * cell, minZ + (cj + 0.5) * cell]);
    let found = false;
    for (let k = 0; k < 8; k++) {
      const d = (back + 1 + k) % 8;
      const ii = ci + dirs[d][0];
      const jj = cj + dirs[d][1];
      if (on(ii, jj)) {
        back = (d + 4) % 8;
        ci = ii;
        cj = jj;
        found = true;
        break;
      }
    }
    if (!found || (ci === si && cj === sj)) break;
  }
  if (pts.length < 3) return [];
  return simplifyClosed(pts, cell * 0.95).flat();
}

/** Douglas-Peucker on a closed ring. */
function simplifyClosed(
  pts: [number, number][],
  tol: number,
): [number, number][] {
  const n = pts.length;
  // split at the point farthest from the first
  let far = 0;
  let fd = -1;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[far] = 1;
  const dp = (a: number, b: number) => {
    // chain a..b (indices mod n, b > a in unwrapped terms)
    let best = -1;
    let bi = -1;
    const [ax, az] = pts[a % n];
    const [bx, bz] = pts[b % n];
    const ex = bx - ax;
    const ez = bz - az;
    const l = Math.hypot(ex, ez) || 1e-9;
    for (let k = a + 1; k < b; k++) {
      const [px, pz] = pts[k % n];
      const d = Math.abs((px - ax) * ez - (pz - az) * ex) / l;
      if (d > best) {
        best = d;
        bi = k;
      }
    }
    if (best > tol && bi > 0) {
      keep[bi % n] = 1;
      dp(a, bi);
      dp(bi, b);
    }
  };
  dp(0, far);
  dp(far, n);
  return pts.filter((_, i) => keep[i]);
}
