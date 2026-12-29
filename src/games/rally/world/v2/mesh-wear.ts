/**
 * Road wear on a map with paving scans (`RoadDef.paving`): repair patches, manholes, utility hatches, potholes and
 * broken spots laid on the network's asphalt, from the set's atlas (engine/paving.ts, baked by
 * scripts/asphalt/bake-ambientcg.py); a country road's patches and cracks (world/stage-wear.ts). Seen only: no physics.
 * Seeded by way, so a map always gets the same ones.
 */
import { Rng } from '../../../../shared/rng';
import { countryWear, keptRoad, wornTile } from '../../engine/paving';
import {
  thinned,
  type Wear,
  WEAR_CELL as CELL,
  type WearKind as Kind,
  type WearSpot as Spot,
  wearMix,
  wearUv,
} from '../stage-wear';
import { frameAt, lat, type Tiles } from './mesh-base';
import { pavedMat, sideTexture } from './mesh-ways';
import { type Network, ST_DECK, ST_TUNNEL, type Way } from './network';
import { SURFACINGS } from './props';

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
/** The parkway and its ramps (the drive video's: its wear is mostly the sealed joints): a few patches, the odd
 * pothole, no covers. */
const PARKWAY: Wear[] = [
  { ...patch([1.4, 2.6], [3, 11]), every: 160 },
  { ...patch([2.8, 3.3], [1, 2]), every: 420 },
  {
    kind: 'pothole',
    size: (r) => [r.range(0.4, 0.7), r.range(0.4, 0.8)],
    every: 1200,
  },
];
/**
 * Crack sealing, the parkway's main wear in the drive video: mean metres between two, along a joint between lanes, along
 * an outer edge of the lanes, and across or snaking over one lane.
 */
const SEAL_EVERY = {
  parkway: { joint: 10, edge: 45, cross: 32, wander: 55 },
  street: { joint: 60, edge: 150, cross: 55, wander: 100 },
};

/** Wear tiles: bigger than the paving's (their few triangles are not worth a mesh per 256 m). */
const WEAR_TILE = 768;
/** A country road's is fewer still (cracks and patches alone): bigger tiles, for the draw calls. */
const COUNTRY_WEAR_TILE = 1536;
/** A kept road's, fewer again (a map at its mesh budget). */
const KEPT_WEAR_TILE = 8192;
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
  const country = countryWear();
  for (const w of net.ways) {
    // (the stage road's ribbon wears its own: road-mesh.ts)
    const ribbon = w.stage && (net.stageKept || net.stageRibbon);
    if (!has(w) || w.internal || w.tpl.footpath || ribbon) continue;
    // (a gravel lane or a bare path through a park has no paving to wear)
    if (w.tpl.pave === 'gravel' || w.tpl.pave === 'terrain') continue;
    // (a country map's motorway keeps its own surface)
    if (country && w.tpl.pave === 'asphalt_mw') continue;
    const rng = new Rng(0x5eed + w.index * 7919);
    const from = w.cut0 + CLEAR;
    const to = w.al.length - w.cut1 - CLEAR;
    if (to - from < 4) continue;
    const lanes = laneCentres(w);
    const set: readonly Wear[] = country
      ? wearMix()
      : pavedMat(w, from) === 'asphalt'
        ? STREET
        : PARKWAY;
    for (const wear of set) {
      // (one list per way, its spacing the same whatever the lane count)
      const every = wear.every / (country || 1);
      let s = from + rng.range(0, every);
      for (; s < to; s += every * rng.range(0.4, 1.6)) {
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
    // (a country road's cracks are in its set)
    if (!country) sealCracks(net, w, tiles, rng, from, to, set === STREET);
  }
}

/** Crack sealing: along the joints between and beside the lanes, and across and over the lanes. */
function sealCracks(
  net: Network,
  w: Way,
  tiles: Tiles,
  rng: Rng,
  from: number,
  to: number,
  street: boolean,
): void {
  const every = street ? SEAL_EVERY.street : SEAL_EVERY.parkway;
  const lanes = laneCentres(w).sort((a, b) => a - b);
  const half = w.tpl.laneW / 2;
  const run = (
    kind: 'seal' | 'cross' | 'wander',
    gap: number,
    t: () => number,
    size: () => [number, number],
  ) => {
    let s = from + rng.range(0, gap);
    for (; s < to; s += gap * rng.range(0.4, 1.6)) {
      const [across, along] = size();
      lay(net, w, tiles, kind, {
        s0: Math.max(from, s - along / 2),
        s1: Math.min(to, s + along / 2),
        t: t(),
        across,
        cell: rng.pick(CELL[kind]),
        flip: [rng.chance(0.5), rng.chance(0.5)],
        tone: rng.range(0.82, 1.1),
      });
    }
  };
  const joint = (at: number, gap: number) =>
    run(
      'seal',
      gap,
      () => at + rng.range(-0.15, 0.15),
      () => [rng.range(0.7, 1.1), rng.range(7, 13)],
    );
  joint(lanes[0] - half, every.edge);
  joint(lanes[lanes.length - 1] + half, every.edge);
  for (let i = 0; i + 1 < lanes.length; i++)
    joint((lanes[i] + lanes[i + 1]) / 2, every.joint);
  for (const lane of lanes) {
    run(
      'cross',
      every.cross,
      () => lane + rng.range(-0.3, 0.3),
      () => [w.tpl.laneW * rng.range(0.7, 1.1), rng.range(0.6, 1.2)],
    );
    run(
      'wander',
      every.wander,
      () => lane + rng.range(-0.5, 0.5),
      () => [rng.range(1.6, 2.6), rng.range(5, 10)],
    );
  }
}

/** Whether way `w` is asphalt from s0 to s1 (a paving row can run on a few metres past where the material changes). */
function onAsphalt(net: Network, w: Way, s0: number, s1: number): boolean {
  for (let s = s0 - 12; s < s1 + 12; s += 4) {
    const at = Math.max(0, Math.min(w.al.length, s));
    if (net.pavementAt(w, frameAt(w, at).i) === 'concrete') return false;
    // (a map road tile: only a country set's old asphalt)
    const tile = sideTexture(w, at);
    if (tile) {
      if (!wornTile(tile)) return false;
      continue;
    }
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

function lay(
  net: Network,
  w: Way,
  tiles: Tiles,
  kind: Kind,
  d: Omit<Spot, 'kind'>,
): void {
  if (d.s1 - d.s0 < 0.4) return;
  const mid = frameAt(w, (d.s0 + d.s1) / 2);
  const st = w.st[mid.i];
  // (none in the tunnel; no covers or holes through a bridge deck)
  const flat =
    kind === 'patch' ||
    kind === 'alligator' ||
    kind === 'seal' ||
    kind === 'cross' ||
    kind === 'wander';
  if (st === ST_TUNNEL || (st === ST_DECK && !flat)) return;
  // (on asphalt only: not concrete, nor a map road tile)
  if (!onAsphalt(net, w, d.s0, d.s1)) return;
  // inside the pavement's edges
  const half = d.across / 2;
  const t0 = Math.max(0.15 - w.sec.paveR, d.t - half);
  const t1 = Math.min(w.sec.paveL - 0.15, d.t + half);
  if (t1 - t0 < d.across * 0.7) return;
  const size = keptRoad()
    ? KEPT_WEAR_TILE
    : countryWear()
      ? COUNTRY_WEAR_TILE
      : WEAR_TILE;
  const acc = tiles.at(
    'wear',
    Math.floor(mid.x / size) * size + 1,
    Math.floor(mid.z / size) * size + 1,
  );
  const { u, v } = wearUv(d);
  // rows every 1.5 m (a country map's many side streets: 3 m) and three across, to follow the crown and the slopes
  const n = Math.max(1, Math.ceil((d.s1 - d.s0) / (countryWear() ? 3 : 1.5)));
  // (a narrow one there needs no middle: the crown bends next to nothing under it)
  const cols = countryWear() && d.across < 2.3 ? [0, 1] : [0, 0.5, 1];
  let rows = Array.from({ length: n + 1 }, (_, k) => {
    const at = d.s0 + ((d.s1 - d.s0) * k) / n;
    const fr = frameAt(w, at);
    return {
      s: at,
      points: cols.map((a) => {
        const t = t0 + (t1 - t0) * a;
        const [x, z] = lat(fr, t);
        return [x, net.surfaceAt(w, fr.i, fr.f, t) + LIFT, z];
      }),
    };
  });
  // (a country map's many side streets: none of the rows a straight run does not need, as on the stage road)
  if (countryWear()) rows = thinned(rows);
  let prev: number[] | undefined;
  for (const row of rows) {
    const f = (row.s - d.s0) / (d.s1 - d.s0);
    const next = row.points.map(([x, h, z], j) =>
      acc.v(
        x,
        h,
        z,
        u[0] + (u[1] - u[0]) * cols[j],
        v[0] + (v[1] - v[0]) * f,
        d.tone,
      ),
    );
    if (prev)
      for (let j = 0; j < cols.length - 1; j++)
        acc.quad(prev[j], prev[j + 1], next[j], next[j + 1]);
    prev = next;
  }
}
