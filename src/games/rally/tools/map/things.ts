import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { getAsset } from '../../assets/library';
import { getAssetMeta, hasAsset } from '../../assets/catalog';
import type { StaticCollider } from '../../physics/types';
import { buildingCollider } from '../../world/buildings';
import { collidersOf, type ScatterInstance } from '../../world/scatter';
import type { World } from '../../world/world';

/**
 * Everything standing on a map, as one list: each tree, prop, parked car, fence panel, building and landmark solid with
 * its footprint and where it is along the stage. What the map viewer's pins and the map tool (`scripts/rally/map.mjs`)
 * name and check. Pure apart from the asset geometry (for footprints); grass carpets are not listed.
 */

export type Group =
  | 'tree'
  | 'bush'
  | 'crop'
  | 'rock'
  | 'person'
  | 'vehicle'
  | 'fence'
  | 'barrier'
  | 'building'
  | 'sign'
  | 'prop'
  | 'solid';

/** A box on the ground: centre, half sizes and yaw (local +X = (cos rot, -sin rot) on x, z, as colliders). */
export interface Box {
  x: number;
  z: number;
  hx: number;
  hz: number;
  rot: number;
  /** Its foot and top (m). */
  y: number;
  top: number;
}

export interface Thing extends Box {
  group: Group;
  /** The asset id, `building #12`, or the landmark its solid belongs to. */
  name: string;
  /** What put it there: `map`, `placed`, `scatter`, `landmark <id>`. */
  from: string;
  /** The line of source that made it (map tool only, origins.ts). */
  src?: string;
  /** Distance along the stage road (m), side (+ left) and offset from its middle line; unset far from it. */
  along?: number;
  off?: number;
  instance?: ScatterInstance;
}

const VEHICLE =
  /(_car|^taxi|truck|ambulance|service_(semi|tow|van)|car_trailer|^pickup|fuel_trailer|forklift)$|_truck_/;
const FENCE = /fence|^tape_span/;

export function groupOfAsset(id: string, tree: boolean): Group {
  if (/bush|lilac|shrub/.test(id)) return 'bush';
  if (tree) return 'tree';
  if (/^(corn|dry_corn|wheat|green_wheat|vine|cabbage)/.test(id)) return 'crop';
  if (/reeds|cattails|weeds|fern|grass/.test(id)) return 'bush';
  if (/^rock|rubble|spoil/.test(id)) return 'rock';
  if (/spectator|mechanic|crew|driver|marshal|photographer|visitor/.test(id))
    return 'person';
  if (VEHICLE.test(id)) return 'vehicle';
  if (/barrier|guard_rail|concrete_block|delineator|sand_/.test(id))
    return 'barrier';
  if (FENCE.test(id)) return 'fence';
  if (/^house_(pitched|stone)|^building_|office_container/.test(id))
    return 'building';
  if (/sign|post|lamp|pole|mast|pylon|chevron|board|lights|flag/.test(id))
    return 'sign';
  return 'prop';
}

interface Bounds {
  min: Vector3;
  max: Vector3;
}
const boundsCache = new Map<string, Bounds | null>();
/** Assets whose geometry could not be built here (their footprints are guesses), with why. */
export const unbuilt = new Map<string, string>();

/** The asset's own box (its nearest LOD), or null when it cannot be built here. */
export function assetBounds(id: string, variant: number): Bounds | null {
  const k = `${id}:${variant}`;
  let b = boundsCache.get(k);
  if (b !== undefined) return b;
  b = null;
  try {
    if (hasAsset(id))
      for (const part of getAsset(id, variant, 0).parts) {
        part.geometry.computeBoundingBox();
        const bb = part.geometry.boundingBox!;
        b ??= { min: bb.min.clone(), max: bb.max.clone() };
        b.min.min(bb.min);
        b.max.max(bb.max);
      }
  } catch (err) {
    // (a model that loads from a file: its colliders stand for it)
    unbuilt.set(id, String(err));
    b = null;
  }
  boundsCache.set(k, b);
  return b;
}

const _e = new Euler();
const _q = new Quaternion();
const _m = new Matrix4();
const _p = new Vector3();
const _s = new Vector3();

/** An instance's model matrix, as the streamer draws it. */
export function matrixOf(i: ScatterInstance): Matrix4 {
  _e.set(i.tiltX, i.rotY, i.tiltZ, 'YXZ');
  _q.setFromEuler(_e);
  _p.set(i.x, i.y, i.z);
  _s.set(i.scale * (i.sx ?? 1), i.scale * (i.sy ?? 1), i.scale * (i.sz ?? 1));
  return _m.compose(_p, _q, _s);
}

/** The four corners of its base, in the world (tilted as it is drawn). */
export function baseCorners(i: ScatterInstance): Vector3[] | undefined {
  const b = assetBounds(i.asset, i.variant);
  if (!b) return undefined;
  const m = matrixOf(i);
  // (a model reaching below its origin has a foundation there: its foot is the origin)
  const foot = b.min.y < -0.03 ? 0 : b.min.y;
  return [
    [b.min.x, b.min.z],
    [b.max.x, b.min.z],
    [b.max.x, b.max.z],
    [b.min.x, b.max.z],
  ].map(([x, z]) => new Vector3(x, foot, z).applyMatrix4(m));
}

function boxOfInstance(i: ScatterInstance): Box {
  const meta = hasAsset(i.asset) ? getAssetMeta(i.asset) : undefined;
  const b = i.tree ? null : assetBounds(i.asset, i.variant);
  if (b) {
    const sx = i.scale * (i.sx ?? 1);
    const sy = i.scale * (i.sy ?? 1);
    const sz = i.scale * (i.sz ?? 1);
    const cx = ((b.min.x + b.max.x) / 2) * sx;
    const cz = ((b.min.z + b.max.z) / 2) * sz;
    const c = Math.cos(i.rotY);
    const s = Math.sin(i.rotY);
    return {
      x: i.x + cx * c + cz * s,
      z: i.z - cx * s + cz * c,
      hx: ((b.max.x - b.min.x) / 2) * sx,
      hz: ((b.max.z - b.min.z) / 2) * sz,
      rot: i.rotY,
      y: i.y + b.min.y * sy,
      top: i.y + b.max.y * sy,
    };
  }
  // A tree (or a model not built here): its trunk, or a guess.
  const col = hasAsset(i.asset) || i.tree ? collidersOf(i)[0] : undefined;
  const r = col?.r ?? 0.4 * i.scale;
  const h = meta?.colliders?.[0]?.h ?? (i.tree ? 8 : 1.5) * i.scale;
  return { x: i.x, z: i.z, hx: r, hz: r, rot: 0, y: i.y, top: i.y + h };
}

export const boxOfCollider = (c: StaticCollider): Box => ({
  x: c.x,
  z: c.z,
  hx: c.kind === 'box' ? (c.hx ?? c.r) : c.r,
  hz: c.kind === 'box' ? (c.hz ?? c.r) : c.r,
  rot: c.kind === 'box' ? (c.rot ?? 0) : 0,
  y: c.y,
  top: c.y + c.h,
});

type Along = (
  x: number,
  z: number,
) => { along: number; off: number } | undefined;
const alongs = new WeakMap<World, Map<number, Along>>();

/** Where (x, z) is along the stage road: the nearest point of it within `reach` m. */
export function alongOf(world: World, reach = 60): Along {
  let known = alongs.get(world);
  if (!known) alongs.set(world, (known = new Map()));
  let along = known.get(reach);
  if (!along) known.set(reach, (along = makeAlong(world, reach)));
  return along;
}

function makeAlong(world: World, reach: number): Along {
  const cells = new Map<string, number[]>();
  const road = world.stageRoad;
  for (let d = 0; d <= road.length; d += 2) {
    const s = road.at(d);
    const k = `${Math.floor(s.x / reach)},${Math.floor(s.z / reach)}`;
    let list = cells.get(k);
    if (!list) cells.set(k, (list = []));
    list.push(d);
  }
  return (x, z) => {
    const cx = Math.floor(x / reach);
    const cz = Math.floor(z / reach);
    let best = -1;
    let bd = reach * reach;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const d of cells.get(`${cx + i},${cz + j}`) ?? []) {
          const s = road.at(d);
          const q = (s.x - x) ** 2 + (s.z - z) ** 2;
          if (q < bd) {
            bd = q;
            best = d;
          }
        }
    if (best < 0) return undefined;
    // (from the sample to the point of the road beside it)
    const s = road.at(best);
    const ahead = (x - s.x) * s.tx + (z - s.z) * s.tz;
    return {
      along: Math.min(
        road.length,
        Math.max(0, best + Math.max(-1, Math.min(1, ahead))),
      ),
      off: (x - s.x) * s.tz - (z - s.z) * s.tx,
    };
  };
}

const planted = new WeakMap<World, Map<string, string>>();
const spot = (i: ScatterInstance) =>
  `${i.asset}|${i.x.toFixed(2)}|${i.z.toFixed(2)}`;

/** The landmark that places an instance (its parked cars, trees, posts), if one does. */
function landmarkOf(world: World, i: ScatterInstance): string | undefined {
  let by = planted.get(world);
  if (!by) {
    planted.set(world, (by = new Map()));
    for (const l of world.landmarks)
      for (const p of l.instances(world.analytic)) by.set(spot(p), l.id);
  }
  return by.get(spot(i));
}

export interface Area {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Boxes along the stage road from `from` to `to` (m), `margin` m to each side: what `thingsIn` looks through. */
export function stageAreas(
  world: World,
  from = 0,
  to = world.stageRoad.length,
  margin = 30,
): Area[] {
  const out: Area[] = [];
  const end = Math.min(to, world.stageRoad.length);
  for (let a = Math.max(0, from); a < end; a += 40) {
    const box: Area = {
      minX: Infinity,
      maxX: -Infinity,
      minZ: Infinity,
      maxZ: -Infinity,
    };
    for (let d = a; d <= Math.min(end, a + 40); d += 10) {
      const s = world.stageRoad.at(d);
      box.minX = Math.min(box.minX, s.x - margin);
      box.maxX = Math.max(box.maxX, s.x + margin);
      box.minZ = Math.min(box.minZ, s.z - margin);
      box.maxZ = Math.max(box.maxZ, s.z + margin);
    }
    out.push(box);
  }
  return out;
}

export const around = (x: number, z: number, r: number): Area => ({
  minX: x - r,
  maxX: x + r,
  minZ: z - r,
  maxZ: z + r,
});

/**
 * The things in `areas`. `tag` is told each thing's source object (instance, building or collider), for the source line
 * (origins.ts).
 */
export function thingsIn(
  world: World,
  areas: readonly Area[],
  tag?: (source: object) => string | undefined,
): Thing[] {
  const out: Thing[] = [];
  const where = alongOf(world);
  const add = (
    box: Box,
    group: Group,
    name: string,
    from: string,
    source: object,
    instance?: ScatterInstance,
  ) => {
    out.push({
      ...box,
      group,
      name,
      from,
      src: tag?.(source),
      instance,
      ...where(box.x, box.z),
    });
  };
  const fixed = new Set<ScatterInstance>(world.scatter.fixedInstances());
  const size = world.scatter.chunkSize;
  const inArea = (x: number, z: number) =>
    areas.some((a) => x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ);
  const chunks = new Map<string, [number, number]>();
  for (const a of areas)
    for (
      let cz = Math.floor(a.minZ / size);
      cz <= Math.floor(a.maxZ / size);
      cz++
    )
      for (
        let cx = Math.floor(a.minX / size);
        cx <= Math.floor(a.maxX / size);
        cx++
      )
        chunks.set(`${cx},${cz}`, [cx, cz]);
  for (const [cx, cz] of chunks.values())
    for (const i of world.scatter.chunk(cx, cz).instances) {
      // (a box building's windows and door are parts of it)
      if (!inArea(i.x, i.z) || /^house_(windows|door)$/.test(i.asset)) continue;
      const own = fixed.has(i) ? landmarkOf(world, i) : undefined;
      add(
        boxOfInstance(i),
        groupOfAsset(i.asset, !!i.tree),
        i.asset,
        own ? `landmark ${own}` : fixed.has(i) ? 'placed' : 'scatter',
        i,
        i,
      );
    }
  for (const b of world.buildings.buildings) {
    if (!inArea(b.x, b.z)) continue;
    const c = buildingCollider(b, world.analytic);
    add(
      { ...boxOfCollider(c), y: c.y, top: c.y + c.h },
      'building',
      `building #${b.id}`,
      b.source ?? 'map',
      b,
    );
  }
  for (const landmark of world.landmarks)
    for (const c of landmark.colliders(world.analytic)) {
      if (!inArea(c.x, c.z)) continue;
      const box = boxOfCollider(c);
      // A long thin box is a fence or a wall; the rest a house, a tank, a post.
      const thin = box.hz <= 0.35 && box.hx >= 0.6;
      add(
        box,
        thin ? 'fence' : 'solid',
        `${landmark.id} ${thin ? 'fence / wall' : 'solid'}`,
        `landmark ${landmark.id}`,
        c,
      );
    }
  return out;
}

/** Distance on the ground from (x, z) to a box (0 inside it). */
export function distanceTo(b: Box, x: number, z: number): number {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const dx = x - b.x;
  const dz = z - b.z;
  const u = dx * c - dz * s;
  const v = dx * s + dz * c;
  return Math.hypot(
    Math.max(0, Math.abs(u) - b.hx),
    Math.max(0, Math.abs(v) - b.hz),
  );
}

/** Where a ray (origin, unit direction) enters a box standing on the ground: the distance, or undefined. */
export function rayBox(o: Vector3, d: Vector3, b: Box): number | undefined {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const dx = o.x - b.x;
  const dz = o.z - b.z;
  // (a flat or thin box still has something to hit)
  const axes: [number, number, number][] = [
    [dx * c - dz * s, d.x * c - d.z * s, Math.max(b.hx, 0.08)],
    [dx * s + dz * c, d.x * s + d.z * c, Math.max(b.hz, 0.08)],
    [o.y - (b.y + b.top) / 2, d.y, Math.max((b.top - b.y) / 2, 0.08)],
  ];
  let near = 0;
  let far = Infinity;
  for (const [p, v, h] of axes) {
    if (Math.abs(v) < 1e-9) {
      if (Math.abs(p) > h) return undefined;
      continue;
    }
    const t1 = (-h - p) / v;
    const t2 = (h - p) / v;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
    if (near > far) return undefined;
  }
  return near;
}

/** What put it there: its landmark, and the line of source where that is known. */
export const placedBy = (t: Thing): string =>
  !t.src
    ? t.from
    : t.from.startsWith('landmark')
      ? `${t.from}, ${t.src}`
      : t.src;

/** "vodno 1234 m, 6.2 m left: street_car (placed)" */
export function describeThing(t: Thing): string {
  const at =
    t.along === undefined
      ? `x ${t.x.toFixed(1)}, z ${t.z.toFixed(1)}`
      : `${t.along.toFixed(0)} m, ${Math.abs(t.off!).toFixed(1)} m ${t.off! >= 0 ? 'left' : 'right'}`;
  return `${at}: ${t.name} (${placedBy(t)})`;
}
