import type {
  BufferAttribute,
  DataTexture,
  InterleavedBuffer,
  Texture,
} from 'three';
import { MathNode, type Node, type WebGPURenderer } from 'three/webgpu';
import { packAttributes } from './instancing';

/** What every game's `WebGPURenderer` needs besides three's own setup. */

/** Textures a shader may read on this card (`limits`): 16 is what WebGPU promises everywhere. */
export const room = { textures: 16 };

/** More textures and buffers a shader than WebGPU promises everywhere, where the graphics card has them. */
export async function limits(): Promise<Record<string, number>> {
  const gpu = (navigator as { gpu?: GPU }).gpu;
  const has = (await gpu?.requestAdapter())?.limits as unknown as
    Record<string, number> | undefined;
  const want = {
    maxTextureArrayLayers: 2048,
    maxVertexAttributes: 30,
    maxSampledTexturesPerShaderStage: 32,
    maxStorageBuffersPerShaderStage: 10,
    maxStorageBufferBindingSize: 1 << 30,
    maxBufferSize: 1 << 30,
  };
  const got = Object.fromEntries(
    Object.entries(want)
      .filter(([k]) => has && k in has)
      .map(([k, v]) => [k, Math.min(v, has![k])]),
  );
  room.textures = got.maxSampledTexturesPerShaderStage ?? 16;
  return got;
}

/**
 * Uploads `buffers` and lets their arrays go: three keeps every array for as long as its buffer. Only for ones the page
 * never writes or disposes of and draws again, and before anything draws them.
 */
export function handOver(
  r: WebGPURenderer,
  type: 'vertex' | 'index' | 'storage',
  buffers: (BufferAttribute | InterleavedBuffer)[],
): void {
  const { _attributes } = r as unknown as {
    _attributes: { update(a: unknown, type: number): void };
  };
  for (const b of buffers) {
    // (three's `AttributeType`)
    _attributes.update(b, { vertex: 1, index: 2, storage: 3 }[type]);
    const { constructor } = b.array;
    b.array = new (constructor as Float32ArrayConstructor)(0);
  }
}

/** Compute passes and indirect draws (not on the WebGL 2 fallback). */
export const canCompute = (renderer: unknown): boolean =>
  !!(renderer as { backend?: { isWebGPUBackend?: boolean } }).backend
    ?.isWebGPUBackend;

/**
 * How far `p` moves over a pixel right and down, for a lookup's `grad`: one value for each 2 x 2 pixels, which the
 * graphics card samples with for less than with `dFdx`'s own for every pixel (`fineDerivatives`).
 */
export const lookupSteps = <T extends Node>(p: T): [T, T] =>
  ['lookupDx', 'lookupDy'].map(
    (m) => new MathNode(m as never, p as never) as unknown as T,
  ) as [T, T];

/** Derivatives a pixel, as WebGL has them: WebGPU's own are one value for each 2 x 2 pixels, and relief shows them as blocks. */
export function fineDerivatives(r: WebGPURenderer): void {
  const names: Record<string, string> = canCompute(r)
    ? {
        dFdx: 'dpdxFine',
        dFdy: '- dpdyFine',
        lookupDx: 'dpdxCoarse',
        lookupDy: '- dpdyCoarse',
      }
    : { lookupDx: 'dFdx', lookupDy: 'dFdy' };
  const backend = r.backend as unknown as {
    createNodeBuilder(...a: unknown[]): {
      getMethod(method: string, output?: string | null): string;
    };
  };
  const create = backend.createNodeBuilder.bind(backend);
  backend.createNodeBuilder = (...args) => {
    const b = create(...args);
    const own = b.getMethod.bind(b);
    b.getMethod = (method, output) => names[method] ?? own(method, output);
    return b;
  };
}

/** Hooks `packAttributes` into every mesh the renderer draws. */
export function packBuffers(r: WebGPURenderer): void {
  const { _objects: objects, _attributes: buffers } = r as unknown as {
    _objects: { createRenderObject(...a: unknown[]): object };
    _attributes: { delete(a: unknown): void };
  };
  const create = objects.createRenderObject.bind(objects);
  type Drawn = Parameters<typeof packAttributes>[0] & {
    getAttributes(): unknown;
  };
  objects.createRenderObject = (...args) => {
    const o = create(...args) as Drawn;
    const own = o.getAttributes.bind(o);
    o.getAttributes = () => {
      if (o.attributes) return o.attributes;
      own();
      packAttributes(o, (b) => buffers.delete(b));
      return o.attributes;
    };
    return o;
  };
}

let driving = false;
/** On the road a shader the loading missed compiles in the background; its object joins some frames later. */
export function compileInBackground(on: boolean): void {
  driving = on;
}

let waiting = 0;
/** Shaders still compiling in the background: what draws with them is missing from the picture. */
export const compiling = (): number => waiting;

/** `draw` with every shader it needs compiled at once, on the road too. */
export function compileNow(draw: () => void): void {
  const later = driving;
  driving = false;
  draw();
  driving = later;
}

interface Stretch {
  start: number;
  count: number;
}
/** What `oneStretch` uses of three's `UniformsGroup` (not exported there). */
export interface UniformsGroup {
  isUniformsGroup?: boolean;
  readonly updateRanges: Stretch[];
  _updateRanges: Stretch[];
  _stretch?: { of: UniformsGroup; ranges: [Stretch] };
  addUniformUpdateRange(u: { offset: number; itemSize: number }): void;
  clearUpdateRanges(): void;
}
const NONE = Object.freeze([]) as unknown as Stretch[];

/**
 * The values changed in a group of uniforms go up as one stretch, from the first to the last of them. three lists them
 * one by one in a `Set` and an array it empties at every update, and each emptying leaves a table behind: at thousands
 * a frame the browser has to collect its whole heap on the road, a 25-35 ms frame every half a minute.
 */
export function oneStretch(group: UniformsGroup): void {
  let p = group;
  while (!Object.prototype.hasOwnProperty.call(p, 'addUniformUpdateRange'))
    p = Object.getPrototypeOf(p) as UniformsGroup;
  if (p.addUniformUpdateRange === addToStretch) return;
  p.addUniformUpdateRange = addToStretch;
  p.clearUpdateRanges = function () {
    this._updateRanges = NONE;
  };
}

function addToStretch(
  this: UniformsGroup,
  { offset, itemSize }: { offset: number; itemSize: number },
): void {
  // (a cloned group comes with the stretch of the one it was made from)
  if (this._stretch?.of !== this)
    this._stretch = { of: this, ranges: [{ start: 0, count: 0 }] };
  const { ranges } = this._stretch;
  const [s] = ranges;
  if (this._updateRanges !== ranges) {
    this._updateRanges = ranges;
    s.start = offset;
    s.count = itemSize;
    return;
  }
  const end = Math.max(s.start + s.count, offset + itemSize);
  s.start = Math.min(s.start, offset);
  s.count = end - s.start;
}

/** Habits of three's that make a drive stutter, undone. */
export function steady(r: WebGPURenderer): void {
  const { _bindings, _pipelines, _nodes, _attributes } = r as unknown as {
    _bindings: {
      _createBindings(groups: { bindings: UniformsGroup[] }[]): void;
    };
    _pipelines: {
      _releasePipeline(p: unknown): void;
      _releaseProgram(p: unknown): void;
    };
    _nodes: { nodeBuilderCache: { delete(k: unknown): boolean } };
    _attributes: {
      get(a: unknown): { version?: number };
      update(a: { version: number; usage: number }, type: number): void;
    };
  };
  const bind = _bindings._createBindings.bind(_bindings);
  _bindings._createBindings = (groups) => {
    for (const { bindings } of groups)
      for (const b of bindings) if (b.isUniformsGroup) oneStretch(b);
    bind(groups);
  };
  // A shader is freed with the last object drawing it, so what the loading warmed up (one-instance stand-ins) compiled
  // again on the road: kept, there is a bounded number of them.
  _pipelines._releasePipeline = _pipelines._releaseProgram = () => {};
  _nodes.nodeBuilderCache.delete = () => false;
  const { backend } = r as unknown as {
    backend: {
      createRenderPipeline(o: { object: object }, wait: unknown): void;
    };
  };
  const build = backend.createRenderPipeline.bind(backend);
  backend.createRenderPipeline = (o, wait) => {
    if (wait || !driving || 'isQuadMesh' in o.object)
      return build(o, wait ?? null);
    const later: Promise<unknown>[] = [];
    build(o, later);
    for (const p of later) {
      waiting++;
      const done = () => void waiting--;
      p.then(done, done);
    }
  };
  // Every buffer marked as changing is uploaded each frame, changed or not: only when its version says so.
  const update = _attributes.update.bind(_attributes);
  _attributes.update = (a, type) => {
    const had = _attributes.get(a).version;
    if (had === undefined || had < a.version) update(a, type);
  };
}

type Rows = DataTexture & {
  updateRanges: { start: number; count: number }[];
};
/** A data texture's `addUpdateRange`s of whole rows are uploaded as rows (three sends the whole texture). */
export function uploadRows(r: WebGPURenderer): void {
  if (!canCompute(r)) return;
  const backend = r.backend as unknown as {
    device: GPUDevice;
    get(t: Texture): { texture: GPUTexture; written?: boolean };
    updateTexture(t: Texture, options: unknown): void;
  };
  const whole = backend.updateTexture.bind(backend);
  backend.updateTexture = (t, options) => {
    const own = backend.get(t);
    const { image, updateRanges } = t as Rows;
    const width = image?.width as number;
    const data = image?.data as Float32Array<ArrayBuffer> | undefined;
    const row = data && data.length / image.height;
    const rows =
      own.written &&
      (t as Rows).isDataTexture &&
      !t.generateMipmaps &&
      updateRanges.length > 0 &&
      updateRanges.every((u) => u.start % row! === 0 && u.count % row! === 0);
    if (!rows) {
      whole(t, options);
      own.written = true;
      return;
    }
    const bytes = data!.BYTES_PER_ELEMENT;
    for (const { start, count } of updateRanges)
      backend.device.queue.writeTexture(
        { texture: own.texture, origin: { x: 0, y: start / row! } },
        data!,
        { offset: start * bytes, bytesPerRow: row! * bytes },
        { width, height: count / row! },
      );
  };
}
