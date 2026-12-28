import { CylinderGeometry, Matrix4, Vector2, type Group } from 'three';
import type { World } from '../../../world/world';
import type { TerrainSampler } from '../../../world/heightfield';
import {
  buildFarm,
  gutter,
  hipRoof,
  onWall,
  pane,
  shell,
  windowOn,
  type Side,
  type Site,
} from '../../ajvatovci/farms/build';
import { fitOf, inside } from '../../ajvatovci/farms';
import { Local, type V3 } from '../../ajvatovci/hilltop/build/shapes';
import { Bucket, Frame } from '../../ajvatovci/start-row/build/kit';
import {
  meshFence,
  powerPole,
  powerWires,
} from '../../ajvatovci/start-row/build/props';
import {
  BUS_SIGN,
  CANOPY,
  CONTAINERS,
  FENCES,
  FENCE_T,
  GREEN,
  GREEN_PATHS,
  HOUSES,
  LAYBY,
  MAIN_YAW,
  PARKING,
  POLE_LINES,
  SHELTER,
  SHOP_WALK,
  STREET_END,
  streetAt,
  YARD,
  type House,
  type P,
  type Pole,
} from './layout';

/**
 * Geometry of Ginovci's start (layout.ts) in the start row's kit: the houses (the village farms' builders), the shop,
 * the poles with their wires, the bus stop, the containers, the yards. The panels of the street's fences, the trees and
 * the tunnels are rally assets (index.ts).
 */

type Lift = (x: number, z: number) => number;

/** Height of the wires' arm on a concrete pole (props.ts `powerPole`) and on the wooden asset (assets/builders/power.ts). */
const WOOD_LIFT = 9.7 - 0.2 - 8.85;
const EAVE_WIRE = 8;

const tile = (x: number, z: number) =>
  `${Math.floor(x / 128)},${Math.floor(z / 128)}`;
const v2 = (p: P[]) => p.map(([x, z]) => new Vector2(x, z));

/** A structure's own frame: x along it (yaw as three.js turns it), y up from the ground at its middle. */
function place(bucket: Bucket, x: number, z: number, yaw: number, y: number) {
  return new Local(bucket, tile(x, z), { x, z, yaw: -yaw }, y);
}

/** One sagging cable as crossed ribbons, visible from any side. */
function cable(f: Frame, a: V3, b: V3, sag: number, w = 0.014): void {
  const n = 6;
  const at = (k: number): V3 => [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k - 4 * sag * k * (1 - k),
    a[2] + (b[2] - a[2]) * k,
  ];
  const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
  const nx = (-(b[2] - a[2]) / l) * w;
  const nz = ((b[0] - a[0]) / l) * w;
  for (let i = 0; i < n; i++) {
    const p = at(i / n);
    const q = at((i + 1) / n);
    for (const s of [1, -1])
      f.quad(
        'metal',
        [p[0] - nx * s, p[1], p[2] - nz * s],
        [q[0] - nx * s, q[1], q[2] - nz * s],
        [q[0] + nx * s, q[1], q[2] + nz * s],
        [p[0] + nx * s, p[1], p[2] + nz * s],
        '#2b2d30',
      );
    for (const s of [1, -1])
      f.quad(
        'metal',
        [p[0], p[1] - w * s, p[2]],
        [q[0], q[1] - w * s, q[2]],
        [q[0], q[1] + w * s, q[2]],
        [p[0], p[1] + w * s, p[2]],
        '#2b2d30',
      );
  }
}

/** Concrete stairs up the front wall to a door on the first floor, with a landing and an iron railing. */
function outsideStairs(l: Local, { b, front, stairs }: House, site: Site) {
  const s: Side = { axis: 'z', sign: front };
  const end = stairs! * (b.w / 2);
  const top = 0.6 + (b.h - 0.6) / 2;
  const n = Math.round(top / 0.18);
  const run = 0.27;
  const wide = 1.15;
  /** Along the wall from its end towards the middle. */
  const u = (d: number) => end - stairs! * d;
  const span = (d0: number, d1: number): [number, number] => {
    const [p, q] = [u(d0), u(d1)];
    return [Math.min(p, q), Math.max(p, q)];
  };
  const land = 1.5;
  const foot = Math.min(0, site.ground(u(land + n * run), 0)) - 0.4;
  // The landing at the wall's end on two piers, the flight down along the wall.
  onWall(
    l,
    b,
    s,
    'wall',
    span(0, land),
    [top - 0.18, top],
    [0, wide],
    '#c3bfb5',
  );
  onWall(
    l,
    b,
    s,
    'render',
    span(0, 0.25),
    [foot, top - 0.18],
    [0.1, wide],
    '#d8d3c7',
  );
  for (let i = 0; i < n; i++) {
    const y1 = top - (i + 1) * (top / n) + 0.02;
    onWall(
      l,
      b,
      s,
      'wall',
      span(land + i * run, land + (i + 1) * run + 0.02),
      [Math.max(foot, y1 - 0.42), Math.max(y1, 0.02)],
      [0.02, wide],
      '#bdb9af',
    );
  }
  onWall(
    l,
    b,
    s,
    'paint',
    span(0.35, 1.25),
    [top, top + 2.05],
    [0, 0.06],
    '#6b4a32',
  );
  // Railing: posts every fourth step, a hand rail stepping with them.
  const rail = '#2b2e31';
  const post = (d: number, y: number) =>
    onWall(
      l,
      b,
      s,
      'metal',
      span(d - 0.02, d + 0.02),
      [y, y + 0.95],
      [wide - 0.08, wide - 0.04],
      rail,
    );
  for (let d = 0.04; d < land; d += 0.18) post(d, top);
  onWall(
    l,
    b,
    s,
    'metal',
    span(0, land),
    [top + 0.92, top + 0.97],
    [wide - 0.09, wide - 0.03],
    rail,
  );
  for (let i = 0; i < n - 1; i++) {
    const y = top - (i + 1) * (top / n);
    const d = land + (i + 0.5) * run;
    post(d, y);
    onWall(
      l,
      b,
      s,
      'metal',
      span(d - run / 2, d + run / 2),
      [y + 0.92, y + 0.97 + top / n],
      [wide - 0.09, wide - 0.03],
      rail,
    );
  }
}

/** The village shop: one floor under a big tiled roof, a porch on posts along the front, posters in its windows. */
function shop(l: Local, { b, m, front }: House, site: Site): void {
  const h = b.h;
  const s: Side = { axis: 'z', sign: front };
  const D = b.d / 2;
  const y0 = 0.35;
  shell(l, b, 'render', m.walls, y0, h, site.foot);
  const free = site.free;
  const frame = '#f1f0ec';
  // Front: the door between two wide windows, posters on the glass.
  for (const u of [-6.4, -2.6, 5.2]) {
    windowOn(l, b, s, u, 1.75, 2.5, 1.5, { frame, free });
    for (const [k, w, c] of [
      [-0.62, 1.1, '#a98fc6'],
      [0.62, 1.1, '#b7a2d0'],
    ] as const) {
      onWall(
        l,
        b,
        s,
        'paint',
        [u + k - w / 2, u + k + w / 2],
        [1.06, 2.1],
        [0.05, 0.068],
        c,
      );
      onWall(
        l,
        b,
        s,
        'paint',
        [u + k - w / 2 + 0.1, u + k + w / 2 - 0.1],
        [1.55, 1.95],
        [0.05, 0.072],
        '#f4f1f7',
      );
    }
  }
  onWall(l, b, s, 'paint', [0.55, 2.65], [y0, 2.6], [0, 0.07], '#e9e8e4');
  for (const u of [1.1, 2.1])
    pane(l, b, s, [u - 0.42, u + 0.42], [y0 + 0.35, 2.4], 0.085);
  for (const [axis, sign, us] of [
    ['z', -front, [-7, -2.5, 2.5, 7]],
    ['x', 1, [-3, 2.5]],
    ['x', -1, [-3, 2.5]],
  ] as const)
    for (const u of us)
      windowOn(l, b, { axis, sign }, u, 2.2, 1.2, 1.1, { frame, free });
  const yE = hipRoof(l, b, h, 0.36, 0.7, m.roof, 'tiles');
  for (const k of [1, -1]) gutter(l, b, k * (D + 0.7), yE, free);
  // The porch: a slab, a lean-to of the same tiles on white posts, the board on its eave.
  const [x0, x1] = [-8.6, 8];
  const deep = 2.6;
  const z = (o: number) => front * (D + o);
  onWall(
    l,
    b,
    s,
    'wall',
    [x0, x1],
    [site.foot, y0 - 0.04],
    [0, deep],
    '#b8b4aa',
  );
  l.roof(
    [
      [x0 - 0.3, 2.62, z(deep + 0.3)],
      [x1 + 0.3, 2.62, z(deep + 0.3)],
      [x1 + 0.3, 3.18, z(0)],
      [x0 - 0.3, 3.18, z(0)],
    ],
    { color: m.roof, trim: [0, 1, 3], soffit: '#cfcac0' },
  );
  onWall(
    l,
    b,
    s,
    'paint',
    [x0, x1],
    [2.36, 2.54],
    [deep - 0.2, deep - 0.04],
    '#e4e0d6',
  );
  for (let i = 0; i < 6; i++) {
    const u = x0 + 0.1 + ((x1 - x0 - 0.2) * i) / 5;
    onWall(
      l,
      b,
      s,
      'paint',
      [u - 0.09, u + 0.09],
      [y0 - 0.04, 2.36],
      [deep - 0.21, deep - 0.03],
      '#ece9e1',
    );
  }
  const [s0, s1, w0, w1] = [-1.2, 4, 2.66, 3.5];
  onWall(
    l,
    b,
    s,
    'metal',
    [s0, s1],
    [w0, w1],
    [deep + 0.32, deep + 0.38],
    '#5b5f63',
  );
  l.fan(
    'marketSign',
    [
      [s0, w0, z(deep + 0.395)],
      [s1, w0, z(deep + 0.395)],
      [s1, w1, z(deep + 0.395)],
      [s0, w1, z(deep + 0.395)],
    ],
    '#ffffff',
    [0, 0, front],
    (p) => [
      front > 0 ? (p[0] - s0) / (s1 - s0) : (s1 - p[0]) / (s1 - s0),
      (p[1] - w0) / (w1 - w0),
    ],
  );
  // On the porch: a drinks fridge, crates, a gas-bottle cage.
  onWall(l, b, s, 'paint', [3, 3.75], [y0, y0 + 1.95], [0.1, 0.8], '#b9262b');
  pane(l, b, s, [3.07, 3.68], [y0 + 0.2, y0 + 1.65], 0.81);
  for (const [u, y, c] of [
    [7, 0, '#c9a234'],
    [7, 0.28, '#3d6fa8'],
    [7.5, 0, '#a83a30'],
    [7.5, 0.28, '#c9a234'],
    [7, 0.56, '#a83a30'],
  ] as const)
    onWall(
      l,
      b,
      s,
      'paint',
      [u - 0.22, u + 0.22],
      [y0 + y, y0 + y + 0.26],
      [0.2, 0.55],
      c,
    );
  onWall(
    l,
    b,
    s,
    'metal',
    [-4.75, -4.05],
    [y0, y0 + 1.3],
    [0.12, 0.62],
    '#6f7478',
  );
}

/** The bus shelter: a steel frame, an arched dark roof, a glazed back, one red end panel, a bench. */
function shelter(l: Local): void {
  const [L, D] = [4.2, 1.6];
  const c = '#33373b';
  const hx = L / 2;
  const hz = D / 2;
  for (const x of [-hx, 0, hx])
    for (const z of [-hz, hz]) {
      if (x === 0 && z > 0) continue;
      l.box('metal', [x - 0.04, -0.2, z - 0.04], [x + 0.04, 2.25, z + 0.04], c);
    }
  // The arch, front to back, in seven strips.
  const n = 7;
  const at = (i: number): [number, number] => {
    const a = (i / n) * 2 - 1;
    return [a * (hz + 0.25), 2.25 + 0.42 * (1 - a * a)];
  };
  for (let i = 0; i < n; i++) {
    const [z0, y0] = at(i);
    const [z1, y1] = at(i + 1);
    const X = hx + 0.2;
    for (const [dy, up] of [
      [0.05, 1],
      [0, -1],
    ])
      l.fan(
        'metal',
        [
          [-X, y0 + dy, z0],
          [X, y0 + dy, z0],
          [X, y1 + dy, z1],
          [-X, y1 + dy, z1],
        ],
        up > 0 ? '#2c2f33' : '#4a4e52',
        [0, up, 0],
        (p) => [p[0], p[2]],
      );
    for (const s of [1, -1])
      l.fan(
        'metal',
        [
          [s * X, y0 + 0.05, z0],
          [s * X, y1 + 0.05, z1],
          [s * X, 2.22, z1],
          [s * X, 2.22, z0],
        ],
        '#24272a',
        [s, 0, 0],
        (p) => [p[2], p[1]],
      );
  }
  for (const z of [-hz, hz])
    l.box('metal', [-hx - 0.2, 2.17, z - 0.04], [hx + 0.2, 2.27, z + 0.04], c);
  for (const [x0, x1] of [
    [-hx + 0.08, -0.08],
    [0.08, hx - 0.08],
  ])
    for (const s of [1, -1])
      l.fan(
        'railGlass',
        [
          [x0, 0.3, -hz],
          [x1, 0.3, -hz],
          [x1, 2.05, -hz],
          [x0, 2.05, -hz],
        ],
        '#b9d2d6',
        [0, 0, s],
        (p) => [p[0], p[1]],
      );
  l.box(
    'paint',
    [-hx - 0.03, 0.25, -hz + 0.06],
    [-hx + 0.03, 2.05, hz - 0.06],
    '#b3231f',
  );
  for (const x of [-1.4, 0, 1.4])
    l.box('metal', [x - 0.03, 0, -hz + 0.12], [x + 0.03, 0.45, -hz + 0.42], c);
  for (const z of [0.1, 0.22, 0.34])
    l.box(
      'timber',
      [-1.75, 0.45, -hz + z],
      [1.75, 0.485, -hz + z + 0.09],
      '#9a7650',
    );
}

/** The blue square of a bus stop on its post, both faces. */
function busSign(l: Local): void {
  l.add(
    'metal',
    new CylinderGeometry(0.03, 0.03, 2.9, 8).translate(0, 1.35, 0),
    '#9a9ea2',
  );
  l.box('paint', [-0.3, 2.15, 0.03], [0.3, 2.75, 0.045], '#1b57a6');
  for (const s of [1, -1]) {
    const z = 0.0375 + s * 0.0085;
    const flat = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      c: string,
      o: number,
    ) =>
      l.fan(
        'paint',
        [
          [x0, y0, z + s * o],
          [x1, y0, z + s * o],
          [x1, y1, z + s * o],
          [x0, y1, z + s * o],
        ],
        c,
        [0, 0, s],
        () => [0, 0],
      );
    flat(-0.2, 2.25, 0.2, 2.65, '#f3f3f0', 0.001);
    // a bus from the side
    flat(-0.16, 2.35, 0.16, 2.54, '#17191c', 0.003);
    for (const x of [-0.13, -0.055, 0.02, 0.095])
      flat(x, 2.44, x + 0.055, 2.51, '#f3f3f0', 0.005);
    for (const x of [-0.09, 0.09])
      flat(x - 0.03, 2.31, x + 0.03, 2.36, '#17191c', 0.004);
  }
}

/** A 1.1 m3 steel waste container: a tapered body on castors, a rounded lid, lifting pins. */
function container(l: Local, color: string): void {
  const side = (y: number) => 0.6 + (y - 0.25) * 0.09;
  const [y0, y1] = [0.25, 1.15];
  const ring = (y: number): V3[] => {
    const d = side(y) * 0.8;
    const w = side(y) * 1.08;
    return [
      [-w, y, d],
      [w, y, d],
      [w, y, -d],
      [-w, y, -d],
    ];
  };
  const [lo, hi] = [ring(y0), ring(y1)];
  const out: V3[] = [
    [0, 0, 1],
    [1, 0, 0],
    [0, 0, -1],
    [-1, 0, 0],
  ];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    l.fan('paint', [lo[i], lo[j], hi[j], hi[i]], color, out[i], (p) => [
      p[0] + p[2],
      p[1],
    ]);
  }
  l.fan('paint', lo, '#2b2d2f', [0, -1, 0], (p) => [p[0], p[2]]);
  l.box('metal', [-0.76, 1.12, -0.58], [0.76, 1.18, 0.58], color);
  l.add(
    'paint',
    new CylinderGeometry(0.56, 0.56, 1.46, 14, 1, false, 0, Math.PI)
      .rotateZ(Math.PI / 2)
      .rotateX(-Math.PI / 2)
      .scale(1, 0.42, 1)
      .translate(0, 1.18, 0),
    color,
  );
  for (const x of [-0.25, 0.25])
    l.box('metal', [x - 0.03, 0.3, 0.5], [x + 0.03, 1.1, 0.56], color);
  for (const x of [-0.5, 0.5])
    for (const z of [-0.36, 0.36])
      l.add(
        'paint',
        new CylinderGeometry(0.1, 0.1, 0.05, 10)
          .rotateX(Math.PI / 2)
          .translate(x, 0.1, z),
        '#1d1e1f',
      );
  for (const x of [-0.8, 0.8])
    l.box('metal', [x - 0.05, 0.98, -0.04], [x + 0.05, 1.05, 0.04], '#8b9094');
}

/** Split logs stacked against a wall, `long` m of them, 1.3 m high. */
function firewood(l: Local, long: number): void {
  const r = 0.075;
  for (let j = 0; j < 8; j++)
    for (let i = 0; i < long / (2 * r); i++) {
      const k = Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5) % 1;
      const g = new CylinderGeometry(
        r * (0.8 + k * 0.3),
        r * (0.8 + k * 0.3),
        0.9 + k * 0.1,
        6,
      )
        .rotateX(Math.PI / 2)
        .translate(
          -long / 2 + (i + (j % 2) * 0.5) * 2 * r,
          0.08 + j * 0.145,
          0,
        );
      l.add(
        'paint',
        g,
        ['#b08a5c', '#9c7850', '#c19c6c', '#87694a'][Math.floor(k * 4)],
      );
    }
}

/** A slatted maize crib on short legs, its cobs showing, under a sheet roof. */
function cornCrib(l: Local): void {
  const [W, D] = [2.4, 0.6];
  l.box(
    'paint',
    [-W + 0.05, 0.6, -D + 0.05],
    [W - 0.05, 2.2, D - 0.05],
    '#c08f35',
  );
  for (const x of [-W, -W / 3, W / 3, W])
    for (const z of [-D, D])
      l.box(
        'timberPost',
        [x - 0.05, -0.3, z - 0.05],
        [x + 0.05, 2.5, z + 0.05],
        '#8d7a62',
      );
  for (let y = 0.55; y < 2.35; y += 0.14) {
    for (const z of [-D, D])
      l.box('timber', [-W, y, z - 0.015], [W, y + 0.075, z + 0.015], '#a08c70');
    for (const x of [-W, W])
      l.box('timber', [x - 0.015, y, -D], [x + 0.015, y + 0.075, D], '#a08c70');
  }
  const eave = (s: number): V3[] => [
    [-W - 0.3, 2.45, s * (D + 0.35)],
    [W + 0.3, 2.45, s * (D + 0.35)],
    [W + 0.3, 2.85, 0],
    [-W - 0.3, 2.85, 0],
  ];
  for (const s of [1, -1]) {
    l.fan('sheet', eave(s), '#8f8a82', [0, 1, 0], (p) => [p[0], p[2]]);
    l.fan('paint', eave(s), '#5f5b55', [0, -1, 0], (p) => [p[0], p[2]]);
  }
}

/** The seesaw and the low rail round the green. */
function seesaw(l: Local): void {
  l.box('metal', [-0.06, 0, -0.25], [0.06, 0.55, 0.25], '#2f6aa8');
  const tilt = new Matrix4().makeRotationZ(0.17).setPosition(0, 0.55, 0);
  l.box('timber', [-1.6, 0, -0.12], [1.6, 0.05, 0.12], '#c94f3c', tilt);
  for (const x of [-1.1, 1.1])
    l.box(
      'metal',
      [x - 0.02, 0.05, -0.2],
      [x + 0.02, 0.35, 0.2],
      '#d6b532',
      tilt,
    );
}

/** The blue sheet roof on posts over a yard. */
function canopy(l: Local, w: number, d: number, h: number): void {
  for (const x of [-w / 2, 0, w / 2])
    for (const z of [-d / 2, d / 2])
      l.box(
        'metal',
        [x - 0.05, -0.4, z - 0.05],
        [x + 0.05, h + (z < 0 ? 0.35 : 0), z + 0.05],
        '#7a4a3a',
      );
  const pts: V3[] = [
    [-w / 2 - 0.3, h, d / 2 + 0.3],
    [w / 2 + 0.3, h, d / 2 + 0.3],
    [w / 2 + 0.3, h + 0.4, -d / 2 - 0.3],
    [-w / 2 - 0.3, h + 0.4, -d / 2 - 0.3],
  ];
  l.fan('sheet', pts, '#7fa6bd', [0, 1, 0], (p) => [p[0], p[2]]);
  l.fan(
    'sheet',
    pts.map((p): V3 => [p[0], p[1] - 0.03, p[2]]),
    '#6d8b9b',
    [0, -1, 0],
    (p) => [p[0], p[2]],
  );
}

/** The strips of trodden gravel between the road's edge and the fences. */
function verges(f: (x: number, z: number) => Frame, lift: Lift): void {
  for (const side of [1, -1] as const)
    for (let s = 20; s < STREET_END; s += 2) {
      // (the open field on the right keeps its grass verge)
      if (side < 0 && s > 128 && s < 202) continue;
      const strip = [2.95, 3.9, FENCE_T].map((t) =>
        [s, s + 2].map((k) => {
          const p = streetAt(k, side * t);
          return new Vector2(p.x, p.z);
        }),
      );
      for (let k = 0; k < 2; k++)
        f(strip[0][0].x, strip[0][0].y).polygon(
          'gravel',
          [strip[k][0], strip[k][1], strip[k + 1][1], strip[k + 1][0]],
          0.03,
          '#cfc6b4',
          { lift },
        );
    }
}

/** Service cable from the nearest pole to a house's eave. */
function service(
  f: Frame,
  { b }: House,
  poles: Pole[],
  ground: TerrainSampler,
) {
  const pole = poles.reduce((a, p) =>
    Math.hypot(p.x - b.x, p.z - b.z) < Math.hypot(a.x - b.x, a.z - b.z) ? p : a,
  );
  const d = Math.hypot(pole.x - b.x, pole.z - b.z);
  if (d > 38) return;
  // Where the line from the house's middle to the pole leaves its walls.
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  const dx = (pole.x - b.x) / d;
  const dz = (pole.z - b.z) / d;
  const k = Math.min(
    b.w / 2 / (Math.abs(dx * c + dz * s) || 1e-6),
    b.d / 2 / (Math.abs(-dx * s + dz * c) || 1e-6),
  );
  const y = fitOf(b, ground).base + b.h - 0.25;
  cable(
    f,
    [pole.x, ground.height(pole.x, pole.z) + EAVE_WIRE, pole.z],
    [b.x + dx * k, y, b.z + dz * k],
    0.03 * (d - k),
  );
}

export function* buildGinovci(world: World): Generator<void, Group> {
  const ground = world.analytic;
  const lift: Lift = (x, z) => ground.height(x, z);
  const bucket = new Bucket();
  const world0 = { x: 0, z: 0 };
  const frame = (x: number, z: number) =>
    new Frame(bucket, tile(x, z), undefined, world0);

  for (const h of HOUSES) {
    const { b, m, front } = h;
    const { base, foot } = fitOf(b, ground);
    const l = new Local(
      bucket,
      tile(b.x, b.z),
      { x: b.x, z: b.z, yaw: b.angle },
      base,
    );
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    const wx = (x: number, z: number) => b.x + x * c - z * s;
    const wz = (x: number, z: number) => b.z + x * s + z * c;
    const site: Site = {
      front,
      foot,
      ground: (x, z) => lift(wx(x, z), wz(x, z)) - base,
      free: (x, z) =>
        !HOUSES.some((o) => o.b !== b && inside(o.b, wx(x, z), wz(x, z), 0.2)),
    };
    if (h.shop) shop(l, h, site);
    else buildFarm(l, b, m, site);
    if (h.stairs) outsideStairs(l, h, site);
    yield;
  }

  // Poles and wires.
  for (const line of POLE_LINES) {
    line.forEach((p, i) => {
      const at = new Vector2(p.x, p.z);
      // (against the line's direction: the lamp's arm reaches over the road, on its right)
      const dir = new Vector2(-p.tx, -p.tz);
      const f = frame(p.x, p.z);
      if (p.kind === 'concrete') powerPole(f, at, dir, p.lamp, lift);
      const end = (q: Pole) => ({
        p: new Vector2(q.x, q.z),
        dir: new Vector2(-q.tx, -q.tz),
        y: lift(q.x, q.z) + (q.kind === 'wood' ? WOOD_LIFT : 0),
      });
      const next = line[i + 1];
      if (!next) return;
      powerWires(f, end(p), end(next));
      // The bundled low-voltage cable lower down.
      const y = (q: Pole) => lift(q.x, q.z) + EAVE_WIRE - 0.3;
      cable(f, [p.x, y(p), p.z], [next.x, y(next), next.z], 0.6, 0.022);
    });
    yield;
  }
  const poles = POLE_LINES.flat();
  for (const h of HOUSES)
    if (h.m.kind === 'house') service(frame(h.b.x, h.b.z), h, poles, ground);

  // Chain-link runs (the other fences are panels: index.ts).
  for (const run of FENCES) {
    if (run.kind !== 'mesh') continue;
    const line: Vector2[] = [];
    for (let s = run.from; s <= run.to; s += 2.5) {
      const p = streetAt(s, run.side * FENCE_T);
      line.push(new Vector2(p.x, p.z));
    }
    meshFence(frame(line[0].x, line[0].y), line, {
      bottom: 0.05,
      top: 1.4,
      post: '#c6c1b6',
      postTop: 1.55,
      square: true,
      even: true,
      lift,
    });
  }
  yield;

  // The junction: lay-by, parking, the shop's walk, the green with its rail and paths, the yard.
  const j = frame(-1340, 3868);
  j.polygon('gravel', v2(LAYBY), 0.03, '#d3cab8', { lift, step: 2 });
  j.polygon('asphalt', v2(PARKING), 0.035, '#c9c6be', { lift, step: 2 });
  j.polygon('patchConcrete', v2(SHOP_WALK), 0.05, '#d6d2c8', { lift, step: 2 });
  for (const path of GREEN_PATHS)
    j.sweep(
      'patchPavers',
      v2(path).flatMap((p, i, a) =>
        i ? [a[i - 1].clone().lerp(p, 0.5), p] : [p],
      ),
      [
        [0.6, 0.04],
        [-0.6, 0.04],
      ],
      '#cdc6b8',
      { lift, drape: true },
    );
  frame(YARD[0][0], YARD[0][1]).polygon('concrete', v2(YARD), 0.04, '#d8d4ca', {
    lift,
    step: 2,
  });
  verges(frame, lift);
  yield;

  const rail = v2([...GREEN, GREEN[0]]);
  for (let i = 1; i < rail.length; i++) {
    const [a, b] = [rail[i - 1], rail[i]];
    const len = a.distanceTo(b);
    // (a gap to walk in at every corner)
    const from = a.clone().lerp(b, 1.1 / len);
    const to = a.clone().lerp(b, 1 - 1.1 / len);
    const mid = from.clone().lerp(to, 0.5);
    for (const y of [0.35, 0.7])
      j.sweep(
        'metal',
        [from, mid, to],
        [
          [-0.02, y],
          [-0.02, y + 0.04],
          [0.02, y + 0.04],
          [0.02, y],
          [-0.02, y],
        ],
        '#2f6b46',
        { lift },
      );
    const n = Math.max(1, Math.round(from.distanceTo(to) / 1.8));
    for (let k = 0; k <= n; k++) {
      const p = from.clone().lerp(to, k / n);
      const y = lift(p.x, p.y);
      j.box(
        'metal',
        [p.x - 0.025, y - 0.1, p.y - 0.025],
        [p.x + 0.025, y + 0.76, p.y + 0.025],
        '#2f6b46',
      );
    }
  }

  const put = (x: number, z: number, yaw = MAIN_YAW) =>
    place(bucket, x, z, yaw, lift(x, z));
  shelter(put(SHELTER.x, SHELTER.z));
  busSign(put(...BUS_SIGN, MAIN_YAW + Math.PI / 2));
  for (const c of CONTAINERS) container(put(c.x, c.z), c.color);
  seesaw(put(-1331.6, 3868.4, 0.6));
  const [x0, z0, x1, z1] = CANOPY.box;
  canopy(put((x0 + x1) / 2, (z0 + z1) / 2, -0.12), x1 - x0, z1 - z0, CANOPY.h);
  // By the houses: firewood under the eaves, a maize crib in a yard.
  firewood(put(-1295.2, 3819.7, -0.12), 4.5);
  firewood(put(-1286, 3776.9, -0.12), 3.5);
  cornCrib(put(-1257.4, 3799, -0.17));
  cornCrib(put(-1283.4, 3758.4, 0.2));
  yield;
  return bucket.build('ginovci', { own: true });
}
