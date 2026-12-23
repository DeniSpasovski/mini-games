import type { StaticCollider } from '../../../physics/types';
import type { PadDef } from '../../shared/types';
import { boxCollider, gabledBox, type Local, type V3 } from './common';
import { picnicTable, post, strut, wallSeg } from './park';
import { toWorld, type Area, type Site } from './sites';
import { fbox, win, type Body } from './start-towers';

/**
 * The small houses of the park at the finish, one-off models in place of the baked boxes: the five timber stalls by the paved
 * path to the cable car (OSM ways 1489758545-49; dark red roofs in the aerial), the garden restaurant beside the side
 * road (1454606464, with outdoor seating next to it), the hut in the wood behind it (1489927883) and the bus stop's roof
 * between the car parks. Footprints from OSM,
 * roof colours from the aerial, facades our own guess. Generic: no lettering. Local +z = the front.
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
/** The bus stop on the strip between the two car parks (way tagged as a roof), open to the upper one. */
const STOP = hut(3922, 493.1, -337.7, 8.3, 2.1, 0.515, [497, -345]);
const ALL = [...STALLS, INN, HUT, STOP];

export const PARK_HOUSE_IDS: ReadonlySet<number> = new Set(
  ALL.map((h) => h.id),
);
/** The inn's garden in front of its porch (local z past the front wall, m). */
const GARDEN = 6;
export const PARK_HOUSE_AREAS: Area[] = ALL.map((h) => ({
  site: h.site,
  rect: [
    -h.hw - 0.8,
    h.hw + 0.8,
    -h.hd - 0.8,
    h.hd + (h === INN ? GARDEN : 1.6),
  ],
}));
/** The inn and its garden on one level, a little over the land (the bus stop stands on the car parks' own strip). */
export const PARK_HOUSE_PADS: PadDef[] = ALL.filter((h) => h !== STOP).map(
  (h) => ({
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
  }),
);

export const parkHouseColliders = (
  ground: (x: number, z: number) => number,
): StaticCollider[] =>
  ALL.map((h) =>
    boxCollider(
      h.site,
      // (the bus stop: its back wall)
      [-h.hw, h.hw, -h.hd, h === STOP ? -h.hd + 0.15 : h.hd],
      ground(h.site.x, h.site.z) - 1,
      4.5,
    ),
  );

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
function hipped(
  l: Local,
  hw: number,
  hd: number,
  y0: number,
  y1: number,
  color: string,
): void {
  const r = Math.max(0, hw - hd);
  const q = Math.max(0, hd - hw);
  const A: V3 = [-r, y1, -q];
  const B: V3 = [r, y1, q];
  const c: V3[] = [
    [-hw, y0, -hd],
    [hw, y0, -hd],
    [hw, y0, hd],
    [-hw, y0, hd],
  ];
  const k = (y1 - y0) / Math.min(hw, hd);
  const face = (pts: V3[], n: V3): void => {
    const uv = (p: V3): [number, number] =>
      n[0] === 0 ? [p[0], p[2] * 1.1] : [p[2], p[0] * 1.1];
    l.fan('sheet', pts, color, n, uv);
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

/** The garden restaurant: a low white house under pale tiles, a timber porch along its front, tables and a rail before it. */
function inn(l: Local): void {
  const { hw, hd } = INN;
  const WALL = '#e4dccb';
  gabledBox(
    l,
    -hw,
    hw,
    -hd,
    hd - 1.8,
    2.7,
    4.7,
    { key: 'render', color: WALL },
    false,
    {
      roofColor: '#a08672',
    },
  );
  const front: Body = { hw, hd: hd - 1.8 };
  l.box(
    'rubble',
    [-hw - 0.04, -1.2, -hd - 0.04],
    [hw + 0.04, 0.55, hd - 1.76],
    '#cfc6b6',
  );
  win(l, front, 's', -0.55, 0.55, 0.1, 2.15, { frame: BEAM, door: true });
  for (const a of [-3.9, -2.2, 2.2, 3.9])
    win(l, front, 's', a - 0.55, a + 0.55, 0.85, 2.05, { frame: BEAM });
  for (const f of ['e', 'w'] as const)
    for (const a of [-2.4, 0.4])
      win(l, { hw, hd }, f, a - 0.5, a + 0.5, 0.95, 2.05, { frame: BEAM });
  // The porch: posts, a lean-to roof off the eave, a floor of pavers.
  const z0 = hd - 1.8;
  const z1 = hd + 1.2;
  l.box('pavers', [-hw, -0.6, z0], [hw, 0.09, z1], '#c4b7a4');
  for (let i = 0; i <= 4; i++) {
    const x = -hw + 0.12 + ((2 * hw - 0.24) * i) / 4;
    post(l, x, z1 - 0.12, 0, 2.2, 0.15, 'timberPost', BEAM);
  }
  wallSeg(
    l,
    [-hw, z1 - 0.12],
    [hw, z1 - 0.12],
    2.1,
    2.26,
    0.14,
    'timber',
    BEAM,
  );
  const lean: V3[] = [
    [-hw - 0.3, 2.28, z1 + 0.3],
    [hw + 0.3, 2.28, z1 + 0.3],
    [hw + 0.3, 2.78, z0 + 0.02],
    [-hw - 0.3, 2.78, z0 + 0.02],
  ];
  const uv = (p: V3): [number, number] => [p[0], p[2]];
  l.fan('sheet', lean, '#8d5a45', [0, 1, 0.15], uv);
  l.slab(lean, [0, 1, 0.15], uv, { soffit: '#6b4c33', fascia: BEAM });
  for (const x of [-3.8, -0.7, 2.5]) picnicTable(l, x, 0.02, hd + 3.4, 0);
  for (const [a, b] of [
    [-hw, -1.2],
    // (short of the side road's bank)
    [1.2, hw - 1.6],
  ]) {
    const n = Math.max(1, Math.round((b - a) / 2));
    for (let i = 0; i <= n; i++)
      post(
        l,
        a + ((b - a) * i) / n,
        hd + 5.4,
        -0.4,
        0.95,
        0.1,
        'timberPost',
        BEAM,
      );
    for (const y of [0.45, 0.85])
      wallSeg(
        l,
        [a, hd + 5.4],
        [b, hd + 5.4],
        y,
        y + 0.09,
        0.06,
        'timber',
        WOODS[1],
      );
  }
  l.box('brick', [2.4, 3.6, -1.9], [2.95, 5.2, -1.35], '#a86a52');
}

/** The bus stop: a steel frame under a flat roof with a deep edge, a low panelled back behind the seats, a timetable and a stop sign. */
function busStop(l: Local, gy: (x: number, z: number) => number): void {
  const { hw, hd } = STOP;
  const STEEL = '#5d6569';
  const H = 2.45;
  const y = Math.max(gy(-hw, hd), gy(hw, hd), gy(0, 0)) + 0.06;
  l.box('concrete', [-hw, y - 0.9, -hd], [hw, y, hd], '#b9b4a9');
  for (const x of [-hw + 0.15, -hw / 3, hw / 3, hw - 0.15]) {
    post(l, x, -hd + 0.12, y, y + H, 0.09, 'metal', STEEL);
    post(l, x, hd - 0.25, y, y + H, 0.09, 'metal', STEEL);
  }
  const back: Body = { hw: hw - 0.15, hd: hd - 0.12 };
  for (let k = 0; k < 6; k++) {
    const a0 = -back.hw + (k * 2 * back.hw) / 6;
    const a1 = a0 + (2 * back.hw) / 6;
    // (painted sheet panels, open above them)
    fbox(
      l,
      back,
      'n',
      'paint',
      a0 + 0.04,
      a1 - 0.04,
      -0.015,
      0.015,
      y + 0.3,
      y + 1.3,
      '#a9b0a6',
    );
    fbox(
      l,
      back,
      'n',
      'metal',
      a0 - 0.02,
      a0 + 0.02,
      -0.02,
      0.02,
      y,
      y + 1.35,
      STEEL,
    );
  }
  for (const h of [0.26, 1.3])
    fbox(
      l,
      back,
      'n',
      'metal',
      -back.hw,
      back.hw,
      -0.02,
      0.02,
      y + h,
      y + h + 0.05,
      STEEL,
    );
  l.box(
    'paint',
    [-hw - 0.2, y + H, -hd - 0.25],
    [hw + 0.2, y + H + 0.24, hd + 0.35],
    '#cfd2cf',
  );
  l.box(
    'roofing',
    [-hw - 0.15, y + H + 0.24, -hd - 0.2],
    [hw + 0.15, y + H + 0.26, hd + 0.3],
    '#8d8b85',
  );
  l.box(
    'timber',
    [-2.4, y + 0.42, -hd + 0.3],
    [2.4, y + 0.47, -hd + 0.72],
    WOODS[0],
  );
  for (const x of [-2.2, 0, 2.2])
    l.box(
      'metal',
      [x - 0.03, y, -hd + 0.36],
      [x + 0.03, y + 0.42, -hd + 0.66],
      STEEL,
    );
  l.box(
    'paint',
    [hw - 0.8, y + 1.2, -hd + 0.15],
    [hw - 0.12, y + 1.95, -hd + 0.18],
    '#e6e6df',
  );
  // The stop's sign on its own pole at the kerb: blue, a white panel in it.
  const sx = hw + 1.4;
  const sy = gy(sx, hd);
  post(l, sx, hd, sy - 0.4, sy + 2.7, 0.06, 'metal', '#8f9498');
  l.box(
    'paint',
    [sx - 0.26, sy + 2.05, hd + 0.03],
    [sx + 0.26, sy + 2.7, hd + 0.05],
    '#1d4fa3',
  );
  l.box(
    'paint',
    [sx - 0.18, sy + 2.2, hd + 0.05],
    [sx + 0.18, sy + 2.56, hd + 0.056],
    '#ecece6',
  );
}

export function buildParkHouses(
  at: (site: Site, tile: string) => Local,
  ground: (x: number, z: number) => number,
): void {
  const stop = at(STOP.site, 'bus-stop');
  busStop(stop, (x, z) => ground(...toWorld(STOP.site, x, z)) - stop.baseY);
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
