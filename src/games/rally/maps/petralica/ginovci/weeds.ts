import { Rng } from '../../../../../shared/rng';
import {
  CANAL_BED,
  CANAL_CORNER,
  CANAL_STREET,
  CANAL_YARD,
  FOUNTAIN,
  GREEN,
  LOT_SIDE,
  ROAD_SIDE,
  VERGE_WALL,
  nearPolygon,
  offLine,
  parkLevel,
  vergeLevel,
  wellInside,
  type P,
} from './layout';

interface Weed {
  x: number;
  z: number;
  y?: number;
  asset: string;
  scale: number;
}
/** Weeds along lines and in the canal (thrown by a seeded hand). */
export const WEEDS: Weed[] = (() => {
  const rng = new Rng(0x9ee);
  const out: Weed[] = [];
  const along = (
    line: P[],
    every: number,
    [from, to]: [number, number],
    assets: string[],
    [s0, s1]: [number, number],
    level?: (x: number, z: number) => number,
  ) => {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = l / every;
      for (let k = rng.next(); k < n; k++) {
        const u = Math.min(1, (k + rng.range(-0.4, 0.4)) / n);
        const d = rng.range(from, to);
        const x = a[0] + (b[0] - a[0]) * u + ((b[1] - a[1]) / l) * d;
        const z = a[1] + (b[1] - a[1]) * u - ((b[0] - a[0]) / l) * d;
        out.push({
          x,
          z,
          y: level?.(x, z),
          asset: rng.pick(assets),
          scale: rng.range(s0, s1),
        });
      }
    }
  };
  const green = ['tall_weeds', 'tall_weeds', 'grass_tuft'];
  const dry = ['tall_grass', 'dry_grass', 'tall_grass', 'tall_weeds'];
  const bed = () => CANAL_BED;
  along(CANAL_STREET, 0.35, [0.1, 0.9], green, [0.5, 1], bed);
  along(CANAL_YARD, 0.5, [0.1, 0.7], green, [0.45, 0.9], bed);
  along(CANAL_YARD, 0.45, [-1.6, -0.5], dry, [0.5, 0.9]);
  along(VERGE_WALL.slice(2), 0.22, [-1.7, -0.45], dry, [0.6, 1.1], vergeLevel);
  along(VERGE_WALL.slice(2), 0.8, [0.1, 0.5], green, [0.4, 0.8]);
  along(CANAL_CORNER, 0.35, [-0.9, -0.4], dry, [0.45, 0.8], () => 0.42);
  // (the park: longer along its wall and kerbs, tufts all over)
  along(LOT_SIDE, 0.4, [-1.3, -0.35], dry, [0.45, 0.85], parkLevel);
  along(
    LOT_SIDE.slice(2),
    0.5,
    [0.1, 0.4],
    ['tall_weeds', 'grass_tuft'],
    [0.4, 0.75],
  );
  along(
    ROAD_SIDE,
    0.55,
    [-0.45, 0.1],
    ['dry_grass', 'grass_tuft'],
    [0.45, 0.8],
  );
  for (let i = 0; i < 70; i++) {
    const x = rng.range(-1339, -1318.5);
    const z = rng.range(3864, 3871.6);
    const d = Math.hypot(x - FOUNTAIN[0], z - FOUNTAIN[1]);
    if (!wellInside(GREEN, x, z) || !nearPolygon(GREEN, x, z, 0)) continue;
    if (d < 2.7 || Math.hypot(x + 1336, z - 3868.6) < 1.6) continue;
    if (offLine(ROAD_SIDE, x, z) < 1.8) continue;
    out.push({
      x,
      z,
      asset: rng.pick(['grass_tuft', 'dry_grass', 'tall_grass']),
      scale: rng.range(0.4, 0.75),
    });
  }
  return out;
})();
