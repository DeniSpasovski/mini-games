import type { StaticCollider } from '../../../physics/types';
import type { Landmark } from '../../../world/landmarks';
import { toWorld } from '../hilltop/site';
import { buildPetrol } from './build';
import {
  COLUMNS,
  ISLANDS,
  KIOSK,
  onBuilt,
  onForecourt,
  PETROL,
  SHED,
} from './site';

/** The petrol station on the A2 west of Ilinden (see site.ts). Its forecourt is the network's (`pavedLots`). */

const near = (x: number, z: number) =>
  Math.abs(x - PETROL.x) < 70 && Math.abs(z - PETROL.z) < 40;

export const petrolLandmark: Landmark = {
  id: 'ajvatovci-petrol',

  occupies: (x, z, m) =>
    near(x, z) && (onForecourt(x, z, m) || onBuilt(x, z, m)),

  replaces: (b) =>
    near(b.x, b.z) && (onForecourt(b.x, b.z) || onBuilt(b.x, b.z, 2)),

  colliders: (ground) => {
    const y = ground.height(PETROL.x, PETROL.z);
    const box = (
      [x0, x1, z0, z1]: readonly [number, number, number, number],
      h: number,
    ): StaticCollider => {
      const [x, z] = toWorld(PETROL, (x0 + x1) / 2, (z0 + z1) / 2);
      const [hx, hz] = [(x1 - x0) / 2, (z1 - z0) / 2];
      return {
        kind: 'box',
        x,
        z,
        y: y - 0.5,
        h: h + 0.5,
        hx,
        hz,
        rot: -PETROL.yaw,
        r: Math.hypot(hx, hz),
      };
    };
    return [
      box(KIOSK, 4),
      box(SHED, 3),
      // the pump islands, and their columns up to the canopy
      ...ISLANDS.map((z) => box([-2, 2, z - 0.35, z + 0.35], 1.8)),
      ...ISLANDS.flatMap((lz) =>
        COLUMNS.map((lx): StaticCollider => {
          const [x, z] = toWorld(PETROL, lx, lz);
          return { kind: 'cylinder', x, z, y: y - 0.5, r: 0.2, h: 5.6 };
        }),
      ),
    ];
  },

  instances: () => [],

  build: buildPetrol,
};
