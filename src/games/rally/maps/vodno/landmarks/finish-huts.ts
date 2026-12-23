import type { StaticCollider } from '../../../physics/types';
import type { PadDef } from '../../shared/types';
import {
  boxCollider,
  cylinderCollider,
  flatTop,
  gabledBox,
  type Local,
  type V3,
} from './common';
import { bench, picnicTable, post, strut, wallSeg } from './park';
import { toWorld, type Site } from './sites';
import { fbox, win, type Body } from './start-towers';

/**
 * The hikers' houses across the road from the finish car park, on terraces cut into the slope above the walking path (OSM
 * ways 1490517139 and 1490517138: the mountaineers' hut, 413119889: the restaurant beside it, 1076264101: the beer
 * garden), one-off models in place of the baked boxes. Footprints from OSM, roofs by eye from the aerial (the hut's front
 * wing under grey sheet, its back wing under red tiles, a flat grey roof on the restaurant, a pale translucent roof with a
 * white awning over the beer garden); the facades are our own guess at a hut of that kind until there is a ground view.
 * Local frames: x along the row (to the east), z across it (-z = the road side), y up from the terrace, metres.
 */
interface House extends Body {
  site: Site;
  /** The baked box it replaces (data.json building id). */
  id: number;
  /** The terrace's level (world m). */
  level: number;
  /** The terrace round the walls (m): west, east, front (road side), back. */
  margin: [number, number, number, number];
}
const YAW = 0.245;
const FRONT: House = {
  id: 3940,
  // (its gallery within the footprint too: the road's edge is 3 m in front of it)
  site: { x: 519, z: -309.1, yaw: YAW },
  hw: 5.85,
  hd: 3,
  level: 230.6,
  margin: [1, 0.6, 1.8, 0],
};
const BACK: House = {
  id: 3943,
  site: { x: 526.6, z: -304.6, yaw: YAW },
  hw: 4.6,
  hd: 4.6,
  level: 233.8,
  margin: [1.5, 0, 0.6, 1.5],
};
const DINER: House = {
  id: 3945,
  site: { x: 535.9, z: -297.4, yaw: YAW },
  hw: 5.7,
  hd: 5.7,
  level: 234.2,
  margin: [0.4, 1, 2.4, 1.5],
};
const GARDEN: House = {
  id: 3916,
  site: { x: 552.9, z: -299.2, yaw: 0.16 },
  hw: 8.8,
  hd: 3.8,
  level: 233.4,
  margin: [0.6, 1.5, 1.6, 4.2],
};
const HOUSES = [FRONT, BACK, DINER, GARDEN];
export const HUT_IDS: ReadonlySet<number> = new Set(HOUSES.map((h) => h.id));

/** The terrace's corners in the house's frame. */
const terrace = (h: House): [number, number][] => {
  const [w, e, n, s] = h.margin;
  return [
    [-h.hw - w, -h.hd - n],
    [h.hw + e, -h.hd - n],
    [h.hw + e, h.hd + s],
    [-h.hw - w, h.hd + s],
  ];
};
export const HUT_PADS: PadDef[] = HOUSES.map((h) => ({
  name: `hut_${h.id}`,
  polygon: terrace(h).flatMap(([x, z]) => toWorld(h.site, x, z)),
  // (the front hut stands right above the road; the others' bank runs out over the meadow)
  blend: h === FRONT ? 4 : 9,
  level: h.level,
  lift: 0,
  firm: true,
}));
export const HUT_AREAS = HOUSES.map((h) => {
  const [a, , c] = terrace(h);
  return {
    site: h.site,
    rect: [a[0], c[0], a[1], c[1]] as [number, number, number, number],
  };
});

const RENDER = '#e9e4d6';
const FRAME = '#5b3b22';
const BOARD = '#7b5330';
const BEAM = '#4d3320';
const STONE = '#d3ccc0';
const SHEET = '#8b98a3';
const PANE = '#4a585e';

/** The beer garden's posts and the restaurant terrace's parasols (local x, z of their house). */
const GARDEN_POSTS: [number, number][] = [-3.4, 0.5, 4.4, 8.3].flatMap(
  (x): [number, number][] => [
    [x, -3.4],
    [x, 3.4],
  ],
);

export function hutColliders(
  ground: (x: number, z: number) => number,
): StaticCollider[] {
  const y = (h: House): number => ground(h.site.x, h.site.z) - 2;
  const body = (h: House, height: number): StaticCollider =>
    boxCollider(h.site, [-h.hw, h.hw, -h.hd, h.hd], y(h), height + 2);
  return [
    body(FRONT, 7),
    body(BACK, 5),
    body(DINER, 4),
    boxCollider(GARDEN.site, [-8.6, -4.6, 0.6, 3.6], y(GARDEN), 5),
    ...GARDEN_POSTS.map(([x, z]) =>
      cylinderCollider(GARDEN.site, x, z, y(GARDEN), 0.15, 5),
    ),
  ];
}

/** A low retaining wall of field stone along the terrace's front (and its free ends) down to the slope under it. */
function terraceWall(
  l: Local,
  h: House,
  gy: (x: number, z: number) => number,
  ends: ('w' | 'e')[],
): void {
  const [a, b, c, d] = terrace(h);
  const run = (p: [number, number], q: [number, number]): void => {
    const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3));
    for (let i = 0; i < n; i++) {
      const at = (t: number): [number, number] => [
        p[0] + (q[0] - p[0]) * t,
        p[1] + (q[1] - p[1]) * t,
      ];
      const [u, v] = [at(i / n), at((i + 1) / n)];
      const out = 1.2;
      const [nx, nz] = [
        (q[1] - p[1]) / Math.hypot(q[0] - p[0], q[1] - p[1]),
        -(q[0] - p[0]) / Math.hypot(q[0] - p[0], q[1] - p[1]),
      ];
      const foot = Math.min(
        0,
        gy(u[0] + nx * out, u[1] + nz * out),
        gy(v[0] + nx * out, v[1] + nz * out),
      );
      wallSeg(l, u, v, foot - 0.5, 0.12, 0.45, 'rubble', STONE);
    }
  };
  run(a, b);
  if (ends.includes('e')) run(b, c);
  if (ends.includes('w')) run(d, a);
}

/** A timber rail with X-braced bays between two points at floor level `y`. */
function rail(
  l: Local,
  a: [number, number],
  b: [number, number],
  y: number,
): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.round(len / 1.8));
  const at = (i: number): [number, number] => [
    a[0] + ((b[0] - a[0]) * i) / n,
    a[1] + ((b[1] - a[1]) * i) / n,
  ];
  for (let i = 0; i <= n; i++)
    post(l, ...at(i), y - 0.1, y + 1.02, 0.1, 'timberPost', BEAM);
  wallSeg(l, a, b, y + 0.95, y + 1.05, 0.12, 'timber', BOARD);
  wallSeg(l, a, b, y + 0.12, y + 0.2, 0.08, 'timber', BOARD);
  for (let i = 0; i < n; i++) {
    const [p, q] = [at(i), at(i + 1)];
    strut(
      l,
      [p[0], y + 0.2, p[1]],
      [q[0], y + 0.95, q[1]],
      0.06,
      'timber',
      BOARD,
    );
    strut(
      l,
      [p[0], y + 0.95, p[1]],
      [q[0], y + 0.2, q[1]],
      0.06,
      'timber',
      BOARD,
    );
  }
}

/** The hut's front wing: a field-stone ground floor, a white upper floor with a timber gallery, a grey sheet roof. */
function frontWing(l: Local): void {
  const h = FRONT;
  const { hw, hd } = h;
  const F = 2.9;
  const E = 5.7;
  const R = 7.7;
  l.box('rubble', [-hw, -2, -hd], [hw, F, hd], STONE);
  l.box(
    'render',
    [-hw + 0.12, F, -hd + 0.12],
    [hw - 0.12, E, hd - 0.12],
    RENDER,
  );
  // Ground floor: the door between two pairs of small windows, a lamp over it.
  win(l, h, 'n', -0.6, 0.6, 0, 2.15, { frame: FRAME, door: true });
  for (const a of [-4.4, -2.4, 2.4, 4.4])
    win(l, h, 'n', a - 0.45, a + 0.45, 1.0, 1.95, { frame: FRAME });
  for (const a of [-1.6, 1.6])
    win(l, h, 'w', a - 0.45, a + 0.45, 1.0, 1.95, { frame: FRAME });
  // Upper floor: windows with timber shutters, the gallery along the road side and its door.
  const up: Body = { hw: hw - 0.12, hd: hd - 0.12 };
  for (const a of [-4.5, -2.3, 2.3, 4.5]) {
    win(l, up, 'n', a - 0.5, a + 0.5, F + 0.95, F + 2.15, { frame: FRAME });
    for (const s of [-1, 1])
      fbox(
        l,
        up,
        'n',
        'timber',
        a + s * 0.88 - 0.24,
        a + s * 0.88 + 0.24,
        0.02,
        0.07,
        F + 0.9,
        F + 2.2,
        BOARD,
      );
  }
  win(l, up, 'n', -0.5, 0.5, F + 0.05, F + 2.15, { frame: FRAME, door: true });
  for (const a of [-1.5, 1.5])
    win(l, up, 'w', a - 0.5, a + 0.5, F + 0.95, F + 2.15, { frame: FRAME });
  const G = 1.35;
  l.box('timber', [-hw, F - 0.12, -hd - G], [hw, F + 0.02, -hd], BOARD);
  for (const x of [-hw + 0.15, -2, 2, hw - 0.15]) {
    post(l, x, -hd - G + 0.12, -0.3, F - 0.1, 0.18, 'timberPost', BEAM);
    post(l, x, -hd - G + 0.12, F, E - 0.22, 0.14, 'timberPost', BEAM);
  }
  rail(l, [-hw + 0.1, -hd - G + 0.12], [hw - 0.1, -hd - G + 0.12], F);
  for (const s of [-1, 1])
    rail(l, [s * (hw - 0.1), -hd - G + 0.12], [s * (hw - 0.1), -hd], F);
  // The roof: sheet on both slopes, the front eave out over the gallery; boarded gables.
  const O = 0.5;
  const front = -hd - G - 0.25;
  const slope = (R - E) / hd;
  const plane = (z0: number, y0: number, s: number): void => {
    const pts: V3[] = [
      [-hw - O, y0, z0],
      [hw + O, y0, z0],
      [hw + O, R, 0],
      [-hw - O, R, 0],
    ];
    const uv = (p: V3): [number, number] => [p[0], p[2]];
    l.fan('sheet', pts, SHEET, [0, 1, s * 0.5], uv);
    l.slab(pts, [0, 1, s * 0.5], uv, { soffit: '#6e4c30', fascia: BEAM });
  };
  plane(front, R + slope * 0.62 * front, -1);
  plane(hd + 0.4, E - slope * 0.4, 1);
  for (const s of [-1, 1])
    l.fan(
      'timber',
      [
        [s * (hw - 0.1), E - 0.05, -hd + 0.12],
        [s * (hw - 0.1), E - 0.05, hd - 0.12],
        [s * (hw - 0.1), R - 0.1, 0],
      ],
      BOARD,
      [s, 0, 0],
      (p) => [p[2], p[1]],
    );
  bench(l, -3.4, 0, -hd - 0.5, 0, BOARD);
  bench(l, 3.4, 0, -hd - 0.5, 0, BOARD);
}

/** The hut's back wing: one white storey on a stone base under red tiles, a chimney. */
function backWing(l: Local): void {
  const h = BACK;
  const { hw, hd } = h;
  gabledBox(
    l,
    -hw,
    hw,
    -hd,
    hd,
    2.9,
    5.5,
    { key: 'render', color: RENDER },
    true,
    {
      roofColor: '#b8604a',
    },
  );
  l.box(
    'rubble',
    [-hw - 0.04, -4.4, -hd - 0.04],
    [hw + 0.04, 0.6, hd + 0.04],
    STONE,
  );
  for (const f of ['e', 's'] as const)
    for (const a of [-2.4, 0, 2.4])
      win(l, h, f, a - 0.5, a + 0.5, 1.0, 2.2, { frame: FRAME });
  win(l, h, 'n', 2.2, 3.2, 1.0, 2.2, { frame: FRAME });
  l.box('brick', [1.2, 4, 1.4], [1.9, 6.4, 2.1], '#b5705a');
  l.box('wall', [1.1, 6.4, 1.3], [2.0, 6.5, 2.2], '#c9c4ba');
}

/** The restaurant: a low square house with a glazed timber veranda round its road side, a flat roof with a deep eave. */
function diner(l: Local): void {
  const h = DINER;
  const { hw, hd } = h;
  const E = 3.2;
  l.box('render', [-hw, -4.6, -hd + 2.6], [hw, E, hd], RENDER);
  l.box(
    'rubble',
    [-hw - 0.03, -4.6, -hd - 0.03],
    [hw + 0.03, 0.75, hd + 0.03],
    STONE,
  );
  // The veranda: timber posts, panes between them, a transom.
  const bays = (
    f: 'n' | 'e' | 'w',
    a0: number,
    a1: number,
    n: number,
  ): void => {
    for (let i = 0; i < n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const b = a0 + ((a1 - a0) * (i + 1)) / n;
      fbox(
        l,
        h,
        f,
        'glass',
        a + 0.07,
        b - 0.07,
        -0.12,
        -0.08,
        0.75,
        E - 0.3,
        PANE,
      );
      fbox(
        l,
        h,
        f,
        'timber',
        a + 0.07,
        b - 0.07,
        -0.14,
        -0.02,
        2.15,
        2.23,
        BEAM,
      );
    }
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const c = Math.min(Math.max(a, a0 + 0.08), a1 - 0.08);
      fbox(l, h, f, 'timberPost', c - 0.08, c + 0.08, -0.16, 0, 0.75, E, BEAM);
    }
  };
  bays('n', -hw, hw, 6);
  bays('e', -hd, -hd + 2.6, 2);
  bays('w', -hd, -hd + 2.6, 2);
  l.box(
    'paint',
    [-hw + 0.3, 0.75, -hd + 2.3],
    [hw - 0.3, E, -hd + 2.6],
    '#3a3229',
  );
  for (const a of [-0.4, 2.6])
    win(l, h, 'e', a - 0.6, a + 0.6, 1.0, 2.3, { frame: FRAME });
  for (const a of [-3, 0, 3])
    win(l, h, 's', a - 0.6, a + 0.6, 1.2, 2.3, { frame: FRAME });
  // The roof slab, its board fascia, the flue of the grill.
  const O = 0.7;
  l.box('timber', [-hw - O, E, -hd - O], [hw + O, E + 0.32, hd + O], BOARD);
  flatTop(
    l,
    [
      [-hw - O, -hd - O],
      [hw + O, -hd - O],
      [hw + O, hd + O],
      [-hw - O, hd + O],
    ],
    E + 0.34,
    'roofing',
    '#8e8c87',
  );
  l.box('metal', [2.4, E, 2.2], [2.8, E + 1.8, 2.6], '#9aa0a3');
  l.box('metal', [2.25, E + 1.8, 2.05], [2.95, E + 1.9, 2.75], '#8b9194');
}

/** The beer garden: a paved terrace, tables under a pale translucent roof on timber posts, a boarded bar, a white awning. */
function beerGarden(l: Local): void {
  const { hw, hd } = GARDEN;
  flatTop(l, terrace(GARDEN), 0.05, 'pavers', '#cfc6b8');
  const [nw, ne] = terrace(GARDEN);
  rail(l, [nw[0] + 0.2, nw[1] + 0.25], [ne[0] - 0.2, ne[1] + 0.25], 0.05);
  const eave = 2.6;
  const top = 3.5;
  for (const [x, z] of GARDEN_POSTS)
    post(
      l,
      x,
      z,
      -0.3,
      z < 0 ? eave - 0.1 : top - 0.1,
      0.16,
      'timberPost',
      BEAM,
    );
  for (const [z, y] of [
    [-3.4, eave - 0.1],
    [3.4, top - 0.1],
  ])
    wallSeg(l, [-3.6, z], [8.6, z], y - 0.2, y, 0.12, 'timber', BEAM);
  for (let x = -3.4; x <= 8.4; x += 1.95)
    strut(
      l,
      [x, eave - 0.02, -3.7],
      [x, top - 0.02, 3.7],
      0.09,
      'timber',
      BEAM,
    );
  const roof: V3[] = [
    [-3.8, eave + 0.05, -3.9],
    [hw + 0.1, eave + 0.05, -3.9],
    [hw + 0.1, top + 0.05, 3.9],
    [-3.8, top + 0.05, 3.9],
  ];
  const uv = (p: V3): [number, number] => [p[0], p[2]];
  l.fan('sheet', roof, '#c9d6d8', [0, 1, 0], uv);
  l.slab(roof, [0, 1, 0], uv, { soffit: '#dfe6e4', fascia: BEAM });
  // The bar at the west end: boards, a hatch over a counter, the awning in front of it and over it.
  l.box('timber', [-hw + 0.2, -0.3, 0.6], [-4.6, 2.4, 3.6], BOARD);
  l.box('paint', [-hw + 0.6, 1.05, 0.55], [-5.0, 2.1, 0.62], '#2a211a');
  l.box('timber', [-hw + 0.5, 0.98, 0.2], [-4.9, 1.05, 0.62], BEAM);
  const aw: V3[] = [
    [-hw, 2.5, -2.2],
    [-3.9, 2.5, -2.2],
    [-3.9, 2.95, 3.8],
    [-hw, 2.95, 3.8],
  ];
  l.fan('paint', aw, '#f1efe8', [0, 1, 0], uv);
  l.slab(aw, [0, 1, 0], uv, {
    under: 0.05,
    soffit: '#dcd9d0',
    fascia: '#e8e5dc',
  });
  for (const x of [-hw + 0.15, -4.05])
    post(l, x, -2.05, 0, 2.5, 0.07, 'metal', '#b9bdbf');
  for (const x of [-1.6, 2.4, 6.4])
    for (const z of [-1.7, 1.5]) picnicTable(l, x, 0.05, z, 0);
  // The wall behind the terrace.
  wallSeg(l, [-hw, hd + 4], [hw + 1, hd + 4], -0.4, 0.7, 0.4, 'rubble', STONE);
}

export function buildFinishHuts(
  at: (site: Site, tile: string) => Local,
  ground: (x: number, z: number) => number,
): void {
  const models: [House, (l: Local) => void, ('w' | 'e')[]][] = [
    [FRONT, frontWing, ['w']],
    [BACK, backWing, []],
    [DINER, diner, ['e']],
    [GARDEN, beerGarden, ['w', 'e']],
  ];
  for (const [h, build, ends] of models) {
    const l = at(h.site, 'finish-huts');
    build(l);
    terraceWall(
      l,
      h,
      (x, z) => {
        const [wx, wz] = toWorld(h.site, x, z);
        return ground(wx, wz) - l.baseY;
      },
      ends,
    );
  }
}
