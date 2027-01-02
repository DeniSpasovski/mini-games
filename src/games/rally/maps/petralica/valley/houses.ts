import { Color, CylinderGeometry, IcosahedronGeometry, Matrix4 } from 'three';
import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import type { BuildingDef } from '../../shared/types';
import { fitOf } from '../../ajvatovci/farms';
import {
  halfOf,
  onFace,
  pane,
  SOFFIT,
  type Side,
  type Site,
} from '../../ajvatovci/farms/build';
import { Local, type V3 } from '../../ajvatovci/hilltop/build/shapes';
import type { Bucket } from '../../ajvatovci/start-row/build/kit';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';
import { outsideStairs } from '../ginovci/stairs';
import { dormer, pergola, porch } from './house-extras';
import {
  BARE,
  BRICKS,
  byPlace,
  clay,
  hang,
  logs,
  onWall,
  opening,
  PLINTH_H,
  pitchOf,
  rightOf,
  roof,
  span,
  STACK,
  weatherFrom,
  type Look,
} from '../house-kit';
import {
  HOUSE_PLANS,
  nearestRoad,
  type Balcony,
  type Face,
  type StreetHouse,
  type Wing,
} from './house-plans';

/**
 * The street's houses built close up (house-plans.ts) in the start row's kit, each in its own frame as the village farms'
 * are (ajvatovci/farms/build.ts): x along its length, z across, y up from its floor.
 */

const CONCRETE = '#b9b5ac';
const RED = BRICKS.red;
const IRON = '#33373a';

/** A house's four sides as the road sees them. */
export function sidesOf(b: BuildingDef): Record<Face, Side> {
  const { x: rx, z: rz } = nearestRoad(b.x, b.z);
  const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
  // The road, from the house, in its own axes.
  const [dx, dz] = [rx - b.x, rz - b.z];
  const u = dx * c + dz * s;
  const v = dz * c - dx * s;
  const F: Side =
    Math.abs(u) > Math.abs(v)
      ? { axis: 'x', sign: Math.sign(u) }
      : { axis: 'z', sign: Math.sign(v) };
  const B = { ...F, sign: -F.sign };
  // To the right of someone who faces F: the way `rightOf` runs along it.
  const axis = F.axis === 'x' ? 'z' : 'x';
  const R: Side = { axis, sign: rightOf(F) };
  return { F, B, R, L: { axis, sign: -R.sign } };
}

const WIDTH = { w: 1.1, W: 1.9, s: 0.6 } as const;

/** The openings of one side, floor by floor (`StreetHouse`). */
function openings(
  l: Local,
  b: BuildingDef,
  s: Side,
  rows: string[],
  storey: number,
  look: Look,
  y0 = PLINTH_H,
  door = '#5d4130',
  /** Its eaves: nothing reaches up to them. */
  top = y0 + rows.length * storey,
): void {
  const half = halfOf(b, s) - 0.35;
  rows.forEach((row, f) => {
    const cell = (2 * half) / row.length;
    [...row].forEach((k, i) => {
      if (k === '-') return;
      // (under a low wall they sit lower: their heads stay below the eaves)
      const head = k === 'v' ? 0.85 : k === 's' ? 2.2 : 2.44;
      const floor = y0 + f * storey;
      const y = floor - Math.max(0, floor + head - top + 0.06);
      const u = rightOf(s) * (-half + cell * (i + 0.5));
      const fit = (w: number) => Math.min(w, cell - 0.35, 2 * half - 0.3);
      if (k === 'D' || k === 'B') {
        if (k === 'B') {
          // A glazed door on to the balcony, a window beside it.
          const w = fit(1.9);
          const door = w * 0.45;
          const at = (v: number) => u + rightOf(s) * v;
          opening(
            l,
            b,
            s,
            at(-w / 2 + door / 2),
            [y + 0.06, y + 2.15],
            door,
            look,
            {
              leaves: 1,
              box: false,
            },
          );
          opening(
            l,
            b,
            s,
            at(door / 2 + 0.06),
            [y + 0.95, y + 2.15],
            w - door - 0.14,
            look,
          );
          return;
        }
        const w = fit(1.05);
        onWall(
          l,
          b,
          s,
          'paint',
          [u - w / 2 - 0.09, u + w / 2 + 0.09],
          [y, y + 2.2],
          [0, 0.05],
          look.frame,
        );
        onWall(
          l,
          b,
          s,
          'paint',
          [u - w / 2, u + w / 2],
          [y + 0.02, y + 2.1],
          [0.05, 0.075],
          door,
        );
        pane(l, b, s, [u - w * 0.22, u + w * 0.22], [y + 1.15, y + 1.9], 0.08);
        // Two steps up to it and a small roof over it.
        for (const [j, o] of [
          [1, 1.3],
          [2, 0.95],
        ])
          onWall(
            l,
            b,
            s,
            'wall',
            [
              u - 0.55 - 0.15 * (2 - j) - w / 4,
              u + 0.55 + 0.15 * (2 - j) + w / 4,
            ],
            [-0.5, (y * j) / 2],
            [0, o],
            CONCRETE,
          );
        return;
      }
      if (k === 'G') {
        const w = fit(2.7);
        onWall(
          l,
          b,
          s,
          'wall',
          [u - w / 2 - 0.12, u + w / 2 + 0.12],
          [-0.3, 2.5],
          [0, 0.05],
          '#a8a49b',
        );
        for (const e of [-1, 1])
          onWall(
            l,
            b,
            s,
            'sheet',
            [u + (e < 0 ? -w / 2 : 0.02), u + (e < 0 ? -0.02 : w / 2)],
            [0.05, 2.35],
            [0.05, 0.09],
            '#7b5a48',
          );
        return;
      }
      if ('oOxhv'.includes(k)) {
        const w = fit(k === 'O' ? 2 : k === 'v' ? 0.5 : 1.15);
        const [lo, hi] = k === 'v' ? [0.3, 0.75] : [0.85, 2.15];
        // A hole shows the dark room, set off by a pale reveal; brick and boards fill the others.
        onWall(
          l,
          b,
          s,
          'wall',
          [u - w / 2 - 0.1, u + w / 2 + 0.1],
          [y + lo - 0.1, y + hi + (k === 'v' ? 0.06 : 0.16)],
          [0, 0.03],
          '#a9a59b',
        );
        onWall(
          l,
          b,
          s,
          k === 'x' ? 'paleBrick' : k === 'h' ? 'timberPost' : 'paint',
          [u - w / 2, u + w / 2],
          [y + lo, y + hi],
          [0.03, k === 'h' ? 0.07 : 0.045],
          k === 'x' ? RED : k === 'h' ? '#7b5b41' : '#14130f',
          'ftbe',
        );
        return;
      }
      const w = fit(WIDTH[k as keyof typeof WIDTH]);
      const [lo, hi] = k === 's' ? [1.5, 2.1] : [0.85, 2.15];
      opening(l, b, s, u, [y + lo, y + hi], w, look, {
        box: k !== 's',
        leaves: k === 'W' ? 3 : undefined,
      });
    });
  });
}

/** A railing along `a`..`b` of a side, at `y`, `o` m out of the wall. */
function railing(
  l: Local,
  b: BuildingDef,
  s: Side,
  [a, c]: [number, number],
  y: number,
  out: number,
  rail: Balcony['rail'],
  walls: string,
): void {
  const H = 0.95;
  /** A piece of it: `u` along (front) or out (ends). */
  const ends = [a + 0.05, c - 0.05];
  const front = (
    key: MatKey,
    u: [number, number],
    ys: [number, number],
    t: number,
    color: string,
  ) => onWall(l, b, s, key, span(s, ...u), ys, [out - t, out], color);
  const end = (
    key: MatKey,
    k: number,
    o: [number, number],
    ys: [number, number],
    t: number,
    color: string,
  ) =>
    onWall(
      l,
      b,
      s,
      key,
      span(s, ends[k] - t / 2, ends[k] + t / 2),
      ys,
      o,
      color,
    );
  if (rail === 'wall') {
    front('render', [a, c], [y, y + 0.85], 0.12, walls);
    front('wall', [a - 0.03, c + 0.03], [y + 0.85, y + 0.91], 0.18, '#c9c5bb');
    for (const k of [0, 1]) {
      end('render', k, [0, out - 0.1], [y, y + 0.85], 0.1, walls);
      end('wall', k, [0, out - 0.1], [y + 0.85, y + 0.91], 0.16, '#c9c5bb');
    }
    return;
  }
  if (rail === 'lattice') {
    for (let u = a + 0.06; u < c; u += 0.2)
      front('timberPost', [u - 0.015, u + 0.015], [y, y + H], 0.02, '#8a6a4b');
    for (let h = 0.08; h < H; h += 0.2) {
      front('timber', [a, c], [y + h, y + h + 0.03], 0.035, '#8a6a4b');
      for (const k of [0, 1])
        end('timber', k, [0, out], [y + h, y + h + 0.03], 0.035, '#8a6a4b');
    }
    for (const k of [0, 1])
      for (let o = 0.1; o < out; o += 0.2)
        end('timberPost', k, [o, o + 0.03], [y, y + H], 0.02, '#8a6a4b');
    front('timber', [a, c], [y + H, y + H + 0.06], 0.1, '#6b4f38');
    for (const k of [0, 1])
      end('timber', k, [0, out], [y + H, y + H + 0.06], 0.1, '#6b4f38');
    return;
  }
  if (rail === 'timber') {
    for (let h = 0.12; h < 0.9; h += 0.2) {
      front('timber', [a, c], [y + h, y + h + 0.15], 0.03, '#8a6a4b');
      for (const k of [0, 1])
        end('timber', k, [0, out], [y + h, y + h + 0.15], 0.03, '#8a6a4b');
    }
    for (let u = a; u <= c + 0.01; u += (c - a) / Math.ceil((c - a) / 1.6))
      front('timberPost', [u - 0.04, u + 0.04], [y, y + H], 0.08, '#6b4f38');
    front(
      'timber',
      [a - 0.05, c + 0.05],
      [y + H, y + H + 0.05],
      0.12,
      '#7a5b40',
    );
    return;
  }
  const cast = rail === 'cast';
  const [step, t, color, key] = cast
    ? ([0.24, 0.1, '#d6d2c7', 'paint'] as const)
    : ([0.13, 0.02, IRON, 'metal'] as const);
  for (let u = a + 0.06; u < c; u += step)
    front(key, [u - t / 2, u + t / 2], [y + 0.05, y + H], t, color);
  for (const k of [0, 1])
    for (let o = 0.1; o < out - 0.05; o += step)
      end(key, k, [o, o + t], [y + 0.05, y + H], t, color);
  const top = cast ? 0.16 : 0.05;
  front(key, [a, c], [y + H, y + H + (cast ? 0.09 : 0.04)], top, color);
  for (const k of [0, 1])
    end(key, k, [0, out], [y + H, y + H + (cast ? 0.09 : 0.04)], top, color);
  if (cast) front(key, [a, c], [y, y + 0.08], top, color);
}

function balcony(
  l: Local,
  b: BuildingDef,
  s: Side,
  o: Balcony,
  y: number,
  walls: string,
  foot: number,
): void {
  const at = span(s, o.from, o.to);
  onWall(l, b, s, 'wall', at, [y - 0.2, y], [0, o.out + 0.06], '#cbc7bc');
  railing(l, b, s, [o.from, o.to], y, o.out, o.rail, o.color ?? walls);
  if (o.flowers) {
    onWall(
      l,
      b,
      s,
      'paint',
      span(s, o.from + 0.15, o.to - 0.15),
      [y + 0.72, y + 0.92],
      [o.out, o.out + 0.2],
      '#7a4a38',
    );
    for (let u = o.from + 0.3, i = 0; u < o.to - 0.2; u += 0.24, i++) {
      const at = onFace(
        b,
        s,
        rightOf(s) * u,
        y + 0.98 + 0.05 * (i % 2),
        o.out + 0.1,
      );
      l.add(
        'leaf',
        new IcosahedronGeometry(0.15 + 0.04 * (i % 3), 0),
        i % 3 ? o.flowers : '#4f6c2f',
        new Matrix4().makeTranslation(...at),
      );
    }
  }
  for (const [i, color] of (o.rugs ?? []).entries()) {
    const u = o.from + 0.9 + i * 1.5;
    for (const [lo, e] of [
      [0.25, [o.out + 0.01, o.out + 0.035]],
      [0.5, [o.out - 0.09, o.out - 0.06]],
    ] as [number, [number, number]][])
      onWall(
        l,
        b,
        s,
        'paint',
        span(s, u, u + 1.15),
        [y + lo, y + 1.02],
        e,
        color,
      );
    onWall(
      l,
      b,
      s,
      'paint',
      span(s, u, u + 1.15),
      [y + 1, y + 1.02],
      [o.out - 0.09, o.out + 0.035],
      color,
    );
  }
  if (!o.posts) return;
  // The terrace under it: a concrete floor, columns.
  onWall(l, b, s, 'wall', at, [foot, 0.42], [0, o.out + 0.25], '#b2aea5');
  const n = Math.max(1, Math.round((o.to - o.from) / 3.4));
  for (let i = 0; i <= n; i++) {
    const u = o.from + 0.15 + ((o.to - o.from - 0.3) * i) / n;
    onWall(
      l,
      b,
      s,
      'render',
      span(s, u - 0.14, u + 0.14),
      [0.42, y - 0.2],
      [o.out - 0.26, o.out + 0.02],
      walls,
    );
  }
}

/** The strip of roof over a balcony, and the posts it stands on. */
function overBalcony(
  l: Local,
  b: BuildingDef,
  s: Side,
  o: Balcony,
  floor: number,
  color: string,
  walls: string,
): void {
  const n = Math.max(1, Math.round((o.to - o.from) / 2.8));
  const low = b.h - 0.34;
  for (let i = 0; i <= n; i++) {
    const u = o.from + 0.15 + ((o.to - o.from - 0.3) * i) / n;
    onWall(
      l,
      b,
      s,
      'render',
      span(s, u - 0.13, u + 0.13),
      [floor, low],
      [o.out - 0.26, o.out - 0.01],
      walls,
    );
  }
  onWall(
    l,
    b,
    s,
    'timber',
    span(s, o.from, o.to),
    [low - 0.05, low + 0.13],
    [o.out - 0.24, o.out - 0.06],
    '#77604a',
  );
  const r = rightOf(s);
  const at = (u: number, y: number, out: number) => onFace(b, s, r * u, y, out);
  l.roof(
    [
      at(o.from - 0.3, low + 0.06, o.out + 0.35),
      at(o.to + 0.3, low + 0.06, o.out + 0.35),
      at(o.to + 0.3, b.h + 0.12, 0),
      at(o.from - 0.3, b.h + 0.12, 0),
    ],
    { color: clay(color), trim: [0, 1, 3], soffit: SOFFIT, fascia: '#6e5b4e' },
  );
}

const BOX = (l: Local, key: MatKey, a: V3, b: V3, color: string | Color) =>
  l.box(key, a, b, color);

/** A lower part on a side (`Wing`), in its own frame: x to the right as seen from outside, z out of the wall. */
function wing(l: Local, o: Wing, foot: number, look: Look): void {
  const [W, D] = [o.w / 2, o.out / 2];
  const rise = o.roof === 'sheet' ? 0.16 : 0.34;
  const back = o.h + o.out * Math.tan(rise);
  const b = { w: o.w, d: o.out, h: o.h } as BuildingDef;
  const front: Side = { axis: 'z', sign: 1 };
  const gable = o.roof === 'gable' || o.roof === 'along';
  const terrace = o.roof === 'terrace';
  const floors = (o.row ?? '').split('/');
  if (o.walls) {
    BOX(l, 'wall', [-W - 0.03, foot, -D], [W + 0.03, 0.3, D + 0.03], '#a39e95');
    BOX(
      l,
      o.bare ? 'paleBrick' : 'render',
      [-W, 0.3, -D],
      [W, o.h, D],
      o.bare ? RED : o.walls,
    );
    if (!gable && !terrace)
      for (const s of [1, -1])
        l.fan(
          'render',
          [
            [s * W, o.h - 0.01, -D],
            [s * W, o.h - 0.01, D],
            [s * W, back - 0.06, -D],
          ],
          o.walls,
          [s, 0, 0],
          (p) => [p[2], p[1]],
        );
    openings(l, b, front, floors, (o.h - 0.3) / floors.length, look, 0.3);
    for (const [i, sign] of [
      [0, -1],
      [1, 1],
    ]) {
      const rows = o.ends?.[i]?.split('/');
      if (rows)
        openings(
          l,
          b,
          { axis: 'x', sign },
          rows,
          (o.h - 0.3) / rows.length,
          look,
          0.3,
        );
    }
  } else {
    // (its floor lies on the ground, lower than the house's)
    const floor = Math.min(0.12, foot + 0.5);
    BOX(l, 'wall', [-W, foot, -D], [W, floor, D + 0.1], '#aaa69d');
    const n = Math.max(1, Math.round(o.w / 2.8));
    for (let i = 0; i <= n; i++) {
      const x = -W + 0.12 + ((o.w - 0.24) * i) / n;
      BOX(
        l,
        'timberPost',
        [x - 0.07, floor, D - 0.2],
        [x + 0.07, o.h - 0.12, D - 0.06],
        '#77604a',
      );
    }
    BOX(
      l,
      'timber',
      [-W, o.h - 0.16, D - 0.21],
      [W, o.h - 0.02, D - 0.05],
      '#77604a',
    );
    if (o.wood) logs(l, W - 0.4, -D + 0.05, -D + 0.85);
  }
  if (gable) {
    roof(
      l,
      { ...b, w: o.w, d: o.out },
      { clay: o.color, clip: 0, cross: o.roof === 'gable', pitch: 0.38 },
      o.bare
        ? { key: 'paleBrick', color: RED }
        : { key: 'render', color: o.walls ?? '#cfcac0' },
    );
    return;
  }
  if (terrace) {
    BOX(
      l,
      'wall',
      [-W - 0.12, o.h - 0.2, -D],
      [W + 0.12, o.h, D + 0.12],
      '#c6c2b8',
    );
    // (the railing is a balcony's: it stands out from the house's own wall)
    const base = { ...b, d: -o.out } as BuildingDef;
    railing(
      l,
      base,
      front,
      [-W, W],
      o.h,
      o.out,
      o.rail ?? 'iron',
      o.walls ?? '#cfcac0',
    );
    return;
  }
  const over = 0.3;
  const low = o.h - over * Math.tan(rise);
  const pts: V3[] = [
    [-W - 0.2, low, D + over],
    [W + 0.2, low, D + over],
    [W + 0.2, back, -D],
    [-W - 0.2, back, -D],
  ];
  if (o.roof === 'lean')
    l.roof(pts, {
      color: clay(o.color),
      trim: [0, 1, 3],
      soffit: SOFFIT,
      fascia: '#6e5b4e',
    });
  else {
    const uv = (p: V3): [number, number] => [p[0], p[2]];
    l.fan('sheet', pts, o.color, [0, 1, 0], uv);
    l.slab(pts, [0, 1, 0], uv, {
      trim: [0, 1, 3],
      under: 0.06,
      soffit: '#77736c',
      fascia: '#8b8781',
    });
  }
}

/** A place in a frame's own axes, as a site of its own with the same bearing. */
export const shift = (l: Local, x: number, z: number, turn = 0) => {
  const { x: X, z: Z, yaw } = l.site;
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  return { x: X + x * c - z * s, z: Z + x * s + z * c, yaw: yaw + turn };
};

/** Where a wing stands in its house's frame: its middle, the turn of its own frame. */
function wingAt(
  b: BuildingDef,
  s: Side,
  o: Wing,
): { x: number; z: number; turn: number } {
  const [x, , z] = onFace(b, s, rightOf(s) * o.at, 0, o.out / 2);
  const turn =
    s.axis === 'z' ? (s.sign > 0 ? 0 : Math.PI) : (-s.sign * Math.PI) / 2;
  return { x, z, turn };
}

/** A concrete frame over walls of bare blocks: columns at the corners and between, a ring beam per floor. */
function bareFrame(
  l: Local,
  b: BuildingDef,
  from: number,
  storey: number,
  C = '#b4b0a6',
): void {
  for (const s of [
    { axis: 'z', sign: 1 },
    { axis: 'z', sign: -1 },
    { axis: 'x', sign: 1 },
    { axis: 'x', sign: -1 },
  ] as Side[]) {
    const half = halfOf(b, s);
    const n = Math.max(2, Math.round(half / 2));
    for (let i = 0; i <= n; i++) {
      const u = -half + (2 * half * i) / n;
      onWall(
        l,
        b,
        s,
        'wall',
        [Math.max(-half, u - 0.14), Math.min(half, u + 0.14)],
        [from, b.h],
        [-0.1, 0.02],
        C,
      );
    }
    for (let y = from + storey; y < b.h + 0.1; y += storey)
      onWall(
        l,
        b,
        s,
        'wall',
        [-half, half],
        [y - 0.26, Math.min(y, b.h)],
        [-0.1, 0.025],
        C,
      );
  }
}

// ----- A house -----

export function house(
  l: Local,
  h: Omit<StreetHouse, 'row'> & { row: number },
  b: BuildingDef,
  site: Site,
): void {
  const sides = sidesOf(b);
  const [W, D] = [b.w / 2, b.d / 2];
  const storey = h.storey ?? (b.h - PLINTH_H) / b.floors;
  const look: Look = {
    far: !!h.far,
    frame: h.frame ?? '#e9e8e3',
    shutter: h.frame ?? ['#d9d6cc', '#cdbfa3', '#e2e0da', '#b8a58a'][h.row % 4],
    seed: h.row,
  };
  const bare = h.brick ? BRICKS[h.brick] : BARE;
  const block: MatKey = h.brick ? 'paleBrick' : 'brick';
  const skin: MatKey = h.skin === 'brick' ? 'paleBrick' : (h.skin ?? 'render');
  const walls = h.skin === 'brick' ? RED : h.walls;
  const split = h.bare === 'upper' ? PLINTH_H + storey : PLINTH_H;
  l.box(
    'wall',
    [-W - 0.04, site.foot, -D - 0.04],
    [W + 0.04, PLINTH_H, D + 0.04],
    '#a39e95',
  );
  if (h.bare !== 'all')
    l.box(skin, [-W, PLINTH_H, -D], [W, h.bare ? split : b.h, D], walls);
  if (h.bare) {
    l.box(block, [-W, split, -D], [W, b.h, D], bare);
    bareFrame(l, b, split, storey, h.concrete);
  }
  const shape = h.porch
    ? {
        ...h.roof,
        reach: [sides[h.porch[0]].sign, h.porch[1]] as [1 | -1, number],
      }
    : h.roof;
  const top = roof(
    l,
    b,
    shape,
    h.boards
      ? { key: 'timberPost', color: h.boards }
      : h.bare
        ? { key: block, color: bare }
        : { key: skin, color: walls },
  );
  if (h.porch) porch(l, b, sides[h.porch[0]], h.porch[1], site.foot, PLINTH_H);
  for (const [face, u, w] of h.dormers ?? [])
    dormer(l, b, sides[face], h.roof, u, w, h.walls, look);
  if (h.pergola) {
    const [face, ...o] = h.pergola;
    pergola(l, b, sides[face], o, site.foot);
  }
  for (const [face, from, to, y0, y1, color, key] of h.panels ?? [])
    onWall(
      l,
      b,
      sides[face],
      key === 'brick' ? 'paleBrick' : (key ?? 'render'),
      span(sides[face], from, to),
      [y0, y1],
      [0, 0.02],
      key === 'brick' ? RED : color,
      'fe',
    );
  for (const face of ['F', 'B', 'L', 'R'] as const)
    if (h[face])
      openings(
        l,
        b,
        sides[face],
        h[face]!,
        storey,
        look,
        PLINTH_H,
        h.door,
        // (up into the gable where there is one)
        (h.roof.clip ?? 1) < 1 && (sides[face].axis === 'x') === !h.roof.cross
          ? Infinity
          : b.h,
      );
  // Small windows under the gables.
  const rise = top - b.h;
  if (h.attic && (h.roof.clip ?? 1) < 1)
    for (const sign of [1, -1]) {
      const s: Side = { axis: h.roof.cross ? 'z' : 'x', sign };
      const y = b.h + Math.min(0.25, rise * 0.12);
      for (let i = 0; i < h.attic; i++)
        if (h.F?.[0].includes('o') || h.F?.[0].includes('O'))
          onWall(
            l,
            b,
            s,
            'paint',
            [-0.4, 0.4],
            [y, y + 1],
            [0, 0.04],
            '#14130f',
          );
        else
          opening(
            l,
            b,
            s,
            (i - (h.attic - 1) / 2) * 1.5,
            [y, y + Math.min(0.95, rise * 0.42)],
            0.7,
            look,
            { box: false },
          );
    }
  for (const o of h.balconies ?? []) {
    balcony(l, b, sides[o.on], o, PLINTH_H + storey - 0.02, h.walls, site.foot);
    if (o.roofed)
      overBalcony(
        l,
        b,
        sides[o.on],
        o,
        PLINTH_H + storey,
        h.roof.clay,
        h.walls,
      );
  }
  for (const o of h.wings ?? []) {
    const s = sides[o.on];
    const { x, z, turn } = wingAt(b, s, o);
    wing(
      new Local(l.frame.bucket, l.frame.tile, shift(l, x, z, turn), l.baseY),
      o,
      site.foot,
      look,
    );
  }
  if (h.stairs) {
    const s = sides[h.stairs[0]];
    outsideStairs(
      l,
      { b, front: 1, stairs: (h.stairs[1] * rightOf(s)) as 1 | -1 },
      site,
      s,
    );
  }
  for (const [x, brick] of h.chimneys ?? []) {
    const key: MatKey = brick ? 'brick' : 'render';
    const off = x % 1 ? 0.5 : -0.6;
    const [u, z] = h.roof.cross ? [off, x] : [x, off];
    l.box(
      key,
      [u - 0.27, b.h - 0.2, z - 0.24],
      [u + 0.27, top + 0.65, z + 0.24],
      brick ? STACK : h.walls,
    );
    l.box(
      'wall',
      [u - 0.34, top + 0.65, z - 0.31],
      [u + 0.34, top + 0.74, z + 0.31],
      '#8f8b84',
    );
  }
  for (const [kind, face, u, y] of h.hung ?? [])
    hang(l, b, sides[face], kind, u, y);
  if (h.heater) {
    const turned = h.roof.cross
      ? new Local(
          l.frame.bucket,
          l.frame.tile,
          shift(l, 0, 0, Math.PI / 2),
          l.baseY,
        )
      : l;
    const plan = h.roof.cross ? { ...b, w: b.d, d: b.w } : b;
    heater(turned, plan, h.heater, Math.tan(pitchOf(h.roof)));
  }
}

/** A solar water heater on the slope `sign`: the tilted collector, the tank over it on its stand. */
function heater(l: Local, b: BuildingDef, sign: number, t: number): void {
  const x = -b.w / 5;
  const z = (sign * b.d) / 4;
  const y = b.h + (b.d / 4) * t;
  const m = new Matrix4()
    .makeTranslation(x, y + 0.6, z)
    .multiply(new Matrix4().makeRotationX(sign * 0.75));
  l.box('metal', [-1, -0.04, -0.8], [1, 0.04, 0.8], '#26303c', m);
  l.add(
    'paint',
    new CylinderGeometry(0.28, 0.28, 2.1, 12),
    '#dfe1e1',
    new Matrix4()
      .makeTranslation(x, y + 1.25, z - sign * 0.7)
      .multiply(new Matrix4().makeRotationZ(Math.PI / 2)),
  );
  for (const k of [-0.9, 0.9])
    l.box(
      'metal',
      [x + k - 0.025, y - 0.1, z - sign * 0.7 - 0.025],
      [x + k + 0.025, y + 1.2, z - sign * 0.7 + 0.025],
      '#8b9094',
    );
}

/** All of them, a step per house. */
export function* buildHouses(
  bucket: Bucket,
  ground: TerrainSampler,
  tile: (x: number, z: number) => string,
): Generator<void> {
  for (const { h, b } of HOUSE_PLANS) {
    const key = tile(b.x, b.z);
    const weather = weatherFrom(bucket, key);
    const { base, foot } = fitOf(b, ground);
    const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
    house(
      new Local(bucket, key, { x: b.x, z: b.z, yaw: b.angle }, base),
      h,
      b,
      {
        front: 1,
        foot: foot - 0.3,
        ground: (x, z) =>
          ground.height(b.x + x * c - z * s, b.z + x * s + z * c) - base,
        free: () => true,
      },
    );
    weather(base, base + b.h, h.roof.worn);
    yield;
  }
}

/** Each part's plan (house and wings): middle, half sizes, bearing, height. */
export const solidsOf = ({
  h,
  b,
}: {
  h: Omit<StreetHouse, 'row'>;
  b: BuildingDef;
}) => {
  const sides = sidesOf(b);
  const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
  const at = (x: number, z: number) => ({
    x: b.x + x * c - z * s,
    z: b.z + x * s + z * c,
  });
  const rise = (b.d / 2) * Math.tan(pitchOf(h.roof));
  return [
    { b, ...at(0, 0), hx: b.w / 2, hz: b.d / 2, angle: b.angle, h: b.h + rise },
    ...(h.wings ?? []).map((o) => {
      const { x, z, turn } = wingAt(b, sides[o.on], o);
      return {
        b,
        ...at(x, z),
        hx: o.w / 2,
        hz: o.out / 2,
        angle: b.angle + turn,
        h: o.h,
      };
    }),
    ...(h.balconies ?? [])
      .filter((o) => o.posts)
      .map((o) => {
        const side = sides[o.on];
        const [x, , z] = onFace(
          b,
          side,
          (rightOf(side) * (o.from + o.to)) / 2,
          0,
          o.out / 2,
        );
        const [u, v] = [(o.to - o.from) / 2, o.out / 2 + 0.1];
        const [hx, hz] = side.axis === 'z' ? [u, v] : [v, u];
        return { b, ...at(x, z), hx, hz, angle: b.angle, h: PLINTH_H };
      }),
  ];
};
export const SOLIDS = HOUSE_PLANS.flatMap(solidsOf);

const near = byPlace(SOLIDS, ({ x, z, hx, hz }) => {
  const r = Math.hypot(hx, hz);
  return [x - r, z - r, x + r, z + r];
});
/** Is (x, z) within `m` of this part? */
export function inPart(
  o: ReturnType<typeof solidsOf>[number],
  x: number,
  z: number,
  m: number,
): boolean {
  const [dx, dz] = [x - o.x, z - o.z];
  const [c, s] = [Math.cos(o.angle), Math.sin(o.angle)];
  return (
    Math.abs(dx * c + dz * s) < o.hx + m && Math.abs(dz * c - dx * s) < o.hz + m
  );
}
/** Is (x, z) within `m` of a house, a wing or a terrace? */
export const inHouse = (x: number, z: number, m: number): boolean =>
  near(x, z).some((o) => inPart(o, x, z, m));

export const collidersOf = (
  solids: ReturnType<typeof solidsOf>,
  ground: TerrainSampler,
): StaticCollider[] =>
  solids.map(({ b, x, z, hx, hz, angle, h }) => ({
    kind: 'box',
    x,
    z,
    y: fitOf(b, ground).base - 0.5,
    h: h + 0.5,
    hx,
    hz,
    rot: -angle,
    r: Math.hypot(hx, hz),
  }));
export const houseColliders = (ground: TerrainSampler): StaticCollider[] =>
  collidersOf(SOLIDS, ground);
