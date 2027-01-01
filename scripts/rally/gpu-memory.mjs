/**
 * What a page has handed to the graphics card, counted from its own calls: bytes of geometry (every buffer) and of textures
 * (with their smaller copies, render targets and shadow maps). Exact for what the page asks, the same on every device at the
 * same settings; a driver adds its own overhead.
 *
 *   await page.addInitScript(countGpuMemory);      before the page loads
 *   await page.evaluate(() => __gpuMemory())       { geometryMB, texturesMB } now
 *
 * WebGL is counted whole once a stage has loaded (its warm-up draws everything). The picture scripts leave that drawing out
 * on WebGPU (browser.mjs `skipWarmUp`), so there it is what the pictures so far have drawn.
 */
export function countGpuMemory() {
  const sum = { geometry: 0, textures: 0 };
  /** Bytes by object. */
  const held = new WeakMap();
  const put = (o, kind, bytes) => {
    if (!o) return;
    const was = held.get(o);
    if (was) sum[was.kind] -= was.bytes;
    sum[kind] += bytes;
    held.set(o, { kind, bytes });
  };
  const drop = (o) => {
    const was = o && held.get(o);
    if (!was) return;
    sum[was.kind] -= was.bytes;
    held.delete(o);
  };
  /** Runs `after` once the method has run. */
  const wrap = (proto, name, after) => {
    const own = proto?.[name];
    if (!own) return;
    proto[name] = function (...a) {
      const out = own.apply(this, a);
      after.call(this, a, out);
      return out;
    };
  };
  window.__gpuMemory = () => ({
    geometryMB: Math.round(sum.geometry / 1e6),
    texturesMB: Math.round(sum.textures / 1e6),
  });

  // --- WebGL 2 ---
  const gl2 = window.WebGL2RenderingContext?.prototype;
  if (gl2) {
    const G = window.WebGL2RenderingContext;
    /** Bytes of a pixel by its format's name: channels x bits, or the packed ones. */
    const PACKED = {
      RGB565: 2,
      RGB5_A1: 2,
      RGBA4: 2,
      RGB10_A2: 4,
      R11F_G11F_B10F: 4,
      RGB9_E5: 4,
      DEPTH_COMPONENT16: 2,
      DEPTH_COMPONENT24: 4,
      DEPTH_COMPONENT32F: 4,
      DEPTH24_STENCIL8: 4,
      DEPTH32F_STENCIL8: 8,
      STENCIL_INDEX8: 1,
      SRGB8: 3,
      SRGB8_ALPHA8: 4,
      ALPHA: 1,
      LUMINANCE: 1,
      LUMINANCE_ALPHA: 2,
      RGB: 3,
      RGBA: 4,
      DEPTH_COMPONENT: 4,
      DEPTH_STENCIL: 4,
    };
    const size = new Map();
    for (const name in G) {
      const m = /^(R|RG|RGB|RGBA)(8|16|32)(_SNORM|F|I|UI)?$/.exec(name);
      if (m) size.set(G[name], (m[1].length * m[2]) / 8);
      else if (PACKED[name]) size.set(G[name], PACKED[name]);
    }
    const level = (format, w, h, d = 1) => (size.get(format) ?? 4) * w * h * d;
    /** The object bound where a call works. */
    const buffer = (gl, target) =>
      gl.getParameter(
        {
          [gl.ARRAY_BUFFER]: gl.ARRAY_BUFFER_BINDING,
          [gl.ELEMENT_ARRAY_BUFFER]: gl.ELEMENT_ARRAY_BUFFER_BINDING,
          [gl.UNIFORM_BUFFER]: gl.UNIFORM_BUFFER_BINDING,
          [gl.PIXEL_UNPACK_BUFFER]: gl.PIXEL_UNPACK_BUFFER_BINDING,
          [gl.PIXEL_PACK_BUFFER]: gl.PIXEL_PACK_BUFFER_BINDING,
          [gl.COPY_READ_BUFFER]: gl.COPY_READ_BUFFER_BINDING,
          [gl.COPY_WRITE_BUFFER]: gl.COPY_WRITE_BUFFER_BINDING,
          [gl.TRANSFORM_FEEDBACK_BUFFER]: gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,
        }[target],
      );
    const texture = (gl, target) =>
      gl.getParameter(
        {
          [gl.TEXTURE_2D]: gl.TEXTURE_BINDING_2D,
          [gl.TEXTURE_3D]: gl.TEXTURE_BINDING_3D,
          [gl.TEXTURE_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY,
        }[target] ?? gl.TEXTURE_BINDING_CUBE_MAP,
      );
    wrap(gl2, 'bufferData', function ([target, data, , from, length]) {
      const each = data?.BYTES_PER_ELEMENT ?? 1;
      const bytes =
        typeof data === 'number'
          ? data
          : length
            ? length * each
            : (data?.byteLength ?? 0) - (from ?? 0) * each;
      put(buffer(this, target), 'geometry', bytes);
    });
    wrap(gl2, 'deleteBuffer', ([b]) => drop(b));
    const storage = (gl, target, levels, format, w, h, d, deep) => {
      let bytes = 0;
      for (let i = 0; i < levels; i++)
        bytes += level(
          format,
          Math.max(1, w >> i),
          Math.max(1, h >> i),
          deep ? Math.max(1, d >> i) : d,
        );
      put(texture(gl, target), 'textures', bytes);
    };
    wrap(gl2, 'texStorage2D', function ([target, levels, format, w, h]) {
      const faces = target === this.TEXTURE_CUBE_MAP ? 6 : 1;
      storage(this, target, levels, format, w, h, faces, false);
    });
    wrap(gl2, 'texStorage3D', function ([target, levels, format, w, h, d]) {
      const deep = target === this.TEXTURE_3D;
      storage(this, target, levels, format, w, h, d, deep);
    });
    /** Textures made level by level: bytes by level and face. */
    const levels = new WeakMap();
    const one = (gl, target, i, bytes) => {
      const t = texture(gl, target);
      if (!t) return;
      if (!levels.has(t)) levels.set(t, new Map());
      const all = levels.get(t);
      all.set(`${target} ${i}`, bytes);
      let n = 0;
      for (const b of all.values()) n += b;
      put(t, 'textures', n);
    };
    wrap(gl2, 'texImage2D', function (a) {
      const [target, i, format] = a;
      const from = a[a.length - 1];
      const short = a.length === 6; // (an image, canvas or video)
      const w = short ? (from?.naturalWidth ?? from?.width ?? 0) : a[3];
      const h = short ? (from?.naturalHeight ?? from?.height ?? 0) : a[4];
      one(this, target, i, level(format, w, h));
    });
    wrap(gl2, 'texImage3D', function ([target, i, format, w, h, d]) {
      one(this, target, i, level(format, w, h, d));
    });
    wrap(gl2, 'compressedTexImage2D', function (a) {
      one(this, a[0], a[1], a[6]?.byteLength ?? a[6] ?? 0);
    });
    wrap(gl2, 'generateMipmap', function ([target]) {
      const t = texture(this, target);
      const all = levels.get(t);
      // (made level by level, with only the first one given: the smaller ones add a third)
      if (all && [...all.keys()].every((k) => k.endsWith(' 0')))
        put(
          t,
          'textures',
          ([...all.values()].reduce((n, b) => n + b, 0) * 4) / 3,
        );
    });
    wrap(gl2, 'deleteTexture', ([t]) => drop(t));
    const drawn = (gl) => gl.getParameter(gl.RENDERBUFFER_BINDING);
    wrap(gl2, 'renderbufferStorage', function ([, format, w, h]) {
      put(drawn(this), 'textures', level(format, w, h));
    });
    wrap(
      gl2,
      'renderbufferStorageMultisample',
      function ([, samples, format, w, h]) {
        put(drawn(this), 'textures', level(format, w, h) * (samples || 1));
      },
    );
    wrap(gl2, 'deleteRenderbuffer', ([b]) => drop(b));
  }

  // --- WebGPU ---
  const device = window.GPUDevice?.prototype;
  if (!device) return;
  /** Bits of a pixel (a packed or compressed format by its own rule). */
  const bits = (format) => {
    const block = /^(bc\d|etc2|eac|astc)/.exec(format);
    if (block) {
      if (/^(bc1|bc4|etc2-rgb8|eac-r11)/.test(format)) return 4;
      const [, bw, bh] = /astc-(\d+)x(\d+)/.exec(format) ?? [0, 4, 4];
      return 128 / (bw * bh);
    }
    if (/^(rgb10a2|rg11b10|rgb9e5|depth24|depth32float$)/.test(format))
      return 32;
    if (format === 'depth32float-stencil8') return 64;
    if (format === 'stencil8') return 8;
    if (format === 'depth16unorm') return 16;
    const [, names, each] = /^([rgba]+)(\d+)/.exec(format) ?? [0, 'rgba', 8];
    return names.length * each;
  };
  wrap(device, 'createBuffer', ([d], b) => put(b, 'geometry', d.size));
  wrap(device, 'createTexture', (_, t) => {
    let bytes = 0;
    for (let i = 0; i < t.mipLevelCount; i++)
      bytes +=
        (Math.max(1, t.width >> i) *
          Math.max(1, t.height >> i) *
          (t.dimension === '3d'
            ? Math.max(1, t.depthOrArrayLayers >> i)
            : t.depthOrArrayLayers) *
          bits(t.format)) /
        8;
    put(t, 'textures', bytes * t.sampleCount);
  });
  wrap(window.GPUBuffer.prototype, 'destroy', function () {
    drop(this);
  });
  wrap(window.GPUTexture.prototype, 'destroy', function () {
    drop(this);
  });
}
