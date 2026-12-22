import { ShapeUtils, Vector2 } from 'three';
import {
  Local,
  onWall,
  type V2,
  type V3,
  type Wall,
} from '../../ajvatovci/hilltop/build/shapes';
import type { Bucket } from '../../ajvatovci/start-row/build/kit';
import { beam, cross, dot, ledge, quad, ring, shape, sub, unit } from './geom';
import type { HouseSpec } from './models';
import { CLAY, PLINTHS, ROOFS, WALLS, type Finish } from './paint';
import {
  boxOf,
  inRing,
  type Dormer,
  type Outbuilding,
  type Solid,
} from './solids';

/**
 * Geometry of the village houses: the state model's own walls and roof planes (with eaves and verges added), and what
 * stands on them - dormers, windows, doors, garage doors, plinths, gutters, chimneys, skylights, solar panels, dishes, and
 * the hand-written facades (`STYLES`) of the houses that show one in the onboard video. Coordinates are the world's.
 */

export interface VillageEnv {
  /** Terrain height (y). */
  ground: (x: number, z: number) => number;
  /** The stage road's nearest point to (x, z) and the direction of travel there (unit). */
  road: (
    x: number,
    z: number,
  ) => { x: number; z: number; tx: number; tz: number };
  /** Is (x, z) inside another building reaching above `y`? */
  blocked: (x: number, z: number, y: number, self?: Solid) => boolean;
}

/**
 * The village as two meshes' worth of tiles, split half way along (the stage's mesh budget: road-geometry.test.ts).
 */
const tileKey = (_x: number, z: number): string =>
  z > 700 ? 'village-low' : 'village-high';

const FRAME = '#e9e8e2';
const BROWN_FRAME = '#66462f';
const DARK = '#33363a';
const METAL = '#8b8f91';
/** Chimney claddings. */
const STACKS: Record<NonNullable<HouseSpec['stack']>, Finish> = {
  brick: { key: 'brick', color: '#d9b4a2', tone: '#a4604a' },
  slate: WALLS.slate,
  grey: WALLS.grey,
  clay: CLAY,
  brown: { key: 'timberPost', color: '#8a7a72', tone: '#6f625b' },
};
const SILL = '#cfcbc0';

/** A stable 0..1 from a key. */
function hash(key: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < key.length; i++)
    h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}
const pick = <T>(list: T[], key: string, salt = 0): T =>
  list[Math.floor(hash(key, salt) * list.length)];

function wallFinish(s: Solid): Finish {
  if (s.spec.wall) return WALLS[s.spec.wall];
  const gid = s.b.gid;
  if (s.kind === 'shed')
    return WALLS[
      pick(['timber', 'timber', 'timberDark', 'grey'] as const, gid, 1)
    ];
  if (s.kind === 'garage')
    return WALLS[pick(['white', 'grey', 'cream'] as const, gid, 1)];
  return WALLS[
    pick(
      [
        'white',
        'white',
        'white',
        'cream',
        'cream',
        'beige',
        'yellow',
        'grey',
      ] as const,
      gid,
      1,
    )
  ];
}

function roofFinish(s: Solid): Finish {
  if (s.spec.roof) return ROOFS[s.spec.roof];
  const gid = s.b.gid;
  if (s.kind === 'shed' || s.kind === 'canopy')
    return ROOFS[pick(['felt', 'sheetGrey', 'rust'] as const, gid, 2)];
  return ROOFS[
    pick(['redBrown', 'red', 'anthracite', 'brown'] as const, gid, 2)
  ];
}

// ---------------------------------------------------------------------------------------------------- walls

interface Face {
  solid: Solid;
  /** (s, y) on the group's wall. */
  poly: V2[];
  /** The same face's own wall (its plane can be a few cm off the group's). */
  wall: Wall;
}

/** The walls of one building that lie in one plane: openings are laid out across all of them. */
interface Facade {
  wall: Wall;
  faces: Face[];
  s0: number;
  s1: number;
  /** Height of the eaves (the wall's top at its ends) and of the gable's point. */
  eave: number;
  top: number;
  /** How straight it looks at the road (-1..1) and at the cars coming up it. */
  road: number;
  oncoming: number;
}

const rightOf = (n: V3): V3 => [n[2], 0, -n[0]];

/** The s coordinate of a world point on a wall. */
const along = (w: Wall, x: number, z: number): number => {
  const r = rightOf(w.n);
  return (x - w.o[0]) * r[0] + (z - w.o[2]) * r[2];
};

function inPoly(poly: V2[], s: number, y: number): boolean {
  return inRing(poly, s, y);
}

function facadesOf(solids: Solid[], env: VillageEnv): Facade[] {
  const groups = new Map<string, Facade>();
  for (const solid of solids) {
    if (solid.kind === 'canopy' || solid.spec.flat) continue;
    for (const [i, pts] of solid.b.walls.entries()) {
      // The wall's plane: its two points furthest apart in plan.
      let p = pts[0];
      let q = pts[0];
      let len = 0;
      for (const a of pts)
        for (const b of pts) {
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (l > len) {
            len = l;
            p = a;
            q = b;
          }
        }
      if (len < 0.25) continue;
      let nx = (q[1] - p[1]) / len;
      let nz = -(q[0] - p[0]) / len;
      const mx = (p[0] + q[0]) / 2;
      const mz = (p[1] + q[1]) / 2;
      const facing = solid.b.facing?.[i];
      if (
        facing
          ? facing[0] * nx + facing[1] * nz < 0
          : inRing(solid.b.ground, mx + nx * 0.15, mz + nz * 0.15)
      ) {
        nx = -nx;
        nz = -nz;
      }
      const key = `${Math.round(Math.atan2(nz, nx) * 10)}|${Math.round((nx * mx + nz * mz) * 2)}`;
      let g = groups.get(key);
      if (!g) {
        const wall: Wall = { o: [p[0], 0, p[1]], n: [nx, 0, nz] };
        groups.set(
          key,
          (g = {
            wall,
            faces: [],
            s0: Infinity,
            s1: -Infinity,
            eave: 0,
            top: -Infinity,
            road: 0,
            oncoming: 0,
          }),
        );
      }
      const own: Wall = { o: [p[0], 0, p[1]], n: [nx, 0, nz] };
      const poly = pts.map((v): V2 => [along(g.wall, v[0], v[1]), v[2]]);
      g.faces.push({ solid, poly, wall: own });
      for (const [s, y] of poly) {
        g.s0 = Math.min(g.s0, s);
        g.s1 = Math.max(g.s1, s);
        g.top = Math.max(g.top, y);
      }
    }
  }
  const out = [...groups.values()];
  for (const g of out) {
    const end = (s: number) =>
      Math.max(
        ...g.faces.flatMap((f) =>
          f.poly.filter((v) => Math.abs(v[0] - s) < 0.2).map((v) => v[1]),
        ),
      );
    g.eave = Math.min(end(g.s0), end(g.s1));
    const mid = onWall(g.wall, (g.s0 + g.s1) / 2, 0);
    const r = env.road(mid[0], mid[2]);
    const l = Math.hypot(r.x - mid[0], r.z - mid[2]) || 1;
    g.road = ((r.x - mid[0]) * g.wall.n[0] + (r.z - mid[2]) * g.wall.n[2]) / l;
    g.oncoming = -(r.tx * g.wall.n[0] + r.tz * g.wall.n[2]);
  }
  return out;
}

/** The face under (s, y). */
const faceAt = (g: Facade, s: number, y: number): Face | undefined =>
  g.faces.find((f) => inPoly(f.poly, s, y));

/** Height of the ground just out of the wall at s. */
function groundAt(g: Facade, env: VillageEnv, s: number, off = 0.35): number {
  const p = onWall(g.wall, s, 0, off);
  return env.ground(p[0], p[2]);
}

/**
 * Is there wall all round the rectangle, and nothing standing against it? Returns how far (m) the openings there stand
 * out of the group's plane (its face's own wall).
 */
function room(
  g: Facade,
  env: VillageEnv,
  s0: number,
  y0: number,
  s1: number,
  y1: number,
): number | null {
  let off = -Infinity;
  for (const [s, y] of [
    [s0 - 0.1, y0 - 0.08],
    [s1 + 0.1, y0 - 0.08],
    [s1 + 0.1, y1 + 0.08],
    [s0 - 0.1, y1 + 0.08],
    [(s0 + s1) / 2, (y0 + y1) / 2],
  ]) {
    const f = faceAt(g, s, y);
    if (!f) return null;
    off = Math.max(off, dot(sub(f.wall.o, g.wall.o), g.wall.n));
    const p = onWall(g.wall, s, y, 0.45);
    if (env.blocked(p[0], p[2], y0, f.solid)) return null;
  }
  return off;
}

/** The group's wall moved `off` m out. */
const pushed = (w: Wall, off: number): Wall => ({
  o: [w.o[0] + w.n[0] * off, 0, w.o[2] + w.n[2] * off],
  n: w.n,
});

// ------------------------------------------------------------------------------------------------- openings

function windowAt(
  l: Local,
  w: Wall,
  s: number,
  y0: number,
  wide: number,
  high: number,
  o: { frame: string; shutter?: boolean; lowered?: number },
): void {
  const [a, b] = [s - wide / 2, s + wide / 2];
  const y1 = y0 + high;
  const f = 0.075;
  quad(l, 'glass', w, [a, b], [y0, y1], 0.025, '#ffffff', true);
  quad(l, 'paint', w, [a - f, b + f], [y0 - f, y0], 0.05, o.frame);
  quad(l, 'paint', w, [a - f, b + f], [y1, y1 + f], 0.05, o.frame);
  quad(l, 'paint', w, [a - f, a], [y0, y1], 0.05, o.frame);
  quad(l, 'paint', w, [b, b + f], [y0, y1], 0.05, o.frame);
  if (wide > 0.75)
    quad(l, 'paint', w, [s - 0.025, s + 0.025], [y0, y1], 0.055, o.frame);
  ledge(
    l,
    'paint',
    w,
    [a - 0.12, b + 0.12],
    [y0 - f - 0.055, y0 - f],
    [0, 0.12],
    SILL,
  );
  // (a roller shutter part way down, its slats)
  if (o.lowered)
    quad(l, 'roller', w, [a, b], [y1 - high * o.lowered, y1], 0.045, '#e4e3dd');
  if (o.shutter)
    ledge(
      l,
      'paint',
      w,
      [a - f, b + f],
      [y1 + f, y1 + f + 0.22],
      [0, 0.1],
      '#d7d6cf',
      -1,
    );
}

function doorAt(
  l: Local,
  w: Wall,
  s: number,
  y0: number,
  color: string,
  wide = 1,
  high = 2.05,
): void {
  const [a, b] = [s - wide / 2, s + wide / 2];
  const y1 = y0 + high;
  quad(l, 'paint', w, [a, b], [y0, y1], 0.03, color);
  for (const [u, v] of [
    [a - 0.08, a],
    [b, b + 0.08],
  ])
    quad(l, 'paint', w, [u, v], [y0, y1], 0.05, FRAME);
  quad(l, 'paint', w, [a - 0.08, b + 0.08], [y1, y1 + 0.08], 0.05, FRAME);
  quad(
    l,
    'glass',
    w,
    [s - 0.18, s + 0.18],
    [y0 + 1.25, y0 + 1.75],
    0.045,
    '#ffffff',
    true,
  );
  // Step.
  beam(
    l,
    'wall',
    onWall(w, a - 0.15, y0 - 0.1, 0.25),
    onWall(w, b + 0.15, y0 - 0.1, 0.25),
    0.5,
    0.2,
    '#a9a59b',
  );
}

function garageDoor(
  l: Local,
  w: Wall,
  s: number,
  y0: number,
  wide: number,
  high: number,
  color: string,
  leaf: 'roller' | 'panel' = 'roller',
): void {
  const [a, b] = [s - wide / 2, s + wide / 2];
  const y1 = y0 + high;
  quad(l, leaf, w, [a, b], [y0 - 0.05, y1], 0.03, color);
  quad(l, 'paint', w, [a - 0.09, a], [y0, y1], 0.05, DARK);
  quad(l, 'paint', w, [b, b + 0.09], [y0, y1], 0.05, DARK);
  quad(l, 'paint', w, [a - 0.09, b + 0.09], [y1, y1 + 0.1], 0.05, DARK);
}

interface Door {
  s: number;
  wide: number;
  top: number;
}

/** Rows of windows down from the eaves, evenly along the wall; `door` keeps its stretch free. */
function windows(
  l: Local,
  g: Facade,
  env: VillageEnv,
  o: { frame: string; shutter?: boolean; pitch?: number; rows?: number },
  door?: Door,
): void {
  const len = g.s1 - g.s0;
  if (len < 1.8) return;
  const n = Math.max(1, Math.floor((len - 0.4) / (o.pitch ?? 2.3)));
  const wide = Math.min(1.1, len - 0.8);
  for (let k = 0; k < (o.rows ?? 4); k++) {
    const y0 = g.eave - 1.5 - k * 2.75;
    const high = 1.12;
    for (let i = 0; i < n; i++) {
      const s = g.s0 + (len * (i + 0.5)) / n;
      if (groundAt(g, env, s) > y0 - 0.45) continue;
      if (
        door &&
        Math.abs(s - door.s) < (door.wide + wide) / 2 + 0.25 &&
        y0 < door.top
      )
        continue;
      const off = room(g, env, s - wide / 2, y0, s + wide / 2, y0 + high);
      if (off === null) continue;
      windowAt(l, pushed(g.wall, off), s, y0, wide, high, o);
    }
  }
}

/** One or two small windows up in the gable. */
function gableWindows(
  l: Local,
  g: Facade,
  env: VillageEnv,
  frame: string,
): void {
  if (g.top - g.eave < 1.7 || g.s1 - g.s0 < 3.8) return;
  const len = g.s1 - g.s0;
  const two = len > 8;
  // (a floor above the row under the eaves where the gable is tall, else tucked under the ridge)
  const y = g.eave + (g.top - g.eave > 3.4 ? 1.2 : 0.2);
  for (const t of two ? [0.38, 0.62] : [0.5]) {
    const s = g.s0 + len * t;
    const off = room(g, env, s - 0.4, y, s + 0.4, y + 0.85);
    if (off !== null)
      windowAt(l, pushed(g.wall, off), s, y, 0.8, 0.85, { frame });
  }
}

/** The front door, where there is room for one. */
function frontDoor(
  l: Local,
  g: Facade,
  env: VillageEnv,
  color: string,
): Door | undefined {
  for (const t of [0.3, 0.7, 0.5, 0.15, 0.85]) {
    const s = g.s0 + (g.s1 - g.s0) * t;
    const base = Math.min(...g.faces.map((f) => f.solid.base));
    const y0 = Math.max(base, groundAt(g, env, s)) + 0.02;
    const off = room(g, env, s - 0.55, y0 + 0.1, s + 0.55, y0 + 2.05);
    if (off === null || y0 + 2.15 > g.eave) continue;
    doorAt(l, pushed(g.wall, off), s, y0, color);
    return { s, wide: 1, top: y0 + 2.1 };
  }
}

/** The plinth band along a facade, from under the ground to a little over it. */
function plinth(l: Local, g: Facade, env: VillageEnv, color: string): void {
  for (const f of g.faces) {
    const ss = f.poly.map((v) => v[0]);
    const [a, b] = [Math.min(...ss), Math.max(...ss)];
    const hs = [a, (a + b) / 2, b].map((s) => groundAt(g, env, s));
    const bottom = Math.min(f.solid.base, ...hs) - 0.3;
    const top = Math.min(
      Math.max(f.solid.base + 0.4, Math.max(...hs) + 0.3),
      g.eave - 1.6,
    );
    if (top <= bottom) continue;
    const w = f.wall;
    const range: V2 = [
      along(w, ...xz(onWall(g.wall, a, 0))),
      along(w, ...xz(onWall(g.wall, b, 0))),
    ];
    quad(l, 'wall', w, range, [bottom, top], 0.025, color);
  }
}

const xz = (p: V3): [number, number] => [p[0], p[2]];

/** A dish on a wall. */
function dish(l: Local, w: Wall, s: number, y: number): void {
  beam(
    l,
    'metal',
    onWall(w, s + 0.3, y - 0.3, 0),
    onWall(w, s, y, 0.34),
    0.05,
    0.05,
    METAL,
  );
  ring(l, w, s, y, 0.34, 0.42, 0.36, '#a9aaa6', 16);
  ring(l, w, s, y, 0, 0.34, 0.34, '#cfcec8', 16);
  ring(l, w, s, y, 0, 0.07, 0.4, DARK, 8);
}

/** Posts under a lean-to roof along a wall, and the roof: a porch / veranda. */
function porch(
  l: Local,
  env: VillageEnv,
  w: Wall,
  [a, b]: [number, number],
  yWall: number,
  out: number,
  finish: Finish,
): void {
  const pts: V3[] = [
    onWall(w, a, yWall, 0),
    onWall(w, b, yWall, 0),
    onWall(w, b, yWall - 0.45, out),
    onWall(w, a, yWall - 0.45, out),
  ];
  const uv = (p: V3): V2 => [along(w, p[0], p[2]), dot(sub(p, w.o), w.n)];
  const up = unit([w.n[0] * 0.27, 1, w.n[2] * 0.27]);
  l.fan(finish.key, pts, finish.color, up, uv);
  l.fan(
    'paint',
    pts.map((p): V3 => [p[0], p[1] - 0.1, p[2]]),
    '#6a5848',
    [-up[0], -up[1], -up[2]],
    uv,
  );
  beam(l, 'paint', pts[3], pts[2], 0.08, 0.16, '#4c3e33');
  const n = Math.max(2, Math.round((b - a) / 2.8) + 1);
  for (let i = 0; i < n; i++) {
    const s = a + 0.1 + ((b - a - 0.2) * i) / (n - 1);
    const top = onWall(w, s, yWall - 0.45, out - 0.1);
    beam(
      l,
      'paint',
      [top[0], env.ground(top[0], top[2]) - 0.2, top[2]],
      top,
      0.13,
      0.13,
      '#8d9193',
    );
  }
}

// --------------------------------------------------------------------------------------------- hand facades

/** Silhouettes for the clubhouse mural, in heights of the figure: outline, then where the head is. */
const POSES: [V2[], V2][] = [
  // Running, leaning into it.
  [
    [
      [-0.3, 0],
      [-0.19, 0],
      [-0.03, 0.27],
      [0.08, 0.29],
      [0.12, 0],
      [0.24, 0.01],
      [0.21, 0.38],
      [0.11, 0.5],
      [0.25, 0.64],
      [0.4, 0.55],
      [0.45, 0.61],
      [0.27, 0.79],
      [0.12, 0.81],
      [-0.05, 0.62],
      [-0.13, 0.44],
      [-0.16, 0.22],
    ],
    [0.24, 0.88],
  ],
  // Standing, aiming.
  [
    [
      [-0.17, 0],
      [-0.07, 0],
      [0, 0.39],
      [0.07, 0],
      [0.17, 0],
      [0.13, 0.46],
      [0.13, 0.62],
      [0.48, 0.7],
      [0.48, 0.75],
      [0.11, 0.76],
      [0.05, 0.8],
      [-0.08, 0.79],
      [-0.14, 0.6],
      [-0.12, 0.42],
    ],
    [0, 0.89],
  ],
  // Kneeling.
  [
    [
      [-0.34, 0],
      [0.02, 0],
      [0.04, 0.09],
      [-0.1, 0.11],
      [0.08, 0.24],
      [0.2, 0.25],
      [0.21, 0],
      [0.33, 0],
      [0.34, 0.36],
      [0.1, 0.41],
      [0.08, 0.57],
      [0.37, 0.6],
      [0.37, 0.66],
      [0.06, 0.69],
      [-0.09, 0.67],
      [-0.15, 0.36],
    ],
    [0, 0.78],
  ],
];

type Style = (
  l: Local,
  facades: Facade[],
  env: VillageEnv,
  front: Facade,
) => void;

/** The long road side of a building: its widest facade looking at the road. */
function frontOf(facades: Facade[]): Facade {
  const score = (g: Facade) => (g.s1 - g.s0) * Math.max(0.02, g.road - 0.3);
  return facades.reduce((a, b) => (score(b) > score(a) ? b : a));
}

/** The gable the cars drive at. */
function oncomingOf(facades: Facade[]): Facade {
  const score = (g: Facade) => (g.s1 - g.s0) * Math.max(0.02, g.oncoming - 0.4);
  return facades.reduce((a, b) => (score(b) > score(a) ? b : a));
}

/**
 * The rifle club's front, square to the cars coming up: dark boards from the ridge down, over a white wall with three
 * small windows on the road side and down to the ground on the other, and its sign between two wreaths (t1-08 to t1-09.5).
 */
function clubFront(l: Local, g: Facade, env: VillageEnv): void {
  const len = g.s1 - g.s0;
  const near = roadEnd(g, env);
  const start = near < 0 ? g.s0 : g.s1;
  const at = (t: number) => start - near * len * t;
  const w = pushed(g.wall, 0.03);
  const floor = Math.min(groundAt(g, env, g.s0), groundAt(g, env, g.s1)) - 0.3;
  const band = (a: number, b: number): V2 => (a < b ? [a, b] : [b, a]);
  quad(
    l,
    'timberPost',
    w,
    band(at(0.68), at(0.995)),
    [floor, g.eave],
    0,
    WALLS.timberDark.color,
  );
  quad(
    l,
    'timberPost',
    w,
    band(at(0.005), at(0.68)),
    [g.eave - 0.6, g.eave],
    0,
    WALLS.timberDark.color,
  );
  for (const t of [0.24, 0.4, 0.56])
    windowAt(l, w, at(t), g.eave - 1.45, 0.85, 0.6, { frame: DARK });
  const s = at(0.47);
  const y = g.eave - 0.05;
  quad(l, 'paint', w, [s - 1.65, s + 1.65], [y, y + 0.62], 0.05, '#3a3b3a');
  quad(
    l,
    'paint',
    w,
    [s - 1.61, s + 1.61],
    [y + 0.04, y + 0.58],
    0.06,
    '#e8e6dd',
  );
  for (const k of [-1, 1]) {
    ring(l, w, s + k * 1.33, y + 0.31, 0.13, 0.2, 0.07, '#3f4f3c', 12);
    ring(l, w, s + k * 1.33, y + 0.31, 0, 0.07, 0.07, '#2b2c2b', 8);
  }
  lettering(l, w, 'SCHÜTZENHAUS', s, y + 0.2, 0.2, 0.07, '#2b2c2b');
}

/** Timber posts with braces where a building's roof runs on more than `reach` m past its walls. */
function porchPosts(
  l: Local,
  facades: Facade[],
  env: VillageEnv,
  eave: number,
  reach = 1.2,
): void {
  const walls = facades.flatMap((g) =>
    [0, 0.5, 1].map((t) => onWall(g.wall, g.s0 + (g.s1 - g.s0) * t, 0)),
  );
  for (const [x, z] of facades[0].faces[0].solid.b.eaves ?? []) {
    const near = walls.reduce((p, q) =>
      Math.hypot(q[0] - x, q[2] - z) < Math.hypot(p[0] - x, p[2] - z) ? q : p,
    );
    const gap = Math.hypot(near[0] - x, near[2] - z);
    if (gap < reach) continue;
    const [dx, dz] = [(near[0] - x) / gap, (near[2] - z) / gap];
    const [px, pz] = [x + dx * 0.15, z + dz * 0.15];
    const wood = '#6b4a33';
    beam(
      l,
      'paint',
      [px, env.ground(px, pz) - 0.2, pz],
      [px, eave, pz],
      0.18,
      0.18,
      wood,
    );
    beam(l, 'paint', [px, eave, pz], [near[0], eave, near[2]], 0.16, 0.2, wood);
    beam(
      l,
      'paint',
      [px, eave - 0.8, pz],
      [px + dx * 0.75, eave - 0.05, pz + dz * 0.75],
      0.12,
      0.12,
      wood,
    );
  }
}

/** Which end of a wall is nearer the road: -1 = its s0, +1 = its s1. */
function roadEnd(g: Facade, env: VillageEnv): number {
  const far = (s: number) => {
    const p = onWall(g.wall, s, 0);
    const r = env.road(p[0], p[2]);
    return Math.hypot(p[0] - r.x, p[2] - r.z);
  };
  return far(g.s0) < far(g.s1) ? -1 : 1;
}

/** Letters as strokes [x0, y0, x1, y1] on a 2 x 4 grid (what the signs need). */
const LETTERS: Record<string, number[][]> = {
  S: [
    [2, 4, 0, 4],
    [0, 4, 0, 2],
    [0, 2, 2, 2],
    [2, 2, 2, 0],
    [2, 0, 0, 0],
  ],
  C: [
    [2, 4, 0, 4],
    [0, 4, 0, 0],
    [0, 0, 2, 0],
  ],
  H: [
    [0, 0, 0, 4],
    [2, 0, 2, 4],
    [0, 2, 2, 2],
  ],
  Ü: [
    [0, 4, 0, 0],
    [0, 0, 2, 0],
    [2, 0, 2, 4],
    [0.4, 5, 0.7, 5],
    [1.3, 5, 1.6, 5],
  ],
  U: [
    [0, 4, 0, 0],
    [0, 0, 2, 0],
    [2, 0, 2, 4],
  ],
  T: [
    [0, 4, 2, 4],
    [1, 4, 1, 0],
  ],
  Z: [
    [0, 4, 2, 4],
    [2, 4, 0, 0],
    [0, 0, 2, 0],
  ],
  E: [
    [2, 4, 0, 4],
    [0, 4, 0, 0],
    [0, 0, 2, 0],
    [0, 2, 1.6, 2],
  ],
  N: [
    [0, 0, 0, 4],
    [0, 4, 2, 0],
    [2, 0, 2, 4],
  ],
  A: [
    [0, 0, 1, 4],
    [1, 4, 2, 0],
    [0.4, 1.5, 1.6, 1.5],
  ],
};

/** `text` painted on a wall, centred on `s`, its foot at `y`, `high` tall; it reads from outside. */
function lettering(
  l: Local,
  w: Wall,
  text: string,
  s: number,
  y: number,
  high: number,
  off: number,
  color: string,
): void {
  const k = high / 4;
  const step = 3.1 * k;
  // (seen from outside, does s run to the right?)
  const right = rightOf(w.n);
  const a = onWall(w, 0, 0);
  const b = onWall(w, 1, 0);
  const way = (b[0] - a[0]) * right[0] + (b[2] - a[2]) * right[2] > 0 ? 1 : -1;
  const from = -((text.length - 1) * step + 2 * k) / 2;
  [...text].forEach((ch, i) => {
    for (const [x0, y0, x1, y1] of LETTERS[ch] ?? []) {
      const [dx, dy] = [x1 - x0, y1 - y0];
      const t = 0.3 / Math.hypot(dx, dy);
      const [ex, ey] = [dx * t, dy * t];
      const at = (px: number, py: number): V2 => [
        s + way * (from + i * step + px * k),
        y + py * k,
      ];
      shape(
        l,
        'paint',
        w,
        [
          at(x0 - ex - ey, y0 - ey + ex),
          at(x0 - ex + ey, y0 - ey - ex),
          at(x1 + ex + ey, y1 + ey - ex),
          at(x1 + ex - ey, y1 + ey + ex),
        ],
        off,
        color,
      );
    }
  });
}

export const STYLES: Record<string, Style> = {
  // White gable with one wide window up in it, its shutter half down, a small one below towards the road; the low road
  // wall under the eaves is dark brick with no openings; purlin ends carry the verges (t0-37.5 to t0-38.5).
  gableHouse(l, facades, env, front) {
    const gable = oncomingOf(facades);
    const mid = (gable.s0 + gable.s1) / 2;
    const near = roadEnd(gable, env);
    const frame = FRAME;
    const lay = (
      s: number,
      y: number,
      wide: number,
      high: number,
      lowered?: number,
    ) => {
      const off = room(gable, env, s - wide / 2, y, s + wide / 2, y + high);
      if (off !== null)
        windowAt(l, pushed(gable.wall, off), s, y, wide, high, {
          frame,
          lowered,
        });
    };
    lay(mid - near * 0.9, gable.eave + 0.3, 2, 1.5, 0.6);
    lay(mid + near * 1.2, gable.eave - 1.6, 0.7, 0.65);
    lay(mid - near * 2.2, gable.eave - 2.05, 1.2, 1.2);
    for (const g of facades) {
      if (Math.abs(g.oncoming) > 0.7) {
        const rise = (g.top - g.eave) / ((g.s1 - g.s0) / 2);
        for (const k of [-0.86, -0.45, 0.45, 0.86]) {
          const s = (g.s0 + g.s1) / 2 + (k * (g.s1 - g.s0)) / 2;
          const y = g.top - (Math.abs(k) * (g.s1 - g.s0) * rise) / 2 - 0.24;
          beam(
            l,
            'paint',
            onWall(g.wall, s, y, 0),
            onWall(g.wall, s, y, 0.24),
            0.14,
            0.18,
            '#4c3a2e',
          );
        }
      }
      if (g !== gable && g !== front) windows(l, g, env, { frame });
      if (g !== front) plinth(l, g, env, PLINTHS.grey);
    }
  },

  // Timber barn of grey boards, no windows: a pair of board doors on ledges towards the road (t0-59; the doors are a
  // guess, the video does not show that side).
  barn(l, _facades, env, front) {
    const s = (front.s0 + front.s1) / 2;
    const y0 = Math.max(front.faces[0].solid.base, groundAt(front, env, s));
    const y1 = Math.min(y0 + 2.5, front.eave - 0.35);
    const w = front.wall;
    for (const k of [-1, 1]) {
      const [a, b] = [s + k * 0.02, s + k * 1.4].sort((p, q) => p - q);
      quad(l, 'timberPost', w, [a, b], [y0, y1], 0.05, WALLS.timberDark.color);
      for (const t of [0.18, 0.8])
        quad(
          l,
          'paint',
          w,
          [a + 0.05, b - 0.05],
          [y0 + (y1 - y0) * t - 0.08, y0 + (y1 - y0) * t + 0.08],
          0.075,
          '#4b443b',
        );
    }
  },

  // The bus stop hut: boards all round, an open doorway towards the road (a guess, as above).
  busHut(l, facades, env, front) {
    const s = (front.s0 + front.s1) / 2;
    const y0 = Math.max(front.faces[0].solid.base, groundAt(front, env, s));
    quad(
      l,
      'paint',
      front.wall,
      [s - 0.55, s + 0.55],
      [y0, front.eave - 0.15],
      0.02,
      '#1d1b18',
    );
    for (const g of facades)
      for (const t of [g.s0 + 0.05, g.s1 - 0.05])
        quad(
          l,
          'paint',
          g.wall,
          [t - 0.06, t + 0.06],
          [g.faces[0].solid.base, g.eave],
          0.025,
          '#4e4a42',
        );
  },

  // White ground floor with roller shutter boxes under a slate-clad gable, slate sides, a porch on posts towards the
  // road and grey fence panels in front (t0-26).
  slateHouse(l, facades, env, front) {
    const gable = oncomingOf(facades);
    const len = gable.s1 - gable.s0;
    for (const t of [0.22, 0.56, 0.8]) {
      const s = gable.s0 + len * t;
      const off = room(
        gable,
        env,
        s - 0.6,
        gable.eave - 1.75,
        s + 0.6,
        gable.eave - 0.35,
      );
      if (off !== null)
        windowAt(l, pushed(gable.wall, off), s, gable.eave - 1.75, 1.2, 1.1, {
          frame: FRAME,
          shutter: true,
          lowered: 0.45,
        });
    }
    const w = gable.wall;
    windowAt(
      l,
      pushed(w, 0.03),
      gable.s0 + len * 0.53,
      gable.eave + 0.55,
      0.5,
      0.65,
      {
        frame: FRAME,
      },
    );
    dish(l, pushed(w, 0.03), gable.s0 + len * 0.74, gable.eave + 0.55);
    // Fence panels on their posts, on the ground in front of the gable.
    for (let s = gable.s0; s + 1.7 < gable.s1; s += 1.85) {
      const a = onWall(w, s, 0, 2);
      const b = onWall(w, s + 1.7, 0, 2);
      const y = Math.max(env.ground(a[0], a[2]), env.ground(b[0], b[2]));
      quad(
        l,
        'paint',
        pushed(w, 2),
        [s, s + 1.7],
        [y + 0.12, y + 1.05],
        0,
        '#9b9e9f',
      );
      for (const p of [a, b])
        beam(
          l,
          'metal',
          [p[0], y - 0.3, p[2]],
          [p[0], y + 1.15, p[2]],
          0.07,
          0.07,
          METAL,
        );
    }
    porch(
      l,
      env,
      front.wall,
      [front.s0 + 0.3, front.s1 - 0.2],
      front.eave - 0.2,
      1.7,
      ROOFS.anthracite,
    );
    windows(l, front, env, { frame: FRAME, pitch: 3.2, rows: 1 });
  },

  // Brick double garage, two white sectional doors (t0-31.5).
  brickGarage(l, facades, env, front) {
    const len = front.s1 - front.s0;
    const wide = Math.min(2.7, (len - 0.9) / 2 - 0.1);
    const mid = (front.s0 + front.s1) / 2;
    for (const k of [-1, 1]) {
      const s = mid + k * (wide / 2 + 0.2);
      const y0 = Math.max(front.faces[0].solid.base, groundAt(front, env, s));
      garageDoor(
        l,
        front.wall,
        s,
        y0,
        wide,
        Math.min(2.05, front.eave - y0 - 0.25),
        '#eeeee9',
        'panel',
      );
    }
    for (const g of facades)
      if (g !== front && g.oncoming > 0.5)
        windows(l, g, env, { frame: BROWN_FRAME, rows: 1 });
  },

  // Small white house with a brown loft door in the gable the cars drive at, low eaves (t0-33.5).
  loftHouse(l, facades, env, front) {
    const gable = oncomingOf(facades);
    const s = (gable.s0 + gable.s1) / 2;
    const off = room(
      gable,
      env,
      s - 0.5,
      gable.eave - 0.35,
      s + 0.5,
      gable.eave + 1.3,
    );
    if (off !== null) {
      const w = pushed(gable.wall, off);
      quad(
        l,
        'timberPost',
        w,
        [s - 0.45, s + 0.45],
        [gable.eave - 0.35, gable.eave + 1.3],
        0.04,
        '#3b332d',
      );
      quad(
        l,
        'paint',
        w,
        [s - 0.53, s + 0.53],
        [gable.eave + 1.3, gable.eave + 1.4],
        0.05,
        BROWN_FRAME,
      );
    }
    for (const g of facades)
      windows(l, g, env, { frame: BROWN_FRAME, rows: 1 });
    frontDoor(l, front, env, BROWN_FRAME);
  },

  // The football club: white walls on a blue plinth stripe under a wide hipped roof, a dark-framed window and a lamp on
  // the wall the cars drive up to, its near end set back under the roof as a porch with a badge (t0-55). The badge
  // carries no lettering.
  clubhouse(l, facades, env) {
    // (its long wall looks back down the road, at the cars coming up)
    const front = oncomingOf(facades);
    const base = Math.min(...front.faces.map((f) => f.solid.base));
    const back = facades.find(
      (g) =>
        g !== front &&
        dot(g.wall.n, front.wall.n) > 0.95 &&
        g.s1 - g.s0 > 1.5 &&
        g.oncoming > 0.4,
    );
    for (const g of facades) {
      plinth(l, g, env, PLINTHS.blue);
      if (g !== front && g !== back)
        windows(l, g, env, { frame: DARK, rows: 1, pitch: 2.8 });
    }
    const floor = (g: Facade, s: number) => Math.max(base, groundAt(g, env, s));
    if (back) {
      // A shield with a ball on it.
      const sB = back.s0 + (back.s1 - back.s0) * 0.5;
      const yB = floor(back, sB) + 1.75;
      const w = pushed(back.wall, 0.04);
      const shield = (r: number): V2[] => [
        [sB - 0.5 * r, yB + 0.55 * r],
        [sB - 0.5 * r, yB - 0.1 * r],
        [sB - 0.3 * r, yB - 0.45 * r],
        [sB, yB - 0.65 * r],
        [sB + 0.3 * r, yB - 0.45 * r],
        [sB + 0.5 * r, yB - 0.1 * r],
        [sB + 0.5 * r, yB + 0.55 * r],
      ];
      shape(l, 'paint', w, shield(1.3), 0, '#1e2e55');
      shape(l, 'paint', w, shield(1.08), 0.006, '#e9e9e4');
      shape(l, 'paint', w, shield(0.9), 0.012, '#2b4a8c');
      ring(l, w, sB, yB, 0, 0.24, 0.018, '#e9e9e4', 16);
      ring(l, w, sB, yB, 0, 0.09, 0.024, '#1b1d20', 5);
    }
    const len = front.s1 - front.s0;
    const s = (front.s0 + front.s1) / 2;
    const y = floor(front, s) + 0.95;
    const off = room(front, env, s - 0.5, y, s + 0.5, y + 1.25);
    if (off !== null)
      windowAt(l, pushed(front.wall, off), s, y, 0.95, 1.25, { frame: DARK });
    // The lamp, at the porch end of the wall.
    const porchEnd =
      back && along(front.wall, ...xz(onWall(back.wall, back.s0, 0))) > s
        ? 1
        : -1;
    const lamp = s + porchEnd * len * 0.3;
    beam(
      l,
      'paint',
      onWall(front.wall, lamp, front.eave - 0.45, 0),
      onWall(front.wall, lamp, front.eave - 0.5, 0.3),
      0.24,
      0.2,
      DARK,
    );
    porchPosts(l, facades, env, front.eave - 0.12);
  },

  // White double house with half-hipped gables (the dormers and chimneys come with its roof): on the gable the cars
  // drive at a window under the little hip, a dish beside it towards the road, and windows below (t0-52.5, t0-54).
  doubleHouse(l, facades, env, front) {
    const gable = oncomingOf(facades);
    const ridge = gable.faces.flatMap((f) =>
      f.poly.filter((p) => p[1] > gable.top - 0.1).map((p) => p[0]),
    );
    const s = ridge.reduce((a, b) => a + b, 0) / ridge.length;
    const w = pushed(gable.wall, 0.02);
    const dark = '#4a3b31';
    windowAt(l, w, s, gable.top - 1.5, 1.15, 1, { frame: dark });
    const road = roadEnd(gable, env);
    dish(l, w, s + road * 1.45, gable.top - 1);
    for (let y = gable.top - 3.75; y > gable.faces[0].solid.base; y -= 2.7)
      for (const t of [s - 1.45, s + 1.45]) {
        if (groundAt(gable, env, t) > y - 0.4) continue;
        const off = room(gable, env, t - 0.55, y, t + 0.55, y + 1.15);
        if (off !== null)
          windowAt(l, pushed(gable.wall, off + 0.02), t, y, 1.05, 1.15, {
            frame: dark,
          });
      }
    const door = frontDoor(l, front, env, BROWN_FRAME);
    for (const g of facades) {
      if (g !== gable)
        windows(
          l,
          g,
          env,
          { frame: FRAME, pitch: 2.1 },
          g === front ? door : undefined,
        );
      plinth(l, g, env, PLINTHS.grey);
    }
  },

  // The long mint clubhouse beside the chicane: painted figures along the road wall, a big black and white target at
  // its far end, a white ground floor under a brown timber gable at the near end (t1-09 to t1-12).
  rifleClub(l, facades, env) {
    const front = oncomingOf(facades);
    clubFront(l, front, env);
    porchPosts(l, facades, env, front.eave - 0.2, 2.5);
    const sides = facades.filter((g) => g.road > 0.7 && g.s1 - g.s0 > 1.5);
    if (!sides.length) return;
    // Along the road: how far up the stage a point of the wall is (the direction of travel there).
    const mid = onWall(sides[0].wall, (sides[0].s0 + sides[0].s1) / 2, 0);
    const way = env.road(mid[0], mid[2]);
    const at = (g: Facade, s: number) => {
      const p = onWall(g.wall, s, 0);
      return p[0] * way.tx + p[2] * way.tz;
    };
    const end = Math.max(...sides.flatMap((g) => [at(g, g.s0), at(g, g.s1)]));
    // The target stands this far short of the wall's far end.
    const TARGET = 3;
    let k = 0;
    for (const g of sides) {
      const w = pushed(g.wall, 0.03);
      const floor = groundAt(g, env, (g.s0 + g.s1) / 2);
      const top = g.eave - 0.3;
      for (let s = g.s0 + 0.15; s < g.s1; s += 2.6) {
        if (Math.abs(end - TARGET - at(g, s)) < 1.7) continue;
        quad(
          l,
          'render',
          w,
          [s - 0.09, s + 0.09],
          [floor - 0.3, top + 0.2],
          0.02,
          '#c2d8d0',
        );
      }
      // The mural: a faded treeline along the foot, and painted sportsmen in blue-greys, one in red.
      const hills: V2[] = [[g.s0, floor - 0.3]];
      for (let s = g.s0; s < g.s1; s += 0.9)
        hills.push([
          s,
          floor + 0.55 + 0.35 * hash(`${g.s0}`, Math.round(s * 7)),
        ]);
      hills.push([g.s1, floor + 0.6], [g.s1, floor - 0.3]);
      shape(l, 'paint', w, hills, 0.012, '#8db2a8');
      for (let s = g.s0 + 1.5; s < g.s1 - 0.8; s += 2.9) {
        if (end - at(g, s) < TARGET + 2.4) continue;
        const red = k % 4 === 1;
        const h = Math.min(2.2, top - floor - 0.2);
        const [body, head] = POSES[k % POSES.length];
        const flip = k % 5 > 2 ? -1 : 1;
        const y = floor + 0.2;
        shape(
          l,
          'paint',
          w,
          body.map(([u, v]): V2 => [s + flip * u * h, y + v * h]),
          0.045,
          red ? '#8f4a42' : k % 3 ? '#4d6a74' : '#64828a',
        );
        ring(
          l,
          w,
          s + flip * head[0] * h,
          y + head[1] * h,
          0,
          0.085 * h,
          0.045,
          '#a98f80',
          12,
        );
        ring(
          l,
          w,
          s + flip * head[0] * h,
          y + (head[1] + 0.045) * h,
          0,
          0.062 * h,
          0.055,
          red ? '#b33a32' : '#3d525a',
          10,
        );
        k++;
      }
      // The target.
      const s = [g.s0, g.s1].reduce((a, b) => (at(g, b) > at(g, a) ? b : a));
      const dir = s === g.s1 ? -1 : 1;
      const sT = s + dir * (TARGET - (end - at(g, s)));
      if (sT < g.s0 + 1 || sT > g.s1 - 1) continue;
      const r = Math.max(0.7, Math.min(1.35, (top - floor) / 2 - 0.1));
      const y = floor + r + 0.15;
      const bands: [number, number, string][] = [
        [0.95, 1, DARK],
        [0.83, 0.95, '#ecebe4'],
        [0.8, 0.83, DARK],
        [0.66, 0.8, '#ecebe4'],
        [0.63, 0.66, DARK],
        [0.52, 0.63, '#ecebe4'],
        [0.35, 0.52, '#1d1f21'],
        [0.32, 0.35, '#ecebe4'],
        [0.2, 0.32, '#1d1f21'],
        [0.17, 0.2, '#ecebe4'],
        [0.07, 0.17, '#1d1f21'],
        [0, 0.07, '#ecebe4'],
      ];
      for (const [r0, r1, color] of bands)
        ring(l, w, sT, y, r0 * r, r1 * r, 0.06, color, 32);
    }
  },
};

// ---------------------------------------------------------------------------------------------------- roofs

interface Edge {
  ring: number;
  a: V3;
  b: V3;
}

/** Every roof edge of the village, in cells: an edge that another roof plane shares is a ridge or a joint. */
export class RoofEdges {
  private cells = new Map<string, Edge[]>();
  private count = 0;
  private ids = new Map<number[][], number>();
  private rings: number[][][] = [];

  constructor(solids: Solid[]) {
    for (const s of solids)
      for (const r of s.b.roofs) {
        const id = this.count++;
        this.ids.set(r, id);
        this.rings.push(r);
        r.forEach((p, i) => {
          const q = r[(i + 1) % r.length];
          const e: Edge = {
            ring: id,
            a: [p[0], p[2], p[1]],
            b: [q[0], q[2], q[1]],
          };
          for (const c of cellsOf(e.a, e.b)) {
            const list = this.cells.get(c);
            if (list) list.push(e);
            else this.cells.set(c, [e]);
          }
        });
      }
  }

  /** The other roof plane along an edge, by a point of it. */
  neighbour(roof: number[][], m: V3): number[][] | undefined {
    const id = this.ids.get(roof);
    const edge = (this.cells.get(cellOf(m[0], m[2])) ?? []).find((e) => {
      if (e.ring === id) return false;
      const d = sub(e.b, e.a);
      const l = dot(d, d);
      const t = l ? Math.max(0, Math.min(1, dot(sub(m, e.a), d) / l)) : 0;
      const p = sub(m, [
        e.a[0] + d[0] * t,
        e.a[1] + d[1] * t,
        e.a[2] + d[2] * t,
      ]);
      return Math.hypot(p[0], p[1], p[2]) < 0.16;
    });
    return edge && this.rings[edge.ring];
  }
}

const CELL = 4;
const cellOf = (x: number, z: number) =>
  `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
function cellsOf(a: V3, b: V3): string[] {
  const out: string[] = [];
  for (
    let i = Math.floor(Math.min(a[0], b[0]) / CELL);
    i <= Math.floor(Math.max(a[0], b[0]) / CELL);
    i++
  )
    for (
      let j = Math.floor(Math.min(a[2], b[2]) / CELL);
      j <= Math.floor(Math.max(a[2], b[2]) / CELL);
      j++
    )
      out.push(`${i},${j}`);
  return out;
}

/** One roof plane ready to build on: its frame (u along the eaves, v up the slope) and its outline with overhangs. */
interface Plane {
  pts: V3[];
  n: V3;
  e: V3;
  up: V3;
  origin: V3;
  flat: boolean;
  /** Per edge i (pts[i] -> pts[i + 1]): overhang (m), plan normal out of it, horizontal and low (an eave). */
  edges: {
    over: number;
    out: V3;
    eave: boolean;
    ridge: boolean;
    hip: boolean;
  }[];
  area: number;
}

/** Does the roof plane beyond an edge lie under this one's (normal n) run on over it? */
function falls(next: number[][], out: V3, n: V3): boolean {
  const k = normalOf(next.map((p): V3 => [p[0], p[2], p[1]]));
  if (k[1] < 0.1) return false;
  const there = -(k[0] * out[0] + k[2] * out[2]) / k[1];
  const here = -(n[0] * out[0] + n[2] * out[2]) / n[1];
  return there < here - 0.15;
}

const uvOn = (p: Plane, q: V3): V2 => [
  dot(sub(q, p.origin), p.e),
  dot(sub(q, p.origin), p.up),
];
/** The point of the plane at (u, v), `lift` m off it. */
const onPlane = (p: Plane, u: number, v: number, lift = 0): V3 => [
  p.origin[0] + p.e[0] * u + p.up[0] * v + p.n[0] * lift,
  p.origin[1] + p.e[1] * u + p.up[1] * v + p.n[1] * lift,
  p.origin[2] + p.e[2] * u + p.up[2] * v + p.n[2] * lift,
];

/** Newell's normal of a ring, turned up (not unit: twice the area long). */
function normalOf(raw: V3[]): V3 {
  let n: V3 = [0, 0, 0];
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    const b = raw[(i + 1) % raw.length];
    n = [
      n[0] + (a[1] - b[1]) * (a[2] + b[2]),
      n[1] + (a[2] - b[2]) * (a[0] + b[0]),
      n[2] + (a[0] - b[0]) * (a[1] + b[1]),
    ];
  }
  return n[1] < 0 ? [-n[0], -n[1], -n[2]] : n;
}

function planeOf(
  roof: number[][],
  solid: Solid,
  edges: RoofEdges,
  env: VillageEnv,
  /** Overhangs by edge (a dormer's), in place of the usual ones. */
  overs?: (a: V3, b: V3) => number,
): Plane | null {
  const raw: V3[] = roof.map((p) => [p[0], p[2], p[1]]);
  const area = normalOf(raw);
  const twice = Math.hypot(...area);
  if (twice < 0.6) return null;
  const n = unit(area);
  if (n[1] < 0.2) return null;
  const flat = n[1] > 0.975;
  const e: V3 = flat ? [1, 0, 0] : unit(cross([0, 1, 0], n));
  const up = unit(cross(n, e));
  const low = Math.min(...raw.map((p) => p[1]));
  const high = Math.max(...raw.map((p) => p[1]));
  const plan = raw.map((p): [number, number] => [p[0], p[2]]);
  const info = raw.map((a, i) => {
    const b = raw[(i + 1) % raw.length];
    const m: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    let out: V3 = [(b[2] - a[2]) / l, 0, -(b[0] - a[0]) / l];
    if (inRing(plan, m[0] + out[0] * 0.04, m[2] + out[2] * 0.04))
      out = [-out[0], 0, -out[2]];
    const level = Math.abs(a[1] - b[1]) < 0.12;
    const next = edges.neighbour(roof, m);
    const shared = next !== undefined;
    const eave = !flat && level && m[1] < low + 0.25;
    let over = 0;
    if (overs) over = overs(a, b);
    else if (
      !shared &&
      !env.blocked(m[0] + out[0] * 0.3, m[2] + out[2] * 0.3, m[1] + 0.3, solid)
    )
      over =
        flat || solid.kind === 'canopy'
          ? 0.12
          : eave
            ? m[1] > solid.eave + 1.2
              ? 0.26
              : (solid.spec.eaves ?? 0.42)
            : level
              ? 0.2
              : 0.26;
    return {
      over,
      out,
      eave: eave && over > 0,
      // (a kicked eave's strip has the main slope above it, no ridge)
      ridge:
        shared && !flat && level && m[1] > high - 0.15 && high - low > 0.45,
      // A sloping joint the roof falls away from on both sides; the planes' order says which of the two draws it.
      hip:
        !flat &&
        !level &&
        next !== undefined &&
        raw[0][0] + raw[0][2] < next[0][0] + next[0][1] &&
        falls(next, out, n),
    };
  });
  // Every corner moves so that both its edges stand out by their own overhang (a shared edge: it slides along it).
  const pts = raw.map((p, i): V3 => {
    const a = info[(i + raw.length - 1) % raw.length];
    const b = info[i];
    const det = a.out[0] * b.out[2] - a.out[2] * b.out[0];
    let dx: number;
    let dz: number;
    if (Math.abs(det) < 0.2) {
      const o = a.over > b.over ? a : b;
      dx = o.out[0] * o.over;
      dz = o.out[2] * o.over;
    } else {
      dx = (a.over * b.out[2] - b.over * a.out[2]) / det;
      dz = (a.out[0] * b.over - b.out[0] * a.over) / det;
    }
    const most = 2 * Math.max(a.over, b.over) + 1e-3;
    const l = Math.hypot(dx, dz);
    if (l > most) {
      dx *= most / l;
      dz *= most / l;
    }
    return [p[0] + dx, p[1] - (n[0] * dx + n[2] * dz) / n[1] + 0.05, p[2] + dz];
  });
  return { pts, n, e, up, origin: pts[0], flat, edges: info, area: twice / 2 };
}

/** The plane's covering, its underside and its edge boards. */
function roofPlane(l: Local, p: Plane, finish: Finish, trim: string): void {
  const uv = p.pts.map((q) => uvOn(p, q));
  const faces = ShapeUtils.triangulateShape(
    uv.map(([u, v]) => new Vector2(u, v)),
    [],
  );
  const k = finish.uv ?? 1;
  const under: V3 = [-p.n[0], -p.n[1], -p.n[2]];
  for (const f of faces) {
    const [a, b, c] = f.map((i) => p.pts[i]);
    const t = f.map((i): V2 => [uv[i][0] * k, uv[i][1] * k]) as [V2, V2, V2];
    l.tri(finish.key, a, b, c, finish.color, t, p.n);
    l.tri(
      'paint',
      [a[0], a[1] - 0.13, a[2]],
      [b[0], b[1] - 0.13, b[2]],
      [c[0], c[1] - 0.13, c[2]],
      '#6b5c4c',
      t,
      under,
    );
  }
  p.pts.forEach((a, i) => {
    const edge = p.edges[i];
    if (!edge.over) return;
    const b = p.pts[(i + 1) % p.pts.length];
    l.fan(
      'paint',
      [
        [a[0], a[1] + 0.015, a[2]],
        [b[0], b[1] + 0.015, b[2]],
        [b[0], b[1] - 0.17, b[2]],
        [a[0], a[1] - 0.17, a[2]],
      ],
      trim,
      edge.out,
      () => [0, 0],
    );
    // Gutter along an eave: its front and underside.
    if (edge.eave) {
      const at = (q: V3, out: number, dy: number): V3 => [
        q[0] + edge.out[0] * out,
        q[1] + dy,
        q[2] + edge.out[2] * out,
      ];
      l.fan(
        'metal',
        [
          at(a, 0.12, -0.06),
          at(b, 0.12, -0.06),
          at(b, 0.12, -0.17),
          at(a, 0.12, -0.17),
        ],
        METAL,
        edge.out,
        () => [0, 0],
      );
      l.fan(
        'metal',
        [
          at(a, 0, -0.17),
          at(b, 0, -0.17),
          at(b, 0.12, -0.17),
          at(a, 0.12, -0.17),
        ],
        METAL,
        [0, -1, 0],
        () => [0, 0],
      );
    }
  });
}

/** Is (u, v) inside the plane's outline, `m` m clear of it? */
function onRoof(p: Plane, u: number, v: number, m = 0): boolean {
  const poly = p.pts.map((q) => uvOn(p, q));
  return [
    [u - m, v - m],
    [u + m, v - m],
    [u + m, v + m],
    [u - m, v + m],
  ].every(([a, b]) => inRing(poly, a, b));
}

/** A flat rectangle lying on a roof plane, `lift` m above it. */
function patch(
  l: Local,
  p: Plane,
  [u0, u1]: [number, number],
  [v0, v1]: [number, number],
  lift: number,
  key: 'paint' | 'glass' | 'solar',
  color: string,
): void {
  const pts: V3[] = [
    onPlane(p, u0, v0, lift),
    onPlane(p, u1, v0, lift),
    onPlane(p, u1, v1, lift),
    onPlane(p, u0, v1, lift),
  ];
  const uv: V2[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  l.tri(key, pts[0], pts[1], pts[2], color, [uv[0], uv[1], uv[2]], p.n);
  l.tri(key, pts[0], pts[2], pts[3], color, [uv[0], uv[2], uv[3]], p.n);
}

function skylights(l: Local, planes: Plane[], count: number): void {
  const pitched = planes.filter((p) => !p.flat).sort((a, b) => b.area - a.area);
  let left = count;
  for (const p of pitched) {
    if (!left) break;
    const uv = p.pts.map((q) => uvOn(p, q));
    const us = uv.map((q) => q[0]);
    const vs = uv.map((q) => q[1]);
    const v = Math.min(...vs) + (Math.max(...vs) - Math.min(...vs)) * 0.45;
    const here = Math.min(left, 2);
    for (let i = 0; i < here; i++) {
      const u =
        Math.min(...us) +
        ((Math.max(...us) - Math.min(...us)) * (i + 1)) / (here + 1);
      if (!onRoof(p, u, v, 0.75)) continue;
      patch(
        l,
        p,
        [u - 0.45, u + 0.45],
        [v - 0.62, v + 0.62],
        0.09,
        'paint',
        DARK,
      );
      patch(
        l,
        p,
        [u - 0.35, u + 0.35],
        [v - 0.52, v + 0.52],
        0.11,
        'glass',
        '#ffffff',
      );
      left--;
    }
  }
}

function solar(l: Local, planes: Plane[]): void {
  // The sunny side (+Z is south).
  const p = planes
    .filter((q) => q.area > 14)
    .sort((a, b) => b.area * (1 + b.n[2]) - a.area * (1 + a.n[2]))[0];
  if (!p) return;
  const uv = p.pts.map((q) => uvOn(p, q));
  const us = uv.map((q) => q[0]);
  const vs = uv.map((q) => q[1]);
  let n = 0;
  for (
    let v = Math.min(...vs) + 0.7;
    v + 1.65 < Math.max(...vs) - 0.4;
    v += 1.7
  )
    for (
      let u = Math.min(...us) + 0.6;
      u + 1 < Math.max(...us) - 0.4;
      u += 1.05
    ) {
      if (n >= 24 || !onRoof(p, u + 0.5, v + 0.82, 0.85)) continue;
      patch(l, p, [u, u + 1], [v, v + 1.65], 0.1, 'solar', '#ffffff');
      n++;
    }
}

/** The longest level ridge of a building's roof. */
function ridgeOf(planes: Plane[]): [V3, V3] | null {
  let best: [V3, V3] | null = null;
  let len = 2.5;
  for (const p of planes)
    p.edges.forEach((e, i) => {
      if (!e.ridge) return;
      const a = p.pts[i];
      const b = p.pts[(i + 1) % p.pts.length];
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (l > len) {
        len = l;
        best = [a, b];
      }
    });
  return best;
}

/** A dormer: its roof run back into the main one, a front with windows and the side walls. */
function dormer(
  l: Local,
  d: Dormer,
  solid: Solid,
  finish: Finish,
  edges: RoofEdges,
  env: VillageEnv,
  trim: string,
): void {
  const front = d.front.map((p): V3 => [p[0], p[2], p[1]]);
  const ps = d.roofs.flat();
  // The front's plane, facing away from the roof behind it.
  const a = front[0];
  const b = front.reduce((q, p) =>
    Math.hypot(p[0] - a[0], p[2] - a[2]) > Math.hypot(q[0] - a[0], q[2] - a[2])
      ? p
      : q,
  );
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  let n: V3 = [(b[2] - a[2]) / len, 0, -(b[0] - a[0]) / len];
  const back: V3 = [
    ps.reduce((s, p) => s + p[0], 0) / ps.length,
    0,
    ps.reduce((s, p) => s + p[1], 0) / ps.length,
  ];
  if (n[0] * (back[0] - a[0]) + n[2] * (back[2] - a[2]) > 0)
    n = [-n[0], 0, -n[2]];
  const w: Wall = { o: [a[0], 0, a[2]], n };
  const outline = front.map((p): V2 => [along(w, p[0], p[2]), p[1]]);
  const ss = outline.map((p) => p[0]);
  const [s0, s1] = [Math.min(...ss), Math.max(...ss)];

  const out = (p: V3) => dot(sub(p, [w.o[0], p[1], w.o[2]]), n);
  const planes = d.roofs
    .map((r) =>
      planeOf(r, solid, edges, env, (p, q) => {
        if (Math.abs(out(p)) < 0.06 && Math.abs(out(q)) < 0.06) return 0.3;
        const [u, v] = [along(w, p[0], p[2]), along(w, q[0], q[2])];
        return (Math.abs(u - s0) < 0.1 && Math.abs(v - s0) < 0.1) ||
          (Math.abs(u - s1) < 0.1 && Math.abs(v - s1) < 0.1)
          ? 0.16
          : 0;
      }),
    )
    .filter((p): p is Plane => p !== null);
  for (const p of planes)
    roofPlane(
      l,
      p,
      p.flat && finish.key === 'pantiles' ? ROOFS.felt : finish,
      trim,
    );

  const wall = wallFinish(solid);
  shape(l, wall.key, w, outline, 0.015, wall.color, wall.uv ?? 1);
  const cheek =
    solid.spec.cheeks === 'clay'
      ? CLAY
      : solid.spec.cheeks
        ? WALLS[solid.spec.cheeks]
        : hash(solid.b.gid, 12) < 0.5
          ? wall
          : { ...finish, uv: 1.4 };
  const k = cheek.uv ?? 1;
  const mid = onWall(w, (s0 + s1) / 2, 0);
  for (const c of d.cheeks) {
    const pts = c.map((p): V3 => [p[0], p[2], p[1]]);
    const side = rightOf(n);
    const sign =
      dot(sub(pts[0], [mid[0], pts[0][1], mid[2]]), side) > 0 ? 1 : -1;
    l.fan(
      cheek.key,
      pts,
      cheek.color,
      [side[0] * sign, 0, side[2] * sign],
      (p) => [out(p) * k, p[1] * k],
    );
  }

  // A row of windows across the front.
  const low = Math.max(
    ...outline
      .map((p) => p[1])
      .sort((p, q) => p - q)
      .slice(0, 2),
  );
  const top = Math.min(
    ...outline.map((p) => p[1]).filter((y) => y > low + 0.2),
  );
  const wide = s1 - s0;
  const high = Math.min(1.2, top - low - 0.42);
  if (high < 0.4 || wide < 1) return;
  const count = Math.max(1, Math.round(wide / 1.75));
  const pane = Math.min(1.25, wide / count - 0.35);
  const frame = hash(solid.b.gid, 6) < 0.72 ? FRAME : BROWN_FRAME;
  for (let i = 0; i < count; i++)
    windowAt(
      l,
      pushed(w, 0.02),
      s0 + (wide * (i + 0.5)) / count,
      top - 0.2 - high,
      pane,
      high,
      { frame },
    );
}

/**
 * A chimney stack from `low` to `top` at (x, z), `along` x `across` at its foot and `taper` times that at its head,
 * turned by `angle`, under its cap slab.
 */
function chimney(
  l: Local,
  x: number,
  z: number,
  low: number,
  top: number,
  [along, across]: [number, number],
  finish: Finish,
  taper = 1,
  angle = 0,
): void {
  const [ca, sa] = [Math.cos(angle), Math.sin(angle)];
  const at = (i: number, j: number, y: number, k: number, more = 0): V3 => {
    const u = i * ((along / 2) * k + more);
    const v = j * ((across / 2) * k + more);
    return [x + u * ca - v * sa, y, z + u * sa + v * ca];
  };
  const c: V2[] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const box = (
    key: 'wall' | 'paint',
    y0: number,
    y1: number,
    k: number,
    more: number,
    color: string,
  ) => {
    for (let i = 0; i < 4; i++) {
      const [a, b] = [c[i], c[(i + 1) % 4]];
      const m = at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, 1);
      l.fan(
        key,
        [
          at(...a, y0, k, more),
          at(...b, y0, k, more),
          at(...b, y1, k, more),
          at(...a, y1, k, more),
        ],
        color,
        [m[0] - x, 0, m[2] - z],
        (p) => [p[0] + p[2], p[1]],
      );
    }
    l.fan(
      key,
      c.map((a) => at(...a, y1, k, more)),
      color,
      [0, 1, 0],
      (p) => [p[0], p[2]],
    );
  };
  const k = finish.uv ?? 1;
  for (let i = 0; i < 4; i++) {
    const [a, b] = [c[i], c[(i + 1) % 4]];
    const m = at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, 1);
    l.fan(
      finish.key,
      [
        at(...a, low, 1),
        at(...b, low, 1),
        at(...b, top, taper),
        at(...a, top, taper),
      ],
      finish.color,
      [m[0] - x, 0.05, m[2] - z],
      (p) => [(p[0] + p[2]) * k, p[1] * k],
    );
  }
  box('wall', top, top + 0.1, taper, 0.08, '#8f8b83');
  box('paint', top + 0.1, top + 0.28, taper * 0.55, 0, DARK);
}

// -------------------------------------------------------------------------------------------------- the lot

/** An open canopy: posts down from its roof at the footprint's corners (and along long sides). */
function posts(l: Local, solid: Solid, planes: Plane[], env: VillageEnv): void {
  const g = solid.b.ground;
  const roofAt = (x: number, z: number): number => {
    for (const p of planes) {
      if (
        !inRing(
          p.pts.map((q) => [q[0], q[2]]),
          x,
          z,
        )
      )
        continue;
      return (
        p.pts[0][1] -
        (p.n[0] * (x - p.pts[0][0]) + p.n[2] * (z - p.pts[0][2])) / p.n[1]
      );
    }
    return solid.top;
  };
  const cx = g.reduce((s, p) => s + p[0], 0) / g.length;
  const cz = g.reduce((s, p) => s + p[1], 0) / g.length;
  g.forEach(([ax, az], i) => {
    const [bx, bz] = g[(i + 1) % g.length];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 3.5));
    for (let k = 0; k < n; k++) {
      // (a hand's width inside the footprint, so the post stands under the roof)
      let x = ax + ((bx - ax) * k) / n;
      let z = az + ((bz - az) * k) / n;
      const d = Math.hypot(cx - x, cz - z) || 1;
      x += ((cx - x) / d) * 0.15;
      z += ((cz - z) / d) * 0.15;
      beam(
        l,
        'paint',
        [x, env.ground(x, z) - 0.2, z],
        [x, roofAt(x, z) - 0.12, z],
        0.14,
        0.14,
        '#6e6a63',
      );
    }
  });
}

/** One building (every part of it): walls, roofs, what stands on them. */
export function buildHouse(
  bucket: Bucket,
  parts: Solid[],
  edges: RoofEdges,
  env: VillageEnv,
): void {
  const main = parts.reduce((a, b) => (b.area > a.area ? b : a));
  const l = new Local(
    bucket,
    tileKey(main.b.x, main.b.z),
    { x: 0, z: 0, yaw: 0 },
    0,
  );
  const style = parts.find((p) => p.spec.style)?.spec.style;
  const boxed = parts.filter((p) => p.spec.flat);
  for (const p of boxed) {
    const o = boxOf(p.b.ground);
    buildShed(
      bucket,
      { id: p.b.id, x: o.x, z: o.z, w: o.hx * 2, d: o.hz * 2, angle: o.angle },
      env,
      p.spec.flat,
    );
  }
  const solids = parts.filter((p) => !p.spec.flat);
  if (!solids.length) return;

  // Walls, in their facade groups.
  const facades = facadesOf(solids, env);
  const gable = facades.length ? oncomingOf(facades) : undefined;
  const road = facades.length ? frontOf(facades) : undefined;
  for (const g of facades)
    for (const f of g.faces) {
      let finish = wallFinish(f.solid);
      // Two claddings: split at the eaves (the hand styles).
      let upper: Finish | undefined;
      let level = g.eave;
      if (style === 'slateHouse') {
        if (g === gable) [finish, upper] = [WALLS.white, WALLS.slate];
        else finish = WALLS.slate;
      } else if (style === 'rifleClub') {
        finish = WALLS.mint;
        if (g.oncoming > 0.7) [finish, upper] = [WALLS.white, WALLS.timberDark];
      } else if (style === 'gableHouse' && g === road) finish = WALLS.darkBrick;
      else if (
        (style === 'barn' || style === 'busHut') &&
        (style === 'busHut' || Math.abs(g.oncoming) > 0.7)
      )
        // (boards lie level there, else they stand)
        finish = { ...finish, key: 'timber' };
      else if (f.solid.spec.gable && gable && g.top > gable.eave + 1) {
        upper = WALLS[f.solid.spec.gable];
        level = gable.eave;
      }
      const outline = f.poly.map(([s, y]): V2 => {
        const p = onWall(g.wall, s, y);
        return [along(f.wall, p[0], p[2]), y];
      });
      // Down into the ground where the game's terrain lies under the state model's foot.
      const bottom = f.solid.base;
      const foot = outline.filter(([, y]) => y < bottom + 0.05).map(([s]) => s);
      if (foot.length > 1) {
        const span: V2 = [Math.min(...foot), Math.max(...foot)];
        const low = Math.min(
          ...[span[0], (span[0] + span[1]) / 2, span[1]].map((s) => {
            const p = onWall(f.wall, s, 0, 0.2);
            return env.ground(p[0], p[2]);
          }),
        );
        if (low < bottom)
          quad(l, 'wall', f.wall, span, [low - 0.4, bottom], 0, '#8d8981');
      }
      const k = finish.uv ?? 1;
      if (!upper) shape(l, finish.key, f.wall, outline, 0, finish.color, k);
      else {
        const low = clip(outline, level, -1);
        const high = clip(outline, level, 1);
        if (low.length > 2)
          shape(l, finish.key, f.wall, low, 0, finish.color, k);
        if (high.length > 2)
          shape(l, upper.key, f.wall, high, 0, upper.color, upper.uv ?? 1);
      }
    }

  // Roofs.
  const planes: Plane[] = [];
  const timber = main.spec.trim === 'timber' || hash(main.b.gid, 7) < 0.35;
  const trim =
    main.spec.trim === 'clay'
      ? CLAY.tone
      : main.spec.trim === 'dark'
        ? '#45403b'
        : timber
          ? '#5a412f'
          : '#d5d2c9';
  for (const s of solids) {
    let finish = roofFinish(s);
    if (style === 'rifleClub' && s.kind !== 'canopy')
      finish = ROOFS.orangeSheet;
    for (const roof of s.b.roofs) {
      const p = planeOf(roof, s, edges, env);
      if (!p) continue;
      // Level parts of a tiled house are flat roofs.
      const cover = p.flat && finish.key === 'pantiles' ? ROOFS.felt : finish;
      planes.push(p);
      roofPlane(l, p, cover, p.flat && !timber ? '#4a4c4f' : trim);
      p.edges.forEach((e, i) => {
        if (!e.hip && (!e.ridge || p.n[2] < -0.05)) return;
        const a = p.pts[i];
        const b = p.pts[(i + 1) % p.pts.length];
        beam(l, 'paint', a, b, 0.24, 0.12, cover.tone);
      });
    }
    if (s.kind === 'canopy') posts(l, s, planes, env);
    for (const d of s.b.dormers ?? [])
      dormer(l, d, s, finish, edges, env, trim);
  }

  if (!facades.length) return;
  const front = frontOf(facades);
  const house = main.kind === 'house';
  const skyCount = Math.max(0, ...solids.map((s) => s.spec.skylights ?? 0));
  if (skyCount)
    skylights(
      l,
      main.spec.skyAt === 'dormer'
        ? solids.flatMap((s) =>
            (s.b.dormers ?? [])
              .flatMap((d) => d.roofs)
              .flatMap((r) => planeOf(r, s, edges, env) ?? [])
              .filter((p) => dot(p.n, front.wall.n) > 0),
          )
        : main.spec.skyAt === 'far'
          ? planes.filter((p) => dot(p.n, front.wall.n) < 0)
          : planes,
      skyCount,
    );
  if (solids.some((s) => s.spec.pv)) solar(l, planes);

  // Chimneys: where the laser scan has them, else a likely one.
  const stacks = solids.flatMap((p) => p.spec.stacks ?? p.b.chimneys ?? []);
  const scanned = solids.some((p) => p.spec.stacks ?? p.b.chimneys);
  const cladding: Finish = main.spec.stack
    ? STACKS[main.spec.stack]
    : style === 'doubleHouse' || hash(main.b.gid, 5) < 0.55
      ? STACKS.brick
      : WALLS.grey;
  const ridge = ridgeOf(planes);
  if (style === 'clubhouse')
    for (const [x, z, top, , , angle] of stacks)
      chimney(l, x, z, top - 2.2, top, [1.3, 1.1], WALLS.slate, 0.62, angle);
  else if (style !== 'slateHouse' && (house || style))
    for (const [x, z, top, u, v, angle] of stacks)
      chimney(l, x, z, top - 2.4, top - 0.2, [u, v], cladding, 1, angle);
  if (ridge && (house || style)) {
    const [a, b] = ridge;
    const t = style === 'slateHouse' ? 0.5 : 0.2 + hash(main.b.gid, 3) * 0.6;
    const x = a[0] + (b[0] - a[0]) * t;
    const z = a[2] + (b[2] - a[2]) * t;
    const y = a[1] + (b[1] - a[1]) * t;
    if (style === 'slateHouse')
      // Tall, tapered and clad in slate, off the ridge towards the road.
      chimney(
        l,
        x + front.wall.n[0] * 1.4,
        z + front.wall.n[2] * 1.4,
        y - 1.8,
        y + 1.7,
        [1.5, 1.5],
        WALLS.slate,
        0.6,
      );
    else if (!style && !scanned && hash(main.b.gid, 4) < 0.85)
      chimney(l, x, z, y - 0.9, y + 0.6, [0.54, 0.54], cladding);
  }

  if (style) {
    STYLES[style](l, facades, env, front);
    return;
  }
  if (main.kind === 'canopy') return;

  // Everything else: the usual openings for what it is.
  const frame =
    main.spec.frame === 'brown' ||
    (!main.spec.frame && hash(main.b.gid, 6) >= 0.72)
      ? BROWN_FRAME
      : FRAME;
  const shutter = house && hash(main.b.gid, 8) < 0.45;
  if (main.kind === 'shed') {
    const len = front.s1 - front.s0;
    const s = front.s0 + len * 0.4;
    const y0 = Math.max(main.base, groundAt(front, env, s));
    const off = room(
      front,
      env,
      s - 0.5,
      y0 + 0.1,
      s + 0.5,
      Math.min(y0 + 1.9, front.eave - 0.15),
    );
    if (off !== null)
      quad(
        l,
        'timberPost',
        pushed(front.wall, off),
        [s - 0.5, s + 0.5],
        [y0, Math.min(y0 + 1.9, front.eave - 0.15)],
        0.03,
        WALLS.timberDark.color,
      );
    if (len > 3.4)
      windows(
        l,
        front,
        env,
        { frame: BROWN_FRAME, pitch: 3, rows: 1 },
        { s, wide: 1, top: y0 + 2 },
      );
    return;
  }
  let door: Door | undefined;
  const { blind } = main.spec;
  if (main.kind === 'garage') {
    if (blind) return;
    const len = front.s1 - front.s0;
    const count = len >= 5.6 ? 2 : 1;
    const wide = Math.min(2.6, (len - 0.5) / count - 0.25);
    for (let i = 0; i < count && wide > 1.6; i++) {
      const s = front.s0 + (len * (i + 0.5)) / count;
      const y0 = Math.max(main.base, groundAt(front, env, s));
      const high = Math.min(2.1, front.eave - y0 - 0.2);
      if (high > 1.6)
        garageDoor(
          l,
          front.wall,
          s,
          y0,
          wide,
          high,
          pick(['#e8e8e3', '#c9cbcc', '#7a5a42'], main.b.gid, 9),
        );
    }
  } else if (!blind)
    door = frontDoor(
      l,
      front,
      env,
      pick(['#5a3d2b', '#e9e8e2', '#3f4a55', '#6c2f28'], main.b.gid, 10),
    );

  for (const g of facades) {
    if (main.kind === 'garage') {
      if (g !== front) windows(l, g, env, { frame, pitch: 4, rows: 1 });
      continue;
    }
    if (!blind || g.road < 0.5 || g.top - g.eave > 1)
      windows(l, g, env, { frame, shutter }, g === front ? door : undefined);
    gableWindows(l, g, env, frame);
    plinth(l, g, env, PLINTHS[main.spec.plinth ?? 'grey']);
  }
  if (
    solids.some((s) => s.spec.dish) ||
    (house && hash(main.b.gid, 11) < 0.2)
  ) {
    const g = gable ?? front;
    // (between the first two windows of the row)
    const row = Math.floor((g.s1 - g.s0 - 0.4) / 2.3);
    const s = g.s0 + (g.s1 - g.s0) / Math.max(2, row);
    const y = g.eave - 0.45;
    const off = room(g, env, s - 0.45, y - 0.45, s + 0.45, y + 0.45);
    if (off !== null) dish(l, pushed(g.wall, off), s, y);
  }
  // Downpipes at the ends of the front.
  if (house && front.road > 0.4)
    for (const s of [front.s0 + 0.14, front.s1 - 0.14]) {
      if (!faceAt(front, s, front.eave - 0.3)) continue;
      const p = onWall(front.wall, s, front.eave - 0.1, 0.09);
      beam(
        l,
        'metal',
        [p[0], env.ground(p[0], p[2]), p[2]],
        p,
        0.09,
        0.09,
        METAL,
      );
    }
}

/** Half-plane of a polygon: `keep` -1 = below y, +1 = above. */
function clip(poly: V2[], y: number, keep: number): V2[] {
  const out: V2[] = [];
  const inside = (p: V2) => (p[1] - y) * keep >= 0;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    if (inside(a)) out.push(a);
    if (inside(a) !== inside(b)) {
      const t = (y - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * t, y]);
    }
  });
  return out;
}

/** A plain timber shed with a single-pitch roof on a rectangle (the outbuildings with no state model). */
export function buildShed(
  bucket: Bucket,
  o: Outbuilding,
  env: VillageEnv,
  height = 2.3,
): void {
  const l = new Local(bucket, tileKey(o.x, o.z), { x: 0, z: 0, yaw: 0 }, 0);
  const c = Math.cos(o.angle);
  const s = Math.sin(o.angle);
  const at = (u: number, v: number): [number, number] => [
    o.x + u * c - v * s,
    o.z + u * s + v * c,
  ];
  const [hw, hd] = [o.w / 2, o.d / 2];
  const corners = [at(-hw, -hd), at(hw, -hd), at(hw, hd), at(-hw, hd)];
  const hs = corners.map(([x, z]) => env.ground(x, z));
  const base = Math.max(...hs) - 0.1;
  const low = Math.min(...hs) - 0.3;
  // The roof falls towards +v.
  const yAt = (v: number) => base + height - (v > 0 ? 0 : -0.4);
  const tops = [yAt(-hd), yAt(-hd), yAt(hd), yAt(hd)];
  const finish =
    WALLS[pick(['timber', 'timberDark', 'timber'] as const, o.id, 1)];
  const road = env.road(o.x, o.z);
  let front: Wall | undefined;
  let frontLen = 0;
  let best = -Infinity;
  corners.forEach((a, i) => {
    const j = (i + 1) % 4;
    const b = corners[j];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let n: V3 = [(b[1] - a[1]) / len, 0, -(b[0] - a[0]) / len];
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    if (n[0] * (mx - o.x) + n[2] * (mz - o.z) < 0) n = [-n[0], 0, -n[2]];
    const w: Wall = { o: [a[0], 0, a[1]], n };
    const sb = along(w, b[0], b[1]);
    shape(
      l,
      finish.key,
      w,
      [
        [0, low],
        [sb, low],
        [sb, tops[j]],
        [0, tops[i]],
      ],
      0,
      finish.color,
    );
    const toRoad = (n[0] * (road.x - mx) + n[2] * (road.z - mz)) * len;
    if (toRoad > best) {
      best = toRoad;
      front = { o: [mx, 0, mz], n };
      frontLen = len;
    }
  });
  if (front && frontLen > 1.6)
    quad(
      l,
      'timberPost',
      front,
      [-0.5, 0.5],
      [base, base + Math.min(1.9, height - 0.15)],
      0.03,
      WALLS.timberDark.color,
    );
  const roof = pick([ROOFS.felt, ROOFS.rust, ROOFS.sheetGrey], o.id, 2);
  const m = 0.22;
  const pts: V3[] = [
    [-hw - m, -hd - m],
    [hw + m, -hd - m],
    [hw + m, hd + m],
    [-hw - m, hd + m],
  ].map(([u, v]) => {
    const [x, z] = at(u, v);
    return [x, base + height + 0.4 * (-v / (2 * hd) + 0.5) + 0.04, z];
  });
  const uv = (p: V3): V2 => [p[0] * c + p[2] * s, -p[0] * s + p[2] * c];
  l.fan(roof.key, pts, roof.color, [0, 1, 0], uv);
  l.fan(
    'paint',
    pts.map((p): V3 => [p[0], p[1] - 0.09, p[2]]),
    '#5b4b3c',
    [0, -1, 0],
    uv,
  );
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % 4];
    l.fan(
      'paint',
      [a, b, [b[0], b[1] - 0.12, b[2]], [a[0], a[1] - 0.12, a[2]]],
      '#4b3c30',
      [(a[0] + b[0]) / 2 - o.x, 0, (a[2] + b[2]) / 2 - o.z],
      () => [0, 0],
    );
  });
}
