import { type PathDef } from '../../maps/shared/types';
import { type NetworkData } from './types';

/** A point this close to a network road's middle (m) is on that road. */
const ON_WAY = 6;
/** The paths are looked at every this far (m): how exactly they are cut where the network's roads end. */
const STEP = 4;
/** ... and run on this many steps past the cut, in under the network's paving: a road's end counts as on it ON_WAY early. */
const LAP = 3;
const CELL = 64;
/** A road nowhere nearer to the stage road than this (m) is only a line in the view (`PathDef.far`). */
const FAR = 320;

/** Distance from a point to the nearest of a set of segments (x0, z0, x1, z1), or Infinity past `reach`. */
function nearest(
  segs: number[][],
  reach: number,
): (x: number, z: number) => number {
  const cells = new Map<string, number[][]>();
  for (const s of segs) {
    const [x0, x1] = [Math.min(s[0], s[2]) - reach, Math.max(s[0], s[2])];
    const [z0, z1] = [Math.min(s[1], s[3]) - reach, Math.max(s[1], s[3])];
    for (let i = Math.floor(x0 / CELL); i * CELL <= x1 + reach; i++)
      for (let k = Math.floor(z0 / CELL); k * CELL <= z1 + reach; k++) {
        const key = `${i},${k}`;
        const cell = cells.get(key);
        if (cell) cell.push(s);
        else cells.set(key, [s]);
      }
  }
  return (x, z) => {
    let best = reach;
    let found = false;
    for (const [ax, az, bx, bz] of cells.get(
      `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`,
    ) ?? []) {
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.min(
        1,
        Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)),
      );
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < best) [best, found] = [d, true];
    }
    return found ? best : Infinity;
  };
}

const segments = (p: number[]): number[][] =>
  Array.from({ length: Math.max(0, p.length / 2 - 1) }, (_, i) =>
    p.slice(2 * i, 2 * i + 4),
  );

/**
 * The paved roads of a map's OpenStreetMap bake past its network's corridor (`NetworkDef.farPaths`), at least `from` m
 * from the stage road: each path cut where the network's roads take over, running on in under them (`LAP`).
 */
export function farPaths(
  paths: PathDef[],
  net: NetworkData,
  from: number,
): PathDef[] {
  const node = new Map(net.nodes.map(([id, x, z]) => [id, [x, z]]));
  const onNet = nearest(
    net.edges.flatMap((e) =>
      segments([
        ...(node.get(e.nodes[0]) ?? []),
        ...e.pts,
        ...(node.get(e.nodes[1]) ?? []),
      ]),
    ),
    ON_WAY,
  );
  const stage = nearest(
    segments(net.stage.cps.flatMap(([x, z]) => [x, z])),
    from,
  );
  const near = nearest(
    segments(net.stage.cps.flatMap(([x, z]) => [x, z])),
    FAR,
  );
  const out: PathDef[] = [];
  for (const p of paths) {
    if (p.surface !== 'tarmac') continue;
    // (its own points, and more between them only where it comes near the network)
    const pts: [number, number, boolean][] = [];
    const add = (x: number, z: number) =>
      pts.push([x, z, stage(x, z) === Infinity && onNet(x, z) === Infinity]);
    for (const [x0, z0, x1, z1] of segments(p.pts)) {
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / STEP));
      for (let i = 0; i < n; i++)
        add(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n);
    }
    add(p.pts[p.pts.length - 2], p.pts[p.pts.length - 1]);
    if (pts.every((q) => q[2])) {
      out.push(
        pts.every(([x, z]) => near(x, z) === Infinity)
          ? { ...p, far: true }
          : p,
      );
      continue;
    }
    for (let i = 0; i < pts.length; i++) {
      if (!pts[i][2]) continue;
      let to = i;
      while (to + 1 < pts.length && pts[to + 1][2]) to++;
      const run = pts.slice(Math.max(0, i - LAP), to + 1 + LAP);
      out.push({ ...p, pts: run.flatMap(([x, z]) => [x, z]) });
      i = to;
    }
  }
  return out;
}
