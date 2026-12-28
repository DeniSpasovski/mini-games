import { BufferAttribute, BufferGeometry } from 'three';

const cache = new WeakMap<BufferGeometry, BufferGeometry>();

/**
 * The same triangles with shared vertices and an index. Items are built as triangle soup (easy to check and
 * measure); drawn indexed, a vertex shared by neighbouring triangles is shaded once and stored once.
 */
export function weld(g: BufferGeometry): BufferGeometry {
  const hit = cache.get(g);
  if (hit) return hit;
  const names = Object.keys(g.attributes);
  const attrs = names.map((n) => g.getAttribute(n) as BufferAttribute);
  const count = g.getAttribute('position').count;
  const stride = attrs.reduce((sum, a) => sum + a.itemSize, 0);
  const rows = new Float32Array(count * stride);
  // the bits of the floats: equal vertices are copies of the same numbers
  const bits = new Int32Array(rows.buffer);
  let at = 0;
  for (const a of attrs) {
    const src = a.array as Float32Array;
    for (let i = 0; i < count; i++)
      for (let k = 0; k < a.itemSize; k++)
        rows[i * stride + at + k] = src[i * a.itemSize + k] + 0; // (+0: -0 is 0)
    at += a.itemSize;
  }
  let size = 16;
  while (size < count * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);
  const first = new Int32Array(count);
  const index = new Uint32Array(count);
  let unique = 0;
  for (let i = 0; i < count; i++) {
    let h = 0x811c9dc5;
    for (let k = 0; k < stride; k++)
      h = Math.imul(h ^ bits[i * stride + k], 0x01000193);
    let slot = (h ^ (h >>> 15)) & (size - 1);
    for (;;) {
      const v = table[slot];
      if (v < 0) {
        table[slot] = unique;
        first[unique] = i;
        index[i] = unique++;
        break;
      }
      const j = first[v];
      let k = 0;
      while (k < stride && bits[i * stride + k] === bits[j * stride + k]) k++;
      if (k === stride) {
        index[i] = v;
        break;
      }
      slot = (slot + 1) & (size - 1);
    }
  }
  const out = new BufferGeometry();
  names.forEach((name, n) => {
    const a = attrs[n];
    const src = a.array as Float32Array;
    const dst = new Float32Array(unique * a.itemSize);
    for (let v = 0; v < unique; v++)
      for (let k = 0; k < a.itemSize; k++)
        dst[v * a.itemSize + k] = src[first[v] * a.itemSize + k];
    out.setAttribute(name, new BufferAttribute(dst, a.itemSize));
  });
  out.setIndex(new BufferAttribute(index, 1));
  if (!g.boundingBox) g.computeBoundingBox();
  out.boundingBox = g.boundingBox!.clone();
  cache.set(g, out);
  return out;
}
