import { BatchedMesh, Mesh, type Material, type Object3D } from 'three';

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
];
/** Groups whose see-through meshes are batched too: paint lying on the road, drawn before the other see-through things. */
const PAINT_GROUPS = new Set(['net', 'markings']);
/** Groups whose triangle-soup (non-indexed) meshes are batched too (the building kit's soups). */
const SOUP_GROUPS = new Set(['kew-buildings']);

/** The road's whole-map static meshes and those of its STATIC_ROAD_GROUPS, batched (the game and the map viewer). */
export function batchRoad(road: Object3D): void {
  batchStatic(road);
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
 * The static meshes directly under `group` that share a material, shadow flags, layers and vertex layout -> one `BatchedMesh`
 * each: one multi-draw call per pass (WEBGL_multi_draw) instead of one draw per tile, still frustum-culled per tile
 * (three's per-object culling) and distance-culled per tile (world/distance-cull.ts `setVisibleAt`). Draw calls are
 * the main-thread cost (DETAILS.md "Performance rules"); a whole-map tile set (paths, buildings) was ~160 of them.
 * Transparent (unless `transparent`: a set whose draw order among its tiles does not show), multi-material,
 * non-indexed (unless `unindexed`: batched apart from the indexed ones) and hooked meshes stay as they are, and so does a
 * mesh alone in its set (unless `single`: it draws with the shader the batched ones have compiled). Returns the batches
 * made.
 */
export function batchStatic(
  group: Object3D,
  { transparent = false, unindexed = false, single = false } = {},
): BatchedMesh[] {
  group.updateMatrixWorld(true);
  const sets = new Map<string, Mesh[]>();
  for (const o of group.children) {
    const m = o as Mesh;
    if (
      !m.isMesh ||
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
    // Per-tile culling does it; the batch's own sphere would cover the map. No per-frame sort (opaque, spread out).
    b.frustumCulled = false;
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
