import {
  BoxGeometry,
  BufferAttribute,
  Matrix4,
  PlaneGeometry,
  Vector3,
} from 'three';
import { Noise2D, smoothstep } from '../../../../../shared/noise';
import { Rng } from '../../../../../shared/rng';
import {
  gableRoof,
  gutter,
  hipRoof,
  onWall,
  pane,
  sheetPlane,
  shell,
  spots,
  windowOn,
  type Side,
  type Site,
} from '../../ajvatovci/farms/build';
import type { Local, V3 } from '../../ajvatovci/hilltop/build/shapes';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';
import type { BuildingDef } from '../../shared/types';
import { PORCH, type Cottage } from './layout';
import { CORE, core, courses, stackedWalls } from './stacked-stone';

/**
 * The hamlets' own houses, each in its frame as the village farms' are (ajvatovci/farms/build.ts): x along the long side,
 * y up from the floor, the front wall on side `front`.
 */

/** The stone walls' scan under this tint: warm brown fieldstone. */
const STONE = '#e6cfae';
const WOOD = '#6e543c';
const PALE_WOOD = '#8d7a62';
const free = (): boolean => true;

/** A plank door: boards in a dark frame. */
function plankDoor(
  l: Local,
  b: BuildingDef,
  s: Side,
  u: number,
  [w, y0, h]: [number, number, number],
  color: string,
): void {
  onWall(
    l,
    b,
    s,
    'paint',
    [u - w / 2 - 0.09, u + w / 2 + 0.09],
    [y0, y0 + h + 0.09],
    [0, 0.05],
    '#3d2f24',
  );
  const n = Math.round(w / 0.17);
  for (let i = 0; i < n; i++) {
    const a = u - w / 2 + (w * i) / n;
    onWall(
      l,
      b,
      s,
      'timberPost',
      [a + 0.006, a + w / n - 0.006],
      [y0 + 0.03, y0 + h],
      [0.05, 0.08],
      color,
    );
  }
}

/** Two planes of old split stone on boards, laid over each other in rows. */
function slabRoof(
  l: Local,
  b: BuildingDef,
  h: number,
  pitch: number,
  over: number,
  color: string,
  wall: { key: MatKey; color: string },
): void {
  const t = Math.tan(pitch);
  const [W, D] = [b.w / 2 + over, b.d / 2 + over];
  const top = h + (b.d / 2) * t;
  for (const s of [1, -1]) {
    sheetPlane(
      l,
      [
        [-W * s, h - over * t, D * s],
        [W * s, h - over * t, D * s],
        [W * s, top, 0],
        [-W * s, top, 0],
      ],
      color,
      'shingles',
    );
    const x = (s * b.w) / 2;
    l.fan(
      wall.key,
      [
        [x, h, -b.d / 2],
        [x, h, b.d / 2],
        [x, top - 0.05, 0],
      ],
      wall.color,
      [s, 0, 0],
      (p) => [p[2], p[1]],
    );
  }
  l.box('shingles', [-W, top - 0.03, -0.2], [W, top + 0.07, 0.2], color);
}

/** An old village house: low rooms in rubble or lime render, small windows, a plank door, a porch on posts. */
export function cottage(
  l: Local,
  b: BuildingDef,
  m: Cottage,
  { front, foot, ground }: Site,
): void {
  const [pitch, over] = [m.slabs ? 0.36 : 0.46, 0.4];
  const h = b.h;
  const wall = m.stone
    ? { key: 'drystone' as MatKey, color: STONE }
    : { key: 'render' as MatKey, color: m.color };
  // Two floors: the lower one in stone, lime render over it.
  const two = b.floors > 1;
  const upper = two ? { key: 'render' as MatKey, color: m.color } : wall;
  const y0 = 0.35;
  const floor = two ? y0 + (h - y0) / 2 : h;
  shell(l, b, wall.key, wall.color, y0, floor, foot);
  l.box(
    'drystone',
    [-b.w / 2 - 0.05, foot, -b.d / 2 - 0.05],
    [b.w / 2 + 0.05, y0, b.d / 2 + 0.05],
    '#cdbb9f',
  );
  if (two)
    l.box(
      upper.key,
      [-b.w / 2 - 0.02, floor, -b.d / 2 - 0.02],
      [b.w / 2 + 0.02, h, b.d / 2 + 0.02],
      upper.color,
    );

  const fs: Side = { axis: 'z', sign: front };
  const bs: Side = { axis: 'z', sign: -front };
  const ends: Side[] = [
    { axis: 'x', sign: 1 },
    { axis: 'x', sign: -1 },
  ];
  const door = m.store ? b.w * 0.18 : 0;
  const width = m.store ? Math.min(2.1, b.w * 0.4) : 1;
  plankDoor(
    l,
    b,
    fs,
    door,
    [width, m.store ? 0.06 : y0, Math.min(2, h - 0.5)],
    m.store ? PALE_WOOD : WOOD,
  );
  if (!m.store) {
    onWall(l, b, fs, 'wall', [-0.7, 0.7], [0, y0 / 2], [0, 0.7], '#a49b8b');
    onWall(l, b, fs, 'wall', [-0.6, 0.6], [y0 / 2, y0], [0, 0.4], '#a49b8b');
  }
  const window = (s: Side, u: number, y: number) =>
    windowOn(l, b, s, u, y, 0.85, 1, {
      frame: m.stone && !two ? '#5b4632' : '#e8e4da',
      sill: '#b9ae9c',
      free,
    });
  for (const [s, half] of [
    [fs, b.w / 2],
    [bs, b.w / 2],
    ...ends.map((e): [Side, number] => [e, b.d / 2]),
  ] as [Side, number][])
    for (const u of spots(half, 2.9, 0.9)) {
      if (m.store) {
        // A slit under the eaves of the back and the ends.
        if (s !== fs)
          onWall(
            l,
            b,
            s,
            'paint',
            [u - 0.22, u + 0.22],
            [h - 0.75, h - 0.45],
            [0, 0.02],
            '#1d1a17',
          );
        continue;
      }
      if (s !== fs || Math.abs(u - door) > 1.1)
        window(s, u, y0 + (floor - y0) * 0.55);
      if (two) window(s, u, floor + (h - floor) * 0.52);
    }

  if (m.slabs) slabRoof(l, b, h, pitch, over, m.roof, upper);
  else if (m.hip)
    gutter(
      l,
      b,
      front * (b.d / 2 + over),
      hipRoof(l, b, h, pitch, over, m.roof, 'tiles'),
      free,
    );
  else
    gableRoof(l, b, h, pitch, over, m.roof, {
      tiles: true,
      wallKey: upper.key,
      wall: upper.color,
    });
  // The rafters' ends under the front and back eaves.
  for (let x = -b.w / 2 + 0.3; x < b.w / 2; x += 0.62)
    for (const s of [fs, bs])
      onWall(
        l,
        b,
        s,
        'timber',
        [x - 0.045, x + 0.045],
        [h - 0.19 - over * Math.tan(pitch) * 0.7, h - 0.1],
        [0, over - 0.06],
        '#5c4735',
      );
  if (!m.store) {
    const [x, z] = [b.w * 0.27, -front * b.d * 0.12];
    const ridge = h + (b.d / 2) * Math.tan(pitch);
    l.box(
      'brick',
      [x - 0.27, h, z - 0.27],
      [x + 0.27, ridge + 0.65, z + 0.27],
      '#d9cfc4',
    );
    l.box(
      'wall',
      [x - 0.34, ridge + 0.65, z - 0.34],
      [x + 0.34, ridge + 0.73, z + 0.34],
      '#8f8b84',
    );
  }
  if (m.porch) porch(l, b, m, front, ground, h, two ? floor : y0);
}

/**
 * The long house of dark fieldstone in the hazelnut farm's yard. Its north end (-x) is open under the roof: a wall on the
 * east only, a wooden post in the corner, the door and a window in the pale wall behind.
 */
export function porchHouse(
  l: Local,
  b: BuildingDef,
  { foot, ground }: Site,
): void {
  const [W, D, h] = [b.w / 2, b.d / 2, b.h];
  const [pitch, over] = [0.46, 0.4];
  const inner = -W + PORCH;
  // The old walls, stone on stone: the house and the porch's east wall.
  const low = Math.min(ground(W - 1.2, D), 0.5) + 0.04;
  const thick = 0.45;
  core(l, [inner, foot, -D], [W, h, D]);
  core(l, [-W, foot, -D], [inner + 0.2, h, -D + thick]);
  const ys = courses(0x5701, foot, h);
  stackedWalls(l, 0x5702, ys, [
    {
      ...{ axis: 'z', sign: 1, at: D, from: inner, to: W },
      corners: ['all', 'even'],
      hole: [
        [W - 1.6, W - 0.8],
        [low, low + 0.62],
      ],
    },
    {
      ...{ axis: 'x', sign: 1, at: W, from: -D, to: D },
      corners: ['even', 'odd'],
    },
    {
      ...{ axis: 'z', sign: -1, at: -D, from: inner, to: W },
      corners: ['none', 'odd'],
    },
    {
      ...{ axis: 'z', sign: -1, at: -D, from: -W, to: inner },
      corners: ['all', 'none'],
      through: thick,
    },
  ]);
  l.box(
    'wall',
    [-W + 0.08, foot, -D + 0.1],
    [inner, 0.06, D - 0.08],
    '#a8a195',
  );
  // A wooden post in the corner, beams from it to the walls, boards over the porch.
  l.box(
    'timberPost',
    [-W + 0.11, 0.05, D - 0.31],
    [-W + 0.31, h - 0.2, D - 0.11],
    WOOD,
  );
  l.box('timber', [-W, h - 0.2, D - 0.32], [inner, h, D - 0.1], WOOD);
  l.box('timber', [-W + 0.1, h - 0.2, -D], [-W + 0.32, h, D - 0.1], WOOD);
  l.box('timber', [-W, h, -D], [inner, h + 0.04, D], PALE_WOOD);
  // The wall under the porch, its door at the yard's end and its window.
  const back: BuildingDef = { ...b, w: -inner * 2 };
  const north: Side = { axis: 'x', sign: -1 };
  onWall(
    l,
    back,
    north,
    'render',
    [-D + 0.4, D - 0.38],
    [0.06, h],
    [0, 0.03],
    '#c3c8bd',
  );
  const door = D - 0.95;
  onWall(
    l,
    back,
    north,
    'paint',
    [door - 0.5, door + 0.5],
    [0.06, 2.12],
    [0.03, 0.07],
    '#8f938c',
  );
  onWall(
    l,
    back,
    north,
    'paint',
    [door - 0.43, door + 0.43],
    [0.1, 2.05],
    [0.07, 0.09],
    '#e1e4e0',
  );
  onWall(
    l,
    back,
    north,
    'metal',
    [door - 0.36, door - 0.24],
    [1.04, 1.08],
    [0.09, 0.14],
    '#5c5f60',
  );
  const frame = { frame: '#d9dbd4', sill: '#b9ae9c', free };
  windowOn(l, back, north, -0.75, 1.45, 0.95, 1, frame);
  // To the yard: bare stone, one small window under the eaves, the cellar's hatch where the ground falls away.
  const west: Side = { axis: 'z', sign: 1 };
  windowOn(l, b, west, W - 2.4, h - 0.75, 0.6, 0.55, frame);
  onWall(
    l,
    b,
    west,
    'paint',
    [W - 1.6, W - 0.8],
    [low, low + 0.5],
    [-CORE, 0.015 - CORE],
    '#14110f',
  );
  onWall(
    l,
    b,
    west,
    'timberPost',
    [W - 1.85, W - 0.55],
    [low + 0.5, low + 0.62],
    [-0.05, 0.06],
    PALE_WOOD,
  );
  windowOn(l, b, { axis: 'x', sign: 1 }, 0, 1.6, 0.8, 0.9, frame);

  const eave = hipRoof(l, b, h, pitch, over, '#d2f2f8', 'tiles');
  const [X, Z] = [W + over, D + over];
  for (const k of [1, -1]) {
    const [x, z] = [k * X, k * Z];
    const [x1, z1] = [x + k * 0.05, z + k * 0.05];
    const [lo, hi] = [eave - 0.2, eave - 0.005];
    l.box('timber', [-X, lo, Math.min(z, z1)], [X, hi, Math.max(z, z1)], WOOD);
    l.box('timber', [Math.min(x, x1), lo, -Z], [Math.max(x, x1), hi, Z], WOOD);
  }
  // Pale mortar under the hips' tiles and the ridge's.
  const t = Math.tan(pitch);
  const top = h + D * t;
  const ridge = (b.w - b.d) / 2;
  for (const sx of [1, -1])
    for (const sz of [1, -1]) {
      const a = new Vector3(sx * (W + over), h - over * t, sz * (D + over));
      const c = new Vector3(sx * ridge, top, 0);
      const along = c.clone().sub(a);
      const long = along.length();
      along.normalize();
      const side = new Vector3(0, 1, 0).cross(along).normalize();
      l.add(
        'render',
        new BoxGeometry(long, 0.07, 0.17),
        '#d9c6b2',
        new Matrix4()
          .makeBasis(along, along.clone().cross(side).negate(), side)
          .setPosition(a.add(c).multiplyScalar(0.5)),
      );
    }
}

/** A tiled lean-to on wooden posts along the front, a rail between them; on a second floor its deck too. */
function porch(
  l: Local,
  b: BuildingDef,
  m: Cottage,
  front: number,
  ground: Site['ground'],
  h: number,
  floor: number,
): void {
  const deep = 1.7;
  const [z0, z1] = [front * (b.d / 2), front * (b.d / 2 + deep)];
  const half = b.w / 2 - 0.2;
  const [high, low] = [h - 0.22, h - 0.75];
  l.roof(
    [
      [-half - 0.25, low, z1 + front * 0.3],
      [half + 0.25, low, z1 + front * 0.3],
      [half + 0.25, high, z0],
      [-half - 0.25, high, z0],
    ],
    { color: m.roof, trim: [0, 1, 3], soffit: '#5a4636' },
  );
  const n = Math.max(3, Math.round((2 * half) / 2.3));
  const zs = (a: number, c: number): [number, number] => [
    Math.min(a, c),
    Math.max(a, c),
  ];
  const [p0, p1] = zs(z1 - front * 0.12, z1);
  const upstairs = floor > 1;
  l.box(
    upstairs ? 'timber' : 'wall',
    [
      -half,
      upstairs ? floor - 0.16 : Math.min(0, ground(0, z1)) - 0.4,
      zs(z0, z1)[0],
    ],
    [half, floor, zs(z0, z1)[1]],
    upstairs ? WOOD : '#a89f90',
  );
  for (let i = 0; i <= n; i++) {
    const x = -half + (2 * half * i) / n;
    const y = upstairs ? Math.min(0, ground(x, z1)) - 0.3 : floor;
    l.box(
      'timberPost',
      [x - 0.07, y, p0],
      [x + 0.07, low + 0.1, p1],
      PALE_WOOD,
    );
    // (an opening before the door)
    const mid = x + half / n;
    if (i === n || (!upstairs && Math.abs(mid) < 1.4)) continue;
    const to = x + (2 * half) / n;
    for (const y1 of [0.12, 0.88])
      l.box(
        'timber',
        [x, floor + y1, p0 + 0.03],
        [to, floor + y1 + 0.07, p1 - 0.03],
        PALE_WOOD,
      );
    for (let k = x + 0.2; k < to - 0.1; k += 0.2)
      l.box(
        'timberPost',
        [k - 0.02, floor + 0.15, p0 + 0.04],
        [k + 0.02, floor + 0.9, p1 - 0.04],
        PALE_WOOD,
      );
  }
  l.box('timber', [-half, low - 0.06, p0], [half, low + 0.12, p1], WOOD);
}

/**
 * The old house right at the road: walls of fieldstone laid in clay and plastered with it, worn off the bigger stones; one
 * new white window high up in it, green tin along the eave, a hip roof.
 */
export function mudHouse(
  l: Local,
  b: BuildingDef,
  { front, foot }: Site,
): void {
  const h = b.h;
  const [W, D] = [b.w / 2, b.d / 2];
  shell(l, b, 'drystone', STONE, 0.05, h, foot);
  l.box(
    'drystone',
    [-W - 0.07, foot, -D - 0.07],
    [W + 0.07, 0.3, D + 0.07],
    '#c9b595',
  );
  const sides: [Side, number][] = [
    [{ axis: 'z', sign: 1 }, W],
    [{ axis: 'z', sign: -1 }, W],
    [{ axis: 'x', sign: 1 }, D],
    [{ axis: 'x', sign: -1 }, D],
  ];
  // The clay, thickest under the eave, gone in patches where the rain gets at it.
  const noise = new Noise2D(0x2165);
  for (const [s, half] of sides) {
    const [nu, ny] = [Math.round((2 * half) / 0.3), Math.round(h / 0.3)];
    const g = new PlaneGeometry(2 * half, h, nu, ny);
    const [pos, uv] = [g.attributes.position, g.attributes.uv];
    const color: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      const [u, y] = [pos.getX(i), pos.getY(i) + h / 2];
      const k = u + 40 * (s.axis === 'z' ? s.sign : 2 * s.sign);
      const n =
        noise.noise2(k * 0.55, y * 0.75) + 0.6 * noise.noise2(k * 1.9, y * 2.3);
      const shade = 1 + 0.12 * noise.noise2(k * 0.3, y * 0.5 + 9);
      color.push(
        1.12 * shade,
        0.92 * shade,
        0.68 * shade,
        0.9 * smoothstep(-0.35, 0.45, n + 0.55 * (y / h) - 0.1),
      );
      uv.setXY(i, k / 2.6, y / 2.6);
    }
    g.setAttribute('color', new BufferAttribute(new Float32Array(color), 4));
    const turn =
      s.axis === 'z' ? (s.sign > 0 ? 0 : Math.PI) : (s.sign * Math.PI) / 2;
    const off = 0.02 + (s.axis === 'z' ? D : W);
    l.add(
      'gritTint',
      g,
      '#ffffff',
      new Matrix4()
        .makeRotationY(turn)
        .multiply(new Matrix4().makeTranslation(0, h / 2, off)),
    );
  }
  /** The road window: along the wall, its middle's height. */
  const [wu, wy] = [front * 1.6, 3];
  // The window to the road in its patch of white plaster; small old ones elsewhere.
  const fs: Side = { axis: 'z', sign: front };
  onWall(
    l,
    b,
    fs,
    'render',
    [wu - 0.78, wu + 0.78],
    [wy - 0.76, wy + 0.76],
    [0, 0.03],
    '#eeeae0',
  );
  windowOn(l, b, fs, wu, wy, 1.15, 1.05, { frame: '#f4f3ef', free });
  for (const [s, u] of [
    [{ axis: 'z', sign: -front }, -1.8],
    [{ axis: 'z', sign: -front }, 1.8],
    [{ axis: 'x', sign: 1 }, 0.8],
    [{ axis: 'x', sign: -1 }, -0.8],
  ] as [Side, number][])
    windowOn(l, b, s, u, 2.9, 0.8, 0.95, { frame: '#6b4f38', free });
  plankDoor(l, b, { axis: 'z', sign: -front }, 0, [1.1, 0.05, 2], WOOD);
  const [pitch, over] = [0.42, 0.32];
  const eave = hipRoof(l, b, h, pitch, over, '#c2e6f2', 'tiles', 3);
  // Rafters' ends, the tin along the eave.
  for (const [s, half] of sides)
    for (let u = -half + 0.25; u < half; u += 0.75)
      onWall(
        l,
        b,
        s,
        'timber',
        [u - 0.06, u + 0.06],
        [h - 0.3, h - 0.17],
        [0, over - 0.08],
        '#6a4a30',
      );
  l.box(
    'metal',
    [-W - over, eave - 0.12, front * (D + over) - 0.04],
    [W + over, eave + 0.06, front * (D + over) + 0.04],
    '#5f7a6c',
  );
}

/** The low stone lean-to along the road beside it: its roof of grey slabs falls to the road. */
export function leanTo(l: Local, b: BuildingDef, { front, foot }: Site): void {
  const [W, D] = [b.w / 2, b.d / 2];
  const [low, high] = [b.h, b.h + 1];
  const y = (z: number) => low + ((high - low) * (D - front * z)) / (2 * D);
  const uv = (p: V3): [number, number] => [p[0] + p[2], p[1]];
  for (const s of [1, -1]) {
    const top = y(s * D);
    l.fan(
      'drystone',
      [
        [-W, foot, s * D],
        [W, foot, s * D],
        [W, top, s * D],
        [-W, top, s * D],
      ],
      STONE,
      [0, 0, s],
      uv,
    );
    l.fan(
      'drystone',
      [
        [s * W, foot, -D],
        [s * W, foot, D],
        [s * W, y(D), D],
        [s * W, y(-D), -D],
      ],
      STONE,
      [s, 0, 0],
      uv,
    );
  }
  const o = 0.3;
  const k = (high - low) / (2 * D);
  sheetPlane(
    l,
    [
      [-W - o, low - o * k + 0.05, front * (D + o)],
      [W + o, low - o * k + 0.05, front * (D + o)],
      [W + o, high + 0.05, -front * D],
      [-W - o, high + 0.05, -front * D],
    ],
    '#aaa8a1',
    'shingles',
  );
  plankDoor(
    l,
    b,
    { axis: 'x', sign: 1 },
    0,
    [1, 0.05, Math.min(1.8, low - 0.15)],
    PALE_WOOD,
  );
}

/**
 * The long barn: a windowless wall of fieldstone to the road, flat stones along its top under the eave, an old tiled roof that has
 * sagged between its trusses.
 */
export function stoneBarn(
  l: Local,
  b: BuildingDef,
  { front, foot }: Site,
): void {
  const h = b.h;
  const [W, D] = [b.w / 2, b.d / 2];
  const noise = new Noise2D(0x2226);
  shell(l, b, 'drystone', STONE, 0.02, h, foot);
  l.box('drystone', [-W, foot, -D], [W, 0.05, D], STONE);
  const rise = D * Math.tan(0.52);
  const over = 0.34;
  /** How far the roof has sunk there (m): less at the walls. */
  const sag = (x: number, v: number) =>
    v * (0.05 + 0.09 * noise.noise2(x * 0.16, 4) - 0.035 * Math.cos(x * 0.85));
  const n = Math.round(b.w / 0.9);
  const long = Math.hypot(D + over, rise);
  const X = W + 0.25;
  const at = (i: number, v: number, s: number, under = 0): V3 => {
    const x = -X + (2 * X * i) / n;
    const out = (D + over) * (1 - v);
    const y = h + 0.1 + (rise * (D - out)) / D;
    return [x, y - sag(x, v) - under, s * out];
  };
  for (const s of [1, -1]) {
    for (let i = 0; i < n; i++)
      for (const [v0, v1] of [
        [0, 0.5],
        [0.5, 1],
      ]) {
        const q = [
          at(i, v0, s),
          at(i + 1, v0, s),
          at(i + 1, v1, s),
          at(i, v1, s),
        ];
        const old = 0.92 + 0.12 * noise.noise2(i * 0.7, v0 * 3 + s);
        // (weathered in patches: brown to red)
        const tone = ['#8fbcc6', '#a2c6c4', '#84aab2'][
          Math.floor(3 * Math.abs(noise.noise2(i * 0.41, 9 + v0 + s))) % 3
        ];
        l.fan('tiles', q, tone, [0, 1, s * 0.6], (p) => [
          p[0],
          (old - 0.92) * 0.2 + long * (1 - Math.abs(p[2]) / (D + over)),
        ]);
      }
    // Boards under the overhang, the edge of the tiles.
    l.fan(
      'timber',
      [
        at(0, 0, s, 0.07),
        at(n, 0, s, 0.07),
        at(n, 0.25, s, 0.07),
        at(0, 0.25, s, 0.07),
      ],
      '#5a4636',
      [0, -1, 0],
      (p) => [p[0], p[2]],
    );
    for (let i = 0; i < n; i++)
      l.fan(
        'tiles',
        [
          at(i, 0, s),
          at(i + 1, 0, s),
          at(i + 1, 0, s, 0.06),
          at(i, 0, s, 0.06),
        ],
        '#7fa2aa',
        [0, 0, s],
        (p) => [p[0], p[1]],
      );
    // The gable ends.
    const x = s * W;
    l.fan(
      'drystone',
      [
        [x, h, -D],
        [x, h, D],
        [x, h + rise - 0.02, 0],
      ],
      STONE,
      [s, 0, 0],
      (p) => [p[2], p[1]],
    );
  }
  for (let i = 0; i < n; i++) {
    const [a, c] = [at(i, 1, 1), at(i + 1, 1, 1)];
    l.fan(
      'tiles',
      [
        [a[0], a[1] - 0.02, -0.16],
        [c[0], c[1] - 0.02, -0.16],
        [c[0], c[1] + 0.09, 0],
        [a[0], a[1] + 0.09, 0],
      ],
      '#8fbcc6',
      [0, 1, -0.5],
      (p) => [p[0], p[2]],
    );
    l.fan(
      'tiles',
      [
        [a[0], a[1] + 0.09, 0],
        [c[0], c[1] + 0.09, 0],
        [c[0], c[1] - 0.02, 0.16],
        [a[0], a[1] - 0.02, 0.16],
      ],
      '#8fbcc6',
      [0, 1, 0.5],
      (p) => [p[0], p[2]],
    );
  }
  // The flat stones on top of the walls, each a little out of line.
  const rng = new Rng(0x4226);
  for (const s of [1, -1])
    for (let x = -W; x < W - 0.2;) {
      const w = rng.range(0.45, 1.05);
      const y = h - 0.2 + rng.range(-0.015, 0.02);
      const o = D + rng.range(0.1, 0.24);
      l.box(
        'limestone',
        [x + 0.01, y, Math.min(s * (D - 0.1), s * o)],
        [
          Math.min(W, x + w) - 0.01,
          y + rng.range(0.05, 0.09),
          Math.max(s * (D - 0.1), s * o),
        ],
        ['#9b9890', '#8b887f', '#aaa59a'][Math.floor(rng.next() * 3)],
      );
      x += w;
    }
  plankDoor(l, b, { axis: 'z', sign: -front }, -4, [2.2, 0.05, 1.9], PALE_WOOD);
  plankDoor(l, b, { axis: 'z', sign: -front }, 5, [1.2, 0.05, 1.8], PALE_WOOD);
}

/**
 * The new white house: one floor under a very low roof whose near half stands a step higher, a grey base, wide white
 * doors on the yard's side behind a corner of grey brick, a glazed entrance in the far corner. Its gable (local -x) looks to
 * the road, the yard is on +z.
 */
export function villa(l: Local, b: BuildingDef, { foot }: Site): void {
  const [W, D] = [b.w / 2, b.d / 2];
  const h = b.h;
  const [WALL, BASE, TRIM, GREY] = ['#f0ecdf', '#8d8f91', '#e9e7e1', '#a7a49c'];
  /** The roof's top edge lies this far off the middle (towards -z). */
  const ridge = -1.4;
  const top = h + 1.35;
  const back = -D;
  shell(l, b, 'render', WALL, 0.12, h, foot);
  l.box('wall', [-W - 0.02, foot, -D - 0.02], [W + 0.02, 0.62, D + 0.02], BASE);
  // A terrace of pale slabs round it.
  l.box(
    'wall',
    [-W - 0.9, foot, -D - 0.9],
    [W + 1.4, 0.06, D + 3.4],
    '#cfccc4',
  );
  const roofAt = (z: number) =>
    z < ridge
      ? top - ((top - h) * (ridge - z)) / (ridge - back)
      : top - 0.32 - ((top - 0.32 - h) * (z - ridge)) / (D - ridge);
  const over = 0.45;
  const X = W + over;
  for (const z0 of [back - over, D + over]) {
    const s = Math.sign(z0);
    const [y0, y1] = [s < 0 ? h - 0.13 : h - 0.08, s < 0 ? top : top - 0.32];
    sheetPlane(
      l,
      [
        [-X, y0, z0],
        [X, y0, z0],
        [X, y1, ridge],
        [-X, y1, ridge],
      ],
      '#dcdcd6',
    );
    // Its deep pale edge.
    l.box(
      'paint',
      [-X, y0 - 0.22, Math.min(z0, z0 + s * 0.03)],
      [X, y0 + 0.02, Math.max(z0, z0 + s * 0.03)],
      TRIM,
    );
  }
  // The step between the two halves, dark glass.
  l.box(
    'paint',
    [-X + 0.05, top - 0.42, ridge - 0.06],
    [X - 0.05, top - 0.04, ridge],
    '#6a7680',
  );
  for (const s of [1, -1]) {
    const x = s * W;
    const pts: V3[] = [
      [x, h - 0.02, -D],
      [x, h - 0.02, D],
      [x, roofAt(ridge + 0.001) - 0.04, ridge],
      [x, top - 0.04, ridge],
    ];
    l.fan('render', pts, WALL, [s, 0, 0], (p) => [p[2], p[1]]);
    // The gable's edge, following the roof.
    for (const [a, c] of [
      [-D - over, ridge],
      [ridge, D + over],
    ])
      l.fan(
        'paint',
        [
          [s * (X + 0.01), roofAt(a + (a === ridge ? 0.001 : 0)) + 0.02, a],
          [s * (X + 0.01), roofAt(c - 0.001) + 0.02, c],
          [s * (X + 0.01), roofAt(c - 0.001) - 0.22, c],
          [s * (X + 0.01), roofAt(a + (a === ridge ? 0.001 : 0)) - 0.22, a],
        ],
        TRIM,
        [s, 0, 0],
        (p) => [p[2], p[1]],
      );
  }

  const road: Side = { axis: 'x', sign: -1 };
  const yard: Side = { axis: 'z', sign: 1 };
  const frame = '#f5f5f2';
  // To the road: the entrance in its corner, a window with its shutter half down, a long low one under the eave.
  onWall(
    l,
    b,
    road,
    'paint',
    [-D + 0.25, -D + 2.7],
    [0.1, 2.5],
    [0, 0.03],
    GREY,
  );
  pane(l, b, road, [-D + 0.5, -D + 1.5], [0.2, 2.35], 0.05);
  pane(l, b, road, [-D + 1.6, -D + 2.4], [0.2, 2.35], 0.05);
  for (const u of [-D + 0.47, -D + 1.55, -D + 2.43])
    onWall(
      l,
      b,
      road,
      'paint',
      [u - 0.05, u + 0.05],
      [0.15, 2.4],
      [0, 0.09],
      '#55595c',
    );
  windowOn(l, b, road, -D + 5, 1.55, 1.7, 1.35, { frame, free, sill: TRIM });
  onWall(
    l,
    b,
    road,
    'roller',
    [-D + 4.15, -D + 5.85],
    [1.25, 2.24],
    [0.06, 0.11],
    '#f3f3ef',
  );
  windowOn(l, b, road, D - 3.2, 2.15, 2.9, 0.6, { frame, free, sill: TRIM });
  for (const u of [D - 4.1, D - 2.3])
    onWall(
      l,
      b,
      road,
      'paint',
      [u - 0.03, u + 0.03],
      [1.85, 2.45],
      [0.06, 0.1],
      frame,
    );
  // To the yard: grey brick, two wide doors, a white wing standing out past them.
  onWall(
    l,
    b,
    yard,
    'wall',
    [-W, -W + 1.9],
    [0.05, h - 0.1],
    [0, 0.06],
    '#8e8c86',
  );
  onWall(
    l,
    b,
    yard,
    'wall',
    [-W + 5.2, -W + 5.9],
    [0.05, h - 0.1],
    [0, 0.06],
    '#8e8c86',
  );
  for (const u of [-W + 3.55, -W + 7.6])
    onWall(
      l,
      b,
      yard,
      'roller',
      [u - 1.55, u + 1.55],
      [0.05, 2.6],
      [0, 0.05],
      '#f6f6f3',
    );
  onWall(
    l,
    b,
    yard,
    'render',
    [-W + 9.6, W - 1.2],
    [foot, h - 0.12],
    [0, 1.5],
    WALL,
  );
  onWall(
    l,
    b,
    yard,
    'wall',
    [-W + 9.58, W - 1.18],
    [foot, 0.62],
    [0, 1.52],
    BASE,
  );
  onWall(
    l,
    b,
    yard,
    'paint',
    [-W + 9.3, W - 0.9],
    [h - 0.14, h + 0.02],
    [0, 1.85],
    TRIM,
  );
  // The back and the far end.
  for (const u of [-6, -1.5, 3, 7])
    windowOn(l, b, { axis: 'z', sign: -1 }, u, 1.6, 1.5, 1.3, {
      frame,
      free,
      sill: TRIM,
    });
  for (const u of [-3, 2])
    windowOn(l, b, { axis: 'x', sign: 1 }, u, 1.6, 1.5, 1.3, {
      frame,
      free,
      sill: TRIM,
    });
}
