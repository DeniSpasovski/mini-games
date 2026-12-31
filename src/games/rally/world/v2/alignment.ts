/**
 * Reference lines of the v2 road engine: a way's polyline (through its OSM nodes) becomes a smooth curve sampled every
 * STEP m - point, unit tangent, arc length, signed curvature. Joints are gone (a street is one curve across its OSM
 * ways), so nothing downstream ever sees a way end inside a street. Pure.
 */
import { NearLists, segmentDistance } from '../near-lists';

/** Sample spacing along a way (m). */
export const STEP = 2;

export interface Alignment {
  n: number;
  x: Float64Array;
  z: Float64Array;
  /** Arc length at each sample. */
  s: Float64Array;
  /** Unit tangent (direction of travel). */
  tx: Float64Array;
  tz: Float64Array;
  /** Signed curvature (1/m), + = turning left. */
  k: Float64Array;
  length: number;
}

/** Drop repeated / near-duplicate points (< 0.05 m apart) of a flat [x, z, ...] polyline. */
function clean(pts: number[]): number[] {
  const out: number[] = [pts[0], pts[1]];
  for (let i = 2; i + 1 < pts.length; i += 2) {
    const px = out[out.length - 2];
    const pz = out[out.length - 1];
    if (Math.hypot(pts[i] - px, pts[i + 1] - pz) > 0.05)
      out.push(pts[i], pts[i + 1]);
  }
  if (out.length < 4) {
    out.push(pts[pts.length - 2] + 0.1, pts[pts.length - 1]);
  }
  return out;
}

/**
 * Centripetal Catmull-Rom through the points (exact at every point: junction nodes stay put), densified, then resampled
 * at `step` m by arc length (end points exact).
 */
export function alignPolyline(
  pts: number[],
  step = STEP,
  /**
   * The points the curve comes from / runs on to past its first / last point (the road it carries on as): its ends
   * leave towards them, so two ways of one road meet in one line. Default: the end segment mirrored.
   */
  lead?: [[number, number] | undefined, [number, number] | undefined],
): Alignment {
  const p = clean(pts);
  const m = p.length / 2;
  const dense: number[] = [];
  const P = (i: number): [number, number] => {
    if (i < 0) return lead?.[0] ?? [2 * p[0] - p[2], 2 * p[1] - p[3]];
    if (i >= m)
      return (
        lead?.[1] ?? [
          2 * p[(m - 1) * 2] - p[(m - 2) * 2],
          2 * p[(m - 1) * 2 + 1] - p[(m - 2) * 2 + 1],
        ]
      );
    return [p[i * 2], p[i * 2 + 1]];
  };
  for (let i = 0; i < m - 1; i++) {
    const p0 = P(i - 1);
    const p1 = P(i);
    const p2 = P(i + 1);
    const p3 = P(i + 2);
    const d = (a: number[], b: number[]) =>
      Math.max(1e-4, Math.hypot(b[0] - a[0], b[1] - a[1]) ** 0.5);
    const t0 = 0;
    const t1 = t0 + d(p0, p1);
    const t2 = t1 + d(p1, p2);
    const t3 = t2 + d(p2, p3);
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const sub = Math.max(2, Math.ceil(segLen / 0.5));
    for (let k = 0; k < sub; k++) {
      const t = t1 + ((t2 - t1) * k) / sub;
      const lerp = (
        a: number[],
        b: number[],
        ta: number,
        tb: number,
      ): number[] => {
        const f = (t - ta) / (tb - ta);
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      };
      const a1 = lerp(p0, p1, t0, t1);
      const a2 = lerp(p1, p2, t1, t2);
      const a3 = lerp(p2, p3, t2, t3);
      const b1 = lerp(a1, a2, t0, t2);
      const b2 = lerp(a2, a3, t1, t3);
      const c = lerp(b1, b2, t1, t2);
      dense.push(c[0], c[1]);
    }
  }
  dense.push(p[(m - 1) * 2], p[(m - 1) * 2 + 1]);
  return resample(dense, step);
}

/** Resample a flat polyline every `step` m by arc length (ends exact); tangents and curvature from neighbours. */
export function resample(dense: number[], step = STEP): Alignment {
  const nd = dense.length / 2;
  const acc = new Float64Array(nd);
  for (let i = 1; i < nd; i++)
    acc[i] =
      acc[i - 1] +
      Math.hypot(
        dense[i * 2] - dense[i * 2 - 2],
        dense[i * 2 + 1] - dense[i * 2 - 1],
      );
  const L = acc[nd - 1];
  const n = Math.max(2, Math.ceil(L / step) + 1);
  const x = new Float64Array(n);
  const z = new Float64Array(n);
  const s = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const a = (L * i) / (n - 1);
    while (j < nd - 2 && acc[j + 1] < a) j++;
    const seg = acc[j + 1] - acc[j] || 1;
    const f = Math.min(1, Math.max(0, (a - acc[j]) / seg));
    x[i] = dense[j * 2] + (dense[j * 2 + 2] - dense[j * 2]) * f;
    z[i] = dense[j * 2 + 1] + (dense[j * 2 + 3] - dense[j * 2 + 1]) * f;
    s[i] = a;
  }
  return withFrames({ n, x, z, s, length: L });
}

/** Tangents + curvature for sampled points. */
export function withFrames(a: {
  n: number;
  x: Float64Array;
  z: Float64Array;
  s: Float64Array;
  length: number;
}): Alignment {
  const { n, x, z } = a;
  const tx = new Float64Array(n);
  const tz = new Float64Array(n);
  const k = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(n - 1, i + 1);
    const dx = x[i1] - x[i0];
    const dz = z[i1] - z[i0];
    const l = Math.hypot(dx, dz) || 1;
    tx[i] = dx / l;
    tz[i] = dz / l;
  }
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - 2);
    const i1 = Math.min(n - 1, i + 2);
    const ds = a.s[i1] - a.s[i0] || 1;
    // heading change: cross of tangents; left turn (+) in the x-east / z-south frame = tangent rotating towards (tz, -tx)
    const cr = tx[i0] * tz[i1] - tz[i0] * tx[i1];
    k[i] = -cr / ds;
  }
  return { ...a, tx, tz, k };
}

/** Index of the sample at or before arc length `s` (clamped). */
export function sampleAt(al: Alignment, s: number): number {
  const n = al.n;
  if (s <= 0) return 0;
  if (s >= al.length) return n - 2;
  // samples are (nearly) evenly spaced: the guess, then the neighbours (a stage run-out is spaced a hair apart)
  let i = Math.min(n - 2, Math.max(0, Math.floor((s / al.length) * (n - 1))));
  while (i < n - 2 && al.s[i + 1] < s) i++;
  while (i > 0 && al.s[i] > s) i--;
  return i;
}

/** Linear interpolation of a per-sample array at arc length `s`. */
export function valueAt(
  al: Alignment,
  arr: ArrayLike<number>,
  s: number,
): number {
  const i = sampleAt(al, s);
  const ds = al.s[i + 1] - al.s[i] || 1;
  const f = Math.min(1, Math.max(0, (s - al.s[i]) / ds));
  return arr[i] + (arr[i + 1] - arr[i]) * f;
}

/** Point + tangent at arc length `s`. */
export function pointAt(
  al: Alignment,
  s: number,
  out: { x: number; z: number; tx: number; tz: number },
): typeof out {
  const i = sampleAt(al, s);
  const ds = al.s[i + 1] - al.s[i] || 1;
  const f = Math.min(1, Math.max(0, (s - al.s[i]) / ds));
  out.x = al.x[i] + (al.x[i + 1] - al.x[i]) * f;
  out.z = al.z[i] + (al.z[i + 1] - al.z[i]) * f;
  const tx = al.tx[i] + (al.tx[i + 1] - al.tx[i]) * f;
  const tz = al.tz[i] + (al.tz[i + 1] - al.tz[i]) * f;
  const l = Math.hypot(tx, tz) || 1;
  out.tx = tx / l;
  out.tz = tz / l;
  return out;
}

/** Projection of (x, z) on segment i of an alignment: arc length, signed lateral (+ = left), parameter along it. */
export interface Projection {
  s: number;
  t: number;
  /** Segment index and fraction. */
  i: number;
  f: number;
  /** Distance to the segment (m, 0..). */
  d: number;
}

/**
 * Point at arc length `s`, its tangent the chord of the segment holding it: square to it is the line where the arc
 * length `projectOnSegment` gives passes `s` (a way's end at a junction cut: its paving, the field and the junction's
 * mouth all end on that one line).
 */
export function cutAt(
  al: Alignment,
  s: number,
  out: { x: number; z: number; tx: number; tz: number },
): typeof out {
  pointAt(al, s, out);
  const i = sampleAt(al, s);
  const ex = al.x[i + 1] - al.x[i];
  const ez = al.z[i + 1] - al.z[i];
  const l = Math.hypot(ex, ez);
  if (l > 1e-6) {
    out.tx = ex / l;
    out.tz = ez / l;
  }
  return out;
}

export function projectOnSegment(
  al: Alignment,
  i: number,
  x: number,
  z: number,
  out: Projection,
): Projection {
  const ax = al.x[i];
  const az = al.z[i];
  const ex = al.x[i + 1] - ax;
  const ez = al.z[i + 1] - az;
  const l2 = ex * ex + ez * ez || 1e-9;
  let f = ((x - ax) * ex + (z - az) * ez) / l2;
  f = Math.min(1, Math.max(0, f));
  const px = ax + ex * f;
  const pz = az + ez * f;
  // frame at the projection: interpolated tangent
  let tx = al.tx[i] + (al.tx[i + 1] - al.tx[i]) * f;
  let tz = al.tz[i] + (al.tz[i + 1] - al.tz[i]) * f;
  const tl = Math.hypot(tx, tz) || 1;
  tx /= tl;
  tz /= tl;
  // left = (tz, -tx)
  out.t = (x - px) * tz - (z - pz) * tx;
  out.s = al.s[i] + (al.s[i + 1] - al.s[i]) * f;
  out.i = i;
  out.f = f;
  out.d = Math.hypot(x - px, z - pz);
  return out;
}

/**
 * A squared distance over the nearest one's square times this is no nearer: `Math.hypot` need not be asked (the margin is
 * for the rounding, so the answer is the same bit for bit).
 */
export const NOT_NEARER = 1 + 1e-9;

/** Uniform grid of items with bounding boxes. */
export class Grid<T> {
  private cells = new Map<number, T[]>();
  constructor(readonly cell: number) {}
  /** (a small integer: a larger key is a boxed number, slow to look up) */
  private key(cx: number, cz: number): number {
    return ((cx + 16384) << 15) | (cz + 16384);
  }
  add(item: T, minX: number, minZ: number, maxX: number, maxZ: number): void {
    const c = this.cell;
    const x0 = Math.floor(minX / c);
    const x1 = Math.floor(maxX / c);
    const z0 = Math.floor(minZ / c);
    const z1 = Math.floor(maxZ / c);
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        const k = this.key(cx, cz);
        let l = this.cells.get(k);
        if (!l) this.cells.set(k, (l = []));
        l.push(item);
      }
  }
  /** Some item is listed in a cell the box touches. */
  any(minX: number, minZ: number, maxX: number, maxZ: number): boolean {
    const c = this.cell;
    for (let cz = Math.floor(minZ / c); cz <= Math.floor(maxZ / c); cz++)
      for (let cx = Math.floor(minX / c); cx <= Math.floor(maxX / c); cx++)
        if (this.cells.has(this.key(cx, cz))) return true;
    return false;
  }
  /** The cell (x, z) lies in, as `each` names it. */
  keyAt(x: number, z: number): number {
    return this.key(Math.floor(x / this.cell), Math.floor(z / this.cell));
  }
  each(visit: (key: number, items: readonly T[]) => void): void {
    for (const [k, items] of this.cells) visit(k, items);
  }
  at(x: number, z: number): readonly T[] {
    return (
      this.cells.get(
        this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)),
      ) ?? EMPTY
    );
  }
}
const EMPTY: never[] = [];

/** Box filter passes (~gaussian) over a profile; `window` in samples. */
export function smooth1d(ys: Float64Array, window: number): void {
  const n = ys.length;
  const r = Math.max(1, Math.round(window / 2));
  const tmp = new Float64Array(n);
  for (let pass = 0; pass < 3; pass++) {
    let acc = 0;
    let cnt = 0;
    // running mean with clamped (reflected-flat) ends
    const get = (i: number) => ys[Math.min(n - 1, Math.max(0, i))];
    for (let i = -r; i <= r; i++) {
      acc += get(i);
      cnt++;
    }
    for (let i = 0; i < n; i++) {
      tmp[i] = acc / cnt;
      acc += get(i + r + 1) - get(i - r);
    }
    ys.set(tmp);
  }
}

/** Limit the grade between samples `step` m apart (forward + backward pass: max climb / drop). */
export function limitGrade(
  ys: Float64Array,
  step: number,
  grade: number,
): void {
  const n = ys.length;
  const d = grade * step;
  for (let i = 1; i < n; i++) ys[i] = Math.min(ys[i], ys[i - 1] + d);
  for (let i = n - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] + d);
  for (let i = 1; i < n; i++) ys[i] = Math.max(ys[i], ys[i - 1] - d);
  for (let i = n - 2; i >= 0; i--) ys[i] = Math.max(ys[i], ys[i + 1] - d);
}

/**
 * Vertical alignment design (the road engineer's profile, not a filtered ground line): the ground profile `raw`
 * (per sample, `s` m) is fitted by tangents between PVIs within `tol` m (Douglas-Peucker), the PVIs are held within
 * `grade`, and every PVI gets a parabolic vertical curve of length max(`minCurve`, K * grade change in %) clipped to the
 * tangents around it. Returns the designed profile per sample.
 */
export function designProfile(
  raw: Float64Array,
  s: Float64Array,
  tol: number,
  grade: number,
  minCurve: number,
  K: number,
): Float64Array {
  const n = raw.length;
  const out = new Float64Array(n);
  if (n < 3) {
    out.set(raw);
    return out;
  }
  // 1. PVIs: Douglas-Peucker on (s, raw)
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    const ds = s[b] - s[a] || 1;
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const f = (s[i] - s[a]) / ds;
      const d = Math.abs(raw[i] - (raw[a] + (raw[b] - raw[a]) * f));
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tol && at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) idx.push(i);
  // 2. PVI heights within the grade (both directions, a few passes)
  const ys = idx.map((i) => raw[i]);
  for (let pass = 0; pass < 4; pass++) {
    for (let k = 1; k < idx.length; k++) {
      const d = grade * (s[idx[k]] - s[idx[k - 1]]);
      ys[k] = Math.max(ys[k - 1] - d, Math.min(ys[k - 1] + d, ys[k]));
    }
    for (let k = idx.length - 2; k >= 0; k--) {
      const d = grade * (s[idx[k + 1]] - s[idx[k]]);
      ys[k] = Math.max(ys[k + 1] - d, Math.min(ys[k + 1] + d, ys[k]));
    }
  }
  // 3. tangents + parabolic curves at the inner PVIs
  const m = idx.length;
  const g: number[] = [];
  for (let k = 0; k + 1 < m; k++)
    g.push((ys[k + 1] - ys[k]) / (s[idx[k + 1]] - s[idx[k]] || 1));
  const half: number[] = new Array(m).fill(0);
  for (let k = 1; k + 1 < m; k++) {
    const A = Math.abs(g[k] - g[k - 1]) * 100;
    const L = Math.max(minCurve, K * A);
    const room =
      Math.min(s[idx[k]] - s[idx[k - 1]], s[idx[k + 1]] - s[idx[k]]) * 0.5;
    half[k] = Math.min(L / 2, room);
  }
  let k = 0;
  for (let i = 0; i < n; i++) {
    const si = s[i];
    while (k + 1 < m - 1 && si > s[idx[k + 1]]) k++;
    // on tangent k (PVI k -> k+1), possibly inside the curve at PVI k or PVI k+1
    const sk = s[idx[k]];
    let y = ys[k] + g[k] * (si - sk);
    const c0 = half[k];
    const c1 = half[k + 1];
    if (c0 > 0 && si < sk + c0) {
      // curve at PVI k: from the previous tangent into this one
      const x = si - (sk - c0);
      const gIn = g[k - 1];
      y = ys[k] - gIn * c0 + gIn * x + ((g[k] - gIn) * x * x) / (4 * c0);
    } else if (c1 > 0 && si > s[idx[k + 1]] - c1) {
      const sk1 = s[idx[k + 1]];
      const x = si - (sk1 - c1);
      y =
        ys[k + 1] -
        g[k] * c1 +
        g[k] * x +
        ((g[k + 1] - g[k]) * x * x) / (4 * c1);
    }
    out[i] = y;
  }
  return out;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a || 1e-9)));
  return t * t * (3 - 2 * t);
}

/** Point in a flat [x0, z0, ...] polygon. */
export function inPolygon(
  poly: ArrayLike<number>,
  x: number,
  z: number,
): boolean {
  let c = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2];
    const zi = poly[i * 2 + 1];
    const xj = poly[j * 2];
    const zj = poly[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)
      c = !c;
  }
  return c;
}

/** Distance from (x, z) to the outline of a flat polygon. */
export function polygonDistance(
  poly: ArrayLike<number>,
  x: number,
  z: number,
): number {
  let best = Infinity;
  let far = Infinity;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = poly[j * 2];
    const az = poly[j * 2 + 1];
    const ex = poly[i * 2] - ax;
    const ez = poly[i * 2 + 1] - az;
    const l2 = ex * ex + ez * ez || 1e-9;
    const f = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / l2));
    const dx = ax + ex * f - x;
    const dz = az + ez * f - z;
    if (dx * dx + dz * dz > far) continue;
    best = Math.min(best, Math.hypot(dx, dz));
    far = best * best * NOT_NEARER;
  }
  return best;
}

/** Convex hull (Andrew's monotone chain) of points, counter-clockwise in the x-east / z-north math sense. */
export function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: number[], a: number[], b: number[]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (
      lower.length >= 2 &&
      cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0
    )
      lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (
      upper.length >= 2 &&
      cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0
    )
      upper.pop();
    upper.push(q);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/**
 * Way segments by id, as flat arrays: way index, sample, start, direction and squared length (what the proximity queries
 * computed from the alignment on every call: the same values, read in one place - `NetField.closest`,
 * `Network.nearLines`).
 */
export class SegTable {
  private n = 0;
  private tmp: number[] = [];
  way = new Int32Array(0);
  seg = new Int32Array(0);
  ax = new Float64Array(0);
  az = new Float64Array(0);
  ex = new Float64Array(0);
  ez = new Float64Array(0);
  l2 = new Float64Array(0);

  add(
    wi: number,
    i: number,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
  ): number {
    this.tmp.push(wi, i, x0, z0, x1, z1);
    return this.n++;
  }

  seal(): void {
    const n = this.n;
    const t = this.tmp;
    this.way = new Int32Array(n);
    this.seg = new Int32Array(n);
    this.ax = new Float64Array(n);
    this.az = new Float64Array(n);
    this.ex = new Float64Array(n);
    this.ez = new Float64Array(n);
    this.l2 = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const o = k * 6;
      this.way[k] = t[o];
      this.put(k, t[o + 1], t[o + 2], t[o + 3], t[o + 4], t[o + 5]);
    }
    this.tmp = [];
  }

  /** Lays segment `k` (once sealed) from (ax, az) to (x1, z1), sample `i` of its way. */
  put(
    k: number,
    i: number,
    ax: number,
    az: number,
    x1: number,
    z1: number,
  ): void {
    const ex = x1 - ax;
    const ez = z1 - az;
    this.seg[k] = i;
    this.ax[k] = ax;
    this.az[k] = az;
    this.ex[k] = ex;
    this.ez[k] = ez;
    this.l2[k] = ex * ex + ez * ez || 1e-9;
  }
}

/**
 * The segments of each grid cell in runs of one way's, at most RUN_MAX long, each with its box: a query leaves out a whole
 * run by its box, and meets the ways and their segments in the order the grid lists them.
 */
export class SegRuns {
  /** Of a cell: its first run, and how many. */
  private cells = new Map<number, readonly [number, number]>();
  /** Of a run: its way, its first segment id in `ids`, and one past its last. */
  way = new Int32Array(0);
  from = new Int32Array(0);
  to = new Int32Array(0);
  /** Of a run: min x, min z, max x, max z. */
  box = new Float64Array(0);
  ids = new Int32Array(0);
  /** By small cell: way, how many, its segment ids; the next way ... (`near`). */
  private readonly short: NearLists;

  constructor(
    private grid: Grid<number>,
    private readonly t: SegTable,
  ) {
    // (each way in the cell keeps those no further from the middle than its nearest, plus the cell twice over)
    this.short = new NearLists(SHORT_CELL, (all, x, z, half) => {
      const ways = new Map<number, { id: number; d: number }[]>();
      for (let k = 0; k < all.length; k++) {
        const id = all[k];
        const d = segmentDistance(t.ax[id], t.az[id], t.ex[id], t.ez[id], x, z);
        const l = ways.get(t.way[id]);
        if (l) l.push({ id, d });
        else ways.set(t.way[id], [{ id, d }]);
      }
      const out: number[] = [];
      for (const [way, l] of ways) {
        const reach = Math.min(...l.map((s) => s.d)) + half * 2;
        const kept = l.filter((s) => s.d <= reach);
        out.push(way, kept.length, ...kept.map((s) => s.id));
      }
      return out;
    });
    const way: number[] = [];
    const from: number[] = [];
    const to: number[] = [];
    const ids: number[] = [];
    grid.each((key, items) => {
      const first = way.length;
      let at = -1;
      for (const id of items) {
        if (at < 0 || way[at] !== t.way[id] || to[at] - from[at] >= RUN_MAX) {
          at = way.length;
          way.push(t.way[id]);
          from.push(ids.length);
          to.push(ids.length);
        }
        ids.push(id);
        to[at]++;
      }
      this.cells.set(key, [first, way.length]);
    });
    this.way = Int32Array.from(way);
    this.from = Int32Array.from(from);
    this.to = Int32Array.from(to);
    this.ids = Int32Array.from(ids);
    this.box = new Float64Array(way.length * 4);
    for (let r = 0; r < way.length; r++) this.boxRun(r);
  }

  /** Run r's box, from its segments as they lie. */
  private boxRun(r: number): void {
    const { box, ids, t } = this;
    const o = r * 4;
    box[o] = box[o + 1] = Infinity;
    box[o + 2] = box[o + 3] = -Infinity;
    for (let k = this.from[r]; k < this.to[r]; k++) {
      const id = ids[k];
      const bx = t.ax[id] + t.ex[id];
      const bz = t.az[id] + t.ez[id];
      box[o] = Math.min(box[o], t.ax[id], bx);
      box[o + 1] = Math.min(box[o + 1], t.az[id], bz);
      box[o + 2] = Math.max(box[o + 2], t.ax[id], bx);
      box[o + 3] = Math.max(box[o + 3], t.az[id], bz);
    }
  }

  /** The runs of each way, and its segments. */
  private ofWay?: Map<number, { runs: number[]; ids: Set<number> }>;
  private wayRuns(way: number): { runs: number[]; ids: Set<number> } {
    if (!this.ofWay) {
      this.ofWay = new Map();
      for (let r = 0; r < this.way.length; r++) {
        let w = this.ofWay.get(this.way[r]);
        if (!w) this.ofWay.set(this.way[r], (w = { runs: [], ids: new Set() }));
        w.runs.push(r);
        for (let k = this.from[r]; k < this.to[r]; k++) w.ids.add(this.ids[k]);
      }
    }
    return this.ofWay.get(way) ?? { runs: [], ids: new Set() };
  }
  idsOf(way: number): Iterable<number> {
    return this.wayRuns(way).ids;
  }

  /** The segments of `way` lie elsewhere now (still listed in the cells they were). */
  moved(way: number): void {
    for (const r of this.wayRuns(way).runs) this.boxRun(r);
    this.short.clear();
  }
  /** No way moves any more. */
  settled(): void {
    this.ofWay = undefined;
  }

  /**
   * The segments that can be a way's nearest at (x, z), by way (way, count, ids ...), in the order the runs name the ways;
   * undefined on a small cell's first visit: go through the runs.
   */
  near(x: number, z: number): Int32Array | undefined {
    const known = this.short.at(x, z);
    if (known) return known;
    const all = this.grid.at(x, z);
    const list = this.short.learn(all);
    return list === all ? undefined : (list as Int32Array);
  }

  /** The runs of the cell (x, z) lies in: the first, one past the last. */
  at(x: number, z: number): readonly [number, number] {
    return this.cells.get(this.grid.keyAt(x, z)) ?? NO_RUNS;
  }

  /** Squared distance from (x, z) to run r's box, a hair short (rounding): none of its segments is nearer. */
  gap2(r: number, x: number, z: number): number {
    const b = this.box;
    const o = r * 4;
    const dx = x < b[o] ? b[o] - x : x > b[o + 2] ? x - b[o + 2] : 0;
    const dz = z < b[o + 1] ? b[o + 1] - z : z > b[o + 3] ? z - b[o + 3] : 0;
    return (dx * dx + dz * dz) * (1 - 1e-9) - 1e-9;
  }
}
const RUN_MAX = 8;
/** Cell of the short lists (m): it divides the grids' (8 and 16 m). */
const SHORT_CELL = 4;
const NO_RUNS = [0, 0] as const;
