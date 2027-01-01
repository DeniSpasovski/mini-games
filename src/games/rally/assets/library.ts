import { BufferAttribute, type BufferGeometry, type Material } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash3, hashString } from '../../../shared/rng';
import { variantMaterial } from '../engine/materials';
import { canRequestPerson, materialOf, requestPerson } from './people-pool';
import { crewSeated } from './builders/crew';
import {
  chevronSign,
  chevronSignUs,
  chevronSignW18,
  usRoadSign,
  forestSign,
  cobraLamp,
  twinLamp,
  fanFlag,
  flagpole,
  hayBale,
  hayBaleSquare,
  markerPost,
  markerPostMk,
  markerPostDe,
  markerPostUs,
  roadBarrier,
  streetLamp,
  trafficSignal,
  treePit,
  tapePost,
  tapeSpan,
  villageSign,
  greenhouseTunnel,
  swimmingPool,
} from './builders/props';
import {
  buildingFlat,
  houseDoor,
  housePitched,
  houseWindows,
  houseStone,
} from './builders/buildings';
import { cabbageRow } from './builders/cabbages';
import { clippedHedge } from './builders/hedges';
import {
  packBirch,
  packBush,
  packElm,
  packFir,
  packLilac,
  packMaple,
  packOak,
  packPine,
  packWillow,
} from './builders/tree-packs';
import {
  bench,
  crate,
  drum,
  extinguisherStand,
  floorJack,
  forestBranches,
  forestLog,
  forestRoots,
  forestStump,
  forestTrunk,
  forklift,
  generator,
  handTruck,
  ibcTank,
  jackStands,
  jerrycan,
  palletJack,
  palletStack,
  picnicTable,
  powerPole,
  stepLadder,
  streetBin,
  tableChairs,
  toolChest,
  tripodLight,
  tyreRack,
  tyreStillage,
  utilityBox,
  wallLamp,
  wheelbarrow,
  wheelieBin,
} from './builders/simready';
import {
  crew,
  driver,
  marshal,
  mechanic,
  photographer,
  spectator,
  visitor,
} from './builders/people';
import { rockBoulder, rockSmall } from './builders/rocks';
import {
  ambulance,
  ambulanceUs,
  fireTruck,
  fireTruckMk,
  policeCar,
  streetCar,
  taxi,
} from './builders/vehicles';
import { oldTractor } from './builders/old-tractor-model';
import {
  antennaMast,
  gondolaPylon,
  millenniumCross,
} from './builders/landmarks';
import { catenaryMast, powerPylon } from './builders/power';
import {
  busShelter,
  busStopSign,
  logStack,
  officeContainer,
  scaffoldTower,
  startLights,
} from './builders/roadside';
import { motorwaySignMk } from './builders/motorway-signs';
import { fenceCorner, yardFence } from './builders/yard-fences';
import {
  carTrailer,
  controlBoard,
  finishBoard,
  featherFlag,
  foodTruck,
  fuelTrailer,
  gazeboLong,
  gazeboShort,
  groundSheet,
  pickup,
  portaToilet,
  serviceSemi,
  serviceTow,
  serviceTruck,
  serviceVan,
  teamCar,
  tyreStack,
} from './builders/service';
import {
  concreteBlock,
  crashCushion,
  guardRail,
  jerseyBarrier,
  sandBarrel,
  sandSpill,
  barrierDelineator,
} from './builders/structures';
import {
  corn,
  cornRowCard,
  wheatBlock,
  greenWheatBlock,
  dryCorn,
  dryCornRowCard,
  dryGrass,
  fern,
  fernAutumn,
  grassTuft,
  greenWheat,
  cattails,
  cattailsDry,
  cattailsYoung,
  reeds,
  reedsDry,
  reedsOld,
  rustWeeds,
  spoilHeap,
  reedsYoung,
  springGrass,
  tallGrass,
  tallWeeds,
  greenWeeds,
  flowerWeeds,
  dryWeeds,
  vineRowAutumn,
  vineRowSpring,
  vineRowSummer,
  wheat,
} from './builders/vegetation';
import { rockOutcrop } from './builders/outcrops';
import { getAssetMeta } from './catalog';
import type { AssetBuilder, BuiltAsset } from './types';

/** id -> geometry builder. Metadata (LODs, colliders, variants) lives in catalog.ts. */
export const BUILDERS: Record<string, AssetBuilder> = {
  grass_tuft: grassTuft,
  dry_grass: dryGrass,
  spring_grass: springGrass,
  tall_grass: tallGrass,
  wheat,
  green_wheat: greenWheat,
  wheat_block: wheatBlock,
  green_wheat_block: greenWheatBlock,
  corn,
  dry_corn: dryCorn,
  corn_row: cornRowCard,
  dry_corn_row: dryCornRowCard,
  vine_row: vineRowSummer,
  vine_row_spring: vineRowSpring,
  vine_row_autumn: vineRowAutumn,
  street_lamp: streetLamp,
  cobra_lamp: cobraLamp,
  twin_lamp: twinLamp,
  tree_pit: treePit,
  wall_lamp: wallLamp,
  traffic_signal: trafficSignal,
  rock_boulder: rockBoulder,
  rock_small: rockSmall,
  hay_bale: hayBale,
  hay_bale_square: hayBaleSquare,
  spectator,
  mechanic,
  crew,
  // Its parts name their material (the worker has none): here they get it.
  crew_seated: (ctx) => ({
    parts: crewSeated(ctx).parts.map((p) => ({
      geometry: p.geometry,
      material: materialOf(p.material as unknown as string),
    })),
  }),
  driver,
  marshal,
  photographer,
  visitor,
  tape_post: tapePost,
  tape_span: tapeSpan,
  fan_flag: fanFlag,
  flagpole,
  road_barrier: roadBarrier,
  marker_post: markerPost,
  marker_post_mk: markerPostMk,
  marker_post_de: markerPostDe,
  marker_post_us: markerPostUs,
  chevron_sign: chevronSign,
  chevron_sign_us: chevronSignUs,
  chevron_sign_w18: chevronSignW18,
  us_road_sign: usRoadSign,
  motorway_sign_mk: motorwaySignMk,
  forest_sign: forestSign,
  house_door: houseDoor,
  house_windows: houseWindows,
  house_pitched: housePitched,
  house_stone: houseStone,
  building_flat: buildingFlat,
  concrete_block: concreteBlock,
  jersey_barrier: jerseyBarrier,
  guard_rail: guardRail,
  yard_fence: yardFence,
  fence_corner: fenceCorner,
  crash_cushion: crashCushion,
  sand_barrel: sandBarrel,
  sand_spill: sandSpill,
  barrier_delineator: barrierDelineator,
  street_car: streetCar,
  taxi,
  police_car: policeCar,
  fire_truck: fireTruck,
  fire_truck_mk: fireTruckMk,
  old_tractor: oldTractor,
  ambulance,
  ambulance_us: ambulanceUs,
  service_truck: serviceTruck,
  service_semi: serviceSemi,
  service_tow: serviceTow,
  service_van: serviceVan,
  car_trailer: carTrailer,
  pickup,
  gazebo: gazeboShort,
  gazebo_long: gazeboLong,
  team_car: teamCar,
  tyre_stack: tyreStack,
  tool_chest: toolChest,
  tyre_rack: tyreRack,
  tyre_stillage: tyreStillage,
  jerrycan,
  jack_stands: jackStands,
  table_chairs: tableChairs,
  generator,
  feather_flag: featherFlag,
  ground_sheet: groundSheet,
  trolley_jack: floorJack,
  tripod_light: tripodLight,
  extinguisher_stand: extinguisherStand,
  wheelbarrow,
  hand_truck: handTruck,
  step_ladder: stepLadder,
  wheelie_bin: wheelieBin,
  utility_box: utilityBox,
  street_bin: streetBin,
  bench,
  picnic_table: picnicTable,
  pallet_stack: palletStack,
  drum,
  ibc_tank: ibcTank,
  crate,
  forklift,
  pallet_jack: palletJack,
  forest_stump: forestStump,
  forest_log: forestLog,
  forest_trunk: forestTrunk,
  forest_branches: forestBranches,
  forest_roots: forestRoots,
  food_truck: foodTruck,
  porta_toilet: portaToilet,
  fuel_trailer: fuelTrailer,
  control_board: controlBoard,
  finish_board: finishBoard,
  start_lights: startLights,
  office_container: officeContainer,
  scaffold_tower: scaffoldTower,
  bus_stop_sign: busStopSign,
  bus_shelter: busShelter,
  log_stack: logStack,
  reeds,
  cattails,
  cattails_dry: cattailsDry,
  cattails_young: cattailsYoung,
  reeds_dry: reedsDry,
  reeds_old: reedsOld,
  rust_weeds: rustWeeds,
  spoil_heap: spoilHeap,
  reeds_young: reedsYoung,
  fern,
  fern_autumn: fernAutumn,
  rock_outcrop: rockOutcrop,
  tall_weeds: tallWeeds,
  green_weeds: greenWeeds,
  flower_weeds: flowerWeeds,
  dry_weeds: dryWeeds,
  pack_pine: packPine,
  pack_lilac: packLilac,
  pack_bush: packBush,
  clipped_hedge: clippedHedge,
  cabbage_row: cabbageRow,
  pack_oak: packOak,
  pack_fir: packFir,
  pack_birch: packBirch,
  pack_maple: packMaple,
  pack_elm: packElm,
  pack_willow: packWillow,
  power_pylon: powerPylon,
  power_pole: powerPole,
  catenary_mast: catenaryMast,
  millennium_cross: millenniumCross,
  antenna_mast: antennaMast,
  gondola_pylon: gondolaPylon,
  village_sign: villageSign,
  greenhouse_tunnel: greenhouseTunnel,
  swimming_pool: swimmingPool,
};

/** Seed used for an in-world variant (stable across sessions). */
export function variantSeed(id: string, variant: number): number {
  return hash3(variant, 17, 0, hashString(id));
}

const cache = new Map<string, BuiltAsset>();

/**
 * Shared, cached asset geometry. Every instance of (id, variant, lod) in the
 * world references the same BuiltAsset - never clone these per instance.
 */
export function getAsset(id: string, variant: number, lod: number): BuiltAsset {
  const spec = getAssetMeta(id).lods[lod];
  if (spec?.oneVariant) variant = 0;
  const key = `${id}:${variant}:${lod}`;
  let a = cache.get(key);
  if (!a) {
    a = buildAsset(id, variantSeed(id, variant), variant, lod);
    cache.set(key, a);
  }
  return a;
}

/** True when `getAsset(id, variant, lod)` is already built (a cache hit, no build). */
export function hasAsset(id: string, variant: number, lod: number): boolean {
  const spec = getAssetMeta(id).lods[lod];
  return cache.has(`${id}:${spec?.oneVariant ? 0 : variant}:${lod}`);
}

/** Drops a built level (`getAsset` builds it again when it is asked for): its geometry is freed. Materials are shared and stay. */
export function evictAsset(id: string, variant: number, lod: number): void {
  const key = `${id}:${variant}:${lod}`;
  const a = cache.get(key);
  if (!a) return;
  for (const p of a.parts) p.geometry.dispose();
  cache.delete(key);
}

/** True when `requestAsset` can build `id` in the background. */
export function canBuildAway(id: string): boolean {
  return canRequestPerson(id);
}

/**
 * Starts `getAsset(id, variant, lod)` off the main thread (a person's detailed levels: people-pool.ts) and calls `done`
 * once it is in the cache. false when it cannot (no worker, not a person): build it with `getAsset`.
 */
export function requestAsset(
  id: string,
  variant: number,
  lod: number,
  done: () => void,
): boolean {
  if (!canRequestPerson(id)) return false;
  requestPerson(id, variantSeed(id, variant), variant, lod, (a) => {
    // The worker failed on it: here, where the error shows.
    const key = `${id}:${variant}:${lod}`;
    if (!cache.has(key))
      cache.set(
        key,
        a ?? buildAsset(id, variantSeed(id, variant), variant, lod),
      );
    done();
  });
  return true;
}

/** Uncached build with an explicit seed (asset debugger). Caller disposes geometry. */
export function buildAsset(
  id: string,
  seed: number,
  variant: number,
  lod: number,
): BuiltAsset {
  const b = BUILDERS[id];
  if (!b)
    throw new Error(
      `No builder for asset "${id}" (assets/library.ts BUILDERS)`,
    );
  const meta = getAssetMeta(id);
  return b({ seed, variant, lod: Math.min(lod, meta.lods.length - 1) });
}

export function cachedAssetCount(): number {
  return cache.size;
}

/**
 * Every variant of (id, lod) merged per material into one geometry, each vertex tagged with `variantId`
 * (engine/materials.ts `variantMaterial`): the streamer draws all variants of an asset with ONE InstancedMesh per
 * material. null when not worth it or not possible: one variant / `oneVariant` / `separateVariants` / `lazy` LODs, more than
 * VARIANT_SET_TRIS (vegetation: VEGETATION_SET_TRIS) triangles in all (every instance runs the vertex shader over all
 * of them), or parts whose
 * attributes differ (cannot be merged).
 */
export function getVariantSet(id: string, lod: number): BuiltAsset | null {
  const key = `${id}:${lod}`;
  if (variantSets.has(key)) return variantSets.get(key)!;
  const meta = getAssetMeta(id);
  const spec = meta.lods[lod];
  let set: BuiltAsset | null = null;
  if (
    VARIANT_SETS &&
    meta.variants > 1 &&
    !spec.oneVariant &&
    !spec.separateVariants &&
    !spec.lazy
  ) {
    const groups = new Map<Material, BufferGeometry[]>();
    let tris = 0;
    const cap =
      meta.category === 'vegetation' ? VEGETATION_SET_TRIS : VARIANT_SET_TRIS;
    // Stop building variants once the cap is passed (a slow builder would stall the load for nothing).
    for (let v = 0; v < meta.variants && tris <= cap; v++)
      for (const part of getAsset(id, v, lod).parts) {
        const g = part.geometry.clone();
        const n = g.getAttribute('position').count;
        tris += (g.index?.count ?? n) / 3;
        g.setAttribute(
          'variantId',
          new BufferAttribute(new Float32Array(n).fill(v), 1),
        );
        let list = groups.get(part.material);
        if (!list) groups.set(part.material, (list = []));
        list.push(g);
      }
    const sameAttributes = [...groups.values()].every((list) => {
      const names = (g: BufferGeometry) =>
        Object.keys(g.attributes).sort().join();
      return list.every((g) => names(g) === names(list[0]));
    });
    if (tris <= cap && sameAttributes) {
      set = {
        parts: [...groups].map(([material, list]) => {
          // (corners stay shared: each is worked out once an instance, not once a triangle)
          const shared = list.every((g) => g.index);
          const geometry = mergeGeometries(
            shared ? list : list.map((g) => (g.index ? g.toNonIndexed() : g)),
            false,
          )!;
          geometry.computeBoundingSphere();
          return { geometry, material: variantMaterial(material) };
        }),
      };
    }
    for (const list of groups.values()) for (const g of list) g.dispose();
  }
  variantSets.set(key, set);
  // The variants' own shapes are drawn no more (a plant's are still read for its shade: world/aerial-trees.ts).
  if (set && meta.category !== 'vegetation')
    for (let v = 0; v < meta.variants; v++) cache.delete(`${id}:${v}:${lod}`);
  return set;
}

/**
 * Triangle cap of a variant set (all variants together). Vegetation is lower: a forest has 100+ near trees, and a
 * 4-variant oak crown would quadruple their vertex work (both passes) - those stay one mesh per variant.
 */
const VARIANT_SET_TRIS = 16000;
const VEGETATION_SET_TRIS = 1200;
/** `?variantsets=0` turns them off (A/B comparisons, debugging a variant); `setVariantSets` switches at runtime. */
let VARIANT_SETS =
  typeof location === 'undefined' ||
  new URLSearchParams(location.search).get('variantsets') !== '0';
const variantSets = new Map<string, BuiltAsset | null>();

/** Turn variant sets on / off (dev A/B: `InstanceStreamer.reset()` afterwards rebuilds the buckets). */
export function setVariantSets(on: boolean): void {
  VARIANT_SETS = on;
  variantSets.clear();
}
// Dev: `__setVariantSets(false); __rally.streamer.reset(__rally.camera.position)` from the console.
(globalThis as { __setVariantSets?: typeof setVariantSets }).__setVariantSets =
  setVariantSets;
