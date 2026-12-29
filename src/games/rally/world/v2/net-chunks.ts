/**
 * The network's paving in parts (`NetworkDef.loadFirst`): what the stage loads with, and the rest in chunks that are built
 * when the car comes near one (world/far-roads.ts). DOM-free: a worker builds a chunk's geometry.
 */
import { inPolygon } from './alignment';
import type { Junction, Network, Way } from './network';

/** Size of a chunk (m): its ways are those whose middle lies in it. */
const CHUNK = 512;
/** A point of a chunk's roads every so many samples of a way. */
const POINT_EVERY = 8;

/** Some of the network: its ways and junctions, and whether the single things (stage lines, bridges, islands ...) come too. */
export interface NetPart {
  has: (of: Way | Junction) => boolean;
  rest: boolean;
}
export const WHOLE: NetPart = { has: () => true, rest: true };

export interface NetChunk {
  part: NetPart;
  /** Points along its roads (x, z pairs, m). */
  points: number[];
}
export interface NetChunks {
  first: NetPart;
  far: NetChunk[];
}

/** A way that is paving alone: a bridge, tunnel or wall is drawn with the stage. */
const plain = (w: Way): boolean =>
  !w.stage &&
  w.tpl.pave !== 'gravel' &&
  w.tpl.pave !== 'terrain' &&
  !w.st.some((s) => s) &&
  !w.wall.some((side) => side.some((s) => s));

const chunksOf = new WeakMap<Network, NetChunks>();

/** Within `reach` m of the stage road somewhere along it. */
function nearStage(net: Network, { al }: Way, reach: number): boolean {
  const s = net.stage.al;
  for (let i = 0; i < al.n; i += POINT_EVERY)
    for (let k = 0; k < s.n; k += POINT_EVERY)
      if (Math.hypot(al.x[i] - s.x[k], al.z[i] - s.z[k]) < reach) return true;
  return false;
}

/** The network's parts, the same on the page and in its worker. Undefined = it is all drawn at load. */
export function netChunks(net: Network): NetChunks | undefined {
  const { loadFirst: area, loadWithin: reach } = net;
  if (!area) return undefined;
  const known = chunksOf.get(net);
  if (known) return known;
  const late = new Map<Way | Junction, string>();
  const points = new Map<string, number[]>();
  const put = (of: Way | Junction, x: number, z: number): number[] => {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    late.set(of, key);
    let p = points.get(key);
    if (!p) points.set(key, (p = []));
    return p;
  };
  for (const w of net.ways) {
    const { x, z, n } = w.al;
    if (!plain(w)) continue;
    const inside = x.some((v, i) => i < n && inPolygon(area, v, z[i]));
    if (inside && (!reach || nearStage(net, w, reach))) continue;
    const p = put(w, x[n >> 1], z[n >> 1]);
    for (let i = 0; i < n; i += POINT_EVERY) p.push(x[i], z[i]);
    p.push(x[n - 1], z[n - 1]);
  }
  for (const j of net.junctions) {
    if (!j.arms.length || !j.arms.every((a) => late.has(a.way))) continue;
    const [x, z] = [(j.minX + j.maxX) / 2, (j.minZ + j.maxZ) / 2];
    put(j, x, z).push(x, z);
  }
  const out: NetChunks = {
    first: { has: (of) => !late.has(of), rest: true },
    far: [...points].map(([key, p]) => ({
      part: { has: (of) => late.get(of) === key, rest: false },
      points: p,
    })),
  };
  chunksOf.set(net, out);
  return out;
}
