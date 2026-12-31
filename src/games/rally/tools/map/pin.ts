import { Matrix4, Vector3 } from 'three';
import type { World } from '../../world/world';
import { kitTriangles } from './origins';
import { rayBox, type Thing } from './things';

/**
 * What is under a pin on a picture. Each picture from the tour / verify scripts carries its cameras (`<picture>.pins.json`);
 * a note from the map viewer carries its ray. The ray is met with the ground, every thing's box and the hand-built
 * landmarks' triangles.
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
  /** The source line of a hand-built triangle. */
  src?: string;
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

const e1 = new Vector3();
const e2 = new Vector3();
const h = new Vector3();
const s = new Vector3();
const q = new Vector3();

/** The nearest hand-built triangle the ray meets before `far`. */
function kitHit({ o, d }: Ray, far: number): Hit | undefined {
  let best = far;
  let src: (() => string) | undefined;
  for (const { p, src: from } of kitTriangles) {
    e1.set(p[3] - p[0], p[4] - p[1], p[5] - p[2]);
    e2.set(p[6] - p[0], p[7] - p[1], p[8] - p[2]);
    h.crossVectors(d, e2);
    const a = e1.dot(h);
    if (Math.abs(a) < 1e-9) continue;
    s.set(o.x - p[0], o.y - p[1], o.z - p[2]);
    const u = s.dot(h) / a;
    if (u < 0 || u > 1) continue;
    q.crossVectors(s, e1);
    const v = d.dot(q) / a;
    if (v < 0 || u + v > 1) continue;
    const t = e2.dot(q) / a;
    if (t > 0.2 && t < best) {
      best = t;
      src = from;
    }
  }
  return src
    ? { dist: best, point: o.clone().addScaledVector(d, best), src: src() }
    : undefined;
}

/** What the ray meets first: a thing, a hand-built surface and the ground behind them. */
export function pick(
  world: World,
  things: readonly Thing[],
  ray: Ray,
): { thing?: Hit; drawn?: Hit; ground: Vector3 } {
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
  return {
    thing,
    drawn: kitHit(ray, land + 0.6),
    ground: ray.o.clone().addScaledVector(ray.d, land),
  };
}
