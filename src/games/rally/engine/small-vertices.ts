import {
  BufferAttribute,
  type BufferGeometry,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  type Mesh,
  type Object3D,
} from 'three';

/** 16-bit steps of a normal's -1..1 and a colour's 0..1: far finer than a screen shows. */
const KINDS = [
  ['normal', Int16Array, -1, 32767],
  ['color', Uint16Array, 0, 65535],
] as const;

/**
 * Packs the normals and vertex colours of the still meshes under `root` in 16 bits: 8 bytes a corner each instead of 12 (a
 * graphics card reads them at 4-byte steps, so the fourth number is padding). Before their first draw, after the batches are
 * made. A colour above 1 stays as it is. All meshes that share a material must come through here, or none: another vertex
 * layout is another shader to build.
 */
export function shrinkVertices(root: Object3D): void {
  const done = new Set<BufferGeometry>();
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || 'isInstancedMesh' in m || done.has(m.geometry)) return;
    done.add(m.geometry);
    for (const [name, Kind, least, steps] of KINDS) {
      const a = m.geometry.attributes[name];
      if (
        !(a instanceof BufferAttribute) ||
        a.itemSize !== 3 ||
        !(a.array instanceof Float32Array)
      )
        continue;
      const small = packed(
        a.array,
        new Kind((a.array.length / 3) * 4),
        least,
        steps,
      );
      if (small)
        m.geometry.setAttribute(
          name,
          new InterleavedBufferAttribute(
            new InterleavedBuffer(small, 4),
            3,
            0,
            true,
          ),
        );
    }
  });
}

/** `from` in `to`'s steps, three numbers and a gap; none if one is out of range (`least` to 1). */
function packed<T extends Int16Array | Uint16Array>(
  from: Float32Array,
  to: T,
  least: number,
  steps: number,
): T | undefined {
  for (let i = 0, k = 0; i < from.length; i += 3, k += 4)
    for (let c = 0; c < 3; c++) {
      const v = from[i + c];
      if (v > 1.0001 || v < least - 0.0001) return undefined;
      to[k + c] = Math.round(Math.min(1, Math.max(least, v)) * steps);
    }
  return to;
}
