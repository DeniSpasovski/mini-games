import { Rng } from '../../../../../shared/rng';
import { toLocal } from '../hilltop/site';
import {
  CAMP_GAZEBO,
  CHURCH,
  DRIVES,
  HEDGES,
  inPoly,
  LOTS,
  onBuilt,
  PAVILIONS,
  POND,
  POND_GAZEBO,
  POOL,
  TERRACE,
} from './site';

/**
 * The grounds' trees, placed by eye: groves as circles [x, z, radius, conifers' share], thinned out where
 * anything is built or paved.
 */
const GROVES: [number, number, number, number][] = [
  // the camp's park, big broadleaf trees with spruces among them
  [-3838, 765, 17, 0.25],
  [-3810, 775, 18, 0.1],
  [-3815, 800, 14, 0.1],
  [-3788, 797, 13, 0.15],
  [-3770, 815, 17, 0.1],
  [-3808, 838, 12, 0.3],
  [-3825, 862, 18, 0.15],
  [-3798, 866, 15, 0.1],
  [-3770, 869, 13, 0.1],
  [-3752, 862, 14, 0.25],
  [-3756, 842, 9, 0.1],
  [-3850, 828, 11, 0.4],
  [-3848, 870, 9, 0.2],
  [-3846, 738, 8, 0.3],
  // between the camp and the hotel
  [-3752, 775, 16, 0.3],
  [-3733, 768, 17, 0.2],
  [-3712, 764, 16, 0.15],
  [-3722, 788, 14, 0.2],
  [-3700, 795, 13, 0.1],
  [-3710, 808, 12, 0.1],
  [-3738, 803, 10, 0.2],
  [-3696, 776, 9, 0.3],
  [-3672, 768, 11, 0.35],
  [-3655, 766, 8, 0.3],
  [-3700, 848, 9, 0.2],
  [-3718, 848, 6, 0.3],
  [-3694, 756, 7, 0.1],
  // among the bungalows
  [-3668, 717, 8, 0.2],
  [-3645, 721, 7, 0.3],
  [-3683, 730, 8, 0.2],
  [-3710, 697, 10, 0.1],
  [-3681, 686, 6, 0.3],
  [-3628, 700, 6, 0.2],
  [-3600, 766, 7, 0.5],
  [-3598, 783, 6, 0.3],
  [-3590, 813, 9, 0.2],
  [-3580, 831, 11, 0.15],
  [-3600, 838, 11, 0.2],
  [-3566, 800, 5, 0.3],
  [-3608, 729, 5, 0.6],
];

export interface GroveTree {
  x: number;
  z: number;
  asset:
    'walnut_tree' | 'oak_tree' | 'locust_tree' | 'black_pine' | 'willow_tree';
  scale: number;
  rotY: number;
}

/** Distance from (x, z) to a line. */
function off(pts: [number, number][], x: number, z: number): number {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [dx, dz] = [pts[i][0] - ax, pts[i][1] - az];
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)),
    );
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return d;
}

const pondOutline = Array.from(
  { length: POND.length / 2 },
  (_, i): [number, number] => [POND[i * 2], POND[i * 2 + 1]],
);

/** Whether a trunk may stand at (x, z). */
function free(x: number, z: number): boolean {
  const [cx, cz] = toLocal(CHURCH, x, z);
  return (
    !onBuilt(x, z, 2.5) &&
    !inPoly(pondOutline, x, z, 2) &&
    !inPoly(POOL, x, z, 2.5) &&
    !inPoly(TERRACE, x, z, 2) &&
    !LOTS.some((l) => inPoly(l, x, z, 1.5)) &&
    !DRIVES.some((d) => off(d.pts, x, z) < d.w / 2 + 1.2) &&
    !HEDGES.some((h) => off(h, x, z) < 2) &&
    !(Math.abs(cx) < 10 && Math.abs(cz) < 7) &&
    [POND_GAZEBO, CAMP_GAZEBO].every(
      ([a, b]) => Math.hypot(x - a, z - b) > 5.5,
    ) &&
    PAVILIONS.every((p) => Math.hypot(x - p.x, z - p.z) > 11)
  );
}

export function groveTrees(): GroveTree[] {
  const rand = new Rng(4521);
  const random = () => rand.next();
  const out: GroveTree[] = [];
  const stand = (t: GroveTree, gap: number) => {
    if (
      free(t.x, t.z) &&
      out.every((o) => Math.hypot(t.x - o.x, t.z - o.z) > gap)
    )
      out.push(t);
  };
  for (const [x, z, r, conifers] of GROVES) {
    const tries = Math.round((r * r) / 5);
    for (let k = 0; k < tries; k++) {
      const a = random() * Math.PI * 2;
      const d = Math.sqrt(random()) * r;
      const kind = random();
      const broad = (['walnut_tree', 'oak_tree', 'locust_tree'] as const)[
        Math.floor(random() * 3)
      ];
      stand(
        {
          x: x + Math.cos(a) * d,
          z: z + Math.sin(a) * d,
          asset: kind < conifers ? 'black_pine' : broad,
          scale: 0.9 + random() * 0.45,
          rotY: random() * Math.PI * 2,
        },
        4.8,
      );
    }
  }
  // the weeping willows on the pond's banks
  for (const [x, z] of [
    [-3698, 823],
    [-3697, 856],
    [-3668, 863],
    [-3650, 857],
    [-3684, 819],
  ])
    out.push({ x, z, asset: 'willow_tree', scale: 0.9, rotY: x });
  return out;
}
