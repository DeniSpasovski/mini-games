import { read } from '../../../../shared/data-bin';
import type { HeightmapDef } from './types';

/**
 * A map's height grids from `ground.bin` beside its data.json (scripts/realmap/ground_bin.py writes both): data.json
 * keeps each grid's box, the binary holds the int16 values. gzip of b'GRD1', u32 grid count, u32 cell count, the low
 * bytes of every cell, then the high bytes; each cell the zigzagged difference to the plane through its left, upper and
 * upper-left neighbours (the left or upper one alone on the first row / column). The same values as the base64 grids,
 * so the same heights bit for bit.
 */
export async function groundGrids(
  heightmap: Omit<HeightmapDef, 'grids'> & {
    grids: Omit<HeightmapDef['grids'][number], 'data'>[];
  },
  url: URL,
): Promise<HeightmapDef> {
  const vals = decodeGround(
    await gunzip(await read(url)),
    heightmap.grids.map((g) => [g.rows, g.cols]),
  );
  const { bin: _bin, ...rest } = heightmap as typeof heightmap & {
    bin?: string;
  };
  return {
    ...rest,
    grids: heightmap.grids.map((g, k) => ({ ...g, values: vals[k] })),
  };
}

/** The ungzipped payload + each grid's [rows, cols] -> the grids' int16 values. */
export function decodeGround(
  b: Uint8Array,
  shapes: [number, number][],
): Int16Array[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const magic = String.fromCharCode(b[0], b[1], b[2], b[3]);
  const count = v.getUint32(4, true);
  const n = v.getUint32(8, true);
  const cells = shapes.reduce((s, [r, c]) => s + r * c, 0);
  if (magic !== 'GRD1' || count !== shapes.length || n !== cells)
    throw new Error('ground.bin does not match data.json');
  const lo = 12;
  const hi = 12 + n;
  const out: Int16Array[] = [];
  let at = 0;
  for (const [rows, cols] of shapes) {
    // Int16Array stores wrap to 16 bits, the same wrapping sums as the encoder
    const g = new Int16Array(rows * cols);
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++, at++) {
        const z = b[lo + at] | (b[hi + at] << 8);
        const d = (z >>> 1) ^ -(z & 1);
        const k = j * cols + i;
        g[k] =
          j === 0
            ? d + (i ? g[k - 1] : 0)
            : i === 0
              ? d + g[k - cols]
              : d + g[k - 1] + g[k - cols] - g[k - cols - 1];
      }
    out.push(g);
  }
  return out;
}

/** The bytes as they are if not gzip (a server may have unpacked them already), else ungzipped. */
async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  if (typeof DecompressionStream === 'undefined') {
    const zlib = await import(/* webpackIgnore: true */ 'node:zlib');
    const buf = zlib.gunzipSync(bytes);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
