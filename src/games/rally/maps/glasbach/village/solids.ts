import type { HouseSpec } from './models';
import { HOUSES } from './models';

/**
 * The village's buildings from lod2.json, with what each one is (house, garage, shed, open canopy) and the few helpers
 * the landmark and the geometry share. Pure data (runs in node).
 */

/** [x, z, y] in the game's world frame. */
export type Point = number[];

export interface Lod2 {
  /** Stable key: the state model's building id, `.part` for its parts (models.ts). */
  id: string;
  gid: string;
  fn: string | null;
  x: number;
  z: number;
  ground: number[][];
  walls: Point[][];
  roofs: Point[][];
  /** Which way each wall looks (plan normal); undefined = away from the footprint. */
  facing?: number[][];
  /** The roof's outline, where it stands well out past the walls. */
  eaves?: number[][];
  dormers?: Dormer[];
  /** x, z, top (y), size along and across the ridge, the ridge's angle; undefined where the scan does not tell. */
  chimneys?: number[][];
}

/** A dormer: its roof planes, its front and its two side walls. */
export interface Dormer {
  roofs: Point[][];
  front: Point[];
  cheeks: Point[][];
}

/** A house's roof as the laser scan shows it (roofs.json, scripts/realmap/village_roofs.py), over the LoD2's. */
export interface Measured {
  ground?: number[][];
  walls?: Point[][];
  roofs?: Point[][];
  facing?: number[][];
  eaves?: number[][];
  dormers?: Dormer[];
  chimneys?: number[][];
  /** Other LoD2 parts under this roof. */
  over?: string[];
}

/** A small outbuilding with no state model: a shed on the footprint of the box it replaces. */
export interface Outbuilding {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  angle: number;
}

export type Kind = 'house' | 'annex' | 'garage' | 'shed' | 'canopy';

export interface Solid {
  b: Lod2;
  kind: Kind;
  spec: HouseSpec;
  /** Wall foot and highest point (y). */
  base: number;
  top: number;
  /** The lowest eaves (y). */
  eave: number;
  area: number;
  /** World box of the footprint: x0, z0, x1, z1. */
  box: [number, number, number, number];
}

export function areaOf(ring: number[][]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    a += x0 * z1 - x1 * z0;
  }
  return Math.abs(a) / 2;
}

export function inRing(ring: number[][], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax))
      inside = !inside;
  }
  return inside;
}

/** Distance from (x, z) to the ring's edge. */
export function toRing(ring: number[][], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax;
    const dz = bz - az;
    const l = dx * dx + dz * dz;
    const t = l
      ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l))
      : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/**
 * The buildings worth drawing, with their measured roofs: the state's slivers, masts and zero-height parts are left out.
 */
export function solidsOf(
  lod2: Lod2[],
  measured: Record<string, Measured>,
): Solid[] {
  const under = new Set(Object.values(measured).flatMap((m) => m.over ?? []));
  const list = lod2
    .filter((b) => !under.has(b.id))
    .map((b): Lod2 => ({ ...b, ...measured[b.id] }));
  const home = new Set(
    list.filter((b) => b.fn === '31001_1000').map((b) => b.gid),
  );
  // What the hand specs say about one part holds for the building's other parts (colours, roof).
  const shared = new Map<string, HouseSpec>();
  for (const b of list) {
    const s = HOUSES[b.id];
    if (s && !shared.has(b.gid))
      shared.set(b.gid, { wall: s.wall, roof: s.roof, plinth: s.plinth });
  }
  const out: Solid[] = [];
  for (const b of list) {
    const ys = [...b.walls, ...b.roofs].flat().map((p) => p[2]);
    const base = Math.min(...ys);
    const top = Math.max(...ys);
    const area = areaOf(b.ground);
    if (area < 4 || top - base < 1.2) continue;
    const spec = { ...shared.get(b.gid), ...HOUSES[b.id] };
    const pitched = b.roofs.some((r) => {
      const h = r.map((p) => p[2]);
      return Math.max(...h) - Math.min(...h) > 0.6;
    });
    const kind: Kind =
      b.fn === '51009_1610'
        ? 'canopy'
        : (spec.kind ??
          (b.fn === '31001_2463'
            ? 'garage'
            : home.has(b.gid)
              ? top - base < 3.6 && area < 30
                ? 'annex'
                : 'house'
              : pitched && top - base >= 4 && area >= 45
                ? 'house'
                : 'shed'));
    const xs = b.ground.map((p) => p[0]);
    const zs = b.ground.map((p) => p[1]);
    out.push({
      b,
      kind,
      spec,
      base,
      top: spec.flat ? base + spec.flat : top,
      eave: Math.min(...b.roofs.flat().map((p) => p[2])),
      area,
      box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)],
    });
  }
  return out;
}

/** The footprint as an oriented box along its longest edge: centre, half sizes and angle (+X towards +Z). */
export function boxOf(ring: number[][]): {
  x: number;
  z: number;
  hx: number;
  hz: number;
  angle: number;
} {
  let angle = 0;
  let longest = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const l = Math.hypot(bx - ax, bz - az);
    if (l > longest) {
      longest = l;
      angle = Math.atan2(bz - az, bx - ax);
    }
  }
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const us = ring.map(([x, z]) => x * c + z * s);
  const vs = ring.map(([x, z]) => -x * s + z * c);
  const u = (Math.min(...us) + Math.max(...us)) / 2;
  const v = (Math.min(...vs) + Math.max(...vs)) / 2;
  return {
    x: u * c - v * s,
    z: u * s + v * c,
    hx: (Math.max(...us) - Math.min(...us)) / 2,
    hz: (Math.max(...vs) - Math.min(...vs)) / 2,
    angle,
  };
}
