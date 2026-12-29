import { GapSkin } from './gap-skin';
import { mouthPaved } from './mouths';
import type { SurfaceId } from '../../physics/surfaces';
import {
  Grid,
  inPolygon,
  polygonDistance,
  type Projection,
  projectOnSegment,
  sampleAt,
  SegRuns,
  SegTable,
  smoothstep,
  valueAt,
} from './alignment';
import {
  DECK_DEPTH,
  goreAt,
  type Junction,
  type NaturalHeight,
  type NetChannel,
  type Plaza,
  type Network,
  type Under,
  ST_DECK,
  ST_GROUND,
  scaleAt,
  scaled,
  sectionT,
  ST_TUNNEL,
  WALL_CUT,
  WALL_FILL,
  fillBedFrom,
  maxVerge,
  wallOff,
  type Way,
  worldT,
  unpaved,
} from './network';
import { SINK_RAMP, SLAB_SINKS } from '../road-slab';
import { LOW_OUT } from './relief';

/**
 * Terrain and surface queries of a solved v2 network (`Network`): the roads own the ground under them.
 *
 * - `ground(x, z)`: the terrain. Inside a way's section (or a junction polygon / sidewalk corner) it IS the section's
 *   surface (a few cm under a meshed element); where sections overlap the lower one wins (BeamNG's rule - the upper one
 *   is a deck); beside a way the daylight rule caps a cut (slope up from the edge) and floors a fill (slope down) until
 *   they meet the land; at a wall the step is sheer behind the wall line. Decks leave the ground alone, a tunnel puts
 *   its slab (the street level) over it.
 * - `top(x, z, maxY)`: the drivable surface at (x, z) at or below maxY (decks, tunnels, kerbs, sidewalks exact).
 *
 * Pure (node tests run it); the heightfield and physics call it per sample, so it uses a segment grid.
 */

/** `NetField.top`'s rank of a hit on a way's verge / sidewalk band: below every pavement (way ranks are 0..). */
const VERGE_RANK = -0.5;
const VERGE_PLANT_GAP = 0.15;
/** ... and the most it lets that paving lie below it (m). */
const VERGE_YIELD = 0.15;
/** `NetField.parkwayCorridor`: reach past a carriageway's foot, widest median, narrowest land between two carriageways (m). */
const CORRIDOR_PAD = 0.3;
const MEDIAN_MAX = 12;
const CONTACT_MAX = 2;
const CORRIDOR_NEAR = new Map<number, Projection>();
/** `NetField.goreIsland`: widest land between a ramp and the road it leaves or joins (m). */
const GORE_ISLAND_MAX = 45;
const GORE_NEAR = new Map<number, Projection>();
const isRampOrLimited = (w: Way): boolean =>
  isLimited(w) || w.kind === 'motorway_link' || w.kind === 'trunk_link';
/** Terrain under a meshed element sits this far below it (the mesh is the surface). */
const SINK = 0.04;
/** The land this far (m) under the city street space's paving (drawn with no depth bias: more room than SINK). */
const UNDER_SINK = 0.1;
/** Land just past the street space's outline at most this far over its paving (m) is sunk under the paving's edge. */
const OUTLINE_FLUSH = 0.35;
/** ... and the DRAWN land there up to this far over it (m, `meshSink`): a bank standing right at the outline. */
const OUTLINE_BANK = 2.5;
const OUTLINE_CELLS: [number, number][] = [
  [-0.5, -0.5],
  [0.5, -0.5],
  [-0.5, 0.5],
  [0.5, 0.5],
];

interface PlazaField {
  pl: Plaza;
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  h: Float32Array;
  state: Uint8Array;
  /** 1 = a structure's cell the paving meets (a slab top, a junction's paving). */
  struct: Uint8Array;
}
interface UnderField {
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  h: Float32Array;
  /** 0 = outside, 1 = free, 2 = fixed (a terrain verge's level), 3 = over the open cut, 4 = under a drawn surface. */
  state: Uint8Array;
  /** 1 = the sample point is in the piece (the field runs one cell past it). */
  inside: Uint8Array;
}

/** City street space further than this (m) from a drawn surface lies on the land (nearer, it blends to the roads). */
const UNDER_BLEND = 8;
// the street space on a deck this far (m) over the land under it lies down on that land (a median under a bridge)
const UNDER_DECK_GAP = 2.5;
/** Over the land (a street's grass verge the survey paves, the land past UNDER_BLEND) the paving lies this far up (m):
 * level with it, the two would flicker. */
const UNDER_LAND_LIFT = 0.04;
/** City street space under a drawn road / sidewalk / junction / plaza: this far below its top (m). */
/** Metres out from the stage road's edge over which a stage mouth's paving eases from the stage's height to its own. */
const MOUTH_EDGE_EASE = 2.5;

export const ROAD_UNDER = 0.1;

/** Just past a kerbless pavement edge the drawn verge lies this much lower (m), easing back over EDGE_EASE m: the slab's
 * side (the skirt) shows, as on main's road slab. */
const EDGE_DROP = 0.04;
const EDGE_EASE = 0.6;
/** The land this far behind a mouth's sidewalk corner lies no higher than the corner (m; `ground`). */
const CORNER_VERGE = 1;
/** `meshSink`: within this of a pavement edge (past its kerb) the drawn land stays EDGE_UNDER under the edge (m). */
const EDGE_HOLD = 1;
const EDGE_UNDER = 0.02;
/** ... on a map with city street space, a 1 m cell's diagonal past the section's foot: the paving runs on to it. */
const EDGE_HOLD_CITY = 1.45;
/** Beside a street bridge's end the street space falls off no further than this (m) where that eases out. */
const BRIDGE_END_FALL = 0.1;
/**
 * ... and beyond a survey plaza's edge: held under its rim out past a 1 m cell (the street ends on its rim stop up to a
 * sample, 2 m, short of it), eased back up to the land out to this far (m, `meshSink`).
 */
const PLAZA_EASE = 5;
/** A plaza's free paving follows its spots (`plazaResidual`): Gaussian sigma, reach and the fade off fixed cells (m). */
const PLAZA_SPOT_SIGMA = 8;
const PLAZA_SPOT_REACH = 20;
const PLAZA_SPOT_TAPER = 6;
/** `ground`: a point within this past the sides of two bores facing each other lies at their floor (m). */
const BORE_GAP = 1.5;
/** Under a tunnel slab, land this far past a bore's side (and in no bore) lies at that bore's floor (m). */
const TRENCH_FLOOR = 6;
/** A way this much under another way's footprint at (x, z) passes beneath it: it does not cut the drawn ground (m). */
const UNDER_DROP = 1.5;
/** As `Network`'s own: paving draped on kept land (`Network.drape`) lies this far over it (m). */
const DRAPE_LIFT = 0.03;
/** Kept land (`coverSink`): paving farther than this from the land's level (a deck over it) cuts nothing. */
const COVER_REACH = 2.5;
/** `stepCut`: a deck covers the land out to this far past its foot (its parapet), m. */
const DECK_REACH = 1;
/** A junction plaza this far under a road's own pavement at (x, z) lies under it (a street tucked under a bridge end), not on it (m). */
const UNDER_PLAZA = 3.5;
/** A survey plaza under a street end overlapping it: this far below the street's pavement (m). */
export const PLAZA_UNDER = 0.03;
/** A survey plaza under a street running onto it: this far below the street's pavement (m; any less and the two fight). */
const PLAZA_UNDER_STREET = 0.06;
/** ... from this far in from the street's pavement edge (m). */
const STREET_EDGE = 0.5;
/** A trench road within this of a plaza's level runs at grade through it (m; `plazaField`'s state 3 test). */
const PLAZA_GRADE = 1;
/** At grade, the plaza paving runs this far in under a road's pavement edge (m). */
const GRADE_UNDER = 0.3;
/** `cutLateral` by a portal line: a trench road counts this far (m) past an end of its way piece (its bore beyond). */
const PORTAL_PAST_END = 3;

/**
 * The land rises behind a cut wall this far behind its face (hidden by the wall body + its coping, mesh-base.ts
 * WALL_BACK):
 * no wider than the coping, or a trench opens behind it; more than a coarse terrain cell, so no far-LOD triangle spans
 * from the road level to the retained earth in front of the face (green spikes at the wall foot).
 */
const WALL_SETBACK = 2.2;
/** A road on the ground up to this far above a wall's road is the land that wall holds (`sectionHeightOther`). */
const ABOVE_MAX = 12;
/**
 * The retained earth behind a cut wall is graded to its coping: level with the coping out to WALL_GRADE_FLAT m past the
 * setback (past the coping's back edge and a 1 m cell's diagonal: the concrete meets the grass on one straight line),
 * then falling WALL_GRADE_FALL per m to the land, out to WALL_HOLD m from the wall line.
 */
const WALL_HOLD = 12;
const WALL_GRADE_FLAT = 2.5;
const WALL_GRADE_FALL = 0.5;
/** Two roads this close together (gap between their sections, m) share the land between them: it stays within
 * BETWEEN_HUMP of the higher edge (the streets dipping under a bridge take the land with them; no mound of old land). */
const BETWEEN_MAX = 26;
const BETWEEN_HUMP = 0.4;
/** A gore island between a ramp and its road lies no lower than this under the plane between their edges (m). */
const GORE_DIP = 0.3;
/** An island: roads within BETWEEN_MAX all round it (no gap wider than this between their directions, rad) - it lies
 * level with them like the land between two (v1: the islands of a junction at kerb height, no mound of old land). */
const ISLAND_GAP = 2.6;
/** An island's top over its edges (a kerb). */
const ISLAND_RISE = 0.15;
/** The land under a deck is held under its soffit out to this far (m) past its side. */
const DECK_HOLD = 0.6;
/**
 * A tunnel's roof slab reaches this far beyond its wall line (m): it rests on the walls. The land is held at the bore's
 * floor under it, so as far as WALL_SETBACK: a nearer rise put terrain triangles up in front of the bore's wall face
 * (dark spikes at the wall foot in the Queens Blvd hall).
 */
export const SLAB_REACH = WALL_SETBACK;
/** Footprint index margin beyond the section for daylight slopes (m). */
const REACH = 16;
/**
 * The drawn terrain's band on the high side of a wall face (m): its points drop to the low side's level (`meshSink`), so
 * no triangle of the 1 m mesh (or a coarser LOD's, which takes its cell's lowest point) bridges the face and pokes out
 * through it in teeth; the slope lies behind the wall. More than a 1 m cell's diagonal.
 */
const WALL_CELL = 1.6;
/** A cut wall's coping depth behind its face (mesh-base.ts WALL_BACK): `onWallTop`. */
const WALL_TOP_BACK = 3.1;
/** ... of which the stone coping and the rim right behind it (m): no trunk there wherever the land lies. */
const WALL_COPING_KEEP = 1;
/**
 * Behind a cut wall carrying a street's edge its cap's paving reaches on to that street, this far past the wall line at
 * most (mesh-base.ts WALL_BACK + CAP_REACH + its margin, m); the drawn land there stays this far over the wall's top
 * (under
 * the paving, which lies at the top + its coping's 0.12).
 */
const CARRIED_PAD = 9.5;
const CARRIED_UNDER = 0.04;
/** A street space point behind a cut wall lies at least at the wall's top (`cutWallTop`) out to this far past its face
 * (m: its cap, WALL_BACK, and a little more), where a drawn street or sidewalk within UNDER_WALL_LOOK m behind it lies
 * within UNDER_WALL_LEVEL m of that top. */
const UNDER_WALL_REACH = 5;
const UNDER_WALL_LOOK = 6;
const UNDER_WALL_LEVEL = 0.3;
/**
 * A strip between two roads' verges is a plane edge to edge up to this slope (rise over width); steeper, with more
 * than STEP_MIN between the edges, it lies level with the lower edge (the 1 m mesh would draw the slope as waves).
 */
const STEP_SLOPE = 0.5;
const STEP_MIN = 0.3;

/** A strip steeper than this (1:5) lies level with its lower edge: a flat strip, the higher road's side a face. */
const STRIP_FLAT = 0.2;

/** `stepCut`: the band inside a step's face whose drawn terrain drops (m; under the slab's full sink further in). */
const STEP_CELL = 1.4;

/** `stepCut`: the deepest drop (m), the depth of the face over it (mesh-base.ts `FACE_MAX`). */
const STEP_FACE = 4;

/**
 * The land across a strip between two pavement edges (heights aE / bE, the point da / db from each): the plane edge to
 * edge, eased to level with the lower edge as the strip gets steeper than a gentle bank (`STRIP_FLAT`, `STEP_MIN`). Eased,
 * not switched, so a strip whose width or drop changes along the roads has no crease across it. A drop taller than the
 * face the higher slab side can draw (`STEP_FACE`) keeps the plane: a bank, never a hole under the higher road.
 */
function stripHeight(aE: number, bE: number, da: number, db: number): number {
  const dh = Math.abs(aE - bE);
  const plane = aE + ((bE - aE) * da) / (da + db);
  const k = Math.min(
    sat((dh - STEP_MIN) / STEP_MIN),
    sat((dh / (da + db) - STRIP_FLAT) / 0.1),
    sat((STEP_FACE + 0.5 - dh) / 0.5),
  );
  return plane + (Math.min(aE, bE) - plane) * k;
}

function sat(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
/** ... a median's land off a decked median's end may stand this far (m) off the level between its edges, at MEDIAN_APPROACH. */
const APPROACH_GIVE = 2.5;
/** A strip between two roads narrower than this (m, verge to verge) is one plane from edge to edge. */
const STRIP_MAX = 8;
/** ... across a raised planting bed between the two carriageways (m, `medianBeds`): its whole width, one plane. */
const BED_STRIP_MAX = 14;

interface ArmH {
  px: number;
  pz: number;
  dx: number;
  dz: number;
  y: number;
  g: number;
  hw: number;
  /** Its way at the cut: the sample and the fraction to the next. */
  way: Way;
  atEnd: boolean;
  i: number;
  f: number;
}

/** A limited-access mainline (motorway / trunk, not a link): streets meet it only by its ramps. */
export function isLimited(w: Way): boolean {
  return w.kind === 'motorway' || w.kind === 'trunk';
}

export interface TopHit {
  h: number;
  surface: SurfaceId;
  /** Normal (unit). */
  nx: number;
  ny: number;
  nz: number;
}

/** An earth shoulder (`NetworkDef.shoulders`) lies this far under the paving's level (m)... */
const SHOULDER_DIP = 0.06;
/** ... and eases back to the land over this many metres past its width. */
const SHOULDER_FADE = 1.5;
/** ... and holds the land this far in from its line too (m), where the paving ends just short of it. */
const SHOULDER_SEAM = 0.4;

/** The outline of a channel's fill with the road surface at its points (`NetField.gapLevel`). */
interface GapRim {
  poly: number[];
  xs: number[];
  zs: number[];
  hs: number[];
  /**
   * Its roads stand at different heights (`GAP_RIM_UNEVEN`): each point of the rim counts by 1 / d^4, so the fill meets
   * every road flush (by 1 / d^2 the far, higher road lifted it 7 cm over the lower one's edge).
   */
  tight?: boolean;
}

/** A channel whose rim's heights differ by more than this (m) is levelled `tight` (`GapRim`). */
const GAP_RIM_UNEVEN = 0.5;

/** Such a rim is read this often along its sides (m). */
const GAP_RIM_STEP = 1;

/** The level a gap's rim gives (x, z): its points' heights weighted by inverse squared distance (`tight`: its square). */
function rimLevel(g: GapRim, x: number, z: number): number {
  let sw = 0;
  let sh = 0;
  for (let k = 0; k < g.hs.length; k++) {
    const d2 = (x - g.xs[k]) ** 2 + (z - g.zs[k]) ** 2;
    if (d2 < 1e-6) return g.hs[k];
    const w = g.tight ? 1 / (d2 * d2) : 1 / d2;
    sw += w;
    sh += g.hs[k] * w;
  }
  return sh / sw;
}

/**
 * A cut wall's top at a projection along its way, between the two samples as the wall mesh draws its coping (the
 * nearest sample's would stand up to half a step's fall above the coping where the wall steps down to its end: grass
 * over the concrete).
 */
function retainedTop(w: Way, side: 0 | 1, p: Projection): number {
  const t = w.wallTop[side];
  const b = Math.min(w.al.n - 1, p.i + 1);
  const a = w.wall[side][p.i] === WALL_CUT ? p.i : b;
  const c = w.wall[side][b] === WALL_CUT ? b : a;
  return t[a] + (t[c] - t[a]) * (c === a ? 0 : p.f);
}

/**
 * The ways near a point, each with its projection. Refilled at every query and never emptied: a `Map` leaves its old
 * table behind at each `clear`, which keeps the projections alive until the next full garbage collection (a hitch
 * every few seconds' drive).
 */
class NearWays implements Iterable<[number, Projection]> {
  size = 0;
  private readonly ways: number[] = [];
  private readonly at: Projection[] = [];

  /** `way` is not in the list yet. */
  add(way: number, p: Projection): void {
    this.ways[this.size] = way;
    this.at[this.size++] = p;
  }

  get(way: number): Projection | undefined {
    for (let i = 0; i < this.size; i++)
      if (this.ways[i] === way) return this.at[i];
    return undefined;
  }

  [Symbol.iterator](): Iterator<[number, Projection]> {
    let i = 0;
    return {
      next: () =>
        i < this.size
          ? { done: false, value: [this.ways[i], this.at[i++]] }
          : { done: true, value: undefined },
    };
  }
}

/** Numbers kept by their exact point: a point's slot holds the last one that fell on it. `size` = a power of two. */
class PointMemo {
  /** x, z, the number. */
  readonly v: Float64Array;
  constructor(private readonly size: number) {
    this.v = new Float64Array(size * 3).fill(NaN);
  }
  slot(x: number, z: number): number {
    return ((x * 73856.093 + z * 19349.663) & (this.size - 1)) * 3;
  }
  has(o: number, x: number, z: number): boolean {
    return this.v[o] === x && this.v[o + 1] === z;
  }
  keep(o: number, x: number, z: number, h: number): number {
    this.v[o] = x;
    this.v[o + 1] = z;
    return (this.v[o + 2] = h);
  }
}
/** Points a `PointMemo` of the road mesh job keeps. */
const MEMO = 1 << 13;

/** One end of a junction's sidewalk corner: its kerb point, the way to its back, and the sidewalk's height over it (m). */
interface CornerEnd {
  x: number;
  z: number;
  ex: number;
  ez: number;
  off: [number, number];
}
/** A corner's end lies this near its street's end line and kerb (m); a sidewalk's top starts this far past the kerb face. */
const CORNER_END = 0.4;
const KERB_ON = 0.05;
/** A sidewalk corner eases from its streets' sidewalks onto its junction's own level about this far from them (m). */
const CORNER_EASE = 2;

export class NetField {
  /** Every way segment the grids list (by id): its way, sample and geometry, for `closest`. */
  private segTable = new SegTable();
  private segs = new Grid<number>(16);
  /** The same segments indexed by their sections only (no daylight reach): footprint queries. */
  private fsegs = new Grid<number>(8);
  private segRuns!: SegRuns;
  private fsegRuns!: SegRuns;
  private fbest = new NearWays();
  private jgrid = new Grid<number>(32);
  /** The junctions again, by their outline + BETWEEN_MAX: an island's sides (`ISLAND_GAP`). */
  private jnear = new Grid<number>(32);
  private armH: ArmH[][] = [];
  private best = new NearWays();

  constructor(
    readonly net: Network,
    private readonly natural: NaturalHeight,
  ) {
    for (const w of net.ways) {
      if (w.internal) continue;
      const { n, x, z } = w.al;
      const r = Math.max(w.sec.footL, w.sec.footR) + REACH;
      let gu = 0;
      if (w.gore)
        for (const t of w.gore.t)
          if (!Number.isNaN(t)) gu = Math.max(gu, Math.abs(t));
      // (a way with walls: out past its wall faces, the drawn terrain's wall cut reads them in `meshSink`)
      const walled = w.wall.some((a) =>
        a.some((v) => v === WALL_CUT || v === WALL_FILL),
      );
      const rf =
        Math.max(
          w.sec.footL,
          w.sec.footR,
          gu,
          walled
            ? Math.max(w.sec.footL, w.sec.footR) +
                w.tpl.daylight.wallOffset +
                maxVerge(w) +
                WALL_CELL
            : 0,
        ) + 1.5;
      for (let i = 0; i + 1 < n; i++) {
        const id = this.segTable.add(
          w.index,
          i,
          x[i],
          z[i],
          x[i + 1],
          z[i + 1],
        );
        this.segs.add(
          id,
          Math.min(x[i], x[i + 1]) - r,
          Math.min(z[i], z[i + 1]) - r,
          Math.max(x[i], x[i + 1]) + r,
          Math.max(z[i], z[i + 1]) + r,
        );
        this.fsegs.add(
          id,
          Math.min(x[i], x[i + 1]) - rf,
          Math.min(z[i], z[i + 1]) - rf,
          Math.max(x[i], x[i + 1]) + rf,
          Math.max(z[i], z[i + 1]) + rf,
        );
      }
    }
    // (a junction inside a survey plaza is the plaza's: no paving or ground of its own)
    for (const j of net.junctions)
      if (!j.plaza)
        this.jgrid.add(j.index, j.minX - 1, j.minZ - 1, j.maxX + 1, j.maxZ + 1);
    const B = BETWEEN_MAX;
    for (const j of net.junctions)
      if (!j.plaza)
        this.jnear.add(j.index, j.minX - B, j.minZ - B, j.maxX + B, j.maxZ + B);
    this.segTable.seal();
    this.segRuns = new SegRuns(this.segs, this.segTable);
    this.fsegRuns = new SegRuns(this.fsegs, this.segTable);
    const nw = net.ways.length;
    this.qstamp = new Int32Array(nw);
    this.qd2 = new Float64Array(nw);
    this.qseg = new Int32Array(nw);
    this.buildArmHeights();
    this.plazaFields = net.plazas.map((pl) => this.plazaField(pl));
    net.under.forEach((u, i) =>
      this.ugrid.add(i, u.minX, u.minZ, u.maxX, u.maxZ),
    );
    if (net.under.length) this.under = this.underField(net.under);
    // (the ground beside the roads is final only now)
    this.atGradeMemo = new WeakMap();
  }

  /** 0..1: how much of a rock face right behind a lane (x, z) is, set by the terrain (`rockCuts.stretches` `mouth`). */
  rockFace?: (x: number, z: number) => number;

  /** The city street space's one field (all its pieces: no step where two meet). */
  private under?: UnderField;
  private ugrid = new Grid<number>(32);

  /** (x, z) lies in a piece of the city street space. */
  private inStreetSpace(x: number, z: number): boolean {
    for (const i of this.ugrid.at(x, z))
      if (NetField.inUnder(this.net.under[i], x, z)) return true;
    return false;
  }

  /** In piece u's outline, not in one of its holes. */
  private static inUnder(u: Under, x: number, z: number): boolean {
    if (x < u.minX || x > u.maxX || z < u.minZ || z > u.maxZ) return false;
    if (!inPolygon(u.area, x, z)) return false;
    return !u.holes.some((h) => inPolygon(h, x, z));
  }

  /**
   * A piece of city street space on 1 m cells: under a drawn road, sidewalk, junction or plaza its top (the lowest one
   * there: the street under a deck, not the deck); over the open cut of a road down in its trench nothing; a terrain
   * verge holds its own level; the cells left between them smooth (Laplace) from those.
   */
  private underField(pieces: Under[]): UnderField {
    const x0 = Math.floor(Math.min(...pieces.map((u) => u.minX))) - 1;
    const z0 = Math.floor(Math.min(...pieces.map((u) => u.minZ))) - 1;
    const nx = Math.ceil(Math.max(...pieces.map((u) => u.maxX)) - x0) + 2;
    const nz = Math.ceil(Math.max(...pieces.map((u) => u.maxZ)) - z0) + 2;
    const h = new Float32Array(nx * nz);
    const state = new Uint8Array(nx * nz);
    let sum = 0;
    let cnt = 0;
    // (the cells in it and one cell round it: a point on its outline reads a whole cell either side)
    const inside = new Uint8Array(nx * nz);
    for (const u of pieces)
      for (let j = Math.floor(u.minZ) - z0; j <= Math.ceil(u.maxZ) - z0; j++)
        for (let i = Math.floor(u.minX) - x0; i <= Math.ceil(u.maxX) - x0; i++)
          if (NetField.inUnder(u, x0 + i, z0 + j)) inside[j * nx + i] = 1;
    const near = (i: number, j: number) => {
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ii = i + di;
          const jj = j + dj;
          if (ii >= 0 && jj >= 0 && ii < nx && jj < nz && inside[jj * nx + ii])
            return true;
        }
      return false;
    };
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const x = x0 + i;
        const z = z0 + j;
        if (!near(i, j)) continue;
        const k = j * nx + i;
        if (this.openCut(x, z) && !this.trenchAtGrade(x, z)) {
          state[k] = 3;
          continue;
        }
        const pd = this.plazaPaving(x, z);
        let t = this.top(x, z);
        // (down to a street under a deck - never into a bore under its roof slab: the street space is on the slab)
        const slab = this.slabAt(x, z);
        for (let n = 0; t && n < 4; n++) {
          const lower = this.top(x, z, t.h - 1.5);
          if (!lower || (slab !== undefined && lower.h < slab - 1.5)) break;
          t = lower;
        }
        // (on a deck with no street under it, over open land well below it - a median under a bridge, not the fill
        // behind an abutment: the street space down there, not the deck's)
        if (
          pd === undefined &&
          t &&
          t.h > (this.deckOver(x, z) ?? Infinity) - 0.3 &&
          this.groundAt(x, z) < t.h - UNDER_DECK_GAP
        ) {
          state[k] = 1;
          continue;
        }
        const y = pd ?? t?.h;
        if (y === undefined) {
          state[k] = 1;
          continue;
        }
        h[k] = y;
        state[k] = pd === undefined && t?.surface === 'grass' ? 2 : 4;
        sum += y;
        cnt++;
      }
    // (further than UNDER_BLEND from anything drawn: on the land - the survey's street level - not a level spread
    // from roads far away)
    const dist = new Float32Array(nx * nz).fill(Infinity);
    const queue: number[] = [];
    for (let k = 0; k < state.length; k++)
      if (state[k] === 2 || state[k] === 4) {
        dist[k] = 0;
        queue.push(k);
      }
    for (let q = 0; q < queue.length; q++) {
      const k = queue[q];
      const i = k % nx;
      for (const kk of [k - 1, k + 1, k - nx, k + nx]) {
        if (kk < 0 || kk >= h.length || Math.abs((kk % nx) - i) > 1) continue;
        if (state[kk] !== 1 || dist[kk] <= dist[k] + 1) continue;
        dist[kk] = dist[k] + 1;
        queue.push(kk);
      }
    }
    for (let k = 0; k < state.length; k++)
      if (state[k] === 1 && dist[k] > UNDER_BLEND) {
        h[k] = this.groundAt(x0 + (k % nx), z0 + Math.floor(k / nx));
        state[k] = 2;
        sum += h[k];
        cnt++;
      }
    const mean = cnt ? sum / cnt : 0;
    for (let k = 0; k < h.length; k++) if (state[k] === 1) h[k] = mean;
    // (only the free cells are visited, in the same raster order, summing the same neighbours in the same order: the
    // grid is mostly cells nothing is drawn on)
    const free: number[] = [];
    for (let k = 0; k < state.length; k++) if (state[k] === 1) free.push(k);
    const fixed = (kk: number) =>
      kk >= 0 &&
      kk < h.length &&
      (state[kk] === 1 || state[kk] === 2 || state[kk] === 4);
    for (let it = 0; it < 400; it++)
      for (const k of free) {
        let a = 0;
        let c = 0;
        if (fixed(k - 1)) {
          a += h[k - 1];
          c++;
        }
        if (fixed(k + 1)) {
          a += h[k + 1];
          c++;
        }
        if (fixed(k - nx)) {
          a += h[k - nx];
          c++;
        }
        if (fixed(k + nx)) {
          a += h[k + nx];
          c++;
        }
        if (c) h[k] = a / c;
      }
    return { x0, z0, nx, nz, h, state, inside };
  }

  /**
   * Once the walls are decided: beside a street bridge's end the crossing street's paving runs on to the wall at its own
   * level, not at that of the bridge's walk or the land there (a hump and a dip at Park Lane's, 6 850 m).
   */
  paveBridgeEnds(): void {
    const f = this.under;
    if (!f) return;
    for (const [x, z] of this.net.bridgeEndCells()) {
      const i = x - f.x0;
      const j = z - f.z0;
      if (i < 0 || j < 0 || i >= f.nx || j >= f.nz) continue;
      const k = j * f.nx + i;
      if (f.state[k] === 0 || f.state[k] === 3) continue;
      const t = this.top(x, z);
      if (t && !/^(grass|concrete)$/.test(t.surface)) continue;
      const end = this.net.bridgeEndStreet(x, z);
      if (!end || this.plazaPaving(x, z) !== undefined) continue;
      const old = Math.max(f.h[k], end.h - BRIDGE_END_FALL);
      f.h[k] = old + (end.h - UNDER_LAND_LIFT - EDGE_UNDER - old) * end.k;
      f.state[k] = 2;
    }
  }

  /** Highest deck surface whose footprint holds (x, z), undefined off every deck. */
  private deckOver(x: number, z: number): number | undefined {
    let out: number | undefined;
    for (const [wi, p] of this.nearest(x, z)) {
      const w = this.net.ways[wi];
      if (this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : p.i + 1;
      if (w.st[k] !== ST_DECK) continue;
      if (Math.abs(p.t) > (p.t >= 0 ? w.sec.footL : w.sec.footR)) continue;
      const h = this.net.surfaceAt(w, p.i, p.f, p.t);
      if (out === undefined || h > out) out = h;
    }
    return out;
  }

  /**
   * The city street space's paving at (x, z) as its mesh draws it (`underSurface`): ROAD_UNDER below a drawn surface,
   * on its own level between them; undefined off the street space or over an open cut.
   */
  underDrawn(x: number, z: number, outline = false): number | undefined {
    const f = this.under;
    if (!f) return undefined;
    const fx = x - f.x0;
    const fz = z - f.z0;
    if (fx < 0 || fz < 0 || fx > f.nx - 1 || fz > f.nz - 1) return undefined;
    const i = Math.min(f.nx - 2, Math.floor(fx));
    const j = Math.min(f.nz - 2, Math.floor(fz));
    const k0 = j * f.nx + i;
    // (a cell on the outline: only its part inside - or a point of the outline itself, `outline`)
    if (
      !(
        f.inside[k0] &&
        f.inside[k0 + 1] &&
        f.inside[k0 + f.nx] &&
        f.inside[k0 + f.nx + 1]
      ) &&
      !(outline
        ? f.inside[k0] ||
          f.inside[k0 + 1] ||
          f.inside[k0 + f.nx] ||
          f.inside[k0 + f.nx + 1]
        : this.inStreetSpace(x, z))
    )
      return undefined;
    const u = fx - i;
    const v = fz - j;
    let a = 0;
    let wsum = 0;
    for (const [di, dj, wt] of [
      [0, 0, (1 - u) * (1 - v)],
      [1, 0, u * (1 - v)],
      [0, 1, (1 - u) * v],
      [1, 1, u * v],
    ]) {
      const k = (j + dj) * f.nx + i + di;
      const st = f.state[k];
      if (st === 0 || st === 3) continue;
      a +=
        (st === 4
          ? f.h[k] - ROAD_UNDER
          : st === 2
            ? f.h[k] + UNDER_LAND_LIFT
            : f.h[k]) * wt;
      wsum += wt;
    }
    return wsum < 0.3 ? undefined : a / wsum;
  }

  /** The road in the trench whose open cut holds (x, z) runs on the ground at the level of the land beside it. */
  private trenchAtGrade(x: number, z: number): boolean {
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (!this.net.trench.has(w) || this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      const side = p.t >= 0 ? 0 : 1;
      const foot = side === 0 ? w.sec.footL : w.sec.footR;
      if (Math.abs(p.t) > foot + wallOff(w, k, side) + 0.5) continue;
      return this.besideAtGrade(w, p, k);
    }
    return false;
  }

  /**
   * Way w runs on the ground at the level of the land just past its wall line on that side (within PLAZA_GRADE): not
   * down in a cut.
   */
  private besideAtGrade(w: Way, p: Projection, k: number): boolean {
    if (w.st[k] !== ST_GROUND) return false;
    const side = p.t >= 0 ? 0 : 1;
    let memo = this.atGradeMemo.get(w);
    if (!memo) this.atGradeMemo.set(w, (memo = new Map()));
    const got = memo.get(k * 2 + side);
    if (got !== undefined) return got;
    // (its ground lookups get their own `fbest` / `best`: the caller is still walking the shared ones, and a refill
    // under it skipped or repeated ways, so the answer depended on whether this sample was asked before)
    const fbest = this.fbest;
    const best = this.best;
    const { fx, fz, nx, nz } = this;
    this.fbest = new NearWays();
    this.best = new NearWays();
    this.fx = this.nx = NaN;
    let at: boolean;
    try {
      at = this.besideAtGradeRaw(w, k, side);
    } finally {
      this.fbest = fbest;
      this.best = best;
      this.fx = fx;
      this.fz = fz;
      this.nx = nx;
      this.nz = nz;
    }
    memo.set(k * 2 + side, at);
    return at;
  }

  /**
   * `besideAtGrade` per way, sample and side (the ground there is looked up once). The answer is the sample's own (its
   * pavement edge and the land past its wall line), never the asking point's, so it does not hang on which point asked
   * first: the terrain worker and the page get the same ground.
   */
  private atGradeMemo = new WeakMap<Way, Map<number, boolean>>();

  private besideAtGradeRaw(w: Way, k: number, side: 0 | 1): boolean {
    const sg = side === 0 ? 1 : -1;
    const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
    const e = this.net.surfaceAt(w, k, 0, sg * pave);
    const reach =
      (side === 0 ? w.sec.footL : w.sec.footR) + wallOff(w, k, side) + 2;
    const tx = w.al.tx[k];
    const tz = w.al.tz[k];
    const bx = w.al.x[k] + tz * sg * reach;
    const bz = w.al.z[k] - tx * sg * reach;
    return Math.abs(this.groundAt(bx, bz) - e) <= PLAZA_GRADE;
  }

  /** Survey plazas' height fields (`plazaField`), one per `net.plazas`. */
  private readonly plazaFields: PlazaField[];

  /**
   * A survey plaza's surface: one height field over its area (v1 plazas.ts `buildFields`) - the slab top on a tunnel
   * slab, the streets' heights where they end on the rim, smooth (Laplace) in between; the open cut of the roads in
   * the trench below (`Network.trench`, at ground level there) is never paved.
   */
  private plazaField(pl: Plaza): PlazaField {
    const x0 = Math.floor(pl.minX) - 1;
    const z0 = Math.floor(pl.minZ) - 1;
    const nx = Math.ceil(pl.maxX - x0) + 2;
    const nz = Math.ceil(pl.maxZ - z0) + 2;
    const h = new Float32Array(nx * nz);
    // 0 = outside, 1 = free, 2 = fixed (slab / rim), 3 = open cut, 4 = a trench road at grade (fixed, not paved)
    const state = new Uint8Array(nx * nz);
    // (the cells of a structure the paving meets: a slab top, a junction's paving)
    const struct = new Uint8Array(nx * nz);
    let sum = 0;
    let cnt = 0;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const x = x0 + i;
        const z = z0 + j;
        if (!inPolygon(pl.area, x, z)) continue;
        const k = j * nx + i;
        // (a junction of its own on the plaza, at the plaza's level: the paving meets its edge, never a step)
        const jh = this.junctionPaving(x, z);
        if (
          jh !== undefined &&
          !(pl.level && Math.abs(jh - pl.level(x, z)) > 1)
        ) {
          h[k] = jh;
          state[k] = 4;
          struct[k] = 1;
          sum += jh;
          cnt++;
          continue;
        }
        if (this.openCut(x, z)) {
          // (a road of the trench set running at grade through the plaza at its level, not down in the cut: the
          // paving meets its edge)
          const g = this.atGrade(x, z);
          if (g === undefined || (pl.level && Math.abs(g - pl.level(x, z)) > 1))
            state[k] = 3;
          else if (!this.drawnFoot(x, z)) {
            // (past its foot out to the wall line, or on a stretch the plaza leaves out, it is the plaza's paving, at
            // the pavement edge's height)
            h[k] = g;
            state[k] = 2;
            sum += g;
            cnt++;
          } else {
            h[k] = g;
            state[k] = 4;
            sum += g;
            cnt++;
          }
          continue;
        }
        state[k] = 1;
        const slab = this.slabAt(x, z);
        if (slab !== undefined) {
          h[k] = slab;
          state[k] = 2;
          struct[k] = 1;
          sum += slab;
          cnt++;
        }
      }
    for (const r of pl.rim) {
      const i = Math.round(r.x - x0);
      const j = Math.round(r.z - z0);
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
          const k = jj * nx + ii;
          if (state[k] !== 1) continue;
          h[k] = r.y;
          state[k] = 2;
        }
      sum += r.y;
      cnt++;
    }
    // (the paving meets a slab top or a junction's paving at its level: the paving cells along that shared edge - a
    // street end's too - are held at it, the field blends away from them; no step at the edge)
    const ring: [number, number][] = [];
    for (let k = 0; k < h.length; k++) {
      if ((state[k] !== 1 && state[k] !== 2) || struct[k]) continue;
      const i = k % nx;
      let a = 0;
      let c = 0;
      for (const kk of [
        i > 0 ? k - 1 : -1,
        i + 1 < nx ? k + 1 : -1,
        k - nx,
        k + nx,
      ]) {
        if (kk < 0 || kk >= h.length || !struct[kk]) continue;
        a += h[kk];
        c++;
      }
      if (c) ring.push([k, a / c]);
    }
    for (const [k, y] of ring) {
      h[k] = y;
      state[k] = 2;
    }
    const mean = cnt ? sum / cnt : 0;
    for (let k = 0; k < h.length; k++) if (state[k] === 1) h[k] = mean;
    for (let it = 0; it < 600; it++)
      for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i;
          if (state[k] !== 1) continue;
          let a = 0;
          let c = 0;
          for (const kk of [k - 1, k + 1, k - nx, k + nx]) {
            if (kk < 0 || kk >= h.length) continue;
            const st = state[kk];
            if (st === 1 || st === 2 || st === 4) {
              a += h[kk];
              c++;
            }
          }
          if (c) h[k] = a / c;
        }
    this.plazaResidual(pl, x0, z0, nx, nz, h, state);
    return { pl, x0, z0, nx, nz, h, state, struct };
  }

  /**
   * The survey on a plaza's free paving: the spots' residuals (survey - solved field) at free cells, spread by a
   * Gaussian (PLAZA_SPOT_SIGMA, to 0 past PLAZA_SPOT_REACH and where the spots are few), added to the free cells and
   * faded to 0 within PLAZA_SPOT_TAPER m of a fixed cell (a slab top, a junction's paving, a street end): those keep their
   * own heights and the paving meets their edges without a step.
   */
  private plazaResidual(
    pl: Plaza,
    x0: number,
    z0: number,
    nx: number,
    nz: number,
    h: Float32Array,
    state: Uint8Array,
  ): void {
    const res: [number, number, number][] = [];
    for (const [x, z, y] of pl.spots ?? []) {
      const i = Math.round(x - x0);
      const j = Math.round(z - z0);
      if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
      const k = j * nx + i;
      if (state[k] === 1) res.push([x, z, y - h[k]]);
    }
    if (!res.length) return;
    // cells from the nearest fixed cell (4-neighbour steps, 1 m)
    const far = new Float32Array(nx * nz).fill(Infinity);
    const queue: number[] = [];
    for (let k = 0; k < far.length; k++)
      if (state[k] === 2 || state[k] === 4) {
        far[k] = 0;
        queue.push(k);
      }
    for (let q = 0; q < queue.length; q++) {
      const k = queue[q];
      const i = k % nx;
      for (const kk of [
        i > 0 ? k - 1 : -1,
        i + 1 < nx ? k + 1 : -1,
        k - nx,
        k + nx,
      ]) {
        if (kk < 0 || kk >= far.length || state[kk] !== 1) continue;
        if (far[kk] <= far[k] + 1) continue;
        far[kk] = far[k] + 1;
        queue.push(kk);
      }
    }
    const s2 = 2 * PLAZA_SPOT_SIGMA ** 2;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (state[k] !== 1) continue;
        const x = x0 + i;
        const z = z0 + j;
        let a = 0;
        let ws = 0;
        for (const [px, pz, r] of res) {
          const d2 = (px - x) ** 2 + (pz - z) ** 2;
          if (d2 > PLAZA_SPOT_REACH ** 2) continue;
          const g = Math.exp(-d2 / s2);
          a += g * r;
          ws += g;
        }
        if (!ws) continue;
        h[k] += (a / Math.max(1, ws)) * Math.min(1, far[k] / PLAZA_SPOT_TAPER);
      }
  }

  /**
   * Every edge where a plaza's paving meets a slab top or a junction's paving (cell sides, 1 m): the step there - the
   * paving drawn 0.2 m outside against the structure 0.2 m inside - and whether the paving cell lies between two
   * structures (of the 3 x 3 cells round it) more than 0.1 m apart (they disagree: no paving level meets both).
   */
  plazaEdgeSteps(): { x: number; z: number; step: number; between: boolean }[] {
    const out: { x: number; z: number; step: number; between: boolean }[] = [];
    for (const { nx, nz, x0, z0, h, state, struct } of this.plazaFields)
      for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i;
          if ((state[k] !== 1 && state[k] !== 2) || struct[k]) continue;
          const near: number[] = [];
          const edges: [number, number][] = [];
          for (let dj = -1; dj <= 1; dj++)
            for (let di = -1; di <= 1; di++) {
              const ii = i + di;
              const jj = j + dj;
              if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
              const kk = jj * nx + ii;
              if (!struct[kk]) continue;
              // (diagonal ones too: the drawn paving blends the cells round it)
              near.push(h[kk]);
              if (!di !== !dj) edges.push([di, dj]);
            }
          const between =
            near.length > 1 && Math.max(...near) - Math.min(...near) > 0.1;
          for (const [di, dj] of edges) {
            const mx = x0 + i + di / 2;
            const mz = z0 + j + dj / 2;
            const fixed =
              this.junctionPaving(mx + di * 0.2, mz + dj * 0.2) ??
              this.slabAt(mx + di * 0.2, mz + dj * 0.2);
            const drawn = this.plazaDrawn(mx - di * 0.2, mz - dj * 0.2, 0);
            if (fixed === undefined || drawn === undefined) continue;
            out.push({ x: mx, z: mz, step: Math.abs(drawn - fixed), between });
          }
        }
    return out;
  }

  /** (x, z) lies on a road's lanes, not on a raised island of a survey plaza. */
  roadwayAt(x: number, z: number): boolean {
    const s = this.top(x, z)?.surface;
    if (s !== 'tarmac' && s !== 'paint' && !s?.startsWith('asphalt'))
      return false;
    return !this.net.plazas.some((pl) =>
      pl.islands.some((il) => il.kind !== 'painted' && inPolygon(il.pts, x, z)),
    );
  }

  /** The pavement height of a street (not in the trench) at (x, z) where it runs onto a survey plaza, else undefined. */
  streetOnPlaza(x: number, z: number, inset = 0): number | undefined {
    let best: number | undefined;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w.internal || this.net.trench.has(w) || this.beyondEnds(w, p, x, z))
        continue;
      // (only its paved length: a street wholly inside the plaza is the plaza's)
      if (p.s < w.cut0 || p.s > w.al.length - w.cut1) continue;
      if (Math.abs(p.t) > (p.t >= 0 ? w.sec.paveL : w.sec.paveR) - inset)
        continue;
      const h = this.net.surfaceAt(w, p.i, p.f, p.t);
      if (best === undefined || h < best) best = h;
    }
    return best;
  }

  /**
   * How far (x, z) lies inside the wall lines of a road in the trench below a plaza (m, < 0 outside them all; tunnel
   * or not): with the portal line, the edge the plaza paving is clipped to (mesh-junctions.ts `plazaSurface`).
   */
  cutLateral(x: number, z: number, toPortal = false): number {
    let best = -Infinity;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      // (`toPortal`: and a little past an end where the road goes on into its bore as another way, the headwall
      // skewed across it)
      if (
        !this.net.trench.has(w) ||
        this.beyondEnds(w, p, x, z, toPortal ? PORTAL_PAST_END : 0.3)
      )
        continue;
      const k = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      // (a road in its tunnel under the paving: roofed, no open cut there)
      // (`toPortal`: open up to its last tunnel sample, the caller clipping on the portal line - not roofed from the
      // sample nearest, a metre short of or past the line, each road of the hall in its own place: a row of paved cells
      // standing into the cut along the headwall fence, Queens Blvd west hall portal)
      const roofed = toPortal
        ? w.st[p.i] === ST_TUNNEL &&
          w.st[Math.min(w.al.n - 1, p.i + 1)] === ST_TUNNEL
        : w.st[k] === ST_TUNNEL;
      if (roofed) continue;
      const side = p.t >= 0 ? 0 : 1;
      // (cut back to the plaza's rim: along the road its drawn end is the edge, the paving on under it as at its sides -
      // measured across alone, the paving ended in teeth and holes there, Union Tpke at Austin St)
      const end = w.al.length - w.cut1;
      const ends = w.cut0 < end;
      const past = ends
        ? Math.max(
            w.cut0 > 0 ? w.cut0 - p.s : -Infinity,
            w.cut1 > 0 ? p.s - end : -Infinity,
          )
        : -Infinity;
      if (this.pavedOver(w, p, k, x, z)) {
        if (past > 0)
          best = Math.max(
            best,
            Math.min(
              -past,
              (side === 0 ? w.sec.paveL : w.sec.paveR) - Math.abs(p.t),
            ) - GRADE_UNDER,
          );
        continue;
      }
      // (where it runs at the plaza's level, the paving meets its pavement edge - its verge, kerb and sidewalk are
      // the plaza's there, a strip left out would show the earth; down in its cut, the wall line)
      const grade = this.plazaGrade(w, p, k, x, z);
      const reach = grade
        ? (side === 0 ? w.sec.paveL : w.sec.paveR) - GRADE_UNDER
        : (side === 0 ? w.sec.footL : w.sec.footR) + wallOff(w, k, side) + 0.5;
      best = Math.max(
        best,
        grade
          ? Math.min(reach - Math.abs(p.t), -past - GRADE_UNDER)
          : reach - Math.abs(p.t),
      );
    }
    return best;
  }

  /**
   * How far (x, z) lies inside a parkway's own corridor (m, < 0 outside): out to CORRIDOR_PAD past a limited-access
   * carriageway's foot (its wall line where a wall stands) on the ground, and the whole median between two carriageways facing each other (under
   * MEDIAN_MAX m apart). A narrow strip between two carriageways in contact (under CONTACT_MAX m of land) is not in it
   * (the roadbed between the ribbons stays paved). The city street space never reaches into it (`streetSpacePoints`):
   * it drew rough paving and pale islands in the median and teeth at the barrier feet (Union Tpke, 6 650-6 720 m).
   * `edge.h`: the nearest carriageway's surface at its foot.
   */
  parkwayCorridor(x: number, z: number, edge?: { h: number }): number {
    const near = this.net.nearLines(
      x,
      z,
      MEDIAN_MAX,
      CORRIDOR_NEAR,
      (q) => !isLimited(q) || q.internal,
    );
    let best = -Infinity;
    const sides: { w: Way; e: number; vx: number; vz: number }[] = [];
    for (const [wi, p] of near) {
      const w = this.net.ways[wi];
      if (this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      if (w.st[k] !== ST_GROUND) continue;
      const sg = p.t >= 0 ? 1 : -1;
      const pave = Math.abs(
        worldT(w, p.i, p.f, sg * (sg > 0 ? w.sec.paveL : w.sec.paveR)),
      );
      const foot = Math.abs(
        worldT(w, p.i, p.f, sg * (sg > 0 ? w.sec.footL : w.sec.footR)),
      );
      const u = Math.abs(p.t);
      // (out to its wall line where a wall stands: the strip at the wall's foot is the parkway's too)
      const d = foot + wallOff(w, k, sg > 0 ? 0 : 1) + CORRIDOR_PAD - u;
      if (d > best) {
        best = d;
        if (edge)
          edge.h = this.net.surfaceAt(
            w,
            p.i,
            p.f,
            sg * (sg > 0 ? w.sec.footL : w.sec.footR),
          );
      }
      sides.push({ w, e: u - pave, vx: w.al.tz[k] * sg, vz: -w.al.tx[k] * sg });
    }
    for (const a of sides)
      for (const b of sides) {
        if (a.w === b.w || a.vx * b.vx + a.vz * b.vz > -0.3) continue;
        if (a.e < -0.1 || b.e < -0.1) continue;
        const gap = a.e + b.e;
        // (two carriageways in contact: the strip between them keeps its paving)
        if (gap < CONTACT_MAX) return -1;
        if (gap < MEDIAN_MAX)
          best = Math.max(best, Math.min(a.e, b.e) + CORRIDOR_PAD);
      }
    return best;
  }

  /**
   * A gore island: open land between a ramp and the carriageway (or ramp) it leaves or joins, under GORE_ISLAND_MAX m across:
   * the distance (m) from (x, z) to the nearer of the two pavement edges; -1 elsewhere (on a road, a median between
   * two carriageways, city land). Drawn as worn verge land, not a lawn (TerrainGenerator.paintGore).
   */
  goreIsland(x: number, z: number, plane?: { h: number }): number {
    const near = this.net.nearLines(
      x,
      z,
      GORE_ISLAND_MAX,
      GORE_NEAR,
      (q) => !isRampOrLimited(q) || q.internal,
    );
    const sides = this.gGore;
    sides.length = 0;
    for (const [wi, p] of near) {
      const w = this.net.ways[wi];
      if (this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      if (w.st[k] !== ST_GROUND) continue;
      const sg = p.t >= 0 ? 1 : -1;
      const pave = Math.abs(
        worldT(w, p.i, p.f, sg * (sg > 0 ? w.sec.paveL : w.sec.paveR)),
      );
      const e = Math.abs(p.t) - pave;
      // (on a pavement: no island)
      if (e < 0) return -1;
      sides.push({
        w,
        e,
        vx: w.al.tz[k] * sg,
        vz: -w.al.tx[k] * sg,
        h: plane
          ? this.net.surfaceAt(
              w,
              p.i,
              p.f,
              sg * (sg > 0 ? w.sec.paveL : w.sec.paveR),
            )
          : 0,
      });
    }
    // (only the nearest road each way: past a carriageway, the land beyond it is not this island - the median beside
    // a ramp's carriageway)
    const nearest = (a: (typeof sides)[number]): boolean =>
      !sides.some((c) => c.e < a.e && a.vx * c.vx + a.vz * c.vz > 0.5);
    let best = Infinity;
    for (const a of sides)
      for (const b of sides) {
        if (a.w === b.w || a.vx * b.vx + a.vz * b.vz > -0.3) continue;
        if (a.e + b.e > GORE_ISLAND_MAX || !nearest(a) || !nearest(b)) continue;
        // (a ramp on at least one side: two carriageways' median is not a gore)
        if (isLimited(a.w) && isLimited(b.w)) continue;
        if (Math.min(a.e, b.e) < best) {
          best = Math.min(a.e, b.e);
          // (the plane between the two pavement edges, by distance)
          if (plane)
            plane.h = (a.h * b.e + b.h * a.e) / Math.max(1e-3, a.e + b.e);
        }
      }
    return best === Infinity ? -1 : best;
  }

  private readonly gGore: {
    w: Way;
    e: number;
    vx: number;
    vz: number;
    h: number;
  }[] = [];
  private readonly gorePlane = { h: 0 };

  /** Trench way w runs on the ground at the level of the plaza holding (x, z) there (within PLAZA_GRADE). */
  private plazaGrade(
    w: Way,
    p: Projection,
    k: number,
    x: number,
    z: number,
  ): boolean {
    if (w.st[k] !== ST_GROUND) return false;
    for (const pl of this.net.plazas) {
      if (x < pl.minX || x > pl.maxX || z < pl.minZ || z > pl.maxZ) continue;
      if (!inPolygon(pl.area, x, z)) continue;
      if (!pl.level) return true;
      const pave = p.t >= 0 ? w.sec.paveL : w.sec.paveR;
      const e = this.net.surfaceAt(w, p.i, p.f, Math.sign(p.t) * pave);
      return Math.abs(e - pl.level(x, z)) <= PLAZA_GRADE;
    }
    // (on the city street space: at the level of the land past its wall line, not down in a cut)
    if (this.under && this.inStreetSpace(x, z))
      return this.besideAtGrade(w, p, k);
    return false;
  }

  /** (x, z) lies over the open cut of a road in the trench below a plaza (on it or out to its wall line). */
  openCut(x: number, z: number): boolean {
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (!this.net.trench.has(w) || this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      if (w.st[k] === ST_TUNNEL || this.pavedOver(w, p, k, x, z)) continue;
      const footW = p.t >= 0 ? w.sec.footL : w.sec.footR;
      if (Math.abs(p.t) <= footW + wallOff(w, k, p.t >= 0 ? 0 : 1) + 0.5)
        return true;
    }
    return false;
  }

  /**
   * Trench way w is cut back from (x, z) (its end on a plaza: `trimToPlazas`) and runs at the paving's level there: the
   * paving covers it, no open cut (else neither the road nor the paving would be drawn there).
   */
  private pavedOver(
    w: Way,
    p: Projection,
    k: number,
    x: number,
    z: number,
  ): boolean {
    const end = w.al.length - w.cut1;
    // (one wholly the plaza's has no drawn length at all, not even its very end)
    if (w.cut0 < end && p.s >= w.cut0 && p.s <= end) return false;
    return this.plazaGrade(w, p, k, x, z);
  }

  /** (x, z) within a drawn way's foot (pavement + kerb / sidewalk / shoulder): not internal, not on a cut-back end. */
  private drawnFoot(x: number, z: number): boolean {
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w.internal || this.beyondEnds(w, p, x, z)) continue;
      if (p.s < w.cut0 || p.s > w.al.length - w.cut1) continue;
      const footW = Math.max(
        p.t >= 0 ? w.sec.footL : w.sec.footR,
        goreAt(w, p.i, p.f, p.t >= 0)?.u ?? 0,
      );
      if (Math.abs(p.t) <= footW) return true;
    }
    return false;
  }

  /** The paving height of a (non-plaza) junction whose polygon holds (x, z), else undefined. */
  private junctionPaving(x: number, z: number): number | undefined {
    for (const ji of this.jgrid.at(x, z)) {
      const j = this.net.junctions[ji];
      if (x < j.minX || x > j.maxX || z < j.minZ || z > j.maxZ) continue;
      if (inPolygon(j.poly, x, z)) return this.junctionHeight(j, x, z);
    }
    return undefined;
  }

  /**
   * The pavement height of a trench road (`openCut`) at (x, z) where it runs on the ground (not in a tunnel), clamped
   * to its pavement edge (the walls are not decided yet: the caller keeps it only near the plaza's level).
   */
  private atGrade(x: number, z: number): number | undefined {
    let h: number | undefined;
    // (of two beside each other, the one whose pavement it lies on or nearest: the parkway's level carried over the
    // street beside it left a step at that street's end, Union Tpke at Austin St)
    let best = Infinity;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (!this.net.trench.has(w) || this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      if (w.st[k] !== ST_GROUND) continue;
      const pave = p.t >= 0 ? w.sec.paveL : w.sec.paveR;
      const e = Math.max(0, Math.abs(p.t) - pave);
      if (e >= best) continue;
      best = e;
      h = this.net.surfaceAt(
        w,
        p.i,
        p.f,
        Math.sign(p.t) * Math.min(Math.abs(p.t), pave),
      );
    }
    return h;
  }

  /** The lowest paved cell of a plaza within 2 m of (x, z) (its rim height just outside the area). */
  private plazaRim(f: PlazaField, x: number, z: number): number | undefined {
    const ci = Math.round(x - f.x0);
    const cj = Math.round(z - f.z0);
    let best: number | undefined;
    for (let dj = -2; dj <= 2; dj++)
      for (let di = -2; di <= 2; di++) {
        const i = ci + di;
        const j = cj + dj;
        if (i < 0 || j < 0 || i >= f.nx || j >= f.nz) continue;
        const k = j * f.nx + i;
        if (f.state[k] !== 1 && f.state[k] !== 2) continue;
        if (best === undefined || f.h[k] < best) best = f.h[k];
      }
    return best;
  }

  /** A survey plaza's paving at (x, z), or its rim within 2 m outside (a wall at its edge holds it). */
  plazaNear(x: number, z: number): number | undefined {
    const h = this.plazaHeight(x, z);
    if (h !== undefined) return h;
    for (const f of this.plazaFields) {
      const pl = f.pl;
      if (
        x < pl.minX - 2 ||
        x > pl.maxX + 2 ||
        z < pl.minZ - 2 ||
        z > pl.maxZ + 2
      )
        continue;
      const r = this.plazaRim(f, x, z);
      if (r !== undefined) return r;
    }
    return undefined;
  }

  /**
   * The plaza's paving as its mesh draws it (mesh-junctions.ts `plazaSurface`): just under a street running onto it.
   */
  plazaPaving(x: number, z: number): number | undefined {
    const h = this.plazaDrawn(x, z, PLAZA_UNDER);
    if (h === undefined) return undefined;
    return this.underStreet(x, z, h);
  }

  /**
   * Plaza paving height h at (x, z) kept under a street running onto the plaza: PLAZA_UNDER_STREET under its pavement,
   * only PLAZA_UNDER along its edge (the plaza paving beside the street dips no lower than that).
   */
  underStreet(x: number, z: number, h: number): number {
    const inner = this.streetOnPlaza(x, z, STREET_EDGE);
    if (inner !== undefined) return Math.min(h, inner - PLAZA_UNDER_STREET);
    const st = this.streetOnPlaza(x, z);
    return st === undefined ? h : Math.min(h, st - PLAZA_UNDER);
  }

  /** A survey plaza's paving height at (x, z), undefined off every plaza (or over its open cut). */
  plazaHeight(x: number, z: number): number | undefined {
    return this.plazaAt(x, z, false);
  }

  private roadbedGrid?: {
    x0: number;
    z0: number;
    nx: number;
    nz: number;
    cells: Uint8Array;
  };

  /**
   * (x, z) lies on the survey's roadbed (`NetworkDef.streetSpace` road, on 1 m cells): in a road piece, in no sidewalk
   * piece and on no raised median. A street's template sidewalk standing there is in the street (Kew Gardens, Union
   * Tpke's service lanes: their OSM sidewalk ran as a kerb line through the asphalt).
   */
  roadbed(x: number, z: number): boolean {
    const net = this.net;
    if (!this.roadbedGrid) {
      const road = net.under.filter((u) => u.kind === 'road');
      if (!road.length) {
        this.roadbedGrid = {
          x0: 0,
          z0: 0,
          nx: 0,
          nz: 0,
          cells: new Uint8Array(0),
        };
        return false;
      }
      const x0 = Math.floor(Math.min(...road.map((u) => u.minX)));
      const z0 = Math.floor(Math.min(...road.map((u) => u.minZ)));
      const nx = Math.ceil(Math.max(...road.map((u) => u.maxX))) - x0 + 1;
      const nz = Math.ceil(Math.max(...road.map((u) => u.maxZ))) - z0 + 1;
      const cells = new Uint8Array(nx * nz);
      const paint = (u: Under, v: number) => {
        const i0 = Math.max(0, Math.floor(u.minX) - x0);
        const i1 = Math.min(nx - 1, Math.ceil(u.maxX) - x0);
        const j0 = Math.max(0, Math.floor(u.minZ) - z0);
        const j1 = Math.min(nz - 1, Math.ceil(u.maxZ) - z0);
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++)
            if (NetField.inUnder(u, x0 + i + 0.5, z0 + j + 0.5))
              cells[j * nx + i] = v;
      };
      for (const u of road) paint(u, 1);
      for (const u of net.under) if (u.kind === 'walk') paint(u, 0);
      for (const m of net.underMedians) {
        const xs = m.filter((_, k) => k % 2 === 0);
        const zs = m.filter((_, k) => k % 2 === 1);
        paint(
          {
            kind: 'walk',
            area: m,
            holes: [],
            minX: Math.min(...xs),
            maxX: Math.max(...xs),
            minZ: Math.min(...zs),
            maxZ: Math.max(...zs),
          },
          0,
        );
      }
      this.roadbedGrid = { x0, z0, nx, nz, cells };
    }
    const g = this.roadbedGrid;
    const i = Math.floor(x - g.x0);
    const j = Math.floor(z - g.z0);
    if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) return false;
    return g.cells[j * g.nx + i] === 1;
  }

  /**
   * The plaza's drawn surface at (x, z): its paving, and also `under` m below the road / junction paving it leaves to
   * them (so it runs on under their edge, no saw-tooth gap along the 1 m grid).
   */
  plazaDrawn(x: number, z: number, under: number): number | undefined {
    return this.plazaAt(x, z, true, under);
  }

  private plazaAt(
    x: number,
    z: number,
    roads: boolean,
    under = 0,
  ): number | undefined {
    for (const f of this.plazaFields) {
      const pl = f.pl;
      if (x < pl.minX || x > pl.maxX || z < pl.minZ || z > pl.maxZ) continue;
      if (!inPolygon(pl.area, x, z)) continue;
      const fx = x - f.x0;
      const fz = z - f.z0;
      const i = Math.min(f.nx - 2, Math.max(0, Math.floor(fx)));
      const j = Math.min(f.nz - 2, Math.max(0, Math.floor(fz)));
      const u = fx - i;
      const v = fz - j;
      let a = 0;
      let wsum = 0;
      for (const [di, dj, wt] of [
        [0, 0, (1 - u) * (1 - v)],
        [1, 0, u * (1 - v)],
        [0, 1, (1 - u) * v],
        [1, 1, u * v],
      ]) {
        const k = (j + dj) * f.nx + i + di;
        const st = f.state[k];
        if (st === 4 && roads) {
          a += (f.h[k] - under) * wt;
          wsum += wt;
          continue;
        }
        if (st !== 1 && st !== 2) continue;
        a += f.h[k] * wt;
        wsum += wt;
      }
      if (wsum < 0.3) return undefined;
      return a / wsum;
    }
    return undefined;
  }

  /** Junction surfaces: each arm's plane at its cut line (centre height + grade), blended by inverse distance. */
  buildArmHeights(): void {
    this.cornerLean.clear();
    this.armH = this.net.junctions.map((j) =>
      j.arms.map((a) => {
        const w = a.way;
        const L = w.al.length;
        const s = a.atEnd ? L - a.cut : a.cut;
        const y = valueAt(w.al, w.y, s);
        const y2 = valueAt(
          w.al,
          w.y,
          Math.min(L, Math.max(0, s + (a.atEnd ? -2 : 2))),
        );
        const i = sampleAt(w.al, s);
        const f = Math.min(
          1,
          (s - w.al.s[i]) / (w.al.s[i + 1] - w.al.s[i] || 1),
        );
        // (`exactJunctions`: where the way really ends and the way it points there - a lane curving into its node ends
        // up to 1.6 m off the arm's straight line)
        const own = this.net.exactJunctions && !j.mouth;
        const at = (v: ArrayLike<number>) => v[i] + (v[i + 1] - v[i]) * f;
        const [tx, tz] = [at(w.al.tx), at(w.al.tz)];
        const l = Math.hypot(tx, tz) * (a.atEnd ? -1 : 1);
        return {
          way: w,
          atEnd: a.atEnd,
          i,
          f,
          px: own ? at(w.al.x) : a.ox + a.dx * a.cut,
          pz: own ? at(w.al.z) : a.oz + a.dz * a.cut,
          dx: own ? tx / l : a.dx,
          dz: own ? tz / l : a.dz,
          y,
          g: (y2 - y) / 2,
          hw: Math.max(a.hwL, a.hwR),
        };
      }),
    );
  }

  /** Junction paving height at (x, z) (extrapolated outside the polygon too: the corners use it). */
  junctionHeight(j: Junction, x: number, z: number): number {
    if (this.net.drape) {
      const deck = this.net.atKeptDeck(j) ? this.net.deckLevel!(x, z) : NaN;
      return Math.max(this.net.drape(x, z), deck || -Infinity) + DRAPE_LIFT;
    }
    if (j.mouth) return this.mouthHeight(j, x, z);
    // (`exactJunctions`: at an arm's end its own height alone: with the other arms blended in, the paving misses the
    // way it meets and a slit of ground shows across the lane)
    const exact = this.net.exactJunctions;
    const ease = exact ? 1e-4 : 0.25;
    let sw = 0;
    let sh = 0;
    for (const a of this.armH[j.index]) {
      const ux = x - a.px;
      const uz = z - a.pz;
      const u = ux * a.dx + uz * a.dz;
      const t = ux * a.dz - uz * a.dx;
      const lat = Math.max(0, Math.abs(t) - a.hw);
      const d = Math.hypot(u, lat);
      const w = 1 / (d * d + ease);
      sw += w;
      let y = a.y;
      if (exact) {
        // (across it as the way is banked and crowned there)
        const { paveL, paveR } = a.way.sec;
        const tw = Math.max(-paveR, Math.min(paveL, a.atEnd ? -t : t));
        y = this.net.surfaceAt(a.way, a.i, a.f, tw);
      }
      sh += w * (y + a.g * u);
    }
    return sw ? sh / sw : 0;
  }

  /** What each sidewalk corner is off the sidewalks it ends on (`cornerEnds`), kept per corner. */
  private readonly cornerLean = new Map<
    Junction['corners'][number],
    CornerEnd[]
  >();

  /** The two ends of a junction's sidewalk corner, kerb to back, and how far (m) each street's sidewalk is over it there. */
  private cornerEnds(j: Junction, c: Junction['corners'][number]): CornerEnd[] {
    let ends = this.cornerLean.get(c);
    if (ends) return ends;
    ends = [];
    const m = c.poly.length / 2;
    for (const [k, o] of [
      [0, m - 1],
      [c.kerbN - 1, c.kerbN],
    ]) {
      if (o >= m) continue;
      const pts = [k, o].map((q) => [c.poly[q * 2], c.poly[q * 2 + 1]]);
      for (const { way: w, i, f } of this.armH[j.index]) {
        const at = (v: ArrayLike<number>) => v[i] + (v[i + 1] - v[i]) * f;
        const [px, pz, tx, tz] = [w.al.x, w.al.z, w.al.tx, w.al.tz].map(at);
        const u = pts.map(([x, z]) => (x - px) * tx + (z - pz) * tz);
        const t = pts.map(([x, z]) => (x - px) * tz - (z - pz) * tx);
        const pave = t[0] > 0 ? w.sec.paveL : w.sec.paveR;
        if (
          Math.max(Math.abs(u[0]), Math.abs(u[1])) > CORNER_END ||
          Math.abs(Math.abs(t[0]) - pave) > CORNER_END ||
          Math.abs(t[1]) < Math.abs(t[0])
        )
          continue;
        const off = pts.map(([x, z], q) => {
          const l = Math.max(Math.abs(t[q]), pave + KERB_ON);
          return (
            this.net.surfaceAt(w, i, f, Math.sign(t[0]) * l) -
            this.junctionHeight(j, x, z) -
            c.rise
          );
        });
        ends.push({
          x: pts[0][0],
          z: pts[0][1],
          ex: pts[1][0] - pts[0][0],
          ez: pts[1][1] - pts[0][1],
          off: [off[0], off[1]],
        });
        break;
      }
    }
    this.cornerLean.set(c, ends);
    return ends;
  }

  /**
   * The top of a junction's sidewalk corner at (x, z): a kerb over the junction's paving; with `levelCorners`, at each
   * end at the height of the sidewalk it meets there, easing off over CORNER_EASE.
   */
  cornerHeight(
    j: Junction,
    c: Junction['corners'][number],
    x: number,
    z: number,
  ): number {
    const h = this.junctionHeight(j, x, z) + c.rise;
    if (!this.net.levelCorners || j.mouth) return h;
    let sw = 1 / CORNER_EASE ** 2;
    let sh = 0;
    for (const e of this.cornerEnds(j, c)) {
      const l2 = e.ex * e.ex + e.ez * e.ez || 1e-9;
      const f = Math.min(
        1,
        Math.max(0, ((x - e.x) * e.ex + (z - e.z) * e.ez) / l2),
      );
      const d2 = (e.x + e.ex * f - x) ** 2 + (e.z + e.ez * f - z) ** 2;
      const w = 1 / (d2 + 1e-4);
      sw += w;
      sh += w * (e.off[0] + (e.off[1] - e.off[0]) * f);
    }
    return h + sh / sw;
  }

  /**
   * A stage mouth's paving height (`Junction.mouth`): the stage's surface at its edge (beyond it, its edge's height),
   * easing onto the side way's own surface (beyond its pavement, its edge's height) along the way, from where that line
   * of it leaves the stage edge to the cut - so the paving meets the way's own surface at the cut with no step, however
   * skewed the mouth (eased by the distance from the stage edge, the far side of a skewed mouth reached the cut short
   * of the way's height: a 0.7 m step at the hotel lane, Vodno 448 m).
   */
  private mouthHeight(j: Junction, x: number, z: number): number {
    // (the land round a mouth asks for the corners of its outline over and over)
    const m = this.mouths;
    const o = m.slot(x, z);
    if (m.has(o, x, z) && this.mouthOf[o / 3] === j.index) return m.v[o + 2];
    const h = this.mouthHeightNew(j, x, z);
    this.mouthOf[o / 3] = j.index;
    return m.keep(o, x, z, h);
  }
  private readonly mouths = new PointMemo(1 << 12);
  private readonly mouthOf = new Int32Array(1 << 12);

  private mouthHeightNew(j: Junction, x: number, z: number): number {
    const net = this.net;
    let st = net.stage;
    const m = j.mouth!;
    const w = m.way;
    const near = this.closest(this.segRuns, this.mouthBest, x, z);
    let p = near.get(st.index);
    // (a through road's mouth, `Junction.mouth.host`: the nearer of its two ways)
    if (m.host) {
      p = undefined;
      for (const h of m.host) {
        const c = near.get(h.index);
        if (c && (!p || c.d < p.d)) {
          st = h;
          p = c;
        }
      }
    }
    const q = near.get(w.index);
    if (!p || !q) {
      const a = this.armH[j.index][0];
      return a.y + a.g * ((x - a.px) * a.dx + (z - a.pz) * a.dz);
    }
    const he = net.surfaceAt(
      st,
      p.i,
      p.f,
      Math.max(-st.sec.paveR, Math.min(st.sec.paveL, p.t)),
    );
    const qt = Math.max(-w.sec.paveR, Math.min(w.sec.paveL, q.t));
    const hw = net.surfaceAt(w, q.i, q.f, qt);
    // (along the arm, away from the node; its left is the way's left when the way starts here)
    const d = m.atEnd ? w.al.length - q.s : q.s;
    const ta = m.atEnd ? -qt : qt;
    const hwL = m.atEnd ? w.sec.paveR : w.sec.paveL;
    const hwR = m.atEnd ? w.sec.paveL : w.sec.paveR;
    const u = (ta + hwR) / (hwL + hwR || 1);
    const c = m.cR + (m.cL - m.cR) * u;
    // (and beside the stage road's edge it keeps the stage's height, easing off over MOUTH_EDGE_EASE out from it: a
    // skewed mouth's corner runs on along the edge past where the way's own height took over - Vodno 117 m, the
    // ribbon's edge stood 35-65 cm over the corner's paving)
    const out = Math.abs(p.t) - (p.t > 0 ? st.sec.paveL : st.sec.paveR);
    const f =
      smoothstep(c, Math.max(c + 1, m.cut), d) *
      smoothstep(0, MOUTH_EDGE_EASE, out);
    return he + (hw - he) * f;
  }

  /** `mouthHeight`'s own nearest-segment answers (its callers may be walking `best`). */
  private mouthBest = new NearWays();

  /** Nearest segment per way near (x, z): fills `best` (way index -> projection). */
  private nearest(x: number, z: number): NearWays {
    // (as `nearestFoot`: the last answer is still in `best`)
    if (x === this.nx && z === this.nz) return this.best;
    this.nx = x;
    this.nz = z;
    return this.closest(this.segRuns, this.best, x, z);
  }
  private nx = NaN;
  private nz = NaN;

  /**
   * Nothing of the network reaches into the box (no way's reach, junction, survey plaza or street space): `ground` is
   * the natural land everywhere in it. Grid cells only, so it may say no where the land is natural after all.
   */
  quiet(minX: number, minZ: number, maxX: number, maxZ: number): boolean {
    if (
      this.segs.any(minX, minZ, maxX, maxZ) ||
      this.fsegs.any(minX, minZ, maxX, maxZ) ||
      this.jgrid.any(minX, minZ, maxX, maxZ) ||
      this.jnear.any(minX, minZ, maxX, maxZ)
    )
      return false;
    // (the street space's outline cells reach a cell past its pieces: `ground`)
    if (this.under && this.ugrid.any(minX - 2, minZ - 2, maxX + 2, maxZ + 2))
      return false;
    for (const { pl } of this.plazaFields)
      if (
        maxX >= pl.minX &&
        minX <= pl.maxX &&
        maxZ >= pl.minZ &&
        minZ <= pl.maxZ
      )
        return false;
    return true;
  }

  /** Nearest segment per way whose section (+ 1.5 m) may hold (x, z): the footprint queries. */
  private nearestFoot(x: number, z: number): NearWays {
    // (`top` then `slabAt` ask for the same point: the last answer is still in `fbest`)
    if (x === this.fx && z === this.fz) return this.fbest;
    this.fx = x;
    this.fz = z;
    return this.closest(this.fsegRuns, this.fbest, x, z);
  }

  /** The point `fbest` holds the answer for. */
  private fx = NaN;
  private fz = NaN;

  /**
   * The nearest segment of each way listed in `grid` at (x, z), fully projected (a fresh object each: callers keep
   * them across nested queries). Segments are compared by squared distance first, only each way's winner is projected.
   */
  private closest(
    grid: SegRuns,
    best: NearWays,
    x: number,
    z: number,
  ): NearWays {
    best.size = 0;
    const ways = this.net.ways;
    const { seg, ax: AX, az: AZ, ex: EX, ez: EZ, l2: L2 } = this.segTable;
    const short = grid.near(x, z);
    if (short) {
      for (let k = 0; k < short.length;) {
        const wi = short[k];
        const end = k + 2 + short[k + 1];
        let least = Infinity;
        let at = 0;
        for (k += 2; k < end; k++) {
          const id = short[k];
          const ex = EX[id];
          const ez = EZ[id];
          let f = ((x - AX[id]) * ex + (z - AZ[id]) * ez) / L2[id];
          f = f < 0 ? 0 : f > 1 ? 1 : f;
          const dx = x - AX[id] - ex * f;
          const dz = z - AZ[id] - ez * f;
          const d2 = dx * dx + dz * dz;
          if (d2 < least) {
            least = d2;
            at = seg[id];
          }
        }
        best.add(wi, this.projected(ways[wi], at, x, z));
      }
      return best;
    }
    const d2s = this.qd2;
    const segOf = this.qseg;
    const stamp = this.qstamp;
    const q = ++this.qid;
    const hit = this.qhit;
    hit.length = 0;
    const { way, from, to, ids } = grid;
    const [r0, r1] = grid.at(x, z);
    for (let r = r0; r < r1; r++) {
      const wi = way[r];
      if (stamp[wi] !== q) {
        stamp[wi] = q;
        d2s[wi] = Infinity;
        hit.push(wi);
      } else if (grid.gap2(r, x, z) > d2s[wi]) continue;
      for (let k = from[r]; k < to[r]; k++) {
        const id = ids[k];
        const ax = AX[id];
        const az = AZ[id];
        const ex = EX[id];
        const ez = EZ[id];
        let f = ((x - ax) * ex + (z - az) * ez) / L2[id];
        f = f < 0 ? 0 : f > 1 ? 1 : f;
        const dx = x - ax - ex * f;
        const dz = z - az - ez * f;
        const d2 = dx * dx + dz * dz;
        if (d2 < d2s[wi]) {
          d2s[wi] = d2;
          segOf[wi] = seg[id];
        }
      }
    }
    for (const wi of hit)
      best.add(wi, this.projected(ways[wi], segOf[wi], x, z));
    return best;
  }

  /** (x, z) projected on segment `i` of way `w`, in its section's own metres. */
  private projected(w: Way, i: number, x: number, z: number): Projection {
    const pr = projectOnSegment(w.al, i, x, z, {
      s: 0,
      t: 0,
      i: 0,
      f: 0,
      d: 0,
    });
    if (scaled(w)) pr.t = sectionT(w, pr.i, pr.f, pr.t);
    return pr;
  }

  /** `closest` scratch, per way index: query stamp, best squared distance, best segment; the ways hit. */
  private qid = 0;
  private qstamp = new Int32Array(0);
  private qd2 = new Float64Array(0);
  private qseg = new Int32Array(0);
  private qhit: number[] = [];

  /** (x, z) projects past the start / end of the way (beyond its end cap). */
  private beyondEnds(
    w: Way,
    p: Projection,
    x: number,
    z: number,
    reach = 0.3,
  ): boolean {
    const al = w.al;
    if (p.i === 0 && p.f <= 0) {
      return (x - al.x[0]) * al.tx[0] + (z - al.z[0]) * al.tz[0] < -reach;
    }
    if (p.i === al.n - 2 && p.f >= 1) {
      const k = al.n - 1;
      return (x - al.x[k]) * al.tx[k] + (z - al.z[k]) * al.tz[k] > reach;
    }
    return false;
  }

  /**
   * Past a way's end: its fill slope carried round the end, measured from the end's foot (the bank ends in a cone).
   * Stopped square at the end, the land past it fell away at once: a gully down the slope from a junction's corner
   * (Vodno's 2 000 m hairpin). Only a paved way on the ground with no wall there, on a `carvedLand` map; -Infinity
   * elsewhere.
   */
  private endFill(w: Way, p: Projection, x: number, z: number): number {
    const al = w.al;
    const k = p.i === 0 && p.f <= 0 ? 0 : al.n - 1;
    if (w.st[k] !== ST_GROUND || w.tpl.pave === 'terrain' || w.tpl.footpath)
      return -Infinity;
    const left = p.t >= 0;
    if (w.wall[left ? 0 : 1][k] !== 0) return -Infinity;
    const footW = left ? w.sec.footL : w.sec.footR;
    const sg = k === 0 ? -1 : 1;
    const past = ((x - al.x[k]) * al.tx[k] + (z - al.z[k]) * al.tz[k]) * sg;
    const d = Math.hypot(Math.max(0, Math.abs(p.t) - footW), past);
    if (d >= BETWEEN_MAX) return -Infinity;
    const t = Math.sign(p.t) * Math.min(Math.abs(p.t), footW);
    const i = k === 0 ? 0 : al.n - 2;
    return (
      this.net.surfaceAt(w, i, k === 0 ? 0 : 1, t) - d / w.tpl.daylight.fill
    );
  }

  /** Height of way `w`'s gore wedge at projection p: its pavement edge eased onto the host's edge (as the mesh). */
  private goreH(w: Way, p: Projection, g: { u: number; h: number }): number {
    const pave = p.t >= 0 ? w.sec.paveL : w.sec.paveR;
    const he = this.net.surfaceAt(w, p.i, p.f, Math.sign(p.t) * pave);
    const f = Math.min(1, (Math.abs(p.t) - pave) / Math.max(0.01, g.u - pave));
    return he + (g.h - he) * f;
  }

  /** How far the land at a point just past the street space's outline stands over its paving's edge (`meshSink`); not
   * behind a wall, where the land holds up to its coping. */
  private outlineBank(x: number, z: number): number | undefined {
    if (!this.under || this.underDrawn(x, z) !== undefined) return undefined;
    const edge = this.outlineEdge(x, z);
    if (edge === undefined) return undefined;
    const over = this.ground(x, z) - (edge - UNDER_SINK);
    return over > 0 &&
      over < OUTLINE_BANK &&
      this.copingLand(x, z) === undefined
      ? over
      : undefined;
  }

  /** The lowest street space paving in the edge cells (x, z) is a corner of (a cell's far side too). */
  private outlineEdge(x: number, z: number): number | undefined {
    let out: number | undefined;
    for (const [dx, dz] of OUTLINE_CELLS) {
      const v = this.underDrawn(x + dx, z + dz, true);
      if (v !== undefined && (out === undefined || v < out)) out = v;
    }
    return out;
  }

  /** Terrain height at (x, z) with the roads in it (`skip`: without that way's own shaping - its wall decision). */
  ground(x: number, z: number, skip?: Way): number {
    // (a vertex asks for its own point several times - height, wall / step cuts: a few exact-argument entries)
    const memo = this.groundMemo;
    for (let k = 0; k < memo.length; k += 4)
      if (memo[k] === x && memo[k + 1] === z && memo[k + 2] === (skip ?? null))
        return memo[k + 3] as number;
    const kept = skip ? undefined : this.kept?.ground;
    const o = kept ? kept.slot(x, z) : 0;
    if (kept?.has(o, x, z)) return kept.v[o + 2];
    let h = this.groundAt(x, z, skip);
    // (just past the city street space's outline, in its edge cells, where the land lies about level with its paving:
    // under the paving's edge - the 1 m terrain cells across a slanted outline stood up through the sidewalk in saw
    // teeth, 7 564 m)
    if (this.under && this.underDrawn(x, z) === undefined) {
      const uo = this.outlineEdge(x, z);
      if (uo !== undefined && h > uo - UNDER_SINK && h < uo + OUTLINE_FLUSH)
        h = uo - UNDER_SINK;
    }
    // (nor up through a street paved on to a wall under a bridge's corner)
    const ud = this.under && this.underDrawn(x, z);
    if (ud !== undefined && h > ud - UNDER_SINK && h < ud + OUTLINE_FLUSH) {
      const end = this.net.bridgeEndStreet(x, z);
      if (end && end.behind > 0) h = ud - UNDER_SINK;
    }
    memo.splice(0, 4);
    memo.push(x, z, skip ?? null, h);
    kept?.keep(o, x, z, h);
    return h;
  }

  /** The land and the drawn land's sink as last asked for, by their exact point, while `remember` is on. */
  private kept?: { ground: PointMemo; sink: PointMemo };

  /** Keeps the heights asked for while `on` (`AnalyticTerrain.remember`: neighbouring faces share their corners). */
  remember(on: boolean): void {
    this.kept = on
      ? { ground: new PointMemo(MEMO), sink: new PointMemo(MEMO) }
      : undefined;
  }

  /** The network has changed (its walls, its decks): no height from before counts. */
  forget(): void {
    this.groundMemo.fill(NaN);
    this.mouths.v.fill(NaN);
    if (this.kept) this.remember(true);
  }

  /** Last `ground` results, 4 entries of (x, z, skip, height). */
  private readonly groundMemo: (number | Way | null)[] = new Array(16).fill(
    NaN,
  );

  // groundAt's working lists, emptied on each call (no call inside it asks for the ground again): no arrays made per
  // height sample
  private readonly gSide: {
    w: Way;
    k: number;
    d: number;
    E: number;
    dp: number;
    Ep: number;
    vx: number;
    vz: number;
  }[] = [];
  private readonly gAround: { d: number; E: number; vx: number; vz: number }[] =
    [];
  private readonly gVerge: {
    w: Way;
    d: number;
    E: number;
    h: number;
    vx: number;
    vz: number;
  }[] = [];
  private readonly gEdges: {
    w: Way;
    k: number;
    d: number;
    E: number;
    vx: number;
    vz: number;
  }[] = [];
  private readonly gBores: { w: Way; E: number; vx: number; vz: number }[] = [];
  private readonly gMedDecks: {
    w: Way;
    soffit: number;
    st: number;
    vx: number;
    vz: number;
  }[] = [];

  private groundAt(x: number, z: number, skip?: Way): number {
    const net = this.net;
    // (a car park, `pavedLots`: its paving's level all over, no verge or sidewalk of the street it opens onto)
    const lot = this.lotAt(x, z);
    if (lot) return lot.height(x, z);
    let foot = Infinity;
    let cap = Infinity;
    // (the caps a strip between two roads' edges keeps: a deck's soffit, a wall's foot - not the bank rising behind a
    // farther road's cut wall, which would sink the strip below both edges)
    let capNear = Infinity;
    let floor = -Infinity;
    // (each road's own cut / fill slope from its foot: dropped inside a narrow strip, whose plane runs edge to edge)
    let dayCap = Infinity;
    let dayFloor = -Infinity;
    // (past a way's end, `endFill`: only where no road on the ground owns the land)
    let endFloor = -Infinity;
    let strip = false;
    // a cut wall carrying a street's edge: the land right behind it drops to the wall's road (hidden under the coping),
    // so no terrain triangle of the street can poke through the wall's face
    let hard = Infinity;
    // under a deck (its soffit, less the margin) / behind a cut wall carrying a road's edge: the deck rests on that fill
    let deckUnder = Infinity;
    let behindCarried = false;
    // the two nearest road edges with the point between them (land between neighbouring roads follows their edges)
    const side = this.gSide;
    side.length = 0;
    // the drawn verges holding the point (a strip between two roads whose verges overlap: a plane edge to edge)
    // every road edge within BETWEEN_MAX (an island between three or more roads, `ISLAND_GAP`)
    const around = this.gAround;
    around.length = 0;
    const verge = this.gVerge;
    verge.length = 0;
    // every paved way's pavement edge (a kerb's back) the point lies outside of, and whether the point is drawn by a
    // mesh (pavement, kerb, sidewalk, gore, junction): a narrow strip between two edges is one plane (`STRIP_MAX`)
    const edges = this.gEdges;
    edges.length = 0;
    let onMesh = false;
    // (a ramp's edge within BETWEEN_MAX: the point may lie on a gore island)
    let rampNear = false;
    const bores = this.gBores;
    bores.length = 0;
    let inBore = false;
    let trench = Infinity;
    // in front of a higher road's fill wall (`wallFaced`): the lower road's level, unless the point is some road's own
    let facedHard = Infinity;
    let owned = false;
    let ownedTop = -Infinity;
    // carriageway decks the point lies beside (not over): a decked median between two of them
    const medDecks = this.gMedDecks;
    medDecks.length = 0;
    // (beside a cut wall: its retained earth, never a junction's daylight)
    let held = false;
    const near = this.nearest(x, z);
    // (nothing of the network within reach: the land as it lies - the common case for the woods and fields)
    if (
      near.size === 0 &&
      this.jgrid.at(x, z).length === 0 &&
      this.jnear.at(x, z).length === 0 &&
      this.plazaHeight(x, z) === undefined &&
      this.plazaPaving(x, z) === undefined &&
      this.underDrawn(x, z) === undefined
    )
      return this.natural(x, z);
    for (const [wi, p] of near) {
      const w = net.ways[wi];
      if (w === skip || (w.stage && net.stageKept)) continue;
      if (this.beyondEnds(w, p, x, z)) {
        if (net.carvedLand)
          endFloor = Math.max(endFloor, this.endFill(w, p, x, z));
        continue;
      }
      const k = p.f < 0.5 ? p.i : p.i + 1;
      const st = w.st[k];
      if (
        st !== ST_DECK &&
        st !== ST_TUNNEL &&
        w.tpl.pave !== 'terrain' &&
        p.s >= w.cut0 - 0.01 &&
        p.s <= w.al.length - w.cut1 + 0.01
      ) {
        const lf = p.t >= 0;
        const els = lf ? w.sec.left : w.sec.right;
        const pv = lf ? w.sec.paveL : w.sec.paveR;
        const gn = goreAt(w, p.i, p.f, lf);
        const pe =
          Math.max(pv, gn?.u ?? 0) + (els[0]?.kind === 'kerb' ? els[0].w : 0);
        const ue = Math.abs(p.t);
        // (not across a cut wall: the earth behind it is held at its top, the strip ends at the wall)
        if (
          ue > pe &&
          ue - pe < STRIP_MAX &&
          w.wall[lf ? 0 : 1][k] !== WALL_CUT
        ) {
          const sg = lf ? -1 : 1;
          edges.push({
            w,
            k,
            d: ue - pe,
            // (at a gore's nose: its wedge's edge, on the plane up to the host's edge - not this way's own cross
            // slope carried out there, a trough along the island with the wedge's side standing over it)
            E:
              gn && gn.u > pv
                ? gn.h
                : net.surfaceAt(w, p.i, p.f, lf ? pe : -pe),
            vx: w.al.tz[k] * sg,
            vz: -w.al.tx[k] * sg,
          });
        }
      }
      if (st === ST_DECK) {
        // the land under a deck stays under its soffit (at an abutment the approach fill ends at the deck end)
        const footD = p.t >= 0 ? w.sec.footL : w.sec.footR;
        const soffit = this.net.surfaceAt(w, p.i, p.f, 0) - DECK_DEPTH - 0.15;
        // (one carriageway's deck running on past the other's, which is back on the ground beside it - at either end
        // of a twin bridge: the strip between them lies level from edge to edge, not down under the deck - 4 858 /
        // 4 926 m, 2 750 m)
        if (
          Math.abs(p.t) > footD &&
          Math.abs(p.t) - footD < STRIP_MAX &&
          this.besideGroundTwin(w, k, p, near)
        ) {
          const sg = p.t >= 0 ? -1 : 1;
          edges.push({
            w,
            k,
            d: Math.abs(p.t) - footD,
            E: net.surfaceAt(w, p.i, p.f, -sg * footD),
            vx: w.al.tz[k] * sg,
            vz: -w.al.tx[k] * sg,
          });
          continue;
        }
        if (Math.abs(p.t) <= footD + DECK_HOLD) {
          cap = Math.min(cap, soffit);
          capNear = Math.min(capNear, soffit);
          deckUnder = Math.min(deckUnder, soffit);
        } else if (w.stage || w.corr) {
          // (beside a carriageway's deck: maybe in a decked median, `Network.medianDecks`)
          const sg = p.t >= 0 ? -1 : 1;
          medDecks.push({
            w,
            soffit,
            st: w.stage ? p.s : (w.corr?.[k] ?? NaN),
            vx: w.al.tz[k] * sg,
            vz: -w.al.tx[k] * sg,
          });
        }
        continue;
      }
      const left = p.t >= 0;
      const sec = w.sec;
      const gore = goreAt(w, p.i, p.f, left);
      const footW = Math.max(left ? sec.footL : sec.footR, gore?.u ?? 0);
      const u = Math.abs(p.t);
      // (within a road on the ground out to its wall line: that road's land, never another road's faced strip, nor a
      // junction plaza far below it - a street junction tucked under a bridge end)
      if (
        st === ST_GROUND &&
        u <= footW + wallOff(w, k, left ? 0 : 1) &&
        w.tpl.pave !== 'terrain' &&
        p.s >= w.cut0 &&
        p.s <= w.al.length - w.cut1
      ) {
        owned = true;
        if (u <= footW)
          ownedTop = Math.max(ownedTop, net.surfaceAt(w, p.i, p.f, p.t));
      }
      // (inside a bore: its own floor, whatever streets run on the slab above - their strips / verges never reach down)
      if (st === ST_TUNNEL && u <= footW)
        hard = Math.min(hard, net.surfaceAt(w, p.i, p.f, p.t));
      // (past a bore's side - shoulder, gutter, the strip to a wall foot, the gap to the next bore: under the slab, the
      // trench floor, below)
      if (st === ST_TUNNEL) {
        if (u <= footW) inBore = true;
        else if (u - footW < TRENCH_FLOOR) {
          const E = net.surfaceAt(w, p.i, p.f, left ? footW : -footW);
          trench = Math.min(trench, E);
          // (the strip out to the wall line and the slab's bearing: this bore's floor, whatever bore it overlaps)
          if (u <= footW + w.tpl.daylight.wallOffset + SLAB_REACH)
            hard = Math.min(hard, E);
        }
      }
      if (st === ST_TUNNEL && u > footW && u - footW < BORE_GAP) {
        // (just past a bore's side: the median between two bores under one slab is held at their floor below)
        const sg = left ? -1 : 1;
        const vx = w.al.tz[k] * sg;
        const vz = -w.al.tx[k] * sg;
        const E = net.surfaceAt(w, p.i, p.f, left ? footW : -footW);
        for (const o of bores)
          if (o.w !== w && o.vx * vx + o.vz * vz < -0.3)
            hard = Math.min(hard, o.E, E);
        bores.push({ w, E, vx, vz });
      }
      const L = w.al.length;
      const inJ = p.s < w.cut0 - 0.01 || p.s > L - w.cut1 + 0.01;
      // (a tunnel is an open trench under its roof slab - the slab is a mesh, the terrain can not overhang: the road's
      // own ground out to its walls)
      if (u <= footW) {
        if (inJ) continue;
        // (the gore wedge: paved from this way's edge to its host's, the land under it)
        const g =
          gore && u > (left ? sec.paveL : sec.paveR)
            ? this.goreH(w, p, gore)
            : undefined;
        const h = g ?? net.surfaceAt(w, p.i, p.f, p.t);
        const pv = Math.max(left ? sec.paveL : sec.paveR, gore?.u ?? 0);
        if (g === undefined && u > pv && !this.meshed(w, u, left)) {
          const sg = left ? -1 : 1;
          verge.push({
            w,
            d: u - pv,
            E: net.surfaceAt(w, p.i, p.f, left ? pv : -pv),
            h,
            vx: w.al.tz[k] * sg,
            vz: -w.al.tx[k] * sg,
          });
          continue;
        }
        if (g !== undefined || this.meshed(w, u, left)) onMesh = true;
        foot = Math.min(
          foot,
          h - (g !== undefined || this.meshed(w, u, left) ? SINK : 0),
        );
        continue;
      }
      const d = u - footW;
      const dl = w.tpl.daylight;
      // (the wall line: the template's offset, out to the surveyed wall where a verge lies between, `wallOut`)
      const wo = wallOff(w, k, left ? 0 : 1);
      const E = net.surfaceAt(w, p.i, p.f, left ? footW : -footW);
      const wt = w.wall[left ? 0 : 1][k];
      // in front of a higher road's fill wall (network `facedWalls`): this road's level up to that face
      const faced = w.wallFaced[left ? 0 : 1][k];
      if (faced && d < faced) {
        facedHard = Math.min(facedHard, E);
        continue;
      }
      if (d < BETWEEN_MAX && w.tpl.pave !== 'terrain' && wt !== WALL_CUT) {
        // direction from the point towards this road: its left normal, towards the way
        const sg = left ? -1 : 1;
        // (dp / Ep: from the pavement edge or kerb back, as `edges` - a strip's plane runs edge to edge)
        const els = left ? w.sec.left : w.sec.right;
        const pe =
          (left ? w.sec.paveL : w.sec.paveR) +
          (els[0]?.kind === 'kerb' ? els[0].w : 0);
        const cand = {
          w,
          k,
          d,
          E,
          dp: u - pe,
          Ep: net.surfaceAt(w, p.i, p.f, left ? pe : -pe),
          vx: w.al.tz[k] * sg,
          vz: -w.al.tx[k] * sg,
        };
        if (isRampOrLimited(w) && !isLimited(w)) rampNear = true;
        if (side.length < 2) side.push(cand);
        else if (d < side[0].d || d < side[1].d)
          side[side[0].d > side[1].d ? 0 : 1] = cand;
        around.push(cand);
      }
      if (wt === WALL_CUT) {
        held = true;
        // (a bore's wall: its roof slab rests on it out to SLAB_REACH, the earth over it from there - no slot down to
        // the floor between the slab's edge and the land; Wesley Way under the median, 2 572-2 590 m)
        const setback = st === ST_TUNNEL ? SLAB_REACH : WALL_SETBACK;
        if (d < wo + setback) {
          cap = Math.min(cap, E);
          capNear = Math.min(capNear, E);
          // up to the setback the land is this road's, whatever runs above (a street whose footprint reaches over the
          // wall line would pull terrain vertices up in front of the face: spikes at the wall foot)
          hard = Math.min(hard, E);
        } else {
          // retained earth: level with the wall's top right behind it, eased to the land further back; above it the
          // land is a bank rising from the coping (a lowered wall, `wallStyles` maxHeight: no terrain cliff over it)
          const top = retainedTop(w, left ? 0 : 1, p) - 0.15;
          const back = Math.max(0, d - wo - WALL_SETBACK);
          if (w.wallCarried[left ? 0 : 1][k]) behindCarried = true;
          if (d < wo + WALL_HOLD)
            floor = Math.max(
              floor,
              top - Math.max(0, back - WALL_GRADE_FLAT) * WALL_GRADE_FALL,
            );
          cap = Math.min(cap, top + 0.15 + back / dl.cut);
        }
      } else if (wt === WALL_FILL) {
        // (a wall right at the asphalt's edge, `edgeWalls`: the land in front of its face is the lower one)
        if (d < (net.edgeWallAt(w, k, left ? 0 : 1) ? 0 : wo))
          floor = Math.max(floor, E);
      } else {
        dayCap = Math.min(dayCap, E + d / dl.cut);
        dayFloor = Math.max(dayFloor, E - d / dl.fill);
      }
    }
    // between the stage road's deck and its other carriageway's where the median is decked too: under the slab
    for (const a of medDecks)
      for (const b of medDecks)
        if (
          a.w.stage &&
          b.w !== a.w &&
          a.vx * b.vx + a.vz * b.vz < -0.3 &&
          this.net.medianDeckAt(a.st)
        )
          hard = Math.min(hard, a.soffit, b.soffit);
    // under a roof slab, outside every bore: the floor of the lowest bore beside it (the land between bores with
    // different floors never slopes up to a wall or the next bore - teeth along the lane edge)
    if (!inBore && trench < Infinity && this.slabAt(x, z) !== undefined)
      hard = Math.min(hard, trench);
    if (!owned) hard = Math.min(hard, facedHard);
    const ph = this.plazaHeight(x, z);
    if (ph !== undefined) {
      onMesh = true;
      foot = Math.min(foot, ph - SINK);
    }
    // (and under the paving as its mesh draws it - over a junction's or a road's cells, just under a street running
    // onto it - where that lies lower than the solved field: no land shows through the paving)
    // (never over a deck's soffit: paving drawn up there is the deck's street, the land under it stays below)
    const pd = this.plazaPaving(x, z);
    if (pd !== undefined && pd >= ownedTop - UNDER_PLAZA && !(pd > deckUnder)) {
      onMesh = true;
      foot = Math.min(foot, pd - SINK);
    }
    // (the city street space paved under the roads: the same)
    const ud = this.underDrawn(x, z);
    if (ud !== undefined && ud >= ownedTop - UNDER_PLAZA && !(ud > deckUnder)) {
      onMesh = true;
      foot = Math.min(foot, ud - UNDER_SINK);
    }
    // (a space lanes enclose, `Network.channels`: under its paving and islands, whatever sidewalk a road had there)
    const chan = net.channels.length > 0 ? this.channelAt(x, z) : undefined;
    if (chan) {
      const g = this.channelLevel(chan.c, x, z);
      if (!Number.isNaN(g)) {
        onMesh = true;
        foot = Math.min(foot, g - SINK);
      }
    }
    for (const ji of this.jgrid.at(x, z)) {
      const j = net.junctions[ji];
      // (a mouth's sidewalk corners stand on open land, not between two roads' sidewalks: the land a little way
      // behind them is held down with them, or the bank's edge runs ragged along the sidewalk's back)
      const pad = j.mouth ? CORNER_VERGE : 0;
      if (
        x < j.minX - pad ||
        x > j.maxX + pad ||
        z < j.minZ - pad ||
        z > j.maxZ + pad
      )
        continue;
      if (inPolygon(j.poly, x, z)) {
        const jh = this.junctionHeight(j, x, z);
        if (jh < ownedTop - UNDER_PLAZA) continue;
        onMesh = true;
        foot = Math.min(foot, jh - SINK);
        continue;
      }
      for (const c of j.corners)
        if (
          inPolygon(c.poly, x, z) ||
          (pad > 0 && polygonDistance(c.poly, x, z) < pad)
        ) {
          const jh = this.junctionHeight(j, x, z);
          if (jh >= ownedTop - UNDER_PLAZA)
            foot = Math.min(foot, this.cornerHeight(j, c, x, z) - SINK);
        }
    }
    const between2 =
      side.length === 2 &&
      side[0].vx * side[1].vx + side[0].vz * side[1].vz < -0.3 &&
      side[0].d + side[1].d < BETWEEN_MAX;
    if (between2) {
      // (a narrow strip beside a road a storey higher, too steep for a bank: level with the lower edge, the higher
      // road's slab side drops to it as a face - mesh-ways.ts `slabSkirt`)
      // (a narrow strip, under STRIP_MAX: one plane edge to edge - the 1 m mesh draws anything else as waves)
      const [a, b] = side;
      const dh = Math.abs(a.E - b.E);
      if (a.dp + b.dp < this.stripMax(a, b)) {
        // (a raised planting bed between the two carriageways, `medianBeds`: the plane that far over their edges)
        // (beside the map's own stage ribbon, which draws no slab side down to a lower road: the plane itself -
        // stepped down to the lower edge, a 2 m pit beside the stage where a mouth opens its verge, Vodno 455-460 m)
        const plane =
          (net.stageRibbon && (a.w.stage || b.w.stage)
            ? a.Ep + ((b.Ep - a.Ep) * a.dp) / Math.max(1e-6, a.dp + b.dp)
            : stripHeight(a.Ep, b.Ep, a.dp, b.dp)) + this.bedRise(a, b);
        strip = true;
        cap = Math.min(cap, plane);
        floor = plane;
      } else if (
        dh > STEP_MIN &&
        dh <= STEP_FACE &&
        dh > (a.d + b.d) * STEP_SLOPE
      ) {
        // (no higher than the face the slab side can draw: a taller drop keeps its bank)
        cap = Math.min(cap, Math.min(a.E, b.E));
        floor = Math.min(floor, Math.min(a.E, b.E));
      } else if (!net.carvedLand) {
        // (on a carved hillside, `NetworkDef.carvedLand`, the land between two roads is a spur with its own banks: no
        // pit dug down to road level with its sides standing where the two roads stop facing each other)
        const between = Math.max(a.E, b.E) + BETWEEN_HUMP;
        cap = Math.min(cap, between);
        floor = Math.min(floor, between);
        // (a gore island between a ramp and the road it leaves or joins: graded edge to edge, a shallow dip at most -
        // no 1 m hollow behind the barrier with the slab's side standing over it; the run-out past the finish, 7 650 m)
        if (
          isRampOrLimited(a.w) &&
          isRampOrLimited(b.w) &&
          !(isLimited(a.w) && isLimited(b.w))
        )
          floor = Math.max(
            floor,
            (a.E * b.d + b.E * a.d) / Math.max(1e-3, a.d + b.d) - GORE_DIP,
          );
      }
    }
    // the land beside a junction's paving: its edge's cut / fill slope (a road's daylight), the paving not counting as
    // a road edge would leave the old land standing at its rim (mounds between the arms)
    if (foot === Infinity && !held)
      for (const ji of this.jnear.at(x, z)) {
        const j = net.junctions[ji];
        const P = j.poly;
        if (P.length < 6 || inPolygon(P, x, z)) continue;
        const sides: number[] = [];
        let bd = BETWEEN_MAX;
        let bx = 0;
        let bz = 0;
        for (let k = 0; k < P.length; k += 2) {
          const [ax, az] = [P[k], P[k + 1]];
          const [cx, cz] = [P[(k + 2) % P.length], P[(k + 3) % P.length]];
          const ex = cx - ax;
          const ez = cz - az;
          const l2 = ex * ex + ez * ez || 1;
          const t = Math.max(
            0,
            Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2),
          );
          const d = Math.hypot(ax + ex * t - x, az + ez * t - z);
          if (d < bd) [bd, bx, bz] = [d, ax + ex * t, az + ez * t];
          // (each edge of the outline near by is a side: an island in the paving's notch has paving all round)
          if (d < BETWEEN_MAX && d > 0.01)
            sides.push(ax + ex * t, az + ez * t, d);
        }
        // (on the outline itself too: skipped there, a grid point that fell on it dropped to the land, a pit 3.5 m deep)
        if (bd >= BETWEEN_MAX) continue;
        const E = this.junctionHeight(j, bx, bz);
        if (E < ownedTop - UNDER_PLAZA) continue;
        const dl = j.arms[0].way.tpl.daylight;
        dayCap = Math.min(dayCap, E + bd / dl.cut);
        dayFloor = Math.max(dayFloor, E - bd / dl.fill);
        for (let k = 0; k < sides.length; k += 3)
          around.push({
            d: sides[k + 2],
            E: this.junctionHeight(j, sides[k], sides[k + 1]),
            vx: (sides[k] - x) / sides[k + 2],
            vz: (sides[k + 1] - z) / sides[k + 2],
          });
      }
    if (!between2 && around.length >= 3) {
      // (an island in a junction: roads and junction pavings on every side, none opposite the nearest two - a kerb
      // over its edges)
      const ang = around
        .map((o) => Math.atan2(o.vz, o.vx))
        .sort((p, q) => p - q);
      let gap = ang[0] + 2 * Math.PI - ang[ang.length - 1];
      for (let k = 1; k < ang.length; k++)
        gap = Math.max(gap, ang[k] - ang[k - 1]);
      if (gap < ISLAND_GAP) {
        // (its edges weighted by nearness: a plane across an island between a ramp and the paving below it)
        let sw = 0;
        let se = 0;
        for (const o of around) {
          const wgt = 1 / Math.max(0.25, o.d * o.d);
          sw += wgt;
          se += wgt * o.E;
        }
        const top = se / sw + ISLAND_RISE;
        cap = Math.min(cap, top);
        floor = Math.min(floor, top);
      }
    }
    if (!onMesh && edges.length > 1) {
      // a narrow strip between two roads' edges: one plane edge to edge, or level with the lower edge where too steep
      // for a bank (the higher road's slab side / kerb back drops to it as a face, mesh-ways.ts) - continuous, so the 1
      // m
      // mesh draws no waves
      let a = edges[0];
      for (const e of edges) if (e.d < a.d) a = e;
      let b: (typeof edges)[0] | undefined;
      for (const e of edges)
        if (
          e.w !== a.w &&
          e.vx * a.vx + e.vz * a.vz < -0.3 &&
          (!b || e.d < b.d)
        )
          b = e;
      // (not in a paved gap, `levelGaps`: its land is the paving's level from its whole rim, or the strip's plane
      // ends in a step where it meets the gap's)
      if (
        b &&
        a.d + b.d < this.stripMax(a, b) &&
        Number.isNaN(this.gapLevel(x, z))
      ) {
        // (beside the map's own stage ribbon, which draws no slab side down to a lower road: a plane edge to edge)
        const ribbon = net.stageRibbon && (a.w.stage || b.w.stage);
        return Math.min(
          (ribbon
            ? a.E + ((b.E - a.E) * a.d) / Math.max(1e-6, a.d + b.d)
            : stripHeight(a.E, b.E, a.d, b.d)) + this.bedRise(a, b),
          hard,
          capNear,
        );
      }
    }
    if (verge.length) {
      // two roads' verges meeting from opposite sides: the land runs straight from one pavement edge to the other (the
      // lower verge alone would leave the higher road's edge as a step the 1 m mesh draws as a jagged face)
      let pair: [(typeof verge)[0], (typeof verge)[0]] | undefined;
      for (let a = 0; a < verge.length && !pair; a++)
        for (let b = a + 1; b < verge.length; b++)
          if (
            verge[a].w !== verge[b].w &&
            verge[a].vx * verge[b].vx + verge[a].vz * verge[b].vz < -0.3
          ) {
            pair = [verge[a], verge[b]];
            break;
          }
      if (pair) {
        const [a, b] = pair;
        // (too steep for a bank - a road beside another a storey lower: the strip lies level with the lower edge
        // and the higher road's slab side drops to it as a face, mesh-ways.ts `slabSkirt`)
        foot = Math.min(foot, stripHeight(a.E, b.E, a.d, b.d));
      } else
        for (const v of verge) {
          // a road's verge facing a road a storey lower across a steep strip drops with the strip (the step is the
          // slab side's face at the pavement edge)
          let h = v.h;
          for (const o of side) {
            if (o.vx * v.vx + o.vz * v.vz >= -0.3) continue;
            // (the map's own stage ribbon draws no slab side down to a lower road: its verge keeps a bank, the strip
            // a plane edge to edge - stepped down to the lower road it stood floating over a 2 m pit, Vodno 453-460 m
            // beside the hotel lane)
            const ribbon = net.stageRibbon && v.w.stage;
            if (v.d + o.dp < STRIP_MAX)
              // (a narrow strip: the verge is part of the strip edge to edge)
              h = Math.min(
                h,
                ribbon
                  ? v.E + ((o.Ep - v.E) * v.d) / (v.d + o.dp)
                  : stripHeight(v.E, o.Ep, v.d, o.dp),
              );
            else if (
              !ribbon &&
              v.E - o.E > STEP_MIN &&
              v.E - o.E <= STEP_FACE &&
              v.E - o.E > (v.d + o.d) * STEP_SLOPE
            )
              h = Math.min(h, o.E);
          }
          foot = Math.min(foot, h);
        }
    }
    if (foot < Infinity) return Math.min(foot, hard);
    let h = this.natural(x, z);
    if (!strip) {
      // (a rock face right behind a lane, `rockCuts.stretches` `mouth`: the lane's own bank does not lay it back)
      if (dayCap < h && this.rockFace)
        dayCap += (h - dayCap) * this.rockFace(x, z);
      cap = Math.min(cap, dayCap);
      floor = Math.max(floor, dayFloor, owned ? -Infinity : endFloor);
    }
    // (a gore island, wherever it lies - not only between the two nearest edges: no strip of the old land left
    // between a road's fill slope and the graded island, the far end of the run-out, 7 690 m)
    if (rampNear) {
      const g = this.goreIsland(x, z, this.gorePlane);
      if (g >= 0)
        floor = Math.max(floor, Math.min(cap, this.gorePlane.h - GORE_DIP));
    }
    // (the retained fill behind an abutment wall reaches up to the deck it carries: no gap under its side over the land)
    if (behindCarried && deckUnder < Infinity)
      floor = Math.max(floor, Math.min(deckUnder, cap));
    // (a median running up to a decked median: level edge to edge at the slab's end, its own land MEDIAN_APPROACH off it
    // - no mound standing over the slab, 2 744 m)
    const ma = net.medianApproach(x, z);
    if (ma) {
      const give = (1 - ma.f) * APPROACH_GIVE;
      floor = Math.max(floor, Math.min(cap, ma.h - give));
      cap = Math.min(cap, ma.h + give);
    }
    if (floor > h) h = floor;
    if (cap < h) h = cap;
    // (a paved gap between lanes, `levelGaps`: the land is the paving's level from its rim, no hollow or hump)
    const gap = this.gapLevel(x, z);
    if (!Number.isNaN(gap)) h = gap;
    h = this.shoulderLevel(x, z, h);
    return Math.min(h, hard);
  }

  private shoulderRims?: {
    line: number[];
    width: number;
    hs: number[];
    /** Metres along the line at each point. */
    ss: number[];
    box: [number, number, number, number];
  }[];

  /**
   * The land on an earth shoulder (`NetworkDef.shoulders`): SHOULDER_DIP under the paving's level at the nearest point
   * of its edge line, out to its width, then easing back to the land `h` over SHOULDER_FADE m.
   */
  shoulderLevel(x: number, z: number, h: number): number {
    const list = this.net.shoulders;
    if (!list.length) return h;
    this.shoulderRims ??= list.map(({ line, width }) => {
      const hs: number[] = [];
      const ss: number[] = [0];
      let x0 = Infinity;
      let x1 = -Infinity;
      let z0 = Infinity;
      let z1 = -Infinity;
      const n = line.length / 2;
      for (let k = 0; k < n; k++) {
        const px = line[k * 2];
        const pz = line[k * 2 + 1];
        const a = Math.max(0, k - 1);
        const b = Math.min(n - 1, k + 1);
        const tx = line[b * 2] - line[a * 2];
        const tz = line[b * 2 + 1] - line[a * 2 + 1];
        const l = Math.hypot(tx, tz) || 1;
        // (the paving's level a little in from its edge, on the line's right)
        let y: number | undefined;
        for (const t of [0.25, 0.6, 1.2])
          y ??= this.top(px - (tz / l) * t, pz + (tx / l) * t)?.h;
        hs.push(y ?? NaN);
        if (k)
          ss.push(
            ss[k - 1] + Math.hypot(px - line[k * 2 - 2], pz - line[k * 2 - 1]),
          );
        x0 = Math.min(x0, px);
        x1 = Math.max(x1, px);
        z0 = Math.min(z0, pz);
        z1 = Math.max(z1, pz);
      }
      const r = width + SHOULDER_FADE;
      return {
        line,
        width,
        hs,
        ss,
        box: [x0 - r, x1 + r, z0 - r, z1 + r] as [
          number,
          number,
          number,
          number,
        ],
      };
    });
    for (const sh of this.shoulderRims) {
      const [bx0, bx1, bz0, bz1] = sh.box;
      if (x < bx0 || x > bx1 || z < bz0 || z > bz1) continue;
      const L = sh.line;
      let best = Infinity;
      let lat = 0;
      let ref = NaN;
      let along = 0;
      for (let k = 0; k + 3 < L.length; k += 2) {
        const ax = L[k];
        const az = L[k + 1];
        const tx = L[k + 2] - ax;
        const tz = L[k + 3] - az;
        const l2 = tx * tx + tz * tz;
        const raw = ((x - ax) * tx + (z - az) * tz) / l2;
        // (past the line's ends: no shoulder)
        if (raw < 0 && k === 0) continue;
        if (raw > 1 && k + 4 >= L.length) continue;
        const t = Math.min(1, Math.max(0, raw));
        const d = Math.hypot(x - ax - tx * t, z - az - tz * t);
        if (d >= best) continue;
        best = d;
        // (left of the line's direction: +)
        lat = ((x - ax) * tz - (z - az) * tx) / Math.sqrt(l2);
        ref = sh.hs[k / 2] + (sh.hs[k / 2 + 1] - sh.hs[k / 2]) * t;
        along = sh.ss[k / 2] + (sh.ss[k / 2 + 1] - sh.ss[k / 2]) * t;
      }
      // (a point between the paving's edge and the line fell to the hillside: a pit one terrain cell wide, 3.5 m deep)
      if (lat <= -SHOULDER_SEAM || Number.isNaN(ref)) continue;
      // (eased in and out over its first and last metres, no step across the land at its ends)
      const end = Math.min(along, sh.ss[sh.ss.length - 1] - along);
      const f =
        (1 - smoothstep(sh.width, sh.width + SHOULDER_FADE, lat)) *
        smoothstep(0, SHOULDER_FADE * 2, end);
      if (f <= 0) continue;
      h += (ref - SHOULDER_DIP - h) * f;
    }
    return h;
  }

  private gapRimsBuilding = false;
  private gapRims?: GapRim[];

  /**
   * The land in a paved gap between lanes (`NetworkDef.levelGaps`): the map's own by their `GapSkin`; a channel's fill
   * the road surface at the outline's points (they lie under the ribbons round it), weighted by inverse squared
   * distance; NaN outside every gap.
   */
  private gapLevel(x: number, z: number): number {
    const gaps = this.net.levelGaps;
    if (!gaps.length) return NaN;
    for (const s of this.gapSkins()) if (s.has(x, z)) return s.height(x, z);
    if (!this.gapRims) {
      // (the roads' own surfaces at the rims: a channel's paving is laid from this, it does not count here)
      this.gapRimsBuilding = true;
      this.gapRims = gaps.slice(this.net.pavedGaps.length).map((poly) => {
        const xs: number[] = [];
        const zs: number[] = [];
        const hs: number[] = [];
        // (along each side, not only at the corners: between two corners far apart the paving's edge can stand well
        // over their level, a step at the rim)
        const n = poly.length >> 1;
        for (let k = 0; k < n; k++) {
          const x0 = poly[k * 2];
          const z0 = poly[k * 2 + 1];
          const x1 = poly[((k + 1) % n) * 2];
          const z1 = poly[((k + 1) % n) * 2 + 1];
          const m = Math.max(
            1,
            Math.ceil(Math.hypot(x1 - x0, z1 - z0) / GAP_RIM_STEP),
          );
          for (let q = 0; q < m; q++) {
            const x = x0 + ((x1 - x0) * q) / m;
            const z = z0 + ((z1 - z0) * q) / m;
            const h = this.top(x, z)?.h;
            if (h === undefined) continue;
            xs.push(x);
            zs.push(z);
            hs.push(h);
          }
        }
        const tight =
          this.net.channels.some((c) => c.fill.includes(poly)) &&
          Math.max(...hs) - Math.min(...hs) > GAP_RIM_UNEVEN;
        return { poly, xs, zs, hs, tight };
      });
      this.gapRimsBuilding = false;
    }
    for (const g of this.gapRims) {
      if (!g.hs.length || !inPolygon(g.poly, x, z)) continue;
      return rimLevel(g, x, z);
    }
    return NaN;
  }

  private skins?: GapSkin[];
  private skinsBuilding = false;

  /** The surface of each gap the map paves between lanes (`Network.pavedGaps`), in their order. */
  gapSkins(): GapSkin[] {
    if (this.skins) return this.skins;
    // (a lot's rim lies on the land without it)
    if (this.skinsBuilding) return [];
    this.skinsBuilding = true;
    const lots = new Set(this.net.pavedLots);
    this.skins = this.net.pavedGaps.map(
      (poly) =>
        new GapSkin(
          poly,
          (x, z) => {
            const t = this.top(x, z);
            return t?.surface === 'tarmac' ? t.h : undefined;
          },
          lots.has(poly) ? (x, z) => this.ground(x, z) : undefined,
        ),
    );
    this.skinsBuilding = false;
    // (heights asked for meanwhile are the land's without the lots)
    this.forget();
    return this.skins;
  }

  /** (x, z) lies on a car park (`NetworkDef.pavedLots`): no kerb, sidewalk or corner of a street there. */
  onLot(x: number, z: number): boolean {
    return !!this.lotAt(x, z);
  }

  private lotAt(x: number, z: number): GapSkin | undefined {
    if (!this.net.pavedLots.length) return undefined;
    for (const s of this.gapSkins()) if (s.landAt && s.has(x, z)) return s;
    return undefined;
  }

  /** (x, z) lies on such a gap's asphalt: a lane's edge meets it flush. */
  gapPaved(x: number, z: number): boolean {
    return this.gapSkins().some((s) => s.has(x, z));
  }

  /** The widest strip drawn as one plane between these two edges: wider across a raised planting bed (`medianBeds`). */
  private stripMax(a: { w: Way; k: number }, b: { w: Way }): number {
    return this.bedRise(a, b) > 0 ? BED_STRIP_MAX : STRIP_MAX;
  }

  /** A raised planting bed (`medianBeds`) between the stage road and its other carriageway: its rise there, else 0. */
  private bedRise(a: { w: Way; k: number }, b: { w: Way }): number {
    return (a.w.stage && b.w.corr) || (a.w.corr && b.w.stage)
      ? this.net.medianBedRise(a.w, a.k)
      : 0;
  }

  /**
   * Sample k of a carriageway `w` (the stage road or its other carriageway) lies on a deck, and the point (`p`, beside
   * it) lies between it and the other carriageway on the ground, both edges within STRIP_MAX.
   */
  private besideGroundTwin(
    w: Way,
    k: number,
    p: Projection,
    near: NearWays,
  ): boolean {
    if (!w.stage && !w.corr) return false;
    const ut = Math.abs(p.t);
    for (const [qi, q] of near) {
      const o = this.net.ways[qi];
      if (o === w || (o.stage ? !w.corr : !(o.corr && w.stage))) continue;
      const ko = q.f < 0.5 ? q.i : q.i + 1;
      if (o.st[ko] !== ST_GROUND) continue;
      const uo = Math.abs(q.t);
      const footO = q.t >= 0 ? o.sec.footL : o.sec.footR;
      if (uo < footO || uo - footO > STRIP_MAX) continue;
      // (between the two: their lines further apart than either is from the point)
      const d = Math.hypot(w.al.x[k] - o.al.x[ko], w.al.z[k] - o.al.z[ko]);
      if (d > 0.75 * (ut + uo)) return true;
    }
    return false;
  }

  /** Top of a tunnel's roof slab at (x, z) (the street level over the trench), undefined off every slab. */
  slabAt(x: number, z: number): number | undefined {
    let out: number | undefined;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (!w.slab || this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : p.i + 1;
      if (w.st[k] !== ST_TUNNEL) continue;
      const footW = p.t >= 0 ? w.sec.footL : w.sec.footR;
      if (Math.abs(p.t) > footW + w.tpl.daylight.wallOffset + SLAB_REACH)
        continue;
      // (only between bore samples: past the portal the next sample has no roof)
      const j = Math.min(w.al.n - 1, p.i + 1);
      const a = w.st[p.i] === ST_TUNNEL ? w.slab[p.i] : w.slab[j];
      const b = w.st[j] === ST_TUNNEL ? w.slab[j] : w.slab[p.i];
      const h = a + (b - a) * p.f;
      out = out === undefined ? h : Math.max(out, h);
    }
    return out;
  }

  /**
   * On kept land (`NetworkDef.stageKept`: the ground is not the network's): how far the drawn land at (x, z), standing
   * at `land`, drops to stay under the network's paving there. Paving far off its level (a deck) cuts nothing.
   */
  coverSink(x: number, z: number, land: number): number {
    const h = Math.min(
      this.top(x, z)?.h ?? Infinity,
      this.junctionPaving(x, z) ?? Infinity,
    );
    if (Math.abs(h - land) > COVER_REACH) return 0;
    return Math.max(0, land - h + SLAB_SINKS.asphalt);
  }

  /**
   * The tunnel bore over (x, z), for the tunnel echo (World.tunnelAt): its way and sample, arc length along it, the
   * roof's height and the distance to each of its walls (m). The way nearest its centre where bores lie side by side;
   * undefined in the open or past a portal.
   */
  boreAt(
    x: number,
    z: number,
  ):
    | {
        w: Way;
        k: number;
        along: number;
        slab: number;
        wallL: number;
        wallR: number;
      }
    | undefined {
    let out:
      | {
          w: Way;
          k: number;
          along: number;
          slab: number;
          wallL: number;
          wallR: number;
        }
      | undefined;
    let best = Infinity;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (!w.slab || this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      if (w.st[k] !== ST_TUNNEL || Math.abs(p.t) >= best) continue;
      // (t > 0 = the left side, as the sections)
      const wallL = w.sec.footL + wallOff(w, k, 0) - p.t;
      const wallR = w.sec.footR + wallOff(w, k, 1) + p.t;
      if (wallL < 0 || wallR < 0) continue;
      const j = Math.min(w.al.n - 1, p.i + 1);
      best = Math.abs(p.t);
      out = {
        w,
        k,
        along: w.al.s[p.i] + (w.al.s[j] - w.al.s[p.i]) * p.f,
        slab: w.slab[k],
        wallL,
        wallR,
      };
    }
    return out;
  }

  /**
   * The way under another road's deck at (x, z) when height y lies between its surface and the deck (an overpass,
   * World.tunnelAt; the car or a chase camera over it): the highest such way, as boreAt; `covered` tells for any sample
   * of that way whether a surface stands over it (more than `clear` m up).
   */
  overpassAt(
    x: number,
    y: number,
    z: number,
    clear = 3,
  ):
    | {
        w: Way;
        k: number;
        along: number;
        wallL: number;
        wallR: number;
        covered: (i: number) => boolean;
      }
    | undefined {
    const net = this.net;
    const covered = (w: Way, i: number): boolean =>
      (this.top(w.al.x[i], w.al.z[i])?.h ?? -Infinity) >
      net.surfaceAt(w, i, 0, 0) + clear;
    // (the road under y: its surface at most half a metre over it, the highest where ways stack)
    let under: { w: Way; p: Projection; k: number; h: number } | undefined;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = net.ways[wi];
      if (this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      if (w.sec.footL + wallOff(w, k, 0) - p.t < 0) continue;
      if (w.sec.footR + wallOff(w, k, 1) + p.t < 0) continue;
      const h = net.surfaceAt(w, p.i, p.f, p.t);
      if (h <= y + 0.5 && (!under || h > under.h)) under = { w, p, k, h };
    }
    if (!under) return undefined;
    // (asked after the walk: `top` refills the shared nearestFoot map)
    const { w, p, k } = under;
    const topAt = (d: number): number =>
      this.top(x + w.al.tx[k] * d, z + w.al.tz[k] * d)?.h ?? -Infinity;
    let deck = topAt(0);
    // (the seam between two decks side by side: still under the bridge)
    if (deck <= under.h + clear) deck = Math.min(topAt(-1.5), topAt(1.5));
    if (deck <= y || deck <= under.h + clear) return undefined;
    const j = Math.min(w.al.n - 1, p.i + 1);
    return {
      w,
      k,
      along: w.al.s[p.i] + (w.al.s[j] - w.al.s[p.i]) * p.f,
      wallL: w.sec.footL + wallOff(w, k, 0) - p.t,
      wallR: w.sec.footR + wallOff(w, k, 1) + p.t,
      covered: (i) => covered(w, i),
    };
  }

  /**
   * The road slab cut (world/road-slab.ts rules, v2 sections): how far the DRAWN terrain sinks at (x, z) - physics keeps
   * `ground`. Under a paved way's pavement and a junction's paving the cut reaches `SLAB_SINKS.asphalt` over the first
   * SINK_RAMP m inside the edge (the 1 m mesh dips under the road, not beside it); just past a kerbless edge the verge
   * lies EDGE_DROP lower, easing back over EDGE_EASE m, so the slab's side (the skirt, v2/mesh-ways.ts) shows. Not
   * under
   * decks (no ground there).
   */
  meshSink(x: number, z: number): number {
    const kept = this.kept?.sink;
    if (!kept) return this.sinkAt(x, z);
    const o = kept.slot(x, z);
    return kept.has(o, x, z)
      ? kept.v[o + 2]
      : kept.keep(o, x, z, this.sinkAt(x, z));
  }

  private sinkAt(x: number, z: number): number {
    let sink = 0;
    // only the ways at ground level cut it: a lane passing under another way (its footprint over (x, z), metres higher)
    // lies below the ground the upper one owns
    const cand: [Way, Projection, number][] = [];
    let top = -Infinity;
    // (the lowest deck pavement over (x, z): the land raised to a coping below never comes up through it)
    let deck = Infinity;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w.internal || this.beyondEnds(w, p, x, z)) continue;
      if (w.stage && this.net.stageKept) continue;
      const k = p.f < 0.5 ? p.i : p.i + 1;
      if (w.st[k] === ST_DECK) {
        if (Math.abs(p.t) <= (p.t >= 0 ? w.sec.paveL : w.sec.paveR))
          deck = Math.min(deck, this.net.surfaceAt(w, p.i, p.f, p.t));
        continue;
      }
      const L = w.al.length;
      if (p.s < w.cut0 - 0.01 || p.s > L - w.cut1 + 0.01) continue;
      const h = this.net.surfaceAt(w, p.i, p.f, p.t);
      if (Math.abs(p.t) <= (p.t >= 0 ? w.sec.footL : w.sec.footR))
        top = Math.max(top, h);
      if (w.st[k] !== ST_TUNNEL && w.tpl.pave !== 'terrain')
        cand.push([w, p, h]);
    }
    sink = Math.max(sink, this.wallCut(x, z));
    sink = Math.max(sink, this.stepCut(x, z, cand));
    // (the edges the point lies just outside of: [distance past the kerb back, edge height])
    const holds: [number, number][] = [];
    // (holds reaching past a kerb only for the street space: not onto another road's pavement)
    const far: [number, number][] = [];
    let onWay = false;
    for (const [w, p, h] of cand) {
      if (h < top - UNDER_DROP) continue;
      const left = p.t >= 0;
      const gore = goreAt(w, p.i, p.f, left);
      const pave = left ? w.sec.paveL : w.sec.paveR;
      const e = Math.abs(p.t) - Math.max(pave, gore?.u ?? 0);
      // (a street paved on to the stage road's barrier (`plainSide`): the land rises to the other road behind that
      // barrier, a terrain cell of it never through the paving in front)
      if (
        gore &&
        Math.abs(p.t) > pave - 0.5 &&
        e < EDGE_HOLD &&
        w.gore?.median?.[p.i] === 1
      )
        sink = Math.max(sink, this.ground(x, z) - (gore.h - EDGE_UNDER));
      if (e < 0) {
        onWay = true;
        sink = Math.max(
          sink,
          Math.min(1, -e / SINK_RAMP) * (w.tpl.sink ?? SLAB_SINKS.asphalt),
        );
      } else {
        // just outside the edge (under its kerb / sidewalk, or the shoulder) the drawn land stays under the edge, so no
        // 1 m terrain cell rises over the pavement from a vertex beside it (grass along the gutters)
        const els = left ? w.sec.left : w.sec.right;
        const kerbW = els[0]?.kind === 'kerb' ? els[0].w : 0;
        const held = this.under
          ? (left ? w.sec.footL : w.sec.footR) - pave + EDGE_HOLD_CITY
          : kerbW + EDGE_HOLD;
        if (e <= held) {
          // (past a gore wedge: its outer edge is the host's, at the host's height)
          const edgeH =
            gore && gore.u > pave
              ? gore.h
              : this.net.surfaceAt(w, p.i, p.f, p.t - Math.sign(p.t) * e);
          (e <= kerbW + EDGE_HOLD ? holds : far).push([
            Math.max(0, e - kerbW),
            edgeH,
          ]);
        }
      }
      if (e < 0) continue;
      // (a gravel edge thins out into the verge: no slab side, no drop)
      if (
        e < EDGE_EASE &&
        w.tpl.pave !== 'gravel' &&
        (left ? w.sec.left : w.sec.right)[0]?.kind !== 'kerb'
      )
        sink = Math.max(sink, EDGE_DROP * (1 - e / EDGE_EASE));
    }
    if (!onWay) holds.push(...far);
    if (holds.length) {
      // the land stays under the edge it lies beside; between two edges under the plane from one to the other (the
      // higher edge keeps its own verge, no dip to the lower neighbour right at it)
      holds.sort((p0, p1) => p0[0] - p1[0]);
      const [ea, ha] = holds[0];
      const hold =
        holds.length > 1
          ? ha + ((holds[1][1] - ha) * ea) / Math.max(1e-3, ea + holds[1][0])
          : ha;
      sink = Math.max(sink, this.ground(x, z) - (hold - EDGE_UNDER));
    }
    for (const ji of this.jgrid.at(x, z)) {
      const j = this.net.junctions[ji];
      // (EDGE_HOLD round its box: a corner of the paving is held as its edges are)
      if (
        x < j.minX - EDGE_HOLD ||
        x > j.maxX + EDGE_HOLD ||
        z < j.minZ - EDGE_HOLD ||
        z > j.maxZ + EDGE_HOLD
      )
        continue;
      if (unpaved(j)) continue;
      if (!inPolygon(j.poly, x, z)) {
        // (just outside the plaza: the land stays under its paving, as beside a way's edge)
        if (polygonDistance(j.poly, x, z) <= EDGE_HOLD)
          sink = Math.max(
            sink,
            this.ground(x, z) - (this.junctionHeight(j, x, z) - EDGE_UNDER),
          );
        continue;
      }
      let e = Math.abs(polygonDistance(j.poly, x, z));
      // (where a road joins it the paving runs on: only the road's own sides count there)
      for (const arm of j.arms) {
        if (arm.way.internal || arm.way.tpl.pave === 'terrain') continue;
        const rx = x - arm.ox;
        const rz = z - arm.oz;
        const past = arm.cut - (rx * arm.dx + rz * arm.dz);
        const l = rx * arm.dz - rz * arm.dx;
        if (past > SINK_RAMP || past < -SINK_RAMP) continue;
        e = Math.max(e, Math.min(arm.hwL - l, l + arm.hwR));
      }
      sink = Math.max(sink, Math.min(1, e / SINK_RAMP) * SLAB_SINKS.asphalt);
    }
    // (a gap's asphalt is a slab as the lanes round it: under its lowest point a terrain cell out, no 1 m triangle comes
    // through where two lanes round it lie at different heights)
    for (const g of this.gapSkins())
      if (g.has(x, z))
        sink = Math.max(
          sink,
          this.ground(x, z) - g.lowest(x, z, 1) + SLAB_SINKS.asphalt,
        );
    for (const pf of this.plazaFields) {
      const pl = pf.pl;
      if (
        x < pl.minX - PLAZA_EASE ||
        x > pl.maxX + PLAZA_EASE ||
        z < pl.minZ - PLAZA_EASE ||
        z > pl.maxZ + PLAZA_EASE
      )
        continue;
      if (inPolygon(pl.area, x, z)) {
        // (the land stays a slab's depth under the paving drawn here, a road cell's too: the coarse terrain mesh
        // never bulges through it between its vertices)
        const drawn = this.plazaDrawn(x, z, 0);
        if (drawn !== undefined)
          sink = Math.max(
            sink,
            this.ground(x, z) - (drawn - SLAB_SINKS.asphalt),
          );
        if (this.plazaHeight(x, z) === undefined) continue;
        const e = polygonDistance(pl.area, x, z);
        sink = Math.max(sink, Math.min(1, e / SINK_RAMP) * SLAB_SINKS.asphalt);
        continue;
      }
      // (just outside the plaza: the land stays under its rim, as beside a way's edge - out to the street ends cut back
      // to the first sample outside it; past a 1 m cell it eases back up to the land over PLAZA_EASE m, a gentle slope,
      // no toothed trench where the rim runs across the grid)
      const e = polygonDistance(pl.area, x, z);
      if (e > PLAZA_EASE) continue;
      const rim = this.plazaRim(pf, x, z);
      if (rim !== undefined)
        sink = Math.max(
          sink,
          (this.ground(x, z) - (rim - EDGE_UNDER)) *
            Math.min(1, (PLAZA_EASE - e) / (PLAZA_EASE - 1)),
        );
    }
    // a bank right at the survey paving's outline: a 1 m terrain cell across the edge stands up through the paving in
    // saw teeth unless its corners outside lie under that edge too (drawn land only; physics keeps the bank)
    const bank = onWay ? undefined : this.outlineBank(x, z);
    if (bank !== undefined) sink = Math.max(sink, bank);
    // under the paving a wall carrying a street's edge reaches on with to that street (mesh-base.ts CAP_REACH): the
    // drawn
    // land no higher than it, never coming through it in grass patches (Cypress Hills St, 1 990 m)
    const pad = this.carriedPad(x, z);
    if (pad !== undefined) sink = Math.max(sink, this.ground(x, z) - pad);
    // under a cut wall's coping past the WALL_CELL band: the drawn land up at the retained earth (physics keeps its
    // setback trench), so no 1 m mesh triangle dips from the earth behind the coping into the trench (stairs along
    // the wall's back)
    if (sink <= 0) {
      const up = this.copingLand(x, z);
      if (up !== undefined) {
        // (never up through a deck's paving, nor the survey's street paving in the same cells)
        const street = this.underDrawn(x, z) ?? this.outlineEdge(x, z);
        return Math.min(
          0,
          this.ground(x, z) -
            Math.min(
              up,
              deck - SLAB_SINKS.asphalt,
              (street ?? Infinity) - UNDER_SINK,
            ),
        );
      }
    }
    return sink;
  }

  /** Ways with walls carrying a street's edge, by the box their cap's paving can reach (`carriedPad`). */
  private carriedGrid?: Grid<number>;

  /**
   * The highest the drawn land may stand at (x, z) where it lies behind a cut wall carrying a street's edge, out to
   * where that wall's paving can reach (CARRIED_PAD past the wall line): just under the paving's top (the wall's top
   * + its coping).
   */
  private carriedPad(x: number, z: number): number | undefined {
    if (!this.carriedGrid) {
      const g = (this.carriedGrid = new Grid<number>(16));
      for (const w of this.net.ways) {
        if (w.internal) continue;
        const r =
          Math.max(w.sec.footL, w.sec.footR) +
          w.tpl.daylight.wallOffset +
          maxVerge(w) +
          CARRIED_PAD +
          1;
        for (const side of [0, 1] as const)
          for (let i = 0; i < w.al.n; i++) {
            if (w.wall[side][i] !== WALL_CUT || !w.wallCarried[side][i])
              continue;
            g.add(
              w.index,
              w.al.x[i] - r,
              w.al.z[i] - r,
              w.al.x[i] + r,
              w.al.z[i] + r,
            );
          }
      }
    }
    const ids = this.carriedGrid.at(x, z);
    if (!ids.length) return undefined;
    let out: number | undefined;
    for (const [wi, p] of this.nearest(x, z)) {
      if (!ids.includes(wi)) continue;
      const w = this.net.ways[wi];
      if (this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : p.i + 1;
      if (w.st[k] !== ST_GROUND) continue;
      const side = p.t >= 0 ? 0 : 1;
      if (w.wall[side][k] !== WALL_CUT || !w.wallCarried[side][k]) continue;
      if (w.wallLane[side][k]) continue;
      const wo = wallOff(w, k, side);
      const d = Math.abs(p.t) - (side === 0 ? w.sec.footL : w.sec.footR);
      if (d < wo + WALL_CELL || d > wo + CARRIED_PAD) continue;
      const top = retainedTop(w, side, p) + CARRIED_UNDER;
      // (not under a road standing higher than the paving out there: its own slab holds the land - Metropolitan
      // Avenue's wall below the stage road at 6 260 m)
      if (this.pavedByOther(x, z, top + 50.5, w, 1.5, 50)) continue;
      out = out === undefined ? top : Math.min(out, top);
    }
    return out;
  }

  /**
   * The top of a cut wall (not a lane's or a wing's) that (x, z) lies behind, out to `reach` past its face,
   * with a street or sidewalk just behind at that top: the city street space's level there where nothing is drawn
   * (mesh-street-space.ts `streetSpacePoints`), whether or not the wall carries a street's edge. Only once the walls
   * are decided.
   */
  cutWallTop(
    x: number,
    z: number,
    reach = UNDER_WALL_REACH,
  ): number | undefined {
    let out: number | undefined;
    for (const [wi, p] of this.nearest(x, z)) {
      const w = this.net.ways[wi];
      if (w.internal || this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : p.i + 1;
      if (w.st[k] !== ST_GROUND) continue;
      const side = p.t >= 0 ? 0 : 1;
      if (w.wall[side][k] !== WALL_CUT || w.wallLane[side][k]) continue;
      if (w.wallWing[side][k]) continue;
      const wo = wallOff(w, k, side);
      const d = Math.abs(p.t) - (side === 0 ? w.sec.footL : w.sec.footR);
      if (d < wo || d > wo + reach) continue;
      const top = retainedTop(w, side, p);
      // (only where a street or sidewalk just behind lies at that top: the paving runs on level to the coping)
      const sg = side === 0 ? 1 : -1;
      const nx = w.al.tz[k] * sg;
      const nz = -w.al.tx[k] * sg;
      let level = false;
      for (let o = 0.5; o <= UNDER_WALL_LOOK && !level; o += 0.5) {
        const hit = this.top(x + nx * o, z + nz * o);
        level =
          !!hit &&
          hit.surface !== 'grass' &&
          Math.abs(hit.h - top) < UNDER_WALL_LEVEL;
      }
      if (!level) continue;
      out = out === undefined ? top : Math.min(out, top);
    }
    return out;
  }

  /** The retained earth's level over (x, z) where it lies under a cut wall's coping, past the WALL_CELL band. */
  private copingLand(x: number, z: number): number | undefined {
    let out: number | undefined;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w.internal || this.beyondEnds(w, p, x, z)) continue;
      const L = w.al.length;
      if (p.s < w.cut0 || p.s > L - w.cut1) continue;
      const k = p.f < 0.5 ? p.i : p.i + 1;
      if (w.st[k] !== ST_GROUND) continue;
      const side = p.t >= 0 ? 0 : 1;
      if (w.wall[side][k] !== WALL_CUT || w.wallLane[side][k]) continue;
      const wo = wallOff(w, k, side);
      const d = Math.abs(p.t) - (side === 0 ? w.sec.footL : w.sec.footR);
      if (d < wo + WALL_CELL || d >= wo + WALL_SETBACK) continue;
      const top = retainedTop(w, side, p) - 0.15;
      out = out === undefined ? top : Math.min(out, top);
    }
    return out;
  }

  /**
   * (x, z) on a cut wall's top (its face out to the coping's back edge, mesh-base.ts WALL_BACK, + `pad`) or a fill
   * wall's
   * face: no tree or bush stands there (they stood rooted in the grey coping, 6 750 m).
   */
  onWallTop(x: number, z: number, pad = 0): boolean {
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w.internal || this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : p.i + 1;
      const left = p.t >= 0;
      const wt = w.wall[left ? 0 : 1][k];
      if (wt !== WALL_CUT && wt !== WALL_FILL) continue;
      const tf =
        (left ? w.sec.footL : w.sec.footR) + wallOff(w, k, left ? 0 : 1);
      const u = Math.abs(p.t);
      if (u < tf - pad) continue;
      // (the face and its coping; the cap behind it only where it shows - the land behind lies below the wall's top - a
      // tree rooted in the grass level with the coping stands on the rim, 2 430 m)
      if (u <= tf + (wt === WALL_CUT ? WALL_COPING_KEEP : 0) + pad) return true;
      if (
        wt === WALL_CUT &&
        u <= tf + WALL_TOP_BACK + pad &&
        this.ground(x, z) < retainedTop(w, left ? 0 : 1, p) - 0.3
      )
        return true;
    }
    return false;
  }

  /**
   * The drawn terrain's cut at the walls (`WALL_CELL`): a point within the band on a wall's high side (behind a cut
   * wall's face, in front of a fill wall's, inside a deck's side over the land under it) drops to the land on its low
   * side (a cut wall's road-side ground, the land at a fill wall's foot or beside the deck). Physics keeps `ground`.
   */
  wallCut(x: number, z: number): number {
    let cut = 0;
    let h = NaN;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w.internal || this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : p.i + 1;
      const left = p.t >= 0;
      if (w.st[k] === ST_TUNNEL) continue;
      const footW = left ? w.sec.footL : w.sec.footR;
      const u = Math.abs(p.t);
      const sg = left ? 1 : -1;
      const nx = w.al.tz[k] * sg;
      const nz = -w.al.tx[k] * sg;
      let low: number;
      if (w.st[k] === ST_DECK) {
        // a deck's side: the land under it (held up to the soffit, out to DECK_HOLD past the side) drops near the edge
        // to the land beside it
        if (u > footW + DECK_HOLD || u < footW - WALL_CELL) continue;
        const out = footW + DECK_HOLD + 0.6 - u;
        low = this.ground(x + nx * out, z + nz * out, w);
      } else {
        const wt = w.wall[left ? 0 : 1][k];
        if (wt !== WALL_CUT && wt !== WALL_FILL) continue;
        const tf = footW + wallOff(w, k, left ? 0 : 1);
        if (wt === WALL_CUT) {
          if (u < tf || u > tf + WALL_CELL) continue;
          low = this.net.surfaceAt(w, p.i, p.f, left ? footW : -footW);
        } else {
          // (not under the road's own pavement: only the drawn verge / fill between it and the face)
          // (the whole strip from the pavement edge: it lies under the wall's concrete bed, `mesh-walls.ts` walls)
          if (u > tf || u <= fillBedFrom(w, left)) continue;
          const out = tf + 0.6 - u;
          low = this.ground(x + nx * out, z + nz * out, w);
        }
      }
      if (Number.isNaN(h)) h = this.ground(x, z);
      cut = Math.max(cut, h - low);
    }
    return cut;
  }

  /**
   * The drawn terrain under a pavement edge (kerbed or not) that stands over lower land (a step, `STEP_SLOPE`): within
   * STEP_CELL inside the edge (WALL_CELL outside it, on open land) it drops to the land just outside, so no 1 m mesh
   * triangle bridges the step in front of the slab side's face (it lies hidden under the pavement). Physics keeps
   * `ground`.
   */
  /** (x, z) lies within a tunnel bore's footprint or the gap between two bores (`BORE_GAP`): under a slab. */
  overBore(x: number, z: number): boolean {
    for (const [wi, p] of this.nearest(x, z)) {
      const w = this.net.ways[wi];
      if (this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : p.i + 1;
      if (w.st[k] !== ST_TUNNEL) continue;
      if (Math.abs(p.t) <= (p.t >= 0 ? w.sec.footL : w.sec.footR) + BORE_GAP)
        return true;
    }
    return false;
  }

  /** (x, z) lies under a deck (within its foot and parapet). */
  private underDeck(x: number, z: number): boolean {
    for (const [wi, p] of this.nearest(x, z)) {
      const w = this.net.ways[wi];
      if (this.beyondEnds(w, p, x, z)) continue;
      const k = p.f < 0.5 ? p.i : p.i + 1;
      if (w.st[k] !== ST_DECK) continue;
      if (Math.abs(p.t) <= (p.t >= 0 ? w.sec.footL : w.sec.footR) + DECK_REACH)
        return true;
    }
    return false;
  }

  private stepCut(
    x: number,
    z: number,
    cand: [Way, Projection, number][],
  ): number {
    let cut = 0;
    // (outside a face only on open land: never on any road's pavement or kerb)
    const paved = cand.some(([w, p]) => {
      const lf = p.t >= 0;
      const els = lf ? w.sec.left : w.sec.right;
      return (
        Math.abs(p.t) <=
        Math.max(
          (lf ? w.sec.paveL : w.sec.paveR) +
            (els[0]?.kind === 'kerb' ? els[0].w : 0),
          goreAt(w, p.i, p.f, lf)?.u ?? 0,
        )
      );
    });
    for (const [w, p] of cand) {
      const left = p.t >= 0;
      // (the step's face: the pavement edge, or a kerb's back)
      const els = left ? w.sec.left : w.sec.right;
      const pave =
        (left ? w.sec.paveL : w.sec.paveR) +
        (els[0]?.kind === 'kerb' ? els[0].w : 0);
      const e = pave - Math.abs(p.t);
      if (e < (paved ? 0 : -WALL_CELL) || e > STEP_CELL) continue;
      if (goreAt(w, p.i, p.f, left)) continue;
      const k = p.f < 0.5 ? p.i : p.i + 1;
      const sg = left ? 1 : -1;
      const nx = w.al.tz[k] * sg;
      const nz = -w.al.tx[k] * sg;
      // (the land `off` m beyond the edge; each vertex samples its own point, so the cut does not hang on which vertex
      // of a station asked first - the terrain worker and the page build the same tiles)
      const beside = (off: number): number => {
        const o = e + off;
        return this.ground(x + nx * o, z + nz * o);
      };
      // (low land under a deck is the deck's: its parapet and abutment stand there, the land at the edge stays up - the
      // other carriageway beside the parkway's skewed deck end over Forest Park Drive, 4 310 m)
      const o0 = e + Math.max(-e, 0) + 0.5;
      if (this.underDeck(x + nx * o0, z + nz * o0)) continue;
      let low = beside(Math.max(-e, 0) + 0.5);
      const h = this.ground(x, z);
      if (e < 0) {
        // (just outside the face: land still at the edge's height that steps down further out - a drop of STEP_MIN
        // within 0.5 m, not a bank - also drops, so the face reaches the low land instead of a ridge of 1 m mesh teeth)
        if (h - low < STEP_MIN) continue;
        low = Math.min(low, beside(-e + 1));
        if (h - low < STEP_MIN) continue;
      }
      const edge = this.net.surfaceAt(w, p.i, p.f, left ? pave : -pave);
      if (edge - low < STEP_MIN) continue;
      cut = Math.max(cut, Math.min(h - low, STEP_FACE));
    }
    // (over a tunnel bore the land is the slab's roof: never cut down towards the bore floor)
    if (cut > 0 && this.overBore(x, z)) return 0;
    return cut;
  }

  /** The element at lateral u on one side is drawn as a mesh (the terrain sinks under it). */
  private meshed(w: Way, u: number, left: boolean): boolean {
    const sec = w.sec;
    const pave = left ? sec.paveL : sec.paveR;
    if (u <= pave) return w.tpl.pave !== 'terrain';
    let acc = pave;
    for (const e of left ? sec.left : sec.right) {
      if (u <= acc + e.w) return e.mat !== 'terrain';
      acc += e.w;
    }
    return false;
  }

  /** Surface id of way `w` at lateral t / arc length s. */
  private surfaceOf(w: Way, s: number, t: number): SurfaceId {
    const sec = w.sec;
    const left = t >= 0;
    const u = Math.abs(t);
    const pave = left ? sec.paveL : sec.paveR;
    if (u <= pave) {
      for (const line of sec.paint) {
        const half = line.w / 2 + (line.double ? 0.11 : 0);
        if (Math.abs(t - line.t) > half) continue;
        if (line.dash && s % 12 > 3) continue;
        return 'paint';
      }
      return w.st[Math.min(w.al.n - 1, Math.round(s / 2))] === ST_DECK &&
        w.tpl.surface === 'asphalt_city'
        ? 'concrete'
        : w.tpl.surface;
    }
    let acc = pave;
    for (const e of left ? sec.left : sec.right) {
      if (u <= acc + e.w) return e.surface;
      acc += e.w;
    }
    return 'grass';
  }

  private hits: TopHit[] = [];
  /**
   * Drivable surfaces at (x, z): every way section (decks and tunnel floors included), junction paving and sidewalk
   * corners. Returns the highest at or below `maxY` + 0.6 (a probe from the car), or the highest of all for Infinity;
   * undefined off every road.
   */
  /**
   * Water standing in a surveyed stage's holes and low spots at (x, z) on ground `wet` 0..1 (m deep, relief.ts
   * `waterAt`), on its gravel and shoulders; undefined off such a stage (the seeded puddles there, puddles.ts).
   */
  holeWater(x: number, z: number, wet: number): number | undefined {
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      const rel = w.relief;
      if (!rel || this.beyondEnds(w, p, x, z)) continue;
      const pv = p.t >= 0 ? w.sec.paveL : w.sec.paveR;
      const u = Math.abs(p.t);
      // (out over the shoulder as far as the low spots reach, relief.ts LOW_OUT)
      if (u > pv + LOW_OUT) continue;
      const kk = scaleAt(w, p.i, p.f);
      const uw = u <= pv ? u * kk : pv * kk + (u - pv);
      return rel.r.waterAt(p.s * rel.k, p.t >= 0 ? uw : -uw, wet);
    }
    return undefined;
  }

  /** Where (x, z) is on a surveyed stage's gravel: metres along and left, to the edge, its driven line, its direction. */
  surveyedAt(x: number, z: number) {
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      const rel = w.relief;
      if (!rel || this.beyondEnds(w, p, x, z)) continue;
      const pv = p.t >= 0 ? w.sec.paveL : w.sec.paveR;
      if (Math.abs(p.t) >= pv) continue;
      const k = scaleAt(w, p.i, p.f);
      return {
        v: p.s,
        t: p.t * k,
        edge: (pv - Math.abs(p.t)) * k,
        line: rel.r.lineAt(p.s * rel.k),
        tx: w.al.tx[p.i],
        tz: w.al.tz[p.i],
      };
    }
    return undefined;
  }

  top(x: number, z: number, maxY = Infinity): TopHit | undefined {
    const net = this.net;
    let best: TopHit | undefined;
    let bestRank = -1;
    // the highest surface; where two sections overlap at grade (a ramp's merge end on the road it joins) the higher
    // ranked one within half a metre wins
    const consider = (
      h: number,
      surface: SurfaceId,
      nx: number,
      ny: number,
      nz: number,
      rank: number,
    ) => {
      if (maxY !== Infinity && h > maxY + 0.6) return;
      // (a verge yields only to paving level with it, within VERGE_YIELD: never drops a wheel to street paving below)
      const win =
        rank === VERGE_RANK || bestRank === VERGE_RANK ? VERGE_YIELD : 0.5;
      if (
        !best ||
        h > best.h + win ||
        (h > best.h && rank >= bestRank) ||
        (h > best.h - win && rank > bestRank)
      ) {
        best = { h, surface, nx, ny, nz };
        bestRank = rank;
      }
    };
    // (only a way whose section holds the point counts: the footprint grid lists every one that may; a footpath's
    // bed only where no road's section does, `Template.footpath`: a trail meeting a road never lifts its pavement)
    const near = this.nearestFoot(x, z);
    let foot = false;
    for (let pass = 0; pass < (foot ? 2 : 1) && !(pass && best); pass++)
      for (const [wi, p] of near) {
        const w = net.ways[wi];
        if (w.stage && net.stageKept) continue;
        if (!!w.tpl.footpath !== (pass === 1)) {
          foot ||= !pass;
          continue;
        }
        if (this.beyondEnds(w, p, x, z)) continue;
        const left = p.t >= 0;
        const gore = goreAt(w, p.i, p.f, left);
        const footW = Math.max(left ? w.sec.footL : w.sec.footR, gore?.u ?? 0);
        if (Math.abs(p.t) > footW) continue;
        const L = w.al.length;
        if (p.s < w.cut0 - 0.01 || p.s > L - w.cut1 + 0.01) continue;
        const pv = left ? w.sec.paveL : w.sec.paveR;
        // (its kerb / sidewalk band under a mouth on its edge or a car park is that paving: no kerb to climb there)
        if (
          Math.abs(p.t) > pv &&
          ((net.mouthHosts.has(w) && this.mouthOn(w, x, z)) ||
            this.onLot(x, z) ||
            (net.channels.length > 0 &&
              !this.gapRimsBuilding &&
              !!this.channelAt(x, z)))
        )
          continue;
        if (gore && Math.abs(p.t) > pv) {
          // the gore wedge drives like the pavement (its plane: the way's edge to the host's)
          const tE = Math.sign(p.t) * pv;
          const hg = this.goreH(w, p, gore);
          const sl =
            (gore.h - net.surfaceAt(w, p.i, p.f, tE)) /
            Math.max(0.01, gore.u - pv);
          const k = p.f < 0.5 ? p.i : p.i + 1;
          const gx = sl * (left ? 1 : -1) * w.al.tz[k];
          const gz = -sl * (left ? 1 : -1) * w.al.tx[k];
          const l = Math.hypot(gx, 1, gz);
          consider(
            hg,
            this.surfaceOf(w, p.s, tE * 0.99),
            -gx / l,
            1 / l,
            -gz / l,
            // (over the host's verge: the paving wins)
            Math.max(
              w.tpl.rank,
              ...w.into.map((q) => (q ? q.tpl.rank + 0.5 : 0)),
            ),
          );
          continue;
        }
        if (w.relief) {
          // a surveyed gravel stage: its relief as a tyre feels it, the normal from the same surface 0.25 m around
          const hp = net.surfaceAt(w, p.i, p.f, p.t, true);
          const D = 0.25;
          const at = (ds: number, dt: number) => {
            const sv = p.s + ds;
            const i = sampleAt(w.al, sv);
            const di = w.al.s[i + 1] - w.al.s[i] || 1;
            return net.surfaceAt(
              w,
              i,
              Math.min(1, Math.max(0, (sv - w.al.s[i]) / di)),
              p.t + dt,
              true,
            );
          };
          const gs = (at(D, 0) - at(-D, 0)) / (2 * D);
          const gt =
            (at(0, D) - at(0, -D)) /
            (2 * D) /
            (Math.abs(p.t) <= (left ? w.sec.paveL : w.sec.paveR)
              ? scaleAt(w, p.i, p.f, left ? 0 : 1)
              : 1);
          const k = p.f < 0.5 ? p.i : p.i + 1;
          const gx = gs * w.al.tx[k] + gt * w.al.tz[k];
          const gz = gs * w.al.tz[k] - gt * w.al.tx[k];
          const l = Math.hypot(gx, 1, gz);
          consider(
            hp,
            this.surfaceOf(w, p.s, p.t),
            -gx / l,
            1 / l,
            -gz / l,
            Math.abs(p.t) > pv ? VERGE_RANK : w.tpl.rank,
          );
          continue;
        }
        const h = net.surfaceAt(w, p.i, p.f, p.t);
        // normal from the same element: along the way + across within 0.2 m
        const e = 0.5;
        const i2 = Math.min(w.al.n - 2, p.i + 1);
        const ds = w.al.s[i2 + 1] - w.al.s[i2] || 2;
        const hs = net.surfaceAt(w, i2, 0, p.t);
        const h0 = net.surfaceAt(w, p.i, 0, p.t);
        const gs = (hs - h0) / ds;
        const dt = 0.2;
        const tIn = left ? Math.max(0, p.t - dt) : Math.min(0, p.t + dt);
        // (per section metre: on a narrowed pavement a world metre is 1 / k of them)
        const gt =
          (h - net.surfaceAt(w, p.i, p.f, tIn)) /
          (p.t - tIn || 1) /
          (Math.abs(p.t) <= (left ? w.sec.paveL : w.sec.paveR)
            ? scaleAt(w, p.i, p.f, left ? 0 : 1)
            : 1);
        const k = p.f < 0.5 ? p.i : p.i + 1;
        const tx = w.al.tx[k];
        const tz = w.al.tz[k];
        // world gradient = gs * tangent + gt * left normal (tz, -tx)
        const gx = gs * tx + gt * tz;
        const gz = gs * tz - gt * tx;
        const l = Math.hypot(gx, 1, gz);
        void e;
        consider(
          h,
          this.surfaceOf(w, p.s, p.t),
          -gx / l,
          1 / l,
          -gz / l,
          // (its verge / sidewalk band under another way's pavement - a ramp merging alongside, the start's merge - is
          // that pavement's: the paving wins over the strip it covers)
          Math.abs(p.t) > pv ? VERGE_RANK : w.tpl.rank,
        );
      }
    const slab = this.slabAt(x, z);
    if (slab !== undefined) consider(slab, 'concrete', 0, 1, 0, 0);
    // (the decked median between twin carriageway decks: one slab, drivable from either side)
    const md = net.medianDeckTop(x, z);
    if (md !== undefined) consider(md, 'concrete', 0, 1, 0, 0);
    const ph = this.plazaHeight(x, z);
    if (ph !== undefined) consider(ph, 'asphalt_city', 0, 1, 0, 5);
    for (const ji of this.jgrid.at(x, z)) {
      const j = net.junctions[ji];
      if (x < j.minX || x > j.maxX || z < j.minZ || z > j.maxZ) continue;
      const inside = inPolygon(j.poly, x, z);
      const corner = inside
        ? undefined
        : j.corners.find((c) => inPolygon(c.poly, x, z));
      if (!inside && !corner) continue;
      const at = (px: number, pz: number) =>
        corner
          ? this.cornerHeight(j, corner, px, pz)
          : this.junctionHeight(j, px, pz);
      const h0 = at(x, z);
      const hx = at(x + 0.5, z);
      const hz = at(x, z + 0.5);
      const gx = (hx - h0) / 0.5;
      const gz = (hz - h0) / 0.5;
      const l = Math.hypot(gx, 1, gz);
      consider(
        h0,
        inside ? j.surface : 'concrete',
        -gx / l,
        1 / l,
        -gz / l,
        j.rank,
      );
    }
    // (a space lanes enclose, `Network.channels`: its paving level with the pavements round it, its islands a kerb
    // higher)
    const ch = this.gapRimsBuilding ? undefined : this.channelAt(x, z);
    if (ch) {
      const g = this.channelLevel(ch.c, x, z);
      if (!Number.isNaN(g))
        consider(
          g + (ch.island ? ch.c.kerbH : 0),
          ch.bed
            ? 'grass'
            : ch.island
              ? 'concrete'
              : (ch.c.way?.tpl.surface ?? 'asphalt_city'),
          0,
          1,
          0,
          1,
        );
    }
    void this.hits;
    // (draped paving, `Network.drape`: the ground at the point itself - a way's cross-section at (x, z)'s foot misses
    // it by the tangent's error on a slope; a deck's paving keeps its own height)
    if (best && net.drape) {
      const h = net.drape(x, z) + DRAPE_LIFT;
      if (Math.abs(best.h - h) < 1) best.h = h;
    }
    return best;
  }

  /**
   * The level of channel `c`'s paving at (x, z) (`Network.channels`): the roads' surfaces at its rim carried across it
   * (`gapLevel`), on its outline and just past it too.
   */
  channelLevel(c: NetChannel, x: number, z: number): number {
    // (its rims: built with every gap's on the first ask)
    if (!this.gapRims) this.gapLevel(x, z);
    let best: GapRim | undefined;
    let bd = Infinity;
    for (const g of this.gapRims ?? []) {
      if (!g.hs.length || !c.fill.includes(g.poly)) continue;
      const d = inPolygon(g.poly, x, z) ? 0 : polygonDistance(g.poly, x, z);
      if (d < bd) [bd, best] = [d, g];
    }
    return best ? rimLevel(best, x, z) : NaN;
  }

  /** (x, z) in a channel (`Network.channels`): the channel, whether on one of its islands, and on its planted bed. */
  channelAt(
    x: number,
    z: number,
  ): { c: NetChannel; island: boolean; bed: boolean } | undefined {
    for (const c of this.net.channels) {
      if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
      if (!c.fill.some((ring) => inPolygon(ring, x, z))) continue;
      const il = c.islands.find((i) => inPolygon(i.outline, x, z));
      return { c, island: !!il, bed: !!il?.bed && inPolygon(il.bed, x, z) };
    }
    return undefined;
  }

  /**
   * The lowest section of another way at (x, z) lying under `top` by less than 3 m (a street running over a tunnel
   * slab lower than the slab's level there), or undefined.
   */
  streetBelow(
    x: number,
    z: number,
    self: Way,
    top: number,
  ): number | undefined {
    let out: number | undefined;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w === self || w.internal || this.beyondEnds(w, p, x, z)) continue;
      if (p.s < w.cut0 || p.s > w.al.length - w.cut1) continue;
      const footW = p.t >= 0 ? w.sec.footL : w.sec.footR;
      if (Math.abs(p.t) > footW + 0.5) continue;
      if (w.st[p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1)] === ST_TUNNEL)
        continue;
      const h = this.net.surfaceAt(
        w,
        p.i,
        p.f,
        Math.sign(p.t) * Math.min(Math.abs(p.t), footW),
      );
      if (h >= top || h < top - 3) continue;
      if (out === undefined || h < out) out = h;
    }
    return out;
  }

  /**
   * Height of another way's section at (x, z) - of any structure, the one closest to `ref` (the probing wall's own road
   * level): a deck only within 3 m of it (a deck far above is not the land beside the road), a road on the ground at
   * any height up to ABOVE_MAX (the road at the rim of the cut: the wall carries its edge): the wall probes read it.
   */
  sectionHeightOther(
    x: number,
    z: number,
    self: Way,
    ref: number,
  ): number | undefined {
    let out: number | undefined;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w === self || this.beyondEnds(w, p, x, z)) continue;
      // (a footpath's bed is no road level for another way's wall: the bank runs on over it, `Template.footpath`)
      if (w.tpl.footpath && !self.tpl.footpath) continue;
      const footW = p.t >= 0 ? w.sec.footL : w.sec.footR;
      if (Math.abs(p.t) > footW) continue;
      const h = this.net.surfaceAt(w, p.i, p.f, p.t);
      const onGround = w.st[p.f < 0.5 ? p.i : p.i + 1] !== ST_DECK;
      if (Math.abs(h - ref) > (onGround && h > ref ? ABOVE_MAX : 3)) continue;
      if (out === undefined || Math.abs(h - ref) < Math.abs(out - ref)) out = h;
    }
    const slab = this.slabAt(x, z);
    if (
      slab !== undefined &&
      Math.abs(slab - ref) <= 3 &&
      (out === undefined || Math.abs(slab - ref) < Math.abs(out - ref))
    )
      out = slab;
    return out;
  }

  /**
   * A limited-access road's pavement (a motorway / trunk mainline, not a ramp) at (x, z) within `tol` of height y: a
   * street never crosses one at grade, so none of its paint or openings belong there.
   */
  limitedAt(
    x: number,
    z: number,
    y: number,
    tol = 1.2,
    pad = 0,
  ): Way | undefined {
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w.internal || !isLimited(w) || this.beyondEnds(w, p, x, z)) continue;
      if (Math.abs(p.t) > (p.t >= 0 ? w.sec.paveL : w.sec.paveR) + pad)
        continue;
      if (p.s < w.cut0 || p.s > w.al.length - w.cut1) continue;
      if (Math.abs(this.net.surfaceAt(w, p.i, p.f, p.t) - y) > tol) continue;
      return w;
    }
    return undefined;
  }

  /**
   * Another way whose pavement (+ `pad`) holds (x, z) at about height `y` (within 1.2 m), the highest ranked: a ramp
   * merging alongside, the road a ramp's end lies on. Decks count only at their own level.
   * `gores` false: the painted gore between a ramp and its road does not count, only the lanes.
   */
  pavedByOther(
    x: number,
    z: number,
    y: number,
    self: Way,
    pad = 0,
    tol = 1.2,
    gores = true,
  ): Way | undefined {
    let best: Way | undefined;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w === self || w.internal || this.beyondEnds(w, p, x, z)) continue;
      const pv = p.t >= 0 ? w.sec.paveL : w.sec.paveR;
      const gore = gores ? goreAt(w, p.i, p.f, p.t >= 0) : undefined;
      const pave = Math.max(pv, gore?.u ?? 0);
      if (Math.abs(p.t) > pave + pad) continue;
      const L = w.al.length;
      if (p.s < w.cut0 || p.s > L - w.cut1) continue;
      const h =
        gore && Math.abs(p.t) > pv
          ? this.goreH(w, p, gore)
          : this.net.surfaceAt(w, p.i, p.f, p.t);
      if (Math.abs(h - y) > tol) continue;
      if (!best || w.tpl.rank > best.tpl.rank) best = w;
    }
    return best;
  }

  /**
   * Another way whose whole section (sidewalks, verges; + `pad`) holds (x, z) at about height `y`: the platform test
   * for walls (a wall never stands on or beside a road at its own level).
   */
  sectionByOther(
    x: number,
    z: number,
    y: number,
    self: Way,
    pad = 0,
    tol = 3,
  ): Way | undefined {
    let best: Way | undefined;
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w === self || w.internal || this.beyondEnds(w, p, x, z)) continue;
      const foot = p.t >= 0 ? w.sec.footL : w.sec.footR;
      if (Math.abs(p.t) > foot + pad) continue;
      const L = w.al.length;
      if (p.s < w.cut0 - pad || p.s > L - w.cut1 + pad) continue;
      const h = this.net.surfaceAt(w, p.i, p.f, p.t);
      if (Math.abs(h - y) > tol) continue;
      if (!best || w.tpl.rank > best.tpl.rank) best = w;
    }
    return best;
  }

  /**
   * On a road's pavement (`occupied` carriageway, no footpath) or in a junction a road runs into - not a junction of
   * footpaths alone (a trail's own crossing: the trails' ribbons draw it, v2/mesh-ways.ts `trailRibbon`). `walks`: its kerbs
   * and sidewalks too.
   */
  roadPaved(x: number, z: number, walks = false): boolean {
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w.tpl.footpath || this.beyondEnds(w, p, x, z)) continue;
      const pave = Math.max(
        p.t >= 0 ? w.sec.paveL : w.sec.paveR,
        goreAt(w, p.i, p.f, p.t >= 0)?.u ?? 0,
      );
      let walk = 0;
      if (walks)
        for (const e of p.t >= 0 ? w.sec.left : w.sec.right)
          if (e.kind === 'kerb' || e.kind === 'sidewalk') walk += e.w;
      if (Math.abs(p.t) <= pave + walk) return true;
    }
    for (const ji of this.jgrid.at(x, z)) {
      const j = this.net.junctions[ji];
      if (x < j.minX || x > j.maxX || z < j.minZ || z > j.maxZ) continue;
      if (j.arms.every((a) => a.way.tpl.footpath)) continue;
      if (inPolygon(j.poly, x, z)) return true;
      if (walks && j.corners.some((c) => inPolygon(c.poly, x, z))) return true;
    }
    return false;
  }

  /**
   * (x, z) in a mouth on way `w`'s edge (`Junction.mouth.host`, `throughJunctions`): the mouth's paving runs over `w`'s
   * kerb and sidewalk there - they open for the road joining it.
   */
  mouthOn(w: Way, x: number, z: number): boolean {
    for (const ji of this.jgrid.at(x, z)) {
      const j = this.net.junctions[ji];
      if (!j.mouth?.host?.includes(w)) continue;
      if (x < j.minX || x > j.maxX || z < j.minZ || z > j.maxZ) continue;
      if (inPolygon(j.poly, x, z)) return true;
    }
    return false;
  }

  /** The way whose pavement (+ `pad`) holds (x, z), with the point's projection on it; none off every way. */
  pavingWay(
    x: number,
    z: number,
    pad = 0,
  ): { w: Way; p: Projection } | undefined {
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w.internal || this.beyondEnds(w, p, x, z)) continue;
      if (p.s < w.cut0 || p.s > w.al.length - w.cut1) continue;
      if (Math.abs(p.t) <= (p.t >= 0 ? w.sec.paveL : w.sec.paveR) + pad)
        return { w, p };
    }
    return undefined;
  }

  /** (x, z) on a way's pavement (+ `pad`) or a junction's paving, at any height: a plaza island stops there. */
  onPaving(x: number, z: number, pad = 0): boolean {
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (w.internal || this.beyondEnds(w, p, x, z)) continue;
      // (the kept stage road's paving is the v1 ribbon: a v1 path runs on under it)
      if (w.stage && this.net.stageKept) continue;
      if (p.s < w.cut0 || p.s > w.al.length - w.cut1) continue;
      if (Math.abs(p.t) <= (p.t >= 0 ? w.sec.paveL : w.sec.paveR) + pad)
        return true;
    }
    for (const ji of this.jgrid.at(x, z)) {
      const j = this.net.junctions[ji];
      if (j.plaza || x < j.minX || x > j.maxX || z < j.minZ || z > j.maxZ)
        continue;
      if (inPolygon(j.poly, x, z)) return true;
    }
    return false;
  }

  /**
   * Inside any way section / junction / corner (scatter, buildings keep off). `pad` m beyond the edge counts too;
   * `plants` on a grass verge (`Template.vergePlants`): only the pavement and VERGE_PLANT_GAP m beyond it.
   */
  occupied(
    x: number,
    z: number,
    pad = 0,
    plants = false,
    carriageway = false,
    roadsOnly = carriageway,
  ): boolean {
    for (const [wi, p] of this.nearestFoot(x, z)) {
      const w = this.net.ways[wi];
      if (this.beyondEnds(w, p, x, z)) continue;
      // (the kept stage road is the v1 rules' own: they keep their plants and houses off it)
      if (w.stage && this.net.stageKept) continue;
      // (`carriageway`: only the pavement - a v1 map's buildings stand to its paths' widths; `roadsOnly`: a footpath
      // not at all)
      if (roadsOnly && w.tpl.footpath) continue;
      // (`plants`, a grass verge: plants grow to the pavement's edge, never on it - the scatter's own road distance
      // knows only the stage road)
      if (plants && w.sec.tpl.vergePlants) {
        // (a gravel or earth road keeps its grass: tufts in its middle and edges, the scatter's own rules)
        if (w.sec.tpl.pave === 'gravel' || w.sec.tpl.pave === 'terrain')
          continue;
        const pave =
          (p.t >= 0 ? w.sec.paveL : w.sec.paveR) * scaleAt(w, p.i, p.f);
        if (Math.abs(p.t) <= pave + VERGE_PLANT_GAP) return true;
        continue;
      }
      const footW = Math.max(
        carriageway
          ? p.t >= 0
            ? w.sec.paveL
            : w.sec.paveR
          : p.t >= 0
            ? w.sec.footL
            : w.sec.footR,
        goreAt(w, p.i, p.f, p.t >= 0)?.u ?? 0,
      );
      if (Math.abs(p.t) <= footW + pad) return true;
    }
    for (const ji of this.jgrid.at(x, z)) {
      const j = this.net.junctions[ji];
      if (
        x < j.minX - pad ||
        x > j.maxX + pad ||
        z < j.minZ - pad ||
        z > j.maxZ + pad
      )
        continue;
      if (inPolygon(j.poly, x, z)) return true;
      for (const c of j.corners) if (inPolygon(c.poly, x, z)) return true;
    }
    // (a channel's paving and islands: no plant, rock or house on them)
    if (!roadsOnly && this.channelAt(x, z)) return true;
    // (a side road's mouth on the stage road, its corner curves on the stage road's verge too)
    for (const m of this.net.stageMouths) if (mouthPaved(m, x, z)) return true;
    // (a raised bed and its paved yard, `NetworkDef.beds`)
    for (const b of this.net.beds) {
      if (Math.hypot(x - b.x, z - b.z) <= b.r + pad) return true;
      if (
        b.paving &&
        (inPolygon(b.paving, x, z) || polygonDistance(b.paving, x, z) <= pad)
      )
        return true;
    }
    return false;
  }
}
