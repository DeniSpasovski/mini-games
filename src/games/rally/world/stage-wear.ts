/**
 * Wear of a country road (the maps with `RoadDef.paving` whose set is not a city's): repair patches, filled potholes,
 * broken spots and unsealed cracks, laid from the set's atlas (`engine/paving/mk/wear.webp`) on the stage road's ribbon
 * and on the network's side roads (`v2/mesh-wear.ts`). Seen only: no physics. Seeded, so a map always gets the same
 * ones. No mesh builder imports: road-mesh.ts and mesh-wear.ts both use it.
 */
import { BufferAttribute, BufferGeometry } from 'three';
import type { Rng } from '../../../shared/rng';
import { keptRoad } from '../engine/paving';
import type { RoadMarking } from '../maps/shared/types';

/** The atlas cells (4 x 3), in the bakes' order. A city's atlas has manholes and hatches in 2 and 3. */
export const WEAR_CELL = {
  patch: [0, 1],
  manhole: [2],
  hatch: [3],
  alligator: [2, 3],
  pothole: [4, 5],
  spall: [6],
  // crack sealing (a city) or open cracks (the country): along the road, across it, snaking over a lane
  seal: [7, 8],
  cross: [9, 11],
  wander: [10],
} as const;
export const WEAR_ROWS = 3;
export type WearKind = keyof typeof WEAR_CELL;

export interface Wear {
  kind: WearKind;
  /** Size across the road and along it (m). */
  size: (rng: Rng) => [number, number];
  /** Mean metres of road between two. */
  every: number;
  /** A crack, which a climb has more of higher up. */
  crack?: boolean;
}

const box =
  (across: [number, number], along: [number, number]) =>
  (rng: Rng): [number, number] => [rng.range(...across), rng.range(...along)];

export const COUNTRY_WEAR: readonly Wear[] = [
  { kind: 'patch', size: box([0.6, 1.5], [1.2, 4.5]), every: 48 },
  {
    kind: 'alligator',
    size: box([0.7, 1.3], [1.6, 4.5]),
    every: 30,
    crack: true,
  },
  { kind: 'seal', size: box([0.5, 1], [5, 12]), every: 11, crack: true },
  { kind: 'cross', size: box([2, 4.5], [0.5, 1.1]), every: 15, crack: true },
  { kind: 'wander', size: box([1.2, 2.2], [3.5, 8]), every: 34, crack: true },
  { kind: 'spall', size: box([0.5, 1], [1.2, 3]), every: 130 },
  { kind: 'pothole', size: box([0.35, 0.8], [0.4, 0.9]), every: 110 },
];

/** A kept road's (`keptRoad`, a German state road on a race course): sealed cracks, and now and then a fill. */
const KEPT_WEAR: readonly Wear[] = [
  { kind: 'patch', size: box([0.6, 1.3], [1.5, 4]), every: 55 },
  { kind: 'seal', size: box([0.6, 1], [5, 11]), every: 16, crack: true },
  { kind: 'cross', size: box([2, 4], [0.5, 1]), every: 24, crack: true },
  { kind: 'wander', size: box([1.2, 2.2], [3.5, 8]), every: 50, crack: true },
];

/** The wear a map's country roads get. */
export function wearMix(): readonly Wear[] {
  return keptRoad() ? KEPT_WEAR : COUNTRY_WEAR;
}

export interface WearSpot {
  kind: WearKind;
  s0: number;
  s1: number;
  /** Centre across the road (m, + left). */
  t: number;
  across: number;
  cell: number;
  flip: boolean[];
  tone: number;
  /** The part of the cell's length the spot shows, 0..1 (all of it when left out). */
  part?: [number, number];
}

/**
 * The spots along `from`..`to` of a two-lane road `half` metres wide each side; `density` scales how many, `climb`
 * the cracks alone at a distance along.
 */
export function countrySpots(
  rng: Rng,
  from: number,
  to: number,
  half: (s: number) => number,
  density: number,
  climb: (s: number) => number = () => 1,
): WearSpot[] {
  const out: WearSpot[] = [];
  for (const wear of wearMix()) {
    const times = (s: number) => (wear.crack ? climb(s) : 1);
    const every = (s: number) => wear.every / (density * times(s));
    for (
      let s = from + rng.range(0, every(from));
      s < to;
      s += every(s) * rng.range(0.4, 1.6)
    ) {
      const [width, along] = wear.size(rng);
      // (higher up a broken field spreads over its lane)
      const across =
        wear.kind === 'alligator' && times(s) > 1
          ? Math.min(width * (1 + (times(s) - 1) * 0.4), half(s) - 0.2)
          : width;
      const lane = (rng.chance(0.5) ? 0.5 : -0.5) * half(s);
      // (a broken spot gnaws the edge; a crack across reaches from either lane into the other)
      const t =
        wear.kind === 'spall'
          ? Math.sign(lane) * (half(s) - across / 2)
          : lane + rng.range(-0.7, 0.7);
      out.push({
        kind: wear.kind,
        s0: Math.max(from, s - along / 2),
        s1: Math.min(to, s + along / 2),
        t,
        across,
        cell: rng.pick(WEAR_CELL[wear.kind]),
        flip: [rng.chance(0.5), rng.chance(0.5)],
        tone: rng.range(0.9, 1.1),
      });
    }
  }
  return out;
}

/** A patch's ragged end (m) and the metres of mix its inside repeats over. */
const PATCH_END = 0.7;
const PATCH_RUN = 3;

/**
 * The repairs a map marks itself (`RoadDef.markings`, `kind: 'patch'`), laid with the atlas's scans instead of flat
 * paint. A long re-laid block keeps its two ragged ends and repeats the cell's inside between them, mirrored so no
 * seam shows; crack fields and pothole fills are rows of their own cells.
 */
export function markedSpots(
  rng: Rng,
  markings: readonly RoadMarking[],
  half: (s: number) => number,
): WearSpot[] {
  const out: WearSpot[] = [];
  for (const m of markings) {
    if (m.kind !== 'patch') continue;
    const h = half((m.from + m.to) / 2);
    const mid = m.offset + m.width / 2;
    const at = {
      t: m.edge === 'left' ? h - mid : mid - h,
      across: m.width,
    };
    const length = m.to - m.from;
    const add = (
      kind: WearKind,
      s0: number,
      s1: number,
      rest: Partial<WearSpot>,
    ) =>
      out.push({
        kind,
        s0,
        s1,
        ...at,
        cell: rng.pick(WEAR_CELL[kind]),
        flip: [rng.chance(0.5), rng.chance(0.5)],
        tone: 1,
        ...rest,
      });
    if (m.cracks) {
      const n = Math.max(1, Math.round(length / 3.5));
      for (let i = 0; i < n; i++)
        add(
          'alligator',
          m.from + (length * i) / n,
          m.from + (length * (i + 1)) / n,
          {},
        );
    } else if (m.dark) add('pothole', m.from, m.to, {});
    else {
      // (the pale cell; a `dim` lane only a shade off the road round it)
      const patch = {
        cell: WEAR_CELL.patch[0],
        flip: [rng.chance(0.5), false],
        tone: m.dim ? 0.84 : 0.93,
      };
      const end = Math.min(PATCH_END, length / 3);
      const n = Math.max(1, Math.round((length - end * 2) / PATCH_RUN));
      const run = (length - end * 2) / n;
      add('patch', m.from, m.from + end, { ...patch, part: [0, 0.14] });
      for (let i = 0; i < n; i++)
        add('patch', m.from + end + run * i, m.from + end + run * (i + 1), {
          ...patch,
          part: i % 2 ? [0.86, 0.14] : [0.14, 0.86],
        });
      add('patch', m.to - end, m.to, { ...patch, part: [0.86, 1] });
    }
  }
  return out;
}

/** A cell's rectangle in the atlas, flipped as the spot asks: u at its two sides, v at its two ends (flipY). */
export function wearUv(d: Pick<WearSpot, 'cell' | 'flip' | 'part'>): {
  u: [number, number];
  v: [number, number];
} {
  const col = d.cell % 4;
  const row = Math.floor(d.cell / 4);
  const u: [number, number] = [col / 4, (col + 1) / 4];
  const v: [number, number] = [1 - (row + 1) / WEAR_ROWS, 1 - row / WEAR_ROWS];
  if (d.flip[0]) u.reverse();
  if (d.flip[1]) v.reverse();
  if (d.part) {
    const [a, b] = v;
    return { u, v: [a + (b - a) * d.part[0], a + (b - a) * d.part[1]] };
  }
  return { u, v };
}

/** Metres over the ribbon (under the paint's lift). */
const LIFT = 0.008;

/** A stretch of the stage road's ribbon, as the builder laid it: what the wear is draped on. */
export interface Ribbon {
  /** Road distance of each row. */
  dist: readonly number[];
  /** Laterals of the row's columns (m, + left), rising. */
  lats: (row: number) => number[];
  /** Position of vertex (row, column). */
  at: (row: number, col: number) => [number, number, number];
  /** The driven line at a road distance (m, + left; drying-line.ts). */
  line: (s: number) => number;
}

/** The point at lateral `t` on row `r` of the ribbon. */
function onRow(b: Ribbon, r: number, t: number): [number, number, number] {
  const lats = b.lats(r);
  let c = 0;
  while (c < lats.length - 2 && lats[c + 1] < t) c++;
  const f = (t - lats[c]) / (lats[c + 1] - lats[c] || 1);
  const a = b.at(r, c);
  const d = b.at(r, c + 1);
  return [0, 1, 2].map((k) => a[k] + (d[k] - a[k]) * f) as [
    number,
    number,
    number,
  ];
}

/** `lines` without the rows a straight run of road does not need: within 4 mm of height and 3 cm in plan. */
export function thinned<T extends { s: number; points: number[][] }>(
  lines: T[],
): T[] {
  const out = [lines[0]];
  let from = 0;
  const fits = (to: number) => {
    const a = lines[from];
    const b = lines[to];
    return lines.slice(from + 1, to).every((m) => {
      const f = (m.s - a.s) / (b.s - a.s || 1);
      return m.points.every((p, j) =>
        p.every((v, k) => {
          const on = a.points[j][k] + (b.points[j][k] - a.points[j][k]) * f;
          return Math.abs(v - on) < (k === 1 ? 0.004 : 0.03);
        }),
      );
    });
  };
  for (let i = 1; i < lines.length - 1; i++)
    if (!fits(i + 1)) {
      out.push(lines[i]);
      from = i;
    }
  out.push(lines[lines.length - 1]);
  return out;
}

/** The parts of `spots` that lie on this stretch of ribbon, as one geometry (position, uv, color, normal). */
export function ribbonWear(
  b: Ribbon,
  spots: readonly WearSpot[],
): BufferGeometry | undefined {
  const pos: number[] = [];
  const uvs: number[] = [];
  const col: number[] = [];
  const drive: number[] = [];
  const idx: number[] = [];
  const rows = b.dist.length;
  const first = b.dist[0];
  const last = b.dist[rows - 1];
  for (const d of spots) {
    const s0 = Math.max(d.s0, first);
    const s1 = Math.min(d.s1, last);
    if (s1 - s0 < 0.05) continue;
    // the ribbon's own rows inside it, and its two ends between rows: as (row, fraction to the next)
    const cuts: [number, number, number][] = [];
    const cut = (s: number) => {
      let r = 0;
      while (r < rows - 2 && b.dist[r + 1] < s) r++;
      const f = (s - b.dist[r]) / (b.dist[r + 1] - b.dist[r] || 1);
      cuts.push([r, Math.min(1, Math.max(0, f)), s]);
    };
    cut(s0);
    for (let r = 0; r < rows; r++)
      if (b.dist[r] > s0 + 0.05 && b.dist[r] < s1 - 0.05) cut(b.dist[r]);
    cut(s1);
    // across: its sides and the ribbon's columns between them, so it follows the crown; kept inside the pavement
    const lats = b.lats(cuts[0][0]);
    const edge = [lats[0] + 0.12, lats[lats.length - 1] - 0.12];
    const t0 = Math.max(edge[0], d.t - d.across / 2);
    const t1 = Math.min(edge[1], d.t + d.across / 2);
    if (t1 - t0 < d.across * 0.6) continue;
    const across = [t0, ...lats.filter((l) => l > t0 && l < t1), t1];
    const { u, v } = wearUv(d);
    const base = pos.length / 3;
    const lines = cuts.map(([r, f, s]) => ({
      s,
      points: across.map((t) => {
        const p = onRow(b, r, t);
        const q = onRow(b, r + 1, t);
        return [0, 1, 2].map((k) => p[k] + (q[k] - p[k]) * f);
      }),
    }));
    // ... then none of the columns the crown does not need either
    const rowsKept = thinned(lines);
    const columns = thinned(
      across.map((t, j) => ({
        s: t,
        points: rowsKept.map((l) => l.points[j]),
      })),
    );
    const count = rowsKept.length;
    for (const [i, { s }] of rowsKept.entries())
      for (const { s: t, points } of columns) {
        const [x, y, z] = points[i];
        pos.push(x, y + LIFT, z);
        const fu = (t - (d.t - d.across / 2)) / d.across;
        const fv = (s - d.s0) / (d.s1 - d.s0);
        uvs.push(u[0] + (u[1] - u[0]) * fu, v[0] + (v[1] - v[0]) * fv);
        col.push(d.tone, d.tone, d.tone);
        drive.push(t, 0, b.line(s));
      }
    const n = columns.length;
    for (let i = 0; i < count - 1; i++)
      for (let j = 0; j < n - 1; j++) {
        const a = base + i * n + j;
        const c = a + n;
        // (the ribbon's own winding: the face up)
        idx.push(a, c, c + 1, a, c + 1, a + 1);
      }
  }
  if (!idx.length) return undefined;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('rwA', new BufferAttribute(new Float32Array(drive), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
