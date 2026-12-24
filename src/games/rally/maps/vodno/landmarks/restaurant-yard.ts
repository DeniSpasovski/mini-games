import type { StaticCollider } from '../../../physics/types';
import {
  boxCollider,
  cylinderCollider,
  type Local,
  type V2,
  type V3,
} from './common';
import { longCracks } from './cracks';
import { cafeTable, flowers, globeLamp, parasol } from './park';
import { inPolygon, RESTAURANT } from './sites';

/**
 * What stands on the restaurant's plaza, in its site's frame (restaurant.ts), from ground views: red parasols over the
 * tables by the entrance, a row of small yellow and red flower boxes, three flagpoles before the hall, a kerbed bed with
 * cypresses and shrubs between the plaza and the road past it, globe lamps, paler patches and long cracks in the asphalt.
 */
const RED = '#a8272c';
const TABLES: V2[] = [
  [-23.6, 19.2],
  [-19.8, 19.4],
  [-16, 19.2],
  [-14.2, 22.6],
  [-18, 22.8],
  [-21.8, 22.6],
];
/** The flower boxes, from the tables to the hall's corner. */
const BOXES: V2[] = Array.from({ length: 8 }, (_, i) => [
  -10.4 + i * 3.1,
  24.6 - i * 0.12,
]);
const FLAGS: [number, number, string, string][] = [
  [14.6, 24.2, '#3f7f4a', '#e6e8e2'],
  [19.4, 24.4, '#b3262b', '#e2b53a'],
  [24.2, 24.6, '#2c55a0', '#2c55a0'],
];
/** The long bed: its two ends (x) and its sides (z), rounded at the east end. */
const BED: V2[] = [
  [-27.6, 33.4],
  [4.6, 33.2],
  [6.2, 33.7],
  [6.7, 34.5],
  [6.2, 35.3],
  [4.6, 35.7],
  [-27.6, 35.9],
];
const LAMPS: V2[] = [
  [4.9, 34.5],
  [-12, 34.6],
  [-28.6, 27],
];

/** The bed's planting (asset, x, z, scale). */
export const YARD_PLANTS: [string, number, number, number][] = [
  ['cypress_tree', -24.6, 34.7, 0.5],
  ['cypress_tree', -21, 34.6, 0.55],
  ['cypress_tree', -17.4, 34.7, 0.5],
  ['cypress_tree', -14.4, 34.6, 0.45],
  ['bush', -9.4, 34.6, 0.7],
  ['bush', -6, 34.5, 0.6],
  ['locust_tree', -2.2, 34.5, 0.5],
  ['bush', 1.6, 34.5, 0.7],
];

export function yardColliders(
  ground: (x: number, z: number) => number,
): StaticCollider[] {
  const y = (x: number, z: number): number => ground(x, z) - 0.3;
  return [
    ...BOXES.map(([x, z]) =>
      boxCollider(
        RESTAURANT,
        [x - 0.5, x + 0.5, z - 0.3, z + 0.3],
        y(x, z),
        0.8,
      ),
    ),
    ...TABLES.map(([x, z]) =>
      cylinderCollider(RESTAURANT, x, z, y(x, z), 0.7, 1.4),
    ),
    ...[...LAMPS, ...FLAGS].map(([x, z]) =>
      cylinderCollider(RESTAURANT, x, z, y(x, z), 0.09, 4.5),
    ),
  ];
}

export function buildYard(
  l: Local,
  /** The plaza's top at a point (local). */
  top: (x: number, z: number) => number,
  /** Whether a point lies on the plaza's asphalt. */
  onPlaza: (x: number, z: number) => boolean,
): void {
  const up: V3 = [0, 1, 0];
  const flat = (p: V3): V2 => [p[0], p[2]];
  TABLES.forEach(([x, z], i) => {
    const y = top(x, z) + 0.01;
    cafeTable(l, x, y, z, i * 0.7);
    parasol(l, x, y, z, RED, 1.7);
  });
  BOXES.forEach(([x, z], i) => {
    const y = top(x, z);
    l.box(
      'paint',
      [x - 0.5, y, z - 0.28],
      [x + 0.5, y + 0.42, z + 0.28],
      i % 2 ? '#87392f' : '#b08f3e',
    );
    flowers(l, x, y + 0.42, z, 0.42, i, ['#a8432f', '#b98a3a', '#9c3a44']);
  });
  for (const [i, [x, z, a, b]] of FLAGS.entries()) {
    const y = top(x, z);
    l.box(
      'metal',
      [x - 0.045, y - 0.2, z - 0.045],
      [x + 0.045, y + 7, z + 0.045],
      '#d6d8d8',
    );
    // (no wind: the cloth hangs in folds down the pole)
    for (let k = 0; k < 4; k++) {
      const w = 0.09;
      const d = k % 2 ? 0.07 : -0.05;
      const c = k < 2 || i === 2 ? a : b;
      const pts: V3[] = [
        [x + 0.05 + k * w, y + 6.8 - k * 0.24, z],
        [x + 0.05 + (k + 1) * w, y + 6.8 - (k + 1) * 0.24, z + d],
        [x + 0.05 + (k + 1) * w * 0.8, y + 5.15 - k * 0.12, z + d],
        [x + 0.05 + k * w * 0.8, y + 5.2 - k * 0.12, z],
      ];
      for (const s of [1, -1])
        l.fan('paint', pts, c, [0, 0, s], (p) => [p[0], p[1]]);
    }
  }
  for (const [x, z] of LAMPS) globeLamp(l, x, top(x, z), z, 4.2);
  bed(l, top);
  // Repairs in the asphalt: pale worn rectangles.
  for (const [x, z, w, d] of [
    [3, 29.6, 5.4, 1.9],
    [12.6, 28.4, 3.2, 1.5],
    [20, 30.6, 6.4, 2.6],
    [27.6, 27.2, 4.2, 1.8],
    [31, 32.8, 3.4, 2.4],
    [-9, 28.8, 4.4, 2],
    [-22, 28.4, 3, 1.6],
  ]) {
    const n = Math.ceil(w / 1.2);
    for (let k = 0; k < n; k++) {
      const [a, b] = [x + (w * k) / n, x + (w * (k + 1)) / n];
      for (const [z0, z1] of [
        [z, z + d / 2],
        [z + d / 2, z + d],
      ])
        l.fan(
          'marking',
          (
            [
              [a, z0],
              [b, z0],
              [b, z1],
              [a, z1],
            ] as V2[]
          ).map(([px, pz]): V3 => [px, top(px, pz) + 0.012, pz]),
          (k * 7 + Math.round(x)) % 3 ? '#857d71' : '#8c8478',
          up,
          flat,
        );
    }
  }
  const inBed = (x: number, z: number): boolean => inPolygon(BED, x, z);
  longCracks(
    l,
    [-30, 36, 18, 41],
    (x, z) => onPlaza(x, z) && !inBed(x, z),
    (x, z) => top(x, z) + 0.022,
    32,
    3974,
  );
}

/** The kerbed bed: a low concrete rim round bark and grass. */
function bed(l: Local, top: (x: number, z: number) => number): void {
  const up: V3 = [0, 1, 0];
  for (let i = 0; i < BED.length; i++) {
    const [a, b] = [BED[i], BED[(i + 1) % BED.length]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(len / 1.2));
    const [dx, dz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    for (let k = 0; k < n; k++) {
      const p = (t: number, o: number, h: number): V3 => {
        const [x, z] = [
          a[0] + (b[0] - a[0]) * t - dz * o,
          a[1] + (b[1] - a[1]) * t + dx * o,
        ];
        return [x, top(x, z) + h, z];
      };
      const [t0, t1] = [k / n, (k + 1) / n];
      const v = 176 + (((k * 23 + i * 7) % 9) - 4) * 4;
      const color = `rgb(${v},${v - 5},${v - 15})`;
      l.fan(
        'concrete',
        [p(t0, 0, 0.16), p(t1, 0, 0.16), p(t1, 0.18, 0.16), p(t0, 0.18, 0.16)],
        color,
        up,
        (q) => [q[0], q[2]],
      );
      for (const [o, s] of [
        [0, 1],
        [0.18, -1],
      ])
        l.fan(
          'concrete',
          [p(t0, o, -0.2), p(t1, o, -0.2), p(t1, o, 0.16), p(t0, o, 0.16)],
          color,
          [dz * s, 0, -dx * s],
          (q) => [q[0] + q[2], q[1]],
        );
    }
  }
  // Its grass, in strips across that follow the ground and the rim's inner side.
  const [north, south] = [BED.slice(0, 4), [...BED.slice(3)].reverse()];
  const side = (line: V2[], x: number): number => {
    const i = Math.max(
      1,
      line.findIndex((p) => p[0] >= x),
    );
    const [a, b] = [line[i - 1], line[i]];
    return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  };
  const xs = [
    ...Array.from({ length: 32 }, (_, i) => BED[0][0] + i),
    ...north.slice(1).map((p) => p[0]),
  ];
  for (let i = 0; i + 1 < xs.length; i++) {
    const [a, b] = [xs[i], xs[i + 1]];
    l.fan(
      'lawn',
      (
        [
          [a, side(north, a)],
          [b, side(north, b)],
          [b, side(south, b)],
          [a, side(south, a)],
        ] as V2[]
      ).map(([px, pz]): V3 => [px, top(px, pz) + 0.12, pz]),
      '#a9b184',
      up,
      (q) => [q[0], q[2]],
    );
  }
}
