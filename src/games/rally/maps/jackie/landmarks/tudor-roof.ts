import type { P2 } from './kew-draw';

/**
 * The geometry of a roof made of ridges that run into each other: in the house's plan (u to the right, v to the
 * street) each ridge is a few planes, its roof the lowest of them; the house's roof is the highest ridge everywhere.
 */

/** The height a u + b v + c, or the half-plane where it is positive. */
export type Lin = [number, number, number];

export interface Ridge {
  planes: Lin[];
  /** Where it stands (all of the half-planes); nothing = the whole house. */
  within: Lin[];
}

/** A rectangle of the plan: u0, v0, u1, v1. */
export type Rect = [number, number, number, number];

export const at = (p: Lin, u: number, v: number): number =>
  p[0] * u + p[1] * v + p[2];

const minus = (p: Lin, q: Lin): Lin => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];

export const corners = ([u0, v0, u1, v1]: Rect): P2[] => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
];

export const grow = ([u0, v0, u1, v1]: Rect, by: number): Rect => [
  u0 - by,
  v0 - by,
  u1 + by,
  v1 + by,
];

/** The part of a convex polygon where `h` is positive. */
function clip(pts: P2[], h: Lin): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const da = at(h, a[0], a[1]);
    const db = at(h, b[0], b[1]);
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function area(pts: P2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

/** The polygons without their part where every one of `hs` is positive. */
const without = (polys: P2[][], hs: Lin[]): P2[][] =>
  polys.flatMap((poly) => {
    const out: P2[][] = [];
    let rest = poly;
    for (const h of hs) {
      out.push(clip(rest, [-h[0], -h[1], -h[2]]));
      rest = clip(rest, h);
    }
    return out.filter((q) => q.length > 2 && area(q) > 1e-3);
  });

/** What is seen of each roof plane over the rectangle. */
export function roofFaces(
  ridges: Ridge[],
  rect: Rect,
): { plane: Lin; pts: P2[] }[] {
  const out: { plane: Lin; pts: P2[] }[] = [];
  ridges.forEach((r, i) => {
    for (const p of r.planes) {
      let own = corners(rect);
      for (const h of r.within) own = clip(own, h);
      for (const q of r.planes) if (q !== p) own = clip(own, minus(q, p));
      let polys = [own];
      ridges.forEach((other, j) => {
        if (j === i) return;
        // Where both are equally high the first one is drawn.
        const over = other.planes.map((q): Lin => {
          const d = minus(q, p);
          return [d[0], d[1], d[2] + (j < i ? 1e-4 : -1e-4)];
        });
        polys = without(polys, [...other.within, ...over]);
      });
      for (const pts of polys)
        if (pts.length > 2 && area(pts) > 1e-3) out.push({ plane: p, pts });
    }
  });
  return out;
}

export function roofHeight(ridges: Ridge[], u: number, v: number): number {
  let best = -Infinity;
  for (const r of ridges)
    if (r.within.every((h) => at(h, u, v) >= -1e-6))
      best = Math.max(best, Math.min(...r.planes.map((p) => at(p, u, v))));
  return best;
}

/** The roof line over the plan line from `a` to `b`: (distance along it, height), corners only. */
export function roofLine(ridges: Ridge[], a: P2, b: P2): P2[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const du = (b[0] - a[0]) / len;
  const dv = (b[1] - a[1]) / len;
  // Every plane and limit as slope and offset along the line: the roof can only bend where two of them cross.
  const along = (p: Lin): P2 => [
    p[0] * du + p[1] * dv,
    p[0] * a[0] + p[1] * a[1] + p[2],
  ];
  const planes = ridges.flatMap((r) => r.planes.map(along));
  const cuts = [0, len];
  const add = (s: number) => {
    if (s > 1e-3 && s < len - 1e-3) cuts.push(s);
  };
  planes.forEach(([k, c], i) => {
    for (const [k2, c2] of planes.slice(i + 1))
      if (Math.abs(k - k2) > 1e-6) add((c2 - c) / (k - k2));
  });
  for (const [k, c] of ridges.flatMap((r) => r.within.map(along)))
    // (a ridge can end in a step there: a point on each side)
    if (Math.abs(k) > 1e-6) for (const d of [-2e-3, 2e-3]) add(-c / k + d);
  const pts = cuts
    .sort((x, y) => x - y)
    .filter((s, i, all) => !i || s - all[i - 1] > 1e-3)
    .map((s): P2 => [s, roofHeight(ridges, a[0] + du * s, a[1] + dv * s)]);
  return pts.filter((p, i) => {
    if (!i || i === pts.length - 1) return true;
    const [q, r] = [pts[i - 1], pts[i + 1]];
    const line = q[1] + ((r[1] - q[1]) * (p[0] - q[0])) / (r[0] - q[0]);
    return Math.abs(line - p[1]) > 1e-3;
  });
}

/** Height of a line of corners (`roofLine`) at `s`. */
export function lineAt(line: P2[], s: number): number {
  const i = Math.max(
    1,
    line.findIndex((p) => p[0] >= s),
  );
  const [a, b] = [line[i - 1], line[i]];
  return a[1] + ((b[1] - a[1]) * (s - a[0])) / (b[0] - a[0]);
}
