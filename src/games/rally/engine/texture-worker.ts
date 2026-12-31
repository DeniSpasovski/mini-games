import { groundPixels, type GroundTile } from './ground-pixels';
import { drawTexture, textureSize, type TextureId } from './textures';

/**
 * Texture worker: draws a texture on an OffscreenCanvas and hands back its bitmap, or decodes a ground tile into the
 * pixels its array layer holds (engine/texture-prefetch.ts).
 */

export type TextureRequest = { id: number } & (
  { texture: TextureId } | { tile: GroundTile }
);

export interface TextureResult {
  id: number;
  bitmap?: ImageBitmap;
  pixels?: Uint8Array<ArrayBuffer>;
  error?: string;
}

const scope = globalThis as unknown as {
  onmessage: ((e: MessageEvent<TextureRequest>) => void) | null;
  postMessage(msg: unknown, transfer: Transferable[]): void;
};

scope.onmessage = async (e) => {
  const { id } = e.data;
  try {
    if ('tile' in e.data) {
      const { tile } = e.data;
      const res = await fetch(tile.url);
      if (!res.ok) throw new Error(`${res.status} ${tile.url}`);
      const picture = await createImageBitmap(await res.blob());
      const pixels = groundPixels(picture, tile, (w, h) =>
        new OffscreenCanvas(w, h).getContext('2d', {
          willReadFrequently: true,
        }),
      )!;
      picture.close();
      scope.postMessage({ id, pixels } satisfies TextureResult, [
        pixels.buffer,
      ]);
      return;
    }
    const { texture } = e.data;
    const [w, h] = textureSize(texture);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    drawTexture(texture, ctx as unknown as CanvasRenderingContext2D, w, h);
    const bitmap = canvas.transferToImageBitmap();
    scope.postMessage({ id, bitmap } satisfies TextureResult, [bitmap]);
  } catch (err) {
    // `getTexture` draws it on the page when it is first used.
    scope.postMessage({ id, error: String(err) } satisfies TextureResult, []);
  }
};
