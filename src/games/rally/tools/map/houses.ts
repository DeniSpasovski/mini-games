import type { InstancedMesh, Mesh, Object3D } from 'three';
import { Matrix4, Vector3 } from 'three';
import { facadePhotosReady } from '../../engine/facade-textures';
import type { BuildingDef } from '../../maps/shared/types';
import { canopyOf } from '../../world/aerial-trees';
import { buildRoadMesh } from '../../world/road-mesh';
import type { World } from '../../world/world';
import { Screen } from './screen';
import { around, thingsIn } from './things';

/**
 * What the driver sees of every building along a stage (`rank`), and whether its outline is the real one (`outline`).
 * Both draw the map's own meshes into small pictures (screen.ts), from the road.
 */

/** Cell of the triangle index (m), and how far a driver's view is drawn (m). */
const CELL = 40;
const FAR = 420;
/** A triangle this far outside a footprint still is that building: eaves, a stoop (m). */
const ROUND = 1.2;

export const ringOf = (b: BuildingDef): [number, number][] => {
  const ring: [number, number][] = [];
  if (b.poly && b.poly.length >= 6)
    for (let i = 0; i < b.poly.length; i += 2)
      ring.push([b.x + b.poly[i], b.z + b.poly[i + 1]]);
  else {
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    for (const [u, v] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ])
      ring.push([
        b.x + u * b.w * c - v * b.d * s,
        b.z + u * b.w * s + v * b.d * c,
      ]);
  }
  return ring;
};

/** Distance from (x, z) to a ring (0 inside). */
function toRing(x: number, z: number, r: [number, number][]): number {
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[j];
    const [bx, bz] = r[i];
    if (az > z !== bz > z && x < ax + ((z - az) * (bx - ax)) / (bz - az))
      inside = !inside;
    const l = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
    const t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l;
    const k = Math.max(0, Math.min(1, t));
    best = Math.min(
      best,
      Math.hypot(ax + k * (bx - ax) - x, az + k * (bz - az) - z),
    );
  }
  return inside ? 0 : best;
}

interface Soup {
  /** Nine numbers a triangle. */
  t: number[];
  /** The building each belongs to, 0 = anything else. */
  id: number[];
}

export interface Town {
  world: World;
  cells: Map<string, Soup>;
  /** Triangles of one building. */
  own: Map<number, number[]>;
  /** Buildings a landmark draws. */
  byHand: Set<number>;
  buildings: Map<number, BuildingDef>;
}

/** Every mesh within sight of the stage from `from` to `to`, its triangles by place and by building. */
export async function townOf(
  world: World,
  from = 0,
  to = world.stageRoad.length,
): Promise<Town> {
  const wanted = new Set<string>();
  for (let d = from; d <= to + CELL; d += CELL) {
    const s = world.stageRoad.at(d);
    const n = Math.ceil(FAR / CELL);
    const [cu, cv] = [Math.floor(s.x / CELL), Math.floor(s.z / CELL)];
    for (let u = cu - n; u <= cu + n; u++)
      for (let v = cv - n; v <= cv + n; v++) wanted.add(`${u},${v}`);
  }
  // (node has no pictures to wait for, but the makers ask)
  while (!facadePhotosReady) await new Promise((r) => setTimeout(r, 5));
  const defs = world.map.buildings ?? [];
  const buildings = new Map(defs.map((b) => [b.id, b]));
  const rings = new Map(defs.map((b) => [b.id, ringOf(b)]));
  const grid = new Map<string, number[]>();
  for (const [id, ring] of rings) {
    const xs = ring.map((p) => p[0]);
    const zs = ring.map((p) => p[1]);
    for (
      let u = Math.floor((Math.min(...xs) - ROUND) / 10);
      u <= Math.floor((Math.max(...xs) + ROUND) / 10);
      u++
    )
      for (
        let v = Math.floor((Math.min(...zs) - ROUND) / 10);
        v <= Math.floor((Math.max(...zs) + ROUND) / 10);
        v++
      ) {
        const k = `${u},${v}`;
        const list = grid.get(k);
        if (list) list.push(id);
        else grid.set(k, [id]);
      }
  }
  const owner = (x: number, z: number): number => {
    let best = ROUND;
    let id = 0;
    for (const i of grid.get(`${Math.floor(x / 10)},${Math.floor(z / 10)}`) ??
      []) {
      const d = toRing(x, z, rings.get(i)!);
      if (d < best) {
        best = d;
        id = i;
      }
    }
    return id;
  };

  const town: Town = {
    world,
    cells: new Map(),
    own: new Map(),
    byHand: new Set(),
    buildings,
  };
  const p = [new Vector3(), new Vector3(), new Vector3()];
  const addMesh = (m: Mesh, at: Matrix4, house: boolean, hand: boolean) => {
    const pos = m.geometry.getAttribute('position');
    if (!pos) return;
    const index = m.geometry.index;
    const n = index ? index.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      p.forEach((v, k) =>
        v
          .fromBufferAttribute(pos, index ? index.getX(i + k) : i + k)
          .applyMatrix4(at),
      );
      const [a, b, c] = p;
      const x = (a.x + b.x + c.x) / 3;
      const z = (a.z + b.z + c.z) / 3;
      const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      if (!wanted.has(k)) continue;
      const id = house ? owner(x, z) : 0;
      const nine = [a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z];
      let soup = town.cells.get(k);
      if (!soup) town.cells.set(k, (soup = { t: [], id: [] }));
      soup.t.push(...nine);
      soup.id.push(id);
      if (!id) continue;
      if (hand) town.byHand.add(id);
      const mine = town.own.get(id);
      if (mine) mine.push(...nine);
      else town.own.set(id, [...nine]);
    }
  };
  const road = buildRoadMesh(world);
  road.updateMatrixWorld(true);
  const first = road.children.findIndex((c) => c.name === 'buildings');
  road.children.forEach((child: Object3D, n) =>
    child.traverse((o) => {
      const m = o as InstancedMesh;
      if (!m.isMesh) return;
      // (the landmarks come after the buildings)
      const house = first >= 0 && n >= first;
      if (!m.isInstancedMesh)
        return addMesh(m, m.matrixWorld, house, n > first);
      const at = new Matrix4();
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, at);
        addMesh(m, at.premultiply(m.matrixWorld), false, false);
      }
    }),
  );
  return town;
}

/** The chase camera at racing speed (game/camera-rig.ts), `along` the stage: eye, aim and field of view. */
function driver(world: World, along: number) {
  const road = world.stageRoad;
  const point = (d: number, up: number) => {
    const s = road.at(d);
    return [s.x, world.heightAt(s.x, s.z) + up, s.z];
  };
  return { eye: point(along - 6.3, 3.4), at: point(along + 2.5, 1.4), fov: 67 };
}

export interface Ranked {
  id: number;
  /** Share of all the building pixels of the drive, %. */
  share: number;
  /** Where it is largest on the screen, and how much of the screen it then fills, %. */
  along: number;
  peak: number;
  byHand: boolean;
}

/** Every building's share of the driver's screen over the stage, largest first. */
export function rank(
  town: Town,
  from: number,
  to: number,
  every = 20,
): { list: Ranked[]; buildings: number } {
  const { world } = town;
  const screen = new Screen(240, 135);
  const heights = new Map<string, number>();
  const ground = (u: number, v: number, step: number): number => {
    const k = `${step},${u},${v}`;
    let y = heights.get(k);
    if (y === undefined)
      heights.set(k, (y = world.gen.height(u * step, v * step)));
    return y;
  };
  const sum = new Map<number, { px: number; peak: number; along: number }>();
  let all = 0;
  let views = 0;
  const spot = new Map<string, ReturnType<typeof thingsIn>>();
  const treesAt = (u: number, v: number) => {
    const k = `${u},${v}`;
    let list = spot.get(k);
    if (!list)
      spot.set(
        k,
        (list = thingsIn(world, [
          around((u + 0.5) * CELL, (v + 0.5) * CELL, CELL / 2),
        ]).filter((t) => t.group === 'tree' && t.instance)),
      );
    return list;
  };
  for (
    let d = from + 6;
    d <= Math.min(to, world.stageRoad.length);
    d += every
  ) {
    const { eye, at, fov } = driver(world, d);
    screen.look(eye, at, fov);
    views++;
    const dx = at[0] - eye[0];
    const dz = at[2] - eye[2];
    const l = Math.hypot(dx, dz);
    const inView = (x: number, z: number, r: number) => {
      const a = ((x - eye[0]) * dx + (z - eye[2]) * dz) / l;
      const s = Math.abs((x - eye[0]) * dz - (z - eye[2]) * dx) / l;
      return a > -r && a < FAR + r && s < a * 1.2 + r * 2;
    };
    // The land: fine near the road, coarse far off.
    for (const [step, near, far] of [
      [4, 0, 80],
      [16, 72, FAR],
    ]) {
      const n = Math.ceil(far / step);
      const [cu, cv] = [Math.round(eye[0] / step), Math.round(eye[2] / step)];
      for (let u = cu - n; u < cu + n; u++)
        for (let v = cv - n; v < cv + n; v++) {
          const off = Math.hypot(u * step - eye[0], v * step - eye[2]);
          if (off < near || off > far || !inView(u * step, v * step, step))
            continue;
          const q = [
            [u, v],
            [u + 1, v],
            [u + 1, v + 1],
            [u, v + 1],
          ].map(([a, b]) => [a * step, ground(a, b, step), b * step]);
          screen.triangle([...q[0], ...q[1], ...q[2]], 0, 0);
          screen.triangle([...q[0], ...q[2], ...q[3]], 0, 0);
        }
    }
    const n = Math.ceil(FAR / CELL);
    const [cu, cv] = [Math.floor(eye[0] / CELL), Math.floor(eye[2] / CELL)];
    for (let u = cu - n; u <= cu + n; u++)
      for (let v = cv - n; v <= cv + n; v++) {
        if (!inView((u + 0.5) * CELL, (v + 0.5) * CELL, CELL * 0.8)) continue;
        const soup = town.cells.get(`${u},${v}`);
        if (soup)
          for (let i = 0; i < soup.id.length; i++)
            screen.triangle(soup.t, i * 9, soup.id[i]);
        for (const t of treesAt(u, v)) {
          const c = canopyOf(t.instance!.asset, t.instance!.variant);
          const k = t.instance!.scale;
          screen.crown(
            t.x,
            t.instance!.y + c.height * k,
            t.z,
            c.radius * k,
            c.ry * k,
            0,
          );
        }
      }
    const here = new Map<number, number>();
    for (const id of screen.id)
      if (id > 0) here.set(id, (here.get(id) ?? 0) + 1);
    for (const [id, px] of here) {
      all += px;
      let s = sum.get(id);
      if (!s) sum.set(id, (s = { px: 0, peak: 0, along: d }));
      s.px += px;
      if (px > s.peak) {
        s.peak = px;
        s.along = d;
      }
    }
  }
  const size = screen.w * screen.h;
  return {
    buildings: (all / (views * size)) * 100,
    list: [...sum]
      .map(([id, s]) => ({
        id,
        share: (s.px / all) * 100,
        along: s.along,
        peak: (s.peak / size) * 100,
        byHand: town.byHand.has(id),
      }))
      .sort((a, b) => b.share - a.share),
  };
}

/** What the laser scan saw of a building (scripts/realmap/nyc_tops.py): heights in cm, world y. */
export interface Top {
  x: number;
  z: number;
  ground: number;
  seen: number;
  /** The year it was built, if that is after the scan. */
  newer?: number;
  rows: (number | null)[][];
}

export interface Outline {
  id: number;
  /** Distance along the stage it is looked at from, and how far off it stands (m). */
  along: number;
  off: number;
  /** Shared area of the two outlines over their joint area, %. */
  overlap: number;
  /** The roof line, game less scan (m): the middle, and how far nine in ten of its columns are off at most. */
  high: number;
  rough: number;
  /** Width of the outline, game less scan (m). */
  wide: number;
  /** Seen from above: the share of its roof within ROOF_FIT of the scan (%), and the middle of game less scan (m). */
  roof: number;
  above: number;
  /** Game less scan (m) by scan cell, from above (NaN = no roof in one of them). */
  diff: number[][];
  seen: number;
  newer?: number;
  /** The two outlines: 1 = scan only, 2 = game only, 3 = both. */
  mask: { w: number; h: number; px: Uint8Array };
}

/** The game's roof this near the scan's is the same roof (m). */
const ROOF_FIT = 1;

/** The game's roof over the scan's, cell by cell from above. */
function roofFit(own: number[], top: Top, cell: number) {
  const wide = top.rows[0].length;
  const high = new Float32Array(wide * top.rows.length).fill(-Infinity);
  for (let t = 0; t < own.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = own.slice(t, t + 9);
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(area) < 1e-4) continue;
    const col = (x: number) => (x - top.x) / cell - 0.5;
    const row = (z: number) => (z - top.z) / cell - 0.5;
    const i1 = Math.min(wide - 1, Math.floor(col(Math.max(ax, bx, cx))));
    const j1 = Math.min(
      top.rows.length - 1,
      Math.floor(row(Math.max(az, bz, cz))),
    );
    for (
      let j = Math.max(0, Math.ceil(row(Math.min(az, bz, cz))));
      j <= j1;
      j++
    )
      for (
        let i = Math.max(0, Math.ceil(col(Math.min(ax, bx, cx))));
        i <= i1;
        i++
      ) {
        const x = top.x + (i + 0.5) * cell;
        const z = top.z + (j + 0.5) * cell;
        const u = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / area;
        const v = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const y = ay + u * (by - ay) + v * (cy - ay);
        if (y > high[j * wide + i]) high[j * wide + i] = y;
      }
  }
  const diff = top.rows.map((r, j) =>
    r.map((y, i) => {
      const g = high[j * wide + i];
      return y !== null && g > -Infinity ? g - y / 100 : NaN;
    }),
  );
  const off = diff
    .flat()
    .filter((d) => !Number.isNaN(d))
    .sort((a, b) => a - b);
  // (no roof seen by both: nothing fits)
  const fits = off.filter((d) => Math.abs(d) <= ROOF_FIT).length;
  return {
    roof: off.length ? (fits / off.length) * 100 : 0,
    above: off.length ? off[off.length >> 1] : NaN,
    diff,
  };
}

/** The game's outline of a building over the scan's, from the road at `along`. */
export function outline(
  town: Town,
  id: number,
  along: number,
  top: Top,
  cell: number,
): Outline | undefined {
  const { world } = town;
  const own = town.own.get(id);
  const b = town.buildings.get(id);
  if (!own || !b) return undefined;
  const s = world.stageRoad.at(along);
  const eye = [s.x, world.heightAt(s.x, s.z) + 2.2, s.z];
  const ground = top.ground / 100;
  const off = Math.hypot(b.x - eye[0], b.z - eye[2]);
  const reach = Math.max(b.w, b.d, b.h * 1.5) * 0.75 + 3;
  const fov = (Math.atan(reach / Math.max(off, reach)) * 360) / Math.PI;
  const at = [b.x, ground + b.h / 2, b.z];
  const game = new Screen(200, 200);
  const scan = new Screen(200, 200);
  game.look(eye, at, fov);
  scan.look(eye, at, fov);
  for (let i = 0; i < own.length; i += 9) game.triangle(own, i, 1);
  const box = (x: number, z: number, y0: number, y1: number) => {
    const e = cell / 2;
    const P = (u: number, v: number, y: number) => [x + u * e, y, z + v * e];
    for (const [u, v] of [
      [1, 1],
      [-1, 1],
    ]) {
      // (two upright sheets across each cell and its lid: enough for an outline)
      const q = [P(-u, -v, y0), P(u, v, y0), P(u, v, y1), P(-u, -v, y1)];
      scan.triangle([...q[0], ...q[1], ...q[2]], 0, 1);
      scan.triangle([...q[0], ...q[2], ...q[3]], 0, 1);
    }
    const q = [P(-1, -1, y1), P(1, -1, y1), P(1, 1, y1), P(-1, 1, y1)];
    scan.triangle([...q[0], ...q[1], ...q[2]], 0, 1);
    scan.triangle([...q[0], ...q[2], ...q[3]], 0, 1);
  };
  top.rows.forEach((row, j) =>
    row.forEach((y, i) => {
      if (y !== null)
        box(
          top.x + (i + 0.5) * cell,
          top.z + (j + 0.5) * cell,
          ground,
          y / 100,
        );
    }),
  );
  // Only what stands over the scan's ground counts: walls run on under the land, and the land may hide their foot.
  const level =
    game.h / 2 - (game.seen(b.x, ground, b.z)[1] / off) * game.focal;
  const { w, h } = game;
  const px = new Uint8Array(w * h);
  let both = 0;
  let any = 0;
  const lines: number[] = [];
  let [gameWide, scanWide] = [0, 0];
  for (let x = 0; x < w; x++) {
    let [g, r] = [-1, -1];
    for (let y = 0; y < Math.min(h, level); y++) {
      const a = scan.id[y * w + x] > 0;
      const c = game.id[y * w + x] > 0;
      px[y * w + x] = (a ? 1 : 0) + (c ? 2 : 0);
      if (a && c) both++;
      if (a || c) any++;
      if (a && r < 0) r = y;
      if (c && g < 0) g = y;
    }
    if (g >= 0) gameWide++;
    if (r >= 0) scanWide++;
    if (g >= 0 && r >= 0) lines.push(((r - g) * off) / game.focal);
  }
  if (!lines.length) return undefined;
  const mid = (v: number[], k: number) =>
    [...v].sort((a, c) => a - c)[
      Math.min(v.length - 1, Math.floor(v.length * k))
    ];
  const { roof, above, diff } = roofFit(own, top, cell);
  return {
    id,
    along,
    off,
    roof,
    above,
    diff,
    overlap: (both / any) * 100,
    high: mid(lines, 0.5),
    rough: mid(lines.map(Math.abs), 0.9),
    wide: ((gameWide - scanWide) * off) / game.focal,
    seen: top.seen * 100,
    newer: top.newer,
    mask: { w, h, px },
  };
}
