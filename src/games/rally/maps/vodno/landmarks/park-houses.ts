import { Color } from 'three';
import type { StaticCollider } from '../../../physics/types';
import type { PadDef } from '../../shared/types';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';
import { boxCollider, type Local, type V3 } from './common';
import { flowers, post, strut } from './park';
import { toWorld, type Area, type Site } from './sites';
import { fbox, win, type Body } from './start-towers';

/**
 * The small houses of the park at the finish, one-off models in place of the baked boxes: the five timber stalls by the paved
 * path to the cable car (OSM ways 1489758545-49; dark red roofs in the aerial), the garden restaurant beside the side
 * road (1454606464, with outdoor seating next to it) and the hut in the wood behind it (1489927883). Footprints from OSM,
 * roof colours from the aerial, the restaurant's front from ground views, the other facades our own guess. No lettering. Local +z = the front.
 */
interface Hut {
  /** The baked box it replaces (data.json building id). */
  id: number;
  site: Site;
  /** Half width (along the front) and half depth (m). */
  hw: number;
  hd: number;
}
/** The footprint's axis turned by quarter turns until its front looks at `to`. */
function hut(
  id: number,
  x: number,
  z: number,
  w: number,
  d: number,
  angle: number,
  to: [number, number],
): Hut {
  let best: Hut | undefined;
  let dot = -Infinity;
  for (let k = 0; k < 4; k++) {
    const yaw = angle + (k * Math.PI) / 2;
    const v = -Math.sin(yaw) * (to[0] - x) + Math.cos(yaw) * (to[1] - z);
    if (v <= dot) continue;
    dot = v;
    const across = k % 2 === 0;
    best = {
      id,
      site: { x, z, yaw },
      hw: (across ? w : d) / 2,
      hd: (across ? d : w) / 2,
    };
  }
  return best!;
}
const STALLS: Hut[] = [
  hut(3927, 419.6, -402.5, 4.5, 4.4, 0.663, [424, -406]),
  hut(3930, 414.1, -405.7, 4.7, 4.3, 0.661, [419, -410]),
  hut(3938, 405.5, -415.3, 4, 3.6, 0.693, [412, -419]),
  hut(3937, 431.6, -407, 9.1, 4.9, -0.78, [426, -403]),
  hut(3941, 428.4, -412.3, 4.4, 4, -0.796, [423, -408]),
];
const INN = hut(3949, 572.5, -391.7, 10.7, 8.4, 0.512, [584, -386]);
const HUT = hut(3965, 564.2, -456.7, 4.4, 4.4, 0.206, [566, -448]);
const ALL = [...STALLS, INN, HUT];

export const PARK_HOUSE_IDS: ReadonlySet<number> = new Set(
  ALL.map((h) => h.id),
);
/** The inn's yard in front of its footprint (local z past it, m), its garden wall's face (z) and the gate in it (x0, x1). */
const GARDEN = 6;
const WALL_Z = 6.4;
const GATE = [2, 3.4] as const;
/** The big tree before the inn's wall (asset, x, z, scale). */
export const INN_TREES: [string, number, number, number][] = [
  ['walnut_tree', -0.9, 7.7, 1.15],
];
export const INN_SITE = INN.site;
export const PARK_HOUSE_AREAS: Area[] = ALL.map((h) => ({
  site: h.site,
  rect: [
    -h.hw - 0.8,
    h.hw + 0.8,
    -h.hd - 0.8,
    h.hd + (h === INN ? GARDEN : 1.6),
  ],
}));
/** The inn and its garden on one level, a little over the land. */
export const PARK_HOUSE_PADS: PadDef[] = ALL.map((h) => ({
  name: `park_house_${h.id}`,
  polygon: (
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const
  ).flatMap(([a, b]) =>
    toWorld(
      h.site,
      a * (h.hw + 0.5),
      b < 0 ? -h.hd - 0.5 : h.hd + (h === INN ? GARDEN : 1),
    ),
  ),
  blend: h === INN ? 4 : 2.5,
  level: { at: toWorld(h.site, 0, h.hd), lift: 0.05 },
}));

export const parkHouseColliders = (
  ground: (x: number, z: number) => number,
): StaticCollider[] => {
  const base = (h: Hut): number => ground(h.site.x, h.site.z) - 1;
  return [
    ...ALL.map((h) =>
      boxCollider(
        h.site,
        [-h.hw, h.hw, -h.hd, h === INN ? 3.3 : h.hd],
        base(h),
        h === INN ? 6.4 : 4.5,
      ),
    ),
    // (the inn's garden wall and its gate)
    boxCollider(
      INN.site,
      [-1.2, INN.hw, WALL_Z - 0.28, WALL_Z],
      base(INN),
      2.4,
    ),
  ];
};

const WOODS = ['#7a5534', '#6d4a2e', '#80603f', '#735036', '#6a4c33'];
const BEAM = '#4a3322';
const ROOF = '#7e3830';

/** A timber stall: boarded walls, an open hatch with a counter under a lifted flap, a low hipped roof of dark red sheet. */
function stall(l: Local, h: Hut, i: number): void {
  const { hw, hd } = h;
  const wood = WOODS[i % WOODS.length];
  const H = 2.45;
  l.box('timber', [-hw, -0.9, -hd], [hw, H, hd], wood);
  l.box(
    'concrete',
    [-hw - 0.05, -1, -hd - 0.05],
    [hw + 0.05, 0.12, hd + 0.05],
    '#b3ada0',
  );
  for (const x of [-hw, hw])
    for (const z of [-hd, hd]) post(l, x, z, 0.1, H, 0.14, 'timberPost', BEAM);
  const b: Body = { hw, hd };
  // The hatches: one to a small stall, two and a door between them to the long one.
  const long = hw > 3;
  for (const [a0, a1] of long
    ? [
        [-hw + 0.5, -0.9],
        [0.9, hw - 0.5],
      ]
    : [[-hw + 0.45, hw - 0.45]]) {
    fbox(l, b, 's', 'paint', a0, a1, 0.01, 0.03, 1.05, 2.1, '#1f1813');
    fbox(l, b, 's', 'timber', a0 - 0.08, a1 + 0.08, 0, 0.42, 0.97, 1.05, BEAM);
    fbox(l, b, 's', 'timber', a0 - 0.08, a1 + 0.08, 0, 0.05, 2.1, 2.2, BEAM);
    const flap: V3[] = [
      [a0, 2.16, hd + 0.04],
      [a1, 2.16, hd + 0.04],
      [a1, 2.36, hd + 1.05],
      [a0, 2.36, hd + 1.05],
    ];
    l.fan('timber', flap, wood, [0, 1, -0.2], (p) => [p[0], p[2]]);
    l.slab(flap, [0, 1, -0.2], (p) => [p[0], p[2]], {
      under: 0.05,
      soffit: wood,
      fascia: BEAM,
    });
    for (const x of [a0 + 0.1, a1 - 0.1])
      strut(l, [x, 1.5, hd + 0.03], [x, 2.3, hd + 0.9], 0.05, 'timber', BEAM);
  }
  if (long) win(l, b, 's', -0.5, 0.5, 0.12, 2.1, { frame: BEAM, door: true });
  else
    win(l, b, i % 2 ? 'e' : 'w', -0.42, 0.42, 0.12, 2.05, {
      frame: BEAM,
      door: true,
    });
  hipped(l, hw + 0.55, hd + 0.55, H, H + 1.05, ROOF);
}

/** A hipped roof over a half-width x half-depth rectangle (a pyramid when square), its eave at `y0`. */
export function hipped(
  l: Local,
  hw: number,
  hd: number,
  y0: number,
  y1: number,
  color: string,
  /** Its covering, and its centre (local x, z). */
  o: { key?: MatKey; at?: [number, number] } = {},
): void {
  const { key = 'sheet', at: [cx, cz] = [0, 0] } = o;
  const r = Math.max(0, hw - hd);
  const q = Math.max(0, hd - hw);
  const A: V3 = [cx - r, y1, cz - q];
  const B: V3 = [cx + r, y1, cz + q];
  const c: V3[] = [
    [cx - hw, y0, cz - hd],
    [cx + hw, y0, cz - hd],
    [cx + hw, y0, cz + hd],
    [cx - hw, y0, cz + hd],
  ];
  const k = (y1 - y0) / Math.min(hw, hd);
  const face = (pts: V3[], n: V3): void => {
    const uv = (p: V3): [number, number] =>
      n[0] === 0 ? [p[0], p[2] * 1.1] : [p[2], p[0] * 1.1];
    l.fan(key, pts, color, n, uv);
    l.slab(pts, n, uv, { soffit: '#6b4c33', fascia: BEAM });
  };
  if (r >= q) {
    face([c[1], c[0], A, B], [0, 1, -k]);
    face([c[3], c[2], B, A], [0, 1, k]);
    face([c[2], c[1], B], [k, 1, 0]);
    face([c[0], c[3], A], [-k, 1, 0]);
  } else {
    face([c[1], c[0], A], [0, 1, -k]);
    face([c[3], c[2], B], [0, 1, k]);
    face([c[2], c[1], A, B], [k, 1, 0]);
    face([c[0], c[3], B, A], [-k, 1, 0]);
  }
}

/**
 * The garden restaurant, from ground views on the side road: a two-storey house of pale rough stone under a wide dark roof, a
 * faded pink lean-to on its left with a plank door, a white garden wall with a tiled coping before it and a black gate under a
 * little tiled gable. No name on the gate.
 */
function inn(l: Local): void {
  const { hw, hd } = INN;
  // (the grey stone tile lightened to the house's pale beige)
  const STONE = new Color(1.5, 1.38, 1.14);
  const BLACK = '#25272a';
  const uv = (p: V3): [number, number] => [p[0] + p[2], p[1]];
  // The house.
  const [x0, x1, z0, z1] = [-1.7, hw, -hd, 2.9];
  const H = 5.3;
  l.box('drystone', [x0, -1.2, z0], [x1, H, z1], STONE);
  hipped(
    l,
    (x1 - x0) / 2 + 0.8,
    (z1 - z0) / 2 + 0.8,
    H - 0.12,
    H + 1.35,
    '#2e2723',
    { key: 'pantiles', at: [(x0 + x1) / 2, (z0 + z1) / 2] },
  );
  /** A window or a door in a wall of the house: on the front (`m` = x) or on a side at x = `side` (`m` = z). */
  const opening = (
    side: number | undefined,
    m: number,
    w: number,
    y0: number,
    y1: number,
    o: { door?: boolean; frame?: string } = {},
  ): void => {
    const out = side === undefined ? 1 : Math.sign(side - 1);
    const at = side ?? z1;
    const put = (
      key: MatKey,
      a: number,
      b: number,
      ya: number,
      yb: number,
      d: number,
      color: string,
    ): void => {
      const [n0, n1] = [Math.min(at, at + out * d), Math.max(at, at + out * d)];
      if (side === undefined) l.box(key, [a, ya, n0], [b, yb, n1], color);
      else l.box(key, [n0, ya, a], [n1, yb, b], color);
    };
    const frame = o.frame ?? '#7d868c';
    put('paint', m - w / 2, m + w / 2, y0, y1, 0.03, frame);
    if (o.door) {
      put(
        'timber',
        m - w / 2 + 0.07,
        m + w / 2 - 0.07,
        y0,
        y1 - 0.07,
        0.05,
        BLACK,
      );
      return;
    }
    for (const [a, b] of [
      [m - w / 2 + 0.06, m - 0.03],
      [m + 0.03, m + w / 2 - 0.06],
    ])
      put('glass', a, b, y0 + 0.06, y1 - 0.06, 0.045, '#27313a');
    put(
      'concrete',
      m - w / 2 - 0.1,
      m + w / 2 + 0.1,
      y0 - 0.1,
      y0,
      0.1,
      '#aaa394',
    );
  };
  opening(undefined, 0.1, 1.3, 3.1, 4.6);
  opening(undefined, 2.7, 1.3, 3.1, 4.6);
  opening(undefined, 0.9, 1, 0.1, 2.15, { door: true });
  opening(undefined, 2.9, 1.2, 0.9, 2.1, { frame: '#e8e6df' });
  for (const z of [-3.4, 0.6]) {
    opening(x1, z, 1.1, 3.1, 4.5);
    opening(x1, z, 1.1, 0.9, 2.1);
    opening(x0, z, 0.8, 3.5, 4.5);
  }
  // A flue up the front of the upper floor.
  l.box('metal', [1.35, 2.6, z1], [1.5, 5, z1 + 0.15], '#a9aaa6');
  // The lean-to: pink render worn off along its foot, a tiled roof falling away from the house, a white fascia.
  const [a0, a1, b0, b1] = [-hw, x0, -1.2, 3.3];
  const roofY = (x: number): number => 2.35 + ((x - a0) / (a1 - a0)) * 0.75;
  l.box('render', [a0, -1.2, b0], [a1, 2.3, b1], '#b07462');
  l.fan(
    'render',
    [
      [a0, 2.3, b1],
      [a1, 2.3, b1],
      [a1, roofY(a1), b1],
      [a0, roofY(a0), b1],
    ],
    '#b07462',
    [0, 0, 1],
    uv,
  );
  const lean: V3[] = [
    [a0 - 0.45, roofY(a0 - 0.45), b1 + 0.45],
    [a1 + 0.02, roofY(a1), b1 + 0.45],
    [a1 + 0.02, roofY(a1), b0 - 0.3],
    [a0 - 0.45, roofY(a0 - 0.45), b0 - 0.3],
  ];
  l.fan('pantiles', lean, '#4a3128', [-0.3, 1, 0], (p) => [p[2], p[0]]);
  l.slab(lean, [-0.3, 1, 0], uv, {
    under: 0.14,
    soffit: '#d8d4ca',
    fascia: '#e3e0d8',
  });
  // (bare plaster: ragged patches along the ground and one higher up)
  const bare = (pts: [number, number][], front: boolean): void =>
    l.fan(
      'concrete',
      pts.map(([a, y]): V3 =>
        front ? [a, y, b1 + 0.012] : [a0 - 0.012, y, a],
      ),
      '#aba497',
      front ? [0, 0, 1] : [-1, 0, 0],
      uv,
    );
  bare(
    [
      [a0, -0.1],
      [a1 - 1.05, -0.1],
      [a1 - 1.05, 0.36],
      [a0 + 1, 0.5],
      [a0 + 0.55, 0.38],
      [a0, 0.52],
    ],
    true,
  );
  bare(
    [
      [a0 + 0.1, 0.86],
      [a0 + 0.7, 0.74],
      [a0 + 1.25, 0.98],
      [a0 + 0.8, 1.12],
      [a0 + 0.35, 1.02],
    ],
    true,
  );
  bare(
    [
      [b0, -0.1],
      [b1, -0.1],
      [b1, 0.6],
      [1.6, 1.25],
      [0.6, 0.9],
      [b0, 1.1],
    ],
    false,
  );
  l.box('timber', [a1 - 0.98, 0.12, b1], [a1 - 0.08, 2.2, b1 + 0.05], BLACK);
  l.box(
    'timber',
    [a1 - 0.98, 2.26, b1],
    [a1 - 0.08, 2.75, b1 + 0.05],
    '#2d2c2b',
  );
  l.box('concrete', [a1 - 1.1, -0.4, b1], [a1, 0.12, b1 + 0.45], '#a9a396');
  // The yard: grey slabs up to the wall and out through the gate.
  l.box('pavers', [-hw - 0.3, -0.5, b1], [hw, 0.05, WALL_Z], '#a9a59a');
  l.box(
    'pavers',
    [-hw - 0.3, -0.5, WALL_Z],
    [GATE[1] + 0.5, 0.045, WALL_Z + 1.5],
    '#a9a59a',
  );
  // The garden wall: white rough render, a coping of tiles.
  const wall = (a: V3, b: V3): void => {
    l.box('render', [a[0], -0.6, a[2]], [b[0], 1.35, b[2]], '#e2ddd1');
    l.box(
      'pantiles',
      [a[0] - 0.06, 1.35, a[2] - 0.06],
      [b[0] + 0.06, 1.44, b[2] + 0.06],
      '#4f362c',
    );
  };
  wall([x0 + 0.5, 0, WALL_Z - 0.28], [GATE[0], 0, WALL_Z]);
  wall([GATE[1], 0, WALL_Z - 0.28], [hw, 0, WALL_Z]);
  wall([hw - 0.28, 0, z1], [hw, 0, WALL_Z - 0.28]);
  // The gate: two black leaves, one open, under a tiled gable with a blank white board.
  const [g0, g1] = GATE;
  const gm = (g0 + g1) / 2;
  for (const x of [g0, g1])
    post(l, x, WALL_Z - 0.14, -0.4, 2.3, 0.16, 'timberPost', BLACK);
  l.box(
    'timber',
    [gm, 0.06, WALL_Z - 0.17],
    [g1 - 0.08, 2.2, WALL_Z - 0.11],
    BLACK,
  );
  l.box(
    'timber',
    [g0 + 0.08, 0.06, WALL_Z - 1],
    [g0 + 0.14, 2.2, WALL_Z - 0.2],
    BLACK,
  );
  const [e0, e1, f0, f1] = [g0 - 0.3, g1 + 0.3, WALL_Z - 0.95, WALL_Z + 0.4];
  for (const [e, s] of [
    [e0, -1],
    [e1, 1],
  ]) {
    const roof: V3[] = [
      [e, 2.3, f0],
      [e, 2.3, f1],
      [gm, 3.05, f1],
      [gm, 3.05, f0],
    ];
    l.fan('pantiles', roof, '#4f362c', [s, 1, 0], (p) => [p[2], p[0]]);
    l.slab(roof, [s, 1, 0], uv, { soffit: '#4a3322', fascia: '#e6e2d8' });
  }
  l.fan(
    'paint',
    [
      [e0 + 0.12, 2.3, f1 - 0.04],
      [e1 - 0.12, 2.3, f1 - 0.04],
      [gm, 2.95, f1 - 0.04],
    ],
    '#e9e6dc',
    [0, 0, 1],
    uv,
  );
  // Pots by the lean-to, ivy along the wall's foot.
  for (const [x, z, r] of [
    [-3.9, 4.6, 0.22],
    [-3.3, 5.1, 0.17],
    [-2.6, 4.9, 0.26],
  ]) {
    l.box(
      'paint',
      [x - r, 0.03, z - r],
      [x + r, 0.05 + r * 1.5, z + r],
      '#4b4440',
    );
    flowers(
      l,
      x,
      0.05 + r * 1.5,
      z,
      r * 0.8,
      Math.round(x * 10),
      ['#7f9a4a'],
      0.16,
    );
  }
  flowers(
    l,
    (x0 + 0.5 + g0) / 2,
    0,
    WALL_Z + 0.22,
    (g0 - x0 - 0.5) / 2 - 0.1,
    71,
    ['#4f6b35'],
    0.3,
  );
  flowers(
    l,
    (x0 + 0.5 + g0) / 2,
    0.45,
    WALL_Z + 0.06,
    (g0 - x0 - 0.5) / 2 - 0.5,
    72,
    ['#4f6b35'],
    0.22,
  );
}

export function buildParkHouses(at: (site: Site, tile: string) => Local): void {
  STALLS.forEach((h, i) => stall(at(h.site, 'park-stalls'), h, i));
  inn(at(INN.site, 'park-inn'));
  // The hut: a boarded shed with a door and a window, shut.
  const l = at(HUT.site, 'park-hut');
  const { hw, hd } = HUT;
  l.box('timber', [-hw, -0.9, -hd], [hw, 2.4, hd], WOODS[3]);
  win(l, { hw, hd }, 's', -1.4, -0.5, 0.1, 2.05, { frame: BEAM, door: true });
  win(l, { hw, hd }, 's', 0.5, 1.4, 1.0, 1.9, { frame: BEAM });
  hipped(l, hw + 0.5, hd + 0.5, 2.4, 3.6, '#5f6a62');
}
