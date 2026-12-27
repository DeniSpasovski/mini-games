import { Rng } from '../../../../../shared/rng';
import type { Local, V2, V3 } from './common';

const DARK = '#37322e';
const UP: V3 = [0, 1, 0];

/**
 * Long branching cracks in old asphalt: hairlines that wander for 5-17 m, opening up here and there and thinning out, with
 * side branches.
 * They start anywhere in the box (local x0, x1, z0, z1) and end where `inside` ends; `top` = the asphalt's height.
 */
export function longCracks(
  l: Local,
  [x0, x1, z0, z1]: readonly [number, number, number, number],
  inside: (x: number, z: number) => boolean,
  top: (x: number, z: number) => number,
  count: number,
  seed: number,
): void {
  const rng = new Rng(seed);
  const rnd = (): number => rng.next();
  const STEP = 0.28;
  const walk = (
    start: V2,
    angle: number,
    length: number,
    width: number,
    depth: number,
  ): void => {
    let p = start;
    let a = angle;
    /** The two sides of the crack at the last point. */
    let edge: [V2, V2] | undefined;
    const n = Math.round(length / STEP);
    const phase = rnd() * 6;
    for (let i = 0; i <= n; i++) {
      if (!inside(...p)) return;
      // (jagged, but keeping its direction)
      const turn = (rnd() - 0.5) * 1.5;
      const dir = a + turn;
      // (an open gap now and then, a hairline between them)
      const gap = Math.max(0, Math.sin(i * 0.33 + phase)) ** 3;
      const w =
        (width / 2) *
        (1 - (0.7 * i) / n) *
        (0.55 + 0.4 * rnd() + (depth ? 0 : 1.3 * gap));
      const side: [V2, V2] = [
        [p[0] - Math.sin(dir) * w, p[1] + Math.cos(dir) * w],
        [p[0] + Math.sin(dir) * w, p[1] - Math.cos(dir) * w],
      ];
      if (edge)
        l.fan(
          'marking',
          [edge[0], side[0], side[1], edge[1]].map(([x, z]): V3 => [
            x,
            top(x, z),
            z,
          ]),
          DARK,
          UP,
          (q) => [q[0], q[2]],
        );
      edge = side;
      if (depth < 2 && i > 1 && rnd() < (depth ? 0.07 : 0.15))
        walk(
          p,
          a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.7),
          (length - i * STEP) * (0.2 + rnd() * 0.4),
          width * 0.6,
          depth + 1,
        );
      a += (rnd() - 0.5) * 0.24;
      p = [p[0] + Math.cos(dir) * STEP, p[1] + Math.sin(dir) * STEP];
    }
  };
  for (let k = 0; k < count; k++) {
    const start: V2 = [x0 + (x1 - x0) * rnd(), z0 + (z1 - z0) * rnd()];
    const angle = rnd() * Math.PI * 2;
    const length = 5 + rnd() * 12;
    const width = 0.026 + rnd() * 0.026;
    walk(start, angle, length, width, 0);
    // (most run on the other way too: no crack starts at full width out of nothing)
    if (rnd() < 0.8) walk(start, angle + Math.PI, length * 0.7, width, 0);
  }
}
