/** The network mesh's way sections: pavings, way and gravel surfaces, side-road mouths, kerbs, verges and skirts. */
import { mouthBlendAt, texLength } from '../road-mesh';
import { newPathQuery } from '../real-data';
import { newRoadQuery } from '../road';
import { MOUTH_TEX } from '../junctions';
import {
  JunctionTracks,
  type Laid,
  TRACK_CELL,
  layTracks,
  type WayEnd,
} from './junction-tracks';
import { junctionOf, SURFACINGS, type SurfacingId } from './props';
import { type RoadTexture } from '../../maps/shared/types';
import { type RGB, type Row, type SP } from '../bridge-mesh';
import { SKIRT_DEPTH } from '../road-slab';
import { type World } from '../world';
import { pointAt, type Projection, smoothstep } from './alignment';
import { type NetField } from './field';
import {
  goreAt,
  hostEdgeAcross,
  type Junction,
  type Network,
  scaleAt,
  sectionT,
  ST_DECK,
  ST_GROUND,
  WALL_FILL,
  type Way,
} from './network';
import { type GravelStone } from './types';
import {
  MOUTH_UNDER,
  mouthOnStage,
  mouthOnWay,
  mouthPaved,
  mouthStageOffset,
  type StageMouth,
} from './mouths';
import {
  Acc,
  FACE_MAX,
  type Frame,
  GravelAcc,
  MERGE_STITCH,
  MERGE_UNDERLAP,
  type MatId,
  PAINT_LIFT,
  PARAPET_IN,
  SIDEWALK_TEX,
  TEX,
  Tiles,
  VERGE_W,
  faceLand,
  frameAt,
  lat,
  rowsBetween,
  skirtRow,
  thinRows,
} from './mesh-base';
import { cornerAt, cutMargin } from './mesh-junctions';
import { CORRIDOR_RISE_REACH } from './mesh-street-space';

// --- way sections ----------------------------------------------------------------------------------------------------

/** The network's own (world-tiled) material of each paving in the list (`props.ts`). */
const NET_MAT: Partial<Record<SurfacingId, MatId>> = {
  asphalt: 'asphalt',
  asphalt_hw: 'highway',
  asphalt_mw: 'motorway',
  stage: 'stage',
  concrete: 'concrete_pave',
};

/** A road tile's edge this far under another road's paving is drawn this much lower, so that road covers it (m). */
const COVERED = 0.15;
const UNDER = 0.015;
const above = new Map<number, Projection>();

/**
 * Whether another road's paving lies over this point of way `w`'s edge (a slip road along a street): its tile's dirt
 * edge would show through that road as ragged holes, the two being as good as level.
 */
function covered(
  net: Network,
  w: Way,
  x: number,
  y: number,
  z: number,
): boolean {
  net.nearLines(x, z, 12, above, (q) => q === w || q.internal);
  for (const [i, p] of above) {
    const o = net.ways[i];
    if (o.tpl.footpath || o.tpl.pave === 'gravel' || o.tpl.pave === 'terrain')
      continue;
    if (p.s <= o.cut0 || p.s >= o.al.length - o.cut1) continue;
    if (p.t > o.sec.paveL - COVERED || p.t < COVERED - o.sec.paveR) continue;
    if (Math.abs(net.surfaceAt(o, p.i, p.f, p.t) - y) < 0.3) return true;
  }
  return false;
}

/** Way `w`'s paving at s (m along it; default its middle), from its property track (roads 2.5, `props.ts`). */
const pavingAt = (w: Way, s = w.al.length / 2) =>
  SURFACINGS[w.props.at(s).material];

/** ... as one of the network's own materials (a way in a map road tile: asphalt under it). */
export function pavedMat(w: Way, s?: number): MatId {
  if (w.stage || w.stageLook) return 'stage';
  return NET_MAT[pavingAt(w, s).id] ?? 'asphalt';
}

/**
 * ... as a map road tile laid across the pavement (the map's own v1 tiles under its stage ribbon, `stageRibbon`: the
 * village tarmac, a city map's street asphalt - `Network.resolveProps`; any way a `setProps` span gives one), not the
 * network's street asphalt; undefined = none.
 */
export function sideTexture(w: Way, s?: number): RoadTexture | undefined {
  if (w.stage) return undefined;
  return pavingAt(w, s).tile as RoadTexture | undefined;
}

/** The streets that run on from the map's own ribbon at a free end (`Network.paths`): laid as that ribbon is. */
function fromPaths(net: Network): Map<Way, Laid> {
  const starts = new Map<Way, Laid>();
  const q = newPathQuery();
  for (const nd of net.nodes.values()) {
    if (!net.paths || nd.ends.length !== 1 || nd.stage >= 0) continue;
    const { way, atEnd } = nd.ends[0];
    if (way.stage) continue;
    const s = atEnd ? way.al.length : 0;
    const { x, z, tx, tz } = pointAt(way.al, s, { x: 0, z: 0, tx: 0, tz: 0 });
    // (just past the end, where the ribbon is the one drawn)
    const out = atEnd ? 1 : -1;
    const at = net.paths.query(x + tx * out, z + tz * out, q, 'tarmac');
    if (!at.found || at.distance > 1) continue;
    const { path, along } = at;
    const back = net.paths.query(x, z, q, 'tarmac', (pi) => pi === path);
    const turn = (along - back.along) * out < 0 ? -1 : 1;
    starts.set(way, { turn, at: back.along - turn * s });
  }
  return starts;
}

const trackCache = new WeakMap<Junction, JunctionTracks>();
const laidCache = new WeakMap<Network, Map<Way, Laid>>();
const laidOf = (net: Network): Map<Way, Laid> => {
  let t = laidCache.get(net);
  if (!t) {
    const joints = [...net.nodes.values()].flatMap<[WayEnd, WayEnd]>((nd) => {
      // (a ramp merging there takes no part: the road runs on past it)
      const [a, b, c] = nd.ends.filter(
        (e) => !(nd.merge && (e.atEnd ? e.way.merge1 : e.way.merge0)),
      );
      return nd.kind === 'joint' && b && !c && !a.way.stage && !b.way.stage
        ? [[a, b]]
        : [];
    });
    // (... and a through road's two ways at a mouth on it, `throughJunctions`)
    for (const j of net.junctions) {
      const [a, b] = j.mouth?.hostArms ?? [];
      if (b) joints.push([a, b]);
    }
    laidCache.set(net, (t = layTracks(net.junctions, joints, fromPaths(net))));
  }
  return t;
};

/**
 * The wheel tracks (`NetworkDef.wornJunctions`) through a junction of side roads (`junction-tracks.ts`), where its
 * tile has a junction asphalt to fade into; else undefined.
 */
export function junctionTracks(
  net: Network,
  j: Junction,
): JunctionTracks | undefined {
  if (!net.wornJunctions || j.mouth) return undefined;
  const tex = sideJunctionTexture(j);
  if (!tex || !junctionOf(tex)) return undefined;
  let t = trackCache.get(j);
  if (!t)
    trackCache.set(j, (t = new JunctionTracks(j, texLength(tex), laidOf(net))));
  return t;
}

/**
 * A side way in a v1 tile that fades into junction asphalt (`MOUTH_TEX`) at an end: at its stage mouth (`Junction.mouth`)
 * the mouth's asphalt with the weight it has at a point (road-mesh.ts `mouthBlendAt`) - one surface from the stage road
 * through the mouth onto the way, no seam at its cut (the hotel lane, Vodno 448 m); at a junction of side roads as the
 * junction has it (`junctionTracks`).
 */
export function mouthOf(
  world: World,
  w: Way,
): { tex: RoadTexture; at: (x: number, z: number) => number } | undefined {
  const net = world.gen.net;
  if (!net?.stageRibbon) return undefined;
  let tex: RoadTexture | undefined;
  const parts: ((x: number, z: number) => number)[] = [];
  const j = net.junctions.find((q) => q.mouth?.way === w);
  // (a through road's mouth, `throughJunctions`, is that road's own tile: nothing to fade into)
  if (j?.mouth && !j.mouth.host) {
    // (its paving at the mouth's end)
    const own = sideTexture(w, j.mouth.atEnd ? w.al.length : 0);
    if (own && MOUTH_TEX.has(own)) tex = mouthTexture(world, j);
    if (tex) parts.push((x, z) => mouthBlendAt(world, x, z, 'too'));
  }
  if (net.wornJunctions)
    for (const q of net.junctions) {
      const tracks = q.arms.some((a) => a.way === w) && junctionTracks(net, q);
      if (!tracks) continue;
      for (const arm of q.arms) {
        const own = sideTexture(w, arm.atEnd ? w.al.length : 0);
        const to = own && (junctionOf(own) as RoadTexture | undefined);
        if (arm.way !== w || !to || (tex && tex !== to)) continue;
        tex = to;
        parts.push((x, z) => tracks.onArm(arm, x, z));
      }
    }
  return tex && parts.length
    ? { tex, at: (x, z) => Math.max(...parts.map((p) => p(x, z))) }
    : undefined;
}

/**
 * A stage mouth's paving: the junction asphalt the stage ribbon blends into there (road-mesh.ts `junctionMouths`), and
 * the stage road's own tile there (its material carries that asphalt by world XZ, as the ribbon's does).
 */
export function mouthTexture(
  world: World,
  j: Junction,
): RoadTexture | undefined {
  return mouthTextures(world, j).junction;
}
export function mouthTextures(
  world: World,
  j: Junction,
): { stage?: RoadTexture; junction?: RoadTexture } {
  const host = j.mouth?.host?.[0];
  if (host) {
    // (a through road's mouth, `throughJunctions`: that road's tile where the two meet)
    const at = sideTexture(
      host,
      host.nodes[1] === j.nodes[0].id ? host.al.length : 0,
    );
    // (laid by world XZ like a side junction's pad, `sideJunctionTexture`: one asphalt with the road, no pad showing)
    return { junction: at };
  }
  // (an older road with a seam at the stage road's edge, `seamMouths`: its own asphalt)
  const side = j.mouth?.way;
  if (side && world.gen.net!.seamMouths.has(side.id)) {
    const own = sideTexture(side, j.mouth!.atEnd ? side.al.length : 0);
    const flat = own && (junctionOf(own) as RoadTexture | undefined);
    if (flat) return { stage: own, junction: flat };
  }
  const q = newRoadQuery();
  world.road.query((j.minX + j.maxX) / 2, (j.minZ + j.maxZ) / 2, q);
  // (the stage road's paving there, from its track)
  const at = world.gen.net!.stage.props.at(q.found ? q.along : 0).material;
  return {
    stage: at as RoadTexture,
    junction: (junctionOf(at) ?? 'road_tarmac_junction') as RoadTexture,
  };
}

/**
 * Under the map's own stage ribbon a junction of side ways is paved in the v1 tile of the road running through it
 * (`sideTexture`: the tile most of its arms share, the widest arm's on a tie; a lane laid with the stage road first), not
 * the network's junction asphalt: the side ways and their junctions read as one road, as on the v1 map (446 m: the
 * hotel lane's dark asphalt through the T, the town street ending on it).
 */
export function sideJunctionTexture(j: Junction): RoadTexture | undefined {
  const votes = new Map<RoadTexture, number>();
  for (const a of j.arms) {
    // (each arm's paving at its end on the junction)
    const tex = sideTexture(a.way, a.atEnd ? a.way.al.length : 0);
    if (!tex) continue;
    if (a.way.tpl.stageTarmac) return tex;
    const w = a.way.sec.paveL + a.way.sec.paveR;
    votes.set(tex, (votes.get(tex) ?? 0) + 1000 + w);
  }
  let best: RoadTexture | undefined;
  let score = -Infinity;
  for (const [tex, s] of votes)
    if (s > score) {
      score = s;
      best = tex;
    }
  return best;
}

/** Rows of a trail ribbon every this many m (`trailRibbon`): its end stops this close to a road's pavement. */
const TRAIL_STEP = 0.5;
/** A trail's ribbon reaches on from its end towards the stage road's edge at most this far (m). */
const TRAIL_REACH = 3;

/** Two rows of a way turned further than this from each other (cos) get one between them. */
const TURN_ROW = 0.87;
/** A merge end this close to its host's centre line (m) lies on the side it runs off to (`mergeSide`). */
const MERGE_ON_LINE = 2;
/** By a joint of the road run into (m either side), a ramp is stitched to both its ways (`Way.mergeJoin`). */
const JOIN_NEAR = 4;
/** A merging way's rows this close to the joint it merges at lie whole under the two hosts (m). */
const JOIN_REACH = 12;
/** A wedge between two ways' end rows at a joint from which it is paved (m, `Way.joinFill`). */
const WEDGE_SHOWS = 0.005;
/** `vergeFloor`: the plaza's paving this far past a pavement edge at most (m), found and drawn in these steps. */
const VERGE_FLOOR_REACH = 2.2;
const VERGE_FLOOR_STEP = 0.4;
const VERGE_FLOOR_LAP = 0.4;
/** (a plaza this far above or below the pavement is a real step, left as it is) */
const VERGE_FLOOR_STEPPED = 0.5;

/** The side of `host` (+ left of it) a merge end leaves on: where the way is first clear of the host's centre line. */
function mergeSide(net: Network, w: Way, host: Way, end: 0 | 1): number {
  const near = new Map<number, Projection>();
  let t = 0;
  for (const d of [6, 12, 24, 40]) {
    const s = end ? w.al.length - d : d;
    if (s < 0 || s > w.al.length) break;
    const o = pointAt(w.al, s, { x: 0, z: 0, tx: 0, tz: 0 });
    net.nearLines(o.x, o.z, 30, near, (q) => q !== host);
    t = near.get(host.index)?.t ?? t;
    if (Math.abs(t) > 1) break;
  }
  return Math.sign(t) || 1;
}

/**
 * Under the map's own stage ribbon (`stageRibbon`) a footpath (`Template.footpath`, terrain only) gets the v1 map's trail
 * ribbon (road-mesh.ts: the gravel shader's trodden earth tread, u + 2) lying 3 cm over the land: the dirt splat alone
 * did not show on the bare forest floor. It stops at any road's pavement or sidewalk (`roadPaved`), and from an end just off the
 * stage road (its node pushed off the edge, network.ts `clearNodes`) it reaches on to the stage edge, as v1's does.
 */
export function trailRibbon(
  world: World,
  field: NetField,
  w: Way,
  tiles: Tiles,
): void {
  const L = w.al.length;
  if (L < 0.5) return;
  const hf = world.analytic;
  const q = newRoadQuery();
  const hw = w.tpl.laneW / 2;
  // (centre points: x, z, tx, tz, distance along)
  const pts: number[][] = [];
  const n = Math.max(1, Math.ceil(L / TRAIL_STEP));
  for (let k = 0; k <= n; k++) {
    const fr = pointAt(w.al, (L * k) / n, { x: 0, z: 0, tx: 0, tz: 0 });
    pts.push([fr.x, fr.z, fr.tx, fr.tz, (L * k) / n]);
  }
  const offStage = (x: number, z: number) => {
    world.road.query(x, z, q);
    return !q.found || q.distance > q.halfWidth;
  };
  for (const atEnd of [false, true]) {
    const e = pts[atEnd ? pts.length - 1 : 0];
    world.road.query(e[0], e[1], q);
    if (!q.found || q.distance - q.halfWidth > TRAIL_REACH) continue;
    const sg = atEnd ? 1 : -1;
    for (let d = TRAIL_STEP; d <= TRAIL_REACH; d += TRAIL_STEP) {
      const x = e[0] + e[2] * sg * d;
      const z = e[1] + e[3] * sg * d;
      if (!offStage(x, z)) break;
      const p = [x, z, e[2], e[3], e[4] + sg * d];
      if (atEnd) pts.push(p);
      else pts.unshift(p);
    }
  }
  // (two trails crossing: each a few mm over the other, no flicker between their treads)
  const lift = 0.03 + 0.004 * (w.index % 4);
  const tl = texLength('road');
  const acc = tiles.at('road:road', pts[0][0], pts[0][1]);
  const across = [-1, -1 / 3, 1 / 3, 1];
  let prev: number[] | undefined;
  for (const [cx, cz, tx, tz, s] of pts) {
    const ok = across.every(
      (a) => !field.roadPaved(cx + tz * a * hw, cz - tx * a * hw, true),
    );
    if (!ok) {
      prev = undefined;
      continue;
    }
    const row = across.map((a) => {
      const x = cx + tz * a * hw;
      const z = cz - tx * a * hw;
      return acc.v(x, hf.height(x, z) + lift, z, 2 + (1 - (a + 1) / 2), s / tl);
    });
    if (prev)
      for (let c = 0; c + 1 < row.length; c++)
        acc.quad(prev[c], prev[c + 1], row[c], row[c + 1]);
    prev = row;
  }
}

export function waySurface(
  net: Network,
  field: NetField,
  w: Way,
  tiles: Tiles,
  /** Its stage mouth's junction asphalt and weight by point (`mouthOf`): the way fades into it there. */
  mouth?: { tex: RoadTexture; at: (x: number, z: number) => number },
): void {
  const L = w.al.length;
  const s0 = w.cut0;
  const s1 = L - w.cut1;
  if (s1 - s0 < 0.4) return;
  const ss = thinRows(net, field, w, rowsBetween(w, s0, s1));
  const rowAt = (c: number) => {
    if (c <= s0 + 0.3 || c >= s1 - 0.3) return;
    const k = ss.findIndex((v) => v >= c);
    if (Math.abs(ss[k] - c) < 0.3) ss[k] = c;
    else if (k > 0 && Math.abs(ss[k - 1] - c) < 0.3) ss[k - 1] = c;
    else ss.splice(k, 0, c);
  };
  // (a row where the way's paving changes along it, `props.ts`: each stretch its own mesh, the change square across)
  for (const sp of w.props.spans)
    if (w.props.at(sp.from - 0.01).material !== sp.props.material)
      rowAt(sp.from);
  // (... and where a mouth on its edge begins and ends, `throughJunctions`: its kerb and sidewalk stop exactly there)
  for (const g of w.mouthGaps ?? []) {
    rowAt(g.from);
    rowAt((g.from + g.to) / 2);
    rowAt(g.to);
  }
  // (a short stretch between two junctions can turn hard with every sample too near an end to have a row: one in the
  // middle, or the two end rows cut the bend's outside off)
  if (ss.length === 2) {
    const [a, b] = ss.map((s) => frameAt(w, s));
    if (a.tx * b.tx + a.tz * b.tz < TURN_ROW) ss.splice(1, 0, (s0 + s1) / 2);
  }
  const sec = w.sec;
  const frames = ss.map((s) => frameAt(w, s));
  const mid = frames[frames.length >> 1];
  const els = (left: boolean) => (left ? sec.left : sec.right);
  // (a mouth on its edge, `Way.mouthGaps`, or a car park, `pavedLots`: the stretch between rows k and k + 1 / row k
  // lies in the opening)
  const gapped = (k: number, left: boolean, row = false) => {
    if (net.pavedLots.length && els(left)[0]) {
      const fr = frames[k];
      const to = row ? fr : frames[k + 1];
      const t =
        (left ? sec.paveL : -sec.paveR) + (left ? 0.5 : -0.5) * els(left)[0].w;
      const [x0, z0] = lat(fr, t);
      const [x1, z1] = lat(to, t);
      if (field.onLot((x0 + x1) / 2, (z0 + z1) / 2)) return true;
    }
    if (!w.mouthGaps) return false;
    const s = row ? frames[k].s : (frames[k].s + frames[k + 1].s) / 2;
    return w.mouthGaps.some(
      (g) => g.left === left && s > g.from + 0.01 && s < g.to - 0.01,
    );
  };
  if (w.tpl.pave === 'gravel') {
    gravelSurface(net, w, s0, s1, tiles);
    return;
  }
  // (`stageRibbon`: the map's own stage ribbon is the stage's pavement, road-mesh.ts)
  if (w.tpl.pave !== 'terrain' && !(w.stage && net.stageRibbon)) {
    // pavement columns (crown at 0, every <= 3.5 m)
    const cols: number[] = [];
    const span = sec.paveL + sec.paveR;
    // (paving draped on the ground: columns as close as its junctions' triangles, halved like them, so the two meet in
    // the same points on uneven ground)
    const nc = net.drape
      ? 2 ** Math.ceil(Math.log2(span / TRACK_CELL))
      : Math.max(2, Math.ceil(span / 3.5));
    for (let k = 0; k <= nc; k++) cols.push(-sec.paveR + (span * k) / nc);
    if (!sec.oneway && !cols.some((c) => Math.abs(c) < 0.05)) {
      cols.push(0);
      cols.sort((a, b) => a - b);
    }
    // the pavement of each stretch between two rows: the map's (`pavement`, by stage station), else the way's own
    // there (its property track, `props.ts`: one of the network's pavings, or a map road tile - u across the pavement,
    // 0 = left edge, v along it - fading into its stage mouth's junction asphalt); a way crossing a change is split
    // into one mesh per material at the row
    const texOf = new Map<MatId, RoadTexture | undefined>();
    const own = (s: number): MatId => {
      const tex = sideTexture(w, s);
      const m: MatId = !tex
        ? pavedMat(w, s)
        : mouth
          ? `roadj:${tex}>${mouth.tex}`
          : `road:${tex}`;
      texOf.set(m, tex);
      return m;
    };
    const base = own((s0 + s1) / 2);
    const matOf = (fr: Frame, to: Frame): MatId =>
      net.pavementAt(w, fr.i) === 'concrete'
        ? 'concrete_pave'
        : w.props.uniform
          ? base
          : own((fr.s + to.s) / 2);
    const acc = tiles.at(base, mid.x, mid.z);
    // a merging way is stitched to its host's pavement edge: its columns inside the host move onto the edge (at the
    // host's surface), so the ramp's own pavement is exactly the part outside the host - no seam, no double edge
    const near = new Map<number, Projection>();
    const sides = new Map<Way, number>();
    /** The host's edge along a row's cross line, and its far edge there (`far`, beyond which this way sticks out). */
    const across = (fr: Frame, host: Way, end: 0 | 1) => {
      net.nearLines(fr.x, fr.z, 30, near, (q) => q !== host);
      const p = near.get(host.index);
      if (!p || p.s < host.cut0 || p.s > host.al.length - host.cut1)
        return undefined;
      // (near the host's centre line, at a joint's node: on the side this way runs off to, row after row)
      let t = p.t;
      if (w.mergeJoin?.[end] && Math.abs(t) < MERGE_ON_LINE) {
        let side = sides.get(host);
        if (side === undefined)
          sides.set(host, (side = mergeSide(net, w, host, end)));
        t = side * Math.max(Math.abs(t), 1e-6);
      }
      // the host's near edge along this frame's cross line (`hostEdgeAcross`: on its surveyed width, `worldT`)
      const e = hostEdgeAcross(net, host, { ...p, t }, fr.tx, fr.tz);
      if (!e) return undefined;
      const c = Math.abs(fr.tx * host.al.tx[p.i] + fr.tz * host.al.tz[p.i]);
      return {
        sg: e.sg,
        edge: e.u,
        far: e.u + (e.sg * (host.sec.paveL + host.sec.paveR)) / c,
        hEdge: e.h,
        hFar: net.surfaceAt(
          host,
          p.i,
          p.f,
          t >= 0 ? -host.sec.paveR : host.sec.paveL,
        ),
      };
    };
    // (an exit / acceleration lane lies over its host's shoulder all along it, `mergeOver`)
    const stitch = ([0, 1] as const).map((e) =>
      w.into[e]?.tpl.mergeOver
        ? w.merge0 && w.merge1
          ? L / 2
          : L
        : MERGE_STITCH,
    );
    const hostAt = (fr: Frame) => {
      const end =
        w.merge0 && fr.s < stitch[0]
          ? 0
          : w.merge1 && L - fr.s < stitch[1]
            ? 1
            : undefined;
      const into = end === undefined ? null : w.into[end];
      if (!into) return undefined;
      const e = across(fr, into, end!);
      const join = w.mergeJoin?.[end!];
      if (!e || !join) return e;
      // (the road goes on as another way at a joint, maybe at another width: stitched to the edge that is there, and
      // by the joint itself to whichever of the two reaches in less, so no sliver is left at the step between them)
      const [x, z] = lat(fr, e.edge);
      const past = (x - join.x) * join.tx + (z - join.z) * join.tz;
      const a = past < JOIN_NEAR ? across(fr, join.a, end!) : undefined;
      const b = past > -JOIN_NEAR ? across(fr, join.b, end!) : undefined;
      if (!a || !b) return a ?? b ?? e;
      // (the height is the host's that lies there: past its end, the other's has run off its grade)
      const here = past > 0 ? b : a;
      const narrow = a.sg * a.edge > b.sg * b.edge ? a : b;
      return { ...narrow, hEdge: here.hEdge };
    };
    // row points (x, h, z, u, v per column), then their vertices in each material's mesh (made on first use)
    // (a way with a gore has one more column per side: its pavement edge, or out on its host's edge over the gore
    // wedge - paved, no verge between the two roads)
    const colsX = w.gore ? [-Infinity, ...cols, Infinity] : cols;
    // (where the road runs on through a joint, its paved wedge does too: an end row with none of its own takes the
    // next sample's, or the wedge starts a sample late and leaves a notch)
    const goreOn = (fr: Frame, left: boolean) => {
      const end = fr.s < 1e-6 ? 0 : fr.s > L - 1e-6 ? 1 : undefined;
      if (end === undefined || !w.runsOn?.[end]) return undefined;
      const i = end ? w.al.n - 2 : 1;
      const g = goreAt(w, i, 0, left);
      if (!g) return undefined;
      const t = left ? sec.paveL : -sec.paveR;
      const rise = net.surfaceAt(w, fr.i, fr.f, t) - net.surfaceAt(w, i, 0, t);
      return { ...g, h: g.h + rise };
    };
    // (a way wider than its host keeps what sticks out past the host's far edge: per row, the columns moved onto the
    // near edge, those past the far edge, and the point just inside the far edge that the outer strip starts from)
    const over: (
      { moved: Set<number>; past: Set<number>; far: number[] } | undefined
    )[] = [];
    const pts: number[][] = frames.map((fr) => {
      const r: number[] = [];
      const h0 = hostAt(fr);
      const moved = new Set<number>();
      const past = new Set<number>();
      let far: number[] | undefined;
      // (not by a joint of the host: its edges end and begin there, so the whole row runs on under it)
      const byJoint = !!w.mergeJoin?.some(
        (j) => j && Math.hypot(fr.x - j.x, fr.z - j.z) < JOIN_REACH,
      );
      if (h0 && !byJoint) {
        const t = h0.far - h0.sg * MERGE_UNDERLAP;
        const [x, z] = lat(fr, t);
        far = [
          x,
          h0.hFar - 0.02,
          z,
          t / TEX,
          0.5 - (t >= 0 ? t / sec.paveL : t / sec.paveR) / 2,
        ];
      }
      for (const tc of colsX) {
        const g = Number.isFinite(tc)
          ? undefined
          : (goreAt(w, fr.i, fr.f, tc > 0) ?? goreOn(fr, tc > 0));
        const t0 = Number.isFinite(tc) ? tc : tc > 0 ? sec.paveL : -sec.paveR;
        let t = t0;
        let h: number;
        // (a way wider than its host keeps what sticks out past the host's far edge: the row runs on under it)
        if (h0 && h0.sg * (t0 - h0.edge) > 0 && h0.sg * (t0 - h0.far) <= 0) {
          // (a little under the host's edge: no hairline between the two meshes; the host draws over it)
          t = h0.edge + h0.sg * MERGE_UNDERLAP;
          h = h0.hEdge - 0.02;
          moved.add(r.length / 5);
        } else if (g) {
          // (under the host's edge where it reaches it; at the island's nose its own edge on the land)
          t = Math.sign(t0) * (g.u + (g.nose ? 0 : MERGE_UNDERLAP));
          h = g.h - (g.nose ? 0 : 0.02);
        } else {
          h = net.surfaceAt(w, fr.i, fr.f, t);
          // (a whole row lying across the host stays under its plane, or the host's paint would be hidden)
          if (byJoint && h0 && h0.sg * (t0 - h0.far) > 0) {
            const k = (t0 - h0.edge) / (h0.far - h0.edge);
            h = Math.min(h, h0.hEdge + (h0.hFar - h0.hEdge) * k - 0.02);
          }
        }
        const [x, z] = lat(fr, t);
        if (
          (t0 === sec.paveL || t0 === -sec.paveR) &&
          sideTexture(w, fr.s) &&
          covered(net, w, x, h, z)
        )
          h -= UNDER;
        // (u of the network's world-tiled pavings, then of a tile laid edge to edge)
        r.push(
          x,
          h,
          z,
          t / TEX,
          0.5 - (t >= 0 ? t / sec.paveL : t / sec.paveR) / 2,
        );
        if (h0 && h0.sg * (t0 - h0.far) > 0) past.add(r.length / 5 - 1);
      }
      over.push(far && { moved, past, far });
      return r;
    });
    // (`layTracks`: a main road's tracks run on through its junctions)
    const laid = net.wornJunctions ? laidOf(net).get(w) : undefined;
    const rowsIn = new Map<Acc, number[][]>();
    const rowOfIn = (a: Acc, m: MatId, k: number): number[] => {
      let rows = rowsIn.get(a);
      if (!rows) rowsIn.set(a, (rows = []));
      if (!rows[k]) {
        const p = pts[k];
        const tex = texOf.get(m);
        const v0 = frames[k].s / (tex ? texLength(tex) : TEX);
        rows[k] = colsX.map((_, c) => {
          const v = a.v(
            p[c * 5],
            p[c * 5 + 1],
            p[c * 5 + 2],
            tex && laid && laid.turn < 0
              ? 1 - p[c * 5 + 4]
              : p[c * 5 + (tex ? 4 : 3)],
            // (a paving laid in metres: the metres run on, on ways drawn the same way)
            laid && (tex || laid.turn > 0)
              ? v0 * laid.turn + laid.at / (tex ? texLength(tex) : TEX)
              : v0,
          );
          if (mouth) {
            const [x, z] = [p[c * 5], p[c * 5 + 2]];
            // (a worn edge keeps the tile's dusty rim through the mouth's plain asphalt, but not a painted edge line)
            const worn =
              tex && !SURFACINGS[tex].lines && net.worn?.band(w, x, z);
            a.jw[v] = mouth.at(x, z) * (worn ? worn.clean : 1);
          }
          return v;
        });
      }
      return rows[k];
    };
    for (let k = 0; k + 1 < frames.length; k++) {
      const m = matOf(frames[k], frames[k + 1]);
      const a = m === base ? acc : tiles.at(m, mid.x, mid.z);
      const r0 = rowOfIn(a, m, k);
      const r1 = rowOfIn(a, m, k + 1);
      // (the strip reaching past the host's far edge starts just inside that edge, or it would lie over the host)
      const outer = (j: number, c: number) => {
        const o = over[j];
        return (
          !!o &&
          ((o.moved.has(c) && o.past.has(c + 1)) ||
            (o.past.has(c) && o.moved.has(c + 1)))
        );
      };
      const farIn = (j: number) => {
        const o = over[j]!;
        const p = o.far;
        const tex = texOf.get(m);
        const v = a.v(
          p[0],
          p[1],
          p[2],
          p[tex ? 4 : 3],
          frames[j].s / (tex ? texLength(tex) : TEX),
        );
        if (mouth) a.jw[v] = mouth.at(p[0], p[2]);
        return v;
      };
      for (let c = 0; c + 1 < colsX.length; c++) {
        const q = [r0[c], r0[c + 1], r1[c], r1[c + 1]];
        if (outer(k, c) || outer(k + 1, c))
          [k, k + 1].forEach((j, n) => {
            const o = over[j];
            if (!o) return;
            for (const e of [0, 1])
              if (o.moved.has(c + e)) q[n * 2 + e] = farIn(j);
          });
        a.quad(q[0], q[1], q[2], q[3]);
      }
    }
    // where it runs on as another way at a joint, each end row is square to its own curve: the wedge left between them
    // on the outside of the angle is paved across (`Way.joinFill`; inside it the rows overlap)
    for (const end of [0, 1] as const) {
      const to = w.joinFill?.[end];
      const k = end ? frames.length - 1 : 0;
      if (!to || Math.abs(frames[k].s - (end ? L : 0)) > 1e-6) continue;
      const q = to.way;
      if (q.tpl.pave === 'gravel' || q.tpl.pave === 'terrain') continue;
      const fq = frameAt(q, to.atEnd ? q.al.length : 0);
      const p = pts[k];
      const out = end ? 1 : -1;
      // (the other way's point across from each column, at its own width; undefined where the rows overlap there)
      const over = colsX.map((t, c) => {
        const left = Number.isFinite(t) ? t >= 0 : t > 0;
        const qLeft = left !== to.flip;
        const sg = qLeft ? 1 : -1;
        const pave = left ? sec.paveL : sec.paveR;
        const qPave = qLeft ? q.sec.paveL : q.sec.paveR;
        const gore = () =>
          goreAt(q, fq.i, fq.f, qLeft)?.u ??
          goreAt(q, to.atEnd ? q.al.n - 2 : 1, 0, qLeft)?.u ??
          qPave;
        const tq =
          sg * (Number.isFinite(t) ? Math.abs(t / pave) * qPave : gore());
        const [x, z] = lat(fq, tq);
        const past =
          (x - p[c * 5]) * frames[k].tx + (z - p[c * 5 + 2]) * frames[k].tz;
        if (past * out < WEDGE_SHOWS) return undefined;
        const h = Number.isFinite(t)
          ? net.surfaceAt(q, fq.i, fq.f, tq)
          : p[c * 5 + 1];
        return [x, h, z];
      });
      if (over.every((o) => !o)) continue;
      const m = matOf(frames[Math.max(0, k - 1)], frames[Math.max(1, k)]);
      const a = m === base ? acc : tiles.at(m, mid.x, mid.z);
      const tex = texOf.get(m);
      const v0 = frames[k].s / (tex ? texLength(tex) : TEX);
      const vert = (c: number, far: boolean) => {
        const o = c * 5;
        const [x, h, z] = (far && over[c]) || [p[o], p[o + 1], p[o + 2]];
        const past = (x - p[o]) * frames[k].tx + (z - p[o + 2]) * frames[k].tz;
        const v = a.v(
          x,
          h,
          z,
          p[o + (tex ? 4 : 3)],
          v0 + past / (tex ? texLength(tex) : TEX),
        );
        if (mouth) a.jw[v] = mouth.at(x, z);
        return v;
      };
      for (let c = 0; c + 1 < colsX.length; c++) {
        if (!over[c] && !over[c + 1]) continue;
        // (in the pavement's own order along the way: it faces up)
        a.quad(
          vert(c, !end),
          vert(c + 1, !end),
          vert(c, !!end),
          vert(c + 1, !!end),
        );
      }
    }
    // the slab's side (road-slab.ts rules): a kerbless pavement edge drops SKIRT_DEPTH, SKIRT_W out, into the verge
    // (NetField.meshSink lowers the drawn verge there); none where its toe lies on another way's pavement
    for (const side of [0, 1] as const) {
      const els = side === 0 ? sec.left : sec.right;
      if (els[0]?.kind === 'kerb') {
        kerbFace(
          net,
          field,
          w,
          frames,
          side === 0,
          els[0].w,
          tiles.at('kerb', mid.x, mid.z),
          (k) => gapped(k, side === 0),
        );
        continue;
      }
      // (`NetworkDef.wornEdges`: the worn edge has its own side, `WornEdges.draw`)
      if (net.worn) continue;
      slabSkirt(
        net,
        field,
        w,
        frames,
        side === 0,
        acc,
        tiles.at('kerb', mid.x, mid.z),
      );
    }
    for (const left of [true, false]) {
      const els = left ? sec.left : sec.right;
      if (els[0]?.kind !== 'verge') continue;
      const t = left ? sec.paveL : -sec.paveR;
      vergeFloor(
        field,
        frames,
        left,
        left ? sec.paveL : sec.paveR,
        (fr) => {
          const [x, z] = lat(fr, t);
          return [x, net.surfaceAt(w, fr.i, fr.f, t), z];
        },
        tiles,
      );
    }
    edgeKerb(
      net,
      field,
      w,
      frames,
      tiles.at('edgeKerb', mid.x, mid.z),
      tiles.at('kerbDirt', mid.x, mid.z),
      tiles.at('vergeDirt', mid.x, mid.z),
    );
  }
  // kerbs, sidewalks - not where another road's pavement lies (a street's sidewalk never crosses a ramp lane), nor on
  // a plaza's paving (its surveyed islands stand there: a street's sidewalk end would stand loose on the plaza)
  const clear = (k: number, t0: number, t1: number) => {
    const fr = frames[k];
    const [x, z] = lat(fr, (t0 + t1) / 2);
    const h = net.surfaceAt(w, fr.i, fr.f, (t0 + t1) / 2);
    // (the way it carries on as through a T, `joinThrough`, is the same road: its end row is this way's own)
    const other = field.pavedByOther(x, z, h, w, 0.2, 1.5);
    return (
      (!other || net.sameRoad(w, other)) &&
      // (nor in a mouth on this way's edge, `throughJunctions`: the road joining it is paved through them)
      !(net.mouthHosts.has(w) && field.mouthOn(w, x, z)) &&
      field.plazaDrawn(x, z, 0) === undefined &&
      // (nor on the survey's roadbed: the street space paves it as the street it is - but not by a parkway, where the
      // street space is clipped back, `streetSpacePoints`; its end on a junction's corner runs up to that corner, no
      // wedge of street between the two: Markwood Rd at Union Tpke)
      !(
        field.roadbed(x, z) &&
        field.parkwayCorridor(x, z) <= -CORRIDOR_RISE_REACH &&
        !((k === 0 || k === frames.length - 1) && cornerAt(field, w, x, z))
      )
    );
  };
  const city = w.tpl.kerbH > 0 && w.tpl.sidewalkW > 0;
  const decked = (fr: Frame) =>
    w.st[fr.f < 0.5 ? fr.i : Math.min(w.al.n - 1, fr.i + 1)] === ST_DECK;
  for (const side of [0, 1] as const) {
    const sg = side === 0 ? 1 : -1;
    const els = side === 0 ? sec.left : sec.right;
    let u = side === 0 ? sec.paveL : sec.paveR;
    for (const e of els) {
      const t0 = sg * u;
      const t1 = sg * (u + e.w);
      if (e.kind === 'kerb') {
        const acc = tiles.at('kerb', mid.x, mid.z);
        // face (from the pavement edge up) + top
        const face: number[][] = [];
        const top: number[][] = [];
        for (const fr of frames) {
          const [x0, z0] = lat(fr, t0);
          const [x1, z1] = lat(fr, t1);
          const base = net.surfaceAt(w, fr.i, fr.f, sg * (u - 0.001));
          const h = base + e.rise;
          face.push([
            acc.v(x0, base - 0.02, z0, fr.s / 2, 0, 0.9),
            acc.v(x0, h, z0, fr.s / 2, e.rise, 0.95),
          ]);
          top.push([
            acc.v(x0, h, z0, fr.s / 2, 0, 1),
            acc.v(x1, h, z1, fr.s / 2, 0.2, 1),
          ]);
        }
        for (let k = 0; k + 1 < frames.length; k++) {
          if (!clear(k, t0, t1) || !clear(k + 1, t0, t1)) continue;
          if (gapped(k, side === 0)) continue;
          const [a, b] = side === 0 ? [0, 1] : [1, 0];
          acc.quad(face[k][a], face[k][b], face[k + 1][a], face[k + 1][b]);
          acc.quad(top[k][a], top[k][b], top[k + 1][a], top[k + 1][b]);
        }
      } else if (e.kind === 'sidewalk' || (e.w > 0 && city)) {
        // (a street's planted strip and verge are the land's: on a bridge they are its sidewalk, no gap down to the
        // deck's underside beside it, 6 880 m)
        const planted = e.kind !== 'sidewalk';
        if (planted && !frames.some((fr) => decked(fr))) {
          u += e.w;
          continue;
        }
        const acc = tiles.at('sidewalk', mid.x, mid.z);
        const rows: number[][] = [];
        for (const fr of frames) {
          const r: number[] = [];
          for (const t of [t0, t1]) {
            const [x, z] = lat(fr, t);
            r.push(
              acc.v(
                x,
                net.surfaceAt(w, fr.i, fr.f, t),
                z,
                t / SIDEWALK_TEX,
                fr.s / SIDEWALK_TEX,
              ),
            );
          }
          rows.push(r);
        }
        for (let k = 0; k + 1 < frames.length; k++) {
          if (!clear(k, t0, t1) || !clear(k + 1, t0, t1)) continue;
          if (gapped(k, side === 0)) continue;
          if (planted && !(decked(frames[k]) && decked(frames[k + 1])))
            continue;
          const [a, b] = side === 0 ? [0, 1] : [1, 0];
          acc.quad(rows[k][a], rows[k][b], rows[k + 1][a], rows[k + 1][b]);
        }
        if (planted) {
          u += e.w;
          continue;
        }
        // (its edge drop only where the strip itself is drawn)
        skirt(
          net,
          w,
          frames,
          t1,
          0.3,
          acc,
          side === 0,
          (k) => clear(k, t0, t1) && !gapped(k, side === 0, true),
        );
      }
      u += e.w;
    }
  }
}

/** Gravel ribbon rows along a surveyed stage / another gravel way (m) and the most column spacing across it (m). */
const GRAVEL_ROW_STAGE = 0.5;
const GRAVEL_ROW = 1;
const GRAVEL_COL = 0.45;
/** How far the ribbon reaches past the gravel's edge into the verge, where its stones thin out (m). */
const GRAVEL_OUT = 0.4;
/** Metres of road per gravel texture v (gravel-road.ts GR_TEXLEN). */
const GRAVEL_TEX = 7;

/**
 * A gravel way's ribbon (the terrain's own gravel, world/gravel-road.ts): rows every GRAVEL_ROW(_STAGE) m, columns
 * every GRAVEL_COL m out to GRAVEL_OUT past each edge, each vertex on the way's surface (on a surveyed stage its relief:
 * tracks, ridge, edge stones, washboard, potholes - the shape the physics drives). Its wheel tracks follow the stage's driven
 * line (`RoadRelief.line`), the same the relief's tracks lie on.
 */
function gravelSurface(
  net: Network,
  w: Way,
  s0: number,
  s1: number,
  tiles: Tiles,
): void {
  const rel = w.relief;
  // (a side road's end on the stage road's edge: its mouth is drawn from here on, `mouthSurface`)
  for (const m of net.stageMouths)
    if (m.way === w) {
      if (m.atEnd) s1 = Math.min(s1, w.al.length - m.start);
      else s0 = Math.max(s0, m.start);
    }
  if (s1 - s0 < 0.4) return;
  const side = rel ? undefined : sideStone(net);
  const step = rel ? GRAVEL_ROW_STAGE : GRAVEL_ROW;
  const nr = Math.max(1, Math.ceil((s1 - s0) / step));
  const sec = w.sec;
  let widest = 0;
  for (let i = 0; i < w.al.n; i++)
    widest = Math.max(widest, (sec.paveL + sec.paveR) * scaleAt(w, i));
  const nc = Math.max(4, Math.ceil((widest + 2 * GRAVEL_OUT) / GRAVEL_COL));
  // one ribbon piece per tile it starts in (rows shared at the joins: no crack)
  let acc: GravelAcc | undefined;
  let prev: number[] | undefined;
  let prevRow: number[] | undefined;
  for (let r = 0; r <= nr; r++) {
    const s = Math.min(s1, s0 + r * step);
    const fr = frameAt(w, s);
    const k = scaleAt(w, fr.i, fr.f);
    const hl = sec.paveL * k;
    const hr = sec.paveR * k;
    const line = rel ? rel.r.lineAt(s * rel.k) : 0;
    const span = hl + hr + 2 * GRAVEL_OUT;
    const a = tiles.gravel(fr.x, fr.z, rel, side);
    const row: number[] = [];
    for (let c = 0; c <= nc; c++) {
      const u = c / nc;
      const tw = -(hr + GRAVEL_OUT) + u * span;
      const ts = sectionT(w, fr.i, fr.f, tw);
      const h = net.surfaceAt(w, fr.i, fr.f, ts);
      row.push(
        fr.x + fr.tz * tw,
        h,
        fr.z - fr.tx * tw,
        // (u: 0 = right edge of the ribbon, 1 = left; the fade's 0.075 of it lies about GRAVEL_OUT past the edge)
        0.012 + 0.976 * u,
        s / GRAVEL_TEX,
        tw - line,
        (tw >= 0 ? hl : hr) - Math.abs(tw),
        line,
      );
    }
    if (a !== acc) {
      // a new piece: repeat the last row in it, so the pieces join
      acc = a;
      prevRow = prev ? acc.row(prev, nc) : undefined;
    }
    const cur = acc.row(row, nc);
    if (prevRow)
      for (let c = 0; c < nc; c++)
        acc.quad(prevRow[c], prevRow[c + 1], cur[c], cur[c + 1]);
    prevRow = cur;
    prev = row;
  }
}

const sideStones = new WeakMap<GravelStone, GravelStone>();
/**
 * The side roads' stone on a surveyed stage's map: the stage road's own crushed stone (the same quarry), a shade darker
 * and browner (less traffic: more fines and loose stone on top). Undefined elsewhere (v1's gravel scan).
 */
export function sideStone(net: Network): GravelStone | undefined {
  const st = net.stage.relief?.stone;
  if (!st) return undefined;
  let s = sideStones.get(st);
  if (!s) {
    const [r, g, b] = st.tint ?? [1, 1, 1];
    s = {
      grey: st.grey * 0.8,
      bright: st.bright * 0.9,
      tint: [r * 1.04, g, b * 0.9],
      fine: st.fine,
      relief: st.relief,
      tracks: st.tracks,
    };
    sideStones.set(st, s);
  }
  return s;
}

/**
 * A side road's mouth on the stage road (`mouths.ts`): its gravel carried on from where its own ribbon starts to the
 * stage road's edge and round the two corner curves, on a 0.3 m grid. The ribbon's edge fade (u) comes from each point's
 * distance to the mouth's outline; along the stage road the paving runs on in under its edge, so the stage road's
 * ragged edge shows the side road's stones through it. Its height is the ground's, eased onto the ribbon's own over the
 * last 2 m before the ribbon starts.
 */
const MOUTH_NEAR = [
  [0.5, 0],
  [-0.5, 0],
  [0, 0.5],
  [0, -0.5],
] as const;

export function mouthSurface(
  net: Network,
  field: NetField,
  m: StageMouth,
  tiles: Tiles,
): void {
  if (m.paved) {
    pavedMouth(net, field, m, tiles);
    return;
  }
  const w = m.way;
  const L = w.al.length;
  const stone = sideStone(net);
  const span = m.hl + m.hr + 2 * GRAVEL_OUT;
  const ps: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
  const cell = 0.3;
  const nx = Math.ceil((m.maxX - m.minX) / cell);
  const nz = Math.ceil((m.maxZ - m.minZ) / cell);
  const n = (nx + 1) * (nz + 1);
  const paved = new Uint8Array(n);
  const keep = new Uint8Array(n);
  const fromEnd = new Float32Array(n);
  const lat = new Float32Array(n);
  const stageOff = new Float32Array(n);
  const ins: number[] = [];
  const outs: number[] = [];
  const pr: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const k = j * (nx + 1) + i;
      const x = m.minX + i * cell;
      const z = m.minZ + j * cell;
      const on = mouthOnWay(m, x, z, pr);
      fromEnd[k] = on.fromEnd;
      lat[k] = on.t;
      paved[k] = mouthPaved(m, x, z) ? 1 : 0;
      (paved[k] ? ins : outs).push(k);
      stageOff[k] = mouthStageOffset(m, net.stage, x, z);
      keep[k] =
        on.fromEnd <= m.start + 0.6 && stageOff[k] >= -MOUTH_UNDER ? 1 : 0;
    }
  // signed distance to the outline (m, + inside), to GRAVEL_OUT + a little
  const dist = new Float32Array(n);
  const lim = GRAVEL_OUT + 1;
  for (let k = 0; k < n; k++) {
    const kx = k % (nx + 1);
    const kz = (k / (nx + 1)) | 0;
    let best = lim * lim;
    for (const o of paved[k] ? outs : ins) {
      const dx = (o % (nx + 1)) - kx;
      const dz = ((o / (nx + 1)) | 0) - kz;
      const d2 = (dx * dx + dz * dz) * cell * cell;
      if (d2 < best) best = d2;
    }
    // (half a cell: the outline lies between a paved point and an unpaved one)
    const d = Math.sqrt(best) - cell / 2;
    dist[k] = paved[k] ? d : -d;
  }
  const ids = new Int32Array(n).fill(-1);
  const cx = (m.minX + m.maxX) / 2;
  const cz = (m.minZ + m.maxZ) / 2;
  const acc = tiles.gravel(cx, cz, undefined, stone);
  const vert = (k: number): number => {
    if (ids[k] >= 0) return ids[k];
    const x = m.minX + (k % (nx + 1)) * cell;
    const z = m.minZ + ((k / (nx + 1)) | 0) * cell;
    const s = m.atEnd ? L - fromEnd[k] : fromEnd[k];
    const fr = frameAt(w, Math.max(0, Math.min(L, s)));
    const t = Math.max(-m.hr, Math.min(m.hl, lat[k]));
    const own = net.surfaceAt(w, fr.i, fr.f, sectionT(w, fr.i, fr.f, t));
    // (the highest ground within half a metre: the terrain's 1 m cells cut across a crease in it stand above the
    // exact height between their corners)
    let g = field.ground(x, z);
    for (const [dx, dz] of MOUTH_NEAR)
      g = Math.max(g, field.ground(x + dx, z + dz));
    // on the road's own surface (landed on the stage road's, `Network.mouthLandings`), over the corners falling off
    // it onto the ground at most 1:1, never under the ground; under the stage road's edge a little lower than its
    // paving (hidden there, no fighting it)
    const off = Math.max(0, lat[k] >= 0 ? lat[k] - m.hl : -lat[k] - m.hr);
    const under = 0.05 * smoothstep(0, -0.4, stageOff[k]);
    let y = Math.max(g + 0.03, own - 0.01 - off) - under;
    // (at the stage road's edge never over it, in under its paving below its surface there: on a banked road the
    // stones came up through the edge line)
    if (stageOff[k] < cell) {
      const p = mouthOnStage(m, net.stage, x, z, ps);
      const half =
        (p.t >= 0 ? net.stage.sec.paveL : net.stage.sec.paveR) *
        scaleAt(net.stage, p.i, p.f);
      const top = net.surfaceAt(
        net.stage,
        p.i,
        p.f,
        Math.max(-half, Math.min(half, p.t)),
      );
      y = Math.min(y, top - (stageOff[k] < 0 ? 0.03 : 0.01));
    }
    const u =
      0.012 +
      (0.976 * Math.min(span / 2, Math.max(0, dist[k] + GRAVEL_OUT))) / span;
    const row = [x, y, z, u, s / GRAVEL_TEX, lat[k], dist[k], 0];
    return (ids[k] = acc.row(row, 0)[0]);
  };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      if (!keep[a] || !keep[b] || !keep[c] || !keep[d]) continue;
      if (Math.max(dist[a], dist[b], dist[c], dist[d]) <= -GRAVEL_OUT) continue;
      const va = vert(a);
      const vb = vert(b);
      const vc = vert(c);
      const vd = vert(d);
      acc.tri(va, vb, vd);
      acc.tri(va, vd, vc);
    }
}

/** A paved mouth's surface eases from the side road's own height into the stage road's edge over this far (m). */
const PAVED_MOUTH_BLEND = 5;
/** ...at most this far out from the side road's own pavement (m): an acute corner's long thin tail stops there. */
const PAVED_MOUTH_OUT = 6;
/** ... and, with `StageMouth.bank`, not where the land stands this far over it (m). */
const PAVED_MOUTH_BANK = 0.08;
/** ... and on in under the side road's own ribbon this far past its end (m). */
const PAVED_MOUTH_LAP = 0.5;
/** The side road's pavement counts this far past its cut (m). */
const PAVED_MOUTH_BAND = 20;
/** Grid of the paved mouth's outline (m). */
const PAVED_MOUTH_CELL = 0.25;

/** Squared Euclidean distance (cells^2) from each cell of an nx x nz grid to the nearest set cell (Felzenszwalb). */
function sqDistance(set: Uint8Array, nx: number, nz: number): Float64Array {
  const INF = 1e12;
  const d = new Float64Array(nx * nz);
  for (let k = 0; k < d.length; k++) d[k] = set[k] ? 0 : INF;
  const n = Math.max(nx, nz);
  const f = new Float64Array(n);
  const out = new Float64Array(n);
  const v = new Int32Array(n);
  const zz = new Float64Array(n + 1);
  const pass = (len: number) => {
    let k = 0;
    v[0] = 0;
    zz[0] = -INF;
    zz[1] = INF;
    for (let q = 1; q < len; q++) {
      let sx = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (sx <= zz[k]) {
        k--;
        sx = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      zz[k] = sx;
      zz[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (zz[k + 1] < q) k++;
      out[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) f[i] = d[j * nx + i];
    pass(nx);
    for (let i = 0; i < nx; i++) d[j * nx + i] = out[i];
  }
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) f[j] = d[j * nx + i];
    pass(nz);
    for (let j = 0; j < nz; j++) d[j * nx + i] = out[j];
  }
  return d;
}

/**
 * An asphalt side road's mouth on an at-grade stage road (`StageMouth.paved`): its own asphalt fills the gap from its
 * ribbon's end to the stage road's edge and rounds both corners onto that edge. The outline is, on each side of the
 * side road, the closing of its pavement and the stage road's by that corner's radius (`Corner.r`, from the reach the
 * map measured for that corner: a fillet following the side road's own curve; a square corner keeps the two edges),
 * cut at the ribbon's end, MOUTH_UNDER m in under the stage road's paving and PAVED_MOUTH_OUT m out from the side road;
 * each grid triangle is clipped exactly to it, so the outline is smooth and meets the ribbon's end row. Its surface runs from the side road's own (its landing, `Network.mouthLandings`) into the stage road's edge.
 */
function pavedMouth(
  net: Network,
  field: NetField,
  m: StageMouth,
  tiles: Tiles,
): void {
  const w = m.way;
  const L = w.al.length;
  const stage = net.stage;
  const cell = PAVED_MOUTH_CELL;
  const radii = m.corners.map((c) => c.r);
  const pad = Math.max(...radii) + 2;
  const x0 = m.minX - pad;
  const z0 = m.minZ - pad;
  const nx = Math.ceil((m.maxX + pad - x0) / cell) + 1;
  const nz = Math.ceil((m.maxZ + pad - z0) / cell) + 1;
  const n = nx * nz;
  const fromEnd = new Float32Array(n);
  const lat = new Float32Array(n);
  const stageOff = new Float32Array(n);
  const band = new Uint8Array(n);
  const paved = new Uint8Array(n);
  const pr: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = x0 + i * cell;
      const z = z0 + j * cell;
      const on = mouthOnWay(m, x, z, pr);
      fromEnd[k] = on.fromEnd;
      lat[k] = on.t;
      stageOff[k] = mouthStageOffset(m, stage, x, z);
      band[k] =
        on.t <= m.hl && on.t >= -m.hr && on.fromEnd < m.start + PAVED_MOUTH_BAND
          ? 1
          : 0;
      paved[k] = band[k] || stageOff[k] <= 0 ? 1 : 0;
    }
  // the closing by each corner's radius: out to R from the paving, then back in by R from what lies beyond that
  // (corners[0] lies on the side road's left, + lateral)
  const dPave = sqDistance(paved, nx, nz);
  const closings = radii.map((r) => {
    const R = r / cell;
    const beyond = new Uint8Array(n);
    for (let k = 0; k < n; k++) beyond[k] = dPave[k] > R * R ? 1 : 0;
    const d = sqDistance(beyond, nx, nz);
    for (let k = 0; k < n; k++) d[k] = Math.sqrt(d[k]) * cell - r - cell / 2;
    return d;
  });
  // (a corner reaches from the side road to the stage road: a closing that touches no stage paving is only the inside
  // of a bend further up the side road - a patch of asphalt through the walls between two streets)
  const corner = new Uint8Array(n);
  const todo: number[] = [];
  const reachCorner = (k: number) => {
    if (corner[k] || band[k] || closings[lat[k] >= 0 ? 0 : 1][k] < -cell)
      return;
    corner[k] = 1;
    todo.push(k);
  };
  for (let k = 0; k < n; k++) if (stageOff[k] <= cell) reachCorner(k);
  while (todo.length) {
    const k = todo.pop()!;
    const i = k % nx;
    if (i > 0) reachCorner(k - 1);
    if (i < nx - 1) reachCorner(k + 1);
    if (k >= nx) reachCorner(k - nx);
    if (k < n - nx) reachCorner(k + nx);
  }
  const dBand = sqDistance(band, nx, nz);
  const cut = m.start;
  const ps: Projection = { s: 0, t: 0, i: 0, f: 0, d: 0 };
  /** The mouth's own height at (x, z) and the drawn land's. */
  const heights = (x: number, z: number): [number, number] => {
    const on = mouthOnWay(m, x, z, pr);
    const s0 = m.atEnd ? L - on.fromEnd : on.fromEnd;
    const fr = frameAt(w, Math.max(0, Math.min(L, s0)));
    const t = Math.max(-m.hr, Math.min(m.hl, on.t));
    const own = net.surfaceAt(w, fr.i, fr.f, sectionT(w, fr.i, fr.f, t));
    const p = mouthOnStage(m, stage, x, z, ps);
    const half =
      (p.t >= 0 ? stage.sec.paveL : stage.sec.paveR) * scaleAt(stage, p.i, p.f);
    const edge = net.surfaceAt(
      stage,
      p.i,
      p.f,
      Math.max(-half, Math.min(half, p.t)),
    );
    const off = mouthStageOffset(m, stage, x, z);
    // (into the stage road's edge over the corner's reach; under its paving a little lower, hidden there)
    const y =
      own +
      (edge - own) * smoothstep(PAVED_MOUTH_BLEND, 0, off) -
      0.04 * smoothstep(0, -0.3, off) -
      // (under the ribbon's end a little lower, hidden there)
      0.03 * smoothstep(cut, cut + 0.2, on.fromEnd);
    // (in under the stage road's paving: below its own surface there, which a bend's crossfall lifts or drops from
    // the edge - the mouth showed through on the low side of a banked stage)
    const yIn =
      off < 0 ? Math.min(y, net.surfaceAt(stage, p.i, p.f, p.t) - 0.03) : y;
    // (over the drawn terrain, not the exact land: its 1 m cells stand above the land between their corners and came
    // up through the asphalt in steps)
    const land = Math.max(field.ground(x, z), meshHeight(field, x, z));
    return [yIn, land];
  };
  // scalar fields, each >= 0 inside the mouth: closed paving, not under the stage road past MOUTH_UNDER, not on the
  // side road's own ribbon, not past PAVED_MOUTH_OUT from it, not up a bank
  const NF = 5;
  const fields = new Float32Array(n * NF);
  const insideBy = (k: number) =>
    Math.min(...fields.subarray(k * NF, k * NF + NF - 1));
  for (let k = 0; k < n; k++) {
    const out = Math.max(lat[k] - m.hl, -m.hr - lat[k]);
    // (the closing, or exactly inside the side road's band or under the stage road's paving)
    fields[k * NF] = Math.max(
      corner[k] ? closings[lat[k] >= 0 ? 0 : 1][k] : -Infinity,
      Math.min(m.hl - lat[k], lat[k] + m.hr),
      -stageOff[k],
    );
    fields[k * NF + 1] = stageOff[k] + MOUTH_UNDER;
    // (on in under the ribbon's end row by PAVED_MOUTH_LAP: its end follows the way's own curve, the mouth's cut a
    // straight line - a grass sliver showed between them)
    fields[k * NF + 2] = Math.max(cut + PAVED_MOUTH_LAP - fromEnd[k], out);
    // (nor near the band's own end: a closing round it is no corner of the mouth)
    fields[k * NF + 3] = Math.min(
      PAVED_MOUTH_OUT - Math.sqrt(dBand[k]) * cell,
      m.start + PAVED_MOUTH_BAND - PAVED_MOUTH_OUT - fromEnd[k],
    );
    // (`bank`: not up a bank - laid over a short steep one the asphalt was a lump)
    fields[k * NF + 4] = 1;
    if (m.bank && insideBy(k) > -2 * cell) {
      const [y, land] = heights(
        x0 + (k % nx) * cell,
        z0 + Math.floor(k / nx) * cell,
      );
      fields[k * NF + 4] = y + PAVED_MOUTH_BANK - land;
    }
  }
  const acc = tiles.at(
    pavedMat(w),
    (m.minX + m.maxX) / 2,
    (m.minZ + m.maxZ) / 2,
  );
  const ids = new Map<string, number>();
  const vert = (x: number, z: number): number => {
    const key = `${Math.round(x * 1000)},${Math.round(z * 1000)}`;
    const had = ids.get(key);
    if (had !== undefined) return had;
    const [yIn, land] = heights(x, z);
    const id = acc.v(x, Math.max(land + 0.02, yIn), z, x / TEX, z / TEX);
    ids.set(key, id);
    return id;
  };
  // clip a grid triangle to every field >= 0 (Sutherland-Hodgman, fields interpolated linearly)
  type P = { x: number; z: number; f: number[] };
  const pt = (k: number): P => ({
    x: x0 + (k % nx) * cell,
    z: z0 + Math.floor(k / nx) * cell,
    f: Array.from({ length: NF }, (_, q) => fields[k * NF + q]),
  });
  const clip = (poly: P[], q: number): P[] => {
    const out: P[] = [];
    for (let a = 0; a < poly.length; a++) {
      const A = poly[a];
      const B = poly[(a + 1) % poly.length];
      const ia = A.f[q] >= 0;
      const ib = B.f[q] >= 0;
      if (ia) out.push(A);
      if (ia !== ib) {
        const u = A.f[q] / (A.f[q] - B.f[q]);
        out.push({
          x: A.x + (B.x - A.x) * u,
          z: A.z + (B.z - A.z) * u,
          f: A.f.map((fa, r) => fa + (B.f[r] - fa) * u),
        });
      }
    }
    return out;
  };
  const emit = (tri: number[]) => {
    let poly = tri.map(pt);
    if (poly.every((p) => p.f.every((v) => v >= 0))) {
      // (whole: no clipping)
    } else {
      for (let q = 0; q < NF && poly.length >= 3; q++) poly = clip(poly, q);
    }
    if (poly.length < 3) return;
    const vs = poly.map((p) => vert(p.x, p.z));
    for (let a = 1; a + 1 < vs.length; a++) {
      const [ax, az] = [poly[0].x, poly[0].z];
      const cross =
        (poly[a].x - ax) * (poly[a + 1].z - az) -
        (poly[a].z - az) * (poly[a + 1].x - ax);
      if (Math.abs(cross) < 1e-6) continue;
      if (cross < 0) acc.tri(vs[0], vs[a], vs[a + 1]);
      else acc.tri(vs[0], vs[a + 1], vs[a]);
    }
  };
  for (let j = 0; j + 1 < nz; j++)
    for (let i = 0; i + 1 < nx; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      // (skip cells wholly outside on one field)
      let out = false;
      for (let q = 0; q < NF && !out; q++)
        out =
          fields[a * NF + q] < 0 &&
          fields[b * NF + q] < 0 &&
          fields[c * NF + q] < 0 &&
          fields[d * NF + q] < 0;
      if (out) continue;
      emit([a, b, d]);
      emit([a, d, c]);
    }
}

/**
 * The parkway's low concrete kerb on its outer edge where the map has no barrier there (`wallStyles` barrier 'none'):
 * a sloped (mountable) face, not an upright one (drive video 0:42, 1:21-1:31: a pale band leaning back from a dark joint
 * at the asphalt to the mown grass; the 3DEP lidar shows no step over about 0.1 m there), weathered (the Jerseys' scan)
 * with road grit swept into the corner at its foot (`kerb_dirt`). Across from the pavement edge:
 * the joint EDGE_KERB_JOINT, the face rising EDGE_KERB_H over EDGE_KERB_RUN, a rounded top to EDGE_KERB_W, the back
 * down to the grass. Visual only (a car rolls over it).
 */
const EDGE_KERB_JOINT = 0.03;
const EDGE_KERB_RUN = 0.3;
const EDGE_KERB_W = 0.42;
const EDGE_KERB_H = 0.11;
/** The grit in the corner at its foot: reaching this far out over the asphalt (m; `kerb_dirt`, ragged inside it). */
const KERB_DIRT_W = 0.35;
/** The verge strip's columns across and its lift over the drawn land (m). */
const VERGE_COLS = 6;
const VERGE_LIFT = 0.04;
/** ... its rows along (m), and the steepest land across it (rise per m) it lies on. */
const VERGE_STEP = 0.5;
const VERGE_SLOPE = 0.6;
/** ... and the length its ends break up over (m): past the kerb's end where a guard rail takes over, else before it. */
const VERGE_END = 2;
/** Far enough from any end (m). */
const VERGE_WHOLE = 1000;
/** The kerb's tint over the Jersey scan (`edgeKerb`). */
const KERB_TONE: RGB = [0.9, 0.94, 1];
function edgeKerb(
  net: Network,
  field: NetField,
  w: Way,
  frames: Frame[],
  acc: Acc,
  dirt: Acc,
  verge: Acc,
): void {
  // (not on a country road (`atGrade`): an open stretch there is a grass verge, delineator posts on it)
  if (!(w.stage || w.corr) || w.tpl.atGrade) return;
  const t0 = -w.sec.paveR;
  const tj = t0 - EDGE_KERB_JOINT;
  const tf = tj - EDGE_KERB_RUN;
  const t1 = t0 - EDGE_KERB_W;
  const td = t0 + KERB_DIRT_W;
  const rows: number[][] = [];
  const dirtRows: number[][] = [];
  const vergeRows: [number, number][][] = [];
  const vergeFoot: number[] = [];
  const on: boolean[] = [];
  const railed: boolean[] = [];
  for (const fr of frames) {
    const k = fr.f < 0.5 ? fr.i : Math.min(w.al.n - 1, fr.i + 1);
    const [xa, za] = lat(fr, t0);
    const [xj, zj] = lat(fr, tj);
    const [xf, zf] = lat(fr, tf);
    const [xb, zb] = lat(fr, t1);
    const [xd, zd] = lat(fr, td);
    const h = net.surfaceAt(w, fr.i, fr.f, t0);
    const open =
      w.st[k] === ST_GROUND &&
      w.wall[1][k] === 0 &&
      // (nor along its own paved gore on that side: the wedge's hatch runs on to the other road, `goreAt`)
      !(w.gore && w.gore.t[k] < 0) &&
      !field.pavedByOther(xb, zb, h, w, 0.3, 0.6);
    const barrier = net.outerBarrier(w, k);
    on.push(open && barrier === 'none');
    // (the map names only what differs from the road's own barrier)
    railed.push(
      open &&
        (barrier ?? net.rampBarrier(w) ?? w.sec.barrier[1]) === 'guard_rail',
    );
    const land = Math.min(h, faceLand(field, fr, xb, zb, -1));
    const bot = Math.max(h - 1, land - 0.05);
    const top = h + EDGE_KERB_H;
    // (uv: 4 m a unit, `jerseyMaterial`; up the profile from the joint, so the scan's grimy foot lies at the road)
    const u = fr.s / 4;
    const vf = EDGE_KERB_JOINT / 4;
    const vt = vf + Math.hypot(EDGE_KERB_RUN, EDGE_KERB_H) / 4;
    const vb = vt + (EDGE_KERB_W - EDGE_KERB_JOINT - EDGE_KERB_RUN) / 4;
    // (a cooler grey than the Jerseys' tan: the drive video's kerb is pale grey concrete)
    const v = (x: number, y: number, z: number, vv: number, c: number) => {
      const i = acc.v(x, y, z, u, vv);
      acc.col.splice(i * 3, 3, ...KERB_TONE.map((t) => t * c));
      return i;
    };
    rows.push([
      // the joint: dark where the asphalt meets the concrete
      v(xa, h + 0.004, za, 0, 0.45),
      v(xj, h + 0.006, zj, vf, 0.45),
      // the sloped face, then the top, then the back
      v(xj, h + 0.006, zj, vf, 0.95),
      v(xf, top - 0.01, zf, vt, 0.95),
      v(xf, top - 0.01, zf, vt, 0.9),
      v(xb, top, zb, vb, 0.9),
      v(xb, top, zb, vb, 0.75),
      v(xb, bot, zb, vb + (top - bot) / 4, 0.75),
    ]);
    // (u across: 0 in the corner, 1 out on the road; v along, `kerb_dirt` 4 m a repeat)
    // (the verge: its columns from the kerb's back out, draped on the land after the loop)
    vergeRows.push(
      Array.from({ length: VERGE_COLS + 1 }, (_, j) =>
        lat(fr, t1 - (j / VERGE_COLS) * VERGE_W),
      ),
    );
    vergeFoot.push(bot);
    const hd = net.surfaceAt(w, fr.i, fr.f, td);
    dirtRows.push([
      dirt.v(xa, h + PAINT_LIFT, za, 0.01, fr.s / 4),
      dirt.v(xd, hd + PAINT_LIFT, zd, 0.99, fr.s / 4),
    ]);
  }
  for (let k = 0; k + 1 < frames.length; k++) {
    if (!on[k] || !on[k + 1]) continue;
    const a = rows[k];
    const b = rows[k + 1];
    // (the right side: each face wound to face up and out of the road, the back out to the grass)
    for (const [p, q] of [
      [1, 0],
      [3, 2],
      [5, 4],
      [7, 6],
    ])
      acc.quad(a[p], a[q], b[p], b[q]);
    const da = dirtRows[k];
    const db = dirtRows[k + 1];
    dirt.quad(da[0], da[1], db[0], db[1]);
  }
  const ends = vergeEnds(
    frames.map((fr) => fr.s),
    on,
    railed,
    w.runsOn,
  );
  ends.forEach((end, k) => {
    if (end)
      vergeStrip(
        field,
        verge,
        vergeRows[k],
        vergeRows[k + 1],
        vergeFoot[k],
        end,
      );
  });
}

/**
 * How far (m) the verge strip's rows are from its end, for each stretch between two rows `s` m along: [at its first row,
 * at its last], undefined = no strip there. It lies along the kerb (`on`) and runs on VERGE_END m behind a guard rail
 * that carries on from it (`railed`), where the land is bare too. No end where the road runs on as another way (`runsOn`).
 */
export function vergeEnds(
  s: readonly number[],
  on: readonly boolean[],
  railed: readonly boolean[],
  runsOn: readonly [boolean, boolean] = [false, false],
): ([number, number] | undefined)[] {
  const out: ([number, number] | undefined)[] = s.map(() => undefined);
  const n = s.length - 1;
  const kerbed = (k: number) => k >= 0 && k < n && on[k] && on[k + 1];
  for (let k = 0; k < n; k++) {
    if (!kerbed(k) || kerbed(k - 1)) continue;
    let e = k;
    while (kerbed(e + 1)) e++;
    // (the stretches a rail stands along, as far as the strip runs on)
    const behind = (i: number) =>
      i >= 0 && i < n && !kerbed(i) && (railed[i] || railed[i + 1]);
    let a = k;
    let b = e;
    while (behind(a - 1) && s[k] - s[a] < VERGE_END) a--;
    while (behind(b + 1) && s[b + 1] - s[e + 1] < VERGE_END) b++;
    const from =
      a === 0 && runsOn[0]
        ? -Infinity
        : Math.max(s[a], a < k ? s[k] - VERGE_END : s[k]);
    const to =
      b === n - 1 && runsOn[1]
        ? Infinity
        : Math.min(s[b + 1], b > e ? s[e + 1] + VERGE_END : s[e + 1]);
    for (let i = a; i <= b; i++) {
      const at = (x: number) => Math.min(x - from, to - x, VERGE_WHOLE);
      const was = out[i];
      out[i] = [at(s[i]), at(s[i + 1])];
      // (two strips running on towards each other behind one short rail: the nearer end counts)
      if (was)
        out[i] = [Math.max(was[0], at(s[i])), Math.max(was[1], at(s[i + 1]))];
    }
  }
  return out;
}

/**
 * One stretch of the verge strip between two kerb rows: cut into VERGE_STEP m rows along, each column on the drawn
 * terrain mesh's own height (`meshHeight`: its 1 m grid, so no triangle of a bank behind the kerb pokes through the
 * strip in teeth) plus VERGE_LIFT. None where the land across it is steeper than VERGE_SLOPE (a cut bank). `ends`: how far
 * its two rows are from the strip's end (m, `vergeEnds`).
 */
function vergeStrip(
  field: NetField,
  verge: Acc,
  a: [number, number][],
  b: [number, number][],
  foot: number,
  ends: readonly [number, number],
  width = VERGE_W,
): void {
  const len = Math.hypot(b[0][0] - a[0][0], b[0][1] - a[0][1]);
  const n = Math.max(1, Math.ceil(len / VERGE_STEP));
  let prev: number[] | undefined;
  for (let r = 0; r <= n; r++) {
    const f = r / n;
    const ys: number[] = [];
    const ps = a.map(([x, z], j) => {
      const px = x + (b[j][0] - x) * f;
      const pz = z + (b[j][1] - z) * f;
      ys.push(meshHeight(field, px, pz) + VERGE_LIFT);
      return [px, pz];
    });
    const end = ends[0] + (ends[1] - ends[0]) * f;
    if (
      end < -VERGE_STEP ||
      Math.abs(ys[VERGE_COLS] - ys[0]) / width > VERGE_SLOPE
    ) {
      prev = undefined;
      continue;
    }
    const row = ps.map(([px, pz], j) => {
      const y = j ? ys[j] : Math.max(ys[j], foot + VERGE_LIFT);
      const i = verge.v(px, y, pz, px, pz);
      const e = Math.min(1, Math.max(0, end / VERGE_END));
      verge.col.splice(i * 3, 3, j / VERGE_COLS, e, 0);
      return i;
    });
    if (prev)
      for (let j = 0; j < VERGE_COLS; j++)
        verge.quad(prev[j + 1], prev[j], row[j + 1], row[j]);
    prev = row;
  }
}

/**
 * An earth shoulder past a paved edge (`NetworkDef.shoulders`, its land `NetField.shoulderLevel`): the verge's bare
 * earth (`vergeStrip`) from the paving's edge out its width, the line's left.
 */
export function shoulderDirt(
  field: NetField,
  sh: { line: number[]; width: number },
  tiles: Tiles,
): void {
  const L = sh.line;
  const n = L.length / 2;
  const rows: [number, number][][] = [];
  const foot: number[] = [];
  for (let k = 0; k < n; k++) {
    const px = L[k * 2];
    const pz = L[k * 2 + 1];
    const a = Math.max(0, k - 1);
    const b = Math.min(n - 1, k + 1);
    const tx = L[b * 2] - L[a * 2];
    const tz = L[b * 2 + 1] - L[a * 2 + 1];
    const l = Math.hypot(tx, tz) || 1;
    const nx = tz / l;
    const nz = -tx / l;
    rows.push(
      Array.from({ length: VERGE_COLS + 1 }, (_, j): [number, number] => [
        px + nx * (j / VERGE_COLS) * sh.width,
        pz + nz * (j / VERGE_COLS) * sh.width,
      ]),
    );
    // (its inner edge up to the paving's level a little in from the edge)
    const y = field.top(px - nx * 0.25, pz - nz * 0.25)?.h;
    foot.push(y === undefined ? -Infinity : y - 0.03);
  }
  const s = [0];
  for (let k = 1; k < n; k++)
    s.push(
      s[k - 1] +
        Math.hypot(L[k * 2] - L[k * 2 - 2], L[k * 2 + 1] - L[k * 2 - 1]),
    );
  const end = (k: number) => Math.min(s[k], s[n - 1] - s[k]);
  for (let k = 0; k + 1 < n; k++) {
    const mx = (L[k * 2] + L[k * 2 + 2]) / 2;
    const mz = (L[k * 2 + 1] + L[k * 2 + 3]) / 2;
    vergeStrip(
      field,
      tiles.at('vergeDirt', mx, mz),
      rows[k],
      rows[k + 1],
      foot[k],
      [end(k), end(k + 1)],
      sh.width,
    );
  }
}

/** The drawn terrain mesh's height at (x, z): its 1 m grid corners (the land less `meshSink`), bilinear between them. */
export function meshHeight(field: NetField, x: number, z: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const g = (gx: number, gz: number) =>
    field.ground(gx, gz) - field.meshSink(gx, gz);
  return (
    (g(x0, z0) * (1 - fx) + g(x0 + 1, z0) * fx) * (1 - fz) +
    (g(x0, z0 + 1) * (1 - fx) + g(x0 + 1, z0 + 1) * fx) * fz
  );
}

/**
 * A strip of paving in `mat` along rows (a -> b like `Builder.strip`), its texture in world space (m per repeat);
 * `rise`: b's side this much higher per row (m).
 */
function pavingStrip(
  tiles: Tiles,
  mat: MatId,
  tex: number,
  rows: Row[],
  a: SP,
  b: SP,
  rise?: number[],
): void {
  if (rows.length < 2) return;
  const mid = rows[rows.length >> 1];
  const acc = tiles.at(mat, mid.x, mid.z);
  let prev: [number, number] | undefined;
  // (b to the left of the rows' run, or to its right)
  const across = (p: SP) => p[0] + p[2] * Math.max(...rows.map((r) => r.hw));
  const up = across(b) < across(a);
  rows.forEach((r, k) => {
    const [ia, ib] = [a, b].map(([off, dy, frac], c) => {
      const l = off + frac * r.hw;
      const x = r.x + r.tz * l;
      const z = r.z - r.tx * l;
      const y = r.y + dy + (c ? (rise?.[k] ?? 0) : 0);
      return acc.v(x, y, z, x / tex, z / tex);
    });
    if (prev) {
      // (face up on either side of the way)
      if (up) acc.quad(prev[1], prev[0], ib, ia);
      else acc.quad(prev[0], prev[1], ia, ib);
    }
    prev = [ia, ib];
  });
}

/** A strip of street asphalt along rows, the street paving's own texture. */
export function asphaltStrip(
  tiles: Tiles,
  rows: Row[],
  a: SP,
  b: SP,
  rise?: number[],
): void {
  pavingStrip(tiles, 'junction', TEX, rows, a, b, rise);
}

/** Whether rows step down to another level (m): a structure's concrete there, never a sheet of paving. */
export const stepsDown = (rows: Row[]): boolean =>
  rows.some((r, k) => k > 0 && Math.abs(r.y - rows[k - 1].y) > 1);

/** A strip of city sidewalk along rows, the sidewalks' own jointed slabs. */
export function walkStrip(
  tiles: Tiles,
  rows: Row[],
  a: SP,
  b: SP,
  rise?: number[],
): void {
  pavingStrip(tiles, 'sidewalk', SIDEWALK_TEX, rows, a, b, rise);
}

/** A strip of mown lawn through rows of points (the tile's own world-space grass, uv 1 per 4 m). */
export function lawnStrip(tiles: Tiles, rows: Row[], a: SP, b: SP): void {
  if (rows.length < 2) return;
  const mid = rows[rows.length >> 1];
  const acc = tiles.at('lawn', mid.x, mid.z);
  let prev: [number, number] | undefined;
  for (const r of rows) {
    const [ia, ib] = [a, b].map(([off, dy, frac]) => {
      const l = off + frac * r.hw;
      const x = r.x + r.tz * l;
      const z = r.z - r.tx * l;
      return acc.v(x, r.y + dy, z, x / 4, z / 4);
    });
    if (prev) acc.quad(prev[1], prev[0], ib, ia);
    prev = [ia, ib];
  }
}

/** Lawn behind a wall's coping, from the coping's height at lateral t0 to the drawn land's at t1 (rows across). */
export function lawnToLand(
  tiles: Tiles,
  field: NetField,
  rows: Row[],
  t0: number,
  t1: number,
): void {
  if (rows.length < 2) return;
  const mid = rows[rows.length >> 1];
  const acc = tiles.at('lawn', mid.x, mid.z);
  const N = 4;
  let prev: number[] | undefined;
  for (const r of rows) {
    const row: number[] = [];
    const ox = r.x + r.tz * t1;
    const oz = r.z - r.tx * t1;
    const yo = meshHeight(field, ox, oz) + 0.03;
    for (let j = 0; j <= N; j++) {
      const u = j / N;
      const l = t0 + (t1 - t0) * u;
      const x = r.x + r.tz * l;
      const z = r.z - r.tx * l;
      // (eased: level at the coping, meeting the land's slope at the far edge)
      const y = r.y + (yo - r.y) * u * u;
      row.push(acc.v(x, y, z, x / 4, z / 4));
    }
    if (prev)
      // (lawnStrip's winding: near -> far edge either side)
      for (let j = 0; j < N; j++)
        acc.quad(prev[j + 1], prev[j], row[j + 1], row[j]);
    prev = row;
  }
}

/** A street-asphalt surface through rows of points (like `Builder.grid`), the street paving's world-space texture. */
export function asphaltGrid(
  tiles: Tiles,
  rows: [number, number, number][][],
): void {
  if (rows.length < 2) return;
  const mid = rows[rows.length >> 1][rows[0].length >> 1];
  const acc = tiles.at('junction', mid[0], mid[2]);
  const ids = rows.map((r) =>
    r.map(([x, y, z]) => acc.v(x, y, z, x / TEX, z / TEX)),
  );
  for (let i = 0; i + 1 < ids.length; i++)
    for (let j = 0; j + 1 < ids[i].length; j++)
      acc.quad(ids[i][j], ids[i][j + 1], ids[i + 1][j], ids[i + 1][j + 1]);
}

/** Shade of the slab's side (dark: the asphalt's cut edge, not lit like the top). */
const SKIRT_SHADE = 0.32;

function slabSkirt(
  net: Network,
  field: NetField,
  w: Way,
  frames: Frame[],
  left: boolean,
  acc: Acc,
  faceAcc: Acc,
): void {
  const r: number[][] = [];
  const open: boolean[] = [];
  // below the toe: a concrete face down to the drawn land where it lies lower (a strip beside a road a storey lower,
  // NetField.ground `STEP_SLOPE`), so the step is a clean face, not a terrain slope
  const face: number[][] = [];
  let anyFace = false;
  const side = left ? 0 : 1;
  const foot = left ? w.sec.footL : w.sec.footR;
  const shade = w.tpl.skirtShade ?? SKIRT_SHADE;
  for (const fr of frames) {
    const row = skirtRow(net, field, w, fr.s, left);
    // in front of a fill wall / on a deck the pavement runs on, level, to the wall's / parapet's inner face (one line):
    // no edge drop, no slot
    const k = fr.f < 0.5 ? fr.i : Math.min(w.al.n - 1, fr.i + 1);
    const walled = w.wall[side][k] === WALL_FILL || w.st[k] === ST_DECK;
    if (walled) {
      const [xw, zw] = lat(fr, (left ? 1 : -1) * (foot + PARAPET_IN + 0.05));
      row.toe = [xw, row.edge[1], zw];
      row.open = true;
    }
    open.push(row.open);
    const [xt, yt, zt] = row.toe;
    // (on a deck the land below is the road it spans: no face hangs down to it)
    const onDeck =
      w.st[fr.f < 0.5 ? fr.i : Math.min(w.al.n - 1, fr.i + 1)] === ST_DECK;
    const land =
      row.open && !onDeck && !walled
        ? faceLand(field, fr, xt, zt, left ? 1 : -1)
        : yt;
    const bot = Math.max(yt - FACE_MAX, Math.min(yt, land - 0.05));
    if (yt - bot > 0.1) anyFace = true;
    face.push([
      faceAcc.v(xt, yt, zt, fr.s / 4, 0, 0.82),
      faceAcc.v(xt, bot, zt, fr.s / 4, (yt - bot) / 4, 0.82),
    ]);
    r.push([
      acc.v(
        row.edge[0],
        row.edge[1],
        row.edge[2],
        fr.s / TEX,
        0,
        walled ? 1 : shade + 0.1,
      ),
      acc.v(
        row.toe[0],
        row.toe[1],
        row.toe[2],
        fr.s / TEX,
        SKIRT_DEPTH / TEX,
        walled ? 1 : shade,
      ),
    ]);
  }
  for (let k = 0; k + 1 < frames.length; k++) {
    if (!open[k] || !open[k + 1]) continue;
    const [a, b] = left ? [0, 1] : [1, 0];
    acc.quad(r[k][a], r[k][b], r[k + 1][a], r[k + 1][b]);
    if (anyFace)
      faceAcc.quad(face[k][a], face[k][b], face[k + 1][a], face[k + 1][b]);
  }
}
/**
 * The back of a kerb standing over lower land (a strip beside a road a storey lower, NetField.ground `STEP_SLOPE`): a
 * concrete face from the kerb's top down to the drawn land, where that lies more than 0.1 m lower; none over the
 * stretches `open` (rows k to k + 1).
 */
function kerbFace(
  net: Network,
  field: NetField,
  w: Way,
  frames: Frame[],
  left: boolean,
  kerbW: number,
  acc: Acc,
  open: (k: number) => boolean = () => false,
): void {
  const sg = left ? 1 : -1;
  const t = sg * ((left ? w.sec.paveL : w.sec.paveR) + kerbW);
  const rows: number[][] = [];
  const deep: boolean[] = [];
  // (none on a plaza's paving: the plaza meets the street there, as its sidewalk and kerb leave it - waySurface)
  const paved: boolean[] = [];
  for (const fr of frames) {
    const [x, z] = lat(fr, t);
    paved.push(field.plazaDrawn(x, z, 0) !== undefined);
    const top = net.surfaceAt(w, fr.i, fr.f, t);
    // (on a deck the land below is the road it spans: no face hangs down to it)
    const onDeck =
      w.st[fr.f < 0.5 ? fr.i : Math.min(w.al.n - 1, fr.i + 1)] === ST_DECK;
    const land = onDeck ? top : faceLand(field, fr, x, z, sg);
    const bot = Math.max(top - FACE_MAX, Math.min(top, land - 0.05));
    deep.push(top - bot > 0.1);
    rows.push([
      acc.v(x, top, z, fr.s / 4, 0, 0.82),
      acc.v(x, bot, z, fr.s / 4, (top - bot) / 4, 0.82),
    ]);
  }
  for (let k = 0; k + 1 < frames.length; k++) {
    if ((!deep[k] && !deep[k + 1]) || paved[k] || paved[k + 1]) continue;
    // (nor where the kerb itself is open: a mouth or a channel on this edge, `Way.mouthGaps`)
    if (open(k)) continue;
    const [a, b] = left ? [0, 1] : [1, 0];
    acc.quad(rows[k][a], rows[k][b], rows[k + 1][a], rows[k + 1][b]);
  }
}

/**
 * A grass verge in an open cut below a plaza's paving is a sliver of bare land at the barrier's foot (the plaza's
 * paving stops past it): paved over, from the pavement edge to the plaza's.
 */
function vergeFloor(
  field: NetField,
  frames: Frame[],
  left: boolean,
  pave: number,
  edge: (fr: Frame) => [number, number, number],
  tiles: Tiles,
): void {
  const sg = left ? 1 : -1;
  // (where the plaza's paving starts past the pavement edge, row by row; undefined outside such a cut)
  const far = frames.map((fr): [number, number, number] | undefined => {
    const [mx, mz] = lat(fr, sg * (pave + VERGE_FLOOR_STEP));
    if (!(cutMargin(field.net, field, mx, mz) > 0)) return undefined;
    for (let d = VERGE_FLOOR_STEP; d <= VERGE_FLOOR_REACH; d += 0.2) {
      const [x, z] = lat(fr, sg * (pave + d));
      const y = field.plazaDrawn(x, z, 0);
      if (y !== undefined && Math.abs(y - edge(fr)[1]) > VERGE_FLOOR_STEPPED)
        return undefined;
      if (y === undefined || cutMargin(field.net, field, x, z) > 0) continue;
      // (on a little: the paving's edge runs aslant of the rows)
      const [x1, z1] = lat(fr, sg * (pave + d + VERGE_FLOOR_LAP));
      // (dipping under the plaza's paving, so its paint stays on top)
      // (not down a step just past the edge)
      const y1 = field.plazaDrawn(x1, z1, 0);
      return [
        x1,
        (y1 !== undefined && Math.abs(y1 - y) < 0.1 ? y1 : y) - 0.03,
        z1,
      ];
    }
    return undefined;
  });
  for (let k = 0; k + 1 < frames.length; k++) {
    const a = far[k];
    const b = far[k + 1];
    if (!a || !b) continue;
    const e0 = edge(frames[k]);
    const e1 = edge(frames[k + 1]);
    const acc = tiles.at('junction', a[0], a[2]);
    const [i0, i1, i2, i3] = [e0, a, e1, b].map(([x, y, z]) =>
      acc.v(x, y - 0.01, z, x / TEX, z / TEX),
    );
    if (left) acc.quad(i0, i1, i2, i3);
    else acc.quad(i1, i0, i3, i2);
  }
}

/** A vertical face hanging `depth` m under the section at lateral t (the body of the road). */
export function skirt(
  net: Network,
  w: Way,
  frames: Frame[],
  t: number,
  depth: number,
  acc: Acc,
  left: boolean,
  drawn: (k: number) => boolean = () => true,
): void {
  const r: number[][] = [];
  for (const fr of frames) {
    const [x, z] = lat(fr, t);
    const h = net.surfaceAt(w, fr.i, fr.f, t);
    r.push([
      acc.v(x, h, z, fr.s / TEX, 0, 0.55),
      acc.v(x, h - depth, z, fr.s / TEX, depth / TEX, 0.4),
    ]);
  }
  for (let k = 0; k + 1 < frames.length; k++) {
    if (!drawn(k) || !drawn(k + 1)) continue;
    const [a, b] = left ? [0, 1] : [1, 0];
    acc.quad(r[k][a], r[k][b], r[k + 1][a], r[k + 1][b]);
  }
}
