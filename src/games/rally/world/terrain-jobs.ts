import { WorkerPool } from '../../../shared/worker-pool';
import type { Season } from '../season';
import type { HeightArrays } from './heightfield';
import type { PlantBox } from './plant-samples';
import type { SkyTileJob } from './sky-bake';
import type { ChunkMesh } from './v2/chunk-meshes';
import type { NetGeometry, PackedGeometry } from './v2/net-geometry';

/** The stage a terrain worker builds for (its own `World` of it: terrain-worker.ts). */
export interface TerrainScope {
  map: string;
  stage: string;
  season: Season;
  /** The GPU draws the grass (engine/gpu/grass.ts): the world scatters none and answers `grass` tiles. */
  gpuGrass?: boolean;
  /** The page's `shaderGrass()` (world/shader-grass.ts). */
  shaderGrass?: boolean;
}

export type TerrainJob = { id: number; scope: TerrainScope } & (
  | { kind: 'warm' }
  | { kind: 'chunk'; cx: number; cz: number }
  | { kind: 'grass'; tx: number; tz: number }
  /** What grows on a part of the map round the camera (world/shader-plants.ts). */
  | { kind: 'plants'; box: PlantBox }
  /** The paving of a chunk of the road network (v2/net-chunks.ts). */
  | { kind: 'roads'; chunk: number }
  /** The roads the stage loads with (v2/mesh.ts `netGeometry`). */
  | { kind: 'network' }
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
  /** What grows, 4 bytes a texel (world/plant-samples.ts). */
  plants?: Uint8Array;
  /** A road chunk's meshes. */
  roads?: ChunkMesh[];
  network?: NetGeometry<PackedGeometry>;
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
/** Starts the worker ahead of its first job: a new one only gets going while the page's thread is free. */
export const warmTerrainWorker = (): boolean => workers().available;

/** Jobs the worker holds at once: one to work on and the next, so it never waits for this thread. */
const IN_HAND = 2;
interface Waiting {
  job: object;
  small: boolean;
  done: (r: TerrainAnswer | null) => void;
}
const waiting: Waiting[] = [];
let inHand = 0;

/**
 * Hands the worker its next jobs. Grass tiles and plants go first: a few ms each, but behind a map's slow ground tiles (0.1 s and
 * more) they came after the car had passed.
 */
function next(): void {
  while (inHand < IN_HAND && waiting.length) {
    const grass = waiting.findIndex((w) => w.small);
    const [w] = waiting.splice(Math.max(0, grass), 1);
    inHand++;
    const sent = workers().post(w.job, [], (r) => {
      inHand--;
      next();
      w.done(r);
    });
    if (sent) continue;
    inHand--;
    w.done(null);
  }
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

  private send(
    job: object,
    done: (r: TerrainAnswer | null) => void,
    small = false,
  ): boolean {
    if (this.failed) return false;
    if (!workers().available) {
      this.failed = true;
      return false;
    }
    waiting.push({ job: { ...job, scope: this.scope }, small, done });
    next();
    return true;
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
    done: (r: TerrainAnswer | null) => void,
  ): boolean {
    return this.send({ kind: 'grass', tx, tz }, done, true);
  }

  plants(box: PlantBox, done: (r: TerrainAnswer | null) => void): boolean {
    return this.send({ kind: 'plants', box }, done, true);
  }

  /** The road network the stage loads with, made while the page builds other things; null = the page draws it. */
  network(): Promise<NetGeometry<PackedGeometry> | null> {
    return new Promise((go) => {
      const sent = this.send({ kind: 'network' }, (r) =>
        go(r?.network ?? null),
      );
      if (!sent) go(null);
    });
  }

  roads(chunk: number, done: (r: TerrainAnswer | null) => void): boolean {
    return this.send({ kind: 'roads', chunk }, done);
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
