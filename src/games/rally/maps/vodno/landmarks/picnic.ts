import { Color } from 'three';
import type { StaticCollider } from '../../../physics/types';
import type { PadDef } from '../../shared/types';
import {
  boxCollider,
  cylinderCollider,
  type Local,
  type V2,
  type V3,
} from './common';
import { slope } from './finish-huts';
import { stoneRoad, STONE_ROAD_WIDTH } from './lot-park';
import {
  globeLamp,
  parasol,
  picnicTable,
  post,
  strut,
  turn,
  wallSeg,
} from './park';
import { hipped } from './park-houses';
import { SREDNO_LOT, toWorld, type Area } from './sites';

/**
 * The picnic wood beside the finish car park, in the lot's frame (local x along the kerb, up the slope; z away from it):
 * open timber shelters under the conifers, log tables, a stone-paved path with globe lamps and the wide steps down to it from
 * the kerb; along the paved road to the cable car low log rails, notice boards and the stalls' parasols. The shelters, tables,
 * rails and parasols follow ground views; the line of the path and the steps is our own guess.
 */
const SITE = SREDNO_LOT;
const RED_WOOD = '#6b3527';
const BROWN = '#5a4232';
/** The grey stone tile warmed to the path's pale slabs. */
const PALE_STONE = new Color(0.98, 0.92, 0.8);

interface Shelter {
  x: number;
  z: number;
  hw: number;
  hd: number;
  /** Its bays along x, and the tables under it. */
  bays: number;
  tables: V2[];
}
const SHELTERS: Shelter[] = [
  { x: -36.5, z: 19.6, hw: 2, hd: 1.7, bays: 1, tables: [[0, 0]] },
  {
    x: -34,
    z: 27.6,
    hw: 3.6,
    hd: 2.3,
    bays: 3,
    // (the third table is OSM's own, osm-features.ts)
    tables: [
      [-2.2, 0],
      [2.4, 0.1],
    ],
  },
];
/** Log tables on the grass (x, z, yaw). */
const TABLES: [number, number, number][] = [
  [-43.5, 21.4, 0.4],
  [-48.6, 24.5, -0.3],
  [-13.2, 22.8, 0.2],
  [12, 30.4, 0.5],
  [22.6, 29, -0.4],
  [-6, 31.4, 0.9],
];
const PATH: V2[] = [
  // (from the foot trail under the fence)
  [27.4, 20.8],
  [21, 24.6],
  [10, 26.2],
  [-1, 26.9],
  [-10, 27.4],
  [-17.4, 27.4],
];
const PATH_HALF = 0.75;
/**
 * The way down from the kerb to the path (z): slabs over the kerb strip, a flight down the bank (`y` = its levels at the top
 * and the foot, world m), wide slabs on to the path.
 */
const STEPS = {
  x: 2.4,
  half: 1,
  kerb: 14,
  top: 16.4,
  foot: 21.6,
  path: 26,
  y: [227.1, 223.95],
} as const;
const LAMPS: V2[] = [
  [20, 26.8],
  [4.4, 25.2],
  [-12, 28.9],
];
/** The stalls' parasols, over tables (x, z, colour). */
const PARASOLS: [number, number, string][] = [
  [112.6, -6.8, '#a8272c'],
  [116, -5.9, '#d9ac2c'],
  [103.6, 3.4, '#6f2326'],
  [107.2, 4.4, '#2f7a45'],
];
/** Notice boards beside the paved road: metres along it, and the side. */
const BOARDS: [number, 1 | -1][] = [
  [10, 1],
  [22, -1],
];
/** The low rails beside it (from, to, side), open at the stalls. */
const RAILS: [number, number, 1 | -1][] = [
  [3, 9, 1],
  [12, 19, 1],
  [3, 15, -1],
];

/** A point `o` m to the side of the paved road's centre line, `s` m along it (its points are 2 m apart), and its direction. */
function beside(s: number, o: number): { p: V2; dir: V2 } {
  const line = stoneRoad();
  const i = Math.min(line.length - 2, Math.floor(s / 2));
  const [a, b] = [line[i], line[i + 1]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const d: V2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const t = s - i * 2;
  return {
    p: [a[0] + d[0] * t - d[1] * o, a[1] + d[1] * t + d[0] * o],
    dir: d,
  };
}

const rectAt = (
  x: number,
  z: number,
  hw: number,
  hd = hw,
): [number, number, number, number] => [x - hw, x + hw, z - hd, z + hd];

/** Scatter-free ground. */
export const PICNIC_AREAS: Area[] = [
  ...SHELTERS.map((s) => ({
    site: SITE,
    rect: rectAt(s.x, s.z, s.hw + 0.9, s.hd + 0.9),
  })),
  ...[...TABLES, ...PARASOLS].map(([x, z]) => ({
    site: SITE,
    rect: rectAt(x, z, 1.7),
  })),
  {
    site: SITE,
    rect: rectAt(STEPS.x, (STEPS.kerb + STEPS.path) / 2, 1.8, 6.2),
  },
  ...PATH.slice(1).map((b, i) => {
    const a = PATH[i];
    return {
      site: SITE,
      rect: [
        Math.min(a[0], b[0]) - 0.6,
        Math.max(a[0], b[0]) + 0.6,
        Math.min(a[1], b[1]) - 1.1,
        Math.max(a[1], b[1]) + 1.1,
      ] as [number, number, number, number],
    };
  }),
];

/** The shelters' floors on one level, the ground under the way down graded evenly. */
export const PICNIC_PADS: PadDef[] = [
  ...SHELTERS.map((s, i): PadDef => ({
    name: `picnic_shelter_${i}`,
    polygon: (
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const
    ).flatMap(([a, b]) =>
      toWorld(SITE, s.x + a * (s.hw + 0.5), s.z + b * (s.hd + 0.5)),
    ),
    blend: 2,
    level: { at: toWorld(SITE, s.x, s.z), lift: 0.05 },
    surface: 'dirt',
  })),
  ...(
    [
      ['kerb', STEPS.kerb + 0.2, STEPS.top, 227.35, STEPS.y[0]],
      ['bank', STEPS.top, STEPS.foot, ...STEPS.y],
      ['foot', STEPS.foot, STEPS.path, STEPS.y[1], 223.25],
    ] as const
  ).map(([name, z0, z1, y0, y1]) => {
    const at = (a: number, z: number): V2 => toWorld(SITE, STEPS.x + a, z);
    const w = STEPS.half + 0.6;
    return slope(
      `picnic_steps_${name}`,
      [at(-w, z0), at(w, z0), at(w, z1), at(-w, z1)],
      at(0, z0),
      at(0, z1),
      y0,
      y1,
      1.2,
    );
  }),
];

/** The shelters' posts (local). */
function posts(s: Shelter): V2[] {
  const out: V2[] = [];
  for (let i = 0; i <= s.bays; i++)
    for (const e of [-1, 1])
      out.push([s.x - s.hw + (2 * s.hw * i) / s.bays, s.z + e * s.hd]);
  return out;
}

export function picnicColliders(
  ground: (x: number, z: number) => number,
): StaticCollider[] {
  const y = (x: number, z: number): number =>
    ground(...toWorld(SITE, x, z)) - 0.3;
  const round = (x: number, z: number, r: number, h: number): StaticCollider =>
    cylinderCollider(SITE, x, z, y(x, z), r, h);
  return [
    ...SHELTERS.flatMap((s) => [
      ...posts(s).map(([x, z]) => round(x, z, 0.12, 2.8)),
      ...s.tables.map(([x, z]) => round(s.x + x, s.z + z, 1.05, 1.3)),
      // (its back rail)
      boxCollider(
        SITE,
        [s.x - s.hw, s.x + s.hw, s.z + s.hd - 0.06, s.z + s.hd + 0.06],
        y(s.x, s.z + s.hd),
        1.2,
      ),
    ]),
    ...TABLES.map(([x, z]) => round(x, z, 1.05, 1.3)),
    ...PARASOLS.map(([x, z]) => round(x, z, 1.05, 1.3)),
    ...LAMPS.map(([x, z]) => round(x, z, 0.09, 4)),
    ...BOARDS.map(([s, side]) => {
      const [x, z] = beside(s, side * (STONE_ROAD_WIDTH / 2 + 1)).p;
      return round(x, z, 0.8, 2.6);
    }),
  ];
}

export function buildPicnic(
  l: Local,
  gy: (x: number, z: number) => number,
): void {
  for (const s of SHELTERS) shelter(l, s, gy(s.x, s.z));
  for (const [x, z, yaw] of TABLES) picnicTable(l, x, gy(x, z) - 0.02, z, yaw);
  // The path: irregular stones between narrow edge stones, on the ground.
  const line = resample(PATH, 0.9);
  const top = (x: number, z: number): number =>
    Math.max(
      gy(x, z),
      gy(x + 0.6, z),
      gy(x - 0.6, z),
      gy(x, z + 0.6),
      gy(x, z - 0.6),
    ) + 0.035;
  const edge = (i: number, o: number): V3 => {
    const [a, b] = [
      line[Math.max(0, i - 1)],
      line[Math.min(line.length - 1, i + 1)],
    ];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const x = line[i][0] - ((b[1] - a[1]) / len) * o;
    const z = line[i][1] + ((b[0] - a[0]) / len) * o;
    return [x, top(x, z), z];
  };
  const flat = (p: V3): V2 => [p[0], p[2]];
  for (let i = 0; i + 1 < line.length; i++)
    for (const [o0, o1] of [
      [-PATH_HALF, 0],
      [0, PATH_HALF],
    ])
      l.fan(
        'drystone',
        [edge(i, o0), edge(i + 1, o0), edge(i + 1, o1), edge(i, o1)],
        PALE_STONE,
        [0, 1, 0],
        flat,
      );
  steps(l, gy);
  for (const [x, z] of LAMPS) globeLamp(l, x, gy(x, z), z, 3.4);
  for (const [x, z, color] of PARASOLS) {
    const y = gy(x, z);
    picnicTable(l, x, y - 0.02, z, 0.2);
    parasol(l, x, y, z, color, 1.6);
  }
  const off = STONE_ROAD_WIDTH / 2;
  for (const [s, side] of BOARDS) {
    const { p, dir } = beside(s, side * (off + 1));
    noticeBoard(l, p, gy(p[0], p[1]), dir, side);
  }
  for (const [s0, s1, side] of RAILS) {
    const n = Math.round((s1 - s0) / 2);
    for (let i = 0; i < n; i++) {
      const at = (k: number, h: number): V3 => {
        const [x, z] = beside(s0 + ((s1 - s0) * k) / n, side * (off + 0.35)).p;
        return [x, gy(x, z) + h, z];
      };
      strut(l, at(i, 0.42), at(i + 1, 0.42), 0.13, 'timberPost', RED_WOOD);
      for (const k of i === n - 1 ? [i, i + 1] : [i])
        strut(l, at(k, -0.3), at(k, 0.44), 0.14, 'timberPost', RED_WOOD);
    }
  }
}

/** An open shelter: posts on stone feet with short braces, low rails on three sides, a low brown roof, tables. */
function shelter(l: Local, s: Shelter, y: number): void {
  const H = 2.25;
  const [x0, x1, z0, z1] = rectAt(s.x, s.z, s.hw, s.hd);
  const feet = posts(s);
  for (const [x, z] of feet) {
    post(l, x, z, y - 0.4, y + 0.1, 0.3, 'concrete', '#9d978a');
    post(l, x, z, y + 0.1, y + H, 0.14, 'timberPost', RED_WOOD);
  }
  const beam = (a: V2, b: V2, h0: number, h1: number, t: number): void =>
    wallSeg(l, a, b, y + h0, y + h1, t, 'timber', RED_WOOD);
  for (const z of [z0, z1]) {
    beam([x0 - 0.3, z], [x1 + 0.3, z], H - 0.02, H + 0.13, 0.12);
    // (braces from each post to the beam)
    for (const [x, pz] of feet) {
      if (pz !== z) continue;
      for (const e of [-1, 1])
        if (x + e * 0.4 > x0 && x + e * 0.4 < x1)
          strut(
            l,
            [x, y + H - 0.55, z],
            [x + e * 0.5, y + H, z],
            0.07,
            'timber',
            RED_WOOD,
          );
    }
  }
  for (const x of [x0, x1]) beam([x, z0], [x, z1], H - 0.02, H + 0.13, 0.12);
  // Rails: the sides and the back, the front (to the car park) open.
  for (const [a, b] of [
    [
      [x0, z0],
      [x0, z1],
    ],
    [
      [x1, z0],
      [x1, z1],
    ],
    [
      [x0, z1],
      [x1, z1],
    ],
  ] as [V2, V2][])
    for (const h of [0.4, 0.8]) beam(a, b, h, h + 0.1, 0.06);
  hipped(l, s.hw + 0.5, s.hd + 0.5, y + H + 0.1, y + H + 0.85, BROWN, {
    key: 'shingles',
    at: [s.x, s.z],
  });
  for (const [x, z] of s.tables)
    picnicTable(l, s.x + x, y - 0.02, s.z + z, Math.PI / 2);
}

/** The way down: slabs on the ground at both ends, between them even treads behind log risers let into the bank. */
function steps(l: Local, gy: (x: number, z: number) => number): void {
  const { x, half, kerb, top, foot, path, y: levels } = STEPS;
  const grey = (i: number): string => {
    const v = 172 - ((i * 5) % 4) * 6;
    return `rgb(${v},${v - 6},${v - 18})`;
  };
  const slabs = (z0: number, z1: number, n: number, w: number): void => {
    for (let i = 0; i < n; i++) {
      const [a, b] = [z0 + ((z1 - z0) * i) / n, z0 + ((z1 - z0) * (i + 1)) / n];
      const y = Math.max(
        ...[a, b].flatMap((z) => [gy(x - w, z), gy(x, z), gy(x + w, z)]),
      );
      l.box(
        'concrete',
        [x - w, y - 0.5, a + 0.02],
        [x + w, y + 0.03, b - 0.02],
        grey(i),
      );
    }
  };
  slabs(kerb, top, 2, half);
  slabs(foot, path, 4, half + 0.25);
  const [y0, y1] = levels.map((v) => v - l.baseY);
  const n = Math.round((y0 - y1) / 0.175);
  const run = (foot - top) / n;
  for (let i = 0; i < n; i++) {
    const y = y0 + ((y1 - y0) * (i + 0.35)) / n;
    const z = top + (i + 1) * run;
    l.box(
      'concrete',
      [x - half, y - 0.4, z - run],
      [x + half, y, z - 0.03],
      grey(i),
    );
    strut(
      l,
      [x - half - 0.08, y - 0.06, z - 0.03],
      [x + half + 0.08, y - 0.06, z - 0.03],
      0.13,
      'timberPost',
      BROWN,
    );
  }
}

/** A brown board between two posts under a little red gabled roof, facing the road. Generic: no lettering. */
function noticeBoard(l: Local, p: V2, y: number, dir: V2, side: number): void {
  const yaw = -Math.atan2(dir[1], dir[0]);
  const at = turn(p[0], p[1], yaw);
  for (const e of [-0.75, 0.75]) {
    const [x, z] = at(e, 0);
    post(l, x, z, y - 0.4, y + 2.15, 0.15, 'timberPost', RED_WOOD);
  }
  wallSeg(
    l,
    at(-0.68, 0),
    at(0.68, 0),
    y + 0.95,
    y + 1.95,
    0.07,
    'timber',
    '#7d4c30',
  );
  wallSeg(
    l,
    at(-0.5, -0.05 * side),
    at(0.5, -0.05 * side),
    y + 1.1,
    y + 1.8,
    0.02,
    'paint',
    '#cfc7b2',
  );
  const pt = (x: number, h: number, z: number): V3 => {
    const [a, b] = at(x, z);
    return [a, y + h, b];
  };
  for (const e of [-1, 1]) {
    const up = pt(0, 0, e);
    const n: V3 = [up[0] - p[0], 1.1, up[2] - p[1]];
    const pts = [
      pt(-1.05, 2.1, e * 0.55),
      pt(1.05, 2.1, e * 0.55),
      pt(1.05, 2.5, 0),
      pt(-1.05, 2.5, 0),
    ];
    const uv = (q: V3): V2 => [q[0] + q[2], q[1]];
    l.fan('sheet', pts, '#7e3830', n, uv);
    l.slab(pts, n, uv, { soffit: '#5b3a28', fascia: '#5b2a24' });
  }
}

function resample(pts: V2[], step: number): V2[] {
  const out: V2[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const n = Math.max(
      1,
      Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step),
    );
    for (let k = 0; k < n; k++)
      out.push([
        a[0] + ((b[0] - a[0]) * k) / n,
        a[1] + ((b[1] - a[1]) * k) / n,
      ]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}
