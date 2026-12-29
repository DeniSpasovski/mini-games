import { forestEdge } from '../shared/forest-edge';
import { withProfile } from '../../world/v2/profiles';
import { buildingsFromData } from '../shared/real-map';
import type {
  PropPlacement,
  HorizonDef,
  LakeDef,
  LandcoverDef,
  MapDef,
  ScatterRule,
} from '../shared/types';
import type { NetworkData } from '../../world/v2/types';
import type { RoadSurveyData } from '../../world/v2/relief';
import data from './data.json';
import horizon from './horizon.json';
import network from './network.json';
// The stage road per metre from the lidar ground returns: height, both falls, driven width, canopy, low spots, draws
// (scripts/realmap/road_survey.py)
import survey from './road-survey.json';
import { rattlerInfo as info } from './info';
import { groundGrids } from '../shared/ground-bin';

/**
 * Rattler - a forest gravel road near Morris, south of Wellsboro, Pennsylvania, on the v2 road engine
 * (src/games/rally/world/v2/). The stage way follows the lidar centre line (`network.json`, `python
 * scripts/realmap/network.py scripts/realmap/rattler.json`); its surface - height, crown and falls, width, wheel
 * tracks, washboard, potholes in the low spots - comes from the lidar survey (`road-survey.json`, world/v2/relief.ts).
 * World (0, 0) = 41.6166 N, -77.3206 E; +X east, +Z south.
 */

// the height grids' values (1 m lidar tiles along the stage + the 10 / 50 m grids) are in ground.bin beside data.json
const heightmap = await groundGrids(
  data.heightmap,
  new URL('./ground.bin', import.meta.url),
);

/** The survey's datum (the stage start, ~352 m above sea level): y = 0 there. */
const START_HEIGHT = survey.datum;

/** The woods along the road: northern hardwoods with hemlock in the hollows (+ the painted stands below). */
/**
 * Trunks and stones stand this far from the gravel edge (m): the timber line of the onboards (the grass verge and its
 * ferns and saplings grow nearer).
 */
const TRUNK_GAP = 3.1;
/** The seeding grass's straw paled (the scans' gold reads orange beside July green). */
const STRAW: [number, number, number] = [1.08, 1.12, 1.5];
/** The meadow's seeding grass: green stalks under paler heads (the 1 899 m onboard). */
const MEADOW_STRAW: [number, number, number] = [0.95, 1.08, 1.15];
const WOODS = ['trees', 'beech', 'pine', 'hemlock', 'plantation', 'birch'];
/** October: the green grass cards dulled to the tired olive of the autumn verge (the cards have no autumn sheet). */
const AUTUMN_GRASS: [number, number, number] = [1.3, 0.92, 0.68];

/**
 * Brush beside the road from the lidar (road-survey.json `brushL` / `brushR`: the share of the cells 1 - 10 m from the
 * gravel holding growth 0.5 - 2.5 m up, per `brushStep` m, leaf-off): held over three steps, the stretches of each side at
 * or over `min` % (under `max`). The onboards agree: grass and fern verges on the climb and the plateau woods, walls of
 * young growth at 1 250 - 2 300, 4 100 - 4 300 and on the brow before the finish.
 */
function brushAlong(min: number, max = Infinity): [number, number, 1 | -1][] {
  const out: [number, number, 1 | -1][] = [];
  const step = survey.brushStep;
  for (const [side, v] of [
    [1, survey.brushL],
    [-1, survey.brushR],
  ] as const) {
    let from = -1;
    for (let i = 0; i <= v.length; i++) {
      const m =
        i < v.length
          ? (v[Math.max(0, i - 1)] + v[i] + v[Math.min(v.length - 1, i + 1)]) /
            3
          : NaN;
      const on = m >= min && m < max;
      if (on && from < 0) from = i;
      if (!on && from >= 0) {
        out.push([from * step, i * step, side]);
        from = -1;
      }
    }
  }
  return out;
}
/** The woody brush (not ferns, grass or trees): placed from the lidar, `brushAlong`. */
const BRUSH = new Set([
  'thicket_shrub',
  'bush',
  'bramble_shrub',
  'hazelnut_tree',
]);
/** Brush at or over this (%, lidar): the rule's density; under it a fifth of it (an odd shrub in the ferns). */
const BRUSHY = 12;
const BRUSHY_ALONG = brushAlong(BRUSHY);
const SPARSE_ALONG = brushAlong(-Infinity, BRUSHY);
const byBrush = (r: ScatterRule): ScatterRule[] =>
  BRUSH.has(r.asset)
    ? [
        { ...r, along: BRUSHY_ALONG },
        { ...r, density: r.density / 5, along: SPARSE_ALONG },
      ]
    : [r];

/** The stage line's points and their metres (the road's own control points). */
const LINE = network.stage.cps.map(([x, z]) => [x, z] as [number, number]);
const ALONG = LINE.reduce<number[]>(
  (a, p, i) =>
    a.concat(
      i
        ? a[i - 1] + Math.hypot(p[0] - LINE[i - 1][0], p[1] - LINE[i - 1][1])
        : 0,
    ),
  [],
);
/**
 * A strip of land beside the stage road from `from` to `to` metres, `near`..`far` m off its centre on one side (left
 * of travel = +1): a polygon [x, z, ...] for `landcover.paint`.
 */
function beside(
  from: number,
  to: number,
  side: 1 | -1,
  near = 4,
  far = 90,
): number[] {
  const inner: number[][] = [];
  const outer: number[][] = [];
  for (let i = 0; i < LINE.length; i++) {
    if (ALONG[i] < from || ALONG[i] > to) continue;
    const a = LINE[Math.max(0, i - 1)];
    const b = LINE[Math.min(LINE.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    // left of travel: (tz, -tx) with +Z south
    const nx = ((b[1] - a[1]) / l) * side;
    const nz = (-(b[0] - a[0]) / l) * side;
    inner.push([LINE[i][0] + nx * near, LINE[i][1] + nz * near]);
    outer.push([LINE[i][0] + nx * far, LINE[i][1] + nz * far]);
  }
  return [...inner, ...outer.reverse()].flat();
}
/** A strip on both sides. */
const both = (from: number, to: number, near?: number, far?: number) => [
  beside(from, to, 1, near, far),
  beside(from, to, -1, near, far),
];
/** The road's heading over a stretch (rad, the planted rows run along it). */
function heading(from: number, to: number): number {
  const i = ALONG.findIndex((a) => a >= from);
  const j = Math.max(
    i + 1,
    ALONG.findIndex((a) => a >= to),
  );
  return Math.atan2(LINE[j][1] - LINE[i][1], LINE[j][0] - LINE[i][0]);
}

/** A tree by the road with a small plain sign nailed to it, facing the oncoming cars (`forest_sign` 0-3). */
function onTree(
  along: number,
  lateral: number,
  variant: number,
): PropPlacement[] {
  return [
    // (beech variant 3: a straight trunk, about 0.28 m in radius at 1.7 m; the plate on its near side)
    { asset: 'beech_tree', along, lateral, scale: 1, variant: 3 },
    { asset: 'forest_sign', along: along - 0.29, lateral, rotY: 180, variant },
  ];
}

/** Covers of the woods: a tree line facing anything else (meadow, wet meadow, young growth, water) is a first row. */
const DEEP_WOODS = ['trees', 'beech', 'pine', 'hemlock', 'plantation', 'birch'];
/**
 * The woods' tall trees (not the meadows' lone ones) keep 30 % past 40 m from the road and from every open side: the
 * flat stand is seen only through its first rows, and its hidden depth costs GPU time (rally DETAILS.md, Performance
 * rules). 40 m = the stage's reset (game/stage.ts CUT_MAX): no driver reaches a thinned stand. Past 40 m from the road a tree line
 * keeps its first 15 m (about three rows) as trees, the rest are impostors (the meadows' cost).
 */
const DEEP = { from: 40, keep: 0.3, woods: DEEP_WOODS, rows: 15 };
/** The tall woods' and the plantation's rules thinned deep in the stand (`ScatterRule.deep`). */
function thinWoods(rules: ScatterRule[]): ScatterRule[] {
  return rules.map((r) =>
    /_tree$|^(white|plantation)_pine$/.test(r.asset) &&
    r.maxRoadDist === undefined &&
    r.cover?.every((c) => DEEP_WOODS.includes(c))
      ? { ...r, deep: DEEP }
      : r,
  );
}

export const rattlerMap: MapDef = {
  ...info,
  // (stage card: closed forest from above hides the 248 m of climb and the narrow gravel; trees turn one by one in autumn)
  previewCard: {
    shade: 1,
    road: 5,
    variants: true,
    crowns: 1.35,
    turned: 0.67,
    // (white pine discs read teal-blue from above: a muted green a little lighter than the hemlock's)
    colorAs: { white_pine: '#384836' },
  },
  network: withProfile('network', {
    data: network as unknown as NetworkData,
    pack: 'pa-forest',
    surveyed: {
      data: survey as unknown as RoadSurveyData,
      y0: 0,
      seed: info.seed,
      // (the grass verge is not a lawn: low grassy banks in stretches, hummocks, the inside of tight bends worn down)
      verge: 1,
      // fine packed grey-tan stone under a dusty skin, paler wheel tracks (the onboards at 302, 2,365); near white in
      // the sun on the plateau and through the first meadow, pale in the finish meadow, red-brown packed past the finish
      stone: {
        // (matched to the sunlit gravel of the onboard frames at 302, 1 899 and 2 365 m: a pale, nearly neutral grey-tan;
        // retuned under the physical daylight, which lights it brighter than the old look)
        grey: 0.7,
        bright: 1.1,
        tint: [1.02, 1.0, 0.95],
        fine: 1.7,
        relief: 0.55,
        // (the two packed tracks paler and smoother, the middle and the edges loose and stony: the onboards)
        tracks: 1.18,
        loose: 0.75,
        stretches: [
          [1600, 2060, 0.15, -0.2],
          [5440, 5560, 0.12, -0.1],
          [5660, 5800, -0.12, 1],
        ],
      },
    },
  }),
  buildings: buildingsFromData(data.buildings),
  horizon: horizon as HorizonDef,
  terrain: {
    baseHeight: 0,
    heightmap: { ...heightmap, offset: START_HEIGHT },
    // (a broad swell, and hummocks a few metres across: the floor is not a sheet)
    layers: [
      { scale: 18, amplitude: 0.15, octaves: 2 },
      { scale: 3.2, amplitude: 0.07, octaves: 2 },
    ],
    // Shale chips at the foot of the cut banks, in patches; hollows and bank feet a shade darker.
    rubble: { at: 'banks', cover: 0.45 },
    bankShade: 0.6,
    edgeRise: 0,
    rockSlope: [0.9, 1.3],
    flatAreas: [],
  },
  landcover: {
    ...(data.landcover as Omit<LandcoverDef, 'splat' | 'fields'>),
    // hemlock stands: needle patches among moss and ferns (a full needle carpet reads orange in July sun)
    needles: { pine: 1, hemlock: 0.5, plantation: 1 },
    // What is where along the road (lidar canopy, research notes): hemlock stands left 1 000-1 250 and right 1 300-1 650;
    // the reclaimed mine meadows (1 870-2 060 both sides, on the left to 2 450, 5 440-5 560 at the finish); planted
    // evergreens in rows (right 3 200-3 300, both sides 3 420-3 600) and young ones past the finish (5 560-5 700).
    paint: [
      ...[beside(1000, 1250, 1), beside(1300, 1650, -1)].map((poly) => ({
        cover: 'hemlock',
        poly,
        over: ['trees', 'beech', 'pine'],
      })),
      // (the first meadow lies in a closed forest: the tree line 40 - 100 m out, forest on every horizon, the 1 899 m
      // onboard)
      ...[...both(1840, 2090, 50, 700), beside(2060, 2480, 1, 50, 600)].map(
        (poly) => ({ cover: 'trees', poly }),
      ),
      ...[
        beside(1870, 2060, 1, 4, 85),
        beside(1870, 2060, -1, 4, 60),
        beside(2060, 2450, 1, 4, 70),
        ...both(5440, 5470, 4, 120),
      ].map((poly) => ({ cover: 'meadow', poly })),
      // (the meadow's tree line is mixed: dark pointed hemlock and tall white pine among the broadleaf crowns)
      ...[
        beside(1880, 1950, 1, 85, 140),
        beside(2000, 2060, -1, 60, 110),
        beside(2200, 2290, 1, 70, 120),
        // (the 1 899 m onboard: dark pointed conifers all along the far tree line)
        beside(1840, 1880, -1, 60, 100),
        beside(1960, 2000, -1, 60, 105),
        beside(2090, 2200, 1, 70, 120),
        beside(1850, 1880, 1, 85, 130),
        // (the far left tree line at 1 900: hemlock, not the white pine stand-ins - their pale bare boles read odd there)
        beside(1880, 1960, -1, 60, 100),
      ].map((poly) => ({ cover: 'hemlock', poly })),
      ...[beside(1950, 2010, 1, 85, 130), beside(2330, 2400, 1, 70, 115)].map(
        (poly) => ({ cover: 'whitepine', poly }),
      ),
      ...(
        [
          [beside(3200, 3300, -1, 5, 70), heading(3200, 3300)],
          ...both(3420, 3600, 5, 70).map((p) => [p, heading(3420, 3600)]),
        ] as [number[], number][]
      ).map(([poly, angle]) => ({
        cover: 'plantation',
        poly,
        angle,
        over: ['trees', 'beech', 'pine', 'grass'],
      })),
      ...both(5560, 5700, 4, 60).map((poly) => ({ cover: 'young', poly })),
      // (onboard videos) a dense dark hemlock group on the inside of the tight right at 3 626 and of the last right
      // over the crest (5 425-5 470, at the verge); tall white pines close by the road past the finish (5 580-5 600); pale
      // birches on the right about 4 340
      ...[beside(3595, 3665, -1, 3, 45), beside(5420, 5470, -1, 5.5, 30)].map(
        (poly) => ({ cover: 'hemlock', poly }),
      ),
      // (the brow: the survey has no canopy over the road 5 400 - 5 440 and the tree lines 3 - 4 m back; the 2021 onboard
      // at 5 407 shows open sky and young birch and brush, 6 - 12 m, not pole timber)
      ...[beside(5375, 5455, 1, 3, 45), beside(5375, 5425, -1, 3, 45)].map(
        (poly) => ({
          cover: 'regrowth',
          poly,
          over: [
            'trees',
            'beech',
            'pine',
            'hemlock',
            'birch',
            'grass',
            'shrub',
          ],
        }),
      ),
      // (the inside of the last right after the brow: the fast line cuts the verge, about 80 mph on the onboards; mown
      // grass, nothing hard within 2 m of the gravel)
      {
        cover: 'cutverge',
        poly: beside(5420, 5465, -1, 2, 5.5),
      },
      // (the finish meadow, 5 515 - 5 536 onboards: a wet old field - cattail and reed stalks to the verge on the left,
      // waist-high sedge on the right, low shrubs, young pines and birches, tall white pines by the road 5 580 - 5 600)
      ...[
        beside(5455, 5640, 1, 3.4, 110),
        beside(5470, 5640, -1, 3.4, 110),
      ].map((poly) => ({
        cover: 'wetmeadow',
        poly,
        over: ['meadow', 'young', 'trees', 'beech', 'pine', 'grass', 'shrub'],
      })),
      {
        cover: 'birch',
        poly: beside(4320, 4365, -1, 3, 25),
        over: ['trees', 'beech'],
      },
    ],
    // [grass, dirt, rock, gravel]
    splat: {
      grass: [0.9, 0.08, 0.02, 0],
      pasture: [0.9, 0.08, 0.02, 0],
      crop: [0.88, 0.12, 0, 0],
      shrub: [0.72, 0.24, 0.04, 0],
      // the forest floor in July: mostly green (moss, grass, seedlings) with leaf litter and a little soil, ferns over
      // it (detail scatter); bare soil only in patches
      trees: [0.78, 0.19, 0.03, 0],
      beech: [0.75, 0.22, 0.03, 0],
      pine: [0.4, 0.58, 0.02, 0],
      orchard: [0.8, 0.2, 0, 0],
      urban: [0.5, 0.15, 0.2, 0.15],
      industrial: [0.1, 0.1, 0.4, 0.4],
      bare: [0.2, 0.5, 0.2, 0.1],
      water: [0.5, 0.5, 0, 0],
      vineyard: [0.3, 0.7, 0, 0],
      cemetery: [0.9, 0.08, 0.02, 0],
      hazelnut: [0.7, 0.3, 0, 0],
      // (needles and moss under the hemlock, ferns over it: no bare soil)
      hemlock: [0.7, 0.28, 0.02, 0],
      plantation: [0.5, 0.48, 0.02, 0],
      // (40 % uncut seeding grass: `groundTint.crop`)
      meadow: [0.55, 0.05, 0, 0],
      // (half the ground under last year's straw and dead stalks, damp dark soil between)
      wetmeadow: [0.48, 0.1, 0, 0],
      young: [0.85, 0.14, 0.01, 0],
      regrowth: [0.86, 0.13, 0.01, 0],
      cutverge: [0.95, 0.05, 0, 0],
      whitepine: [0.8, 0.18, 0.02, 0],
      birch: [0.78, 0.19, 0.03, 0],
    },
  },
  lakes: data.lakes as LakeDef[],
  // The stage road: the lidar centre line; its height, falls, width and relief come from the network + survey.
  road: {
    points: LINE,
    // (the driven gravel, survey median: timing, autopilot, the off-stage line; the terrain splat under it)
    width: 4.6,
    shoulder: 0,
    ditch: 0,
    crown: 0,
    smoothing: 20,
    maxGrade: 0.16,
    gradeSmoothing: 20,
    surface: 'gravel',
    texture: 'road',
    // (the onboards: a band of loose stones straight into grass, ferns or leaf litter; no bare earth shoulder)
    cleanVerge: true,
  },
  // Flat closed forest: past 250 m the trees stand behind the first rows (the meadows' tree lines are 40 - 100 m out);
  // the far forest takes over there.
  forestDistance: 250,
  // Lush July grass (an old field here stands 0.3 - 0.9 m): a mown strip along the gravel, then clumps of timothy, loose
  // plumes, leafy forbs and white flowers; short under the crowns.
  grassCover: {
    density: 1.15,
    mown: 2,
    turf: { height: 0.22, tufts: 0.15, shade: 0.6 },
    mix: { forbs: 0.3, flowers: 0.25, spikes: 0.45, uneven: 0.85 },
  },
  scatter: thinWoods([
    // Northern hardwoods: tall pole timber of beech, maple (beech stands in), oak and birch, thin straight trunks with
    // their crowns 15 - 25 m up and open underneath (the onboard at 300 m); hornbeam only as the young growth below.
    // The tree line stands about a metre from the gravel (lidar median), the crowns open over the road (a fifth of it
    // under canopy): a sky corridor.
    ...(
      [
        ['beech_tree', 11, [1.45, 2]],
        ['oak_tree', 3, [1.35, 1.8]],
        ['birch_tree', 2, [1.2, 1.5]],
        ['hornbeam_tree', 3, [0.6, 0.95]],
      ] as const
    ).map(([asset, density, scale]): ScatterRule => ({
      asset,
      cover: ['trees', 'beech'],
      density,
      minRoadDist: TRUNK_GAP,
      maxSlope: 0.85,
      scale: [scale[0], scale[1]],
      tilt: 2,
      lean: { deg: [0, 3], within: 8 },
      sink: 0.25,
    })),
    // hemlock in the hollows and on the cool slopes (dark conifer clumps through the hardwoods)
    {
      asset: 'hemlock_tree',
      cover: ['trees', 'beech', 'pine'],
      density: 3,
      minRoadDist: TRUNK_GAP,
      maxSlope: 0.85,
      mask: { scale: 140, threshold: 0.2 },
      scale: [0.85, 1.3],
      tilt: 2,
      sink: 0.3,
    },
    // the hemlock stands: closed, dark, few hardwoods, a white pine standing over them here and there
    {
      asset: 'white_pine',
      cover: ['pine', 'hemlock'],
      density: 1.5,
      minRoadDist: TRUNK_GAP,
      maxSlope: 0.9,
      scale: [0.95, 1.15],
      tilt: 2,
      sink: 0.3,
    },
    {
      asset: 'hemlock_tree',
      cover: ['pine', 'hemlock'],
      density: 13,
      minRoadDist: TRUNK_GAP,
      maxSlope: 0.9,
      scale: [0.85, 1.35],
      tilt: 2,
      sink: 0.3,
    },
    {
      asset: 'beech_tree',
      cover: ['hemlock'],
      density: 2,
      minRoadDist: TRUNK_GAP,
      scale: [0.85, 1.3],
      tilt: 2,
      sink: 0.25,
    },
    // white pines standing over the finish meadow; pale birches
    {
      asset: 'white_pine',
      cover: ['whitepine'],
      density: 5,
      minRoadDist: 3,
      scale: [1, 1.3],
      tilt: 2,
      sink: 0.3,
    },
    {
      asset: 'birch_tree',
      cover: ['birch'],
      density: 12,
      minRoadDist: TRUNK_GAP,
      scale: [0.9, 1.3],
      tilt: 2,
      sink: 0.2,
    },
    // the cut banks above the road: ferns, forbs, brush and saplings cover them (video at 300 m: no bare bank)
    ...(
      [
        ['thicket_shrub', 10, [0.8, 1.3]],
        ['bush', 8, [0.8, 1.3]],
        ['bramble_shrub', 4, [0.8, 1.2]],
        ['hazelnut_tree', 3, [0.7, 1.1]],
      ] as const
    )
      .map(([asset, density, scale]): ScatterRule => ({
        asset,
        cover: ['trees', 'beech', 'hemlock', 'birch'],
        density,
        minRoadDist: asset === 'hazelnut_tree' ? 2 : 1,
        maxRoadDist: 14,
        minSlope: 0.45,
        maxSlope: 1.5,
        mask: { scale: 18, threshold: -0.3 },
        scale: [scale[0], scale[1]],
        alignToGround: false,
        sink: 0.2,
      }))
      .flatMap(byBrush),
    ...(
      [
        ['fern', ['spring'], [0.5, 0.8]],
        ['fern', ['summer'], [0.8, 1.2]],
        ['fern_autumn', ['autumn'], [0.8, 1.1]],
      ] as const
    ).map(([asset, season, scale]): ScatterRule => ({
      asset,
      season: [...season],
      cover: ['trees', 'beech', 'hemlock', 'birch'],
      density: 55,
      detail: true,
      minRoadDist: 0.4,
      maxRoadDist: 12,
      minSlope: 0.35,
      maxSlope: 1.5,
      scale: [scale[0], scale[1]],
      sink: 0.05,
    })),
    // saplings and young growth along the road under the tall timber, and ferns under the hemlock by the road (the
    // inside of the tight right at 3 626: no bare floor)
    {
      asset: 'young_tree',
      cover: ['trees', 'beech', 'hemlock'],
      density: 7,
      minRoadDist: 1.8,
      maxRoadDist: 20,
      mask: { scale: 30, threshold: -0.1 },
      scale: [0.6, 1.1],
      tilt: 3,
      sink: 0.1,
    },
    ...(
      [
        ['fern', ['spring'], [0.5, 0.8]],
        ['fern', ['summer'], [0.8, 1.2]],
        ['fern_autumn', ['autumn'], [0.8, 1.1]],
      ] as const
    ).map(([asset, season, scale]): ScatterRule => ({
      asset,
      season: [...season],
      cover: ['hemlock'],
      density: 40,
      detail: true,
      minRoadDist: 0.5,
      maxRoadDist: 15,
      maxSlope: 0.6,
      scale: [scale[0], scale[1]],
      sink: 0.05,
    })),
    // the undergrowth right up to the road in the hardwoods (onboards at 1 730 and 3 624): ferns and low brush from a
    // metre or two out, dense
    ...(
      [
        ['fern', ['spring'], [0.45, 0.7], 80],
        ['fern', ['summer'], [0.65, 1], 80],
        ['fern_autumn', ['autumn'], [0.65, 0.95], 80],
        ['bush', ['spring', 'summer', 'autumn'], [0.5, 0.9], 6],
      ] as const
    )
      .map(([asset, season, scale, density]): ScatterRule => ({
        asset,
        season: [...season],
        cover: ['trees', 'beech', 'birch'],
        density,
        detail: asset !== 'bush',
        minRoadDist: 1,
        maxRoadDist: 10,
        maxSlope: 1.2,
        scale: [scale[0], scale[1]],
        sink: 0.05,
      }))
      .flatMap(byBrush),
    // the brow before the finish: young birch, saplings and brush 6 - 12 m, set 3 - 4 m back from the gravel (open sky)
    ...(
      [
        ['birch_tree', 6, [0.7, 1.2], 3.2],
        ['young_tree', 8, [1, 1.6], 2.5],
        ['thicket_shrub', 10, [0.8, 1.3], 1.5],
        ['bush', 8, [0.7, 1.2], 1.2],
      ] as const
    ).map(([asset, density, scale, gap]): ScatterRule => ({
      asset,
      cover: ['regrowth'],
      density,
      minRoadDist: gap,
      scale: [scale[0], scale[1]],
      tilt: 3,
      sink: 0.15,
    })),
    {
      asset: 'spring_grass',
      cover: ['regrowth', 'cutverge'],
      density: 200,
      detail: true,
      minRoadDist: 0.3,
      scale: [1, 1.6],
    },
    {
      asset: 'grass_tuft',
      cover: ['regrowth', 'cutverge'],
      density: 120,
      detail: true,
      minRoadDist: 0.2,
      scale: [0.8, 1.2],
    },
    // planted evergreens in rows along the road
    {
      asset: 'plantation_pine',
      cover: ['plantation'],
      density: 0,
      rows: { spacing: 2.6, rowSpacing: 3, jitter: 0.3, keep: 0.92 },
      minRoadDist: 2.5,
      scale: [0.85, 1.1],
      tilt: 1,
      sink: 0.3,
    },
    // young evergreens past the finish
    {
      asset: 'plantation_pine',
      cover: ['young'],
      density: 9,
      minRoadDist: 2,
      mask: { scale: 40, threshold: -0.2 },
      scale: [0.3, 0.6],
      tilt: 3,
      sink: 0.1,
    },
    // the mine meadows: open grass to the tree line, a few birches and scrub on the old fields
    {
      asset: 'birch_tree',
      cover: ['meadow', 'shrub'],
      density: 0.3,
      minRoadDist: 4,
      mask: { scale: 90, threshold: 0.3 },
      scale: [0.6, 1],
      tilt: 3,
      sink: 0.2,
    },
    {
      asset: 'scrub_bush',
      cover: ['meadow', 'shrub', 'young'],
      density: 1.2,
      minRoadDist: 2,
      mask: { scale: 50, threshold: 0.1 },
      scale: [0.7, 1.2],
      sink: 0.1,
    },
    {
      asset: 'rock_small',
      cover: WOODS,
      density: 0.8,
      minRoadDist: TRUNK_GAP,
      scale: [0.6, 1.3],
      alignToGround: true,
      sink: 0.08,
    },
    // the woodland floor within sight of the road: windfall limbs, root flares, old stumps and a few logs
    // (several scales of small things, not just ferns on a flat sheet)
    {
      asset: 'forest_branches',
      cover: WOODS,
      density: 7,
      detail: true,
      minRoadDist: 0.8,
      maxRoadDist: 22,
      scale: [0.7, 1.3],
      alignToGround: true,
      sink: 0.02,
    },
    {
      asset: 'forest_roots',
      cover: WOODS,
      density: 3,
      detail: true,
      minRoadDist: 1.2,
      maxRoadDist: 22,
      maxSlope: 0.5,
      scale: [0.8, 1.4],
      alignToGround: true,
      sink: 0.03,
    },
    {
      asset: 'forest_log',
      cover: WOODS,
      density: 0.9,
      // (a solid log 3 m long: its ends stay as far off the gravel as the trunks)
      minRoadDist: 5,
      maxRoadDist: 30,
      maxSlope: 0.25,
      scale: [0.6, 1.1],
      span: 1.45,
      sink: 0.08,
    },
    {
      asset: 'forest_stump',
      cover: WOODS,
      density: 0.6,
      minRoadDist: TRUNK_GAP,
      maxRoadDist: 30,
      scale: [0.8, 1.3],
      sink: 0.05,
    },
    // green forbs (nettle stands) in drifts at the wood's edge, out past the mown grass strip (the onboards: a bright
    // narrow strip at the stones, then weeds, ferns and saplings)
    {
      asset: 'green_weeds',
      season: ['summer'],
      cover: WOODS,
      density: 30,
      detail: true,
      mask: { scale: 9, threshold: 0.05 },
      minRoadDist: 1.8,
      maxRoadDist: 6,
      maxSlope: 0.5,
      scale: [0.8, 1.2],
    },
    // ferns carpet the hardwood floor (hay-scented fern) in drifts, dead bracken in autumn; few under the hemlock
    ...(
      [
        ['fern', ['spring'], [0.5, 0.8]],
        ['fern', ['summer'], [0.8, 1.2]],
        ['fern_autumn', ['autumn'], [0.8, 1.1]],
      ] as const
    ).map(([asset, season, scale]): ScatterRule => ({
      asset,
      season: [...season],
      cover: ['trees', 'beech'],
      density: 35,
      detail: true,
      mask: { scale: 30, threshold: -0.2 },
      minRoadDist: 0.6,
      maxSlope: 0.6,
      scale: [scale[0], scale[1]],
      sink: 0.05,
    })),
    // tufts on the hardwood floor; in autumn fewer (under the fallen leaves) and dulled
    {
      asset: 'grass_tuft',
      season: ['spring', 'summer'],
      cover: ['trees', 'beech', 'young'],
      density: 50,
      detail: true,
      minRoadDist: 0.3,
      scale: [0.6, 1.1],
    },
    {
      asset: 'grass_tuft',
      season: ['autumn'],
      cover: ['trees', 'beech', 'young'],
      density: 18,
      detail: true,
      minRoadDist: 0.3,
      scale: [0.6, 1.1],
      tint: AUTUMN_GRASS,
    },
    // the grass strip along the gravel (mown by the graders, short and thin in the onboards): green to the stones, its edge wandering 0.15 - 0.6 m off the
    // gravel (two clump fields, one the other's gaps), single tufts and loose stones in the stone band
    ...(
      [
        ['grass_tuft', 260, [0.5, 0.8]],
        ['spring_grass', 200, [0.6, 1]],
      ] as const
    ).flatMap(([asset, density, scale]): ScatterRule[] =>
      (
        [
          [0.15, false, false],
          [0.6, true, false],
          [0.15, false, true],
          [0.6, true, true],
        ] as const
      ).map(([gap, invert, autumn]) => ({
        asset,
        // (still green in October, but tired)
        season: autumn ? ['autumn'] : ['spring', 'summer'],
        ...(autumn ? { tint: AUTUMN_GRASS } : {}),
        cover: WOODS,
        density,
        detail: true,
        mask: { scale: 4, threshold: 0, invert, group: 7 },
        minRoadDist: gap,
        maxRoadDist: 3,
        scale: [scale[0], scale[1]],
      })),
    ),
    ...([false, true] as const).map((autumn): ScatterRule => ({
      asset: 'grass_tuft',
      season: autumn ? ['autumn'] : ['spring', 'summer'],
      ...(autumn ? { tint: AUTUMN_GRASS } : {}),
      cover: [...WOODS, 'meadow', 'wetmeadow', 'regrowth', 'cutverge', 'grass'],
      density: 8,
      detail: true,
      minRoadDist: -0.1,
      maxRoadDist: 0.2,
      scale: [0.4, 0.7],
    })),
    {
      asset: 'rock_small',
      cover: [...WOODS, 'meadow', 'wetmeadow', 'regrowth', 'cutverge', 'grass'],
      density: 25,
      minRoadDist: -0.3,
      maxRoadDist: 0.4,
      scale: [0.25, 0.5],
      alignToGround: true,
      sink: 0.03,
    },
    // the open grass: green, a few pale straw seed heads (July: no orange tussocks, video notes item 8)
    {
      asset: 'spring_grass',
      cover: ['grass', 'pasture', 'shrub', 'crop'],
      density: 150,
      detail: true,
      minRoadDist: 0.4,
      maxSlope: 0.6,
      scale: [1.2, 1.8],
    },
    {
      asset: 'tall_grass',
      cover: ['grass', 'pasture', 'shrub', 'crop'],
      density: 18,
      detail: true,
      mask: { scale: 14, threshold: 0.15 },
      minRoadDist: 0.6,
      maxSlope: 0.6,
      scale: [1, 1.4],
      tint: STRAW,
    },
    // July meadow: lush knee to waist high green grass, pale seed heads over it here and there (the 1 899 m onboard)
    {
      asset: 'spring_grass',
      cover: ['meadow', 'grass'],
      density: 300,
      detail: true,
      minRoadDist: 0.4,
      maxSlope: 0.6,
      // (0.6 - 1.4 m: knee to waist high)
      scale: [2, 2.8],
    },
    {
      asset: 'tall_grass',
      cover: ['meadow'],
      density: 90,
      detail: true,
      mask: { scale: 16, threshold: 0.15 },
      minRoadDist: 0.6,
      maxSlope: 0.6,
      scale: [1.2, 1.6],
      tint: MEADOW_STRAW,
    },
    // past the near-road boost (20 m) the meadow keeps a dense field of tall grass cards out to the tree line
    // (about half the far clumps in seed: the 1 899 m frame's meadow top reads tan straw over green)
    {
      asset: 'spring_grass',
      cover: ['meadow'],
      density: 420,
      detail: true,
      minRoadDist: 18,
      maxRoadDist: 90,
      maxSlope: 0.6,
      scale: [2.4, 3.2],
    },
    {
      asset: 'tall_grass',
      cover: ['meadow'],
      density: 380,
      detail: true,
      minRoadDist: 18,
      maxRoadDist: 90,
      maxSlope: 0.6,
      scale: [1.2, 1.6],
      tint: MEADOW_STRAW,
    },
    // the wet finish meadow: cattails and reeds (green with last year's straw stalks in July), sedge, low shrubs,
    // young pines and birches; a mown green strip along the gravel
    ...(
      [
        ['cattails', ['summer'], 90, 1.2, [0.9, 1.2]],
        ['reeds', ['summer'], 160, 1.4, [0.8, 1.1]],
        ['reeds_old', ['summer', 'spring'], 70, 1.2, [0.8, 1.1]],
        ['reeds_young', ['spring'], 140, 1.4, [0.8, 1.1]],
        ['cattails_dry', ['autumn'], 120, 1.2, [0.9, 1.2]],
        ['reeds_dry', ['autumn'], 160, 1.4, [0.8, 1.1]],
      ] as const
    ).map(([asset, season, density, gap, scale]): ScatterRule => ({
      asset,
      season: [...season],
      cover: ['wetmeadow'],
      density,
      detail: true,
      mask: { scale: 22, threshold: -0.25, group: 11 },
      minRoadDist: gap,
      maxSlope: 0.5,
      scale: [scale[0], scale[1]],
    })),
    // (sedge: the clumps between the stands, straw over green)
    {
      asset: 'tall_grass',
      cover: ['wetmeadow'],
      density: 220,
      detail: true,
      mask: { scale: 22, threshold: -0.25, group: 11, invert: true },
      minRoadDist: 0.9,
      maxSlope: 0.6,
      scale: [1.3, 1.8],
      tint: MEADOW_STRAW,
    },
    {
      asset: 'spring_grass',
      cover: ['wetmeadow'],
      density: 260,
      detail: true,
      // (past the mown strip along the gravel: the 5 488 m onboard)
      minRoadDist: 1.1,
      maxSlope: 0.6,
      scale: [1.6, 2.4],
    },
    {
      asset: 'grass_tuft',
      cover: ['wetmeadow'],
      density: 300,
      detail: true,
      minRoadDist: 0.15,
      maxRoadDist: 1.1,
      scale: [0.9, 1.3],
    },
    {
      asset: 'scrub_bush',
      cover: ['wetmeadow'],
      density: 4,
      minRoadDist: 3,
      mask: { scale: 30, threshold: 0 },
      scale: [0.5, 0.9],
      sink: 0.1,
    },
    {
      asset: 'plantation_pine',
      cover: ['wetmeadow'],
      density: 2.5,
      minRoadDist: 6,
      mask: { scale: 45, threshold: 0 },
      scale: [0.35, 0.8],
      tilt: 3,
      sink: 0.1,
    },
    {
      asset: 'birch_tree',
      cover: ['wetmeadow'],
      density: 0.8,
      minRoadDist: 8,
      mask: { scale: 60, threshold: 0.2 },
      scale: [0.5, 0.9],
      tilt: 3,
      sink: 0.2,
    },
    {
      asset: 'white_pine',
      cover: ['wetmeadow'],
      density: 0.3,
      minRoadDist: 25,
      scale: [0.9, 1.2],
      tilt: 2,
      sink: 0.3,
    },
    ...forestEdge({
      woods: ['trees', 'beech'],
      young: ['beech_tree', 'hornbeam_tree', 'birch_tree'],
      open: ['shrub', 'meadow'],
    }).flatMap((r) => (r.cover?.includes('trees') ? byBrush(r) : [r])),
    // the tall forbs past the mown strip, in drifts along the verge: nettle-like stands and flowering ones (white and
    // yellow heads; the onboards' 4 337 m verge). Last in the list, so the earlier rules keep their placement.
    ...(
      [
        ['green_weeds', 650, { scale: 9, threshold: 0, group: 13 }],
        ['flower_weeds', 400, { scale: 7, threshold: 0.1, group: 14 }],
      ] as const
    ).map(([asset, density, mask]): ScatterRule => ({
      asset,
      season: ['summer', 'autumn'],
      cover: [...WOODS, 'regrowth', 'grass', 'shrub', 'meadow'],
      density,
      detail: true,
      mask,
      minRoadDist: 1.3,
      maxRoadDist: 3.8,
      maxSlope: 0.6,
      scale: [0.8, 1.2],
    })),
    // the finish meadow's wall of stalks past the mown strip (the onboards at 5 488: cattails and reeds head high from
    // about 1.5 m off the gravel); the stands further out stay as thin as above
    ...(
      [
        ['reeds', 'summer', 1500],
        ['cattails', 'summer', 900],
        ['reeds_dry', 'autumn', 1500],
        ['cattails_dry', 'autumn', 900],
      ] as const
    ).map(([asset, season, density]): ScatterRule => ({
      asset,
      season: [season],
      cover: ['wetmeadow'],
      density,
      detail: true,
      minRoadDist: 1.5,
      // (a front row only: stands behind it are hidden, and each card drawn over another costs fill)
      maxRoadDist: 4.5,
      maxSlope: 0.5,
      scale: [0.6, 0.8],
    })),
    // The uncut grass at the wood's edge past the mown strip, knee high with seed heads over it, in stands (1 763 m and
    // 4 927 m onboards).
    ...(
      [
        ['spring_grass', 260, [1.4, 1.9]],
        ['tall_grass', 110, [0.8, 1.15]],
      ] as const
    ).map(([asset, density, scale]): ScatterRule => ({
      asset,
      season: ['summer', 'autumn'],
      cover: [...WOODS, 'regrowth', 'young', 'grass'],
      density,
      detail: true,
      mask: { scale: 13, threshold: -0.12, group: 15 },
      minRoadDist: 1.4,
      maxRoadDist: 6,
      maxSlope: 0.6,
      scale: [scale[0], scale[1]],
      ...(asset === 'tall_grass' ? { tint: MEADOW_STRAW } : {}),
    })),
  ]),
  // (low limbs over the gravel: the few trees that would hang into the cars' way take another pose)
  treeCrownClear: 1.2,
  // (a few big oaks and birches whose limbs at 4 - 6 m would reach across the gravel stand a few metres further back)
  treeCrownHigh: { height: 6, reach: 2 },
  // People only where the onboards show them: the meadow left of the road at 5,400 - 5,420 (cars parked in the grass),
  // the finish and the stop; a few at the start.
  roadside: [
    {
      asset: 'spectator',
      at: [5410],
      side: 'left',
      // (back among the young growth, as on the onboards)
      offset: 9,
      count: 9,
      spread: 18,
      depth: 6,
      faceRoad: true,
    },
    {
      asset: 'street_car',
      at: [5408],
      side: 'left',
      offset: 16,
      count: 3,
      spread: 16,
      faceRoad: true,
    },
    {
      asset: 'spectator',
      at: [30, 5540, 5730],
      side: 'both',
      offset: 3.5,
      count: 4,
      spread: 10,
      depth: 2,
      faceRoad: true,
    },
  ],
  // the tall lone pine left of the road in the first meadow (the 1 899 m onboard)
  props: [
    { asset: 'white_pine', along: 1988, lateral: 11, scale: 1.35 },
    // tall white pines close by the road past the finish (5 580 - 5 600 onboards)
    { asset: 'white_pine', along: 5578, lateral: 7.5, scale: 1.25 },
    { asset: 'white_pine', along: 5586, lateral: -6.5, scale: 1.35 },
    { asset: 'white_pine', along: 5594, lateral: 9, scale: 1.15 },
    { asset: 'white_pine', along: 5601, lateral: -10, scale: 1.3 },
    // the small plain signs of the onboards (video notes, objects): plates nailed to trees, markers and posts
    ...onTree(125, -3.6, 3),
    ...onTree(1760, 3.8, 0),
    ...onTree(2240, -3.7, 0),
    ...onTree(2320, -3.9, 1),
    ...onTree(2610, 3.7, 2),
    ...onTree(4380, -3.8, 0),
    { asset: 'forest_sign', along: 400, lateral: -3.2, rotY: 180, variant: 5 },
    { asset: 'marker_post_us', along: 1700, lateral: -3.1, rotY: 180 },
    { asset: 'forest_sign', along: 1920, lateral: -4.2, rotY: 180, variant: 5 },
    { asset: 'forest_sign', along: 4945, lateral: 4.4, rotY: 180, variant: 4 },
    { asset: 'forest_sign', along: 4946, lateral: -3.3, rotY: 180, variant: 5 },
    { asset: 'forest_sign', along: 4955, lateral: -3.4, rotY: 180, variant: 6 },
    { asset: 'forest_sign', along: 5785, lateral: 3.6, rotY: 180, variant: 7 },
    // short cut logs stacked beside the stop (the 5 760 m onboard): the shared log stack at 0.6 scale (2.4 m logs)
    {
      asset: 'log_stack',
      x: -1881.6,
      z: -1740,
      rotY: 100,
      scale: 0.6,
      variant: 1,
    },
  ],
  country: 'us',
  ambience: 'birds',
};
