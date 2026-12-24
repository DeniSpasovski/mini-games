import { ShapeUtils, Vector2 } from 'three';
import { hash3 } from '../../../shared/rng';
import type { FacadeId } from '../engine/facade-textures';
import type { BuildingDef } from '../maps/shared/types';
import { box, newAcc, rgb, tri, type Acc } from './building-kit';

/**
 * A New York house as the city records it (BuildingDef.lot): the brick rows, frame houses, walk-ups and garages of the
 * 1920s-30s neighbourhoods along the parkway. Walls and roofs come from the lot's shape (the city's 3-D model, or a pitched roof measured on the lidar),
 * else from the footprint. Windows and doors are quads placed where they fit on each wall, not a texture repeated over
 * it; near the stage road come stoops, porches, cornices, fire escapes and chimneys.
 */

export const PERIOD_LAYERS: FacadeId[] = [
  'facade_wall_brick',
  'facade_wall_siding',
  'facade_wall_render',
  'facade_win_sash',
  'facade_win_frame',
  'facade_win_shutter',
  'facade_door',
  'facade_shop',
  'facade_roller',
];
const [BRICK, SIDING, RENDER, SASH, FRAME, SHUTTER, DOOR, SHOP, ROLLER] =
  PERIOD_LAYERS.map((_, i) => i);
/** No texture: the vertex colour alone. */
const PLAIN = -1;

/** Metres to the stage road: windows and doors up to here, the street-side details up to the second. */
export const PERIOD_DRAWN = 160;
const DETAILED = 90;
/** The texture tile of a wall (m). */
const BAY = 3.2;
/** Window and door quads stand this far off the wall (m). */
const PROUD = 0.04;

type V3 = [number, number, number];
type C3 = [number, number, number];

/** Vertex buffers per texture layer: `shell` casts shadows, `trim` (flat on the wall) does not. */
export interface PeriodOut {
  shell: Map<number, Acc>;
  trim: Map<number, Acc>;
}

/** What the world knows round the house. */
export interface PeriodSite {
  ground(x: number, z: number): number;
  /** Another building stands at (x, z): a party wall, no window there. */
  covered(x: number, z: number, self: BuildingDef): boolean;
  /** No road or pavement at (x, z): room for a stoop or a porch. */
  clear(x: number, z: number): boolean;
}

export type Look =
  | 'row'
  | 'brick'
  | 'frame'
  | 'walkup'
  | 'elevator'
  | 'shop'
  | 'garage'
  | 'hall';

/** The kind of house: the city's building class, and whether it is attached to its neighbours. */
export function lookOf(b: BuildingDef): Look {
  const cls = b.lot?.cls ?? '';
  if (b.kind === 'garage' || b.kind === 'tomb' || cls[0] === 'G')
    return 'garage';
  if (b.kind === 'church' || b.kind === 'industrial') return 'hall';
  if (cls[0] === 'C') return 'walkup';
  if (cls[0] === 'D') return 'elevator';
  if (cls[0] === 'S' || cls[0] === 'K' || cls[0] === 'O') return 'shop';
  if (cls[0] === 'A' || cls[0] === 'B') {
    if (b.lot!.prox === 3 || b.kind === 'row') return 'row';
    // A5: attached one-family; B1: two-family brick.
    return cls === 'A5' || cls === 'B1' ? 'brick' : 'frame';
  }
  if (b.kind === 'apartment') return 'walkup';
  if (b.kind === 'row') return 'row';
  return b.kind === 'house' ? 'frame' : 'hall';
}

/** Red, brown and buff brick, as linear multipliers of the red brick scan. */
const BRICKS: C3[] = [
  [1, 1, 1],
  [1.12, 0.98, 0.92],
  [0.78, 0.72, 0.72],
  [1.3, 1.25, 1.1],
  [0.92, 0.86, 0.9],
  [1.55, 2.1, 2.05],
  [1.8, 2.55, 2.5],
  [1.25, 1.55, 1.6],
];
/** Siding and render of the frame houses. */
const PAINT = [
  '#f1efe8',
  '#eee9da',
  '#e3d8bd',
  '#cbd6da',
  '#b4c2b0',
  '#d5c4a0',
  '#a7b3c1',
  '#ded8cb',
  '#c4ae95',
  '#97a1a8',
  '#e6dab0',
  '#a7604d',
];
const CORNICE = ['#e6e0d0', '#41493f', '#6d4b38', '#d6ccb6', '#4b4e53'];
const DOORS = [
  '#a8593c',
  '#f0eee8',
  '#5c7a66',
  '#546a94',
  '#8a6648',
  '#b8423a',
];
const SIGNS = ['#2f5d45', '#8e2f2a', '#2c4a73', '#23272b', '#c9b27a'];
const GARAGES = ['#ececea', '#bfc0c0', '#8a6a52', '#d5cdbb'];
const STONE_TRIM = '#cfc8b6';
const IRON = '#26282a';

interface Wall {
  pts: V3[];
  /** Outward normal in the x-z plane. */
  nx: number;
  nz: number;
}

/** Wall polygons in one plane: windows are set out over all of them together. */
interface Group {
  nx: number;
  nz: number;
  /** Distance of the plane along the normal. */
  off: number;
  /** Each wall as (s, y): s along (nz, -nx), left to right seen from outside. */
  polys: [number, number][][];
  s0: number;
  s1: number;
  y1: number;
}

function acc(m: Map<number, Acc>, layer: number): Acc {
  let a = m.get(layer);
  if (!a) m.set(layer, (a = newAcc()));
  return a;
}

function pointIn(s: number, y: number, p: [number, number][]): boolean {
  let ins = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (
      p[i][1] > y !== p[j][1] > y &&
      s < p[i][0] + ((y - p[i][1]) * (p[j][0] - p[i][0])) / (p[j][1] - p[i][1])
    )
      ins = !ins;
  return ins;
}

/** The rectangle (with 10 cm round it) lies on the group's walls. */
function fits(
  g: Group,
  s0: number,
  s1: number,
  y0: number,
  y1: number,
): boolean {
  const m = 0.1;
  for (const [s, y] of [
    [s0 - m, y0 - m],
    [s1 + m, y0 - m],
    [s1 + m, y1 + m],
    [s0 - m, y1 + m],
    [(s0 + s1) / 2, y1 + m],
  ])
    if (!g.polys.some((p) => pointIn(s, y, p))) return false;
  return true;
}

function groups(walls: Wall[]): Group[] {
  const by = new Map<string, Group>();
  for (const w of walls) {
    const off = w.nx * w.pts[0][0] + w.nz * w.pts[0][2];
    const key = `${Math.round(Math.atan2(w.nz, w.nx) * 12)},${Math.round(off * 3)}`;
    let g = by.get(key);
    if (!g) {
      g = {
        nx: w.nx,
        nz: w.nz,
        off,
        polys: [],
        s0: Infinity,
        s1: -Infinity,
        y1: -Infinity,
      };
      by.set(key, g);
    }
    const poly = w.pts.map(
      ([x, y, z]) => [x * g.nz - z * g.nx, y] as [number, number],
    );
    g.polys.push(poly);
    for (const [s, y] of poly) {
      g.s0 = Math.min(g.s0, s);
      g.s1 = Math.max(g.s1, s);
      g.y1 = Math.max(g.y1, y);
    }
  }
  return [...by.values()];
}

/** World x, z of the point `s` along a group, `out` metres off its wall. */
function at(g: Group, s: number, out: number): [number, number] {
  return [s * g.nz + (g.off + out) * g.nx, -s * g.nx + (g.off + out) * g.nz];
}

/** A textured quad flat on the wall: a window or a door. */
function panel(
  o: PeriodOut,
  g: Group,
  layer: number,
  s: number,
  w: number,
  y0: number,
  h: number,
  color: C3 = [1, 1, 1],
  out = PROUD,
): void {
  const [x0, z0] = at(g, s - w / 2, out);
  const [x1, z1] = at(g, s + w / 2, out);
  tri(
    acc(o.trim, layer),
    [
      [x0, y0, z0],
      [x1, y0, z1],
      [x1, y0 + h, z1],
      [x0, y0 + h, z0],
    ],
    [g.nx, 0, g.nz],
    [color, color, color, color],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  );
}

/** A box against the wall: `s` along it, `w` wide, from `near` to `far` metres off it, between `y0` and `y1`. */
function ledge(
  a: Acc,
  g: Group,
  s: number,
  w: number,
  near: number,
  far: number,
  y0: number,
  y1: number,
  c: C3,
): void {
  const [x, z] = at(g, s, (near + far) / 2);
  box(a, x, z, w, far - near, y0, y1, Math.atan2(-g.nx, g.nz), c);
}

/** Outward Newell normal of a polygon. */
function normalOf(p: V3[]): V3 {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay, az] = p[i];
    const [bx, by, bz] = p[(i + 1) % p.length];
    x += (ay - by) * (az + bz);
    y += (az - bz) * (ax + bx);
    z += (ax - bx) * (ay + by);
  }
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** A wall or roof polygon triangulated (`flat`: its 2-D coordinates), every triangle facing along `n`. */
function fill(
  a: Acc,
  p: V3[],
  n: V3,
  flat: [number, number][],
  color: (q: V3) => C3,
  uv: (q: V3, i: number) => [number, number],
): void {
  const faces = ShapeUtils.triangulateShape(
    flat.map(([x, y]) => new Vector2(x, y)),
    [],
  );
  for (const [i, j, k] of faces) {
    const [u, v, w] = [p[i], p[j], p[k]];
    const e = [v[0] - u[0], v[1] - u[1], v[2] - u[2]];
    const f = [w[0] - u[0], w[1] - u[1], w[2] - u[2]];
    const facing =
      (e[1] * f[2] - e[2] * f[1]) * n[0] +
      (e[2] * f[0] - e[0] * f[2]) * n[1] +
      (e[0] * f[1] - e[1] * f[0]) * n[2];
    const q = facing < 0 ? [i, k, j] : [i, j, k];
    tri(
      a,
      q.map((m) => p[m]),
      n,
      q.map((m) => color(p[m])),
      q.map((m) => uv(p[m], m)),
    );
  }
}

interface Body {
  walls: Wall[];
  roofs: V3[][];
  /** Each dormer's faces, the front first. */
  dormers?: V3[][][];
  /** Flat roof drawn here with a parapet (no 3-D shape). */
  flat: boolean;
}

/** Walls and roofs from the city's 3-D model, standing on the lowest ground `lo`. */
function fromShape(b: BuildingDef, lo: number): Body {
  const points = (f: number[]) => {
    const p: V3[] = [];
    for (let i = 0; i < f.length; i += 3) {
      const h = f[i + 2] / 10;
      // The foot of the walls goes into the ground: the terrain under a house is not level.
      p.push([
        b.x + f[i] / 10,
        lo + (h < 0.25 ? -0.8 : h),
        b.z + f[i + 1] / 10,
      ]);
    }
    return p;
  };
  const walls: Wall[] = [];
  for (const f of b.lot!.shape!.walls) {
    const pts = points(f);
    const [x, y, z] = normalOf(pts);
    const l = Math.hypot(x, z);
    if (l > 0.5 && Math.abs(y) < 0.5) walls.push({ pts, nx: x / l, nz: z / l });
  }
  const dormers = b.lot!.shape!.dormers?.map((d) => d.map(points));
  return {
    walls,
    roofs: b.lot!.shape!.roofs.map(points),
    dormers,
    flat: false,
  };
}

/** The footprint pulled up to `top`; a plain rectangle of a pitched-roof house gets a gable roof. */
function fromFootprint(
  b: BuildingDef,
  ring: number[][],
  lo: number,
  top: number,
  look: Look,
): Body {
  const gable =
    !b.poly && b.roof === 'gable' && (look === 'frame' || look === 'brick');
  const rise = gable ? Math.min(2.4, b.d * 0.32) : 0;
  const walls: Wall[] = [];
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) continue;
    const pts: V3[] = [
      [x0, lo - 0.8, z0],
      [x1, lo - 0.8, z1],
      [x1, top, z1],
      [x0, top, z0],
    ];
    const nx = -(z1 - z0) / len;
    const nz = (x1 - x0) / len;
    // The end walls of a gable run up to the ridge.
    if (
      gable &&
      Math.abs(nx * Math.cos(b.angle) + nz * Math.sin(b.angle)) > 0.9
    )
      pts.splice(3, 0, [(x0 + x1) / 2, top + rise, (z0 + z1) / 2]);
    walls.push({ pts, nx, nz });
  }
  const roofs: V3[][] = [];
  if (gable) {
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    const P = (u: number, v: number, y: number): V3 => [
      b.x + u * c - v * s,
      y,
      b.z + u * s + v * c,
    ];
    const U = b.w / 2 + 0.25;
    const V = b.d / 2 + 0.3;
    const eave = top - (rise / (b.d / 2)) * 0.3;
    for (const side of [1, -1])
      roofs.push([
        P(-U, side * V, eave),
        P(U, side * V, eave),
        P(U, 0, top + rise),
        P(-U, 0, top + rise),
      ]);
  }
  return { walls, roofs, flat: !gable };
}

/** Height of the roof over (x, z), else `fallback`. */
function roofAt(body: Body, x: number, z: number, fallback: number): number {
  for (const p of body.roofs) {
    if (
      !pointIn(
        x,
        z,
        p.map((q) => [q[0], q[2]]),
      )
    )
      continue;
    const [nx, ny, nz] = normalOf(p);
    if (Math.abs(ny) < 0.2) continue;
    return p[0][1] - (nx * (x - p[0][0]) + nz * (z - p[0][2])) / ny;
  }
  return fallback;
}

/** Draws house `b` (with `lot`) into `o`; `ring` = its footprint, wound for outward normals (-dz, dx). */
export function periodBuilding(
  o: PeriodOut,
  b: BuildingDef,
  ring: number[][],
  site: PeriodSite,
  seed: number,
): void {
  const lot = b.lot!;
  const look = lookOf(b);
  const h = hash3(b.id, 29, 3, seed) >>> 0;
  // (one colour of brick for the houses of a block, built together)
  const blockHash =
    hash3(Math.floor(b.x / 45), Math.floor(b.z / 45), 11, seed) >>> 0;
  let lo = site.ground(b.x, b.z);
  let hi = lo;
  for (const [x, z] of ring) {
    const g = site.ground(x, z);
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  const body = lot.shape
    ? fromShape(b, lo)
    : fromFootprint(b, ring, lo, Math.max(lo + b.h, hi + 2.4), look);
  if (!body.walls.length) return;
  let top = -Infinity;
  for (const w of body.walls) for (const p of w.pts) top = Math.max(top, p[1]);
  const eaves = lot.shape ? Math.min(top, lo + b.h + 0.4) : lo + b.h;

  // --- walls and roof --------------------------------------------------------
  const framed = look === 'frame';
  const brickwork =
    look === 'row' ||
    look === 'brick' ||
    look === 'walkup' ||
    look === 'elevator' ||
    look === 'shop' ||
    (look === 'garage' && h % 3 !== 0);
  const wallLayer = brickwork ? BRICK : framed && h % 5 ? SIDING : RENDER;
  let tint: C3;
  if (brickwork) {
    const base = BRICKS[blockHash % BRICKS.length];
    const k = 0.92 + ((h >>> 8) % 17) / 100;
    const own = (h >>> 3) % 5 === 0 ? BRICKS[(h >>> 5) % BRICKS.length] : base;
    tint = [own[0] * k, own[1] * k, own[2] * k];
  } else
    tint = rgb(
      look === 'hall' ? STONE_TRIM : PAINT[(h >>> 4) % PAINT.length],
      0.95,
    );
  const shade = (y: number): C3 => {
    const k = 0.74 + 0.26 * Math.min(1, Math.max(0, (y - lo) / 3.5));
    return [tint[0] * k, tint[1] * k, tint[2] * k];
  };
  const shell = acc(o.shell, wallLayer);
  for (const w of body.walls) {
    const flat = w.pts.map(
      ([x, y, z]) => [x * w.nz - z * w.nx, y] as [number, number],
    );
    fill(
      shell,
      w.pts,
      [w.nx, 0, w.nz],
      flat,
      (q) => shade(q[1]),
      (q, i) => [flat[i][0] / BAY, (q[1] - lo) / BAY],
    );
  }
  // Dormers: sided and painted even on a brick house, a window in the front.
  for (const d of body.dormers ?? []) {
    const paint = rgb(PAINT[(h >>> 4) % PAINT.length], 0.95);
    d.forEach((pts, face) => {
      const [x, , z] = normalOf(pts);
      const l = Math.hypot(x, z);
      if (l < 0.5) return;
      const wall = { pts, nx: x / l, nz: z / l };
      const flat = pts.map(
        ([px, y, pz]) => [px * wall.nz - pz * wall.nx, y] as [number, number],
      );
      fill(
        acc(o.shell, SIDING),
        pts,
        [wall.nx, 0, wall.nz],
        flat,
        () => paint,
        (q, i) => [flat[i][0] / BAY, (q[1] - lo) / BAY],
      );
      if (face > 0) return;
      const [g] = groups([wall]);
      // (the front's last two corners are its foot on the roof)
      const sill = Math.max(...pts.slice(-2).map((p) => p[1])) + 0.18;
      // A wide (shed) dormer has a row of them, each as tall as fits under the front's outline.
      const len = g.s1 - g.s0;
      const n = Math.max(1, Math.floor((len - 0.2) / 1.2));
      const wide = Math.min(0.9, len / n - 0.3);
      if (wide < 0.4) return;
      for (let i = 0; i < n; i++) {
        const mid = g.s0 + (len / n) * (i + 0.5);
        const tall = [1.1, 0.9, 0.7, 0.5].find((t) =>
          fits(g, mid - wide / 2, mid + wide / 2, sill, sill + t),
        );
        if (tall) panel(o, g, FRAME, mid, wide, sill, tall);
      }
    });
  }
  const roofCol = rgb(b.roofColor ?? (framed ? '#4d4947' : '#5f5f62'));
  const plain = acc(o.shell, PLAIN);
  for (const p of body.roofs) {
    let n = normalOf(p);
    if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
    if (n[1] < 0.05) continue;
    fill(
      plain,
      p,
      n,
      p.map((q) => [q[0], q[2]]),
      () => roofCol,
      () => [0, 0],
    );
  }
  if (body.flat) {
    const roofY = top - 0.45;
    const faces = ShapeUtils.triangulateShape(
      ring.map(([x, z]) => new Vector2(x, z)),
      [],
    );
    for (const f of faces) {
      const [a, c, d] = f.map((i) => ring[i]);
      const down =
        (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0]) > 0;
      const order = down ? [f[0], f[2], f[1]] : f;
      tri(
        plain,
        order.map((i) => [ring[i][0], roofY, ring[i][1]] as V3),
        [0, 1, 0],
        [roofCol, roofCol, roofCol],
      );
    }
    // The inner face of the parapet and its coping.
    const cope = rgb(STONE_TRIM, 0.8);
    for (let i = 0; i < ring.length; i++) {
      const [x0, z0] = ring[i];
      const [x1, z1] = ring[(i + 1) % ring.length];
      const len = Math.hypot(x1 - x0, z1 - z0) || 1;
      const nx = (z1 - z0) / len;
      const nz = -(x1 - x0) / len;
      tri(
        plain,
        [
          [x1, roofY, z1],
          [x0, roofY, z0],
          [x0, top, z0],
          [x1, top, z1],
        ],
        [nx, 0, nz],
        [cope, cope, cope, cope],
      );
      tri(
        plain,
        [
          [x0, top + 0.002, z0],
          [x1, top + 0.002, z1],
          [x1 + nx * 0.25, top + 0.002, z1 + nz * 0.25],
          [x0 + nx * 0.25, top + 0.002, z0 + nz * 0.25],
        ],
        [0, 1, 0],
        [cope, cope, cope, cope],
      );
    }
  }

  // --- the street side -------------------------------------------------------
  const all = groups(body.walls);
  const fx = lot.front == null ? -Math.sin(b.angle) : Math.cos(lot.front);
  const fz = lot.front == null ? Math.cos(b.angle) : Math.sin(lot.front);
  const facing = all.filter(
    (g) => g.nx * fx + g.nz * fz > 0.72 && g.s1 - g.s0 > 2.2,
  );
  const reach = Math.max(...facing.map((g) => g.off));
  // The front: the widest wall toward the street among the foremost ones.
  const front = facing
    .filter((g) => g.off > reach - 2.5)
    .sort((a, c) => c.s1 - c.s0 - (a.s1 - a.s0))[0];
  const detailed = lot.dist < DETAILED;

  // --- windows and doors -------------------------------------------------------
  // Under low eaves the floor comes down to the ground and the openings shrink to stay below the roof.
  // (a measured roof's eave is exact: openings on that side of the house end below it)
  const wallTop = lot.shape?.pitched ? lo + b.h : eaves;
  const low = wallTop - lo < 3.2;
  const raise = low
    ? 0.1
    : look === 'row' || look === 'brick'
      ? 0.9
      : framed
        ? 0.6
        : look === 'walkup'
          ? 0.6
          : 0.1;
  const floors = Math.max(1, b.floors);
  const floorH = Math.min(3.5, Math.max(2.6, (eaves - lo - raise) / floors));
  const floorY = lo + raise;
  const window =
    framed && (h >>> 6) % 3 === 0 ? SHUTTER : framed ? FRAME : SASH;
  const winW = window === SHUTTER ? 1.55 : framed ? 0.95 : 1.05;
  const winH = Math.max(
    0.7,
    Math.min(framed ? 1.35 : 1.6, wallTop - floorY - 1),
  );
  const spacing = framed ? 2.3 : look === 'hall' ? 3.2 : 2.1;
  const doorColor = rgb(DOORS[(h >>> 10) % DOORS.length]);
  const doorW = look === 'walkup' || look === 'elevator' ? 1.6 : 1;
  const doorH = Math.max(
    1.7,
    Math.min(
      look === 'walkup' || look === 'elevator' ? 2.5 : 2.15,
      wallTop - floorY - 0.1,
    ),
  );
  const garageH = Math.max(1.7, Math.min(2.15, wallTop - lo - 0.2));
  const white = rgb('#eeebe2', 0.9);
  /** The front's doors: where along it, and the height of each sill (never under the ground there). */
  const doors: { s: number; y: number }[] = [];

  for (const g of all) {
    const len = g.s1 - g.s0;
    if (len < 1.6) continue;
    const n = Math.max(1, Math.floor((len - 0.3) / spacing));
    const pitch = len / n;
    const isFront = g === front;
    if (look === 'garage') {
      if (!isFront) continue;
      const w = Math.min(2.6, len - 0.4);
      const y = site.ground(...at(g, (g.s0 + g.s1) / 2, 0.3));
      if (
        fits(
          g,
          (g.s0 + g.s1) / 2 - w / 2,
          (g.s0 + g.s1) / 2 + w / 2,
          y,
          y + garageH,
        )
      )
        panel(
          o,
          g,
          ROLLER,
          (g.s0 + g.s1) / 2,
          w,
          y,
          garageH,
          rgb(GARAGES[h % GARAGES.length]),
        ); // fmt: skip
      continue;
    }
    if (isFront && look !== 'shop' && look !== 'hall') {
      // A door per house: a long footprint is a row of them.
      const houses = look === 'row' ? Math.max(1, Math.round(len / 5.6)) : 1;
      for (let i = 0; i < houses; i++) {
        const span = len / houses;
        const side = (h >>> (i % 8)) & 1;
        const s =
          look === 'walkup' || look === 'elevator'
            ? g.s0 + len / 2
            : g.s0 + span * i + (side ? span - 0.95 : 0.95);
        // Under low eaves or on rising ground the usual place may not fit: then below the gable, or wherever does.
        const others = [0.5, 0.3, 0.7].map((t) => g.s0 + span * (i + t));
        for (const mid of [s, ...others]) {
          const y = Math.max(floorY, site.ground(...at(g, mid, 0.3)) + 0.05);
          if (!fits(g, mid - doorW / 2, mid + doorW / 2, y, y + doorH - 0.1))
            continue;
          doors.push({ s: mid, y });
          break;
        }
      }
    }
    if (isFront)
      for (const d of doors) {
        // Casing, then the leaf on it.
        panel(o, g, PLAIN, d.s, doorW + 0.24, d.y, doorH + 0.14, white, 0.025);
        panel(o, g, DOOR, d.s, doorW, d.y, doorH, doorColor);
      }
    let y0 = floorY + 0.85;
    if (isFront && look === 'shop') {
      const y = site.ground(...at(g, (g.s0 + g.s1) / 2, 0.3));
      const bays = Math.max(1, Math.round(len / 3));
      for (let i = 0; i < bays; i++)
        panel(
          o,
          g,
          SHOP,
          g.s0 + (len / bays) * (i + 0.5),
          len / bays - 0.25,
          y,
          2.75,
        ); // fmt: skip
      ledge(
        acc(o.shell, PLAIN),
        g,
        (g.s0 + g.s1) / 2,
        len,
        0,
        0.14,
        y + 2.8,
        y + 3.35,
        rgb(SIGNS[h % SIGNS.length]),
      ); // fmt: skip
      y0 = Math.max(y0 + floorH, y + 3.8);
    }
    // Storeys up to the eaves, then one small window under a gable.
    for (let k = 0; k <= floors + 1; k++) {
      const sill = y0 + k * floorH;
      if (sill > g.y1 - 0.9) break;
      const attic = sill + winH > eaves + 0.2;
      const cols = attic ? 1 : n;
      const w = attic ? 0.75 : Math.min(winW, pitch - 0.35);
      const tall = attic ? 0.9 : winH;
      for (let i = 0; i < cols; i++) {
        const s = attic ? (g.s0 + g.s1) / 2 : g.s0 + pitch * (i + 0.5);
        if (w < 0.6 || !fits(g, s - w / 2, s + w / 2, sill, sill + tall))
          continue;
        if (
          isFront &&
          doors.some(
            (d) =>
              sill < d.y + doorH + 0.2 &&
              Math.abs(d.s - s) < (doorW + w) / 2 + 0.2,
          )
        )
          continue;
        const [x, z] = at(g, s, 0.35);
        if (sill < site.ground(x, z) + 0.25 || site.covered(x, z, b)) continue;
        panel(o, g, attic ? FRAME : window, s, w, sill, tall);
      }
    }
  }
  if (!detailed) return;

  // --- details near the road -------------------------------------------------
  const solid = acc(o.shell, PLAIN);
  const stone = rgb(STONE_TRIM, 0.55);
  /** Steps from the pavement up to a door at `s`, starting `from` m off the wall. */
  const steps = (g: Group, d: { s: number; y: number }, from: number) => {
    const s = d.s;
    const [x, z] = at(g, s, from + 0.9);
    const foot = site.ground(x, z);
    const count = Math.min(7, Math.round((d.y - foot) / 0.18));
    if (count < 1 || !site.clear(...at(g, s, from + count * 0.28))) return;
    const riser = (d.y - foot) / (count + 1);
    for (let i = 0; i < count; i++)
      ledge(
        solid,
        g,
        s,
        1.3,
        from + i * 0.28,
        from + (i + 1) * 0.28,
        foot - 0.2,
        d.y - (i + 1) * riser,
        stone,
      ); // fmt: skip
  };
  if (front) {
    const mid = (front.s0 + front.s1) / 2;
    const len = front.s1 - front.s0;
    const porch =
      framed &&
      lot.year < 1945 &&
      doors.length > 0 &&
      // (not where the ground stands well over the floor)
      doors[0].y < floorY + 0.4 &&
      len > 3.5 &&
      (h >>> 14) % 10 < 7 &&
      [front.s0 + 0.2, mid, front.s1 - 0.2].every((s) =>
        site.clear(...at(front, s, 2.1)),
      );
    if (porch) {
      const w = Math.min(len - 0.1, 7.5);
      const deck = rgb('#8d877c', 0.8);
      const roofY = floorY + 2.55;
      ledge(solid, front, mid, w, 0, 1.6, lo - 0.3, floorY - 0.02, deck);
      ledge(solid, front, mid, w + 0.3, 0, 1.85, roofY, roofY + 0.14, roofCol);
      ledge(solid, front, mid, w, 1.45, 1.6, roofY - 0.22, roofY, white);
      const posts = Math.max(2, Math.round(w / 2.4) + 1);
      for (let i = 0; i < posts; i++) {
        const s = mid - w / 2 + 0.1 + ((w - 0.2) * i) / (posts - 1);
        ledge(solid, front, s, 0.14, 1.44, 1.58, floorY, roofY, white);
      }
      // Railing with a gap at the steps.
      for (const [a, c] of [
        [mid - w / 2, doors[0].s - 0.7],
        [doors[0].s + 0.7, mid + w / 2],
      ]) {
        if (c - a < 0.4) continue;
        ledge(
          solid,
          front,
          (a + c) / 2,
          c - a,
          1.5,
          1.56,
          floorY + 0.82,
          floorY + 0.9,
          white,
        ); // fmt: skip
        for (let s = a + 0.15; s < c; s += 0.3)
          ledge(
            solid,
            front,
            s,
            0.04,
            1.51,
            1.55,
            floorY,
            floorY + 0.82,
            white,
          ); // fmt: skip
      }
      steps(front, doors[0], 1.6);
    } else for (const d of doors) steps(front, d, 0);
    // Cornice along the top of a flat-roofed front (each stretch of it: a front steps in and out).
    const flatLook =
      look === 'row' ||
      look === 'walkup' ||
      look === 'elevator' ||
      look === 'shop';
    if (flatLook) {
      const c = rgb(CORNICE[(blockHash >>> 4) % CORNICE.length], 0.85);
      for (const g of facing.filter((q) => q.off > reach - 2.5))
        for (const p of g.polys)
          for (let i = 0; i < p.length; i++) {
            const [s0, y0] = p[i];
            const [s1, y1] = p[(i + 1) % p.length];
            const w = Math.abs(s1 - s0);
            // A level top edge of the wall, at the height of its parapet.
            if (w < 1 || Math.abs(y1 - y0) > 0.05 || y0 < front.y1 - 1.2)
              continue;
            if (y0 < Math.max(...p.map((q) => q[1])) - 0.05) continue;
            const mid = (s0 + s1) / 2;
            ledge(solid, g, mid, w, 0, 0.22, y0 - 0.6, y0 - 0.3, c);
            ledge(solid, g, mid, w + 0.1, 0, 0.36, y0 - 0.3, y0 - 0.2, c);
          }
    }
    if (look === 'walkup' || look === 'elevator')
      ledge(
        solid,
        front,
        mid,
        len,
        0,
        0.07,
        floorY + floorH - 0.05,
        floorY + floorH + 0.2,
        stone,
      ); // fmt: skip
    // Fire escapes on the walk-ups: a railed landing per floor, a stair between.
    if (look === 'walkup' && floors >= 3 && len > 6 && lot.year < 1945) {
      const iron = rgb(IRON);
      const s = mid + (((h >>> 2) & 1) - 0.5) * Math.min(len * 0.4, 4);
      for (let k = 1; k < floors; k++) {
        const y = floorY + k * floorH + 0.55;
        if (y + 1 > front.y1) break;
        ledge(solid, front, s, 2.8, 0, 0.95, y, y + 0.06, iron);
        ledge(solid, front, s, 2.8, 0.91, 0.95, y + 0.9, y + 0.95, iron);
        for (let x = -1.38; x <= 1.39; x += 0.23)
          ledge(solid, front, s + x, 0.025, 0.92, 0.94, y, y + 0.9, iron);
        for (const x of [-1.39, 1.39])
          ledge(solid, front, s + x, 0.04, 0, 0.95, y + 0.9, y + 0.95, iron);
        if (k === 1) continue;
        const treads = 11;
        for (let i = 1; i < treads; i++)
          ledge(
            solid,
            front,
            s - 1.1 + (2.2 * i) / treads,
            0.24,
            0.2,
            0.75,
            y - floorH + (floorH * i) / treads,
            y - floorH + (floorH * i) / treads + 0.04,
            iron,
          ); // fmt: skip
      }
    }
  }
  // A brick chimney on the houses.
  if (
    (framed || look === 'brick' || look === 'row') &&
    (!lot.shape || lot.shape.pitched) &&
    (h >>> 18) % 3 !== 0
  ) {
    const u = (((h >>> 20) & 1) - 0.5) * b.w * 0.5;
    const x = b.x + u * Math.cos(b.angle);
    const z = b.z + u * Math.sin(b.angle);
    const y = roofAt(body, x, z, top - 0.45);
    box(solid, x, z, 0.5, 0.5, y - 0.4, y + 1, b.angle, rgb('#8a4a38', 0.8));
  }
}
