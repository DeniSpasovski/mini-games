import type { Under } from './network';

/**
 * The street space's per-point heights and cut margins (v2/mesh.ts `underSurface`), baked: about a million points on
 * Jackie 2, each asking the field half a dozen questions, were half of the road network's build at load.
 *
 * Both are kept to the millimetre whether baked or worked out at load, so the two give the same mesh. Each piece of
 * street space carries a hash of its outline and its point count: a piece whose map data changed since the bake is
 * worked out at load (and the bake's test fails until the file is made again).
 *
 * File: 'SSB2', piece count, then per piece: outline hash, point count, halving count (uint32), the halvings (one bit
 * each, v2/mesh.ts `streetSpaceTris`: which edges were halved, in the order asked), its cut margins and heights in mm,
 * each the step from the one before as a zigzag varint (NONE = no height there).
 */
const MAGIC = 0x32425353; // 'SSB2'
/** No height at this point (a step no real one takes: 2 000 km). */
const NONE = -2_000_000_000;

export interface StreetSpacePoints {
  /** Cut margin per point (m, mm steps). */
  cm: Float64Array;
  /** Height per point (m, mm steps); NaN = none. */
  hs: Float64Array;
  /** The piece's edge halvings, in the order its triangulation asks (`streetSpaceTris`). */
  bits: boolean[];
}

/** To the millimetre (both the baked and the live values; + 0: no -0, the file has none). */
export const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;

/** A hash of a piece's kind, outline and holes (FNV-1a over the coordinates in cm). */
export function underKey(u: Under): number {
  let h = 0x811c9dc5;
  const add = (v: number) => {
    h ^= v | 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  add(u.kind === 'walk' ? 1 : 2);
  for (const ring of [u.area, ...u.holes]) {
    add(ring.length);
    for (const v of ring) add(Math.round(v * 100));
  }
  return h >>> 0;
}

export function encodeStreetSpace(
  pieces: { key: number; pts: StreetSpacePoints }[],
): Uint8Array {
  const out: number[] = [];
  const u32 = (v: number) => {
    for (let i = 0; i < 4; i++) out.push((v >>> (8 * i)) & 255);
  };
  // zigzag LEB128: small steps take one or two bytes
  const varint = (v: number) => {
    let z = v >= 0 ? v * 2 : -v * 2 - 1;
    while (z >= 128) {
      out.push((z % 128) | 128);
      z = Math.floor(z / 128);
    }
    out.push(z);
  };
  u32(MAGIC);
  u32(pieces.length);
  for (const { key, pts } of pieces) {
    u32(key);
    u32(pts.cm.length);
    u32(pts.bits.length);
    for (let i = 0; i < pts.bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8 && i + j < pts.bits.length; j++)
        if (pts.bits[i + j]) b |= 1 << j;
      out.push(b);
    }
    for (const arr of [pts.cm, pts.hs]) {
      let prev = 0;
      for (const v of arr) {
        if (Number.isNaN(v)) {
          varint(NONE);
          continue;
        }
        const q = Math.round(v * 1000);
        varint(q - prev);
        prev = q;
      }
    }
  }
  return new Uint8Array(out);
}

/** The baked pieces by outline hash (a piece's points in triangulation order). */
export function decodeStreetSpace(
  bytes: Uint8Array,
): Map<number, StreetSpacePoints[]> {
  const out = new Map<number, StreetSpacePoints[]>();
  let k = 0;
  const u32 = () => {
    const v =
      (bytes[k] |
        (bytes[k + 1] << 8) |
        (bytes[k + 2] << 16) |
        (bytes[k + 3] << 24)) >>>
      0;
    k += 4;
    return v;
  };
  const varint = () => {
    let z = 0;
    let m = 1;
    for (;;) {
      const b = bytes[k++];
      z += (b & 127) * m;
      if (b < 128) break;
      m *= 128;
    }
    return z % 2 ? -(z + 1) / 2 : z / 2;
  };
  if (bytes.byteLength < 8 || u32() !== MAGIC) return out;
  const count = u32();
  for (let p = 0; p < count; p++) {
    const key = u32();
    const n = u32();
    const nb = u32();
    const bits: boolean[] = new Array(nb);
    for (let i = 0; i < nb; i++)
      bits[i] = ((bytes[k + (i >> 3)] >> (i & 7)) & 1) === 1;
    k += (nb + 7) >> 3;
    const read = () => {
      const a = new Float64Array(n);
      let prev = 0;
      for (let i = 0; i < n; i++) {
        const d = varint();
        if (d === NONE) {
          a[i] = NaN;
          continue;
        }
        prev += d;
        a[i] = prev / 1000;
      }
      return a;
    };
    const cm = read();
    const hs = read();
    const list = out.get(key) ?? [];
    list.push({ cm, hs, bits });
    out.set(key, list);
  }
  return out;
}
