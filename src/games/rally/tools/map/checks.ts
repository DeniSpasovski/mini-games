import { Vector3 } from 'three';
import { SURFACES } from '../../physics/surfaces';
import type { GroundSample } from '../../physics/types';
import type { World } from '../../world/world';
import { laidGround } from './laid';
import {
  alongOf,
  baseCorners,
  distanceTo,
  placedBy,
  type Thing,
} from './things';

/**
 * Placement checks over `things.ts`: what a player would see standing wrong. Something on wheels or a prop in the air or
 * sunk, a fence or wall ending in the open, a fence standing on the middle of a paved area, maize on grass, two solid
 * things inside each other. Each is a thing to look at, not a proven fault: a gap may be a gate.
 */

export type IssueType =
  | 'floating'
  | 'sunk'
  | 'open fence end'
  | 'fence across paving'
  | 'crop on grass'
  | 'overlap';

export interface Issue {
  type: IssueType;
  x: number;
  z: number;
  along?: number;
  off?: number;
  text: string;
  /** How bad: m off the ground, m of gap, m of overlap. Sorts within a type. */
  size: number;
  thing: Thing;
  /** How many of the same kind stand within a few metres. */
  count: number;
}

/** Further than this from the stage road's middle nobody sees it close (m); a fence's end, nearer still. */
const SEEN = 45;
const SEEN_END = 30;
const PAVED = new Set(['tarmac', 'asphalt_city', 'concrete']);

const sample: GroundSample = {
  height: 0,
  normal: new Vector3(),
  surface: SURFACES.grass,
};

/**
 * Give `placementIssues` the things this much further out than the finds you keep (m): at the edge of the list a fence
 * would end in the open only because its neighbour is not on it.
 */
export const BESIDE = 15;

/** Cells of the things, to find neighbours. */
function near(things: readonly Thing[], cell = 8) {
  const cells = new Map<string, Thing[]>();
  for (const t of things) {
    const r = Math.hypot(t.hx, t.hz);
    for (let i = Math.floor((t.x - r) / cell); i * cell <= t.x + r; i++)
      for (let j = Math.floor((t.z - r) / cell); j * cell <= t.z + r; j++) {
        const k = `${i},${j}`;
        let list = cells.get(k);
        if (!list) cells.set(k, (list = []));
        list.push(t);
      }
  }
  return (x: number, z: number, r: number): Set<Thing> => {
    const out = new Set<Thing>();
    for (let i = Math.floor((x - r) / cell); i * cell <= x + r; i++)
      for (let j = Math.floor((z - r) / cell); j * cell <= z + r; j++)
        for (const t of cells.get(`${i},${j}`) ?? []) out.add(t);
    return out;
  };
}

/** A box's four corners on the ground, its sides pulled in by `inset` m. */
function footprint(t: Thing, inset: number): [number, number][] {
  const c = Math.cos(t.rot);
  const s = Math.sin(t.rot);
  const hx = Math.max(0.02, t.hx - inset);
  const hz = Math.max(0.02, t.hz - inset);
  return [
    [-hx, -hz],
    [hx, -hz],
    [hx, hz],
    [-hx, hz],
  ].map(([u, v]) => [t.x + u * c + v * s, t.z - u * s + v * c]);
}

/** How deep two boxes reach into each other on the ground (m, the shallowest way out), 0 apart. */
export function overlapDepth(a: Thing, b: Thing, inset = 0.1): number {
  const pa = footprint(a, inset);
  const pb = footprint(b, inset);
  let depth = Infinity;
  for (const rot of [a.rot, a.rot + Math.PI / 2, b.rot, b.rot + Math.PI / 2]) {
    const ax = Math.cos(rot);
    const az = -Math.sin(rot);
    const span = (p: [number, number][]) => {
      const d = p.map(([x, z]) => x * ax + z * az);
      return [Math.min(...d), Math.max(...d)];
    };
    const [a0, a1] = span(pa);
    const [b0, b1] = span(pb);
    const o = Math.min(a1, b1) - Math.max(a0, b0);
    if (o <= 0) return 0;
    depth = Math.min(depth, o);
  }
  return depth;
}

export function placementIssues(world: World, things: Thing[]): Issue[] {
  const out: Issue[] = [];
  const at = near(things);
  const where = alongOf(world);
  const issue = (
    type: IssueType,
    thing: Thing,
    size: number,
    text: string,
    x = thing.x,
    z = thing.z,
  ) => {
    const w = where(x, z);
    if (!w || Math.abs(w.off) > SEEN) return;
    out.push({ type, x, z, ...w, text, size, thing, count: 1 });
  };
  const ground = (x: number, z: number, fromY: number): GroundSample =>
    world.sampleGround(x, z, sample, fromY);
  // (a landmark's flat paving is only its physics surface where it lifts the ground: asked for itself too)
  const paved = (x: number, z: number, fromY: number): boolean =>
    PAVED.has(ground(x, z, fromY).surface.id) ||
    world.landmarks.some((l) => PAVED.has(l.surfaceAt?.(x, z) ?? ''));

  const splat = [0, 0, 0, 0];
  for (const t of things) {
    const i = t.instance;
    // --- in the air / sunk -----------------------------------------------------------------------
    if (i && (t.group === 'vehicle' || t.group === 'prop')) {
      const corners = baseCorners(i);
      if (corners) {
        const gaps = corners.map(
          (p: Vector3) => p.y - ground(p.x, p.z, p.y + 1.2).height,
        );
        const hi = Math.max(...gaps);
        const lo = Math.min(...gaps);
        const vehicle = t.group === 'vehicle';
        const up = vehicle ? hi > 0.16 : lo > 0.1;
        const down = vehicle ? lo < -0.18 : hi < -0.22;
        // (a thing on a table, a trailer or a roof stands on that)
        const held =
          up &&
          [...at(t.x, t.z, 1)].some(
            (o) =>
              o !== t &&
              distanceTo(o, t.x, t.z) === 0 &&
              o.top > t.y - 0.25 &&
              o.y < t.y - 0.1,
          );
        if (up && !held)
          issue(
            'floating',
            t,
            vehicle ? hi : lo,
            `${t.name}: ${vehicle ? 'a corner' : 'all of it'} ${((vehicle ? hi : lo) * 100).toFixed(0)} cm in the air`,
          );
        else if (down)
          issue(
            'sunk',
            t,
            -(vehicle ? lo : hi),
            `${t.name}: ${vehicle ? 'a corner' : 'all of it'} ${(-(vehicle ? lo : hi) * 100).toFixed(0)} cm in the ground`,
          );
      }
    }
    // --- crops -----------------------------------------------------------------------------------
    if (t.group === 'crop' && /corn|cabbage/.test(t.name)) {
      if (world.gen.cropAt(t.x, t.z) === undefined) {
        world.heightfield.splatAt(t.x, t.z, splat);
        // ([grass, dirt, rock, gravel]; a dug bed is marked with more than 1 in all)
        if (splat[0] > 0.7 && !laidGround(world)(t.x, t.z))
          issue(
            'crop on grass',
            t,
            splat[0],
            `${t.name} on ground that is ${(splat[0] * 100).toFixed(0)}% grass`,
          );
      }
    }
    // --- fences ----------------------------------------------------------------------------------
    if (t.group === 'fence' && !/tape/.test(t.name) && t.hx >= 0.5) {
      const c = Math.cos(t.rot);
      const s = Math.sin(t.rot);
      for (const end of [-1, 1]) {
        const x = t.x + end * t.hx * c;
        const z = t.z - end * t.hx * s;
        let gap = Infinity;
        for (const o of at(x, z, 8)) {
          if (o === t || o.group === 'person' || o.group === 'crop') continue;
          // (a tree's trunk does not close a fence, a hedge does)
          if (o.group === 'tree' || o.group === 'rock') continue;
          gap = Math.min(gap, distanceTo(o, x, z));
        }
        if (gap <= 0.8) continue;
        // (an end at a paved drive or a road is a way in)
        const way = [-1.2, 0, 1.2].some((d) =>
          paved(x + end * c * d, z - end * s * d, t.top + 1),
        );
        if (way || Math.abs(where(x, z)?.off ?? Infinity) > SEEN_END) continue;
        issue(
          'open fence end',
          t,
          Math.min(gap, 8),
          gap > 8
            ? `${t.name} ends with nothing within 8 m`
            : `${t.name} stops ${gap.toFixed(1)} m short of the next thing`,
          x,
          z,
        );
      }
      let across = 0;
      let ax = 0;
      let az = 0;
      for (let u = -t.hx + 0.25; u < t.hx; u += 0.5) {
        const x = t.x + u * c;
        const z = t.z - u * s;
        if (
          [-1, 1].every((side) =>
            paved(x + side * s * 1.1, z + side * c * 1.1, t.y + 1),
          )
        ) {
          across += 0.5;
          ax = x;
          az = z;
        }
      }
      if (across >= 1)
        issue(
          'fence across paving',
          t,
          across,
          `${t.name}: paved on both sides for ${across.toFixed(1)} m`,
          ax,
          az,
        );
    }
  }

  // --- overlaps ----------------------------------------------------------------------------------
  const solid = new Set(['vehicle', 'prop', 'fence', 'building', 'solid']);
  const order = new Map(things.map((t, n) => [t, n]));
  const seen = new Set<string>();
  things.forEach((a, n) => {
    if (a.group !== 'vehicle' && a.group !== 'prop' && a.group !== 'crop')
      return;
    for (const b of at(a.x, a.z, Math.hypot(a.hx, a.hz))) {
      if (b === a || !solid.has(b.group)) continue;
      if (a.group === 'crop' && b.group === 'prop') continue;
      const m = order.get(b)!;
      const k = n < m ? `${n}:${m}` : `${m}:${n}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (a.y > b.top - 0.15 || b.y > a.top - 0.15) continue;
      const depth = overlapDepth(a, b);
      if (depth > (a.group === 'crop' ? 0.5 : 0.25))
        issue(
          'overlap',
          a,
          depth,
          `${a.name} ${depth.toFixed(2)} m into ${b.name}`,
        );
    }
  });

  return group(out);
}

/** Come in rows: a bed, a run of wall. */
const LONG = new Set<IssueType>(['crop on grass', 'fence across paving']);

/** One line for the same thing several times over within a few metres. */
function group(issues: Issue[]): Issue[] {
  issues.sort((a, b) => b.size - a.size);
  const out: Issue[] = [];
  for (const i of issues) {
    const same = out.find(
      (o) =>
        o.type === i.type &&
        o.thing.name === i.thing.name &&
        Math.hypot(o.x - i.x, o.z - i.z) < (LONG.has(i.type) ? 20 : 4),
    );
    if (same) same.count++;
    else out.push(i);
  }
  return out.sort((a, b) => (a.along ?? 0) - (b.along ?? 0));
}

export function describeIssue(i: Issue): string {
  const side = `${Math.abs(i.off!).toFixed(1)} m ${i.off! >= 0 ? 'left' : 'right'}`;
  const many = i.count > 1 ? ` (x${i.count})` : '';
  return `${i.along!.toFixed(0).padStart(5)} m ${side.padEnd(11)} ${i.type.padEnd(19)} ${i.text}${many}  (x ${i.x.toFixed(1)}, z ${i.z.toFixed(1)})  [${placedBy(i.thing)}]`;
}
