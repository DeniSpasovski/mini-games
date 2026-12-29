import type { StaticCollider } from '../../../physics/types';
import type { Landmark } from '../../../world/landmarks';
import { toWorld } from '../hilltop/site';
import { buildResort } from './build';
import {
  boxOf,
  CHURCH,
  GROUNDS,
  HALL,
  HOTEL,
  inPoly,
  POOL,
  POOL_DEPTH,
  POOL_WALLS,
  SOLIDS,
} from './site';
import { groveTrees } from './trees';

/** The hotel by the A2 west of Ilinden with its grounds: pond, bungalows, old pool and camp (see site.ts). */

const near = (x: number, z: number) =>
  Math.abs(x + 3700) < 180 && Math.abs(z - 775) < 130;

/** Cars in the hotel's parking: [x, z, yaw]. */
const PARKED: [number, number, number][] = [
  [-3610, 770, 0.12],
  [-3610.4, 773, 0.12],
  [-3611.5, 781.5, 0.12],
  [-3612.6, 824, 0],
  [-3612.8, 827, 0],
  [-3603.5, 741, -0.7],
  [-3600.7, 744.5, -0.7],
  [-3640, 746, 1.57],
  [-3633, 747.5, 1.57],
];

export const resortLandmark: Landmark = {
  id: 'ajvatovci-resort',

  occupies: (x, z, m) => near(x, z) && inPoly(GROUNDS, x, z, m),

  replaces: (b) => near(b.x, b.z) && inPoly(GROUNDS, b.x, b.z),

  colliders: (ground) => {
    const wall = (
      x: number,
      z: number,
      hx: number,
      hz: number,
      yaw: number,
      h: number,
    ): StaticCollider => ({
      kind: 'box',
      x,
      z,
      y: ground.height(x, z) - 1.5,
      h: h + 1.5,
      hx,
      hz,
      rot: -yaw,
      r: Math.hypot(hx, hz),
    });
    // (the pool's walls stand on its sunken floor)
    const pool = [
      ...POOL.map((a, i) => [a, POOL[(i + 1) % POOL.length]] as const),
      ...POOL_WALLS,
    ].map(([[ax, az], [bx, bz]]) =>
      wall(
        (ax + bx) / 2,
        (az + bz) / 2,
        Math.hypot(bx - ax, bz - az) / 2,
        0.3,
        Math.atan2(bz - az, bx - ax),
        // (from the sunken floor to the deck round it)
        POOL_DEPTH + 1.8,
      ),
    );
    return [
      ...SOLIDS.map(({ site, rect, h }) => {
        const b = boxOf(site, rect);
        // (the hall and the tower stand taller than the rest)
        const tall = site === HOTEL ? (rect === HALL ? 7 : h) : h;
        return wall(b.x, b.z, b.hx, b.hz, b.yaw, tall);
      }),
      ...pool,
      ...[0.5, -3].map((lx): StaticCollider => {
        const [x, z] = toWorld(CHURCH, lx, 0);
        return {
          kind: 'cylinder',
          x,
          z,
          y: ground.height(x, z),
          r: 1.2,
          h: 6,
        };
      }),
    ];
  },

  instances: (ground) => [
    ...groveTrees().map((t) => ({
      asset: t.asset,
      variant: Math.floor(t.rotY * 7),
      x: t.x,
      y: ground.height(t.x, t.z),
      z: t.z,
      rotY: t.rotY,
      scale: t.scale,
      tiltX: 0,
      tiltZ: 0,
    })),
    // what has seeded itself in the empty pool
    ...[
      [-3709.5, 723],
      [-3708, 725.5],
      [-3731, 737],
    ].map(([x, z], i) => ({
      asset: 'bush' as const,
      variant: i,
      x,
      y: ground.height(x, z),
      z,
      rotY: i * 2,
      scale: 0.8,
      tiltX: 0,
      tiltZ: 0,
    })),
    ...PARKED.map(([x, z, yaw], i) => ({
      asset: 'street_car' as const,
      variant: i % 3,
      x,
      y: ground.height(x, z),
      z,
      rotY: yaw,
      scale: 1,
      tiltX: 0,
      tiltZ: 0,
    })),
  ],

  build: buildResort,
};
