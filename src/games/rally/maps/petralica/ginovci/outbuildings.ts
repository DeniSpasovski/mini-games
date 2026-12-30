import { Color } from 'three';
import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import { sheetPlane } from '../../ajvatovci/farms/build';
import type { Local, V3 } from '../../ajvatovci/hilltop/build/shapes';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';
import { streetAt } from './layout';
import { crates } from './shops';
import { PLANS, type Outbuilding } from './outbuilding-plans';

/** Geometry of the small buildings at the street's edge (outbuilding-plans.ts), in the start row's kit. */

/** Its floor (y), and the foot of its walls under that. */
function levelOf(o: Outbuilding, ground: TerrainSampler): [number, number] {
  const hs = [o.from, (o.from + o.to) / 2, o.to].flatMap((s) =>
    [o.near, o.near + o.deep].map((t) => {
      const p = streetAt(s, o.side * t);
      return ground.height(p.x, p.z);
    }),
  );
  const base = (Math.min(...hs) + Math.max(...hs)) / 2;
  return [base, Math.min(...hs) - base - 0.4];
}

export function outbuildingColliders(
  list: Outbuilding[],
  ground: TerrainSampler,
): StaticCollider[] {
  return list.map((o) => {
    const b = PLANS.get(o)!;
    return {
      kind: 'box',
      x: b.x,
      z: b.z,
      y: levelOf(o, ground)[0] - 0.5,
      h: (o.h + o.top) / 2 + 0.5,
      hx: b.w / 2,
      hz: b.d / 2,
      rot: -b.angle,
      r: Math.hypot(b.w / 2, b.d / 2),
    };
  });
}

/** Old corrugated fibre cement; galvanised sheet; planks gone grey. */
const CORRUGATED = '#8d8880';
const TIN = '#b4b8b8';
const BOARDS = [
  [0.72, 0.85, 0.79],
  [0.55, 0.65, 0.61],
  [0.88, 1, 0.9],
  [0.45, 0.53, 0.5],
].map(([r, g, b]) => new Color().setRGB(r, g, b));

type Uv = (p: V3) => [number, number];

/** Weathered boards along a wall: rows from `y0` up to `top(u)`, `at` = the wall's own point (u along, y up, off it). */
function boards(
  l: Local,
  [u0, u1]: [number, number],
  y0: number,
  top: (u: number) => number,
  at: (u: number, y: number, off: number) => V3,
  out: V3,
): void {
  const uv: Uv = (p) => [p[0] + p[2], p[1]];
  const face = (pts: V3[], color: Color | string) =>
    l.fan('timber', pts, color, out, uv);
  // The dark inside, seen through the gaps.
  const n = 8;
  const edge = Array.from({ length: n + 1 }, (_, i) => {
    const u = u0 + ((u1 - u0) * i) / n;
    return at(u, top(u), 0);
  });
  for (let i = 0; i < n; i++) {
    const [a, b] = [i, i + 1].map((k) => u0 + ((u1 - u0) * k) / n);
    face([at(a, y0, 0), at(b, y0, 0), edge[i + 1], edge[i]], '#2e2923');
  }
  const high = 0.25;
  for (let j = 0, y = y0; ; j++, y += high) {
    // (the row is cut where the roof comes down on it)
    const free = Array.from(
      { length: 41 },
      (_, i) => u0 + ((u1 - u0) * i) / 40,
    ).filter((u) => top(u) > y + high * 0.7);
    if (!free.length) break;
    const r = (k: number) =>
      Math.abs(Math.sin(j * 12.9898 + k * 78.233 + u0) * 43758.5) % 1;
    const [a, b] = [free[0], free[free.length - 1]];
    const cut = a + (b - a) * (0.3 + 0.4 * r(1));
    for (const [k, [p, q]] of (
      [
        [a, cut - 0.015],
        [cut + 0.015, b],
      ] as const
    ).entries()) {
      if (q - p < 0.05) continue;
      const lean = 0.05 * (r(k + 2) - 0.5);
      const [lo, hi] = [y + 0.012 + 0.03 * r(k + 4), y + high - 0.008];
      face(
        [
          at(p, lo + lean, 0.03),
          at(q, lo - lean, 0.03),
          at(q, hi - lean, 0.03),
          at(p, hi + lean, 0.03),
        ],
        BOARDS[Math.floor(r(k + 6) * 4)],
      );
    }
  }
}

/**
 * The corner shop: a low house in green render under old corrugated sheet, boards in its gables; before it a terrace behind a
 * low wall, an awning of brown sheet over it, a white porch with arches at its near end.
 */
function cornerShop(l: Local, o: Outbuilding, foot: number): void {
  const [w, d] = [(o.to - o.from) / 2, o.deep / 2];
  const road = o.side;
  const { h, top } = o;
  const [GREEN, WHITE, BROWN] = ['#9b9a66', '#ece9e1', '#4b2723'];
  /** `v` metres back from the road's side of the plan. */
  const z = (v: number) => road * (d - v);
  const box = (key: MatKey, a: V3, b: V3, color: string) =>
    l.box(
      key,
      [0, 1, 2].map((k) => Math.min(a[k], b[k])) as V3,
      [0, 1, 2].map((k) => Math.max(a[k], b[k])) as V3,
      color,
    );
  /** The house begins behind the porch, its front behind the terrace. */
  const [near, front] = [-w + 2.2, 1.75];
  const mid = (front + 2 * d) / 2;
  const floor = 0.12;

  box('wall', [-w, foot, z(0)], [w, floor, z(front)], '#a8a398');
  box('render', [near, foot, z(front)], [w, h, z(2 * d)], GREEN);
  box(
    'wall',
    [near - 0.03, foot, z(front - 0.03)],
    [w + 0.03, 0.3, z(2 * d)],
    '#8f8d84',
  );

  // The roof: its ridge along the street, boards in the gables.
  const rise = (v: number) =>
    top - ((top - h) * Math.abs(v - mid)) / (mid - front);
  for (const s of [1, -1])
    boards(
      l,
      [front, 2 * d],
      h,
      rise,
      (u, y, off) => [s > 0 ? w + off : near - off, y, z(u)],
      [s, 0, 0],
    );
  for (const v of [front - 0.35, 2 * d + 0.35])
    sheetPlane(
      l,
      [
        [near - 0.4, rise(v) + 0.07, z(v)],
        [w + 0.4, rise(v) + 0.07, z(v)],
        [w + 0.4, top + 0.07, z(mid)],
        [near - 0.4, top + 0.07, z(mid)],
      ],
      CORRUGATED,
    );
  box(
    'sheet',
    [near - 0.4, top + 0.03, z(mid - 0.16)],
    [w + 0.4, top + 0.14, z(mid + 0.16)],
    CORRUGATED,
  );
  // The awning on thin posts.
  const [high, low] = [h - 0.12, h - 0.5];
  sheetPlane(
    l,
    [
      [-w - 0.15, low, z(-0.12)],
      [w + 0.1, low, z(-0.12)],
      [w + 0.1, high, z(front)],
      [-w - 0.15, high, z(front)],
    ],
    BROWN,
  );
  for (const x of [near + 3, near + 6.2, near + 9.3, w - 0.1])
    box(
      'metal',
      [x - 0.025, floor, z(0.1)],
      [x + 0.025, low, z(0.15)],
      '#3b3c3b',
    );
  // The terrace's wall, wire over it.
  box('wall', [near, foot, z(0)], [w, 0.5, z(0.16)], '#9d978b');
  l.fan(
    'fence',
    [
      [near, 0.5, z(0.08)],
      [w, 0.5, z(0.08)],
      [w, 1.25, z(0.08)],
      [near, 1.25, z(0.08)],
    ],
    '#8b8f8d',
    [0, 0, road],
    (p) => [p[0], p[1]],
  );
  box('metal', [near, 1.24, z(0.06)], [w, 1.27, z(0.1)], '#6f7371');

  // The porch: an arch to the street, one up the road and one down it.
  const porchTop = low - 0.02;
  const arch = (a: V3, b: V3, out: V3): void => {
    const at = (k: number, y: number): V3 => [
      a[0] + (b[0] - a[0]) * k,
      y,
      a[2] + (b[2] - a[2]) * k,
    ];
    const uv = (p: V3): [number, number] => [p[0] + p[2], p[1]];
    const face = (pts: V3[]) => {
      l.fan('render', pts, WHITE, out, uv);
      l.fan('render', pts, WHITE, out.map((n) => -n) as V3, uv);
    };
    const [k0, k1, spring, crown] = [0.17, 0.83, 1.45, porchTop - 0.18];
    face([at(0, foot), at(k0, foot), at(k0, porchTop), at(0, porchTop)]);
    face([at(k1, foot), at(1, foot), at(1, porchTop), at(k1, porchTop)]);
    const n = 10;
    const curve = (i: number) => {
      const c = 1 - (2 * i) / n;
      return at(
        k0 + ((k1 - k0) * i) / n,
        spring + (crown - spring) * Math.sqrt(Math.max(0, 1 - c * c)),
      );
    };
    for (let i = 0; i < n; i++)
      face([
        curve(i),
        curve(i + 1),
        at(k0 + ((k1 - k0) * (i + 1)) / n, porchTop),
        at(k0 + ((k1 - k0) * i) / n, porchTop),
      ]);
  };
  // (walls 18 cm thick: their two faces, and piers in the corners)
  for (const inset of [0, 0.18]) {
    arch(
      [-w + inset, 0, z(inset)],
      [near - inset, 0, z(inset)],
      [0, 0, inset ? -road : road],
    );
    arch(
      [-w + inset, 0, z(inset)],
      [-w + inset, 0, z(front + 1.2 - inset)],
      [inset ? 1 : -1, 0, 0],
    );
  }
  for (const [x, v] of [
    [-w, 0],
    [near - 0.3, 0],
    [-w, front + 0.9],
  ])
    box('render', [x, foot, z(v)], [x + 0.3, porchTop, z(v + 0.3)], WHITE);
  box('wall', [-w, foot, z(front)], [near, floor, z(front + 1.2)], '#a8a398');
  box(
    'render',
    [-w, foot, z(front + 1.2)],
    [near, h - 0.1, z(front + 1.35)],
    WHITE,
  );
  sheetPlane(
    l,
    [
      [-w - 0.15, high, z(front)],
      [near, high, z(front)],
      [near, h + 0.1, z(front + 1.5)],
      [-w - 0.15, h + 0.1, z(front + 1.5)],
    ],
    BROWN,
  );

  // The front: a wide window and the door, white frames.
  const face = z(front - 0.03);
  for (const [a, b, y0, y1, bars] of [
    [near + 5.6, near + 8.8, 0.85, 2.15, 2],
    [near + 3.9, near + 4.9, floor, 2.15, 1],
    [near + 0.9, near + 2.5, 0.95, 2.05, 2],
    [near + 9.1, near + 9.8, 1.2, 1.95, 1],
  ]) {
    l.fan(
      'glass',
      [
        [a, y0, face],
        [b, y0, face],
        [b, y1, face],
        [a, y1, face],
      ],
      '#ffffff',
      [0, 0, road],
      (p) => [(p[0] - a) / (b - a), (p[1] - y0) / (y1 - y0)],
    );
    for (let i = 0; i <= bars; i++) {
      const x = a + ((b - a) * i) / bars;
      box(
        'paint',
        [x - 0.045, y0, z(front)],
        [x + 0.045, y1, z(front - 0.05)],
        '#efeeea',
      );
    }
    for (const y of [y0, y1])
      box(
        'paint',
        [a, y - 0.045, z(front)],
        [b, y + 0.045, z(front - 0.05)],
        '#efeeea',
      );
  }

  // On the terrace: an ice-cream chest, a table and chairs, the empties by the wall.
  box(
    'paint',
    [near + 6, floor, z(0.85)],
    [near + 7.5, 0.95, z(1.55)],
    '#3f8fb8',
  );
  box(
    'paint',
    [near + 5.95, 0.95, z(0.82)],
    [near + 7.55, 1.02, z(1.58)],
    '#eef1f0',
  );
  const table = near + 9.1;
  box(
    'timber',
    [table - 0.45, 0.8, z(0.6)],
    [table + 0.45, 0.85, z(1.4)],
    '#a8713f',
  );
  for (const [dx, dv] of [
    [-0.38, 0.67],
    [0.38, 0.67],
    [-0.38, 1.33],
    [0.38, 1.33],
  ])
    box(
      'timberPost',
      [table + dx - 0.03, floor, z(dv - 0.03)],
      [table + dx + 0.03, 0.8, z(dv + 0.03)],
      '#8d5d35',
    );
  for (const [x, s] of [
    [table - 0.95, -1],
    [table + 0.95, 1],
  ]) {
    box(
      'paint',
      [x - 0.22, 0.52, z(0.78)],
      [x + 0.22, 0.56, z(1.22)],
      '#4d5152',
    );
    box(
      'paint',
      [x + s * 0.2, 0.52, z(0.78)],
      [x + s * 0.24, 0.98, z(1.22)],
      '#4d5152',
    );
    for (const dx of [-0.19, 0.19])
      for (const v of [0.81, 1.19])
        box(
          'paint',
          [x + dx - 0.02, floor, z(v - 0.02)],
          [x + dx + 0.02, 0.52, z(v + 0.02)],
          '#4d5152',
        );
  }
  const up = { y: floor };
  for (const [i, n, color] of [
    [0, 4, '#c43d2a'],
    [1, 5, '#c43d2a'],
    [2, 3, '#1f7a45'],
    [3, 4, '#c43d2a'],
    [4, 2, '#1f7a45'],
  ] as const)
    crates(l, near + 3 + i * 0.44 - 0.2, z(0.42), n, color, up.y);
}

/** Builds it: `l` at the middle of its plan, x along the stage, z to its right, y up from the floor. */
export function outbuilding(l: Local, o: Outbuilding, foot: number): void {
  const [w, d] = [(o.to - o.from) / 2, o.deep / 2];
  /** The road is on this side of it (z). */
  const road = o.side;
  const { h, top } = o;
  if (o.as === 'corner') return cornerShop(l, o, foot);
  const uv: Uv = (p) => [p[0] + p[2], p[1]];
  const box = (key: MatKey, a: V3, b: V3, color: string) =>
    l.box(
      key,
      [0, 1, 2].map((k) => Math.min(a[k], b[k])) as V3,
      [0, 1, 2].map((k) => Math.max(a[k], b[k])) as V3,
      color,
    );

  if (o.as === 'shop' || o.as === 'garage') {
    // A low gable, its end to the street; the front looks down the road to the start.
    const shop = o.as === 'shop';
    const walls = shop ? '#cfc8ba' : '#e9e6de';
    box(
      'wall',
      [-w - 0.03, foot, -d - 0.03],
      [w + 0.03, 0.25, d + 0.03],
      '#a39e95',
    );
    box('render', [-w, 0.25, -d], [w, h, d], walls);
    for (const s of [1, -1])
      l.fan(
        'render',
        [
          [-w, h, s * d],
          [w, h, s * d],
          [0, top, s * d],
        ],
        walls,
        [0, 0, s],
        uv,
      );
    const slope = (top - h) / w;
    for (const s of [1, -1]) {
      const over = s < 0 ? (shop ? 1.3 : 0.45) : 0.3;
      const x = s * (w + over);
      const y = h - over * slope + 0.06;
      sheetPlane(
        l,
        [
          [x, y, -d - 0.3],
          [x, y, d + 0.3],
          [0, top + 0.06, d + 0.3],
          [0, top + 0.06, -d - 0.3],
        ],
        CORRUGATED,
      );
    }
    box(
      'sheet',
      [-0.16, top + 0.02, -d - 0.3],
      [0.16, top + 0.13, d + 0.3],
      CORRUGATED,
    );
    const front = -w - 0.05;
    if (shop) {
      // Face brick round a wide window and the door, a brown board under the eaves.
      const bay = (
        z0: number,
        z1: number,
        y0: number,
        y1: number,
        c = '#d9bf8b',
      ) => box('paleBrick', [-w, y0, road * z0], [front, y1, road * z1], c);
      bay(-d, d, 0.02, 0.5);
      bay(-d, d, 2.45, h);
      for (const [a, b] of [
        [d - 0.5, d],
        [d - 4.4, d - 3.9],
        [-d, -d + 0.6],
      ])
        bay(a, b, 0.5, 2.45);
      box(
        'paint',
        [front - 0.03, h - 0.28, -d],
        [front, h - 0.02, d],
        '#6b4a35',
      );
      for (const [a, b, y0] of [
        [d - 3.9, d - 0.5, 0.5],
        [-d + 1.7, d - 4.4, 0.5],
        [-d + 0.6, -d + 1.7, 0.05],
      ]) {
        const [z0, z1] = [road * a, road * b];
        const x = -w - 0.015;
        l.fan(
          'glass',
          [
            [x, y0 + 0.06, z0],
            [x, y0 + 0.06, z1],
            [x, 2.4, z1],
            [x, 2.4, z0],
          ],
          '#ffffff',
          [-1, 0, 0],
          (p) => [(p[2] - z0) / (z1 - z0), (p[1] - y0) / (2.4 - y0)],
        );
        for (const z of [z0, z1])
          box('paint', [-w, y0, z - 0.04], [front, 2.45, z + 0.04], '#5a4636');
        box('paint', [-w, y0, z0], [front, y0 + 0.06, z1], '#5a4636');
        box('paint', [-w, 2.4, z0], [front, 2.45, z1], '#5a4636');
      }
      // The concrete post before it.
      box(
        'castPole',
        [-w - 2.1, foot, road * (d + 0.1)],
        [-w - 1.75, 1.05, road * (d - 0.25)],
        '#b9b6b0',
      );
    } else {
      // Two red leaves.
      for (const [a, b] of [
        [-1.3, -0.02],
        [0.02, 1.3],
      ])
        box('paint', [-w, 0.05, a], [front, 1.95, b], '#96322c');
      box('paint', [-w, 1.95, -1.4], [front - 0.02, 2.05, 1.4], '#c9c4b8');
    }
    return;
  }

  const back = -road;
  if (o.as === 'shed' || o.as === 'leanTo') {
    const old = o.as === 'leanTo';
    // Its walls: old render, or hollow blocks showing through it, then planks under the tin.
    const wallTop = old ? 1.75 : h;
    const [key, color] = old
      ? (['paleBrick', '#c98f68'] as const)
      : (['render', '#c1b196'] as const);
    box(key, [-w, foot, -d], [w, wallTop, d], color);
    if (old) {
      box(
        'render',
        [-w - 0.02, wallTop - 0.42, -d],
        [w + 0.02, wallTop, road * (d + 0.02)],
        '#b7a88f',
      );
      box(
        'render',
        [w - 2.6, foot, 0],
        [w, wallTop, road * (d + 0.025)],
        '#b8a083',
      );
    }
    /** The roof's height over z. */
    const at = (z: number) => h + ((top - h) * (d - road * z)) / (2 * d);
    for (const s of [1, -1]) {
      const end: V3[] = [
        [s * w, wallTop, road * d],
        [s * w, wallTop, back * d],
        [s * w, top, back * d],
        [s * w, h, road * d],
      ];
      l.fan(old ? 'timber' : key, end, old ? BOARDS[1] : color, [s, 0, 0], uv);
    }
    if (old)
      boards(
        l,
        [-w, w],
        wallTop,
        () => h,
        (u, y, off) => [u, y, road * (d + off)],
        [0, 0, road],
      );
    const over = 0.35;
    sheetPlane(
      l,
      [
        [-w - 0.2, at(road * (d + over)) + 0.05, road * (d + over)],
        [w + 0.2, at(road * (d + over)) + 0.05, road * (d + over)],
        [w + 0.2, at(back * d) + 0.05, back * d],
        [-w - 0.2, at(back * d) + 0.05, back * d],
      ],
      old ? TIN : CORRUGATED,
    );
    return;
  }

  // The barn: clay render below, grey boards above, a gable to the street; tiles on its far slope, tin on the near one.
  const wallTop = 1.9;
  box('render', [-w, foot, -d], [w, wallTop, d], '#b9a184');
  const ridge = -w + 1.5;
  const near = 4.9;
  /** The roof's height over x. */
  const roofAt = (x: number) =>
    x < ridge
      ? near + ((top - near) * (x + w)) / (ridge + w)
      : h + ((top - h) * (w - x)) / (w - ridge);
  for (const s of [1, -1])
    boards(l, [-w, w], wallTop, roofAt, (u, y, off) => [u, y, s * (d + off)], [
      0,
      0,
      s,
    ]);
  for (const s of [1, -1])
    boards(
      l,
      [-d, d],
      wallTop,
      () => roofAt(s * w),
      (u, y, off) => [s * (w + off), y, u],
      [s, 0, 0],
    );
  for (const x of [-w, w])
    for (const z of [-d, d])
      box(
        'timberPost',
        [x - 0.08, wallTop, z - 0.08],
        [x + 0.08, roofAt(x), z + 0.08],
        '#8d9293',
      );
  const zs = [-d - 0.35, d + 0.35];
  const farEdge: V3[] = [
    [w + 0.35, roofAt(w + 0.35) + 0.08, zs[0]],
    [w + 0.35, roofAt(w + 0.35) + 0.08, zs[1]],
    [ridge, top + 0.08, zs[1]],
    [ridge, top + 0.08, zs[0]],
  ];
  l.roof(farEdge, { color: '#a6dcf5', trim: [0, 1, 3], soffit: '#66625a' });
  sheetPlane(
    l,
    [
      [-w - 0.3, roofAt(-w - 0.3) + 0.08, zs[0]],
      [-w - 0.3, roofAt(-w - 0.3) + 0.08, zs[1]],
      [ridge, top + 0.08, zs[1]],
      [ridge, top + 0.08, zs[0]],
    ],
    TIN,
  );
}

/** All of `list`, each in the frame `at` gives for its middle. */
export function buildOutbuildings(
  list: Outbuilding[],
  ground: TerrainSampler,
  at: (x: number, z: number, yaw: number, y: number) => Local,
): void {
  for (const o of list) {
    const b = PLANS.get(o)!;
    const [base, foot] = levelOf(o, ground);
    outbuilding(at(b.x, b.z, b.angle, base), o, foot);
  }
}
