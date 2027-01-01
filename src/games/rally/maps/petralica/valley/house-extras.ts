import { HEDGE_LENGTH } from '../../../assets/builders/hedges';
import { hash3 } from '../../../../../shared/rng';
import type { BuildingDef } from '../../shared/types';
import { halfOf, onFace, type Side } from '../../ajvatovci/farms/build';
import type { Local, V3 } from '../../ajvatovci/hilltop/build/shapes';
import {
  clay,
  onWall,
  opening,
  pitchOf,
  rightOf,
  span,
  type Look,
  type Roof,
} from '../house-kit';

/** What some of the street's houses have on top of the plain ones (houses.ts): dormers, vines over a frame, a porch's posts. */

/** Height of a pergola's frame (m). */
const PERGOLA = 2.35;

/** How far inside the wall a dormer's front stands, its height (m). */
const [BACK, TALL] = [0.75, 1.35];

/** A dormer with a flat-pitched roof in the slope over side `s`, `u` m along it (+ = right as seen from outside). */
export function dormer(
  l: Local,
  b: BuildingDef,
  s: Side,
  r: Roof,
  u: number,
  w: number,
  walls: string,
  look: Look,
): void {
  const t = Math.tan(pitchOf(r));
  const flat = 0.14;
  const foot = b.h + BACK * t;
  const top = foot + TALL;
  // Where its roof meets the slope, in from the wall.
  const deep = (top - b.h - BACK * flat) / (t - flat);
  const at = (v: number, y: number, inward: number): V3 =>
    onFace(b, s, rightOf(s) * (u + v), y, -inward);
  const h = w / 2;
  const n: V3 = s.axis === 'z' ? [0, 0, s.sign] : [s.sign, 0, 0];
  l.fan(
    'render',
    [
      at(-h, foot - 0.1, BACK),
      at(h, foot - 0.1, BACK),
      at(h, top, BACK),
      at(-h, top, BACK),
    ],
    walls,
    n,
    (p) => [s.axis === 'z' ? p[0] : p[2], p[1]],
  );
  for (const e of [-1, 1]) {
    const o = onFace(b, s, rightOf(s) * e, 0, 0);
    const mid = onFace(b, s, 0, 0, 0);
    l.fan(
      'render',
      [
        at(e * h, foot - 0.1, BACK),
        at(e * h, top, BACK),
        at(e * h, b.h + deep * t, deep),
      ],
      walls,
      [o[0] - mid[0], 0, o[2] - mid[2]],
      (p) => [s.axis === 'z' ? p[2] : p[0], p[1]],
    );
  }
  const o = 0.28;
  const low = top - o * flat;
  l.roof(
    [
      at(-h - 0.2, low, BACK - o),
      at(h + 0.2, low, BACK - o),
      at(h + 0.2, b.h + deep * t + 0.02, deep),
      at(-h - 0.2, b.h + deep * t + 0.02, deep),
    ],
    {
      color: clay(r.clay),
      trim: [0, 1, 3],
      soffit: '#8d7a66',
      fascia: '#6e5b4e',
    },
  );
  // The window on its front: the same wall plane, moved in.
  const inner = { ...b, w: b.w, d: b.d };
  if (s.axis === 'z') inner.d -= 2 * BACK;
  else inner.w -= 2 * BACK;
  const pair = w > 2 ? 2 : 1;
  for (let i = 0; i < pair; i++)
    opening(
      l,
      inner,
      s,
      rightOf(s) * (u + (i - (pair - 1) / 2) * (w / pair)),
      [foot + 0.28, top - 0.18],
      Math.min(1, w / pair - 0.35),
      look,
      { box: false },
    );
}

/** The posts and the beam under a roof that runs on `out` m past side `s`, steps up to the floor under it. */
export function porch(
  l: Local,
  b: BuildingDef,
  s: Side,
  out: number,
  foot: number,
  floor: number,
): void {
  const half = halfOf(b, s);
  const POST = '#7a6048';
  onWall(
    l,
    b,
    s,
    'wall',
    [-half, half],
    [foot, floor],
    [0, out - 0.1],
    '#b2aea5',
  );
  for (const k of [1, 2])
    onWall(
      l,
      b,
      s,
      'wall',
      [-0.9, 0.9],
      [foot, floor - 0.2 * k],
      [out - 0.1, out - 0.1 + 0.3 * k],
      '#b9b5ac',
    );
  const n = Math.max(1, Math.round((2 * half) / 3.4));
  for (let i = 0; i <= n; i++) {
    const u = -half + 0.12 + ((2 * half - 0.24) * i) / n;
    onWall(
      l,
      b,
      s,
      'timberPost',
      [u - 0.08, u + 0.08],
      [floor, b.h - 0.1],
      [out - 0.35, out - 0.19],
      POST,
    );
  }
  onWall(
    l,
    b,
    s,
    'timber',
    [-half, half],
    [b.h - 0.16, b.h + 0.06],
    [out - 0.36, out - 0.18],
    POST,
  );
}

/** Vines over a frame of posts beside a house. */
export function pergola(
  l: Local,
  b: BuildingDef,
  s: Side,
  [from, to, out]: [number, number, number],
  foot: number,
): void {
  const H = PERGOLA;
  const IRON = '#6d6a62';
  const n = Math.max(1, Math.round((to - from) / 2.8));
  for (let i = 0; i <= n; i++) {
    const u = from + 0.1 + ((to - from - 0.2) * i) / n;
    const at = span(s, u - 0.035, u + 0.035);
    onWall(l, b, s, 'metal', at, [foot, H], [out - 0.07, out], IRON);
    onWall(l, b, s, 'metal', at, [H - 0.05, H], [0, out], IRON);
  }
  for (const o of [0.1, out * 0.37, out * 0.68, out])
    onWall(
      l,
      b,
      s,
      'metal',
      span(s, from, to),
      [H, H + 0.03],
      [o - 0.03, o],
      IRON,
    );
}

/** The leaves over a pergola, in its house's frame: lengths of hedge laid flat, sprays hanging out at the edges. */
export function vines(
  b: BuildingDef,
  s: Side,
  [from, to, out]: [number, number, number],
  seed: number,
): { asset: string; at: V3; turn: number; size: V3; variant: number }[] {
  const k = (i: number, j: number) => (hash3(seed, i, j, 2221) % 1000) / 1000;
  const turn = s.axis === 'z' ? 0 : Math.PI / 2;
  const [n, m] = [
    Math.max(1, Math.round((to - from) / HEDGE_LENGTH)),
    Math.max(1, Math.round(out / 0.72)),
  ];
  const long = (to - from) / n;
  const at = (u: number, o: number, y: number) =>
    onFace(b, s, rightOf(s) * u, y, o);
  const flat = Array.from({ length: n * m }, (_, i) => {
    const [a, c] = [i % n, Math.floor(i / n)];
    return {
      asset: 'clipped_hedge',
      at: at(
        from + long * (a + 0.5),
        (out * (c + 0.5)) / m,
        PERGOLA - 0.12 + 0.1 * k(i, 1),
      ),
      turn,
      size: [
        (long / HEDGE_LENGTH) * 1.04,
        0.1 + 0.07 * k(i, 2),
        (out / m / 0.84) * 1.12,
      ] as V3,
      variant: i % 3,
    };
  });
  const sprays = Math.round((to - from) * 2);
  return [
    ...flat,
    ...Array.from({ length: sprays }, (_, i) => ({
      asset: 'pack_bush',
      at: at(
        from + ((to - from) * (i + k(i, 3))) / sprays,
        out * (i % 3 ? 1.02 - 0.12 * k(i, 4) : k(i, 4)),
        PERGOLA - 0.42 + 0.3 * k(i, 5),
      ),
      turn: 6.3 * k(i, 6),
      size: [0.62, 0.5, 0.62] as V3,
      variant: i % 3,
    })),
  ];
}
