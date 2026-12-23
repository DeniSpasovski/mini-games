import {
  type BufferAttribute,
  type BufferGeometry,
  type InstancedMesh,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  type Object3D,
  StaticDrawUsage,
} from 'three';
import type { Node, NodeBuilder, NodeMaterial } from 'three/webgpu';
import {
  length,
  normalLocal,
  positionLocal,
  referenceAttribute,
  transformNormal,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import { hooked } from './hooks';
import type { V3 } from './types';

/**
 * Instanced meshes and their vertex buffers. WebGPU binds 8 buffers a draw; an asset with its variants, its wall layers
 * and its level fade has more attributes than that. `packAttributes` puts the ones that never change into one buffer as
 * a mesh first draws, and `placeInstances` binds the instance matrix as an attribute whatever the count (three would
 * build a shader for every mesh instead).
 */

type Placed = Object3D & { isInstancedMesh?: boolean };
const instanced = (b: NodeBuilder): InstancedMesh | null =>
  (b.object as Placed)?.isInstancedMesh ? (b.object as InstancedMesh) : null;

type Matrix = Node<'mat4'> & { element(i: number): Node<'vec4'> };
/**
 * The instance's matrix (one node for every use: each more would bind the matrix again, four of the 16 attributes a
 * shader may have).
 */
export const placed = referenceAttribute(
  'instanceMatrix',
  'mat4',
) as unknown as Matrix;
const tinted = referenceAttribute('instanceColor', 'vec3');

/** The instance's place and its scale along each axis (0 and 1 for a plain mesh). */
export function instanceOf(b: NodeBuilder): { at: V3; scale: V3 } {
  if (!instanced(b))
    return {
      at: vec3(0) as unknown as V3,
      scale: vec3(1) as unknown as V3,
    };
  const m = placed;
  const axis = (i: number) => length(m.element(i).xyz);
  return {
    at: m.element(3).xyz as unknown as V3,
    scale: vec3(axis(0), axis(1), axis(2)).toVar() as unknown as V3,
  };
}

/** `f` on the vertex in the model's own space, before its instance places it. */
export function before(node: NodeMaterial, f: (b: NodeBuilder) => void): void {
  const h = hooked(node);
  const own = h.setupPosition.bind(node);
  h.setupPosition = (b) => {
    f(b);
    return own(b);
  };
}

/** Places a material's instances; three's own step sees a plain mesh. */
export function placeInstances(node: NodeMaterial): void {
  const h = hooked(node);
  const own = h.setupPosition.bind(node);
  h.setupPosition = (b) => {
    const mesh = instanced(b);
    if (!mesh) return own(b);
    (mesh as Placed).isInstancedMesh = false;
    let r: unknown;
    try {
      r = own(b);
    } finally {
      (mesh as Placed).isInstancedMesh = true;
    }
    const m = placed;
    positionLocal.assign(m.mul(vec4(positionLocal, 1)).xyz);
    if (b.geometry!.hasAttribute('normal'))
      normalLocal.assign(transformNormal(normalLocal, m as never));
    if (mesh.instanceColor)
      varyingProperty('vec3', 'vInstanceColor').assign(tinted as never);
    return r;
  };
}

type Attribute = BufferAttribute | InterleavedBufferAttribute;
/** What three keeps of a mesh it draws (`RenderObject`). */
interface Drawn {
  geometry: BufferGeometry;
  attributes: Attribute[] | null;
  vertexBuffers: (BufferAttribute | InterleavedBuffer)[] | null;
}
const MOST_BUFFERS = 8;
/** By the first attribute, then all their ids: geometries that share their attributes share the packed buffer. */
const packs = new WeakMap<BufferAttribute, Map<string, Pack>>();
interface Pack {
  buffer: InterleavedBuffer;
  views: InterleavedBufferAttribute[];
}

function pack(list: BufferAttribute[]): Pack {
  const key = list.map((a) => a.id).join();
  let known = packs.get(list[0]);
  if (!known) packs.set(list[0], (known = new Map()));
  const made = known.get(key);
  if (made) return made;
  const stride = list.reduce((n, a) => n + a.itemSize, 0);
  const count = list[0].count;
  const data = new Float32Array(stride * count);
  let at = 0;
  const starts: number[] = [];
  for (const a of list) {
    starts.push(at);
    for (let i = 0; i < count; i++)
      for (let k = 0; k < a.itemSize; k++)
        data[i * stride + at + k] = a.getComponent(i, k);
    at += a.itemSize;
  }
  const buffer = new InterleavedBuffer(data, stride);
  const p: Pack = {
    buffer,
    views: list.map(
      (a, i) => new InterleavedBufferAttribute(buffer, a.itemSize, starts[i]),
    ),
  };
  known.set(key, p);
  return p;
}

const still = (a: Attribute): a is BufferAttribute =>
  !(a as InterleavedBufferAttribute).isInterleavedBufferAttribute &&
  !(a as { isInstancedBufferAttribute?: boolean }).isInstancedBufferAttribute &&
  !(a as { isStorageBufferAttribute?: boolean }).isStorageBufferAttribute &&
  (a as BufferAttribute).usage === StaticDrawUsage;

const keep = new WeakMap<BufferGeometry, Pack>();
/** Brings a drawn mesh under the limit; `free` drops a packed buffer when its geometry goes. */
export function packAttributes(
  d: Drawn,
  free: (b: InterleavedBuffer) => void,
): void {
  const list = d.attributes;
  if (!list || !d.vertexBuffers || d.vertexBuffers.length <= MOST_BUFFERS)
    return;
  const count = list[0].count;
  const some = list.filter((a) => still(a) && a.count === count);
  const p = pack(some as BufferAttribute[]);
  if (!keep.has(d.geometry)) {
    keep.set(d.geometry, p);
    const gone = () => {
      d.geometry.removeEventListener('dispose', gone);
      keep.delete(d.geometry);
      free(p.buffer);
    };
    d.geometry.addEventListener('dispose', gone);
  }
  d.attributes = list.map((a) => {
    const i = some.indexOf(a as never);
    return i < 0 ? a : p.views[i];
  });
  d.vertexBuffers = [
    ...new Set(
      d.attributes.map((a) =>
        (a as InterleavedBufferAttribute).isInterleavedBufferAttribute
          ? ((a as InterleavedBufferAttribute).data as InterleavedBuffer)
          : (a as BufferAttribute),
      ),
    ),
  ];
}
