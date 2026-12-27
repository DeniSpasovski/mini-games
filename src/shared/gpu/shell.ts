import type { Material, Texture } from 'three';
import { NodeMaterial } from 'three/webgpu';
import { texture, uniform } from 'three/tsl';
import { hooked } from './hooks';
import { gpuRecipe } from './switch';
import type { F, V2, V3, V4 } from './types';

/** For the counterparts of `ShaderMaterial`s: a bare material with the source's way of drawing. */
export function shell(src: Material): NodeMaterial {
  const m = new NodeMaterial();
  m.side = src.side;
  m.blending = src.blending;
  m.blendSrc = src.blendSrc;
  m.blendDst = src.blendDst;
  m.blendEquation = src.blendEquation;
  m.transparent = src.transparent;
  m.depthTest = src.depthTest;
  m.depthWrite = src.depthWrite;
  m.polygonOffset = src.polygonOffset;
  m.polygonOffsetFactor = src.polygonOffsetFactor;
  m.polygonOffsetUnits = src.polygonOffsetUnits;
  m.fog = false;
  return m;
}

/** A shell that places its vertices itself (`vertexNode`): no instance matrix, no model matrix. */
export function looseShell(src: Material): NodeMaterial {
  const m = shell(src);
  hooked(m).setupPosition = () => undefined;
  return m;
}

type Reader = ReturnType<typeof texture> & { clone(): Reader };
/**
 * A texture asked for again at every draw, for one that arrives late or differs by material: `now` names it. three
 * refreshes the node itself only, and what a shader reads are its copies (`sample`, `load`).
 */
export function liveTexture(
  first: Texture,
  now: (f: { material: Material }) => Texture | null | undefined,
): ReturnType<typeof texture> {
  const live = (node: Reader): Reader => {
    const own = node.clone.bind(node);
    node.clone = () => live(own());
    node.onObjectUpdate(
      ((f: { material: Material }) => now(f) ?? undefined) as never,
    );
    return node;
  };
  return live(texture(first) as unknown as Reader);
}

/** The uniforms of a GLSL hook or `ShaderMaterial`, as its `gpuMaterial` data (`sameShader`: see `GpuRecipe`). */
export type Uniforms = Record<string, { value: unknown }>;
type Data = { uniforms: Uniforms };
type Sampled = {
  sample(uv: unknown): V4 & { grad(x: unknown, y: unknown): V4 };
  load(at: unknown): V4;
};

/** Those uniforms as shader values, read from the material being drawn: `sameShader` materials keep their own. */
export function uniformsOf(data: Data) {
  const made = new Map<string, unknown>();
  const now = (k: string) => (f: { material: Material }) =>
    (gpuRecipe(f.material)?.data as Data | undefined)?.uniforms[k]?.value ??
    data.uniforms[k].value;
  const get = <T>(k: string, make: () => unknown): T => {
    if (!made.has(k)) made.set(k, make());
    return made.get(k) as T;
  };
  const value = <T>(k: string): T =>
    get<T>(k, () => {
      const v = data.uniforms[k].value as { clone?(): unknown };
      return uniform((v.clone ? v.clone() : v) as never).onObjectUpdate(
        now(k) as never,
      );
    });
  return {
    f: (k: string) => value<F>(k),
    v2: (k: string) => value<V2>(k),
    v3: (k: string) => value<V3>(k),
    v4: (k: string) => value<V4>(k),
    map: (k: string) =>
      get<Sampled>(k, () =>
        liveTexture(
          data.uniforms[k].value as Texture,
          now(k) as () => Texture | null,
        ),
      ),
  };
}
