import {
  Box2,
  BoxGeometry,
  CylinderGeometry,
  Matrix4,
  SphereGeometry,
  Vector2,
} from 'three';
import { HEDGE_LENGTH } from '../../../assets/builders/hedges';
import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import type { ScatterInstance } from '../../../world/scatter';
import { Bucket, tileKey, type Frame } from '../start-row/build/kit';
import type { MatKey } from '../start-row/build/materials';
import { meshFence } from '../start-row/build/props';
import type { PadDef } from '../../shared/types';
import { Local, type V3 } from '../hilltop/build/shapes';

/**
 * The walls and fences along the village stretch of the stage road, one style per house as in the street pictures. The
 * lines are placed by eye, at least 5.5 m from the road's middle, and break where a lane joins it. No end just stops:
 * it turns back into the plot (`back`) as far as a house, a lane or out of sight of the road.
 */

export type FrontStyle =
  | 'precast'
  | 'brick'
  | 'pink'
  | 'sheet'
  | 'retaining'
  | 'white'
  | 'wire'
  | 'iron'
  | 'gated'
  | 'blockslat'
  | 'mesh'
  | 'tall';

export interface FrontRun {
  style: FrontStyle;
  /** The wall's line, flat [x0, z0, x1, z1, ...], west to east. */
  line: number[];
  /** A gate takes the wall's place between these two x. */
  gate?: [number, number];
  /** Which way the road lies: +1 north of the line (-z), -1 south of it. */
  road: 1 | -1;
  /** How far the fence turns back from its west and east ends (m); 0 = the end stands open at a way in. */
  back: [number, number];
}

export const FRONTS: FrontRun[] = [
  {
    style: 'precast',
    road: 1,
    back: [21.5, 20],
    line: [
      470.2, -214.4, 485.8, -211.6, 501.5, -208.7, 517.1, -205.5, 532.6, -202.1,
      541.2, -200,
    ],
  },
  {
    style: 'brick',
    road: 1,
    back: [25, 25],
    line: [575, -190.2, 586, -187.2, 598.5, -183.7, 608, -181],
    gate: [598.5, 604],
  },
  {
    style: 'pink',
    road: -1,
    back: [25, 25],
    line: [652.1, -180.5, 663.5, -176.7, 676.8, -172.3],
  },
  {
    style: 'sheet',
    road: -1,
    back: [25, 16],
    line: [763.2, -144.1, 778.5, -139, 795.2, -134.4, 807, -134.6],
  },
  {
    style: 'retaining',
    road: -1,
    back: [16, 19],
    line: [838, -132, 851, -132.8, 864, -133.6],
  },
  {
    style: 'white',
    road: -1,
    back: [25, 25],
    line: [913, -137.2, 928, -137.8, 943, -138, 958, -138.8],
    gate: [918, 924],
  },
  {
    style: 'wire',
    road: 1,
    back: [25, 5],
    line: [920.3, -125.9, 936.2, -126, 950.3, -126.1],
  },
  {
    style: 'iron',
    road: -1,
    back: [12.5, 20],
    line: [1243.4, -159.8, 1251.3, -160, 1257.6, -160],
  },
  {
    style: 'iron',
    road: -1,
    back: [0, 22],
    line: [1265.2, -159.9, 1273.4, -160.8],
  },
  {
    style: 'gated',
    road: -1,
    back: [11, 19.5],
    line: [1280, -162, 1287.7, -163.8, 1296.5, -165.8],
    gate: [1286, 1290],
  },
  {
    style: 'blockslat',
    road: -1,
    back: [8.5, 0],
    line: [1382.6, -178.9, 1387.7, -178.9],
  },
  {
    style: 'blockslat',
    road: -1,
    back: [25, 10.5],
    line: [1396, -178.7, 1404.3, -178, 1417.2, -176.6],
  },
  {
    style: 'mesh',
    road: -1,
    back: [0, 3],
    line: [
      1487, -183.2, 1501.9, -186.5, 1517.2, -190.6, 1532.3, -195.1, 1537,
      -196.7,
    ],
  },
  {
    style: 'tall',
    road: -1,
    back: [25, 16],
    line: [1484.5, -190.2, 1492.5, -193.7, 1504, -197.8, 1515.5, -202],
  },
];

/** Height and thickness of each style's solid part (m); 0 = nothing the car hits. */
const BODY: Record<FrontStyle, [height: number, thick: number]> = {
  precast: [2.6, 0.24],
  brick: [1.9, 0.3],
  pink: [1.7, 0.25],
  sheet: [2.0, 0.1],
  retaining: [2.1, 0.35],
  white: [2.3, 0.25],
  wire: [0, 0],
  iron: [1.7, 0.1],
  gated: [2.2, 0.25],
  blockslat: [2.0, 0.25],
  mesh: [1.7, 0.2],
  tall: [4.0, 0.4],
};

const pointsOf = (line: number[]): Vector2[] =>
  Array.from(
    { length: line.length / 2 },
    (_, i) => new Vector2(line[2 * i], line[2 * i + 1]),
  );

/** The style of a front's turned-back ends: the plain ones carry on, the decorated ones get a mesh side fence. */
const SIDE: Partial<Record<FrontStyle, FrontStyle>> = {
  precast: 'mesh',
  pink: 'mesh',
  iron: 'mesh',
};

/** The side fences of a front: from each end that has one, square back from the road. */
function sides(run: FrontRun): { style: FrontStyle; line: number[] }[] {
  const k = pointsOf(run.line);
  const n = k.length;
  return [
    { p: k[0], dir: k[1].clone().sub(k[0]), len: run.back[0] },
    { p: k[n - 1], dir: k[n - 1].clone().sub(k[n - 2]), len: run.back[1] },
  ]
    .filter((e) => e.len > 0)
    .map(({ p, dir, len }) => {
      dir.normalize();
      const x = p.x - dir.y * run.road * len;
      const z = p.y + dir.x * run.road * len;
      return { style: SIDE[run.style] ?? run.style, line: [p.x, p.y, x, z] };
    });
}

/** Every solid or wired line: the fronts and their side fences. */
const allRuns = (): { style: FrontStyle; line: number[] }[] =>
  FRONTS.flatMap((run) => [run, ...sides(run)]);

/** The line resampled every `step` m (both ends kept). */
function fine(line: number[], step = 2): Vector2[] {
  const k = pointsOf(line);
  const out = [k[0]];
  for (let i = 1; i < k.length; i++) {
    const n = Math.max(1, Math.round(k[i].distanceTo(k[i - 1]) / step));
    for (let j = 1; j <= n; j++) out.push(k[i - 1].clone().lerp(k[i], j / n));
  }
  return out;
}

/** Points every `pitch` m along a line from `start` m on, each with the line's direction there. */
function along(
  line: Vector2[],
  pitch: number,
  start = 0,
): [Vector2, Vector2][] {
  const out: [Vector2, Vector2][] = [];
  let walked = 0;
  let next = start;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const d = line[i].clone().sub(a);
    const len = d.length();
    d.divideScalar(len);
    while (next <= walked + len + 1e-6) {
      out.push([a.clone().addScaledVector(d, next - walked), d.clone()]);
      next += pitch;
    }
    walked += len;
  }
  return out;
}

/** Splits a line at the gate's x range: the wall's parts and the gate itself. */
function split(run: FrontRun): { walls: Vector2[][]; gate?: Vector2[] } {
  const k = fine(run.line);
  if (!run.gate) return { walls: [k] };
  const [x0, x1] = run.gate;
  const at = (x: number): Vector2 => {
    const i = k.findIndex((p) => p.x >= x);
    if (i <= 0) return (i === 0 ? k[0] : k[k.length - 1]).clone();
    return k[i - 1]
      .clone()
      .lerp(k[i], (x - k[i - 1].x) / (k[i].x - k[i - 1].x));
  };
  const [a, b] = [at(x0), at(x1)];
  const walls = [
    [...k.filter((p) => p.x < x0 - 0.1), a],
    [b, ...k.filter((p) => p.x > x1 + 0.1)],
  ].filter((w) => w.length > 1 && w[0].distanceTo(w[w.length - 1]) > 0.4);
  return { walls, gate: [a, b] };
}

interface Draw {
  f: Frame;
  l: Local;
  lift: (x: number, z: number) => number;
  /** Site origin: a `Vector2` of the run in the frame's own metres. */
  local: (p: Vector2) => Vector2;
}

/** What stands on the ground goes this far into it (m): the ground dips between the points the walls follow. */
const FOOT = 0.4;
const footOf = (y0: number): number => (y0 === 0 ? -FOOT : y0);

/** A wall `t` thick from `y0` to `y1` over the ground: both faces, the top and the two ends. */
function wall(
  d: Draw,
  key: MatKey,
  line: Vector2[],
  [y0, y1]: [number, number],
  t: number,
  color: string,
): void {
  const pts = line.map(d.local);
  y0 = footOf(y0);
  const face: [number, number][] = [
    [t / 2, y0],
    [t / 2, y1],
  ];
  d.f.sweep(key, pts, face, color, { lift: d.lift });
  d.f.sweep(key, [...pts].reverse(), face, color, { lift: d.lift });
  d.f.sweep(
    key,
    pts,
    [
      [t / 2, y1],
      [-t / 2, y1],
    ],
    color,
    { lift: d.lift },
  );
  const last = pts.length - 1;
  for (const [p, q] of [
    [pts[0], pts[1]],
    [pts[last], pts[last - 1]],
  ]) {
    const out = p.clone().sub(q).normalize();
    const g = d.lift(p.x, p.y);
    const at = (off: number, y: number): V3 => [
      p.x - out.y * off,
      g + y,
      p.y + out.x * off,
    ];
    d.l.fan(
      key,
      [at(-t / 2, y0), at(t / 2, y0), at(t / 2, y1), at(-t / 2, y1)],
      color,
      [out.x, 0, out.y],
      (v) => [v[0] + v[2], v[1] - g],
    );
  }
}

/** The road's side of a band `y0` to `y1` over the ground, `off` m out from the wall's middle. */
function band(
  d: Draw,
  line: Vector2[],
  [y0, y1]: [number, number],
  off: number,
  road: 1 | -1,
  color: string,
): void {
  const pts = line.map(d.local);
  d.f.sweep(
    'paint',
    road > 0 ? pts : pts.reverse(),
    [
      [off, y0],
      [off, y1],
    ],
    color,
    { lift: d.lift },
  );
}

/** A box `len` along `dir`, `y0` to `y1` over the ground at `p`, `t` across. */
function post(
  d: Draw,
  p: Vector2,
  dir: Vector2,
  [y0, y1]: [number, number],
  len: number,
  t: number,
  color: string,
  key: MatKey = 'paint',
): void {
  const q = d.local(p);
  y0 = footOf(y0);
  d.l.add(
    key,
    new BoxGeometry(len, y1 - y0, t),
    color,
    new Matrix4()
      .makeTranslation(q.x, d.lift(q.x, q.y) + (y0 + y1) / 2, q.y)
      .multiply(new Matrix4().makeRotationY(-Math.atan2(dir.y, dir.x))),
  );
}

/**
 * Both faces (or only the `road`'s) of a thin upright piece `len` along `dir`, its foot and top (over the ground at `p`)
 * given at each end.
 */
function plate(
  d: Draw,
  p: Vector2,
  dir: Vector2,
  len: number,
  [a, b]: number[][],
  t: number,
  color: string,
  road?: 1 | -1,
): void {
  const q = d.local(p);
  const g = d.lift(q.x, q.y);
  for (const s of road ? [-road] : [1, -1]) {
    const n: V3 = [-dir.y * s, 0, dir.x * s];
    const at = (u: number, y: number): V3 => [
      q.x + dir.x * u + (n[0] * t) / 2,
      g + y,
      q.y + dir.y * u + (n[2] * t) / 2,
    ];
    d.l.fan(
      'paint',
      [
        at(-len / 2, a[0]),
        at(len / 2, b[0]),
        at(len / 2, b[1]),
        at(-len / 2, a[1]),
      ],
      color,
      n,
      (v) => [v[0], v[1]],
    );
  }
}

/** Black pickets with a bowed top between posts `bay` m apart (wrought iron). */
function railings(d: Draw, line: Vector2[], y0: number, h: number): void {
  const bay = 2.4;
  for (const [p, dir] of along(line, bay))
    post(d, p, dir, [0, h + 0.15], 0.09, 0.09, '#1e2023');
  for (const [p, dir] of along(line, 0.14)) {
    const u = (p.distanceTo(line[0]) % bay) / bay;
    post(
      d,
      p,
      dir,
      [y0 + 0.08, h - 0.22 + 0.24 * Math.sin(Math.PI * u)],
      0.022,
      0.022,
      '#1e2023',
    );
  }
  wall(d, 'metal', line, [y0 + 0.14, y0 + 0.19], 0.04, '#1e2023');
  wall(d, 'metal', line, [h - 0.4, h - 0.35], 0.04, '#1e2023');
}

/** A flat sheet gate between two points. */
function sheetGate(d: Draw, [a, b]: Vector2[], h: number, color: string): void {
  const dir = b.clone().sub(a).normalize();
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const len = a.distanceTo(b);
  // (into the ground: it stands level where the way in slopes)
  post(d, mid, dir, [0, h], len - 0.16, 0.06, color);
  for (const y of [0.45, h / 2, h - 0.3])
    post(d, mid, dir, [y, y + 0.05], len - 0.2, 0.09, '#6e5a30');
  for (const p of [a, mid, b])
    post(d, p, dir, [0, h + 0.1], 0.1, 0.12, '#6e5a30');
}

/** The brick front's concrete strip reaches this far from the wall, to the road's edge (m). */
const APRON = 3.9;

/**
 * The ground under that strip (`MapDef.terrain.pads`), from the road's edge to past the wall: the road's ditch is filled
 * in before the wall, the concrete runs level across it (draped over the ditch it sagged 40 cm between road and wall).
 */
export function frontagePads(): PadDef[] {
  return FRONTS.filter((run) => run.style === 'brick').map((run) => {
    const k = fine(run.line);
    const beside = (out: number): number[][] =>
      k.map((p, i) => {
        const d = k[Math.min(i + 1, k.length - 1)]
          .clone()
          .sub(k[Math.max(i - 1, 0)])
          .normalize()
          .multiplyScalar(run.road * out);
        return [p.x + d.y, p.y - d.x];
      });
    const edge = beside(APRON - 0.3);
    return {
      name: `frontage_${run.style}`,
      polygon: [...edge, ...beside(-0.4).reverse()].flat(),
      blend: 1.2,
      // (level with the road's edge)
      frontage: edge.flat(),
      lift: 0,
      bend: true,
      hold: true,
    };
  });
}

/** The pale concrete strip before the brick wall, past its gate too: laid over the verge as the car drives on it. */
function apron(d: Draw, line: Vector2[], road: 1 | -1): void {
  // (the drawn ground runs straight from metre to metre: in a hollow that is above its own height)
  const lift = (x: number, z: number): number => {
    const mid = (u: number, v: number) =>
      (d.lift(x + u, z + v) + d.lift(x - u, z - v)) / 2;
    return Math.max(
      d.lift(x, z),
      mid(0.5, 0),
      mid(0, 0.5),
      mid(0.5, 0.5),
      mid(0.5, -0.5),
    );
  };
  // (from the road's edge to under the wall and the gate; the section is offset to the left of travel = north, the
  // road's side for `road` +1)
  const n = 10;
  const section = Array.from({ length: n + 1 }, (_, i): [number, number] => [
    road * APRON * (1 - i / n),
    0.05,
  ]);
  d.f.sweep('concrete', line.map(d.local), section, '#d9d5c9', {
    lift,
    drape: true,
  });
}

const DRAW: Record<
  FrontStyle,
  // (`run` only for the front itself, not for a side fence)
  (d: Draw, line: Vector2[], run?: FrontRun) => void
> = {
  // White cast panels on a concrete base: a wall moulded as bricks, over it a panel open on balusters in its middle, a
  // rolled coping in waves, piers with balls. The moulded joints are on the road's side only.
  precast(d, line, run) {
    const road = run?.road ?? 1;
    const white = '#e9e7e0';
    const joint = '#bfbab0';
    const base = 0.3;
    const top = base + 1.62;
    wall(d, 'concrete', line, [0, base], 0.24, '#b5b0a4');
    wall(d, 'paint', line, [base, top], 0.1, white);
    const course = 0.18;
    for (let i = 1; i < 9; i++)
      band(
        d,
        line,
        [base + i * course, base + i * course + 0.018],
        0.056,
        road,
        joint,
      );
    // The upright joints of the moulded bricks, every other course set over.
    for (const [i, [p, dir]] of along(line, 0.24).entries())
      for (let c = i % 2; c < 9; c += 2) {
        const ys = [base + c * course, base + (c + 1) * course];
        plate(d, p, dir, 0.016, [ys, ys], 0.112, joint, road);
      }
    // The wave of the coping over a 2.2 m panel, and the round of the opening under it.
    const wave = (u: number) => top + 0.52 - 0.24 * Math.cos(2 * Math.PI * u);
    const open = (u: number) => {
      const k = Math.abs(u - 0.5) / 0.3;
      return k < 1 ? 0.55 * Math.sqrt(1 - k * k) : 0;
    };
    const panels = along(line, 2.2);
    for (const [p, dir] of panels.slice(0, -1)) {
      const n = 16;
      for (let k = 0; k < n; k++) {
        const [u0, u1] = [k / n, (k + 1) / n];
        const mid = (u0 + u1) / 2;
        const q = p.clone().addScaledVector(dir, 2.2 * mid);
        const w = 2.2 / n;
        const col = (u: number) => [top + 0.05 + open(u), wave(u)];
        plate(d, q, dir, w, [col(u0), col(u1)], 0.08, white);
        plate(
          d,
          q,
          dir,
          w,
          [
            [top - 0.02, top + 0.06],
            [top - 0.02, top + 0.06],
          ],
          0.1,
          white,
        );
        const at = d.local(q);
        d.l.add(
          'paint',
          new CylinderGeometry(0.075, 0.075, 0.2, 6),
          '#dedbd2',
          new Matrix4()
            .makeTranslation(at.x, d.lift(at.x, at.y) + wave(mid) + 0.02, at.y)
            .multiply(new Matrix4().makeRotationY(-Math.atan2(dir.y, dir.x)))
            .multiply(new Matrix4().makeRotationX(Math.PI / 2)),
        );
        if (open(mid) > 0.12 && k % 2)
          post(
            d,
            q,
            dir,
            [top + 0.05, top + 0.07 + open(mid)],
            0.05,
            0.05,
            white,
          );
      }
    }
    for (const [p, dir] of panels) {
      const cap = base + 2.4;
      post(d, p, dir, [0, cap], 0.22, 0.22, white);
      post(d, p, dir, [cap, cap + 0.07], 0.28, 0.28, '#d8d5cc');
      const q = d.local(p);
      d.f.add('paint', new SphereGeometry(0.15, 8, 6), white, {
        matrix: new Matrix4().makeTranslation(
          q.x,
          d.lift(q.x, q.y) + cap + 0.2,
          q.y,
        ),
      });
    }
  },
  // Tan brick with two red bands and a cap (the concrete before it and its gate: `apron`).
  brick(d, line) {
    wall(d, 'paleBrick', line, [0, 1.82], 0.26, '#b98a66');
    for (const y of [0.62, 1.34])
      wall(d, 'paint', line, [y, y + 0.07], 0.275, '#9d5138');
    wall(d, 'paint', line, [1.82, 1.9], 0.34, '#c9b08a');
  },
  // A low rendered wall, pillars and iron bars between them.
  pink(d, line) {
    wall(d, 'render', line, [0, 0.75], 0.2, '#d8b097');
    for (const [p, dir] of along(line, 2.8)) {
      post(d, p, dir, [0, 1.6], 0.3, 0.3, '#d8b097', 'render');
      post(d, p, dir, [1.6, 1.68], 0.38, 0.38, '#a86f56');
    }
    for (const [p, dir] of along(line, 0.16))
      post(d, p, dir, [0.75, 1.45], 0.025, 0.025, '#3a3d40');
    wall(d, 'metal', line, [1.3, 1.35], 0.04, '#3a3d40');
  },
  // Grey corrugated sheet.
  sheet(d, line) {
    wall(d, 'sheet', line, [0.05, 2.0], 0.05, '#a7acae');
    for (const [p, dir] of along(line, 2.4))
      post(d, p, dir, [0, 2.05], 0.08, 0.14, '#6f7477', 'metal');
  },
  // Concrete wall with the stubs of round posts on it, clear of its ends (a side starts past the corner's own).
  retaining(d, line, run) {
    wall(d, 'concrete', line, [0, 2.1], 0.32, '#d8d0bd');
    for (const [p, dir] of along(line, 3.4, run ? 0.5 : 3.4)) {
      // (wider than the wall: flush with its face to the road)
      const back = run ? run.road * 0.08 : 0;
      const q = d.local(p).add(new Vector2(-dir.y * back, dir.x * back));
      d.f.add('paint', new CylinderGeometry(0.24, 0.24, 0.75, 12), '#bab6aa', {
        matrix: new Matrix4().makeTranslation(q.x, d.lift(q.x, q.y) + 2.4, q.y),
      });
    }
  },
  // Tall white render with pilasters and caps; a plain sheet gate.
  white(d, line) {
    wall(d, 'render', line, [0, 2.2], 0.2, '#f4f3ee');
    wall(d, 'paint', line, [2.2, 2.3], 0.28, '#e4e2da');
    for (const [p, dir] of along(line, 3.6)) {
      post(d, p, dir, [0, 2.42], 0.34, 0.3, '#f4f3ee', 'render');
      post(d, p, dir, [2.42, 2.5], 0.44, 0.4, '#e4e2da');
    }
  },
  // Weathered wooden posts and three wires.
  wire(d, line) {
    for (const [i, [p, dir]] of along(line, 3.2).entries())
      post(d, p, dir, [0, 1.25 + 0.1 * (i % 3)], 0.11, 0.11, '#6e6254');
    for (const y of [0.45, 0.8, 1.15])
      wall(d, 'metal', line, [y, y + 0.012], 0.012, '#6d6f70');
  },
  // Black wrought iron on a low kerb (its hedge: `frontagePlants`).
  iron(d, line) {
    wall(d, 'concrete', line, [0, 0.25], 0.22, '#cfccc2');
    railings(d, line, 0.2, 1.75);
  },
  // A white wall with a wrought-iron gate.
  gated(d, line) {
    wall(d, 'render', line, [0, 2.1], 0.22, '#f1efe9');
    wall(d, 'paint', line, [2.1, 2.18], 0.3, '#dedbd2');
  },
  // Grey block with a slatted fence on it.
  blockslat(d, line) {
    wall(d, 'wall', line, [0, 1.35], 0.22, '#b9b7b0');
    wall(d, 'paint', line, [1.35, 1.43], 0.28, '#cbc8c0');
    for (let y = 1.52; y < 1.98; y += 0.12)
      wall(d, 'metal', line, [y, y + 0.075], 0.03, '#70757a');
    for (const [p, dir] of along(line, 2.5))
      post(d, p, dir, [0, 2.05], 0.18, 0.24, '#c4c1b8');
  },
  // Black wire mesh on a low concrete wall.
  mesh(d, line) {
    wall(d, 'concrete', line, [0, 0.55], 0.2, '#c8c5bb');
    meshFence(d.f, line.map(d.local), {
      lift: d.lift,
      bottom: 0.55,
      top: 1.7,
      post: '#25272a',
      postTop: 1.78,
      even: true,
    });
  },
  // The high concrete wall the hall's yard is cut behind.
  tall(d, line) {
    wall(d, 'concrete', line, [0, 4.0], 0.36, '#a5a299');
    for (const y of [1.0, 2.0, 3.0])
      wall(d, 'paint', line, [y, y + 0.025], 0.375, '#8f8c83');
  },
};

export function* buildFrontages(
  bucket: Bucket,
  ground: TerrainSampler,
): Generator<void> {
  for (const run of FRONTS) {
    yield;
    const [x0, z0] = run.line;
    const l = new Local(bucket, tileKey(x0, z0), { x: x0, z: z0, yaw: 0 }, 0);
    const local = (p: Vector2) => new Vector2(p.x - x0, p.y - z0);
    const d: Draw = {
      f: l.frame,
      l,
      local,
      lift: (x, z) => ground.height(x + x0, z + z0),
    };
    const { walls, gate } = split(run);
    // Where a side fence turns back, the front runs on over its thickness: a closed corner.
    const side = SIDE[run.style] ?? run.style;
    const over = Math.max(BODY[run.style][1], BODY[side][1]) / 2 + 0.02;
    const runOn = (end: Vector2, before: Vector2): void => {
      end.addScaledVector(end.clone().sub(before).normalize(), over);
    };
    const [first, final] = [walls[0], walls[walls.length - 1]];
    if (run.back[0] > 0) runOn(first[0], first[1]);
    if (run.back[1] > 0)
      runOn(final[final.length - 1], final[final.length - 2]);
    for (const line of walls) DRAW[run.style](d, line, run);
    if (run.style === 'brick')
      apron(
        d,
        [first[0], ...fine(run.line, 1).slice(1, -1), final[final.length - 1]],
        run.road,
      );
    for (const side of sides(run)) DRAW[side.style](d, fine(side.line));
    if (!gate) continue;
    if (run.style === 'brick') sheetGate(d, gate, 1.85, '#a5883f');
    else if (run.style === 'white') sheetGate(d, gate, 2.0, '#cfccc4');
    else railings(d, gate, 0, 2.1);
    if (run.style === 'gated')
      for (const p of gate) {
        const dir = gate[1].clone().sub(gate[0]).normalize();
        post(d, p, dir, [0, 2.4], 0.4, 0.4, '#f1efe9', 'render');
      }
  }
}

/** The solid walls and fences, as boxes about 2 m long. */
export function frontageColliders(ground: TerrainSampler): StaticCollider[] {
  const out: StaticCollider[] = [];
  for (const run of allRuns()) {
    const [h, t] = BODY[run.style];
    if (!h) continue;
    const k = fine(run.line);
    for (let i = 1; i < k.length; i++) {
      const [a, b] = [k[i - 1], k[i]];
      const [x, z] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      const hx = a.distanceTo(b) / 2;
      const hz = Math.max(0.1, t / 2);
      out.push({
        kind: 'box',
        x,
        z,
        y: ground.height(x, z) - 0.5,
        h: h + 0.5,
        hx,
        hz,
        rot: -Math.atan2(b.y - a.y, b.x - a.x),
        r: Math.hypot(hx, hz),
      });
    }
  }
  return out;
}

/** Every straight piece of `allRuns`, and the box round them all: scatter asks `onFrontage` for each candidate point. */
let pieces: { list: [number, number, number, number][]; box: Box2 } | undefined;

function frontagePieces(): NonNullable<typeof pieces> {
  if (pieces) return pieces;
  const list: [number, number, number, number][] = [];
  const box = new Box2();
  for (const run of allRuns()) {
    const k = pointsOf(run.line);
    k.forEach((p) => box.expandByPoint(p));
    for (let i = 1; i < k.length; i++)
      list.push([
        k[i - 1].x,
        k[i - 1].y,
        k[i].x - k[i - 1].x,
        k[i].y - k[i - 1].y,
      ]);
  }
  return (pieces = { list, box });
}

/** Within `m` m of a wall or fence (nothing grows through one). */
export function onFrontage(x: number, z: number, m: number): boolean {
  const { list, box } = frontagePieces();
  const reach = 0.3 + m;
  if (x < box.min.x - reach || x > box.max.x + reach) return false;
  if (z < box.min.y - reach || z > box.max.y + reach) return false;
  return list.some(([ax, az, ex, ez]) => {
    const t = Math.min(
      1,
      Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)),
    );
    return Math.hypot(x - ax - ex * t, z - az - ez * t) < reach;
  });
}

const aprons = FRONTS.filter((run) => run.style === 'brick').map((run) => ({
  k: pointsOf(run.line),
  road: run.road,
}));

/** Within `m` m of the concrete strip before the brick wall (on the road's side of it only). */
export function onApron(x: number, z: number, m: number): boolean {
  return aprons.some(({ k, road }) =>
    k.slice(1).some((b, i) => {
      const a = k[i];
      const d = b.clone().sub(a);
      const len = d.length();
      d.divideScalar(len);
      const t = (x - a.x) * d.x + (z - a.y) * d.y;
      const out = road * ((x - a.x) * d.y - (z - a.y) * d.x);
      return t > -m && t < len + m && out > -m && out < APRON + m;
    }),
  );
}

/** Trees between the road and a house the fronts leave open: x, z, asset, variant, scale. */
const TREES: [number, number, string, number, number][] = [
  [934, -122.5, 'walnut_tree', 1, 0.9],
  [940.5, -120.5, 'oak_tree', 2, 0.85],
  [946, -123, 'walnut_tree', 0, 1],
  [953.5, -121.5, 'fruit_tree', 1, 1.1],
  [938, -116, 'walnut_tree', 2, 0.75],
  // (beside the tall gable house)
  [709, -137.5, 'walnut_tree', 0, 1],
  [735, -133, 'walnut_tree', 1, 0.95],
  [713, -133.5, 'walnut_tree', 2, 0.8],
  [721.4, -138.6, 'pack_bush', 0, 0.9],
  [720.6, -134.6, 'pack_bush', 2, 1.6],
  // (the green behind the cream house at the road's edge)
  [1147, -171.5, 'walnut_tree', 2, 0.9],
  [1156, -172.5, 'fruit_tree', 0, 1.2],
  [1164, -170, 'walnut_tree', 0, 0.8],
];

/** The slim young conifers in the strip behind the mesh fence (x along it), as the street picture has them. */
const COLUMNS = [
  1488.6, 1491.4, 1494.9, 1498.6, 1502.6, 1505.4, 1508.8, 1512, 1515.6, 1518.9,
  1522.4, 1526, 1529.5,
];

/**
 * The green along the fronts: clipped hedges behind the iron fences, the young conifers behind the mesh fence, the bush
 * before it and `TREES`.
 */
export function frontagePlants(ground: TerrainSampler): ScatterInstance[] {
  const at = (
    asset: string,
    variant: number,
    x: number,
    z: number,
    rotY: number,
    scale: number,
    o: Partial<ScatterInstance> = {},
  ): ScatterInstance => ({
    asset,
    variant,
    x,
    y: ground.height(x, z),
    z,
    rotY,
    scale,
    tiltX: 0,
    tiltZ: 0,
    ...o,
  });
  const hedges = FRONTS.filter((r) => r.style === 'iron').flatMap((r) => {
    const line = pointsOf(r.line);
    const out: ScatterInstance[] = [];
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const d = b.clone().sub(a);
      const len = d.length();
      d.divideScalar(len);
      // Whole stretches from post to post, 0.6 m behind the bars, up and down with the ground.
      const n = Math.round(len / HEDGE_LENGTH);
      const p = (k: number) => {
        const t = (len * k) / n;
        const x = a.x + d.x * t - d.y * r.road * 0.6;
        const z = a.y + d.y * t + d.x * r.road * 0.6;
        return [x, ground.height(x, z), z];
      };
      for (let k = 0; k < n; k++) {
        const [q, e] = [p(k), p(k + 1)];
        out.push(
          at(
            'clipped_hedge',
            (i + k) % 3,
            (q[0] + e[0]) / 2,
            (q[2] + e[2]) / 2,
            Math.atan2(-d.y, d.x),
            1,
            {
              y: (q[1] + e[1]) / 2 - 0.03,
              tiltZ: Math.atan2(e[1] - q[1], len / n),
              sx: len / n / HEDGE_LENGTH + 0.01,
              sy: 1.2,
            },
          ),
        );
      }
    }
    return out;
  });
  const mesh = FRONTS.find((r) => r.style === 'mesh')!;
  const strip = pointsOf(mesh.line);
  const zAt = (x: number) => {
    const i = Math.max(
      1,
      strip.findIndex((p) => p.x >= x),
    );
    const [a, b] = [strip[i - 1], strip[i]];
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  };
  return [
    ...hedges,
    ...COLUMNS.map((x, i) =>
      at(
        'cypress_tree',
        i % 3,
        x,
        zAt(x) - 0.95,
        i * 2.4,
        0.29 + 0.02 * (i % 4),
      ),
    ),
    at('pack_bush', 0, 1505.1, zAt(1505.1) + 0.9, 1, 1.35, { sy: 1.35 }),
    ...TREES.map(([x, z, asset, variant, scale], i) =>
      at(asset, variant, x, z, i * 1.9, scale),
    ),
  ];
}
