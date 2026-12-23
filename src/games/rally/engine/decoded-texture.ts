import { Texture } from 'three';

/**
 * A texture from an image file's bytes, decoded off the main thread: the graphics card given an `<img>` has it decoded
 * there and then, 10-14 ms for a 1024 px picture in the frame that first shows it. Empty until then, as a `TextureLoader`
 * texture is. The decoded picture (4 MB) goes once it is uploaded; a disposed texture decodes it again.
 * glTF uv (origin top left): an `ImageBitmap` cannot be flipped on upload.
 */
export function decodedTexture(
  bytes: Uint8Array,
  type = 'image/webp',
): Texture {
  const tex = new Texture();
  tex.flipY = false;
  const decode = async (): Promise<void> => {
    const bitmap = await createImageBitmap(
      new Blob([bytes as Uint8Array<ArrayBuffer>], { type }),
      { premultiplyAlpha: 'none', colorSpaceConversion: 'none' },
    );
    tex.image = bitmap;
    tex.onUpdate = () => {
      tex.onUpdate = null;
      tex.image = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
    };
    tex.needsUpdate = true;
  };
  const start = (): void => {
    decode().catch((e) => console.error('[texture] not decoded', e));
  };
  tex.addEventListener('dispose', start);
  start();
  return tex;
}
