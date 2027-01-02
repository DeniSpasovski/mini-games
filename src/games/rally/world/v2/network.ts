import { RoadRelief } from './relief';
import { type CityStreets, roadSurfaceAt } from '../../maps/shared/types';
import { pathTexture } from '../junctions';
import { segmentDistance } from '../near-lists';
import type { PathNetwork } from '../real-data';
import { newRoadQuery, type Road } from '../road';
import {
  type Alignment,
  alignPolyline,
  designProfile,
  Grid,
  inPolygon,
  limitGrade,
  pointAt,
  cutAt,
  type Projection,
  projectOnSegment,
  SegRuns,
  SegTable,
  sampleAt,
  smooth1d,
  smoothstep,
  STEP,
  valueAt,
  withFrames,
} from './alignment';
import {
  type ArmGeo,
  clusterOutline,
  filletOutline,
  type CornerGeo,
  junctionCuts,
  junctionOutline,
  sortArms,
  unionOutline,
} from './junction';
import { type Channel, channelise, enclosedGaps, paveGrid } from './islands';
import { roadOutline } from './junction-tracks';
import type { LaneProfile } from './lanes';
import { applyPatches, type PatchResult } from './patches';
import { type StageMouth, stageMouth } from './mouths';
import {
  junctionOf,
  PAVE_ID,
  paved,
  type PropSpan,
  PropTrack,
  ROLE_ORDER,
  roleOf,
  SURFACINGS,
  type SurfacingId,
} from './props';
import {
  buildSection,
  type Elem,
  type ElemMat,
  lanesOf,
  packTemplate,
  type Section,
  type Template,
  TEMPLATES,
} from './templates';
import { hashString } from '../../../../shared/rng';
import type {
  EdgeData,
  GravelStone,
  NetArch,
  NetBridge,
  NetPark,
  NetworkData,
  NetworkDef,
  PaintEdits,
  TagSet,
  Masonry,
} from './types';
import type { WornEdges } from './worn-edges';

/**
 * Road engine v2: the solved road network of a map (`MapDef.network`). Built once at load, pure (node tests build it):
 *
 *  1. ways = the imported edges (+ the stage road) as smooth reference lines with a template and a cross-section;
 *  2. nodes -> junctions: arms cut back to one paved polygon per node (clusters for divided roads), merges onto the
 *     stage road keep their ends;
 *  3. crossings without a shared node are grade separations: the upper way gets a deck over the lower one, a long
 *     stage-road tunnel gets a slab the streets run on;
 *  4. vertical design: each way's height line from the land under it (decks interpolated over, smoothed, grade-limited),
 *     clearances enforced at crossings, one height per junction node, the ways eased to it;
 *  5. cross slopes (crown, crossfall, banking; flat into junctions) and the retaining walls (cut / fill deeper than the
 *     template's daylight rule).
 *
 * `field.ts` answers the terrain and physics queries from this, the mesh jobs draw it.
 */

export const ST_GROUND = 0;
/** Paving draped on kept land (`Network.drape`) lies this far over it, as the v1 ribbons do (m). */
const DRAPE_LIFT = 0.03;
export const ST_DECK = 1;
export const ST_TUNNEL = 2;
/** A tunnel's bore may be this much wider a side than its approach and still run on from it at the portal (m). */
const PORTAL_WIDEN = 1.2;
/** Deck surface to soffit (m). */
export const DECK_DEPTH = 1.3;
/** `wallsOf`: an underpass wall under a deck only where its soffit stands this far above the road (m). */
const UNDERPASS_MIN = 2.5;
/**
 * `wallsOf`: an underpass wall's wing past the deck (its top falling WALL_END_SLOPE per metre) ends this far over the
 * land behind it ...
 */
const WING_END = 0.4;
/** ... within this many samples. */
const WING_MAX = 8;
/** A wing stops where another way's footprint lies this far behind its face (m, out to the body's back, mesh WALL_BACK). */
const WING_CLEAR = [0.3, 1.5, 2.8, 4.5, 6.5];
/** ... and only under a deck crossing at least this steeply (sin of the angle): one running alongside is a viaduct. */
const UNDERPASS_SIN = 0.5;
/** ... except this close to the deck's end (m along it): there the deck rests on the wall (its abutment). */
const DECK_END_REST = 12;
/** A cut wall under another road's edge stops this far under its pavement (its coping stands 0.12 over the top, m). */
const WALL_UNDER_ROAD = 0.15;
/** ... a road whose pavement edge lies within this behind the wall's face (m, its coping) counts as over it. */
const WALL_ROAD_BACK = 0.5;
/** ... and carries no fence where a road beside / over it stands less than this over its top (the fence's height, m). */
const WALL_FENCE_CLEAR = 2.5;
/** Tunnel roof slab thickness (m). */
export const SLAB = 0.7;
/** A stage-road `under` stretch at least this long is a tunnel (slab + streets on top); shorter = a street deck over it. */
const TUNNEL_MIN = 40;
/** The stage run-out's own profile eases from the route's end height over this many m. */
const RUNOUT_EASE = 40;
/**
 * Survey (network_survey.py): a surveyed spot counts for a way's profile within its pavement and SPOT_ALONG m of a
 * sample, and only when within SPOT_TRUST m of the bare-earth land there (a spot on a deck or a structure above it is
 * left to the crossing rules). A spot over a bore's line and above the land is its roof (`surveyHeights`).
 */
const SPOT_ALONG = 6;
const SPOT_TRUST = 3;
/** `spotTops`: a road crossing over another within this of a spot on both pavements has the spot (m). */
const SPOT_STACK = 40;
/** Near a tunnel a spot more than this over the land is on its roof, not its floor (m). */
const SPOT_ROOF = 0.5;
/** A survey plaza's level also takes the spots this far outside its rim (the street ends it meets, m). */
const PLAZA_RIM = 8;
/** The stage's surveyed width holds off this far along from its own tunnel: the Queens Blvd bores keep the section (m). */
const TUNNEL_HOLD = 150;
/** A street's surveyed width holds off this far from a tunnel's line: the bores and their portals keep the template (m). */
const WIDTH_HOLD = 25;
/** A survey spot this near a tunnel's line (and over the land) lies on its roof (m). */
const TUNNEL_ROOF = 12;
/**
 * Surveyed walls: within the survey's stretch the parkway's cut / fill wall stands only where a surveyed wall line runs
 * alongside on that side - within WALL_SURVEY_REACH m of the centreline, within WALL_SURVEY_ALONG m along, at most
 * WALL_SURVEY_SKEW off parallel (|cos|); elsewhere the land stays a bank (drive videos: vine banks, no stone).
 */
const WALL_SURVEY_REACH = 22;
/** A surveyed wall line this much further out than the template's wall (m) moves the wall out to it, up to the max. */
const WALL_VERGE_MIN = 0.8;
const WALL_VERGE_MAX = 12;
/** The verge width is smoothed over this length (m). */
const WALL_VERGE_SMOOTH = 12;
/**
 * Bank rule of a one-way way in a bend where no survey lies: |curvature| x BANK_PER_CURVE, up to its template's `bank`,
 * eased over BANK_RUNOFF m (the lidar: R 200 m about 5 %).
 */
const BANK_PER_CURVE = 10;
/** A two-way road's crown: each half falls this much to its edge (m per m). */
const CROWN = 0.02;
const BANK_RUNOFF = 40;
/** A surveyed cross slope point (`NetworkDef.falls`) within FALL_REACH m of a way's sample, its direction within FALL_COS. */
const FALL_REACH = 3.5;
const FALL_COS = 0.9;
/** ... eased into the rule over FALL_EASE m past the survey's gaps, smoothed over FALL_SMOOTH m. */
const FALL_EASE = 20;
const FALL_SMOOTH = 10;
/** ... and eased out to nothing over this far (m) before it ends (`decideWalls`). */
const WALL_VERGE_EASE = 14;
const WALL_SURVEY_ALONG = 6;
const WALL_SURVEY_SKEW = 0.75;
/** Stage width per station: the narrowest pavement scale, and the ease back to the template near a tunnel (m). */
const WIDTH_MIN_K = 0.6;
const WIDTH_EASE = 100;
/** ... and held where another way's pavement lies within this many m past the stage's template edge. */
const WIDTH_CONTACT = 0.3;
/** A mainline's surveyed width eases back to its template over this many m into an end at a junction / bore (m). */
const WIDTH_END_EASE = 40;

/** A surveyed width this wide or wider stands for the template's own. */
const SURVEY_WIDE = 99;

/**
 * Width rows ([m, width] by station) with the rows flagged `tpl` at the template's width `tplW`, or with `taper` m: easing
 * there from the nearest narrower surveyed row's width to the template's over `taper` m along (the edges move out
 * gradually where the survey ends, no sudden jog in the lines).
 */
function templateWidths(
  rows: [number, number][],
  tpl: boolean[],
  tplW: number,
  taper: number,
): [number, number][] {
  return rows.map(([m, wd], i) => {
    if (!tpl[i]) return [m, wd];
    let v = Math.max(wd, tplW);
    if (taper > 0)
      for (let j = 0; j < rows.length; j++) {
        const d = Math.abs(rows[j][0] - m);
        if (tpl[j] || d >= taper || rows[j][1] >= tplW) continue;
        v = Math.min(v, rows[j][1] + ((tplW - rows[j][1]) * d) / taper);
      }
    return [m, v];
  });
}

/** A draped way is level to its edges along a drop from this far off its ends (m). */
const LEVEL_EASE = 3;
/** `Network.deckReach`. */
const DECK_AT = 2;

/** Pavement scale of way `w` at s m along from its surveyed widths per station (1 = template / none). */
function widthK(w: Way, s: number): number {
  const wd = w.widths;
  if (!wd?.st.length) return 1;
  if (wd.pre) return valueAt(w.al, wd.pre, s);
  const raw = surveyK(w, s * wd.scale);
  const L = w.al.length;
  let e = 1;
  if (wd.ease?.[0]) e = Math.min(e, smoothstep(0, WIDTH_END_EASE, s));
  if (wd.ease?.[1]) e = Math.min(e, smoothstep(0, WIDTH_END_EASE, L - s));
  return 1 + (raw - 1) * e;
}

/** The raw scale of way `w`'s surveyed width at station m (its own metres), clamped. */
function surveyK(w: Way, m: number): number {
  const ws = w.widths!.st;
  let width: number;
  if (m <= ws[0][0]) width = ws[0][1];
  else if (m >= ws[ws.length - 1][0]) width = ws[ws.length - 1][1];
  else {
    let j = 0;
    while (j + 1 < ws.length && ws[j + 1][0] < m) j++;
    const t = (m - ws[j][0]) / (ws[j + 1][0] - ws[j][0] || 1);
    width = ws[j][1] + (ws[j + 1][1] - ws[j][1]) * t;
  }
  return Math.min(
    1,
    Math.max(w.tpl.minK ?? WIDTH_MIN_K, width / (w.sec.paveL + w.sec.paveR)),
  );
}

/**
 * An edge's tag set with its surveyed width (curb to curb) in place of OSM's, except on the parkway classes
 * (motorway / trunk mainlines: the stage corridor and the Queens Blvd tunnel keep their template sections) and tunnel
 * streets.
 */
function surveyed(
  e: EdgeData,
  t: TagSet,
  sets: TagSet[],
  kept: boolean,
): TagSet {
  if (
    !e.surveyWidth ||
    /^(motorway|trunk)$/.test(e.kind) ||
    e.tags.some(([, ti]) => sets[ti]?.tunnel)
  )
    return t;
  return {
    ...t,
    width: e.surveyWidth,
    widthSurveyed: true,
    widthKept: kept && !!e.oneway,
  };
}
/** A merging ramp's taper (m before its merge node) and its overlap under the host's edge where alongside. */
const MERGE_TAPER = 55;
const MERGE_OVERLAP = 0.3;
/** A merging way's gore is paved while its host's edge is this close to its own (m); past it the roads part (verge). */
const GORE_MAX = 9;
/**
 * A carriageway beside the stage road's median Jersey (`sharedMedian`, no barrier of its own): the strip up to this
 * wide (m, its pavement edge to the stage road's) is paved - one hard median, the Jersey standing on asphalt with both
 * carriageways' pavement to its foot (drive video; 82nd Rd, 5 000 m: a grass strip there read as a missing barrier).
 * The heights of the two edges within MEDIAN_GORE_DH (m): a bank between them stays land.
 */
const MEDIAN_GORE_MAX = 4.25;
const MEDIAN_GORE_DH = 0.6;
/** A paved median wavering this far (m) past its widest stays paved between two paved samples: no hole in it. */
const MEDIAN_GORE_SLACK = 0.25;
/** ... for a carriageway with its own median Jersey: up to where that Jersey yields to the stage road's (BARRIER_OFF + `barrierRuns` 1.2 m reach). */
const MEDIAN_GORE_YIELD = 1.65;
/**
 * A `plainSide` street's paving runs on to the stage road's barrier centre where that is at most this far past its edge
 * (m) and the stage road's edge at most PLAIN_GORE_DH below or above it (a step the barrier hides), no wall between.
 */
const PLAIN_GORE_MAX = 4.5;
/**
 * ... drawn MERGE_UNDERLAP (mesh-base.ts, 0.3 m) on past `Way.gore`'s edge: stored this much short, its edge at the
 * centre.
 */
const PLAIN_GORE_IN = 0.3;
/** ... from a gap this wide (m): under it the barrier's foot stands on the pavement edge. */
const PLAIN_GORE_MIN = 0.1;
/** ... in runs of at least this many samples. */
const PLAIN_GORE_RUN = 4;
const PLAIN_GORE_DH = 0.45;
/** A raised median bed (`medianBeds`) slopes up over this far at each end (m along). */
const BED_EASE = 4;
/** Barrier centre beyond the pavement edge (m). */
export const BARRIER_OFF = 0.45;
/** The shared median Jersey's centre eased over this many samples each way (~2 m apart): no wiggle with the gap. */
const MEDIAN_BAR_EASE = 10;
/** A plaza island within this of a tunnel portal's footways lies across its headwall (`portalIslands`, m) ... */
const PORTAL_ISLAND_PAD = 1;
/** ... and reaching this far out over its open cut (m), from no further than PORTAL_ISLAND_REACH in or out. */
const PORTAL_ISLAND_OUT = 1.2;
const PORTAL_ISLAND_REACH = 8;

/**
 * The foot height of way w's barrier on `side` at sample i + f: the surface at its line - for the median Jersey in a
 * paved median (`Way.medianEdge`) the paving there, a plane from this edge to the far one, taken at the Jersey's higher face
 * (the paving never climbs its side in waves; `jerseyDrop` closes the lower one) - or at its middle (`highFace` false: the
 * collider).
 */
export function jerseyFoot(
  net: Network,
  w: Way,
  side: 0 | 1,
  i: number,
  f: number,
  highFace = true,
): number {
  const off = barrierOff(w, side, i, f);
  const sg = side === 0 ? 1 : -1;
  const t = sg * ((side === 0 ? w.sec.paveL : w.sec.paveR) + off);
  const y = net.surfaceAt(w, i, f, t);
  const m = medianSlope(net, w, side, i, f);
  if (!m) return y;
  const foot =
    m.edge + m.slope * off + (highFace ? Math.abs(m.slope) * JERSEY_HALF : 0);
  return y + (foot - y) * m.ease;
}

/** How far the paving at the lower face of way w's Jersey lies under its foot (m), < 0 where that is the far (left) face. */
export function jerseyDrop(
  net: Network,
  w: Way,
  side: 0 | 1,
  i: number,
  f: number,
): number {
  const m = medianSlope(net, w, side, i, f);
  return m ? m.slope * 2 * JERSEY_HALF * m.ease : 0;
}

/** The paved median's plane beside way w at sample i + f: our edge's height, its slope outwards, the ease-in at its ends. */
function medianSlope(
  net: Network,
  w: Way,
  side: 0 | 1,
  i: number,
  f: number,
): { edge: number; slope: number; ease: number } | undefined {
  const me = side === 0 ? w.medianEdge : undefined;
  if (!me) return undefined;
  const a = Math.min(me.gap.length - 1, Math.max(0, i));
  const b = Math.min(me.gap.length - 1, a + 1);
  // (where the paved median starts or ends between two samples - a handover from the Jersey of the carriageway beside,
  // `medianHandover` - its plane holds to that end: not the paving's own edge there, a step up against the other
  // Jersey's end, the start's other carriageway at 248 m)
  const ok = (k: number) => me.gap[k] > 0.1 && !Number.isNaN(me.h[k]);
  const k0 = ok(a) ? a : b;
  const k1 = ok(b) ? b : a;
  const gap = me.gap[k0] + (me.gap[k1] - me.gap[k0]) * f;
  const fh = me.h[k0] + (me.h[k1] - me.h[k0]) * f;
  if (!(gap > 0.1) || Number.isNaN(fh)) return undefined;
  const edge = net.surfaceAt(w, i, f, w.sec.paveL);
  // (eased in from the paved median's ends, where the Jersey comes back to its own line)
  const ease = Math.min(
    1,
    Math.max(0, (barrierOff(w, side, i, f) - BARRIER_OFF) / MEDIAN_FOOT_EASE),
  );
  return { edge, slope: (fh - edge) / gap, ease };
}
/** Half the Jersey's base width (m), and the offset past BARRIER_OFF over which its foot eases onto the median paving. */
const JERSEY_HALF = 0.3;
const MEDIAN_FOOT_EASE = 0.3;

/**
 * Way w's barrier centre on `side` past its pavement edge at sample i + f (m): BARRIER_OFF, or `Way.medianBar`, or a
 * `divider`'s (`Way.dividerBar`).
 */
export function barrierOff(w: Way, side: 0 | 1, i: number, f = 0): number {
  const m = w.dividerBar?.[side] ?? (side === 0 ? w.medianBar : undefined);
  if (!m) return BARRIER_OFF;
  const a = Math.min(m.length - 1, Math.max(0, i));
  const b = Math.min(m.length - 1, a + 1);
  return m[a] + (m[b] - m[a]) * f;
}
/** Wedge width (m) past which a gore's paving falls back to the way's own edge: the island's nose (`goreAt`). */
const GORE_NOSE = 3.5;
/** A gore's paving runs on under a deck (`Way.gore` roofed) from this far before it (m along the way). */
const GORE_ROOF_LEAD = 20;
/** ... a deck at least this high over the gore (m): overhead, not the one the ramp joins. */
const GORE_ROOF_CLEAR = 3;
/** How far from its merge node a way looks for its gore (m along it). */
const GORE_REACH = 220;
/** A junction arm whose way lies this far (m) off its straight line at the cut is re-aimed at it (`aimArms`). */
const ARM_BEND = 1;
/** A `divider` patch's Jersey looks this far for the roadway beside it (m), and needs this gap between the edge lines. */
const DIVIDER_REACH = 20;
const DIVIDER_GAP = 1.3;
/** Sand barrel (`sand_barrel`, a `cushion` patch's rows) spacing across and along a cluster (m), its back row this far from the nose. */
export const BARREL_ACROSS = 0.95;
export const BARREL_ALONG = 1.0;
export const BARREL_BACK = 0.65;
/** A drum's base radius (m) and the gap it keeps off a lane edge line (m; the video: just past the line). */
export const BARREL_R = 0.46;
export const BARREL_CLEAR = 0.3;
/** Pavement gap between two roadways running side by side without merging (m): room for one barrier / lane wall. */
const NEIGHBOUR_GAP = 0.8;
/** A street junction beside a roadway: slack beyond the sections' gap (m), the most a node moves, the ease along its arms. */
const NODE_CLEAR = 1.0;
const NODE_PUSH_MAX = 12;
/** The most a way is pushed sideways off a higher-ranked road (m). */
const SEP_PUSH_MAX = 14;
/** Near a crossing under a stage-road bridge a way never yields to the roads on the deck: m along either side. */
const CROSS_CLEAR = 40;
/** ...and eases back into yielding over this much further (m). */
const CROSS_EASE = 80;
/** A way whose OSM line crosses a higher-ranked road at another layer is not pushed off it within this of the crossing (m). */
const CROSS_HOLD = 40;
/** A one-off deck (`NetworkDef.decks`): the lower road's band reaches this far behind its wall line (the coping), and the
 * deck runs on this far past that footprint onto its abutment seats (m). */
const FOOTPRINT_BACK = 2.4;
const DECK_SEAT = 2;
const NODE_EASE = 30;
/** A split (`splitDecks`): how far along the two branches are kept side by side (m), the parent's widening ease (m). */
const SPLIT_REACH = 160;
const SPLIT_WIDEN = 40;
/** ... and the most a shared surveyed roadbed widens the branches (`splitDecks`). */
const SPLIT_SHARE_MAX = 1.4;
/** OSM ramps (`*_link`): the only ways that merge into another road. */
const isRamp = (w: Way) => /_link$/.test(w.kind);
/** Right of way: template rank, kerbless roadways above kerbed streets of the same rank, the stage road above all. */
const effRank = (w: Way) =>
  (w.stage ? 100 : 0) + w.tpl.rank + (w.tpl.kerbH === 0 ? 0.5 : 0);
/** A motorway / trunk way running along the stage road within this centre distance (m) is its other carriageway
 * (a mainline converging from further out has its own profile and crossings). */
const CORRIDOR = 18;
/**
 * An untagged highway ramp takes the pavement of the stage road within this distance (m, `NetworkDef.pavement`): the
 * interchange. A way tagged concrete in OSM takes it out to PAVEMENT_REACH_TAGGED (its whole length there: the tag is
 * the source, the stage station only says which stretch of the stage it lies beside).
 */
const PAVEMENT_REACH = 120;
const PAVEMENT_REACH_TAGGED = 450;
/** A bore's soffit where the map's `tunnels` name none: plain beams this deep (m), and how far from the stage road a
 * bore takes the stage's stretch (m, `girderAt`). */
export const TUNNEL_GIRDER_DEFAULT = 0.5;
const TUNNEL_REACH = 40;
/** A spot height on the stage road's deck stands at least this far over the land under it (m, `surveyHeights`). */
/** A crossing whose deck and road the survey measured keeps at least this under the deck's soffit (m). */
const SURVEYED_CLEARANCE_MIN = 3.6;
/** The stage road's other carriageway, eased onto it, keeps within this many times its own grade. */
const CORRIDOR_GRADE = 1.3;
/** How far past a stage dip's flat its vertical curves reach (m): the stage's profile is eased that far. */
const DIP_CURVE_REACH = 160;
/** ... less this much (m): the profiles' fit to their spots, not a clearance to make up. */
const SURVEYED_SLACK = 0.3;
/** `surveyGaps`: a surveyed height off the line through its neighbours (SURVEY_NEAR..SURVEY_FAR m either side) by
 * more than SURVEY_OFF m is a stray (a deck's edge, a wall top); a gap in the survey up to SURVEY_HOLE m long whose land
 * strays as far from the line across it is a hole (under a deck, the ground's fill) and takes that line. */
const SURVEY_NEAR = 5;
const SURVEY_FAR = 20;
const SURVEY_OFF = 0.8;
const SURVEY_HOLE = 40;

/** The median of the finite values of `got` from sample `i` on, `dir` (+-1) way, with |s - s[i]| in [near, far]. */
function medianIn(
  s: ArrayLike<number>,
  got: Float64Array,
  i: number,
  dir: number,
  near: number,
  far: number,
): number {
  const ys: number[] = [];
  for (let k = i; k >= 0 && k < got.length; k += dir) {
    const d = Math.abs(s[k] - s[i]);
    if (d > far) break;
    if (d >= near && Number.isFinite(got[k])) ys.push(got[k]);
  }
  if (!ys.length) return NaN;
  ys.sort((p, q) => p - q);
  return ys[ys.length >> 1];
}

/** A way's surveyed heights cleaned up (SURVEY_OFF): strays dropped, holes in the survey bridged by the line across. */
function surveyGaps(
  s: ArrayLike<number>,
  raw: Float64Array,
  valid: boolean[],
  got: Float64Array,
): void {
  const n = got.length;
  // (the line through the medians either side)
  const line = (i: number) => {
    const a = medianIn(s, got, i, -1, SURVEY_NEAR, SURVEY_FAR);
    const b = medianIn(s, got, i, 1, SURVEY_NEAR, SURVEY_FAR);
    return Number.isFinite(a) && Number.isFinite(b) ? (a + b) / 2 : NaN;
  };
  const stray: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(got[i])) continue;
    const y = line(i);
    if (Number.isFinite(y) && Math.abs(got[i] - y) > SURVEY_OFF) stray.push(i);
  }
  for (const i of stray) {
    got[i] = NaN;
    valid[i] = false;
  }
  for (let i = 0; i < n;) {
    if (Number.isFinite(got[i]) || !valid[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && !Number.isFinite(got[j])) j++;
    if (i > 0 && j < n && s[j] - s[i - 1] <= SURVEY_HOLE) {
      const ya = got[i - 1];
      const yb = got[j];
      let off = 0;
      for (let k = i; k < j; k++) {
        const f = (s[k] - s[i - 1]) / (s[j] - s[i - 1]);
        if (valid[k])
          off = Math.max(off, Math.abs(raw[k] - (ya + (yb - ya) * f)));
      }
      if (off > SURVEY_OFF) for (let k = i; k < j; k++) valid[k] = false;
    }
    i = j;
  }
}

/** `y` held to `g` grade: the mean of a forward and a backward capped pass (each within it, so is their mean). */
function gradeCap(
  y: Float64Array,
  s: ArrayLike<number>,
  g: number,
): Float64Array {
  const n = y.length;
  const f = y.slice();
  const b = y.slice();
  for (let i = 1; i < n; i++) {
    const m = g * (s[i] - s[i - 1]);
    f[i] = Math.min(f[i - 1] + m, Math.max(f[i - 1] - m, f[i]));
  }
  for (let i = n - 2; i >= 0; i--) {
    const m = g * (s[i + 1] - s[i]);
    b[i] = Math.min(b[i + 1] + m, Math.max(b[i + 1] - m, b[i]));
  }
  for (let i = 0; i < n; i++) y[i] = (f[i] + b[i]) / 2;
  return y;
}

/** Spot heights [x, z, y] -> points (x, y, z) + a grid of their reach. */
function spotsOf(
  hs: [number, number, number][] | undefined,
): { pts: Float64Array; grid: Grid<number> } | undefined {
  if (!hs?.length) return undefined;
  const pts = new Float64Array(hs.length * 3);
  const grid = new Grid<number>(16);
  hs.forEach(([x, z, y], k) => {
    pts.set([x, y, z], k * 3);
    grid.add(
      k,
      x - SPOT_ALONG - 12,
      z - SPOT_ALONG - 12,
      x + SPOT_ALONG + 12,
      z + SPOT_ALONG + 12,
    );
  });
  return { pts, grid };
}

/** The median of a way's surveyed heights (NaN where none) within SPOT_ALONG m of `s`, NaN if it has none there. */
function nearestOf(al: Alignment, got: Float64Array, s: number): number {
  const ys: number[] = [];
  for (let i = 0; i < al.n; i++)
    if (Math.abs(al.s[i] - s) <= SPOT_ALONG && Number.isFinite(got[i]))
      ys.push(got[i]);
  if (!ys.length) return NaN;
  ys.sort((a, b) => a - b);
  return ys[ys.length >> 1];
}
/** The stage profile's residual to its survey is smoothed over this window before it is added back (m, `profiles`). */
const RESIDUAL_WINDOW = 30;
/** Window a footpath's profile smooths the land over (m): it lies on the ground (`Template.footpath`). */
const FOOT_SMOOTH = 4;
/** A side way on carved land (`NetworkDef.carvedLand`) follows it smoothed over this many metres. */
const LAND_SMOOTH = 10;
/** ... and keeps its grade line within this of that land (m). */
const LAND_HOLD = 0.8;
/** `besideStage`: a side way at most this far from the stage road's pavement edge rides at its level (m) ... */
const BESIDE_FULL = 4.5;
/** ... eased back onto its own land by this far. */
const BESIDE_FADE = 9;
/** ... a `plainSide` lane: at its level this far out (a channelised junction's outer lane to its node). */
const BESIDE_PLAIN = 14;
/** ... a way at most BESIDE_LINK_LEN long lying within BESIDE_LINK of it all along (a junction's link): at its level. */
const BESIDE_LINK = 25;
const BESIDE_LINK_LEN = 40;
/** A carriageway node takes the stage road's height when one of its last this many samples has a corridor station. */
const CORR_END_LOOK = 4;
/**
 * A street running alongside the stage road in its cut (within this, m; parallel, at its level within SIDE_LEVEL m)
 * takes the stage's wall look there: one cut, one wall (drive video 5:22-5:24, the ashlar cut before Queens Blvd).
 */
const SIDE_REACH = 30;
const SIDE_LEVEL = 3;
/** A street crossing the stage road (its line more than ~30 deg off the stage's: the skewed bridges at 1 256 and
 * 3 568 m cross at ~40 deg) this close to the stage's centre line (m: both carriageways and their walls) has the stage's
 * wall look (`wallStyle`). */
const CROSS_REACH = 35;
const CROSS_ALONG = 0.86;
/** ... and so do its walls on from there while they run on unbroken, this far along it (m: Memory Rd's cut, 2 764 m). */
const CROSS_RUN = 120;
/** A decked median's widest reach between twin decks' edges (m, `medianDeckTop`). */
const MEDIAN_DECK_REACH = 16;
/** A wall's coping reaches this far behind its face (m, mesh-base.ts WALL_BACK). */
const SEAT_BACK = 3.1;
/** Probes under a cut wall's coping for a road behind it (m past its face). */
const SEAT_PROBES = [0.5, 1.2, 2, 2.6, SEAT_BACK];
/** A ramp's deck over a street's wall is looked for about this far over the land behind the wall (m, ROAD_STEP each way). */
const RAMP_DECK_OVER = 1.0;
/** A ramp of the parkway (a motorway / trunk link). */
const PARKWAY_RAMP = /^(motorway|trunk)_link$/;
/** A `wallStyles` low wall stands where the land behind it rises at least this much over the road edge (m). */
const LOW_WALL_MIN = 0.3;
/** A median running up to a decked median: levelled edge to edge over this many m (along the stage road) off the slab's
 * ends (`medianApproach`). */
const MEDIAN_APPROACH = 16;
/** Tunnelled roadways within this of each other (m) share one slab. */
const TRENCH_REACH = 40;
/** The other carriageway blends from the stage road's profile back to its own over this length (m). */
const CORRIDOR_EASE = 60;
/** Its surveyed height over the stage road's (`corridorRise`): smoothed over this (m), never more than this (m). */
const CORRIDOR_RISE_SMOOTH = 40;
const CORRIDOR_RISE_MAX = 1.5;
/** ... a gap in the survey up to this long (m) is bridged from the fits beside it, a longer one eases to 0. */
const CORRIDOR_RISE_GAP = 30;
/** A carriageway whose land runs more than this above / below the stage road's is on another level (a ramp). */
const CORRIDOR_LEVEL = 1.5;
/** A shorter break in that level test (a bridge hole in the bare-earth DEM) keeps the carriageway in the corridor. */
const CORRIDOR_GAP = 60;
/** Two decks of one way closer than this (m) join into one span (the median of a divided road below). */
const DECK_JOIN = 30;
/** Twin carriageway decks with at most this much between their outer feet (m) are one structure (`twinDecks`). */
const TWIN_DECK_GAP = 13;
/** ... over their common stretch and this much past it (m: a sample step either side). */
const TWIN_DECK_PAD = 2;
/** ... and a divided street's two carriageways' decks at most this far apart (m between feet, `pairDecks`). */
const PAIR_DECK_GAP = 6;
const PAIR_DECK_MIN = 20;
/** Ways within this of each other (edge to edge, m) and parallel face each other: no parking / sidewalk on that side. */
const MEDIAN_REACH = 9;
/** Wall decisions: probe distances beyond the wall line (m). */
const PROBES = [1.5, 4.5, 9];
/** The probes up to here set a cut wall's height (the far one only decides whether it needs one). */
const NEAR_PROBE = 4.5;
/** Two unrelated roads run alongside (`Network.unrelated`) at this |cos| between their directions or more. */
const DIVIDE_COS = 0.9;
/** ... and such a wall shorter than this (m) is dropped. */
const DIVIDE_MIN = 8;
/**
 * A gap in the wall survey shorter than this (m) between two walls of the same road, where the cut is too tall for a
 * bank (twice its `maxCut`), is closed: v1's lines end at its own structures (a deck's abutment), the land between
 * two wall ends would stand as a spike.
 */
const SURVEY_GAP = 10;
/** A cut wall's top rises from its least height at an open end by this much per metre along it. */
const WALL_END_SLOPE = 0.35;
/** A street's edge this near (m) a map's `sidewalkWalls` line is held by that wall. */
const WALK_WALL_NEAR = 1.5;
/** A fill wall ending within this of a deck end on its side (m) runs on to the deck. */
const WALL_DECK_JOIN = 12;
/** A deck runs on this far at most where the way's own section still reaches over a road beneath (`decksOverLanes`, m). */
const DECK_REACH = 30;
/** ...a road this far below its edge (m). */
const UNDER_STOREY = 3;
/** ...or that road's sidewalks and cut wall: m beyond its wall line the deck still clears (the abutment stands behind). */
const DECK_WALL_CLEAR = 1;
// a cut wall top this little over the street it holds is brought down to that street's edge
const CARRIED_HUMP = 1.2;
// a raised wall runs on along the street it holds while that street stands this much (m) over the road (past ROAD_STEP)
const SOFT_RISE = 0.85;
// a cut wall left uncarried this long (m) between two carried stretches is carried across
const CARRIED_GAP = 16;
// a structure range reaches this far (m) past its ends: a sample on its end vertex is in it
const RANGE_EPS = 1e-6;
// a cut wall's top beside a bridge of measured width (m): from this near its deck it runs from just `under` the crossing
// street's level (found within `street`, at most `drop` below the bridge's road) to its own further `on` along the same
// `line` (that street paved on its level out to `behind` the wall); a wall higher than `over` the bridge's road is a hillside's
const BRIDGE_END = {
  near: 8,
  on: 10,
  line: 0.8,
  over: 0.3,
  street: 16,
  drop: 1.5,
  under: 0.17,
  behind: 7,
};
// a carried wall's top sunk this far (m) under both neighbours is a notch, filled
const CARRIED_NOTCH = 0.2;
// a node this near (m) the stage road's last sample, its arms within this turn (rad) of the stage's end: the road runs on
const STAGE_END_JOIN = 3;
/** A side way leaves the stage road at a mouth (`NetworkDef.sideMouths`) within this |cos| of its line (~35 deg). */
const MOUTH_COS = 0.82;
/** ... on a released map's kept roads (`stageKept`), whose lanes turn off flatter: about 13 degrees. */
const KEPT_MOUTH_COS = 0.975;
/** Two arms leaving a junction within this cos of each other (~35 deg) are a fork (`NetworkDef.levelForks`). */
const FORK_COS = 0.82;
/** ... one height line this far past the longer cut (m), and into their own over one of these (m). */
const FORK_PAST = 1.5;
const FORK_EASES = [12, 18, 25, 35, 50];
/** Two arms of a T are one road running through it within this cos of straight on (~32 deg; `throughJunctions`). */
const THROUGH_COS = -0.85;
/** ... the third arm leaving that line at 45 deg or more (|cos| below this): a slip lane's long thin wedge keeps its pad. */
const THROUGH_SIDE_COS = 0.7;
/** ... their pavement edges within this of each other (m): a road that changes width there keeps its pad. */
const THROUGH_WIDTH = 0.6;
/**
 * A through road's arms and the road joining it are judged again this far out from the node (m): a road that bends
 * away just past the node, or a street swinging in beside it, makes no clean T (the corner inside the bend too sharp).
 */
const THROUGH_FAR = 16;
/** A through junction needs this much of each arm to itself (m): a second junction nearer and their mouths overlap. */
const THROUGH_CLEAR = 26;
/** A through road's line near its node, for a mouth on its edge (`hostLine`): this far each way (m). */
const HOST_REACH = 60;
/** The two ways of a through road bend into one line over this far each side of their node (m; `joinThrough`). */
const THROUGH_EASE = 10;
/** Two ways this close to one straight line at a joint are one road running on (cos of the angle between, `jointLines`). */
const JOINT_STRAIGHT = 0.978;
/** `openLaneMouths`: a lane's mouth lies this close to the line of the street it opens (m). */
const LANE_MOUTH_REACH = 9;
/** `buildChannels`: the whole network's pavements on cells this big to find enclosed spaces (m), each find again on ... */
const CHANNEL_COARSE = 1;
const CHANNEL_CELL = 0.2;
/** ... with this much room round it (m). A space under / over these areas is no channel (m2): a crack, a block. */
const CHANNEL_MARGIN = 8;
const CHANNEL_MIN = 3;
const CHANNEL_MAX = 600;
/** A through road's crosswalk starts this far past the end of the mouth's opening on it (m; `Junction.mouth.hostArms`). */
const HOST_CROSSING = 0.4;
/** A stage mouth whose corners leave the stage edge more than this far apart along the way (m) is cut past the farther
 *  one (`stageMouth`). */
const MOUTH_SKEW = 3;
/** Segments per rounded corner of a stage mouth. */
const MOUTH_ARC = 8;
/** A stage mouth's corner sidewalk starts this wide at the stage edge (m, the edge strip's width) ... */
const MOUTH_WALK_START = 0.5;
/** ... and reaches its full width this many arc segments on. */
const MOUTH_WALK_TAPER = 3;
/** A stage mouth's paving reaches this far inside the stage edge, under the stage's own pavement (m). */
const MOUTH_UNDER = 0.4;
const STAGE_END_TURN = 0.45;
/** |cos| of an arm's angle with the stage road above which it runs along it (a merge, a lane beside it), below it a T. */
const STAGE_ALONG = 0.82;

/** A `NetworkDef.mouthCorners` entry names the mouth whose node lies within this many m of its station. */
const MOUTH_MATCH = 10;
/** How far the corners of an asphalt side road's mouth the map has not measured round off (m): a plain corner. */
const PAVED_MOUTH_REACH = 1;
/** Side-road paving that opens onto the stage road through a gravel mouth (`mouths.ts`); paved ones get a T. */
const UNPAVED_MOUTH: ReadonlySet<ElemMat> = new Set<ElemMat>([
  'gravel',
  'terrain',
]);
/** A side road eases onto the stage road's edge over at least this far back from it (m), at most MOUTH_LANDING_GRADE. */
const MOUTH_LANDING = 6;
const MOUTH_LANDING_GRADE = 0.05;
const MOUTH_LANDING_MAX = 20;
/** A cut wall at most this far (m) in front of a higher road's fill wall gives way to it (`facedWalls`). */
const FACE_GAP = 6;
/** A projection this much further from a way's line than its lateral offset lies past the way's end (m). */
const PAST_END = 1;
// a surveyed wall line within this of a road's own wall line keeps that wall (facedWalls)
const WALL_SURVEY_HOLD = 2;
// ... and nearer to it than the street's face by this much
const WALL_SURVEY_PICK = 0.5;
// (a break in the surveyed line up to twice this long counts as the line)
const WALL_SURVEY_BRIDGE = 8;
/** Lateral offsets beyond the wall line where another road at this level makes one platform (no wall). */
const PLATFORM_PROBES = [0.3, 1.6, 3.2];
/** Probes past a way's foot for the other carriageway across a median under a deck (m, `MEDIAN_PIER_MAX`). */
const MEDIAN_PROBES = [4.5, 6, 8, 10, 12, 14];
/**
 * Two roads side by side are one platform within this height step (m); a higher step between them leaves no room
 * for a slope and is walled (below the template's `maxCut`, which is for open land).
 */
export const ROAD_STEP = 0.8;
/** A way ending against another one stops this far beyond the last overlap (room for the other's wall). */
const q0WallRoom = 1.5;
/** At grade, an overlap starting this far (m) past what is cut already is not the way's end. */
const END_REACH = 4;
/** A cut wall's top stands this far above the land behind it (m). */
const WALL_PARAPET = 0.8;
export const WALL_NONE = 0;
export const WALL_CUT = 1;
export const WALL_FILL = 2;

/** Ways a and b share one bridge deck (`EdgeData.deckWith`): edge to edge, one structure. */
export const sharesDeck = (a: Way, b: Way): boolean =>
  a.deckWith === b.id || b.deckWith === a.id;

/** The way a way runs on as at a joint, `flip` = its laterals run the other way. */
export interface JointStep {
  way: Way;
  atEnd: boolean;
  flip: boolean;
}

/**
 * A merge end's node where the road it runs into goes on as another way: the two (`a`, `b`), the node, and `a`'s
 * direction out through it (a point past the node that way lies beside `b`).
 */
export interface MergeJoin {
  a: Way;
  b: Way;
  x: number;
  z: number;
  tx: number;
  tz: number;
}

export interface Way {
  index: number;
  id: string;
  kind: string;
  name?: string;
  /** The way (id) whose roadway shares one bridge deck with this one (`EdgeData.deckWith`). */
  deckWith?: string;
  /** Its gore's island nose (`EdgeData.goreNose`): wedge width past which the paving falls back; default GORE_NOSE. */
  goreNose?: number;
  stage: boolean;
  /** The stage road running on past its start or end (same template, joined at its end node): paved as the stage. */
  stageLook?: boolean;
  oneway: boolean;
  tpl: Template;
  sec: Section;
  tags: TagSet;
  /**
   * What the road is along its curve (roads 2.5, `props.ts`): role, lanes, paving and its condition by distance along
   * the way. Final once the network is built (`resolveProps`).
   */
  props: PropTrack;
  /** Node ids at the start / end (-1 = none: the stage road). */
  nodes: [number, number];
  /**
   * Ends [start, end] where the way carries on as another way of one road through a T (`joinThrough`): the point its
   * curve runs on to past that end (the other way's line) and its own direction there, shared with the other way.
   */
  lead?: [[number, number] | undefined, [number, number] | undefined];
  endDir?: [[number, number] | undefined, [number, number] | undefined];
  /**
   * Stretches (m along) of its left / right edge a mouth opens (`throughJunctions`): no kerb or sidewalk of its own
   * there - the mouth's paving and the joining road's sidewalk corners stand in their place.
   */
  mouthGaps?: { from: number; to: number; left: boolean }[];
  /**
   * The ones a road joining it opens (`throughJunctions`; `mouthGaps` also holds where a channel's paving meets the
   * edge): no barrier and no retaining wall across them (`inRoadMouth`).
   */
  roadMouths?: { from: number; to: number; left: boolean }[];
  al: Alignment;
  /** Centreline height, cross slope (one-way: + = left side higher, y + a t) and crown (two-way: y - c |t|). */
  y: Float64Array;
  a: Float64Array;
  c: Float64Array;
  /** Structure per sample (ST_*). */
  st: Uint8Array;
  /** Slab top over a tunnel stretch. */
  slab?: Float64Array;
  /** m at the start / end inside a junction polygon (the way's own surface stops there). */
  cut0: number;
  cut1: number;
  /** Cut back to a survey plaza's rim (`trimToPlazas`): its junction cuts before that (its paint runs on over the plaza). */
  plazaCut?: [number, number];
  /** The plaza it ends on has its own painted lines (`Plaza.lines`): this ramp's stop at the rim. */
  plazaLined?: boolean;
  /** Merge ends at such a joint of the road run into [start, end] (`jointLines`). */
  mergeJoin?: [MergeJoin?, MergeJoin?];
  /** Ends (start, end) where the road runs on as another way at a joint. */
  runsOn?: [boolean, boolean];
  /** The way whose end row the pavement fills the wedge to, at this way's start / end (drawing only). */
  joinFill?: [JointStep?, JointStep?];
  /** Merge ends (a ramp onto the stage road or a through road): the end overlaps the higher road, drawn under it. */
  merge0: boolean;
  merge1: boolean;
  /** The way each merge end runs into [start, end]. */
  into: [Way | null, Way | null];
  /**
   * ... whose lane runs on as one more lane of the road past the node (`Template.gainRight`): it never tapers in, it lies
   * this far beside that road's line (m), their outer edges and lines flush.
   */
  laneOn?: [number?, number?];
  /** [start, end] is a branch of a split laid beside its sibling (`splitDecks`): it runs on beside it, not onto it. */
  split?: [boolean, boolean];
  /** Divided road: the stage road's station beside each sample (NaN where this way is no carriageway of it). */
  corr?: Float64Array;
  /** Both ends inside one junction cluster: no surface of its own. */
  internal: boolean;
  /** Walls per side [left, right]: WALL_* per sample, and the wall top height. */
  wall: [Uint8Array, Uint8Array];
  wallTop: [Float64Array, Float64Array];
  /** Per side: the cut wall carries another road's edge (a street at the rim), no parapet. */
  wallCarried: [Uint8Array, Uint8Array];
  /** Per side: the wall is a lane wall in a tunnel (thin, between this roadway and the higher-ranked one beside it). */
  wallLane: [Uint8Array, Uint8Array];
  /** Per side: the wall is an underpass wall's wing past the deck (stepping down, no fence on it). */
  wallWing: [Uint8Array, Uint8Array];
  /** Per side: no cut wall here, a higher road's fill wall stands this far out from the foot (m; 0 = none) and is the
   * one face down to this road (the land between lies at this road's level). */
  wallFaced: [Float32Array, Float32Array];
  /**
   * Per side: the wall stands this much further out than the template's `wallOffset` (m): a verge at the road's level
   * out to the surveyed wall line (`surveyVerges`); undefined = none.
   */
  wallOut?: [Float32Array, Float32Array];
  /**
   * A surveyed gravel stage (`NetworkDef.surveyed`): its measured surface and relief (`relief.ts`); station = m along x
   * `k`, world height = `y0` + the survey's height over its datum.
   */
  relief?: {
    r: RoadRelief;
    k: number;
    y0: number;
    stone?: GravelStone;
  };
  /**
   * Pavement scale per sample (the stage road: surveyed width per station / the template's, `stageScale`); undefined = 1.
   * Laterals are in SECTION metres everywhere (the template's section); `worldT` / `sectionT` convert at the world
   * boundary (a point's position, a projection): the pavement narrows by k, the elements beyond it move in with its edge.
   */
  k?: Float64Array;
  /**
   * Its pavement widened [left, right] per sample on top of `k`, by the lanes it gains along its curve (roads 2.5,
   * `NetworkDef.laneSpans`, `lanes.ts`): a multiplier on the side's pavement (1 = its section). Laterals stay in section
   * metres; `worldT` / `sectionT` convert, the elements beyond the pavement move out with its edge.
   */
  kx?: [Float64Array, Float64Array];
  /** Its lanes along the curve where their count changes (`laneSpans`): its lane lines are these, not the section's. */
  lanes?: LaneProfile;
  /**
   * A merging way's gore: per sample the lateral (this way's frame, + = left) of its host's near pavement edge, where
   * that edge lies within GORE_MAX of this way's pavement (NaN elsewhere), the host's surface there and the side it
   * lies on. The pavement reaches out to it (`goreAt`): the wedge between ramp and host is paved, no verge, no slab side.
   */
  gore?: {
    t: Float64Array;
    h: Float64Array;
    he: Float64Array;
    side: Int8Array;
    /** 1 where the wedge lies under a deck (no light, no rain - nothing grows there): paved to the host's edge. */
    roofed?: Uint8Array;
    /** 1 where the wedge is the median beside the stage road's Jersey (`medianGores`): paved to the host's edge. */
    median?: Uint8Array;
  };
  /**
   * The stage road's median Jersey centre past its left pavement edge per sample (m), where a carriageway beside it shares
   * it over a paved median (`medianGores`): the middle of the median, eased along the road; BARRIER_OFF elsewhere.
   */
  medianBar?: Float64Array;
  /** A `divider` patch's Jersey centre past the pavement edge per sample (m), per side; BARRIER_OFF elsewhere. */
  dividerBar?: [Float64Array | undefined, Float64Array | undefined];
  /**
   * Stretches (m along, [from, to]) the median Jersey runs on over where its own line is open, up to another way's Jersey
   * end there (`medianHandover`): one barrier handed from the carriageway beside onto this one, no hole between them.
   */
  medianLead?: [number, number][];
  /**
   * Where the median Jersey stands in a paved median (`medianGores`): per sample the median's width from the left
   * pavement edge (m) and the far carriageway's edge height there, NaN elsewhere - the paving across it is a plane edge to
   * edge, so where the two carriageways bank apart the Jersey stands on a step (`jerseyFoot`).
   */
  medianEdge?: { gap: Float64Array; h: Float64Array };
  /** Stations (m along) where a left barrier run of this way carries on into another way's, no sloped end (`medianHandover`). */
  barrierJoin?: number[];
  /**
   * Surveyed width per station (the stage: `stage.widths`; a parkway mainline: its edge's `widths`), m along = s * scale
   * (`widthK`): the right-of-way pass keeps neighbours apart at these widths, `stageScale` / `mainlineScale` narrow to them.
   */
  widths?: {
    st: [number, number][];
    scale: number;
    /** The stage: its scale per sample before the contact holds (`stageScale` with the tunnel holds only). */
    pre?: Float64Array;
    /** A mainline: its ends that ease back to the template (a junction, a bore, a way without survey widths). */
    ease?: [boolean, boolean];
  };
}

/**
 * Way `w`'s gore pavement at sample i + fraction f on the side `left`: the lateral |t| it reaches (beyond its own
 * pavement edge), the surface there and whether it falls short of the host's edge (`nose`: the island's nose, its edge
 * on the land); undefined where it has none on that side.
 */
export function goreAt(
  w: Way,
  i: number,
  f: number,
  left: boolean,
): { u: number; h: number; nose: boolean } | undefined {
  const g = w.gore;
  if (!g) return undefined;
  const j = Math.min(w.al.n - 1, i + 1);
  const a = Number.isNaN(g.t[i]) || g.side[i] > 0 !== left ? -1 : i;
  const b = Number.isNaN(g.t[j]) || g.side[j] > 0 !== left ? -1 : j;
  if (a < 0 && b < 0) return undefined;
  const k = a < 0 ? b : b < 0 ? a : -1;
  const full =
    k >= 0 ? Math.abs(g.t[k]) : Math.abs(g.t[a] + (g.t[b] - g.t[a]) * f);
  const hHost = k >= 0 ? g.h[k] : g.h[a] + (g.h[b] - g.h[a]) * f;
  const hEdge = k >= 0 ? g.he[k] : g.he[a] + (g.he[b] - g.he[a]) * f;
  // (the host's edge inside this way's pavement, or past its centre: nothing to pave)
  const pave = left ? w.sec.paveL : w.sec.paveR;
  const sgOk = (k >= 0 ? g.t[k] : g.t[a]) * (left ? 1 : -1) > 0;
  // the island's nose: past GORE_NOSE m of wedge the paving falls back from the host's edge to this way's own over the
  // rest of the wedge (a pointed island, no square end across it where the wedge reaches GORE_MAX)
  const wedge = full - pave;
  const nose = w.goreNose ?? GORE_NOSE;
  // (under a deck: paved on to the host's edge, no island - concrete under the parkway's overpasses)
  const allOn = (r?: Uint8Array) =>
    !!r && (a < 0 || r[a] === 1) && (b < 0 || r[b] === 1);
  const roofed = allOn(g.roofed) || allOn(g.median);
  // (no wider than GORE_NOSE past the edge: the apron tapers back from the island's tip, never bulges out first)
  let u = roofed
    ? full
    : pave + Math.min(wedge, nose) * (1 - smoothstep(nose, GORE_MAX, wedge));
  // (the segment past the wedge's last sample: back to this way's own edge across it, not held out to its end and
  // dropped there - a stepped nose, 4 385 m)
  if (k >= 0) u = pave + (u - pave) * (k === b ? f : 1 - f);
  // (on the wedge's plane, this way's edge to the host's)
  const h = hEdge + ((hHost - hEdge) * (u - pave)) / Math.max(0.01, wedge);
  return sgOk && u > pave + 0.02 ? { u, h, nose: u < full - 0.01 } : undefined;
}

/**
 * Where the line across a way at (x, z) (tangent (tx, tz), laterals + left) meets the near pavement edge of `host`
 * (its surveyed width, `worldT`): the lateral `u` along that line, the side `sg` the host's centre lies on, and the
 * host's surface at the edge point. `p` is (x, z) projected on the host. Measured along the way's own cross line, not
 * square to the host: where the two meet at an angle the edge lies 1 / cos further out (a gore or a ramp's stitch
 * measured square stopped short of the main road, a strip of verge between the two pavements).
 */
export function hostEdgeAcross(
  net: Network,
  host: Way,
  p: Projection,
  tx: number,
  tz: number,
): { u: number; sg: number; h: number } | undefined {
  const al = host.al;
  const c = tx * al.tx[p.i] + tz * al.tz[p.i];
  if (Math.abs(c) < 0.5) return undefined;
  const side = Math.sign(p.t) || 1;
  const pave = side > 0 ? host.sec.paveL : host.sec.paveR;
  const eW = side * Math.abs(worldT(host, p.i, p.f, side * pave));
  // (the point R + u N on the way's cross line lies at host lateral p.t + u c)
  const u = (eW - p.t) / c;
  // the edge point's station on the host: moved along it by u (N . T_host)
  const s2 = Math.min(
    al.length,
    Math.max(0, p.s + u * (tz * al.tx[p.i] - tx * al.tz[p.i])),
  );
  const i2 = Math.min(al.n - 2, sampleAt(al, s2));
  const f2 = Math.min(
    1,
    Math.max(0, (s2 - al.s[i2]) / (al.s[i2 + 1] - al.s[i2] || 1)),
  );
  return {
    u,
    sg: -side * Math.sign(c),
    h: net.surfaceAt(host, i2, f2, side * pave),
  };
}

const sampled = (a: Float64Array, i: number, f: number): number => {
  const j = Math.min(a.length - 1, Math.max(0, i));
  return a[j] + (a[Math.min(a.length - 1, j + 1)] - a[j]) * f;
};

/**
 * Pavement scale of way `w` at sample i + fraction f (1 = its template section): its width scale `k`, and on a side
 * (0 left, 1 right) also the lanes it gains there (`kx`).
 */
export function scaleAt(w: Way, i: number, f = 0, side?: 0 | 1): number {
  const k = w.k ? sampled(w.k, i, f) : 1;
  return side !== undefined && w.kx ? k * sampled(w.kx[side], i, f) : k;
}

/** Way `w`'s pavement is not its section's width somewhere (`k` / `kx`): laterals need converting. */
export const scaled = (w: Way): boolean => !!(w.k || w.kx);

/**
 * World lateral (m from the centreline, + left) of section lateral t on way `w` at sample i + f. `extra` false: as if
 * no lane were gained (`kx`) - a lane line of the lanes along the curve (`Way.lanes`) is placed in those metres.
 */
export function worldT(
  w: Way,
  i: number,
  f: number,
  t: number,
  extra = true,
): number {
  if (!w.k && !(extra && w.kx)) return t;
  const side = t >= 0 ? 0 : 1;
  const k = scaleAt(w, i, f, extra ? side : undefined);
  const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
  const u = Math.abs(t);
  return Math.sign(t) * (u <= pave ? u * k : u - pave * (1 - k));
}

/** Way `w`'s wall line past its foot on one side at sample i (section m): the template's offset + the verge (`wallOut`). */
export function wallOff(w: Way, i: number, side: 0 | 1): number {
  const o = w.wallOut?.[side];
  return (
    w.tpl.daylight.wallOffset +
    (o ? o[Math.min(o.length - 1, Math.max(0, i))] : 0)
  );
}

/** The widest verge of way `w` (m, `wallOut`). */
export function maxVerge(w: Way): number {
  let m = 0;
  if (w.wallOut)
    for (const o of w.wallOut) for (const v of o) m = Math.max(m, v);
  return m;
}

/** Section lateral of world lateral t on way `w` at sample i + f (inverse of `worldT`). */
export function sectionT(w: Way, i: number, f: number, t: number): number {
  if (!scaled(w)) return t;
  const side = t >= 0 ? 0 : 1;
  const k = scaleAt(w, i, f, side);
  const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
  const u = Math.abs(t);
  return Math.sign(t) * (u <= pave * k ? u / k : u + pave * (1 - k));
}

/**
 * A road's edge near a node on the side a way leaves it, for that way's mouth on it (`Network.stageMouth`): the edge
 * point at a station (`inset` m inside the pavement), a point's station and its offset from the line towards that side,
 * the pavement half width on that side at a station, and the line's direction at the node.
 */
interface MouthLine {
  edge: (s: number, inset: number) => [number, number];
  onStage: (x: number, z: number) => { s: number; lat: number };
  paveAt: (s: number) => number;
  tx0: number;
  tz0: number;
  /**
   * A through road: opens its edge on the arm's side between two stations (`Way.mouthGaps`). Returns how far the
   * opening runs out from the node along each of its two ways (m, 0 = not onto that way).
   */
  gap?: (s0: number, s1: number) => [number, number];
}

/**
 * How far from its end at a node a through road's crosswalk beside the mouth there lies (`Junction.mouth.hostArms`; 0:
 * the way has no mouth's junction at that end). The way runs uncut into that junction (`Way.cut0` / `cut1` = 0).
 */
export function hostCut(net: Network, w: Way, atEnd: boolean): number {
  for (const j of net.junctions)
    for (const h of j.mouth?.hostArms ?? [])
      if (h.way === w && h.atEnd === atEnd) return h.cut;
  return 0;
}

/** Is arc length `s` of `w`, side 0 = left, in a joining road's mouth (`Way.roadMouths`)? */
export function inRoadMouth(w: Way, side: 0 | 1, s: number): boolean {
  return !!w.roadMouths?.some(
    (g) => g.left === (side === 0) && s > g.from && s < g.to,
  );
}

export interface NetNode {
  id: number;
  x: number;
  z: number;
  flags: number;
  /** m along the stage road, -1 = not on it. */
  stage: number;
  ends: { way: Way; atEnd: boolean }[];
  /** Height all ways meeting here are pinned to. */
  h: number;
  junction?: Junction;
  kind: 'end' | 'joint' | 'junction' | 'stage';
  /** Ramps merge into a through road here (no junction polygon). */
  merge?: boolean;
  /** The two ways that run through this node as one road (`NetworkDef.throughJunctions`): not cut back here. */
  through?: [Way, Way];
  /** ... past a side road merging into them by a map's patch (`mergeInto`): made one line here (`joinThrough`). */
  mergeThrough?: { way: Way; atEnd: boolean }[];
}

export interface JunctionArm extends ArmGeo {
  way: Way;
  atEnd: boolean;
  node: NetNode;
}

/** A junction of unpaved ways alone (forest tracks, footpaths). */
export const unpaved = (j: Junction): boolean =>
  j.arms.length > 0 && j.arms.every((a) => a.way.tpl.pave === 'terrain');

export interface Junction {
  index: number;
  nodes: NetNode[];
  arms: JunctionArm[];
  poly: number[];
  corners: (CornerGeo & { rise: number })[];
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  /** Paving surface (the dominant arm's). */
  surface: Way['tpl']['surface'];
  rank: number;
  /** Inside a survey plaza (`NetworkDef.plazas`): the plaza's surface stands for it (not drawn, no ground of its own). */
  plaza?: boolean;
  /** ... and its traffic signals stand on the plaza's islands and corners. */
  plazaSignals?: boolean;
  /**
   * A side way's mouth on the stage road (`NetworkDef.sideMouths`, `stageMouth`): its paving from the stage edge up the
   * way to its cut, with a rounded corner each side; its height eases from the stage edge onto the way: along the way
   * (m from the node), from where each of its edges leaves the stage edge (`cL` / `cR`, the arm's left / right) to the
   * cut (`cut`), where the way's own surface starts.
   */
  mouth?: {
    way: Way;
    atEnd: boolean;
    cL: number;
    cR: number;
    cut: number;
    /** The road it opens onto where that is not the stage road: a through road's two ways (`throughJunctions`). */
    host?: [Way, Way];
    /**
     * That road's two arms at the node, each `cut` where the mouth's opening ends on it (+ HOST_CROSSING): a
     * crosswalk goes across the through road there, beside the mouth, as at any junction's arm - but no stop bar.
     */
    hostArms?: JunctionArm[];
  };
}

/** A space lanes enclose, worked into paving and kerbed islands (`NetworkDef.islands`, `Network.buildChannels`). */
export interface NetChannel extends Channel {
  /** The nearest road beside it: the fill takes its asphalt. */
  way?: Way;
  /** Its islands' kerb height (m): the tallest kerb of the roads round it. */
  kerbH: number;
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

/** A piece of city street space (`NetworkDef.streetSpace`) with its box: paved under the roads. */
export interface Under {
  kind: 'road' | 'walk';
  area: number[];
  holes: number[][];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** A trench road's end is a survey plaza's paving this near its surveyed level (m) ... */
const PLAZA_TOP_OFF = 0.55;
/** ... over at least this length (m). */
const PLAZA_TOP_RUN = 15;

/** A survey plaza (`NetworkDef.plazas`) with its box. */
export interface Plaza {
  area: number[];
  islands: { kind: string; pts: number[] }[];
  /** OSM zebra crossings over it (x, z polylines). */
  crosswalks: number[][];
  /** Its painted lines (`NetworkDef.plazas` lines). */
  lines: { pts: number[]; yellow?: boolean; width?: number }[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** The street ends on its rim: point, height (the street's surface across its pavement there). */
  rim: { x: number; z: number; y: number }[];
  /** Its surveyed paving height at (x, z) (`plazaDips`: the spots of its top), undefined without spots. */
  level?: (x: number, z: number) => number;
  /** The spots of its top (x, z, y; `plazaDips`). */
  spots?: [number, number, number][];
}

export interface Crossing {
  upper: Way;
  lower: Way;
  sU: number;
  sL: number;
  /** |sin| of the crossing angle. */
  sin: number;
  x: number;
  z: number;
  /** The upper way runs on a tunnel slab (not on a deck of its own). */
  overSlab: boolean;
}

export type NaturalHeight = (x: number, z: number) => number;

/** How far a road class's designed profile may leave the land (m): a parkway is built, a lane follows the ground. */
function profileTol(rank: number): number {
  return rank >= 7 ? 0.6 : rank >= 5 ? 0.45 : 0.35;
}

/** A crossing's height demand on a way at station s: dip to / rise to / hold y, flat over +-flat, grade g. */
export interface Dip {
  w: Way;
  s: number;
  y: number;
  flat: number;
  g: number;
  mode: 'down' | 'up' | 'force';
}

/** The road running on from the stage's start / end is bent onto the stage's line over this far (m, `alignRunOns`). */
const RUN_ON_BEND = 30;
/** ... and takes the stage's cross slope at the joint, eased into its own over this far (m, `runOnSlopes`). */
const RUN_ON_FALL = 20;
/**
 * An at-grade side road's cut moves out to clear its square end of the stage's paving; a sharply angled one (sin of
 * its angle under SKEW_SIN) at most SKEW_ACUTE m - its long thin mouth covers the rest, and its grade stays.
 */
const SKEW_SIN = 0.6;
const SKEW_ACUTE = 1;
/**
 * An at-grade side road takes the stage edge's height at its mouth (`meetStageEdges`): a corner this near the edge or
 * nearer (m, the paved mouth's own blend), eased out along the way at most TEE_GRADE steeper than it was.
 */
const TEE_BLEND = 5;
const TEE_REACH = 10;
const TEE_GRADE = 0.03;
/** A side road's walls start this far (m) past its cut where it meets the stage road at grade (`atGrade`). */
const STAGE_TEE_WALL = 4;

export class Network {
  readonly ways: Way[] = [];
  readonly nodes = new Map<number, NetNode>();
  readonly junctions: Junction[] = [];
  /** Survey plazas (`NetworkDef.plazas`). */
  readonly plazas: Plaza[];
  /** City street space (`NetworkDef.streetSpace`): paved under the roads. */
  readonly under: Under[];
  /** Its raised medians (outlines). */
  readonly underMedians: number[][];
  /** Small city parks (`NetworkDef.parks`): footpaths and fountains. */
  readonly parks: NetPark[];
  readonly beds: NonNullable<NetworkDef['beds']>;
  /** `NetworkDef.pavedMedians`: stretches with a wide paved median. */
  private readonly pavedMedians: NonNullable<NetworkDef['pavedMedians']>;
  /** Concrete pads in the medians (`NetworkDef.medianPads`). */
  readonly medianPads: { at: number[]; rise?: number }[];
  /** Protected bike lanes on street centrelines (`NetworkDef.bikeLanes`). */
  readonly bikeLanes: number[][];
  /** Red bus lanes (`NetworkDef.busLanes`). */
  readonly busLanes: number[][];
  /** Painted median outlines (`NetworkDef.paintedMedians`). */
  readonly paintedMedians: number[][];
  /** Painted gores (`NetworkDef.paintedGores`). */
  readonly paintedGores: number[][];
  /** Junctions painted as traced (`NetworkDef.tracedMarks`). */
  readonly tracedMarks: NonNullable<NetworkDef['tracedMarks']>;
  /** Kerbed gore islands (`NetworkDef.kerbedIslands`). */
  readonly kerbedIslands: NonNullable<NetworkDef['kerbedIslands']>;
  /** The roads in the trench under a plaza (`trimToPlazas`): their open cut is never paved over. */
  readonly trench = new Set<Way>();
  readonly crossings: Crossing[] = [];
  /** Stage road = ways[0]. */
  readonly stage: Way;
  /** Stage sample where the run-out (`RoadDef.runout`) begins: its profile is a piece of its own; n = none. */
  private runoutFrom = Infinity;
  /** `NetworkDef.corridorFrom`: no corridor before this stage station (m). */
  private corridorFrom = 0;
  /** Centreline segments (way, sample) for proximity queries. */
  lines = new Grid<number>(24);
  /** A way moved since `lines` was built (`shiftEnd`, `separate`): its segments may lie outside the cells listing them. */
  /** `lines`' segments by id (way, sample, geometry as indexed). */
  private lineTable = new SegTable();
  /** `pavementAt`'s stage station of a highway ramp's sample (way index * 65536 + sample). */
  private rampStation = new Map<number, number>();
  /** Patches whose target was not found (dev warning, test). */
  readonly missingPatches: unknown[];
  /** Solver state kept for the map viewer / tests: land profiles per way and the crossing dips applied. */
  readonly debug: {
    base: Float64Array[];
    dips: Dip[];
    trace: string[];
    /** Profile samples set by surveyed spot heights. */
    surveyed: number;
    /** Stage samples held at the template width (`stageScale`: tunnel, contact), m along to the nearest. */
    widthHeld?: Float64Array;
    /** The stage's land profile with its survey, before the design fit. */
    raw?: Float64Array;
  } = {
    base: [],
    dips: [],
    trace: [],
    surveyed: 0,
  };
  private readonly natural: NaturalHeight;
  /** `NetworkDef.spotTrust` (m). */
  private readonly spotTrust: number;
  /** Surveyed spot heights (x, y, z flat) and their grid (network_survey.py). */
  private spots?: { pts: Float64Array; grid: Grid<number> };
  /** The survey's deck tops (`survey.decks`): only the samples of a way on its own deck take them. */
  private deckSpots?: { pts: Float64Array; grid: Grid<number> };
  /** `NetworkDef.spotTops`: the boxes, and per spot in one the roads it counts for (`spotOwners`). */
  private spotTops: [number, number, number, number][] = [];
  /** `NetworkDef.splitDecks`: the boxes. */
  private splitBoxes: [number, number, number, number][] = [];
  private spotOwner = new Map<number, Set<Way>>();
  /** ... the spots on a split's deck by its node (each branch's, wherever it lies across the deck). */
  private spotAtSplit = new Set<number>();
  /** Surveyed retaining wall segments [x0, z0, x1, z1] flat + grid, the stage metres the survey covers. */
  private surveyWalls?: { segs: number[]; grid: Grid<number>; until: number };
  /** The surveyed cross slope points (`NetworkDef.falls`) and their grid. */
  private falls?: { pts: number[]; h?: (number | null)[]; grid: Grid<number> };
  /** Per corridor way its surveyed height over the stage road's at its station (`corridorRise`), made on first use. */
  readonly rises = new Map<Way, Float64Array>();
  private stageRise?: Float64Array;
  private readonly wallStyles: NonNullable<NetworkDef['wallStyles']>;
  private readonly masonry: NetworkDef['masonry'];
  /** The map's stone is dirty mixed stone (`NetworkDef.stone`). */
  readonly stained: boolean;
  private readonly mouthCorners: NonNullable<NetworkDef['mouthCorners']>;
  private readonly deckStyles: NonNullable<NetworkDef['deckStyles']>;
  private readonly rampRails: NonNullable<NetworkDef['rampRails']>;
  private readonly banks: NonNullable<NetworkDef['banks']>;
  private readonly ownWalls: NonNullable<NetworkDef['ownWalls']>;
  private readonly pavement: NonNullable<NetworkDef['pavement']>;
  private readonly tunnelDefs: NonNullable<NetworkDef['tunnels']>;
  private readonly openBeside: NonNullable<NetworkDef['openBeside']>;
  /** Nodes a patch placed and holds (`moveNode` `hold`): `clearNodes` and `separate` leave them. */
  private heldNodes = new Set<number>();
  /** Edges whose line a patch holds (`holdLine`): `separate` leaves them where the data has them. */
  private heldLines = new Set<string>();
  /** Way sides a patch leaves plain (`plainSide`, "<way id>/<side>"): no kerb or planted strip there. */
  /** Sand barrel rows per rigid nose ("<edge>/<side>", `cushion` patches; v2/dressing.ts `cushionPlan`). */
  cushions = new Map<string, { rows: number[]; nose: number }[]>();
  /** Jersey dividers per way side ("<edge>/<side>", `divider` patches), clipped to where they fit (`dividers`). */
  private dividerDefs = new Map<string, [number, number][]>();
  private readonly dividerRunsOf = new Map<string, [number, number][]>();
  /** Edge lines left unpainted per way side ("<edge>/<side>": [from, to] m along the way), `paintGore` patches. */
  noEdgeLines = new Map<string, [number, number][]>();
  readonly paintEdits: PaintEdits;
  readonly leanIslands: boolean;
  /** `NetworkDef.wallsPastMouths`. */
  private readonly wallsPastMouths: boolean | readonly number[];
  /** Painted gores per way side ("<edge>/<side>": [tip, wide end] m along the way), `paintGore` patches. */
  paintGoreSpans = new Map<string, [number, number][]>();
  private plainSides = new Map<string, number>();
  /** Way sides whose plain paving runs further on to the stage road (`plainSide` `gore`, m). */
  private plainGoreReach = new Map<string, number>();
  private plainGoreStep = new Map<string, number>();
  /** Street level over a tunnel edge's openings (patch `roofLevel`). */
  private roofLevels = new Map<string, [number, number]>();
  /** An edge's own heights at stations along it (patch `holdHeights`). */
  private heldHeights = new Map<string, [number, number][]>();
  /** Way sides a patch keeps an ordinary street side (`streetSide`, "<way id>/<side>"). */
  private streetSides = new Set<string>();
  /** A street's own half widths and sidewalks (patch `sideWidths`). */
  private sideWidths: PatchResult['sideWidths'] = new Map();
  private readonly medianFences: NonNullable<NetworkDef['medianFences']>;
  private readonly delineators: NonNullable<NetworkDef['medianDelineators']>;
  private readonly medianBeds: NonNullable<NetworkDef['medianBeds']>;
  /** The map's ground fences, solid lane stretches, gore hatching and lane bars (`NetworkDef`). */
  readonly roadFences: NonNullable<NetworkDef['roadFences']>;
  readonly sidewalkWalls: NonNullable<NetworkDef['sidewalkWalls']>;
  readonly fenceBeside: NonNullable<NetworkDef['fenceBeside']>;
  readonly solidLanes: NonNullable<NetworkDef['solidLanes']>;
  /** `NetworkDef.rampLineDots`. */
  readonly rampLineDots: NetworkDef['rampLineDots'];
  readonly goreHatch: boolean;
  /** `NetworkDef.stageRibbon`. */
  readonly stageRibbon: boolean;
  /** `NetworkDef.loadFirst`. */
  readonly loadFirst?: number[];
  /** `NetworkDef.within`. */
  readonly within?: number;
  /** `NetworkDef.stageOnNetwork` (only under `stageRibbon`). */
  readonly stageOnNetwork: boolean;
  /** `NetworkDef.pathsKept`. */
  readonly pathsKept: boolean;
  /** `NetworkDef.stageKept`: the v1 stage road; its way takes that road's heights and crown, never writes them back. */
  private kept?: Road;
  /**
   * `NetworkDef.stageKept`: the ground the wheels drive (`TerrainGenerator.height`, set once the network is built):
   * the side ways' and junctions' paving is drawn lying on it.
   */
  drape?: (x: number, z: number, level?: number) => number;
  /** `stageKept`: a junction's paving on and round the end of a bridge of the v1 map's (`pavingAtDeck`; NaN off it). */
  deckLevel?: (x: number, z: number) => number;
  /** `NetworkDef.pathsKept`: the map's own roads, whose ribbons a street of the network runs on from. */
  paths?: PathNetwork;
  /** `NetworkDef.wornEdges` (set by the World). */
  worn?: WornEdges;
  /** `NetworkDef.stageKept`. */
  get stageKept(): boolean {
    return !!this.kept;
  }
  /** `NetworkDef.zebras`. */
  readonly zebras: NonNullable<NetworkDef['zebras']>;
  /** `NetworkDef.laneMouths`. */
  private readonly laneMouths: NonNullable<NetworkDef['laneMouths']>;
  /** `NetworkDef.carvedLand`: the land between two roads keeps its carved banks (`NetField` between-roads cap). */
  readonly carvedLand: boolean;
  /** `NetworkDef.levelGaps`, then `pavedLots`: the outlines (and each channel's fill, `buildChannels`). */
  readonly levelGaps: number[][];
  /** `NetworkDef.pavedLots`, the last of `pavedGaps`. */
  readonly pavedLots: number[][];
  /** The map's own `levelGaps` (no channels) and `pavedLots`: paved flush with the lanes round them (`GapSkin`). */
  readonly pavedGaps: number[][];
  /** `NetworkDef.islands`: the spaces lanes enclose, each worked into paving and kerbed islands (`buildChannels`). */
  readonly channels: NetChannel[] = [];
  /** `NetworkDef.shoulders`. */
  readonly shoulders: NonNullable<NetworkDef['shoulders']>;
  /** `NetworkDef.sideMouths`: side ways meet the stage road at grade, in a paved mouth (`stageMouth`). */
  readonly sideMouths: boolean;
  /** `NetworkDef.throughJunctions`. */
  readonly throughJunctions: boolean;
  /** `NetworkDef.sweepingCorners`. */
  private readonly sweepingCorners: [number, number, number][];
  /** `NetworkDef.squareMouths`. */
  private readonly squareMouths: [number, number, number][];
  /** `NetworkDef.wornJunctions`. */
  readonly wornJunctions: boolean;
  /** `NetworkDef.seamMouths`. */
  readonly seamMouths: ReadonlySet<string>;
  /** `NetworkDef.wornLines`. */
  readonly wornLines: NonNullable<NetworkDef['wornLines']>;
  /** `NetworkDef.streetAhead`: the ways left out (undefined: off). */
  private readonly streetAhead?: ReadonlySet<string>;
  /** `NetworkDef.levelCorners`. */
  readonly levelCorners: boolean;
  /** `NetworkDef.exactJunctions`. */
  readonly exactJunctions: boolean;
  /** The ways of a fork on one height line (`NetworkDef.levelForks`): a wall between two of them stays under the upper. */
  readonly forked = new Set<Way>();
  /** The ways a mouth opens onto (`Junction.mouth.host`): their kerbs and sidewalks open there. */
  readonly mouthHosts = new Set<Way>();
  readonly laneBars: readonly number[];
  private readonly weathered: NonNullable<NetworkDef['weatheredBarriers']>;
  private readonly paveNear = new Map<number, Projection>();
  /** Wall samples beside another, unrelated road at their level (`dividingWalls`): way, side, sample, that road. */
  private divides: [Way, 0 | 1, number, Way][] = [];

  constructor(
    def: NetworkDef,
    road: Road,
    natural: NaturalHeight,
    /** The map's street tiles (`MapDef.cityStreets`): its side ways' paving under its own stage ribbon. */
    city?: CityStreets,
    /** `stageKept`: the road surface of the v1 map's bridge over a point (NaN off every bridge). */
    readonly keptDeck?: NaturalHeight,
  ) {
    this.natural = natural;
    this.spotTrust = def.spotTrust ?? SPOT_TRUST;
    this.plazas = (def.plazas ?? []).map((p) => {
      const xs = p.area.filter((_, i) => i % 2 === 0);
      const zs = p.area.filter((_, i) => i % 2 === 1);
      return {
        area: p.area,
        islands: p.islands ?? [],
        crosswalks: p.crosswalks ?? [],
        lines: p.lines ?? [],
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minZ: Math.min(...zs),
        maxZ: Math.max(...zs),
        rim: [],
      };
    });
    const box = (area: number[]) => {
      const xs = area.filter((_, i) => i % 2 === 0);
      const zs = area.filter((_, i) => i % 2 === 1);
      return {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minZ: Math.min(...zs),
        maxZ: Math.max(...zs),
      };
    };
    const sp = def.streetSpace;
    this.under = [
      ...(sp?.road ?? []).map((u) => ({ kind: 'road' as const, ...u })),
      ...(sp?.walk ?? []).map((u) => ({ kind: 'walk' as const, ...u })),
    ]
      .filter((u) => u.area.length >= 6)
      .map((u) => ({
        kind: u.kind,
        area: u.area,
        holes: u.holes ?? [],
        ...box(u.area),
      }));
    this.underMedians = (sp?.medians ?? []).filter((m) => m.length >= 6);
    this.parks = def.parks ?? [];
    this.beds = def.beds ?? [];
    this.pavedMedians = def.pavedMedians ?? [];
    this.medianPads = (def.medianPads ?? []).map((p) =>
      Array.isArray(p) ? { at: p } : p,
    );
    this.bikeLanes = def.bikeLanes ?? [];
    this.busLanes = def.busLanes ?? [];
    this.paintedMedians = def.paintedMedians ?? [];
    // (a copy: `paintGore` patches add theirs, and the map's own list is shared by its stages' worlds)
    this.paintedGores = [...(def.paintedGores ?? [])];
    this.tracedMarks = def.tracedMarks ?? [];
    this.kerbedIslands = def.kerbedIslands ?? [];
    this.wallStyles = def.wallStyles ?? [];
    this.masonry = def.masonry;
    this.stained = def.stone === 'mixed';
    this.mouthCorners = def.mouthCorners ?? [];
    this.deckStyles = def.deckStyles ?? [];
    this.rampRails = def.rampRails ?? [];
    this.banks = def.banks ?? [];
    this.ownWalls = def.ownWalls ?? [];
    this.edgeWalls = def.edgeWalls ?? [];
    this.pavement = def.pavement ?? [];
    this.tunnelDefs = def.tunnels ?? [];
    this.openBeside = def.openBeside ?? [];
    this.medianFences = def.medianFences ?? [];
    this.delineators = def.medianDelineators ?? [];
    this.medianBeds = def.medianBeds ?? [];
    this.roadFences = def.roadFences ?? [];
    this.sidewalkWalls = def.sidewalkWalls ?? [];
    this.fenceBeside = def.fenceBeside ?? [];
    this.solidLanes = def.solidLanes ?? [];
    this.rampLineDots = def.rampLineDots;
    this.goreHatch = def.goreHatch ?? false;
    this.stageRibbon = def.stageRibbon ?? false;
    this.loadFirst = def.loadFirst;
    this.within = def.within;
    this.stageOnNetwork = this.stageRibbon && !!def.stageOnNetwork;
    this.pathsKept = !!def.pathsKept;
    this.kept = def.stageKept ? road : undefined;
    this.zebras = def.zebras ?? [];
    this.laneMouths = def.laneMouths ?? [];
    this.carvedLand = def.carvedLand ?? false;
    this.pavedLots = def.pavedLots ?? [];
    this.pavedGaps = [...(def.levelGaps ?? []), ...this.pavedLots];
    this.levelGaps = [...this.pavedGaps];
    this.shoulders = def.shoulders ?? [];
    this.sideMouths = def.sideMouths ?? false;
    this.throughJunctions = def.throughJunctions ?? false;
    this.wornJunctions = def.wornJunctions ?? false;
    this.sweepingCorners = def.sweepingCorners ?? [];
    this.squareMouths = def.squareMouths ?? [];
    this.seamMouths = new Set(def.seamMouths);
    this.wornLines = def.wornLines ?? { bare: [], lines: [] };
    this.paintEdits = def.paintEdits ?? {};
    this.leanIslands = def.leanIslands ?? false;
    this.wallsPastMouths = def.wallsPastMouths ?? false;
    this.levelCorners = def.levelCorners ?? false;
    if (def.streetAhead)
      this.streetAhead = new Set(
        def.streetAhead === true ? [] : def.streetAhead.except,
      );
    this.exactJunctions = def.exactJunctions ?? false;
    this.laneBars = def.laneBars ?? [];
    this.weathered = def.weatheredBarriers ?? [];
    const sw = def.data.survey;
    if (sw?.walls?.length && sw.wallsUntil) {
      const segs: number[] = [];
      const grid = new Grid<number>(32);
      for (const l of sw.walls)
        for (let k = 0; k + 3 < l.length; k += 2) {
          const [x0, z0, x1, z1] = [l[k], l[k + 1], l[k + 2], l[k + 3]];
          const r = WALL_SURVEY_REACH;
          grid.add(
            segs.length / 4,
            Math.min(x0, x1) - r,
            Math.min(z0, z1) - r,
            Math.max(x0, x1) + r,
            Math.max(z0, z1) + r,
          );
          segs.push(x0, z0, x1, z1);
        }
      this.surveyWalls = {
        segs,
        grid,
        until:
          sw.wallsUntil *
          (road.runoutFrom / Math.max(1, def.data.stage.length)),
      };
    }
    const {
      data,
      pins,
      held,
      heldLines,
      plainSides,
      plainGores,
      plainSteps,
      roofLevels,
      heldHeights,
      streetSides,
      sideWidths,
      cushions,
      dividers,
      props,
      paintGores,
      structures,
      missing,
    } = applyPatches(def.data, def.patches);
    this.missingPatches = missing;
    this.cushions = cushions;
    this.dividerDefs = dividers;
    this.paintGoreSpans = paintGores;
    this.heldNodes = held;
    this.heldLines = heldLines;
    this.plainSides = plainSides;
    this.plainGoreReach = plainGores;
    this.plainGoreStep = plainSteps;
    this.roofLevels = roofLevels;
    this.heldHeights = heldHeights;
    this.streetSides = streetSides;
    this.sideWidths = sideWidths;
    if (def.falls?.length) {
      const grid = new Grid<number>(16);
      const r = FALL_REACH;
      for (let j = 0; j * 5 < def.falls.length; j++) {
        const fx = def.falls[j * 5];
        const fz = def.falls[j * 5 + 1];
        grid.add(j, fx - r, fz - r, fx + r, fz + r);
      }
      this.falls = { pts: def.falls, h: def.fallHeights, grid };
    }
    this.spots = spotsOf(def.data.survey?.heights);
    this.deckSpots = spotsOf(def.data.survey?.decks);
    this.spotTops = def.spotTops ?? [];
    this.splitBoxes = def.splitDecks ?? [];
    // --- 1. ways ---------------------------------------------------------------------------------------------
    this.stage = this.addStage(def, road);
    if (def.surveyed) this.surveyStage(def, data, road);
    // the OSM layers before any structure is solved (right of way needs them: a road crossing under a bridge is no neighbour)
    this.tagSets = data.tagSets;
    this.deckDefs = def.decks ?? [];
    this.bridges = def.bridges ?? [];
    this.deckArches = def.deckArches ?? [];
    const sc = road.runoutFrom / Math.max(1, data.stage.length);
    this.stageSpans = data.stage.spans.map((sp) => [
      sp.from * sc,
      sp.to * sc,
      sp.kind === 'bridge' ? 1 : -1,
    ]);
    {
      const sc = road.runoutFrom / Math.max(1, data.stage.length);
      this.stageBridges = data.stage.spans
        .filter((sp) => sp.kind === 'bridge')
        .map((sp) => [sp.from * sc, sp.to * sc]);
    }
    if (road.runoutFrom < road.length)
      this.runoutFrom = Math.max(1, sampleAt(this.stage.al, road.runoutFrom));
    this.corridorFrom = def.corridorFrom ?? 0;
    this.holdTunnels(data, road);
    // (the survey narrows the parkway only from `surveyWidthsFrom` on: the template's width before it)
    const from = def.surveyWidthsFrom;
    const taper = def.surveyWidthsTaper ?? 0;
    if ((from !== undefined || taper > 0) && data.stage.widths?.length) {
      const tplW = this.stage.sec.paveL + this.stage.sec.paveR;
      const rows = data.stage.widths;
      data.stage.widths = templateWidths(
        rows,
        rows.map(
          ([m, wd]) => wd >= SURVEY_WIDE || (from !== undefined && m < from),
        ),
        tplW,
        taper,
      );
    }
    if (data.stage.widths?.length) {
      const w = this.stage;
      w.widths = {
        st: data.stage.widths,
        scale: data.stage.length / Math.max(1, road.runoutFrom),
      };
      const d = this.heldDistance(this.stageTunnelHeld(data, road));
      const pre = new Float64Array(w.al.n);
      for (let i = 0; i < w.al.n; i++)
        pre[i] =
          1 +
          (surveyK(w, w.al.s[i] * w.widths.scale) - 1) *
            smoothstep(0, WIDTH_EASE, d[i]);
      w.widths.pre = pre;
    }
    for (const e of data.edges) {
      if (e.pts.length < 4) continue;
      this.addWay(e, data.tagSets, def);
    }
    this.indexLines();
    // --- nodes ----------------------------------------------------------------------------------------------------
    const scale = road.runoutFrom / Math.max(1, data.stage.length);
    for (const [id, x, z, flags, along] of data.nodes)
      this.nodes.set(id, {
        id,
        x,
        z,
        flags,
        stage: along >= 0 ? along * scale : -1,
        ends: [],
        h: 0,
        kind: 'end',
      });
    for (const w of this.ways) {
      if (w.stage) continue;
      this.nodes.get(w.nodes[0])?.ends.push({ way: w, atEnd: false });
      this.nodes.get(w.nodes[1])?.ends.push({ way: w, atEnd: true });
    }
    if (from !== undefined || taper > 0) this.surveyWidthsFrom(from, taper);
    // a mainline's surveyed width carries on only through a joint with another surveyed one
    for (const w of this.ways)
      if (!w.stage && w.widths)
        w.widths.ease = [0, 1].map((k) => {
          const nd = this.nodes.get(w.nodes[k]);
          const other = nd?.ends.filter((e) => e.way !== w) ?? [];
          return (
            !nd || nd.stage >= 0 || other.length !== 1 || !other[0].way.widths
          );
        }) as [boolean, boolean];
    // --- sections (templates, divided-road sides) ------------------------------------------------------------------
    this.assignRoles();
    this.buildSections();
    this.stageNodes();
    // --- right of way: a road alongside a higher-ranked one is moved off it, then the sections are redone ----------
    this.lines = new Grid<number>(24);
    this.indexLines();
    if (this.separate()) {
      this.lines = new Grid<number>(24);
      this.indexLines();
    }
    // (after it: a branch beside its sibling on their deck is no neighbour to push off)
    if (this.splitDecks()) {
      this.lines = new Grid<number>(24);
      this.indexLines();
    }
    this.buildSections();
    // the stage pavement and the parkway mainlines at their surveyed widths (after the layout passes: every alignment
    // stays where it was)
    this.mainlineScale();
    this.widenSplits();
    this.stageScale(data, road);
    // --- 2. junctions ---------------------------------------------------------------------------------------------
    this.buildJunctions();
    this.buildMouths();
    this.markStageLook();
    // --- 3. structures ---------------------------------------------------------------------------------------------
    this.corridor();
    this.structuresFromTags(data, structures, def, road);
    this.tagSets = data.tagSets;
    this.findCrossings();
    this.joinDecks();
    this.twinDecks();
    this.pairDecks();
    this.nearCrossings();
    // --- 4. vertical design -----------------------------------------------------------------------------------------
    this.profiles(pins);
    if (def.levelForks) this.levelForks();
    this.unifySlabs();
    this.coupleCorridor();
    this.trimToPlazas();
    // --- 5. cross slopes, walls ------------------------------------------------------------------------------------
    this.crossSlopes();
    this.coupleMerges();
    if (this.kept) this.lieOnLand();
    this.gores();
    this.medianGores();
    this.dividers();
    this.patchGores();
    this.plainGores();
    this.portalIslands();
    this.surveyVerges();
    this.resolveProps(road, props, city);
    this.openLaneMouths();
    this.buildChannels(def);
    this.mouthLandings();
    this.meetStageEdges();
    this.jointLines();
    this.lineRuns?.settled();
    if (this.kept) return;
    for (let i = 0; i < road.samples.length; i++) {
      const s = road.samples[i];
      s.y = valueAt(this.stage.al, this.stage.y, s.dist);
    }
  }

  /**
   * Where a road runs on from one way as another (a joint: the only two arms there, or the two a ramp merges between),
   * each way's end row lies square to its own curve, leaving a wedge of bare ground across the road on the outside of
   * the slight angle between them. One of the two is told to pave it (`Way.joinFill`), and a ramp merging there learns
   * both (`Way.mergeJoin`). Drawing only: the ways' lines and the driven ground stay.
   */
  private jointLines(): void {
    for (const nd of this.nodes.values()) {
      if (nd.kind !== 'joint') continue;
      const through = nd.ends.filter(
        (e) => !(e.atEnd ? e.way.merge1 : e.way.merge0),
      );
      if (through.length !== 2 || through[0].way === through[1].way) continue;
      if (through.some((e) => (e.atEnd ? e.way.cut1 : e.way.cut0) > 0))
        continue;
      for (const e of through)
        (e.way.runsOn ??= [false, false])[e.atEnd ? 1 : 0] = true;
      // (each way's direction out of it through this end)
      const [a, b] = through.map((e) => {
        const o = pointAt(e.way.al, e.atEnd ? e.way.al.length : 0, {
          x: 0,
          z: 0,
          tx: 0,
          tz: 0,
        });
        const d = e.atEnd ? 1 : -1;
        return [o.tx * d, o.tz * d];
      });
      const cos = -(a[0] * b[0] + a[1] * b[1]);
      // (already one line: left exactly as it is)
      if (cos < JOINT_STRAIGHT) continue;
      // (a ramp merging here is stitched to whichever of the two it lies beside: their widths can differ)
      for (const e of nd.ends) {
        const end = e.atEnd ? 1 : 0;
        const host = e.way.into[end];
        if (host !== through[0].way && host !== through[1].way) continue;
        (e.way.mergeJoin ??= [])[end] = {
          a: through[0].way,
          b: through[1].way,
          x: nd.x,
          z: nd.z,
          tx: a[0],
          tz: a[1],
        };
      }
      // (the two end rows lie square to their own curves: the wedge of bare ground between them is filled)
      const [e0, e1] = through;
      (e0.way.joinFill ??= [])[e0.atEnd ? 1 : 0] = {
        way: e1.way,
        atEnd: e1.atEnd,
        flip: e0.atEnd === e1.atEnd,
      };
    }
  }

  /**
   * `NetworkDef.stageKept`: the ground is the map's v1 one, so a side way lies on it - no designed grade line, which
   * would run under a lane that climbs steeply on its v1 path. A bridge lies on the v1 map's deck; one it has none for,
   * and bores, keep their solved heights.
   */
  private lieOnLand(): void {
    for (const w of this.ways) {
      if (w.stage) continue;
      const { n, x, z } = w.al;
      const kept = this.onKeptDeck(w);
      for (let i = 0; i < n; i++)
        if (w.st[i] === ST_DECK) {
          if (!kept) continue;
          const deck = this.keptDeck!(x[i], z[i]);
          // (past the v1 deck's ends its ground)
          if (Number.isNaN(deck)) w.st[i] = ST_GROUND;
          w.y[i] = Number.isNaN(deck) ? this.natural(x[i], z[i]) : deck;
        } else if (w.st[i] !== ST_TUNNEL) w.y[i] = this.natural(x[i], z[i]);
    }
  }

  /**
   * Every way's property track (`props.ts`), later sources winning: its template and section (role, lanes, paving), its
   * OSM lane tags run by run, the map's own road tiles under its stage ribbon (`stageRibbon`: the stage road's
   * `RoadDef.sections`; a side way's tile by class, `pathTexture`; a lane laid with the stage road in the stage road's
   * junction asphalt where the two run together), then the map's `setProps` spans. A hand span whose paving is of
   * another family than the way's (asphalt on a gravel road) is reported with the missing patches, not laid.
   */
  /** `NetworkDef.laneMouths`: the kerb and sidewalk open where each lane comes in (`Way.mouthGaps`). */
  private openLaneMouths(): void {
    const near = new Map<number, Projection>();
    for (const [x, z, half] of this.laneMouths) {
      this.nearLines(x, z, LANE_MOUTH_REACH, near, (w) => w.internal);
      for (const [wi, p] of near) {
        const w = this.ways[wi];
        if (w.tpl.kerbH <= 0) continue;
        if (Math.abs(p.t) > w.sec.paveL + w.sec.paveR) continue;
        (w.mouthGaps ??= []).push({
          from: p.s - half,
          to: p.s + half,
          left: p.t > 0,
        });
      }
    }
  }

  /**
   * `NetworkDef.islands` (roads 2.5 step 3, v2/islands.ts): finds the spaces pavement encloses (every ground-level
   * carriageway and junction paving rastered, 1 m cells for the whole network, then 0.2 m round each find) and works
   * each into its paved fill and kerbed islands. A sidewalk corner of a junction standing in such a space is dropped:
   * the island takes its place. The fills level the land under them (`levelGaps`).
   */
  private buildChannels(def: NetworkDef): void {
    const opt = def.islands;
    if (!opt) return;
    const except = opt === true ? [] : (opt.except ?? []);
    interface Piece {
      poly: number[];
      way?: Way;
      minX: number;
      minZ: number;
      maxX: number;
      maxZ: number;
    }
    const pieces: Piece[] = [];
    const walks: {
      w: Way;
      left: boolean;
      from: number;
      to: number;
      x: number;
      z: number;
    }[] = [];
    const add = (poly: number[], way?: Way) => {
      let minX = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxZ = -Infinity;
      for (let k = 0; k < poly.length; k += 2) {
        minX = Math.min(minX, poly[k]);
        maxX = Math.max(maxX, poly[k]);
        minZ = Math.min(minZ, poly[k + 1]);
        maxZ = Math.max(maxZ, poly[k + 1]);
      }
      pieces.push({ poly, way, minX, minZ, maxX, maxZ });
    };
    const fr = { x: 0, z: 0, tx: 0, tz: 0 };
    const sideW = (els: Section['left']) =>
      els[0]?.kind === 'kerb'
        ? els
            .filter((e) => e.kind !== 'verge' && e.kind !== 'median')
            .reduce((a, e) => a + e.w, 0)
        : 0;
    for (const w of this.ways) {
      if (w.internal || w.tpl.footpath || w.tpl.pave === 'terrain') continue;
      const L = w.al.length;
      const s0 = w.stage ? 0 : w.cut0;
      const s1 = w.stage ? L : L - w.cut1;
      if (s1 - s0 < 0.5) continue;
      const ss = [s0];
      for (let i = Math.floor(s0 / STEP) + 1; i * STEP < s1 - 0.05; i++)
        ss.push(i * STEP);
      ss.push(s1);
      const swL = sideW(w.sec.left);
      const swR = sideW(w.sec.right);
      // a row: the line's point, its left and right pavement edges, the backs of its sidewalks
      const row = (s: number) => {
        const i = Math.min(w.al.n - 1, Math.round(s / STEP));
        const { x, z, tx, tz } = cutAt(w.al, s, fr);
        const l = w.sec.paveL * scaleAt(w, i, 0, 0);
        const r = w.sec.paveR * scaleAt(w, i, 0, 1);
        const open = (left: boolean) =>
          !!w.mouthGaps?.some(
            (g) => g.left === left && s >= g.from - 0.01 && s <= g.to + 0.01,
          );
        return {
          ground: w.st[i] === ST_GROUND,
          c: [x, z],
          l: [x + tz * l, z - tx * l],
          r: [x - tz * r, z + tx * r],
          wl:
            swL > 0 && !open(true)
              ? [x + tz * (l + swL), z - tx * (l + swL)]
              : undefined,
          wr:
            swR > 0 && !open(false)
              ? [x - tz * (r + swR), z + tx * (r + swR)]
              : undefined,
        };
      };
      let a = row(ss[0]);
      for (let q0 = 0; q0 + 1 < ss.length; q0++) {
        const b = row(ss[q0 + 1]);
        if (a.ground && b.ground) {
          add([...b.l, ...a.l, ...a.r, ...b.r], w);
          // (its sidewalks: the middle of each stretch, to see later whether it stands in a channel)
          for (const left of [true, false]) {
            const p = left ? a.wl : a.wr;
            const q = left ? b.wl : b.wr;
            if (!p || !q) continue;
            const e0 = left ? a.l : a.r;
            const e1 = left ? b.l : b.r;
            walks.push({
              w,
              left,
              from: ss[q0],
              to: ss[q0 + 1],
              x: (p[0] + q[0] + e0[0] + e1[0]) / 4,
              z: (p[1] + q[1] + e0[1] + e1[1]) / 4,
            });
          }
        }
        a = b;
      }
    }
    for (const j of this.junctions)
      if (!j.plaza && j.poly.length >= 6) add(j.poly);
    if (!pieces.length) return;
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const p of pieces) {
      minX = Math.min(minX, p.minX);
      maxX = Math.max(maxX, p.maxX);
      minZ = Math.min(minZ, p.minZ);
      maxZ = Math.max(maxZ, p.maxZ);
    }
    const coarse = paveGrid(
      pieces.map((p) => p.poly),
      minX - 4,
      minZ - 4,
      maxX + 4,
      maxZ + 4,
      CHANNEL_COARSE,
    );
    for (const b of enclosedGaps(coarse, CHANNEL_MIN, CHANNEL_MAX)) {
      // the find's box in the world, and room round it for the pavements that close it
      const bx0 = coarse.minX + b.i0 * CHANNEL_COARSE;
      const bz0 = coarse.minZ + b.j0 * CHANNEL_COARSE;
      const bx1 = coarse.minX + (b.i1 + 1) * CHANNEL_COARSE;
      const bz1 = coarse.minZ + (b.j1 + 1) * CHANNEL_COARSE;
      if (
        except.some((e) => bx0 < e[2] && bx1 > e[0] && bz0 < e[3] && bz1 > e[1])
      )
        continue;
      const M = CHANNEL_MARGIN;
      const near = pieces.filter(
        (p) =>
          p.minX < bx1 + M &&
          p.maxX > bx0 - M &&
          p.minZ < bz1 + M &&
          p.maxZ > bz0 - M,
      );
      const fine = paveGrid(
        near.map((p) => p.poly),
        bx0 - M,
        bz0 - M,
        bx1 + M,
        bz1 + M,
        CHANNEL_CELL,
      );
      for (const c of channelise(fine, CHANNEL_MIN, CHANNEL_MAX)) {
        if (c.cx < bx0 || c.cx > bx1 || c.cz < bz0 || c.cz > bz1) continue;
        if (this.channels.some((o) => Math.hypot(o.cx - c.cx, o.cz - c.cz) < 1))
          continue;
        let way: Way | undefined;
        let best = Infinity;
        let kerbH = 0;
        for (const p of near) {
          if (!p.way) continue;
          kerbH = Math.max(kerbH, p.way.tpl.kerbH);
          if (p.way.stage) continue;
          const d = Math.hypot(
            (p.minX + p.maxX) / 2 - c.cx,
            (p.minZ + p.maxZ) / 2 - c.cz,
          );
          if (d < best) [best, way] = [d, p.way];
        }
        const ch: NetChannel = {
          ...c,
          way,
          kerbH: kerbH || 0.15,
          minX: Infinity,
          minZ: Infinity,
          maxX: -Infinity,
          maxZ: -Infinity,
        };
        for (const ring of c.fill)
          for (let k = 0; k < ring.length; k += 2) {
            ch.minX = Math.min(ch.minX, ring[k]);
            ch.maxX = Math.max(ch.maxX, ring[k]);
            ch.minZ = Math.min(ch.minZ, ring[k + 1]);
            ch.maxZ = Math.max(ch.maxZ, ring[k + 1]);
          }
        this.channels.push(ch);
        this.levelGaps.push(...c.fill);
      }
    }
    if (!this.channels.length) return;
    const inChannel = (x: number, z: number) =>
      this.channels.some(
        (ch) =>
          x > ch.minX &&
          x < ch.maxX &&
          z > ch.minZ &&
          z < ch.maxZ &&
          ch.fill.some((ring) => inPolygon(ring, x, z)),
      );
    // a road's own kerb and sidewalk facing a channel open there (`Way.mouthGaps`): the channel's paving runs up to
    // its pavement, the island behind it has the kerb
    for (const k of walks) {
      if (!inChannel(k.x, k.z)) continue;
      const gaps = (k.w.mouthGaps ??= []);
      const last = gaps[gaps.length - 1];
      if (last && last.left === k.left && Math.abs(last.to - k.from) < 0.01)
        last.to = k.to;
      else gaps.push({ from: k.from, to: k.to, left: k.left });
    }
    // a junction's sidewalk corner standing in a channel: the island takes its place
    for (const j of this.junctions)
      j.corners = j.corners.filter((c) => {
        let x = 0;
        let z = 0;
        const n = c.poly.length / 2;
        for (let k = 0; k < n; k++) {
          x += c.poly[k * 2] / n;
          z += c.poly[k * 2 + 1] / n;
        }
        return !inChannel(x, z);
      });
  }

  private resolveProps(
    road: Road,
    spans: Map<string, PropSpan[]>,
    city?: CityStreets,
  ): void {
    const q = newRoadQuery();
    for (const w of this.ways) {
      const own: SurfacingId = w.stage ? 'stage' : PAVE_ID[w.tpl.pave];
      const t = new PropTrack(w.al.length, {
        role: roleOf(w.kind, w.stage, w.tpl.footpath),
        lanes: [w.sec.lanesF, w.sec.lanesB],
        laneW: w.tpl.laneW,
        material: own,
        condition: SURFACINGS[own].condition,
      });
      // OSM: the lanes tagged on each run of the edge (the section is still the way's one; a lane more over part of a
      // way is on record here for the rules that will draw it)
      const e = (w as Way & { edge?: EdgeData }).edge;
      if (e && e.tags.length > 1) {
        const vs = this.vertexS(w);
        e.tags.forEach(([seg, ti], k) => {
          const tg = this.tagSets[ti];
          const next = e.tags[k + 1]?.[0];
          const lanes = lanesOf(w.tpl, w.oneway, tg ?? {});
          if (tg)
            t.set({
              from: vs[seg] ?? 0,
              to: next === undefined ? undefined : vs[next],
              lanes,
            });
        });
      }
      if (this.stageRibbon) {
        if (w.stage) {
          // (the map's stage road: its surface sections are its paving spans)
          const secs = road.def.sections ?? [];
          t.set({ material: road.def.texture ?? 'road' });
          for (const sc of secs)
            t.set({
              from: sc.from,
              material: roadSurfaceAt(road.def, sc.from).texture,
            });
        } else if (w.tpl.pave === 'asphalt') {
          if (w.tpl.stageTarmac) {
            // (the stage road's own tarmac by the way's middle - or, a side road leaving it, where the stage road
            // comes nearest that - its lineless junction tile: one road with it)
            const k = w.al.n >> 1;
            road.query(w.al.x[k], w.al.z[k], q);
            let along = q.along;
            if (!q.found) {
              let best = Infinity;
              for (const sm of road.samples) {
                const d = (sm.x - w.al.x[k]) ** 2 + (sm.z - w.al.z[k]) ** 2;
                if (d < best) {
                  best = d;
                  along = sm.dist;
                }
              }
            }
            const at = roadSurfaceAt(road.def, along).texture;
            t.set({ material: junctionOf(at) ?? at });
          } else
            t.set({
              material: pathTexture(w.kind, w.sec.paveL + w.sec.paveR, city),
            });
        }
      }
      for (const sp of spans.get(w.id) ?? []) {
        if (sp.material && paved(sp.material) !== paved(own)) {
          this.missingPatches.push({ op: 'setProps', edge: w.id, ...sp });
          continue;
        }
        t.set(sp);
      }
      w.props = t;
    }
  }

  /** Must run after the field index exists (walls probe neighbouring ways). */
  decideWalls(
    surfaceAt: (
      x: number,
      z: number,
      self: Way,
      ref: number,
    ) => number | undefined,
    onRoad: (
      x: number,
      z: number,
      y: number,
      self: Way,
      pad?: number,
    ) => Way | undefined,
    land: (x: number, z: number, self: Way) => number,
  ): void {
    this.decksOverLanes();
    // (the decks run on over the lanes beneath: the twin decks' shared stretch again, as long as the decks are now)
    this.twinDecks();
    this.medianBoxes = undefined;
    this.approachBoxes = undefined;
    this.divides = [];
    this.portalRuns = [];
    // (on the v1 ground there is nothing to retain: `stageKept`)
    if (!this.stageKept) {
      for (const w of this.ways) this.wallsOf(w, surfaceAt, onRoad, land);
      this.dividingWalls(land);
    }
    this.facedPortals();
    this.facedWalls(onRoad);
    this.jointWalls();
    this.bridgeEndWalls();
    // (a verge leads only to a cut wall of the way's own: none in front of a fill wall, a lane wall or open land)
    for (const w of this.ways)
      if (w.wallOut)
        for (const side of [0, 1] as const)
          for (let i = 0; i < w.al.n; i++)
            if (w.wall[side][i] !== WALL_CUT || w.wallLane[side][i])
              w.wallOut[side][i] = 0;
    // (and eases back to the template's wall over WALL_VERGE_EASE m before it ends: the wall bends in, never steps 1-2 m
    // in one sample - the Union Tpke trench, 6 675 / 6 720 / 6 800 m, a stepped wall top)
    for (const w of this.ways)
      if (w.wallOut)
        for (const o of w.wallOut) {
          const n = o.length;
          const d = new Float64Array(n).fill(Infinity);
          for (let i = 0, k = Infinity; i < n; i++)
            d[i] = k =
              o[i] > 0 ? k + w.al.s[i] - w.al.s[Math.max(0, i - 1)] : 0;
          for (let i = n - 1, k = Infinity; i >= 0; i--)
            d[i] = Math.min(
              d[i],
              (k =
                o[i] > 0 ? k + w.al.s[Math.min(n - 1, i + 1)] - w.al.s[i] : 0),
            );
          for (let i = 0; i < n; i++)
            if (o[i] > 0) o[i] *= Math.min(1, d[i] / WALL_VERGE_EASE);
        }
  }

  /**
   * A wall running up to a joint runs on to it where the next way's wall on that side runs on from it (same kind): the
   * two are one wall. The wall pass sees the next way's pavement past the node as another road at this one's level (or
   * as the land it holds) and leaves the last sample or two of each without one: a gap at every such joint.
   * So too where a road runs on through a T on a `wallsPastMouths` map, on the side no road joins: the wall runs on past
   * the side road opposite.
   */
  private jointWalls(): void {
    for (const nd of this.nodes.values()) {
      // (a rural map's walls run on past a side road on the far side; elsewhere that land is graded)
      if (nd.through && !this.wallRunsPast(nd)) this.openThroughWalls(nd);
      const ends = this.wallRunsPast(nd)
        ? nd.ends.filter((e) => nd.through!.includes(e.way))
        : nd.kind === 'joint'
          ? nd.ends
          : [];
      if (ends.length !== 2) continue;
      const [a, b] = ends;
      if (a.way === b.way) continue;
      const merged = (e: { way: Way; atEnd: boolean }) =>
        e.atEnd ? e.way.merge1 : e.way.merge0;
      if (merged(a) || merged(b)) continue;
      // (a side road's mouth opens this side of the through road at the node: its wall stays open)
      const mouth = (e: { way: Way; atEnd: boolean }, side: 0 | 1) =>
        !!nd.through &&
        !!e.way.mouthGaps?.some(
          (g) =>
            g.left === (side === 0) &&
            (e.atEnd ? g.to > e.way.al.length - 1 : g.from < 1),
        );
      for (const sa of [0, 1] as const) {
        // (two ways running the same direction through the node keep their sides, two meeting head on swap them)
        const sb = a.atEnd !== b.atEnd ? sa : ((1 - sa) as 0 | 1);
        if (mouth(a, sa) || mouth(b, sb)) continue;
        const ka = jointWallFrom(a.way, a.atEnd, sa);
        const kb = jointWallFrom(b.way, b.atEnd, sb);
        if (!ka || !kb || ka.kind !== kb.kind) continue;
        for (const [e, side, k] of [
          [a, sa, ka],
          [b, sb, kb],
        ] as const) {
          const w = e.way;
          const end = e.atEnd ? w.al.n - 1 : 0;
          const dir = e.atEnd ? -1 : 1;
          for (let i = end; i !== k.i; i += dir) {
            w.wall[side][i] = k.kind;
            w.wallTop[side][i] = w.wallTop[side][k.i];
            w.wallCarried[side][i] = w.wallCarried[side][k.i];
            if (w.wallOut) w.wallOut[side][i] = w.wallOut[side][k.i];
          }
        }
        if (nd.through)
          levelJointTops(a, sa, b, sb, ka.kind, this.wallsPastMouths !== true);
      }
    }
  }

  /** The wall across from the T at `nd` runs on past it (`NetworkDef.wallsPastMouths`). */
  wallRunsPast(nd: NetNode): boolean {
    const at = this.wallsPastMouths;
    return (
      !!nd.through && (at === true || (at !== false && at.includes(nd.id)))
    );
  }

  /**
   * The land across from a T on a road running through it (`NetNode.through`) is graded, as beside junction paving: no
   * wall along the mouth's length there, nor a stub of one left by it (the wall pass saw each half of the road end at
   * the node: two walls with a gap and a step between them, Cypress Hills Cemetery).
   */
  private openThroughWalls(nd: NetNode): void {
    const ends = nd.ends.filter((e) => nd.through!.includes(e.way));
    const gapOf = (e: { way: Way; atEnd: boolean }) =>
      e.way.mouthGaps?.find((g) =>
        e.atEnd ? g.to > e.way.al.length - 1 : g.from < 1,
      );
    // (how far the mouth runs along the road from the node, and the side it opens: the road's left leaving the node)
    let reach = 0;
    let left: boolean | undefined;
    for (const [k, e] of ends.entries()) {
      const g = gapOf(e);
      if (!g) continue;
      reach = Math.max(reach, e.atEnd ? e.way.al.length - g.from : g.to);
      // (seen from the first end: the second leaves the node the other way)
      left = (g.left !== e.atEnd) === (k === 0);
    }
    if (left === undefined) return;
    for (const [k, e] of ends.entries()) {
      const w = e.way;
      const side = ((left === (k === 0)) !== e.atEnd ? 1 : 0) as 0 | 1;
      const wall = w.wall[side];
      const dir = e.atEnd ? -1 : 1;
      let i = e.atEnd ? w.al.n - 1 : 0;
      const beside = () =>
        (e.atEnd ? w.al.length - w.al.s[i] : w.al.s[i]) <= reach;
      for (; i >= 0 && i < w.al.n && beside(); i += dir) wall[i] = WALL_NONE;
      let n = 0;
      while (wall[i + n * dir] > WALL_NONE) n++;
      if (n < WALL_MIN_RUN)
        for (let q = 0; q < n; q++) wall[i + q * dir] = WALL_NONE;
    }
  }

  /**
   * Two roads with nothing to do with each other (no shared node, neither merging into the other) running alongside at
   * one level: the parkway and the Union Tpke underpass lanes before Queens Blvd, each down in its own trench.
   */
  private unrelated(w: Way, q: Way, i: number): boolean {
    if (w.nodes.some((n) => n >= 0 && q.nodes.includes(n))) return false;
    if (w.into.includes(q) || q.into.includes(w)) return false;
    // (the stage road's two carriageways share a barrier)
    if ((w.stage || w.corr) && (q.stage || q.corr)) return false;
    const p = this.nearLines(
      w.al.x[i],
      w.al.z[i],
      40,
      this.paveNear,
      (o) => o !== q,
    ).get(q.index);
    if (!p) return false;
    const k = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
    return (
      Math.abs(w.al.tx[i] * q.al.tx[k] + w.al.tz[i] * q.al.tz[k]) >= DIVIDE_COS
    );
  }

  /**
   * The wall between the stage road's carriageways and an unrelated road side by side at their level in a cut
   * (`unrelated`; drive video 5:22-5:24: the parkway alone between ashlar walls, the Union Tpke lanes down behind): its
   * lane wall, a thin wall up to the cut's rim on the far side of the other road (its own cut wall's top, else the
   * land just beyond it) - only where that rim stands ROAD_STEP or more above both.
   */
  private dividingWalls(
    land: (x: number, z: number, self: Way) => number,
  ): void {
    const near = new Map<number, Projection>();
    const built = new Set<Way>();
    for (const [w, side, i, q] of this.divides) {
      // (the stage road's carriageways only: the parkway in its cut; not where the map has it open, `openBeside`)
      if (!(w.stage || w.corr) || w.st[i] !== ST_GROUND) continue;
      const st = this.stationOf(w, i);
      if (this.openBeside.some((r) => st >= r.from && st <= r.to)) continue;
      const sg = side === 0 ? 1 : -1;
      const foot = side === 0 ? w.sec.footL : w.sec.footR;
      const lw = worldT(w, i, 0, (foot + wallOff(w, i, side)) * sg);
      const px = w.al.x[i] + w.al.tz[i] * lw;
      const pz = w.al.z[i] - w.al.tx[i] * lw;
      const p = this.nearLines(px, pz, 40, near, (o) => o !== q).get(q.index);
      if (!p) continue;
      const k = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
      if (q.st[k] !== ST_GROUND) continue;
      // q's far side from the wall: the side p.t does not point to
      const far: 0 | 1 = p.t >= 0 ? 1 : 0;
      const qsg = far === 0 ? 1 : -1;
      const qFoot = far === 0 ? q.sec.footL : q.sec.footR;
      // (the higher of that road's far cut wall and the land just beyond it: a plaza or street over its coping)
      const t = worldT(q, p.i, p.f, (qFoot + wallOff(q, k, far) + 1.5) * qsg);
      let rim = land(q.al.x[k] + q.al.tz[k] * t, q.al.z[k] - q.al.tx[k] * t, q);
      if (q.wall[far][k] === WALL_CUT) rim = Math.max(rim, q.wallTop[far][k]);
      const E = this.surfaceAt(w, i, 0, sg * foot);
      const Eq = this.surfaceAt(q, p.i, p.f, 0);
      if (rim < Math.max(E, Eq) + ROAD_STEP) continue;
      w.wall[side][i] = WALL_CUT;
      w.wallTop[side][i] = rim;
      w.wallLane[side][i] = 1;
      w.wallCarried[side][i] = 0;
      built.add(w);
    }
    this.divides = [];
    // (a stub of a few metres is no wall: dropped)
    for (const w of built)
      for (const side of [0, 1] as const) {
        const lane = new Uint8Array(w.al.n);
        for (let i = 0; i < w.al.n; i++)
          lane[i] =
            w.wall[side][i] === WALL_CUT &&
            w.wallLane[side][i] &&
            w.st[i] === ST_GROUND
              ? 1
              : 0;
        for (const [a, b] of runsOf(lane, 1))
          if (w.al.s[b] - w.al.s[a] < DIVIDE_MIN)
            for (let i = a; i <= b; i++) {
              w.wall[side][i] = WALL_NONE;
              w.wallLane[side][i] = 0;
            }
      }
  }

  /**
   * At a skew the upper way's own section reaches over the road beneath before its deck (sized on the lower road)
   * starts: its fill wall would stand in that road's lanes. The deck runs on (heights unchanged) to the last station
   * within DECK_REACH of its end whose section edge lies over a road more than a storey below.
   */
  private decksOverLanes(): void {
    const near = new Map<number, Projection>();
    const reach = Math.round(DECK_REACH / STEP);
    const overLane = (w: Way, i: number): boolean => {
      const { x, z, tx, tz } = w.al;
      // (or a structure wider than the street: its abutments stand behind the cut walls beneath too)
      const parkway = w.stage || !!w.corr || !!this.deckEdges(w);
      for (const side of [0, 1] as const) {
        const sg = side === 0 ? 1 : -1;
        const foot = side === 0 ? w.sec.footL : w.sec.footR;
        const E = this.surfaceAt(w, i, 0, sg * foot);
        // (a structure wider than the street, map `deckStyles` edges: its own edge - Myrtle Ave, drive video 3:33-3:35)
        const lw = worldT(
          w,
          i,
          0,
          sg * Math.max(foot + 0.6, this.deckEdges(w)?.[side] ?? 0),
        );
        this.nearLines(
          x[i] + tz[i] * lw,
          z[i] - tx[i] * lw,
          16,
          near,
          (q) => q === w || q.internal,
        );
        for (const [qi, p] of near) {
          const q = this.ways[qi];
          if (p.s < q.cut0 || p.s > q.al.length - q.cut1) continue;
          if (
            q.st[p.f < 0.5 ? p.i : Math.min(q.al.n - 1, p.i + 1)] !== ST_GROUND
          )
            continue;
          const pave = p.t >= 0 ? q.sec.paveL : q.sec.paveR;
          const edge = Math.abs(worldT(q, p.i, p.f, Math.sign(p.t) * pave));
          // (a parkway deck over a street: its sidewalks and the wall of its cut too, the abutment stands behind them)
          const foot = p.t >= 0 ? q.sec.footL : q.sec.footR;
          const reachT = !parkway
            ? edge + 0.3
            : Math.max(
                edge + 0.3,
                Math.abs(
                  worldT(
                    q,
                    p.i,
                    p.f,
                    Math.sign(p.t) *
                      (foot + q.tpl.daylight.wallOffset + DECK_WALL_CLEAR),
                  ),
                ),
              );
          if (Math.abs(p.t) > reachT) continue;
          if (
            this.surfaceAt(
              q,
              p.i,
              p.f,
              Math.sign(p.t) * Math.min(pave, Math.abs(p.t)),
            ) <
            E - UNDER_STOREY
          )
            return true;
        }
      }
      return false;
    };
    // from sample `from` on in direction dir: decked up to the last sample within reach still over a road beneath
    const runOn = (w: Way, from: number, dir: number): void => {
      const n = w.al.n;
      let last = -1;
      for (
        let k = from, m = 0;
        k >= 0 && k < n && m < reach && w.st[k] === ST_GROUND;
        k += dir, m++
      )
        if (overLane(w, k)) last = k;
      if (last < 0) return;
      for (
        let k = from;
        k !== last + dir * 2 && k >= 0 && k < n && w.st[k] === ST_GROUND;
        k += dir
      )
        w.st[k] = ST_DECK;
    };
    for (const w of this.ways) {
      if (w.internal) continue;
      for (const [i0, i1] of runsOf(w.st, ST_DECK))
        for (const dir of [-1, 1]) runOn(w, dir < 0 ? i0 - 1 : i1 + 1, dir);
    }
    // a deck reaching a way's end at a joint (the same road going on as another way, OSM splits it there; a ramp may
    // merge at the same node) runs on onto that way while it still spans the road beneath
    for (const w of this.ways) {
      if (w.internal || w.stage) continue;
      for (const atEnd of [false, true] as const) {
        if (w.st[atEnd ? w.al.n - 1 : 0] !== ST_DECK) continue;
        const nd = this.nodes.get(w.nodes[atEnd ? 1 : 0]);
        if (!nd) continue;
        // (the parkway's carriageways: a way of its own in OSM on each side of every joint; a structure wider than the
        // street, map `deckStyles` edges: its approach ways listed with it)
        if (!w.corr && !this.deckEdges(w)) continue;
        const on = nd.ends.filter(
          (o) =>
            o.way !== w &&
            o.way.kind === w.kind &&
            !o.way.internal &&
            !o.way.stage &&
            !o.way.into.includes(w) &&
            !w.into.includes(o.way),
        );
        if (on.length !== 1) continue;
        const e = on[0];
        const q = e.way;
        runOn(q, e.atEnd ? q.al.n - 1 : 0, e.atEnd ? -1 : 1);
      }
    }
  }

  /** Runs of cut wall kept beside a street's own bore (`wallsOf`): way, side, first and last sample. */
  private portalRuns: [Way, 0 | 1, number, number][] = [];

  /**
   * A portal cut's wall (`portalRuns`) stands where no road above brings a face of its own: where a road over the bore
   * beside the run has its fill wall / parapet towards the street, that face stands, not a second wall (the run goes).
   * After every way's walls: the road above may come later in the list.
   */
  private facedPortals(): void {
    const near = new Map<number, Projection>();
    for (const [w, side, i0, i1] of this.portalRuns) {
      const sg = side === 0 ? 1 : -1;
      const foot = side === 0 ? w.sec.footL : w.sec.footR;
      const { x, z, tx, tz } = w.al;
      let faced = false;
      for (let i = i0; i <= i1 && !faced; i++) {
        const lw = worldT(w, i, 0, (foot + wallOff(w, i, side)) * sg);
        const E = this.surfaceAt(w, i, 0, sg * foot);
        for (const [qi, p] of this.nearLines(
          x[i] + tz[i] * lw,
          z[i] - tx[i] * lw,
          30,
          near,
          (q) => q === w || q.internal,
        )) {
          const q = this.ways[qi];
          const qFoot = p.t >= 0 ? q.sec.footL : q.sec.footR;
          if (Math.abs(p.t) > qFoot + WALL_ROAD_BACK) continue;
          if (this.surfaceAt(q, p.i, p.f, 0) < E + ROAD_STEP) continue;
          const k = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
          if (q.wall[p.t >= 0 ? 0 : 1][k] === WALL_FILL) faced = true;
        }
      }
      if (faced) for (let i = i0; i <= i1; i++) w.wall[side][i] = WALL_NONE;
    }
  }

  /** A street's fill wall where the map stands its own along that sidewalk (`sidewalkWalls`): none of ours. */
  private dropWalkWalls(): void {
    for (const { at } of this.sidewalkWalls)
      for (const w of this.ways) {
        if (w.internal || w.stage || w.corr) continue;
        for (const side of [0, 1] as const)
          for (let i = 0; i < w.al.n; i++) {
            if (w.wall[side][i] !== WALL_FILL) continue;
            const foot = side === 0 ? w.sec.footL : w.sec.footR;
            const lw = worldT(w, i, 0, side === 0 ? foot : -foot);
            const x = w.al.x[i] + w.al.tz[i] * lw;
            const z = w.al.z[i] - w.al.tx[i] * lw;
            for (let k = 2; k < at.length; k += 2) {
              const [ax, az, bx, bz] = at.slice(k - 2, k + 2);
              const d = segmentDistance(ax, az, bx - ax, bz - az, x, z);
              if (d < WALK_WALL_NEAR) w.wall[side][i] = WALL_NONE;
            }
          }
      }
  }

  /**
   * A cut wall standing a few metres in front of a higher road's fill wall (a street below the parkway's retaining
   * wall): two stone faces with a strip of land between them. The lower-ranked road's wall goes; the land between drops to the
   * lower road (field.ts) and the higher road's fill wall is the one face from its parapet down to the street. The other
   * way round (a street's fill wall above the parkway's cut): the parkway's wall is the one face, up to the street's
   * edge, and the street's fill wall goes (v1: one ashlar wall along the parkway).
   */
  private facedWalls(
    onRoad: (
      x: number,
      z: number,
      y: number,
      self: Way,
      pad?: number,
    ) => Way | undefined,
  ): void {
    this.dropWalkWalls();
    const near = new Map<number, Projection>();
    // fill wall samples of lower-ranked streets standing over a higher road's wall: dropped after the pass (with the
    // road and side whose carried wall replaces them)
    const drop: [Way, 0 | 1, number, Way, 0 | 1][] = [];
    for (const w of this.ways) {
      if (w.internal) continue;
      for (const side of [0, 1] as const) {
        const sg = side === 0 ? 1 : -1;
        const foot = side === 0 ? w.sec.footL : w.sec.footR;
        const type = w.wall[side];
        const faced = w.wallFaced[side];
        faced.fill(0);
        // samples this pass turned into this road's wall (from none) / lifted (its cut wall carried up to the street)
        const raised = new Uint8Array(w.al.n);
        const lifted = new Uint8Array(w.al.n);
        // (bare samples beside a street too low over this road for a wall of their own: its rise, and that street)
        const soft = new Float32Array(w.al.n);
        const softDrop: ([Way, 0 | 1, number] | undefined)[] = new Array(
          w.al.n,
        );
        for (let i = 0; i < w.al.n; i++) {
          // (a road with no wall of its own on that side - a bank by the survey - below a street's fill wall: the same
          // strip at its level up to that face, not a slope sawing into it)
          const bare = type[i] === WALL_NONE;
          if ((type[i] !== WALL_CUT && !bare) || w.st[i] !== ST_GROUND)
            continue;
          // (a graded bank by the map: never a wall, nor one carrying a street)
          if (this.bankAt(w, w.al.s[i])) continue;
          const off = wallOff(w, i, side);
          const lw = worldT(w, i, 0, sg * (foot + off));
          const px = w.al.x[i] + w.al.tz[i] * lw;
          const pz = w.al.z[i] - w.al.tx[i] * lw;
          const E = this.surfaceAt(w, i, 0, sg * foot);
          this.nearLines(px, pz, 20, near, (q) => q === w || q.internal);
          for (const [qi, p] of [...near].sort((a, b) => a[1].d - b[1].d)) {
            const q = this.ways[qi];
            const k = p.f < 0.5 ? p.i : Math.min(q.al.n - 1, p.i + 1);
            const qs = p.t >= 0 ? 0 : 1;
            if (q.st[k] !== ST_GROUND) continue;
            // (a street with no fill wall here: only for a raised wall running on along it, below)
            const noFill = q.wall[qs][k] !== WALL_FILL;
            if (noFill && !bare) continue;
            // (only the higher-ranked road's wall stands: the stage road keeps its own walls)
            // (the stage road's carriageways: the parkway's wall is the one face; elsewhere the street's fill wall
            // stays and a lower road's own wall stays in front of it)
            let mine = effRank(q) <= effRank(w);
            if (
              Math.abs(w.al.tx[i] * q.al.tx[k] + w.al.tz[i] * q.al.tz[k]) < 0.7
            )
              continue;
            const qFoot = qs === 0 ? q.sec.footL : q.sec.footR;
            const face = Math.abs(
              worldT(
                q,
                p.i,
                p.f,
                (qs === 0 ? 1 : -1) *
                  // (a wall right at the asphalt's edge: the strip runs in under it, no grid point left in front)
                  (qFoot +
                    (this.edgeWallAt(q, k, qs) ? 0.1 : wallOff(q, k, qs))),
              ),
            );
            const gap = Math.abs(p.t) - face;
            if (gap < 0 || gap > FACE_GAP) continue;
            // (the survey's wall line at this road's own wall, nearer than at the street's face: this road's wall
            // holds the street's edge, whichever ranks higher - one face, never two with a strip between)
            const sl = bare
              ? undefined
              : this.surveyWallLat(w, i, side, WALL_SURVEY_BRIDGE);
            const own = Math.abs(lw);
            // (never over the map's Jersey standing on the higher road's fill wall: that wall is the face, earth down to
            // the street below - 82nd Rd, 4 995-5 015 (2024 aerial), not the street's wall with a slab up to the Jersey)
            const jerseyFill =
              qs === 1 &&
              q.wall[qs][k] === WALL_FILL &&
              this.outerBarrier(q, k) === 'jersey' &&
              effRank(q) > effRank(w);
            if (
              !jerseyFill &&
              sl !== undefined &&
              Math.abs(sl - own) <= WALL_SURVEY_HOLD &&
              Math.abs(own + gap - sl) > Math.abs(sl - own) + WALL_SURVEY_PICK
            )
              mine = true;
            // (a fork's lower street: the upper one's wall is the one face, never two through each other in the wedge)
            else if (!w.stage && this.forked.has(w) && this.forked.has(q))
              mine = false;
            else if (mine && !w.stage && Number.isNaN(w.corr?.[i] ?? NaN))
              continue;
            const rise =
              this.surfaceAt(q, p.i, p.f, (qs === 0 ? 1 : -1) * qFoot) - E;
            // (with no wall of its own: only where the bank up to that face would be steeper than 1:1 - a cliff the
            // 1 m terrain mesh draws as teeth against the face; a gentler bank stays)
            if (noFill || rise < 1 || (bare && rise < off + gap)) {
              // (kept: the wall raised beside it may run on along this street while it still stands over this road)
              if (bare && mine && rise >= SOFT_RISE && !soft[i]) {
                soft[i] = rise;
                softDrop[i] = [q, qs, k];
              }
              continue;
            }
            if (mine) {
              // this road's wall holds the street's edge; the street's fill wall over it goes
              if (bare) raised[i] = 1;
              else if (E + rise - 0.15 > w.wallTop[side][i]) lifted[i] = 1;
              type[i] = WALL_CUT;
              w.wallCarried[side][i] = 1;
              // (a cut wall a little over the street it holds stands at that street's edge: one coping along the
              // street, no hump where the survey's bank rose behind it)
              const held = E + rise - 0.15;
              const own0 = bare ? -Infinity : w.wallTop[side][i];
              w.wallTop[side][i] =
                own0 > held && own0 - held < CARRIED_HUMP
                  ? held
                  : Math.max(own0, held);
              for (const kk of [k - 1, k, k + 1])
                if (kk >= 0 && kk < q.al.n) drop.push([q, qs, kk, w, side]);
              break;
            }
            type[i] = WALL_NONE;
            faced[i] = off + gap;
            break;
          }
        }
        // a raised wall runs on at each end while the street it holds still stands over this road (its face down to
        // where the two meet, no wall end stepping down into a bank between them)
        // (and from where a carried wall stands into the carried samples beside it that hold none: wallsOf marks a
        // stretch carried by the street behind it, its wall only where it stood)
        const stands = Uint8Array.from({ length: w.al.n }, (_, i) =>
          type[i] === WALL_CUT && w.wallCarried[side][i] === 1 ? 1 : 0,
        );
        const runOn = (i: number, dir: 1 | -1): boolean => {
          // (one sample missed between: the next one's street)
          const j = soft[i]
            ? i
            : soft[i + dir] && type[i] !== WALL_FILL
              ? i + dir
              : -1;
          if (j < 0) return false;
          const E = this.surfaceAt(w, i, 0, sg * foot);
          // (not on to a road beside it at its level - a street running in under the one it holds: no wall on or beside a
          // road at its level, right at the wall's foot)
          const lw = worldT(
            w,
            i,
            0,
            sg * (foot + wallOff(w, i, side) + PLATFORM_PROBES[0]),
          );
          const [q, qs, k] = softDrop[j]!;
          const level = onRoad(
            w.al.x[i] + w.al.tz[i] * lw,
            w.al.z[i] - w.al.tx[i] * lw,
            E,
            w,
            0,
          );
          if (level) return false;
          raised[i] = 1;
          type[i] = WALL_CUT;
          w.wallCarried[side][i] = 1;
          w.wallTop[side][i] = E + soft[j] - 0.15;
          for (const kk of [k - 1, k, k + 1])
            if (kk >= 0 && kk < q.al.n) drop.push([q, qs, kk, w, side]);
          return true;
        };
        for (const [i0, i1] of runsOf(w.wallCarried[side], 1))
          for (const [from, dir] of [
            [i0 - 1, -1],
            [i1 + 1, 1],
          ] as const)
            for (
              let i = from;
              i >= 0 && i < w.al.n && !w.wallCarried[side][i] && runOn(i, dir);
              i += dir
            );
        for (const [i0, i1] of runsOf(stands, 1))
          for (const [from, dir] of [
            [i0 - 1, -1],
            [i1 + 1, 1],
          ] as const)
            for (
              let i = from;
              i >= 0 &&
              i < w.al.n &&
              w.wallCarried[side][i] &&
              type[i] !== WALL_CUT &&
              runOn(i, dir);
              i += dir
            );
        // the raised wall: one run over short gaps (tops between), stepping down at an end on open land as wallsOf's
        const top = w.wallTop[side];
        const runs = runsOf(type, WALL_CUT);
        for (let r = 0; r + 1 < runs.length; r++) {
          const a = runs[r][1];
          const b = runs[r + 1][0];
          if (b - a - 1 > 3 || !(raised[a] || raised[b])) continue;
          for (let i = a + 1; i < b; i++) {
            if (w.st[i] !== ST_GROUND) break;
            const f = (i - a) / (b - a);
            type[i] = WALL_CUT;
            raised[i] = 1;
            top[i] = top[a] + (top[b] - top[a]) * f;
            w.wallCarried[side][i] =
              w.wallCarried[side][a] & w.wallCarried[side][b];
          }
        }
        // (a few samples of the cut wall left uncarried between two carried stretches: carried too, the top straight
        // across - no tooth standing up out of one coping)
        const carried = w.wallCarried[side];
        const cr = runsOf(carried, 1);
        for (let r = 0; r + 1 < cr.length; r++) {
          const a = cr[r][1];
          const b = cr[r + 1][0];
          if (w.al.s[b] - w.al.s[a] > CARRIED_GAP) continue;
          let ok = true;
          for (let i = a + 1; i < b; i++)
            if (type[i] !== WALL_CUT || w.st[i] !== ST_GROUND) ok = false;
          if (!ok) continue;
          for (let i = a + 1; i < b; i++) {
            const f = (i - a) / (b - a);
            top[i] = Math.min(top[i], top[a] + (top[b] - top[a]) * f);
            carried[i] = 1;
          }
        }
        for (const [i0, i1] of runsOf(type, WALL_CUT)) {
          const open0 = i0 > 0 && type[i0 - 1] === WALL_NONE && !faced[i0 - 1];
          const open1 =
            i1 < w.al.n - 1 && type[i1 + 1] === WALL_NONE && !faced[i1 + 1];
          for (let i = i0; i <= i1; i++) {
            if (!raised[i]) continue;
            const along = Math.min(
              open0 ? w.al.s[i] - w.al.s[i0] : Infinity,
              open1 ? w.al.s[i1] - w.al.s[i] : Infinity,
            );
            const E = this.surfaceAt(w, i, 0, sg * foot);
            top[i] = Math.min(top[i], E + 0.6 + along * WALL_END_SLOPE);
          }
        }
        // a lifted stretch eases back to the wall top beside it at each end, as a raised wall steps down to open land
        // (no sheer block standing up out of the cut wall where the street it holds turns away)
        for (const [i0, i1] of runsOf(lifted, 1)) {
          const a = i0 - 1;
          const b = i1 + 1;
          const base0 = a >= 0 && type[a] === WALL_CUT ? top[a] : Infinity;
          const base1 = b < w.al.n && type[b] === WALL_CUT ? top[b] : Infinity;
          for (let i = i0; i <= i1; i++) {
            const cap = Math.min(
              a >= 0
                ? base0 + (w.al.s[i] - w.al.s[a]) * WALL_END_SLOPE
                : Infinity,
              b < w.al.n
                ? base1 + (w.al.s[b] - w.al.s[i]) * WALL_END_SLOPE
                : Infinity,
            );
            top[i] = Math.min(top[i], cap);
          }
        }
        // (one sample of a carried wall's top sunk under both its neighbours - two holds meeting: level with the lower
        // neighbour, no notch in the coping)
        for (let i = 1; i + 1 < w.al.n; i++)
          if (carried[i - 1] && carried[i] && carried[i + 1]) {
            const m = Math.min(top[i - 1], top[i + 1]);
            if (top[i] < m - CARRIED_NOTCH) top[i] = m;
          }
        // (... nor one standing over both: level with the higher neighbour, no tooth of the wall up through the street it
        // holds - the Westbound's start, Union Tpke beside it)
        for (let i = 1; i + 1 < w.al.n; i++)
          if (carried[i - 1] && carried[i] && carried[i + 1]) {
            const m = Math.max(top[i - 1], top[i + 1]);
            if (top[i] > m + CARRIED_NOTCH) top[i] = m;
          }
        // a short stub of the cut wall left beside the faced stretch goes with it (no lone block on the strip)
        for (const [i0, i1] of runsOf(type, WALL_CUT)) {
          if (w.al.s[i1] - w.al.s[i0] > 2 * FACE_GAP) continue;
          const a = i0 > 0 ? faced[i0 - 1] : 0;
          const b = i1 < w.al.n - 1 ? faced[i1 + 1] : 0;
          if (!a && !b) continue;
          for (let i = i0; i <= i1; i++) {
            type[i] = WALL_NONE;
            faced[i] = Math.max(a, b);
          }
        }
      }
    }
    const touched = new Set<Way>();
    // ... and on along the street while its fill wall still stands within FACE_GAP of that carried wall (no stub of it
    // left standing in front of the carried face where the street bends away: a block end beside the wall)
    const carriedNear = (q: Way, qs: 0 | 1, k: number, w: Way, side: 0 | 1) => {
      const qFoot = qs === 0 ? q.sec.footL : q.sec.footR;
      const lq = worldT(
        q,
        k,
        0,
        (qs === 0 ? 1 : -1) * (qFoot + wallOff(q, k, qs)),
      );
      const px = q.al.x[k] + q.al.tz[k] * lq;
      const pz = q.al.z[k] - q.al.tx[k] * lq;
      const p = this.nearLines(px, pz, FACE_GAP + 10, near, (o) => o !== w).get(
        w.index,
      );
      if (!p || (p.t >= 0 ? 0 : 1) !== side) return false;
      const j = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      if (!w.wallCarried[side][j]) return false;
      const foot = side === 0 ? w.sec.footL : w.sec.footR;
      const face = Math.abs(worldT(w, p.i, p.f, foot + wallOff(w, j, side)));
      return Math.abs(Math.abs(p.t) - face) <= FACE_GAP;
    };
    for (const [q, qs, k, w, side] of drop) {
      if (q.wall[qs][k] === WALL_FILL) {
        q.wall[qs][k] = WALL_NONE;
        touched.add(q);
      }
      for (const dir of [-1, 1]) {
        for (let kk = k + dir; kk >= 0 && kk < q.al.n; kk += dir) {
          if (q.wall[qs][kk] !== WALL_FILL || !carriedNear(q, qs, kk, w, side))
            break;
          q.wall[qs][kk] = WALL_NONE;
          touched.add(q);
        }
      }
    }
    // (no short leftover of a dropped fill wall)
    for (const q of touched)
      for (const qs of [0, 1] as const) cleanRuns(q.wall[qs], 0, 4);
  }

  // --------------------------------------------------------------------------------------------------------------------

  private newWay(
    id: string,
    kind: string,
    al: Alignment,
    tpl: Template,
    tags: TagSet,
    oneway: boolean,
    nodes: [number, number],
    stage: boolean,
    name?: string,
  ): Way {
    const n = al.n;
    const w: Way = {
      index: this.ways.length,
      id,
      kind,
      name,
      stage,
      oneway,
      tpl,
      sec: buildSection(tpl, { oneway, tags, median: [false, false] }),
      tags,
      props: new PropTrack(al.length, {
        role: roleOf(kind, stage, tpl.footpath),
        lanes: tpl.lanes,
        laneW: tpl.laneW,
        material: stage ? 'stage' : PAVE_ID[tpl.pave],
        condition: SURFACINGS[stage ? 'stage' : PAVE_ID[tpl.pave]].condition,
      }),
      nodes,
      al,
      y: new Float64Array(n),
      a: new Float64Array(n),
      c: new Float64Array(n),
      st: new Uint8Array(n),
      cut0: 0,
      cut1: 0,
      merge0: false,
      merge1: false,
      into: [null, null],
      internal: false,
      wall: [new Uint8Array(n), new Uint8Array(n)],
      wallTop: [new Float64Array(n), new Float64Array(n)],
      wallCarried: [new Uint8Array(n), new Uint8Array(n)],
      wallWing: [new Uint8Array(n), new Uint8Array(n)],
      wallLane: [new Uint8Array(n), new Uint8Array(n)],
      wallFaced: [new Float32Array(n), new Float32Array(n)],
    };
    this.ways.push(w);
    return w;
  }

  private addStage(def: NetworkDef, road: Road): Way {
    const src = road.samples;
    const pick = src.filter((_, i) => i % STEP === 0 || i === src.length - 1);
    const n = pick.length;
    const x = new Float64Array(n);
    const z = new Float64Array(n);
    const s = new Float64Array(n);
    pick.forEach((p, i) => {
      x[i] = p.x;
      z[i] = p.z;
      s[i] = p.dist;
    });
    const al = withFrames({ n, x, z, s, length: road.length });
    const tpl = packTemplate(def.pack, 'motorway', 'stage');
    return this.newWay(
      'stage',
      'motorway',
      al,
      tpl,
      {},
      // (a divided parkway's carriageway is one-way; a country road's stage template has lanes both ways)
      tpl.lanes[1] === 0,
      [-1, -1],
      true,
      'stage',
    );
  }

  /** The stage road on its road survey (`NetworkDef.surveyed`): stations, curvature, mouths -> its relief. */
  private surveyStage(def: NetworkDef, data: NetworkData, road: Road): void {
    const sv = def.surveyed!;
    const w = this.stage;
    const n = sv.data.h.length;
    const k = (n - 1) / Math.max(1, road.runoutFrom);
    const curv = new Float32Array(n);
    for (let st = 0; st < n; st++) curv[st] = valueAt(w.al, w.al.k, st / k);
    const sc = road.runoutFrom / Math.max(1, data.stage.length);
    const mouths = data.nodes
      .filter((nd) => nd[4] >= 0)
      .map((nd) => nd[4] * sc * k);
    w.relief = {
      r: new RoadRelief(sv.data, {
        seed: sv.seed,
        curvature: curv,
        mouths,
        verge: sv.verge,
        vergeW: packTemplate(def.pack, 'motorway', 'stage').vergeW,
      }),
      k,
      y0: sv.y0,
      stone: sv.stone,
    };
    // the driven width per station: the template's pavement scaled to it (`stageScale`)
    const widths: [number, number][] = [];
    for (let st = 0; st < n; st += 5)
      widths.push([st / k / sc, sv.data.width[st] / 100]);
    data.stage.widths = widths;
  }

  private addWay(e: EdgeData, sets: TagSet[], def: NetworkDef): void {
    const al = alignPolyline(e.pts);
    // dominant tag set (by segment count)
    const count = new Map<number, number>();
    const nseg = e.pts.length / 2 - 1;
    e.tags.forEach(([seg, ti], k) => {
      const end = k + 1 < e.tags.length ? e.tags[k + 1][0] : nseg;
      count.set(ti, (count.get(ti) ?? 0) + (end - seg));
    });
    let dom = e.tags[0]?.[1] ?? 0;
    let best = -1;
    for (const [ti, c] of count) {
      const t = sets[ti];
      // the deck / tunnel stretches do not set the lanes
      const c2 = t?.bridge || t?.tunnel ? c * 0.3 : c;
      if (c2 > best) {
        best = c2;
        dom = ti;
      }
    }
    // a street mostly in a tunnel is its lanes only (no parking / sidewalks down there)
    const tunnelStreet =
      !!sets[dom]?.tunnel &&
      !/^(motorway|trunk)/.test(e.kind) &&
      def.pack === 'nyc';
    const tpl = e.template
      ? (TEMPLATES[e.template] ?? packTemplate(def.pack, e.kind))
      : tunnelStreet
        ? TEMPLATES.nyc_tunnel_lane
        : packTemplate(def.pack, e.kind);
    const w = this.newWay(
      e.id,
      e.kind,
      al,
      tpl,
      this.nearTunnel(e.pts)
        ? (sets[dom] ?? {})
        : surveyed(e, sets[dom] ?? {}, sets, this.stageKept),
      !!e.oneway,
      e.nodes,
      false,
      e.name,
    );
    (w as Way & { edge: EdgeData }).edge = e;
    if (e.deckWith) w.deckWith = e.deckWith;
    if (e.goreNose !== undefined) w.goreNose = e.goreNose;
    if (e.widths?.length) w.widths = { st: e.widths, scale: 1 };
  }

  private indexLines(): void {
    const t = new SegTable();
    for (const w of this.ways) {
      const { x, z, n } = w.al;
      for (let i = 0; i + 1 < n; i++)
        this.lines.add(
          t.add(w.index, i, x[i], z[i], x[i + 1], z[i + 1]),
          Math.min(x[i], x[i + 1]) - LINE_PAD,
          Math.min(z[i], z[i + 1]) - LINE_PAD,
          Math.max(x[i], x[i + 1]) + LINE_PAD,
          Math.max(z[i], z[i + 1]) + LINE_PAD,
        );
    }
    t.seal();
    this.lineTable = t;
    this.lineRuns = undefined;
  }

  private readonly nearDeck = new Map<number, Projection>();
  /** (x, z) lies on a deck's structure: its run, out to its edges (map `deckStyles` edges, else its feet). */
  overDeck(
    x: number,
    z: number,
    skip?: (w: Way) => boolean,
    above = -Infinity,
  ): boolean {
    this.nearLines(x, z, 20, this.nearDeck, skip);
    for (const [wi, p] of this.nearDeck) {
      const w = this.ways[wi];
      const k = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      if (w.st[k] !== ST_DECK) continue;
      // (`above`: only a deck that high over there - not the one a ramp merges onto)
      if (this.surfaceAt(w, p.i, p.f, 0) < above) continue;
      const e = this.deckEdges(w);
      const edge = p.t >= 0 ? (e?.[0] ?? w.sec.footL) : (e?.[1] ?? w.sec.footR);
      if (Math.abs(p.t) <= edge) return true;
    }
    return false;
  }

  private readonly nearMedian = new Map<number, Projection>();
  private medianBoxes?: [number, number, number, number][];
  /**
   * Top of the decked median between the stage road's deck and its other carriageway's (`medianDecks`, one structure:
   * the slab `medianDecks` in mesh-decks.ts draws) at (x, z): level from one deck's edge to the other's, undefined
   * elsewhere.
   */
  medianDeckTop(x: number, z: number): number | undefined {
    if (!this.medianDecks.length) return undefined;
    const st = this.stage;
    if (!this.medianBoxes) {
      // (each decked run's box around the stage road's line, the median's width past it)
      const pad = MEDIAN_DECK_REACH + 12;
      this.medianBoxes = this.medianDecks.map(([a, b]) => {
        const box: [number, number, number, number] = [
          Infinity,
          Infinity,
          -Infinity,
          -Infinity,
        ];
        for (let i = 0; i < st.al.n; i++) {
          if (st.al.s[i] < a - 2 || st.al.s[i] > b + 2) continue;
          box[0] = Math.min(box[0], st.al.x[i] - pad);
          box[1] = Math.min(box[1], st.al.z[i] - pad);
          box[2] = Math.max(box[2], st.al.x[i] + pad);
          box[3] = Math.max(box[3], st.al.z[i] + pad);
        }
        return box;
      });
    }
    if (
      !this.medianBoxes.some(
        (b) => x >= b[0] && z >= b[1] && x <= b[2] && z <= b[3],
      )
    )
      return undefined;
    this.nearLines(
      x,
      z,
      MEDIAN_DECK_REACH + 12,
      this.nearMedian,
      (w) => !w.stage && !w.corr,
    );
    // (the edge each deck shows the point: its height, the distance past it, the outward normal)
    let a: { h: number; d: number; vx: number; vz: number } | undefined;
    let b: typeof a;
    for (const [wi, p] of this.nearMedian) {
      const w = this.ways[wi];
      const k = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      if (w.st[k] !== ST_DECK) continue;
      const foot = p.t >= 0 ? w.sec.footL : w.sec.footR;
      // (on a deck: its own surface)
      if (Math.abs(p.t) <= foot) return undefined;
      const s = w.stage ? p.s : (w.corr?.[k] ?? NaN);
      if (Number.isNaN(s) || !this.medianDeckAt(s)) continue;
      const sg = p.t >= 0 ? 1 : -1;
      const e = {
        h: this.surfaceAt(w, p.i, p.f, sg * foot),
        d: Math.abs(p.t) - foot,
        vx: w.al.tz[k] * sg,
        vz: -w.al.tx[k] * sg,
      };
      if (w.stage) {
        if (!a || e.d < a.d) a = e;
      } else if (!b || e.d < b.d) b = e;
    }
    // (between the two: their edges face each other across it)
    if (!a || !b || a.vx * b.vx + a.vz * b.vz > -0.3) return undefined;
    if (a.d + b.d > MEDIAN_DECK_REACH) return undefined;
    return a.h + ((b.h - a.h) * a.d) / Math.max(0.01, a.d + b.d);
  }

  /**
   * A point of the median between the stage road and its other carriageway within MEDIAN_APPROACH of a decked median
   * (`medianDecks`): the level from one pavement edge to the other (`h`) and how close to the slab it lies (`f`, 1 at its
   * end, 0 MEDIAN_APPROACH off it) - so the median's land meets the slab's end at its top, not as a mound standing over
   * it (2 744 m). Undefined elsewhere.
   */
  medianApproach(x: number, z: number): { h: number; f: number } | undefined {
    if (!this.medianDecks.length) return undefined;
    const st = this.stage;
    if (!this.approachBoxes) {
      const pad = MEDIAN_DECK_REACH + 12;
      this.approachBoxes = this.medianDecks.map(([a, b]) => {
        const box: [number, number, number, number] = [
          Infinity,
          Infinity,
          -Infinity,
          -Infinity,
        ];
        for (let i = 0; i < st.al.n; i++) {
          const s = st.al.s[i];
          if (s < a - MEDIAN_APPROACH - 2 || s > b + MEDIAN_APPROACH + 2)
            continue;
          box[0] = Math.min(box[0], st.al.x[i] - pad);
          box[1] = Math.min(box[1], st.al.z[i] - pad);
          box[2] = Math.max(box[2], st.al.x[i] + pad);
          box[3] = Math.max(box[3], st.al.z[i] + pad);
        }
        return box;
      });
    }
    if (
      !this.approachBoxes.some(
        (b) => x >= b[0] && z >= b[1] && x <= b[2] && z <= b[3],
      )
    )
      return undefined;
    this.nearLines(
      x,
      z,
      MEDIAN_DECK_REACH + 12,
      this.nearMedian,
      (w) => !w.stage && !w.corr,
    );
    let a:
      { h: number; d: number; vx: number; vz: number; gap: number } | undefined;
    let b: typeof a;
    for (const [wi, p] of this.nearMedian) {
      const w = this.ways[wi];
      const k = p.f < 0.5 ? p.i : Math.min(w.al.n - 1, p.i + 1);
      const foot = p.t >= 0 ? w.sec.footL : w.sec.footR;
      if (Math.abs(p.t) <= foot) return undefined;
      const s = w.stage ? p.s : (w.corr?.[k] ?? NaN);
      if (Number.isNaN(s)) continue;
      let gap = Infinity;
      for (const [r0, r1] of this.medianDecks)
        gap = Math.min(gap, s < r0 ? r0 - s : s > r1 ? s - r1 : 0);
      if (gap > MEDIAN_APPROACH) continue;
      const sg = p.t >= 0 ? 1 : -1;
      const e = {
        h: this.surfaceAt(w, p.i, p.f, sg * foot),
        d: Math.abs(p.t) - foot,
        vx: w.al.tz[k] * sg,
        vz: -w.al.tx[k] * sg,
        gap,
      };
      if (w.stage) {
        if (!a || e.d < a.d) a = e;
      } else if (!b || e.d < b.d) b = e;
    }
    if (!a || !b || a.vx * b.vx + a.vz * b.vz > -0.3) return undefined;
    if (a.d + b.d > MEDIAN_DECK_REACH) return undefined;
    return {
      h: a.h + ((b.h - a.h) * a.d) / Math.max(0.01, a.d + b.d),
      f: 1 - Math.min(a.gap, b.gap) / MEDIAN_APPROACH,
    };
  }
  private approachBoxes?: [number, number, number, number][];

  /** Nearest centreline point of every way near (x, z) within `reach` (m): way index -> projection. */
  nearLines(
    x: number,
    z: number,
    reach: number,
    out: Map<number, Projection>,
    skip?: (w: Way) => boolean,
  ): Map<number, Projection> {
    out.clear();
    const runs = (this.lineRuns ??= this.runLines());
    const c = this.lines.cell;
    const r = Math.ceil(reach / c);
    // A segment farther than reach is dropped on its squared distance before the full projection (slack for rounding).
    // Every cell is visited in the same order: the ways enter `out` in that order, and callers break ties by it.
    // (a segment listed in two cells is tested twice: the same projection, it never replaces itself)
    const far2 = (reach + 1e-3) ** 2;
    const { way, from, to, ids } = runs;
    const lt = this.lineNow;
    const pr = this.nearPr;
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        const [r0, r1] = runs.at(x + dx * c, z + dz * c);
        for (let q = r0; q < r1; q++) {
          const gap2 = runs.gap2(q, x, z);
          if (gap2 > far2) continue;
          const wi = way[q];
          let old = out.get(wi);
          // (plainly farther than this way's nearest so far: it would not replace it)
          let most = old ? old.d * old.d * NEAR_SLACK + 1e-12 : far2;
          if (gap2 > most) continue;
          const w = this.ways[wi];
          if (skip?.(w)) continue;
          for (let k = from[q]; k < to[q]; k++) {
            const id = ids[k];
            const ax = lt.ax[id];
            const az = lt.az[id];
            const ex = lt.ex[id];
            const ez = lt.ez[id];
            const f = Math.min(
              1,
              Math.max(0, ((x - ax) * ex + (z - az) * ez) / lt.l2[id]),
            );
            const qx = ax + ex * f - x;
            const qz = az + ez * f - z;
            const q2 = qx * qx + qz * qz;
            if (q2 > far2 || q2 > most) continue;
            projectOnSegment(w.al, lt.seg[id], x, z, pr);
            if (pr.d > reach || (old && pr.d >= old.d)) continue;
            if (scaled(w)) pr.t = sectionT(w, pr.i, pr.f, pr.t);
            if (old) Object.assign(old, pr);
            else out.set(wi, (old = { ...pr }));
            most = old.d * old.d * NEAR_SLACK + 1e-12;
          }
        }
      }
    return out;
  }

  /**
   * The segments as they lie now, in the cells they were listed in (`indexLines`): a way re-aligned since has a few samples
   * more or less, so its segments are clamped. After a way moves only its own are laid again (`lineMoved`).
   */
  private runLines(): SegRuns {
    const { way, seg } = this.lineTable;
    const t = (this.lineNow = new SegTable());
    for (let id = 0; id < way.length; id++) {
      const { x, z, n } = this.ways[way[id]].al;
      const i = Math.min(seg[id], n - 2);
      t.add(way[id], i, x[i], z[i], x[i + 1], z[i + 1]);
    }
    t.seal();
    return new SegRuns(this.lines, t);
  }

  /** Way `w` lies on a new line. */
  private lineMoved(w: Way): void {
    if (!this.lineRuns) return;
    const { x, z, n } = w.al;
    const t = this.lineNow;
    for (const id of this.lineRuns.idsOf(w.index)) {
      const i = Math.min(this.lineTable.seg[id], n - 2);
      t.put(id, i, x[i], z[i], x[i + 1], z[i + 1]);
    }
    this.lineRuns.moved(w.index);
  }
  private lineNow = new SegTable();
  private lineRuns?: SegRuns;
  private readonly nearPr: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };

  // --- roles + sections -------------------------------------------------------------------------------------------

  private assignRoles(): void {
    // The opposite carriageway: a one-way motorway / trunk running against the stage road within 35 m of it.
    const near = new Map<number, Projection>();
    for (const w of this.ways) {
      if (w.stage || !/^(motorway|trunk)$/.test(w.kind) || !w.oneway) continue;
      let hits = 0;
      let tot = 0;
      for (let i = 0; i < w.al.n; i += 3) {
        tot++;
        this.nearLines(w.al.x[i], w.al.z[i], 35, near, (q) => !q.stage);
        const p = near.get(0);
        if (!p) continue;
        const k = p.i;
        const dot =
          w.al.tx[i] * this.stage.al.tx[k] + w.al.tz[i] * this.stage.al.tz[k];
        if (dot < -0.85) hits++;
      }
      if (tot && hits / tot > 0.5)
        w.tpl =
          TEMPLATES[
            w.tpl.id === 'nyc_highway' ? 'nyc_parkway_twin' : w.tpl.id
          ] ?? w.tpl;
    }
  }

  private buildSections(): void {
    const near = new Map<number, Projection>();
    const halfOf = (q: Way) =>
      ((q.oneway ? q.tpl.onewayLanes : q.tpl.lanes[0] + q.tpl.lanes[1]) *
        q.tpl.laneW) /
      2;
    for (const w of this.ways) {
      const tpl = w.tpl;
      const halfLanes = halfOf(w);
      const hits = [0, 0];
      // (a one-way avenue is one carriageway of a divided road: its median side stays)
      const ahead =
        this.streetAhead?.has(w.id) === false &&
        tpl.sidewalkW > 0 &&
        (!w.oneway || w.kind === 'residential');
      const rooms: number[][] = [[], []];
      let probes = 0;
      let deckSide: 0 | 1 | undefined;
      for (let i = 1; i + 1 < w.al.n; i += 4) {
        probes++;
        const x = w.al.x[i];
        const z = w.al.z[i];
        const tx = w.al.tx[i];
        const tz = w.al.tz[i];
        // the nearest parallel way on each side within reach
        const best = [Infinity, Infinity];
        this.nearLines(
          x,
          z,
          halfLanes + MEDIAN_REACH + 12,
          near,
          (q) => q === w,
        );
        for (const [qi, p] of near) {
          const q = this.ways[qi];
          const k = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
          if (Math.abs(tx * q.al.tx[k] + tz * q.al.tz[k]) < 0.85) continue;
          // q's nearest point, seen from w: side by the left normal (tz, -tx)
          const qx =
            q.al.x[p.i] +
            (q.al.x[Math.min(q.al.n - 1, p.i + 1)] - q.al.x[p.i]) * p.f;
          const qz =
            q.al.z[p.i] +
            (q.al.z[Math.min(q.al.n - 1, p.i + 1)] - q.al.z[p.i]) * p.f;
          const lat = (qx - x) * tz - (qz - z) * tx;
          // (ahead or behind, not beside: the street itself running on past a junction)
          if (ahead && Math.abs((qx - x) * tx + (qz - z) * tz) > Math.abs(lat))
            continue;
          const room = Math.abs(lat) - halfLanes - halfOf(q);
          if (room > MEDIAN_REACH) continue;
          const side = lat >= 0 ? 0 : 1;
          // (the roadway it shares a deck with: one pavement, no median, kerb or edge line between them)
          if (sharesDeck(w, q)) {
            deckSide = side;
            continue;
          }
          best[side] = Math.min(best[side], Math.max(0, room));
        }
        for (const side of [0, 1] as const)
          if (best[side] < Infinity) {
            hits[side]++;
            rooms[side].push(best[side]);
          }
      }
      const median: [boolean, boolean] = [false, false];
      const room: [number, number] = [Infinity, Infinity];
      for (const side of [0, 1] as const) {
        if (
          probes &&
          hits[side] / probes > 0.4 &&
          !this.streetSides.has(`${w.id}/${side}`)
        ) {
          median[side] = true;
          const r = rooms[side].sort((a, b) => a - b);
          room[side] = r[r.length >> 1];
        }
      }
      w.sec = buildSection(tpl, {
        oneway: w.oneway,
        tags: w.tags,
        median,
        room,
        deck: !!w.tags.bridge,
      });
      const own = this.sideWidths.get(w.id);
      if (own) {
        const walk = (width: number): Elem[] =>
          [['kerb', 0.2] as const, ['sidewalk', width - 0.2] as const].map(
            ([kind, m]) => ({
              kind,
              w: m,
              rise: tpl.kerbH,
              surface: 'concrete',
              mat: 'concrete',
            }),
          );
        const beside = own.walk ?? [
          w.sec.footL - w.sec.paveL,
          w.sec.footR - w.sec.paveR,
        ];
        [w.sec.paveL, w.sec.paveR] = own.pave;
        if (own.walk)
          [w.sec.left, w.sec.right] = [walk(own.walk[0]), walk(own.walk[1])];
        w.sec.footL = own.pave[0] + beside[0];
        w.sec.footR = own.pave[1] + beside[1];
      }
      // (a patched plain side: the paving runs on, at its level, to what stands beside it - its edge line kept)
      for (const side of [0, 1] as const) {
        const apron = this.plainSides.get(`${w.id}/${side}`);
        if (apron === undefined) continue;
        if (side === 0) {
          w.sec.left = [];
          w.sec.paveL += apron;
          w.sec.footL = w.sec.paveL;
        } else {
          w.sec.right = [];
          w.sec.paveR += apron;
          w.sec.footR = w.sec.paveR;
        }
      }
      if (deckSide === 0) {
        w.sec.left = [];
        w.sec.footL = w.sec.paveL;
        w.sec.paint = w.sec.paint.filter((m) => !(m.edge && m.t > 0));
      } else if (deckSide === 1) {
        w.sec.right = [];
        w.sec.footR = w.sec.paveR;
        w.sec.paint = w.sec.paint.filter((m) => !(m.edge && m.t < 0));
      }
    }
  }

  // --- stage-road nodes: merges / diverges -------------------------------------------------------------------------

  /**
   * Nodes on the stage road: an arm leaving / joining it at a shallow angle is a merge (a ramp, a carriageway joining):
   * it runs alongside the stage road edge to edge (`separate`) and takes its surface where they touch (`coupleMerges`);
   * a steep arm ends at the stage road's edge (`buildJunctions`). The stage road is never cut.
   */
  private stageNodes(): void {
    const stage = this.stage;
    for (const node of this.nodes.values()) {
      if (node.stage < 0 || !node.ends.length) continue;
      node.kind = 'stage';
      const i = Math.min(stage.al.n - 1, Math.round(node.stage / STEP));
      const tx = stage.al.tx[i];
      const tz = stage.al.tz[i];
      // a ramp or a motorway ending on the stage road at a shallow angle merges (a ramp, the mainline joining the
      // route); a street or service lane sharing the node runs on beside the stage road as a neighbour
      // (at the stage road's own ends, a way running on straight ahead / back is the road carrying on, not a merge:
      // stitched to the stage road's edge it would lose its pavement - the run-out end at the interchange)
      const tip =
        node.stage >= stage.al.length - 1 ? 1 : node.stage <= 1 ? -1 : 0;
      for (const e of node.ends) {
        const arm = this.armOf(node, e.way, e.atEnd);
        const dot = arm.dx * tx + arm.dz * tz;
        if (Math.abs(dot) <= STAGE_ALONG) continue;
        if (tip && dot * tip > 0) continue;
        if (isRamp(e.way) || /^(motorway|trunk)$/.test(e.way.kind))
          this.setMerge(e.way, e.atEnd, stage);
      }
    }
    this.mergeNodes();
    this.clearNodes();
    this.alignRunOns();
  }

  /**
   * The road running on from the stage's end at this station is bent onto the stage's line: a country road's own
   * (`atGrade`), or past the finish of a stage on its own ribbon (`stageRibbon`; its start has the map's own streets). A
   * city stage's run-out keeps its surveyed line.
   */
  private runOnBends(station: number): boolean {
    return !!this.stage.tpl.atGrade || (this.stageRibbon && station > 0);
  }

  /**
   * The road running straight on from the stage's start or end (`stageRunOn`) leaves it along the stage's own line:
   * its last RUN_ON_BEND m bent onto that line - the two met at a kink (11 deg below Glasbach's start), each edge
   * stepping out at the joint.
   */
  private alignRunOns(): void {
    const st = this.stage.al;
    for (const [e, station] of this.runOnEnds()) {
      const k = station > 0 ? st.n - 1 : 0;
      // (away from the stage: back along it at its start, on ahead at its end)
      const sg = station > 0 ? 1 : -1;
      const dx = st.tx[k] * sg;
      const dz = st.tz[k] * sg;
      const w = e.way;
      const { n, x, z, s } = w.al;
      const L = w.al.length;
      const reach = Math.min(RUN_ON_BEND, L * 0.5);
      const x0 = e.atEnd ? x[n - 1] : x[0];
      const z0 = e.atEnd ? z[n - 1] : z[0];
      const pts: number[] = [];
      for (let i = 0; i < n; i++) {
        const d = e.atEnd ? L - s[i] : s[i];
        const f = 1 - smoothstep(0, reach, d);
        pts.push(
          x[i] + (x0 + dx * d - x[i]) * f,
          z[i] + (z0 + dz * d - z[i]) * f,
        );
      }
      this.realign(w, pts);
    }
  }

  /** Every way end that runs on from an end of the stage road and is bent onto it, with the station it joins at. */
  private *runOnEnds(): Generator<[NetNode['ends'][number], number]> {
    for (const [id, station] of this.stageRunOn) {
      if (!this.runOnBends(station)) continue;
      for (const e of this.nodes.get(id)?.ends ?? [])
        if (!e.way.stage) yield [e, station];
    }
    for (const node of this.nodes.values())
      for (const e of node.ends) {
        const station = this.onwardAt(node, e);
        if (station >= 0) yield [e, station];
      }
  }

  /**
   * At grade: a way carrying straight on from the very end of the stage road, at a junction other roads tee into (so
   * the node is no `stageRunOn` one): the station it joins at, else -1. It is the road itself, not a side road: cut
   * back like one, it left 9 m of grass past Glasbach's finish.
   */
  private onwardAt(node: NetNode, e: NetNode['ends'][number]): number {
    if (!this.stage.tpl.atGrade || node.stage < 0 || e.way.stage) return -1;
    const st = this.stage.al;
    for (const [k, station] of [
      [st.n - 1, st.length],
      [0, 0],
    ] as const)
      if (
        Math.abs(node.stage - station) <= 1 &&
        Math.hypot(node.x - st.x[k], node.z - st.z[k]) <= STAGE_END_JOIN &&
        this.inLine(e, k)
      )
        return station;
    return -1;
  }

  /** A way end leaving stage sample `k` (the first or the last) in line with the stage there. */
  private inLine(e: NetNode['ends'][number], k: number): boolean {
    const st = this.stage.al;
    const a = e.way.al;
    const j = e.atEnd ? a.n - 1 : 0;
    // (at the end the arms leave forward, at the start they arrive from behind: the sign of the stage's direction)
    const sg = (e.atEnd ? -1 : 1) * (k === 0 ? -1 : 1);
    return (
      a.tx[j] * sg * st.tx[k] + a.tz[j] * sg * st.tz[k] >
      Math.cos(STAGE_END_TURN)
    );
  }

  /**
   * Nodes at the stage road's ends where a road runs straight on (`runsOnAtStageEnd`): joined to the stage there, by
   * node id -> the stage station it joins at.
   */
  private readonly stageRunOn = new Map<number, number>();

  /**
   * The stage station a node joins where a road runs straight on at the stage road's first or last sample (every arm
   * in line with the stage there, a ramp arriving at the start, the finish's road leaving it), else -1.
   */
  private runsOnAtStageEnd(node: NetNode): number {
    const st = this.stage.al;
    for (const [k, station] of [
      [st.n - 1, st.length],
      [0, 0],
    ] as const) {
      if (Math.hypot(node.x - st.x[k], node.z - st.z[k]) > STAGE_END_JOIN)
        continue;
      if (node.ends.every((e) => this.inLine(e, k))) return station;
    }
    return -1;
  }

  /** A way end at a stage node leaving the stage road at an angle (not running on beside it: a lane's end, a joint). */
  private leavesStage(node: NetNode, e: NetNode['ends'][number]): boolean {
    const al = this.stage.al;
    const i = Math.min(al.n - 1, Math.round(node.stage / STEP));
    const arm = this.armOf(node, e.way, e.atEnd);
    return (
      !(e.atEnd ? e.way.merge1 : e.way.merge0) &&
      e.way.tpl.pave !== 'terrain' &&
      Math.abs(arm.dx * al.tx[i] + arm.dz * al.tz[i]) <=
        (this.kept ? KEPT_MOUTH_COS : MOUTH_COS)
    );
  }

  /**
   * A node within the stage road (not at its ends) whose every arm leaves it across it, steeper than a merge: a side
   * road's T into the stage road.
   */
  private teesIntoStage(node: NetNode): boolean {
    const stage = this.stage;
    if (node.stage <= 1 || node.stage >= stage.al.length - 1) return false;
    const i = Math.min(stage.al.n - 1, Math.round(node.stage / STEP));
    return node.ends.every((e) => {
      const arm = this.armOf(node, e.way, e.atEnd);
      return (
        Math.abs(arm.dx * stage.al.tx[i] + arm.dz * stage.al.tz[i]) <=
        STAGE_ALONG
      );
    });
  }

  /**
   * A street-grid junction lying on or against a roadway's section (OSM draws the service road's junctions at the
   * parkway's edge): the node moves off the roadway by the gap the sections need, and every arm follows it, eased in
   * over NODE_EASE m - the street never touches the highway, so its junction polygon and corners do not either.
   */
  private clearNodes(): void {
    const near = new Map<number, Projection>();
    for (const node of this.nodes.values()) {
      if (!node.ends.length || this.heldNodes.has(node.id)) continue;
      // a node on the stage road whose arms all run on beside it (a lane's end, a service road's joint) is no stage
      // junction: it moves off like any other
      if (node.stage >= 0) {
        if (node.ends.some((e) => e.way.into.includes(this.stage))) continue;
        // (`sideMouths`: a side way leaving the stage road at an angle meets it at grade, as at a village T)
        if (this.sideMouths && node.ends.some((e) => this.leavesStage(node, e)))
          continue;
        // (a side road meeting the stage road across it - a T, not a lane alongside - keeps its node on the stage road:
        // it ends at the stage road's edge, `buildJunctions`; moved off it left a strip of land between the two)
        if (this.teesIntoStage(node)) continue;
        // (a country road's side roads and tracks meet it at grade: a T at its edge, `atGrade`; not the road running
        // straight on from the stage's start or end, joined below)
        if (this.stage.tpl.atGrade && this.runsOnAtStageEnd(node) < 0) continue;
        node.stage = -1;
        node.kind = 'end';
        // (the stage's own end with the road running straight on from it: it stays there, the road paved on past the
        // finish - pushed off the stage it would leave a gap of bare land in front of a stopped car)
        const runOn = this.runsOnAtStageEnd(node);
        if (runOn >= 0) {
          this.stageRunOn.set(node.id, runOn);
          continue;
        }
      } else if (node.ends.length < 2) continue;
      let hw = 0;
      let rank = -Infinity;
      for (const e of node.ends) {
        const kerbed = e.way.tpl.kerbH > 0;
        // (a surveyed mainline at its surveyed width there)
        const k = kerbed ? 1 : widthK(e.way, e.atEnd ? e.way.al.length : 0);
        hw = Math.max(
          hw,
          kerbed ? e.way.sec.footL : e.way.sec.paveL * k,
          kerbed ? e.way.sec.footR : e.way.sec.paveR * k,
        );
        rank = Math.max(rank, effRank(e.way));
      }
      this.nearLines(
        node.x,
        node.z,
        30,
        near,
        (q) =>
          q.internal ||
          effRank(q) <= rank ||
          q.tpl.kerbH > 0 ||
          node.ends.some((e) => e.way === q || e.way.into.includes(q)),
      );
      let px = 0;
      let pz = 0;
      let best = 0;
      for (const [qi, p] of near) {
        const q = this.ways[qi];
        const k = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
        // the side of q the node belongs to: the side its most one-sided arm runs on (a street crossing q counts
        // for neither side; the node itself may sit on q's line)
        let side = 0;
        const pr: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
        for (const e of node.ends) {
          const a = e.way.al;
          let sum = 0;
          let cnt = 0;
          for (let j = 0; j < a.n; j += 2) {
            const d = e.atEnd ? a.length - a.s[j] : a.s[j];
            if (d > 40) continue;
            projectOnSegment(
              q.al,
              Math.max(0, Math.min(q.al.n - 2, p.i)),
              a.x[j],
              a.z[j],
              pr,
            );
            sum += Math.sign(pr.t) * Math.min(1, Math.abs(pr.t) / 3);
            cnt++;
          }
          if (cnt && Math.abs(sum / cnt) > Math.abs(side)) side = sum / cnt;
        }
        const sg = side !== 0 ? Math.sign(side) : p.t >= 0 ? 1 : -1;
        const qSide = (sg > 0 ? q.sec.paveL : q.sec.paveR) * widthK(q, p.s);
        // a street junction keeps slack for its corner fans; a lane's joint only the gap
        const slack = node.ends.every((e) => e.way.tpl.kerbH === 0)
          ? 0
          : NODE_CLEAR;
        const push = Math.min(
          NODE_PUSH_MAX,
          qSide + NEIGHBOUR_GAP + hw + slack - p.t * sg,
        );
        if (push <= best) continue;
        best = push;
        px = q.al.tz[k] * sg * push;
        pz = -q.al.tx[k] * sg * push;
      }
      if (best <= 0.05) continue;
      node.x += px;
      node.z += pz;
      for (const e of node.ends) this.shiftEnd(e.way, e.atEnd, px, pz);
    }
  }

  /** Move one end of a way by (dx, dz), eased in over NODE_EASE m (the far end stays). */
  private shiftEnd(w: Way, atEnd: boolean, dx: number, dz: number): void {
    const { n, x, z, s } = w.al;
    const L = w.al.length;
    const reach = Math.min(NODE_EASE, L * 0.5);
    const pts: number[] = [];
    for (let i = 0; i < n; i++) {
      const from = atEnd ? L - s[i] : s[i];
      const f = 1 - smoothstep(0, reach, from);
      pts.push(x[i] + dx * f, z[i] + dz * f);
    }
    this.realign(w, pts);
  }

  /** Way `w` on a new line (x, z pairs): its per-sample arrays start over. */
  private realign(w: Way, pts: number[]): void {
    w.al = alignPolyline(pts, STEP, w.lead);
    // (an end that carries on as another way, `joinThrough`: exactly in that road's line at the node)
    w.endDir?.forEach((d, k) => {
      if (!d) return;
      const i = k ? w.al.n - 1 : 0;
      w.al.tx[i] = d[0];
      w.al.tz[i] = d[1];
    });
    this.lineMoved(w);
    const nn = w.al.n;
    w.y = new Float64Array(nn);
    w.a = new Float64Array(nn);
    w.c = new Float64Array(nn);
    w.st = new Uint8Array(nn);
    w.wall = [new Uint8Array(nn), new Uint8Array(nn)];
    w.wallTop = [new Float64Array(nn), new Float64Array(nn)];
    w.wallCarried = [new Uint8Array(nn), new Uint8Array(nn)];
    w.wallLane = [new Uint8Array(nn), new Uint8Array(nn)];
    w.wallFaced = [new Float32Array(nn), new Float32Array(nn)];
  }

  /** Splits whose parent end is narrower than its two branches side by side: [way, at end, half width L, R] (m). */
  private splitWiden: [Way, boolean, number, number][] = [];

  /**
   * One-way splits in the `NetworkDef.splitDecks` boxes (a merge joint where a one-way road parts into two one-way branches, or two join into one): OSM
   * draws both branches from the one node, so they would overlap for tens of metres on what is one deck. Each branch
   * moves out to lie beside the other (touching, inner edge to inner edge) until their own lines part, and at the node
   * out to the parent's edge on its side (the parent wider: the gore between them is paved). A parent narrower than the
   * two side by side widens into the node (`widenSplits`).
   */
  private splitDecks(): boolean {
    let moved = false;
    for (const node of this.nodes.values()) {
      if (!node.merge || node.stage >= 0 || node.ends.length !== 3) continue;
      if (
        !this.splitBoxes.some(
          (b) =>
            node.x >= b[0] &&
            node.x <= b[1] &&
            node.z >= b[2] &&
            node.z <= b[3],
        )
      )
        continue;
      if (!node.ends.every((e) => e.way.oneway && !e.way.stage)) continue;
      const arms = node.ends.map((e) => this.armOf(node, e.way, e.atEnd));
      const dot = (p: number, q: number) =>
        arms[p].dx * arms[q].dx + arms[p].dz * arms[q].dz;
      const pi = [0, 1, 2].find((p) => {
        const [q, r] = [0, 1, 2].filter((k) => k !== p);
        return dot(p, q) < -0.9 && dot(p, r) < -0.9 && dot(q, r) > 0.9;
      });
      if (pi === undefined) continue;
      const par = arms[pi];
      const kids = arms.filter((_, k) => k !== pi);
      // (two ramps, or two roads: a ramp beside its road is a merge, tapering in under the road's edge)
      if (isRamp(kids[0].way) !== isRamp(kids[1].way)) continue;
      // arm frame: u away from the node along the branches, n its left
      let ux = kids[0].dx + kids[1].dx;
      let uz = kids[0].dz + kids[1].dz;
      const ul = Math.hypot(ux, uz) || 1;
      ux /= ul;
      uz /= ul;
      const nx = uz;
      const nz = -ux;
      // the branches' points by distance from the node
      const along = (a: JunctionArm) => {
        const al = a.way.al;
        const d = new Float64Array(al.n);
        for (let i = 0; i < al.n; i++)
          d[i] = a.atEnd ? al.length - al.s[i] : al.s[i];
        return d;
      };
      const at = (a: JunctionArm, dist: number): [number, number] => {
        const al = a.way.al;
        const s = a.atEnd ? al.length - dist : dist;
        const i = Math.max(0, Math.min(al.n - 2, sampleAt(al, s)));
        const f = Math.max(
          0,
          Math.min(1, (s - al.s[i]) / (al.s[i + 1] - al.s[i] || 1)),
        );
        return [
          al.x[i] + (al.x[i + 1] - al.x[i]) * f,
          al.z[i] + (al.z[i + 1] - al.z[i]) * f,
        ];
      };
      const reach = Math.min(
        SPLIT_REACH,
        kids[0].way.al.length - 10,
        kids[1].way.al.length - 10,
      );
      if (reach < 20) continue;
      // which branch lies left: the side the second lies on where they have parted most within reach
      const [ax, az] = at(kids[0], reach);
      const [bx, bz] = at(kids[1], reach);
      const side1 = Math.sign((bx - ax) * nx + (bz - az) * nz) || 1;
      // a branch's half widths outward / inward (its own left is the arm frame's left when it starts at the node)
      const halves = (a: JunctionArm, sg: number): [number, number] => {
        const left = sg > 0 !== a.atEnd;
        const s = a.way.sec;
        return left ? [s.paveL, s.paveR] : [s.paveR, s.paveL];
      };
      const sg = [-side1, side1];
      // branches on one surveyed roadbed (each edge's survey width spans both: within 15 % of each other and wider
      // than the two side by side): each takes its share while they run side by side
      const sw = kids.map(
        (a) => (a.way as Way & { edge?: EdgeData }).edge?.surveyWidth ?? 0,
      );
      const both =
        kids[0].way.sec.paveL +
        kids[0].way.sec.paveR +
        kids[1].way.sec.paveL +
        kids[1].way.sec.paveR;
      const shared =
        sw[0] > 0 &&
        sw[1] > 0 &&
        Math.abs(sw[0] - sw[1]) <= 0.15 * Math.max(sw[0], sw[1])
          ? (sw[0] + sw[1]) / 2
          : 0;
      const kc = Math.min(SPLIT_SHARE_MAX, Math.max(1, shared / both));
      const [out0, in0] = halves(kids[0], sg[0]).map((v) => v * kc);
      const [out1, in1] = halves(kids[1], sg[1]).map((v) => v * kc);
      const sep = in0 + in1;
      // the parent's half width on each side of the arm frame (its own left is the frame's left when it ends here)
      const pHalf = (s: number) =>
        s > 0 === par.atEnd ? par.way.sec.paveL : par.way.sec.paveR;
      const target = [
        Math.max(sep / 2, pHalf(sg[0]) - out0),
        Math.max(sep / 2, pHalf(sg[1]) - out1),
      ];
      // per branch: its move out for the two side by side (never growing away from the node: the branches only part;
      // eased out before the reach) and the whole move (at the node, out to the parent's edge)
      const besides: Float64Array[] = [];
      const offs = kids.map((a, k) => {
        const other = kids[1 - k];
        const d = along(a);
        const side = new Float64Array(d.length);
        for (let i = 0; i < d.length; i++) {
          if (d[i] > reach) continue;
          const [ox, oz] = at(other, d[i]);
          const gap = Math.hypot(a.way.al.x[i] - ox, a.way.al.z[i] - oz);
          side[i] = Math.max(0, (sep - gap) / 2);
        }
        const order = [...d.keys()].sort((p, q) => d[q] - d[p]);
        let m = 0;
        for (const i of order) {
          m = Math.max(m, side[i]);
          side[i] = m * (1 - smoothstep(reach - NODE_EASE, reach, d[i]));
        }
        besides.push(side);
        return side.map((v, i) =>
          Math.max(v, target[k] * (1 - smoothstep(0, NODE_EASE, d[i]))),
        );
      });
      for (let k = 0; k < 2; k++) {
        const w = kids[k].way;
        const al = w.al;
        const off = offs[k];
        // (out along its own normal: the frame's left is the branch's left when it starts at the node)
        const o = kids[k].atEnd ? -sg[k] : sg[k];
        const pts: number[] = [];
        for (let i = 0; i < al.n; i++)
          pts.push(
            al.x[i] + al.tz[i] * o * off[i],
            al.z[i] - al.tx[i] * o * off[i],
          );
        const d0 = along(kids[k]);
        this.realign(w, pts);
        moved = true;
        w.split ??= [false, false];
        w.split[kids[k].atEnd ? 1 : 0] = true;
        // (its share of the roadbed while beside the other, back to its own section as they part)
        if (kc > 1) {
          const d1 = along(kids[k]);
          const share = new Float64Array(w.al.n);
          for (let i = 0; i < w.al.n; i++) {
            let j = 0;
            let best = Infinity;
            for (let q = 0; q < d0.length; q++)
              if (Math.abs(d0[q] - d1[i]) < best) {
                best = Math.abs(d0[q] - d1[i]);
                j = q;
              }
            share[i] = 1 + (kc - 1) * Math.min(1, besides[k][j] / (sep / 2));
          }
          w.k = share;
        }
      }
      // (one deck: the wedge between them paved, no barrier or edge line on the facing sides - `sharesDeck`)
      if (
        this.bridgeEnd(kids[0].way, kids[0].atEnd) &&
        this.bridgeEnd(kids[1].way, kids[1].atEnd)
      )
        kids[0].way.deckWith ??= kids[1].way.id;
      // a parent narrower than the branches side by side: widened into the node
      const need = [target[0] + out0, target[1] + out1];
      // (the frame's left is the parent's left when it ends here; need[0] is on branch 0's side)
      const [nL, nR] =
        sg[0] > 0 === par.atEnd ? [need[0], need[1]] : [need[1], need[0]];
      if (nL > par.way.sec.paveL + 0.05 || nR > par.way.sec.paveR + 0.05)
        this.splitWiden.push([par.way, par.atEnd, nL, nR]);
    }
    return moved;
  }

  /** The parents of `splitDecks` widened into their node: pavement scale up to the branches' width over SPLIT_WIDEN m. */
  private widenSplits(): void {
    for (const [w, atEnd, nL, nR] of this.splitWiden) {
      const { n, s } = w.al;
      const L = w.al.length;
      const kEnd = (nL + nR) / (w.sec.paveL + w.sec.paveR);
      const k = w.k ?? new Float64Array(n).fill(1);
      for (let i = 0; i < n; i++) {
        const d = atEnd ? L - s[i] : s[i];
        const e = 1 - smoothstep(0, SPLIT_WIDEN, d);
        k[i] = Math.max(k[i], 1 + (kEnd - 1) * e);
      }
      w.k = k;
    }
  }

  /** Way `w`'s end lies on an OSM bridge (its first / last segment's tags). */
  private bridgeEnd(w: Way, atEnd: boolean): boolean {
    const e = (w as Way & { edge?: EdgeData }).edge;
    if (!e?.tags.length) return false;
    const t = atEnd ? e.tags[e.tags.length - 1][1] : e.tags[0][1];
    return !!this.tagSets[t]?.bridge;
  }

  private setMerge(w: Way, atEnd: boolean, into: Way): void {
    if (atEnd) w.merge1 = true;
    else w.merge0 = true;
    w.into[atEnd ? 1 : 0] = into;
  }

  /**
   * Nodes off the stage road where ramps join / leave a through road (two arms in line, every other arm at a shallow
   * angle to one of them and not ranked above it): each ramp merges into its through way like a stage-road merge and
   * the node is a joint, not a junction.
   */
  private mergeNodes(): void {
    for (const node of this.nodes.values()) {
      if (node.stage >= 0 || node.ends.length < 3) continue;
      const arms = node.ends.map((e) => ({
        e,
        a: this.armOf(node, e.way, e.atEnd),
      }));
      let pair: [number, number] | undefined;
      let score = -Infinity;
      // (a road a map's patch merges into another here is never the one running through, however it ranks)
      const side = arms.map((a) => {
        const into = (a.e.way as Way & { edge?: EdgeData }).edge?.mergeInto;
        return !!into && arms.some((t) => t !== a && t.e.way.id === into);
      });
      for (let p = 0; p < arms.length; p++)
        for (let q = p + 1; q < arms.length; q++) {
          if (side[p] || side[q]) continue;
          const dot = arms[p].a.dx * arms[q].a.dx + arms[p].a.dz * arms[q].a.dz;
          if (dot > -0.94) continue;
          const sc = arms[p].e.way.tpl.rank + arms[q].e.way.tpl.rank - dot;
          if (sc > score) {
            score = sc;
            pair = [p, q];
          }
        }
      if (!pair) continue;
      const through = [arms[pair[0]], arms[pair[1]]];
      const merges: [(typeof arms)[number], Way][] = [];
      let patched = false;
      for (let k = 0; k < arms.length; k++) {
        if (k === pair[0] || k === pair[1]) continue;
        const b = arms[k];
        const host = through.find(
          (t) => b.a.dx * t.a.dx + b.a.dz * t.a.dz > 0.88,
        );
        // (a map's own word for it: a side road lying along the road it leaves, `mergeInto`)
        const into = (b.e.way as Way & { edge?: EdgeData }).edge?.mergeInto;
        if (host && into === host.e.way.id) {
          merges.push([b, host.e.way]);
          patched = true;
          continue;
        }
        // only a ramp merges, and only into a kerbless roadway; a street meets a street in a junction - except on a
        // bridge: one-way carriageways forking or joining on a deck are one structure with no junction on it (no
        // crosswalks, no cut-back arms)
        const onDeck =
          !!host &&
          host.e.way.oneway &&
          b.e.way.oneway &&
          this.bridgeEnd(host.e.way, host.e.atEnd) &&
          this.bridgeEnd(b.e.way, b.e.atEnd);
        if (
          !host ||
          host.e.way.tpl.rank < b.e.way.tpl.rank ||
          (!onDeck && (host.e.way.tpl.kerbH > 0 || !isRamp(b.e.way)))
        )
          break;
        merges.push([b, host.e.way]);
      }
      if (merges.length !== arms.length - 2) continue;
      for (const [b, host] of merges) {
        this.setMerge(b.e.way, b.e.atEnd, host);
        const on = through.find((t) => t.e.way !== host)?.e.way;
        if (on?.tpl.gainRight && on.sec.lanesF > host.sec.lanesF)
          (b.e.way.laneOn ??= [])[b.e.atEnd ? 1 : 0] =
            on.sec.paveR - b.e.way.sec.paveR;
      }
      node.merge = true;
      if (patched) node.mergeThrough = through.map((t) => t.e);
    }
  }

  /**
   * A merging way's stretch alongside the road it merges into takes that road's plane: its height is the host's
   * surface extended to its centre, its crossfall the host's; blended back to its own line over EASE m beyond.
   */
  private coupleMerges(): void {
    const near = new Map<number, Projection>();
    for (const w of this.ways) {
      if (!w.merge0 && !w.merge1) continue;
      const n = w.al.n;
      const L = w.al.length;
      // (a side road merging by a map's patch, `mergeInto`: back on its own line within a few car lengths)
      const side = !!(w as Way & { edge?: EdgeData }).edge?.mergeInto;
      const EASE = side ? 15 : 60;
      const own = side ? Float64Array.from(w.y) : undefined;
      const adj = new Uint8Array(n);
      const ty = new Float64Array(n).fill(NaN);
      const ta = new Float64Array(n);
      const has = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const s = w.al.s[i];
        const d0 = w.merge0 ? s : Infinity;
        const d1 = w.merge1 ? L - s : Infinity;
        if (Math.min(d0, d1) > 220) continue;
        const host = (d0 <= d1 ? w.into[0] : w.into[1])!;
        this.nearLines(w.al.x[i], w.al.z[i], 40, near, (q) => q !== host);
        const p = near.get(host.index);
        if (!p) continue;
        const dot = w.al.tx[i] * host.al.tx[p.i] + w.al.tz[i] * host.al.tz[p.i];
        const sideHost = p.t >= 0 ? host.sec.paveL : host.sec.paveR;
        const touch = sideHost + Math.max(w.sec.paveL, w.sec.paveR) + 1.5;
        const k1 = Math.min(host.al.n - 1, p.i + 1);
        const yc = host.y[p.i] + (host.y[k1] - host.y[p.i]) * p.f;
        const ac = host.a[p.i] + (host.a[k1] - host.a[p.i]) * p.f;
        ty[i] = yc + ac * p.t;
        ta[i] = dot > 0 ? ac : -ac;
        has[i] = 1;
        if (Math.abs(p.t) <= touch && Math.abs(dot) > 0.8) adj[i] = 1;
      }
      if (!adj.includes(1)) continue;
      // weight: 1 alongside, easing out over EASE m along the way beyond the alongside stretch
      const dist = new Float64Array(n).fill(Infinity);
      let last = -Infinity;
      for (let i = 0; i < n; i++) {
        if (adj[i]) last = w.al.s[i];
        dist[i] = Math.min(dist[i], w.al.s[i] - last);
      }
      last = Infinity;
      for (let i = n - 1; i >= 0; i--) {
        if (adj[i]) last = w.al.s[i];
        dist[i] = Math.min(dist[i], last - w.al.s[i]);
      }
      let lastY = NaN;
      let lastA = 0;
      for (let i = 0; i < n; i++) {
        if (has[i]) {
          lastY = ty[i];
          lastA = ta[i];
        } else if (!Number.isNaN(lastY)) {
          ty[i] = lastY;
          ta[i] = lastA;
        }
      }
      for (let i = 0; i < n; i++) {
        if (dist[i] >= EASE || Number.isNaN(ty[i])) continue;
        const k = 1 - smoothstep(0, EASE, dist[i]);
        w.y[i] += (ty[i] - w.y[i]) * k;
        w.a[i] += (ta[i] - w.a[i]) * k;
        w.c[i] *= 1 - k;
      }
      // the other end keeps its junction height; the grade limit holds both ends
      const n0 = this.nodes.get(w.nodes[0]);
      const n1 = this.nodes.get(w.nodes[1]);
      const pin0 = !!n0 && n0.kind !== 'end';
      const pin1 = !!n1 && n1.kind !== 'end';
      if (pin0 && !w.merge0) w.y[0] = n0!.h;
      if (pin1 && !w.merge1) w.y[n - 1] = n1!.h;
      pinnedGrade(
        w.y,
        w.al.s,
        w.tpl.maxGrade * 1.05,
        pin0 || w.merge0,
        pin1 || w.merge1,
      );
      // (... and its heights further off exactly its own: the pass above eases the whole way)
      if (own)
        for (let i = 0; i < n; i++)
          w.y[i] += (own[i] - w.y[i]) * smoothstep(EASE, EASE + 25, dist[i]);
    }
  }

  /** Each merging way's gore (`Way.gore`), from the final heights: its host's near pavement edge where close enough. */
  private gores(): void {
    const near = new Map<number, Projection>();
    for (const w of this.ways) {
      // (the stage road keeps its own edge rules: verges, kerbs, barriers by station)
      // a roadway sharing a deck (`sharesDeck`): the wedge between it and its partner paved over its whole length
      const deck = w.deckWith
        ? this.ways.find((q) => q.id === w.deckWith)
        : undefined;
      if (w.stage || (!w.merge0 && !w.merge1 && !deck)) continue;
      const n = w.al.n;
      const L = w.al.length;
      let g: Way['gore'];
      for (let i = 0; i < n; i++) {
        const s = w.al.s[i];
        const d0 = w.merge0 ? s : Infinity;
        const d1 = w.merge1 ? L - s : Infinity;
        const merge = Math.min(d0, d1) <= GORE_REACH;
        if (!merge && !deck) continue;
        const host = merge ? (d0 <= d1 ? w.into[0] : w.into[1])! : deck!;
        this.nearLines(w.al.x[i], w.al.z[i], 40, near, (q) => q !== host);
        const p = near.get(host.index);
        // (a deck partner's wedge runs on past its trimmed end: over the plaza it starts from, no sliver at the tip)
        if (
          !p ||
          (merge && (p.s < host.cut0 || p.s > host.al.length - host.cut1))
        )
          continue;
        if (
          Math.abs(
            w.al.tx[i] * host.al.tx[p.i] + w.al.tz[i] * host.al.tz[p.i],
          ) < 0.7
        )
          continue;
        // the host's near edge along this way's cross line (`hostEdgeAcross`)
        const e = hostEdgeAcross(this, host, p, w.al.tx[i], w.al.tz[i]);
        if (!e) continue;
        const inner = e.sg > 0 ? w.sec.paveL : w.sec.paveR;
        if (e.sg * e.u - inner >= GORE_MAX) continue;
        g ??= {
          t: new Float64Array(n).fill(NaN),
          h: new Float64Array(n),
          he: new Float64Array(n),
          side: new Int8Array(n),
        };
        g.t[i] = e.u;
        g.h[i] = e.h;
        g.he[i] = this.surfaceAt(w, i, 0, e.sg * inner);
        g.side[i] = e.sg;
        // (the wedge's middle under a third way's deck)
        const mt = (e.sg * (inner + e.sg * e.u)) / 2;
        const mx = w.al.x[i] + w.al.tz[i] * mt;
        const mz = w.al.z[i] - w.al.tx[i] * mt;
        if (
          w.st[i] !== ST_DECK &&
          this.overDeck(
            mx,
            mz,
            (q) => q === w || q === host,
            e.h + GORE_ROOF_CLEAR,
          )
        ) {
          g.roofed ??= new Uint8Array(n);
          g.roofed[i] = 1;
        }
      }
      // (an island tip just short of a deck: paved on into the shade, not a sliver of land ending under it)
      const r = g?.roofed;
      if (r) {
        // (each roofed run's first sample, found before any is extended: the lead never chains back along the way)
        const starts: number[] = [];
        for (let i = 1; i < n; i++) if (r[i] && !r[i - 1]) starts.push(i);
        for (const i of starts)
          for (
            let j = i - 1;
            j >= 0 &&
            !Number.isNaN(g!.t[j]) &&
            w.al.s[i] - w.al.s[j] <= GORE_ROOF_LEAD;
            j--
          )
            r[j] = 1;
      }
      if (g) w.gore = g;
    }
  }

  /**
   * A survey plaza's raised island lying across a tunnel portal (a sidewalk outline drawn over the headwall, half of it
   * out over the open cut: Austin St under Union Tpke, 7 140 m) is left out; the plaza's paving runs to the portal.
   */
  private portalIslands(): void {
    // each portal: its centre, the way out of the bore, the half width it opens over
    const portals: number[][] = [];
    for (const w of this.ways) {
      if (w.internal) continue;
      const n = w.al.n;
      for (let i = 0; i < n; i++) {
        if (w.st[i] !== ST_TUNNEL) continue;
        const r = Math.max(w.sec.footL, w.sec.footR) + PORTAL_ISLAND_PAD;
        for (const d of [-1, 1]) {
          const j = i + d;
          if (j >= 0 && j < n && w.st[j] === ST_TUNNEL) continue;
          portals.push([
            w.al.x[i],
            w.al.z[i],
            d * w.al.tx[i],
            d * w.al.tz[i],
            r,
          ]);
        }
      }
    }
    if (!portals.length) return;
    // (an island that ends at the portal - a median on the street over a bore's roof - stays)
    const overhangs = (pts: number[]) =>
      portals.some(([x, z, ox, oz, r]) => {
        let inside = false;
        let out = false;
        for (let k = 0; k < pts.length; k += 2) {
          const dx = pts[k] - x;
          const dz = pts[k + 1] - z;
          const along = dx * ox + dz * oz;
          if (Math.abs(dx * oz - dz * ox) > r) continue;
          if (along < 0 && along > -PORTAL_ISLAND_REACH) inside = true;
          if (along > PORTAL_ISLAND_OUT && along < PORTAL_ISLAND_REACH)
            out = true;
        }
        return inside && out;
      });
    for (const pl of this.plazas)
      pl.islands = pl.islands.filter(
        (il) =>
          il.kind === 'painted' || il.pts.length < 6 || !overhangs(il.pts),
      );
  }

  /**
   * A `plainSide` street beside the stage road: its paving runs on, at its own level, to the centre of the stage road's
   * barrier (Union Tpke at Kew Gardens: one roadbed up to the parkway's Jersey, NYC planimetric) - no strip of land or
   * slab side at the barrier's foot. Not past a wall of the stage road's, nor over a step the barrier cannot hide.
   */
  private plainGores(): void {
    const near = new Map<number, Projection>();
    const pt = { x: 0, z: 0, tx: 0, tz: 0 };
    for (const w of this.ways) {
      if (w.stage || w.gore) continue;
      const plain = [0, 1].map((sd) => this.plainSides.has(`${w.id}/${sd}`));
      if (!plain[0] && !plain[1]) continue;
      const reach = [0, 1].map(
        (sd) => this.plainGoreReach.get(`${w.id}/${sd}`) ?? PLAIN_GORE_MAX,
      );
      const far = Math.max(...reach);
      // (a lane parting from the stage road round a painted island: further, and at a wider angle)
      const minDot = far > PLAIN_GORE_MAX ? 0.7 : 0.9;
      const n = w.al.n;
      let g: Way['gore'];
      for (let i = 0; i < n; i++) {
        if (w.st[i] !== ST_GROUND) continue;
        this.nearLines(
          w.al.x[i],
          w.al.z[i],
          Math.max(w.sec.paveL, w.sec.paveR) + far + 12,
          near,
          // (the stage road, or the parkway's other carriageway beside it: the reverse run's stage road)
          (q) => !q.stage && !q.tpl.sharedMedian,
        );
        for (const [hi, p] of near) {
          const host = this.ways[hi];
          if (host.st[p.i] !== ST_GROUND) continue;
          if (p.s < host.cut0 || p.s > host.al.length - host.cut1) continue;
          if (
            Math.abs(
              w.al.tx[i] * host.al.tx[p.i] + w.al.tz[i] * host.al.tz[p.i],
            ) < minDot
          )
            continue;
          const hs = p.t >= 0 ? 0 : 1;
          if (host.wall[hs][p.i] !== WALL_NONE) continue;
          // the barrier's centre where it is drawn (`barrierLateral`: section laterals through `worldT`, a narrowed
          // stage pavement), across this way's own cross line
          const hg = hs === 0 ? 1 : -1;
          const hp = hs === 0 ? host.sec.paveL : host.sec.paveR;
          const tb = worldT(
            host,
            p.i,
            p.f,
            hg * (hp + barrierOff(host, hs, p.i, p.f)),
          );
          pointAt(host.al, p.s, pt);
          const bx = pt.x + pt.tz * tb - w.al.x[i];
          const bz = pt.z - pt.tx * tb - w.al.z[i];
          // (that point lies a little along this way: back along the barrier's own line onto the cross line)
          // (an open edge, Vodno's hairpin: straight across)
          const barred = !!host.sec.barrier[hs];
          const along = bx * w.al.tx[i] + bz * w.al.tz[i];
          const slope =
            (pt.tx * w.al.tz[i] - pt.tz * w.al.tx[i]) /
            (pt.tx * w.al.tx[i] + pt.tz * w.al.tz[i]);
          const ub =
            bx * w.al.tz[i] - bz * w.al.tx[i] - (barred ? along * slope : 0);
          const sd = ub > 0 ? 0 : 1;
          if (!plain[sd]) continue;
          const pave = sd === 0 ? w.sec.paveL : w.sec.paveR;
          // (a street narrowed beside the parkway: its laterals past its edge are the section's, `worldT`)
          const u =
            Math.abs(ub) +
            pave -
            Math.abs(worldT(w, i, 0, sd === 0 ? pave : -pave));
          const least = barred ? PLAIN_GORE_MIN : PLAIN_GORE_IN + 0.05;
          if (u - pave < least || u - pave > reach[sd]) continue;
          const he = this.surfaceAt(w, i, 0, (sd === 0 ? 1 : -1) * pave);
          const hh = this.surfaceAt(host, p.i, p.f, hg * hp);
          const step = this.plainGoreStep.get(`${w.id}/${sd}`) ?? PLAIN_GORE_DH;
          if (Math.abs(hh - he) > step) continue;
          g ??= {
            t: new Float64Array(n).fill(NaN),
            h: new Float64Array(n),
            he: new Float64Array(n),
            side: new Int8Array(n),
            median: new Uint8Array(n),
          };
          // (a gap about as narrow as the barrier's foot: just past the edge, the rest under the barrier)
          g.t[i] =
            (sd === 0 ? 1 : -1) * Math.max(pave + 0.05, u - PLAIN_GORE_IN);
          g.h[i] = he;
          g.he[i] = he;
          g.side[i] = sd === 0 ? 1 : -1;
          g.median![i] = 1;
          break;
        }
      }
      if (!g) continue;
      // (no lone samples: a spike of paving where the gap narrows for a moment)
      const on = Uint8Array.from(g.t, (v) => (Number.isNaN(v) ? 0 : 1));
      for (const [a, b] of runsOf(on, 1))
        if (b - a + 1 < PLAIN_GORE_RUN)
          for (let i = a; i <= b; i++) g.t[i] = NaN;
      if (on.some((v, i) => v && !Number.isNaN(g.t[i]))) w.gore = g;
    }
  }

  /** The strip between a `sharedMedian` carriageway and the stage road's median Jersey, paved (MEDIAN_GORE_MAX). */
  /** Way w's `divider` runs on a side (m along it, [from, to]): clipped to where the gap between the edge lines fits it. */
  dividerRuns(w: Way, side: 0 | 1): [number, number][] {
    return this.dividerRunsOf.get(`${w.id}/${side}`) ?? [];
  }

  /**
   * The map's `divider` patches: per sample in the run the Jersey's centre past the way's pavement edge, halfway between
   * its lane edge line and the facing edge line of the nearest roadway on that side (`Way.dividerBar`), the run clipped
   * to where that gap holds the barrier and its clearance (DIVIDER_GAP).
   */
  private dividers(): void {
    for (const [key, spans] of this.dividerDefs) {
      const cut = key.lastIndexOf('/');
      const w = this.ways.find((q) => q.id === key.slice(0, cut));
      if (!w) continue;
      const side = Number(key.slice(cut + 1)) as 0 | 1;
      const sg = side === 0 ? 1 : -1;
      const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
      const lineOut = (q: Way, sd: 0 | 1) => {
        const g = sd === 0 ? 1 : -1;
        let e = 0;
        for (const p of q.sec.paint)
          if (p.edge && g * p.t > 0)
            e = Math.max(e, g * p.t + (p.w * (p.double ? 3 : 1)) / 2);
        return e || (sd === 0 ? q.sec.paveL : q.sec.paveR);
      };
      const own = lineOut(w, side);
      const bar = new Float64Array(w.al.n);
      for (let i = 0; i < w.al.n; i++) bar[i] = barrierOff(w, side, i);
      const fits: boolean[] = [];
      const gapAt = new Float64Array(w.al.n).fill(NaN);
      const near = new Map<number, Projection>();
      for (let i = 0; i < w.al.n; i++) {
        const s = w.al.s[i];
        fits.push(false);
        if (!spans.some(([a, b]) => s >= a && s <= b)) continue;
        if (s < w.cut0 + 1 || s > w.al.length - w.cut1 - 1) continue;
        const x = w.al.x[i];
        const z = w.al.z[i];
        near.clear();
        this.nearLines(x, z, DIVIDER_REACH, near);
        let best: { d: number; q: Way; t: number } | undefined;
        for (const [k, p] of near) {
          const q = this.ways[k];
          // (a way ending there - one merging into this one's start - is no roadway beside it)
          if (q === w || q.internal || p.s < 0.5 || p.s > q.al.length - 0.5)
            continue;
          const o = pointAt(q.al, p.s, { x: 0, z: 0, tx: 0, tz: 0 });
          // its line on this side of ours (+ = left: the world lateral u lies at (x + tz u, z - tx u))
          const lat = (o.x - x) * w.al.tz[i] - (o.z - z) * w.al.tx[i];
          if (sg * lat <= 0) continue;
          if (!best || Math.abs(lat) < best.d)
            best = { d: Math.abs(lat), q, t: p.t };
        }
        if (!best) continue;
        // (its edge line facing us: its left where our point lies left of its line)
        const other = lineOut(best.q, best.t > 0 ? 0 : 1);
        const gap = best.d - own - other;
        gapAt[i] = gap;
        if (gap < DIVIDER_GAP) continue;
        fits[i] = true;
        bar[i] = own + gap / 2 - pave;
      }
      // (a nose with sand barrels in front of it starts where the gore holds them, front row included: centred on the
      // nose, each drum clear of both edge lines - Exit 3 at Cypress Hills St)
      const cushion = this.cushions.get(key)?.find((c) => c.nose === 0);
      const need = cushion
        ? (Math.max(...cushion.rows) - 1) * BARREL_ACROSS +
          2 * (BARREL_R + BARREL_CLEAR)
        : 0;
      const reach = cushion
        ? BARREL_BACK + (cushion.rows.length - 1) * BARREL_ALONG
        : 0;
      const gapBy = (s: number) => {
        const j = sampleAt(w.al, s);
        const ds = w.al.s[j + 1] - w.al.s[j] || 1;
        const f = Math.min(1, Math.max(0, (s - w.al.s[j]) / ds));
        return gapAt[j] + (gapAt[Math.min(w.al.n - 1, j + 1)] - gapAt[j]) * f;
      };
      const runs: [number, number][] = [];
      for (const [a, i1] of runsOf(Uint8Array.from(fits, Number), 1)) {
        let i0 = a;
        if (!runs.length && cushion)
          while (i0 < i1 && !(gapBy(w.al.s[i0] - reach) >= need)) i0++;
        if (w.al.s[i1] - w.al.s[i0] >= 6) runs.push([w.al.s[i0], w.al.s[i1]]);
      }
      if (!runs.length) continue;
      this.dividerRunsOf.set(key, runs);
      w.dividerBar = [...(w.dividerBar ?? [undefined, undefined])] as [
        Float64Array | undefined,
        Float64Array | undefined,
      ];
      w.dividerBar[side] = bar;
    }
  }

  /**
   * The `paintGore` patches' outlines, added to `paintedGores`: the other roadway's edge line facing the way, from the
   * tip to the wide end, and the way's own edge line at the wide end; the way's own line left out up to there.
   */
  private patchGores(): void {
    const near = new Map<number, Projection>();
    const o = { x: 0, z: 0, tx: 0, tz: 0 };
    for (const [key, spans] of this.paintGoreSpans) {
      const cut = key.lastIndexOf('/');
      const w = this.ways.find((q) => q.id === key.slice(0, cut));
      if (!w) continue;
      const side = Number(key.slice(cut + 1)) as 0 | 1;
      const sg = side === 0 ? 1 : -1;
      // an edge line's centre on a way's side (+ = left), section m
      const lineT = (q: Way, g: number) => {
        let e = 0;
        for (const p of q.sec.paint)
          if (p.edge && g * p.t > 0) e = Math.max(e, g * p.t);
        return g * (e || (g > 0 ? q.sec.paveL : q.sec.paveR));
      };
      // the point at m s along way q, t (section m) off its line
      const at = (q: Way, s: number, t: number): [number, number] => {
        pointAt(q.al, s, o);
        const j = sampleAt(q.al, s);
        const ds = q.al.s[j + 1] - q.al.s[j] || 1;
        const u = worldT(
          q,
          j,
          Math.min(1, Math.max(0, (s - q.al.s[j]) / ds)),
          t,
        );
        return [o.x + o.tz * u, o.z - o.tx * u];
      };
      for (const [from, to] of spans) {
        const inner: number[] = [];
        const steps = Math.max(1, Math.ceil((to - from) / 2));
        for (let k = 0; k <= steps; k++) {
          const s = from + ((to - from) * k) / steps;
          const [x, z] = at(w, s, 0);
          pointAt(w.al, s, o);
          const tx = o.tx;
          const tz = o.tz;
          near.clear();
          this.nearLines(x, z, DIVIDER_REACH, near);
          let best: { d: number; q: Way; p: Projection } | undefined;
          for (const [k, p] of near) {
            const q = this.ways[k];
            if (q === w || q.internal || p.s < 0.5 || p.s > q.al.length - 0.5)
              continue;
            const c = pointAt(q.al, p.s, { x: 0, z: 0, tx: 0, tz: 0 });
            const lat = (c.x - x) * tz - (c.z - z) * tx;
            if (sg * lat <= 0) continue;
            if (!best || Math.abs(lat) < best.d)
              best = { d: Math.abs(lat), q, p };
          }
          if (!best) continue;
          inner.push(
            ...at(best.q, best.p.s, lineT(best.q, best.p.t > 0 ? 1 : -1)),
          );
        }
        if (inner.length < 6) continue;
        this.paintedGores.push([...inner, ...at(w, to, lineT(w, sg))]);
        this.noEdgeLines.set(key, [
          ...(this.noEdgeLines.get(key) ?? []),
          [0, to],
        ]);
      }
    }
  }

  /** The widest median paved at stage station `s` (m) where the map says so (`NetworkDef.pavedMedians`), else 0. */
  private pavedMedianAt(s: number): number {
    let m = 0;
    for (const r of this.pavedMedians)
      if (s >= r.from && s <= r.to) m = Math.max(m, r.width);
    return m;
  }

  private medianGores(): void {
    const near = new Map<number, Projection>();
    const widest = Math.max(
      MEDIAN_GORE_MAX,
      ...this.pavedMedians.map((r) => r.width),
    );
    for (const w of this.ways) {
      if (w.stage || w.internal || w.gore) continue;
      // (a carriageway with its own median Jersey too, where it runs so close beside the stage road that its Jersey
      // yields to the stage road's (`barrierRuns`): the stage road's Jersey stands in the strip, paved - the start's
      // other carriageway, 248-270 m, had grass there and the Jersey on the lower verge)
      const own = !w.tpl.sharedMedian;
      // (any other one-way road: only where the map paves the median, `pavedMedians`)
      const listed =
        own &&
        (w.sec.barrier[0] !== 'jersey' ||
          /_link$/.test(w.kind) ||
          w.into.some((q) => q?.stage));
      if (listed && (!this.pavedMedians.length || !w.sec.oneway)) continue;
      const n = w.al.n;
      let g: Way['gore'];
      // samples just over the widest: [t, h, he], paved below where the median is paved on both sides of them
      const wide = new Map<number, [number, number, number]>();
      for (let i = 0; i < n; i++) {
        // (on twin decks too: the median slab's top is this paving there, `medianDecks`)
        if (w.st[i] === ST_TUNNEL) continue;
        this.nearLines(
          w.al.x[i],
          w.al.z[i],
          w.sec.paveL + widest + 12,
          near,
          (q) => !q.stage,
        );
        for (const [hi, p] of near) {
          const host = this.ways[hi];
          if (host.st[p.i] === ST_TUNNEL) continue;
          if (p.s < host.cut0 || p.s > host.al.length - host.cut1) continue;
          if (
            Math.abs(
              w.al.tx[i] * host.al.tx[p.i] + w.al.tz[i] * host.al.tz[p.i],
            ) < 0.9
          )
            continue;
          // (p.t and the twin's pavement are section metres on a narrowed way, `k`: the edge is found in world metres)
          const e = hostEdgeAcross(
            this,
            host,
            { ...p, t: worldT(host, p.i, p.f, p.t) },
            w.al.tx[i],
            w.al.tz[i],
          );
          if (!e || e.sg < 0) continue;
          const wp = Math.abs(worldT(w, i, 0, w.sec.paveL));
          const gap = e.u - wp;
          const max = Math.max(
            listed ? 0 : own ? MEDIAN_GORE_YIELD : MEDIAN_GORE_MAX,
            this.pavedMedianAt(p.s),
          );
          if (gap < 0.05 || gap > max + MEDIAN_GORE_SLACK) continue;
          const he = this.surfaceAt(w, i, 0, w.sec.paveL);
          if (Math.abs(e.h - he) > MEDIAN_GORE_DH) continue;
          if (gap > max) {
            wide.set(i, [e.u + (w.sec.paveL - wp), e.h, he]);
            continue;
          }
          g ??= {
            t: new Float64Array(n).fill(NaN),
            h: new Float64Array(n),
            he: new Float64Array(n),
            side: new Int8Array(n),
            median: new Uint8Array(n),
          };
          g.t[i] = e.u + (w.sec.paveL - wp);
          g.h[i] = e.h;
          g.he[i] = he;
          g.side[i] = 1;
          g.median![i] = 1;
          break;
        }
      }
      if (!g) continue;
      for (let i = 1; i < n; i++) {
        if (!Number.isNaN(g.t[i - 1])) {
          let j = i;
          while (Number.isNaN(g.t[j]) && wide.has(j)) j++;
          if (j === i || j >= n || Number.isNaN(g.t[j])) continue;
          for (let k = i; k < j; k++) {
            [g.t[k], g.h[k], g.he[k]] = wide.get(k)!;
            g.side[k] = 1;
            g.median![k] = 1;
          }
        }
      }
      w.gore = g;
    }
    // the shared Jersey in the middle of the paved median (drive video: one barrier, the same shoulder each side)
    const st = this.stage;
    const n = st.al.n;
    const raw = new Float64Array(n).fill(BARRIER_OFF);
    // (the paved median's width and the far carriageway's edge height there: the Jersey's foot on it, `barrierFoot`)
    const gapW = new Float64Array(n).fill(NaN);
    const farH = new Float64Array(n).fill(NaN);
    const on = new Uint8Array(n);
    let any = false;
    for (let i = 0; i < n; i++) {
      this.nearLines(
        st.al.x[i],
        st.al.z[i],
        st.sec.paveL + widest + 12,
        near,
        (q) => !q.gore?.median,
      );
      for (const [qi, p] of near) {
        const q = this.ways[qi];
        if (q.gore?.median?.[p.i] !== 1 && q.gore?.median?.[p.i + 1] !== 1)
          continue;
        // (not past the carriageway's end: its end's height held there while the gap closed stood the Jersey's foot up
        // to 3 m over the road - the westbound stage's finish, beside the end of The Jackie's start lane)
        if (p.s <= 0.01 || p.s >= q.al.length - 0.01) continue;
        // (the projection's lateral in world metres: on a way narrowed by \`k\` (Kew Gardens) its section lateral put the
        // Jersey half the narrowing past the median's middle, on the other carriageway's edge, and bent it where \`k\` eases)
        const e = hostEdgeAcross(
          this,
          q,
          { ...p, t: worldT(q, p.i, p.f, p.t) },
          st.al.tx[i],
          st.al.tz[i],
        );
        if (!e || e.sg < 0) continue;
        const gap = e.u - worldT(st, i, 0, st.sec.paveL);
        const max = Math.max(MEDIAN_GORE_MAX, this.pavedMedianAt(st.al.s[i]));
        if (gap > max + 0.5) continue;
        // (the nearest carriageway's: past a carriageway's end its line's projection runs on, and from the start's
        // 254-270 m the end of the one ahead read as a 3.5 m median over the close one's 1.5 m, the Jersey's foot 0.5 m up)
        if (on[i] && !(gap < gapW[i])) continue;
        raw[i] = Math.max(BARRIER_OFF, gap / 2);
        gapW[i] = gap;
        farH[i] = e.h;
        on[i] = 1;
        any = true;
      }
    }
    if (any) {
      st.medianEdge = { gap: gapW, h: farH };
      const m = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        let c = 0;
        for (let j = i - MEDIAN_BAR_EASE; j <= i + MEDIAN_BAR_EASE; j++) {
          if (j < 0 || j >= n) continue;
          sum += raw[j];
          c++;
        }
        m[i] = Math.max(BARRIER_OFF, sum / c);
      }
      // (the ease stays on the paving: back to BARRIER_OFF at the paved median's ends, never past them over the dirt)
      const off = new Float64Array(n).fill(Infinity);
      for (let i = 0, d = Infinity; i < n; i++) off[i] = d = on[i] ? d + 1 : 0;
      for (let i = n - 1, d = Infinity; i >= 0; i--)
        off[i] = Math.min(off[i], (d = on[i] ? d + 1 : 0));
      for (let i = 0; i < n; i++)
        m[i] =
          BARRIER_OFF +
          (m[i] - BARRIER_OFF) * Math.min(1, off[i] / MEDIAN_BAR_EASE);
      st.medianBar = m;
    }
  }

  // --- right of way ----------------------------------------------------------------------------------------------------

  /** (x, z) within `r` m of a node the two ways share, or of a stage-road node one of them ends on (a merge). */
  private nearSharedNode(
    w: Way,
    q: Way,
    x: number,
    z: number,
    r: number,
  ): boolean {
    for (const id of w.nodes) {
      const n = this.nodes.get(id);
      if (!n) continue;
      const shared =
        q.nodes.includes(id) ||
        (q.stage && (n.stage >= 0 || this.stageRunOn.has(id)));
      if (shared && Math.hypot(n.x - x, n.z - z) < r) return true;
    }
    if (w.stage)
      for (const id of q.nodes) {
        const n = this.nodes.get(id);
        if (n && n.stage >= 0 && Math.hypot(n.x - x, n.z - z) < r) return true;
      }
    return false;
  }

  /**
   * A way passing under a stage-road bridge span (OSM: the parkway on a deck over a street) crosses the stage road and
   * the roads beside it there (the other carriageway, the ways joined to those near the crossing) on another level:
   * the stations along w (m) of those crossings, per way index. Empty for every other way.
   */
  private crossStations(w: Way): Map<number, number[]> {
    const out = new Map<number, number[]>();
    if (!this.stageBridges.length) return out;
    const { n, x, z, s } = w.al;
    // (w's box, 0.1 m wider: a line's segments outside it cannot cross w)
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      x0 = Math.min(x0, x[i] - 0.1);
      z0 = Math.min(z0, z[i] - 0.1);
      x1 = Math.max(x1, x[i] + 0.1);
      z1 = Math.max(z1, z[i] + 0.1);
    }
    // every crossing of w's line with q's: [station on w, x, z, station on q]
    const hits = (q: Way): [number, number, number, number][] => {
      const r: [number, number, number, number][] = [];
      if (this.sharesNode(w, q)) return r;
      const a = q.al;
      const near: number[] = [];
      for (let k = 0; k + 1 < a.n; k++)
        if (
          Math.max(a.x[k], a.x[k + 1]) >= x0 &&
          Math.min(a.x[k], a.x[k + 1]) <= x1 &&
          Math.max(a.z[k], a.z[k + 1]) >= z0 &&
          Math.min(a.z[k], a.z[k + 1]) <= z1
        )
          near.push(k);
      for (let i = 0; i + 1 < n; i++) {
        const ex = x[i + 1] - x[i];
        const ez = z[i + 1] - z[i];
        for (const k of near) {
          const fx = a.x[k + 1] - a.x[k];
          const fz = a.z[k + 1] - a.z[k];
          const det = ex * fz - ez * fx;
          if (Math.abs(det) < 1e-9) continue;
          const cx = a.x[k] - x[i];
          const cz = a.z[k] - z[i];
          const t = (cx * fz - cz * fx) / det;
          const u = (cx * ez - cz * ex) / det;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          r.push([
            s[i] + (s[i + 1] - s[i]) * t,
            x[i] + ex * t,
            z[i] + ez * t,
            a.s[k] + (a.s[k + 1] - a.s[k]) * u,
          ]);
        }
      }
      return r;
    };
    const under = hits(this.stage).filter(([, , , sq]) =>
      this.stageBridges.some(([a, b]) => sq >= a - 5 && sq <= b + 5),
    );
    if (!under.length) return out;
    const add = (qi: number, st: number) => {
      const l = out.get(qi) ?? [];
      l.push(st);
      out.set(qi, l);
    };
    for (const [st] of under) add(this.stage.index, st);
    const cand = new Set<number>();
    const near = new Map<number, Projection>();
    for (const [, cx, cz] of under)
      for (const qi of this.nearLines(cx, cz, CROSS_CLEAR, near).keys())
        cand.add(qi);
    for (const qi of cand) {
      const q = this.ways[qi];
      if (q === w || q.stage) continue;
      for (const [st, hx, hz] of hits(q)) {
        if (
          !under.some(
            ([, cx, cz]) => Math.hypot(hx - cx, hz - cz) < CROSS_CLEAR,
          )
        )
          continue;
        add(qi, st);
        // (the same road continuing as another way, a ramp merging there: joined to it near the crossing)
        for (const id of q.nodes) {
          const nd = this.nodes.get(id);
          if (!nd || Math.hypot(nd.x - hx, nd.z - hz) > CROSS_CLEAR) continue;
          for (const e of nd.ends)
            if (e.way !== w && e.way !== q && !this.sharesNode(w, e.way))
              add(e.way.index, st);
        }
      }
    }
    return out;
  }

  /**
   * OSM draws a divided road's carriageways, ramps and service roads beside each other as centre lines that are often
   * closer than their real pavements: the lower-ranked way is moved sideways until its pavement clears the other one
   * (+ room for a barrier between them), smoothed along it and eased out towards its junction ends (the nodes stay).
   * Returns true when anything moved.
   */
  private separate(): boolean {
    const near = new Map<number, Projection>();
    let moved = false;
    // highest right of way first (a lane yields to the carriageway, the service road to the lane): every way moves
    // off the final line of the roads above it. Kerbless roadways outrank kerbed streets of the same class.
    const order = [...this.ways].sort(
      (a, b) => effRank(b) - effRank(a) || a.index - b.index,
    );
    for (const w of order) {
      if (w.stage || this.heldLines.has(w.id)) continue;
      const { n, x, z, tx, tz } = w.al;
      const off = new Float64Array(n);
      let any = false;
      const reach = Math.max(w.sec.paveL, w.sec.paveR) + 18;
      const outranks = (q: Way) => effRank(q) > effRank(w);
      // a street under a stage-road bridge crosses the roads on the deck: near that crossing it is never alongside
      // them, whatever the skew (it keeps its OSM line under the deck, no S-bend)
      const crossAt = this.crossStations(w);
      // the side of each higher-ranked road this way runs on, over its whole length: a way whose line wanders onto
      // the road (OSM has the lane's end on the parkway's line) is pushed out to that side, not flipped
      const sideOf = new Map<number, number>();
      // ... and, where the way straddles that road's line, the side away from the highest-ranked road beside it (the
      // service road belongs outside the lane, the lane outside the carriageway)
      const away = new Map<number, number>();
      const pr: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
      // ... and wherever its line crosses a higher-ranked road's at another OSM layer (it passes under / over it, no
      // node): a grade separation, not a neighbour; no push there (same map as the stage-bridge crossings)
      const lastT = new Map<number, [number, number]>();
      const crossing = (qi: number, s: number) =>
        crossAt.get(qi)?.some((c) => Math.abs(c - s) < CROSS_HOLD) ?? false;
      for (let i = 0; i < n; i += 2) {
        this.nearLines(x[i], z[i], reach, near, (q) => q === w || !outranks(q));
        for (const [qi, p] of near) {
          const q = this.ways[qi];
          const inside = p.s > 1 && p.s < q.al.length - 1 && p.d < 15;
          const prev = lastT.get(qi);
          lastT.set(qi, inside ? [w.al.s[i], p.t] : [NaN, NaN]);
          if (!inside || !prev || !(w.al.s[i] - prev[0] < 3 * STEP + 0.5))
            continue;
          if (Math.sign(prev[1]) === Math.sign(p.t)) continue;
          const sX =
            prev[0] +
            ((w.al.s[i] - prev[0]) * Math.abs(prev[1])) /
              (Math.abs(prev[1]) + Math.abs(p.t) || 1);
          if (this.tagLayer(w, sX) === this.tagLayer(q, p.s)) continue;
          const list = crossAt.get(qi) ?? [];
          list.push(sX);
          crossAt.set(qi, list);
        }
      }
      for (let i = 0; i < n; i += 2) {
        this.nearLines(x[i], z[i], reach, near, (q) => q === w || !outranks(q));
        let top: Way | undefined;
        for (const [qi] of near)
          if (!top || effRank(this.ways[qi]) > effRank(top))
            top = this.ways[qi];
        for (const [qi, p] of near) {
          const q = this.ways[qi];
          const k = p.f < 0.5 ? p.i : Math.min(q.al.n - 1, p.i + 1);
          if (Math.abs(tx[i] * q.al.tx[k] + tz[i] * q.al.tz[k]) < 0.7) continue;
          if (crossing(qi, w.al.s[i])) continue;
          sideOf.set(
            qi,
            (sideOf.get(qi) ?? 0) +
              Math.sign(p.t) * Math.min(1, Math.abs(p.t) / 3),
          );
          if (top && top !== q && !away.has(qi)) {
            const pt = near.get(top.index)!;
            const j = Math.min(top.al.n - 1, pt.i + 1);
            const rx = top.al.x[pt.i] + (top.al.x[j] - top.al.x[pt.i]) * pt.f;
            const rz = top.al.z[pt.i] + (top.al.z[j] - top.al.z[pt.i]) * pt.f;
            projectOnSegment(
              q.al,
              Math.max(0, Math.min(q.al.n - 2, p.i)),
              rx,
              rz,
              pr,
            );
            if (Math.abs(pr.t) > 1) away.set(qi, -Math.sign(pr.t));
          }
        }
      }
      for (let i = 0; i < n; i++) {
        this.nearLines(x[i], z[i], reach, near, (q) => q === w || !outranks(q));
        let best = 0;
        let bestRank = -Infinity;
        // beside the roadway it shares a deck with (`sharesDeck`): that one sets the gap, not the roads it runs on as
        let partner: Way | undefined;
        for (const [qi, p] of near) {
          const q = this.ways[qi];
          if (sharesDeck(w, q) && p.s > 0.5 && p.s < q.al.length - 0.5)
            partner = q;
        }
        for (const [qi, p] of near) {
          const q = this.ways[qi];
          if (
            partner &&
            q !== partner &&
            (this.sharesNode(q, partner) ||
              (q.stage &&
                partner.nodes.some(
                  (id) =>
                    (this.nodes.get(id)?.stage ?? -1) >= 0 ||
                    this.stageRunOn.has(id),
                )))
          )
            continue;
          const k = p.f < 0.5 ? p.i : Math.min(q.al.n - 1, p.i + 1);
          const dot = tx[i] * q.al.tx[k] + tz[i] * q.al.tz[k];
          if (crossing(qi, w.al.s[i])) continue;
          // a merge end runs edge to edge with its host, then tapers in under it over the last MERGE_TAPER m
          const s = w.al.s[i];
          // (a lay-by leaves and joins the same road: the nearer end)
          const ends = [s, w.al.length - s].map((d, e) =>
            w.into[e] === q ? d : Infinity,
          );
          const dEnd = Math.min(...ends);
          const merging = dEnd < Infinity;
          if (!merging && this.nearSharedNode(w, q, x[i], z[i], 45)) continue;
          // (eased back in beyond the crossing: no kink where the yielding starts again)
          let fade = 1;
          for (const c of crossAt.get(qi) ?? [])
            fade = Math.min(
              fade,
              smoothstep(
                CROSS_CLEAR,
                CROSS_CLEAR + CROSS_EASE,
                Math.abs(s - c),
              ),
            );
          if (fade === 0) continue;
          const dom = sideOf.get(qi) ?? 0;
          const sgn =
            Math.abs(dom) > 0.5
              ? Math.sign(dom)
              : (away.get(qi) ?? (p.t >= 0 ? 1 : -1));
          // alongside (parallel), or run onto the road from its own side at any angle under 45 degrees
          const onto = p.t * sgn < Math.max(q.sec.paveL, q.sec.paveR);
          if (Math.abs(dot) < (onto ? 0.7 : 0.9)) continue;
          // q's side facing w, w's side facing q
          const qLeft = sgn > 0;
          const towardQ = -sgn * (q.al.tz[k] * tz[i] + -q.al.tx[k] * -tx[i]);
          const wLeft = towardQ > 0;
          // whole sections (sidewalks, verges) + room for a wall or barrier between them; a merge runs edge to edge
          const qSide = merging
            ? qLeft
              ? q.sec.paveL
              : q.sec.paveR
            : qLeft
              ? q.sec.footL
              : q.sec.footR;
          const wSide = merging
            ? wLeft
              ? w.sec.paveL
              : w.sec.paveR
            : wLeft
              ? w.sec.footL
              : w.sec.footR;
          // two kerbless roadways (a carriageway and the lane / service road beside it) keep a narrow gap with the
          // higher one's barrier in it; kerbed streets keep their whole sections apart
          const roadways = q.tpl.kerbH === 0 && w.tpl.kerbH === 0;
          const laneOn = merging && w.laneOn?.[ends.indexOf(dEnd)];
          const need = merging
            ? laneOn ||
              qSide +
                wSide * (2 * smoothstep(0, MERGE_TAPER, dEnd) - 1) -
                MERGE_OVERLAP -
                (q.tpl.mergeOver ?? 0)
            : sharesDeck(w, q)
              ? // (one roadbed: the two roadways edge to edge, nothing between them)
                (qLeft ? q.sec.paveL : q.sec.paveR) +
                (wLeft ? w.sec.paveL : w.sec.paveR)
              : roadways
                ? (qLeft ? q.sec.paveL : q.sec.paveR) * widthK(q, p.s) +
                  (wLeft ? w.sec.paveL : w.sec.paveR) * widthK(w, s) +
                  NEIGHBOUR_GAP
                : qSide + wSide + 0.9;
          const cur = p.t * sgn;
          if (cur >= need) continue;
          const push = (need - cur) * (wLeft ? -1 : 1) * fade;
          // the highest-ranked road beside it decides; lower ones move themselves later
          const r = effRank(q);
          if (
            r > bestRank ||
            (r === bestRank && Math.abs(push) > Math.abs(best))
          ) {
            best = push;
            bestRank = r;
          }
        }
        off[i] = Math.max(-SEP_PUSH_MAX, Math.min(SEP_PUSH_MAX, best));
        if (best) any = true;
      }
      if (!any) continue;
      // hold the largest push over +-8 m, smooth over ~24 m, ease out to the junction ends
      const held = new Float64Array(n);
      const r = Math.round(8 / STEP);
      for (let i = 0; i < n; i++) {
        let m = 0;
        for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++)
          if (Math.abs(off[k]) > Math.abs(m)) m = off[k];
        held[i] = m;
      }
      smooth1d(held, 12 / STEP);
      const L = w.al.length;
      // a lane that runs on past its merge end (`laneOn`) lies exactly beside the road up to it: the push held over 8 m
      // put it over a metre too far out there. Its own window shrinks to the end.
      for (const end of [0, 1] as const) {
        if (w.laneOn?.[end] === undefined) continue;
        const wide = held.slice();
        for (let i = 0; i < n; i++) {
          const d = end ? n - 1 - i : i;
          const k = 1 - smoothstep(40, 70, d * STEP);
          if (k <= 0) continue;
          const r = Math.min(d, Math.round(8 / STEP), n - 1 - d);
          let sum = 0;
          for (let j = i - r; j <= i + r; j++) sum += off[j];
          held[i] = wide[i] + (sum / (2 * r + 1) - wide[i]) * k;
        }
      }
      const n0 = this.nodes.get(w.nodes[0]);
      const n1 = this.nodes.get(w.nodes[1]);
      // a junction end holds (the push eases out to it); a joint (the same roadway continuing as another way) moves
      // with it and takes the continuing way's end along, so a lane beside the parkway keeps its gap over its whole
      // length and not only mid-way
      const fixed = (nd: NetNode | undefined, merge: boolean) =>
        !!nd &&
        !merge &&
        (nd.ends.length > 2 ||
          nd.stage >= 0 ||
          this.stageRunOn.has(nd.id) ||
          this.heldNodes.has(nd.id));
      const fixed0 = fixed(n0, w.merge0);
      const fixed1 = fixed(n1, w.merge1);
      const pts: number[] = [];
      for (let i = 0; i < n; i++) {
        const s = w.al.s[i];
        let f = 1;
        if (fixed0) f = Math.min(f, smoothstep(0, Math.min(30, L / 2), s));
        if (fixed1) f = Math.min(f, smoothstep(0, Math.min(30, L / 2), L - s));
        const o = held[i] * f;
        pts.push(x[i] + tz[i] * o, z[i] - tx[i] * o);
      }
      for (const [nd, i, atEnd] of [
        [n0, 0, false],
        [n1, n - 1, true],
      ] as const) {
        if (
          !nd ||
          fixed(nd, atEnd ? w.merge1 : w.merge0) ||
          nd.ends.length !== 2
        )
          continue;
        const dx = pts[i * 2] - x[i];
        const dz = pts[i * 2 + 1] - z[i];
        if (Math.hypot(dx, dz) < 0.05) continue;
        nd.x += dx;
        nd.z += dz;
        for (const e of nd.ends)
          if (e.way !== w) this.shiftEnd(e.way, e.atEnd, dx, dz);
      }
      const len0 = w.al.length;
      w.al = alignPolyline(pts);
      this.lineMoved(w);
      if (w.widths) w.widths.scale *= len0 / Math.max(1, w.al.length);
      const nn = w.al.n;
      w.y = new Float64Array(nn);
      w.a = new Float64Array(nn);
      w.c = new Float64Array(nn);
      w.st = new Uint8Array(nn);
      w.wall = [new Uint8Array(nn), new Uint8Array(nn)];
      w.wallTop = [new Float64Array(nn), new Float64Array(nn)];
      w.wallCarried = [new Uint8Array(nn), new Uint8Array(nn)];
      w.wallLane = [new Uint8Array(nn), new Uint8Array(nn)];
      w.wallFaced = [new Float32Array(nn), new Float32Array(nn)];
      moved = true;
    }
    return moved;
  }

  // --- junctions ------------------------------------------------------------------------------------------------------

  private armOf(node: NetNode, way: Way, atEnd: boolean): JunctionArm {
    const al = way.al;
    // direction away from the node: averaged over the first few metres (a bent end does not swing the arm)
    const k = atEnd ? al.n - 1 : 0;
    const k2 = atEnd ? Math.max(0, al.n - 4) : Math.min(al.n - 1, 3);
    let dx = al.x[k2] - al.x[k];
    let dz = al.z[k2] - al.z[k];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const sec = way.sec;
    const sideW = (els: Section['left']) =>
      els[0]?.kind === 'kerb'
        ? els
            .filter((e) => e.kind !== 'verge' && e.kind !== 'median')
            .reduce((a, e) => a + e.w, 0)
        : 0;
    const swWayL = sideW(sec.left);
    const swWayR = sideW(sec.right);
    const sweep = this.sweepingCorners.find(
      ([x, z]) => Math.hypot(node.x - x, node.z - z) < 3,
    );
    const r =
      sweep?.[2] ??
      way.tpl.cornerR ??
      (way.tpl.kerbH > 0
        ? way.tpl.rank >= 6
          ? 5.5
          : way.tpl.rank >= 4
            ? 4.5
            : 3.5
        : way.tpl.rank >= 7
          ? 9
          : 3);
    return {
      way,
      atEnd,
      node,
      ox: node.x,
      oz: node.z,
      dx,
      dz,
      hwL: atEnd ? sec.paveR : sec.paveL,
      hwR: atEnd ? sec.paveL : sec.paveR,
      swL: atEnd ? swWayR : swWayL,
      swR: atEnd ? swWayL : swWayR,
      radius: r,
      sweeping: !!sweep,
      maxCut: Math.min(45, al.length * (sweep ? 0.9 : 0.45)),
      cut: 0,
      end: (side: 1 | -1, c: number, extra: number): [number, number] => {
        // (square to the chord there, as the way's end row and the field have it: a sample's own tangent turned the
        // mouth against them on a bending street, a wedge of grass between, Myrtle Ave at the deck end)
        const { x, z, tx, tz } = cutAt(al, atEnd ? al.length - c : c, {
          x: 0,
          z: 0,
          tx: 0,
          tz: 0,
        });
        const t =
          (atEnd ? -1 : 1) *
          side *
          ((side > 0
            ? atEnd
              ? sec.paveR
              : sec.paveL
            : atEnd
              ? sec.paveL
              : sec.paveR) +
            extra);
        return [x + tz * t, z - tx * t];
      },
    };
  }

  /**
   * Re-aims each junction arm whose way bends away from its straight line within the cut (its point at the cut more
   * than ARM_BEND m off): the arm's direction becomes the chord to that point. True when any arm moved.
   */
  private aimArms(arms: JunctionArm[]): boolean {
    let moved = false;
    for (const a of arms) {
      const al = a.way.al;
      const s = a.atEnd ? al.length - a.cut : a.cut;
      const i = Math.min(al.n - 2, sampleAt(al, s));
      const f = Math.min(
        1,
        Math.max(0, (s - al.s[i]) / (al.s[i + 1] - al.s[i] || 1)),
      );
      const x = al.x[i] + (al.x[i + 1] - al.x[i]) * f;
      const z = al.z[i] + (al.z[i + 1] - al.z[i]) * f;
      const ex = a.ox + a.dx * a.cut;
      const ez = a.oz + a.dz * a.cut;
      if (Math.hypot(x - ex, z - ez) <= ARM_BEND) continue;
      const l = Math.hypot(x - a.ox, z - a.oz);
      if (l < 1) continue;
      const dx = (x - a.ox) / l;
      const dz = (z - a.oz) / l;
      // (aimed already: the chord is shorter than the bent way's length, that offset stays)
      if (dx * a.dx + dz * a.dz > 0.9995) continue;
      a.dx = dx;
      a.dz = dz;
      moved = true;
    }
    return moved;
  }

  private buildJunctions(): void {
    const stage = this.stage;
    const pr = { x: 0, z: 0, tx: 0, tz: 0 };
    const mouths: {
      node: NetNode;
      e: NetNode['ends'][number];
      host?: [JunctionArm, JunctionArm];
    }[] = [];
    for (const node of this.nodes.values()) {
      if (!node.ends.length) continue;
      if (node.stage >= 0) {
        // the arms that end at the stage road's edge (a T into it)
        const s = node.stage;
        const i = Math.min(stage.al.n - 1, Math.round(s / STEP));
        pr.tx = stage.al.tx[i];
        pr.tz = stage.al.tz[i];
        for (const e of node.ends) {
          if (e.atEnd ? e.way.merge1 : e.way.merge0) continue;
          // (the road carrying on from the stage's end: whole, up to the node)
          if (this.onwardAt(node, e) >= 0) continue;
          const arm = this.armOf(node, e.way, e.atEnd);
          const cos = Math.abs(arm.dx * pr.tx + arm.dz * pr.tz);
          const lf = arm.dx * pr.tz - arm.dz * pr.tx > 0;
          const side =
            (lf ? stage.sec.paveL : stage.sec.paveR) *
            scaleAt(stage, i, 0, lf ? 0 : 1);
          // (at grade, a side road meeting the stage aslant: its square end clear of the stage's paving at both
          // corners, not only on its line - the acute corner stood over the stage's edge; the mouth fills the gap)
          const skew = stage.tpl.atGrade
            ? Math.max(e.way.sec.paveL, e.way.sec.paveR) * cos
            : 0;
          const sin = Math.max(0.3, Math.sqrt(1 - cos * cos));
          const cut = Math.min(
            arm.maxCut,
            side / sin +
              Math.min(sin < SKEW_SIN ? SKEW_ACUTE : Infinity, skew / sin) +
              0.2,
          );
          if (e.atEnd) e.way.cut1 = cut;
          else e.way.cut0 = cut;
          if (this.sideMouths && this.leavesStage(node, e))
            mouths.push({ node, e });
        }
        continue;
      }
      if (node.ends.length === 1) {
        // (the road running on from the stage's end: joined to it, at its height)
        node.kind = this.stageRunOn.has(node.id) ? 'joint' : 'end';
        continue;
      }
      if (node.merge) {
        if (node.mergeThrough) {
          const [p, q] = node.mergeThrough.map((e) =>
            this.armOf(node, e.way, e.atEnd),
          );
          this.joinThrough(p, q);
        }
        node.kind = 'joint';
        continue;
      }
      // (the stage road's own end at a fork straight ahead, `stageRunOn` with two roads leaving: the stage is an arm of
      // the fork's junction too - its paving reaches the roads leaving it, no strip of bare land across the road; with
      // `stageRibbon` the two roads already meet it there)
      const runOn = this.stageRunOn.get(node.id);
      const stageArm =
        runOn !== undefined && node.ends.length > 1 && !this.stageRibbon
          ? [this.armOf(node, stage, runOn > 0)]
          : [];
      let arms = sortArms([
        ...node.ends.map((e) => this.armOf(node, e.way, e.atEnd)),
        ...stageArm,
      ]);
      // (a footpath joining roads takes no part in their paving: its tread runs up to the asphalt's edge, no asphalt
      // tongue climbs into the woods with it)
      const roads = arms.filter((q) => !q.way.tpl.footpath);
      let split = false;
      if (roads.length > 1 && roads.length < arms.length) {
        const half = Math.max(...roads.flatMap((q) => [q.hwL, q.hwR]));
        for (const q of arms) {
          if (roads.includes(q)) continue;
          const cut = Math.min(q.maxCut, half + 0.2);
          if (q.atEnd) q.way.cut1 = cut;
          else q.way.cut0 = cut;
        }
        arms = roads;
        split = true;
      }
      if (arms.length === 2) {
        const [a, b] = arms;
        const straight = a.dx * b.dx + a.dz * b.dz < -0.94;
        const same =
          Math.abs(a.hwL - b.hwR) < 0.6 &&
          Math.abs(a.hwR - b.hwL) < 0.6 &&
          a.swL === b.swR &&
          a.swR === b.swL;
        // the same street continues, or a ramp changes width / loses its sidewalk in a gentle bend: no polygon, the
        // wider surface simply runs on (a polygon there cut both arms back and left a gap)
        const gentle = a.dx * b.dx + a.dz * b.dz < -0.9;
        // a two-way street tunnel's portal: the road runs on into its bore (a little wider) - no junction patch at the
        // portal line with a seam across the road and the walls of both stopping short of it, the bank showing between
        // (Austin St 7 140 m); not yet the one-way ramps' (Woodhaven Blvd: their widths and lines step at the node)
        const portal =
          straight &&
          !a.way.oneway &&
          !b.way.oneway &&
          !!a.way.tags.tunnel !== !!b.way.tags.tunnel &&
          Math.abs(a.hwL - b.hwR) < PORTAL_WIDEN &&
          Math.abs(a.hwR - b.hwL) < PORTAL_WIDEN;
        if (
          (straight && same) ||
          portal ||
          (gentle && a.way.tpl.kerbH === 0 && b.way.tpl.kerbH === 0)
        ) {
          // (the road's two ways, split only by the footpath: one curve through the node, no wedge open at the bend)
          if (split && this.throughJunctions) this.joinThrough(a, b);
          node.kind = 'joint';
          continue;
        }
      }
      node.kind = 'junction';
      const through = this.throughJunctions
        ? this.throughPair(arms)
        : undefined;
      if (through) {
        // one road runs through: its two ways meet uncut, every other arm ends on its edge (a paved road in a mouth,
        // `stageMouth`; a footpath at the edge)
        node.through = [through[0].way, through[1].way];
        this.joinThrough(through[0], through[1]);
        through[0] = this.armOf(node, through[0].way, through[0].atEnd);
        through[1] = this.armOf(node, through[1].way, through[1].atEnd);
        const others = arms.filter(
          (q) => q.way !== through[0].way && q.way !== through[1].way,
        );
        arms = [...through, ...others];
        const [ta, tb] = through;
        // (the through road's direction at the node: from a's side to b's)
        const hx = tb.dx - ta.dx;
        const hz = tb.dz - ta.dz;
        const hl = Math.hypot(hx, hz) || 1;
        for (const a of arms) {
          let cut = 0;
          if (a !== ta && a !== tb) {
            const cos = Math.abs((a.dx * hx + a.dz * hz) / hl);
            const left = (a.dx * hz - a.dz * hx) / hl > 0;
            const side = Math.max(
              left ? ta.hwR : ta.hwL,
              left ? tb.hwL : tb.hwR,
            );
            cut = Math.min(
              a.maxCut,
              side / Math.max(0.3, Math.sqrt(1 - cos * cos)) + 0.2,
            );
            if (a.way.tpl.pave !== 'terrain')
              mouths.push({
                node,
                e: { way: a.way, atEnd: a.atEnd },
                host: through,
              });
          }
          a.cut = cut;
          if (a.atEnd) a.way.cut1 = cut;
          else a.way.cut0 = cut;
        }
        continue;
      }
      const cutAll = () => {
        junctionCuts(arms);
        for (const a of arms) {
          const own = this.sideWidths.get(a.way.id)?.cut;
          if (own) a.cut = Math.max(a.cut, own[a.atEnd ? 1 : 0]);
        }
      };
      cutAll();
      // (an arm that bends away within its cut - a loop ramp leaving the junction - aimed at its way's point at the
      // cut, the cuts again: the outline's arm end meets the way's own start, no grass between the two)
      for (let k = 0; k < 3 && this.aimArms(arms); k++) {
        arms = sortArms(arms);
        cutAll();
      }
      for (const a of arms) {
        if (a.atEnd) a.way.cut1 = a.cut;
        else a.way.cut0 = a.cut;
      }
      const j = this.makeJunction([node], arms);
      const { poly, corners } = junctionOutline(arms);
      this.finishJunction(j, poly, corners);
    }
    // Clusters: a way whose cuts eat it (divided roads crossing) merges the junctions at its two ends.
    const parent = new Map<NetNode, NetNode>();
    const find = (n: NetNode): NetNode => {
      let r = n;
      while (parent.get(r) && parent.get(r) !== r) r = parent.get(r)!;
      return r;
    };
    let merged = false;
    const buildMouths = () => {
      for (const { node, e, host } of mouths)
        this.stageMouth(node, e.way, e.atEnd, host);
    };
    for (const w of this.ways) {
      if (w.stage) continue;
      const a = this.nodes.get(w.nodes[0]);
      const b = this.nodes.get(w.nodes[1]);
      if (!a?.junction || !b?.junction || a === b) continue;
      if (w.cut0 + w.cut1 > w.al.length - 2) {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) {
          parent.set(ra, rb);
          parent.set(rb, rb);
          merged = true;
        }
      }
    }
    if (!merged) {
      buildMouths();
      return;
    }
    const groups = new Map<NetNode, NetNode[]>();
    for (const n of this.nodes.values()) {
      if (!n.junction || !parent.has(n)) continue;
      const r = find(n);
      const g = groups.get(r) ?? [];
      g.push(n);
      groups.set(r, g);
    }
    const dropped = new Set<Junction>();
    for (const members of groups.values()) {
      if (members.length < 2) continue;
      const set = new Set(members);
      for (const m of members) dropped.add(m.junction!);
      const arms: JunctionArm[] = [];
      for (const m of members)
        for (const e of m.ends) {
          const other = this.nodes.get(
            e.atEnd ? e.way.nodes[0] : e.way.nodes[1],
          );
          if (other && set.has(other)) {
            e.way.internal = true;
            continue;
          }
          const arm = this.armOf(m, e.way, e.atEnd);
          arm.cut = e.atEnd ? e.way.cut1 : e.way.cut0;
          arms.push(arm);
        }
      if (arms.length < 2) continue;
      // The union of the members' own polygons, the short ways between them and a lip into every arm.
      const parts: number[][] = members.map((m) => m.junction!.poly);
      for (const m of members)
        for (const e of m.ends)
          if (e.way.internal) parts.push(this.pavementOutline(e.way));
      for (const a of arms) {
        const lx = a.dz;
        const lz = -a.dx;
        const q = (c: number, l: number): [number, number] => [
          a.ox + a.dx * c + lx * l,
          a.oz + a.dz * c + lz * l,
        ];
        parts.push(
          [
            q(a.cut - 0.3, -a.hwR),
            q(a.cut + 0.5, -a.hwR),
            q(a.cut + 0.5, a.hwL),
            q(a.cut - 0.3, a.hwL),
          ].flat(),
        );
      }
      const j = this.makeJunction(members, arms);
      const poly = filletOutline(unionOutline(parts), arms);
      const { corners } = clusterOutline(arms, false, poly);
      for (const a of arms) {
        if (a.atEnd) a.way.cut1 = a.cut;
        else a.way.cut0 = a.cut;
      }
      this.finishJunction(j, poly, corners);
    }
    // renumber without the merged single-node junctions
    const keep = this.junctions.filter(
      (j) => !dropped.has(j) || j.nodes.length > 1,
    );
    this.junctions.length = 0;
    keep.forEach((j, i) => {
      j.index = i;
      this.junctions.push(j);
      for (const n of j.nodes) n.junction = j;
    });
    buildMouths();
  }

  /** Ways `a` and `b` are one road running through a T they share (`NetNode.through`). */
  sameRoad(a: Way, b: Way): boolean {
    for (const id of a.nodes) {
      const t = this.nodes.get(id)?.through;
      if (t && t.includes(a) && t.includes(b)) return true;
    }
    return false;
  }

  /**
   * The two ways of a through road (`throughPair`) made one line at their node: OSM's two polylines meet there at an
   * angle, and each way's end stands square to its own last segment - a wedge of grass on the outside of the bend, the
   * kerbs overlapping on the inside. Each way's curve now runs through the node towards the other's point
   * THROUGH_EASE m beyond it (its own points nearer than that dropped), and both ends take the one direction between
   * those two points: one curve through the node, their end rows on one line.
   */
  private joinThrough(a: JunctionArm, b: JunctionArm): void {
    const reach = Math.min(
      THROUGH_EASE,
      a.way.al.length * 0.4,
      b.way.al.length * 0.4,
    );
    const at = (q: JunctionArm): [number, number] => {
      const o = pointAt(q.way.al, q.atEnd ? q.way.al.length - reach : reach, {
        x: 0,
        z: 0,
        tx: 0,
        tz: 0,
      });
      return [o.x, o.z];
    };
    const pa = at(a);
    const pb = at(b);
    // the road's direction through the node, from a's side to b's
    let tx = pb[0] - pa[0];
    let tz = pb[1] - pa[1];
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    for (const [q, own, other, sg] of [
      [a, pa, pb, a.atEnd ? 1 : -1],
      [b, pb, pa, b.atEnd ? -1 : 1],
    ] as const) {
      const w = q.way;
      const al = w.al;
      const L = al.length;
      const k = q.atEnd ? al.n - 1 : 0;
      // its points from `reach` on, the point at `reach`, the node
      const far: number[] = [];
      for (let i = 0; i < al.n; i++) {
        const d = q.atEnd ? L - al.s[i] : al.s[i];
        if (d > reach + 0.5) far.push(al.x[i], al.z[i]);
      }
      const pts = q.atEnd
        ? [...far, own[0], own[1], al.x[k], al.z[k]]
        : [al.x[k], al.z[k], own[0], own[1], ...far];
      w.lead ??= [undefined, undefined];
      w.endDir ??= [undefined, undefined];
      w.lead[q.atEnd ? 1 : 0] = [other[0], other[1]];
      w.endDir[q.atEnd ? 1 : 0] = [tx * sg, tz * sg];
      this.realign(w, pts);
    }
  }

  /**
   * The two arms of a T that are one road running through it (`NetworkDef.throughJunctions`; `arms` ccw-sorted):
   * exactly three paved arms (footpaths aside), two of them in line (`THROUGH_COS`) with pavement edges that meet
   * (`THROUGH_WIDTH`), the third joining at an angle. Of two such pairs the one of the higher role wins (`props.ts`
   * `ROLE_ORDER`), then the same road carrying on (one OSM way, one name), then the straighter. None where an arm
   * merges, is a lane laid with the stage road (a channelised junction: the map's own islands), or at a crossing.
   */
  private throughPair(
    arms: JunctionArm[],
  ): [JunctionArm, JunctionArm] | undefined {
    const paved = arms.filter((a) => !a.way.tpl.footpath);
    if (paved.length !== 3) return undefined;
    // (on a survey plaza: its surveyed paving and islands stand there)
    const { x, z } = paved[0].node;
    if (this.plazas.some((p) => inPolygon(p.area, x, z))) return undefined;
    if (
      paved.some(
        (a) =>
          a.way.tpl.stageTarmac ||
          a.way.tpl.pave === 'terrain' ||
          a.way.tpl.pave === 'gravel' ||
          (a.atEnd ? a.way.merge1 : a.way.merge0),
      )
    )
      return undefined;
    // (each arm alone up to its next junction: two junctions close together stay one paved space)
    for (const a of paved) {
      if (a.way.al.length >= THROUGH_CLEAR) continue;
      const far = this.nodes.get(a.way.nodes[a.atEnd ? 0 : 1]);
      if (far && (far.stage >= 0 || far.ends.length > 2)) return undefined;
    }
    const role = (a: JunctionArm) =>
      ROLE_ORDER[roleOf(a.way.kind, a.way.stage, a.way.tpl.footpath)];
    // an arm's direction THROUGH_FAR m out (the chord from the node)
    const far = (a: JunctionArm): [number, number] => {
      const al = a.way.al;
      const n = Math.min(al.n - 1, Math.round(THROUGH_FAR / STEP));
      const i = a.atEnd ? al.n - 1 - n : n;
      const dx = al.x[i] - a.ox;
      const dz = al.z[i] - a.oz;
      const l = Math.hypot(dx, dz) || 1;
      return [dx / l, dz / l];
    };
    let best: [JunctionArm, JunctionArm] | undefined;
    let score = -Infinity;
    for (let i = 0; i < 3; i++)
      for (let k = i + 1; k < 3; k++) {
        const a = paved[i];
        const b = paved[k];
        const dot = a.dx * b.dx + a.dz * b.dz;
        if (dot > THROUGH_COS) continue;
        // (a loop meeting itself, a surveyed width: no one line to bend the two into)
        if (a.way === b.way || scaled(a.way) || scaled(b.way)) continue;
        // (... or one coming back to its own start: its far end is the third arm)
        const c = paved.find((q) => q !== a && q !== b)!;
        if (c.way === a.way || c.way === b.way) continue;
        // (a slip road: part of a channelised junction, its islands stand on one paved space)
        if (/_link$/.test(c.way.kind)) continue;
        if (
          Math.abs(a.hwL - b.hwR) > THROUGH_WIDTH ||
          Math.abs(a.hwR - b.hwL) > THROUGH_WIDTH
        )
          continue;
        const same =
          a.way.id.split('.')[0] === b.way.id.split('.')[0] ||
          (!!a.way.name && a.way.name === b.way.name);
        // (the third arm against the road's line through the node)
        const hx = b.dx - a.dx;
        const hz = b.dz - a.dz;
        if (
          Math.abs(c.dx * hx + c.dz * hz) / (Math.hypot(hx, hz) || 1) >
          THROUGH_SIDE_COS
        )
          continue;
        // (the same further out: still one line, the third arm still well off it and off each of its two legs)
        const fa = far(a);
        const fb = far(b);
        const fc = far(c);
        if (fa[0] * fb[0] + fa[1] * fb[1] > THROUGH_COS) continue;
        if (
          [fa, fb].some(
            (f) =>
              Math.abs(fc[0] * f[0] + fc[1] * f[1]) > THROUGH_SIDE_COS ||
              Math.abs(c.dx * f[0] + c.dz * f[1]) > THROUGH_SIDE_COS,
          )
        )
          continue;
        const sc = Math.min(role(a), role(b)) * 10 + (same ? 5 : 0) - dot * 3;
        if (sc > score) {
          score = sc;
          best = [a, b];
        }
      }
    return best;
  }

  /**
   * A side way's mouth on the stage road (`NetworkDef.sideMouths`): the way's paving from the stage edge up to its cut
   * and a rounded corner each side, as v1 lays it (world/junctions.ts `mouthFillets`: radius 1.4 x the way's width,
   * 4 - 8 m; each arc a quadratic curve from the stage edge `radius` back from the corner to the way's edge, bowing
   * into the corner). Its outline runs MOUTH_UNDER inside the stage edge, under the stage's own pavement.
   */
  private stageMouth(
    node: NetNode,
    w: Way,
    atEnd: boolean,
    /** The through road it opens onto (`throughJunctions`: its two arms at the node); default the stage road. */
    through?: [JunctionArm, JunctionArm],
  ): void {
    const arm = this.armOf(node, w, atEnd);
    const host = through
      ? this.pairLine(through, arm)
      : this.stageLine(node, arm);
    const { edge, onStage, paveAt, tx0, tz0 } = host;
    const width = arm.hwL + arm.hwR;
    const r =
      this.squareMouths.find(
        ([x, z]) => Math.hypot(node.x - x, node.z - z) < 3,
      )?.[2] ?? Math.min(8, Math.max(4, width * 1.4));
    // each side (+1 = the arm's left): where its edge leaves the stage edge (c along the arm), the corner there and
    // the stage station `r` back from it, away from the way
    const lx = arm.dz;
    const lz = -arm.dx;
    const sides = ([1, -1] as const).map((side) => {
      const e = side > 0 ? arm.hwL : -arm.hwR;
      let c = 0;
      for (; c < 40; c += 0.1) {
        const q = onStage(
          arm.ox + arm.dx * c + lx * e,
          arm.oz + arm.dz * c + lz * e,
        );
        if (q.lat >= paveAt(q.s)) break;
      }
      const cx = arm.ox + arm.dx * c + lx * e;
      const cz = arm.oz + arm.dz * c + lz * e;
      const sC = onStage(cx, cz).s;
      const away = Math.sign(side * (lx * tx0 + lz * tz0)) || 1;
      return { side, c, cx, cz, sA: sC + away * r };
    });
    const reach = host.gap?.(sides[0].sA, sides[1].sA);
    // the way's own surface starts where the nearer corner's arc ends (`r` up its edge from where it leaves the stage
    // edge); the other corner's arc ends `r` up its own edge, over the way's start (a skewed mouth: no long wedge)
    // (unless the far corner's arc ends well past it: then the outline ran back down the way's edge from that arc's end to
    // the cut, a sliver along the stage edge with bare ground between it and the paving, Vodno 449 m - the mouth then
    // runs on to the far arc's end)
    const c0 = Math.min(...sides.map((q) => q.c));
    const c1 = Math.max(...sides.map((q) => q.c));
    const len = Math.min(
      w.al.length - 0.5,
      (c1 - c0 > MOUTH_SKEW ? c1 : c0) + r,
    );
    if (len < 1) return;
    if (atEnd) w.cut1 = len;
    else w.cut0 = len;
    arm.cut = len;
    // a corner's arc from the stage edge up to the way's edge
    const arc = (q: (typeof sides)[number]): number[] => {
      const [ax, az] = edge(q.sA, 0);
      const [bx, bz] = arm.end!(
        q.side,
        Math.min(w.al.length - 0.5, Math.max(len, q.c + r)),
        0,
      );
      // (onto a through road that curves: the arc leaves along that road's own edge there - its control point where
      // the edge's tangent at the arc's start meets the way's edge line - so the sidewalk turning the corner lands
      // square on the through road's; the corner point itself pointed it off the kerb line, a jog in the sidewalk)
      let [kx, kz] = [q.cx, q.cz];
      if (through) {
        const [e0x, e0z] = edge(q.sA - 0.5, 0);
        const [e1x, e1z] = edge(q.sA + 0.5, 0);
        const hx = e1x - e0x;
        const hz = e1z - e0z;
        const wx = bx - q.cx;
        const wz = bz - q.cz;
        const den = hx * wz - hz * wx;
        if (Math.abs(den) > 0.2 * Math.hypot(hx, hz) * Math.hypot(wx, wz)) {
          const t = ((q.cx - ax) * wz - (q.cz - az) * wx) / den;
          const ix = ax + hx * t;
          const iz = az + hz * t;
          if (Math.hypot(ix - q.cx, iz - q.cz) < r * 0.5) [kx, kz] = [ix, iz];
        }
      }
      const out: number[] = [];
      for (let k = 0; k <= MOUTH_ARC; k++) {
        const t = k / MOUTH_ARC;
        const u = 1 - t;
        out.push(
          u * u * ax + 2 * t * u * kx + t * t * bx,
          u * u * az + 2 * t * u * kz + t * t * bz,
        );
      }
      return out;
    };
    // the outline: along the stage edge (under it) from one corner's start to the other's, that arc up to the way's
    // edge (back down it to the cut), across the way, the first arc back down
    const [p, q] = sides;
    const poly: number[] = [];
    const n = Math.max(2, Math.ceil(Math.abs(q.sA - p.sA)));
    for (let k = 0; k <= n; k++)
      poly.push(...edge(p.sA + ((q.sA - p.sA) * k) / n, MOUTH_UNDER));
    const arcQ = arc(q);
    const arcP = arc(p);
    poly.push(...arcQ);
    if (q.c + r > len + 0.05) poly.push(...arm.end!(q.side, len, 0));
    if (p.c + r > len + 0.05) poly.push(...arm.end!(p.side, len, 0));
    for (let k = arcP.length - 2; k >= 0; k -= 2)
      poly.push(arcP[k], arcP[k + 1]);
    // a kerbed way's sidewalk turns round each corner onto the stage edge: its kerb on the arc, its back the arc moved
    // out by the sidewalk's width (away from the paving)
    const corners: CornerGeo[] = [];
    if (w.tpl.kerbH > 0)
      for (const [sd, pts] of [
        [p, arcP],
        [q, arcQ],
      ] as const) {
        const sw = sd.side > 0 ? arm.swL : arm.swR;
        if (sw <= 0) continue;
        const m = pts.length / 2;
        const back: number[] = [];
        const normal = (k: number): [number, number] => {
          const a = Math.max(0, k - 1);
          const b = Math.min(m - 1, k + 1);
          const tx = pts[b * 2] - pts[a * 2];
          const tz = pts[b * 2 + 1] - pts[a * 2 + 1];
          const tl = Math.hypot(tx, tz) || 1;
          return [tz / tl, -tx / tl];
        };
        // (out = away from the mouth's paving: the one side of the arc all along it, read at its middle against the
        // outline itself - the corner point lies along the arc at its ends, and on the paved side of it at a mouth
        // whose arcs flare the opening: the sidewalk lay in the road there, a band's width off the ones it joins)
        const mid = m >> 1;
        const [mx, mz] = normal(mid);
        const sg = inPolygon(
          poly,
          pts[mid * 2] + mx * 0.3,
          pts[mid * 2 + 1] + mz * 0.3,
        )
          ? -1
          : 1;
        // (onto the stage road, which has no sidewalk to meet: the band starts as wide as the edge strip along it and
        // widens over the arc's first stretch - its full width ended square on the verge, a hole of bare land beside the
        // edge strip's end, Vodno 117 m)
        for (let k = 0; k < m; k++) {
          const [nx, nz] = normal(k);
          const bw = through
            ? sw
            : Math.min(
                sw,
                MOUTH_WALK_START +
                  ((sw - MOUTH_WALK_START) * k) / MOUTH_WALK_TAPER,
              );
          back.push(pts[k * 2] + nx * sg * bw, pts[k * 2 + 1] + nz * sg * bw);
        }
        // (a street narrower than its surveyed roadbed: a corner standing mostly on that roadbed is no sidewalk, the
        // survey's own runs behind it - Markwood Rd, the ramp's island at Union Tpke)
        if (through) {
          let on = 0;
          for (let k = 0; k < m; k++)
            if (
              this.onRoadbed(
                (pts[k * 2] + back[k * 2]) / 2,
                (pts[k * 2 + 1] + back[k * 2 + 1]) / 2,
              )
            )
              on++;
          if (on > m / 2) continue;
        }
        const outline = [...pts];
        for (let k = m - 1; k >= 0; k--)
          outline.push(back[k * 2], back[k * 2 + 1]);
        corners.push({ poly: outline, kerbN: m, a: 0, b: 0 });
      }
    const j = this.makeJunction([node], [arm]);
    j.mouth = {
      way: w,
      atEnd,
      cL: sides[0].c,
      cR: sides[1].c,
      cut: len,
      host: through && [through[0].way, through[1].way],
      hostArms:
        through &&
        reach &&
        through.map((t, k) => ({
          ...this.armOf(node, t.way, t.atEnd),
          cut: Math.min(t.way.al.length, reach[k] + HOST_CROSSING),
        })),
    };
    if (through) for (const t of through) this.mouthHosts.add(t.way);
    this.finishJunction(j, poly, corners);
  }

  /** (x, z) on the surveyed roadbed of the city's street space (`NetworkDef.streetSpace`). */
  private onRoadbed(x: number, z: number): boolean {
    return this.under.some(
      (u) =>
        u.kind === 'road' &&
        x >= u.minX &&
        x <= u.maxX &&
        z >= u.minZ &&
        z <= u.maxZ &&
        inPolygon(u.area, x, z) &&
        !u.holes.some((h) => inPolygon(h, x, z)),
    );
  }

  /**
   * The stage road's edge near `node` on the side `arm` leaves it, for the arm's mouth (`stageMouth`): the edge point
   * at a station (`inset` m inside it), a point's station and signed offset from the line, the pavement half width on
   * that side, and the line's direction at the node.
   */
  private stageLine(node: NetNode, arm: JunctionArm): MouthLine {
    const st = this.stage;
    const al = st.al;
    const i0 = Math.min(al.n - 1, Math.round(node.stage / STEP));
    const left = arm.dx * al.tz[i0] - arm.dz * al.tx[i0] > 0;
    const sg = left ? 1 : -1;
    // the stage edge on the way's side at station s, `inset` m inside it
    const edge = (s: number, inset: number): [number, number] => {
      const ss = Math.min(al.length, Math.max(0, s));
      const i = Math.min(al.n - 2, sampleAt(al, ss));
      const f = Math.min(
        1,
        Math.max(0, (ss - al.s[i]) / (al.s[i + 1] - al.s[i] || 1)),
      );
      const x = al.x[i] + (al.x[i + 1] - al.x[i]) * f;
      const z = al.z[i] + (al.z[i + 1] - al.z[i]) * f;
      const pave =
        (left ? st.sec.paveL : st.sec.paveR) * scaleAt(st, i, f, left ? 0 : 1) -
        inset;
      return [x + al.tz[i] * pave * sg, z - al.tx[i] * pave * sg];
    };
    // station and signed offset of a point from the stage line (the samples near the node)
    const lo = Math.max(0, i0 - 40);
    const hi = Math.min(al.n - 1, i0 + 40);
    const onStage = (x: number, z: number): { s: number; lat: number } => {
      let best = Infinity;
      let bi = i0;
      for (let i = lo; i <= hi; i++) {
        const d = (al.x[i] - x) ** 2 + (al.z[i] - z) ** 2;
        if (d < best) {
          best = d;
          bi = i;
        }
      }
      const ux = x - al.x[bi];
      const uz = z - al.z[bi];
      return {
        s: al.s[bi] + ux * al.tx[bi] + uz * al.tz[bi],
        lat: (ux * al.tz[bi] - uz * al.tx[bi]) * sg,
      };
    };
    const paveAt = (s: number) => {
      const i = Math.min(al.n - 2, sampleAt(al, Math.max(0, s)));
      return (
        (left ? st.sec.paveL : st.sec.paveR) * scaleAt(st, i, 0, left ? 0 : 1)
      );
    };
    return { edge, onStage, paveAt, tx0: al.tx[i0], tz0: al.tz[i0] };
  }

  /**
   * A through road's edge near its node on the side `arm` leaves it (`throughJunctions`), as `stageLine` gives the
   * stage road's: one line through the node from the pair's first way (HOST_REACH m of it, towards the node) onto its
   * second (away from it), stations from the node, each sample with its pavement half width on the arm's side.
   */
  private pairLine(
    pair: [JunctionArm, JunctionArm],
    arm: JunctionArm,
  ): MouthLine {
    const xs: number[] = [];
    const zs: number[] = [];
    const txs: number[] = [];
    const tzs: number[] = [];
    const ss: number[] = [];
    const pl: number[] = [];
    const pr: number[] = [];
    pair.forEach((a, k) => {
      const al = a.way.al;
      const L = al.length;
      // (k = 0: from HOST_REACH out, towards the node; k = 1: from the node out; the node's own sample once)
      const idx: number[] = [];
      for (let i = 0; i < al.n; i++) {
        const d = a.atEnd ? L - al.s[i] : al.s[i];
        if (d <= HOST_REACH && (k === 0 || d > 1e-6)) idx.push(i);
      }
      // (in the order of the line: ascending distance from the node on the second way, descending on the first)
      const out = a.atEnd ? [...idx].reverse() : idx;
      if (k === 0) out.reverse();
      // the way runs with the line where it ends at the node on the first way / starts there on the second
      const fwd = k === 0 ? a.atEnd : !a.atEnd;
      for (const i of out) {
        const d = a.atEnd ? L - al.s[i] : al.s[i];
        xs.push(al.x[i]);
        zs.push(al.z[i]);
        txs.push(fwd ? al.tx[i] : -al.tx[i]);
        tzs.push(fwd ? al.tz[i] : -al.tz[i]);
        ss.push(k === 0 ? -d : d);
        pl.push(
          (fwd ? a.way.sec.paveL : a.way.sec.paveR) *
            scaleAt(a.way, i, 0, fwd ? 0 : 1),
        );
        pr.push(
          (fwd ? a.way.sec.paveR : a.way.sec.paveL) *
            scaleAt(a.way, i, 0, fwd ? 1 : 0),
        );
      }
    });
    const n = xs.length;
    let i0 = 0;
    for (let i = 1; i < n; i++) if (Math.abs(ss[i]) < Math.abs(ss[i0])) i0 = i;
    const left = arm.dx * tzs[i0] - arm.dz * txs[i0] > 0;
    const sg = left ? 1 : -1;
    const pv = left ? pl : pr;
    const seg = (s: number): [number, number] => {
      let i = 0;
      while (i < n - 2 && ss[i + 1] < s) i++;
      const f = Math.min(
        1,
        Math.max(0, (s - ss[i]) / (ss[i + 1] - ss[i] || 1)),
      );
      return [i, f];
    };
    const edge = (s: number, inset: number): [number, number] => {
      const [i, f] = seg(Math.min(ss[n - 1], Math.max(ss[0], s)));
      const x = xs[i] + (xs[i + 1] - xs[i]) * f;
      const z = zs[i] + (zs[i + 1] - zs[i]) * f;
      const pave = pv[i] + (pv[i + 1] - pv[i]) * f - inset;
      return [x + tzs[i] * pave * sg, z - txs[i] * pave * sg];
    };
    const onStage = (x: number, z: number): { s: number; lat: number } => {
      let best = Infinity;
      let bi = i0;
      for (let i = 0; i < n; i++) {
        const d = (xs[i] - x) ** 2 + (zs[i] - z) ** 2;
        if (d < best) {
          best = d;
          bi = i;
        }
      }
      const ux = x - xs[bi];
      const uz = z - zs[bi];
      return {
        s: ss[bi] + ux * txs[bi] + uz * tzs[bi],
        lat: (ux * tzs[bi] - uz * txs[bi]) * sg,
      };
    };
    const paveAt = (s: number) => {
      const [i, f] = seg(Math.min(ss[n - 1], Math.max(ss[0], s)));
      return pv[i] + (pv[i + 1] - pv[i]) * f;
    };
    const gap = (s0: number, s1: number): [number, number] => {
      const lo = Math.min(s0, s1);
      const hi = Math.max(s0, s1);
      const reach: [number, number] = [Math.max(0, -lo), Math.max(0, hi)];
      pair.forEach((a, k) => {
        // (the line's stations on this way: before the node on the first, after it on the second)
        const d0 = k === 0 ? Math.max(0, -hi) : Math.max(0, lo);
        const d1 = k === 0 ? -lo : hi;
        const L = a.way.al.length;
        if (d1 <= d0 + 0.05) return;
        const fwd = k === 0 ? a.atEnd : !a.atEnd;
        const e0 = Math.min(L, d0);
        const e1 = Math.min(L, d1);
        const open = {
          from: a.atEnd ? L - e1 : e0,
          to: a.atEnd ? L - e0 : e1,
          left: fwd ? left : !left,
        };
        (a.way.mouthGaps ??= []).push(open);
        // (its own copy: a channel's stretch beside it runs on into `mouthGaps`' entry)
        (a.way.roadMouths ??= []).push({ ...open });
      });
      return reach;
    };
    return { edge, onStage, paveAt, tx0: txs[i0], tz0: tzs[i0], gap };
  }

  /** A way's pavement as a closed outline (left edge out, right edge back). */
  private pavementOutline(w: Way): number[] {
    const { n, x, z, tx, tz } = w.al;
    const left: number[] = [];
    const right: number[] = [];
    for (let i = 0; i < n; i++) {
      const l = w.sec.paveL * scaleAt(w, i, 0, 0);
      const r = w.sec.paveR * scaleAt(w, i, 0, 1);
      left.push(x[i] + tz[i] * l, z[i] - tx[i] * l);
      right.push(x[i] - tz[i] * r, z[i] + tx[i] * r);
    }
    const out = [...left];
    for (let i = n - 1; i >= 0; i--) out.push(right[i * 2], right[i * 2 + 1]);
    return out;
  }

  /** Side roads ending on the stage road's edge (a T): their mouths open onto it (`mouths.ts`). */
  readonly stageMouths: StageMouth[] = [];

  /**
   * A side road's end on the stage road (its mouth) lands on the stage road's surface: from its cut to the node it lies on
   * the stage road's own surface, and over MOUTH_LANDING m back from the cut it eases from there onto its own profile
   * (which was pinned to the stage road's centre line at the node: on a steep side road it met the stage road's edge
   * well below it, a step in the ground).
   */
  private mouthLandings(): void {
    const stage = this.stage;
    const pr: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
    const near = (x: number, z: number, st: number) => {
      let best = Infinity;
      const p: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
      const c = Math.min(stage.al.n - 2, sampleAt(stage.al, st));
      for (
        let i = Math.max(0, c - 60);
        i < Math.min(stage.al.n - 1, c + 60);
        i++
      ) {
        projectOnSegment(stage.al, i, x, z, p);
        if (p.d < best) {
          best = p.d;
          Object.assign(pr, p);
        }
      }
      return pr;
    };
    for (const m of this.stageMouths) {
      const w = m.way;
      const al = w.al;
      const L = al.length;
      const cut = m.atEnd ? w.cut1 : w.cut0;
      const node = this.nodes.get(w.nodes[m.atEnd ? 1 : 0]);
      if (!node) continue;
      // the stage road's surface under a point (within its pavement)
      const stageY = (x: number, z: number) => {
        const p = near(x, z, node.stage);
        const half =
          (p.t >= 0 ? stage.sec.paveL : stage.sec.paveR) *
          scaleAt(stage, p.i, p.f);
        return this.surfaceAt(
          stage,
          p.i,
          p.f,
          Math.max(-half, Math.min(half, p.t)),
        );
      };
      const fromEnd = (k: number) => (m.atEnd ? L - al.s[k] : al.s[k]);
      // the stage road's edge height where this road's centre line meets it, and the step to its own profile there
      const c = cutAt(al, m.atEnd ? L - cut : cut, {
        x: 0,
        z: 0,
        tx: 0,
        tz: 0,
      });
      const hE = stageY(c.x, c.z);
      const own = valueAt(al, w.y, m.atEnd ? L - cut : cut);
      const step = hE - own;
      const land = Math.min(
        MOUTH_LANDING_MAX,
        Math.max(MOUTH_LANDING, Math.abs(step) / MOUTH_LANDING_GRADE),
      );
      for (let k = 0; k < al.n; k++) {
        const d = fromEnd(k) - cut;
        if (d > land) continue;
        if (d <= 0) w.y[k] = stageY(al.x[k], al.z[k]);
        else w.y[k] += step * (1 - smoothstep(0, land, d));
      }
    }
  }

  /**
   * Ways of the stage road's template running straight on from its start or end (`stageRunOn`), and the road carrying
   * on past a junction at its very end (`onwardAt`): `Way.stageLook`.
   */
  private markStageLook(): void {
    for (const w of this.ways)
      if (
        !w.stage &&
        w.tpl.id === this.stage.tpl.id &&
        w.nodes.some((id) => this.stageRunOn.has(id))
      )
        w.stageLook = true;
    for (const node of this.nodes.values())
      for (const e of node.ends)
        if (this.onwardAt(node, e) >= 0) e.way.stageLook = true;
    // (a country road's run-on goes on through a T in the same asphalt: no change of shade at the junction)
    if (this.stage.tpl.atGrade)
      for (const node of this.nodes.values())
        if (node.through?.some((w) => w.stageLook))
          for (const w of node.through) w.stageLook = true;
  }

  private buildMouths(): void {
    for (const node of this.nodes.values()) {
      if (node.stage < 0 || node.kind !== 'stage') continue;
      for (const e of node.ends) {
        if (e.atEnd ? e.way.merge1 : e.way.merge0) continue;
        if (this.onwardAt(node, e) >= 0) continue;
        // (`sideMouths`: a way leaving the stage road at an angle has its own paved mouth, `Network.stageMouth`)
        if (this.sideMouths && this.leavesStage(node, e)) continue;
        // (an unpaved side road opens in gravel; an asphalt one only onto an at-grade country road (`atGrade`), its
        // asphalt curving onto the stage road's edge - elsewhere it meets the stage road as a plain paved T)
        const paved = !UNPAVED_MOUTH.has(e.way.tpl.pave);
        if (paved && !this.stage.tpl.atGrade) continue;
        // (nor a track where a paved side road leaves the stage road at the same node: it joins that road, its gravel
        // would spread over the road's own mouth)
        if (
          !paved &&
          node.ends.some(
            (o) =>
              o.way !== e.way &&
              !o.way.stage &&
              !o.way.internal &&
              !o.way.tpl.footpath &&
              !UNPAVED_MOUTH.has(o.way.tpl.pave),
          )
        )
          continue;
        // (each corner's radius as measured for this mouth, `NetworkDef.mouthCorners`)
        const m0 = stageMouth(e.way, e.atEnd, this.stage, node.stage);
        if (!m0) continue;
        const side = m0.side > 0 ? 'L' : 'R';
        const given = this.mouthCorners
          .filter(
            (c) =>
              c.side === side &&
              Math.abs(c.at - node.stage) < MOUTH_MATCH &&
              (!c.edge || c.edge === e.way.id),
          )
          .sort(
            (a, b) => Math.abs(a.at - node.stage) - Math.abs(b.at - node.stage),
          )[0];
        const reaches =
          given?.reach ??
          (paved
            ? ([PAVED_MOUTH_REACH, PAVED_MOUTH_REACH] as const)
            : undefined);
        const m = reaches
          ? stageMouth(e.way, e.atEnd, this.stage, node.stage, reaches)
          : m0;
        if (m)
          this.stageMouths.push(
            paved
              ? {
                  ...m,
                  paved,
                  bank: given?.bank,
                  start: e.atEnd ? e.way.cut1 : e.way.cut0,
                }
              : m,
          );
      }
    }
  }

  private makeJunction(nodes: NetNode[], arms: JunctionArm[]): Junction {
    const j: Junction = {
      index: this.junctions.length,
      nodes,
      arms,
      poly: [],
      corners: [],
      minX: 0,
      minZ: 0,
      maxX: 0,
      maxZ: 0,
      surface: 'asphalt_city',
      rank: 0,
    };
    let best = -1;
    for (const a of arms)
      if (a.way.tpl.rank > best) {
        best = a.way.tpl.rank;
        j.surface = a.way.tpl.surface;
      }
    j.rank = best;
    for (const n of nodes) n.junction = j;
    this.junctions.push(j);
    return j;
  }

  private finishJunction(
    j: Junction,
    poly: number[],
    corners: CornerGeo[],
  ): void {
    j.poly = poly;
    // (on kept land its roads' tracks run through it, `junction-tracks.ts`: its outline is those roads')
    if (this.stageKept && !j.mouth)
      j.poly =
        roadOutline(
          j.arms,
          this.ways
            .filter(
              (w) =>
                w.internal &&
                w.nodes.every((id) => j.nodes.some((n) => n.id === id)),
            )
            .map((w) => this.pavementOutline(w)),
        ) ?? poly;
    const kerb = Math.max(...j.arms.map((a) => a.way.tpl.kerbH));
    j.corners = corners.map((c) => ({ ...c, rise: kerb }));
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    const grow = (p: number[]) => {
      for (let k = 0; k < p.length; k += 2) {
        minX = Math.min(minX, p[k]);
        maxX = Math.max(maxX, p[k]);
        minZ = Math.min(minZ, p[k + 1]);
        maxZ = Math.max(maxZ, p[k + 1]);
      }
    };
    grow(poly);
    for (const c of corners) grow(c.poly);
    Object.assign(j, { minX, minZ, maxX, maxZ });
  }

  // --- structures -------------------------------------------------------------------------------------------------------

  /** Per-sample arc length of every original polyline vertex (chord lengths scaled to the curve length). */
  private vertexS(w: Way): number[] {
    const e = (w as Way & { edge?: EdgeData }).edge;
    if (!e) return [];
    const out = [0];
    let acc = 0;
    for (let k = 2; k + 1 < e.pts.length; k += 2) {
      acc += Math.hypot(e.pts[k] - e.pts[k - 2], e.pts[k + 1] - e.pts[k - 1]);
      out.push(acc);
    }
    const f = w.al.length / (acc || 1);
    return out.map((v) => v * f);
  }

  private markRange(w: Way, from: number, to: number, kind: number): void {
    // (a range ending on a vertex holds the sample there: the vertex and sample stations are summed differently, a last
    // bit apart, and which way that bit falls differs between engines)
    const a = Math.max(0, from) - RANGE_EPS;
    const b = Math.min(w.al.length, to) + RANGE_EPS;
    for (let i = 0; i < w.al.n; i++) {
      const s = w.al.s[i];
      if (s >= a && s <= b) w.st[i] = kind;
    }
  }

  /**
   * The stage road's other carriageway (a motorway / trunk way alongside it, either direction, within CORRIDOR m) is
   * one corridor with it: it takes the stage road's land profile and its over / under at the same station (Civil 3D's
   * offset profile), so the two carriageways never drift apart in height.
   */
  private corridor(): void {
    const stage = this.stage;
    const near = new Map<number, Projection>();
    for (const w of this.ways) {
      if (w.stage || !/^(motorway|trunk)$/.test(w.kind)) continue;
      const n = w.al.n;
      const corr = new Float64Array(n).fill(NaN);
      const cand = new Float64Array(n).fill(NaN);
      const dz = new Float64Array(n);
      let any = false;
      for (let i = 0; i < n; i++) {
        this.nearLines(w.al.x[i], w.al.z[i], CORRIDOR, near, (q) => !q.stage);
        const p = near.get(0);
        if (!p) continue;
        // (the run-out past the route's end is no corridor: the carriageways there keep their own heights)
        if (p.i >= this.runoutFrom || p.s < this.corridorFrom) continue;
        const j = Math.min(stage.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
        const dot = w.al.tx[i] * stage.al.tx[j] + w.al.tz[i] * stage.al.tz[j];
        if (Math.abs(dot) < 0.85) continue;
        cand[i] = p.s;
        // the land under both: a carriageway on another level (a ramp above the main line) is no corridor member
        const sx = stage.al.x[p.i] + (stage.al.x[j] - stage.al.x[p.i]) * p.f;
        const sz = stage.al.z[p.i] + (stage.al.z[j] - stage.al.z[p.i]) * p.f;
        dz[i] = this.natural(w.al.x[i], w.al.z[i]) - this.natural(sx, sz);
        if (Math.abs(dz[i]) <= CORRIDOR_LEVEL) {
          corr[i] = p.s;
          any = true;
        }
      }
      if (!any) continue;
      // a short gap (the bare-earth DEM's hole under a bridge, a street crossing) stays in the corridor
      const maxGap = Math.round(CORRIDOR_GAP / STEP);
      for (let i = 0; i < n;) {
        if (!Number.isNaN(corr[i]) || Number.isNaN(cand[i])) {
          i++;
          continue;
        }
        let j = i;
        while (j < n && Number.isNaN(corr[j]) && !Number.isNaN(cand[j])) j++;
        const closed =
          i > 0 &&
          !Number.isNaN(corr[i - 1]) &&
          j < n &&
          !Number.isNaN(corr[j]);
        if (closed && j - i <= maxGap)
          for (let k = i; k < j; k++) corr[k] = cand[k];
        i = j;
      }
      w.corr = corr;
    }
  }

  /**
   * Tunnelled roadways side by side (the parkway's carriageways and the lanes beside them under one street) share one
   * slab: every member's slab top is the highest of the members' at that spot, so the street on top is one plane.
   */
  private unifySlabs(): void {
    const tun = this.ways.filter((w) => w.slab && w.st.includes(ST_TUNNEL));
    const near = new Map<number, Projection>();
    for (let pass = 0; pass < 2; pass++)
      for (const w of tun) {
        for (let i = 0; i < w.al.n; i++) {
          if (w.st[i] !== ST_TUNNEL) continue;
          this.nearLines(
            w.al.x[i],
            w.al.z[i],
            TRENCH_REACH,
            near,
            (q) => q === w || !q.slab,
          );
          for (const [qi, p] of near) {
            const q = this.ways[qi];
            const k = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
            if (q.st[k] !== ST_TUNNEL) continue;
            if (
              Math.abs(w.al.tx[i] * q.al.tx[k] + w.al.tz[i] * q.al.tz[k]) < 0.85
            )
              continue;
            w.slab![i] = Math.max(w.slab![i], q.slab![k]);
          }
        }
      }
  }

  /**
   * Survey plazas: the streets end on the rim (their ends inside are cut back to a sample past it, a street wholly
   * inside is left out), the junctions inside are the plaza's. The roads in the trench below stay: the stage, every way with a tunnel stretch
   * and the ways joining one (the lanes into the bores).
   */
  private trimToPlazas(): void {
    if (!this.plazas.length) return;
    const trench = this.trench;
    for (const w of this.ways)
      if (w.stage || w.st.includes(ST_TUNNEL)) trench.add(w);
    for (const w of this.ways)
      if (!trench.has(w) && [...trench].some((q) => this.sharesNode(w, q)))
        trench.add(w);
    const inside = (pl: Plaza, x: number, z: number) =>
      x >= pl.minX &&
      x <= pl.maxX &&
      z >= pl.minZ &&
      z <= pl.maxZ &&
      inPolygon(pl.area, x, z);
    // how many samples from its end a road of the trench set runs on the plaza's own paving: on the ground at the
    // plaza's surveyed level (the lanes that dive into the bores a block further on, Austin St); 0 for a short stretch
    const onTop = (pl: Plaza, w: Way, atEnd: boolean) => {
      if (!pl.level) return 0;
      const { n, x, z, s } = w.al;
      const at = (k: number) => (atEnd ? n - 1 - k : k);
      let k = 0;
      while (k < n) {
        const i = at(k);
        if (!inside(pl, x[i], z[i]) || w.st[i] !== ST_GROUND) break;
        const y = this.surfaceAt(w, i, 0, 0);
        if (Math.abs(y - pl.level(x[i], z[i])) > PLAZA_TOP_OFF) break;
        k++;
      }
      return k === n || (k > 0 && Math.abs(s[at(k)] - s[at(0)]) > PLAZA_TOP_RUN)
        ? k
        : 0;
    };
    for (const pl of this.plazas) {
      for (const w of this.ways) {
        if (w.internal || w.stage) continue;
        const { n, x, z, s } = w.al;
        const L = w.al.length;
        // (a road of the trench set: only an end of it that lies at the plaza's level)
        const deep = trench.has(w);
        const top0 = deep ? onTop(pl, w, false) : n;
        const top1 = deep ? onTop(pl, w, true) : n;
        const inAt = (i: number) =>
          (i < top0 || i >= n - top1) && inside(pl, x[i], z[i]);
        if (!inAt(0) && !inAt(n - 1)) continue;
        w.plazaCut ??= [w.cut0, w.cut1];
        if (pl.lines.length && w.tpl.sidewalkW <= 0) w.plazaLined = true;
        if (inAt(0) && inAt(n - 1)) {
          w.cut0 = L;
          w.cut1 = 0;
          continue;
        }
        let i = inAt(0) ? 0 : n - 1;
        const step = inAt(0) ? 1 : -1;
        while (inAt(i)) i += step;
        // (the street runs a sample onto the plaza: no strip of land between its end and an edge it meets aslant)
        i -= step;
        const cut = step > 0 ? s[i] : L - s[i];
        if (step > 0) w.cut0 = Math.max(w.cut0, cut);
        else w.cut1 = Math.max(w.cut1, cut);
        // its pavement's height across the rim
        for (const t of [-w.sec.paveR, 0, w.sec.paveL]) {
          const lw = worldT(w, i, 0, t);
          pl.rim.push({
            x: x[i] + w.al.tz[i] * lw,
            z: z[i] - w.al.tx[i] * lw,
            y: this.surfaceAt(w, i, 0, t),
          });
        }
      }
      for (const j of this.junctions)
        if (
          inside(pl, (j.minX + j.maxX) / 2, (j.minZ + j.maxZ) / 2) &&
          !j.arms.some((a) => trench.has(a.way) && !onTop(pl, a.way, a.atEnd))
        ) {
          j.plaza = true;
          // (the city's own signals there: a lane's or a ramp's junction on the street's level)
          j.plazaSignals =
            pl.lines.length > 0 || j.arms.some((a) => trench.has(a.way));
        }
      // the roof slab of a bore under the plaza carries the plaza at its surveyed level (v1 plazas.ts: the slab top
      // follows the street on top), down to its own clearance line - not the land's line from portal to portal
      const level = pl.level;
      if (!level) continue;
      let lowered = false;
      for (const w of this.ways) {
        if (!w.slab) continue;
        for (let i = 0; i < w.al.n; i++) {
          if (w.st[i] !== ST_TUNNEL || !inside(pl, w.al.x[i], w.al.z[i]))
            continue;
          const floor = Math.max(
            this.surfaceAt(w, i, 0, -w.sec.paveR),
            this.surfaceAt(w, i, 0, 0),
            this.surfaceAt(w, i, 0, w.sec.paveL),
          );
          const y = Math.max(
            floor + w.tpl.clearance + 0.4 + SLAB,
            level(w.al.x[i], w.al.z[i]),
          );
          if (y < w.slab[i]) {
            w.slab[i] = y;
            lowered = true;
          }
        }
      }
      // (bores side by side keep one roof)
      if (lowered) this.unifySlabs();
    }
  }

  /**
   * Per sample of a corridor member: the stage station to follow (its own where coupled, the nearest coupled one
   * across gaps) and the distance to the coupled stretch (0 inside).
   */
  private corridorStations(w: Way): { st: Float64Array; dist: Float64Array } {
    const n = w.al.n;
    const corr = w.corr!;
    const st = new Float64Array(corr);
    const dist = new Float64Array(n).fill(Infinity);
    let last = NaN;
    let lastS = -Infinity;
    for (let i = 0; i < n; i++)
      if (!Number.isNaN(corr[i])) {
        last = corr[i];
        lastS = w.al.s[i];
        dist[i] = 0;
      } else {
        st[i] = last;
        dist[i] = w.al.s[i] - lastS;
      }
    last = NaN;
    lastS = Infinity;
    for (let i = n - 1; i >= 0; i--)
      if (!Number.isNaN(corr[i])) {
        last = corr[i];
        lastS = w.al.s[i];
      } else if (lastS - w.al.s[i] < dist[i]) {
        st[i] = last;
        dist[i] = lastS - w.al.s[i];
      }
    return { st, dist };
  }

  /**
   * Blend a corridor member's profile `ys` to the stage road's `stageY` at its stations, eased out beyond the coupled
   * stretch over at least CORRIDOR_EASE m (longer where the two profiles stand further apart there).
   */
  private coupleTo(w: Way, ys: Float64Array, stageY: Float64Array): void {
    const stage = this.stage;
    const { st, dist } = this.corridorStations(w);
    const rise = this.corridorRise(w, st);
    const n = w.al.n;
    let ease = CORRIDOR_EASE;
    for (let i = 0; i < n; i++) {
      if (dist[i] !== 0 || Number.isNaN(st[i])) continue;
      const edge =
        (i > 0 && dist[i - 1] !== 0) || (i < n - 1 && dist[i + 1] !== 0);
      if (!edge) continue;
      const step = Math.abs(valueAt(stage.al, stageY, st[i]) + rise[i] - ys[i]);
      ease = Math.max(ease, step / (w.tpl.maxGrade * 0.3));
    }
    for (let i = 0; i < n; i++) {
      if (Number.isNaN(st[i])) continue;
      const k = 1 - smoothstep(0, ease, dist[i]);
      if (k > 0)
        ys[i] += (valueAt(stage.al, stageY, st[i]) + rise[i] - ys[i]) * k;
    }
  }

  /**
   * Corridor way w's height over the stage road's at its station `st` per sample (m, `stageRise` there; 0 outside the
   * corridor): the start's westbound carriageway stands 0.2-0.5 m over ours, not level with it (a 0.4 m step under the
   * median Jersey where the two lay on one profile).
   */
  private corridorRise(w: Way, st: Float64Array): Float64Array {
    let r = this.rises.get(w);
    if (r) return r;
    r = new Float64Array(w.al.n);
    this.rises.set(w, r);
    const sr = (this.stageRise ??= this.makeStageRise());
    const stage = this.stage;
    for (let i = 0; i < w.al.n; i++)
      if (!Number.isNaN(st[i])) r[i] = valueAt(stage.al, sr, st[i]);
    return r;
  }

  /**
   * The other carriageway's height over the stage road's per stage sample (m): the lidar's middle heights of the two
   * (`NetworkDef.fallHeights`) where both lie on the ground in the corridor - one profile along the stations for every
   * piece of it, so two pieces meet at one height - a short gap (a fit missing, a deck) bridged from the fits beside
   * it, a longer one 0, smoothed over CORRIDOR_RISE_SMOOTH m.
   */
  private makeStageRise(): Float64Array {
    const stage = this.stage;
    const n = stage.al.n;
    const r = new Float64Array(n);
    const sm = this.surveyMiddles(stage);
    if (!sm) return r;
    const sum = new Float64Array(n);
    const cnt = new Float64Array(n);
    for (const w of this.ways) {
      if (!w.corr) continue;
      const own = this.surveyMiddles(w);
      if (!own) continue;
      const { st, dist } = this.corridorStations(w);
      for (let i = 0; i < w.al.n; i++) {
        if (Number.isNaN(st[i]) || dist[i] !== 0 || w.st[i] !== ST_GROUND)
          continue;
        const j = sampleAt(stage.al, st[i]);
        if (stage.st[j] !== ST_GROUND || stage.st[j + 1] !== ST_GROUND)
          continue;
        const d = own[i] - valueAt(stage.al, sm, st[i]);
        if (!Number.isFinite(d)) continue;
        const k = stage.al.s[j + 1] - st[i] < st[i] - stage.al.s[j] ? j + 1 : j;
        sum[k] += Math.max(-CORRIDOR_RISE_MAX, Math.min(CORRIDOR_RISE_MAX, d));
        cnt[k]++;
      }
    }
    for (let i = 0; i < n; i++) r[i] = cnt[i] ? sum[i] / cnt[i] : NaN;
    // (a short gap bridged from the fits beside it; a longer one is 0)
    const s = stage.al.s;
    for (let i = 0; i < n;) {
      if (!Number.isNaN(r[i])) {
        i++;
        continue;
      }
      let j = i;
      while (j < n && Number.isNaN(r[j])) j++;
      const a = i > 0 ? r[i - 1] : NaN;
      const b = j < n ? r[j] : NaN;
      const len = (j < n ? s[j] : s[n - 1]) - (i > 0 ? s[i - 1] : s[0]);
      for (let k = i; k < j; k++) {
        if (len > CORRIDOR_RISE_GAP || (Number.isNaN(a) && Number.isNaN(b)))
          r[k] = 0;
        else if (Number.isNaN(a)) r[k] = b;
        else if (Number.isNaN(b)) r[k] = a;
        else r[k] = a + ((b - a) * (s[k] - s[i - 1])) / (s[j] - s[i - 1]);
      }
      i = j;
    }
    smooth1d(r, Math.max(1, CORRIDOR_RISE_SMOOTH / STEP));
    return r;
  }

  /** Way w's surveyed middle height per sample (`NetworkDef.fallHeights`, the points beside it), NaN where none. */
  private surveyMiddles(w: Way): Float64Array | undefined {
    const F = this.falls;
    if (!F?.h) return undefined;
    const { n, x, z, tx, tz } = w.al;
    const out = new Float64Array(n).fill(NaN);
    let any = false;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let wt = 0;
      for (const j of F.grid.at(x[i], z[i])) {
        const h = F.h[j];
        if (h === null || h === undefined) continue;
        const o = j * 5;
        const dx = F.pts[o] - x[i];
        const dz = F.pts[o + 1] - z[i];
        const d2 = dx * dx + dz * dz;
        if (d2 > FALL_REACH * FALL_REACH) continue;
        if (Math.abs(F.pts[o + 2] * tx[i] + F.pts[o + 3] * tz[i]) < FALL_COS)
          continue;
        const q = 1 / (d2 + 1);
        sum += h * q;
        wt += q;
      }
      if (wt > 0) {
        out[i] = sum / wt;
        any = true;
      }
    }
    return any ? out : undefined;
  }

  /**
   * The final profile of the stage road's other carriageway is the stage road's at the same station (its dips under
   * streets, its decks); its own crossings and junction ends are kept.
   */
  private coupleCorridor(): void {
    for (const w of this.ways) {
      if (!w.corr) continue;
      const n = w.al.n;
      this.coupleTo(w, w.y, this.stage.y);
      // its own crossings keep their clearance (a ramp over the carriageway where it leaves the stage road's level)
      for (const d of this.debug.dips)
        if (d.w === w) shape(w.al, w.y, d.s, d.y, d.flat, d.g, d.mode);
      // its junction ends keep their heights (the ways meeting there were solved to them): eased back over the
      // length the grade allows
      const L = w.al.length;
      for (const [e, i] of [
        [0, 0],
        [1, n - 1],
      ] as const) {
        const node = this.nodes.get(w.nodes[e]);
        if (!node || node.kind === 'end' || (e ? w.merge1 : w.merge0)) continue;
        const d = node.h - w.y[i];
        if (Math.abs(d) < 0.02) continue;
        const reach = Math.min(
          L,
          Math.max(20, Math.abs(d) / (w.tpl.maxGrade * 0.6)),
        );
        for (let j = 0; j < n; j++) {
          const from = e === 0 ? w.al.s[j] : L - w.al.s[j];
          if (from < reach) w.y[j] += d * (1 - smoothstep(0, reach, from));
        }
      }
      // (the ease from its own profile onto the stage road's stays within its grade, CORRIDOR_GRADE times over)
      pinnedGrade(
        w.y,
        w.al.s,
        w.tpl.maxGrade * CORRIDOR_GRADE,
        !!this.nodes.get(w.nodes[0]) &&
          this.nodes.get(w.nodes[0])!.kind !== 'end',
        !!this.nodes.get(w.nodes[1]) &&
          this.nodes.get(w.nodes[1])!.kind !== 'end',
      );
    }
  }

  private structuresFromTags(
    data: {
      tagSets: TagSet[];
      stage: {
        spans: { kind: string; from: number; to: number }[];
        length: number;
      };
    },
    structures: Map<string, { from: number; to: number; kind: string }[]>,
    _def: NetworkDef,
    road: Road,
  ): void {
    const scale = road.runoutFrom / Math.max(1, data.stage.length);
    for (const sp of data.stage.spans) {
      const from = sp.from * scale;
      const to = sp.to * scale;
      if (sp.kind === 'bridge') this.markRange(this.stage, from, to, ST_DECK);
      else if (to - from >= TUNNEL_MIN)
        this.markRange(this.stage, from, to, ST_TUNNEL);
      // a short underpass (a street bridge over the stage road): layer -1 there, the crossing makes the street a deck
      else this.stageUnder.push([from - 4, to + 4]);
    }
    for (const w of this.ways) {
      if (w.stage) continue;
      const e = (w as Way & { edge?: EdgeData }).edge!;
      const vs = this.vertexS(w);
      const nseg = vs.length - 1;
      e.tags.forEach(([seg, ti], k) => {
        const end = k + 1 < e.tags.length ? e.tags[k + 1][0] : nseg;
        const t = data.tagSets[ti];
        if (t?.bridge) this.markRange(w, vs[seg], vs[end], ST_DECK);
        // a tunnel long enough to carry the street grid on a slab (a short underpass is a road under a deck)
        else if (t?.tunnel && vs[end] - vs[seg] >= 30)
          this.markRange(w, vs[seg], vs[end], ST_TUNNEL);
      });
      for (const o of structures.get(w.id) ?? [])
        this.markRange(
          w,
          o.from,
          o.to,
          o.kind === 'bridge'
            ? ST_DECK
            : o.kind === 'tunnel'
              ? ST_TUNNEL
              : ST_GROUND,
        );
    }
  }

  /** Layer of a way at arc length s: decks +1, tunnels / OSM layer < 0 -1. */
  private layerAt(w: Way, s: number): number {
    const i = Math.min(
      w.al.n - 1,
      Math.round(s / (w.al.length / (w.al.n - 1) || 1)),
    );
    if (w.st[i] === ST_DECK) return 1;
    if (w.st[i] === ST_TUNNEL) return -1;
    if (w.stage)
      return this.stageUnder.some(([a, b]) => s >= a && s <= b) ? -1 : 0;
    const e = (w as Way & { edge?: EdgeData }).edge;
    if (!e) return 0;
    const vs = this.vertexS(w);
    let seg = 0;
    while (seg + 1 < vs.length - 1 && vs[seg + 1] < s) seg++;
    let ti = e.tags[0]?.[1] ?? 0;
    for (const [sg, t] of e.tags) if (sg <= seg) ti = t;
    const t = this.tagSets[ti];
    if (t?.tunnel) return -1;
    if (t?.layer) return t.layer;
    // the other carriageway of the stage road goes over / under what the stage road does there
    const st = w.corr?.[i];
    if (st !== undefined && !Number.isNaN(st))
      return this.layerAt(this.stage, st);
    return 0;
  }
  private tagSets: TagSet[] = [];
  private stageSpans: [number, number, number][] = [];
  private deckDefs: NonNullable<NetworkDef['decks']> = [];
  /** The bridges built from their own survey (`NetworkDef.bridges`). */
  bridges: NetBridge[] = [];
  /** The stone arches under street decks (`NetworkDef.deckArches`). */
  deckArches: NetArch[] = [];

  /** The surveyed bridge way `w` crosses on (`NetworkDef.bridges`), if any. */
  bridgeOf(w: Way): NetBridge | undefined {
    const osm = w.id.split('.')[0];
    return this.bridges.find((b) => b.ways.includes(osm));
  }

  /** [from, to] along way `w` over a surveyed bridge's outline: its corners projected onto the way's line. */
  outlineRange(w: Way, b: NetBridge): [number, number] {
    const { n, s, x, z } = w.al;
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k + 1 < b.outline.length; k += 2) {
      const px = b.outline[k];
      const pz = b.outline[k + 1];
      let best = Infinity;
      let bs = 0;
      for (let i = 0; i + 1 < n; i++) {
        const dx = x[i + 1] - x[i];
        const dz = z[i + 1] - z[i];
        const l2 = dx * dx + dz * dz || 1;
        const f = Math.max(
          0,
          Math.min(1, ((px - x[i]) * dx + (pz - z[i]) * dz) / l2),
        );
        const d = Math.hypot(x[i] + dx * f - px, z[i] + dz * f - pz);
        if (d < best) {
          best = d;
          bs = s[i] + (s[i + 1] - s[i]) * f;
        }
      }
      lo = Math.min(lo, bs);
      hi = Math.max(hi, bs);
    }
    return [lo, hi];
  }
  /** Stage stations [from, to] of the one-off decks whose median is decked too (`NetworkDef.decks` `median`). */
  readonly medianDecks: [number, number][] = [];

  /** Stage station s lies on a deck whose median (to the other carriageway's deck) is decked too. */
  medianDeckAt(s: number): boolean {
    return this.medianDecks.some(([a, b]) => s >= a && s <= b);
  }
  /** The one-off decks per way [way, from, to, entry] (`NetworkDef.decks`): their parapet / piers. */
  private ownDecks: [
    Way,
    number,
    number,
    NonNullable<NetworkDef['decks']>[number],
  ][] = [];

  /** The `NetworkDef.decks` entry whose deck holds m `s` of way `w` (undefined: a fitted deck). */
  ownDeckAt(
    w: Way,
    s: number,
  ): NonNullable<NetworkDef['decks']>[number] | undefined {
    return this.ownDecks.find(
      ([o, a, b]) => o === w && s >= a - 1 && s <= b + 1,
    )?.[3];
  }

  /**
   * [from, to] along `upper` that the lower way's band (section + wall line + the coping behind it) covers within the
   * upper way's band (section + parapet), near the crossing at sU / sL: a skewed road beneath reaches far past the
   * crossing point at the upper road's edges.
   */
  private skewFootprint(
    upper: Way,
    lower: Way,
    sU: number,
    sL: number,
  ): [number, number] {
    const lowHalf =
      Math.max(lower.sec.footL, lower.sec.footR) +
      lower.tpl.daylight.wallOffset +
      FOOTPRINT_BACK;
    const upHalf = Math.max(upper.sec.footL, upper.sec.footR) + 0.6;
    let a = sU;
    let b = sU;
    const near = new Map<number, Projection>();
    const { n, s, x, z, tx, tz } = lower.al;
    for (let i = 0; i < n; i++) {
      if (Math.abs(s[i] - sL) > 90) continue;
      for (const t of [-lowHalf, 0, lowHalf]) {
        this.nearLines(
          x[i] + tz[i] * t,
          z[i] - tx[i] * t,
          upHalf,
          near,
          (q) => q !== upper,
        );
        const p = near.get(upper.index);
        if (!p || Math.abs(p.s - sU) > 90) continue;
        a = Math.min(a, p.s);
        b = Math.max(b, p.s);
      }
    }
    return [a, b];
  }

  /** OSM layer of a way at arc length s from its tags alone (stage spans, bridge / tunnel / layer), before structures. */
  private tagLayer(w: Way, s: number): number {
    if (w.stage) {
      for (const [a, b, l] of this.stageSpans) if (s >= a && s <= b) return l;
      return 0;
    }
    const e = (w as Way & { edge?: EdgeData }).edge;
    if (!e) return 0;
    const vs = this.vertexS(w);
    let seg = 0;
    while (seg + 1 < vs.length - 1 && vs[seg + 1] < s) seg++;
    let ti = e.tags[0]?.[1] ?? 0;
    for (const [sg, t] of e.tags) if (sg <= seg) ti = t;
    const t = this.tagSets[ti];
    if (t?.bridge) return t.layer && t.layer > 0 ? t.layer : 1;
    if (t?.tunnel) return -1;
    return t?.layer ?? 0;
  }
  /** Stage road stretches under a short OSM underpass (no tunnel). */
  private stageUnder: [number, number][] = [];
  /** Stage road OSM bridge spans (m along, the road's scale), known before the layout passes. */
  private stageBridges: [number, number][] = [];

  private findCrossings(): void {
    const ways = this.ways;
    const seen = new Set<string>();
    const share = (a: Way, b: Way) =>
      a.nodes.some((n) => n !== -1 && b.nodes.includes(n));
    const segHit = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      cx: number,
      cz: number,
      dx: number,
      dz: number,
    ): [number, number] | undefined => {
      const ex = bx - ax;
      const ez = bz - az;
      const fx = dx - cx;
      const fz = dz - cz;
      const det = ex * fz - ez * fx;
      if (Math.abs(det) < 1e-9) return undefined;
      const t = ((cx - ax) * fz - (cz - az) * fx) / det;
      const u = ((cx - ax) * ez - (cz - az) * ex) / det;
      if (t < 0 || t > 1 || u < 0 || u > 1) return undefined;
      return [t, u];
    };
    for (const w of ways) {
      if (w.internal) continue;
      const { x, z, n } = w.al;
      for (let i = 0; i + 1 < n; i++) {
        const keys = this.lines.at(
          (x[i] + x[i + 1]) / 2,
          (z[i] + z[i + 1]) / 2,
        );
        for (const id of keys) {
          const q = ways[this.lineTable.way[id]];
          if (q.index <= w.index || q.internal) continue;
          const k = this.lineTable.seg[id];
          const hit = segHit(
            x[i],
            z[i],
            x[i + 1],
            z[i + 1],
            q.al.x[k],
            q.al.z[k],
            q.al.x[k + 1],
            q.al.z[k + 1],
          );
          if (!hit) continue;
          const sW = w.al.s[i] + (w.al.s[i + 1] - w.al.s[i]) * hit[0];
          const sQ = q.al.s[k] + (q.al.s[k + 1] - q.al.s[k]) * hit[1];
          // at a shared node (an at-grade junction) or at a merge onto the stage road
          if (share(w, q)) {
            const nearEnd =
              Math.min(sW, w.al.length - sW) < 25 ||
              Math.min(sQ, q.al.length - sQ) < 25;
            if (nearEnd) continue;
          }
          // along a merge (the ramp tapers in over its host)
          const R = MERGE_TAPER + 10;
          if (q.into[0] === w && sQ < R) continue;
          if (q.into[1] === w && q.al.length - sQ < R) continue;
          if (w.into[0] === q && sW < R) continue;
          if (w.into[1] === q && w.al.length - sW < R) continue;
          const key2 = `${w.index}:${q.index}:${Math.round(sW / 10)}`;
          if (seen.has(key2)) continue;
          seen.add(key2);
          const lw = this.layerAt(w, sW);
          const lq = this.layerAt(q, sQ);
          if (lw === lq) continue; // at grade (missing node / tags): both stay on the ground
          const [upper, sU, lower, sL] =
            lw > lq ? [w, sW, q, sQ] : [q, sQ, w, sW];
          const ti = Math.round(sU / (upper.al.length / (upper.al.n - 1) || 1));
          const li = Math.round(sL / (lower.al.length / (lower.al.n - 1) || 1));
          const sin = Math.abs(
            upper.al.tx[Math.min(ti, upper.al.n - 1)] *
              lower.al.tz[Math.min(li, lower.al.n - 1)] -
              upper.al.tz[Math.min(ti, upper.al.n - 1)] *
                lower.al.tx[Math.min(li, lower.al.n - 1)],
          );
          const overSlab = lower.st[Math.min(li, lower.al.n - 1)] === ST_TUNNEL;
          const c: Crossing = {
            upper,
            lower,
            sU,
            sL,
            sin: Math.max(0.25, sin),
            x: x[i] + (x[i + 1] - x[i]) * hit[0],
            z: z[i] + (z[i + 1] - z[i]) * hit[0],
            overSlab,
          };
          this.crossings.push(c);
          if (!overSlab) {
            // deck over the lower way's whole section + walls + abutment seats
            const half =
              (Math.max(lower.sec.footL, lower.sec.footR) +
                lower.tpl.daylight.wallOffset +
                2.5) /
                c.sin +
              1;
            // (a one-off structure from the map data: at least its own length, and over the whole skewed footprint)
            const id = lower.id.split('.')[0];
            const own = this.deckDefs.find((d) => d.under.includes(id));
            // (a bridge with its own survey: the deck over its outline, wherever the crossing lies)
            const rec = this.bridgeOf(upper);
            if (rec) {
              const [a, b] = this.outlineRange(upper, rec);
              this.markRange(upper, a, b, ST_DECK);
            } else if (own) {
              const [a, b] = this.skewFootprint(upper, lower, sU, sL);
              const [ja, jb] = this.junctionsUnder(upper, lower, sU);
              const from = Math.min(sU - own.length / 2, a - DECK_SEAT, ja);
              const to = Math.max(sU + own.length / 2, b + DECK_SEAT, jb);
              this.markRange(upper, from, to, ST_DECK);
              if (own.median && upper.stage) this.medianDecks.push([from, to]);
              this.ownDecks.push([upper, from, to, own]);
            } else {
              const [ja, jb] = this.junctionsUnder(upper, lower, sU);
              this.markRange(
                upper,
                Math.min(sU - Math.min(half, 70), ja),
                Math.max(sU + Math.min(half, 70), jb),
                ST_DECK,
              );
            }
          }
        }
      }
    }
  }

  /**
   * [from, to] along `upper` that its deck must also span: the at-grade junctions at the lower way's ends that reach in
   * under the upper way's footprint, plus the abutment seats (a street corner right beside the bridge is under the
   * deck, never buried in the approach fill). [Infinity, -Infinity] when none does.
   */
  private junctionsUnder(upper: Way, lower: Way, sU: number): [number, number] {
    const reach = Math.max(upper.sec.footL, upper.sec.footR) + 0.5;
    const near = new Map<number, Projection>();
    let a = Infinity;
    let b = -Infinity;
    for (const j of this.junctions) {
      if (j.plaza || !j.arms.some((r) => r.way === lower)) continue;
      if (j.arms.some((r) => r.way === upper)) continue;
      const p = j.poly;
      const m = p.length / 2;
      for (let k = 0; k < m; k++) {
        const ax = p[2 * k];
        const az = p[2 * k + 1];
        const bx = p[(2 * k + 2) % p.length];
        const bz = p[(2 * k + 3) % p.length];
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
        for (let q = 0; q < steps; q++) {
          const f = q / steps;
          near.clear();
          const hit = this.nearLines(
            ax + (bx - ax) * f,
            az + (bz - az) * f,
            reach,
            near,
            (o) => o !== upper,
          ).get(upper.index);
          if (!hit || Math.abs(hit.s - sU) > 60) continue;
          a = Math.min(a, hit.s - DECK_SEAT);
          b = Math.max(b, hit.s + DECK_SEAT);
        }
      }
    }
    return [a, b];
  }

  /**
   * Two decks of one way separated by a short stretch of ground are one span (a street over both carriageways of the
   * parkway: the median between them is bridged, not filled).
   */
  private joinDecks(): void {
    const gap = Math.round(DECK_JOIN / STEP);
    for (const w of this.ways) {
      const runs = runsOf(w.st, ST_DECK);
      for (let k = 0; k + 1 < runs.length; k++) {
        const [, a] = runs[k];
        const [b] = runs[k + 1];
        if (b - a - 1 > gap) continue;
        for (let i = a + 1; i < b; i++)
          if (w.st[i] === ST_GROUND) w.st[i] = ST_DECK;
      }
    }
  }

  /**
   * The stage road and its other carriageway on decks over the same stations, their parapets at most TWIN_DECK_GAP m
   * apart: one structure (NYC: every twin parkway bridge is one), the median between them decked (`medianDecks`) - no
   * two parapets side by side with the land showing up between them.
   */
  private twinDecks(): void {
    // (run again once the decks are final: the earlier pass's spans give way to the new ones)
    const prev = new Set(this.twinSpans);
    for (let k = this.medianDecks.length - 1; k >= 0; k--)
      if (prev.has(this.medianDecks[k])) this.medianDecks.splice(k, 1);
    this.twinSpans.length = 0;
    this.twins.length = 0;
    const stage = this.stage;
    const step = stage.al.length / Math.max(1, stage.al.n - 1);
    for (const w of this.ways) {
      if (!w.corr || w.stage) continue;
      for (const [i0, i1] of runsOf(w.st, ST_DECK)) {
        let a = Infinity;
        let b = -Infinity;
        for (let i = i0; i <= i1; i++) {
          const st = w.corr[i];
          if (Number.isNaN(st)) continue;
          const j = Math.min(
            stage.al.n - 1,
            Math.max(0, Math.round(st / step)),
          );
          if (stage.st[j] !== ST_DECK) continue;
          const gap =
            Math.hypot(w.al.x[i] - stage.al.x[j], w.al.z[i] - stage.al.z[j]) -
            w.sec.footL -
            stage.sec.footL;
          if (gap > TWIN_DECK_GAP) continue;
          a = Math.min(a, st);
          b = Math.max(b, st);
        }
        if (b > a) {
          const span: [number, number] = [a - TWIN_DECK_PAD, b + TWIN_DECK_PAD];
          this.medianDecks.push(span);
          this.twinSpans.push(span);
          if (!this.twins.includes(w)) this.twins.push(w);
        }
      }
    }
  }

  /**
   * Two other ways (a divided street's carriageways, one name) on decks side by side, parallel, their feet at most PAIR_DECK_GAP
   * m apart: one structure, no parapet on their inner sides, the gap decked (`pairSlabs`). Per way: the side facing the
   * other, the arc-length range and the other way.
   */
  readonly deckPairs: {
    w: Way;
    side: 0 | 1;
    from: number;
    to: number;
    other: Way;
  }[] = [];

  private pairDecks(): void {
    const decked = this.ways.filter(
      (w) => !w.stage && !w.corr && !w.internal && w.st.includes(ST_DECK),
    );
    for (const a of decked)
      for (const b of decked) {
        // (the two carriageways of one named street: ramps and other streets beside a deck stay apart)
        if (a === b) continue;
        if (!sharesDeck(a, b) && (!a.name || a.name !== b.name)) continue;
        let side: 0 | 1 | undefined;
        let from = Infinity;
        let to = -Infinity;
        for (let i = 0; i < a.al.n; i++) {
          if (a.st[i] !== ST_DECK) continue;
          let bj = -1;
          let bd = Infinity;
          for (let j = 0; j < b.al.n; j++) {
            if (b.st[j] !== ST_DECK) continue;
            const d = Math.hypot(b.al.x[j] - a.al.x[i], b.al.z[j] - a.al.z[i]);
            if (d < bd) {
              bd = d;
              bj = j;
            }
          }
          if (bj < 0 || bd > 30) continue;
          if (
            Math.abs(a.al.tx[i] * b.al.tx[bj] + a.al.tz[i] * b.al.tz[bj]) < 0.9
          )
            continue;
          const v =
            (b.al.x[bj] - a.al.x[i]) * a.al.tz[i] -
            (b.al.z[bj] - a.al.z[i]) * a.al.tx[i];
          const sd: 0 | 1 = v >= 0 ? 0 : 1;
          const footA = sd === 0 ? a.sec.footL : a.sec.footR;
          const facing =
            (a.al.x[i] - b.al.x[bj]) * b.al.tz[bj] -
              (a.al.z[i] - b.al.z[bj]) * b.al.tx[bj] >=
            0;
          const footB = facing ? b.sec.footL : b.sec.footR;
          const gap = Math.abs(v) - footA - footB;
          // (side by side: not the next piece of the same road, ahead or behind)
          if (gap > PAIR_DECK_GAP || gap < -1 || Math.abs(v) < footA) continue;
          if (side !== undefined && side !== sd) continue;
          side = sd;
          from = Math.min(from, a.al.s[i]);
          to = Math.max(to, a.al.s[i]);
        }
        // (a stretch long enough to be a bridge's span, not two ramps' ends brushing)
        if (side !== undefined && to - from >= PAIR_DECK_MIN)
          this.deckPairs.push({
            w: a,
            side,
            from: from - 1,
            to: to + 1,
            other: b,
          });
      }
  }

  /** Way `w`'s side `side` at sample i faces another deck of one structure with it: no edge, the gap decked. */
  /**
   * Ways w and o are one roadbed (`sharesDeck`), or one is the stage road and the other shares one with the way the
   * stage road runs on from (the Jackie start ramp beside Highland Blvd): no barrier between them.
   */
  sharedRoadbed(w: Way, o: Way): boolean {
    if (sharesDeck(w, o)) return true;
    if (w.stage === o.stage) return false;
    const other = w.stage ? o : w;
    for (const id of this.stageRunOn.keys())
      if (this.nodes.get(id)?.ends.some((e) => sharesDeck(e.way, other)))
        return true;
    return false;
  }

  innerDeckOf(w: Way, i: number, side: 0 | 1): boolean {
    if (w.st[i] !== ST_DECK) return false;
    if (w.stage || w.corr) return side === 0 && this.medianDeckOf(w, i);
    const s = w.al.s[i];
    return this.deckPairs.some(
      (p) => p.w === w && p.side === side && s >= p.from && s <= p.to,
    );
  }

  /** The other carriageway's ways on a deck beside the stage road's (`twinDecks`). */
  private readonly twins: Way[] = [];
  /** `twinDecks`' own entries of `medianDecks`. */
  private readonly twinSpans: [number, number][] = [];

  /** The other carriageway's sample nearest the stage station `st` on a twin deck (one structure with the stage road's). */
  twinAt(st: number): { w: Way; i: number } | undefined {
    let best: { w: Way; i: number } | undefined;
    let bd = 3;
    for (const w of this.twins)
      for (let i = 0; i < w.al.n; i++) {
        const d = Math.abs(w.corr![i] - st);
        if (w.st[i] === ST_DECK && d < bd) {
          bd = d;
          best = { w, i };
        }
      }
    return best;
  }

  /** Sample i of way `w` (the stage road or its other carriageway) lies on a deck whose median is decked too. */
  medianDeckOf(w: Way, i: number): boolean {
    if (!w.stage && !w.corr) return false;
    if (w.st[i] !== ST_DECK) return false;
    const st = this.stationOf(w, i);
    return !Number.isNaN(st) && this.medianDeckAt(st);
  }

  /**
   * A way ending on top of / against another one it does not share a node with (a street running into the side of the
   * sunken parkway, a lane end over a tunnel): over a tunnel it is a crossing on the slab; anywhere else its end is cut
   * back to clear the other way's section and wall. At grade (`atGrade`, a village on open ground) only the end itself
   * counts, and only where the two pavings would overlap: a lane passing a road further along, or ending beside one,
   * keeps its length (Glasbach's stubs stopped up to 10 m short).
   */
  private nearCrossings(): void {
    const near = new Map<number, Projection>();
    const atGrade = !!this.stage.tpl.atGrade;
    for (const w of this.ways) {
      if (w.stage || w.internal) continue;
      const half = Math.max(w.sec.paveL, w.sec.paveR);
      for (const atEnd of [false, true]) {
        const node = this.nodes.get(w.nodes[atEnd ? 1 : 0]);
        const L = w.al.length;
        let cutTo = 0;
        for (let k = 0; k < w.al.n; k++) {
          const i = atEnd ? w.al.n - 1 - k : k;
          const d = atEnd ? L - w.al.s[i] : w.al.s[i];
          if (d > 30 || (atGrade && d > cutTo + END_REACH)) break;
          this.nearLines(
            w.al.x[i],
            w.al.z[i],
            half + 14,
            near,
            (q) => q === w || q.internal,
          );
          for (const [qi, p] of near) {
            const q = this.ways[qi];
            if (
              node &&
              (q.nodes.includes(node.id) || (q.stage && node.stage >= 0))
            )
              continue;
            if (this.sharesNode(w, q)) continue;
            const kq = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
            // (two lanes ending at each other carry on into one another: trimmed, grass lay between them)
            const sq = q.al.s[kq];
            const qEnd =
              sq < END_REACH
                ? q.nodes[0]
                : sq > q.al.length - END_REACH
                  ? q.nodes[1]
                  : undefined;
            if (
              atGrade &&
              qEnd !== undefined &&
              this.nodes.get(qEnd)?.kind === 'end'
            )
              continue;
            if (
              Math.abs(w.al.tx[i] * q.al.tx[kq] + w.al.tz[i] * q.al.tz[kq]) >
              0.8
            )
              continue;
            const foot = atGrade
              ? p.t >= 0
                ? q.sec.paveL
                : q.sec.paveR
              : p.t >= 0
                ? q.sec.footL
                : q.sec.footR;
            if (Math.abs(p.t) > foot + half) continue;
            // (`t` is off the other way's line drawn on past its end: this far past it, that way is not there)
            if (
              this.sideMouths &&
              Math.abs(
                (w.al.x[i] - q.al.x[kq]) * q.al.tx[kq] +
                  (w.al.z[i] - q.al.z[kq]) * q.al.tz[kq],
              ) >
                half + 2
            )
              continue;
            if (q.st[kq] === ST_TUNNEL) {
              if (
                !this.crossings.some(
                  (c) =>
                    c.upper === w &&
                    c.lower === q &&
                    Math.abs(c.sU - w.al.s[i]) < 20,
                )
              )
                this.crossings.push({
                  upper: w,
                  lower: q,
                  sU: w.al.s[i],
                  sL: p.s,
                  sin: 1,
                  x: w.al.x[i],
                  z: w.al.z[i],
                  overSlab: true,
                });
              continue;
            }
            if (q.st[kq] === ST_DECK || w.st[i] === ST_DECK) continue;
            // (on kept land a side lane's end runs on as its v1 ribbon, whatever lies near it)
            if (this.stageKept && !q.stage) continue;
            // clear of the other way's section + its wall room
            cutTo = Math.max(cutTo, d + 1);
          }
        }
        if (cutTo > 0 && (!node || node.kind === 'end')) {
          const c = Math.min(cutTo + (atGrade ? 0 : q0WallRoom), L * 0.45);
          if (atEnd) w.cut1 = Math.max(w.cut1, c);
          else w.cut0 = Math.max(w.cut0, c);
        }
      }
    }
  }

  /** The two ways share a node. */
  private sharesNode(a: Way, b: Way): boolean {
    return a.nodes.some((n) => n >= 0 && b.nodes.includes(n));
  }

  // --- vertical design ----------------------------------------------------------------------------------------------

  /** Points of every tunnel (OSM tunnel streets, the stage road's long underpasses): the survey holds off them. */
  private tunnelPts: number[] = [];
  /** Per tunnel point: a bore at least TUNNEL_MIN long (not an OSM `tunnel` stub under an overpass). */
  private tunnelLong: boolean[] = [];
  private tunnelGrid = new Grid<number>(TUNNEL_HOLD);

  private holdTunnels(data: NetworkData, road: Road): void {
    const add = (x: number, z: number, long = true) => {
      const k = this.tunnelPts.length / 2;
      this.tunnelPts.push(x, z);
      this.tunnelLong.push(long);
      this.tunnelGrid.add(
        k,
        x - TUNNEL_HOLD,
        z - TUNNEL_HOLD,
        x + TUNNEL_HOLD,
        z + TUNNEL_HOLD,
      );
    };
    for (const e of data.edges)
      if (e.tags.some(([, ti]) => data.tagSets[ti]?.tunnel)) {
        let len = 0;
        for (let i = 2; i < e.pts.length; i += 2)
          len += Math.hypot(
            e.pts[i] - e.pts[i - 2],
            e.pts[i + 1] - e.pts[i - 1],
          );
        for (let i = 0; i < e.pts.length; i += 2)
          add(e.pts[i], e.pts[i + 1], len >= TUNNEL_MIN);
      }
    const scale = road.runoutFrom / Math.max(1, data.stage.length);
    const al = this.stage.al;
    for (const sp of data.stage.spans)
      if (sp.kind !== 'bridge' && (sp.to - sp.from) * scale >= TUNNEL_MIN)
        for (let i = 0; i < al.n; i++)
          if (al.s[i] >= sp.from * scale && al.s[i] <= sp.to * scale)
            add(al.x[i], al.z[i]);
  }

  /**
   * The stage's samples within TUNNEL_HOLD m along of its own tunnel stretches (the bores are sized by the section);
   * none when its widths apply in the bores too (`stage.boreWidths`).
   */
  private stageTunnelHeld(data: NetworkData, road: Road): Uint8Array {
    const { n, s } = this.stage.al;
    const scale = road.runoutFrom / Math.max(1, data.stage.length);
    const held = new Uint8Array(n);
    if (data.stage.boreWidths) return held;
    for (const sp of data.stage.spans)
      if (sp.kind !== 'bridge' && (sp.to - sp.from) * scale >= TUNNEL_MIN)
        for (let i = 0; i < n; i++)
          if (
            s[i] >= sp.from * scale - TUNNEL_HOLD &&
            s[i] <= sp.to * scale + TUNNEL_HOLD
          )
            held[i] = 1;
    return held;
  }

  /** Distance along the stage (m) from each sample to the nearest held one (both ways; Infinity = none). */
  private heldDistance(held: Uint8Array): Float64Array {
    const { n, s } = this.stage.al;
    const d = new Float64Array(n).fill(Infinity);
    for (let i = 0; i < n; i++)
      d[i] = held[i] ? 0 : i > 0 ? d[i - 1] + (s[i] - s[i - 1]) : Infinity;
    for (let i = n - 2; i >= 0; i--)
      d[i] = Math.min(d[i], d[i + 1] + (s[i + 1] - s[i]));
    return d;
  }

  /**
   * `NetworkDef.surveyWidthsFrom`: a limited-access mainline's survey stations beside the stage before it at template
   * width (and `surveyWidthsTaper`: easing there from the surveyed stretch, as the stage's own).
   */
  private surveyWidthsFrom(from: number | undefined, taper: number): void {
    const st = this.stage;
    const scale = st.widths?.scale ?? 1;
    const pt = { x: 0, z: 0, tx: 0, tz: 0 };
    for (const w of this.ways) {
      if (w.stage || !w.widths || !/^(motorway|trunk)$/.test(w.kind)) continue;
      const tplW = w.sec.paveL + w.sec.paveR;
      const tpl = w.widths.st.map(([m, wd]) => {
        if (wd >= SURVEY_WIDE) return true;
        if (from === undefined) return false;
        pointAt(w.al, Math.min(w.al.length, m), pt);
        let bd = Infinity;
        let bs = 0;
        for (let i = 0; i < st.al.n; i++) {
          const d = (st.al.x[i] - pt.x) ** 2 + (st.al.z[i] - pt.z) ** 2;
          if (d < bd) {
            bd = d;
            bs = st.al.s[i];
          }
        }
        return bs * scale < from;
      });
      w.widths.st = templateWidths(w.widths.st, tpl, tplW, taper);
    }
  }

  /** Parkway mainlines at their surveyed width per station (`widthK`: eased back to the template into a junction). */
  private mainlineScale(): void {
    for (const w of this.ways) {
      if (w.stage || !w.widths) continue;
      const { n, s } = w.al;
      const k = new Float64Array(n);
      let narrowed = false;
      for (let i = 0; i < n; i++) {
        k[i] = widthK(w, s[i]);
        if (k[i] < 0.999) narrowed = true;
      }
      if (narrowed) w.k = k;
    }
  }

  /**
   * The stage pavement at its surveyed width per station (`stage.widths`, network_survey.py): scale k = width / the
   * template's pavement (WIDTH_MIN_K..1, never wider than the template), 1 within TUNNEL_HOLD m along of the stage's own
   * tunnel stretches (the Queens Blvd tunnel keeps its section), easing back over WIDTH_EASE m.
   */
  private stageScale(data: NetworkData, road: Road): void {
    if (this.kept) {
      // (`stageKept`: as wide as the v1 road, all along)
      const { sec, al } = this.stage;
      const width = sec.paveL + sec.paveR;
      this.stage.k = Float64Array.from(
        al.s,
        (s) => (2 * road.at(s).halfWidth) / width,
      );
      return;
    }
    const ws = data.stage.widths;
    if (!ws?.length) return;
    const w = this.stage;
    const { n, s } = w.al;
    const scale = road.runoutFrom / Math.max(1, data.stage.length);
    const tpl = w.sec.paveL + w.sec.paveR;
    const widthAt = (m: number): number =>
      surveyK(w, m) * (w.sec.paveL + w.sec.paveR);
    const held = this.stageTunnelHeld(data, road);
    // held too: where another way's pavement runs alongside the stage's template edge (a merging ramp, a gore, the
    // other carriageway in contact): the shared edge stays put, no strip of land opens between them (a mainline with
    // surveyed widths kept its gap at the stage's surveyed width, `separate`: not held for it)
    const near = new Map<number, Projection>();
    const { x, z, tx, tz } = w.al;
    for (let i = 0; i < n && w.sec; i++) {
      if (held[i]) continue;
      for (const side of [1, -1]) {
        const t =
          side * ((side > 0 ? w.sec.paveL : w.sec.paveR) + WIDTH_CONTACT);
        const px = x[i] + tz[i] * t;
        const pz = z[i] - tx[i] * t;
        this.nearLines(px, pz, 30, near, (q) => q.stage || !!q.widths);
        for (const [qi, p] of near) {
          const q = this.ways[qi];
          if (!q.sec) continue;
          const j = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
          if (Math.abs(q.al.tx[j] * tx[i] + q.al.tz[j] * tz[i]) < 0.85)
            continue;
          // (a street over or under it - a bridge over the stage, the boulevard over its tunnel - is no neighbour)
          if (this.tagLayer(q, p.s) !== this.tagLayer(w, s[i])) continue;
          // (a city street alongside is no part of the parkway: the kerbs leave a strip for the barrier between)
          if (!/^(motorway|trunk)(_link)?$/.test(q.kind)) continue;
          if (p.t <= q.sec.paveL && p.t >= -q.sec.paveR) held[i] = 1;
        }
      }
    }
    const d = this.heldDistance(held);
    this.debug.widthHeld = d;
    const k = new Float64Array(n);
    let narrowed = false;
    for (let i = 0; i < n; i++) {
      const raw = Math.min(
        1,
        Math.max(w.tpl.minK ?? WIDTH_MIN_K, widthAt(s[i] / scale) / tpl),
      );
      k[i] = 1 + (raw - 1) * smoothstep(0, WIDTH_EASE, d[i]);
      if (k[i] < 0.999) narrowed = true;
    }
    if (!narrowed) return;
    w.k = k;
    // the stage Road (timing, autopilot, the off-stage line) narrows with it (not under the map's own ribbon,
    // `stageRibbon`: its Road already has the surveyed widths)
    if (this.stageRibbon) return;
    for (const p of road.samples) {
      const i = sampleAt(w.al, p.dist);
      const ds = w.al.s[i + 1] - w.al.s[i] || 1;
      p.halfWidth *= scaleAt(
        w,
        i,
        Math.min(1, Math.max(0, (p.dist - w.al.s[i]) / ds)),
      );
    }
  }

  /**
   * The bridge of the network's whose line passes (x, z) within `DECK_AT` m: how far its paving and sidewalks reach from
   * that line on its wider side (m). Undefined off every bridge.
   */
  deckReach(x: number, z: number): number | undefined {
    const near = new Map<number, Projection>();
    this.nearLines(x, z, DECK_AT, near, (w) => w.stage || w.internal);
    for (const [wi, p] of near) {
      const w = this.ways[wi];
      if (w.st[p.f < 0.5 ? p.i : p.i + 1] !== ST_DECK) continue;
      const { sec } = w;
      const paved = (els: readonly Elem[]) =>
        els.reduce((t, e) => t + (e.mat === 'terrain' ? 0 : e.w), 0);
      return Math.max(
        sec.paveL * scaleAt(w, p.i, p.f, 0) + paved(sec.left),
        sec.paveR * scaleAt(w, p.i, p.f, 1) + paved(sec.right),
      );
    }
    return undefined;
  }

  /** `stageKept`: way `w`'s bridge is the v1 map's (bridge-mesh.ts), its railings and piers too. */
  onKeptDeck(w: Way): boolean {
    const { keptDeck } = this;
    if (!keptDeck) return false;
    return w.st.some(
      (st, i) =>
        st === ST_DECK && !Number.isNaN(keptDeck(w.al.x[i], w.al.z[i])),
    );
  }

  private readonly deckJunctions = new Map<Junction, boolean>();

  /** `stageKept`: junction `j` has an arm that starts on a bridge of the v1 map's, or one inside it: it paves that deck. */
  atKeptDeck(j: Junction): boolean {
    let at = this.deckJunctions.get(j);
    if (at === undefined) {
      at = j.nodes.some((node) =>
        node.ends.some(
          ({ way: w, atEnd }) =>
            w.st[atEnd ? w.al.n - 1 : 0] === ST_DECK && this.onKeptDeck(w),
        ),
      );
      this.deckJunctions.set(j, at);
    }
    return at;
  }

  /** The stage station of way `w` at sample i (the stage itself, or an opposite carriageway's `corr`); NaN = none. */
  private stationOf(w: Way, i: number): number {
    if (w.stage) return w.al.s[i];
    return w.corr ? w.corr[i] : NaN;
  }

  /**
   * Wall survey gate for the parkway's carriageways: undefined = not covered (the daylight rule decides), true = a
   * surveyed wall runs alongside on that side here, false = covered and none (no wall: a bank).
   */
  surveyedWall(w: Way, i: number, side: 0 | 1): boolean | undefined {
    const sv = this.surveyWalls;
    if (!sv) return undefined;
    const st = this.stationOf(w, i);
    if (Number.isNaN(st) || st > sv.until) return undefined;
    const { x, z, tx, tz } = w.al;
    const sg = side === 0 ? 1 : -1;
    for (const k of sv.grid.at(x[i], z[i])) {
      const [x0, z0, x1, z1] = sv.segs.slice(k * 4, k * 4 + 4);
      const ex = x1 - x0;
      const ez = z1 - z0;
      const l = Math.hypot(ex, ez) || 1;
      if (Math.abs((ex * tx[i] + ez * tz[i]) / l) < WALL_SURVEY_SKEW) continue;
      // the sample's projection onto the segment (+ WALL_SURVEY_ALONG beyond its ends)
      const f = ((x[i] - x0) * ex + (z[i] - z0) * ez) / (l * l);
      if (f * l < -WALL_SURVEY_ALONG || f * l > l + WALL_SURVEY_ALONG) continue;
      const fc = Math.min(1, Math.max(0, f));
      const px = x0 + ex * fc - x[i];
      const pz = z0 + ez * fc - z[i];
      const lat = px * tz[i] - pz * tx[i];
      if (lat * sg > 0 && Math.hypot(px, pz) <= WALL_SURVEY_REACH) return true;
    }
    return false;
  }

  /**
   * The parkway's verges (`wallOut`): where the surveyed wall line (`survey.walls`) runs further out than the template's
   * wall, the wall stands on that line and the strip between lies at the road's level - only on the ground, not near
   * a crossing (the decks are laid out on the template's wall) and only where no other road crosses the strip.
   */
  private surveyVerges(): void {
    const sv = this.surveyWalls;
    if (!sv) return;
    const near = new Map<number, Projection>();
    for (const w of this.ways) {
      if (!(w.stage || w.corr)) continue;
      const { n, x, z, tx, tz, s } = w.al;
      const out: [Float32Array, Float32Array] = [
        new Float32Array(n),
        new Float32Array(n),
      ];
      let any = false;
      const crossed = new Uint8Array(n);
      for (const c of this.crossings) {
        if (c.lower !== w && c.upper !== w) continue;
        const sC = c.lower === w ? c.sL : c.sU;
        const o = c.lower === w ? c.upper : c.lower;
        const half = (Math.max(o.sec.footL, o.sec.footR) + 4) / c.sin;
        for (let i = 0; i < n; i++)
          if (Math.abs(s[i] - sC) < half) crossed[i] = 1;
      }
      for (const side of [0, 1] as const) {
        const sg = side === 0 ? 1 : -1;
        const foot = side === 0 ? w.sec.footL : w.sec.footR;
        const raw = new Float64Array(n);
        const on = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
          if (w.st[i] !== ST_GROUND || crossed[i]) continue;
          const st = this.stationOf(w, i);
          if (Number.isNaN(st) || st > sv.until) continue;
          const lat = this.surveyWallLat(w, i, side);
          if (lat === undefined) continue;
          const base = Math.abs(
            worldT(w, i, 0, sg * (foot + w.tpl.daylight.wallOffset)),
          );
          const v = lat - base;
          if (v < WALL_VERGE_MIN || v > WALL_VERGE_MAX) continue;
          // (the strip free of other roads)
          let free = true;
          for (let d = 0.5; d < v && free; d += 1.5) {
            const t = sg * (base + d);
            const px = x[i] + tz[i] * t;
            const pz = z[i] - tx[i] * t;
            for (const [qi, p] of this.nearLines(
              px,
              pz,
              20,
              near,
              (q) => q === w || q.internal,
            )) {
              const q = this.ways[qi];
              if (
                Math.abs(p.t) <=
                (p.t >= 0 ? q.sec.footL : q.sec.footR) + 0.5
              ) {
                free = false;
                break;
              }
            }
          }
          if (!free) continue;
          raw[i] = v;
          on[i] = 1;
        }
        smooth1d(raw, Math.max(1, WALL_VERGE_SMOOTH / STEP));
        for (let i = 0; i < n; i++)
          if (on[i] && raw[i] >= WALL_VERGE_MIN / 2) {
            out[side][i] = raw[i];
            any = true;
          }
      }
      if (any) w.wallOut = out;
    }
  }

  /** The nearest surveyed wall line on that side of way `w` at sample i: its distance from the line (m), if any. */
  private surveyWallLat(
    w: Way,
    i: number,
    side: 0 | 1,
    along = 0,
  ): number | undefined {
    const sv = this.surveyWalls;
    if (!sv) return undefined;
    const { x, z, tx, tz } = w.al;
    const sg = side === 0 ? 1 : -1;
    let best: number | undefined;
    for (const k of sv.grid.at(x[i], z[i])) {
      const [x0, z0, x1, z1] = sv.segs.slice(k * 4, k * 4 + 4);
      const ex = x1 - x0;
      const ez = z1 - z0;
      const l = Math.hypot(ex, ez) || 1;
      if (Math.abs((ex * tx[i] + ez * tz[i]) / l) < WALL_SURVEY_SKEW) continue;
      const f = ((x[i] - x0) * ex + (z[i] - z0) * ez) / (l * l);
      if (f * l < -along || f * l > l + along) continue;
      const fc = Math.min(1, Math.max(0, f));
      const px = x0 + ex * fc - x[i];
      const pz = z0 + ez * fc - z[i];
      const lat = (px * tz[i] - pz * tx[i]) * sg;
      if (lat <= 0 || Math.hypot(px, pz) > WALL_SURVEY_REACH) continue;
      if (best === undefined || lat < best) best = lat;
    }
    return best;
  }

  /** The stone of way `w`'s walls where the map has village masonry (`NetworkDef.masonry`): one per OSM way. */
  masonryOf(w: Way): Masonry | undefined {
    if (!this.masonry) return;
    const osm = w.id.split('.')[0];
    const { mix, ways } = this.masonry;
    return ways?.[osm] ?? mix[hashString(osm) % mix.length];
  }

  /** The map's walls are village masonry. */
  get village(): boolean {
    return !!this.masonry;
  }

  /** The retaining wall look of way `w` at sample i (map `wallStyles` by stage station over the template's daylight). */
  wallStyle(
    w: Way,
    i: number,
  ): {
    wall: 'stone' | 'concrete';
    fence: 'railing' | 'chainlink' | 'none';
    cap?: 'lawn';
    coping?: number;
    tint?: [number, number, number];
  } {
    let st = this.stationOf(w, i);
    let dl = w.tpl.daylight;
    if (Number.isNaN(st)) {
      // (beside the stage road in its cut: the stage's own wall, `SIDE_REACH`)
      st = this.sideStation(w, i);
      if (!Number.isNaN(st)) dl = this.ways[0].tpl.daylight;
    }
    const out: {
      wall: 'stone' | 'concrete';
      fence: 'railing' | 'chainlink' | 'none';
      cap?: 'lawn';
      coping?: number;
      tint?: [number, number, number];
    } = { wall: dl.wall, fence: dl.fence, cap: dl.cap, coping: dl.coping };
    if (Number.isNaN(st)) {
      // (a street passing under or over the stage road: its walls there are the parkway structure's wing and
      // retaining walls, in the stage's wall look at that station - not a pale concrete face of their own beside a
      // stone bridge, 1 256 / 2 764 / 3 568 m and the side tunnels)
      const cs = this.crossStation(w, i);
      if (Number.isNaN(cs)) return out;
      out.wall = this.ways[0].tpl.daylight.wall;
      for (const r of this.wallStyles)
        if (cs >= r.from && cs <= r.to) {
          if (r.wall) out.wall = r.wall;
          if (r.cap) out.cap = r.cap;
        }
      return out;
    }
    for (const r of this.wallStyles)
      if (
        st >= r.from &&
        st <= r.to &&
        (!r.carriageway || this.onCarriageway(w, r))
      ) {
        if (r.wall) out.wall = r.wall;
        if (r.tint) out.tint = r.tint;
        if (r.fence) out.fence = r.fence;
        if (r.cap) out.cap = r.cap;
      }
    return out;
  }

  /** The stage station where sample i of a way crossing the stage road lies within CROSS_REACH of it, else NaN. */
  private crossStation(w: Way, i: number): number {
    const near = this.crossNear(w, i);
    if (!Number.isNaN(near)) return near;
    // (past the reach: a street's walls running on from it unbroken, in the look where they start - not the
    // parkway's own other ways, which have their own stations)
    let run = this.crossRuns.get(w);
    if (!run) {
      run = [];
      const parkway = this.ways.find((u) => u.corr && u.name)?.name;
      if (w.corr || (parkway && w.name === parkway)) {
        this.crossRuns.set(w, run);
        return NaN;
      }
      const walled = (k: number) =>
        w.wall[0][k] !== WALL_NONE || w.wall[1][k] !== WALL_NONE;
      for (let k = 0; k < w.al.n; k++) {
        const st = this.crossNear(w, k);
        if (Number.isNaN(st) || !walled(k)) continue;
        for (const dir of [-1, 1]) {
          const nb = k + dir;
          if (nb < 0 || nb >= w.al.n || !Number.isNaN(this.crossNear(w, nb)))
            continue;
          // (the reach's last sample on this side: its walls run on)
          let e = nb;
          while (
            e >= 0 &&
            e < w.al.n &&
            walled(e) &&
            Math.abs(w.al.s[e] - w.al.s[k]) <= CROSS_RUN
          )
            e += dir;
          if (e !== nb)
            run.push([Math.min(nb, e - dir), Math.max(nb, e - dir), st]);
        }
      }
      this.crossRuns.set(w, run);
    }
    for (const [a, b, st] of run) if (i >= a && i <= b) return st;
    return NaN;
  }

  /** Per way: sample ranges whose walls run on unbroken from a stretch within CROSS_REACH, and that stretch's station. */
  private readonly crossRuns = new Map<Way, [number, number, number][]>();

  private crossNear(w: Way, i: number): number {
    const stage = this.ways[0];
    if (!stage?.stage || w === stage) return NaN;
    const pr = this.nearLines(
      w.al.x[i],
      w.al.z[i],
      CROSS_REACH,
      this.paveNear,
      (q) => !q.stage,
    ).get(stage.index);
    if (!pr) return NaN;
    const along =
      w.al.tx[i] * stage.al.tx[pr.i] + w.al.tz[i] * stage.al.tz[pr.i];
    return Math.abs(along) < CROSS_ALONG ? pr.s : NaN;
  }

  /** The stage station beside sample i of a way running along the stage road in its cut (SIDE_REACH), else NaN. */
  private sideStation(w: Way, i: number): number {
    const stage = this.ways[0];
    if (!stage?.stage || w.st[i] !== ST_GROUND) return NaN;
    const pr = this.nearLines(
      w.al.x[i],
      w.al.z[i],
      SIDE_REACH,
      this.paveNear,
      (q) => !q.stage,
    ).get(stage.index);
    if (!pr || stage.st[pr.i] !== ST_GROUND) return NaN;
    const along =
      w.al.tx[i] * stage.al.tx[pr.i] + w.al.tz[i] * stage.al.tz[pr.i];
    if (Math.abs(along) < 0.9) return NaN;
    const dy =
      this.surfaceAt(w, i, 0, 0) - this.surfaceAt(stage, pr.i, pr.f, 0);
    return Math.abs(dy) <= SIDE_LEVEL ? pr.s : NaN;
  }

  /**
   * The map's deck look of way `w` (`NetworkDef.deckStyles` by OSM way id), undefined = the template's; at `s` m along
   * it also an entry for that stretch of it only (`from` / `to`).
   */
  deckFacing(w: Way, s?: number): 'steel' | 'concrete' | undefined {
    return this.deckStyleAt(w, s)?.facing;
  }

  /** The `deckStyles` entry of way w (at s m along it: also one for that stretch only). */
  private deckStyleAt(
    w: Way,
    s?: number,
  ): NonNullable<NetworkDef['deckStyles']>[number] | undefined {
    const osm = w.id.split('.')[0];
    return this.deckStyles.find(
      (d) =>
        (d.way === osm || d.way === w.id) &&
        (d.from === undefined ||
          (s !== undefined && s >= d.from && s <= (d.to ?? Infinity))),
    );
  }

  /** The map's pavement of way `w` at sample i (`NetworkDef.pavement` by stage station), undefined = the template's. */
  pavementAt(w: Way, i: number): 'concrete' | undefined {
    if (!this.pavement.length) return undefined;
    let st = this.stationOf(w, i);
    // any other way: the station of the stage road nearest to it (the interchange), then its OSM surface there
    // (NY State 2024 aerial: the tags match it); untagged, a highway ramp is paved alike, never the tunnel lanes
    // running on beside the parkway (asphalt in the aerial)
    // (asked once per triangle of the street space: kept per sample, the network is final by the mesh build)
    let osm: string | undefined;
    if (Number.isNaN(st)) {
      osm = this.osmSurface(w, i);
      if (
        osm !== 'concrete' &&
        (osm === 'asphalt' ||
          w.tpl.pave !== 'asphalt_hw' ||
          w.tpl.id === 'nyc_tunnel_lane')
      )
        return undefined;
      const key = w.index * 65536 + i;
      const kept = this.rampStation.get(key);
      if (kept !== undefined) st = kept;
      else {
        this.nearLines(
          w.al.x[i],
          w.al.z[i],
          osm === 'concrete' ? PAVEMENT_REACH_TAGGED : PAVEMENT_REACH,
          this.paveNear,
          (q) => !q.stage,
        );
        st = this.paveNear.get(0)?.s ?? NaN;
        this.rampStation.set(key, st);
      }
    }
    if (Number.isNaN(st)) return undefined;
    for (const r of this.pavement)
      if (st >= r.from && st <= r.to) return r.surface;
    return undefined;
  }

  /**
   * The OSM `surface` of way `w` at sample i: its segment's tag, else the one its other segments carry (a bridge
   * segment is often untagged); undefined = none.
   */
  private osmSurface(w: Way, i: number): string | undefined {
    const e = (w as Way & { edge?: EdgeData }).edge;
    if (!e) return undefined;
    const vs = this.vertexS(w);
    const s = w.al.s[i];
    let seg = 0;
    while (seg + 1 < vs.length - 1 && vs[seg + 1] < s) seg++;
    let ti = e.tags[0]?.[1] ?? 0;
    for (const [sg, t] of e.tags) if (sg <= seg) ti = t;
    const own = this.tagSets[ti]?.surface;
    if (own) return own;
    const all = new Set(
      e.tags.map(([, t]) => this.tagSets[t]?.surface).filter(Boolean),
    );
    return all.size === 1 ? [...all][0] : undefined;
  }

  /** The map's own record of the tunnel bore `w` runs in at sample i (`NetworkDef.tunnels` by its nearest stage station). */
  tunnelAt(
    w: Way,
    i: number,
  ): NonNullable<NetworkDef['tunnels']>[number] | undefined {
    if (!this.tunnelDefs.length) return undefined;
    let st = this.stationOf(w, i);
    if (Number.isNaN(st)) {
      this.nearLines(
        w.al.x[i],
        w.al.z[i],
        TUNNEL_REACH,
        this.paveNear,
        (q) => !q.stage,
      );
      st = this.paveNear.get(0)?.s ?? NaN;
    }
    if (Number.isNaN(st)) return undefined;
    return this.tunnelDefs.find((r) => st >= r.from && st <= r.to);
  }

  /** The ceiling girder depth of bore `w` at sample i (its tunnel's record, else TUNNEL_GIRDER_DEFAULT), m. */
  girderAt(w: Way, i: number): number {
    return this.tunnelAt(w, i)?.girder ?? TUNNEL_GIRDER_DEFAULT;
  }

  /** The cut wall height limit of way `w` at sample i (map `wallStyles` maxHeight), Infinity where none. */
  wallMax(w: Way, i: number): number {
    const st = this.stationOf(w, i);
    let out = Infinity;
    if (Number.isNaN(st)) return out;
    for (const r of this.wallStyles)
      if (r.maxHeight && st >= r.from && st <= r.to)
        out = Math.min(out, r.maxHeight);
    return out;
  }

  /** The low wall height on way `w`'s outer side at sample i (map `wallStyles` lowWall, its carriageway), else undefined. */
  /** `wallStyles` squareEnds at sample i of the stage road or its other carriageway (outer side). */
  squareEndsAt(w: Way, i: number): boolean {
    if (!w.stage && !w.corr) return false;
    const st = this.stationOf(w, i);
    if (Number.isNaN(st)) return false;
    return this.wallStyles.some(
      (r) =>
        r.squareEnds &&
        r.lowWall &&
        st >= r.from &&
        st <= r.to &&
        this.onCarriageway(w, r),
    );
  }

  lowWallAt(w: Way, i: number): number | undefined {
    if (!w.stage && !w.corr) return undefined;
    const st = this.stationOf(w, i);
    if (Number.isNaN(st)) return undefined;
    let out: number | undefined;
    for (const r of this.wallStyles)
      if (r.lowWall && st >= r.from && st <= r.to && this.onCarriageway(w, r))
        out = r.lowWall;
    return out;
  }

  /**
   * How far the land between the carriageways stands over their edges at sample i of the stage road or its other
   * carriageway (map `medianBeds`, by stage station): a raised planting bed; 0 elsewhere.
   */
  medianBedRise(w: Way, i: number): number {
    if (!this.medianBeds.length || (!w.stage && !w.corr)) return 0;
    const st = this.stationOf(w, i);
    // (sloped down to the median's own level over its first and last BED_EASE m: no step at its ends)
    for (const r of this.medianBeds)
      if (st >= r.from && st <= r.to)
        return (
          r.rise * Math.min(1, (st - r.from) / BED_EASE, (r.to - st) / BED_EASE)
        );
    return 0;
  }

  /** A chain-link fence stands on the median barrier of way `w` at sample i (map `medianFences`, by stage station). */
  medianFenceAt(w: Way, i: number): boolean {
    const st = this.stationOf(w, i);
    return this.medianFences.some((r) => st >= r.from && st <= r.to);
  }

  /**
   * The delineator posts on way `w`'s median Jersey at sample i (map `medianDelineators`, by stage station and
   * carriageway; none under a median fence): their spacing, the share knocked off and the station, undefined = none.
   * `other`: the rule for the carriageway on the far side of that Jersey (one barrier shared by both).
   */
  delineatorsAt(
    w: Way,
    i: number,
    other = false,
  ): { every: number; missing: number; st: number } | undefined {
    if (!this.delineators.length || this.medianFenceAt(w, i)) return undefined;
    const st = this.stationOf(w, i);
    if (Number.isNaN(st)) return undefined;
    const r = this.delineators.find(
      (r) =>
        st >= r.from &&
        st <= r.to &&
        this.onCarriageway(w, r) !== (other && !!r.carriageway),
    );
    return r && { every: r.every ?? 60, missing: r.missing ?? 0, st };
  }

  /** Way `w`'s barriers at sample i are all one weathered concrete (map `weatheredBarriers`, by stage station). */
  weatheredAt(w: Way, i: number): boolean {
    if (!this.weathered.length) return false;
    const st = this.stationOf(w, i);
    return this.weathered.some((r) => st >= r.from && st <= r.to);
  }

  /** The outer barrier of way `w` at sample i where the map's `wallStyles` set one for that stage station. */
  outerBarrier(
    w: Way,
    i: number,
  ): 'jersey' | 'guard_rail' | 'none' | undefined {
    // (a ramp's deck where the map's `rampRails` says so: the Jersey of the road it joins runs on along it)
    if (w.st[i] === ST_DECK) {
      const osm = w.id.split('.')[0];
      if (this.rampRails.find((r) => r.way === osm)?.deck === 'jersey')
        return 'jersey';
    }
    const st = this.stationOf(w, i);
    if (Number.isNaN(st)) return undefined;
    let out: 'jersey' | 'guard_rail' | 'none' | undefined;
    for (const r of this.wallStyles)
      if (r.barrier && st >= r.from && st <= r.to && this.onCarriageway(w, r))
        out = r.barrier;
    return out;
  }

  /** The barrier at the foot of way `w`'s cut wall at sample i where the map's `wallStyles` set one (`cutBarrier`). */
  cutBarrierAt(
    w: Way,
    i: number,
  ): 'jersey' | 'guard_rail' | 'none' | undefined {
    const st = this.stationOf(w, i);
    if (Number.isNaN(st)) return undefined;
    let out: 'jersey' | 'guard_rail' | 'none' | undefined;
    for (const r of this.wallStyles)
      if (
        r.cutBarrier &&
        st >= r.from &&
        st <= r.to &&
        this.onCarriageway(w, r)
      )
        out = r.cutBarrier;
    return out;
  }

  /** A `wallStyles` entry holds for way `w`'s carriageway (its `carriageway`: the stage's own, the opposite, both). */
  private onCarriageway(
    w: Way,
    r: { carriageway?: 'stage' | 'opposite'; edges?: string[] },
  ): boolean {
    if (r.edges && !r.edges.includes(w.id)) return false;
    return !r.carriageway || (r.carriageway === 'stage' ? !!w.stage : !w.stage);
  }

  /** (x, z) lies within TUNNEL_ROOF m of a tunnel's line: on its roof (`shortOnly`: of an OSM stub's, not a bore's). */
  private overTunnel(x: number, z: number, shortOnly = false): boolean {
    const t = this.tunnelPts;
    for (const k of this.tunnelGrid.at(x, z))
      if (
        !(shortOnly && this.tunnelLong[k]) &&
        Math.hypot(t[k * 2] - x, t[k * 2 + 1] - z) < TUNNEL_ROOF
      )
        return true;
    return false;
  }

  private readonly edgeWalls: NonNullable<NetworkDef['edgeWalls']>;

  /** Sample i of way `w` stands on a wall of the map's `edgeWalls` on that side. */
  edgeWallAt(w: Way, i: number, side: 0 | 1): boolean {
    return (
      !!w.stage &&
      this.edgeWalls.some(
        (e) =>
          (e.side === 'left' ? 0 : 1) === side &&
          w.al.s[i] >= e.from &&
          w.al.s[i] <= e.to,
      )
    );
  }

  /** Way `w`'s cut wall at `s` m along it on `side` is drawn by the map (`ownWalls`), not here. */
  ownWall(w: Way, side: 0 | 1, s: number): boolean {
    return this.ownWalls.some(
      (o) =>
        o.edge === w.id &&
        o.side === side &&
        s >= (o.from ?? 0) &&
        s <= (o.to ?? Infinity),
    );
  }

  /** Way `w`'s land at `s` m along it is a graded bank, no wall (the map's `banks`). */
  private bankAt(w: Way, s: number): boolean {
    return this.banks.some((b) => b.edge === w.id && s >= b.from && s <= b.to);
  }

  /** How far along way `w` (m) its barriers start where it leaves another road: the map's `rampRails`, else 80. */
  rampRailFrom(w: Way): number {
    const osm = w.id.split('.')[0];
    return this.rampRails.find((r) => r.way === osm)?.from ?? 80;
  }

  /** How far short of where way `w` joins another road (m) its barriers end: the map's `rampRails` `to`, else 80. */
  rampRailTo(w: Way): number {
    const osm = w.id.split('.')[0];
    return this.rampRails.find((r) => r.way === osm)?.to ?? 80;
  }

  /** Ramp `w`'s outer barrier kind where the map's `rampRails` names one (on along its cut walls' foot as well). */
  rampBarrier(w: Way): 'jersey' | undefined {
    const osm = w.id.split('.')[0];
    return this.rampRails.find((r) => r.way === osm)?.kind;
  }

  /**
   * A cut wall coming out from under a bridge of measured width is as high there as where it carries the street further
   * on: its top steps up from the bridge's soffit, a dip in the street beside the bridge's sidewalk (Park Lane, 6 850 m).
   */
  private bridgeEndWalls(): void {
    for (const q of this.measuredWays()) {
      const edges = this.deckEdges(q);
      if (!edges) continue;
      type At = { w: Way; side: 0 | 1; i: number; x: number; z: number };
      const ats: (At & { out: number; top: number })[] = [];
      const m = q.al.n >> 1;
      const reach = q.al.length / 2 + BRIDGE_END.near + BRIDGE_END.on;
      for (const w of this.ways) {
        if (w === q || w.internal) continue;
        for (let i = 0; i < w.al.n; i++) {
          if (w.st[i] !== ST_GROUND) continue;
          if (
            Math.hypot(w.al.x[i] - q.al.x[m], w.al.z[i] - q.al.z[m]) >
            reach + 20
          )
            continue;
          for (const side of [0, 1] as const) {
            if (w.wall[side][i] !== WALL_CUT || w.wallLane[side][i]) continue;
            const foot = side === 0 ? w.sec.footL : w.sec.footR;
            const t = (side ? -1 : 1) * (foot + wallOff(w, i, side));
            const lw = worldT(w, i, 0, t);
            const x = w.al.x[i] + w.al.tz[i] * lw;
            const z = w.al.z[i] - w.al.tx[i] * lw;
            // (how far past the deck's edge)
            let out = Infinity;
            let best = Infinity;
            for (let k = 0; k < q.al.n; k++) {
              const dx = x - q.al.x[k];
              const dz = z - q.al.z[k];
              const d = Math.hypot(dx, dz);
              if (d >= best) continue;
              best = d;
              const o = dx * q.al.tz[k] - dz * q.al.tx[k];
              out = o > 0 ? o - edges[0] : -o - edges[1];
            }
            // (a wall up to the street, never a hillside's past it)
            const level = this.surfaceAt(q, m, 0, 0) + BRIDGE_END.over;
            if (
              out > 0 &&
              out < BRIDGE_END.near + BRIDGE_END.on &&
              w.wallTop[side][i] < level
            )
              ats.push({ w, side, i, x, z, out, top: w.wallTop[side][i] });
          }
        }
      }
      // (the crossing street beside the bridge's end: the nearest one to the point that is not under the bridge)
      const street = (a: At): number | undefined => {
        let best: number = BRIDGE_END.street;
        let h: number | undefined;
        for (const v of this.ways) {
          if (v === q || v === a.w || v.internal || v.tpl.kerbH <= 0) continue;
          for (let k = 0; k < v.al.n; k++) {
            const d = Math.hypot(v.al.x[k] - a.x, v.al.z[k] - a.z);
            if (d >= best || v.st[k] !== ST_GROUND) continue;
            const y = this.surfaceAt(v, k, 0, 0);
            if (y < this.surfaceAt(q, m, 0, 0) - BRIDGE_END.drop) continue;
            best = d;
            h = y;
          }
        }
        return h;
      };
      for (const a of ats) {
        if (a.out > BRIDGE_END.near) continue;
        const [tx, tz] = [a.w.al.tx[a.i], a.w.al.tz[a.i]];
        let top = a.top;
        for (const b of ats) {
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          if (
            b.out > a.out &&
            Math.hypot(dx, dz) < BRIDGE_END.on &&
            Math.abs(dx * tz - dz * tx) < BRIDGE_END.line
          )
            top = Math.max(top, b.top);
        }
        // (at the bridge itself just under the street, which is paved over it there)
        const h = street(a);
        if (h === undefined) continue;
        const sg = a.side === 0 ? 1 : -1;
        this.bridgeEnds.push({
          x: a.x,
          z: a.z,
          nx: tz * sg,
          nz: -tx * sg,
          h,
          out: a.out,
        });
        const at = Math.min(top, h - BRIDGE_END.under);
        a.w.wallTop[a.side][a.i] = at + (top - at) * (a.out / BRIDGE_END.near);
      }
    }
  }

  /** The points of those walls beside such a bridge: the way behind, the crossing street's level, how far past the deck. */
  private readonly bridgeEnds: {
    x: number;
    z: number;
    nx: number;
    nz: number;
    h: number;
    out: number;
  }[] = [];

  /** The whole-metre points within reach of those walls. */
  bridgeEndCells(): [number, number][] {
    const out = new Map<string, [number, number]>();
    const r = BRIDGE_END.behind;
    for (const b of this.bridgeEnds)
      for (let x = Math.ceil(b.x - r); x <= b.x + r; x++)
        for (let z = Math.ceil(b.z - r); z <= b.z + r; z++)
          out.set(`${x},${z}`, [x, z]);
    return [...out.values()];
  }

  /**
   * The crossing street's level at (x, z) behind a wall beside a bridge's end, and how much it counts there (0..1), `behind` m
   * past the wall's face (negative over the cut). */
  bridgeEndStreet(
    x: number,
    z: number,
  ): { h: number; k: number; behind: number } | undefined {
    let sw = 0;
    let sh = 0;
    let so = 0;
    let behind = Infinity;
    for (const b of this.bridgeEnds) {
      const d = Math.hypot(x - b.x, z - b.z);
      if (d > BRIDGE_END.behind) continue;
      const g = 1 / (d * d + 0.05);
      sw += g;
      sh += g * b.h;
      so += g * b.out;
      behind = Math.min(behind, (x - b.x) * b.nx + (z - b.z) * b.nz);
    }
    if (!sw) return undefined;
    const k = Math.min(1, 2 * (1 - so / sw / BRIDGE_END.near));
    return k > 0 ? { h: sh / sw, k, behind } : undefined;
  }

  /** The street bridges of measured width (patch `sideWidths`). */
  measuredWays(): Way[] {
    return (this.measured ??= this.sideWidths.size
      ? this.ways.filter(
          (w) => this.sideWidths.has(w.id) && !!this.deckEdges(w),
        )
      : []);
  }
  private measured?: Way[];

  /** Way `w`'s deck edges left / right of its line from the map's `deckStyles` (OSM way id), undefined = its section's. */
  deckEdges(w: Way): [number, number] | undefined {
    let e = this.edgesOf.get(w);
    if (e === undefined) {
      const osm = w.id.split('.')[0];
      e = this.deckStyles.find((d) => d.way === osm)?.edges ?? null;
      this.edgesOf.set(w, e);
    }
    return e ?? undefined;
  }
  private readonly edgesOf = new Map<Way, [number, number] | null>();

  /** Way `w`'s own entry of the map's `deckStyles` (OSM way id): its paint, parapet and piers. */
  deckLook(
    w: Way,
    s?: number,
  ): NonNullable<NetworkDef['deckStyles']>[number] | undefined {
    return this.deckStyleAt(w, s);
  }

  /** Way `w`'s deck is one clear span (map `deckStyles` piers 'none'): no pier beneath it. */
  deckClearSpan(w: Way): boolean {
    const osm = w.id.split('.')[0];
    return this.deckStyles.find((d) => d.way === osm)?.piers === 'none';
  }

  /** Way `w`'s deck railing when the map's `deckStyles` names one (OSM way id), undefined = the chain-link. */
  deckRailing(w: Way): 'pipe' | undefined {
    const osm = w.id.split('.')[0];
    return this.deckStyles.find((d) => d.way === osm)?.railing;
  }

  /** Way `w`'s deck abutments when the map's `deckStyles` names them (OSM way id), undefined = by the deck's face. */
  deckAbutment(w: Way, s?: number): 'stone' | 'concrete' | undefined {
    return this.deckStyleAt(w, s)?.abutment;
  }

  /** The look of way `w`'s own deck at sample i (map `wallStyles` deck by stage station), the template's elsewhere. */
  deckStyle(w: Way, i: number): 'stone' | 'concrete' {
    const st = this.stationOf(w, i);
    let out = w.tpl.deck;
    if (Number.isNaN(st)) return out;
    for (const r of this.wallStyles)
      if (r.deck && st >= r.from && st <= r.to) out = r.deck;
    return out;
  }

  /** Any of the flat [x, z, ...] points within WIDTH_HOLD m of a bore (not an OSM `tunnel` stub under an overpass). */
  private nearTunnel(pts: ArrayLike<number>): boolean {
    const t = this.tunnelPts;
    for (let i = 0; i < pts.length; i += 2)
      for (const k of this.tunnelGrid.at(pts[i], pts[i + 1]))
        if (
          this.tunnelLong[k] &&
          Math.hypot(t[k * 2] - pts[i], t[k * 2 + 1] - pts[i + 1]) < WIDTH_HOLD
        )
          return true;
    return false;
  }

  private inSpotTops(x: number, z: number): boolean {
    for (const b of this.spotTops)
      if (x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3]) return true;
    return false;
  }

  /** The median of the lidar deck spots on way `w`'s pavement within SPOT_ALONG m of sample i (NaN = none). */
  private deckSpotAt(w: Way, i: number): number {
    const spots = this.deckSpots!;
    const { x, z, tx, tz } = w.al;
    const ys: number[] = [];
    for (const k of spots.grid.at(x[i], z[i])) {
      const dx = spots.pts[k * 3] - x[i];
      const dz = spots.pts[k * 3 + 2] - z[i];
      if (Math.abs(dx * tx[i] + dz * tz[i]) > SPOT_ALONG) continue;
      const lat = dx * tz[i] - dz * tx[i];
      if (
        lat > w.sec.paveL * scaleAt(w, i, 0, 0) ||
        -lat > w.sec.paveR * scaleAt(w, i, 0, 1)
      )
        continue;
      ys.push(spots.pts[k * 3 + 1]);
    }
    if (!ys.length) return NaN;
    ys.sort((a, b) => a - b);
    const m = ys.length >> 1;
    return ys.length % 2 ? ys[m] : (ys[m - 1] + ys[m]) / 2;
  }

  /**
   * `NetworkDef.spotTops`: each spot in a box belongs to the roads whose pavement holds it and that no other such road
   * crosses over within SPOT_STACK m (the spot lies on the top surface: the upper road's).
   */
  private spotOwners(): void {
    this.spotOwner.clear();
    const spots = this.spots;
    if (!spots || !this.spotTops.length) return;
    const near = new Map<number, Projection>();
    // (a spot on a split's deck by its node lies on every way there: the branches moved off the node, `splitDecks`)
    this.spotAtSplit.clear();
    const joints = [...this.nodes.values()].filter(
      (nd) =>
        nd.ends.some((e) => e.way.split?.[e.atEnd ? 1 : 0]) &&
        this.inSpotTops(nd.x, nd.z),
    );
    for (let k = 0; k < spots.pts.length / 3; k++) {
      const sx = spots.pts[k * 3];
      const sz = spots.pts[k * 3 + 2];
      if (!this.inSpotTops(sx, sz)) continue;
      const on: Way[] = [];
      for (const [qi, p] of this.nearLines(sx, sz, 16, near)) {
        const q = this.ways[qi];
        const half = Math.max(
          q.sec.paveL * scaleAt(q, p.i, 0, 0),
          q.sec.paveR * scaleAt(q, p.i, 0, 1),
        );
        if (Math.abs(p.t) <= half) on.push(q);
      }
      for (const nd of joints) {
        const r = Math.max(
          ...nd.ends.map((e) => Math.min(e.way.sec.paveL, e.way.sec.paveR)),
        );
        if (Math.hypot(sx - nd.x, sz - nd.z) > r) continue;
        for (const e of nd.ends) if (!on.includes(e.way)) on.push(e.way);
        this.spotAtSplit.add(k);
      }
      const owners = new Set<Way>();
      for (const q of on)
        if (
          !this.crossings.some(
            (c) =>
              c.lower === q &&
              on.includes(c.upper) &&
              Math.hypot(c.x - sx, c.z - sz) < SPOT_STACK,
          )
        )
          owners.add(q);
      if (owners.size) this.spotOwner.set(k, owners);
    }
  }

  /**
   * The surveyed spot heights on a way's pavement replace the DEM's land in its raw profile (the design fit follows them):
   * the median of the spots within the pavement and SPOT_ALONG m of each sample, those within SPOT_TRUST m of the land
   * (none over a tunnel and over the land: those lie on its roof).
   */
  private surveyHeights(
    w: Way,
    raw: Float64Array,
    valid: boolean[],
    deck?: boolean[],
    got?: Float64Array,
  ): void {
    if (!this.spots && !this.deckSpots) return;
    const { n, x, z, tx, tz } = w.al;
    const halfL = w.sec.paveL;
    const halfR = w.sec.paveR;
    // (only a way's own bore - its tunnel stretch and TUNNEL_ROOF m along past its portals - drops the spots over a
    // bore's line: a street over the bore, or the same road out in the open beside it, takes them, they are its
    // paving; an OSM tunnel stub under an overpass is left to the crossing rules for every way)
    const bored = new Array<boolean>(n).fill(false);
    for (const [i0, i1] of runsOf(w.st, ST_TUNNEL))
      for (let i = 0; i < n; i++)
        if (
          w.al.s[i] >= w.al.s[i0] - TUNNEL_ROOF &&
          w.al.s[i] <= w.al.s[Math.min(n - 1, i1)] + TUNNEL_ROOF
        )
          bored[i] = true;
    for (let i = 0; i < n; i++) {
      const onDeck = !valid[i] && !!deck?.[i];
      if (!valid[i] && !onDeck) continue;
      // (the pavement on the land takes the ground's spots, a deck its top's)
      // (`spotTops`: the aerial spots on the top surface, each for the topmost road under it; a deck with lidar spots
      // of its own keeps those)
      const top = this.inSpotTops(x[i], z[i]);
      if (top && onDeck && this.deckSpots && this.spots) {
        const y = this.deckSpotAt(w, i);
        if (!Number.isNaN(y)) {
          raw[i] = y;
          valid[i] = true;
          if (got) got[i] = y;
          this.debug.surveyed++;
          continue;
        }
      }
      const spots = top ? this.spots : onDeck ? this.deckSpots : this.spots;
      if (!spots) continue;
      const ys: number[] = [];
      for (const k of spots.grid.at(x[i], z[i])) {
        if (top && !this.spotOwner.get(k)?.has(w)) continue;
        const dx = spots.pts[k * 3] - x[i];
        const dz = spots.pts[k * 3 + 2] - z[i];
        const along = dx * tx[i] + dz * tz[i];
        const lat = dx * tz[i] - dz * tx[i];
        if (Math.abs(along) > SPOT_ALONG) continue;
        // (a split's node spot counts for each branch: `spotOwners`)
        if (
          !this.spotAtSplit.has(k) &&
          (lat > halfL * scaleAt(w, i, 0, 0) ||
            -lat > halfR * scaleAt(w, i, 0, 1))
        )
          continue;
        const y = spots.pts[k * 3 + 1];
        if (top) {
          ys.push(y);
          continue;
        }
        // (a deck's top stands at or over the land around it - its fill under the deck is the approaches' level - by
        // any height; the ground's spots near the land)
        if (
          onDeck && w.st[i] === ST_DECK
            ? y < raw[i] - this.spotTrust
            : Math.abs(y - raw[i]) > this.spotTrust
        )
          continue;
        // (a spot over a tunnel, above the land, lies on its roof: not this road's height)
        if (
          y > raw[i] + SPOT_ROOF &&
          this.overTunnel(spots.pts[k * 3], spots.pts[k * 3 + 2], !bored[i])
        )
          continue;
        ys.push(y);
      }
      if (ys.length) {
        // the median: a lidar spot on a street or a wall top beside the pavement's edge is one of many, not a step
        ys.sort((a, b) => a - b);
        const m = ys.length >> 1;
        raw[i] = ys.length % 2 ? ys[m] : (ys[m - 1] + ys[m]) / 2;
        if (onDeck) valid[i] = true;
        if (got) got[i] = raw[i];
        this.debug.surveyed++;
      }
    }
  }

  /**
   * A bore under a survey plaza dips so its roof slab fits under the plaza: the floor at most the plaza's surveyed
   * level (`Plaza.level`) - (clearance + roof), as v1's survey heights have it. Only the spots of the plaza top count
   * (the open cut's floor spots lie metres below them).
   */
  private plazaDips(base: Float64Array[], dips: Dip[]): void {
    const spots = this.spots;
    if (!spots) return;
    for (const pl of this.plazas) {
      // its top: every spot inside but the ones on the open cut of the roads below (the stage, the bores' lanes and
      // the roads joining them, off their tunnel stretches): those lie metres lower, on the cut's floor
      const deep = this.ways.filter((w) => w.stage || w.st.includes(ST_TUNNEL));
      const below = new Set(deep);
      for (const w of this.ways)
        if (deep.some((q) => this.sharesNode(w, q))) below.add(w);
      const near = new Map<number, Projection>();
      // (a spot belongs to the road it lies nearest to: a street spot beside a ramp in the cut is the street's)
      const inCut = (x: number, z: number, y: number) => {
        let best: [Way, Projection] | undefined;
        for (const [qi, p] of this.nearLines(x, z, 15, near)) {
          const q = this.ways[qi];
          if (Math.abs(p.t) > (p.t >= 0 ? q.sec.footL : q.sec.footR) + 1)
            continue;
          if (!best || Math.abs(p.t) < Math.abs(best[1].t))
            best = [q, { ...p }];
        }
        if (!best || !below.has(best[0])) return false;
        const [q, p] = best;
        const k = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
        // (over a bore: its roof only above the land, as `surveyHeights` tells them apart)
        return q.st[k] !== ST_TUNNEL || y <= this.natural(x, z) + SPOT_ROOF;
      };
      // (and the spots just outside its rim: the streets running onto it, where its edge meets them)
      const nearRim = (x: number, z: number) => {
        const a = pl.area;
        for (let e = 0; e < a.length; e += 2) {
          const f = (e + 2) % a.length;
          const ex = a[f] - a[e];
          const ez = a[f + 1] - a[e + 1];
          const u = Math.max(
            0,
            Math.min(
              1,
              ((x - a[e]) * ex + (z - a[e + 1]) * ez) /
                (ex * ex + ez * ez || 1),
            ),
          );
          if (Math.hypot(a[e] + ex * u - x, a[e + 1] + ez * u - z) < PLAZA_RIM)
            return true;
        }
        return false;
      };
      const on: [number, number, number][] = [];
      for (let k = 0; k < spots.pts.length; k += 3) {
        const x = spots.pts[k];
        const z = spots.pts[k + 2];
        if (
          x < pl.minX - PLAZA_RIM ||
          x > pl.maxX + PLAZA_RIM ||
          z < pl.minZ - PLAZA_RIM ||
          z > pl.maxZ + PLAZA_RIM
        )
          continue;
        if (!inPolygon(pl.area, x, z) && !nearRim(x, z)) continue;
        if (inCut(x, z, spots.pts[k + 1])) continue;
        on.push([x, z, spots.pts[k + 1]]);
      }
      if (!on.length) continue;
      pl.spots = on;
      const level = (pl.level = (x: number, z: number) => {
        let a = 0;
        let ws = 0;
        for (const [px, pz, py] of on) {
          const wt = 1 / Math.max(1, (px - x) ** 2 + (pz - z) ** 2);
          a += py * wt;
          ws += wt;
        }
        return a / ws;
      });
      // the streets ending on its rim meet the paving at its surveyed level (v1: the plaza field is the survey, the
      // streets run onto it), not the land's line (`trimToPlazas` cuts them there; the same roads stay in the trench)
      for (const w of this.ways) {
        if (w.internal || below.has(w)) continue;
        const { n, x, z } = w.al;
        // (every place it crosses the rim: the last sample outside)
        for (let i = 0; i + 1 < n; i++) {
          const a = inPolygon(pl.area, x[i], z[i]);
          if (a === inPolygon(pl.area, x[i + 1], z[i + 1])) continue;
          const k = a ? i + 1 : i;
          const d: Dip = {
            w,
            s: w.al.s[k],
            y: level(x[k], z[k]),
            flat: 0,
            g: Math.min(0.06, w.tpl.maxGrade),
            mode: 'force',
          };
          shape(w.al, base[w.index], d.s, d.y, d.flat, d.g, d.mode);
          dips.push(d);
        }
      }
      for (const w of this.ways) {
        if (!w.st.includes(ST_TUNNEL)) continue;
        for (const [i0, i1] of runsOf(w.st, ST_TUNNEL)) {
          let y = Infinity;
          for (let i = i0; i <= i1; i++)
            if (inPolygon(pl.area, w.al.x[i], w.al.z[i]))
              y = Math.min(
                y,
                level(w.al.x[i], w.al.z[i]) - w.tpl.clearance - 0.4 - SLAB,
              );
          if (y === Infinity) continue;
          const street = this.roofLevels.get(w.id);
          if (street) y = Math.min(...street) - w.tpl.clearance - 0.4 - SLAB;
          const d: Dip = {
            w,
            s: (w.al.s[i0] + w.al.s[i1]) / 2,
            y,
            flat: (w.al.s[i1] - w.al.s[i0]) / 2,
            g: w.stage ? w.tpl.maxGrade * 0.8 : Math.min(0.06, w.tpl.maxGrade),
            mode: 'down',
          };
          shape(w.al, base[w.index], d.s, d.y, d.flat, d.g, d.mode);
          dips.push(d);
          // its roof on the dipped floor, and under the plaza at the plaza's level (`trimToPlazas` does the same on
          // the final profile): the streets fitted onto it next meet the paving, not the land's line
          this.tunnelSlab(w, base[w.index]);
          const slab = w.slab!;
          for (let i = i0; i <= i1; i++)
            if (inPolygon(pl.area, w.al.x[i], w.al.z[i]))
              slab[i] = Math.max(
                base[w.index][i] + w.tpl.clearance + 0.4 + SLAB,
                Math.min(slab[i], level(w.al.x[i], w.al.z[i])),
              );
        }
      }
    }
  }

  /**
   * A bore under the stage road: its roof never stands above the stage where the stage crosses it (the land's line from
   * portal to portal can lie higher; a roof above the road is a block beside the lanes). Down to its own clearance line.
   */
  private stageRoof(
    w: Way,
    b: Float64Array,
    yOf: (u: Way) => Float64Array,
  ): void {
    let cap = Infinity;
    for (const c of this.crossings)
      if (c.lower === w && c.overSlab && c.upper.stage)
        cap = Math.min(cap, valueAt(c.upper.al, yOf(c.upper), c.sU));
    if (cap === Infinity) return;
    const slab = w.slab!;
    for (let i = 0; i < w.al.n; i++)
      if (w.st[i] === ST_TUNNEL)
        slab[i] = Math.min(
          slab[i],
          Math.max(cap, b[i] + w.tpl.clearance + 0.4 + SLAB),
        );
  }

  /** A tunnel's roof slab over floor profile `b`: the street level at the portals' rims, never below the roof. */
  private tunnelSlab(w: Way, b: Float64Array): void {
    w.slab = new Float64Array(w.al.n);
    for (const [i0, i1] of runsOf(w.st, ST_TUNNEL)) {
      const rim = (i: number) => {
        const k = Math.min(w.al.n - 1, Math.max(0, i));
        // (a portal under a survey plaza: its rim is the plaza's paving at its surveyed level)
        for (const pl of this.plazas)
          if (pl.level && inPolygon(pl.area, w.al.x[k], w.al.z[k]))
            return pl.level(w.al.x[k], w.al.z[k]);
        const off = Math.max(w.sec.footL, w.sec.footR) + 8;
        let best = -Infinity;
        for (const sg of [1, -1]) {
          const px = w.al.x[k] + w.al.tz[k] * off * sg;
          const pz = w.al.z[k] - w.al.tx[k] * off * sg;
          best = Math.max(best, this.natural(px, pz));
        }
        return best;
      };
      const [r0, r1] = this.roofLevels.get(w.id) ?? [rim(i0 - 4), rim(i1 + 4)];
      for (let i = i0; i <= i1; i++) {
        const f = (i - i0) / Math.max(1, i1 - i0);
        const roof = b[i] + w.tpl.clearance + 0.4 + SLAB;
        w.slab[i] = Math.max(roof, r0 + (r1 - r0) * f);
      }
    }
  }

  /**
   * `carvedLand`: a side way's land profile (`base`) eased onto the stage road's where its pavement edge lies within
   * BESIDE_FULL of the stage road's (gone by BESIDE_FADE): one roadbed, the paving between at one level (`plainSide`).
   */
  private besideStage(base: Float64Array[]): void {
    const st = this.stage;
    const near = new Map<number, Projection>();
    for (const w of this.ways) {
      if (w.stage || w.tpl.footpath || w.tpl.pave === 'terrain') continue;
      const { n, x, z } = w.al;
      const b = base[w.index];
      const pave = Math.max(w.sec.paveL, w.sec.paveR);
      const target = new Float64Array(n);
      const wt = new Float64Array(n);
      const gaps = new Float64Array(n).fill(Infinity);
      // (a lane paved on to the stage road, `plainSide`, rides at its level further out: its whole run beside it)
      const plain =
        this.plainSides.has(`${w.id}/0`) || this.plainSides.has(`${w.id}/1`);
      const full = plain ? BESIDE_PLAIN : BESIDE_FULL;
      const fade = plain
        ? BESIDE_PLAIN + BESIDE_FADE - BESIDE_FULL
        : BESIDE_FADE;
      let any = false;
      for (let i = 0; i < n; i++) {
        this.nearLines(
          x[i],
          z[i],
          pave + st.sec.paveL + BESIDE_LINK + 2,
          near,
          (q) => !q.stage,
        );
        const p = near.get(st.index);
        if (!p) continue;
        const ps = p.t >= 0 ? st.sec.paveL : st.sec.paveR;
        const gap =
          Math.abs(p.t) - ps * scaleAt(st, p.i, p.f, p.t >= 0 ? 0 : 1) - pave;
        gaps[i] = gap;
        const k = Math.min(p.i + 1, base[st.index].length - 1);
        target[i] =
          base[st.index][p.i] + (base[st.index][k] - base[st.index][p.i]) * p.f;
        wt[i] = 1 - smoothstep(full, fade, gap);
        if (wt[i] > 0) any = true;
      }
      // (a short link of a junction beside the stage road, within BESIDE_LINK of it all along: all at its level)
      if (
        w.al.length <= BESIDE_LINK_LEN &&
        gaps.every((g) => g <= BESIDE_LINK)
      ) {
        wt.fill(1);
        any = true;
      }
      if (!any) continue;
      for (let i = 0; i < n; i++) b[i] += (target[i] - b[i]) * wt[i];
      smooth1d(b, Math.max(1, 4 / STEP));
    }
  }

  private profiles(pins: Map<number, number>): void {
    this.spotOwners();
    const base: Float64Array[] = [];
    // (each way's surveyed heights - lidar spots on its pavement or its deck's top - by sample, NaN where none)
    const seen: Float64Array[] = [];
    for (const w of this.ways) {
      const { n, x, z } = w.al;
      const raw = new Float64Array(n);
      const valid: boolean[] = [];
      for (let i = 0; i < n; i++) {
        raw[i] = this.natural(x[i], z[i]);
        // (the land over a bore - the street on its roof - is not its floor either: the floor joins the open ends)
        valid.push(w.st[i] !== ST_DECK && w.st[i] !== ST_TUNNEL);
      }
      // the land under the lower way's footprint at a crossing is not this way's ground either (the bare-earth DEM
      // has no bridges: an upper way sagged into the cut it spans)
      for (const c of this.crossings) {
        if (c.upper !== w) continue;
        const half =
          (Math.max(c.lower.sec.footL, c.lower.sec.footR) + 3) / c.sin;
        for (let i = 0; i < n; i++)
          if (Math.abs(w.al.s[i] - c.sU) < half) valid[i] = false;
      }
      // (a way's own decks: their lidar top, `network_survey.py` lidar deck spots, is the deck's height)
      const deck = valid.map((v, i) => !v && w.st[i] !== ST_TUNNEL);
      const got = new Float64Array(n).fill(NaN);
      this.surveyHeights(w, raw, valid, deck, got);
      seen.push(got);
      surveyGaps(w.al.s, raw, valid, got);
      fillInvalid(raw, valid);
      if (w.stage) this.debug.raw = raw.slice();
      // the designed profile: tangents + vertical curves fitted to the land within the class's tolerance
      const tol = w.tpl.tolerance ?? profileTol(w.tpl.rank);
      const design = (r: Float64Array, s: Float64Array) => {
        // (a footpath lies on the land, `Template.footpath`: smoothed over a few metres, no designed grade line that
        // cuts a trench through every rise)
        if (w.tpl.footpath) {
          smooth1d(r, Math.max(1, FOOT_SMOOTH / STEP));
          return r;
        }
        // (on carved land, `carvedLand`, a side way keeps within LAND_HOLD of it as the map's v1 paths lie on it: the
        // grade line, but never a trench cut up a hillside - Vodno's start street - nor a bank built over a dip)
        const land = this.carvedLand && !w.stage ? r.slice() : undefined;
        smooth1d(r, Math.max(1, 12 / STEP));
        const out = designProfile(
          r,
          s,
          tol,
          w.tpl.maxGrade,
          w.tpl.smoothing,
          w.tpl.smoothing / 6,
        );
        if (!land) return out;
        smooth1d(land, Math.max(1, LAND_SMOOTH / STEP));
        for (let i = 0; i < out.length; i++)
          out[i] =
            land[i] +
            Math.max(-LAND_HOLD, Math.min(LAND_HOLD, out[i] - land[i]));
        smooth1d(out, Math.max(1, 4 / STEP));
        return out;
      };
      // the stage road on its surveyed ground (lidar spot heights the whole way): the fitted tangents and vertical
      // curves hang below a crest and stand over a sag the survey has (Woodhaven Blvd deck: 0.8 m); the residual to the
      // survey, smoothed over RESIDUAL_WINDOW m, is added back
      const fit = (r: Float64Array, s: Float64Array) => {
        const src = r.slice();
        const out = design(r, s);
        if (!w.stage) return out;
        const d = new Float64Array(out.length);
        for (let k = 0; k < 2; k++) {
          for (let i = 0; i < d.length; i++) d[i] = src[i] - out[i];
          smooth1d(d, Math.max(1, RESIDUAL_WINDOW / STEP));
          for (let i = 0; i < d.length; i++) out[i] += d[i];
        }
        return gradeCap(out, s, w.tpl.maxGrade);
      };
      // the stage's run-out is a piece of its own from the route's end on: the fit is global (its PVIs follow the
      // ends), so the route before it - the Queens Blvd tunnel - keeps the profile it was designed with
      if (w.relief) {
        // a surveyed stage: the measured height line itself, no design fit (its crests, dips and bumps are the road)
        const { r, k, y0 } = w.relief;
        base.push(Float64Array.from(w.al.s, (sv) => y0 + r.height(sv * k)));
        continue;
      }
      // the kept stage road (`stageKept`): the v1 road's line, its crown on top at the centre (`crossSlopes`)
      if (w.stage && this.kept) {
        const road = this.kept;
        base.push(
          Float64Array.from(w.al.s, (sv) => road.at(sv).y + road.def.crown),
        );
        continue;
      }
      const m = w.stage ? this.runoutFrom : n;
      if (m < n - 1) {
        const main = fit(raw.slice(0, m + 1), w.al.s.slice(0, m + 1));
        const tail = fit(raw.slice(m), w.al.s.slice(m));
        const out = new Float64Array(n);
        out.set(main);
        // (the tail starts at the main piece's end height and eases into its own fit over RUNOUT_EASE m)
        const d0 = main[m] - tail[0];
        for (let k = 1; k < tail.length; k++)
          out[m + k] =
            tail[k] +
            d0 * (1 - smoothstep(0, RUNOUT_EASE, w.al.s[m + k] - w.al.s[m]));
        base.push(out);
      } else base.push(fit(raw, w.al.s));
    }
    // on carved land a side way close beside the stage road rides at its level, not down the bank or fill beside it
    // (Vodno's big hairpin: the outer lanes and their links are one roadbed with the stage road)
    // (not under `stageKept`: a lane there runs where the v1 map had it)
    if (this.carvedLand && !this.kept) this.besideStage(base);
    // the stage road's other carriageway: the stage road's land profile at the same station
    for (const w of this.ways)
      if (w.corr) this.coupleTo(w, base[w.index], base[0]);
    // Tunnel slabs: the street level at the portals' rims, never below the roof.
    for (const w of this.ways)
      if (w.st.includes(ST_TUNNEL)) this.tunnelSlab(w, base[w.index]);
    // (where the survey measured the upper way's deck top, the structure stands as built: its own clearance over the
    // lower way's profile, never less than SURVEYED_CLEARANCE_MIN under the deck)
    const need = (c: Crossing) => {
      const t = c.lower.tpl.clearance + DECK_DEPTH + 0.2;
      const yu = nearestOf(c.upper.al, seen[c.upper.index], c.sU);
      if (
        !Number.isFinite(yu) ||
        c.upper.st[sampleAt(c.upper.al, c.sU)] !== ST_DECK
      )
        return t;
      const yl = valueAt(c.lower.al, base[c.lower.index], c.sL);
      return Math.min(
        t,
        Math.max(yu - yl - SURVEYED_SLACK, SURVEYED_CLEARANCE_MIN + DECK_DEPTH),
      );
    };
    // How far a way can rise / drop at `s` with its (pinned) ends held: the grade cone from each junction end.
    const reach = (w: Way, s: number) => {
      const g = w.tpl.maxGrade * 0.85;
      const n0 = this.nodes.get(w.nodes[0]);
      const n1 = this.nodes.get(w.nodes[1]);
      let r = Infinity;
      if (n0 && n0.kind !== 'end') r = Math.min(r, s * g);
      if (n1 && n1.kind !== 'end') r = Math.min(r, (w.al.length - s) * g);
      return r;
    };
    // Clearances at crossings on the land profiles: the upper way rises as far as its ends allow, the lower one dips
    // for the rest (the stage road too - it is never lifted for a street).
    const dips: Dip[] = [];
    // (bores dipped under the stage road: their roof slab is set again on the final profile)
    const stageSlabs = new Set<Way>();
    this.debug.base = base;
    this.debug.dips = dips;
    this.plazaDips(base, dips);
    // the stage road is never lifted for a street: a bore under it dips until its roof carries the stage, before any
    // other road is fitted onto that roof
    for (const c of this.crossings) {
      if (!c.overSlab || !c.upper.stage) continue;
      const U = c.upper;
      const L = c.lower;
      const d: Dip = {
        w: L,
        s: c.sL,
        y: valueAt(U.al, base[U.index], c.sU) - (L.tpl.clearance + 0.4 + SLAB),
        flat: (Math.max(U.sec.footL, U.sec.footR) + 4) / c.sin,
        g: Math.min(0.06, L.tpl.maxGrade),
        mode: 'down',
      };
      shape(L.al, base[L.index], d.s, d.y, d.flat, d.g, d.mode);
      this.tunnelSlab(L, base[L.index]);
      this.stageRoof(L, base[L.index], (U2) => base[U2.index]);
      dips.push(d);
      stageSlabs.add(L);
    }
    for (let pass = 0; pass < 2; pass++)
      for (const c of this.crossings) {
        const U = c.upper;
        const L = c.lower;
        const bu = base[U.index];
        const bl = base[L.index];
        const yu = valueAt(U.al, bu, c.sU);
        const yl = valueAt(L.al, bl, c.sL);
        if (c.overSlab && U.stage) continue;
        if (c.overSlab) {
          const slab = valueAt(L.al, L.slab!, c.sL);
          const flat = (Math.max(L.sec.footL, L.sec.footR) + 4) / c.sin;
          const d: Dip = {
            w: U,
            s: c.sU,
            y: slab,
            flat,
            g: U.tpl.maxGrade * 0.8,
            mode: 'force',
          };
          shape(U.al, bu, d.s, d.y, d.flat, d.g, d.mode);
          if (pass === 1) dips.push(d);
          continue;
        }
        const deficit = need(c) - (yu - yl);
        if (deficit <= 0) continue;
        const flatL = (Math.max(U.sec.footL, U.sec.footR) + 2) / c.sin;
        const flatU = (Math.max(L.sec.footL, L.sec.footR) + 3) / c.sin;
        let up = 0;
        if (!U.stage && (L.stage || L.tpl.rank > U.tpl.rank))
          up = Math.min(deficit, Math.max(0, reach(U, c.sU)));
        const down = deficit - up;
        if (up > 0) {
          const d: Dip = {
            w: U,
            s: c.sU,
            y: yu + up,
            flat: flatU,
            g: Math.min(0.06, U.tpl.maxGrade),
            mode: 'up',
          };
          shape(U.al, bu, d.s, d.y, d.flat, d.g, d.mode);
          dips.push(d);
        }
        if (down > 0) {
          const d: Dip = {
            w: L,
            s: c.sL,
            y: yl - down,
            flat: flatL,
            g: L.stage
              ? 0.035
              : (L.tpl.dipGrade ?? Math.min(0.06, L.tpl.maxGrade)),
            mode: 'down',
          };
          shape(L.al, bl, d.s, d.y, d.flat, d.g, d.mode);
          dips.push(d);
        }
      }
    // (the map's own heights of a road at stations along it)
    for (const w of this.ways) {
      const at = this.heldHeights.get(w.id) ?? [];
      const hold = (s: number, y: number) =>
        dips.push({ w, s, y, flat: 0, g: w.tpl.maxGrade * 0.8, mode: 'force' });
      at.forEach(([s, y], k) => {
        const [s0, y0] = at[Math.max(0, k - 1)];
        for (const sv of w.al.s)
          if (sv > s0 && sv < s)
            hold(sv, y0 + ((y - y0) * (sv - s0)) / (s - s0));
        hold(s, y);
      });
    }
    // The stage road's dips get vertical curves (smoothed, then held at the required depth again).
    // (only around them: the rest of the stage keeps its fit to the survey)
    {
      const b = base[0];
      const al = this.stage.al;
      const near = new Float64Array(al.n);
      for (const d of dips)
        if (d.w.stage)
          for (let i = 0; i < al.n; i++) {
            const e = Math.abs(al.s[i] - d.s) - d.flat;
            near[i] = Math.max(
              near[i],
              1 - smoothstep(DIP_CURVE_REACH * 0.5, DIP_CURVE_REACH, e),
            );
          }
      const eased = (r: number) => {
        const sm = b.slice();
        smooth1d(sm, r / STEP);
        for (let i = 0; i < al.n; i++) b[i] += (sm[i] - b[i]) * near[i];
        for (const d of dips)
          if (d.w.stage) shape(d.w.al, b, d.s, d.y, d.flat, d.g, d.mode);
      };
      eased(40);
      eased(16);
    }
    // Node heights, final profiles; crossings re-checked on the final profiles push the junction heights (a street
    // dipping under a deck takes the junction beside it down with it), a few rounds.
    const floor = new Map<number, number>();
    const ceil = new Map<number, number>();
    for (let round = 0; round < 6; round++) {
      this.nodeHeights(base, pins, floor, ceil);
      for (const w of this.ways) this.finalProfile(w, base[w.index]);
      // (the kept stage road: its own heights, so the side roads meet it)
      if (this.kept) this.stage.y.set(base[this.stage.index]);
      for (const d of dips)
        if (!d.w.stage) shape(d.w.al, d.w.y, d.s, d.y, d.flat, d.g, d.mode);
      let moved = false;
      const limit = (
        w: Way,
        s: number,
        target: number,
        kind: 'floor' | 'ceil',
        g = w.tpl.maxGrade * 0.85,
        flat = 0,
      ) => {
        const ends: [number, number][] = [
          [w.nodes[0], Math.max(0, s - flat)],
          [w.nodes[1], Math.max(0, w.al.length - s - flat)],
        ];
        for (const [nid, dist] of ends) {
          const node = this.nodes.get(nid);
          if (
            !node ||
            node.kind === 'end' ||
            node.kind === 'stage' ||
            pins.has(nid)
          )
            continue;
          if (kind === 'ceil') {
            const v = target + g * dist;
            if (v < (ceil.get(nid) ?? Infinity) - 0.05) {
              ceil.set(nid, v);
              moved = true;
            }
          } else {
            const v = target - g * dist;
            if (v > (floor.get(nid) ?? -Infinity) + 0.05) {
              floor.set(nid, v);
              moved = true;
            }
          }
        }
      };
      // a street's dip ramp holds its junction ends too (the ramp is steeper than the land: a node left above it
      // would meet the dipped arm metres lower than the others)
      for (const d of dips)
        if (!d.w.stage && d.mode !== 'force')
          limit(
            d.w,
            d.s,
            d.y,
            d.mode === 'down' ? 'ceil' : 'floor',
            d.g,
            d.flat,
          );
      for (const c of this.crossings) {
        const U = c.upper;
        const L = c.lower;
        const yu = valueAt(U.al, U.y, c.sU);
        const yl = valueAt(L.al, L.y, c.sL);
        if (c.overSlab && U.stage) {
          // (the bore's roof under the stage road's final profile)
          const y = yu - (L.tpl.clearance + 0.4 + SLAB);
          if (yl > y + 0.05) {
            dips.push({
              w: L,
              s: c.sL,
              y,
              flat: (Math.max(U.sec.footL, U.sec.footR) + 4) / c.sin,
              g: Math.min(0.06, L.tpl.maxGrade),
              mode: 'down',
            });
            limit(L, c.sL, y, 'ceil');
            moved = true;
          }
          continue;
        }
        if (c.overSlab) {
          const slab = valueAt(L.al, L.slab!, c.sL);
          if (Math.abs(yu - slab) > 0.3) {
            limit(U, c.sU, slab, 'floor');
            limit(U, c.sU, slab, 'ceil');
          }
          continue;
        }
        if (yu - yl >= need(c) - 0.05) continue;
        const deficit = need(c) - (yu - yl);
        if (!L.stage) {
          // the lower way dips deeper (its land profile was set before the junctions moved the upper one) and its
          // junctions follow; the upper way's junctions are kept from pulling it down
          const flat = (Math.max(U.sec.footL, U.sec.footR) + 2) / c.sin;
          dips.push({
            w: L,
            s: c.sL,
            y: yl - deficit,
            flat,
            g: Math.min(0.06, L.tpl.maxGrade),
            mode: 'down',
          });
          limit(L, c.sL, yl - deficit, 'ceil');
          if (!U.stage) limit(U, c.sU, yu, 'floor');
          moved = true;
        } else limit(U, c.sU, yl + need(c), 'floor');
      }
      if (!moved) break;
    }
    for (const w of stageSlabs) {
      this.tunnelSlab(w, w.y);
      this.stageRoof(w, w.y, (U2) => U2.y);
    }
  }

  /**
   * `NetworkDef.levelForks`: each fork's two ways on the mean of their heights at the same distance from the node, past
   * the longer cut, then eased into their own. Never the stage road, a deck or a bore.
   */
  private levelForks(): void {
    for (const j of this.junctions) {
      if (j.mouth || j.plaza) continue;
      for (let p = 0; p < j.arms.length; p++)
        for (let q = p + 1; q < j.arms.length; q++) {
          const pair = [j.arms[p], j.arms[q]];
          const [a, b] = pair;
          if (a.node !== b.node || a.way === b.way) continue;
          if (a.dx * b.dx + a.dz * b.dz < FORK_COS) continue;
          if (pair.some((o) => o.way.stage || o.way.tpl.footpath)) continue;
          for (const o of pair) this.forked.add(o.way);
          const full = Math.max(a.cut, b.cut) + FORK_PAST;
          const at = (o: JunctionArm, y: Float64Array, d: number) =>
            valueAt(o.way.al, y, o.atEnd ? o.way.al.length - d : d);
          const old = pair.map((o) => Float64Array.from(o.way.y));
          // (the longer the ease the gentler: the first one that keeps both ways within their own steepest grade)
          for (const ease of FORK_EASES) {
            let steep = false;
            pair.forEach((o, k) => {
              const { al, y, st } = o.way;
              // (short of its far end: that junction keeps its height)
              const far = al.length - (o.atEnd ? o.way.cut0 : o.way.cut1);
              const end = Math.max(full + 1, Math.min(full + ease, far));
              y.set(old[k]);
              for (let i = 0; i < al.n; i++) {
                const d = o.atEnd ? al.length - al.s[i] : al.s[i];
                if (d >= end || st[i] !== ST_GROUND) continue;
                const other = at(pair[1 - k], old[1 - k], d);
                y[i] +=
                  ((other - old[k][i]) / 2) * (1 - smoothstep(full, end, d));
              }
              const g = (v: Float64Array) => {
                let m = 0;
                for (let i = 1; i < al.n; i++)
                  m = Math.max(
                    m,
                    Math.abs(v[i] - v[i - 1]) / (al.s[i] - al.s[i - 1]),
                  );
                return m;
              };
              if (g(y) > Math.max(o.way.tpl.maxGrade, g(old[k])) + 1e-6)
                steep = true;
            });
            if (!steep) break;
          }
        }
    }
  }

  /** Junction / joint heights: the dominant arms' land height there, kept within the crossing limits and pins. */
  private nodeHeights(
    base: Float64Array[],
    pins: Map<number, number>,
    floor: Map<number, number>,
    ceil: Map<number, number>,
  ): void {
    const stage = this.stage;
    // (nodes on the stage road's profile: the stage's own and its other carriageway's)
    const onStage = new Set<NetNode>();
    for (const node of this.nodes.values()) {
      if (!node.ends.length) continue;
      if (pins.has(node.id)) {
        node.h = pins.get(node.id)!;
        continue;
      }
      if (node.kind === 'stage') {
        node.h = valueAt(stage.al, base[0], node.stage);
        continue;
      }
      if (this.stageRunOn.has(node.id)) {
        node.h = valueAt(stage.al, base[0], this.stageRunOn.get(node.id)!);
        continue;
      }
      let rank = -1;
      for (const e of node.ends) rank = Math.max(rank, e.way.tpl.rank);
      let sum = 0;
      let cnt = 0;
      let corrSt = NaN;
      let corrRise = 0;
      for (const e of node.ends) {
        if (e.way.tpl.rank !== rank) continue;
        const b = base[e.way.index];
        sum += e.atEnd ? b[b.length - 1] : b[0];
        cnt++;
        // (the station of its end sample, or of one just before it: the end itself can fall past the corridor's line)
        const corr = e.way.corr;
        if (corr)
          for (let k = 0; k < CORR_END_LOOK && Number.isNaN(corrSt); k++) {
            const j = e.atEnd ? b.length - 1 - k : k;
            const c = corr[j];
            if (c !== undefined && !Number.isNaN(c)) {
              corrSt = c;
              corrRise = this.rises.get(e.way)?.[j] ?? 0;
            }
          }
      }
      node.h = cnt ? sum / cnt : 0;
      // a node of the stage road's other carriageway sits on the stage road's profile at that station (and its surveyed
      // height over it, `corridorRise`)
      if (!Number.isNaN(corrSt)) {
        node.h = valueAt(stage.al, base[0], corrSt) + corrRise;
        onStage.add(node);
      }
      const f = floor.get(node.id);
      const c = ceil.get(node.id);
      if (f !== undefined) node.h = Math.max(node.h, f);
      if (c !== undefined) node.h = Math.min(node.h, c);
    }
    // Neighbouring nodes on a short edge: never steeper between them than the way allows (two junctions 6 m apart got
    // their heights from different arms and stood a metre apart).
    const held = (n: NetNode) =>
      n.kind === 'stage' ||
      onStage.has(n) ||
      pins.has(n.id) ||
      floor.has(n.id) ||
      ceil.has(n.id);
    for (let pass = 0; pass < 6; pass++)
      for (const w of this.ways) {
        if (w.stage) continue;
        const a = this.nodes.get(w.nodes[0]);
        const b = this.nodes.get(w.nodes[1]);
        if (!a || !b || a === b || a.kind === 'end' || b.kind === 'end')
          continue;
        const lim =
          w.tpl.maxGrade *
          0.8 *
          Math.max(1, w.al.length - (w.cut0 + w.cut1) * 0.5);
        const d = b.h - a.h;
        if (Math.abs(d) <= lim) continue;
        const fix = (Math.abs(d) - lim) * Math.sign(d);
        const aFixed = held(a);
        const bFixed = held(b);
        if (aFixed && !bFixed) b.h -= fix;
        else if (bFixed && !aFixed) a.h += fix;
        else if (!aFixed) {
          a.h += fix / 2;
          b.h -= fix / 2;
        }
      }
  }

  /** A way's height line: its land profile eased to its end nodes' heights, grade-limited with the ends held. */
  private finalProfile(w: Way, b: Float64Array): void {
    if (w.stage) {
      w.y.set(b);
      return;
    }
    const n0 = this.nodes.get(w.nodes[0]);
    const n1 = this.nodes.get(w.nodes[1]);
    const L = w.al.length;
    const d0 = n0 && n0.kind !== 'end' ? n0.h - b[0] : 0;
    const d1 = n1 && n1.kind !== 'end' ? n1.h - b[b.length - 1] : 0;
    const g = w.tpl.maxGrade * 0.6;
    const e0 = Math.min(L, Math.max(20, Math.abs(d0) / g));
    const e1 = Math.min(L, Math.max(20, Math.abs(d1) / g));
    for (let i = 0; i < w.al.n; i++) {
      const s = w.al.s[i];
      const w0 = 1 - smoothstep(0, e0, s);
      const w1 = smoothstep(L - e1, L, s);
      const sum = w0 + w1;
      const k = sum > 1 ? 1 / sum : 1;
      w.y[i] = b[i] + (d0 * w0 + d1 * w1) * k;
    }
    pinnedGrade(
      w.y,
      w.al.s,
      w.tpl.maxGrade * 1.05,
      !!n0 && n0.kind !== 'end',
      !!n1 && n1.kind !== 'end',
    );
  }

  private crossSlopes(): void {
    for (const w of this.ways) {
      const { n, k, s } = w.al;
      const L = w.al.length;
      const a = w.a;
      const c = w.c;
      if (w.relief) {
        // the measured fall of each half: left y - fL u, right y - fR u (a + c = fR, c - a = fL)
        const { r, k: sk } = w.relief;
        for (let i = 0; i < n; i++) {
          const fl = r.fallLeft(s[i] * sk);
          const fr = r.fallRight(s[i] * sk);
          a[i] = (fr - fl) / 2;
          c[i] = (fr + fl) / 2;
        }
        continue;
      }
      if (w.stage && this.kept) {
        // (the v1 crown: the centre over the edges by `RoadDef.crown`)
        const road = this.kept;
        for (let i = 0; i < n; i++) {
          a[i] = 0;
          c[i] = road.def.crown / road.at(s[i]).halfWidth;
        }
        continue;
      }
      // the surveyed slope where the lidar has it (`NetworkDef.falls`), NaN elsewhere
      const sv = w.sec.oneway ? this.surveyFalls(w) : undefined;
      const n0 = this.nodes.get(w.nodes[0]);
      const n1 = this.nodes.get(w.nodes[1]);
      // (a joint with the survey on both sides of it carries the slope through: one carriageway, split in two pieces)
      const flatAt = (nd: typeof n0, i: number) =>
        !!nd &&
        (nd.kind === 'junction' ||
          (nd.kind === 'joint' && !(sv && !Number.isNaN(sv[i]))));
      const flat0 = flatAt(n0, 0);
      const flat1 = flatAt(n1, n - 1);
      const flatNear = (sv: number) => {
        // flat into junctions / joints: crossfall fades out over the last 18 m before the junction polygon
        let f = 1;
        if (flat0) f = Math.min(f, smoothstep(w.cut0, w.cut0 + 18, sv));
        if (flat1) f = Math.min(f, smoothstep(w.cut1, w.cut1 + 18, L - sv));
        return f;
      };
      if (!w.sec.oneway && w.tpl.twoWayBank && w.tpl.bank > 0) {
        // a two-way road's superelevation (`twoWayBank`): the outer half's crown turns up to level with the inner one
        // (crown left = CROWN - e), then the whole pavement leans e to the inside of the bend (k > 0: the left)
        for (let i = 0; i < n; i++) {
          const e = Math.min(w.tpl.bank, Math.abs(k[i]) * BANK_PER_CURVE);
          a[i] = k[i] > 0 ? -e : e;
          c[i] = Math.max(0, CROWN - e);
        }
        smooth1d(a, Math.max(1, BANK_RUNOFF / STEP));
        smooth1d(c, Math.max(1, BANK_RUNOFF / STEP));
        for (let i = 0; i < n; i++) {
          const f = flatNear(s[i]);
          a[i] *= f;
          c[i] = CROWN + (c[i] - CROWN) * f;
        }
        continue;
      }
      if (!w.sec.oneway) {
        for (let i = 0; i < n; i++) c[i] = CROWN * flatNear(s[i]);
        continue;
      }
      const bank = w.tpl.bank;
      for (let i = 0; i < n; i++) {
        let v = 0.015;
        if (bank > 0) {
          const e = Math.min(bank, Math.abs(k[i]) * BANK_PER_CURVE);
          if (k[i] > 0) v = e > 0.015 ? -e : 0.015 - e * 2;
          else v = Math.max(0.015, e);
        }
        a[i] = v;
      }
      smooth1d(a, Math.max(1, BANK_RUNOFF / STEP));
      if (sv) {
        // the survey where it lies, eased into the rule over FALL_EASE m at its gaps (decks, tunnels, past its ends)
        const fill = new Float64Array(n).fill(NaN);
        const dist = new Float64Array(n).fill(Infinity);
        for (let pass = 0; pass < 2; pass++)
          for (let j = 0; j < n; j++) {
            const i = pass === 0 ? j : n - 1 - j;
            if (!Number.isNaN(sv[i])) {
              fill[i] = sv[i];
              dist[i] = 0;
              continue;
            }
            const p = pass === 0 ? i - 1 : i + 1;
            if (p < 0 || p >= n) continue;
            const d = dist[p] + Math.abs(s[i] - s[p]);
            if (d < dist[i]) {
              dist[i] = d;
              fill[i] = fill[p];
            }
          }
        for (let i = 0; i < n; i++)
          if (!Number.isNaN(fill[i]))
            a[i] += (fill[i] - a[i]) * (1 - smoothstep(0, FALL_EASE, dist[i]));
        smooth1d(a, Math.max(1, FALL_SMOOTH / STEP));
      }
      for (let i = 0; i < n; i++) a[i] *= flatNear(s[i]);
    }
    this.runOnSlopes();
  }

  /**
   * A paved side road teeing into an at-grade stage road aslant and on a slope: its end's two corners take the stage
   * edge's height, each by how near that edge it is. Its own profile starts at the node's height, so on the uphill
   * corner it lay 13 cm under the edge it left (Glasbach's ridge junction): a step under the wheels.
   */
  private meetStageEdges(): void {
    const st = this.stage;
    if (!st.tpl.atGrade) return;
    const ends = new Set<string>();
    for (const node of this.nodes.values()) {
      const station =
        node.stage >= 0 ? node.stage : this.stageRunOn.get(node.id);
      if (station === undefined) continue;
      for (const e of node.ends) {
        const w = e.way;
        if (w.stage || w.internal || w.relief || w.tpl.footpath) continue;
        // (a gravel or earth track's mouth lies on the ground: left to it)
        if (UNPAVED_MOUTH.has(w.tpl.pave)) continue;
        if (e.atEnd ? w.merge1 : w.merge0) continue;
        if (this.sideMouths && this.leavesStage(node, e)) continue;
        if (this.onwardAt(node, e) >= 0) continue;
        const key = `${w.index} ${e.atEnd}`;
        if (ends.has(key)) continue;
        ends.add(key);
        this.meetStageEdge(w, e.atEnd, station);
      }
    }
  }

  private meetStageEdge(w: Way, atEnd: boolean, station: number): void {
    const st = this.stage;
    const { al } = st;
    const mid = sampleAt(al, station);
    const L = w.al.length;
    const cut = atEnd ? w.cut1 : w.cut0;
    const { paveL, paveR } = w.sec;
    // how far (x, z) is off the stage's edge and how far that edge's height is above `h` there
    const toEdge = (x: number, z: number, h: number): [number, number] => {
      let k = mid;
      let best = Infinity;
      for (let j = Math.max(0, mid - 20); j < Math.min(al.n, mid + 21); j++) {
        const d = (al.x[j] - x) ** 2 + (al.z[j] - z) ** 2;
        if (d < best) {
          best = d;
          k = j;
        }
      }
      const ds = (x - al.x[k]) * al.tx[k] + (z - al.z[k]) * al.tz[k];
      const t = (x - al.x[k]) * al.tz[k] - (z - al.z[k]) * al.tx[k];
      let i = k;
      let f = 0;
      if (ds < 0 && k > 0) {
        i = k - 1;
        f = 1 + Math.max(-1, ds / (al.s[k] - al.s[i]));
      } else if (ds > 0 && k < al.n - 1)
        f = Math.min(1, ds / (al.s[k + 1] - al.s[k]));
      const half = (t >= 0 ? st.sec.paveL : st.sec.paveR) * scaleAt(st, i, f);
      // (past either end of the stage road, the distance on along it too)
      const past =
        k === 0 ? Math.max(0, -ds) : k === al.n - 1 ? Math.max(0, ds) : 0;
      const off = Math.hypot(Math.max(0, Math.abs(t) - half), past);
      const edge = this.surfaceAt(st, i, f, Math.max(-half, Math.min(half, t)));
      return [off, edge - h];
    };
    // one corner's lift where the way's centre line is at (x, z) heading (tx, tz), its surface `h` there
    const lift = (i: number, f: number, t: number): number => {
      const j = i + 1 < w.al.n ? i + 1 : i;
      const at = (v: ArrayLike<number>) => v[i] + (v[j] - v[i]) * f;
      const [off, dh] = toEdge(
        at(w.al.x) + at(w.al.tz) * t,
        at(w.al.z) - at(w.al.tx) * t,
        this.surfaceAt(w, i, f, t),
      );
      return dh * smoothstep(TEE_BLEND, 0, off);
    };
    const c = sampleAt(w.al, atEnd ? L - cut : cut);
    const cf = Math.min(
      1,
      Math.max(
        0,
        ((atEnd ? L - cut : cut) - w.al.s[c]) /
          (w.al.s[c + 1] - w.al.s[c] || 1),
      ),
    );
    // each corner: up to the cut the edge's own height, past it the step at the cut eased out along the way, gently
    // enough for its grade
    const sides = [paveL, -paveR].map((t) => {
      const step = lift(c, cf, t);
      const land = Math.min(
        MOUTH_LANDING_MAX,
        Math.max(MOUTH_LANDING, Math.abs(step) / TEE_GRADE),
      );
      return { t, step, land };
    });
    const [dl, dr] = sides.map(({ t, step, land }) =>
      Float64Array.from(w.al.s, (sv, i) => {
        const d = (atEnd ? L - sv : sv) - cut;
        if (d <= 0) return d > -TEE_REACH ? lift(i, 0, t) : 0;
        return step * (1 - smoothstep(0, land, d));
      }),
    );
    for (let i = 0; i < w.al.n; i++) {
      const da = (dl[i] - dr[i]) / (paveL + paveR);
      w.a[i] += da;
      w.y[i] += dl[i] - da * paveL;
    }
  }

  /**
   * A country road's run-on (`alignRunOns`) meets the stage at the stage's own cross slope, eased into its own over
   * RUN_ON_FALL m: flat at the joint it stood up to 10 cm proud of a stage edge, a crack across the road.
   */
  private runOnSlopes(): void {
    const st = this.stage;
    for (const [e, station] of this.runOnEnds()) {
      const k = station > 0 ? st.al.n - 1 : 0;
      const w = e.way;
      const { n, s } = w.al;
      const L = w.al.length;
      const j = e.atEnd ? n - 1 : 0;
      // (the same way round as the stage, or reversed: + = left higher on each)
      const sg =
        w.al.tx[j] * st.al.tx[k] + w.al.tz[j] * st.al.tz[k] >= 0 ? 1 : -1;
      const aj = st.a[k] * sg;
      const cj = st.c[k];
      for (let i = 0; i < n; i++) {
        const d = e.atEnd ? L - s[i] : s[i];
        const f = 1 - smoothstep(0, RUN_ON_FALL, d);
        w.a[i] += (aj - w.a[i]) * f;
        w.c[i] += (cj - w.c[i]) * f;
      }
    }
  }

  /** Way w's surveyed cross slope per sample (`NetworkDef.falls`, + = left higher), NaN where no point lies beside it. */
  private surveyFalls(w: Way): Float64Array | undefined {
    const F = this.falls;
    if (!F) return undefined;
    const { n, x, z, tx, tz } = w.al;
    const out = new Float64Array(n).fill(NaN);
    let any = false;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let wt = 0;
      for (const j of F.grid.at(x[i], z[i])) {
        const o = j * 5;
        const dx = F.pts[o] - x[i];
        const dz = F.pts[o + 1] - z[i];
        const d2 = dx * dx + dz * dz;
        if (d2 > FALL_REACH * FALL_REACH) continue;
        const dot = F.pts[o + 2] * tx[i] + F.pts[o + 3] * tz[i];
        if (Math.abs(dot) < FALL_COS) continue;
        const q = 1 / (d2 + 1);
        sum += Math.sign(dot) * F.pts[o + 4] * q;
        wt += q;
      }
      if (wt > 0) {
        out[i] = sum / wt;
        any = true;
      }
    }
    return any ? out : undefined;
  }

  // --- walls ------------------------------------------------------------------------------------------------------------

  private readonly levelEnds = new Map<Way, [boolean, boolean]>();

  /** `stageKept`: way `w` ends at a bridge of the v1 map's, or runs on as another way: level to its edges up to there. */
  private endsLevel(w: Way, end: 0 | 1): boolean {
    let at = this.levelEnds.get(w);
    if (!at) {
      const level = (id: number) => {
        const ends = this.nodes.get(id)?.ends ?? [];
        return ends.length < 3 || ends.some((e) => this.onKeptDeck(e.way));
      };
      at = [level(w.nodes[0]), level(w.nodes[1])];
      this.levelEnds.set(w, at);
    }
    return at[end];
  }

  /** Section surface height of way `w` at sample i (+ fraction f) and lateral t (+ left), clamped to the section. */
  surfaceAt(w: Way, i: number, f: number, t: number, phys = false): number {
    if (this.drape && !w.stage) {
      const j = i + 1 < w.al.n ? i + 1 : i;
      const st = w.st[f < 0.5 ? i : j];
      if (st !== ST_DECK && st !== ST_TUNNEL) {
        const { x, z, tx, tz } = w.al;
        const u = worldT(w, i, f, t);
        // (level to its edges along a drop, not at its ends: there it meets the junction's paving on the slope)
        const s = w.al.s[i] + (w.al.s[j] - w.al.s[i]) * f;
        const fromEnd = Math.min(
          this.endsLevel(w, 0) ? Infinity : s - w.cut0,
          this.endsLevel(w, 1) ? Infinity : w.al.length - w.cut1 - s,
        );
        return (
          this.drape(
            x[i] + (x[j] - x[i]) * f + tz[i] * u,
            z[i] + (z[j] - z[i]) * f - tx[i] * u,
            Math.max(0, Math.min(1, fromEnd / LEVEL_EASE)),
          ) + DRAPE_LIFT
        );
      }
    }
    if (w.relief) return this.surveyedAt(w, i, f, t, phys);
    const y = w.y[i] + (w.y[i + 1 < w.al.n ? i + 1 : i] - w.y[i]) * f;
    const a = w.a[i] + (w.a[i + 1 < w.al.n ? i + 1 : i] - w.a[i]) * f;
    const c = w.c[i] + (w.c[i + 1 < w.al.n ? i + 1 : i] - w.c[i]) * f;
    const sec = w.sec;
    const left = t >= 0;
    const pave = left ? sec.paveL : sec.paveR;
    const u = Math.abs(t);
    // cross slope and crown over WORLD metres (a narrowed stage pavement keeps its slopes)
    const kk = scaled(w) ? scaleAt(w, i, f, t >= 0 ? 0 : 1) : 1;
    const pav = (uu: number) => y + (a * (left ? uu : -uu) - c * uu) * kk;
    if (u <= pave) return pav(u);
    const base = pav(pave);
    let acc = pave;
    let h = base;
    for (const e of left ? sec.left : sec.right) {
      const into = Math.min(e.w, u - acc);
      h = base + e.rise + (e.kind === 'sidewalk' ? 0.015 * into : 0);
      if (u <= acc + e.w) return h;
      acc += e.w;
    }
    return h;
  }

  /**
   * `surfaceAt` on a surveyed stage: the survey's height line between the 2 m samples too, its crossfall over world
   * metres, the relief on the gravel (`phys`: as a tyre feels it) and the verge beyond at the edge's height.
   */
  private surveyedAt(
    w: Way,
    i: number,
    f: number,
    t: number,
    phys: boolean,
  ): number {
    const { r, k, y0 } = w.relief!;
    const j = i + 1 < w.al.n ? i + 1 : i;
    const sv = w.al.s[i] + (w.al.s[j] - w.al.s[i]) * f;
    const st = sv * k;
    const a = w.a[i] + (w.a[j] - w.a[i]) * f;
    const c = w.c[i] + (w.c[j] - w.c[i]) * f;
    const sec = w.sec;
    const left = t >= 0;
    const pave = left ? sec.paveL : sec.paveR;
    const kk = scaled(w) ? scaleAt(w, i, f, t >= 0 ? 0 : 1) : 1;
    const u = Math.abs(t);
    // world lateral: the pavement narrowed by kk, the elements beyond it at their own width
    const uw = u <= pave ? u * kk : pave * kk + (u - pave);
    const hw = pave * kk;
    const tw = left ? uw : -uw;
    const y = y0 + r.height(st);
    const fall = a * (left ? 1 : -1) - c;
    return y + fall * Math.min(uw, hw) + r.at(st, tw, hw, phys);
  }

  private wallsOf(
    w: Way,
    surfaceAt: (
      x: number,
      z: number,
      self: Way,
      ref: number,
    ) => number | undefined,
    onRoad: (
      x: number,
      z: number,
      y: number,
      self: Way,
      pad?: number,
    ) => Way | undefined,
    land: (x: number, z: number, self: Way) => number,
  ): void {
    // (a footpath keeps to earth banks: `Template.footpath`; a map's own stage ribbon has its own cuts, `stageRibbon`)
    if (w.internal || w.tpl.footpath || (w.stage && this.stageRibbon)) return;
    const dl = w.tpl.daylight;
    const { n, x, z, tx, tz, s } = w.al;
    const L = w.al.length;
    for (const side of [0, 1] as const) {
      const sg = side === 0 ? 1 : -1;
      const foot = side === 0 ? w.sec.footL : w.sec.footR;
      const type = w.wall[side];
      const top = w.wallTop[side];
      const banned = new Uint8Array(n);
      // samples where the survey has no wall but the cut is too tall for a bank (SURVEY_GAP)
      const gap = new Uint8Array(n);
      // under another way's deck: the underpass wall, up to the deck's soffit over its line (v1 portals.ts
      // `laneWalls`: the abutment faces run along the road beneath, the deck rests on them; never through a skewed
      // deck) - only where this side's wall line runs under the deck: at a skew the deck covers the two sides at
      // different stations, the open stretch of each keeps its own wall
      const underDeck = new Uint8Array(n);
      const soffit = new Float64Array(n).fill(Infinity);
      // (the samples whose wall is an underpass wall up to a soffit)
      const abut = new Uint8Array(n);
      // (the samples of an underpass wall's wing past the deck, below)
      const wing = w.wallWing[side];
      wing.fill(0);
      const near = new Map<number, Projection>();
      // (a deck over the next way of the same road - the carriageway split at a joint node under the deck - covers this
      // way's end too: the crossing names only the way it was found on)
      const joined = (q: Way) =>
        q.nodes.some(
          (id) =>
            id >= 0 &&
            w.nodes.includes(id) &&
            this.nodes.get(id)?.kind === 'joint',
        );
      for (const c of this.crossings) {
        if (c.overSlab || (c.lower !== w && !joined(c.lower))) continue;
        const up = c.upper;
        const half =
          (Math.max(up.sec.footL, up.sec.footR) + 1) / Math.max(c.sin, 0.2);
        for (let i = 0; i < n; i++) {
          if (
            c.lower === w
              ? Math.abs(s[i] - c.sL) >= half
              : Math.hypot(x[i] - c.x, z[i] - c.z) >= half
          )
            continue;
          const lw = worldT(w, i, 0, (foot + wallOff(w, i, side)) * sg);
          const p = this.nearLines(
            x[i] + tz[i] * lw,
            z[i] - tx[i] * lw,
            Math.max(up.sec.footL, up.sec.footR) + 4,
            near,
            (q) => q !== up,
          ).get(up.index);
          if (!p) continue;
          // (out to the structure's own edges where it is wider than the street, map `deckStyles` edges)
          const upFoot = Math.max(
            p.t >= 0 ? up.sec.footL : up.sec.footR,
            this.deckEdges(up)?.[p.t >= 0 ? 0 : 1] ?? 0,
          );
          if (Math.abs(p.t) <= upFoot + 1) underDeck[i] = 1;
        }
      }
      // the soffit over each wall point under a deck: the lowest deck over it, whichever way carries it; a deck running
      // alongside over it (a viaduct, on piers) takes the wall away
      for (let i = 0; i < n; i++) {
        if (!underDeck[i]) continue;
        const lw = worldT(w, i, 0, (foot + wallOff(w, i, side)) * sg);
        const px = x[i] + tz[i] * lw;
        const pz = z[i] - tx[i] * lw;
        for (const [qi, p] of this.nearLines(
          px,
          pz,
          30,
          near,
          (q) => q === w,
        )) {
          const q = this.ways[qi];
          const k = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
          const qFoot = p.t >= 0 ? q.sec.footL : q.sec.footR;
          const qEdge = Math.max(
            qFoot,
            this.deckEdges(q)?.[p.t >= 0 ? 0 : 1] ?? 0,
          );
          if (q.st[k] !== ST_DECK || Math.abs(p.t) > qEdge + 1) continue;
          const h =
            this.surfaceAt(
              q,
              p.i,
              p.f,
              Math.sign(p.t) * Math.min(Math.abs(p.t), qFoot),
            ) - DECK_DEPTH;
          if (h < this.surfaceAt(w, i, 0, 0)) continue;
          const sin = Math.abs(tx[i] * q.al.tz[k] - tz[i] * q.al.tx[k]);
          // (near the deck's end it rests on this wall, however it curves in over the line - a street deck turning
          // along the rim at its abutment, not a viaduct)
          let a = k;
          let b = k;
          while (a > 0 && q.st[a - 1] === ST_DECK) a--;
          while (b < q.al.n - 1 && q.st[b + 1] === ST_DECK) b++;
          const atEnd =
            Math.min(q.al.s[k] - q.al.s[a], q.al.s[b] - q.al.s[k]) <
            DECK_END_REST;
          soffit[i] =
            sin < UNDERPASS_SIN && !atEnd ? -Infinity : Math.min(soffit[i], h);
          if (soffit[i] === -Infinity) break;
        }
      }
      // the land behind the wall is another road (a street at the rim of the cut): the wall carries its edge, no parapet
      const carried = w.wallCarried[side];
      carried.fill(0);
      // (at a joint the same road runs on in the next way: its wall runs on to the node, no gap between the two)
      const joint0 = this.nodes.get(w.nodes[0])?.kind === 'joint' && !w.merge0;
      const joint1 = this.nodes.get(w.nodes[1])?.kind === 'joint' && !w.merge1;
      // (a side road's T at the stage road's edge, `atGrade`: its walls start a few metres in, clear of the corner -
      // on a skewed mouth the wall's line reaches the stage road sooner than the way's own)
      const tee0 =
        this.nodes.get(w.nodes[0])?.kind === 'stage' ? STAGE_TEE_WALL : 0;
      const tee1 =
        this.nodes.get(w.nodes[1])?.kind === 'stage' ? STAGE_TEE_WALL : 0;
      for (let i = 0; i < n; i++) {
        type[i] = WALL_NONE;
        if (w.st[i] === ST_DECK) continue;
        if (
          (!joint0 && s[i] < w.cut0 + 1 + tee0) ||
          (!joint1 && s[i] > L - w.cut1 - 1 - tee1)
        )
          continue;
        if ((w.merge0 && s[i] < 40) || (w.merge1 && L - s[i] < 40)) continue;
        // (the way runs on uncut past a road joining it, `throughJunctions`: no wall across that road's mouth)
        if (inRoadMouth(w, side, s[i])) {
          banned[i] = 1;
          continue;
        }
        // (a graded bank by the map: never a wall)
        if (this.bankAt(w, s[i])) {
          banned[i] = 1;
          continue;
        }
        const E = this.surfaceAt(w, i, 0, sg * foot);
        if (this.edgeWallAt(w, i, side)) {
          type[i] = WALL_FILL;
          top[i] = E;
          continue;
        }
        // a wall never stands on or beside another road at its level (a carriageway alongside, a ramp, a street
        // running into the side of it): they are one platform - except in a tunnel, where a lane runs in its own
        // bore: the lower-ranked roadway builds a lane wall towards the higher one (the two carriageways of the
        // stage road share a barrier, not a wall)
        let other: Way | undefined;
        for (const p of PLATFORM_PROBES) {
          const l = foot + wallOff(w, i, side) + p;
          const lw = worldT(w, i, 0, l * sg);
          other = onRoad(x[i] + tz[i] * lw, z[i] - tx[i] * lw, E, w);
          if (other) break;
        }
        if (w.st[i] === ST_TUNNEL) {
          if (other) {
            const laneWall =
              other.tpl.rank > w.tpl.rank &&
              !(w.corr && other.stage) &&
              !(w.stage && other.corr);
            if (!laneWall) {
              banned[i] = 1;
              continue;
            }
            w.wallLane[side][i] = 1;
          }
          type[i] = WALL_CUT;
          top[i] = w.slab![i];
          continue;
        }
        // (under a deck on a divided road's median side - the other carriageway across the median at this level -
        // no abutment wall: the median runs on under the deck to its pier, `medianPiers`)
        if (
          !other &&
          Number.isFinite(soffit[i]) &&
          soffit[i] > E + UNDERPASS_MIN &&
          MEDIAN_PROBES.some((p) => {
            const lw = worldT(w, i, 0, (foot + p) * sg);
            return !!onRoad(x[i] + tz[i] * lw, z[i] - tx[i] * lw, E, w);
          })
        ) {
          banned[i] = 1;
          continue;
        }
        if (
          !other &&
          Number.isFinite(soffit[i]) &&
          soffit[i] > E + UNDERPASS_MIN
        ) {
          type[i] = WALL_CUT;
          top[i] = soffit[i];
          // (the deck's edge rests on it: no fence or parapet on top)
          carried[i] = 1;
          abut[i] = 1;
          continue;
        }
        if (other && !underDeck[i] && this.unrelated(w, other, i))
          this.divides.push([w, side, i, other]);
        if (other || underDeck[i]) {
          banned[i] = 1;
          continue;
        }
        // (the land probes every other sample: the odd ones follow their neighbours below)
        if (i % 2 === 1 && i < n - 1) continue;
        let hi = -Infinity;
        let lo = Infinity;
        // (the wall's height: the land right behind it - land rising further back is a bank above the coping)
        let nearTop = -Infinity;
        for (const p of PROBES) {
          const l = foot + wallOff(w, i, side) + p;
          const lw = worldT(w, i, 0, l * sg);
          const px = x[i] + tz[i] * lw;
          const pz = z[i] - tx[i] * lw;
          const other = surfaceAt(px, pz, w, E);
          // the land as the other roads shape it (a street's embankment beside a sunken lane is a cut to hold)
          const h = other ?? land(px, pz, w);
          hi = Math.max(hi, h);
          lo = Math.min(lo, h);
          if (p <= NEAR_PROBE) nearTop = Math.max(nearTop, h);
          if (other !== undefined) {
            if (p === PROBES[0]) carried[i] = 1;
            break;
          }
        }
        const cut = hi - E;
        const fill = E - lo;
        // (a low wall at the bank's foot where the map says so, `wallStyles` lowWall: whatever the cut)
        const low = side === 1 ? this.lowWallAt(w, i) : undefined;
        if (low !== undefined && !carried[i] && cut > LOW_WALL_MIN) {
          type[i] = WALL_CUT;
          top[i] = E + low;
          continue;
        }
        if (this.surveyedWall(w, i, side) === false) {
          if (cut <= 2 * dl.maxCut) continue;
          gap[i] = 1;
        }
        if (cut > (carried[i] ? ROAD_STEP : dl.maxCut)) {
          type[i] = WALL_CUT;
          top[i] = Number.isFinite(nearTop) ? nearTop : hi;
          // (a street's wall with a ramp of the parkway right behind its coping (the parkway's own edge: below): the
          // wall carries that ramp's edge at its level, no stone slab standing over its lanes - the abutment by the
          // on-ramp at westbound 6 788 m)
          if (!carried[i] && !/^(motorway|trunk)/.test(w.kind))
            for (const o of SEAT_PROBES) {
              const lw = worldT(w, i, 0, (foot + wallOff(w, i, side) + o) * sg);
              const px = x[i] + tz[i] * lw;
              const pz = z[i] - tx[i] * lw;
              const seat = surfaceAt(px, pz, w, E);
              // (the ramp on its own deck there, too far over this road for the land probes: about a parapet over the
              // land behind the coping - the wall's smoothed top would stand through its lanes, westbound 6 776 m)
              const r = seat ?? top[i] + RAMP_DECK_OVER;
              const q = onRoad(px, pz, r, w);
              if (seat === undefined && !q) continue;
              if (
                q &&
                !q.stage &&
                !q.corr &&
                PARKWAY_RAMP.test(q.kind) &&
                r - E > ROAD_STEP &&
                (seat === undefined || r < top[i] + WALL_PARAPET)
              ) {
                top[i] = Math.min(top[i], r);
                carried[i] = 1;
              }
              break;
            }
        } else if (fill > dl.maxFill) {
          type[i] = WALL_FILL;
          top[i] = E + 1.0;
        }
      }
      // an underpass wall's end past the deck: a wing stepping down to the land behind it (its top below, as the walls
      // there), not the fill it holds up to the soffit ending in a bank beside the road (along the stage road and its
      // other carriageway: the streets keep their walls as they are)
      for (const [a, b] of w.stage || w.corr ? runsOf(abut, 1) : [])
        for (const dir of [-1, 1]) {
          let prev = top[dir < 0 ? a : b];
          for (
            let j = (dir < 0 ? a : b) + dir, m = 0;
            j >= 0 && j < n && m < WING_MAX;
            j += dir, m++
          ) {
            if (banned[j] || abut[j] || w.st[j] !== ST_GROUND) break;
            // (another way's footprint within the wing's body - stairs or a path coming down the bank to the road: the
            // wing stops before it, the way keeps its landing and railing)
            const E0 = this.surfaceAt(w, j, 0, sg * foot);
            if (
              WING_CLEAR.some((o) => {
                const lo = worldT(
                  w,
                  j,
                  0,
                  (foot + wallOff(w, j, side) + o) * sg,
                );
                return (
                  surfaceAt(x[j] + tz[j] * lo, z[j] - tx[j] * lo, w, E0) !==
                  undefined
                );
              })
            )
              break;
            const l = foot + wallOff(w, j, side) + PROBES[0];
            const lw = worldT(w, j, 0, l * sg);
            const E = this.surfaceAt(w, j, 0, sg * foot);
            const behind =
              surfaceAt(x[j] + tz[j] * lw, z[j] - tx[j] * lw, w, E) ??
              land(x[j] + tz[j] * lw, z[j] - tx[j] * lw, w);
            const want = prev - WALL_END_SLOPE * Math.abs(s[j] - s[j - dir]);
            if (want < Math.max(behind, E) + WING_END) break;
            if (type[j] === WALL_CUT && top[j] >= want) break;
            type[j] = WALL_CUT;
            top[j] = want;
            wing[j] = 1;
            prev = want;
          }
        }
      // (survey gaps: kept only where short, between two walls - a joint end counts as the next way's wall)
      for (let i = 1; i < n - 1; i += 2)
        if (gap[i - 1] && gap[i + 1]) gap[i] = 1;
      for (const [a, b] of runsOf(gap, 1)) {
        // (the odd samples are not decided yet: the next even one beyond the gap)
        const wallAt = (k: number, dir: number, joint: boolean) => {
          if (k >= 0 && k < n && type[k] === WALL_NONE && !gap[k]) k += dir;
          return k < 0 || k >= n ? joint : type[k] === WALL_CUT && !gap[k];
        };
        const keep =
          s[b] - s[a] < SURVEY_GAP &&
          wallAt(a - 1, -1, joint0) &&
          wallAt(b + 1, 1, joint1);
        if (!keep) for (let i = a; i <= b; i++) type[i] = WALL_NONE;
      }
      for (let i = 1; i < n - 1; i += 2) {
        if (type[i - 1] === type[i + 1]) {
          type[i] = type[i - 1];
          top[i] = (top[i - 1] + top[i + 1]) / 2;
        }
        if (carried[i - 1] && carried[i + 1]) carried[i] = 1;
        if (w.wallLane[side][i - 1] || w.wallLane[side][i + 1])
          w.wallLane[side][i] = 1;
      }
      cleanRuns(type, 6, 4);
      for (let i = 0; i < n; i++) if (banned[i]) type[i] = WALL_NONE;
      cleanRuns(type, 0, 4);
      for (let i = 0; i < n; i++) if (banned[i]) type[i] = WALL_NONE;
      // a fill wall ending a few metres short of a deck on this side runs on to the deck's end: the parapet and the
      // wall are one face, never two with a grass slope between them
      // (never over a road passing beneath: the deck's span, however short OSM tags it)
      const join = Math.round(WALL_DECK_JOIN / STEP);
      const overLower = new Uint8Array(n);
      for (const c of this.crossings) {
        if (c.upper !== w || c.overSlab) continue;
        const half =
          (Math.max(c.lower.sec.footL, c.lower.sec.footR) + 3) /
          Math.max(c.sin, 0.2);
        for (let i = 0; i < n; i++)
          if (Math.abs(s[i] - c.sU) < half) overLower[i] = 1;
      }
      for (const [i0, i1] of runsOf(type, WALL_FILL))
        for (const dir of [-1, 1]) {
          let k = dir < 0 ? i0 - 1 : i1 + 1;
          let steps = 0;
          while (
            k > 0 &&
            k < n - 1 &&
            steps <= join &&
            type[k] === WALL_NONE &&
            !banned[k] &&
            !overLower[k] &&
            w.st[k] !== ST_DECK
          ) {
            k += dir;
            steps++;
          }
          if (steps === 0 || steps > join || w.st[k] !== ST_DECK) continue;
          for (let j = dir < 0 ? i0 - 1 : i1 + 1; j !== k; j += dir)
            type[j] = WALL_FILL;
        }
      // wall tops: smoothed along the run
      const tmp = new Float64Array(top);
      for (const [i0, i1] of [
        ...runsOf(type, WALL_CUT),
        ...runsOf(type, WALL_FILL),
      ]) {
        for (let i = i0; i <= i1; i++) {
          let acc = 0;
          let cnt = 0;
          for (let k = Math.max(i0, i - 3); k <= Math.min(i1, i + 3); k++) {
            if (Number.isFinite(tmp[k]) && tmp[k] !== 0) {
              acc += tmp[k];
              cnt++;
            }
          }
          if (cnt) top[i] = acc / cnt;
          const E = this.surfaceAt(w, i, 0, sg * foot);
          // a cut wall stands a parapet above the land it holds (it hides the land's edge from the road below)
          if (w.st[i] === ST_TUNNEL && w.slab) top[i] = w.slab[i];
          else if (type[i] === WALL_CUT) {
            top[i] = Math.max(
              top[i] + (carried[i] ? -0.15 : WALL_PARAPET),
              E + 0.6,
            );
            // a lower wall where the map says so (the land above it is a bank, field.ts)
            if (!carried[i]) top[i] = Math.min(top[i], E + this.wallMax(w, i));
            const low = side === 1 ? this.lowWallAt(w, i) : undefined;
            if (low !== undefined && !carried[i]) top[i] = E + low;
          } else top[i] = E + 1.0;
        }
      }
      // the taller wall beside a low stretch steps down onto it as a wing, never a sheer end
      if (side === 1)
        for (const [i0, i1] of runsOf(type, WALL_CUT))
          for (const dir of [-1, 1])
            for (
              let i = dir > 0 ? i0 + 1 : i1 - 1;
              i >= i0 && i <= i1;
              i += dir
            )
              if (!carried[i] && this.lowWallAt(w, i) !== undefined)
                top[i] = Math.max(
                  top[i],
                  top[i - dir] - WALL_END_SLOPE * Math.abs(s[i] - s[i - dir]),
                );
      // a cut wall ending on open land steps down to its least height towards that end (a wing, not a box standing
      // proud of the land beside its end); not where it runs on into a tunnel, a fill wall or the way's own end
      for (const [i0, i1] of runsOf(type, WALL_CUT)) {
        const open = (k: number) =>
          k > 0 &&
          k < n - 1 &&
          type[k] === WALL_NONE &&
          w.st[k] !== ST_TUNNEL &&
          // (the way's own end: no wall stands there by rule, the run is not open)
          s[k] > w.cut0 + 1.5 &&
          s[k] < L - w.cut1 - 1.5;
        const end0 = open(i0 - 1);
        const end1 = open(i1 + 1);
        if (!end0 && !end1) continue;
        for (let i = i0; i <= i1; i++) {
          if (w.st[i] === ST_TUNNEL || carried[i]) continue;
          if (side === 1 && this.squareEndsAt(w, i)) continue;
          const along = Math.min(
            end0 ? s[i] - s[i0] : Infinity,
            end1 ? s[i1] - s[i] : Infinity,
          );
          const E = this.surfaceAt(w, i, 0, sg * foot);
          top[i] = Math.min(top[i], E + 0.6 + along * WALL_END_SLOPE);
        }
      }
      // (an underpass wall meets the soffit: none of the smoothing / parapet / end steps above apply to it)
      for (let i = 0; i < n; i++)
        if (
          type[i] === WALL_CUT &&
          w.st[i] !== ST_TUNNEL &&
          Number.isFinite(soffit[i])
        )
          top[i] = soffit[i];
        // (a wing added past the deck: its top only from the seat's, below)
        else if (wing[i] && type[i] === WALL_CUT) top[i] = -Infinity;
      // beside the abutment the wall steps down from the soffit along the road as a wing (drive videos: the wing's top
      // slopes away from the deck), never a block standing up on the wall at the deck's edge
      const isSeat = (k: number) =>
        type[k] === WALL_CUT &&
        w.st[k] !== ST_TUNNEL &&
        Number.isFinite(soffit[k]);
      for (let i = 0; i < n; i++) {
        if (!isSeat(i)) continue;
        for (const dir of [-1, 1]) {
          if (isSeat(i + dir)) continue;
          for (
            let k = i + dir;
            k >= 0 && k < n && type[k] === WALL_CUT && w.st[k] !== ST_TUNNEL;
            k += dir
          ) {
            const h = top[i] - Math.abs(s[k] - s[i]) * WALL_END_SLOPE;
            if (h <= top[k]) break;
            top[k] = h;
          }
        }
      }
      // (a side road's wall under the parkway's edge - a skew deck or its fill crossing over the coping - stays under
      // that road's surface: its coping rose out through the parkway's parapet otherwise, Highland Way 2 748 m)
      if (!w.stage && !w.corr)
        for (let i = 0; i < n; i++) {
          if (type[i] !== WALL_CUT || w.st[i] === ST_TUNNEL) continue;
          for (const back of [0, SEAT_BACK]) {
            const lw = worldT(
              w,
              i,
              0,
              (foot + wallOff(w, i, side) + back) * sg,
            );
            for (const [qi, p] of this.nearLines(
              x[i] + tz[i] * lw,
              z[i] - tx[i] * lw,
              20,
              near,
              (q) => q === w,
            )) {
              const q = this.ways[qi];
              if (!q.stage && !q.corr) continue;
              const qFoot = p.t >= 0 ? q.sec.footL : q.sec.footR;
              if (Math.abs(p.t) > qFoot + 0.5) continue;
              const k = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
              const h =
                this.surfaceAt(
                  q,
                  p.i,
                  p.f,
                  Math.sign(p.t) * Math.min(Math.abs(p.t), qFoot),
                ) - (q.st[k] === ST_DECK ? DECK_DEPTH : 0.15);
              if (h > this.surfaceAt(w, i, 0, 0) + 1)
                top[i] = Math.min(top[i], h);
            }
          }
        }
      // (a wing running into another cut wall comes down to that wall's top and runs on level with it - no notch where
      // the two meet, Union Tpke 6 678 m)
      for (const [a, b] of runsOf(wing, 1))
        for (const k of [a - 1, b + 1]) {
          if (k < 0 || k >= n || type[k] !== WALL_CUT || wing[k] || isSeat(k))
            continue;
          for (let i = a; i <= b; i++)
            if (type[i] === WALL_CUT) top[i] = Math.max(top[i], top[k]);
        }
      // no cut wall rises over a road above its line (a street's embankment edge, the end of a deck's fill): its top
      // stays under that road's pavement, or under its soffit on a deck, and carries no fence
      const boreKept = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (type[i] !== WALL_CUT || w.st[i] === ST_TUNNEL) continue;
        const lw = worldT(w, i, 0, (foot + wallOff(w, i, side)) * sg);
        const E = this.surfaceAt(w, i, 0, sg * foot);
        for (const [qi, p] of this.nearLines(
          x[i] + tz[i] * lw,
          z[i] - tx[i] * lw,
          30,
          near,
          (q) => q === w || q.internal,
        )) {
          const q = this.ways[qi];
          const qFoot = p.t >= 0 ? q.sec.footL : q.sec.footR;
          if (Math.abs(p.t) > qFoot + 1) continue;
          // (a point past that road's end - its projection clamped to the end - is not behind the face: a ramp ending
          // short of the wall, 7 445-7 455 left)
          if (p.d > Math.abs(p.t) + PAST_END) continue;
          const h = this.surfaceAt(
            q,
            p.i,
            p.f,
            Math.sign(p.t) * Math.min(Math.abs(p.t), qFoot),
          );
          if (h < E + ROAD_STEP) {
            // (a road at its level or below right behind the face: the land there is that road, no cut to hold -
            // except the bore this street leads into: a street's portal cut keeps its walls beside its own tunnel)
            const kq = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
            // (beyond that road's end - the same road running on from a joint - it is not behind the face)
            if (
              Math.abs(p.t) <= qFoot + WALL_ROAD_BACK &&
              p.d <= qFoot + WALL_ROAD_BACK &&
              h < top[i]
            ) {
              if (q.st[kq] === ST_TUNNEL && this.sharesNode(w, q))
                boreKept[i] = 1;
              else type[i] = WALL_NONE;
            }
            continue;
          }
          // (a road above its line: one at least ROAD_STEP over its pavement, a step wall's upper road too)
          // (a fence on top would reach that road: none)
          if (h < top[i] + WALL_FENCE_CLEAR) carried[i] = 1;
          if (Math.abs(p.t) > qFoot + WALL_ROAD_BACK) continue;
          const k = Math.min(q.al.n - 1, p.f < 0.5 ? p.i : p.i + 1);
          const cap =
            q.st[k] === ST_DECK ? h - DECK_DEPTH : h - WALL_UNDER_ROAD;
          if (cap >= top[i]) continue;
          top[i] = cap;
          // (it carries that road's edge: no fence on top)
          carried[i] = 1;
        }
      }
      for (const [i0, i1] of runsOf(boreKept, 1))
        this.portalRuns.push([w, side, i0, i1]);
    }
  }
}

/**
 * Grade limit that keeps both end heights: every sample stays inside the cone the ends allow at `grade` (where the ends
 * are too far apart for it, a straight line), then a light smoothing keeps the corners round.
 */
function pinnedGrade(
  y: Float64Array,
  s: Float64Array,
  grade: number,
  pin0: boolean,
  pin1: boolean,
): void {
  const n = y.length;
  if (n < 3) return;
  const L = s[n - 1];
  const y0 = y[0];
  const y1 = y[n - 1];
  if (pin0 && pin1 && Math.abs(y1 - y0) > grade * L) {
    for (let i = 0; i < n; i++) y[i] = y0 + ((y1 - y0) * s[i]) / L;
    return;
  }
  for (let i = 0; i < n; i++) {
    let hi = Infinity;
    let lo = -Infinity;
    if (pin0) {
      hi = Math.min(hi, y0 + grade * s[i]);
      lo = Math.max(lo, y0 - grade * s[i]);
    }
    if (pin1) {
      hi = Math.min(hi, y1 + grade * (L - s[i]));
      lo = Math.max(lo, y1 - grade * (L - s[i]));
    }
    y[i] = Math.min(hi, Math.max(lo, y[i]));
  }
  // local grade (the ends stay: the cone keeps them reachable)
  const step = s[1] - s[0] || 1;
  const keep0 = y[0];
  const keep1 = y[n - 1];
  limitGrade(y, step, grade);
  if (pin0) y[0] = keep0;
  if (pin1) y[n - 1] = keep1;
  const tmp = Float64Array.from(y);
  smooth1d(tmp, Math.max(1, 8 / step));
  for (let i = 1; i < n - 1; i++) {
    const f = Math.min(1, Math.min(pin0 ? s[i] : 99, pin1 ? L - s[i] : 99) / 6);
    y[i] = y[i] + (tmp[i] - y[i]) * f;
  }
}

/** Linear fill of invalid samples between valid neighbours (median of 3 at each side). */
function fillInvalid(a: Float64Array, valid: boolean[]): void {
  const n = a.length;
  if (!valid.some((v) => v)) return;
  let i = 0;
  while (i < n) {
    if (valid[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && !valid[j]) j++;
    const left = i > 0 ? a[i - 1] : j < n ? a[j] : 0;
    const right = j < n ? a[j] : left;
    for (let k = i; k < j; k++) {
      const f = (k - i + 1) / (j - i + 1);
      a[k] = left + (right - left) * f;
    }
    i = j;
  }
}

/** Runs [i0, i1] of samples with value v. */
export function runsOf(a: ArrayLike<number>, v: number): [number, number][] {
  const out: [number, number][] = [];
  let i0 = -1;
  for (let i = 0; i <= a.length; i++) {
    const on = i < a.length && a[i] === v;
    if (on && i0 < 0) i0 = i;
    if (!on && i0 >= 0) {
      out.push([i0, i - 1]);
      i0 = -1;
    }
  }
  return out;
}

/** `Network.lines` lists a centreline segment in every cell its box reaches, grown by this (m). */
const LINE_PAD = 1;
/** `nearLines` skips a segment whose squared distance beats the way's nearest by this factor (rounding margin). */
const NEAR_SLACK = 1 + 1e-9;

/**
 * The two halves of a wall running on past a side road meet at one height: the lower half's top is lifted to the
 * higher's at the join and falls away from it gently, so no notch or step is left in the wall.
 */
function levelJointTops(
  a: { way: Way; atEnd: boolean },
  sa: 0 | 1,
  b: { way: Way; atEnd: boolean },
  sb: 0 | 1,
  kind: number,
  level: boolean,
): void {
  const halves = [
    [a, sa],
    [b, sb],
  ] as const;
  const end = (e: { way: Way; atEnd: boolean }) =>
    e.atEnd ? e.way.al.n - 1 : 0;
  // (`level`, a T picked by hand: each half's wall falls to a low end before the joint, and the one wall would dip)
  const top = Math.max(
    ...halves.map(([e, side]) => {
      const w = e.way;
      const i = end(e);
      const dir = e.atEnd ? -1 : 1;
      let q = i;
      while (
        level &&
        w.wall[side][q + dir] === kind &&
        Math.abs(w.al.s[q + dir] - w.al.s[i]) <= JOINT_END_FALL
      )
        q += dir;
      return Math.max(w.wallTop[side][i], w.wallTop[side][q] + w.y[i] - w.y[q]);
    }),
  );
  for (const [e, side] of halves) {
    const w = e.way;
    const dir = e.atEnd ? -1 : 1;
    for (let i = end(e); i >= 0 && i < w.al.n; i += dir) {
      const from = Math.abs(w.al.s[i] - w.al.s[end(e)]);
      if (w.wall[side][i] !== kind || from > JOINT_TOP_REACH) break;
      w.wallTop[side][i] = Math.max(
        w.wallTop[side][i],
        top - from * JOINT_TOP_FALL,
      );
    }
  }
}

/** How far from a join the lower wall half is lifted (m), and how fast the lift falls away (rise over run). */
const JOINT_TOP_REACH = 24;
const JOINT_TOP_FALL = 0.05;
/** A wall comes down to its end over at most this length (m). */
const JOINT_END_FALL = 16;

/** A wall this many samples short of a joint at most runs on to it (`Network.jointWalls`). */
const JOINT_WALL_SAMPLES = 3;

/** A wall left beside a T is at least this many samples long (`Network.openThroughWalls`). */
const WALL_MIN_RUN = 4;

/**
 * The wall on `side` of way `w` nearest its end at a joint (`atEnd`: the way's last sample, else its first): its sample
 * and kind, when one starts within JOINT_WALL_SAMPLES of the end with no deck or lane wall between.
 */
function jointWallFrom(
  w: Way,
  atEnd: boolean,
  side: 0 | 1,
): { i: number; kind: number } | undefined {
  const n = w.al.n;
  const dir = atEnd ? -1 : 1;
  for (
    let d = 0, i = atEnd ? n - 1 : 0;
    d <= JOINT_WALL_SAMPLES;
    d++, i += dir
  ) {
    if (i < 0 || i >= n || w.st[i] === ST_DECK || w.wallLane[side][i])
      return undefined;
    const kind = w.wall[side][i];
    if (kind !== WALL_NONE) return { i, kind };
  }
  return undefined;
}

/** Close gaps of up to `gap` samples inside runs of the same value, then drop runs shorter than `min` samples. */
function cleanRuns(a: Uint8Array, gap: number, min: number): void {
  for (const v of [WALL_CUT, WALL_FILL]) {
    const runs = runsOf(a, v);
    for (let k = 0; k + 1 < runs.length; k++) {
      const g0 = runs[k][1] + 1;
      const g1 = runs[k + 1][0] - 1;
      if (g1 - g0 + 1 <= gap) for (let i = g0; i <= g1; i++) a[i] = v;
    }
  }
  for (const v of [WALL_CUT, WALL_FILL])
    for (const [i0, i1] of runsOf(a, v))
      if (i1 - i0 + 1 < min) for (let i = i0; i <= i1; i++) a[i] = WALL_NONE;
}

/**
 * Pull a profile towards `target` around `s0`: flat over +-flat, then a ramp at `grade` back to the profile.
 * 'down' = never above the ramp (a dip), 'up' = never below (a hump), 'force' = clamped to the ramp both ways.
 */
function shape(
  al: Alignment,
  ys: Float64Array,
  s0: number,
  target: number,
  flat: number,
  grade: number,
  mode: 'down' | 'up' | 'force',
): void {
  for (let i = 0; i < al.n; i++) {
    const d = Math.max(0, Math.abs(al.s[i] - s0) - flat);
    const ramp = d * grade;
    if (mode === 'down') ys[i] = Math.min(ys[i], target + ramp);
    else if (mode === 'up') ys[i] = Math.max(ys[i], target - ramp);
    else ys[i] = Math.min(Math.max(ys[i], target - ramp), target + ramp);
  }
}

/** Lateral distance where a fill wall's bed starts: the pavement edge, or the back of its kerb. */
export function fillBedFrom(w: Way, left: boolean): number {
  const els = left ? w.sec.left : w.sec.right;
  return (
    (left ? w.sec.paveL : w.sec.paveR) +
    (els[0]?.kind === 'kerb' ? els[0].w : 0)
  );
}
