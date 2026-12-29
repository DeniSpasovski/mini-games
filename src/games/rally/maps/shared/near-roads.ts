import type { NetworkPatch } from '../../world/v2/types';
import type { MapDef } from './types';

/** Points along a road are looked at this often (m). */
const STEP = 20;

/** Points along a line (x, z pairs), at most `STEP` apart. */
function* points(pts: ArrayLike<number>): Generator<[x: number, z: number]> {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const [x, z] = [pts[i], pts[i + 1]];
    const [dx, dz] = [pts[i + 2] - x, pts[i + 3] - z];
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / STEP));
    for (let k = 0; k <= n; k++) yield [x + (dx * k) / n, z + (dz * k) / n];
  }
}

/** Whether a line comes within `reach` m of the map's stage road, somewhere along it. */
export function nearStageRoad(
  map: MapDef,
  reach: number,
): (pts: ArrayLike<number>) => boolean {
  const road = [...points(map.network!.data.stage.cps.flat())];
  return (pts) => {
    // (only the part of the road beside the line's own box: most lines have none)
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 1 < pts.length; i += 2) {
      x0 = Math.min(x0, pts[i] - reach);
      x1 = Math.max(x1, pts[i] + reach);
      z0 = Math.min(z0, pts[i + 1] - reach);
      z1 = Math.max(z1, pts[i + 1] + reach);
    }
    const beside = road.filter(
      ([x, z]) => x > x0 && x < x1 && z > z0 && z < z1,
    );
    if (!beside.length) return false;
    for (const [x, z] of points(pts))
      if (beside.some(([a, b]) => (a - x) ** 2 + (b - z) ** 2 < reach ** 2))
        return true;
    return false;
  };
}

/**
 * The map for a race that draws only the side roads within `reach` m of its own (`GraphicsQuality.roadsWithin`): the others
 * are left out of the network before it is solved, which on Ajvatovci takes most of a world's memory. Only where the
 * network just draws (`NetworkDef.stageKept`: the ground, so the driving, is the map's own). A road joined to one that
 * stays is kept too, so those that are drawn come out as in the whole network. The page and its workers call it alike.
 */
export function roadsNear(map: MapDef, reach?: number): MapDef {
  const { network } = map;
  if (!network?.loadFirst || !reach) return map;
  if (!network.stageKept)
    return { ...map, network: { ...network, within: reach } };
  const { data } = network;
  const near = nearStageRoad(map, reach);
  const met = new Set(data.edges.flatMap((e) => (near(e.pts) ? e.nodes : [])));
  const edges = data.edges.filter((e) => e.nodes.some((n) => met.has(n)));
  const ids = new Set(edges.map((e) => e.id));
  const nodes = new Set(edges.flatMap((e) => e.nodes));
  const stays = (p: NetworkPatch): boolean =>
    !('edge' in p) ||
    typeof p.edge !== 'string' ||
    p.edge === 'stage' ||
    ids.has(p.edge);
  return {
    ...map,
    network: {
      ...network,
      within: reach,
      data: {
        ...data,
        edges,
        nodes: data.nodes.filter(([id, , , , at]) => nodes.has(id) || at >= 0),
      },
      patches: network.patches?.filter(stays),
    },
  };
}
