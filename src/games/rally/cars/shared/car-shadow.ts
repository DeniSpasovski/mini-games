import { DoubleSide, Mesh, MeshBasicMaterial, type Object3D } from 'three';
import { SHADOW_ONLY_LAYER } from '../../engine/layers';
import { worldUniforms } from '../../engine/world-shading';
import { fixedMeshes, joinGeometry } from './join-parts';

/**
 * How a car's body casts its shadow. The sun's shadow map lets light through under anything closer to the road than its
 * bias (24 cm, environment.ts), as a bumper or a sill is: what the rest of the car does not cover shows as a lit strip.
 */

/** How far along the sun's rays the windows cast from (m): past the crew and their seats, well before the road. */
const GLASS_REACH = 0.6;

/** (the panels' and the windows') */
const shadowOnly = new MeshBasicMaterial({ shadowSide: DoubleSide });

/**
 * A window for the shadow maps only. Drawn where the glass is it would leave the crew in the dark; moved along the sun's
 * rays it has the same outline on the road, and the cabin above it stays lit.
 */
class GlassShadow extends Mesh {
  constructor(private readonly glass: Mesh) {
    super(glass.geometry, shadowOnly);
    this.name = 'glass shadow';
    this.castShadow = true;
    this.layers.set(SHADOW_ONLY_LAYER);
  }

  // (`updateWorldMatrix`, which measures the car, still finds it on the glass)
  override updateMatrixWorld(): void {
    this.geometry = this.glass.geometry;
    this.matrixWorld.copy(this.glass.matrixWorld);
    const { x, y, z } = worldUniforms.wsSunDir.value;
    const e = this.matrixWorld.elements;
    e[12] -= x * GLASS_REACH;
    e[13] -= y * GLASS_REACH;
    e[14] -= z * GLASS_REACH;
  }
}

/**
 * Makes `body` cast as one solid: its panels with both their faces (three casts with the far one only), and its windows.
 * What stands still on it casts as one mesh of its own (one draw per shadow map instead of one per material).
 */
export function castSolid(body: Object3D): void {
  const windows: Mesh[] = [];
  body.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const mats = [mesh.material].flat();
    if (
      /^glass(:2s)?$/.test((mesh.userData.partName as string) ?? '') ||
      mats.some((m) => m.userData.carGlass)
    ) {
      mesh.castShadow = false;
      windows.push(mesh);
    } else if (mesh.castShadow)
      for (const m of mats) m.shadowSide ??= DoubleSide;
  });
  for (const w of windows) w.add(new GlassShadow(w));
  const casters = fixedMeshes(body).filter(
    (m) => m.castShadow && m.layers.mask === 1,
  );
  if (casters.length < 2) return;
  const solid = new Mesh(joinGeometry(body, casters), shadowOnly);
  solid.name = 'body shadow';
  solid.castShadow = true;
  solid.layers.set(SHADOW_ONLY_LAYER);
  for (const m of casters) m.castShadow = false;
  body.add(solid);
}
