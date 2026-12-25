import type {
  Box2,
  DataTexture,
  Data3DTexture,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { isGpu } from './switch';

/** Copies between the CPU and textures, the same call on every renderer. */

type Data = Uint8Array | Uint16Array | Float32Array;
interface Gpu {
  initTexture(t: Texture): void;
  readRenderTargetPixelsAsync(
    t: unknown,
    x: number,
    y: number,
    w: number,
    h: number,
    texture?: number,
    face?: number,
  ): Promise<Data>;
  backend: {
    isWebGPUBackend?: boolean;
    device: GPUDevice;
    get(t: Texture): { texture: GPUTexture };
    generateMipmaps(t: Texture): void;
  };
}

/**
 * `renderer.copyTextureToTexture` from a CPU texture (`src`, never drawn with) into `dst` at `at`; `part` = the rows and
 * columns of `src` (none: all of it). WebGPU writes the bytes straight into the texture: three's own copy there would
 * first upload all of `src`.
 */
export function copyPart(
  renderer: WebGLRenderer,
  src: DataTexture | Data3DTexture,
  dst: DataTexture | Data3DTexture,
  part: Box2 | null,
  at: Vector2 | Vector3,
): void {
  if (!isGpu(renderer)) {
    renderer.copyTextureToTexture(src, dst, part as never, at as never);
    return;
  }
  const gpu = renderer as unknown as Gpu;
  const image = src.image as {
    data: Data;
    width: number;
    height: number;
    depth?: number;
  };
  const x = part ? part.min.x : 0;
  const y = part ? part.min.y : 0;
  const w = part ? part.max.x - x : image.width;
  const h = part ? part.max.y - y : image.height;
  const depth = image.depth ?? 1;
  const z = (at as Vector3).z ?? 0;
  const texel = image.data.length / (image.width * image.height * depth);
  if (!gpu.backend.isWebGPUBackend) {
    // (the WebGL 2 fallback: into the texture's own copy, all of it goes up again)
    const to = dst.image as typeof image;
    if (to.data && to.data !== image.data)
      for (let k = 0; k < depth; k++)
        for (let j = 0; j < h; j++) {
          const from = ((k * image.height + y + j) * image.width + x) * texel;
          to.data.set(
            image.data.subarray(from, from + w * texel),
            (((z + k) * to.height + at.y + j) * to.width + at.x) * texel,
          );
        }
    dst.needsUpdate = true;
    return;
  }
  gpu.initTexture(dst);
  const row = image.width * texel * image.data.BYTES_PER_ELEMENT;
  gpu.backend.device.queue.writeTexture(
    {
      texture: gpu.backend.get(dst).texture,
      origin: { x: at.x, y: at.y, z },
    },
    image.data as Uint8Array<ArrayBuffer>,
    {
      offset: y * row + x * texel * image.data.BYTES_PER_ELEMENT,
      bytesPerRow: row,
      rowsPerImage: image.height,
    },
    { width: w, height: h, depthOrArrayLayers: depth },
  );
  if (dst.generateMipmaps) gpu.backend.generateMipmaps(dst);
}

/**
 * A render target's pixels, the bottom row first (as WebGL reads them), into `out`. WebGL reads them at once unless the
 * caller awaits; WebGPU cannot, so its callers do.
 */
export async function readPixels<T extends Data>(
  renderer: WebGLRenderer,
  target: WebGLRenderTarget,
  x: number,
  y: number,
  w: number,
  h: number,
  out: T,
  face?: number,
): Promise<T> {
  if (!isGpu(renderer)) {
    renderer.readRenderTargetPixels(target, x, y, w, h, out, face);
    return out;
  }
  const gpu = renderer as unknown as Gpu;
  const top = gpu.backend.isWebGPUBackend === true;
  const px = await gpu.readRenderTargetPixelsAsync(
    target,
    x,
    top ? target.height - y - h : y,
    w,
    h,
    0,
    face ?? 0,
  );
  const row = px.length / h;
  for (let j = 0; j < h; j++)
    out.set(
      px.subarray(j * row, (j + 1) * row) as never,
      (top ? h - 1 - j : j) * row,
    );
  return out;
}
