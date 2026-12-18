import { DataTexture, LinearFilter, RedFormat, UnsignedByteType } from 'three';
import { isTreeType } from '../trees/species';
import { canopyOf } from './aerial-trees';
import type { ScatterChunk } from './scatter';
import type { World } from './world';

/**
 * Trunk feet (`environment.trunkShade`): the ground darkens in a ring round each tree's trunk, where the trunk, its
 * root flare and the litter piled against it shut out the sky and the soil stays damp. A fine window (RES m per
 * texel, N a side) around the camera, rebuilt from the scatter chunks already generated after the camera moved MOVE
 * m, in time slices; the ground shaders read it in `CANOPY_FLOOR` (engine/world-shading.ts `wsTrunkAt`). Baked: no
 * cost per frame but the one texture fetch on the ground.
 */
const RES = 0.25;
const N = 512;
/** Rebuild after the camera moved this far from the window's centre (m; the window reaches 64 m each way). */
const MOVE = 24;
/** Trunk radius (m) for a tree this tall (m), between the bounds: a 24 m tree ~0.3 m. */
const TRUNK_PER_M = 0.0125;
const TRUNK_MIN = 0.08;
const TRUNK_MAX = 0.5;
/** How far past the bark the ring reaches: a fixed share plus some per metre of tree (24 m tree: ~1.6 m). */
const REACH_BASE = 0.8;
const REACH_PER_M = 0.035;

export class TrunkShade {
  readonly texture: DataTexture;
  /** x0, z0 (m), 1 / width, 1 / depth (1/m) of the window on the ground. */
  readonly map = { x0: 0, z0: 0, invW: 1 / (N * RES), invD: 1 / (N * RES) };
  private data = new Uint8Array(N * N);
  private grid = new Float32Array(N * N);
  private bytes = new Uint8Array(N * N);
  private job: Generator<void> | null = null;
  private at = { x: Infinity, z: Infinity };
  private stale = true;
  private last = -Infinity;
  /** Per scatter chunk: its trees as [x, z, trunk radius, ring reach], packed once. */
  private trees = new WeakMap<ScatterChunk, Float32Array>();

  constructor(private world: World) {
    const t = new DataTexture(this.data, N, N, RedFormat, UnsignedByteType);
    t.magFilter = LinearFilter;
    t.minFilter = LinearFilter;
    t.unpackAlignment = 1;
    t.name = 'trunk-shade';
    t.needsUpdate = true;
    this.texture = t;
  }

  /** Start / continue the rebuild around `focus`, at most `budget` ms (loading passes Infinity). */
  update(focus: { x: number; z: number }, now: number, budget: number): void {
    if (!this.job) {
      const dx = focus.x - this.at.x;
      const dz = focus.z - this.at.z;
      const moved = dx * dx + dz * dz >= MOVE * MOVE;
      // New scatter chunks re-run it every few seconds (the first fill, the streamer catching up).
      if (!moved && !(this.stale && now - this.last > 3000)) return;
      this.stale = true;
      this.last = now;
      this.at.x = focus.x;
      this.at.z = focus.z;
      this.job = this.rebuild(focus.x, focus.z);
    }
    const t0 = performance.now();
    while (performance.now() - t0 < budget)
      if (this.job.next().done) {
        this.job = null;
        break;
      }
  }

  private *rebuild(fx: number, fz: number): Generator<void> {
    const span = N * RES;
    // Texel-aligned so the rings do not swim while the window moves.
    const x0 = Math.round((fx - span / 2) / RES) * RES;
    const z0 = Math.round((fz - span / 2) / RES) * RES;
    const grid = this.grid;
    grid.fill(0);
    const cs = this.world.scatter.chunkSize;
    let missing = false;
    for (let cz = Math.floor(z0 / cs); cz * cs <= z0 + span; cz++) {
      for (let cx = Math.floor(x0 / cs); cx * cs <= x0 + span; cx++) {
        const chunk = this.world.scatter.cachedChunk(cx, cz);
        if (!chunk) {
          missing = true;
          continue;
        }
        const t = this.treesOf(chunk);
        for (let o = 0; o < t.length; o += 4)
          ring(grid, x0, z0, t[o], t[o + 1], t[o + 2], t[o + 3]);
        yield;
      }
    }
    const bytes = this.bytes;
    for (let row = 0; row < N; row += 64) {
      const end = (row + 64) * N;
      for (let k = row * N; k < end; k++) bytes[k] = Math.round(grid[k] * 255);
      yield;
    }
    this.data.set(bytes);
    this.map.x0 = x0;
    this.map.z0 = z0;
    this.texture.needsUpdate = true;
    this.stale = missing;
  }

  private treesOf(chunk: ScatterChunk): Float32Array {
    let t = this.trees.get(chunk);
    if (t) return t;
    const out: number[] = [];
    for (const inst of chunk.instances) {
      if (!isTreeType(inst.asset)) continue;
      const c = canopyOf(inst.asset, inst.variant);
      const h = (c.height + c.ry) * inst.scale;
      if (h < 3) continue;
      const r = Math.min(TRUNK_MAX, Math.max(TRUNK_MIN, h * TRUNK_PER_M));
      out.push(inst.x, inst.z, r, r + REACH_BASE + h * REACH_PER_M);
    }
    t = new Float32Array(out);
    this.trees.set(chunk, t);
    return t;
  }
}

/** One trunk's ring into the window: full at the bark, easing out to 0 at `reach` (the darker of overlaps). */
function ring(
  grid: Float32Array,
  x0: number,
  z0: number,
  x: number,
  z: number,
  r: number,
  reach: number,
): void {
  const i0 = Math.max(0, Math.floor((x - reach - x0) / RES));
  const i1 = Math.min(N - 1, Math.ceil((x + reach - x0) / RES));
  const j0 = Math.max(0, Math.floor((z - reach - z0) / RES));
  const j1 = Math.min(N - 1, Math.ceil((z + reach - z0) / RES));
  const w = reach - r;
  for (let j = j0; j <= j1; j++) {
    const dz = z0 + (j + 0.5) * RES - z;
    for (let i = i0; i <= i1; i++) {
      const dx = x0 + (i + 0.5) * RES - x;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d >= reach) continue;
      const u = d <= r ? 1 : 1 - (d - r) / w;
      // Eased: dark close in, a long soft tail.
      const v = u * u * (3 - 2 * u) * (0.55 + 0.45 * u);
      const k = j * N + i;
      if (v > grid[k]) grid[k] = v;
    }
  }
}
