import { setRoadLitter } from './road-litter';
import { puddleDepth } from '../puddles';
import { drivenLine, dryTrack } from './drying-line';
import { WEAR_TEX } from './road-wear';
import { Vector3 } from 'three';
import {
  decodeStreetSpace,
  type StreetSpacePoints,
} from './v2/street-space-bake';
import { hash3, hashString, Rng } from '../../../shared/rng';
import { mapSeason } from '../maps/shared/climate';
import { setPackSeason } from '../assets/builders/tree-packs';
import { setMapPaving } from '../engine/paving';
import { setRoadCanopy, setRoadTone } from '../engine/road-surface';
import type {
  BarrierRule,
  BuildingDef,
  MapDef,
  PathDef,
  SideRoadRail,
  ServiceLot,
  ServicePark,
  StageDef,
} from '../maps/shared/types';
import { dropRailRules } from './drop-rails';
import { roadSurfaceAt } from '../maps/shared/types';
import { SURFACES, type SurfaceId } from '../physics/surfaces';
import type {
  GroundProvider,
  GroundSample,
  StaticCollider,
} from '../physics/types';
import {
  BuildingIndex,
  buildingCollider,
  buildingInstances,
} from './buildings';
import {
  AnalyticTerrain,
  Heightfield,
  type TerrainSampler,
} from './heightfield';
import { RoadSlab } from './road-slab';
import { Roofs, roofZones } from './roofs';
import { BARE_TWINS } from '../trees/placement';
import { isTreeType } from '../trees/species';
import { culvertColliders, culvertStones } from './culverts';
import { landmarksOf, type Landmark } from './landmarks';
import {
  barrierColliders,
  barrierPoint,
  barrierRuns,
  frameAt,
  pathBarrierRuns,
  sideRoadRailRuns,
  type BarrierRun,
} from './barriers';
import { newPathQuery, PathNetwork } from './real-data';
import { newRoadQuery, Road, type RoadQuery } from './road';
import { inPolygon } from './v2/alignment';
import { stageLine } from './stage-line';
import {
  roadsideInstances,
  ScatterField,
  type ScatterInstance,
} from './scatter';
import { overheadSigns, type OverheadSigns } from './overhead-signs';
import {
  barrierLateral,
  barrierPlan,
  barrierPointInfo,
  lowWaterData,
  medianHandover,
} from './v2/mesh';
import { setLowWater } from './terrain-material';
import { ST_TUNNEL } from './v2/network';
import { stageSigns, type StageSigns } from './stage-signs';
import { nearestRoadPoint } from './road-distance';
import {
  aerialwayLayout,
  pylonInstances,
  type AerialwayLayout,
} from './aerialway';
import {
  powerNetwork,
  supportInstances,
  type PowerSupport,
  type PowerSpan,
} from './power-lines';
import {
  catenaryMasts,
  mastInstances,
  RAIL_KIND,
  type CatenaryMast,
} from './railways';
import { JUNCTION_ASPHALT, mouthCorners, type Junction } from './junctions';
import { streetDetail, type StreetDetail } from './street-detail';
import { goreCushions, goreWedges, inGore } from './gore';
import { onWheels, streetDressingInstances } from './street-dressing';
import {
  DECK_OVERHANG,
  PARAPET_H,
  PARAPET_T,
  PIER_GAP,
  SLAB_T,
  laneWalls,
  type LaneWallRow,
} from './portals';
import {
  cutWallColliders,
  retainingWallColliders,
  rockFaceColliders,
} from './cut-wall-colliders';
import { DECK_DEPTH, TerrainGenerator } from './terrain-gen';
import {
  bakeGroundMoisture,
  groundMoistureJob,
  type GroundMoisture,
} from './ground-moisture';
import { cornerFanInstances, PEOPLE_ASSETS } from './corner-fans';
import { dressForAir, settleLowFan } from './fan-variants';
import { setShirtStage } from '../assets/shirts/spectator-shirts';
import { stageTemps } from '../maps/shared/day-temperature';
import { airAtRise } from '../physics/tyre-temp';
import type { Season } from '../season';
import type { Weather } from '../weather';
import {
  serviceParkInstances,
  serviceParkOccupies,
  type ServiceParkLayout,
} from './service-park';
import { newLakeQuery } from './lakes';
import { netColliders, netInstances } from './v2/dressing';
import { yardInstances } from './v2/yards';
import type { NetField } from './v2/field';
import { worldT, type Network, type Way } from './v2/network';
import { WornEdges } from './v2/worn-edges';

/** How far from the stage road a person is checked for a barrier between them and it (`insideBarrier`, m). */
const INSIDE_BARRIER_REACH = 15;
/** A person counts as behind a barrier this far (m) past its centre line (a Jersey's half base + a step). */
const BARRIER_BEHIND = 0.7;
/** People assets of a service park (a park gate keeps them behind its row). */
const PARK_PEOPLE = new Set([
  'spectator',
  'photographer',
  'visitor',
  'marshal',
  'mechanic',
  'crew',
  'driver',
]);

/** A stage-road bridge this far above a street (m) spans it: the street's sidewalks run on beneath. */
const BENEATH_CLEARANCE = 3;

/**
 * Everything about a map that is not rendering: terrain, road, scatter,
 * colliders, stage layout. Implements the physics GroundProvider.
 * Safe to construct in tests (no DOM / WebGL).
 */
export interface Spawn {
  /** Ground position. */
  position: Vector3;
  /** Rotation about +Y (0 = facing +Z). */
  heading: number;
}

/** A bridge pier: column + cap beam under a deck (bridge-mesh.ts). */
export interface DeckPier {
  x: number;
  z: number;
  /** Bottom (a little below the ground) and top (underside of the girder). */
  y0: number;
  y1: number;
  /** Yaw of the deck direction (local +X along the deck). */
  rot: number;
  /** Column size along / across the deck (m). */
  length: number;
  width: number;
  /** false = a plain square column up to the soffit (portal piers), default: column + cap beam. */
  cap?: boolean;
}

export interface StageLayout {
  start: number;
  finish: number;
  /** Split distances along the road (excluding start/finish). */
  splits: number[];
}

/** Extra distance outside map bounds that is still rendered (horizon). */
export const RENDER_MARGIN = 260;

/** The tunnel echo fades in over this distance past a portal headwall (m). */
const ENCLOSURE_FADE = 10;

/** Where the car is in a portal (World.tunnelAt): the tunnel echo in game/audio.ts. */
export interface TunnelAcoustics {
  /** 0..1, faded in over ENCLOSURE_FADE m from each headwall. */
  enclosure: number;
  /** Distance to the left / right wall (m). */
  wallL: number;
  wallR: number;
  /** Portal length along the road (m). */
  length: number;
}

/** How far past a closed ramp's pavement a person standing in it steps onto the verge (m, `World.offRamp`). */
const RAMP_VERGE = 1.8;
/** Nothing of a service park stands within this of the stage road's pavement (m): its barrier stands there. */
const PARK_STAGE_PAD = 1.2;

export class World implements GroundProvider {
  readonly gen: TerrainGenerator;
  /**
   * The v2 network's side ways meeting the stage road as v1 junctions (`NetworkDef.sideMouths`): the map's v1 dressing -
   * rails' `skipJunctions`, closures, roadside rules, corner fans - leaves their mouths open.
   */
  readonly sideMouths: Junction[];
  /**
   * The side mouths that are dressed as junctions (closures, crowds, rails): none where the map keeps its paths
   * (`NetworkDef.pathsKept`), their v1 junctions are dressed as before.
   */
  private get dressingMouths(): Junction[] {
    return this.gen.net?.pathsKept ? [] : this.sideMouths;
  }
  /** The street space's baked heights (`NetworkDef.streetSpaceBake`) once loaded; `streetSpaceReady` settles then. */
  streetSpace?: Map<number, StreetSpacePoints[]>;
  readonly streetSpaceReady?: Promise<void>;
  /** Street space pieces the road network's build read from the bake and worked out itself (`__rally.world.streetSpaceStats`). */
  readonly streetSpaceStats = { baked: 0, live: 0 };
  /** The map's road (geometry: terrain carving, meshes, physics surface), whatever stage runs on it. */
  readonly road: Road;
  /** The stage driven in this world (MapDef.stages); the world itself is the same for every stage of the map. */
  readonly stageDef: StageDef;
  /**
   * The road as the stage drives it: `road`, or its reversed view for a `reverse` stage. Everything of the stage
   * event - timing, spawn, signs, fans, closures, event props, autopilot - measures distances along this one.
   */
  readonly stageRoad: Road;
  readonly heightfield: Heightfield;
  /** Uncached terrain sampling for whole-map placement work (see AnalyticTerrain). */
  readonly analytic: AnalyticTerrain;
  /** The road slabs: the drawn terrain is cut under every road ribbon (world/road-slab.ts). */
  readonly slab: RoadSlab;
  readonly scatter: ScatterField;
  readonly stage: StageLayout;
  /** Start / finish gantries, painted lines and split boards (stage-signs.ts, drawn by stage-sign-mesh.ts). */
  readonly signs: StageSigns;
  /** Overhead guide signs on steel gantries (overhead-signs.ts, drawn by gantry-mesh.ts). */
  readonly overheadSigns: OverheadSigns;
  /** Real-world maps: buildings placed from footprints (empty index otherwise). */
  readonly buildings: BuildingIndex;
  /** Hand-modelled landmarks (MapDef.landmarks): lots, buildings and props drawn by road-mesh. */
  readonly landmarks: Landmark[];
  /** Continuous barriers (MapDef.barriers): drawn by barrier-mesh.ts, solid via box colliders. */
  readonly barrierRuns: BarrierRun[];
  /** `map.barriers` + the derived drop rails (`map.dropRails`). */
  readonly barrierRules: BarrierRule[];
  /** Walls in the portal tunnels between the parkway lanes and the parkway (portals.ts laneWalls). */
  readonly laneWalls: LaneWallRow[][];
  /** City maps (MapDef.cityStreets): where the streets have kerbs / sidewalks / crosswalks / lamps. */
  readonly streetDetail?: StreetDetail;
  /** Power line supports + spans (MapDef.pylons / powerLines): instances here, cables by power-line-mesh.ts. */
  readonly power?: { supports: PowerSupport[]; spans: PowerSpan[] };
  /** Cable cars (MapDef.aerialways): pylon instances here, ropes + cabins by aerialway-mesh.ts. */
  readonly aerialways: AerialwayLayout[] = [];
  /** Catenary masts of the electrified railways (instances here, wires by rail-mesh.ts). */
  readonly catenary: CatenaryMast[] = [];
  /** Piers under the decks of other roads (drawn by bridge-mesh.ts, solid). */
  readonly piers: DeckPier[];
  /** Landmarks that lay loose stones (`Landmark.stones`). */
  private stony: Landmark[] = [];
  /** Raised ground of the landmarks (kerbs, sidewalks): the physical height there. */
  private groundFns: ((x: number, z: number) => number)[] = [];
  /** Paved ground of the landmarks (a gravel courtyard, a court): the surface there. */
  private surfaceFns: ((x: number, z: number) => SurfaceId | undefined)[] = [];
  private splatTmp = new Float32Array(4);
  private moistureMap?: GroundMoisture;
  /** Fan groups in the corners (MapDef.cornerFans, world/corner-fans.ts), also in `scatter`. */
  readonly cornerFans: ScatterInstance[];
  /** Service park beside the start (StageDef.servicePark, world/service-park.ts), also in `scatter`. */
  readonly servicePark?: ServiceParkLayout;
  /** StageDef.servicePark with its stage-placed lots (`ServicePark.placed`) set on their streets, in `lots`. */
  readonly parkDef?: ServicePark;

  /** Ground moisture texture for the grass tint (baked on first use, world/ground-moisture.ts). */
  get moisture(): GroundMoisture {
    return (this.moistureMap ??= bakeGroundMoisture(this.gen, this.map));
  }

  /** `moisture` as a time-sliced job (same result, cached the same way). */
  *moistureJob(): Generator<void, GroundMoisture> {
    return (this.moistureMap ??= yield* groundMoistureJob(this.gen, this.map));
  }

  /** The map: its world is the same for every stage. */
  readonly map: MapDef;
  /** `StageDef.line`: the network ways the stage drives (else the network's stage road). */
  private readonly driven?: Set<Way>;

  constructor(
    base: MapDef,
    stage?: StageDef | string,
    /** Thin the deep woods (`ScatterRule.deep`); the game's free drive does not. */
    thinDeep = true,
    /** The run's time of day, weather and season, for what the people wear (default: the stage's own, dry). */
    crowd?: { hour?: number; weather?: Weather; season?: Season },
  ) {
    this.stageDef =
      typeof stage === 'object'
        ? stage
        : (base.stages.find((s) => s.id === stage) ?? base.stages[0]);
    setShirtStage(this.stageDef.id);
    const map = base;
    this.map = map;
    this.gen = new TerrainGenerator(map);
    const bake = map.network?.streetSpaceBake;
    if (bake)
      // (a missing or broken file: the road network works the points out itself)
      this.streetSpaceReady = bake()
        .then((bytes) => {
          this.streetSpace = decodeStreetSpace(bytes);
        })
        .catch(() => {});
    this.road = this.gen.road;
    this.sideMouths =
      this.gen.net && map.network?.sideMouths
        ? netJunctions(this.gen.net, this.road)
        : [];
    const line = this.stageDef.line;
    if (line && this.gen.net) {
      const l = stageLine(map, this.gen.net, line);
      this.stageRoad = l.road;
      this.driven = new Set(l.ways);
    } else
      this.stageRoad = this.stageDef.reverse ? this.road.reversed() : this.road;
    const timing = this.stageDef.timing;
    const finish = this.stageRoad.length - timing.finishFromEnd;
    const start = timing.start;
    const splits: number[] = [];
    for (let i = 1; i <= timing.splits; i++)
      splits.push(start + ((finish - start) * i) / (timing.splits + 1));
    this.stage = { start, finish, splits };
    this.slab = new RoadSlab(this.gen, map);
    this.heightfield = new Heightfield(this.gen);
    this.analytic = new AnalyticTerrain(this.gen);
    this.landmarks = landmarksOf(map);
    // The drawn terrain is cut under the road slabs and under the landmarks' layers laid level with the ground (the
    // deeper cut), plus the map's own cut at walls (`terrain.meshSink`).
    const cuts = this.landmarks.flatMap((l) => l.meshSink?.() ?? []);
    const meshSink = map.terrain.meshSink;
    const levelled = (x: number, z: number): number => this.gen.height(x, z);
    // v2 maps: the network's own slab cut (NetField.meshSink: same rules on the solved sections) replaces the ribbon slab
    const netField = this.gen.netField;
    // (the stage's median Jersey handed on from the carriageway beside: before any barrier is planned)
    if (netField) medianHandover(netField.net, netField);
    // (on the kept v1 land, `stageKept`, the v1 ribbons' slab cut, and the drawn land down under the network's paving)
    const slabSink = netField
      ? (x: number, z: number) =>
          this.gen.keptLand
            ? Math.max(
                this.slab.sink(x, z),
                netField.coverSink(x, z, this.gen.height(x, z)),
              )
            : this.gen.meetSink(x, z, netField.meshSink(x, z))
      : (x: number, z: number) => this.slab.sink(x, z);
    if (netField && map.network?.wornEdges)
      netField.net.worn = new WornEdges(
        netField.net,
        netField,
        this.road,
        levelled,
        map.network.wornEdges,
        map.network.pathsKept ? this.gen.paths : undefined,
      );
    const worn = netField?.net.worn;
    if (worn) this.gen.beforeSink = (x, z) => worn.layNear(x, z);
    const roadSink = worn
      ? (x: number, z: number) => Math.max(slabSink(x, z), worn.sink(x, z))
      : slabSink;
    this.gen.sink =
      cuts.length || meshSink
        ? (x, z) => {
            let s = roadSink(x, z);
            for (const c of cuts) s = Math.max(s, c(x, z));
            return meshSink ? s + meshSink(x, z, levelled) : s;
          }
        : roadSink;
    const rails = this.gen.railPaths();
    this.buildings = new BuildingIndex(
      (map.buildings ?? []).filter(
        (b) =>
          !this.landmarks.some((l) => l.replaces(b)) &&
          !(rails.length && this.onTrackBed(b)) &&
          !(this.gen.netField && this.onNetRoad(b)),
      ),
    );
    // City maps: the built-up cover read lot by lot (TerrainGenerator.yardSplat).
    if (map.terrain.lotYards)
      this.gen.buildingDistance = (x, z) => this.buildings.distance(x, z, 16);
    const b = { ...map.bounds, ...map.scatterBounds };
    const m = RENDER_MARGIN * 0.6;
    const parkDef = (this.parkDef =
      this.stageDef.servicePark && this.placeLots(this.stageDef.servicePark));
    const parkQ = newPathQuery();
    const parkLq = newLakeQuery();
    const parkPlans = new Map<number, ReturnType<typeof barrierPlan>>();
    if (parkDef)
      this.servicePark = serviceParkInstances(parkDef, {
        road: this.stageRoad,
        start,
        height: (x, z) => this.analytic.height(x, z),
        seed: hashString(this.stageDef.id),
        country: map.country,
        blocked: (x, z, r, paved) =>
          // (nothing of the park on the stage road's pavement or its barrier: a lot across its Jersey; a kept v1 stage
          // road, `stageKept`, is v1's own check, so the park stands as it did)
          (!this.gen.keptLand &&
            this.isDriven(
              this.gen.netField?.pavingWay(x, z, r + PARK_STAGE_PAD)?.w,
            )) ||
          // (nor on the stage's side of a barrier beside it: a grass strip inside the median Jersey)
          this.insideBarrier(x, z, parkPlans) ||
          this.buildings.contains(x, z, r) ||
          this.landmarks.some((l) => l.occupies(x, z, r)) ||
          (!paved &&
            !!this.gen.paths?.query(x, z, parkQ).found &&
            parkQ.distance < parkQ.halfWidth + r) ||
          (!!this.gen.channels?.query(x, z, parkQ).found &&
            parkQ.distance < parkQ.halfWidth + r + 2) ||
          (!!this.gen.lakes?.query(x, z, parkLq) && parkLq.sd < r + 2),
      });
    // Nobody stands past a park gate (ServicePark.gates).
    if (this.servicePark && parkDef?.gates?.length)
      this.servicePark.instances = this.servicePark.instances.filter(
        (i) => !PARK_PEOPLE.has(i.asset) || !this.pastGate(i.x, i.z),
      );
    // Pack trees and shrubs wear the map's season (shared materials: set before anything is built).
    setPackSeason(mapSeason(map.environment));
    setRoadTone(map.road.tone ?? 1);
    setRoadCanopy(!map.road.noCanopyShade);
    setMapPaving(map.road.paving);
    setRoadLitter(
      map.road.roadLitter,
      this.roadSpawn(this.stage.start).position.y,
    );
    this.scatter = new ScatterField(
      this.analytic,
      this.road,
      map.seed,
      // Rules for other seasons (`season`) are left out.
      map.scatter.filter(
        (r) => !r.season || r.season.includes(mapSeason(map.environment)),
      ),
      (x, z) =>
        x > b.minX - m && x < b.maxX + m && z > b.minZ - m && z < b.maxZ + m,
      (x, z, roadGap = 1) =>
        map.terrain.flatAreas.some(
          (f) => Math.hypot(x - f.x, z - f.z) < f.radius + 4,
        ) ||
        this.buildings.contains(x, z, 1.5) ||
        this.landmarks.some((l) => l.occupies(x, z, 1.5)) ||
        // No trees hanging into an underpass trench.
        this.gen.inUnderpassTrench(x, z) ||
        // v2: nothing on a road section, junction or sidewalk corner (+ a metre).
        !!this.gen.netField?.occupied(x, z, roadGap, true) ||
        // A surveyed stage's low spots: the deep middle stays open water (grass only at the shallow edge).
        (this.gen.netField?.holeWater(x, z, 1) ?? 0) > 0.015 ||
        // v2: nor on a retaining wall's top
        !!this.gen.netField?.onWallTop(x, z, 0.8) ||
        // Nothing grows on a culvert's walls or in its gully.
        this.gen.nearCulvert(x, z, 2.5) ||
        // Nothing grows on a service park's level lot.
        (!!parkDef && serviceParkOccupies(parkDef, x, z, 3)),
      this.heightfield,
      {
        landcover: this.gen.landcover,
        thinDeep,
        paths: this.gen.paths,
        channels: this.gen.channels,
        lakes: this.gen.lakes,
        ditchBank: (ci, along) =>
          this.gen.ditchOf(ci)
            ? this.gen.channelBankHeight(ci, along)
            : undefined,
        cropAt: (x, z) => this.gen.cropAt(x, z),
        tilledAt: map.terrain.tilled && ((x, z) => this.gen.tilledAt(x, z)),
        fieldEdgeAt: (x, z) => this.gen.fieldEdgeAt(x, z),
        fieldAngle: map.landcover?.fields?.angle,
        stageId: map.id,
        treeSetback: map.treeSetback,
        openGround: map.openGround,
        treeCrownClear: map.treeCrownClear,
        treeCrownHigh: map.treeCrownHigh,
        heroTrees: map.heroTrees,
        grassCover: map.grassCover,
        // v2: nothing on or under a deck's structure.
        dropAt: this.gen.netField
          ? (x, z) => this.gen.netField!.net.overDeck(x, z)
          : undefined,
        roadwayAt: this.gen.netField
          ? (x, z) => this.gen.netField!.roadwayAt(x, z)
          : undefined,
        // (read when the scatter streams in, after the runs are built below)
        railAt: (along, side) => {
          let o = -1;
          for (const r of this.barrierRuns ?? [])
            if (
              r.path === undefined &&
              r.rule.kind === 'guardrail' &&
              r.side === side &&
              along >= r.from &&
              along <= r.to
            )
              o = Math.max(o, r.rule.offset);
          return o;
        },
        // Carved below the land on a rock cut stretch: its face, or the laid-back bank above a deep one.
        cutAt:
          map.road.rockCuts || map.road.earthCuts
            ? (x, z, q, crown) => {
                const nat = this.gen.naturalHeight(x, z);
                const depth = nat - this.gen.height(x, z);
                if (depth < 0.4) return 0;
                // A low retaining wall: bushes in the grass strip in front of it and on the bank above, only its own
                // footprint clear.
                const wall = this.gen.rockCutWall(q.along, q.lateral);
                if (wall) {
                  const face = q.halfWidth + wall.offset;
                  return q.distance > face - 0.4 && q.distance < face + 2.4
                    ? 1
                    : 0;
                }
                const rise = nat - q.height;
                return (
                  Math.max(
                    this.gen.rockCutWeightAt(x, z, rise, q.along, q.lateral),
                    // (a covered earth face: bushes and stems root on it)
                    crown || this.gen.earthCover(q.along, q.lateral) !== 'bare'
                      ? 0
                      : this.gen.earthCutWeightAt(
                          x,
                          z,
                          rise,
                          q.along,
                          q.lateral,
                        ),
                  ) * Math.min(1, (depth - 0.4) / 0.8)
                );
              }
            : undefined,
      },
    );
    const crowdQ = newPathQuery();
    const fanQ = newPathQuery();
    const fanLq = newLakeQuery();
    const fanRq = newRoadQuery();
    // People: low fans as the ground allows, everyone dressed for the air where they are (colder higher up).
    const climate = stageTemps(
      { ...this.stageDef, environment: map.environment },
      crowd?.hour ?? map.environment.timeOfDay,
      crowd?.season,
      0,
      crowd?.weather,
    );
    const grid = this.road.at(this.stage.start);
    const gridY = this.analytic.height(grid.x, grid.z);
    const turnOut = (inst: ScatterInstance): void => {
      settleLowFan(inst, (x, z) => this.analytic.height(x, z));
      dressForAir(inst, airAtRise(climate.air, inst.y - gridY));
    };
    // (the ramps meeting the stage road: closed, a person standing in one steps off it, `offRamp`)
    const ramps = new Set(this.netMouths().map((m) => m.w.index));
    // (barrier plans of the ways beside the stage, `insideBarrier`)
    const plans = new Map<number, ReturnType<typeof barrierPlan>>();
    const fans = this.stageDef.cornerFans;
    this.cornerFans = fans
      ? cornerFanInstances(
          this.stageRoad,
          (x, z) => this.analytic.height(x, z),
          fans,
          map.seed,
          this.stageJunctions(),
          (x, z) =>
            map.terrain.flatAreas.some(
              (f) => Math.hypot(x - f.x, z - f.z) < f.radius + 4,
            ) ||
            this.buildings.contains(x, z, 1) ||
            this.landmarks.some((l) => l.occupies(x, z, 1)) ||
            (!!this.gen.paths?.query(x, z, fanQ).found &&
              fanQ.distance < fanQ.halfWidth + 1) ||
            (!!this.gen.channels?.query(x, z, fanQ).found &&
              fanQ.distance < fanQ.halfWidth + 3) ||
            (!!this.gen.lakes?.query(x, z, fanLq) && fanLq.sd < 3) ||
            this.onRockFace(x, z, fanRq) ||
            this.onOtherCarriageway(x, z, this.analytic.height(x, z), ramps) ||
            this.insideBarrier(x, z, plans),
          // A park with its own press (`ServiceLot.press`) has the photographers at the start line.
          parkDef?.lots.some((l) => l.press !== undefined)
            ? { finish: this.stage.finish }
            : { start: this.stage.start, finish: this.stage.finish },
          map.country,
        ).filter((f) => !this.pastGate(f.x, f.z))
      : [];
    for (const inst of [
      ...roadsideInstances(
        this.road,
        this.analytic,
        map.roadside,
        map.seed,
        [...this.gen.junctions, ...this.dressingMouths],
        this.gen.paths,
        map.country,
      ),
      // (the stage's own rows: along its road, past its ramps' mouths)
      ...roadsideInstances(
        this.stageRoad,
        this.analytic,
        this.stageDef.roadside ?? [],
        map.seed,
        this.stageJunctions(),
        this.gen.paths,
        map.country,
      ),
      ...this.cornerFans,
    ]) {
      // A lamp post in a portal would stand up through the slab (the portal has its own strip lights).
      if (
        (inst.asset === 'street_lamp' || inst.asset === 'cobra_lamp') &&
        this.gen.portals.inside(inst.x, inst.z)
      )
        continue;
      // No roadside tree or bush growing through a landmark (a gate tower, a block of flats), a house or a paved lot.
      if (
        isTreeType(inst.asset) &&
        (this.landmarks.some(
          (l) =>
            l.occupies(inst.x, inst.z, 0.5) || !!l.surfaceAt?.(inst.x, inst.z),
        ) ||
          this.buildings.contains(inst.x, inst.z, 0.5) ||
          // (v2: nor on a network road, junction or mouth: the hotel street's walnut at Vodno's 450 m)
          !!this.gen.netField?.occupied(inst.x, inst.z, 1))
      )
        continue;
      // (v2 under the map's own stage ribbon: nothing stands on a network lane beside the stage road or on a landmark's
      // asphalt - the marker posts and hairpin chevrons of the road's edge where a junction's lanes run on from it, Vodno's
      // big hairpin; a crowd may stand on a car park, Vodno's Vidikovec)
      // (not under `stageKept`: the v1 rows stand where they stood)
      if (
        this.gen.net?.stageRibbon &&
        !this.gen.net.stageKept &&
        (this.gen.netField?.occupied(inst.x, inst.z, 0.2, false, true) ||
          (!PEOPLE_ASSETS.includes(inst.asset) &&
            this.landmarks.some(
              (l) => l.surfaceAt?.(inst.x, inst.z) === 'tarmac',
            )))
      )
        continue;
      // No crowd standing in a house or trampling a dug garden bed (a crowd spot in a village).
      if (
        PEOPLE_ASSETS.includes(inst.asset) &&
        (this.buildings.contains(inst.x, inst.z, 0.5) ||
          this.gen.tilledAt(inst.x, inst.z))
      )
        continue;
      // No crowd standing on another carriageway / parkway lane beside the stage road.
      if (PEOPLE_ASSETS.includes(inst.asset) && this.gen.paths) {
        const q = this.gen.paths.query(inst.x, inst.z, crowdQ, 'tarmac', (pi) =>
          this.gen.isCarriageway(pi),
        );
        if (q.found && q.distance <= q.halfWidth + 0.5) continue;
      }
      // (road engine v2: the parkway's other carriageway - both stages of one map share it - at the person's level)
      if (
        PEOPLE_ASSETS.includes(inst.asset) &&
        (this.onOtherCarriageway(inst.x, inst.z, inst.y, ramps) ||
          this.insideBarrier(inst.x, inst.z, plans))
      )
        continue;
      // ... nor in a closed ramp's lanes: onto its verge on the side away from the stage road, or none
      if (
        PEOPLE_ASSETS.includes(inst.asset) &&
        ramps.size &&
        !this.offRamp(inst, ramps)
      )
        continue;
      // Bushes on top of a retaining wall stand on its ground, not on the carve under it.
      const top = this.gen.wallGroundAt(inst.x, inst.z);
      if (top !== undefined) inst.y = Math.max(inst.y, top);
      turnOut(inst);
      this.scatter.addFixed(inst, top !== undefined);
    }
    for (const inst of this.propInstances()) this.scatter.addFixed(inst);
    // v2: lamps, street trees, parked cars, signals from the templates; barriers, parapets, walls, piers are solid.
    if (this.gen.net && this.gen.netField) {
      for (const inst of netInstances(
        this.gen.net,
        this.gen.netField,
        map.seed,
        (x, z, r) => this.buildings.contains(x, z, r),
      ))
        this.scatter.addFixed(inst);
      const yards = map.network?.yards;
      if (yards) {
        const pq = newPathQuery();
        const rq = newRoadQuery();
        const clear = yards.clear;
        const paths = this.gen.paths;
        for (const inst of yardInstances(
          this.gen.net,
          this.gen.netField,
          yards,
          map.seed,
          (x, z, r) =>
            this.buildings.contains(x, z, r) ||
            this.landmarks.some((l) => l.homeNear?.(x, z, r)),
          (x, z, r) => {
            // (the v1 lanes, ditches and the railway beside the network's streets)
            paths?.query(x, z, pq);
            return (
              (pq.found && pq.distance <= pq.halfWidth + r) ||
              (clear !== undefined &&
                this.road.query(x, z, rq).found &&
                rq.distance < clear + r) ||
              this.landmarks.some((l) => l.occupies(x, z, r))
            );
          },
        ))
          this.scatter.addFixed(inst);
      }
      for (const c of netColliders(this.gen.net, this.gen.netField))
        this.scatter.addFixedCollider(c);
    }
    // a surveyed stage's low spots hold water on the grass shoulder too (every other map clears them)
    setLowWater(this.gen.net ? lowWaterData(this.gen.net) : undefined);
    if (map.realTrees) this.scatter.addRealTrees(map.realTrees);
    for (const inst of this.servicePark?.instances ?? []) {
      turnOut(inst);
      this.scatter.addFixed(inst);
    }
    const bq = newPathQuery();
    const ba = { x: 0, z: 0 };
    const bb = { x: 0, z: 0 };
    const lanesNet = this.gen.paths;
    this.laneWalls = lanesNet
      ? this.gen.portals.list.flatMap((p) =>
          laneWalls(p, lanesNet, (pi) => this.gen.isParkwayLane(pi)),
        )
      : [];
    // Gore wedges between the stage road and a ramp leaving / joining it (hatched paint): no barrier on them - it
    // starts at the wedge's nose, behind the crash cushion.
    const wedges =
      map.goreAreas && this.gen.paths
        ? goreWedges(this.road, this.gen.paths, map.gorePathsFromX)
        : [];
    // A barrier on a tunnel wall's line: the wall is the barrier there.
    const onLaneWall = (x: number, z: number): boolean =>
      this.laneWalls.some((run) =>
        run.some((r) => Math.hypot(r.x - x, r.z - z) < 1.6),
      );
    const net = this.gen.paths;
    // A junction mouth on the median side (the opposite carriageway runs right there) does not open the median
    // barrier: a street cannot reach the stage road through the other carriageway.
    const cq = newPathQuery();
    const mouths: { along: number; width: number; side: 1 | -1 }[] =
      this.gen.junctions.filter((j) => {
        if (!net) return true;
        const f = this.road.at(j.along);
        const lat = j.side * (f.halfWidth + 3);
        net.query(
          f.x + f.tz * lat,
          f.z - f.tx * lat,
          cq,
          'tarmac',
          (qi) =>
            !net.paths[qi].bridge &&
            /^(motorway|trunk)$/.test(net.paths[qi].kind),
        );
        return !(cq.found && cq.distance <= cq.halfWidth + 1);
      });
    // (`NetworkDef.sideMouths`: the network's side ways open the map's rails as v1's junctions do)
    mouths.push(...this.dressingMouths);
    // The map's own rails, then the derived ones where the valley side drops away (the map's win).
    this.barrierRules = [
      ...(map.barriers ?? []),
      ...(map.dropRails
        ? dropRailRules(
            this.road,
            (x, z) => this.gen.height(x, z),
            map.dropRails,
            map.barriers ?? [],
            map.road.shoulder,
          )
        : []),
    ];
    // (the map's own stage ribbon: a stage mouth's paving and the sidewalks turning its corners take the road's edge -
    // the edge strip ran on beside a corner's sidewalk, a pale band and a bare seam between it and the road, Vodno 117 m)
    const v2 = this.gen.net;
    const inMouth =
      v2?.stageRibbon &&
      ((x: number, z: number): boolean =>
        v2.junctions.some(
          (j) =>
            j.mouth !== undefined &&
            x > j.minX - 6 &&
            x < j.maxX + 6 &&
            z > j.minZ - 6 &&
            z < j.maxZ + 6 &&
            (inPolygon(j.poly, x, z) ||
              j.corners.some((c) => inPolygon(c.poly, x, z))),
        ));
    const onPaths =
      net &&
      ((x: number, z: number, along: number): boolean => {
        if (onLaneWall(x, z) || inGore(wedges, x, z)) return true;
        // The opposite carriageway is what the median barrier separates: only ramps / streets break a run.
        net.query(
          x,
          z,
          bq,
          'tarmac',
          (qi) =>
            !net.paths[qi].bridge &&
            !/^(motorway|trunk)$/.test(net.paths[qi].kind),
        );
        if (
          !bq.found ||
          bq.distance > bq.halfWidth - 0.3 ||
          Math.abs(
            this.gen.pathHeight(bq.path, bq.along) - this.road.at(along).y,
          ) >= 1.5
        )
          return false;
        // On a city map a street alongside is a separate roadway (a service road hugging the parkway): the rail
        // stands between them; only ramps / parkway lanes merge in.
        const bp = net.paths[bq.path];
        if (map.cityStreets && !bp.parkwayLane && !/_link$/.test(bp.kind))
          return false;
        // Only a road running alongside (a merge lane); a street crossing the line (a junction stub) does not.
        const L = net.lengths[bq.path];
        net.pointAt(bq.path, Math.max(0, bq.along - 2), ba);
        net.pointAt(bq.path, Math.min(L, bq.along + 2), bb);
        const f = this.road.at(along);
        const bl = Math.hypot(bb.x - ba.x, bb.z - ba.z) || 1;
        return (
          Math.abs(((bb.x - ba.x) * f.tx + (bb.z - ba.z) * f.tz) / bl) > 0.8
        );
      });
    this.barrierRuns = barrierRuns(
      this.road,
      this.barrierRules,
      mouths,
      inMouth || onPaths
        ? (x, z, along) =>
            (inMouth ? inMouth(x, z) : false) ||
            (onPaths ? onPaths(x, z, along) : false)
        : undefined,
    );
    if (map.pathBarriers && this.gen.paths)
      this.barrierRuns.push(
        ...pathBarrierRuns(
          this.gen.paths,
          this.road,
          (pi) => !!this.gen.paths!.paths[pi].bridge,
          map.pathBarriers,
          // (not under the slab: the walls there are down in the trench)
          (x, z) =>
            (this.gen.plazas.inside(x, z, 1) &&
              !this.gen.portals.inside(x, z)) ||
            onLaneWall(x, z),
          (pi) => this.gen.isParkwayLane(pi),
        ),
      );
    if (map.sideRoadRails && this.gen.net && map.network?.sideMouths)
      this.barrierRuns.push(
        ...netSideRoadRails(
          this.gen.net,
          this.road,
          this.analytic,
          map.sideRoadRails,
        ),
      );
    else if (map.sideRoadRails && this.gen.paths)
      this.barrierRuns.push(
        ...sideRoadRailRuns(this.gen.paths, this.road, map.sideRoadRails),
      );
    for (const c of barrierColliders(
      { road: this.road, net: this.gen.paths },
      this.analytic,
      this.barrierRuns,
    ))
      this.scatter.addFixedCollider(c);
    for (const inst of this.junctionInstances()) this.scatter.addFixed(inst);
    if (map.pylons?.length && map.powerLines?.length) {
      this.power = powerNetwork(map.pylons, map.powerLines);
      const seen = new Set<string>();
      for (const inst of supportInstances(this.power.supports, (x, z) =>
        this.analytic.height(x, z),
      )) {
        const k = `${Math.round(inst.x)},${Math.round(inst.z)}`;
        if (seen.has(k)) continue;
        seen.add(k);
        this.scatter.addFixed(inst);
      }
    }
    for (const def of map.aerialways ?? []) {
      const lay = aerialwayLayout(def, (x, z) => this.analytic.height(x, z));
      this.aerialways.push(lay);
      for (const inst of pylonInstances(lay)) this.scatter.addFixed(inst);
    }
    if (rails.length) {
      const electrified = rails.filter((_, i) => map.railways![i]?.electrified);
      this.catenary = catenaryMasts(
        this.gen.paths!,
        electrified,
        rails,
        (x, z) => this.mastBlocked(x, z),
      );
      for (const inst of mastInstances(this.catenary, (x, z) =>
        this.analytic.height(x, z),
      ))
        this.scatter.addFixed(inst);
    }
    // (a network map, world/v2/: its streets draw their own kerbs; only the hand-placed links are laid here)
    const streetNet =
      this.gen.paths ?? (map.network ? new PathNetwork([]) : undefined);
    if (map.cityStreets && streetNet) {
      const near = nearestRoadPoint(this.road, 12, map.cityStreets.until);
      this.streetDetail = streetDetail(map.cityStreets, {
        road: this.road,
        net: streetNet,
        roadDistance: (x, z) => near(x, z).d,
        blocked: (x, z, r) => this.buildings.contains(x, z, r),
        underpass: (pi, a) => this.beneathStage(pi, a),
        skip: (pi) => this.gen.isParkwayLane(pi) || !!streetNet.paths[pi].bare,
        deck: (pi) => this.gen.isPortalDeck(pi),
        plaza: this.gen.plazas.empty
          ? undefined
          : (x, z, pad) => this.gen.plazas.inside(x, z, pad),
        plazaCrosswalks: !!map.plazaCrosswalks?.length,
        core: this.gen.plazas.empty
          ? undefined
          : (x, z, pad) => this.gen.plazas.insideCore(x, z, pad),
        corners: mouthCorners(
          this.gen.junctions.filter(
            (j) =>
              j.surface === 'tarmac' &&
              !!JUNCTION_ASPHALT[roadSurfaceAt(map.road, j.along).texture] &&
              !this.gen.plazas.inside(j.x, j.z, 2),
          ),
          this.road,
          streetNet,
        ),
      });
    }
    if (map.streetDressing)
      for (const inst of streetDressingInstances(map.streetDressing, {
        seed: map.seed,
        country: map.country,
        road: this.road,
        net: this.gen.paths,
        junctions: this.gen.junctions,
        closureRow: (j) => this.closureRows.get(j),
        // The ground, not the top surface: under a stage-road span `analytic` is the deck.
        height: (x, z) => this.gen.height(x, z),
        pathHeight: (pi, a) => this.gen.pathHeight(pi, a),
        blocked: (x, z, r) =>
          this.buildings.contains(x, z, r) || this.keptClear(x, z),
        streetDetail: this.streetDetail,
        paved: (x, z) => this.gen.plazas.inside(x, z, 1),
        islands: this.gen.plazas.islands,
        signals: map.plazaSignals,
        trees: map.plazaTrees,
        streetTrees: map.streetTrees,
        islandTop: (x, z) =>
          this.gen.plazas.surface(x, z) ?? this.gen.height(x, z),
        sidewalk: map.cityStreets?.sidewalk ?? 1.5,
        lampEvery: map.cityStreets?.lampEvery ?? 0,
      }))
        this.scatter.addFixed(inst);
    for (const inst of goreCushions(wedges, (x, z) =>
      this.analytic.height(x, z),
    ))
      this.scatter.addFixed(inst);
    this.hasDecks = this.gen.hasDecks;
    this.piers = this.deckPiers();
    for (const c of this.pierColliders(this.piers))
      this.scatter.addFixedCollider(c);
    for (const c of this.parapetColliders()) this.scatter.addFixedCollider(c);
    for (const c of cutWallColliders(this.road, this.gen, map.road))
      this.scatter.addFixedCollider(c);
    for (const c of retainingWallColliders(this.road, this.gen, map.road))
      this.scatter.addFixedCollider(c);
    for (const c of rockFaceColliders(this.road, this.gen, map.road))
      this.scatter.addFixedCollider(c);
    for (const bd of this.buildings.buildings) {
      if (bd.kind) {
        // Mesh building (building-mesh.ts draws it): only its collider goes into the scatter chunks.
        this.scatter.addFixedCollider(buildingCollider(bd, this.analytic));
      } else {
        for (const inst of buildingInstances(
          bd,
          this.analytic,
          map.id === 'galichica' || map.id === 'petralica',
          this.roadNear(bd.x, bd.z, bd.along),
        ))
          this.scatter.addFixed(inst);
      }
    }

    for (const landmark of this.landmarks) {
      for (const c of landmark.colliders(this.analytic))
        this.scatter.addFixedCollider(c);
      for (const inst of landmark.instances(this.analytic))
        this.scatter.addFixed(inst);
      const lift = landmark.groundOverride?.(this.analytic);
      if (lift) this.groundFns.push(lift);
      if (landmark.stones) this.stony.push(landmark);
      if (landmark.surfaceAt)
        this.surfaceFns.push(landmark.surfaceAt.bind(landmark));
    }

    for (const c of culvertColliders(this.gen.culverts))
      this.scatter.addFixedCollider(c);
    for (const inst of culvertStones(this.gen.culverts, this.analytic))
      this.scatter.addFixed(inst);

    this.signs = stageSigns(
      { ...map, barriers: this.barrierRules },
      this.stageRoad,
      this.analytic,
      this.stage,
      !!this.stageDef.reverse,
      this.stageDef.finishSign,
      this.gen.net && this.gen.netField
        ? (along, side) =>
            lineBarrierInfo(
              this.gen.net!,
              this.gen.netField!,
              this.stageRoad,
              this.road,
              along,
              side,
            )
        : undefined,
      this.stageDef.boardGap,
    );
    for (const c of this.signs.colliders) this.scatter.addFixedCollider(c);
    // The arch blowers' generators (stage-signs.ts).
    for (const p of this.signs.props)
      this.scatter.addFixed({
        asset: p.asset,
        variant: 0,
        x: p.x,
        y: this.analytic.height(p.x, p.z),
        z: p.z,
        rotY: p.rotY,
        scale: 1,
        tiltX: 0,
        tiltZ: 0,
      });
    for (const b of this.signs.finishBoards)
      this.scatter.addFixed({
        asset: 'finish_board',
        variant: 0,
        x: b.x,
        y: this.analytic.height(b.x, b.z),
        z: b.z,
        rotY: b.rotY,
        scale: 1,
        tiltX: 0,
        tiltZ: 0,
      });
    const v2net = this.gen.net;
    const v2field = this.gen.netField;
    this.overheadSigns = overheadSigns(
      map,
      this.road,
      this.analytic,
      this.gen.paths,
      this.gen.junctions,
      v2net && v2field
        ? (along, side) =>
            barrierLateral(
              v2net,
              v2field,
              v2net.stage,
              along,
              side === 1 ? 0 : 1,
            )
        : undefined,
      v2field ? (x, z) => v2field.onPaving(x, z) : undefined,
    );
    for (const c of this.overheadSigns.colliders)
      this.scatter.addFixedCollider(c);
  }

  /** A placeholder building (centre or a corner) standing on a railway's bed: OSM / ML footprints of wagons, sheds over the tracks. */
  private onTrackBed(b: BuildingDef): boolean {
    const net = this.gen.paths!;
    const q = newPathQuery();
    const rail = (pi: number) => net.paths[pi].kind === RAIL_KIND;
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    for (const [u, v] of [
      [0, 0],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const x = b.x + (u * b.w * c - v * b.d * s) / 2;
      const z = b.z + (u * b.w * s + v * b.d * c) / 2;
      if (net.query(x, z, q, undefined, rail).found && q.distance < q.halfWidth)
        return true;
    }
    return false;
  }

  /**
   * v2: the probe height for a surface query. A blind probe (spawns, picks, tests) on the stage road keeps the stage road
   * (a street deck above it is not where a car spawns), elsewhere the top surface.
   */
  private blindLimit(x: number, z: number, fromY: number): number {
    if (fromY !== Infinity) return fromY;
    if (this.driven) {
      const d = this.stageRoad.query(x, z, this.blindQ);
      if (d.found && d.distance <= d.halfWidth + 1) return d.height;
    }
    const q = this.road.query(x, z, this.blindQ);
    return q.found && q.distance <= q.halfWidth + 1 ? q.height : Infinity;
  }
  private blindQ = newRoadQuery();
  /** v2: a road surface `h` is the one to use against the terrain `ground` for a probe from `limit`. */
  private nearTop(h: number, ground: number, limit: number): boolean {
    return limit === Infinity ? h >= ground - 1 : h >= limit - 3;
  }

  /**
   * v2: a building (centre or a corner) standing on a road section / junction of the network. A real outline is
   * tested at its own corners (pulled in a fifth towards their middle): the box around an L- or U-shaped block reaches
   * over the street or yard road in its notch.
   */
  private onNetRoad(b: BuildingDef): boolean {
    const f = this.gen.netField!;
    // (a v1 map on the network, `carvedLand`: its buildings were placed to its paths' widths - only a street's
    // carriageway clears one, as there; so on the kept v1 ground, `stageKept`)
    const cw = f.net.carvedLand || f.net.stageKept;
    const p = b.poly;
    if (p && p.length >= 6) {
      let mx = 0;
      let mz = 0;
      for (let i = 0; i < p.length; i += 2) {
        mx += p[i];
        mz += p[i + 1];
      }
      mx /= p.length / 2;
      mz /= p.length / 2;
      for (let i = 0; i < p.length; i += 2)
        if (
          f.occupied(
            b.x + mx + (p[i] - mx) * 0.8,
            b.z + mz + (p[i + 1] - mz) * 0.8,
            0.3,
            false,
            cw,
          )
        )
          return true;
      return false;
    }
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    for (const [u, v] of [
      [0, 0],
      [0.8, 0.8],
      [0.8, -0.8],
      [-0.8, 0.8],
      [-0.8, -0.8],
    ]) {
      const x = b.x + (u * b.w * c - v * b.d * s) / 2;
      const z = b.z + (u * b.w * s + v * b.d * c) / 2;
      if (f.occupied(x, z, 0.3, false, cw)) return true;
    }
    return false;
  }

  /** A catenary mast cannot stand at (x, z): the stage road, another road, a channel, a building. */
  private mastBlocked(x: number, z: number): boolean {
    const q = this.road.query(x, z, newRoadQuery());
    if (q.found && q.distance < q.halfWidth + 3) return true;
    const net = this.gen.paths!;
    const pq = newPathQuery();
    if (
      net.query(x, z, pq, undefined, (pi) => net.paths[pi].kind !== RAIL_KIND)
        .found &&
      pq.distance < pq.halfWidth + 1.2
    )
      return true;
    const ch = this.gen.channels;
    if (ch?.query(x, z, pq).found && pq.distance < pq.halfWidth + 2.5)
      return true;
    return this.buildings.contains(x, z, 1);
  }

  /**
   * Street `pi` at `a` m passes beneath the stage road: dipped under a deck, or at grade under a stage-road bridge that
   * stands well above it (its sidewalks run on under the deck).
   */
  private beneathStage(pi: number, a: number): boolean {
    if (!this.gen.isUnderpass(pi)) return false;
    if (this.gen.underpassDipAt(pi, a) > 1) return true;
    const pt = this.beneathPt;
    this.gen.paths!.pointAt(pi, a, pt);
    const q = this.road.query(pt.x, pt.z, this.beneathRq);
    return (
      q.found &&
      !!this.road.bridgeAt(q.along) &&
      q.height - this.gen.pathHeight(pi, a) > BENEATH_CLEARANCE
    );
  }
  private beneathPt = { x: 0, z: 0 };
  private beneathRq = newRoadQuery();

  /** A landmark keeps junction dressing off (x, z) (Landmark.keepsClear). */
  private keptClear(x: number, z: number): boolean {
    return this.landmarks.some((l) => l.keepsClear?.(x, z));
  }

  /** (x, z) is on the face of a rock cut beside the road (RoadDef.rockCuts): no one stands there. */
  private onRockFace(x: number, z: number, q: RoadQuery): boolean {
    if (!this.map.road.rockCuts) return false;
    const nat = this.gen.naturalHeight(x, z);
    if (nat - this.gen.height(x, z) < 0.4) return false;
    if (!this.road.query(x, z, q).found) return false;
    return (
      this.gen.rockCutWeightAt(x, z, nat - q.height, q.along, q.lateral) > 0.05
    );
  }

  /**
   * A service park's stage-placed lots (`ServicePark.placed`) as world lots, after its own: each on the street at its
   * stage metre and offset (the way whose pavement holds that point, nearest its middle), along it, its public edge on
   * the kerb facing the stage; with no street there, along the stage road.
   */
  private placeLots(def: ServicePark): ServicePark {
    if (!def.placed?.length) return def;
    const ways = this.gen.netField?.net.ways ?? [];
    const placed = def.placed.map(({ along, offset, width, ...rest }) => {
      const s = this.stageRoad.at(along);
      // (right of travel: (-tz, tx))
      const px = s.x - s.tz * offset;
      const pz = s.z + s.tx * offset;
      let best: { w: Way; i: number; u: number } | undefined;
      let bestD = Infinity;
      for (const w of ways) {
        if (this.isDriven(w)) continue;
        const { al, sec } = w;
        for (let i = 0; i + 1 < al.n; i++) {
          const dx = px - al.x[i];
          const dz = pz - al.z[i];
          if (Math.abs(dx) > 60 || Math.abs(dz) > 60) continue;
          const u = dx * al.tx[i] + dz * al.tz[i];
          if (u < 0 || u > al.s[i + 1] - al.s[i]) continue;
          // (+ left of the way)
          const t = dx * al.tz[i] - dz * al.tx[i];
          if (t > sec.paveL || -t > sec.paveR) continue;
          const d = Math.abs(t - (sec.paveL - sec.paveR) / 2);
          if (d < bestD) [bestD, best] = [d, { w, i, u }];
        }
      }
      const side = offset < 0 ? -1 : 1;
      if (!best) {
        // Off the streets: along the stage road, v away from it (lot frame: v = (-sin h, cos h)).
        const heading = Math.atan2(s.tz * side, s.tx * side);
        return { ...rest, x: px, z: pz, heading, width: width ?? 6.2 };
      }
      const { w, i, u } = best;
      const [tx, tz] = [w.al.tx[i], w.al.tz[i]];
      const fx = w.al.x[i] + tx * u;
      const fz = w.al.z[i] + tz * u;
      // The stage on the way's left (+1) or right (-1): the public edge is that kerb.
      const toStage = (s.x - fx) * tz - (s.z - fz) * tx >= 0 ? 1 : -1;
      const edge = toStage > 0 ? w.sec.paveL : -w.sec.paveR;
      const wide = width ?? w.sec.paveL + w.sec.paveR;
      const t = edge - (toStage * wide) / 2;
      // u along the way, turned so v (its right) points away from the stage, i.e. to the way's side away from it.
      const flip = toStage > 0 ? 1 : -1;
      const lot: ServiceLot = {
        ...rest,
        x: fx + tz * t,
        z: fz - tx * t,
        heading: Math.atan2(tz * flip, tx * flip),
        width: wide,
      };
      return lot;
    });
    return { ...def, lots: [...def.lots, ...placed] };
  }

  /**
   * True past a park gate (ServicePark.gates): further along the stage than the row, in the lane it closes (between its
   * ends, a metre more each side). Nobody stands there: the lane is open to traffic from the stage on that side.
   */
  private pastGate(x: number, z: number): boolean {
    const gates = this.parkDef?.gates;
    if (!gates?.length) return false;
    const q = newRoadQuery();
    this.eventRoad.query(x, z, q);
    if (!q.found) return false;
    const along = this.driven ? q.along : this.stageAlong(q.along);
    // (`lateral` is left of the map road's direction; a stage run the other way has it on its right)
    const right =
      !this.driven && this.stageDef.reverse ? q.lateral : -q.lateral;
    return gates.some(
      (g) =>
        along > g.along &&
        along < g.along + 150 &&
        right > Math.min(g.from, g.to) - 1 &&
        right < Math.max(g.from, g.to) + 1,
    );
  }

  /**
   * A person standing in a ramp that meets the stage road (`ramps`, way indices) steps onto its verge, RAMP_VERGE m past
   * its pavement on the side away from the stage road (a finish crowd's edge in the closed entrance lane, The Jackie
   * Westbound); false where that is paved too (drop it). True, unmoved, off the ramps.
   */
  private offRamp(inst: ScatterInstance, ramps: Set<number>): boolean {
    const f = this.gen.netField;
    const hit = f?.pavingWay(inst.x, inst.z, 0.6);
    if (!f || !hit || !ramps.has(hit.w.index)) return true;
    const { w, p } = hit;
    const al = w.al;
    const j = Math.min(al.n - 1, p.i + 1);
    const fx = al.x[p.i] + (al.x[j] - al.x[p.i]) * p.f;
    const fz = al.z[p.i] + (al.z[j] - al.z[p.i]) * p.f;
    const [tx, tz] = [al.tx[p.i], al.tz[p.i]];
    const q = newRoadQuery();
    let best: [number, number] | undefined;
    let far = -Infinity;
    for (const sg of [1, -1]) {
      const t = sg * ((sg > 0 ? w.sec.paveL : w.sec.paveR) + RAMP_VERGE);
      // (+ t = left of the way: (tz, -tx))
      const x = fx + tz * t;
      const z = fz - tx * t;
      this.eventRoad.query(x, z, q);
      const d = q.found ? q.distance : Infinity;
      if (d > far) [far, best] = [d, [x, z]];
    }
    if (!best || f.onPaving(best[0], best[1], 0.3)) return false;
    [inst.x, inst.z] = best;
    inst.y = this.analytic.height(inst.x, inst.z);
    return true;
  }

  /** (x, z) moved onto the line of the nearest barrier of the network within `reach` m (`PropPlacement.onBarrier`). */
  private onBarrier(x: number, z: number, reach: number): [number, number] {
    const net = this.gen.net;
    const field = this.gen.netField;
    if (!net || !field) return [x, z];
    let best: [number, number] = [x, z];
    let bd = reach;
    for (const [wi, p] of net.nearLines(x, z, reach + 12, new Map())) {
      const w = net.ways[wi];
      if (w.internal) continue;
      const al = w.al;
      const j = Math.min(al.n - 1, p.i + 1);
      const fx = al.x[p.i] + (al.x[j] - al.x[p.i]) * p.f;
      const fz = al.z[p.i] + (al.z[j] - al.z[p.i]) * p.f;
      for (const side of [0, 1] as const) {
        const lat = barrierLateral(net, field, w, p.s, side);
        if (lat === undefined) continue;
        // (+ = left of the way: (tz, -tx))
        const t = worldT(w, p.i, p.f, lat);
        const bx = fx + al.tz[p.i] * t;
        const bz = fz - al.tx[p.i] * t;
        const d = Math.hypot(bx - x, bz - z);
        if (d < bd) [bd, best] = [d, [bx, bz]];
      }
    }
    return best;
  }

  /**
   * (x, z) on the pavement (+ 0.5 m) of a motorway / trunk carriageway at height y (within 2 m: not a road passing
   * over or under) that is not one of the closed ramps meeting the stage road (`ramps`, way indices, `offRamp`).
   */
  private onOtherCarriageway(
    x: number,
    z: number,
    y: number,
    ramps: Set<number>,
  ): boolean {
    const net = this.gen.net;
    const hit = this.gen.netField?.pavingWay(x, z, 0.5);
    if (!net || !hit || ramps.has(hit.w.index)) return false;
    if (hit.w.kind !== 'motorway' && hit.w.kind !== 'trunk') return false;
    const { p } = hit;
    return Math.abs(net.surfaceAt(hit.w, p.i, p.f, p.t) - y) < 2;
  }

  /**
   * (x, z) between the stage road and a barrier running beside it (a Jersey, a guard rail, a parapet): a person there
   * would stand on the stage's side of its protection (a grass median strip inside the Jersey). `plans`: barrierLateral.
   */
  private insideBarrier(
    x: number,
    z: number,
    plans: Map<number, ReturnType<typeof barrierPlan>>,
  ): boolean {
    const net = this.gen.net;
    const field = this.gen.netField;
    if (!net || !field) return false;
    const road = this.eventRoad;
    const q = newRoadQuery();
    road.query(x, z, q);
    if (!q.found || q.distance > INSIDE_BARRIER_REACH) return false;
    const lp = q.lateral;
    const s = road.at(q.along);
    // (a barrier beyond the person, none between them and the road: one nearer the road already shields them)
    let beyond = false;
    for (const [wi, p] of net.nearLines(
      x,
      z,
      INSIDE_BARRIER_REACH,
      new Map(),
    )) {
      const w = net.ways[wi];
      if (w.internal) continue;
      const al = w.al;
      // (a barrier along the stage road only: not a side street's)
      if (Math.abs(al.tx[p.i] * s.tx + al.tz[p.i] * s.tz) < 0.9) continue;
      const j = Math.min(al.n - 1, p.i + 1);
      const fx = al.x[p.i] + (al.x[j] - al.x[p.i]) * p.f;
      const fz = al.z[p.i] + (al.z[j] - al.z[p.i]) * p.f;
      for (const side of [0, 1] as const) {
        const lat = barrierLateral(net, field, w, p.s, side, plans);
        if (lat === undefined) continue;
        // (+ = left of the way: (tz, -tx))
        const t = worldT(w, p.i, p.f, lat);
        road.query(fx + al.tz[p.i] * t, fz - al.tx[p.i] * t, q);
        if (!q.found || Math.sign(q.lateral) !== Math.sign(lp)) continue;
        // (behind it = past its far face, not in it)
        if (Math.abs(q.lateral) + BARRIER_BEHIND > Math.abs(lp)) beyond = true;
        else return false;
      }
    }
    return beyond;
  }

  /** Way `w` is one the stage drives (`StageDef.line`, else the network's stage road). */
  private isDriven(w: Way | undefined): boolean {
    return !!w && (this.driven ? this.driven.has(w) : w.stage);
  }

  /** The road the stage's event dressing measures from: the stage road on another line (`StageDef.line`), else the map's. */
  private get eventRoad(): Road {
    return this.driven ? this.stageRoad : this.road;
  }

  /** Distance along the stage road of a point `along` the map's road. */
  stageAlong(along: number): number {
    return this.stageDef.reverse ? this.road.length - along : along;
  }

  /**
   * Road network maps: the ways that leave or join the stage road (its ramps, a carriageway merging into it), each from
   * its end at the stage road: the way, the sample index there and the step (+1 / -1) walking away from the stage.
   */
  netMouths(): { w: Way; i: number; step: 1 | -1 }[] {
    const net = this.gen.netField?.net;
    if (!net) return [];
    const stage = net.ways.filter((w) => this.isDriven(w));
    const out: { w: Way; i: number; step: 1 | -1 }[] = [];
    for (const w of net.ways) {
      if (this.isDriven(w) || w.internal) continue;
      // (`into`: the way it leaves at its start, the way it joins at its end)
      if (stage.some((s) => w.into[1] === s))
        out.push({ w, i: w.al.n - 1, step: -1 });
      if (stage.some((s) => w.into[0] === s)) out.push({ w, i: 0, step: 1 });
    }
    return out;
  }

  /** The side-road junctions in stage-road terms (distance along the stage road, side of its direction of travel). */
  stageJunctions(): { along: number; width: number; side: 1 | -1 }[] {
    if (
      !this.gen.junctions.length &&
      !this.dressingMouths.length &&
      this.gen.netField
    ) {
      // (a road network map: its ramps' mouths on the stage road)
      return this.netMouths().map(({ w, i }) => {
        const q = newRoadQuery();
        this.eventRoad.query(w.al.x[i], w.al.z[i], q);
        return {
          along: this.driven ? q.along : this.stageAlong(q.along),
          width: w.sec.paveL + w.sec.paveR,
          side:
            q.lateral >= 0 !== (!this.driven && !!this.stageDef.reverse)
              ? 1
              : -1,
        };
      });
    }
    const js = [...this.gen.junctions, ...this.dressingMouths];
    if (!this.stageDef.reverse) return js;
    return js.map((j) => ({
      along: this.stageAlong(j.along),
      width: j.width,
      side: (j.side === 1 ? -1 : 1) as 1 | -1,
    }));
  }

  /**
   * Emergency vehicles in a closed ramp behind its barrier row (ClosureRule.emergency), queued up the ramp from the row
   * at sample `i` (`step` walks away from the stage), on its pavement's middle (`mid` left of the centre line), nose to
   * the stage: maybe a police car, then maybe a fire truck. None past the ramp's end or where a landmark keeps clear.
   */
  private rampVehicles(
    w: Way,
    i: number,
    step: 1 | -1,
    mid: number,
    share: { police: number; fire: number },
    seed: number,
  ): ScatterInstance[] {
    const out: ScatterInstance[] = [];
    const al = w.al;
    const rng = new Rng(hash3(seed, 71, 5, 13));
    const us = this.map.country !== 'mk';
    // A point `d` m up the ramp from the row: position and the direction away from the stage.
    const at = (d: number) => {
      const s = al.s[i] + step * d;
      if (s < 0 || s > al.length) return undefined;
      let k = 0;
      while (k + 2 < al.n && al.s[k + 1] < s) k++;
      const f = Math.min(
        1,
        Math.max(0, (s - al.s[k]) / (al.s[k + 1] - al.s[k])),
      );
      const tx = (al.tx[k] + (al.tx[k + 1] - al.tx[k]) * f) * step;
      const tz = (al.tz[k] + (al.tz[k + 1] - al.tz[k]) * f) * step;
      const x = al.x[k] + (al.x[k + 1] - al.x[k]) * f;
      const z = al.z[k] + (al.z[k + 1] - al.z[k]) * f;
      // (on the pavement's middle: `mid` to the way's own left)
      const [lx, lz] = [al.tz[k] * mid, -al.tx[k] * mid];
      return { x: x + lx, z: z + lz, tx, tz };
    };
    const height = (x: number, z: number) => this.analytic.height(x, z);
    let end = 1.2;
    const park = (
      asset: string,
      length: number,
      halfL: number,
      halfW: number,
      jitter: number,
    ) => {
      const p = at(end + length / 2);
      if (!p || this.keptClear(p.x, p.z)) return false;
      // Nose (+X) towards the stage: against the walk.
      const rotY = -Math.atan2(-p.tz, -p.tx) + rng.range(-jitter, jitter);
      const g = onWheels(height, p.x, p.z, rotY, halfL, halfW);
      out.push({
        asset,
        variant: 0,
        x: p.x,
        y: g.y,
        z: p.z,
        rotY,
        scale: 1,
        tiltX: g.tiltX,
        tiltZ: g.tiltZ,
      });
      end += length + 1.2;
      return true;
    };
    if (rng.chance(share.police)) park('police_car', 5.2, 1.39, 0.74, 0.1);
    if (rng.chance(share.fire))
      park(
        us ? 'fire_truck' : 'fire_truck_mk',
        9.2,
        us ? 3.5 : 3,
        us ? 1.2 : 1.1,
        0.04,
      );
    return out;
  }

  /** Where each closed junction's barrier row stands: metres up its side road (set by `junctionInstances`). */
  private readonly closureRows = new Map<Junction, number>();

  /** Side-road mouths closed with a row of barriers (StageDef.closures; with `stageMargin` only along the stage). */
  junctionInstances(): ScatterInstance[] {
    const rule = this.stageDef.closures;
    if (!rule) return [];
    const out: ScatterInstance[] = [];
    const q = newRoadQuery();
    const pq = newPathQuery();
    // (a road network map: a row across each ramp where it has left the stage road's edge by `setback`)
    const seed = hashString(this.stageDef.id);
    const net = this.gen.net;
    // (a v1 map moved to v2 keeps its own side-road rows below, `sideMouths`)
    if (!this.dressingMouths.length)
      this.netMouths().forEach(({ w, i: i0, step }, mi) => {
        const width = w.sec.paveL + w.sec.paveR;
        const n = Math.max(1, Math.ceil(width / rule.length));
        const half = (n * rule.length) / 2;
        const setback = rule.setback ?? 4;
        const park = this.parkDef;
        for (let i = i0; i >= 0 && i < w.al.n; i += step) {
          if (Math.abs(w.al.s[i] - w.al.s[i0]) > 120) break;
          const dx = w.al.tx[i] * step;
          const dz = w.al.tz[i] * step;
          const rotY = Math.atan2(-dx, -dz);
          // the row's centre on the way's centre line between its pavement edges
          const mid = (w.sec.paveL - w.sec.paveR) / 2;
          const cx = w.al.x[i] + w.al.tz[i] * mid;
          const cz = w.al.z[i] - w.al.tx[i] * mid;
          let clear = true;
          // (a ramp running on beside the stage road behind a Jersey of its own (`divider` patch): the row stands behind
          // the Jersey's nose, however close - Exit 3 at Cypress Hills St westbound)
          const sw = w.al.s[i];
          const fenced = ([0, 1] as const).some(
            (sd) =>
              !!net &&
              net.dividerRuns(w, sd).some(([a, b]) => sw >= a && sw <= b),
          );
          for (const off of [-half, 0, half]) {
            const x = cx + Math.cos(rotY) * off;
            const z = cz - Math.sin(rotY) * off;
            const rq = newRoadQuery();
            this.eventRoad.query(x, z, rq);
            if (!fenced && rq.found && rq.distance - rq.halfWidth < setback)
              clear = false;
            if (park && serviceParkOccupies(park, x, z, 2)) clear = false;
          }
          if (!clear) continue;
          if (this.keptClear(cx, cz)) break;
          for (let k = 0; k < n; k++) {
            const off = (k - (n - 1) / 2) * rule.length;
            const x = cx + Math.cos(rotY) * off;
            const z = cz - Math.sin(rotY) * off;
            out.push({
              asset: rule.asset,
              variant: 0,
              x,
              y: this.analytic.height(x, z),
              z,
              rotY,
              scale: 1,
              tiltX: 0,
              tiltZ: 0,
            });
          }
          if (rule.emergency)
            out.push(
              ...this.rampVehicles(w, i, step, mid, rule.emergency, seed + mi),
            );
          break;
        }
      });
    // Rows across the side lanes the crowd stands in (ServicePark.gates), square to the stage road.
    for (const g of this.parkDef?.gates ?? []) {
      const s = this.stageRoad.at(g.along);
      const rotY = Math.atan2(-s.tx, -s.tz);
      const n = Math.max(1, Math.ceil(Math.abs(g.to - g.from) / rule.length));
      const mid = (g.from + g.to) / 2;
      for (let i = 0; i < n; i++) {
        const lat = mid + (i - (n - 1) / 2) * rule.length;
        const x = s.x - s.tz * lat;
        const z = s.z + s.tx * lat;
        out.push({
          asset: rule.asset,
          variant: 0,
          x,
          y: this.analytic.height(x, z),
          z,
          rotY,
          scale: 1,
          tiltX: 0,
          tiltZ: 0,
        });
      }
    }
    for (const j of [...this.gen.junctions, ...this.dressingMouths]) {
      if (j.width < (rule.minWidth ?? 2.5)) continue;
      if (rule.stageMargin !== undefined) {
        const a = this.stageAlong(j.along);
        if (
          a < this.stage.start - rule.stageMargin ||
          a > this.stage.finish + rule.stageMargin
        )
          continue;
      }
      // Walk up the side road until the near end of the row clears the stage road edge by
      // `setback` (a row across an oblique junction leans towards the road by up to width / 2).
      // Front (+Z) faces the stage road, length runs across the side road.
      const rotY = Math.atan2(-j.dx, -j.dz);
      const n = Math.max(1, Math.ceil(j.width / rule.length));
      // Both ends of the row must clear the road edge: a ramp merging at a shallow angle runs
      // beside the road, so its row has to be pushed far up the ramp (or dropped if it never clears).
      const half = (n * rule.length) / 2;
      const gap = (t: number): number => {
        let g = Infinity;
        for (const off of [-half, 0, half]) {
          const x = j.x + j.dx * t + Math.cos(rotY) * off;
          const z = j.z + j.dz * t - Math.sin(rotY) * off;
          this.road.query(x, z, q);
          if (q.found) g = Math.min(g, q.distance - q.halfWidth);
          // ... and from the carriageways of a divided highway beside it (the opposite lanes).
          const net = this.gen.paths;
          if (net) {
            net.query(x, z, pq, undefined, (qi) => {
              const k = net.paths[qi].kind;
              return (
                (k === 'motorway' || k === 'trunk') && !net.paths[qi].bridge
              );
            });
            if (pq.found) g = Math.min(g, pq.distance - pq.halfWidth);
          }
        }
        return g;
      };
      const setback = rule.setback ?? 4;
      // (a row placed by hand: this many metres up the side road, whatever the gap to the stage road)
      const fixed = rule.rows?.find(
        (r) => Math.hypot(r.x - j.x, r.z - j.z) < 6,
      );
      let t = fixed?.t ?? 0;
      if (!fixed) {
        while (t < 60 && gap(t) < setback) t += 0.5;
        if (gap(t) < setback) continue;
      }
      const cx = j.x + j.dx * t;
      const cz = j.z + j.dz * t;
      if (this.keptClear(cx, cz)) continue;
      // (nor across a landmark's own paving: a lot's aisle leaving through it, Vodno's Vidikovec lot at 2 855 m)
      if (this.landmarks.some((l) => !!l.surfaceAt?.(cx, cz))) continue;
      this.closureRows.set(j, t);
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * rule.length;
        const x = cx + Math.cos(rotY) * off;
        const z = cz - Math.sin(rotY) * off;
        out.push({
          asset: rule.asset,
          variant: 0,
          x,
          y: this.analytic.height(x, z),
          z,
          rotY,
          scale: 1,
          tiltX: 0,
          tiltZ: 0,
        });
      }
    }
    return out;
  }

  /**
   * Piers under the elevated decks of other roads (OSM bridge=yes): a column with a cap beam every ~24 m
   * wherever the deck is well above the ground, never on the stage road or on a road beneath.
   * `bridge-mesh.ts` draws them, the colliders are added in the constructor.
   */
  deckPiers(): DeckPier[] {
    const net = this.gen.paths;
    if (!net) return [];
    const out: DeckPier[] = [];
    const rq = newRoadQuery();
    const pq = newPathQuery();
    const a = { x: 0, z: 0 };
    const b = { x: 0, z: 0 };
    for (const pi of this.gen.deckPaths()) {
      const p = net.paths[pi];
      const L = net.lengths[pi];
      // A street deck over a portal slab is a street at grade: the slab's piers stand in the median.
      if (L < 14 || this.gen.isPortalDeck(pi)) continue;
      const n = Math.max(1, Math.round(L / 24));
      for (let k = 0; k < n; k++) {
        const at = ((k + 0.5) / n) * L;
        net.pointAt(pi, Math.max(0, at - 1.5), a);
        net.pointAt(pi, Math.min(L, at + 1.5), b);
        net.pointAt(pi, at, a);
        const ground = this.analytic.height(a.x, a.z);
        // Column from the ground up to the underside of the girder.
        const top = this.gen.pathHeight(pi, at) - DECK_DEPTH;
        const h = top - ground;
        if (h < 1.2) continue;
        this.road.query(a.x, a.z, rq);
        if (rq.found && rq.distance < rq.halfWidth + 3) continue;
        net.query(a.x, a.z, pq, undefined, (qi) => !net.paths[qi].bridge);
        if (pq.found && pq.distance < pq.halfWidth + 2) continue;
        out.push({
          x: a.x,
          z: a.z,
          y0: ground - 0.3,
          y1: top,
          // Local +X runs along the deck (three.js yaw: x -> (cos t, -sin t)).
          rot: -Math.atan2(b.z - a.z, b.x - a.x),
          length: 1.6,
          width: Math.min(p.width * 0.5, 4.5),
        });
      }
    }
    // Portal slabs: a row of square columns in the median between the carriageways (where there is room
    // beside the barriers), every PIER_GAP m along the road.
    for (const portal of this.gen.portals.list) {
      let next = portal.from + PIER_GAP / 2;
      for (const r of portal.rows) {
        if (r.along < next) continue;
        next += PIER_GAP;
        const s = this.road.at(r.along);
        // Walk left from the stage road's barrier until the opposite carriageway's barrier.
        const inner = s.halfWidth + 0.9;
        let hit = NaN;
        for (let l = inner; l < r.latL; l += 0.25) {
          net.query(s.x + s.tz * l, s.z - s.tx * l, pq, 'tarmac', (qi) =>
            this.gen.isCarriageway(qi),
          );
          if (pq.found && pq.distance <= pq.halfWidth + 0.9) {
            hit = l;
            break;
          }
        }
        if (Number.isNaN(hit)) continue;
        const gap = hit - inner;
        if (gap < 1.3) continue;
        const lat = inner + gap / 2;
        const x = s.x + s.tz * lat;
        const z = s.z - s.tx * lat;
        out.push({
          x,
          z,
          y0: this.analytic.height(x, z) - 0.3,
          y1: r.top - SLAB_T,
          rot: -Math.atan2(s.tz, s.tx),
          length: 0.9,
          width: Math.min(1, gap - 0.4),
          cap: false,
        });
      }
    }
    return out;
  }

  /**
   * Parapets of the decks of other roads and of the portal slabs are solid (free roam over an overpass stays on
   * it): one box per ~4 m along each edge, like the barrier colliders.
   */
  private parapetColliders(): StaticCollider[] {
    const out: StaticCollider[] = [];
    const net = this.gen.paths;
    if (!net) return out;
    const pq = newPathQuery();
    const box = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      y: number,
    ): void => {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) return;
      const hx = len / 2 + 0.05;
      const hz = PARAPET_T / 2;
      out.push({
        kind: 'box',
        x: (ax + bx) / 2,
        z: (az + bz) / 2,
        y: y - 0.1,
        h: PARAPET_H + 0.1,
        hx,
        hz,
        rot: -Math.atan2(dz, dx),
        r: Math.hypot(hx, hz),
      });
    };
    const a = { x: 0, z: 0 };
    const b = { x: 0, z: 0 };
    // Decks: the parapet centre line is OVERHANG - T/2 outside the road edge; none where the deck is on a slab.
    for (const pi of this.gen.deckPaths()) {
      if (this.gen.isPortalDeck(pi)) continue;
      const L = net.lengths[pi];
      for (const side of [1, -1] as const) {
        for (let d = 0; d < L; d += 4) {
          const e = Math.min(L, d + 4);
          const at = (s: number, o: { x: number; z: number }) => {
            net.pointAt(pi, Math.max(0, s - 1), a);
            net.pointAt(pi, Math.min(L, s + 1), b);
            const tl = Math.hypot(b.x - a.x, b.z - a.z) || 1;
            const lat =
              side *
              (this.gen.deckHalfWidth(pi, s) + DECK_OVERHANG - PARAPET_T / 2);
            net.pointAt(pi, s, o);
            o.x += ((b.z - a.z) / tl) * lat;
            o.z -= ((b.x - a.x) / tl) * lat;
          };
          const p0 = { x: 0, z: 0 };
          const p1 = { x: 0, z: 0 };
          at(d, p0);
          at(e, p1);
          box(p0.x, p0.z, p1.x, p1.z, this.gen.pathHeight(pi, (d + e) / 2));
        }
      }
    }
    // Portal slabs: along both long edges, open where a street deck crosses the edge.
    const isDeck = (qi: number) => !!net.paths[qi].bridge;
    for (const portal of this.gen.portals.list) {
      for (const side of [1, -1] as const) {
        const rows = portal.rows;
        for (let i = 0; i + 1 < rows.length; i++) {
          const r0 = rows[i];
          const r1 = rows[i + 1];
          const lat = (r: (typeof rows)[number]) =>
            side > 0 ? r.latL - PARAPET_T / 2 : r.latR + PARAPET_T / 2;
          const p = (r: (typeof rows)[number]) => ({
            x: r.x + r.tz * lat(r),
            z: r.z - r.tx * lat(r),
          });
          const q0 = p(r0);
          const q1 = p(r1);
          if (this.gen.plazas.inside((q0.x + q1.x) / 2, (q0.z + q1.z) / 2, 1))
            continue;
          net.query((q0.x + q1.x) / 2, (q0.z + q1.z) / 2, pq, 'tarmac', isDeck);
          if (pq.found && pq.distance <= pq.halfWidth + 0.6) continue;
          box(q0.x, q0.z, q1.x, q1.z, (r0.top + r1.top) / 2);
        }
      }
    }
    // Tunnel walls between the parkway lanes and the parkway.
    for (const run of this.laneWalls)
      for (let i = 0; i + 1 < run.length; i++)
        box(run[i].x, run[i].z, run[i + 1].x, run[i + 1].z, run[i].y);
    return out;
  }

  /** Box colliders of the deck piers (cars hit them). */
  private pierColliders(piers: DeckPier[]): StaticCollider[] {
    return piers.map((p) => {
      const hx = p.length / 2;
      const hz = p.width / 2;
      return {
        kind: 'box',
        x: p.x,
        z: p.z,
        y: p.y0,
        h: p.y1 - p.y0,
        hx,
        hz,
        rot: p.rot,
        r: Math.hypot(hx, hz),
      };
    });
  }

  /** Map props along the map's road, then the stage's event props along the stage road. */
  private propInstances(): ScatterInstance[] {
    return [
      ...this.map.props.map((p) => [p, this.road] as const),
      ...(this.stageDef.props ?? []).map((p) => [p, this.stageRoad] as const),
    ].map(([p, road], i) => {
      let x = p.x ?? 0;
      let z = p.z ?? 0;
      let rotY = ((p.rotY ?? 0) * Math.PI) / 180;
      if (p.along !== undefined) {
        const along = p.along < 0 ? road.length + p.along : p.along;
        const s = road.at(along);
        const lat = p.lateral ?? 0;
        x = s.x + s.tz * lat;
        z = s.z - s.tx * lat;
        rotY += Math.atan2(s.tx, s.tz);
      }
      if (p.onBarrier) [x, z] = this.onBarrier(x, z, p.onBarrier);
      // Arches etc. stand on the road centre height so they don't float over ditches; a vehicle on its wheels.
      const ground = p.wheels
        ? onWheels(
            (gx, gz) => this.analytic.height(gx, gz),
            x,
            z,
            rotY,
            ...p.wheels,
          )
        : { y: this.analytic.height(x, z), tiltX: 0, tiltZ: 0 };
      return {
        asset: p.asset,
        variant: p.variant ?? i,
        x,
        y: ground.y,
        z,
        rotY,
        scale: p.scale ?? 1,
        ...(p.treeNumber !== undefined && { treeNumber: p.treeNumber }),
        tiltX: ground.tiltX,
        tiltZ: ground.tiltZ,
      };
    });
  }

  // --- GroundProvider ----------------------------------------------------------------

  sampleGround(
    x: number,
    z: number,
    out: GroundSample,
    fromY = Infinity,
  ): GroundSample {
    this.bareGround(x, z, out, fromY);
    // The loose stones of a landmark on it (`Landmark.stones`).
    for (const l of this.stony) {
      const h = l.stones!(x, z);
      if (h <= 0) continue;
      out.height += h;
      out.surface = SURFACES.gravel_loose;
    }
    return out;
  }

  private bareGround(
    x: number,
    z: number,
    out: GroundSample,
    fromY: number,
  ): GroundSample {
    const hf = this.heightfield;
    hf.splatAt(x, z, this.splatTmp);
    out.surface = SURFACES[this.gen.surfaceAt(x, z, this.splatTmp)];
    // (`NetworkDef.stageKept`: on the v1 ground the v1 rules below answer, deck and all)
    const field = this.gen.keptLand ? undefined : this.gen.netField;
    if (field) {
      // v2: the road sections are exact surfaces (kerbs, decks, tunnel floors); the terrain elsewhere.
      const ground = hf.height(x, z);
      const limit = this.blindLimit(x, z, fromY);
      const top = field.top(x, z, limit);
      // Inside a road section with the probe at about its level the section is the surface - the 1 m terrain grid only
      // approximates it (at a tunnel portal it interpolates up to the slab, at a wall foot up to the land behind).
      if (top && (this.nearTop(top.h, ground, limit) || ground > limit + 0.6)) {
        out.height = top.h;
        out.normal.set(top.nx, top.ny, top.nz);
        out.surface = SURFACES[top.surface];
        return out;
      }
      out.height = ground;
      hf.normal(x, z, out.normal);
      // A landmark's raised paving (a car park's slab over the levelled ground): its top and surface.
      for (const lift of this.groundFns) {
        const h = lift(x, z);
        if (Number.isNaN(h)) continue;
        out.height = h;
        for (const surface of this.surfaceFns) {
          const id = surface(x, z);
          if (id) {
            out.surface = SURFACES[id];
            break;
          }
        }
        break;
      }
      return out;
    }
    for (const surface of this.surfaceFns) {
      const id = surface(x, z);
      if (id) {
        out.surface = SURFACES[id];
        break;
      }
    }
    // On a bridge of the stage road the heightfield is the ground beneath the deck: drive on the deck - unless the
    // probe starts under it (a car on the street below the bridge keeps the street: the underpass is drivable).
    const deck = this.gen.deckHeightAt(x, z);
    if (!Number.isNaN(deck) && deck <= fromY + 0.6) {
      out.height = deck;
      this.gen.deckNormal(x, z, out.normal);
      return out;
    }
    out.height = hf.height(x, z);
    hf.normal(x, z, out.normal);
    // On a junction plaza over a portal slab (its paving replaces the decks there): its surface unless the probe is
    // down in the trench under the slab.
    const plaza = this.plazaHeight(x, z, fromY === Infinity);
    if (plaza > out.height + 0.05 && plaza <= fromY + 0.6) {
      out.height = plaza;
      // The paving's slope (an island kerb is a step in height, not a tilt).
      const e = 1;
      const plazas = this.gen.plazas;
      const h0 = plazas.height(x, z);
      const hx = plazas.height(x + e, z);
      const hz = plazas.height(x, z + e);
      out.normal
        .set(
          h0 !== undefined && hx !== undefined ? h0 - hx : 0,
          e,
          h0 !== undefined && hz !== undefined ? h0 - hz : 0,
        )
        .normalize();
      out.surface = SURFACES.tarmac;
      return out;
    }
    // On the deck of another road (an overpass): its surface when it is above the ground here and the probe is
    // not underneath it (a car on the street below keeps the street).
    const over = this.pathDeckHeight(x, z, fromY === Infinity);
    if (over > out.height && over <= fromY + 0.6) {
      out.height = over;
      out.normal.set(0, 1, 0);
      out.surface = SURFACES.tarmac;
      return out;
    }
    // Kerbs and sidewalks of a landmark: the raised surface the street mesh draws.
    for (const lift of this.groundFns) {
      const h = lift(x, z);
      if (!Number.isNaN(h)) {
        out.height = h;
        break;
      }
    }
    return out;
  }

  /** Water on the road (physics `Ground.puddle`): a surveyed stage's holes fill (relief.ts), elsewhere the puddles. */
  puddle(x: number, z: number, wet: number, paved?: number): number {
    return (
      this.gen.brookInRain(x, z, wet) ??
      this.gen.netField?.holeWater(x, z, wet) ??
      puddleDepth(x, z, wet, paved)
    );
  }

  /** The roofed stretches (roofs.ts), worked out when first asked for. */
  get roofs(): Roofs {
    return (this.roofIndex ??= new Roofs(roofZones(this)));
  }
  private roofIndex?: Roofs;

  /** How dry the cars have driven their line on the tarmac, 0..1 (`WeatherLook.drying`; the game sets it). */
  drying = 0;
  private driveLine?: Float32Array;
  private readonly dryQ = newRoadQuery();

  /** The road that is dry on a wet day (physics `Ground.roofed`): where no rain falls, and the line the cars drive. */
  roofed(x: number, y: number, z: number): number {
    const roof = this.roofs.at(x, y, z);
    return this.drying > 0
      ? Math.max(roof, this.drying * this.drivenDry(x, z))
      : roof;
  }

  /** How dry the driven line is at x / z, 0..1, as the road is drawn (drying-line.ts). */
  private drivenDry(x: number, z: number): number {
    const q = this.road.query(x, z, this.dryQ);
    if (!q.found || q.distance > q.halfWidth) return 0;
    if (!WEAR_TEX.has(roadSurfaceAt(this.map.road, q.along).texture)) return 0;
    const line = (this.driveLine ??= drivenLine(this.road.samples));
    const i = q.index;
    const s = this.road.samples;
    const a = s[i].dist;
    const b = s[i + 1]?.dist ?? a;
    const t = b > a ? (q.along - a) / (b - a) : 0;
    return dryTrack(
      q.lateral - (line[i] + ((line[i + 1] ?? line[i]) - line[i]) * t),
      x,
      z,
    );
  }

  waterLevel(x: number, z: number): number {
    return this.gen.waterSurfaceAt(x, z);
  }

  queryColliders(
    x: number,
    z: number,
    radius: number,
    out: StaticCollider[],
  ): number {
    const cs = this.scatter.chunkSize;
    let n = 0;
    const cx0 = Math.floor((x - radius - 2) / cs);
    const cx1 = Math.floor((x + radius + 2) / cs);
    const cz0 = Math.floor((z - radius - 2) / cs);
    const cz1 = Math.floor((z + radius + 2) / cs);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        for (const c of this.scatter.chunk(cx, cz).colliders) {
          const r = radius + c.r;
          if (Math.abs(c.x - x) > r || Math.abs(c.z - z) > r) continue;
          out[n++] = c;
        }
      }
    }
    return n;
  }

  /** Every asset id the map places: its rules and every hand-placed / road-side instance (tree loading). */
  placedAssets(): Set<string> {
    const ids = new Set([
      ...this.map.scatter.map((r) => r.asset),
      ...this.map.roadside.map((r) => r.asset),
      ...(this.stageDef.roadside ?? []).map((r) => r.asset),
      ...this.map.props.map((p) => p.asset),
    ]);
    for (const inst of this.scatter.fixedInstances()) ids.add(inst.asset);
    // Scattered trees may stand in a dead patch as their bare twin (trees/placement.ts `bareTwin`).
    for (const r of this.map.scatter)
      if (BARE_TWINS[r.asset]) ids.add(BARE_TWINS[r.asset]);
    return ids;
  }

  // --- helpers ------------------------------------------------------------------------

  /** Ground height (the deck on a stage-road bridge, the deck of another road where it is above the ground). */
  /**
   * 0..1: how far (x, y, z) is inside a portal - under its slab, faded in over ENCLOSURE_FADE m from each headwall
   * (the tunnel echo, game/audio.ts). 0 on top of the slab or in the open.
   */
  enclosureAt(x: number, y: number, z: number): number {
    return this.tunnelAt(x, y, z)?.enclosure ?? 0;
  }

  private tunnel: TunnelAcoustics = {
    enclosure: 0,
    wallL: 0,
    wallR: 0,
    length: 0,
  };
  /** The portal around (x, y, z) for the tunnel echo (`enclosureAt` + wall distances, length); undefined in the open. */
  tunnelAt(x: number, y: number, z: number): TunnelAcoustics | undefined {
    const field = this.gen.netField;
    if (field) return this.boreAcoustics(field, x, y, z);
    const portals = this.gen.portals;
    if (portals.empty) return undefined;
    const h = portals.at(x, z);
    if (!h || !h.inside || y > h.top - 2) return undefined;
    const d = Math.min(h.along - h.portal.from, h.portal.to - h.along);
    const t = this.tunnel;
    t.enclosure = Math.min(1, Math.max(0, d / ENCLOSURE_FADE));
    t.wallL = Math.max(0.5, h.latL0 - h.lateral);
    t.wallR = Math.max(0.5, h.lateral - h.latR0);
    t.length = h.portal.to - h.portal.from;
    return t;
  }

  /**
   * tunnelAt on a road-network map: the bore over the spot (NetField.boreAt), faded in from the portals at the ends of
   * its tunnel run; a run that reaches the end of its way goes on if another bore lies just past it (a bore split into
   * ways is one tunnel).
   */
  private boreAcoustics(
    field: NetField,
    x: number,
    y: number,
    z: number,
  ): TunnelAcoustics | undefined {
    const b = field.boreAt(x, z);
    if (!b || y > b.slab - 2) return this.deckAcoustics(field, x, y, z);
    const { w, k } = b;
    const al = w.al;
    let i0 = k;
    while (i0 > 0 && w.st[i0 - 1] === ST_TUNNEL) i0--;
    let i1 = k;
    while (i1 < al.n - 1 && w.st[i1 + 1] === ST_TUNNEL) i1++;
    const on = (i: number, dir: number): boolean => {
      const o = field.boreAt(
        al.x[i] + al.tx[i] * dir * 4,
        al.z[i] + al.tz[i] * dir * 4,
      );
      return !!o && o.w !== w;
    };
    const from = i0 === 0 && on(0, -1) ? -Infinity : al.s[i0];
    const to = i1 === al.n - 1 && on(i1, 1) ? Infinity : al.s[i1];
    const t = this.tunnel;
    t.enclosure = Math.min(
      1,
      // (never 0 under the slab: it ends up to half a sample past the run, and the echo would switch off and on again)
      Math.max(0.05, Math.min(b.along - from, to - b.along) / ENCLOSURE_FADE),
    );
    t.wallL = Math.max(0.5, b.wallL);
    t.wallR = Math.max(0.5, b.wallR);
    t.length = Math.min(400, to - from);
    return t;
  }

  /** Covered stretches of each way under an overpass, by way index: [from, to] m along (deckAcoustics). */
  private deckRuns = new Map<number, [number, number][]>();
  /** tunnelAt under another road's deck (an overpass on a road-network map): faded in from the deck's edges. */
  private deckAcoustics(
    field: NetField,
    x: number,
    y: number,
    z: number,
  ): TunnelAcoustics | undefined {
    const d = field.overpassAt(x, y, z);
    if (!d) return undefined;
    let runs = this.deckRuns.get(d.w.index);
    if (!runs) this.deckRuns.set(d.w.index, (runs = []));
    let run = runs.find((r) => d.along >= r[0] - 1 && d.along <= r[1] + 1);
    if (!run) {
      const al = d.w.al;
      let i0 = d.k;
      while (i0 > 0 && d.k - i0 < 80 && d.covered(i0 - 1)) i0--;
      let i1 = d.k;
      while (i1 < al.n - 1 && i1 - d.k < 80 && d.covered(i1 + 1)) i1++;
      run = [al.s[i0], al.s[i1]];
      runs.push(run);
    }
    const t = this.tunnel;
    // (as in a tunnel: a short deck never reaches the full echo. Never 0 under it, as in boreAcoustics: its edge lies up
    // to a sample past the run's end)
    t.enclosure = Math.min(
      1,
      Math.max(
        0.05,
        (Math.min(d.along - run[0], run[1] - d.along) + 1) / ENCLOSURE_FADE,
      ),
    );
    t.wallL = Math.max(0.5, d.wallL);
    t.wallR = Math.max(0.5, d.wallR);
    t.length = run[1] - run[0];
    return t;
  }

  heightAt(x: number, z: number): number {
    const field = this.gen.netField;
    if (field) {
      const limit = this.blindLimit(x, z, Infinity);
      const top = field.top(x, z, limit);
      const ground = this.heightfield.height(x, z);
      return top && (this.nearTop(top.h, ground, limit) || ground > limit + 0.6)
        ? top.h
        : ground;
    }
    const deck = this.gen.deckHeightAt(x, z);
    if (!Number.isNaN(deck)) return deck;
    return Math.max(
      this.heightfield.height(x, z),
      this.plazaHeight(x, z),
      this.pathDeckHeight(x, z),
    );
  }

  private plazaQuery = newPathQuery();
  private readonly isCarriagewayPath = (pi: number): boolean =>
    this.gen.isCarriageway(pi);
  /**
   * Surface height of a junction plaza at (x, z) (plazas.ts: one paved box on a portal slab, drawn 3 cm over it),
   * -Infinity off every plaza. Without a probe height (`blind`) a point on the stage road or a carriageway down in the
   * trench keeps that road.
   */
  private plazaHeight(x: number, z: number, blind = true): number {
    const plazas = this.gen.plazas;
    if (plazas.empty || !plazas.inside(x, z)) return -Infinity;
    const top = plazas.surface(x, z);
    if (top === undefined) return -Infinity;
    if (blind) {
      const rq = this.road.query(x, z, this.rq);
      if (rq.found && rq.distance <= rq.halfWidth + 1 && rq.height < top - 2)
        return -Infinity;
      const net = this.gen.paths;
      if (net) {
        const q = net.query(
          x,
          z,
          this.plazaQuery,
          'tarmac',
          this.isCarriagewayPath,
        );
        if (
          q.found &&
          q.distance <= q.halfWidth + 1 &&
          this.gen.pathHeight(q.path, q.along) < top - 2
        )
          return -Infinity;
      }
    }
    return top + 0.03;
  }

  private deckQuery = newPathQuery();
  private hasDecks = false;
  private readonly isDeckPath = (pi: number): boolean =>
    !!this.gen.paths!.paths[pi].bridge;
  private groundQuery = newPathQuery();
  private readonly isGroundPath = (pi: number): boolean =>
    !this.gen.paths!.paths[pi].bridge;
  /**
   * Surface height of the deck of another road at (x, z), -Infinity off any deck. Without a probe height
   * (`blind`: map viewer picks, spawns, tests) a point on a road beneath the deck keeps that road.
   */
  private pathDeckHeight(x: number, z: number, blind = true): number {
    const net = this.gen.paths;
    if (!net || !this.hasDecks) return -Infinity;
    const q = net.query(x, z, this.deckQuery, 'tarmac', this.isDeckPath);
    if (!q.found || q.distance > net.halfWidthAt(q.path, q.along) + 0.3)
      return -Infinity;
    if (blind) {
      const rq = this.road.query(x, z, this.rq);
      if (rq.found && rq.distance <= rq.halfWidth + 1) return -Infinity;
      const g = net.query(x, z, this.groundQuery, 'tarmac', this.isGroundPath);
      if (g.found && g.distance <= g.halfWidth + 1) return -Infinity;
    }
    return this.gen.pathHeight(q.path, q.along) + 0.03;
  }
  private rq = newRoadQuery();

  /**
   * The nearest road point to a building at (x, z): on a side road or track within reach, else on the map's road at
   * `along` (BuildingDef.along) when that is within 150 m. Its front door faces it (world/buildings.ts).
   */
  private roadNear(
    x: number,
    z: number,
    along: number,
  ): { x: number; z: number } | undefined {
    const paths = this.gen.paths;
    const q = paths?.query(
      x,
      z,
      newPathQuery(),
      undefined,
      (i) => paths.paths[i].surface !== 'water',
    );
    const main = this.road.at(Math.min(Math.max(along, 0), this.road.length));
    const dMain = Math.hypot(main.x - x, main.z - z);
    if (q?.found && q.distance < dMain) {
      const p = { x: 0, z: 0 };
      paths!.pointAt(q.path, q.along, p);
      return p;
    }
    return dMain < 150 ? { x: main.x, z: main.z } : undefined;
  }

  /** Spawn on the stage road at `along` metres (default: just behind the start line). */
  roadSpawn(along = this.stage.start - 9): Spawn {
    const s = this.stageRoad.at(along);
    return {
      position: new Vector3(s.x, this.heightAt(s.x, s.z), s.z),
      heading: Math.atan2(s.tx, s.tz),
    };
  }

  /** Named spawn: "start", a flat-area name (e.g. "pad"), or a number = metres along the road. */
  spawn(name: string | number): Spawn {
    if (typeof name === 'number' || /^\d+(\.\d+)?$/.test(name))
      return this.roadSpawn(Number(name));
    const f = this.map.terrain.flatAreas.find((a) => a.name === name);
    if (f)
      return {
        position: new Vector3(f.x, this.heightAt(f.x, f.z), f.z),
        heading: 0,
      };
    return this.roadSpawn();
  }

  /** Nearest road point as a reset spawn (used by "reset car"), facing the stage's direction. */
  resetSpawn(x: number, z: number, fallbackAlong: number): Spawn {
    const q = this.stageRoad.query(x, z, {
      found: false,
      lateral: 0,
      distance: 0,
      along: 0,
      height: 0,
      halfWidth: 0,
      index: 0,
    });
    return this.roadSpawn(q.found ? q.along : fallbackAlong);
  }
}

/**
 * The side ways meeting the stage road of a v2 network as v1 junctions (`NetworkDef.sideMouths`): where each way's line
 * leaves the stage road's edge, its direction away from it, its pavement width (paths: -1, no v1 path behind it).
 */
function netJunctions(net: Network, road: Road): Junction[] {
  const q = newRoadQuery();
  const out: Junction[] = [];
  for (const w of net.ways) {
    if (w.stage || w.internal || !w.sec) continue;
    const { n, x, z } = w.al;
    for (const atEnd of [false, true]) {
      const i0 = atEnd ? n - 1 : 0;
      road.query(x[i0], z[i0], q);
      if (!q.found || q.distance > q.halfWidth + 8) continue;
      // (walk in to where the way's line clears the stage road's edge)
      const step = atEnd ? -1 : 1;
      let i = i0;
      while (i + step >= 0 && i + step < n) {
        road.query(x[i], z[i], q);
        if (q.found && q.distance >= q.halfWidth) break;
        i += step;
      }
      road.query(x[i], z[i], q);
      if (!q.found || q.distance < 1) continue;
      const j = Math.min(n - 1, Math.max(0, i + step));
      const l = Math.hypot(x[j] - x[i], z[j] - z[i]) || 1;
      // (the junction point is ON the stage edge, as v1's: the fillets round the corners from the edge's tangent there
      // and the mouth's surfaces blend from that point's station - the first sample past the edge put them up to a
      // sample out, the stage road's dusty edge left showing in the mouth)
      let jx = x[i];
      let jz = z[i];
      const k = i - step;
      if (k >= 0 && k < n && i !== i0) {
        let lo = 0;
        let hi = 1;
        for (let it = 0; it < 20; it++) {
          const t = (lo + hi) / 2;
          road.query(x[k] + (x[i] - x[k]) * t, z[k] + (z[i] - z[k]) * t, q);
          if (q.found && q.distance >= q.halfWidth) hi = t;
          else lo = t;
        }
        jx = x[k] + (x[i] - x[k]) * hi;
        jz = z[k] + (z[i] - z[k]) * hi;
      }
      road.query(jx, jz, q);
      if (!q.found) continue;
      out.push({
        x: jx,
        z: jz,
        dx: (x[j] - x[i]) / l,
        dz: (z[j] - z[i]) / l,
        width: w.sec.paveL + w.sec.paveR,
        surface: w.tpl.surface === 'dirt' ? 'dirt' : 'tarmac',
        kind: w.kind,
        along: q.along,
        side: q.lateral > 0 ? 1 : -1,
        path: -1,
      });
    }
  }
  return out.sort((a, b) => a.along - b.along);
}

/** Two side road rails that end and start closer than this (m) are one rail (`netSideRoadRails`). */
const RAIL_JOIN_GAP = 8;

/**
 * `MapDef.sideRoadRails` on a v2 network (`NetworkDef.sideMouths`): each rail laid out on the network's side ways as v1
 * does on its paths (`sideRoadRailRuns`), then carried as a stage-road run whose whole line is its `bend` polyline (the
 * barrier mesh and colliders read the stage road and the v1 paths only).
 */
function netSideRoadRails(
  net: Network,
  road: Road,
  ground: TerrainSampler,
  rules: readonly SideRoadRail[],
): BarrierRun[] {
  const ways = net.ways.filter((w) => !w.stage && !w.internal && w.sec);
  const local = new PathNetwork(
    ways.map((w): PathDef => {
      // (the middle of the paving, not the way's line: a way with more lanes one way than the other is paved wider on
      // that side, and the rail stands off its paving's edge)
      const c = (w.sec.paveL - w.sec.paveR) / 2;
      const pts: number[] = [];
      for (let i = 0; i < w.al.n; i++)
        pts.push(w.al.x[i] + w.al.tz[i] * c, w.al.z[i] - w.al.tx[i] * c);
      return {
        kind: w.kind,
        width: w.sec.paveL + w.sec.paveR,
        surface: 'tarmac',
        pts,
      };
    }),
  );
  const ctx = { road, net: local };
  const out: BarrierRun[] = [];
  for (const run of sideRoadRailRuns(local, road, rules)) {
    const pts: number[][] = [];
    for (let a = run.from; ; a += 0.5) {
      const d = Math.min(a, run.to);
      const p = barrierPoint(ctx, ground, run, d);
      const last = pts[pts.length - 1];
      pts.push([
        p.x,
        p.z,
        last ? last[2] + Math.hypot(p.x - last[0], p.z - last[1]) : 0,
      ]);
      if (d >= run.to) break;
    }
    if (pts[pts.length - 1][2] < 3) continue;
    // (outward: away from the side way's centre, as on its path)
    const m = pts[pts.length >> 1];
    const f = frameAt(ctx, run, (run.from + run.to) / 2);
    const k = Math.min(pts.length - 1, (pts.length >> 1) + 1);
    const tx = pts[k][0] - pts[(pts.length >> 1) - 1][0];
    const tz = pts[k][1] - pts[(pts.length >> 1) - 1][1];
    let left = (m[0] - f.x) * tz - (m[1] - f.z) * tx > 0;
    let line = pts;
    // A rail picked up on the next way where the last one stopped (a node between two ways) carries on as one rail,
    // the gap at the node bridged straight.
    const prev = out[out.length - 1];
    const joined =
      prev?.bend &&
      prev.rule.rusty === run.rule.rusty &&
      railJoin(prev.bend.pts, prev.side === 1, pts, left);
    if (joined) {
      out.pop();
      line = joined.pts;
      left = joined.left;
    }
    const len = line[line.length - 1][2];
    // (its foot: the land under each point, eased over RAIL_FOOT_EASE m - the run is too long for one straight top
    // between its ends; `start` just before 0, so every row of the run reads it, barrierPoint)
    railFeet(line, ground);
    out.push({
      rule: run.rule,
      side: left ? 1 : -1,
      from: 0,
      to: len,
      bend: { start: -1e-3, dir: 1, len: len + 1e-3, pts: line },
    });
  }
  return out;
}

/** A side road rail's foot follows the land under it averaged over this many metres either side (`netSideRoadRails`). */
const RAIL_FOOT_EASE = 2;

/** Each point of a rail polyline ([x, z, metres]) gets its foot height, the land under it eased along the rail. */
function railFeet(pts: number[][], ground: TerrainSampler): void {
  const raw = pts.map((p) => ground.height(p[0], p[1]));
  let j0 = 0;
  let j1 = 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    while (j1 < pts.length && pts[j1][2] <= pts[i][2] + RAIL_FOOT_EASE)
      sum += raw[j1++];
    while (pts[j0][2] < pts[i][2] - RAIL_FOOT_EASE) sum -= raw[j0++];
    pts[i][3] = sum / (j1 - j0);
  }
}

/**
 * Two rail polylines ([x, z, metres]) as one, each turned as it must be for the end of one to meet the start of the
 * other within `RAIL_JOIN_GAP` with both rails on the same side of the line; undefined when they do not meet.
 */
function railJoin(
  a: number[][],
  aLeft: boolean,
  b: number[][],
  bLeft: boolean,
): { pts: number[][]; left: boolean } | undefined {
  let best: { ra: boolean; rb: boolean; d: number } | undefined;
  for (const ra of [false, true])
    for (const rb of [false, true]) {
      if ((ra ? !aLeft : aLeft) !== (rb ? !bLeft : bLeft)) continue;
      const p = ra ? a[0] : a[a.length - 1];
      const q = rb ? b[b.length - 1] : b[0];
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < RAIL_JOIN_GAP && (!best || d < best.d)) best = { ra, rb, d };
    }
  if (!best) return undefined;
  const pts: number[][] = [];
  for (const p of [
    ...(best.ra ? [...a].reverse() : a),
    ...(best.rb ? [...b].reverse() : b),
  ]) {
    const l = pts[pts.length - 1];
    pts.push([p[0], p[1], l ? l[2] + Math.hypot(p[0] - l[0], p[1] - l[1]) : 0]);
  }
  return { pts, left: best.ra ? !aLeft : aLeft };
}

/**
 * The lateral (+ = left) from `line` at `along` of the barrier on that side of the road under it (the way paving the
 * line there, either way round), or of this stage's own barrier on that side of the line (the median's Jersey is the
 * stage's, `medianHandover`): the split plates sit on it (stage-signs.ts).
 */
function lineBarrierInfo(
  net: Network,
  field: NetField,
  line: Road,
  road: Road,
  along: number,
  side: 1 | -1,
): { t: number; kind: string } | undefined {
  const s = line.at(along);
  const off = (b: { pt: [number, number]; kind: string } | undefined) =>
    b && {
      t: (b.pt[0] - s.x) * s.tz - (b.pt[1] - s.z) * s.tx,
      kind: b.kind,
    };
  const on = field.pavingWay(s.x, s.z);
  if (on) {
    const { w, p } = on;
    const same = w.al.tx[p.i] * s.tx + w.al.tz[p.i] * s.tz >= 0;
    const b = off(
      barrierPointInfo(net, field, w, p.s, (side === 1) === same ? 0 : 1),
    );
    if (b) return b;
  }
  const q = road.query(s.x, s.z, newRoadQuery());
  if (!q.found) return undefined;
  let best: { t: number; kind: string } | undefined;
  for (const sd of [0, 1] as const) {
    const b = off(barrierPointInfo(net, field, net.stage, q.along, sd));
    if (!b || Math.sign(b.t) !== side || Math.abs(b.t) > LINE_REACH) continue;
    if (!best || Math.abs(b.t) < Math.abs(best.t)) best = b;
  }
  return best;
}

/** `lineBarrierInfo` takes this stage's barrier within this far of the line (m): the median between the two. */
const LINE_REACH = 15;
