import { Matrix4, Vector3 } from 'three';
import { canopyOf } from '../../world/aerial-trees';
import type { World } from '../../world/world';
import { around, rayBox, type Thing, thingsIn } from './things';

/**
 * What is under a pin on a picture. Each picture from the tour / verify scripts carries its cameras (`<picture>.pins.json`);
 * a note from the map viewer carries its ray. The ray is met with the ground and every thing's box (the command also
 * with the hand-built landmarks' triangles, origins.ts).
 */

export interface PinTile {
  /** Where the view sits on the picture: x, y, width, height in 0..1. */
  rect: [number, number, number, number];
  label?: string;
  /** The camera's world matrix, vertical fov (deg) and aspect. */
  matrix: number[];
  fov: number;
  aspect: number;
}
export interface Pins {
  stage: string;
  season?: string;
  tiles: PinTile[];
}

export interface Ray {
  o: Vector3;
  d: Vector3;
}

/** The ray through the point (x, y in 0..1 of the whole picture), and the view it falls in. */
export function pinRay(
  pins: Pins,
  x: number,
  y: number,
): { ray: Ray; tile: PinTile } | undefined {
  const tile = pins.tiles.find(
    ({ rect: [l, t, w, h] }) => x >= l && x <= l + w && y >= t && y <= t + h,
  );
  if (!tile) return undefined;
  const [l, t, w, h] = tile.rect;
  const tan = Math.tan((tile.fov * Math.PI) / 360);
  const m = new Matrix4().fromArray(tile.matrix);
  const o = new Vector3().setFromMatrixPosition(m);
  const d = new Vector3(
    (((x - l) / w) * 2 - 1) * tan * tile.aspect,
    (1 - ((y - t) / h) * 2) * tan,
    -1,
  )
    .transformDirection(m)
    .normalize();
  return { ray: { o, d }, tile };
}

export interface Hit {
  dist: number;
  point: Vector3;
  thing?: Thing;
}

/** The distance to the ground along the ray (the drawn land), up to `far` m. */
export function groundAt(world: World, { o, d }: Ray, far = 800): number {
  const p = new Vector3();
  let prev = 0;
  for (let t = 0.5; t < far; t += 0.5) {
    p.copy(o).addScaledVector(d, t);
    if (p.y < world.heightAt(p.x, p.z)) return (prev + t) / 2;
    prev = t;
  }
  return far;
}

/** Everything round a ray, from the camera to where it meets the ground (at most 400 m out). */
export function thingsAlong(
  world: World,
  ray: Ray,
  src?: (o: object) => string | undefined,
): Thing[] {
  const far = Math.min(groundAt(world, ray), 400);
  const areas = [];
  for (let d = 0; d < far + 50; d += 50) {
    const p = ray.o.clone().addScaledVector(ray.d, Math.min(d, far));
    areas.push(around(p.x, p.z, 40));
  }
  return thingsIn(world, areas, src);
}

/** What the ray meets first: a thing, and the ground behind it. */
export function pick(
  world: World,
  things: readonly Thing[],
  ray: Ray,
): { thing?: Hit; ground: Vector3 } {
  const land = groundAt(world, ray);
  let thing: Hit | undefined;
  for (const t of things) {
    // (a box's foot can be a little under the drawn ground)
    const dist = rayBox(ray.o, ray.d, t);
    if (dist === undefined || dist > land + 0.6) continue;
    if (!thing || dist < thing.dist)
      thing = {
        dist,
        point: ray.o.clone().addScaledVector(ray.d, dist),
        thing: t,
      };
  }
  return { thing, ground: ray.o.clone().addScaledVector(ray.d, land) };
}

/**
 * The first tree whose crown the ray goes through within `far` m. A tree's box is its trunk, so a pin on leaves would
 * name only what stands behind them; a crown is loose, so both are worth naming.
 */
export function crownOn(
  things: readonly Thing[],
  { o, d }: Ray,
  far: number,
): Hit | undefined {
  let best: Hit | undefined;
  for (const t of things) {
    if (t.group !== 'tree' || !t.instance) continue;
    const c = canopyOf(t.instance.asset, t.instance.variant);
    const k = t.instance.scale;
    const [r, ry] = [c.radius * k, c.ry * k];
    // (an ellipsoid round the crown's middle, squeezed to a unit ball)
    const p = [
      (o.x - t.x) / r,
      (o.y - t.instance.y - c.height * k) / ry,
      (o.z - t.z) / r,
    ];
    const v = [d.x / r, d.y / ry, d.z / r];
    const a = v[0] ** 2 + v[1] ** 2 + v[2] ** 2;
    const b = p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
    const e = p[0] ** 2 + p[1] ** 2 + p[2] ** 2 - 1;
    const q = b * b - a * e;
    if (q < 0) continue;
    const dist = (-b - Math.sqrt(q)) / a;
    // (standing in it, it is round the camera, not under the pin)
    if (dist <= 0 || dist > far || (best && dist >= best.dist)) continue;
    best = { dist, point: o.clone().addScaledVector(d, dist), thing: t };
  }
  return best;
}
