import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Points,
  type BufferGeometry,
  type CoordinateSystem,
  type Material,
  type WebGLRenderer,
} from 'three';
import { urlParam } from '../url-param';

/**
 * Which renderer the page draws with. `?renderer=webgpu`: three's `WebGPURenderer` (engine/gpu/backend.ts, a chunk of its
 * own, loaded only then); `?renderer=webgl2`: the same renderer on its WebGL 2 fallback (browsers without WebGPU get it by
 * themselves); without it `WebGLRenderer`.
 *
 * The rest of the game keeps its materials: `gpuMaterial` names the WebGPU counterpart of a patched one, and the
 * backend builds it when three converts the material (engine/gpu/materials.ts).
 */
export type RendererKind = 'webgl' | 'webgpu' | 'webgl2';

export const RENDERER: RendererKind = (() => {
  const v = typeof location === 'undefined' ? null : urlParam('renderer');
  return v === 'webgpu' || v === 'webgl2' ? v : 'webgl';
})();

type Backend = typeof import('./backend');
let backend: Backend | null = null;

/** Before every `createRenderer`: the WebGPU backend's code and a started renderer, when the page asks for it. */
export async function prepareRenderer(quality: {
  antialias: boolean;
}): Promise<void> {
  if (RENDERER === 'webgl') return;
  backend ??= await import('./backend');
  await backend.prepare(quality.antialias);
}

/** The WebGPU backend, null on a page that draws with `WebGLRenderer`. */
export function gpuBackend(): Backend | null {
  return backend;
}

/** Is this one of `WebGPURenderer`'s (whatever backend it runs on)? */
export function isGpu(renderer: unknown): boolean {
  return !!(renderer as { isWebGPURenderer?: boolean }).isWebGPURenderer;
}

/** Which way `WebGPURenderer`'s clip space runs on the backend it got. */
export const coordinatesOf = (renderer: unknown): CoordinateSystem =>
  (renderer as { coordinateSystem: CoordinateSystem }).coordinateSystem;

/** The renderer's WebGL context, null under `WebGPURenderer`: for timers, queries and uploads three has no call for. */
export function glOf(renderer: WebGLRenderer): WebGL2RenderingContext | null {
  return isGpu(renderer)
    ? null
    : (renderer.getContext() as WebGL2RenderingContext);
}

/** The largest anisotropy, whatever the renderer. */
export function maxAnisotropy(renderer: WebGLRenderer): number {
  return isGpu(renderer)
    ? (renderer as unknown as { getMaxAnisotropy(): number }).getMaxAnisotropy()
    : renderer.capabilities.getMaxAnisotropy();
}

/** What the WebGPU counterpart of a patched material needs to know. */
export interface GpuRecipe {
  /** Its builder in engine/gpu/materials.ts. */
  kind: string;
  /**
   * The uniforms and options the GLSL hook closes over. A shader for each, unless it has `sameShader`: materials with the
   * same one share a shader, and the recipe reads the data of the material being drawn.
   */
  data?: unknown;
  /** Its geometry holds every variant of an asset (`variantId`), each instance shows one (`instVariant`). */
  variants?: boolean;
  /** Recipes that go on top (`gpuAlso`), in order. */
  more?: { kind: string; data?: unknown }[];
}

const recipes = new WeakMap<Material, GpuRecipe>();

/** A copy of `from` that draws as it does (`clone()` leaves the recipe out); `variants`: one of a set shows per instance. */
export function gpuCopy<T extends Material>(
  copy: T,
  from: Material,
  variants = false,
): T {
  const r = recipes.get(from);
  recipes.set(copy, {
    kind: 'plain',
    ...r,
    variants: variants || r?.variants,
  });
  return copy;
}

/** Names a material's WebGPU counterpart (next to its `onBeforeCompile`; like that one, `clone()` leaves it out). */
export function gpuMaterial<T extends Material>(
  material: T,
  kind: string,
  data?: unknown,
): T {
  recipes.set(material, { kind, data });
  return material;
}

/** One more recipe on top of the material's own (a hook that runs the one before it first). */
export function gpuAlso<T extends Material>(
  material: T,
  kind: string,
  data?: unknown,
): T {
  const r = recipes.get(material) ?? { kind: 'plain' };
  recipes.set(material, { ...r, more: [...(r.more ?? []), { kind, data }] });
  return material;
}

export function gpuRecipe(material: Material): GpuRecipe | undefined {
  return recipes.get(material);
}

/**
 * `Points` whose material gives them a size in pixels. WebGPU has only one-pixel points: there each is a quad, its place
 * in the `place` attribute and its corner (-1..1) in `position`, drawn by the recipe `kind`.
 */
export function pixelPoints<M extends Material>(
  g: BufferGeometry,
  material: M,
  kind?: string,
): Points<BufferGeometry, M> {
  if (kind) gpuMaterial(material, kind);
  if (!backend) return new Points(g, material);
  const q = new InstancedBufferGeometry();
  q.setAttribute(
    'position',
    new BufferAttribute(
      new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]),
      3,
    ),
  );
  q.setIndex([0, 1, 2, 2, 1, 3]);
  for (const [name, a] of Object.entries(g.attributes))
    q.setAttribute(
      name === 'position' ? 'place' : name,
      new InstancedBufferAttribute(a.array, a.itemSize, a.normalized),
    );
  q.instanceCount = g.getAttribute('position').count;
  return new Mesh(q, material) as unknown as Points<BufferGeometry, M>;
}
