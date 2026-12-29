import {
  type BatchedMesh,
  type DataTexture,
  Object3D,
  RenderObjectRefreshType,
  type BufferAttribute,
  type BufferGeometry,
  type Camera,
  type InstancedMesh,
  type Material,
  type Matrix4,
  type MeshStandardMaterial,
  type Scene,
} from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { Recorded, type Backend, type Drawn, type Recording } from './recorded';
import { batchList, batchPlaces, cullBatch, quickBatch } from './batches';

/**
 * Scenery that did not change, drawn without three's per-object work.
 *
 * three goes through every uniform, texture, buffer and pipeline setting of every node material for every draw. A piece
 * of the world needs none of it from one frame to the next: what moves (camera, light, wind, wetness) is in the uniforms
 * all shaders share. So a draw is kept, and issued as it is while its matrix, geometry, buffers and material are the
 * same (buffers that were only rewritten, like people turning, are uploaded); every half second or so, at a different
 * time for each object, it goes three's full way all the same.
 */

/** The groups of the scene that hold scenery, by name. */
const SCENERY = new Set(['road', 'terrain', 'scatter', 'trees']);
/** Time between two full refreshes of an object (ms): this to twice this. (Not counted in pictures: a frame draws several.) */
const REFRESH = 400;

interface Kept {
  o: RenderObject;
  source: Material;
  over: Material | null;
  sourceVersion: number;
  overVersion: number;
  context: unknown;
  lights: unknown;
  geometry: BufferGeometry;
  attributes: (BufferAttribute | null)[];
  versions: number[];
  /** Its picture may be drawn again (the start and finish clocks): that needs an upload. */
  picture: number;
  matrix: Float64Array;
  /** Has its instances' places bound as vertex buffers: rewritten, they need no more than an upload. */
  uploads: boolean;
  /** A batch: how deep its render was nested, its draw list there, and the version of its pieces' places. */
  batch: { depth: number; list: DataTexture; places: number } | null;
  /** The draw as it was recorded (recorded.ts). */
  recording: Recording | null;
  group: unknown;
  epoch: number;
  until: number;
}
interface RenderObject extends Drawn {
  camera: Camera;
  drawRange: unknown;
  group: unknown;
  onDispose: () => void;
  getAttributes(): unknown[];
  getNodeBuilderState(): object;
}
interface Inner {
  _objects: { get(...a: unknown[]): RenderObject };
  _nodes: {
    nodeFrame: { renderId: number; frameId: number };
    needsRefresh(o: RenderObject): RenderObjectRefreshType;
    updateBefore(o: RenderObject): void;
    updateForRender(o: RenderObject): void;
    updateAfter(o: RenderObject): void;
  };
  _geometries: { updateForRender(o: RenderObject): void };
  _bindings: { updateSharedForRender(o: RenderObject): void };
  _pipelines: { isReady(o: RenderObject): boolean };
  _textures: { updateTexture(t: unknown): void };
  _callDepth: number;
  _currentRenderContext: unknown;
  _currentRenderBundle: unknown;
  _currentSourceMaterial: Material | null;
  _handleObjectFunction: unknown;
  _renderObjectDirect: (...a: unknown[]) => void;
  backend: Backend & {
    destroyTexture(...a: unknown[]): void;
  };
  info: { update(o: unknown, count: number, instances: number): void };
}

export type DrawArgs = Parameters<WebGPURenderer['renderObject']>;

export class Unchanged {
  /** Draws issued from what was kept, and all of them (tests, the perf panel). */
  readonly stats = { kept: 0, all: 0 };
  /** Off: every draw goes three's way (A/B). */
  on = true;
  readonly recorded: Recorded;
  private readonly r: Inner;
  private readonly kept = new WeakMap<Object3D, Kept[] | null>();
  /** The render each shader's shared uniforms were last written in. */
  private readonly shared = new WeakMap<object, number>();
  /** Counts up when a texture is freed or a shared one replaced: whatever is bound may be gone. */
  private epoch = 0;
  /** Counts up when a shared texture is replaced, and the count each draw was last bound at. */
  private swaps = 0;
  private readonly bound = new WeakMap<RenderObject, number>();
  private serial = 0;

  constructor(renderer: WebGPURenderer) {
    const r = (this.r = renderer as unknown as Inner);
    const direct = r._renderObjectDirect.bind(r);
    const free = r.backend.destroyTexture.bind(r.backend);
    r.backend.destroyTexture = (...a) => {
      this.epoch++;
      free(...a);
    };
    // Unless a material has nodes of its own, three binds a draw's textures again only when the object, its material,
    // geometry or lights changed. A swapped shared texture it does not see, and the draw keeps reading the stand-in (a hill
    // map of "no sky": dark ground).
    const needs = r._nodes.needsRefresh.bind(r._nodes);
    r._nodes.needsRefresh = (o) => {
      const own = needs(o);
      if (this.bound.get(o) === this.swaps) return own;
      this.bound.set(o, this.swaps);
      return RenderObjectRefreshType.FULL;
    };
    this.recorded = new Recorded(r.backend);
    const was = r._handleObjectFunction;
    r._renderObjectDirect = (...a) => {
      direct(...a);
      this.learn(a);
    };
    if (was) r._handleObjectFunction = r._renderObjectDirect;
  }

  /** Every draw goes three's way once more and binds its textures again (one all shaders share is another one). */
  forget(): void {
    this.epoch++;
    this.swaps++;
  }

  /** Issues the draw as it was; false: it has to go three's way. */
  draw(args: DrawArgs): boolean {
    const [object, scene, camera, geometry, material, group, lights] = args;
    this.stats.all++;
    const list = this.kept.get(object);
    const r = this.r;
    if (!list || !this.on || r._currentRenderBundle !== null) return false;
    // (not while `compileAsync` collects)
    if (r._handleObjectFunction !== r._renderObjectDirect) return false;
    const over = material.allowOverride ? scene.overrideMaterial : null;
    const context = r._currentRenderContext;
    let k: Kept | undefined;
    for (const c of list)
      if (
        c.source === material &&
        c.over === over &&
        c.context === context &&
        c.group === group &&
        c.lights === lights
      ) {
        k = c;
        break;
      }
    if (!k) return false;
    // (a batch's marks its list as changed, or three's full way would draw the last pass's: not wanted here)
    if (!k.batch && object.onBeforeRender !== Object3D.prototype.onBeforeRender)
      object.onBeforeRender(
        r as never,
        scene,
        camera,
        geometry,
        material,
        group as never,
      );
    if (!this.same(k, object, geometry)) return false;
    const { o } = k;
    o.camera = camera;
    o.drawRange = geometry.drawRange;
    const state = o.getNodeBuilderState();
    const { renderId } = r._nodes.nodeFrame;
    const first = this.shared.get(state) !== renderId;
    if (first) {
      this.shared.set(state, renderId);
      r._nodes.updateBefore(o);
      r._nodes.updateForRender(o);
      r._bindings.updateSharedForRender(o);
    }
    let any = true;
    if (k.batch) {
      const { list } = k.batch;
      any = cullBatch(object as BatchedMesh, camera, material, list) > 0;
      r._textures.updateTexture(list);
    }
    if (k.batch) {
      if (any) r.backend.draw(o, r.info);
    } else k.recording = this.recorded.draw(o, r.info, k.recording);
    if (first) r._nodes.updateAfter(o);
    this.stats.kept++;
    return true;
  }

  private same(k: Kept, object: Object3D, geometry: BufferGeometry): boolean {
    if (
      k.epoch !== this.epoch ||
      k.geometry !== geometry ||
      k.sourceVersion !== k.source.version ||
      (k.over && k.overVersion !== k.over.version) ||
      k.picture !== pictureOf(k.source) ||
      this.now() >= k.until
    )
      return false;
    if (
      k.batch &&
      (k.batch.depth !== this.r._callDepth ||
        k.batch.places !== batchPlaces(object as BatchedMesh))
    )
      return false;
    const m = object.matrixWorld.elements;
    for (let i = 0; i < 16; i++) if (k.matrix[i] !== m[i]) return false;
    let i = 0;
    let rewritten = false;
    for (const name in geometry.attributes) {
      const a = geometry.attributes[name] as BufferAttribute;
      if (k.attributes[i] !== a) return false;
      if (k.versions[i] !== versionOf(a)) {
        k.versions[i] = versionOf(a);
        rewritten = true;
      }
      i++;
    }
    const { instanceMatrix, instanceColor } = object as InstancedMesh;
    for (const a of [geometry.index, instanceMatrix, instanceColor]) {
      if (k.attributes[i] !== (a ?? null)) return false;
      if (k.versions[i] !== versionOf(a)) {
        k.versions[i] = versionOf(a);
        rewritten = true;
      }
      i++;
    }
    if (i !== k.attributes.length) return false;
    if (rewritten) {
      if (!k.uploads) return false;
      this.r._geometries.updateForRender(k.o);
    }
    return true;
  }

  private clock = 0;
  private clockAt = -1;
  /** The time, read once a picture. */
  private now(): number {
    const { frameId } = this.r._nodes.nodeFrame;
    if (frameId !== this.clockAt) {
      this.clockAt = frameId;
      this.clock = performance.now();
    }
    return this.clock;
  }

  /** Keeps a draw three has just made. */
  private learn(a: unknown[]): void {
    const [object, material, scene, camera, lights, group, clipping, pass] =
      a as [
        Object3D,
        Material,
        Scene,
        Camera,
        unknown,
        unknown,
        unknown,
        unknown,
      ];
    const r = this.r;
    let list = this.kept.get(object);
    // (see-through and two-sided: three draws it twice, the back then the front, with `side` set to each in turn)
    if (pass === 'backSide') this.kept.set(object, (list = null));
    if (list === null || r._currentRenderBundle !== null) return;
    if (!list) {
      list = keeps(object) ? [] : null;
      this.kept.set(object, list);
      if (!list) return;
    }
    const source = r._currentSourceMaterial ?? material;
    const context = r._currentRenderContext;
    const o = r._objects.get(
      object,
      material,
      scene,
      camera,
      lights,
      context,
      clipping,
      pass,
    );
    if (!r._pipelines.isReady(o)) return;
    const over = source === material ? null : material;
    let k = list.find((c) => c.o === o);
    if (!k) {
      k = { o, recording: null as Recording | null } as Kept;
      k.attributes = [];
      k.versions = [];
      k.matrix = new Float64Array(16);
      const own = list;
      const gone = o.onDispose;
      const mine = k;
      o.onDispose = () => {
        const i = own.indexOf(mine);
        if (i >= 0) own.splice(i, 1);
        gone.call(o);
      };
      list.push(k);
    }
    const { geometry, instanceMatrix, instanceColor } = object as InstancedMesh;
    Object.assign(k, {
      source,
      over,
      sourceVersion: source.version,
      overVersion: over?.version ?? 0,
      picture: pictureOf(source),
      context,
      lights,
      geometry,
      group,
      uploads:
        !instanceMatrix ||
        o
          .getAttributes()
          .some(
            (x) =>
              x === instanceMatrix ||
              (x as { data?: unknown }).data === instanceMatrix,
          ),
      batch:
        'isBatchedMesh' in object
          ? {
              depth: r._callDepth,
              list: batchList(object as BatchedMesh, r._callDepth),
              places: batchPlaces(object as BatchedMesh),
            }
          : null,
      epoch: this.epoch,
      until: this.now() + REFRESH * (1 + (this.serial++ % 25) / 24),
    });
    k.matrix.set((object.matrixWorld as Matrix4).elements);
    k.attributes.length = k.versions.length = 0;
    for (const b of [
      ...Object.values(geometry.attributes),
      geometry.index,
      instanceMatrix,
      instanceColor,
    ]) {
      k.attributes.push((b as BufferAttribute) ?? null);
      k.versions.push(versionOf(b as BufferAttribute));
    }
  }
}

/** The version of a material's own pictures. */
function pictureOf(m: Material): number {
  const { map, emissiveMap } = m as MeshStandardMaterial;
  return (map?.version ?? 0) + (emissiveMap?.version ?? 0);
}

function versionOf(
  a: { version?: number; data?: { version: number } } | null | undefined,
): number {
  return a ? (a.data ? a.data.version : a.version!) : 0;
}

/** Whether an object is a piece of scenery nothing touches while it is drawn. */
function keeps(o: Object3D): boolean {
  if (
    'isSkinnedMesh' in o ||
    o.onAfterRender !== Object3D.prototype.onAfterRender
  )
    return false;
  // (the parked fleet's split into near and far copies touches its instances only, world/distance-cull.ts)
  const batch = 'isBatchedMesh' in o ? (o as BatchedMesh) : null;
  let hook = !!batch || o.onBeforeRender === Object3D.prototype.onBeforeRender;
  let top = o;
  for (; top.parent && !('isScene' in top.parent); top = top.parent)
    hook ||= !!top.userData.beforeRender;
  if (!hook) return false;
  return SCENERY.has(top.name) && (!batch || quickBatch(batch));
}
