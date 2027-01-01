import type { Vector2 } from 'three';
import type { FenceStyle } from '../layout';
import type { Frame } from './kit';
import { every, meshFence } from './props';

/**
 * The street fences of the lots, one style per lot as in the street pictures: a low wall (or none) with pickets, bars
 * or slats on it, or wire panels. `lift` drapes them on the ground.
 */

type Lift = (x: number, z: number) => number;

const BEIGE = '#d9ccae';
const WHITE = '#eeede8';
const DARK = '#383c42';
const GREEN = '#3c6a45';

/** An upright box at `p`, `w` across, `y0` to `y1` over the ground. */
function upright(
  f: Frame,
  p: Vector2,
  w: number,
  [y0, y1]: [number, number],
  color: string,
  lift: Lift,
  key: 'paint' | 'concrete' = 'paint',
): void {
  const y = lift(p.x, p.y);
  f.box(
    key,
    [p.x - w / 2, y + y0, p.y - w / 2],
    [p.x + w / 2, y + y1, p.y + w / 2],
    color,
    { bottom: false },
  );
}

/**
 * A band `t` thick from `y0` to `y1` along the whole run: both faces and the top. A swept face looks left of its sweep,
 * so the two faces are swept in opposite directions.
 */
function band(
  f: Frame,
  line: Vector2[],
  [y0, y1]: [number, number],
  t: number,
  color: string,
  lift: Lift,
  key: 'paint' | 'concrete' = 'paint',
): void {
  const face: [number, number][] = [
    [t / 2, y0],
    [t / 2, y1],
  ];
  const top: [number, number][] = [
    [t / 2, y1],
    [-t / 2, y1],
  ];
  f.sweep(key, line, face, color, { lift });
  f.sweep(key, [...line].reverse(), face, color, { lift });
  f.sweep(key, line, top, color, { lift });
}

/** Uprights every `pitch` m between `y0` and `y1`, two rails, and a post every 2.5 m. */
function pickets(
  f: Frame,
  line: Vector2[],
  [y0, y1]: [number, number],
  pitch: number,
  w: number,
  color: string,
  lift: Lift,
): void {
  for (const { p } of every(line, pitch))
    upright(f, p, w, [y0, y1], color, lift);
  for (const { p } of every(line, 2.5, 0))
    upright(f, p, 0.09, [y0 - 0.05, y1 + 0.08], color, lift);
  for (const y of [y0 + 0.12, y1 - 0.2])
    band(f, line, [y, y + 0.05], 0.03, color, lift);
}

/** Dark grey bars on a low beige wall. */
const bars = (f: Frame, line: Vector2[], lift: Lift): void => {
  band(f, line, [0, 0.6], 0.24, BEIGE, lift, 'concrete');
  pickets(f, line, [0.6, 2.45], 0.13, 0.035, DARK, lift);
};

/** A flat bar `w` wide in the plane of a gate leaf from `p` (height y0) to `q` (height y1), seen from both sides. */
function brace(
  f: Frame,
  p: Vector2,
  y0: number,
  q: Vector2,
  y1: number,
  w: number,
  color: string,
): void {
  const v: [number, number, number][] = [
    [p.x, y0 - w / 2, p.y],
    [q.x, y1 - w / 2, q.y],
    [q.x, y1 + w / 2, q.y],
    [p.x, y0 + w / 2, p.y],
  ];
  f.quad('paint', v[0], v[1], v[2], v[3], color);
  f.quad('paint', v[3], v[2], v[1], v[0], color);
}

// (heights are measured in the street pictures against their camera, 2.5 m over the road)
const DRAW: Record<
  Exclude<FenceStyle, 'none'>,
  (f: Frame, line: Vector2[], lift: Lift) => void
> = {
  // Tall white pickets on a beige concrete wall.
  pickets(f, line, lift) {
    band(f, line, [0, 1], 0.24, BEIGE, lift, 'concrete');
    pickets(f, line, [1, 3.05], 0.15, 0.04, WHITE, lift);
  },
  bars,
  // The same with a wide beige pillar every 12 m.
  pillars(f, line, lift) {
    bars(f, line, lift);
    for (const { p } of every(line, 12, 0.25))
      upright(f, p, 0.5, [0, 2.6], BEIGE, lift, 'concrete');
  },
  // White horizontal slats.
  slats(f, line, lift) {
    for (let y = 0.25; y < 2.2; y += 0.24)
      band(f, line, [y, y + 0.12], 0.03, WHITE, lift);
    for (const { p } of every(line, 2, 0))
      upright(f, p, 0.1, [0, 2.4], WHITE, lift);
  },
  // Dark horizontal slats on a low dark base.
  darkSlats(f, line, lift) {
    band(f, line, [0, 0.35], 0.2, '#55575a', lift, 'concrete');
    for (let y = 0.45; y < 1.95; y += 0.16)
      band(f, line, [y, y + 0.08], 0.04, DARK, lift);
    for (const { p } of every(line, 2.4, 0))
      upright(f, p, 0.12, [0, 2.1], DARK, lift);
  },
  // Tall green welded mesh panels on a low concrete wall; the posts reach well over the mesh.
  green(f, line, lift) {
    band(f, line, [0, 0.45], 0.22, '#c9c6bd', lift, 'concrete');
    f.sweep(
      'fence',
      line,
      [
        [0, 0.45],
        [0, 2.8],
      ],
      '#cfe0cf',
      { lift },
    );
    for (const y of [0.5, 1.6, 2.76])
      band(f, line, [y, y + 0.04], 0.03, GREEN, lift);
    for (const { p } of every(line, 3.6, 0))
      upright(f, p, 0.09, [0.4, 3.3], GREEN, lift);
  },
  // Grey wire panels on a low beige wall.
  panels(f, line, lift) {
    band(f, line, [0, 0.5], 0.22, BEIGE, lift, 'concrete');
    meshFence(f, line, { bottom: 0.5, top: 2, square: true, lift });
  },
  // Black steel frame panels with wire mesh.
  black(f, line, lift) {
    meshFence(f, line, {
      post: '#1e2023',
      square: true,
      postTop: 1.95,
      lift,
    });
    for (const y of [0.12, 1.78])
      band(f, line, [y, y + 0.08], 0.05, '#1e2023', lift);
  },
  // A closed sliding gate: a white steel frame with zigzag braces and thin bars between them.
  lattice(f, line, lift) {
    const [low, high] = [0.2, 2.1];
    for (const y of [low, high - 0.08])
      band(f, line, [y, y + 0.08], 0.06, WHITE, lift);
    for (const { p } of every(line, 0.3))
      upright(f, p, 0.025, [low, high], WHITE, lift);
    const posts = every(line, 1.45, 0.05).map(({ p }) => p);
    posts.forEach((p, i) => {
      if (i % 2 === 0) upright(f, p, 0.09, [low - 0.1, high], WHITE, lift);
      const q = posts[i + 1];
      if (!q) return;
      const [a, b] = i % 2 ? [high, low] : [low, high];
      brace(f, p, lift(p.x, p.y) + a, q, lift(q.x, q.y) + b, 0.09, WHITE);
    });
  },
};

export function streetFence(
  f: Frame,
  line: Vector2[],
  style: FenceStyle,
  lift: Lift,
): void {
  if (line.length < 2 || style === 'none') return;
  DRAW[style](f, line, lift);
}
