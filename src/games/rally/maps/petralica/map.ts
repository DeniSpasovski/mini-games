import {
  buildingsFromData,
  bridgeChannelCrossings,
  lengthenBridges,
  routePoints,
  routeSpans,
} from '../shared/real-map';
import { greenInSpring, seedingGrass } from '../shared/seasonal-grass';
import type {
  HeightmapDef,
  HorizonDef,
  LakeDef,
  LandcoverDef,
  MapDef,
  PathDef,
  RasterDef,
  ScatterRule,
} from '../shared/types';
import canopy from './canopy.json';
import data from './data.json';
import horizon from './horizon.json';
import { petralicaInfo as info } from './info';
import { LOAD_FIRST } from './load-first';
import network from './network.json';
import { GRAVEL, pavedNetwork, trackPaths } from './tracks';
import { villageBuildings, villageLawns } from './village';
import { hamletCover, hamletLawns, hamletPads } from './hamlets/layout';
import { ginovciPads } from './ginovci/layout';
import {
  EDGING,
  NEW_ROAD,
  RAILS,
  valleyPads,
  WORKS_COVER,
} from './valley/layout';
import { CLUMPS, gardenBeds, ROWS_ANGLE } from './garden-beds';
import { Landcover } from '../../world/real-data';
import { withProfile } from '../../world/v2/profiles';
import type { NetworkData, NetworkPatch } from '../../world/v2/types';
import { forestEdge } from '../shared/forest-edge';
import { forestFloor } from '../shared/forest-floor';

/**
 * "Petralica" - real-world mountain stage in Rankovce municipality, north-east North Macedonia: Ginovci village
 * -> across the E-871 -> straight valley road up to Petralica -> narrow switchback track
 * through oak woods and pasture. ~9.6 km of road, 478 m -> 1040 m above sea level; the stage ends at 8.4 km.
 *
 * Terrain, land cover, roads, houses and the route are baked from open data by
 * `python scripts/realmap/bake.py scripts/realmap/petralica.json` into ./data.json
 * (elevation: Copernicus GLO-30; land cover: ESA WorldCover 2021 + OSM; roads: OSM, plus two
 * parts OSM doesn't have, traced from the route screenshot - see ./DETAILS.md).
 * Edit THIS file for gameplay / look; re-bake only to change the source data.
 * World (0, 0) = 42.2055 N, 22.185 E; +X east, +Z south. Task list: ./TODO.md.
 */

/** Start of the village (m along) and of the hill track above it. */
const VILLAGE = 4300;
const CLIMB = 5350;
/** Maize stands as single plants this near the road (m). */
const MAIZE_PLANTS = 50;

/** Road width by distance along the route (m): valley road, Petralica, hill track. */
function widthAt(along: number): number {
  if (along < VILLAGE) return 5.6;
  if (along < CLIMB) return 5;
  return 4.4;
}

/**
 * The woods follow the real canopy (scripts/realmap/canopy.py): full density where it is closed, none in the gaps;
 * trees sized by the stand height there against `stand`, the cover's typical stand (m).
 */
const canopyOf = (stand: number): ScatterRule['canopy'] => ({
  full: 0.8,
  min: 0.125,
  height: stand,
});
const OAK_STAND = 8;
const PINE_STAND = 11;
/** Bushes in the gaps between the real crowns: full where there is no canopy, none from a closed stand up. */
const GAPS: ScatterRule['canopy'] = { full: 0.75, min: 0.2, open: true };
/** Field-edge hedges only where the canopy model sees trees or shrubs along them. */
const HEDGED: ScatterRule['canopy'] = { full: 0.35, min: 0.05 };

/** Covers where dry grass grows (detail layer). */
const DRY = ['grass', 'shrub', 'bare', 'urban', 'industrial'];

/** Ginovci (x0, z0, x1, z1): where the house plots along the streets are fenced. */
const GINOVCI: [number, number, number, number] = [-1800, 2850, -550, 3900];
/** No fence of theirs stands closer to the stage road's middle line than this (m): its own are set by hand. */
const FRONT_LINE = 4.9;

/** Paving of the old main road behind the start (m); the bake drew it as narrow as a lane. */
const OLD_ROAD = 7.3;

/** Village land under the plough (x, z rings): the field across the street at 130-200 m, the plots behind the houses. */
const STRIPS = [
  [-1243, 3690, -1130, 3706, -1130, 3766, -1239, 3750],
  [-1335, 3680, -1284, 3680, -1284, 3728, -1335, 3728],
  [-1235, 3796, -1150, 3806, -1150, 3838, -1228, 3838],
  [-1345, 3776, -1300, 3780, -1300, 3806, -1345, 3806],
  [-1232, 3628, -1140, 3642, -1140, 3664, -1210, 3658],
];

/** The baked paths, with the roads that are field tracks on the ground turned to dirt (tracks.ts). */
const { paths, paved } = trackPaths(
  (data.paths as PathDef[]).map((p) =>
    p.kind === 'unclassified' && p.lanes === 2 ? { ...p, width: OLD_ROAD } : p,
  ),
);

/** Is this the old main road (`unclassified` in OSM since the new E-871 opened, still 80 km/h)? */
const isOldRoad = (net: NetworkData, e: NetworkData['edges'][number]) =>
  e.kind === 'unclassified' &&
  e.tags.some(([, t]) => net.tagSets[t]?.maxspeed === 80);

/** `network.json` (`python scripts/realmap/network.py scripts/realmap/petralica-network.json`). */
function roadNetwork(): NetworkData {
  const net = pavedNetwork(network as unknown as NetworkData, paved);
  return {
    ...net,
    edges: net.edges.map((e) => ({
      ...e,
      // (the widths the map drew its roads at, so nothing beside them moves)
      surveyWidth: isOldRoad(net, e)
        ? OLD_ROAD
        : e.kind === 'residential'
          ? 5
          : e.kind === 'service'
            ? 4
            : 5.5,
    })),
    // (the map's own control points: the stage road stays where it was)
    stage: { ...net.stage, cps: data.route as [number, number][] },
  };
}

/**
 * Farm tracks are not the network's to draw, nor the short underpass the new motorway's works left (the map has no
 * tunnel there). The E-871 is a wide state road, not a village street, and so is the old main road behind the start.
 */
function roadPatches(): NetworkPatch[] {
  const net = network as unknown as NetworkData;
  return net.edges.flatMap((e): NetworkPatch[] => {
    if (e.kind === 'track' || e.tags.some(([, t]) => net.tagSets[t]?.tunnel))
      return [{ op: 'dropEdge', edge: e.id }];
    if (e.kind === 'trunk')
      return [{ op: 'setTemplate', edge: e.id, template: 'mk_trunk' }];
    if (isOldRoad(net, e))
      return [{ op: 'setTemplate', edge: e.id, template: 'mk_old_road' }];
    return [];
  });
}

const buildings = villageBuildings(
  buildingsFromData({ ...data.buildings, kinds: undefined }),
  data.route as [number, number][],
);
/** The built-up land, `garden` in the map's land cover (its `paint`). */
const land = new Landcover({
  ...(data.landcover as Omit<LandcoverDef, 'splat' | 'fields'>),
  splat: {},
  paint: [...STRIPS.map((poly) => ({ cover: 'crop', poly })), ...WORKS_COVER],
});
const urban = land.zoneMask(['urban']);
const beds = gardenBeds(
  buildings,
  paths,
  data.route as [number, number][],
  (x, z) => !!urban[land.zoneAt(x, z)],
);

export const petralicaMap: MapDef = {
  ...info,
  // Roads 2.5: the side roads, junctions and village streets are the road network's; the stage road keeps its line,
  // heights and surfaces (`overV1`), so what you drive is unchanged.
  network: withProfile('overV1', {
    data: roadNetwork(),
    // (the farm tracks stay the map's own dirt paths)
    patches: roadPatches(),
    stageOnNetwork: true,
    pack: 'mk-rural',
    // (the far roads are built after the stage loads, and in a race too: they show from the stage)
    loadFirst: LOAD_FIRST,
    raceReach: 1200,
    // Fenced house plots, gates and parked cars along Ginovci's streets (along the stage: ginovci/, valley/).
    yards: {
      box: GINOVCI,
      main: [],
      clear: FRONT_LINE,
    },
    // (a Macedonian village: no kerbed islands where lanes meet)
    islands: false,
    // (a village road: a little of the verge is washed away, more than in flat town streets)
    wornEdges: 0.22,
    // (the canal lies right in the corner of the village street and the main road: no wide curve there)
    squareMouths: [[-1316.71, 3879.41, 0.6]],
  }),
  country: 'mk',
  // Box houses (the newer bake's building kinds would switch them to mesh buildings); the villages are hand-placed.
  buildings,
  // Fenced hazelnut farm + yard, tall trees along the road through the hedge (properties/); the village street, shop and
  // old main road at the start (ginovci/); the roadside from there to past the motorway bridge (valley/); the two hamlets round the first
  // split (hamlets/).
  landmarks: [
    'petralica-properties',
    'petralica-ginovci',
    'petralica-valley',
    'petralica-hamlets',
    'petralica-brook-crossing',
  ],
  // Far land around the map (terrain + land cover) as a backdrop: scripts/realmap/horizon.py.
  horizon: horizon as HorizonDef,
  terrain: {
    baseHeight: 0,
    // Shift so the start (478 m above sea level) sits near y = 0.
    heightmap: { ...(data.heightmap as HeightmapDef), offset: 478 },
    // Real elevation is ~30 m resolution: add the small undulations it can't see.
    layers: [
      { scale: 80, amplitude: 0.9, octaves: 2 },
      { scale: 18, amplitude: 0.22, octaves: 2 },
    ],
    edgeRise: 0,
    pads: [...ginovciPads(), ...valleyPads(), ...hamletPads()],
    flatAreas: [],
    // The brook beside the hill track runs over washed stones.
    streamBeds: ['brook'],
    lawns: [
      ...villageLawns.map((l) => ({ ...l, holes: STRIPS })),
      ...hamletLawns,
    ],
    tilled: beds.soil,
  },
  landcover: {
    ...(data.landcover as Omit<LandcoverDef, 'splat' | 'fields'>),
    // The built-up land round the houses is their gardens: fruit trees, a bed of maize, green grass.
    paint: [
      {
        cover: 'garden',
        angle: ROWS_ANGLE,
        poly: [-2500, -4900, 2500, -4900, 2500, 4900, -2500, 4900],
        over: ['urban'],
      },
      // Strips worked right behind the houses along the start's street and the main road (by eye from aerial photos).
      ...STRIPS.map((poly) => ({ cover: 'crop', angle: 0.25, poly })),
      ...WORKS_COVER,
      ...hamletCover,
    ],
    canopy: {
      cover: canopy.cover as RasterDef,
      height: canopy.height as RasterDef,
    },
    // Pine-needle carpet on the floor of the pine stands (world/ground-moisture.ts).
    needles: { pine: 1, mixed: 0.5 },
    // [grass, dirt, rock, gravel]
    splat: {
      grass: [0.86, 0.1, 0.04, 0],
      shrub: [0.7, 0.2, 0.1, 0],
      pine: [0.5, 0.5, 0, 0],
      mixed: [0.5, 0.48, 0.02, 0],
      trees: [0.55, 0.43, 0.02, 0],
      orchard: [0.6, 0.4, 0, 0],
      // Mown grass between the hazelnut rows.
      hazelnut: [0.85, 0.15, 0, 0],
      urban: [0.6, 0.28, 0, 0.12],
      garden: [0.78, 0.2, 0, 0.02],
      industrial: [0.25, 0.25, 0, 0.5],
      bare: [0.08, 0.5, 0.12, 0.3],
      water: [0.5, 0.5, 0, 0],
      vineyard: [0.3, 0.7, 0, 0],
      cemetery: [0.7, 0.2, 0, 0.1],
    },
    // Narrow strips across the valley floor, a family's each: ploughed, grain (the weight left unused: gold in summer,
    // stubble by autumn), maize, meadow and fallow.
    fields: {
      covers: ['crop'],
      angle: 0.25,
      width: [9, 24],
      length: [70, 160],
      palette: [
        [0.06, 0.94, 0, 0],
        [0.06, 0.94, 0, 0],
        [0, 0.04, 0, 0],
        [0, 0.04, 0, 0],
        [0.25, 0.75, 0, 0],
        [0.85, 0.15, 0, 0],
        [1, 0, 0, 0],
        [0.6, 0.4, 0, 0],
      ],
      ploughed: [0, 1],
      crops: {
        spring: ['ploughed', 'ploughed'],
        summer: ['ploughed', 'ploughed', null, null, 'maize'],
        autumn: ['ploughed', 'ploughed'],
      },
    },
  },
  // Roads over the river get a short bridge deck (OSM has no bridge way at most crossings; the brook is a culvert).
  paths: bridgeChannelCrossings(paths),
  // OSM bridge decks (the E-871 viaducts, road bridges over streams): modern concrete, not old stone.
  bridgeStyle: 'concrete',
  lakes: data.lakes as LakeDef[],
  road: {
    // (scanned tiles and wear, engine/paving.ts)
    paving: 'petralica',
    width: 5,
    shoulder: 0.9,
    ditch: 0.3,
    crown: 0.04,
    smoothing: 60,
    // Steep hill track. Two traced parts (~6.1 km and the last 300 m) cut across switchbacks the
    // screenshot doesn't show, so the terrain under them climbs at 20-30%: a lower limit digs the
    // road into a trench there (16% = 23 m deep at the finish). Lower it when the real line is known.
    maxGrade: 0.22,
    // Asphalt valley road (Ginovci -> Petralica) that turns to gravel on the climb.
    surface: 'tarmac',
    texture: 'road_tarmac',
    sections: [
      // Re-laid from the works yard to past the motorway bridge.
      {
        from: NEW_ROAD.from,
        surface: 'tarmac',
        texture: 'road_tarmac_plain',
        relaid: true,
      },
      { from: NEW_ROAD.to, surface: 'tarmac', texture: 'road_tarmac' },
      { from: GRAVEL, surface: 'gravel', texture: 'road' },
    ],
    points: routePoints(data.route, widthAt),
    // Bridge over the E-871 (OSM bridge=yes, ~1.1 km): the motorway dips under it (TerrainGen.dipUnderBridges).
    // OSM's 34 m deck sits off-centre over the motorway: its cut reached the north abutment, so it is lengthened.
    spans: lengthenBridges(routeSpans(data.routeSpans), 44),
  },
  // Dry pasture and old fields: short straw in bunches, stands of seeding grass along the uncut verges.
  grassCover: {
    density: 0.85,
    bald: 0.3,
    cards: {},
    mown: 1.5,
    turf: { height: 0.14, cover: 0.8, tufts: 0.45, shade: 0.55 },
    mix: {
      forbs: 0.12,
      flowers: 0.12,
      spikes: 0.2,
      uneven: 0.7,
      fine: 0.65,
      straw: 0.6,
    },
  },
  scatter: [
    // Where each wood is and how high it stands comes from the canopy model; which are pine from the leaf type of two
    // satellite scenes (bake: scripts/realmap/leaf_type.py): oak coppice, black pine plantations in blocks, mixed.
    {
      asset: 'oak_tree',
      cover: ['trees'],
      canopy: canopyOf(OAK_STAND),
      density: 14,
      minRoadDist: 3.5,
      maxSlope: 0.75,
      scale: [0.6, 1.05],
      tilt: 4,
      sink: 0.25,
    },
    {
      asset: 'oak_tree',
      cover: ['mixed'],
      canopy: canopyOf(OAK_STAND),
      density: 7,
      minRoadDist: 3.5,
      maxSlope: 0.75,
      scale: [0.6, 1.05],
      tilt: 4,
      sink: 0.25,
    },
    ...(
      [
        ['plantation_pine', 'pine', 16],
        ['black_pine', 'pine', 8],
        ['black_pine', 'mixed', 6],
      ] as const
    ).map(([asset, cover, density]): ScatterRule => ({
      asset,
      cover: [cover],
      canopy: canopyOf(PINE_STAND),
      density,
      minRoadDist: 4,
      maxSlope: 0.75,
      scale: [0.7, 1.05],
      tilt: 2,
      sink: 0.3,
    })),
    {
      asset: 'scrub_bush',
      cover: ['trees', 'mixed'],
      density: 5,
      minRoadDist: 2,
      scale: [0.8, 1.5],
      sink: 0.15,
    },
    // Lane edges (Street View, S3): patchy belts of autumn thicket and young trees close to the road, an odd tall
    // pale-barked plane / ash among them, more saplings in the woods.
    {
      asset: 'thicket_shrub',
      cover: ['grass', 'shrub', 'trees', 'mixed', 'crop'],
      density: 22,
      minRoadDist: 2.2,
      maxRoadDist: 10,
      maxSlope: 0.8,
      mask: { scale: 120, threshold: 0.3 },
      scale: [0.8, 1.2],
      tilt: 3,
      sink: 0.15,
    },
    {
      asset: 'young_tree',
      cover: ['grass', 'shrub', 'trees', 'mixed'],
      density: 8,
      minRoadDist: 3,
      maxRoadDist: 14,
      maxSlope: 0.7,
      mask: { scale: 120, threshold: 0.35 },
      scale: [0.8, 1.2],
      tilt: 3,
      sink: 0.2,
    },
    {
      asset: 'young_tree',
      cover: ['trees', 'mixed'],
      density: 3,
      minRoadDist: 3,
      maxSlope: 0.7,
      scale: [0.8, 1.2],
      tilt: 3,
      sink: 0.2,
    },
    {
      asset: 'pale_tree',
      cover: ['grass', 'shrub', 'trees', 'water'],
      density: 1.5,
      minRoadDist: 3.5,
      maxRoadDist: 18,
      maxSlope: 0.6,
      mask: { scale: 200, threshold: 0.55 },
      scale: [0.85, 1.15],
      tilt: 2,
      sink: 0.25,
    },
    // Valley-floor poplars by the river.
    {
      asset: 'poplar_tree',
      cover: ['water'],
      density: 4,
      minRoadDist: 3.5,
      scale: [0.8, 1.15],
      tilt: 2,
      sink: 0.2,
    },
    // Tree bands along the field edges and the brook (the photos ref-05 / ref-07): oak / hornbeam lines over a hazel and
    // thicket hedge on some parcel boundaries (a band ~3.5 m wide: high densities), a gully band of oak, willow and thicket along the brook. Within view of the
    // road.
    ...(
      [
        ['thicket_shrub', 90, [0.75, 1.2]],
        ['hazelnut_tree', 40, [0.75, 1.1]],
        ['oak_tree', 14, [0.6, 1.05]],
        ['young_tree', 12, [0.8, 1.2]],
      ] as const
    ).map(([asset, density, scale]): ScatterRule => ({
      asset,
      cover: ['crop'],
      canopy: HEDGED,
      fieldEdge: [0, 1.8],
      density,
      minRoadDist: 4,
      maxRoadDist: 180,
      mask: { scale: 50, threshold: 0.12, group: 21 },
      scale: [scale[0], scale[1]],
      tilt: 3,
      sink: 0.15,
    })),
    ...(
      [
        ['oak_tree', 6, [0.7, 1.15]],
        ['willow_tree', 4, [0.8, 1.15]],
        ['hornbeam_tree', 4, [0.7, 1.1]],
        ['thicket_shrub', 10, [0.8, 1.2]],
      ] as const
    ).map(([asset, density, scale]): ScatterRule => ({
      asset,
      channelDist: [1.5, 10],
      density,
      minRoadDist: 4,
      maxSlope: 0.7,
      scale: [scale[0], scale[1]],
      tilt: 4,
      sink: 0.2,
    })),
    // Orchards: planted rows along the long side of each parcel.
    {
      asset: 'fruit_tree',
      cover: ['orchard'],
      density: 0,
      rows: { spacing: 5, rowSpacing: 6, jitter: 0.5, keep: 0.9 },
      minRoadDist: 3,
      scale: [0.8, 1.1],
      tilt: 4,
      sink: 0.1,
    },
    // Hazelnut plantation above the hamlet (bake config manualCover): bushes in tight rows.
    {
      asset: 'hazelnut_tree',
      cover: ['hazelnut'],
      density: 0,
      rows: { spacing: 4.5, rowSpacing: 5.5, jitter: 0.4, keep: 0.95 },
      minRoadDist: 3,
      scale: [0.75, 1.1],
      tilt: 3,
      sink: 0.1,
    },
    // Village gardens: fruit trees, and beds of maize (summer green, dry in autumn).
    {
      asset: 'fruit_tree',
      cover: ['urban', 'garden'],
      density: 3,
      minRoadDist: 5,
      minPathDist: 3,
      scale: [0.8, 1.3],
      tilt: 5,
      sink: 0.1,
    },
    // Maize beds in the gardens: summer only, harvested by autumn.
    {
      asset: 'corn',
      cover: ['garden'],
      season: ['summer'],
      density: 0,
      within: beds.maize,
      rows: { spacing: CLUMPS[0], rowSpacing: CLUMPS[1] },
      scale: [0.9, 1.05],
    },
    // The maize strips of the fields, within sight of the road (single plants near it: last in this list).
    {
      asset: 'corn_row',
      cover: ['crop'],
      crop: 'maize',
      season: ['summer'],
      density: 0,
      rows: { spacing: 3, rowSpacing: 1.1, face: true },
      minRoadDist: MAIZE_PLANTS,
      maxRoadDist: 140,
      minPathDist: 2.5,
      scale: [0.9, 1.05],
    },
    // Open pasture: scrub and autumn thicket in the gaps between the real trees (`realTrees`).
    {
      asset: 'scrub_bush',
      cover: ['shrub'],
      canopy: GAPS,
      density: 20,
      minRoadDist: 2,
      scale: [0.7, 1.5],
      sink: 0.15,
    },
    {
      asset: 'thicket_shrub',
      cover: ['shrub'],
      canopy: GAPS,
      density: 4,
      minRoadDist: 2.2,
      maxSlope: 0.8,
      scale: [0.7, 1.05],
      tilt: 3,
      sink: 0.15,
    },
    {
      asset: 'scrub_bush',
      cover: ['grass'],
      canopy: GAPS,
      density: 4,
      minRoadDist: 2,
      mask: { scale: 140, threshold: -0.1 },
      scale: [0.6, 1.3],
      sink: 0.15,
    },
    {
      asset: 'scrub_bush',
      cover: ['crop', 'orchard', 'urban', 'garden'],
      density: 0.5,
      minRoadDist: 2.5,
      minPathDist: 2,
      scale: [0.7, 1.3],
      sink: 0.15,
    },
    {
      asset: 'rock_small',
      cover: ['grass', 'shrub', 'bare', 'trees'],
      density: 1.6,
      minRoadDist: 1.4,
      scale: [0.6, 1.5],
      alignToGround: true,
      sink: 0.08,
    },
    {
      asset: 'rock_boulder',
      cover: ['shrub', 'grass', 'bare'],
      density: 0.1,
      minRoadDist: 4,
      maxSlope: 0.5,
      scale: [0.5, 1.3],
      alignToGround: true,
      sink: 0.35,
    },
    // Detail: dry grass on the open slopes and field edges (green in spring), greener tufts under trees and in gardens.
    // (thinner in summer and autumn: the dry hill shows bare soil between the tufts; spring keeps its full green)
    ...greenInSpring({
      asset: 'dry_grass',
      cover: DRY.filter((c) => c !== 'bare'),
      density: 280,
      detail: true,
      minRoadDist: 1,
      maxSlope: 0.5,
      scale: [0.7, 1.4],
    }).map((r) => (r.season?.includes('summer') ? { ...r, density: 170 } : r)),
    // Earthworks, quarry floors and worn slopes: only a thin growth.
    ...greenInSpring({
      asset: 'dry_grass',
      cover: ['bare'],
      density: 30,
      detail: true,
      minRoadDist: 1,
      maxSlope: 0.5,
      scale: [0.5, 1],
    }),
    ...greenInSpring({
      asset: 'dry_grass',
      cover: ['crop'],
      density: 45,
      detail: true,
      minRoadDist: 1,
      scale: [0.6, 1.1],
    }),
    {
      asset: 'grass_tuft',
      cover: ['orchard', 'trees', 'mixed', 'pine', 'water', 'garden'],
      density: 150,
      detail: true,
      minRoadDist: 1,
      scale: [0.7, 1.3],
    },
    // Seeding grass on the uncut verges, stands of it on the old pasture.
    ...seedingGrass({
      cover: [
        ...DRY.filter((c) => c !== 'bare'),
        'trees',
        'mixed',
        'pine',
        'crop',
      ],
      verge: 400,
      fallow: 200,
      fallowCover: ['grass', 'shrub'],
    }),
    // Where the road cuts a wood: shrub belt and young trees along the verge (maps/shared/forest-edge.ts).
    ...forestEdge({
      woods: ['trees', 'mixed', 'pine'],
      young: ['oak_tree'],
      open: ['shrub'],
    }),
    // The oak wood's floor near the road: limbs, root flares, stumps and a few logs
    ...forestFloor({
      woods: ['trees', 'mixed', 'pine'],
      old: ['trees'],
      trunkGap: 4,
      logs: 0.5,
    }),
    // The maize near the road (a row's flat card reads as a hedge from there). Last: a rule's place in the list seeds it.
    {
      asset: 'corn',
      cover: ['crop'],
      crop: 'maize',
      season: ['summer'],
      density: 0,
      rows: { spacing: 0.6, rowSpacing: 1.1 },
      minRoadDist: 5,
      maxRoadDist: MAIZE_PLANTS,
      minPathDist: 2.5,
      scale: [0.9, 1.05],
    },
  ],
  // Every crown of the canopy height model outside the woods (hedgerows, terrace bands, gardens, pasture trees) and
  // the lone ones in them, where it stands (scripts/realmap/canopy.py): bushes under 6 m, trees from there up.
  realTrees: {
    trees: canopy.trees,
    ownPoses: true,
    assets: {
      grass: ['thicket_shrub', 'hazelnut_tree', 'scrub_bush'],
      shrub: ['thicket_shrub', 'hazelnut_tree', 'scrub_bush'],
      bare: ['scrub_bush'],
      crop: ['thicket_shrub', 'hazelnut_tree', 'fruit_tree'],
      orchard: ['fruit_tree'],
      urban: ['fruit_tree', 'fruit_tree', 'young_tree'],
      garden: ['fruit_tree', 'fruit_tree', 'young_tree'],
      industrial: ['young_tree'],
      water: ['willow_tree'],
      trees: ['oak_tree', 'hornbeam_tree', 'young_tree'],
      mixed: ['black_pine', 'oak_tree', 'hornbeam_tree'],
      pine: ['plantation_pine', 'black_pine'],
    },
    tall: {
      height: 6,
      assets: {
        grass: ['oak_tree', 'oak_tree', 'locust_tree', 'hornbeam_tree'],
        shrub: ['oak_tree', 'oak_tree', 'hornbeam_tree'],
        bare: ['oak_tree'],
        crop: ['oak_tree', 'locust_tree', 'walnut_tree'],
        urban: ['walnut_tree', 'locust_tree', 'fruit_tree', 'pale_tree'],
        garden: ['walnut_tree', 'walnut_tree', 'locust_tree', 'fruit_tree'],
        industrial: ['locust_tree'],
        water: ['willow_tree', 'poplar_tree'],
      },
    },
    minRoadDist: 3.5,
    minPathDist: 2,
    scale: [0.4, 1.4],
    tilt: 3,
    sink: 0.15,
    lean: { deg: [2, 5], within: 12 },
  },
  roadside: [
    {
      asset: 'chevron_sign',
      every: 9,
      maxRadius: 26,
      side: 'outside',
      offset: 3,
      faceRoad: true,
    },
    {
      asset: 'hay_bale',
      every: 12,
      maxRadius: 20,
      side: 'outside',
      offset: 2,
      count: 2,
      spread: 3,
    },
    // Crowds: Ginovci, the E-871 crossing, Petralica and two bends on the climb.
    {
      asset: 'spectator',
      at: [330, 1160, 5150, 6900, 8850],
      side: 'outside',
      offset: 8,
      count: 10,
      spread: 16,
      depth: 3,
      faceRoad: true,
    },
    {
      asset: 'tape_post',
      at: [330, 1160, 5150, 6900, 8850],
      side: 'outside',
      offset: 5,
      count: 7,
      spread: 18,
    },
  ],
  // Steel guard rails over the E-871 bridge and along the banks before and after it (on the deck the offset keeps the posts
  // on its 0.45 m edge strip: the rail's outer face is offset + 0.18 m); a strip of slabs along the village street.
  barriers: [...RAILS, ...EDGING],
  // Start / finish gantries, lines and split boards come from `stage` (world/stage-signs.ts).
  props: [
    // White hatchback in the yard of house 665 (stage-road side, parallel to the house): variant 10 = `STREET_CAR_FIXED`.
    {
      asset: 'street_car',
      variant: 10,
      x: -338.5,
      z: 2440.5,
      rotY: 50,
      wheels: [1.35, 0.75],
    },
  ],
};
