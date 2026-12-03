import { DoubleSide, Group, MeshStandardMaterial } from 'three';
import { chainLinkTexture } from '../engine/structure-textures';
import {
  Builder,
  bridgeMaterials,
  railing,
  STONE,
  type Row,
} from './bridge-mesh';
import { SLAB_T } from './portals';
import { newRoadQuery } from './road';
import { newPathQuery } from './real-data';
import { newWallQuery } from './retaining-walls';
import {
  APPROACH_WALL,
  CUT_RISE,
  CUT_SETBACK,
  cutShape,
  UNDERPASS_WALL,
} from './terrain-gen';
import { CUT_MIN_H } from './cut-wall-colliders';
import type { World } from './world';
import { inArea, ptsInArea, wayInArea, type MeshArea } from './mesh-area';

/**
 * Retaining walls of the sheer cuts (RoadDef.cutWalls): wherever the land beside the stage road - or beside
 * a mainline carriageway of the divided highway (the far side of a sunken parkway) - is much higher than
 * the road, the terrain carve stays level out to a wall line and rises sheer; this mesh is the stone face
 * standing on that line, with a coping slab covering the gap to the land behind it and a steel railing on
 * top (the 1930s parkway look: coursed stone, picket railing). One mesh per run of road, both sides.
 */

const STEP = 2;
/** Street kinds that get walled overpass approaches. */
const STREETS = new Set([
  'primary',
  'secondary',
  'tertiary',
  'unclassified',
  'residential',
  'living_street',
  'service',
]);
const MIN_H = CUT_MIN_H;
/** A carriageway's cut wall row with a surveyed wall this close behind its face is left to the survey (m). */
const SURVEY_NEAR = 3;
/**
 * A surveyed wall with its line this far under a street ribbon (m) is a street crossing it: no wall there. Streets sit
 * up to half a metre off the real kerb: a wall along a street's edge is built, the ribbon covers its first centimetres.
 */
const ROAD_OVER_WALL = 0.7;
/** Underpass wall lines run this far past the ends of their way (m): a small overlap at the mitred joints. */
const WALL_EXT = 0.3;
/** Longest piece of one mesh (m of road). */
const PIECE = 120;
/** Chain-link fence on a concrete wall: height (m), post spacing (m), mesh texture repeat (m). */
const FENCE_H = 2.2;
const POST_GAP = 3;
const MESH_TS = 1.6;
const CONC: [number, number, number] = [0.8, 0.78, 0.75];
const STEEL: [number, number, number] = [0.52, 0.54, 0.55];

let fenceMaterial: MeshStandardMaterial | undefined;
/** The chain-link mesh (alpha-tested texture, both sides): shared with the v2 walls (world/v2/mesh.ts). */
export function chainLinkMaterial(): MeshStandardMaterial {
  return (fenceMaterial ??= new MeshStandardMaterial({
    map: chainLinkTexture(),
    transparent: true,
    alphaTest: 0.35,
    roughness: 0.6,
    metalness: 0.4,
    side: DoubleSide,
    // One pass (a flat mesh): see world/road-markings.ts.
    forceSinglePass: true,
  }));
}

/** The concrete builder's texture repeat (m): `new Builder(CONC_TS)`. */
const CONC_TS = 4;

/** Hash of an integer to 0..1. */
function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * A weathered concrete face (`cutWalls.weathered`): the plain concrete wall, in 0.5 m columns and height bands so the
 * vertex colours can carry the dirt - dark rain streaks running down from the coping (one length and strength per
 * column), a damp dark band along the foot with green-grey moss in patches, the odd lighter repaired panel.
 */
export function weatheredFace(
  b: Builder,
  pts: { x: number; z: number; bot: number; top: number }[],
  // (old cast concrete bleached pale and warm by the sun: brighter than the new wall's grey)
  base: readonly [number, number, number] = [
    CONC[0] * 1.28,
    CONC[1] * 1.22,
    CONC[2] * 1.1,
  ],
  // (rain streaks in metres down from the coping, the same on a low wall as on a tall one: their length, how much
  // darker they start and the share of columns with one; left out, they reach a share of each column's height)
  rain?: {
    reach: readonly [number, number];
    dark: readonly [number, number];
    share: number;
  },
): void {
  // columns every ~0.5 m between the row points
  const cols: { x: number; z: number; bot: number; top: number; u: number }[] =
    [];
  let len = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    const L = Math.hypot(q.x - p.x, q.z - p.z);
    const n = Math.max(1, Math.round(L / 0.5));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      cols.push({
        x: p.x + (q.x - p.x) * t,
        z: p.z + (q.z - p.z) * t,
        bot: p.bot + (q.bot - p.bot) * t,
        top: p.top + (q.top - p.top) * t,
        u: len + L * t,
      });
    }
    len += L;
  }
  const last = pts[pts.length - 1];
  cols.push({ ...last, u: len });
  // the joints between the cast panels (every PANEL m): a thin dark line, three columns each
  const PANEL = 2.5;
  const all: ((typeof cols)[number] & { joint?: boolean })[] = [];
  for (let i = 0; i < cols.length; i++) {
    all.push(cols[i]);
    const p = cols[i];
    const q = cols[i + 1];
    if (!q) break;
    const j = Math.ceil(p.u / PANEL) * PANEL;
    if (j - 0.04 <= p.u || j + 0.04 >= q.u) continue;
    for (const [du, joint] of [
      [-0.03, false],
      [0, true],
      [0.03, false],
    ] as const) {
      const t = (j + du - p.u) / (q.u - p.u);
      all.push({
        x: p.x + (q.x - p.x) * t,
        z: p.z + (q.z - p.z) * t,
        bot: p.bot + (q.bot - p.bot) * t,
        top: p.top + (q.top - p.top) * t,
        u: j + du,
        joint,
      });
    }
  }
  // heights as fractions down from the top (streaks) and up from the foot (damp)
  const fr = [0, 0.04, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 1];
  // (rain in metres: the bands at fixed depths below the coping and heights over the foot, as fractions per column)
  const DOWN = [0, 0.15, 0.4, 0.8, 1.3, 2, 2.9, 4];
  const UP = [0.9, 0.45, 0];
  const v0 = b.pos.length / 3;
  for (const c of all) {
    const ci = Math.floor(c.u / 0.5);
    const H = Math.max(1e-3, c.top - c.bot);
    const rows = rain
      ? [
          ...DOWN.map((m) => Math.min(m / H, Math.max(0, 1 - UP[0] / H))),
          ...UP.map((m) => Math.max(0, 1 - m / H)),
        ]
      : fr;
    const streak = rain
      ? hash01(ci) < rain.share
        ? rain.dark[0] + (rain.dark[1] - rain.dark[0]) * hash01(ci + 0.5)
        : 0
      : hash01(ci) < 0.8
        ? 0.3 + 0.45 * hash01(ci + 0.5)
        : 0;
    const reach = rain
      ? Math.min(
          0.85,
          (rain.reach[0] + (rain.reach[1] - rain.reach[0]) * hash01(ci * 3.7)) /
            H,
        )
      : 0.3 + 0.65 * hash01(ci * 3.7);
    const panel = Math.floor(c.u / 4);
    const repaired = hash01(panel * 9.1) < 0.12 ? 0.06 : 0;
    const moss = Math.max(0, Math.sin(c.u * 0.7 + 2 * hash01(panel)) - 0.3);
    for (const f of rows) {
      const y = c.top - (c.top - c.bot) * f;
      const fromFoot = y - c.bot;
      let k = (1 + repaired) * (c.joint ? 0.4 : 1);
      if (f < reach) k -= streak * (1 - f / reach);
      const damp = 1 - Math.min(1, fromFoot / 0.9);
      k -= 0.32 * damp;
      const col: [number, number, number] = [
        base[0] * k * (1 - 0.12 * moss * damp),
        base[1] * k * (1 - 0.02 * moss * damp),
        base[2] * k * (1 - 0.16 * moss * damp),
      ];
      b.pos.push(c.x, y, c.z);
      b.col.push(...col);
      b.uv.push(c.u / CONC_TS, y / CONC_TS);
    }
  }
  const n = rain ? DOWN.length + UP.length : fr.length;
  for (let i = 0; i < all.length - 1; i++)
    for (let j = 0; j < n - 1; j++) {
      const a = v0 + i * n + j;
      const c = v0 + (i + 1) * n + j;
      b.idx.push(a, c, c + 1, a, c + 1, a + 1);
    }
}

interface WallRow {
  /** Road centre + tangent. */
  x: number;
  z: number;
  y: number;
  tx: number;
  tz: number;
  d: number;
  /** Lateral offset of the wall face from the centre (signed). */
  lat: number;
  /** Lateral offset of the back of the coping walk (behind the terrain's rise, signed). */
  back: number;
  /** Height of the land behind the wall. */
  top: number;
  /** Concrete wall + chain-link fence instead of stone + railing. */
  concrete: boolean;
  /** A railing / fence on top (the parkway's own walls; not the underpass walls: the road above is a plain wall top). */
  fence: boolean;
}

/** A road the walls follow: the stage road or a carriageway path. */
interface Line {
  length: number;
  /** The path this line runs beside (none = the stage road). */
  path?: number;
  at(d: number): {
    x: number;
    z: number;
    y: number;
    tx: number;
    tz: number;
    hw: number;
  };
  /** No wall here (a bridge span). */
  skip(d: number): boolean;
  /** 0..1 how sheer the cut is at (x, z) with the land `rise` m above the road. */
  weight(x: number, z: number, rise: number, d: number): number;
  /** Wall line beyond the road edge (m). */
  offset: number;
  /** The wall at `d` (point x, z) is concrete + chain-link. */
  concrete(d: number, x: number, z: number): boolean;
  /** No railing / fence on top of this line's walls (underpass trenches). */
  noFence?: boolean;
  /** The wall face stands at a constant offset from the road edge (underpass trenches: a straight wall, never re-fitted to the land). */
  straight?: boolean;
}

export function* cutWallMeshJob(
  world: World,
  area?: MeshArea,
): Generator<void, Group | undefined> {
  const def = world.map.road;
  const cw = def.cutWalls;
  if (!cw) return undefined;
  const road = world.road;
  const gen = world.gen;
  const net = gen.paths;
  const group = new Group();
  group.name = 'cut-walls';
  const mats = bridgeMaterials();
  const concreteFrom = cw.concreteFrom ?? Infinity;
  const rq = newRoadQuery();

  // A wall under a deck stops below its soffit: its top (and the coping walk) must never come up through the road above.
  const dq = newPathQuery();
  const oq = newPathQuery();
  const soffitAt = (x: number, z: number): number => {
    let y = Infinity;
    const stage = gen.deckHeightAt(x, z);
    if (!Number.isNaN(stage)) y = stage - 0.3;
    if (net) {
      net.query(x, z, dq, 'tarmac', (qi) => !!net.paths[qi].bridge);
      if (dq.found && dq.distance <= dq.halfWidth + 1)
        y = Math.min(y, gen.pathHeight(dq.path, dq.along) - 0.3);
    }
    return y;
  };
  // Beside the parkway (the stage road or a carriageway, within its verge + cut-wall zone) an underpass wall never
  // stands above that road: the land higher up behind is the parkway's own cut, not the trench's.
  const wq = newRoadQuery();
  const sq = newWallQuery();
  const cq = newPathQuery();
  const zone = def.shoulder + cw.offset + CUT_SETBACK + 2;
  const parkwayCap = (x: number, z: number): number => {
    let y = Infinity;
    road.query(x, z, wq);
    if (wq.found && wq.distance <= wq.halfWidth + zone)
      y = road.at(wq.along).y + 0.2;
    if (net) {
      net.query(
        x,
        z,
        cq,
        'tarmac',
        (qi) => gen.isCarriageway(qi) || gen.isCarriagewayDeck(qi),
      );
      if (cq.found && cq.distance <= cq.halfWidth + zone)
        y = Math.min(y, gen.pathHeight(cq.path, cq.along) + 0.2);
    }
    return y;
  };

  // A paved road (street, ramp, carriageway) at height `y` under (x, z): no fence there.
  const fq = newPathQuery();
  const onStreet = (x: number, z: number, y: number): boolean => {
    if (!net) return false;
    net.query(x, z, fq, 'tarmac');
    return (
      fq.found &&
      fq.distance < net.halfWidthAt(fq.path, fq.along) &&
      Math.abs(gen.pathHeight(fq.path, fq.along) - y) < 1
    );
  };

  const build = (rows: WallRow[]): void => {
    if (rows.length < 2) return;
    const stone = new Builder(2);
    const conc = new Builder(CONC_TS);
    const metal = new Builder(1);
    const mesh = new Builder(MESH_TS);
    const concrete = rows[0].concrete;
    const at = (r: WallRow, l: number) => ({
      x: r.x + r.tz * l,
      z: r.z - r.tx * l,
    });
    // Face: from just below the road surface up to the land.
    if (concrete && cw.weathered)
      weatheredFace(
        conc,
        rows.map((r) => ({ ...at(r, r.lat), bot: r.y - 0.2, top: r.top })),
      );
    else
      (concrete ? conc : stone).wall(
        rows.map((r) => ({ ...at(r, r.lat), bot: r.y - 0.2, top: r.top })),
        concrete ? CONC : STONE,
      );
    // Coping: a concrete walk from the face to behind the sheer rise (the sidewalk behind the railing).
    const v0 = conc.pos.length / 3;
    for (const r of rows) {
      for (const l of [r.lat, r.back]) {
        const p = at(r, l);
        // (just under the paving where a junction plaza paves over the wall top: the two fought along its edge)
        const ph =
          gen.plazas.empty || !gen.plazas.inside(p.x, p.z)
            ? undefined
            : gen.plazas.height(p.x, p.z);
        conc.pos.push(
          p.x,
          ph === undefined ? r.top + 0.02 : Math.min(r.top + 0.02, ph - 0.03),
          p.z,
        );
        conc.col.push(0.76, 0.75, 0.72);
        conc.uv.push(l / 4, r.d / 4);
      }
    }
    for (let i = 0; i < rows.length - 1; i++) {
      const p = v0 + i * 2;
      conc.idx.push(p, p + 2, p + 3, p, p + 3, p + 1);
    }
    // Close both ends of the run from the face back into the land: the face and the coping walk stop in mid-air
    // where the cut weight drops, which left a dark slot under the walk's end.
    for (const r of [rows[0], rows[rows.length - 1]]) {
      const f = at(r, r.lat);
      const b = at(r, r.back);
      (concrete ? conc : stone).wall(
        [
          { ...f, bot: r.y - 0.2, top: r.top },
          { ...b, bot: gen.height(b.x, b.z) - 1, top: r.top },
        ],
        concrete ? CONC : STONE,
      );
    }
    // Coping course along the face edge (0.4 m wide, 0.12 m proud of the walk).
    const cr: Row[] = rows.map((r) => {
      const p = at(r, r.lat + Math.sign(r.lat) * 0.2);
      return { x: p.x, y: r.top, z: p.z, tx: r.tx, tz: r.tz, d: r.d, hw: 0 };
    });
    const sgn = Math.sign(rows[0].lat);
    const cope = concrete ? conc : stone;
    const copeCol = concrete ? CONC : STONE;
    cope.strip(cr, [-sgn * 0.2, 0, 0], [-sgn * 0.2, 0.14, 0], copeCol);
    cope.strip(
      cr,
      [-sgn * 0.2, 0.14, 0],
      [sgn * 0.2, 0.14, 0],
      [0.9, 0.88, 0.84],
      false,
    );
    cope.strip(cr, [sgn * 0.2, 0.14, 0], [sgn * 0.2, 0, 0], copeCol);
    // Railing / fence on the coping (set back 0.3 m from the face), on walls a driver can see over the parapet of.
    // One railing per run of consecutive fenced rows: filtering them into one list drew a single railing straight
    // across every gap (the rim fence ran over the junction plaza on top of a portal slab).
    const runs: WallRow[][] = [[]];
    for (const r of rows) {
      if (r.fence && r.top - r.y >= 1.4) runs[runs.length - 1].push(r);
      else if (runs[runs.length - 1].length) runs.push([]);
    }
    for (const high of runs) {
      if (high.length < 2) continue;
      const rr: Row[] = high.map((r) => {
        const l = r.lat + Math.sign(r.lat) * 0.3;
        const p = at(r, l);
        return { x: p.x, y: r.top, z: p.z, tx: r.tx, tz: r.tz, d: r.d, hw: 0 };
      });
      if (concrete) {
        // The mesh, a top rail and a post every 3 m (galvanised steel).
        const top = 0.14 + FENCE_H;
        mesh.strip(rr, [0, 0.14, 0], [0, top, 0], [1, 1, 1]);
        metal.strip(rr, [0, top, 0], [0, top + 0.05, 0], STEEL);
        let next = rr[0].d;
        for (const r of rr) {
          if (r.d < next) continue;
          next = r.d + POST_GAP;
          metal.box(
            r.x,
            r.z,
            r.tx,
            r.tz,
            0.05,
            0.05,
            r.y + 0.1,
            r.y + top + 0.05,
            STEEL,
          );
        }
      } else railing(metal, rr, 0, 0.02, 0);
    }
    if (!stone.empty()) group.add(stone.build(mats.stone));
    if (!conc.empty()) group.add(conc.build(mats.concrete));
    if (!metal.empty()) group.add(metal.build(mats.metal));
    if (!mesh.empty()) {
      const m = mesh.build(chainLinkMaterial());
      m.castShadow = false;
      group.add(m);
    }
  };

  interface FillRow {
    x: number;
    z: number;
    y: number;
    tx: number;
    tz: number;
    d: number;
    lat: number;
    bot: number;
  }
  /** One run of a retaining wall under the road edge: face and cap (no fence). */
  const buildFill = (rows: FillRow[]): void => {
    if (rows.length < 2) return;
    const conc = new Builder(4);
    const at = (r: FillRow, l: number) => ({
      x: r.x + r.tz * l,
      z: r.z - r.tx * l,
    });
    const sgn = Math.sign(rows[0].lat);
    // Face: from the foot (below the land) up to the sidewalk level.
    conc.wall(
      rows.map((r) => ({ ...at(r, r.lat), bot: r.bot, top: r.y + 0.14 })),
      CONC,
    );
    // Cap: a 0.4 m concrete course on the face line.
    const cr: Row[] = rows.map((r) => {
      const p = at(r, r.lat - sgn * 0.2);
      return {
        x: p.x,
        y: r.y + 0.14,
        z: p.z,
        tx: r.tx,
        tz: r.tz,
        d: r.d,
        hw: 0,
      };
    });
    conc.strip(
      cr,
      [-sgn * 0.2, 0, 0],
      [sgn * 0.2, 0, 0],
      [0.9, 0.88, 0.84],
      false,
    );
    // Square ends: the wall stops with a flat end face 0.4 m deep (a one-sided strip showed its open back as a slanted sliver
    // where the approach street meets the land).
    for (const r of [rows[0], rows[rows.length - 1]]) {
      const f = at(r, r.lat);
      const b = at(r, r.lat - sgn * 0.4);
      const top = r.y + 0.14;
      conc.wall(
        [
          { ...f, bot: r.bot, top },
          { ...b, bot: r.bot, top },
        ],
        CONC,
      );
    }
    group.add(conc.build(mats.concrete));
  };

  const lines: Line[] = [
    {
      length: road.length,
      at: (d) => {
        const s = road.at(d);
        return { x: s.x, z: s.z, y: s.y, tx: s.tx, tz: s.tz, hw: s.halfWidth };
      },
      skip: (d) => !!road.bridgeAt(d),
      weight: (x, z, rise, d) => gen.cutWeightAt(x, z, rise, d, road.at(d).y),
      offset: def.shoulder + cw.offset,
      concrete: (d) => d >= concreteFrom,
    },
  ];
  if (net) {
    const pa = { x: 0, z: 0 };
    const pb = { x: 0, z: 0 };
    net.paths.forEach((_p, pi) => {
      const under = gen.isUnderpass(pi);
      if (!gen.isCarriageway(pi) && !gen.isCarriagewayDeck(pi) && !under)
        return;
      const L = net.lengths[pi];
      if (L < 8) return;
      // Direction of the underpass way that continues each end (start, end), pointing the same way as this one.
      const joint: ([number, number] | undefined)[] = [undefined, undefined];
      if (under)
        for (const [ei, at] of [
          [0, 0],
          [1, L],
        ] as const) {
          net.pointAt(pi, at, pa);
          net.paths.forEach((_q, qi) => {
            if (qi === pi || !gen.isUnderpass(qi)) return;
            const QL = net.lengths[qi];
            for (const qEnd of [false, true]) {
              net.pointAt(qi, qEnd ? QL : 0, pb);
              if (Math.hypot(pb.x - pa.x, pb.z - pa.z) > 0.5) continue;
              const c = { x: 0, z: 0 };
              net.pointAt(qi, qEnd ? QL - 3 : 3, c);
              // Away from the joint along q; flip so it continues this way's direction.
              let dx = c.x - pb.x;
              let dz = c.z - pb.z;
              if (ei === 0) [dx, dz] = [-dx, -dz];
              const n = Math.hypot(dx, dz) || 1;
              joint[ei] = [dx / n, dz / n];
            }
          });
        }
      lines.push({
        length: L,
        path: pi,
        at: (d) => {
          net.pointAt(pi, Math.max(0, d - 1.5), pa);
          net.pointAt(pi, Math.min(L, d + 1.5), pb);
          const tl = Math.hypot(pb.x - pa.x, pb.z - pa.z) || 1;
          let tx = (pb.x - pa.x) / tl;
          let tz = (pb.z - pa.z) / tl;
          // At a joint with the next way of the street the end is mitred to the mean direction: both walls end on
          // one face point (square ends left a slot / a fin at every bend).
          const j = d >= L - 1.5 ? joint[1] : d <= 1.5 ? joint[0] : undefined;
          if (j) {
            const k =
              1 - Math.min(1, Math.max(0, d >= L - 1.5 ? L - d : d) / 1.5);
            tx += (j[0] - tx) * 0.5 * k;
            tz += (j[1] - tz) * 0.5 * k;
            const n = Math.hypot(tx, tz) || 1;
            tx /= n;
            tz /= n;
          }
          net.pointAt(pi, d, pa);
          // Past an end (underpass lines overrun their way by WALL_EXT): along the end tangent.
          const over = d < 0 ? d : d > L ? d - L : 0;
          return {
            x: pa.x + tx * over,
            z: pa.z + tz * over,
            y: gen.pathHeight(pi, Math.min(L, Math.max(0, d))),
            tx,
            tz,
            hw: net.halfWidthAt(pi, d),
          };
        },
        skip: () => false,
        weight: (x, z, rise) => gen.pathCutWeightAt(x, z, rise, pi),
        offset: under ? UNDERPASS_WALL : cw.offset,
        noFence: under,
        straight: under,
        // An underpass street has concrete walls (NYC style); a carriageway path follows the stage road's style
        // where it runs beside it.
        concrete: (_d, x, z) =>
          under ||
          (road.query(x, z, rq).found &&
            rq.distance < 60 &&
            rq.along >= concreteFrom),
      });
    });
  }

  for (const line of lines) {
    const shape = cutShape(line.path === undefined ? cw.solid : undefined);
    for (const side of [1, -1] as const) {
      let rows: WallRow[] = [];
      let gap = 0;
      // Underpass walls overrun their way's ends: at a joint the next way's wall starts at another angle, square ends
      // left a wedge-shaped slot in the wall.
      const ext = line.straight ? WALL_EXT : 0;
      const last = line.length + ext;
      for (let d0 = -ext; d0 < last + STEP - 1e-6; d0 += STEP) {
        // The last sample is always the line's end (2 m steps stopped up to 2 m short: a slot at every joint).
        const d = Math.min(d0, last);
        const s = line.at(d);
        if (area && !inArea(area, s.x, s.z, s.x, s.z, 40)) {
          build(rows);
          rows = [];
          continue;
        }
        let top = NaN;
        let lat = side * (s.hw + line.offset - 0.05);
        let back = lat + side * (shape.setback + shape.rise + shape.over);
        // A carriageway's cut wall gives way to a surveyed wall standing there (one wall, the real line).
        const surveyed =
          line.path !== undefined &&
          !!gen.walls?.query(
            s.x + s.tz * (lat + side * 1.5),
            s.z - s.tx * (lat + side * 1.5),
            SURVEY_NEAR,
            sq,
          ).found;
        if (!line.skip(d) && !surveyed) {
          const lq =
            lat + side * (shape.setback + shape.rise + shape.over + 0.1);
          const qx = s.x + s.tz * lq;
          const qz = s.z - s.tx * lq;
          const h = gen.height(qx, qz);
          // Only where the cut is really sheer (not at a side road's mouth, where the embankment stays gentle).
          const w = line.weight(s.x + s.tz * lat, s.z - s.tx * lat, h - s.y, d);
          if (h - s.y > MIN_H && w > 0.6) {
            // Under a deck: below its soffit (checked on the face line and on the coping walk behind it).
            // The highest land just behind the wall (a fill rising towards an abutment beyond the coping walk showed
            // as a rock edge over a wall that stopped at the nearer, lower land).
            let land = h;
            if (line.straight)
              for (const extra of [2, 4]) {
                const l2 = lq + side * extra;
                land = Math.max(
                  land,
                  Math.min(
                    gen.height(s.x + s.tz * l2, s.z - s.tx * l2),
                    soffitAt(s.x + s.tz * l2, s.z - s.tx * l2),
                  ),
                );
              }
            top = Math.min(
              land,
              soffitAt(s.x + s.tz * lat, s.z - s.tx * lat),
              soffitAt(s.x + s.tz * lq, s.z - s.tx * lq),
            );
            if (line.straight)
              top = Math.min(
                top,
                parkwayCap(s.x + s.tz * lat, s.z - s.tx * lat),
              );
            // Under a portal slab: below its soffit (the coping stood up through the street / junction box on top).
            const ph = gen.portals.at(s.x + s.tz * lat, s.z - s.tx * lat);
            if (
              ph &&
              ph.outside === 0 &&
              ph.lateral <= ph.latL + 1 &&
              ph.lateral >= ph.latR - 1
            )
              top = Math.min(top, ph.top - SLAB_T);
            // The face stands well in front of where the land actually rises - the mesh smears a
            // step over a cell, and a street at the rim overlapping the carriageway's edge can pull the step closer
            // than the wall line - never closer to the road than the verge.
            for (
              let l = s.hw + 0.3;
              !line.straight && l < Math.abs(lq) + 1;
              l += 0.25
            ) {
              const hx = gen.height(
                s.x + s.tz * l * side,
                s.z - s.tx * l * side,
              );
              if (hx - s.y > 0.8) {
                // The smear of a step covers the cell before it too (the grid is not aligned to the road).
                lat = side * Math.max(s.hw + 0.3, l - shape.margin);
                back = side * (l + shape.rise + shape.over);
                break;
              }
            }
          }
        }
        // Never on another road: a ramp merging beside the parkway, a street at a junction mouth (the fence stood
        // across the merge lane).
        if (!Number.isNaN(top) && net) {
          const fx = s.x + s.tz * lat;
          const fz = s.z - s.tx * lat;
          net.query(
            fx,
            fz,
            oq,
            'tarmac',
            (qi) => qi !== line.path && !net.paths[qi].bridge,
          );
          if (
            oq.found &&
            oq.distance <= oq.halfWidth + 0.3 &&
            Math.abs(gen.pathHeight(oq.path, oq.along) - s.y) < 2
          )
            top = NaN;
          // ... nor on the stage road / its shoulder (an underpass wall's end reached into the parkway's edge).
          if (line.path !== undefined && !Number.isNaN(top)) {
            road.query(fx, fz, wq);
            if (
              wq.found &&
              !road.bridgeAt(wq.along) &&
              wq.distance <= wq.halfWidth + def.shoulder + 0.5
            )
              top = NaN;
          }
        }
        // A straight (underpass) wall does not open for a single sample that misses the test: hold the last top.
        if (Number.isNaN(top) && line.straight && rows.length && gap < 1) {
          gap++;
          top = Math.max(rows[rows.length - 1].top, s.y + MIN_H);
        } else if (!Number.isNaN(top)) gap = 0;
        const concrete = !Number.isNaN(top) && line.concrete(d, s.x, s.z);
        if (
          Number.isNaN(top) ||
          rows.length >= PIECE / STEP ||
          (rows.length && rows[0].concrete !== concrete)
        ) {
          const last = rows[rows.length - 1];
          const split =
            !Number.isNaN(top) && last && last.concrete === concrete;
          build(rows);
          // A piece boundary of a continuous wall: the next piece starts on the last row (no 2 m slot).
          rows = split ? [last] : [];
          if (Number.isNaN(top)) continue;
        }
        rows.push({
          x: s.x,
          z: s.z,
          y: s.y,
          tx: s.tx,
          tz: s.tz,
          d,
          lat,
          back,
          top,
          concrete,
          // (not where a junction plaza paves over the wall top: the street continues at grade there; never on a street
          // at the wall top's level - a fence keeps a street off the drop, it never stands on one)
          fence:
            !line.noFence &&
            cw.fence !== false &&
            !gen.plazas.inside(s.x + s.tz * lat, s.z - s.tx * lat, 1) &&
            !onStreet(
              s.x + s.tz * (lat + Math.sign(lat) * 0.3),
              s.z - s.tx * (lat + Math.sign(lat) * 0.3),
              top,
            ),
        });
        if (Math.round(d + ext) % 100 === 0) yield;
      }
      build(rows);
      yield;
    }
  }
  // Surveyed retaining walls (MapDef.retainingWalls): the face on the line, from the foot to the top of the terrain's
  // step (TerrainGenerator.applyWalls), the coping walk over the step behind it; the parkway's style where they stand.
  const walls = gen.walls;
  if (walls) {
    const p = { x: 0, z: 0, tx: 0, tz: 0 };
    const sideAt = (w: number, a: number): number => {
      const acc = walls.acc[w];
      let i = 0;
      while (i < acc.length - 2 && acc[i + 1] < a) i++;
      return walls.sides[w][i] || walls.sides[w][i + 1];
    };
    for (let w = 0; w < walls.length; w++) {
      if (!ptsInArea(area, walls.lines[w], 20)) continue;
      const acc = walls.acc[w];
      const L = acc[acc.length - 1];
      let rows: WallRow[] = [];
      for (let a0 = 0; a0 < L + STEP - 1e-6; a0 += STEP) {
        const a = Math.min(a0, L);
        walls.pointAt(w, a, p);
        const side = sideAt(w, a);
        const low = walls.valueAt(walls.lows[w], w, a);
        let top = walls.valueAt(walls.highs[w], w, a);
        const back = side * (CUT_SETBACK + CUT_RISE + 0.35);
        if (side) {
          const bx = p.x + p.tz * back;
          const bz = p.z - p.tx * back;
          top = Math.min(top, soffitAt(p.x, p.z), soffitAt(bx, bz));
          road.query(p.x, p.z, wq);
          // Not across a road (the line reaches a junction / the parkway's edge), nor where the stage road's own cut
          // wall already stands (a trench fill at the overlook): one wall, not two half a metre apart.
          const zone = def.shoulder + cw.offset + CUT_SETBACK + 2;
          if (
            (wq.found && wq.distance <= wq.halfWidth + def.shoulder) ||
            (wq.found &&
              wq.distance <= wq.halfWidth + zone &&
              gen.cutWeightAt(
                p.x,
                p.z,
                gen.naturalHeight(p.x, p.z, false) - wq.height,
                wq.along,
                wq.height,
              ) > 0.6) ||
            (net &&
              net.query(p.x, p.z, oq, 'tarmac', (qi) => !net.paths[qi].bridge)
                .found &&
              oq.distance <= oq.halfWidth - ROAD_OVER_WALL)
          )
            top = NaN;
        }
        if (!side || !(top - low > MIN_H)) {
          build(rows);
          rows = [];
          continue;
        }
        road.query(p.x, p.z, rq);
        rows.push({
          x: p.x,
          z: p.z,
          y: low,
          tx: p.tx,
          tz: p.tz,
          d: a,
          lat: side * 0.001,
          back,
          top,
          concrete: rq.found && rq.distance < 120 && rq.along >= concreteFrom,
          fence: !onStreet(
            p.x + p.tz * side * 0.3,
            p.z - p.tx * side * 0.3,
            top,
          ),
        });
        if (rows.length >= PIECE / STEP) {
          const last = rows[rows.length - 1];
          build(rows);
          rows = [last];
        }
      }
      build(rows);
      yield;
    }
  }
  // Overpass approaches: the streets within APPROACH_LEN m of an overpass deck end climb on a fill held by a concrete
  // retaining wall on each side (sheer terrain drop beyond APPROACH_WALL, see TerrainGenerator.carvePaths).
  if (net && gen.approaches.length) {
    const pa = { x: 0, z: 0 };
    const pb = { x: 0, z: 0 };
    for (const [pi, p] of net.paths.entries()) {
      if (p.bridge || p.surface !== 'tarmac' || !STREETS.has(p.kind)) continue;
      const L = net.lengths[pi];
      if (!wayInArea(area, net, pi, 0, L, 20)) continue;
      // Skip streets that never come near a deck end.
      let near = false;
      for (let a = 0; a <= L && !near; a += 6) {
        net.pointAt(pi, a, pa);
        near = gen.approachWeightAt(pa.x, pa.z) > 0.3;
      }
      if (!near) continue;
      for (const side of [1, -1] as const) {
        let rows: FillRow[] = [];
        const flush = () => {
          buildFill(rows);
          rows = [];
        };
        for (let a = 0; a <= L; a += STEP) {
          net.pointAt(pi, Math.max(0, a - 1.5), pa);
          net.pointAt(pi, Math.min(L, a + 1.5), pb);
          const tl = Math.hypot(pb.x - pa.x, pb.z - pa.z) || 1;
          const tx = (pb.x - pa.x) / tl;
          const tz = (pb.z - pa.z) / tl;
          net.pointAt(pi, a, pa);
          const y = gen.pathHeight(pi, a);
          const lat = side * (net.halfWidthAt(pi, a) + APPROACH_WALL - 0.05);
          // Land just beyond the wall: the wall stands only where the road is well above it.
          const g = gen.height(
            pa.x + tz * (lat + side * 1.4),
            pa.z - tx * (lat + side * 1.4),
          );
          if (y - g < MIN_H || gen.approachWeightAt(pa.x, pa.z) < 0.3) {
            flush();
            continue;
          }
          rows.push({ x: pa.x, z: pa.z, y, tx, tz, d: a, lat, bot: g - 0.5 });
          if (rows.length >= PIECE / STEP) {
            const last = rows[rows.length - 1];
            flush();
            rows.push(last); // the next piece starts on the last row: no slot in the wall
          }
        }
        flush();
      }
      yield;
    }
  }
  return group.children.length ? group : undefined;
}
