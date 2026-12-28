import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  type MeshStandardMaterial,
  type Vector3,
} from 'three';
import { plainDepthMaterial } from '../engine/materials';
import { mapSeason } from '../maps/shared/climate';
import { farShadowCaster } from './far-shadow';
import { CHUNK_CELLS, deRidge } from './heightfield';
import type { GenCache } from './gen-cache';
import { FarGround } from './far-ground';
import { LANE, type TerrainAnswer, type TerrainJobs } from './terrain-jobs';
import type { TerrainGenerator } from './terrain-gen';
import {
  getTerrainMaterial,
  setCulvertHoles,
  setBankShade,
  setGroundMoisture,
  setGroundTint,
  setPlough,
  setTurfLook,
} from './terrain-material';
import { shaderGrass } from './shader-grass';
import { ShaderPlants } from './shader-plants';
import { RENDER_MARGIN, type World } from './world';

/**
 * Streams terrain meshes around a focus point.
 *
 *  - LOD by distance: vertex step 1/2/4/8 cells. LOD0 reads the cached
 *    heightfield (exact match with physics), LOD1-3 sample the generator
 *    directly at coarse resolution so far terrain never fills the cache.
 *  - Chunks merge into bigger tiles inside one detail band to save draw calls (2 x 2 from LOD1, 4 x 4 from LOD2,
 *    8 x 8 at LOD3; same vertex spacing, one mesh each). A tile that splits or merges at the same LOD copies the
 *    vertices of the tiles it replaces instead of sampling the generator again (`reuse`). `blockLod` keeps the bands of the unmerged streamer, so merging
 *    never makes a chunk coarser; a tile may reach `MERGE_SLACK` tile sizes past its band end (at LOD3 past the
 *    view distance) instead of splitting along every band edge. A block that hangs over the map edge merges too: its
 *    tile is the rectangle of its chunks inside the map (`grid`), so the edge is not a strip of single chunks.
 *  - Skirts hide cracks between neighbouring LODs.
 *  - Index buffers are shared per grid size (same topology for every tile).
 *  - Work is time-sliced: `update()` builds tiles until its ms budget is used.
 *    A replaced tile stays until every tile covering its area is built.
 *  - Released tile geometries are kept (`spare`, the last SPARE_TILES): driving on, tiles merge / split / change LOD back
 *    and forth, and a tile wanted again takes its old geometry (no build, no GPU upload).
 */
const STEPS = [1, 2, 4, 8];
/** Merged tile sizes (chunks per side) -> the lowest LOD that merges at that size. */
const MERGE: Record<number, number> = { 2: 1, 4: 2, 8: 3 };
const TOP = 8;
/** How far (in tile sizes) a merged tile may reach past its band end / the view distance. Without it the tiles fragment along every band edge. */
const MERGE_SLACK = 2;
/** Metres of camera travel before the tile plan is redone (well inside the 10% LOD hysteresis). */
const REPLAN = 8;
/** Added to the rank of a build that only coarsens a tile (`plan`): after every other one. */
const COARSEN_LAST = 1e6;
/** Build time a tile near the car may take in a frame whatever the budget (ms): the car must never outrun it. */
const URGENT_MS = 2.5;
/** Tile builds handed to the terrain worker at once (`TerrainOptions.jobs`). */
const MAX_INFLIGHT = 6;
/** Budgets from here up (ms a frame) are loading screens', not driving. */
const LOADING_MS = 30;
/** A near tile whose worker answer is this late (ms) is built here instead: the car must never outrun it. */
const STALE_MS = 120;
/** Released tile geometries kept for reuse, oldest dropped first. */
const SPARE_TILES = 96;
/**
 * The ground draws after all that stands on it and before the sky (100, engine/environment.ts): its shader is the most
 * expensive there is, and what grass, trees and road cover is not shaded.
 */
const GROUND_ORDER = 50;

interface Tile {
  /** Origin chunk (a multiple of `span`) and size in chunks. */
  cx: number;
  cz: number;
  span: number;
  lod: number;
  mesh: Mesh;
}

interface Want {
  cx: number;
  cz: number;
  span: number;
  lod: number;
  d: number;
}

/** Vertex data of a tile's n x n grid plus room for its skirts. */
interface Vertices {
  pos: Float32Array;
  nor: Float32Array;
  spl: Uint8Array;
}

/** A big generator tile being sampled over several `update()` calls. */
interface SampleJob extends Vertices {
  w: Want;
  grid: TerrainGrid;
  /** Vertex rows. */
  n: number;
  /** Next height row / vertex row to sample. */
  hrow: number;
  vrow: number;
}

export interface TerrainOptions {
  viewDistance: number;
  /** Distance thresholds between LODs (m). */
  lodDistances?: [number, number, number];
  /** Leave the ground moisture neutral: the caller bakes it later (`World.moistureJob`) and sets it. */
  deferMoisture?: boolean;
  /** Tiles cast sun shadows (both shadow maps: `farShadowCaster`). */
  castShadow?: boolean;
  /** Tile samples built in the terrain worker (world/terrain-jobs.ts); unset or not ready: sampled on this thread. */
  jobs?: TerrainJobs;
}

export class TerrainRenderer {
  readonly group = new Group();
  private tiles = new Map<number, Tile>();
  /** Released geometries by tile key + LOD (insertion order = least recently released first). */
  private spare = new Map<string, BufferGeometry>();
  private indexCache = new Map<number, BufferAttribute>();
  /** Tall grass, wheat and reeds (world/shader-plants.ts). */
  private plants?: ShaderPlants;
  /** The load's disk cache of coarse tiles (world/gen-cache.ts); unset: always sampled. */
  cache?: GenCache;
  private lodDistances: [number, number, number];
  private cs: number;
  /** Chunks inside the map (+ margin): nothing is drawn outside (a merged tile is cut to it, `grid`). */
  private lim: { x0: number; x1: number; z0: number; z1: number };
  private heightAbove = 0;
  /** Where the tile plan was last made (re-planned after REPLAN m of travel). */
  private planned = { x: Infinity, z: Infinity, h: 0 };
  /** Direction of travel between the last two plans (unit XZ; 0 = none yet): the builds ahead of it go first. */
  private heading = { x: 0, z: 0 };
  private want = new Map<number, Want>();
  /** Builds of the current plan, nearest first; `next` = the first not yet done. */
  private todo: Want[] = [];
  private next = 0;
  private job: SampleJob | null = null;
  private cutJob: {
    cx: number;
    cz: number;
    row: number;
    cut: Float64Array;
  } | null = null;
  /** Chunks a culvert stands on: their LOD0 tile draws with the holes material (`getTerrainMaterial`). */
  private holed = new Set<number>();
  /** Builds handed to the terrain worker by `spareKey`: when sent, and the answer once it is in (null: build here). */
  private inflight = new Map<string, { t: number; r?: TerrainAnswer | null }>();
  private inflightOpen = 0;
  /** Low-detail ground under the whole map where no tile is built yet (road network maps only, far-ground.ts). */
  private far?: FarGround;
  /** Tile builds still wanted (for loading screens / stats). */
  pending = 0;
  /**
   * Totals since the start, for a benchmark harness (`__rally.terrain.stats`): tiles built (`reused`: copied from
   * earlier ones), the ms `update` spent while tiles were queued, and its longest single call.
   */
  readonly stats = { tiles: 0, reused: 0, ms: 0, maxMs: 0 };

  constructor(
    private world: World,
    private opts: TerrainOptions,
  ) {
    this.group.name = 'terrain';
    this.lodDistances = opts.lodDistances ?? [150, 320, 640];
    const cs = (this.cs = world.heightfield.chunkSize);
    const b = world.map.bounds;
    this.lim = {
      x0: Math.floor((b.minX - RENDER_MARGIN) / cs),
      x1: Math.floor((b.maxX + RENDER_MARGIN) / cs),
      z0: Math.floor((b.minZ - RENDER_MARGIN) / cs),
      z1: Math.floor((b.maxZ + RENDER_MARGIN) / cs),
    };
    setGroundTint(
      world.map.environment.groundTint,
      mapSeason(world.map.environment),
    );
    const fields = world.map.landcover?.fields;
    setPlough(fields?.ploughed && fields.angle);
    setTurfLook(world.map.grassCover?.turf);
    if (shaderGrass()) {
      this.plants = new ShaderPlants(this.world, this.opts.jobs);
      if (this.plants.blades) this.group.add(this.plants.blades.group);
    }
    setGroundMoisture(opts.deferMoisture ? null : world.moisture);
    setBankShade(
      world.map.terrain.bankShade ?? 0,
      world.map.terrain.rubble?.tint,
    );
    // Materials first drawn after the load (far tiles come from the terrain worker after it; no culvert
    // at the start line): an empty mesh carries each through the loading warm-up, so its program compiles there, and
    // hides itself once drawn.
    this.warmUp(getTerrainMaterial(true), 'terrain far warm-up');
    if (world.map.culverts && world.gen.culverts.length) {
      this.warmUp(getTerrainMaterial(false, true), 'terrain holes warm-up');
      for (const s of world.gen.culverts)
        for (
          let cz = Math.floor((s.z - s.reach) / cs);
          cz * cs <= s.z + s.reach;
          cz++
        )
          for (
            let cx = Math.floor((s.x - s.reach) / cs);
            cx * cs <= s.x + s.reach;
            cx++
          )
            this.holed.add(key(cx, cz, 1));
    }
  }

  private warmUp(material: MeshStandardMaterial, name: string): void {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(9), 3));
    g.setAttribute('splat', new BufferAttribute(new Uint8Array(12), 4, true));
    g.setAttribute('ground', new BufferAttribute(new Uint8Array(12), 4, true));
    const warm = new Mesh(g, material);
    warm.name = name;
    warm.receiveShadow = true;
    warm.frustumCulled = false;
    warm.matrixAutoUpdate = false;
    warm.onAfterRender = () => {
      warm.visible = false;
    };
    this.group.add(warm);
  }

  /** Terrain meshes (one draw call each). */
  get chunkCount(): number {
    return this.tiles.size;
  }

  setViewDistance(d: number): void {
    this.opts.viewDistance = d;
    this.planned.x = Infinity;
  }

  /** The low-detail ground, once there is a worker for it (the road network maps' own: their far tiles are too slow to stream). */
  private farGround(focus: Vector3): FarGround | undefined {
    const { jobs } = this.opts;
    if (!this.far && jobs && !jobs.failed && this.world.gen.net) {
      this.far = new FarGround(this.lim, this.cs, jobs, focus.z);
      this.far.mesh.renderOrder = GROUND_ORDER;
      this.group.add(this.far.mesh);
      for (const t of this.tiles.values()) this.coverTile(t);
    }
    return this.far;
  }

  /**
   * Has the worker sample the ground round `focus` while the page builds other things (the load); `update` takes it when it
   * is called. The tiles within `reach` m first, then the low-detail ground, then the other tiles.
   */
  request(focus: Vector3, reach: number): void {
    const { jobs } = this.opts;
    if (!jobs || jobs.failed) return;
    this.farGround(focus);
    this.replan(focus, 0);
    for (const w of this.todo)
      if (!this.ask(w, jobs, w.d <= reach ? LANE.ground : LANE.early)) return;
    this.far?.sample(true);
    // (without a far ground every tile has to be there: the page begins at the other end, they meet)
    if (!this.far) this.todo.reverse();
  }

  /**
   * Whether every tile is there, or those within `reach` m where the low-detail ground lies past them (`whole`: and is there,
   * so the stage can open).
   */
  ready(reach: number, whole = false): boolean {
    if (this.pending === 0) return true;
    if (!this.far || (whole && !this.far.whole)) return false;
    return (this.todo[this.next]?.d ?? Infinity) > reach;
  }

  /** A new plan for `focus`, `h` m over the ground. */
  private replan(focus: Vector3, h: number): void {
    this.planned = { x: focus.x, z: focus.z, h };
    this.heightAbove = h;
    this.plan(focus);
    this.pending = this.todo.length;
    if (this.world.map.culverts)
      setCulvertHoles(this.world.gen.culverts, focus.x, focus.z);
  }

  /**
   * Load / unload / re-LOD tiles around `focus`. Returns true when nothing
   * is left to build. `heightAboveGround` makes LODs coarser for aerial views.
   */
  update(focus: Vector3, budgetMs = 4, heightAboveGround = 0): boolean {
    const t0 = performance.now();
    // The plan (walking every tile costs ~0.3 ms) is redone only after REPLAN m of travel; in between
    // the queued builds continue.
    const p = this.planned;
    const h = Math.max(0, heightAboveGround);
    const moved = Math.hypot(focus.x - p.x, focus.z - p.z, h - p.h) >= REPLAN;
    if (this.farGround(focus) && !this.opts.jobs?.failed) this.far!.update();
    this.plants?.update(focus);
    if (moved) {
      const mx = focus.x - p.x;
      const mz = focus.z - p.z;
      const ml = Math.hypot(mx, mz);
      // (not across a teleport: a restart, the map viewer's jumps)
      if (ml > 0 && ml < 200) {
        this.heading.x = mx / ml;
        this.heading.z = mz / ml;
      }
      this.replan(focus, h);
    } else if (this.pending === 0) {
      this.world.heightfield.tick();
      return true;
    }

    const todo = this.todo;
    let built = 0;
    let reused = 0;
    // Always allow ~0.5 ms of progress so streaming never stalls; tiles in the near half of the LOD0 ring (the ground
    // the car is about to drive on) may take URGENT_MS whatever the frame's budget.
    const deadline0 = Math.max(t0 + budgetMs, performance.now() + 0.5);
    const urgent = Math.max(deadline0, t0 + URGENT_MS);
    // (a loading screen has the time: without a far ground behind the tiles it builds them here, so the stage never opens
    // with holes the worker has yet to fill)
    const jobs =
      this.opts.jobs?.ready &&
      !this.opts.jobs.failed &&
      (this.far || budgetMs < LOADING_MS)
        ? this.opts.jobs
        : undefined;
    // the first build still waiting for the worker: `next` stays there, the builds after it go on
    let held = -1;
    for (let i = this.next; i < todo.length; i++) {
      const w = todo[i];
      const done = () => {
        if (held < 0) this.next = i + 1;
      };
      const near = w.d <= this.lodDistances[0] * 0.5;
      const deadline = near ? urgent : deadline0;
      if (this.tiles.get(key(w.cx, w.cz, w.span))?.lod === w.lod) {
        done();
        continue;
      }
      // Kept from earlier: no build, no deadline.
      if (this.spare.has(spareKey(w))) {
        this.buildTile(w);
        reused++;
        done();
        continue;
      }
      if (built > 0 && performance.now() > deadline) break;
      // (past a few waiting builds the rest waits for the next frame: no walk over the whole plan every frame)
      if (held >= 0 && i - held > 4 * MAX_INFLIGHT) break;
      // Tiles that only split / merge at the same LOD copy their vertices from the tiles they replace.
      let job: Vertices | undefined = w.lod > 0 ? this.reuse(w) : undefined;
      // A coarse tile the load generated last time (the disk cache, world/gen-cache.ts).
      const id = `t:${w.cx},${w.cz},${w.span},${w.lod}`;
      if (!job && w.lod > 0) job = this.cache?.take<Vertices>(id);
      const asked = !job && this.inflight.get(spareKey(w))?.r;
      if (!job && (jobs || asked)) {
        const r = this.fromWorker(w, this.opts.jobs!, near);
        if (r === 'wait') {
          if (held < 0) held = i;
          continue;
        }
        if (r) {
          this.buildTile(w, r.tile, r.sink);
          if (r.tile && this.cache?.recording) this.cache.put(id, r.tile);
          built++;
          done();
          continue;
        }
      }
      // LOD0 needs the 1 m heightfield: generate it time-sliced, build the mesh when ready.
      if (w.lod === 0 && !this.world.heightfield.prepare(w.cx, w.cz, deadline))
        break;
      let cut: Float64Array | undefined;
      if (w.lod === 0 && this.world.gen.sink) {
        cut = this.cutOf(w, deadline);
        if (!cut) break;
      }
      // Generator tiles are sampled a few rows at a time (a 33 x 33 grid takes 1-9 ms on Jackie / Ajvatovci).
      let sampled = false;
      if (!job && w.lod > 0) {
        job = this.sample(w, deadline);
        if (!job) break;
        sampled = true;
      }
      this.buildTile(w, job, cut);
      if (sampled && this.cache?.recording)
        this.cache.put(id, { pos: job!.pos, nor: job!.nor, spl: job!.spl });
      this.job = this.cutJob = null;
      built++;
      done();
    }
    this.pending = todo.length - this.next;
    if (moved || built > 0 || reused > 0) this.unloadReplaced();
    this.world.heightfield.tick();
    const st = this.stats;
    const ms = performance.now() - t0;
    st.tiles += built;
    st.reused += reused;
    st.ms += ms;
    st.maxMs = Math.max(st.maxMs, ms);
    return this.pending === 0;
  }

  /** Wanted tiles around `focus` and the builds they need, nearest first. */
  private plan(focus: Vector3): void {
    const vd = this.opts.viewDistance;
    const cs = this.cs;
    // Chunks inside the map (+ margin); single chunks also stay inside the view square.
    const { x0: lx0, x1: lx1, z0: lz0, z1: lz1 } = this.lim;
    const cx0 = Math.max(lx0, Math.floor((focus.x - vd) / cs));
    const cx1 = Math.min(lx1, Math.floor((focus.x + vd) / cs));
    const cz0 = Math.max(lz0, Math.floor((focus.z - vd) / cs));
    const cz1 = Math.min(lz1, Math.floor((focus.z + vd) / cs));

    // Wanted tiles: split each 8 x 8 block until it lies inside one detail band (a merged tile takes the band of its
    // nearest chunk and may reach `MERGE_SLACK` tile sizes into the next one).
    const want = new Map<number, Want>();
    const visit = (cx: number, cz: number, span: number): void => {
      // Nothing of it inside the map.
      if (cx > lx1 || cx + span <= lx0 || cz > lz1 || cz + span <= lz0) return;
      const d = this.tileDistance(cx, cz, span, focus);
      if (d > vd) return;
      const k = key(cx, cz, span);
      const lod = this.blockLod(cx, cz, span, d, focus, this.tiles.get(k)?.lod);
      if (span === 1) {
        if (cx < cx0 || cx > cx1 || cz < cz0 || cz > cz1) return;
        want.set(k, { cx, cz, span, lod, d });
        return;
      }
      if (lod >= MERGE[span]) {
        // The band ends where the next LOD starts, unless none follows (LOD3).
        const end =
          (lod >= 3 ? vd : this.lodDistances[lod] * 1.1) +
          MERGE_SLACK * span * cs;
        if (this.tileFarDistance(cx, cz, span, focus) <= end) {
          want.set(k, { cx, cz, span, lod, d });
          return;
        }
      }
      const h = span / 2;
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 2; i++) visit(cx + i * h, cz + j * h, h);
    };
    for (let bz = Math.floor(cz0 / TOP); bz <= Math.floor(cz1 / TOP); bz++)
      for (let bx = Math.floor(cx0 / TOP); bx <= Math.floor(cx1 / TOP); bx++)
        visit(bx * TOP, bz * TOP, TOP);

    const todo: Want[] = [];
    for (const [k, w] of want)
      if (this.tiles.get(k)?.lod !== w.lod) todo.push(w);
    // Nearest first, but at speed one worker cannot keep up with every build: the ground ahead goes before the ground
    // behind (counted as far again as it lies behind), and a tile coarser than the one there waits until the rest is
    // built (the finer one stays meanwhile; a quarter of the builds on a drive).
    const { x: hx, z: hz } = this.heading;
    const rank = new Map<Want, number>();
    for (const w of todo) {
      const t = this.coveringTile(w.cx, w.cz);
      const behind =
        -((w.cx + w.span / 2) * cs - focus.x) * hx -
        ((w.cz + w.span / 2) * cs - focus.z) * hz;
      rank.set(
        w,
        w.d + Math.max(0, behind) + (t && t.lod < w.lod ? COARSEN_LAST : 0),
      );
    }
    todo.sort((a, b2) => rank.get(a)! - rank.get(b2)!);
    // (worker answers for builds the new plan no longer has)
    if (this.inflight.size) {
      const keep = new Set(todo.map(spareKey));
      for (const [k, f] of this.inflight)
        if (f.r !== undefined && !keep.has(k)) this.inflight.delete(k);
    }
    this.want = want;
    this.todo = todo;
    this.next = 0;
  }

  /** Unload tiles nobody wants once the tiles replacing them are built (no holes while merging / splitting). */
  private unloadReplaced(): void {
    const want = this.want;
    const ready = (cx: number, cz: number): boolean => {
      for (let span = 1; span <= TOP; span *= 2) {
        const k = key(
          Math.floor(cx / span) * span,
          Math.floor(cz / span) * span,
          span,
        );
        const w = want.get(k);
        if (w) return this.tiles.get(k)?.lod === w.lod;
      }
      return true; // out of range
    };
    for (const [k, t] of this.tiles) {
      if (want.has(k)) continue;
      let covered = true;
      for (let j = 0; j < t.span && covered; j++)
        for (let i = 0; i < t.span && covered; i++)
          covered = ready(t.cx + i, t.cz + j);
      if (covered) {
        this.disposeTile(t);
        this.tiles.delete(k);
        this.coverTile(t);
      }
    }
  }

  /** Distance to a tile (m): to its part inside the map. */
  private tileDistance(
    cx: number,
    cz: number,
    span: number,
    p: Vector3,
  ): number {
    const cs = this.cs;
    const l = this.lim;
    const dx = Math.max(
      Math.max(cx, l.x0) * cs - p.x,
      0,
      p.x - Math.min(cx + span, l.x1 + 1) * cs,
    );
    const dz = Math.max(
      Math.max(cz, l.z0) * cs - p.z,
      0,
      p.z - Math.min(cz + span, l.z1 + 1) * cs,
    );
    return Math.hypot(dx, dz, this.heightAbove);
  }

  /** The whole block lies inside the map (its tile is the full square). */
  private inMap(cx: number, cz: number, span: number): boolean {
    const l = this.lim;
    return (
      cx >= l.x0 && cx + span - 1 <= l.x1 && cz >= l.z0 && cz + span - 1 <= l.z1
    );
  }

  /** Distance to the far corner of a tile (m). */
  private tileFarDistance(
    cx: number,
    cz: number,
    span: number,
    p: Vector3,
  ): number {
    const cs = this.cs;
    const l = this.lim;
    const dx = Math.max(
      Math.abs(Math.max(cx, l.x0) * cs - p.x),
      Math.abs(Math.min(cx + span, l.x1 + 1) * cs - p.x),
    );
    const dz = Math.max(
      Math.abs(Math.max(cz, l.z0) * cs - p.z),
      Math.abs(Math.min(cz + span, l.z1 + 1) * cs - p.z),
    );
    return Math.hypot(dx, dz, this.heightAbove);
  }

  /**
   * The vertex grid of a tile: its chunks inside the map (origin chunk `x`, `z`; `nx` x `nz` vertices at the LOD's
   * step). A block inside the map is the full square.
   */
  private grid(
    cx: number,
    cz: number,
    span: number,
    lod: number,
  ): { x: number; z: number; nx: number; nz: number } {
    const l = this.lim;
    const q = CHUNK_CELLS / STEPS[lod];
    const x = Math.max(cx, l.x0);
    const z = Math.max(cz, l.z0);
    return {
      x,
      z,
      nx: (Math.min(cx + span, l.x1 + 1) - x) * q + 1,
      nz: (Math.min(cz + span, l.z1 + 1) - z) * q + 1,
    };
  }

  /**
   * LOD of a chunk (or merged tile) as the unmerged streamer picks it: a chunk is as coarse as the aligned 2 x 2 /
   * 4 x 4 block it sits in (the part of it inside the map) once the block's nearest chunk is 10% past the
   * band start, so a band really starts a block later than its nominal distance. Merged tiles keep these bands,
   * so merging never costs detail.
   */
  private blockLod(
    cx: number,
    cz: number,
    span: number,
    d: number,
    focus: Vector3,
    current?: number,
  ): number {
    const t = this.lodDistances;
    // Distance to the aligned block of that size (a tile at least that big is its own block: `visit` checked it).
    const reach = (size: number): number => {
      if (span >= size) return d;
      return this.tileDistance(
        Math.floor(cx / size) * size,
        Math.floor(cz / size) * size,
        size,
        focus,
      );
    };
    const past = (to: number): number =>
      t[to - 1] * (current !== undefined && current >= to ? 1 : 1.1);
    if (reach(4) >= past(3)) return 3;
    if (reach(2) >= past(2)) return 2;
    return Math.min(2, this.lodFor(d, current));
  }

  private lodFor(d: number, current?: number): number {
    const t = this.lodDistances;
    // Hysteresis: stay at the current LOD unless 10% past the threshold.
    const h = (lod: number) =>
      current !== undefined && lod >= current ? 1.1 : 1;
    if (d < t[0] * h(1)) return 0;
    if (d < t[1] * h(2)) return 1;
    if (d < t[2] * h(3)) return 2;
    return 3;
  }

  /**
   * Vertices of tile `w` taken from built tiles at the same LOD that cover all its chunks (it splits off a bigger
   * tile or merges smaller ones). The lattice is global, so a shared vertex has the same height, normal and splat
   * in every tile; only the position is re-based on the new origin. Undefined when any chunk lacks such a tile, or
   * a tile is cut by the map edge (sampled instead).
   */
  private reuse(w: Want): Vertices | undefined {
    if (!this.inMap(w.cx, w.cz, w.span)) return undefined;
    const step = STEPS[w.lod];
    const q = CHUNK_CELLS / step;
    const n = w.span * q + 1;
    const cover: Tile[] = [];
    for (let j = 0; j < w.span; j++)
      for (let i = 0; i < w.span; i++) {
        const t = this.coveringTile(w.cx + i, w.cz + j);
        if (!t || t.lod !== w.lod || t.span === w.span) return undefined;
        if (!this.inMap(t.cx, t.cz, t.span)) return undefined;
        cover.push(t);
      }
    const vcount = n * n + 4 * n;
    const out: Vertices = {
      pos: new Float32Array(vcount * 3),
      nor: new Float32Array(vcount * 3),
      spl: new Uint8Array(vcount * 4),
    };
    const d = step * this.world.heightfield.cell;
    for (let j = 0; j < w.span; j++)
      for (let i = 0; i < w.span; i++) {
        const t = cover[j * w.span + i];
        const sn = t.span * q + 1;
        const sp = t.mesh.geometry.attributes.position.array as Float32Array;
        const sno = t.mesh.geometry.attributes.normal.array as Float32Array;
        const ssp = t.mesh.geometry.attributes.splat.array as Uint8Array;
        const u0 = (w.cx + i - t.cx) * q;
        const v0 = (w.cz + j - t.cz) * q;
        for (let b = 0; b <= q; b++)
          for (let a = 0; a <= q; a++) {
            const s = (v0 + b) * sn + u0 + a;
            const v = (j * q + b) * n + i * q + a;
            out.pos[v * 3] = (i * q + a) * d;
            out.pos[v * 3 + 1] = sp[s * 3 + 1];
            out.pos[v * 3 + 2] = (j * q + b) * d;
            for (let c = 0; c < 3; c++) out.nor[v * 3 + c] = sno[s * 3 + c];
            for (let c = 0; c < 4; c++) out.spl[v * 4 + c] = ssp[s * 4 + c];
          }
      }
    return out;
  }

  /** The built tile covering a chunk (the smallest if old and new overlap). */
  private coveringTile(cx: number, cz: number): Tile | undefined {
    for (let span = 1; span <= TOP; span *= 2) {
      const t = this.tiles.get(
        key(Math.floor(cx / span) * span, Math.floor(cz / span) * span, span),
      );
      if (t) return t;
    }
    return undefined;
  }

  /**
   * The cut under the road slabs at each vertex of LOD0 tile `w`, a few rows a call until `deadline` (whole it takes 50 to
   * 150 ms beside a junction); returned once every row is done.
   */
  private cutOf(w: Want, deadline: number): Float64Array | undefined {
    const n = CHUNK_CELLS + 1;
    let j = this.cutJob;
    if (j?.cx !== w.cx || j.cz !== w.cz)
      j = this.cutJob = {
        cx: w.cx,
        cz: w.cz,
        row: 0,
        cut: new Float64Array(n * n),
      };
    const sink = this.world.gen.sink!;
    const { cell } = this.world.heightfield;
    for (; j.row < n; j.row++) {
      if (performance.now() > deadline) return undefined;
      for (let i = 0; i < n; i++)
        j.cut[j.row * n + i] = sink(
          w.cx * this.cs + i * cell,
          w.cz * this.cs + j.row * cell,
        );
    }
    return j.cut;
  }

  /** Sample a tile's generator grid until `deadline`; returns the job once every row is done. */
  private sample(w: Want, deadline: number): SampleJob | undefined {
    let j = this.job;
    if (
      !j ||
      j.w.cx !== w.cx ||
      j.w.cz !== w.cz ||
      j.w.span !== w.span ||
      j.w.lod !== w.lod
    ) {
      const step = STEPS[w.lod];
      const { x, z, nx, nz } = this.grid(w.cx, w.cz, w.span, w.lod);
      const vcount = nx * nz + 2 * (nx + nz);
      j = this.job = {
        w,
        n: nz,
        grid: new TerrainGrid(
          this.world.gen,
          x * this.cs,
          z * this.cs,
          step * this.world.heightfield.cell,
          nx,
          nz,
          CHUNK_CELLS / step,
          true,
        ),
        pos: new Float32Array(vcount * 3),
        nor: new Float32Array(vcount * 3),
        spl: new Uint8Array(vcount * 4),
        hrow: 0,
        vrow: 0,
      };
    }
    while (j.hrow < j.n + 2) {
      if (performance.now() > deadline) return undefined;
      j.grid.heights(j.hrow, j.hrow + 1);
      j.hrow++;
    }
    while (j.vrow < j.n) {
      if (performance.now() > deadline) return undefined;
      j.grid.vertices(j.vrow, j.vrow + 1, j.pos, j.nor, j.spl);
      j.vrow++;
    }
    return j;
  }

  /**
   * Tile `w` from the terrain worker: 'wait' while it is out (sent now if there is room), its samples once in, or
   * undefined = build it here (no room for a near tile, a late answer for one, or a failed job).
   */
  private fromWorker(
    w: Want,
    jobs: TerrainJobs,
    near: boolean,
  ): 'wait' | { tile?: Vertices; sink?: Float64Array } | undefined {
    const k = spareKey(w);
    const now = performance.now();
    const f = this.inflight.get(k);
    if (!f) {
      if (this.inflightOpen >= MAX_INFLIGHT) return near ? undefined : 'wait';
      return this.ask(w, jobs) ? 'wait' : undefined;
    }
    if (f.r === undefined) {
      // (a near tile late from the worker is begun here, and taken from there if that comes first)
      return near && now - f.t >= STALE_MS ? undefined : 'wait';
    }
    this.inflight.delete(k);
    if (!f.r) return undefined;
    return w.lod === 0 ? { sink: f.r.sink } : { tile: f.r.tile };
  }

  /** Hands tile `w` to the worker; its answer comes into `inflight`. With a `lane`: ahead of its time, not one of the MAX_INFLIGHT. */
  private ask(w: Want, jobs: TerrainJobs, lane?: number): boolean {
    const open = lane === undefined ? 1 : 0;
    const e: { t: number; r?: TerrainAnswer | null } = {
      t: performance.now(),
    };
    const done = (r: TerrainAnswer | null): void => {
      this.inflightOpen -= open;
      e.r = r;
      // (the chunk serves the physics too)
      if (r?.chunk) this.world.heightfield.put(w.cx, w.cz, r.chunk);
    };
    this.inflightOpen += open;
    let sent: boolean;
    if (w.lod === 0) sent = jobs.chunk(w.cx, w.cz, done, lane);
    else {
      const step = STEPS[w.lod];
      const g = this.grid(w.cx, w.cz, w.span, w.lod);
      sent = jobs.tile(
        {
          x: g.x * this.cs,
          z: g.z * this.cs,
          d: step * this.world.heightfield.cell,
          nx: g.nx,
          nz: g.nz,
          chunkStep: CHUNK_CELLS / step,
        },
        done,
        lane,
      );
    }
    if (!sent) {
      this.inflightOpen -= open;
      return false;
    }
    this.inflight.set(spareKey(w), e);
    return true;
  }

  private buildTile(w: Want, sampled?: Vertices, sinkAt?: Float64Array): void {
    const k = key(w.cx, w.cz, w.span);
    const old = this.tiles.get(k);
    const sk = spareKey(w);
    let geometry = this.spare.get(sk);
    if (geometry) this.spare.delete(sk);
    else
      geometry = this.buildGeometry(w.cx, w.cz, w.span, w.lod, sampled, sinkAt);
    if (old) {
      this.keep(old);
      old.mesh.geometry = geometry;
      const mat = getTerrainMaterial(w.lod > 0, this.holed.has(k));
      old.mesh.material = mat;
      if (old.mesh.castShadow)
        old.mesh.customDepthMaterial = plainDepthMaterial(mat);
      old.lod = w.lod;
      this.plants?.attach(old.mesh, w.lod);
      return;
    }
    const mesh = new Mesh(
      geometry,
      getTerrainMaterial(w.lod > 0, this.holed.has(k)),
    );
    mesh.position.set(
      Math.max(w.cx, this.lim.x0) * this.cs,
      0,
      Math.max(w.cz, this.lim.z0) * this.cs,
    );
    mesh.receiveShadow = true;
    if (this.opts.castShadow) {
      mesh.castShadow = true;
      // Its own shadow-pass program from the first tile: three's shared one switches by draw order.
      mesh.customDepthMaterial = plainDepthMaterial(mesh.material);
      farShadowCaster(mesh);
    }
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.name = `terrain ${w.cx},${w.cz}${w.span > 1 ? ` x${w.span}` : ''}`;
    mesh.renderOrder = GROUND_ORDER;
    this.group.add(mesh);
    this.plants?.attach(mesh, w.lod);
    const tile = { cx: w.cx, cz: w.cz, span: w.span, lod: w.lod, mesh };
    this.tiles.set(k, tile);
    this.coverTile(tile);
  }

  private buildGeometry(
    cx: number,
    cz: number,
    span: number,
    lod: number,
    sampled?: Vertices,
    /** LOD0: the worker's cut at each vertex ((CHUNK_CELLS + 1)^2), instead of asking `gen.sink`. */
    sinkAt?: Float64Array,
  ): BufferGeometry {
    const step = STEPS[lod];
    const { x: ox, z: oz, nx, nz } = this.grid(cx, cz, span, lod);
    const vcount = nx * nz + 2 * (nx + nz);
    const pos = sampled?.pos ?? new Float32Array(vcount * 3);
    const nor = sampled?.nor ?? new Float32Array(vcount * 3);
    const spl = sampled?.spl ?? new Uint8Array(vcount * 4);
    const cell = this.world.heightfield.cell;
    const skirt = 1.5 * step;
    // (LOD0 only: the rubble patches, bank shade and straw mat, `HeightChunk.ground`; the far material has none)
    const gnd = lod === 0 ? new Uint8Array(vcount * 4) : undefined;

    // Only LOD0 (near the car) needs the exact 1 m physics heightfield; coarser
    // LODs sample the generator at their own resolution (much cheaper).
    if (lod === 0) {
      const c = this.world.heightfield.chunk(cx, cz);
      const row = CHUNK_CELLS + 1;
      // (the cut under the road slabs: drawn only, world/road-slab.ts)
      const sink = this.world.gen.sink;
      const x0 = cx * this.cs;
      const z0 = cz * this.cs;
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const v = j * nx + i;
          const gi = i * step;
          const gj = j * step;
          pos[v * 3] = gi * cell;
          pos[v * 3 + 1] =
            c.h(gi, gj) -
            (sinkAt
              ? sinkAt[gj * row + gi]
              : sink
                ? sink(x0 + gi * cell, z0 + gj * cell)
                : 0);
          pos[v * 3 + 2] = gj * cell;
          const s = gj * row + gi;
          nor[v * 3] = c.normals[s * 3];
          nor[v * 3 + 1] = c.normals[s * 3 + 1];
          nor[v * 3 + 2] = c.normals[s * 3 + 2];
          for (let q = 0; q < 4; q++) spl[v * 4 + q] = c.splat[s * 4 + q];
          gnd![v * 4] = c.ground[s * 2];
          gnd![v * 4 + 1] = c.ground[s * 2 + 1];
          gnd![v * 4 + 2] = c.straw?.[s] ?? 0;
        }
      }
    } else if (!sampled) {
      // Coarse LODs sample the generator directly (no heightfield cache).
      const g = new TerrainGrid(
        this.world.gen,
        ox * this.cs,
        oz * this.cs,
        step * cell,
        nx,
        nz,
        CHUNK_CELLS / step,
        true,
      );
      g.heights(0, nz + 2);
      g.vertices(0, nz, pos, nor, spl);
    }

    // Skirts: copies of the edge vertices pushed down.
    let sv = nx * nz;
    const edge = (i: number, j: number) => {
      const v = j * nx + i;
      pos[sv * 3] = pos[v * 3];
      pos[sv * 3 + 1] = pos[v * 3 + 1] - skirt;
      pos[sv * 3 + 2] = pos[v * 3 + 2];
      nor.copyWithin(sv * 3, v * 3, v * 3 + 3);
      spl.copyWithin(sv * 4, v * 4, v * 4 + 4);
      gnd?.copyWithin(sv * 4, v * 4, v * 4 + 4);
      sv++;
    };
    for (let i = 0; i < nx; i++) edge(i, 0);
    for (let i = 0; i < nx; i++) edge(i, nz - 1);
    for (let j = 0; j < nz; j++) edge(0, j);
    for (let j = 0; j < nz; j++) edge(nx - 1, j);

    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setAttribute('splat', new BufferAttribute(spl, 4, true));
    if (gnd) g.setAttribute('ground', new BufferAttribute(gnd, 4, true));
    g.setIndex(this.indexFor(nx, nz));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }

  private indexFor(nx: number, nz: number): BufferAttribute {
    const ck = nx * 4096 + nz;
    let idx = this.indexCache.get(ck);
    if (idx) return idx;
    const tris: number[] = [];
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i; // 00
        const b = a + 1; // 10
        const c = a + nx; // 01
        const d = c + 1; // 11
        // Same split as Heightfield.height(): (00,01,11) and (00,11,10).
        tris.push(a, c, d, a, d, b);
      }
    }
    // Skirt strips (both windings so culling never shows a gap).
    const base = nx * nz;
    const strip = (start: number, n: number, edgeV: (k: number) => number) => {
      for (let k = 0; k < n - 1; k++) {
        const a = edgeV(k);
        const b = edgeV(k + 1);
        const sa = start + k;
        const sb = start + k + 1;
        tris.push(a, sa, b, b, sa, sb, a, b, sa, b, sb, sa);
      }
    };
    strip(base, nx, (k) => k);
    strip(base + nx, nx, (k) => (nz - 1) * nx + k);
    strip(base + 2 * nx, nz, (k) => k * nx);
    strip(base + 2 * nx + nz, nz, (k) => k * nx + nx - 1);
    const arr =
      nx * nz + 2 * (nx + nz) > 65535
        ? new Uint32Array(tris)
        : new Uint16Array(tris);
    idx = new BufferAttribute(arr, 1);
    this.indexCache.set(ck, idx);
    return idx;
  }

  private disposeTile(t: Tile): void {
    this.group.remove(t.mesh);
    this.plants?.forget(t.mesh);
    // (the WebGPU renderer keeps what it knows of a mesh until it hears this)
    t.mesh.dispatchEvent({ type: 'dispose' } as never);
    this.keep(t);
  }

  /** Keep a released tile geometry for reuse (`spare`); past SPARE_TILES the oldest is freed. */
  private keep(t: Tile): void {
    const sk = spareKey(t);
    const had = this.spare.get(sk);
    if (had && had !== t.mesh.geometry) releaseGeometry(had);
    this.spare.delete(sk);
    this.spare.set(sk, t.mesh.geometry);
    while (this.spare.size > SPARE_TILES) {
      const [oldest, g] = this.spare.entries().next().value!;
      this.spare.delete(oldest);
      releaseGeometry(g);
    }
  }

  /** Tell the far ground which of a tile's chunks a built tile covers now (after it was added or removed). */
  private coverTile(t: Tile): void {
    const far = this.far;
    if (!far) return;
    for (let j = 0; j < t.span; j++)
      for (let i = 0; i < t.span; i++)
        far.cover(t.cx + i, t.cz + j, !!this.coveringTile(t.cx + i, t.cz + j));
  }

  dispose(): void {
    this.plants?.dispose();
    if (this.far) {
      this.group.remove(this.far.mesh);
      this.far.dispose();
      this.far = undefined;
    }
    for (const t of this.tiles.values()) {
      this.group.remove(t.mesh);
      releaseGeometry(t.mesh.geometry);
    }
    for (const g of this.spare.values()) releaseGeometry(g);
    this.spare.clear();
    this.tiles.clear();
    this.job = this.cutJob = null;
  }
}

/**
 * Samples round a coarse vertex (`TerrainGrid.openRoads`), in half vertex steps: the ring half a step out, a full step
 * out along the axes and just past it, and the triangles' diagonal. On a half-step grid, so neighbouring vertices share
 * them (each point sampled once a tile).
 */
const AROUND: [number, number][] = [];
for (let b = -2; b <= 2; b++)
  for (let a = -2; a <= 2; a++) {
    const r2 = a * a + b * b;
    if (r2 > 0 && (r2 <= 5 || (r2 === 8 && a === b))) AROUND.push([a, b]);
  }

/** A sample this much lower per metre than a coarse vertex is a cut, a wall's foot or a trench (`openRoads`). */
const OPEN_DROP = 0.35;

/**
 * Generator samples on a regular grid: `nx` x `nz` vertices `d` m apart from
 * (x0, z0), plus a 1-sample border for normals. Rows can be filled in slices
 * (time-sliced builds): height rows first, then the vertex rows they cover.
 */
export class TerrainGrid {
  /** Row length of the bordered height grid. */
  private m: number;
  private hs: Float32Array;
  private rd: Float32Array;
  private rh: Float32Array;
  private sp = [0, 0, 0, 0];
  /** `openRoads`: heights on the half-step grid (NaN = not sampled yet) and whether a way's footprint holds each point (-1 = not asked). */
  private half?: { w: number; h: Float32Array; occ: Int8Array };

  constructor(
    private gen: TerrainGenerator,
    readonly x0: number,
    readonly z0: number,
    readonly d: number,
    readonly nx: number,
    readonly nz: number,
    /** Vertex intervals per chunk side: a merged tile filters crests at its inner chunk edges as each chunk would. */
    readonly chunkStep = nx - 1,
    /** A road network map's drawn terrain tiles: each vertex at the lowest ground around it (`vertices`). */
    readonly openRoads = false,
  ) {
    this.m = nx + 2;
    const size = this.m * (nz + 2);
    this.hs = new Float32Array(size);
    this.rd = new Float32Array(size);
    this.rh = new Float32Array(size);
  }

  /** Sample bordered height rows [j0, j1) (0 .. nz + 2). */
  heights(j0: number, j1: number): void {
    const { gen, m, d, hs, rd, rh } = this;
    for (let j = j0; j < j1; j++) {
      for (let i = 0; i < m; i++) {
        const k = j * m + i;
        hs[k] = gen.meshHeight(this.x0 + (i - 1) * d, this.z0 + (j - 1) * d);
        const q = gen.lastRoad;
        rd[k] = q.found ? q.distance : Infinity;
        rh[k] = q.halfWidth;
      }
    }
  }

  /** The half-step grid `openRoads` samples on: over the bordered height grid, its even points those of `hs` (filled as the rows come). */
  private halfGrid(): { w: number; h: Float32Array; occ: Int8Array } {
    const w = 2 * (this.nx + 1) + 1;
    const n = w * (2 * (this.nz + 1) + 1);
    return {
      w,
      h: new Float32Array(n).fill(NaN),
      occ: new Int8Array(n).fill(-1),
    };
  }

  /**
   * Vertex rows [j0, j1) (0 .. nz): position relative to (x0, z0), normal and
   * splat. Needs height rows j0 .. j1 + 1.
   */
  vertices(
    j0: number,
    j1: number,
    pos: Float32Array,
    nor: Float32Array,
    spl: Uint8Array,
  ): void {
    const { gen, m, d, hs, rd, rh, sp, nx } = this;
    for (let j = j0; j < j1; j++) {
      for (let i = 0; i < nx; i++) {
        const v = j * nx + i;
        const k = (j + 1) * m + (i + 1);
        pos[v * 3] = i * d;
        // (the same one-cell crest filter as the 1 m heightfield, at this LOD's spacing: `nycGround` maps only)
        // (the two-cell test along x only: the rows two out may not be sampled yet; none at a chunk's side edges)
        const ex = i % this.chunkStep === 0 || i === nx - 1;
        pos[v * 3 + 1] = !gen.nycGround
          ? hs[k]
          : deRidge(
              hs[k],
              ex ? NaN : hs[k - 2],
              hs[k - 1],
              hs[k + 1],
              ex ? NaN : hs[k + 2],
              NaN,
              hs[k - m],
              hs[k + m],
              NaN,
            );
        // (none where no way reaches: the land there is natural - most of a far tile's vertices)
        if (
          this.openRoads &&
          gen.net &&
          !gen.netField?.quiet(
            this.x0 + i * d - d,
            this.z0 + j * d - d,
            this.x0 + i * d + d,
            this.z0 + j * d + d,
          )
        ) {
          // the lowest ground round each vertex (as the 1 m heightfield's crest opening, heightfield.ts): a road sunk
          // between two coarse samples stays open, and a strip under 3 m wide between two trenches is no row of cones
          // over the lanes - every coarse tile, the terrain worker's too. Out to a full step (and the triangles'
          // diagonal): a vertex in a wall or a cut's bank stood up to 3 m over the lane next to it, a slope across the
          // whole cell (cones along the walls at 270 km/h, 4 630 / 6 815 m, the Queens Blvd hall). Only samples on a
          // way's footprint or a drop steeper than OPEN_DROP count, so open hillsides keep their height.
          let h = pos[v * 3 + 1];
          const h0 = h;
          const field = gen.netField;
          const half = (this.half ??= this.halfGrid());
          // (the vertex on the half grid: 2 half steps a vertex, the grid starting one vertex out)
          const hx = 2 * (i + 1);
          const hz = 2 * (j + 1);
          for (const [a, b] of AROUND) {
            const q = (hz + b) * half.w + hx + a;
            // (a vertex of the bordered grid: its height row is in)
            const even = (a & 1) === 0 && (b & 1) === 0;
            let y = even ? hs[((hz + b) / 2) * m + (hx + a) / 2] : half.h[q];
            const sx = this.x0 + ((hx + a) / 2 - 1) * d;
            const sz = this.z0 + ((hz + b) / 2 - 1) * d;
            if (Number.isNaN(y)) y = half.h[q] = gen.meshHeight(sx, sz);
            if (y >= h) continue;
            const r = (d / 2) * Math.hypot(a, b);
            if (h0 - y <= OPEN_DROP * r) {
              if (half.occ[q] < 0)
                half.occ[q] = field?.occupied(sx, sz, 0.5) ? 1 : 0;
              if (!half.occ[q]) continue;
            }
            h = y;
          }
          pos[v * 3 + 1] = h;
        }
        pos[v * 3 + 2] = j * d;
        const dx = hs[k - 1] - hs[k + 1];
        const dz = hs[k - m] - hs[k + m];
        const len = Math.hypot(dx, 2 * d, dz);
        nor[v * 3] = dx / len;
        nor[v * 3 + 1] = (2 * d) / len;
        nor[v * 3 + 2] = dz / len;
        gen.splat(
          this.x0 + i * d,
          this.z0 + j * d,
          1 - (2 * d) / len,
          rd[k],
          rh[k],
          sp,
          // Dirt tracks at least ~a vertex step wide, so they stay lines on coarse tiles (not dots).
          d * 0.75,
        );
        for (let q = 0; q < 4; q++) spl[v * 4 + q] = Math.round(sp[q] * 255);
      }
    }
  }
}

/** Dispose a chunk geometry without freeing the shared index buffer. */
function releaseGeometry(g: BufferGeometry): void {
  g.setIndex(null);
  g.dispose();
}

/** `spare` key: tile + LOD. */
function spareKey(t: {
  cx: number;
  cz: number;
  span: number;
  lod: number;
}): string {
  return `${key(t.cx, t.cz, t.span)}:${t.lod}`;
}

function key(cx: number, cz: number, span: number): number {
  return ((cx + 32768) * 65536 + (cz + 32768)) * 16 + span;
}
