import {
  BufferAttribute,
  type BufferGeometry,
  InstancedBufferAttribute,
  MeshBasicMaterial,
  type Object3D,
  OrthographicCamera,
  Scene,
  StaticDrawUsage,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

/**
 * Lets a still shape's vertices go from the page once the graphics card has them (three keeps both for good). Only with
 * `WebGLRenderer`, for a page that draws one stage and reloads when its context is lost, and only where nothing reads or
 * writes the arrays afterwards. Per-instance and changing arrays stay.
 */
export function freeOnUpload(g: BufferGeometry): void {
  // Bounds are worked out from the vertices when first asked for: ask now.
  if (!g.boundingBox) g.computeBoundingBox();
  if (!g.boundingSphere) g.computeBoundingSphere();
  for (const a of [...Object.values(g.attributes), g.index])
    if (
      a instanceof BufferAttribute &&
      !(a instanceof InstancedBufferAttribute) &&
      a.usage === StaticDrawUsage
    )
      a.onUpload(free);
}

/** An empty array of the same kind (three still asks a freed one for its element size). */
function free(this: BufferAttribute): void {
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
