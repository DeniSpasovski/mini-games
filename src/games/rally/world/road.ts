import { NearLists, segmentDistance } from './near-lists';
import { CatmullRomCurve3, Vector3 } from 'three';
import { smoothstep } from '../../../shared/noise';
import type { RoadDef, RoadPoint, RoadSpan } from '../maps/shared/types';

/**
 * Road centreline sampled every metre along a centripetal Catmull-Rom spline,
 * plus a spatial grid for fast "nearest point on road" queries (used by the
 * terrain carver, physics surface lookup, scatter exclusion and stage timing).
 */
export interface RoadSample {
  x: number;
  y: number;
  z: number;
  /** Distance along the road (m). */
  dist: number;
  /** Unit tangent (direction of travel) in XZ. */
  tx: number;
  tz: number;
  halfWidth: number;
  /** Signed curvature (1/m), + = turning left. */
  curvature: number;
}

export interface RoadQuery {
  found: boolean;
  /** Signed lateral offset from the centreline (m, + = left of travel direction). */
  lateral: number;
  /** |lateral| */
  distance: number;
  along: number;
  /** Centreline height at the nearest point. */
  height: number;
  halfWidth: number;
  /** Index of the segment start sample. */
  index: number;
}

export function newRoadQuery(): RoadQuery {
  return {
    found: false,
    lateral: 0,
    distance: Infinity,
    along: 0,
    height: 0,
    halfWidth: 0,
    index: 0,
  };
}

const CELL = 16;
/** Survey heights (RoadDef.heights) closer than this along the road (m) are joined: the correction is interpolated. */
const HEIGHTS_GAP = 200;
/** ... past a lone one it fades out over this distance (m). */
const HEIGHTS_FADE = 60;

export class Road {
  readonly samples: RoadSample[] = [];
  readonly length: number;
  /** Arc length where `RoadDef.runout` begins (= `length` without one). */
  readonly runoutFrom: number;
  /** Max distance from the centreline at which the road affects terrain. */
  readonly influence: number;
  /** Stretches on a bridge (deck over lowered ground), sorted by `from`. */
  readonly bridges: RoadSpan[];
  private grid = new Map<number, number[]>();
  private readonly near = this.shortLists();

  constructor(
    readonly def: RoadDef,
    terrainHeight: (x: number, z: number) => number,
  ) {
    const pts = def.points.map(normalizePoint);
    const curve = new CatmullRomCurve3(
      pts.map((p) => new Vector3(p.x, 0, p.z)),
      false,
      'centripetal',
    );
    // Arc-length table resolution (three.js default 200 is far too coarse for km-long
    // roads: the 1 m samples would bunch up / stretch, i.e. kinks in height and timing).
    curve.arcLengthDivisions = Math.max(200, pts.length * 40);
    this.length = curve.getLength();
    const n = Math.max(2, Math.ceil(this.length));
    const tmp = new Vector3();
    const tan = new Vector3();
    let maxHw = 0;
    const dys: number[] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const t = curve.getUtoTmapping(u, 0); // 0 = use u (falsy distance)
      curve.getPoint(t, tmp);
      curve.getTangent(t, tan);
      // Interpolate per-point attributes between control points.
      const f = t * (pts.length - 1);
      const k = Math.min(pts.length - 2, Math.floor(f));
      const s = smoothstep(0, 1, f - k);
      const a = pts[k];
      const b = pts[k + 1];
      const width =
        (a.width ?? def.width) * (1 - s) + (b.width ?? def.width) * s;
      dys.push((a.dy ?? 0) * (1 - s) + (b.dy ?? 0) * s);
      const tl = Math.hypot(tan.x, tan.z) || 1;
      this.samples.push({
        x: tmp.x,
        y: terrainHeight(tmp.x, tmp.z),
        z: tmp.z,
        dist: u * this.length,
        tx: tan.x / tl,
        tz: tan.z / tl,
        halfWidth: width / 2,
        curvature: 0,
      });
      maxHw = Math.max(maxHw, width / 2);
    }
    // The run-out: its own curve from the last two route points on, sampled at the main spacing (so the samples stay
    // evenly spaced) - the route's own samples are never re-sampled.
    let length = this.length;
    this.runoutFrom = length;
    if (def.runout?.length && pts.length >= 2) {
      const tailPts = [pts[pts.length - 2], pts[pts.length - 1]].map(
        (p) => new Vector3(p.x, 0, p.z),
      );
      for (const [x, z] of def.runout) tailPts.push(new Vector3(x, 0, z));
      const tail = new CatmullRomCurve3(tailPts, false, 'centripetal');
      // (400 table steps per segment: the first segment - the route's last one - ends exactly on a table entry)
      tail.arcLengthDivisions = (tailPts.length - 1) * 400;
      const lens = tail.getLengths(tail.arcLengthDivisions);
      const total = lens[lens.length - 1];
      const start = lens[400];
      // (the route's spacing, stretched a hair so the last sample is the run-out's end point)
      const nt = Math.max(1, Math.round((total - start) / (this.length / n)));
      const step = (total - start) / nt;
      const last = pts[pts.length - 1];
      const hw = (last.width ?? def.width) / 2;
      for (let k = 1; k <= nt; k++) {
        // (clamped: start + nt * step can land a hair past the end, off three's arc table)
        const t = tail.getUtoTmapping(
          Math.min(1, (start + k * step) / total),
          0,
        );
        tail.getPoint(t, tmp);
        tail.getTangent(t, tan);
        const tl = Math.hypot(tan.x, tan.z) || 1;
        length += step;
        dys.push(last.dy ?? 0);
        this.samples.push({
          x: tmp.x,
          y: terrainHeight(tmp.x, tmp.z),
          z: tmp.z,
          dist: length,
          tx: tan.x / tl,
          tz: tan.z / tl,
          halfWidth: hw,
          curvature: 0,
        });
      }
    }
    this.length = length;
    if (def.heights?.length) this.applyHeights(def.heights);
    this.smoothHeights(def.smoothing);
    if (def.maxGrade) {
      this.limitGrade(def.maxGrade);
      this.smoothHeights(def.gradeSmoothing ?? 12);
    }
    if (def.climb) this.gradeClimb(def.climb);
    this.samples.forEach((s, i) => (s.y += dys[i]));
    this.bridges = (def.spans ?? [])
      .filter((sp) => sp.kind === 'bridge')
      .sort((a, b) => a.from - b.from);
    this.straightenBridges();
    this.computeCurvature();
    this.influence = maxHw + def.shoulder + 30;
    this.buildGrid();
  }

  /**
   * Survey heights on the carriageway (RoadDef.heights) -> a correction of the terrain heights: interpolated between
   * points up to HEIGHTS_GAP apart, faded out over HEIGHTS_FADE past the others (several at one place: their mean).
   */
  private applyHeights(points: [number, number, number][]): void {
    const s = this.samples;
    const hits: { i: number; c: number }[] = [];
    for (const [x, z, y] of points) {
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < s.length; i++) {
        const d = (s[i].x - x) ** 2 + (s[i].z - z) ** 2;
        if (d < bd) [bd, best] = [d, i];
      }
      if (Math.sqrt(bd) <= s[best].halfWidth + 1)
        hits.push({ i: best, c: y - s[best].y });
    }
    hits.sort((a, b) => a.i - b.i);
    const at: { i: number; c: number }[] = [];
    for (let h = 0; h < hits.length;) {
      let e = h;
      let sum = 0;
      while (e < hits.length && hits[e].i - hits[h].i <= 3) sum += hits[e++].c;
      at.push({ i: hits[h].i, c: sum / (e - h) });
      h = e;
    }
    if (!at.length) return;
    const step = this.length / (s.length - 1);
    const gap = HEIGHTS_GAP / step;
    const fade = HEIGHTS_FADE / step;
    let k = 0;
    for (let i = 0; i < s.length; i++) {
      while (k < at.length && at[k].i <= i) k++;
      const p = at[k - 1];
      const n = at[k];
      let c = 0;
      if (p && n && n.i - p.i <= gap)
        c = p.c + ((n.c - p.c) * (i - p.i)) / (n.i - p.i);
      else {
        if (p) c += p.c * (1 - smoothstep(0, fade, i - p.i));
        if (n) c += n.c * (1 - smoothstep(0, fade, n.i - i));
      }
      s[i].y += c;
    }
  }

  private smoothHeights(window: number): void {
    // Three box-filter passes ~= gaussian.
    const r = Math.max(1, Math.round(window / 2 / 3));
    const ys = this.samples.map((s) => s.y);
    for (let pass = 0; pass < 3; pass++) {
      const src = ys.slice();
      for (let i = 0; i < ys.length; i++) {
        let sum = 0;
        let cnt = 0;
        for (let j = i - r; j <= i + r; j++) {
          const jj = Math.min(ys.length - 1, Math.max(0, j));
          sum += src[jj];
          cnt++;
        }
        ys[i] = sum / cnt;
      }
    }
    this.samples.forEach((s, i) => (s.y = ys[i]));
  }

  /** Clamp the slope between samples (forward + backward passes until stable). */
  private limitGrade(maxGrade: number): void {
    const s = this.samples;
    for (let pass = 0; pass < 8; pass++) {
      let changed = false;
      for (let i = 1; i < s.length; i++) {
        const lim = maxGrade * (s[i].dist - s[i - 1].dist);
        const y = Math.min(
          s[i - 1].y + lim,
          Math.max(s[i - 1].y - lim, s[i].y),
        );
        if (y !== s[i].y) [s[i].y, changed] = [y, true];
      }
      for (let i = s.length - 2; i >= 0; i--) {
        const lim = maxGrade * (s[i + 1].dist - s[i].dist);
        const y = Math.min(
          s[i + 1].y + lim,
          Math.max(s[i + 1].y - lim, s[i].y),
        );
        if (y !== s[i].y) [s[i].y, changed] = [y, true];
      }
      if (!changed) break;
    }
  }

  /** `RoadDef.climb`: the stretch never falls, climbs at least `minGrade`, at most `maxGrade`, with slow grade changes. */
  private gradeClimb(c: NonNullable<RoadDef['climb']>): void {
    const s = this.samples;
    const k = (s.length - 1) / this.length;
    const i0 = Math.max(0, Math.round(c.from * k));
    const i1 = Math.min(s.length - 1, Math.round(c.to * k));
    if (i1 - i0 < 4) return;
    const orig = s.map((p) => p.y);
    // The line to fit: the free line, raised by `lift` where the data sits the road too low.
    const lift = c.lift ?? [];
    const liftAt = (d: number): number => {
      if (!lift.length || d <= lift[0][0]) return lift[0]?.[1] ?? 0;
      for (let j = 1; j < lift.length; j++)
        if (d <= lift[j][0]) {
          const [a0, h0] = lift[j - 1];
          const [a1, h1] = lift[j];
          return h0 + ((h1 - h0) * (d - a0)) / (a1 - a0);
        }
      return lift[lift.length - 1][1];
    };
    const tgt = orig.map((y, i) => y + liftAt(s[i].dist));
    // Least-squares non-decreasing fit of (height - minGrade * along) (pool adjacent violators), so the fitted line
    // climbs at least minGrade everywhere.
    const n = i1 - i0 + 1;
    const z = new Float64Array(n);
    for (let i = 0; i < n; i++)
      z[i] = tgt[i0 + i] - c.minGrade * s[i0 + i].dist;
    const val: number[] = [];
    const cnt: number[] = [];
    for (let i = 0; i < n; i++) {
      val.push(z[i]);
      cnt.push(1);
      while (val.length > 1 && val[val.length - 2] > val[val.length - 1]) {
        const w = cnt[cnt.length - 2] + cnt[cnt.length - 1];
        const v =
          (val[val.length - 2] * cnt[cnt.length - 2] +
            val[val.length - 1] * cnt[cnt.length - 1]) /
          w;
        val.splice(-2, 2, v);
        cnt.splice(-2, 2, w);
      }
    }
    const y = new Float64Array(n);
    for (let b = 0, i = 0; b < val.length; b++)
      for (let j = 0; j < cnt[b]; j++, i++)
        y[i] = val[b] + c.minGrade * s[i0 + i].dist;
    // Keep the free line's heights at both ends (a linear correction: the stretch still climbs, its start and end stay).
    const e0 = tgt[i0] - y[0];
    const e1 = tgt[i1] - y[n - 1];
    for (let i = 0; i < n; i++) y[i] += e0 + ((e1 - e0) * i) / (n - 1);
    // Grade cap (forward and backward clamps keep a rising line rising), then the long smoothing (a box filter of a
    // rising line rises).
    for (let pass = 0; pass < 8; pass++) {
      let changed = false;
      for (let i = 1; i < n; i++) {
        const lim = c.maxGrade * (s[i0 + i].dist - s[i0 + i - 1].dist);
        if (y[i] > y[i - 1] + lim) [y[i], changed] = [y[i - 1] + lim, true];
      }
      for (let i = n - 2; i >= 0; i--) {
        const lim = c.maxGrade * (s[i0 + i + 1].dist - s[i0 + i].dist);
        if (y[i] < y[i + 1] - lim) [y[i], changed] = [y[i + 1] - lim, true];
      }
      if (!changed) break;
    }
    // (the box filter mirrors about the ends: a stretch shorter than its window keeps the fit unsmoothed)
    const r = Math.min(
      Math.max(1, Math.round((c.window * k) / 2 / 3)),
      Math.floor((n - 1) / 2),
    );
    let ys = Array.from(y);
    for (let pass = 0; pass < 3; pass++) {
      const src = ys;
      ys = src.map((_, i) => {
        let sum = 0;
        for (let j = i - r; j <= i + r; j++) {
          // Mirror about the ends (odd reflection keeps the end height and the grade there).
          const jj =
            j < 0
              ? 2 * src[0] - src[-j]
              : j >= n
                ? 2 * src[n - 1] - src[2 * (n - 1) - j]
                : src[j];
          sum += jj;
        }
        return sum / (2 * r + 1);
      });
    }
    // Join the free line over `blend` m at each end (none at a road end).
    const blend = Math.max(1, (c.blend ?? 40) * k);
    for (let i = 0; i < n; i++) {
      const a = i0 > 0 ? smoothstep(0, 1, i / blend) : 1;
      const b = i1 < s.length - 1 ? smoothstep(0, 1, (n - 1 - i) / blend) : 1;
      const w = Math.min(a, b);
      s[i0 + i].y = orig[i0 + i] * (1 - w) + ys[i] * w;
    }
  }

  /** A deck is straight between its abutments (the land under it - a street valley - is no business of the road). */
  private straightenBridges(): void {
    const s = this.samples;
    const k = (s.length - 1) / this.length;
    for (const sp of this.bridges) {
      const i0 = Math.max(0, Math.round(sp.from * k));
      const i1 = Math.min(s.length - 1, Math.round(sp.to * k));
      if (i1 - i0 < 2) continue;
      const y0 = s[i0].y;
      const y1 = s[i1].y;
      for (let i = i0 + 1; i < i1; i++)
        s[i].y = y0 + ((y1 - y0) * (i - i0)) / (i1 - i0);
    }
  }

  /** Bridge span containing `along`, if any. */
  bridgeAt(along: number): RoadSpan | undefined {
    for (const sp of this.bridges) {
      if (along < sp.from) return undefined;
      if (along <= sp.to) return sp;
    }
    return undefined;
  }

  private computeCurvature(): void {
    const s = this.samples;
    const k = 4; // finite difference half-window (m)
    for (let i = 0; i < s.length; i++) {
      const a = s[Math.max(0, i - k)];
      const b = s[Math.min(s.length - 1, i + k)];
      const ang = Math.atan2(
        a.tx * b.tz - a.tz * b.tx,
        a.tx * b.tx + a.tz * b.tz,
      );
      // Heading measured from +Z towards +X is "left" in our frame; cross>0 => turning towards +X.
      s[i].curvature = -ang / Math.max(1e-3, b.dist - a.dist);
    }
  }

  private buildGrid(): void {
    const R = this.influence;
    for (let i = 0; i < this.samples.length - 1; i++) {
      const a = this.samples[i];
      const b = this.samples[i + 1];
      const x0 = Math.floor((Math.min(a.x, b.x) - R) / CELL);
      const x1 = Math.floor((Math.max(a.x, b.x) + R) / CELL);
      const z0 = Math.floor((Math.min(a.z, b.z) - R) / CELL);
      const z1 = Math.floor((Math.max(a.z, b.z) + R) / CELL);
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          const key = cellKey(cx, cz);
          let list = this.grid.get(key);
          if (!list) this.grid.set(key, (list = []));
          list.push(i);
        }
      }
    }
  }

  /** Nearest point on the road within `influence`. */
  query(x: number, z: number, out: RoadQuery): RoadQuery {
    out.found = false;
    out.distance = Infinity;
    let list: ArrayLike<number> | undefined = this.near.at(x, z);
    if (!list) {
      const all = this.grid.get(
        cellKey(Math.floor(x / CELL), Math.floor(z / CELL)),
      );
      if (!all) return out;
      list = this.near.learn(all);
    }
    let best = Infinity;
    let bi = -1;
    let bt = 0;
    const s = this.samples;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      const a = s[i];
      const b = s[i + 1];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const len2 = ex * ex + ez * ez || 1e-9;
      let t = ((x - a.x) * ex + (z - a.z) * ez) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = a.x + ex * t - x;
      const pz = a.z + ez * t - z;
      const d2 = px * px + pz * pz;
      if (d2 < best) {
        best = d2;
        bi = i;
        bt = t;
      }
    }
    if (bi < 0 || best > this.influence * this.influence) return out;
    return this.fillQuery(out, x, z, bi, bt, best);
  }

  /**
   * Nearest point on the stretch of road between `alongMin` and `alongMax`
   * (no distance limit). Unlike `query`, a nearby later / earlier part of the
   * road (hairpin legs, crossings) is never picked - used for stage cut detection.
   */
  queryRange(
    x: number,
    z: number,
    alongMin: number,
    alongMax: number,
    out: RoadQuery,
  ): RoadQuery {
    const s = this.samples;
    const k = (s.length - 1) / this.length;
    const i0 = Math.max(0, Math.floor(alongMin * k));
    const i1 = Math.min(s.length - 2, Math.ceil(alongMax * k));
    let best = Infinity;
    let bi = -1;
    let bt = 0;
    for (let i = i0; i <= i1; i++) {
      const a = s[i];
      const b = s[i + 1];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const len2 = ex * ex + ez * ez || 1e-9;
      let t = ((x - a.x) * ex + (z - a.z) * ez) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = a.x + ex * t - x;
      const pz = a.z + ez * t - z;
      const d2 = px * px + pz * pz;
      if (d2 < best) {
        best = d2;
        bi = i;
        bt = t;
      }
    }
    out.found = false;
    out.distance = Infinity;
    if (bi < 0) return out;
    return this.fillQuery(out, x, z, bi, bt, best);
  }

  private fillQuery(
    out: RoadQuery,
    x: number,
    z: number,
    bi: number,
    bt: number,
    best: number,
  ): RoadQuery {
    const s = this.samples;
    const a = s[bi];
    const b = s[bi + 1];
    const cx = a.x + (b.x - a.x) * bt;
    const cz = a.z + (b.z - a.z) * bt;
    const tx = a.tx + (b.tx - a.tx) * bt;
    const tz = a.tz + (b.tz - a.tz) * bt;
    // Left of travel direction (+X is left when facing +Z): left = (tz, -tx).
    out.lateral = (x - cx) * tz - (z - cz) * tx;
    out.distance = Math.sqrt(best);
    out.along = a.dist + (b.dist - a.dist) * bt;
    out.height = a.y + (b.y - a.y) * bt;
    out.halfWidth = a.halfWidth + (b.halfWidth - a.halfWidth) * bt;
    out.index = bi;
    out.found = true;
    return out;
  }

  /** Interpolated centreline sample at a distance along the road (clamped). */
  at(along: number): RoadSample {
    const d = Math.min(this.length, Math.max(0, along));
    const s = this.samples;
    const f = (d / this.length) * (s.length - 1);
    const i = Math.min(s.length - 2, Math.floor(f));
    const t = f - i;
    const a = s[i];
    const b = s[i + 1];
    const tx = a.tx + (b.tx - a.tx) * t;
    const tz = a.tz + (b.tz - a.tz) * t;
    const tl = Math.hypot(tx, tz) || 1;
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      dist: d,
      tx: tx / tl,
      tz: tz / tl,
      halfWidth: a.halfWidth + (b.halfWidth - a.halfWidth) * t,
      curvature: a.curvature + (b.curvature - a.curvature) * t,
    };
  }

  /** The grid's lists cut to a 4 m cell: the segments no further from its middle than the nearest, plus the cell twice over. */
  private shortLists(): NearLists {
    return new NearLists(CELL / 4, (list, x, z, half) => {
      const s = this.samples;
      const d = Array.from(list, (i) =>
        segmentDistance(
          s[i].x,
          s[i].z,
          s[i + 1].x - s[i].x,
          s[i + 1].z - s[i].z,
          x,
          z,
        ),
      );
      const reach = Math.min(...d) + half * 2;
      return Array.from(list).filter((_, k) => d[k] <= reach);
    });
  }

  /** Heading (rad, rotation about +Y, 0 = facing +Z) of the road at `along`. */
  headingAt(along: number): number {
    const s = this.at(along);
    return Math.atan2(s.tx, s.tz);
  }

  /**
   * The same road driven the other way (a stage with `reverse`, maps/shared/types.ts StageDef): the same samples in
   * reverse order, distances counted from this road's end, tangents and curvature flipped, so `lateral` (left of
   * travel) flips too. Geometry is untouched: the terrain, meshes and physics keep using this road; only the stage
   * event (timing, spawn, signs, fans, autopilot) runs on the reversed view.
   */
  reversed(): Road {
    const r = Object.create(Road.prototype) as Road;
    const L = this.length;
    const w = r as unknown as {
      samples: RoadSample[];
      length: number;
      influence: number;
      bridges: RoadSpan[];
      grid: Map<number, number[]>;
      near: NearLists;
      def: RoadDef;
    };
    w.def = this.def;
    w.length = L;
    w.influence = this.influence;
    w.samples = this.samples
      .slice()
      .reverse()
      .map((s) => ({
        ...s,
        dist: L - s.dist,
        tx: -s.tx,
        tz: -s.tz,
        curvature: -s.curvature,
      }));
    w.bridges = this.bridges
      .map((sp) => ({ ...sp, from: L - sp.to, to: L - sp.from }))
      .sort((a, b) => a.from - b.from);
    w.grid = new Map();
    w.near = r.shortLists();
    r.buildGrid();
    return r;
  }
}

function normalizePoint(p: RoadPoint): {
  x: number;
  z: number;
  dy?: number;
  width?: number;
} {
  return Array.isArray(p) ? { x: p[0], z: p[1] } : p;
}

function cellKey(cx: number, cz: number): number {
  return (cx + 32768) * 65536 + (cz + 32768);
}
