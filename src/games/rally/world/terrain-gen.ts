import type { Vector3 } from 'three';
import { Noise2D, smoothstep } from '../../../shared/noise';
import { FIELD_VERGE, tightBend, vergeShape } from './verge-relief';
import { hash3 } from '../../../shared/rng';
import { mapSeason } from '../maps/shared/climate';
import {
  roadSurfaceAt,
  type DitchDef,
  type EarthCover,
  type MapDef,
  type PathDef,
} from '../maps/shared/types';
import type { SurfaceId } from '../physics/surfaces';
import {
  Landcover,
  newPathQuery,
  PATH_REACH,
  PathNetwork,
  RealHeight,
  type PathQuery,
} from './real-data';
import {
  carveCulverts,
  nearCulvert,
  planCulverts,
  type CulvertSite,
} from './culverts';
import { ditchFill, planDitchPipes, type DitchPipe } from './ditch-pipes';
import { connectPaths, type Junction } from './junctions';
import { twinAt } from './twin-decks';
import type { NetworkDef, NetworkPatch } from './v2/types';
import {
  alignParallelDecks,
  alignTwinDeckEnds,
  bridgeOverUnderSpans,
  matchCarriagewayWidth,
  dropDuplicateDecks,
  separateStreets,
  trimMergingDecks,
} from './under-bridges';
import {
  LAKE_CREST,
  LAKE_DEPTH,
  LAKE_REACH,
  LAKE_RIM,
  LAKE_SHELF,
  Lakes,
  newLakeQuery,
  type LakeQuery,
} from './lakes';
import { distance as polygonDistance, PadField } from './pads';
import { markParkwayLanes } from './parkway-lanes';
import { Plazas } from './plazas';
import { buildPortals, Portals } from './portals';
import {
  newWallQuery,
  RetainingWalls,
  type WallQuery,
} from './retaining-walls';
import { newRoadQuery, Road, type RoadQuery } from './road';
import { NetField } from './v2/field';
import { Network, ROAD_STEP, scaleAt } from './v2/network';
import {
  ballastAt,
  BALLAST_H,
  RAIL_CLEARANCE,
  RAIL_KIND,
  railPaths,
} from './railways';

/**
 * Pure height/surface function of a map: noise layers (+ real elevation) + flat
 * areas + edge rise + water channels, then the road is carved in (flat crowned
 * surface, loose verge, ditch, and a smooth embankment back to the natural terrain).
 *
 * Everything else (heightfield cache, physics, rendering) samples this.
 */

/** Splat channels used by the terrain shader (order matters). */
export const SPLAT_GRASS = 0;
export const SPLAT_DIRT = 1;
export const SPLAT_ROCK = 2;
export const SPLAT_GRAVEL = 3;

/** Channel depth (m) per waterway kind. */
const CHANNEL_DEPTH: Record<string, number> = {
  canal: 2.4,
  drain: 1.8,
  river: 2.5,
  stream: 1.2,
  ditch: 0.7,
  // A small seasonal creek (1 m wide, ankle deep); roads cross it on a culvert.
  brook: 0.2,
};
/** Channel banks reach this far beyond the channel's own width (m). */
const CHANNEL_BANK = 2.5;
/** Banks per kind where the default is too wide (a 1 m brook in a 6 m cut read as a river). */
const CHANNEL_BANK_OF: Record<string, number> = { brook: 0.6 };
/** Kinds a road fills over (a culvert, the water passes beneath) instead of leaving the channel open under it. */
const CULVERT_KINDS = new Set(['brook']);
/** A brook's trickle (m): half its width, its depth in dry weather, how much deeper it runs in full rain. */
export const BROOK = { half: 0.27, depth: 0.035, rain: 0.03 };
/** Its bed follows the drawn ground this near the stage road's edge (m): the road's cut and fill change the land there. */
const CROSSING_REACH = 14;
/** Water surface sits this fraction of the channel depth below the banks. */
const WATER_FREEBOARD = 0.5;
/**
 * A stretch of a brook over the stage road [from, to] (m along it) and its bed's height each metre: the ground, with the
 * hollows on its way (the road's ditches) filled up with stones, so it always falls.
 */
export interface ChannelCrossing {
  from: number;
  to: number;
  bed: Float32Array;
}
/** A drain ending in another channel drops to its bank line over this run (m). */
const TRIBUTARY_RUN = 60;
/** Channel bank line smoothing (m). */
const CHANNEL_SMOOTHING = 80;
/** A field ditch's bank line smoothing (m): it follows the land. */
const DITCH_SMOOTHING = 30;

/**
 * Depth share (0 at the lip .. 1 on the bed) of a field ditch (`terrain.ditches`) at `distance` m from its centreline:
 * a V of straight-ish sides, rounded into the lip and the narrow bed.
 */
export function ditchProfile(dd: DitchDef, distance: number): number {
  const outer = dd.topWidth / 2;
  const bed = dd.bedWidth / 2;
  const t = Math.max(0, Math.min(1, (outer - distance) / (outer - bed)));
  return t * 0.45 + t * t * (3 - 2 * t) * 0.55;
}

/** Half width of a ditch's water (m): where its profile is `water` m above the bed. */
export function ditchWaterHalfWidth(dd: DitchDef): number {
  if (dd.water <= 0) return 0;
  const outer = dd.topWidth / 2;
  const bed = dd.bedWidth / 2;
  const need = 1 - dd.water / dd.depth;
  let lo = bed;
  let hi = outer;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (ditchProfile(dd, mid) >= need) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Height profile of other roads: [smoothing window (m), max grade] per OSM kind. */
/** The New York ground rules' height lines (`RoadDef.groundRules`): a real exit ramp climbs 7-8 % (at 6 % it stopped
 * metres short of the street it joins). */
const NYC_PATH_PROFILE: Record<string, [number, number]> = {
  motorway_link: [90, 0.085],
};
const PATH_PROFILE: Record<string, [number, number]> = {
  motorway: [220, 0.04],
  trunk: [180, 0.05],
  primary: [140, 0.06],
  motorway_link: [90, 0.06],
  trunk_link: [90, 0.06],
  primary_link: [80, 0.07],
  secondary: [100, 0.08],
  tertiary: [70, 0.1],
  unclassified: [50, 0.12],
  residential: [40, 0.14],
  living_street: [30, 0.14],
  service: [30, 0.15],
  track: [25, 0.18],
  // Railways: long, gentle grades (a main line rarely exceeds 2.5 %).
  rail: [300, 0.025],
};
const PATH_PROFILE_DEFAULT: [number, number] = [14, 0.3];
/** Ways this narrow (m) are foot paths / footways (bake `osm.footpaths`). */
export const FOOT_WIDTH = 2;
/** Streets ease from a junction plaza's height back to their own over this distance beyond its edge (m). */
const PLAZA_EASE = 30;
/** Depth of the girder under a deck surface (m): the underside of a bridge sits this far below the road. */
export const DECK_DEPTH = 1.5;
/** A sheer cut rises from the road to the land over this distance (m): the retaining wall hides it. */
export const CUT_RISE = 1.0;
/**
 * The terrain's sheer rise starts this far BEHIND the wall face (m): the terrain mesh samples the step on a 1-2 m
 * grid and its triangles saw-tooth up to a cell in front of the step - behind the wall face they are hidden.
 */
export const CUT_SETBACK = 1.5;
/** The shape of a sheer cut (m): where its rise starts behind the wall face, how far it takes to rise, how far the face stands in front of the visible rise and how far the coping runs past it. */
export interface CutShape {
  setback: number;
  rise: number;
  margin: number;
  over: number;
}
/** An earth cut (RoadDef.earthCuts) needs the land this far (m) further from the road to stand at least as high. */
const EARTH_OUT = 6;
/** (m) An earth cut fades in and out over this length centred on the ends of an excluded stretch (`earthCuts.exclude`). */
const EARTH_EXCLUDE_FADE = 12;
/** A rock cut's carve runs out over this many metres past each end of its stretch (a hard end left a step in the bank). */
export const ROCK_END = 6;
/** Rise per m across of the carve behind a low retaining wall (RoadDef.rockCuts `walls`): the wall mesh stands vertical in
 * front of it (world/rock-cut-mesh.ts), the carve only has to stay behind the face. */
const WALL_SLOPE = 5;
/** How far behind a retaining wall's line the carve's foot lies (m): the wall's face (world/rock-cut-mesh.ts) stands 1.2 m in
 * front of it, so the 1 m terrain grid's ramp up the bank stays hidden behind the stone. */
export const WALL_GAP = 1.5;
/** A retaining wall's face stands this far behind its line (`offset` past the road edge), its stone top is this thick (m). */
export const WALL_FACE = 0.3;
export const WALL_THICK = 0.3;
/** The wall is built in panels this long (m), each climbing this share of the road's grade: a small step at each joint. */
export const WALL_PANEL = 10;
const WALL_FOLLOW = 0.8;
/** The ground on top of a wall: from the stone's back it eases over this width (m) into the bank behind. */
export const WALL_SKIN = 3.5;
/** A `solid` wall (RoadDef.cutWalls) is held tighter than the parkway's, so its coping is a narrow strip. */
export const cutShape = (solid?: boolean): CutShape =>
  solid
    ? { setback: 0.6, rise: 0.6, margin: 1, over: 0.15 }
    : { setback: CUT_SETBACK, rise: CUT_RISE, margin: 1.6, over: 0.35 };
/** A mainline carriageway keeps a flat verge this wide beyond its edge whatever other road overlaps it (m). */
const CARRIAGEWAY_VERGE = 2.0;
/** Free height under a bridge deck (m): street clearance (real viaducts over a sunken parkway are ~10 m above the street below); a map's `road.bridgeClearance` overrides it. */
const BRIDGE_CLEARANCE = 7.5;
/** Where a stage-road bridge starts / ends, the fill slopes down to the lowered ground over this length (m). */
const BRIDGE_RAMP = 14;
/** ... a short ramp (`RoadSpan.ramp`) starts this far inside the abutment (m): the ground under the deck end stays at road level. */
const ABUTMENT_SEAT = 1.5;
/** A deck crosses a road when their directions differ by more than ~22 degrees (|cos| below this); a shallower one runs alongside. */
const CROSS_COS = 0.93;
/** Streets dip into an underpass at this grade (5 %: a 10 m clearance is reached over ~200 m of street), starting where the deck edge is. */
const DIP_GRADE = 0.05;
/** Ends of street ways within this distance (m) are one joint (the dip continues across it). */
const JOINT_TOL = 1.5;
/** Other roads' bridge decks: lifted to clear lower roads crossing beneath (m between deck top and road below). */
const DECK_CLEARANCE = 5.6;
/** Deck profile grade limit (decks climb their approaches no steeper than this). */
const DECK_GRADE = 0.07;
/** Parallel carriageways of the stage road follow its height within this lateral distance (m). */
const PARALLEL_REACH = 45;
/** A street ending on another (a T) further off its level than this (m) is levelled to it, not the other way round. */
const T_STEP = 1.5;
/** Grade the end of such a street is eased at. */
const STEM_GRADE = 0.06;
/** Metres along the road beside a span's ends where an underpass street holds its trench wherever it dips at all. */
const SPAN_END_HOLD = 40;
/** A street ending on an underpass street dipped more than this there (m) follows the dip (a T stem). */
const DIP_STEM = 0.05;
/** Profile sample spacing (m). */
const PROFILE_STEP = 4;
/** A street this near a network road's end (m) carries it on (`meetNetwork`), */
const MEET_NEAR = 4;
/** ... at its width, if that is a road's (m), where the street's own end lies this far in under it at most (m). */
const MEET_WIDTH = 4;
const MEET_UNDER = 20;
/** The drawn land lies this much under both this near the join (m). */
const MEET_FOLD = 14;
const MEET_SINK = 0.3;
/** ... and under its sidewalks (m past the edge). */
const MEET_WALK = 2.2;
/** ... easing from its height over at least this far (m), at most this steep on top of its own grade. */
const MEET_EASE = 30;
const MEET_GRADE = 0.07;
/** A survey height (MapDef.streetHeights) this far above the land (m) is on a deck, not the street beneath: unused. */
const SPOT_DECK = 2.5;
/** ... and one this far below the land (m). */
const SPOT_BELOW = 3;
/** Survey heights on a street closer than this (m along) are joined: the correction is interpolated between them. */
const SPOT_GAP = 150;
/** ... past a lone one it fades out over this distance (m). */
const SPOT_FADE = 40;
/**
 * A street surveyed (a spot within SPOT_NEAR m) further than this off the stage road's level where it touches the road
 * is not eased onto it (m): it stands at the rim of the cut, behind the retaining wall.
 */
const SPOT_RIM = 2;
const SPOT_NEAR = 30;
/** A surveyed retaining wall (MapDef.retainingWalls) holds the land at its top this far behind the line (m). */
export const WALL_REACH = 12;
/** ... and at its foot this far in front of it (m). */
const WALL_FRONT = 2;
/** ... where the land differs less than this across the line there is no wall (m). */
const WALL_MIN_STEP = 1;
/** Street kinds whose approach to an overpass is walled. */
const STREET_KINDS_SET = new Set([
  'primary',
  'secondary',
  'tertiary',
  'unclassified',
  'residential',
  'living_street',
  'service',
]);
/** Two dipped streets whose edges are closer than this (m) share one trench: the ground between them is a sunken median. */
const UNDERPASS_SPINE = 12;
/** Concrete walls of an underpass trench: wall face this far beyond the street edge (m; room for the sidewalk). */
export const UNDERPASS_WALL = 2.2;
/** Concrete retaining walls of an overpass approach: wall face this far beyond the street edge (m; room for the sidewalk). */
export const APPROACH_WALL = 2.1;
/** Window of the smoothing over a raised approach way (m). */
const APPROACH_SMOOTHING = 24;
/** Two raised approach streets closer than this (edge to edge) share one fill between them (m). */
const WEDGE_FILL = 10;
/** The walled approach of an overpass reaches this far from the deck end (m, straight line: it follows the street across its ways). */
export const APPROACH_LEN = 75;
/** The ground under a deck stays this far below its road surface inside its footprint (m). */
/** Near a span's ends the ground meets the road: its shoulder gravel stays (m). */
const DECK_END_GRAVEL = 4;
const DECK_SOFFIT_GAP = DECK_DEPTH + 0.3; // below the girders: no ground shows between a wall top and the deck
/** Where a road meets / crosses a more important one it is eased to its height over at least this length (m). */
const JUNCTION_EASE = 30;
/** A ground way this short (m) anchored to other roads at both ends is one straight ramp between them (`anchor`). */
const SHORT_JOINT = 15;
/** Grade of the correction around a parkway lane's end (easeToLaneEnds). */
const LANE_JOINT_GRADE = 0.07;
/** A deck end this far above a road crossing beside it stands over it: no joint (m). */
const PASS_UNDER = 2;
/** Lattice step (m) of the cached natural-land gradient the talus paint reads; the fan probes along `TALUS_FAN` x reach. */
const TALUS_CELL = 4;
const TALUS_FAN = [0.35, 0.7, 1];
/** Largest `minPathHw` (0.75 x the terrain tile's vertex step) that paints from the lattice (steps 1-2 m, and physics). */
const TALUS_FINE = 2;
/**
 * Nodes per side of a cached gradient tile, and the tiles kept (least recently entered dropped first): enough for the
 * fine terrain tiles round the camera; coarser ones (`TALUS_FINE`) skip the lattice, or they would thrash it.
 */
const TALUS_TILE = 64;
const TALUS_TILES = 96;
/** Splat mixes of a talus face and of the scree fan below it ([grass, dirt, rock, gravel]). */
const TALUS_FACE = [0.22, 0.56, 0.2, 0.02];
const TALUS_SCREE = [0.2, 0.46, 0.2, 0.14];

/** The end of an overpass street deck: the streets within `len` m of it climb on a walled fill (concrete retaining walls). */
export interface ApproachSite {
  x: number;
  z: number;
  /** The deck and which of its ends. */
  deck: number;
  deckAtEnd: boolean;
  len: number;
}

/** Round a v1 deck's end a junction's paving comes down from it over this length (m): `pavingAtDeck`. */
const DECK_LAP = 2;
/** ... from this far inside the deck's edge (m). */
const DECK_IN = 0.2;
/** `drivenGround` keeps its metre points in tiles this wide (2^n m), at most this many before it starts over. */
const DRIVEN_TILE = 6;
const DRIVEN_TILES = 1024;
/** A drop inside one grid cell (m), and how close under its high side a road along it lies (m): `drivenGround`. */
const DROP = 0.5;
const LEVEL_TO = 0.2;

/**
 * The ground as it is driven and drawn: `gen`'s heights on the terrain's 1 m grid, flat triangles between (`Heightfield.height`).
 * Paving laid on `gen.height` itself followed its steps where two roads' carves meet: a near-vertical face, a dark slit.
 * Along a drop the road's own level counts by `level` (0..1): the grid's slope starts up to a metre in from its edge.
 */
function drivenGround(
  gen: TerrainGenerator,
): (x: number, z: number, level?: number) => number {
  const n = 1 << DRIVEN_TILE;
  const tiles = new Map<number, Float32Array>();
  // (the tile asked last: the next point is nearly always in it)
  let tile: Float32Array = new Float32Array(0);
  let at = NaN;
  const h = (i: number, j: number): number => {
    // (tile numbers under 2^15 either way: the key stays a small integer)
    const k =
      (((i >> DRIVEN_TILE) + 16384) << 15) | ((j >> DRIVEN_TILE) + 16384);
    if (k !== at) {
      let t = tiles.get(k);
      if (!t) {
        if (tiles.size >= DRIVEN_TILES) tiles.clear();
        tiles.set(k, (t = new Float32Array(n * n).fill(NaN)));
      }
      tile = t;
      at = k;
    }
    const o = (j & (n - 1)) * n + (i & (n - 1));
    let v = tile[o];
    if (v !== v) {
      const own = tile;
      own[o] = gen.height(i, j);
      // (as the float it is kept as)
      v = own[o];
    }
    return v;
  };
  return (x, z, level = 0) => {
    const i = Math.floor(x);
    const j = Math.floor(z);
    const fx = x - i;
    const fz = z - j;
    const h00 = h(i, j);
    const h11 = h(i + 1, j + 1);
    const over = fx > fz;
    const hc = over ? h(i + 1, j) : h(i, j + 1);
    const y = over
      ? h00 + (hc - h00) * fx + (h11 - hc) * fz
      : h00 + (h11 - hc) * fx + (hc - h00) * fz;
    const top = Math.max(h00, h11, hc);
    if (!level || top - Math.min(h00, h11, hc) < DROP) return y;
    const own = gen.height(x, z);
    return own > y && top - own < LEVEL_TO ? y + (own - y) * level : y;
  };
}

export class TerrainGenerator {
  readonly road: Road;
  /** Stage-road deck surface above the street beneath (m). */
  private readonly bridgeClearance: number;
  /** Surveyed retaining walls (MapDef.retainingWalls), with the land level on each side. */
  walls?: RetainingWalls;
  private wq: WallQuery = newWallQuery();
  private wallRq: RoadQuery = newRoadQuery();
  private wallPq: PathQuery = newPathQuery();
  private noise: Noise2D;
  private detailNoise: Noise2D;
  /** The verge's relief (`RoadDef.verge`). */
  private vergeNoise: Noise2D;
  private vergeFlat?: Uint8Array;
  private q: RoadQuery = newRoadQuery();
  private pq: PathQuery = newPathQuery();
  private pq2: PathQuery = newPathQuery();
  /** Lane query of the firm pads (`PadField.applyFirm`). */
  private firmQ: PathQuery = newPathQuery();

  /** On (or within 0.5 m of) a lane: the firm pads leave it alone. */
  private readonly onLane = (x: number, z: number): boolean => {
    if (!this.paths) return false;
    const fq = this.paths.query(x, z, this.firmQ);
    return fq.found && fq.distance <= fq.halfWidth + 0.5;
  };
  private cq: PathQuery = newPathQuery();
  private dq: RoadQuery = newRoadQuery();
  /** The splat's own road query (`paintScree`): the height queries keep theirs. */
  private sq: RoadQuery = newRoadQuery();
  /** 1 = path is a bridge deck (OSM bridge=yes): not carved into the ground, lifted over lower roads. */
  private deckFlag = new Uint8Array(0);
  /** 1 = a road in the highway's cut beside the carriageways (MapDef.parkwayLanes): treated as a carriageway. */
  private laneFlag: Uint8Array = new Uint8Array(0);
  /** 1 = path is a railway track (MapDef.railways): ballast bed, never anchored to the roads it crosses. */
  private railFlag = new Uint8Array(0);
  /** 1 = a motorway / trunk crossing beneath a stage-road bridge span (the stage road is not the highway here). */
  private highwayUnder = new Uint8Array(0);
  private hasDeckPaths = false;
  /** Streets that pass under a bridge / deck: an underpass trench with sheer concrete walls (cut-wall-mesh.ts). */
  private readonly underpass = new Set<number>();
  /** Overpass approaches with sheer concrete retaining walls (cut-wall-mesh.ts draws them). */
  readonly approaches: ApproachSite[] = [];
  /** Per underpass street: how far the dip lowered the profile below the land (m), per profile sample. */
  private readonly underpassDip = new Map<number, Float32Array>();
  private readonly capQ = newPathQuery();
  /** Natural-land gradient on a `TALUS_CELL` lattice (talus paint), in tiles of `TALUS_TILE`² nodes (gx, gz, scree fan weight; NaN = not yet). */
  private readonly gradTiles = new Map<number, Float32Array>();
  private gradKey = NaN;
  private gradTile: Float32Array | null = null;
  private readonly capQ2 = newPathQuery();
  private readonly slabQ = newPathQuery();
  private readonly isDeckPath = (pi: number): boolean =>
    this.deckFlag[pi] === 1;
  /** 1 = a deck that crosses a portal slab: a street at the structure's level, never lifted over / dipped under anything else. */
  private portalDeck = new Uint8Array(0);
  /** Culverts (MapDef.culverts): planned on first use against the carved ground (empty while planning). */
  private culvertSites?: CulvertSite[];
  private readonly culvertQ = newPathQuery();
  /** Path accept filters (decks are not ground). */
  private readonly onGround = (pi: number): boolean => this.deckFlag[pi] === 0;
  /** Ground ways lifted by `raiseApproaches` (a deck's approach): their heights come from the deck, so they are solved first. */
  private approachWays = new Set<number>();
  /** A road on the ground, not a foot way (a trail climbs a rock cut's bank, it does not open it). */
  private readonly roadOnGround = (pi: number): boolean =>
    this.deckFlag[pi] === 0 && this.paths!.paths[pi].width > FOOT_WIDTH;
  /** A mainline carriageway of the divided highway (ground level): cut sheer like the stage road, walls beyond it. */
  isCarriageway(pi: number): boolean {
    const p = this.paths!.paths[pi];
    return (
      !p.bridge &&
      p.surface === 'tarmac' &&
      (p.kind === 'motorway' || p.kind === 'trunk' || this.laneFlag[pi] === 1)
    );
  }
  /** A road in the highway's cut beside the carriageways (MapDef.parkwayLanes). */
  isParkwayLane(pi: number): boolean {
    return this.laneFlag[pi] === 1;
  }

  /** Paths `a` and `b` share an end node (one street split into OSM ways, or a junction at an end). */
  private joinsEnd(a: number, b: number): boolean {
    const pa = this.paths!.paths[a].pts;
    const pb = this.paths!.paths[b].pts;
    for (const i of [0, pa.length - 2])
      for (const j of [0, pb.length - 2])
        if (
          Math.abs(pa[i] - pb[j]) < 2.5 &&
          Math.abs(pa[i + 1] - pb[j + 1]) < 2.5
        )
          return true;
    return false;
  }
  /** A street in an underpass trench (passes under a stage-road span or a deck of another road). */
  isUnderpass(pi: number): boolean {
    return this.underpass.has(pi);
  }
  /** (x, z) is in or right beside an underpass trench (floor, walls, the top of the walls + `margin`): no trees there. */
  inUnderpassTrench(x: number, z: number, margin = 4): boolean {
    if (!this.paths || !this.underpass.size) return false;
    const pq = this.paths.query(x, z, this.capQ2, undefined, (qi) =>
      this.underpass.has(qi),
    );
    return (
      pq.found &&
      pq.distance - pq.halfWidth <=
        UNDERPASS_WALL + CUT_SETBACK + CUT_RISE + margin &&
      this.underpassDipAt(pq.path, pq.along) > 1
    );
  }
  /** The deck end has a walled approach (its wing walls would stand inside the approach wall). */
  hasApproach(deck: number, deckAtEnd: boolean): boolean {
    return this.approaches.some(
      (a) => a.deck === deck && a.deckAtEnd === deckAtEnd,
    );
  }
  /** 0..1: how strongly (x, z) lies in the walled approach of an overpass (1 at its deck end, 0 APPROACH_LEN m away). */
  approachWeightAt(x: number, z: number): number {
    let w = 0;
    for (const a of this.approaches) {
      const d = Math.hypot(x - a.x, z - a.z);
      if (d >= a.len) continue;
      w = Math.max(w, 1 - smoothstep(a.len * 0.7, a.len, d));
    }
    return w;
  }
  /** How far the street's profile lies below the land at `along` metres (underpass streets, else 0). */
  underpassDipAt(pi: number, along: number): number {
    const d = this.underpassDip.get(pi);
    if (!d) return 0;
    const f = Math.min(
      d.length - 1,
      Math.max(0, (along / this.paths!.lengths[pi]) * (d.length - 1)),
    );
    const k = Math.floor(f);
    return d[k] + (d[Math.min(d.length - 1, k + 1)] - d[k]) * (f - k);
  }
  /** The deck of a mainline carriageway (opposite carriageway on a bridge): its cut walls continue beside it. */
  isCarriagewayDeck(pi: number): boolean {
    const p = this.paths!.paths[pi];
    return (
      !!p.bridge &&
      !this.portalDeck[pi] &&
      p.surface === 'tarmac' &&
      (p.kind === 'motorway' || p.kind === 'trunk')
    );
  }
  /** A street deck crossing a portal slab (a street at the structure's level). */
  isPortalDeck(pi: number): boolean {
    return this.portalDeck[pi] === 1;
  }
  /** The stage road is inside an `under` span at `along` (a portal: the walls stay sheer whatever runs on top). */
  underSpanAt(along: number): boolean {
    for (const sp of this.underSpans)
      if (along >= sp.from - 2 && along <= sp.to + 2) return true;
    return false;
  }
  /** Real-world elevation (maps with terrain.heightmap). */
  readonly real?: RealHeight;
  readonly landcover?: Landcover;
  /** Other roads / tracks (not the stage road). */
  readonly paths?: PathNetwork;
  /** The v2 network's side roads (not footpaths) as v1 paths, for the carve's cut rules (`NetworkDef.carvedLand`). */
  private readonly sideWays?: PathNetwork;
  /** The network's footpaths / hiking trails (`Template.footpath`): their dirt in the splat. */
  private trails?: PathNetwork;
  /** Canals / drains / streams (carved channels). */
  readonly channels?: PathNetwork;
  /** Lakes / ponds / reservoirs (carved basins, one water level each). */
  readonly lakes?: Lakes;
  private lq: LakeQuery = newLakeQuery();
  /** Where other roads / tracks meet the stage road, sorted along the stage. */
  readonly junctions: Junction[] = [];
  /** Structures the stage road runs under (`RoadSpan` kind `under`): slab, walls, pad (portals.ts). */
  readonly portals: Portals;
  /** Junction plazas on top of the portals (MapDef.junctionPlazas, plazas.ts). */
  plazas: Plazas;
  private readonly underSpans: { from: number; to: number }[];
  /** Smoothed, grade-limited height of each path every PROFILE_STEP m (other roads are flat, not DEM bumps). */
  private pathProfiles: Float32Array[] = [];
  /** Survey corrections of each path's land profile (MapDef.streetHeights): [along, dy, along, dy, ...] by along. */
  private spotCorr: Float32Array[] = [];
  /** Bank height of each channel every PROFILE_STEP m: smoothed, never rising downstream. */
  private bankProfiles: Float32Array[] = [];
  /** `terrain.ditches` for each channel whose kind it lists (a narrow V ditch), else undefined. */
  private ditchDefs: (DitchDef | undefined)[] = [];
  private coverSplatTable?: Float32Array;
  private fieldZones?: Uint8Array;
  /** Graded lots (terrain.pads); set last, so the road and path profiles are taken from the land. */
  private pads?: PadField;
  /** Road engine v2 (MapDef.network): the solved road network and its terrain / surface queries. */
  readonly net?: Network;
  readonly netField?: NetField;

  constructor(readonly map: MapDef) {
    this.noise = new Noise2D(map.seed);
    this.detailNoise = new Noise2D(map.seed + 101);
    this.vergeNoise = new Noise2D(map.seed ^ 0x7e26e);
    if (map.terrain.heightmap)
      this.real = new RealHeight(map.terrain.heightmap);
    if (map.landcover) {
      const lc = (this.landcover = new Landcover(map.landcover));
      const lcDef = lc.def; // with the painted zones
      const table = (this.coverSplatTable = new Float32Array(
        lcDef.zones.length * 4,
      ));
      lcDef.zones.forEach((z, i) =>
        table.set(lcDef.splat[z.cover] ?? [1, 0, 0, 0], i * 4),
      );
      this.fieldZones = lc.zoneMask(lcDef.fields?.covers ?? []);
    }
    // The stage road follows the terrain without water channels (it bridges them).
    this.road = new Road(map.road, (x, z) => this.naturalHeight(x, z, false));
    this.bridgeClearance = map.road.bridgeClearance ?? BRIDGE_CLEARANCE;
    this.underSpans = (map.road.spans ?? []).filter(
      (sp) => sp.kind === 'under',
    );
    this.portals = new Portals([], this.road);
    this.plazas = new Plazas([], this.portals);
    // (`NetworkDef.carvedLand`: the network's side roads keep their mouths out of the v1 rock / earth cuts, as v1's paths)
    if (map.network?.carvedLand)
      this.sideWays = netSideWays(map.network, this.road);
    // Railway tracks join the other roads (after them: the road indices stay those of map.paths).
    const allPaths = [...(map.paths ?? []), ...railPaths(map.railways ?? [])];
    if (allPaths.length) {
      // Side roads are extended up to the stage road (junctions).
      // Streets over a parkway that runs under them become bridge decks, then side roads are joined to the stage road.
      const joined = connectPaths(
        alignTwinDeckEnds(
          alignParallelDecks(
            trimMergingDecks(
              dropDuplicateDecks(
                bridgeOverUnderSpans(
                  markParkwayLanes(
                    separateStreets(
                      matchCarriagewayWidth(
                        dropDuplicateDecks(allPaths),
                        this.road,
                      ),
                      this.road,
                    ),
                    this.road,
                    map.parkwayLanes,
                  ),
                  this.road,
                ).paths,
              ),
            ),
            this.road,
          ),
        ),
        this.road,
        !map.cityStreets,
      );
      // Junction path indices into the network (without the water ways).
      const index: number[] = [];
      let kept = 0;
      for (const p of joined.paths)
        index.push(p.surface === 'water' ? -1 : kept++);
      this.junctions = joined.junctions.map((j) => ({
        ...j,
        path: index[j.path],
      }));
      this.paths = new PathNetwork(
        joined.paths.filter((p) => p.surface !== 'water'),
      );
      this.deckFlag = Uint8Array.from(this.paths.paths, (p) =>
        p.bridge ? 1 : 0,
      );
      this.hasDeckPaths = this.deckFlag.some((f) => f === 1);
      this.laneFlag = Uint8Array.from(this.paths.paths, (p) =>
        p.parkwayLane ? 1 : 0,
      );
      this.railFlag = Uint8Array.from(this.paths.paths, (p) =>
        p.kind === RAIL_KIND ? 1 : 0,
      );
      this.highwayUnder = Uint8Array.from(this.paths.paths, (_p, pi) =>
        this.crossesUnderSpan(pi) ? 1 : 0,
      );
      const water = joined.paths.filter((p) => p.surface === 'water');
      if (water.length) {
        this.channels = new PathNetwork(water);
        const ditches = map.terrain.ditches;
        this.ditchDefs = water.map((p) =>
          ditches?.kinds.includes(p.kind) ? ditches : undefined,
        );
        this.bankProfiles = water.map((_, i) => this.buildBankProfile(i));
        this.joinTributaries();
      }
      // Portals (the slab the street grid sits on where the parkway is sunken) before the profiles: decks are
      // lifted onto them, streets on the structure are raised with the land.
      this.portals = new Portals(
        buildPortals(this.road, this.paths, {
          clearance: DECK_CLEARANCE,
          wallOffset: map.road.shoulder + (map.road.cutWalls?.offset ?? 1.6),
          isCarriageway: (pi) => this.isCarriageway(pi),
        }),
        this.road,
      );
      this.plazas = new Plazas(
        map.junctionPlazas ?? [],
        this.portals,
        map.plazaIslands,
        map.junctionAreas,
        map.ribbonAreas,
        (x, z) => this.inOpenCut(x, z),
      );
      this.portalDeck = Uint8Array.from(this.paths.paths, (p, pi) => {
        if (!p.bridge || this.portals.empty) return 0;
        const pt = { x: 0, z: 0 };
        const L = this.paths!.lengths[pi];
        for (let a = 0; a <= L; a += PROFILE_STEP) {
          this.paths!.pointAt(pi, a, pt);
          if (this.portals.inside(pt.x, pt.z)) return 1;
        }
        return 0;
      });
      if (map.streetHeights?.length)
        this.spotCorrections(this.paths, map.streetHeights);
      this.buildPathProfiles(this.paths);
    }
    if (map.lakes?.length) {
      const lakes = (this.lakes = new Lakes(map.lakes));
      // A fixed level (sea level metres) is shifted like the heightmap; otherwise the shore decides.
      const off = map.terrain.heightmap?.offset ?? 0;
      lakes.levels = lakes.polys.map((p, i) => {
        const lv = map.lakes![i].level;
        return lv !== undefined ? lv - off : this.lakeLevel(p);
      });
    }
    if (map.terrain.pads?.length)
      this.pads = new PadField(map.terrain.pads, this.road, (x, z) =>
        this.naturalHeight(x, z, false, false),
      );
    if (map.retainingWalls?.length) this.buildWalls(map.retainingWalls);
    if (map.network) {
      // v2: the network owns the ground under the roads (world/v2/); the stage road's heights come from it.
      // (`carvedLand`: the land as the v1 rules carve it for the stage road, its profile the Road's own)
      const natural = map.network.carvedLand
        ? (x: number, z: number) => {
            const h = this.heightUncapped(x, z);
            this.carvedAt = [x, z, h];
            return h;
          }
        : (x: number, z: number) => this.naturalHeight(x, z);
      const net = (this.net = new Network(
        map.network,
        this.road,
        natural,
        map.cityStreets,
        map.network.stageKept ? (x, z) => this.otherDeckAt(x, z) : undefined,
      ));
      if (map.network.stageKept) {
        const ground = (net.drape = drivenGround(this));
        net.deckLevel = (x, z) => this.pavingAtDeck(x, z, ground);
      }
      if (map.network.pathsKept) net.paths = this.paths;
      const field = (this.netField = new NetField(net, natural));
      if (map.road.rockCuts?.stretches?.some((st) => st.mouth))
        field.rockFace = (x, z) => this.rockFaceAt(x, z);
      const foot = net.ways.filter((w) => w.tpl.footpath && !w.internal);
      if (foot.length)
        this.trails = new PathNetwork(
          foot.map((w) => ({
            kind: 'path',
            width: w.tpl.laneW,
            surface: 'dirt',
            pts: Array.from({ length: w.al.n * 2 }, (_, i) =>
              i % 2 === 0 ? w.al.x[i >> 1] : w.al.z[i >> 1],
            ),
          })),
        );
      field.forget();
      net.decideWalls(
        // (a survey plaza behind the wall is paving at its level too: the wall holds it up to the higher of the two, no
        // earth slope or plaza edge standing over the wall top)
        (x, z, self, ref) => {
          const a = field.sectionHeightOther(x, z, self, ref);
          const b = field.plazaNear(x, z);
          return a === undefined ? b : b === undefined ? a : Math.max(a, b);
        },
        (x, z, y, self, pad = 0.3) =>
          field.sectionByOther(x, z, y, self, pad, ROAD_STEP),
        (x, z, self) => field.ground(x, z, self),
      );
      if (map.network.farPaths && this.paths) this.meetNetwork(net);
      field.paveBridgeEnds();
      field.forget();
    }
  }

  /** Where the streets of `farPaths` and the network's roads meet, and how far past its edges a street is paved there. */
  private meets: { x: number; z: number; walk: number }[] = [];

  /**
   * How far the drawn land drops at (x, z), `sink` or further under a street there (m): the two roads' grounds fold
   * along the join, and the fold came up through the asphalt.
   */
  meetSink(x: number, z: number, sink: number): number {
    const at = this.meets.find((m) => Math.hypot(x - m.x, z - m.z) < MEET_FOLD);
    if (!at) return sink;
    const q = this.paths!.query(x, z, this.pq, 'tarmac');
    if (!q.found) return sink;
    const inside = q.halfWidth + at.walk - q.distance;
    return inside > 0 ? Math.max(sink, MEET_SINK * Math.min(1, inside)) : sink;
  }

  /**
   * `NetworkDef.farPaths`: a street carrying on where a network road ends comes in at that road's height there, easing
   * back to its own line (each has its own profile over the same land: metres apart on a slope), and at its width.
   */
  private meetNetwork(net: Network): void {
    const paths = this.paths!;
    const pt = { x: 0, z: 0 };
    const ends = [...net.nodes.values()].filter(
      (nd) => nd.kind === 'end' && nd.ends.length,
    );
    this.pathProfiles.forEach((ys, pi) => {
      if (this.railFlag[pi] || paths.paths[pi].bridge) return;
      const L = paths.lengths[pi];
      const line = ys.map((_, i) => (i / (ys.length - 1)) * L);
      const at = Array.from(line, (a) => {
        paths.pointAt(pi, a, pt);
        return [pt.x, pt.z];
      });
      for (const nd of ends) {
        let k = -1;
        let best = MEET_NEAR;
        at.forEach(([x, z], i) => {
          const d = Math.hypot(x - nd.x, z - nd.z);
          if (d < best) [best, k] = [d, i];
        });
        if (k < 0) continue;
        const { way, atEnd } = nd.ends[0];
        const off = way.y[atEnd ? way.al.n - 1 : 0] - ys[k];
        // (not where a foot trail ends beside a road, nor where a road ends part way along another, nor a street between
        // sidewalks: they stand at the street's own width)
        const width =
          (way.sec.paveL + way.sec.paveR) *
          scaleAt(way, atEnd ? way.al.n - 1 : 0);
        const under = Math.min(line[k], L - line[k]);
        const walks = [...way.sec.left, ...way.sec.right].some(
          (e) => e.kind === 'kerb' || e.kind === 'sidewalk',
        );
        this.meets.push({ x: nd.x, z: nd.z, walk: walks ? MEET_WALK : 0 });
        if (width >= MEET_WIDTH && under < MEET_UNDER && !walks)
          paths.meetWidth(pi, line[k] > L / 2, width, under + PROFILE_STEP);
        const reach = Math.max(MEET_EASE, Math.abs(off) / MEET_GRADE);
        for (let i = 0; i < ys.length; i++)
          ys[i] +=
            off *
            (1 -
              smoothstep(
                0,
                reach,
                Math.max(0, Math.abs(line[i] - line[k]) - PROFILE_STEP),
              ));
        // (what runs on in under the network road follows it: a slope of its own came up through that road's paving)
        if (under >= MEET_UNDER) continue;
        const { x: wx, z: wz, n } = way.al;
        for (
          let i = k;
          i >= 0 && i < ys.length;
          i += line[k] > L / 2 ? 1 : -1
        ) {
          let q = 0;
          let near = Infinity;
          for (let j = 0; j < n; j++) {
            const d = Math.hypot(at[i][0] - wx[j], at[i][1] - wz[j]);
            if (d < near) [near, q] = [d, j];
          }
          ys[i] = way.y[q];
        }
      }
    });
  }

  /**
   * Surveyed retaining walls: the land level on each side of every vertex, from the finished terrain - the top a few
   * metres behind the line (the higher side), the foot just in front of it.
   */
  private buildWalls(lines: number[][]): void {
    const walls = new RetainingWalls(lines);
    const at = (x: number, z: number, tx: number, tz: number, l: number) =>
      this.height(x + tz * l, z - tx * l);
    walls.lines.forEach((l, w) => {
      const n = l.length / 2;
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1);
        const b = Math.min(n - 1, i + 1);
        const dx = l[b * 2] - l[a * 2];
        const dz = l[b * 2 + 1] - l[a * 2 + 1];
        const dl = Math.hypot(dx, dz) || 1;
        const [x, z, tx, tz] = [l[i * 2], l[i * 2 + 1], dx / dl, dz / dl];
        // (the DEM blurs the step over ~10 m each side: the plateau and the foot are read that far out)
        const top = (sg: number) =>
          Math.max(
            at(x, z, tx, tz, sg * 6),
            at(x, z, tx, tz, sg * 10),
            at(x, z, tx, tz, sg * 14),
          );
        const foot = (sg: number) =>
          Math.min(
            at(x, z, tx, tz, sg * 1.5),
            at(x, z, tx, tz, sg * 4),
            at(x, z, tx, tz, sg * 8),
          );
        const sg = top(1) >= top(-1) ? 1 : -1;
        walls.highs[w][i] = top(sg);
        walls.lows[w][i] = foot(-sg);
        walls.sides[w][i] =
          walls.highs[w][i] - walls.lows[w][i] >= WALL_MIN_STEP ? sg : 0;
      }
      // A little smoothing along the wall (the samples cross other roads' carves).
      for (const arr of [walls.highs[w], walls.lows[w]]) {
        const src = arr.slice();
        for (let i = 1; i < n - 1; i++)
          arr[i] = (src[i - 1] + 2 * src[i] + src[i + 1]) / 4;
      }
    });
    this.walls = walls;
  }

  /**
   * The step at a surveyed retaining wall: the land at the wall's foot in front of the face and under its coping (the
   * terrain's rise hides CUT_SETBACK behind the face), rising over CUT_RISE to the top, held there out to WALL_REACH.
   * Roads keep their own surface.
   */
  private applyWalls(x: number, z: number, h: number): number {
    const q = this.walls!.query(x, z, WALL_REACH, this.wq);
    if (!q.found || this.onRoadSurface(x, z)) return h;
    const s = q.side;
    if (s < CUT_SETBACK) {
      const t = s < 0 ? 1 - smoothstep(WALL_FRONT - 1, WALL_FRONT, -s) : 1;
      return h > q.low ? h - (h - q.low) * t : h;
    }
    if (s < CUT_SETBACK + CUT_RISE)
      return (
        q.low +
        (q.high - q.low) * smoothstep(CUT_SETBACK, CUT_SETBACK + CUT_RISE, s)
      );
    const fade = 1 - smoothstep(WALL_REACH - 3, WALL_REACH, s);
    return h < q.high ? h + (q.high - h) * fade : h;
  }

  /** (x, z) is on the stage road (+ shoulder) or a ground road's surface. */
  private onRoadSurface(x: number, z: number): boolean {
    const rq = this.road.query(x, z, this.wallRq);
    if (rq.found && rq.distance <= rq.halfWidth + this.map.road.shoulder)
      return true;
    if (!this.paths) return false;
    const pq = this.paths.query(x, z, this.wallPq, undefined, this.onGround);
    return pq.found && pq.distance <= pq.halfWidth + 0.3;
  }

  /** Smoothing window (m) and grade limit of another road's height line: `PATH_PROFILE`, or the map's `pathProfiles`. */
  private pathProfile(kind: string): [number, number] {
    return (
      this.map.pathProfiles?.[kind] ??
      (this.nycGround ? NYC_PATH_PROFILE[kind] : undefined) ??
      PATH_PROFILE[kind] ??
      PATH_PROFILE_DEFAULT
    );
  }

  /**
   * Water level of a lake: the median land height along its shore (sampled every 2 m),
   * so the basin is cut into the high side and dammed on the low side.
   */
  private lakeLevel(p: Float32Array): number {
    const hs: number[] = [];
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = p[i * 2];
      const az = p[i * 2 + 1];
      const bx = p[((i + 1) % n) * 2];
      const bz = p[((i + 1) % n) * 2 + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let s = 0; s < steps; s++)
        hs.push(
          this.naturalHeight(
            ax + ((bx - ax) * s) / steps,
            az + ((bz - az) * s) / steps,
            false,
          ),
        );
    }
    hs.sort((a, b) => a - b);
    return hs[hs.length >> 1] - LAKE_RIM;
  }

  /**
   * Height lines of the other roads: the land along each centreline (bridging channels),
   * smoothed + grade limited like the stage road. Then each one is eased to the height of the
   * roads it meets or crosses (stage road first, then finished roads), so junctions and crossings
   * have no steps.
   *
   * Two passes: first the bridge decks (OSM bridge=yes), lowest layer first - lifted to clear
   * whatever crosses beneath them, parallel carriageways locked to the stage road - then all the
   * ground roads, widest first, which ease to the finished decks at their ends (the approach fill).
   */
  private buildPathProfiles(net: PathNetwork): void {
    const pt = { x: 0, z: 0 };
    const profiles = (this.pathProfiles = net.paths.map((p, pi) => {
      const L = net.lengths[pi];
      const n = Math.max(2, Math.ceil(L / PROFILE_STEP) + 1);
      const step = L / (n - 1) || 1;
      const [window, grade] = this.pathProfile(p.kind);
      // Streets on top of a portal structure follow the raised land (the pad); the carriageways in the trench and
      // streets running inside the trench do not.
      const raise = !this.trenchPath(net, pi);
      // OSM splits a road into many ways: smooth each with the land along the ways it
      // continues into, so neighbouring ways agree where they meet.
      const ext = window * 0.75;
      const before = this.continuation(
        net,
        pi,
        false,
        ext,
        step,
        raise,
      ).reverse();
      const after = this.continuation(net, pi, true, ext, step, raise);
      const all = new Float32Array(before.length + n + after.length);
      all.set(before);
      for (let i = 0; i < n; i++) {
        net.pointAt(pi, i * step, pt);
        all[before.length + i] =
          this.naturalHeight(pt.x, pt.z, false, raise) +
          this.spotAt(pi, i * step);
      }
      all.set(after, before.length + n);
      smoothProfile(all, window / step);
      limitProfileGrade(all, grade * step);
      smoothProfile(all, 8 / step);
      return all.slice(before.length, before.length + n);
    }));
    const done = new Uint8Array(net.paths.length);
    const rq = newRoadQuery();
    const rq2 = newRoadQuery();
    const pq = newPathQuery();
    const tp = { x: 0, z: 0 };
    const accept = (pi: number) => done[pi] === 1;
    /** Unit direction of path `pi` at `a` metres. */
    const dirAt = (pi: number, a: number, out: number[]) => {
      net.pointAt(pi, a - 3, pt);
      net.pointAt(pi, a + 3, tp);
      const dx = tp.x - pt.x;
      const dz = tp.z - pt.z;
      const l = Math.hypot(dx, dz) || 1;
      out[0] = dx / l;
      out[1] = dz / l;
    };
    const d0 = [0, 0];
    const d1 = [0, 0];
    /**
     * T junctions where the street that ends (`stem`) lies far off the street it joins (`through`): the through street
     * keeps its level, the stem eases to it afterwards (easeStems). Anchoring the through street to the stem's end (the
     * wider street is solved first) pulled it 3 m down mid-block (Austin St at 78th Ave: a 65 % step).
     */
    const stems: {
      stem: number;
      atEnd: boolean;
      through: number;
      a: number;
    }[] = [];
    /** The end of `qi` continues into another way's end (an OSM joint / junction node): not the end of a T stem. */
    const jointEnd = (qi: number, atEnd: boolean): boolean => {
      const q = net.paths[qi].pts;
      const n = q.length;
      const x = atEnd ? q[n - 2] : q[0];
      const z = atEnd ? q[n - 1] : q[1];
      return net.paths.some((o, oi) => {
        if (oi === qi) return false;
        const m = o.pts.length;
        return (
          Math.hypot(o.pts[0] - x, o.pts[1] - z) < 2.5 ||
          Math.hypot(o.pts[m - 2] - x, o.pts[m - 1] - z) < 2.5
        );
      });
    };
    /** Ground street (not a deck / rail / carriageway / lane / deck approach): a T junction there may be re-levelled. */
    const plainStreet = (i: number) =>
      !this.deckFlag[i] &&
      !this.railFlag[i] &&
      !this.portalDeck[i] &&
      !this.laneFlag[i] &&
      !this.isCarriageway(i) &&
      !this.approachWays.has(i) &&
      net.paths[i].surface === 'tarmac' &&
      !/^(motorway|trunk)/.test(net.paths[i].kind);

    /** Ease path `pi` to the stage road / finished roads it meets; returns the samples locked to the stage road. */
    const anchor = (pi: number): Uint8Array => {
      const p = net.paths[pi];
      const ys = profiles[pi];
      const n = ys.length;
      const step = net.lengths[pi] / (n - 1) || 1;
      const locked = new Uint8Array(n);
      const motorway =
        p.kind === 'motorway' ||
        p.kind === 'motorway_link' ||
        this.laneFlag[pi] === 1;
      // A street on top of a portal (not in its trench) does not meet the road passing beneath it (B8: a street off
      // Myrtle Ave was pulled 6 m down to the parkway).
      const onTop = this.nycGround && !motorway && !this.trenchPath(net, pi);
      // Anchors: samples lying on the stage road / a finished road -> height difference.
      const at: number[] = [];
      const dy: number[] = [];
      for (let i = 0; i < n; i++) {
        net.pointAt(pi, i * step, pt);
        this.road.query(pt.x, pt.z, rq);
        if (p.junction !== false && rq.found) {
          let onRoad =
            rq.distance <= rq.halfWidth + 1.5 &&
            !(
              onTop &&
              this.underSpans.some(
                (sp) => rq.along > sp.from && rq.along < sp.to,
              )
            );
          // The other carriageway of a divided highway runs beside the stage road at its level.
          if (!onRoad && motorway && rq.distance <= PARALLEL_REACH) {
            dirAt(pi, i * step, d0);
            const s = this.road.samples[rq.index];
            onRoad = Math.abs(d0[0] * s.tx + d0[1] * s.tz) > 0.9;
            if (onRoad) locked[i] = 1;
          }
          if (
            onRoad &&
            !locked[i] &&
            Math.abs(rq.height - ys[i]) > SPOT_RIM &&
            this.spotNear(pi, i * step, SPOT_NEAR)
          )
            onRoad = false;
          if (onRoad) {
            at.push(i * step);
            dy.push(rq.height - ys[i]);
            continue;
          }
        }
        net.query(pt.x, pt.z, pq, undefined, accept);
        let tol = 0.5;
        if (p.levelBeside && pq.found) {
          dirAt(pi, i * step, d0);
          dirAt(pq.path, pq.along, d1);
          if (Math.abs(d0[0] * d1[0] + d0[1] * d1[1]) > 0.9)
            tol = p.width / 2 + 0.5;
        }
        if (pq.found && pq.distance <= pq.halfWidth + tol) {
          // A road passing under a deck is not joined to it: only the deck ends count - and a deck end well above
          // a road that crosses it (not ending there, not running on along the deck) is not a joint either (a
          // carriageway passing right beside a ramp deck's end was lifted onto the deck).
          if (this.deckFlag[pq.path]) {
            if (pq.along > 4 && pq.along < net.lengths[pq.path] - 4) continue;
            if (
              this.pathHeight(pq.path, pq.along) - ys[i] > PASS_UNDER &&
              !this.meetsEnd(net, pi, pq.path, pq.along < 4)
            ) {
              const a = i * step;
              dirAt(pi, a, d0);
              dirAt(pq.path, pq.along, d1);
              if (Math.abs(d0[0] * d1[0] + d0[1] * d1[1]) < CROSS_COS) continue;
            }
          }
          const target =
            this.pathHeight(pq.path, pq.along) +
            (this.railFlag[pq.path] ? BALLAST_H : 0);
          // A street ending here (a T) far off this street's own level: this one keeps its level (see `stems`).
          const qL = net.lengths[pq.path];
          const a = i * step;
          if (
            this.nycGround &&
            Math.abs(target - ys[i]) > T_STEP &&
            a > 8 &&
            a < net.lengths[pi] - 8 &&
            (pq.along < 3 || pq.along > qL - 3) &&
            plainStreet(pi) &&
            plainStreet(pq.path) &&
            !jointEnd(pq.path, pq.along > qL / 2)
          ) {
            if (!stems.some((t) => t.stem === pq.path && t.through === pi))
              stems.push({
                stem: pq.path,
                atEnd: pq.along > qL / 2,
                through: pi,
                a,
              });
            continue;
          }
          at.push(a);
          // A level crossing meets the top of the ballast (where the rails are), not the formation.
          dy.push(target - ys[i]);
        }
      }
      // Correction: exact at the anchors, linear between neighbouring anchors, fading out
      // with distance from the nearest one (longer for big height differences, so the
      // ramp stays near the road's grade limit).
      if (at.length) {
        const grade = this.pathProfile(p.kind)[1];
        let maxDy = 0;
        for (const d of dy) maxDy = Math.max(maxDy, Math.abs(d));
        const ease = Math.min(
          150,
          Math.max(JUNCTION_EASE, (1.5 * maxDy) / grade),
        );
        let k = 0;
        for (let i = 0; i < n; i++) {
          const a = i * step;
          while (k + 1 < at.length && at[k + 1] <= a) k++;
          const l = at[k] <= a ? k : -1;
          const r = l < 0 ? 0 : l + 1 < at.length ? l + 1 : -1;
          const dl = l >= 0 ? a - at[l] : Infinity;
          const dr = r >= 0 ? at[r] - a : Infinity;
          const fade = 1 - smoothstep(0, ease, Math.min(dl, dr));
          if (fade <= 0) continue;
          const d =
            l >= 0 && r >= 0
              ? dy[l] + ((dy[r] - dy[l]) * dl) / (dl + dr || 1)
              : dy[l >= 0 ? l : r];
          ys[i] += d * fade;
        }
        // A short connector anchored at both ends (a few metres of street between two others): one straight ramp
        // from end to end - locking its ends to each neighbour left a flat-ramp-flat S with two kinks in 9 m.
        const L = net.lengths[pi];
        if (
          !this.deckFlag[pi] &&
          L <= SHORT_JOINT &&
          at[0] <= step &&
          at[at.length - 1] >= L - step
        )
          for (let i = 1; i < n - 1; i++)
            ys[i] = ys[0] + ((ys[n - 1] - ys[0]) * i) / (n - 1);
      }
      return locked;
    };

    /** Lift deck `pi` clear of the roads crossing beneath it (never lowers; never moves locked samples). */
    const lift = (pi: number, locked: Uint8Array) => {
      const p = net.paths[pi];
      const ys = profiles[pi];
      const n = ys.length;
      const step = net.lengths[pi] / (n - 1) || 1;
      const req = new Float32Array(n).fill(-Infinity);
      let any = false;
      for (let i = 0; i < n; i++) {
        if (locked[i]) continue;
        const a = i * step;
        net.pointAt(pi, a, pt);
        dirAt(pi, a, d0);
        const reach = p.width / 2 + 1;
        // A street deck over a portal slab: street level is the slab top, whatever runs beneath; outside the
        // slab it is an ordinary street on the structure's pad (nothing to clear).
        if (this.portalDeck[pi]) {
          const ph = this.portals.at(pt.x, pt.z);
          // The first sample beside the slab counts too (the land there is the level pad): the deck is
          // interpolated between its samples, so its entry onto the slab must not dip under the top.
          if (
            ph &&
            ph.outside === 0 &&
            ph.lateral <= ph.latL + PROFILE_STEP &&
            ph.lateral >= ph.latR - PROFILE_STEP
          ) {
            // At the junction plaza's level where it has one (that is the slab top, or the straight grade between the
            // headwall tops): a deck lifted above it left a raised edge across the street where it meets the plaza.
            const top = this.plazas.empty
              ? ph.top + 0.05
              : Math.max(ph.top, this.plazas.height(pt.x, pt.z) ?? ph.top);
            req[i] = Math.max(req[i], top);
            any = true;
          }
          continue;
        }
        // Crossing the stage road.
        this.road.query(pt.x, pt.z, rq);
        if (rq.found && rq.distance <= rq.halfWidth + reach) {
          const s = this.road.samples[rq.index];
          if (Math.abs(d0[0] * s.tx + d0[1] * s.tz) < CROSS_COS) {
            req[i] = Math.max(req[i], rq.height + DECK_CLEARANCE);
            any = true;
          }
        }
        // Crossing a lower road: any ground road, or a deck of a lower layer (already finished).
        net.query(
          pt.x,
          pt.z,
          pq,
          undefined,
          (qi) =>
            qi !== pi &&
            (this.deckFlag[qi] === 0 ||
              (done[qi] === 1 && (net.paths[qi].layer ?? 1) < (p.layer ?? 1))),
        );
        // A road that only ends at the deck (a street meeting a small bridge at grade) does not pass beneath it.
        const thru =
          pq.found &&
          pq.along > reach + 2 &&
          pq.along < net.lengths[pq.path] - reach - 2;
        if (thru && pq.distance <= pq.halfWidth + reach) {
          dirAt(pq.path, pq.along, d1);
          if (Math.abs(d0[0] * d1[0] + d0[1] * d1[1]) < CROSS_COS) {
            // The other carriageway is locked to the stage road's level later (`anchor`): its land profile (the rim
            // of the cut) stood the B4 decks 2 m too high.
            let below = this.pathHeight(pq.path, pq.along);
            if (this.nycGround && this.isCarriageway(pq.path)) {
              this.road.query(pt.x, pt.z, rq2);
              if (rq2.found && rq2.distance <= PARALLEL_REACH)
                below = rq2.height;
            }
            req[i] = Math.max(
              req[i],
              below +
                (this.railFlag[pq.path] ? RAIL_CLEARANCE : DECK_CLEARANCE),
            );
            any = true;
          }
        }
      }
      if (!any) return;
      const lim = DECK_GRADE * step;
      for (let i = 0; i < n; i++) if (req[i] > ys[i]) ys[i] = req[i];
      for (let pass = 0; pass < 8; pass++) {
        let changed = false;
        for (let i = 1; i < n; i++) {
          if (!locked[i] && ys[i] < ys[i - 1] - lim)
            [ys[i], changed] = [ys[i - 1] - lim, true];
        }
        for (let i = n - 2; i >= 0; i--) {
          if (!locked[i] && ys[i] < ys[i + 1] - lim)
            [ys[i], changed] = [ys[i + 1] - lim, true];
        }
        if (!changed) break;
      }
    };

    const all = net.paths.map((_, i) => i);
    const decks = all
      .filter((i) => this.deckFlag[i])
      .sort(
        (a, b) =>
          (net.paths[a].layer ?? 1) - (net.paths[b].layer ?? 1) ||
          net.paths[b].width - net.paths[a].width ||
          a - b,
      );

    for (const pi of decks) {
      lift(pi, anchor(pi));
      done[pi] = 1;
    }
    if (this.nycGround) this.onDeckStructures(net, profiles);

    this.matchTwinDecks(net, profiles);

    this.raiseApproaches(net, profiles);
    // Railways first and never eased to a road: a road crossing a track at grade meets the rail level instead.
    const ground = all
      .filter((i) => !this.deckFlag[i])
      .sort(
        (a, b) =>
          this.railFlag[b] - this.railFlag[a] ||
          // a deck's approach ways first: the ramp / street that joins them meets their height, not the other way round
          (this.nycGround
            ? Number(this.approachWays.has(b)) -
              Number(this.approachWays.has(a))
            : 0) ||
          net.paths[b].width - net.paths[a].width ||
          a - b,
      );
    for (const pi of ground) {
      if (!this.railFlag[pi]) anchor(pi);
      done[pi] = 1;
    }

    this.dipUnderBridges(net, profiles);
    // The dips moved the streets: ramps and other ground roads that join a dipped street follow it again
    // (their ends were eased to the street's old height). Only the streets count as anchors now - the other
    // joints were met in the first pass, and two anchors at one joint would fight.
    done.fill(0);
    for (const pi of all) if (this.underStreet(pi)) done[pi] = 1;
    for (const pi of ground)
      if (!this.underStreet(pi) && !this.railFlag[pi]) anchor(pi);
    // A street that ends on a dipped street (the mouth of a side street at an underpass) is left at the old level by the
    // pass above: it eases to the dip as a T stem (Woodhaven Blvd service roads: 0.4-0.6 m steps, the ground showed through).
    for (const pi of this.nycGround ? ground : []) {
      if (this.underpass.has(pi) || !plainStreet(pi)) continue;
      const L = net.lengths[pi];
      for (const atEnd of [false, true]) {
        net.pointAt(pi, atEnd ? L : 0, pt);
        net.query(
          pt.x,
          pt.z,
          pq,
          'tarmac',
          (qi) => qi !== pi && this.underpass.has(qi),
        );
        if (
          pq.found &&
          pq.distance <= pq.halfWidth + 0.5 &&
          this.underpassDipAt(pq.path, pq.along) > DIP_STEM &&
          !stems.some((t) => t.stem === pi && t.through === pq.path)
        )
          stems.push({ stem: pi, atEnd, through: pq.path, a: pq.along });
      }
    }

    this.snapDeckEnds(net, profiles);

    this.fitParkwayLanes(net, profiles);

    this.easeToLaneEnds(net, profiles);
    if (this.nycGround) {
      this.equalizeJoints(net, profiles);
      this.easeStems(net, profiles, stems);
    }
    // Junction areas: their surface from the slab and the streets leaving them (before the streets are fitted to it).
    this.plazas.buildFields((x, z) => this.streetHeightAt(x, z));

    this.fitPlazas(net, profiles);
  }

  /**
   * Approach fills: the ground ways a deck continues into (the straightest way at each end, then the way after that ...)
   * climb to the deck end at DECK_GRADE instead of meeting it with a step. OSM splits an approach into short ways that
   * end at junctions; easing each to its own anchors dropped a lifted street 5 m in 10-20 m right past the deck.
   * Only raises; motorway / trunk decks and portal decks are left alone.
   */
  private raiseApproaches(net: PathNetwork, profiles: Float32Array[]): void {
    const raised = new Set<number>();
    this.approachWays = raised;
    net.paths.forEach((p, di) => {
      if (
        !this.deckFlag[di] ||
        this.portalDeck[di] ||
        this.railFlag[di] ||
        p.surface !== 'tarmac' ||
        /^(motorway|trunk)$/.test(p.kind)
      )
        return;
      const yd = profiles[di];
      for (const atEnd of [false, true]) {
        const top = yd[atEnd ? yd.length - 1 : 0];
        const seen = new Set([di]);
        /** Lift the ways from `first` on (entering at `first.qEnd`, then straight on) to the deck end at DECK_GRADE. */
        const climb = (first: { qi: number; qEnd: boolean } | undefined) => {
          let next = first;
          let dist = 0;
          // Step between the deck end and the land line of the approach (relative: on a hillside the street keeps
          // following the hill, the fill tapers off over step / DECK_GRADE metres).
          let rise = NaN;
          for (;;) {
            // Another deck takes over (its own height line), or the approach ends.
            if (!next || this.deckFlag[next.qi] || this.railFlag[next.qi])
              break;
            const { qi, qEnd } = next;
            const ys = profiles[qi];
            const n = ys.length;
            const L = net.lengths[qi];
            const step = L / (n - 1) || 1;
            if (Number.isNaN(rise)) rise = top - ys[qEnd ? n - 1 : 0];
            if (rise - DECK_GRADE * dist <= 0.05) break;
            for (let i = 0; i < n; i++) {
              const d = dist + (qEnd ? L - i * step : i * step);
              const lift = rise - DECK_GRADE * d;
              if (lift > 0) ys[i] += lift;
            }
            dist += L;
            raised.add(qi);
            seen.add(qi);
            next = this.straightOn(net, qi, !qEnd, seen);
          }
        };
        // The way straight on from the deck end, then every other ground way that joins at the deck end node (a cross
        // street at a bridge end met the deck at its height, 5 m above its land, in 4 m).
        climb(this.straightOn(net, di, atEnd, seen));
        const c = net.paths[di].pts;
        const ex = atEnd ? c[c.length - 2] : c[0];
        const ez = atEnd ? c[c.length - 1] : c[1];
        for (const qi of this.nycGround
          ? this.waysEndingNear(net, ex, ez)
          : []) {
          const q = net.paths[qi];
          if (
            seen.has(qi) ||
            this.deckFlag[qi] ||
            this.railFlag[qi] ||
            q.surface !== 'tarmac' ||
            q.pts.length < 4
          )
            continue;
          const k = q.pts.length;
          for (const qEnd of [false, true]) {
            const qx = qEnd ? q.pts[k - 2] : q.pts[0];
            const qz = qEnd ? q.pts[k - 1] : q.pts[1];
            if (Math.hypot(qx - ex, qz - ez) <= 2.5) climb({ qi, qEnd });
          }
        }
      }
    });
    // Round the kink where the climb meets the street's own grade (the ends are re-met by the anchor pass).
    for (const qi of raised)
      smoothProfile(profiles[qi], APPROACH_SMOOTHING / PROFILE_STEP);
  }

  /** Path `pi` has a node at the start / end of path `qi` (a junction there, not a road passing beside it). */
  private meetsEnd(
    net: PathNetwork,
    pi: number,
    qi: number,
    atStart: boolean,
  ): boolean {
    const b = net.paths[qi].pts;
    const k = b.length;
    const bx = atStart ? b[0] : b[k - 2];
    const bz = atStart ? b[1] : b[k - 1];
    const a = net.paths[pi].pts;
    for (let i = 0; i + 1 < a.length; i += 2)
      if (Math.hypot(a[i] - bx, a[i + 1] - bz) <= JOINT_TOL) return true;
    return false;
  }

  /** The way leaving path `pi`'s start / end straightest (within 60 deg), not in `seen`. */
  private straightOn(
    net: PathNetwork,
    pi: number,
    atEnd: boolean,
    seen: Set<number>,
  ): { qi: number; qEnd: boolean } | undefined {
    const c = net.paths[pi].pts;
    const m = c.length;
    if (m < 4) return undefined;
    const ex = atEnd ? c[m - 2] : c[0];
    const ez = atEnd ? c[m - 1] : c[1];
    let dx = ex - (atEnd ? c[m - 4] : c[2]);
    let dz = ez - (atEnd ? c[m - 3] : c[3]);
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    let best: { qi: number; qEnd: boolean } | undefined;
    let bestDot = 0.5;
    for (const qi of this.waysEndingNear(net, ex, ez)) {
      const q = net.paths[qi];
      if (seen.has(qi) || q.pts.length < 4) continue;
      const k = q.pts.length;
      for (const qEnd of [false, true]) {
        const qx = qEnd ? q.pts[k - 2] : q.pts[0];
        const qz = qEnd ? q.pts[k - 1] : q.pts[1];
        // 2.5 m: a deck end and its approach way can be a dropped OSM stub apart (as snapDeckEnds).
        if (Math.hypot(qx - ex, qz - ez) > 2.5) continue;
        let ox = (qEnd ? q.pts[k - 4] : q.pts[2]) - qx;
        let oz = (qEnd ? q.pts[k - 3] : q.pts[3]) - qz;
        const ol = Math.hypot(ox, oz) || 1;
        ox /= ol;
        oz /= ol;
        const dot = ox * dx + oz * dz;
        if (dot > bestDot) [best, bestDot] = [{ qi, qEnd }, dot];
      }
    }
    return best;
  }

  private readonly cutRq = newRoadQuery();
  private readonly cutQ = newPathQuery();
  /**
   * (x, z) lies in the open cut of the stage road / a carriageway / a parkway lane, out to its retaining wall line + setback
   * (or on the stage road's verge where it runs at grade); never under a portal slab. Junction areas stop there.
   */
  inOpenCut(x: number, z: number): boolean {
    // Under a slab, or beside one along its span (the roadways run in bores there; the ground beside is solid).
    const ph = this.portals.at(x, z);
    if (
      ph &&
      ph.outside === 0 &&
      (ph.inside || ph.lateral > ph.latL0 || ph.lateral < ph.latR0)
    )
      return false;
    // The retaining wall stands on the wall line (cut-wall-mesh.ts): the area is paved up to just behind it.
    const reach = (this.map.road.cutWalls?.offset ?? 1.6) + 0.5;
    const rq = this.road.query(x, z, this.cutRq);
    if (
      rq.found &&
      rq.distance <= rq.halfWidth + this.map.road.shoulder + reach
    )
      return true;
    const net = this.paths;
    if (!net) return false;
    const q = net.query(x, z, this.cutQ, 'tarmac', (qi) =>
      this.isCarriageway(qi),
    );
    return q.found && q.distance <= q.halfWidth + reach;
  }

  private readonly streetQ = newPathQuery();
  /** Height of the ground street at (x, z) (on its ribbon + 1.5 m), undefined off every street. */
  private streetHeightAt(x: number, z: number): number | undefined {
    const net = this.paths!;
    // (a parkway lane too where it leaves a junction area at grade - the lane start: the area sagged 0.8 m under its
    // end; not under a portal slab, where the lanes run beneath the area)
    const lane = !this.portals.inside(x, z);
    const q = net.query(
      x,
      z,
      this.streetQ,
      'tarmac',
      (qi) =>
        (!this.deckFlag[qi] || !!this.portalDeck[qi]) &&
        !this.railFlag[qi] &&
        (!this.isCarriageway(qi) || (lane && this.laneFlag[qi] === 1)),
    );
    if (!q.found || q.distance > q.halfWidth + 1.5) return undefined;
    return this.pathHeight(q.path, q.along);
  }

  /**
   * The streets meeting a parkway lane's end: the lane is pinned to the stage road's level (fitParkwayLanes) after the
   * streets were eased to it, so a street there could stay at the lidar's trench floor 10 m below. Around each such end
   * every ground street is kept within LANE_JOINT_GRADE of the lane's height by distance from the joint (a cone: only
   * the pit is filled, a street already near its own height is left; a function of position, so the streets meeting
   * there and those joining them stay joined). The highway itself is not touched.
   */
  private easeToLaneEnds(net: PathNetwork, profiles: Float32Array[]): void {
    const pt = { x: 0, z: 0 };
    const cones: { x: number; z: number; h: number }[] = [];
    net.paths.forEach((_, li) => {
      if (!this.laneFlag[li]) return;
      for (const atEnd of [false, true]) {
        net.pointAt(li, atEnd ? net.lengths[li] : 0, pt);
        const [x, z] = [pt.x, pt.z];
        const h = profiles[li][atEnd ? profiles[li].length - 1 : 0];
        // Only where a street ends at the lane's end (a lane joining a lane / a carriageway is the highway's own).
        const street = this.waysEndingNear(net, x, z).some((qi) => {
          if (this.isCarriageway(qi) || this.deckFlag[qi] || this.railFlag[qi])
            return false;
          const q = net.paths[qi].pts;
          const k = q.length;
          return (
            Math.hypot(q[0] - x, q[1] - z) < 2.5 ||
            Math.hypot(q[k - 2] - x, q[k - 1] - z) < 2.5
          );
        });
        if (street) cones.push({ x, z, h });
      }
    });
    if (!cones.length) return;
    net.paths.forEach((p, pi) => {
      if (
        this.isCarriageway(pi) ||
        this.deckFlag[pi] ||
        this.railFlag[pi] ||
        p.surface !== 'tarmac'
      )
        return;
      const ys = profiles[pi];
      const n = ys.length;
      const step = net.lengths[pi] / (n - 1) || 1;
      for (let i = 0; i < n; i++) {
        net.pointAt(pi, i * step, pt);
        for (const c of cones) {
          const reach = LANE_JOINT_GRADE * Math.hypot(pt.x - c.x, pt.z - c.z);
          ys[i] = Math.min(c.h + reach, Math.max(c.h - reach, ys[i]));
        }
      }
    });
  }

  /** Parkway lanes (MapDef.parkwayLanes) lie at the stage road's level all along: they run down in its cut. */
  private fitParkwayLanes(net: PathNetwork, profiles: Float32Array[]): void {
    const pt = { x: 0, z: 0 };
    const rq = newRoadQuery();
    net.paths.forEach((_, pi) => {
      if (!this.laneFlag[pi]) return;
      const ys = profiles[pi];
      const n = ys.length;
      const step = net.lengths[pi] / (n - 1) || 1;
      for (let i = 0; i < n; i++) {
        net.pointAt(pi, i * step, pt);
        this.road.query(pt.x, pt.z, rq);
        if (rq.found && rq.distance <= PARALLEL_REACH) ys[i] = rq.height;
      }
    });
  }

  /**
   * Ground streets crossing a junction plaza (plazas.ts) lie at its height inside it and ease back to their own
   * height line over PLAZA_EASE m beyond its edge (a street whose own line runs below / above the box met it with a
   * step). Not the roads down in the trench under the slab.
   */
  private fitPlazas(net: PathNetwork, profiles: Float32Array[]): void {
    if (this.plazas.empty) return;
    const pt = { x: 0, z: 0 };
    net.paths.forEach((_, pi) => {
      // Street decks on the portal slab too: their mouths at the plaza edge stood up to 0.8 m off its paving.
      if (
        (this.deckFlag[pi] && !this.portalDeck[pi]) ||
        this.railFlag[pi] ||
        this.laneFlag[pi] ||
        this.trenchPath(net, pi)
      )
        return;
      const ys = profiles[pi];
      const n = ys.length;
      const step = net.lengths[pi] / (n - 1) || 1;
      for (let i = 0; i < n; i++) {
        net.pointAt(pi, i * step, pt);
        const d = this.plazas.inside(pt.x, pt.z)
          ? 0
          : this.plazas.distance(pt.x, pt.z);
        if (d >= PLAZA_EASE) continue;
        const top = this.plazas.height(pt.x, pt.z);
        if (top === undefined) continue;
        // The plaza height at the sample itself (not at the edge): a street crossing the edge at an angle stays flat
        // across where its inner half is the plaza.
        ys[i] += (top - ys[i]) * (1 - smoothstep(0, PLAZA_EASE, d));
      }
    });
  }

  /**
   * T junctions left apart by the anchoring (`stems` in buildPathProfiles): the street that ends climbs / drops to the
   * through street's level at its end, the correction faded out over its length at STEM_GRADE (at most 60 % of it).
   */
  private easeStems(
    net: PathNetwork,
    profiles: Float32Array[],
    stems: readonly {
      stem: number;
      atEnd: boolean;
      through: number;
      a: number;
    }[],
  ): void {
    for (const t of stems) {
      const ys = profiles[t.stem];
      const n = ys.length;
      const L = net.lengths[t.stem];
      const step = L / (n - 1) || 1;
      const thr = profiles[t.through];
      const tStep = net.lengths[t.through] / (thr.length - 1) || 1;
      const k = Math.min(thr.length - 1, Math.round(t.a / tStep));
      const diff = thr[k] - ys[t.atEnd ? n - 1 : 0];
      const fade = Math.min(L * 0.6, Math.max(25, Math.abs(diff) / STEM_GRADE));
      for (let i = 0; i < n; i++) {
        const d = t.atEnd ? L - i * step : i * step;
        if (d >= fade) continue;
        ys[i] += diff * (1 - smoothstep(0, fade, d));
      }
    }
  }

  /**
   * Ways that meet at a node (a street junction, the OSM joint of one street) end at the same height: each was eased on
   * its own, so up to 0.3 m of step stood across the junction (a ledge to drive over, two ribbons at different levels).
   * The ends take the mean of the group, the correction fades out over the next 25 m. Left alone: groups with a
   * a deck end (snapDeckEnds keeps those exact), an underpass dip, the stage road, plazas, carriageways / lanes, rails. A group
   * further apart than 6 m is left alone.
   */
  private equalizeJoints(net: PathNetwork, profiles: Float32Array[]): void {
    // Ways that share a node are one junction: whatever the profile solver left between them (a ramp that cannot climb to the
    // street level within its grade limit) is closed here - up to MAX_STEP, the correction faded out at CORRECT_GRADE.
    const MAX_STEP = 6;
    const MAX_JOINT_STEP = 12;
    const CORRECT_GRADE = 0.035;
    const FADE_MIN = 25;
    const FADE_MAX = 140;
    const T = 2.5;
    const key = (x: number, z: number) =>
      Math.floor(x / T) * 73856093 + Math.floor(z / T) * 19349663;
    const eligible = (pi: number): boolean => {
      const p = net.paths[pi];
      return (
        p.surface === 'tarmac' &&
        !this.deckFlag[pi] &&
        !this.railFlag[pi] &&
        !this.portalDeck[pi] &&
        !this.isCarriageway(pi) &&
        !this.isParkwayLane(pi) &&
        p.width >= 3 &&
        net.lengths[pi] >= 4 &&
        !/^(motorway|trunk)$/.test(p.kind)
      );
    };
    interface End {
      pi: number;
      atEnd: boolean;
      x: number;
      z: number;
    }
    const cells = new Map<number, End[]>();
    const p0 = { x: 0, z: 0 };
    net.paths.forEach((_p, pi) => {
      if (!eligible(pi)) return;
      for (const atEnd of [false, true]) {
        net.pointAt(pi, atEnd ? net.lengths[pi] : 0, p0);
        const e = { pi, atEnd, x: p0.x, z: p0.z };
        // the neighbouring cells too (a joint can straddle a cell edge)
        for (let dx = -1; dx <= 1; dx++)
          for (let dz = -1; dz <= 1; dz++) {
            const k = key(p0.x + dx * T, p0.z + dz * T);
            const list = cells.get(k);
            if (list) list.push(e);
            else cells.set(k, [e]);
          }
      }
    });
    const done = new Set<End>();
    const rq = newRoadQuery();
    // Deck ends own their joints (snapDeckEnds keeps those exact), and a street end inside an underpass dip keeps its dip.
    const deckEnds: { x: number; z: number }[] = [];
    net.paths.forEach((_p, pi) => {
      if (!this.deckFlag[pi]) return;
      for (const atEnd of [false, true]) {
        net.pointAt(pi, atEnd ? net.lengths[pi] : 0, p0);
        deckEnds.push({ x: p0.x, z: p0.z });
      }
    });
    const height = (e: End) => {
      const ys = profiles[e.pi];
      return ys[e.atEnd ? ys.length - 1 : 0];
    };
    for (const list of cells.values()) {
      for (const first of list) {
        if (done.has(first)) continue;
        // the group: ends of other ways within T m of `first`
        const group = list.filter(
          (e) =>
            e === first ||
            (e.pi !== first.pi &&
              Math.hypot(e.x - first.x, e.z - first.z) <= T),
        );
        for (const e of group) done.add(e);
        if (new Set(group.map((e) => e.pi)).size < 2) continue;
        const hs = group.map(height);
        const lo = Math.min(...hs);
        const hi = Math.max(...hs);
        // Two ways that continue one street straight on (an OSM split) can never be at two levels: closed up to
        // MAX_JOINT_STEP. Anything else further apart than MAX_STEP is two roads at different levels.
        let straight = false;
        if (group.length === 2) {
          const dir = (e: End): [number, number] => {
            const L = net.lengths[e.pi];
            net.pointAt(
              e.pi,
              e.atEnd ? Math.max(0, L - 4) : Math.min(L, 4),
              p0,
            );
            const l = Math.hypot(p0.x - e.x, p0.z - e.z) || 1;
            return [(p0.x - e.x) / l, (p0.z - e.z) / l];
          };
          const [ax, az] = dir(group[0]);
          const [bx, bz] = dir(group[1]);
          straight = ax * bx + az * bz < -0.8;
        }
        if (hi - lo < 0.02 || hi - lo > (straight ? MAX_JOINT_STEP : MAX_STEP))
          continue;
        // deck ends, the stage road, plazas and the dips of underpass streets own their heights
        if (
          deckEnds.some(
            (d) => Math.hypot(d.x - first.x, d.z - first.z) <= T + 1.5,
          )
        )
          continue;
        if (
          group.some(
            (e) =>
              this.isUnderpass(e.pi) &&
              this.underpassDipAt(e.pi, e.atEnd ? net.lengths[e.pi] : 0) > 0.2,
          )
        )
          continue;
        this.road.query(first.x, first.z, rq);
        if (rq.found && rq.distance <= rq.halfWidth + 3) continue;
        if (this.plazas.inside(first.x, first.z, 4)) continue;
        // A deck's approach way keeps its height (it comes from the deck: lifted at 7 %): the ways that join it move to it
        const fixed = group.filter((e) => this.approachWays.has(e.pi));
        const base = fixed.length ? fixed : group;
        const mean = base.map(height).reduce((a, b) => a + b, 0) / base.length;
        for (const e of group) {
          if (fixed.length && this.approachWays.has(e.pi)) continue;
          const ys = profiles[e.pi];
          const n = ys.length;
          const L = net.lengths[e.pi];
          const step = L / (n - 1) || 1;
          const diff = mean - height(e);
          // (a short way is blended across its whole length: both its ends are corrected, the middle gets the mean)
          const fade =
            L < 25
              ? L
              : Math.min(
                  L * 0.45,
                  Math.min(
                    FADE_MAX,
                    Math.max(FADE_MIN, Math.abs(diff) / CORRECT_GRADE),
                  ),
                );
          for (let i = 0; i < n; i++) {
            const d = e.atEnd ? L - i * step : i * step;
            if (d >= fade) continue;
            ys[i] += diff * (1 - smoothstep(0, fade, d));
          }
        }
      }
    }
  }

  /**
   * Last pass: a ground way that continues onto a bridge deck meets the deck end at exactly the deck height (the
   * passes above - dips, re-anchoring, the twin mean - can leave a step of up to a metre there, the most visible
   * glitch of a bridge). The difference is faded out over the next 10-40 m of the way, never reaching its far end.
   */
  private snapDeckEnds(net: PathNetwork, profiles: Float32Array[]): void {
    const pd = { x: 0, z: 0 };
    const pg = { x: 0, z: 0 };
    net.paths.forEach((_p, di) => {
      if (!this.deckFlag[di]) return;
      const ydeck = profiles[di];
      for (const atEnd of [false, true]) {
        net.pointAt(di, atEnd ? net.lengths[di] : 0, pd);
        const yd = ydeck[atEnd ? ydeck.length - 1 : 0];
        if (
          !this.portalDeck[di] &&
          net.paths[di].surface === 'tarmac' &&
          !/^(motorway|trunk)/.test(net.paths[di].kind)
        )
          this.approaches.push({
            x: pd.x,
            z: pd.z,
            deck: di,
            deckAtEnd: atEnd,
            len: APPROACH_LEN,
          });
        net.paths.forEach((_q, gi) => {
          if (this.deckFlag[gi]) return;
          const G = net.lengths[gi];
          const ys = profiles[gi];
          const n = ys.length;
          const step = G / (n - 1) || 1;
          for (const gEnd of [false, true]) {
            net.pointAt(gi, gEnd ? G : 0, pg);
            if (Math.hypot(pg.x - pd.x, pg.z - pd.z) > 2.5) continue;
            const diff = yd - ys[gEnd ? n - 1 : 0];
            if (Math.abs(diff) < 0.02) continue;
            const e = Math.min(
              Math.max(10, Math.abs(diff) / 0.06),
              40,
              G * 0.8,
            );
            for (let i = 0; i < n; i++) {
              const d = gEnd ? G - i * step : i * step;
              if (d >= e) continue;
              ys[i] += diff * (1 - smoothstep(0, e, d));
            }
          }
        });
      }
    });
  }

  /**
   * Twin decks (the two directions of an overpass street, side by side, see twin-decks.ts) share one height line:
   * each sample takes the mean of its own height and its twin's at the nearest point, so the bridge is flat across
   * and the ground streets that join the decks afterwards meet one level. Both were lifted over the same road, so
   * the mean keeps the clearance (the difference is the approach ground, not the crossing).
   */
  private matchTwinDecks(net: PathNetwork, profiles: Float32Array[]): void {
    const isStreetDeck = (pi: number) =>
      !!this.deckFlag[pi] &&
      !this.portalDeck[pi] &&
      net.paths[pi].surface === 'tarmac' &&
      !/^(motorway|trunk)$/.test(net.paths[pi].kind);
    const mean = new Map<number, Float32Array>();
    for (const pi of net.paths.keys()) {
      if (!isStreetDeck(pi)) continue;
      const ys = profiles[pi];
      const n = ys.length;
      const L = net.lengths[pi];
      const step = L / (n - 1) || 1;
      const delta = new Float32Array(n).fill(NaN);
      let any = false;
      for (let i = 0; i < n; i++) {
        const t = twinAt(
          net,
          (q) =>
            isStreetDeck(q) &&
            (net.paths[q].layer ?? 1) === (net.paths[pi].layer ?? 1),
          pi,
          i * step,
          net.halfWidthAt(pi, i * step),
        );
        if (!t) continue;
        const yo = profiles[t.other];
        const f = Math.min(
          yo.length - 1,
          Math.max(0, (t.along / net.lengths[t.other]) * (yo.length - 1)),
        );
        const k = Math.floor(f);
        const y2 =
          yo[k] + (yo[Math.min(yo.length - 1, k + 1)] - yo[k]) * (f - k);
        delta[i] = (y2 - ys[i]) / 2;
        any = true;
      }
      if (!any) continue;
      // Samples without a twin (the ends of the deck, where the other one starts later / stops earlier) take the
      // nearest twin sample's adjustment, fading out over 16 m: no cliff where the shared height line begins.
      const out = ys.slice();
      for (let i = 0; i < n; i++) {
        let d = delta[i];
        if (Number.isNaN(d)) {
          let best = Infinity;
          let bj = -1;
          for (let j = 0; j < n; j++)
            if (!Number.isNaN(delta[j]) && Math.abs(i - j) < best)
              [best, bj] = [Math.abs(i - j), j];
          d = delta[bj] * (1 - smoothstep(0, 16, best * step));
        }
        out[i] = ys[i] + d;
      }
      mean.set(pi, out);
    }
    for (const [pi, ys] of mean) profiles[pi].set(ys);
  }

  /**
   * Streets under a bridge (a stage-road span or the deck of another road): where a street passes under the
   * deck its profile may not be higher than `deck - BRIDGE_CLEARANCE`, and from there the allowed height rises
   * along the street at DIP_GRADE, so the street dips into the underpass gradually (~200 m) instead of falling
   * off a cliff at the abutments. The ceiling is a V along the street (a function of the distance along it), so
   * it is continuous, never touches a street that does not pass under, and neighbouring ways of one street
   * agree at their joints (the crossing is found from the positions, whatever way it belongs to).
   */
  private dipUnderBridges(net: PathNetwork, profiles: Float32Array[]): void {
    const spans = this.road.bridges;
    // Decks of other roads: sample points (every 4 m) with height, half width and direction.
    const deckPts: {
      x: number;
      z: number;
      y: number;
      hw: number;
      tx: number;
      tz: number;
    }[] = [];
    const pt = { x: 0, z: 0 };
    const ta = { x: 0, z: 0 };
    const tb = { x: 0, z: 0 };
    const nx = { x: 0, z: 0 };
    const pv = { x: 0, z: 0 };
    for (const di of net.paths.keys()) {
      // Portal decks are streets at grade on the structure: nothing dips under them.
      if (!this.deckFlag[di] || this.portalDeck[di]) continue;
      const L = net.lengths[di];
      const prof = profiles[di];
      // The ends of a deck (the first / last 8 m) are where its approach roads join: nothing passes under them.
      for (let a = 8; a <= L - 8; a += 4) {
        net.pointAt(di, a, pt);
        net.pointAt(di, Math.max(0, a - 2), ta);
        net.pointAt(di, Math.min(L, a + 2), tb);
        const tl = Math.hypot(tb.x - ta.x, tb.z - ta.z) || 1;
        deckPts.push({
          x: pt.x,
          z: pt.z,
          y: prof[
            Math.min(prof.length - 1, Math.round((a / L) * (prof.length - 1)))
          ],
          hw: net.paths[di].width / 2,
          tx: (tb.x - ta.x) / tl,
          tz: (tb.z - ta.z) / tl,
        });
      }
    }
    if (!spans.length && !deckPts.length) return;
    // Deck points in a grid (cell >= the widest deck reach): each street sample checks the 3 x 3 cells around it
    // instead of every deck point of the map (a town has hundreds of streets, the A2 dozens of decks).
    let reach = 0;
    for (const d of deckPts) reach = Math.max(reach, d.hw + 0.5);
    const cell = Math.max(8, reach);
    const deckGrid = new Map<number, number[]>();
    const cellKey = (cx: number, cz: number) => cx * 73856093 + cz * 19349663;
    deckPts.forEach((d, k) => {
      const key = cellKey(Math.floor(d.x / cell), Math.floor(d.z / cell));
      const list = deckGrid.get(key);
      if (list) list.push(k);
      else deckGrid.set(key, [k]);
    });
    // Stage-road spans as boxes (+ the widest reach): a street sample outside every box cannot be under one.
    const spanBoxes = spans.map((sp) => {
      const b = [Infinity, -Infinity, Infinity, -Infinity];
      for (const s of this.road.samples) {
        if (s.dist < sp.from || s.dist > sp.to) continue;
        const m = s.halfWidth + 1;
        b[0] = Math.min(b[0], s.x - m);
        b[1] = Math.max(b[1], s.x + m);
        b[2] = Math.min(b[2], s.z - m);
        b[3] = Math.max(b[3], s.z + m);
      }
      return b;
    });
    const rq = newRoadQuery();
    // Per street way: the ceiling (Infinity = free) and its sample step.
    const caps = new Map<number, Float32Array>();
    const steps = new Map<number, number>();
    const finite = new Set<number>();
    net.paths.forEach((_p, pi) => {
      if (!this.underStreet(pi)) return;
      const n = profiles[pi].length;
      const step = net.lengths[pi] / (n - 1) || 1;
      // Heights the street must not exceed where it is under a deck.
      const cap = new Float32Array(n).fill(Infinity);
      for (let i = 0; i < n; i++) {
        net.pointAt(pi, i * step, pt);
        const gx = Math.floor(pt.x / cell);
        const gz = Math.floor(pt.z / cell);
        // Cheap reject: no stage-road span box and no deck point near this sample (most of a town's streets).
        let near = spanBoxes.some(
          (b) => pt.x >= b[0] && pt.x <= b[1] && pt.z >= b[2] && pt.z <= b[3],
        );
        for (let cx = gx - 1; cx <= gx + 1 && !near; cx++)
          for (let cz = gz - 1; cz <= gz + 1 && !near; cz++)
            near = deckGrid.has(cellKey(cx, cz));
        if (!near) continue;
        net.pointAt(pi, Math.min(net.lengths[pi], (i + 1) * step), nx);
        net.pointAt(pi, Math.max(0, (i - 1) * step), pv);
        const dl = Math.hypot(nx.x - pv.x, nx.z - pv.z) || 1;
        const dx = (nx.x - pv.x) / dl;
        const dz = (nx.z - pv.z) / dl;
        for (const sp of spans) {
          this.road.queryRange(pt.x, pt.z, sp.from, sp.to, rq);
          if (rq.distance > rq.halfWidth + 0.5) continue;
          const t = this.road.samples[rq.index];
          if (Math.abs(dx * t.tx + dz * t.tz) > CROSS_COS) continue;
          cap[i] = Math.min(
            cap[i],
            rq.height - (sp.clearance ?? this.bridgeClearance),
          );
        }
        for (let cx = gx - 1; cx <= gx + 1; cx++)
          for (let cz = gz - 1; cz <= gz + 1; cz++)
            for (const k of deckGrid.get(cellKey(cx, cz)) ?? []) {
              const d = deckPts[k];
              if (Math.hypot(pt.x - d.x, pt.z - d.z) > d.hw + 0.5) continue;
              if (Math.abs(dx * d.tx + dz * d.tz) > CROSS_COS) continue;
              cap[i] = Math.min(cap[i], d.y - this.bridgeClearance);
            }
      }
      // A surveyed street the ceiling would drop well below its survey is not under the deck: it ends at it, on top
      // (B8: a street meeting Myrtle Ave at the portal was dipped 6 m to the parkway).
      for (let i = 0; i < n; i++)
        if (
          cap[i] < profiles[pi][i] - SPOT_RIM &&
          this.spotNear(pi, i * step, SPOT_NEAR)
        )
          cap[i] = Infinity;
      caps.set(pi, cap);
      steps.set(pi, step);
      if (cap.some((v) => v !== Infinity)) finite.add(pi);
    });
    if (!finite.size) return;
    // The V: the ceiling rises from every crossing at DIP_GRADE along the street.
    const vee = (pi: number): void => {
      const cap = caps.get(pi)!;
      const n = cap.length;
      const lim = DIP_GRADE * steps.get(pi)!;
      for (let i = 1; i < n; i++) cap[i] = Math.min(cap[i], cap[i - 1] + lim);
      for (let i = n - 2; i >= 0; i--)
        cap[i] = Math.min(cap[i], cap[i + 1] + lim);
    };
    // A street is usually several ways (a short piece under the bridge, longer ones either side): the dip
    // continues across the joints (ends within 1.5 m of each other), so no way is left at deck level.
    const ends: { pi: number; last: boolean; x: number; z: number }[] = [];
    for (const pi of caps.keys()) {
      net.pointAt(pi, 0, pt);
      ends.push({ pi, last: false, x: pt.x, z: pt.z });
      net.pointAt(pi, net.lengths[pi], pt);
      ends.push({ pi, last: true, x: pt.x, z: pt.z });
    }
    // Joints via a grid of the ends (cell >= JOINT_TOL), neighbours in index order like a full scan.
    const jc = Math.max(JOINT_TOL, 1);
    const jKey = (cx: number, cz: number) => cx * 73856093 + cz * 19349663;
    const endGrid = new Map<number, number[]>();
    ends.forEach((e, k) => {
      const g = jKey(Math.floor(e.x / jc), Math.floor(e.z / jc));
      const list = endGrid.get(g);
      if (list) list.push(k);
      else endGrid.set(g, [k]);
    });
    const joined = ends.map((e) => {
      const near: number[] = [];
      const cx = Math.floor(e.x / jc);
      const cz = Math.floor(e.z / jc);
      for (let gx = cx - 1; gx <= cx + 1; gx++)
        for (let gz = cz - 1; gz <= cz + 1; gz++)
          for (const k of endGrid.get(jKey(gx, gz)) ?? []) {
            const o = ends[k];
            if (o.pi !== e.pi && Math.hypot(o.x - e.x, o.z - e.z) <= JOINT_TOL)
              near.push(k);
          }
      return near.sort((a, b) => a - b).map((k) => ends[k]);
    });
    for (const pi of finite) vee(pi);
    for (let iter = 0; iter < 12; iter++) {
      let changed = false;
      ends.forEach((e, ei) => {
        const cap = caps.get(e.pi)!;
        const k = e.last ? cap.length - 1 : 0;
        for (const o of joined[ei]) {
          const oc = caps.get(o.pi)!;
          const v = oc[o.last ? oc.length - 1 : 0];
          if (v < cap[k] - 0.01) {
            cap[k] = v;
            finite.add(e.pi);
            changed = true;
          }
        }
      });
      if (!changed) break;
      for (const pi of finite) vee(pi);
    }
    const naturals = new Map<number, Float32Array>();
    for (const pi of finite) {
      const ys = profiles[pi];
      const cap = caps.get(pi)!;
      const n = ys.length;
      const step = steps.get(pi)!;
      naturals.set(pi, ys.slice());
      for (let i = 0; i < n; i++) if (cap[i] < ys[i]) ys[i] = cap[i];
      // Round the corners of the dip, never above the ceiling.
      const smooth = ys.slice();
      smoothProfile(smooth, 48 / step);
      for (let i = 0; i < n; i++)
        if (smooth[i] < ys[i] || ys[i] === cap[i])
          ys[i] = Math.min(smooth[i], cap[i], ys[i] + 0.5);
    }
    // Each way was smoothed on its own: their ends drifted apart at a joint (a 0.17 m step, the ground showed
    // through the street there). Both meet at the mean, the correction fading over 12 m into each way.
    const fixes: [number, boolean, number][] = [];
    ends.forEach((e, ei) => {
      if (!finite.has(e.pi)) return;
      const ys = profiles[e.pi];
      const k = e.last ? ys.length - 1 : 0;
      const others = joined[ei].filter((o) => finite.has(o.pi));
      if (others.length !== 1) return;
      const o = others[0];
      const oy = profiles[o.pi];
      const target = (ys[k] + oy[o.last ? oy.length - 1 : 0]) / 2;
      const diff = target - ys[k];
      if (Math.abs(diff) >= 0.005) fixes.push([e.pi, e.last, diff]);
    });
    for (const [pi, last, diff] of fixes) {
      const ys = profiles[pi];
      const m = Math.max(1, Math.round(12 / steps.get(pi)!));
      for (let j = 0; j <= m && j < ys.length; j++)
        ys[last ? ys.length - 1 - j : j] += diff * (1 - j / m);
    }
    for (const pi of finite) {
      const ys = profiles[pi];
      this.underpass.add(pi);
      this.underpassDip.set(
        pi,
        Float32Array.from(naturals.get(pi)!, (v, i) => Math.max(0, v - ys[i])),
      );
    }
  }

  /**
   * Survey heights on the streets (MapDef.streetHeights) -> each ground street's corrections: the height above its land
   * profile where a spot lies on its carriageway. A spot standing SPOT_DECK above the land is on a deck (decks keep their
   * clearance line: twin decks drifted apart with their own spots) or a structure the map lacks, one far below it on
   * neither: both dropped. Highway carriageways are corrected too: beside the stage road `anchor` locks them to it,
   * beyond it (south of the start) the survey holds them in their cut (the DEM blurs it 1-2 m high).
   */
  private spotCorrections(
    net: PathNetwork,
    spots: [number, number, number][],
  ): void {
    const hits: number[][] = net.paths.map(() => []);
    const gq = newPathQuery();
    const pt = { x: 0, z: 0 };
    const raise = new Map<number, boolean>();
    const street = (qi: number) => {
      const p = net.paths[qi];
      return (
        !p.bridge &&
        p.surface === 'tarmac' &&
        !this.railFlag[qi] &&
        !p.parkwayLane
      );
    };
    for (const [x, z, y] of spots) {
      const above = y - this.landHeight(x, z);
      if (above > SPOT_DECK || above < -SPOT_BELOW) continue;
      const q = net.query(x, z, gq, undefined, street);
      if (!q.found || q.distance > q.halfWidth + 0.5) continue;
      if (!raise.has(q.path)) raise.set(q.path, !this.trenchPath(net, q.path));
      net.pointAt(q.path, q.along, pt);
      hits[q.path].push(
        q.along,
        y - this.naturalHeight(pt.x, pt.z, false, raise.get(q.path)),
      );
    }
    this.spotCorr = hits.map((h) => {
      const order = [...Array(h.length / 2).keys()].sort(
        (a, b) => h[a * 2] - h[b * 2],
      );
      const out: number[] = [];
      for (let k = 0; k < order.length;) {
        let e = k;
        let sum = 0;
        while (e < order.length && h[order[e] * 2] - h[order[k] * 2] <= 3)
          sum += h[order[e++] * 2 + 1];
        out.push(h[order[k] * 2], sum / (e - k));
        k = e;
      }
      return Float32Array.from(out);
    });
  }

  /**
   * Survey correction of path `pi`'s land profile at `a` m (spotCorrections): interpolated between spots up to
   * SPOT_GAP apart, fading out past the others.
   */
  private spotAt(pi: number, a: number): number {
    const h = this.spotCorr[pi];
    if (!h?.length) return 0;
    let k = 0;
    while (k < h.length && h[k] <= a) k += 2;
    const p = k - 2;
    const n = k < h.length ? k : -1;
    if (p >= 0 && n >= 0 && h[n] - h[p] <= SPOT_GAP)
      return h[p + 1] + ((h[n + 1] - h[p + 1]) * (a - h[p])) / (h[n] - h[p]);
    let c = 0;
    if (p >= 0) c += h[p + 1] * (1 - smoothstep(0, SPOT_FADE, a - h[p]));
    if (n >= 0) c += h[n + 1] * (1 - smoothstep(0, SPOT_FADE, h[n] - a));
    return c;
  }

  /**
   * Measured bridge structures (MapDef.deckStructures): every deck sample inside an outline lies on the plane through
   * its spot elevations (least squares; their mean with fewer than three) - the street and its ramps are one surface.
   */
  private onDeckStructures(net: PathNetwork, profiles: Float32Array[]): void {
    const pt = { x: 0, z: 0 };
    for (const st of this.map.deckStructures ?? []) {
      const plane = fitPlane(st.heights);
      if (!plane) continue;
      this.structures.push({ outline: st.outline, plane });
      net.paths.forEach((p, pi) => {
        if (!p.bridge) return;
        const ys = profiles[pi];
        const n = ys.length;
        const step = net.lengths[pi] / (n - 1) || 1;
        for (let i = 0; i < n; i++) {
          net.pointAt(pi, i * step, pt);
          // (the deck ends round the outline count too: OSM's nodes lie a few metres off the survey)
          if (
            pointInPolygon(st.outline, pt.x, pt.z) ||
            outlineDistance(st.outline, pt.x, pt.z) <= 3.5
          )
            ys[i] = plane[0] + plane[1] * pt.x + plane[2] * pt.z;
        }
      });
    }
  }

  /** Measured bridge structures (MapDef.deckStructures) with their deck plane y = a + b x + c z (bridge-mesh.ts draws one slab). */
  readonly structures: {
    outline: number[];
    plane: [number, number, number];
  }[] = [];

  /** (x, z) lies inside a measured structure's outline (grown by `pad` m). */
  inDeckStructure(x: number, z: number, pad = 0): boolean {
    return this.structures.some(
      (st) =>
        pointInPolygon(st.outline, x, z) ||
        (pad > 0 && outlineDistance(st.outline, x, z) <= pad),
    );
  }

  /** A survey spot on path `pi` within `r` m of `a` (spotCorrections). */
  private spotNear(pi: number, a: number, r: number): boolean {
    const h = this.spotCorr[pi];
    if (!h) return false;
    for (let k = 0; k < h.length; k += 2)
      if (Math.abs(h[k] - a) <= r) return true;
    return false;
  }

  /** Carriageways / ramps of the highway, and ground streets with a sample inside a portal footprint (in the trench). */
  private trenchPath(net: PathNetwork, pi: number): boolean {
    const p = net.paths[pi];
    if (
      p.kind === 'motorway' ||
      p.kind === 'trunk' ||
      p.kind === 'motorway_link' ||
      p.kind === 'trunk_link' ||
      p.parkwayLane
    )
      return true;
    if (this.portals.empty || this.deckFlag[pi]) return false;
    // A street that only touches the footprint with one end stands on the rim; one that runs inside it is a
    // service lane in the trench (a third of its length or more).
    const pt = { x: 0, z: 0 };
    const L = net.lengths[pi];
    let inside = 0;
    let n = 0;
    for (let a = 0; a <= L; a += PROFILE_STEP) {
      net.pointAt(pi, a, pt);
      n++;
      if (this.portals.inside(pt.x, pt.z)) inside++;
    }
    return inside >= 2 && inside >= n / 3;
  }

  /** Way ends of a path network in a 4 m grid (built once per network, for `continuation`). */
  private endGrids = new WeakMap<PathNetwork, Map<number, number[]>>();

  /** Indices (ascending) of the ways with an end within 4 m of (x, z) - a superset of the 1.5 m matches. */
  private waysEndingNear(net: PathNetwork, x: number, z: number): number[] {
    const C = 4;
    const key = (cx: number, cz: number) => cx * 73856093 + cz * 19349663;
    let grid = this.endGrids.get(net);
    if (!grid) {
      grid = new Map();
      net.paths.forEach((q, qi) => {
        const k = q.pts.length;
        if (k < 4) return;
        for (const [qx, qz] of [
          [q.pts[0], q.pts[1]],
          [q.pts[k - 2], q.pts[k - 1]],
        ]) {
          const g = key(Math.floor(qx / C), Math.floor(qz / C));
          const list = grid!.get(g);
          if (!list) grid!.set(g, [qi]);
          else if (list[list.length - 1] !== qi) list.push(qi);
        }
      });
      this.endGrids.set(net, grid);
    }
    const out = new Set<number>();
    const cx = Math.floor(x / C);
    const cz = Math.floor(z / C);
    for (let gx = cx - 1; gx <= cx + 1; gx++)
      for (let gz = cz - 1; gz <= cz + 1; gz++)
        for (const qi of grid.get(key(gx, gz)) ?? []) out.add(qi);
    return [...out].sort((a, b) => a - b);
  }

  /**
   * Land heights (every `step` m, moving away) along the ways that continue path `pi`
   * past its start / end: at each end the way leaving the shared point straightest.
   */
  private continuation(
    net: PathNetwork,
    pi: number,
    atEnd: boolean,
    len: number,
    step: number,
    raise = true,
  ): number[] {
    const out: number[] = [];
    const pt = { x: 0, z: 0 };
    const seen = new Set([pi]);
    let cur = pi;
    let curEnd = atEnd;
    let left = len;
    while (left > step) {
      const c = net.paths[cur].pts;
      const m = c.length;
      // Shared point + outward direction of the current way there.
      const ex = curEnd ? c[m - 2] : c[0];
      const ez = curEnd ? c[m - 1] : c[1];
      let dx = ex - (curEnd ? c[m - 4] : c[2]);
      let dz = ez - (curEnd ? c[m - 3] : c[3]);
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
      let best = -1;
      let bestEnd = false;
      let bestDot = 0.5;
      // Ways with an end near (ex, ez), in index order (same result as scanning every way).
      for (const qi of this.waysEndingNear(net, ex, ez)) {
        const q = net.paths[qi];
        if (seen.has(qi) || q.pts.length < 4) continue;
        const k = q.pts.length;
        for (const qEnd of [false, true]) {
          const qx = qEnd ? q.pts[k - 2] : q.pts[0];
          const qz = qEnd ? q.pts[k - 1] : q.pts[1];
          if (Math.abs(qx - ex) > 1.5 || Math.abs(qz - ez) > 1.5) continue;
          let ox = (qEnd ? q.pts[k - 4] : q.pts[2]) - qx;
          let oz = (qEnd ? q.pts[k - 3] : q.pts[3]) - qz;
          const ol = Math.hypot(ox, oz) || 1;
          ox /= ol;
          oz /= ol;
          const dot = ox * dx + oz * dz;
          if (dot > bestDot) [best, bestEnd, bestDot] = [qi, qEnd, dot];
        }
      }
      if (best < 0) break;
      const Lq = net.lengths[best];
      for (let d = step; d <= Math.min(Lq, left); d += step) {
        const a = bestEnd ? Lq - d : d;
        net.pointAt(best, a, pt);
        out.push(
          this.naturalHeight(pt.x, pt.z, false, raise) + this.spotAt(best, a),
        );
      }
      left -= Lq;
      seen.add(best);
      cur = best;
      curEnd = !bestEnd;
    }
    return out;
  }

  /**
   * Bank line of a canal / drain / river: the land along it, smoothed, then made to
   * fall steadily from its higher end (water stands level or flows downhill, never up).
   * The banks are cut into / built up to this line, the water sits a fixed depth below.
   */
  private buildBankProfile(ci: number): Float32Array {
    const net = this.channels!;
    const L = net.lengths[ci];
    const n = Math.max(2, Math.ceil(L / PROFILE_STEP) + 1);
    const step = L / (n - 1) || 1;
    const ys = new Float32Array(n);
    const pt = { x: 0, z: 0 };
    for (let i = 0; i < n; i++) {
      net.pointAt(ci, i * step, pt);
      ys[i] = this.naturalHeight(pt.x, pt.z, false);
    }
    // A field ditch follows the land (no long cut to keep its trickle falling): only the DEM's bumps smoothed out.
    if (this.ditchDefs[ci]) {
      smoothProfile(ys, DITCH_SMOOTHING / step);
      return ys;
    }
    smoothProfile(ys, CHANNEL_SMOOTHING / step);
    if (ys[0] >= ys[n - 1])
      for (let i = 1; i < n; i++) ys[i] = Math.min(ys[i], ys[i - 1]);
    else for (let i = n - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1]);
    smoothProfile(ys, 12 / step);
    return ys;
  }

  /**
   * A drain that ends in another channel (a confluence) drops over its last TRIBUTARY_RUN m until its water is at
   * the main channel's water level, instead of standing above it behind a dam.
   */
  private joinTributaries(): void {
    const net = this.channels!;
    const q = newPathQuery();
    const pt = { x: 0, z: 0 };
    const lowered = this.bankProfiles.map((ys, ci) => {
      const L = net.lengths[ci];
      const n = ys.length;
      const step = L / (n - 1) || 1;
      let out: Float32Array | undefined;
      for (const end of [0, 1]) {
        net.pointAt(ci, end * L, pt);
        const o = net.query(pt.x, pt.z, q, undefined, (qi) => qi !== ci);
        if (!o.found || o.distance > o.halfWidth + this.bankOf(o.path))
          continue;
        // Bank line that puts this channel's water at the main channel's water level (depths differ per kind).
        const main =
          profileAt(this.bankProfiles[o.path], net.lengths[o.path], o.along) -
          this.waterBelowBank(o.path) +
          this.waterBelowBank(ci);
        const mouth = end ? n - 1 : 0;
        if (main >= ys[mouth]) continue;
        out ??= Float32Array.from(ys);
        for (let i = 0; i < n; i++) {
          const d = Math.abs(i - mouth) * step;
          if (d > TRIBUTARY_RUN) continue;
          const t = smoothstep(0, TRIBUTARY_RUN, d);
          out[i] = Math.min(out[i], main + (ys[i] - main) * t);
        }
        // Water still falls steadily towards the lowest end (a ditch follows the land).
        if (this.ditchDefs[ci]) continue;
        if (out[0] >= out[n - 1])
          for (let i = 1; i < n; i++) out[i] = Math.min(out[i], out[i - 1]);
        else
          for (let i = n - 2; i >= 0; i--)
            out[i] = Math.min(out[i], out[i + 1]);
      }
      return out ?? ys;
    });
    this.bankProfiles = lowered;
  }

  /** Depth of channel `ci` below its bank line (m, per kind). */
  channelDepth(ci: number): number {
    return (
      this.ditchDefs[ci]?.depth ??
      CHANNEL_DEPTH[this.channels!.paths[ci].kind] ??
      1
    );
  }

  /** Bank width of channel `ci` beyond its own width (m); a ditch's banks end at its top width. */
  private bankOf(ci: number): number {
    const dd = this.ditchDefs[ci];
    if (dd)
      return Math.max(
        0.3,
        dd.topWidth / 2 - this.channels!.paths[ci].width / 2,
      );
    return CHANNEL_BANK_OF[this.channels!.paths[ci].kind] ?? CHANNEL_BANK;
  }

  /** How far the water of channel `ci` stands below its bank line (m). */
  private waterBelowBank(ci: number): number {
    const dd = this.ditchDefs[ci];
    if (dd) return dd.depth - dd.water;
    if (this.isBrook(ci)) return this.channelDepth(ci) - BROOK.depth;
    return (
      (CHANNEL_DEPTH[this.channels!.paths[ci].kind] ?? 1) * WATER_FREEBOARD
    );
  }

  private pipes?: DitchPipe[];
  /** The pipes under the ways that cross a ditch on an earth fill (world/ditch-pipes.ts). */
  get ditchPipes(): readonly DitchPipe[] {
    return (this.pipes ??=
      this.paths && this.channels && this.ditchDefs.some(Boolean)
        ? planDitchPipes(
            this.paths,
            this.channels,
            (ci) => !!this.ditchDefs[ci],
            (pi) => this.deckFlag[pi] === 1,
          )
        : []);
  }

  /** The ditch definition of channel `ci` (`terrain.ditches`), undefined for an open canal / stream. */
  ditchOf(ci: number): DitchDef | undefined {
    return this.ditchDefs[ci];
  }

  /** Bank line height of channel `ci` at `along` metres (the land its banks are cut from). */
  channelBankHeight(ci: number, along: number): number {
    return profileAt(this.bankProfiles[ci], this.channels!.lengths[ci], along);
  }

  /** Water surface height of channel `ci` at `along` metres. */
  channelWaterLevel(ci: number, along: number): number {
    for (const c of this.channelCrossings(ci))
      if (along >= c.from && along <= c.to)
        return profileAt(c.bed, c.to - c.from, along - c.from) + BROOK.depth;
    return this.channelBankHeight(ci, along) - this.waterBelowBank(ci);
  }

  private crossings: ChannelCrossing[][] = [];
  /** Where channel `ci` (a brook) runs over the stage road. */
  channelCrossings(ci: number): readonly ChannelCrossing[] {
    const known = this.crossings[ci];
    if (known) return known;
    const out: ChannelCrossing[] = (this.crossings[ci] = []);
    const net = this.channels!;
    if (!CULVERT_KINDS.has(net.paths[ci].kind)) return out;
    const L = Math.floor(net.lengths[ci]);
    const down = this.channelBankHeight(ci, 0) >= this.channelBankHeight(ci, L);
    const depth = this.channelDepth(ci);
    const pt = { x: 0, z: 0 };
    const rq = newRoadQuery();
    const edgeAt = (a: number): number => {
      net.pointAt(ci, a, pt);
      return this.road.query(pt.x, pt.z, rq).found
        ? rq.distance - rq.halfWidth
        : Infinity;
    };
    let from = -1;
    let crosses = false;
    for (let a = 0; a <= L + 1; a++) {
      const edge = a <= L ? edgeAt(a) : Infinity;
      if (edge < CROSSING_REACH) {
        if (from < 0) from = a;
        crosses ||= edge < 0;
        continue;
      }
      if (crosses && a - from > 1) {
        const bed = new Float32Array(a - from);
        let run = -Infinity;
        // (up against the flow from its lower end: never below what lies further down)
        for (let k = 0; k < bed.length; k++) {
          const i = down ? bed.length - 1 - k : k;
          const near = 1 - smoothstep(9, CROSSING_REACH, edgeAt(from + i));
          const own = this.channelBankHeight(ci, from + i) - depth;
          run = Math.max(
            run + 0.002,
            own + (this.height(pt.x, pt.z) - own) * near,
          );
          bed[i] = run;
        }
        out.push({ from, to: a - 1, bed });
      }
      from = -1;
      crosses = false;
    }
    return out;
  }

  /**
   * Half width of the water surface of channel `ci` (m): where the channel bed
   * crosses the water level, i.e. 1 - smoothstep(0.35, 1, u) = WATER_FREEBOARD.
   */
  channelWaterHalfWidth(ci: number): number {
    const dd = this.ditchDefs[ci];
    if (dd) return ditchWaterHalfWidth(dd);
    if (this.isBrook(ci)) return BROOK.half;
    return (this.channels!.paths[ci].width / 2 + this.bankOf(ci)) * 0.675;
  }

  /**
   * Water surface height of the channel at (x, z), NaN outside its water width. Also
   * returned under bridges / culverts (the road is above it there).
   */
  waterSurfaceAt(x: number, z: number): number {
    if (this.lakes?.query(x, z, this.lq) && this.lq.sd <= 0)
      return this.lakes.levels[this.lq.lake];
    if (!this.channels) return NaN;
    const pq = this.channels.query(x, z, this.pq);
    if (!pq.found || pq.distance > this.channelWaterHalfWidth(pq.path))
      return NaN;
    // (`pq` is used again below)
    const { path, along } = pq;
    const level = this.channelWaterLevel(path, along);
    // (over the road, and over the stones that fill its ditch: as deep as it is drawn)
    return this.isBrook(path)
      ? Math.min(level, this.height(x, z) + BROOK.depth)
      : level;
  }

  private isBrook(ci: number): boolean {
    return this.channels!.paths[ci].kind === 'brook';
  }

  /** Depth of a brook's trickle at (x, z) in the rain (`wet` 0..1), where it runs over the stage road; else undefined. */
  brookInRain(x: number, z: number, wet: number): number | undefined {
    const pq = this.channels?.query(x, z, this.pq);
    if (!pq?.found || pq.distance > BROOK.half || !this.isBrook(pq.path))
      return undefined;
    return BROOK.depth + BROOK.rain * wet;
  }

  /** Water surface height at (x, z), or NaN if there is no open water there. */
  waterLevelAt(x: number, z: number): number {
    const w = this.waterSurfaceAt(x, z);
    return w > this.height(x, z) ? w : NaN;
  }

  /** Profile height of path `pi` at `along` metres (road surface; for decks the deck top). */
  pathHeight(pi: number, along: number): number {
    return profileAt(this.pathProfiles[pi], this.paths!.lengths[pi], along);
  }

  /**
   * Half width of deck `pi` at `along` (bridge-mesh rows, parapet colliders). A `concrete` style deck keeps its own
   * width end to end - parallel railings - unless the map asks for `bridgeCorners` (then it follows the taper to a
   * continuing way of another width, like the road itself).
   */
  deckHalfWidth(pi: number, along: number): number {
    const net = this.paths!;
    const own =
      this.map.bridgeStyle === 'concrete' && !this.map.bridgeCorners
        ? net.paths[pi].width / 2
        : net.halfWidthAt(pi, along);
    return Math.max(own, this.streetReach(pi) ?? 0);
  }

  /** `NetworkDef.stageKept`: how far the network's street over deck `pi` reaches (`Network.deckReach`), if one does. */
  streetReach(pi: number): number | undefined {
    if (!this.net?.keptDeck) return undefined;
    const at = { x: 0, z: 0 };
    this.paths!.pointAt(pi, this.paths!.lengths[pi] / 2, at);
    return this.net.deckReach(at.x, at.z);
  }

  /** Road surface of another road's deck over (x, z) (its width + `margin`), NaN where there is none. */
  otherDeckAt(x: number, z: number, margin = 0.5): number {
    if (!this.paths || !this.hasDeckPaths) return NaN;
    const q = this.paths.query(x, z, this.capQ, undefined, this.isDeckPath);
    return q.found && q.distance <= q.halfWidth + margin
      ? this.pathHeight(q.path, q.along)
      : NaN;
  }

  /**
   * `NetworkDef.stageKept`: the level of a junction's paving at a deck of the v1 map's: the deck's own on it; round its
   * end over the dip in the ground behind the abutment and beside it, from the end's level onto the `ground` DECK_LAP m
   * out. NaN further off. (The deck's own level carried on past its sides stood over the roads beside it as a lump.)
   */
  private pavingAtDeck(
    x: number,
    z: number,
    ground: (x: number, z: number) => number,
  ): number {
    if (!this.paths || !this.hasDeckPaths) return NaN;
    const net = this.paths;
    const q = net.query(x, z, this.capQ, undefined, this.isDeckPath);
    if (!q.found) return NaN;
    const L = net.lengths[q.path];
    const atEnd = q.along > L / 2;
    const e = { x: 0, z: 0 };
    const a = { x: 0, z: 0 };
    net.pointAt(q.path, atEnd ? L : 0, e);
    net.pointAt(q.path, atEnd ? L - 1 : 1, a);
    // Out from the end along the deck (`u`), and across it (`t`).
    const [ox, oz] = [e.x - a.x, e.z - a.z];
    const u = (x - e.x) * ox + (z - e.z) * oz;
    const t = (x - e.x) * oz - (z - e.z) * ox;
    const past = Math.max(0, u);
    // (from just inside its edge: the paving comes down hidden in the deck's body)
    const half = this.deckHalfWidth(q.path, q.along) - DECK_IN;
    const beside = (past ? Math.abs(t) : q.distance) - half;
    const off = Math.hypot(past, Math.max(0, beside));
    if (!off) return this.pathHeight(q.path, q.along);
    if (off >= DECK_LAP) return NaN;
    const out = (DECK_LAP - off) / off;
    const side = Math.max(0, beside) * Math.sign(t) * out;
    const y = this.pathHeight(q.path, atEnd ? L : 0);
    const land = ground(
      x + ox * past * out + oz * side,
      z + oz * past * out - ox * side,
    );
    return y + ((land - y) * off) / DECK_LAP;
  }

  /** Paths (indices into `paths.paths`) that are railway tracks, in MapDef.railways order. */
  railPaths(): number[] {
    const out: number[] = [];
    this.railFlag.forEach((f, i) => f && out.push(i));
    return out;
  }

  /** Paths (indices into `paths.paths`) that are bridge decks. */
  deckPaths(): number[] {
    const out: number[] = [];
    this.deckFlag.forEach((f, i) => f && out.push(i));
    return out;
  }

  /** Any deck of another road in the map (cheap check for the per-sample ground lookups). */
  get hasDecks(): boolean {
    return this.deckFlag.some((f) => f === 1);
  }

  /**
   * Other roads: flat at their profile height, embankment blending back to the land. Beside a mainline
   * carriageway a deep cut is sheer like the stage road's (`cutWalls`: the far wall of the sunken parkway).
   * `along` = stage road distance at (x, z) when near it (portal check).
   */
  private readonly endA = { x: 0, z: 0 };
  private readonly endB = { x: 0, z: 0 };
  /** (x, z) lies past the end of way `pi` (its distance query clamped to an end, `along`), not on its last row. */
  private beyondEnd(pi: number, along: number, x: number, z: number): boolean {
    const net = this.paths!;
    const L = net.lengths[pi];
    if (along > 0.01 && along < L - 0.01) return false;
    const atEnd = along >= L - 0.01;
    net.pointAt(pi, atEnd ? L : 0, this.endA);
    net.pointAt(pi, atEnd ? Math.max(0, L - 1) : Math.min(L, 1), this.endB);
    const tx = this.endA.x - this.endB.x;
    const tz = this.endA.z - this.endB.z;
    const l = Math.hypot(tx, tz) || 1;
    return ((x - this.endA.x) * tx + (z - this.endA.z) * tz) / l > 0.1;
  }

  private carvePaths(x: number, z: number, base: number, along = NaN): number {
    const net = this.paths!;
    let pq = net.queryTwo(x, z, this.pq, this.pq2, this.onGround);
    if (!pq.found) return base;
    let pq2 = this.pq2;
    // A carriageway's verge wins over a street that overlaps its edge (OSM draws the service road of a sunken
    // parkway right on the carriageway's edge): the carriageway stays flat out to its verge, the step comes after.
    const underFloor = (q: PathQuery) =>
      this.underpass.has(q.path) &&
      q.distance - q.halfWidth <= UNDERPASS_WALL &&
      this.underpassDipAt(q.path, q.along) > 0.8;
    if (
      pq2.found &&
      !underFloor(pq) &&
      !this.isCarriageway(pq.path) &&
      this.isCarriageway(pq2.path) &&
      pq2.distance - pq2.halfWidth <= CARRIAGEWAY_VERGE &&
      // ... only a street up on the rim (not a ramp / junction at grade).
      Math.abs(
        this.pathHeight(pq.path, pq.along) -
          this.pathHeight(pq2.path, pq2.along),
      ) > 2
    )
      [pq, pq2] = [pq2, pq];
    // Beyond the end of a way (the round cap of its distance) inside another road's ribbon: that road's ground. The way's
    // ribbon ends square; a T stem's cap carried its level into the street it ends on (ground through the asphalt).
    else if (
      this.nycGround &&
      pq2.found &&
      pq2.distance <= pq2.halfWidth &&
      !this.railFlag[pq.path] &&
      !this.railFlag[pq2.path] &&
      this.beyondEnd(pq.path, pq.along, x, z)
    )
      [pq, pq2] = [pq2, pq];
    const ph = this.pathHeight(pq.path, pq.along);
    const verge = this.isCarriageway(pq.path) ? CARRIAGEWAY_VERGE : 0;
    const e = pq.distance - pq.halfWidth - verge;
    if (e <= 0) {
      if (!this.railFlag[pq.path]) return ph;
      // A railway's ballast bed; where a road crosses it at grade (or a neighbouring bed overlaps), the higher wins.
      let top = ph + ballastAt(pq.distance);
      if (pq2.found && pq2.distance <= pq2.halfWidth)
        top = Math.max(
          top,
          this.pathHeight(pq2.path, pq2.along) +
            (this.railFlag[pq2.path] ? ballastAt(pq2.distance) : 0),
        );
      return top;
    }
    // The floor of an underpass trench (street + sidewalk out to the wall line) is the street's own level: a
    // neighbouring road's verge or embankment never lifts it (the ribbon curled up beside the parkway's fill).
    if (underFloor(pq)) return ph;
    const a1 =
      1 -
      smoothstep(0.3, Math.min(PATH_REACH, 1.5 + Math.abs(base - ph) * 1.6), e);
    let h = base + (ph - base) * a1;
    if (pq2.found) {
      // A second road close by (at another height): both pull the ground, weighted by how near each is, so the
      // terrain does not tear along the line where they are equally far (no cliffs / spikes between roads).
      const ph2 = this.pathHeight(pq2.path, pq2.along);
      const e2 = pq2.distance - pq2.halfWidth;
      const a2 =
        e2 <= 0
          ? 1
          : 1 -
            smoothstep(
              0.3,
              Math.min(PATH_REACH, 1.5 + Math.abs(base - ph2) * 1.6),
              e2,
            );
      if (a2 > 0) {
        const blended =
          base + (a1 * (ph - base) + a2 * (ph2 - base)) / Math.max(1, a1 + a2);
        // Right at the edge of the nearest road it is exactly that road's surface.
        h = blended + (ph - blended) * (1 - smoothstep(0, 0.3, e));
      }
    }
    // The approach of an overpass is a sheer fill held by a concrete retaining wall (no grass embankment), where the
    // road stands well above the land (a map without `cutWalls` draws none: there it stays an earth bank).
    if (
      this.approaches.length &&
      this.map.road.cutWalls &&
      ph > base + 0.8 &&
      STREET_KINDS_SET.has(this.paths!.paths[pq.path].kind)
    ) {
      const k = this.approachWeightAt(x, z) * smoothstep(0.8, 1.8, ph - base);
      if (k > 0) {
        // Two raised streets close together (two approaches diverging past a bridge): one fill between them, at
        // their heights (a sheer drop on each side left a notch with a jagged ridge in the gore).
        const e2 = pq2.found ? pq2.distance - pq2.halfWidth : Infinity;
        const ph2 = pq2.found ? this.pathHeight(pq2.path, pq2.along) : base;
        const wedge =
          e + e2 < WEDGE_FILL &&
          ph2 > base + 0.8 &&
          STREET_KINDS_SET.has(this.paths!.paths[pq2.path].kind) &&
          !this.deckFlag[pq2.path];
        const sheer = wedge
          ? ph + ((ph2 - ph) * e) / Math.max(0.1, e + Math.max(0, e2))
          : ph +
            (base - ph) * smoothstep(APPROACH_WALL, APPROACH_WALL + 0.8, e);
        h += (sheer - h) * k;
      }
    }
    const w = this.pathCutWeight(pq.path, base - ph, pq2, along, ph, pq.along);
    if (w > 0) {
      const off =
        (this.underpass.has(pq.path)
          ? UNDERPASS_WALL
          : this.map.road.cutWalls!.offset) +
        CUT_SETBACK -
        verge;
      const cut = ph + (base - ph) * smoothstep(off, off + CUT_RISE, e);
      h += (cut - h) * w;
    }
    // Two dipped streets side by side under one bridge (a boulevard's main lanes and its service road): the strip between
    // them is the trench floor, a sunken median at their levels - not a spine of land left standing between two cuts.
    if (pq2.found && this.nycGround) {
      const e2 = pq2.distance - pq2.halfWidth;
      const dip = Math.min(
        this.underpassDipAt(pq.path, pq.along),
        this.underpassDipAt(pq2.path, pq2.along),
      );
      if (e2 > 0 && e + e2 < UNDERPASS_SPINE && dip > 1) {
        const ph2 = this.pathHeight(pq2.path, pq2.along);
        const floor = ph + ((ph2 - ph) * e) / (e + e2);
        h += (floor - h) * smoothstep(1, 2.5, dip);
      }
    }
    // A street / track along a drain bank: its embankment stops at the channel's water, the channel stays
    // open (only the road's own surface fills it - a crossing / culvert).
    if (this.channels && h > base) {
      const cq = this.channels.query(x, z, this.cq);
      if (cq.found && !CULVERT_KINDS.has(this.channels.paths[cq.path].kind)) {
        const open =
          1 -
          smoothstep(
            this.channelWaterHalfWidth(cq.path),
            cq.halfWidth + this.bankOf(cq.path),
            cq.distance,
          );
        h += (base - h) * open;
        h += (ph - h) * ditchFill(this.ditchPipes, x, z, e);
      }
    }
    return h;
  }

  /**
   * 0..1: how sheer the cut beside carriageway `pi` is where the land is `rise` m above it. Gentle near another
   * ground road (a ramp / street running down to it) unless inside a portal (the walls carry the slab there).
   */
  private pathCutWeight(
    pi: number,
    rise: number,
    other: PathQuery | undefined,
    along: number,
    carriagewayY: number,
    pathAlong = NaN,
  ): number {
    const cw = this.map.road.cutWalls;
    // (a `range` limits the walls to that stretch of the stage road)
    if (
      !cw ||
      cw.range ||
      !(
        this.isCarriageway(pi) ||
        this.underpass.has(pi) ||
        this.isCarriagewayDeck(pi)
      )
    )
      return 0;
    // An underpass trench keeps its wall down to ~1 m (a wall that stops where the trench gets shallower leaves a
    // grass bank in the middle of it: the B5 "interrupted" wall).
    const under = this.underpass.has(pi) && !this.isCarriageway(pi);
    // A street up on the rim right beside a carriageway (a service road 1-3 m above the parkway): a wall holds it
    // from 1 m (a bare step below the wall threshold showed as a sawtooth rock face).
    const rim =
      !under &&
      other?.found &&
      STREET_KINDS_SET.has(this.paths!.paths[other.path].kind) &&
      other.distance - other.halfWidth < 3 &&
      this.pathHeight(other.path, other.along) - carriagewayY >= 1;
    if (rim) return smoothstep(1, 1.6, rise);
    let w = under
      ? smoothstep(1, 1.6, rise)
      : smoothstep(cw.minHeight, cw.minHeight + 1.5, rise);
    // An underpass street is walled only where the dip really lowered it below the land (not along a hillside).
    if (w > 0 && !this.isCarriageway(pi))
      w *= smoothstep(0.8, 2, this.underpassDipAt(pi, pathAlong));
    if (
      w > 0 &&
      other?.found &&
      !this.isCarriageway(other.path) &&
      !(Number.isFinite(along) && this.underSpanAt(along)) &&
      // A street up on the land (as high as the cut is deep) runs along the top of the wall, not into it.
      this.pathHeight(other.path, other.along) - carriagewayY < rise - 1.5 &&
      // The next way of the same underpass street (an OSM joint, the point beside it, not on it): the trench goes on.
      !(
        this.underpass.has(other.path) &&
        this.joinsEnd(pi, other.path) &&
        Math.abs(this.pathHeight(other.path, other.along) - carriagewayY) < 1 &&
        other.distance - other.halfWidth > 1
      )
    )
      w *= smoothstep(4, PATH_REACH, other.distance - other.halfWidth);
    return w;
  }

  /** `pathCutWeight` for a point beside carriageway `pi` (cut-wall-mesh.ts: where its retaining wall stands). */
  pathCutWeightAt(x: number, z: number, rise: number, pi: number): number {
    if (!this.paths) return 0;
    const other = this.paths.query(
      x,
      z,
      this.pq2,
      undefined,
      (qi) => qi !== pi && this.deckFlag[qi] === 0,
    );
    const q = this.road.query(x, z, this.q);
    const own = this.paths.query(x, z, this.pq, undefined, (qi) => qi === pi);
    return this.pathCutWeight(
      pi,
      rise,
      other,
      q.found ? q.along : NaN,
      own.found ? this.pathHeight(pi, own.along) : -Infinity,
      own.found ? own.along : NaN,
    );
  }

  /** Noise layers (+ real elevation): the land before pads, roads and channels. */
  landHeight(x: number, z: number): number {
    const t = this.map.terrain;
    let h = t.baseHeight + (this.real ? this.real.height(x, z) : 0);
    for (let i = 0; i < t.layers.length; i++) {
      const l = t.layers[i];
      const nx = x / l.scale + i * 17.3;
      const nz = z / l.scale - i * 9.1;
      h += l.ridged
        ? (this.noise.ridged(nx, nz, l.octaves) - 0.5) * 2 * l.amplitude
        : this.noise.fbm(nx, nz, l.octaves) * l.amplitude;
    }
    return h;
  }

  /** Terrain before the road is carved in; `channels` = with canals / rivers / lakes carved. */
  naturalHeight(x: number, z: number, channels = true, portals = true): number {
    const t = this.map.terrain;
    let h = this.landHeight(x, z);
    // Rise outside the bounds so the horizon is hilly, not a cliff.
    const b = this.map.bounds;
    const out = Math.max(b.minX - x, x - b.maxX, b.minZ - z, z - b.maxZ, 0);
    if (out > 0 && t.edgeRise)
      h +=
        (out / 100) ** 1.3 *
        t.edgeRise *
        (0.7 + 0.3 * this.noise.noise2(x / 90, z / 90));
    // Flat pads.
    for (const f of t.flatAreas) {
      const d = Math.hypot(x - f.x, z - f.z);
      if (d > f.radius + f.blend) continue;
      const target = f.height ?? this.flatHeight(f);
      h += (target - h) * (1 - smoothstep(f.radius, f.radius + f.blend, d));
    }
    // Graded lots.
    if (this.pads) h = this.pads.apply(x, z, h);
    // The top of a portal structure (street level) around the sunken parkway.
    if (portals && this.portals && !this.portals.empty)
      h = this.portals.dropLower(x, z, this.portals.padRaise(x, z, h));
    // Junction plazas on top of it: level.
    if (portals && this.plazas && !this.plazas.empty)
      h = this.plazas.level(x, z, h);
    // Canals / drains / streams: a channel with sloped banks, cut into / built up to its
    // bank line, blending back to the land.
    if (channels && this.channels) {
      const pq = this.channels.query(x, z, this.pq);
      if (pq.found) {
        const dd = this.ditchDefs[pq.path];
        const depth = this.channelDepth(pq.path);
        const bank = profileAt(
          this.bankProfiles[pq.path],
          this.channels.lengths[pq.path],
          pq.along,
        );
        const outer = pq.halfWidth + this.bankOf(pq.path);
        const e = pq.distance - outer;
        if (e <= 0)
          h = dd
            ? bank - depth * ditchProfile(dd, pq.distance)
            : bank - depth * (1 - smoothstep(0.35, 1, pq.distance / outer));
        else {
          const blendEnd = Math.min(
            PATH_REACH - this.bankOf(pq.path),
            1.5 + Math.abs(h - bank) * 1.6,
          );
          h = bank + (h - bank) * smoothstep(0, blendEnd, e);
        }
      }
    }
    // Lakes: basin below the water level, shore rim just above it, blending to the land.
    if (channels && this.lakes && this.lakes.query(x, z, this.lq)) {
      const top = this.lakes.levels[this.lq.lake] + LAKE_RIM;
      const sd = this.lq.sd;
      if (sd <= 0)
        h = top - (LAKE_RIM + LAKE_DEPTH) * smoothstep(0, LAKE_SHELF, -sd);
      else {
        const blendEnd = Math.min(
          LAKE_REACH - LAKE_CREST,
          1.5 + Math.abs(h - top) * 1.6,
        );
        h = top + (h - top) * smoothstep(LAKE_CREST, LAKE_CREST + blendEnd, sd);
      }
    }
    return h;
  }

  private flatCache = new Map<object, number>();
  private flatHeight(f: object & { x: number; z: number }): number {
    let h = this.flatCache.get(f);
    if (h === undefined) {
      // Natural height at the centre without the pad itself.
      h = this.landHeight(f.x, f.z);
      this.flatCache.set(f, h);
    }
    return h;
  }

  /**
   * Final height including the carved road. Also leaves the road query in `lastRoad`.
   * On a bridge of the stage road this is the GROUND UNDER the deck (a street runs beneath it);
   * the deck itself is `deckHeightAt`.
   */
  /** The New York ground rules hold here (`RoadDef.groundRules`, or a road network map with its own ground). */
  get nycGround(): boolean {
    return (
      (!!this.net && !this.map.network?.pathsKept) ||
      this.map.road.groundRules === 'nyc'
    );
  }

  height(x: number, z: number): number {
    if (this.netField && !this.keptLand) {
      // (the road query too: the terrain mesh's splat reads `lastRoad` - stale, every vertex got the gravel shoulder)
      this.road.query(x, z, this.q);
      return this.netGround(x, z);
    }
    const h = this.heightUncapped(x, z);
    return this.capUnderDecks(x, z, this.walls ? this.applyWalls(x, z, h) : h);
  }

  /**
   * A network map that keeps its v1 ground (`NetworkDef.stageKept`): every height and surface - the drive - is v1's,
   * the network only draws on it.
   */
  get keptLand(): boolean {
    return !!this.map.network?.stageKept;
  }

  /** Of a `netGround` call: where it last asked for the carved land, and its height there. */
  private carvedAt = [NaN, NaN, NaN];

  /** The network's ground (`NetField.ground`). */
  private netGround(x: number, z: number): number {
    this.carvedAt[0] = NaN;
    const g = this.netField!.ground(x, z);
    // (`carvedLand`: the map's pads - a building's terrace, a lot - hold their level over a network way's bank, never
    // over its formation; a street's fill ran up the corner house's wall)
    // (nor over a car park's paving, `pavedLots`)
    if (
      this.map.network?.carvedLand &&
      this.pads &&
      !this.netField!.onLot(x, z)
    ) {
      const k = 1 - (this.pads.apply(x, z, 1) - this.pads.apply(x, z, 0));
      // (a trail's bed lies on the land: a pad holds over it too)
      if (
        k > 0.001 &&
        !this.netField!.occupied(x, z, 0.3, false, false, true)
      ) {
        const [cx, cz, ch] = this.carvedAt;
        const h = cx === x && cz === z ? ch : this.heightUncapped(x, z);
        return g + (h - g) * Math.min(1, k);
      }
    }
    return g;
  }

  /** The cut under the road slabs (world/road-slab.ts `RoadSlab.sink`), set by the World: the terrain MESH only. */
  sink?: (x: number, z: number) => number;
  /** Lays what `sink` reads round (x, z) the first time (`WornEdges.layNear`): it asks for heights of its own, so not
   * between a height and `lastRoad`. */
  beforeSink?: (x: number, z: number) => void;

  /** Height of the drawn terrain: `height` less the cut under a road slab (physics keeps `height`: a 1 m grid cannot
   * hold a 5 cm step at a road's edge). */
  meshHeight(x: number, z: number): number {
    this.beforeSink?.(x, z);
    const h = this.height(x, z);
    return this.sink ? h - this.sink(x, z) : h;
  }

  private heightUncapped(x: number, z: number): number {
    let base = this.naturalHeight(x, z);
    if (this.map.terrain.fieldRelief) base += this.fieldReliefAt(x, z);
    const q = this.road.query(x, z, this.q);
    if (this.paths) {
      base = this.carvePaths(x, z, base, q.found ? q.along : NaN);
      // Firm pads (buildings) hold their level over a lane's bank, never over the lane itself.
      if (this.pads?.hasFirm)
        base = this.pads.applyFirm(x, z, base, this.onLane);
    }
    // A junction plaza stays level over the streets meeting in it (inside only: the streets ease onto it, fitPlazas).
    // Under a portal slab the walls carry it: the ground stays at a carriageway / lane's level out to its wall
    // line + setback, whatever street runs on top (a street along the slab edge pulled rock up in front of the wall).
    if (this.paths && !this.portals.empty && this.portals.inside(x, z)) {
      const tq = this.paths.query(x, z, this.slabQ, 'tarmac', (qi) =>
        this.isCarriageway(qi),
      );
      const wall = (this.map.road.cutWalls?.offset ?? 1.6) + CUT_SETBACK;
      if (tq.found && tq.distance - tq.halfWidth < wall)
        base = Math.min(base, this.pathHeight(tq.path, tq.along));
    }
    // Not under the slab: the trench there holds the carriageways / lanes in their tunnels (the ground between
    // them only kept under the plaza surface).
    if (!this.plazas.empty) {
      if (!this.portals.inside(x, z))
        base = this.plazas.level(x, z, base, false);
      else if (this.plazas.inside(x, z))
        base = Math.min(base, this.plazas.height(x, z)! - 0.05);
    }
    if (!q.found) return base;
    let carved = this.carveRoad(x, z, base, q);
    if (this.pads && q.distance > q.halfWidth)
      carved = this.pads.applyHeld(x, z, carved);
    // ... and over the stage road's embankment, clear of its verge.
    if (this.pads?.hasFirm && q.distance > q.halfWidth + 1.5)
      carved = this.pads.applyFirm(x, z, carved, this.onLane);
    // On a junction area beside the stage road at grade: the area's surface (the road's embankment stops at it).
    if (
      !this.plazas.empty &&
      !this.portals.inside(x, z) &&
      this.plazas.inside(x, z)
    )
      return this.plazas.height(x, z)!;
    const span = this.road.bridges.length
      ? this.road.bridgeAt(q.along)
      : undefined;
    if (!span) {
      // The floor of an underpass trench beside the road's embankment is the street's own ground.
      // Never lifts the road's own surface to the land beside the trench (gravel through the lane at the B6 deck
      // corner).
      // (beside a span's end too wherever the street dips at all: a skewed street runs out under the embankment there)
      const nearSpan = this.road.bridges.some(
        (sp) =>
          q.along > sp.from - SPAN_END_HOLD && q.along < sp.to + SPAN_END_HOLD,
      );
      const hold = this.underpassHold(x, z, nearSpan);
      const lift = base > carved && q.distance < q.halfWidth + 1;
      const h = hold > 0 && !lift ? carved + (base - carved) * hold : carved;
      // Culvert gullies beside the road (never on the road or its verge: world/culverts.ts).
      const sites = this.map.culverts ? this.culverts : undefined;
      return sites?.length
        ? carveCulverts(
            sites,
            x,
            z,
            h,
            q.distance,
            q.halfWidth,
            this.map.road.shoulder,
          )
        : h;
    }
    // Under the deck: no embankment, the land drops away to clear the street (at least BRIDGE_CLEARANCE
    // under the deck) and the fill ramps down to it over BRIDGE_RAMP m from each abutment.
    const hw = q.halfWidth;
    // ... but only where a street / channel passes beneath: a bridge over nothing sits on solid ground (no pit).
    // A ground road beside the span (the other carriageway, a ramp) keeps its own ground: the road takes precedence over the pit (never under the stage deck itself).
    // (an `open` span: everywhere under it)
    const hold =
      1 - this.roadHold(x, z) * smoothstep(hw + 0.5, hw + 2.5, q.distance);
    const street = this.crossingNear(x, z) * hold;
    const near = span.open ? hold : street;
    let side = (1 - smoothstep(hw + 1.5, hw + 12, q.distance)) * near;
    // ... and under the other carriageway's deck beside the span (one structure carries both: the ground under it is the
    // same opening - at Woodhaven Blvd the service road ran in a trench under the west deck, with rock faces either side).
    if (this.hasDeckPaths) {
      const dq = this.paths!.query(x, z, this.capQ, undefined, (qi) =>
        this.isCarriagewayDeck(qi),
      );
      if (dq.found && dq.distance < dq.halfWidth + 10)
        side = Math.max(
          side,
          (1 - smoothstep(dq.halfWidth + 1.5, dq.halfWidth + 10, dq.distance)) *
            near,
        );
    }
    const under = Math.min(
      base,
      q.height - (span.clearance ?? this.bridgeClearance),
    );
    let ground = base + (under - base) * side;
    // An underpass street's own ribbon never drops under its profile: the profile clears the deck where the street passes
    // beneath (dipUnderBridges), beside the deck the pit pulled it down - a step across the street at the span end.
    if (this.underpass.size && ground < base) {
      const uq = this.paths!.query(x, z, this.pq, undefined, (qi) =>
        this.underpass.has(qi),
      );
      if (uq.found && uq.distance <= uq.halfWidth + 0.5) ground = base;
    }
    const e = Math.min(q.along - span.from, span.to - q.along);
    // Short spans (a 12 m road bridge) get a proportionally short ramp; a measured abutment (`ramp` set) keeps its seat
    // (ABUTMENT_SEAT) at road level first.
    const ramp =
      span.ramp ?? Math.min(BRIDGE_RAMP, (span.to - span.from) * 0.3);
    const seat = span.ramp === undefined ? 0 : ABUTMENT_SEAT;
    // On a street's own width the ground is its profile all the way (a street crossing near a span end stays flat across).
    const raw =
      carved +
      (ground - carved) *
        Math.max(
          smoothstep(seat, seat + ramp, e),
          smoothstep(0.9, 1, street),
          this.underpassHold(x, z, true),
        );
    // Never above the deck inside its footprint (a hump of natural ground under a bridge over nothing came up through
    // the lane: gravel in the road); no cap right at the abutments, where the ground meets the road.
    const cap = q.height - DECK_SOFFIT_GAP * smoothstep(0, 4, e);
    const w = 1 - smoothstep(hw, hw + 2.5, q.distance);
    return w > 0 && raw > cap ? raw - (raw - cap) * w : raw;
  }

  /**
   * The ground under the deck of another road (OSM bridge=yes): never above the deck inside its footprint (+ 2.5 m,
   * blended), except at the deck ends where the way meets the ground road. Terrain is not carved for decks, so a
   * hump of natural ground used to come up through them.
   */
  private capUnderDecks(x: number, z: number, h: number): number {
    const net = this.paths;
    if (!net || !this.hasDeckPaths) return h;
    // A junction plaza is the street surface over the deck ends: its land stays level (a pit under the deck end
    // showed at the plaza edge as a cliff through the street ribbons beyond it).
    if (!this.plazas.empty && this.plazas.inside(x, z)) return h;
    const dq = net.query(x, z, this.capQ, undefined, this.isDeckPath);
    if (!dq.found) return h;
    const over = dq.distance - dq.halfWidth;
    // A carriageway's deck runs in the parkway's cut: beside it the land is cut down to the deck level out to the
    // cut-wall line, then rises sheer (as beside the ground carriageway) - it never comes up over the parapet.
    const carriageway = /^(motorway|trunk)$/.test(net.paths[dq.path].kind);
    const zone = carriageway
      ? (this.map.road.cutWalls?.offset ?? 1.6) + CUT_SETBACK
      : 0;
    if (over > Math.max(2.5, carriageway ? zone + 12 : 0)) return h;
    const L = net.lengths[dq.path];
    const end = Math.min(dq.along, L - dq.along);
    const y = this.pathHeight(dq.path, dq.along);
    // Beside the deck, a ground road's own land (a street beside / meeting the deck, the carriageway it continues)
    // follows that road. Not under it: a ground way that ends at the deck (a 2 m stub of the carriageway) reached
    // ~4 m into the footprint with its rounded end and lifted the ground through the deck.
    {
      const gq = net.query(x, z, this.capQ2, undefined, this.onGround);
      const G = gq.found ? net.lengths[gq.path] : 0;
      if (
        gq.found &&
        gq.distance - gq.halfWidth <= 1 &&
        (over > 0 || (gq.along > 0.3 && gq.along < G - 0.3))
      )
        return h;
    }
    if (over > 0 && carriageway) {
      // Beside (up to its very ends, the median next to the abutment too): level with the deck out to the wall
      // line, then the sheer rise.
      if (h <= y) return h;
      // A real cut (as high as the cut walls start) rises sheer at the wall line; a low rise of the land is a gentle
      // bank from further out (a sheer step lower than a wall read as a lump of earth over the parapet).
      const rise = h - y;
      const minWall = this.map.road.cutWalls?.minHeight ?? 2.5;
      const sheer = smoothstep(zone, zone + CUT_RISE, over);
      const bank = smoothstep(zone, zone + 4 + rise * 3, over);
      const k = smoothstep(minWall - 0.5, minWall, rise);
      return y + rise * (sheer * k + bank * (1 - k));
    }
    // Beyond / at a deck end the nearest point is the end itself: the ground road meets the deck there at its level
    // (its own land is handled above), the rest never rises over the road surface.
    if (end < 1) return Math.min(h, y);
    // Under: below the girders, right up to the abutments (the ground used to rise to the road surface over the last
    // 8 m and come up through the parapet / show as rock under the deck).
    const cap = y - DECK_SOFFIT_GAP;
    if (h <= cap) return h;
    const w = 1 - smoothstep(0, 2.5, over);
    return h - (h - cap) * w;
  }

  /**
   * 0..1: how sheer the cut is at (x, z) where the land is `rise` m above the road (0 = gentle embankment, or
   * no cutWalls). Near another road (a ramp / side street running down to the parkway) the cut stays gentle.
   */
  cutWeightAt(
    x: number,
    z: number,
    rise: number,
    along = NaN,
    roadY = NaN,
  ): number {
    const cw = this.map.road.cutWalls;
    if (!cw) return 0;
    if (
      cw.range &&
      Number.isFinite(along) &&
      (along < cw.range[0] || along > cw.range[1])
    )
      return 0;
    let w = smoothstep(cw.minHeight, cw.minHeight + 1.5, rise);
    // Under a street deck over the road the cut is the bridge's abutment: sheer from a low rise up (the wall runs on under
    // the deck; a gentle bank there left the abutment standing in the air over the grass).
    if (w < 1 && rise > 1 && this.underCrossingDeck(x, z, roadY))
      w = Math.max(w, smoothstep(1, 1.5, rise));
    // Inside a portal the walls carry the slab: sheer whatever street runs on top. (A hand-picked `range` of wall ignores the
    // streets: its stretch is chosen so.)
    if (
      w > 0 &&
      !cw.range &&
      this.paths &&
      !(Number.isFinite(along) && this.underSpanAt(along))
    ) {
      const pq = this.paths.query(x, z, this.pq, undefined, this.onGround);
      // A street up on the land (as high as the cut is deep) runs along the top of the wall, not into it.
      if (
        pq.found &&
        (Number.isNaN(roadY) ||
          this.pathHeight(pq.path, pq.along) - roadY < rise - 1.5)
      )
        w *= smoothstep(4, PATH_REACH, pq.distance - pq.halfWidth);
    }
    return w;
  }

  /** (x, z) lies under (or within 2 m of) a street deck that stands more than 3 m over a road at `roadY`. */
  private underCrossingDeck(x: number, z: number, roadY: number): boolean {
    if (!this.paths || !this.hasDeckPaths || Number.isNaN(roadY)) return false;
    const dq = this.paths.query(x, z, this.capQ2, undefined, this.isDeckPath);
    if (!dq.found || dq.distance > dq.halfWidth + 2) return false;
    if (/^(motorway|trunk)$/.test(this.paths.paths[dq.path].kind)) return false;
    return this.pathHeight(dq.path, dq.along) - roadY > 3;
  }

  /**
   * 0..1: how much of a rock cut (RoadDef.rockCuts) the stage road's bank is at (x, z), the land `rise` m above the
   * road `along` m along it (0 = the gentle embankment). Mouths of other roads keep the bank; foot ways do not.
   */
  rockCutWeightAt(
    x: number,
    z: number,
    rise: number,
    along: number,
    side = 0,
  ): number {
    const rc = this.map.road.rockCuts;
    if (!rc) return 0;
    const wall = this.rockCutWall(along, side);
    // A retaining wall holds a bank lower than a rock face needs: a bit over half its height is enough (the face is
    // never taller than the land, `face` below).
    const min = wall ? Math.min(rc.minRise, wall.height * 0.55) : rc.minRise;
    if (!(rise > min)) return 0;
    const st = this.rockCutStretch(along, side, ROCK_END);
    if (
      !wall &&
      (rc.exclude?.some(([a, b]) => along > a && along < b) ||
        (rc.stretches && !st))
    )
      return 0;
    const ends =
      wall || !st
        ? 1
        : smoothstep(
            -ROCK_END,
            0,
            // (at a side road's mouth `mouthFade` ends it)
            Math.min(st.mouth ? 0 : along - st.from, st.to - along),
          );
    return (
      smoothstep(min, min + (wall ? 1 : 1.5), rise) *
      this.mouthFade(x, z, st?.mouth) *
      ends
    );
  }

  /**
   * 0..1: how much of a rock face that runs close to a side road's mouth (its stretch's `mouth`) stands at (x, z): there
   * a network lane's bank does not lay the face back (`NetField.rockFace`).
   */
  private rockFaceAt(x: number, z: number): number {
    const q = this.road.query(x, z, this.q);
    const st = q.found && this.rockCutStretch(q.along, q.lateral);
    if (!st || !st.mouth) return 0;
    const rise = this.naturalHeight(x, z) - q.height;
    const w = this.rockCutWeightAt(x, z, rise, q.along, q.lateral);
    // (out of the lane's bank over the first metres, and only where the face is all rock: no hump of the land beside the
    // mouth in front of it, no step across the slope behind)
    return smoothstep(0.7, 1, w) * smoothstep(0, MOUTH_END, q.along - st.from);
  }

  /**
   * 0..1: how far a cut's bank keeps its face at (x, z) beside the mouth of another road (1 = clear of every mouth):
   * the bank opens over `open` m from the side road's edge (map paths, or the network's side roads on `carvedLand`).
   */
  mouthFade(x: number, z: number, open: [number, number] = MOUTH_OPEN): number {
    let w = 1;
    if (this.paths) {
      const pq = this.paths.query(x, z, this.pq, undefined, this.roadOnGround);
      if (pq.found)
        w *= smoothstep(open[0], open[1], pq.distance - pq.halfWidth);
    }
    if (this.sideWays) {
      const pq = this.sideWays.query(x, z, this.pq);
      // (a footpath's mouth opens only a few metres of bank: a trail, not a road)
      if (pq.found)
        w *=
          pq.halfWidth * 2 <= FOOT_WIDTH
            ? smoothstep(FOOT_FADE[0], FOOT_FADE[1], pq.distance - pq.halfWidth)
            : smoothstep(open[0], open[1], pq.distance - pq.halfWidth);
    }
    return w;
  }

  /**
   * 0..1: how much of an earth cut (RoadDef.earthCuts) the stage road's bank is at (x, z), the land `rise` m above the
   * road `along` m along it on `side` (0 = the gentle embankment): none where a rock cut or retaining wall holds it.
   */
  earthCutWeightAt(
    x: number,
    z: number,
    rise: number,
    along: number,
    side = 0,
  ): number {
    const ec = this.map.road.earthCuts;
    if (!ec || !(rise > ec.minRise)) return 0;
    // (an excluded stretch fades in over EARTH_EXCLUDE_FADE m centred on its ends: a hard edge left a step in the bank)
    let fade = 1;
    for (const [a, b, s] of ec.exclude ?? []) {
      if (s && s !== (side >= 0 ? 1 : -1)) continue;
      const past = Math.max(a - along, along - b);
      fade = Math.min(
        fade,
        smoothstep(-EARTH_EXCLUDE_FADE / 2, EARTH_EXCLUDE_FADE / 2, past),
      );
    }
    if (fade <= 0) return 0;
    if (this.rockCutWall(along, side)) return 0;
    // Only where the land keeps rising away from the road (a hump beside it keeps the gentle bank, not a dug ridge).
    const p = this.road.at(along);
    const sd = side >= 0 ? 1 : -1;
    const out =
      this.naturalHeight(x + p.tz * sd * EARTH_OUT, z - p.tx * sd * EARTH_OUT) -
      p.y;
    let w = fade * smoothstep(ec.minRise, ec.minRise + 1, Math.min(rise, out));
    if (w <= 0) return 0;
    if (this.paths) {
      const pq = this.paths.query(x, z, this.pq, undefined, this.roadOnGround);
      if (pq.found) w *= smoothstep(3, 14, pq.distance - pq.halfWidth);
    }
    if (this.sideWays) {
      const pq = this.sideWays.query(x, z, this.pq);
      // (a footpath's mouth opens only a few metres of bank: a trail, not a road)
      if (pq.found)
        w *=
          pq.halfWidth * 2 <= FOOT_WIDTH
            ? smoothstep(FOOT_FADE[0], FOOT_FADE[1], pq.distance - pq.halfWidth)
            : smoothstep(3, 14, pq.distance - pq.halfWidth);
    }
    return w;
  }

  /** The cover of the earth cut's face (RoadDef.earthCuts `covers` / `cover`) `along` m along the road on `side` (+1 left). */
  earthCover(along: number, side: number): EarthCover {
    const ec = this.map.road.earthCuts;
    const sd = side >= 0 ? 1 : -1;
    const st = ec?.covers?.find(
      (c) => along >= c.from && along <= c.to && (!c.side || c.side === sd),
    );
    return st?.cover ?? ec?.cover ?? 'bare';
  }

  /** The rock-cut stretch (RoadDef.rockCuts `stretches`) `along` m along the road on `side` (+1 left) lies in, if any;
   * with `ease` also just past its ends, where its carve runs out. */
  rockCutStretch(along: number, side: number, ease = 0) {
    const on = (by: number) =>
      this.map.road.rockCuts?.stretches?.find(
        (st) =>
          along >= st.from - (st.mouth ? 0 : by) &&
          along <= st.to + by &&
          (!st.side || st.side === Math.sign(side)),
      );
    return on(0) ?? (ease > 0 ? on(ease) : undefined);
  }

  /** The low retaining wall (RoadDef.rockCuts `walls`) holding the cut `along` m along the road on `side` (+1 left), if any. */
  rockCutWall(along: number, side: number) {
    return this.map.road.rockCuts?.walls?.find(
      (w) => w.side === Math.sign(side) && along >= w.from && along <= w.to,
    );
  }

  /** The panel of the retaining wall `wall` that `along` lies in (a joint belongs to the panel it starts). */
  wallPanel(wall: { from: number }, along: number): number {
    return Math.floor((along - wall.from) / WALL_PANEL + 1e-6);
  }

  /**
   * A retaining wall's top `along` m along on `side` (panel `k`, by default the one `along` lies in): `base` is the line its
   * courses count up from (it climbs `WALL_FOLLOW` of the road's grade, then steps at the next joint), `top` its stone top.
   */
  wallTop(
    along: number,
    side: number,
    k?: number,
  ): { base: number; top: number } | undefined {
    const w = this.rockCutWall(along, side);
    if (!w) return undefined;
    const panel = k ?? this.wallPanel(w, along);
    const g0 = this.road.at(w.from + panel * WALL_PANEL).y;
    const base = g0 + WALL_FOLLOW * (this.road.at(along).y - g0);
    return { base, top: base + w.height };
  }

  /**
   * Height of the ground on top of a retaining wall at (x, z), `dist` m from the road's centre line `along` m along on
   * `side` (panel `k`): the stone's top at its back, eased over `WALL_SKIN` m into the terrain behind (the mesh skin,
   * world/rock-cut-mesh.ts, is drawn at it); undefined off the wall's top.
   */
  wallGround(
    x: number,
    z: number,
    along: number,
    side: number,
    dist: number,
    hw: number,
    k?: number,
  ): number | undefined {
    const w = this.rockCutWall(along, side);
    const t = this.wallTop(along, side, k);
    if (!w || !t) return undefined;
    const back = hw + w.offset + WALL_FACE + WALL_THICK;
    if (dist < back - WALL_THICK || dist > back + WALL_SKIN) return undefined;
    // (the stepped stone top only at the stone; behind it a smooth line along the road's grade, so the ground does not
    // step with the panels, and never under the bank it eases into)
    const smooth = this.road.at(along).y + w.height;
    const lead = t.top + (smooth - t.top) * smoothstep(back, back + 0.8, dist);
    const ground = this.height(x, z);
    const e = smoothstep(back, back + WALL_SKIN, dist);
    return Math.max(ground + 0.03, lead + (ground - lead) * e);
  }

  /** `wallGround` at a world point (roadside props on a wall's top stand on it). */
  wallGroundAt(x: number, z: number): number | undefined {
    if (!this.map.road.rockCuts?.walls?.length) return undefined;
    const q = this.road.query(x, z, this.wgq);
    return this.wallGround(x, z, q.along, q.lateral, q.distance, q.halfWidth);
  }
  private wgq: RoadQuery = newRoadQuery();

  /**
   * Lateral offset (m from the centreline) where the rock cut's carve leaves the road level, `along` m along on `side`: the
   * verge + `foot`, or for a retaining wall its `offset` + the gap the wall mesh stands in front of the carve
   * (world/rock-cut-mesh.ts `WALL_GAP`).
   */
  rockCutFoot(hw: number, along: number, side: number): number {
    const r = this.map.road;
    const wall = this.rockCutWall(along, side);
    if (wall) return hw + wall.offset + WALL_GAP;
    const st = this.rockCutStretch(along, side, ROCK_END);
    const foot = st?.foot ?? r.rockCuts!.foot;
    return (
      hw +
      r.shoulder +
      (typeof foot === 'number' ? foot : footAlong(foot, along))
    );
  }

  /**
   * 0..1: how much of a fill bank (RoadDef.fills) the stage road's valley side is, the land `drop` m below the road
   * 5 m past its verge, `along` m along it (0 = the gentle embankment). Mouths of other roads keep the gentle bank.
   */
  fillWeightAt(x: number, z: number, drop: number, along: number): number {
    const f = this.map.road.fills;
    if (!f || !(drop > f.minDrop)) return 0;
    if (f.exclude?.some(([a, b]) => along > a && along < b)) return 0;
    if (this.road.bridgeAt(along)) return 0;
    let w = smoothstep(f.minDrop, f.minDrop + 1, drop);
    if (this.paths) {
      const pq = this.paths.query(x, z, this.pq, undefined, this.roadOnGround);
      if (pq.found) w *= smoothstep(3, 14, pq.distance - pq.halfWidth);
    }
    return w;
  }

  /** 0..1: how much (x, z) lies on a ground road that is not a street passing under a bridge (full on its width + 0.5 m, none 6 m beyond). */
  private roadHold(x: number, z: number): number {
    if (!this.paths) return 0;
    const pq = this.paths.query(
      x,
      z,
      this.pq,
      undefined,
      (qi) => this.deckFlag[qi] === 0 && !this.underStreet(qi),
    );
    if (!pq.found) return 0;
    return 1 - smoothstep(0.5, 6, pq.distance - pq.halfWidth);
  }

  /**
   * 0..1: the floor and the walls of an underpass trench (street + sidewalk + wall step) keep the street's own
   * ground under a stage-road span, however close to its ends (the blend towards the road level stops there).
   */
  private underpassHold(x: number, z: number, anyDip = false): number {
    if (!this.paths || !this.underpass.size) return 0;
    const pq = this.paths.query(x, z, this.pq, undefined, (qi) =>
      this.underpass.has(qi),
    );
    if (!pq.found) return 0;
    const edge = pq.distance - pq.halfWidth;
    const wall = UNDERPASS_WALL + CUT_SETBACK + CUT_RISE;
    // Only where the dip really lowered the street (not along its undipped stretches) - under the span itself
    // (`anyDip`) wherever it dips at all: a 1 m dip to a low deck held only partly, the land came up over the street.
    const dip = this.underpassDipAt(pq.path, pq.along);
    return (
      (1 - smoothstep(wall, wall + 2, edge)) *
      (anyDip ? smoothstep(0.05, 0.3, dip) : smoothstep(0.5, 1.2, dip))
    );
  }

  /** 0..1: how close (x, z) is to a street / channel that can pass under a bridge (full within 1 m of its edge, none beyond 9 m). */
  private crossingNear(x: number, z: number): number {
    let w = 0;
    if (this.paths) {
      const pq = this.paths.query(
        x,
        z,
        this.pq,
        undefined,
        (qi) => this.underStreet(qi) && !this.underpass.has(qi),
      );
      if (pq.found) w = 1 - smoothstep(1, 9, pq.distance - pq.halfWidth);
    }
    if (this.channels) {
      const cq = this.channels.query(x, z, this.pq);
      // (a field ditch keeps its own V under a small slab bridge: no street-height pit there)
      if (cq.found && !this.ditchDefs[cq.path])
        w = Math.max(w, 1 - smoothstep(1, 9, cq.distance - cq.halfWidth));
    }
    return w;
  }

  /**
   * Ground streets (not carriageways / ramps of the highway, not decks) are the ones that pass under a bridge - plus a
   * motorway / trunk that crosses beneath a stage-road span (a country stage over the motorway, `highwayUnder`).
   */
  private underStreet(pi: number): boolean {
    const p = this.paths!.paths[pi];
    if (p.bridge || p.surface !== 'tarmac') return false;
    if (this.highwayUnder[pi]) return true;
    return (
      p.kind !== 'motorway' &&
      p.kind !== 'trunk' &&
      p.kind !== 'motorway_link' &&
      p.kind !== 'trunk_link'
    );
  }

  /** A not-connected motorway / trunk way that runs across (not along) the footprint of a stage-road bridge span. */
  private crossesUnderSpan(pi: number): boolean {
    const net = this.paths!;
    const p = net.paths[pi];
    if (p.bridge || p.junction !== false) return false;
    if (p.kind !== 'motorway' && p.kind !== 'trunk') return false;
    if (!this.road.bridges.length) return false;
    const pt = { x: 0, z: 0 };
    const nx = { x: 0, z: 0 };
    const rq = newRoadQuery();
    const L = net.lengths[pi];
    for (let a = 0; a < L; a += 2) {
      net.pointAt(pi, a, pt);
      net.pointAt(pi, Math.min(L, a + 2), nx);
      const dl = Math.hypot(nx.x - pt.x, nx.z - pt.z) || 1;
      for (const sp of this.road.bridges) {
        this.road.queryRange(pt.x, pt.z, sp.from, sp.to, rq);
        if (rq.distance > rq.halfWidth + 0.5) continue;
        const t = this.road.samples[rq.index];
        const cos = ((nx.x - pt.x) * t.tx + (nx.z - pt.z) * t.tz) / dl;
        if (Math.abs(cos) <= CROSS_COS) return true;
      }
    }
    return false;
  }

  /** The stage road carved into `base`: crowned surface, verge, embankment and ditch. */
  private carveRoad(x: number, z: number, base: number, q: RoadQuery): number {
    const r = this.map.road;
    const d = q.distance;
    const hw = q.halfWidth;
    if (d <= hw) {
      const u = d / hw;
      return q.height + r.crown * (1 - u * u);
    }
    // Embankment: blend back to natural terrain; steeper differences get a wider blend.
    const diff = Math.abs(base - q.height);
    const blendEnd = Math.min(
      this.road.influence - 1,
      hw + r.shoulder + 4 + diff * 1.6,
    );
    const s = smoothstep(hw + r.shoulder * 0.5, blendEnd, d);
    let h = q.height + (base - q.height) * s;
    // Deep cuts are sheer (a retaining wall stands at their foot, cut-wall-mesh.ts).
    const w = this.cutWeightAt(x, z, base - q.height, q.along, q.height);
    if (w > 0) {
      const shape = cutShape(r.cutWalls!.solid);
      const wall = hw + r.shoulder + r.cutWalls!.offset + shape.setback;
      const cut =
        q.height + (base - q.height) * smoothstep(wall, wall + shape.rise, d);
      return h + (cut - h) * w;
    }
    // A rock cut: the land rises steeply from its foot (world/rock-cut-mesh.ts lays the face on it).
    const rise = base - q.height;
    const rw = this.rockCutWeightAt(x, z, rise, q.along, q.lateral);
    if (rw > 0) {
      const rc = r.rockCuts!;
      const foot = this.rockCutFoot(hw, q.along, q.lateral);
      // A low retaining wall (`walls`): a near-vertical face of its height, the rest a grassed bank above.
      const wall = this.rockCutWall(q.along, q.lateral);
      // The face up to `maxFace`, the rest of a deeper cut laid back as an earth bank above it.
      const face = Math.min(
        rise,
        wall
          ? wall.height
          : (this.rockCutStretch(q.along, q.lateral, ROCK_END)?.maxFace ??
              rc.maxFace),
      );
      const top = foot + face / (wall ? WALL_SLOPE : rc.slope);
      const cut =
        q.height +
        face * smoothstep(foot, top, d) +
        (rise - face) * smoothstep(top, top + 3 + (rise - face) * 1.6, d);
      h += (cut - h) * rw;
    }
    // An earth cut where no rock shows: the same compact bank (a dug face from its foot, the rest laid back), no rock mesh.
    const ew =
      rw < 1 ? this.earthCutWeightAt(x, z, rise, q.along, q.lateral) : 0;
    if (ew > 0) {
      const ec = r.earthCuts!;
      const foot = hw + r.shoulder + ec.foot;
      const face = Math.min(rise, ec.maxFace);
      const top = foot + face / ec.slope;
      const cut =
        q.height +
        face * smoothstep(foot, top, d) +
        (rise - face) * smoothstep(top, top + 3 + (rise - face) * 1.6, d);
      h += (cut - h) * ew * (1 - rw);
    }
    // A fill on the valley side: the verge held at road level to its rim, then a straight bank of tipped rock down to
    // the land (RoadDef.fills, the mirror of the rock cuts) instead of the gentle blend.
    // (judged by the land's drop at the bank's reach, 5 m past the verge: the natural slope carried out from here)
    const reach = hw + r.shoulder + 5;
    const fw = this.fillWeightAt(
      x,
      z,
      ((q.height - base) * reach) / Math.max(d, hw + r.shoulder),
      q.along,
    );
    if (fw > 0) {
      const f = r.fills!;
      const rim = hw + r.shoulder + (f.rim ?? 0.3);
      const fill = Math.max(base, q.height - Math.max(0, d - rim) * f.slope);
      h += (fill - h) * fw;
    }
    // The verge's own relief (`RoadDef.verge`): how much of it here, and the ditch silted / dug along the road.
    const vg = r.verge;
    const vergeK =
      vg && q.along >= (vg.from ?? -Infinity) && q.along <= (vg.to ?? Infinity)
        ? (vg.amount ?? 1) *
          (1 - fw) *
          (1 - Math.max(rw, ew)) *
          this.vergeBridgeFade(q.along)
        : 0;
    const side = q.lateral >= 0 ? 1 : -1;
    const curv = vergeK > 0 ? this.road.samples[q.index].curvature : 0;
    // Side roads cross the ditch on a culvert: fill it in at their mouth (the verge's relief too).
    let mouthK = -1;
    const mouth = () => {
      if (mouthK < 0) {
        mouthK = 1;
        if (this.paths) {
          const pq = this.paths.query(x, z, this.pq, undefined, this.onGround);
          if (pq.found)
            mouthK = smoothstep(
              0,
              2.5,
              Math.max(0, pq.distance - pq.halfWidth),
            );
        }
      }
      return mouthK;
    };
    // Ditch just outside the verge, fading where the embankment is tall (no ditch on fills).
    const ditchCentre = hw + r.shoulder + 0.7;
    const x01 = (d - ditchCentre) / 1.1;
    if (x01 > -1 && x01 < 1) {
      const bell = (1 - x01 * x01) ** 2;
      let ditch =
        r.ditch *
        bell *
        (1 - fw) *
        Math.max(0, 1 - Math.max(0, base - q.height) / 3);
      // (silted up in stretches, dug out deeper in others; filled in on the inside of a tight bend, worn by wheels)
      if (vergeK > 0 && ditch > 0.002) {
        const vary = vg!.ditchVary ?? 0.5;
        ditch *= Math.max(
          0,
          1 +
            vergeK *
              (vary * this.vergeNoise.noise2(q.along / 34, side * 3.7) -
                (curv * side > 0 ? 0.7 * tightBend(curv) : 0)),
        );
      }
      if (ditch > 0.002) ditch *= mouth();
      // So does a graded lot's entrance (a pad reaching the verge): no trough between the road and the lot.
      if (ditch > 0.002 && this.pads && this.pads.apply(x, z, -1e4) !== -1e4)
        ditch = 0;
      h -= ditch;
    }
    if (vergeK > 0) {
      const u = d - hw - r.shoulder;
      const W = vg!.width ?? 3.2;
      const win = smoothstep(0.15, 0.55, u) * (1 - smoothstep(W - 0.6, W, u));
      if (win > 0) {
        // (built-up frontages: hummocks only, at half height - yards, gates, kerbs)
        const flat = this.vergeFlatAt(x, z, vg!.flat);
        const v = vergeShape(
          this.vergeNoise,
          q.along,
          u,
          side,
          curv,
          FIELD_VERGE,
          flat ? 0 : 1,
        );
        h += vergeK * win * (flat ? 0.5 : 1) * v * mouth();
      }
    }
    // Under an edge kerb or a lined ditch at the road edge (BarrierRule kinds 'edge' / 'gutter') the verge stays level
    // with the road edge to past its outer edge, so no bank or embankment blend rises over the strip (the coarse
    // terrain mesh would cut through anything sunk below it); the land picks up again just beyond it.
    const verge = this.edgeVergeAt(q.along, q.lateral);
    if (verge)
      h =
        q.height +
        (h - q.height) *
          smoothstep(hw + verge.outer + 0.1, hw + verge.outer + 0.4, d);
    return h;
  }

  private meadowZones?: Uint8Array;
  /**
   * The relief of open fields and meadows (m, `TerrainDef.fieldRelief`): sized for the 1 m land grid that the drawn land
   * and the physics share. Swells ~9 m across (about +-5 cm) on both; field parcels: the plough's lands (ridges ~14 m
   * apart along the strips, 5 cm), a raised balk (+10 cm) along the parcel edges; meadows: tussocky hummocks 1.5 - 3 m
   * across (about +-6 cm). 0 on pads and flat areas and within 4 m of a channel's banks (ditch beds, the reed water).
   */
  private fieldReliefAt(x: number, z: number): number {
    const fr = this.map.terrain.fieldRelief!;
    const lc = this.landcover;
    if (!lc) return 0;
    const zone = lc.zoneAt(x, z);
    if (zone < 0) return 0;
    const field = !!this.fieldZones?.[zone] && !!this.map.landcover?.fields;
    this.meadowZones ??= lc.zoneMask(fr.meadowCovers ?? ['grass']);
    const meadow = !field && !!this.meadowZones[zone];
    if (!field && !meadow) return 0;
    const k = field ? (fr.crop ?? 1) : (fr.meadow ?? 1);
    if (k <= 0) return 0;
    for (const f of this.map.terrain.flatAreas)
      if (Math.hypot(x - f.x, z - f.z) < f.radius + f.blend) return 0;
    if (this.pads && this.pads.apply(x, z, -1e4) !== -1e4) return 0;
    let hold = 1;
    if (this.channels) {
      const cq = this.channels.query(x, z, this.pq);
      if (cq.found)
        hold = smoothstep(
          0,
          4,
          cq.distance - cq.halfWidth - this.bankOf(cq.path),
        );
      if (hold <= 0) return 0;
    }
    const nz = this.vergeNoise;
    // (gentle swells a few metres across, both kinds)
    let v = 0.14 * nz.fbm(x / 9 + 41.3, z / 9 - 17.9, 2);
    if (field) {
      const f = this.map.landcover!.fields!;
      const across = -x * Math.sin(f.angle) + z * Math.cos(f.angle);
      const along = x * Math.cos(f.angle) + z * Math.sin(f.angle);
      // the plough's lands: low ridges along the strips, their spacing wandering
      v +=
        0.05 *
        Math.sin(
          (across / 14) * Math.PI * 2 + 1.7 * nz.noise2(along / 60, 3.1),
        );
      // the balk between parcels: a weedy raised strip the plough leaves
      const { entry, edge } = this.parcelAt(x, z);
      v += 0.1 * Math.max(0, 1 - (edge / 1.3) ** 2) ** 2;
      // ploughed land: the passes' ridges and open furrows, heaved clods between
      if (f.ploughed?.includes(entry))
        v +=
          smoothstep(1, 3, edge) *
          (0.06 *
            Math.sin(
              (across / 3.3) * Math.PI * 2 + 2.2 * nz.noise2(along / 14, 8.7),
            ) +
            0.16 * nz.fbm(x / 2.9 + 11.7, z / 2.9 + 5.3, 2));
    } else {
      // tussocks and hummocks, 1.5 - 3 m across
      v += 0.18 * nz.fbm(x / 2.3 - 7.7, z / 2.3 + 3.3, 2);
    }
    return k * hold * v;
  }

  /** The verge's relief fades out over 12 m from a stage-road bridge's ends (its abutments, the banks below). */
  private vergeBridgeFade(along: number): number {
    let k = 1;
    for (const sp of this.road.bridges)
      k = Math.min(
        k,
        smoothstep(4, 16, Math.max(sp.from - along, along - sp.to, 0)),
      );
    return k;
  }

  /** On a built-up cover (`RoadDef.verge.flat`): the verge keeps hummocks only. */
  private vergeFlatAt(x: number, z: number, covers?: string[]): boolean {
    if (!covers?.length || !this.landcover) return false;
    this.vergeFlat ??= this.landcover.zoneMask(covers);
    const zone = this.landcover.zoneAt(x, z);
    return zone >= 0 && !!this.vergeFlat[zone];
  }

  private edgeVerges?: {
    from: number;
    to: number;
    side: number;
    outer: number;
  }[];
  /**
   * The edge kerb / road-edge gutter at `along` on `side` (+1 left): its outer edge (m past the road edge). Undefined
   * where none; a gutter further out than 1 m is a ditch lining, not part of the verge.
   */
  edgeVergeAt(along: number, side: number): { outer: number } | undefined {
    this.edgeVerges ??= (this.map.barriers ?? [])
      .filter((b) => b.kind === 'edge' || (b.kind === 'gutter' && b.offset < 1))
      .flatMap((b) =>
        (b.side === 'both' ? [1, -1] : [b.side === 'left' ? 1 : -1]).map(
          (sd) => ({
            from: b.from ?? -Infinity,
            to: b.to ?? Infinity,
            side: sd,
            outer: b.kind === 'gutter' ? b.offset + 0.38 : b.offset,
          }),
        ),
      );
    const sd = side >= 0 ? 1 : -1;
    let best: { outer: number } | undefined;
    for (const k of this.edgeVerges)
      if (k.side === sd && along >= k.from && along <= k.to)
        if (!best || k.outer > best.outer) best = k;
    return best;
  }

  /**
   * Height of the deck of a stage-road bridge at (x, z), NaN when the point is not on one.
   * (Physics and the road mesh use this over `height`, which is the ground beneath.)
   */
  deckHeightAt(x: number, z: number): number {
    if (!this.road.bridges.length) return NaN;
    const q = this.road.query(x, z, this.dq);
    if (!q.found || q.distance > q.halfWidth + 0.01) return NaN;
    if (!this.road.bridgeAt(q.along)) return NaN;
    const u = q.distance / q.halfWidth;
    return q.height + this.map.road.crown * (1 - u * u);
  }

  /** Top surface: the deck of a stage-road bridge where there is one, else the ground (`height`). */
  surfaceHeight(x: number, z: number): number {
    if (this.netField && !this.keptLand) {
      const g = this.netGround(x, z);
      const t = this.netField.top(x, z);
      return t && t.h > g ? t.h : g;
    }
    const d = this.deckHeightAt(x, z);
    return Number.isNaN(d) ? this.height(x, z) : d;
  }

  /** Surface normal of the stage-road deck at (x, z) (up when the neighbours are off the deck). */
  deckNormal(x: number, z: number, out: Vector3): Vector3 {
    const h = this.deckHeightAt(x, z);
    const f = (px: number, pz: number) => {
      const v = this.deckHeightAt(px, pz);
      return Number.isNaN(v) ? h : v;
    };
    return out
      .set(f(x - 1, z) - f(x + 1, z), 2, f(x, z - 1) - f(x, z + 1))
      .normalize();
  }

  /** The culverts under the stage road (MapDef.culverts), sized against the carved ground on first use. */
  get culverts(): CulvertSite[] {
    if (this.culvertSites) return this.culvertSites;
    if (!this.map.culverts) return (this.culvertSites = []);
    this.culvertSites = []; // no carving while planning
    const cq = this.culvertQ;
    this.culvertSites = planCulverts(this.map.culverts, {
      road: this.road,
      shoulder: this.map.road.shoulder,
      ground: (x, z) => this.heightUncapped(x, z),
      blocked: (x, z, r) =>
        (!!this.paths?.query(x, z, cq, undefined, this.roadOnGround).found &&
          cq.distance < cq.halfWidth + r) ||
        (!!this.channels?.query(x, z, cq).found &&
          cq.distance < cq.halfWidth + r + 2) ||
        (!!this.lakes?.query(x, z, this.lq) && this.lq.sd < r + 2) ||
        (!!this.pads && this.pads.apply(x, z, -1e4) !== -1e4) ||
        this.portals.inside(x, z) ||
        (!this.plazas.empty && this.plazas.inside(x, z)),
    });
    return this.culvertSites;
  }

  /** Within `margin` m of a culvert's walls or gully (scatter keeps off). */
  nearCulvert(x: number, z: number, margin: number): boolean {
    return !!this.map.culverts && nearCulvert(this.culverts, x, z, margin);
  }

  get lastRoad(): RoadQuery {
    return this.q;
  }

  private splatQ = newRoadQuery();
  /** (x, z) lies under the middle of a stage-road span, within its width + shoulder (`edge` = distance from the road's edge). */
  private underStageDeck(x: number, z: number, edge: number): boolean {
    if (!this.road.bridges.length || edge > this.map.road.shoulder + 2)
      return false;
    const q = this.road.query(x, z, this.splatQ);
    const sp = q.found ? this.road.bridgeAt(q.along) : undefined;
    return (
      !!sp &&
      q.along > sp.from + DECK_END_GRAVEL &&
      q.along < sp.to - DECK_END_GRAVEL
    );
  }

  /**
   * Splat weights [grass, dirt, rock, gravel] for a point, given the slope
   * (1 - normal.y) and the road distance / half width (Infinity if no road near).
   * `minPathHw`: dirt tracks / paths are painted at least this half-width (m) - coarse terrain LODs pass ~their
   * vertex step, or a 3 m track between two vertices 8 m apart breaks into dots; the 1 m physics grid passes 0.
   */
  splat(
    x: number,
    z: number,
    slope: number,
    roadDist: number,
    roadHw: number,
    out: Float32Array | number[],
    minPathHw = 0,
  ): void {
    const r = this.map.road;
    // Under a stage-road bridge the road is the deck above, not a gravel shoulder: the ground there is plain land.
    const near =
      roadDist < Infinity && !this.underStageDeck(x, z, roadDist - roadHw);
    let gravel = 0;
    if (near)
      gravel = r.cleanVerge
        ? // (the grass edge wanders a few decimetres along the road)
          1 -
          smoothstep(
            roadHw - 0.4,
            roadHw + 0.25,
            roadDist - 0.3 * this.detailNoise.noise2(x / 3.5, z / 3.5),
          )
        : 1 -
          smoothstep(
            roadHw + r.shoulder - 0.3,
            roadHw + r.shoulder + 1.6,
            roadDist,
          );
    for (const f of this.map.terrain.flatAreas) {
      if (f.surface === 'gravel' || f.surface === 'gravel_loose') {
        const d = Math.hypot(x - f.x, z - f.z);
        gravel = Math.max(
          gravel,
          1 - smoothstep(f.radius - 2, f.radius + 3, d),
        );
      }
    }
    if (this.pads) gravel = Math.max(gravel, this.pads.gravel(x, z));
    const [rockLo, rockHi] = this.map.terrain.rockSlope ?? [0.22, 0.38];
    const rock = smoothstep(rockLo, rockHi, slope);
    const n = this.detailNoise.fbm(x / 45, z / 45, 3);
    if (this.landcover && this.coverSplat(x, z, out)) {
      if (this.buildingDistance) this.yardSplat(x, z, n, out);
      this.realSplat(
        x,
        z,
        n,
        rock,
        gravel,
        near ? roadDist - roadHw : Infinity,
        out,
        minPathHw,
      );
      this.paintTalus(x, z, slope, gravel, out, minPathHw <= TALUS_FINE);
      this.paintGore(x, z, out);
      this.paintLawns(x, z, out);
      if (near) this.paintScree(x, z, roadDist - roadHw, out);
      if (near) this.paintFill(x, z, roadDist - roadHw, out);
      if (near) this.paintEarthCut(x, z, roadDist - roadHw, out);
      if (near) this.paintLitter(x, z, roadDist - roadHw, gravel, out);
      if (near) this.paintSoftVerge(x, z, roadDist - roadHw, out);
      if (near) this.paintGravelVerge(x, z, roadDist - roadHw, out);
      this.markPloughed(x, z, out);
      this.paintTilled(x, z, out);
      return;
    }
    let dirt = smoothstep(0.15, 0.55, n) * 0.85;
    // Worn, muddy strip next to the road.
    if (near)
      dirt = Math.max(
        dirt,
        (1 - smoothstep(roadHw + r.shoulder, roadHw + 6, roadDist)) * 0.7,
      );
    const rest = 1 - gravel;
    const rk = rock * rest;
    const dr = dirt * (rest - rk);
    out[SPLAT_GRAVEL] = gravel;
    out[SPLAT_ROCK] = rk;
    out[SPLAT_DIRT] = dr;
    out[SPLAT_GRASS] = Math.max(0, 1 - gravel - rk - dr);
    this.paintTalus(x, z, slope, gravel, out, minPathHw <= TALUS_FINE);
    this.paintLawns(x, z, out);
    if (near) this.paintScree(x, z, roadDist - roadHw, out);
    if (near) this.paintFill(x, z, roadDist - roadHw, out);
    if (near) this.paintEarthCut(x, z, roadDist - roadHw, out);
    if (near) this.paintLitter(x, z, roadDist - roadHw, gravel, out);
    if (near) this.paintSoftVerge(x, z, roadDist - roadHw, out);
    if (near) this.paintGravelVerge(x, z, roadDist - roadHw, out);
  }

  private fan = 0;
  /** Tile and offset of the last `gradNode`. */
  private nTile: Float32Array = new Float32Array(3);
  private nAt = 0;
  /** The natural land's gradient at a lattice node (cached: the land never changes): its tile in nTile, offset nAt. */
  private gradNode(ix: number, iz: number): void {
    const tx = Math.floor(ix / TALUS_TILE);
    const tz = Math.floor(iz / TALUS_TILE);
    const key = (tx + 32768) * 65536 + (tz + 32768);
    if (key !== this.gradKey) {
      let tile = this.gradTiles.get(key);
      if (tile) {
        this.gradTiles.delete(key);
      } else {
        if (this.gradTiles.size >= TALUS_TILES)
          this.gradTiles.delete(this.gradTiles.keys().next().value!);
        tile = new Float32Array(TALUS_TILE * TALUS_TILE * 3).fill(NaN);
      }
      this.gradTiles.set(key, tile);
      this.gradKey = key;
      this.gradTile = tile;
    }
    const tile = this.gradTile!;
    const i =
      ((iz - tz * TALUS_TILE) * TALUS_TILE + (ix - tx * TALUS_TILE)) * 3;
    if (Number.isNaN(tile[i])) {
      const x = ix * TALUS_CELL;
      const z = iz * TALUS_CELL;
      const e = 1.5;
      const h = this.landHeight(x, z);
      tile[i] = (this.landHeight(x + e, z) - h) / e;
      tile[i + 1] = (this.landHeight(x, z + e) - h) / e;
    }
    this.nTile = tile;
    this.nAt = i;
  }

  /**
   * Slope (1 - normal.y) of the natural land at (x, z), bilinear on the gradient lattice; with `fan`, also the scree
   * fan weight (steep ground up to `reach` m uphill) in `fan`.
   */
  private landSlope(x: number, z: number, fan = false): number {
    const fx = x / TALUS_CELL;
    const fz = z / TALUS_CELL;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    let gx = 0;
    let gz = 0;
    let fw = 0;
    for (let k = 0; k < 4; k++) {
      const dx = k & 1;
      const dz = k >> 1;
      this.gradNode(ix + dx, iz + dz);
      const tile = this.nTile;
      const i = this.nAt;
      const w = (dx ? tx : 1 - tx) * (dz ? tz : 1 - tz);
      gx += tile[i] * w;
      gz += tile[i + 1] * w;
      if (fan) {
        if (Number.isNaN(tile[i + 2]))
          tile[i + 2] = this.fanAt(ix + dx, iz + dz, tile[i], tile[i + 1]);
        fw += tile[i + 2] * w;
      }
    }
    this.fan = fw;
    return 1 - 1 / Math.sqrt(1 + gx * gx + gz * gz);
  }

  /** Scree fan weight at a lattice node: the steepest land up to `reach` m uphill, weaker the further up it is. */
  private fanAt(ix: number, iz: number, gx: number, gz: number): number {
    const t = this.map.terrain.talus!;
    const g = Math.hypot(gx, gz);
    if (g < 1e-4) return 0;
    const [lo, hi] = t.slope;
    const reach = t.reach ?? 10;
    const x = ix * TALUS_CELL;
    const z = iz * TALUS_CELL;
    let fan = 0;
    for (const f of TALUS_FAN) {
      const su = this.landSlope(
        x + (gx / g) * reach * f,
        z + (gz / g) * reach * f,
      );
      fan = Math.max(fan, smoothstep(lo, hi, su) * (1.15 - 0.4 * f));
    }
    return Math.min(1, fan);
  }

  /**
   * Bare ground on steep natural slopes and the scree fanned out below them (`terrain.talus`): the face itself goes
   * to rock and stony soil, the ground up to `reach` m below a steep stretch to rock chips and grit, both broken up by
   * noise. Off on the road's gravel. Not `fine` (a coarse far tile): the face from the tile's own slope, no fan.
   */
  private paintTalus(
    x: number,
    z: number,
    slope: number,
    gravel: number,
    out: Float32Array | number[],
    fine: boolean,
  ): void {
    const t = this.map.terrain.talus;
    if (!t || gravel > 0.5) return;
    const [lo, hi] = t.slope;
    const s0 = fine ? this.landSlope(x, z, true) : 0;
    const face = smoothstep(lo, hi, Math.max(slope, s0));
    const fan = fine ? this.fan : 0;
    // Both weights carry at most 0.65 x 1: nothing to paint on gentle ground (most of it).
    if (face < 0.015 && fan < 0.015) return;
    // Under a closed canopy the floor keeps most of its litter and soil: only stones show through.
    const shut = 1 - 0.65 * (this.landcover?.canopy?.cover.at(x, z) ?? 0);
    const n = 0.65 + 0.35 * this.detailNoise.noise2(x / 6, z / 6);
    const wFace = face * n * 0.65 * shut;
    const wFan = fan * (1 - face) * n * 0.55 * shut;
    if (wFace <= 0.01 && wFan <= 0.01) return;
    for (let i = 0; i < 4; i++) {
      out[i] += (TALUS_FACE[i] - out[i]) * wFace;
      out[i] += (TALUS_SCREE[i] - out[i]) * wFan;
    }
  }

  /** Stony earth on the face of a fill bank (RoadDef.fills), `edge` m beyond the road edge: tipped spoil, thin grass. */
  private paintFill(
    x: number,
    z: number,
    edge: number,
    out: Float32Array | number[],
  ): void {
    const f = this.map.road.fills;
    if (!f) return;
    const sh = this.map.road.shoulder;
    if (edge < sh || edge > sh + 10) return;
    const q = this.road.query(x, z, this.sq);
    if (!q.found) return;
    const hw = q.halfWidth;
    const d = edge + hw;
    const drop =
      ((q.height - this.naturalHeight(x, z)) * (hw + sh + 5)) /
      Math.max(d, hw + sh);
    const rim = sh + (f.rim ?? 0.3);
    const toe = rim + Math.max(1, drop / f.slope);
    const w =
      this.fillWeightAt(x, z, drop, q.along) *
      smoothstep(rim, rim + 0.6, edge) *
      (1 - smoothstep(toe, toe + 2, edge)) *
      (0.75 + 0.25 * this.detailNoise.noise2(x / 3, z / 3));
    if (w <= 0) return;
    const earth = [0.2, 0.5, 0.25, 0.05];
    for (let i = 0; i < 4; i++) out[i] += (earth[i] - out[i]) * w;
  }

  /**
   * Bare earth, leaf litter and grit on the face of an earth cut (RoadDef.earthCuts), `edge` m beyond the road edge: the
   * dug face, thin grass only at its top; stones at its foot.
   */
  private paintEarthCut(
    x: number,
    z: number,
    edge: number,
    out: Float32Array | number[],
  ): void {
    const ec = this.map.road.earthCuts;
    if (!ec) return;
    const sh = this.map.road.shoulder;
    if (edge < sh || edge > sh + ec.foot + ec.maxFace / ec.slope + 2) return;
    const q = this.road.query(x, z, this.sq);
    if (!q.found) return;
    const rise = this.naturalHeight(x, z) - q.height;
    const face = Math.min(Math.max(rise, 0), ec.maxFace);
    const top = sh + ec.foot + face / ec.slope;
    const n = this.detailNoise.noise2(x / 2.5, z / 2.5);
    const w =
      this.earthCutWeightAt(x, z, rise, q.along, q.lateral) *
      (1 - this.rockCutWeightAt(x, z, rise, q.along, q.lateral)) *
      smoothstep(sh + 0.2, sh + ec.foot, edge) *
      (1 - smoothstep(top - 0.3, top + 1.2, edge)) *
      (0.7 + 0.3 * n);
    if (w <= 0) return;
    // [grass, dirt, rock, gravel]: litter and earth on the face, stones and grit where it meets the verge; a covered
    // face is mostly grass (scrub: litter and thin grass between the stems)
    const foot = 1 - smoothstep(sh + ec.foot, sh + ec.foot + 0.8, edge);
    const cover = this.earthCover(q.along, q.lateral);
    const earth =
      cover === 'grass'
        ? [0.8, 0.14, 0.04 + 0.04 * foot, 0.02 + 0.04 * foot]
        : cover === 'scrub'
          ? [
              0.42 + 0.2 * n,
              0.46 - 0.2 * n,
              0.08 + 0.06 * foot,
              0.04 + 0.08 * foot,
            ]
          : [0.12, 0.72, 0.12 + 0.1 * foot, 0.04 + 0.1 * foot];
    for (let i = 0; i < 4; i++) out[i] += (earth[i] - out[i]) * w;
  }

  /**
   * Leaf litter and soil swept to the road's edge under trees (RoadDef.litter), `edge` m beyond the road edge: a band
   * from the asphalt to ~1.5 m past the verge, as strong as the canopy over it; none on gravel (pads, lay-bys).
   */
  private paintLitter(
    x: number,
    z: number,
    edge: number,
    gravel: number,
    out: Float32Array | number[],
  ): void {
    const k = this.map.road.litter;
    if (!k || edge < 0 || gravel > 0.4) return;
    const sh = this.map.road.shoulder;
    const n = this.detailNoise.noise2(x / 1.7, z / 1.7);
    const outer = sh + 1.2 + 0.5 * n;
    if (edge > outer + 0.6) return;
    const canopy = this.landcover?.canopy?.cover.at(x, z) ?? 0;
    const w =
      k *
      smoothstep(0.1, 0.6, canopy) *
      smoothstep(0.05, 0.35, edge) *
      (1 - smoothstep(outer - 0.6, outer + 0.6, edge)) *
      (0.75 + 0.25 * n) *
      (1 - gravel);
    if (w <= 0.01) return;
    const litter = [0.08, 0.86, 0.04, 0.02];
    for (let i = 0; i < 4; i++) out[i] += (litter[i] - out[i]) * w;
  }

  /** A grass or leaf-litter verge instead of the gravel one (RoadDef.softVerges), `edge` m beyond the road edge. */
  private paintSoftVerge(
    x: number,
    z: number,
    edge: number,
    out: Float32Array | number[],
  ): void {
    const sv = this.map.road.softVerges;
    if (!sv || edge < 0 || edge > 3) return;
    const q = this.road.query(x, z, this.sq);
    if (!q.found) return;
    const side = q.lateral > 0 ? 1 : -1;
    const st = sv.find(
      (v) =>
        q.along >= v.from &&
        q.along <= v.to &&
        (v.side === undefined || v.side === side),
    );
    if (!st) return;
    const n = this.detailNoise.noise2(x / 1.3 + 31, z / 1.3 - 17);
    const w =
      (1 - smoothstep(1.6 + 0.5 * n, 2.8, edge)) *
      Math.min(1, (q.along - st.from) / 4, (st.to - q.along) / 4);
    if (w <= 0.01) return;
    const cover =
      st.cover === 'grass'
        ? // (thin dry grass and moss over earth: not a lawn)
          [0.42 + 0.2 * n, 0.52 - 0.2 * n, 0.03, 0.03]
        : [0.1 + 0.08 * n, 0.84 - 0.08 * n, 0.04, 0.02];
    for (let i = 0; i < 4; i++) out[i] += (cover[i] - out[i]) * w;
  }

  /**
   * A road-network map's gore islands (NetField.goreIsland, between a ramp and its road): worn land, not a lawn (the
   * parkway's aerials) - a band of bare earth and grit 1 to 3 m wide along the pavement edges, inside it thin dry grass
   * with bare sandy patches.
   */
  private paintGore(x: number, z: number, out: Float32Array | number[]): void {
    // (not on a kept v1 ground: its surfaces are v1's, and this one is driven on)
    if (!this.netField || this.keptLand) return;
    const e = this.netField.goreIsland(x, z);
    if (e < 0) return;
    const wob = this.detailNoise.fbm(x / 9 + 7, z / 9 - 3, 2);
    const grain = this.detailNoise.noise2(x / 1.3 + 31, z / 1.3 - 17);
    const band = 1 - smoothstep(0.8 + 1.6 * wob, 1.8 + 1.6 * wob, e);
    // (aerials: worn at the pavement edges, grassy in the middle; fewer bare sandy patches than the first pass)
    const bare = smoothstep(
      0.5,
      0.7,
      this.detailNoise.fbm(x / 6 - 13, z / 6 + 29, 3),
    );
    const g = (0.68 + 0.12 * grain) * (1 - bare) + 0.18 * bare;
    const cover = [
      g * (1 - band) + 0.06 * band,
      (1 - g - 0.04) * (1 - band) + 0.74 * band,
      0.03,
      0.01 * (1 - band) + 0.17 * band,
    ];
    const w = 0.9;
    for (let i = 0; i < 4; i++) out[i] += (cover[i] - out[i]) * w;
  }

  /** A wider gravel verge on a stretch of the road (RoadDef.gravelVerges), `edge` m beyond the road edge. */
  private paintGravelVerge(
    x: number,
    z: number,
    edge: number,
    out: Float32Array | number[],
  ): void {
    const gv = this.map.road.gravelVerges;
    if (!gv || edge < 0 || edge > 4) return;
    const q = this.road.query(x, z, this.sq);
    if (!q.found) return;
    const side = q.lateral > 0 ? 1 : -1;
    let w = 0;
    for (const g of gv) {
      if (g.side !== side || q.along < g.from - 3 || q.along > g.to + 3)
        continue;
      const ends =
        smoothstep(g.from - 3, g.from + 3, q.along) *
        (1 - smoothstep(g.to - 3, g.to + 3, q.along));
      const n = 0.3 * this.detailNoise.noise2(x / 2, z / 2);
      w = Math.max(
        w,
        ends * (1 - smoothstep(g.width - 0.4 + n, g.width + 0.4 + n, edge)),
      );
    }
    if (w <= 0) return;
    const grit = [0, 0.06, 0.04, 0.9];
    for (let i = 0; i < 4; i++) out[i] += (grit[i] - out[i]) * w;
  }

  /** Scree (rock chips and grit) along the foot of a rock cut (RoadDef.rockCuts), `edge` m beyond the road edge. */
  private paintScree(
    x: number,
    z: number,
    edge: number,
    out: Float32Array | number[],
  ): void {
    const rc = this.map.road.rockCuts;
    if (!rc) return;
    const sh = this.map.road.shoulder;
    const far = Math.max(
      rc.foot,
      ...(rc.stretches ?? []).map(({ foot = 0 }) =>
        typeof foot === 'number' ? foot : Math.max(...foot.map((p) => p[1])),
      ),
    );
    if (edge < sh || edge > sh + far + 2.5) return;
    const q = this.road.query(x, z, this.sq);
    if (!q.found) return;
    // (a retaining wall's foot is the grass verge)
    if (this.rockCutWall(q.along, q.lateral)) return;
    const foot = this.rockCutFoot(0, q.along, q.lateral) - sh;
    const w =
      this.rockCutWeightAt(
        x,
        z,
        this.naturalHeight(x, z) - q.height,
        q.along,
        q.lateral,
      ) *
      smoothstep(sh + foot - rc.foot, sh + foot - rc.foot + 0.8, edge) *
      (1 - smoothstep(sh + foot + 0.5, sh + foot + 2.5, edge));
    if (w <= 0) return;
    const scree = [0.05, 0.15, 0.5, 0.3];
    for (let i = 0; i < 4; i++) out[i] += (scree[i] - out[i]) * w;
  }

  /**
   * The dead matted grass beside the road (`RoadDef.verge.straw`), 0..1 at a point `roadDist` m from the stage road's
   * line: a channel of its own for the ground shader, so the splat and the wheels are untouched.
   */
  strawAt(x: number, z: number, roadDist: number, roadHw: number): number {
    const vg = this.map.road.verge;
    const edge = roadDist - roadHw;
    if (!vg?.straw || !(edge > 0.1 && edge < vg.straw + 1.6)) return 0;
    if (mapSeason(this.map.environment) === 'spring') return 0;
    if (this.vergeFlatAt(x, z, vg.flat)) return 0;
    if (this.underStageDeck(x, z, edge)) return 0;
    if (this.pads && this.pads.gravel(x, z) > 0.1) return 0;
    const pq = this.paths?.query(x, z, this.pq, undefined, this.onGround);
    // (the mouth of a side road or a track stays its own surface)
    if (pq?.found && pq.distance < pq.halfWidth + 0.4) return 0;
    const q = this.road.query(x, z, this.sq);
    if (!q.found) return 0;
    // (4 m in from either end of the verge; `to` is open ended)
    const ends = Math.max(
      0,
      Math.min(
        1,
        Math.min(q.along - (vg.from ?? -4), (vg.to ?? Infinity) - q.along) / 4,
      ),
    );
    // (ragged on both sides: a thin line of grit at the asphalt, thinning into the soil under the stand)
    const n = this.detailNoise.noise2(x / 2.2 + 57, z / 2.2 - 23);
    return (
      ends *
      smoothstep(0.15, 0.6, edge + 0.18 * n) *
      (1 - smoothstep(vg.straw - 0.6, vg.straw + 0.9, edge + 0.6 * n))
    );
  }

  /**
   * 0..1: a patch of broken stone (`terrain.rubble`, the terrain material's rubble scan) at (x, z), `roadDist` m from the
   * stage road's centre (half width `roadHw`): the chips fallen off a cut bank, lying on its foot and the lowest
   * metre of its face, in patches of 2 - 6 m (the shader rags their edges). Not on the road's gravel.
   */
  rubbleAt(x: number, z: number, roadDist: number, roadHw: number): number {
    const rb = this.map.terrain.rubble;
    if (!rb || !(roadDist < Infinity)) return 0;
    const edge = roadDist - roadHw;
    if (edge < 0.2 || edge > 5) return 0;
    const q = this.road.query(x, z, this.sq);
    if (!q.found) return 0;
    let foot: number;
    if (rb.at === 'rockCuts') {
      // (as the scree splat: the band below the face, `rockCuts.foot`; a retaining wall's foot is the grass verge)
      const rc = this.map.road.rockCuts;
      if (!rc || this.rockCutWall(q.along, q.lateral)) return 0;
      const sh = this.map.road.shoulder;
      if (edge > sh + rc.foot + 2.5) return 0;
      foot =
        this.rockCutWeightAt(
          x,
          z,
          this.naturalHeight(x, z) - q.height,
          q.along,
          q.lateral,
        ) *
        smoothstep(sh - 0.2, sh + 0.5, edge) *
        (1 - smoothstep(sh + rc.foot + 0.6, sh + rc.foot + 2.5, edge));
    } else {
      // The land beside the road: low here, rising steeply right behind (the toe) and on to a real bank further out.
      const p = this.road.at(q.along);
      const sd = q.lateral >= 0 ? 1 : -1;
      const ox = p.tz * sd;
      const oz = -p.tx * sd;
      const h0 = this.naturalHeight(x, z) - p.y;
      if (h0 > 1.6) return 0;
      const h2 = this.naturalHeight(x + ox * 2, z + oz * 2) - p.y;
      const h4 = this.naturalHeight(x + ox * 4, z + oz * 4) - p.y;
      const minRise = rb.minRise ?? 1.2;
      foot =
        smoothstep(0.9, 1.5, h2 - h0) *
        smoothstep(minRise, minRise + 0.8, Math.max(h2, h4)) *
        (1 - smoothstep(0.5, 1.3, h0));
    }
    if (foot <= 0.01) return 0;
    // Patches: two scales of noise, `cover` of the foot over the threshold.
    const n =
      0.65 * this.detailNoise.noise2(x / 4.2 + 13.1, z / 4.2 - 7.7) +
      0.35 * this.detailNoise.noise2(x / 1.7 - 3.3, z / 1.7 + 21.9);
    const t = 0.7 - 1.4 * rb.cover;
    return foot * smoothstep(t - 0.2, t + 0.25, n);
  }

  /** `MapDef.terrain.lawns` with their bounds and moisture. */
  private lawnPolys?: {
    pts: Float64Array;
    wet: number;
    holes: Float64Array[];
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  }[];

  /**
   * Pure grass inside a lawn polygon, feathered a metre outside it; a rough lawn (`wet` < 1) is broken by patches of dry,
   * bare earth (up to half its ground where it is driest).
   */
  private paintLawns(x: number, z: number, out: Float32Array | number[]): void {
    const polys = (this.lawnPolys ??= (this.map.terrain.lawns ?? []).map(
      (lawn) => {
        const pts = Float64Array.from(Array.isArray(lawn) ? lawn : lawn.pts);
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (let i = 0; i < pts.length; i += 2) {
          minX = Math.min(minX, pts[i]);
          maxX = Math.max(maxX, pts[i]);
          minZ = Math.min(minZ, pts[i + 1]);
          maxZ = Math.max(maxZ, pts[i + 1]);
        }
        const wet = Array.isArray(lawn) ? 1 : lawn.wet;
        const holes = (Array.isArray(lawn) ? [] : (lawn.holes ?? [])).map((h) =>
          Float64Array.from(h),
        );
        return { pts, wet, holes, minX, maxX, minZ, maxZ };
      },
    ));
    let w = 0;
    let wet = 1;
    for (const p of polys) {
      if (x < p.minX - 1 || x > p.maxX + 1 || z < p.minZ - 1 || z > p.maxZ + 1)
        continue;
      let pw = 1 - smoothstep(0, 1, polygonDistance(p.pts, x, z));
      for (const h of p.holes)
        pw = Math.min(pw, smoothstep(0, 1, polygonDistance(h, x, z)));
      if (pw > w) {
        w = pw;
        wet = p.wet;
      }
    }
    if (w <= 0) return;
    let dirt = 0;
    if (wet < 1) {
      const n =
        this.detailNoise.noise2(x / 3.1 - 41, z / 3.1 + 17) * 0.7 +
        this.detailNoise.noise2(x / 0.9 + 5, z / 0.9 - 9) * 0.3;
      dirt = (1 - wet) * smoothstep(0.05, 0.45, n);
    }
    for (let i = 0; i < 4; i++)
      out[i] =
        out[i] * (1 - w) +
        (i === SPLAT_GRASS ? w * (1 - dirt) : i === SPLAT_DIRT ? w * dirt : 0);
  }

  /**
   * Distance to the nearest building footprint (World sets it on maps with `terrain.lotYards`): the built-up cover is read
   * lot by lot (yardSplat).
   */
  buildingDistance?: (x: number, z: number) => number;

  /**
   * Built-up land cover (paved + grass mix) lot by lot: paved within ~2 m of a building (walks, patios), green yards
   * 2-12 m out (a few paved over: driveways, parking, by noise), the cover's own mix beyond. `n` = detail noise.
   */
  private yardSplat(
    x: number,
    z: number,
    n: number,
    out: Float32Array | number[],
  ): void {
    const paved = out[SPLAT_ROCK] + out[SPLAT_GRAVEL];
    if (paved < 0.25) return;
    const d = this.buildingDistance!(x, z);
    if (d === Infinity) return;
    const ring = 1 - smoothstep(0.6, 2.2, d);
    // yards: green, a share of them paved over (lot by lot: noise at the scale of a lot)
    const lot = this.detailNoise.fbm(x / 14 + 31, z / 14 - 17, 2);
    const yard =
      smoothstep(1.6, 4, d) *
      (1 - smoothstep(9, 15, d)) *
      (lot > 0.62 ? 0.2 : 1);
    const g = out[SPLAT_GRASS];
    const dirt = out[SPLAT_DIRT];
    // greener: the paved share and half the dirt move to grass
    const f = yard * (0.7 + 0.3 * n);
    const r = out[SPLAT_ROCK] * (1 - f);
    const v = out[SPLAT_GRAVEL] * (1 - f);
    const dr = dirt * (1 - f * 0.5);
    let gr = g + (paved - r - v) + (dirt - dr);
    // paved: grass and dirt round the walls become pavement (the grey of the gravel / rock layers)
    const p2 = ring * 0.8;
    const toPave = (gr + dr) * p2;
    gr *= 1 - p2;
    out[SPLAT_GRASS] = gr;
    out[SPLAT_DIRT] = dr * (1 - p2);
    out[SPLAT_ROCK] = r + toPave * 0.6;
    out[SPLAT_GRAVEL] = v + toPave * 0.4;
  }

  /** Land cover base weights (already in `out`) + road / path / channel paint + slope rock. */
  private realSplat(
    x: number,
    z: number,
    n: number,
    rock: number,
    gravel: number,
    roadEdge: number,
    out: Float32Array | number[],
    minPathHw = 0,
  ): void {
    const nv = n * 0.18;
    // Ripe crop = weight the cover left unused; it shares what is left for grass below.
    const g0 = out[SPLAT_GRASS];
    const crop = Math.max(
      0,
      1 - g0 - out[SPLAT_DIRT] - out[SPLAT_ROCK] - out[SPLAT_GRAVEL],
    );
    const grassShare = crop > 1e-3 ? g0 / (g0 + crop) : 1;
    let d = Math.max(0, out[SPLAT_DIRT] + nv);
    let rk = Math.max(out[SPLAT_ROCK], rock);
    let gv = Math.max(out[SPLAT_GRAVEL], gravel);
    const sh = this.map.road.shoulder;
    if (roadEdge < Infinity && !this.map.road.cleanVerge)
      d = Math.max(d, (1 - smoothstep(sh, sh + 4, roadEdge)) * 0.55);
    if (this.paths) {
      const pq = this.paths.query(x, z, this.pq, undefined, this.onGround);
      if (pq.found) {
        const e = pq.distance - pq.halfWidth;
        // Tarmac and railway ballast: gravel beside them (the track bed strip covers the bed itself).
        if (
          this.paths.paths[pq.path].surface === 'tarmac' ||
          this.railFlag[pq.path]
        )
          gv = Math.max(gv, 1 - smoothstep(-0.5, 1.2, e));
        else
          d = Math.max(
            d,
            1 -
              smoothstep(
                -0.6,
                0.8,
                pq.distance - Math.max(pq.halfWidth, minPathHw),
              ),
          );
      }
    }
    // (the network's footpaths and hiking trails, `Template.footpath`: dirt on the land, as a map path's)
    if (this.trails) {
      const pq = this.trails.query(x, z, this.pq);
      if (pq.found)
        d = Math.max(
          d,
          1 -
            smoothstep(
              -0.6,
              0.8,
              pq.distance - Math.max(pq.halfWidth, minPathHw),
            ),
        );
    }
    let mown = 0;
    if (this.channels) {
      const pq = this.channels.query(x, z, this.pq);
      const dd = pq.found ? this.ditchDefs[pq.path] : undefined;
      if (dd) {
        // A field ditch: earth only down in its bed, grass and weeds on the banks (no rock on the steep sides, no
        // bare strip along the lip); on its `track` side a mown strip and a dirt track with two wheel ruts.
        const outer = dd.topWidth / 2;
        const bed = dd.bedWidth / 2;
        d = Math.max(d, (1 - smoothstep(bed, bed + 0.9, pq.distance)) * 0.85);
        rk *= smoothstep(outer + 1, outer + 6, pq.distance);
        if (dd.track) {
          const off = pq.distance - outer;
          const strip = dd.mown ?? 3;
          const tw = dd.trackWidth ?? 2.6;
          if (
            off > -0.5 &&
            off < strip + tw + 1 &&
            this.channels.sideOf(pq.path, pq.along, x, z) === dd.track
          ) {
            mown = 1 - smoothstep(strip + tw, strip + tw + 1, off);
            d *= 1 - mown;
            if (off > strip - 0.3) {
              const u = (off - strip) / tw;
              const rut = Math.min(Math.abs(u - 0.22), Math.abs(u - 0.78));
              const track =
                smoothstep(-0.05, 0.08, u) * (1 - smoothstep(0.92, 1.05, u));
              d = Math.max(
                d,
                track *
                  (0.5 + 0.45 * (1 - smoothstep(0.06, 0.14, rut))) *
                  (0.85 + 0.15 * this.detailNoise.noise2(x / 3, z / 3)),
              );
            }
          }
        }
      } else if (pq.found) {
        d = Math.max(
          d,
          1 - smoothstep(pq.halfWidth, pq.halfWidth + 3, pq.distance),
        );
        // A hill stream's bed (`terrain.streamBeds`): washed pebbles and stones down its middle, gravel bars on the
        // inside, the banks stay earth.
        const beds = this.map.terrain.streamBeds;
        if (beds && beds.includes(this.channels.paths[pq.path].kind)) {
          const bed =
            (1 -
              smoothstep(pq.halfWidth * 0.6, pq.halfWidth + 1.2, pq.distance)) *
            (0.7 + 0.3 * this.detailNoise.noise2(x / 4, z / 4));
          rk = Math.max(rk, 0.45 * bed);
          gv = Math.max(gv, 0.5 * bed);
        }
      }
    }
    // Muddy lake shore / bed.
    if (this.lakes?.query(x, z, this.lq))
      d = Math.max(d, 1 - smoothstep(0, 2.5, this.lq.sd));
    // Priority: gravel > rock > dirt > grass.
    gv = Math.min(1, gv);
    rk = Math.min(rk, 1 - gv);
    d = Math.min(d, 1 - gv - rk);
    out[SPLAT_GRAVEL] = gv;
    out[SPLAT_ROCK] = rk;
    out[SPLAT_DIRT] = d;
    // (the mown strip and track of a ditch: no crop standing on them)
    const share = grassShare + (1 - grassShare) * mown;
    out[SPLAT_GRASS] = Math.max(0, 1 - gv - rk - d) * share;
  }

  /**
   * Land cover base splat at a point: bilinear blend of the 4 nearest cells' class
   * weights; field cells use the procedural parcel patchwork. False outside the raster.
   */
  private coverSplat(
    x: number,
    z: number,
    out: Float32Array | number[],
  ): boolean {
    const lc = this.landcover!;
    const d = lc.def;
    const fx = (x - d.originX) / d.cell - 0.5;
    const fz = (z - d.originZ) / d.cell - 0.5;
    if (fx < -0.5 || fz < -0.5 || fx > d.cols - 0.5 || fz > d.rows - 0.5)
      return false;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    out[0] = out[1] = out[2] = out[3] = 0;
    let fieldW = 0;
    const tab = this.coverSplatTable!;
    for (let k = 0; k < 4; k++) {
      const ii = Math.min(d.cols - 1, Math.max(0, i + (k & 1)));
      const jj = Math.min(d.rows - 1, Math.max(0, j + (k >> 1)));
      const w = (k & 1 ? tx : 1 - tx) * (k >> 1 ? tz : 1 - tz);
      const zone = lc.zones[jj * d.cols + ii];
      if (this.fieldZones![zone]) fieldW += w;
      else for (let c = 0; c < 4; c++) out[c] += tab[zone * 4 + c] * w;
    }
    if (fieldW > 0) {
      const f = this.fieldSplat(x, z);
      for (let c = 0; c < 4; c++) out[c] += f[c] * fieldW;
    }
    return true;
  }

  private fieldTmp = [0, 0, 0, 0];
  private parcelTmp = { entry: 0, edge: 0 };
  /**
   * The field parcel at a point: its palette entry and the distance to its edge (m). Long field strips: bands across
   * the strips split into 1-3 strips each, strip lengths and ends staggered per strip.
   */
  private parcelAt(x: number, z: number): { entry: number; edge: number } {
    const f = this.map.landcover!.fields!;
    const ca = Math.cos(f.angle);
    const sa = Math.sin(f.angle);
    const seed = this.map.seed;
    const h01 = (a: number, b: number, c: number) =>
      (hash3(a, b, c, seed) % 10007) / 10007;
    // v along the strips, u across them (boundaries gently wavy, like real parcels).
    const v = x * ca + z * sa;
    const u = -x * sa + z * ca + this.detailNoise.noise2(v / 420, 0.5) * 18;
    // Bands of max width, each split into 1-3 strips -> irregular widths.
    const band = f.width[1] * 1.6;
    const col = Math.floor(u / band);
    const k = 1 + Math.floor(h01(col, 1, 3) * 3);
    const fb = (u / band - col) * k;
    const sub = Math.floor(fb);
    const fu = fb - sub;
    const w = band / k;
    // Strip length varies per strip; ends staggered between strips.
    const L = f.length[0] + (f.length[1] - f.length[0]) * h01(col, sub, 5);
    const vv = v / L + h01(col, sub, 7);
    const row = Math.floor(vv);
    const fv = vv - row;
    const o = this.parcelTmp;
    o.entry = hash3(col * 4 + sub, row, 11, seed) % f.palette.length;
    o.edge = Math.min(fu * w, (1 - fu) * w, fv * L, (1 - fv) * L);
    if (f.ploughed && f.ploughedRound) {
      // (the parcel's middle, its wavy edges left out)
      const [px, pz, r] = f.ploughedRound;
      const cu = (col + (sub + 0.5) / k) * band;
      const cv = (row + 0.5 - h01(col, sub, 7)) * L;
      if (Math.hypot(cv * ca - cu * sa - px, cv * sa + cu * ca - pz) < r)
        o.entry = f.ploughed[0];
    }
    return o;
  }

  /** Patchwork of long field strips; each parcel picks a palette entry, with weedy margins. */
  private fieldSplat(x: number, z: number): number[] {
    const { entry, edge } = this.parcelAt(x, z);
    const p = this.map.landcover!.fields!.palette[entry];
    const o = this.fieldTmp;
    // Weedy grass margins between parcels (~1 m).
    const m = (1 - smoothstep(0.3, 1.4, edge)) * 0.8;
    o[0] = p[0] + (1 - p[0]) * m;
    o[1] = p[1] * (1 - m);
    o[2] = p[2] * (1 - m);
    o[3] = p[3] * (1 - m);
    return o;
  }

  /**
   * Ploughed land (`landcover.fields.ploughed`) tells the ground shader and the wheels so by weights that add up to 1.1
   * (any other ground: 1 at most).
   */
  private markPloughed(
    x: number,
    z: number,
    out: Float32Array | number[],
  ): void {
    const ploughed = this.map.landcover!.fields?.ploughed;
    const dirt = out[SPLAT_DIRT];
    if (!ploughed || dirt < 0.4) return;
    const zone = this.landcover!.zoneAt(x, z);
    if (zone < 0 || !this.fieldZones![zone]) return;
    const { entry, edge } = this.parcelAt(x, z);
    if (!ploughed.includes(entry)) return;
    const k = smoothstep(0.4, 0.65, dirt) * smoothstep(0.8, 2, edge);
    for (let i = 0; i < 4; i++) out[i] *= 1 - k;
    out[SPLAT_DIRT] += k;
    out[SPLAT_GRASS] += 0.1 * k;
  }

  private tilledBeds?: { pts: Float64Array; box: number[] }[];

  /** Distance (m) from (x, z) to the nearest garden bed (`terrain.tilled`), 0 in it; Infinity over a metre off. */
  private bedDistance(x: number, z: number): number {
    this.tilledBeds ??= (this.map.terrain.tilled ?? []).map((p) => {
      const xs = p.filter((_, i) => i % 2 === 0);
      const zs = p.filter((_, i) => i % 2 === 1);
      return {
        pts: Float64Array.from(p),
        box: [
          Math.min(...xs) - 1,
          Math.max(...xs) + 1,
          Math.min(...zs) - 1,
          Math.max(...zs) + 1,
        ],
      };
    });
    let d = Infinity;
    for (const { pts, box } of this.tilledBeds)
      if (x > box[0] && x < box[1] && z > box[2] && z < box[3])
        d = Math.min(d, polygonDistance(pts, x, z));
    return d;
  }

  /** In a garden bed: nothing grows wild there. */
  tilledAt(x: number, z: number): boolean {
    return this.bedDistance(x, z) < 0.2;
  }

  /** The soil of the garden beds, marked as ploughed land is. */
  private paintTilled(x: number, z: number, out: Float32Array | number[]) {
    const w = 1 - smoothstep(0, 0.8, this.bedDistance(x, z));
    if (w <= 0) return;
    for (let i = 0; i < 4; i++) out[i] *= 1 - w;
    out[SPLAT_DIRT] += w;
    out[SPLAT_GRASS] += 0.1 * w;
  }

  /** Distance (m) from (x, z) to the edge of its field parcel (`landcover.fields`), undefined off the field covers. */
  fieldEdgeAt(x: number, z: number): number | undefined {
    if (!this.map.landcover?.fields || !this.landcover) return undefined;
    const zone = this.landcover.zoneAt(x, z);
    if (zone < 0 || !this.fieldZones![zone]) return undefined;
    return this.parcelAt(x, z).edge;
  }

  /**
   * The crop growing at a point in the map's season (`landcover.fields.crops`), undefined off the field parcels,
   * on bare / meadow parcels and within `margin` m of a parcel's edge (the weedy strip between parcels).
   */
  cropAt(x: number, z: number, margin = 0.8): string | undefined {
    const f = this.map.landcover?.fields;
    const crops = f?.crops?.[mapSeason(this.map.environment)];
    if (!crops || !this.landcover) return undefined;
    const zone = this.landcover.zoneAt(x, z);
    if (zone < 0 || !this.fieldZones![zone]) return undefined;
    const { entry, edge } = this.parcelAt(x, z);
    return edge < margin ? undefined : (crops[entry] ?? undefined);
  }

  /** Physics surface at a point (road edge is exact, terrain from splat weights). */
  surfaceAt(x: number, z: number, splat: ArrayLike<number>): SurfaceId {
    const q = this.road.query(x, z, this.q);
    const r = this.map.road;
    if (q.found) {
      if (q.distance <= q.halfWidth) return roadSurfaceAt(r, q.along).surface;
      if (q.distance <= q.halfWidth + r.shoulder) return 'gravel_loose';
    }
    for (const f of this.map.terrain.flatAreas) {
      if (f.surface && Math.hypot(x - f.x, z - f.z) <= f.radius)
        return f.surface;
    }
    const padSurface = this.pads?.surfaceAt(x, z);
    if (padSurface) return padSurface;
    if (this.paths) {
      const pq = this.paths.query(x, z, this.pq, undefined, this.onGround);
      if (pq.found && pq.distance <= pq.halfWidth)
        return this.paths.paths[pq.path].surface === 'tarmac'
          ? 'tarmac'
          : this.railFlag[pq.path]
            ? 'gravel_loose'
            : 'dirt';
    }
    // Canal / river / lake bed under the water: mud.
    if (this.lakes?.query(x, z, this.lq) && this.lq.sd <= 0) return 'mud';
    if (this.channels) {
      const cq = this.channels.query(x, z, this.pq);
      if (cq.found && cq.distance <= this.channelWaterHalfWidth(cq.path))
        return 'mud';
    }
    // Grass = everything the other channels leave (ripe crop parcels drive like grass).
    let best = SPLAT_GRASS;
    let bestW = 1 - splat[SPLAT_DIRT] - splat[SPLAT_ROCK] - splat[SPLAT_GRAVEL];
    for (let i = 1; i < 4; i++)
      if (splat[i] > bestW) {
        best = i;
        bestW = splat[i];
      }
    return best === SPLAT_GRAVEL
      ? 'gravel_loose'
      : best === SPLAT_ROCK
        ? 'rock'
        : best === SPLAT_DIRT
          ? // (`markPloughed`)
            bestW +
              splat[SPLAT_GRASS] +
              splat[SPLAT_ROCK] +
              splat[SPLAT_GRAVEL] >
            1.04
            ? 'plough'
            : 'dirt'
          : 'grass';
  }
}

/** Three box-filter passes (~gaussian) over a profile, `window` in samples. */
function smoothProfile(ys: Float32Array, window: number): void {
  const r = Math.max(1, Math.round(window / 2 / 3));
  const src = new Float32Array(ys.length);
  for (let pass = 0; pass < 3; pass++) {
    src.set(ys);
    for (let i = 0; i < ys.length; i++) {
      let sum = 0;
      for (let j = i - r; j <= i + r; j++)
        sum += src[Math.min(ys.length - 1, Math.max(0, j))];
      ys[i] = sum / (2 * r + 1);
    }
  }
}

/** Clamp the height change between neighbouring samples to `lim` (forward + backward passes). */
function limitProfileGrade(ys: Float32Array, lim: number): void {
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (let i = 1; i < ys.length; i++) {
      const y = Math.min(ys[i - 1] + lim, Math.max(ys[i - 1] - lim, ys[i]));
      if (Math.abs(y - ys[i]) > 1e-4) [ys[i], changed] = [y, true];
    }
    for (let i = ys.length - 2; i >= 0; i--) {
      const y = Math.min(ys[i + 1] + lim, Math.max(ys[i + 1] - lim, ys[i]));
      if (Math.abs(y - ys[i]) > 1e-4) [ys[i], changed] = [y, true];
    }
    if (!changed) break;
  }
}

/** Linear lookup in a profile sampled evenly over `length` metres. */
function profileAt(ys: Float32Array, length: number, along: number): number {
  const f = (length > 0 ? along / length : 0) * (ys.length - 1);
  const i = Math.min(ys.length - 2, Math.max(0, Math.floor(f)));
  const t = Math.min(1, Math.max(0, f - i));
  return ys[i] + (ys[i + 1] - ys[i]) * t;
}

/**
 * y = a + b x + c z through the points (least squares), or their mean with fewer than three; undefined for none. Points
 * more than 1.5 m off their median are left out (a road beneath, surveyed at the outline's edge).
 */
function fitPlane(
  all: [number, number, number][],
): [number, number, number] | undefined {
  if (!all.length) return undefined;
  const sorted = all.map((p) => p[2]).sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1];
  const pts = all.filter((p) => Math.abs(p[2] - median) <= 1.5);
  const mean = pts.reduce((m, p) => m + p[2], 0) / pts.length;
  if (pts.length < 3) return [mean, 0, 0];
  // Centred normal equations (stable for world coordinates in the thousands).
  const cx = pts.reduce((m, p) => m + p[0], 0) / pts.length;
  const cz = pts.reduce((m, p) => m + p[1], 0) / pts.length;
  let sxx = 0;
  let sxz = 0;
  let szz = 0;
  let sxy = 0;
  let szy = 0;
  for (const [x, z, y] of pts) {
    const dx = x - cx;
    const dz = z - cz;
    sxx += dx * dx;
    sxz += dx * dz;
    szz += dz * dz;
    sxy += dx * (y - mean);
    szy += dz * (y - mean);
  }
  const det = sxx * szz - sxz * sxz;
  if (Math.abs(det) < 1e-6) return [mean, 0, 0];
  const b = (sxy * szz - szy * sxz) / det;
  const c = (szy * sxx - sxy * sxz) / det;
  return [mean - b * cx - c * cz, b, c];
}

/** (x, z) inside the polygon ([x0, z0, x1, z1, ...]). */
function pointInPolygon(poly: number[], x: number, z: number): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2];
    const zi = poly[i * 2 + 1];
    const xj = poly[j * 2];
    const zj = poly[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)
      inside = !inside;
  }
  return inside;
}

/** Distance from (x, z) to the outline of the polygon ([x0, z0, x1, z1, ...]). */
function outlineDistance(poly: number[], x: number, z: number): number {
  let best = Infinity;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = poly[j * 2];
    const az = poly[j * 2 + 1];
    const ex = poly[i * 2] - ax;
    const ez = poly[i * 2 + 1] - az;
    const l2 = ex * ex + ez * ez || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
    best = Math.min(best, Math.hypot(ax + ex * t - x, az + ez * t - z));
  }
  return best;
}

/** The side roads of a network definition (its edges with the patches' drops and additions; no stage), and the mouths of its footpaths up from the stage road. */
/** A side road's mouth opens a cut's bank over this distance from its edge (m, `mouthFade`). */
const MOUTH_OPEN: [number, number] = [3, 14];
/** A rock face beside a mouth (its stretch's `mouth`) rises out of the lane's bank over its first metres (m along). */
const MOUTH_END = 4;

/** A rock face's foot (m past the verge) `along` m along the road, on its stretch's [m along, foot] points. */
function footAlong(points: [number, number][], along: number): number {
  const k = points.findIndex((p) => p[0] >= along);
  if (k <= 0) return (k ? points[points.length - 1] : points[0])[1];
  const [a, b] = [points[k - 1], points[k]];
  return a[1] + ((b[1] - a[1]) * (along - a[0])) / (b[0] - a[0]);
}

/** A footpath from the stage road opens its cut's bank this far up it (m, `netSideWays`) ... */
const FOOT_MOUTH = 12;
/** ... over this distance from its edge (m, `mouthFade`). */
const FOOT_FADE: [number, number] = [1, 5];
/** Widths of the side roads that open a cut's bank (m): the baked v1 paths' own, by OSM kind. */
const SIDE_WAY_WIDTH: Record<string, number> = {
  primary: 7,
  secondary: 7,
  tertiary: 6,
  residential: 5,
  unclassified: 5,
  service: 4,
  track: 3.5,
};

function netSideWays(def: NetworkDef, road: Road): PathNetwork | undefined {
  // (a lane paved on to the stage road beside it, `plainSide`, is no mouth: the cut beyond it keeps its face)
  const dropped = new Set(
    (def.patches ?? []).flatMap((p: NetworkPatch) =>
      p.op === 'dropEdge' || p.op === 'plainSide' ? [p.edge] : [],
    ),
  );
  const added = (def.patches ?? []).flatMap((p) =>
    p.op === 'addEdge' ? [p.edge] : [],
  );
  const paths: PathDef[] = [...def.data.edges, ...added]
    .filter(
      (e) =>
        !dropped.has(e.id) &&
        e.kind !== 'path' &&
        e.kind !== 'footway' &&
        e.pts.length >= 4,
    )
    .map((e) => ({
      kind: e.kind,
      width: SIDE_WAY_WIDTH[e.kind] ?? 5,
      surface: 'tarmac',
      pts: e.pts,
    }));
  // (a footpath up from the stage road: its first FOOT_MOUTH m - the bank opens into earth there and the trail climbs
  // it, no rock face across its mouth: Vodno 3 858 m, as on the v1 map)
  const q = newRoadQuery();
  for (const e of [...def.data.edges, ...added]) {
    if ((e.kind !== 'path' && e.kind !== 'footway') || dropped.has(e.id))
      continue;
    const n = e.pts.length / 2;
    if (n < 2) continue;
    for (const atEnd of [false, true]) {
      const k = atEnd ? n - 1 : 0;
      road.query(e.pts[k * 2], e.pts[k * 2 + 1], q);
      if (!q.found || q.distance > q.halfWidth + 1) continue;
      const pts: number[] = [];
      let run = 0;
      for (let m = 0; m < n && run <= FOOT_MOUTH; m++) {
        const i = atEnd ? n - 1 - m : m;
        if (m)
          run += Math.hypot(
            e.pts[i * 2] - pts[pts.length - 2],
            e.pts[i * 2 + 1] - pts[pts.length - 1],
          );
        pts.push(e.pts[i * 2], e.pts[i * 2 + 1]);
      }
      if (pts.length >= 4)
        paths.push({ kind: e.kind, width: FOOT_WIDTH, surface: 'dirt', pts });
    }
  }
  return paths.length ? new PathNetwork(paths) : undefined;
}
