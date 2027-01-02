import {
  BufferAttribute,
  BufferGeometry,
  type DataArrayTexture,
  type MeshLambertMaterial,
  type WebGLRenderer,
} from 'three';
import { dropAtlases } from './leaftex';
import { urlParam } from '../engine/url-param';
import { DEFAULT_SEASON, type Season } from '../season';
import { getCached, pruneCached, putCached, type CachedVariant } from './cache';
import {
  bakeImpostor,
  endBake,
  impostorArray,
  impostorBounds,
  impostorChains,
  type ImpostorPixels,
  maxLayers,
} from './impostor';
import { sharedPictures } from './pictures';
import {
  barkGain,
  barkKind,
  barkMaterial,
  barkReady,
  barkTexture,
  barkTileSize,
  coverageMips,
  IMPOSTOR_LAYERS,
  impostorMaterial,
  dropHandedOver,
  handOverSprites,
  primeSpriteTextures,
  spriteMaterial,
  spriteTextures,
  type MipLevel,
} from './materials';
import type { Crown, MeshData, SpriteData, VariantMeshes } from './mesh';
import { fineOf, kindOf, kindsOf } from './refine';
import type { Country } from '../maps/shared/types';
import { allSeasons, seasonal, seasonOf } from './seasons';
import {
  getSpecies,
  isTreeType,
  speciesOfType,
  type SpeciesDef,
} from './species';
import { headingAt, packSprite } from './sprite-attr';
import {
  atlasCacheKey,
  cacheKey,
  generateVariant,
  registerVariant,
  variantSeed,
  variantsOf,
  type GeneratedVariant,
  type TreeVariantInfo,
} from './variants';
import type {
  AtlasRequest,
  AtlasResult,
  CachedRequest,
  CachedResult,
  ChainsRequest,
  ChainsResult,
  GenerateRequest,
  PingRequest,
} from './worker';
import { canCompute } from '../../../shared/gpu/renderer';
import { WorkerPool, workerCount } from '../../../shared/worker-pool';
import { LEAF_STYLES, type LeafStyle } from './leaftex';
import { photoAtlas, photoUrls } from './leafphoto';
import { meshBuffers } from './mesh';
import { crownProxy, quadSprites } from './proxy';
import type { TreeLoadStats } from './stats';

/** `?trees=plain`: the shapes the WebGL renderer has, to compare. */
const FINE =
  typeof location === 'undefined' ||
  new URLSearchParams(location.search).get('trees') !== 'plain';

type Timed = GeneratedVariant & { ms: number };

/**
 * Stage load (spec: trees/Grammar.md#timing, trees/Placement.md#caching): every variant of the species a map uses,
 * from the disk cache or generated in a worker (never during a frame), turned into shared GPU geometry, its
 * impostor baked, and its summary registered for placement. `TreeLibrary` is what the drawing stage reads.
 */

export interface LoadedVariant {
  info: TreeVariantInfo;
  def: SpeciesDef;
  /** LOD0 / LOD1 branch tubes and the foliage sprites (drawn with both). */
  levels: BufferGeometry[];
  sprites: BufferGeometry;
  /** Sprites in the crown, and the index count up to each (rank order: thinned crowns draw a prefix). */
  spriteCount: number;
  spriteEnds: Uint32Array;
  /** The same sprites as plain quads (far crowns) and their index ends (trees/proxy.ts). */
  quads: BufferGeometry;
  quadEnds: Uint32Array;
  /** The crown's shadow caster (null: no foliage). */
  proxy: BufferGeometry | null;
  /** Slot of its impostor in the library's shared texture array (`TreeLibrary.impostors`); two may share one (pictures.ts). */
  slot: number;
  /** Its own number in the library: `slot`, or past the last slot where it shares another's. */
  id: number;
  /** The crown's mean albedo as drawn (linear, from its impostor's views): world/far-forest.ts paints the canopy with it. */
  canopyColor: [number, number, number];
}

/** Coverage-weighted mean of an impostor's albedo over all its views, sRGB decoded (linear). */
function meanAlbedo(px: ImpostorPixels): [number, number, number] {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const a = px.albedo;
  let r = 0;
  let g = 0;
  let b = 0;
  let w = 0;
  // Every 3rd texel: plenty for a mean.
  for (let i = 0; i < a.length; i += 12) {
    const cover = a[i + 3] / 255;
    if (cover < 0.5) continue;
    r += lin(a[i]) * cover;
    g += lin(a[i + 1]) * cover;
    b += lin(a[i + 2]) * cover;
    w += cover;
  }
  return w > 0 ? [r / w, g / w, b / w] : [0.05, 0.08, 0.03];
}

/** An impostor and what the load reads off its pixels: these go early (`trim`). */
interface Picture {
  pixels: ImpostorPixels;
  canopyColor: [number, number, number];
  bounds: [number, number, number, number];
  bytes: number;
}
const pictureOf = (pixels: ImpostorPixels): Picture => ({
  pixels,
  canopyColor: meanAlbedo(pixels),
  bounds: impostorBounds(pixels),
  bytes:
    pixels.albedo.byteLength +
    pixels.normal.byteLength +
    pixels.thickness.byteLength,
});
/** Freshly baked pictures whose mip chains are still to come: more wait. */
const BAKES_AHEAD = 8;

function geometry(m: MeshData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(m.position, 3));
  g.setAttribute('normal', new BufferAttribute(m.normal, 3));
  g.setAttribute('uv', new BufferAttribute(m.uv, 2));
  g.setAttribute('color', new BufferAttribute(m.color, 3));
  g.setAttribute('treeWind', new BufferAttribute(m.wind, 4));
  g.setIndex(new BufferAttribute(m.index, 1));
  g.computeBoundingSphere();
  return g;
}

/** Every sprite vertex carries its crown's ellipsoid (the sprites' shadow lookup, trees/materials.ts). */
function crownAttributes(g: BufferGeometry, crown: Crown): void {
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n * 4);
  for (let i = 0; i < n; i++)
    c.set([crown.c[0], crown.c[1], crown.c[2], crown.r[0]], i * 4);
  g.setAttribute('treeCrown', new BufferAttribute(c, 4));
  g.setAttribute(
    'treeCrownY',
    new BufferAttribute(new Float32Array(n).fill(crown.r[1]), 1),
  );
}

function spriteGeometry(s: SpriteData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(s.position, 3));
  g.setAttribute('normal', new BufferAttribute(s.normal, 3));
  g.setAttribute('uv', new BufferAttribute(s.uv, 2));
  g.setAttribute('color', new BufferAttribute(s.color, 3));
  g.setAttribute('treeWind', new BufferAttribute(s.wind, 4));
  const packed = new Float32Array(s.sprite.length);
  for (let v = 0; v < packed.length / 4; v++)
    packSprite(
      s.sprite[v * 4],
      s.sprite[v * 4 + 1],
      s.sprite[v * 4 + 2],
      headingAt(s.heading, v),
      s.sprite[v * 4 + 3],
      packed,
      v * 4,
    );
  g.setAttribute('treeSprite', new BufferAttribute(packed, 4));
  g.setAttribute('treeRank', new BufferAttribute(s.rank, 1));
  g.setIndex(new BufferAttribute(s.index, 1));
  g.computeBoundingSphere();
  return g;
}

/** `?needles=0`: the hemlocks' and spruces' needles as dark as they were, under any measured needle (to compare). */
const DARK_NEEDLES: Readonly<Record<string, string[]>> =
  urlParam('needles') === '0'
    ? {
        Hemlock: ['#2e3d2f', '#334431', '#2b3a2d', '#32432f'],
        Spruce: ['#2b3f2a', '#30472d', '#273a27', '#344a30'],
      }
    : {};
const DARK_SPRING: typeof DARK_NEEDLES = {
  Hemlock: ['#34462f', '#3b4d31', '#30412d', '#4a5d36'],
};
function darkNeedles(def: SpeciesDef): SpeciesDef {
  const dark = DARK_NEEDLES[def.name];
  const palette =
    dark && seasonOf(def) === 'spring' ? (DARK_SPRING[def.name] ?? dark) : dark;
  return palette ? { ...def, foliage: { ...def.foliage, palette } } : def;
}

/** Whether the worker can look `def` up itself (the registry's species in that season), so it need not be sent. */
function registered(def: SpeciesDef, season: Season): boolean {
  try {
    return seasonal(getSpecies(def.name), season) === def;
  } catch {
    return false;
  }
}

/**
 * Generates variants in workers (or inline where there are none): a failed worker is dropped and its pending variants
 * are generated inline, so the stage load never hangs (shared/worker-pool.ts). The leaf atlases of the styles in use
 * are made in the workers too.
 */
type TreeAnswer =
  (Timed & { id: number }) | AtlasResult | CachedResult | ChainsResult;

/** The tree workers, shared by loads at the same time (a page loads its trees once; the debuggers again on a change). */
let pool: WorkerPool<TreeAnswer> | null = null;
const treeWorkers = (): WorkerPool<TreeAnswer> =>
  (pool ??= new WorkerPool<TreeAnswer>(
    () =>
      new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
    undefined,
    'trees',
  ));

/**
 * Starts the tree workers and opens their disk cache ahead of `TreeLibrary.load`: the page calls it while the map's
 * data loads (the main thread is free then; Chrome starts a worker only when it is), so the load finds them running.
 */
export function warmTreeWorkers(): void {
  const p = treeWorkers();
  const ping: Omit<PingRequest, 'id'> = { ping: true };
  for (let i = 0; i < workerCount(); i++) p.post(ping, [], () => {});
}

/** Ends the workers until the next load: idle ones never clean up, half a GB of the stage load's peak. */
function endTreeWorkers(): void {
  // (another load's jobs: it ends them itself)
  if (pool?.busy) return;
  pool?.close();
  pool = null;
}

class Generator {
  private pool = treeWorkers();

  /** A variant and the ms its derivation + meshing took. */
  generate(def: SpeciesDef, index: number): Promise<Timed> {
    return new Promise((resolve, reject) => {
      const inline = () => {
        try {
          const t0 = performance.now();
          const g = generateVariant(def, index);
          resolve({ ...g, ms: performance.now() - t0 });
        } catch (e) {
          reject(e);
        }
      };
      const season = seasonOf(def);
      const req: Omit<GenerateRequest, 'id'> = {
        species: def.name,
        index,
        season,
        // Not the registry's (a debugger override, a bare species): the worker grows this one.
        ...(registered(def, season) ? {} : { def }),
      };
      const sent = this.pool.post(req, [], (r) =>
        r ? resolve(r as Timed) : inline(),
      );
      if (!sent) inline();
    });
  }

  /** A variant from the disk cache, read in a worker with its impostor's mip chains (inline: the read alone). */
  cached(
    key: string,
  ): Promise<
    { variant: CachedVariant; chains: MipLevel[][] | undefined } | undefined
  > {
    const inline = () =>
      getCached(key).then((v) => v && { variant: v, chains: undefined });
    return new Promise((resolve) => {
      const req: Omit<CachedRequest, 'id'> = { key };
      const sent = this.pool.post(req, [], (r) => {
        if (r && 'hit' in r) resolve(r.hit ?? undefined);
        else void inline().then(resolve);
      });
      if (!sent) void inline().then(resolve);
    });
  }

  /** A freshly baked impostor's mip chains, made in a worker (the pixels are copied: the page still uploads them). */
  chains(pixels: ImpostorPixels): Promise<MipLevel[][]> {
    return new Promise((resolve) => {
      const req: Omit<ChainsRequest, 'id'> = { pixels };
      const sent = this.pool.post(req, [], (r) =>
        resolve(r && 'chains' in r ? r.chains : impostorChains(pixels)),
      );
      if (!sent) resolve(impostorChains(pixels));
    });
  }

  /**
   * Makes the atlas + mips of every style in a worker (a photo style decodes its images there, trees/leafphoto.ts) and
   * primes `spriteTextures` with them.
   */
  atlases(styles: LeafStyle[]): Promise<void> {
    return Promise.all(
      styles.map(
        (style) =>
          new Promise<void>((resolve) => {
            const urls = photoUrls(style);
            // No worker: a photo style decodes here; a drawn one `spriteTextures` makes itself.
            const inline = () => {
              if (!urls) return resolve();
              photoAtlas(style, urls)
                .then((atlas) => {
                  if (atlas)
                    primeSpriteTextures(
                      style,
                      atlas,
                      coverageMips(
                        atlas.albedo,
                        atlas.width,
                        atlas.height,
                        false,
                        atlas.normal,
                      ),
                    );
                })
                .catch((err: unknown) =>
                  console.warn(`trees: leaf photo ${style}:`, err),
                )
                .finally(resolve);
            };
            const req: Omit<AtlasRequest, 'id'> = { atlas: style, urls };
            const sent = this.pool.post(req, [], (r) => {
              if (r && 'atlas' in r) {
                primeSpriteTextures(style, r.atlas, r.mips);
                resolve();
              } else inline();
            });
            if (!sent) inline();
          }),
      ),
    ).then(() => undefined);
  }
}

export class TreeLibrary {
  /** Loads under way: their bakes read the leaf atlases (`release`). */
  private static loading = 0;
  private variants = new Map<string, LoadedVariant[]>();
  /** Every variant's impostor: one texture array, one material (one draw for all impostors, trees/draw.ts). */
  impostors: {
    atlas: DataArrayTexture;
    material: MeshLambertMaterial;
    /** The far impostors' material: no baked depth (trees/draw.ts IMPOSTOR_FLAT_FROM). */
    farMaterial: MeshLambertMaterial;
    /** Per slot: bounding sphere, frame bounds, crown, height (m): world/far-forest.ts makes its own impostor material. */
    spheres: { cy: number; r: number }[];
    bounds: [number, number, number, number][];
    crowns: Crown[];
    heights: number[];
  } | null = null;
  /** What loading cost (trees/Performance.md#counters). */
  stats: TreeLoadStats = {
    variants: 0,
    cached: 0,
    generateMs: 0,
    bakeMs: 0,
    totalMs: 0,
    gpuBytes: 0,
    diskBytes: 0,
  };

  /**
   * Species of every tree type in `assets` (map rules / fixed instances), in the leaf colours of `season` in `month`
   * (`seasonMonth`: a November autumn is late autumn, trees/seasons.ts).
   */
  static speciesOf(
    assets: Iterable<string>,
    season: Season = DEFAULT_SEASON,
    month?: number,
  ): SpeciesDef[] {
    const out = new Set<SpeciesDef>();
    for (const a of assets)
      if (isTreeType(a)) out.add(seasonal(speciesOfType(a), season, month));
    return [...out];
  }

  /**
   * Load every variant of `species`; `report` gets 0..1 progress, `layers` is the most texture layers the far pictures may
   * take and `skip` their sharpest levels left out. `fine`: the fine shapes, where the renderer draws near trees a piece at a time (trees/gpu/);
   * `country`: the map's, for the species that are another tree there (trees/refine.ts `kindOf`).
   */
  static async load(
    species: SpeciesDef[],
    renderer: WebGLRenderer,
    report: (f: number) => void = () => {},
    layers = Infinity,
    fine = true,
    country?: Country,
    skip = 0,
  ): Promise<TreeLibrary> {
    const finer = fine && FINE && canCompute(renderer);
    const lib = new TreeLibrary();
    const st = lib.stats;
    const t0 = performance.now();
    const gen = new Generator();
    const jobs = species.flatMap((def) =>
      variantsOf(def).map((i) => ({
        def: darkNeedles(finer ? fineOf(def, kindOf(def, i, country)) : def),
        i,
      })),
    );
    TreeLibrary.loading++;
    dropHandedOver();
    // The leaf atlases are made beside the variants (the pool's workers take them first).
    const atlases = gen.atlases([
      ...new Set(jobs.map(({ def }) => def.foliage.leaf)),
    ]);
    // The bark scans decode meanwhile: an impostor baked before would keep the placeholder grey in the disk cache.
    const barks = barkReady(species.map(barkKind));
    // A picture keeps the levels that are drawn alone, as soon as it has them: all of them whole were the load's peak.
    const chains = new Map<ImpostorPixels, MipLevel[][]>();
    const trim = (px: ImpostorPixels, made: MipLevel[][]) => {
      chains.set(
        px,
        made.map((c) => c.slice(skip)),
      );
      px.albedo = px.normal = px.thickness = new Uint8Array(0);
    };
    let done = 0;
    // Cache reads (with their impostors' mip chains) / generation run in the workers, in parallel; baking (GPU)
    // once all are in, each drawn while the one before is read back.
    const results = await Promise.all(
      jobs.map(async ({ def, i }) => {
        const key = cacheKey(def, variantSeed(def, i));
        const hit = await gen.cached(key);
        if (hit) {
          st.cached++;
          const picture = pictureOf(hit.variant.impostor);
          // (no workers: the chains are made here)
          trim(picture.pixels, hit.chains ?? impostorChains(picture.pixels));
          return { def, i, key, g: hit.variant, picture };
        }
        const g = await gen.generate(def, i);
        st.generateMs += g.ms;
        return { def, i, key, g, picture: undefined };
      }),
    );
    await Promise.all([atlases, barks]);
    const allPixels: ImpostorPixels[] = [];
    const spheres: { cy: number; r: number }[] = [];
    const bounds: [number, number, number, number][] = [];
    const crowns: Crown[] = [];
    const heights: number[] = [];
    const baked: Promise<unknown>[] = [];
    const shared = sharedPictures(
      results.map((r) => r.g.info),
      Math.floor(Math.min(layers, maxLayers(renderer)) / IMPOSTOR_LAYERS),
    );
    const all: LoadedVariant[] = [];
    // (the next one's picture is drawn while this one's is read back)
    const built: ReturnType<TreeLibrary['build']>[] = [];
    const build = (k: number) => {
      const r = results[k];
      if (r)
        built[k] ??= lib.build(
          r.def,
          r.g.info,
          r.g.meshes,
          r.picture,
          renderer,
        );
      return built[k];
    };
    for (const [k, { def, i, key, g, picture }] of results.entries()) {
      const b0 = performance.now();
      const now = build(k);
      if (!picture) void build(k + 1);
      const v = await now;
      const { pixels } = v.picture;
      const own = shared[all.length] === all.length;
      if (!picture) st.bakeMs += performance.now() - b0;
      if (!picture) {
        // (a fresh bake's mip chains: in the workers while the next variants bake)
        if (own) baked.push(gen.chains(pixels).then((c) => trim(pixels, c)));
        void putCached(key, {
          info: g.info,
          meshes: g.meshes,
          impostor: { ...pixels },
        });
        await baked[baked.length - BAKES_AHEAD];
      }
      // Memory: mesh buffers + impostor pixels on disk; on the GPU the same + the atlases' mips (~1/3 more).
      const meshBytes =
        meshBuffers(g.meshes).reduce((n, b) => n + b.byteLength, 0) +
        g.info.capsules.byteLength;
      const px = v.picture.bytes;
      st.diskBytes += meshBytes + px;
      st.gpuBytes +=
        meshBytes - g.info.capsules.byteLength + Math.round((px * 4) / 3);
      st.variants++;
      let list = lib.variants.get(def.name);
      if (!list) lib.variants.set(def.name, (list = []));
      list[i] = v.loaded;
      if (own) {
        v.loaded.slot = v.loaded.id = allPixels.length;
        allPixels.push(pixels);
        spheres.push(g.info.sphere);
        crowns.push(g.info.shadeCrown);
        heights.push(g.info.height);
        bounds.push(v.picture.bounds);
      }
      all.push(v.loaded);
      report(++done / jobs.length);
    }
    let id = allPixels.length;
    all.forEach((v, k) => {
      if (v.slot >= 0) return;
      v.slot = all[shared[k]].slot;
      v.id = id++;
    });
    TreeLibrary.loading--;
    // (another load may be reading a picture back)
    if (!TreeLibrary.loading) endBake();
    await Promise.all(baked);
    if (!TreeLibrary.loading) endTreeWorkers();
    if (allPixels.length) {
      const atlas = impostorArray(renderer, allPixels, chains);
      lib.impostors = {
        atlas,
        material: impostorMaterial(atlas, spheres, bounds, crowns),
        farMaterial: impostorMaterial(atlas, spheres, bounds, crowns, true),
        spheres,
        bounds,
        crowns,
        heights,
      };
    }
    // Shared bark (colour + normal tile) / leaf textures (RGBA8 + mips).
    const texels = new Map<string, number>();
    for (const { def } of jobs) {
      const [w, h] = barkTileSize(barkKind(def));
      texels.set(`bark:${barkKind(def)}`, w * h * 2);
      texels.set(`leaf:${def.foliage.kind}`, 256 * 128);
    }
    for (const n of texels.values()) st.gpuBytes += Math.round((n * 4 * 4) / 3);
    st.totalMs = performance.now() - t0;
    // The other seasons' variants stay cached, plain and fine.
    for (const def of species)
      void pruneCached(
        def.name,
        new Set(
          allSeasons(def)
            .flatMap((d) => [d, ...kindsOf(d).map((k) => fineOf(d, k))])
            .flatMap((d) =>
              variantsOf(d).map((i) => cacheKey(d, variantSeed(d, i))),
            ),
        ),
      );
    // Leaf atlases of an older generator version.
    void pruneCached('atlas', new Set(LEAF_STYLES.map(atlasCacheKey)));
    return lib;
  }

  private async build(
    def: SpeciesDef,
    info: TreeVariantInfo,
    meshes: VariantMeshes,
    cached: Picture | undefined,
    renderer: WebGLRenderer,
  ): Promise<{ loaded: LoadedVariant; picture: Picture }> {
    registerVariant(info);
    const levels = meshes.levels.map(geometry);
    const sprites = spriteGeometry(meshes.sprites);
    const quads = quadSprites(meshes.sprites);
    for (const g of [sprites, quads.geometry])
      crownAttributes(g, info.shadeCrown);
    const tex = spriteTextures(def.foliage.leaf);
    const picture =
      cached ??
      pictureOf(
        await bakeImpostor(
          renderer,
          [
            {
              geometry: levels[0],
              map: barkTexture(barkKind(def)),
              gain: barkGain(barkKind(def)),
            },
            { geometry: sprites, map: tex.albedo, normalMap: tex.normal },
          ],
          info.sphere,
          !!def.fine,
        ),
      );
    // Materials are shared per bark / foliage kind; created here so they exist before the first frame.
    barkMaterial(barkKind(def));
    spriteMaterial(def.foliage.leaf);
    return {
      loaded: {
        info,
        def,
        levels,
        sprites,
        spriteCount: meshes.sprites.count,
        spriteEnds: meshes.sprites.ends,
        quads: quads.geometry,
        quadEnds: quads.ends,
        proxy: crownProxy(meshes.sprites),
        slot: -1,
        id: -1,
        canopyColor: picture.canopyColor,
      },
      picture,
    };
  }

  get species(): string[] {
    return [...this.variants.keys()];
  }

  variant(species: string, index: number): LoadedVariant | undefined {
    return this.variants.get(species)?.[index];
  }

  all(): LoadedVariant[] {
    return [...this.variants.values()].flat();
  }

  /** Uploads the leaf textures and lets their pixels go (`WebGLRenderer`: the shapes are still packed as trees come near). */
  releaseLeaves(renderer: WebGLRenderer, skip = 0): void {
    if (TreeLibrary.loading) return;
    for (const v of this.all())
      if (v.spriteCount) handOverSprites(renderer, v.def.foliage.leaf, skip);
    dropAtlases();
  }

  /** Lets the shapes and leaf pixels go, once `renderer` has its own copy (trees/gpu/forest.ts): what a variant is stays. */
  release(renderer: WebGLRenderer): void {
    const none = new BufferGeometry();
    for (const v of this.all()) {
      if (!TreeLibrary.loading && v.spriteCount)
        handOverSprites(renderer, v.def.foliage.leaf);
      v.levels = [];
      v.sprites = v.quads = none;
      v.proxy = null;
    }
  }

  dispose(): void {
    for (const v of this.all())
      for (const g of [...v.levels, v.sprites]) g.dispose();
    this.impostors?.atlas.dispose();
    this.impostors?.material.dispose();
    this.variants.clear();
  }
}
