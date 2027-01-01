import {
  halfOf,
  onFace,
  onWall,
  type Side,
  type Site,
} from '../../ajvatovci/farms/build';
import type { Local } from '../../ajvatovci/hilltop/build/shapes';
import type { House } from './layout';

/** Concrete stairs up the front wall to a door on the first floor, with a landing and an iron railing. */
export function outsideStairs(
  l: Local,
  { b, front, stairs }: Pick<House, 'b' | 'front' | 'stairs'>,
  site: Site,
  s: Side = { axis: 'z', sign: front },
): void {
  const end = stairs! * halfOf(b, s);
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
  const [fx, , fz] = onFace(b, s, u(land + n * run), 0, wide / 2);
  const foot = Math.min(0, site.ground(fx, fz)) - 0.4;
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
