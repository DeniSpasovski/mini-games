/**
 * Roads 2.5 step 3: the spaces lanes enclose. Where lanes part and meet again (a slip lane round a corner, a lane
 * leaving a bend and rejoining it, a channelised junction) their pavements close a space between them. On a real road
 * that space is never bare land: where it is narrow it is paved and hatched, where it is wide enough to stand on it is
 * a kerbed island set back from the lanes, its ends rounded. Both come out of the pavements alone here:
 *
 *   gap    = a space wholly enclosed by pavement, under a block's size
 *   island = the gap opened by a disc: every point at least `shy` from the pavements that a disc of radius `nose` can
 *            reach without leaving that set-back space (so no island narrower than 2 x nose, every nose rounded)
 *   fill   = the rest of the gap: paving
 *
 * All on a raster of the pavements (`paveGrid`), with an exact distance transform. An island's kerb is a builder's line -
 * straight runs and round noses - so its outline is not read off the raster as it is: the set-back space is first
 * drawn as a polygon of straight sides (the raster's ripple taken out, `straight`), and the island is that polygon
 * grown by `nose`, read off its exact distance.
 */

/** Pavements rastered on a grid: cell (i, j) has its middle at (minX + (i + 0.5) cell, minZ + (j + 0.5) cell). */
export interface PaveGrid {
  minX: number;
  minZ: number;
  cell: number;
  w: number;
  h: number;
  /** 1 = paved. */
  paved: Uint8Array;
}

/** A space enclosed by pavement (`enclosedGaps`): its cells' box on the grid and its area (m2). */
export interface GapBox {
  i0: number;
  j0: number;
  i1: number;
  j1: number;
  area: number;
}

/** A gap worked out (`channelise`): its paved fill's outlines, its islands' outlines (flat x, z rings) and areas. */
export interface Channel {
  /** The gap's own area (m2), the widest disc that fits in it (its diameter, m) and its middle. */
  area: number;
  width: number;
  cx: number;
  cz: number;
  /** The gap, grown a little under the pavements round it: what is paved where no island stands. */
  fill: number[][];
  /** The gap itself, a hair inside its rim (`seam`): the fill is level with the pavements' edges from here inwards. */
  gap: number[][];
  /** (`bed`: the planted inside of an island big enough for one, a kerb stone's width in from its outline.) */
  islands: { outline: number[]; area: number; bed?: number[] }[];
}

/** Flat convex or simple polygons (x, z) filled into a grid over the box (even-odd, each polygon on its own). */
export function paveGrid(
  polys: ArrayLike<number>[],
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  cell: number,
): PaveGrid {
  const w = Math.max(1, Math.ceil((maxX - minX) / cell));
  const h = Math.max(1, Math.ceil((maxZ - minZ) / cell));
  const paved = new Uint8Array(w * h);
  const xs: number[] = [];
  for (const p of polys) {
    const n = p.length >> 1;
    if (n < 3) continue;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let k = 0; k < n; k++) {
      z0 = Math.min(z0, p[k * 2 + 1]);
      z1 = Math.max(z1, p[k * 2 + 1]);
    }
    const j0 = Math.max(0, Math.floor((z0 - minZ) / cell - 0.5));
    const j1 = Math.min(h - 1, Math.ceil((z1 - minZ) / cell - 0.5));
    for (let j = j0; j <= j1; j++) {
      const z = minZ + (j + 0.5) * cell;
      xs.length = 0;
      for (let a = 0, b = n - 1; a < n; b = a++) {
        const za = p[a * 2 + 1];
        const zb = p[b * 2 + 1];
        if (za > z !== zb > z)
          xs.push(p[a * 2] + ((z - za) / (zb - za)) * (p[b * 2] - p[a * 2]));
      }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - minX) / cell - 0.5));
        const i1 = Math.min(w - 1, Math.floor((xs[k + 1] - minX) / cell - 0.5));
        for (let i = i0; i <= i1; i++) paved[j * w + i] = 1;
      }
    }
  }
  return { minX, minZ, cell, w, h, paved };
}

/**
 * Exact Euclidean distance (in cells) from every cell to the nearest cell where `on` is set (0 on those cells;
 * Felzenszwalb & Huttenlocher's two-pass lower envelope).
 */
export function distanceField(
  on: ArrayLike<number>,
  w: number,
  h: number,
): Float32Array {
  const INF = 1e12;
  const d = new Float64Array(w * h);
  for (let k = 0; k < w * h; k++) d[k] = on[k] ? 0 : INF;
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const out = new Float64Array(n);
  const pass = (len: number, at: (q: number) => number, stride: number) => {
    for (let q = 0; q < len; q++) f[q] = d[at(0) + q * stride];
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s: number;
      for (;;) {
        const p = v[k];
        s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p);
        if (s > z[k] || k === 0) break;
        k--;
      }
      if (s <= z[k]) {
        // (k === 0 and the new parabola lies under the first everywhere to its right)
        v[0] = q;
        z[0] = -INF;
        z[1] = INF;
        k = 0;
        continue;
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      const p = v[k];
      out[q] = (q - p) * (q - p) + f[p];
    }
    for (let q = 0; q < len; q++) d[at(0) + q * stride] = out[q];
  };
  for (let i = 0; i < w; i++) pass(h, () => i, w);
  for (let j = 0; j < h; j++) pass(w, () => j * w, 1);
  const r = new Float32Array(w * h);
  for (let k = 0; k < w * h; k++) r[k] = Math.sqrt(Math.min(d[k], INF));
  return r;
}

/** Labels the cells where `open` is set by 4-connected component (1...), 0 elsewhere; returns [labels, count]. */
function components(
  open: ArrayLike<number>,
  w: number,
  h: number,
): [Int32Array, number] {
  const lab = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let n = 0;
  for (let s = 0; s < w * h; s++) {
    if (!open[s] || lab[s]) continue;
    n++;
    let top = 0;
    stack[top++] = s;
    lab[s] = n;
    while (top) {
      const c = stack[--top];
      const i = c % w;
      const push = (k: number) => {
        if (open[k] && !lab[k]) {
          lab[k] = n;
          stack[top++] = k;
        }
      };
      if (i > 0) push(c - 1);
      if (i < w - 1) push(c + 1);
      if (c >= w) push(c - w);
      if (c < w * (h - 1)) push(c + w);
    }
  }
  return [lab, n];
}

/**
 * The unpaved spaces of a grid that pavement closes in on every side (none reaching the grid's rim), `minArea` to
 * `maxArea` m2: a block of land between streets is no gap.
 */
export function enclosedGaps(
  g: PaveGrid,
  minArea: number,
  maxArea: number,
): GapBox[] {
  const { w, h, paved, cell } = g;
  const open = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) open[k] = paved[k] ? 0 : 1;
  const [lab, n] = components(open, w, h);
  const box: GapBox[] = [];
  for (let k = 0; k <= n; k++)
    box.push({ i0: w, j0: h, i1: -1, j1: -1, area: 0 });
  const rim = new Uint8Array(n + 1);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const l = lab[j * w + i];
      if (!l) continue;
      const b = box[l];
      b.area += cell * cell;
      if (i < b.i0) b.i0 = i;
      if (i > b.i1) b.i1 = i;
      if (j < b.j0) b.j0 = j;
      if (j > b.j1) b.j1 = j;
      if (i === 0 || j === 0 || i === w - 1 || j === h - 1) rim[l] = 1;
    }
  return box.filter(
    (b, l) => l > 0 && !rim[l] && b.area >= minArea && b.area <= maxArea,
  );
}

/** Closed rings where the field (one value per cell middle) crosses zero, inside positive; flat x, z in world metres. */
export function contours(
  f: ArrayLike<number>,
  g: { minX: number; minZ: number; cell: number; w: number; h: number },
): number[][] {
  const { w, h, cell, minX, minZ } = g;
  // each segment runs with the positive side on its left; ends keyed by the grid edge they lie on
  const next = new Map<number, [number, number, number]>();
  const val = (i: number, j: number) =>
    i < 0 || j < 0 || i >= w || j >= h ? -1 : f[j * w + i];
  // (an edge's key: horizontal edges 2 * (j * (w + 1) + i), vertical ones + 1; the grid padded by one cell all round)
  const W = w + 2;
  const hKey = (i: number, j: number) => 2 * ((j + 1) * W + i + 1);
  const vKey = (i: number, j: number) => 2 * ((j + 1) * W + i + 1) + 1;
  const cross = (
    i0: number,
    j0: number,
    i1: number,
    j1: number,
  ): [number, number] => {
    const a = val(i0, j0);
    const b = val(i1, j1);
    const t = a / (a - b);
    return [
      minX + (i0 + 0.5 + (i1 - i0) * t) * cell,
      minZ + (j0 + 0.5 + (j1 - j0) * t) * cell,
    ];
  };
  for (let j = -1; j < h; j++)
    for (let i = -1; i < w; i++) {
      // the square of four cell middles (i, j) (i+1, j) (i+1, j+1) (i, j+1)
      const a = val(i, j) >= 0 ? 1 : 0;
      const b = val(i + 1, j) >= 0 ? 1 : 0;
      const c = val(i + 1, j + 1) >= 0 ? 1 : 0;
      const d = val(i, j + 1) >= 0 ? 1 : 0;
      const code = a | (b << 1) | (c << 2) | (d << 3);
      if (code === 0 || code === 15) continue;
      // its edges: top (a-b), right (b-c), bottom (d-c), left (a-d)
      const T = (): [number, [number, number]] => [
        hKey(i, j),
        cross(i, j, i + 1, j),
      ];
      const R = (): [number, [number, number]] => [
        vKey(i + 1, j),
        cross(i + 1, j, i + 1, j + 1),
      ];
      const B = (): [number, [number, number]] => [
        hKey(i, j + 1),
        cross(i, j + 1, i + 1, j + 1),
      ];
      const L = (): [number, [number, number]] => [
        vKey(i, j),
        cross(i, j, i, j + 1),
      ];
      const seg = (
        from: [number, [number, number]],
        to: [number, [number, number]],
      ) => next.set(from[0], [to[0], to[1][0], to[1][1]]);
      // (segments turn with the inside on one side throughout: from -> to as listed)
      switch (code) {
        case 1:
          seg(L(), T());
          break;
        case 2:
          seg(T(), R());
          break;
        case 3:
          seg(L(), R());
          break;
        case 4:
          seg(R(), B());
          break;
        case 5:
          seg(L(), T());
          seg(R(), B());
          break;
        case 6:
          seg(T(), B());
          break;
        case 7:
          seg(L(), B());
          break;
        case 8:
          seg(B(), L());
          break;
        case 9:
          seg(B(), T());
          break;
        case 10:
          seg(T(), R());
          seg(B(), L());
          break;
        case 11:
          seg(B(), R());
          break;
        case 12:
          seg(R(), L());
          break;
        case 13:
          seg(R(), T());
          break;
        case 14:
          seg(T(), L());
          break;
      }
    }
  const rings: number[][] = [];
  while (next.size) {
    const start = next.keys().next().value as number;
    const ring: number[] = [];
    let k = start;
    for (let guard = 0; guard < 1e6; guard++) {
      const s = next.get(k);
      if (!s) break;
      next.delete(k);
      ring.push(s[1], s[2]);
      k = s[0];
      if (k === start) break;
    }
    if (ring.length >= 6) rings.push(ring);
  }
  return rings;
}

/** A ring's area (m2, unsigned). */
export function ringArea(p: ArrayLike<number>): number {
  let a = 0;
  const n = p.length >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++)
    a += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1];
  return Math.abs(a) / 2;
}

/** A closed ring thinned: points nearer than `eps` to the line through their kept neighbours dropped (Douglas-Peucker). */
export function thinRing(p: number[], eps: number): number[] {
  const n = p.length >> 1;
  if (n < 8) return p;
  const keep = new Uint8Array(n);
  // (split at the two points farthest apart-ish: the first and the one farthest from it)
  let far = 0;
  let fd = -1;
  for (let k = 1; k < n; k++) {
    const d = (p[k * 2] - p[0]) ** 2 + (p[k * 2 + 1] - p[1]) ** 2;
    if (d > fd) [fd, far] = [d, k];
  }
  keep[0] = keep[far] = 1;
  const run = (a: number, b: number) => {
    // points a..b (b may wrap to n = the first point again)
    const stack: [number, number][] = [[a, b]];
    while (stack.length) {
      const [s, e] = stack.pop()!;
      const ax = p[(s % n) * 2];
      const az = p[(s % n) * 2 + 1];
      const ex = p[(e % n) * 2] - ax;
      const ez = p[(e % n) * 2 + 1] - az;
      const l = Math.hypot(ex, ez) || 1;
      let worst = -1;
      let wd = eps;
      for (let k = s + 1; k < e; k++) {
        const d =
          Math.abs(
            (p[(k % n) * 2] - ax) * ez - (p[(k % n) * 2 + 1] - az) * ex,
          ) / l;
        if (d > wd) [wd, worst] = [d, k];
      }
      if (worst < 0) continue;
      keep[worst % n] = 1;
      stack.push([s, worst], [worst, e]);
    }
  };
  run(0, far);
  run(far, n);
  const out: number[] = [];
  for (let k = 0; k < n; k++) if (keep[k]) out.push(p[k * 2], p[k * 2 + 1]);
  return out;
}

export interface ChannelRule {
  /** An island's kerb stands this far back from the pavements round it (m). */
  shy: number;
  /** The radius of an island's nose (m): no island under twice this wide. */
  nose: number;
  /** No island under this area (m2): a spot of kerb that small is paved over. */
  minIsland: number;
  /** A crack this wide between two pavements closes a gap as if they touched (m). */
  crack: number;
  /** The fill reaches this far under the pavements round the gap (m). */
  under: number;
  /** The fill's level part starts this far inside the gap's rim (m): from there out it dips under the pavements. */
  seam: number;
  /** A kerb line is straight where the set-back space's rim strays less than this from a straight line (m). */
  straight: number;
  /** An island's kerb stone is this wide (m); with at least `plantMin` m2 inside it the inside is a planted bed. */
  kerb: number;
  plantMin: number;
}

export const CHANNEL_RULE: ChannelRule = {
  shy: 0.5,
  nose: 0.75,
  minIsland: 4,
  crack: 0.5,
  under: 0.3,
  seam: 0.05,
  straight: 0.15,
  kerb: 0.2,
  plantMin: 12,
};

/** A ring with points added so none of its sides is longer than `max` (m). */
export function denseRing(p: number[], max: number): number[] {
  const out: number[] = [];
  const n = p.length >> 1;
  for (let k = 0; k < n; k++) {
    const ax = p[k * 2];
    const az = p[k * 2 + 1];
    const bx = p[((k + 1) % n) * 2];
    const bz = p[((k + 1) % n) * 2 + 1];
    const m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / max));
    for (let q = 0; q < m; q++)
      out.push(ax + ((bx - ax) * q) / m, az + ((bz - az) * q) / m);
  }
  return out;
}

/** Distance from (x, z) to the rings' lines (m), negative inside them (even-odd over all the rings). */
export function ringsDistance(rings: number[][], x: number, z: number): number {
  let best = Infinity;
  let inside = false;
  for (const p of rings) {
    const n = p.length >> 1;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = p[j * 2];
      const az = p[j * 2 + 1];
      const bx = p[i * 2];
      const bz = p[i * 2 + 1];
      const ex = bx - ax;
      const ez = bz - az;
      const f = Math.min(
        1,
        Math.max(
          0,
          ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1e-9),
        ),
      );
      const d = (ax + ex * f - x) ** 2 + (az + ez * f - z) ** 2;
      if (d < best) best = d;
      if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * ex)
        inside = !inside;
    }
  }
  return inside ? -Math.sqrt(best) : Math.sqrt(best);
}

/**
 * The enclosed gaps of a fine pavement grid, each worked out into its paved fill and its islands (see the file's
 * head). Gaps under `minArea` or over `maxArea` m2 are left alone.
 */
export function channelise(
  g: PaveGrid,
  minArea: number,
  maxArea: number,
  rule: ChannelRule = CHANNEL_RULE,
): Channel[] {
  const { w, h, cell, paved } = g;
  const N = w * h;
  // pavements closed over hairline cracks (two meshes butting, a way's end short of its junction by a sample)
  const dPave = distanceField(paved, w, h);
  const r = rule.crack / cell;
  const far = new Uint8Array(N);
  for (let k = 0; k < N; k++) far[k] = dPave[k] > r ? 1 : 0;
  const dFar = distanceField(far, w, h);
  const closed: PaveGrid = { ...g, paved: new Uint8Array(N) };
  for (let k = 0; k < N; k++) closed.paved[k] = dFar[k] > r ? 1 : 0;
  // (the closing eats a gap's rim cells too: a gap is every unpaved cell within `crack` of an enclosed one)
  const open = new Uint8Array(N);
  for (let k = 0; k < N; k++) open[k] = closed.paved[k] ? 0 : 1;
  const [lab, n] = components(open, w, h);
  const rim = new Uint8Array(n + 1);
  const size = new Float64Array(n + 1);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const l = lab[j * w + i];
      if (!l) continue;
      size[l] += cell * cell;
      if (i === 0 || j === 0 || i === w - 1 || j === h - 1) rim[l] = 1;
    }
  const out: Channel[] = [];
  for (let l = 1; l <= n; l++) {
    if (rim[l]) continue;
    const seed = new Uint8Array(N);
    for (let k = 0; k < N; k++) seed[k] = lab[k] === l ? 1 : 0;
    const dSeed = distanceField(seed, w, h);
    const gap = new Uint8Array(N);
    const notGap = new Uint8Array(N);
    let area = 0;
    let sx = 0;
    let sz = 0;
    for (let k = 0; k < N; k++) {
      gap[k] = !paved[k] && dSeed[k] <= r + 1 ? 1 : 0;
      notGap[k] = gap[k] ? 0 : 1;
      if (gap[k]) {
        area += cell * cell;
        sx += k % w;
        sz += (k / w) | 0;
      }
    }
    if (area < minArea || area > maxArea) continue;
    const cells = area / (cell * cell);
    const cx = g.minX + (sx / cells + 0.5) * cell;
    const cz = g.minZ + (sz / cells + 0.5) * cell;
    // how deep each gap cell lies in the gap (m; a cell's middle is half a cell inside its own rim)
    const depth = distanceField(notGap, w, h);
    let width = 0;
    let anyCore = false;
    for (let k = 0; k < N; k++) {
      if (!gap[k]) continue;
      const dm = (depth[k] - 0.5) * cell;
      width = Math.max(width, dm * 2);
      if (dm >= rule.shy + rule.nose) anyCore = true;
    }
    const islands: Channel['islands'] = [];
    if (anyCore) {
      // the set-back space a nose's middle may stand in, as polygons of straight sides ...
      const fc = new Float32Array(N);
      for (let k = 0; k < N; k++)
        fc[k] = (depth[k] - 0.5) * cell - (rule.shy + rule.nose);
      const cores = contours(fc, g)
        .map((q) => thinRing(q, rule.straight))
        .filter((q) => q.length >= 6);
      // ... and the island: that grown by the nose, off the polygons' exact distance (the cells near them only)
      let i0 = w;
      let j0 = h;
      let i1 = -1;
      let j1 = -1;
      const pad = Math.ceil(rule.nose / cell) + 2;
      for (const q of cores)
        for (let k = 0; k < q.length; k += 2) {
          const i = Math.floor((q[k] - g.minX) / cell);
          const j = Math.floor((q[k + 1] - g.minZ) / cell);
          i0 = Math.min(i0, i - pad);
          i1 = Math.max(i1, i + pad);
          j0 = Math.min(j0, j - pad);
          j1 = Math.max(j1, j + pad);
        }
      const f = new Float32Array(N).fill(-1);
      for (let j = Math.max(0, j0); j <= Math.min(h - 1, j1); j++)
        for (let i = Math.max(0, i0); i <= Math.min(w - 1, i1); i++)
          f[j * w + i] =
            rule.nose -
            ringsDistance(
              cores,
              g.minX + (i + 0.5) * cell,
              g.minZ + (j + 0.5) * cell,
            );
      for (const ring of contours(f, g)) {
        const a = ringArea(ring);
        if (a < rule.minIsland) continue;
        islands.push({ outline: thinRing(ring, 0.01), area: a });
      }
      // (the beds: the same outline a kerb stone further in, each in the island it lies on)
      const fb = new Float32Array(N);
      for (let k = 0; k < N; k++) fb[k] = f[k] < 0 ? -1 : f[k] - rule.kerb;
      for (const ring of contours(fb, g)) {
        if (ringArea(ring) < rule.plantMin) continue;
        const il = islands.find(
          (o) => ringsDistance([o.outline], ring[0], ring[1]) < 0,
        );
        if (il && !il.bed) il.bed = thinRing(ring, 0.01);
      }
    }
    // the fill: the gap and a little under the pavements round it (its rim's points close together: the land in the
    // gap is levelled from the road surface at them)
    const dGap = distanceField(gap, w, h);
    const ff = new Float32Array(N);
    for (let k = 0; k < N; k++) ff[k] = rule.under - (dGap[k] - 0.5) * cell;
    const fill = contours(ff, g)
      .filter((q) => ringArea(q) > 0.5)
      .map((q) => denseRing(thinRing(q, cell * 0.15), 1));
    const fg = new Float32Array(N);
    for (let k = 0; k < N; k++) fg[k] = (depth[k] - 0.5) * cell - rule.seam;
    const inner = contours(fg, g)
      .filter((q) => ringArea(q) > 0.5)
      .map((q) => denseRing(thinRing(q, cell * 0.15), 1));
    out.push({ area, width, cx, cz, fill, gap: inner, islands });
  }
  return out;
}
