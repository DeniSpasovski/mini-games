import type { SurfaceId } from '../../physics/surfaces';
import type { PackId, TagSet } from './types';

/**
 * Road engine v2 building blocks: cross-section templates (the "assembly" swept along a road) and the region packs that
 * pick one per OSM class. A template says what lies across the road from the reference line outwards (lanes, parking,
 * shoulders, kerb, tree lawn, sidewalk, verge), how it is painted, what guards it, how its height line is designed and
 * what happens where the land beside it is far above / below it (the daylight rule: a slope, or past `maxCut` /
 * `maxFill` a retaining wall). Everything else (meshes, terrain, physics surfaces, walls, props) derives from it.
 */

export type ElemKind =
  | 'lane'
  | 'parking'
  | 'shoulder'
  | 'kerb'
  | 'lawn'
  | 'sidewalk'
  | 'median'
  | 'verge';

/**
 * Mesh material of an element; `terrain` = no mesh (the terrain is shaped to it and painted by the splat); `gravel` = a
 * fine gravel ribbon on the terrain's own gravel (world/gravel-road.ts), its edges thinning out into the verge.
 */
export type ElemMat =
  'asphalt' | 'asphalt_hw' | 'asphalt_mw' | 'concrete' | 'terrain' | 'gravel';

export interface Elem {
  kind: ElemKind;
  /** Width (m). */
  w: number;
  /** Height of its top above the pavement edge it starts from (kerb, sidewalk: the kerb height). */
  rise: number;
  surface: SurfaceId;
  mat: ElemMat;
}

/** What a cut / fill beside the road becomes (Civil 3D's conditional daylight subassembly). */
export interface Daylight {
  /** Cut slope: horizontal run per metre of rise (1.5 = 1:1.5). */
  cut: number;
  /** Deeper cuts (m, land above the road edge) get a retaining wall. */
  maxCut: number;
  /** Fill slope: run per metre of drop. */
  fill: number;
  /** Higher fills (m) get a wall. */
  maxFill: number;
  wall: 'stone' | 'concrete';
  /** Wall face this far beyond the outer edge of the section (m). */
  wallOffset: number;
  /** On top of a cut wall: picket railing (old parkway), chain-link, or nothing. */
  fence: 'railing' | 'chainlink' | 'none';
  /**
   * Behind a cut wall's coping: 'lawn' = grass falling to the land behind (a village wall: a thin stone wall with the
   * earth it holds at its top), not the parkway's 3 m stone cap; `coping` = that wall's stone top (m deep).
   */
  cap?: 'lawn';
  coping?: number;
}

export type BarrierKind = 'jersey' | 'guard_rail';

export interface Template {
  id: string;
  /** Importance: the higher rank keeps its height at a junction, wins a merge, is drawn on top. */
  rank: number;
  laneW: number;
  /** Default travel lanes [with, against] the way direction ([n, 0] one-way). */
  lanes: [number, number];
  onewayLanes: number;
  /**
   * One-way: lanes past `onewayLanes` lie on the right of the others (a motorway's lane between an entry and the next
   * exit), the line stays in the middle of those. Centred on all of them it stepped half a lane where one is gained.
   * The value = the paved shoulder beside them (m), the slip road's own, which runs on along that lane.
   */
  gainRight?: number;
  /** Parking lane width (0 = no parking lanes). */
  parkW: number;
  /** Shoulder left / right of the travel lanes (m, paved). */
  shoulder: [number, number];
  /** Kerb height (0 = no kerb, the pavement edge meets the verge). */
  kerbH: number;
  lawnW: number;
  sidewalkW: number;
  /** Unpaved strip beyond everything (terrain at the section's outer height). */
  vergeW: number;
  /**
   * The verge is grass the scatter may grow on (a forest gravel road: grass and ferns to the stones); otherwise nothing
   * grows on the section's foot and a metre beyond it (sidewalks, kerbs).
   */
  vergePlants?: boolean;
  pave: ElemMat;
  /**
   * Under a map's own stage ribbon: paved in the stage road's tarmac where it lies beside it (a lane of the same road
   * widening at a junction), not a side road's tile.
   */
  stageTarmac?: boolean;
  surface: SurfaceId;
  /** Paint: motorway edge lines (yellow left, white right) / NYC street centre line. */
  edgeLines: boolean;
  /**
   * A two-way road's white solid edge lines on both sides, `edgeInset` m in from the pavement edge (German rural road:
   * the 12 cm narrow line, Schmalstrich).
   */
  edgeLinesTwoWay?: boolean;
  /** At a junction its edge lines run on round the corner into the next road's, where that has them too. */
  cornerLines?: boolean;
  edgeInset?: number;
  /** Length and spacing of `centreLine`'s dashes (m, default 6 every 18). */
  centreDash?: [number, number];
  /**
   * A motorway's lines where they are not the US ones (yellow left edge, 3 m dashes every 12 m): both edges white, their
   * width, the lane line's dash length and period (m).
   */
  carriagePaint?: {
    w: number;
    dashLen: number;
    dashEvery: number;
    /** The edge line beside an exit / acceleration lane: its width, dash length and period. */
    ramp?: [number, number, number];
  };
  /** A slip road running alongside lies this far over its own paving (m): on the hard shoulder, against the lane. */
  mergeOver?: number;
  /** Centre line: NYC double yellow, or a white dashed line (German Leitlinie: 6 m line, 12 m gap). */
  centreLine: 'double_yellow' | 'white_dashed' | 'none';
  /** Barrier on the left / right edge (none on a side that has a wall or a deck parapet). */
  barrier: [BarrierKind | undefined, BarrierKind | undefined];
  /**
   * The guard rails' build: undefined = the W-beam on plain posts; 'de' = a German course rail: two beams stacked on
   * Sigma posts every 2 m (the hill-climb double rail) with a spacer behind them, the free ends lowered into the ground over 12 m (side-road
   * mouths, the run's start and end) and a white delineator cap with a black band on a post every 50 m.
   */
  railStyle?: 'de';
  /**
   * Shade of the slab's side at a kerbless pavement edge (mesh-ways.ts `slabSkirt`; default 0.32, a city road's dark
   * cut
   * edge). A country road's worn asphalt edge meets the grass in the asphalt's own grey, no black outline.
   */
  skirtShade?: number;
  /**
   * The side roads, lanes and tracks meeting this stage road end at its edge, at its level (a country road's T
   * junctions), instead of being moved off it beside it (a parkway's streets, which never touch it).
   */
  atGrade?: boolean;
  /** Corner radius where it meets another road at a junction (m; default by class: 3 on a rural road, 9 on a highway). */
  cornerR?: number;
  daylight: Daylight;
  /** Vertical design: minimum vertical curve length (m), grade limit and how far the designed profile may leave the
   * ground (m; default by class in `profileTol`). */
  smoothing: number;
  maxGrade: number;
  tolerance?: number;
  /** Superelevation: max banking in bends (0 = none). */
  bank: number;
  /**
   * A two-way road banks too (a country road's superelevation: the outer half's crown turns up, then the whole
   * pavement leans to the inside of the bend up to `bank`); by default only one-way carriageways bank.
   */
  twoWayBank?: boolean;
  /**
   * A footpath / hiking trail: it never gets a retaining wall (earth banks only) and its bed is no road level for
   * another way's walls (a trail above a road's cut is part of the bank).
   */
  footpath?: boolean;
  /** Free height a structure over this road must leave (m, surface to soffit). */
  clearance: number;
  /** Deck look when this road crosses over something. */
  deck: 'stone' | 'concrete';
  /** Street lamps every n m (0 = none), on the sidewalk / verge. */
  lampEvery: number;
  /** Lamps on one side only (the right of the way's direction), `lampOff` m past the pavement edge (default: both
   * sides alternating, at the kerb side of the sidewalk / verge). */
  lampSide?: 'right';
  lampOff?: number;
  /** Barrier along the way's cut walls (none by default: the wall is the edge). */
  cutBarrier?: 'jersey';
  /**
   * The left (median) barrier stands only where the road beside it is SHARED_MEDIAN_REACH m away or more: closer, that
   * road's own median barrier is the one between them (the stage road's opposite carriageway).
   */
  sharedMedian?: boolean;
  /** Grade of its dip under a road crossing over it (default 6 %, or its maxGrade if less). */
  dipGrade?: number;
  /** The lamp asset (default `street_lamp`). */
  lampAsset?: string;
  /**
   * Dashed lane lines turn into a double solid white line where the way curves tighter than this radius (m), held
   * through the short straights between such curves (`solidLaneRuns`; drive videos: no lane changes in the bends).
   */
  solidLaneRadius?: number;
  /** Street trees in the lawn / sidewalk every n m (0 = none). */
  treeEvery: number;
  /**
   * How far the drawn terrain sinks under the pavement (m, default `SLAB_SINKS.asphalt`): a gravel road's ribbon carries
   * potholes and ruts deeper than the asphalt slab, so the 1 m terrain mesh must stay under them.
   */
  sink?: number;
  /** The narrowest a surveyed stage width may scale this pavement (default 0.6): a forest road narrows to one car. */
  minK?: number;
  /** Parked cars in the parking lanes (share of slots). */
  parked: number;
}

const STREET_DAYLIGHT: Daylight = {
  cut: 2,
  maxCut: 1.4,
  fill: 2,
  maxFill: 1.4,
  wall: 'concrete',
  wallOffset: 0.3,
  fence: 'none',
};

/** North Macedonian town streets and village lanes on a hillside: dug earth banks and tipped fills, a stone wall only
 * where a garden terrace stands higher than a storey. */
const MK_DAYLIGHT: Daylight = {
  cut: 1.2,
  maxCut: 5,
  fill: 1.5,
  maxFill: 5,
  wall: 'stone',
  wallOffset: 0.3,
  fence: 'none',
};

const BASE: Omit<Template, 'id'> = {
  rank: 3,
  laneW: 3.0,
  lanes: [1, 1],
  onewayLanes: 1,
  parkW: 2.4,
  shoulder: [0, 0],
  kerbH: 0.15,
  lawnW: 0,
  sidewalkW: 2.4,
  vergeW: 0.6,
  pave: 'asphalt',
  surface: 'asphalt_city',
  edgeLines: false,
  centreLine: 'double_yellow',
  barrier: [undefined, undefined],
  daylight: STREET_DAYLIGHT,
  smoothing: 40,
  maxGrade: 0.12,
  bank: 0,
  clearance: 4.6,
  deck: 'concrete',
  lampEvery: 34,
  treeEvery: 0,
  parked: 0.55,
};

/** A country road's slab side (`Template.skirtShade`): the worn asphalt edge, a shade darker than the top. */
const COUNTRY_SKIRT = 0.8;

const t = (id: string, o: Partial<Template>): Template => ({
  ...BASE,
  ...o,
  id,
});

/** The German state road away from the stage (`de_landstrasse_side`). */
const DE_SIDE: Partial<Template> = {
  skirtShade: COUNTRY_SKIRT,
  rank: 6,
  // (German country-road junctions: wide sweeping corners, state aerial at the stage's foot)
  cornerR: 12,
  laneW: 3,
  lanes: [1, 1],
  onewayLanes: 1,
  parkW: 0,
  shoulder: [0.25, 0.25],
  kerbH: 0,
  sidewalkW: 0,
  vergeW: 1.2,
  vergePlants: true,
  pave: 'asphalt',
  surface: 'tarmac',
  edgeLines: false,
  edgeLinesTwoWay: true,
  edgeInset: 0.25,
  centreLine: 'white_dashed',
  daylight: {
    cut: 1.5,
    maxCut: 5,
    fill: 2,
    maxFill: 5,
    wall: 'stone',
    // (village retaining walls: a thin stone top, grass behind it - not the parkway's wide cap)
    cap: 'lawn',
    coping: 0.35,
    wallOffset: 0.4,
    fence: 'none',
  },
  smoothing: 70,
  maxGrade: 0.12,
  lampEvery: 0,
  parked: 0,
};

/** Every template by id (`setTemplate` patches name them). */
export const TEMPLATES: Record<string, Template> = Object.fromEntries(
  [
    // The 1930s parkway: two lanes (3.6 m: the 2024 aerial reads 7.0-7.7 m between the painted lines), a concrete
    // median barrier, stone walls in the cuts, stone-faced bridges.
    t('nyc_parkway', {
      rank: 10,
      laneW: 3.6,
      lanes: [2, 0],
      onewayLanes: 2,
      parkW: 0,
      shoulder: [0.45, 0.75],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'asphalt_hw',
      surface: 'tarmac',
      edgeLines: true,
      centreLine: 'none',
      barrier: ['jersey', 'guard_rail'],
      daylight: {
        cut: 1.5,
        maxCut: 2.2,
        fill: 2,
        maxFill: 3,
        wall: 'stone',
        wallOffset: 0.6,
        fence: 'railing',
      },
      smoothing: 120,
      maxGrade: 0.07,
      bank: 0.07, // (the lidar: 4-7 % in the middle sweeps, `NetworkDef.falls` where surveyed)
      clearance: 4.6,
      deck: 'stone',
      // cobra-head lamps on the outer verge (drive videos: right side only, none on the median)
      lampEvery: 42,
      cutBarrier: 'jersey',
      lampSide: 'right',
      lampAsset: 'cobra_lamp',
      solidLaneRadius: 130,
      lampOff: 2.4,
      parked: 0,
    }),
    // The opposite carriageway beside the stage road: where the two run side by side the stage road's median barrier
    // is the shared one (it outranks this one, barrierRuns); where they part (a grass median, a median slab between
    // twin decks) this one has its own on the median edge (both carriageways alike: the stage runs either way).
    t('nyc_parkway_twin', {
      rank: 9,
      laneW: 3.6,
      lanes: [2, 0],
      onewayLanes: 2,
      parkW: 0,
      shoulder: [0.45, 0.75],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'asphalt_hw',
      surface: 'tarmac',
      edgeLines: true,
      centreLine: 'none',
      barrier: ['jersey', 'guard_rail'],
      sharedMedian: true,
      daylight: {
        cut: 1.5,
        maxCut: 2.2,
        fill: 2,
        maxFill: 3,
        wall: 'stone',
        wallOffset: 0.6,
        fence: 'railing',
      },
      smoothing: 120,
      maxGrade: 0.07,
      bank: 0.07,
      deck: 'stone',
      lampEvery: 42,
      cutBarrier: 'jersey',
      lampSide: 'right',
      lampAsset: 'cobra_lamp',
      solidLaneRadius: 130,
      lampOff: 2.4,
      parked: 0,
    }),
    // Modern expressway (Grand Central, Van Wyck): wide lanes and shoulders, concrete walls and barriers.
    t('nyc_highway', {
      rank: 9,
      laneW: 3.6,
      lanes: [3, 0],
      onewayLanes: 3,
      parkW: 0,
      shoulder: [0.9, 1.8],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'asphalt_hw',
      surface: 'tarmac',
      edgeLines: true,
      centreLine: 'none',
      barrier: ['jersey', 'guard_rail'],
      daylight: {
        cut: 2,
        maxCut: 2,
        fill: 2,
        maxFill: 2.5,
        wall: 'concrete',
        wallOffset: 0.5,
        fence: 'chainlink',
      },
      smoothing: 160,
      maxGrade: 0.05,
      bank: 0.04,
      clearance: 4.9,
      deck: 'concrete',
      lampEvery: 0,
      parked: 0,
    }),
    // Exit / entry ramps.
    t('nyc_ramp', {
      rank: 7,
      laneW: 3.6,
      lanes: [1, 0],
      onewayLanes: 1,
      parkW: 0,
      shoulder: [0.6, 1.0],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'asphalt_hw',
      surface: 'tarmac',
      edgeLines: true,
      centreLine: 'none',
      barrier: [undefined, 'guard_rail'],
      daylight: {
        cut: 2,
        maxCut: 2.2,
        fill: 2,
        maxFill: 2.5,
        wall: 'concrete',
        wallOffset: 0.5,
        fence: 'chainlink',
      },
      smoothing: 60,
      maxGrade: 0.085,
      bank: 0.03,
      deck: 'concrete',
      lampEvery: 0,
      parked: 0,
    }),
    // A street's lanes in a tunnel beside the parkway (Union Turnpike under Queens Blvd): lanes and shoulders only.
    t('nyc_tunnel_lane', {
      rank: 6,
      laneW: 3.3,
      lanes: [1, 1],
      onewayLanes: 2,
      parkW: 0,
      shoulder: [0.3, 0.5],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.3,
      pave: 'asphalt_hw',
      surface: 'asphalt_city',
      edgeLines: true,
      centreLine: 'double_yellow',
      daylight: {
        cut: 2,
        maxCut: 1.4,
        fill: 2,
        maxFill: 1.4,
        wall: 'concrete',
        wallOffset: 0.3,
        fence: 'none',
      },
      smoothing: 60,
      maxGrade: 0.08,
      lampEvery: 0,
      parked: 0,
    }),
    // Boulevards and avenues (primary / secondary / tertiary): wide lanes, parking, wide sidewalks.
    t('nyc_avenue', {
      rank: 6,
      laneW: 3.2,
      lanes: [2, 2],
      onewayLanes: 3,
      sidewalkW: 3.6,
      smoothing: 80,
      maxGrade: 0.08,
      lampEvery: 30,
      treeEvery: 11,
      parked: 0.6,
    }),
    t('nyc_street', {
      rank: 4,
      laneW: 3.1,
      lanes: [1, 1],
      onewayLanes: 2,
      sidewalkW: 3.0,
      smoothing: 60,
      maxGrade: 0.1,
      lampEvery: 32,
      treeEvery: 10,
    }),
    // Residential street: one lane each way, parking both sides, a grass tree lawn, a narrow sidewalk.
    t('nyc_residential', {
      rank: 3,
      laneW: 3.0,
      lanes: [1, 1],
      onewayLanes: 1,
      lawnW: 1.2,
      sidewalkW: 1.8,
      treeEvery: 9,
    }),
    // Service roads (cemetery / park lanes, alleys): narrow, no kerb, no paint.
    t('nyc_service', {
      rank: 1,
      laneW: 2.7,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.6,
      centreLine: 'none',
      smoothing: 30,
      maxGrade: 0.15,
      // (a lane through a low underpass: down to it and back up close to the bridge, not a 6 % trench 80 m long - the
      // cemetery underpass at the Jackie's 2 750 m, lidar: the lanes at grade 20 m from the parkway)
      dipGrade: 0.16,
      clearance: 3.6,
      daylight: { ...STREET_DAYLIGHT, maxCut: 1.8, maxFill: 1.8 },
      lampEvery: 0,
      parked: 0,
    }),
    // A shared use path (walkers and bikes) of its own beside the highways: a narrow concrete ribbon, no kerb, no
    // paint, no lamps; on a bridge it gets the deck and parapets of any way.
    t('nyc_shared_path', {
      rank: 1,
      laneW: 2.1,
      lanes: [1, 1],
      onewayLanes: 2,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.3,
      pave: 'asphalt_hw',
      centreLine: 'none',
      smoothing: 20,
      maxGrade: 0.09,
      daylight: { ...STREET_DAYLIGHT, maxCut: 1.8, maxFill: 1.8 },
      clearance: 2.6,
      deck: 'concrete',
      lampEvery: 0,
      parked: 0,
    }),
    // Unpaved park track: terrain only (shaped + dirt splat), no mesh.
    t('park_track', {
      rank: 0,
      laneW: 2.8,
      lanes: [1, 0],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.3,
      pave: 'terrain',
      surface: 'dirt',
      centreLine: 'none',
      smoothing: 25,
      maxGrade: 0.18,
      daylight: { ...STREET_DAYLIGHT, maxCut: 3, maxFill: 3 },
      lampEvery: 0,
      parked: 0,
    }),
    // North Macedonia: old village / country tarmac with a loose gravel verge and a ditch, no kerbs.
    t('mk_rural_tarmac', {
      rank: 6,
      laneW: 2.9,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 1.1,
      pave: 'asphalt',
      surface: 'tarmac_gravel',
      centreLine: 'none',
      daylight: {
        cut: 1.5,
        maxCut: 4,
        fill: 2,
        maxFill: 4,
        wall: 'stone',
        wallOffset: 0.4,
        fence: 'none',
      },
      smoothing: 60,
      maxGrade: 0.13,
      lampEvery: 0,
      parked: 0,
    }),
    // North Macedonia: a hiking trail / footpath through the woods: terrain only (shaped + dirt splat), no mesh.
    t('mk_trail', {
      rank: 0,
      footpath: true,
      laneW: 1.4,
      lanes: [1, 0],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.1,
      pave: 'terrain',
      surface: 'dirt',
      centreLine: 'none',
      smoothing: 15,
      maxGrade: 0.45,
      // (earth banks only: a trail never gets a wall)
      daylight: {
        cut: 1.2,
        maxCut: 60,
        fill: 1.5,
        maxFill: 60,
        wall: 'stone',
        wallOffset: 0.3,
        fence: 'none',
      },
      lampEvery: 0,
      parked: 0,
    }),
    t('mk_hill_gravel', {
      rank: 5,
      laneW: 2.6,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'terrain',
      surface: 'gravel',
      centreLine: 'none',
      daylight: {
        cut: 1,
        maxCut: 5,
        fill: 1.5,
        maxFill: 4,
        wall: 'stone',
        wallOffset: 0.3,
        fence: 'none',
      },
      smoothing: 40,
      maxGrade: 0.16,
      lampEvery: 0,
      parked: 0,
    }),
    // Vodno's hill road (maps/vodno): old two-lane tarmac, 5.8-6.4 m (the stage's surveyed widths narrow this
    // template's 9.3 m, the crossroad's turning lane), a gravel verge, dug earth banks and tipped fills to the slopes
    // (no walls: the map's own rock cuts and retaining walls stand where the references show them), the bends banked.
    t('mk_vodno_stage', {
      rank: 7,
      laneW: 4.65,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.9,
      pave: 'asphalt',
      surface: 'tarmac',
      centreLine: 'none',
      daylight: {
        cut: 1.1,
        maxCut: 60,
        fill: 1.25,
        maxFill: 60,
        wall: 'stone',
        wallOffset: 0.4,
        fence: 'none',
      },
      smoothing: 40,
      maxGrade: 0.12,
      tolerance: 0.3,
      bank: 0.05,
      twoWayBank: true,
      lampEvery: 0,
      parked: 0,
    }),
    // The Vodno neighbourhood's streets at the stage start: kerbs, 1.4 m sidewalks, lamps.
    t('mk_town_street', {
      rank: 4,
      laneW: 2.9,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0.15,
      sidewalkW: 1.4,
      vergeW: 0.4,
      pave: 'asphalt',
      surface: 'tarmac',
      centreLine: 'none',
      daylight: MK_DAYLIGHT,
      smoothing: 30,
      maxGrade: 0.16,
      lampEvery: 38,
      parked: 0,
    }),
    // A one-way lane beside the Vodno hill road where it is channelised (the big hairpin's outer lanes): the hill road's
    // tarmac, 3.6 m, no kerbs (the islands between are the map's own).
    t('mk_vodno_lane', {
      rank: 6,
      laneW: 3.6,
      lanes: [1, 1],
      onewayLanes: 1,
      // (the tarmac runs on past the lane to the outer edge's rail, the aerial: the lane is painted, not kerbed)
      shoulder: [0, 2.6],
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.6,
      pave: 'asphalt',
      stageTarmac: true,
      surface: 'tarmac',
      centreLine: 'none',
      // (the hill road's own banks: the map's rock faces and fills, never a built wall)
      daylight: {
        cut: 1.1,
        maxCut: 60,
        fill: 1.25,
        maxFill: 60,
        wall: 'stone',
        wallOffset: 0.4,
        fence: 'none',
      },
      smoothing: 20,
      maxGrade: 0.16,
      lampEvery: 0,
      parked: 0,
    }),
    t('mk_vodno_link', {
      rank: 6,
      laneW: 3.6,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.6,
      pave: 'asphalt',
      stageTarmac: true,
      surface: 'tarmac',
      centreLine: 'none',
      // (the hill road's own banks: the map's rock faces and fills, never a built wall)
      daylight: {
        cut: 1.1,
        maxCut: 60,
        fill: 1.25,
        maxFill: 60,
        wall: 'stone',
        wallOffset: 0.4,
        fence: 'none',
      },
      smoothing: 20,
      maxGrade: 0.16,
      lampEvery: 0,
      parked: 0,
    }),
    t('mk_village_street', {
      rank: 3,
      laneW: 2.8,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'asphalt',
      surface: 'tarmac_gravel',
      centreLine: 'none',
      daylight: MK_DAYLIGHT,
      smoothing: 30,
      maxGrade: 0.16,
      lampEvery: 0,
      parked: 0,
    }),
    // A North Macedonian town's main street (Ilinden): 7 m of asphalt with a worn white centre line, kerbs, paved
    // sidewalks to the shop fronts.
    t('mk_main_street', {
      rank: 6,
      laneW: 3.5,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0.12,
      sidewalkW: 1.8,
      vergeW: 0.4,
      pave: 'asphalt',
      surface: 'tarmac',
      centreLine: 'white_dashed',
      daylight: MK_DAYLIGHT,
      smoothing: 40,
      maxGrade: 0.12,
      lampEvery: 32,
      parked: 0,
    }),
    // The road over the A2 at a motorway junction: two 3.25 m lanes, a worn centre line, edge lines that run on round the
    // wide corners into the slip roads' (aerial photos).
    t('mk_overpass_road', {
      rank: 6,
      laneW: 3.25,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      shoulder: [0.5, 0.5],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'asphalt',
      surface: 'tarmac',
      edgeLinesTwoWay: true,
      edgeInset: 0.5,
      cornerLines: true,
      centreLine: 'white_dashed',
      daylight: MK_DAYLIGHT,
      smoothing: 40,
      maxGrade: 0.12,
      lampEvery: 0,
      parked: 0,
    }),
    // The old main road through Ginovci: two 3.25 m lanes, a dashed white centre line and edge lines.
    t('mk_old_road', {
      rank: 6,
      laneW: 3.25,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      shoulder: [0.4, 0.4],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'asphalt',
      surface: 'tarmac',
      edgeLinesTwoWay: true,
      edgeInset: 0.35,
      centreLine: 'white_dashed',
      centreDash: [5, 10],
      daylight: MK_DAYLIGHT,
      smoothing: 40,
      maxGrade: 0.12,
      lampEvery: 0,
      parked: 0,
    }),
    // A North Macedonian state road in the open country (the E-871 past Ginovci): 9 m of asphalt, two lanes and paved
    // strips beside them. Its lines are the highway tile's (`pathTexture`).
    t('mk_trunk', {
      rank: 8,
      laneW: 3.5,
      lanes: [1, 1],
      onewayLanes: 2,
      parkW: 0,
      shoulder: [1, 1],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'asphalt',
      surface: 'tarmac',
      centreLine: 'none',
      daylight: MK_DAYLIGHT,
      smoothing: 120,
      maxGrade: 0.06,
      lampEvery: 0,
      parked: 0,
    }),
    // North Macedonian motorway (the A2 past Ilinden): two 3.5 m lanes, a 0.4 m strip to the grass median, a paved hard
    // shoulder, white lines. No barriers of its own: the map's rails stand along it (`MapDef.pathBarriers`).
    t('mk_motorway', {
      rank: 9,
      laneW: 3.5,
      lanes: [2, 0],
      onewayLanes: 2,
      parkW: 0,
      shoulder: [0.4, 2.2],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'asphalt_mw',
      surface: 'tarmac',
      edgeLines: true,
      carriagePaint: { w: 0.2, dashLen: 9, dashEvery: 18, ramp: [0.3, 3, 6] },
      mergeOver: 2.5,
      gainRight: 1.4,
      centreLine: 'none',
      daylight: MK_DAYLIGHT,
      smoothing: 160,
      maxGrade: 0.05,
      bank: 0,
      clearance: 4.7,
      lampEvery: 0,
      parked: 0,
    }),
    // Its slip roads and loops: one 4 m lane between white lines, paved strips beside it.
    t('mk_motorway_link', {
      rank: 7,
      laneW: 4,
      lanes: [1, 0],
      onewayLanes: 1,
      parkW: 0,
      shoulder: [0.6, 1.4],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'asphalt_mw',
      surface: 'tarmac',
      edgeLines: true,
      carriagePaint: { w: 0.15, dashLen: 3, dashEvery: 6 },
      centreLine: 'none',
      daylight: MK_DAYLIGHT,
      smoothing: 60,
      maxGrade: 0.08,
      lampEvery: 0,
      parked: 0,
    }),
    // Pennsylvania forest township road (Wellsboro maps): crushed-stone gravel, no kerb, no paint; the stage's width,
    // height line, crossfall and relief come from the lidar survey (`NetworkDef.surveyed`), not the template.
    t('pa_gravel', {
      rank: 7,
      // (the widest the survey measures: `stageScale` narrows it per station)
      laneW: 2.9,
      lanes: [1, 1],
      onewayLanes: 2,
      parkW: 0,
      shoulder: [0, 0],
      kerbH: 0,
      sidewalkW: 0,
      // (a flat grass shoulder beside the gravel, the onboard videos)
      vergeW: 1.5,
      vergePlants: true,
      pave: 'gravel',
      surface: 'gravel',
      centreLine: 'none',
      // (the lidar's own banks: shale cut up to ~60 degrees beside the shoulder, drops of ~50; a gentler daylight
      // would plane them off - 1 m too low at 150 and 500 m, 1 m too high at 250 m)
      daylight: {
        cut: 0.5,
        maxCut: 12,
        fill: 0.75,
        maxFill: 12,
        wall: 'stone',
        wallOffset: 0.3,
        fence: 'none',
      },
      smoothing: 40,
      maxGrade: 0.18,
      lampEvery: 0,
      parked: 0,
      sink: 0.16,
      minK: 0.65,
    }),
    // A gravel side road off the stage (township / forest road): the same gravel, narrower.
    t('pa_gravel_side', {
      rank: 4,
      laneW: 2.3,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.7,
      pave: 'gravel',
      surface: 'gravel',
      centreLine: 'none',
      daylight: {
        cut: 1.2,
        maxCut: 8,
        fill: 1.5,
        maxFill: 8,
        wall: 'stone',
        wallOffset: 0.3,
        fence: 'none',
      },
      smoothing: 30,
      maxGrade: 0.18,
      lampEvery: 0,
      parked: 0,
      sink: 0.05,
    }),
    // Forest track / skid road / driveway: two earth ruts in the terrain, no mesh.
    t('pa_track', {
      rank: 1,
      laneW: 1.6,
      lanes: [1, 0],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.3,
      pave: 'terrain',
      surface: 'dirt',
      centreLine: 'none',
      smoothing: 25,
      maxGrade: 0.22,
      daylight: { ...STREET_DAYLIGHT, maxCut: 6, maxFill: 6 },
      lampEvery: 0,
      parked: 0,
    }),
    // Germany, Thuringian Forest (Glasbach): the state road up the valley, 6 m of tarmac (two 2.75 m lanes and a 25 cm
    // paved strip outside each edge line), white edge lines, no centre line (2024 aerial photo), guard rails on both
    // sides nearly all the way (a hill-climb course).
    t('de_landstrasse', {
      skirtShade: COUNTRY_SKIRT,
      rank: 7,
      // (German country-road junctions: wide sweeping corners, state aerial at the stage's foot)
      cornerR: 12,
      laneW: 2.75,
      lanes: [1, 1],
      // (the closed stage road is driven one way: both lanes are the stage's)
      onewayLanes: 2,
      parkW: 0,
      shoulder: [0.25, 0.25],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 1.3,
      vergePlants: true,
      pave: 'asphalt',
      surface: 'tarmac',
      edgeLines: false,
      edgeLinesTwoWay: true,
      edgeInset: 0.25,
      centreLine: 'none',
      barrier: ['guard_rail', 'guard_rail'],
      railStyle: 'de',
      atGrade: true,
      // no retaining walls along the stage: its cuts are steep earth and grass banks, its fills fall away behind the
      // rails (onboard video)
      daylight: {
        cut: 1,
        maxCut: 40,
        fill: 1.5,
        maxFill: 40,
        wall: 'stone',
        // (village retaining walls: a thin stone top, grass behind it - not the parkway's wide cap)
        cap: 'lawn',
        coping: 0.35,
        wallOffset: 0.4,
        fence: 'none',
      },
      smoothing: 60,
      maxGrade: 0.13,
      bank: 0.04,
      lampEvery: 0,
      parked: 0,
    }),
    // The other state / district roads (the valley road at the start, the ridge road at the top): dashed white centre
    // line, white edge lines.
    t('de_landstrasse_side', DE_SIDE),
    // ... and the same road where it runs on from the stage below the start: the stage's width, no step in its edges
    t('de_landstrasse_foot', { ...DE_SIDE, laneW: 2.75 }),
    // A village street in Steinbach: narrow asphalt, no paint, no kerb, a grass or gravel strip by the fences.
    t('de_village_street', {
      skirtShade: COUNTRY_SKIRT,
      rank: 3,
      laneW: 2.5,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      pave: 'asphalt',
      surface: 'tarmac_gravel',
      centreLine: 'none',
      // (its cut and fill as a town street's; its retaining walls the village's: stone with a thin top, grass behind -
      // the town street's concrete with a 3 m cap stood as a stone block at the 3 770 m wall's end)
      daylight: {
        ...STREET_DAYLIGHT,
        wall: 'stone',
        cap: 'lawn',
        coping: 0.35,
      },
      smoothing: 30,
      maxGrade: 0.18,
      lampEvery: 0,
      parked: 0,
    }),
    // A forest road (crushed stone, Forstweg) or a field track.
    t('de_forest_track', {
      rank: 2,
      laneW: 1.6,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 0.8,
      vergePlants: true,
      pave: 'terrain',
      surface: 'gravel',
      centreLine: 'none',
      daylight: {
        cut: 1,
        maxCut: 5,
        fill: 1.5,
        maxFill: 4,
        wall: 'stone',
        // (village retaining walls: a thin stone top, grass behind it - not the parkway's wide cap)
        cap: 'lawn',
        coping: 0.35,
        wallOffset: 0.3,
        fence: 'none',
      },
      smoothing: 30,
      maxGrade: 0.2,
      lampEvery: 0,
      parked: 0,
    }),
    // The paved state route in the valley (rural two-lane, no kerb).
    t('pa_state_route', {
      rank: 6,
      laneW: 3.3,
      lanes: [1, 1],
      onewayLanes: 1,
      parkW: 0,
      shoulder: [0.6, 0.6],
      kerbH: 0,
      sidewalkW: 0,
      vergeW: 1.2,
      pave: 'asphalt',
      surface: 'tarmac',
      centreLine: 'double_yellow',
      edgeLines: false,
      daylight: {
        cut: 1.5,
        maxCut: 8,
        fill: 2,
        maxFill: 8,
        wall: 'stone',
        wallOffset: 0.4,
        fence: 'none',
      },
      smoothing: 80,
      maxGrade: 0.1,
      lampEvery: 0,
      parked: 0,
    }),
  ].map((x) => [x.id, x]),
);

/** Region pack: template id per OSM class (the stage road's own template is the pack's `stage`). */
interface Pack {
  stage: string;
  twin: string;
  byKind: Record<string, string>;
  fallback: string;
}

const PACKS: Record<PackId, Pack> = {
  nyc: {
    stage: 'nyc_parkway',
    twin: 'nyc_parkway_twin',
    byKind: {
      motorway: 'nyc_highway',
      trunk: 'nyc_highway',
      motorway_link: 'nyc_ramp',
      trunk_link: 'nyc_ramp',
      primary_link: 'nyc_ramp',
      secondary_link: 'nyc_street',
      tertiary_link: 'nyc_street',
      primary: 'nyc_avenue',
      secondary: 'nyc_avenue',
      tertiary: 'nyc_street',
      unclassified: 'nyc_street',
      residential: 'nyc_residential',
      living_street: 'nyc_residential',
      service: 'nyc_service',
      cycleway: 'nyc_shared_path',
      track: 'park_track',
    },
    fallback: 'nyc_service',
  },
  'mk-rural': {
    stage: 'mk_rural_tarmac',
    twin: 'mk_rural_tarmac',
    byKind: {
      motorway: 'mk_motorway',
      motorway_link: 'mk_motorway_link',
      primary: 'mk_rural_tarmac',
      secondary: 'mk_rural_tarmac',
      tertiary: 'mk_rural_tarmac',
      unclassified: 'mk_village_street',
      residential: 'mk_village_street',
      service: 'mk_village_street',
      track: 'mk_hill_gravel',
    },
    fallback: 'mk_village_street',
  },
  // Vodno (maps/vodno): the hill road, the town's kerbed streets, lanes and forest tracks.
  'mk-vodno': {
    stage: 'mk_vodno_stage',
    twin: 'mk_vodno_stage',
    byKind: {
      secondary: 'mk_town_street',
      tertiary: 'mk_town_street',
      tertiary_link: 'mk_town_street',
      unclassified: 'mk_village_street',
      residential: 'mk_town_street',
      living_street: 'mk_town_street',
      service: 'mk_village_street',
      track: 'mk_hill_gravel',
      path: 'mk_trail',
      footway: 'mk_trail',
    },
    fallback: 'mk_village_street',
  },
  'pa-forest': {
    stage: 'pa_gravel',
    twin: 'pa_gravel',
    byKind: {
      primary: 'pa_state_route',
      secondary: 'pa_state_route',
      tertiary: 'pa_gravel_side',
      unclassified: 'pa_gravel_side',
      residential: 'pa_gravel_side',
      service: 'pa_track',
      track: 'pa_track',
    },
    fallback: 'pa_track',
  },
  'de-forest': {
    stage: 'de_landstrasse',
    twin: 'de_landstrasse',
    byKind: {
      primary: 'de_landstrasse_side',
      secondary: 'de_landstrasse_side',
      tertiary: 'de_landstrasse_side',
      unclassified: 'de_village_street',
      residential: 'de_village_street',
      living_street: 'de_village_street',
      service: 'de_village_street',
      track: 'de_forest_track',
    },
    fallback: 'de_forest_track',
  },
};

export function packTemplate(
  pack: PackId,
  kind: string,
  role: 'stage' | 'twin' | 'way' = 'way',
): Template {
  const p = PACKS[pack];
  const id =
    role === 'stage'
      ? p.stage
      : role === 'twin'
        ? p.twin
        : (p.byKind[kind] ?? p.fallback);
  return TEMPLATES[id];
}

/** One painted line along a way: lateral position (m, + = left of the way direction). */
export interface PaintLine {
  t: number;
  /** White / yellow, solid / dashed (3 m dash, 9 m gap), single / double. */
  color: 'white' | 'yellow';
  dash: boolean;
  double: boolean;
  /** Line width (m). */
  w: number;
  /** The pavement edge line: broken where a ramp runs alongside (the lane change). */
  edge?: boolean;
  /** A dashed line's dash length and period (m; default 3 in 12, the US lane line). */
  dashLen?: number;
  dashEvery?: number;
}

/** A way's cross-section: the template applied to its tags and its surroundings. */
export interface Section {
  tpl: Template;
  lanesF: number;
  lanesB: number;
  oneway: boolean;
  /** Elements from the pavement edge outwards, left and right (the pavement itself = lanes + parking + shoulder). */
  left: Elem[];
  right: Elem[];
  /** Pavement half widths (reference line to kerb face / pavement edge), left and right. */
  paveL: number;
  paveR: number;
  /** Reference line to the outer edge of the whole section. */
  footL: number;
  footR: number;
  paint: PaintLine[];
  /** Barriers on each edge (undefined = none). */
  barrier: [BarrierKind | undefined, BarrierKind | undefined];
}

export interface SectionOpts {
  oneway: boolean;
  tags: TagSet;
  /** A side faces another road running alongside (a divided road's other carriageway, a service road): no parking,
   * no sidewalk, a narrow planted median strip instead. [left, right]. */
  median: [boolean, boolean];
  /** Room on each side up to the neighbour road's section (m beyond the pavement; Infinity = open). */
  room?: [number, number];
  /** Mostly a bridge deck: no parking lanes, no tree lawn, a narrow sidewalk. */
  deck?: boolean;
}

/** Travel lanes [with, against] the way's direction: from its tags, else the template's. */
export function lanesOf(
  tpl: Template,
  oneway: boolean,
  tg: TagSet,
): [number, number] {
  let lanesF: number;
  let lanesB: number;
  if (oneway) {
    lanesF = tg.lanesFwd ?? tg.lanes ?? tpl.onewayLanes;
    lanesB = 0;
  } else if (tg.lanesFwd !== undefined || tg.lanesBack !== undefined) {
    lanesF = tg.lanesFwd ?? 1;
    lanesB = tg.lanesBack ?? 1;
  } else if (tg.lanes !== undefined) {
    lanesF = Math.max(1, Math.ceil(tg.lanes / 2));
    lanesB = Math.max(1, tg.lanes - lanesF);
  } else [lanesF, lanesB] = tpl.lanes;
  return [Math.max(1, Math.min(6, lanesF)), Math.max(0, Math.min(6, lanesB))];
}

/** The section of a way: lanes from its tags (else the template's), parking / sidewalks unless a side faces a road. */
/** The most a surveyed curb-to-curb width may widen a template's pavement (an OSM width tag: 1.4). */
const WIDTH_SURVEY_MAX = 1.6;

export function buildSection(tpl: Template, o: SectionOpts): Section {
  const tg = o.tags;
  const [lanesF, lanesB] = lanesOf(tpl, o.oneway, tg);
  const lw = tpl.laneW;
  // Travel lanes: two-way = back lanes left of the reference line (the centre line), forward lanes right of it;
  // one-way = the lanes centred on it.
  let laneL: number;
  let laneR: number;
  if (o.oneway || lanesB === 0) {
    const mid = tpl.gainRight ? Math.min(lanesF, tpl.onewayLanes) : lanesF;
    laneL = (mid * lw) / 2;
    laneR = lanesF * lw - laneL;
  } else {
    laneL = lanesB * lw;
    laneR = lanesF * lw;
  }
  // A street width tag (curb to curb) wins when it is plausible: the lanes are scaled to it (a surveyed width up to
  // WIDTH_SURVEY_MAX: a deck carrying the street's full roadbed, its turn lanes, no parking).
  const parkTag = tg.parking;
  const sideParking = (side: 0 | 1): boolean =>
    tpl.parkW > 0 &&
    !o.deck &&
    !o.median[side] &&
    (parkTag ? parkTag[side] === 1 : true) &&
    // a one-way avenue with many lanes keeps parking on both sides; a ramp-like link never has any
    !(o.oneway && lanesF >= 4);
  const parkL = sideParking(0) ? tpl.parkW : 0;
  const parkR = sideParking(1) ? tpl.parkW : 0;
  let paveL = laneL + parkL + tpl.shoulder[0];
  const gained =
    o.oneway && lanesF > tpl.onewayLanes ? tpl.gainRight : undefined;
  let paveR = laneR + parkR + (gained ?? tpl.shoulder[1]);
  if (tg.width && tg.width > 4 && tg.width < 40) {
    const k = tg.width / (paveL + paveR);
    const most = tg.widthKept
      ? Infinity
      : tg.widthSurveyed
        ? WIDTH_SURVEY_MAX
        : 1.4;
    if (k > 0.75 && k < most) {
      paveL *= k;
      paveR *= k;
    }
  }
  const sw = (side: 0 | 1): boolean => {
    if (tpl.sidewalkW <= 0 || o.median[side]) return false;
    const s = tg.sidewalk;
    if (s === 'no') return false;
    if (s === 'left') return side === 0;
    if (s === 'right') return side === 1;
    return true;
  };
  const outer = (side: 0 | 1): Elem[] => {
    const out: Elem[] = [];
    const kerb = tpl.kerbH;
    if (o.median[side]) {
      // Facing another carriageway: kerbed planted strip (or a plain verge on a motorway), at most half the room.
      const room = o.room?.[side] ?? Infinity;
      if (kerb > 0) {
        const w = Math.max(0, Math.min(1.2, room / 2 - 0.2));
        out.push({
          kind: 'kerb',
          w: 0.2,
          rise: kerb,
          surface: 'concrete',
          mat: 'concrete',
        });
        if (w > 0.2)
          out.push({
            kind: 'median',
            w,
            rise: kerb,
            surface: 'grass',
            mat: 'terrain',
          });
      } else {
        const w = Math.max(0, Math.min(tpl.vergeW, room / 2));
        if (w > 0.1)
          out.push({
            kind: 'verge',
            w,
            rise: 0,
            surface: 'grass',
            mat: 'terrain',
          });
      }
      return out;
    }
    if (kerb > 0)
      out.push({
        kind: 'kerb',
        w: 0.2,
        rise: kerb,
        surface: 'concrete',
        mat: 'concrete',
      });
    if (sw(side)) {
      if (tpl.lawnW > 0 && !o.deck)
        out.push({
          kind: 'lawn',
          w: tpl.lawnW,
          rise: kerb,
          surface: 'grass',
          mat: 'terrain',
        });
      out.push({
        kind: 'sidewalk',
        w: o.deck ? Math.min(tpl.sidewalkW, 1.8) : tpl.sidewalkW,
        rise: kerb,
        surface: 'concrete',
        mat: 'concrete',
      });
    }
    if (tpl.vergeW > 0)
      out.push({
        kind: 'verge',
        w: tpl.vergeW,
        rise: kerb,
        surface: tpl.surface === 'dirt' ? 'dirt' : 'grass',
        mat: 'terrain',
      });
    return out;
  };
  const left = outer(0);
  const right = outer(1);
  const sum = (es: Elem[]) => es.reduce((a, e) => a + e.w, 0);
  // Paint.
  const paint: PaintLine[] = [];
  if (tpl.pave !== 'terrain' && tpl.pave !== 'gravel') {
    const W = 0.12;
    const eu = tpl.carriagePaint;
    if (tpl.edgeLinesTwoWay && (o.oneway || lanesB === 0)) {
      // a two-way road driven one way (the closed stage): its own paint, white edges and the centre line it has
      const inset = tpl.edgeInset ?? 0.1;
      for (const t of [
        laneL + tpl.shoulder[0] - inset,
        -(laneR + tpl.shoulder[1] - inset),
      ])
        paint.push({ t, color: 'white', dash: false, double: false, w: W });
      if (tpl.centreLine === 'white_dashed')
        paint.push({
          t: 0,
          color: 'white',
          dash: true,
          double: false,
          w: W,
          dashLen: tpl.centreDash?.[0] ?? 6,
          dashEvery: tpl.centreDash?.[1] ?? 18,
        });
    } else if (o.oneway || lanesB === 0) {
      const n = lanesF;
      const lw2 = (laneL + laneR) / n;
      for (let i = 1; i < n; i++)
        paint.push({
          t: laneL - i * lw2,
          color: 'white',
          dash: true,
          double: false,
          w: eu?.w ?? W,
          dashLen: eu?.dashLen,
          dashEvery: eu?.dashEvery,
        });
      if (tpl.edgeLines) {
        paint.push({
          t: laneL - 0.1,
          color: eu ? 'white' : 'yellow',
          dash: false,
          double: false,
          w: eu?.w ?? W,
          edge: true,
        });
        paint.push({
          t: -laneR + 0.1,
          color: 'white',
          dash: false,
          double: false,
          w: eu?.w ?? W,
          edge: true,
        });
      }
    } else {
      if (tpl.edgeLinesTwoWay) {
        const inset = tpl.edgeInset ?? 0.1;
        for (const t of [
          laneL + tpl.shoulder[0] - inset,
          -(laneR + tpl.shoulder[1] - inset),
        ])
          paint.push({
            t,
            color: 'white',
            dash: false,
            double: false,
            w: W,
          });
      }
      if (tpl.centreLine === 'white_dashed')
        paint.push({
          t: 0,
          color: 'white',
          dash: true,
          double: false,
          w: W,
          dashLen: tpl.centreDash?.[0] ?? 6,
          dashEvery: tpl.centreDash?.[1] ?? 18,
        });
      if (tpl.centreLine === 'double_yellow' && laneL + laneR >= 5.6)
        paint.push({
          t: 0,
          color: 'yellow',
          dash: false,
          double: true,
          w: 0.1,
        });
      for (let i = 1; i < lanesB; i++)
        paint.push({
          t: (i * laneL) / lanesB,
          color: 'white',
          dash: true,
          double: false,
          w: W,
        });
      for (let i = 1; i < lanesF; i++)
        paint.push({
          t: -(i * laneR) / lanesF,
          color: 'white',
          dash: true,
          double: false,
          w: W,
        });
    }
  }
  return {
    tpl,
    lanesF,
    lanesB,
    oneway: o.oneway || lanesB === 0,
    left,
    right,
    paveL,
    paveR,
    footL: paveL + sum(left),
    footR: paveR + sum(right),
    paint,
    barrier: [
      o.median[0] && tpl.kerbH > 0 ? undefined : tpl.barrier[0],
      tpl.barrier[1],
    ],
  };
}
