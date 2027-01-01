/**
 * The road network's paving that does not load with the stage (`NetworkDef.loadFirst`): its chunks are built in the
 * terrain worker when the camera comes within reach of them, the nearest first and one at a time, so the terrain's own jobs
 * run between them. Without a worker the page builds them, a slice a frame. A built chunk goes in a mesh a frame (each is
 * an upload) and stays.
 */
import { Group } from 'three';
import { shrinkVertices } from '../engine/small-vertices';
import type { DistanceCull } from './distance-cull';
import { batchStatic } from './static-batch';
import type { TerrainJobs } from './terrain-jobs';
import { chunkArrays, type ChunkMesh, chunkMesh } from './v2/chunk-meshes';
import { netChunks } from './v2/net-chunks';
import type { World } from './world';

/** The nearest chunk is looked for again after the camera moved this far (m). */
const STEP = 25;

export class FarRoads {
  readonly group = new Group();
  /** Chunks still to build, by number: points along their roads. */
  private readonly waiting = new Map<number, number[]>();
  /** The chunk being built, and the page's own job on it (no worker). */
  private building = -1;
  private job?: Generator<void, ChunkMesh[]>;
  /** Built meshes not in the scene yet, and the chunk they go in. */
  private built: ChunkMesh[] = [];
  private chunk = new Group();
  private atX = Infinity;
  private atZ = Infinity;

  constructor(
    private readonly world: World,
    /** Roads nearer than this are built (m). */
    private readonly reach: number,
    private readonly cull: DistanceCull,
    private readonly jobs?: TerrainJobs,
  ) {
    this.group.name = 'far-roads';
    const { net } = world.gen;
    if (net)
      netChunks(net)?.far.forEach((c, i) => this.waiting.set(i, c.points));
  }

  /** Chunks not built yet (diagnostics). */
  get pending(): number {
    return this.waiting.size;
  }

  update(at: { x: number; z: number }, budgetMs: number): void {
    if (this.job) return this.slice(budgetMs);
    const mesh = this.built.pop();
    if (mesh) return this.show(mesh);
    if (this.building >= 0 || !this.waiting.size) return;
    if (Math.hypot(at.x - this.atX, at.z - this.atZ) < STEP) return;
    const next = this.nearest(at.x, at.z);
    if (next < 0) {
      this.atX = at.x;
      this.atZ = at.z;
      return;
    }
    this.building = next;
    const sent = this.jobs?.roads(next, (r) => {
      if (r?.roads) this.done(r.roads);
      else this.job = chunkArrays(this.world, next);
    });
    if (!sent) this.job = chunkArrays(this.world, next);
  }

  private nearest(x: number, z: number): number {
    let best = this.reach;
    let found = -1;
    for (const [i, p] of this.waiting)
      for (let k = 0; k < p.length; k += 2) {
        const d = Math.hypot(p[k] - x, p[k + 1] - z);
        if (d < best) [best, found] = [d, i];
      }
    return found;
  }

  private slice(budgetMs: number): void {
    const until = performance.now() + budgetMs;
    do {
      const r = this.job!.next();
      if (!r.done) continue;
      this.job = undefined;
      return this.done(r.value);
    } while (performance.now() < until);
  }

  private done(list: ChunkMesh[]): void {
    this.waiting.delete(this.building);
    this.building = -1;
    this.built = list;
    this.chunk = new Group();
    this.chunk.name = 'far-road';
    // (nothing in it moves: three need not walk its meshes for their places every frame)
    this.chunk.updateMatrixWorld = () => {};
    this.group.add(this.chunk);
  }

  private show(mesh: ChunkMesh): void {
    const g = new Group();
    g.name = 'far-road';
    g.add(chunkMesh(mesh));
    // (as the roads built at load, batched: no shader is compiled for it on the way)
    for (const b of batchStatic(g, { transparent: true, single: true })) {
      shrinkVertices(b);
      this.chunk.add(b);
      this.cull.add(b);
    }
  }
}
