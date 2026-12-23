import { buildingsFromData, routePoints, routeSpans } from '../shared/real-map';
import type {
  DitchDef,
  HeightmapDef,
  HorizonDef,
  LandcoverDef,
  MapDef,
  PathDef,
  ScatterRule,
} from '../shared/types';
import data from './data.json';
import network from './network.json';
import { withProfile } from '../../world/v2/profiles';
import type { EdgeData, NetworkData } from '../../world/v2/types';
import horizon from './horizon.json';
import villageTrees from './village-trees.json';
import { ajvatovciInfo as info } from './info';
import { HILLTOP_FLATS } from './hilltop';
import { STATION_FLAT } from './station';
import { fieldLinkPads, fieldLotPad, startLotPad } from './service-park';
import { startRowPads } from './start-row';
import { villageFarmPads } from './farms';
import {
  ORCHARD_ANGLE,
  ORCHARD_POLY,
  VILLAGE_POOLS,
  villageBuildings,
  villagePoolPads,
} from './village';
import { forestEdge } from '../shared/forest-edge';
import { seedingGrass } from '../shared/seasonal-grass';

/**
 * "Ajvatovci Hill" - first real-world stage: Ilinden industrial zone (by the A2 motorway)
 * -> over the Aracinovo canal -> flat farmland road -> through Ajvatovci village -> up the
 * switchbacks to the pine-covered hill above the village. ~4.5 km, narrow old tarmac with
 * a film of loose gravel.
 *
 * Terrain, land cover, roads and the route are baked from open data by
 * `python scripts/realmap/bake.py scripts/realmap/ajvatovci.json` into ./data.json
 * (elevation: AWS Terrain Tiles; land cover: ESA WorldCover 2021 + OSM; roads: OSM).
 * Edit THIS file for gameplay / look; re-bake only to change the source data.
 * World (0, 0) = 42.004 N, 21.596 E; +X east, +Z south. Task list: ./TODO.md.
 * The baked area reaches well past the stage (Ilinden town, Marino, the A2) so free drive has
 * real roads and buildings to explore (bounds below).
 */

/** Road width by distance along the route (m): industrial street (to the start row's last kerb, round the first
 * corner), field road, village, hill. */
function widthAt(along: number): number {
  if (along < 556) return 7;
  if (along < 2350) return 5.6;
  if (along < 3680) return 6;
  return 5.2;
}

/** Uncultivated covers: meadow grass detail layer. */
const WILD = [
  'grass',
  'shrub',
  'pine',
  'bare',
  'cemetery',
  'industrial',
  'urban',
  'garden',
];

/** Weeds and volunteers of the ploughed parcels, in drifts tens of metres wide. */
const ploughWeeds = (): ScatterRule[] =>
  (
    [
      ['tall_grass', 130, [0.35, 0.6], ['summer', 'autumn']],
      ['dry_weeds', 26, [0.25, 0.5], ['summer', 'autumn']],
      ['green_weeds', 22, [0.2, 0.42], ['summer']],
      ['spring_grass', 120, [0.5, 0.9], ['spring']],
    ] as const
  ).map(([asset, density, scale, season]) => ({
    asset,
    season: [...season],
    cover: ['crop'],
    crop: 'ploughed',
    density,
    detail: true,
    mask: { scale: 26, threshold: 0.05, group: 31 },
    minRoadDist: 2,
    scale: [scale[0], scale[1]],
  }));

/** The levelled fill at 650 - 1 050 m: pioneer weeds in loose drifts, taller along the road's edge. */
const fillWeeds = (): ScatterRule[] =>
  (
    [
      ['tall_grass', 150, [0.35, 0.7], undefined],
      ['tall_grass', 320, [0.45, 0.8], 5],
      ['dry_weeds', 30, [0.25, 0.6], undefined],
      ['green_weeds', 18, [0.2, 0.45], undefined],
      ['spring_grass', 220, [0.5, 1], undefined],
    ] as const
  ).map(([asset, density, scale, verge]) => ({
    asset,
    season: asset === 'spring_grass' ? ['spring'] : ['summer', 'autumn'],
    cover: ['fill'],
    density,
    detail: true,
    mask: { scale: 22, threshold: verge ? -0.2 : 0.08, group: 33 },
    minRoadDist: 1.5,
    ...(verge ? { maxRoadDist: verge } : {}),
    scale: [scale[0], scale[1]],
  }));

/**
 * Grass detail by season: fresh spring grass in spring; in autumn the olive meadow grass and a good share of dry
 * stalks (October on the plain: green low down, straw on top). Summer is `summerStraw` (end of the scatter list).
 */
const seasonalGrass = (r: ScatterRule): ScatterRule[] => [
  { ...r, season: ['spring'] },
  { ...r, asset: 'grass_tuft', density: r.density * 0.65, season: ['autumn'] },
  { ...r, asset: 'dry_grass', density: r.density * 0.35, season: ['autumn'] },
];

/**
 * Summer grass detail: dry straw cards where spring has fresh green ones (the same covers), with a few green blades left (6 % of the spring grass).
 */
const summerStraw = (): ScatterRule[] =>
  (
    [
      [WILD, 280, [0.5, 1]],
      [['crop'], 45, [0.6, 1.1]],
      [
        ['orchard', 'young_orchard', 'trees', 'water', 'urban', 'garden'],
        160,
        [0.7, 1.3],
      ],
      [['vineyard'], 90, [0.6, 1.1]],
    ] as const
  ).flatMap(([cover, density, scale]): ScatterRule[] => [
    {
      asset: 'dry_grass',
      cover: [...cover],
      density: density * 0.85,
      // (the scans' golden green brought to the valley's July straw)
      tint: [1.1, 0.96, 0.7],
      detail: true,
      minRoadDist: 1,
      maxSlope: 0.5,
      scale: [...scale] as [number, number],
      season: ['summer'],
    },
    {
      asset: 'spring_grass',
      cover: [...cover],
      density: density * 0.06,
      detail: true,
      minRoadDist: 1,
      scale: [...scale] as [number, number],
      season: ['summer'],
    },
  ]);

/**
 * The drains and the canal are field ditches (`terrain.ditches`): a V about 7 m across and 1.7 m deep, 0.4 m of murky
 * water in its bed, a dense reed stand in it (world/reed-bed.ts). The mown strip and the maintenance track run on the
 * ditch's right (looking along it; at the stage bridge the side away from the start), the dredged spoil and brush heaps
 * beyond them; the other bank is weeds, saplings and bramble down to the field.
 */
const DITCHES: DitchDef = {
  kinds: ['drain', 'ditch'],
  topWidth: 7,
  bedWidth: 1,
  depth: 1.7,
  water: 0.4,
  track: 1,
  mown: 3,
  trackWidth: 2.6,
  reedBed: { height: [0.15, 0.45], cover: 0.86, reach: 700 },
};

/**
 * What grows in and along the ditches by season (ref photos of the bridge canal: July thicket, November). Distances are
 * from the drain's mapped edge (2.5 m out from its line; the ditch lip is 1 m beyond it, its bed 2 m inside it).
 *
 * - The reed bed (world/reed-bed.ts) is a stand of reed cards rooted in the bed, in bands of tall and short stems with
 *   open gaps; these scattered reeds grow among them for the plumes (`ditchTop`: the tops level, 0.8-1.4 m above the bank): green in summer, the November stand in autumn (olive
 *   below, straw above, beige plumes), last year's bleached stems over the new shoots in spring. A few cattails.
 * - The weedy bank (the left): broadleaf saplings and shrubs 1-2 m (ash / elm, box elder), bramble tangles, nettles,
 *   dull rust-brown dead docks and knotweed in autumn, dry brush, rank grass.
 * - The track side (the right): a mown strip and the track (painted on the ground), short grass, the row of spoil heaps
 *   and dead brush beyond the track.
 */
const canalGrowth = (): ScatterRule[] => {
  const reedEdge = {
    channelDist: [-0.6, 1.0] as [number, number],
    detail: true,
    // Right up to a bridge's kerb (the reed bed stops there too: world/reed-bed.ts DECK_EDGE).
    minRoadDist: 0.4,
    inChannel: true,
    minPathDist: 0.3,
    ditchTop: { top: [0.7, 1.3] as [number, number], height: 2.4 },
    // (replaced by `ditchTop` on a ditch)
    scale: [0.9, 1.1] as [number, number],
  };
  const reedTop = { ...reedEdge, channelDist: [-2.4, 1.0] as [number, number] };
  const wild = {
    channelDist: [0.4, 6] as [number, number],
    channelSide: -1 as const,
    detail: true,
    minRoadDist: 1,
    minPathDist: 0.3,
    scale: [0.8, 1.3] as [number, number],
  };
  const lip = {
    channelDist: [0.4, 1.6] as [number, number],
    channelSide: 1 as const,
    detail: true,
    minRoadDist: 1,
    minPathDist: 0.3,
    scale: [0.8, 1.2] as [number, number],
  };
  const sapling = {
    channelDist: [0.2, 3] as [number, number],
    channelSide: -1 as const,
    minRoadDist: 2.5,
    minPathDist: 0.8,
    mask: { scale: 26, threshold: -0.1 },
    sink: 0.05,
  };
  // Beyond the mown strip (3 m) and the track (2.6 m): e = 1 + 5.6 m on.
  const heaps = {
    channelDist: [7.0, 9.8] as [number, number],
    channelSide: 1 as const,
    minRoadDist: 4,
    minPathDist: 1,
    mask: { scale: 35, threshold: -0.2 },
  };
  return [
    // The reed bed's edges and top.
    // (green and the November stand, with last year's straw-brown stems among them)
    { ...reedEdge, asset: 'reeds', density: 800, season: ['summer'] },
    { ...reedTop, asset: 'reeds', density: 800, season: ['summer'] },
    {
      ...reedEdge,
      asset: 'reeds_old',
      density: 140,
      season: ['summer'],
      ditchTop: { top: [0.4, 1.0], height: 1.75 },
    },
    { ...reedEdge, asset: 'reeds_dry', density: 650, season: ['autumn'] },
    { ...reedTop, asset: 'reeds_dry', density: 650, season: ['autumn'] },
    {
      ...reedEdge,
      asset: 'reeds_old',
      density: 300,
      season: ['autumn'],
      ditchTop: { top: [0.5, 1.1], height: 1.75 },
    },
    {
      ...reedTop,
      asset: 'reeds_old',
      density: 250,
      season: ['autumn'],
      ditchTop: { top: [0.5, 1.1], height: 1.75 },
    },
    {
      ...reedEdge,
      asset: 'reeds_old',
      density: 600,
      season: ['spring'],
      ditchTop: { top: [0.3, 0.9], height: 1.75 },
    },
    {
      ...reedEdge,
      asset: 'reeds_young',
      density: 500,
      season: ['spring'],
      ditchTop: { top: [-0.2, 0.3], height: 1.1 },
    },
    // Cattails (Typha) by the water, their spikes up in the bed's top.
    {
      ...reedTop,
      asset: 'cattails',
      density: 60,
      season: ['summer'],
      ditchTop: { top: [0.3, 0.8], height: 1.7 },
    },
    {
      ...reedTop,
      asset: 'cattails_dry',
      density: 60,
      season: ['autumn'],
      ditchTop: { top: [0.3, 0.8], height: 1.7 },
    },
    // The weedy bank: nettles and docks (green in spring / summer), dull rust-brown dead docks and knotweed in autumn.
    { ...wild, asset: 'tall_weeds', density: 90, season: ['spring', 'summer'] },
    {
      ...wild,
      asset: 'rust_weeds',
      density: 520,
      season: ['autumn'],
      channelDist: [-1.2, 2.2],
      inChannel: true,
      mask: { scale: 9, threshold: -0.25 },
    },
    { ...wild, asset: 'tall_weeds', density: 40, season: ['autumn'] },
    // Weeds already dried off yellow-brown: some in summer, most of them by autumn.
    { ...wild, asset: 'dry_weeds', density: 50, season: ['summer'] },
    { ...wild, asset: 'dry_weeds', density: 170, season: ['autumn'] },
    // Rank grass over the rest of the bank (fresh in spring, straw in summer, both in autumn).
    { ...wild, asset: 'spring_grass', density: 700, season: ['spring'] },
    { ...wild, asset: 'dry_grass', density: 650, season: ['summer'] },
    { ...wild, asset: 'dry_grass', density: 520, season: ['autumn'] },
    { ...wild, asset: 'grass_tuft', density: 150, season: ['autumn'] },
    // The track side: weeds only on the lip, short grass on the mown strip.
    { ...lip, asset: 'tall_weeds', density: 60 },
    { ...lip, asset: 'rust_weeds', density: 120, season: ['autumn'] },
    { ...lip, asset: 'dry_weeds', density: 80, season: ['autumn'] },
    {
      ...lip,
      asset: 'grass_tuft',
      density: 260,
      channelDist: [1.2, 4] as [number, number],
      scale: [0.6, 0.9] as [number, number],
    },
    // Broadleaf saplings and shrubs (ash / elm, box elder) 1-2 m on the weedy bank and out of the reed bed's edge, and
    // the dark bramble tangles between them.
    { ...sapling, asset: 'young_tree', density: 20, scale: [0.32, 0.5] },
    { ...sapling, asset: 'bush', density: 28, scale: [1.1, 1.6] },
    { ...sapling, asset: 'thicket_shrub', density: 12, scale: [0.8, 1.2] },
    {
      ...sapling,
      asset: 'bramble_shrub',
      density: 34,
      scale: [0.9, 1.3],
      mask: { scale: 14, threshold: 0.1 },
    },
    // Dry brush: cut branches and stems thrown on the bank.
    {
      ...wild,
      detail: false,
      asset: 'forest_branches',
      density: 5,
      scale: [0.9, 1.3],
      channelDist: [1, 5],
    },
    // The dredged spoil and brush heaps in a row beyond the track.
    { ...heaps, asset: 'spoil_heap', density: 80, scale: [0.9, 1.25] },
    { ...heaps, asset: 'forest_branches', density: 30, scale: [1.1, 1.6] },
  ];
};

export const ajvatovciBase: MapDef = {
  ...info,
  country: 'mk',
  // A dry plain, not a mountain meadow: low bunches with bare earth between (dry grassland of the region: 10 - 45 cm,
  // half to four fifths of the ground covered), rank stalks only along the verges and on fallow.
  grassCover: {
    density: 0.5,
    bald: 0.2,
    mown: 1.5,
    turf: { height: 0.09, cover: 0.6, tufts: 0.7, shade: 0.3 },
    mix: { forbs: 0.08, flowers: 0, spikes: 0, uneven: 0.7, fine: 0.6 },
  },
  // Plain instanced boxes (house / flat): the baked `kind` (mesh buildings with facades) is left out so
  // the ~6 500 buildings of the Ilinden / Marino background stay cheap and the stage keeps its look.
  // + the village fixes (./village.ts): missing halls and houses by the stage road, pools that were baked as houses.
  buildings: villageBuildings(
    buildingsFromData({ ...data.buildings, kinds: undefined }),
  ),
  // 125 pylons / poles + 6 power lines from OSM: lattice towers on the long spans, wooden poles on the short ones.
  pylons: data.pylons as [number, number][],
  powerLines: data.powerLines as number[][],
  // The Tabanovci - Gevgelija main line (electrified) through Ilinden station + sidings, the freight line north.
  railways: data.railways,
  // The industrial street at the start: hand-modelled lots replace the placeholder boxes there.
  // The hilltop: the church of St. Peter and St. Paul + bell tower at the finish, the playground court.
  // Ilinden railway station west of the start: building, platforms, crossing.
  landmarks: [
    'ajvatovci-start-row',
    'ajvatovci-hilltop',
    'ajvatovci-station',
    'ajvatovci-village-farms',
  ],
  // Far land around the map (terrain + land cover) as a backdrop: scripts/realmap/horizon.py.
  horizon: horizon as HorizonDef,
  terrain: {
    baseHeight: 0,
    // Shift so the start (232 m above sea level) sits near y = 0.
    heightmap: { ...(data.heightmap as HeightmapDef), offset: 232 },
    // Real elevation is ~30 m resolution: add the small undulations it can't see.
    layers: [
      { scale: 70, amplitude: 0.7, octaves: 2 },
      { scale: 16, amplitude: 0.18, octaves: 2 },
    ],
    edgeRise: 0,
    // Level lawn round the hilltop church and the court's terrace (the 30 m DEM slopes ~20 % there).
    flatAreas: [...HILLTOP_FLATS, STATION_FLAT],
    // Level yards for the start row's lots (levelled to the sidewalk in front of each).
    // + the service park's gravel yards: beside the start and in the field NW of it (./service-park.ts).
    pads: [
      ...startRowPads(),
      startLotPad(),
      fieldLotPad(),
      ...fieldLinkPads(),
      // The village farm buildings' terraces (./farms).
      ...villageFarmPads(),
      // Level ground under the garden pools.
      ...villagePoolPads(),
    ],
    ditches: DITCHES,
    // Wheat and grass fields are not flat: plough lands, balks between parcels, tussocks and hummocks in the meadows.
    fieldRelief: { meadowCovers: ['grass', 'shrub'] },
  },
  landcover: {
    ...(data.landcover as Omit<LandcoverDef, 'splat' | 'fields'>),
    // Pine-needle carpet on the floor of the pine stands (world/ground-moisture.ts).
    needles: { pine: 1 },
    // The big parcel north-east of the industrial zone was traced as an orchard (the zone at 0.828 rad): it is a vineyard.
    zones: data.landcover.zones.map((z) =>
      z.cover === 'orchard' && 'angle' in z && z.angle === 0.828
        ? { ...z, cover: 'vineyard' }
        : z,
    ),
    // Two small vineyards north of the big curve that the open data misses (traced from satellite images).
    paint: [
      {
        cover: 'vineyard',
        angle: 0.656,
        poly: [-584, -482, -535, -546, -486, -508, -524, -441],
      },
      {
        cover: 'vineyard',
        angle: Math.PI / 2,
        poly: [-430, -480, -310, -482, -321, -377, -437, -373],
      },
      // Beside the stage at 650 - 1 050 m: not a field but levelled fill, sand and gravel tipped on the plain.
      {
        cover: 'fill',
        poly: [-1000, -70, -760, -70, -760, 290, -1000, 290],
        over: ['bare'],
      },
      // The vineyard east of the young orchard, between its fence and the wood.
      {
        cover: 'vineyard',
        angle: -0.33,
        poly: [1686, -222, 1730, -237, 1730, -210, 1691, -196.5],
      },
      // The young orchard at ~3 620 m (./village.ts): its own rows of young trees in dry grass.
      { cover: 'young_orchard', angle: ORCHARD_ANGLE, poly: ORCHARD_POLY },
      // Ajvatovci's own gardens (the one baked built-up zone also covers Ilinden and Marino): far more trees.
      {
        cover: 'garden',
        poly: [250, -420, 1760, -420, 1760, 60, 250, 60],
        over: ['urban'],
      },
    ],
    // [grass, dirt, rock, gravel]
    splat: {
      grass: [0.98, 0.02, 0, 0],
      shrub: [0.86, 0.1, 0.04, 0],
      pine: [0.65, 0.35, 0, 0],
      trees: [0.75, 0.25, 0, 0],
      orchard: [0.85, 0.15, 0, 0],
      urban: [0.68, 0.2, 0, 0.12],
      garden: [0.68, 0.2, 0, 0.12],
      young_orchard: [0.8, 0.2, 0, 0],
      industrial: [0.3, 0.2, 0, 0.5],
      bare: [0.1, 0.55, 0, 0.35],
      fill: [0.05, 0.57, 0, 0.38],
      water: [0.75, 0.25, 0, 0],
      vineyard: [0.5, 0.5, 0, 0],
      cemetery: [0.8, 0.12, 0, 0.08],
    },
    fill: ['fill'],
    // Long strips running NNE like the real parcels: meadow / fodder (green), ploughed and wheat (weight left unused =
    // the season's crop tint: green in spring, golden in summer, stubble in autumn).
    fields: {
      covers: ['crop'],
      angle: -1.2,
      width: [22, 45],
      length: [140, 260],
      palette: [
        [1, 0, 0, 0],
        [1, 0, 0, 0],
        [1, 0, 0, 0],
        [1, 0, 0, 0],
        [0.94, 0.06, 0, 0],
        [0.94, 0.06, 0, 0],
        [0, 0.04, 0, 0],
        [0.75, 0, 0, 0],
        [0.1, 0.9, 0, 0],
        [0, 0.04, 0, 0],
        [0, 0.04, 0, 0],
        [0, 0.04, 0, 0],
        [0, 0.04, 0, 0],
        [0, 0.04, 0, 0],
        [0, 0.04, 0, 0],
      ],
      ploughed: [8],
      // What stands on each palette entry (index as above): winter wheat, green in April, ripe in July and cut by
      // October (stubble). No corn here (that's the Palanka side).
      crops: {
        spring: [
          null,
          null,
          null,
          null,
          null,
          null,
          'green_wheat',
          null,
          'ploughed',
          'green_wheat',
          'green_wheat',
          'green_wheat',
          'green_wheat',
          'green_wheat',
          'green_wheat',
        ],
        summer: [
          null,
          null,
          null,
          null,
          null,
          null,
          'wheat',
          null,
          'ploughed',
          'wheat',
          'wheat',
          'wheat',
          'wheat',
          'wheat',
          'wheat',
        ],
        autumn: [...Array<null>(8).fill(null), 'ploughed'],
      },
    },
  },
  paths: [
    // The baker leaves the rest of a way the stage follows for a stretch ("branch") unjoined (`junction: false`);
    // these are joined to the stage road: the one leaving the bend at (1688, -268) (bales still block the way straight
    // on) and the street south off the village road at 3 250 m (1233, -146).
    ...(data.paths as PathDef[]).map((p) =>
      p.junction === false &&
      [
        [1687.6, -268.3],
        [1233.1, -145.7],
      ].some(([x, z]) =>
        [0, p.pts.length - 2].some(
          (i) => Math.hypot(p.pts[i] - x, p.pts[i + 1] - z) < 1,
        ),
      )
        ? { ...p, junction: true }
        : p,
    ),
    // The road behind the start line: links the stage road to the A2 slip-road junction (the baked route starts at the line).
    {
      kind: 'tertiary',
      width: 7,
      surface: 'tarmac',
      junction: false,
      pts: [-1582, 414, -1560, 419, -1537, 425.5, -1513, 432.2, -1501.8, 436.3],
    },
  ],
  road: {
    width: 6,
    shoulder: 1.1,
    ditch: 0.3,
    // Farmland is not a lawn: a bumpy verge, the ditch's spoil and the plough's ridge on the field side, the ditch silted
    // or dug out along the road, the inside of the hairpins worn down; from the canal bridge on (the kerbed street before).
    verge: {
      from: data.routeSpans[0].to,
      flat: ['urban', 'industrial', 'garden', 'cemetery'],
    },
    crown: 0.04,
    smoothing: 60,
    maxGrade: 0.13,
    surface: 'tarmac_gravel',
    // Kerbed start street to the canal bridge: no edge grit; the open road after it.
    texture: 'road_tarmac_kerbed',
    sections: [
      {
        from: data.routeSpans[0].to,
        surface: 'tarmac_gravel',
        texture: 'road_tarmac',
      },
    ],
    points: routePoints(data.route, widthAt),
    // The Aracinovo canal bridge (OSM bridge=yes): a deck over the lowered channel, abutments + parapets.
    spans: routeSpans(data.routeSpans),
  },
  // Every crown of the canopy height model around the village and the hill (gardens, hedgerows, field trees) where it
  // stands (scripts/realmap/canopy.py, cut to x -200..2200, z -900..400); the species from the cover there.
  realTrees: {
    trees: villageTrees.trees,
    assets: {
      urban: [
        ...['walnut_tree', 'walnut_tree', 'fruit_tree', 'fruit_tree'],
        ...['locust_tree', 'poplar_tree'],
      ],
      garden: [
        ...['walnut_tree', 'walnut_tree', 'fruit_tree', 'fruit_tree'],
        ...['locust_tree', 'poplar_tree'],
      ],
      grass: ['oak_tree', 'locust_tree', 'walnut_tree'],
      shrub: ['oak_tree', 'oak_tree', 'locust_tree'],
      crop: ['walnut_tree', 'locust_tree', 'fruit_tree'],
      orchard: ['fruit_tree'],
      industrial: ['locust_tree', 'poplar_tree'],
      cemetery: ['cypress_tree'],
      pine: ['pine_tree'],
    },
    minRoadDist: 3.5,
    minPathDist: 2,
    scale: [0.5, 1.4],
    tilt: 3,
    sink: 0.15,
    lean: { deg: [2, 5], within: 12 },
  },
  scatter: [
    // The planted pine stands on the hills (the hilltop's above the church): young full cones, needled to the foot.
    {
      asset: 'plantation_pine',
      cover: ['pine'],
      density: 12,
      minRoadDist: 4,
      maxSlope: 0.6,
      scale: [0.5, 0.8],
      tilt: 2,
      sink: 0.3,
    },
    {
      asset: 'pine_tree',
      cover: ['pine'],
      density: 4,
      minRoadDist: 4,
      maxSlope: 0.6,
      scale: [0.55, 0.95],
      tilt: 3,
      sink: 0.3,
    },
    // A few older umbrella-crowned Austrian black pines among them.
    {
      asset: 'black_pine',
      cover: ['pine'],
      density: 1.5,
      minRoadDist: 4,
      maxSlope: 0.6,
      scale: [0.6, 1],
      tilt: 3,
      sink: 0.3,
    },
    {
      asset: 'oak_tree',
      cover: ['trees'],
      density: 7,
      minRoadDist: 3.5,
      scale: [0.7, 1.15],
      tilt: 4,
      sink: 0.2,
    },
    {
      asset: 'poplar_tree',
      cover: ['trees', 'water'],
      density: 3,
      minRoadDist: 3.5,
      scale: [0.8, 1.15],
      tilt: 2,
      sink: 0.2,
    },
    // Orchards: planted rows along the parcel's long side.
    {
      asset: 'fruit_tree',
      cover: ['orchard'],
      density: 0,
      rows: { spacing: 4.5, rowSpacing: 5.5, jitter: 0.4, keep: 0.94 },
      minRoadDist: 3,
      scale: [0.8, 1.1],
      tilt: 4,
      sink: 0.1,
    },
    // The young orchard at ~3 620 m: small trees about 5.8 m apart in rows 6 m apart.
    {
      asset: 'fruit_tree',
      cover: ['young_orchard'],
      density: 0,
      rows: { spacing: 5.8, rowSpacing: 6, jitter: 0.25, keep: 0.94 },
      minRoadDist: 3,
      scale: [0.42, 0.58],
      tilt: 3,
      sink: 0.05,
    },
    // Big walnut / mulberry yard trees among the village gardens (Ajvatovci's are well wooded: the canopy model above
    // misses most of their crowns).
    {
      asset: 'walnut_tree',
      cover: ['urban'],
      density: 0.45,
      minRoadDist: 5,
      minPathDist: 3.5,
      scale: [0.8, 1.2],
      tilt: 2,
      sink: 0.15,
    },
    {
      asset: 'walnut_tree',
      cover: ['garden'],
      density: 2,
      minRoadDist: 5,
      minPathDist: 3.5,
      scale: [0.8, 1.2],
      tilt: 2,
      sink: 0.15,
    },
    // Willows and reeds along the canal and the drains.
    {
      asset: 'willow_tree',
      channelDist: [1.8, 8],
      density: 4,
      minRoadDist: 6,
      scale: [0.8, 1.2],
      tilt: 3,
      sink: 0.2,
    },
    // The ditches grow over in every season (the bridge canal: a reed bed, saplings, bramble and dead weeds).
    ...canalGrowth(),
    // Tall dry weeds on the field margins.
    {
      asset: 'tall_weeds',
      cover: ['crop', 'grass'],
      density: 11,
      detail: true,
      mask: { scale: 60, threshold: 0.12 },
      minRoadDist: 0.8,
      scale: [0.8, 1.3],
    },
    // Village gardens: fruit trees all over; in Ajvatovci's, more of them and clumps of locust, walnut and oak along the
    // plot edges and in the back gardens (one noise field: they grow together).
    ...(
      [
        ['urban', 2.5],
        ['garden', 6],
      ] as const
    ).map(([cover, density]): ScatterRule => ({
      asset: 'fruit_tree',
      cover: [cover],
      density,
      minRoadDist: 3,
      minPathDist: 3,
      scale: [0.8, 1.25],
      tilt: 5,
      sink: 0.1,
    })),
    ...(['locust_tree', 'locust_tree', 'walnut_tree', 'oak_tree'] as const).map(
      (asset): ScatterRule => ({
        asset,
        cover: ['garden'],
        density: 3,
        mask: { scale: 38, threshold: 0.1, group: 41 },
        minRoadDist: 4,
        minPathDist: 3,
        scale: [0.75, 1.25],
        tilt: 3,
        sink: 0.15,
      }),
    ),
    {
      asset: 'poplar_tree',
      cover: ['urban', 'garden', 'industrial'],
      density: 0.25,
      minRoadDist: 4,
      minPathDist: 3,
      scale: [0.8, 1.1],
      sink: 0.2,
    },
    // Hillside scrub: juniper / blackthorn bushes and lone oaks.
    {
      asset: 'juniper',
      cover: ['shrub'],
      density: 4,
      minRoadDist: 2.5,
      scale: [0.8, 1.4],
      sink: 0.1,
    },
    {
      asset: 'scrub_bush',
      cover: ['shrub'],
      density: 26,
      minRoadDist: 2,
      scale: [0.8, 1.7],
      sink: 0.15,
    },
    {
      asset: 'oak_tree',
      cover: ['shrub'],
      density: 1.1,
      minRoadDist: 4,
      scale: [0.5, 0.9],
      tilt: 5,
      sink: 0.2,
    },
    {
      asset: 'scrub_bush',
      cover: ['grass', 'pine', 'cemetery'],
      density: 2.2,
      minRoadDist: 2,
      mask: { scale: 120, threshold: -0.2 },
      scale: [0.7, 1.5],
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
      cover: ['grass', 'shrub', 'bare'],
      density: 1.4,
      minRoadDist: 1.4,
      scale: [0.6, 1.4],
      alignToGround: true,
      sink: 0.08,
    },
    {
      asset: 'rock_boulder',
      cover: ['shrub', 'grass'],
      density: 0.06,
      minRoadDist: 4,
      maxSlope: 0.5,
      scale: [0.5, 1.2],
      alignToGround: true,
      sink: 0.35,
    },
    // Detail: fresh spring grass everywhere, a few of last year's dry stalks in the wild.
    ...seasonalGrass({
      asset: 'spring_grass',
      cover: WILD,
      density: 280,
      detail: true,
      minRoadDist: 1,
      maxSlope: 0.5,
      scale: [0.7, 1.4],
    }),
    {
      asset: 'dry_grass',
      cover: WILD,
      density: 22,
      detail: true,
      minRoadDist: 1,
      maxSlope: 0.5,
      scale: [0.7, 1.3],
    },
    // Tall golden seeding grass on the verges and the fallow (ref-11): summer and autumn.
    ...seedingGrass({
      cover: [...WILD, 'orchard', 'trees', 'water'],
      verge: 450,
      fallow: 260,
      fallowCover: ['grass', 'shrub', 'bare'],
      scale: [0.55, 0.85],
    }),
    ...seasonalGrass({
      asset: 'spring_grass',
      cover: ['crop'],
      density: 45,
      detail: true,
      minRoadDist: 1,
      scale: [0.6, 1.1],
    }),
    ...seasonalGrass({
      asset: 'spring_grass',
      cover: ['orchard', 'young_orchard', 'trees', 'water', 'urban', 'garden'],
      density: 160,
      detail: true,
      minRoadDist: 1,
      scale: [0.7, 1.3],
    }),
    // Vineyards: 6 m row segments 2.4 m apart along each parcel's rows, the look of the map's season.
    ...(
      [
        ['vine_row_spring', 'spring'],
        ['vine_row', 'summer'],
        ['vine_row_autumn', 'autumn'],
      ] as const
    ).map(([asset, season]) => ({
      asset,
      cover: ['vineyard'],
      density: 0,
      rows: { spacing: 6, rowSpacing: 2.4, jitter: 0, keep: 1, face: true },
      season: [season],
      minRoadDist: 3,
      minPathDist: 1.5,
      scale: [0.97, 1.03] as [number, number],
    })),
    ...seasonalGrass({
      asset: 'spring_grass',
      cover: ['vineyard'],
      density: 90,
      detail: true,
      minRoadDist: 1,
      scale: [0.6, 1.1],
    }),
    // Field crops (landcover.fields.crops): wheat. 1 m card patches along the road edge, 3 x 2 m blocks (one instance
    // each) further into the fields.
    ...(['wheat', 'green_wheat'] as const).flatMap((crop) => [
      {
        asset: crop,
        cover: ['crop'],
        crop,
        density: crop === 'wheat' ? 1600 : 2000,
        detail: true,
        minRoadDist: 2.5,
        maxRoadDist: 6,
        scale: [0.85, 1.1] as [number, number],
      },
      {
        asset: `${crop}_block`,
        cover: ['crop'],
        crop,
        density: 0,
        detail: true,
        rows: { spacing: 3, rowSpacing: 2, jitter: 0.1, keep: 1, fields: true },
        minRoadDist: 5,
        scale: [0.92, 1.08] as [number, number],
      },
    ]),
    // Where the road cuts a wood: shrub belt and young trees along the verge (maps/shared/forest-edge.ts).
    ...forestEdge({
      woods: ['pine', 'trees'],
      young: ['oak_tree'],
      open: ['shrub'],
    }),
    // Summer: the grass is straw by July, a little green only where the ground stays damp (kept at the END of the list: a
    // rule inserted before it would re-roll the scatter of every rule after it).
    ...summerStraw(),
    // Ploughed land: volunteers and weeds in drifts, low and far apart.
    ...ploughWeeds(),
    ...fillWeeds(),
  ],
  roadside: [
    // Lamps along the hill road (as on the street-view photos).
    {
      asset: 'street_lamp',
      every: 34,
      from: 3700,
      to: 4440,
      side: 'right',
      offset: 1.6,
      minRadius: 45,
      faceRoad: true,
    },
    // Lamps along the village street.
    {
      asset: 'street_lamp',
      every: 42,
      from: 2400,
      to: 3640,
      side: 'left',
      offset: 1.8,
      minRadius: 40,
      faceRoad: true,
    },
    {
      asset: 'chevron_sign',
      every: 9,
      maxRadius: 28,
      side: 'outside',
      offset: 3,
      faceRoad: true,
    },
    {
      // Small square bales, stacked, as at the local rallies (round bales on the other maps).
      asset: 'hay_bale_square',
      every: 12,
      maxRadius: 22,
      side: 'outside',
      offset: 2,
      count: 2,
      spread: 3,
      faceRoad: true,
    },
    // Crowds: canal bridge corner, the junction onto the Ajvatovci road, village, hairpin.
    {
      asset: 'spectator',
      at: [575, 1055, 3010, 4020, 4230],
      side: 'outside',
      offset: 8,
      count: 10,
      spread: 16,
      depth: 3,
      faceRoad: true,
    },
    {
      asset: 'tape_post',
      at: [575, 1055, 3010, 4020, 4230],
      side: 'outside',
      offset: 5,
      count: 7,
      spread: 18,
    },
  ],
  // The canal bridge: low concrete kerbs; a chipped yellow pipe railing on the right, on the left only two posts and
  // one pipe are left of it.
  barriers: [
    { kind: 'kerb', side: 'right', offset: 0.45, onBridge: true, rail: 'pipe' },
    {
      kind: 'kerb',
      side: 'left',
      offset: 0.45,
      onBridge: true,
      rail: 'pipe_broken',
    },
  ],
  // The A2 motorway at the start: its carriageways get a Jersey median wall and an outer guard rail.
  pathBarriers: {
    kinds: ['motorway'],
    minWidth: 5.5,
    median: { kind: 'jersey', offset: 0.45 },
    outer: { kind: 'guardrail', offset: 0.55 },
    medianReach: 60,
  },
  // The A2 overpasses and the small street bridges are modern concrete bridges with steel railings (not stone).
  bridgeStyle: 'concrete',
  // The canal bridge on the stage is a small slab over the ditch: the reedy banks slope up to it, no wing walls.
  stageSpanSlab: true,
  // Marshals / onlookers behind the closed junction mouths.
  // Benches, dustbins and utility cabinets along the village street.
  streetDressing: {
    spectators: { perJunction: 4, reach: 400 },
    village: [{ from: 2400, to: 3640 }],
  },
  // Start / finish gantries, lines and split boards come from `stage` (world/stage-signs.ts).
  // Village name boards where the road enters / leaves Ajvatovci (facing the driver coming in).
  props: [
    // Loads of earth tipped along the far edge of the fill at 650 - 1 050 m.
    ...[
      [-801.6, -35.8, 101, 1.68],
      [-810.5, 1.0, 140, 2.03],
      [-807.7, 7.1, 56, 1.72],
      [-793.8, 45.6, 27, 1.51],
      [-782.3, 67.1, 164, 1.95],
      [-784.7, 72.0, 79, 1.53],
      [-795.8, 92.9, 95, 1.37],
      [-800.4, 120.3, 129, 1.5],
      [-804.0, 124.2, 140, 1.97],
      [-798.0, 145.6, 79, 1.98],
      [-784.9, 167.8, 153, 1.53],
      [-786.8, 172.1, 66, 1.95],
      [-796.7, 187.1, 160, 2.1],
      [-795.4, 192.9, 179, 1.57],
      [-801.0, 206.4, 105, 2.03],
    ].map(([x, z, rotY, scale], i) => ({
      asset: 'spoil_heap',
      x,
      z,
      rotY,
      scale,
      variant: i % 4,
      // (dry earth and sand, not a ditch's wet mud)
      tint: [3, 2.7, 2.2] as [number, number, number],
    })),
    // Village gardens (placed by eye from aerial photos): plastic greenhouse tunnels and swimming pools (./village).
    { asset: 'greenhouse_tunnel', x: 962.5, z: -85, rotY: -97, variant: 0 },
    { asset: 'greenhouse_tunnel', x: 968.5, z: -83, rotY: -97, variant: 0 },
    { asset: 'greenhouse_tunnel', x: 993.5, z: -78.5, rotY: -93, variant: 0 },
    { asset: 'greenhouse_tunnel', x: 1018, z: -71, rotY: -95, variant: 1 },
    { asset: 'greenhouse_tunnel', x: 1408.5, z: -84.5, rotY: -13, variant: 1 },
    {
      asset: 'greenhouse_tunnel',
      x: 1454,
      z: -59,
      rotY: -122,
      variant: 0,
      scale: 1.1,
    },
    ...VILLAGE_POOLS,
    // A fire engine standing by behind the tape of the street south off the road at ~3 235 m, nose to the road.
    {
      asset: 'fire_truck_mk',
      x: 1232.6,
      z: -136.9,
      rotY: 87,
      wheels: [3, 1.1],
    },
    { asset: 'village_sign', along: 2335, lateral: 5.2, rotY: 180 },
    { asset: 'village_sign', along: 3690, lateral: -5.2 },
    // Barrier row across the road 11 m before its end (15 m out from the monastery gate), facing the
    // driver: a car that overshoots the finish has to stop before it - or hit it (solid, 2.2 m each).
    ...[-3.3, -1.1, 1.1, 3.3].map((lateral) => ({
      asset: 'road_barrier',
      along: -11,
      lateral,
      rotY: 180,
    })),
    // The bale of the corner rule (roadside above) that stands in the mouth of the side road joined in `paths`:
    // the rule drops solids on a road, so it is placed by hand to keep the way straight on blocked.
    { asset: 'hay_bale_square', along: 3703.5, lateral: -4.6, variant: 0 },
  ],
};

const net = network as unknown as NetworkData;

/** The nearest v1 path within `reach` m of (x, z), of the surface asked for if one is. */
function v1PathAt(
  x: number,
  z: number,
  reach: number,
  surface?: string,
): PathDef | undefined {
  let best = reach;
  let found: PathDef | undefined;
  for (const p of ajvatovciBase.paths ?? []) {
    if (surface && p.surface !== surface) continue;
    for (let i = 0; i + 3 < p.pts.length; i += 2) {
      const [ax, az] = [p.pts[i], p.pts[i + 1]];
      const [dx, dz] = [p.pts[i + 2] - ax, p.pts[i + 3] - az];
      const k = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
      const t = Math.max(0, Math.min(1, k));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < best) [best, found] = [d, p];
    }
  }
  return found;
}

/**
 * The width the v1 paths under a network edge are drawn at, the commonest along it: the walls, gardens and houses stand
 * to it, and the v1 ribbon carries on from the edge's end. Undefined off every path.
 */
function v1Width(pts: number[]): number | undefined {
  const count = new Map<number, number>();
  for (let v = 0; v + 1 < pts.length; v += 2) {
    const p = v1PathAt(pts[v], pts[v + 1], 1.5, 'tarmac');
    if (!p) continue;
    // (4.2 m is the narrowest the network takes its 5.6 m street template to)
    const width = Math.max(4.2, p.width);
    count.set(width, (count.get(width) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * Lanes left to their v1 ribbons. Two run off the stage road almost straight on (out of the bend at 3 700 m, beside the
 * village road at 3 465 m), and the network's mouth there was a square slab / a pale patch over the edge; the third runs
 * along a 2.5 m step in the village ground (1275, -200), where the network's junction stood up it in shards; on the
 * fourth the network's curve ran a metre wide of the v1 lane, through the house beside it (-953, 410).
 */
const V1_LANES = ['239175571.0', '239175553.0', '1265033535.0', '1042656114.0'];

/**
 * A knot of lanes braided over steps in the village ground (x0, z0, x1, z1): junctions a few metres apart at different
 * heights, where the network's paving tore. Every lane reaching into it stays v1, but for the one that only starts
 * there and runs north (`V1_LEAVES`: dropping it left a hole where it met the lanes it runs to).
 */
const V1_BLOCK = [1000, -340, 1140, -250];
const V1_LEAVES = '239175476.0';
/** A stretch outside it shorter than this is left to v1 too (m). */
const V1_STUB = 20;

/** Whether a network edge reaches into `V1_BLOCK`. */
function inV1Block(pts: number[]): boolean {
  const [x0, z0, x1, z1] = V1_BLOCK;
  for (let i = 0; i + 3 < pts.length; i += 2)
    for (let t = 0; t <= 1; t += 0.05) {
      const x = pts[i] + (pts[i + 2] - pts[i]) * t;
      const z = pts[i + 1] + (pts[i + 3] - pts[i + 1]) * t;
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return true;
    }
  return false;
}

/**
 * The stretch of an edge that runs into `V1_BLOCK` from outside, up to the block: the road it leaves runs on through its
 * junction there (the bend at (1205, -247), two roads joining it), and hands over to its own v1 ribbon in line.
 */
function upToV1Block(e: EdgeData): EdgeData | undefined {
  const [x0, z0, x1, z1] = V1_BLOCK;
  const inside = (x: number, z: number) =>
    x >= x0 && x <= x1 && z >= z0 && z <= z1;
  const n = e.pts.length;
  const end = inside(e.pts[0], e.pts[1]);
  if (end === inside(e.pts[n - 2], e.pts[n - 1])) return undefined;
  const pts: number[] = [];
  for (let i = 0; i < n; i += 2) {
    const k = end ? n - 2 - i : i;
    if (inside(e.pts[k], e.pts[k + 1])) break;
    if (end) pts.unshift(e.pts[k], e.pts[k + 1]);
    else pts.push(e.pts[k], e.pts[k + 1]);
  }
  let length = 0;
  for (let i = 2; i < pts.length; i += 2)
    length += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  if (length < V1_STUB) return undefined;
  // (a node of its own, not one of OSM's)
  const id = -1 - net.edges.indexOf(e);
  return {
    ...e,
    pts,
    nodes: end ? [id, e.nodes[1]] : [e.nodes[0], id],
    // (tag runs count its segments from its start)
    tags: [[0, e.tags[end ? e.tags.length - 1 : 0][1]]],
  };
}

/**
 * Whether the v1 map has tarmac under most of a network edge. Its dirt village lanes, and a lane it has no road for,
 * stay as they are: the network would draw them as asphalt, and they drive as the v1 ground.
 */
function onV1Tarmac(pts: number[]): boolean {
  let on = 0;
  let all = 0;
  for (let v = 0; v + 3 < pts.length; v += 2) {
    const [x0, z0, x1, z1] = pts.slice(v, v + 4);
    const n = Math.max(1, Math.floor(Math.hypot(x1 - x0, z1 - z0) / 4));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const p = v1PathAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, 2.5);
      if (p?.surface === 'tarmac') on++;
      all++;
    }
  }
  return on * 2 > all;
}

/** Whether a network edge crosses a bridge: the v1 map has its own there, and the network's deck stood over it. */
const bridged = (e: NetworkData['edges'][number]): boolean =>
  e.tags.some(([, set]) => net.tagSets[set].bridge);

/** Farm tracks and foot paths: the network does not draw them, they stay the v1 map's own. */
const V1_KINDS = ['track', 'path', 'footway'];

const edges = net.edges.map((e) =>
  e.id !== V1_LEAVES && inV1Block(e.pts) ? (upToV1Block(e) ?? e) : e,
);

/** The new ends of the edges cut short at `V1_BLOCK`. */
const stubEnds = edges.flatMap((e): NetworkData['nodes'] => {
  const n = e.pts.length;
  return e.nodes.flatMap((id, k): NetworkData['nodes'] =>
    id < 0 ? [[id, e.pts[k ? n - 2 : 0], e.pts[k ? n - 1 : 1], 0, -1]] : [],
  );
});

/**
 * Ajvatovci on the road network (`src/games/rally/world/v2/`): the stage road, the land and the far roads are
 * `ajvatovciBase`'s v1 rules (the `overV1` profile), the side roads and junctions round the stage the network's
 * (scripts/realmap/ajvatovci-network.json).
 */
export const ajvatovciMap: MapDef = {
  ...ajvatovciBase,
  network: withProfile('overV1', {
    data: {
      ...net,
      nodes: [...net.nodes, ...stubEnds],
      edges: edges.map((e) => ({ ...e, surveyWidth: v1Width(e.pts) ?? 5 })),
      // (the v1 route's own control points: the stage road stays where it was, to the centimetre)
      stage: { ...net.stage, cps: data.route as [number, number][] },
    },
    patches: edges
      .filter(
        (e) =>
          V1_KINDS.includes(e.kind) ||
          V1_LANES.includes(e.id) ||
          bridged(e) ||
          !onV1Tarmac(e.pts) ||
          (e.id !== V1_LEAVES && inV1Block(e.pts)),
      )
      .map((e) => ({ op: 'dropEdge' as const, edge: e.id })),
    pack: 'mk-rural',
    // (a Macedonian village: no kerbed islands where lanes meet)
    islands: false,
  }),
};
