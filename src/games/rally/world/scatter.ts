import { Vector3 } from 'three';
import { Noise2D, smoothstep } from '../../../shared/noise';
import { hash3, hashString, Rng } from '../../../shared/rng';
import { getAssetMeta } from '../assets/catalog';
import type {
  Country,
  MapDef,
  RealTreesDef,
  RoadsideRule,
  ScatterRule,
} from '../maps/shared/types';
import type { StaticCollider } from '../physics/types';
import {
  bareTwin,
  isTreeType,
  placeTree,
  treeColliders,
  type TreePose,
} from '../trees/placement';
import { speciesOfType, variantCount } from '../trees/species';
import {
  plantHeight,
  plantKind,
  type PlantKind,
  shaderGrass,
} from './shader-grass';
import { mix32 } from '../trees/math';
import { FIRST_HEIGHTS } from '../trees/first-heights';
import { variantFoliage, variantInfo } from '../trees/variants';
import {
  packObjects,
  unpackObjects,
  type GenCache,
  type PackedObjects,
} from './gen-cache';
import type { TerrainSampler } from './heightfield';
import { newLakeQuery, type Lakes } from './lakes';
import { newPathQuery, type Landcover, type PathNetwork } from './real-data';
import { newRoadQuery, type Road, type RoadQuery } from './road';
import { PEOPLE_ASSETS } from './corner-fans';
import { fanVariant, settleLowFan } from './fan-variants';
import { outcropRow } from './outcrops';
import { splitRuns, tapeRun } from './tape';
import { inPolygon } from './v2/alignment';

/** Noise level above which the carpet has a bald spot (~9 % of the ground, patches ~5 m across). */
const BALD_THRESHOLD = 0.45;
/** Ground that short dry grass covers with tufts: for a plant per m2, and at most (`plantAt`). */
const LOW_COVER = 2.5;
const LOW_MOST = 0.35;
/** The grass assets the carpet placement applies to (not the wheat, which shares `nearBoost`). */
const CARPET_GRASS = new Set([
  'grass_tuft',
  'dry_grass',
  'tall_grass',
  'spring_grass',
]);
/** The R2 sequence's steps (1 / plastic number, 1 / plastic number squared). */
const R2_A = 0.7548776662466927;
const R2_B = 0.5698402909980532;
/** Real-world map data the scatter respects (land cover classes, other roads, canals). */
export interface ScatterContext {
  landcover?: Landcover;
  /** Thin the deep woods (`ScatterRule.deep`): the stage only; free drive keeps every tree (still marked `deep`). */
  thinDeep?: boolean;
  paths?: PathNetwork;
  channels?: PathNetwork;
  lakes?: Lakes;
  /** Stage id: placed trees are posed by a hash of it and their placement index (trees/placement.ts). */
  stageId?: string;
  /** `MapDef.treeSetback`: the verge the trees keep clear along the stage road. */
  treeSetback?: MapDef['treeSetback'];
  /** `MapDef.openGround`: outlines no tree, bush or rock grows on. */
  openGround?: MapDef['openGround'];
  /** `MapDef.treeCrownClear`: how far a roadside tree's crown may reach over the stage road's edge. */
  treeCrownClear?: MapDef['treeCrownClear'];
  /** `MapDef.treeCrownHigh`: how far a roadside tree's higher leaves may reach over the stage road's edge. */
  treeCrownHigh?: MapDef['treeCrownHigh'];
  /** `MapDef.heroTrees`: pack models standing in for generated trees near the stage road. */
  heroTrees?: MapDef['heroTrees'];
  /** `MapDef.grassCover`: thinner detail grass with more bare ground. */
  grassCover?: MapDef['grassCover'];
  /**
   * No instance here (v2: on or under a deck), tested after placement: the others keep the draws, placement indices
   * and so the poses and sizes they had without it.
   */
  dropAt?: (x: number, z: number) => boolean;
  /** (x, z) lies on a street's asphalt (v2): a real tree there steps back to its kerb (`offRoadway`). */
  roadwayAt?: (x: number, z: number) => boolean;
  /** The crop standing at a point (rules with `crop`; world/terrain-gen.ts `cropAt`). */
  cropAt?: (x: number, z: number) => string | undefined;
  /** In a dug garden bed (`terrain.tilled`): only rows (`rows`) are planted there. */
  tilledAt?: (x: number, z: number) => boolean;
  /** Direction of the field strips (rad, `landcover.fields.angle`): `rows.fields` rules run along it. */
  fieldAngle?: number;
  /** Distance to the edge of the field parcel at a point (rules with `fieldEdge`; world/terrain-gen.ts `fieldEdgeAt`). */
  fieldEdgeAt?: (x: number, z: number) => number | undefined;
  /**
   * 0..1: how much (x, z) lies on a rock cut of the stage road (`RoadDef.rockCuts`: its face or the bank above it), `q` =
   * the stage road there. Nothing roots on a cut, and no tree stands where its crown would hang over the face (`crown`:
   * the point under a crown - only rock counts there: crowns on the rim of an earth cut lean out over it).
   */
  cutAt?: (x: number, z: number, q: RoadQuery, crown?: boolean) => number;
  /**
   * The stage-road guard rail `along` m on `side` (+1 left): its distance past the road edge (m), -1 where none. Trees
   * and shrubs keep RAIL_CLEAR beyond it, so no crown grows through the beam.
   */
  railAt?: (along: number, side: number) => number;
  /** Bank line height of a ditch (`terrain.ditches`) channel at `along` m; undefined for any other channel. */
  ditchBank?: (channel: number, along: number) => number | undefined;
}

/** How far past a guard rail a tree or shrub stands (m): about a shrub's crown radius. */
const RAIL_CLEAR = 1.8;

/** `offRoadway`: how far a real tree steps off a street's asphalt, and how far in from the kerb it then stands (m). */
const ROADWAY_STEP = 8;
const KERB_BACK = 0.6;
/** Rock cuts (`ScatterContext.cutAt`) lie within this distance of the stage road's edge (m): no look-up beyond. */
const CUT_REACH = 24;
/** A tree's crown may reach this far (m) over the land toward the road before it counts as over a rock cut below it. */
const CUT_CROWN = 3.5;

/** `MapDef.treeCrownClear`: leaves lower than this above the road (m) count as low, and a tree tries this many other poses. */
const LOW_CLEAR = 4;
const REPOSE_TRIES = 8;
/** The first pose number of the trees `RealTreesDef.surveyed` adds, and the sizes a surveyed type may take. */
const SURVEYED_POSES = 0x100000;
const SURVEYED_SCALE: [number, number] = [0.25, 2.5];
/** `RealTreesDef.crownClear`: the furthest a real tree steps back from the stage road (m). */
const CROWN_STEP = 4;

/** Distance from the road edge (m) the trees keep clear at `along`: the largest of the setbacks there, eased at their ends. */
export function setbackAt(
  setbacks: NonNullable<MapDef['treeSetback']>,
  along: number,
): number {
  let best = 0;
  for (const s of setbacks) {
    if (along < s.from || along > s.to) continue;
    const fade = s.fade ?? 30;
    const k = Math.min(1, (along - s.from) / fade, (s.to - along) / fade);
    best = Math.max(best, s.dist * Math.max(0, k));
  }
  return best;
}

/**
 * Adds a lean of `rad` toward world direction (dx, dz) to an instance's tilt (Euler YXZ: the tilt is in the instance's
 * own frame, so it is turned back by the yaw; set the yaw first).
 */
export function addLean(
  inst: ScatterInstance,
  dx: number,
  dz: number,
  rad: number,
): void {
  const c = Math.cos(inst.rotY);
  const s = Math.sin(inst.rotY);
  const lx = (dx * c - dz * s) * rad;
  const lz = (dx * s + dz * c) * rad;
  inst.tiltX += lz;
  inst.tiltZ -= lx;
}

/** A `canopy` rule's share of its density (0-1) where the real canopy covers `share` of the ground. */
export function canopyKeep(
  c: NonNullable<ScatterRule['canopy']>,
  share: number,
): number {
  if (c.open)
    return share <= c.min
      ? 1
      : Math.max(0, (c.full - share) / (c.full - c.min));
  return share < c.min ? 0 : Math.min(1, share / c.full);
}

/** A `canopy` rule's size factor where the stand is `stand` m tall (0 = no canopy there: unchanged). */
export function canopySize(
  c: NonNullable<ScatterRule['canopy']>,
  stand: number,
): number {
  return c.height && stand > 0
    ? Math.min(1.4, Math.max(0.7, stand / c.height))
    : 1;
}

/**
 * Beyond the road query's reach (`Road.influence`, ~35 m) the distance to the stage road's edge comes from a coarse
 * field: nodes FAR_CELL m apart out to FAR_REACH m, bilinear between (a few metres off at most); further = Infinity.
 * So a rule's `minRoadDist` / `maxRoadDist` past the query's reach (Vodno's wood bands) mean what they say.
 */
const FAR_CELL = 12;
/** A `minRoadDist` under this is always met beyond the road query's reach (no field look-up). */
const FAR_FLOOR = 30;
const FAR_REACH = 260;

/** Generated chunks the `recent` ring remembers (a consumer further behind rescans). */
const RECENT = 256;

/** Cell of the real trees' density grid (m): `treeRulesAt` reports them as a density per cell. */
const REAL_CELL = 48;

/** A tree type's mean height at map scale 1 (its species' mean size; variant 0), cached. */
const typeHeights = new Map<string, number>();
function typeHeight(asset: string): number {
  let h = typeHeights.get(asset);
  if (h === undefined) {
    const def = speciesOfType(asset);
    const first = FIRST_HEIGHTS[def.name] ?? variantInfo(def.name, 0).height;
    h = (first * (def.scale[0] + def.scale[1])) / 2;
    typeHeights.set(asset, h);
  }
  return h;
}

/** Variant count / solidity of a placed asset id: a catalog asset or a tree type (trees/species.ts). */
function assetVariants(asset: string): number {
  return isTreeType(asset)
    ? variantCount(speciesOfType(asset))
    : getAssetMeta(asset).variants;
}

/** (x, z) inside one of the polygons (flat x, z pairs; even-odd ray cast). */
function isWithin(polys: number[][], x: number, z: number): boolean {
  return polys.some((p) => {
    let inside = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
      if (
        p[i + 1] > z !== p[j + 1] > z &&
        x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]
      )
        inside = !inside;
    return inside;
  });
}

/** The box of one of the polygons reaches the square of side `s` at (x0, z0). */
function reaches(
  polys: number[][],
  x0: number,
  z0: number,
  s: number,
): boolean {
  return polys.some((p) => {
    const xs = p.filter((_, i) => i % 2 === 0);
    const zs = p.filter((_, i) => i % 2 === 1);
    return (
      Math.min(...xs) <= x0 + s &&
      Math.max(...xs) >= x0 &&
      Math.min(...zs) <= z0 + s &&
      Math.max(...zs) >= z0
    );
  });
}

function assetSolid(asset: string): boolean {
  return isTreeType(asset)
    ? variantInfo(speciesOfType(asset).name, 0).capsules.length > 0
    : !!getAssetMeta(asset).colliders?.length;
}

/**
 * Deterministic placement of assets. Two sources:
 *  - per-chunk procedural scatter (trees, rocks, grass) generated lazily
 *  - road-side / hand-placed props, generated once and bucketed into chunks
 *
 * Instances only hold numbers; rendering (InstanceStreamer) maps them to
 * shared instanced meshes, physics reads their colliders.
 */
export interface ScatterInstance {
  asset: string;
  variant: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  /** Small random tilt (rad) or ground-aligned tilt. */
  tiltX: number;
  tiltZ: number;
  /** A tree type: its species and hashed pose (variant / rotY / scale are set from the same hash). */
  tree?: TreePose;
  /** A placed tree's own number (`PropPlacement.treeNumber`). */
  treeNumber?: number;
  /** Optional per-axis scale on top of `scale` (buildings: footprint width / height / depth). */
  sx?: number;
  sy?: number;
  sz?: number;
  /** Drawn only within this distance (m) of the camera (a service lot far from the start: `ServiceLot.showWithin`). */
  showWithin?: number;
  /** Detail: within its asset's `nearRoad` of a road, so drawn with the near LOD (catalog `nearRoad`). */
  near?: boolean;
  /** Colour multiplier (r, g, b) from the rule (`ScatterRule.tint`): a plant in a map's own colour. */
  tint?: [number, number, number];
  /** Detail: the extra grass near the roads (catalog `nearBoost`), thinned by the quality preset. */
  extra?: boolean;
  /** A tree kept in thinned deep woods (`ScatterRule.deep`): it counts this many trees in the canopy maps. */
  weight?: number;
  /** In the deep woods (`ScatterRule.deep`): behind the first rows on every open side, so drawn as an impostor. */
  deep?: boolean;
  /**
   * The instance streamer's cached draw data (`InstanceStreamer.dataOf`). A field, not a WeakMap: a WeakMap holding
   * every streamed instance (300k+) made 30-50 ms GC pauses while driving.
   */
  streamed?: unknown;
  /** A breakable drawn by its own mesh, not an asset of the catalog (a split board): its hit test (breakables.ts). */
  hit?: { r: number; h: number; pivot?: number; slow?: number };
}

export interface ScatterChunk {
  instances: ScatterInstance[];
  readonly colliders: StaticCollider[];
  /** Instances of breakable assets (catalog `breakable`), knocked over by the car (breakables.ts). */
  breakables: ScatterInstance[];
}

/**
 * A generated chunk. Its solid shapes are made when they are first asked for (round the car, along the road for a
 * replay's cameras): a forest stage's trees have a million, which the browser would walk at every major garbage collection.
 */
class Chunk implements ScatterChunk {
  private solid?: StaticCollider[];
  constructor(
    readonly instances: ScatterInstance[],
    readonly breakables: ScatterInstance[],
    private readonly fixed: StaticCollider[],
  ) {}

  get colliders(): StaticCollider[] {
    return (this.solid ??= [
      ...this.instances.flatMap(collidersOf),
      ...this.fixed,
    ]);
  }
}

/**
 * Detail assets drawn no further than this (m, last LOD) are generated per chunk only near the camera (`nearDetail`):
 * dense short-range plants (corn rows) would otherwise be built for every grass chunk out to the grass range.
 */
export const NEAR_DETAIL_MAX = 40;

/**
 * The GPU draws the grass (engine/gpu/grass.ts): its detail assets are not scattered; the GPU places them from
 * `ScatterField.grassAt`. Set before the world is built.
 */
let gpuGrass = false;
export function setGpuGrass(on: boolean): void {
  gpuGrass = on;
}
const GPU_GRASS_ASSETS = new Set([
  'grass_tuft',
  'dry_grass',
  'spring_grass',
  'tall_grass',
]);

/** Is the road point `q` on one of the stretches the rule keeps to (`along`; a rule without: yes)? */
const besideRoad = (rule: ScatterRule, q: RoadQuery): boolean =>
  !rule.along ||
  (q.found &&
    rule.along.some(
      ([a, b, side]) =>
        q.along >= a &&
        q.along <= b &&
        (side === undefined || side === (q.lateral >= 0 ? 1 : -1)),
    ));

/** The GPU grass: short straw, knee-high seeding straw, green tufts. */
type GrassSort = 'dry' | 'tall' | 'green';
const sortOf = (asset: string): GrassSort =>
  asset === 'dry_grass' ? 'dry' : asset === 'tall_grass' ? 'tall' : 'green';
/** In the order `GrassSpot.looks` holds them. */
export const SORTS = ['green', 'dry', 'tall'] as const;

/** What grows at a spot (`grassAt`): plants per m², the share of straw and of tall straw in it, metres clear of the nearest road edge. */
export interface GrassSpot {
  density: number;
  dry: number;
  tall: number;
  clearance: number;
  /** Tint (rgb) and size of the green grass, the short and the tall straw there (`SORTS`; size 0 = none grows). */
  looks: Float32Array;
}
export const newGrassSpot = (): GrassSpot => ({
  density: 0,
  dry: 0,
  tall: 0,
  clearance: 0,
  looks: new Float32Array(4 * SORTS.length),
});

/** `cropDepth` says no more than this (m); the weedy strip round a parcel (`cropAt`'s margin). */
const CROP_FAR = 12;
const CROP_MARGIN = 0.8;

/** Boosted grass (catalog `nearBoost`) is denser this close to a road edge (m). */
export const NEAR_BOOST_ROAD = 20;

/**
 * `ScatterField.generateSteps` yields once it has worked SLICE_MS since its last yield (checked every SLICE_CHECK
 * candidates): a candidate's cost differs a hundredfold between maps (a v2 field query, landmark footprints), so a count
 * alone let one step of a chunk run past the frame's budget.
 */
const SLICE_MS = 1;
const SLICE_CHECK = 16;

/** Runs a generator to its end and returns its result. */
function drain<T>(g: Generator<void, T>): T {
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}

const reachOf = (asset: string) => {
  const lods = getAssetMeta(asset).lods;
  return lods[lods.length - 1].maxDistance;
};

export class ScatterField {
  private chunks = new Map<number, ScatterChunk>();
  /** The load's disk cache of generated chunks (world/gen-cache.ts); unset: always generated. */
  cache?: GenCache;
  /** Chunks a worker has placed (world/placed-chunks.ts). */
  placed?: { take(cx: number, cz: number): PackedObjects | undefined };
  /**
   * Chunks generated so far (`chunk`) and the last RECENT of them as [cx, cz] pairs in a ring (slot = count % RECENT):
   * a consumer reads what is new since its own count instead of polling `cachedChunk` over every key it waits for.
   */
  generated = 0;
  /**
   * Totals since the start, for a benchmark harness (`__rally.world.scatter.stats`): chunks and detail chunks
   * generated (cache hits not counted) and the ms of work in them, yields left out.
   */
  readonly stats = { chunks: 0, details: 0, ms: 0 };
  readonly recent = new Int32Array(RECENT * 2);
  private details = new Map<number, ScatterInstance[]>();
  private nearDetails = new Map<number, ScatterInstance[]>();
  private fixed = new Map<number, ScatterInstance[]>();
  /** Colliders of things that are drawn elsewhere (mesh buildings), registered in every chunk they overlap. */
  private fixedColliders = new Map<number, StaticCollider[]>();
  private maskNoise: Noise2D;
  private rules: ScatterRule[];
  /** Some rule marks its deep woods (`ScatterRule.deep`): the trees know whether they stand behind the first rows. */
  get marksDeep(): boolean {
    return (this.deepMarked ??= this.rules.some((r) => r.deep));
  }
  private deepMarked?: boolean;
  private detailRules: ScatterRule[];
  /** The rules drawn by world/shader-plants.ts instead of cards. */
  readonly plantRules: { rule: ScatterRule; kind: PlantKind }[] = [];
  /** The share of the grass kept and its bald spots (`MapDef.grassCover`), for the grass this page draws. */
  private readonly thinning: { density?: number; bald?: number };
  private nearRules: ScatterRule[];
  /** The rules of the standing crops (`cropDepth`). */
  readonly cropRules: ScatterRule[];
  private q = newRoadQuery();
  /** The grass rules the GPU draws instead (`setGpuGrass`); `notHere`: they and their boosts, never placed. */
  private grassRules: ScatterRule[] = [];
  private notHere = new Set<ScatterRule>();

  /** Most of the green grass is the fresh spring sheet (not the olive summer / autumn one). */
  springGrass(): boolean {
    const much = (asset: string) =>
      this.grassRules.reduce(
        (n, r) => n + (r.asset === asset ? r.density : 0),
        0,
      );
    return much('spring_grass') > much('grass_tuft');
  }

  /** The cover of a spot for the GPU grass: the rules' densities. */
  grassAt(x: number, z: number, steep: number, out: GrassSpot): void {
    out.density = out.dry = out.tall = out.clearance = 0;
    const { looks } = out;
    looks.fill(0);
    if (!this.inBounds(x, z) || this.excluded(x, z)) return;
    const zone = this.ctx.landcover?.zoneAt(x, z) ?? -1;
    if (this.ctx.landcover && zone < 0) return;
    const q = this.road.query(x, z, this.q);
    const clear = q.found ? q.distance - q.halfWidth : 30;
    out.clearance = Math.min(30, Math.max(0, clear));
    if (clear < 0.4 || this.nearPath(x, z, 0.4)) {
      out.clearance = 0;
      return;
    }
    // (the carpet's bald spots and the map's own thinning, as the scattered grass has them)
    if (this.baldAt(x, z)) return;
    const thin = this.thinning.density ?? 1;
    let green = 0;
    let dry = 0;
    let tall = 0;
    // (only ground-aligned rules grow there)
    const onCut = this.onCut(x, z, q, clear);
    for (const r of this.grassRules) {
      if (onCut && !r.alignToGround) continue;
      const mask = this.coverMasks.get(r);
      if (mask && !mask[zone]) continue;
      // (the scatter's own filters; `steep` = 1 - the ground normal's y)
      if (r.maxSlope !== undefined && steep > r.maxSlope) continue;
      if (r.minSlope !== undefined && steep < r.minSlope) continue;
      if (r.crop && this.ctx.cropAt?.(x, z) !== r.crop) continue;
      if (r.fieldEdge) {
        const e = this.ctx.fieldEdgeAt?.(x, z);
        if (e === undefined || e < r.fieldEdge[0] || e > r.fieldEdge[1])
          continue;
      }
      if (!besideRoad(r, q)) continue;
      if (clear > (r.maxRoadDist ?? Infinity)) continue;
      if (clear < (r.minRoadDist ?? 0)) continue;
      // (patchy rules: the scatter's noise, its offset a rule's place among its kind)
      if (r.mask) {
        const g = r.mask.group;
        const m = this.maskNoise.fbm(
          x / r.mask.scale +
            (g === undefined ? this.placeOf(r) * 3.1 : 517 + g * 7.3),
          z / r.mask.scale,
          3,
        );
        if (r.mask.invert ? m > r.mask.threshold : m < r.mask.threshold)
          continue;
      }
      const canopy = r.canopy && this.ctx.landcover?.canopy;
      const keep = canopy
        ? Math.min(1, canopyKeep(r.canopy!, canopy.cover.at(x, z)))
        : 1;
      const d = (r.density / 1000) * thin * Math.max(0, keep);
      out.density += d;
      const sort = sortOf(r.asset);
      if (sort === 'green') green += d;
      else dry += d;
      if (sort === 'tall') tall += d;
      const at = SORTS.indexOf(sort) * 4;
      for (let i = 0; i < 3; i++) looks[at + i] += (r.tint?.[i] ?? 1) * d;
      looks[at + 3] += ((r.scale[0] + r.scale[1]) / 2) * d;
    }
    [green, dry - tall, tall].forEach((n, k) => {
      if (n > 0) for (let i = 0; i < 4; i++) looks[k * 4 + i] /= n;
      else looks.fill(0, k * 4, k * 4 + 4);
    });
    out.dry = out.density > 0 ? dry / out.density : 0;
    out.tall = dry > 0 ? tall / dry : 0;
  }
  /** Metres inside a standing crop (`landcover.fields.crops` with a rule to grow it), below 0 outside, within CROP_FAR. */
  cropDepth(x: number, z: number): number {
    const out = -CROP_FAR;
    if (!this.cropRules.length || !this.inBounds(x, z)) return out;
    const edge = this.ctx.fieldEdgeAt?.(x, z);
    if (edge === undefined || this.excluded(x, z) || this.nearPath(x, z, 0.4))
      return out;
    const crop = this.ctx.cropAt?.(x, z);
    let road = Infinity;
    for (const r of this.cropRules)
      if (r.crop === crop) road = Math.min(road, r.minRoadDist ?? 0);
    if (road === Infinity) return Math.max(out, -edge - CROP_MARGIN);
    const q = this.road.query(x, z, this.q);
    const clear = q.found ? q.distance - q.halfWidth - road : CROP_FAR;
    return Math.max(out, Math.min(edge - CROP_MARGIN, clear, CROP_FAR));
  }
  /** A spot nothing else grows on, open to `r`: its own gap to the road is smaller. */
  private nearer(r: ScatterRule, x: number, z: number): boolean {
    return r.roadGap !== undefined && !this.excluded(x, z, r.roadGap);
  }

  private placeOf(r: ScatterRule): number {
    const at = this.detailRules.indexOf(r);
    return at < 0 ? this.nearRules.indexOf(r) : at;
  }

  private pq = newPathQuery();
  private n = new Vector3();
  /** Per rule: zone -> allowed (rules with `cover`). */
  private coverMasks = new Map<ScatterRule, Uint8Array>();
  /** The extra rules of boosted grass (catalog `nearBoost`). */
  private extraRules = new WeakSet<ScatterRule>();
  /** Placement index of the next hand-placed / road-side tree. */
  private fixedTrees = 0;
  /** The real trees (`addRealTrees`) per REAL_CELL cell: asset -> [count, scale sum]. */
  private realCells = new Map<number, Map<string, [number, number]>>();

  constructor(
    private hf: TerrainSampler,
    private road: Road,
    private seed: number,
    scatter: ScatterRule[],
    private inBounds: (x: number, z: number) => boolean,
    private excluded: (x: number, z: number, roadGap?: number) => boolean,
    /** Sampler for the dense detail layer (near the camera): the cached heightfield. */
    private near: TerrainSampler = hf,
    private ctx: ScatterContext = {},
  ) {
    this.maskNoise = new Noise2D(seed + 7);
    this.rules = scatter.filter((r) => !r.detail);
    // Grass with a `nearBoost` is placed that much denser within NEAR_BOOST_ROAD of the roads (fixed, so nothing
    // thins or fills in as the car drives on); the streamer keeps the quality preset's share of the extra.
    // (channel rules stay scattered: the ditches' own growth; so does what creeps over a road's edge, a strip far narrower
    // than the GPU's map of what grows)
    const onGpu = (r: ScatterRule) =>
      gpuGrass &&
      !!r.detail &&
      GPU_GRASS_ASSETS.has(r.asset) &&
      !r.channelDist &&
      r.roadGap === undefined;
    this.grassRules = scatter.filter(onGpu);
    this.cropRules = scatter.filter((r) => r.crop && plantKind(r) === 'crop');
    const detail = scatter
      .filter((r) => r.detail)
      .flatMap((r) => {
        const boost = getAssetMeta(r.asset).nearBoost ?? 1;
        if (boost === 1) return [r];
        const extra = {
          ...r,
          density: r.density * (boost - 1),
          maxRoadDist: Math.min(r.maxRoadDist ?? Infinity, NEAR_BOOST_ROAD),
        };
        this.extraRules.add(extra);
        if (onGpu(r)) this.notHere.add(extra);
        return [r, extra];
      });
    this.detailRules = detail.filter((r) => reachOf(r.asset) > NEAR_DETAIL_MAX);
    this.nearRules = detail.filter((r) => reachOf(r.asset) <= NEAR_DETAIL_MAX);
    for (const rule of scatter) {
      const kind = plantKind(rule);
      if (kind) this.plantRules.push({ rule, kind });
    }
    for (const rule of this.grassRules)
      if (rule.asset === 'dry_grass' && !plantKind(rule))
        this.plantRules.push({ rule, kind: 'low' });
    const shaded = shaderGrass();
    this.thinning = (!shaded && ctx.grassCover?.cards) || ctx.grassCover || {};
    // (they keep their place among the rules: the others' plants and every patch stand where they do without a GPU)
    for (const r of this.grassRules) this.notHere.add(r);
    // (shader grass: the ground draws the turf, world/shader-plants.ts the tall plants, no cards)
    // (but for what creeps over a road's edge: a strip narrower than either knows)
    for (const r of [...this.detailRules, ...this.nearRules])
      if (
        shaded && r.roadGap === undefined
          ? CARPET_GRASS.has(r.asset) || plantKind(r)
          : r.stand
      )
        this.notHere.add(r);
    if (ctx.landcover)
      for (const r of [...scatter, ...detail, ...this.grassRules])
        if (r.cover) this.coverMasks.set(r, ctx.landcover.zoneMask(r.cover));
  }

  /** On a rock cut's face, `clear` m from the stage road's edge (`q` = the road there): the scatter's own test. */
  private onCut(x: number, z: number, q: RoadQuery, clear: number): boolean {
    const { cutAt } = this.ctx;
    return !!cutAt && q.found && clear < CUT_REACH && cutAt(x, z, q) > 0.3;
  }

  /**
   * What the shader plants' rules grow at (x, z), by the tests the scattered cards take: `out` = the cover (0..1) of tall
   * grass, crop and reeds, and the tall grass's height / 2 m.
   */
  plantAt(
    x: number,
    z: number,
    out: Float32Array,
    steep?: (x: number, z: number) => number,
  ): void {
    out.fill(0);
    const lc = this.ctx.landcover;
    const zone = lc ? lc.zoneAt(x, z) : -1;
    let rd = -1;
    let slope = -1;
    let crop: string | null | undefined;
    let tall = 0;
    let height = 0;
    let stand = 0;
    let reed = 0;
    let low = 0;
    let lowHeight = 0;
    for (let i = 0; i < this.plantRules.length; i++) {
      const { rule, kind } = this.plantRules[i];
      const mask = this.coverMasks.get(rule);
      if (mask && lc && (zone < 0 || !mask[zone])) continue;
      if (rule.crop) {
        if (crop === undefined) crop = this.ctx.cropAt?.(x, z) ?? null;
        if (crop !== rule.crop) continue;
      }
      if (rd < 0) {
        const q = this.road.query(x, z, this.q);
        rd = q.found
          ? Math.max(0, q.distance - q.halfWidth)
          : this.farRoadDist(x, z);
      }
      if (rd < (rule.minRoadDist ?? 0) || rd > (rule.maxRoadDist ?? Infinity))
        continue;
      if (!besideRoad(rule, this.q)) continue;
      if (rule.mask) {
        const g = rule.mask.group;
        const m = this.maskNoise.fbm(
          x / rule.mask.scale +
            (g === undefined ? this.placeOf(rule) * 3.1 : 517 + g * 7.3),
          z / rule.mask.scale,
          3,
        );
        if (m > rule.mask.threshold === !!rule.mask.invert) continue;
      }
      if (rule.maxSlope !== undefined) {
        if (slope < 0)
          slope = steep?.(x, z) ?? 1 - this.near.normal(x, z, this.n).y;
        if (slope > rule.maxSlope) continue;
      }
      if (kind === 'crop') {
        out[1] = 1;
        continue;
      }
      // Plants per m2, each covering an area that grows with its scale.
      const s = (rule.scale[0] + rule.scale[1]) / 2;
      const n = (rule.density / 1000) * s * s;
      if (kind === 'reed') {
        reed += n;
        continue;
      }
      if (kind === 'low') {
        low += n;
        lowHeight += n * plantHeight(rule);
        continue;
      }
      const boost =
        rd < NEAR_BOOST_ROAD ? (getAssetMeta(rule.asset).nearBoost ?? 1) : 1;
      // (mown and driven over beside the road, its full height a few metres on)
      const { mown = 0, density = 1 } = this.ctx.grassCover ?? {};
      const grown = mown
        ? smoothstep(0, mown, rd - (rule.minRoadDist ?? 0))
        : 1;
      const w = n * boost * 0.4 * density * (0.6 + 0.4 * grown);
      tall += w;
      height += w * plantHeight(rule) * (0.5 + 0.5 * grown);
      if (rule.stand) stand += w;
    }
    if (tall + reed + low + out[1] <= 0) return;
    if (
      !this.inBounds(x, z) ||
      this.onCut(x, z, this.q, rd) ||
      this.excluded(x, z) ||
      this.ctx.tilledAt?.(x, z) ||
      this.nearPath(x, z, 0.4)
    ) {
      out.fill(0);
      return;
    }
    if (tall > 0) {
      const edge = this.edgeOf(x, z, rd);
      out[3] = (height / tall / 2) * (0.5 + 0.5 * edge);
      // (a stand has no bald spots: only what else grows there does)
      const grows = this.baldAt(x, z) ? stand : tall;
      out[0] = 1 - Math.exp(-grows * (0.45 + 0.55 * edge));
    }
    // Short dry grass stands in tufts a metre or so wide where nothing taller does (on soil the ground draws none).
    const tufts = Math.min(LOW_MOST, 1 - Math.exp(-low * LOW_COVER));
    if (tufts > 0.01 && !out[1] && !this.baldAt(x, z)) {
      const m = this.maskNoise.fbm(x / 1.7 + 211, z / 1.7 - 87, 2);
      const c = 0.5 * smoothstep(0, 0.2, m - (0.56 - 1.25 * tufts));
      if (c > out[0]) {
        out[0] = c;
        out[3] = lowHeight / low / 2;
      }
    }
    out[2] = 1 - Math.exp(-reed);
  }

  /**
   * 0 at the end of the ground with tall grass (`rd` m from the road) .. 1 a few metres in: it gets thin and low towards
   * it, or the cover raster's square cells stand there as clipped hedges.
   */
  private edgeOf(x: number, z: number, rd: number): number {
    const lc = this.ctx.landcover;
    if (!lc) return 1;
    const here = lc.zoneAt(x, z);
    const grows = (zone: number) =>
      this.plantRules.some(({ rule, kind }) => {
        if (kind !== 'tall') return false;
        if (rd < (rule.minRoadDist ?? 0)) return false;
        if (rd > (rule.maxRoadDist ?? Infinity)) return false;
        const mask = this.coverMasks.get(rule);
        return !mask || !!mask[zone];
      });
    let n = 0;
    for (let k = 0; k < 16; k++) {
      const r = k < 8 ? 1.3 : 2.8;
      const a = ((k % 8) + 0.5) * (Math.PI / 4);
      const zone = lc.zoneAt(x + r * Math.cos(a), z + r * Math.sin(a));
      if (zone === here || grows(zone)) n++;
    }
    if (n === 16) return 1;
    // (half of them lie past a straight edge; frayed by half a metre or so)
    const fray = this.maskNoise.fbm(x / 1.7 - 97, z / 1.7 + 41, 2) * 0.4;
    return smoothstep(0, 1, Math.max(0, (n / 16 - 0.5) * 2 + fray));
  }

  /** A bald spot of the grass carpet at (x, z): no grass there. */
  baldAt(x: number, z: number): boolean {
    const level = this.thinning.bald ?? BALD_THRESHOLD;
    return this.maskNoise.fbm(x / 5 + 733, z / 5 - 311, 2) > level;
  }

  get chunkSize(): number {
    return this.hf.chunkSize;
  }

  private alongChunks = new Map<ScatterRule, Set<number>>();
  /** The chunks within reach of an `along` rule's road stretches (undefined: the rule is not tied to the road). */
  private alongChunksOf(rule: ScatterRule): Set<number> | undefined {
    if (!rule.along) return undefined;
    let set = this.alongChunks.get(rule);
    if (!set) {
      set = new Set();
      const cs = this.chunkSize;
      for (const [a, b] of rule.along)
        for (let d = a; ; d = Math.min(b, d + 4)) {
          const p = this.road.at(d);
          const r = p.halfWidth + (rule.maxRoadDist ?? this.road.influence) + 2;
          for (
            let cx = Math.floor((p.x - r) / cs);
            cx <= Math.floor((p.x + r) / cs);
            cx++
          )
            for (
              let cz = Math.floor((p.z - r) / cs);
              cz <= Math.floor((p.z + r) / cs);
              cz++
            )
              set.add(key(cx, cz));
          if (d >= b) break;
        }
      this.alongChunks.set(rule, set);
    }
    return set;
  }

  /** Add a hand-placed / road-side instance (call before streaming starts). */
  /** `onWall`: it stands on a retaining wall's top ground (terrain-gen `wallGround`), not in the cut under it. */
  /** `real`: a tree where it really stands (`addRealTrees`), left out where `ScatterContext.dropAt` says. */
  addFixed(inst: ScatterInstance, onWall = false, real = false): void {
    // No hand-placed tree or shrub on a rock cut's face either.
    if (isTreeType(inst.asset) && this.ctx.cutAt && !onWall) {
      const q = this.road.query(inst.x, inst.z, this.q);
      if (
        q.found &&
        q.distance - q.halfWidth < CUT_REACH &&
        this.ctx.cutAt(inst.x, inst.z, q) > 0.3
      )
        return;
    }
    if (isTreeType(inst.asset))
      this.poseTree(inst, inst.treeNumber ?? 0x40000000 + this.fixedTrees++);
    if (real && this.ctx.dropAt?.(inst.x, inst.z)) return;
    const cs = this.chunkSize;
    const k = key(Math.floor(inst.x / cs), Math.floor(inst.z / cs));
    let list = this.fixed.get(k);
    if (!list) this.fixed.set(k, (list = []));
    list.push(inst);
  }

  /**
   * A real tree's crown top found over a street's asphalt (`ScatterContext.roadwayAt`): its trunk stands on the nearest
   * ground beside it, KERB_BACK in from the kerb, within ROADWAY_STEP m; none there, it stays.
   */
  private offRoadway(x: number, z: number): [number, number] {
    const on = this.ctx.roadwayAt;
    if (!on?.(x, z)) return [x, z];
    for (let d = 0.5; d <= ROADWAY_STEP; d += 0.5)
      for (let k = 0; k < 16; k++) {
        const c = Math.cos((k * Math.PI) / 8);
        const s = Math.sin((k * Math.PI) / 8);
        if (on(x + c * d, z + s * d)) continue;
        const bx = x + c * (d + KERB_BACK);
        const bz = z + s * (d + KERB_BACK);
        if (!on(bx, bz) && !this.excluded(bx, bz)) return [bx, bz];
      }
    return [x, z];
  }

  /**
   * The trees where they really stand (`MapDef.realTrees`): the tree type from the land cover at each, sized to its
   * height; skipped where the scatter grows nothing (bounds, buildings, landmarks, water, the road and path margins, the
   * stage's tree setback). Within `near.dist` of the road a model tree (`near.assets`) stands in for the generated one;
   * the far forest still counts the generated type. Returns how many were placed.
   */
  addRealTrees(def: RealTreesDef): number {
    const lc = this.ctx.landcover;
    const s = def.surveyed;
    const byPlace = (l: number[] = []) => {
      const m = new Map<string, string>();
      for (let i = 0; i + 2 < l.length; i += 3)
        m.set(`${l[i]},${l[i + 1]}`, s!.types[l[i + 2]]);
      return m;
    };
    const named = byPlace(s?.named);
    const woods = byPlace(s?.woods);
    // The surveyed trees `trees` lacks follow it, as x, z, height.
    const t = [...def.trees];
    const addedTypes: string[] = [];
    for (let i = 0; s && i + 3 < s.added.length; i += 4) {
      t.push(s.added[i], s.added[i + 1], s.added[i + 2]);
      addedTypes.push(s.types[s.added[i + 3]]);
    }
    const minPath = def.minPathDist ?? 1.5;
    const tiltM = ((def.tilt ?? 0) * Math.PI) / 180;
    let placed = 0;
    let poses: number | undefined = def.ownPoses ? this.fixedTrees : undefined;
    for (let i = 0; i + 2 < t.length; i += 3) {
      const added = addedTypes[(i - def.trees.length) / 3];
      // (their pose numbers apart: the trees placed after keep theirs)
      if (i === def.trees.length) {
        poses ??= this.fixedTrees;
        this.fixedTrees = SURVEYED_POSES;
      }
      const at = `${t[i]},${t[i + 1]}`;
      const known = added ?? named.get(at);
      const species = known ?? woods.get(at);
      for (const p of def.poseFrom ?? [])
        if (p.tree * 3 === i) this.fixedTrees = p.number;
      if (def.ownPoses) this.fixedTrees = i / 3;
      const h = hash3(i, 0x7ea1, 0, this.seed);
      const u = (k: number) => hash3(h, k, 0, 0x7ea1) / 4294967296;
      // The CHM's 1 m pixel: anywhere in it.
      let x = t[i] + u(1) - 0.5;
      let z = t[i + 1] + u(2) - 0.5;
      const cover = lc?.coverAt(x, z);
      const list = added
        ? [added]
        : cover === undefined
          ? undefined
          : def.tall && t[i + 2] >= def.tall.height
            ? (def.tall.assets[cover] ?? def.assets[cover])
            : def.assets[cover];
      if (!list?.length) continue;
      if (!this.inBounds(x, z) || this.excluded(x, z)) continue;
      const q = this.road.query(x, z, this.q);
      const rd = q.found ? q.distance - q.halfWidth : Infinity;
      if (rd < def.minRoadDist) continue;
      // The cover's own pick: the setback goes by it, so a surveyed type places no tree more or less there.
      const picked = list[Math.floor(u(3) * list.length)];
      const asset = species ?? picked;
      if (
        this.ctx.treeSetback &&
        q.found &&
        assetSolid(picked) &&
        rd < setbackAt(this.ctx.treeSetback, q.along)
      )
        continue;
      if (q.found && this.onOpenGround(x, z)) continue;
      if (this.nearPath(x, z, minPath)) continue;
      let towardX = 0;
      let towardZ = 0;
      if (q.found && rd < Math.max(CUT_REACH, def.lean?.within ?? 0)) {
        const p = this.road.at(q.along);
        const side = q.lateral >= 0 ? 1 : -1;
        towardX = -side * p.tz;
        towardZ = side * p.tx;
      }
      const cutAt = this.ctx.cutAt;
      if (
        cutAt &&
        q.found &&
        rd < CUT_REACH &&
        (cutAt(x, z, q) > 0.3 ||
          cutAt(x + towardX * CUT_CROWN, z + towardZ * CUT_CROWN, q, true) >
            0.3)
      )
        continue;
      [x, z] = this.offRoadway(x, z);
      const tiltA = u(4) * Math.PI * 2;
      // Close to the road a model tree may stand in for the generated one (`near`): the model whose own height is
      // nearest the tree's (a young pine is a young pine's model, not a shrunk old one), turned by the hash.
      const near = def.near;
      const heroes =
        near && !species && rd < near.dist && cover !== undefined
          ? near.assets[cover]
          : undefined;
      const hero = heroes?.[Math.floor(u(5) * heroes.length)];
      const heights = hero === undefined ? undefined : near!.heights[hero];
      if (hero !== undefined && heights?.length) {
        const want = t[i + 2] * (near!.gain ?? 1);
        let variant = 0;
        for (let v = 1; v < heights.length; v++)
          if (
            Math.abs(Math.log(want / heights[v])) <
            Math.abs(Math.log(want / heights[variant]))
          )
            variant = v;
        const scale = Math.min(1.4, Math.max(0.5, want / heights[variant]));
        this.addFixed(
          {
            asset: hero,
            variant,
            x,
            y: this.hf.height(x, z) - (def.sink ?? 0) * scale,
            z,
            rotY: u(6) * Math.PI * 2,
            scale,
            tiltX: Math.cos(tiltA) * tiltM,
            tiltZ: Math.sin(tiltA) * tiltM,
          },
          false,
          true,
        );
      }
      // (a surveyed type is its own size: a sapling stays one, a redcedar outgrows the juniper it is drawn as)
      const [sLo, sHi] = known
        ? SURVEYED_SCALE
        : ((cover !== undefined ? def.coverScale?.[cover] : undefined) ??
          def.scale);
      const scale = Math.min(sHi, Math.max(sLo, t[i + 2] / typeHeight(asset)));
      const inst: ScatterInstance = {
        asset,
        variant: 0,
        x,
        y: this.hf.height(x, z) - (def.sink ?? 0) * scale,
        z,
        rotY: 0,
        scale,
        tiltX: Math.cos(tiltA) * tiltM,
        tiltZ: Math.sin(tiltA) * tiltM,
      };
      if (!heights?.length) {
        this.addFixed(inst, false, true);
        if (def.crownClear !== undefined && q.found && assetSolid(asset))
          this.clearCrown(
            inst,
            def.crownClear,
            rd,
            scale,
            def.crownClearHigh?.find(
              (r) => q.along >= r.from && q.along <= r.to,
            )?.height ?? LOW_CLEAR,
          );
        if (def.lean && (towardX || towardZ) && rd < def.lean.within) {
          const [a, b] = def.lean.deg;
          addLean(
            inst,
            towardX,
            towardZ,
            ((a + (b - a) * u(7)) * (1 - rd / def.lean.within) * Math.PI) / 180,
          );
        }
      }
      const k = key(Math.floor(x / REAL_CELL), Math.floor(z / REAL_CELL));
      let cell = this.realCells.get(k);
      if (!cell) this.realCells.set(k, (cell = new Map()));
      const e = cell.get(asset);
      if (e) {
        e[0]++;
        e[1] += inst.scale;
      } else cell.set(asset, [1, inst.scale]);
      placed++;
    }
    if (poses !== undefined) this.fixedTrees = poses;
    return placed;
  }

  private far?: {
    x0: number;
    z0: number;
    nx: number;
    nz: number;
    d: Float32Array;
  };
  private chunkMin = new Map<number, number>();
  /**
   * A lower bound of the stage road's edge distance anywhere in chunk (cx, cz): the far field's nodes over the chunk
   * and one cell around it, less two cells (its bilinear and sampling error), so a rule's `maxRoadDist` test would
   * reject every candidate in a chunk beyond it.
   */
  private chunkRoadMin(cx: number, cz: number): number {
    const k = key(cx, cz);
    let m = this.chunkMin.get(k);
    if (m !== undefined) return m;
    const f = (this.far ??= this.buildFar());
    const cs = this.chunkSize;
    const ix0 = Math.max(0, Math.floor((cx * cs - f.x0) / FAR_CELL) - 1);
    const iz0 = Math.max(0, Math.floor((cz * cs - f.z0) / FAR_CELL) - 1);
    const ix1 = Math.min(
      f.nx - 1,
      Math.ceil(((cx + 1) * cs - f.x0) / FAR_CELL) + 1,
    );
    const iz1 = Math.min(
      f.nz - 1,
      Math.ceil(((cz + 1) * cs - f.z0) / FAR_CELL) + 1,
    );
    m = Infinity;
    for (let iz = iz0; iz <= iz1; iz++)
      for (let ix = ix0; ix <= ix1; ix++) m = Math.min(m, f.d[iz * f.nx + ix]);
    // Nodes past the field's reach hold 1e9 (= Infinity); a chunk off the field is never skipped.
    if (ix0 > ix1 || iz0 > iz1) m = -Infinity;
    else if (m < 1e8) m -= 2 * FAR_CELL;
    this.chunkMin.set(k, m);
    return m;
  }

  /** Distance (m) from (x, z) to the stage road's edge where the road query does not reach (FAR_CELL field). */
  farRoadDist(x: number, z: number): number {
    const f = (this.far ??= this.buildFar());
    const gx = (x - f.x0) / FAR_CELL;
    const gz = (z - f.z0) / FAR_CELL;
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    if (ix < 0 || iz < 0 || ix >= f.nx - 1 || iz >= f.nz - 1) return Infinity;
    const tx = gx - ix;
    const tz = gz - iz;
    const i = iz * f.nx + ix;
    const d = f.d;
    const v =
      (d[i] * (1 - tx) + d[i + 1] * tx) * (1 - tz) +
      (d[i + f.nx] * (1 - tx) + d[i + f.nx + 1] * tx) * tz;
    return v > FAR_REACH ? Infinity : v;
  }

  private buildFar(): {
    x0: number;
    z0: number;
    nx: number;
    nz: number;
    d: Float32Array;
  } {
    const s = this.road.samples;
    let minX = Infinity,
      minZ = Infinity,
      maxX = -Infinity,
      maxZ = -Infinity;
    for (const p of s) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    const pad = FAR_REACH + 2 * FAR_CELL;
    const x0 = minX - pad;
    const z0 = minZ - pad;
    const nx = Math.ceil((maxX - minX + 2 * pad) / FAR_CELL) + 1;
    const nz = Math.ceil((maxZ - minZ + 2 * pad) / FAR_CELL) + 1;
    const d = new Float32Array(nx * nz).fill(1e9);
    // Road points ~FAR_CELL / 2 apart (the field is coarse anyway), each lowering the nodes within reach.
    let last = -Infinity;
    const r = Math.ceil((FAR_REACH + FAR_CELL) / FAR_CELL);
    for (const p of s) {
      if (p.dist - last < FAR_CELL / 2 && p !== s[s.length - 1]) continue;
      last = p.dist;
      const cx = Math.round((p.x - x0) / FAR_CELL);
      const cz = Math.round((p.z - z0) / FAR_CELL);
      for (let iz = Math.max(0, cz - r); iz <= Math.min(nz - 1, cz + r); iz++)
        for (
          let ix = Math.max(0, cx - r);
          ix <= Math.min(nx - 1, cx + r);
          ix++
        ) {
          const e =
            Math.hypot(x0 + ix * FAR_CELL - p.x, z0 + iz * FAR_CELL - p.z) -
            p.halfWidth;
          const k = iz * nx + ix;
          if (e < d[k]) d[k] = e;
        }
    }
    return { x0, z0, nx, nz, d };
  }

  /** Every hand-placed / road-side instance (tests, tools). */
  *fixedInstances(): Generator<ScatterInstance> {
    for (const list of this.fixed.values()) yield* list;
  }

  /** A collider without an instance (the thing is drawn by its own mesh): listed in every chunk it overlaps. */
  addFixedCollider(c: StaticCollider): void {
    const cs = this.chunkSize;
    for (
      let cz = Math.floor((c.z - c.r) / cs);
      cz <= Math.floor((c.z + c.r) / cs);
      cz++
    )
      for (
        let cx = Math.floor((c.x - c.r) / cs);
        cx <= Math.floor((c.x + c.r) / cs);
        cx++
      ) {
        const k = key(cx, cz);
        let list = this.fixedColliders.get(k);
        if (!list) this.fixedColliders.set(k, (list = []));
        list.push(c);
      }
  }

  /**
   * The tree rules that can grow a tree at (x, z), with their density (per m^2) and mean scale: the far forest's
   * estimate where no chunk is generated (world/far-forest.ts). Land cover, noise mask and bounds only - the per-tree
   * tests (roads, paths, slope) matter near the road, never at a mountain kilometres away. Roadside and orchard rules
   * are left out.
   */
  treeRulesAt(
    x: number,
    z: number,
    visit: (asset: string, perM2: number, scale: number) => void,
  ): void {
    if (!this.inBounds(x, z) || this.excluded(x, z)) return;
    const lc = this.ctx.landcover;
    const zone = lc ? lc.zoneAt(x, z) : -1;
    const real = this.realCells.get(
      key(Math.floor(x / REAL_CELL), Math.floor(z / REAL_CELL)),
    );
    if (real)
      for (const [asset, [n, sum]] of real)
        visit(asset, n / (REAL_CELL * REAL_CELL), sum / n);
    for (let ri = 0; ri < this.rules.length; ri++) {
      const rule = this.rules[ri];
      if (!isTreeType(rule.asset) || rule.rows || rule.density <= 0) continue;
      if (rule.maxRoadDist !== undefined) continue;
      if (rule.within && !isWithin(rule.within, x, z)) continue;
      const cover = this.coverMasks.get(rule);
      if (cover && lc && (zone < 0 || !cover[zone])) continue;
      if (rule.mask) {
        const m = this.maskNoise.fbm(
          x / rule.mask.scale + ri * 3.1,
          z / rule.mask.scale,
          3,
        );
        if (
          rule.mask.invert ? m > rule.mask.threshold : m < rule.mask.threshold
        )
          continue;
      }
      let keep = 1;
      let size = 1;
      if (rule.canopy && lc?.canopy) {
        keep = canopyKeep(rule.canopy, lc.canopy.cover.at(x, z));
        if (keep <= 0) continue;
        size = canopySize(rule.canopy, lc.canopy.height.at(x, z));
      }
      visit(
        rule.asset,
        (rule.density / 1000) * keep,
        ((rule.scale[0] + rule.scale[1]) / 2) * size,
      );
    }
  }

  /** A chunk only if it was generated already (never generates: for background jobs that must not hitch). */
  cachedChunk(cx: number, cz: number): ScatterChunk | undefined {
    return this.chunks.get(key(cx, cz));
  }

  chunk(cx: number, cz: number): ScatterChunk {
    return drain(this.chunkSteps(cx, cz));
  }

  /**
   * `chunk` a slice at a time (the streamer's jobs, the load's first fill); yields only while the chunk is not generated
   * yet, the result is the same. Its generated part comes from the disk cache when the load read it (`cache`).
   */
  *chunkSteps(cx: number, cz: number): Generator<void, ScatterChunk> {
    const k = key(cx, cz);
    let c = this.chunks.get(k);
    if (c) return c;
    const id = `s:${cx},${cz}`;
    const read = this.cache?.take<PackedObjects>(id);
    const placed = read ? undefined : this.placed?.take(cx, cz);
    if (placed) this.cache?.put(id, placed);
    const packed = read ?? placed;
    let generated = packed ? unpackObjects<ScatterInstance>(packed) : undefined;
    if (!generated) {
      generated = yield* this.placeSteps(cx, cz);
      if (this.cache?.recording) {
        const p = packObjects(generated);
        if (p) this.cache.put(id, p);
      }
    }
    // Made meanwhile by a plain `chunk` call: keep that one (callers may hold it).
    c = this.chunks.get(k);
    if (c) return c;
    const fixed = this.fixed.get(k) ?? [];
    const instances = clearTrunks(
      generated,
      fixed,
      this.fixedColliders.get(k) ?? [],
    );
    instances.push(...fixed);
    c = new Chunk(
      instances,
      instances.filter((i) => !i.tree && getAssetMeta(i.asset).breakable),
      this.fixedColliders.get(k) ?? [],
    );
    this.chunks.set(k, c);
    const r = (this.generated++ % RECENT) * 2;
    this.recent[r] = cx;
    this.recent[r + 1] = cz;
    return c;
  }

  /** A chunk's generated part, made anew (`chunkSteps`, or a worker for it: world/placed-chunks.ts). */
  placeSteps(cx: number, cz: number): Generator<void, ScatterInstance[]> {
    return this.generateSteps(cx, cz, this.rules, 0);
  }

  detail(cx: number, cz: number): ScatterInstance[] {
    return drain(this.detailSteps(cx, cz));
  }

  /** The short-range detail rules' instances (`NEAR_DETAIL_MAX`); only asked for near the camera. */
  nearDetail(cx: number, cz: number): ScatterInstance[] {
    return drain(this.nearDetailSteps(cx, cz));
  }

  /**
   * `detail` a slice at a time (the streamer's time-sliced job: one dense grass chunk took up to ~30 ms); yields
   * only while the chunk is not generated yet, the result is the same.
   */
  *detailSteps(cx: number, cz: number): Generator<void, ScatterInstance[]> {
    const k = key(cx, cz);
    let d = this.details.get(k);
    if (!d) {
      const made = yield* this.generateSteps(cx, cz, this.detailRules, 1000);
      // Made meanwhile by a plain `detail` call: keep that one (callers may hold it).
      d = this.details.get(k) ?? made;
      this.details.set(k, d);
    }
    return d;
  }

  /** `nearDetail` a slice at a time (`detailSteps`). */
  *nearDetailSteps(cx: number, cz: number): Generator<void, ScatterInstance[]> {
    const k = key(cx, cz);
    let d = this.nearDetails.get(k);
    if (!d) {
      const made = this.nearRules.length
        ? yield* this.generateSteps(cx, cz, this.nearRules, 2000)
        : [];
      d = this.nearDetails.get(k) ?? made;
      this.nearDetails.set(k, d);
    }
    return d;
  }

  /**
   * Everything of a chunk (`chunk`, `detail`, `nearDetail`) that stands where `on` says, made without the rest: checks that
   * ask what stands on a road (tests) look at every chunk of a map this way. Rules that move or string out what they
   * place are made whole, so each is asked again.
   */
  standingOn(
    cx: number,
    cz: number,
    on: (x: number, z: number) => boolean,
  ): ScatterInstance[] {
    const k = key(cx, cz);
    const fixed = this.fixed.get(k) ?? [];
    return [
      ...clearTrunks(
        drain(this.generateSteps(cx, cz, this.rules, 0, on)),
        fixed,
        this.fixedColliders.get(k) ?? [],
      ),
      ...fixed,
      ...drain(this.generateSteps(cx, cz, this.detailRules, 1000, on)),
      ...drain(this.generateSteps(cx, cz, this.nearRules, 2000, on)),
    ].filter((i) => on(i.x, i.z));
  }

  /** Drop generated chunks farther than `radius` from (x,z): a long stage keeps only what is near (regenerated on return). */
  pruneChunks(x: number, z: number, radius: number): void {
    const cs = this.chunkSize;
    for (const k of this.chunks.keys()) {
      const cx = Math.floor(k / 65536) - 32768;
      const cz = (k % 65536) - 32768;
      if (Math.hypot((cx + 0.5) * cs - x, (cz + 0.5) * cs - z) > radius)
        this.chunks.delete(k);
    }
  }

  /** Drop detail data far from (x,z) to bound memory on large maps (the near layer past `nearRadius`). */
  pruneDetail(x: number, z: number, radius: number, nearRadius = radius): void {
    const cs = this.chunkSize;
    for (const [map, r] of [
      [this.details, radius],
      [this.nearDetails, nearRadius],
    ] as const)
      for (const k of map.keys()) {
        const cx = Math.floor(k / 65536) - 32768;
        const cz = (k % 65536) - 32768;
        if (Math.hypot((cx + 0.5) * cs - x, (cz + 0.5) * cs - z) > r)
          map.delete(k);
      }
  }

  /** A chunk's instances of `rules`, yielding every `SLICE` candidate points (`on`: only there, `standingOn`). */
  private *generateSteps(
    cx: number,
    cz: number,
    rules: ScatterRule[],
    salt: number,
    on?: (x: number, z: number) => boolean,
  ): Generator<void, ScatterInstance[]> {
    // Detail (salt 1000, near detail 2000) is only generated near the camera -> use the cached heightfield.
    const ground = salt >= 1000 ? this.near : this.hf;
    const out: ScatterInstance[] = [];
    const cs = this.chunkSize;
    const area = cs * cs;
    const x0 = cx * cs;
    const z0 = cz * cs;
    if (!this.inBounds(x0 + cs / 2, z0 + cs / 2)) return out;
    let since = performance.now();
    let tested = 0;
    for (let ri = 0; ri < rules.length; ri++) {
      const rule = rules[ri];
      if (this.notHere.has(rule)) continue;
      // A rule for stretches of the stage road (`along`): only in the chunks beside them.
      const beside = this.alongChunksOf(rule);
      if (beside && !beside.has(key(cx, cz))) continue;
      // A rule for traced areas (`within`): only in the chunks they reach.
      if (rule.within && !reaches(rule.within, x0, z0, cs)) continue;
      // A rule kept near the stage road (the boosted grass, wood bands): not in chunks well beyond its reach.
      if (
        rule.maxRoadDist !== undefined &&
        this.chunkRoadMin(cx, cz) > rule.maxRoadDist
      )
        continue;
      const rng = new Rng(
        hash3(cx, cz, ri + salt, this.seed ^ hashString(rule.asset)),
      );
      const variants = assetVariants(rule.asset);
      const tree = isTreeType(rule.asset);
      const coverMask = this.coverMasks.get(rule);
      const lc = this.ctx.landcover;
      // Rules limited to land cover classes that don't occur in this chunk: skip early.
      if (coverMask && lc && !this.chunkHasCover(lc, coverMask, x0, z0, cs))
        continue;
      // Channel rules on a chunk no channel reaches: every candidate would miss (most chunks of a ditch map).
      if (rule.channelDist && !this.ctx.channels?.touches(x0, z0, cs)) continue;
      const pts = rule.rows
        ? this.rowPoints(rule, coverMask!, x0, z0, cs, rng)
        : null;
      const grassy = !pts && !!rule.detail && CARPET_GRASS.has(rule.asset);
      const count = pts
        ? pts.length / 2
        : Math.round(
            (rule.density *
              (grassy ? (this.thinning.density ?? 1) : 1) *
              area) /
              1000 +
              rng.gauss() * 0.5,
          );
      // Even cover: the points of a low-discrepancy sequence (R2) from a random start, so no clumps and holes of white
      // noise and no rows of a grid either (a lattice shows from afar).
      const carpet = grassy && count > 0;
      const r2x = carpet ? rng.next() : 0;
      const r2z = carpet ? rng.next() : 0;
      const solid = assetSolid(rule.asset);
      // Grass / plants never grow on other roads either (only up to their edge).
      const minPath = rule.minPathDist ?? (solid ? 1.5 : 0.4);
      const nearRoad = tree ? undefined : getAssetMeta(rule.asset).nearRoad;
      const extra = this.extraRules.has(rule);
      // (not for a rule that draws from `rng` further down, or places off the drawn point)
      const only =
        rule.outcrop || rule.ditchTop || (tree && this.ctx.treeCrownHigh)
          ? undefined
          : on;
      for (let i = 0; i < count; i++) {
        if (
          ++tested % SLICE_CHECK === 0 &&
          performance.now() - since > SLICE_MS
        ) {
          this.stats.ms += performance.now() - since;
          yield;
          since = performance.now();
        }
        const x = pts
          ? pts[i * 2]
          : carpet
            ? x0 + cs * ((r2x + (i + 1) * R2_A) % 1)
            : x0 + rng.next() * cs;
        const z = pts
          ? pts[i * 2 + 1]
          : carpet
            ? z0 + cs * ((r2z + (i + 1) * R2_B) % 1)
            : z0 + rng.next() * cs;
        if (coverMask && lc) {
          const zone = lc.zoneAt(x, z);
          if (zone < 0 || !coverMask[zone]) continue;
        }
        if (rule.within && !isWithin(rule.within, x, z)) continue;
        if (!rule.rows && this.ctx.tilledAt?.(x, z)) continue;
        if (rule.crop && this.ctx.cropAt?.(x, z) !== rule.crop) continue;
        if (rule.notCrop && this.ctx.cropAt?.(x, z) === rule.notCrop) continue;
        if (rule.fieldEdge) {
          const e = this.ctx.fieldEdgeAt?.(x, z);
          if (e === undefined || e < rule.fieldEdge[0] || e > rule.fieldEdge[1])
            continue;
        }
        // The real canopy: thinned by its share, sized by the stand height (one look-up each).
        let size = 1;
        if (rule.canopy && lc?.canopy) {
          const keep = canopyKeep(rule.canopy, lc.canopy.cover.at(x, z));
          if (keep <= 0 || (keep < 1 && rng.next() >= keep)) continue;
          size = canopySize(rule.canopy, lc.canopy.height.at(x, z));
        }
        const variant =
          rule.asset === 'spectator'
            ? fanVariant(rng.next(), undefined)
            : Math.floor(rng.next() * variants);
        const scale = rng.range(rule.scale[0], rule.scale[1]) * size;
        // Field rows face along the strips (either way round, a little off line); `face` rows exactly along their
        // zone's rows (vineyard segments join up).
        const rotY = rule.rows?.fields
          ? -(this.ctx.fieldAngle ?? 0) +
            (rng.next() < 0.5 ? 0 : Math.PI) +
            (rng.next() - 0.5) * 0.25
          : rule.rows?.face && this.ctx.landcover
            ? -(
                this.ctx.landcover.def.zones[this.ctx.landcover.zoneAt(x, z)]
                  ?.angle ?? 0
              ) + (rng.next() < 0.5 ? 0 : Math.PI)
            : rng.next() * Math.PI * 2;
        const tiltA = rng.next() * Math.PI * 2;
        const tiltM = ((rule.tilt ?? 0) * Math.PI) / 180;
        if (only && !only(x, z)) continue;
        if (rule.mask) {
          const g = rule.mask.group;
          const m = this.maskNoise.fbm(
            x / rule.mask.scale + (g === undefined ? ri * 3.1 : 517 + g * 7.3),
            z / rule.mask.scale,
            3,
          );
          if (
            rule.mask.invert ? m > rule.mask.threshold : m < rule.mask.threshold
          )
            continue;
        }
        // Bald spots: a few metres of bare ground in the carpet (~9 % of it, more with `grassCover`).
        if (carpet && this.baldAt(x, z)) continue;
        if (!this.inBounds(x, z)) continue;
        const q = this.road.query(x, z, this.q);
        const rd = q.found
          ? q.distance - q.halfWidth
          : (rule.minRoadDist ?? 0) > FAR_FLOOR ||
              rule.maxRoadDist !== undefined ||
              (rule.deep?.from ?? 0) > FAR_FLOOR
            ? this.farRoadDist(x, z)
            : Infinity;
        if (rule.minRoadDist !== undefined && rd < rule.minRoadDist) continue;
        // (bushes are drive-through: only the solid trees stand back)
        if (
          solid &&
          tree &&
          this.ctx.treeSetback &&
          q.found &&
          rd < setbackAt(this.ctx.treeSetback, q.along)
        )
          continue;
        if (!rule.detail && q.found && this.onOpenGround(x, z)) continue;
        if (rule.maxRoadDist !== undefined && rd > rule.maxRoadDist) continue;
        // Behind the first rows (`deep.rows`): marked `deep` (an impostor). Deep in the woods (`deep.from`): a hashed
        // share kept, no draw from `rng` (the kept ones stay as they were), each standing in for the dropped ones in
        // the canopy maps (`weight`).
        let weight = 1;
        let deep = false;
        if (rule.deep && lc && rd >= rule.deep.from) {
          const depth = lc.depthAt(rule.deep.woods, x, z);
          if (depth >= (rule.deep.rows ?? rule.deep.from)) {
            deep = true;
            if (depth >= rule.deep.from) {
              const keep = this.ctx.thinDeep === false ? 1 : rule.deep.keep;
              if (
                hash3(Math.floor(x * 16), Math.floor(z * 16), ri, this.seed) /
                  4294967296 >=
                keep
              )
                continue;
              weight = 1 / keep;
            }
          }
        }
        if (!besideRoad(rule, q)) continue;
        // Flats, buildings, landmarks ... (the costliest test, after the cheap road-distance ones: most boosted grass
        // candidates are too far from the road)
        if (this.excluded(x, z) && !this.nearer(rule, x, z)) continue;
        if (minPath > -Infinity && this.nearPath(x, z, minPath, rule.inChannel))
          continue;
        if (tree && q.found && rd < 6 && this.ctx.railAt) {
          const rail = this.ctx.railAt(q.along, q.lateral >= 0 ? 1 : -1);
          if (rail >= 0 && rd < rail + RAIL_CLEAR) continue;
        }
        // Toward the stage road from here (unit, xz): trees lean that way, and their crowns must not hang over a cut.
        let towardX = 0;
        let towardZ = 0;
        if (
          tree &&
          q.found &&
          rd < Math.max(CUT_REACH, rule.lean?.within ?? 0)
        ) {
          const p = this.road.at(q.along);
          const side = q.lateral >= 0 ? 1 : -1;
          towardX = -side * p.tz;
          towardZ = side * p.tx;
        }
        // Nothing on a rock cut's face (rocks lie on it); a tree not where its crown would hang over one.
        const cutAt = this.ctx.cutAt;
        if (cutAt && q.found && rd < CUT_REACH && !rule.alignToGround) {
          if (cutAt(x, z, q) > 0.3) continue;
          const reach = tree ? (solid ? CUT_CROWN : 1.5) : 0;
          if (
            reach > 0 &&
            cutAt(x + towardX * reach, z + towardZ * reach, q, true) > 0.3
          )
            continue;
        }
        if (rule.contour) {
          const c = rule.contour;
          const h =
            ground.height(x, z) +
            (c.jitter ?? 0) *
              this.maskNoise.fbm(x / 35 + 211 + ri, z / 35 - 97, 2);
          const f = h / c.period - Math.floor(h / c.period);
          if (f < c.width === !!c.invert) continue;
        }
        let ditchBank = NaN;
        if (rule.channelDist) {
          const cq = this.ctx.channels?.query(x, z, this.pq);
          if (!cq?.found) continue;
          const e = cq.distance - cq.halfWidth;
          if (e < rule.channelDist[0] || e > rule.channelDist[1]) continue;
          if (
            rule.channelSide &&
            this.ctx.channels!.sideOf(cq.path, cq.along, x, z) !==
              rule.channelSide
          )
            continue;
          if (rule.ditchTop) {
            const bank = this.ctx.ditchBank?.(cq.path, cq.along);
            if (bank === undefined) continue;
            ditchBank = bank;
          }
        }
        const n = ground.normal(x, z, this.n);
        if (rule.maxSlope !== undefined && 1 - n.y > rule.maxSlope) continue;
        if (rule.minSlope !== undefined && 1 - n.y < rule.minSlope) continue;
        // A rock band: a row of pieces along the contour from here (world/outcrops.ts), each kept in this chunk.
        if (rule.outcrop) {
          outcropRow(
            rule,
            x,
            z,
            scale,
            variants,
            rng,
            ground,
            (px, pz) => {
              if (px < x0 || pz < z0 || px >= x0 + cs || pz >= z0 + cs)
                return false;
              if (!this.inBounds(px, pz) || this.excluded(px, pz)) return false;
              const pq = this.road.query(px, pz, this.q);
              return (
                (!pq.found ||
                  pq.distance - pq.halfWidth >= (rule.minRoadDist ?? 0)) &&
                !this.nearPath(px, pz, minPath, rule.inChannel)
              );
            },
            out,
          );
          continue;
        }
        let tiltX = Math.cos(tiltA) * tiltM;
        let tiltZ = Math.sin(tiltA) * tiltM;
        let y = ground.height(x, z);
        if (rule.span) {
          // (both ends on the ground: the +X end at rotY's heading, YXZ order, so the pitch is the tilt about Z)
          const l = rule.span * scale;
          const dx = Math.cos(rotY) * l;
          const dz = -Math.sin(rotY) * l;
          const ha = ground.height(x + dx, z + dz);
          const hb = ground.height(x - dx, z - dz);
          tiltX = 0;
          tiltZ = Math.atan2(ha - hb, 2 * l);
          y = Math.min(y, (ha + hb) / 2);
        } else if (rule.alignToGround) {
          tiltX += Math.atan2(n.z, n.y);
          tiltZ += -Math.atan2(n.x, n.y);
        }
        // A ditch's reeds: sized so the top stands at one level above its bank line, from the slope or the bed.
        let fit = scale;
        if (rule.ditchTop && !Number.isNaN(ditchBank)) {
          const [t0, t1] = rule.ditchTop.top;
          const top = ditchBank + t0 + (t1 - t0) * rng.next();
          fit = Math.max(
            0.5,
            Math.min(2, (top - ground.height(x, z)) / rule.ditchTop.height),
          );
        }
        const inst: ScatterInstance = {
          asset: rule.asset,
          variant,
          x,
          y: y - (rule.sink ?? 0) * fit,
          z,
          rotY,
          scale: fit,
          tiltX,
          tiltZ,
          ...(rule.tint ? { tint: rule.tint } : {}),
          ...(weight !== 1 ? { weight } : {}),
          ...(deep ? { deep } : {}),
        };
        settleLowFan(inst, (gx, gz) => ground.height(gx, gz));
        const hero = tree ? this.ctx.heroTrees : undefined;
        const swap = hero?.swap[rule.asset];
        const index = tree ? hash3(cx, cz, ri * 65536 + i, 0x7ee5) : 0;
        if (
          swap &&
          rd < hero!.dist &&
          rd >= (swap.minRoadDist ?? 0) &&
          (mix32(index, 0x4e70) >>> 0) / 4294967296 < swap.share
        ) {
          // A pack model in its place: its own variant, upright (sunk by nothing: its roots are buried), sized by the
          // swap's range times the rule's (young trees stay young).
          const u = (k: number) => (mix32(index, k) >>> 0) / 4294967296;
          inst.asset = swap.asset;
          inst.variant = Math.floor(u(1) * assetVariants(swap.asset));
          inst.rotY = u(2) * Math.PI * 2;
          inst.scale *= swap.scale[0] + u(3) * (swap.scale[1] - swap.scale[0]);
          inst.y = ground.height(x, z);
          inst.tiltX = inst.tiltZ = 0;
        } else if (tree) {
          const ruleScale = inst.scale;
          // A rare dead patch: a handful of bare / dead trees together (trees/placement.ts `bareTwin`).
          inst.asset = bareTwin(
            this.ctx.stageId ?? 'stage',
            inst.asset,
            x,
            z,
            index,
          );
          this.poseTree(inst, index, true);
          // No low limbs over the road: a solid tree whose leaves hang low over the stage road takes another pose
          // (variant, rotation, size) from the same hash: the one of REPOSE_TRIES that keeps them furthest off.
          if (solid && this.ctx.treeCrownClear !== undefined && q.found) {
            const allow = this.ctx.treeCrownClear;
            this.toRoad.state = 0;
            let over = this.lowOverRoad(inst, q, rd);
            const tries = over > allow ? REPOSE_TRIES : 0;
            for (let k = 1; k <= tries && over > 0; k++) {
              const v = inst.variant,
                r = inst.rotY,
                sc = inst.scale,
                pose = inst.tree;
              inst.scale = ruleScale;
              this.poseTree(inst, mix32(index, k), true);
              const o = this.lowOverRoad(inst, q, rd);
              if (o < over) over = o;
              else {
                inst.variant = v;
                inst.rotY = r;
                inst.scale = sc;
                inst.tree = pose;
              }
            }
          }
          // Higher limbs across the road (`MapDef.treeCrownHigh`): the tree steps back by what still reaches past `reach`.
          const high = this.ctx.treeCrownHigh;
          if (solid && high && q.found) {
            this.toRoad.state = 0;
            // (twice at most: a tree stepping down a slope drops its limbs toward the road's height)
            let at = rd;
            for (let step = 0; step < 2; step++) {
              const over = this.lowOverRoad(inst, q, at, high.height);
              if (!(over > high.reach) || this.toRoad.state !== 1) break;
              const d = Math.min(CROWN_STEP, over - high.reach);
              const dy = inst.y - ground.height(inst.x, inst.z);
              inst.x -= this.toRoad.x * d;
              inst.z -= this.toRoad.z * d;
              inst.y = ground.height(inst.x, inst.z) + dy;
              at += d;
            }
          }
        }
        // Leaning out over the road, toward the open side's light (after the pose: the tilt is in the tree's frame).
        if (rule.lean && (towardX || towardZ) && rd < rule.lean.within) {
          const u = (mix32(index, 0x1ea7) >>> 0) / 4294967296;
          const [a, b] = rule.lean.deg;
          addLean(
            inst,
            towardX,
            towardZ,
            ((a + (b - a) * u) * (1 - rd / rule.lean.within) * Math.PI) / 180,
          );
        }
        if (nearRoad !== undefined && rd < nearRoad) inst.near = true;
        if (extra) inst.extra = true;
        out.push(inst);
      }
    }
    // (in slices too: a dense chunk's thousands of tufts took 10-20 ms here)
    const drop = this.ctx.dropAt;
    let kept = 0;
    for (let i = 0; drop && i < out.length; i++) {
      if (i % SLICE_CHECK === 0 && performance.now() - since > SLICE_MS) {
        this.stats.ms += performance.now() - since;
        yield;
        since = performance.now();
      }
      if (!drop(out[i].x, out[i].z)) out[kept++] = out[i];
    }
    if (drop) out.length = kept;
    this.stats.ms += performance.now() - since;
    if (salt === 0) this.stats.chunks++;
    else this.stats.details++;
    return out;
  }

  /**
   * A real tree's low leaves over the stage road (`RealTreesDef.crownClear`): the pose of REPOSE_TRIES that keeps them
   * furthest off, then a step back from the road by what still reaches past `allow` (at most CROWN_STEP m).
   */
  private clearCrown(
    inst: ScatterInstance,
    allow: number,
    rd: number,
    scale: number,
    low = LOW_CLEAR,
  ): void {
    const q = this.road.query(inst.x, inst.z, this.q);
    if (!q.found) return;
    this.toRoad.state = 0;
    let over = this.lowOverRoad(inst, q, rd, low);
    if (!(over > allow)) return;
    const index = 0x40000000 + this.fixedTrees - 1;
    for (let k = 1; k <= REPOSE_TRIES && over > allow; k++) {
      const v = inst.variant,
        r = inst.rotY,
        sc = inst.scale,
        pose = inst.tree;
      inst.scale = scale;
      this.poseTree(inst, mix32(index, k));
      const o = this.lowOverRoad(inst, q, rd, low);
      if (o < over) over = o;
      else {
        inst.variant = v;
        inst.rotY = r;
        inst.scale = sc;
        inst.tree = pose;
      }
    }
    if (over > allow && this.toRoad.state === 1) {
      const d = Math.min(CROWN_STEP, over - allow);
      const dy = inst.y - this.hf.height(inst.x, inst.z);
      inst.x -= this.toRoad.x * d;
      inst.z -= this.toRoad.z * d;
      inst.y = this.hf.height(inst.x, inst.z) + dy;
    }
  }

  private bq = newRoadQuery();
  /**
   * The direction towards the road from the tree being posed (`lowOverRoad`): the same for every pose, so measured
   * once per tree. state 0 = not yet, 1 = (x, z), -1 = no direction (on the centreline).
   */
  private toRoad = { state: 0, x: 0, z: 0 };
  /**
   * How far (m) a placed tree's low leaves (under LOW_CLEAR above the road) reach past the stage road's edge: its
   * variant's leaf points posed (rotation, scale) and projected towards the road, plus the leaf sprites' reach.
   */
  private lowOverRoad(
    inst: ScatterInstance,
    q: RoadQuery,
    rd: number,
    low = LOW_CLEAR,
  ): number {
    const f = variantFoliage(inst.tree!.species, inst.variant);
    const k = inst.scale;
    if (rd > variantInfo(inst.tree!.species, inst.variant).radius * k)
      return -Infinity;
    // Towards the road: down the gradient of the distance to its centreline.
    const dir = this.toRoad;
    if (dir.state === 0) {
      const e = 0.5;
      const dx =
        this.road.query(inst.x + e, inst.z, this.bq).distance -
        this.road.query(inst.x - e, inst.z, this.bq).distance;
      const dz =
        this.road.query(inst.x, inst.z + e, this.bq).distance -
        this.road.query(inst.x, inst.z - e, this.bq).distance;
      const len = Math.hypot(dx, dz);
      dir.state = len < 1e-6 ? -1 : 1;
      dir.x = -dx / len;
      dir.z = -dz / len;
    }
    if (dir.state < 0) return -Infinity;
    const nx = dir.x;
    const nz = dir.z;
    const c = Math.cos(inst.rotY);
    const s = Math.sin(inst.rotY);
    const lowY = (q.height + low - inst.y) / k;
    const p = f.points;
    let best = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i + 1] > lowY) continue;
      const ox = p[i] * c + p[i + 2] * s;
      const oz = -p[i] * s + p[i + 2] * c;
      best = Math.max(best, (ox * nx + oz * nz) * k);
    }
    return best + f.margin * k - rd;
  }

  /**
   * Variant, rotation, scale (x the map's) and tint of a placed tree from the stage id and its placement index; `ladder`:
   * a scattered tree, sized on the stand's age ladder (trees/placement.ts).
   */
  private poseTree(inst: ScatterInstance, index: number, ladder = false): void {
    const t = placeTree(
      this.ctx.stageId ?? 'stage',
      index,
      inst.asset,
      inst.scale,
      ladder,
    );
    inst.variant = t.variant;
    inst.rotY = t.rotY;
    inst.scale = t.scale;
    inst.tree = t.pose;
  }

  private onOpenGround(x: number, z: number): boolean {
    return !!this.ctx.openGround?.some((g) => inPolygon(g, x, z));
  }

  private lq = newLakeQuery();
  private nearPath(
    x: number,
    z: number,
    minDist: number,
    inChannel = false,
  ): boolean {
    // Lakes: nothing grows in the water (grass stops at the shore).
    if (
      this.ctx.lakes?.query(x, z, this.lq) &&
      this.lq.sd < Math.max(minDist, 0.5)
    )
      return true;
    // `inChannel`: reeds and cattails stand in the water of canals and drains (roads and paths still keep them off).
    for (const net of [
      this.ctx.paths,
      inChannel ? undefined : this.ctx.channels,
    ]) {
      if (!net) continue;
      const pq = net.query(x, z, this.pq);
      if (pq.found && pq.distance - pq.halfWidth < minDist) return true;
    }
    return false;
  }

  /** Any land cover cell in the chunk (sampled every cell) allowed by `mask`? */
  private chunkHasCover(
    lc: Landcover,
    mask: Uint8Array,
    x0: number,
    z0: number,
    cs: number,
  ): boolean {
    const step = lc.def.cell;
    for (let z = z0 + step / 2; z < z0 + cs; z += step)
      for (let x = x0 + step / 2; x < x0 + cs; x += step) {
        const zone = lc.zoneAt(x, z);
        if (zone >= 0 && mask[zone]) return true;
      }
    return false;
  }

  /**
   * Planted rows: for each allowed zone in the chunk, a lattice aligned to the zone's
   * row angle (anchored at the world origin so it continues across chunks).
   */
  private rowPoints(
    rule: ScatterRule,
    mask: Uint8Array,
    x0: number,
    z0: number,
    cs: number,
    rng: Rng,
  ): number[] {
    const lc = this.ctx.landcover;
    const rows = rule.rows!;
    if (!lc) return [];
    const zones = new Set<number>();
    const step = lc.def.cell;
    for (let z = z0 + step / 2; z < z0 + cs; z += step)
      for (let x = x0 + step / 2; x < x0 + cs; x += step) {
        const zone = lc.zoneAt(x, z);
        if (zone >= 0 && mask[zone]) zones.add(zone);
      }
    const out: number[] = [];
    const jit = rows.jitter ?? 0.3;
    const keep = rows.keep ?? 0.93;
    for (const zone of zones) {
      const a = rows.fields
        ? (this.ctx.fieldAngle ?? 0)
        : (lc.def.zones[zone].angle ?? 0);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Chunk corners in the (along, across) lattice frame.
      let u0 = Infinity;
      let u1 = -Infinity;
      let v0 = Infinity;
      let v1 = -Infinity;
      for (const [cx, cz] of [
        [x0, z0],
        [x0 + cs, z0],
        [x0, z0 + cs],
        [x0 + cs, z0 + cs],
      ]) {
        const u = cx * ca + cz * sa;
        const v = -cx * sa + cz * ca;
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
      for (
        let iv = Math.ceil(v0 / rows.rowSpacing);
        iv * rows.rowSpacing <= v1;
        iv++
      ) {
        for (
          let iu = Math.ceil(u0 / rows.spacing);
          iu * rows.spacing <= u1;
          iu++
        ) {
          const u = iu * rows.spacing + (rng.next() - 0.5) * jit;
          const v = iv * rows.rowSpacing + (rng.next() - 0.5) * jit;
          const x = u * ca - v * sa;
          const z = u * sa + v * ca;
          if (x < x0 || x >= x0 + cs || z < z0 || z >= z0 + cs) continue;
          if (rng.next() > keep || lc.zoneAt(x, z) !== zone) continue;
          out.push(x, z);
        }
      }
    }
    return out;
  }
}

/** Expand road-side rules into instances. `junctions` = where side roads join the stage road (for `skipJunctions`). */
export function roadsideInstances(
  road: Road,
  hf: TerrainSampler,
  rules: RoadsideRule[],
  seed: number,
  junctions: readonly { along: number; width: number; side: 1 | -1 }[] = [],
  paths?: PathNetwork,
  country?: Country,
): ScatterInstance[] {
  const out: ScatterInstance[] = [];
  const pq = newPathQuery();
  // Never on another road (the opposite carriageway beside the median, a ramp): solid props only.
  const onPath = (x: number, z: number): boolean => {
    if (!paths) return false;
    const q = paths.query(x, z, pq, 'tarmac');
    return q.found && q.distance <= q.halfWidth + 0.6;
  };
  rules.forEach((rule, ri) => {
    const rng = new Rng(hash3(ri, 0, 0, seed ^ hashString(rule.asset)));
    const variants = assetVariants(rule.asset);
    const solid = assetSolid(rule.asset);
    const positions: number[] = [];
    if (rule.at) positions.push(...rule.at);
    if (rule.every) {
      for (
        let a = rule.from ?? rule.every / 2;
        a <= (rule.to ?? road.length);
        a += rule.every
      )
        positions.push(a);
    }
    for (const along of positions) {
      const s = road.at(along);
      if (rule.maxRadius && Math.abs(s.curvature) < 1 / rule.maxRadius)
        continue;
      if (rule.minRadius && Math.abs(s.curvature) > 1 / rule.minRadius)
        continue;
      if (
        rule.onBridge !== undefined &&
        !!road.bridgeAt(along) !== rule.onBridge
      )
        continue;
      const sides: number[] =
        rule.side === 'both'
          ? [1, -1]
          : rule.side === 'left'
            ? [1]
            : rule.side === 'right'
              ? [-1]
              : rule.side === 'outside'
                ? [s.curvature > 0 ? -1 : 1]
                : [s.curvature > 0 ? 1 : -1];
      for (const side of sides) {
        if (
          rule.skipJunctions !== undefined &&
          junctions.some(
            (j) =>
              j.side === side &&
              Math.abs(j.along - along) < rule.skipJunctions! + j.width / 2,
          )
        )
          continue;
        if (rule.asset === 'tape_post') {
          // One chained run of tape, a post about every 5 m over `spread` (`count` only sets the rule's weight).
          const spread = rule.spread ?? 0;
          const posts = Math.max(2, Math.round(spread / 5) + 1);
          const slots = Array.from({ length: posts }, (_, i) => {
            const p = road.at(along + (i / (posts - 1) - 0.5) * spread);
            const lat = side * (p.halfWidth + rule.offset);
            const x = p.x + p.tz * lat;
            const z = p.z - p.tx * lat;
            return onPath(x, z) ? null : { x, z };
          });
          for (const run of splitRuns(slots))
            out.push(...tapeRun(run, (x, z) => hf.height(x, z)));
          continue;
        }
        const count = rule.count ?? 1;
        for (let i = 0; i < count; i++) {
          const da =
            count > 1 ? (i / (count - 1) - 0.5) * (rule.spread ?? 0) : 0;
          const p = road.at(along + da);
          const off =
            side > 0 && rule.offsetLeft !== undefined
              ? rule.offsetLeft
              : rule.offset;
          const lat =
            side * (p.halfWidth + off + rng.next() * (rule.depth ?? 0));
          // left = (tz, -tx)
          const x = p.x + p.tz * lat;
          const z = p.z - p.tx * lat;
          if (solid && onPath(x, z)) continue;
          const heading = Math.atan2(p.tx, p.tz);
          const rotY = rule.faceRoad
            ? heading +
              (side > 0 ? -Math.PI / 2 : Math.PI / 2) -
              (side * (rule.towardDriver ?? 0) * Math.PI) / 180
            : rule.alongRoad
              ? heading + (side > 0 ? 0 : Math.PI)
              : rng.next() * Math.PI * 2;
          const sc = rule.scale ? rng.range(rule.scale[0], rule.scale[1]) : 1;
          // Chevrons: variant 0 points left, 1 points right (as seen by the driver).
          const variant =
            rule.asset === 'chevron_sign' ||
            rule.asset === 'chevron_sign_us' ||
            rule.asset === 'chevron_sign_w18'
              ? p.curvature > 0
                ? 0
                : 1
              : rule.asset === 'spectator'
                ? fanVariant(rng.next(), country)
                : Math.floor(rng.next() * variants);
          out.push({
            asset: rule.asset,
            variant,
            x,
            y: hf.height(x, z),
            z,
            rotY,
            scale: sc,
            tiltX: 0,
            tiltZ: 0,
          });
        }
      }
    }
  });
  return out;
}

/** World-space colliders for an instance from its asset's collider spec. */
/**
 * The generated instances without a trunk growing out of something: rules place them independently. A generated prop
 * (a boulder, a fallen log) or person a trunk would stand in goes and the tree stays (the forest is never thinned for
 * a prop); a generated tree or bush whose trunk would stand in a placed prop, a rail or fence, or a placed person goes.
 */
function clearTrunks(
  generated: ScatterInstance[],
  fixed: ScatterInstance[],
  fixedColliders: StaticCollider[],
): ScatterInstance[] {
  const isTree = (i: ScatterInstance): boolean =>
    !!i.tree || isTreeType(i.asset);
  const isPerson = (i: ScatterInstance): boolean =>
    PEOPLE_ASSETS.includes(i.asset);
  const inBox = (c: StaticCollider, x: number, z: number): boolean => {
    if (c.kind !== 'box') return false;
    const cs = Math.cos(c.rot ?? 0);
    const sn = Math.sin(c.rot ?? 0);
    const dx = x - c.x;
    const dz = z - c.z;
    return (
      Math.abs(dx * cs - dz * sn) <= (c.hx ?? 0) + 0.15 &&
      Math.abs(dx * sn + dz * cs) <= (c.hz ?? 0) + 0.15
    );
  };
  const near = (a: ScatterInstance, b: ScatterInstance): boolean =>
    Math.hypot(a.x - b.x, a.z - b.z) < 0.6;
  const trunks = [...generated, ...fixed].filter(isTree);
  // What a generated tree must not grow through: a placed prop (a bench, a sign), a rail or fence, a placed person.
  const blocks = [
    ...fixed.filter((i) => !isTree(i)).flatMap(collidersOf),
    ...fixedColliders,
  ];
  const people = fixed.filter(isPerson);
  return generated.filter((i) => {
    if (isTree(i))
      return (
        !blocks.some((c) => inBox(c, i.x, i.z)) &&
        !people.some((p) => near(p, i))
      );
    if (isPerson(i) && trunks.some((t) => near(t, i))) return false;
    return !collidersOf(i).some((c) => trunks.some((t) => inBox(c, t.x, t.z)));
  });
}

export function collidersOf(inst: ScatterInstance): StaticCollider[] {
  if (inst.tree) return treeColliders(inst);
  const meta = getAssetMeta(inst.asset);
  const specs =
    meta.variantColliders?.[inst.variant % meta.variantColliders.length] ??
    meta.colliders;
  if (!specs) return [];
  const c = Math.cos(inst.rotY);
  const s = Math.sin(inst.rotY);
  const sx = inst.scale * (inst.sx ?? 1);
  const sy = inst.scale * (inst.sy ?? 1);
  const sz = inst.scale * (inst.sz ?? 1);
  return specs.map((col) => {
    const lx = (col.x ?? 0) * sx;
    const lz = (col.z ?? 0) * sz;
    const c0: StaticCollider = {
      kind: col.kind,
      // rotate (lx, lz) by rotY about +Y
      x: inst.x + lx * c + lz * s,
      z: inst.z - lx * s + lz * c,
      y: inst.y + (col.y ?? 0) * sy,
      r: col.r * inst.scale,
      h: (col.h ?? 0) * sy,
    };
    if (col.kind === 'box') {
      c0.hx = (col.hx ?? 0.5) * sx;
      c0.hz = (col.hz ?? 0.5) * sz;
      c0.rot = inst.rotY;
      c0.r = Math.hypot(c0.hx, c0.hz);
    }
    return c0;
  });
}

/**
 * The chunks of a set of keys, each once, as the scatter generates them (world/canopy-shadows.ts, world/far-forest.ts):
 * read from its `recent` ring, so nothing polls `cachedChunk` over every key still waiting (most never come: far off
 * the stage). A full look over the waiting keys at first and whenever more than RECENT chunks came in between.
 */
export class ChunkFeed {
  private pending = new Set<number>();
  private ready: number[] = [];
  private next = 0;
  private seen = -Infinity;
  /** The last chunk `take` returned. */
  cx = 0;
  cz = 0;

  /** `keys`: [cx, cz] pairs. */
  constructor(
    private scatter: ScatterField,
    keys: ArrayLike<number>,
  ) {
    for (let k = 0; k < keys.length; k += 2)
      this.pending.add(key(keys[k], keys[k + 1]));
  }

  /** The next waiting chunk that is generated (`cx`, `cz` say which), or undefined while none is. */
  take(): ScatterChunk | undefined {
    const s = this.scatter;
    const gen = s.generated;
    if (gen !== this.seen) {
      if (gen - this.seen > RECENT)
        for (const k of this.pending) {
          const cx = Math.floor(k / 65536) - 32768;
          const cz = (k % 65536) - 32768;
          if (s.cachedChunk(cx, cz)) this.ready.push(cx, cz);
        }
      else
        for (let g = this.seen; g < gen; g++) {
          const r = (g % RECENT) * 2;
          const cx = s.recent[r];
          const cz = s.recent[r + 1];
          if (this.pending.has(key(cx, cz))) this.ready.push(cx, cz);
        }
      this.seen = gen;
    }
    while (this.next < this.ready.length) {
      const cx = this.ready[this.next++];
      const cz = this.ready[this.next++];
      const k = key(cx, cz);
      // Taken already (listed twice), or pruned before its turn (it comes back when generated again).
      const chunk = this.pending.has(k) ? s.cachedChunk(cx, cz) : undefined;
      if (!chunk) continue;
      this.pending.delete(k);
      this.cx = cx;
      this.cz = cz;
      return chunk;
    }
    this.ready.length = this.next = 0;
    return undefined;
  }
}

function key(cx: number, cz: number): number {
  return (cx + 32768) * 65536 + (cz + 32768);
}
