/**
 * WebGPU pictures from headless Chromium with the software GPU (rally draws with WebGPU by default). Such a canvas is
 * never presented headless, so a script reads it back from a texture of its own:
 *
 *   const browser = await chromium.launch({ args: GPU_ARGS });
 *   await page.addInitScript(readableCanvas);             before the page loads
 *   await page.evaluate(() => __frame(canvas))            a canvas holding the last frame drawn (2D for WebGPU)
 *
 * Imported by the picture scripts in scripts/rally/.
 */
export const GPU_ARGS = [
  '--enable-unsafe-webgpu',
  '--use-webgpu-adapter=swiftshader',
  '--enable-features=Vulkan',
  '--use-vulkan=swiftshader',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
  '--mute-audio',
];

/** Page init script (runs in the page: no outer names). */
export function readableCanvas() {
  const textures = new Map();
  if (window.GPUCanvasContext) {
    const configs = new WeakMap();
    const proto = GPUCanvasContext.prototype;
    const configure = proto.configure;
    proto.configure = function (c) {
      configs.set(this, c);
      return configure.call(this, c);
    };
    proto.getCurrentTexture = function () {
      const c = configs.get(this);
      const { width, height } = this.canvas;
      let own = textures.get(this.canvas);
      if (
        !own ||
        own.texture.width !== width ||
        own.texture.height !== height ||
        own.device !== c.device
      ) {
        const texture = c.device.createTexture({
          size: [width, height],
          format: c.format,
          usage:
            (c.usage ?? GPUTextureUsage.RENDER_ATTACHMENT) |
            GPUTextureUsage.COPY_SRC,
          viewFormats: c.viewFormats,
        });
        own = { texture, device: c.device, format: c.format };
        textures.set(this.canvas, own);
      }
      return own.texture;
    };
  }
  window.__frame = async (canvas) => {
    const own = textures.get(canvas);
    if (!own) return canvas; // WebGL: read it straight away, in the same task as the render
    const { texture, device, format } = own;
    const { width: w, height: h } = texture;
    const row = Math.ceil((w * 4) / 256) * 256;
    const buffer = device.createBuffer({
      size: row * h,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: row }, [
      w,
      h,
    ]);
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const src = new Uint8Array(buffer.getMappedRange());
    const image = new ImageData(w, h);
    const bgr = format.startsWith('bgra');
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const s = y * row + x * 4;
        const d = (y * w + x) * 4;
        image.data[d] = src[s + (bgr ? 2 : 0)];
        image.data[d + 1] = src[s + 1];
        image.data[d + 2] = src[s + (bgr ? 0 : 2)];
        image.data[d + 3] = 255;
      }
    }
    buffer.destroy();
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    out.getContext('2d').putImageData(image, 0, 0);
    return out;
  };
}
