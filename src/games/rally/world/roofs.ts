import { MathUtils } from 'three';
import type { DryZone } from '../engine/world-shading';
import { tunnelRoofs } from './v2/mesh';
import type { World } from './world';

/**
 * The roofed stretches (engine/world-shading.ts `setDryZones`): no rain falls there. The stage road's tunnels (the slab
 * over it, dry below the slab - still lit: a zone covers the stage carriageway only, the other one under the same roof
 * would stay lit) and the ground under its bridge decks (dry below the deck), and on a road-network map every bore, dark
 * inside too (world/v2/mesh-tunnels.ts `tunnelRoofs`). Capsules ~12 m long.
 */
export function roofZones(world: World): DryZone[] {
  const out: DryZone[] = [];
  const STEP = 12;
  const stretch = (
    from: number,
    to: number,
    roof: (along: number) => number,
    widen: number,
  ) => {
    for (let d = from; d < to; d += STEP) {
      const a = world.road.at(d);
      const b = world.road.at(Math.min(to, d + STEP));
      out.push({
        ax: a.x,
        az: a.z,
        bx: b.x,
        bz: b.z,
        radius: Math.max(a.halfWidth, b.halfWidth) + widen,
        top: roof(d),
      });
    }
  };
  for (const p of world.gen.portals.list) {
    const rows = p.rows;
    stretch(
      p.from,
      p.to,
      (d) => {
        const i = Math.min(
          rows.length - 1,
          Math.max(
            0,
            Math.round(((d - p.from) / (p.to - p.from)) * (rows.length - 1)),
          ),
        );
        return rows[i].top - 0.3;
      },
      1.5,
    );
  }
  for (const sp of world.road.bridges)
    stretch(sp.from, sp.to, (d) => world.road.at(d).y - 0.4, 0.5);
  if (world.gen.net) out.push(...tunnelRoofs(world.gen.net));
  return out;
}

/** Side (m) of the cells the zones are looked up by. */
const CELL = 32;

/** Which ground is under a roof: what the picture shows dry (`wsDryAt`), asked by the wheels. */
export class Roofs {
  private readonly cells = new Map<string, DryZone[]>();

  constructor(readonly zones: readonly DryZone[]) {
    for (const q of zones) {
      const lo = (a: number, b: number) =>
        Math.floor((Math.min(a, b) - q.radius) / CELL);
      const hi = (a: number, b: number) =>
        Math.floor((Math.max(a, b) + q.radius) / CELL);
      for (let i = lo(q.ax, q.bx); i <= hi(q.ax, q.bx); i++)
        for (let j = lo(q.az, q.bz); j <= hi(q.az, q.bz); j++) {
          const key = `${i},${j}`;
          const list = this.cells.get(key);
          if (list) list.push(q);
          else this.cells.set(key, [q]);
        }
    }
  }

  /** 1 under a roof, 0 out in the rain, soft over the last metre. */
  at(x: number, y: number, z: number): number {
    if (!this.cells.size) return 0;
    const list = this.cells.get(
      `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`,
    );
    let dry = 0;
    for (const q of list ?? []) {
      if (y >= q.top) continue;
      const ux = q.bx - q.ax;
      const uz = q.bz - q.az;
      const t = MathUtils.clamp(
        ((x - q.ax) * ux + (z - q.az) * uz) / Math.max(ux * ux + uz * uz, 1e-4),
        0,
        1,
      );
      const d = Math.hypot(x - q.ax - ux * t, z - q.az - uz * t);
      dry = Math.max(dry, 1 - MathUtils.smoothstep(d, q.radius - 1, q.radius));
    }
    return dry;
  }
}
