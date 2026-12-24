/**
 * Street wear on a map with paving scans (`RoadDef.paving`): repair patches, manholes, utility hatches, potholes and
 * broken spots laid on the network's asphalt, from the set's atlas (engine/paving.ts, baked by
 * scripts/asphalt/bake-ambientcg.py). Seen only: no physics. Seeded by way, so a map always gets the same ones.
 */
import { Rng } from '../../../../shared/rng';
import { frameAt, lat, type Tiles } from './mesh-base';
import { pavedMat, sideTexture } from './mesh-ways';
import { type Network, ST_DECK, ST_TUNNEL, type Way } from './network';
import { SURFACINGS } from './props';

/** The atlas cells (4 x 2), in the bake's order. */
const CELL = {
  patch: [0, 1],
  manhole: [2],
  hatch: [3],
  pothole: [4, 5],
  spall: [6, 7],
} as const;
type Kind = keyof typeof CELL;

interface Wear {
  kind: Kind;
  /** Size across the road and along it (m). */
  size: (rng: Rng) => [number, number];
  /** Mean metres of a lane's way between two. */
  every: number;
}

const patch = (across: [number, number], along: [number, number]) => ({
  kind: 'patch' as const,
  size: (rng: Rng): [number, number] => [
    rng.range(...across),
    rng.range(...along),
  ],
});

/** City streets: covers, patches and trench cuts across, the odd pothole. */
const STREET: Wear[] = [
  { ...patch([1.1, 2.4], [1.8, 6.5]), every: 34 },
  // (a utility trench: narrow, across most of a lane or more)
  { ...patch([2.4, 4.5], [0.6, 1.1]), every: 90 },
  {
    kind: 'pothole',
    size: (r) => [r.range(0.5, 0.9), r.range(0.5, 1)],
    every: 220,
  },
  {
    kind: 'spall',
    size: (r) => [r.range(0.9, 1.6), r.range(1.6, 3.5)],
    every: 170,
  },
  // (last: the covers lie over a patch that runs under them)
  { kind: 'manhole', size: () => [0.8, 0.8], every: 45 },
  { kind: 'hatch', size: () => [1.2, 0.75], every: 160 },
];
/** The parkway and its ramps: longer patches in a lane, few broken spots, no covers. */
const PARKWAY: Wear[] = [
  { ...patch([1.6, 2.9], [3, 11]), every: 60 },
  { ...patch([2.8, 3.3], [1, 2]), every: 180 },
  {
    kind: 'pothole',
    size: (r) => [r.range(0.4, 0.7), r.range(0.4, 0.8)],
    every: 600,
  },
  {
    kind: 'spall',
    size: (r) => [r.range(0.7, 1.3), r.range(2, 5)],
    every: 240,
  },
];

/** Wear tiles: bigger than the paving's (their few triangles are not worth a mesh per 256 m). */
const WEAR_TILE = 768;
/** Metres over the paving (under the paint's PAINT_LIFT). */
const LIFT = 0.007;
/** Metres clear of a junction's cut (its crossing and stop bar). */
const CLEAR = 5;

export function streetWear(
  net: Network,
  tiles: Tiles,
  /** The ways of this part of the network (`NetworkDef.loadFirst`). */
  has: (w: Way) => boolean,
): void {
  for (const w of net.ways) {
    if (!has(w) || w.internal || w.tpl.footpath || (w.stage && net.stageKept))
      continue;
    // (a gravel lane or a bare path through a park has no paving to wear)
    if (w.tpl.pave === 'gravel' || w.tpl.pave === 'terrain') continue;
    const rng = new Rng(0x5eed + w.index * 7919);
    const from = w.cut0 + CLEAR;
    const to = w.al.length - w.cut1 - CLEAR;
    if (to - from < 4) continue;
    const lanes = laneCentres(w);
    const set = pavedMat(w, from) === 'asphalt' ? STREET : PARKWAY;
    for (const wear of set) {
      // (one list per way, its spacing the same whatever the lane count)
      let s = from + rng.range(0, wear.every);
      for (; s < to; s += wear.every * rng.range(0.4, 1.6)) {
        const lane = rng.pick(lanes);
        const [across, along] = wear.size(rng);
        const t = lane + rng.range(-0.55, 0.55);
        const cell = rng.pick(CELL[wear.kind]);
        const flip = [rng.chance(0.5), rng.chance(0.5)];
        const tone = rng.range(0.88, 1.12);
        lay(net, w, tiles, wear.kind, {
          s0: Math.max(from, s - along / 2),
          s1: Math.min(to, s + along / 2),
          t,
          across,
          cell,
          flip,
          tone,
        });
      }
    }
  }
}

/** Whether way `w` is asphalt from s0 to s1 (a paving row can run on a few metres past where the material changes). */
function onAsphalt(net: Network, w: Way, s0: number, s1: number): boolean {
  for (let s = s0 - 12; s < s1 + 12; s += 4) {
    const at = Math.max(0, Math.min(w.al.length, s));
    if (net.pavementAt(w, frameAt(w, at).i) === 'concrete') return false;
    if (sideTexture(w, at)) return false;
    const id = SURFACINGS[w.props.at(at).material].id;
    if (!w.stage && id !== 'asphalt' && id !== 'asphalt_hw' && id !== 'stage')
      return false;
  }
  return true;
}

/** Section laterals (+ left) of the way's travel lanes' centres, kept on its pavement. */
function laneCentres(w: Way): number[] {
  const { lanesF, lanesB, oneway, paveL, paveR } = w.sec;
  const lw = w.tpl.laneW;
  const out: number[] = [];
  if (oneway || lanesB === 0)
    for (let i = 0; i < lanesF; i++) out.push((lanesF / 2 - i - 0.5) * lw);
  else {
    for (let i = 0; i < lanesF; i++) out.push(-(i + 0.5) * lw);
    for (let i = 0; i < lanesB; i++) out.push((i + 0.5) * lw);
  }
  return out.map((t) => Math.max(1 - paveR, Math.min(paveL - 1, t)));
}

interface Spot {
  s0: number;
  s1: number;
  t: number;
  across: number;
  cell: number;
  flip: boolean[];
  tone: number;
}

function lay(net: Network, w: Way, tiles: Tiles, kind: Kind, d: Spot): void {
  if (d.s1 - d.s0 < 0.4) return;
  const mid = frameAt(w, (d.s0 + d.s1) / 2);
  const st = w.st[mid.i];
  // (none in the tunnel; no covers or holes through a bridge deck)
  if (st === ST_TUNNEL || (st === ST_DECK && kind !== 'patch')) return;
  // (on asphalt only: not concrete, nor a map road tile)
  if (!onAsphalt(net, w, d.s0, d.s1)) return;
  // inside the pavement's edges
  const half = d.across / 2;
  const t0 = Math.max(0.15 - w.sec.paveR, d.t - half);
  const t1 = Math.min(w.sec.paveL - 0.15, d.t + half);
  if (t1 - t0 < d.across * 0.7) return;
  const acc = tiles.at(
    'wear',
    Math.floor(mid.x / WEAR_TILE) * WEAR_TILE + 1,
    Math.floor(mid.z / WEAR_TILE) * WEAR_TILE + 1,
  );
  // the cell's rectangle in the atlas (flipY: row 0 is the top half)
  const u = [(d.cell % 4) / 4, ((d.cell % 4) + 1) / 4];
  const v = d.cell < 4 ? [0.5, 1] : [0, 0.5];
  if (d.flip[0]) u.reverse();
  if (d.flip[1]) v.reverse();
  // rows every 1.5 m and three across, to follow the crown and the slopes
  const n = Math.max(1, Math.ceil((d.s1 - d.s0) / 1.5));
  let prev: number[] | undefined;
  for (let k = 0; k <= n; k++) {
    const f = k / n;
    const fr = frameAt(w, d.s0 + (d.s1 - d.s0) * f);
    const row = [0, 0.5, 1].map((a) => {
      const t = t0 + (t1 - t0) * a;
      const [x, z] = lat(fr, t);
      const h = net.surfaceAt(w, fr.i, fr.f, t) + LIFT;
      return acc.v(
        x,
        h,
        z,
        u[0] + (u[1] - u[0]) * a,
        v[0] + (v[1] - v[0]) * f,
        d.tone,
      );
    });
    if (prev)
      for (let j = 0; j < 2; j++)
        acc.quad(prev[j], prev[j + 1], row[j], row[j + 1]);
    prev = row;
  }
}
