import { BufferAttribute, BufferGeometry } from 'three';

/**
 * The same triangles with shared vertices and an index. Items are built as triangle soup (easy to check and
 * measure); drawn indexed, a vertex shared by neighbouring triangles is shaded once and stored once.
 */
export function weld(g: BufferGeometry): BufferGeometry {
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
  return out;
}

/**
 * A rough copy of a welded mesh for the shadow pass: vertices that fall into one cube of `cell` metres become one,
 * triangles that shrink to nothing are dropped. Positions are averaged; the other attributes (which the shadow pass
 * does not read) come from one of the merged vertices. Returns `g` itself when nothing would be saved.
 */
export function coarse(g: BufferGeometry, cell: number): BufferGeometry {
  const pos = g.getAttribute('position');
  const index = g.getIndex()!;
  const cluster = new Map<string, number>();
  const of = new Int32Array(pos.count);
  const first: number[] = [];
  const sum: number[] = [];
  const seen: number[] = [];
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v);
    const y = pos.getY(v);
    const z = pos.getZ(v);
    // the ground plane stays where it is: cubes start at it
    const key = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    let c = cluster.get(key);
    if (c === undefined) {
      cluster.set(key, (c = first.length));
      first.push(v);
      sum.push(0, 0, 0);
      seen.push(0);
    }
    of[v] = c;
    sum[c * 3] += x;
    sum[c * 3 + 1] += y;
    sum[c * 3 + 2] += z;
    seen[c]++;
  }
  const kept: number[] = [];
  const have = new Set<string>();
  for (let t = 0; t < index.count; t += 3) {
    const a = of[index.getX(t)];
    const b = of[index.getX(t + 1)];
    const c = of[index.getX(t + 2)];
    if (a === b || b === c || c === a) continue;
    // one triangle per winding and corner set
    const key =
      a < b && a < c
        ? `${a},${b},${c}`
        : b < c
          ? `${b},${c},${a}`
          : `${c},${a},${b}`;
    if (have.has(key)) continue;
    have.add(key);
    kept.push(a, b, c);
  }
  if (!kept.length || kept.length >= index.count * 0.8) return g;
  const out = new BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) {
    const a = attr as BufferAttribute;
    const dst = new Float32Array(first.length * a.itemSize);
    for (let c = 0; c < first.length; c++)
      for (let k = 0; k < a.itemSize; k++)
        dst[c * a.itemSize + k] =
          name === 'position'
            ? sum[c * 3 + k] / seen[c]
            : a.array[first[c] * a.itemSize + k];
    out.setAttribute(name, new BufferAttribute(dst, a.itemSize));
  }
  out.setIndex(new BufferAttribute(new Uint32Array(kept), 1));
  out.boundingBox = g.boundingBox!.clone();
  return out;
}
