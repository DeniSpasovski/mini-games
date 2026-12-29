import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import type { TerrainAnswer, TerrainJobs } from './terrain-jobs';
import { getTerrainMaterial } from './terrain-material';

/** Vertex spacing of the far ground (m). */
const FAR_STEP = 32;
/** Chunk rows per worker job: small jobs, so the streamer's tiles wait little behind them. */
const STRIP_ROWS = 4;
/**
 * Least time between index uploads (ms). The index is never written while the GPU may still draw from it: a write
 * into a buffer in use stalls ANGLE / D3D11 (frames of 100-170 ms on Jackie). Two index buffers take turns instead:
 * the whole index goes into the idle one, then the mesh switches to it.
 */
const SWAP_MS = 250;

/**
 * Ground under the whole map at FAR_STEP, for a road network map whose streamed tiles come from the terrain worker
 * (`TerrainOptions.jobs`): the one worker cannot keep up with the far tiles at speed, and the sky showed through
 * where they were missing. One mesh, one draw, sampled by the worker in strips (nearest the start first) after it
 * is ready; a chunk's cells are left out of the index while a streamed tile covers it (`cover`, SWAP_MS).
 */
export class FarGround {
  readonly mesh: Mesh;
  private nx: number;
  private nz: number;
  private q: number;
  private covered: Uint8Array;
  /** Strips (first chunk row) still to sample, nearest the focus first. */
  private strips: number[] = [];
  private sampled: Uint8Array;
  private inflight = false;
  /**
   * The index and vertices as they should be; copied into the idle one of `ring` (two geometries with their own
   * buffers) at most every SWAP_MS. `version` counts vertex changes (strips in).
   */
  private data: Uint16Array | Uint32Array;
  private P: Float32Array;
  private N: Float32Array;
  private S: Uint8Array;
  private version = 0;
  private ring: [BufferGeometry, BufferGeometry];
  private live = 0;
  private dirty = false;
  private swapped = 0;

  constructor(
    private lim: { x0: number; x1: number; z0: number; z1: number },
    private cs: number,
    private jobs: TerrainJobs,
    focusZ: number,
  ) {
    const q = (this.q = Math.max(1, Math.round(cs / FAR_STEP)));
    const cw = lim.x1 - lim.x0 + 1;
    const ch = lim.z1 - lim.z0 + 1;
    this.nx = cw * q + 1;
    this.nz = ch * q + 1;
    const verts = this.nx * this.nz;
    this.covered = new Uint8Array(cw * ch);
    this.sampled = new Uint8Array(Math.ceil(ch / STRIP_ROWS));
    this.P = new Float32Array(verts * 3);
    this.N = new Float32Array(verts * 3);
    this.S = new Uint8Array(verts * 4);
    // (all degenerate until a strip is in: 6 per quad, q x q quads per chunk, a chunk's together)
    const n = cw * ch * q * q * 6;
    const make = () =>
      verts > 65535 ? new Uint32Array(n) : new Uint16Array(n);
    this.data = make();
    const geometry = () => {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(this.P.slice(), 3));
      g.setAttribute('normal', new BufferAttribute(this.N.slice(), 3));
      g.setAttribute('splat', new BufferAttribute(this.S.slice(), 4, true));
      g.setIndex(new BufferAttribute(make(), 1));
      g.userData.version = 0;
      return g;
    };
    this.ring = [geometry(), geometry()];
    this.mesh = new Mesh(this.ring[0], getTerrainMaterial(true));
    this.mesh.name = 'terrain far ground';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    for (let s = 0; s < this.sampled.length; s++) this.strips.push(s);
    const fz = Math.floor(focusZ / cs) - lim.z0 + 0.5; // (the middle of its chunk row)
    // (rows from the focus to the strip: 0 for the strip holding it)
    const far = (s: number) =>
      Math.max(0, s * STRIP_ROWS - fz, fz - (s + 1) * STRIP_ROWS);
    this.strips.sort((a, b) => far(a) - far(b));
  }

  /** Every strip is in, or cannot be had. */
  get whole(): boolean {
    return !this.inflight && (!this.strips.length || this.jobs.failed);
  }

  /** Sends the next strip once the worker is ready and the last one is in; `all`: and the rest after it (the load). */
  sample(all = false): void {
    if (!this.inflight && this.strips.length && this.jobs.ready) {
      const s = this.strips.shift()!;
      const r0 = s * STRIP_ROWS;
      const rows = Math.min(STRIP_ROWS, this.lim.z1 - this.lim.z0 + 1 - r0);
      const nz = rows * this.q + 1;
      this.inflight = true;
      const sent = this.jobs.tile(
        {
          x: this.lim.x0 * this.cs,
          z: (this.lim.z0 + r0) * this.cs,
          d: this.cs / this.q,
          nx: this.nx,
          nz,
          chunkStep: this.q,
          // (roads opened as on the coarse tiles: a far ground with none stood up to 5 m over Jackie's sunken roads)
        },
        (r) => {
          this.put(s, r0 * this.q, nz, r);
          if (all) this.sample(true);
        },
      );
      if (!sent) this.inflight = false;
    }
  }

  /** The next strip, and the upload of what changed. */
  update(): void {
    this.sample();
    const now = performance.now();
    if (this.dirty && now - this.swapped >= SWAP_MS) {
      this.dirty = false;
      this.swapped = now;
      this.live ^= 1;
      const g = this.ring[this.live];
      const b = g.index!;
      (b.array as Uint16Array | Uint32Array).set(this.data);
      b.needsUpdate = true;
      if (g.userData.version !== this.version) {
        g.userData.version = this.version;
        const at = g.attributes;
        (at.position.array as Float32Array).set(this.P);
        (at.normal.array as Float32Array).set(this.N);
        (at.splat.array as Uint8Array).set(this.S);
        at.position.needsUpdate =
          at.normal.needsUpdate =
          at.splat.needsUpdate =
            true;
      }
      this.mesh.geometry = g;
    }
  }

  private put(
    s: number,
    v0: number,
    nz: number,
    r: TerrainAnswer | null,
  ): void {
    this.inflight = false;
    if (!r?.tile) return;
    const { pos, nor, spl } = r.tile;
    const nx = this.nx;
    const x0 = this.lim.x0 * this.cs;
    const z0 = this.lim.z0 * this.cs;
    const d = this.cs / this.q;
    const { P, N, S } = this;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * nx + i;
        const b = (v0 + j) * nx + i;
        P[b * 3] = x0 + i * d;
        P[b * 3 + 1] = pos[a * 3 + 1];
        P[b * 3 + 2] = z0 + (v0 + j) * d;
        N[b * 3] = nor[a * 3];
        N[b * 3 + 1] = nor[a * 3 + 1];
        N[b * 3 + 2] = nor[a * 3 + 2];
        for (let c = 0; c < 4; c++) S[b * 4 + c] = spl[a * 4 + c];
      }
    this.version++;
    this.sampled[s] = 1;
    const cw = this.lim.x1 - this.lim.x0 + 1;
    const ch = this.lim.z1 - this.lim.z0 + 1;
    for (let cz = s * STRIP_ROWS; cz < Math.min(ch, (s + 1) * STRIP_ROWS); cz++)
      for (let cx = 0; cx < cw; cx++) this.write(cx, cz);
  }

  /** A streamed tile covers chunk (cx, cz) (map chunk coordinates) or no longer does. */
  cover(cx: number, cz: number, on: boolean): void {
    const i = cx - this.lim.x0;
    const j = cz - this.lim.z0;
    const cw = this.lim.x1 - this.lim.x0 + 1;
    if (i < 0 || i >= cw || j < 0 || j > this.lim.z1 - this.lim.z0) return;
    const k = j * cw + i;
    if (this.covered[k] === +on) return;
    this.covered[k] = +on;
    this.write(i, j);
  }

  /** The chunk's quads in the index: drawn when sampled and not covered, else degenerate. */
  private write(i: number, j: number): void {
    const cw = this.lim.x1 - this.lim.x0 + 1;
    const k = j * cw + i;
    const q = this.q;
    const at = k * q * q * 6;
    const idx = this.data;
    const show = this.sampled[Math.floor(j / STRIP_ROWS)] && !this.covered[k];
    const nx = this.nx;
    let o = at;
    for (let b = 0; b < q; b++)
      for (let a = 0; a < q; a++) {
        const v = (j * q + b) * nx + i * q + a;
        if (!show) {
          for (let c = 0; c < 6; c++) idx[o++] = 0;
          continue;
        }
        // same split as the streamed tiles (indexFor)
        const c0 = v + nx;
        idx[o++] = v;
        idx[o++] = c0;
        idx[o++] = c0 + 1;
        idx[o++] = v;
        idx[o++] = c0 + 1;
        idx[o++] = v + 1;
      }
    this.dirty = true;
  }

  dispose(): void {
    for (const g of this.ring) g.dispose();
  }
}
