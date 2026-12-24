import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ShapeUtils,
  Vector2,
  type Group,
  type Object3D,
} from 'three';
import { getAssetMeta } from '../../../assets/catalog';
import { isTreeType } from '../../../trees/species';
import { hash3 } from '../../../../../shared/rng';
import { Noise2D, smoothstep } from '../../../../../shared/noise';
import type { SurfaceId } from '../../../physics/surfaces';
import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import type { Landmark } from '../../../world/landmarks';
import { addLean, type ScatterInstance } from '../../../world/scatter';
import type { World } from '../../../world/world';
import { newRoadQuery } from '../../../world/road';
import { STAGE_EDGE } from '../../../world/road-slab';
import { Local } from '../../ajvatovci/hilltop/build/shapes';
import { Bucket, subdivide } from '../../ajvatovci/start-row/build/kit';
import { tileOf } from '../../ajvatovci/start-row/build/materials';
import type { BuildingDef } from '../../shared/types';
import { boxCollider, cylinderCollider, turnedBoxCollider } from './common';
import {
  bayCars,
  buildLot,
  slabOutline,
  onLot,
  onLotPaving,
  type RoadJoint,
  SLAB,
  slabHeight,
  SREDNO,
  wallColliders,
  SREDNO_BUS,
  TRAIL,
  VIDIKOVEC,
} from './car-parks';
import { gazebo } from './park';
import {
  drawGarden,
  drawGazebo,
  drawMarkings,
  drawParkGround,
  gardenColliders,
  drawPiece,
  GAZEBO,
  gardenAreas,
  gazeboCollider,
  nearStoneRoad,
  parkColliders,
  parkPieces,
  parkPlants,
  STONE_ROAD_WIDTH,
  stoneRoadAreas,
  srednoStairsArea,
} from './lot-park';
import {
  BOARD,
  buildBoard,
  buildShelter,
  buildSign,
  buildTower,
  GATE_AREAS,
  SHELTER,
  SIGN,
  TOWER_LEFT,
  TOWER_RIGHT,
} from './gate';
import {
  HOTEL,
  HOTEL_AREAS,
  HOTEL_CARS,
  buildHotelSite,
  hotelColliders,
} from './hotel';
import { buildNereziChurch } from './nerezi-church';
import {
  buildHairpinIslands,
  HAIRPIN_ISLAND_AREAS,
  hairpinColliders,
  hairpinKeepsClear,
  hairpinGround,
  hairpinSurface,
  hairpinAsphalt,
} from './hairpin-islands';
import { buildPicnic, PICNIC_AREAS, picnicColliders } from './picnic';
import {
  buildRestaurant,
  RESTAURANT_AREAS,
  RESTAURANT_TREES,
  restaurantColliders,
} from './restaurant';
import { YARD_PLANTS } from './restaurant-yard';
import { buildLookout, buildRuins, ruinsLayout } from './outposts';
import { buildSrednoChurch, NAVE_X0 } from './sredno-church';
import {
  BALCONY_BLOCK,
  BALCONY_BOX,
  BALCONY_SIZE,
  blockRect,
  buildBalconyBlock,
  buildCurvedBlock,
  CURVED_BLOCK,
  CURVED_BOX,
  CORNER_HOUSE,
  CURVED_SIZE,
  GARDEN,
} from './start-blocks';
import {
  buildStartWall,
  WALL_SITE,
  startWallColliders,
  wallAreas,
} from './start-wall';
import {
  buildStartLot,
  START_LOT,
  START_LOT_AREAS,
  START_LOT_CARS,
  START_LOT_PLANTS,
} from './start-lot';
import { gapAsphalt, lotAsphalt, LotTarmac } from './gap-asphalt';
import {
  buildParkHouses,
  INN_SITE,
  INN_TREES,
  PARK_HOUSE_AREAS,
  PARK_HOUSE_IDS,
  parkHouseColliders,
} from './park-houses';
import {
  buildStopIsland,
  STOP_AREAS,
  STOP_IDS,
  STOP_PLANTS,
  stopColliders,
  stopGround,
  stopSurface,
} from './stop-island';
import {
  buildFinishCorner,
  FINISH_CORNER_AREAS,
  FINISH_CORNER_TREES,
  finishCornerColliders,
  onFinishCorner,
} from './finish-corner';
import { longCracks } from './cracks';
import { buildStation } from './station';
import {
  START_LOT_SLABS,
  START_LOTS_AREAS,
  START_LOTS_CARS,
  START_LOTS_SITE,
} from './start-lots';
import {
  buildResidenceRoof,
  RESIDENCE,
  RESIDENCE_ID,
  wallTop,
} from './residence-roof';
import { buildCourts, COURT_AREAS, courtColliders } from './start-courts';
import {
  buildCornerHouse,
  CORNER,
  CORNER_SITE,
  CORNER_TOP,
} from './corner-house';
import {
  buildFinishHuts,
  HUT_AREAS,
  HUT_PLANTS,
  hutSurface,
  HUT_IDS,
  hutColliders,
} from './finish-huts';
import { buildShell, buildYard, SHELLS, YARD, YARD_RECT } from './start-shells';
import {
  buildGraffitiWall,
  graffitiMesh,
  wallMesh,
  graffitiWallColliders,
  WALL_SITE as GRAFFITI_SITE,
  wallStretches,
} from './graffiti-wall';
import {
  ARCH,
  ARCH_SITE,
  ARCH_TOP,
  buildArchBlock,
  buildTerraceBlock,
  TERRACE,
  TERRACE_SITE,
  TERRACE_TOP,
  TOWER,
} from './start-towers';
import {
  buildTrailLot,
  ISLAND_PLANTS,
  PILE_PLANTS,
  SIDE_ROAD_BLOCK,
  TRAIL_LOT_AREAS,
  TRAIL_SCRUB,
  TRAIL_LOT_REPLACES,
  TRAIL_PINES,
  TRAIL_STAND_OAKS,
  TRAIL_CARS,
  TRAIL_TERRACE_PLANTS,
  TRAIL_START,
  TRAIL_WOOD,
  TRAIL_UNDERSTOREY,
  TRAIL_VERGE,
  trailLotColliders,
} from './trail-lot';
import { buildLodge, buildPlatform } from './summit';
import {
  LODGE,
  LOOKOUT,
  LOT_FLAGPOLE,
  SREDNO_LOT,
  SREDNO_BANDS,
  LOT_WEST_X,
  VIDIKOVEC_LOT,
  VIDIKOVEC_LOT_CENTRE,
  LOWER_STATION,
  NEREZI_AREAS,
  NEREZI_CHURCH,
  areasBox,
  onAreas,
  OUTPOST_AREAS,
  PLATFORM,
  RESTAURANT,
  RUINS,
  SREDNO_AREAS,
  SREDNO_CHURCH,
  STATION_LENGTH,
  STATION_WIDTH,
  SUMMIT_AREAS,
  toLocal,
  toWorld,
  inPolygon,
  PULLOFF_FRONTAGE_FROM,
  PULLOFF_GRAVEL,
  ROADSIDE_GAZEBO,
  ROADSIDE_GAZEBO_APOTHEM,
  PULLOFF_GAZEBO,
  PULLOFF_GAZEBO_APOTHEM,
  groundIn,
  UPPER_STATION,
  type Area,
  type Site,
} from './sites';
import { SPLIT_PLANTS } from './road-split';

/**
 * The ai-generated landmarks of Vodno Hillclimb, from the Ajvatovci hilltop's kit (`ajvatovci/hilltop/build/shapes.ts`):
 * the three-lobed church and the lower cable car station at Sredno Vodno (the finish), the Millennium Cross platform, the
 * mountain lodge and the upper station on the summit, the five-domed church of St. Panteleimon at Gorno Nerezi, the
 * observation tower on Abedishte and the ruins of Markovi Kuli. Far landmarks: the rough shape and the materials of the
 * Ajvatovci church, fewer details. Positions in `sites.ts`, notes in the map's DETAILS.md. Pure data here - safe in node.
 */
interface Plant {
  asset: string;
  site: Site;
  x: number;
  z: number;
  scale: number;
  /** A fixed variant / heading (rad) for a placed prop (a parked car); a tree or plant gets a seeded one. */
  variant?: number;
  rotY?: number;
  /** Metres above the ground (a car on a raised paving). */
  lift?: number;
  /** Lean it with the ground (a car on a sloping lot): its wheels sit on the slope instead of a level body sinking in. */
  fit?: boolean;
}

interface Spec {
  id: string;
  areas: Area[];
  /** Placeholder buildings this landmark stands in for besides those whose centre lies in its areas. */
  replaces?: (b: BuildingDef) => boolean;
  colliders: (ground: TerrainSampler) => StaticCollider[];
  plants?: Plant[];
  /** The surface the car drives on where the landmark paves the ground (physics only). */
  surfaceAt?: (x: number, z: number) => SurfaceId | undefined;
  pavedBesideRoad?: Landmark['pavedBesideRoad'];
  /** The raised ground the car drives on (NaN elsewhere): a slab's top. */
  groundOverride?: Landmark['groundOverride'];
  /** No junction dressing (closure rows, marshals) at (x, z): the landmark's own roads are open there. */
  keepsClear?: (x: number, z: number) => boolean;
  /** Meshes of their own (a ground surface with its own material), added beside the bucket's. */
  meshes?: (
    ground: (x: number, z: number) => number,
    world: World,
  ) => Object3D[];
  /** Writes the structures into the bucket, `at` = a structure's frame on the ground under its site. */
  build: (
    at: (site: Site, tile: string) => Local,
    ground: (x: number, z: number) => number,
    world: World,
  ) => void;
}

function landmark(spec: Spec): Landmark {
  // Scatter asks every landmark for every candidate (grass included): most are nowhere near.
  const box = areasBox(spec.areas);
  return {
    id: spec.id,
    occupies: (x, z, margin) =>
      x > box[0] - margin &&
      x < box[1] + margin &&
      z > box[2] - margin &&
      z < box[3] + margin &&
      onAreas(spec.areas, x, z, margin),
    replaces: (b) => onAreas(spec.areas, b.x, b.z, 0) || !!spec.replaces?.(b),
    colliders: (ground) => spec.colliders(ground),
    surfaceAt: spec.surfaceAt,
    pavedBesideRoad: spec.pavedBesideRoad,
    groundOverride: spec.groundOverride,
    keepsClear: spec.keepsClear,
    instances: (ground): ScatterInstance[] =>
      (spec.plants ?? []).map((p, i) => {
        const [x, z] = toWorld(p.site, p.x, p.z);
        const h = hash3(i, 9, 5, 5101);
        const inst: ScatterInstance = {
          asset: p.asset,
          // Trees: the placement stage sets variant, rotation and scale (trees/placement.ts).
          variant:
            p.variant ??
            (isTreeType(p.asset) ? 0 : h % getAssetMeta(p.asset).variants),
          x,
          y: ground.height(x, z) + (p.lift ?? 0),
          z,
          rotY: p.rotY ?? ((h >>> 8) % 628) / 100,
          scale: p.scale,
          tiltX: 0,
          tiltZ: 0,
        };
        if (p.fit) {
          // (the ground's slope over the car's footprint: the body's up leans to the downhill side, square to it)
          const gx = (ground.height(x + 1, z) - ground.height(x - 1, z)) / 2;
          const gz = (ground.height(x, z + 1) - ground.height(x, z - 1)) / 2;
          const g = Math.hypot(gx, gz);
          if (g > 1e-4) addLean(inst, -gx / g, -gz / g, Math.atan(g));
        }
        return inst;
      }),
    *build(world: World): Generator<void, Group> {
      const bucket = new Bucket();
      const at = (site: Site, tile: string) =>
        new Local(bucket, tile, site, world.analytic.height(site.x, site.z));
      spec.build(at, (x, z) => world.analytic.height(x, z), world);
      yield;
      const group = bucket.build(spec.id);
      for (const m of spec.meshes?.(
        (x, z) => world.analytic.height(x, z),
        world,
      ) ?? [])
        group.add(m);
      group.userData.stats = {
        triangles: bucket.triangles,
        meshes: group.children.length,
      };
      return group;
    },
  };
}

/** The ground level the colliders start at: a little under the structure's ground. */
const base = (ground: TerrainSampler, s: Site): number =>
  ground.height(s.x, s.z) - 0.8;

const HALF_L = STATION_LENGTH / 2;
const HALF_W = STATION_WIDTH / 2;

/** Sredno Vodno: the church of the Nativity of the Theotokos and the lower cable car station. */
export const srednoVodnoLandmark = landmark({
  id: 'vodno-sredno-vodno',
  areas: SREDNO_AREAS,
  // The baked box of the station (the OSM node has no building: bake config `buildings.manual`).
  replaces: (b) => Math.hypot(b.x - 380, b.z + 455) < 4,
  colliders: (g) => {
    const yc = base(g, SREDNO_CHURCH);
    const ys = base(g, LOWER_STATION);
    return [
      boxCollider(SREDNO_CHURCH, [NAVE_X0, -4.2, -3.05, 3.05], yc, 5.6),
      boxCollider(SREDNO_CHURCH, [-4.2, 2.05, -3.05, 3.05], yc, 6.8),
      cylinderCollider(SREDNO_CHURCH, -1.1, -3.05, yc, 3.1, 3.8),
      cylinderCollider(SREDNO_CHURCH, -1.1, 3.05, yc, 3.1, 3.8),
      cylinderCollider(SREDNO_CHURCH, 2.05, 0, yc, 3.1, 3.8),
      boxCollider(LOWER_STATION, [-HALF_L, HALF_L, -HALF_W, HALF_W], ys, 9.6),
    ];
  },
  plants: [
    { asset: 'juniper', site: SREDNO_CHURCH, x: -9, z: -4.6, scale: 0.8 },
    { asset: 'juniper', site: SREDNO_CHURCH, x: -5, z: 6.4, scale: 0.7 },
    { asset: 'pine_tree', site: SREDNO_CHURCH, x: -14.5, z: 4.6, scale: 0.9 },
    { asset: 'cypress_tree', site: SREDNO_CHURCH, x: -11, z: -2, scale: 0.9 },
    { asset: 'cypress_tree', site: SREDNO_CHURCH, x: -11.5, z: 1.5, scale: 1 },
    { asset: 'bush', site: SREDNO_CHURCH, x: 6.2, z: 4.6, scale: 0.7 },
  ],
  build: (at) => {
    buildSrednoChurch(at(SREDNO_CHURCH, 'church'));
    buildStation(
      at(LOWER_STATION, 'lower-station'),
      STATION_LENGTH,
      STATION_WIDTH,
      1,
    );
  },
});

/** Pieces listed at world x, z. */
const AT_WORLD: Site = { x: 0, z: 0, yaw: 0 };

/** The summit: the cross platform (the cross itself is the asset `millennium_cross`), the lodge, the upper station. */
export const summitLandmark = landmark({
  id: 'vodno-summit',
  areas: SUMMIT_AREAS,
  colliders: (g) => {
    const yp = base(g, PLATFORM);
    const yl = base(g, LODGE);
    const yu = base(g, UPPER_STATION);
    const out: StaticCollider[] = [
      cylinderCollider(PLATFORM, 0, 0, yp, 7.2, 6),
      boxCollider(PLATFORM, [-3.2, 3.2, 12, 15.6], yp, 5.8),
      cylinderCollider(LODGE, 0.8, -3, yl, 6, 7),
      cylinderCollider(LODGE, -5.5, 4.5, yl, 4.2, 7),
      cylinderCollider(LODGE, 0, 6, yl, 4.2, 7),
      cylinderCollider(LODGE, 5, 5, yl, 4.2, 7),
      boxCollider(UPPER_STATION, [-HALF_L, HALF_L, -HALF_W, HALF_W], yu, 9.6),
    ];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      out.push(
        cylinderCollider(
          PLATFORM,
          Math.cos(a) * 10.1,
          Math.sin(a) * 10.1,
          yp,
          0.6,
          5.2,
        ),
      );
    }
    return out;
  },
  plants: [
    { asset: 'juniper', site: LODGE, x: 12, z: 2, scale: 0.7 },
    { asset: 'juniper', site: LODGE, x: -13, z: 6, scale: 0.6 },
    { asset: 'rock_boulder', site: PLATFORM, x: 17, z: -6, scale: 1.1 },
    // (the summit road's split above the top car park)
    ...SPLIT_PLANTS.map(([x, z, asset, scale]) => ({
      asset,
      site: AT_WORLD,
      x,
      z,
      scale,
    })),
  ],
  build: (at) => {
    buildPlatform(at(PLATFORM, 'platform'));
    buildLodge(at(LODGE, 'lodge'));
    buildStation(
      at(UPPER_STATION, 'upper-station'),
      STATION_LENGTH,
      STATION_WIDTH,
      -1,
    );
  },
});

/** Gorno Nerezi: the church of St. Panteleimon. */
export const nereziLandmark = landmark({
  id: 'vodno-nerezi',
  areas: NEREZI_AREAS,
  colliders: (g) => {
    const y = base(g, NEREZI_CHURCH);
    return [
      boxCollider(NEREZI_CHURCH, [-5.05, 5.85, -1.9, 1.9], y, 8),
      boxCollider(NEREZI_CHURCH, [-1.9, 1.9, -4.8, 4.8], y, 8),
      boxCollider(NEREZI_CHURCH, [-5.05, -1.9, 1.9, 4.8], y, 6),
      boxCollider(NEREZI_CHURCH, [-5.05, -1.9, -4.8, -1.9], y, 6),
      boxCollider(NEREZI_CHURCH, [1.9, 5.85, 1.9, 4.8], y, 6),
      boxCollider(NEREZI_CHURCH, [1.9, 5.85, -4.8, -1.9], y, 6),
      boxCollider(NEREZI_CHURCH, [-7.95, -5.05, -4.8, 4.8], y, 5),
      cylinderCollider(NEREZI_CHURCH, 5.85, 0, y, 1.9, 5),
    ];
  },
  plants: [
    { asset: 'juniper', site: NEREZI_CHURCH, x: -9.5, z: -5.5, scale: 0.9 },
    { asset: 'juniper', site: NEREZI_CHURCH, x: -9.5, z: 5.5, scale: 0.9 },
    { asset: 'oak_tree', site: NEREZI_CHURCH, x: 4, z: 8.5, scale: 1 },
    { asset: 'cypress_tree', site: NEREZI_CHURCH, x: -11.5, z: -1.5, scale: 1 },
    { asset: 'cypress_tree', site: NEREZI_CHURCH, x: -11, z: 2, scale: 0.9 },
    { asset: 'bush', site: NEREZI_CHURCH, x: -3.5, z: -7, scale: 0.7 },
    { asset: 'bush', site: NEREZI_CHURCH, x: 2, z: 7.2, scale: 0.6 },
  ],
  build: (at) => buildNereziChurch(at(NEREZI_CHURCH, 'church')),
});

/** Outposts: the observation tower on Abedishte, the ruins of Markovi Kuli. */
export const outpostsLandmark = landmark({
  id: 'vodno-outposts',
  areas: OUTPOST_AREAS,
  colliders: (g) => {
    const yt = base(g, LOOKOUT);
    const yr = base(g, RUINS);
    const { stumps, towers } = ruinsLayout();
    return [
      boxCollider(LOOKOUT, [-2.6, 2.6, -2.6, 2.6], yt, 11),
      ...towers.map(([x, z, r, h]) => cylinderCollider(RUINS, x, z, yr, r, h)),
      // The wall stumps (a car does not drive through them).
      ...stumps.map(({ a, b, h }) =>
        turnedBoxCollider(
          RUINS,
          (a[0] + b[0]) / 2,
          (a[1] + b[1]) / 2,
          Math.atan2(b[1] - a[1], b[0] - a[0]),
          Math.hypot(b[0] - a[0], b[1] - a[1]) / 2,
          1.3,
          yr,
          h,
        ),
      ),
    ];
  },
  build: (at) => {
    buildLookout(at(LOOKOUT, 'lookout'));
    buildRuins(at(RUINS, 'ruins'));
  },
});

/** The two car parks (Sredno Vodno at the finish, Vidikovec at the hairpin) and the flagpole of the first. */
/** The Sredno lots' asphalt, gathered by `build` for `meshes`. */
let srednoTarmac = new LotTarmac();
let plazaTarmac = new LotTarmac();
/** The old car parks' asphalt over the road's tile: paler and warmer. */
const LOT_TINT = [1.02, 0.97, 0.87] as const;

export const carParksLandmark = landmark({
  id: 'vodno-car-parks',
  // Placeholder boxes that stand on the stone road go.
  replaces: (b) =>
    nearStoneRoad(
      b.x,
      b.z,
      Math.max(b.w, b.d) / 2 + STONE_ROAD_WIDTH / 2 + 0.5,
    ),
  areas: [
    // Both Sredno lots (local frame: x up the slope, z to the right) with the park strip and the entrance at the far end.
    {
      site: SREDNO_LOT,
      rect: [
        -72,
        LOT_WEST_X + 12,
        SREDNO_BANDS.top[0] - 2,
        SREDNO_BANDS.top[1] + 8,
      ],
    },
    {
      site: SREDNO_LOT,
      rect: [
        -24,
        LOT_WEST_X + 6,
        SREDNO_BANDS.low[0] - 2.5,
        SREDNO_BANDS.low[1] + 2.5,
      ],
    },
    // The gazebo in the park (it stands where OSM has a building: replaced).
    { site: GAZEBO, r: 7 },
    ...VIDIKOVEC_LOT_CENTRE.map(([x, z]) => ({
      site: {
        ...VIDIKOVEC_LOT,
        x: VIDIKOVEC_LOT.x + x,
        z: VIDIKOVEC_LOT.z + z,
      },
      r: 11,
    })),
    // The Vidikovec's whole slab (wider than those circles at its lens and east end).
    {
      site: VIDIKOVEC.site,
      poly: slabOutline(VIDIKOVEC).poly,
    },
    // The stairs between the two Sredno lots (trees grew on them once OSM's trail line under them was dropped).
    { site: SREDNO.site, poly: srednoStairsArea() },
    // The stone road from the Sredno park entrance to the lower cable car station.
    ...stoneRoadAreas().map(({ x, z, r }) => ({
      site: { ...SREDNO_LOT, x, z },
      r,
    })),
    // The lowered garden north of the Vidikovec.
    ...gardenAreas().map(({ x, z, r }) => ({
      site: { ...VIDIKOVEC_LOT, x, z },
      r,
    })),
  ],
  colliders: (g) => [
    cylinderCollider(LOT_FLAGPOLE, 0, 0, base(g, LOT_FLAGPOLE), 0.12, 11),
    gazeboCollider(base(g, GAZEBO)),
    // The rock walls of the mid parking and of its garden are hard borders.
    ...wallColliders(VIDIKOVEC, (x, z) => g.height(x, z)),
    ...gardenColliders((x, z) => g.height(x, z)),
    ...[SREDNO, VIDIKOVEC].flatMap((lot) =>
      parkColliders(lot, (x, z) => g.height(x, z) - 0.8),
    ),
  ],
  plants: [
    { asset: 'flagpole', site: LOT_FLAGPOLE, x: 0, z: 0, scale: 1 },
    ...parkPlants(SREDNO),
    ...parkPlants(VIDIKOVEC),
    // Cars in most of the bays at the top (the references), fewer in the lot below it.
    ...(
      [
        [SREDNO, 0.75, 1],
        [SREDNO_BUS, 0.45, 2],
      ] as const
    ).flatMap(([lot, share, seed]) =>
      bayCars(lot, share, seed).map((c) => ({
        asset: 'street_car',
        site: lot.site,
        x: c.x,
        z: c.z,
        scale: 1,
        variant: c.variant,
        lift: SLAB,
        fit: true,
        // The car model faces +x: turned `turn` from the site's x axis (three.js yaws the other way round).
        rotY: -(lot.site.yaw + c.turn),
      })),
    ),
  ],
  surfaceAt: (x, z) =>
    onLot(SREDNO, x, z) ||
    onLot(SREDNO_BUS, x, z) ||
    onLot(VIDIKOVEC, x, z) ||
    onLot(TRAIL, x, z)
      ? 'tarmac'
      : undefined,
  // (the lots' asphalt on to the road's edge: no crumbled edge or leaves beside it)
  pavedBesideRoad: (x, z) =>
    [SREDNO, SREDNO_BUS, VIDIKOVEC, TRAIL].some((lot) =>
      onLotPaving(lot, x, z),
    ),
  groundOverride: (ground) =>
    slabHeight([SREDNO, SREDNO_BUS, VIDIKOVEC, TRAIL], (x, z) =>
      ground.height(x, z),
    ),
  meshes: () => [
    // (warmer and paler than the road, and next to no cracks in the tile: they are drawn, so none repeats)
    srednoTarmac.mesh('sredno lots asphalt', 'road_tarmac_junction', LOT_TINT),
  ],
  build: (at, ground, world) => {
    srednoTarmac = new LotTarmac();
    // The stage ribbon's outer edge across from a point (road-mesh.ts: its outer column at the half width x STAGE_EDGE,
    // 2 cm over the ground there).
    const q = newRoadQuery();
    const joint: RoadJoint | undefined = world
      ? (x, z) => {
          if (!world.road.query(x, z, q).found || q.distance > 8)
            return undefined;
          const s = world.road.at(q.along);
          const lat = (Math.sign(q.lateral) || 1) * q.halfWidth * STAGE_EDGE;
          const ex = s.x + s.tz * lat;
          const ez = s.z - s.tx * lat;
          return { x: ex, z: ez, y: world.analytic.height(ex, ez) + 0.02 };
        }
      : undefined;
    for (const [lot, tile] of [
      [SREDNO, 'sredno-lot'],
      [SREDNO_BUS, 'sredno-bus-lot'],
      [VIDIKOVEC, 'vidikovec-lot'],
      [TRAIL, 'trail-lot-slab'],
    ] as const) {
      const l = at(lot.site, tile);
      // (the two lots at the finish are the old road's own asphalt: the owner's photo)
      buildLot(
        l,
        lot,
        ground,
        joint,
        lot === SREDNO || lot === SREDNO_BUS
          ? srednoTarmac.face(lot.site, l.baseY)
          : undefined,
      );
      // Height of a point of the lot's frame over the frame's base.
      const base = ground(lot.site.x, lot.site.z);
      const gy = (x: number, z: number): number => {
        const [wx, wz] = toWorld(lot.site, x, z);
        return ground(wx, wz) - base;
      };
      if (lot === SREDNO || lot === SREDNO_BUS) {
        const [z0, z1] = lot === SREDNO ? SREDNO_BANDS.top : SREDNO_BANDS.low;
        longCracks(
          l,
          [-60, LOT_WEST_X, z0, z1],
          (x, z) => onLot(lot, ...toWorld(lot.site, x, z)),
          (x, z) => gy(x, z) + SLAB + 0.02,
          lot === SREDNO ? 70 : 32,
          lot === SREDNO ? 4287 : 4368,
        );
      }
      if (lot === SREDNO_BUS) continue;
      // The hikers' lot: bay lines only (its walls, lamps and sign: trail-lot.ts).
      if (lot === TRAIL) {
        drawMarkings(l, lot, gy);
        continue;
      }
      drawParkGround(l, lot, gy);
      drawMarkings(l, lot, gy);
      for (const piece of parkPieces(lot)) drawPiece(l, piece, gy);
      if (lot === VIDIKOVEC) drawGarden(l, gy);
    }
    drawGazebo(at(GAZEBO, 'gazebo'), groundIn(GAZEBO, ground));
  },
});

/** The kerbed corner between the finish car park and the side road before it (finish-corner.ts). */
export const finishCornerLandmark = landmark({
  id: 'vodno-finish-corner',
  areas: FINISH_CORNER_AREAS,
  colliders: (g) => finishCornerColliders((x, z) => g.height(x, z)),
  plants: FINISH_CORNER_TREES.map(([asset, x, z, scale]) => ({
    asset,
    site: AT_WORLD,
    x,
    z,
    scale,
  })),
  surfaceAt: (x, z) => (onFinishCorner(x, z) ? 'tarmac' : undefined),
  pavedBesideRoad: onFinishCorner,
  meshes: (_, world) => [
    gapAsphalt(
      'finish corner asphalt',
      world,
      'road_tarmac_plain_junction',
      true,
      [585, -337],
    ),
  ],
  build: buildFinishCorner,
});

/** The park's small houses at the finish: the timber stalls, the garden restaurant, a hut (park-houses.ts). */
export const parkHousesLandmark = landmark({
  id: 'vodno-park-houses',
  areas: PARK_HOUSE_AREAS,
  replaces: (b) => PARK_HOUSE_IDS.has(b.id),
  colliders: (g) => parkHouseColliders((x, z) => g.height(x, z)),
  plants: INN_TREES.map(([asset, x, z, scale]) => ({
    asset,
    site: INN_SITE,
    x,
    z,
    scale,
  })),
  build: buildParkHouses,
});

/** The picnic wood beside the finish car park: shelters, tables, the stone path, the stalls' parasols (picnic.ts). */
export const picnicLandmark = landmark({
  id: 'vodno-picnic',
  areas: PICNIC_AREAS,
  colliders: (g) => picnicColliders((x, z) => g.height(x, z)),
  build: (at, ground) =>
    buildPicnic(at(SREDNO_LOT, 'picnic'), groundIn(SREDNO_LOT, ground)),
});

/** The bus stop on the lower Sredno lot: the shelter, the kiosk and the log pavilion on their grass triangle (stop-island.ts). */
export const stopIslandLandmark = landmark({
  id: 'vodno-stop-island',
  areas: STOP_AREAS,
  replaces: (b) => STOP_IDS.has(b.id),
  colliders: (g) => stopColliders((x, z) => g.height(x, z)),
  plants: STOP_PLANTS,
  surfaceAt: stopSurface,
  groundOverride: (g) => stopGround((x, z) => g.height(x, z)),
  build: buildStopIsland,
});

/** The restaurant beside the Sredno church (it replaces OSM building 3974), its plaza and the cedars round it. */
export const restaurantLandmark = landmark({
  id: 'vodno-restaurant',
  areas: RESTAURANT_AREAS,
  colliders: (g) => restaurantColliders((x, z) => g.height(x, z)),
  plants: [...RESTAURANT_TREES, ...YARD_PLANTS].map(([asset, x, z, scale]) => ({
    asset,
    site: RESTAURANT,
    x,
    z,
    scale,
  })),
  meshes: () => [
    plazaTarmac.mesh(
      'restaurant plaza asphalt',
      'road_tarmac_junction',
      LOT_TINT,
    ),
  ],
  build: (at, ground) => {
    plazaTarmac = new LotTarmac();
    const l = at(RESTAURANT, 'restaurant');
    buildRestaurant(
      l,
      (x, z) => ground(...toWorld(RESTAURANT, x, z)) - l.baseY,
      plazaTarmac.face(RESTAURANT, l.baseY),
    );
  },
});

/** The wooden gate at the foot of the road: two lattice log towers, a notice board, a log shelter and an information board. */
export const gateLandmark = landmark({
  id: 'vodno-gate',
  areas: GATE_AREAS,
  colliders: (g) => [
    boxCollider(TOWER_LEFT, [-1.05, 1.05, -1.05, 1.05], base(g, TOWER_LEFT), 9),
    boxCollider(
      TOWER_RIGHT,
      [-1.05, 1.05, -1.05, 1.05],
      base(g, TOWER_RIGHT),
      9,
    ),
    boxCollider(BOARD, [-0.3, 0.3, -1.6, 1.6], base(g, BOARD), 3.6),
    boxCollider(SHELTER, [-2.6, 2.6, -1.9, 1.9], base(g, SHELTER), 4.4),
    boxCollider(SIGN, [-0.2, 0.2, -0.95, 0.95], base(g, SIGN), 3.6),
  ],
  build: (at) => {
    buildTower(at(TOWER_LEFT, 'tower-left'), 0);
    buildTower(at(TOWER_RIGHT, 'tower-right'), 2);
    buildBoard(at(BOARD, 'notice-board'));
    buildShelter(at(SHELTER, 'shelter'));
    buildSign(at(SIGN, 'info-board'));
  },
});

/** Two blocks of flats on the street before the start: they stand in for the baked boxes 7 and 6. */
export const startBlocksLandmark = landmark({
  id: 'vodno-start-blocks',
  areas: [
    { site: BALCONY_BLOCK, rect: blockRect(BALCONY_SIZE, GARDEN.balcony) },
    { site: CURVED_BLOCK, rect: blockRect(CURVED_SIZE, GARDEN.curved) },
    ...wallAreas(),
  ],
  replaces: (b) => b.id === BALCONY_BOX.id || b.id === CURVED_BOX.id,
  colliders: (g) =>
    (
      [
        [BALCONY_BLOCK, BALCONY_SIZE],
        [CURVED_BLOCK, CURVED_SIZE],
      ] as const
    )
      .map(([site, size]) =>
        boxCollider(
          site,
          [-size.width / 2, size.width / 2, -size.depth, 0],
          base(g, site),
          size.height + 0.8,
        ),
      )
      .concat(startWallColliders(g)),
  build: (at, ground) => {
    buildBalconyBlock(at(BALCONY_BLOCK, 'balcony-block'));
    buildCurvedBlock(at(CURVED_BLOCK, 'curved-block'));
    buildStartWall(at(WALL_SITE, 'start-wall'), ground);
  },
});

/** The hotel on the empty lot at the first crossroad (the lot has no baked building): a brick-and-concrete frame, its forecourt, the road wall, the boards. */
export const hotelLandmark = landmark({
  id: 'vodno-crossroad-hotel',
  areas: HOTEL_AREAS,
  colliders: hotelColliders,
  plants: HOTEL_CARS.map(({ variant, x, z, turn }) => ({
    asset: 'street_car',
    site: HOTEL,
    x,
    z,
    scale: 1,
    variant,
    // The car model faces +x: turned `turn` from the road's direction (three.js yaws the other way round).
    rotY: -(HOTEL.yaw + turn),
  })),
  build: buildHotelSite,
});

/** The car park between the main street and the side street at the start of the run-up: asphalt, the tree island, the parked cars. */
export const startLotLandmark = landmark({
  id: 'vodno-start-lot',
  areas: START_LOT_AREAS,
  colliders: () => [],
  plants: [
    ...START_LOT_CARS.map(({ variant, x, z, turn }) => ({
      asset: 'street_car',
      site: START_LOT,
      x,
      z,
      scale: 1,
      variant,
      // The car model faces +x: turned `turn` from the site's x axis (three.js yaws the other way round).
      rotY: -turn,
    })),
    ...START_LOT_PLANTS.map((p) => ({ ...p, site: START_LOT })),
  ],
  meshes: (_, world) => [
    gapAsphalt('start-lot asphalt', world, 'road_tarmac_plain_junction', true, [
      START_LOT.x,
      START_LOT.z,
    ]),
  ],
  build: buildStartLot,
});

/** The roadside gazebo near 1000 m: it stands on baked box 2688 (7.1 m wide) and replaces it, on a levelled pad (`roadside_gazebo`, ../lots.ts). */
export const roadsideGazeboLandmark = landmark({
  id: 'vodno-roadside-gazebo',
  areas: [{ site: ROADSIDE_GAZEBO, r: 5 }],
  colliders: (g) => [
    cylinderCollider(
      ROADSIDE_GAZEBO,
      0,
      0,
      base(g, ROADSIDE_GAZEBO),
      ROADSIDE_GAZEBO_APOTHEM * 1.05,
      3,
    ),
  ],
  build: (at, ground) =>
    gazebo(at(ROADSIDE_GAZEBO, 'roadside-gazebo'), 0, 0, 0, 0, {
      ground: groundIn(ROADSIDE_GAZEBO, ground),
      apothem: ROADSIDE_GAZEBO_APOTHEM,
      roof: '#3f6a3c',
      roofKey: 'sheet',
      open: [0, 4],
      tables: 2,
    }),
});

/**
 * The gravel pull-off at ~2 300 m (left going up; `gazebo_pulloff` pad in ../lots.ts): a small timber gazebo with a table
 * at its back, where the hiking trail leaves (the owner's photos).
 */
const PULLOFF: Site = { x: 1943, z: -239.4, yaw: -1.828 };
/** Trees and bushes round the pull-off (`PULLOFF` frame: x up the road, -z away from it; asset, scale). */
const PULLOFF_PLANTS: [number, number, string, number][] = [
  // south of the gravel and round the gazebo, which stands at its south end where the hiking trail passes
  [-24, -7, 'oak_tree', 0.95],
  [-19, -12, 'hornbeam_tree', 0.9],
  [-25, -15, 'oak_tree', 1],
  [-21, -20, 'oak_tree', 1.05],
  [-13, -19.5, 'hornbeam_tree', 0.85],
  [-8, -21.5, 'oak_tree', 0.95],
  [-4, -19.5, 'hornbeam_tree', 0.8],
  [-15, -7, 'young_tree', 1],
  // a wooded island at the back of the gravel, the wood behind it and a clump in the gravel further up
  [2, -20.5, 'oak_tree', 0.9],
  [9, -25.5, 'hornbeam_tree', 0.9],
  [16, -23, 'oak_tree', 1],
  [21, -17, 'hornbeam_tree', 0.85],
  [13, -12, 'young_tree', 1],
  // the north end, where the gravel narrows to the verge
  [25, -9.5, 'oak_tree', 0.9],
  [28, -6, 'hornbeam_tree', 0.85],
  [-11, -10, 'bush', 1],
  [-17, -5, 'bush', 1],
  [19, -12, 'bush', 1],
  [4, -22.5, 'bush', 1],
];
/**
 * The loose stones on the pull-off (the owner's photos: pale crushed limestone, a sparse scatter of stones 2 - 6 cm across over it,
 * thicker in clumps and away from the road where no wheels pass, a few 8 - 15 cm): where they lie (world x, z), size (m
 * across), on a jittered 0.4 m grid inside the gravel's outline.
 */
/** The pull-off's road side (its outline's last points, 0.35 m off the asphalt): metres from it. */
const PULLOFF_ROAD_SIDE = [
  ...PULLOFF_GRAVEL.slice(PULLOFF_FRONTAGE_FROM),
  PULLOFF_GRAVEL[0],
];
function pulloffRoadDist(x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < PULLOFF_ROAD_SIDE.length; i++) {
    const [ax, az] = PULLOFF_ROAD_SIDE[i - 1];
    const ex = PULLOFF_ROAD_SIDE[i][0] - ax;
    const ez = PULLOFF_ROAD_SIDE[i][1] - az;
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)),
    );
    best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  return best;
}
function pulloffStones(): [number, number, number][] {
  const STEP = 0.4;
  const xs = PULLOFF_GRAVEL.map((p) => p[0]);
  const zs = PULLOFF_GRAVEL.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const z0 = Math.min(...zs);
  const nx = Math.ceil((Math.max(...xs) - x0) / STEP);
  const nz = Math.ceil((Math.max(...zs) - z0) / STEP);
  const u = (h: number, shift: number, bits: number) =>
    ((h >>> shift) & ((1 << bits) - 1)) / ((1 << bits) - 1);
  const out: [number, number, number][] = [];
  for (let i = 0; i <= nx; i++)
    for (let j = 0; j <= nz; j++) {
      const h = hash3(i, j, 7, 9133);
      const x = x0 + (i + u(h, 0, 8)) * STEP;
      const z = z0 + (j + u(h, 8, 8)) * STEP;
      if (!inPolygon(PULLOFF_GRAVEL, x, z)) continue;
      // none on the asphalt or the strip along it (wheels sweep it clean)
      if (pulloffRoadDist(x, z) < 0.6) continue;
      // metres back from the road's edge (the frame's -z), and the 3 m clump the point falls in
      const back = -toLocal(PULLOFF, x, z)[1];
      const clump = u(
        hash3(Math.floor(x / 3), Math.floor(z / 3), 3, 411),
        0,
        10,
      );
      const keep = 0.1 + 0.15 * smoothstep(1.5, 8, back) + 0.25 * clump;
      if (u(h, 16, 10) > keep) continue;
      const r = u(h, 26, 6);
      out.push([
        x,
        z,
        r < 0.92
          ? 0.02 + 0.045 * (r / 0.92) ** 1.5
          : 0.08 + 0.07 * ((r - 0.92) / 0.08),
      ]);
    }
  return out;
}
export const PULLOFF_STONES = pulloffStones();
/**
 * The trees on the pull-off's grass (world x, z; asset, scale; the aerial): a big oak on the wooded island in the middle of
 * the gravel with a hornbeam and bushes, and the clump of thin trees between the strip by the road and the gazebo.
 */
const WORLD: Site = { x: 0, z: 0, yaw: 0 };
const PULLOFF_ISLANDS: [number, number, string, number][] = [
  [1924.6, -244.4, 'oak_tree', 1.1],
  [1922.2, -247.6, 'hornbeam_tree', 0.9],
  [1927.6, -246, 'bush', 1],
  [1921.8, -241.6, 'bush', 0.9],
  [1932, -233, 'oak_tree', 1],
  [1935.6, -230, 'hornbeam_tree', 0.9],
  [1930.2, -229.4, 'young_tree', 1],
  [1936.6, -235.4, 'young_tree', 0.9],
  [1933.6, -236.4, 'bush', 0.8],
  // the row past the north end, behind the track (pines over them on the bank)
  [1929.8, -268.6, 'hornbeam_tree', 0.9],
  [1929.4, -273.4, 'oak_tree', 1],
  [1930.6, -277.6, 'young_tree', 1],
  [1929.6, -281.4, 'hornbeam_tree', 0.95],
  [1928, -276, 'pine_tree', 1],
  [1927.4, -283.6, 'pine_tree', 0.95],
  [1931, -271, 'bush', 0.8],
  [1930.8, -279.8, 'bush', 0.8],
  // (the drive videos: a close wall of broadleaf trees down to the grass, not a spaced row)
  [1930.6, -266.4, 'oak_tree', 0.95],
  [1931, -275.6, 'hornbeam_tree', 0.9],
  [1931.2, -283.6, 'oak_tree', 1],
  [1928.2, -265.6, 'oak_tree', 1.05],
  [1927.8, -270.8, 'hornbeam_tree', 1],
  [1926.8, -279.6, 'oak_tree', 1.05],
  [1931.2, -268.8, 'young_tree', 0.9],
  [1931.4, -281.8, 'bush', 0.9],
];
export const pulloffGazeboLandmark = landmark({
  id: 'vodno-pulloff-gazebo',
  // the gravel (local +x = up the road, -z = away from it) and the gazebo
  areas: [
    { site: WORLD, poly: PULLOFF_GRAVEL },
    { site: PULLOFF_GAZEBO, r: 3 },
  ],
  // Broadleaf trees round the gravel and close behind the gazebo, a couple at its edge by the road, bushes between (the
  // owner's photos: the pull-off is a clearing in the wood).
  plants: [
    ...PULLOFF_ISLANDS.map(([x, z, asset, scale]) => ({
      asset,
      site: WORLD,
      x,
      z,
      scale,
    })),
    ...PULLOFF_PLANTS.map(([x, z, asset, scale]) => ({
      asset,
      site: PULLOFF,
      x,
      z,
      scale,
    })),
  ],
  colliders: (g) => [
    cylinderCollider(
      PULLOFF_GAZEBO,
      0,
      0,
      base(g, PULLOFF_GAZEBO),
      PULLOFF_GAZEBO_APOTHEM * 1.05,
      3,
    ),
  ],
  build: (at, ground) => {
    gazebo(at(PULLOFF_GAZEBO, 'pulloff-gazebo'), 0, 0, 0, 0, {
      ground: groundIn(PULLOFF_GAZEBO, ground),
      apothem: PULLOFF_GAZEBO_APOTHEM,
      roof: '#2f4a33',
      roofKey: 'sheet',
      open: [2],
      tables: 1,
    });
    pulloffStone(at(PULLOFF, 'pulloff-stone'), ground);
  },
});

/**
 * The pull-off's crushed stone (the owner's photos: grey limestone grit, not the land's tan earth): the stone heaps' spill
 * decal (`stoneSpill`, maps/shared/piles.ts) over the gravel's outline, its edge ragged and a little inside it, with worn
 * patches where the earth under it shows (where cars turn in, the path to the gazebo).
 */
function pulloffStone(
  l: Local,
  ground: (x: number, z: number) => number,
): void {
  const noise = new Noise2D(2311);
  const poly = PULLOFF_GRAVEL;
  // (the outline's winding: inward is to the left of travel for a clockwise one, seen with +z down)
  let area = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    area += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  const inward = area > 0 ? 1 : -1;
  const outline: Vector2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 0.45));
    // the edge's inward normal
    const nx = (-(bz - az) / len) * inward;
    const nz = ((bx - ax) / len) * inward;
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      // (a slow wander and a fine ragged bite: no straight run left)
      const inset =
        0.25 +
        1.5 * (0.5 + 0.5 * noise.fbm(x / 2.4, z / 2.4, 3)) +
        0.35 * (0.5 + 0.5 * noise.noise2(x / 0.55 + 31, z / 0.55));
      outline.push(
        new Vector2(x + nx * inset - l.site.x, z + nz * inset - l.site.z),
      );
    }
  }
  // worn patches (world x, z): centre, radii
  const WORN: [number, number, number, number][] = [
    [1933, -243, 1.6, 1.1],
    [1928, -255, 1.2, 0.9],
    [1934, -251, 1.1, 1.5],
  ];
  const holes = WORN.map(([cx, cz, rx, rz], h) => {
    const ring: Vector2[] = [];
    for (let j = 0; j < 20; j++) {
      const a = (j / 20) * Math.PI * 2;
      const k =
        0.6 + 0.45 * noise.noise2(Math.cos(a) * 1.3 + h * 7, Math.sin(a) * 1.3);
      const wx = cx + Math.cos(a) * rx * k;
      const wz = cz + Math.sin(a) * rz * k;
      ring.push(new Vector2(wx - l.site.x, wz - l.site.z));
    }
    return ring;
  });
  // The decal's colour blends into the land's own gravel at its edges (and the worn patches'): the scan's pale grey-beige
  // in the middle (the photos' limestone), warming to the tan earth over its last 2.5 m, so no line shows where it ends.
  const rings = [outline, ...holes];
  const edgeDist = (x: number, z: number): number => {
    let d = Infinity;
    for (const r of rings)
      for (let i = 0; i < r.length; i++) {
        const a = r[i];
        const b = r[(i + 1) % r.length];
        const ex = b.x - a.x;
        const ez = b.y - a.y;
        const t = Math.max(
          0,
          Math.min(1, ((x - a.x) * ex + (z - a.y) * ez) / (ex * ex + ez * ez)),
        );
        d = Math.min(d, Math.hypot(x - a.x - ex * t, z - a.y - ez * t));
      }
    return d;
  };
  const MID = new Color('#ccb8a0');
  const EDGE = new Color('#ceb295');
  const all = [...outline, ...holes.flat()];
  const tris = ShapeUtils.triangulateShape(outline, holes).flatMap(
    // (1.8 m: the pad's ramp bends the ground less than the decal's 4 cm lift over a 1.8 m edge)
    ([a, b, c]) => subdivide([all[a], all[b], all[c]], 1.8),
  );
  const pos: number[] = [];
  const nor: number[] = [];
  const tuv: number[] = [];
  const tcol: number[] = [];
  const [tu, tv] = tileOf('stoneSpill');
  const c = new Color();
  for (const t of tris) {
    const cross =
      (t[1].x - t[0].x) * (t[2].y - t[0].y) -
      (t[1].y - t[0].y) * (t[2].x - t[0].x);
    for (const p of cross > 0 ? [t[0], t[2], t[1]] : t) {
      const wx = p.x + l.site.x;
      const wz = p.y + l.site.z;
      pos.push(p.x, ground(wx, wz) + 0.04, p.y);
      nor.push(0, 1, 0);
      tuv.push(wx / tu, wz / tv);
      const w = smoothstep(
        0.2,
        2.5,
        edgeDist(p.x, p.y) * (0.8 + 0.4 * noise.noise2(wx / 1.7, wz / 1.7)),
      );
      c.copy(EDGE).lerp(MID, w);
      tcol.push(c.r, c.g, c.b);
    }
  }
  const deck = new BufferGeometry();
  deck.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  deck.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  deck.setAttribute('uv', new BufferAttribute(new Float32Array(tuv), 2));
  deck.setAttribute('color', new BufferAttribute(new Float32Array(tcol), 3));
  l.frame.add('stoneSpill', deck);
  pulloffFringe(l, ground, outline, noise, EDGE);
  // the loose stones: a rough, flattened 20-face pebble each, in the heaps' crushed stone scan, a little sunk in the grit
  const spos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  PULLOFF_STONES.forEach(([x, z, size], n) => {
    const h = hash3(n, 3, 1, 7741);
    const yaw = ((h & 1023) / 1023) * Math.PI * 2;
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const r = size / 2;
    const ry = r * (0.45 + 0.25 * (((h >>> 10) & 255) / 255));
    const rz = r * (0.7 + 0.3 * (((h >>> 18) & 255) / 255));
    const tone = 0.88 + 0.22 * (((h >>> 26) & 63) / 63);
    // (on the grit: the decal lies 4 cm over the ground)
    const y0 = ground(x, z) + 0.04 - l.baseY - ry * 0.3;
    const v = PEBBLE.map(([a, b, d], k) => {
      const j = 0.75 + 0.5 * ((hash3(n, k, 2, 133) & 255) / 255);
      const lx = a * r * j;
      const lz = d * rz * j;
      // (into the landmark's frame: world offset turned by the site's yaw)
      const wx = x + lx * c - lz * sn - l.site.x;
      const wz = z + lx * sn + lz * c - l.site.z;
      const fc = Math.cos(l.site.yaw);
      const fs = Math.sin(l.site.yaw);
      return [
        wx * fc + wz * fs,
        y0 + Math.max(0, b) * ry * j * 2,
        -wx * fs + wz * fc,
      ];
    });
    for (const [a, b, d] of PEBBLE_TOP)
      for (const k of [a, b, d]) {
        spos.push(...v[k]);
        uv.push((x + v[k][0] * 0.7) / 2.6, (z + v[k][1] * 3) / 2.6);
        col.push(tone, tone, tone);
      }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(spos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeVertexNormals();
  l.add('aggregate', g, '#efe5d6');
}

/**
 * Grit spilled past the gravel's edge onto the earth (the photos: no clean line where the gravel ends): small ragged
 * patches of the same decal in its edge colour just outside the outline, every metre or so, none by the road.
 */
function pulloffFringe(
  l: Local,
  ground: (x: number, z: number) => number,
  outline: Vector2[],
  noise: Noise2D,
  color: Color,
): void {
  const [tu, tv] = tileOf('stoneSpill');
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const SIDES = 9;
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    const h = hash3(i, 5, 2, 6619);
    if ((h & 255) > 150) continue;
    const p = outline[i];
    const a = outline[(i + n - 1) % n];
    const b = outline[(i + 1) % n];
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const len = Math.hypot(dx, dz) || 1;
    // outward: away from the gravel (the side the next ring point is not on), checked against the gravel's own outline
    let ox = dz / len;
    let oz = -dx / len;
    const wx0 = p.x + l.site.x;
    const wz0 = p.y + l.site.z;
    if (
      inPolygon(PULLOFF_GRAVEL, wx0 + ox * 0.6, wz0 + oz * 0.6) &&
      !inPolygon(PULLOFF_GRAVEL, wx0 - ox * 0.6, wz0 - oz * 0.6)
    ) {
      ox = -ox;
      oz = -oz;
    }
    const out = 0.1 + 0.9 * (((h >>> 8) & 255) / 255);
    const r = 0.2 + 0.45 * (((h >>> 16) & 255) / 255);
    const cx = p.x + ox * out;
    const cz = p.y + oz * out;
    if (pulloffRoadDist(cx + l.site.x, cz + l.site.z) < 3.2) continue;
    const ring: [number, number][] = [];
    for (let k = 0; k < SIDES; k++) {
      const t = (k / SIDES) * Math.PI * 2;
      const rr =
        r *
        (0.6 +
          0.5 *
            (0.5 + 0.5 * noise.noise2(Math.cos(t) + i * 3.1, Math.sin(t) + i)));
      ring.push([cx + Math.cos(t) * rr, cz + Math.sin(t) * rr]);
    }
    const vert = ([x, z]: [number, number]) => {
      const wx = x + l.site.x;
      const wz = z + l.site.z;
      pos.push(x, ground(wx, wz) + 0.04, z);
      nor.push(0, 1, 0);
      uv.push(wx / tu, wz / tv);
      col.push(color.r, color.g, color.b);
    };
    // a fan, counter-clockwise seen from above (+z down: clockwise in x, z)
    for (let k = 0; k < SIDES; k++) {
      vert([cx, cz]);
      vert(ring[(k + 1) % SIDES]);
      vert(ring[k]);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  l.frame.add('stoneSpill', g);
}

/** A unit icosahedron's corners and faces (the loose stones' shape before they are squashed and roughened). */
const PEBBLE: [number, number, number][] = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  const p: [number, number, number][] = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ];
  const l = Math.hypot(1, t);
  return p.map(([a, b, c]) => [a / l, b / l, c / l]);
})();
const PEBBLE_FACES: [number, number, number][] = [
  [0, 11, 5],
  [0, 5, 1],
  [0, 1, 7],
  [0, 7, 10],
  [0, 10, 11],
  [1, 5, 9],
  [5, 11, 4],
  [11, 10, 2],
  [10, 7, 6],
  [7, 1, 8],
  [3, 9, 4],
  [3, 4, 2],
  [3, 2, 6],
  [3, 6, 8],
  [3, 8, 9],
  [4, 9, 5],
  [2, 4, 11],
  [6, 2, 10],
  [8, 6, 7],
  [9, 8, 1],
];

/** The faces a sunk pebble shows: the ones under its middle are pressed flat into the grit (hidden), so they are left out. */
const PEBBLE_TOP = PEBBLE_FACES.filter((f) => f.some((k) => PEBBLE[k][1] > 0));

/** The big hairpin (~2 000 m; its car park and trail start at ~1 830 m): the closed side road's gravel piles, the hikers' car park and the trail start (`trail-lot.ts`). */
export const trailLotLandmark = landmark({
  id: 'vodno-trail-lot',
  areas: TRAIL_LOT_AREAS,
  replaces: (b) => TRAIL_LOT_REPLACES.has(b.id),
  colliders: trailLotColliders,
  plants: [
    // Tall black pines (the owner's photo: ~20-25 m, straight, close together), a few oaks among them, over a low
    // hornbeam / oak understorey.
    ...TRAIL_PINES.map(([x, z, scale]) => ({
      asset: 'tall_black_pine',
      site: AT_WORLD,
      x,
      z,
      scale,
    })),
    ...TRAIL_STAND_OAKS.map(([x, z, asset, scale]) => ({
      asset,
      site: AT_WORLD,
      x,
      z,
      scale,
    })),
    ...ISLAND_PLANTS.map(([x, z, asset, scale]) => ({
      asset,
      site: AT_WORLD,
      x,
      z,
      scale,
    })),
    ...TRAIL_UNDERSTOREY.map(([x, z], i) => ({
      asset: i % 2 ? 'oak_tree' : 'hornbeam_tree',
      site: AT_WORLD,
      x,
      z,
      scale: 0.6,
    })),
    ...TRAIL_SCRUB.map(([x, z, asset, scale]) => ({
      asset,
      site: AT_WORLD,
      x,
      z,
      scale,
    })),
    // Hikers' cars nosed in along the north wall (the aerial photos).
    ...TRAIL_CARS.map(([x, z, turn, variant]) => ({
      asset: 'street_car',
      site: AT_WORLD,
      x,
      z,
      scale: 1,
      variant,
      lift: SLAB,
      rotY: -turn,
      fit: true,
    })),
    ...TRAIL_TERRACE_PLANTS.map(([x, z, asset, scale]) => ({
      asset,
      site: AT_WORLD,
      x,
      z,
      scale,
    })),
    // The wood right to the asphalt's south side and round its far end (the aerial photos).
    ...TRAIL_WOOD.map(([x, z, asset, scale]) => ({
      asset,
      site: AT_WORLD,
      x,
      z,
      scale,
    })),
    ...TRAIL_VERGE.map(([x, z, asset, scale]) => ({
      asset,
      site: TRAIL_START,
      x,
      z,
      scale,
    })),
    // Weeds on the side-road piles (`lift` = the pile's height there).
    ...PILE_PLANTS.map(([x, z, asset, lift]) => ({
      asset,
      site: SIDE_ROAD_BLOCK,
      x,
      z,
      scale: 0.8,
      lift,
    })),
  ],
  build: buildTrailLot,
});

/** The big hairpin's channelised junction on the road network (hairpin-islands.ts): paver and triangle islands, chevrons, signs. */
export const hairpinIslandsLandmark = landmark({
  id: 'vodno-hairpin-islands',
  areas: HAIRPIN_ISLAND_AREAS,
  colliders: hairpinColliders,
  surfaceAt: hairpinSurface,
  groundOverride: hairpinGround,
  keepsClear: hairpinKeepsClear,
  meshes: (_, world) => [hairpinAsphalt(world)],
  build: buildHairpinIslands,
});

/** The tennis courts round the start (start-courts.ts). */
export const startCourtsLandmark = landmark({
  id: 'vodno-start-courts',
  areas: COURT_AREAS,
  colliders: courtColliders,
  build: (at, ground) => buildCourts(at, ground),
});

/** The start lots' asphalt (and the cars on it) over the ground. */
const LOTS_LIFT = 0.1;

/** The car parks OSM maps as areas round the start (start-lots.ts): asphalt and parked cars. */
export const startLotsLandmark = landmark({
  id: 'vodno-start-lots',
  areas: START_LOTS_AREAS,
  colliders: () => [],
  plants: START_LOTS_CARS.map(({ x, z, rotY, variant }) => ({
    asset: 'street_car',
    site: START_LOTS_SITE,
    x: x - START_LOTS_SITE.x,
    z: z - START_LOTS_SITE.z,
    scale: 1,
    variant,
    rotY,
    lift: LOTS_LIFT,
  })),
  meshes: (_, world) => [
    lotAsphalt('start lots asphalt', START_LOT_SLABS.lot, world, LOTS_LIFT),
    // (the junction lot: the village street's tarmac, the street through it drawn over by the lot)
    lotAsphalt(
      'street lot asphalt',
      START_LOT_SLABS.street,
      world,
      LOTS_LIFT,
      'road_tarmac_junction',
    ),
  ],
  build: () => {},
});

/** The red tiled roofs on the Turkish residence by the start (residence-roof.ts): on the baked building's walls. */
export const residenceRoofLandmark = landmark({
  id: 'vodno-residence-roof',
  areas: [],
  colliders: () => [],
  build: (at, ground, world) => {
    const b = world.buildings.buildings.find((x) => x.id === RESIDENCE_ID);
    if (b)
      buildResidenceRoof(at(RESIDENCE, 'residence-roof'), wallTop(b, ground));
  },
});

/** The curved-roof block, the six-storey block and the glass stair tower south of the start's car park (start-towers.ts). */
export const startTowersLandmark = landmark({
  id: 'vodno-start-towers',
  areas: [
    {
      site: ARCH_SITE,
      rect: [-ARCH.hw - 2, ARCH.hw + 2, -ARCH.hd - 2, ARCH.hd + 1],
    },
    {
      site: TERRACE_SITE,
      rect: [-TERRACE.hw - 2, TERRACE.hw, -TERRACE.hd - 4.5, TERRACE.hd + 1],
    },
  ],
  colliders: (g) => [
    boxCollider(
      ARCH_SITE,
      [-ARCH.hw, ARCH.hw, -ARCH.hd, ARCH.hd],
      base(g, ARCH_SITE) - 2,
      ARCH_TOP + 2,
    ),
    boxCollider(
      TERRACE_SITE,
      [-TERRACE.hw, TERRACE.hw, -TERRACE.hd, TERRACE.hd],
      base(g, TERRACE_SITE) - 8,
      TERRACE_TOP + 8,
    ),
    boxCollider(
      TERRACE_SITE,
      [TOWER[0], TOWER[1], TOWER[2], TOWER[3]],
      base(g, TERRACE_SITE) - 8,
      TERRACE_TOP + 8,
    ),
  ],
  build: (at, ground) => {
    buildArchBlock(at(ARCH_SITE, 'arch-block'), ground);
    buildTerraceBlock(at(TERRACE_SITE, 'terrace-block'), ground);
  },
});

/** The house on the bank at the corner before the blocks (corner-house.ts), in place of baked building 9. */
export const cornerHouseLandmark = landmark({
  id: 'vodno-corner-house',
  areas: [
    {
      site: CORNER_SITE,
      rect: [-CORNER.hw - 1, CORNER.hw + 1, -CORNER.hd - 1.2, CORNER.hd + 1],
    },
  ],
  replaces: (b) => b.id === CORNER_HOUSE.id,
  // (in 3 m pieces, the road-side half apart: the house stands close to the road at its middle)
  colliders: (g) =>
    Array.from(
      { length: 8 },
      (_, i) => -CORNER.hw + 1.5 + i * ((2 * CORNER.hw - 3) / 7),
    ).flatMap((x) =>
      [
        [-CORNER.hd, 0],
        [0, CORNER.hd],
      ].map(([z0, z1]) =>
        boxCollider(
          CORNER_SITE,
          [x - 1.5, x + 1.5, z0, z1],
          base(g, CORNER_SITE) - 3,
          CORNER_TOP + 3,
        ),
      ),
    ),
  build: (at, ground) =>
    buildCornerHouse(at(CORNER_SITE, 'corner-house'), ground),
});

/** The hikers' houses across the road from the finish and the lane in front of them (finish-huts.ts). */
export const finishHutsLandmark = landmark({
  id: 'vodno-finish-huts',
  areas: HUT_AREAS,
  plants: HUT_PLANTS,
  surfaceAt: hutSurface,
  replaces: (b) => HUT_IDS.has(b.id),
  colliders: (g) => hutColliders((x, z) => g.height(x, z)),
  build: (at, ground) => buildFinishHuts(at, ground),
});

/** The building site on the left at 250-340 m (start-shells.ts): concrete-frame blocks and the yard by the road. */
export const startSiteLandmark = landmark({
  id: 'vodno-start-site',
  areas: [
    ...SHELLS.map((s) => ({
      site: s.site,
      rect: [-s.w / 2 - 1.5, s.w / 2 + 1.5, -s.d / 2 - 1.5, s.d / 2 + 1.5] as [
        number,
        number,
        number,
        number,
      ],
    })),
    { site: YARD, rect: YARD_RECT },
  ],
  colliders: (g) => [
    ...SHELLS.map((s) =>
      boxCollider(
        s.site,
        [-s.w / 2, s.w / 2, -s.d / 2, s.d / 2],
        base(g, s.site) - 3,
        s.storeys * 3 + 6,
      ),
    ),
    boxCollider(YARD, [6.3, 18.4, -1.3, 1.3], base(g, YARD) - 1, 4.5),
  ],
  build: (at, ground) => {
    SHELLS.forEach((s, i) =>
      buildShell(at(s.site, `shell-${i}`), s, i, ground),
    );
    buildYard(at(YARD, 'site-yard'), ground);
  },
});

/** The graffiti-covered retaining wall on the right at 296-386 m (graffiti-wall.ts). */
export const graffitiWallLandmark = landmark({
  id: 'vodno-graffiti-wall',
  areas: wallStretches().map(({ site, len }) => ({
    site,
    rect: [-0.5, len + 0.5, -0.3, 1.0] as [number, number, number, number],
  })),
  colliders: (g) => graffitiWallColliders((x, z) => g.height(x, z)),
  meshes: (ground) => [wallMesh(ground), graffitiMesh()],
  build: (at, ground) =>
    buildGraffitiWall(at(GRAFFITI_SITE, 'graffiti-wall'), ground),
});

export const VODNO_LANDMARKS: Landmark[] = [
  srednoVodnoLandmark,
  summitLandmark,
  nereziLandmark,
  outpostsLandmark,
  stopIslandLandmark,
  carParksLandmark,
  finishCornerLandmark,
  parkHousesLandmark,
  picnicLandmark,
  restaurantLandmark,
  gateLandmark,
  startBlocksLandmark,
  hotelLandmark,
  startLotLandmark,
  roadsideGazeboLandmark,
  pulloffGazeboLandmark,
  trailLotLandmark,
  hairpinIslandsLandmark,
  startCourtsLandmark,
  residenceRoofLandmark,
  startLotsLandmark,
  startTowersLandmark,
  cornerHouseLandmark,
  startSiteLandmark,
  graffitiWallLandmark,
  finishHutsLandmark,
];
export { VODNO_FLATS } from './sites';
