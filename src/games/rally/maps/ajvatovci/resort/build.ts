import {
  CylinderGeometry,
  type Group,
  Matrix4,
  ShapeUtils,
  SphereGeometry,
  Vector2,
} from 'three';
import type { World } from '../../../world/world';
import { lotAsphalt } from '../../vodno/landmarks/gap-asphalt';
import type { Site } from '../hilltop/site';
import { Local, type V3 } from '../hilltop/build/shapes';
import { Bucket } from '../start-row/build/kit';
import {
  BUNGALOW_HALF,
  BUNGALOWS,
  CAMP_GAZEBO,
  CHURCH,
  CHURCH_RECT,
  DRIVES,
  DUCK_HOUSE,
  ENTRANCE,
  FOUNTAIN,
  HALL,
  HEDGES,
  HOTEL,
  HUT,
  HUTS,
  inPoly,
  LONG_HOUSE,
  LOTS,
  MID,
  NE_WING,
  NORTH,
  NORTH_PARTS,
  PAVILIONS,
  POND,
  POND_GAZEBO,
  POND_Y,
  POOL,
  POOL_WALLS,
  rectOf,
  SOLAR_BLOCKS,
  SOUTH_HIP,
  SOUTH_WING,
  TERRACE,
  TOWER_LEFT,
  TOWER_RIGHT,
  WHEEL,
} from './site';

/** Geometry of the hotel by the A2 and its grounds (see site.ts). No name or brand on anything. */

const CREAM = '#e3d6b6';
const CREAM_DARK = '#c9b993';
const WHITE = '#e6e3da';
const WINDOW = '#5d7688';
const FRAME = '#f4f2ec';
/** Tints for the red tile texture, to the photos' brown-red. */
const TILE_TINT = '#a9c6cc';
const DARK = '#3b3d40';
const METAL_ROOF = '#6f625c';
const STONE = '#a9a294';
const BASE = '#8c867a';
const TIMBER = '#7a5534';
const TAN = '#cbb58e';
const CONCRETE = '#b8b5ac';
const POOL_GREY = '#c4c3bb';
const LEAF = '#2f451f';
const DOME = '#8d9096';
const CHURCH_STONE = '#c7ae86';

/** How far walls run down into the land (the grounds slope about a metre under the hotel). */
const FOOT = 1.8;

type Rect = readonly [number, number, number, number];
type Face = 'n' | 's' | 'e' | 'w';

/** A wall block of `rect` from below the land up to `top`. */
function block(
  l: Local,
  [x0, x1, z0, z1]: Rect,
  top: number,
  color = CREAM,
): void {
  l.box('render', [x0, -FOOT, z0], [x1, top, z1], color);
  l.box(
    'concrete',
    [x0 - 0.05, -FOOT, z0 - 0.05],
    [x1 + 0.05, 0.3, z1 + 0.05],
    BASE,
  );
}

/** A box on face `f` of `rect`: `a..b` along the face, `y0..y1`, standing `d` m proud. */
function onFace(
  l: Local,
  [x0, x1, z0, z1]: Rect,
  f: Face,
  [a, b]: [number, number],
  [y0, y1]: [number, number],
  d: number,
  key: 'glass' | 'paint' | 'render' | 'concrete' | 'metal',
  color: string,
): void {
  if (f === 'n' || f === 's') {
    const z = f === 's' ? z1 : z0;
    const out = f === 's' ? d : -d;
    l.box(
      key,
      [x0 + a, y0, Math.min(z, z + out)],
      [x0 + b, y1, Math.max(z, z + out)],
      color,
    );
  } else {
    const x = f === 'e' ? x1 : x0;
    const out = f === 'e' ? d : -d;
    l.box(
      key,
      [Math.min(x, x + out), y0, z0 + a],
      [Math.max(x, x + out), y1, z0 + b],
      color,
    );
  }
}

const faceLength = ([x0, x1, z0, z1]: Rect, f: Face) =>
  f === 'n' || f === 's' ? x1 - x0 : z1 - z0;

/** Rows of windows on the given faces: one per `pitch` m and floor. */
function windows(
  l: Local,
  rect: Rect,
  faces: Face[],
  floors: number[],
  o: { w?: number; h?: number; pitch?: number; sill?: number } = {},
): void {
  const { w = 1.15, h = 1.35, pitch = 2.7, sill = 0.95 } = o;
  for (const f of faces) {
    const len = faceLength(rect, f);
    const n = Math.max(1, Math.floor((len - 0.8) / pitch));
    for (let k = 0; k < n; k++) {
      const mid = (len / n) * (k + 0.5);
      for (const y of floors) {
        onFace(
          l,
          rect,
          f,
          [mid - w / 2 - 0.13, mid + w / 2 + 0.13],
          [y + sill - 0.13, y + sill + h + 0.13],
          0.03,
          'paint',
          FRAME,
        );
        onFace(
          l,
          rect,
          f,
          [mid - w / 2, mid + w / 2],
          [y + sill, y + sill + h],
          0.05,
          'glass',
          WINDOW,
        );
      }
    }
  }
}

/** A tiled hip roof over `rect` at `eave`, its ridge along the longer side (a pyramid over a square). */
function hipRoof(
  l: Local,
  [x0, x1, z0, z1]: Rect,
  eave: number,
  rise: number,
  over = 0.5,
): void {
  const [a, b, c, d] = [x0 - over, x1 + over, z0 - over, z1 + over];
  const top = eave + rise;
  const o = { color: TILE_TINT, trim: [0] };
  const half = Math.min(b - a, d - c) / 2;
  const nw: V3 = [a, eave, c];
  const ne: V3 = [b, eave, c];
  const se: V3 = [b, eave, d];
  const sw: V3 = [a, eave, d];
  if (b - a >= d - c) {
    const w: V3 = [a + half, top, (c + d) / 2];
    const e: V3 = [b - half, top, (c + d) / 2];
    l.roof([sw, se, e, w], o);
    l.roof([ne, nw, w, e], o);
    l.roof([se, ne, e], o);
    l.roof([nw, sw, w], o);
  } else {
    const n: V3 = [(a + b) / 2, top, c + half];
    const s: V3 = [(a + b) / 2, top, d - half];
    l.roof([se, ne, n, s], o);
    l.roof([nw, sw, s, n], o);
    l.roof([sw, se, s], o);
    l.roof([ne, nw, n], o);
  }
}

/** A gable roof with its ridge along z (`alongZ`) or x, the gables filled with wall. */
function gableRoof(
  l: Local,
  [x0, x1, z0, z1]: Rect,
  eave: number,
  rise: number,
  alongZ: boolean,
  wall = CREAM,
  o: { sheet?: string; over?: number } = {},
): void {
  const over = o.over ?? 0.45;
  const top = eave + rise;
  const plane = (pts: V3[]) => {
    if (!o.sheet) {
      l.roof(pts, { color: TILE_TINT, trim: [0] });
      return;
    }
    // a metal roof: the sheet seen from above, its underside painted
    const uv = (p: V3): [number, number] => [p[0] + p[1], p[2]];
    l.fan('sheet', pts, o.sheet, [0, 1, 0], uv);
    l.fan(
      'paint',
      pts.map((p): V3 => [p[0], p[1] - 0.12, p[2]]),
      DARK,
      [0, -1, 0],
      uv,
    );
  };
  if (alongZ) {
    const mx = (x0 + x1) / 2;
    const run = (x1 - x0) / 2;
    const low = eave - (rise * over) / run;
    const [a, b] = [z0 - over, z1 + over];
    plane([
      [x1 + over, low, b],
      [x1 + over, low, a],
      [mx, top, a],
      [mx, top, b],
    ]);
    plane([
      [x0 - over, low, a],
      [x0 - over, low, b],
      [mx, top, b],
      [mx, top, a],
    ]);
    for (const [z, out] of [
      [z0, -1],
      [z1, 1],
    ])
      l.fan(
        'render',
        [
          [x0, eave, z],
          [x1, eave, z],
          [mx, top, z],
        ],
        wall,
        [0, 0, out],
        (p) => [p[0], p[1]],
      );
  } else {
    const mz = (z0 + z1) / 2;
    const run = (z1 - z0) / 2;
    const low = eave - (rise * over) / run;
    const [a, b] = [x0 - over, x1 + over];
    plane([
      [a, low, z1 + over],
      [b, low, z1 + over],
      [b, top, mz],
      [a, top, mz],
    ]);
    plane([
      [b, low, z0 - over],
      [a, low, z0 - over],
      [a, top, mz],
      [b, top, mz],
    ]);
    for (const [x, out] of [
      [x0, -1],
      [x1, 1],
    ])
      l.fan(
        'render',
        [
          [x, eave, z0],
          [x, eave, z1],
          [x, top, mz],
        ],
        wall,
        [out, 0, 0],
        (p) => [p[2], p[1]],
      );
  }
}

/** A flat roof with a parapet. */
function flatRoof(l: Local, [x0, x1, z0, z1]: Rect, y: number): void {
  l.box('paint', [x0, y - 0.05, z0], [x1, y + 0.08, z1], DARK);
  for (const [a, b] of [
    [
      [x0, z0],
      [x1, z0 + 0.3],
    ],
    [
      [x0, z1 - 0.3],
      [x1, z1],
    ],
    [
      [x0, z0],
      [x0 + 0.3, z1],
    ],
    [
      [x1 - 0.3, z0],
      [x1, z1],
    ],
  ])
    l.box(
      'render',
      [a[0] - 0.04, y, a[1] - 0.04],
      [b[0] + 0.04, y + 0.7, b[1] + 0.04],
      CREAM_DARK,
    );
}

/** A round post from the ground up. */
function post(
  l: Local,
  x: number,
  z: number,
  r: number,
  y0: number,
  y1: number,
  color: string,
  key: 'metal' | 'paint' = 'metal',
): void {
  const g = new CylinderGeometry(r, r, y1 - y0, 6);
  g.translate(x, (y0 + y1) / 2, z);
  l.add(key, g, color);
}

const FLOOR = 3.1;

/** The tower: two offset blocks, balconies on the right one, tall window strips on the left one. */
function tower(l: Local): void {
  const left = 7 * FLOOR + 1.2;
  const right = 7 * FLOOR;
  block(l, TOWER_LEFT, left);
  block(l, TOWER_RIGHT, right);
  flatRoof(l, TOWER_LEFT, left);
  flatRoof(l, TOWER_RIGHT, right);
  // the lift house on top
  l.box('render', [9.5, left, -2], [13.5, left + 2.6, 4], CREAM_DARK);
  l.box('paint', [9.3, left + 2.6, -2.2], [13.7, left + 2.8, 4.2], DARK);
  const floors = [1, 2, 3, 4, 5, 6].map((k) => k * FLOOR);
  // left block: two tall strips of glazing on its front, small windows elsewhere
  for (const a of [1.2, 4.6])
    onFace(
      l,
      TOWER_LEFT,
      's',
      [a, a + 1.5],
      [FLOOR, left - 1],
      0.05,
      'glass',
      WINDOW,
    );
  for (const y of floors)
    for (const a of [1.2, 4.6])
      onFace(
        l,
        TOWER_LEFT,
        's',
        [a, a + 1.5],
        [y, y + 0.12],
        0.08,
        'paint',
        FRAME,
      );
  windows(l, TOWER_LEFT, ['n', 'w'], floors);
  windows(l, TOWER_RIGHT, ['n', 'e'], floors);
  // right block: a balcony with its parapet across every floor of the front, doors behind
  const len = faceLength(TOWER_RIGHT, 's');
  for (const y of floors) {
    onFace(
      l,
      TOWER_RIGHT,
      's',
      [-0.2, len + 0.2],
      [y - 0.18, y],
      1.15,
      'concrete',
      WHITE,
    );
    const [x0, x1, , z1] = TOWER_RIGHT;
    l.box(
      'render',
      [x0 - 0.2, y, z1 + 1.03],
      [x1 + 0.2, y + 1.0, z1 + 1.15],
      WHITE,
    );
    for (const x of [x0 - 0.2, (x0 + x1) / 2 - 0.06, x1 + 0.08])
      l.box('render', [x, y, z1], [x + 0.12, y + 1.0, z1 + 1.1], CREAM);
    for (const a of [0.8, 4.2])
      onFace(
        l,
        TOWER_RIGHT,
        's',
        [a, a + 2],
        [y + 0.05, y + 2.35],
        0.05,
        'glass',
        WINDOW,
      );
  }
  windows(l, TOWER_RIGHT, ['s'], [0], {
    w: 2.2,
    h: 2.1,
    sill: 0.3,
    pitch: 3.4,
  });
}

function hotel(l: Local): void {
  tower(l);
  // the wings, two floors under tiled roofs
  for (const rect of [NE_WING, SOUTH_WING]) {
    block(l, rect, 6.4);
    windows(l, rect, ['n', 's', 'e', 'w'], [0, 3.1]);
    hipRoof(l, rect, 6.4, 2.6);
  }
  block(l, MID, 6.8);
  windows(l, MID, ['n', 's'], [0, 3.1]);
  hipRoof(l, MID, 6.8, 2.4);
  block(l, SOUTH_HIP, 4.6);
  windows(l, SOUTH_HIP, ['s', 'w'], [0], { w: 1.8, h: 2.1, sill: 0.5 });
  hipRoof(l, SOUTH_HIP, 4.6, 2.8);

  // the glazed hall: tall windows, a metal roof with strips of glass down both slopes
  const [x0, x1, z0, z1] = HALL;
  block(l, HALL, 5);
  windows(l, HALL, ['w', 's'], [0], { w: 2.2, h: 3, sill: 0.8, pitch: 3 });
  const rise = 3;
  gableRoof(l, HALL, 5, rise, true, CREAM, { sheet: METAL_ROOF });
  const mx = (x0 + x1) / 2;
  const run = (x1 - x0) / 2;
  const on = (x: number) => 5 + rise * (1 - Math.abs(x - mx) / run) + 0.06;
  for (const [a, b] of [
    [x0 + 0.4, x0 + 4.4],
    [x1 - 2.6, x1 - 0.6],
  ]) {
    l.fan(
      'glass',
      [
        [a, on(a), z0 + 0.3],
        [b, on(b), z0 + 0.3],
        [b, on(b), z1 - 0.3],
        [a, on(a), z1 - 0.3],
      ],
      '#7f97a3',
      [0, 1, 0],
      (p) => [p[0], p[2]],
    );
    for (let z = z0 + 0.3; z <= z1; z += 1.8)
      l.fan(
        'paint',
        [
          [a, on(a) + 0.02, z],
          [b, on(b) + 0.02, z],
          [b, on(b) + 0.02, z + 0.07],
          [a, on(a) + 0.02, z + 0.07],
        ],
        FRAME,
        [0, 1, 0],
        () => [0, 0],
      );
  }

  // the entrance on the drive: a glazed front under a pitched glass roof, its steps
  const [, e1, f0, f1] = ENTRANCE;
  block(l, ENTRANCE, 3.4);
  onFace(l, ENTRANCE, 'e', [1, f1 - f0 - 1], [0.3, 3.1], 0.06, 'glass', WINDOW);
  for (let a = 1; a <= f1 - f0 - 1; a += 2)
    onFace(l, ENTRANCE, 'e', [a, a + 0.1], [0.3, 3.1], 0.1, 'paint', FRAME);
  gableRoof(l, ENTRANCE, 3.4, 1.6, false, CREAM, {
    sheet: '#8ba0ab',
    over: 0.4,
  });
  for (let k = 0; k < 3; k++)
    l.box(
      'concrete',
      [e1, -FOOT, f0 + 3 - k * 0.3],
      [e1 + 1.6 - k * 0.45, 0.14 * (k + 1), f1 - 3 + k * 0.3],
      CONCRETE,
    );
}

/** The low building north of the hotel, racks of panels on its tiles, and the hut by it. */
function north(l: Local): void {
  for (const rect of NORTH_PARTS) {
    block(l, rect, 3.6);
    windows(l, rect, ['n', 's', 'e', 'w'], [0]);
    hipRoof(l, rect, 3.6, 1.9);
  }
  const [x0, x1, z0, z1] = NORTH_PARTS[0];
  const mz = (z0 + z1) / 2;
  for (let x = x0 + 3.5; x < x1 - 4; x += 2.4) {
    const y = (z: number) => 3.6 + 1.9 * (1 - Math.abs(z - mz) / 4.5) + 0.3;
    l.fan(
      'solar',
      [
        [x, y(mz + 0.6), mz + 0.6],
        [x + 2, y(mz + 0.6), mz + 0.6],
        [x + 2, y(mz + 3), mz + 3],
        [x, y(mz + 3), mz + 3],
      ],
      '#ffffff',
      [0, 1, 0.4],
      (p) => [p[0], p[2]],
    );
  }
}

/** A bungalow: cream walls, a tiled pyramid roof, a door and windows on the south side under a porch. */
function bungalow(l: Local): void {
  const h = BUNGALOW_HALF;
  const rect: Rect = [-h, h, -h, h];
  block(l, rect, 2.8);
  windows(l, rect, ['n', 'e', 'w'], [0], { pitch: 3.2 });
  onFace(l, rect, 's', [3.2, 4.4], [0.1, 2.3], 0.05, 'paint', TIMBER);
  for (const a of [1, 5.2])
    onFace(l, rect, 's', [a, a + 1.3], [0.95, 2.2], 0.05, 'glass', WINDOW);
  hipRoof(l, rect, 2.8, 2.3, 0.6);
  // the porch and its rail
  l.box('concrete', [-h, -FOOT, h], [h, 0.18, h + 1.7], CONCRETE);
  for (const x of [-h + 0.1, -0.9, 0.9, h - 0.1]) {
    post(l, x, h + 1.6, 0.05, 0.18, 2.45, TIMBER, 'paint');
  }
  for (const [a, b] of [
    [-h + 0.1, -0.9],
    [0.9, h - 0.1],
  ])
    l.box('paint', [a, 0.95, h + 1.57], [b, 1.03, h + 1.63], TIMBER);
  l.roof(
    [
      [-h - 0.1, 2.35, h + 1.85],
      [h + 0.1, 2.35, h + 1.85],
      [h + 0.1, 2.75, h + 0.3],
      [-h - 0.1, 2.75, h + 0.3],
    ],
    { color: TILE_TINT, trim: [0] },
  );
}

/** The low white blocks, rows of solar panels on their flat roofs. */
function solarBlock(l: Local, w: number, d: number): void {
  const rect = rectOf(w, d);
  block(l, rect, 3.5, WHITE);
  windows(l, rect, ['n', 's', 'e', 'w'], [0], { w: 1.4, h: 1.2, pitch: 3 });
  flatRoof(l, rect, 3.5);
  const [x0, x1, z0, z1] = rect;
  // strips along z, tilted a little to the east
  for (let x = x0 + 1; x + 2.6 < x1; x += 3.6)
    l.fan(
      'solar',
      [
        [x, 4.55, z0 + 1],
        [x + 2.6, 4.2, z0 + 1],
        [x + 2.6, 4.2, z1 - 1],
        [x, 4.55, z1 - 1],
      ],
      '#ffffff',
      [0.1, 1, 0],
      (p) => [p[0], p[2]],
    );
}

/** A camp pavilion: low tan wings under gabled tiles round a middle. */
function pavilion(
  l: Local,
  frame: () => Local,
  arms: [number, number][],
): void {
  for (const [yaw, len] of arms) {
    const arm = frame();
    arm.m.multiply(new Matrix4().makeRotationY(-yaw));
    const rect: Rect = [0, len, -2.2, 2.2];
    block(arm, rect, 2.6, TAN);
    windows(arm, rect, ['n', 's', 'e'], [0], { w: 1, h: 1.1, pitch: 2.4 });
    gableRoof(arm, rect, 2.6, 1.5, false, TAN);
  }
  post(l, 0, 0, 1.7, -FOOT, 3, TAN, 'paint');
  cone(l, 0, 0, 2.9, 3, 2.2, 8);
}

/** A tiled cone roof of `sides` faces, its eaves at `y`. */
function cone(
  l: Local,
  x: number,
  z: number,
  r: number,
  y: number,
  rise: number,
  sides: number,
): void {
  const at = (k: number): V3 => {
    const a = (k / sides) * Math.PI * 2;
    return [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
  };
  for (let k = 0; k < sides; k++)
    l.roof([at(k + 1), at(k), [x, y + rise, z]], {
      color: TILE_TINT,
      trim: [0],
    });
}

function hut(l: Local, w: number, d: number): void {
  const rect = rectOf(w, d);
  block(l, rect, 2.6, TAN);
  onFace(
    l,
    rect,
    's',
    [w / 2 - 0.5, w / 2 + 0.5],
    [0.1, 2.1],
    0.05,
    'paint',
    TIMBER,
  );
  windows(l, rect, ['n', 'e', 'w'], [0], { w: 1, h: 1, pitch: 2.6 });
  hipRoof(l, rect, 2.6, 1.7);
}

/** An open timber gazebo under a tiled cone roof, on a raised deck. */
function gazebo(l: Local, r: number, deck: number): void {
  post(l, 0, 0, r, -FOOT, deck, STONE, 'paint');
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const b = ((k + 1) / 8) * Math.PI * 2;
    const p = (t: number): [number, number] => [
      Math.cos(t) * (r - 0.25),
      Math.sin(t) * (r - 0.25),
    ];
    post(l, ...p(a), 0.08, deck, deck + 2.5, TIMBER, 'paint');
    // the rail, one side left open for the steps
    if (k === 1) continue;
    const [ax, az] = p(a);
    const [bx, bz] = p(b);
    const g = new CylinderGeometry(0.05, 0.05, Math.hypot(bx - ax, bz - az), 5);
    g.rotateZ(Math.PI / 2);
    g.rotateY(-Math.atan2(bz - az, bx - ax));
    g.translate((ax + bx) / 2, deck + 0.95, (az + bz) / 2);
    l.add('paint', g, TIMBER);
  }
  cone(l, 0, 0, r + 0.5, deck + 2.5, 1.6, 8);
}

/** The small stone church: a nave under tiles, an apse to the east, two grey domes on octagonal drums. */
function church(l: Local): void {
  const rect = CHURCH_RECT;
  const [x0, x1, z0, z1] = rect;
  block(l, rect, 3.4, CHURCH_STONE);
  gableRoof(l, rect, 3.4, 1.4, false, CHURCH_STONE, { over: 0.3 });
  const apse = new CylinderGeometry(1.7, 1.7, 2.8 + FOOT, 10);
  apse.translate(x1, (2.8 - FOOT) / 2, 0);
  l.add('render', apse, CHURCH_STONE);
  cone(l, x1, 0, 1.95, 2.8, 0.9, 10);
  for (const [x, r, y] of [
    [-0.4, 1.45, 5.7],
    [-3, 0.95, 5],
  ]) {
    const drum = new CylinderGeometry(r, r, y - 3.4, 8);
    drum.translate(x, (y + 3.4) / 2, 0);
    l.add('render', drum, CHURCH_STONE);
    for (let k = 0; k < 8; k++) {
      const a = ((k + 0.5) / 8) * Math.PI * 2;
      const face = r * Math.cos(Math.PI / 8);
      const g = new CylinderGeometry(0.14, 0.14, 0.7, 6);
      g.scale(1, 1, 0.3);
      g.rotateY(-a + Math.PI / 2);
      g.translate(x + Math.cos(a) * face, y - 0.65, Math.sin(a) * face);
      l.add('paint', g, WINDOW);
    }
    const dome = new SphereGeometry(
      r * 1.06,
      12,
      6,
      0,
      Math.PI * 2,
      0,
      Math.PI / 2,
    );
    dome.scale(1, 0.75, 1);
    dome.translate(x, y, 0);
    l.add('metal', dome, DOME);
    post(l, x, 0, 0.04, y + r * 0.75, y + r * 0.75 + 0.8, DARK);
    l.box(
      'metal',
      [x - 0.24, y + r * 0.75 + 0.5, -0.03],
      [x + 0.24, y + r * 0.75 + 0.57, 0.03],
      DARK,
    );
  }
  onFace(l, rect, 'w', [2.4, 3.6], [0.1, 2.3], 0.08, 'paint', TIMBER);
  for (const f of ['n', 's'] as const)
    for (const a of [1.8, 4.4, 7])
      onFace(l, rect, f, [a, a + 0.45], [1.3, 2.6], 0.05, 'glass', WINDOW);
  // its iron fence
  const [a, b, c, d] = [x0 - 2.5, x1 + 3.6, z0 - 2.5, z1 + 2.5];
  for (const [p, q] of [
    [
      [a, c],
      [b, c],
    ],
    [
      [b, c],
      [b, d],
    ],
    [
      [b, d],
      [a, d],
    ],
  ]) {
    const n = Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.4);
    for (let k = 0; k <= n; k++)
      post(
        l,
        p[0] + ((q[0] - p[0]) * k) / n,
        p[1] + ((q[1] - p[1]) * k) / n,
        0.015,
        -0.3,
        0.95,
        DARK,
      );
    l.box(
      'metal',
      [Math.min(p[0], q[0]) - 0.02, 0.82, Math.min(p[1], q[1]) - 0.02],
      [Math.max(p[0], q[0]) + 0.02, 0.86, Math.max(p[1], q[1]) + 0.02],
      DARK,
    );
  }
}

/** A frame at (x, z) standing on the land there. */
function at(
  world: World,
  bucket: Bucket,
  x: number,
  z: number,
  yaw = 0,
  y = world.analytic.height(x, z),
): Local {
  return new Local(bucket, 'resort', { x, z, yaw }, y);
}

/** A frame along the line from `a` to `b`: local x runs along it from its middle. */
function along(
  world: World,
  bucket: Bucket,
  [ax, az]: [number, number],
  [bx, bz]: [number, number],
  y?: number,
): [Local, number] {
  const site: Site = {
    x: (ax + bx) / 2,
    z: (az + bz) / 2,
    yaw: Math.atan2(bz - az, bx - ax),
  };
  return [
    at(world, bucket, site.x, site.z, site.yaw, y),
    Math.hypot(bx - ax, bz - az),
  ];
}

/** The pond's stone edge, the fountain on its little island, the duck house and the water wheel. */
function pond(world: World, bucket: Bucket): void {
  for (let i = 0; i < POND.length; i += 2) {
    const j = (i + 2) % POND.length;
    const [l, len] = along(
      world,
      bucket,
      [POND[i], POND[i + 1]],
      [POND[j], POND[j + 1]],
      POND_Y,
    );
    l.box(
      'rubble',
      [-len / 2 - 0.25, -1, -0.35],
      [len / 2 + 0.25, 0.5, 0.35],
      STONE,
    );
  }
  const f = at(world, bucket, ...FOUNTAIN, 0, POND_Y);
  post(f, 0, 0, 1.7, -2, 0.35, STONE, 'paint');
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    const g = new SphereGeometry(0.42, 6, 5);
    g.translate(Math.cos(a) * 1.45, 0.4, Math.sin(a) * 1.45);
    f.add('rubble', g, STONE);
  }
  const jet = new CylinderGeometry(0.03, 0.16, 2.6, 7, 1, true);
  jet.translate(0, 1.6, 0);
  f.add('paint', jet, '#e8f0f2');
  const spray = new SphereGeometry(0.28, 8, 5);
  spray.scale(1, 0.6, 1);
  spray.translate(0, 2.9, 0);
  f.add('paint', spray, '#e8f0f2');

  const duck = at(world, bucket, ...DUCK_HOUSE, 0.4, POND_Y);
  duck.box('paint', [-0.9, -0.1, -0.8], [0.9, 0.15, 0.8], TIMBER);
  duck.box('paint', [-0.5, 0.15, -0.4], [0.5, 0.75, 0.4], '#9a7248');
  duck.box('paint', [-0.15, 0.15, 0.39], [0.15, 0.5, 0.42], DARK);
  gableRoof(duck, [-0.5, 0.5, -0.4, 0.4], 0.75, 0.35, false, '#9a7248', {
    over: 0.12,
    sheet: '#7d3b2c',
  });

  const w = at(world, bucket, ...WHEEL, -0.4, POND_Y);
  const R = 1.6;
  for (const z of [-0.35, 0.35])
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const m = new Matrix4()
        .makeTranslation(0, R - 0.35, z)
        .multiply(new Matrix4().makeRotationZ(a));
      w.box(
        'paint',
        [-0.43, R - 0.06, -0.05],
        [0.43, R + 0.06, 0.05],
        TIMBER,
        m,
      );
      w.box('paint', [-0.04, 0, -0.04], [0.04, R, 0.04], TIMBER, m);
    }
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const m = new Matrix4()
      .makeTranslation(0, R - 0.35, 0)
      .multiply(new Matrix4().makeRotationZ(a));
    w.box('paint', [-0.04, R - 0.25, -0.4], [0.04, R + 0.15, 0.4], TIMBER, m);
  }
  for (const z of [-0.55, 0.55])
    w.box('paint', [-0.12, -1.2, z - 0.1], [0.12, R - 0.2, z + 0.1], TIMBER);
}

/** The empty pool: its floor a pool's depth down (a pad levels it), walls up to a coping round it. */
function pool(world: World, bucket: Bucket): void {
  const cx = POOL.reduce((s, p) => s + p[0], 0) / POOL.length;
  const cz = POOL.reduce((s, p) => s + p[1], 0) / POOL.length;
  const floor = world.analytic.height(cx, cz);
  const l = at(world, bucket, cx, cz, 0, floor);
  const pts = POOL.map(([x, z]) => new Vector2(x - cx, z - cz));
  for (const [i, j, k] of ShapeUtils.triangulateShape(pts, [])) {
    const v = (n: number): V3 => [pts[n].x, 0.04, pts[n].y];
    l.fan('concrete', [v(i), v(j), v(k)], POOL_GREY, [0, 1, 0], (p) => [
      p[0],
      p[2],
    ]);
  }
  // years of silt and dead leaves in patches
  for (const [x, z, r] of [
    [-3727, 732, 4.5],
    [-3712, 737, 3],
    [-3697, 722, 3.5],
    [-3709, 718, 2.5],
    [-3733, 724, 2],
  ]) {
    const n = 16;
    const rim = (k: number): V3 => {
      const a = (k / n) * Math.PI * 2;
      const d = r * (0.88 + 0.12 * Math.sin((k % n) * 1.9 + x));
      return [x - cx + Math.cos(a) * d, 0.055, z - cz + Math.sin(a) * d * 0.65];
    };
    for (let k = 0; k < n; k++)
      l.fan(
        'concrete',
        [[x - cx, 0.055, z - cz], rim(k), rim(k + 1)],
        '#a39f90',
        [0, 1, 0],
        (p) => [p[0], p[2]],
      );
  }
  // the walls up to the deck round it: as high as the highest land beside the pool
  const top =
    Math.max(
      ...POOL.map(([x, z]) => {
        const d = Math.hypot(x - cx, z - cz);
        return world.analytic.height(
          x + ((x - cx) / d) * 2,
          z + ((z - cz) / d) * 2,
        );
      }),
    ) -
    floor +
    0.12;
  const wall = (
    a: [number, number],
    b: [number, number],
    t: number,
    deck: number,
  ) => {
    const [w, len] = along(world, bucket, a, b, floor);
    // (which side of the line lies outside the pool)
    const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const yaw = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const s = inPoly(POOL, mx - Math.sin(yaw), mz + Math.cos(yaw)) ? -1 : 1;
    const [z0, z1] = s > 0 ? [-t, t + deck] : [-t - deck, t];
    w.box(
      'concrete',
      [-len / 2 - t, -0.2, z0],
      [len / 2 + t, top - 0.1, z1],
      POOL_GREY,
    );
    w.box(
      'concrete',
      [-len / 2 - t - 0.06, top - 0.1, z0 - 0.06],
      [len / 2 + t + 0.06, top, z1 + 0.06],
      CONCRETE,
    );
  };
  POOL.forEach((a, i) => wall(a, POOL[(i + 1) % POOL.length], 0.3, 1.3));
  for (const [a, b] of POOL_WALLS) wall(a, b, 0.2, 0);
}

/** The clipped hedges along the road, the flags and the drive's lamps, the camp's gate. */
function dressing(world: World, bucket: Bucket): void {
  for (const line of HEDGES)
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1];
      const [bx, bz] = line[i];
      // (in lengths short enough to follow the land)
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 4);
      for (let k = 0; k < n; k++) {
        const p = (t: number): [number, number] => [
          ax + (bx - ax) * t,
          az + (bz - az) * t,
        ];
        const [l, len] = along(world, bucket, p(k / n), p((k + 1) / n));
        l.box('leaf', [-len / 2, -0.3, -0.4], [len / 2, 0.75, 0.4], LEAF);
        // (a clipped top: close leafy knobs, none quite the same)
        for (let x = -len / 2 + 0.25; x < len / 2; x += 0.38)
          for (const side of [-0.2, 0.2]) {
            const j = Math.sin(x * 12.9 + k * 7.1 + side * 31);
            const g = new SphereGeometry(0.29 + 0.05 * j, 5, 4);
            g.translate(x, 0.76 + 0.07 * j, side + 0.05 * j);
            l.add('leaf', g, LEAF);
          }
      }
    }
  const flags: [number, number, string][] = [
    [-3622.5, 822, '#b8262c'],
    [-3622.2, 825, '#24459a'],
    [-3621.9, 828, '#e8e6df'],
  ];
  for (const [x, z, color] of flags) {
    const l = at(world, bucket, x, z);
    post(l, 0, 0, 0.06, -0.3, 7.5, '#c9ccd0');
    l.box('paint', [0.05, 6.3, -0.012], [1.8, 7.4, 0.012], color);
  }
  for (let z = 766; z <= 850; z += 14) {
    const l = at(world, bucket, -3610.5 - (z - 766) * 0.14, z);
    post(l, 0, 0, 0.055, -0.3, 3, DARK);
    const g = new SphereGeometry(0.22, 10, 7);
    g.translate(0, 3.15, 0);
    l.add('paint', g, '#f2efe2');
  }
  // the gate across the camp's road, swung shut
  const [gate, len] = along(world, bucket, [-3737, 846], [-3720, 831]);
  for (const x of [-len / 2, -2.8, 2.8, len / 2])
    gate.box('render', [x - 0.25, -0.5, -0.25], [x + 0.25, 1.9, 0.25], WHITE);
  for (let x = -len / 2 + 0.4; x < len / 2; x += 0.35)
    post(gate, x, 0, 0.018, -0.2, Math.abs(x) < 2.8 ? 1.7 : 1.3, DARK);
  for (const y of [0.3, 1.15])
    gate.box('metal', [-len / 2, y, -0.03], [len / 2, y + 0.06, 0.03], DARK);
}

export function* buildResort(world: World): Generator<void, Group> {
  const started = performance.now();
  const bucket = new Bucket();
  const stand = (x: number, z: number, yaw = 0) => at(world, bucket, x, z, yaw);
  hotel(stand(HOTEL.x, HOTEL.z, HOTEL.yaw));
  yield;
  north(stand(NORTH.x, NORTH.z, NORTH.yaw));
  hut(stand(HUT.x, HUT.z, HUT.yaw), 6, 6);
  for (const [x, z, yaw] of BUNGALOWS) bungalow(stand(x, z, yaw));
  yield;
  for (const [x, z, w, d, yaw] of SOLAR_BLOCKS)
    solarBlock(stand(x, z, yaw), w, d);
  const [x, z, w, d, yaw] = LONG_HOUSE;
  const long = stand(x, z, yaw);
  block(long, rectOf(w, d), 3.2, TAN);
  windows(long, rectOf(w, d), ['n', 's'], [0]);
  gableRoof(long, rectOf(w, d), 3.2, 2.2, false, TAN);
  for (const p of PAVILIONS)
    pavilion(stand(p.x, p.z), () => stand(p.x, p.z), p.arms);
  for (const [hx, hz, hw, hd, hy] of HUTS) hut(stand(hx, hz, hy), hw, hd);
  yield;
  gazebo(stand(...POND_GAZEBO), 3, 0.5);
  gazebo(stand(...CAMP_GAZEBO), 2.6, 1.2);
  church(stand(CHURCH.x, CHURCH.z, CHURCH.yaw));
  yield;
  pond(world, bucket);
  pool(world, bucket);
  dressing(world, bucket);
  yield;
  const group = bucket.build('resort', { own: true });
  // the drives, the lots and the terrace by the pond
  const ribbons = DRIVES.flatMap(({ pts, w }) =>
    pts.slice(1).map((b, i): [number, number][] => {
      const a = pts[i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      // (each length runs a little past its ends, so the bends close)
      const e = w / 4;
      const p = (t: number, s: number): [number, number] => [
        a[0] + ux * t - uz * s,
        a[1] + uz * t + ux * s,
      ];
      return [
        p(-e, -w / 2),
        p(len + e, -w / 2),
        p(len + e, w / 2),
        p(-e, w / 2),
      ];
    }),
  );
  // (one mesh a length: overlapping outlines in one mesh would fight each other)
  ribbons.forEach((r, i) => {
    group.add(
      lotAsphalt(`resort drive ${i}`, [r], world, 0.04 + (i % 4) * 0.004),
    );
  });
  yield;
  group.add(lotAsphalt('resort lots', LOTS, world, 0.065));
  group.add(lotAsphalt('resort terrace', [TERRACE], world, 0.08));
  console.info(
    `resort: ${bucket.triangles} triangles, ${Math.round(performance.now() - started)} ms`,
  );
  return group;
}
