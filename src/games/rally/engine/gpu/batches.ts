import {
  Frustum,
  Matrix4,
  Sphere,
  BatchedMesh,
  type BufferGeometry,
  type Camera,
  type DataTexture,
  type Material,
  type WebGLCoordinateSystem,
} from 'three';

/**
 * What a `BatchedMesh` of scenery (world/static-batch.ts, the barrier pieces) draws for one camera. three works out every
 * piece's place and tests it again for every pass of every frame, and draws them in the order they were added; here the
 * places are worked out once, the pieces of one model stand together (one instanced draw instead of hundreds), and the
 * list is only uploaded when it is another one.
 */

type Inner = BatchedMesh & {
  _instanceInfo: { visible: boolean; active: boolean; geometryIndex: number }[];
  _geometryInfo: { start: number; count: number }[];
  _matricesTexture: DataTexture;
  _visibilityChanged: boolean;
  _mergedDrawStarts: Int32Array;
  _mergedDrawCounts: Int32Array;
  _mergedDrawInstanceCounts: Int32Array;
  _mergedDrawCount: number;
  _multiDrawCount: number;
  _multiDrawBytesPerElement: number;
  _updateDrawParameters(
    camera: Camera,
    geometry: BufferGeometry,
    material: Material,
    format?: string,
    list?: DataTexture,
  ): void;
  _getIndirectTexture(depth: number): DataTexture;
};

/** The pieces that may be drawn, those of one model together. */
interface Pieces {
  /** Per piece: its bounding sphere (the batch's own space). */
  spheres: Float32Array;
  ids: Uint32Array;
  models: Uint32Array;
  version: number;
}

const _frustum = new Frustum();
const _m = new Matrix4();
const _s = new Sphere();

/** The visible pieces of `b` by model, with their spheres. */
function piecesOf(b: Inner): Pieces {
  const ids: number[] = [];
  b._instanceInfo.forEach((p, i) => {
    if (p.visible && p.active) ids.push(i);
  });
  const model = (i: number) => b._instanceInfo[i].geometryIndex;
  ids.sort((p, q) => model(p) - model(q) || p - q);
  const spheres = new Float32Array(ids.length * 4);
  ids.forEach((id, i) => {
    b.getBoundingSphereAt(model(id), _s)!.applyMatrix4(b.getMatrixAt(id, _m));
    spheres.set([_s.center.x, _s.center.y, _s.center.z, _s.radius], i * 4);
  });
  return {
    spheres,
    ids: Uint32Array.from(ids),
    models: Uint32Array.from(ids, model),
    version: b._matricesTexture.version,
  };
}

/** Gives a batch the draw list above. False: a batch it is not for (sorted every frame, or with a hook of its own). */
export function quickBatch(mesh: BatchedMesh): boolean {
  const b = mesh as Inner;
  if (
    b.sortObjects ||
    b.onBeforeRender !== BatchedMesh.prototype.onBeforeRender
  )
    return false;
  // (three's marks the list for uploading, the same or not)
  b.onBeforeRender = () => {};
  const slow = b._updateDrawParameters;
  let pieces: Pieces | null = null;
  b._updateDrawParameters = (camera, geometry, material, format, list) => {
    if (
      format !== 'merged' ||
      !list ||
      b.sortObjects ||
      (material as { wireframe?: boolean }).wireframe ||
      'isArrayCamera' in camera
    ) {
      // (three's own way forgets that something was shown or hidden)
      pieces = null;
      slow.call(b, camera, geometry, material, format, list);
      return;
    }
    if (
      !pieces ||
      b._visibilityChanged ||
      pieces.version !== b._matricesTexture.version
    )
      pieces = piecesOf(b);
    b._visibilityChanged = false;
    const { spheres, ids, models } = pieces;
    const cull = b.perObjectFrustumCulled;
    if (cull)
      _frustum.setFromProjectionMatrix(
        _m
          .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
          .multiply(b.matrixWorld),
        camera.coordinateSystem as typeof WebGLCoordinateSystem,
        camera.reversedDepth,
      );
    const { planes } = _frustum;
    const bytes = geometry.index ? geometry.index.array.BYTES_PER_ELEMENT : 1;
    const order = list.image.data as unknown as Uint32Array;
    const starts = b._mergedDrawStarts;
    const counts = b._mergedDrawCounts;
    const copies = b._mergedDrawInstanceCounts;
    let n = 0;
    let draws = 0;
    let last = -1;
    let changed = list.version === 0;
    next: for (let i = 0; i < ids.length; i++) {
      if (cull) {
        const x = spheres[i * 4];
        const y = spheres[i * 4 + 1];
        const z = spheres[i * 4 + 2];
        const r = -spheres[i * 4 + 3];
        for (let p = 0; p < 6; p++) {
          const { normal, constant } = planes[p];
          if (normal.x * x + normal.y * y + normal.z * z + constant < r)
            continue next;
        }
      }
      const model = models[i];
      if (model === last) copies[draws - 1]++;
      else {
        const { start, count } = b._geometryInfo[model];
        starts[draws] = start * bytes;
        counts[draws] = count;
        copies[draws++] = 1;
        last = model;
      }
      if (order[n] !== ids[i]) {
        order[n] = ids[i];
        changed = true;
      }
      n++;
    }
    if (changed) list.needsUpdate = true;
    b._multiDrawCount = n;
    b._mergedDrawCount = draws;
    b._multiDrawBytesPerElement = bytes;
  };
  return true;
}

/** The list a batch draws from in a render `depth` deep (a shadow pass inside the frame has its own). */
export function batchList(mesh: BatchedMesh, depth: number): DataTexture {
  const b = mesh as Inner;
  return b._getIndirectTexture(b.perObjectFrustumCulled ? depth : 0);
}

/** Works out what `mesh` draws for `camera`, for a draw that is issued as it was. */
export function cullBatch(
  mesh: BatchedMesh,
  camera: Camera,
  material: Material,
  list: DataTexture,
): number {
  const b = mesh as Inner;
  b._updateDrawParameters(camera, b.geometry, material, 'merged', list);
  return b._mergedDrawCount;
}

export const batchPlaces = (mesh: BatchedMesh): number =>
  (mesh as Inner)._matricesTexture.version;
