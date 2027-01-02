import { chicaneProps } from '../shared/chicane';
import { withProfile } from '../../world/v2/profiles';
import { forestEdge } from '../shared/forest-edge';
import { buildingsFromData } from '../shared/real-map';
import type {
  ChicaneDef,
  HorizonDef,
  LakeDef,
  LandcoverDef,
  MapDef,
  PadDef,
  PropPlacement,
  ScatterRule,
} from '../shared/types';
import type {
  NetworkData,
  NetworkDef,
  NetworkPatch,
} from '../../world/v2/types';
import canopy from './canopy.json';
import data from './data.json';
import falls from './falls.json';
import horizon from './horizon.json';
import network from './network.json';
import { glasbachInfo as info } from './info';
import { startLotPad } from './service-park';
import { groundGrids } from '../shared/ground-bin';
import { START_JUNCTION_PAVING } from './junction-paving';

/**
 * Glasbach - a tarmac hill climb in the Thuringian Forest, Germany (state road L 1027 from the junction below Steinbach
 * up to the ridge below the Glasbachstein), on the v2 road engine (src/games/rally/world/v2/, pack `de-forest`). The
 * stage way is the OpenStreetMap line (`network.json`, `python scripts/realmap/network.py
 * scripts/realmap/glasbach.json`). World (0, 0) = 50.844 N, 10.367 E; +X east, +Z south.
 *
 * Terrain: the state's 1 m laser-scan ground (DGM1), 1 m cells within 60 m of the road; the road's cross slope from it
 * (`falls.json`); the trees within 110 m from the state's point cloud (`canopy.json`).
 */

// the height grids' values (1 m along the road, 10 / 50 m beyond) are in ground.bin beside data.json
const heightmap = await groundGrids(
  data.heightmap,
  new URL('./ground.bin', import.meta.url),
);

/** Terrain height at the start (m above sea level): y = 0 there. */
const START_HEIGHT = 384;

/** Half the tarmac (two 2.75 m lanes and the 0.25 m strips outside the edge lines). */
const HALF = 3;
/** The guard rails' line from the tarmac edge (m): spectators, tents and tape stand behind it. */
const RAIL = 1.1;

/** The woods: beech, beech with spruce, spruce (leaf_type.py covers `beech`, `mixed`, `pine`; `trees` left over). */
const WOODS = ['trees', 'pine', 'beech', 'mixed'];
/**
 * The same woods within 110 m of the stage, where the state's 2022 point cloud places every crown (`realTrees`, canopy.json;
 * scripts/realmap/lidar_canopy.py): only the real trees and an understorey grow there, no generated canopy.
 */
const LIDAR_WOODS = ['lidar_beech', 'lidar_mixed', 'lidar_pine'];
/** Woods of both kinds, for the floor, the verge and the forest edge. */
const STANDS = [...WOODS, ...LIDAR_WOODS];
/** The village of Steinbach along the lower stage (m along): open ground there is gardens, not felled wood. */
const VILLAGE_END = 1800;
/** The spruce stands near the top, killed by drought and bark beetle and felled in patches (m along). */
const DEAD_SPRUCE: [number, number] = [4000, 5600];
/** October: the green grass cards dulled to the tired olive of the autumn verge (the cards have no autumn sheet; as Rattler). */
const AUTUMN_GRASS: [number, number, number] = [1.3, 0.92, 0.68];

/**
 * The race-day tyre chicanes (placed on an onboard video by its bends, side roads and run time):
 * the first on the straight past the meadow, just before the side street on the right (2 393 m); the second 300 m
 * before the finish, at the mouth of the forest road on the left (4 873 m), its first wall on the left.
 */
/**
 * Fire engines standing by on small side streets, nose toward the stage road, about 10 m up the street (European
 * engine, `fire_truck_mk`): [x, z, yaw deg] at 530 m R, 1,122 m L, 1,815 m R, 3,507 m R, 3,721 m L.
 */
const FIRE_POSTS: [number, number, number][] = [
  [-584.5, 1629.9, 112],
  [-465.9, 1116.9, 50],
  [-505.6, 458.5, -154],
  [357.1, -672.0, -136],
  [273.0, -909.1, 8],
];

/**
 * How far each side road's corners round off onto the stage road's edge (m back along both edges: the corner
 * before the side road, the one after), measured on the state's 20 cm aerial (2024) one by one, gravel forest roads
 * too. "est." = under tree shade, read from the edge lines and kerbs around it.
 */
const MOUTH_CORNERS: NonNullable<NetworkDef['mouthCorners']> = [
  {
    at: 24,
    side: 'R',
    edge: '1349988370.0',
    reach: [1, 1],
    note: 'start lot entrance',
  },
  {
    at: 432,
    side: 'R',
    edge: '243083224.0',
    reach: [1.5, 0.5],
    note: 'lane along the road: sharp grass nose after',
  },
  {
    at: 529,
    side: 'R',
    edge: '37667603.0',
    reach: [1, 4],
    note: 'wide apron, sweeping east corner (est.)',
  },
  {
    at: 865,
    side: 'R',
    edge: '194461656.1',
    reach: [3, 0.5],
    note: 'skewed: wall in the sharp corner after',
  },
  {
    at: 1042,
    side: 'L',
    edge: '28955002.0',
    reach: [5, 0.5],
    note: 'skewed: grass wedge after, wide apron before',
  },
  {
    at: 1119,
    side: 'L',
    edge: '28955002.0',
    reach: [0.5, 4],
    note: 'skewed: grass strip before',
  },
  { at: 1685, side: 'R', edge: '30899876.0', reach: [2, 2], note: 'est.' },
  {
    at: 1689,
    side: 'L',
    edge: '97704111.1',
    reach: [1, 2],
    note: 'south leg round the planted island',
  },
  {
    at: 1711,
    side: 'L',
    edge: '28769690.0',
    // (after it the verge behind the tyre wall stands 20 cm up from the road's edge on)
    reach: [4, 0.5],
    bank: true,
    note: 'north leg round the planted island (est.)',
  },
  { at: 1818, side: 'R', edge: '295329281.0', reach: [1, 2], note: 'farmyard' },
  {
    at: 2396,
    side: 'R',
    edge: '257424969.2',
    reach: [1.5, 1],
    note: 'square T',
  },
  { at: 3507, side: 'R', edge: '129010265.0', reach: [2, 1], note: 'est.' },
  {
    at: 3724,
    side: 'L',
    edge: '26198463.0',
    reach: [2, 0.5],
    note: 'skewed: sharp corner after (est.)',
  },
  {
    at: 3770,
    side: 'L',
    edge: '26198463.0',
    reach: [0.5, 3],
    note: 'skewed: grass wedge before',
  },
  { at: 4756, side: 'L', edge: '24481937.0', reach: [3, 1], note: 'est.' },
  {
    at: 4876,
    side: 'L',
    edge: '24481937.0',
    reach: [0.5, 5],
    note: 'skewed: grass strip before, wide sweep after',
  },
  {
    at: 5547,
    side: 'R',
    edge: '36984887.0',
    reach: [6, 1],
    note: 'top junction, triangle island after',
  },
  {
    at: 5574,
    side: 'R',
    edge: '876628861.0',
    reach: [1, 1.5],
    note: 'top junction, triangle island before',
  },
  // gravel forest roads
  { at: 1812, side: 'L', edge: '793754342.1', reach: [1, 3], note: 'est.' },
  {
    at: 2088,
    side: 'L',
    edge: '129017434.0',
    reach: [1, 1],
    note: 'no mouth seen: edge line runs on (est.)',
  },
  {
    at: 2694,
    side: 'R',
    edge: '1052310709.0',
    reach: [1.5, 1.5],
    note: 'est.',
  },
  { at: 2880, side: 'L', edge: '263945364.0', reach: [1.5, 1.5], note: 'est.' },
  {
    at: 3488,
    side: 'L',
    edge: '172849162.0',
    reach: [0.5, 1],
    note: 'gravel strip along the road, sharp before',
  },
  {
    at: 4255,
    side: 'L',
    edge: '1052310704.0',
    reach: [2, 2],
    note: 'outside the hairpin (est.)',
  },
  {
    at: 5453,
    side: 'L',
    edge: '370358179.1',
    reach: [5, 2],
    note: 'skewed: wide gravel apron before',
  },
  { at: 5497, side: 'L', edge: '370358181.0', reach: [0.5, 2], note: 'path' },
  {
    at: 5563,
    side: 'L',
    edge: '373671123.1',
    reach: [3, 4],
    note: 'top junction, gravel lot',
  },
];

/** The raised flower bed at 2,090 m right (state aerial 2024: about 5.8 m across, 0.3 m off the road's edge). */
const FLOWER_BED = { x: -498.3, z: 190.1, r: 2.9, h: 0.35 };

/** ... the paved yard round it, from the road's edge to the lane behind it (state aerial 2024). */
const YARD = [-501.7, 183.2, -495.2, 183.2, -495.2, 200.6, -501.7, 200.6];

/** ... its paving, up to the lane's bend. */
const YARD_PAVING = [
  -501.7, 183.2, -494.9, 183.2, -495.25, 189, -495.2, 200.6, -501.7, 200.6,
];

/** ... levelled with the road's edge. */
const FORECOURT: PadDef = {
  name: 'yard 2,090 m',
  polygon: YARD,
  blend: 2,
  frontage: [-501.7, 200.6, -501.7, 183.2],
  lift: -0.04,
  surface: 'concrete',
};

/** The stretch (m) with no rail on the right, a grass verge (onboard video; its end past the finish is a guess). */
const OPEN_RIGHT = [5050, 5250] as const;

/** Tyre walls lining the left edge in front of the rail (onboard video): [from, to] m, at the 1,714 m side street and
 * at the entry of the right-hander at ~2,100 m. */
const TYRE_WALLS: [number, number][] = [
  [1704, 1724],
  [2094, 2112],
];

/** A tyre wall: one row of stacks along the left edge, between the tarmac and the rail. */
function tyreWall([from, to]: [number, number]): PropPlacement[] {
  const n = Math.round((to - from) / 0.74);
  return Array.from({ length: n + 1 }, (_, i) => ({
    asset: 'tyre_stack',
    along: from + i * 0.74,
    lateral: HALF + 0.55,
    rotY: (i * 47) % 360,
    variant: 1 + (i % 2),
  }));
}

/**
 * The recovery crews' corner (onboard video 2:14): two roll-back tow trucks on the service road left of the stage at
 * ~4,760 m, nose back to the stage road: [x, z, yaw deg, colour variant].
 */
const RECOVERY: [number, number, number, number][] = [
  [903.4, -1110.5, -96, 1],
  [904.6, -1120.4, -101, 2],
];

const CHICANES: ChicaneDef[] = [
  { at: 2350, first: -1 },
  { at: 4836, first: 1 },
];

/**
 * Roadside furniture from OpenStreetMap (stops, the rock) and the 2024 aerial photo (the log stack): the bus stops of
 * Steinbach and the Luther memorial are poles (no shelter), the stop at the top has a shelter on the car park's edge;
 * "Der Brillant", a large granite boulder brought here around 1920, stands on the triangle island of the ridge junction;
 * spruce logs are stacked along the forest track at 5,451 m.
 */
const ROADSIDE: PropPlacement[] = [
  { asset: 'bus_stop_sign', along: 1715.7, lateral: 8.5, variant: 0 },
  { asset: 'bus_stop_sign', along: 1781.6, lateral: -6, variant: 0 },
  { asset: 'bus_stop_sign', along: 3474.7, lateral: 5.6, variant: 0 },
  { asset: 'bus_shelter', along: 5555.5, lateral: 6.4, rotY: -90 },
  { asset: 'bus_stop_sign', along: 5551, lateral: 4.6, variant: 0 },
  {
    asset: 'rock_boulder',
    x: 979.4,
    z: -1802,
    rotY: 30,
    scale: 2,
    variant: 2,
  },
  // (two piles along the track, the second turned end for end; a multi-variant asset needs its variant set)
  { asset: 'log_stack', x: 911.9, z: -1730, rotY: 27, variant: 0 },
  { asset: 'log_stack', x: 917.7, z: -1732.9, rotY: 207, variant: 0 },
];

/** Left of travel = +1. */
type Side = 1 | -1;

/** A race-day food stand: a food truck nose along the road, a gazebo with tables beside it, `off` m beyond the rail. */
function foodStand(along: number, side: Side, off = 6): PropPlacement[] {
  const lat = (d: number) => side * (HALF + RAIL + off + d);
  return [
    {
      asset: 'food_truck',
      along,
      lateral: lat(1.5),
      rotY: 0,
      wheels: [2.2, 1],
    },
    { asset: 'gazebo', along: along + 7, lateral: lat(1.5), rotY: 0 },
    { asset: 'table_chairs', along: along + 7, lateral: lat(1.2), variant: 0 },
    {
      asset: 'table_chairs',
      along: along + 9.5,
      lateral: lat(2.2),
      rotY: 40,
      variant: 0,
    },
    { asset: 'street_bin', along: along - 3.5, lateral: lat(0), variant: 0 },
  ];
}

/** A row of club / fan gazebos behind the rail. */
function gazebos(
  along: number,
  side: Side,
  n: number,
  off = 3,
): PropPlacement[] {
  const out: PropPlacement[] = [];
  for (let i = 0; i < n; i++)
    out.push({
      asset: i % 3 === 2 ? 'gazebo_long' : 'gazebo',
      along: along + i * 5.5,
      lateral: side * (HALF + RAIL + off + 1.5 + (i % 2) * 0.6),
      rotY: (i % 2) * 4,
      variant: i,
    });
  return out;
}

/** Portable toilets in a row. */
function toilets(
  along: number,
  side: Side,
  n: number,
  off = 8,
): PropPlacement[] {
  return Array.from({ length: n }, (_, i) => ({
    asset: 'porta_toilet',
    along: along + i * 1.4,
    lateral: side * (HALF + RAIL + off),
    rotY: side > 0 ? 90 : -90,
    variant: i,
  }));
}

/** A marshal post: a marshal with a flag at the rail, a fire extinguisher stand beside. */
function marshalPost(along: number, side: Side): PropPlacement[] {
  return [
    {
      asset: 'marshal',
      along,
      lateral: side * (HALF + RAIL + 0.8),
      rotY: side > 0 ? -90 : 90,
    },
    {
      asset: 'extinguisher_stand',
      variant: 0,
      along: along + 1.5,
      lateral: side * (HALF + RAIL + 0.7),
    },
  ];
}

/** Marshal posts about every 350 m, on the outside of the bend where there is one (alternating otherwise). */
const MARSHALS: [number, Side][] = [
  [180, 1],
  [520, -1],
  [860, 1],
  [1210, -1],
  [1560, 1],
  [1880, 1],
  [2260, -1],
  [2620, 1],
  [2980, -1],
  [3330, 1],
  [3700, -1],
  [4050, 1],
  [4300, -1],
  [4640, 1],
  [4990, -1],
  [5240, 1],
];

/**
 * Liebensteiner Straße is one-way, so its template gave it one 2.5 m lane: the real paving is wider (by eye on aerial
 * imagery, about 5 m in the village, 4 m at the fork by the lower end and out in the fields).
 */
const LIEBENSTEINER: NetworkPatch[] = [
  ...[
    '30899877.0',
    '30899877.1',
    '30899877.2',
    '30899877.3',
    '30899877.4',
    '257424960.0',
    '257424960.1',
    '257424960.2',
    '257424960.3',
  ].map((edge) => ({ edge, half: 2.5 })),
  ...['194461644.0', '194461647.0', '194461647.1', '203942978.0'].map(
    (edge) => ({ edge, half: 2 }),
  ),
].map(({ edge, half }) => ({
  op: 'sideWidths',
  edge,
  pave: [half, half],
}));

export const glasbachMap: MapDef = {
  ...info,
  previewCard: {
    shade: 1,
    road: 4,
    variants: true,
    crowns: 1.3,
    turned: 0.5,
  },
  network: withProfile('network', {
    data: network as unknown as NetworkData,
    pack: 'de-forest',
    patches: [
      // the stage road below the start line, down to the valley road: the same road (L 1027), the stage's look
      {
        op: 'setTemplate',
        edge: '295077879.0',
        template: 'de_landstrasse',
        note: 'stage road below the start',
      },
      // ... and on below the junction there (L 1027 as well): the same width, so its edge lines run on unbroken
      {
        op: 'setTemplate',
        edge: '295077885.0',
        template: 'de_landstrasse_foot',
        note: 'below the junction behind the start',
      },
      ...LIEBENSTEINER,
      // the yard round the raised flower bed at 2,090 m is one paved forecourt up to the lane behind it (state aerial
      // 2024), not two drives
      { op: 'dropEdge', edge: '227342837.1', note: 'yard, 2,083 m' },
      { op: 'dropEdge', edge: '831666730.0', note: 'yard, 2,096 m' },
      // two lanes at the valley road, their imported ends 3.7 m apart: a short link, so they meet
      {
        op: 'addEdge',
        edge: {
          id: 'glasbach-lane-link',
          kind: 'service',
          pts: [-269.99, 1615.95, -267.55, 1613.23],
          nodes: [2049672495, 2505206437],
          tags: [[0, 3]],
        },
      },
    ],
    // the road's own cross slope every 5 m, banked into the bends (state 1 m laser ground, scripts/realmap/lidar_bank.py)
    falls: falls.falls,
    // no rail on the right for the last stretch to the finish and past it: a grass verge with delineator posts (onboard
    // video, 2:24-2:26)
    mouthCorners: MOUTH_CORNERS,
    // Steinbach's walls are rough village masonry, not dressed ashlar: mostly mortared rubble, some streets large rough
    // blocks, a few old weathered concrete (photos of the village's lanes and church)
    masonry: {
      mix: ['rubble', 'rubble', 'rubble', 'block', 'block', 'aged'],
    },
    levelForks: true,
    // the village streets run on through their side streets, and a space lanes enclose is a kerbed island
    throughJunctions: true,
    // (not the village triangle below the start at -336, 1,492: open gravel and grass with a shed, no kerbs - state
    // aerial 2024)
    islands: { except: [[-350, 1478, -322, 1508]] },
    leanIslands: true,
    wallsPastMouths: true,
    // paved junctions worn by the cars through them: one road's surface runs on, faint tracks turning off it
    wornJunctions: true,
    // the wide mouth of the side road behind the start (./junction)
    pavedLots: [START_JUNCTION_PAVING],
    // the ridge junction's lines as the state aerial 2024 has them: a line all round the triangle, the main road's
    // centre dashed past it, no edge line across the arms or the gravel lot
    paintEdits: {
      ringed: [[980, -1802]],
      // the junction behind the start: the side road's corner lines, round the wide mouth
      traced: [
        [
          -1036.1, 1857, -1036.7, 1863, -1036.4, 1867, -1035.6, 1870.2, -1034.4,
          1872.6, -1032, 1875.4, -1028.8, 1877.4, -1024.8, 1878.6, -1020.8,
          1878.9, -1017, 1879.2, -1015.2, 1879.1,
        ],
        [
          -1042.5, 1893, -1044.4, 1894, -1046.6, 1895.8, -1048.2, 1897.6,
          -1049.7, 1899.4,
        ],
      ],
      bare: [
        // (no centre line at that junction, the main road's edge line runs on broken across the mouth, and the side
        // road has only its north edge line)
        { way: '295077879.0', line: 'right', from: 0, to: 23 },
        { way: '295077885.0', line: 'right', from: 129 },
        { way: '295077885.0', line: 'centre', from: 85 },
        { way: '30899875.0', line: 'centre' },
        { way: '30899875.0', line: 'right' },
        { way: '30899875.0', line: 'left', to: 32 },
        // (the edge line runs on broken across two side road mouths, aerial 2024)
        { way: 'stage', line: 'right', from: 526, to: 538 },
        { way: 'stage', line: 'right', from: 2389, to: 2399 },
        { way: 'stage', line: 'left', from: 5552 },
        { way: 'stage', line: 'right', from: 5557 },
        { way: '36984887.0', line: 'left' },
        { way: '36984887.0', line: 'centre' },
        { way: '876628861.0', line: 'right' },
        { way: '876628861.0', line: 'centre' },
        { way: '295097967.0', line: 'centre', to: 60 },
      ],
      dashed: [
        { way: 'stage', t: 0, from: 5558, to: 5578, dash: 3, every: 6 },
        { way: 'stage', t: -2.75, from: 526.5, to: 538, dash: 1.6, every: 3 },
        { way: 'stage', t: -2.75, from: 2389.5, to: 2399, dash: 1.6, every: 3 },
        {
          way: '295077879.0',
          t: -2.75,
          from: 0.5,
          to: 23,
          dash: 1.5,
          every: 3,
        },
        {
          way: '295077885.0',
          t: -2.75,
          from: 130,
          to: 147.9,
          dash: 1.5,
          every: 3,
        },
      ],
    },
    // (the side street is cut in right below the road's edge)
    edgeWalls: [{ from: 874, to: 904, side: 'right' }],
    // the raised round flower bed at 2,090 m right, its dark low wall on the road side (state aerial 2024)
    beds: [
      {
        ...FLOWER_BED,
        wall: { from: 130, to: 230, h: 0.6 },
        paving: YARD_PAVING,
      },
    ],
    wallStyles: [
      {
        from: OPEN_RIGHT[0],
        to: OPEN_RIGHT[1],
        barrier: 'none',
        carriageway: 'stage',
      },
      // no rail in front of the paved yard at 2,090 m (state aerial 2024)
      { from: 2078, to: 2096, barrier: 'none', carriageway: 'stage' },
    ],
  }),
  // (wall heights from the state's LoD2 models: eaves over the lowest ground of each footprint)
  buildings: buildingsFromData(data.buildings).map((b) => ({
    ...b,
    hFromLow: true,
  })),
  // the houses within 60 m of the road, each its own model in place of its box (./village)
  landmarks: ['glasbach-village', 'glasbach-junction'],
  horizon: horizon as HorizonDef,
  terrain: {
    baseHeight: 0,
    heightmap: { ...heightmap, offset: START_HEIGHT },
    layers: [{ scale: 18, amplitude: 0.15, octaves: 2 }],
    edgeRise: 0,
    rockSlope: [0.9, 1.3],
    rubble: { at: 'banks', cover: 0.3 },
    bankShade: 0.5,
    flatAreas: [],
    // the start's gravel lot (./service-park.ts)
    pads: [startLotPad(), FORECOURT],
  },
  landcover: {
    ...(data.landcover as Omit<LandcoverDef, 'splat' | 'fields'>),
    needles: { pine: 0.8, mixed: 0.3, lidar_pine: 0.8, lidar_mixed: 0.3 },
    // [grass, dirt, rock, gravel]
    splat: {
      grass: [0.92, 0.07, 0.01, 0],
      pasture: [0.92, 0.07, 0.01, 0],
      crop: [0.88, 0.12, 0, 0],
      shrub: [0.75, 0.22, 0.03, 0],
      // beech floor: last year's brown leaves, a little green
      trees: [0.45, 0.52, 0.03, 0],
      beech: [0.45, 0.52, 0.03, 0],
      // spruce floor: needles, moss
      pine: [0.45, 0.53, 0.02, 0],
      mixed: [0.45, 0.53, 0.02, 0],
      lidar_beech: [0.45, 0.52, 0.03, 0],
      lidar_pine: [0.45, 0.53, 0.02, 0],
      lidar_mixed: [0.45, 0.53, 0.02, 0],
      // open ground in the woods (no crown over 3 m): felled patches, young growth, gardens in the village
      clearing: [0.8, 0.18, 0.02, 0],
      orchard: [0.85, 0.15, 0, 0],
      urban: [0.55, 0.15, 0.15, 0.15],
      industrial: [0.15, 0.15, 0.35, 0.35],
      bare: [0.25, 0.5, 0.15, 0.1],
      water: [0.5, 0.5, 0, 0],
      vineyard: [0.3, 0.7, 0, 0],
      cemetery: [0.9, 0.08, 0.02, 0],
      hazelnut: [0.7, 0.3, 0, 0],
    },
  },
  lakes: data.lakes as LakeDef[],
  road: {
    points: network.stage.cps.map(([x, z]) => [x, z] as [number, number]),
    width: HALF * 2,
    shoulder: 0,
    ditch: 0,
    crown: 0,
    smoothing: 40,
    maxGrade: 0.13,
    gradeSmoothing: 30,
    surface: 'tarmac',
    texture: 'road_parkway',
    // (the state road's clean asphalt, from a scan: engine/paving.ts)
    paving: 'glasbach',
    // (no baked tree-shadow blotches on the tarmac past the sun's shadow maps: "oil stains" under the woods)
    noCanopyShade: true,
    chicanes: CHICANES,
    railed: true,
  },
  // Every crown within 110 m of the stage where it really stands, at its measured height (the state's 2022 point
  // cloud, leaf-off: canopy.json, scripts/realmap/lidar_canopy.py); the species from the leaf type there.
  realTrees: {
    trees: canopy.trees,
    assets: {
      lidar_beech: [
        ...['beech_tree', 'beech_tree', 'beech_tree', 'beech_tree'],
        ...['hornbeam_tree', 'oak_tree', 'birch_tree'],
      ],
      lidar_mixed: [
        ...['beech_tree', 'beech_tree', 'spruce_tree', 'spruce_tree'],
        'birch_tree',
      ],
      lidar_pine: ['spruce_tree'],
      // (seed trees and the odd survivor left standing in a felled patch, garden trees in the village)
      clearing: ['birch_tree', 'beech_tree', 'spruce_tree'],
      grass: ['oak_tree', 'beech_tree', 'birch_tree'],
      pasture: ['oak_tree', 'beech_tree'],
      shrub: ['birch_tree', 'hornbeam_tree'],
      crop: ['oak_tree'],
      orchard: ['fruit_tree'],
      urban: ['fruit_tree', 'fruit_tree', 'birch_tree', 'oak_tree'],
      industrial: ['birch_tree'],
      cemetery: ['beech_tree'],
    },
    // (the old crowns, 22-35 m: beech and spruce, not a small tree blown up)
    tall: {
      height: 22,
      assets: {
        lidar_beech: ['beech_tree'],
        lidar_mixed: ['beech_tree', 'spruce_tree'],
        clearing: ['beech_tree', 'spruce_tree'],
        grass: ['beech_tree'],
        pasture: ['beech_tree'],
        urban: ['beech_tree', 'birch_tree'],
      },
    },
    // (behind the rail)
    minRoadDist: RAIL + 1.4,
    scale: [0.5, 2.2],
    coverScale: {
      urban: [0.5, 1.5],
      orchard: [0.6, 1.4],
    },
    tilt: 1.5,
    sink: 0.25,
    lean: { deg: [0, 3], within: 8 },
    crownClear: 1.5,
  },
  // Lush hay meadows of the Thuringian Forest: a mown strip along the road, then clumps of grass, forbs and white flowers;
  // short and thin under the spruces.
  grassCover: {
    mown: 2,
    turf: { height: 0.2, tufts: 0.15, shade: 0.65 },
    mix: { forbs: 0.28, flowers: 0.25, spikes: 0.3, uneven: 0.8 },
  },
  scatter: [
    // The woods by leaf type (Sentinel-2 winter / summer, scripts/realmap/leaf_type.py): beech wood with oak, birch and
    // hornbeam below (`beech`, 63 % of the woods), beech and spruce (`mixed`), spruce stands (`pine`, higher up and in the
    // side valleys): Norway spruce (`spruce_tree`).
    ...(
      [
        ['beech_tree', { beech: 13, mixed: 6, trees: 10, pine: 1 }, [1.4, 2]],
        ['oak_tree', { beech: 1.5, mixed: 0.8, trees: 2 }, [1.3, 1.7]],
        [
          'birch_tree',
          { beech: 1, mixed: 1, trees: 1.5, pine: 0.5 },
          [1.1, 1.5],
        ],
        ['hornbeam_tree', { beech: 3, mixed: 2, trees: 3 }, [0.6, 0.95]],
        [
          'spruce_tree',
          { pine: 13, mixed: 6, beech: 0.6, trees: 1 },
          // (18-29 m: the mature spruce stands)
          [0.75, 1.2],
        ],
      ] as const
    ).flatMap(([asset, by, scale]) =>
      Object.entries(by).map(([cover, density]): ScatterRule => ({
        asset,
        cover: [cover],
        density,
        // (behind the rail, a couple of metres back)
        minRoadDist: RAIL + 2.2,
        maxSlope: 0.9,
        scale: [scale[0], scale[1]],
        tilt: 2,
        lean: { deg: [0, 3], within: 8 },
        sink: 0.25,
      })),
    ),
    // Under the real crowns (`realTrees`): the young beech, hornbeam and spruce the point cloud does not pick out
    // below the canopy, so the near woods are as full as the generated ones beyond.
    ...(
      [
        ['beech_tree', { lidar_beech: 6, lidar_mixed: 3 }, [0.55, 0.9]],
        ['hornbeam_tree', { lidar_beech: 4, lidar_mixed: 2 }, [0.6, 0.95]],
        ['spruce_tree', { lidar_pine: 7, lidar_mixed: 3 }, [0.45, 0.8]],
      ] as const
    ).flatMap(([asset, by, scale]) =>
      Object.entries(by).map(([cover, density]): ScatterRule => ({
        asset,
        cover: [cover],
        density,
        minRoadDist: RAIL + 2.2,
        maxSlope: 0.9,
        scale: [scale[0], scale[1]],
        tilt: 2,
        lean: { deg: [0, 3], within: 8 },
        sink: 0.2,
      })),
    ),
    // Open ground in the woods (no crown over 3 m, `clearing`): felled patches and young growth - rough grass, bramble,
    // saplings, stumps and logs; near the top dead spruce left standing. In the village (below VILLAGE_END) it is
    // gardens and grass.
    {
      asset: 'tall_grass',
      cover: ['clearing'],
      density: 70,
      detail: true,
      mask: { scale: 10, threshold: -0.1 },
      minRoadDist: 0.6,
      maxSlope: 0.8,
      scale: [1, 1.5],
    },
    {
      asset: 'bramble_shrub',
      cover: ['clearing'],
      density: 6,
      along: [[VILLAGE_END, 5600]],
      mask: { scale: 14, threshold: 0 },
      minRoadDist: RAIL + 1,
      maxSlope: 0.8,
      scale: [0.8, 1.3],
      sink: 0.15,
    },
    {
      asset: 'young_tree',
      cover: ['clearing'],
      density: 4,
      along: [[VILLAGE_END, 5600]],
      mask: { scale: 20, threshold: 0.05 },
      minRoadDist: RAIL + 2,
      maxSlope: 0.8,
      scale: [0.6, 1.2],
      tilt: 3,
      sink: 0.15,
    },
    {
      asset: 'thicket_shrub',
      cover: ['clearing'],
      density: 2.5,
      along: [[VILLAGE_END, 5600]],
      mask: { scale: 16, threshold: 0.1 },
      minRoadDist: RAIL + 1.5,
      maxSlope: 0.8,
      scale: [0.7, 1.2],
      sink: 0.15,
    },
    {
      asset: 'forest_stump',
      cover: ['clearing'],
      density: 2.5,
      along: [[VILLAGE_END, 5600]],
      minRoadDist: RAIL + 1.5,
      maxSlope: 0.8,
      scale: [0.8, 1.3],
      tilt: 4,
    },
    {
      asset: 'forest_log',
      cover: ['clearing'],
      density: 0.8,
      along: [[VILLAGE_END, 5600]],
      minRoadDist: RAIL + 2,
      maxSlope: 0.6,
      scale: [0.8, 1.2],
      // (laid on the ground at both ends)
      span: 1.45,
    },
    {
      asset: 'dead_pine',
      cover: ['clearing', 'lidar_pine'],
      density: 0.5,
      along: [DEAD_SPRUCE],
      mask: { scale: 30, threshold: 0.1 },
      minRoadDist: RAIL + 3,
      maxSlope: 0.8,
      scale: [0.9, 1.4],
      tilt: 3,
      sink: 0.2,
    },
    ...forestEdge({
      woods: STANDS,
      young: ['beech_tree', 'hornbeam_tree'],
      open: ['shrub', 'grass'],
    }),
    // lone trees and hedges in the meadows
    {
      asset: 'oak_tree',
      cover: ['grass', 'pasture'],
      density: 0.15,
      // (nearer, the real ones: `realTrees`)
      minRoadDist: 110,
      maxSlope: 0.7,
      scale: [1.1, 1.6],
      sink: 0.2,
    },
    // June meadow: lush, not yet cut
    {
      asset: 'spring_grass',
      cover: ['grass', 'pasture', 'crop', 'shrub', 'clearing'],
      density: 240,
      detail: true,
      minRoadDist: 0.4,
      maxSlope: 0.7,
      scale: [1.6, 2.4],
    },
    {
      asset: 'tall_grass',
      cover: ['grass', 'pasture', 'crop'],
      density: 40,
      detail: true,
      mask: { scale: 16, threshold: 0.15 },
      minRoadDist: 0.6,
      maxSlope: 0.7,
      scale: [1, 1.4],
    },
    // tufts on the woodland floor; in autumn fewer (under the fallen leaves) and dulled
    ...([false, true] as const).map((autumn): ScatterRule => ({
      asset: 'grass_tuft',
      season: autumn ? ['autumn'] : ['spring', 'summer'],
      ...(autumn ? { tint: AUTUMN_GRASS } : {}),
      cover: STANDS,
      density: autumn ? 12 : 30,
      detail: true,
      minRoadDist: 0.3,
      scale: [0.6, 1.1],
    })),
    // the woodland floor within sight of the road, behind the rails (as Rattler's): windfall limbs, root flares, old
    // stumps and a few logs, so the floor is not a flat sheet of litter
    {
      asset: 'forest_branches',
      cover: STANDS,
      density: 7,
      detail: true,
      minRoadDist: RAIL + 0.8,
      maxRoadDist: 22,
      scale: [0.7, 1.3],
      alignToGround: true,
      sink: 0.02,
    },
    {
      asset: 'forest_roots',
      cover: STANDS,
      density: 3,
      detail: true,
      minRoadDist: RAIL + 1.2,
      maxRoadDist: 22,
      maxSlope: 0.5,
      scale: [0.8, 1.4],
      alignToGround: true,
      sink: 0.03,
    },
    {
      asset: 'forest_log',
      cover: STANDS,
      density: 0.9,
      // (a solid log 3 m long: its ends well clear of the rail)
      minRoadDist: RAIL + 4,
      maxRoadDist: 30,
      maxSlope: 0.25,
      scale: [0.6, 1.1],
      span: 1.45,
      sink: 0.08,
    },
    {
      asset: 'forest_stump',
      cover: STANDS,
      density: 0.6,
      minRoadDist: RAIL + 2.2,
      maxRoadDist: 30,
      scale: [0.8, 1.3],
      sink: 0.05,
    },
    // green forbs (nettle stands) in drifts on the banks behind the rails (onboard video: lush green growth there in June)
    {
      asset: 'green_weeds',
      season: ['summer'],
      cover: STANDS,
      density: 30,
      detail: true,
      mask: { scale: 9, threshold: 0.05 },
      minRoadDist: RAIL + 0.5,
      maxRoadDist: RAIL + 6,
      maxSlope: 0.8,
      scale: [0.8, 1.2],
    },
    {
      asset: 'fern',
      cover: STANDS,
      density: 20,
      detail: true,
      mask: { scale: 12, threshold: 0.1 },
      minRoadDist: 1.2,
      maxSlope: 0.9,
      scale: [0.8, 1.3],
    },
    // the mown verge between the tarmac and the rails (still green in October, but tired)
    ...([false, true] as const).map((autumn): ScatterRule => ({
      asset: 'grass_tuft',
      season: autumn ? ['autumn'] : ['spring', 'summer'],
      ...(autumn ? { tint: AUTUMN_GRASS } : {}),
      cover: [
        ...STANDS,
        ...['clearing', 'grass', 'pasture', 'shrub', 'crop', 'urban'],
      ],
      density: 120,
      detail: true,
      minRoadDist: 0.1,
      maxRoadDist: 2.5,
      scale: [0.5, 0.8],
    })),
  ],
  treeCrownClear: 1.5,
  // Race day: the big spots hand-placed below; people on every bend come from the stage's `cornerFans`.
  roadside: [
    // the start: the meadow above the junction, both sides
    {
      asset: 'spectator',
      at: [40, 90, 150],
      side: 'both',
      offset: RAIL + 1.5,
      count: 10,
      spread: 30,
      depth: 6,
      faceRoad: true,
    },
    // Helenenwiese: the meadow by the Helenenweg path
    {
      asset: 'spectator',
      at: [215, 250],
      side: 'left',
      offset: RAIL + 2,
      count: 16,
      spread: 30,
      depth: 10,
      faceRoad: true,
    },
    // the sports-ground bend: the biggest crowd of the lower half, on the sports ground's side
    {
      asset: 'spectator',
      at: [1700, 1740, 1780, 1820],
      side: 'left',
      offset: RAIL + 1.5,
      count: 18,
      spread: 34,
      depth: 12,
      faceRoad: true,
    },
    // the first chicane: by the side street, and a big crowd on the bank on the left past it
    {
      asset: 'spectator',
      at: [2330, 2360, 2420, 2450],
      side: 'left',
      offset: RAIL + 1.4,
      count: 14,
      spread: 26,
      depth: 8,
      faceRoad: true,
    },
    {
      asset: 'spectator',
      at: [2340, 2410],
      side: 'right',
      offset: RAIL + 1.4,
      count: 10,
      spread: 20,
      depth: 6,
      faceRoad: true,
    },
    // the second chicane: behind the tape on the right
    {
      asset: 'spectator',
      at: [4835, 4860, 4885],
      side: 'right',
      offset: RAIL + 1.4,
      count: 12,
      spread: 24,
      depth: 6,
      faceRoad: true,
    },
    // the hairpin: inside and outside, on the banks
    {
      asset: 'spectator',
      at: [4230, 4260, 4290, 4320, 4350],
      side: 'both',
      offset: RAIL + 1.6,
      count: 14,
      spread: 26,
      depth: 10,
      faceRoad: true,
    },
    // the last bends before the finish: on the banks both sides
    {
      asset: 'spectator',
      at: [4990, 5020, 5050, 5110],
      side: 'both',
      offset: RAIL + 1.5,
      count: 10,
      spread: 26,
      depth: 6,
      faceRoad: true,
    },
    // parked fans' cars along the side roads' mouths are left out: the paddock and car parks are in the village
  ],
  // (single-variant assets take `variant: 0`: left out, a prop's variant is its list index, a draw call each)
  props: [
    ...chicaneProps(CHICANES, HALF),
    // delineator posts on the open verge, every 50 m (German country road)
    ...Array.from(
      { length: Math.floor((OPEN_RIGHT[1] - OPEN_RIGHT[0]) / 50) + 1 },
      (_, i) => ({
        asset: 'marker_post_de',
        variant: 0,
        along: OPEN_RIGHT[0] + i * 50,
        lateral: -(HALF + 0.9),
        rotY: 180,
      }),
    ),
    ...TYRE_WALLS.flatMap(tyreWall),
    ...RECOVERY.map(([x, z, rotY, variant]) => ({
      asset: 'service_tow',
      x,
      z,
      rotY,
      variant,
      wheels: [2.4, 1.1] as [number, number],
    })),
    ...FIRE_POSTS.map(([x, z, rotY]) => ({
      asset: 'fire_truck_mk',
      x,
      z,
      rotY,
      wheels: [3, 1.1] as [number, number],
      variant: 0,
    })),
    // the start (2026 onboard): the light post with its countdown clock just past the line on the right, the
    // officials' container beside the road a little further on, a scaffold tower with flags behind the crowd
    { asset: 'start_lights', along: 24, lateral: -(HALF + 0.7), rotY: 180 },
    {
      asset: 'office_container',
      along: 47,
      lateral: -(HALF + RAIL + 2.2),
      rotY: 90,
    },
    {
      asset: 'scaffold_tower',
      along: 2.5,
      lateral: -(HALF + RAIL + 4),
      rotY: 90,
      variant: 0,
    },
    // the start: tents and a food stand on the lot right of the road
    // (the recovery truck stands between the tents, the fire truck before the food stand, the service park's both)
    ...gazebos(20, -1, 2, 4),
    ...gazebos(38, -1, 1, 4),
    ...foodStand(58, -1, 12),
    ...toilets(85, -1, 4, 9),
    // Helenenwiese: fan gazebos in the meadow
    ...gazebos(200, 1, 5, 6),
    // the sports ground: food stands, gazebos and toilets on its edge
    ...foodStand(1715, 1, 13),
    ...foodStand(1745, 1, 12),
    ...gazebos(1765, 1, 6, 6),
    ...toilets(1795, 1, 6, 14),
    // the first chicane: a club gazebo by the side street on the right
    ...gazebos(2405, -1, 2, 3),
    // the second chicane: a gazebo on the right, the recovery crews' tents and trucks' corner on the left
    ...gazebos(4858, -1, 1, 3),
    ...gazebos(4800, 1, 3, 5),
    // the hairpin: gazebos on the inside, a food stand on the outside
    ...gazebos(4240, 1, 5, 5),
    ...foodStand(4280, -1, 11),
    ...toilets(4330, -1, 3, 10),
    // the finish: gazebos, a food stand
    ...gazebos(5150, -1, 4, 4),
    ...foodStand(5200, 1, 6),
    ...MARSHALS.flatMap(([a, s]) => marshalPost(a, s)),
    ...ROADSIDE,
  ],
  country: 'de',
};
