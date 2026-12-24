/** The network mesh's decks: bridges, bents, piers, Jersey parapets, median decks, surveyed bridges, stone arches. */
import { hash3 } from '../../../../shared/rng';
import { type RGB, type Row } from '../bridge-mesh';
import { weatheredFace } from '../cut-wall-mesh';
import {
  clearancePlateTexture,
  namePlateTexture,
} from '../../engine/structure-textures';
import { sampleAt } from './alignment';
import { isLimited, type NetField, ROAD_UNDER } from './field';
import {
  DECK_DEPTH,
  type Network,
  runsOf,
  sharesDeck,
  ST_DECK,
  type Way,
} from './network';
import { type NetArch, type NetBridge } from './types';
import {
  CONC,
  COPING_H,
  COPING_OUT,
  DECK_EDGE_H,
  DECK_FACE,
  DECK_TOP_DROP,
  DECK_TOP_STEP,
  FRAME_BAR,
  FRAME_EVERY,
  FRAME_STEEL,
  type Frame,
  GIRDER,
  GIRDER_FLANGE,
  GIRDER_FLANGE_T,
  GIRDER_SHADE,
  GIRDER_STIFFENER,
  JERSEY_H,
  JERSEY_SEG,
  type MatId,
  PARAPET_H,
  PARAPET_IN,
  PARAPET_OUT,
  Parts,
  RETAIN,
  SIDEWALK_TEX,
  SLAB_BAND,
  SLAB_BAND_OUT,
  SOFFIT,
  STEEL_GIRDER_GAP,
  STEEL_PAINT,
  STEEL_SLAB,
  STONE,
  TEX,
  Tiles,
  WALL_RAIN,
  frameAt,
  jerseyColor,
  lat,
  rowOf,
  rowsBetween,
  sideShift,
} from './mesh-base';
import {
  barrierRuns,
  deckParapetRuns,
  deckSpan,
  parapetRuns,
  pierClear,
} from './mesh-barriers';
import {
  FENCED_PARAPET_H,
  PARAPET_FENCE_H,
  chainLink,
  pipeRail,
} from './mesh-walls';
import { asphaltStrip, stepsDown, walkStrip } from './mesh-ways';

// --- decks + tunnels ---------------------------------------------------------------------------------------------------------

/**
 * A deck run's sides: how far the structure reaches past the street's feet (map `deckStyles` edges, lidar: a sidewalk
 * out to the parapet) and its outer edges, left / right of the way's line (m).
 */
function deckSides(
  net: Network,
  w: Way,
  i0: number,
  i1: number,
): { wideL: number; wideR: number; edgeL: number; edgeR: number } {
  const edges = net.deckEdges(w);
  // (not on a side joined to another deck of the structure: the slab between them is the deck there, `pairSlabs`)
  const joined = (side: 0 | 1) => {
    for (let i = i0; i <= i1; i++) if (net.innerDeckOf(w, i, side)) return true;
    return false;
  };
  const wideL = joined(0)
    ? 0
    : Math.max(0, (edges?.[0] ?? 0) - w.sec.footL - PARAPET_OUT);
  const wideR = joined(1)
    ? 0
    : Math.max(0, (edges?.[1] ?? 0) - w.sec.footR - PARAPET_OUT);
  return {
    wideL,
    wideR,
    edgeL: w.sec.footL + wideL + PARAPET_OUT,
    edgeR: w.sec.footR + wideR + PARAPET_OUT,
  };
}

/** The asphalt under a junction's paving at a city deck's kerb: this wide, this far under the sidewalk's top (m). */
const KERB_LAP = 1.5;
const KERB_UNDER = 0.19;

/** A city deck's end comes down to the street it meets where that lies at most this far under it (m). */
const DECK_END_DROP = 1.2;
/** The face under a walk's end there (m). */
const WALK_END = 0.6;
/** A sidewalk's height over its street (m). */
const WALK_RISE = 0.15;
/** A walk's kerb turns in at such an end with this radius (m), drawn in these steps from it. */
const WALK_CORNER = 1.9;
const WALK_CORNER_AT = [0.05, 0.15, 0.35, 0.65, 1, 1.4, 1.9];

/** Its kerb's top stone (m wide). */
const KERB_TOP = 0.2;

/** A kerb along a line, the streets' own: its face `deep` m down to the paving, its top stone in to (ix, iz). */
function kerbLine(
  tiles: Tiles,
  line: {
    x: number;
    y: number;
    z: number;
    ix: number;
    iz: number;
    d: number;
  }[],
  deep = KERB_UNDER,
): void {
  const acc = tiles.at('kerb', line[0].x, line[0].z);
  const v = (q: (typeof line)[number], c: number) =>
    acc.v(
      c === 2 ? q.ix : q.x,
      q.y + (c === 0 ? -deep : 0.004),
      c === 2 ? q.iz : q.z,
      q.d / 2,
      [0, 0.15, 0.35][c],
      c === 0 ? 0.9 : 1,
    );
  for (let k = 1; k < line.length; k++)
    for (const c of [0, 1])
      // (seen from either side: its own corners each way, lit from there)
      for (const [a, b] of [
        [c, c + 1],
        [c + 1, c],
      ])
        acc.quad(
          v(line[k - 1], a),
          v(line[k - 1], b),
          v(line[k], a),
          v(line[k], b),
        );
}

/**
 * The street as drawn round a city deck's corner at (x, z), up to DECK_END_DROP under its walk at h m: its lanes, else
 * its own space.
 */
function streetAt(
  field: NetField,
  x: number,
  z: number,
  h: number,
): { h: number; lane: boolean } | undefined {
  const low = h - DECK_END_DROP - WALK_RISE;
  const hit = field.top(x, z, h + 0.5);
  if (hit && /^(asphalt|tarmac|paint)/.test(hit.surface) && hit.h > low)
    return { h: hit.h, lane: true };
  const own = field.underDrawn(x, z, true);
  return own !== undefined && own >= low && own <= h + 0.5
    ? { h: own, lane: false }
    : undefined;
}

/** `streetFit`: how far round a point it looks (m), its directions, what the lanes count against the street space. */
const FIT_RINGS = [0, 0.25, 0.5, 1, 1.5, 2.2, 3];
const FIT_DIRS = 12;
const FIT_LANE = 10;

/**
 * The street carried on to (x, z) where none is drawn: the slope of what is drawn round it, the nearest counting most
 * (the crossing street climbs to the deck, so the mean of its one known side would lie too low).
 */
function streetFit(
  field: NetField,
  x: number,
  z: number,
  h: number,
): number | undefined {
  const at: [number, number, number, number][] = [];
  let sum = 0;
  let mx = 0;
  let mz = 0;
  let mh = 0;
  for (const r of FIT_RINGS)
    for (let k = 0; k < (r ? FIT_DIRS : 1); k++) {
      const c = (k * 2 * Math.PI) / FIT_DIRS;
      const dx = Math.cos(c) * r;
      const dz = Math.sin(c) * r;
      const q = streetAt(field, x + dx, z + dz, h);
      if (!q) continue;
      const g = (q.lane ? FIT_LANE : 1) / (r ** 3 + 0.02);
      at.push([dx, dz, q.h, g]);
      sum += g;
      mx += g * dx;
      mz += g * dz;
      mh += g * q.h;
    }
  if (!sum) return undefined;
  mx /= sum;
  mz /= sum;
  mh /= sum;
  let xx = 0.05 * sum;
  let zz = xx;
  let xz = 0;
  let xh = 0;
  let zh = 0;
  for (const [dx, dz, q, g] of at) {
    xx += g * (dx - mx) ** 2;
    zz += g * (dz - mz) ** 2;
    xz += g * (dx - mx) * (dz - mz);
    xh += g * (dx - mx) * (q - mh);
    zh += g * (dz - mz) * (q - mh);
  }
  const det = xx * zz - xz * xz;
  return mh - (mx * (xh * zz - zh * xz) + mz * (zh * xx - xh * xz)) / det;
}

/** `streetApron`: its cells (m), how far it reaches under the lanes, past the parapet's line (further where the street
 * space's own cells fall off to the wall) and past the deck's end, how far under the paving it lies. */
const APRON_CELL = 0.5;
const APRON_LAP = 1.5;
const APRON_OUT = 0.4;
const APRON_WIDE = 2;
const APRON_ON = 1.7;
const APRON_UNDER = 0.02;

/**
 * The street paved round a city deck's corner, from its parapet's end at m `from` back to the deck's own at `to`: the
 * lanes' polygon and the street space both stop short of the wall that runs on under it, a pit of half a metre in the
 * crossing street (6 850 m). Level with the paving round it.
 */
function streetApron(
  net: Network,
  field: NetField,
  w: Way,
  side: 0 | 1,
  from: number,
  to: number,
  edge: number,
  tiles: Tiles,
): void {
  const sg = side === 0 ? 1 : -1;
  const foot = side === 0 ? w.sec.footL : w.sec.footR;
  const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
  const across = [pave - APRON_LAP, edge + APRON_WIDE];
  const nt = Math.ceil((across[1] - across[0]) / APRON_CELL);
  const ns = Math.max(1, Math.ceil(Math.abs(to - from) / APRON_CELL));
  const mid = frameAt(w, (from + to) / 2);
  const acc = tiles.at('junction', ...lat(mid, sg * foot));
  // (street within 0.3 m: past the parapet's line only there, never out over the cut)
  const near = (x: number, z: number, h: number) =>
    [0, 1, 2, 3, 4, 5, 6, 7].some((k) => {
      const c = (k * Math.PI) / 4;
      return streetAt(field, x + Math.cos(c) * 0.3, z + Math.sin(c) * 0.3, h);
    });
  let prev: (number | undefined)[] | undefined;
  for (let a = 0; a <= ns; a++) {
    const on = (Math.abs(to - from) * a) / ns;
    const fr = frameAt(w, from + Math.sign(to - from) * on);
    const h = net.surfaceAt(w, fr.i, fr.f, sg * foot);
    const row: (number | undefined)[] = [];
    for (let b = 0; b <= nt; b++) {
      const t = across[0] + ((across[1] - across[0]) * b) / nt;
      const [x, z] = lat(fr, sg * t);
      if (t > edge + APRON_OUT && !near(x, z, h)) {
        row.push(undefined);
        continue;
      }
      const drawn = streetAt(field, x, z, h);
      let y = drawn?.h;
      // (none here, or its last cells beside the walk, which fall off under the deck: on from the paving round it)
      const ease = drawn?.lane ? 0 : drawn ? Math.max(0, 1 - on / 0.6) : 1;
      if (ease > 0) {
        const fit = streetFit(field, x, z, h) ?? h - WALK_RISE;
        y = y === undefined ? fit : y + (fit - y) * ease;
      }
      row.push(acc.v(x, (y ?? h) - APRON_UNDER, z, x / TEX, z / TEX));
    }
    for (let b = 0; prev && b < nt; b++) {
      const [p, q, r, u] = [prev[b], prev[b + 1], row[b], row[b + 1]];
      if (
        p === undefined ||
        q === undefined ||
        r === undefined ||
        u === undefined
      )
        continue;
      if (sg * (to - from) < 0) acc.quad(r, u, p, q);
      else acc.quad(p, q, r, u);
    }
    prev = row;
  }
}

/**
 * How far a city deck's walk turns its kerb in at m d along the way, its parapet from s0 to s1: its corner at the
 * crossing street is rounded, in to the parapet's end.
 */
function walkCorner(w: Way, d: number, s0: number, s1: number): number {
  const u = Math.min(
    s0 < w.cut0 ? d - s0 : Infinity,
    s1 > w.al.length - w.cut1 ? s1 - d : Infinity,
  );
  if (u >= WALK_CORNER) return 0;
  const q = 1 - Math.max(0, u) / WALK_CORNER;
  return WALK_CORNER * (1 - Math.sqrt(1 - q * q));
}

/**
 * How far a city deck's walk comes down at m d along the way, at its kerb and at its outer side: past the street's cut its end lies
 * over the crossing street, which may run lower - the walk ramps down to a kerb over it, never an end in the air
 * (Park Lane bridge, 6 850 m). Never under the street's own paving beside it.
 */
function deckEndDrop(
  net: Network,
  field: NetField,
  w: Way,
  side: 0 | 1,
  s0: number,
  s1: number,
  edge: number,
): (d: number) => [number, number] {
  const sg = side === 0 ? 1 : -1;
  const foot = side === 0 ? w.sec.footL : w.sec.footR;
  const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
  const walkH = (d: number) => {
    const fr = frameAt(w, d);
    return net.surfaceAt(w, fr.i, fr.f, sg * foot);
  };
  // (the paving at lateral t, `on` m further along)
  const paved = (d: number, t: number, on: number, h: number) => {
    const fr = frameAt(w, d);
    const [x, z] = lat(fr, sg * t);
    return streetAt(field, x + fr.tx * on, z + fr.tz * on, h)?.h;
  };
  // (what the walk's outer side lies over the street by, a kerb's height taken off: the first paving on past its end)
  const over = (d: number, ons: number[]) => {
    const h = walkH(d);
    for (const on of ons) {
      let low = Infinity;
      for (const t of [foot, (foot + edge) / 2, edge])
        low = Math.min(low, paved(d, t, on, h) ?? Infinity);
      if (Number.isFinite(low)) return Math.max(0, h - low - WALK_RISE);
    }
    return 0;
  };
  const ends = [
    { cut: w.cut0, s: s0, dir: -1 },
    { cut: w.al.length - w.cut1, s: s1, dir: 1 },
  ].map((e) => {
    const len = (e.s - e.cut) * e.dir;
    const ons = [0.4, 1, 2].map((v) => v * e.dir);
    return { ...e, len, drop: len < 1 ? 0 : over(e.s, ons) };
  });
  return (d) => {
    for (const { cut, len, drop, dir } of ends) {
      const u = (d - cut) * dir;
      if (u <= 0 || drop <= 0) continue;
      const h = walkH(d);
      // (its kerb over the paving just out from it, round the corner too)
      const kerb = pave + walkCorner(w, d, s0, s1) - 0.35;
      const [kx, kz] = lat(frameAt(w, d), sg * kerb);
      const own = streetFit(field, kx, kz, h);
      const inner = own === undefined ? drop : h - own - WALK_RISE;
      const k = Math.min(1, u / len);
      return [
        Math.max(0, Math.min(inner, DECK_END_DROP)) * Math.min(1, 3 * k),
        // (past the parapet's end the side strip lies on the street, no kerb: down flush with it)
        u > len + 0.01
          ? Math.max(drop, over(d, [0])) + WALK_RISE + 0.02
          : drop * k,
      ];
    }
    return [0, 0];
  };
}

/** Whether a row lies in the city street space (its paving beside or under it). */
function inCity(field: NetField, r: Row): boolean {
  return field.underDrawn(r.x, r.z, true) !== undefined;
}

export function decks(
  net: Network,
  field: NetField,
  w: Way,
  parts: Parts,
  tiles: Tiles,
): void {
  // (a bridge with its own survey is built whole from it, `surveyedBridges`)
  // (`stageKept`: the street lies on the v1 map's bridge, bridge-mesh.ts)
  if (net.bridgeOf(w) || net.onKeptDeck(w)) return;
  const L = w.al.length;
  // (a stone arch bridge, map `deckArches`: masonry down to the ground, the openings built by `stoneArch`)
  const arch = archSidesOf(net, field, w);
  for (const [i0, i1] of runsOf(w.st, ST_DECK)) {
    // (the structure to the deck's own ends where a road passes under that end, `deckSpan`)
    const span = deckSpan(net, field, w, i0, i1);
    if (!span) continue;
    const [s0, s1] = span;
    const ss = rowsBetween(w, s0, s1);
    const sMid = (s0 + s1) / 2;
    const mid = frameAt(w, sMid);
    const p = parts.at(mid.x, mid.z);
    // a bridge over a road whose own decks are stone (the 1930s parkway) was built with it: stone face, chain-link on
    // the parapets (drive videos: every street arch over the parkway)
    const overStone = net.crossings.some(
      (c) =>
        c.upper === w &&
        !c.overSlab &&
        c.lower.tpl.deck === 'stone' &&
        c.sU >= s0 - 2 &&
        c.sU <= s1 + 2,
    );
    // a one-off structure from the map data (`NetworkDef.decks`): its own parapet type, one span (no piers)
    const own = net.ownDeckAt(w, (s0 + s1) / 2);
    const jersey = own?.parapet === 'jersey';
    const masonry =
      !!arch ||
      (net.deckFacing(w, sMid) !== 'concrete' &&
        (net.deckStyle(w, mid.i) === 'stone' || overStone));
    // (a low parapet under a tall chain-link fence: the street bridges over the parkway)
    const fenced = overStone || !!arch;
    const stone = !jersey && masonry;
    // a painted plate-girder bridge (map `deckStyles`): steel fascia and girders, the abutments stay masonry (or the
    // map's `abutment`)
    const steel = net.deckFacing(w, sMid) === 'steel';
    // (a modern steel viaduct, map `deckStyles`: its own paint, concrete parapets on the girders, bents under it)
    const look = steel ? net.deckLook(w, sMid) : undefined;
    const paintCol: RGB = look?.paint ?? STEEL_PAINT;
    const concParapet = look?.parapet === 'concrete';
    const bents = look?.piers === 'bents';
    const stoneCol = (arch && archStone.get(w)) || STONE;
    const face = steel ? p.paint : stone ? p.stone : p.conc;
    const faceCol = steel ? paintCol : stone ? stoneCol : CONC;
    // (a stone bridge given a modern Jersey parapet keeps its masonry abutments: no pale concrete walls beside the
    // street under it, 2 764 / 3 568 m; a concrete abutment is weathered like the retaining walls, not near-white)
    const abutStone =
      (net.deckAbutment(w, sMid) ??
        (masonry || steel ? 'stone' : 'concrete')) === 'stone';
    const abut = abutStone ? p.stone : p.conc;
    const abutCol = abutStone ? stoneCol : RETAIN;
    const { wideL, wideR, edgeL, edgeR } = deckSides(net, w, i0, i1);
    // (one half per side: on a narrowed pavement each side's edge moves in by its own shift; hw = that shift, so the
    // halves meet on the centreline)
    const soffitL: Row[] = [];
    const soffitR: Row[] = [];
    // (steel: the slab's underside higher up, the girders below it reach the same depth - the clearance is unchanged)
    const slabUnder = steel ? STEEL_SLAB : DECK_DEPTH;
    const deckRows: Row[] = [];
    for (const s of ss) {
      const fr = frameAt(w, s);
      const y = net.surfaceAt(w, fr.i, fr.f, 0) - slabUnder;
      const dL = sideShift(fr, 0);
      const dR = sideShift(fr, 1);
      soffitL.push(rowOf(fr, y, dL, -dL));
      soffitR.push(rowOf(fr, y, dR, dR));
      deckRows.push(rowOf(fr, y + slabUnder));
    }
    const under = steel ? p.paint : p.conc;
    const underCol = steel ? GIRDER : SOFFIT;
    if (!arch) {
      under.strip(soffitR, [-edgeR, 0, 0], [0, 0, -1], underCol, false);
      under.strip(soffitL, [0, 0, 1], [edgeL, 0, 0], underCol, false);
    }
    if (steel) {
      // longitudinal girders under the slab (drive video: dark steel stringers across the parkway), web + bottom flange
      const n = Math.max(2, Math.round((edgeL + edgeR) / STEEL_GIRDER_GAP));
      // (the inner girders wear the fascia's paint, seen in the deck's shade)
      const inCol: RGB = look?.paint
        ? [
            paintCol[0] * GIRDER_SHADE,
            paintCol[1] * GIRDER_SHADE,
            paintCol[2] * GIRDER_SHADE,
          ]
        : GIRDER;
      const at = (k: number) => -edgeR + 0.35 + ((edgeL + edgeR - 0.7) * k) / n;
      for (let k = 0; k <= n; k++) {
        const t = at(k);
        p.paint.strip(
          deckRows,
          [t, -STEEL_SLAB, 0],
          [t, -DECK_DEPTH, 0],
          inCol,
        );
        p.paint.strip(
          deckRows,
          [t - 0.18, -DECK_DEPTH, 0],
          [t + 0.18, -DECK_DEPTH, 0],
          inCol,
          false,
        );
      }
      // cross frames between the girders: a chord under the slab, one over the bottom flanges, two diagonals per bay
      if (bents)
        for (let s = s0 + FRAME_EVERY / 2; s < s1; s += FRAME_EVERY) {
          const fr = frameAt(w, s);
          const y = net.surfaceAt(w, fr.i, fr.f, 0);
          const hi = y - STEEL_SLAB - 0.08;
          const lo = y - DECK_DEPTH + 0.08;
          const pt = (t: number, h: number): [number, number, number] => {
            const [x, z] = lat(fr, t);
            return [x, h, z];
          };
          const bar = (t0: number, h0: number, t1: number, h1: number) =>
            p.paint.grid(
              [
                [pt(t0, h0), pt(t1, h1)],
                [pt(t0, h0 + FRAME_BAR), pt(t1, h1 + FRAME_BAR)],
              ],
              FRAME_STEEL,
            );
          bar(at(0), lo, at(n), lo);
          bar(at(0), hi - FRAME_BAR, at(n), hi - FRAME_BAR);
          for (let k = 0; k < n; k++) {
            bar(at(k), lo, at(k + 1), hi - FRAME_BAR);
            bar(at(k), hi - FRAME_BAR, at(k + 1), lo);
          }
        }
    }
    // fascia + parapet per side: the fascia (the slab's side) over the whole deck, the parapet on it open where another
    // road runs alongside at the deck's level (a ramp merging) - an open parapet never opens the side; neither on the
    // median side of twin decks (one structure, `medianDecks`)
    // (a city street's walk is that street's sidewalk, its jointed slabs - not the structure's bare concrete)
    const city = !isLimited(w) && deckRows.some((r) => inCity(field, r));
    for (const side of [0, 1] as const) {
      const sg = side === 0 ? 1 : -1;
      const foot = side === 0 ? w.sec.footL : w.sec.footR;
      const edge = side === 0 ? edgeL : edgeR;
      const parapets = deckParapetRuns(net, field, w, side, i0, i1, s0, s1);
      const down = city
        ? deckEndDrop(
            net,
            field,
            w,
            side,
            parapets[0]?.[0] ?? s0,
            parapets[parapets.length - 1]?.[1] ?? s1,
            edge,
          )
        : (): [number, number] => [0, 0];
      if (city && parapets.length) {
        const [a, b] = [parapets[0][0], parapets[parapets.length - 1][1]];
        if (s0 < w.cut0)
          streetApron(net, field, w, side, a + 0.3, s0 - APRON_ON, edge, tiles);
        if (s1 > L - w.cut1)
          streetApron(net, field, w, side, b - 0.3, s1 + APRON_ON, edge, tiles);
      }
      // the parapet's inner face (past the deck's own sidewalk where the structure is wider than the street)
      const inner = foot + (side === 0 ? wideL : wideR);
      // the map's Jersey barrier for this stretch on the outer side (`wallStyles` barrier): a modern deck edge, the
      // precast barrier standing on the deck (barrierRuns) and a low concrete edge beam behind it, the fascia below
      // in the deck's own face (a stone arch keeps its stone)
      const jersey =
        side === 1 && net.outerBarrier(w, (i0 + i1) >> 1) === 'jersey';
      const sFace = jersey || concParapet ? p.conc : face;
      const sCol = jersey || concParapet ? CONC : faceCol;
      // (a street bridge over the parkway: a low parapet under a tall chain-link fence - drive video 1:39)
      const capH = jersey ? DECK_EDGE_H : fenced ? FENCED_PARAPET_H : PARAPET_H;
      // (an arch bridge's side: `arch` holds its openings along the way)
      const openings = arch?.[side];
      // (the slab's edge a band standing out of it, a line along the bridge: concrete, on a stone arch its coping)
      const band = steel && !concParapet ? p.paint : p.conc;
      const bandCol = steel && !concParapet ? paintCol : CONC;
      for (const [r0, r1] of parapetRuns(
        net,
        field,
        w,
        side,
        i0,
        i1,
        false,
        true,
      )
        // (a city deck's side ends with its parapet: the streets past it are paved to the wall)
        .map(([a, b]) => [
          Math.max(a, s0, city && a < w.cut0 ? (parapets[0]?.[0] ?? a) : a),
          Math.min(
            b,
            s1,
            city && b > L - w.cut1
              ? (parapets[parapets.length - 1]?.[1] ?? b)
              : b,
          ),
        ])
        .filter(([a, b]) => b - a >= 2)) {
        const fa: { x: number; z: number; bot: number; top: number }[] = [];
        const ba: typeof fa = [];
        const rows: Row[] = [];
        // (past the parapet's end it drops to the street in one step, `deckEndDrop`: no sloping sheet of the band)
        const at = rowsBetween(w, r0, r1);
        if (city)
          for (const [e, dir] of [
            [parapets[0]?.[0], -1],
            [parapets[parapets.length - 1]?.[1], 1],
          ] as const)
            if (e !== undefined && e > r0 + 0.1 && e < r1 - 0.1)
              at.push(e, e + dir * 0.02);
        at.sort((a, b) => a - b);
        for (const s of at) {
          const fr = frameAt(w, s);
          const y = net.surfaceAt(w, fr.i, fr.f, 0);
          const h = net.surfaceAt(w, fr.i, fr.f, sg * foot) - down(s)[1];
          const [x, z] = lat(fr, sg * edge);
          const [bx, bz] = lat(fr, sg * (edge + SLAB_BAND_OUT));
          fa.push({ x, z, bot: y - DECK_DEPTH, top: h - SLAB_BAND });
          ba.push({ x: bx, z: bz, bot: h - SLAB_BAND, top: h });
          rows.push(rowOf(fr, h, sideShift(fr, side)));
        }
        if (openings?.length) {
          // masonry from the deck's level down to the ground between the openings (walled fill)
          let from = r0;
          const solid: [number, number][] = [];
          for (const [a, b] of openings) {
            if (a > from) solid.push([from, Math.min(a, r1)]);
            from = Math.max(from, b);
          }
          if (from < r1) solid.push([from, r1]);
          for (const [a, b] of solid) {
            if (b - a < 0.05) continue;
            face.wall(
              rowsBetween(w, a, b).map((q) => {
                const fr = frameAt(w, q);
                const [x, z] = lat(fr, sg * edge);
                const [ox, oz] = lat(fr, sg * (edge + ARCH_GROUND_OUT));
                return {
                  x,
                  z,
                  bot: Math.min(field.ground(x, z), field.ground(ox, oz)) - 0.5,
                  top: net.surfaceAt(w, fr.i, fr.f, sg * foot),
                };
              }),
              faceCol,
            );
          }
          continue;
        }
        face.wall(fa, stone || steel ? faceCol : DECK_FACE);
        // (a plate girder's face: bottom flange and web stiffeners - drive video 3:34-3:36)
        if (steel && rows.length >= 2) {
          const bottom = rows.map((r, k) => ({ ...r, y: fa[k].bot }));
          p.paint.strip(
            bottom,
            [sg * edge, 0, 0],
            [sg * (edge + GIRDER_FLANGE), 0, 0],
            paintCol,
            false,
          );
          p.paint.strip(
            bottom,
            [sg * (edge + GIRDER_FLANGE), 0, 0],
            [sg * (edge + GIRDER_FLANGE), GIRDER_FLANGE_T, 0],
            paintCol,
          );
          let next = rows[0].d + GIRDER_STIFFENER / 2;
          for (let k = 0; k < rows.length; k++) {
            const r = rows[k];
            if (r.d < next) continue;
            next = r.d + GIRDER_STIFFENER;
            const [x, z] = [
              r.x + r.tz * sg * (edge + 0.06),
              r.z - r.tx * sg * (edge + 0.06),
            ];
            p.paint.box(
              x,
              z,
              r.tx,
              r.tz,
              0.03,
              0.06,
              fa[k].bot,
              fa[k].top,
              paintCol,
            );
          }
        }
        band.wall(ba, bandCol);
        // (the strip's own end over the street, past the parapet's)
        if (city)
          for (const k of [0, rows.length - 1]) {
            if (rows[k].d >= w.cut0 && rows[k].d <= L - w.cut1) continue;
            const r = rows[k];
            const end = [foot, edge + SLAB_BAND_OUT].map((t) => ({
              x: r.x + r.tz * sg * t,
              z: r.z - r.tx * sg * t,
              bot: r.y - WALK_END,
              top: r.y - 0.02,
            }));
            band.wall(end, bandCol);
            band.wall([...end].reverse(), bandCol);
          }
        // (past the street's cut, under a junction: no parapet, the deck's top out to its edge - the junction's paving
        // may stop short of it)
        for (const piece of [
          rows.filter((r) => r.d < w.cut0),
          rows.filter((r) => r.d > L - w.cut1),
        ])
          if (piece.length >= 2) {
            // (out only as far as it covers a drop - the road beneath, its cut: over the earth behind an abutment at
            // the deck's level the ground carries on, no pale wedge of slab beside the wall - Myrtle Ave's NE corner)
            const reach = piece.map((r) => {
              let t = foot;
              for (
                let u = foot + DECK_TOP_STEP;
                u <= edge + 1e-6;
                u += DECK_TOP_STEP
              ) {
                const l = sg * u;
                if (
                  field.ground(r.x + r.tz * l, r.z - r.tx * l) >
                  r.y - DECK_TOP_DROP
                )
                  break;
                t = u;
              }
              return t > edge - DECK_TOP_STEP ? edge : t;
            });
            const grid = piece.map((r, k): [number, number, number][] =>
              [foot, reach[k]].map((t): [number, number, number] => [
                r.x + r.tz * sg * t,
                r.y - 0.02,
                r.z - r.tx * sg * t,
              ]),
            );
            if (!reach.some((t) => t > foot + 0.1)) continue;
            if (city && !stepsDown(piece))
              asphaltStrip(
                tiles,
                piece.map((r, k) => ({
                  ...r,
                  y: r.y - 0.02,
                  hw: reach[k] - foot,
                })),
                [sg * foot, 0, 0],
                [sg * foot, 0, sg],
              );
            else p.conc.grid(grid, CONC);
          }
        for (const dy of [-SLAB_BAND, 0])
          band.strip(
            rows,
            [sg * edge, dy, 0],
            [sg * (edge + SLAB_BAND_OUT), dy, 0],
            bandCol,
            false,
          );
      }
      // (a Jersey edge: where no precast barrier stands on the deck - a run cut short - the barrier is cast on it)
      const precast = jersey ? barrierRuns(net, field, w, 1) : [];
      for (const [r0, r1] of parapets) {
        const fa: { x: number; z: number; bot: number; top: number }[] = [];
        const pa: typeof fa = [];
        const cap: Row[] = [];
        const walk: Row[] = [];
        // (the walk's outer side against its kerb: down with the street it ends on)
        const tilt: number[] = [];
        if (jersey)
          for (const [g0, g1] of gapsOf(r0, r1, precast))
            if (g1 - g0 >= 2) jerseyParapet(net, w, p, side, g0, g1);
        const at = rowsBetween(w, r0, r1);
        if (city)
          for (const u of WALK_CORNER_AT) {
            if (r0 < w.cut0) at.push(r0 + u);
            if (r1 > L - w.cut1) at.push(r1 - u);
          }
        at.sort((a, b) => a - b);
        for (const s of at) {
          const fr = frameAt(w, s);
          const h = net.surfaceAt(w, fr.i, fr.f, sg * foot);
          const [x, z] = lat(fr, sg * edge);
          const [ix, iz] = lat(fr, sg * (inner + PARAPET_IN));
          const [low, out] = down(s);
          tilt.push(low - out);
          fa.push({ x, z, bot: h - out - 0.05, top: h + capH });
          pa.push({ x: ix, z: iz, bot: h - out - 0.05, top: h + capH });
          cap.push(rowOf(fr, h + capH, sideShift(fr, side)));
          walk.push(rowOf(fr, h - low, sideShift(fr, side)));
        }
        sFace.wall(fa, sCol);
        sFace.wall(pa, sCol);
        // end faces close the parapet body (no look into it past its end, where a fill wall carries on)
        if (fa.length >= 2)
          for (const k of [0, fa.length - 1])
            sFace.wall(
              [
                { x: fa[k].x, z: fa[k].z, bot: pa[k].bot, top: fa[k].top },
                { x: pa[k].x, z: pa[k].z, bot: pa[k].bot, top: pa[k].top },
              ],
              sCol,
            );
        sFace.strip(
          cap,
          [sg * (inner + PARAPET_IN), 0, 0],
          [sg * edge, 0, 0],
          sCol,
          false,
        );
        const wide = inner > foot + 0.05;
        if (wide || (city && w.tpl.sidewalkW > 0)) {
          const far = inner + PARAPET_IN;
          // (under a junction's pavement the deck's walk is the part the street's own paving and sidewalk leave
          // free, over a drop only: the junction's asphalt reaches past the section's foot at a turned end, and over
          // the earth behind an abutment the ground carries on - no grey slab on the lane or the bank, Myrtle Ave's
          // NE corner)
          // (one walk from end to end: the row between the two kinds is shared, no gap in it down to the abutment,
          // the bridge at 6 850 m)
          const under = (r: Row) => r.d < w.cut0 || r.d > L - w.cut1;
          const pave = side === 0 ? w.sec.paveL : w.sec.paveR;
          const round = (d: number) => (city ? walkCorner(w, d, r0, r1) : 0);
          const endsOf = (r: Row, cut: boolean): [number, number] => {
            if (!cut) return [foot, wide ? far : foot];
            const at = (t: number) => {
              const l = sg * t;
              return [r.x + r.tz * l, r.z - r.tx * l] as const;
            };
            // (past the paving: no asphalt, no sidewalk of the street's - a city street's own is not drawn past its cut:
            // the walk from the kerb on, a hair under a corner's, no hole beside it at 6 885 m)
            let t = city ? Math.min(far, pave + round(r.d)) : foot;
            for (; t < far; t += DECK_TOP_STEP) {
              const top = field.top(...at(t));
              if (!top || top.h < r.y - 1.5 || top.surface === 'grass') break;
              if (city && (top.surface === 'concrete' || top.h < r.y - 0.05))
                break;
              if (!/^(asphalt|tarmac|paint|concrete)/.test(top.surface)) break;
            }
            let u = t;
            for (; u + DECK_TOP_STEP <= far; u += DECK_TOP_STEP)
              if (field.ground(...at(u + DECK_TOP_STEP)) > r.y - DECK_TOP_DROP)
                break;
            // (a city street's all the way to the parapet: no slit or pit left beside it)
            if (city) u = far;
            return [Math.min(t, far), u > t ? u : t];
          };
          for (let k = 1; k < walk.length; k++) {
            const pair = [walk[k - 1], walk[k]];
            const cut = pair.map(under);
            // (a city street's: the whole piece either side of its cut, under its own sidewalk's end)
            const low = city && (cut[0] || cut[1]);
            const ends = pair.map((r, q) => endsOf(r, cut[q] || low));
            if (Math.max(...ends.map(([a, b]) => b - a)) <= 0.1) continue;
            const rows = pair.map((r, q) => ({
              ...r,
              x: r.x + r.tz * sg * ends[q][0],
              y: r.y - (low ? 0.01 : 0),
              z: r.z - r.tx * sg * ends[q][0],
              hw: ends[q][1] - ends[q][0],
            }));
            if (!city || stepsDown(rows))
              p.conc.strip(rows, [0, 0, 0], [0, 0, sg], CONC, false);
            else
              walkStrip(
                tiles,
                rows,
                [0, 0, 0],
                [0, 0, sg],
                [tilt[k - 1], tilt[k]],
              );
            // (and the street's asphalt out to that walk, under the junction's, which may stop short of it; the walk's
            // edge a kerb over it)
            if (!low || stepsDown(rows)) continue;
            asphaltStrip(
              tiles,
              pair.map((r, q) => ({ ...r, hw: ends[q][0] })),
              [sg * (pave - KERB_LAP), -KERB_UNDER, 0],
              [0, -KERB_UNDER, sg],
            );
            kerbLine(
              tiles,
              rows.map((r) => ({
                ...r,
                ix: r.x + r.tz * sg * KERB_TOP,
                iz: r.z - r.tx * sg * KERB_TOP,
              })),
              // (down to the crossing street where that falls away under its end)
              WALK_END,
            );
            // (its end over the crossing street closed down to it)
            for (const q of [
              k === 1 ? 0 : -1,
              k === walk.length - 1 ? 1 : -1,
            ]) {
              if (q < 0 || !cut[q]) continue;
              const r = rows[q];
              const face = [0, r.hw].map((t) => {
                const top = r.y + (t ? tilt[k - 1 + q] : 0);
                return {
                  x: r.x + r.tz * sg * t,
                  z: r.z - r.tx * sg * t,
                  bot: top - WALK_END,
                  top,
                };
              });
              // (its top stone in from the end)
              const on = q ? -KERB_TOP : KERB_TOP;
              kerbLine(
                tiles,
                face.map((f) => ({
                  x: f.x,
                  y: f.top,
                  z: f.z,
                  ix: f.x + r.tx * on,
                  iz: f.z + r.tz * on,
                  d: Math.hypot(f.x - face[0].x, f.z - face[0].z),
                })),
                WALK_END,
              );
            }
          }
        }
        // coping: the cap standing out over the parapet's outer face, its lip face below
        if (!jersey && cap.length >= 2) {
          sFace.strip(
            cap,
            [sg * edge, 0, 0],
            [sg * (edge + COPING_OUT), 0, 0],
            sCol,
            false,
          );
          sFace.strip(
            cap,
            [sg * (edge + COPING_OUT), -COPING_H, 0],
            [sg * (edge + COPING_OUT), 0, 0],
            sCol,
          );
          sFace.strip(
            cap,
            [sg * edge, -COPING_H, 0],
            [sg * (edge + COPING_OUT), -COPING_H, 0],
            sCol,
            false,
          );
        }
        // (a map's pipe railing on the girder's parapet in place of the chain-link: Myrtle Ave, drive video 3:34)
        // (on the painted steel's weathered material: dull galvanising, grime and rust bleed)
        if (!jersey && cap.length >= 2 && net.deckRailing(w) === 'pipe')
          pipeRail(
            p.paint,
            cap,
            sg * (inner + (PARAPET_IN + edge - inner) / 2),
            sg,
          );
        else if (fenced && !jersey && cap.length >= 2)
          chainLink(
            p,
            cap,
            sg * (inner + (PARAPET_IN + edge - inner) / 2),
            0,
            PARAPET_FENCE_H,
          );
      }
    }
    // abutments: the deck ends sit on a wall down to the ground
    for (const [s, atRunEnd] of [
      [s0, i0 > 0],
      [s1, i1 < w.al.n - 1],
    ] as const) {
      const fr = frameAt(w, s);
      const y = net.surfaceAt(w, fr.i, fr.f, 0);
      // (a girder deck's end: the end cross girder closes the girders' depth under the slab, at every end of the run)
      if (steel) {
        const ends: { x: number; z: number; bot: number; top: number }[] = [];
        for (const t of [-edgeR, edgeL]) {
          const [x, z] = lat(fr, t);
          ends.push({ x, z, bot: y - DECK_DEPTH, top: y - STEEL_SLAB });
        }
        p.paint.wall(ends, GIRDER);
      }
      if (!atRunEnd) continue;
      const pts: { x: number; z: number; bot: number; top: number }[] = [];
      const soffit = y - DECK_DEPTH + 0.02;
      for (
        let t = -edgeR;
        t <= edgeL + 0.01;
        t += Math.max(0.5, (edgeL + edgeR) / 8)
      ) {
        const [x, z] = lat(fr, t);
        // over a road passing under the deck end the abutment stops at the soffit (the span continues)
        const under = field.top(x, z, soffit - 0.5);
        const onRoad = under !== undefined;
        pts.push({
          x,
          z,
          bot: onRoad ? soffit - 0.3 : field.ground(x, z) - 0.5,
          top: soffit,
        });
      }
      abut.wall(pts, abutCol);
    }
    // a pier wall in the median of each divided road beneath (both carriageways' crossings), else piers under long
    // decks, clear of the roads beneath
    const clear = !!arch || net.deckClearSpan(w);
    // (a viaduct stands on its bents alone, no wall in a median under it)
    const piers =
      clear || bents
        ? 0
        : medianPiers(net, field, w, s0, s1, edgeL, edgeR, p, abutStone);
    const len = s1 - s0;
    if (len > 28 && !own && !piers && !clear) {
      const n = Math.round(len / 24);
      for (let k = 1; k < n; k++) {
        const s = s0 + (len * k) / n;
        const fr = frameAt(w, s);
        const y = net.surfaceAt(w, fr.i, fr.f, 0);
        const g = field.ground(fr.x, fr.z);
        if (y - DECK_DEPTH - g < 1.5) continue;
        // twin carriageway decks (one structure): one pier wall across both, built with the stage road's deck
        const twin = net.medianDeckOf(w, fr.i);
        if (twin && !w.stage) continue;
        let hn = Math.min(2.5, (edgeL + edgeR) * 0.3);
        let top = y - DECK_DEPTH;
        let pf = { x: fr.x, z: fr.z, tx: fr.tx, tz: fr.tz };
        const other = twin ? net.twinAt(s) : undefined;
        if (other) {
          const ft = frameAt(other.w, other.w.al.s[other.i]);
          const ox = ft.x - fr.x;
          const oz = ft.z - fr.z;
          // (along the stage road's cross axis, from its centre to the other's)
          const v = ox * fr.tz - oz * fr.tx;
          hn += Math.abs(v) / 2;
          pf = { ...pf, x: fr.x + (fr.tz * v) / 2, z: fr.z - (fr.tx * v) / 2 };
          top = Math.min(top, net.surfaceAt(ft.w, ft.i, ft.f, 0) - DECK_DEPTH);
        }
        if (!pierClear(field, w, pf, hn, top)) continue;
        // (its foot: the lowest drawn land around its footprint, a cell past each corner - on a bank the downhill end
        // would hang over the 1 m terrain cells)
        let foot = g;
        for (let k = 0; k <= 4; k++)
          for (const a of [-1.2, 0, 1.2]) {
            const v = -hn - 1 + ((2 * hn + 2) * k) / 4;
            const fx = pf.x + pf.tz * v + pf.tx * a;
            const fz = pf.z - pf.tx * v + pf.tz * a;
            foot = Math.min(
              foot,
              field.ground(fx, fz) - field.meshSink(fx, fz),
            );
          }
        if (bents) {
          // (the cap beam out under the outer girders where no road runs under its ends)
          const full = (edgeL + edgeR) / 2 - 0.5;
          const cap =
            full > hn + 0.4 && pierClear(field, w, pf, full, top - BENT_CAP_H)
              ? full
              : hn + 0.3;
          bent(p, pf, hn, cap, foot - 0.3, top);
        } else
          p.conc.box(pf.x, pf.z, pf.tx, pf.tz, 0.7, hn, foot - 0.3, top, CONC);
      }
    }
  }
}

/**
 * A viaduct's bent (`deckStyles` piers 'bents'; drive video westbound 0:05-0:17, the Kew Gardens interchange): round
 * columns under a cap beam across the deck, the beam's underside stepped in towards the columns. Two columns at the
 * ends of the pier's footprint (half length `hn` across the deck), one under a narrow ramp (a hammerhead).
 */
const BENT_COLUMN_R = 0.7;
const BENT_SIDES = 12;
const BENT_CAP_H = 1.1;
const BENT_CAP_HALF = 0.7;
/** New concrete, a shade under the parapets' (nothing on a structure is near white). */
const BENT_CONC: RGB = [0.72, 0.71, 0.68];
export function bent(
  p: ReturnType<Parts['at']>,
  pf: { x: number; z: number; tx: number; tz: number },
  hn: number,
  cap: number,
  foot: number,
  top: number,
): void {
  const two = hn >= 2 * BENT_COLUMN_R + 0.1;
  const at = two ? [-(hn - BENT_COLUMN_R), hn - BENT_COLUMN_R] : [0];
  const mid = top - BENT_CAP_H / 2;
  const haunch = Math.min(cap, (two ? hn : BENT_COLUMN_R) + 0.45);
  p.conc.box(pf.x, pf.z, pf.tx, pf.tz, BENT_CAP_HALF, cap, mid, top, BENT_CONC);
  p.conc.box(
    pf.x,
    pf.z,
    pf.tx,
    pf.tz,
    BENT_CAP_HALF,
    haunch,
    top - BENT_CAP_H,
    mid,
    BENT_CONC,
  );
  for (const v of at) {
    const cx = pf.x + pf.tz * v;
    const cz = pf.z - pf.tx * v;
    p.conc.wall(
      Array.from({ length: BENT_SIDES + 1 }, (_, k) => {
        const a = (k / BENT_SIDES) * Math.PI * 2;
        return {
          x: cx + Math.cos(a) * BENT_COLUMN_R,
          z: cz + Math.sin(a) * BENT_COLUMN_R,
          bot: foot,
          top: top - BENT_CAP_H,
        };
      }),
      BENT_CONC,
    );
  }
}

/**
 * The parkway's median under a deck holds a pier wall from this wide to MEDIAN_PIER_MAX (m between feet; a barrier
 * median too - Myrtle Ave's median support, drive video 3:33-3:35).
 */
const MEDIAN_PIER_MIN = 0.8;
/** ... between the carriageways of another divided road from this wide. */
const MEDIAN_PIER_WIDE = 1.6;
const MEDIAN_PIER_MAX = 16;
/** A median pier wall's half thickness (m), at most half the median. */
const MEDIAN_PIER_HW = 0.45;

/**
 * Pier walls in the medians of the divided roads under way `w`'s deck [s0, s1]: one wall per median, along the road
 * beneath, from deck edge to deck edge (twin carriageway decks: across both, built with the stage road's), its top at
 * the soffit. Returns how many it built.
 */
function medianPiers(
  net: Network,
  field: NetField,
  w: Way,
  s0: number,
  s1: number,
  edgeL: number,
  edgeR: number,
  p: ReturnType<Parts['at']>,
  stone = false,
): number {
  const cs = net.crossings.filter(
    (c) => c.upper === w && !c.overSlab && c.sU >= s0 && c.sU <= s1,
  );
  // (the two carriageways of one road: one name - the parkway's by its corridor - no ramp, opposite directions; the
  // nearest such pair with room for it only: not a wall in every gore between the ramps of an interchange beneath)
  const parkwayName = net.ways.find((u) => u.corr && u.name)?.name;
  const road = (u: Way) =>
    u.kind.endsWith('_link')
      ? undefined
      : u.stage || u.corr || (u.name && u.name === parkwayName)
        ? 'parkway'
        : u.name || undefined;
  const picks: [number, number, number][] = [];
  for (let a = 0; a < cs.length; a++)
    for (let b = a + 1; b < cs.length; b++) {
      const u1 = cs[a].lower;
      const u2 = cs[b].lower;
      if (u1 === u2 || road(u1) === undefined || road(u1) !== road(u2))
        continue;
      const f1 = frameAt(u1, cs[a].sL);
      const f2 = frameAt(u2, cs[b].sL);
      const dot = f1.tx * f2.tx + f1.tz * f2.tz;
      if (u1.oneway && u2.oneway ? dot > -0.9 : Math.abs(dot) < 0.9) continue;
      const pr = (f2.x - f1.x) * f1.tz - (f2.z - f1.z) * f1.tx;
      const q = (f1.x - f2.x) * f2.tz - (f1.z - f2.z) * f2.tx;
      const d = Math.abs(pr);
      const gap =
        d -
        (pr >= 0 ? u1.sec.footL : u1.sec.footR) -
        (q >= 0 ? u2.sec.footL : u2.sec.footR);
      const min = road(u1) === 'parkway' ? MEDIAN_PIER_MIN : MEDIAN_PIER_WIDE;
      if (gap < min || gap > MEDIAN_PIER_MAX) continue;
      picks.push([a, b, d]);
    }
  let built = 0;
  // (the nearest pair that holds one)
  for (const [a, b] of picks.sort((u, v) => u[2] - v[2])) {
    {
      const c1 = cs[a];
      const c2 = cs[b];
      const f1 = frameAt(c1.lower, c1.sL);
      const f2 = frameAt(c2.lower, c2.sL);
      const dx = f2.x - f1.x;
      const dz = f2.z - f1.z;
      const perp = dx * f1.tz - dz * f1.tx;
      const ft1 = perp >= 0 ? c1.lower.sec.footL : c1.lower.sec.footR;
      const q = (dx * f2.tz - dz * f2.tx) * -1;
      const ft2 = q >= 0 ? c2.lower.sec.footL : c2.lower.sec.footR;
      const gap = Math.abs(perp) - ft1 - ft2;
      // (a barrier median only between the parkway's two carriageways)
      const parkway = road(c1.lower) === 'parkway';
      if (gap < (parkway ? MEDIAN_PIER_MIN : MEDIAN_PIER_WIDE)) continue;
      if (gap > MEDIAN_PIER_MAX) continue;
      // the median's middle on the upper way's centreline
      const k = (ft1 + gap / 2) / Math.abs(perp);
      const sm = c1.sU + (c2.sU - c1.sU) * k;
      const fr = frameAt(w, sm);
      if (net.medianDeckOf(w, fr.i) && !w.stage) continue;
      // (the deck's footprint across its own axis; twin decks: out to the other carriageway's outer edge)
      let lo = -edgeR;
      let hi = edgeL;
      let soffit = net.surfaceAt(w, fr.i, fr.f, 0) - DECK_DEPTH;
      const twin = net.medianDeckOf(w, fr.i) ? net.twinAt(sm) : undefined;
      if (twin) {
        const ft = frameAt(twin.w, twin.w.al.s[twin.i]);
        const v = (ft.x - fr.x) * fr.tz - (ft.z - fr.z) * fr.tx;
        const half = Math.max(ft.w.sec.footL, ft.w.sec.footR) + PARAPET_OUT;
        lo = Math.min(lo, v - half);
        hi = Math.max(hi, v + half);
        soffit = Math.min(
          soffit,
          net.surfaceAt(ft.w, ft.i, ft.f, 0) - DECK_DEPTH,
        );
      }
      // (along the road beneath: its tangent crosses the upper way's axis at sin)
      const tx = f1.tx;
      const tz = f1.tz;
      const across = tx * fr.tz - tz * fr.tx;
      if (Math.abs(across) < 0.2) continue;
      const u0 = (lo + 0.6) / across;
      const u1 = (hi - 0.6) / across;
      const um = (u0 + u1) / 2;
      const hl = Math.abs(u1 - u0) / 2;
      const cx = fr.x + tx * um;
      const cz = fr.z + tz * um;
      const hw = Math.min(MEDIAN_PIER_HW, gap / 2);
      // (its foot: the lowest land along it; never across another road's pavement)
      let foot = Infinity;
      let clear = true;
      for (let j = 0; j <= 8; j++) {
        const u = -hl + (2 * hl * j) / 8;
        for (const n of [-hw, hw]) {
          const x = cx + tx * u + tz * n;
          const z = cz + tz * u - tx * n;
          const g = field.ground(x, z);
          foot = Math.min(foot, g - field.meshSink(x, z));
          if (
            field.pavedByOther(x, z, (g + soffit) / 2, w, 0.3, (soffit - g) / 2)
          )
            clear = false;
        }
      }
      if (!clear || soffit - foot < 1.5) continue;
      // (in the abutments' masonry under a stone or plate-girder bridge)
      if (stone) p.stone.box(cx, cz, tx, tz, hl, hw, foot - 0.3, soffit, STONE);
      else p.conc.box(cx, cz, tx, tz, hl, hw, foot - 0.3, soffit, CONC);
      built++;
      break;
    }
  }
  return built;
}

/**
 * A deck's Jersey parapet (`NetworkDef.decks` `parapet: 'jersey'`): the roadside barrier carried over the deck, cast on
 * its edge - the Jersey face towards the road from the parapet's inner face, a flat top out to the fascia line, the
 * fascia (concrete, down to the soffit) below the outer face. Profile: section m beyond the foot, height over the deck.
 */
const JERSEY_PARAPET: [number, number][] = [
  [PARAPET_IN, -0.05],
  [PARAPET_IN, 0],
  [PARAPET_IN + 0.1, 0.08],
  [PARAPET_IN + 0.2, 0.33],
  [PARAPET_IN + 0.225, JERSEY_H],
  [PARAPET_OUT, JERSEY_H],
];

/** The parts of [a, b] outside every run of `runs`. */
function gapsOf(
  a: number,
  b: number,
  runs: [number, number][],
): [number, number][] {
  const out: [number, number][] = [];
  let at = a;
  for (const [r0, r1] of [...runs].sort((u, v) => u[0] - v[0])) {
    if (r1 <= at || r0 >= b) continue;
    if (r0 > at) out.push([at, r0]);
    at = Math.max(at, r1);
  }
  if (b > at) out.push([at, b]);
  return out;
}

function jerseyParapet(
  net: Network,
  w: Way,
  p: ReturnType<Parts['at']>,
  side: 0 | 1,
  r0: number,
  r1: number,
): void {
  const sg = side === 0 ? 1 : -1;
  const foot = side === 0 ? w.sec.footL : w.sec.footR;
  const edge = foot + PARAPET_OUT;
  const rows: Row[] = [];
  const fa: { x: number; z: number; bot: number; top: number }[] = [];
  for (const s of rowsBetween(w, r0, r1)) {
    const fr = frameAt(w, s);
    const h = net.surfaceAt(w, fr.i, fr.f, sg * foot);
    rows.push(rowOf(fr, h, sideShift(fr, side)));
    const [x, z] = lat(fr, sg * edge);
    fa.push({ x, z, bot: h + DECK_EDGE_H, top: h + JERSEY_H });
  }
  if (rows.length < 2) return;
  p.conc.wall(fa, CONC);
  // (one-sided material: the profile runs towards + lateral, as the barriers' JERSEY does)
  const prof = JERSEY_PARAPET.map(([o, y]) => [sg * (foot + o), y] as const);
  if (sg < 0) prof.reverse();
  // (one parapet run: one age, by its start)
  const n = Math.round(r0 / JERSEY_SEG);
  const weathered = net.weatheredAt(w, sampleAt(w.al, r0));
  for (let k = 0; k + 1 < prof.length; k++)
    p.jersey.strip(
      rows,
      [prof[k][0], prof[k][1], 0],
      [prof[k + 1][0], prof[k + 1][1], 0],
      jerseyColor(w, side, n, Math.min(prof[k][1], prof[k + 1][1]), weathered),
      true,
      true,
    );
  // end faces close the parapet body, seen from either side
  for (const r of [rows[0], rows[rows.length - 1]]) {
    const pts = JERSEY_PARAPET.slice(1).map(([o, y]) => {
      const l = sg * (foot + o);
      return {
        x: r.x + r.tz * l,
        z: r.z - r.tx * l,
        bot: r.y - 0.05,
        top: r.y + y,
      };
    });
    const col = jerseyColor(w, side, n, 1, weathered);
    p.jersey.wall(pts, col);
    p.jersey.wall([...pts].reverse(), col);
  }
}

/** A decked median is at most this wide between the two carriageways' parapets (m). */
const MEDIAN_DECK_MAX = 12;

/**
 * One structure under both carriageways (`NetworkDef.decks` `median`): the slab between the stage road's deck and the
 * other carriageway's, from parapet to parapet (top, soffit, faces at its ends), over the road beneath.
 */
export function medianDecks(net: Network, w: Way, parts: Parts): void {
  const stage = net.stage;
  if (!w.corr || !net.medianDecks.length) return;
  const step = stage.al.length / Math.max(1, stage.al.n - 1);
  // (top from each deck's foot - no parapet on the median side, `parapetRuns` - the soffit from its fascia line)
  type Edge = { x: number; z: number; y: number; tx: number; tz: number };
  let run: [Edge, Edge][] = [];
  // (where the corridor way's median paving covers the slab, `Network.medianGores`: no concrete top there)
  let paved: boolean[] = [];
  const flush = () => {
    if (run.length >= 2) {
      const p = parts.at(run[0][0].x, run[0][0].z);
      // (top and soffit, each wound both ways: the run's direction along the corridor decides which one faces out)
      for (const dy of [0, -DECK_DEPTH]) {
        const pieces: [Edge, Edge][][] = [];
        if (dy === 0) {
          let cur: [Edge, Edge][] = [];
          run.forEach((r, k) => {
            if (paved[k]) {
              if (cur.length >= 2) pieces.push(cur);
              cur = [];
            } else cur.push(r);
          });
          if (cur.length >= 2) pieces.push(cur);
        } else pieces.push(run);
        for (const piece of pieces) {
          const rows = piece.map(([a, b]) =>
            dy === 0
              ? [
                  [a.tx, a.y, a.tz],
                  [b.tx, b.y, b.tz],
                ]
              : [
                  [a.x, a.y + dy, a.z],
                  [b.x, b.y + dy, b.z],
                ],
          ) as [number, number, number][][];
          p.conc.grid(rows, CONC);
          p.conc.grid(
            rows.map((r) => [r[1], r[0]]),
            CONC,
          );
        }
      }
      for (const [a, b] of [run[0], run[run.length - 1]])
        p.conc.wall(
          [
            { x: a.x, z: a.z, bot: a.y - DECK_DEPTH, top: a.y },
            { x: b.x, z: b.z, bot: b.y - DECK_DEPTH, top: b.y },
          ],
          CONC,
        );
    }
    run = [];
    paved = [];
  };
  for (let i = 0; i < w.al.n; i++) {
    const st = w.corr[i];
    const j = Math.round(st / step);
    if (
      w.st[i] !== ST_DECK ||
      Number.isNaN(st) ||
      !net.medianDeckAt(st) ||
      stage.st[Math.min(stage.al.n - 1, j)] !== ST_DECK
    ) {
      flush();
      continue;
    }
    // each deck's edge (its parapet's outer face) on the side facing the other
    const fw = frameAt(w, w.al.s[i]);
    const fs = frameAt(stage, st);
    const facing = (fr: Frame, ox: number, oz: number) =>
      (ox - fr.x) * fr.tz - (oz - fr.z) * fr.tx >= 0 ? 1 : -1;
    const sgW = facing(fw, fs.x, fs.z);
    const sgS = facing(fs, fw.x, fw.z);
    const edge = (fr: Frame, sg: number): Edge => {
      const foot = sg > 0 ? fr.w.sec.footL : fr.w.sec.footR;
      const [x, z] = lat(fr, sg * (foot + PARAPET_OUT));
      const [tx, tz] = lat(fr, sg * foot);
      return { x, z, tx, tz, y: net.surfaceAt(fr.w, fr.i, fr.f, sg * foot) };
    };
    const a = edge(fs, sgS);
    const b = edge(fw, sgW);
    if (Math.hypot(a.x - b.x, a.z - b.z) > MEDIAN_DECK_MAX) {
      flush();
      continue;
    }
    run.push([a, b]);
    paved.push(w.gore?.median?.[i] === 1);
  }
  flush();
}

/** A surveyed bridge's parapet: thickness (m) and its coping's overhang past the fascia. */
const BRIDGE_PARAPET_T = 0.35;
/** Grid cells along / across a surveyed bridge's slab. */
const BRIDGE_CELLS = 12;
/** A surveyed bridge's sidewalk kerb over the roadbed (m), the kerb's face and the parapet's cap. */
const BRIDGE_KERB = 0.15;
const BRIDGE_KERB_C: RGB = [0.6, 0.59, 0.56];
const BRIDGE_CAP: RGB = [0.62, 0.61, 0.58];
/** Its soffit: old concrete in the shade, stained darker than the fascia (drive video 1:39). */
const BRIDGE_SOFFIT: RGB = [0.5, 0.49, 0.46];
/** Short rain streaks down the parapet's inner face from its cap (m). */
const BRIDGE_PARAPET_RAIN = {
  reach: [0.2, 0.8],
  dark: [0.06, 0.16],
  share: 0.5,
} as const;

/** A point on a surveyed bridge's deck: u along its fascias (0 at the first abutment), v across (0 on the first fascia). */
export function bridgePoint(
  b: NetBridge,
  u: number,
  v: number,
): [number, number] {
  const o = b.outline;
  const ax = o[0] + (o[2] - o[0]) * u;
  const az = o[1] + (o[3] - o[1]) * u;
  const bx = o[6] + (o[4] - o[6]) * u;
  const bz = o[7] + (o[5] - o[7]) * u;
  return [ax + (bx - ax) * v, az + (bz - az) * v];
}

/** The deck top of a surveyed bridge at (x, z): the nearest of its streets' deck surfaces (their own height line). */
export function bridgeTop(
  net: Network,
  b: NetBridge,
  x: number,
  z: number,
): number {
  // (each street's nearest sample, weighted by how near: no step half way between two carriageways)
  let sw = 0;
  let sy = 0;
  for (const w of net.ways) {
    if (net.bridgeOf(w) !== b) continue;
    const { n, x: wx, z: wz } = w.al;
    let best = Infinity;
    let y = 0;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(wx[i] - x, wz[i] - z);
      if (d < best) {
        best = d;
        y = net.surfaceAt(w, i, 0, 0);
      }
    }
    const k = 1 / (best + 1) ** 2;
    sw += k;
    sy += y * k;
  }
  return sw ? sy / sw : 0;
}

/** The slab's depth under the top at u along the span: the arch's crown at the middle, its springing at the abutments. */
function bridgeDepth(b: NetBridge, u: number): number {
  const k = 2 * u - 1;
  return b.depth[0] + (b.depth[1] - b.depth[0]) * k * k;
}

/**
 * A street bridge from its own survey (`NetworkDef.bridges`): one slab over the whole outline (the streets' ribbons on
 * it, the sidewalks its own top), its underside arched from abutment to abutment, plain concrete fascias, a concrete
 * parapet with the chain-link fence on each fascia, and the abutment walls down to the ground along the outline's ends
 * (drive video 1:39: Cypress Hills St).
 */
export function surveyedBridge(
  net: Network,
  field: NetField,
  b: NetBridge,
  parts: Parts,
  tiles: Tiles,
): void {
  const N = BRIDGE_CELLS;
  const [cx, cz] = bridgePoint(b, 0.5, 0.5);
  const p = parts.at(cx, cz);
  // the fascias' width across (m per unit v) at the middle: the sidewalks' and parapets' share of v
  const [ax, az] = bridgePoint(b, 0.5, 0);
  const [bx, bz] = bridgePoint(b, 0.5, 1);
  const across = Math.hypot(bx - ax, bz - az);
  const tp = BRIDGE_PARAPET_T / across;
  const w0 = b.walks[0] / across;
  const w1 = 1 - b.walks[1] / across;
  const topAt = (u: number, v: number) => {
    const [x, z] = bridgePoint(b, u, v);
    return [x, bridgeTop(net, b, x, z), z] as const;
  };
  // a grid of the deck top between v0 and v1, `lift` over it, in `mat` (world-mapped like the street space)
  const deckGrid = (
    mat: MatId,
    tex: number,
    v0: number,
    v1: number,
    lift: number,
    cols: number,
  ) => {
    const acc = tiles.at(mat, cx, cz);
    const ids: number[][] = [];
    for (let i = 0; i <= N; i++) {
      ids.push([]);
      for (let j = 0; j <= cols; j++) {
        const [x, y, z] = topAt(i / N, v0 + ((v1 - v0) * j) / cols);
        const id = acc.v(x, y + lift, z, x / tex, z / tex);
        acc.up.push(id);
        ids[i].push(id);
      }
    }
    for (let i = 0; i < N; i++)
      for (let j = 0; j < cols; j++) {
        const [q, r, t, k] = [
          ids[i][j],
          ids[i][j + 1],
          ids[i + 1][j],
          ids[i + 1][j + 1],
        ];
        // (faces up whichever way the outline turns)
        const [x0, , z0] = topAt(i / N, v0);
        const [x1, , z1] = topAt((i + 1) / N, v0);
        const [x2, , z2] = topAt(i / N, v1);
        const up = (x1 - x0) * (z2 - z0) - (z1 - z0) * (x2 - x0) < 0;
        if (up) acc.idx.push(q, t, k, q, k, r);
        else acc.idx.push(q, k, t, q, r, k);
      }
  };
  // the roadbed under the streets, the sidewalks on their kerbs along the parapets
  deckGrid('underRoad', TEX, w0, w1, -ROAD_UNDER, 8);
  deckGrid('sidewalk', SIDEWALK_TEX, tp, w0, BRIDGE_KERB, 2);
  deckGrid('sidewalk', SIDEWALK_TEX, w1, 1 - tp, BRIDGE_KERB, 2);
  for (const v of [w0, w1]) {
    const face: { x: number; z: number; bot: number; top: number }[] = [];
    for (let i = 0; i <= N; i++) {
      const [x, y, z] = topAt(i / N, v);
      face.push({ x, z, bot: y - ROAD_UNDER - 0.05, top: y + BRIDGE_KERB });
    }
    p.conc.wall(face, BRIDGE_KERB_C);
    p.conc.wall([...face].reverse(), BRIDGE_KERB_C);
  }
  // the arched soffit, under the whole outline
  const bot: [number, number, number][][] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const dp = bridgeDepth(b, u);
    const rb: [number, number, number][] = [];
    for (let j = 0; j <= N; j++) {
      const [x, y, z] = topAt(u, j / N);
      rb.push([x, y - dp, z]);
    }
    bot.push(rb);
  }
  p.conc.grid(bot, BRIDGE_SOFFIT);
  p.conc.grid(
    bot.map((r) => [...r].reverse()),
    BRIDGE_SOFFIT,
  );
  // fascias + parapets (v 0 and 1), the parapet's inner face, its cap and the fence on it
  for (const v of [0, 1]) {
    const inward = v === 0 ? 1 : -1;
    const face: { x: number; z: number; bot: number; top: number }[] = [];
    const back: typeof face = [];
    const cap: Row[] = [];
    let d = 0;
    for (let i = 0; i <= N * 2; i++) {
      const u = i / (N * 2);
      const [x, z] = bridgePoint(b, u, v);
      const [bx2, bz2] = bridgePoint(b, u, v + inward * tp);
      const y = bridgeTop(net, b, x, z);
      face.push({ x, z, bot: y - bridgeDepth(b, u), top: y + b.parapet });
      back.push({ x: bx2, z: bz2, bot: y, top: y + b.parapet });
      const [nx, nz] = bridgePoint(b, Math.min(1, u + 0.01), v);
      const [px, pz] = bridgePoint(b, Math.max(0, u - 0.01), v);
      const l = Math.hypot(nx - px, nz - pz) || 1;
      if (i) d += Math.hypot(x - face[i - 1].x, z - face[i - 1].z);
      cap.push({
        x: (x + bx2) / 2,
        z: (z + bz2) / 2,
        y: y + b.parapet,
        tx: (nx - px) / l,
        tz: (nz - pz) / l,
        d,
        hw: 0,
      });
    }
    // (weathered like the cut walls beside it: rain streaks from the parapet's top, drive video 1:39)
    weatheredFace(p.conc, face, RETAIN, WALL_RAIN);
    weatheredFace(p.conc, [...face].reverse(), RETAIN, WALL_RAIN);
    weatheredFace(p.conc, back, RETAIN, BRIDGE_PARAPET_RAIN);
    weatheredFace(p.conc, [...back].reverse(), RETAIN, BRIDGE_PARAPET_RAIN);
    for (const rows of [
      face.map((f, k) => [
        [f.x, f.top, f.z],
        [back[k].x, back[k].top, back[k].z],
      ]),
      face.map((f, k) => [
        [back[k].x, back[k].top, back[k].z],
        [f.x, f.top, f.z],
      ]),
    ] as [number, number, number][][][])
      p.conc.grid(rows, BRIDGE_CAP);
    if (b.fence > 0) chainLink(p, cap, 0, 0, b.fence);
  }
  // abutments: the outline's ends, from the ground to the arch's springing
  for (const u of [0, 1]) {
    const pts: { x: number; z: number; bot: number; top: number }[] = [];
    for (let j = 0; j <= N; j++) {
      const [x, y, z] = topAt(u, j / N);
      pts.push({
        x,
        z,
        bot: field.ground(x, z) - 0.5,
        top: y - bridgeDepth(b, u) + 0.02,
      });
    }
    weatheredFace(p.conc, pts, RETAIN, WALL_RAIN);
    weatheredFace(p.conc, [...pts].reverse(), RETAIN, WALL_RAIN);
  }
}

// --- stone arches (`NetworkDef.deckArches`) --------------------------------------------------------------------------

/** A stone arch's ring of upright stones along its edge: its height, a stone's width, how far it stands out (m). */
const ARCH_RING_H = 0.72;
const ARCH_STONE = 0.38;
const ARCH_RING_OUT = 0.07;
/** The ring's stones: darker than the coursed face over them, each its own tone (drive video 0:20). */
const ARCH_RING_TONE = [0.62, 0.3] as const;
/** The vault's cells along the span: one board band each, their tone this far apart (board-marked old concrete, 0:22). */
const ARCH_CELLS = 24;
const ARCH_BOARD_TONE = [0.84, 0.3] as const;
const ARCH_SEED = 0x41c5;
/** An opening's abutment stands this far in front of the wall line of the road beneath (m). */
const ARCH_WALL_IN = 0.04;
/** The masonry between the openings reaches the lower of the ground at its face and this far out from it (m). */
const ARCH_GROUND_OUT = 0.6;
/** Plates on the fascia: centred this far over the arch's edge (m), off the face. */
const ARCH_PLATE_UP = 0.55;
const ARCH_PLATE_OFF = 0.09;

/** One fascia of an opening: a way's deck side, its edge and foot laterals, the abutments' stations along the way. */
interface ArchFascia {
  w: Way;
  side: 0 | 1;
  edge: number;
  foot: number;
  /** u = 0 / 1 of the span (a0 > a1 where the way runs against the first fascia's). */
  a0: number;
  a1: number;
}
interface ArchOpening {
  def: NetArch;
  f: [ArchFascia, ArchFascia];
}
const archCache = new WeakMap<Network, ArchOpening[]>();

type XZ = { x: number; z: number };

/** How many times segment a-b crosses way `l`'s centreline. */
function centreCrossings(l: Way, a: XZ, b: XZ): number {
  const { n, x, z } = l.al;
  const side = (
    px: number,
    pz: number,
    qx: number,
    qz: number,
    rx: number,
    rz: number,
  ): number => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  let k = 0;
  for (let i = 0; i + 1 < n; i++) {
    const d1 = side(a.x, a.z, b.x, b.z, x[i], z[i]);
    const d2 = side(a.x, a.z, b.x, b.z, x[i + 1], z[i + 1]);
    if (d1 * d2 > 0) continue;
    const d3 = side(x[i], z[i], x[i + 1], z[i + 1], a.x, a.z);
    const d4 = side(x[i], z[i], x[i + 1], z[i + 1], b.x, b.z);
    if (d3 * d4 <= 0 && d1 !== d2) k++;
  }
  return k;
}

/** (x, z) lies between the wall lines of way `l` (its feet + the template's wall offset), not past its ends. */
function inCorridor(l: Way, x: number, z: number): boolean {
  const { n, x: lx, z: lz } = l.al;
  const wo = l.tpl.daylight.wallOffset - ARCH_WALL_IN;
  let best = Infinity;
  let t = 0;
  let past = false;
  for (let i = 0; i + 1 < n; i++) {
    if (Math.abs(lx[i] - x) > 80 || Math.abs(lz[i] - z) > 80) continue;
    const dx = lx[i + 1] - lx[i];
    const dz = lz[i + 1] - lz[i];
    const l2 = dx * dx + dz * dz || 1;
    const f0 = ((x - lx[i]) * dx + (z - lz[i]) * dz) / l2;
    const f = Math.max(0, Math.min(1, f0));
    const qx = lx[i] + dx * f;
    const qz = lz[i] + dz * f;
    const d = Math.hypot(x - qx, z - qz);
    if (d < best) {
      best = d;
      t = ((x - qx) * dz - (z - qz) * dx) / Math.sqrt(l2);
      past = (i === 0 && f0 < 0) || (i === n - 2 && f0 > 1);
    }
  }
  return (
    best < Infinity &&
    !past &&
    t <= l.sec.footL + wo &&
    t >= -(l.sec.footR + wo)
  );
}

/** A point of an opening's fascia at u along the span: its place on the deck's edge and the deck top there. */
function archPoint(
  net: Network,
  f: ArchFascia,
  u: number,
): { x: number; z: number; y: number; tx: number; tz: number } {
  const fr = frameAt(f.w, f.a0 + (f.a1 - f.a0) * u);
  const sg = f.side === 0 ? 1 : -1;
  const [x, z] = lat(fr, sg * f.edge);
  return {
    x,
    z,
    y: net.surfaceAt(f.w, fr.i, fr.f, sg * f.foot),
    tx: fr.tx,
    tz: fr.tz,
  };
}

/** The structure's depth under the deck top at u along the span: the crown at the middle, the springing at the ends. */
function archDepth(def: NetArch, u: number): number {
  const k = 2 * u - 1;
  return def.depth[0] + (def.depth[1] - def.depth[0]) * k * k;
}

/**
 * The map's stone arches (`NetworkDef.deckArches`) placed on the network: per opening its two fascias with the
 * abutments' stations, found where each deck edge lies over the roads beneath, wall line to wall line.
 */
export function archOpenings(net: Network, field: NetField): ArchOpening[] {
  let out = archCache.get(net);
  if (out) return out;
  out = [];
  archCache.set(net, out);
  for (const def of net.deckArches) {
    const lowers = def.under
      .map((id) => net.ways.find((q) => q.id === id))
      .filter((q): q is Way => !!q);
    const fs: ArchFascia[] = [];
    for (const { edge: id, side } of def.fascias) {
      const w = net.ways.find((q) => q.id === id);
      if (!w) continue;
      const sg = side === 0 ? 1 : -1;
      let a0 = Infinity;
      let a1 = -Infinity;
      let edge = 0;
      for (const [i0, i1] of runsOf(w.st, ST_DECK)) {
        const span = deckSpan(net, field, w, i0, i1);
        if (!span) continue;
        const sides = deckSides(net, w, i0, i1);
        const e = side === 0 ? sides.edgeL : sides.edgeR;
        for (let q = span[0]; q <= span[1]; q += 0.25) {
          const [x, z] = lat(frameAt(w, q), sg * e);
          if (!lowers.some((l) => inCorridor(l, x, z))) continue;
          a0 = Math.min(a0, q);
          a1 = Math.max(a1, q);
          edge = e;
        }
      }
      if (a1 - a0 >= 3)
        fs.push({
          w,
          side,
          edge,
          foot: side === 0 ? w.sec.footL : w.sec.footR,
          a0,
          a1,
        });
    }
    if (fs.length !== 2) continue;
    // (each abutment joins the fascias' ends on one side of the roads beneath: the pairing whose abutments cross none
    // of their centrelines (a skewed vault's nearer end is often the far side's: its abutments then closed the opening
    // across the lanes), else the nearer ends)
    const p0 = archPoint(net, fs[0], 0);
    const p1 = archPoint(net, fs[0], 1);
    const q0 = archPoint(net, fs[1], 0);
    const q1 = archPoint(net, fs[1], 1);
    const across = (a: XZ, b: XZ): number =>
      lowers.reduce((k, l) => k + centreCrossings(l, a, b), 0);
    const keep = across(p0, q0) + across(p1, q1);
    const swap = across(p0, q1) + across(p1, q0);
    if (
      swap < keep ||
      (swap === keep &&
        Math.hypot(q0.x - p0.x, q0.z - p0.z) >
          Math.hypot(q1.x - p0.x, q1.z - p0.z))
    )
      [fs[1].a0, fs[1].a1] = [fs[1].a1, fs[1].a0];
    out.push({ def, f: [fs[0], fs[1]] });
  }
  return out;
}

const archSides = new WeakMap<
  Network,
  Map<Way, [[number, number][], [number, number][]]>
>();
/** An arch bridge way's own masonry tint (its first opening's `stone`). */
const archStone = new WeakMap<Way, RGB>();
/**
 * The openings along way `w`'s deck sides [left, right] (m along it, in order), undefined when it is no arch bridge.
 * Without `field` only what an earlier call found (the mesh job's ways come first).
 */
function archSidesOf(
  net: Network,
  field: NetField | undefined,
  w: Way,
): [[number, number][], [number, number][]] | undefined {
  if (!net.deckArches.length) return undefined;
  let m = archSides.get(net);
  if (!m) {
    if (!field) return undefined;
    m = new Map();
    archSides.set(net, m);
    for (const o of archOpenings(net, field))
      for (const f of o.f) {
        let e = m.get(f.w);
        if (!e) m.set(f.w, (e = [[], []]));
        e[f.side].push([Math.min(f.a0, f.a1), Math.max(f.a0, f.a1)]);
        if (o.def.stone && !archStone.has(f.w)) archStone.set(f.w, o.def.stone);
      }
    for (const e of m.values())
      for (const l of e) l.sort((a, b) => a[0] - b[0]);
  }
  return m.get(w);
}

/**
 * One opening of a stone arch bridge (`NetworkDef.deckArches`; drive video 0:18-0:26, the Highland Blvd bridges): the
 * board-marked concrete vault from fascia to fascia, the abutment walls under its springing, on each fascia the coursed
 * masonry over the arch with a ring of upright stones along its edge, and the plates. The deck top, the parapets and
 * the masonry between the openings are the ways' own (`decks`).
 */
export function stoneArch(
  net: Network,
  field: NetField,
  o: ArchOpening,
  parts: Parts,
): void {
  const { def, f } = o;
  const stone = def.stone ?? STONE;
  const N = ARCH_CELLS;
  const A = Array.from({ length: N + 1 }, (_, i) =>
    archPoint(net, f[0], i / N),
  );
  const B = Array.from({ length: N + 1 }, (_, i) =>
    archPoint(net, f[1], i / N),
  );
  const mid = N >> 1;
  const p = parts.at((A[mid].x + B[mid].x) / 2, (A[mid].z + B[mid].z) / 2);
  const M = Math.max(
    2,
    Math.round(Math.hypot(B[mid].x - A[mid].x, B[mid].z - A[mid].z) / 3),
  );
  const across = (i: number, v: number): [number, number, number] => [
    A[i].x + (B[i].x - A[i].x) * v,
    A[i].y + (B[i].y - A[i].y) * v - archDepth(def, i / N),
    A[i].z + (B[i].z - A[i].z) * v,
  ];
  const tone = (k: number, seed: number, t: readonly [number, number]) =>
    t[0] + (t[1] * hash3(k, N, seed, ARCH_SEED)) / 0xffffffff;
  // the vault: one band per cell, the boards' marks across the span
  for (let i = 0; i < N; i++) {
    const k = tone(i, 1, ARCH_BOARD_TONE);
    p.conc.grid(
      [i, i + 1].map((r) =>
        Array.from({ length: M + 1 }, (_, j) => across(r, j / M)),
      ),
      [BRIDGE_SOFFIT[0] * k, BRIDGE_SOFFIT[1] * k, BRIDGE_SOFFIT[2] * k],
    );
  }
  // the abutments: from the ground to the springing, stained like the cut walls
  for (const i of [0, N])
    weatheredFace(
      p.conc,
      Array.from({ length: 2 * M + 1 }, (_, j) => {
        const [x, y, z] = across(i, j / (2 * M));
        return { x, z, bot: field.ground(x, z) - 0.5, top: y + 0.02 };
      }),
      RETAIN,
      WALL_RAIN,
    );
  f.forEach((q, n) => {
    const own = n === 0 ? A : B;
    const far = n === 0 ? B : A;
    // the coursed face over the arch, up to the deck's level (the parapet on it is the deck's)
    p.stone.wall(
      own.map((a, i) => ({
        x: a.x,
        z: a.z,
        bot: a.y - archDepth(def, i / N),
        top: a.y,
      })),
      stone,
    );
    // out of the structure: away from the other fascia
    const out = (i: number): [number, number] => {
      const dx = own[i].x - far[i].x;
      const dz = own[i].z - far[i].z;
      const l = Math.hypot(dx, dz) || 1;
      return [dx / l, dz / l];
    };
    // the ring: upright stones side by side along the arch's edge
    const len = Math.abs(q.a1 - q.a0);
    const stones = Math.max(1, Math.round(len / ARCH_STONE));
    for (let k = 0; k < stones; k++) {
      const u = (k + 0.5) / stones;
      const a = archPoint(net, q, u);
      const bot = a.y - archDepth(def, u) - 0.03;
      const c = tone(k, 2 + n, ARCH_RING_TONE);
      p.stone.box(
        a.x,
        a.z,
        a.tx,
        a.tz,
        len / stones / 2 - 0.012,
        ARCH_RING_OUT,
        bot,
        bot + ARCH_RING_H,
        [stone[0] * c, stone[1] * c, stone[2] * c],
      );
    }
    if (!def.plates) return;
    // the plates, read by the drivers running in under this fascia: their lanes are the right half of the opening
    const [ox, oz] = out(mid);
    const right =
      (own[N].x - own[0].x) * oz - (own[N].z - own[0].z) * ox > 0 ? 1 : -1;
    const plate = (
      tex: ReturnType<typeof clearancePlateTexture>,
      u: number,
      w: number,
      h: number,
    ) => {
      const a = archPoint(net, q, u);
      // (square to the fascia where it hangs: a skewed bridge's face is not square to the roads under it)
      const sg = a.tz * ox - a.tx * oz > 0 ? 1 : -1;
      const nx = a.tz * sg;
      const nz = -a.tx * sg;
      parts.plates.add(
        tex,
        a.x + nx * ARCH_PLATE_OFF,
        a.y - archDepth(def, u) + ARCH_PLATE_UP,
        a.z + nz * ARCH_PLATE_OFF,
        nx,
        nz,
        w,
        h,
      );
    };
    plate(
      clearancePlateTexture(def.plates.crown),
      0.5 + 0.06 * right,
      0.96,
      0.6,
    );
    plate(clearancePlateTexture(def.plates.side), 0.5 + 0.4 * right, 0.96, 0.6);
    if (def.plates.name)
      plate(namePlateTexture(def.plates.name), 0.5 - 0.1 * right, 2.2, 0.55);
  });
}

/**
 * The deck between two ways of one structure side by side (`Network.deckPairs`, a divided street's two carriageways):
 * top from foot to foot, soffit between the fascia lines, built once per pair.
 */
export function pairSlabs(net: Network, w: Way, parts: Parts): void {
  if (net.bridgeOf(w)) return;
  for (const pr of net.deckPairs) {
    if (pr.w !== w || w.index > pr.other.index) continue;
    const o = pr.other;
    const back = net.deckPairs.find((q) => q.w === o && q.other === w);
    if (!back) continue;
    const sg = pr.side === 0 ? 1 : -1;
    const sgO = back.side === 0 ? 1 : -1;
    const footW = pr.side === 0 ? w.sec.footL : w.sec.footR;
    const footO = back.side === 0 ? o.sec.footL : o.sec.footR;
    const top: [number, number, number][][] = [];
    const bot: [number, number, number][][] = [];
    for (const s of rowsBetween(w, pr.from, pr.to)) {
      const fr = frameAt(w, s);
      if (w.st[fr.i] !== ST_DECK) continue;
      // (the other way's nearest point on its deck)
      let bj = -1;
      let bd = Infinity;
      for (let j = 0; j < o.al.n; j++) {
        const d = Math.hypot(o.al.x[j] - fr.x, o.al.z[j] - fr.z);
        if (d < bd) {
          bd = d;
          bj = j;
        }
      }
      if (bj < 0 || o.st[bj] !== ST_DECK) continue;
      const fo = frameAt(o, o.al.s[bj]);
      const yW = net.surfaceAt(w, fr.i, fr.f, sg * footW);
      const yO = net.surfaceAt(o, fo.i, fo.f, sgO * footO);
      const [ax, az] = lat(fr, sg * footW);
      const [bx, bz] = lat(fo, sgO * footO);
      const [cx, cz] = lat(fr, sg * (footW + PARAPET_OUT));
      const [dx, dz] = lat(fo, sgO * (footO + PARAPET_OUT));
      top.push([
        [ax, yW, az],
        [bx, yO, bz],
      ]);
      bot.push([
        [cx, yW - DECK_DEPTH, cz],
        [dx, yO - DECK_DEPTH, dz],
      ]);
    }
    if (top.length < 2) continue;
    const p = parts.at(top[0][0][0], top[0][0][2]);
    // (one roadbed: the pavement between them is the paved gore wedge, `Network.gores`; the slab under it only)
    // (an arch bridge's vault is its underside, `stoneArch`)
    const vault =
      !!archSidesOf(net, undefined, w) || !!archSidesOf(net, undefined, o);
    for (const rows of [
      ...(sharesDeck(w, o) ? [] : [top]),
      ...(vault ? [] : [bot]),
    ]) {
      p.conc.grid(rows, CONC);
      p.conc.grid(
        rows.map((r) => [r[1], r[0]]),
        CONC,
      );
    }
  }
}
