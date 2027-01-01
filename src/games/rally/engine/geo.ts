import { BufferAttribute, BufferGeometry, Color } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Rng } from '../../../shared/rng';

/**
 * Geometry helpers for procedural assets. Convention: builders produce
 * NON-indexed geometries with position / normal / uv / color attributes so
 * any parts can be merged into a single draw call.
 */

/** Convert to non-indexed and paint a vertex colour (optionally jittered per vertex). */
export function paint(
  geo: BufferGeometry,
  color: Color | number | string,
  rng?: Rng,
  jitter = 0,
): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.getAttribute('uv')) {
    g.setAttribute(
      'uv',
      new BufferAttribute(
        new Float32Array(g.getAttribute('position').count * 2),
        2,
      ),
    );
  }
  const c = new Color(color);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const j = rng && jitter ? 1 + (rng.next() - 0.5) * 2 * jitter : 1;
    arr[i * 3] = c.r * j;
    arr[i * 3 + 1] = c.g * j;
    arr[i * 3 + 2] = c.b * j;
  }
  g.setAttribute('color', new BufferAttribute(arr, 3));
  return g;
}

/** Multiply vertex colours by f(position) - e.g. darken towards the ground for fake AO. */
export function shade(
  geo: BufferGeometry,
  f: (x: number, y: number, z: number) => number,
): BufferGeometry {
  const p = geo.getAttribute('position');
  const c = geo.getAttribute('color');
  for (let i = 0; i < p.count; i++) {
    const k = f(p.getX(i), p.getY(i), p.getZ(i));
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  return geo;
}

type Numbers = Float32Array | Uint32Array | Uint16Array | Uint8Array;

/**
 * A copy of a non-indexed geometry that keeps each corner several triangles have in common once, with an index: the same
 * triangles in the same order. Only corners equal in every value of every attribute are shared, so nothing moves.
 */
export function shareCorners(g: BufferGeometry): BufferGeometry {
  const from = Object.entries(g.attributes).map(([name, a]) => {
    const array = a.array as Numbers;
    // (+ 0: a minus zero is a zero)
    const bits =
      array instanceof Float32Array
        ? new Uint32Array(array.map((v) => v + 0).buffer)
        : array;
    return { name, array, bits, size: a.itemSize, normalized: a.normalized };
  });
  const count = g.getAttribute('position').count;
  const index = new Uint32Array(count);
  /** Which corner each kept one was. */
  const kept = new Uint32Array(count);
  let n = 0;
  // A hash table with open addressing: a slot holds the number of a kept corner + 1.
  let slots = 16;
  while (slots < count * 2) slots *= 2;
  const table = new Uint32Array(slots);
  const same = (a: number, b: number): boolean => {
    for (const { bits, size } of from)
      for (let k = 0; k < size; k++)
        if (bits[a * size + k] !== bits[b * size + k]) return false;
    return true;
  };
  for (let i = 0; i < count; i++) {
    let h = 0;
    for (const { bits, size } of from)
      for (let k = i * size; k < (i + 1) * size; k++) {
        h = Math.imul(h ^ bits[k], 0x9e3779b1);
        h ^= h >>> 15;
      }
    let at = h & (slots - 1);
    while (table[at] && !same(kept[table[at] - 1], i))
      at = (at + 1) & (slots - 1);
    if (!table[at]) {
      kept[n] = i;
      table[at] = ++n;
    }
    index[i] = table[at] - 1;
  }
  const out = new BufferGeometry();
  for (const { name, array, size, normalized } of from) {
    const to = new (array.constructor as Float32ArrayConstructor)(n * size);
    for (let i = 0; i < n; i++)
      for (let k = 0; k < size; k++)
        to[i * size + k] = array[kept[i] * size + k];
    out.setAttribute(name, new BufferAttribute(to, size, normalized));
  }
  out.setIndex(
    new BufferAttribute(n > 65535 ? index : new Uint16Array(index), 1),
  );
  out.boundingSphere = g.boundingSphere?.clone() ?? null;
  return out;
}

export function merge(parts: BufferGeometry[]): BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('mergeGeometries failed (attribute mismatch?)');
  for (const p of parts) p.dispose();
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Displace every vertex by f(x,y,z) -> offset along its direction from the origin (same pos => same offset, no cracks). */
export function displaceRadial(
  geo: BufferGeometry,
  f: (x: number, y: number, z: number) => number,
): BufferGeometry {
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const k = 1 + f(x, y, z) / len;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  p.needsUpdate = true;
  return geo;
}

/**
 * Point normals away from a vertical axis (+ an up bias). Gives foliage the
 * soft, volumetric shading of late-2000s games instead of faceted cones.
 */
export function foliageNormals(
  geo: BufferGeometry,
  cx: number,
  cz: number,
  upBias = 0.6,
): BufferGeometry {
  const p = geo.getAttribute('position');
  const n = geo.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const dx = p.getX(i) - cx;
    const dz = p.getZ(i) - cz;
    const l = Math.hypot(dx, upBias, dz) || 1;
    n.setXYZ(i, dx / l, upBias / l, dz / l);
  }
  n.needsUpdate = true;
  return geo;
}

/** Simple cylindrical UVs (u around Y, v = y * vScale). */
export function cylindricalUV(
  geo: BufferGeometry,
  vScale = 1,
  uScale = 1,
): BufferGeometry {
  const p = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getX(i), p.getZ(i));
    uv.setXY(i, ((a / (Math.PI * 2) + 0.5) * uScale) % 1e6, p.getY(i) * vScale);
  }
  uv.needsUpdate = true;
  return geo;
}

/** Planar UVs from world-ish XZ (or XY) for detail textures. */
export function planarUV(
  geo: BufferGeometry,
  scale = 1,
  plane: 'xz' | 'xy' = 'xy',
): BufferGeometry {
  const p = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    uv.setXY(
      i,
      (p.getX(i) + p.getZ(i) * (plane === 'xy' ? 0.7 : 0)) * scale,
      (plane === 'xy' ? p.getY(i) : p.getZ(i)) * scale,
    );
  }
  uv.needsUpdate = true;
  return geo;
}
