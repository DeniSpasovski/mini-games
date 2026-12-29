import { WorkerPool } from '../../../shared/worker-pool';
import type { PackedObjects } from './gen-cache';
import type { TerrainAnswer, TerrainScope } from './terrain-jobs';

/** Chunks a job. */
const BATCH = 24;
/** Jobs the worker holds at once: one to work on and the next. */
const IN_HAND = 2;
/** The load gives up on the worker after this long without an answer (ms). */
const PATIENCE = 4000;
type Cell = readonly [cx: number, cz: number];
type Bounds = { minX: number; maxX: number; minZ: number; maxZ: number };
const keyOf = (cx: number, cz: number) => `${cx},${cz}`;

/** The chunks whose square comes within `reach` of (x, z), nearest first; those of `bounds` only. */
export function chunksRound(
  x: number,
  z: number,
  reach: number,
  size: number,
  bounds: Bounds,
): Cell[] {
  const found: { cell: Cell; d: number }[] = [];
  const last = (v: number) => Math.floor((v + reach) / size);
  for (let cz = Math.floor((z - reach) / size); cz <= last(z); cz++)
    for (let cx = Math.floor((x - reach) / size); cx <= last(x); cx++) {
      const dx = Math.max(cx * size - x, 0, x - (cx + 1) * size);
      const dz = Math.max(cz * size - z, 0, z - (cz + 1) * size);
      const d = Math.hypot(dx, dz);
      const inside =
        (cx + 1) * size > bounds.minX &&
        cx * size < bounds.maxX &&
        (cz + 1) * size > bounds.minZ &&
        cz * size < bounds.maxZ;
      if (inside && d <= reach) found.push({ cell: [cx, cz], d });
    }
  return found.sort((a, b) => a.d - b.d).map((f) => f.cell);
}

/**
 * What stands on the chunks of a stage (`Scatter` `placed`), worked out while the stage loads by a worker of its own,
 * as the page builds the roads and the ground; the worker is gone again when the stage is there (it holds a whole World). A chunk
 * that is not here in time, and all that come while driving, the page places as ever: the same generator, the same objects.
 * (Placing them ahead of the car in the terrain worker was tried: its work beside the drive cost more slow frames than it saved.)
 */
export class PlacedChunks {
  /** Chunks the page got from here (tools). */
  taken = 0;
  private readonly got = new Map<string, PackedObjects>();
  private pool: WorkerPool<TerrainAnswer> | null;
  private queue: Cell[] = [];
  private inHand = 0;
  private heard = 0;

  constructor(
    private readonly scope: TerrainScope,
    pool?: WorkerPool<TerrainAnswer>,
  ) {
    this.pool =
      pool ??
      new WorkerPool<TerrainAnswer>(
        () =>
          new Worker(new URL('./terrain-worker.ts', import.meta.url), {
            type: 'module',
          }),
        1,
        'placing',
      );
    // (it builds its World meanwhile)
    if (!this.pool.post({ kind: 'warm', scope }, [], () => {}))
      this.pool = null;
  }

  /** Places these before the page asks for them (the load). */
  load(cells: Cell[]): void {
    this.heard = performance.now();
    this.queue = cells;
    this.next();
  }

  private next(): void {
    while (this.pool && this.inHand < IN_HAND && this.queue.length) {
      const cells = this.queue.splice(0, BATCH);
      const sent = this.pool.post(
        { kind: 'placed', cells, scope: this.scope },
        [],
        (r) => {
          this.inHand--;
          this.heard = performance.now();
          if (r) this.keep(cells, r);
          this.next();
        },
      );
      if (!sent) return this.close();
      this.inHand++;
    }
  }

  private keep(cells: readonly Cell[], r: TerrainAnswer): void {
    cells.forEach(([cx, cz], i) => {
      const p = r.placed?.[i];
      if (p) this.got.set(keyOf(cx, cz), p);
    });
  }

  /** The last chunk the worker has not come to: the page, waiting for the rest, begins there. */
  help(): Cell | undefined {
    return this.queue.pop();
  }

  /** Whether the load's chunks are still on their way. */
  get busy(): boolean {
    return (
      !!this.pool &&
      this.inHand > 0 &&
      performance.now() - this.heard < PATIENCE
    );
  }

  /** The chunk's objects, handed out once. */
  take(cx: number, cz: number): PackedObjects | undefined {
    const k = keyOf(cx, cz);
    const p = this.got.get(k);
    if (p) {
      this.got.delete(k);
      this.taken++;
    }
    return p;
  }

  /** The load is over: its worker and the World in it go. */
  close(): void {
    this.pool?.close();
    this.pool = null;
    this.queue = [];
    this.inHand = 0;
    this.got.clear();
  }
}
