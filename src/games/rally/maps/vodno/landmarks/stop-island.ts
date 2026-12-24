import { CylinderGeometry, Matrix4, ShapeUtils, Vector2 } from 'three';
import type { StaticCollider } from '../../../physics/types';
import { SLAB } from './car-parks';
import {
  boxCollider,
  cylinderCollider,
  placeAt,
  turnedBoxCollider,
  type Local,
  type V2,
  type V3,
} from './common';
import {
  bench,
  gazebo,
  lampPost,
  logRail,
  parkingSign,
  post,
  strut,
  wallSeg,
} from './park';
import { hipped } from './park-houses';
import {
  inPolygon,
  SREDNO_BANDS,
  SREDNO_LOT,
  toLocal,
  toWorld,
  type Area,
  type Site,
} from './sites';

/**
 * The bus stop at the east end of the lower Sredno lot, from ground views: a five-bay shelter under a curved smoked roof at
 * the lot's kerb, and beside it a kerbed grass triangle between the lot and the stage road with a small white kiosk (its
 * porch under a green awning), a six-sided log pavilion round a built-in table, a log fence, a planter and young trees.
 * On the asphalt before them the painted bus stands. All in the lots' own frame (sites.ts `SREDNO_LOT`): x along the lot
 * away from the road, z across it (-z = into the lower lot); no lettering on the signs.
 */
/** The baked boxes these replace (data.json building ids): the shelter's roof, the kiosk, the pavilion. */
export const STOP_IDS: ReadonlySet<number> = new Set([3922, 3928, 3931]);

/** The lower lot's kerb along the strip of land behind the shelter. */
/** The round wooden pole behind the kiosk. */
const POLE = new CylinderGeometry(0.09, 0.13, 7.6, 10);
const EDGE = SREDNO_BANDS.low[1];
/** The grass triangle's kerb line. */
const ISLAND: V2[] = [
  [1.3, EDGE + 0.5],
  [1.3, -35.9],
  [0.6, -37.2],
  [-3.4, -38.2],
  [-7.2, -38.8],
  [-10.2, -37.8],
  [-13.6, -34.9],
  [-16.6, EDGE - 0.1],
  [-16.9, EDGE + 0.5],
];
/** Its top over the lot's levelled ground (m): a little over the lot's own kerb, which runs on under it. */
const TOP = SLAB + 0.17;

const SHELTER = { x: 5.4, z: EDGE + 0.95, hw: 4.15, hd: 0.95 };
/** The kiosk: its closed part and the porch before it (z), its walls (x). */
const KIOSK = { x0: -3.9, x1: 0.2, back: -32.4, wall: -34.7, porch: -36.5 };
const PAVILION = { x: -9, z: -33.7, r: 1.75 };

export const STOP_AREAS: Area[] = [
  { site: SREDNO_LOT, poly: ISLAND },
  {
    site: SREDNO_LOT,
    rect: [
      SHELTER.x - SHELTER.hw - 0.5,
      SHELTER.x + SHELTER.hw + 0.5,
      SHELTER.z - 1.2,
      SHELTER.z + 1.6,
    ],
  },
];

/** The log fences: from the porch round the triangle to the way in, on to its tip, and along the upper lot's edge. */
const FENCES: V2[][] = [
  [
    [-0.1, -36.9],
    [-3.4, -37.8],
    [-7.1, -38.4],
    [-9.9, -37.4],
    [-11.2, -36.3],
  ],
  [
    [-13, -34.8],
    [-15.9, -32],
  ],
  [
    [-3.5, SREDNO_BANDS.top[0] - 1.1],
    [-17, SREDNO_BANDS.top[0] - 1.1],
  ],
];

/** Conifers behind the shelter and the kiosk, young trees by the fence (asset, x, z, scale). */
export const STOP_PLANTS = (
  [
    ['tall_black_pine', 3.4, -26.6, 0.95],
    ['black_pine', -4.6, -28.8, 1.25],
    ['tall_black_pine', -9.4, -28.4, 1],
    ['hedge_cypress', 8.6, -26.4, 1.5],
    ['locust_tree', 11.6, -28, 0.9],
    ['locust_tree', -5.6, -36.6, 0.5],
    ['locust_tree', -8.6, -36.9, 0.45],
    ['bush', 1.9, -29.6, 0.7],
    ['scrub_bush', 9.9, -29.2, 0.8],
  ] as [string, number, number, number][]
).map(([asset, x, z, scale]) => ({ asset, site: SREDNO_LOT, x, z, scale }));

const onIsland = (x: number, z: number): boolean => {
  if (x < 480 || x > 522 || z < -345 || z > -315) return false;
  return inPolygon(ISLAND, ...toLocal(SREDNO_LOT, x, z));
};
export const stopSurface = (x: number, z: number): 'grass' | undefined =>
  onIsland(x, z) ? 'grass' : undefined;
/** The triangle's top as the ground the car feels. */
export const stopGround = (
  ground: (x: number, z: number) => number,
): ((x: number, z: number) => number) => {
  return (x, z) => (onIsland(x, z) ? ground(x, z) + TOP : NaN);
};

export function stopColliders(
  ground: (x: number, z: number) => number,
): StaticCollider[] {
  const y = (x: number, z: number): number =>
    ground(...toWorld(SREDNO_LOT, x, z)) - 0.4;
  const { x, z, hw, hd } = SHELTER;
  const box = (r: [number, number, number, number], h: number) =>
    boxCollider(SREDNO_LOT, r, y((r[0] + r[1]) / 2, (r[2] + r[3]) / 2), h);
  return [
    box([x - hw, x + hw, z + hd - 0.12, z + hd], 3),
    box([x - hw, x - hw + 0.1, z - 0.2, z + hd], 3),
    box([x + hw - 0.1, x + hw, z - 0.2, z + hd], 3),
    box([KIOSK.x0, KIOSK.x1, KIOSK.porch, KIOSK.back], 3.4),
    cylinderCollider(
      SREDNO_LOT,
      PAVILION.x,
      PAVILION.z,
      y(PAVILION.x, PAVILION.z),
      PAVILION.r * 1.1,
      3,
    ),
    ...FENCES.flatMap((run) =>
      run.slice(1).map((b, i) => {
        const a = run[i];
        return turnedBoxCollider(
          SREDNO_LOT,
          (a[0] + b[0]) / 2,
          (a[1] + b[1]) / 2,
          Math.atan2(b[1] - a[1], b[0] - a[0]),
          Math.hypot(b[0] - a[0], b[1] - a[1]) / 2,
          0.1,
          Math.min(y(...a), y(...b)),
          1.6,
        );
      }),
    ),
  ];
}

/** The dashed line past the bus stands' ends and round the triangle to the road. */
const DASHES: V2[] = [
  [10.1, -43.9],
  [1, -43.9],
  [-4.6, -42.9],
  [-10.4, -40.9],
];

const STEEL = '#6b7276';
const SMOKED = '#3b3634';
const LOG = '#7a4327';
const SHINGLE = '#6f8a63';
const SHEET = '#dfe2e0';
const UP: V3 = [0, 1, 0];

export function buildStopIsland(
  at: (site: Site, tile: string) => Local,
  ground: (x: number, z: number) => number,
): void {
  const l = at(SREDNO_LOT, 'sredno-stop');
  const gy = (x: number, z: number): number =>
    ground(...toWorld(SREDNO_LOT, x, z)) - l.baseY;
  const top = (x: number, z: number): number => gy(x, z) + TOP;
  lawn(l, top);
  shelter(l, gy);
  kiosk(l, top);
  pavilion(l, top);
  stands(l, gy);
  for (const [i, run] of FENCES.entries())
    logRail(l, run, i < 2 ? top : gy, 1.05, true);
  // Slatted benches along the lot's kerb, their backs to the trees.
  for (const x of [13.2, 17.4, 24])
    bench(l, x, gy(x, EDGE + 1) + 0.02, EDGE + 1, Math.PI);
  // By the fence's corner: a lamp, the parking sign, a timber planter; a wooden pole behind the porch.
  lampPost(l, -7.3, top(-7.3, -37.7), -37.7, Math.PI, 5.6, 0.9);
  parkingSign(l, -9.2, top(-9.2, -37.2), -37.2, Math.PI + 0.5);
  {
    const [x, z] = [-10.4, -35.9];
    const m = placeAt(x, top(x, z), z, 0.8);
    l.box('timber', [-0.55, 0, -0.32], [0.55, 0.52, 0.32], '#6b4630', m);
    l.box('leaf', [-0.48, 0.5, -0.25], [0.48, 0.58, 0.25], '#4b3a2b', m);
  }
  const poleY = top(-4.6, -35.3);
  l.add(
    'bark',
    POLE,
    '#7a6a5a',
    new Matrix4().makeTranslation(-4.6, poleY + 3.4, -35.3),
  );
}

/** The kerbed grass triangle, laid on the lot (1 m faces: it follows the ground under it). */
function lawn(l: Local, top: (x: number, z: number) => number): void {
  const at = (p: Vector2, dy = 0): V3 => [p.x, top(p.x, p.y) + dy, p.y];
  const ring = ISLAND.map(([x, z]) => new Vector2(x, z));
  if (ShapeUtils.isClockWise(ring)) ring.reverse();
  const tri = (a: Vector2, b: Vector2, c: Vector2): void => {
    if (Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) > 1.6) {
      const [ab, bc, ca] = [
        a.clone().lerp(b, 0.5),
        b.clone().lerp(c, 0.5),
        c.clone().lerp(a, 0.5),
      ];
      tri(a, ab, ca);
      tri(ab, b, bc);
      tri(ca, bc, c);
      tri(ab, bc, ca);
      return;
    }
    // (worn where people walk, between the kiosk and the pavilion)
    const m = a
      .clone()
      .add(b)
      .add(c)
      .multiplyScalar(1 / 3);
    const worn =
      Math.hypot(m.x + 6, m.y + 34.4) < 2.2 ||
      Math.hypot(m.x + 11.6, m.y + 35) < 1.3;
    l.fan(
      'lawn',
      [at(a), at(b), at(c)],
      worn ? '#c9b48c' : '#b9c795',
      UP,
      (p) => [p[0], p[2]],
    );
  };
  for (const [i, j, k] of ShapeUtils.triangulateShape(ring, []))
    tri(ring[i], ring[j], ring[k]);
  // The kerb: old concrete stones, 0.2 m wide, a little proud of the grass.
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    if (a.y > EDGE && b.y > EDGE) continue;
    const len = a.distanceTo(b);
    const n = Math.max(1, Math.round(len));
    const yaw = -Math.atan2(b.y - a.y, b.x - a.x);
    for (let k = 0; k < n; k++) {
      const p = a.clone().lerp(b, k / n);
      const q = a.clone().lerp(b, (k + 1) / n);
      const c = p.clone().lerp(q, 0.5);
      const v = 170 + (((k * 31 + i * 17) % 13) - 6) * 3;
      const y = top(c.x, c.y);
      l.box(
        'concrete',
        [-len / n / 2 + 0.01, -0.4, -0.1],
        [len / n / 2 - 0.01, 0.03, 0.1],
        `rgb(${v},${v - 5},${v - 14})`,
        placeAt(c.x, y, c.y, yaw),
      );
    }
  }
}

/** The shelter: grey posts, glass back and ends, a dark bench, a curved smoked roof with a white rib at every bay. */
function shelter(l: Local, gy: (x: number, z: number) => number): void {
  const { x: cx, z: cz, hw, hd } = SHELTER;
  const y =
    Math.max(gy(cx - hw, cz), gy(cx + hw, cz), gy(cx, cz + hd)) + SLAB - 0.02;
  const [z0, z1] = [cz - hd, cz + hd];
  const H = 2.35;
  l.box(
    'concrete',
    [cx - hw - 0.1, y - 0.8, z0 + 0.1],
    [cx + hw + 0.1, y, z1 + 0.15],
    '#b4aea2',
  );
  const bay = (k: number): number => cx - hw + (2 * hw * k) / 5;
  for (let k = 0; k <= 5; k++) {
    post(l, bay(k), z1 - 0.05, y, y + H, 0.08, 'metal', STEEL);
    if (k % 5 === 0 || k === 2)
      post(l, bay(k), z0 + 0.06, y - 0.2, y + H, 0.09, 'metal', STEEL);
  }
  for (let k = 0; k < 5; k++)
    l.box(
      'railGlass',
      [bay(k) + 0.06, y + 0.22, z1 - 0.06],
      [bay(k + 1) - 0.06, y + 2.05, z1 - 0.045],
      '#5a6664',
    );
  for (const x of [cx - hw, cx + hw])
    l.box(
      'railGlass',
      [x - 0.008, y + 0.22, z0 + 0.5],
      [x + 0.008, y + 2.05, z1 - 0.12],
      '#5a6664',
    );
  for (const z of [z0 + 0.06, z1 - 0.05])
    l.box(
      'metal',
      [cx - hw - 0.05, y + H - 0.09, z - 0.04],
      [cx + hw + 0.05, y + H, z + 0.04],
      STEEL,
    );
  // The roof: a shallow barrel across the shelter.
  const N = 7;
  const arch = (t: number): [number, number] => {
    const a = (0.92 - 1.84 * t) * (Math.PI / 2);
    return [
      cz - Math.sin(a) * (hd + 0.14),
      y + H - 0.02 + (Math.cos(a) - Math.cos(0.92 * (Math.PI / 2))) * 0.5,
    ];
  };
  const [x0, x1] = [cx - hw - 0.12, cx + hw + 0.12];
  for (let i = 0; i < N; i++) {
    const [za, ya] = arch(i / N);
    const [zb, yb] = arch((i + 1) / N);
    const n: V3 = [0, zb - za, ya - yb];
    const sheet: V3[] = [
      [x0, ya, za],
      [x1, ya, za],
      [x1, yb, zb],
      [x0, yb, zb],
    ];
    l.fan('panel', sheet, SMOKED, n, (p) => [p[0], p[2]]);
    l.fan(
      'panel',
      sheet.map((p): V3 => [p[0], p[1] - 0.02, p[2]]),
      '#5c5450',
      [-n[0], -n[1], -n[2]],
      (p) => [p[0], p[2]],
    );
    for (let k = 0; k <= 5; k++) {
      const x = Math.min(x1 - 0.03, Math.max(x0 + 0.03, bay(k)));
      strut(
        l,
        [x, ya + 0.012, za],
        [x, yb + 0.012, zb],
        0.05,
        'paint',
        '#d9dcda',
      );
    }
  }
  // The bench, in the two middle bays.
  const [b0, b1] = [bay(1) + 0.3, bay(3) + 0.4];
  l.box(
    'paint',
    [b0, y + 0.43, z1 - 0.62],
    [b1, y + 0.48, z1 - 0.2],
    '#2c2f33',
  );
  l.box(
    'paint',
    [b0, y + 0.56, z1 - 0.19],
    [b1, y + 0.92, z1 - 0.15],
    '#2c2f33',
  );
  for (const x of [b0 + 0.2, (b0 + b1) / 2, b1 - 0.2])
    l.box(
      'metal',
      [x - 0.03, y, z1 - 0.5],
      [x + 0.03, y + 0.9, z1 - 0.19],
      STEEL,
    );
  // The timetable's frame at the end nearest the kiosk.
  l.box(
    'paint',
    [bay(0) + 0.2, y + 1.1, z1 - 0.09],
    [bay(0) + 0.85, y + 1.9, z1 - 0.07],
    '#e4e5df',
  );
}

/** The kiosk: upright white sheeting, a shuttered window to the lot, a porch behind log rails, a green shingle roof. */
function kiosk(l: Local, top: (x: number, z: number) => number): void {
  const { x0, x1, back, wall, porch } = KIOSK;
  const y = Math.max(top(x0, back), top(x1, porch), top(x1, back)) + 0.06;
  const H = 2.35;
  l.box(
    'concrete',
    [x0 - 0.1, y - 0.7, porch - 0.1],
    [x1 + 0.1, y, back + 0.1],
    '#b7b1a4',
  );
  l.box('sheet', [x0, y, wall], [x1, y + H, back], SHEET);
  for (const x of [x0, x1])
    for (const z of [wall, back])
      post(l, x, z, y, y + H, 0.09, 'paint', '#8d4a32');
  // The window on the side to the shelter: dark glass and a shutter pushed aside, a shelf under it.
  const w = x1 + 0.012;
  l.box('paint', [w, y + 0.95, -34.3], [w + 0.03, y + 1.85, -33.75], '#8d4a32');
  l.box(
    'glass',
    [w + 0.02, y + 1, -34.25],
    [w + 0.04, y + 1.8, -33.8],
    '#39444a',
  );
  l.box('sheet', [w, y + 0.95, -33.7], [w + 0.05, y + 1.85, -33.05], '#c9cdcb');
  l.box('timber', [w, y + 0.78, -34.35], [w + 0.28, y + 0.82, -33.1], LOG);
  // The door and a small window from the porch.
  l.box(
    'paint',
    [-1.2, y, wall - 0.04],
    [-0.35, y + 2, wall - 0.01],
    '#6d7470',
  );
  l.box(
    'glass',
    [-3.1, y + 1, wall - 0.03],
    [-1.9, y + 1.8, wall - 0.01],
    '#39444a',
  );
  // The porch: log posts, two rails with a gap to walk in, a green awning hung from the eave.
  for (const x of [x0, x1 - 0.05])
    post(l, x, porch, y - 0.3, y + H, 0.16, 'timberPost', LOG);
  for (const h of [0.5, 0.95]) {
    wallSeg(
      l,
      [x0, porch],
      [-1.3, porch],
      y + h,
      y + h + 0.09,
      0.08,
      'timber',
      LOG,
    );
    wallSeg(
      l,
      [x0, porch],
      [x0, wall],
      y + h,
      y + h + 0.09,
      0.08,
      'timber',
      LOG,
    );
    wallSeg(
      l,
      [x1, porch],
      [x1, wall],
      y + h,
      y + h + 0.09,
      0.08,
      'timber',
      LOG,
    );
  }
  post(l, -1.3, porch, y - 0.3, y + 1.1, 0.14, 'timberPost', LOG);
  l.box('timber', [-3.2, y + 0.7, -36.1], [-2.2, y + 0.75, -35.3], LOG);
  l.box('timberPost', [-2.76, y, -35.76], [-2.64, y + 0.7, -35.64], LOG);
  const AWNING = '#2f5a41';
  l.box(
    'paint',
    [x0 - 0.1, y + 1.8, porch - 0.12],
    [x1 + 0.1, y + H, porch - 0.1],
    AWNING,
  );
  for (const x of [x0 - 0.1, x1 + 0.08])
    l.box('paint', [x, y + 1.8, porch - 0.1], [x + 0.02, y + H, wall], AWNING);
  const [cx, cz] = [(x0 + x1) / 2, (porch + back) / 2];
  hipped(
    l,
    (x1 - x0) / 2 + 0.4,
    (back - porch) / 2 + 0.4,
    y + H,
    y + H + 1.15,
    SHINGLE,
    { key: 'shingles', at: [cx, cz] },
  );
  // Flowers along the wall to the lot, between sawn logs.
  l.box(
    'bark',
    [x1 + 0.45, y - 0.12, -34.6],
    [x1 + 0.62, y + 0.1, -32.7],
    '#7c6047',
  );
  for (let i = 0; i < 5; i++) {
    const z = -34.4 + i * 0.4;
    const s = 0.12 + ((i * 7) % 3) * 0.03;
    l.box(
      'leaf',
      [x1 + 0.2, y - 0.08, z - s],
      [x1 + 0.2 + s * 1.6, y + s * 2, z + s],
      i % 2 ? '#5d7f3c' : '#6f8f45',
    );
  }
}

/** The six-sided log pavilion on a slab edged with rough pale stones, a round table and benches built into it. */
function pavilion(l: Local, top: (x: number, z: number) => number): void {
  const { x, z, r } = PAVILION;
  const y = top(x, z) + 0.1;
  const slab: V3[] = [];
  const R = r / Math.cos(Math.PI / 6) + 0.55;
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2;
    const [px, pz] = [x + Math.cos(a) * R, z + Math.sin(a) * R];
    slab.push([x + Math.cos(a) * (R - 0.05), y, z + Math.sin(a) * (R - 0.05)]);
    const v = 196 + (((k * 29) % 11) - 5) * 5;
    const s = 0.3 + ((k * 13) % 5) * 0.02;
    l.box(
      'limestone',
      [-s, -0.35, -0.14],
      [s, 0.03 + ((k * 7) % 4) * 0.015, 0.14],
      `rgb(${v},${v - 6},${v - 20})`,
      placeAt(px, y, pz, Math.PI / 2 - a + (((k * 11) % 5) - 2) * 0.04),
    );
  }
  l.fan('concrete', slab, '#b3a68f', UP, (p) => [p[0], p[2]]);
  // (its side, behind the gaps between the stones)
  slab.forEach((p, k) => {
    const q = slab[(k + 1) % slab.length];
    l.fan(
      'concrete',
      [p, q, [q[0], y - 0.45, q[2]], [p[0], y - 0.45, p[2]]],
      '#8f8574',
      [p[0] + q[0] - 2 * x, 0, p[2] + q[2] - 2 * z],
      (v) => [v[0] + v[2], v[1]],
    );
  });
  gazebo(l, x, y - 0.02, z, 0, {
    apothem: r,
    roof: SHINGLE,
    roofKey: 'shingles',
    posts: 6,
    open: [1],
    rail: true,
    tables: 0,
  });
  // The table on one stout foot, a ring of benches round it but for the way in.
  const disc = (h: number, rad: number): V3[] =>
    Array.from({ length: 12 }, (_, k): V3 => {
      const a = (k / 12) * Math.PI * 2;
      return [x + Math.cos(a) * rad, y + h, z + Math.sin(a) * rad];
    });
  l.fan('timber', disc(0.78, 0.82), '#8a5a38', UP, (p) => [p[0], p[2]]);
  l.fan('timber', disc(0.72, 0.82), '#5b3b26', [0, -1, 0], (p) => [p[0], p[2]]);
  post(l, x, z, y, y + 0.73, 0.4, 'timberPost', LOG);
  for (let k = 0; k < 6; k++) {
    if (k === 1) continue;
    const a = (k / 6) * Math.PI * 2 + Math.PI / 3;
    l.box(
      'timber',
      [-0.7, 0.42, -0.16],
      [0.7, 0.48, 0.16],
      '#8a5a38',
      placeAt(
        x + Math.cos(a) * 1.35,
        y,
        z + Math.sin(a) * 1.35,
        Math.PI / 2 - a,
      ),
    );
  }
}

/** The bus stands before the shelter: long white lines out from its kerb, the word across each stand; a yellow one before the kiosk. They read from the shelter. */
function stands(l: Local, gy: (x: number, z: number) => number): void {
  const quad = (x0: number, x1: number, z0: number, z1: number, c: string) => {
    // (1.5 m pieces: they follow the ground)
    const n = Math.max(1, Math.ceil(Math.abs(z1 - z0) / 1.5));
    for (let k = 0; k < n; k++) {
      const [a, b] = [z0 + ((z1 - z0) * k) / n, z0 + ((z1 - z0) * (k + 1)) / n];
      l.fan(
        'marking',
        (
          [
            [x0, a],
            [x1, a],
            [x1, b],
            [x0, b],
          ] as V2[]
        ).map(([x, z]): V3 => [x, gy(x, z) + SLAB + 0.045, z]),
        c,
        UP,
        (p) => [p[0], p[2]],
      );
    }
  };
  const WHITE = ['#dcdcd4', '#d2d2ca', '#d8d7ce'];
  const YELLOW = '#cdb878';
  /** Bars of a letter in a unit cell: u to the right, v up (0..1): u0, u1, v0, v1. */
  const T = 0.24;
  const B: [number, number, number, number][] = [
    [0, T, 0, 1],
    [T, 0.9, 0, 0.17],
    [T, 0.9, 0.42, 0.58],
    [T, 0.9, 0.83, 1],
    [0.9 - T * 0.4, 1, 0.12, 0.46],
    [0.9 - T * 0.4, 1, 0.54, 0.88],
  ];
  const U: typeof B = [
    [0, T, 0, 1],
    [1 - T, 1, 0, 1],
    [T, 1 - T, 0, 0.17],
  ];
  const S: typeof B = [
    [0, 1, 0, 0.17],
    [0, 1, 0.42, 0.58],
    [0, 1, 0.83, 1],
    [0, T, 0.58, 0.83],
    [1 - T, 1, 0.17, 0.42],
  ];
  const word = (x: number, z: number, c: string): void => {
    for (const [i, letter] of [B, U, S].entries())
      for (const [u0, u1, v0, v1] of letter)
        quad(
          x + i * 1.05 + u0 * 0.8,
          x + i * 1.05 + u1 * 0.8,
          z - v0 * 2.1,
          z - v1 * 2.1,
          c,
        );
  };
  for (const [i, x] of [10.1, 6.5, 2.9].entries())
    quad(x - 0.07, x + 0.07, EDGE - 0.6, EDGE - 11.6, WHITE[i]);
  for (const [i, x] of [6.5, 2.9].entries())
    word(x + 0.36, EDGE - 7.6, WHITE[i + 1]);
  word(-0.6, -40.4, YELLOW);
  // A yellow cross keeps the kiosk's corner free; dashes along the stands' ends and on round the triangle.
  const stripe = (a: V2, b: V2, w: number, c: string): void => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ox, oz] = [
      (-(b[1] - a[1]) / len) * (w / 2),
      ((b[0] - a[0]) / len) * (w / 2),
    ];
    l.fan(
      'marking',
      (
        [
          [a[0] - ox, a[1] - oz],
          [b[0] - ox, b[1] - oz],
          [b[0] + ox, b[1] + oz],
          [a[0] + ox, a[1] + oz],
        ] as V2[]
      ).map(([x, z]): V3 => [x, gy(x, z) + SLAB + 0.045, z]),
      c,
      UP,
      (p) => [p[0], p[2]],
    );
  };
  stripe([0.4, -38.2], [2.4, -39.6], 0.12, YELLOW);
  stripe([2.4, -38.2], [0.4, -39.6], 0.12, YELLOW);
  for (let k = 0; k + 1 < DASHES.length; k++) {
    const [a, b] = [DASHES[k], DASHES[k + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.round(len / 2.3);
    for (let i = 0; i < n; i++) {
      const at = (d: number): V2 => {
        const t = (i * (len / n) + d) / len;
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      };
      stripe(at(0.55), at(1.7), 0.12, WHITE[i % 3]);
    }
  }
}
