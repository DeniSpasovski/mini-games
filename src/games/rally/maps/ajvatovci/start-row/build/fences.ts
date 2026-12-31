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
): void {
  const y = lift(p.x, p.y);
  f.box(
    'paint',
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

const DRAW: Record<
  FenceStyle,
  (f: Frame, line: Vector2[], lift: Lift) => void
> = {
  // White pickets on a low beige concrete wall.
  pickets(f, line, lift) {
    band(f, line, [0, 0.75], 0.24, BEIGE, lift, 'concrete');
    pickets(f, line, [0.75, 1.9], 0.14, 0.035, WHITE, lift);
  },
  // Dark grey bars on a low beige wall, a beige pillar every 6 m.
  bars(f, line, lift) {
    band(f, line, [0, 0.5], 0.24, BEIGE, lift, 'concrete');
    pickets(f, line, [0.5, 1.75], 0.12, 0.03, DARK, lift);
    for (const { p } of every(line, 6, 0))
      upright(f, p, 0.36, [0, 1.85], BEIGE, lift);
  },
  // White horizontal slats.
  slats(f, line, lift) {
    for (let y = 0.22; y < 1.6; y += 0.17)
      band(f, line, [y, y + 0.09], 0.03, WHITE, lift);
    for (const { p } of every(line, 2, 0))
      upright(f, p, 0.1, [0, 1.75], WHITE, lift);
  },
  // Dark horizontal slats on a low dark base.
  darkSlats(f, line, lift) {
    band(f, line, [0, 0.35], 0.2, '#55575a', lift, 'concrete');
    for (let y = 0.45; y < 1.75; y += 0.16)
      band(f, line, [y, y + 0.08], 0.04, DARK, lift);
    for (const { p } of every(line, 2.4, 0))
      upright(f, p, 0.12, [0, 1.85], DARK, lift);
  },
  // Green welded mesh panels on a low concrete wall.
  green(f, line, lift) {
    band(f, line, [0, 0.45], 0.22, '#c9c6bd', lift, 'concrete');
    f.sweep(
      'fence',
      line,
      [
        [0, 0.45],
        [0, 1.9],
      ],
      '#cfe0cf',
      { lift },
    );
    for (const y of [0.5, 1.15, 1.86])
      band(f, line, [y, y + 0.04], 0.03, GREEN, lift);
    for (const { p } of every(line, 2.5, 0))
      upright(f, p, 0.09, [0.4, 2.02], GREEN, lift);
  },
  // Grey wire panels on a low beige wall.
  panels(f, line, lift) {
    band(f, line, [0, 0.5], 0.22, BEIGE, lift, 'concrete');
    meshFence(f, line, { bottom: 0.5, top: 1.65, square: true, lift });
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
};

export function streetFence(
  f: Frame,
  line: Vector2[],
  style: FenceStyle,
  lift: Lift,
): void {
  if (line.length < 2) return;
  DRAW[style](f, line, lift);
}
