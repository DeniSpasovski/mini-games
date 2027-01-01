import type { BuildingDef } from '../../shared/types';
import type { Local, V3 } from '../hilltop/build/shapes';
import type { MatKey } from '../start-row/build/materials';
import {
  apron,
  gutter,
  halfOf,
  onFace,
  onWall,
  pane,
  PLINTH,
  shell,
  SOFFIT,
  windowOn,
  type Side,
  type Site,
} from './build';
import type { FarmModel, FrameModel } from './models';

/**
 * The one-off houses along the village street, each after its street picture (their data: models.ts): the unfinished
 * brick buildings, the houses with rooms under a steep roof and the new flat-roofed one. Same frame as build.ts.
 */

const CONCRETE = '#cfc9bc';

/** The four walls and the direction of `u` that is left to right for someone who looks at them from outside. */
const FACES: [keyof FrameModel['faces'], Side, number][] = [
  ['z+', { axis: 'z', sign: 1 }, 1],
  ['z-', { axis: 'z', sign: -1 }, -1],
  ['x+', { axis: 'x', sign: 1 }, -1],
  ['x-', { axis: 'x', sign: -1 }, 1],
];

/** A concrete frame with bare brick between its posts, bay by bay as `FarmModel.frame` says. */
export function unfinished(
  l: Local,
  b: BuildingDef,
  m: FarmModel,
  { foot }: Site,
): void {
  const { slabs, parapet, eave, faces } = m.frame!;
  const W = b.w / 2;
  const D = b.d / 2;
  l.box(
    'wall',
    [-W - 0.04, foot, -D - 0.04],
    [W + 0.04, 0.12, D + 0.04],
    PLINTH,
  );
  slabs.forEach((y, f) => {
    const o = f === slabs.length - 1 ? eave : 0.06;
    l.box('wall', [-W - o, y - 0.28, -D - o], [W + o, y, D + o], CONCRETE);
  });
  // Behind the columns of an open floor: the dark walls of its core.
  slabs.forEach((y, f) => {
    if (!Object.values(faces).some((rows) => rows[f].includes('o'))) return;
    l.box(
      'brick',
      [-W + 4, 0.1, -D + 3.5],
      [W - 4, y - 0.28, D - 3.5],
      '#6b5a50',
    );
  });
  for (const [name, side, right] of FACES) {
    const half = halfOf(b, side);
    faces[name].forEach((row, f) => {
      const y0 = f ? slabs[f - 1] : 0.1;
      const y1 = slabs[f] - 0.28;
      const cells = row.replace(/\|/g, '').length;
      const cell = (2 * half) / cells;
      let i = 0;
      row.split('|').forEach((bay) => {
        frameBay(l, b, m, side, right, bay, [-half + i * cell, cell], [y0, y1]);
        i += bay.length;
        post(l, b, side, right * (-half + i * cell), [y0, y1]);
      });
      post(l, b, side, right * -half, [y0, y1]);
    });
    // The brick wall round the roof, a short post every few metres.
    const top = slabs[slabs.length - 1];
    const n = Math.max(2, Math.round((2 * half) / 2.6));
    const o = eave - 0.04;
    onWall(
      l,
      b,
      side,
      'brick',
      [-half - o, half + o],
      [top, top + parapet],
      [o - 0.2, o],
      m.walls,
    );
    for (let k = 0; k <= n; k++) {
      const u = -half - o + ((2 * half + 2 * o) * k) / n;
      onWall(
        l,
        b,
        side,
        'wall',
        [u - 0.09, u + 0.09],
        [top, top + parapet + 0.02],
        [o - 0.22, o + 0.02],
        CONCRETE,
      );
    }
  }
}

/** A concrete post on a wall. */
function post(
  l: Local,
  b: BuildingDef,
  s: Side,
  u: number,
  y: [number, number],
): void {
  const half = halfOf(b, s);
  onWall(
    l,
    b,
    s,
    'wall',
    [Math.max(-half, u - 0.19), Math.min(half, u + 0.19)],
    y,
    [-0.36, 0.03],
    CONCRETE,
  );
}

/** Size (m) and frame colour of the windows, and how far under the ceiling the low ones sit. */
const WINDOWS: Record<
  string,
  { w: number; h: number; under: number; frame: string }
> = {
  s: { w: 0.95, h: 0.5, under: 2.1, frame: '#eceeef' },
  S: { w: 0.95, h: 0.5, under: 1.2, frame: '#eceeef' },
  w: { w: 0.6, h: 0.8, under: 1.1, frame: '#2b2d30' },
  t: { w: 0.95, h: 1.7, under: 1.3, frame: '#2b2d30' },
};

/** What fills one bay between two posts: `at` = its left end and the width of a part, `ys` = floor and ceiling. */
function frameBay(
  l: Local,
  b: BuildingDef,
  m: FarmModel,
  s: Side,
  right: number,
  bay: string,
  [from, cell]: [number, number],
  [y0, y1]: [number, number],
): void {
  const span = (i: number, j: number): [number, number] => {
    const a = right * (from + i * cell);
    const c = right * (from + j * cell);
    return [Math.min(a, c), Math.max(a, c)];
  };
  const part = (
    key: MatKey,
    u: [number, number],
    y: [number, number],
    off: [number, number],
    color: string,
  ) => onWall(l, b, s, key, u, y, off, color);
  // Runs of the same way of filling: brick (with what is set in it), open, loggia.
  for (let i = 0; i < bay.length;) {
    const open = bay[i] === 'o' || bay[i] === 'L' ? bay[i] : '';
    let j = i + 1;
    while (j < bay.length && (open ? bay[j] === open : !/[oL]/.test(bay[j])))
      j++;
    const u = span(i, j);
    if (!open) part('brick', u, [y0, y1], [-0.25, -0.03], m.walls);
    if (open === 'L') {
      const deep = 1.7;
      const mid = (u[0] + u[1]) / 2;
      part('brick', u, [y0, y1], [-deep - 0.2, -deep], m.walls);
      // The hole of the balcony door in it, the low wall in front, the side walls.
      part(
        'paint',
        [mid - 0.75, mid + 0.75],
        [y0, y1 - 0.5],
        [-deep, -deep + 0.02],
        '#26221f',
      );
      part('brick', u, [y0, y0 + 0.55], [-0.25, -0.03], m.walls);
      for (const k of [u[0], u[1] - 0.2])
        part('brick', [k, k + 0.2], [y0, y1], [-deep, -0.03], m.walls);
    }
    i = j;
  }
  [...bay].forEach((c, i) => {
    const [u0, u1] = span(i, i + 1);
    const u = (u0 + u1) / 2;
    if (c === 'D') {
      part(
        'paint',
        [u - 1.25, u + 1.25],
        [y0, y0 + 2.6],
        [-0.03, 0.02],
        '#e8eaea',
      );
      part('metal', [u - 0.02, u + 0.02], [y0, y0 + 2.6], [0.02, 0.03], '#999');
      part(
        'wall',
        [u - 1.4, u + 1.4],
        [y0 + 2.6, y0 + 2.8],
        [-0.03, 0.03],
        CONCRETE,
      );
    }
    const k = WINDOWS[c];
    if (k)
      windowOn(l, b, s, u, y1 - k.under - k.h / 2, k.w, k.h, {
        frame: k.frame,
        sill: CONCRETE,
        free: () => true,
      });
  });
}

/**
 * A rendered house with rooms under a steep tiled gable roof (ridge along x): its windows one by one, and as its
 * `FarmModel.attic` says clipped gables, a dormer and a lean-to on the front.
 */
export function atticHouse(
  l: Local,
  b: BuildingDef,
  m: FarmModel,
  { front, foot, ground, free }: Site,
): void {
  const a = m.attic!;
  const h = b.h;
  const over = 0.5;
  const t = Math.tan(a.pitch);
  const [w, d] = [b.w / 2, b.d / 2];
  const [W, D] = [w + over, d + over];
  const yE = h - over * t;
  const yR = h + d * t;
  shell(l, b, 'render', m.walls, 0.6, h, foot);
  if (a.band)
    l.box(
      'paint',
      [-w - 0.03, a.band - 0.09, -d - 0.03],
      [w + 0.03, a.band + 0.09, d + 0.03],
      '#c3b8ad',
    );

  // The roof: where a gable is clipped, its two slopes end in a corner and a small hip closes it.
  const cut = (a.clip ?? 0) * (yR - h);
  const yC = yR - cut;
  const zC = cut / t;
  const rx = W - cut / Math.tan(a.pitch + 0.1);
  const tiles = { color: m.roof, soffit: SOFFIT, fascia: '#8b7a70' };
  for (const s of [1, -1]) {
    const slope: V3[] = [
      [-W * s, yE, D * s],
      [W * s, yE, D * s],
      ...(cut ? [[W * s, yC, zC * s] as V3] : []),
      [rx * s, yR, 0],
      ...(cut ? [[-rx * s, yR, 0] as V3, [-W * s, yC, zC * s] as V3] : []),
    ];
    if (!cut) slope.push([-rx * s, yR, 0]);
    l.roof(slope, { ...tiles, trim: cut ? [0, 1, 5] : [0, 1, 3] });
    if (cut)
      l.roof(
        [
          [W * s, yC, zC],
          [W * s, yC, -zC],
          [rx * s, yR, 0],
        ],
        { ...tiles, trim: [0] },
      );
    // The gable's own wall, up to the roof.
    const x = s * w;
    const yW = yC - 0.06;
    const zW = (h + d * t - yC) / t;
    l.fan(
      'render',
      [
        [x, h - 0.01, -d],
        [x, h - 0.01, d],
        [x, yW, zW],
        [x, yW, -zW],
      ],
      m.walls,
      [s, 0, 0],
      (p) => [p[2], p[1]],
    );
    gutter(l, b, s * D, yE, free);
  }
  l.box('tiles', [-rx, yR - 0.05, -0.14], [rx, yR + 0.08, 0.14], m.roof);

  const fs: Side = { axis: 'z', sign: front };
  const set = (s: Side, list: NonNullable<FarmModel['attic']>['gable']) => {
    for (const [u, y, ww, hh] of list)
      windowOn(l, b, s, u, y, ww, hh, { frame: a.frame, free });
  };
  set(fs, a.front);
  set({ axis: 'z', sign: -front }, a.back);
  set({ axis: 'x', sign: -1 }, a.gable);
  // The front door.
  onWall(
    l,
    b,
    fs,
    'paint',
    [-1.1, 0],
    [0.6, 2.8],
    [0, 0.06],
    m.attic!.porch ? '#6b4a32' : '#5a4a40',
  );
  onWall(l, b, fs, 'wall', [-1.5, 0.4], [0, 0.6], [0, 1.1], '#b9b5ac');
  apron(l, b, fs, [-1.5, 0.4], ground);

  if (a.dormer) dormer(l, b, m, front, a.dormer, t);
  if (a.porch) porch(l, b, front, a.porch, ground);

  // Chimney through the back slope, near the ridge.
  const cz = -front * 0.9;
  l.box(
    'render',
    [w * 0.35 - 0.3, h, cz - 0.3],
    [w * 0.35 + 0.3, yR + 0.55, cz + 0.3],
    m.walls,
  );
  l.box(
    'wall',
    [w * 0.35 - 0.37, yR + 0.55, cz - 0.37],
    [w * 0.35 + 0.37, yR + 0.66, cz + 0.37],
    '#8f8b84',
  );
}

/** A gabled dormer over the front wall, two windows wide. */
function dormer(
  l: Local,
  b: BuildingDef,
  m: FarmModel,
  front: number,
  [u, width]: [number, number],
  /** Rise of the main roof per metre. */
  t: number,
): void {
  const h = b.h;
  const [hw, d] = [width / 2, b.d / 2];
  const wall = 1.55;
  const slope = 0.45;
  const over = 0.35;
  const top = h + wall;
  const ridge = top + hw * slope;
  const eave = top - over * slope;
  /** Where the main roof reaches the height `y`. */
  const meets = (y: number) => front * Math.max(0, d - (y - h) / t);
  const zf = front * d;
  const box = [zf, meets(top) - front * 0.3];
  l.box(
    'render',
    [u - hw, h - 0.3, Math.min(...box)],
    [u + hw, top, Math.max(...box)],
    m.walls,
  );
  l.fan(
    'render',
    [
      [u - hw, top, zf],
      [u + hw, top, zf],
      [u, ridge - 0.03, zf],
    ],
    m.walls,
    [0, 0, front],
    (p) => [p[0], p[1]],
  );
  const zo = zf + front * 0.45;
  for (const s of [1, -1])
    l.roof(
      [
        [u + s * (hw + over), eave, zo],
        [u + s * (hw + over), eave, meets(eave) - front * 0.3],
        [u, ridge, meets(ridge) - front * 0.3],
        [u, ridge, zo],
      ],
      { color: m.roof, soffit: SOFFIT, fascia: '#8b7a70', trim: [0, 3] },
    );
  for (const k of [-1, 1])
    windowOn(
      l,
      b,
      { axis: 'z', sign: front },
      u + k * hw * 0.42,
      h + 0.75,
      1.15,
      1.35,
      { frame: m.attic!.frame, free: () => true },
    );
}

/** A lean-to of brown sheet on posts along the front. */
function porch(
  l: Local,
  b: BuildingDef,
  front: number,
  deep: number,
  ground: Site['ground'],
): void {
  const fs: Side = { axis: 'z', sign: front };
  const [w0, w1] = [-b.w / 2 - 0.2, b.w / 2 + 0.2];
  const [hi, lo] = [3.75, 3.05];
  const pts: V3[] = [
    onFace(b, fs, w0, lo, deep + 0.3),
    onFace(b, fs, w1, lo, deep + 0.3),
    onFace(b, fs, w1, hi, 0),
    onFace(b, fs, w0, hi, 0),
  ];
  const uv = (p: V3): [number, number] => [p[0], p[2]];
  l.fan('sheet', pts, '#7a4a40', [0, 1, 0], uv);
  l.slab(pts, [0, 1, 0], uv, {
    trim: [0, 1, 3],
    under: 0.08,
    soffit: SOFFIT,
    fascia: '#5a3a33',
  });
  for (let i = 0; i <= 3; i++) {
    const u = w0 + 0.3 + ((w1 - w0 - 0.6) * i) / 3;
    const p = onFace(b, fs, u, 0, deep);
    onWall(
      l,
      b,
      fs,
      'paint',
      [u - 0.08, u + 0.08],
      [ground(p[0], p[2]) - 0.3, lo],
      [deep - 0.08, deep + 0.08],
      '#6b4a3a',
    );
  }
}

/**
 * A new flat-roofed house in two volumes with a stone strip between them: upstairs each is a grey frame (roof edge,
 * balcony front, end walls) round a set-back cream wall, the taller one jutting out over the ground floor at the local
 * +x end nearest the road.
 */
export function modern(
  l: Local,
  b: BuildingDef,
  m: FarmModel,
  { front, foot, ground, free }: Site,
): void {
  const h = b.h;
  const [W, D] = [b.w / 2, b.d / 2];
  const [y0, mid] = [0.35, 3.35];
  const grey = m.roof;
  const cream = m.walls;
  const dark = '#2e3134';
  const fs: Side = { axis: 'z', sign: front };
  /** x0..x1, y0..y1, and from `o0` to `o1` out of the front wall's line. */
  const at = (
    key: MatKey,
    x: [number, number],
    y: [number, number],
    o: [number, number],
    color: string,
  ) => onWall(l, b, fs, key, x, y, o, color);
  const back = -2 * D;
  const strip = [0.4, 1.7];

  l.box('wall', [-W - 0.04, foot, -D - 0.04], [W + 0.04, y0, D + 0.04], PLINTH);
  for (const [x0, x1, top, out] of [
    [strip[1], W, h, 1.4],
    [-W, strip[0], h - 0.7, 0.1],
  ] as const) {
    const near = out > 1;
    const deep = 1.9;
    // Ground floor, then the set-back wall of the upper one.
    at('render', [x0, x1], [y0, mid], [back, near ? 0 : -0.8], cream);
    const inner: [number, number] = [x0, near ? x1 - 1.6 : x1];
    at('render', inner, [mid, top], [back, out - deep], cream);
    // Floor and roof slabs, their grey edges, the balcony front between two grey end walls.
    at('render', [x0, x1], [mid - 0.1, mid + 0.12], [back, out], cream);
    at('render', [x0, x1], [top - 0.35, top - 0.2], [back, out], cream);
    at(
      'paint',
      [x0, x1 + 0.05],
      [top - 0.2, top + 0.6],
      [back, out + 0.05],
      grey,
    );
    at(
      'paint',
      [x0, x1 + 0.05],
      [mid - 0.25, mid + 0.95],
      [out - 0.2, out + 0.05],
      grey,
    );
    at(
      'metal',
      [x0, x1 + 0.03],
      [mid + 0.95, mid + 1],
      [out - 0.14, out - 0.02],
      '#b9bcbe',
    );
    at('paint', [x0, x0 + 0.25], [mid, top], [out - deep, out], grey);
    if (near) {
      // The balcony goes round the corner; behind it the end wall stands out to the frame again.
      const turn = -D * 0.9;
      at(
        'paint',
        [x1 - 0.2, x1 + 0.05],
        [mid - 0.25, mid + 0.95],
        [turn, out],
        grey,
      );
      at('paint', [x1 - 1.7, x1 + 0.05], [mid - 0.25, top], [back, turn], grey);
    } else at('paint', [x0, x0 + 0.05], [mid - 0.25, top], [back, out], grey);
    // Upstairs: a door and a window onto the balcony.
    const [u0, u1] = [inner[0] + 0.9, inner[1] - 0.7];
    const face = (u: [number, number], y: [number, number], o: number) => {
      at(
        'paint',
        [u[0] - 0.07, u[1] + 0.07],
        [y[0] - 0.07, y[1] + 0.07],
        [o, o + 0.03],
        dark,
      );
      pane(l, b, fs, u, y, o + 0.05);
      const c = (u[0] + u[1]) / 2;
      at('paint', [c - 0.03, c + 0.03], y, [o + 0.05, o + 0.08], dark);
    };
    face([u0, Math.min(u1, u0 + 2.6)], [mid + 0.2, top - 0.75], out - deep);
    // Downstairs: wide glazing with its blinds down on the near part, a brown garage door and a window on the far one.
    if (near) {
      face([x0 + 0.9, x0 + 4.5], [y0 + 0.35, y0 + 2.5], 0);
      at(
        'paint',
        [x0 + 0.95, x0 + 4.45],
        [y0 + 0.4, y0 + 2.45],
        [0.06, 0.075],
        '#a9b2bd',
      );
      face([x1 - 2.2, x1 - 0.4], [y0 + 0.1, y0 + 2.5], 0);
    } else {
      at(
        'paint',
        [x0 + 0.8, x0 + 4.2],
        [y0, y0 + 2.4],
        [-0.8, -0.74],
        '#8d6b4e',
      );
      face([x0 + 5.4, x0 + 8], [y0 + 0.3, y0 + 2.4], -0.8);
    }
  }
  // The stairs' glass and the strip of stone cladding beside it.
  at('render', [strip[0], strip[1]], [y0, h - 0.3], [back, 0.2], '#d9c7a4');
  pane(l, b, fs, [strip[0] + 0.1, strip[0] + 0.6], [y0 + 0.3, h - 0.7], 0.22);
  // The other walls: windows on both floors.
  for (const [s, us] of [
    [{ axis: 'z', sign: -front }, [-8, -4, 4, 8]],
    [{ axis: 'x', sign: 1 }, [front * (D - 1.5) * -0.2]],
    [{ axis: 'x', sign: -1 }, [-2.5, 1.5]],
  ] as [Side, number[]][])
    for (const u of us)
      windowOn(l, b, s, u, y0 + 1.4, 1.4, 1.3, { frame: dark, free });
  for (const u of [-8, -4, 4, 8])
    windowOn(l, b, { axis: 'z', sign: -front }, u, mid + 1.6, 1.4, 1.3, {
      frame: dark,
      free,
    });
  apron(l, b, fs, [strip[0] - 0.8, strip[1] + 0.8], ground);
}
