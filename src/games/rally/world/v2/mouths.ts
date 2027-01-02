import {
  type Alignment,
  cutAt,
  NOT_NEARER,
  type Projection,
  projectOnSegment,
  sampleAt,
} from './alignment';
import type { Way } from './network';
import { scaleAt } from './network';

/**
 * Side-road mouths on the stage road: where a side road ends at the stage road's edge (a T, `Network.buildJunctions`)
 * its gravel opens out in a curve on each side onto the stage road's edge instead of ending square on the verge. Each
 * corner is a circular arc tangent to the side road's edge and to the stage road's edge, reaching back from the corner
 * along both as far as the map measured for that corner (`NetworkDef.mouthCorners`, aerial photos: some corners are
 * square, some round off half a metre, some sweep wide), or else MOUTH_REACH m (a tight curve on the acute side of a
 * skewed T, a gentle one on the obtuse side). The mouth's paving
 * reaches MOUTH_UNDER m in under the stage road's edge, so the stage road's ragged edge mixes the two gravels.
 */

/** How far each corner's curve reaches back along the side road and along the stage road's edge (m). */
export const MOUTH_REACH = 5;
/** How far the mouth reaches in under the stage road's edge (m): hidden under its opaque paving. */
export const MOUTH_UNDER = 0.6;

export interface Corner {
  /** Where the side road's edge meets the stage road's edge. */
  kx: number;
  kz: number;
  /** The arc's centre and radius. */
  cx: number;
  cz: number;
  r: number;
  /** The way the corner's curve runs along the stage road's edge: +1 towards higher stations (the corner after the side road). */
  along: 1 | -1;
  /** Tangent points: on the side road's edge (a) and on the stage road's edge (e). */
  ax: number;
  az: number;
  ex: number;
  ez: number;
}

export interface StageMouth {
  way: Way;
  atEnd: boolean;
  /** The side road's own ribbon starts this far from its end (m along it): the mouth is drawn from there on. */
  start: number;
  /** Half widths of the side road's pavement at its end, left / right of its own direction (m). */
  hl: number;
  hr: number;
  corners: Corner[];
  /**
   * Asphalt (`mouthSurface`: the side road's own paving fills the gap to the stage road's edge and the two curves, its
   * ribbon untouched, `start` = its cut); otherwise gravel, the ribbon drawn only from `start` on.
   */
  paved?: boolean;
  /** A paved one stops at the foot of a bank (`NetworkDef.mouthCorners` `bank`). */
  bank?: boolean;
  /** The stage road: sample range searched for projections, and the side of it the mouth lies on (+1 left). */
  i0: number;
  i1: number;
  side: 1 | -1;
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

const pr: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };

/** Nearest projection of (x, z) on samples i0..i1 of an alignment. */
function project(
  al: Alignment,
  i0: number,
  i1: number,
  x: number,
  z: number,
  out: Projection,
): Projection {
  let best = Infinity;
  const p: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
  const { x: X, z: Z } = al;
  for (let i = Math.max(0, i0); i < Math.min(al.n - 1, i1); i++) {
    // (plainly farther than the nearest so far: most of them, dropped before the full projection)
    const ex = X[i + 1] - X[i];
    const ez = Z[i + 1] - Z[i];
    const dx = x - X[i];
    const dz = z - Z[i];
    let f = (dx * ex + dz * ez) / (ex * ex + ez * ez || 1e-9);
    f = f < 0 ? 0 : f > 1 ? 1 : f;
    const d2 = (dx - ex * f) ** 2 + (dz - ez * f) ** 2;
    if (d2 > best * best * NOT_NEARER + 1e-12) continue;
    projectOnSegment(al, i, x, z, p);
    if (p.d < best) {
      best = p.d;
      Object.assign(out, p);
    }
  }
  return out;
}

/**
 * The mouth of way `w`'s end `atEnd` on the stage road `stage`, whose station there is `station`; `reaches` = how far
 * each corner's curve runs back along the two edges, as measured for it (m: the corner before the side road along the
 * stage road, the one after; 0 = square; default MOUTH_REACH).
 */
export function stageMouth(
  w: Way,
  atEnd: boolean,
  stage: Way,
  station: number,
  reaches?: readonly [number, number],
): StageMouth | undefined {
  const al = w.al;
  const L = al.length;
  const cut = atEnd ? w.cut1 : w.cut0;
  if (cut <= 0 || cut >= L - 1) return undefined;
  // the side road at its cut: point, its own direction (tx, tz), the direction away from the stage road (a)
  const c = cutAt(al, atEnd ? L - cut : cut, { x: 0, z: 0, tx: 0, tz: 0 });
  const dir = atEnd ? -1 : 1;
  const ax = c.tx * dir;
  const az = c.tz * dir;
  const ci = sampleAt(al, atEnd ? L - cut : cut);
  const k = scaleAt(w, ci);
  const hl = w.sec.paveL * k;
  const hr = w.sec.paveR * k;
  // the stage road at the node: its edge on the side road's side, as a straight line over the mouth
  const sal = stage.al;
  const si = Math.min(sal.n - 2, sampleAt(sal, station));
  const i0 = si - 60;
  const i1 = si + 60;
  const sp = cutAt(sal, station, { x: 0, z: 0, tx: 0, tz: 0 });
  // stage left normal (tz, -tx); N points to the side road's side
  let nx = sp.tz;
  let nz = -sp.tx;
  let side: 1 | -1 = 1;
  if (ax * nx + az * nz < 0) {
    nx = -nx;
    nz = -nz;
    side = -1;
  }
  const sinA = ax * nx + az * nz;
  if (sinA < 0.2) return undefined;
  const half =
    (side > 0 ? stage.sec.paveL : stage.sec.paveR) * scaleAt(stage, si);
  const corners: Corner[] = [];
  // the side road's left normal (tz, -tx) of its own direction
  const lx = c.tz;
  const lz = -c.tx;
  for (const [sg, h] of [
    [1, hl],
    [-1, hr],
  ] as const) {
    // its edge line: E + lambda * a; outward normal o
    const ox = lx * sg;
    const oz = lz * sg;
    const ex0 = c.x + ox * h;
    const ez0 = c.z + oz * h;
    const q = (ex0 - sp.x) * nx + (ez0 - sp.z) * nz;
    const lam = (half - q) / sinA;
    const kx = ex0 + ax * lam;
    const kz = ez0 + az * lam;
    // along the stage road's edge, away from the side road on this side
    const tdot = ox * sp.tx + oz * sp.tz;
    const es = tdot >= 0 ? 1 : -1;
    const etx = sp.tx * es;
    const etz = sp.tz * es;
    const cosP = Math.max(-0.999, Math.min(0.999, ax * etx + az * etz));
    const half2 = Math.acos(cosP) / 2;
    const along = es > 0 ? 1 : -1;
    // (a square corner: a hair of reach, so the arc's centre stays on the bisector)
    const reach = Math.max(0.05, reaches?.[along > 0 ? 1 : 0] ?? MOUTH_REACH);
    const r = reach * Math.tan(half2);
    let bx = ax + etx;
    let bz = az + etz;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl;
    bz /= bl;
    const dc = r / Math.sin(half2);
    corners.push({
      kx,
      kz,
      cx: kx + bx * dc,
      cz: kz + bz * dc,
      r,
      along,
      ax: kx + ax * reach,
      az: kz + az * reach,
      ex: kx + etx * reach,
      ez: kz + etz * reach,
    });
  }
  // the ribbon starts past both corners' tangent points on the side road (at least at its cut)
  let start = cut;
  for (const k of corners) {
    project(al, 0, al.n - 1, k.ax, k.az, pr);
    start = Math.max(start, (atEnd ? L - pr.s : pr.s) + 0.2);
  }
  start = Math.min(start, L * 0.45);
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  const grow = (x: number, z: number) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  };
  const st = cutAt(al, atEnd ? L - start : start, { x: 0, z: 0, tx: 0, tz: 0 });
  const w2 = Math.max(hl, hr) + 1;
  grow(st.x + st.tz * w2, st.z - st.tx * w2);
  grow(st.x - st.tz * w2, st.z + st.tx * w2);
  for (const k of corners) {
    grow(k.kx, k.kz);
    grow(k.ax, k.az);
    grow(k.ex, k.ez);
  }
  // (the pavement under the stage road's edge, both corners)
  for (const k of corners) grow(k.kx - nx * 2, k.kz - nz * 2);
  const pad = 1;
  return {
    way: w,
    atEnd,
    start,
    hl,
    hr,
    corners,
    i0,
    i1,
    side,
    minX: minX - pad,
    minZ: minZ - pad,
    maxX: maxX + pad,
    maxZ: maxZ + pad,
  };
}

function inTriangle(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
): boolean {
  const d1 = (px - bx) * (az - bz) - (ax - bx) * (pz - bz);
  const d2 = (px - cx) * (bz - cz) - (bx - cx) * (pz - cz);
  const d3 = (px - ax) * (cz - az) - (cx - ax) * (pz - az);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/** Where (x, z) lies on the mouth's side road: m from its end along it, lateral (+ left of its own direction). */
export function mouthOnWay(
  m: StageMouth,
  x: number,
  z: number,
  out: Projection,
): { fromEnd: number; t: number } {
  const al = m.way.al;
  const L = al.length;
  // (only the first stretch of the way: the mouth lies within a few times its reach of the end)
  const reach = m.start + 20;
  const a = m.atEnd ? sampleAt(al, L - reach) : 0;
  const b = m.atEnd ? al.n - 1 : sampleAt(al, reach) + 1;
  project(al, a, b, x, z, out);
  return { fromEnd: m.atEnd ? L - out.s : out.s, t: out.t };
}

/**
 * The mouth's paving holds (x, z) - the side road carried on to the stage road plus the two corner curves - ignoring
 * the stage road (the paving runs on under it).
 */
export function mouthPaved(m: StageMouth, x: number, z: number): boolean {
  if (x < m.minX || x > m.maxX || z < m.minZ || z > m.maxZ) return false;
  const { t } = mouthOnWay(m, x, z, pr);
  if (t <= m.hl && t >= -m.hr) return true;
  for (const k of m.corners)
    if (
      inTriangle(x, z, k.kx, k.kz, k.ax, k.az, k.ex, k.ez) &&
      Math.hypot(x - k.cx, z - k.cz) > k.r
    )
      return true;
  return false;
}

/** How far (x, z) lies out from the stage road's pavement edge on the mouth's side (m, - = under the stage road). */
export function mouthStageOffset(
  m: StageMouth,
  stage: Way,
  x: number,
  z: number,
): number {
  const p = project(stage.al, m.i0, m.i1, x, z, pr);
  const half =
    (m.side > 0 ? stage.sec.paveL : stage.sec.paveR) * scaleAt(stage, p.i, p.f);
  return p.t * m.side - half;
}

/** Where (x, z) projects on the stage road near the mouth (its samples i0..i1). */
export function mouthOnStage(
  m: StageMouth,
  stage: Way,
  x: number,
  z: number,
  out: Projection,
): Projection {
  return project(stage.al, m.i0, m.i1, x, z, out);
}
