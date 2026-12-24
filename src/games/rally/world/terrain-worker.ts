/// <reference lib="webworker" />
/**
 * Terrain worker: builds the stage's terrain samples off the page's thread (world/terrain-jobs.ts). It holds its own
 * `World` of the stage (the same map, stage and season: the same generator, road network and slab cuts), built on the
 * first job, and answers with plain arrays (world/terrain-samples.ts). The page samples inline until the first answer,
 * and for good after a worker failure.
 */
import type { TerrainJob, TerrainAnswer, TerrainScope } from './terrain-jobs';

const scope = globalThis as unknown as {
  onmessage: ((e: MessageEvent<TerrainJob>) => void) | null;
  postMessage(msg: unknown, transfer: ArrayBuffer[]): void;
};

// (a message that reaches a module worker before its top-level code has finished finds no handler: the handler is set
// first and the world code comes in through dynamic imports)
const modules = Promise.all([
  import('../maps/index'),
  import('../maps/shared/season-map'),
  import('./world'),
  import('./terrain-samples'),
  import('./v2/chunk-meshes'),
]);

type World = InstanceType<Awaited<typeof modules>[2]['World']>;
let current: { key: string; world: Promise<World> } | null = null;

/** The stage's world, one at a time (a new stage drops the old one). */
function worldFor(s: TerrainScope): Promise<World> {
  const key = `${s.map}|${s.stage}|${s.season}`;
  if (current?.key !== key) {
    current = {
      key,
      world: modules.then(async ([maps, season, { World }]) => {
        const map = await maps.loadMapDef(s.map);
        return new World(season.mapInSeason(map, s.season), s.stage);
      }),
    };
  }
  return current.world;
}

scope.onmessage = async (e) => {
  const job = e.data;
  try {
    const world = await worldFor(job.scope);
    const [, , , { chunkSamples, tileSamples }] = await modules;
    if (job.kind === 'warm') {
      scope.postMessage({ id: job.id } satisfies TerrainAnswer, []);
    } else if (job.kind === 'chunk') {
      const { chunk, sink } = chunkSamples(world, job.cx, job.cz);
      scope.postMessage({ id: job.id, chunk, sink } satisfies TerrainAnswer, [
        chunk!.heights.buffer as ArrayBuffer,
        chunk!.normals.buffer as ArrayBuffer,
        chunk!.splat.buffer as ArrayBuffer,
        chunk!.ground.buffer as ArrayBuffer,
        sink!.buffer as ArrayBuffer,
      ]);
    } else if (job.kind === 'roads') {
      const [, , , , { chunkArrays, chunkBuffers }] = await modules;
      const slices = chunkArrays(world, job.chunk);
      let r = slices.next();
      while (!r.done) {
        // (the terrain's jobs do not wait for the whole chunk)
        await new Promise((go) => setTimeout(go));
        r = slices.next();
      }
      scope.postMessage(
        { id: job.id, roads: r.value } satisfies TerrainAnswer,
        chunkBuffers(r.value),
      );
    } else {
      const tile = tileSamples(world, job);
      scope.postMessage({ id: job.id, tile } satisfies TerrainAnswer, [
        tile.pos.buffer as ArrayBuffer,
        tile.nor.buffer as ArrayBuffer,
        tile.spl.buffer as ArrayBuffer,
      ]);
    }
  } catch (err) {
    // the page builds it inline, where the error surfaces
    scope.postMessage(
      { id: job.id, error: String(err) } satisfies TerrainAnswer,
      [],
    );
  }
};
