import { type DataTexture, Texture, TextureLoader } from 'three';

/** Pictures wider or higher than this are halved (px). */
const KEEP = 512;
let small = false;

/** WebGL on Low has large pictures at half their size: a quarter of the memory. Set before the stage is built, for the page. */
export function setSmallPictures(on: boolean): void {
  small = on;
}

/** The size a picture of `w` x `h` is kept at. */
export function pictureSize(w: number, h: number): [w: number, h: number] {
  return small && Math.max(w, h) > KEEP
    ? [Math.max(1, w >> 1), Math.max(1, h >> 1)]
    : [w, h];
}

/** The same for a picture that comes with its levels: the sharpest goes. */
export function smallLevels(t: DataTexture): void {
  const { width, height } = t.image;
  if (t.mipmaps!.length < 2 || pictureSize(width, height)[0] === width) return;
  t.mipmaps = t.mipmaps!.slice(1);
  t.image = t.mipmaps[0] as DataTexture['image'];
}

/** How a picture of `w` x `h` is decoded at that size (a canvas would lose the colour under see-through texels). */
export function decodeSmall(w: number, h: number): ImageBitmapOptions {
  const [resizeWidth, resizeHeight] = pictureSize(w, h);
  return {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
    ...(resizeWidth === w
      ? {}
      : { resizeWidth, resizeHeight, resizeQuality: 'high' as const }),
  };
}

/** `image` at that size; itself where nothing changes. `flipY`: a texture's, which an `ImageBitmap` cannot do on upload. */
export async function smallPicture(
  image: HTMLImageElement,
  flipY: boolean,
): Promise<HTMLImageElement | ImageBitmap | HTMLCanvasElement> {
  const { naturalWidth: w, naturalHeight: h } = image;
  const [width, height] = pictureSize(w, h);
  if (width === w) return image;
  try {
    const picture = await createImageBitmap(image, {
      ...decodeSmall(w, h),
      ...(flipY ? { imageOrientation: 'flipY' as const } : {}),
    });
    if (picture.width === width && picture.height === height) return picture;
    picture.close();
  } catch {
    // (as below)
  }
  // A browser that cannot do that: drawn smaller (a canvas is flipped on upload, as an image is).
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')?.drawImage(image, 0, 0, width, height);
  return canvas;
}

/** `new TextureLoader().load(url)`, at that size. */
export function loadPicture(url: string, done?: () => void): Texture {
  if (!small) return new TextureLoader().load(url, done);
  const t = new Texture();
  const image = new Image();
  image.src = url;
  image
    .decode()
    .then(() => smallPicture(image, t.flipY))
    .then(
      (picture) => {
        t.image = picture;
        t.needsUpdate = true;
        done?.();
      },
      () => undefined,
    );
  return t;
}
