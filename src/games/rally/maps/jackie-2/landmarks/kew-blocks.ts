import { Group, Matrix4, ShapeUtils, Vector2 } from 'three';
import { hash3 } from '../../../../../shared/rng';
import type { StaticCollider } from '../../../physics/types';
import type { BuildingDef } from '../../shared/types';
import type { Landmark } from '../../../world/landmarks';
import type { World } from '../../../world/world';
import { Bucket, Frame } from '../../ajvatovci/start-row/build/kit';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';
import network from '../network.json';
import shapes from './kew-shapes.json';
import {
  KEW_STYLES,
  type BlockStyle,
  type HouseStyle,
  type KewStyle,
} from './kew-styles';

/**
 * The buildings seen from the parkway at the Kew Gardens end, each from its own record: the city's 3-D building model
 * (NYC 3-D Building Model, 2014 survey: every wall and roof of the building, kew-shapes.json) dressed as in the drive
 * video (kew-styles.ts) - brick tinted per building, windows cut into the walls with reveals, sashes, sills, air
 * conditioners, string courses, cornices and copings, steel fire escapes, stacked balconies, glass curtain walls, and
 * Tudor houses with half-timbered gables under red tile roofs. They replace the footprint boxes under them.
 */

type V3 = [number, number, number];
type P2 = [number, number];

interface Shape {
  bin: number;
  address: string;
  /** NAVD88 height of the building's lowest ground point (m). */
  ground: number;
  /** Ground ring, flat x, z, h. */
  foot: number[];
  /** Min-area rectangle of the ring: centre x, z, long side, short side, direction of the long side (rad). */
  rect: number[];
  /** Wall / roof polygons, flat x, z, h (h above `ground`). */
  walls: number[][];
  roofs: number[][];
}

interface Building {
  shape: Shape;
  style: KewStyle;
  ring: P2[];
  /** Game height of the shape's h = 0. */
  base: number;
}

const SHAPES = shapes as Shape[];
/** Below the lowest ground point the walls reach this far down (the terrain under a building is not level). */
const FOOT = 2.5;
/** Window reveal depth (m). */
const REVEAL = 0.2;
/** Roof surface below the parapet top (m). */
const PARAPET = 0.7;

function ringOf(s: Shape): P2[] {
  const r: P2[] = [];
  for (let i = 0; i < s.foot.length; i += 3) r.push([s.foot[i], s.foot[i + 1]]);
  return r;
}

function inside(x: number, z: number, r: P2[]): boolean {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [x0, z0] = r[i];
    const [x1, z1] = r[j];
    if (z0 > z !== z1 > z && x < x0 + ((z - z0) * (x1 - x0)) / (z1 - z0))
      ins = !ins;
  }
  return ins;
}

function distToRing(x: number, z: number, r: P2[]): number {
  if (inside(x, z, r)) return 0;
  let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[j];
    const [bx, bz] = r[i];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z));
  }
  return best;
}

const BUILDINGS: { shape: Shape; style: KewStyle; ring: P2[] }[] =
  SHAPES.filter((s) => KEW_STYLES[s.bin]).map((s) => ({
    shape: s,
    style: KEW_STYLES[s.bin],
    ring: ringOf(s),
  }));

/**
 * The buildings by OCC_CELL m grid cell of their footprint's box grown by OCC_REACH: `occupies` runs for every scatter
 * candidate on the map, so it only tests the few buildings whose box is near the point.
 */
const OCC_CELL = 32;
const OCC_REACH = 4;
const occBox = BUILDINGS.map(({ ring }) => {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const [x, z] of ring) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  return [x0, x1, z0, z1];
});
const occGrid = new Map<string, number[]>();
occBox.forEach(([x0, x1, z0, z1], i) => {
  for (
    let cx = Math.floor((x0 - OCC_REACH) / OCC_CELL);
    cx <= Math.floor((x1 + OCC_REACH) / OCC_CELL);
    cx++
  )
    for (
      let cz = Math.floor((z0 - OCC_REACH) / OCC_CELL);
      cz <= Math.floor((z1 + OCC_REACH) / OCC_CELL);
      cz++
    ) {
      const k = `${cx},${cz}`;
      const list = occGrid.get(k);
      if (list) list.push(i);
      else occGrid.set(k, [i]);
    }
});

/** (x, z) lies within `margin` m of a Kew building's footprint. */
function occupied(x: number, z: number, margin: number): boolean {
  const near = (i: number) => {
    const [x0, x1, z0, z1] = occBox[i];
    return (
      x >= x0 - margin &&
      x <= x1 + margin &&
      z >= z0 - margin &&
      z <= z1 + margin &&
      distToRing(x, z, BUILDINGS[i].ring) <= margin
    );
  };
  if (margin > OCC_REACH) return BUILDINGS.some((_, i) => near(i));
  const list = occGrid.get(
    `${Math.floor(x / OCC_CELL)},${Math.floor(z / OCC_CELL)}`,
  );
  return !!list && list.some(near);
}

/** (x, z) lies inside a Kew building's footprint ring. */
function insideAny(x: number, z: number): boolean {
  const list = occGrid.get(
    `${Math.floor(x / OCC_CELL)},${Math.floor(z / OCC_CELL)}`,
  );
  if (!list) return false;
  for (const i of list) {
    const [x0, x1, z0, z1] = occBox[i];
    if (
      x >= x0 &&
      x <= x1 &&
      z >= z0 &&
      z <= z1 &&
      inside(x, z, BUILDINGS[i].ring)
    )
      return true;
  }
  return false;
}

/** The map's datum: game y = NAVD88 height - this (jackie-2/map.ts START_HEIGHT; the terrain is the same lidar). */
const DATUM = 32.9;

/** Game height of the survey's h = 0 (the building's lowest ground point). */
const baseOf = (s: Shape): number =>
  s.ground - DATUM + (KEW_STYLES[s.bin]?.lift ?? 0);

/** Bearing (deg, 0 = north, 90 = east) of a horizontal outward normal (x east, z south). */
const bearingOf = (nx: number, nz: number): number =>
  ((Math.atan2(nx, -nz) * 180) / Math.PI + 360) % 360;
const near = (a: number, b: number, tol: number): boolean =>
  Math.abs(((a - b + 540) % 360) - 180) <= tol;

// ---------------------------------------------------------------------------------------------------------------
// A wall plane: local frame x = along the wall (s), y = up (h above the building's 0), z = out of the wall.

interface Piece {
  /** Outline in (s, h). */
  pts: P2[];
  s0: number;
  s1: number;
  /** Highest bottom / lowest top over the piece (the band every window must fit in). */
  bot: number;
  top: number;
  /** Bottom on the ground (extended under it). */
  grounded: boolean;
}

interface Plane {
  nx: number;
  nz: number;
  bearing: number;
  /** World x, z of s = 0 on the plane. */
  ox: number;
  oz: number;
  pieces: Piece[];
  s0: number;
  s1: number;
  m: Matrix4;
}

function planesOf(s: Shape, base: number): Plane[] {
  const planes = new Map<string, Plane>();
  for (const w of s.walls) {
    const P: V3[] = [];
    for (let i = 0; i < w.length; i += 3) P.push([w[i], w[i + 1], w[i + 2]]);
    // Newell normal (x, h, z); the survey's walls wind outwards.
    let nx = 0;
    let nz = 0;
    for (let i = 0; i < P.length; i++) {
      const a = P[i];
      const c = P[(i + 1) % P.length];
      nx += (a[2] - c[2]) * (a[1] + c[1]);
      nz += (a[0] - c[0]) * (a[2] + c[2]);
    }
    const l = Math.hypot(nx, nz);
    if (l < 1e-6) continue;
    nx /= l;
    nz /= l;
    const off = P[0][0] * nx + P[0][1] * nz;
    const ang = Math.round(Math.atan2(nz, nx) * 90);
    const key = `${ang},${Math.round(off * 4)}`;
    let pl = planes.get(key);
    if (!pl) {
      // Local x = (nz, -nx) so that (x, y, z = n) is right-handed.
      const ox = P[0][0];
      const oz = P[0][1];
      const m = new Matrix4().set(
        nz,
        0,
        nx,
        ox,
        0,
        1,
        0,
        base,
        -nx,
        0,
        nz,
        oz,
        0,
        0,
        0,
        1,
      ); // fmt: skip
      pl = {
        nx,
        nz,
        bearing: bearingOf(nx, nz),
        ox,
        oz,
        pieces: [],
        s0: Infinity,
        s1: -Infinity,
        m,
      };
      planes.set(key, pl);
    }
    const pts: P2[] = P.map(([x, z, h]) => [
      (x - pl.ox) * pl.nz - (z - pl.oz) * pl.nx,
      h,
    ]);
    const ss = pts.map((p) => p[0]);
    const s0 = Math.min(...ss);
    const s1 = Math.max(...ss);
    if (s1 - s0 < 0.05) continue;
    // Bottom / top lines: the lowest / highest point at each end.
    const ends = (sv: number) => pts.filter((p) => Math.abs(p[0] - sv) < 0.02);
    const lo = (q: P2[]) => Math.min(...q.map((p) => p[1]));
    const hi = (q: P2[]) => Math.max(...q.map((p) => p[1]));
    const a = ends(s0);
    const b = ends(s1);
    const bot = Math.max(lo(a), lo(b));
    const top = Math.min(hi(a), hi(b));
    const grounded = Math.min(lo(a), lo(b)) < 3.5;
    const out: P2[] = grounded
      ? pts.map(([sv, h]) => [sv, h < bot + 0.3 && h < 3.5 ? -FOOT : h])
      : pts;
    pl.pieces.push({ pts: out, s0, s1, bot, top, grounded });
    pl.s0 = Math.min(pl.s0, s0);
    pl.s1 = Math.max(pl.s1, s1);
  }
  return [...planes.values()];
}

// ---------------------------------------------------------------------------------------------------------------
// Emit helpers (local plane coordinates, `m` = the plane matrix).

class Out {
  constructor(readonly f: Frame) {}

  /** Convex polygon facing `want` (local), UVs in metres from (x, y) or (x, z) for horizontal faces. */
  poly(
    key: MatKey,
    pts: V3[],
    color: string,
    want: V3,
    m: Matrix4,
    uv?: P2[],
  ): void {
    for (let i = 1; i + 1 < pts.length; i++) {
      const a = pts[0];
      let b = pts[i];
      let c = pts[i + 1];
      const ua = uv ? uv[0] : uvOf(a, want);
      let ub = uv ? uv[i] : uvOf(b, want);
      let uc = uv ? uv[i + 1] : uvOf(c, want);
      const n = cross(sub(b, a), sub(c, a));
      if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] < 0) {
        [b, c] = [c, b];
        [ub, uc] = [uc, ub];
      }
      this.f.tri(key, a, b, c, color, [ua, ub, uc], {
        matrix: m,
        rawUv: !!uv,
      });
    }
  }

  /** Front-facing rectangle (x0, y0)-(x1, y1) at depth z on the plane (trim seen only from outside). */
  face(
    key: MatKey,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z: number,
    color: string,
    m: Matrix4,
  ): void {
    this.poly(
      key,
      [
        [x0, y0, z],
        [x1, y0, z],
        [x1, y1, z],
        [x0, y1, z],
      ],
      color,
      [0, 0, 1],
      m,
    );
  }

  /** Box seen from the front only: front face and top (sills, ledges). */
  ledge(key: MatKey, a: V3, b: V3, color: string, m: Matrix4): void {
    this.face(key, a[0], a[1], b[0], b[1], b[2], color, m);
    this.poly(
      key,
      [
        [a[0], b[1], a[2]],
        [b[0], b[1], a[2]],
        [b[0], b[1], b[2]],
        [a[0], b[1], b[2]],
      ],
      color,
      [0, 1, 0],
      m,
    );
    this.poly(
      key,
      [
        [a[0], a[1], a[2]],
        [b[0], a[1], a[2]],
        [b[0], a[1], b[2]],
        [a[0], a[1], b[2]],
      ],
      color,
      [0, -1, 0],
      m,
    );
  }

  box(key: MatKey, a: V3, b: V3, color: string, m: Matrix4): void {
    this.f.box(key, a, b, color, { matrix: m });
  }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const uvOf = (p: V3, n: V3): P2 =>
  Math.abs(n[1]) > 0.7
    ? [p[0], p[2]]
    : Math.abs(n[0]) > 0.7
      ? [p[2], p[1]]
      : [p[0], p[1]];

/** A flat wall piece (s, h outline with rectangular holes) on the plane, facing out (+z). */
function panel(
  o: Out,
  key: MatKey,
  outline: P2[],
  holes: P2[][],
  color: string,
  m: Matrix4,
  z = 0,
): void {
  const faces = ShapeUtils.triangulateShape(
    outline.map(([s, h]) => new Vector2(s, h)),
    holes.map((q) => q.map(([s, h]) => new Vector2(s, h))),
  );
  const all = [...outline, ...holes.flat()];
  for (const [i, j, k] of faces) {
    const t = [all[i], all[j], all[k]].map(([s, h]): V3 => [s, h, z]);
    o.poly(key, t, color, [0, 0, 1], m);
  }
}

const shade = (hex: string, k: number): string => {
  const v = parseInt(hex.slice(1), 16);
  const c = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x) =>
    Math.max(0, Math.min(255, Math.round(x * k))),
  );
  return `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
};

// ---------------------------------------------------------------------------------------------------------------
// Blocks.

interface Win {
  s0: number;
  s1: number;
  y0: number;
  y1: number;
}

/** Floor lines (h of each floor's floor) up to `top`. */
function floorLines(st: BlockStyle, top: number): number[] {
  const out = [0];
  for (let y = st.ground; y + st.floor <= top + 0.2; y += st.floor) out.push(y);
  return out;
}

/** Window columns across a plane: centres of each window. */
function columns(st: BlockStyle, s0: number, s1: number): number[] {
  const len = s1 - s0;
  const n = Math.floor((len - 0.8) / st.win.bay);
  if (n < 1) return len > st.win.w + 0.8 ? [(s0 + s1) / 2] : [];
  const start = s0 + (len - n * st.win.bay) / 2;
  const pair = st.win.pair ?? 1;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const c = start + (i + 0.5) * st.win.bay;
    for (let k = 0; k < pair; k++)
      out.push(c + (k - (pair - 1) / 2) * (st.win.w + 0.3));
  }
  return out;
}

function buildBlock(o: Out, b: Building, st: BlockStyle): void {
  const s = b.shape;
  const planes = planesOf(s, b.base);
  const h = (i: number, j: number) => hash3(s.bin, i, j, 7341) / 4294967296;
  const keyOf = (q: BlockStyle): MatKey =>
    q.wall === 'brick' ? 'paleBrick' : q.wall === 'render' ? 'render' : 'glass';
  const topAll = Math.max(
    ...s.roofs.flatMap((r) => r.filter((_, i) => i % 3 === 2)),
  );
  // Pitched roofs: the walls stop at the eaves, `hip.rise` under the survey's (ridge) height.
  if (st.hip)
    for (const pl of planes)
      for (const pc of pl.pieces) {
        const cut = pc.top - st.hip.rise;
        if (cut < pc.bot + 2.5) continue;
        const pts = pc.pts.map(([sv, hv]): P2 => [sv, Math.min(hv, cut)]);
        pc.pts = pts.filter(
          (q, i) =>
            Math.hypot(
              q[0] - pts[(i + 1) % pts.length][0],
              q[1] - pts[(i + 1) % pts.length][1],
            ) > 1e-3,
        );
        pc.top = cut;
      }
  let pi = 0;
  for (const pl of planes) {
    pi++;
    const m = pl.m;
    if (st.wall === 'glass') {
      curtain(o, pl, st, m);
      continue;
    }
    // Facade with windows: one grid per plane, each window kept where a piece holds it whole.
    const lines = floorLines(st, topAll);
    const cols = columns(st, pl.s0, pl.s1);
    const fire = (st.fire ?? [])
      .filter((f) => near(f.face, pl.bearing, 25) && pl.s1 - pl.s0 > 8)
      .flatMap((f) => f.at.map((t) => pl.s0 + (pl.s1 - pl.s0) * t));
    for (const [qi, pc] of pl.pieces.entries()) {
      // A part with its own windows (a tower over a lower wing): by the piece's top, or its place.
      const sc = (pc.s0 + pc.s1) / 2;
      const part = st.parts?.find(
        (p) =>
          pc.top >= p.minTop &&
          (!p.near ||
            Math.hypot(
              pl.ox + pl.nz * sc - p.near[0],
              pl.oz - pl.nx * sc - p.near[1],
            ) <= p.near[2]),
      );
      const ps: BlockStyle = part ? { ...st, ...part.style } : st;
      const wallKey = keyOf(ps);
      const pcols = part ? columns(ps, pl.s0, pl.s1) : cols;
      const wins: Win[] = [];
      for (const [fi, y] of lines.entries()) {
        const y0 = y + (fi === 0 ? Math.max(ps.win.sill, 1.0) : ps.win.sill);
        const y1 = y0 + ps.win.h;
        if (y0 < pc.bot + 0.3 || y1 > pc.top - 0.5) continue;
        for (const c of pcols) {
          const w0 = c - ps.win.w / 2;
          const w1 = c + ps.win.w / 2;
          if (w0 < pc.s0 + 0.35 || w1 > pc.s1 - 0.35) continue;
          wins.push({ s0: w0, s1: w1, y0, y1 });
        }
      }
      const piers: [number, number][] =
        ps.pilasters && pl.s1 - pl.s0 > 12
          ? ps.pilasters.at.map((t) => {
              const c = pl.s0 + (pl.s1 - pl.s0) * t;
              return [c - ps.pilasters!.width / 2, c + ps.pilasters!.width / 2];
            })
          : [];
      // Piers between every window bay (a pilastered front).
      const bayPiers: [number, number][] = [];
      if (ps.piers)
        for (let k = 1; k < pcols.length; k++) {
          const c = (pcols[k - 1] + pcols[k]) / 2;
          if (c - ps.piers.width / 2 > pc.s0 && c + ps.piers.width / 2 < pc.s1)
            bayPiers.push([c - ps.piers.width / 2, c + ps.piers.width / 2]);
        }
      if (piers.length) {
        const keep = wins.filter(
          (w) => !piers.some(([a, b]) => w.s1 > a - 0.2 && w.s0 < b + 0.2),
        );
        wins.length = 0;
        wins.push(...keep);
      }
      panel(
        o,
        wallKey,
        pc.pts,
        (ps.far ? [] : wins).map((w) => [
          [w.s0, w.y0],
          [w.s1, w.y0],
          [w.s1, w.y1],
          [w.s0, w.y1],
        ]),
        ps.tint,
        m,
      );
      for (const [a, b] of bayPiers)
        o.box(
          'paint',
          [a, Math.max(pc.bot, -FOOT), 0],
          [b, pc.top - (st.hip ? 0.1 : 0.3), 0.14],
          ps.piers!.color,
          m,
        );
      for (const [wi, w] of wins.entries())
        window_(o, ps, w, m, h(pi * 997 + qi, wi));
      for (const [a, b] of piers)
        if (a > pc.s0 && b < pc.s1)
          o.face(
            'paleBrick',
            a,
            Math.max(pc.bot, -FOOT),
            b,
            pc.top - 0.15,
            0.04,
            ps.pilasters!.color,
            m,
          );
      if (ps.plinth && pc.grounded) {
        const yb = ps.ground - 0.25;
        const low = wins.filter((w) => w.y1 < yb);
        panel(
          o,
          'render',
          [
            [pc.s0, -FOOT],
            [pc.s1, -FOOT],
            [pc.s1, yb],
            [pc.s0, yb],
          ],
          low.map((w) => [
            [w.s0, w.y0],
            [w.s1, w.y0],
            [w.s1, w.y1],
            [w.s0, w.y1],
          ]),
          ps.plinth,
          m,
          0.05,
        );
        o.ledge(
          'paint',
          [pc.s0, yb, 0],
          [pc.s1, yb + 0.12, 0.09],
          ps.plinth,
          m,
        );
      }
      // Parapet: inner face, coping and cornice along the top (pitched roofs: a fascia under the eaves).
      const top = pc.top;
      if (st.hip) {
        o.box(
          'paint',
          [pc.s0 - 0.05, top - 0.45, 0],
          [pc.s1 + 0.05, top, 0.12],
          st.coping,
          m,
        );
        continue;
      }
      o.poly(
        wallKey,
        [
          [pc.s0, top - PARAPET - 0.05, -0.25],
          [pc.s1, top - PARAPET - 0.05, -0.25],
          [pc.s1, top, -0.25],
          [pc.s0, top, -0.25],
        ],
        shade(ps.tint, 0.8),
        [0, 0, -1],
        m,
      );
      o.box(
        'paint',
        [pc.s0 - 0.05, top - 0.12, -0.3],
        [pc.s1 + 0.05, top + 0.06, 0.06],
        st.coping,
        m,
      );
      if (st.cornice && pc.top > topAll - 4) {
        o.box(
          'paint',
          [pc.s0, top - 0.75, 0],
          [pc.s1, top - 0.45, 0.32],
          st.cornice,
          m,
        );
        o.box(
          'paint',
          [pc.s0, top - 0.95, 0],
          [pc.s1, top - 0.75, 0.16],
          shade(st.cornice, 0.9),
          m,
        );
      }
      for (const y of st.bands?.at ?? [])
        if (y > pc.bot + 0.2 && y < pc.top - 1)
          o.box(
            'paint',
            [pc.s0, y - 0.12, 0],
            [pc.s1, y + 0.08, 0.05],
            st.bands!.color,
            m,
          );
    }
    for (const c of fire) fireEscape(o, lines, c, topAll, m);
    if (st.balconies?.faces.some((f) => near(f, pl.bearing, 25)))
      balconies(o, st, pl, lines, topAll, m);
  }
  if (st.hip) hipRoofs(o, s, b.base, st);
  else roofs(o, s, b.base, st.roof, st.wall === 'glass' ? 0.4 : PARAPET);
  if (st.cupola) cupola(o, s, b.base, st);
}

/** One double-hung window in its hole: reveals, sashes and glass, sill, lintel, sometimes an air conditioner. */
function window_(o: Out, st: BlockStyle, w: Win, m: Matrix4, r: number): void {
  const { s0, s1, y0, y1 } = w;
  // Far buildings (hundreds of metres off the road): the pane on the wall face, no reveals or trim.
  if (st.far) {
    o.poly(
      'farGlass',
      [
        [s0, y0, 0.03],
        [s1, y0, 0.03],
        [s1, y1, 0.03],
        [s0, y1, 0.03],
      ],
      r < 0.2 ? '#8d887f' : '#727a84',
      [0, 0, 1],
      m,
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
    );
    return;
  }
  const d = -REVEAL;
  const rc = shade(st.tint, 0.82);
  // Reveals (facing into the opening).
  o.poly(
    'paleBrick',
    [
      [s0, y0, 0],
      [s0, y1, 0],
      [s0, y1, d],
      [s0, y0, d],
    ],
    rc,
    [1, 0, 0],
    m,
  );
  o.poly(
    'paleBrick',
    [
      [s1, y0, 0],
      [s1, y1, 0],
      [s1, y1, d],
      [s1, y0, d],
    ],
    rc,
    [-1, 0, 0],
    m,
  );
  o.poly(
    'paleBrick',
    [
      [s0, y1, 0],
      [s1, y1, 0],
      [s1, y1, d],
      [s0, y1, d],
    ],
    shade(rc, 0.7),
    [0, -1, 0],
    m,
  );
  o.poly(
    'paint',
    [
      [s0, y0, 0],
      [s1, y0, 0],
      [s1, y0, d],
      [s0, y0, d],
    ],
    st.sill ?? rc,
    [0, 1, 0],
    m,
  );
  // Glass (one pane texture over the window), a little different behind each (blinds, curtains).
  // (the pane texture's sky gradient darkened: from the street the glass of these blocks reads dark grey-blue)
  const g = r < 0.18 ? '#b3ab9c' : r < 0.3 ? '#8d887f' : '#727a84';
  o.poly(
    'glass',
    [
      [s0, y0, d],
      [s1, y0, d],
      [s1, y1, d],
      [s0, y1, d],
    ],
    g,
    [0, 0, 1],
    m,
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  );
  // Sashes: frame round the opening and the meeting rail (lower sash a touch proud).
  const f = 0.055;
  const z = d + 0.04;
  const fc = st.frame;
  o.face('paint', s0, y0, s1, y0 + f, z, fc, m);
  o.face('paint', s0, y1 - f, s1, y1, z, fc, m);
  o.face('paint', s0, y0, s0 + f, y1, z, fc, m);
  o.face('paint', s1 - f, y0, s1, y1, z, fc, m);
  const ym = (y0 + y1) / 2;
  o.face('paint', s0, ym - 0.035, s1, ym + 0.035, z, fc, m);
  if (s1 - s0 > 1.1)
    o.face(
      'paint',
      (s0 + s1) / 2 - 0.03,
      y0,
      (s0 + s1) / 2 + 0.03,
      y1,
      z,
      fc,
      m,
    );
  // Stone sill and lintel.
  if (st.sill)
    o.ledge(
      'paint',
      [s0 - 0.08, y0 - 0.09, 0],
      [s1 + 0.08, y0 + 0.01, 0.07],
      st.sill,
      m,
    );
  if (st.lintel)
    o.face('paleBrick', s0 - 0.1, y1, s1 + 0.1, y1 + 0.22, 0.015, st.lintel, m);
  // Window air conditioner in the lower sash, sticking out over the sill.
  if (st.ac && r > 1 - st.ac) {
    const c = (s0 + s1) / 2;
    o.box(
      'paint',
      [c - 0.32, y0 + 0.02, d + 0.05],
      [c + 0.32, y0 + 0.42, 0.38],
      r > 0.97 ? '#b9b6ae' : '#e2dfd6',
      m,
    );
    o.box(
      'paint',
      [c - 0.3, y0 + 0.08, 0.38],
      [c + 0.3, y0 + 0.36, 0.39],
      '#8f8c86',
      m,
    );
  }
}

/** Glass curtain wall: pane colour per face, mullions and floor spandrels. */
function curtain(o: Out, pl: Plane, st: BlockStyle, m: Matrix4): void {
  const light =
    st.light &&
    st.light.bearings.some((b) => near(b, pl.bearing, 12)) &&
    pl.s1 - pl.s0 <= (st.light.maxWidth ?? Infinity);
  const tint = light ? st.light!.tint : st.tint;
  const mullion = light
    ? (st.light!.stripe ?? st.frame)
    : (st.mullion ?? st.frame);
  for (const pc of pl.pieces) {
    const uv = pc.pts.map(([sv, hv]): P2 => [sv / st.win.bay, hv / st.floor]);
    // The pale band's panes are opaque-looking light glass: a flat colour, not the dark pane texture.
    o.poly(
      light ? 'paint' : 'glass',
      pc.pts.map(([sv, hv]): V3 => [sv, hv, 0]),
      tint,
      [0, 0, 1],
      m,
      uv,
    );
    // Mullions on the pane grid, spandrels at each floor.
    const y0 = Math.max(pc.bot, 0);
    for (
      let sv = Math.ceil(pc.s0 / st.win.bay) * st.win.bay;
      sv < pc.s1 - 0.05;
      sv += st.win.bay
    )
      o.box('metal', [sv - 0.05, y0, 0], [sv + 0.05, pc.top, 0.07], mullion, m);
    for (let y = st.ground; y < pc.top - 0.3; y += st.floor)
      if (y > pc.bot)
        o.box(
          'metal',
          [pc.s0, y - (light ? 0.45 : 0.25), 0],
          [pc.s1, y + 0.05, 0.05],
          light ? mullion : shade(mullion, 1.1),
          m,
        );
    o.box(
      'paint',
      [pc.s0, pc.top - 0.3, -0.25],
      [pc.s1, pc.top + 0.05, 0.1],
      st.coping,
      m,
    );
  }
}

/** Steel fire escape: a landing at each floor from the second up, railings, stairs between, a drop ladder. */
function fireEscape(
  o: Out,
  lines: number[],
  c: number,
  top: number,
  m: Matrix4,
): void {
  const W = 3.4;
  const D = 1.05;
  const col = '#2a2a2a';
  const a = c - W / 2;
  const b = c + W / 2;
  const floors = lines.filter((y, i) => i >= 1 && y < top - 2);
  for (const [k, y] of floors.entries()) {
    o.box('metal', [a, y - 0.06, 0.02], [b, y, D], col, m);
    // Railing: top and middle rails, balusters.
    for (const [y1, t] of [
      [y + 0.95, 0.04],
      [y + 0.45, 0.025],
    ] as [number, number][]) {
      o.box('metal', [a, y1 - t, D - 0.04], [b, y1, D], col, m);
      o.box('metal', [a, y1 - t, 0.02], [a + 0.04, y1, D], col, m);
      o.box('metal', [b - 0.04, y1 - t, 0.02], [b, y1, D], col, m);
    }
    for (let x = a; x <= b + 0.01; x += 0.5)
      o.box(
        'metal',
        [x - 0.012, y, D - 0.03],
        [x + 0.012, y + 0.95, D - 0.006],
        col,
        m,
      );
    for (const x of [a, b])
      for (let zz = 0.3; zz < D; zz += 0.5)
        o.box(
          'metal',
          [x - 0.012, y, zz - 0.012],
          [x + 0.012, y + 0.95, zz + 0.012],
          col,
          m,
        );
    // Stair down to the landing below (alternating direction), or the drop ladder from the lowest one.
    const below = k === 0 ? undefined : floors[k - 1];
    if (below === undefined) {
      const lx = k % 2 ? b - 0.6 : a + 0.2;
      o.box('metal', [lx, y - 2.4, D - 0.45], [lx + 0.04, y, D - 0.41], col, m);
      o.box(
        'metal',
        [lx + 0.4, y - 2.4, D - 0.45],
        [lx + 0.44, y, D - 0.41],
        col,
        m,
      );
      for (let yy = y - 2.3; yy < y; yy += 0.3)
        o.box(
          'metal',
          [lx, yy, D - 0.45],
          [lx + 0.44, yy + 0.025, D - 0.41],
          col,
          m,
        );
      continue;
    }
    const rise = y - below;
    const dir = k % 2 ? 1 : -1;
    const run = W - 0.9;
    const len = Math.hypot(run, rise);
    const ang = Math.atan2(rise, run) * dir;
    const sx = dir > 0 ? a + 0.25 : b - 0.25;
    const rot = new Matrix4()
      .makeTranslation(sx, below, 0)
      .multiply(new Matrix4().makeRotationZ(ang));
    const mm = m.clone().multiply(rot);
    const along = (u: number): number => u * dir;
    for (const zz of [0.12, 0.62]) {
      const [u0, u1] = [along(0), along(len)].sort((p, q) => p - q);
      o.box('metal', [u0, -0.12, zz], [u1, 0.02, zz + 0.04], col, mm);
      o.box('metal', [u0, 0.85, zz], [u1, 0.88, zz + 0.03], col, mm);
    }
    for (let u = 0.25; u < len - 0.1; u += 0.28) {
      const [u0, u1] = [along(u), along(u + 0.2)].sort((p, q) => p - q);
      o.box('metal', [u0, -0.02, 0.16], [u1, 0, 0.62], col, mm);
    }
  }
}

/** Stacked balconies across a face: a concrete slab and a solid white rail panel per floor. */
function balconies(
  o: Out,
  st: BlockStyle,
  pl: Plane,
  lines: number[],
  top: number,
  m: Matrix4,
): void {
  const bal = st.balconies!;
  for (const pc of pl.pieces) {
    if (pc.s1 - pc.s0 < 4) continue;
    const spans: [number, number][] = bal.at
      ? pl.s1 - pl.s0 > 12
        ? bal.at.map((t) => {
            const c = pl.s0 + (pl.s1 - pl.s0) * t;
            return [c - bal.width! / 2, c + bal.width! / 2];
          })
        : [[pc.s0 + 0.4, pc.s1 - 0.4]]
      : [[pc.s0 + 0.4, pc.s1 - 0.4]];
    for (const [a, b] of spans)
      for (const [i, y] of lines.entries()) {
        if (a < pc.s0 || b > pc.s1) continue;
        if (i < bal.from || y < pc.bot + 1 || y > pc.top - 2.5 || y > top - 3)
          continue;
        o.box('paint', [a, y - 0.18, 0], [b, y, 1.4], '#d8d4ca', m);
        o.box('paint', [a, y, 1.34], [b, y + 1.0, 1.4], bal.rail, m);
        o.box('paint', [a, y, 0], [a + 0.06, y + 1.0, 1.4], bal.rail, m);
        o.box('paint', [b - 0.06, y, 0], [b, y + 1.0, 1.4], bal.rail, m);
      }
  }
}

/** Flat roofs a parapet below the wall tops (tar or white coated), each the survey's roof outline. */
function roofs(
  o: Out,
  s: Shape,
  base: number,
  color: string,
  drop: number,
): void {
  for (const r of s.roofs) {
    const pts: Vector2[] = [];
    let y = 0;
    for (let i = 0; i < r.length; i += 3) {
      pts.push(new Vector2(r[i], r[i + 1]));
      y += r[i + 2];
    }
    y /= r.length / 3;
    if (pts.length < 3) continue;
    o.f.polygon('roofing', pts, base + y - drop, color);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Tudor houses: the footprint's rectangle, walls to the eaves, a hipped tile roof to the survey's ridge, a cross gable
// to the street with half-timbering.

/**
 * The house's plan as up to three rectangles (the survey ring rasterised in its min-area rectangle's frame, largest
 * rectangles first): an L or T house is a main wing and one or two cross wings, each under its own hipped roof (their
 * union gives the valleys).
 */
function wingsOf(
  ring: P2[],
  rect: number[],
  max = 3,
): { u: number; v: number; w: number; d: number }[] {
  const [cx, cz, W, D, ang] = rect;
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  const G = 0.25;
  const nu = Math.ceil(W / G);
  const nv = Math.ceil(D / G);
  const mask = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const u = -W / 2 + (i + 0.5) * G;
      const v = -D / 2 + (j + 0.5) * G;
      if (inside(cx + u * c - v * sn, cz + u * sn + v * c, ring))
        mask[j * nu + i] = 1;
    }
  const total = mask.reduce((a, b) => a + b, 0);
  const out: { u: number; v: number; w: number; d: number }[] = [];
  let covered = 0;
  for (let k = 0; k < max; k++) {
    // Largest all-ones rectangle (histogram method).
    const hgt = new Int32Array(nu);
    let best = { a: 0, i0: 0, i1: 0, j0: 0, j1: 0 };
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) hgt[i] = mask[j * nu + i] ? hgt[i] + 1 : 0;
      for (let i = 0; i < nu; i++) {
        let mh = Infinity;
        for (let i2 = i; i2 < nu && hgt[i2] > 0; i2++) {
          mh = Math.min(mh, hgt[i2]);
          const a = mh * (i2 - i + 1);
          if (a > best.a) best = { a, i0: i, i1: i2, j0: j - mh + 1, j1: j };
        }
      }
    }
    if (best.a * G * G < 8 || (k > 0 && covered / total > 0.93)) break;
    for (let j = best.j0; j <= best.j1; j++)
      for (let i = best.i0; i <= best.i1; i++) {
        covered++;
      }
    out.push({
      u: -W / 2 + ((best.i0 + best.i1 + 1) / 2) * G,
      v: -D / 2 + ((best.j0 + best.j1 + 1) / 2) * G,
      w: (best.i1 - best.i0 + 1) * G,
      d: (best.j1 - best.j0 + 1) * G,
    });
    // The next wing must add new area: the taken cells are out.
    for (let j = best.j0; j <= best.j1; j++)
      for (let i = best.i0; i <= best.i1; i++) mask[j * nu + i] = 0;
  }
  return out;
}

/** Minimum-area rectangle of a ring over its edge directions: [cx, cz, long, short, angle of the long side]. */
function minRect(r: P2[]): number[] {
  let best = [0, 0, 0, 0, 0];
  let bestA = Infinity;
  for (let i = 0; i < r.length; i++) {
    const [x0, z0] = r[i];
    const [x1, z1] = r[(i + 1) % r.length];
    const a = Math.atan2(z1 - z0, x1 - x0);
    const c = Math.cos(a);
    const sn = Math.sin(a);
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const [x, z] of r) {
      const u = x * c + z * sn;
      const v = -x * sn + z * c;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area >= bestA) continue;
    bestA = area;
    const uc = (u0 + u1) / 2;
    const vc = (v0 + v1) / 2;
    const cx = uc * c - vc * sn;
    const cz = uc * sn + vc * c;
    best =
      u1 - u0 >= v1 - v0
        ? [cx, cz, u1 - u0, v1 - v0, a]
        : [cx, cz, v1 - v0, u1 - u0, a + Math.PI / 2];
  }
  return best;
}

/**
 * Pitched roofs over a block (`hip`): each survey roof piece split into up to four rectangles, each under a hipped
 * roof from the eaves (`rise` under the piece's height) up at one slope; small pieces stay flat at the eaves.
 */
function hipRoofs(o: Out, s: Shape, base: number, st: BlockStyle): void {
  const hp = st.hip!;
  for (const r of s.roofs) {
    const ring: P2[] = [];
    let y = 0;
    for (let i = 0; i < r.length; i += 3) {
      ring.push([r[i], r[i + 1]]);
      y += r[i + 2];
    }
    y /= ring.length;
    if (ring.length < 3) continue;
    const yE = base + y - hp.rise;
    let area = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x0, z0] = ring[i];
      const [x1, z1] = ring[(i + 1) % ring.length];
      area += x0 * z1 - x1 * z0;
    }
    if (Math.abs(area) / 2 < 30) {
      o.f.polygon(
        'roofing',
        ring.map(([x, z]) => new Vector2(x, z)),
        yE,
        hp.tiles,
      );
      continue;
    }
    const rect = minRect(ring);
    const [cx, cz, , , ang] = rect;
    const c = Math.cos(ang);
    const sn = Math.sin(ang);
    // One slope for the whole piece: the rise over the half-depth of its widest rectangle.
    const wings = wingsOf(ring, rect, 4);
    if (!wings.length) continue;
    const slope = hp.rise / (Math.min(wings[0].w, wings[0].d) / 2);
    for (const wg of wings) {
      const long = wg.w >= wg.d;
      const W = long ? wg.w : wg.d;
      const D = long ? wg.d : wg.w;
      const a = long ? ang : ang + Math.PI / 2;
      const x = cx + wg.u * c - wg.v * sn;
      const z = cz + wg.u * sn + wg.v * c;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const m = new Matrix4().set(
        ca,
        0,
        -sa,
        x,
        0,
        1,
        0,
        0,
        sa,
        0,
        ca,
        z,
        0,
        0,
        0,
        1,
      ); // fmt: skip
      const ridge = Math.min(base + y, yE + (D / 2) * slope);
      hipRoof(
        o,
        m,
        W / 2 + 0.4,
        D / 2 + 0.4,
        yE - 0.05,
        ridge,
        hp.tiles,
        st.coping,
        'roofing',
      );
    }
  }
}

/** A white lantern with a pyramid cap on the roof over (x, z) (the school's cupola). */
function cupola(o: Out, s: Shape, base: number, st: BlockStyle): void {
  const cp = st.cupola!;
  let y = -Infinity;
  for (const r of s.roofs) {
    const ring: P2[] = [];
    for (let i = 0; i < r.length; i += 3) ring.push([r[i], r[i + 1]]);
    if (inside(cp.x, cp.z, ring)) y = Math.max(y, r[2]);
  }
  if (y === -Infinity) return;
  const m = new Matrix4().makeTranslation(cp.x, base + y - 0.6, cp.z);
  o.box('paint', [-1.5, 0, -1.5], [1.5, 0.5, 1.5], cp.color, m);
  o.box('render', [-1.1, 0.5, -1.1], [1.1, 2.6, 1.1], cp.color, m);
  o.box('paint', [-1.3, 2.6, -1.3], [1.3, 2.8, 1.3], cp.color, m);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const mk = m.clone().multiply(new Matrix4().makeRotationY(a));
    o.poly(
      'roofing',
      [
        [-1.3, 2.8, 1.3],
        [1.3, 2.8, 1.3],
        [0, 4.6, 0],
      ],
      cp.roof,
      [0, 0.6, 1],
      mk,
    );
    // Dark louvre in each face.
    o.face('paint', -0.45, 1.0, 0.45, 2.2, 1.12, '#3b3d40', mk);
  }
}

function buildHouse(o: Out, b: Building, st: HouseStyle): void {
  const s = b.shape;
  const [cx, cz, , , ang] = s.rect;
  const ridge = Math.max(
    ...s.roofs.flatMap((r) => r.filter((_, i) => i % 3 === 2)),
  );
  const wings = wingsOf(ringOf(s), s.rect);
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  const slope =
    (ridge - Math.min(st.eaves, ridge - 2.5)) /
    Math.max(1, Math.min(wings[0].w, wings[0].d) / 2);
  for (const [k, wg] of wings.entries()) {
    const long = wg.w >= wg.d;
    const x = cx + wg.u * c - wg.v * sn;
    const z = cz + wg.u * sn + wg.v * c;
    const W = long ? wg.w : wg.d;
    const D = long ? wg.d : wg.w;
    const E0 = Math.min(st.eaves, ridge - 2.5);
    const r = k === 0 ? ridge : Math.min(ridge, E0 + (D / 2) * slope);
    houseWing(o, b, st, x, z, W, D, long ? ang : ang + Math.PI / 2, r, k);
  }
}

function houseWing(
  o: Out,
  b: Building,
  st: HouseStyle,
  cx: number,
  cz: number,
  W: number,
  D: number,
  ang: number,
  ridge: number,
  wing: number,
): void {
  const s = b.shape;
  const E = Math.min(st.eaves, ridge - 2.5);
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  // Local frame: x along the long side, z across (+z = the side facing `front` or the nearer of the two), y up.
  const nzx = -sn;
  const nzz = c;
  const flip = near(bearingOf(nzx, nzz), st.front, 90) ? 1 : -1;
  const m = new Matrix4().set(
    c * flip,
    0,
    -sn * flip,
    cx,
    0,
    1,
    0,
    b.base,
    sn * flip,
    0,
    c * flip,
    cz,
    0,
    0,
    0,
    1,
  ); // fmt: skip
  const hw = W / 2;
  const hd = D / 2;
  const h = (i: number) => hash3(s.bin, i, 3, 911) / 4294967296;
  const split = 3.1;
  // Walls: four faces with windows (casement pairs), brick below `split`, stucco / brick above.
  const faces: { len: number; mk: Matrix4 }[] = [
    { len: W, mk: m.clone().multiply(new Matrix4().makeTranslation(0, 0, hd)) },
    {
      len: W,
      mk: m
        .clone()
        .multiply(new Matrix4().makeRotationY(Math.PI).setPosition(0, 0, -hd)),
    },
    {
      len: D,
      mk: m
        .clone()
        .multiply(
          new Matrix4().makeRotationY(Math.PI / 2).setPosition(hw, 0, 0),
        ),
    },
    {
      len: D,
      mk: m
        .clone()
        .multiply(
          new Matrix4().makeRotationY(-Math.PI / 2).setPosition(-hw, 0, 0),
        ),
    },
  ];
  for (const [fi, f] of faces.entries()) {
    const L = f.len / 2;
    const n = Math.max(1, Math.floor((f.len - 1.5) / 3.2));
    const wins: Win[] = [];
    for (let i = 0; i < n; i++) {
      const cxw = -L + (f.len / n) * (i + 0.5);
      const ww = fi < 2 && h(fi * 10 + i) > 0.5 ? 1.5 : 1.0;
      wins.push({ s0: cxw - ww / 2, s1: cxw + ww / 2, y0: 0.9, y1: 2.35 });
      wins.push({
        s0: cxw - ww / 2,
        s1: cxw + ww / 2,
        y0: split + 0.75,
        y1: split + 2.0,
      });
    }
    const lower = wins.filter((w) => w.y1 < split);
    const upper = wins.filter((w) => w.y0 > split);
    const rect = (w: Win): P2[] => [
      [w.s0, w.y0],
      [w.s1, w.y0],
      [w.s1, w.y1],
      [w.s0, w.y1],
    ];
    panel(
      o,
      'paleBrick',
      [
        [-L, -FOOT],
        [L, -FOOT],
        [L, split],
        [-L, split],
      ],
      lower.map(rect),
      st.brick,
      f.mk,
    );
    const up = st.upper === 'brick' ? st.brick : st.stucco;
    panel(
      o,
      st.upper === 'brick' ? 'paleBrick' : 'render',
      [
        [-L, split],
        [L, split],
        [L, E],
        [-L, E],
      ],
      upper.map(rect),
      up,
      f.mk,
    );
    if (st.upper === 'timber') {
      // Half-timbering: posts between the windows, a rail at the sill, the sole plate.
      o.box(
        'paint',
        [-L, split - 0.05, 0],
        [L, split + 0.12, 0.04],
        st.timber,
        f.mk,
      );
      o.box('paint', [-L, E - 0.18, 0], [L, E, 0.04], st.timber, f.mk);
      for (let x = -L; x <= L + 0.01; x += f.len / Math.max(2, n * 2))
        if (!upper.some((w) => x > w.s0 - 0.12 && x < w.s1 + 0.12))
          o.box(
            'paint',
            [x - 0.08, split, 0],
            [x + 0.08, E, 0.035],
            st.timber,
            f.mk,
          );
    }
    for (const w of wins)
      casement(
        o,
        w,
        st,
        f.mk,
        st.upper === 'brick' || w.y1 < split ? st.brick : st.stucco,
      );
  }
  // Hipped roof over the rectangle, eaves overhang 0.35 m.
  const ov = 0.35;
  const rx = hw + ov;
  const rz = hd + ov;
  const yE = E - 0.25;
  const rise = ridge - yE;
  const ridgeHalf = Math.max(0, hw - hd);
  const tiles = st.tiles;
  const tl = (p: V3[], want: V3, col: string) =>
    o.poly('tiles', p, col, want, m, roofUv(p, want));
  hipRoof(o, m, rx, rz, yE, ridge, tiles, shade(st.stucco, 0.75));
  // Cross gable to the street: steep, as tall as the main ridge, half-timbered face over the front wall.
  if (wing > 0) return;
  const gw = Math.min(W * 0.42, 5.2);
  const gx = (h(77) > 0.5 ? 1 : -1) * Math.max(0, hw - gw / 2 - 0.6);
  const gz = hd + 0.3;
  const peak = ridge - 0.3;
  const back = Math.max(0, hd - (peak - yE) / Math.max(rise / (hd + ov), 0.6));
  // Gable face (triangle above the eaves line) and the wall under it pushed out to gz.
  const face: V3[] = [
    [gx - gw / 2, E - 0.2, gz],
    [gx + gw / 2, E - 0.2, gz],
    [gx, peak - 0.35, gz],
  ];
  o.poly(
    st.upper === 'brick' ? 'paleBrick' : 'render',
    face,
    st.upper === 'brick' ? st.brick : st.stucco,
    [0, 0, 1],
    m,
  );
  o.poly(
    'paleBrick',
    [
      [gx - gw / 2, -FOOT, gz],
      [gx + gw / 2, -FOOT, gz],
      [gx + gw / 2, E - 0.2, gz],
      [gx - gw / 2, E - 0.2, gz],
    ],
    st.brick,
    [0, 0, 1],
    m,
  );
  for (const sx of [-1, 1])
    o.poly(
      'paleBrick',
      [
        [gx + (sx * gw) / 2, -FOOT, hd],
        [gx + (sx * gw) / 2, -FOOT, gz],
        [gx + (sx * gw) / 2, E - 0.2, gz],
        [gx + (sx * gw) / 2, E - 0.2, hd],
      ],
      st.brick,
      [sx, 0, 0],
      m,
    );
  if (st.upper !== 'brick') {
    o.box(
      'paint',
      [gx - 0.07, E - 0.2, gz],
      [gx + 0.07, peak - 0.4, gz + 0.04],
      st.timber,
      m,
    );
    for (const sx of [-1, 1]) {
      const p0: V3 = [gx + (sx * gw) / 2, E - 0.2, gz + 0.02];
      const p1: V3 = [gx, peak - 0.35, gz + 0.02];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const a = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
      const mm = m
        .clone()
        .multiply(
          new Matrix4()
            .makeTranslation(p0[0], p0[1], p0[2])
            .multiply(new Matrix4().makeRotationZ(a)),
        );
      o.box('paint', [0, -0.18, 0], [len, 0, 0.03], st.timber, mm);
      // Diagonal braces.
      const q = Math.atan2(1.2, gw / 4) * -sx;
      const mb = m
        .clone()
        .multiply(
          new Matrix4()
            .makeTranslation(gx + (sx * gw) / 4, E - 0.2, gz + 0.02)
            .multiply(new Matrix4().makeRotationZ(q)),
        );
      o.box('paint', [-0.75, -0.06, 0], [0.75, 0.06, 0.03], st.timber, mb);
    }
  }
  // Gable roof planes: from the gable's rakes back into the main roof.
  for (const sx of [-1, 1]) {
    const e: V3 = [gx + sx * (gw / 2 + 0.25), yE, gz + 0.3];
    const p: V3 = [gx, peak, gz + 0.3];
    const eb: V3 = [gx + sx * (gw / 2 + 0.25), yE, back];
    const pb: V3 = [gx, peak, back];
    tl([e, p, pb, eb], [sx, 1, 0], shade(tiles, sx > 0 ? 0.95 : 1));
  }
  // Chimney.
  // (on the ridge towards one end, as on the real houses: short over the tiles)
  const chx = (h(5) > 0.5 ? 1 : -1) * Math.max(0.5, ridgeHalf * 0.7);
  o.box(
    'paleBrick',
    [chx - 0.35, E - 1, -0.45],
    [chx + 0.35, ridge + 0.9, 0.25],
    st.brick,
    m,
  );
  o.box(
    'paint',
    [chx - 0.4, ridge + 0.9, -0.5],
    [chx + 0.4, ridge + 1.0, 0.3],
    '#8d8880',
    m,
  );
}

/**
 * A hipped roof over the rectangle |x| <= rx, |z| <= rz of the frame `m` (x the long side): eaves at `yE`, the ridge
 * along x at `ridge`, and the soffit under the eaves.
 */
function hipRoof(
  o: Out,
  m: Matrix4,
  rx: number,
  rz: number,
  yE: number,
  ridge: number,
  tiles: string,
  soffit: string,
  key: MatKey = 'tiles',
): void {
  const ridgeHalf = Math.max(0, rx - rz);
  const tl = (p: V3[], want: V3, col: string) =>
    o.poly(key, p, col, want, m, roofUv(p, want));
  tl(
    [
      [-rx, yE, rz],
      [rx, yE, rz],
      [ridgeHalf, ridge, 0],
      [-ridgeHalf, ridge, 0],
    ],
    [0, 1, 1],
    tiles,
  );
  tl(
    [
      [-rx, yE, -rz],
      [rx, yE, -rz],
      [ridgeHalf, ridge, 0],
      [-ridgeHalf, ridge, 0],
    ],
    [0, 1, -1],
    shade(tiles, 0.92),
  );
  tl(
    [
      [rx, yE, -rz],
      [rx, yE, rz],
      [ridgeHalf, ridge, 0],
    ],
    [1, 1, 0],
    shade(tiles, 0.96),
  );
  tl(
    [
      [-rx, yE, -rz],
      [-rx, yE, rz],
      [-ridgeHalf, ridge, 0],
    ],
    [-1, 1, 0],
    shade(tiles, 0.96),
  );
  o.poly(
    'paint',
    [
      [-rx, yE, -rz],
      [rx, yE, -rz],
      [rx, yE, rz],
      [-rx, yE, rz],
    ],
    soffit,
    [0, -1, 0],
    m,
  );
}

const roofUv = (p: V3[], want: V3): P2[] => {
  // u along the eaves, v up the slope (metres).
  const horiz = Math.abs(want[2]) > Math.abs(want[0]);
  return p.map(([x, y, z]): P2 =>
    horiz ? [x, Math.hypot(y, z)] : [z, Math.hypot(y, x)],
  );
};

function casement(
  o: Out,
  w: Win,
  st: HouseStyle,
  m: Matrix4,
  wallCol: string,
): void {
  const { s0, s1, y0, y1 } = w;
  const d = -0.14;
  const rc = shade(wallCol, 0.8);
  o.poly(
    'paint',
    [
      [s0, y0, 0],
      [s0, y1, 0],
      [s0, y1, d],
      [s0, y0, d],
    ],
    rc,
    [1, 0, 0],
    m,
  );
  o.poly(
    'paint',
    [
      [s1, y0, 0],
      [s1, y1, 0],
      [s1, y1, d],
      [s1, y0, d],
    ],
    rc,
    [-1, 0, 0],
    m,
  );
  o.poly(
    'paint',
    [
      [s0, y1, 0],
      [s1, y1, 0],
      [s1, y1, d],
      [s0, y1, d],
    ],
    shade(rc, 0.7),
    [0, -1, 0],
    m,
  );
  o.poly(
    'paint',
    [
      [s0, y0, 0],
      [s1, y0, 0],
      [s1, y0, d],
      [s0, y0, d],
    ],
    '#cfc8b8',
    [0, 1, 0],
    m,
  );
  o.poly(
    'glass',
    [
      [s0, y0, d],
      [s1, y0, d],
      [s1, y1, d],
      [s0, y1, d],
    ],
    '#ffffff',
    [0, 0, 1],
    m,
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  );
  const f = 0.05;
  const z = d + 0.035;
  o.face('paint', s0, y0, s1, y0 + f, z, st.frame, m);
  o.face('paint', s0, y1 - f, s1, y1, z, st.frame, m);
  o.face('paint', s0, y0, s0 + f, y1, z, st.frame, m);
  o.face('paint', s1 - f, y0, s1, y1, z, st.frame, m);
  // Casement leaves: a mullion per 0.5 m and a transom.
  const n = Math.max(2, Math.round((s1 - s0) / 0.5));
  for (let i = 1; i < n; i++) {
    const x = s0 + ((s1 - s0) * i) / n;
    o.face('paint', x - 0.025, y0, x + 0.025, y1, z, st.frame, m);
  }
  const yt = y1 - (y1 - y0) * 0.28;
  o.face('paint', s0, yt - 0.025, s1, yt + 0.025, z, st.frame, m);
  o.box(
    'paint',
    [s0 - 0.06, y0 - 0.08, 0],
    [s1 + 0.06, y0, 0.06],
    '#cfc8b8',
    m,
  );
}

// ---------------------------------------------------------------------------------------------------------------

function* build(_world: World): Generator<void, Group> {
  const bucket = new Bucket();
  for (const b of BUILDINGS) {
    const base = baseOf(b.shape);
    const tile = `kew ${Math.floor(b.shape.rect[0] / 128)},${Math.floor(b.shape.rect[1] / 128)}`;
    const o = new Out(new Frame(bucket, tile, undefined, { x: 0, z: 0 }));
    const bb: Building = { ...b, base };
    if (b.style.type === 'house') buildHouse(o, bb, b.style);
    else buildBlock(o, bb, b.style);
    yield;
  }
  return bucket.build('kew-buildings');
}

/** Solid parts: a 0.6 m slab behind every wall piece standing on the ground (yards and streets stay open). */
/** Metres from the stage road beyond which a building gets no solid walls (the car cannot reach it). */
const REACH = 100;
const STAGE = (network as unknown as { stage: { cps: [number, number][] } })
  .stage.cps;

/** Nearest distance from a building's ring corners to the stage control points (dense enough at 100 m). */
function stageDistance(ring: P2[]): number {
  let best = Infinity;
  for (const [x, z] of ring)
    for (const [cx, cz] of STAGE)
      best = Math.min(best, Math.hypot(x - cx, z - cz));
  return best;
}

function colliders(): StaticCollider[] {
  const out: StaticCollider[] = [];
  for (const b of BUILDINGS) {
    if (stageDistance(b.ring) > REACH) continue;
    const base = baseOf(b.shape);
    for (const pl of planesOf(b.shape, base))
      for (const pc of pl.pieces) {
        if (!pc.grounded || pc.s1 - pc.s0 < 0.5) continue;
        const sm = (pc.s0 + pc.s1) / 2;
        const len = pc.s1 - pc.s0;
        // Centre 0.3 m inside the wall face.
        const x = pl.ox + pl.nz * sm - pl.nx * 0.3;
        const z = pl.oz - pl.nx * sm - pl.nz * 0.3;
        out.push({
          kind: 'box',
          x,
          z,
          y: base - FOOT,
          h: pc.top + FOOT,
          hx: len / 2,
          hz: 0.3,
          rot: Math.atan2(pl.nx, pl.nz),
          r: len / 2 + 0.3,
        });
      }
  }
  return out;
}

/** Share of a footprint box of the city bake inside the Kew buildings' rings (7 x 7 points over the box). */
export function kewShare(b: BuildingDef): number {
  const c = Math.cos(b.angle);
  const sn = Math.sin(b.angle);
  let n = 0;
  for (let i = 0; i <= 6; i++)
    for (let j = 0; j <= 6; j++) {
      const u = (i / 6 - 0.5) * b.w * 0.96;
      const v = (j / 6 - 0.5) * b.d * 0.96;
      const x = b.x + u * c - v * sn;
      const z = b.z + u * sn + v * c;
      if (insideAny(x, z)) n++;
    }
  return n / 49;
}

/**
 * A box goes when a third of it lies under the Kew buildings (a U block's box has its centre in the yard), or its
 * centre does (a tower's box drawn over its plaza).
 */
const REPLACE_SHARE = 1 / 3;

export const kewBuildingsLandmark: Landmark = {
  id: 'jackie-2-kew-buildings',
  occupies: occupied,
  // The footprint boxes of the city bake under these buildings.
  replaces: (b) => kewShare(b) >= REPLACE_SHARE || insideAny(b.x, b.z),
  colliders,
  instances: () => [],
  build,
};

/** For tests: the buildings drawn (BIN, address) and how many have a record. */
export const KEW_BUILDINGS = BUILDINGS.map((b) => ({
  bin: b.shape.bin,
  address: b.shape.address,
  type: b.style.type,
}));
