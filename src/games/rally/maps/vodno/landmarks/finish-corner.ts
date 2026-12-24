import type { StaticCollider } from '../../../physics/types';
import type { PadDef } from '../../shared/types';
import {
  boxCollider,
  cylinderCollider,
  placeAt,
  type Local,
  type V2,
  type V3,
} from './common';
import { parkingSign, post } from './park';
import { inPolygon, type Area, type Site } from './sites';

/**
 * The corner between the stage road and the side road just before the finish, from the owner's photo: the junction's asphalt
 * runs out to an old concrete kerb between the car park and the side road, a mown strip behind it with the boards on it (a
 * parking sign, a white board, a lamp on a concrete pole, a red and cream board, a board end-on, a timber map board under
 * a little green roof at the corner), then tall conifers. Generic boards: bars for the lines of text, no lettering. World x, z.
 */
/** The kerb line, from the car park's own kerb to the side road's edge. */
const KERB: V2[] = [
  [571.6, -339.8],
  [574, -339.35],
  [577, -339.25],
  [581, -339.35],
  [585, -339.45],
  [589, -339.5],
  [592, -339.65],
  [594, -340.2],
  [595.4, -341.5],
  [596.1, -343.4],
  [596.4, -346],
];
/** The paving's other side: in under the stage road's edge and the side road's. */
const UNDER: V2[] = [
  [598.2, -346],
  [598.8, -342.5],
  [599.6, -338.5],
  [600.6, -334.6],
  [599.4, -332.6],
  [594, -333.4],
  [588.7, -334.4],
  [583, -334.9],
  [578.7, -335.1],
  [573.4, -335],
];
/** The junction's paving past the ribbons (`NetworkDef.pavedLots`), run in under the kerb's stones (they cut its bends;
 * along the side road the land behind stands over it: there it ends at the kerb). */
export const FINISH_CORNER_PAVING: number[] = [
  ...KERB.map(([x, z], i): V2 => {
    if (i > KERB.length - 3) return [x, z];
    const p = KERB[Math.max(0, i - 1)];
    const q = KERB[Math.min(KERB.length - 1, i + 1)];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [x + ((q[1] - p[1]) / len) * 0.1, z - ((q[0] - p[0]) / len) * 0.1];
  }),
  ...UNDER,
].flat();

/** The back of the mown strip, from the side road to the car park. */
const BACK: V2[] = [
  [595.6, -348],
  [593.6, -344.6],
  [590.5, -343.2],
  [585, -342.9],
  [579, -342.7],
  [574, -342.9],
  [570.2, -343.2],
];
/** The mown strip (`MapDef.terrain.lawns`). */
export const FINISH_CORNER_LAWN = {
  pts: [...KERB, ...BACK].flat(),
  wet: 0.55,
};
/** Paving and strip levelled with the road along them. */
export const FINISH_CORNER_PAD: PadDef = {
  name: 'finish_corner',
  polygon: [...UNDER, ...BACK].flat(),
  blend: 5,
  bend: true,
  frontage: [
    558.8, -331.5, 568.7, -332.6, 578.7, -332.9, 588.7, -332.2, 598.6, -330.6,
  ],
  lift: 0,
};

const O: Site = { x: 585, z: -341, yaw: 0 };
export const FINISH_CORNER_AREAS: Area[] = [
  {
    site: O,
    poly: [...UNDER, ...BACK].map(([x, z]): V2 => [x - O.x, z - O.z]),
  },
];
const paving = [...KERB, ...UNDER];
export const onFinishCorner = (x: number, z: number): boolean =>
  x > 571 && x < 601 && z > -347 && z < -332 && inPolygon(paving, x, z);

/** Where the boards face: drivers coming up to the junction. */
const facing = (x: number, z: number, to: V2 = [601, -327]): number =>
  Math.atan2(to[0] - x, to[1] - z);
const P_SIGN: V2 = [585.4, -340.9];
const WHITE_BOARD: V2 = [588.9, -341.1];
const LAMP: V2 = [591.2, -340.9];
const RED_BOARD: V2 = [592.6, -342];
const SIDE_BOARD: V2 = [594.2, -342.6];
const MAP_BOARD: V2 = [595, -343.9];

/** The conifers behind the strip and the broadleaf trees between them (asset, world x, z, scale). */
export const FINISH_CORNER_TREES: [string, number, number, number][] = [
  ['black_pine', 570.5, -347.5, 1.5],
  ['pine_tree', 575.2, -346.2, 1.6],
  ['hedge_cypress', 579.2, -345.2, 1.45],
  ['hedge_cypress', 582.6, -346.3, 1.6],
  ['hedge_cypress', 585.6, -345.1, 1.35],
  ['locust_tree', 588.9, -346.4, 1],
  ['walnut_tree', 591.6, -347.6, 0.9],
  ['tall_black_pine', 587.2, -350.5, 1],
  ['tall_black_pine', 592.2, -352.5, 1.1],
  // (the dense tall stand behind them)
  ['pine_tree', 566.5, -351.5, 1.6],
  ['hedge_cypress', 573.2, -349.8, 1.7],
  ['tall_black_pine', 577.8, -350.6, 1.15],
  ['hedge_cypress', 582.2, -350.2, 1.75],
  ['black_pine', 583.6, -355, 1.7],
  ['pine_tree', 575, -355.4, 1.7],
  ['tall_black_pine', 568.6, -357, 1.2],
  ['black_pine', 589.6, -357.4, 1.5],
  ['bush', 577.4, -344.6, 0.8],
  ['juniper', 581, -344.4, 1],
  ['bush', 584.2, -344.3, 0.9],
  ['scrub_bush', 587.4, -344.8, 0.9],
  ['bush', 590.4, -345.3, 0.7],
];

export function finishCornerColliders(
  ground: (x: number, z: number) => number,
): StaticCollider[] {
  const at = ([x, z]: V2, r: number, h: number): StaticCollider =>
    cylinderCollider({ x, z, yaw: 0 }, 0, 0, ground(x, z) - 0.4, r, h);
  const board = ([x, z]: V2, hw: number): StaticCollider =>
    boxCollider(
      { x, z, yaw: -facing(x, z) },
      [-hw, hw, -0.08, 0.08],
      ground(x, z) - 0.4,
      3,
    );
  return [
    at(P_SIGN, 0.06, 3),
    at(LAMP, 0.12, 5.2),
    board(WHITE_BOARD, 0.7),
    board(RED_BOARD, 0.95),
    at(SIDE_BOARD, 0.15, 3),
    at(MAP_BOARD, 0.5, 2.8),
  ];
}

const KERB_W = 0.2;
const KERB_H = 0.1;
const DARK = '#4c4038';
const PALE = '#e9e7de';
const RED = '#8e2a26';

export function buildFinishCorner(
  at: (site: Site, tile: string) => Local,
  ground: (x: number, z: number) => number,
): void {
  const l = at(O, 'finish-corner');
  const L = (x: number, z: number, h: number): V3 => [
    x - O.x,
    ground(x, z) - l.baseY + h,
    z - O.z,
  ];
  kerb(l, L);
  const on = ([x, z]: V2, to?: V2) => {
    const [lx, y, lz] = L(x, z, 0);
    return { lx, y, lz, yaw: facing(x, z, to) };
  };
  {
    const p = on(P_SIGN);
    parkingSign(l, p.lx, p.y, p.lz, p.yaw);
  }
  // The tall white board: a blue heading in two lines, small print and an arrow under it.
  {
    const p = on(WHITE_BOARD);
    const m = placeAt(p.lx, p.y, p.lz, p.yaw + 0.12);
    for (const s of [-0.55, 0.55])
      l.box('metal', [s - 0.03, -0.4, -0.03], [s + 0.03, 3.2, 0.03], DARK, m);
    l.box('paint', [-0.68, 1.55, 0.03], [0.68, 3.4, 0.06], PALE, m);
    const bar = (x0: number, x1: number, y0: number, y1: number, c: string) =>
      l.box('paint', [x0, y0, 0.06], [x1, y1, 0.066], c, m);
    bar(-0.45, 0.45, 2.98, 3.2, '#2b4f9c');
    bar(-0.52, 0.5, 2.66, 2.88, '#2b4f9c');
    bar(-0.5, -0.1, 2.34, 2.52, '#5b6f96');
    bar(0, 0.5, 2.34, 2.52, '#5b6f96');
    bar(-0.42, 0.2, 2.08, 2.2, '#2b4f9c');
    bar(-0.5, 0.52, 1.72, 1.94, '#7f8da6');
  }
  // The red and cream board on two white posts.
  {
    const p = on(RED_BOARD);
    const m = placeAt(p.lx, p.y, p.lz, p.yaw);
    for (const s of [-0.88, 0.88])
      l.box(
        'metal',
        [s - 0.035, -0.4, -0.035],
        [s + 0.035, 2.5, 0.035],
        PALE,
        m,
      );
    l.box('paint', [-0.98, 1.1, 0.04], [0.98, 2.55, 0.07], '#e6dfcf', m);
    const bar = (x0: number, x1: number, y0: number, y1: number, c: string) =>
      l.box('paint', [x0, y0, 0.07], [x1, y1, 0.076], c, m);
    bar(-0.98, 0.98, 2.24, 2.55, RED);
    bar(-0.98, 0.98, 1.1, 1.27, RED);
    for (const [x0, x1] of [
      [-0.7, -0.05],
      [0.08, 0.72],
    ])
      l.box('paint', [x0, 2.32, 0.076], [x1, 2.47, 0.08], PALE, m);
    bar(-0.72, -0.18, 1.88, 2.05, RED);
    bar(-0.04, 0.74, 1.88, 2.05, RED);
    bar(-0.3, 0.32, 1.56, 1.73, RED);
  }
  // A white board end-on to the road, facing the side road's traffic.
  {
    const p = on(SIDE_BOARD, [604, -345]);
    const m = placeAt(p.lx, p.y, p.lz, p.yaw);
    for (const s of [-0.5, 0.5])
      l.box('metal', [s - 0.03, -0.4, -0.03], [s + 0.03, 3, 0.03], DARK, m);
    l.box('paint', [-0.6, 1.5, 0.03], [0.6, 3.05, 0.06], PALE, m);
    l.box('paint', [-0.5, 2.1, 0.06], [0.5, 2.9, 0.066], '#b9c4a4', m);
    l.box('paint', [-0.5, 1.7, 0.06], [0.3, 1.85, 0.066], '#6d7467', m);
  }
  {
    const p = on(MAP_BOARD);
    mapBoard(l, p.lx, p.y, p.lz, p.yaw);
  }
  // The lamp: a slim round-edged concrete pole, a grey globe on a short neck.
  {
    const [x, y, z] = L(...LAMP, 0);
    post(l, x, z, y - 0.4, y + 4.5, 0.17, 'concrete', '#c6c2b8');
    post(l, x, z, y + 4.5, y + 4.66, 0.09, 'metal', '#8f9498');
    const m = placeAt(x, y, z, facing(...LAMP));
    l.box('metal', [-0.17, 4.64, -0.17], [0.17, 4.72, 0.22], '#7f868a', m);
    l.box('paint', [-0.14, 4.56, -0.12], [0.14, 4.64, 0.2], '#dcdcd4', m);
  }
}

/** A timber map board `w` m wide: two square posts, a boarded panel, a little green pitched roof. Its face towards `yaw`. */
export function mapBoard(
  l: Local,
  x: number,
  y: number,
  z: number,
  yaw: number,
  w = 1,
): void {
  const m = placeAt(x, y, z, yaw);
  const h = w / 2;
  for (const s of [-h, h])
    l.box(
      'timberPost',
      [s - 0.06, -0.4, -0.06],
      [s + 0.06, 2.2, 0.06],
      '#6b4a30',
      m,
    );
  l.box(
    'timber',
    [-h + 0.06, 0.75, -0.05],
    [h - 0.06, 2.1, 0.03],
    '#7d5636',
    m,
  );
  l.box('paint', [-h + 0.14, 0.95, 0.03], [h - 0.14, 2.0, 0.035], '#c9c6ae', m);
  for (const s of [1, -1]) {
    const pts: V3[] = [
      [-h - 0.22, 2.16, s * 0.42],
      [h + 0.22, 2.16, s * 0.42],
      [h + 0.22, 2.5, 0],
      [-h - 0.22, 2.5, 0],
    ];
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const q = pts.map(([px, py, pz]): V3 => [
      x + px * cs + pz * sn,
      y + py,
      z - px * sn + pz * cs,
    ]);
    const n: V3 = [s * 0.63 * sn, 0.78, s * 0.63 * cs];
    const uv = (p: V3): V2 => [p[0] + p[2], p[1]];
    l.fan('sheet', q, '#3f6b45', n, uv);
    l.slab(q, n, uv, { soffit: '#5b4028', fascia: '#38573c' });
  }
}

/** The old concrete kerb: 1 m stones, each a little up or down and worn to its own grey. */
function kerb(l: Local, L: (x: number, z: number, h: number) => V3): void {
  const pts: V2[] = [];
  let rest = 0;
  for (let i = 0; i + 1 < KERB.length; i++) {
    const [a, b] = [KERB[i], KERB[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let s = rest;
    for (; s < len; s += 1)
      pts.push([
        a[0] + ((b[0] - a[0]) * s) / len,
        a[1] + ((b[1] - a[1]) * s) / len,
      ]);
    rest = s - len;
  }
  pts.push(KERB[KERB.length - 1]);
  // (the back edge on each point's own normal: no wedge between two stones round the bend)
  const back = pts.map(([x, z], i): V2 => {
    const p = pts[Math.max(0, i - 1)];
    const q = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [
      x + ((q[1] - p[1]) / len) * KERB_W,
      z - ((q[0] - p[0]) / len) * KERB_W,
    ];
  });
  for (let i = 0; i + 1 < pts.length; i++) {
    const u = ((i * 7919) % 97) / 97;
    const h = KERB_H + (u - 0.5) * 0.03;
    const v = Math.round(168 + 34 * (((i * 31) % 17) / 17));
    const color = `rgb(${v},${v - 5},${v - 16})`;
    const [a, b, ab, bb] = [pts[i], pts[i + 1], back[i], back[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: V3 = [-(b[1] - a[1]) / len, 0, (b[0] - a[0]) / len];
    l.fan(
      'concrete',
      [L(...a, h), L(...b, h), L(...bb, h), L(...ab, h)],
      color,
      [0, 1, 0],
      (p) => [p[0], p[2]],
    );
    const uv = (p: V3): V2 => [p[0] + p[2], p[1]];
    l.fan(
      'concrete',
      [L(...a, -0.15), L(...b, -0.15), L(...b, h), L(...a, h)],
      color,
      n,
      uv,
    );
    l.fan(
      'concrete',
      [L(...ab, -0.15), L(...bb, -0.15), L(...bb, h), L(...ab, h)],
      color,
      [-n[0], 0, -n[2]],
      uv,
    );
  }
}
