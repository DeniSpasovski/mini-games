import type { GrassWindow } from './gpu-grass-field';
import { WorkerPool } from '../../../shared/worker-pool';
import type { Season } from '../season';
import type { HeightArrays } from './heightfield';
import type { SkyTileJob } from './sky-bake';

/** The stage a terrain worker builds for (its own `World` of it: terrain-worker.ts). */
export interface TerrainScope {
  map: string;
  stage: string;
  season: Season;
  /** The GPU draws the grass (engine/gpu/grass.ts): the world scatters none and answers `grass` tiles. */
  gpuGrass?: boolean;
}

export type TerrainJob = { id: number; scope: TerrainScope } & (
  | { kind: 'warm' }
  | { kind: 'chunk'; cx: number; cz: number }
  | { kind: 'grass'; tx: number; tz: number; window: GrassWindow }
  | {
      kind: 'tile';
      x: number;
      z: number;
      d: number;
      nx: number;
      nz: number;
      chunkStep: number;
      /** Skip the road-opening pass (TerrainGrid `openRoads`): the far ground. */
      closed?: boolean;
    }
  | ({ kind: 'sky' } & SkyTileJob)
);

export interface TerrainAnswer {
  id: number;
  error?: string;
  /** A 1 m heightfield chunk and the drawn cut at each vertex of its LOD0 tile ((CHUNK_CELLS + 1)^2). */
  chunk?: HeightArrays;
  sink?: Float64Array;
  /** A coarse tile's vertices (with room for its skirts). */
  tile?: { pos: Float32Array; nor: Float32Array; spl: Uint8Array };
  /** A tile of sky probes (world/sky-bake.ts). */
  sky?: Float32Array;
  /** A GPU grass tile (world/gpu-grass-field.ts). */
  grass?: Float32Array;
}

// One worker: it holds a whole World of the stage (memory), and one keeps up with the streamer at rally speed (more
// busy threads cost frame time on a laptop: the CPU and GPU share its power).
let pool: WorkerPool<TerrainAnswer> | undefined;
function workers(): WorkerPool<TerrainAnswer> {
  pool ??= new WorkerPool<TerrainAnswer>(
    () =>
      new Worker(new URL('./terrain-worker.ts', import.meta.url), {
        type: 'module',
      }),
    1,
    'terrain',
  );
  return pool;
}

/**
 * Terrain builds in a worker for one stage (TerrainRenderer `jobs`): `ready` once the worker has built its world (the
 * page samples inline until then, and for good after a worker failure). Each call's `done` gets the answer, or null.
 */
export class TerrainJobs {
  ready = false;
  failed = false;

  constructor(private scope: TerrainScope) {
    const sent = workers().post({ kind: 'warm', scope }, [], (r) => {
      if (r) this.ready = true;
      else this.failed = true;
    });
    if (!sent) this.failed = true;
  }

  private send(job: object, done: (r: TerrainAnswer | null) => void): boolean {
    if (this.failed) return false;
    const sent = workers().post({ ...job, scope: this.scope }, [], done);
    if (!sent) this.failed = true;
    return sent;
  }

  chunk(
    cx: number,
    cz: number,
    done: (r: TerrainAnswer | null) => void,
  ): boolean {
    return this.send({ kind: 'chunk', cx, cz }, done);
  }

  grass(
    tx: number,
    tz: number,
    window: GrassWindow,
    done: (r: TerrainAnswer | null) => void,
  ): boolean {
    return this.send({ kind: 'grass', tx, tz, window }, done);
  }

  tile(
    g: {
      x: number;
      z: number;
      d: number;
      nx: number;
      nz: number;
      chunkStep: number;
      /** Skip the road-opening pass (TerrainGrid `openRoads`): the far ground. */
      closed?: boolean;
    },
    done: (r: TerrainAnswer | null) => void,
  ): boolean {
    return this.send({ kind: 'tile', ...g }, done);
  }

  sky(job: SkyTileJob, done: (r: TerrainAnswer | null) => void): boolean {
    return this.send({ kind: 'sky', ...job }, done);
  }
}
