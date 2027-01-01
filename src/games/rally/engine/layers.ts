import type { Camera, Object3D } from 'three';

/**
 * Layer of meshes drawn only into shadow maps (tree crown proxies): the main camera never walks them, where a mesh
 * hidden per frame (`count = 0`) still cost a program and uniform set-up per draw. Shadow cameras list it with
 * `shadowCasterLayers` (three r187+ walks a shadow camera's own layers when it has any besides 0).
 */
export const SHADOW_ONLY_LAYER = 6;

/**
 * Layer of the far shadow pass (world/far-shadow.ts): static casters enable it (`farShadowCaster`), the crown proxies are only on it. The
 * pass draws nothing else (no car, people, scatter or real trees: they stay inside the sun's shadow map).
 */
export const FAR_SHADOW_LAYER = 5;

/** Let a static mesh (terrain, buildings, bridges ...) cast into the far shadow map too. */
export function farShadowCaster(o: Object3D): void {
  o.layers.enable(FAR_SHADOW_LAYER);
}

/** The ground occlusion's depth cameras see only this: the meshes it lists for each of its renders (ground-ao.ts). */
export const AO_LAYER = 8;

/** A light's shadow camera sees the default layer and SHADOW_ONLY_LAYER. */
export function shadowCasterLayers(camera: Camera): void {
  camera.layers.set(0);
  camera.layers.enable(SHADOW_ONLY_LAYER);
}
