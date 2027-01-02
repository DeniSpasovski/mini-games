import { greenInSpring, seedingGrass } from '../shared/seasonal-grass';
import { farPaths } from '../../world/v2/far-paths';
import { CLOSED_ROAD_LINES } from './closed-road-lines';
import { withProfile } from '../../world/v2/profiles';
import { forestFloor } from '../shared/forest-floor';
import {
  buildingsFromData,
  hairpinRails,
  routePoints,
} from '../shared/real-map';
import { stageAlong, stageCps, stageNodes } from './hairpin-line';
import type {
  BarrierRule,
  DropRails,
  CulvertsDef,
  HeightmapDef,
  HorizonDef,
  LandcoverDef,
  MapFeatures,
  MapDef,
  PathDef,
  PropPlacement,
  RailwayDef,
  RasterDef,
  RoadDef,
  ScatterRule,
} from '../shared/types';
import canopy from './canopy.json';
import culverts from './culverts.json';
import data from './data.json';
import horizon from './horizon.json';
import network from './network.json';
import patches from './network-patches.json';
import survey from './spot-heights.json';
import type { NetworkData, NetworkPatch } from '../../world/v2/types';
import { vodnoInfo as info } from './info';
import { VODNO_FLATS } from './landmarks';
import { VIDIKOVEC, firstRailPost } from './landmarks/car-parks';
import { laybyPads, roadSidewalk } from './laybys';
import { GATE_PAD } from './landmarks/gate';
import { BUILDING_PAD, HOTEL_PAD } from './landmarks/hotel';
import { LOWER_NODE } from './landmarks/sites';
import { BLOCK_PADS } from './landmarks/start-blocks';
import { YARD_PAD } from './landmarks/corner-house';
import {
  ASPHALT_FILL,
  EAST_SHOULDER,
  PAINTED_TO,
} from './landmarks/hairpin-islands';
import { SIDE_ROAD_BLOCK, TRAIL_PATH } from './landmarks/trail-lot';
import {
  CROSSROAD_BANK,
  CROSSROAD_LINES,
  CROSSROAD_PAINT,
  CROSSROAD_PROPS,
  laneExtra,
  laneShift,
  MARKINGS,
  WALL_RANGE,
  WIDE_FROM,
  WIDE_TO,
} from './crossroad';
import {
  countryRoad,
  dropLotAisles,
  LAWNS,
  LOT_MESH_SINK,
  LOT_PADS,
} from './lots';
import { SKYLINE } from './skyline';
import {
  JUNCTION_PAINT,
  NEW_FROM,
  NEW_TO,
  PATCHES,
  SURFACE_SECTIONS,
} from './surface';
import {
  HALL_PAD,
  START_DRY,
  START_SIDEWALKS,
  startBuildings,
  startStreets,
} from './start-area';
import { START_LOT_PAD, START_LOT_PAVING } from './landmarks/start-lot';
import { START_LOTS_PADS } from './landmarks/start-lots';
import { COURT_PADS } from './landmarks/start-courts';
import {
  FINISH_CORNER_LAWN,
  FINISH_CORNER_PAD,
  FINISH_CORNER_PAVING,
} from './landmarks/finish-corner';
import { PARK_HOUSE_PADS } from './landmarks/park-houses';
import { PICNIC_PADS } from './landmarks/picnic';
import { HUT_LAWN, HUT_PADS } from './landmarks/finish-huts';
import { FINISH_WOODS } from './finish-woods';
import { FINISH, ROAD_LENGTH, START, vodnoStages } from './stages';

/**
 * "Vodno Hillclimb" - Mount Vodno above Skopje (North Macedonia): the 4 km hillclimb from the Vodno neighbourhood up the
 * hairpins of the north face to Sredno Vodno, with the Millennium Cross (66 m), the antenna mast on the ridge and the
 * cable car in view, and the whole 6 x 4 km of streets and houses around. One world, one stage (./stages.ts).
 *
 * Baked from open data by `python scripts/realmap/bake.py scripts/realmap/vodno.json` (terrain, land cover, every
 * road and building of the box) and `python scripts/realmap/horizon.py scripts/realmap/vodno.json` (the Skopje valley
 * and the mountains round it as a backdrop: it reaches far to the north, where the view from the stage goes, and
 * little to the south, behind the ridge). The mountain's heights come from Copernicus GLO-30 (config "dem"), re-baked
 * after bake.py and canopy.py by `python scripts/realmap/dem_heightmap.py scripts/realmap/vodno.json` (the woods lowered
 * by their canopy height, the town kept on the bake's terrain). Edit THIS file for the look; re-bake only to change the
 * source data.
 * World (0, 0) = 41.97219 N, 21.40287 E; +X east, +Z south. Task list: ./TODO.md.
 *
 * The roads are on the road network (`vodnoMap`, at the end of this file): the v1 rules here (`vodnoBase`) still carve
 * the land for the stage road and hold everything else.
 */

/** Height of the stage start (a street of the Vodno neighbourhood): y = 0 there. */
const BASE_HEIGHT = 349;

/**
 * The approach to the Vidikovec car park (m along the road): rusted guard rail runs on the drop at its right (`runs`,
 * the site reference: two gaps with a grass verge, a short piece round the bend) up to the lot's wall, and a
 * short galvanised one between the road and the lot from the start of its grass island (`lot`).
 */
const VIDIKOVEC_RAIL = {
  runs: [
    [2478, 2575],
    [2680, 2715],
    // (on to the lot's west tip, its end bent onto the kerb railing's first post)
    [2775, 2826],
  ] as const,
  lot: [2854, 2900] as const,
};
/** The dark stone retaining wall on the uphill side across from the Vidikovec lot (`road.rockCuts.walls`), one run from
 * below the lot to past its upper end: ~1.8 m high, 3.5 m back from the road edge behind a grass strip with bushes ~1 m
 * off the road (the owner's photos and both references). */
const VIDIKOVEC_WALL = {
  from: 2814,
  to: 2928,
  side: 1,
  height: 1.8,
  offset: 3.5,
} as const;
/** The one real rock cut of the road: the big hairpin blasted through a spur (m along, `road.rockCuts`). */
const ROCK_CUT: [number, number] = [1985, 2062];
/** Where the raise of the big hairpin's spur starts (m along, `trenchFills`). */
const HAIRPIN_SPUR = 1998;
/** The hairpin's shale face from the closed side road's mouth to the bend above (Street View: 8-10 m). */
const HAIRPIN_FACE = 9.5;
/**
 * Its foot on the stage line ([m along, m past the verge]): behind the outer lane's kerb from the side road's mouth,
 * past the paver island (~2 040 m), then in to the lane's edge where the lane ends.
 */
const HAIRPIN_FOOT: [number, number][] = [
  [2014, 14.2],
  [2017, 13.4],
  [2020, 12.3],
  [2023, 11.4],
  [2026, 10.8],
  [2029, 9.8],
  [2032, 8.6],
  [2035, 6.4],
  [2039.7, 6.2],
  [2043.7, 5.8],
  [2047.8, 4.8],
  [2051.8, 3.8],
  [2055.9, 3.4],
  // (and out to the foot of the earth bank it ends in: a step back from it was a dark hollow)
  [2060, 3.2],
  [2068, 1.6],
];
/**
 * The rock faces of the road (m along, `road.rockCuts.stretches`; side +1 = left going up): the rock past the start
 * street, the big hairpin's cut through
 * the spur (both sides), and what the references show - the limestone below Vidikovec in three outcrops, not one wall.
 */
const ROCK_STRETCHES: NonNullable<RoadDef['rockCuts']>['stretches'] = [
  // (the references: a pale limestone cut with trees on top, dark broken ledges past the next bend, a near-vertical dark
  // crag at the edge line on the second right bend)
  { from: 1495, to: 1535, side: -1, look: 'limestone' },
  { from: 1685, to: 1720, side: -1, look: 'dark' },
  { from: 1752, to: 1792, side: -1, look: 'dark' },
  // (the big hairpin's cut: thin tilted grey shale streaked rust-brown and tan - the default schist look; only low
  // summer sun makes it read dark)
  { from: ROCK_CUT[0], to: ROCK_CUT[1] },
  ...[
    [2590, 2622],
    [2640, 2678],
    [2737, 2767],
  ].map(([from, to]) => ({
    from,
    to,
    side: 1 as const,
    look: 'limestone' as const,
  })),
  // (round the 3 040 m bend: a dark earth-and-rock cut under pines before it, a low limestone outcrop past it)
  { from: 2955, to: 3000, side: 1, look: 'dark' },
  { from: 3118, to: 3147, side: 1, look: 'limestone' },
  // (the shale only to 3 610 m: a stony earth bank from there)
  { from: 3555, to: 3612, side: 1, look: 'dark' },
  { from: 3835, to: 3885, side: 1 },
];
/** Guard rails stand on the 0.6 m verge (`road.shoulder`), not past it on the falling slope (posts hanging in the air). */
const RAIL_OFFSET = 0.4;

/** A galvanised guard rail on the verge from `from` to `to` m along (`more`: rusty, two-tier). */
const rail = (
  side: 'left' | 'right',
  from: number,
  to: number,
  more: Partial<BarrierRule> = {},
): BarrierRule => ({
  kind: 'guardrail',
  side,
  offset: RAIL_OFFSET,
  from,
  to,
  skipJunctions: 4,
  rusty: false,
  ...more,
});
/**
 * The rails the references show where the hairpin and derived rails miss or get them wrong (m along): two-tier
 * beams round the 1350 m hairpin, above it and on the bend after the Vidikovec, the long rusty run below the upper
 * hairpins. A hairpin rail they overlap gives way.
 */
const VIDEO_RAILS: BarrierRule[] = [
  rail('left', 780, 880),
  // (the 1 350 m hairpin: two-tier on its entry half, a gap where the beam was knocked down, a short piece on the exit)
  rail('right', 1322, 1352, { tiers: 2 }),
  rail('right', 1388, 1400),
  // (rusty single beams, galvanised two-tier only over the steepest drop)
  // (as on the real road: from opposite the limestone cut, two-tier between the two bends, rusty again to the
  // hikers' car park, its mouth (trail-lot.ts, ~1 822 m) left open; galvanised past the lot to the big hairpin)
  rail('left', 1520, 1668, { rusty: true }),
  rail('left', 1668, 1700, { tiers: 2 }),
  rail('left', 1700, 1820, { rusty: true }),
  rail('left', 1895, 1940),
  // (past the hairpin island's log fence and board, road-lines.ts: on the outside of the left bend only)
  rail('right', 2093, 2125),
  // (the references: two-tier from its first post, the lower beam stopping ~25 m before the end)
  rail('right', 3020, 3095, { tiers: 2 }),
  rail('right', 3095, 3122),
  // (on the verge's rim: the line through the bend before it runs close to the edge; one line from 3 400 to 3 840 m, so
  // no beam's end stands out where the single rail turns two-tier)
  // (the references: pale weathered zinc with rust streaks, a break at the bent end at ~3 460 m; single-height round the
  // start of the bend, two-tier from 3 715 m, a rusty tail past it)
  rail('right', 3400, 3458, { offset: 0.7 }),
  rail('right', 3463, 3715, { offset: 0.7 }),
  rail('right', 3715, 3805, { offset: 0.7, tiers: 2 }),
  rail('right', 3805, 3840, { offset: 0.7, rusty: true }),
  rail('right', 3890, 3940, { rusty: true }),
];
/** Where the start street's sidewalk ends (m along): before the bank past the garden wall rises over it. */
const START_WALK_TO = 105;
/**
 * The flush pale concrete strip along the asphalt edge (the references, m along): both sides from the start street to the big
 * hairpin (not over the crossroad, its own kerbs and paint, nor along the start street's sidewalks), wider
 * paved strips on the flat verge before the big hairpin and at the foot of its cut, the cut foot past the hairpin, the
 * inside of the 3 710 m bend, the valley side below the finish.
 */
const KERBS: BarrierRule[] = (
  [
    [108, WIDE_FROM, 'left'],
    [8, WIDE_FROM, 'right'],
    [WIDE_TO, 1998, 'left'],
    // (1998-2155: the outside of the big hairpin is paved on past the edge, the owner's drawing: the crescent's
    // asphalt and the lane round the exit leg, `694830761.9`)
    // (the lined ditches at 1688-1722 and 1772-1830 take the edge there, GUTTERS)
    [WIDE_TO, 1688, 'right'],
    [1722, 1772, 'right'],
    [1830, 1855, 'right'],
    [1855, 1895, 'right', 1.5],
    [1895, 2100, 'right'],
    [2155, 2200, 'left'],
    [3665, 3800, 'left'],
    [3970, 4080, 'right'],
    // (none along the finish lots, 4290-4400 right: their asphalt meets the road's edge)
  ] as const
).map(
  ([from, to, side, width]: readonly [
    number,
    number,
    'left' | 'right',
    number?,
  ]): BarrierRule => ({
    kind: 'edge',
    side,
    // (the strip starts at the asphalt edge)
    offset: width ?? 0.5,
    from,
    to,
    skipJunctions: 3,
    width,
  }),
);
/**
 * Lined ditches along the asphalt edge (the references, m along): concrete channels under the rock below the Vidikovec and
 * the bank past 3 250 m, a stone-pitched gutter on the uphill side before the finish. Their inner rim meets the road
 * edge, on level ground (terrain-gen `edgeVergeAt`), the bank's foot just past them.
 */
const GUTTERS: BarrierRule[] = (
  [
    [1688, 1722, 'right', false],
    [1772, 1830, 'right', false],
    [3250, 3350, 'left', false],
    [4100, 4150, 'left', true],
  ] as const
).map(([from, to, side, cobbles]) => ({
  kind: 'gutter',
  side,
  offset: 0.4,
  from,
  to,
  skipJunctions: 3,
  cobbles,
}));
const overlaps = (a: BarrierRule, b: BarrierRule) =>
  a.side === b.side && a.from! < b.to! && a.to! > b.from!;
/** No rail on the outside of the big hairpin past the side road's mouth: the island with its log fence (trail-lot.ts). */
const NO_RAIL: BarrierRule[] = [rail('left', 2005, 2050)];
/** The network map's big hairpin: the outer lane beside the stage road's left edge on the approach (its rail is the lane's). */
const HAIRPIN_LANE = rail('left', 1860, 2010);
/**
 * No derived rail (m along): the lay-by and the kerbed grass verge below the 1350 m hairpin, the island outside the big
 * hairpin, the log fence over the drop before the finish (road-lines.ts) and the Vidikovec approach (own runs).
 */
const NO_DROP_RAIL: NonNullable<DropRails['exclude']> = [
  // (the bend at the gate: a verge and a wall of bushes on its left, no rail)
  { from: 610, to: 668, side: 'left' },
  { from: 1085, to: 1320, side: 'right' },
  { from: 1352, to: 1388, side: 'right' },
  // (past the big hairpin: the island's fence, then a grass verge and thicket above the one rail)
  { from: 2030, to: 2093, side: 'right' },
  { from: 2125, to: 2210, side: 'right' },
  { from: 2005, to: 2050, side: 'left' },
  { from: 4040, to: 4290, side: 'right' },
  // the Vidikovec approach: its own rail runs and the gaps between them
  { from: 2440, to: 2856, side: 'right' },
];

/** Where the crowns close over the road (the references, m along): young broadleaf right at the verge, leaning out. */
const CLOSED: [number, number][] = [
  [780, 900],
  [1450, 1550],
  [3250, 3500],
  [4250, 4474],
];
/**
 * Where a wall of growth stands at the road's edge (as on the real road; m along, side +1 left / -1 right,
 * `back` = the verge, shoulder or fence in front of it, m past the road edge): brambles and scrub leafed to the ground,
 * hazel and young stems behind them, then trees leaning out over the road.
 */
const WALLS: [from: number, to: number, side: 1 | -1, back: number][] = [
  // the start street's straight: forest to the kerb on the right (a gap for the start line's crew), scrub behind the
  // wire fence on the left
  [218, 246, -1, 1],
  [288, 398, -1, 1],
  [215, 396, 1, 3],
  [492, 560, -1, 1],
  // the gate junction: bushes close the left of the bend, a shrub wall behind the gravel shoulder past the tower
  [620, 665, 1, 1.6],
  [668, 712, -1, 4.2],
  // the 1 350 m hairpin: a tree wall behind the verge and the rail on its outside, a closed corridor on its exit
  [1300, 1400, -1, 2.4],
  [1378, 1420, -1, 1.2],
  // 1.38-1.52 km: broadleaf behind the left verge, scrub down to the right kerb
  [1385, 1520, 1, 1.4],
  [1420, 1500, -1, 1],
  // 1.54-1.68 km and 1.8-1.89 km: scrub down to the right kerb between the cuts, tall pines and understorey before the
  // big hairpin (both videos)
  [1540, 1680, -1, 1.2],
  [1722, 1750, -1, 1.2],
  [1800, 1890, -1, 1.6],
  // past the big hairpin: closed wood on both sides, the thicket 2-3 m from the right edge (behind a grass strip)
  [2128, 2300, -1, 2.4],
  [2135, 2185, 1, 1.6],
  // the 3 040 m bend: oaks and thicket behind the level verge before it, trees right behind its rail, thicket past it
  [2955, 3020, -1, 3.6],
  [3040, 3122, -1, 1.2],
  [3145, 3185, 1, 1.2],
  // 3.4-3.56 km: crowns over the road, closed woodland on both sides, dense shrubs at the rail
  [3400, 3485, 1, 1.4],
  [3485, 3555, 1, 1.2],
  [3485, 3555, -1, 1.2],
  // the Vidikovec approach: forest on the steep bank to the left edge (not on the limestone outcrops), a tree wall
  // behind the rail runs and behind the grass shelf in their gaps
  [2420, 2588, 1, 1.4],
  [2622, 2640, 1, 1.4],
  [2678, 2735, 1, 1.4],
  [2768, 2810, 1, 1.4],
  [2520, 2575, -1, 1.2],
  [2575, 2680, -1, 3.6],
  [2680, 2715, -1, 1.2],
  [2715, 2755, -1, 3.6],
  [2775, 2796, -1, 1.2],
  // below the finish: the scrub bank on the left, woods behind the log fence, a forest wall on the left to the junction
  [4040, 4150, 1, 1.6],
  [4060, 4195, -1, 2.4],
  [4200, 4330, 1, 1.6],
];
function wallRules(): ScatterRule[] {
  const backs = [...new Set(WALLS.map((w) => w[3]))];
  return backs.flatMap((back) => {
    const along = WALLS.filter((w) => w[3] === back).map(
      ([from, to, side]): [number, number, 1 | -1] => [from, to, side],
    );
    return (
      [
        // asset, per 1000 m2, band past `back` (m), scale, lean
        // (the front row 0.8 m in: its sprays reach the kerb, not the lane)
        ['bramble_shrub', 85, [0.8, 2.4], [0.8, 1.25], false],
        ['thicket_shrub', 135, [1, 3.2], [0.9, 1.4], false],
        ['scrub_bush', 55, [0.8, 2.8], [0.8, 1.3], false],
        ['hazelnut_tree', 32, [1.8, 5.5], [0.85, 1.3], true],
        ['young_tree', 34, [1.8, 6], [0.8, 1.25], true],
        ['hornbeam_tree', 9, [2.5, 9], [0.45, 0.75], true],
        ['locust_tree', 5, [2.5, 9], [0.4, 0.65], true],
      ] as const
    ).map(([asset, density, band, scale, lean]): ScatterRule => ({
      asset,
      along,
      density,
      minRoadDist: back + band[0],
      maxRoadDist: back + band[1],
      maxSlope: 0.6,
      scale: [scale[0], scale[1]],
      tilt: 4,
      ...(lean
        ? { lean: { deg: [5, 11] as [number, number], within: 10 } }
        : {}),
      sink: 0.2,
    }));
  });
}
/** The stands the references show by the road (m along: `along`), on top of the woods of the land cover. */
const ROAD_STANDS: ScatterRule[] = [
  ...(
    [
      ['hornbeam_tree', 6, 1.6, [0.4, 0.7]],
      ['locust_tree', 3, 1.6, [0.35, 0.6]],
      ['young_tree', 4, 1.2, [0.7, 1.1]],
      ['thicket_shrub', 8, 1.1, [0.8, 1.2]],
    ] as const
  ).map(([asset, density, min, scale]): ScatterRule => ({
    asset,
    along: CLOSED,
    density,
    minRoadDist: min,
    maxRoadDist: 7,
    maxSlope: 0.5,
    scale: [scale[0], scale[1]],
    tilt: 3,
    lean: { deg: [6, 10], within: 8 },
    sink: 0.2,
  })),
  // scrub rooted on the steep dug banks and fill banks, to the kerb (the references; `earthCuts.cover`), young trees among
  // it: not on the rock below Vidikovec, the junctions and lots
  ...(
    [
      ['thicket_shrub', 80, [0.75, 1.15], 0.12, 1.2],
      ['young_tree', 8, [0.6, 0.95], undefined, 1.6],
    ] as const
  ).map(([asset, density, scale, minSlope, minRoadDist]): ScatterRule => ({
    asset,
    minSlope,
    minRoadDist,
    along: [
      [540, 650],
      [700, 1325],
      [1325, 1380, -1],
      [1380, 1980],
      [2130, 2580],
      [2745, 2840],
      // (not on the crushed-stone crescent inside the 3 040 m bend)
      [2930, 3015],
      [3015, 3080, -1],
      [3080, 4100],
    ],
    density,
    maxRoadDist: 5,
    maxSlope: 0.5,
    scale: [scale[0], scale[1]],
    tilt: 4,
    lean: { deg: [4, 9], within: 6 },
    sink: 0.25,
  })),
  ...wallRules(),
  // the logged clearing right of the road before the big hairpin: stumps and brash
  ...(
    [
      ['forest_stump', 14, true],
      ['forest_branches', 10, true],
      ['forest_log', 3, true],
    ] as const
  ).map(([asset, density, align]): ScatterRule => ({
    asset,
    along: [[1850, 1900]],
    density,
    minRoadDist: 2.5,
    maxRoadDist: 22,
    maxSlope: 0.5,
    scale: [0.8, 1.2],
    alignToGround: align,
    sink: 0.05,
  })),
  // black pines round the big hairpin; young pines among orange-leaved oak above it
  {
    asset: 'black_pine',
    along: [[1900, 2120]],
    density: 5,
    minRoadDist: 3,
    maxRoadDist: 30,
    maxSlope: 0.6,
    scale: [0.75, 1.1],
    tilt: 2,
    sink: 0.3,
  },
  {
    asset: 'black_pine',
    along: [[2300, 2450]],
    density: 9,
    minRoadDist: 2.5,
    maxRoadDist: 25,
    maxSlope: 0.6,
    scale: [0.3, 0.55],
    tilt: 3,
    sink: 0.2,
  },
  {
    asset: 'oak_tree',
    along: [[2300, 2450]],
    density: 5,
    minRoadDist: 3,
    maxRoadDist: 25,
    maxSlope: 0.6,
    scale: [0.4, 0.7],
    tilt: 3,
    lean: { deg: [3, 6], within: 10 },
    sink: 0.2,
  },
  // yellow scrub outside the 3 040 m bend
  {
    asset: 'scrub_bush',
    along: [[3010, 3075]],
    density: 30,
    minRoadDist: 1.4,
    maxRoadDist: 12,
    maxSlope: 0.5,
    scale: [0.8, 1.3],
    sink: 0.1,
  },
  // the dark tall pine stand from ~4 230 m to the top, big park trees on the level ground at the finish junction
  {
    asset: 'tall_black_pine',
    along: [[4230, 4474]],
    density: 6,
    minRoadDist: 3,
    maxRoadDist: 40,
    maxSlope: 0.8,
    scale: [0.8, 1.1],
    tilt: 2,
    sink: 0.3,
  },
  {
    asset: 'pale_tree',
    along: [[4290, 4400]],
    density: 1.5,
    minRoadDist: 5,
    maxRoadDist: 30,
    maxSlope: 0.1,
    scale: [0.9, 1.25],
    sink: 0.2,
  },
];

/** Covers where dry grass grows (detail layer). */
const DRY = ['grass', 'shrub', 'bare', 'crop', 'urban'];

/** The Millennium Cross on Krstovar (OSM way 229939246) and the antenna mast 270 m east of it (way 1178638147). */
const CROSS = { x: -700, z: 796 };
const MAST = { x: -433, z: 741 };

/**
 * The cable car (OSM way 172141444): lower station at Sredno Vodno -> upper station beside the cross. OSM draws the line
 * with a node at every tower (three of them are tagged pylons), so the pylons stand on its vertices; the ropes and the
 * cabins running round the loop follow from them (world/aerialway.ts).
 */
const CABLE_CAR = [
  LOWER_NODE.x,
  LOWER_NODE.z,
  ...[334, -403, 227, -284, 29, -64, -79, 58, -178, 164, -325, 338, -559, 597],
  ...[-599, 645, -684, 741],
];

/**
 * Woods in bands from the road edge: a closed canopy at the verge, thinner across the slope where the crowns are still
 * drawn as sprites (the costly part of a tree; the road side within ~100 m is most of it), the full forest behind (trees
 * past 250 m are only impostors). The aerial photos show the north face's woods closed (85-95 % under crowns): the
 * densities below close them. [from, to, share of the density] (m).
 */
const WOOD_BANDS: [number, number | undefined, number][] = [
  [0, 40, 2],
  [40, 100, 1.6],
  [100, 245, 1.3],
  [245, undefined, 1.6],
];

/** Every wood cover (the bake's leaf type split, scripts/realmap/leaf_type.py): pine stands, mixed, oak coppice. */
const WOODS = ['pine', 'mixed', 'oakwood'];
/** What creeps over the verge past the start streets: one pattern of patches (`mask.group`) for all of it. */
const CREEPING = (
  [
    ...greenInSpring({
      asset: 'grass_tuft',
      density: 3600,
      minRoadDist: 0.05,
      maxRoadDist: 1.3,
      mask: { scale: 3.2, threshold: -0.14, group: 6 },
      scale: [0.22, 0.5],
      tint: [0.8, 0.8, 0.62],
    }),
    {
      asset: 'grass_tuft',
      density: 700,
      minRoadDist: 0.5,
      maxRoadDist: 1.9,
      mask: { scale: 3.2, threshold: -0.02, group: 6 },
      scale: [0.4, 0.85],
      tint: [0.86, 0.84, 0.66],
    },
    {
      asset: 'dry_grass',
      density: 450,
      minRoadDist: 0.35,
      maxRoadDist: 1.9,
      mask: { scale: 3.2, threshold: 0.02, group: 6 },
      scale: [0.3, 0.7],
      tint: [0.68, 0.64, 0.56],
    },
  ] as ScatterRule[]
).map((r): ScatterRule => ({
  ...r,
  cover: [...WOODS, ...DRY, 'trees'],
  detail: true,
  // (over the outer part of the 0.6 m shoulder too)
  roadGap: -0.25,
  along: [[WIDE_TO, ROAD_LENGTH]],
}));

/**
 * The woods follow the real canopy (scripts/realmap/canopy.py): full density where it is closed (85 %), none in the
 * gaps (under 1/8); trees sized by the stand height against each cover's median stand (m), so the gully stands grow
 * tall and the ridge coppice low while the mean size stays.
 */
const STAND: Record<string, number> = { pine: 15, mixed: 14, oakwood: 12 };
const canopyOf = (cover: string): ScatterRule['canopy'] => ({
  full: 0.85,
  min: 0.125,
  height: STAND[cover],
});

/** The gaps of the woods: full where the canopy share is under 1/8, none from a half up. */
const GAPS: ScatterRule['canopy'] = { full: 0.5, min: 0.125, open: true };

/** A wood rule split into the road-distance bands (WOOD_BANDS), thinned by the real canopy of its cover. */
function banded(
  cover: [string],
  rule: Omit<ScatterRule, 'cover' | 'maxRoadDist'>,
): ScatterRule[] {
  return WOOD_BANDS.map(([from, to, share]) => ({
    ...rule,
    cover,
    canopy: canopyOf(cover[0]),
    density: rule.density * share,
    minRoadDist: Math.max(rule.minRoadDist ?? 0, from),
    maxRoadDist: to,
  }));
}

/** The understorey (middle layer, thickets) grows within this distance of the road (m): behind it only the canopy shows. */
const UNDER = 120;
/** The pine blocks of the mixed stands (`mask.group` 1): pines where the field is high, broadleaf (`invert`) between. */
const PINE_BLOCKS = { scale: 55, threshold: 0, group: 1 };
/** Thicket clumps under the woods (one field for every shrub kind: a clump mixes them). */
const THICKETS = { scale: 20, threshold: -0.05, group: 4 };
/** Shrub clumps along the verge. */
const VERGE_CLUMPS = { scale: 24, threshold: -0.1, group: 5 };
/** Planting rows of the regrowth on a logged slope: ~3 m apart on its ~20 deg, 1.2 m wide, wavering. */
const REGROWTH_ROWS = { period: 1.1, width: 0.4, jitter: 0.5 };

// ---- Ground layer and rock bands (used by `landcover.needles` and the end of `scatter`) ----
/** Pine-needle carpet: the whole floor of the black pine stands, patches of it in the mixed stands. */
const NEEDLE_FLOOR = { pine: 1, mixed: 0.5 };
/** Ferns in the shade of the oak / hornbeam coppice and the mixed stands; rock bands on the steep spurs. */
const GROUND_LAYER: ScatterRule[] = [
  // Ferns in drifts under closed crowns: unfurling in spring, full in summer, dead rust-brown bracken in autumn.
  ...(
    [
      ['fern', ['spring'], [0.55, 0.8]],
      ['fern', ['summer'], [0.8, 1.15]],
      ['fern_autumn', ['autumn'], [0.8, 1.1]],
    ] as const
  ).map(([asset, season, scale]): ScatterRule => ({
    asset,
    season: [...season],
    cover: ['oakwood', 'mixed', 'trees'],
    canopy: { full: 0.75, min: 0.35 },
    density: 40,
    detail: true,
    mask: { scale: 28, threshold: 0.15 },
    minRoadDist: 1.5,
    maxSlope: 0.4,
    scale: [scale[0], scale[1]],
    sink: 0.05,
  })),
  // Schist breaking through the wooded hillside where it steepens past ~27 deg (the spurs of 650-850 m, 1 300-1 400 m
  // and 2 550-2 750 m): short bands of rock faces along the contour, faces down the slope, backs in the hill. Past the
  // road's cut faces and fill banks (steeper than any natural slope here: `maxSlope`).
  {
    asset: 'rock_outcrop',
    cover: [...WOODS, 'shrub', 'bare', 'grass'],
    density: 2.5,
    minRoadDist: 9,
    minSlope: 0.095,
    maxSlope: 0.17,
    mask: { scale: 45, threshold: 0 },
    scale: [1.2, 1.7],
    sink: 0.4,
    outcrop: { pieces: [3, 6], lean: 0.5 },
  },
];

const props: PropPlacement[] = [
  // The cross faces the city: its arm runs north-west / south-east, square to the view from the stage.
  { asset: 'millennium_cross', x: CROSS.x, z: CROSS.z, rotY: -45 },
  { asset: 'antenna_mast', x: MAST.x, z: MAST.z },
];

/**
 * Vodno by the v1 road rules: the stage road from the route with its profile, cuts and fills, every street a baked path.
 * `vodnoMap` below moves its roads onto the road network; the survey of its stage road (`spot-heights.json`, every
 * 10 m) is this map's (`vodno-survey` test).
 */
export const vodnoBase: MapDef = {
  ...info,
  // (on the route's own line: the info's stages are the network map's, ./hairpin-shift.ts)
  stages: vodnoStages,
  country: 'mk',
  buildings: startBuildings(buildingsFromData(data.buildings)),
  horizon: horizon as HorizonDef,
  skyline: SKYLINE,
  terrain: {
    baseHeight: 0,
    heightmap: { ...(data.heightmap as HeightmapDef), offset: BASE_HEIGHT },
    // ~30 m elevation data: add the small undulations it can't see.
    layers: [
      { scale: 60, amplitude: 0.9, octaves: 2 },
      { scale: 14, amplitude: 0.2, octaves: 2 },
    ],
    edgeRise: 0,
    rockSlope: [0.65, 1.0],
    // Bare schist and its scree where the hillside steepens past ~25-30 deg (the elevation data tops out at ~30 deg
    // near the road: the spurs of 650-850 m, 1 300-1 400 m and 2 550-2 750 m).
    talus: { slope: [0.09, 0.13], reach: 12 },
    // Chips fallen off the rock faces, in patches along their foot; hollows and bank feet a shade darker.
    // (the chips weather brown like the faces above them)
    rubble: { at: 'rockCuts', cover: 0.7, tint: '#d9b89a' },
    bankShade: 0.6,
    flatAreas: VODNO_FLATS,
    pads: [
      ...LOT_PADS,
      ...BLOCK_PADS,
      YARD_PAD,
      CROSSROAD_BANK,
      GATE_PAD,
      HOTEL_PAD,
      BUILDING_PAD,
      // (before the start lot, the courts and the hall: theirs hold where they meet)
      ...START_LOTS_PADS,
      START_LOT_PAD,
      ...COURT_PADS,
      ...HUT_PADS,
      FINISH_CORNER_PAD,
      ...PARK_HOUSE_PADS,
      ...PICNIC_PADS,
      HALL_PAD,
    ],
    lawns: [...LAWNS, FINISH_CORNER_LAWN, HUT_LAWN],
    dryGround: START_DRY,
    meshSink: LOT_MESH_SINK,
  },
  landcover: {
    ...(data.landcover as Omit<LandcoverDef, 'splat' | 'fields'>),
    canopy: {
      cover: canopy.cover as RasterDef,
      height: canopy.height as RasterDef,
    },
    needles: NEEDLE_FLOOR,
    // [grass, dirt, rock, gravel]
    splat: {
      grass: [0.78, 0.16, 0.06, 0],
      shrub: [0.62, 0.22, 0.16, 0],
      trees: [0.6, 0.35, 0.05, 0],
      // Pine plantation floor: needles and bare earth.
      pine: [0.38, 0.6, 0.02, 0],
      beech: [0.25, 0.73, 0.02, 0],
      // Oak / hornbeam coppice floor: leaf litter with grass and moss in the gaps (the owner's photos: green under the trees).
      oakwood: [0.5, 0.46, 0.04, 0],
      mixed: [0.45, 0.52, 0.03, 0],
      pasture: [0.62, 0.1, 0.28, 0],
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
  // Appended last: the baked paths keep their index.
  paths: [
    ...startStreets(countryRoad(dropLotAisles(data.paths as PathDef[]))),
    TRAIL_PATH,
  ],
  // The side roads are streets and forest tracks: tracks are gravel ribbons (objects), streets city asphalt.
  trackRibbons: true,
  // Tracks over steep pine woods: a longer height window than the default track (25 m) keeps them smooth.
  pathProfiles: {
    track: [70, 0.2],
    unclassified: [70, 0.12],
    // Streets on a 20-30 % hillside: a longer height window and room for the grade keep them smooth.
    residential: [60, 0.16],
    living_street: [45, 0.16],
    service: [40, 0.18],
    // Footpaths (bake `osm.footpaths`) follow the land: no trench through a lot or across the hillside.
    path: [6, 1.5],
    footway: [6, 1.5],
  },
  // Culverts where the elevation data says water crosses the road (scripts/realmap/culverts.py; OSM has none here),
  // kept only where the owner confirmed one on the ground (1.7 and 3.3 km).
  culverts: culverts as CulvertsDef,
  pylons: data.pylons as [number, number][],
  powerLines: data.powerLines as number[][],
  aerialways: [
    {
      name: 'Millennium Cross cable car',
      line: CABLE_CAR,
      pylonsAtVertices: true,
    },
  ],
  // Kerbs, sidewalks and lamps on the streets round the stage road (the Vodno neighbourhood at the start).
  cityStreets: {
    reach: 320,
    // the suburb only: the closed side road at the 2 000 m hairpin is a bare hill road
    until: 1300,
    sidewalk: 1.4,
    lampEvery: 38,
    // the side streets in the stage road's own asphalt
    asphalt: 'road_tarmac_plain_kerbed',
    links: START_SIDEWALKS,
  },
  road: {
    // (its own tiles and wear from scans, engine/paving.ts)
    paving: 'vodno',
    // Salvador Aljende street at the start, then the narrow hillside road, then the R2138 regional road.
    width: 6,
    shoulder: 0.6,
    ditch: 0.3,
    crown: 0.04,
    // (the old road is darker than the country-road tile, as on the real road)
    tone: 0.72,
    // (no baked tree-shadow blotches on the tarmac past the sun's shadow maps)
    noCanopyShade: true,
    // (fallen leaves: few in the swept streets of the start, more as the road climbs into the oak woods)
    roadLitter: { amount: 0.4, climb: { rise: [40, 250], amount: 2.5 } },
    smoothing: 40,
    // The real road is graded (average 5.4 %, short ramps in the hairpins); the ~30 m elevation data on 30 % slopes
    // asks for 25 % in places (an OSM line a few metres off on a steep slope reads metres of height): cap it, the road
    // is cut / filled into the mountainside like the built one.
    maxGrade: 0.11,
    // ... and it only climbs: from the first crossroad to the top the line never falls and is never dead level (the
    // references; the elevation data still reads dips at the bends), with slow grade changes. At 800 m (a railed drop
    // on the left) and below the finish (the drop on the right, a log fence) the data's line lies a few metres low.
    climb: {
      from: WIDE_TO,
      to: ROAD_LENGTH,
      minGrade: 0.015,
      maxGrade: 0.1,
      window: 120,
      lift: [
        [700, 0],
        [800, 2.5],
        [900, 0],
        [3950, 0],
        [4220, 3.5],
        [4474, 3],
      ],
    },
    // The concrete retaining wall on the right of the first crossroad (./crossroad.ts): the only sheer cut of the road.
    cutWalls: {
      minHeight: 1,
      offset: 0.9,
      concreteFrom: 0,
      range: WALL_RANGE,
      solid: true,
      // (the references: an old wall in cast panels, streaked and damp at its foot, nothing on top)
      weathered: true,
      fence: false,
    },
    // Rock faces where the land stands 3 m above the road, only on the stretches the owner's photos and the references
    // show (elsewhere the bank is an earth cut, below): the layered shale of the big hairpin, grey bedrock and dark rock
    // on the right at 1.7 km, the pale limestone outcrops on the left below Vidikovec, the dark shale round the 3.6 km
    // bend, a rocky bank at 3.85 km. At Vidikovec the uphill bank is held by a low dark stone wall the whole length
    // of the lot.
    rockCuts: {
      // (only on the listed stretches: low enough that the shallow one at 1 770 m keeps its face with the foot close in)
      minRise: 2.5,
      slope: 1.3,
      // (the face rises just past the kerb strip, as in the references: no gravel shelf at its foot)
      foot: 0.6,
      maxFace: 7,
      stretches: ROCK_STRETCHES,
      walls: [VIDIKOVEC_WALL],
    },
    // Leaf litter swept to the edge under the woods (the references)
    litter: 0.8,
    // Everywhere else the uphill bank is a dug earth face (the references): its foot just past the verge, 45-60 deg up to
    // ~3.5 m, scrub and litter on it, trees on its rim (not the wide grassy ramp of the default blend). Not in the
    // start streets (their walls and gardens).
    earthCuts: {
      minRise: 1,
      slope: 1.1,
      foot: 0.8,
      maxFace: 3.5,
      // (none on the flat verge with the paved strip before the big hairpin)
      exclude: [
        [0, WIDE_TO, 1],
        [0, 158, -1],
        [218, WIDE_TO, -1],
        [1850, 1900, -1],
      ],
      // The references: the dug banks are hidden by scrub to the kerb, with litter and thin grass between the stems; the
      // low bank before the finish is grassed.
      cover: 'scrub',
      covers: [
        // the bare dug face on the outside of the start street's left bend
        { from: 158, to: 218, side: -1, cover: 'bare' },
        // (the steep grass and moss bank inside the 3 710 m bend)
        { from: 3665, to: 3800, side: 1, cover: 'grass' },
      ],
    },
    // Grass and moss under the rails, earth and dead leaves on the uphill side, where the upper road has no gravel verge.
    softVerges: [
      { from: 2955, to: 3104, side: -1, cover: 'grass' },
      { from: 3380, to: 3845, side: -1, cover: 'grass' },
      { from: 3380, to: 3665, side: 1, cover: 'litter' },
      // (the flat grass shelf in the gaps of the Vidikovec approach's rail, grass under its runs)
      { from: 2478, to: 2755, side: -1, cover: 'grass' },
      { from: 2775, to: 2834, side: -1, cover: 'grass' },
      { from: 2420, to: 2810, side: 1, cover: 'litter' },
      // (a green grass strip in front of the thicket past the big hairpin: the autumn video)
      { from: 2130, to: 2200, side: -1, cover: 'grass' },
    ],
    // White limestone gravel on the valley side's verge where the references show it, and inside the 3 040 m bend.
    gravelVerges: [
      { from: 2200, to: 2450, side: -1, width: 1.6 },
      // (white chippings only on the short lay-by before the lot's rail: a grass shelf in the other gaps, softVerges)
      { from: 2755, to: 2775, side: -1, width: 3 },
      { from: 3840, to: 3880, side: -1, width: 1.6 },
      // the island inside the 1 350 m hairpin, the strip in front of the log fence past the big hairpin's pavilion
      { from: 1335, to: 1372, side: 1, width: 2 },
      // the gate junction: the bleached gravel lot before the tower, the flat shoulder past it; a metre
      // of gravel in front of the rail and the bank round the 1 350 m hairpin's outside
      { from: 606, to: 660, side: -1, width: 8 },
      { from: 666, to: 712, side: -1, width: 4 },
      { from: 1322, to: 1420, side: -1, width: 1.2 },
      // (and all round the big hairpin's loop from ~1 900 m: kerb, white-grey gravel, then the log fence - Street View)
      { from: 1900, to: 2087, side: -1, width: 1.4 },
      // (white limestone chippings on the lay-by past the 3 040 m bend's rail)
      { from: 3105, to: 3140, side: -1, width: 4.5 },
      // the gravel strip between the road and the stone gutter before the finish
      { from: 4100, to: 4150, side: 1, width: 1.5 },
      // ... and under the log fence over the drop
      { from: 4060, to: 4198, side: -1, width: 1 },
      // the start street's open verge by the parking yard and in front of the fences and walls past it
      { from: 110, to: 226, side: 1, width: 2.4 },
    ],
    // ... and its spoil tipped over the valley side: a straight bank of rock and earth from the verge's rim.
    fills: { minDrop: 1.5, slope: 0.8 },
    // The big hairpin (2 000 m): the road is blasted through a spur the 30 m elevation data smooths to ~2 m - a 6-8 m
    // shale face round the outside of the bend and along the leg above it (the owner's photos).
    trenchFills: [
      { from: HAIRPIN_SPUR, to: 2105, halfWidth: 15, depth: [8, 6], side: 1 },
      // ... the dug bank on the outside of the start street's left bend (the references: 3-5 m of bare pebbly earth; the
      // data reads ~1 m) ...
      { from: 162, to: 212, halfWidth: 8, depth: [4, 3.5], side: -1 },
      // ... the limestone cut at 1.5 km and the dark crag at 1.77 km (4-5 m and 7-8 m in the references) ...
      { from: 1497, to: 1533, halfWidth: 8, depth: [4.5, 4], side: -1 },
      { from: 1755, to: 1790, halfWidth: 9, depth: [7, 6.5], side: -1 },
      // ... the middle limestone outcrop below Vidikovec (the data reads 3 m there) ...
      { from: 2645, to: 2672, halfWidth: 8, depth: [5, 5], side: 1 },
      // ... the cut and the outcrop round the 3 040 m bend (3-4 m and 2-3 m) ...
      { from: 2957, to: 2998, halfWidth: 8, depth: [3.8, 3.4], side: 1 },
      { from: 3120, to: 3145, halfWidth: 7, depth: [3, 2.6], side: 1 },
      // ... the 3-4 m bank right behind the kerb inside the 3 710 m bend ...
      { from: 3670, to: 3796, halfWidth: 8, depth: [3.6, 3.2], side: 1 },
      // ... the steep scrub bank on the left below the finish (3-5 m, 1.5 m from the edge) ...
      { from: 4044, to: 4148, halfWidth: 8, depth: [4, 3.5], side: 1 },
      // ... and the rocky bank at 3.85 km (the references: 3-4 m of rock and ivy on the left; the data reads ~2 m)
      { from: 3840, to: 3880, halfWidth: 10, depth: [6, 5.5], side: 1 },
    ],
    surface: 'tarmac',
    // Old tarmac with white edge and centre lines, the re-laid upper road in fresh asphalt (./surface.ts); at the first
    // crossroad every line is paint (`markings`), and the big repairs of the old road are laid as patches.
    texture: 'road_tarmac_lines',
    sections: SURFACE_SECTIONS,
    markings: [...MARKINGS, ...CROSSROAD_PAINT, ...PATCHES, ...JUNCTION_PAINT],
    points: routePoints(
      data.route,
      (along) => (along < START + 500 ? 6.4 : 5.8) + laneExtra(along),
      laneShift,
    ),
  },
  // Nothing grows south of the ridge (the cross stands at z 796): no stage camera sees the far side of Vodno, 1.1 km and more from the
  // road, past the forest distance and behind the mountain.
  scatterBounds: { maxZ: 900 },
  // The lower road runs through open ground: grass and bushes to the verge, the forest standing 8 m and more back (the pines
  // come to the edge further up).
  // (Not 760-900 m: the woods close over the road there, `ROAD_STANDS`.)
  treeSetback: [
    // (the crossroad and its wall; the start street's straight is a wall of growth: WALLS)
    { from: 398, to: 492, dist: 8, fade: 12 },
    { from: 560, to: 620, dist: 8, fade: 20 },
    { from: 712, to: 760, dist: 8, fade: 30 },
    { from: 900, to: 1150, dist: 8, fade: 40 },
    // (the 1 350 m hairpin's inside island: a treeless grass apron, the woods 4-6 m back)
    { from: 1328, to: 1378, dist: 5, fade: 8 },
  ],
  // The loop inside the big hairpin (the aerial, Street View): grass with one sapling at its tip and the pavilion
  // (landmarks/trail-lot.ts); the scrub between the two legs starts behind them.
  openGround: [
    [
      ...[2110, -95, 2112, -88, 2118.4, -78.9, 2126.1, -69, 2132.1, -62.5],
      ...[2138.3, -62.5, 2143.5, -66, 2147, -71, 2146.5, -79.5, 2137, -80.5],
      ...[2128, -89.5, 2119, -92.5],
    ],
  ],
  // Elsewhere the woods come to the verge; no low limb hangs over the road.
  treeCrownClear: 1.5,
  // Every crown of the canopy height model outside the woods (gardens, hedgerows, field and edge trees) and the lone
  // ones in them (clearings, edges), where it stands (scripts/realmap/canopy.py); the species from the cover there.
  realTrees: {
    trees: canopy.trees,
    assets: {
      urban: [
        ...['fruit_tree', 'fruit_tree', 'fruit_tree', 'locust_tree'],
        ...['locust_tree', 'walnut_tree', 'pale_tree', 'cypress_tree'],
      ],
      grass: ['oak_tree', 'oak_tree', 'locust_tree'],
      shrub: ['oak_tree', 'oak_tree', 'locust_tree'],
      bare: ['oak_tree', 'locust_tree'],
      pasture: ['oak_tree', 'locust_tree'],
      crop: ['locust_tree', 'walnut_tree', 'oak_tree', 'fruit_tree'],
      industrial: ['locust_tree', 'pale_tree'],
      cemetery: ['cypress_tree'],
      trees: ['oak_tree', 'locust_tree', 'hornbeam_tree'],
      pine: ['plantation_pine', 'black_pine'],
      mixed: ['black_pine', 'oak_tree', 'hornbeam_tree'],
      oakwood: ['oak_tree', 'oak_tree', 'hornbeam_tree'],
    },
    minRoadDist: 3.5,
    minPathDist: 2,
    scale: [0.45, 1.5],
    tilt: 3,
    sink: 0.15,
    // Real crowns by the road lean out over it a little.
    lean: { deg: [2, 5], within: 12 },
  },
  // A dry hill in July: low straw in bunches on stony ground, a little green left in it, thin under the oaks and pines.
  grassCover: {
    density: 1.1,
    bald: 0.4,
    cards: {},
    mown: 1.5,
    turf: { height: 0.13, cover: 0.85, tufts: 0.5, shade: 0.6 },
    mix: {
      forbs: 0.1,
      flowers: 0.1,
      spikes: 0.15,
      uneven: 0.7,
      fine: 0.98,
      straw: 0.65,
    },
  },
  scatter: [
    ...ROAD_STANDS,
    // The woods of the north face (leaf type from winter / summer satellite scenes, scripts/realmap/leaf_type.py): low
    // downy / Turkey oak and oriental hornbeam coppice (the natural forest), black pine plantations from the 1950s in
    // blocks and terrace strips across the slope, mixed stands between. The road verges are mostly broadleaf.
    //
    // Layered stands (the owner's photos ref-07 / ref-13 / ref-14): tall black pines over a 4-10 m broadleaf layer
    // (hornbeam, oak, locust, saplings) over a shrub thicket, every age in one stand. The understorey stays within
    // UNDER m of the road (behind it only the canopy shows).
    //
    // Pine stands: the 1950s black pine plantations, 15 m typical, 20 m in the gullies (the canopy model's stand height).
    ...banded(['pine'], {
      asset: 'tall_black_pine',
      density: 2.5,
      minRoadDist: 3,
      maxSlope: 0.8,
      scale: [0.65, 0.9],
      tilt: 2,
      lean: { deg: [1, 3], within: 12 },
      sink: 0.3,
    }),
    ...banded(['pine'], {
      asset: 'black_pine',
      density: 5,
      minRoadDist: 3.5,
      maxSlope: 0.8,
      scale: [1.05, 1.45],
      tilt: 2,
      lean: { deg: [1, 3], within: 12 },
      sink: 0.3,
    }),
    ...banded(['pine'], {
      asset: 'plantation_pine',
      density: 3,
      minRoadDist: 3.5,
      maxSlope: 0.8,
      scale: [0.85, 1.2],
      tilt: 2,
      sink: 0.3,
    }),
    // Mixed stands: the pines in tight blocks and strips with hard edges (the satellite: dark pine blocks in grey-brown
    // broadleaf), oak / hornbeam coppice between them, on one shared block field.
    ...banded(['mixed'], {
      asset: 'tall_black_pine',
      density: 4,
      minRoadDist: 3,
      maxSlope: 0.8,
      mask: PINE_BLOCKS,
      scale: [0.62, 0.85],
      tilt: 2,
      lean: { deg: [1, 3], within: 12 },
      sink: 0.3,
    }),
    ...banded(['mixed'], {
      asset: 'black_pine',
      density: 8,
      minRoadDist: 3.5,
      maxSlope: 0.8,
      mask: PINE_BLOCKS,
      scale: [1.05, 1.45],
      tilt: 2,
      sink: 0.3,
    }),
    ...banded(['mixed'], {
      asset: 'plantation_pine',
      density: 4,
      minRoadDist: 3.5,
      maxSlope: 0.8,
      mask: PINE_BLOCKS,
      scale: [0.85, 1.2],
      tilt: 2,
      sink: 0.3,
    }),
    ...banded(['mixed'], {
      asset: 'oak_tree',
      density: 7,
      minRoadDist: 3.5,
      maxSlope: 0.75,
      mask: { ...PINE_BLOCKS, invert: true },
      scale: [0.7, 1.25],
      tilt: 4,
      lean: { deg: [2, 5], within: 12 },
      sink: 0.25,
    }),
    ...banded(['mixed'], {
      asset: 'hornbeam_tree',
      density: 3,
      minRoadDist: 3,
      maxSlope: 0.8,
      mask: { ...PINE_BLOCKS, invert: true },
      scale: [0.8, 1.3],
      tilt: 5,
      lean: { deg: [2, 5], within: 12 },
      sink: 0.2,
    }),
    // Oak coppice (downy / Turkey oak) with oriental hornbeam, crowns 6-12 m that touch (the aerial photos: a closed
    // canopy); planted black pines in small tight groups.
    ...banded(['oakwood'], {
      asset: 'hornbeam_tree',
      density: 4,
      minRoadDist: 3,
      maxSlope: 0.8,
      scale: [0.8, 1.3],
      tilt: 5,
      lean: { deg: [2, 5], within: 12 },
      sink: 0.2,
    }),
    ...banded(['oakwood'], {
      asset: 'oak_tree',
      density: 7.5,
      minRoadDist: 3.5,
      maxSlope: 0.75,
      scale: [0.7, 1.25],
      tilt: 4,
      lean: { deg: [2, 5], within: 12 },
      sink: 0.25,
    }),
    {
      asset: 'oak_tree',
      cover: ['pine', 'trees'],
      canopy: canopyOf('oakwood'),
      density: 1.5,
      minRoadDist: 3.5,
      maxSlope: 0.75,
      mask: { scale: 150, threshold: 0.1 },
      scale: [0.65, 1.15],
      tilt: 4,
      sink: 0.25,
    },
    {
      asset: 'black_pine',
      cover: ['oakwood'],
      canopy: canopyOf('oakwood'),
      density: 4,
      minRoadDist: 4,
      maxSlope: 0.8,
      mask: { scale: 40, threshold: 0.45, group: 2 },
      scale: [0.8, 1.2],
      tilt: 2,
      sink: 0.3,
    },
    // The broadleaf middle layer, 4-10 m: hornbeam, oak and locust poles and saplings under the pines and the coppice.
    ...(
      [
        ['hornbeam_tree', ['pine', 'mixed'], 4.5, [0.5, 0.85]],
        ['oak_tree', ['pine'], 1.5, [0.35, 0.6]],
        ['locust_tree', ['pine', 'mixed', 'oakwood'], 1, [0.35, 0.65]],
        ['young_tree', WOODS, 2.5, [0.7, 1.2]],
      ] as const
    ).map(([asset, cover, density, scale]): ScatterRule => ({
      asset,
      cover: [...cover],
      canopy: canopyOf(cover[0]),
      density,
      minRoadDist: 3,
      maxRoadDist: UNDER,
      maxSlope: 0.8,
      scale: [scale[0], scale[1]],
      tilt: 5,
      lean: { deg: [2, 5], within: 12 },
      sink: 0.2,
    })),
    // The forest edge along the road: young broadleaf in the light of the verge, leafy to the ground and leaning out
    // over the road (the real crowns overhang 28 % of the wooded road; `treeCrownClear` keeps the low limbs off it).
    ...(
      [
        ['hornbeam_tree', 3.5, [0.38, 0.65]],
        ['locust_tree', 2, [0.3, 0.55]],
        ['young_tree', 2.5, [0.7, 1.1]],
      ] as const
    ).map(([asset, density, scale]): ScatterRule => ({
      asset,
      cover: WOODS,
      density,
      minRoadDist: 1.8,
      maxRoadDist: 12,
      maxSlope: 0.5,
      scale: [scale[0], scale[1]],
      tilt: 3,
      lean: { deg: [3, 6], within: 12 },
      sink: 0.2,
    })),
    // Undergrowth: thickets in merged clumps (thicket, hazel, bramble on one clump field), denser under the broadleaf;
    // the shrubs keep a few metres off the road (the verge belt below has its own).
    ...(
      [
        ['thicket_shrub', ['trees', 'oakwood'], 7, [0.8, 1.25]],
        ['thicket_shrub', ['pine', 'mixed'], 6, [0.8, 1.25]],
        ['hazelnut_tree', [...WOODS, 'trees'], 2, [0.8, 1.2]],
      ] as const
    ).map(([asset, cover, density, scale]): ScatterRule => ({
      asset,
      cover: [...cover],
      density,
      minRoadDist: 4,
      maxRoadDist: UNDER,
      maxSlope: 0.85,
      mask: THICKETS,
      scale: [scale[0], scale[1]],
      tilt: 3,
      sink: 0.15,
    })),
    {
      asset: 'bramble_shrub',
      cover: [...WOODS, 'trees', 'shrub'],
      density: 3,
      minRoadDist: 4,
      maxSlope: 0.8,
      mask: { ...THICKETS, threshold: -0.3 },
      scale: [0.8, 1.3],
      tilt: 3,
      sink: 0.1,
    },
    {
      asset: 'juniper',
      cover: ['trees', 'oakwood', 'shrub'],
      density: 2,
      minRoadDist: 4,
      maxSlope: 0.8,
      scale: [0.7, 1.2],
      tilt: 3,
      sink: 0.1,
    },
    // The gaps in the woods (the canopy model sees nothing under 3 m there: clearings, the logged slope round the big
    // hairpin): a logged slope regrows in rows along the contour (the owner's photos): young black
    // pines and bushes in planting lines with grass between, hazel / sapling clumps, the odd older pine left standing.
    {
      asset: 'black_pine',
      cover: WOODS,
      canopy: GAPS,
      density: 9,
      minRoadDist: 3,
      maxSlope: 0.8,
      contour: REGROWTH_ROWS,
      scale: [0.24, 0.45],
      tilt: 3,
      sink: 0.1,
    },
    {
      asset: 'scrub_bush',
      cover: WOODS,
      canopy: GAPS,
      density: 16,
      minRoadDist: 2.5,
      maxSlope: 0.85,
      contour: REGROWTH_ROWS,
      scale: [0.8, 1.4],
      sink: 0.15,
    },
    {
      asset: 'young_tree',
      cover: WOODS,
      canopy: GAPS,
      density: 3,
      minRoadDist: 4,
      maxSlope: 0.8,
      mask: { scale: 30, threshold: 0.1, group: 3 },
      scale: [0.8, 1.3],
      tilt: 3,
      sink: 0.15,
    },
    {
      asset: 'thicket_shrub',
      cover: WOODS,
      canopy: GAPS,
      density: 4,
      minRoadDist: 3,
      maxSlope: 0.85,
      mask: { scale: 30, threshold: 0.1, group: 3 },
      scale: [0.7, 1.1],
      sink: 0.15,
    },
    {
      asset: 'black_pine',
      cover: WOODS,
      canopy: GAPS,
      density: 0.4,
      minRoadDist: 5,
      maxSlope: 0.8,
      scale: [0.85, 1.15],
      tilt: 3,
      sink: 0.3,
    },
    // The road's verge belt (the owner's photos: bright green shrubs and young locust 2-6 m along the verges, the car
    // parks and the rails): thicket, bush and hazel in merged clumps on one clump field, young locust.
    ...(
      [
        ['bush', 7, 1.1, 20, [0.7, 1.3]],
        ['thicket_shrub', 5, 1.2, 22, [0.7, 1.15]],
        ['hazelnut_tree', 2.5, 2.5, 25, [0.75, 1.15]],
      ] as const
    ).map(([asset, density, min, max, scale]): ScatterRule => ({
      asset,
      cover: [...WOODS, ...DRY, 'trees', 'pasture'],
      density,
      minRoadDist: min,
      maxRoadDist: max,
      mask: VERGE_CLUMPS,
      scale: [scale[0], scale[1]],
      maxSlope: 0.35,
      lean: { deg: [2, 5], within: 10 },
      sink: 0.12,
    })),
    {
      asset: 'locust_tree',
      cover: [...DRY, 'pasture'],
      density: 1.2,
      minRoadDist: 4,
      maxRoadDist: 45,
      mask: { scale: 60, threshold: 0.05 },
      scale: [0.45, 0.8],
      tilt: 4,
      lean: { deg: [2, 5], within: 14 },
      sink: 0.2,
    },
    {
      asset: 'locust_tree',
      cover: WOODS,
      canopy: GAPS,
      density: 2,
      minRoadDist: 4,
      maxRoadDist: 45,
      mask: { scale: 60, threshold: 0.05 },
      scale: [0.45, 0.8],
      tilt: 4,
      lean: { deg: [2, 5], within: 14 },
      sink: 0.2,
    },
    // Dry south-facing scrub and meadows on the lower slopes (their trees: `realTrees`).
    {
      asset: 'scrub_bush',
      cover: ['shrub'],
      density: 20,
      minRoadDist: 2,
      scale: [0.8, 1.6],
      sink: 0.15,
    },
    // Black locust, the roadside and wasteland tree of the Skopje valley, loose among the oaks of the lower slopes (in the
    // open, the real trees: `realTrees`).
    {
      asset: 'locust_tree',
      cover: ['trees', 'oakwood'],
      canopy: canopyOf('oakwood'),
      density: 0.7,
      minRoadDist: 4,
      mask: { scale: 170, threshold: -0.05 },
      scale: [0.7, 1.15],
      tilt: 4,
      sink: 0.2,
    },
    {
      asset: 'rock_small',
      cover: [...WOODS, 'trees', 'bare', 'shrub', 'grass'],
      density: 1.5,
      minRoadDist: 1.4,
      scale: [0.6, 1.5],
      alignToGround: true,
      sink: 0.08,
    },
    {
      asset: 'rock_boulder',
      cover: [...WOODS, 'bare', 'shrub'],
      density: 0.3,
      minRoadDist: 4,
      maxSlope: 0.6,
      scale: [0.5, 1.4],
      alignToGround: true,
      sink: 0.35,
    },
    // The forest floor under the crowns: stumps of the coppice cuts, fallen logs and trunks, dead branches and
    // root plates (CC0 Poly Haven models, `forest_*`), thinning out where the canopy opens.
    ...(
      [
        ['forest_stump', 1.6, [0.8, 1.3], false],
        ['forest_log', 0.7, [0.8, 1.2], true],
        ['forest_trunk', 0.25, [0.8, 1.1], true],
        ['forest_branches', 2.2, [0.8, 1.4], true],
        ['forest_roots', 0.6, [0.8, 1.2], true],
      ] as const
    ).map(([asset, density, scale, align]): ScatterRule => ({
      asset,
      cover: [...WOODS, 'trees'],
      canopy: { full: 0.6, min: 0.15 },
      density,
      minRoadDist: 3,
      // A 1.7 m root plate bridges a bump on steep ground: gentler ground only.
      maxSlope: asset === 'forest_roots' ? 0.2 : 0.5,
      scale: [scale[0], scale[1]],
      alignToGround: align,
      sink: 0.05,
    })),
    // Outcrops: the schist breaks through where the hillside steepens past ~25 deg (the elevation data; the bare faces
    // and their scree: `terrain.talus`): boulders in clusters, half buried, and loose stones below.
    {
      asset: 'rock_boulder',
      cover: [...WOODS, ...DRY, 'trees'],
      density: 6,
      minRoadDist: 4,
      minSlope: 0.095,
      mask: { scale: 35, threshold: -0.15 },
      scale: [0.8, 2.2],
      alignToGround: true,
      sink: 0.45,
    },
    {
      asset: 'rock_small',
      cover: [...WOODS, ...DRY, 'trees'],
      density: 12,
      minRoadDist: 2,
      minSlope: 0.075,
      scale: [0.6, 1.6],
      alignToGround: true,
      sink: 0.08,
    },
    ...GROUND_LAYER,
    // The suburb's garden trees: `realTrees`.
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
    // The feet of the banks along the whole road (both references): a band of dry straw-coloured grass and loose
    // stones fallen from the cut, 0.5-2.5 m past the road edge where the ground starts to rise or fall.
    ...greenInSpring({
      asset: 'dry_grass',
      cover: [...WOODS, ...DRY, 'trees'],
      density: 320,
      detail: true,
      minRoadDist: 0.5,
      maxRoadDist: 2.5,
      minSlope: 0.06,
      along: [[WIDE_TO, ROAD_LENGTH]],
      scale: [0.8, 1.3],
    }),
    {
      asset: 'rock_small',
      cover: [...WOODS, ...DRY, 'trees'],
      density: 40,
      detail: true,
      minRoadDist: 0.6,
      maxRoadDist: 2.4,
      minSlope: 0.1,
      along: [[WIDE_TO, ROAD_LENGTH]],
      mask: { scale: 9, threshold: -0.2 },
      scale: [0.18, 0.5],
      alignToGround: true,
      sink: 0.04,
    },
    // Detail: dry grass in the open (green in spring), green tufts in the woods.
    // (a third thinner in summer and autumn: the dry hill shows dusty soil between the tufts; spring keeps its full green)
    ...greenInSpring({
      asset: 'dry_grass',
      cover: DRY,
      density: 240,
      detail: true,
      minRoadDist: 1,
      maxSlope: 0.55,
      scale: [0.7, 1.4],
    }).map((r) => (r.season?.includes('summer') ? { ...r, density: 160 } : r)),
    {
      asset: 'grass_tuft',
      cover: [...WOODS, 'trees', 'orchard'],
      density: 110,
      detail: true,
      minRoadDist: 1,
      scale: [0.7, 1.3],
    },
    // Long seeding grass on the verges and banks (ref-07) and in stands on the open slopes.
    ...seedingGrass({
      cover: [...WOODS, 'trees', ...DRY],
      verge: 420,
      fallow: 180,
      fallowCover: ['grass', 'shrub', 'bare'],
    }).map((r): ScatterRule =>
      // (past the start streets the verge's stands in clumps of every height, with gaps: not a planted row)
      r.density === 420
        ? {
            ...r,
            mask: { scale: 5, threshold: -0.25 },
            scale: [0.45, 1.25],
            along: [[WIDE_TO, ROAD_LENGTH]],
          }
        : r,
    ),
    // The coppice floor near the road: dead limbs and old coppice stools (no big logs: thin wood, gathered for firewood)
    ...forestFloor({
      woods: [...WOODS, 'trees'],
      trunkGap: 3.5,
      limbs: 5,
      stumps: 0.6,
      underCrowns: true,
    }),
    // (last: a rule's place in the list seeds it)
    ...FINISH_WOODS,
    // The start street's gardens behind its walls and fences (the street pictures): young trees and bushes in front of
    // the blocks of flats, shrubs along the rusty fence (the trees in the blocks' own gardens: their landmarks).
    ...(
      [
        [
          'young_tree',
          [
            [10, 90],
            [101, 108],
          ],
          2.8,
          7,
          28,
          [0.9, 1.4],
        ],
        [
          'bush',
          [
            [10, 90],
            [101, 108],
          ],
          2.6,
          6,
          260,
          [1, 1.5],
        ],
        ['bush', [[126, 160]], 3.6, 4.4, 320, [0.8, 1.2]],
      ] as const
    ).map(([asset, along, min, max, density, scale]): ScatterRule => ({
      asset,
      along: along.map(([from, to]): [number, number, 1] => [from, to, 1]),
      density,
      minRoadDist: min,
      maxRoadDist: max,
      maxSlope: 0.9,
      scale: [scale[0], scale[1]],
      sink: 0.1,
    })),
    // The wall of green on the valley side before the first crossroad's side street, and the scrub on the bank behind
    // the gate's gravel lot (the street pictures).
    ...(
      [
        ['young_tree', 398, 446, 1, 5, 14, 120],
        ['bush', 398, 454, 1, 4.5, 12, 80],
        ['young_tree', 604, 644, -1, 13, 24, 100],
        ['bush', 604, 660, -1, 12.5, 22, 120],
      ] as const
    ).map(([asset, from, to, side, min, max, density]): ScatterRule => ({
      asset,
      along: [[from, to, side]],
      density,
      minRoadDist: min,
      maxRoadDist: max,
      maxSlope: 1.2,
      scale: [0.9, 1.4],
      sink: 0.15,
    })),
    // The start streets' long grass (here: a rule's place in the list seeds it).
    ...seedingGrass({ cover: [...WOODS, 'trees', ...DRY], verge: 420 }).map(
      (r): ScatterRule => ({ ...r, along: [[0, WIDE_TO]] }),
    ),
    // Low growth creeping over the bare strip to the asphalt (not in the start streets): mats of short olive grass, closed
    // enough to hide the soil, thinning out at their edges; taller tufts and old straw only in the middle of the mats and
    // further from the road.
    ...CREEPING,
  ],
  roadside: [
    // The finish junction (both references): mature broadleaf standing in the grass triangle between the regional road's
    // mouth and the side street, then the kerbed corner with its boards and conifers
    // (landmarks/finish-corner.ts).
    {
      asset: 'walnut_tree',
      at: [4219, 4228, 4256, 4265],
      side: 'right',
      offset: 7,
      depth: 6,
      scale: [0.85, 1.1],
    },
    {
      asset: 'oak_tree',
      at: [4224, 4260],
      side: 'right',
      offset: 13,
      depth: 4,
      scale: [0.9, 1.15],
    },
    // The Vidikovec wall (the owner's photos): a few rounded bushes in the grass strip in front of it, a fringe of bushes
    // right on its top edge and small trees behind them on the bank.
    {
      asset: 'bush',
      every: 7,
      side: 'left',
      offset: 0.7,
      depth: 0.6,
      from: VIDIKOVEC_WALL.from + 1,
      to: VIDIKOVEC_WALL.to - 1,
      scale: [0.55, 0.85],
    },
    {
      asset: 'bush',
      every: 1.6,
      count: 2,
      spread: 1.2,
      side: 'left',
      offset: VIDIKOVEC_WALL.offset + 1,
      depth: 0.5,
      from: VIDIKOVEC_WALL.from,
      to: VIDIKOVEC_WALL.to,
      scale: [0.6, 0.95],
    },
    {
      asset: 'young_tree',
      every: 3,
      side: 'left',
      offset: VIDIKOVEC_WALL.offset + 2.8,
      depth: 2.5,
      from: VIDIKOVEC_WALL.from + 1,
      to: VIDIKOVEC_WALL.to,
      scale: [0.5, 0.85],
    },
    {
      asset: 'hornbeam_tree',
      every: 8,
      side: 'left',
      offset: VIDIKOVEC_WALL.offset + 5.5,
      depth: 2,
      from: VIDIKOVEC_WALL.from + 3,
      to: VIDIKOVEC_WALL.to,
      scale: [0.5, 0.7],
    },
    // White / red chevrons on the outside of the hairpins.
    {
      asset: 'chevron_sign',
      every: 9,
      maxRadius: 22,
      side: 'outside',
      offset: 3,
      faceRoad: true,
    },
    // The start street: utility poles on the right, a clipped evergreen hedge along the right of the bend before the
    // crossroad.
    {
      asset: 'power_pole',
      every: 36,
      side: 'right',
      offset: 2.2,
      // (its cross arm square to the road: the line runs along it)
      faceRoad: true,
      from: 140,
      to: 362,
      skipJunctions: 6,
    },
    // (a row of bushes, 1-1.5 m across, makes the hedge: as in the Vidikovec lot)
    {
      asset: 'bush',
      every: 1.1,
      side: 'right',
      offset: 2.6,
      from: 300,
      to: 362,
      scale: [0.7, 0.8],
      skipJunctions: 4,
    },
    // ... and both sides of the big hairpin's approach and turn, every 12 m (the references).
    {
      asset: 'marker_post_mk',
      every: 12,
      side: 'both',
      offset: 1.2,
      from: 1870,
      to: 2060,
      alongRoad: true,
      skipJunctions: 4,
    },
    // Lamps along Salvador Aljende street at the start (the run-up and the first stretch of the climb).
    // (at the back of the kerb strip, in front of the rock cut; the ones by the two retaining walls at 296-492 m, whose
    // faces are 0.8-0.85 m out, stand closer in so they are not in them)
    ...[
      { from: 0, to: 290, offset: 1 },
      { from: 304, to: 456, offset: 0.55 },
      { from: 494, to: START + 380, offset: 1 },
    ].map((r) => ({
      asset: 'street_lamp' as const,
      every: 38,
      ...r,
      side: 'right' as const,
      minRadius: 40,
      faceRoad: true,
    })),
    // The suburban start street (the run-up and the first 700 m of the climb): single trees and the odd bush along the
    // verge, with gaps between them; the trees stand back from the road, the bushes at its edge.
    {
      asset: 'walnut_tree',
      every: 38,
      from: 0,
      to: START + 700,
      side: 'both',
      offset: 8,
      depth: 4,
      scale: [0.9, 1.4],
      skipJunctions: 6,
    },
    {
      asset: 'oak_tree',
      every: 44,
      from: 8,
      to: START + 700,
      side: 'both',
      offset: 9.5,
      depth: 4,
      scale: [0.8, 1.3],
      skipJunctions: 6,
    },
    {
      asset: 'locust_tree',
      every: 34,
      from: 4,
      to: START + 700,
      side: 'both',
      offset: 8.5,
      depth: 4,
      scale: [0.9, 1.3],
      skipJunctions: 6,
    },
    // (none on the retaining wall's terrace)
    ...[
      [0, WALL_RANGE[0] - 10],
      [WALL_RANGE[1] + 10, START + 700],
    ].map(([from, to]) => ({
      asset: 'bramble_shrub',
      every: 30,
      from,
      to,
      side: 'both' as const,
      offset: 3.5,
      depth: 2,
      scale: [0.8, 1.3] as [number, number],
      skipJunctions: 6,
    })),
    // Crowds: the start, the hairpins above it, the Vidikovec junction, the finish at Sredno Vodno.
    {
      asset: 'spectator',
      at: [START + 25, 1500, 2650, FINISH - 30, FINISH + 20],
      side: 'right',
      offset: 8,
      count: 10,
      spread: 16,
      depth: 3,
      faceRoad: true,
    },
    // The Vidikovec car park (right, 2 838-2 935 m): the crowd in the lot behind its closed mouth and along the rail
    // of its grass strip, looking down on the road.
    {
      asset: 'spectator',
      at: [2852, 2862, 2873, 2884, 2896],
      side: 'right',
      offset: 5.5,
      count: 9,
      spread: 10,
      depth: 4,
      faceRoad: true,
    },
    {
      asset: 'tape_post',
      at: [START + 25, 1500, 2650, FINISH - 30, FINISH + 20],
      side: 'right',
      offset: 5,
      count: 7,
      spread: 18,
    },
    // Two wooden poles in front of the start street's garden wall.
    {
      asset: 'power_pole',
      every: 58,
      side: 'left',
      offset: 1.5,
      faceRoad: true,
      from: 44,
      to: 104,
    },
  ],
  // Marshals / onlookers behind the closed side-street mouths.
  streetDressing: { spectators: { perJunction: 4, reach: 500 } },
  railways: data.railways as RailwayDef[],
  // Rusted steel guard rails on the outside of the hairpins (the drop on the switchbacks) and along the drop of the
  // approach to the Vidikovec car park (the rail ends where the lot's retaining wall begins); part-rusty ones on the
  // left either side of the first crossroad, where the verge falls away.
  barriers: [
    ...[
      ...hairpinRails(data.route, {
        maxRadius: 30,
        lead: 20,
        offset: RAIL_OFFSET,
      }).filter(
        (r) => ![...VIDEO_RAILS, ...NO_RAIL].some((v) => overlaps(r, v)),
      ),
      ...VIDIKOVEC_RAIL.runs.map(([from, to]): BarrierRule => ({
        kind: 'guardrail',
        side: 'right',
        offset: RAIL_OFFSET,
        from,
        to,
        skipJunctions: 4,
        // (the last run bends out onto the first post of the lot's kerb railing, outside the road's verge)
        ...(to === VIDIKOVEC_RAIL.runs[VIDIKOVEC_RAIL.runs.length - 1][1]
          ? { endAt: firstRailPost(VIDIKOVEC) }
          : {}),
      })),
    ].map((rule) => ({ ...rule, rusty: true })),
    // A short galvanised rail between the road and the Vidikovec lot, uphill of its lower entrance, ending at the grass
    // island with the notice board (the owner's photos).
    {
      kind: 'guardrail',
      side: 'right',
      offset: RAIL_OFFSET,
      from: VIDIKOVEC_RAIL.lot[0],
      to: VIDIKOVEC_RAIL.lot[1],
      skipJunctions: 4,
      rusty: false,
      tiers: 2,
    } satisfies BarrierRule,
    // Either side of the first crossroad's mouth: a short one up to it, a long one past it to the bend at the gate (a
    // verge and a wall of bushes from there, WALLS). Both grey with some rust (the street pictures).
    rail('left', 397, 440, { rusty: 'light' }),
    rail('left', 500, 615, { rusty: 'light' }),
    ...VIDEO_RAILS,
    ...KERBS,
    ...GUTTERS,
  ],
  // The 2000 m hairpin's rail (ending at 1994 m) curves round into the closed side road and runs up its edge to the sand
  // piles (ref-03).
  sideRoadRails: [
    {
      from: [2151.2, -69.2],
      to: [SIDE_ROAD_BLOCK.x, SIDE_ROAD_BLOCK.z],
      side: 'left',
      offset: RAIL_OFFSET,
      join: { along: 1994, side: 'left', offset: RAIL_OFFSET },
      rusty: false,
    },
  ],
  // Galvanised rails (ref-07 / ref-12) wherever the fill bank / the valley side drops more than 2 m within 3 m of the
  // verge (world/drop-rails.ts; the map's own rails above win).
  dropRails: {
    minDrop: 2,
    rusty: false,
    offset: RAIL_OFFSET,
    exclude: NO_DROP_RAIL,
  },
  props,
  landmarks: [
    'vodno-sredno-vodno',
    'vodno-summit',
    'vodno-nerezi',
    'vodno-outposts',
    // (before the car parks: its grass lies over the lower lot)
    'vodno-stop-island',
    'vodno-car-parks',
    'vodno-restaurant',
    'vodno-gate',
    'vodno-start-blocks',
    'vodno-crossroad-hotel',
    'vodno-start-lot',
    'vodno-start-courts',
    'vodno-residence-roof',
    'vodno-start-lots',
    'vodno-start-towers',
    'vodno-corner-house',
    'vodno-finish-huts',
    'vodno-finish-corner',
    'vodno-park-houses',
    'vodno-picnic',
    'vodno-start-site',
    'vodno-graffiti-wall',
    'vodno-roadside-gazebo',
    'vodno-pulloff-gazebo',
    'vodno-trail-lot',
    // OSM's park furniture, gates and fences along the stage (data.json features), where no landmark above models them
    'vodno-osm-features',
  ],
  features: data.features as MapFeatures,
};

// The lay-bys follow the road's own line (laybys.ts): their pads are added once the road is defined.
vodnoBase.terrain.pads!.push(...laybyPads(vodnoBase.road));
// The kerbed sidewalk of the start street: on the left in front of the garden walls (road-lines.ts).
vodnoBase.cityStreets!.links = [
  ...START_SIDEWALKS,
  roadSidewalk(vodnoBase.road, 4, START_WALK_TO, 1),
];

/** The stage width per station (m along the stage line, m): the v1 road's own. */
const widths = (survey.widths as [number, number][]).map(
  ([a, w]): [number, number] => [stageAlong(a), w],
);
const widthAt = (along: number) => {
  let i = Math.max(0, Math.min(widths.length - 1, Math.round(along / 10)));
  while (i > 0 && widths[i][0] > along + 5) i--;
  while (i < widths.length - 1 && widths[i + 1][0] <= along + 5) i++;
  return widths[i][1];
};
const net = network as unknown as NetworkData;
/** The stage line: moved right at the first crossroad (its widened side) and onto the tarmac at the big hairpin
 * (hairpin-line.ts). */
const cps = stageCps;

/**
 * `vodnoBase`'s records by distance along its road, on the stage line (`stageAlong`: they keep their places in the
 * world past the big hairpin, where the stage line is longer).
 */
const span = <T extends { from?: number; to?: number }>(r: T): T => ({
  ...r,
  ...(r.from === undefined ? {} : { from: stageAlong(r.from) }),
  ...(r.to === undefined ? {} : { to: stageAlong(r.to) }),
});
const pair = <T extends [number, number, ...unknown[]]>(p: T): T =>
  [stageAlong(p[0]), stageAlong(p[1]), ...p.slice(2)] as T;
const baseRoad = vodnoBase.road;
/**
 * The big hairpin's junction on the stage line, from the re-laid road's start to the exit leg: the road is laid without
 * lines and every line there is the landmark's paint (the owner's drawing, landmarks/hairpin-islands.ts).
 */
const PAINTED_FROM = stageAlong(NEW_FROM);
const painted = (a: number) => a >= PAINTED_FROM && a < PAINTED_TO;
const onStage: Partial<RoadDef> = {
  markings: baseRoad.markings
    // (the first crossroad's lane lines: the network paints them from its lanes, `CROSSROAD_PROPS`)
    ?.filter((m) => !CROSSROAD_LINES.has(m))
    .map((m) => (m.kind === 'arrow' ? { ...m, at: stageAlong(m.at) } : span(m)))
    // (arrows stay: the junction's paint is lines and hatching only)
    .filter(
      (m) =>
        m.kind === 'arrow' ||
        m.kind === 'patch' ||
        !(painted(m.from) && painted(m.to)),
    ),
  sections: baseRoad.sections
    ?.map((t) => ({ ...t, from: stageAlong(t.from) }))
    .flatMap((t) =>
      t.from === PAINTED_FROM
        ? [
            { ...t, texture: 'road_tarmac_new_plain' as const },
            { ...t, from: PAINTED_TO },
          ]
        : [t],
    ),
  rockCuts: baseRoad.rockCuts && {
    ...baseRoad.rockCuts,
    exclude: baseRoad.rockCuts.exclude?.map(pair),
    stretches: baseRoad.rockCuts.stretches?.map(span),
    walls: baseRoad.rockCuts.walls?.map(span),
  },
  earthCuts: baseRoad.earthCuts && {
    ...baseRoad.earthCuts,
    exclude: baseRoad.earthCuts.exclude?.map(pair),
    covers: baseRoad.earthCuts.covers?.map(span),
  },
  fills: baseRoad.fills && {
    ...baseRoad.fills,
    exclude: baseRoad.fills.exclude?.map(pair),
  },
  cutWalls: baseRoad.cutWalls && {
    ...baseRoad.cutWalls,
    range: baseRoad.cutWalls.range && pair(baseRoad.cutWalls.range),
  },
  climb: baseRoad.climb && {
    ...span(baseRoad.climb),
    lift: baseRoad.climb.lift?.map(([a, l]): [number, number] => [
      stageAlong(a),
      l,
    ]),
  },
  spans: baseRoad.spans?.map(span),
  softVerges: baseRoad.softVerges?.map(span),
  gravelVerges: baseRoad.gravelVerges?.map(span),
};
/** The stage road: the route's control points; its height line (the v1 road's, the climb rule as there: the carve's
 * line), crown and banking come from the network. */
const stageRoad: RoadDef = {
  ...baseRoad,
  ...onStage,
  points: routePoints(cps, widthAt),
  // The big hairpin as the network builds it (the owner's photos): the spur's raise starts past the junction with the
  // closed side road (flat paving there, the drop on the approach's left, no ridge) and its shale face stands behind
  // the outer lane and its paver island, not at the stage road's edge.
  trenchFills: baseRoad.trenchFills!.map((f) =>
    span(
      f.from === HAIRPIN_SPUR
        ? { ...f, from: 2012, depth: [10, 7], fade: [3, 8] }
        : f,
    ),
  ),
  // ... and past the rail on its outer edge (traced on the aerial) the land falls steeply towards the city: the elevation
  // data's 30 m cells round it off to a gentle slope.
  edgeDrops: [
    {
      // prettier-ignore
      line: [2091.5, -168, 2094.6, -160, 2096.8, -150, 2101.1, -140, 2103.8, -135, 2107.4, -130, 2111.8, -125, 2118.2, -120.5, 2125.6, -115.6, 2132.6, -110.6, 2139.4, -105.6, 2145.6, -100.6, 2155.1, -90.5, 2161.7, -85.4, 2164.8, -80.2, 2166.8, -75.2, 2168.6, -70.1, 2170.2, -65.1, 2171.8, -60, 2172.8, -55, 2173.6, -50, 2174.3, -45, 2174.8, -40, 2175.3, -31],
      side: 1,
      slope: 1.1,
      depth: 4.5,
      reach: 16,
      // (along the closed side road's bank no notch where it ends; its start lies right beside the stage road)
      endEase: [4, 15],
    },
  ],
  rockCuts: {
    ...onStage.rockCuts!,
    stretches: baseRoad.rockCuts!.stretches!.map(span).flatMap((t, i) =>
      ROCK_STRETCHES[i].from === ROCK_CUT[0]
        ? [
            { ...t, side: -1 as const },
            // (right behind the outer lane, from the side road's mouth on)
            {
              ...t,
              from: HAIRPIN_FOOT[0][0],
              side: 1 as const,
              foot: HAIRPIN_FOOT,
              maxFace: HAIRPIN_FACE,
              mouth: [1, 5] as [number, number],
            },
          ]
        : [t],
    ),
  },
};
/** The network has every street up to here from the stage road (m, `corridor` in scripts/realmap/vodno-network.json). */
const FAR_FROM = 195;
/**
 * The closed side road on along the mountain past the big hairpin: OpenStreetMap's way (its first point), from the
 * network road's end (network-patches.json) on along its middle - two lanes up and one down, 1.8 m right of its line.
 */
const MOUNTAIN_ROAD = '2165.6,-38.1';
const MOUNTAIN_FROM = [
  2380.7, 294.9, 2397.6, 288.8, 2414.3, 282.2, 2430, 277.6,
];
/** The road to the summit: the smooth, pale asphalt of its network part (network-patches.json) all the way. */
const SUMMIT_ROAD = '656.2,-343.2';
const mountainRoad = (p: PathDef): PathDef => ({
  ...p,
  tile: 'road_tarmac_new_plain',
  pts: [...MOUNTAIN_FROM, ...p.pts.slice(p.pts.indexOf(2444.9))],
});
const { paths: _paths, trackRibbons: _ribbons, ...base } = vodnoBase;

/**
 * Vodno on the road network (`src/games/rally/world/v2/`): the stage road and every street round it come from
 * `network.json` (the OpenStreetMap graph, `python scripts/realmap/network.py scripts/realmap/vodno-network.json`) + the
 * `mk-vodno` template pack: the town's kerbed streets with sidewalks and lamps at the start, lanes, forest tracks and
 * hiking trails higher up, junctions, crown and banked bends. The stage road keeps its checked line: `spot-heights.json`
 * holds `vodnoBase`'s stage heights and widths (every 10 m), the survey the network's profile follows. Terrain, land
 * cover, woods, buildings, landmarks, rails, rock cuts and the stage road's own tarmac, lines and patches (`stageRibbon`)
 * are `vodnoBase`'s.
 */
export const vodnoMap: MapDef = {
  ...base,
  // (the town past the network's corridor, seen from the hill)
  paths: farPaths(
    (data.paths as PathDef[]).map((p) => {
      const from = `${p.pts[0]},${p.pts[1]}`;
      if (from === MOUNTAIN_ROAD) return mountainRoad(p);
      return from === SUMMIT_ROAD ? { ...p, tile: 'road_tarmac' } : p;
    }),
    net,
    FAR_FROM,
  ),
  network: withProfile('checkedLine', {
    data: {
      ...net,
      nodes: stageNodes(net.nodes),
      stage: {
        ...net.stage,
        cps,
        widths,
        length: stageAlong(net.stage.length),
      },
    },
    // (hand edits by OSM id: the big hairpin's channelised junction, side road mouths, templates)
    patches: [
      ...(patches as NetworkPatch[]),
      // (the first crossroad's third lane, as lanes on the stage road)
      ...CROSSROAD_PROPS.map(span),
      // (the re-laid road's edge lines run to its end, past the start of the park road's corner)
      span({
        op: 'setProps' as const,
        edge: 'stage',
        from: NEW_TO - 20,
        to: NEW_TO,
        lines: 'fresh' as const,
      }),
    ],
    pack: 'mk-vodno',
    farPaths: true,
    // (older, paler side roads right up to the re-laid road, the drive video and the aerial: at 118 m, the hotel's at
    // 449 m, the summit road)
    seamMouths: ['176465624.0', '670106873.0', '32788210.0'],
    // (the closed side road's old lines, up to and past its sand piles)
    wornLines: { bare: ['715926827.8'], lines: CLOSED_ROAD_LINES },
    // (the big hairpin's apex: the gaps between the stage road and the lanes are paved, the aerial - the islands
    // landmark's asphalt, hairpin-islands.ts)
    levelGaps: ASPHALT_FILL,
    // (the car park at the start of the run-up, landmarks/start-lot.ts)
    // (and the junction's paving out to the kerb before the finish, landmarks/finish-corner.ts)
    pavedLots: [START_LOT_PAVING, FINISH_CORNER_PAVING],
    // (the drop's edge past the approach and the side road: a dirt shoulder under the rail, not the rail over the fall)
    shoulders: [{ line: EAST_SHOULDER, width: 1.8 }],
    // (the big hairpin's islands and paving are the owner's drawing, landmarks/hairpin-islands.ts)
    islands: { except: [[2100, -110, 2200, -20]] },
    // the big hairpin's cut through the spur is the shale face (`road.rockCuts`, `trenchFills`), not a wall; the
    // closed side road's mouth and its road on past the sand piles are earth banks as there, as the lane beside the
    // finish
    banks: [
      span({ edge: 'stage', from: 1940, to: 2180 }),
      ...['302741361.9', '715926827.8', '362584627.9'].map((edge) => ({
        edge,
        from: 0,
        to: 700,
      })),
    ],
  }),
  road: stageRoad,
  // (the network's streets carry their own kerbs and sidewalks: here only the start street's sidewalk along the stage
  // road, in front of the garden walls)
  cityStreets: {
    ...vodnoBase.cityStreets!,
    links: [roadSidewalk(stageRoad, 4, START_WALK_TO, 1)],
  }, // (the big hairpin's islands stand between the network's lanes)
  landmarks: vodnoBase.landmarks!.flatMap((id) =>
    id === 'vodno-osm-features' ? ['vodno-hairpin-islands', id] : [id],
  ),
  // The big hairpin's outer lane runs outside the stage road on its approach (network-patches.json): the rail over the
  // drop stands past the lane, not at the stage road's edge, and on round the junction and up the closed side road's
  // east edge to the sand piles (the owner's photos, the aerial).
  barriers: vodnoBase
    .barriers!.filter((r) => !overlaps(r, HAIRPIN_LANE))
    .map(span),
  roadside: vodnoBase.roadside.map((r) => ({
    ...span(r),
    at: r.at?.map(stageAlong),
  })),
  scatter: vodnoBase.scatter.map((r) =>
    r.along ? { ...r, along: r.along.map(pair) } : r,
  ),
  treeSetback: vodnoBase.treeSetback?.map(span),
  props: vodnoBase.props.map((p) =>
    p.along === undefined ? p : { ...p, along: stageAlong(p.along) },
  ),
  stages: info.stages,
  sideRoadRails: [
    {
      from: [2089.3, -162.3],
      to: [2170.3, -57.6],
      side: 'left',
      offset: RAIL_OFFSET,
      rusty: true,
    },
    {
      from: [2172.6, -53],
      to: [2173.4, -38.2],
      side: 'left',
      offset: RAIL_OFFSET,
      rusty: true,
    },
    {
      from: [2173.4, -36],
      to: [SIDE_ROAD_BLOCK.x + 3, SIDE_ROAD_BLOCK.z],
      side: 'left',
      offset: RAIL_OFFSET,
      rusty: true,
    },
  ],
  dropRails: {
    ...span(vodnoBase.dropRails!),
    exclude: [
      ...vodnoBase.dropRails!.exclude!,
      { from: HAIRPIN_LANE.from!, to: HAIRPIN_LANE.to!, side: 'left' as const },
    ].map(span),
  },
};
