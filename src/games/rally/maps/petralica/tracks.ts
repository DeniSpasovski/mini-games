/**
 * Roads OSM maps with no surface tag (so they baked as asphalt) that are field and hill tracks on the ground, checked
 * on aerial photos. The map's paths turn to dirt there, and the road network draws only what is left paved.
 */
import type { EdgeData, NetworkData } from '../../world/v2/types';
import type { PathDef } from '../shared/types';
import data from './data.json';

/**
 * Way id, first and last point of its baked path, and for a road that is partly asphalt the paved stretch
 * (from, to: m along the path).
 */
type Track = [
  way: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  from?: number,
  to?: number,
];

const TRACKS: Track[] = [
  [35194309, -2095.7, 3938, -2160.5, 2767.2],
  [144216552, -2109.9, 3645.5, -2730.2, 3362.4],
  [144216555, -2107.5, 3536.4, -2138.2, 3453],
  [144216560, -2799.5, 3721.4, -2577.9, 3771],
  [144216560, -2577.9, 3771, -2318.3, 3944.7],
  [173765833, -1848.6, 2503.3, -1881.2, 2553.5],
  [461413668, -2101.2, 3032.7, -2078.6, 2834.6],
  [461413669, -2064.2, 3262.6, -1956.3, 2799],
  [515857040, -1198.7, 4999.7, -1282.5, 4400.9],
  [713520276, -760.6, -605.4, -1041.9, 100.8],
  [713520277, -648.9, -704.3, -636.1, -423.8],
  [713520278, -94.3, -342.8, -756.3, -866.6],
  [713520279, -68.8, -706.7, -352.3, -1190.2],
  [713520280, -125.2, -762.4, -85.8, -628.2],
  [713715841, -931, 1665.7, -907, 1578.2],
  [713715842, -931, 1665.7, -902.8, 1690.9],
  [713715843, -593.3, 923.3, -589.3, 900.8],
  [713715844, -593.3, 923.3, -641, 1064.7],
  [713715845, -641, 1064.7, -907, 1578.2],
  [713715847, -883.8, 1525.3, -966.3, 1510.8],
  [713715848, -589.3, 900.8, -845.1, 940.2],
  [713715849, 121.4, 1227.3, -593.3, 923.3],
  [713715850, 203.3, 718.8, 377.9, 498.4],
  [713747900, 72, 1481.8, -31.6, 1272.2],
  [713747901, 12.1, 1717.5, 91.8, 1787],
  [713747902, -594.6, 2662, -665, 2596.7],
  [713747903, -688, 2798.4, -721.4, 2732],
  [713747904, -674, 2235.7, -872.3, 2034.3],
  [713747906, -650.4, 1656.7, -848.8, 2713.1],
  [713747907, -641, 1064.7, -650.4, 1656.7],
  [713747908, -109.4, -509.1, -589.3, 900.8],
  [713802613, -2133.9, 2951.5, -2230.5, 2964.3],
  [713802614, -2147.6, 2904.2, -2245.1, 2912.4],
  [713802615, -2170.9, 2824, -2233.7, 2827.9],
  [713802616, -2160.5, 2767.2, -2314.6, 2806.7],
  [713954262, -2203.6, -268.4, -2155.3, 81.5],
  [713954263, -2237.7, 512.5, -2081.6, -115.9],
  [713972791, -763.8, 2866.2, -1031.3, 2325.2],
  [713998525, 191.3, 3760.3, 42.4, 3437.8],
  [714007476, 1437.7, 2258.1, 2798.4, 1493.4, 600, 2030],
  [714007476, 2799.9, 2542, 2710.1, 2555.8],
  [714007477, 1313.3, 2755.6, 1008.3, 2187.4],
  [714007478, 1351.2, 2725.4, 1275.6, 2809.4],
  [714007479, 822.7, 3689.9, 895.3, 3268.4, 0, 380],
  [714007479, 906.5, 3237.8, 1022.3, 3049.9],
  [714007480, 1023.7, 3007.8, 1437.7, 2258.1],
  [714022714, 2116.9, 1816, 1858.7, 1070.2],
  [714022715, 1970.4, 1786.8, 2043.2, 1860.6],
  [714581565, -1283.9, 4388.4, -1313.1, 3888.9],
  [714061132, 1437.7, 2258.1, 1641.8, 155.6],
  [716753467, -2011.4, 4983.7, -1987.8, 5046.1],
  [716753468, -2199.4, 4971.2, -2154.4, 5086.9],
  [716753469, -2327.3, 5006.6, -2297.1, 5065],
  [716753470, -2510, 5039.5, -2510.6, 5108.8],
  [716771559, 61.6, 4472.3, -25.5, 4833],
  [1348476999, -1174.3, 3293.1, -1128.6, 2871.2],
  [1348477001, -2077, 2659.8, -2177.2, 2605.7],
  [1348569880, -2676.8, 2841.9, -2545.9, 2712.7],
  [1348569880, -2527.7, 2887.2, -2667.5, 2865.6],
];

/** Where the stage's asphalt ends and its gravel begins (m along): above Petralica, around half way. */
export const GRAVEL = 4800;

/**
 * A track keeps its asphalt this close to the stage road (m), an apron into the junction: the ground beside the stage
 * stays as it was driven.
 */
const STAGE_APRON = 45;
/** ... and this close where it meets another road behind the start, off the stage. */
const SHORT_APRON = new Map([[714581565, 11]]);
/** A paved stretch shorter than this (m) is not worth a network road of its own. */
const MIN_PAVED = 8;
/** A dirt gap shorter than this (m) between two paved stretches stays paved (a lane leaving the apron and back). */
const MIN_DIRT = 20;
/** The baked paths start at the stage road's verge, up to this far (m) from its middle, where the network's roads join it. */
const STAGE_TRIM = 14;

/** The stage road's segments: from (ax, az), (dx, dz) long, `along` metres from the road's start. */
const LEGS = (() => {
  const route = data.route as [number, number][];
  let along = 0;
  return route.slice(1).map(([bx, bz], i) => {
    const [ax, az] = route[i];
    const [dx, dz] = [bx - ax, bz - az];
    const len = Math.hypot(dx, dz);
    const leg = { ax, az, dx, dz, len, along };
    along += len;
    return leg;
  });
})();

/** The nearest point of the stage road to (x, z): how far off (m) and how far along it (m). */
function nearStage(x: number, z: number): { off: number; along: number } {
  const best = { off: Infinity, along: 0 };
  for (const { ax, az, dx, dz, len, along } of LEGS) {
    // (starts further off than the best and its own length together: no point of it is nearer)
    const out = best.off + len + 0.01;
    if (Math.abs(ax - x) > out || Math.abs(az - z) > out) continue;
    const t = ((x - ax) * dx + (z - az) * dz) / (len * len || 1);
    const k = Math.min(1, Math.max(0, t));
    const off = Math.hypot(ax + dx * k - x, az + dz * k - z);
    if (off >= best.off) continue;
    best.off = off;
    best.along = along + len * k;
  }
  return best;
}

function trackOf(p: PathDef): Track | undefined {
  if (p.surface !== 'tarmac') return undefined;
  const n = p.pts.length;
  const near = (x: number, z: number, i: number) =>
    Math.abs(p.pts[i] - x) < 1 && Math.abs(p.pts[i + 1] - z) < 1;
  return TRACKS.find(
    ([, x0, z0, x1, z1]) => near(x0, z0, 0) && near(x1, z1, n - 2),
  );
}

/** A polyline looked at every `step` m: [x, z, m along, vertex index or -1]. */
function samples(
  pts: number[],
  step: number,
): [number, number, number, number][] {
  const out: [number, number, number, number][] = [[pts[0], pts[1], 0, 0]];
  let s = 0;
  for (let i = 2; i < pts.length; i += 2) {
    const [ax, az, bx, bz] = pts.slice(i - 2, i + 2);
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= n; k++)
      out.push([
        ax + ((bx - ax) * k) / n,
        az + ((bz - az) * k) / n,
        s + (len * k) / n,
        k === n ? i / 2 : -1,
      ]);
    s += len;
  }
  return out;
}

/** A piece of a track that stays asphalt, and its way. */
type Paved = [way: number, piece: PathDef];

/** The baked `paths` with the tracks as the dirt they are, past their aprons and paved stretches (`paved`). */
export function trackPaths(paths: PathDef[]): {
  paths: PathDef[];
  paved: Paved[];
} {
  const asphalt: Paved[] = [];
  const out = paths.flatMap((p) => {
    const track = trackOf(p);
    if (!track) return [p];
    const [, , , , , from = 1, to = 0] = track;
    const inStretch = (s: number) => s >= from && s <= to;
    const all = samples(p.pts, 2);
    const near = all.map(([x, z]) => nearStage(x, z));
    const paved = all.map(
      ([, , s], i) =>
        inStretch(s) ||
        near[i].off < (SHORT_APRON.get(track[0]) ?? STAGE_APRON),
    );
    let gap = paved[0] ? 0 : -1;
    for (let i = 1; i < paved.length; i++) {
      if (!paved[i]) continue;
      if (gap >= 0 && all[i][2] - all[gap][2] < MIN_DIRT)
        paved.fill(true, gap, i);
      gap = i;
    }
    // Cut where it changes; the two pieces share that point.
    const pieces: PathDef[] = [];
    let pts = [p.pts[0], p.pts[1]];
    let first = 0;
    const end = (last: number) => {
      if (pts.length < 4) return;
      if (!paved[first]) {
        pieces.push({ ...p, pts, surface: 'dirt', width: 3 });
        return;
      }
      // An apron off the gravel part of the stage looks like it (the ground stays the asphalt's, as it was driven);
      // one look for the whole piece: splitting it would reshape the ground.
      const run = near.slice(first, last + 1);
      const meets = run.reduce((a, b) => (b.off < a.off ? b : a));
      const gravel =
        meets.along >= GRAVEL &&
        !all.slice(first, last + 1).some(([, , s]) => inStretch(s));
      const piece: PathDef = gravel
        ? { ...p, pts, tile: 'road' }
        : { ...p, pts };
      if (!gravel) asphalt.push([track[0], piece]);
      pieces.push(piece);
    };
    for (let i = 1; i < all.length; i++) {
      const [x, z, , vertex] = all[i];
      if (paved[i] !== paved[first]) {
        pts.push(x, z);
        end(i - 1);
        pts = [x, z];
        first = i;
      } else if (vertex >= 0) pts.push(x, z);
    }
    end(all.length - 1);
    return pieces;
  });
  return { paths: out, paved: asphalt };
}

/** `e` from `a` to `b` m along it, with its tag runs; `node` adds the node at a cut end. */
function cut(
  e: EdgeData,
  id: string,
  a: number,
  b: number,
  node: (x: number, z: number) => number,
): EdgeData {
  const all = samples(e.pts, 1e9);
  const length = all[all.length - 1][2];
  const at = (s: number): [number, number] => {
    let k = 1;
    while (k < all.length - 1 && all[k][2] < s) k++;
    const [ax, az, as] = all[k - 1];
    const [bx, bz, bs] = all[k];
    const t = (s - as) / (bs - as || 1);
    return [ax + (bx - ax) * t, az + (bz - az) * t];
  };
  const inside = all.filter(([, , s]) => s > a + 0.05 && s < b - 0.05);
  // The segment `a` lies on: the edge's tag runs shift by it.
  const first = all.filter(([, , s]) => s <= a + 0.05).length - 1;
  const [ax, az] = at(a);
  const [bx, bz] = at(b);
  const pts = [ax, az, ...inside.flatMap(([x, z]) => [x, z]), bx, bz];
  const tags: [number, number][] = [];
  for (const [seg, set] of e.tags) {
    if (seg > first + inside.length) break;
    const from = Math.max(0, seg - first);
    if (tags.length && tags[tags.length - 1][0] === from) tags.pop();
    tags.push([from, set]);
  }
  return {
    ...e,
    id,
    pts,
    tags,
    nodes: [
      a > 0.5 ? node(ax, az) : e.nodes[0],
      b < length - 0.5 ? node(bx, bz) : e.nodes[1],
    ],
  };
}

/** The network without the dirt: each track's edges cut to the `paved` pieces of the tracks (`trackPaths`). */
export function pavedNetwork(net: NetworkData, paved: Paved[]): NetworkData {
  const ways = new Set(TRACKS.map(([way]) => String(way)));
  // The paved pieces on a 2 m grid: covered = a piece of its way runs through the cell or one beside it.
  const cells = new Set<string>();
  for (const [way, p] of paved)
    for (const [x, z] of samples(p.pts, 1))
      cells.add(`${way},${Math.round(x / 2)},${Math.round(z / 2)}`);
  const covered = (way: string, x: number, z: number) => {
    const i = Math.round(x / 2);
    const j = Math.round(z / 2);
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        if (cells.has(`${way},${i + di},${j + dj}`)) return true;
    return false;
  };
  const nodes = [...net.nodes];
  let next = -1;
  const node = (x: number, z: number) => {
    nodes.push([next, x, z, 0, -1]);
    return next--;
  };
  const edges = net.edges.flatMap((e) => {
    const way = e.id.split('.')[0];
    if (!ways.has(way)) return [e];
    const runs: [number, number][] = [];
    let open: [number, number] | undefined;
    const all = samples(e.pts, 2);
    for (const [x, z, s] of all) {
      if (!covered(way, x, z)) open = undefined;
      else if (open) open[1] = s;
      else runs.push((open = [s, s]));
    }
    // (a road on the stage runs on to its node there: cut at the verge it had no mouth, bare dirt or a broken edge between)
    const onStage = (id: number) =>
      (nodes.find((n) => n[0] === id)?.[4] ?? -1) >= 0;
    const length = all[all.length - 1][2];
    /** `e` stays within the stage's verge from `from` to `to` m along it. */
    const trimmed = (from: number, to: number) =>
      all.every(
        ([x, z, s]) => s < from || s > to || nearStage(x, z).off < STAGE_TRIM,
      );
    const [first, last] = [runs[0], runs[runs.length - 1]];
    if (first && onStage(e.nodes[0]) && trimmed(0, first[0])) first[0] = 0;
    if (last && onStage(e.nodes[1]) && trimmed(last[1], length))
      last[1] = length;
    return runs
      .filter(([a, b]) => b - a >= MIN_PAVED)
      .map(([a, b], k) => cut(e, k ? `${e.id}~${k}` : e.id, a, b, node));
  });
  return { ...net, nodes, edges };
}
