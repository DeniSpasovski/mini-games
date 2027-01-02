/** The network mesh's barriers: deck parapets, barrier runs and plans, median handover, wall aprons, cut verges. */
import { Builder, type RGB, type Row } from '../bridge-mesh';
import { RAIL, RAIL_POST, RAIL_STEEL } from '../barrier-mesh';
import { TIER2 } from '../barriers';
import {
  type Projection,
  inPolygon,
  polygonDistance,
  sampleAt,
} from './alignment';
import { isLimited, type NetField } from './field';
import {
  BARRIER_OFF,
  barrierOff,
  inRoadMouth,
  jerseyDrop,
  jerseyFoot,
  type Network,
  ST_DECK,
  ST_TUNNEL,
  WALL_CUT,
  WALL_FILL,
  wallOff,
  type Way,
  worldT,
} from './network';
import {
  APRON,
  BARRIER_JOIN,
  BARRIER_KIND_JOIN,
  BARRIER_MIN,
  DECK_BARRIER_LAP,
  type Frame,
  JERSEY,
  JERSEY_END,
  JERSEY_GRIME_Y,
  JERSEY_H,
  JERSEY_JOINT,
  JERSEY_JOINT_SHADE,
  JERSEY_LAP,
  JERSEY_SEG,
  PARAPET_OUT,
  Parts,
  SHARED_MEDIAN_MIN,
  SHARED_MEDIAN_REACH,
  TEX,
  Tiles,
  frameAt,
  jerseyColor,
  jerseyLook,
  lat,
  rowOf,
  rowsBetween,
  sideShift,
} from './mesh-base';
import { pavedMat } from './mesh-ways';
import { MEDIAN_FENCE_H, MEDIAN_FENCE_POST, chainLink } from './mesh-walls';

// --- barriers --------------------------------------------------------------------------------------------------------------

/**
 * The structure of way `w`'s deck run [i0, i1] along it (m): to the deck's own ends, under a junction's pavement too,
 * where a road passes under that end (a skewed bridge's junction stands on it, not on the air over the road beneath -
 * Myrtle Ave at 82nd Ave), else to the junction cuts. Undefined when under 2 m.
 */
export function deckSpan(
  net: Network,
  field: NetField,
  w: Way,
  i0: number,
  i1: number,
): [number, number] | undefined {
  const L = w.al.length;
  const e0 = Math.max(0, w.al.s[i0] - (i0 > 0 ? 1 : 0));
  const e1 = Math.min(L, w.al.s[i1] + (i1 < w.al.n - 1 ? 1 : 0));
  const ed = net.deckEdges(w);
  const spans = (a: number, b: number): boolean => {
    for (let s = a; s <= b; s += 1) {
      const fr = frameAt(w, s);
      const y = net.surfaceAt(w, fr.i, fr.f, 0);
      for (const t of [-(ed?.[1] ?? w.sec.footR), 0, ed?.[0] ?? w.sec.footL])
        if (field.top(...lat(fr, t), y - 3)) return true;
    }
    return false;
  };
  const s0 = e0 < w.cut0 && spans(e0, w.cut0) ? e0 : Math.max(w.cut0, e0);
  const s1 =
    e1 > L - w.cut1 && spans(L - w.cut1, e1) ? e1 : Math.min(L - w.cut1, e1);
  return s1 - s0 < 2 ? undefined : [s0, s1];
}

/**
 * A deck's parapet runs on one side within its structure [s0, s1] (`deckSpan`): past a junction's cut too, where the
 * structure runs on over a road beneath (Myrtle Ave's railing along the whole girder), open where the junction or a
 * street leaves that side at the deck's level. The mesh and the colliders share it.
 */
export function deckParapetRuns(
  net: Network,
  field: NetField,
  w: Way,
  side: 0 | 1,
  i0: number,
  i1: number,
  s0: number,
  s1: number,
): [number, number][] {
  const L = w.al.length;
  const sg = side === 0 ? 1 : -1;
  const foot = side === 0 ? w.sec.footL : w.sec.footR;
  const edge = Math.max(foot + PARAPET_OUT, net.deckEdges(w)?.[side] ?? 0);
  const runs: [number, number][] = [];
  const onLand = (s: number, h: number) => {
    const [x, z] = lat(frameAt(w, s), sg * (edge + 0.6));
    const end = net.bridgeEndStreet(x, z);
    if (end && end.behind < 0) return false;
    const under = field.underDrawn(x, z, true);
    return under !== undefined && Math.abs(under - h) < 1.5;
  };
  for (const [a, b] of parapetRuns(net, field, w, side, i0, i1, true, true)) {
    const c0 = Math.max(a, s0);
    const c1 = Math.min(b, s1);
    if (c1 - c0 < 2) continue;
    const n = Math.ceil(c1 - c0);
    let r0 = -1;
    let prev = c0;
    for (let k = 0; k <= n + 1; k++) {
      const sv = c0 + ((c1 - c0) * Math.min(k, n)) / n;
      let ok = k <= n;
      if (ok && (sv < w.cut0 || sv > L - w.cut1)) {
        const fr = frameAt(w, sv);
        const h = net.surfaceAt(w, fr.i, fr.f, sg * foot);
        const hit = field.top(...lat(fr, sg * (edge + 0.6)), h + 1);
        if (hit && Math.abs(hit.h - h) < 1.5) ok = false;
        // (the top of the retaining wall beside a street: the parapet ends on that wall, never on over the street,
        // the bridge at 6 850 m)
        else if (onLand(sv, h)) {
          ok = false;
          if (r0 >= 0)
            while (prev + 0.1 < sv && !onLand(prev + 0.1, h)) prev += 0.1;
        } else if (r0 < 0 && k > 0 && onLand(prev, h)) {
          r0 = sv;
          while (r0 - 0.1 > prev && !onLand(r0 - 0.1, h)) r0 -= 0.1;
        }
      }
      if (ok && r0 < 0) r0 = sv;
      if (!ok && r0 >= 0) {
        if (prev - r0 >= 2) runs.push([r0, prev]);
        r0 = -1;
      }
      prev = sv;
    }
  }
  return runs;
}

/**
 * Where a deck's parapet stands on one side: the deck's samples, not where another road runs alongside at its level
 * (`alongside` false: where its edge is, the fascia - open only on a decked median; `uncut`: to the deck's own ends,
 * under a junction's pavement too).
 */
export function parapetRuns(
  net: Network,
  field: NetField,
  w: Way,
  side: 0 | 1,
  i0: number,
  i1: number,
  alongside = true,
  uncut = false,
): [number, number][] {
  const sg = side === 0 ? 1 : -1;
  const foot = side === 0 ? w.sec.footL : w.sec.footR;
  const t = sg * (foot + 0.3);
  const L = w.al.length;
  const out: [number, number][] = [];
  let a = -1;
  for (let i = i0; i <= i1 + 1; i++) {
    // (twin carriageway decks: no edge on the median side, the median slab carries on - `medianDecks`)
    let ok = i <= i1 && !net.innerDeckOf(w, i, side);
    if (ok && alongside) {
      const x = w.al.x[i] + w.al.tz[i] * worldT(w, i, 0, t);
      const z = w.al.z[i] - w.al.tx[i] * worldT(w, i, 0, t);
      const h = net.surfaceAt(w, i, 0, sg * foot);
      if (field.pavedByOther(x, z, h, w, 0.8, 3)) ok = false;
    }
    if (ok && a < 0) a = i;
    if (!ok && a >= 0) {
      const s0 = Math.max(
        uncut ? 0 : w.cut0,
        w.al.s[a] - (a === i0 && a > 0 ? 1 : 0),
      );
      const s1 = Math.min(
        uncut ? L : L - w.cut1,
        w.al.s[i - 1] + (i - 1 === i1 && i1 < w.al.n - 1 ? 1 : 0),
      );
      if (s1 - s0 >= 2) out.push([s0, s1]);
      a = -1;
    }
  }
  return out;
}

/** Where a way's barrier stands on one side: [from, to] arc lengths (no deck, no wall, no road alongside, no junction). */
/**
 * A pier across the deck at `fr` (half length `hn`, soffit `top`) stands clear of every road beneath, along its whole
 * length: no pavement anywhere between the land and the soffit.
 */
export function pierClear(
  field: NetField,
  w: Way,
  fr: { x: number; z: number; tx: number; tz: number },
  hn: number,
  top: number,
): boolean {
  for (const v of [-hn, -hn / 2, 0, hn / 2, hn]) {
    const x = fr.x + fr.tz * v;
    const z = fr.z - fr.tx * v;
    const g = field.ground(x, z);
    if (field.pavedByOther(x, z, (g + top) / 2, w, 1.5, (top - g) / 2 + 1.2))
      return false;
  }
  return true;
}

/** A German rail opens this far (m) either side of a side road's pavement where it meets the stage road. */
const DE_MOUTH = 3.5;
/**
 * Where a German rail (`railStyle` 'de') on the stage road opens for the side roads and tracks meeting it on side `side`:
 * [from, to] m along `w`, the side road's pavement and DE_MOUTH m either side (the rails' ends lower into the ground on
 * both sides of the mouth). Other rail styles run on as before.
 */
function railMouths(net: Network, w: Way, side: 0 | 1): [number, number][] {
  if (w.tpl.railStyle !== 'de' || !w.stage) return [];
  const out: [number, number][] = [];
  const al = w.al;
  for (const nd of net.nodes.values()) {
    if (nd.stage < 0) continue;
    for (const e of nd.ends) {
      const o = e.way;
      if (o === w || o.internal || o.stage) continue;
      // (the node's place on w: its nearest sample, within the road's width)
      let bi = -1;
      let bd = Infinity;
      for (let i = 0; i < al.n; i++) {
        const d = Math.hypot(al.x[i] - nd.x, al.z[i] - nd.z);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      }
      if (bi < 0 || bd > w.sec.paveL + w.sec.paveR + 2) continue;
      // (the side it leaves to: + = left of w, as the lateral t)
      const k = e.atEnd ? Math.max(0, o.al.n - 6) : Math.min(o.al.n - 1, 5);
      const dx = o.al.x[k] - nd.x;
      const dz = o.al.z[k] - nd.z;
      const lat = dx * al.tz[bi] - dz * al.tx[bi];
      if ((lat >= 0 ? 0 : 1) !== side) continue;
      // (a skewed road's mouth is longer along the stage)
      const sin = Math.max(0.35, Math.abs(lat) / (Math.hypot(dx, dz) || 1));
      const half = (o.sec.paveL + o.sec.paveR) / 2 / sin + DE_MOUTH;
      out.push([al.s[bi] - half, al.s[bi] + half]);
    }
  }
  return out;
}

export function barrierRuns(
  net: Network,
  field: NetField,
  w: Way,
  side: 0 | 1,
  atCutWall = false,
  minLen = 6,
): [number, number][] {
  const kind = atCutWall
    ? (w.tpl.cutBarrier ?? net.rampBarrier(w))
    : w.sec.barrier[side];
  if (!kind || w.internal) return [];
  if (side === 0 && !atCutWall && w.tpl.sharedMedian)
    minLen = Math.max(minLen, SHARED_MEDIAN_MIN);
  const sg = side === 0 ? 1 : -1;
  const t = sg * ((side === 0 ? w.sec.paveL : w.sec.paveR) + BARRIER_OFF);
  const L = w.al.length;
  const ok: boolean[] = [];
  const foot = side === 0 ? w.sec.footL : w.sec.footR;
  // (where the way carries straight on into the next piece the run goes up to its end: one line across the joint)
  const joint0 = net.nodes.get(w.nodes[0])?.kind === 'joint' && !w.merge0;
  const joint1 = net.nodes.get(w.nodes[1])?.kind === 'joint' && !w.merge1;
  const mouths = !atCutWall ? railMouths(net, w, side) : [];
  for (let i = 0; i < w.al.n; i++) {
    const s = w.al.s[i];
    // (... and never across a road joining this way, which runs on uncut past it: `throughJunctions`)
    // (nor over a car park's or a wide mouth's paving, `pavedLots`)
    if (
      inRoadMouth(w, side, s) ||
      mouths.some(([a, b]) => s > a && s < b) ||
      (net.pavedLots.length &&
        field.onLot(w.al.x[i] + w.al.tz[i] * t, w.al.z[i] - w.al.tx[i] * t))
    ) {
      ok.push(false);
      continue;
    }
    // on a deck the parapet is the barrier - except where another road runs alongside (the parapet opens there: two
    // carriageway decks side by side keep their median barrier)
    // (the median barrier runs on over a decked median: twin decks are one structure)
    let deckOk =
      w.st[i] !== ST_DECK ||
      (side === 1 && !atCutWall && net.outerBarrier(w, i) === 'jersey') ||
      (side === 0 && !atCutWall && net.medianDeckOf(w, i));
    if (!deckOk) {
      const tp = sg * (foot + 0.3);
      const px = w.al.x[i] + w.al.tz[i] * worldT(w, i, 0, tp);
      const pz = w.al.z[i] - w.al.tx[i] * worldT(w, i, 0, tp);
      deckOk = !!field.pavedByOther(
        px,
        pz,
        net.surfaceAt(w, i, 0, sg * foot),
        w,
        0.8,
        3,
      );
    }
    let good =
      deckOk &&
      (atCutWall
        ? w.wall[side][i] === WALL_CUT
        : w.wall[side][i] === 0 ||
          jerseyOnFill(net, w, side, i) ||
          net.edgeWallAt(w, i, side)) &&
      (joint0 || s > w.cut0 + 1) &&
      (joint1 || s < L - w.cut1 - 1) &&
      !(w.merge0 && s < net.rampRailFrom(w)) &&
      !(w.merge1 && L - s < net.rampRailTo(w));
    if (good) {
      const x = w.al.x[i] + w.al.tz[i] * worldT(w, i, 0, t);
      const z = w.al.z[i] - w.al.tx[i] * worldT(w, i, 0, t);
      const h = net.surfaceAt(w, i, 0, t);
      // open where a ramp merges in / out, or where the roadway alongside outranks this one (its barrier stands in
      // the gap); a painted gore alongside opens it too, up to the gore's end (the aerial photos: the hatching lies on
      // one pavement with the main road, the barrier starts behind it) (in a hall the lane wall beside it is not
      // built: the barrier runs on through, `hallLane`)
      const o = field.pavedByOther(x, z, h, w, 1.2, 3);
      // never across another road's pavement (a street crossing it at grade, a ramp's end under it): it would block
      // the lanes - a street running alongside whose edge only grazes the line keeps it (Union Tpke beside the
      // parkway west of Queens Blvd: one barrier between the two)
      // (and a street's pavement reaching over a limited-access road's barrier line is a junction beside or under it,
      // never an opening: the 2024 aerial photo at Union Tpke, 7 080-7 095, the barrier unbroken past the junction)
      const on = field.pavedByOther(x, z, h, w, 0, 3, false);
      // (a shared median: the higher road close beside has the barrier between them)
      const shared =
        side === 0 &&
        !atCutWall &&
        w.tpl.sharedMedian &&
        field.pavedByOther(x, z, h, w, SHARED_MEDIAN_REACH, 3);
      if (shared && shared.tpl.rank > w.tpl.rank) good = false;
      else if (on && !alongside(net, w, i, on, x, z) && !streetBeside(w, on))
        good = false;
      else if (o) {
        const merging = o.into.includes(w) || w.into.includes(o);
        const outranked = o.tpl.rank > w.tpl.rank;
        // (one roadbed with it: the painted gore between them, no barrier - `Network.sharedRoadbed`)
        if (merging || outranked || net.sharedRoadbed(w, o)) good = false;
      }
    }
    ok.push(good);
  }
  const out: [number, number][] = [];
  let a = -1;
  for (let i = 0; i <= ok.length; i++) {
    if (i < ok.length && ok[i]) {
      if (a < 0) a = i;
    } else if (a >= 0) {
      // (a run ending at a deck's parapet reaches into it: no gap between the parapet's end and the barrier's)
      let s0 =
        w.al.s[a] - (a > 0 && w.st[a - 1] === ST_DECK ? DECK_BARRIER_LAP : 0);
      let s1 =
        w.al.s[i - 1] +
        (i < w.al.n && w.st[i] === ST_DECK ? DECK_BARRIER_LAP : 0);
      // (on over a handover to the Jersey of the carriageway beside: `medianHandover`)
      if (side === 0 && !atCutWall)
        for (const [f, t] of w.medianLead ?? []) {
          if (Math.abs(t - s0) < 1e-6) s0 = f;
          if (Math.abs(f - s1) < 1e-6) s1 = t;
        }
      if (s1 - s0 >= minLen) out.push([s0, s1]);
      a = -1;
    }
  }
  // (an on-ramp whose rail the map runs on to the merge, `rampRails` to 0: on to its very end - or to its deck's
  // Jersey - where the road's own barrier takes over - the merging pavement beside it opened its last metres,
  // westbound video 6:30-6:31: the W-beam runs into the bridge Jersey)
  const last = out[out.length - 1];
  if (
    last &&
    !atCutWall &&
    w.merge1 &&
    net.rampRailTo(w) === 0 &&
    L - last[1] < RAMP_RAIL_END &&
    !w.st.some(
      (st, i) =>
        st === ST_DECK &&
        w.al.s[i] > last[1] &&
        !(side === 1 && net.outerBarrier(w, i) === 'jersey'),
    )
  )
    last[1] = L;
  return out;
}

/** An on-ramp's rail run on to the merge (`rampRails` to 0) reaches its end from this close (m). */
const RAMP_RAIL_END = 12;

/** How far apart (m along) the stage's median Jersey end and the end of the Jersey beside it may be: `medianHandover`. */
const HANDOVER_GAP = 12;
/** ... and how far its line may step out to meet it, past BARRIER_OFF (m). */
const HANDOVER_OUT = 2.5;
/** The stage's Jersey eases from the handover point onto its own line over this far (m). */
const HANDOVER_EASE = 20;
/** ... starting this far into the other's end (m). */
const HANDOVER_LAP = 0.3;

/**
 * Where the stage road's median Jersey starts or ends a few metres from the end of another carriageway's left Jersey
 * (the parkway's start: a carriageway merging in from the left keeps the stage's line open, the Jersey beside it ends
 * where that paving reaches the stage), the stage's Jersey runs on to that end and eases out to its line: one barrier,
 * never a hole and a sideways step between two ends. Sets `Way.medianLead` and `Way.medianBar` on the stage. Run once,
 * after the walls are decided (`barrierRuns` reads them).
 */
export function medianHandover(net: Network, field: NetField): void {
  const st = net.stage;
  if (st?.sec.barrier[0] !== 'jersey') return;
  const al = st.al;
  const pave = (i: number) => Math.abs(worldT(st, i, 0, st.sec.paveL));
  const near = new Map<number, Projection>();
  const runs = barrierRuns(net, field, st, 0);
  const ends: { s: number; dir: -1 | 1 }[] = [];
  for (const [a, b] of runs) ends.push({ s: a, dir: -1 }, { s: b, dir: 1 });
  const others = new Map<Way, [number, number][]>();
  const lead: [number, number][] = [];
  let m = st.medianBar;
  for (const end of ends) {
    const i0 = Math.min(al.n - 1, sampleAt(al, end.s));
    const px = al.x[i0];
    const pz = al.z[i0];
    let best: { s: number; d: number; q: Way; qs: number } | undefined;
    net.nearLines(
      px,
      pz,
      HANDOVER_GAP + 15,
      near,
      (q) => q.stage || q.internal || !q.sec.barrier[0],
    );
    for (const qi of near.keys()) {
      const q = net.ways[qi];
      let qr = others.get(q);
      if (!qr) others.set(q, (qr = barrierRuns(net, field, q, 0)));
      for (const [qa, qb] of qr)
        for (const qs of [qa, qb]) {
          const j = Math.min(q.al.n - 2, sampleAt(q.al, qs));
          const f = Math.min(
            1,
            Math.max(0, (qs - q.al.s[j]) / (q.al.s[j + 1] - q.al.s[j] || 1)),
          );
          const [cx, cz] = [
            q.al.x[j] + (q.al.x[j + 1] - q.al.x[j]) * f,
            q.al.z[j] + (q.al.z[j + 1] - q.al.z[j]) * f,
          ];
          const lq =
            Math.abs(worldT(q, j, f, q.sec.paveL)) + barrierOff(q, 0, j, f);
          const qx = cx + q.al.tz[j] * lq;
          const qz = cz - q.al.tx[j] * lq;
          // that end on the stage: along it behind our start (ahead of our end), on its left, a step out from our line
          const sp = net
            .nearLines(qx, qz, 15, new Map(), (o) => o !== st)
            .get(st.index);
          if (!sp) continue;
          const ds = (sp.s - end.s) * end.dir;
          if (ds < 0.5 || ds > HANDOVER_GAP) continue;
          const d = worldT(st, sp.i, sp.f, sp.t) - pave(sp.i);
          if (d < BARRIER_OFF - 0.2 || d > BARRIER_OFF + HANDOVER_OUT) continue;
          if (!best || Math.abs(ds) < Math.abs(best.s - end.s))
            best = { s: sp.s, d, q, qs };
        }
    }
    if (!best) continue;
    m ??= new Float64Array(al.n).fill(BARRIER_OFF);
    // the line from the handover point onto the stage's own: d there, easing to its offset HANDOVER_EASE on
    const sE = end.s - end.dir * HANDOVER_EASE;
    const iE = Math.min(al.n - 1, Math.max(0, sampleAt(al, sE)));
    const dE = m[iE];
    const lo = Math.min(best.s, sE);
    const hi = Math.max(best.s, sE);
    for (let i = 0; i < al.n; i++) {
      const s = al.s[i];
      if (s < lo - 2 || s > hi) continue;
      const u = Math.min(1, Math.max(0, (s - best.s) / (sE - best.s)));
      m[i] = best.d + (dE - best.d) * u;
    }
    // (a little into the other's end: no light between the two on the curve)
    const s2 = best.s + end.dir * HANDOVER_LAP;
    lead.push(end.dir < 0 ? [s2, end.s] : [end.s, s2]);
    (st.barrierJoin ??= []).push(s2);
    (best.q.barrierJoin ??= []).push(best.qs);
  }
  if (!lead.length) return;
  st.medianBar = m;
  st.medianLead = lead;
}

/**
 * The map's Jersey on the outer side (`wallStyles` barrier) over a fill wall: the barrier runs on along it (one line
 * from the bank onto the deck, not a fill-wall parapet between two Jersey ends: 82nd Rd, video 3:50-3:53), the wall
 * under it a low edge beam.
 */
export function jerseyOnFill(
  net: Network,
  w: Way,
  side: 0 | 1,
  i: number,
): boolean {
  return (
    side === 1 &&
    w.wall[side][i] === WALL_FILL &&
    net.outerBarrier(w, i) === 'jersey'
  );
}

/** Street o's pavement next to limited-access road w is never an at-grade crossing of it (only ramps meet it). */
function streetBeside(w: Way, o: Way): boolean {
  return (
    isLimited(w) &&
    !isLimited(o) &&
    !/_link$/.test(o.kind) &&
    !o.into.includes(w) &&
    !w.into.includes(o)
  );
}

/** Way o runs alongside w at w's sample i (near (x, z)): parallel to it and not merging into or out of it. */
function alongside(
  net: Network,
  w: Way,
  i: number,
  o: Way,
  x: number,
  z: number,
): boolean {
  if (o.into.includes(w) || w.into.includes(o)) return false;
  const p = net.nearLines(x, z, 40, ALONGSIDE_NEAR).get(o.index);
  if (!p) return false;
  const dot = w.al.tx[i] * o.al.tx[p.i] + w.al.tz[i] * o.al.tz[p.i];
  return Math.abs(dot) > ALONGSIDE_COS;
}
const ALONGSIDE_NEAR = new Map<number, Projection>();
const ALONGSIDE_COS = 0.97;

/** A guard rail stands on a survey plaza's paving within this of its rim (m). */
const PLAZA_RAIL_IN = 1.2;

/**
 * The barrier runs of a way's side and their kind: the section's barrier where no wall stands, and the template's
 * `cutBarrier` along its cut walls (the drive videos: a concrete barrier at the foot of the parkway's stone walls).
 */
export function barrierPlan(
  net: Network,
  field: NetField,
  w: Way,
  side: 0 | 1,
): { kind: string; runs: [number, number][] }[] {
  const byKind = new Map<string, [number, number][]>();
  const add = (k: string, a: number, b: number) => {
    if (b - a <= 0) return;
    if (!byKind.has(k)) byKind.set(k, []);
    byKind.get(k)!.push([a, b]);
  };
  const kind = w.sec.barrier[side];
  if (kind)
    // the outer side: the map's barrier for that stretch (`wallStyles` barrier), split where it changes
    for (const [s0, s1] of barrierRuns(net, field, w, side, false, 0)) {
      const kindAt = (s: number) =>
        (side === 1
          ? (net.outerBarrier(w, sampleAt(w.al, s)) ?? net.rampBarrier(w))
          : undefined) ?? kind;
      let a = s0;
      let k = kindAt(s0);
      for (const s of rowsBetween(w, s0, s1)) {
        const kk = kindAt(s);
        if (kk === k) continue;
        add(k, a, s);
        a = s;
        k = kk;
      }
      add(k, a, s1);
    }
  const cutKind = w.tpl.cutBarrier ?? net.rampBarrier(w);
  if (cutKind)
    // along the cut walls: the map's barrier at the wall's foot for that stretch (`wallStyles` cutBarrier), split where
    // it changes
    for (const [s0, s1] of barrierRuns(net, field, w, side, true, 0)) {
      const kindAt = (s: number) =>
        net.cutBarrierAt(w, sampleAt(w.al, s)) ?? cutKind;
      let a = s0;
      let k = kindAt(s0);
      for (const s of rowsBetween(w, s0, s1)) {
        const kk = kindAt(s);
        if (kk === k) continue;
        add(k, a, s);
        a = s;
        k = kk;
      }
      add(k, a, s1);
    }
  // the map's dividers (`divider` patches): a Jersey there, in place of whatever else that side had
  const div = net.dividerRuns(w, side);
  if (div.length) {
    for (const [k, pieces] of byKind)
      byKind.set(
        k,
        pieces.flatMap(([a, b]) => {
          let segs: [number, number][] = [[a, b]];
          for (const [c, d] of div)
            segs = segs.flatMap(([p, q]): [number, number][] =>
              q <= c || p >= d
                ? [[p, q]]
                : [
                    ...(p < c ? [[p, c] as [number, number]] : []),
                    ...(q > d ? [[d, q] as [number, number]] : []),
                  ],
            );
          return segs;
        }),
      );
    for (const [a, b] of div) add('jersey', a, b);
  }
  // one line where a run along a wall and one past it meet (a sample apart): no hole and no two ends between them
  const out: { kind: string; runs: [number, number][] }[] = [];
  for (const [k, pieces] of byKind) {
    if (k === 'none') continue;
    pieces.sort((p, q) => p[0] - q[0]);
    const runs: [number, number][] = [];
    for (const [a, b] of pieces) {
      const last = runs[runs.length - 1];
      if (last && a - last[1] <= BARRIER_JOIN) last[1] = Math.max(last[1], b);
      else runs.push([a, b]);
    }
    // (a guard rail along a ramp onto a survey plaza: up to where its line leaves the paving's edge, not on across the
    // plaza's crosswalks and corners)
    if (w.plazaCut && k !== 'jersey')
      for (const r of runs) {
        const t =
          (side === 0 ? 1 : -1) *
          ((side === 0 ? w.sec.paveL : w.sec.paveR) + BARRIER_OFF);
        const onIt = (s: number) => {
          const fr = frameAt(w, s);
          const [x, z] = lat(fr, worldT(w, fr.i, fr.f, t));
          return net.plazas.some(
            (pl) =>
              inPolygon(pl.area, x, z) &&
              polygonDistance(pl.area, x, z) > PLAZA_RAIL_IN,
          );
        };
        while (r[1] > r[0] && onIt(r[1])) r[1] -= 0.5;
        while (r[0] < r[1] && onIt(r[0])) r[0] += 0.5;
      }
    const kept = runs.filter(([a, b]) => b - a >= BARRIER_MIN);
    if (kept.length) out.push({ kind: k, runs: kept });
  }
  // where one kind ends just short of the next one's start (the outer rail up to the cut's Jersey): the earlier runs on
  // to it, no gap between them
  const starts = out.flatMap((p) => p.runs.map((r) => r[0]));
  for (const p of out)
    for (const r of p.runs) {
      const next = starts.filter(
        (a) => a > r[1] && a - r[1] <= BARRIER_KIND_JOIN,
      );
      if (next.length) r[1] = Math.min(...next);
    }
  return out;
}

/**
 * The world lateral (m, + = left of w's line, as `lat`) of the centre of w's barrier on `side` at arc length s, where a
 * barrier stands there (`barrierPlan`), else undefined: a sign gantry's post stands on it (overhead-signs.ts).
 */
export function barrierLateral(
  net: Network,
  field: NetField,
  w: Way,
  s: number,
  side: 0 | 1,
  /** Plans already made, by `w.index * 2 + side` (many lookups on the same ways). */
  plans?: Map<number, ReturnType<typeof barrierPlan>>,
): number | undefined {
  return barrierInfo(net, field, w, s, side, plans)?.lat;
}

/** `barrierLateral` and the barrier's kind (`jersey` or a rail kind) at that spot. */
export function barrierInfo(
  net: Network,
  field: NetField,
  w: Way,
  s: number,
  side: 0 | 1,
  plans?: Map<number, ReturnType<typeof barrierPlan>>,
): { lat: number; kind: string } | undefined {
  const key = w.index * 2 + side;
  let plan = plans?.get(key);
  if (!plan) {
    plan = barrierPlan(net, field, w, side);
    plans?.set(key, plan);
  }
  for (const { kind, runs } of plan)
    for (const [a, b] of runs) {
      if (s < a || s > b) continue;
      const fr = frameAt(w, s);
      const sg = side === 0 ? 1 : -1;
      const t =
        sg *
        ((side === 0 ? w.sec.paveL : w.sec.paveR) +
          barrierOff(w, side, fr.i, fr.f));
      return { lat: sideShift(fr, side) + t, kind };
    }
  return undefined;
}

/** The world point (x, z) of the centre of w's barrier on `side` at arc length s (`barrierLateral`), if one stands. */
export function barrierPoint(
  net: Network,
  field: NetField,
  w: Way,
  s: number,
  side: 0 | 1,
): [number, number] | undefined {
  return barrierPointInfo(net, field, w, s, side)?.pt;
}

/** `barrierPoint` and the barrier's kind. */
export function barrierPointInfo(
  net: Network,
  field: NetField,
  w: Way,
  s: number,
  side: 0 | 1,
): { pt: [number, number]; kind: string } | undefined {
  const b = barrierInfo(net, field, w, s, side);
  return b && { pt: lat(frameAt(w, s), b.lat), kind: b.kind };
}

/** A precast Jersey section's model (m along) and a W-beam panel's (two post spacings). */
const JERSEY_PIECE = JERSEY_SEG + JERSEY_LAP;
const RAIL_PIECE = 4;
/** A Jersey's base runs down to the lower carriageway from this much under it (m), this far into the paving. */
const PLINTH_MIN = 0.03;
const PLINTH_SINK = 0.05;
/** Metres of a barrier strip per unit of its uv (`Parts` `jersey`). */
const BARRIER_TILE = 4;
/** A W-beam panel's middle row off its chord by more than this (m): two short panels there. */
const RAIL_BEND = 0.02;
const pieceRow = (d: number, u: number): Row => ({
  x: d,
  z: 0,
  y: 0,
  tx: 1,
  tz: 0,
  d: u + d,
  hw: 0,
});
/**
 * The Jersey section: v1's profile, its foot band shaded `grime`, a dark joint at both ends and closed end faces; the
 * texture from `u0` m along (the narrow top runs across the tile's top rows, not one row smeared along).
 */
function jerseyModel(grime: number, u0: number): Builder {
  const b = new Builder(4);
  const L = JERSEY_PIECE;
  const rows = [0, JERSEY_JOINT, L - JERSEY_JOINT, L].map((d) =>
    pieceRow(d, u0),
  );
  for (let k = 0; k + 1 < JERSEY.length; k++) {
    const [pa, ya] = JERSEY[k];
    const [pb, yb] = JERSEY[k + 1];
    const f = Math.min(ya, yb) < JERSEY_GRIME_Y ? grime : 1;
    const v0 = b.pos.length / 3;
    b.strip(rows, [pa, ya, 0], [pb, yb, 0], [f, f, f], true, true);
    const top = ya === JERSEY_H && yb === JERSEY_H;
    for (let v = v0; v < b.pos.length / 3; v++) {
      const row = (v - v0) >> 1;
      if (row === 0 || row === rows.length - 1)
        for (let c = 0; c < 3; c++) b.col[v * 3 + c] *= JERSEY_JOINT_SHADE;
      if (top) {
        const o = (v - v0) & 1 ? pb : pa;
        b.uv[v * 2 + 1] = (JERSEY_H - 0.15 + (o - JERSEY[k][0])) / 4;
      }
    }
  }
  // the end faces (the profile, fanned from its middle), each facing out of the section
  const n = JERSEY.length;
  let cy = 0;
  for (const [, y] of JERSEY) cy += y / n;
  for (const [d, out] of [
    [0, -1],
    [L, 1],
  ] as const) {
    const v0 = b.pos.length / 3;
    const shade = JERSEY_JOINT_SHADE * grime;
    b.pos.push(d, cy, 0);
    b.col.push(shade, shade, shade);
    b.uv.push(0, cy / 4);
    for (const [o, y] of JERSEY) {
      b.pos.push(d, y, -o);
      b.col.push(shade, shade, shade);
      b.uv.push(o / 4, y / 4);
    }
    for (let k = 0; k + 1 < n; k++)
      if (out > 0) b.idx.push(v0, v0 + 2 + k, v0 + 1 + k);
      else b.idx.push(v0, v0 + 1 + k, v0 + 2 + k);
  }
  return b;
}
/** German rail (`railStyle` 'de'): the post's centre behind the beam's ribs (m), the ramp at a free end (m long, m
 * down), a delineator cap every this many m, its top over the ground (m), its colours (linear). */
const DE_POST_BACK = 0.25;
const DE_RAMP = 12;
const DE_DROP = 0.8;
const DE_DELINEATOR = 50;
const DE_CAP_TOP = 1.02;
const DE_WHITE: RGB = [0.78, 0.78, 0.76];
const DE_BLACK: RGB = [0.03, 0.03, 0.03];
/**
 * A German rail post on side `sg` (+1 left of the way): the Sigma section (a 10 cm deep C of pressed steel, its back
 * to the road, open away from it) up to just under the beam's top, and the spacer that holds the beam off it.
 */
function sigmaPost(sg: number): Builder {
  const b = new Builder(8);
  // (+Z = left of travel: the road is at -sg)
  const road = -sg;
  // the back (web) facing the road, the two flanges, their lips
  b.box(0, road * 0.05, 1, 0, 0.03, 0.003, -0.2, 0.72, RAIL_POST);
  for (const e of [-1, 1]) {
    b.box(e * 0.028, 0, 1, 0, 0.003, 0.05, -0.2, 0.72, RAIL_POST);
    b.box(e * 0.02, -road * 0.048, 1, 0, 0.008, 0.003, -0.2, 0.72, RAIL_POST);
  }
  // the spacer from the post's back to the beam's back (a deep C on its side)
  const back = DE_POST_BACK - 0.08 - 0.05;
  b.box(
    0,
    road * (0.05 + back / 2),
    1,
    0,
    0.035,
    back / 2,
    0.47,
    0.75,
    RAIL_STEEL,
  );
  return b;
}
/** The W-beam panel on side `sg` (ribs to the road), its grime map from u0 (u = along / 8, v = height). */
function railModel(sg: number, u0: number): Builder {
  const b = new Builder(8);
  const rows = [pieceRow(0, 0), pieceRow(RAIL_PIECE, 0)];
  for (let k = 0; k + 1 < RAIL.length; k++) {
    const v0 = b.pos.length / 3;
    const [oa, ya] = RAIL[k];
    const [ob, yb] = RAIL[k + 1];
    b.strip(rows, [sg * oa, ya, 0], [sg * ob, yb, 0], RAIL_STEEL);
    for (let v = v0, j = 0; v < b.pos.length / 3; v++, j++) {
      b.uv[v * 2] = u0 + rows[j >> 1].d / 8;
      b.uv[v * 2 + 1] = j & 1 ? yb : ya;
    }
  }
  return b;
}

/**
 * Where the map makes a cut wall the road's edge (`wallStyles` cutBarrier 'none'): a concrete apron at the road edge's
 * level from the pavement to the wall's face, no earth between them (drive video 1:42). The same under a cut's Jersey.
 */
export function wallAprons(
  net: Network,
  field: NetField,
  w: Way,
  parts: Parts,
  tiles: Tiles,
): void {
  if (!w.tpl.cutBarrier) return;
  for (const side of [0, 1] as const) {
    const sg = side === 0 ? 1 : -1;
    const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
    const foot = side === 0 ? w.sec.footL : w.sec.footR;
    for (const [s0, s1] of barrierRuns(net, field, w, side, true, 0)) {
      let rows: Row[] = [];
      let face: number[] = [];
      let frs: Frame[] = [];
      let low = false;
      const flush = () => {
        if (rows.length >= 2 && low) {
          // (at a low wall the lane's own asphalt runs on as the shoulder up to its foot: drive video 1:39)
          const acc = tiles.at(pavedMat(w, frs[0].s), rows[0].x, rows[0].z);
          const vs = rows.map((r, k) =>
            [sg * pave, sg * face[k]].map((t) => {
              const [x, z] = lat(frs[k], t);
              return acc.v(x, r.y, z, t / TEX, frs[k].s / TEX);
            }),
          );
          for (let k = 0; k + 1 < rows.length; k++)
            if (side === 0)
              acc.quad(vs[k][0], vs[k][1], vs[k + 1][0], vs[k + 1][1]);
            else acc.quad(vs[k][1], vs[k][0], vs[k + 1][1], vs[k + 1][0]);
        } else if (rows.length >= 2) {
          // (the face's lateral varies along: one strip per row pair, from the pavement edge to the face)
          const p = parts.at(rows[0].x, rows[0].z);
          for (let k = 0; k + 1 < rows.length; k++) {
            const pr = [rows[k], rows[k + 1]];
            const o = Math.min(face[k], face[k + 1]);
            p.conc.strip(
              pr,
              side === 0 ? [sg * pave, 0, 0] : [sg * o, 0, 0],
              side === 0 ? [sg * o, 0, 0] : [sg * pave, 0, 0],
              APRON,
              false,
            );
          }
        }
        rows = [];
        face = [];
        frs = [];
      };
      for (const s of rowsBetween(w, s0, s1)) {
        const i = sampleAt(w.al, s);
        // (and under a Jersey at the road edge in a cut: the apron on to the wall's face behind it, no earth strip on the
        // trench floor between the two - the Union Tpke trench, 6 620-6 960)
        const ck = net.cutBarrierAt(w, i) ?? w.tpl.cutBarrier;
        if (ck !== 'none' && ck !== 'jersey') {
          flush();
          continue;
        }
        const lw = side === 1 && net.lowWallAt(w, i) !== undefined;
        if (lw !== low) {
          if (rows.length) {
            // (the run goes on in the other colour from this row)
            const r = rows[rows.length - 1];
            const f = face[face.length - 1];
            const q = frs[frs.length - 1];
            flush();
            rows.push(r);
            face.push(f);
            frs.push(q);
          }
          low = lw;
        }
        const fr = frameAt(w, s);
        rows.push(
          rowOf(
            fr,
            net.surfaceAt(w, fr.i, fr.f, sg * pave) + 0.01,
            sideShift(fr, side),
          ),
        );
        face.push(foot + wallOff(w, i, side));
        frs.push(fr);
      }
      flush();
    }
  }
}

/**
 * The pavement edge of the road a street runs on as at its `end` (0 first, 1 last), on that street's `side`: how far
 * out it meets the street's end (m) and its slope there, out per metre into the street.
 */
function nextKerb(
  net: Network,
  w: Way,
  end: 0 | 1,
  side: 0 | 1,
): { t: number; slope: number } | undefined {
  const at = (q: Way, e: 0 | 1) => (e ? q.al.n - 1 : 0);
  const i = at(w, end);
  const [tx, tz] = [w.al.tx[i], w.al.tz[i]];
  const sg = side === 0 ? 1 : -1;
  for (const q of net.ways) {
    if (q === w || q.stage || q.internal) continue;
    for (const e of [0, 1] as const) {
      const j = at(q, e);
      if (Math.hypot(w.al.x[i] - q.al.x[j], w.al.z[i] - q.al.z[j]) > 1)
        continue;
      // (drawn from the same end, the two run opposite ways: left and right swapped)
      const sd = e === end ? 1 - side : side;
      const o = sd === 0 ? q.sec.paveL : -q.sec.paveR;
      const dx = q.al.x[j] + q.al.tz[j] * o - w.al.x[i];
      const dz = q.al.z[j] - q.al.tx[j] * o - w.al.z[i];
      // (its direction into the street)
      const into = e ? 1 : -1;
      const [qx, qz] = [q.al.tx[j] * into, q.al.tz[j] * into];
      const on = Math.abs(qx * tx + qz * tz);
      if (on < 0.5) return undefined;
      const slope = (sg * (qx * tz - qz * tx)) / on;
      const along = (dx * tx + dz * tz) * (end ? -1 : 1);
      return { t: sg * (dx * tz - dz * tx) - slope * along, slope };
    }
  }
  return undefined;
}

/**
 * A street in an open cut (its approach to a short tunnel, Austin St at 7 140 m) and in that tunnel: the strip between its
 * pavement edge and the wall's face is a concrete walk a kerb's height over the road, no earth on the trench floor.
 */
export function cutVerges(
  net: Network,
  field: NetField,
  w: Way,
  parts: Parts,
): void {
  if (w.stage || w.tpl.cutBarrier || w.internal) return;
  const ports = streetPortals(net);
  // (a trench: walls both sides, near a street tunnel's portal - not a street along a cut wall with a grass verge)
  const trench = (i: number) =>
    w.wall[0][i] === WALL_CUT &&
    w.wall[1][i] === WALL_CUT &&
    ports.some(
      ([x, z]) => Math.hypot(w.al.x[i] - x, w.al.z[i] - z) < CUT_VERGE_PORTAL,
    );
  for (const side of [0, 1] as const) {
    const sg = side === 0 ? 1 : -1;
    const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
    const foot = side === 0 ? w.sec.footL : w.sec.footR;
    const cut = (i: number) =>
      trench(i) &&
      (w.st[i] === ST_TUNNEL ||
        foot + wallOff(w, i, side) - pave > CUT_VERGE_MIN);
    let i0 = -1;
    for (let i = 0; i <= w.al.n; i++) {
      if (i < w.al.n && cut(i)) {
        if (i0 < 0) i0 = i;
        continue;
      }
      if (i0 >= 0 && i - 1 > i0) {
        const rows: Row[] = [];
        const face: number[] = [];
        // (its kerb: along the road's edge, from the next way's where that road is narrower - a tunnel wider than the
        // street before it: one smooth line on through the portal, no step or notch in the walk)
        const inner: number[] = [];
        const ends = [w.al.s[i0], w.al.s[i - 1]];
        const len = Math.min(WALK_TAPER, (ends[1] - ends[0]) * 0.45);
        const at = rowsBetween(w, ends[0], ends[1]);
        const tapers = ([0, 1] as const).map((end) => {
          const own = end ? i - 1 === w.al.n - 1 : i0 === 0;
          const next = own ? nextKerb(net, w, end, side) : undefined;
          return next && next.t < pave - 0.05 ? next : undefined;
        });
        tapers.forEach((t, end) => {
          if (!t) return;
          for (let u = 0.5; u <= len; u += u < 3 ? 0.5 : 1) {
            const s = ends[end] + (end ? -u : u);
            if (s > ends[0] + 0.1 && s < ends[1] - 0.1) at.push(s);
          }
        });
        at.sort((a, b) => a - b);
        for (const s of at) {
          const fr = frameAt(w, s);
          let t = pave;
          tapers.forEach((from, end) => {
            const u = Math.abs(s - ends[end]) / len;
            if (!from || u >= 1) return;
            // (a cubic: on along the next way's edge at the end, along this road's own at `len`)
            const k = u * u * (3 - 2 * u);
            const on = from.slope * len * u * (1 - u) * (1 - u);
            t = Math.min(t, from.t + (pave - from.t) * k + on);
          });
          inner.push(t);
          rows.push(
            rowOf(
              fr,
              net.surfaceAt(w, fr.i, fr.f, sg * (pave - 0.01)) + CUT_WALK,
              sideShift(fr, side),
            ),
          );
          face.push(foot + wallOff(w, sampleAt(w.al, s), side));
        }
        // (on past the way's own end: at a bend the next way's walk leaves a wedge open)
        for (const end of [0, 1]) {
          if (end ? i - 1 < w.al.n - 1 : i0 > 0) continue;
          const r = rows[end ? rows.length - 1 : 0];
          const on = end ? CUT_WALK_ON : -CUT_WALK_ON;
          const next = {
            ...r,
            x: r.x + r.tx * on,
            y: r.y - 0.02,
            z: r.z + r.tz * on,
            d: r.d + on,
          };
          if (end) {
            rows.push(next);
            face.push(face[face.length - 1]);
            inner.push(
              inner[inner.length - 1] - (tapers[1]?.slope ?? 0) * CUT_WALK_ON,
            );
          } else {
            rows.unshift(next);
            face.unshift(face[0]);
            inner.unshift(inner[0] - (tapers[0]?.slope ?? 0) * CUT_WALK_ON);
          }
        }
        const p = parts.at(rows[0].x, rows[0].z);
        // (over the land drawn at the wall's foot where it lies higher: the apron rises to it, no earth showing)
        const rise = (r: Row, t: number) =>
          Math.max(
            0,
            field.ground(r.x + r.tz * t, r.z - r.tx * t) -
              field.meshSink(r.x + r.tz * t, r.z - r.tx * t) -
              r.y +
              0.03,
          );
        for (let k = 0; k + 1 < rows.length; k++) {
          const pr = [k, k + 1].map((q) => ({ ...rows[q], hw: inner[q] }));
          // (on into the wall's body: no strip of earth left at its foot)
          const o = Math.min(face[k], face[k + 1]) + CUT_WALK_IN;
          const dIn = Math.max(...pr.map((r) => rise(r, sg * (pave + 0.2))));
          const dOut = Math.max(
            ...pr.map((r) => rise(r, sg * (o - CUT_WALK_IN - 0.2))),
          );
          p.conc.strip(
            pr,
            side === 0 ? [0, dIn, sg] : [sg * o, dOut, 0],
            side === 0 ? [sg * o, dOut, 0] : [0, dIn, sg],
            APRON,
            false,
          );
          // (its kerb face to the road)
          const foot: [number, number, number] = [0, -CUT_WALK - 0.05, sg];
          const top: [number, number, number] = [0, dIn, sg];
          p.conc.strip(
            pr,
            side === 0 ? foot : top,
            side === 0 ? top : foot,
            APRON,
          );
          // (and its ends closed: the road beyond may be wider)
          for (const q of [k ? -1 : 0, k + 2 === rows.length ? 1 : -1]) {
            if (q < 0) continue;
            const r = pr[q];
            const end = [sg * r.hw, sg * o].map((t, c) => ({
              x: r.x + r.tz * t,
              z: r.z - r.tx * t,
              bot: r.y - CUT_WALK - 0.05,
              top: r.y + (c ? dOut : dIn),
            }));
            p.conc.wall(end, APRON);
            p.conc.wall([...end].reverse(), APRON);
          }
        }
      }
      i0 = -1;
    }
  }
}
/** A cut wall's face this far out past the pavement edge at least (m) has an apron in front of it (`cutVerges`), within
 * this far of a street tunnel's portal (m). */
const CUT_VERGE_MIN = 0.3;
/** ... a walk this far over the road (m). */
const CUT_WALK = 0.16;
/** ... and this far on under the wall's face (m). */
const CUT_WALK_IN = 0.7;
/** ... and this far on past the end of its way (m). */
const CUT_WALK_ON = 0.5;
/** ... its kerb line drawn in over this far along (m) where the road gets wider at a portal. */
const WALK_TAPER = 14;
const CUT_VERGE_PORTAL = 60;
/** The portals (x, z) of the streets' tunnels (not the stage road's), once per network. */
const portalsOf = new WeakMap<Network, [number, number][]>();
function streetPortals(net: Network): [number, number][] {
  let ps = portalsOf.get(net);
  if (ps) return ps;
  ps = [];
  for (const w of net.ways) {
    if (w.stage || w.internal) continue;
    for (let i = 0; i < w.al.n; i++)
      if (
        w.st[i] === ST_TUNNEL &&
        (i === 0 ||
          i === w.al.n - 1 ||
          w.st[i - 1] !== ST_TUNNEL ||
          w.st[i + 1] !== ST_TUNNEL)
      )
        ps.push([w.al.x[i], w.al.z[i]]);
  }
  portalsOf.set(net, ps);
  return ps;
}

export function barriers(
  net: Network,
  field: NetField,
  w: Way,
  parts: Parts,
): void {
  for (const side of [0, 1] as const) {
    const sg = side === 0 ? 1 : -1;
    const t = sg * ((side === 0 ? w.sec.paveL : w.sec.paveR) + BARRIER_OFF);
    for (const { kind, runs } of barrierPlan(net, field, w, side))
      for (const [s0, s1] of runs) {
        const rows: Row[] = [];
        // (the stage road's median Jersey centred in a shared median: each row moved out by its own offset, `barrierOff`)
        const rowAt = (fr: Frame): Row => {
          const off = barrierOff(w, side, fr.i, fr.f) - BARRIER_OFF;
          return rowOf(
            fr,
            jerseyFoot(net, w, side, fr.i, fr.f),
            sideShift(fr, side) + sg * off,
          );
        };
        for (const s of rowsBetween(w, s0, s1)) rows.push(rowAt(frameAt(w, s)));
        if (rows.length < 2) continue;
        const p = parts.at(rows[0].x, rows[0].z);
        if (kind === 'jersey') {
          // one strip per precast section: a dark joint between them, each a little lighter / darker (weathering)
          const row = (d: number) => rowAt(frameAt(w, d));
          let j = 0;
          // (the sections start at the run's start: where it carries on from the previous way piece, a joint there -
          // a colour changes only at a section's joint, never part way along one)
          for (let a = s0; a < s1; a += JERSEY_SEG) {
            const lo = a;
            const hi = Math.min(s1, a + JERSEY_SEG + JERSEY_LAP);
            if (hi - lo < 0.3) continue;
            const seg: Row[] = [row(lo)];
            while (j < rows.length && rows[j].d <= lo + 0.3) j++;
            for (let k = j; k < rows.length && rows[k].d < hi - 0.3; k++)
              seg.push(rows[k]);
            seg.push(row(hi));
            // a free run end (not where the run carries on into the next way piece) turns down into the ground over
            // JERSEY_END m: the sloped end of a precast run (drive videos 5:45-5:49 at the ramp merges)
            let sloped = false;
            // (nor where it carries on into the Jersey of the carriageway beside: `medianHandover`)
            const joined = (s: number) =>
              side === 0 &&
              !!w.barrierJoin?.some((j) => Math.abs(j - s) < 0.05);
            for (const r of seg) {
              const fromA =
                s0 > w.cut0 + 1 && !joined(s0) ? r.d - s0 : Infinity;
              const toB =
                s1 < w.al.length - w.cut1 - 1 && !joined(s1)
                  ? s1 - r.d
                  : Infinity;
              const k = Math.min(fromA, toB) / JERSEY_END;
              if (k < 1) {
                r.y -= JERSEY_H * (1 - Math.max(0, k)) * 1.05;
                sloped = true;
              }
            }
            const n = Math.round(a / JERSEY_SEG);
            const weathered = net.weatheredAt(w, sampleAt(w.al, a));
            // (between two carriageways at different levels: the base carried down to the lower one's paving)
            const drops = seg.map((r) => {
              const fr = frameAt(w, r.d);
              return jerseyDrop(net, w, side, fr.i, fr.f);
            });
            const plinth = (at: number, drop: number) => {
              if (drop < PLINTH_MIN) return;
              const deep = drop + PLINTH_SINK;
              const [top, foot]: [number, number, number][] = [
                [t + at, 0, 0],
                [t + at, -deep, 0],
              ];
              const v0 = p.jersey.uv.length;
              p.jersey.strip(
                seg,
                at < 0 ? foot : top,
                at < 0 ? top : foot,
                jerseyColor(w, side, n, 0, weathered),
                true,
                true,
              );
              // (the picture starts at the foot: the plinth wears its lowest band again, not one row of it drawn out)
              const uv = p.jersey.uv;
              for (let k = v0 + 1; k < uv.length; k += 2)
                uv[k] += deep / BARRIER_TILE;
            };
            plinth(JERSEY[0][0], Math.max(...drops));
            plinth(JERSEY[JERSEY.length - 1][0], -Math.min(...drops));
            // (a straight section: a copy of the precast model, end to end along its chord; a turned-down end swept)
            if (!sloped) {
              const look = jerseyLook(w, side, n, weathered);
              const u0 = (((n % 3) + 3) % 3) * JERSEY_SEG;
              const key = parts.pieces.model(`jersey:${look.grime}:${u0}`, () =>
                jerseyModel(look.grime, u0),
              );
              const r0 = seg[0];
              const r1 = seg[seg.length - 1];
              parts.pieces.place(
                'jersey',
                key,
                JERSEY_PIECE,
                [r0.x + r0.tz * t, r0.y, r0.z - r0.tx * t],
                [r1.x + r1.tz * t, r1.y, r1.z - r1.tx * t],
                look.base,
              );
              continue;
            }
            for (let k = 0; k + 1 < JERSEY.length; k++) {
              const [pa, ya] = JERSEY[k];
              const [pb, yb] = JERSEY[k + 1];
              p.jersey.strip(
                seg,
                [t + pa, ya, 0],
                [t + pb, yb, 0],
                jerseyColor(w, side, n, Math.min(ya, yb), weathered),
                true,
                true,
              );
            }
          }
          // the chain-link on the median barrier where the map has one (`medianFences`)
          if (side === 0 && w.stage) {
            let run: Row[] = [];
            const flush = () => {
              if (run.length >= 2)
                chainLink(
                  p,
                  run,
                  t,
                  JERSEY_H,
                  MEDIAN_FENCE_H,
                  p.mfence,
                  MEDIAN_FENCE_POST,
                );
              run = [];
            };
            for (const r of rows) {
              const fr = frameAt(w, r.d);
              if (net.medianFenceAt(w, fr.f < 0.5 ? fr.i : fr.i + 1))
                run.push(r);
              else flush();
            }
            flush();
          }
        } else {
          // the galvanised W-beam on posts every 2 m of the hand-placed rails (barrier-mesh.ts `RAIL`, its grime map:
          // u = along / 8, v = height), the ribs facing the road
          const de = w.tpl.railStyle === 'de';
          const beamT = t - sg * 0.12;
          const postT = beamT + sg * (de ? DE_POST_BACK : 0.14);
          const ramped = new Set<Row>();
          if (de) {
            // (a German rail's free end - a side-road mouth, the run's start or end, not where it carries on into the
            // next piece of the way - goes down into the ground over DE_RAMP m, posts and all)
            const L = w.al.length;
            const joint0 =
              net.nodes.get(w.nodes[0])?.kind === 'joint' && !w.merge0;
            const joint1 =
              net.nodes.get(w.nodes[1])?.kind === 'joint' && !w.merge1;
            const joined = (s: number) =>
              !!w.barrierJoin?.some((j) => Math.abs(j - s) < 0.05);
            const free0 = !(joint0 && s0 < 0.1) && !joined(s0);
            const free1 = !(joint1 && s1 > L - 0.1) && !joined(s1);
            for (const r of rows) {
              const k =
                Math.min(
                  free0 ? r.d - s0 : Infinity,
                  free1 ? s1 - r.d : Infinity,
                ) / DE_RAMP;
              if (k < 1) {
                r.y -= DE_DROP * (1 - Math.max(0, k)) ** 1.5;
                ramped.add(r);
              }
            }
          }
          const at = (r: Row, off: number): [number, number, number] => [
            r.x + r.tz * off,
            r.y,
            r.z - r.tx * off,
          ];
          // (a panel over two rows - 4 m, its posts 2 m apart - copies of one model along their chords)
          // (one post spacing where the row between bends off the chord: a tight ramp's rail is curved to it)
          for (let k = 0; k + 1 < rows.length;) {
            let e = Math.min(k + 2, rows.length - 1);
            if (e === k + 2) {
              const [ax, , az] = at(rows[k], beamT);
              const [mx, my, mz] = at(rows[k + 1], beamT);
              const [bx, by, bz] = at(rows[e], beamT);
              const f = (rows[k + 1].d - rows[k].d) / (rows[e].d - rows[k].d);
              const [, ay] = at(rows[k], beamT);
              if (
                Math.hypot(ax + (bx - ax) * f - mx, az + (bz - az) * f - mz) >
                  RAIL_BEND ||
                Math.abs(ay + (by - ay) * f - my) > RAIL_BEND
              )
                e = k + 1;
            }
            const u0 = (((rows[k].d / 8) % 1) + 1) % 1 < 0.5 ? 0 : 0.5;
            const key = parts.pieces.model(`rail:${sg}:${u0}`, () =>
              railModel(sg, u0),
            );
            parts.pieces.place(
              'rail',
              key,
              RAIL_PIECE,
              at(rows[k], beamT),
              at(rows[e], beamT),
            );
            // (a German course rail: a second beam under the first on the same posts, the motorsport double rail)
            if (de) {
              const lo = (r: Row): [number, number, number] => {
                const q = at(r, beamT);
                return [q[0], q[1] - TIER2, q[2]];
              };
              parts.pieces.place(
                'rail',
                key,
                RAIL_PIECE,
                lo(rows[k]),
                lo(rows[e]),
              );
            }
            k = e;
          }
          const post = de
            ? parts.pieces.model(`rail:post:de:${sg}`, () => sigmaPost(sg))
            : parts.pieces.model('rail:post', () => {
                const b = new Builder(8);
                b.box(0, 0, 1, 0, 0.045, 0.04, -0.2, 0.78, RAIL_POST);
                return b;
              });
          for (const r of rows)
            if (Math.round(r.d) % 2 === 0) {
              const q = at(r, postT);
              parts.pieces.place('rail', post, 1, q, [
                q[0] + r.tx,
                q[1],
                q[2] + r.tz,
              ]);
              // the white delineator cap on a post every 50 m (by the way's own metres), its black band at the top
              if (
                de &&
                !ramped.has(r) &&
                Math.round(r.d) % DE_DELINEATOR === 0
              ) {
                const top = r.y + DE_CAP_TOP;
                p.paint.box(
                  q[0],
                  q[2],
                  r.tx,
                  r.tz,
                  0.05,
                  0.035,
                  top - 0.42,
                  top - 0.12,
                  DE_WHITE,
                );
                p.paint.box(
                  q[0],
                  q[2],
                  r.tx,
                  r.tz,
                  0.052,
                  0.037,
                  top - 0.12,
                  top,
                  DE_BLACK,
                );
              }
            }
        }
      }
  }
}
