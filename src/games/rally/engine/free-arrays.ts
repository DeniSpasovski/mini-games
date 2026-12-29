import {
  BufferAttribute,
  type BufferGeometry,
  InstancedBufferAttribute,
  StaticDrawUsage,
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
