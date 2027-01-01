import { hash3 } from '../../../../../shared/rng';
import { FENCE_T, nearPolygon, type P } from '../ginovci/layout';
import { byPlace } from '../house-kit';
import {
  nearestRoad,
  STREET_HOUSES,
  HOUSE_PLANS,
  type Face,
} from './house-plans';
import { inHouse, sidesOf } from './houses';
import { beside, FENCES, inBed, onTurn, stageOf } from './layout';
import { halfOf, onFace } from '../../ajvatovci/farms/build';

/**
 * What lies between the street's houses: the concrete round them and out to their gates, the big trees, orchard rows and
 * shrubs, placed by eye from aerial photos (species, and the plants too small to see from above, are guessed).
 */

// ----- Paving -----

/** Concrete beside a house: its side, from, to (m from the middle, + = right as seen from outside), how far out. */
const YARDS: Record<number, [Face, number, number, number][]> = {
  281: [['L', -5, 4.6, 3.3]],
  236: [
    ['F', -8.4, 8.4, 3.2],
    ['L', -6.3, 6.3, 4.4],
  ],
  239: [['F', -4, 4, 4.2]],
  608: [['L', -3.8, 6.6, 2]],
  187: [['F', -5, 5, 3]],
  186: [
    ['F', -6.6, 5.2, 2.6],
    ['L', -9, 9, 2.4],
  ],
  188: [['F', -5, 5, 2]],
  189: [
    ['F', -3.6, 3.6, 3],
    ['L', -6, 6, 1.9],
  ],
  144: [['L', -5, 5, 2.4]],
  609: [['F', -4.9, 4.9, 3.4]],
  148: [['F', -6.4, 6, 2.4]],
  611: [['L', -5.4, 5.2, 2.2]],
  129: [['F', -5.4, 5.4, 2.6]],
  284: [['R', -1, 5.6, 6]],
  287: [['R', -4.2, 4.2, 2]],
  288: [['R', -6, 6, 3.2]],
  241: [['R', -6.2, 6.2, 2.4]],
  242: [['R', -5.6, 5.6, 2]],
  243: [['R', -5, 5, 3]],
  245: [['R', -7, 7, 2.4]],
  246: [['R', -5.4, 5.4, 1.4]],
  285: [['R', -5.4, 5.4, 3]],
  149: [['F', -4, 4, 2]],
  130: [['B', -6, 6, 1.6]],
  134: [['F', -4, 3, 2]],
  125: [['F', -4, 4, 3.4]],
  127: [['R', -4, 4, 2.4]],
};
/** Out from the gates: from, to (m along), from the fence back to here (m left of the middle line, - = right). */
const DRIVES: [number, number, number][] = [
  [307.2, 312.2, -12],
  [385, 389.2, -17],
  [393.4, 396.5, -10],
  [413, 416, -11],
  [433, 438, -17],
  [358.3, 360.7, 12],
  [521.3, 523.2, 15.5],
  [562.4, 566.2, 13],
  [611.4, 613.6, 10.6],
];

/** The path round a house's foot (m). */
const RIM = 0.85;

/** A rectangle out of a house's side, in the world. */
function besideHouse(
  { b }: (typeof HOUSE_PLANS)[number],
  face: Face,
  [from, to]: [number, number],
  out: number,
): P[] {
  const side = sidesOf(b)[face];
  const r = side.axis === 'z' ? side.sign : -side.sign;
  const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
  return (
    [
      [from, -0.3],
      [to, -0.3],
      [to, out],
      [from, out],
    ] as P[]
  ).map(([u, o]): P => {
    const [x, , z] = onFace(b, side, r * u, 0, o);
    return [b.x + x * c - z * s, b.z + x * s + z * c];
  });
}

const FACES: Face[] = ['F', 'B', 'L', 'R'];
/** Every piece of concrete, house by house, then the drives. */
export const PAVED: P[][][] = [
  ...HOUSE_PLANS.slice(0, STREET_HOUSES.length).map((p) => {
    const sides = sidesOf(p.b);
    return [
      ...FACES.map((f) => {
        const half = halfOf(p.b, sides[f]) + RIM;
        return besideHouse(p, f, [-half, half], RIM);
      }),
      ...(YARDS[p.h.row] ?? []).map(([f, a, b, out]) =>
        besideHouse(p, f, [a, b], out),
      ),
    ];
  }),
  ...DRIVES.map(([from, to, t]) => {
    const side = Math.sign(t);
    return [
      [
        beside(from, side * (FENCE_T + 0.1)),
        beside(to, side * (FENCE_T + 0.1)),
        beside(to, t),
        beside(from, t),
      ],
    ];
  }),
];
const near = byPlace(PAVED.flat(), (o) => {
  const [xs, zs] = [o.map((p) => p[0]), o.map((p) => p[1])];
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
});

/** Is (x, z) on that concrete, or within `m` of it? */
export const onPaved = (x: number, z: number, m: number): boolean =>
  near(x, z).some((o) => nearPolygon(o, x, z, m));

// ----- Plants -----

/** x, z, asset, scale. */
export type Plant = [number, number, string, number];

/** Crowns seen from above: m along, m left of the middle line, kind, scale. */
const CROWNS: [number, number, string, number][] = [
  // Left
  [234, 13, 'walnut_tree', 0.8],
  [240, 18, 'fruit_tree', 1.2],
  [246, 11, 'fruit_tree', 1],
  [243, 30, 'walnut_tree', 0.85],
  [327, 31, 'walnut_tree', 1],
  [322, 40, 'walnut_tree', 1.05],
  [293, 43, 'walnut_tree', 0.9],
  [333, 20, 'locust_tree', 0.6],
  [337, 14, 'fruit_tree', 1],
  [342, 36, 'fruit_tree', 1.2],
  [376, 26, 'locust_tree', 0.75],
  [377, 34, 'locust_tree', 0.7],
  [379, 42, 'walnut_tree', 0.9],
  [388.5, 10.5, 'walnut_tree', 0.95],
  [396, 41, 'walnut_tree', 1],
  [453, 19, 'locust_tree', 0.7],
  [454, 29, 'locust_tree', 0.75],
  [461, 13, 'fruit_tree', 1.2],
  [469, 45, 'walnut_tree', 1.1],
  [474, 33, 'walnut_tree', 0.8],
  [481, 11, 'walnut_tree', 1.1],
  [491, 13, 'walnut_tree', 0.8],
  [502, 9, 'fruit_tree', 1.15],
  [529, 24, 'fruit_tree', 1.2],
  [555, 15, 'fruit_tree', 1.25],
  [560, 21, 'walnut_tree', 0.75],
  [566, 26, 'fruit_tree', 1.1],
  [573, 31, 'locust_tree', 0.7],
  [594, 11, 'fruit_tree', 1.2],
  [597, 19, 'walnut_tree', 0.75],
  [603, 13, 'fruit_tree', 1],
  [666, 16, 'fruit_tree', 1.2],
  [689, 15, 'walnut_tree', 0.9],
  [694, 21, 'walnut_tree', 0.85],
  [701, 14, 'fruit_tree', 1.1],
  [771, 15, 'locust_tree', 0.8],
  [777, 26, 'walnut_tree', 0.9],
  [783, 18, 'locust_tree', 0.85],
  [786, 30, 'walnut_tree', 1],
  [794, 25, 'locust_tree', 0.8],
  [797, 14, 'fruit_tree', 1.2],
  // (box clipped into balls, before the grey house)
  [608.5, 6.7, 'pack_bush', 0.75],
  [610, 8.4, 'pack_bush', 0.7],
  [616.4, 6.5, 'pack_bush', 0.7],
  [618.4, 6.9, 'pack_bush', 0.75],
  // Right
  [375.7, -7, 'walnut_tree', 0.75],
  [404, -12, 'fruit_tree', 1.3],
  [406.5, -18.5, 'walnut_tree', 0.7],
  [402, -33, 'walnut_tree', 1.1],
  [425, -6.9, 'fruit_tree', 1],
  [436.5, -7.2, 'fruit_tree', 1.15],
  [443, -7.6, 'locust_tree', 0.6],
  [484, -14, 'walnut_tree', 0.9],
  [480, -28, 'fruit_tree', 1.2],
  [513, -13, 'walnut_tree', 0.95],
  [516, -22, 'locust_tree', 0.8],
  [524, -14, 'fruit_tree', 1.1],
  [560.5, -7.4, 'walnut_tree', 0.75],
  [573, -8, 'fruit_tree', 1.15],
  [594.5, -11, 'walnut_tree', 0.85],
  [602, -17, 'walnut_tree', 0.95],
  [610, -11, 'fruit_tree', 1.25],
  [638, -12, 'fruit_tree', 1.2],
  [645, -9, 'fruit_tree', 1],
  [738, -14, 'locust_tree', 0.8],
  [744, -9, 'walnut_tree', 0.8],
  [741, -25, 'walnut_tree', 0.95],
  [748, -31, 'locust_tree', 0.9],
  [757, -11, 'locust_tree', 0.75],
  [814, -9, 'fruit_tree', 1],
];

/** Wild growth over the back ends of fences that stop at no wall (x, z). */
const ENDS: P[] = [
  [-1264.9, 3619.8],
  [-1221.9, 3624],
  [-1193.9, 3465.5],
  [-1098.9, 3306.7],
  [-1129.8, 3283],
  [-1078.8, 3257.4],
  [-962.3, 3076.2],
  [-934.9, 3059.3],
  [-1278.9, 3777.7],
];

/** Sides of houses right at a lane: nothing grows before them. */
const NO_SHRUBS = new Set(['281R', '146R', '608L', '610L']);

const r = (i: number, k: number) => (hash3(i, k, 11, 2213) % 1000) / 1000;

/** Room for a trunk: off the road, walls, fences, beds and concrete. */
function clear(x: number, z: number, m: number): boolean {
  const o = stageOf(x, z);
  if (o && Math.abs(o.t) < FENCE_T + m) return false;
  return (
    !(o && inBed(o.s, o.t, 0.8)) &&
    !onTurn(x, z, 0.5) &&
    !inHouse(x, z, m + 0.9) &&
    !onPaved(x, z, 0.4)
  );
}

export const PLANTS: Plant[] = (() => {
  const out: Plant[] = CROWNS.map(([s, t, kind, k]) => [
    ...beside(s, t),
    kind,
    k,
  ]);
  for (const [x, z] of ENDS.filter(([x, z]) => !inHouse(x, z, 1.4)))
    for (const [dx, dz, kind, k] of [
      [0, 0, 'thicket_shrub', 1],
      [-0.9, -0.7, 'pack_bush', 1.2],
      [0.8, -0.8, 'pack_bush', 1],
    ] as [number, number, string, number][])
      out.push([x + dx, z + dz, kind, k]);
  // The young orchard left of the crossroads: rows across the street's direction.
  for (let i = 0, s = 285.5; s < 322; s += 4.4)
    for (let t = 9.5; t < 22; t += 4.2, i++) {
      // (a car stands by the fence)
      if (Math.hypot(s - 292, t - 9.5) < 4) continue;
      out.push([
        ...beside(s + r(i, 1) - 0.5, t + r(i, 2) - 0.5),
        r(i, 3) < 0.75 ? 'fruit_tree' : 'hazelnut_tree',
        0.72 + 0.3 * r(i, 4),
      ]);
    }
  // Shrubs and roses at the walls, and along the fences inside.
  HOUSE_PLANS.slice(0, STREET_HOUSES.length).forEach((p, h) => {
    const sides = sidesOf(p.b);
    FACES.forEach((f, j) => {
      if (NO_SHRUBS.has(`${p.h.row}${f}`)) return;
      const half = halfOf(p.b, sides[f]);
      for (let u = -half, i = 0; u < half; i++) {
        const k = h * 97 + j * 31 + i;
        u += 1.6 + 5 * r(k, 5);
        const [[x, z]] = besideHouse(p, f, [u, u], RIM + 0.6).slice(2);
        const small = r(k, 6) < 0.6;
        if (u < half && clear(x, z, 0.1))
          out.push([
            x,
            z,
            small ? 'flower_weeds' : 'pack_bush',
            small ? 0.7 + 0.4 * r(k, 7) : 0.55 + 0.5 * r(k, 7),
          ]);
      }
    });
  });
  for (const f of FENCES) {
    if (f.gate || f.kind === 'iron' || f.from > 730 || f.to < 231) continue;
    for (let s = f.from + 0.8, i = 0; s < f.to - 0.5; i++) {
      const k = Math.round(f.from) * 7 + i + f.side * 3;
      const [x, z] = beside(s, f.side * (FENCE_T + 0.5 + 0.5 * r(k, 8)));
      const gate = f.gates?.some((g) => Math.abs(g + 1 - s) < 2);
      if (!gate && r(k, 9) < 0.55 && !onPaved(x, z, 0.3))
        out.push([
          x,
          z,
          r(k, 10) < 0.5
            ? 'green_weeds'
            : r(k, 10) < 0.8
              ? 'flower_weeds'
              : 'pack_bush',
          0.6 + 0.5 * r(k, 11),
        ]);
      // (and weeds in the verge at its foot)
      const [vx, vz] = beside(s + 0.6, f.side * (FENCE_T - 0.3));
      if (!gate && r(k, 13) < 0.45 && !onPaved(vx, vz, 0.3))
        out.push([
          vx,
          vz,
          r(k, 14) < 0.6 ? 'green_weeds' : 'dry_weeds',
          0.45 + 0.35 * r(k, 15),
        ]);
      s += 0.9 + 2.2 * r(k, 12);
    }
  }
  return out.filter(
    ([x, z, kind], i) =>
      nearestRoad(x, z).d > 4 &&
      !inHouse(x, z, 0) &&
      !onPaved(x, z, 0) &&
      (i >= CROWNS.length || clear(x, z, kind.endsWith('_tree') ? 0.8 : 0.1)),
  );
})();

/** Soft fruit in rows away from the street, right before the crossroads: one plant every so often. */
export const FRUIT_ROWS: P[] = (() => {
  const out: P[] = [];
  for (let s = 242; s < 259.5; s += 2.3)
    for (let t = 7; t < 30; t += 1.05) out.push(beside(s, -t));
  return out;
})();
