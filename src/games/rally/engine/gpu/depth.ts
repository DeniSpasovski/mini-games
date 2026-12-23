import {
  DoubleSide,
  BackSide,
  FrontSide,
  type Camera,
  type Material,
  type Object3D,
  type Scene,
  type Side,
  type WebGLRenderTarget,
} from 'three';
import type { NodeMaterial, WebGPURenderer } from 'three/webgpu';
import { diffuseColor, vec3, vec4 } from 'three/tsl';
import { hooked } from '../../../../shared/gpu/hooks';
import { gpuRecipe } from './switch';

/**
 * What a material leaves in a depth map (the sun's shadow maps, the ground occlusion's three maps): a twin of it with
 * the same place, sway, shape and holes, and nothing else. three's own shadow material knows none of the recipes'
 * vertex steps, and `customDepthMaterial` is `WebGLRenderer`'s alone.
 */

const twins = new WeakMap<Material, Partial<Record<Side, Material>>>();
const sources = new WeakMap<Material, Material>();

/** The material `m` is the depth twin of. */
export const twinOf = (m: Material): Material | undefined => sources.get(m);

/** Does it have holes (its picture's alpha)? */
const holed = (m: Material): boolean => m.alphaTest > 0 || m.alphaHash;

/** Recipes that move the vertices: their twins need a shader of their own. */
const SHAPED = new Set(['house', 'hand flag', 'water']);

/** What a twin's shader depends on (`shaderKey`): most of them are the same one. */
export function twinKey(src: Material, own: (m: Material) => string): string {
  const r = gpuRecipe(src);
  const d = src.defines ?? {};
  const shaped =
    holed(src) ||
    r?.variants ||
    'RALLY_WIND' in d ||
    'RALLY_LOD_FADE' in d ||
    [r, ...(r?.more ?? [])].some((x) => x && SHAPED.has(x.kind));
  return shaped ? `depth|${own(src)}` : 'depth';
}

function twin(src: Material, side: Side): Material {
  let sides = twins.get(src);
  if (!sides) twins.set(src, (sides = {}));
  const had = sides[side];
  if (had?.version === src.version) return had;
  const t = had ?? (Object.create(Object.getPrototypeOf(src)) as Material);
  const { uuid } = t;
  Object.assign(t, src);
  if (had) (t as { uuid: string }).uuid = uuid;
  else {
    Object.defineProperty(t, 'id', { value: `depth ${side} ${src.id}` });
    (t as { uuid: string }).uuid = `${src.uuid}-${side}`;
    src.addEventListener('dispose', () => t.dispose());
  }
  // (the source's listeners came along)
  (t as unknown as { _listeners?: object })._listeners = undefined;
  t.side = side;
  t.transparent = false;
  t.alphaToCoverage = false;
  t.depthWrite = t.depthTest = true;
  t.polygonOffset = false;
  t.allowOverride = false;
  sources.set(t, src);
  sides[side] = t;
  return t;
}

/** Strips a converted material down to its depth. */
export function onlyDepth(node: NodeMaterial, src: Material): void {
  const h = hooked(node) as unknown as Record<string, unknown>;
  if (node.fragmentNode) node.fragmentNode = vec4(0);
  if (!holed(src))
    h.setupDiffuseColor = () => {
      diffuseColor.assign(vec4(0, 0, 0, 1));
    };
  h.setupAmbientOcclusion = h.setupVariants = () => {};
  h.setupLighting = () => vec3(0);
  node.lights = node.fog = false;
}

/** The face a material casts with, as three picks it. */
const castSide = (m: Material): Side =>
  m.shadowSide ??
  (m.side === FrontSide
    ? BackSide
    : m.side === BackSide
      ? FrontSide
      : DoubleSide);

/** What a shadow pass draws for `m` (null: three's own, for a material that has no twin). */
export function shadowTwin(m: Material): Material | null {
  return (m as { isNodeMaterial?: boolean }).isNodeMaterial
    ? null
    : twin(m, castSide(m));
}

/** The depth of `scene` as `camera` sees it, both faces, into `target`. */
export function renderDepth(
  renderer: unknown,
  scene: Scene,
  camera: Camera,
  target: WebGLRenderTarget,
): void {
  const r = renderer as WebGPURenderer;
  const was = r.getRenderTarget();
  const own = r.getRenderObjectFunction();
  r.setRenderObjectFunction(
    (object: Object3D, s, c, geometry, material, group, lights, clip, pass) =>
      r.renderObject(
        object,
        s,
        c,
        geometry,
        (material as { isNodeMaterial?: boolean }).isNodeMaterial
          ? material
          : twin(material, DoubleSide),
        group,
        lights,
        clip,
        pass,
      ),
  );
  r.setRenderTarget(target as never);
  r.render(scene, camera);
  r.setRenderTarget(was);
  r.setRenderObjectFunction(own);
}
