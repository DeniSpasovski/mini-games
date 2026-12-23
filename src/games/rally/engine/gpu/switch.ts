import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Points,
  type BufferGeometry,
  type Material,
} from 'three';
import { gpuMaterial, RENDERER } from '../../../../shared/gpu/switch';

export * from '../../../../shared/gpu/switch';

/** Rally's WebGPU backend (engine/gpu/backend.ts), a chunk of its own, loaded only by `?renderer=` (shared/gpu/switch.ts). */
type Backend = typeof import('./backend');
let backend: Backend | null = null;

/** Can the browser draw the stages with WebGPU? The trees are indirect draws that start part way into a list. */
async function able(): Promise<boolean> {
  const { gpu } = navigator as { gpu?: GPU };
  const adapter = await gpu?.requestAdapter();
  return !!adapter?.features.has('indirect-first-instance');
}

/** Before every `createRenderer`: the WebGPU backend's code and a started renderer, when the page asks for it. */
export async function prepareRenderer(quality: {
  antialias: boolean;
}): Promise<void> {
  if (RENDERER === 'webgl') return;
  if (!backend && RENDERER === 'webgpu' && !(await able())) {
    console.warn('rally: no WebGPU for the trees here, drawing with WebGL');
    return;
  }
  backend ??= await import('./backend');
  await backend.prepare(quality.antialias);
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
