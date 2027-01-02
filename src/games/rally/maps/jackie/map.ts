import { forestEdge } from '../shared/forest-edge';
import { START_OWN_WALLS, startDrivePad } from './landmarks/start-houses/line';
import { withProfile } from '../../world/v2/profiles';
import { forestFloor } from '../shared/forest-floor';
import { chevronProps } from './chevrons';
import westbound from './westbound.json';
import { outlinePocket, replaceIsland } from '../shared/islands';
import { withLots } from '../shared/lots';
import { buildingsFromData } from '../shared/real-map';
import type {
  HorizonDef,
  LakeDef,
  LandcoverDef,
  MapDef,
  PadDef,
  ScatterRule,
} from '../shared/types';
import type { NetworkData, NetworkPatch } from '../../world/v2/types';
import { inPolygon } from '../../world/v2/alignment';
import data from './data.json';
import horizon from './horizon.json';
// The trees along the parkway from 1 000 to 5 600 m, where they stand and as tall as they are (USGS 2017 lidar,
// scripts/realmap/lidar_canopy.py); that script also redraws the land cover there (woods, verge).
import canopy from './canopy.json';
// ... and on through Kew Gardens (its band "kew": trees only; none where the interchange was rebuilt since)
import canopyKew from './canopy-kew.json';
// Which of them New York City's tree inventory names, and the young ones it has beside them (scripts/realmap/
// street_trees.py)
import streetTrees from './street-trees.json';
import falls from './falls.json';
import network from './network.json';
// The Kew Gardens junction core: the survey plaza (NYC Planimetric roadbed + islands, scripts/realmap/plaza_islands.py)
import kewGardens from './junction.json';
// Queens Blvd x the Jackie's lane start (R7080): the survey area of that junction (same script, --area)
import laneStart from './junction-lane-start.json';
// Metropolitan Ave where the exit 6 ramp meets it: the ramp's mouth, its island, both carriageways (same script)
import metropolitan from './junction-metropolitan.json';
// Queens Blvd SE of Kew Gardens (bus lane, medians, kerbed islands): this map's own survey area (same script)
import qbEast from './junction-qb-east.json';
// Highland Blvd where the start ramp leaves it, south of the shared bridge: loop mouth, nose island, painted hatch (same
// script, --area)
import highland from './junction-highland.json';

/** The tips of Park Lane's bridge sidewalks over Union Tpke, drawn with the bridge: the street's paving under them. */
const onBridgeCorner = (u: { area: number[] }): boolean =>
  (
    [
      [2286.7, -1537.3],
      [2295, -1527.3],
      [2269, -1523.6],
      [2277.8, -1513.2],
    ] as const
  ).some(([x, z]) => inPolygon(u.area, x, z));

/** The sidewalk over the Austin St underpass's north opening: straight along the opening's edge (2024 NYS orthophoto),
 * without the two outline points (by their x) that notch it back from there. */
const AUSTIN_CORNER_AT: [number, number] = [2469.5, -1683.8];
const AUSTIN_NOTCH = [2470.87, 2466.74];

/**
 * The paved triangle beside the hall's east portal (2024 aerial): the record's sidewalk strip along its south-west side
 * widened out to the trench wall.
 */
const eastTriangle = {
  kind: 'sidewalk',
  pts: [
    2744.2, -1810.5, 2748.2, -1811.9, 2739.2, -1838.2, 2723.9, -1833.6, 2720.8,
    -1832.6, 2720.3, -1832.2, 2719.7, -1831.0, 2719.5, -1829.9, 2719.8, -1828.9,
    2720.5, -1827.7, 2725.5, -1823.4, 2741.7, -1810.5,
  ],
};
/** The kerbed median between Union Tpke's two westbound roadways: a bare pocket in the lane-start survey's outline. */
const unionMedian = outlinePocket(
  laneStart.area,
  [2546.02, -1729.73],
  [2544.99, -1730.87],
);
/** Where the survey's sidewalk strip that `eastTriangle` replaces lies (its centroid, Kew Gardens record). */
export const EAST_TRIANGLE_AT: [number, number] = [2733.1, -1820.5];
/** Where the kerbed triangle south-east of the hall's east portal lies (its centroid, Queens Blvd east record). */
export const PLANTED_TRIANGLE_AT: [number, number] = [2745.2, -1760.1];

/**
 * Paved forecourts the planimetric sidewalks stop short of (2024 aerial): round the office block on Union Tpke past the
 * Austin St ramp, and the plaza with the round planter at the foot of the tower by Austin St.
 */
const forecourts = [
  [
    2566, -1640, 2556, -1690, 2536, -1680.5, 2503.8, -1654.7, 2529.2, -1628.2,
    2545.2, -1618,
  ],
  [
    2447.7, -1575, 2435.1, -1589.9, 2467.3, -1617.1, 2470, -1613.9, 2470,
    -1619.7, 2464.1, -1626.7, 2470, -1632, 2468.3, -1632, 2435.9, -1608.6,
    2423.3, -1600.4, 2444.5, -1575,
  ],
].map((area, k) => ({
  area,
  // (the office block's own footprint left out)
  holes: k === 0 ? [[2507, -1659, 2537, -1680, 2556, -1654, 2525, -1633]] : [],
}));
// The fountain park east of Kew Gardens: lawn, footpaths, fountain (scripts/realmap/park_block.py: NYC planimetrics + OSM)
import parkKew from './park-kew.json';
// The city street space by the stage road's last kilometre: roadbed, sidewalks, medians (scripts/realmap/street_space.py:
// NYC planimetrics)
import streetSpace from './street-space.json';
// ... and round the Cypress Hills St bridge (~1 990 m)
import streetSpaceCypress from './street-space-cypress.json';
// Protected bike lanes and painted medians (scripts/realmap/nyc_lanes.py: NYC DOT Bike Routes, NYC planimetrics)
import markings from './markings.json';
import patches from './network-patches.json';
import kewShapes from './landmarks/kew-shapes.json';
import lots from './lots.json';
import shapes3d from './shapes3d.json';
import roofs from './roofs.json';
import { jackieInfo as info } from './info';
import { read as readBin } from '../../../../shared/data-bin';
import { groundGrids } from '../shared/ground-bin';

/**
 * "The Jackie" - the Jackie Robinson Parkway on the v2 road engine (src/games/rally/world/v2/). Everything about the
 * roads comes from `network.json` (the OpenStreetMap graph, `python scripts/realmap/network.py
 * scripts/realmap/jackie.json`) + `network-patches.json` (hand edits by stable id) + the `nyc` template pack: lanes,
 * kerbs, sidewalks, junctions, decks, the Queens Blvd tunnel, retaining walls, paint, barriers and lamps are derived.
 * This file is gameplay and look only. World (0, 0) = 40.698 N, -73.863 E; +X east, +Z south.
 */

// the height grids' values (1 m lidar tiles + the 10 / 20 / 50 m grids) are in ground.bin beside data.json
const heightmap = await groundGrids(
  data.heightmap,
  new URL('./ground.bin', import.meta.url),
);

/** The stage starts ~33 m above sea level: y = 0 there. */
const START_HEIGHT = 32.9;
/**
 * Buildings (kew-shapes.json BIN) standing in a hollow under a bank: the lidar runs the bank on through the footprint
 * (no ground measured under a roof), up to the eaves on the uphill side. Their ground is levelled at the building's own
 * lowest point (the survey's), out to PAD_GROW m round the walls, and blends back up to the bank.
 * 4555478: the house below the parkway at 1 375 m.
 */
const BANK_HOUSES = [4555478];
const PAD_GROW = 2.5;
function bankPad(bin: number): PadDef {
  const sh = (
    kewShapes as { bin: number; ground: number; rect: number[] }[]
  ).find((k) => k.bin === bin)!;
  const [x, z, w, d, a] = sh.rect;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const hw = w / 2 + PAD_GROW;
  const hd = d / 2 + PAD_GROW;
  return {
    name: `bank house ${bin}`,
    polygon: [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].flatMap(([u, v]) => [
      x + u * hw * c - v * hd * sn,
      z + u * hw * sn + v * hd * c,
    ]),
    // (PadDef `lift` 0.1 on top)
    level: sh.ground - START_HEIGHT - 0.1,
    blend: 9,
  };
}
/** Covers where mown grass grows (detail layer). */
const LAWN = ['grass', 'shrub', 'bare', 'cemetery'];

/**
 * Planimetric roadbed pieces that are not road any more (a point inside each): the strip between the Union Tpke ramp and
 * Union Tpke past the finish is brush in the NY State 2024 aerial (the planimetric survey predates the interchange's
 * rebuild).
 */
const STALE_ROADBED: [number, number][] = [
  [2985, -1916],
  [3040, -1928],
];

/** The stage template's pavement left / right of the stage line (m): both carriageways (the network's `stage.sec`). */
export const STAGE_PAVE: [number, number] = [4.05, 4.35];

// The Highland Blvd bridges' masonry over the parkway's yellow stone (drive video 0:20 / 0:25): grey ashlar on the
// eastbound bridge, weathered brown-grey on the westbound one.
const HIGHLAND_GREY: [number, number, number] = [0.42, 0.54, 0.64];
const HIGHLAND_BROWN: [number, number, number] = [0.48, 0.55, 0.56];
// The Kew Gardens interchange's flyovers (OSM ways with a deck there: the Van Wyck Expwy viaducts and the ramps) and
// their girders' light blue paint (drive video westbound 0:05-0:17).
const KEW_FLYOVERS = [
  '25734649',
  '25473449',
  '5700621',
  '5700253',
  '125911613',
  '468708004',
  '541814109',
  '953041316',
  '1013715672',
  '1014040494',
  '1014040495',
  '1014040496',
  '1085366835',
];
const KEW_BLUE: [number, number, number] = [0.36, 0.58, 0.72];
export const jackieMap: MapDef = {
  ...info,
  // one-off buildings at the Kew Gardens end (maps/jackie/landmarks/kew-blocks.ts)
  landmarks: ['jackie-kew-buildings', 'jackie-start-houses'],
  network: withProfile('city', {
    data: network as unknown as NetworkData,
    patches: patches as NetworkPatch[],
    pack: 'nyc',
    // (left as they were: streets on or over the parkway whose wider edges would move its road or walls, and junctions
    // the aerial shows otherwise)
    // (the walls across from these side streets run on past them; across from 80th Rd and Abingdon Rd a park path comes out)
    wallsPastMouths: [
      42467207, // Vermont Ct
      42485181, // Bulwer Pl
      13146857188, // Grenfell St
      6100778504, // Park Lane
      6100778495, // Metropolitan Ave
      7721349823, // Myrtle Ave at 79th Pl, the cemetery
    ],
    streetAhead: {
      except: [
        // Kew Gardens Road beside the finish
        '5701538.0',
        // Highland Blvd, Cypress Hills St and Myrtle Ave at their bridges
        '126109614.0',
        '126108790.1',
        '631895241.0',
        '631895243.0',
        '631895246.0',
        '126080187.0',
        '732709802.5',
        // 82nd Ave along the parkway's wall
        '5704866.0',
        '1315622792.0',
        // Metropolitan Ave at the interchange
        '1281432872.0',
        '1368560017.0',
        '1368560018.0',
        '1368560021.0',
        '1379272530.0',
        '1379272530.1',
        // Jamaica Ave at Highland Blvd and at Broadway
        '676680897.0',
        '46141542.0',
        '46141542.1',
        '46141542.2',
        '456487064.0',
        '456487065.0',
        '731726107.1',
        '731726107.2',
        '731726107.3',
        '886750770.0',
        '886750771.0',
        // Vermont St under Highland Blvd, Cypress Ave up to Cypress Hills St
        '886527300.0',
        '46869121.5',
        '1459574304.0',
        '1032465982.0',
        // Myrtle Ave at Woodhaven Blvd and at Forest Park Drive
        '732709802.0',
        '1550647444.0',
        '1550647445.0',
        '1550647450.0',
        '1550647451.0',
        '911120621.0',
        '1416716250.0',
        '1416936335.0',
        // Forest Park Drive's car park, its ramp's island
        '982094372.1',
        '982094372.2',
        '982094372.3',
        '1084972845.0',
        // Greenway South at Shorthill Road's stub
        '5705092.1',
        // Queens Blvd's plaza and crossings, Austin St's split, 80th Road at Austin St
        '126076995.0',
        '126076998.1',
        '839648523.0',
        '910426777.0',
        '1218155985.0',
        '1416719007.0',
        '678190371.0',
        '678190374.0',
        '678190376.0',
        '126077919.0',
      ],
    },
    // (the city map's roadbed outlines run inside the painted edge lines before Kew Gardens: 2024 aerial photo, 6.6-7.6
    // m between the lines at 900-6 200 m, the template's two 3.6 m lanes; from Kew Gardens on the kerbs do narrow it)
    surveyWidthsFrom: 6700,
    // (easing out to the template's width before it: no jog in the lines; the Westbound's own survey ends at its 1 360 m)
    surveyWidthsTaper: 160,
    // the bends banked to the inside, 4-7 % on the long middle sweeps (USGS 3DEP lidar, scripts/realmap/lidar_bank.py)
    falls: falls.falls,
    // (and the other carriageway's height over ours: 0.2-0.5 m higher past the start, 230-700 m)
    fallHeights: falls.heights,
    // the parkway's stone: long flat blocks, mostly yellow tan, sooty and streaked, under a concrete coping (street
    // pictures of the Kew Gardens cut in sun and shade)
    stone: 'mixed',
    // retaining wall look per stretch (drive videos, our lane): stone + picket railing by default (the 1930s parkway,
    // Kew Gardens); chain-link on the concrete cuts through the cemeteries (2:05-2:25); board-formed concrete walls with
    // trees at the rim below Union Tpke (4:55-5:00); a concrete wall + chain-link past the first arch (1:41-1:43)
    wallStyles: [
      // Myrtle Ave's north-east corner: no stone wall past the bridge, a low concrete wall at the road edge and the wooded
      // bank behind it with a chain-link fence (drive video 3:34-3:37)
      {
        from: 4676,
        to: 4738,
        wall: 'concrete',
        fence: 'chainlink',
        lowWall: 0.9,
        carriageway: 'stage',
      },
      // poured concrete cut walls with chain-link on top past the arch (video 1:40-1:44)
      { from: 1950, to: 2100, wall: 'concrete', fence: 'chainlink' },
      // ... and on both sides of it, up to the cemeteries (openly licensed dashcam pictures, 2018-19)
      { from: 1850, to: 2300, wall: 'concrete' },
      // the cemetery stretch's cut walls: weathered concrete too, no stone (same pictures, 2.3-2.9 km), thin, a coping with
      // the lawn right behind it (aerial), not a 3 m cap
      {
        from: 2300,
        to: 2950,
        wall: 'concrete',
        fence: 'chainlink',
        cap: 'lawn',
      },
      // ... stained brown, but for the grey old bridge abutments (same pictures)
      { from: 2300, to: 2712, tint: [0.33, 0.275, 0.25] },
      // the old cemetery bridge's abutments and wing walls at ~2 760 m (NOAA 2017 lidar: wall tops 11-12.4 m over the
      // parkway's 7.4-8.6 m, ~50 m on the stage's right, ~40 m on the other carriageway's; drive video 2:08): tall
      { from: 2713, to: 2762, lowWall: 3.8, carriageway: 'stage' },
      { from: 2750, to: 2762, lowWall: 4.9, carriageway: 'stage' },
      { from: 2768, to: 2810, lowWall: 3.3, carriageway: 'opposite' },
      { from: 2768, to: 2780, lowWall: 3.8, carriageway: 'opposite' },
      // Wesley Way's old abutment on the other carriageway's outer side (USGS 3DEP lidar: a concrete block 5-6 m over the
      // westbound lanes right behind the Jersey, its lane's end on a platform 4.6 m up behind it; westbound video 5:14)
      {
        from: 2564,
        to: 2580,
        wall: 'concrete',
        fence: 'chainlink',
        lowWall: 5,
        squareEnds: true,
        carriageway: 'opposite',
      },
      // the decks at 4 252-4 308 (Forest Park Drive) and 5 032-5 052 and the fill wall before the latter:
      // plain concrete parapets and walls, not stone (video 3:22-3:23, 3:51-3:53) - the latter from the fill wall's start
      // (4 977) under the Jersey: one wall, no stone run ending in it
      { from: 4240, to: 4320, deck: 'concrete', wall: 'concrete' },
      { from: 4975, to: 5060, deck: 'concrete', wall: 'concrete' },
      // the parkway's deck over Metropolitan Ave: concrete parapets and end walls on both carriageways (video 4:42-4:44)
      { from: 6240, to: 6345, deck: 'concrete', wall: 'concrete' },
      // board-formed concrete to the Union Tpke overpass, tan / grey ashlar with railings on both rims past it (4:57-5:08)
      { from: 6580, to: 6790, wall: 'concrete', fence: 'none', maxHeight: 2.6 },
      // concrete barriers on the outer side: past the start bend (a grass verge before it, 0:16) to past the second arch
      // (0:18-0:27), and from the ashlar cut before the Queens Blvd tunnel through the Kew Gardens interchange (5:22-5:50)
      // (the grass verge is the stage's own side: the other carriageway's Jersey runs on through the arches, westbound
      // video 7:34-7:42)
      { from: 0, to: 50, barrier: 'none', carriageway: 'stage' },
      { from: 0, to: 50, barrier: 'jersey', carriageway: 'opposite' },
      { from: 50, to: 280, barrier: 'jersey' },
      // (none between the lane beside the start and the stage road: their kerbed island and hatch, Street View before the
      // 2025 work zone - the video's Jerseys there are the work zone's)
      { from: 120, to: 280, barrier: 'none', edges: ['1084963557.1'] },
      // the decks over Vermont Pl: a concrete Jersey parapet on the outer edge of both carriageways, the guard rail
      // ending against it (video 1:11-1:13, opposite lane 6:38-6:42)
      // (to past the opposite deck's east end at 1 291: no stone parapet stub standing on past its Jersey)
      { from: 1228, to: 1296, barrier: 'jersey' },
      // mown grass to the kerb, no rail (video 1:21-1:31 and 3:09-3:15); concrete Jersey on the outer side through the
      // cemetery bends (1:47-2:35)
      { from: 1500, to: 1800, barrier: 'none' },
      { from: 2150, to: 3200, barrier: 'jersey' },
      { from: 3950, to: 4100, barrier: 'none' },
      // our carriageway's outer edge by the drive video, its ends by the lidar (a concrete barrier is a solid line of
      // returns 0.6-1.1 m over the pavement at the edge; USGS 3DEP 2017): a kerb and mown grass where the video has no
      // barrier, the rail running off along the exit ramps
      { from: 1130, to: 1200, barrier: 'none', carriageway: 'stage' },
      { from: 1405, to: 1500, barrier: 'none', carriageway: 'stage' },
      // a kerb and the grass verge, then a low plain concrete wall at the foot of the grass bank up to the Cypress Hills St
      // arch, running into its abutment (video 1:38-1:40; lidar: returns about 1 m over the edge 1 940-1 985 m), then the
      // tall concrete wall is the edge
      { from: 1885, to: 1940, barrier: 'none', carriageway: 'stage' },
      {
        from: 1940,
        to: 1995,
        barrier: 'none',
        cutBarrier: 'none',
        wall: 'concrete',
        fence: 'none',
        lowWall: 0.9,
        carriageway: 'stage',
      },
      { from: 1995, to: 2105, cutBarrier: 'none', carriageway: 'stage' },
      // the Jersey starts in front of the cut wall's last metres, no gap where the wall ends (video 1:44-1:45)
      { from: 2088, to: 2150, barrier: 'jersey', carriageway: 'stage' },
      // the deck's Jersey parapet runs on past its east end (2:55-2:56)
      { from: 3586, to: 3615, barrier: 'jersey', carriageway: 'stage' },
      { from: 3615, to: 3850, barrier: 'none', carriageway: 'stage' },
      // a short concrete parapet over the Forest Park Greenway underpass (3:08, lidar: the ground drops 3 m behind it at
      // 3 880-3 897)
      { from: 3878, to: 3900, barrier: 'jersey', carriageway: 'stage' },
      { from: 3900, to: 3950, barrier: 'none', carriageway: 'stage' },
      // the Forest Park Drive deck: a concrete Jersey parapet on the outer edge (3:22-3:23)
      { from: 4252, to: 4310, barrier: 'jersey', carriageway: 'stage' },
      { from: 4350, to: 4605, barrier: 'none', carriageway: 'stage' },
      // Jersey up to and under the Myrtle Ave bridge (3:34-3:37, lidar 4 620-4 645)
      { from: 4605, to: 4718, barrier: 'jersey', carriageway: 'stage' },
      { from: 4718, to: 4738, barrier: 'none', carriageway: 'stage' },
      // the stone wall stands back past a grass strip: the rail at the road edge (3:41-3:45), the deck's parapet from
      // 20 m before it (lidar 4 845)
      { from: 4738, to: 4845, cutBarrier: 'guard_rail', carriageway: 'stage' },
      { from: 4845, to: 4864, barrier: 'jersey', carriageway: 'stage' },
      // past the 82nd Rd deck: its parapet from 25 m before it (lidar 5 003), a kerb, the rail, 90 m of Jersey at the
      // foot of a bank (lidar 5 400-5 490), a kerb (3:50-4:02) - the Jersey from the fill wall's start before the deck
      // (4 978): one line along the wall onto the deck, not a parapet 2 m out past a bare slab between the two
      { from: 4975, to: 5055, barrier: 'jersey', carriageway: 'stage' },
      { from: 5055, to: 5110, barrier: 'none', carriageway: 'stage' },
      { from: 5400, to: 5490, barrier: 'jersey', carriageway: 'stage' },
      { from: 5490, to: 5550, barrier: 'none', carriageway: 'stage' },
      // concrete on both outer sides from where the stone cut opens up to the hall (opposite lane 1:03-1:11, lidar)
      { from: 6940, to: 7800, barrier: 'jersey' },
      // tall tan / grey ashlar on both sides out of the Queens Blvd tunnel to the interchange (5:33-5:36)
      { from: 7300, to: 7470, wall: 'stone', fence: 'railing' },
      // new poured concrete walls and parapets through the interchange past the ashlar (opposite lane 0:27-0:39)
      {
        from: 7470,
        to: 8000,
        wall: 'concrete',
        deck: 'concrete',
        fence: 'none',
      },
    ],
    // the rail runs off along exits 3, 4 and 5 from where their lanes open (video 1:27-1:30, 2:40-2:44, 3:22-3:24)
    rampRails: [
      { way: '5700378', from: 30 },
      { way: '38841954', from: 0 },
      { way: '5702840', from: 0 },
      // the on-ramp beside the westbound carriageway at 2 000-2 250: a low concrete barrier along its outer edge and at
      // the foot of its concrete wall (drive video 1:41-1:48, far side)
      { way: '5700488', from: 30, kind: 'jersey' },
      // the westbound on-ramp past Exit 2 (Vermont Pl): its rail runs on along the merge lane up to the bridge, its last
      // metres on the deck behind the bridge's Jersey (opposite lane video 6:29-6:32)
      { way: '1186631751', to: 0, deck: 'jersey' },
    ],
    // the service road at the start: each house's own wall, garage and stair instead (landmarks/start-houses)
    ownWalls: START_OWN_WALLS,
    // exit 3 runs down past a grass bank behind its rail, no wall (video 1:28-1:29; the land rises 2-3 m over 10-16 m)
    banks: [
      { edge: '5700378.0', from: 30, to: 110 },
      // the westbound exit past the Vermont Pl decks: a grass bank behind its rail, no 20 m stone stub standing alone
      // beside the carriageway's edge (opposite lane 6:38-6:42)
      { edge: '1186631751.0', from: 50, to: 110 },
      // Markwood Rd up to Union Tpke: a planted bank up to the corner house, no wall (NYS 2024 aerial)
      { edge: '5705431.2', from: 0, to: 60 },
    ],
    // the cemetery stretch's median: a raised planting bed between the median barriers (NOAA 2017 lidar: ~0.9 m over
    // the lanes, a hand under the barrier tops here; aerial: low plants)
    medianBeds: [{ from: 2680, to: 2850, rise: 0.7 }],
    // the old cemetery bridge's pier base in that bed at ~2 760 m: a concrete footing (NYS 2024 aerial, ~16 x 5 m;
    // NOAA 2017 lidar: its flat top ~0.9 m over the lanes is the bed's own top - no step to the bed either side of it,
    // so it stands a hand proud of the bed's soil)
    medianPads: [
      {
        at: [-1065.6, 280.6, -1054.6, 268.9, -1050.4, 272.8, -1061.6, 284.0],
        rise: 0.15,
      },
    ],
    // a chain-link fence on the median barrier where the parkway leaves the stone cut west of the Queens Blvd tunnel
    // to past Park Lane's approach (opposite lane 1:05-1:20)
    medianFences: [{ from: 6915, to: 7185 }],
    // white posts with an amber reflector on the median Jersey's top: on the other carriageway's barrier only, from
    // the Queens Blvd tunnel's east portal to ~100 m before Cypress Hills St (opposite-lane video 0:44-5:51; seen from
    // our lane beyond the barrier's top, 2:10, 4:03-4:07), none in the tunnel or under the median fence; one every ~120 m
    // left of a 60 m pitch
    medianDelineators: [
      { from: 2100, to: 7280, carriageway: 'opposite', missing: 0.5 },
      { from: 7460, to: 7530, carriageway: 'opposite', missing: 0.5 },
    ],
    // Myrtle Ave's north-east corner: the dark stone wall along the back of its sidewalk, over the wooded bank (street
    // photos)
    sidewalkWalls: [
      {
        at: [
          435.3, -543, 438, -543.9, 441.3, -545.6, 443.6, -546.7, 446.3, -547.7,
          449.3, -548.5, 452.6, -548.9, 455.8, -548.9, 458.4, -548.6, 462.4,
          -548, 466.3, -547.5, 474.2, -546.3,
        ],
        height: 1.05,
      },
    ],
    // fences on the ground behind the outer rail (drive video): galvanised chain-link (1:14-1:17, 3:02-3:05, 3:30-3:32),
    // dark green mesh (2:33-2:41), teal privacy slats on a low wall along the cemeteries (1:45-2:05, 2:24-2:29)
    roadFences: [
      { from: 1310, to: 1390, look: 'chainlink' },
      { from: 2130, to: 2630, look: 'slatted' },
      { from: 3005, to: 3100, look: 'slatted' },
      { from: 3170, to: 3315, look: 'green', ramps: true },
      { from: 3745, to: 3830, look: 'chainlink', offset: 5 },
      { from: 4505, to: 4570, look: 'chainlink', offset: 5 },
    ],
    // double solid white between the lanes through the cemetery bends (1:50-2:35), the exit gores hatched, the bars
    // across the lanes past exit 3 (1:32)
    solidLanes: [{ from: 2255, to: 3205 }],
    // the lane-drop line before an exit: short dots (westbound video 5:43-5:46, Exit 3: ~1 m every ~3.4 m; the US
    // 3 ft dot with a 9 ft gap)
    rampLineDots: { dash: 0.9, every: 3.6 },
    // one weathered grey-brown concrete on every Jersey through the wooded parkway, no new-white / tan stretches
    weatheredBarriers: [{ from: 0, to: 6600 }],
    laneBars: [1780],
    // pale cement-concrete pavement with sealed joints from ~25 m past the finish (drive video 5:30-5:49, opposite
    // lane 0:36-0:38; the NY State 2024 aerial puts the change at 7 525 on both carriageways), and every
    // interchange road OSM tags concrete (they match the aerial); asphalt through the tunnel, at both portals and on
    // the Union Tpke lanes out of the tunnel
    pavement: [{ from: 7525, to: 8000, surface: 'concrete' }],
    // the Queens Blvd tunnel's built-up steel girders: 12'-8" / 12'-10" under them on its plates (lidar deck top less
    // the floor less the slab)
    // (the hall is daylit from its portals and the open lanes beside it: girders and walls read grey, drive video s05)
    tunnels: [
      {
        from: 7280,
        to: 7460,
        girder: 1.1,
        headwall: 'stone',
        shade: 0.6,
        // the other carriageway's entry at the east portal: Queens Boulevard, 12'-8" over the left lane, 12'-10" over
        // the right (opposite-lane video 0:48)
        entryPlates: [
          { carriageway: 'opposite', clearances: [`12'-8"`, `12'-10"`] },
        ],
      },
    ],
    // the roads beside the parkway at its level are open to it, a barrier between (USGS lidar points: nothing over 0.9 m
    // between them at 290-342, 6 969-7 011 and 7 165-7 523 - the Union Tpke lanes at Kew)
    openBeside: [
      { from: 250, to: 400 },
      { from: 6900, to: 7620 },
    ],
    deckStyles: [
      // Myrtle Ave over the parkway: a painted plate-girder bridge on masonry abutments, a pipe railing with tall curved
      // arms on it (drive video 3:34-3:36)
      // (skewed: the structure runs on over the Myrtle ways either side of it, OSM's bridge way is only its middle)
      {
        way: '126080187',
        facing: 'steel',
        edges: [16, 12.7],
        railing: 'pipe',
      },
      {
        way: '732709802',
        facing: 'steel',
        edges: [16, 12.7],
        railing: 'pipe',
      },
      // (this way's east end: the deck ends at the parkway's east kerb, the sidewalk runs straight on past it)
      {
        way: '497155092',
        facing: 'steel',
        edges: [10, 12.7],
        railing: 'pipe',
      },
      // Union Tpke over the parkway: dark steel girders under the slab, mesh fence, poured concrete abutments (video
      // our 4:55-4:56, opposite 1:33-1:35); one span, only the Jersey in the median beneath (opposite 1:32-1:34)
      {
        way: '126077113',
        facing: 'steel',
        abutment: 'concrete',
        piers: 'none',
      },
      // the overpasses' structures wider than their streets (USGS lidar, the deck seen over the stage road): sidewalks
      // out to the parapets; Cypress Hills St's two carriageways on one deck, the median between them closed
      { way: '126109614', edges: [6.5, 8.4] },
      // (Cypress Hills St: its structure is `bridges` below; its edges from the same lidar)
      { way: '631895243', edges: [4, 8.8], facing: 'concrete' },
      { way: '631895241', edges: [4, 5.7], facing: 'concrete' },
      { way: '5706853', edges: [12.4, 12.9] },
      // the Kew Gardens interchange past the finish: its flyovers are new steel viaducts, light blue plate girders
      // under pale concrete parapets on round-column bents (drive video westbound 0:05-0:17, every flyover in sight)
      ...KEW_FLYOVERS.map((way) => ({
        way,
        facing: 'steel' as const,
        paint: KEW_BLUE,
        parapet: 'concrete' as const,
        abutment: 'concrete' as const,
        piers: 'bents' as const,
      })),
    ],
    // Highland Blvd over the parkway behind the start line: the 1930s parkway's own stone-faced arch bridges (city bridge
    // list: eastbound over the parkway, westbound over the parkway, westbound over the eastbound entrance ramp in two
    // spans; drive video 0:18-0:26). Depths: the deck tops over the roads less the clearances, the posted ones a foot
    // under the real ones; plates only where the video reads them.
    deckArches: [
      {
        name: 'Highland Blvd eastbound over the parkway',
        fascias: [
          { edge: '1084963560.0', side: 0 },
          { edge: '5681241.0', side: 1 },
        ],
        under: ['1084963557.1', '886750772.0'],
        depth: [1.45, 2.5],
        stone: HIGHLAND_GREY,
        plates: {
          crown: '11\'-8"',
          side: '9\'-6"',
          name: 'Highland Boulevard',
        },
      },
      {
        name: 'Highland Blvd westbound over the parkway',
        fascias: [
          { edge: '126109614.0', side: 0 },
          { edge: '126109614.0', side: 1 },
        ],
        under: ['1084963557.1', '886750772.0'],
        depth: [1.4, 2.6],
        stone: HIGHLAND_BROWN,
        plates: { crown: '11\'-8"', side: '9\'-2"' },
      },
      {
        name: 'Highland Blvd westbound over the entrance ramp',
        fascias: [
          { edge: '126109614.0', side: 0 },
          { edge: '126109614.0', side: 1 },
        ],
        under: ['stage'],
        depth: [1.05, 1.9],
        stone: HIGHLAND_BROWN,
      },
      {
        name: 'Highland Blvd westbound over the service road',
        fascias: [
          { edge: '126109614.0', side: 0 },
          { edge: '126109614.0', side: 1 },
        ],
        under: ['227074802.0'],
        depth: [1.05, 1.9],
        stone: HIGHLAND_BROWN,
      },
    ],
    // Queens Blvd x Union Tpke over the Queens Blvd tunnel (the end zone): one paved plaza from the survey, the OSM
    // carriageways end on its rim (one source per junction)
    plazas: [
      {
        area: kewGardens.area,
        islands: replaceIsland(
          kewGardens.islands,
          'sidewalk',
          EAST_TRIANGLE_AT,
          () => eastTriangle,
        ),
        crosswalks: kewGardens.crosswalks,
      },
      {
        // (the survey leaves `unionMedian` out of both the roadbed and the medians; concrete, 2024 aerial)
        // (its corner by Union Tpke's end drawn up to the parkway's barrier: no scrap of land left there)
        area: unionMedian.area.flatMap((v, i, a) =>
          i % 2
            ? []
            : v === 2496.05
              ? [v, a[i + 1], 2496.2, -1688, 2498.6, -1689.7]
              : [v, a[i + 1]],
        ),
        islands: [
          ...replaceIsland(
            laneStart.islands,
            'sidewalk',
            AUSTIN_CORNER_AT,
            (il) => ({
              ...il,
              pts: il.pts.filter(
                (_, i) => !AUSTIN_NOTCH.includes(il.pts[i - (i % 2)]),
              ),
            }),
          ),
          { kind: 'island', pts: unionMedian.pocket },
        ],
        crosswalks: laneStart.crosswalks,
      },
      {
        // (the exit 6 ramp widening into Metropolitan Ave and parting round its island; its crosswalks and lines from
        // the 2024 aerial, the painted medians in `paintedMedians`, the gore before the island in `paintedGores`)
        area: metropolitan.area,
        islands: metropolitan.islands.filter((il) => il.kind !== 'painted'),
        crosswalks: [
          [1863.3, -1191.9, 1867.5, -1191.3],
          [1872.6, -1190.9, 1877.7, -1190.4],
        ],
        lines: [
          {
            pts: [
              1827.93, -1152.03, 1836.73, -1156.52, 1842.82, -1160.44, 1850.37,
              -1166.18, 1857.01, -1173.87, 1861.8, -1184.55, 1862.59, -1188.19,
            ],
            yellow: true,
          },
          {
            pts: [
              1828.93, -1148.89, 1838.78, -1152.1, 1847.53, -1156.58, 1855.55,
              -1161.98, 1864.02, -1172.35, 1875.5, -1187.26,
            ],
          },
          // the stop lines
          { pts: [1862.5, -1189.1, 1867.2, -1188.6], width: 0.5 },
          { pts: [1870.6, -1188.3, 1875.9, -1187.6], width: 0.5 },
          // the hatched box in front of the island
          { pts: [1867.77, -1196.06, 1875.33, -1194.81, 1874.88, -1193.19] },
          { pts: [1868.01, -1194.1, 1867.66, -1194.84, 1867.77, -1196.06] },
          { pts: [1868.2, -1194.3, 1869.7, -1195.6], width: 0.3 },
          { pts: [1870.3, -1194.0, 1871.9, -1195.3], width: 0.3 },
          { pts: [1872.6, -1193.7, 1874.2, -1194.9], width: 0.3 },
        ],
      },
      {
        area: qbEast.area,
        // (the triangle south-east of the hall's east portal is planted: lawn and a round bed, 2024 aerial; its kerb
        // along the bus lane 1.3 m further in than the survey's outline, clear of the lane's red paint)
        islands: replaceIsland(
          qbEast.islands,
          'island',
          PLANTED_TRIANGLE_AT,
          (il) => ({
            ...il,
            kind: 'planted',
            pts: [2727.88, -1776.38, ...il.pts.slice(2, -4), 2761.02, -1759.0],
          }),
        ),
        crosswalks: qbEast.crosswalks,
      },
      {
        // (its east edge out to the start ramp's south corner, before its north one at -2883.8 / 2014.97: the ramp's first
        // cross line over the bridge end is skewed, no gap left under its corner)
        area: highland.area.flatMap((v, i, a) =>
          i % 2
            ? []
            : a[i + 1] === 2014.97
              ? [-2882.95, 2022.1, v, a[i + 1]]
              : [v, a[i + 1]],
        ),
        islands: highland.islands,
        crosswalks: highland.crosswalks,
      },
    ],
    // ... and the rest of the street space beside it, paved under the street ribbons (none of it bare land)
    // the Kew Gardens interchange past the lidar box (south of z -2 060, east of x 3 080): the city's spot elevations
    // are the heights of its flyovers and of the roads on fill under them (NYC Open Data, aerial survey: top surface)
    spotTops: [
      [2880, 3400, -2320, -2060],
      [3080, 3400, -2060, -1850],
    ],
    // the Union Tpke fork and the Van Wyck ramp split south of it: each one deck, the branches side by side (the 2024
    // NYS orthophoto)
    splitDecks: [[2980, 3060, -2110, -2050]],
    streetSpace: {
      ...streetSpace,
      road: [
        ...streetSpace.road.filter(
          (u) => !STALE_ROADBED.some(([x, z]) => inPolygon(u.area, x, z)),
        ),
        ...streetSpaceCypress.road,
        ...streetSpace.walk.filter(onBridgeCorner),
      ],
      walk: [
        ...streetSpace.walk.filter((u) => !onBridgeCorner(u)),
        ...streetSpaceCypress.walk,
        ...forecourts,
      ],
      medians: [...streetSpace.medians, ...streetSpaceCypress.medians],
    },
    // its heights, baked (tests/rally/jackie-street-space-bake.test.ts: JACKIE_BAKE=1 makes the file again)
    streetSpaceBake: () =>
      readBin(new URL('./street-space-heights.bin', import.meta.url)),
    parks: [parkKew],
    bikeLanes: markings.lanes,
    // the two red bus lanes on Queens Blvd either side of the hall (2024 aerial)
    busLanes: [
      [2669.2, -1813.5, 2685.6, -1803.6, 2.9],
      [2733.2, -1777.6, 2748.2, -1769.0, 2.9],
    ],
    paintedMedians: markings.painted.filter(
      // (the white box in front of the exit 6 ramp's island: in its plaza's `lines`)
      (p) => !(p[0] === 1875.03 && p[1] === -1193.75),
    ),
    // Kew Gardens: concrete from both carriageways to the Jersey between them (NYS 2024 aerial, westbound video 0:28)
    pavedMedians: [{ from: 7540, to: 7640, width: 6.5 }],
    // the white chevron gore between the start ramp and Highland Blvd on their one bridge (NYS 2024 orthophoto: 0.5 m
    // at its west tip to 2 m at the nose; its edges on the two roads' pavement edges, the nose at the stage start)
    paintedGores: [
      // the exit 6 ramp's gore to its island at Metropolitan Ave (2024 aerial)
      [1863.9, -1177.8, 1868.6, -1184.4, 1867.0, -1185.2, 1866.4, -1184.6],
      [
        -2884.5, 2022.27, -2883, 2022.01, -2880, 2021.34, -2876, 2020.67, -2872,
        2020.05, -2868, 2019.42, -2864, 2018.76, -2860, 2018.15, -2856, 2017.52,
        -2852, 2016.82, -2849, 2016.2, -2846.5, 2015.54, -2844.81, 2014.98,
        -2844.41, 2015.86, -2844.81, 2016.74, -2846.5, 2017.11, -2849, 2017.61,
        -2852, 2018.16, -2856, 2018.83, -2860, 2019.42, -2864, 2019.89, -2868,
        2020.29, -2872, 2020.7, -2876, 2021.19, -2880, 2021.86, -2883, 2022.53,
      ],
    ],
    // Park Lane's bridge over the parkway at Union Tpke (NYS 2024 orthophoto): the crosswalks run across Union Tpke and
    // round the bridge's corners, the stop bars and lanes on the bridge itself
    tracedMarks: [
      {
        area: [
          2250, -1533, 2254, -1546, 2266, -1551, 2283, -1551, 2292, -1536, 2307,
          -1521, 2305, -1508, 2292, -1498, 2277, -1499, 2272, -1511, 2254,
          -1517,
        ],
        crosswalks: [
          [2260.2, -1538.6, 2267.4, -1543.6],
          [2261.2, -1533.8, 2267.5, -1523.8],
          [2275.0, -1544.3, 2285.2, -1537.8],
          [2296.0, -1526.0, 2303.2, -1518.8],
          [2279.5, -1511.0, 2285.3, -1503.4],
          [2291.3, -1502.9, 2301.7, -1513.3],
        ],
        lines: [
          { pts: [2279.7, -1529.8, 2286.0, -1534.3], width: 0.5 },
          { pts: [2285.5, -1519.8, 2279.2, -1514.8], width: 0.5 },
          { pts: [2283.2, -1531.8, 2290.5, -1522.8] },
          { pts: [2275.5, -1525.8, 2282.0, -1517.3] },
        ],
      },
    ],
    // the kerbed island between the lane beside the start and the stage road (NYC planimetric roadbed outline; Street
    // View before the 2025 work zone): mown grass, a concrete nose at the point ~20 m past the start, hatch either side
    kerbedIslands: [
      {
        // (its lane side 0.7 m off the lane's edge, the hatch there; its stage side 0.35 m off the stage road's)
        stations: [
          [151, -4.4, -12.2],
          [155, -4.4, -11.35],
          [160, -4.4, -10.3],
          [165, -4.4, -9.3],
          [170, -4.4, -8.3],
          [175, -4.4, -7.15],
          [180, -4.4, -6.6],
          [185, -4.4, -5.8],
          [190, -4.4, -5.2],
          [194.6, -4.45, -4.75],
          [195.6, -4.55, -4.6],
        ],
        nose: 5,
      },
    ],
    // One-off bridges (by the OSM ways beneath; each deck also covers the skewed footprint of the road below, walls
    // included): v1's 36 m minimum span, so the cut walls of the road below end under the decks at the abutments; the
    // videos show the roadside Jersey barrier carried over both as a concrete parapet
    // Cypress Hills St over the parkway (~1 990 m): one span, its deck from the USGS lidar (top 51.9 m, the cut's floor
    // 47 m beneath) and the NYC retaining walls ending at its corners; plain concrete, an arched underside, a low parapet
    // under a chain-link fence (drive video 1:39), sidewalks on both sides; NYC bridge list BIN 2230040, one span
    bridges: [
      {
        name: 'Cypress Hills St',
        ways: ['631895243', '631895241'],
        outline: [
          -1642.7, 635.4, -1627.4, 649.4, -1646.9, 661.6, -1668.6, 641.8,
        ],
        depth: [0.9, 2.2],
        parapet: 1.0,
        fence: 1.9,
        // the NYC planimetric sidewalks across the deck (north, south)
        walks: [3.7, 4.2],
      },
    ],
    decks: [
      // (none at ~2 760 m: the cemetery lanes Memory Road / Highland Way II end on the abutments of their old bridge over
      // the parkway, 4.8 m over it - NOAA 2017 lidar, NYS 2024 aerial, drive video 2:07-2:09; network-patches.json)
      // both carriageways over Forest Park Drive at ~40 degrees (OSM bridge 3 549-3 586 m; drive video 2:54-2:56)
      { under: ['5700267'], length: 36, parapet: 'jersey' },
      // both carriageways over Forest Park Drive (OSM bridge 4 252-4 310 m): one structure, the median
      // barrier runs on over it, a concrete Jersey on the outer edges (drive video 3:22-3:23)
      {
        under: ['682644807'],
        length: 58,
        median: true,
        parapet: 'jersey',
      },
    ],
  }),
  // (the city's record of each: year, class, floors, roof colour and, near the road, its 3-D shape)
  buildings: withLots(buildingsFromData(data.buildings), lots, shapes3d, roofs),
  horizon: horizon as HorizonDef,
  terrain: {
    baseHeight: 0,
    heightmap: { ...heightmap, offset: START_HEIGHT },
    layers: [{ scale: 22, amplitude: 0.12, octaves: 2 }],
    edgeRise: 0,
    rockSlope: [0.85, 1.25],
    flatAreas: [],
    pads: [...BANK_HOUSES.map(bankPad), startDrivePad(7.9)],
    lotYards: true,
  },
  landcover: {
    ...(data.landcover as Omit<LandcoverDef, 'splat' | 'fields'>),
    // Pine-needle carpet on the floor of the pine stands (world/ground-moisture.ts).
    needles: { pine: 1 },
    // the fountain park's lawn (the raster has it as bare / urban cells)
    paint: parkKew.lawn.map((poly) => ({ cover: 'grass', poly })),
    // [grass, dirt, rock, gravel]
    splat: {
      grass: [0.92, 0.06, 0.02, 0],
      shrub: [0.7, 0.25, 0.05, 0],
      pine: [0.6, 0.4, 0, 0],
      trees: [0.78, 0.2, 0.02, 0],
      orchard: [0.8, 0.2, 0, 0],
      urban: [0.4, 0.1, 0.32, 0.18],
      industrial: [0.05, 0.05, 0.4, 0.5],
      bare: [0.2, 0.5, 0.1, 0.2],
      water: [0.5, 0.5, 0, 0],
      vineyard: [0.3, 0.7, 0, 0],
      cemetery: [0.88, 0.1, 0.02, 0],
      crop: [0.9, 0.1, 0, 0],
      paved: [0.12, 0.08, 0.5, 0.3],
      open: [0.92, 0.06, 0.02, 0],
      // (lidar_canopy.py) under the parkway's woods: low green between the plants - the litter and dark humus lie under the
      // crowns only (the canopy texture), so a sunlit gap is not bare earth (drive video 3:12, 3:27-3:34); the mown verge
      woods: [0.72, 0.22, 0.06, 0],
      verge: [0.95, 0.03, 0.02, 0],
    },
  },
  lakes: data.lakes as LakeDef[],
  // The stage road: the route's control points; its height line, width, banking, structures come from the network.
  road: {
    groundRules: 'nyc',
    points: network.stage.cps.map(([x, z]) => [x, z] as [number, number]),
    // the run-out past the route's end (its own piece: the route's samples - the Queens Blvd tunnel - stay put)
    runout: network.stage.runout?.pts.map(
      ([x, z]) => [x, z] as [number, number],
    ),
    // the narrower pavement half (lanes + median shoulder) x 2: timing, autopilot, the off-stage line
    width: 7.6,
    shoulder: 0,
    ditch: 0,
    crown: 0,
    // (no baked tree-shadow blotches on the parkway past the sun's shadow maps)
    noCanopyShade: true,
    // NYC's worn asphalt, flags and paint from scans, with patches, manholes and potholes
    paving: 'nyc',
    smoothing: 120,
    maxGrade: 0.07,
    gradeSmoothing: 50,
    surface: 'tarmac',
    texture: 'road_parkway',
  },
  // Every crown of the lidar within 110 m of the parkway from 1 000 to 5 600 m, where it stands (scripts/realmap/
  // lidar_canopy.py): Forest Park, Highland Park and the cemeteries' oaks, beeches and locusts up to 25 m, evergreens
  // among the graves. The generated woods stay beyond that band (`trees` cover); inside it the cover is `woods`.
  // where our carriageway's edge is an open kerb (no rail since edge pass 1), the trees keep the mown verge clear as the
  // rail's line did (the drive video: grass to the woods' edge, no trunk at the kerb)
  treeSetback: [
    [1125, 1205],
    [1400, 1505],
    [1880, 1950],
    [3610, 3855],
    [3895, 3955],
    [4345, 4610],
    [4713, 4743],
    [4990, 5115],
    [5485, 5555],
  ].map(([from, to]) => ({ from, to, dist: 2.5, fade: 5 })),
  realTrees: {
    trees: [...canopy.trees, ...canopyKew.trees],
    surveyed: streetTrees,
    // (where a street's sidewalk or a wall's end takes a tree or leaves one standing, the count goes on as if nothing
    // changed: the forest keeps its trees' shapes)
    poseFrom: [
      { tree: 0, number: 2773 },
      { tree: 200, number: 2891 },
      { tree: 746, number: 3283 },
      { tree: 3920, number: 5976 },
      { tree: 4077, number: 6086 },
      { tree: 4196, number: 6167 },
      { tree: 4347, number: 6294 },
      { tree: 4873, number: 6751 },
      { tree: 7085, number: 8595 },
      { tree: 7273, number: 8728 },
      { tree: 7373, number: 8802 },
      { tree: 7418, number: 8839 },
      { tree: 7456, number: 8871 },
      { tree: 7797, number: 9176 },
      { tree: 7824, number: 9202 },
      { tree: 8413, number: 9757 },
      { tree: 9057, number: 10345 },
      { tree: 9150, number: 10417 },
      { tree: 9572, number: 10695 },
      { tree: 9825, number: 10851 },
      { tree: 9920, number: 10924 },
      { tree: 10241, number: 11123 },
      { tree: 10318, number: 11170 },
    ],
    assets: {
      woods: ['oak_tree', 'locust_tree', 'hornbeam_tree', 'beech_tree'],
      verge: ['oak_tree', 'locust_tree', 'hornbeam_tree'],
      grass: ['oak_tree', 'locust_tree', 'beech_tree'],
      shrub: ['oak_tree', 'locust_tree', 'hornbeam_tree'],
      trees: ['oak_tree', 'locust_tree'],
      pine: ['pine_tree'],
      cemetery: [
        'pine_tree',
        'pine_tree',
        'cypress_tree',
        'oak_tree',
        'beech_tree',
      ],
      urban: ['pale_tree', 'locust_tree', 'oak_tree'],
      bare: ['locust_tree', 'oak_tree'],
      industrial: ['locust_tree'],
      paved: ['pale_tree'],
    },
    // (the tall crowns: species that are tall with slim trunks, not oaks blown up; no pale-barked planes in the woods -
    // the video has none)
    tall: {
      height: 18,
      assets: {
        woods: ['beech_tree', 'locust_tree', 'beech_tree', 'hornbeam_tree'],
        verge: ['beech_tree', 'locust_tree'],
        grass: ['beech_tree', 'locust_tree'],
        cemetery: ['beech_tree', 'locust_tree', 'tall_black_pine'],
        urban: ['pale_tree', 'locust_tree'],
      },
    },
    minRoadDist: 2.5,
    minPathDist: 1.5,
    scale: [0.4, 1.8],
    // (the open parkland's trees - mown verge, lawns, the cemeteries - are big single specimens: few crowns there, each
    // one broad; drive video 1:48-1:52, 2:23-2:26)
    coverScale: {
      verge: [0.85, 1.9],
      grass: [0.85, 1.9],
      cemetery: [0.8, 1.8],
    },
    tilt: 1.5,
    sink: 0.2,
    // (upright trunks: the crowns spread over the right lane, the trunks barely lean - drive video)
    lean: { deg: [0, 3], within: 12 },
    // (no low limbs in the lanes: a tree standing below a fill or a deck - 82nd Rd, 5 020-5 040 - has its crown at the
    // road's height; the parkway's trees are cut back over the lanes, the crowns spread over them high up)
    crownClear: 0,
    // (on the 82nd Rd fill the crowns below reach over the right lane at a chase camera's height)
    crownClearHigh: [{ from: 4995, to: 5035, height: 7 }],
  },
  // Park lawns and mown verges: short and even, a little longer grass in the unmown corners.
  grassCover: {
    mown: 1.5,
    turf: { height: 0.09, tufts: 0.1, shade: 0.5 },
    mix: {
      forbs: 0.15,
      flowers: 0.1,
      spikes: 0.15,
      uneven: 0.6,
      fine: 0.8,
      straw: 0.25,
    },
  },
  scatter: [
    {
      asset: 'oak_tree',
      cover: ['trees'],
      density: 12,
      minRoadDist: 3.2,
      maxSlope: 0.7,
      scale: [0.8, 1.35],
      tilt: 3,
      sink: 0.25,
    },
    {
      asset: 'birch_tree',
      cover: ['trees'],
      density: 3,
      minRoadDist: 3.2,
      mask: { scale: 200, threshold: 0.1 },
      scale: [0.8, 1.2],
      tilt: 3,
      sink: 0.25,
    },
    {
      asset: 'pine_tree',
      cover: ['trees', 'pine'],
      density: 3,
      minRoadDist: 3.5,
      mask: { scale: 260, threshold: 0.3 },
      scale: [0.7, 1.1],
      tilt: 2,
      sink: 0.3,
    },
    {
      asset: 'bush',
      cover: ['trees', 'woods'],
      density: 6,
      minRoadDist: 2,
      scale: [0.8, 1.4],
      sink: 0.1,
    },
    // The cemetery stretch's raised median bed (`medianBeds`): low plants on it, none on the old pier's pad (aerial).
    {
      asset: 'pack_bush',
      density: 400,
      minRoadDist: 0.9,
      maxRoadDist: 12,
      minPathDist: 1,
      along: [
        [2690, 2752],
        [2778, 2845],
      ],
      mask: { scale: 8, threshold: -0.2 },
      scale: [0.4, 0.7],
      sink: 0.1,
    },
    // Industrial yards: pallet stacks, drums, crates, IBC tanks and a parked stacker (SimReady props), in clusters.
    {
      asset: 'pallet_stack',
      cover: ['industrial'],
      density: 1.6,
      minRoadDist: 4,
      minPathDist: 3,
      mask: { scale: 30, threshold: 0.0 },
      scale: [1, 1],
    },
    {
      asset: 'drum',
      cover: ['industrial'],
      density: 1.2,
      minRoadDist: 4,
      minPathDist: 3,
      mask: { scale: 30, threshold: 0.05 },
      scale: [1, 1],
    },
    {
      asset: 'crate',
      cover: ['industrial'],
      density: 0.35,
      minRoadDist: 4,
      minPathDist: 3,
      mask: { scale: 30, threshold: 0.1 },
      scale: [1, 1],
    },
    {
      asset: 'ibc_tank',
      cover: ['industrial'],
      density: 0.2,
      minRoadDist: 4,
      minPathDist: 3,
      mask: { scale: 30, threshold: 0.1 },
      scale: [1, 1],
    },
    {
      asset: 'forklift',
      cover: ['industrial'],
      density: 0.06,
      minRoadDist: 4,
      minPathDist: 3,
      mask: { scale: 30, threshold: 0.1 },
      scale: [1, 1],
    },
    {
      asset: 'oak_tree',
      cover: ['cemetery', 'grass'],
      density: 1.2,
      minRoadDist: 4,
      mask: { scale: 160, threshold: -0.05 },
      scale: [0.7, 1.15],
      tilt: 3,
      sink: 0.2,
    },
    {
      asset: 'pine_tree',
      cover: ['cemetery'],
      density: 0.8,
      minRoadDist: 4,
      scale: [0.6, 0.95],
      sink: 0.25,
    },
    // Street trees in the built-up grid.
    {
      asset: 'birch_tree',
      cover: ['urban'],
      density: 0.9,
      minRoadDist: 4,
      minPathDist: 2.5,
      scale: [0.7, 1],
      sink: 0.1,
    },
    {
      asset: 'rock_small',
      cover: ['trees', 'shrub', 'woods'],
      density: 0.6,
      minRoadDist: 1.4,
      scale: [0.6, 1.2],
      alignToGround: true,
      sink: 0.08,
    },
    {
      asset: 'spring_grass',
      cover: LAWN,
      density: 200,
      detail: true,
      minRoadDist: 1,
      maxSlope: 0.5,
      scale: [0.7, 1.3],
    },
    // the mown verge: an even short sward, few tufts on it (drive video)
    {
      asset: 'spring_grass',
      cover: ['verge'],
      density: 70,
      detail: true,
      minRoadDist: 1,
      maxSlope: 0.5,
      scale: [0.55, 0.9],
    },
    // ferns in drifts on the woods floor (Forest Park, video 3:27-3:34): unfurling in spring, dead bracken in autumn
    ...(
      [
        ['fern', ['spring'], [0.55, 0.8]],
        ['fern', ['summer'], [0.8, 1.15]],
        ['fern_autumn', ['autumn'], [0.8, 1.1]],
      ] as const
    ).map(([asset, season, scale]): ScatterRule => ({
      asset,
      season: [...season],
      cover: ['woods'],
      density: 30,
      detail: true,
      mask: { scale: 26, threshold: 0.1 },
      minRoadDist: 2,
      maxSlope: 0.45,
      scale: [scale[0], scale[1]],
      sink: 0.05,
    })),
    {
      asset: 'grass_tuft',
      cover: ['trees', 'pine', 'orchard'],
      density: 140,
      detail: true,
      minRoadDist: 1,
      scale: [0.7, 1.3],
    },
    // The lidar woods' understorey: shrubs and brambles under the crowns (video 3:27-3:32, 3:54-3:59).
    {
      asset: 'thicket_shrub',
      cover: ['woods'],
      density: 4,
      minRoadDist: 2,
      mask: { scale: 40, threshold: -0.1 },
      scale: [0.7, 1.2],
      sink: 0.15,
    },
    {
      asset: 'bramble_shrub',
      cover: ['woods'],
      density: 3,
      minRoadDist: 1.5,
      mask: { scale: 30, threshold: 0 },
      scale: [0.8, 1.3],
      sink: 0.1,
    },
    // Where the road cuts a wood: a closed belt of shrubs and young trees from the ground up along the verge (drive video
    // 2:56, 3:19, 3:51-4:02: no sky through the first 20 m). Denser than the shared `forestEdge`, and on the parkway's
    // cut / fill banks too (steeper than its 37 deg limit).
    ...forestEdge({
      woods: ['trees', 'pine'],
      young: ['birch_tree', 'oak_tree'],
      open: ['shrub'],
    }),
    ...(
      [
        ['thicket_shrub', 12, 1.6, 22, [0.9, 1.5]],
        ['hazelnut_tree', 5, 2.5, 24, [0.8, 1.3]],
        ['bush', 8, 1.4, 18, [0.8, 1.4]],
        ['bramble_shrub', 5, 1.4, 14, [0.9, 1.4]],
        ['hornbeam_tree', 1.6, 2.5, 22, [0.4, 0.7]],
        ['locust_tree', 1.2, 2.5, 22, [0.4, 0.7]],
        ['oak_tree', 1.2, 3, 22, [0.35, 0.55]],
      ] as const
    ).map(([asset, density, minRoadDist, maxRoadDist, scale]): ScatterRule => ({
      asset,
      cover: ['woods'],
      density,
      minRoadDist,
      maxRoadDist,
      mask: { scale: 22, threshold: -0.35, group: 13 },
      scale: [...scale],
      maxSlope: 0.55,
      lean: { deg: [0, 3], within: 12 },
      sink: 0.15,
    })),
    // the woods floor within sight of the road: windfall limbs, root flares, stumps and a few logs (at the END of the list:
    // a rule's index seeds its placement)
    ...forestFloor({
      woods: ['woods', 'trees', 'pine'],
      old: ['woods', 'trees'],
      trunkGap: 3.2,
    }),
    // thicker sward on the mown verge and the gore islands at the exits (the islands under the trees read bare and tan
    // with 70 cards / 100 m2)
    {
      asset: 'spring_grass',
      cover: ['verge'],
      density: 120,
      detail: true,
      minRoadDist: 0.8,
      maxSlope: 0.5,
      scale: [0.55, 0.95],
    },
    // grass in the lidar woods too: low green between the plants (the splat says so, the cards did not: only the generated
    // `trees` cover had tufts, so the floor near the exits and islands read as bare tan soil); thinner in autumn
    ...(
      [
        [['spring', 'summer'], 170],
        [['autumn'], 60],
      ] as const
    ).map(([season, density]): ScatterRule => ({
      asset: 'grass_tuft',
      season: [...season],
      cover: ['woods'],
      density,
      detail: true,
      mask: { scale: 9, threshold: -0.5 },
      minRoadDist: 1,
      maxSlope: 0.6,
      scale: [0.7, 1.2],
    })),
    // the open grass is not a carpet either: coarse tufts with a weed margin, patches of seeding grass on the slopes past
    // the mown strip and a few dry patches (summer; the mown strip itself keeps its even sward). After `forestFloor`: a
    // rule's index seeds its placement.
    {
      asset: 'grass_tuft',
      cover: ['grass', 'verge', 'shrub'],
      density: 36,
      detail: true,
      mask: { scale: 7, threshold: 0.05 },
      minRoadDist: 1.4,
      maxSlope: 0.6,
      scale: [0.8, 1.4],
    },
    {
      asset: 'tall_grass',
      season: ['summer', 'autumn'],
      cover: ['grass', 'shrub'],
      density: 45,
      detail: true,
      mask: { scale: 12, threshold: 0.2 },
      minRoadDist: 3,
      maxSlope: 0.6,
      scale: [0.9, 1.3],
    },
    {
      asset: 'dry_grass',
      season: ['summer'],
      cover: ['grass', 'verge', 'shrub'],
      density: 50,
      detail: true,
      mask: { scale: 9, threshold: 0.3 },
      minRoadDist: 1.6,
      maxSlope: 0.6,
      scale: [0.45, 0.85],
    },
  ],
  roadside: [
    // Tall twin-arm masts on the median barrier past the Queens Blvd tunnel (drive video 5:37-5:49).
    {
      asset: 'twin_lamp',
      every: 46,
      side: 'left',
      offset: 0.45,
      from: 7340,
      to: 7800,
      faceRoad: true,
    },
    // (the crowds are each stage's: stages.ts)
  ],
  // Signs on posts (drive video): the EXIT signs at the gore noses of exits 2-5 (1:07, 1:30, 2:44, 3:24), SPEED LIMIT
  // 45 (1:24, 3:33), curve warnings with their 25 MPH plates (1:03, 2:23)
  props: [
    ...(
      [
        [1098, -8.9, 0],
        [1734, -7.2, 1],
        [3291, -7.7, 2],
        [4373, -9.8, 3],
        [1578, -7.6, 4],
        [4597, -7.6, 4],
        [1050, -7.2, 5],
        [2990, -7.2, 5],
      ] as const
    ).map(([along, lateral, variant]) => ({
      asset: 'us_road_sign',
      along,
      lateral,
      variant,
      rotY: 180,
    })),
    // Curve chevrons (W1-8) on both carriageways, where the drive videos have them: rows on the outside of the cemetery
    // S-bends and of one bend each in Forest Park; none on the other bends
    ...chevronProps(
      {
        cps: network.stage.cps,
        widths: network.stage.widths,
        pave: STAGE_PAVE,
        // eastbound video 1:14-1:18 (median), 1:52-2:16 (the S-bends: right, median, right, median), 2:25-2:32 (median)
        rows: [
          { from: 1290, to: 1450, every: 40 },
          { from: 2326, to: 2454, every: 16 },
          { from: 2462, to: 2556, every: 16 },
          { from: 2588, to: 2685, every: 16 },
          { from: 2706, to: 2755, every: 16 },
          { from: 2929, to: 3059, every: 20 },
        ],
      },
      {
        cps: westbound.stage.cps,
        widths: westbound.stage.widths,
        pave: STAGE_PAVE,
        // westbound video 1:53-1:55 (median), 4:34-5:40 (the S-bends: right, right, median, right, median)
        rows: [
          { from: 1831, to: 1942, every: 40 },
          { from: 5006, to: 5151, every: 16 },
          { from: 5310, to: 5370, every: 16 },
          { from: 5383, to: 5474, every: 16 },
          { from: 5504, to: 5620, every: 16 },
          { from: 5627, to: 5746, every: 16 },
        ],
      },
    ),
  ],
  // Overhead signs: road names only, no shields; steel truss beams on lattice legs (drive videos 5:10, 5:41-5:46).
  overheadSigns: {
    lattice: true,
    slimLegs: true,
    signs: [
      // exit 2 (drive video 1:04), the exit 4 advance gantry with its winding-road warning (1:49), exit 4 a quarter mile
      // on (2:24) and at the exit (2:43)
      // over both carriageways (drive video 1:04): exit 3 advance on the left, exit 2 leaving ahead on the right; over the
      // other carriageway the parkway's end and exit 1 (opposite-lane video 7:09)
      {
        along: 1040,
        span: 'both',
        other: [
          {
            lines: ['Pennsylvania Ave', 'E New York Ave'],
            small: '1/2 MILE',
            foot: 'PARKWAY ENDS',
          },
          { tab: 'EXIT 1', lines: ['Bushwick Ave'], arrow: 'upRight' },
        ],
        boards: [
          { tab: 'EXIT 3', lines: ['Cypress Hills St'], small: '1¼ MILE' },
          {
            tab: 'EXIT 2',
            lines: ['Cypress Ave', 'Vermont Pl'],
            arrow: 'upRight',
          },
        ],
      },
      // the westbound Exit 1 advance gantry over the other carriageway only (opposite-lane video 6:45; none over this
      // carriageway in the drive video 1:04-1:14)
      {
        along: 1174,
        span: 'other',
        boards: [],
        other: [{ tab: 'EXIT 1', lines: ['Bushwick Ave'], small: '1/2 MILE' }],
      },
      // one truss over both carriageways in the opposite-lane video: over the other, exit 2 half a mile on and exit 3
      // leaving ahead (5:43, the 30 mph exit plate on the right) / exit 3 half a mile on (4:47)
      {
        along: 2231,
        span: 'both',
        boards: [
          { lines: [], winding: 25 },
          { tab: 'EXIT 4', lines: ['Forest Park Dr'], small: '1/2 MILE' },
        ],
        other: [
          {
            tab: 'EXIT 2',
            lines: ['Cypress Ave', 'Vermont Pl'],
            small: '1/2 MILE',
          },
          { tab: 'EXIT 3', lines: ['Cypress Hills St'], arrow: 'upRight' },
        ],
      },
      {
        along: 3015,
        span: 'both',
        boards: [
          { tab: 'EXIT 4', lines: ['Forest Park Dr'], small: 'RIGHT LANE' },
        ],
        other: [
          { tab: 'EXIT 3', lines: ['Cypress Hills St'], small: '1/2 MILE' },
        ],
      },
      {
        along: 3250,
        boards: [{ tab: 'EXIT 4', lines: ['Forest Park Dr'], arrow: 'right' }],
      },
      // Metropolitan Ave advance board (drive video 4:05): a right cantilever ~30 m before the NYAR rail bridge (OSM, 5 445 m).
      {
        along: 5410,
        span: 'cantilever',
        boards: [
          {
            tab: 'EXIT 6',
            lines: ['Metropolitan Ave', 'Queens Blvd'],
            small: '1/2 MILE',
          },
        ],
      },
      // The guide gantry in Kew Gardens (drive video 5:10): over the lane-start junction at Queens Blvd, where v1 has it.
      {
        along: 7094,
        span: 'both',
        // the other carriageway's exit 6 advance board (opposite-lane video 1:15)
        other: [
          { tab: 'EXIT 6', lines: ['Metropolitan Ave'], small: '1/4 MILE' },
        ],
        boards: [
          {
            tab: 'EXITS 8 E-W',
            lines: ['Grand Central Pkwy', 'Eastern Long Island'],
            small: '3/4 MILE',
            arrow: 'down',
          },
          {
            tab: 'EXIT 7',
            lines: ['Van Wyck Expwy', 'Bronx'],
            small: '1/4 MILE',
            arrow: 'right',
          },
        ],
      },
      // The second guide gantry, out of the Queens Blvd tunnel before the finish (v1's place).
      {
        along: 7433,
        boards: [
          { tab: 'EXITS 8 E-W', lines: ['Grand Central Pkwy'], arrow: 'down' },
          { tab: 'EXIT 7', lines: ['Van Wyck Expwy', 'Bronx'], arrow: 'right' },
        ],
      },
      // The split past the finish (drive video 5:41, ~160 m past the Queens Blvd tunnel exit): over the run-out.
      {
        along: 7655,
        boards: [
          {
            tab: 'EXIT 8 E',
            lines: ['Grand Central Pkwy', 'Eastern Long Island'],
            arrow: 'down',
          },
          {
            tab: 'EXIT 7',
            lines: ['Van Wyck Expwy', 'Bronx'],
            arrow: 'right',
          },
        ],
      },
    ],
  },
  country: 'us',
};
