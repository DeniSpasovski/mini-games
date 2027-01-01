import {
  BufferAttribute,
  type BufferGeometry,
  type DataArrayTexture,
  type DataTexture,
  InstancedBufferAttribute,
  type InterleavedBuffer,
  InterleavedBufferAttribute,
  MeshBasicMaterial,
  type Object3D,
  OrthographicCamera,
  Scene,
  StaticDrawUsage,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

let freeing = false;
/** Whether this page lets its copies go (`freeOnUpload`, `freePicture`). Set before the stage is built. */
export function setFreeArrays(on: boolean): void {
  freeing = on;
}
export const freesArrays = (): boolean => freeing;

/** Lets the pixels of a picture that never changes go with its next upload, where the page does that. */
export function freePicture(t: DataTexture | DataArrayTexture): void {
  if (!freeing) return;
  t.onUpdate = () => {
    // (new objects: the disk cache may still have to write the old ones)
    t.mipmaps = [];
    (t as { image: unknown }).image = { ...t.image, data: null };
  };
}

/**
 * Lets a still shape's vertices go from the page once the graphics card has them (three keeps both for good). Only with
 * `WebGLRenderer`, for a page that draws one stage and reloads when its context is lost, and only where nothing reads or
 * writes the arrays afterwards. Per-instance and changing arrays stay. `own`: no other shape has these arrays, so their
 * memory goes at once and not when the browser next cleans up (hundreds of MB wait for that while a stage loads).
 */
export function freeOnUpload(g: BufferGeometry, own = false): void {
  // Bounds are worked out from the vertices when first asked for: ask now.
  if (!g.boundingBox) g.computeBoundingBox();
  if (!g.boundingSphere) g.computeBoundingSphere();
  for (const a of [...Object.values(g.attributes), g.index])
    if (a instanceof InterleavedBufferAttribute)
      // (the packed ones, small-vertices.ts: each has its buffer to itself)
      a.data.onUpload(own ? freeNow : free);
    else if (
      a instanceof BufferAttribute &&
      !(a instanceof InstancedBufferAttribute) &&
      a.usage === StaticDrawUsage
    )
      a.onUpload(own ? freeNow : free);
}

function freeNow(this: BufferAttribute | InterleavedBuffer): void {
  const { array } = this;
  free.call(this);
  dropArray(array);
}

/** Gives an array's memory back at once: nothing may read it, or another view of its buffer, afterwards. */
export function dropArray(array: ArrayLike<number>): void {
  const { buffer } = array as Uint8Array;
  (buffer as { transfer?(size: number): unknown }).transfer?.(0);
}

/** An empty array of the same kind (three still asks a freed one for its element size). */
function free(this: BufferAttribute | InterleavedBuffer): void {
  this.array = new (this.array.constructor as Float32ArrayConstructor)(0);
}

/**
 * Uploads every shape under `root` now, hidden and far ones too, so what `freeOnUpload` marked goes before the rest of the
 * stage loads and not with the first frame. three uploads what it draws: one draw into a single pixel, all of it out of view.
 */
export function uploadShapes(renderer: WebGLRenderer, root: Object3D): void {
  const shown: [o: Object3D, visible: boolean, culled: boolean][] = [];
  root.traverse((o) => {
    shown.push([o, o.visible, o.frustumCulled]);
    o.visible = true;
    o.frustumCulled = false;
  });
  const { parent } = root;
  const scene = new Scene();
  const material = (scene.overrideMaterial = new MeshBasicMaterial());
  scene.add(root);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  camera.position.y = -1e5;
  camera.layers.enableAll();
  const target = new WebGLRenderTarget(1, 1);
  const before = renderer.getRenderTarget();
  const { shadowMap } = renderer;
  const shadows = shadowMap.autoUpdate;
  shadowMap.autoUpdate = false;
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(before);
  shadowMap.autoUpdate = shadows;
  target.dispose();
  material.dispose();
  parent?.add(root);
  for (const [o, visible, culled] of shown) {
    o.visible = visible;
    o.frustumCulled = culled;
  }
}
