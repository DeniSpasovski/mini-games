import { hashString, Rng } from '../../../../shared/rng';
import type { StaticCollider } from '../../physics/types';
import { railBand } from '../barriers';
import type { ScatterInstance } from '../scatter';
import { onWheels } from '../street-dressing';
import {
  type Projection,
  inPolygon,
  pointAt,
  polygonDistance,
  sampleAt,
} from './alignment';
import type { NetField } from './field';
import {
  BARRIER_OFF,
  barrierPlan,
  hallLane,
  JERSEY_END,
  JERSEY_H,
  PARAPET_H,
  PARAPET_IN,
  PARAPET_OUT,
  bridgePoint,
  bridgeTop,
  deckParapetRuns,
  deckSpan,
  pierClear,
  fenceBesideRuns,
  roadFenceRuns,
} from './mesh';
import {
  BARREL_ACROSS,
  BARREL_ALONG,
  BARREL_BACK,
  BARREL_CLEAR,
  BARREL_R,
  barrierOff,
  jerseyFoot,
  DECK_DEPTH,
  hostCut,
  type Network,
  runsOf,
  WALK_WALL_W,
  ST_DECK,
  ST_GROUND,
  WALL_CUT,
  WALL_FILL,
  WALL_NONE,
  type Way,
  wallOff,
  worldT,
} from './network';

/**
 * What the v2 template elements put along the roads: street lamps on the sidewalks, trees in the tree lawns / pits,
 * parked cars in the parking lanes, traffic signals at signalled junctions - as fixed scatter instances - and the solid
 * parts: barriers, deck parapets, retaining walls and piers as box colliders. Pure (the world tests run it).
 */

const yawAlong = (dx: number, dz: number): number => -Math.atan2(dz, dx);
const yawToward = (dx: number, dz: number): number => Math.atan2(dx, dz);
/** The furthest the survey's kerb steps out past the template's pavement edge (m): further is a junction, not a kerb. */
const KERB_OUT_MAX = 6;
/** A signal at a survey plaza's junction: on the first raised island / corner within this past the kerb line (m). */
const PLAZA_SIGNAL_REACH = 8;
/** A street with more than this much of it inside survey plazas keeps its cars, trees and lamps there (m) ... */
const PLAZA_BLOCK = 50;
/** ... this far off its junction (stop line and crosswalk, m). */
const PLAZA_CLEAR = 18;
/** A parked car's middle is at least this far off a survey plaza's kerb (m). */
const CAR_HALF = 0.95;
/** ... moved in from its street's own edge up to this (m). */
const PARK_IN_MAX = 1.5;
/** Nothing parked / planted this close to a junction polygon (m). */
const JUNCTION_GAP = 8;
/** A verge lamp within this far (m along) past a retaining wall's end stands on that wall's coping instead, ... */
const LAMP_WALL_REACH = 8;
/** ... this far back from the wall's end (m). */
const LAMP_WALL_IN = 0.8;
/** The last sample of a cut wall on `side` within `reach` m of sample i (searching out from i), or -1. */
function wallEnd(w: Way, side: 0 | 1, i: number, reach: number): number {
  const s = w.al.s[i];
  for (let d = 1; d < w.al.n; d++) {
    let any = false;
    for (const j of [i - d, i + d]) {
      if (j < 0 || j >= w.al.n || Math.abs(w.al.s[j] - s) > reach) continue;
      any = true;
      if (w.wall[side][j] === WALL_CUT) return j;
    }
    if (!any) return -1;
  }
  return -1;
}
const CAR_SLOT = 6.4;

interface Fr {
  x: number;
  z: number;
  tx: number;
  tz: number;
  i: number;
  f: number;
}
function frameAt(w: Way, s: number): Fr {
  const p = pointAt(w.al, s, { x: 0, z: 0, tx: 0, tz: 0 });
  const i = sampleAt(w.al, s);
  const ds = w.al.s[i + 1] - w.al.s[i] || 1;
  return { ...p, i, f: Math.min(1, Math.max(0, (s - w.al.s[i]) / ds)) };
}

/** Lateral position (m from the reference line) of the middle of the first element of `kind` on a side, or NaN. */
function elementMid(w: Way, side: 0 | 1, kind: string): [number, number] {
  let u = side === 0 ? w.sec.paveL : w.sec.paveR;
  for (const e of side === 0 ? w.sec.left : w.sec.right) {
    if (e.kind === kind) return [u + e.w / 2, e.w];
    u += e.w;
  }
  return [NaN, 0];
}

/** Classes whose rigid noses take crash cushions (the limited-access roads and their ramps). */
const NOSE_CLASSES = /^(motorway|trunk|primary_link)/;
/** A run start is a nose when traffic can reach it: paving at grade within this far ahead on its line (m). */
const NOSE_AHEAD = [2, 4, 6];
/** A shoulder rail end's row steps in off the rail's line by this much more (m): its outer drum on the paving. */
const BARREL_IN = 0.5;
const PAVED = /asphalt|concrete|tarmac|paint/;

/** A rigid run's end facing the traffic of its side, on a limited-access way (`rigidNoses`). */
export interface RigidNose {
  way: Way;
  side: 0 | 1;
  /** Which of that way side's noses, in order along the way. */
  nose: number;
  kind: string;
  s: number;
  x: number;
  z: number;
  y: number;
  /** Unit direction the traffic comes from (out of the nose, upstream). */
  ux: number;
  uz: number;
  /** Unit direction across, towards the way's own pavement. */
  ix: number;
  iz: number;
  /** Paving on both sides of it (a gore between two roadways), not a shoulder with the land behind. */
  gore: boolean;
  /** The farthest a drum's centre may stand towards the pavement (m along i from the nose): clear of the lane edge line. */
  laneClear: number;
  /** Barrels per row, front row first, from the map's `cushion` patches; none listed = none. */
  rows: number[];
}

/**
 * The rigid noses facing traffic: where a Jersey, rail, retaining wall or deck parapet starts on a limited-access way
 * with paving at grade right ahead of it on its own line (a gore between two roadways, a rail's blunt start on a
 * shoulder), its end facing the traffic of its side (a one-way way's run start; a two-way way's right run start / left
 * run end). A grass gore's nose has land ahead, not paving: never a nose.
 */
export function rigidNoses(net: Network, field: NetField): RigidNose[] {
  const out: RigidNose[] = [];
  for (const w of net.ways) {
    if (w.internal || !NOSE_CLASSES.test(w.kind)) continue;
    for (const side of [0, 1] as const) {
      const sg = side === 0 ? 1 : -1;
      const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
      const foot = side === 0 ? w.sec.footL : w.sec.footR;
      const runs: [string, number, number, (i: number) => number][] = [];
      for (const { kind, runs: r } of barrierPlan(net, field, w, side))
        for (const [a, b] of r)
          runs.push([kind, a, b, (i) => pave + barrierOff(w, side, i)]);
      for (const k of [WALL_CUT, WALL_FILL])
        for (const [i0, i1] of runsOf(w.wall[side], k))
          runs.push([
            k === WALL_CUT ? 'wall' : 'fill_wall',
            w.al.s[i0],
            w.al.s[i1],
            (i) =>
              k === WALL_CUT
                ? foot + wallOff(w, i, side)
                : foot + w.tpl.daylight.wallOffset,
          ]);
      for (const [i0, i1] of net.bridgeOf(w) || net.onKeptDeck(w)
        ? []
        : runsOf(w.st, ST_DECK)) {
        const span = deckSpan(net, field, w, i0, i1);
        if (!span) continue;
        for (const [a, b] of deckParapetRuns(
          net,
          field,
          w,
          side,
          i0,
          i1,
          ...span,
        ))
          runs.push([
            'parapet',
            a,
            b,
            () => foot + (PARAPET_IN + PARAPET_OUT) / 2,
          ]);
      }
      const found: Omit<RigidNose, 'nose' | 'rows'>[] = [];
      for (const [kind, a, b, off] of runs) {
        // (traffic of this side drives +s on a one-way way and on a two-way way's right; -s on its left)
        const up = w.oneway || w.stage || side === 1 ? -1 : 1;
        const s = up < 0 ? a : b;
        if (s < w.cut0 + 0.5 || s > w.al.length - w.cut1 - 0.5) continue;
        const fr = frameAt(w, s);
        const t = sg * off(fr.i);
        const u = worldT(w, fr.i, fr.f, t);
        const x = fr.x + fr.tz * u;
        const z = fr.z - fr.tx * u;
        const y = net.surfaceAt(w, fr.i, fr.f, sg * pave);
        const ux = up * fr.tx;
        const uz = up * fr.tz;
        const paved = NOSE_AHEAD.some((d) => {
          const top = field.top(x + ux * d, z + uz * d, y + 1.5);
          return !!top && PAVED.test(top.surface) && Math.abs(top.h - y) < 1;
        });
        if (!paved) continue;
        // (one nose per place: a rail and the wall it runs into start together)
        if (found.some((q) => Math.hypot(q.x - x, q.z - z) < 3)) continue;
        const ix = -sg * fr.tz;
        const iz = sg * fr.tx;
        const back = field.top(x - ix * 1.5, z - iz * 1.5, y + 1.5);
        const gore =
          !!back && PAVED.test(back.surface) && Math.abs(back.h - y) < 1;
        const laneClear =
          Math.abs(u) -
          edgeLineOut(w, side, fr.i, fr.f) -
          BARREL_CLEAR -
          BARREL_R;
        found.push({
          way: w,
          side,
          kind,
          s,
          x,
          z,
          y,
          ux,
          uz,
          ix,
          iz,
          gore,
          laneClear,
        });
      }
      found.sort((p, q) => p.s - q.s);
      const specs = net.cushions.get(`${w.id}/${side}`) ?? [];
      found.forEach((n, k) =>
        out.push({
          ...n,
          nose: k,
          rows: specs.find((c) => c.nose === k)?.rows ?? [],
        }),
      );
    }
  }
  return out;
}

/** One delineator post: where it stands, its way and stage station, and whether it faces the stage road's carriageway. */
export interface Delineator {
  x: number;
  y: number;
  z: number;
  yaw: number;
  way: Way;
  st: number;
  stage: boolean;
}

/** How far past a median Jersey's line (m) the carriageway beyond it must be paved for the barrier to be shared by both. */
const DELIN_SHARED = 1.6;
/** A post facing the carriageway beyond a shared Jersey stands this far off its line, on the top's far edge (m). */
const DELIN_EDGE = 0.06;

/**
 * Barrier-top delineators on the median Jersey where the map lists them (`medianDelineators`: the drive videos show
 * one flat white post with an amber reflector on its top, on one carriageway's barrier only, some knocked off): one slot
 * every `every` m along the way, on the barrier's line at its top (a Jersey shared by both carriageways: on its far
 * edge where the rule is the far one's); none on its turned-down free ends.
 */
export function medianDelineators(net: Network, field: NetField): Delineator[] {
  const out: Delineator[] = [];
  for (const w of net.ways) {
    if (w.internal || !w.oneway) continue;
    for (const { kind, runs } of barrierPlan(net, field, w, 0)) {
      if (kind !== 'jersey') continue;
      for (const [s0, s1] of runs) {
        const joined = (s: number) =>
          !!w.barrierJoin?.some((j) => Math.abs(j - s) < 0.05);
        const free0 = s0 > w.cut0 + 1 && !joined(s0);
        const free1 = s1 < w.al.length - w.cut1 - 1 && !joined(s1);
        const a = s0 + (free0 ? JERSEY_END + 1 : 0);
        const b = s1 - (free1 ? JERSEY_END + 1 : 0);
        let s = a;
        while (s <= b) {
          const fr = frameAt(w, s);
          const t = w.sec.paveL + barrierOff(w, 0, fr.i, fr.f);
          // the way's own carriageway, else the one beyond the barrier where it is shared by both (the posts on its
          // far edge, facing that carriageway)
          let rule = net.delineatorsAt(w, fr.i);
          let far = 0;
          if (!rule) {
            const ub = worldT(w, fr.i, fr.f, t + DELIN_SHARED);
            const o = field.pavedByOther(
              fr.x + fr.tz * ub,
              fr.z - fr.tx * ub,
              net.surfaceAt(w, fr.i, fr.f, t),
              w,
              1,
              3,
            );
            if (o?.oneway && o.stage !== w.stage) {
              rule = net.delineatorsAt(w, fr.i, true);
              far = DELIN_EDGE;
            }
          }
          if (!rule) {
            s += 5;
            continue;
          }
          s += rule.every;
          // the share knocked off, by position (the same posts gone on every load)
          const h = Math.sin(fr.x * 12.9898 + fr.z * 78.233) * 43758.5453;
          if (h - Math.floor(h) < rule.missing) continue;
          const u = worldT(w, fr.i, fr.f, t + far);
          out.push({
            x: fr.x + fr.tz * u,
            z: fr.z - fr.tx * u,
            y: jerseyFoot(net, w, 0, fr.i, fr.f) + JERSEY_H,
            yaw: yawAlong(fr.tx, fr.tz) + (far ? Math.PI : 0),
            way: w,
            st: rule.st,
            // (the carriageway it faces is the stage road's)
            stage: !!w.stage !== !!far,
          });
        }
      }
    }
  }
  return out;
}

/** World lateral (m from the reference line) of the outer edge of way `w`'s lane edge line on a side, else its pavement edge. */
export function edgeLineOut(w: Way, side: 0 | 1, i: number, f: number): number {
  const sg = side === 0 ? 1 : -1;
  let best = -1;
  let bw = 0;
  for (const p of w.sec.paint)
    if (p.edge && sg * p.t > best) {
      best = sg * p.t;
      bw = p.w * (p.double ? 3 : 1);
    }
  if (best < 0)
    return Math.abs(
      worldT(w, i, f, sg * (side === 0 ? w.sec.paveL : w.sec.paveR)),
    );
  return Math.abs(worldT(w, i, f, sg * best)) + bw / 2;
}

/** Half the wheel base and half the track of a parked car (m). */
const CAR_WHEELS = [1.35, 0.75] as const;
/** ... which stands where the paving under its middle is this near the plane of its wheels (m). */
const CAR_LEVEL = 0.1;
/** Scale of a prop placed hidden (`sand_spill`). */
const HIDDEN_SCALE = 0.001;

/** The sand barrels of every nose with rows (`rigidNoses`): front row out ahead, centred on the nose's line. */
export function cushionBarrels(
  net: Network,
  field: NetField,
  noses = rigidNoses(net, field),
): { nose: RigidNose; x: number; z: number; y: number; yaw: number }[] {
  const out: {
    nose: RigidNose;
    x: number;
    z: number;
    y: number;
    yaw: number;
  }[] = [];
  for (const n of noses) {
    const R = n.rows.length;
    n.rows.forEach((m, k) => {
      const d = BARREL_BACK + (R - 1 - k) * BARREL_ALONG;
      // (centred on a gore's nose; in front of a shoulder's rail end the row stands on the shoulder, its outer drum
      // in line with the rail)
      // (never over the lane edge line: the inner drum steps out to clear it)
      const shift = Math.min(
        n.gore ? 0 : ((m - 1) / 2) * BARREL_ACROSS + BARREL_IN,
        n.laneClear - ((m - 1) / 2) * BARREL_ACROSS,
      );
      for (let j = 0; j < m; j++) {
        const l = (j - (m - 1) / 2) * BARREL_ACROSS + shift;
        const x = n.x + n.ux * d + n.ix * l;
        const z = n.z + n.uz * d + n.iz * l;
        const top = field.top(x, z, n.y + 1.5);
        out.push({
          nose: n,
          x,
          z,
          y: top ? top.h : field.ground(x, z),
          yaw: yawAlong(n.ux, n.uz),
        });
      }
    });
  }
  return out;
}

export function netInstances(
  net: Network,
  field: NetField,
  seed: number,
  blocked: (x: number, z: number, r: number) => boolean,
): ScatterInstance[] {
  const out: ScatterInstance[] = [];
  const put = (
    asset: string,
    variant: number,
    x: number,
    y: number,
    z: number,
    rotY: number,
    scale = 1,
  ) => out.push({ asset, variant, x, y, z, rotY, scale, tiltX: 0, tiltZ: 0 });
  // never on another road's pavement (a street running into the side of a wider one, an overlapping carriageway)
  // (at any level: a tree on a street's sidewalk must not stand over the parkway in the cut below it either)
  const onOther = (x: number, z: number, y: number, self: Way, pad: number) =>
    !!field.pavedByOther(x, z, y, self, pad, 100);
  // on a survey plaza's raised island or sidewalk, off its kerb
  const onRaised = (x: number, z: number) =>
    net.plazas.some((pl) =>
      pl.islands.some(
        (il) =>
          il.kind !== 'painted' &&
          inPolygon(il.pts, x, z) &&
          polygonDistance(il.pts, x, z) > 0.4,
      ),
    );
  // on a survey plaza's own paving, `off` from its islands and its edge
  const onPlazaRoad = (x: number, z: number, off: number) =>
    net.plazas.some(
      (pl) =>
        inPolygon(pl.area, x, z) &&
        polygonDistance(pl.area, x, z) > off &&
        !pl.islands.some(
          (il) =>
            il.kind !== 'painted' &&
            (inPolygon(il.pts, x, z) || polygonDistance(il.pts, x, z) < off),
        ),
    );
  // where the survey's roadbed runs on past the template's pavement edge (its sidewalk there not drawn, the street
  // paved out to the surveyed kerb), the kerb-side things step out with the kerb: m beyond the template's edge
  const kerbOut = (w: Way, fr: Fr, side: 0 | 1, plaza: boolean): number => {
    const sg = side === 0 ? 1 : -1;
    const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
    let d = 0;
    while (d < KERB_OUT_MAX) {
      const t = sg * (pave + d + 0.3);
      const x = fr.x + fr.tz * worldT(w, fr.i, fr.f, t);
      const z = fr.z - fr.tx * worldT(w, fr.i, fr.f, t);
      if (!(plaza ? onPlazaRoad(x, z, 0) : field.roadbed(x, z))) break;
      d += 0.25;
    }
    return d < KERB_OUT_MAX ? d : 0;
  };
  for (const w of net.ways) {
    if (w.internal || (w.stage && net.stageKept)) continue;
    const rng = new Rng(hashString(w.id) ^ seed);
    const L = w.al.length;
    // (a through road's crosswalks beside a mouth too: the way is not cut there)
    const host = [hostCut(net, w, false), hostCut(net, w, true)];
    let from = Math.max(w.cut0, host[0]) + JUNCTION_GAP;
    let to = L - Math.max(w.cut1, host[1]) - JUNCTION_GAP;
    // (a whole block taken in by a survey plaza is still a street with its cars, trees and lamps, up to the crossing)
    const own: [number, number] = [w.cut0, L - w.cut1];
    if (w.plazaCut && L - Math.max(0, own[1] - own[0]) > PLAZA_BLOCK) {
      from = Math.min(from, Math.max(w.plazaCut[0], host[0]) + PLAZA_CLEAR);
      to = Math.max(to, L - Math.max(w.plazaCut[1], host[1]) - PLAZA_CLEAR);
    }
    const onPlaza = (s: number) => s < own[0] || s > own[1];
    if (to - from < 4) continue;
    const ground = (k: number) => w.st[Math.min(w.al.n - 1, k)] === ST_GROUND;
    // street lamps: on the sidewalk's kerb side, alternating sides
    const tpl = w.tpl;
    if (tpl.lampEvery > 0) {
      let side: 0 | 1 = 0;
      for (
        let s = from + rng.range(0, tpl.lampEvery);
        s < to;
        s += tpl.lampEvery
      ) {
        let fr = frameAt(w, s);
        if (!ground(fr.i)) continue;
        if (tpl.lampSide === 'right') side = 1;
        let t: number;
        const sg = side === 0 ? 1 : -1;
        if (tpl.lampOff !== undefined) {
          // set back on the land past the pavement edge; not where a wall stands on that side
          if (w.wall[side][fr.i] !== WALL_NONE) continue;
          t = sg * ((side === 0 ? w.sec.paveL : w.sec.paveR) + tpl.lampOff);
          // (just past a retaining wall's end: on its coping, not out in the street or on the ledge beyond it -
          // Kew Gardens, Grenfell St 6 965 m)
          const j = wallEnd(w, side, fr.i, LAMP_WALL_REACH);
          if (j >= 0) {
            const sj = w.al.s[j] + (j < fr.i ? -1 : 1) * LAMP_WALL_IN;
            fr = frameAt(w, sj);
            const foot = side === 0 ? w.sec.footL : w.sec.footR;
            t = sg * (foot + wallOff(w, j, side) + 0.3);
          }
        } else {
          let [mid, ew] = elementMid(w, side, 'sidewalk');
          if (Number.isNaN(mid)) [mid, ew] = elementMid(w, side, 'verge');
          if (Number.isNaN(mid)) continue;
          t = sg * (mid - ew / 2 + 0.45 + kerbOut(w, fr, side, onPlaza(s)));
        }
        const x = fr.x + fr.tz * worldT(w, fr.i, fr.f, t);
        const z = fr.z - fr.tx * worldT(w, fr.i, fr.f, t);
        // (none in a mouth on its edge, `Way.mouthGaps`: the road joining it runs there)
        const inMouth = w.mouthGaps?.some(
          (g) => g.left === (side === 0) && s > g.from - 1 && s < g.to + 1,
        );
        if (
          !inMouth &&
          (!onPlaza(s) || onRaised(x, z)) &&
          !blocked(x, z, 0.5) &&
          !onOther(x, z, net.surfaceAt(w, fr.i, fr.f, t), w, 0.5)
        ) {
          const top = field.top(x, z);
          // the arm (+Z) over the street
          put(
            tpl.lampAsset ?? 'street_lamp',
            0,
            x,
            top ? top.h : field.ground(x, z),
            z,
            yawToward(-fr.tz * sg, fr.tx * sg),
          );
        }
        side = side === 0 ? 1 : 0;
      }
    }
    // street trees: in the tree lawn, else a pit in a wide sidewalk
    if (tpl.treeEvery > 0)
      for (const side of [0, 1] as const) {
        const sg = side === 0 ? 1 : -1;
        let [mid] = elementMid(w, side, 'lawn');
        let pit = false;
        if (Number.isNaN(mid)) {
          const [sm, sw] = elementMid(w, side, 'sidewalk');
          if (Number.isNaN(sm) || sw < 2.8) continue;
          mid = sm - sw / 2 + 0.9;
          pit = true;
        }
        for (
          let s = from + rng.range(2, tpl.treeEvery);
          s < to;
          s += tpl.treeEvery * rng.range(0.8, 1.3)
        ) {
          if (rng.chance(0.25)) continue;
          const fr = frameAt(w, s);
          if (!ground(fr.i)) continue;
          const t = sg * (mid + kerbOut(w, fr, side, onPlaza(s)));
          const x = fr.x + fr.tz * worldT(w, fr.i, fr.f, t);
          const z = fr.z - fr.tx * worldT(w, fr.i, fr.f, t);
          if ((onPlaza(s) && !onRaised(x, z)) || blocked(x, z, 1.2)) continue;
          if (onOther(x, z, net.surfaceAt(w, fr.i, fr.f, t), w, 1.0)) continue;
          const top = field.top(x, z);
          const y = top ? top.h : field.ground(x, z);
          if (pit) put('tree_pit', 0, x, y + 0.005, z, yawAlong(fr.tx, fr.tz));
          out.push({
            asset: 'oak_tree',
            variant: rng.int(0, 3),
            x,
            y,
            z,
            rotY: rng.range(0, Math.PI * 2),
            scale: rng.range(0.45, 0.8),
            tiltX: 0,
            tiltZ: 0,
          });
        }
      }
    // parked cars in the parking lanes (facing the traffic of their side)
    if (tpl.parked > 0)
      for (const side of [0, 1] as const) {
        const sg = side === 0 ? 1 : -1;
        const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
        // the parking lane is the outermost pavement strip of the side
        const lanesW = w.sec.oneway
          ? (w.sec.lanesF * tpl.laneW) / 2
          : side === 0
            ? w.sec.lanesB * tpl.laneW
            : w.sec.lanesF * tpl.laneW;
        if (pave - lanesW < tpl.parkW - 0.1) continue;
        const t = sg * (pave - tpl.parkW / 2 - 0.05);
        const dir = w.sec.oneway ? 1 : sg > 0 ? -1 : 1;
        for (let s = from + rng.range(0, CAR_SLOT); s < to - 2; s += CAR_SLOT) {
          if (!rng.chance(tpl.parked)) continue;
          const fr = frameAt(w, s);
          if (!ground(fr.i)) continue;
          let tc = t + sg * kerbOut(w, fr, side, onPlaza(s));
          let x = 0;
          let z = 0;
          // (on a survey plaza: in from the template's edge to beside the surveyed kerb)
          let clear = false;
          for (let d = 0; d <= PARK_IN_MAX && !clear; d += 0.25) {
            if (d > 0) tc -= sg * 0.25;
            x = fr.x + fr.tz * worldT(w, fr.i, fr.f, tc);
            z = fr.z - fr.tx * worldT(w, fr.i, fr.f, tc);
            clear = !onPlaza(s) || onPlazaRoad(x, z, CAR_HALF);
          }
          if (!clear) continue;
          if (blocked(x, z, 1.4)) continue;
          const y = net.surfaceAt(w, fr.i, fr.f, tc);
          if (onOther(x, z, y, w, 1.2)) continue;
          const yaw = yawAlong(fr.tx * dir, fr.tz * dir);
          const taxi = rng.chance(0.06);
          const variant = taxi ? 0 : rng.int(0, 11);
          // Pitched and rolled with the paving under its wheels; none where that is no plane (a higher street's edge).
          const wheel = (gx: number, gz: number) =>
            field.top(gx, gz, y + 1)?.h ?? y;
          const g = onWheels(wheel, x, z, yaw, ...CAR_WHEELS);
          if (Math.abs(wheel(x, z) - g.y) > CAR_LEVEL) continue;
          out.push({
            asset: taxi ? 'taxi' : 'street_car',
            variant,
            x,
            z,
            rotY: yaw,
            scale: 1,
            ...g,
          });
        }
      }
  }
  // sand barrels in front of the rigid noses the map lists (`cushion` patches)
  // (each with its burst twin standing hidden on the same spot: shown when the drum is hit)
  for (const b of cushionBarrels(net, field)) {
    put('sand_barrel', 0, b.x, b.y, b.z, b.yaw);
    put('sand_spill', 0, b.x, b.y, b.z, b.yaw, HIDDEN_SCALE);
  }
  // delineators on the median Jersey where the map lists them (`medianDelineators`)
  for (const d of medianDelineators(net, field))
    put('barrier_delineator', 0, d.x, d.y, d.z, d.yaw);
  // traffic signals: at junctions with an OSM signal node, one per incoming arm at its right-hand kerb
  for (const j of net.junctions) {
    if ((j.plaza && !j.plazaSignals) || !j.nodes.some((n) => n.flags & 1))
      continue;
    for (const a of j.arms) {
      const w = a.way;
      if (w.tpl.kerbH <= 0) continue;
      if (w.sec.oneway && !a.atEnd) continue;
      // incoming traffic drives towards the node; its right is the arm's left (looking out of the junction), on the
      // way's own line (a short curved street drifts off a straight one from the node)
      const s = a.atEnd ? w.al.length - a.cut - 1 : a.cut + 1;
      if (s < 0 || s > w.al.length) continue;
      const fr = frameAt(w, s);
      const sg = a.atEnd ? -1 : 1;
      // on a deck the pole stays on it, inside its edge: past it, `field.top` is the road under the bridge
      const deck = w.st[fr.i] === ST_DECK;
      const foot = sg > 0 ? w.sec.footL : w.sec.footR;
      const t = sg * (deck ? Math.min(a.hwL + 0.6, foot - 0.3) : a.hwL + 0.6);
      let lw = worldT(w, fr.i, fr.f, t);
      let x = fr.x + fr.tz * lw;
      let z = fr.z - fr.tx * lw;
      if (j.plaza) {
        // (on a survey plaza: out to the first island or corner there, never on its paving)
        let raised = false;
        for (let d = 0; d <= PLAZA_SIGNAL_REACH && !raised; d += 0.25) {
          lw = worldT(w, fr.i, fr.f, t + sg * d);
          x = fr.x + fr.tz * lw;
          z = fr.z - fr.tx * lw;
          raised = onRaised(x, z);
        }
        if (!raised) continue;
      }
      const dx = sg * fr.tx;
      const dz = sg * fr.tz;
      if (blocked(x, z, 0.4)) continue;
      const top = deck ? undefined : field.top(x, z);
      const y = deck
        ? net.surfaceAt(w, fr.i, fr.f, t)
        : (top?.h ?? field.ground(x, z));
      // (never on another road's pavement: an arm's kerb corner inside the next arm's lanes)
      if (onOther(x, z, y, w, 0.4)) continue;
      // the arm (+Z) over the lanes coming in
      put('traffic_signal', 0, x, y, z, yawToward(-dz, dx));
    }
  }
  return out;
}

function boxAlong(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y: number,
  h: number,
  thick: number,
): StaticCollider | undefined {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.3) return undefined;
  const hx = len / 2 + 0.05;
  const hz = thick / 2;
  return {
    kind: 'box',
    x: (ax + bx) / 2,
    z: (az + bz) / 2,
    y,
    h,
    hx,
    hz,
    rot: -Math.atan2(dz, dx),
    r: Math.hypot(hx, hz),
  };
}

/** A cut wall's collider stands this far over its coping (m) where a railing / chain-link stands on it, else this. */
const WALL_RIM_FENCE = 1.0;
const WALL_RIM = 0.15;
/** ... clear of another road's pavement at its top by this much (m, from the piece's centre). */
const RIM_PAD = 1.6;

/** A barrier's collider keeps on another way's pavement edge when that way runs within this cosine of its line. */
const BESIDE_COS = 0.95;

/** Solid parts of the network: barriers, deck parapets, retaining walls, piers. */
export function netColliders(net: Network, field: NetField): StaticCollider[] {
  const out: StaticCollider[] = [];
  const push = (c: StaticCollider | undefined) => c && out.push(c);
  const near = new Map<number, Projection>();
  // (way o runs alongside frame fr at (x, z): within BESIDE_ANGLE of its direction, either way)
  const besideOf = (o: Way, x: number, z: number, fr: Fr) => {
    const p = net.nearLines(x, z, 15, near, (q) => q !== o).get(o.index);
    if (!p) return false;
    const j = Math.min(o.al.n - 1, p.i);
    return Math.abs(o.al.tx[j] * fr.tx + o.al.tz[j] * fr.tz) > BESIDE_COS;
  };
  const along = (
    w: Way,
    s0: number,
    s1: number,
    tAt: number | ((i: number) => number),
    hAt: number | ((fr: Fr) => number),
    thick: number,
    base: (fr: Fr) => number,
    beside = false,
    /** How far past another way's pavement edge a piece still counts as on it (m). */
    pad = 0.3,
    /** A guard rail of this many beams: light passes under it. */
    beams = 0,
  ) => {
    const lt = (fr: Fr) => {
      const t = typeof tAt === 'number' ? tAt : tAt(fr.i);
      return worldT(w, fr.i, fr.f, t);
    };
    for (let s = s0; s < s1 - 0.01; s += 3) {
      const e = Math.min(s1, s + 3);
      const a = frameAt(w, s);
      const b = frameAt(w, e);
      const y = Math.min(base(a), base(b)) - 0.1;
      const h = typeof hAt === 'number' ? hAt : Math.max(hAt(a), hAt(b));
      if (!(h > 0.05)) continue;
      // never solid through another road's pavement (a bore wall's end under the parkway above it): any pavement of
      // another way from the piece's foot up to its top
      const tm = lt(a);
      const mx = (a.x + b.x) / 2 + ((a.tz + b.tz) / 2) * tm;
      const mz = (a.z + b.z) / 2 - ((a.tx + b.tx) / 2) * tm;
      // (a paved median under a shared Jersey is no lane: `gores` off, `Network.medianGores`)
      const o = field.pavedByOther(
        mx,
        mz,
        y + h / 2,
        w,
        pad,
        h / 2 + 0.6,
        false,
      );
      // (a barrier between two carriageways side by side stays solid on the other's edge: the shared median Jersey,
      // centred in a narrow median, stands within a few cm of the twin's pavement - Kew Gardens, 6 770-7 520 m)
      if (o && !(beside && besideOf(o, mx, mz, a))) continue;
      const c = boxAlong(
        a.x + a.tz * lt(a),
        a.z - a.tx * lt(a),
        b.x + b.tz * lt(b),
        b.z - b.tx * lt(b),
        y,
        h + 0.1,
        thick,
      );
      if (c && beams)
        c.band = railBand(base(a), base(b), 2 * c.hx! - 0.1, beams === 2);
      push(c);
    }
  };
  // the map's fences beside its streets (`NetworkDef.fenceBeside`)
  for (const rows of fenceBesideRuns(net, field))
    for (let k = 1; k < rows.length; k++) {
      const [a, b] = [rows[k - 1], rows[k]];
      push(boxAlong(a.x, a.z, b.x, b.z, Math.min(a.y, b.y) - 0.1, 1.5, 0.15));
    }
  // the map's own walls along a sidewalk (`NetworkDef.sidewalkWalls`), as drawn (mesh-walls.ts `sidewalkWalls`)
  for (const { at, height } of net.sidewalkWalls)
    for (let k = 2; k < at.length; k += 2) {
      const [ax, az, bx, bz] = at.slice(k - 2, k + 2);
      const d = Math.hypot(bx - ax, bz - az) || 1;
      // (out over the land below: left of the line)
      const nx = (bz - az) / d;
      const nz = -(bx - ax) / d;
      const walk = [
        [ax, az],
        [bx, bz],
      ].flatMap(([x, z]) => field.top(x - nx * 0.3, z - nz * 0.3)?.h ?? []);
      if (!walk.length) continue;
      const [ox, oz] = [(nx * WALK_WALL_W) / 2, (nz * WALK_WALL_W) / 2];
      const y = Math.min(...walk) - 0.1;
      const h = Math.max(...walk) + height - y;
      push(boxAlong(ax + ox, az + oz, bx + ox, bz + oz, y, h, WALK_WALL_W));
    }
  for (const w of net.ways) {
    // (`NetworkDef.stageKept`: nothing solid of the network's along the v1 stage road)
    if (w.internal || (w.stage && net.stageKept)) continue;
    // barriers
    for (const side of [0, 1] as const) {
      const sg = side === 0 ? 1 : -1;
      const t = sg * ((side === 0 ? w.sec.paveL : w.sec.paveR) + BARRIER_OFF);
      for (const { kind, runs } of barrierPlan(net, field, w, side))
        for (const [s0, s1] of runs) {
          // (a Jersey's free end turns down into the ground: its low last metres are no wall, mesh-base.ts JERSEY_END)
          const cut = kind === 'jersey' ? JERSEY_END * 0.6 : 0;
          const a = s0 > w.cut0 + 1 ? s0 + cut : s0;
          const b = s1 < w.al.length - w.cut1 - 1 ? s1 - cut : s1;
          if (b - a < 0.5) continue;
          // (the stage road's median Jersey centred in a shared median, `barrierOff`)
          const tAt = (i: number, f = 0) =>
            t + sg * (barrierOff(w, side, i, f) - BARRIER_OFF);
          along(
            w,
            a,
            b,
            tAt,
            kind === 'jersey' ? JERSEY_H : 0.8,
            kind === 'jersey' ? 0.6 : 0.25,
            (fr) => jerseyFoot(net, w, side, fr.i, fr.f, false),
            true,
            undefined,
            kind === 'jersey' ? 0 : w.tpl.railStyle === 'de' ? 2 : 1,
          );
        }
    }
    // the map's fences beside the stage road's outer side: solid posts and mesh (`roadFences`)
    if (w.stage)
      for (const { rows } of roadFenceRuns(net, field, w))
        for (let k = 1; k < rows.length; k++) {
          const a = rows[k - 1];
          const b = rows[k];
          push(boxAlong(a.x, a.z, b.x, b.z, Math.min(a.y, b.y) - 0.1, 2, 0.2));
        }
    // deck parapets (a surveyed bridge's are its own, below)
    for (const [i0, i1] of net.bridgeOf(w) || net.onKeptDeck(w)
      ? []
      : runsOf(w.st, ST_DECK)) {
      const span = deckSpan(net, field, w, i0, i1);
      if (!span) continue;
      for (const side of [0, 1] as const) {
        const sg = side === 0 ? 1 : -1;
        const foot = side === 0 ? w.sec.footL : w.sec.footR;
        const t = sg * (foot + (PARAPET_IN + PARAPET_OUT) / 2);
        for (const [s0, s1] of deckParapetRuns(
          net,
          field,
          w,
          side,
          i0,
          i1,
          ...span,
        ))
          along(w, s0, s1, t, PARAPET_H, PARAPET_OUT - PARAPET_IN, (fr) =>
            net.surfaceAt(w, fr.i, fr.f, sg * foot),
          );
      }
    }
    // retaining walls: the face is solid (the land steps up behind it only after the setback)
    for (const side of [0, 1] as const) {
      const sg = side === 0 ? 1 : -1;
      const foot = side === 0 ? w.sec.footL : w.sec.footR;
      // (out on the surveyed line past a verge, `wallOut`)
      const t = (i: number) => sg * (foot + wallOff(w, i, side) + 0.3);
      // (no lane wall in a hall: the carriageway's barrier there, `hallLane`)
      const built = w.wall[side].map((k, i) => (hallLane(w, side, i) ? 0 : k));
      for (const kind of [WALL_CUT, WALL_FILL])
        for (const [i0, i1] of runsOf(built, kind)) {
          const s0 = w.al.s[i0];
          const s1 = w.al.s[i1];
          const lane = w.wallLane[side][i0] === 1;
          // (no parapet on it: the rail is what stops a car)
          if (net.edgeWallAt(w, i0, side)) continue;
          along(
            w,
            s0,
            s1,
            (i: number) => {
              // (a fill wall is a parapet on the ground, its face at PARAPET_IN as drawn (mesh-walls.ts `walls`): solid
              // from
              // there out, not from the template's cut-wall line half a metre behind it)
              const tt =
                kind === WALL_CUT ? t(i) : sg * (foot + PARAPET_IN + 0.3);
              return lane ? tt - sg * 0.17 : tt;
            },
            kind === WALL_CUT ? 3 : PARAPET_H,
            lane ? 0.26 : 0.6,
            (fr) => net.surfaceAt(w, fr.i, fr.f, sg * foot),
          );
          // a cut wall taller than that holding open land: solid on up to its coping and the railing / chain-link on
          // it (the land behind lies at the coping - a car on it drove through the wall's top and its rail into the cut,
          // the street below the stage road at 3 700 m) - not where it carries a road's edge (that road is the top)
          if (kind !== WALL_CUT || lane) continue;
          const footY = (fr: Fr) => net.surfaceAt(w, fr.i, fr.f, sg * foot);
          const open = (k: number) =>
            !w.wallCarried[side][k] &&
            !w.wallLane[side][k] &&
            !w.wallWing[side][k];
          const rim = (k: number) =>
            open(k) && net.wallStyle(w, k).fence !== 'none'
              ? WALL_RIM_FENCE
              : WALL_RIM;
          along(
            w,
            s0,
            s1,
            t,
            (fr) =>
              open(fr.i)
                ? w.wallTop[side][fr.i] + rim(fr.i) - (footY(fr) + 3)
                : 0,
            0.6,
            (fr) => footY(fr) + 3,
            false,
            // (its top at another road's level: never out over that road's edge, the box's half length and thickness
            // past its centre - the cemetery stretch, where a lane's wall top is the stage road's edge)
            RIM_PAD,
          );
        }
    }
    // piers (same rule as the mesh)
    for (const [i0, i1] of runsOf(w.st, ST_DECK)) {
      const s0 = Math.max(w.cut0, w.al.s[i0]);
      const s1 = Math.min(w.al.length - w.cut1, w.al.s[i1]);
      const len = s1 - s0;
      if (len <= 28) continue;
      const n = Math.round(len / 24);
      for (let k = 1; k < n; k++) {
        const s = s0 + (len * k) / n;
        const fr = frameAt(w, s);
        const y = net.surfaceAt(w, fr.i, fr.f, 0);
        const g = field.ground(fr.x, fr.z);
        if (y - DECK_DEPTH - g < 1.5) continue;
        const half = Math.min(
          2.5,
          (w.sec.footL + w.sec.footR + 2 * PARAPET_OUT) * 0.3,
        );
        if (!pierClear(field, w, fr, half, y - DECK_DEPTH)) continue;
        push({
          kind: 'box',
          x: fr.x,
          z: fr.z,
          y: g - 0.3,
          h: y - DECK_DEPTH - g + 0.3,
          hx: 0.7,
          hz: half,
          rot: -Math.atan2(fr.tz, fr.tx),
          r: Math.hypot(0.7, half),
        });
      }
    }
  }
  // a surveyed bridge's parapets along its fascias (`NetworkDef.bridges`, mesh-decks.ts surveyedBridge)
  for (const b of net.bridges)
    for (const v of [0, 1]) {
      const n = 12;
      for (let k = 0; k < n; k++) {
        const [ax, az] = bridgePoint(b, k / n, v);
        const [bx, bz] = bridgePoint(b, (k + 1) / n, v);
        const y = Math.min(
          bridgeTop(net, b, ax, az),
          bridgeTop(net, b, bx, bz),
        );
        push(boxAlong(ax, az, bx, bz, y - 0.1, b.parapet + 0.1, 0.4));
      }
    }
  // park fountains: the basin rim (v2/mesh-street-space.ts `fountain`)
  for (const pk of net.parks)
    for (const f of pk.fountains)
      out.push({
        kind: 'cylinder',
        x: f.x,
        z: f.z,
        y: field.ground(f.x, f.z) - 0.3,
        r: f.r,
        h: 0.9,
      });
  return out;
}
