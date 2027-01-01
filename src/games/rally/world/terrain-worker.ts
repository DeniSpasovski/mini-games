/// <reference lib="webworker" />
/**
 * Terrain worker: builds the stage's terrain samples off the page's thread (world/terrain-jobs.ts). It holds its own
 * `World` of the stage (the same map, stage and season: the same generator, road network and slab cuts), built on the
 * first job, and answers with plain arrays (world/terrain-samples.ts). The page samples inline until the first answer,
 * and for good after a worker failure.
 */
import type { HeightCache } from './sky-bake';
import type { TerrainJob, TerrainAnswer, TerrainScope } from './terrain-jobs';

const scope = globalThis as unknown as {
  onmessage: ((e: MessageEvent<TerrainJob>) => void) | null;
  postMessage(msg: unknown, transfer: ArrayBuffer[]): void;
};

const MODELS = [
  'people-cast.data',
  'people-base.data',
  'crew-suit.data',
  'crew-helmet.data',
  'street-cars.data',
  'service-vehicles.data',
  'simready-service.data',
  'tree-packs.data',
];

// (a message that reaches a module worker before its top-level code has finished finds no handler: the handler is set
// first and the world code comes in through dynamic imports)
const modules = import('../../../shared/data-bin').then(({ giveBin }) => {
  // The world's code brings the models' files along (16 MB); no person, vehicle or pack tree is built here.
  for (const name of MODELS) giveBin(name);
  return Promise.all([
    import('../maps/index'),
    import('../maps/shared/season-map'),
    import('./world'),
    import('./terrain-samples'),
    import('./sky-bake'),
    import('./scatter'),
    import('./gpu-grass-field'),
    import('./v2/chunk-meshes'),
    import('./v2/mesh'),
    import('./v2/net-geometry'),
    import('./shader-grass'),
    import('./plant-samples'),
    import('./gen-cache'),
    import('../maps/shared/near-roads'),
    import('./landmark-parts'),
    import('./named-materials'),
  ]);
});

type World = InstanceType<Awaited<typeof modules>[2]['World']>;
let current: { key: string; world: Promise<World> } | null = null;
/** Ground heights the sky probes read again and again, per world. */
const skyHeights = new WeakMap<World, HeightCache>();
const grassFields = new WeakMap<
  World,
  import('./gpu-grass-field').GrassField
>();

/** The terrain light being baked, and what for. */
let light: {
  world: World;
  key: string;
  bake: import('./terrain-light').TerrainLight;
} | null = null;
/** A slice of it (ms): the longest it keeps another job waiting. */
const LIGHT_SLICE = 6;

const plantSamplers = new WeakMap<
  World,
  import('./plant-samples').PlantSampler
>();

/** The stage's world, one at a time (a new stage drops the old one). */
function worldFor(s: TerrainScope): Promise<World> {
  const key = `${s.map}|${s.stage}|${s.season}|${!!s.gpuGrass}|${!!s.shaderGrass}|${!!s.everyTree}|${s.roadsWithin}`;
  if (current?.key !== key) {
    current = {
      key,
      world: modules.then(async (m) => {
        const [maps, season, { World }, , , scatter, , , , , grass] = m;
        const { roadsNear } = m[13];
        const map = await maps.loadMapDef(s.map);
        scatter.setGpuGrass(!!s.gpuGrass);
        grass.tellShaderGrass(!!s.shaderGrass);
        return new World(
          roadsNear(season.mapInSeason(map, s.season), s.roadsWithin),
          s.stage,
          !s.everyTree,
        );
      }),
    };
  }
  return current.world;
}

/** Runs a job to its end, letting other jobs in every few ms (the terrain's do not wait for a whole chunk of roads). */
async function sliced<T>(job: Generator<void, T>): Promise<T> {
  let until = performance.now() + 8;
  for (let r = job.next(); ; r = job.next()) {
    if (r.done) return r.value;
    if (performance.now() < until) continue;
    await new Promise((go) => setTimeout(go));
    until = performance.now() + 8;
  }
}

scope.onmessage = async (e) => {
  const job = e.data;
  try {
    const world = await worldFor(job.scope);
    const [, , , { chunkSamples, tileSamples }, bake, , field] = await modules;
    if (job.kind === 'warm') {
      scope.postMessage({ id: job.id } satisfies TerrainAnswer, []);
    } else if (job.kind === 'chunk') {
      const { chunk, sink } = chunkSamples(world, job.cx, job.cz);
      scope.postMessage({ id: job.id, chunk, sink } satisfies TerrainAnswer, [
        chunk!.heights.buffer as ArrayBuffer,
        chunk!.normals.buffer as ArrayBuffer,
        chunk!.splat.buffer as ArrayBuffer,
        chunk!.ground.buffer as ArrayBuffer,
        ...(chunk!.straw ? [chunk!.straw.buffer as ArrayBuffer] : []),
        sink!.buffer as ArrayBuffer,
      ]);
    } else if (job.kind === 'grass') {
      let grass = grassFields.get(world);
      if (!grass)
        grassFields.set(
          world,
          (grass = new field.GrassField(world.scatter, world.gen)),
        );
      const out = new Float32Array(field.TILE_FLOATS);
      const steps = grass.tile(job.tx, job.tz, out);
      while (!steps.next().done);
      scope.postMessage({ id: job.id, grass: out } satisfies TerrainAnswer, [
        out.buffer as ArrayBuffer,
      ]);
    } else if (job.kind === 'plants') {
      const { PlantSampler } = (await modules)[11];
      let sampler = plantSamplers.get(world);
      if (!sampler)
        plantSamplers.set(world, (sampler = new PlantSampler(world)));
      const plants = sampler.box(job.box);
      scope.postMessage({ id: job.id, plants } satisfies TerrainAnswer, [
        plants.buffer as ArrayBuffer,
      ]);
    } else if (job.kind === 'placed') {
      const { packObjects } = (await modules)[12];
      await world.streetSpaceReady;
      const placed = [];
      for (const [cx, cz] of job.cells)
        placed.push(
          packObjects(await sliced(world.scatter.placeSteps(cx, cz))),
        );
      scope.postMessage(
        { id: job.id, placed } satisfies TerrainAnswer,
        placed.flatMap((p) =>
          p
            ? [p.values.buffer as ArrayBuffer, p.shape.buffer as ArrayBuffer]
            : [],
        ),
      );
    } else if (job.kind === 'sky') {
      const height = (x: number, z: number) => world.analytic.height(x, z);
      let heights = skyHeights.get(world);
      if (!heights)
        skyHeights.set(world, (heights = new bake.HeightCache(height)));
      const sky = bake.bakeSkyTile(
        job,
        { height, buildings: world.buildings.buildings },
        heights,
      );
      scope.postMessage({ id: job.id, sky } satisfies TerrainAnswer, [
        sky.buffer as ArrayBuffer,
      ]);
    } else if (job.kind === 'light') {
      const { TerrainLight } = await import('./terrain-light');
      const { bounds, sunDir, skipNear } = job;
      const key = JSON.stringify([bounds, sunDir, skipNear]);
      if (light?.world !== world || light.key !== key)
        light = {
          world,
          key,
          bake: new TerrainLight((x, z) => world.analytic.height(x, z), {
            bounds,
            sunDir,
            skipNear,
          }),
        };
      const made = light.bake.bake(LIGHT_SLICE);
      if (made) light = null;
      scope.postMessage(
        { id: job.id, light: made } satisfies TerrainAnswer,
        made ? [made.out.buffer as ArrayBuffer] : [],
      );
    } else if (job.kind === 'roads') {
      const [, , , , , , , { chunkArrays, chunkBuffers }] = await modules;
      const roads = await sliced(chunkArrays(world, job.chunk));
      scope.postMessage(
        { id: job.id, roads } satisfies TerrainAnswer,
        chunkBuffers(roads),
      );
    } else if (job.kind === 'network') {
      const [, , , , , , , , mesh, { packNetwork }] = await modules;
      await world.streetSpaceReady;
      world.analytic.remember(true);
      const made = await sliced(mesh.netGeometry(world, true)).finally(() =>
        world.analytic.remember(false),
      );
      const { network, buffers } = packNetwork({
        ...made!,
        edges: world.gen.net?.worn?.pack(),
      });
      scope.postMessage(
        { id: job.id, network } satisfies TerrainAnswer,
        buffers,
      );
    } else if (job.kind === 'landmarks') {
      const m = await modules;
      const { landmarkParts, landmarkBuffers } = m[14];
      m[15].nameMaterials();
      await world.streetSpaceReady;
      world.analytic.remember(true);
      const landmarks = await sliced(landmarkParts(world)).finally(() =>
        world.analytic.remember(false),
      );
      scope.postMessage(
        { id: job.id, landmarks } satisfies TerrainAnswer,
        landmarkBuffers(landmarks),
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
