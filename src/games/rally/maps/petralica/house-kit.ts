import { Color, CylinderGeometry, Matrix4, type BufferGeometry } from 'three';
import { Noise2D, smoothstep } from '../../../../shared/noise';
import { hash3 } from '../../../../shared/rng';
import type { BuildingDef } from '../shared/types';
import { onFace, pane, SOFFIT, type Side } from '../ajvatovci/farms/build';
import type { Local, V3 } from '../ajvatovci/hilltop/build/shapes';
import type { Bucket } from '../ajvatovci/start-row/build/kit';
import type { MatKey } from '../ajvatovci/start-row/build/materials';

/**
 * Parts of Petralica's houses on top of the start row's kit: clay in real roofs' colours, weathered walls and roofs, hip
 * and gable roofs with their ridge tiles, windows with roller shutters, what hangs on a wall.
 */

export interface Roof {
  /** Colour of the clay (sRGB, as seen), or of the painted sheet. */
  clay: string;
  /** How much of each gable is cut back under a hip: 0 = gables, 1 (default) = a hip roof. */
  clip?: number;
  /** Ridge along the shorter side. */
  cross?: boolean;
  pitch?: number;
  sheet?: boolean;
  /** Share of lichen and dust on it (0..1, default 0.5). */
  worn?: number;
  /** Colour of the boards along its edges. */
  edge?: string;
  /** Gables only: the ridge stands this far off the middle (m, + = local +z), so one slope is longer and flatter. */
  off?: number;
  /** Gables only: it runs on over the yard at this end (+1 = local +x), so far (m). */
  reach?: [1 | -1, number];
}

/** Roof over the walls (m). */
export const OVER = 0.55;
export const pitchOf = ({ pitch }: Roof): number => pitch ?? 0.4;

/** The foot of a house: its floor's height over the ground's highest point (m). */
export const PLINTH_H = 0.6;

// ----- Colours over the kit's textures -----

/** A vertex colour that turns a texture of this mean colour (sRGB) into `to`. */
function tint(to: string, [r, g, b]: [number, number, number]): Color {
  const want = new Color(to);
  const has = new Color().setRGB(r / 255, g / 255, b / 255, 'srgb');
  return new Color(want.r / has.r, want.g / has.g, want.b / has.b);
}
const TILES: [number, number, number] = [176, 79, 51];
/** Hollow blocks, duller than the texture's facing brick (its grey joints stay grey). */
export const BARE = new Color().setRGB(0.66, 1.2, 1.4);
/** Bare brick in its own colour (`paleBrick`, a near-white texture to tint): fired red, and new and still orange. */
export const BRICKS = { red: '#b6826c', orange: '#c9987c' } as const;
export const STACK = new Color().setRGB(0.5, 0.62, 0.66);
export const clay = (to: string): Color => tint(to, TILES);

// ----- Weather -----

const big = new Noise2D(0x91);
const fine = new Noise2D(0x92);
const LICHEN = clay('#857a69');
const PALE = clay('#c3a48c');
const _c = new Color();

/**
 * Cuts what was written of `key` since `from` (a soup length) into pieces under `step` m and lets `paint` change each
 * corner's colour: a wall or a roof is otherwise a few large triangles of one colour.
 */
function repaint(
  bucket: Bucket,
  tile: string,
  key: MatKey,
  from: number,
  step: number,
  paint: (c: Color, x: number, y: number, z: number) => void,
): void {
  const s = bucket.soup(tile, key);
  const n = s.pos.length / 3;
  type Corner = { p: number[]; n: number[]; uv: number[]; c: number[] };
  const read = (v: number): Corner => ({
    p: s.pos.slice(v * 3, v * 3 + 3),
    n: s.nor.slice(v * 3, v * 3 + 3),
    uv: s.uv.slice(v * 2, v * 2 + 2),
    c: s.col.slice(v * 3, v * 3 + 3),
  });
  const todo: Corner[][] = [];
  for (let v = from / 3; v < n; v += 3) {
    // (the tops of walls lie under their roofs)
    if (key !== 'tiles' && Math.abs(s.nor[v * 3 + 1]) > 0.5) continue;
    todo.push([read(v), read(v + 1), read(v + 2)]);
  }
  s.pos.length = s.nor.length = s.col.length = from;
  s.uv.length = (from / 3) * 2;
  const mid = (a: Corner, b: Corner): Corner => {
    const m = (p: number[], q: number[]) => p.map((u, i) => (u + q[i]) / 2);
    return { p: m(a.p, b.p), n: a.n, uv: m(a.uv, b.uv), c: a.c };
  };
  while (todo.length) {
    const t = todo.pop()!;
    // Its longest side halved, the same way from both of that side's triangles: no gaps.
    let long = step;
    let at = -1;
    for (let i = 0; i < 3; i++) {
      const [a, b] = [t[i].p, t[(i + 1) % 3].p];
      const l = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      if (l > long) [long, at] = [l, i];
    }
    if (at >= 0) {
      const [a, b, c] = [t[at], t[(at + 1) % 3], t[(at + 2) % 3]];
      const m = mid(a, b);
      todo.push([a, m, c], [m, b, c]);
      continue;
    }
    for (const k of t) {
      _c.fromArray(k.c);
      paint(_c, k.p[0], k.p[1], k.p[2]);
      s.pos.push(...k.p);
      s.nor.push(...k.n);
      s.uv.push(...k.uv);
      s.col.push(_c.r, _c.g, _c.b);
    }
  }
}

/** The soups of a house's weathered surfaces as long as they are now: weather what is written after this. */
export function weatherFrom(bucket: Bucket, tile: string) {
  const KEYS = ['tiles', 'render', 'brick', 'paleBrick'] as const;
  const from = KEYS.map((k) => bucket.soup(tile, k).pos.length);
  /** `floor`: height of its floor; `top`: of its walls; `gain`: over the roof's own colour (a hex one can't go past white). */
  return (floor: number, top: number, worn = 0.5, gain = 1): void => {
    // Roofs: patches burnt darker and paler, lichen in spots.
    repaint(bucket, tile, 'tiles', from[0], 2.2, (c, x, y, z) => {
      const n = big.noise2(x * 0.22, z * 0.22 + y * 0.1);
      const f = fine.noise2(x * 1.1, z * 1.1);
      c.multiplyScalar(gain * (0.96 + 0.13 * n + 0.1 * f));
      c.lerp(PALE, 0.3 * worn * smoothstep(0.1, 0.8, f - 0.4 * n));
      c.lerp(
        LICHEN,
        worn * 0.6 * smoothstep(0, 0.9, -0.7 * n + 0.6 * fine.noise2(z, x)),
      );
    });
    // Walls: splashed by the rain at the foot, grey under the eaves, uneven between.
    for (const [i, key] of [
      [1, 'render'],
      [2, 'brick'],
      [3, 'paleBrick'],
    ] as const)
      repaint(bucket, tile, key, from[i], 2.6, (c, x, y, z) => {
        const n = big.noise2((x + z) * 0.3, y * 0.15);
        const f = fine.noise2((x - z) * 0.9, y * 0.5);
        const foot =
          1 - smoothstep(0.1, 1.5 + 0.7 * f, y - floor - PLINTH_H + 0.1);
        const eave = smoothstep(top - 1.1, top + 0.1, y);
        const k = 1 - 0.2 * foot - 0.07 * eave + 0.05 * n + 0.035 * f;
        c.r *= k;
        c.g *= k - 0.02 * foot;
        c.b *= k - 0.05 * foot;
      });
  };
}

// ----- Parts -----

/**
 * A box on a wall as the farms' `onWall`, without the back no one sees. `faces`: which of its front, top, bottom and ends.
 */
export function onWall(
  l: Local,
  b: BuildingDef,
  s: Side,
  key: MatKey,
  [u0, u1]: [number, number],
  [y0, y1]: [number, number],
  [o0, o1]: [number, number],
  color: string | Color,
  faces = 'ftbe',
): void {
  const at = (u: number, y: number, o: number) => onFace(b, s, u, y, o);
  const z = s.axis === 'z';
  const along = (p: V3) => (z ? p[0] : p[2]);
  const quad = (pts: V3[], n: V3, uv: (p: V3) => [number, number]) =>
    l.fan(key, pts, color, n, uv);
  if (faces.includes('f'))
    quad(
      [at(u0, y0, o1), at(u1, y0, o1), at(u1, y1, o1), at(u0, y1, o1)],
      z ? [0, 0, s.sign] : [s.sign, 0, 0],
      (p) => [along(p), p[1]],
    );
  for (const [c, y, n] of [
    ['t', y1, 1],
    ['b', y0, -1],
  ] as const)
    if (faces.includes(c))
      quad(
        [at(u0, y, o0), at(u1, y, o0), at(u1, y, o1), at(u0, y, o1)],
        [0, n, 0],
        (p) => [p[0], p[2]],
      );
  if (!faces.includes('e')) return;
  for (const [u, n] of [
    [u0, -1],
    [u1, 1],
  ])
    quad(
      [at(u, y0, o0), at(u, y0, o1), at(u, y1, o1), at(u, y1, o0)],
      z ? [n, 0, 0] : [0, 0, n],
      (p) => [z ? p[2] : p[0], p[1]],
    );
}

/** The way along a side that is left to right for someone who looks at it from outside. */
export const rightOf = (s: Side): 1 | -1 =>
  s.axis === 'z' ? (s.sign as 1 | -1) : (-s.sign as 1 | -1);

/** `a`..`b` m from a side's middle, + = right as seen from outside, as `onWall` wants it. */
export const span = (s: Side, a: number, b: number): [number, number] => {
  const r = rightOf(s);
  return r > 0 ? [a, b] : [-b, -a];
};

export interface Look {
  /** Seen only past other houses: its windows lie flat on the wall. */
  far: boolean;
  frame: string;
  shutter: string;
  /** Its shutters are all up. */
  up?: boolean;
  seed: number;
}

/** A window with its frame, sill, shutter box and the shutter let down some way. */
export function opening(
  l: Local,
  b: BuildingDef,
  s: Side,
  u: number,
  [y0, y1]: [number, number],
  w: number,
  { far, frame, shutter, seed, up }: Look,
  o: { box?: boolean; leaves?: number } = {},
): void {
  const f = 0.07;
  const [a, c] = [u - w / 2, u + w / 2];
  const put = (
    key: MatKey,
    us: [number, number],
    ys: [number, number],
    off: [number, number],
    color: string,
    faces = far ? 'f' : 'ftbe',
  ) => onWall(l, b, s, key, us, ys, off, color, faces);
  put('paint', [a - f, c + f], [y0 - f, y0], [0, 0.07], frame);
  put('paint', [a - f, c + f], [y1, y1 + f], [0, 0.07], frame);
  put('paint', [a - f, a], [y0, y1], [0, 0.07], frame);
  put('paint', [c, c + f], [y0, y1], [0, 0.07], frame);
  pane(l, b, s, [a, c], [y0, y1], 0.035);
  const leaves = o.leaves ?? (w > 1 ? 2 : 1);
  for (let i = 1; i < leaves; i++) {
    const k = a + (w * i) / leaves;
    put('paint', [k - 0.035, k + 0.035], [y0, y1], [0.04, 0.065], frame, 'f');
  }
  if (o.box === false) return;
  put(
    'paint',
    [a - 0.14, c + 0.14],
    [y0 - f - 0.05, y0 - f],
    [0, 0.14],
    '#c9c5ba',
  );
  put('paint', [a - f, c + f], [y1 + f, y1 + f + 0.2], [0, 0.1], shutter);
  // Shutters: many a third down, some shut, some up.
  const k =
    (hash3(Math.round(u * 7), Math.round(y0 * 9), seed, 2203) % 100) / 100;
  const down = up || k < 0.4 ? 0 : k < 0.86 ? (k - 0.3) * 0.9 : 1;
  if (down)
    put(
      'roller',
      [a, c],
      [y1 - (y1 - y0) * down, y1],
      [0.03, 0.055],
      shutter,
      'f',
    );
}

/** Ridge and hip tiles: half-round caps laid end to end from `a` to `b`. */
function caps(l: Local, a: V3, b: V3, color: Color): void {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...d);
  const n = Math.max(1, Math.round(len / 0.9));
  const yaw = Math.atan2(-d[2], d[0]);
  const up = Math.asin(d[1] / len);
  const turn = new Matrix4()
    .makeRotationY(yaw)
    .multiply(new Matrix4().makeRotationZ(up));
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n;
    const g = new CylinderGeometry(
      0.13,
      0.105,
      len / n + 0.05,
      4,
      1,
      true,
      0,
      Math.PI,
    )
      .rotateZ(-Math.PI / 2)
      .rotateX(-Math.PI / 2);
    g.applyMatrix4(
      turn
        .clone()
        .setPosition(a[0] + d[0] * k, a[1] + d[1] * k - 0.01, a[2] + d[2] * k),
    );
    faceUp(g);
    l.add('tiles', g, color);
  }
}

/** Turns a strip that came out upside down, normals and winding. */
function faceUp(g: BufferGeometry): void {
  const n = g.getAttribute('normal');
  let up = 0;
  for (let i = 0; i < n.count; i++) up += n.getY(i);
  if (up >= 0) return;
  for (let i = 0; i < n.count; i++)
    n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  const index = g.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
}

/** A roof over `b`: two slopes, their ends gables, cut back under small hips or hipped all the way (`Roof.clip`). Returns its top. */
export function roof(
  l: Local,
  b: BuildingDef,
  r: Roof,
  wall: { key: MatKey; color: Color | string },
  over = OVER,
): number {
  const clip = r.clip ?? 1;
  const t = Math.tan(pitchOf(r));
  const [w, d] = r.cross ? [b.d / 2, b.w / 2] : [b.w / 2, b.d / 2];
  // (written with the ridge along x; `cross` lays it along z)
  const P = (x: number, y: number, z: number): V3 =>
    r.cross ? [z, y, x] : [x, y, z];
  const [W, D] = [w + over, d + over];
  const off = r.off ?? 0;
  const yR = b.h + d * t;
  /** Slope of the side `s`, its eaves' height, its overhang at the end `e`. */
  const tOf = (s: number) => (yR - b.h) / (d - s * off);
  const eave = (s: number) => b.h - over * tOf(s);
  const endOf = (e: number) => W + (r.reach?.[0] === e ? r.reach[1] : 0);
  const yE = b.h - over * t;
  const cut = clip * (yR - yE);
  const yC = yR - cut;
  const zC = cut / t;
  const rx = Math.max(0, W - cut / t);
  const color = r.sheet ? r.clay : clay(r.clay);
  const edge = r.edge ?? '#6e5b4e';
  const plane = (pts: V3[], trim: number[]) => {
    if (!r.sheet)
      return l.roof(pts, { color, trim, soffit: SOFFIT, fascia: edge });
    const up: V3 = [0, 1, 0];
    const uv = (p: V3): [number, number] =>
      r.cross ? [p[2], p[0]] : [p[0], p[2]];
    l.fan('sheet', pts, color, up, uv);
    l.slab(pts, up, uv, { trim, soffit: SOFFIT, fascia: r.edge });
  };
  for (const s of [1, -1]) {
    const [a, c] = [endOf(-s), endOf(s)];
    const low = clip ? yE : eave(s);
    const pts = [P(-a * s, low, D * s), P(c * s, low, D * s)];
    if (clip > 0 && clip < 1) pts.push(P(W * s, yC, zC * s));
    pts.push(P(clip ? rx * s : c * s, yR, off));
    if (rx > 0) pts.push(P(clip ? -rx * s : -a * s, yR, off));
    if (clip < 1 && clip > 0) pts.push(P(-W * s, yC, zC * s));
    plane(pts, clip === 0 ? [0, 1, 3] : clip < 1 ? [0, 1, 5] : [0]);
    if (clip > 0)
      plane([P(W * s, yC, zC), P(W * s, yC, -zC), P(rx * s, yR, 0)], [0]);
    // The gable's wall, up to the roof.
    if (yC > b.h) {
      const yW = yC - 0.07;
      const zW = Math.max(0, (yR - yC) / t);
      l.fan(
        wall.key,
        [
          P(s * w, b.h - 0.01, -d),
          P(s * w, b.h - 0.01, d),
          P(s * w, yW, off + zW),
          P(s * w, yW, off - zW),
        ],
        wall.color,
        P(s, 0, 0),
        (p) => [r.cross ? p[0] : p[2], p[1]],
      );
    }
    if (!r.sheet && clip > 0)
      for (const k of [1, -1])
        caps(l, P(W * s, yC, zC * k), P(rx * s, yR, 0), color as Color);
    // Gutter and its pipe.
    const g = (
      y0: number,
      y1: number,
      z0: number,
      z1: number,
      x0: number,
      x1: number,
    ) => {
      const [p, q] = [P(x0, y0, s * z0), P(x1, y1, s * z1)];
      l.box(
        'metal',
        [Math.min(p[0], q[0]), y0, Math.min(p[2], q[2])],
        [Math.max(p[0], q[0]), y1, Math.max(p[2], q[2])],
        '#8b8a86',
      );
    };
    g(low - 0.13, low - 0.01, D, D + 0.12, -endOf(-1), endOf(1));
    g(0.05, b.h - 0.35, d + 0.02, d + 0.1, w - 0.3, w - 0.2);
    g(b.h - 0.42, b.h - 0.3, d + 0.02, D + 0.1, w - 0.3, w - 0.2);
  }
  if (!r.sheet)
    caps(
      l,
      P(clip ? -Math.max(rx, 0.2) : -endOf(-1), yR, off),
      P(clip ? Math.max(rx, 0.2) : endOf(1), yR, off),
      color as Color,
    );
  else
    l.box(
      'sheet',
      P(clip ? -rx : -endOf(-1), yR - 0.03, off - 0.15),
      P(clip ? rx : endOf(1), yR + 0.05, off + 0.15),
      color,
    );
  return yR;
}

/** Split logs stacked from the floor, `half` m each way, between z `z0` and `z1`: their cut ends, dark between. */
export function logs(l: Local, half: number, z0: number, z1: number): void {
  const r = 0.085;
  const rows = 8;
  l.box(
    'paint',
    [-half, 0.12, z0],
    [half, 0.12 + rows * 1.8 * r, z1 - 0.06],
    '#4a3a2b',
  );
  for (let j = 0; j < rows; j++)
    for (let x = -half + r + (j % 2) * r; x < half - r / 2; x += 2 * r) {
      const k = (hash3(Math.round(x * 50), j, 3, 2209) % 100) / 100;
      const pts = [0, 1, 2, 3, 4].map((i): V3 => {
        const a = (i / 5) * Math.PI * 2 + k * 6;
        const q = r * (0.85 + 0.25 * ((k * 7 + i * 0.37) % 1));
        return [
          x + q * Math.cos(a),
          0.12 + r + j * 1.75 * r + q * Math.sin(a),
          z1 - 0.07 * k,
        ];
      });
      const color = ['#b08a5c', '#9c7850', '#c19c6c', '#87694a'][
        Math.floor(k * 4)
      ];
      l.fan('paint', pts, color, [0, 0, 1], (p) => [p[0], p[1]]);
    }
}

/** What hangs on a wall: an air conditioner's outside unit, a satellite dish on its arm. */
export function hang(
  l: Local,
  b: BuildingDef,
  s: Side,
  kind: 'ac' | 'dish',
  at: number,
  y: number,
): void {
  const u = rightOf(s) * at;
  if (kind === 'ac') {
    onWall(
      l,
      b,
      s,
      'paint',
      [u - 0.4, u + 0.4],
      [y, y + 0.56],
      [0.1, 0.38],
      '#dedfdb',
    );
    onWall(
      l,
      b,
      s,
      'paint',
      [u - 0.32, u + 0.12],
      [y + 0.06, y + 0.5],
      [0.38, 0.39],
      '#4b4f51',
    );
    onWall(
      l,
      b,
      s,
      'metal',
      [u - 0.35, u + 0.35],
      [y - 0.06, y],
      [0, 0.36],
      '#8b8f91',
    );
    return;
  }
  const p = onFace(b, s, u, y, 0.45);
  const q = onFace(b, s, u, y, 0);
  l.box(
    'metal',
    [Math.min(p[0], q[0]) - 0.02, y - 0.02, Math.min(p[2], q[2]) - 0.02],
    [Math.max(p[0], q[0]) + 0.02, y + 0.02, Math.max(p[2], q[2]) + 0.02],
    '#8b8f91',
  );
  // (to the satellites, low in the south)
  const south = l.site.yaw;
  for (const k of [1, -1]) {
    const g = new CylinderGeometry(0.38, 0.05, 0.1, 12, 1, true);
    if (k < 0) g.scale(0.99, 1, 0.99);
    const m = new Matrix4()
      .makeRotationY(south)
      .multiply(new Matrix4().makeRotationX(0.95))
      .setPosition(...p);
    if (k < 0) {
      const index = g.getIndex()!;
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        index.setX(i, index.getX(i + 1));
        index.setX(i + 1, a);
      }
    }
    l.add('paint', g, k > 0 ? '#9fa3a4' : '#d3d5d4', m);
  }
}

/**
 * The items whose box reaches into the 32 m square of a point (margins up to `reach` m), listed when first asked for: the
 * scatter asks for every plant.
 */
export function byPlace<T>(
  items: T[],
  boxOf: (item: T) => [x0: number, z0: number, x1: number, z1: number],
  reach = 4,
): (x: number, z: number) => T[] {
  const cells = new Map<string, T[]>();
  const none: T[] = [];
  for (const item of items) {
    const [x0, z0, x1, z1] = boxOf(item).map((v, i) =>
      Math.floor((v + (i < 2 ? -reach : reach)) / 32),
    );
    for (let i = x0; i <= x1; i++)
      for (let k = z0; k <= z1; k++) {
        const key = `${i},${k}`;
        const list = cells.get(key);
        if (list) list.push(item);
        else cells.set(key, [item]);
      }
  }
  return (x, z) =>
    cells.get(`${Math.floor(x / 32)},${Math.floor(z / 32)}`) ?? none;
}
