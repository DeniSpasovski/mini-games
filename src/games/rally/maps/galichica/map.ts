import { greenInSpring, seedingGrass } from '../shared/seasonal-grass';
import {
  buildingsFromData,
  hairpinRails,
  routePoints,
} from '../shared/real-map';
import type {
  HeightmapDef,
  HorizonDef,
  LakeDef,
  LandcoverDef,
  MapDef,
  PathDef,
  ScatterRule,
} from '../shared/types';
import { withProfile } from '../../world/v2/profiles';
import type { NetworkData } from '../../world/v2/types';
import data from './data.json';
import horizon from './horizon.json';
import network from './network.json';
import { BASE_HEIGHT, galichicaInfo as info, TOP_PASTURE } from './info';
import { galichicaLotPads } from './service-park';
import { forestEdge } from '../shared/forest-edge';
import { forestFloor } from '../shared/forest-floor';

/**
 * "Galichica" - the pass road over Galichica mountain (national park, North Macedonia) between Lake Ohrid (west, 693 m)
 * and Lake Prespa (east, ~850 m), over the Livada pass (~1 570 m). One world, three stages (./stages.ts): the west
 * climb, the east climb and the whole crossing from Prespa to Ohrid, all on this one road.
 *
 * Baked from open data by `python scripts/realmap/bake.py scripts/realmap/galichica.json` (terrain, land cover with
 * altitude belts, the pass road and the roads round the stage ends, both lakes) and
 * `python scripts/realmap/horizon.py scripts/realmap/galichica.json` (the whole Ohrid - Prespa basin as a backdrop).
 * The road runs west -> east: park entrance above Lake Ohrid -> Magaro parking at the pass -> Prespa shore.
 * Edit THIS file for the look; re-bake only to change the source data. World (0, 0) = 40.955 N, 20.845 E;
 * +X east, +Z south. Task list: ./TODO.md.
 */

/**
 * The side roads the network draws, with their width on the map (`data.paths`): the tarmac road by the West start, for
 * its rounded corner. Every other road stays the map's own path: the junction at 8.7 km (its corners are round already),
 * the dirt tracks, a road on past a stage end (a step where the two drawings met), and R1307 at the Prespa hairpin (it
 * meets the stage road 2.5 m above the land).
 */
const NETWORK_ROADS: Record<string, number> = {
  '1127615227.0': 7,
};

/**
 * The line of the road by the West start as the map draws it (its path, straightened onto the stage road's line at the
 * junction, then `data.paths`), so the network's edges meet the edges of the path running on from it. It ends on a
 * straight: at a bend the two ends overlapped in a step.
 */
const START_ROAD = [
  -4678.41, 1211.17, -4675.7, 1203.6, -4673.4, 1198.1, -4671.1, 1192.6, -4668.7,
  1187.1, -4666.4, 1181.5, -4663.9, 1176.1, -4661.3, 1170.7, -4658.6, 1165.3,
  -4655.6, 1160.1, -4644.8, 1147.8, -4639.3, 1142, -4624.4, 1128.7, -4611.6,
  1119.1, -4586.4, 1106.9, -4520.2, 1078.5, -4491.2, 1065, -4472.4, 1058.2,
  -4454.4, 1049.6, -4435.8, 1034.4, -4382.44, 973.72,
];

/** `network.json` (`python scripts/realmap/network.py scripts/realmap/galichica-network.json`), `NETWORK_ROADS` only. */
function roadNetwork(): NetworkData {
  const net = network as unknown as NetworkData;
  return {
    ...net,
    stage: { ...net.stage, cps: data.route as NetworkData['stage']['cps'] },
    edges: net.edges
      .filter((e) => e.id in NETWORK_ROADS)
      .map((e) => ({
        ...e,
        pts: START_ROAD,
        surveyWidth: NETWORK_ROADS[e.id],
      })),
  };
}

/** Covers where dry grass grows (detail layer). */
const DRY = ['grass', 'shrub', 'bare', 'urban'];
/** Covers whose road verge is grass and stones. */
const VERGE = ['trees', 'beech', 'pine', 'shrub', 'grass', 'pasture', 'bare'];

export const galichicaMap: MapDef = {
  ...info,
  // Roads 2.5: the junction by the West start is the road network's (`NETWORK_ROADS`); the stage road and every other road
  // stay the map's own (`overV1`), so what you drive is unchanged.
  network: withProfile('overV1', {
    data: roadNetwork(),
    pack: 'mk-rural',
    // (no lanes enclose a space on a mountain road, and looking for one over 28 km costs seconds of loading)
    islands: false,
    // (a mountain road: rain has washed the verge away from the asphalt here and there)
    wornEdges: 0.35,
  }),
  country: 'mk',
  ambience: 'pasture',
  buildings: buildingsFromData({ ...data.buildings, kinds: undefined }),
  horizon: horizon as HorizonDef,
  terrain: {
    baseHeight: 0,
    heightmap: { ...(data.heightmap as HeightmapDef), offset: BASE_HEIGHT },
    // ~30 m elevation data: add the small undulations it can't see (karst lumps on the top).
    layers: [
      { scale: 70, amplitude: 1.1, octaves: 2 },
      { scale: 16, amplitude: 0.25, octaves: 2 },
    ],
    edgeRise: 0,
    // Limestone: steep cut slopes show bare rock.
    rockSlope: [0.6, 1.0],
    // ... and shed pale stones along their feet.
    rubble: { at: 'banks', cover: 0.55, minRise: 1, tint: '#e2ded4' },
    // The two mountain streams run over washed limestone pebbles and stones, not earth.
    streamBeds: ['stream'],
    flatAreas: [],
    // The parc fermé lay-bys behind the Ohrid and Prespa starts (./service-park.ts).
    pads: galichicaLotPads(),
  },
  landcover: {
    ...(data.landcover as Omit<LandcoverDef, 'splat' | 'fields'>),
    // Pine-needle carpet on the floor of the pine stands (world/ground-moisture.ts).
    needles: { pine: 1 },
    // [grass, dirt, rock, gravel]
    splat: {
      grass: [0.82, 0.12, 0.06, 0],
      // Karst pasture: thin grass with pale limestone showing through (more of it washes the meadows out).
      pasture: [0.74, 0.1, 0.16, 0],
      shrub: [0.62, 0.22, 0.16, 0],
      trees: [0.5, 0.45, 0.05, 0],
      // Beech forest floor: brown leaf litter.
      beech: [0.25, 0.73, 0.02, 0],
      pine: [0.45, 0.55, 0, 0],
      orchard: [0.7, 0.3, 0, 0],
      crop: [0.6, 0.4, 0, 0],
      urban: [0.55, 0.3, 0.05, 0.1],
      industrial: [0.25, 0.25, 0, 0.5],
      bare: [0.1, 0.35, 0.5, 0.05],
      water: [0.5, 0.5, 0, 0],
      vineyard: [0.3, 0.7, 0, 0],
      cemetery: [0.7, 0.2, 0, 0.1],
    },
  },
  paths: data.paths as PathDef[],
  // Side roads here are dirt / forest tracks: drawn as gravel ribbons (objects), not only paint.
  trackRibbons: true,
  // Tracks over lumpy karst and steep woods: a longer height window than the default track (25 m) keeps them smooth.
  pathProfiles: { track: [45, 0.18], unclassified: [70, 0.12] },
  lakes: data.lakes as LakeDef[],
  road: {
    // (its own tiles and wear from scans, engine/paving.ts)
    paving: 'galichica',
    width: 5.6,
    shoulder: 0.8,
    ditch: 0.3,
    crown: 0.04,
    smoothing: 50,
    // The real pass road is graded (~5 % average, short 10-11 % ramps); the ~30 m elevation data on 40 % slopes asks
    // for 16 %+ in places (an OSM line a few metres off on a steep slope reads metres of height): cap it, the road is
    // cut / filled into the mountainside like the built one.
    maxGrade: 0.11,
    surface: 'tarmac',
    texture: 'road_tarmac',
    // (a quiet mountain road through the woods: as many fallen leaves as the top of Vodno; its woods stand back from the
    // road, so past 2.5 they are gathered from further round: world/road-litter.ts)
    roadLitter: { amount: 3.5 },
    points: routePoints(data.route, () => 5.6),
  },
  // Grazed karst: on top (the pasture, from 1 400 m) a sward of a few centimetres between the stones, as sheep keep it;
  // the clearings and slopes lower down stand ankle to knee high.
  grassCover: {
    density: 0.95,
    bald: 0.4,
    cards: { density: 0.7, bald: 0.33 },
    mown: 1.5,
    turf: {
      height: 0.14,
      cover: 0.8,
      tufts: 0.5,
      shade: 0.6,
      high: {
        from: TOP_PASTURE.from,
        to: TOP_PASTURE.to,
        height: 0.05,
        cover: 0.85,
      },
    },
    mix: {
      forbs: 0.12,
      flowers: 0.15,
      spikes: 0.15,
      uneven: 0.7,
      fine: 0.98,
      straw: 0.5,
    },
  },
  scatter: [
    // Low slopes (Ohrid / Prespa sides, < 1 150 m): a closed canopy of bright-green hornbeam / oak coppice over
    // hazel and juniper, black pine only in its plantations, flowering broom on the road cuttings.
    {
      asset: 'hornbeam_tree',
      cover: ['trees'],
      density: 13,
      minRoadDist: 3,
      maxSlope: 0.8,
      scale: [0.7, 1.2],
      tilt: 5,
      sink: 0.2,
    },
    {
      asset: 'oak_tree',
      cover: ['trees'],
      density: 4,
      minRoadDist: 3.5,
      maxSlope: 0.75,
      scale: [0.65, 1.15],
      tilt: 4,
      sink: 0.25,
    },
    {
      asset: 'hazelnut_tree',
      cover: ['trees'],
      density: 10,
      minRoadDist: 2.2,
      maxSlope: 0.85,
      scale: [0.8, 1.25],
      tilt: 3,
      sink: 0.15,
    },
    {
      asset: 'black_pine',
      cover: ['pine'],
      density: 6,
      minRoadDist: 4,
      maxSlope: 0.7,
      mask: { scale: 300, threshold: 0.35 },
      scale: [0.75, 1.15],
      tilt: 2,
      sink: 0.3,
    },
    {
      asset: 'juniper',
      cover: ['trees', 'shrub'],
      density: 2.5,
      minRoadDist: 2.5,
      maxSlope: 0.8,
      scale: [0.7, 1.2],
      tilt: 3,
      sink: 0.1,
    },
    {
      asset: 'broom_shrub',
      cover: ['trees', 'beech', 'shrub', 'grass'],
      density: 14,
      minRoadDist: 1.8,
      maxRoadDist: 8,
      maxSlope: 0.9,
      scale: [0.7, 1.2],
      tilt: 4,
      sink: 0.1,
    },
    // Mid slopes (1 150 - 1 750 m): beech forest with hornbeam, fresh-green hazel undergrowth.
    {
      asset: 'beech_tree',
      cover: ['beech'],
      density: 12,
      minRoadDist: 3.5,
      maxSlope: 0.8,
      scale: [0.75, 1.2],
      tilt: 3,
      sink: 0.3,
    },
    {
      asset: 'hornbeam_tree',
      cover: ['beech'],
      density: 4,
      minRoadDist: 3,
      maxSlope: 0.8,
      scale: [0.75, 1.2],
      tilt: 4,
      sink: 0.2,
    },
    {
      asset: 'hazelnut_tree',
      cover: ['beech'],
      density: 4,
      minRoadDist: 2,
      scale: [0.7, 1.2],
      sink: 0.1,
    },
    // Top (karst pasture above ~1 450 m): no trees, dwarf juniper mats, limestone blocks.
    {
      asset: 'scrub_bush',
      cover: ['pasture'],
      density: 6,
      minRoadDist: 2,
      maxSlope: 0.5,
      mask: { scale: 120, threshold: -0.15 },
      scale: [0.6, 1.2],
      sink: 0.15,
    },
    {
      asset: 'rock_boulder',
      cover: ['pasture', 'bare'],
      density: 0.4,
      minRoadDist: 4,
      maxSlope: 0.6,
      scale: [0.5, 1.4],
      alignToGround: true,
      sink: 0.35,
    },
    {
      asset: 'rock_small',
      cover: ['pasture', 'bare', 'shrub', 'grass'],
      density: 2,
      minRoadDist: 1.4,
      scale: [0.6, 1.5],
      alignToGround: true,
      sink: 0.08,
    },
    // Open scrub and meadows lower down.
    {
      asset: 'scrub_bush',
      cover: ['shrub'],
      density: 20,
      minRoadDist: 2,
      scale: [0.8, 1.6],
      sink: 0.15,
    },
    {
      asset: 'oak_tree',
      cover: ['shrub', 'grass'],
      density: 0.5,
      minRoadDist: 4,
      mask: { scale: 200, threshold: 0 },
      scale: [0.55, 1],
      tilt: 5,
      sink: 0.2,
    },
    // Prespa plain: apple orchards in rows, garden trees in the villages, reeds and willows at the shore.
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
    {
      asset: 'fruit_tree',
      cover: ['urban'],
      density: 2.5,
      minRoadDist: 3,
      minPathDist: 3,
      scale: [0.8, 1.3],
      tilt: 5,
      sink: 0.1,
    },
    {
      asset: 'willow_tree',
      cover: ['crop', 'grass', 'orchard'],
      channelDist: [0, 6],
      density: 4,
      minRoadDist: 3,
      scale: [0.8, 1.2],
      tilt: 3,
      sink: 0.2,
    },
    // Detail: dry golden grass on the open slopes (green in spring), green tufts under the trees.
    ...greenInSpring({
      asset: 'dry_grass',
      cover: DRY,
      density: 260,
      detail: true,
      minRoadDist: 1,
      maxSlope: 0.55,
      scale: [0.55, 1.1],
    }),
    {
      asset: 'grass_tuft',
      cover: ['trees', 'beech', 'pine', 'orchard', 'crop'],
      density: 120,
      detail: true,
      minRoadDist: 1,
      scale: [0.7, 1.3],
    },
    // Seeding grass on the verges, stands of it on the ungrazed slopes (not the grazed pasture).
    ...seedingGrass({
      cover: [...DRY, 'trees', 'beech', 'pine'],
      verge: 380,
      fallow: 200,
      fallowCover: ['grass', 'shrub', 'bare'],
      scale: [0.5, 0.85],
    }),
    // Ferns under the closed beech / oak crowns (dead rust-brown bracken in autumn); limestone bands where the
    // mountainside steepens, past the road's cut faces.
    ...(
      [
        ['fern', ['spring'], [0.55, 0.8]],
        ['fern', ['summer'], [0.8, 1.15]],
        ['fern_autumn', ['autumn'], [0.8, 1.1]],
      ] as const
    ).map(([asset, season, scale]): ScatterRule => ({
      asset,
      season: [...season],
      cover: ['beech', 'trees'],
      canopy: { full: 0.75, min: 0.35 },
      density: 40,
      detail: true,
      mask: { scale: 28, threshold: 0.15 },
      minRoadDist: 1.5,
      maxSlope: 0.4,
      scale: [scale[0], scale[1]],
      sink: 0.05,
    })),
    {
      asset: 'rock_outcrop',
      cover: ['bare', 'beech', 'pine', 'shrub'],
      density: 2.5,
      minRoadDist: 9,
      minSlope: 0.13,
      maxSlope: 0.3,
      mask: { scale: 45, threshold: 0 },
      scale: [1.2, 1.7],
      sink: 0.4,
      outcrop: { pieces: [3, 6], lean: 0.5 },
    },
    // Where the road cuts a wood: shrub belt and young trees along the verge (maps/shared/forest-edge.ts).
    ...forestEdge({
      woods: ['trees', 'beech', 'pine'],
      young: ['hornbeam_tree', 'oak_tree'],
      open: ['shrub'],
    }),
    // The woodland floor near the road: limbs under the coppice, deadwood in the beech forest of the national park (logs,
    // root flares, stumps)
    ...forestFloor({
      woods: ['beech', 'trees'],
      old: ['beech'],
      trunkGap: 3.5,
      logs: 0.9,
    }),
    // The grazed top: low dry tufts, a few ungrazed stalks along the road.
    ...greenInSpring({
      asset: 'dry_grass',
      cover: ['pasture'],
      density: 200,
      detail: true,
      minRoadDist: 0.8,
      maxSlope: 0.55,
      scale: [0.2, 0.42],
    }),
    ...seedingGrass({ cover: ['pasture'], verge: 60, scale: [0.35, 0.6] }),
    // The verges as the pass road has them: grass right up to the asphalt, loose limestone among it. (At the end of
    // the list, so nothing placed before moves.)
    ...greenInSpring({
      asset: 'dry_grass',
      cover: VERGE,
      density: 500,
      detail: true,
      minRoadDist: 0.25,
      maxRoadDist: 2.2,
      scale: [0.5, 0.9],
    }),
    {
      asset: 'grass_tuft',
      cover: VERGE,
      density: 1300,
      detail: true,
      minRoadDist: 0.25,
      maxRoadDist: 2.8,
      mask: { scale: 9, threshold: -0.45 },
      scale: [0.6, 1.3],
    },
    {
      asset: 'rock_small',
      cover: VERGE,
      density: 420,
      detail: true,
      minRoadDist: 0.2,
      maxRoadDist: 2.4,
      mask: { scale: 13, threshold: -0.2 },
      scale: [0.5, 1.5],
      alignToGround: true,
      sink: 0.04,
    },
    {
      asset: 'rock_small',
      cover: VERGE,
      density: 70,
      minRoadDist: 0.9,
      maxRoadDist: 3.5,
      mask: { scale: 30, threshold: -0.05 },
      scale: [1.4, 2.8],
      alignToGround: true,
      sink: 0.1,
    },
  ],
  roadside: [
    // White / red chevrons on the outside of the hairpins (real Macedonian mountain roads have them).
    {
      asset: 'chevron_sign',
      every: 9,
      maxRadius: 22,
      side: 'outside',
      offset: 3,
      faceRoad: true,
    },
    {
      asset: 'marker_post_mk',
      every: 50,
      side: 'both',
      offset: 1.4,
      alongRoad: true,
    },
  ],
  // Steel guard rails on the outside of the hairpins (the drop on the switchbacks), as on the real road.
  barriers: hairpinRails(data.route, { maxRadius: 30, lead: 20 }),
  props: [],
};
