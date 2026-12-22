/** A plaza island from a survey record (`PlazaDef.islands`): its kind and its outline, x / z pairs. */
export interface SurveyIsland {
  kind: string;
  pts: number[];
}

/** How far a stated point may lie from the island it names (m): a re-run survey moves the outlines by less. */
const ISLAND_REACH = 3;

/** Area centroid of an outline (x / z pairs; the vertex mean for a degenerate one). */
export function islandCentroid(pts: number[]): [number, number] {
  const n = pts.length / 2;
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const c = pts[2 * i] * pts[2 * j + 1] - pts[2 * j] * pts[2 * i + 1];
    a += c;
    cx += (pts[2 * i] + pts[2 * j]) * c;
    cz += (pts[2 * i + 1] + pts[2 * j + 1]) * c;
  }
  if (Math.abs(a) < 1e-9) {
    let x = 0;
    let z = 0;
    for (let i = 0; i < n; i++) {
      x += pts[2 * i];
      z += pts[2 * i + 1];
    }
    return [x / n, z / n];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

/**
 * The survey's islands with the one of `kind` whose centroid lies nearest `at` replaced by `make(it)`. A survey re-run
 * shifts its vertices and reorders its points, so the island is named by where it is, not by its first vertex; none of
 * that kind within ISLAND_REACH m throws (the swap would otherwise silently stop happening).
 */
export function replaceIsland<T extends SurveyIsland>(
  islands: T[],
  kind: string,
  at: [number, number],
  make: (il: T) => SurveyIsland,
): SurveyIsland[] {
  let best = -1;
  let bestD = ISLAND_REACH;
  islands.forEach((il, k) => {
    if (il.kind !== kind) return;
    const [x, z] = islandCentroid(il.pts);
    const d = Math.hypot(x - at[0], z - at[1]);
    if (d <= bestD) {
      best = k;
      bestD = d;
    }
  });
  if (best < 0)
    throw new Error(
      `no ${kind} island within ${ISLAND_REACH} m of ${at[0]}, ${at[1]}`,
    );
  return islands.map((il, k) => (k === best ? make(il) : il));
}

/**
 * A pocket in a survey outline (a kerbed median the survey left bare): the outline's corners from `from` to `to`, both
 * in its order, and the outline without it, closed straight across its mouth.
 */
export function outlinePocket(
  area: number[],
  from: [number, number],
  to: [number, number],
): { pocket: number[]; area: number[] } {
  const at = (p: [number, number]) => {
    for (let i = 0; i < area.length; i += 2)
      if (area[i] === p[0] && area[i + 1] === p[1]) return i;
    throw new Error(`no corner ${p.join(', ')} in the outline`);
  };
  const [a, b] = [at(from), at(to)];
  return {
    pocket: area.slice(a, b + 2),
    area: [...area.slice(0, a + 2), ...area.slice(b)],
  };
}
