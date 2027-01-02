import { Group, Matrix4, Vector2, Vector3 } from 'three';
import { hash3 } from '../../../../../shared/rng';
import type { GroundSample, StaticCollider } from '../../../physics/types';
import type { BuildingDef } from '../../shared/types';
import type { Landmark } from '../../../world/landmarks';
import type { World } from '../../../world/world';
import { Bucket, Frame } from '../../ajvatovci/start-row/build/kit';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';
import network from '../network.json';
import shapes from './kew-shapes.json';
import rooftops from './rooftops.json';
import {
  Out,
  panel,
  shade,
  type P2,
  type V3,
  type Win,
  hipRoof,
  roofUv,
} from './kew-draw';
import { buildRow, buildShop } from './row-houses';
import { buildTudor } from './tudor-houses';
import { KEW_STYLES, type BlockStyle, type KewStyle } from './kew-styles';

/**
 * The buildings seen from the parkway at the Kew Gardens end, each from its own record: the city's 3-D building model
 * (NYC 3-D Building Model, 2014 survey: every wall and roof of the building, kew-shapes.json) dressed as in the drive
 * video and openly licensed street photos (kew-styles.ts) - brick tinted per building, windows cut into the walls with reveals, sashes, sills, air
 * conditioners, string courses, cornices and copings, steel fire escapes, stacked balconies, glass curtain walls, and
 * Tudor houses with half-timbered gables under clay tile roofs. The row on 82nd Avenue by Myrtle Avenue is modelled
 * after the street instead (row-houses.ts), as are the Tudor houses (tudor-houses.ts). They replace the footprint
 * boxes under them.
 */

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

const SHAPES = (shapes as Shape[]).map((s): Shape => {
  const st = KEW_STYLES[s.bin];
  const cut = st?.type === 'block' ? st.cut : undefined;
  if (cut === undefined) return s;
  const low = (p: number[]) =>
    p.map((v, i) => (i % 3 === 2 ? Math.min(v, cut) : v));
  return { ...s, walls: s.walls.map(low), roofs: s.roofs.map(low) };
});
/** Below the lowest ground point the walls reach this far down (the terrain under a building is not level). */
const FOOT = 2.5;
/** Window reveal depth (m). */
const REVEAL = 0.2;
/** How far a wall may stand off another's plane and still be drawn in it (m). */
const SAME_PLANE = 0.15;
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

/** The map's datum: game y = NAVD88 height - this (jackie/map.ts START_HEIGHT; the terrain is the same lidar). */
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
  const planes: Plane[] = [];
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
    // Walls in one plane share a window grid: every corner within SAME_PLANE of it.
    let pl = planes.find(
      (q) =>
        q.nx * nx + q.nz * nz > 0.999 &&
        P.every(
          ([x, z]) =>
            Math.abs((x - q.ox) * q.nx + (z - q.oz) * q.nz) < SAME_PLANE,
        ),
    );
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
      planes.push(pl);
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
  return planes;
}

// ---------------------------------------------------------------------------------------------------------------
// Blocks.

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
  // A parapet level all round, where the survey has part of it lower.
  if (st.parapet)
    for (const pc of planes.flatMap((pl) => pl.pieces)) {
      const { top } = pc;
      if (top > st.parapet - 0.1 || top < st.parapet - 4.5) continue;
      pc.pts = pc.pts.map(([sv, hv]): P2 => [
        sv,
        hv > top - 0.1 ? st.parapet! : hv,
      ]);
      pc.top = st.parapet;
    }
  let pi = 0;
  for (const pl of planes) {
    pi++;
    const m = pl.m;
    // A part with its own windows (a tower over a lower wing): by the piece's top, or its place.
    const partOf = (pc: Piece) => {
      const sc = (pc.s0 + pc.s1) / 2;
      return st.parts?.find(
        (p) =>
          pc.top >= p.minTop &&
          pc.top <= (p.maxTop ?? Infinity) &&
          (!p.near ||
            Math.hypot(
              pl.ox + pl.nz * sc - p.near[0],
              pl.oz - pl.nx * sc - p.near[1],
            ) <= p.near[2]),
      );
    };
    const isGlass = (pc: Piece): boolean =>
      (partOf(pc)?.style.wall ?? st.wall) === 'glass';
    const glazed = pl.pieces.filter(isGlass);
    if (glazed.length) curtain(o, { ...pl, pieces: glazed }, st, m);
    if (glazed.length === pl.pieces.length) continue;
    // Facade with windows: one grid per plane, each window kept where a piece holds it whole.
    const lines = floorLines(st, topAll);
    const cols = columns(st, pl.s0, pl.s1);
    const mid = (pl.s0 + pl.s1) / 2;
    const fire = (st.fire ?? [])
      .filter(
        (f) =>
          near(f.face, pl.bearing, 25) &&
          (f.near
            ? pl.s1 - pl.s0 > 5 &&
              Math.hypot(
                pl.ox + pl.nz * mid - f.near[0],
                pl.oz - pl.nx * mid - f.near[1],
              ) < f.near[2]
            : pl.s1 - pl.s0 > 8),
      )
      .flatMap((f) => f.at.map((t) => pl.s0 + (pl.s1 - pl.s0) * t));
    for (const [qi, pc] of pl.pieces.entries()) {
      if (isGlass(pc)) continue;
      const part = partOf(pc);
      const ps: BlockStyle = part ? { ...st, ...part.style } : st;
      const wallKey = keyOf(ps);
      const pcols = part ? columns(ps, pl.s0, pl.s1) : cols;
      const wins: Win[] = [];
      const front = pc.grounded ? ps.front : undefined;
      const frontTop = front
        ? (front[front.length - 1].to ?? pc.top)
        : -Infinity;
      const plines = part ? floorLines(ps, topAll) : lines;
      for (const [fi, y] of ps.blind || ps.ribbon ? [] : plines.entries()) {
        const sill =
          fi === 0 ? (ps.firstSill ?? Math.max(ps.win.sill, 1.0)) : ps.win.sill;
        const y1 = y + sill + ps.win.h;
        if (
          y + sill < Math.max(pc.bot + 0.3, frontTop) ||
          y1 > pc.top - Math.max(ps.attic ?? 0.5, ps.skirt?.h ?? 0)
        )
          continue;
        for (const [ci, c] of pcols.entries()) {
          const w = ps.widths?.[ci % ps.widths.length] ?? ps.win.w;
          const y0 = y1 - ps.win.h * (w < 0.7 ? 0.72 : 1);
          const w0 = c - w / 2;
          const w1 = c + w / 2;
          if (w0 < pc.s0 + 0.35 || w1 > pc.s1 - 0.35) continue;
          wins.push({ s0: w0, s1: w1, y0, y1 });
          if (ps.surround?.rows.includes(fi) && w >= 0.7)
            surround(o, { s0: w0, s1: w1, y0, y1 }, ps.surround.color, m);
        }
      }
      // Piers between every window bay (a pilastered front).
      const bayPiers: [number, number][] = [];
      if (ps.piers)
        for (let k = 1; k < pcols.length; k++) {
          const c = (pcols[k - 1] + pcols[k]) / 2;
          if (c - ps.piers.width / 2 > pc.s0 && c + ps.piers.width / 2 < pc.s1)
            bayPiers.push([c - ps.piers.width / 2, c + ps.piers.width / 2]);
        }
      // (`upper`: the wall in two, each with its own windows)
      const cut = ps.upper && ps.upper.from < pc.top ? ps.upper.from : Infinity;
      const tintAt = (y: number): string =>
        y >= cut ? ps.upper!.tint : ps.tint;
      for (const [lo, hi] of cut < Infinity
        ? [
            [-Infinity, cut],
            [cut, Infinity],
          ]
        : [[-Infinity, Infinity]])
        panel(
          o,
          wallKey,
          pc.pts.map(([sv, hv]): P2 => [sv, Math.min(Math.max(hv, lo), hi)]),
          (ps.far ? [] : wins)
            .filter((w) => w.y0 >= lo && w.y0 < hi)
            .map((w) => [
              [w.s0, w.y0],
              [w.s1, w.y0],
              [w.s1, w.y1],
              [w.s0, w.y1],
            ]),
          tintAt(lo),
          m,
        );
      if (ps.stripe)
        for (const y of plines.slice(1)) {
          const y0 = y + ps.win.sill + ps.win.h + 0.1;
          const y1 = Math.min(y0 + ps.stripe.h, pc.top - 0.15);
          if (y0 > pc.bot && y1 > y0 + 0.05)
            o.face(wallKey, pc.s0, y0, pc.s1, y1, 0.012, ps.stripe.color, m);
        }
      for (const z of ps.zones ?? []) zone(o, pl, pc, ps, z, wins, plines, m);
      if (ps.skirt) skirt(o, pc, ps.skirt, m);
      if (front) streetFront(o, pc, front, m);
      if (ps.ribbon && !ps.blind) {
        const end = pl.s1 - pl.s0 > 25 ? ps.ribbon : 0.8;
        const a = Math.max(pc.s0, pl.s0 + end);
        const b = Math.min(pc.s1, pl.s1 - end);
        for (const y of b > a + 0.6 ? plines : []) {
          const y0 = y + ps.win.sill;
          const y1 = y0 + ps.win.h;
          if (
            y0 < Math.max(pc.bot, frontTop) ||
            y1 > pc.top - (ps.attic ?? 0.5)
          )
            continue;
          o.face('glass', a, y0, b, y1, 0.03, '#727a84', m);
          for (
            let x = Math.ceil(a / ps.win.bay) * ps.win.bay;
            x < b;
            x += ps.win.bay
          )
            o.face('paint', x - 0.05, y0, x + 0.05, y1, 0.05, ps.frame, m);
          o.ledge(
            'paint',
            [a, y0 - 0.1, 0],
            [b, y0, 0.08],
            shade(ps.tint, 0.85),
            m,
          );
        }
      }
      for (const [a, b] of bayPiers)
        o.box(
          'paint',
          [a, Math.max(pc.bot, -FOOT), 0],
          [b, pc.top - (st.hip ? 0.1 : 0.3), 0.14],
          ps.piers!.color,
          m,
        );
      for (const [wi, w] of wins.entries())
        window_(o, { ...ps, tint: tintAt(w.y0) }, w, m, h(pi * 997 + qi, wi));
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
  for (const { at, y, face } of st.rounds ?? []) {
    const m = new Matrix4()
      .makeRotationY(Math.PI - (face * Math.PI) / 180)
      .setPosition(at[0], b.base + y, at[1]);
    const disc = (r: number, z: number, color: string): void =>
      o.poly(
        'paint',
        Array.from({ length: 20 }, (_, i): V3 => {
          const t = (i / 20) * Math.PI * 2;
          return [Math.cos(t) * r, Math.sin(t) * r, z];
        }),
        color,
        [0, 0, 1],
        m,
      );
    disc(1.75, 0.05, shade(st.tint, 0.72));
    disc(1.5, 0.07, '#4b4a48');
  }
  antennas(o, s, b.base, st);
  roofFins(o, b.base, st);
  rooftop(o, s, b.base, st);
}

/** A stone surround round a window: toothed sides, a head with a raised keystone. */
function surround(o: Out, w: Win, color: string, m: Matrix4): void {
  const { s0, s1, y0, y1 } = w;
  const c = (s0 + s1) / 2;
  const box = (x0: number, a: number, x1: number, b: number, z = 0.05): void =>
    o.ledge('paint', [x0, a, 0], [x1, b, z], color, m);
  for (const [a, b] of [
    [-1, s0],
    [1, s1],
  ]) {
    box(Math.min(b, b + a * 0.17), y0, Math.max(b, b + a * 0.17), y1);
    for (const y of [y0 + 0.1, (y0 + y1) / 2 - 0.1, y1 - 0.3])
      box(Math.min(b, b + a * 0.27), y, Math.max(b, b + a * 0.27), y + 0.24);
  }
  box(s0 - 0.17, y1, s1 + 0.17, y1 + 0.24);
  box(c - 0.3, y1 + 0.2, c + 0.3, y1 + 0.48, 0.07);
}

/** A stretch of wall in its own finish (`BlockStyle.zones`), a hand in front of the brick, its windows left open. */
function zone(
  o: Out,
  pl: Plane,
  pc: Piece,
  st: BlockStyle,
  z: NonNullable<BlockStyle['zones']>[number],
  wins: Win[],
  lines: number[],
  m: Matrix4,
): void {
  const ends: number[] = [];
  for (const [x, zz] of [z.from, z.to]) {
    const [dx, dz] = [x - pl.ox, zz - pl.oz];
    if (Math.abs(dx * pl.nx + dz * pl.nz) > 0.5) return;
    ends.push(dx * pl.nz - dz * pl.nx);
  }
  let a = Math.max(pc.s0, Math.min(...ends));
  let b = Math.min(pc.s1, Math.max(...ends));
  // (never through a window)
  for (const w of wins) {
    if (w.s0 - 0.15 < a && w.s1 + 0.15 > a) a = w.s1 + 0.15;
    if (w.s0 - 0.15 < b && w.s1 + 0.15 > b) b = w.s0 - 0.15;
  }
  const lo = Math.max(pc.bot, z.low);
  const hi = pc.top - (st.skirt ? st.skirt.h - 0.1 : 0.12);
  if (b - a < 0.6 || hi - lo < 1) return;
  const open = wins.filter((w) => w.s0 > a && w.s1 < b && w.y0 > lo);
  const t = 0.04;
  panel(
    o,
    'render',
    [
      [a, lo],
      [b, lo],
      [b, hi],
      [a, hi],
    ],
    open.map((w) => [
      [w.s0, w.y0],
      [w.s1, w.y0],
      [w.s1, w.y1],
      [w.s0, w.y1],
    ]),
    z.color,
    m,
    t,
  );
  if (!z.timber) {
    // a moulded cornice over the second floor and under the top
    for (const y of [lines[2], hi - 0.3])
      if (y > lo)
        o.ledge('paint', [a - 0.1, y, 0], [b + 0.1, y + 0.3, 0.22], z.color, m);
    return;
  }
  const post = (x: number, y0: number, y1: number): void =>
    o.face('paint', x - 0.07, y0, x + 0.07, y1, t + 0.02, z.timber!, m);
  const rail = (y: number): void =>
    o.face('paint', a, y - 0.07, b, y + 0.07, t + 0.025, z.timber!, m);
  rail(lo + 0.07);
  rail(hi - 0.07);
  for (const y of new Set(open.map((w) => w.y1))) {
    rail(y + 0.08);
    rail(y - st.win.h - 0.08);
  }
  // Posts beside every window column and between them, in the walls between two rails: all the way up.
  const cols = new Map<number, Win>();
  for (const w of open) cols.set(Math.round(w.s0 * 100), w);
  const at = [a + 0.07, b - 0.07];
  for (const w of cols.values()) at.push(w.s0 - 0.08, w.s1 + 0.08);
  at.sort((p, q) => p - q);
  for (const x of at) post(x, lo, hi);
  for (let i = 1; i < at.length; i++) {
    const [p, q] = [at[i - 1], at[i]];
    if (q - p < 0.75) continue;
    const c = (p + q) / 2;
    if ([...cols.values()].some((w) => c > w.s0 && c < w.s1)) continue;
    post(c, lo, hi);
  }
}

/** Roof tiles laid steeply over the top of a wall (`BlockStyle.skirt`), their eaves standing out over it. */
function skirt(
  o: Out,
  pc: Piece,
  { h, tiles }: NonNullable<BlockStyle['skirt']>,
  m: Matrix4,
): void {
  const [y0, y1] = [pc.top - h, pc.top + 0.08];
  if (y0 < pc.bot) return;
  const [a, b] = [pc.s0 - 0.3, pc.s1 + 0.3];
  const pts: V3[] = [
    [a, y0, 0.45],
    [b, y0, 0.45],
    [pc.s1, y1, 0.07],
    [pc.s0, y1, 0.07],
  ];
  const want: V3 = [0, 0.3, 1];
  o.poly('shingles', pts, tiles, want, m, roofUv(pts, [0, 0, 1]));
  o.poly(
    'paint',
    [
      [a, y0, 0],
      [b, y0, 0],
      [b, y0, 0.45],
      [a, y0, 0.45],
    ],
    shade(tiles, 0.5),
    [0, -1, 0],
    m,
  );
}

/** The layers of a street front (`BlockStyle.front`): shop glass with its posts, brick with grooves, proud bands. */
function streetFront(
  o: Out,
  pc: Piece,
  front: NonNullable<BlockStyle['front']>,
  m: Matrix4,
): void {
  const { s0, s1 } = pc;
  const posts = (pitch: number): number[] => {
    const n = Math.max(1, Math.round((s1 - s0) / pitch));
    return Array.from({ length: n + 1 }, (_, i) => s0 + ((s1 - s0) * i) / n);
  };
  for (const { from, to, of, color, out = 0, slits, columns: col } of front) {
    const y0 = from <= 0 ? -FOOT : from;
    const y1 = to ?? pc.top + 0.07;
    if (of === 'band')
      o.box('paint', [s0 - out, y0, -0.05], [s1 + out, y1, out], color, m);
    else if (of === 'brick') {
      o.face('paleBrick', s0, y0, s1, y1, 0.02, color, m);
      for (const c of slits ? posts(slits).slice(1, -1) : [])
        o.face(
          'paint',
          c - 0.14,
          Math.max(y0, 0.2),
          c + 0.14,
          y1,
          0.03,
          shade(color, 0.35),
          m,
        );
    } else {
      o.face('glass', s0, y0, s1, y1, 0.03, color, m);
      for (const c of posts(2.4))
        o.box('metal', [c - 0.05, y0, 0], [c + 0.05, y1, 0.09], '#3a3c3e', m);
    }
    const at = col ? posts(col.every) : [];
    for (const [i, c] of at.entries()) {
      // the end ones stand on the corners
      const w = col!.width / 2;
      const x = Math.min(Math.max(c, s0 + w - 0.2), s1 - w + 0.2);
      o.box('paint', [x - w, y0, 0], [x + w, y1, 0.22], col!.color, m);
      if (col!.arch && i > 0)
        blindArch(o, (at[i - 1] + c) / 2, 1.35, y1 - 1, col!.color, m);
    }
  }
}

/** The surround of a blind round-headed arch: half width `r` to the inside, crown at `top`. */
function blindArch(
  o: Out,
  c: number,
  r: number,
  top: number,
  color: string,
  m: Matrix4,
): void {
  const w = 0.4;
  const spring = top - r - w;
  for (const side of [-1, 1]) {
    const a = c + side * r;
    const b = a + side * w;
    o.box(
      'paint',
      [Math.min(a, b), -FOOT, 0],
      [Math.max(a, b), spring, 0.12],
      color,
      m,
    );
  }
  const at = (k: number, rr: number): V3 => [
    c - Math.cos((k / 10) * Math.PI) * rr,
    spring + Math.sin((k / 10) * Math.PI) * rr,
    0.12,
  ];
  for (let k = 0; k < 10; k++)
    o.poly(
      'paint',
      [at(k, r), at(k, r + w), at(k + 1, r + w), at(k + 1, r)],
      color,
      [0, 0, 1],
      m,
    );
}

/** Phone antennas: white panels on thin poles along the roof edge. */
function antennas(o: Out, s: Shape, base: number, st: BlockStyle): void {
  for (const { from, to, n } of st.antennas ?? [])
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0;
      const x = from[0] + (to[0] - from[0]) * t;
      const z = from[1] + (to[1] - from[1]) * t;
      const roof = Math.max(
        ...s.roofs
          .filter((r) => {
            const ring: P2[] = [];
            for (let k = 0; k < r.length; k += 3) ring.push([r[k], r[k + 1]]);
            return inside(x, z, ring);
          })
          .map((r) => r[2]),
      );
      if (!Number.isFinite(roof)) continue;
      const m = new Matrix4()
        .makeRotationY(-Math.atan2(to[1] - from[1], to[0] - from[0]))
        .setPosition(x, base + roof - PARAPET, z);
      o.box('metal', [-0.04, 0, -0.04], [0.04, 3, 0.04], '#8c9094', m);
      o.box('paint', [-0.17, 1, 0.04], [0.17, 3.1, 0.2], '#e3e5e5', m);
    }
}

/** What the scan shows standing on the roof (rooftops.json): stair and lift houses with a door, thin ones chimneys. */
function rooftop(o: Out, s: Shape, base: number, st: BlockStyle): void {
  const list = (rooftops as Record<string, number[][]>)[s.bin] ?? [];
  for (const [x, z, w, d, a, roof, rise] of list) {
    const m = new Matrix4()
      .makeRotationY(-a)
      .setPosition(x, base + roof - PARAPET, z);
    const top = PARAPET + rise;
    const glass = st.wall === 'glass';
    const wall = glass ? '#8b9096' : shade(st.tint, 0.88);
    const key: MatKey = glass || st.wall === 'render' ? 'render' : 'paleBrick';
    o.box(key, [-w / 2, 0, -d / 2], [w / 2, top, d / 2], wall, m);
    const [cw, cd] = [w / 2 + 0.06, d / 2 + 0.06];
    o.box('paint', [-cw, top, -cd], [cw, top + 0.1, cd], st.coping, m);
    if (Math.min(w, d) < 1.6) continue;
    const mk = m.clone().multiply(new Matrix4().setPosition(0, 0, d / 2));
    o.face('paint', -0.45, 0.1, 0.45, 2.15, 0.02, '#4a4d50', mk);
  }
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
  const f = st.frameWidth ?? 0.055;
  const z = d + 0.04;
  const fc = st.frame;
  o.face('paint', s0, y0, s1, y0 + f, z, fc, m);
  o.face('paint', s0, y1 - f, s1, y1, z, fc, m);
  o.face('paint', s0, y0, s0 + f, y1, z, fc, m);
  o.face('paint', s1 - f, y0, s1, y1, z, fc, m);
  const ym = (y0 + y1) / 2;
  const sc = (s0 + s1) / 2;
  const bar = st.panes ? 0.06 : 0.03;
  if (st.panes)
    for (const [i, a, b] of [
      [0, s0, sc],
      [1, sc, s1],
    ]) {
      // (the right one mostly pale)
      const k = Math.floor(((r * (7 + 6 * i)) % 1) * (st.panes.length - i));
      o.face('paint', a, y0, b, y1, d + 0.02, st.panes[k], m);
    }
  else o.face('paint', s0, ym - 0.035, s1, ym + 0.035, z, fc, m);
  if (s1 - s0 > 1.1) o.face('paint', sc - bar, y0, sc + bar, y1, z, fc, m);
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
  const pale =
    st.light &&
    st.light.bearings.some((b) => near(b, pl.bearing, 12)) &&
    pl.s1 - pl.s0 <= (st.light.maxWidth ?? Infinity);
  for (const pc of pl.pieces) {
    const sc = (pc.s0 + pc.s1) / 2;
    const from = (x: number, z: number): number =>
      Math.hypot(pl.ox + pl.nz * sc - x, pl.oz - pl.nx * sc - z);
    // Bands of one look, bottom to top: the lobby's dark glass, rows below the light band's step, the band above.
    const light = pale ? st.light! : undefined;
    const step =
      light?.steps?.find(([x, z]) => from(x, z) < 0.7)?.[2] ?? -Infinity;
    const lobby = light?.lobby ?? -Infinity;
    if (!light || step >= pc.top)
      glassBand(o, pc, pc.bot, pc.top, st, undefined, m);
    else {
      const y = Math.max(step, lobby, pc.bot);
      if (y > pc.bot) glassBand(o, pc, pc.bot, y, st, undefined, m);
      glassBand(o, pc, y, pc.top, st, light, m);
    }
    for (const c of light?.canopy ?? []) {
      if (from(...c.at) > c.r || pc.bot > c.from) continue;
      const [a, b] = [pc.s0 - c.out * 0.4, pc.s1 + c.out * 0.4];
      o.box('paint', [a, c.from, 0], [b, c.to, c.out], light!.tint, m);
      for (const y of [c.from, (c.from + c.to) / 2, c.to])
        o.box(
          'metal',
          [a, y - 0.06, 0],
          [b, y + 0.06, c.out + 0.04],
          light!.stripe ?? st.frame,
          m,
        );
    }
    o.box(
      'paint',
      [pc.s0, pc.top - 0.3, -0.25],
      [pc.s1, pc.top + 0.05, 0.1],
      st.coping,
      m,
    );
  }
}

/** Part of a curtain wall between two heights: panes, mullions on the pane grid, spandrels at each floor. */
function glassBand(
  o: Out,
  pc: Piece,
  bot: number,
  top: number,
  st: BlockStyle,
  light: BlockStyle['light'],
  m: Matrix4,
): void {
  const mullion = light ? (light.stripe ?? st.frame) : (st.mullion ?? st.frame);
  // A piece cut at a height: its outline held between the two.
  const pts = pc.pts.map(([sv, hv]): P2 => [
    sv,
    Math.min(Math.max(hv, bot === pc.bot ? -Infinity : bot), top),
  ]);
  // The lighter panes are opaque-looking glass: a flat colour, not the dark pane texture.
  o.poly(
    light ? 'paint' : 'glass',
    pts.map(([sv, hv]): V3 => [sv, hv, 0]),
    light ? light.tint : st.tint,
    [0, 0, 1],
    m,
    pts.map(([sv, hv]): P2 => [sv / st.win.bay, hv / st.floor]),
  );
  // Rows of lighter glass (`rows`: every other one; the `light` band: all), a few panes at a time a shade apart.
  const pane = light?.tint ?? st.rows;
  const run = 3 * st.win.bay;
  for (let k = light ? 0 : 1; pane; k += light ? 1 : 2) {
    const y = st.ground + (k * st.floor) / 2;
    if (y >= top - 0.3) break;
    const lo = Math.max(y, bot);
    const hi = Math.min(y + st.floor / 2, top);
    if (hi - lo < 0.2) continue;
    for (let i = Math.floor(pc.s0 / run); i * run < pc.s1; i++) {
      const a = Math.max(pc.s0, i * run);
      const b = Math.min(pc.s1, (i + 1) * run);
      const v = hash3(i, k, Math.round(pc.s0 * 10), 80) / 4294967296;
      if (b - a > 0.05)
        o.face('paint', a, lo, b, hi, 0.03, shade(pane, 0.88 + 0.24 * v), m);
    }
  }
  const y0 = Math.max(bot, 0);
  for (
    let sv = Math.ceil(pc.s0 / st.win.bay) * st.win.bay;
    sv < pc.s1 - 0.05;
    sv += st.win.bay
  )
    o.box('metal', [sv - 0.05, y0, 0], [sv + 0.05, top, 0.07], mullion, m);
  // Panes half a storey high.
  for (let y = st.ground; y < top - 0.3; y += st.floor / 2)
    if (y > bot)
      o.box(
        'metal',
        [pc.s0, y - 0.06, 0],
        [pc.s1, y + 0.05, 0.05],
        light ? mullion : shade(mullion, 1.1),
        m,
      );
}

/** Quarter arches of dark glass standing on the roof edge, open below on upright legs. */
function roofFins(o: Out, base: number, st: BlockStyle): void {
  for (const { from, to, base: low, top } of st.fins ?? []) {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const m = new Matrix4()
      .makeRotationY(-Math.atan2(to[1] - from[1], to[0] - from[0]))
      .setPosition(from[0], base, from[1]);
    const open = low + (top - low) * 0.38;
    const arch: P2[] = [[0, open]];
    for (let i = 0; i <= 8; i++) {
      const t = ((8 - i) / 8) * (Math.PI / 2);
      arch.push([Math.cos(t) * len, open + Math.sin(t) * (top - open)]);
    }
    for (const side of [1, -1]) {
      const z = side * 0.3;
      o.poly(
        'glass',
        arch.map(([x, y]): V3 => [x, y, z]),
        st.tint,
        [0, 0, side],
        m,
        arch.map(([x, y]): P2 => [x / st.win.bay, y / st.floor]),
      );
    }
    for (let i = 0; i < arch.length; i++) {
      const [a, b] = [arch[i], arch[(i + 1) % arch.length]];
      o.poly(
        'metal',
        [
          [a[0], a[1], -0.35],
          [b[0], b[1], -0.35],
          [b[0], b[1], 0.35],
          [a[0], a[1], 0.35],
        ],
        '#3b3f46',
        i === 0 ? [-1, 0, 0] : i === arch.length - 1 ? [0, -1, 0] : [0.5, 1, 0],
        m,
      );
    }
    for (const x of [0.15, len * 0.33, len * 0.66, len - 0.3])
      o.box(
        'metal',
        [x - 0.1, low - 0.5, -0.1],
        [x + 0.1, open, 0.1],
        '#3b3f46',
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
  // The survey splits a face into pieces: a stack may cross from one to the next where they touch.
  const sorted = [...pl.pieces].sort((p, q) => p.s0 - q.s0);
  const holds = (a: number, b: number, y: number): boolean => {
    let x = a;
    for (const pc of sorted)
      if (pc.s0 < x + 0.05 && y >= pc.bot + 1 && y <= pc.top - 2.5)
        x = Math.max(x, pc.s1);
    return x >= b;
  };
  const spans: [number, number][] =
    bal.at && pl.s1 - pl.s0 > 12
      ? bal.at.map((t) => {
          const c = pl.s0 + (pl.s1 - pl.s0) * t;
          return [c - bal.width! / 2, c + bal.width! / 2];
        })
      : sorted
          .filter((pc) => pc.s1 - pc.s0 >= 4)
          .map((pc) => [pc.s0 + 0.4, pc.s1 - 0.4]);
  for (const [a, b] of spans)
    for (const [i, y] of lines.entries()) {
      if (i < bal.from || y > top - 3 || !holds(a, b, y)) continue;
      o.box('paint', [a, y - 0.18, 0], [b, y, 1.4], '#d8d4ca', m);
      o.box('paint', [a, y, 1.34], [b, y + 1.0, 1.4], bal.rail, m);
      o.box('paint', [a, y, 0], [a + 0.06, y + 1.0, 1.4], bal.rail, m);
      o.box('paint', [b - 0.06, y, 0], [b, y + 1.0, 1.4], bal.rail, m);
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
      const e = [1, -1].find(
        (k) =>
          hp.gable &&
          Math.hypot(
            x + (k * ca * W) / 2 - hp.gable[0],
            z + (k * sa * W) / 2 - hp.gable[1],
          ) < 6,
      );
      if (e) {
        pedimentRoof(o, m, e, W / 2, D / 2, yE, ridge, st);
        continue;
      }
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

/** A roof along local x: a white pediment at its `e` (+-1) end, hipped at the other. */
function pedimentRoof(
  o: Out,
  m: Matrix4,
  e: number,
  hw: number,
  hd: number,
  eave: number,
  ridge: number,
  st: BlockStyle,
): void {
  const [L, D] = [hw + 0.4, hd + 0.4];
  const white = st.coping;
  const tiles = st.hip!.tiles;
  const hip: V3 = [-e * (L - D), ridge, 0];
  const top: V3 = [e * L, ridge, 0];
  for (const k of [1, -1]) {
    const a: V3 = [-e * L, eave, k * D];
    const b: V3 = [e * L, eave, k * D];
    o.poly('roofing', [a, b, top, hip], tiles, [0, 1, k * 0.3], m);
    o.box(
      'paint',
      [-L, eave - 0.35, k > 0 ? hd : -D],
      [L, eave - 0.02, k > 0 ? D : -hd],
      white,
      m,
    );
    // raking cornice and its underside
    o.poly(
      'paint',
      [[b[0], eave - 0.35, b[2]], b, top, [top[0], ridge - 0.35, 0]],
      white,
      [e, 0, 0],
      m,
    );
    o.poly(
      'paint',
      [
        [e * L, eave - 0.35, k * D],
        [e * L, ridge - 0.35, 0],
        [e * hw, ridge - 0.35, 0],
        [e * hw, eave - 0.35, k * D],
      ],
      white,
      [0, -1, 0],
      m,
    );
  }
  o.poly(
    'roofing',
    [[-e * L, eave, -D], [-e * L, eave, D], hip],
    tiles,
    [-e * 0.3, 1, 0],
    m,
  );
  o.poly(
    'render',
    [
      [e * hw, eave - 0.1, -hd],
      [e * hw, eave - 0.1, hd],
      [e * hw, ridge - 0.05, 0],
    ],
    white,
    [e, 0, 0],
    m,
  );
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

// ---------------------------------------------------------------------------------------------------------------

function* build(world: World): Generator<void, Group> {
  const bucket = new Bucket();
  const ground = { normal: new Vector3() } as GroundSample;
  const land = (x: number, z: number): number => {
    world.sampleGround(x, z, ground);
    return ground.height;
  };
  for (const b of BUILDINGS) {
    const base = baseOf(b.shape);
    const tile = `kew ${Math.floor(b.shape.rect[0] / 128)},${Math.floor(b.shape.rect[1] / 128)}`;
    const o = new Out(new Frame(bucket, tile, undefined, { x: 0, z: 0 }));
    const bb: Building = { ...b, base };
    if (b.style.type === 'house') buildTudor(o, b.shape, base, b.style, land);
    else if (b.style.type === 'row') buildRow(o, b.shape, base, b.style);
    else if (b.style.type === 'shop') buildShop(o, b.shape, base, b.style);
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
  id: 'jackie-kew-buildings',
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
