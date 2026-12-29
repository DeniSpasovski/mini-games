import { Texture } from 'three';
import { decodeSmall, pictureSize } from './small-pictures';

/**
 * A texture from an image file's bytes, decoded off the main thread: the graphics card given an `<img>` has it decoded
 * there and then, 10-14 ms for a 1024 px picture in the frame that first shows it. Empty until then, as a `TextureLoader`
 * texture is. The decoded picture (4 MB) goes once it is uploaded; an upload that finds it gone (the page's next
 * renderer, a disposed texture drawn again) gets an empty texture and has it decoded again. For one live renderer.
 * glTF uv (origin top left): an `ImageBitmap` cannot be flipped on upload.
 */
export function decodedTexture(
  bytes: Uint8Array,
  type = 'image/webp',
): Texture {
  const tex = new Texture();
  tex.flipY = false;
  let bitmap: ImageBitmap | null = null;
  let decoding = false;
  const decode = async (): Promise<void> => {
    if (decoding) return;
    decoding = true;
    try {
      bitmap = await createImageBitmap(
        new Blob([bytes as Uint8Array<ArrayBuffer>], { type }),
        { premultiplyAlpha: 'none', colorSpaceConversion: 'none' },
      );
      const { width: w, height: h } = bitmap;
      if (pictureSize(w, h)[0] !== w) {
        // (a browser that cannot keeps the whole one)
        const less = await createImageBitmap(bitmap, decodeSmall(w, h)).catch(
          () => null,
        );
        if (less) {
          bitmap.close();
          bitmap = less;
        }
      }
      tex.image = bitmap;
      tex.source.dataReady = true;
      tex.needsUpdate = true;
    } catch (e) {
      console.error('[texture] not decoded', e);
    }
    decoding = false;
  };
  // (after every upload)
  tex.onUpdate = () => {
    if (!bitmap) {
      void decode();
      return;
    }
    // (not ready: three makes the texture at this size and reads no picture)
    tex.source.dataReady = false;
    tex.image = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    bitmap = null;
  };
  void decode();
  return tex;
}
