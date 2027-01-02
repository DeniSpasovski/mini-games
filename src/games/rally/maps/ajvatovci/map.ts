import { buildingsFromData, routePoints, routeSpans } from '../shared/real-map';
import type {
  DitchDef,
  HeightmapDef,
  HorizonDef,
  LandcoverDef,
  MapDef,
  PathDef,
  PropPlacement,
  ScatterRule,
} from '../shared/types';
import data from './data.json';
import { insideLimits, LOAD_FIRST } from './limits';
import network from './network.json';
import { withProfile } from '../../world/v2/profiles';
import type { EdgeData, NetworkData, NetworkPatch } from '../../world/v2/types';
import horizon from './horizon.json';
import villageTrees from './village-trees.json';
import { ajvatovciInfo as info } from './info';
import { HILLTOP_FLATS, HILLTOP_PADS } from './hilltop';
import { GATES, inPolygon, PARKING } from './hilltop/yard';
import { FORECOURT as PETROL_FORECOURT } from './petrol/site';
import {
  GROUNDS as RESORT_GROUNDS,
  POND as RESORT_POND,
  POND_Y as RESORT_POND_Y,
  poolPad as resortPoolPad,
  RESORT_LAWNS,
} from './resort/site';
import { STATION_FLAT } from './station';
import { fieldLinkPads, fieldLotPad, startLotPad } from './service-park';
import { startRowPads } from './start-row';
import { villageFarmPads } from './farms';
import { frontagePads } from './farms/frontage';
import {
  BARN_YARD,
  ORCHARD_ANGLE,
  ORCHARD_POLY,
  VILLAGE_POOLS,
  villageBuildings,
  villagePoolPads,
} from './village';
import {
  LAYBY,
  motorwayLamps,
  motorwayPaths,
  stationSlip,
  motorwayPosts,
  motorwaySigns,
} from './motorway';
import {
  PATH_STREET,
  cutNode,
  onLine,
  piece,
  withPathStreets,
} from './streets';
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
  'rough',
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
 * Ilinden's gardens (the `town` cover): fruit trees, now and then a big walnut or locust well back from the street, and
 * grass that is watered - green among the straw in July, where the open fields are dry.
 */
const townGardens = (): ScatterRule[] => [
  ...(
    [
      ['fruit_tree', 3.2, 2.5, [0.7, 1.15]],
      ['locust_tree', 0.5, 5, [0.6, 0.95]],
      ['walnut_tree', 0.5, 6, [0.7, 1]],
      ['poplar_tree', 0.2, 4, [0.7, 1]],
      ['scrub_bush', 1.5, 2, [0.7, 1.3]],
    ] as const
  ).map(([asset, density, minPathDist, scale]): ScatterRule => ({
    asset,
    cover: ['town'],
    density,
    minRoadDist: 4,
    minPathDist,
    scale: [...scale],
    tilt: 4,
    sink: 0.12,
  })),
  ...(
    [
      ['spring_grass', 160, ['spring']],
      ['grass_tuft', 105, ['autumn']],
      ['dry_grass', 55, ['autumn']],
      ['spring_grass', 90, ['summer']],
      ['dry_grass', 60, ['summer']],
    ] as const
  ).map(([asset, density, season]): ScatterRule => ({
    asset,
    cover: ['town'],
    density,
    detail: true,
    minRoadDist: 1,
    scale: [0.7, 1.3],
    season: [...season],
  })),
];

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

/** A dirt lane is paved for its last metres on the stage road (m): no mud, no loose stones on it. */
const STAGE_APRON = 24;

/** A trodden trail. */
const TRAIL = { width: 1.4, paved: [0, 0] as [number, number], kind: 'path' };

/**
 * Village lanes that are not as the open data has them, by the point theirs start at there.
 * - `pts`: their first points, then its own from point `from` on. The lane from the northwest comes in to the main one
 *   first, the field track 9 m further on (the data has the two the other way round). The last lay half on the lane
 *   beside it, up to a metre above it.
 * - `dirt`: unpaved, this wide, but for its first and last metres (`paved`: its mouth on the stage road, or the paved
 *   lane it carries on). The data says nothing about it; v1 had them all in asphalt.
 * - `trail`: a foot trail for its first metres.
 */
const VILLAGE_LANES: {
  start: [number, number];
  pts?: number[];
  from?: number;
  dirt?: { width: number; paved: [number, number]; kind?: string };
  trail?: number;
}[] = [
  {
    start: [1055.4, -276.1],
    pts: [1046.3, -277.9, 1043.6, -282.8, 1040.9, -286.7, 1037.5, -290.2],
    from: 2,
    dirt: { width: 4, paved: [0, 0] },
  },
  {
    start: [1046.3, -277.9],
    pts: [1055.2, -276.1, 1059, -268.5, 1066.4, -258.5],
    from: 2,
    dirt: { width: 3, paved: [0, STAGE_APRON], kind: 'track' },
  },
  // the main one: two ruts from the village's edge to the square by the white pitch
  { start: [977.4, -330.3], dirt: { width: 4.5, paved: [0, 133] } },
  // the yard lane off it
  { start: [1037.5, -290.2], dirt: { width: 4, paved: [0, 0] } },
  { start: [1056, -135.2], dirt: { width: 3.5, paved: [STAGE_APRON, 0] } },
  { start: [1304.8, -243.7], dirt: { width: 3.5, paved: [0, STAGE_APRON] } },
  // The lane along the canal south of the cemetery, and the village street that ends across the water from it: gravel, and
  // only a foot trail through the trees between them (the data has a road bridge there).
  { start: [196.8, 2353], dirt: { width: 4, paved: [0, 0] } },
  { start: [204.8, 2364.7], dirt: TRAIL },
  { start: [198.4, 2370.8], dirt: { width: 5, paved: [0, 0] }, trail: 43 },
  {
    start: [1120.1, -284.1],
    pts: [1120.1, -284.1, 1127, -288.4, 1151.5, -299.2, 1153.8, -302.2],
    from: 3,
  },
];

/** A line's part between two distances along it (m). */
function between(pts: number[], from: number, to: number): number[] {
  const out: number[] = [];
  let s = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const [x, z] = [pts[i], pts[i + 1]];
    const [dx, dz] = [pts[i + 2] - x, pts[i + 3] - z];
    const l = Math.hypot(dx, dz);
    const [a, b] = [Math.max(from, s), Math.min(to, s + l)];
    if (b > a) {
      const at = (d: number) => [
        x + (dx * (d - s)) / l,
        z + (dz * (d - s)) / l,
      ];
      if (!out.length) out.push(...at(a));
      out.push(...at(b));
    }
    s += l;
  }
  return out;
}

const villageLane = (p: PathDef): PathDef[] => {
  const lane = VILLAGE_LANES.find(
    ({ start: [x, z] }) => Math.hypot(p.pts[0] - x, p.pts[1] - z) < 0.1,
  );
  if (!lane) return [p];
  const pts = [...(lane.pts ?? []), ...p.pts.slice((lane.from ?? 0) * 2)];
  const { dirt } = lane;
  if (!dirt) return [{ ...p, pts }];
  let length = 0;
  for (let i = 2; i < pts.length; i += 2)
    length += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  const { trail = 0 } = lane;
  const [a, b] = [dirt.paved[0], length - dirt.paved[1]];
  const unpaved = ({ width, kind }: typeof dirt, part: number[]): PathDef => ({
    ...p,
    kind: kind ?? p.kind,
    surface: 'dirt',
    width,
    bridge: false,
    pts: part,
  });
  return [
    ...(trail ? [unpaved(TRAIL, between(pts, 0, trail))] : []),
    unpaved(dirt, between(pts, a + trail, b)),
    ...[between(pts, 0, a), between(pts, b, length)]
      .filter((q) => q.length)
      .map((q) => ({ ...p, pts: q })),
  ];
};

/** Ilinden's streets (x0, z0, x1, z1), south of the A2 and the railway; the main ones have kerbs and sidewalks. */
const ILINDEN: [number, number, number, number] = [-2350, 560, 350, 2350];
const MAIN_STREETS = ['tertiary', 'unclassified'];
const within = ([x0, z0, x1, z1]: number[], x: number, z: number) =>
  x >= x0 && x <= x1 && z >= z0 && z <= z1;
const rect = ([x0, z0, x1, z1]: number[]) => [x0, z0, x1, z0, x1, z1, x0, z1];

/**
 * The two junctions at the ends of the road over the A2 in the west (x, z), as on the aerial: wide corners, white edge
 * lines all round. The data has the whole road between them as the bridge, it stands on fill for its first and last metres.
 */
const OVERPASS: [number, number][] = [
  [-3429.4, 782.8],
  [-3395, 876.8],
];
const OVERPASS_ROAD = 7.5;
const OVERPASS_CORNER = 15;
/** Its fill at the north and the south end (m). */
const OVERPASS_FILL = [25, 23];
const atOverpass = (pts: number[]): boolean =>
  OVERPASS.some(([x, z]) =>
    [0, pts.length - 2].some((i) => Math.hypot(pts[i] - x, pts[i + 1] - z) < 1),
  );

/** A road at `OVERPASS`, in its true width; the bridge in three. */
function overpassRoad(p: PathDef): PathDef[] {
  if (p.kind.startsWith('motorway') || !atOverpass(p.pts)) return [p];
  const road = { ...p, width: OVERPASS_ROAD };
  if (!p.bridge) return [road];
  const length = Math.hypot(p.pts[2] - p.pts[0], p.pts[3] - p.pts[1]);
  const [a, b] = [OVERPASS_FILL[0], length - OVERPASS_FILL[1]];
  const { bridge: _bridge, layer: _layer, ...ground } = road;
  return [
    { ...ground, pts: between(p.pts, 0, a) },
    { ...road, pts: between(p.pts, a, b) },
    { ...ground, pts: between(p.pts, b, length) },
  ];
}

/** Willows and scrub over the canal round the foot trail's crossing (aerial photo): asset, x, z, scale, turn. */
const CANAL_TRAIL_GROWTH: [string, number, number, number, number][] = [
  ['willow_tree', 188.4, 2362.7, 1.0, 0],
  ['scrub_bush', 191.3, 2364.8, 1.3, 67],
  ['scrub_bush', 194.0, 2367.8, 1.5, 134],
  ['willow_tree', 199.3, 2375.5, 0.9, 201],
  ['scrub_bush', 201.5, 2377.0, 1.5, 268],
  ['scrub_bush', 203.1, 2380.1, 1.3, 335],
  ['willow_tree', 204.9, 2383.8, 1.1, 42],
  ['scrub_bush', 207.4, 2386.8, 1.4, 109],
  ['willow_tree', 209.2, 2392.6, 0.95, 176],
  ['scrub_bush', 211.8, 2396.9, 1.5, 243],
  ['scrub_bush', 192.5, 2357.4, 1.1, 310],
  ['scrub_bush', 209.3, 2377.8, 1.2, 17],
  ['willow_tree', 213.9, 2386.1, 0.9, 84],
];

/** The baked roads, as far out as the map has any (`limits.ts`). */
/** The church's gate at the finish: its forecourt is modelled (`hilltop/`), over two short lanes along the wall. */
const CHURCH_GATE = [1510, -560, 1542, -540];
/**
 * The dirt track that comes over the hill ends where it reaches the church's car park: carved on the old
 * hillside across it, it cut a 2 m trench through the levelled gravel.
 */
const TRACK_STOP = 10;
const endAtCarPark = (p: PathDef): PathDef => {
  if (p.surface !== 'dirt') return p;
  let i = 0;
  while (i < p.pts.length && !inPolygon(PARKING, p.pts[i], p.pts[i + 1]))
    i += 2;
  if (i === 0 || i >= p.pts.length) return p;
  // (where the segment from outside crosses the edge)
  const at = (t: number): [number, number] => [
    p.pts[i - 2] + (p.pts[i] - p.pts[i - 2]) * t,
    p.pts[i - 1] + (p.pts[i + 1] - p.pts[i - 1]) * t,
  ];
  let [a, b] = [0, 1];
  for (let k = 0; k < 20; k++) {
    const t = (a + b) / 2;
    if (inPolygon(PARKING, ...at(t))) b = t;
    else a = t;
  }
  // (short of the edge: a track's end carved into the pad's bank left a pit)
  const [ex, ez] = at(a);
  const run = Math.hypot(ex - p.pts[i - 2], ez - p.pts[i - 1]);
  const stop = at(Math.max(0, a - (TRACK_STOP / run) * a));
  return { ...p, pts: [...p.pts.slice(0, i), ...stop] };
};

/** The open data's ways, the petrol station's slip lane as one (motorway.ts). */
const WAYS = stationSlip(data.paths as PathDef[]);

const ROADS = motorwayPaths(WAYS)
  .map((p) =>
    p.kind === 'service' && within(CHURCH_GATE, p.pts[0], p.pts[1])
      ? { ...p, modelled: true }
      : endAtCarPark(p),
  )
  .flatMap(insideLimits)
  .flatMap(overpassRoad);

export const ajvatovciBase: MapDef = {
  ...info,
  country: 'mk',
  // A dry plain, not a mountain meadow: low bunches with bare earth between (dry grassland of the region: 10 - 45 cm,
  // half to four fifths of the ground covered), rank stalks only along the verges and on fallow.
  grassCover: {
    density: 0.95,
    bald: 0.4,
    cards: { density: 0.5, bald: 0.2 },
    mown: 0.7,
    turf: { height: 0.12, cover: 0.85, tufts: 0.7, shade: 0.3 },
    mix: {
      forbs: 0.08,
      flowers: 0,
      spikes: 0,
      uneven: 0.7,
      fine: 0.98,
      straw: 0.75,
      oats: 0.6,
      dead: 0.014,
    },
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
    'ajvatovci-petrol',
    'ajvatovci-resort',
  ],
  // The pond by the hotel (./resort).
  lakes: [
    { kind: 'pond', area: 1500, pts: RESORT_POND, level: RESORT_POND_Y + 232 },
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
      // The hilltop's graded courtyard, marquee terrace and gravel car park.
      ...HILLTOP_PADS,
      startLotPad(),
      fieldLotPad(),
      ...fieldLinkPads(),
      // The village farm buildings' terraces (./farms).
      ...villageFarmPads(),
      // The concrete strip before the brick wall.
      ...frontagePads(),
      // Level ground under the garden pools.
      ...villagePoolPads(),
      // The empty swimming pool by the hotel, sunk into the land.
      resortPoolPad(),
    ],
    // The hotel's grounds and the old camp's lawns.
    lawns: RESORT_LAWNS,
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
      // Beside the stage at 650 - 1 050 m: fields too, ploughed (`ploughedRound`).
      {
        cover: 'crop',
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
      // The hotel's grounds by the A2 (./resort): lawns and park, not the fields the land cover reads there.
      { cover: 'garden', poly: RESORT_GROUNDS.flat() },
      // Round the long barn after the first split: rough grass in front and behind (its own cover, `rough`: a meadow's
      // hummocks would change the verge), vine rows past that and across the road, and its gravel yard (./village.ts).
      {
        cover: 'rough',
        poly: [
          -548, -125, -556, -128, -546, -146, -532, -158, -525, -178, -516,
          -180, -488, -160, -494, -142, -537, -143, -535, -131,
        ],
        over: ['crop'],
      },
      {
        cover: 'vineyard',
        angle: 0.6,
        poly: [
          -488, -196, -455, -216, -420, -160, -470, -117, -486, -124, -487,
          -162,
        ],
        over: ['crop'],
      },
      {
        cover: 'vineyard',
        angle: 0.5,
        poly: [-600, -152, -548, -150, -565, -112, -576, -92, -606, -100],
        over: ['crop'],
      },
      { cover: 'farmyard', poly: BARN_YARD },
      // Ajvatovci's own gardens (the one baked built-up zone also covers Ilinden and Marino): far more trees.
      {
        cover: 'garden',
        poly: [250, -420, 1760, -420, 1760, 60, 250, 60],
        over: ['urban'],
      },
      // Ilinden south of the motorway: gardens again, smaller trees (its rules at the end of `scatter`).
      {
        cover: 'town',
        poly: rect(ILINDEN),
        over: ['urban'],
      },
      // The end of the village (3 580 - 3 700 m): the land cover took the road itself for a field, which left slivers of
      // wheat along it.
      {
        cover: 'grass',
        poly: [
          1560, -196, 1640, -196, 1692, -232, 1692, -280, 1655, -280, 1560,
          -225,
        ],
        over: ['crop'],
      },
      // The middle of the village (2 690 - 2 840 m): grass between the houses, not wheat.
      {
        cover: 'grass',
        poly: rect([728, -270, 880, -62]),
        over: ['crop'],
      },
      // Where the stage enters the village (2 390 - 2 590 m): ends of wheat parcels cut off by the road, a few metres
      // across each. The fields that go on behind the road keep their wheat.
      ...[
        [380, -245, 410, -235],
        [445, -245, 485, -220],
        [545, -225, 575, -205],
        [560, -200, 570, -190],
        [590, -190, 600, -185],
      ].map((r) => ({ cover: 'grass', poly: rect(r), over: ['crop'] })),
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
      town: [0.74, 0.12, 0, 0.14],
      young_orchard: [0.8, 0.2, 0, 0],
      industrial: [0.3, 0.2, 0, 0.5],
      bare: [0.1, 0.55, 0, 0.35],
      water: [0.75, 0.25, 0, 0],
      vineyard: [0.5, 0.5, 0, 0],
      cemetery: [0.8, 0.12, 0, 0.08],
      farmyard: [0.08, 0.22, 0, 0.7],
      rough: [0.95, 0.05, 0, 0],
    },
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
      // (all the land round the first split)
      ploughedRound: [-800, 20, 330],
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
    ...ROADS.flatMap((p) =>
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
        : // (Ilinden's canal bridge: OSM maps its sidewalk as a foot bridge of its own, 3 m beside the street's middle.
          // Its railings stood on the street's deck and in the mouth of the side street at its end)
          p.kind === 'path' && p.bridge
          ? { ...p, bridge: false }
          : villageLane(p),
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
    // (its own tiles and wear from scans, engine/paving.ts)
    paving: 'ajvatovci',
    width: 6,
    shoulder: 1.1,
    // The road's own asphalt up to the monastery gate, 4 m past the end of the route.
    pavedTo: { to: [GATES[0].x, GATES[0].z], across: [0.924, 0.382] },
    ditch: 0.3,
    // Farmland is not a lawn: a bumpy verge, the ditch's spoil and the plough's ridge on the field side, the ditch silted
    // or dug out along the road, the inside of the hairpins worn down; from the canal bridge on (the kerbed street before).
    verge: {
      from: data.routeSpans[0].to,
      flat: ['urban', 'industrial', 'garden', 'town', 'cemetery'],
      straw: 2.2,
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
    // The centre line where Street View and the owner's photos show one: broken on Ilinden's street, solid on the open
    // road out to the village. None on the narrow road past the canal or in the village. Laid from the road's middle,
    // so it does not step where the road widens.
    markings: [
      {
        kind: 'line',
        from: 6,
        to: 556,
        edge: 'centre',
        offset: 0,
        dash: [3, 5],
      },
      { kind: 'line', from: 1480, to: 3060, edge: 'centre', offset: 0 },
    ],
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
      notCrop: 'ploughed',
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
    ...townGardens(),
    // Ploughed land: volunteers and weeds in drifts, low and far apart.
    ...ploughWeeds(),
    // The barn yard: dry weeds in the gravel.
    ...(
      [
        ['dry_grass', 14, [0.3, 0.7]],
        ['dry_weeds', 3, [0.3, 0.6]],
      ] as const
    ).map(([asset, density, scale]): ScatterRule => ({
      asset,
      cover: ['farmyard'],
      tint: [1.1, 0.96, 0.7],
      density,
      detail: true,
      minRoadDist: 2,
      scale: [scale[0], scale[1]],
    })),
    // The uncut stand between the road and the fields, which hold most of the roadside: loose dry grass, knee to waist
    // high, behind the straw mat at the edge (`road.verge.straw`).
    ...seedingGrass({ cover: ['crop'], verge: 700, scale: [0.8, 1.15] }).map(
      (r): ScatterRule => ({ ...r, minRoadDist: 1.2, stand: true }),
    ),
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
  // The A2 motorway: a grass median with a steel rail along each carriageway, and one outside the hard shoulder.
  pathBarriers: {
    kinds: ['motorway'],
    minWidth: 5.5,
    median: { kind: 'guardrail', offset: 0.6 },
    outer: { kind: 'guardrail', offset: 0.6 },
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
    { asset: 'village_sign', along: 2335, lateral: 5.2, rotY: 180, variant: 0 },
    { asset: 'village_sign', along: 3690, lateral: -5.2, variant: 0 },
    // Barrier row across the road 11 m before its end (15 m out from the monastery gate), facing the
    // driver: a car that overshoots the finish has to stop before it - or hit it (solid, 2.2 m each).
    ...[-3.3, -1.1, 1.1, 3.3].map((lateral) => ({
      asset: 'road_barrier',
      along: -11,
      lateral,
      rotY: 180,
    })),
    ...motorwayPosts(ROADS),
    ...motorwayLamps(ROADS),
    ...motorwaySigns(),
    // The bale of the corner rule (roadside above) that stands in the mouth of the side road joined in `paths`:
    // the rule drops solids on a road, so it is placed by hand to keep the way straight on blocked.
    { asset: 'hay_bale_square', along: 3703.5, lateral: -4.6, variant: 0 },
    ...CANAL_TRAIL_GROWTH.map(([asset, x, z, scale, rotY], i) => ({
      asset,
      x,
      z,
      scale,
      rotY,
      variant: 0,
      treeNumber: 0x50000000 + i,
    })),
  ],
};

const net = network as unknown as NetworkData;

/** The v1 paths, each with the box its line lies in: `v1PathAt` is asked for every few metres of every edge. */
const v1Boxes = (ajvatovciBase.paths ?? []).map((p) => {
  const xs = p.pts.filter((_, i) => i % 2 === 0);
  const zs = p.pts.filter((_, i) => i % 2 === 1);
  return {
    p,
    x0: Math.min(...xs),
    z0: Math.min(...zs),
    x1: Math.max(...xs),
    z1: Math.max(...zs),
  };
});

/** The nearest v1 path within `reach` m of (x, z), of the surface asked for if one is. */
function v1PathAt(
  x: number,
  z: number,
  reach: number,
  surface?: string,
): PathDef | undefined {
  let best = reach;
  let found: PathDef | undefined;
  for (const { p, x0, z0, x1, z1 } of v1Boxes) {
    if (surface && p.surface !== surface) continue;
    if (x < x0 - reach || x > x1 + reach || z < z0 - reach || z > z1 + reach)
      continue;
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
 * Lanes that leave the stage road almost along it (out of a bend, or beside it): on the mapped line they lay beside it for
 * tens of metres. They follow their v1 path instead, which turns off it sooner.
 */
const FLAT_LANES = [
  '1042656114.0',
  '239175489.0',
  '239175514.0',
  '239175553.0',
  '239175571.0',
];

/**
 * The hill road the stage turns off at 3 700 m, as it lies: v1 leads it out of the stage road's line and eases it onto
 * its own, up to 5 m off the mapped one (world/junctions.ts `straightOn`).
 */
const HILL_ROAD = [
  [1677.6, -265.4],
  [1687.3, -268.8],
  [1697.7, -274.7],
  [1708.4, -280],
  [1716.8, -283.2],
  [1725.5, -285.5],
  [1734.5, -287.1],
  [1743.6, -288.3],
  [1756, -289.5],
  [1765.2, -290.9],
  [1773.9, -293.2],
];

/** The lane that leaves the stage road at 3 455 m and runs beside it, likewise. */
const BESIDE_STAGE = [
  [1454.9, -172.6],
  [1482.4, -184.3],
];

/**
 * Lanes drawn on their v1 path's line, not on the mapped one: Ilinden's with corners the network rounded off into a
 * house or a garden, and two of the village's that lay on the lane beside them.
 */
const PATH_LANES = [
  '239175521.3',
  '239175499.0',
  '660597438.0',
  '238296527.0',
  '1288240573.0',
  '1042657602.0',
  '697817032.0',
  '697817039.0',
  '1042653782.0',
  '197926719.0',
  '1395463182.0',
  '238296503.0',
  '33002123.2',
  '660597449.0',
  '428462772.1',
  // the yard round the long barn (1275, -200), over a 1.5 m bank
  '239175544.0',
  '239175544.1',
  '239175544.2',
  '1265033535.0',
];

/**
 * A knot of lanes braided over steps in the village ground (x0, z0, x1, z1): junctions a few metres apart at different
 * heights, where the paving tore on the mapped lines. Every lane reaching into it is drawn on its v1 path too.
 */
const KNOT = [1000, -340, 1140, -250];

/** Whether a network edge reaches into `KNOT`. */
function inKnot(pts: number[]): boolean {
  const [x0, z0, x1, z1] = KNOT;
  for (let i = 0; i + 3 < pts.length; i += 2)
    for (let t = 0; t <= 1; t += 0.05) {
      const x = pts[i] + (pts[i + 2] - pts[i]) * t;
      const z = pts[i + 1] + (pts[i + 3] - pts[i + 1]) * t;
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return true;
    }
  return false;
}

/**
 * Whether the v1 map has tarmac under most of a network edge. Its dirt village lanes, and a lane it has no road for, stay as
 * they are: the network would draw them as asphalt, and they drive as the v1 ground.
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

/** Farm tracks and foot paths: the network does not draw them, they stay the v1 map's own. */
const V1_KINDS = ['track', 'path', 'footway'];

/** A plain street's tag set: nothing the open data says about it. */
const PLAIN_TAGS = net.tagSets.findIndex((t) => !Object.keys(t).length);
/** ... and a street's bridge. */
const BRIDGE_TAGS = net.tagSets.findIndex((t) => t.bridge && !t.lanes);

/** ... and a motorway's two lanes. */
const A2_TAGS = net.tagSets.findIndex(
  (t) => t.lanes === 2 && t.maxspeed === 120 && !t.bridge,
);

/** The A2 and its slip roads: the network draws them at their template's own width. */
const isMotorway = (e: EdgeData) => e.kind.startsWith('motorway');

/** The frontage street along the A2: it keeps its line (the network would move it off the A2 into the gardens). */
const A2_FRONTAGE = [4, 5, 6, 7].map((i) => `33001984.${i}`);

/**
 * The frontage street's points that move south (x, z as imported, m south): the open data's line has the A2's slip road
 * over it, the aerial 2 m of grass and a wire fence between them.
 */
const A2_CLEAR = [
  [-1420.77, 519.77, 0.7],
  [-1455.8, 513.85, 3],
  [-1471.44, 511.5, 2.9],
  [-1497.02, 507.54, 2.6],
  [-1511.94, 505.11, 2.6],
  [-1537.18, 501.47, 2.5],
  [-1581.85, 495.89, 1.8],
  [-1597.07, 493.49, 1.8],
  [-1613.82, 491.43, 1.5],
  [-1616.42, 491.5, 1.5],
  [-1618.48, 492.1, 1.5],
  [-1619.76, 493.23, 1.5],
  [-1621.03, 494.64, 1.2],
  [-1621.78, 496.62, 1],
];

/** `pts` (flat x, z) with the frontage street's points moved. */
const offTheA2 = (pts: number[]): number[] =>
  pts.map((v, i) => {
    if (!(i % 2)) return v;
    const at = A2_CLEAR.find(
      ([x, z]) => Math.hypot(x - pts[i - 1], z - v) < 0.1,
    );
    return at ? v + at[2] : v;
  });

/**
 * The map's own paths under them, moved the same, so the ground and its surface go along. The frontage street's (from
 * its east end) has longer pieces than the open data's line: that stretch takes the line's points.
 */
const pathOffTheA2 = (p: PathDef): PathDef => {
  if (Math.hypot(p.pts[0] + 1213.2, p.pts[1] - 558) > 1)
    return { ...p, pts: offTheA2(p.pts) };
  const from = p.pts.findIndex((v, i) => !(i % 2) && v < -1400);
  const to = p.pts.findIndex((v, i) => !(i % 2) && i > from && v < -1625);
  return {
    ...p,
    width: 4,
    pts: [
      ...p.pts.slice(0, from),
      ...A2_CLEAR.flatMap(([x, z, south]) => [x, z + south]),
      ...p.pts.slice(to),
    ],
  };
};

/** The village street along the A2 (past `A2_FRONTAGE` too, to its east). */
const A2_STREET = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => `33001984.${i}`);

/** A street of Ilinden's. */
const inIlinden = (e: EdgeData): boolean => within(ILINDEN, e.pts[0], e.pts[1]);

/** A motorway edge in two where its third lane starts or ends at a bridge (an edge has its lanes all along). */
function atLaneGain(e: EdgeData): EdgeData[] {
  const set = (i: number) => net.tagSets[e.tags[i][1]];
  const i = e.tags.findIndex(
    (_, k) =>
      k > 0 &&
      set(k).lanes !== set(k - 1).lanes &&
      (set(k).bridge || set(k - 1).bridge),
  );
  if (!isMotorway(e) || i < 0) return [e];
  const [at] = e.tags[i];
  const node = cutNode();
  return [
    piece(e, `${e.id}/0`, 0, at, [e.nodes[0], node]),
    piece(e, `${e.id}/1`, at, e.pts.length / 2 - 1, [node, e.nodes[1]]),
  ];
}

const cutEdges = net.edges
  .map((e) => (e.id === LAYBY ? { ...e, kind: 'motorway_link' } : e))
  .flatMap(atLaneGain);

/** The edges the network does not draw: v1's own tracks and bridges, and the lanes drawn on their v1 path's line. */
const v1Edges = new Set(
  cutEdges
    .filter(
      (e) =>
        V1_KINDS.includes(e.kind) ||
        FLAT_LANES.includes(e.id) ||
        PATH_LANES.includes(e.id) ||
        // (the A2's v1 paving is laid on the same lines: motorway.ts)
        (!isMotorway(e) && !onV1Tarmac(e.pts)) ||
        inKnot(e.pts),
    )
    .map((e) => e.id),
);

const isDrawn = (e: EdgeData): boolean => !v1Edges.has(e.id);

/** The v1 map's paved roads: network streets on their own lines. */
const pavedPaths = (ajvatovciBase.paths ?? []).filter(
  (p) =>
    p.surface === 'tarmac' &&
    p.width >= 4 &&
    !p.kind.startsWith('motorway') &&
    !p.modelled,
);

/** A path as its road is drawn: on its own line (`HILL_ROAD`, `BESIDE_STAGE`). */
const asLaid = (p: PathDef): PathDef => {
  const starts = (x: number, z: number) =>
    Math.hypot(p.pts[0] - x, p.pts[1] - z) < 1;
  if (starts(1687.6, -268.3))
    return { ...p, pts: [...HILL_ROAD.flat(), ...p.pts.slice(10)] };
  if (starts(1482.4, -184.3))
    return { ...p, pts: [...BESIDE_STAGE.flat(), ...p.pts.slice(2)] };
  return p;
};

/** The A2 and its slip roads past both ends of the baked network, on the open data's lines as there. */
const a2Paths = WAYS.filter((p) => p.kind.startsWith('motorway')).flatMap(
  insideLimits,
);

/** The tag set of a path's street: a carriageway keeps its two lanes (the interchanges its third leads to are cut off). */
const tagsOf = ({ kind, bridge }: PathDef): number =>
  kind === 'motorway' ? A2_TAGS : bridge ? BRIDGE_TAGS : PLAIN_TAGS;

const edges = withPathStreets(
  cutEdges,
  isDrawn,
  [...a2Paths, ...pavedPaths.map(asLaid)],
  (data.route as [number, number][]).flat(),
  tagsOf,
);

/**
 * A slip road that comes in to a street is the streets' asphalt, one road with the junction it ends in: in the
 * motorway's darker one they met in a straight cut across it. Its seam runs along the carriageway's edge instead.
 */
const slipRoads = edges
  .filter(
    (e) =>
      e.kind === 'motorway_link' &&
      edges.some(
        (o) =>
          isDrawn(o) &&
          !isMotorway(o) &&
          o.nodes.some((n) => e.nodes.includes(n)),
      ),
  )
  .map((e): NetworkPatch => ({
    op: 'setProps',
    edge: e.id,
    material: 'road_tarmac',
  }));

/** On the road over the A2 or one of those it meets there (`OVERPASS`). */
const onOverpassRoad = (pts: number[]): boolean => {
  const [x, z] = [pts[0] + pts[2], pts[1] + pts[3]].map((v) => v / 2);
  const p = v1PathAt(x, z, 1, 'tarmac');
  return p?.width === OVERPASS_ROAD;
};

/** How far along the stage road (x, z) lies, a node of the network's on its middle (m; -1 off it). */
function stageStation(x: number, z: number): number {
  const line = data.route as [number, number][];
  let at = -1;
  let length = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const [[ax, az], [bx, bz]] = [line[i], line[i + 1]];
    if (at < 0 && onLine([ax, az, bx, bz], x, z, 0.5))
      at = length + Math.hypot(x - ax, z - az);
    length += Math.hypot(bx - ax, bz - az);
  }
  // (the route's curve is a little longer than its points' straight lines)
  return at < 0 ? -1 : (at / length) * net.stage.length;
}

/** The new nodes: where edges were cut short, cut in two, or end part way along a lane. */
const newNodes = new Map(
  edges.flatMap((e) =>
    e.nodes.flatMap((id, k): [number, NetworkData['nodes'][number]][] => {
      const at = k ? e.pts.length - 2 : 0;
      const [x, z] = [e.pts[at], e.pts[at + 1]];
      return id < 0 ? [[id, [id, x, z, 0, stageStation(x, z)]]] : [];
    }),
  ),
);

/** Ilinden's dirt lanes: v1's own, off the network's streets. */
const dirtLanes = (ajvatovciBase.paths ?? []).filter(
  (p) =>
    p.surface === 'dirt' &&
    ['residential', 'living_street', 'service'].includes(p.kind) &&
    within(ILINDEN, p.pts[0], p.pts[1]),
);

/** Where they come in to a street: a point 5 m up the lane from each end (off the street's middle), half its width. */
const laneMouths = dirtLanes.flatMap(({ pts, width }) =>
  [false, true].map((end): [number, number, number] => {
    const n = pts.length;
    const [a, b] = end ? [n - 2, n - 4] : [0, 2];
    const [dx, dz] = [pts[b] - pts[a], pts[b + 1] - pts[a + 1]];
    const l = Math.hypot(dx, dz) || 1;
    const d = Math.min(5, l);
    return [pts[a] + (dx / l) * d, pts[a + 1] + (dz / l) * d, width / 2 + 0.6];
  }),
);

/** A main street's middle to a bus shelter's: half its asphalt, the sidewalk and half the shelter (m). */
const SHELTER_OFF = 6.7;

/** Ilinden's bus stops (OSM): a shelter behind the sidewalk on the side the stop is mapped, open to the street. */
function busShelters(): PropPlacement[] {
  return (net.busStops ?? []).flatMap(([x, z]): PropPlacement[] => {
    let best = 25;
    let found: PropPlacement | undefined;
    for (const e of edges) {
      if (!MAIN_STREETS.includes(e.kind) || !inIlinden(e)) continue;
      for (let i = 0; i + 3 < e.pts.length; i += 2) {
        const [ax, az] = [e.pts[i], e.pts[i + 1]];
        const [dx, dz] = [e.pts[i + 2] - ax, e.pts[i + 3] - az];
        const l = Math.hypot(dx, dz) || 1;
        const s = ((x - ax) * dx + (z - az) * dz) / l;
        const t = ((x - ax) * dz - (z - az) * dx) / l;
        if (s < 0 || s > l || Math.abs(t) > best) continue;
        best = Math.abs(t);
        const off = t < 0 ? -SHELTER_OFF : SHELTER_OFF;
        const [nx, nz] = [dz / l, -dx / l];
        found = {
          asset: 'bus_shelter',
          x: ax + (dx * s) / l + nx * off,
          z: az + (dz * s) / l + nz * off,
          rotY: (Math.atan2(-nx * off, -nz * off) * 180) / Math.PI,
        };
      }
    }
    return found ? [found] : [];
  });
}

/**
 * Ajvatovci on the road network (`src/games/rally/world/v2/`): it draws the stage road, the side roads and junctions
 * round it and Ilinden (scripts/realmap/ajvatovci-network.json). The land and how it all drives are `ajvatovciBase`'s v1
 * rules (the `overV1` profile).
 */
export const ajvatovciMap: MapDef = {
  ...ajvatovciBase,
  props: [...ajvatovciBase.props, ...busShelters()],
  paths: ajvatovciBase.paths?.map(pathOffTheA2),
  network: withProfile('overV1', {
    data: {
      ...net,
      nodes: [...net.nodes, ...newNodes.values()].map(
        ([id, x, z, ...rest]): NetworkData['nodes'][number] => {
          const [mx, mz] = offTheA2([x, z]);
          return [id, mx, mz, ...rest];
        },
      ),
      edges: edges.map((e) =>
        isMotorway(e)
          ? e
          : {
              ...e,
              pts: offTheA2(e.pts),
              surveyWidth: v1Width(e.pts) ?? 5,
            },
      ),
      // (the v1 route's own control points: the stage road stays where it was, to the centimetre)
      stage: { ...net.stage, cps: data.route as [number, number][] },
    },
    patches: [
      ...slipRoads,
      ...edges.flatMap((e): NetworkPatch[] =>
        A2_FRONTAGE.includes(e.id) || e.id.startsWith(PATH_STREET)
          ? [{ op: 'holdLine', edge: e.id }]
          : v1Edges.has(e.id)
            ? [{ op: 'dropEdge', edge: e.id }]
            : MAIN_STREETS.includes(e.kind) && inIlinden(e)
              ? [{ op: 'setTemplate', edge: e.id, template: 'mk_main_street' }]
              : [],
      ),
      ...edges.flatMap((e): NetworkPatch[] =>
        !isMotorway(e) && onOverpassRoad(e.pts)
          ? [{ op: 'setTemplate', edge: e.id, template: 'mk_overpass_road' }]
          : [],
      ),
      // (4 m of old asphalt along the A2, as on the aerial)
      ...A2_STREET.map((edge): NetworkPatch => ({
        op: 'sideWidths',
        edge,
        pave: [2, 2],
      })),
      // (Ilinden's main street along the drain has none: grass verges on the aerial; the drain's bank came through it)
      { op: 'setSidewalk', edge: '238296543.0', sides: 'no' },
    ],
    sweepingCorners: OVERPASS.map(([x, z]) => [x, z, OVERPASS_CORNER]),
    // (its stage road is drawn by the network too, on the v1 heights)
    stageOnNetwork: true,
    streetAhead: true,
    loadFirst: LOAD_FIRST,
    pack: 'mk-rural',
    zebras: net.crossings,
    // (between the street and the A2; the last edge turns off south after 30 m)
    fenceBeside: A2_STREET.map((edge) => ({
      edge,
      side: 1,
      off: 0.45,
      to: edge === '33001984.7' ? 30 : undefined,
    })),
    laneMouths,
    yards: { box: ILINDEN, main: MAIN_STREETS, lanes: dirtLanes },
    pavedLots: [PETROL_FORECOURT.flat()],
    // (a Macedonian village: no kerbed islands where lanes meet)
    islands: false,
    // (flat village land: less washed away than on a mountain road)
    wornEdges: 0.22,
  }),
};
