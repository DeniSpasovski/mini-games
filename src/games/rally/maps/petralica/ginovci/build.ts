import {
  BufferAttribute,
  Color,
  CylinderGeometry,
  Matrix4,
  type MeshStandardMaterial,
  Vector2,
  type Group,
} from 'three';
import { mapSeason } from '../../shared/climate';
import type { World } from '../../../world/world';
import type { TerrainSampler } from '../../../world/heightfield';
import {
  buildFarm,
  onWall,
  type Side,
  type Site,
} from '../../ajvatovci/farms/build';
import { fitOf, inside } from '../../ajvatovci/farms';
import { Local, type V3 } from '../../ajvatovci/hilltop/build/shapes';
import { Bucket, Frame } from '../../ajvatovci/start-row/build/kit';
import { lotAsphalt } from '../../vodno/landmarks/gap-asphalt';
import { canal } from './canal';
import { meshFences } from './fences';
import { lotDirt } from './lot-dirt';
import { concrete } from './concrete';
import { lotWear } from './lot-wear';
import { kiosk, woodHeap, yardGround } from './market-yard';
import { park } from './park';
import type { Lift } from './runs';
import { powerPole, powerWires } from '../../ajvatovci/start-row/build/props';
import {
  APRON,
  BUS_SIGN,
  CANAL,
  CANOPY,
  CARPORT,
  CONTAINERS,
  DRIVE,
  FENCES,
  FENCE_T,
  GREEN,
  HOUSES,
  LAYBY,
  LOT,
  YARD_DRIVE,
  YARD_MOUTH,
  MAIN_YAW,
  MARKET_END,
  CORNER_POLE,
  POLES,
  POLE_LINES,
  SHELTER,
  SHOP_WALK,
  STREET_END,
  streetAt,
  YARD,
  YARD_DRAIN,
  YARD_FROM,
  YARD_TO,
  nearPolygon,
  HEAP,
  VERGE,
  type House,
  type P,
  type Pole,
  MAIN_HALF,
  mainRoadZ,
} from './layout';
import { concreteShaft, cornerPole, poleFoot } from './poles';
import { OUTBUILDINGS } from './outbuilding-plans';
import { buildOutbuildings } from './outbuildings';
import { market, porchHouse, postOffice } from './shops';

/**
 * Geometry of Ginovci's start (layout.ts) in the start row's kit: the houses (the village farms' builders; shops.ts),
 * the poles with their wires, the bus stop, the containers, the yards. The panels of the street's fences, the trees and
 * the tunnels are rally assets (index.ts).
 */

/** The wires' arm on the wooden asset (assets/builders/power.ts) is this much higher than on a concrete pole (m). */
const WOOD_LIFT = 9.7 - 0.2 - 8.85;
const EAVE_WIRE = 8;

const tile = (x: number, z: number) =>
  `${Math.floor(x / 128)},${Math.floor(z / 128)}`;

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
  // The landing's open end, from the front rail back to the wall.
  for (let o = 0.06; o < wide - 0.1; o += 0.18)
    onWall(
      l,
      b,
      s,
      'metal',
      span(0.02, 0.06),
      [top, top + 0.95],
      [o, o + 0.04],
      rail,
    );
  onWall(
    l,
    b,
    s,
    'metal',
    span(0.01, 0.07),
    [top + 0.92, top + 0.97],
    [0, wide - 0.03],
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
export function container(l: Local, color: string): void {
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

/** The park's seesaw. */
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

/** How far the asphalt lies over the land (m); the drawn ground is lowered under it (index.ts `meshSink`). */
const ASPHALT_LIFT = 0.03;
const CONCRETE_LIFT = 0.045;

/** The land rolled flat for paving: its small dips filled, its small bumps down by less than `ASPHALT_LIFT`, or they come through. */
const rolled =
  (lift: Lift): Lift =>
  (x, z) => {
    const y = lift(x, z);
    let mean = 0;
    for (let i = 0; i < 8; i++)
      mean += lift(
        x + 1.8 * Math.cos((i * Math.PI) / 4),
        z + 1.8 * Math.sin((i * Math.PI) / 4),
      );
    // (over the main road's edge it stays on top)
    const road = Math.abs(z - mainRoadZ(x)) < MAIN_HALF + 1.2;
    return y + Math.max(road ? 0.015 : -0.02, Math.min(0.05, mean / 8 - y));
  };

/** The outline's nearest point to x, z, moved `off` m off it (out of the park, into the yard: they run opposite ways). */
function nearestOn(outline: P[], x: number, z: number, off: number): P {
  let best = Infinity;
  let at: P = [x, z];
  outline.forEach((b, i) => {
    const a = outline[(i || outline.length) - 1];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(ex, ez);
    const k = ((x - a[0]) * ex + (z - a[1]) * ez) / (l * l);
    const u = Math.max(0, Math.min(1, k));
    const p: P = [a[0] + ex * u, a[1] + ez * u];
    const d = Math.hypot(p[0] - x, p[1] - z);
    if (d < best)
      [best, at] = [d, [p[0] + (ez / l) * off, p[1] - (ex / l) * off]];
  });
  return at;
}

/**
 * The land's height under the paving, carried on past its edges where the ground steps there: from the lot over the park,
 * from the yard over the canal and the main road's verge.
 */
const underPaving =
  (lift: Lift): Lift =>
  (x, z) => {
    if (nearPolygon(GREEN, x, z, 0.05))
      return lift(...nearestOn(GREEN, x, z, 0.15));
    if (nearPolygon(CANAL, x, z, 0.4) || nearPolygon(VERGE, x, z, 0.1))
      return lift(...nearestOn(DRIVE, x, z, 0.15));
    return lift(x, z);
  };

/** The strips of trodden gravel between the road's edge and the fences. */
function verges(f: (x: number, z: number) => Frame, lift: Lift): void {
  for (const side of [1, -1] as const)
    for (let s = 22; s < STREET_END; s += 2) {
      // (the open field on the right keeps its grass verge)
      if (side < 0 && ((s > 128 && s < 202) || s < MARKET_END)) continue;
      // (the paved yard comes right up to the street)
      const [from, to] = [s, s + 2].map((k) =>
        side > 0 && k > YARD_FROM && k < YARD_TO
          ? s < YARD_FROM
            ? YARD_FROM
            : YARD_TO
          : k,
      );
      if (from >= to) continue;
      const strip = [2.95, 3.9, FENCE_T].map((t) =>
        [from, to].map((k) => {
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

/** The grating of the drain across the yard's mouth. */
function yardDrain(bucket: Bucket, slab: Lift): void {
  const { from, to, t } = YARD_DRAIN;
  // (in short lengths, each on the slab's height: straight between the points of its grid)
  const w = 0.25;
  for (let s = from + w; s < to; s += 2 * w) {
    const p = streetAt(s, t);
    const [i, k] = [Math.floor(p.x), Math.floor(p.z)];
    const [u, v] = [p.x - i, p.z - k];
    const y =
      (slab(i, k) * (1 - u) + slab(i + 1, k) * u) * (1 - v) +
      (slab(i, k + 1) * (1 - u) + slab(i + 1, k + 1) * u) * v;
    const l = new Local(
      bucket,
      tile(p.x, p.z),
      { x: p.x, z: p.z, yaw: Math.atan2(p.tz, p.tx) },
      y + CONCRETE_LIFT,
    );
    l.box('metal', [-w, -0.1, -0.2], [w, 0.004, 0.2], '#141515');
    for (const z of [-0.2, 0.18])
      l.box('metal', [-w, 0, z], [w, 0.014, z + 0.02], '#8a8d8b');
    for (let n = 0; n < 6; n++) {
      const x = -w + (n * w) / 3;
      l.box('metal', [x, 0, -0.2], [x + 0.035, 0.012, 0.2], '#8a8d8b');
    }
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

/** Grey steel posts and beams with open rafters, no roof on it yet. */
function carport(bucket: Bucket, lift: Lift): void {
  const { from, to, near, far, h } = CARPORT;
  const [w, d] = [(to - from) / 2, (far - near) / 2];
  const p = streetAt((from + to) / 2, (near + far) / 2);
  const l = new Local(
    bucket,
    tile(p.x, p.z),
    { x: p.x, z: p.z, yaw: Math.atan2(p.tz, p.tx) },
    lift(p.x, p.z),
  );
  const c = '#565e64';
  for (const z of [-d, d]) {
    for (let i = 0; i < 4; i++) {
      const x = -w + (2 * w * i) / 3;
      l.box('metal', [x - 0.07, -0.6, z - 0.07], [x + 0.07, h, z + 0.07], c);
    }
    l.box('metal', [-w - 0.2, h, z - 0.06], [w + 0.2, h + 0.18, z + 0.06], c);
  }
  for (let i = 0; i <= 10; i++) {
    const x = -w + (2 * w * i) / 10;
    l.box(
      'metal',
      [x - 0.03, h + 0.18, -d - 0.3],
      [x + 0.03, h + 0.28, d + 0.3],
      c,
    );
  }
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
    if (h.as) ({ market, postOffice, porchHouse, kiosk })[h.as](l, h, site);
    else buildFarm(l, b, m, site);
    if (h.stairs) outsideStairs(l, h, site);
    yield;
  }

  buildOutbuildings(
    OUTBUILDINGS,
    ground,
    (x, z, yaw, y) => new Local(bucket, tile(x, z), { x, z, yaw }, y),
  );
  carport(bucket, lift);
  yield;

  // Poles and wires.
  const stood = new Set<Pole>();
  for (const line of POLE_LINES) {
    line.forEach((p, i) => {
      const at = new Vector2(p.x, p.z);
      // (against the line's direction: the lamp's arm reaches over the road, on its right)
      const dir = new Vector2(-p.tx, -p.tz);
      const f = frame(p.x, p.z);
      if (p.kind === 'concrete' && !stood.has(p)) {
        const y = lift(p.x, p.z);
        const corner = p === CORNER_POLE;
        concreteShaft(f, p.x, y, p.z, poleFoot(corner), i * 2.3);
        // (its +X to the street)
        if (corner) cornerPole(f, p.x, y, p.z, Math.atan2(p.tx, p.tz));
        powerPole(f, at, dir, p.lamp, lift, false);
      }
      stood.add(p);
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
  const poles = POLES;
  for (const h of HOUSES)
    if (h.m.kind === 'house') service(frame(h.b.x, h.b.z), h, poles, ground);

  // Chain-link runs (the other fences are panels: index.ts).
  meshFences(FENCES, frame, lift);
  yield;

  const j = frame(-1340, 3868);
  verges(frame, lift);

  yield;

  const put = (x: number, z: number, yaw = MAIN_YAW, y = lift(x, z)) =>
    place(bucket, x, z, yaw, y);
  const lotLand = underPaving(lift);
  // (the scan's grass, brought to the land's own colour)
  const grass =
    mapSeason(world.map.environment) === 'autumn'
      ? new Color().setRGB(1.6, 1.02, 1.05)
      : new Color().setRGB(1.5, 1.2, 1.45);
  park(j, put, lotLand, grass);
  const c = frame(-1300, 3870);
  canal(c, put, lift, grass);
  yardGround(c, grass);
  woodHeap(put(...HEAP, 0.15));
  yield;
  shelter(put(SHELTER.x, SHELTER.z));
  busSign(put(...BUS_SIGN, MAIN_YAW + Math.PI / 2));
  for (const o of CONTAINERS) container(put(o.x, o.z), o.color);
  seesaw(put(-1336, 3868.6, 0.6));
  const { x, z, w, d, h, yaw } = CANOPY;
  canopy(put(x, z, yaw), w, d, h);
  // By the houses: firewood under the eaves, a maize crib in a yard.
  firewood(put(-1295.2, 3819.7, -0.12), 4.5);
  firewood(put(-1286, 3776.9, -0.12), 3.5);
  cornCrib(put(-1257.4, 3799, -0.17));
  cornCrib(put(-1283.4, 3758.4, 0.2));
  yield;
  yardDrain(bucket, rolled(lotLand));
  const group = bucket.build('ginovci', { own: true });
  // The street's own scanned asphalt, one surface with the roads they open onto,
  // but the market's yard, which has kept its older, darker asphalt.
  for (const [name, lots, texture, tone] of [
    ['ginovci', [LAYBY, LOT, APRON, YARD_MOUTH], 'road_tarmac_junction', null],
    [
      'ginovci yard',
      [YARD_DRIVE],
      'road_tarmac_plain_junction',
      [0.8, 0.77, 0.73],
    ],
  ] as const) {
    const asphalt = lotAsphalt(
      `${name} asphalt`,
      [...lots],
      world,
      ASPHALT_LIFT,
      texture,
      rolled(lotLand),
    );
    if (tone) {
      // (on the vertices: the material's colour is set again as its tiles arrive)
      const { position } = asphalt.geometry.attributes;
      const colors = new Float32Array(position.count * 3);
      for (let i = 0; i < colors.length; i++) colors[i] = tone[i % 3];
      asphalt.geometry.setAttribute('color', new BufferAttribute(colors, 3));
      (asphalt.material as MeshStandardMaterial).vertexColors = true;
    }
    group.add(asphalt);
    const wear = lotWear(`${name} wear`, [...lots], asphalt);
    if (wear) group.add(wear);
  }
  group.add(lotDirt(world, ASPHALT_LIFT, rolled(lotLand)));
  // The long house's walk, the yard before the shop.
  for (const [name, outline] of [
    ['ginovci walk', SHOP_WALK],
    ['ginovci shop yard', YARD],
  ] as const) {
    const slab = concrete(
      name,
      [outline],
      world,
      CONCRETE_LIFT,
      rolled(lotLand),
    );
    group.add(slab);
    const wear = lotWear(`${name} wear`, [outline], slab);
    if (wear) group.add(wear);
  }
  return group;
}
