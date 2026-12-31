import { Vector3 } from 'three';
import type { TerrainGenerator } from './terrain-gen';
import type { GenCache } from './gen-cache';

/**
 * Chunked, lazily generated, LRU-cached height grid (1 m cells by default).
 *
 * This is THE ground truth shared by physics and rendering: terrain meshes
 * are built from these exact samples with the same triangle split, so wheels
 * never float or sink relative to what you see (at LOD 0).
 *
 * Grid triangle split (per cell, local fx,fz in [0,1)):
 *   fx > fz : triangle (00, 10, 11)      else : (00, 01, 11)
 */
export const CHUNK_CELLS = 64;

/** A sample this far above both its neighbours along an axis is a one-cell crest (m). */
const RIDGE = 0.5;

/** Crest filter along one axis: samples `a2 a h b b2` (a2 / b2 NaN where the grid has no sample there). */
function ridgeAxis(
  h: number,
  a2: number,
  a: number,
  b: number,
  b2: number,
): number {
  // one cell wide
  if (h > Math.max(a, b) + RIDGE) return Math.max(a, b) + 0.15;
  // two cells wide (this sample and one neighbour stand above the samples either side of the pair)
  if (!Number.isNaN(b2) && h > a + RIDGE && b > b2 + RIDGE && h > b2 + RIDGE)
    return Math.max(a, b2) + 0.15;
  if (!Number.isNaN(a2) && h > b + RIDGE && a > a2 + RIDGE && h > a2 + RIDGE)
    return Math.max(b, a2) + 0.15;
  return h;
}

/**
 * Crests one or two cells wide out of a height grid: where two carves meet (a cut wall's sheer rise beside a street
 * pulled down on the other side) the generator leaves a strip a metre wide at the higher level, and a grid samples it
 * as a row of spikes. Such a sample is lowered to just above the land either side. `h` = the sample, then its x
 * neighbours (2 left, 1 left, 1 right, 2 right) and z neighbours likewise; all raw, so neighbouring chunks agree on a
 * shared sample (NaN where a grid has no sample 2 cells out: the two-cell test is skipped there, in both chunks).
 */
export function deRidge(
  h: number,
  l2: number,
  l: number,
  r: number,
  r2: number,
  u2: number,
  u: number,
  d: number,
  d2: number,
): number {
  return Math.min(ridgeAxis(h, l2, l, r, r2), ridgeAxis(h, u2, u, d, d2));
}

/** Anything that can answer height / normal queries (cached heightfield or analytic generator). */
export interface TerrainSampler {
  readonly chunkSize: number;
  height(x: number, z: number): number;
  normal(x: number, z: number, out: Vector3): Vector3;
}

/**
 * Uncached sampler straight from the generator. Used for placement work that
 * spans the whole map (scatter, road-side props, road mesh) so the 1 m
 * physics heightfield is only ever built near the car.
 */
export class AnalyticTerrain implements TerrainSampler {
  readonly chunkSize = CHUNK_CELLS;
  private memo?: Float64Array;
  constructor(private gen: TerrainGenerator) {}
  /**
   * Keeps the last heights asked for, by their exact point, while `on` (the road mesh job: neighbouring faces share
   * their corners). Off, every height is the generator's own.
   */
  remember(on: boolean): void {
    this.memo = on ? new Float64Array(MEMO * 3).fill(NaN) : undefined;
    this.gen.netField?.remember(on);
  }
  /** Top surface: includes the deck of a stage-road bridge (the heightfield is the ground beneath it). */
  height(x: number, z: number): number {
    const m = this.memo;
    if (!m) return this.gen.surfaceHeight(x, z);
    const o = ((x * 73856.093 + z * 19349.663) & (MEMO - 1)) * 3;
    if (m[o] === x && m[o + 1] === z) return m[o + 2];
    const h = this.gen.surfaceHeight(x, z);
    m[o] = x;
    m[o + 1] = z;
    m[o + 2] = h;
    return h;
  }
  /** Same central-difference normal as the heightfield (1 m spacing). */
  normal(x: number, z: number, out: Vector3): Vector3 {
    return out
      .set(
        this.height(x - 1, z) - this.height(x + 1, z),
        2,
        this.height(x, z - 1) - this.height(x, z + 1),
      )
      .normalize();
  }
}

/** Frames a chunk with only its heights is kept unused, once there are too many chunks. */
const LEVELS_KEPT = 600;
/** Heights `AnalyticTerrain.remember` keeps (a power of two). */
const MEMO = 1 << 14;

/**
 * Uncached sampler of the GROUND (no stage-road deck): for things that lie on the land even where a stage-road
 * bridge passes over them - the ribbons, sidewalks and crossings of the streets under it (the analytic sampler
 * put them on the deck: the street climbed up to the bridge and back down).
 */
export class GroundTerrain implements TerrainSampler {
  readonly chunkSize = CHUNK_CELLS;
  constructor(private gen: TerrainGenerator) {}
  height(x: number, z: number): number {
    return this.gen.height(x, z);
  }
  normal(x: number, z: number, out: Vector3): Vector3 {
    const g = this.gen;
    return out
      .set(
        g.height(x - 1, z) - g.height(x + 1, z),
        2,
        g.height(x, z - 1) - g.height(x, z + 1),
      )
      .normalize();
  }
}

/** A chunk's numbers as the disk cache keeps them (world/gen-cache.ts). */
export interface HeightArrays {
  heights: Float32Array;
  normals: Float32Array;
  splat: Uint8Array;
  /** (N+1)^2 x 2, 0..255: [rubble patch, bank shade] (the terrain's `ground` attribute). */
  ground: Uint8Array;
  /** (N+1)^2, 0..255: the straw mat beside the road (only where the map has one, `RoadDef.verge.straw`). */
  straw?: Uint8Array;
}

export class HeightChunk {
  /** (N+3)^2 heights, includes a 1-sample border for normals. */
  readonly heights: Float32Array;
  /** (N+1)^2 xyz normals. */
  readonly normals: Float32Array;
  /** (N+1)^2 RGBA splat weights 0..255 [grass, dirt, rock, gravel]. */
  readonly splat: Uint8Array;
  /** (N+1)^2 x 2 [rubble, bank shade] 0..255 (`TerrainGenerator.rubbleAt`, `bankShade`). */
  readonly ground: Uint8Array;
  /** `HeightArrays.straw`. */
  straw?: Uint8Array;
  lastUsed = 0;

  constructor(
    readonly cx: number,
    readonly cz: number,
    readonly cell: number,
    /** The arrays of an earlier build of this chunk (the disk cache), or new ones to fill. */
    from?: HeightArrays,
  ) {
    const n = CHUNK_CELLS;
    this.heights = from?.heights ?? new Float32Array((n + 3) * (n + 3));
    this.normals = from?.normals ?? new Float32Array((n + 1) * (n + 1) * 3);
    this.splat = from?.splat ?? new Uint8Array((n + 1) * (n + 1) * 4);
    this.ground = from?.ground ?? new Uint8Array((n + 1) * (n + 1) * 2);
    this.straw = from?.straw;
  }

  /** Height at grid vertex (i, j), i/j in [-1, N+1]. */
  h(i: number, j: number): number {
    return this.heights[(j + 1) * (CHUNK_CELLS + 3) + (i + 1)];
  }
}

export class Heightfield implements TerrainSampler {
  readonly chunkSize: number;
  private chunks = new Map<number, HeightChunk>();
  private frame = 0;
  private tmpSplat = new Float32Array(4);
  /** Number of chunks generated so far (for stats). */
  generated = 0;
  /** The load's disk cache of chunks (world/gen-cache.ts); unset: always generated. */
  cache?: GenCache;

  constructor(
    readonly gen: TerrainGenerator,
    readonly cell = 1,
    readonly maxChunks = 900,
  ) {
    this.chunkSize = CHUNK_CELLS * cell;
  }

  get cachedChunks(): number {
    return this.chunks.size;
  }

  /** Call once per frame so LRU eviction knows what is recent. */
  tick(): void {
    this.frame++;
    if (this.chunks.size > this.maxChunks) this.evict();
  }

  hasChunk(cx: number, cz: number): boolean {
    return this.chunks.has(key(cx, cz));
  }

  /** The chunk (x, z) lies in is there: its height costs nothing. */
  has(x: number, z: number): boolean {
    const cs = this.chunkSize;
    return this.hasChunk(Math.floor(x / cs), Math.floor(z / cs));
  }

  /** Synchronous access (physics). Finishes / performs generation if needed. */
  chunk(cx: number, cz: number): HeightChunk {
    const k = key(cx, cz);
    let c = this.chunks.get(k);
    if (!c) c = this.cached(cx, cz);
    if (!c) {
      const job = this.pending.get(k) ?? this.steps(cx, cz);
      let r = job.next();
      while (!r.done) r = job.next();
      c = r.value;
      this.keep(k, c);
    }
    c.lastUsed = this.frame;
    return c;
  }

  /**
   * A chunk with its heights, the rest maybe still to come: a caller that asks for heights alone (a landmark's paving far
   * from the car) does not wait for the splat. `chunk` / `prepare` go on from there.
   */
  private levelled(cx: number, cz: number): HeightChunk {
    const k = key(cx, cz);
    if (this.chunks.has(k)) return this.chunk(cx, cz);
    const known = this.levels.get(k);
    if (known) {
      known.lastUsed = this.frame;
      return known;
    }
    if (this.cached(cx, cz)) return this.chunk(cx, cz);
    const job = this.pending.get(k) ?? this.steps(cx, cz);
    for (;;) {
      const r = job.next();
      if (!r.value) continue;
      if (r.done) this.keep(k, r.value);
      else {
        this.pending.set(k, job);
        this.levels.set(k, r.value);
      }
      r.value.lastUsed = this.frame;
      return r.value;
    }
  }

  /** `height` at a point of the grid (`cell` m), without building the whole chunk it lies in where none is there. */
  nodeHeight(i: number, k: number): number {
    const [x, z] = [i * this.cell, k * this.cell];
    // (thinned crests, `steps`: a height there is not the generator's own)
    return this.gen.nycGround || this.has(x, z)
      ? this.height(x, z)
      : Math.fround(this.gen.height(x, z));
  }

  private keep(k: number, c: HeightChunk): void {
    this.pending.delete(k);
    this.levels.delete(k);
    this.chunks.set(k, c);
  }

  /**
   * Time-sliced generation for streaming: advances the chunk's generation
   * (row by row) until it is done or `deadline` (performance.now()) passes.
   * Returns true when the chunk is ready.
   */
  prepare(cx: number, cz: number, deadline: number): boolean {
    const k = key(cx, cz);
    if (this.chunks.has(k)) return true;
    if (this.cached(cx, cz)) return true;
    let job = this.pending.get(k);
    if (!job) this.pending.set(k, (job = this.steps(cx, cz)));
    while (performance.now() < deadline) {
      const r = job.next();
      if (r.done) {
        r.value.lastUsed = this.frame;
        this.keep(k, r.value);
        return true;
      }
      if (r.value) {
        r.value.lastUsed = this.frame;
        this.levels.set(k, r.value);
      }
    }
    return false;
  }

  /** A chunk generated whole and not kept (the terrain worker: the arrays go to the page). */
  build(cx: number, cz: number): HeightArrays {
    const job = this.steps(cx, cz);
    let r = job.next();
    while (!r.done) r = job.next();
    return r.value;
  }

  /** A chunk the terrain worker generated (world/terrain-jobs.ts); kept unless this thread has it already. */
  put(cx: number, cz: number, a: HeightArrays): void {
    const k = key(cx, cz);
    if (this.chunks.has(k)) return;
    const c = new HeightChunk(cx, cz, this.cell, a);
    c.lastUsed = this.frame;
    this.keep(k, c);
  }

  private pending = new Map<
    number,
    Generator<HeightChunk | undefined, HeightChunk>
  >();
  /** The pending chunks whose heights are done. */
  private levels = new Map<number, HeightChunk>();

  /** The chunk from the disk cache (now in `chunks`), if the load read it. */
  private cached(cx: number, cz: number): HeightChunk | undefined {
    const a = this.cache?.take<HeightArrays>(`h:${cx},${cz}`);
    if (!a) return undefined;
    const c = new HeightChunk(cx, cz, this.cell, a);
    c.lastUsed = this.frame;
    this.keep(key(cx, cz), c);
    return c;
  }

  /** Chunk generation as a generator: yields after every row, and the chunk itself once its heights are done. */
  private *steps(
    cx: number,
    cz: number,
  ): Generator<HeightChunk | undefined, HeightChunk> {
    const n = CHUNK_CELLS;
    const cell = this.cell;
    const c = new HeightChunk(cx, cz, cell);
    const x0 = cx * this.chunkSize;
    const z0 = cz * this.chunkSize;
    const gen = this.gen;
    // Per-job scratch (several chunks can be in progress at once).
    const roadDist = new Float32Array((n + 1) * (n + 1));
    const roadHw = new Float32Array((n + 1) * (n + 1));
    let p = 0;
    let r = 0;
    for (let j = -1; j <= n + 1; j++) {
      for (let i = -1; i <= n + 1; i++) {
        c.heights[p++] = gen.height(x0 + i * cell, z0 + j * cell);
        if (i >= 0 && j >= 0 && i <= n && j <= n) {
          const q = gen.lastRoad;
          roadDist[r] = q.found ? q.distance : Infinity;
          roadHw[r++] = q.halfWidth;
        }
      }
      yield;
    }
    // (the bank shade reads the heights as sampled: a neighbour chunk shares them, the crest filter below may not)
    const shadeOn = (gen.map.terrain.bankShade ?? 0) > 0;
    const raw = shadeOn ? c.heights.slice() : undefined;
    // (the New York ground rules only: `TerrainGenerator.nycGround`)
    if (gen.nycGround) {
      // Thin crests out (a 3 x 3 morphological opening: the min, then the max of the mins): whatever stands more than RIDGE
      // above what is left of it after the opening is a crest under 3 cells wide - a strip / blob left between two terrain
      // carves, sampled as a row of spikes - and is lowered onto it. From the raw samples plus a second ring (computed here)
      // so two chunks agree on the vertices they share. The stage road's own vertices are left alone.
      const W = n + 3;
      const W2 = n + 5;
      const raw2 = new Float32Array(W2 * W2);
      for (let j = -2; j <= n + 2; j++)
        for (let i = -2; i <= n + 2; i++)
          raw2[(j + 2) * W2 + (i + 2)] =
            i >= -1 && i <= n + 1 && j >= -1 && j <= n + 1
              ? c.heights[(j + 1) * W + (i + 1)]
              : gen.height(x0 + i * cell, z0 + j * cell);
      yield;
      const ero = new Float32Array(W * W);
      for (let j = -1; j <= n + 1; j++)
        for (let i = -1; i <= n + 1; i++) {
          let m = Infinity;
          for (let dj = -1; dj <= 1; dj++)
            for (let di = -1; di <= 1; di++)
              m = Math.min(m, raw2[(j + 2 + dj) * W2 + (i + 2 + di)]);
          ero[(j + 1) * W + (i + 1)] = m;
        }
      for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
          const v = j * (n + 1) + i;
          if (roadDist[v] <= roadHw[v] + 1) continue;
          let open = -Infinity;
          for (let dj = -1; dj <= 1; dj++)
            for (let di = -1; di <= 1; di++)
              open = Math.max(open, ero[(j + 1 + dj) * W + (i + 1 + di)]);
          const k = (j + 1) * W + (i + 1);
          if (c.heights[k] > open + RIDGE) c.heights[k] = open + 0.15;
        }
    }
    yield c;
    if (gen.map.road.verge?.straw) c.straw = new Uint8Array((n + 1) * (n + 1));
    const sp = this.tmpSplat;
    let ni = 0;
    let si = 0;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const dx = c.h(i - 1, j) - c.h(i + 1, j);
        const dz = c.h(i, j - 1) - c.h(i, j + 1);
        const len = Math.hypot(dx, 2 * cell, dz);
        const ny = (2 * cell) / len;
        c.normals[ni++] = dx / len;
        c.normals[ni++] = ny;
        c.normals[ni++] = dz / len;
        const x = x0 + i * cell;
        const z = z0 + j * cell;
        const v = si >> 2;
        gen.splat(x, z, 1 - ny, roadDist[v], roadHw[v], sp);
        c.splat[si++] = Math.round(sp[0] * 255);
        c.splat[si++] = Math.round(sp[1] * 255);
        c.splat[si++] = Math.round(sp[2] * 255);
        c.splat[si++] = Math.round(sp[3] * 255);
        c.ground[v * 2] = Math.round(
          gen.rubbleAt(x, z, roadDist[v], roadHw[v]) * 255,
        );
        if (c.straw)
          c.straw[v] = Math.round(
            gen.strawAt(x, z, roadDist[v], roadHw[v]) * 255,
          );
      }
      yield;
    }
    if (raw) {
      yield;
      bankShade(raw, c.ground, (i, j) =>
        gen.height(x0 + i * cell, z0 + j * cell),
      );
    }
    this.generated++;
    if (this.cache?.recording)
      this.cache.put(`h:${cx},${cz}`, {
        heights: c.heights,
        normals: c.normals,
        splat: c.splat,
        ground: c.ground,
        ...(c.straw && { straw: c.straw }),
      } satisfies HeightArrays);
    return c;
  }

  private evict(): void {
    const sorted = [...this.chunks.entries()].sort(
      (a, b) => a[1].lastUsed - b[1].lastUsed,
    );
    const drop = this.chunks.size - Math.floor(this.maxChunks * 0.8);
    for (let i = 0; i < drop; i++) this.chunks.delete(sorted[i][0]);
    // (those only asked for their heights, a while ago)
    for (const [k, c] of this.levels)
      if (c.lastUsed < this.frame - LEVELS_KEPT) {
        this.levels.delete(k);
        this.pending.delete(k);
      }
  }

  /** Height matching the rendered LOD0 triangles. */
  height(x: number, z: number): number {
    const cs = this.chunkSize;
    const cx = Math.floor(x / cs);
    const cz = Math.floor(z / cs);
    const c = this.levelled(cx, cz);
    const lx = (x - cx * cs) / this.cell;
    const lz = (z - cz * cs) / this.cell;
    const i = Math.min(CHUNK_CELLS - 1, Math.floor(lx));
    const j = Math.min(CHUNK_CELLS - 1, Math.floor(lz));
    const fx = lx - i;
    const fz = lz - j;
    const h00 = c.h(i, j);
    const h11 = c.h(i + 1, j + 1);
    if (fx > fz) {
      const h10 = c.h(i + 1, j);
      return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
    }
    const h01 = c.h(i, j + 1);
    return h00 + (h11 - h01) * fx + (h01 - h00) * fz;
  }

  /** Smooth (bilinear) normal. */
  normal(x: number, z: number, out: Vector3): Vector3 {
    const cs = this.chunkSize;
    const cx = Math.floor(x / cs);
    const cz = Math.floor(z / cs);
    const c = this.chunk(cx, cz);
    const lx = (x - cx * cs) / this.cell;
    const lz = (z - cz * cs) / this.cell;
    const i = Math.min(CHUNK_CELLS - 1, Math.floor(lx));
    const j = Math.min(CHUNK_CELLS - 1, Math.floor(lz));
    const fx = lx - i;
    const fz = lz - j;
    const row = CHUNK_CELLS + 1;
    const n = c.normals;
    const a = (j * row + i) * 3;
    const b = a + 3;
    const d = a + row * 3;
    const e = d + 3;
    const w00 = (1 - fx) * (1 - fz);
    const w10 = fx * (1 - fz);
    const w01 = (1 - fx) * fz;
    const w11 = fx * fz;
    out.set(
      n[a] * w00 + n[b] * w10 + n[d] * w01 + n[e] * w11,
      n[a + 1] * w00 + n[b + 1] * w10 + n[d + 1] * w01 + n[e + 1] * w11,
      n[a + 2] * w00 + n[b + 2] * w10 + n[d + 2] * w01 + n[e + 2] * w11,
    );
    return out.normalize();
  }

  /** Splat weights (0..1) at the nearest grid vertex. */
  splatAt(x: number, z: number, out: Float32Array | number[]): void {
    const cs = this.chunkSize;
    const cx = Math.floor(x / cs);
    const cz = Math.floor(z / cs);
    const c = this.chunk(cx, cz);
    const i = Math.round((x - cx * cs) / this.cell);
    const j = Math.round((z - cz * cs) / this.cell);
    const o = (j * (CHUNK_CELLS + 1) + i) * 4;
    for (let k = 0; k < 4; k++) out[k] = c.splat[o + k] / 255;
  }
}

/** Cells round a chunk the bank shade looks out to (m on the 1 m grid). */
const SHADE_R = 4;
/** Directions the bank shade looks along (unit steps on the grid). */
const SHADE_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
];
/** Bank shade per unit of mean horizon above the local slope (0.35 = the foot of a ~45 degree bank on one side). */
const SHADE_GAIN = 2.4;

/**
 * The bank shade (`terrain.bankShade`) of a chunk into `ground` (byte 1 of each vertex): ambient occlusion of the 1 - 4 m
 * relief: in 8 directions the highest rise over the vertex's own tangent plane (so an even slope is not shaded, only a
 * hollow, a ditch, the foot of a bank), as the sine of its angle, averaged. `heights` = the chunk's (N+3)^2 sampled
 * heights (1-cell border); `far(i, j)` = the height of a grid point further out.
 */
export function bankShade(
  heights: Float32Array,
  ground: Uint8Array,
  far: (i: number, j: number) => number,
): void {
  const n = CHUNK_CELLS;
  const R = SHADE_R + 1;
  const W = n + 1 + 2 * R;
  const g = new Float32Array(W * W);
  for (let j = -R; j <= n + R; j++)
    for (let i = -R; i <= n + R; i++)
      g[(j + R) * W + (i + R)] =
        i >= -1 && i <= n + 1 && j >= -1 && j <= n + 1
          ? heights[(j + 1) * (n + 3) + (i + 1)]
          : far(i, j);
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const k = (j + R) * W + (i + R);
      const h0 = g[k];
      const gx = (g[k + 1] - g[k - 1]) / 2;
      const gz = (g[k + W] - g[k - W]) / 2;
      let sum = 0;
      for (const [dx, dz] of SHADE_DIRS) {
        const len = Math.hypot(dx, dz);
        let best = 0;
        for (let r = 1; r <= SHADE_R; r++) {
          const rise = g[k + r * (dz * W + dx)] - h0 - r * (gx * dx + gz * dz);
          const t = rise / (r * len);
          if (t > best) best = t;
        }
        sum += best / Math.sqrt(1 + best * best);
      }
      const v = Math.min(1, (sum / SHADE_DIRS.length) * SHADE_GAIN);
      ground[(j * (n + 1) + i) * 2 + 1] = Math.round(v * 255);
    }
}

function key(cx: number, cz: number): number {
  return (cx + 32768) * 65536 + (cz + 32768);
}
