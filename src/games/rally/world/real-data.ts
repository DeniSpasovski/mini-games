import { NearLists, segmentDistance } from './near-lists';
import { smoothstep } from '../../../shared/noise';
import type {
  HeightGridDef,
  HeightmapDef,
  LandcoverDef,
  PathDef,
  RasterDef,
} from '../maps/shared/types';

/**
 * Samplers for real-world map data baked by scripts/realmap/bake.py:
 * elevation grids, the land cover zone raster and the other-roads network.
 * Pure TS (no DOM / three.js scene) so physics tests can use them.
 */

export function base64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Runs of (value byte, LEB128 length) -> `n` bytes. */
function decodeRle(rle: string, n: number): Uint8Array {
  const out = new Uint8Array(n);
  const bytes = base64Bytes(rle);
  let p = 0;
  let o = 0;
  while (p < bytes.length && o < n) {
    const v = bytes[p++];
    let len = 0;
    let shift = 0;
    let b: number;
    do {
      b = bytes[p++];
      len |= (b & 0x7f) << shift;
      shift += 7;
    } while (b & 0x80);
    out.fill(v, o, Math.min(n, o + len));
    o += len;
  }
  return out;
}

/** A byte grid read bilinear (`RasterDef`); 0 outside. */
export class Raster {
  private v: Uint8Array;
  constructor(readonly def: RasterDef) {
    this.v = decodeRle(def.rle, def.cols * def.rows);
  }

  at(x: number, z: number): number {
    const d = this.def;
    const fx = (x - d.originX) / d.cell;
    const fz = (z - d.originZ) / d.cell;
    if (fx < 0 || fz < 0 || fx > d.cols - 1 || fz > d.rows - 1) return 0;
    const i = Math.min(Math.floor(fx), d.cols - 2);
    const j = Math.min(Math.floor(fz), d.rows - 2);
    const tx = fx - i;
    const tz = fz - j;
    const k = j * d.cols + i;
    const v = this.v;
    const a = v[k] + (v[k + 1] - v[k]) * tx;
    const b = v[k + d.cols] + (v[k + d.cols + 1] - v[k + d.cols]) * tx;
    return (a + (b - a) * tz) * d.scale;
  }

  /** `at` for `out.length` points from (x0, z) `step` m apart along x: a whole row at once (big grids at load). */
  row(x0: number, z: number, step: number, out: Float32Array): void {
    const d = this.def;
    const fz = (z - d.originZ) / d.cell;
    if (fz < 0 || fz > d.rows - 1) {
      out.fill(0);
      return;
    }
    const j = Math.min(Math.floor(fz), d.rows - 2);
    const tz = fz - j;
    const v = this.v;
    for (let n = 0; n < out.length; n++) {
      const fx = (x0 + n * step - d.originX) / d.cell;
      if (fx < 0 || fx > d.cols - 1) {
        out[n] = 0;
        continue;
      }
      const i = Math.min(Math.floor(fx), d.cols - 2);
      const tx = fx - i;
      const k = j * d.cols + i;
      const a = v[k] + (v[k + 1] - v[k]) * tx;
      const b = v[k + d.cols] + (v[k + d.cols + 1] - v[k + d.cols]) * tx;
      out[n] = (a + (b - a) * tz) * d.scale;
    }
  }
}

class HeightGrid {
  readonly h: Float32Array;
  readonly x1: number;
  readonly z1: number;
  constructor(
    readonly def: HeightGridDef,
    base: number,
    step: number,
  ) {
    this.h = new Float32Array(def.cols * def.rows);
    if (def.values) {
      for (let i = 0; i < this.h.length; i++)
        this.h[i] = base + def.values[i] * step;
    } else {
      const v = new DataView(base64Bytes(def.data!).buffer);
      for (let i = 0; i < this.h.length; i++)
        this.h[i] = base + v.getInt16(i * 2, true) * step;
    }
    this.x1 = def.originX + (def.cols - 1) * def.cell;
    this.z1 = def.originZ + (def.rows - 1) * def.cell;
  }

  /** 0 outside, 1 inside (more than `blend` cells from the edge). */
  weight(x: number, z: number, blend: number): number {
    const d = this.def;
    const e = Math.min(x - d.originX, this.x1 - x, z - d.originZ, this.z1 - z);
    return e <= 0 ? 0 : smoothstep(0, blend * d.cell, e);
  }

  /** Bicubic (Catmull-Rom) sample, clamped at the edges. */
  sample(x: number, z: number): number {
    const d = this.def;
    const fx = (x - d.originX) / d.cell;
    const fz = (z - d.originZ) / d.cell;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    let r = 0;
    for (let m = -1; m <= 2; m++) {
      const jj = Math.min(d.rows - 1, Math.max(0, j + m)) * d.cols;
      const row =
        cr(
          this.h[jj + Math.min(d.cols - 1, Math.max(0, i - 1))],
          this.h[jj + Math.min(d.cols - 1, Math.max(0, i))],
          this.h[jj + Math.min(d.cols - 1, Math.max(0, i + 1))],
          this.h[jj + Math.min(d.cols - 1, Math.max(0, i + 2))],
          tx,
        ) * crWeight(m, tz);
      r += row;
    }
    return r;
  }
}

/** Catmull-Rom interpolation between b and c. */
function cr(a: number, b: number, c: number, d: number, t: number): number {
  return (
    b +
    0.5 *
      t *
      (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
  );
}

/** Catmull-Rom basis weight of tap m (-1..2) at t. */
function crWeight(m: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  switch (m) {
    case -1:
      return 0.5 * (-t3 + 2 * t2 - t);
    case 0:
      return 0.5 * (3 * t3 - 5 * t2 + 2);
    case 1:
      return 0.5 * (-3 * t3 + 4 * t2 + t);
    default:
      return 0.5 * (t3 - t2);
  }
}

/** Bucket size (m) of RealHeight's grid index. */
const GRID_BUCKET = 128;

/**
 * Real elevation: the grids in order, each blended into the ones after it over its edge (the last, the coarse horizon
 * grid, everywhere). Many small grids (lidar tiles, scripts/realmap/network_survey.py) are looked up through a bucket
 * index: a point only visits the grids whose box holds it.
 */
export class RealHeight {
  private grids: HeightGrid[];
  private offset: number;
  /** Bucket key -> the grids (in order, the last one always) whose box reaches into the bucket. */
  private index = new Map<number, HeightGrid[]>();
  private all: HeightGrid[];

  constructor(def: HeightmapDef) {
    this.grids = def.grids.map((g) => new HeightGrid(g, def.base, def.step));
    this.offset = def.offset ?? 0;
    this.all = this.grids;
    const big = this.grids.filter(
      (g) => g.def.cols * g.def.cell > GRID_BUCKET * 8,
    );
    if (this.grids.length - big.length < 4) return;
    // small grids: indexed by bucket; big ones (and the last) are in every list
    for (const g of this.grids) {
      if (big.includes(g) || g === this.grids[this.grids.length - 1]) continue;
      const d = g.def;
      for (
        let bz = Math.floor(d.originZ / GRID_BUCKET);
        bz <= Math.floor(g.z1 / GRID_BUCKET);
        bz++
      )
        for (
          let bx = Math.floor(d.originX / GRID_BUCKET);
          bx <= Math.floor(g.x1 / GRID_BUCKET);
          bx++
        ) {
          const k = bucketKey(bx, bz);
          if (!this.index.has(k)) this.index.set(k, []);
          this.index.get(k)!.push(g);
        }
    }
    const order = new Map(this.grids.map((g, i) => [g, i]));
    const rest = this.grids.filter(
      (g) => big.includes(g) || g === this.grids[this.grids.length - 1],
    );
    for (const [k, list] of this.index)
      this.index.set(
        k,
        [...list, ...rest].sort((a, b) => order.get(a)! - order.get(b)!),
      );
    this.all = rest;
  }

  height(x: number, z: number): number {
    const grids =
      this.index.size > 0
        ? (this.index.get(
            bucketKey(Math.floor(x / GRID_BUCKET), Math.floor(z / GRID_BUCKET)),
          ) ?? this.all)
        : this.all;
    let h = 0;
    let wLeft = 1;
    for (let k = 0; k < grids.length && wLeft > 0; k++) {
      const g = grids[k];
      const last = k === grids.length - 1;
      const w = last ? 1 : g.weight(x, z, 6);
      if (w <= 0) continue;
      h += g.sample(x, z) * w * wLeft;
      wLeft *= 1 - w;
    }
    return h - this.offset;
  }
}

function bucketKey(bx: number, bz: number): number {
  return (bx + 32768) * 65536 + (bz + 32768);
}

/** Land cover zone raster (nearest cell) with bilinear helpers. */
export class Landcover {
  readonly zones: Uint8Array;
  readonly coverNames: string[];
  /** zone -> index into coverNames */
  readonly zoneCover: Uint8Array;
  /** The real canopy share (0-1) and stand height (m), `LandcoverDef.canopy`. */
  readonly canopy?: { cover: Raster; height: Raster };

  readonly def: LandcoverDef;

  constructor(base: LandcoverDef) {
    // `paint` parcels become zones of their own after the baked ones.
    const def = (this.def = base.paint?.length
      ? {
          ...base,
          zones: [
            ...base.zones,
            ...base.paint.map((p) => ({ cover: p.cover, angle: p.angle })),
          ],
        }
      : base);
    this.zones = decodeRle(def.rle, def.cols * def.rows);
    if (base.canopy)
      this.canopy = {
        cover: new Raster(base.canopy.cover),
        height: new Raster(base.canopy.height),
      };
    base.paint?.forEach((p, k) =>
      this.paint(p.poly, base.zones.length + k, p.over),
    );
    this.coverNames = [...new Set(def.zones.map((z) => z.cover))];
    this.zoneCover = new Uint8Array(
      def.zones.map((z) => this.coverNames.indexOf(z.cover)),
    );
  }

  /** Set every cell whose centre is inside `poly` (world x, z pairs) to `zone` (only cells of the `over` covers). */
  private paint(poly: number[], zone: number, over?: string[]): void {
    const d = this.def;
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < poly.length; i += 2) {
      x0 = Math.min(x0, poly[i]);
      x1 = Math.max(x1, poly[i]);
      z0 = Math.min(z0, poly[i + 1]);
      z1 = Math.max(z1, poly[i + 1]);
    }
    const i0 = Math.max(0, Math.floor((x0 - d.originX) / d.cell));
    const i1 = Math.min(d.cols - 1, Math.floor((x1 - d.originX) / d.cell));
    const j0 = Math.max(0, Math.floor((z0 - d.originZ) / d.cell));
    const j1 = Math.min(d.rows - 1, Math.floor((z1 - d.originZ) / d.cell));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const x = d.originX + (i + 0.5) * d.cell;
        const z = d.originZ + (j + 0.5) * d.cell;
        let inside = false;
        for (let a = 0, b = poly.length - 2; a < poly.length; b = a, a += 2)
          if (
            poly[a + 1] > z !== poly[b + 1] > z &&
            x <
              ((poly[b] - poly[a]) * (z - poly[a + 1])) /
                (poly[b + 1] - poly[a + 1]) +
                poly[a]
          )
            inside = !inside;
        const k = j * d.cols + i;
        if (inside && (!over || over.includes(d.zones[this.zones[k]]?.cover)))
          this.zones[k] = zone;
      }
  }

  /** Zone id at a point, -1 outside the raster. */
  zoneAt(x: number, z: number): number {
    const d = this.def;
    const i = Math.floor((x - d.originX) / d.cell);
    const j = Math.floor((z - d.originZ) / d.cell);
    if (i < 0 || j < 0 || i >= d.cols || j >= d.rows) return -1;
    return this.zones[j * d.cols + i];
  }

  coverAt(x: number, z: number): string | undefined {
    const zone = this.zoneAt(x, z);
    return zone < 0 ? undefined : this.def.zones[zone].cover;
  }

  /** Per cover set: each cell's distance to the nearest cell of another cover (`depthAt`). */
  private depths = new Map<string, Float32Array>();

  /**
   * Distance (m) from a point's cell to the nearest cell whose cover is not in `woods` (chamfer distance between cell
   * centres; past the raster's edge counts as woods): how deep in the woods it stands. Infinity outside the raster.
   * Built once per cover set (~1 M cells: tens of ms).
   */
  depthAt(woods: string[], x: number, z: number): number {
    const d = this.def;
    const i = Math.floor((x - d.originX) / d.cell);
    const j = Math.floor((z - d.originZ) / d.cell);
    if (i < 0 || j < 0 || i >= d.cols || j >= d.rows) return Infinity;
    const key = woods.join(',');
    let f = this.depths.get(key);
    if (!f) this.depths.set(key, (f = this.depthField(woods)));
    return f[j * d.cols + i];
  }

  private depthField(woods: string[]): Float32Array {
    const { cols, rows, cell } = this.def;
    const inside = this.zoneMask(woods);
    const f = new Float32Array(cols * rows);
    for (let k = 0; k < f.length; k++) f[k] = inside[this.zones[k]] ? 1e9 : 0;
    const a = cell;
    const b = cell * Math.SQRT2;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        let v = f[k];
        if (v === 0) continue;
        if (i > 0) v = Math.min(v, f[k - 1] + a);
        if (j > 0) {
          v = Math.min(v, f[k - cols] + a);
          if (i > 0) v = Math.min(v, f[k - cols - 1] + b);
          if (i < cols - 1) v = Math.min(v, f[k - cols + 1] + b);
        }
        f[k] = v;
      }
    for (let j = rows - 1; j >= 0; j--)
      for (let i = cols - 1; i >= 0; i--) {
        const k = j * cols + i;
        let v = f[k];
        if (v === 0) continue;
        if (i < cols - 1) v = Math.min(v, f[k + 1] + a);
        if (j < rows - 1) {
          v = Math.min(v, f[k + cols] + a);
          if (i < cols - 1) v = Math.min(v, f[k + cols + 1] + b);
          if (i > 0) v = Math.min(v, f[k + cols - 1] + b);
        }
        f[k] = v;
      }
    return f;
  }

  /** Bool per zone: zone's cover is in `covers`. */
  zoneMask(covers: string[]): Uint8Array {
    return new Uint8Array(
      this.def.zones.map((z) => (covers.includes(z.cover) ? 1 : 0)),
    );
  }
}

export interface PathQuery {
  found: boolean;
  /** Distance from the path centreline (m). */
  distance: number;
  halfWidth: number;
  path: number;
  /** Distance along that path to the nearest centreline point (m). */
  along: number;
}

export function newPathQuery(): PathQuery {
  return { found: false, distance: Infinity, halfWidth: 0, path: -1, along: 0 };
}

const PCELL = 32;
/** Length over which a way running on from the stage road widens to its width (`PathDef.widenEnd`, m). */
const WIDEN_LEN = 30;
/** Length of a lane-drop taper (m). */
const TAPER_LEN = 45;
/** Paths affect terrain at most this far beyond their edge (m). */
export const PATH_REACH = 10;

/** (dx, dz) is longer than `reach` m, by more than any rounding. */
const beyond = (dx: number, dz: number, reach: number): boolean => {
  const r = reach + 1e-6;
  return r < 0 || dx * dx + dz * dz > r * r;
};

/** Other roads / tracks / canals with a spatial grid for nearest-edge queries. */
export class PathNetwork {
  private segs: Float32Array;
  private segPath: Uint16Array;
  /** Distance along its path at each segment start (m). */
  private segAlong: Float32Array;
  /** Length of each path (m). */
  readonly lengths: number[] = [];
  private grid = new Map<number, number[]>();
  /** The grid's lists cut to an 8 m cell: the segments within PATH_REACH of their path's edge somewhere in it. */
  private readonly near = new NearLists(PCELL / 4, (list, x, z, half) => {
    const s = this.segs;
    return Array.from(list).filter((si) => {
      const o = si * 4;
      return (
        segmentDistance(
          s[o],
          s[o + 1],
          s[o + 2] - s[o],
          s[o + 3] - s[o + 1],
          x,
          z,
        ) <=
        PATH_REACH + this.widest[this.segPath[si]] + half
      );
    });
  });
  private twoScratch: {
    pi: number;
    edge: number;
    d: number;
    hw: number;
    along: number;
  }[] = [];

  /** Half width at each path's start / end (the width tapers to meet a continuing way of another width). */
  private endHw: Float32Array;
  /** Length over which each path tapers (m). */
  private taper: Float32Array;
  /** Its ends keep their width this far first (m): what lies under the network road it carries on. */
  private hold: Float32Array;
  /** The widest half width each path has anywhere (m). */
  private widest: Float64Array;

  constructor(readonly paths: PathDef[]) {
    const segs: number[] = [];
    const sp: number[] = [];
    const sa: number[] = [];
    paths.forEach((p, pi) => {
      let along = 0;
      for (let k = 0; k + 3 < p.pts.length; k += 2) {
        segs.push(p.pts[k], p.pts[k + 1], p.pts[k + 2], p.pts[k + 3]);
        sp.push(pi);
        sa.push(along);
        along += Math.hypot(
          p.pts[k + 2] - p.pts[k],
          p.pts[k + 3] - p.pts[k + 1],
        );
      }
      this.lengths.push(along);
    });
    this.endHw = new Float32Array(paths.length * 2);
    this.taper = new Float32Array(paths.length);
    this.hold = new Float32Array(paths.length);
    this.buildTapers();
    this.widest = new Float64Array(paths.length);
    paths.forEach((_, pi) => this.measure(pi));
    this.segs = new Float32Array(segs);
    this.segPath = new Uint16Array(sp);
    this.segAlong = new Float32Array(sa);
    for (let s = 0; s < sp.length; s++) {
      const r = paths[sp[s]].width / 2 + PATH_REACH;
      const o = s * 4;
      const ax = this.segs[o];
      const az = this.segs[o + 1];
      const bx = this.segs[o + 2];
      const bz = this.segs[o + 3];
      const x0 = Math.floor((Math.min(ax, bx) - r) / PCELL);
      const x1 = Math.floor((Math.max(ax, bx) + r) / PCELL);
      const z0 = Math.floor((Math.min(az, bz) - r) / PCELL);
      const z1 = Math.floor((Math.max(az, bz) + r) / PCELL);
      for (let cz = z0; cz <= z1; cz++)
        for (let cx = x0; cx <= x1; cx++) {
          const k = (cx + 32768) * 65536 + (cz + 32768);
          let l = this.grid.get(k);
          if (!l) this.grid.set(k, (l = []));
          l.push(s);
        }
    }
  }

  /**
   * Where a carriageway continues into a way of another width (a lane drop / lane gain), both ribbons narrow
   * or widen to the mean over TAPER_LEN so the roads meet without a notch. Only for carriageways of the
   * same class (OSM kind) that join end to end (collinear), never at junctions.
   */
  private buildTapers(): void {
    const n = this.paths.length;
    const ends: { x: number; z: number; dx: number; dz: number }[] = [];
    for (const p of this.paths) {
      const m = p.pts.length;
      for (const atEnd of [false, true]) {
        const e = atEnd ? m - 2 : 0;
        const q = atEnd ? m - 4 : 2;
        const dx = p.pts[e] - p.pts[q];
        const dz = p.pts[e + 1] - p.pts[q + 1];
        const l = Math.hypot(dx, dz) || 1;
        ends.push({ x: p.pts[e], z: p.pts[e + 1], dx: dx / l, dz: dz / l });
      }
    }
    for (let i = 0; i < n; i++) {
      const p = this.paths[i];
      this.endHw[i * 2] = this.endHw[i * 2 + 1] = p.width / 2;
      this.taper[i] = 0;
    }
    const grid = new Map<string, number[]>();
    ends.forEach((e, k) => {
      const key = `${Math.floor(e.x / 4)},${Math.floor(e.z / 4)}`;
      (grid.get(key) ?? grid.set(key, []).get(key)!).push(k);
    });
    for (let i = 0; i < n; i++) {
      const p = this.paths[i];
      if (p.surface !== 'tarmac') continue;
      const L = this.lengths[i];
      for (const atEnd of [false, true]) {
        const a = ends[i * 2 + (atEnd ? 1 : 0)];
        const near: number[] = [];
        for (let gx = -1; gx <= 1; gx++)
          for (let gz = -1; gz <= 1; gz++)
            near.push(
              ...(grid.get(
                `${Math.floor(a.x / 4) + gx},${Math.floor(a.z / 4) + gz}`,
              ) ?? []),
            );
        let join = -1;
        let at: (typeof ends)[number] | undefined;
        for (const k of near) {
          const j = k >> 1;
          if (j === i) continue;
          const q = this.paths[j];
          if (q.surface !== 'tarmac' || q.kind !== p.kind) continue;
          const b = ends[k];
          if (Math.hypot(a.x - b.x, a.z - b.z) > 1.5) continue;
          // End to end: the other way leaves in the direction this one arrives.
          if (a.dx * -b.dx + a.dz * -b.dz < 0.85) continue;
          if (join >= 0) {
            join = -2; // a fork / merge: leave it alone
            break;
          }
          join = j;
          at = b;
        }
        if (join < 0) continue;
        const q = this.paths[join];
        if (Math.abs(q.width - p.width) < 0.6) continue;
        // (a lane gained on one side, the ways' middles that far apart: their other edges are in line already)
        const [m, o] = [a, at!];
        const aside = Math.hypot(m.x - o.x, m.z - o.z);
        const step = Math.abs(q.width - p.width) / 2;
        if (aside > 0.3 && Math.abs(aside - step) < 0.1) continue;
        this.endHw[i * 2 + (atEnd ? 1 : 0)] = (p.width + q.width) / 4;
        this.taper[i] = Math.max(this.taper[i], Math.min(TAPER_LEN, L * 0.45));
      }
    }
    // A way running on from the stage road (`PathDef.widenEnd`: straight on where it turns, or off its start / finish): the stage road's width.
    for (let i = 0; i < n; i++) {
      const w = this.paths[i].widenEnd;
      if (!w) continue;
      this.endHw[i * 2 + (w.atEnd ? 1 : 0)] = w.width / 2;
      this.taper[i] = Math.max(
        this.taper[i],
        Math.min(WIDEN_LEN, this.lengths[i] * 0.45),
      );
    }
    // A way that merges into another (`PathDef.mergeTaper`): its end narrows to a point.
    for (let i = 0; i < n; i++) {
      const m = this.paths[i].mergeTaper;
      if (!m) continue;
      this.endHw[i * 2 + 1] = 0.15;
      this.taper[i] = Math.max(
        this.taper[i],
        Math.min(m, this.lengths[i] * 0.45),
      );
    }
  }

  /**
   * Path `pi`'s start / end takes the width (m) of the network road it carries on (`TerrainGenerator.meetNetwork`), its
   * first `hold` m whole: they lie under that road.
   */
  meetWidth(pi: number, atEnd: boolean, width: number, hold: number): void {
    const L = this.lengths[pi];
    const H = Math.max(this.hold[pi], Math.min(hold, L * 0.25));
    this.hold[pi] = H;
    this.endHw[pi * 2 + (atEnd ? 1 : 0)] = width / 2;
    this.taper[pi] = Math.min(TAPER_LEN, L / 2 - H);
    this.measure(pi);
  }

  /** The segments a query at (x, z) looks through. */
  private listAt(x: number, z: number): ArrayLike<number> | undefined {
    const short = this.near.at(x, z);
    if (short) return short;
    const all = this.grid.get(
      (Math.floor(x / PCELL) + 32768) * 65536 + (Math.floor(z / PCELL) + 32768),
    );
    return all && this.near.learn(all);
  }

  private measure(pi: number): void {
    this.near.clear();
    const hw = this.paths[pi].width / 2;
    this.widest[pi] =
      hw +
      Math.max(0, this.endHw[pi * 2] - hw) +
      Math.max(0, this.endHw[pi * 2 + 1] - hw);
  }

  /** Half width the ground is laid to: the path's own, or what it eases to at a network road's end (`meetWidth`). */
  private groundHw(pi: number, along: number): number {
    return this.hold[pi] > 0
      ? this.halfWidthAt(pi, along)
      : this.paths[pi].width / 2;
  }

  /** Half width of path `pi` at `along` metres: its own, tapering towards the ends that meet a different width. */
  halfWidthAt(pi: number, along: number): number {
    const hw = this.paths[pi].width / 2;
    const T = this.taper[pi];
    if (T <= 0) return hw;
    const L = this.lengths[pi];
    const H = this.hold[pi];
    const s = Math.min(1, Math.max(0, 1 - (along - H) / T));
    const e = Math.min(1, Math.max(0, 1 - (L - along - H) / T));
    return (
      hw +
      (this.endHw[pi * 2] - hw) * s * s * (3 - 2 * s) +
      (this.endHw[pi * 2 + 1] - hw) * e * e * (3 - 2 * e)
    );
  }

  /**
   * Path whose EDGE is nearest to (x, z) within PATH_REACH, optionally only paths with
   * a given surface / accepted by `accept(pathIndex)`. `distance` is from the centreline.
   */
  query(
    x: number,
    z: number,
    out: PathQuery,
    surface?: PathDef['surface'],
    accept?: (path: number) => boolean,
  ): PathQuery {
    out.found = false;
    out.distance = Infinity;
    const l = this.listAt(x, z);
    if (!l) return out;
    let best = PATH_REACH;
    const s = this.segs;
    for (let k = 0; k < l.length; k++) {
      const si = l[k];
      const pi = this.segPath[si];
      const o = si * 4;
      const ex = s[o + 2] - s[o];
      const ez = s[o + 3] - s[o + 1];
      const len2 = ex * ex + ez * ez || 1e-9;
      let t = ((x - s[o]) * ex + (z - s[o + 1]) * ez) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = s[o] + ex * t - x;
      const dz = s[o + 1] + ez * t - z;
      if (beyond(dx, dz, best + this.widest[pi])) continue;
      if (surface && this.paths[pi].surface !== surface) continue;
      if (accept && !accept(pi)) continue;
      const d = Math.hypot(dx, dz);
      const along = this.segAlong[si] + t * Math.sqrt(len2);
      const hw = this.groundHw(pi, along);
      const edge = d - hw;
      if (edge < best) {
        best = edge;
        out.found = true;
        out.distance = d;
        out.halfWidth = hw;
        out.path = pi;
        out.along = along;
      }
    }
    return out;
  }

  /**
   * Like `query`, but also reports the NEAREST OTHER path (second best, a different path index) in `out2`:
   * where two roads run close together at different heights the terrain blends both instead of flipping
   * between them at the line where they are equally near.
   */
  queryTwo(
    x: number,
    z: number,
    out: PathQuery,
    out2: PathQuery,
    accept?: (path: number) => boolean,
  ): PathQuery {
    out.found = false;
    out.distance = Infinity;
    out2.found = false;
    out2.distance = Infinity;
    const l = this.listAt(x, z);
    if (!l) return out;
    const s = this.segs;
    // Nearest segment per path (a cell holds few paths).
    const seen = this.twoScratch;
    seen.length = 0;
    for (let k = 0; k < l.length; k++) {
      const si = l[k];
      const pi = this.segPath[si];
      const o = si * 4;
      const ex = s[o + 2] - s[o];
      const ez = s[o + 3] - s[o + 1];
      const len2 = ex * ex + ez * ez || 1e-9;
      let t = ((x - s[o]) * ex + (z - s[o + 1]) * ez) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = s[o] + ex * t - x;
      const dz = s[o + 1] + ez * t - z;
      if (beyond(dx, dz, PATH_REACH + this.widest[pi])) continue;
      if (accept && !accept(pi)) continue;
      const d = Math.hypot(dx, dz);
      const along = this.segAlong[si] + t * Math.sqrt(len2);
      const hw = this.groundHw(pi, along);
      const edge = d - hw;
      if (edge >= PATH_REACH) continue;
      const prev = seen.find((c) => c.pi === pi);
      if (!prev) seen.push({ pi, edge, d, hw, along });
      else if (edge < prev.edge) {
        prev.edge = edge;
        prev.d = d;
        prev.hw = hw;
        prev.along = along;
      }
    }
    if (!seen.length) return out;
    seen.sort((a, b) => a.edge - b.edge);
    const fill = (q: PathQuery, c: (typeof seen)[number]) => {
      q.found = true;
      q.distance = c.d;
      q.halfWidth = c.hw;
      q.path = c.pi;
      q.along = c.along;
    };
    fill(out, seen[0]);
    if (seen.length > 1) fill(out2, seen[1]);
    return out;
  }

  /**
   * Whether any path can be found (`query`) from a point of the square [x0, x0 + size) x [z0, z0 + size): false means
   * every query there misses (the scatter skips a chunk's channel rules on it).
   */
  touches(x0: number, z0: number, size: number): boolean {
    const c0 = Math.floor(x0 / PCELL);
    const c1 = Math.floor((x0 + size - 1e-6) / PCELL);
    const r0 = Math.floor(z0 / PCELL);
    const r1 = Math.floor((z0 + size - 1e-6) / PCELL);
    for (let cx = c0; cx <= c1; cx++)
      for (let cz = r0; cz <= r1; cz++)
        if (this.grid.has((cx + 32768) * 65536 + (cz + 32768))) return true;
    return false;
  }

  private sideA = { x: 0, z: 0 };
  private sideB = { x: 0, z: 0 };
  /** Side of path `pi` that (x, z) lies on, near `along` m: 1 = right looking along the path, -1 = left. */
  sideOf(pi: number, along: number, x: number, z: number): 1 | -1 {
    const a = this.sideA;
    const b = this.sideB;
    this.pointAt(pi, along - 1, a);
    this.pointAt(pi, along + 1, b);
    // Right of the direction (tx, tz) is (-tz, tx).
    return (x - a.x) * -(b.z - a.z) + (z - a.z) * (b.x - a.x) >= 0 ? 1 : -1;
  }

  /** Point at `along` metres on path `pi` (clamped to its ends). */
  pointAt(pi: number, along: number, out: { x: number; z: number }): void {
    const pts = this.paths[pi].pts;
    let a = Math.max(0, along);
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const L = Math.hypot(pts[k + 2] - pts[k], pts[k + 3] - pts[k + 1]);
      if (a <= L || k + 5 >= pts.length) {
        const t = L > 0 ? Math.min(1, a / L) : 0;
        out.x = pts[k] + (pts[k + 2] - pts[k]) * t;
        out.z = pts[k + 1] + (pts[k + 3] - pts[k + 1]) * t;
        return;
      }
      a -= L;
    }
    out.x = pts[0];
    out.z = pts[1];
  }
}

/**
 * World (x, z) -> WGS84 for real-world maps. Same local projection as
 * scripts/realmap/bake.py (+X east, +Z south from `origin`).
 */
export function worldToGeo(
  origin: { lat: number; lon: number },
  x: number,
  z: number,
): { lat: number; lon: number } {
  const p = (origin.lat * Math.PI) / 180;
  const my = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p);
  const mx = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p);
  return { lat: origin.lat - z / my, lon: origin.lon + x / mx };
}

/** WGS84 -> world (x, z) for real-world maps: the inverse of `worldToGeo`. */
export function geoToWorld(
  origin: { lat: number; lon: number },
  lat: number,
  lon: number,
): { x: number; z: number } {
  const p = (origin.lat * Math.PI) / 180;
  const my = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p);
  const mx = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p);
  return { x: (lon - origin.lon) * mx, z: (origin.lat - lat) * my };
}
