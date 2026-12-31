import {
  BatchedMesh,
  Box3,
  Mesh,
  Sphere,
  type Material,
  type DataTexture,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import { freeOnUpload } from '../engine/free-arrays';

/** Road sub-groups whose meshes never change after the build: batched (world/static-batch.ts). */
const STATIC_ROAD_GROUPS = [
  'paths',
  'buildings',
  'barriers',
  'bridges',
  'cut-walls',
  'railways',
  'street-detail',
  'plazas',
  'gore',
  // Jackie: the v2 road network's tiles (world/v2/mesh.ts) and the Kew buildings
  'net',
  'kew-buildings',
  // Ajvatovci's lots at the start
  'start-row',
  // Petralica's start and the road to the motorway (their soil and grass films stay: drawn far to near, one over another)
  'ginovci',
  'petralica valley',
  'petralica hamlets',
];
/** Groups whose see-through meshes are batched too: paint lying on the road, drawn before the other see-through things. */
const PAINT_GROUPS = new Set(['net', 'markings']);
/** Tyre marks and carried mud (world/v2/turn-tracks.ts, mud-tracks.ts): thin films of one colour, their order does not show. */
const FILMS = new Set(['turnTracks', 'mudTracks']);
/** Groups whose triangle-soup (non-indexed) meshes are batched too (the building kit's soups). */
const SOUP_GROUPS = new Set([
  'kew-buildings',
  'start-row',
  'ginovci',
  'petralica valley',
  'petralica hamlets',
]);

/** The road's whole-map static meshes and those of its STATIC_ROAD_GROUPS, batched (the game and the map viewer). */
export function batchRoad(road: Object3D): void {
  batchStatic(road);
  batchStatic(road, { transparent: true, only: (m) => FILMS.has(m.name) });
  for (const name of STATIC_ROAD_GROUPS) {
    const g = road.getObjectByName(name);
    if (g)
      batchStatic(g, {
        transparent: PAINT_GROUPS.has(name),
        unindexed: SOUP_GROUPS.has(name),
      });
  }
  // The street paint, two or three draws per 256 m tile under the paths and the bridges (street-markings-mesh.ts): its
  // worn wheel paths are a faint film of one colour, so their blend order among themselves does not show.
  const marks: Object3D[] = [];
  road.traverse((o) => {
    if (o.name === 'markings') marks.push(o);
  });
  for (const g of marks) batchStatic(g, { transparent: true });
}

/**
 * Lets the page's copy of the road's vertices go once the graphics card has them (`freeOnUpload`): hundreds of MB on a
 * town stage, too much for a phone. Call after `batchRoad`, before the first frame draws them. A `userData.beforeRender` hook
 * may show and hide, not write vertices.
 */
export function releaseStaticRoad(road: Object3D): void {
  const m = road as Mesh;
  if (m.isMesh && !('isInstancedMesh' in m)) {
    // Bounds are worked out from the vertices when first asked for: ask now.
    const b = m as unknown as BatchedMesh;
    if (b.isBatchedMesh) {
      const box = new Box3();
      const sphere = new Sphere();
      for (let i = 0; i < b.instanceCount; i++) {
        b.getBoundingBoxAt(i, box);
        b.getBoundingSphereAt(i, sphere);
      }
      b.computeBoundingBox();
      b.computeBoundingSphere();
    }
    // (a batch copied its tiles into arrays of its own)
    freeOnUpload(m.geometry, b.isBatchedMesh);
  }
  for (const c of road.children) releaseStaticRoad(c);
}

/**
 * three sets a `BatchedMesh` up and sends its list of visible tiles for every pass, also with no tile in view or the same
 * ones as before: dozens of texture writes a frame, slow on a phone. From here on it does neither (WebGL; call once the
 * shaders are warm: a batch out of view at the start compiles its own in that set-up).
 */
export function skipIdleBatches(renderer: WebGLRenderer): void {
  const sent = new WeakMap<
    DataTexture,
    { version: number; list: Uint32Array }
  >();
  const draw = renderer.renderBufferDirect;
  renderer.renderBufferDirect = function (...args) {
    const b = args[4] as unknown as {
      isBatchedMesh?: boolean;
      _multiDrawCount: number;
      _indirectTexture: DataTexture;
    };
    if (b.isBatchedMesh) {
      const n = b._multiDrawCount;
      if (!n) return;
      const t = b._indirectTexture;
      const list = t.image.data as Uint32Array;
      const last = sent.get(t);
      let same = last?.list.length === n;
      for (let i = 0; same && i < n; i++) same = last!.list[i] === list[i];
      if (same) (t as { version: number }).version = last!.version;
      else sent.set(t, { version: t.version, list: list.slice(0, n) });
    }
    draw.apply(this, args);
  };
}

/**
 * The static meshes directly under `group` that share a material, shadow flags, layers and vertex layout -> one `BatchedMesh`
 * each: one multi-draw call per pass (WEBGL_multi_draw) instead of one draw per tile, still frustum-culled per tile
 * (three's per-object culling) and distance-culled per tile (world/distance-cull.ts `setVisibleAt`). Draw calls are
 * the main-thread cost (DETAILS.md "Performance rules"); a whole-map tile set (paths, buildings) was ~160 of them.
 * Transparent (unless `transparent`: a set whose draw order among its tiles does not show), multi-material,
 * non-indexed (unless `unindexed`: batched apart from the indexed ones) and hooked meshes stay as they are, and so does a
 * mesh alone in its set (unless `single`: it draws with the shader the batched ones have compiled). `only`: just these.
 * Returns the batches made.
 */
export function batchStatic(
  group: Object3D,
  {
    transparent = false,
    unindexed = false,
    single = false,
    only = (_: Mesh): boolean => true,
  } = {},
): BatchedMesh[] {
  group.updateMatrixWorld(true);
  const sets = new Map<string, Mesh[]>();
  for (const o of group.children) {
    const m = o as Mesh;
    if (
      !m.isMesh ||
      !only(m) ||
      (m as Partial<BatchedMesh>).isBatchedMesh ||
      'isInstancedMesh' in m ||
      Array.isArray(m.material) ||
      ((m.material as Material).transparent && !transparent) ||
      (!m.geometry.index && !unindexed) ||
      m.children.length ||
      m.onBeforeRender !== Mesh.prototype.onBeforeRender
    )
      continue;
    const layout = Object.entries(m.geometry.attributes)
      .map(([n, a]) => `${n}:${a.itemSize}:${a.normalized}`)
      .sort()
      .join(',');
    const key = `${(m.material as Material).uuid}|${m.customDepthMaterial?.uuid}|${!!m.geometry.index}|${m.castShadow}|${m.receiveShadow}|${m.renderOrder}|${m.layers.mask}|${m.userData.drawDistance ?? ''}|${layout}`;
    let set = sets.get(key);
    if (!set) sets.set(key, (set = []));
    set.push(m);
  }
  const out: BatchedMesh[] = [];
  for (const set of sets.values()) {
    if (set.length < 2 && !single) continue;
    let vertices = 0;
    let indices = 0;
    for (const m of set) {
      vertices += m.geometry.attributes.position.count;
      indices += m.geometry.index?.count ?? 0;
    }
    const first = set[0];
    const b = new BatchedMesh(
      set.length,
      vertices,
      indices,
      first.material as Material,
    );
    b.name = `${group.name} batch`;
    // (meshes hidden past their own distance: world/distance-cull.ts)
    if (first.userData.drawDistance)
      b.userData.drawDistance = first.userData.drawDistance;
    b.castShadow = first.castShadow;
    b.receiveShadow = first.receiveShadow;
    b.renderOrder = first.renderOrder;
    // (its own shadow-pass material, as the meshes had: world/v2/mesh.ts)
    b.customDepthMaterial = first.customDepthMaterial;
    // The far shadow pass picks its casters by layer (world/far-shadow.ts `farShadowCaster`).
    b.layers.mask = first.layers.mask;
    // Per-tile culling does it; the batch's own sphere would cover the map (one tile's does not: it is left out whole). No
    // per-frame sort (opaque, spread out).
    b.frustumCulled = set.length === 1;
    b.sortObjects = false;
    b.matrixAutoUpdate = false;
    for (const m of set) {
      const id = b.addInstance(b.addGeometry(m.geometry));
      b.setMatrixAt(id, m.matrix);
      group.remove(m);
      m.geometry.dispose();
    }
    group.add(b);
    out.push(b);
  }
  return out;
}
