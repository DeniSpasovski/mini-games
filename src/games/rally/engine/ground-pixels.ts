/** A picture of one ground layer, as the worker is asked for it. */
export interface GroundTile {
  url: string;
  /** Texels along a side of the layer. */
  size: number;
  /** 4 = colour and roughness; 2 = a normal tile, two grey halves (x | y): twice as wide. */
  channels: 2 | 4;
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** The texels of an array layer (engine/ground-textures.ts) out of its decoded picture; undefined without a canvas. */
export function groundPixels(
  picture: CanvasImageSource,
  { size, channels }: Omit<GroundTile, 'url'>,
  canvas: (w: number, h: number) => Context | null,
): Uint8Array<ArrayBuffer> | undefined {
  const w = size * (channels === 2 ? 2 : 1);
  const ctx = canvas(w, size);
  if (!ctx) return undefined;
  ctx.clearRect(0, 0, w, size);
  ctx.drawImage(picture, 0, 0, w, size);
  const px = ctx.getImageData(0, 0, w, size).data;
  const out = new Uint8Array(size * size * channels);
  const row = size * 4;
  // Array layers are not flipped like canvas textures: v = 0 is the first row.
  for (let y = 0; y < size; y++) {
    const src = (size - 1 - y) * row;
    if (channels === 4) out.set(px.subarray(src, src + row), y * row);
    else
      for (let x = 0, d = y * size * 2, s = src * 2; x < size; x++) {
        out[d + x * 2] = px[s + x * 4];
        out[d + x * 2 + 1] = px[s + row + x * 4];
      }
  }
  return out;
}
