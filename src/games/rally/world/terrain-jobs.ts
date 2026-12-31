import { WorkerPool } from '../../../shared/worker-pool';
import type { Season } from '../season';
import type { PackedObjects } from './gen-cache';
import type { HeightArrays } from './heightfield';
import type { Landmarks } from './landmark-parts';
import type { PlantBox } from './plant-samples';
import type { SkyTileJob } from './sky-bake';
import type {
  TerrainLight,
  TerrainLightJob,
  TerrainLightTexels,
} from './terrain-light';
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
  /** Free drive: the deep woods keep every tree (`World` `thinDeep`). */
  everyTree?: boolean;
  /** The race has only the side roads this near its own (`roadsNear`). */
  roadsWithin?: number;
}

export type TerrainJob = { id: number; scope: TerrainScope } & (
  | { kind: 'warm' }
  | { kind: 'chunk'; cx: number; cz: number }
  | { kind: 'grass'; tx: number; tz: number }
  /** What grows on a part of the map round the camera (world/shader-plants.ts). */
  | { kind: 'plants'; box: PlantBox }
  /** The paving of a chunk of the road network (v2/net-chunks.ts). */
  | { kind: 'roads'; chunk: number }
  /** What stands on some chunks (world/placed-chunks.ts). */
  | { kind: 'placed'; cells: (readonly [cx: number, cz: number])[] }
  /** The roads the stage loads with (v2/mesh.ts `netGeometry`). */
  | { kind: 'network' }
  /** The landmarks a worker can build (world/landmark-parts.ts). */
  | { kind: 'landmarks' }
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
  /** The next slice of the hill shadows and valley light (world/terrain-light.ts). */
  | ({ kind: 'light' } & TerrainLightJob)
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
  /** The whole terrain light, with its last slice. */
  light?: TerrainLightTexels;
  /** A GPU grass tile (world/gpu-grass-field.ts). */
  grass?: Float32Array;
  /** What grows, 4 bytes a texel (world/plant-samples.ts). */
  plants?: Uint8Array;
  /** A road chunk's meshes. */
  roads?: ChunkMesh[];
  network?: NetGeometry<PackedGeometry>;
  landmarks?: Landmarks;
  /** Each asked chunk's objects (null: they cannot be packed). */
  placed?: (PackedObjects | null)[];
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
/** Who goes first in the queue: what a late answer shows of soonest. */
export const LANE = {
  /** Grass tiles and plants: a few ms each, but behind a map's slow ground tiles they came after the car had passed. */
  grass: 0,
  ground: 1,
  /** Ground asked for long before it is needed (`TerrainRenderer.request`). */
  early: 2,
  /** Nothing waits for it. */
  idle: 3,
} as const;
/** A slice of the terrain light not back after this long (ms): the worker is gone, or never idle. */
const LIGHT_WAIT_MS = 20_000;
interface Waiting {
  job: object;
  lane: number;
  done: (r: TerrainAnswer | null) => void;
}
const waiting: Waiting[] = [];
let inHand = 0;

/** Hands the worker its next jobs, by lane (`LANE`), first come first served in each. */
function next(): void {
  while (inHand < IN_HAND && waiting.length) {
    let first = 0;
    for (let i = 1; i < waiting.length; i++)
      if (waiting[i].lane < waiting[first].lane) first = i;
    const [w] = waiting.splice(first, 1);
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
    lane: number = LANE.ground,
  ): boolean {
    if (this.failed) return false;
    if (!workers().available) {
      this.failed = true;
      return false;
    }
    waiting.push({ job: { ...job, scope: this.scope }, lane, done });
    next();
    return true;
  }

  chunk(
    cx: number,
    cz: number,
    done: (r: TerrainAnswer | null) => void,
    lane?: number,
  ): boolean {
    return this.send({ kind: 'chunk', cx, cz }, done, lane);
  }

  grass(
    tx: number,
    tz: number,
    done: (r: TerrainAnswer | null) => void,
  ): boolean {
    return this.send({ kind: 'grass', tx, tz }, done, LANE.grass);
  }

  plants(box: PlantBox, done: (r: TerrainAnswer | null) => void): boolean {
    return this.send({ kind: 'plants', box }, done, LANE.grass);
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

  /** What stands by the road and a worker can build, likewise; null = the page builds it. */
  landmarks(): Promise<Landmarks | null> {
    return new Promise((go) => {
      const sent = this.send({ kind: 'landmarks' }, (r) =>
        go(r?.landmarks ?? null),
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
    lane?: number,
  ): boolean {
    return this.send({ kind: 'tile', ...g }, done, lane);
  }

  sky(job: SkyTileJob, done: (r: TerrainAnswer | null) => void): boolean {
    return this.send({ kind: 'sky', ...job }, done);
  }

  /** When the slice the worker has now was asked for (ms), 0 = none. */
  private lit = 0;
  /**
   * Every frame until `light` is baked: asks for its next slice once the last one is in. False without a worker, or with
   * one gone silent: the page bakes it.
   */
  light(light: TerrainLight): boolean {
    if (this.unlit) return false;
    const now = performance.now();
    if (this.lit) {
      this.unlit = now - this.lit > LIGHT_WAIT_MS;
      return !this.unlit;
    }
    this.lit = now;
    const sent = this.send(
      { kind: 'light', ...light.job },
      (r) => {
        this.lit = 0;
        if (r?.light && !light.done) light.take(r.light);
        else if (!r) this.unlit = true;
      },
      LANE.idle,
    );
    this.unlit ||= !sent;
    return !this.unlit;
  }
  /** The worker could not bake it. */
  private unlit = false;
}
