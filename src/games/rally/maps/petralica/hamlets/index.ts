import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import type { Landmark } from '../../../world/landmarks';
import type { ScatterInstance } from '../../../world/scatter';
import { fitOf } from '../../ajvatovci/farms';
import { nearPolygon, offLine, streetAt, wellInside } from '../ginovci/layout';
import { standing } from '../parked';
import { LOT } from '../properties/layout';
import { buildHamlets } from './build';
import {
  built,
  CARS,
  DRIVE,
  FENCES,
  GAZEBO,
  gravelRing,
  HOMES,
  inHamlets,
  LAUREL_T,
  LAURELS,
  PORCH,
  STACKS,
  TRACKS,
  TREES,
  WELL,
  WOOD_HEAPS,
  YARD_GATES,
  YARD_T,
} from './layout';

/** The two hamlets round the first split (layout.ts): their houses, yards, tracks and trees. */
export const hamletsLandmark: Landmark = {
  id: 'petralica-hamlets',

  occupies: (x, z, m) =>
    built(x, z, m) ||
    nearPolygon(DRIVE, x, z, m) ||
    nearPolygon(gravelRing, x, z, m) ||
    // (the farm's yard is mown: no tall grass or wild bushes in it)
    nearPolygon(LOT, x, z, 0) ||
    (inHamlets(x, z, 4) &&
      (TRACKS.some((line) => offLine(line, x, z) < 1.2 + m) ||
        (m > 0.4 &&
          TREES.some(
            ([tx, tz]) =>
              Math.abs(x - tx) < m + 1 && Math.hypot(x - tx, z - tz) < m + 1,
          )))),

  replaces: () => false,

  surfaceAt: (x, z) => (nearPolygon(DRIVE, x, z, 0) ? 'tarmac' : undefined),
  pavedBesideRoad: (x, z) => nearPolygon(DRIVE, x, z, 0),
  meshSink: () => (x, z) =>
    nearPolygon(DRIVE, x, z, 0) && wellInside(DRIVE, x, z) ? 0.14 : 0,

  colliders: (ground) => {
    const out: StaticCollider[] = [];
    for (const { b, m } of HOMES) {
      const roof = m.kind === 'villa' ? 1.3 : m.kind === 'leanTo' ? 1 : 1.8;
      const { base } = fitOf(b, ground);
      const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
      const [W, D] = [b.w / 2, b.d / 2];
      // (the porch is open: the house behind it, its east wall, its post)
      const solids =
        m.kind === 'porchHouse'
          ? [
              [PORCH - W, W, -D, D],
              [-W, PORCH - W, -D, 0.45 - D],
              [0.11 - W, 0.31 - W, D - 0.31, D - 0.11],
            ]
          : [[-W, W, -D, D]];
      for (const [x0, x1, z0, z1] of solids) {
        const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
        const [hx, hz] = [(x1 - x0) / 2, (z1 - z0) / 2];
        out.push({
          kind: 'box',
          x: b.x + x * c - z * s,
          z: b.z + x * s + z * c,
          y: base - 0.8,
          h: b.h + roof + 0.8,
          hx,
          hz,
          rot: -b.angle,
          r: Math.hypot(hx, hz),
        });
      }
    }
    const gates = YARD_GATES.map((g) =>
      g.map((s): [number, number] => {
        const p = streetAt(s, YARD_T);
        return [p.x, p.z];
      }),
    );
    for (const line of [...FENCES.map((f) => f.line), ...gates])
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const n = Math.ceil(l / 4);
        for (let k = 0; k < n; k++) {
          const u = (k + 0.5) / n;
          const [x, z] = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
          out.push({
            kind: 'box',
            x,
            z,
            y: ground.height(x, z) - 0.3,
            h: 1.7,
            hx: l / n / 2,
            hz: 0.08,
            rot: -Math.atan2(b[1] - a[1], b[0] - a[0]),
            r: Math.hypot(l / n / 2, 0.08),
          });
        }
      }
    for (const [x, z, r, h] of [
      ...WOOD_HEAPS.map(([x, z]) => [x, z, 0.95, 1.05]),
      ...STACKS.map(([x, z]) => [x, z, 0.6, 1.05]),
      [GAZEBO.x, GAZEBO.z, GAZEBO.r, 3.5],
      [WELL.x, WELL.z, WELL.half, 0.85],
    ])
      out.push({
        kind: 'cylinder',
        x,
        z,
        y: ground.height(x, z) - 0.4,
        h,
        r,
      });
    return out;
  },

  instances: (ground: TerrainSampler) => {
    const out: ScatterInstance[] = [];
    const put = (
      asset: string,
      x: number,
      z: number,
      rotY: number,
      o: Partial<ScatterInstance> = {},
    ) =>
      out.push({
        asset,
        variant: 0,
        x,
        y: ground.height(x, z),
        z,
        rotY,
        scale: 1,
        tiltX: 0,
        tiltZ: 0,
        ...o,
      });
    TREES.forEach(([x, z, asset, scale], i) =>
      put(asset, x, z, asset.endsWith('_tree') ? 0 : i * 2.4, {
        variant: i % (/bush|shrub/.test(asset) ? 3 : 4),
        scale,
        y: ground.height(x, z) - 0.2,
      }),
    );
    LAURELS.forEach((s, i) => {
      const p = streetAt(s, LAUREL_T);
      put('pack_bush', p.x, p.z, i * 2.4, {
        variant: i % 3,
        scale: 0.95 + 0.07 * (i % 4),
        y: ground.height(p.x, p.z) - 0.08,
      });
    });
    for (const [x, z, variant, yaw] of CARS)
      put('street_car', x, z, yaw, {
        variant,
        ...standing(ground, x, z, yaw),
      });
    return out;
  },

  inWorker: true,
  build: buildHamlets,
};
