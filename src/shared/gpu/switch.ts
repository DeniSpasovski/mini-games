import type { CoordinateSystem, Material, WebGLRenderer } from 'three';

/**
 * Which renderer a page draws with, and the WebGPU counterparts of its patched materials. `?renderer=webgpu`: three's
 * `WebGPURenderer`, loaded only then; `?renderer=webgl2`: the same renderer on its WebGL 2 fallback (browsers without
 * WebGPU get it by themselves); `?renderer=webgl`: `WebGLRenderer`. Without it the game's own: `WebGLRenderer`, in rally
 * WebGPU (its engine/gpu/switch.ts).
 *
 * A game keeps its materials: `gpuMaterial` names the counterpart of a patched one, and its WebGPU backend builds it when
 * three converts the material (rally: engine/gpu/materials.ts, the other games: `PictureLibrary` in picture.ts).
 */
export type RendererKind = 'webgl' | 'webgpu' | 'webgl2';

/** The renderer the page's address asks for, null = the game's own. */
export const ASKED_RENDERER: RendererKind | null = (() => {
  const v =
    typeof location === 'undefined'
      ? null
      : new URLSearchParams(location.search).get('renderer');
  return v === 'webgl' || v === 'webgpu' || v === 'webgl2' ? v : null;
})();

export const RENDERER: RendererKind = ASKED_RENDERER ?? 'webgl';

/** Is this one of `WebGPURenderer`'s (whatever backend it runs on)? */
export function isGpu(renderer: unknown): boolean {
  return !!(renderer as { isWebGPURenderer?: boolean } | null)
    ?.isWebGPURenderer;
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

/** Gives a disposed renderer's WebGL context back at once: browsers keep only so many (a WebGPU device goes with `dispose`). */
export function freeContext(renderer: WebGLRenderer): void {
  if (!isGpu(renderer)) return renderer.forceContextLoss();
  const { backend } = renderer as unknown as {
    backend: { gl?: WebGL2RenderingContext | null };
  };
  backend.gl?.getExtension('WEBGL_lose_context')?.loseContext();
}

/** The largest anisotropy, whatever the renderer. */
export function maxAnisotropy(renderer: WebGLRenderer): number {
  return isGpu(renderer)
    ? (renderer as unknown as { getMaxAnisotropy(): number }).getMaxAnisotropy()
    : renderer.capabilities.getMaxAnisotropy();
}

/** What the WebGPU counterpart of a patched material needs to know. */
export interface GpuRecipe {
  /** Its builder in the backend's recipes. */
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
