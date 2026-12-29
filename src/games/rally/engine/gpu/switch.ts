import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Points,
  type BufferGeometry,
  type Material,
} from 'three';
import {
  ASKED_RENDERER,
  gpuMaterial,
  type RendererKind,
} from '../../../../shared/gpu/switch';

export * from '../../../../shared/gpu/switch';

/** The renderer the address asks for; not `webgl2`, the other games' test mode: rally's trees need compute passes. */
const ASKED = ASKED_RENDERER === 'webgl2' ? null : ASKED_RENDERER;

/** Rally's own is WebGPU. What a page really draws with: `gpuBackend` (`prepareRenderer` may have to take WebGL). */
export const RENDERER: RendererKind = ASKED ?? 'webgpu';

/** Rally's WebGPU backend (engine/gpu/backend.ts), a chunk of its own, loaded only by a page that draws with it. */
type Backend = typeof import('./backend');
let backend: Backend | null = null;

/** Set for this tab once it lost a WebGPU device. */
const LOST = 'rally.webgpu-lost';

/** A device was lost (driver reset, no memory left): this tab's next pages draw with WebGL, they may lose it again. */
export function noteLostDevice(): void {
  try {
    sessionStorage.setItem(LOST, '1');
  } catch {
    // No storage: the next page tries WebGPU again.
  }
}

function lostDevice(): boolean {
  try {
    return sessionStorage.getItem(LOST) !== null;
  } catch {
    return false;
  }
}

/** Phones and tablets on Android: the WebGPU stages are too heavy for them yet (very slow, or the tab dies). */
const onAndroid = (): boolean => /android/i.test(navigator.userAgent);

/** Why this page cannot draw the stages with WebGPU, null = it can. */
async function unable(): Promise<string | null> {
  // (`?renderer=webgpu` still tries it)
  if (!ASKED && onAndroid()) return 'WebGPU is off on Android for now';
  const { gpu } = navigator as { gpu?: GPU };
  const adapter = await gpu?.requestAdapter();
  if (!adapter) return 'no WebGPU in this browser';
  // The trees are indirect draws that start part way into a list.
  if (!adapter.features.has('indirect-first-instance'))
    return 'no WebGPU for the trees here';
  if (ASKED) return null;
  if (adapter.info.isFallbackAdapter) return 'WebGPU has no graphics card here';
  return lostDevice() ? 'WebGPU was lost in this tab' : null;
}

/**
 * Before every `createRenderer`: the WebGPU backend's code and a started renderer. Where it cannot start the page draws
 * with `WebGLRenderer` (not three's own WebGL 2 fallback: the trees need compute passes).
 */
export async function prepareRenderer(quality: {
  antialias: boolean;
}): Promise<void> {
  if (RENDERER === 'webgl') return;
  try {
    const why = backend ? null : await unable();
    if (why) throw new Error(why);
    const b = backend ?? (await import('./backend'));
    await b.prepare(quality.antialias);
    backend = b;
  } catch (e) {
    backend = null;
    console.info(`rally: drawing with WebGL (${(e as Error).message})`);
  }
}

/** The WebGPU backend, null on a page that draws with `WebGLRenderer`. */
export function gpuBackend(): Backend | null {
  return backend;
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
