import { DoubleSide, Mesh, MeshBasicMaterial, type Object3D } from 'three';
import { SHADOW_ONLY_LAYER } from '../../engine/layers';
import { worldUniforms } from '../../engine/world-shading';

/**
 * How a car's body casts its shadow. The sun's shadow map lets light through under anything closer to the road than its
 * bias (24 cm, environment.ts), as a bumper or a sill is: what the rest of the car does not cover shows as a lit strip.
 */

/** How far along the sun's rays the windows cast from (m): past the crew and their seats, well before the road. */
const GLASS_REACH = 0.6;

const glassShadow = new MeshBasicMaterial({ shadowSide: DoubleSide });

/**
 * A window for the shadow maps only. Drawn where the glass is it would leave the crew in the dark; moved along the sun's
 * rays it has the same outline on the road, and the cabin above it stays lit.
 */
class GlassShadow extends Mesh {
  constructor(private readonly glass: Mesh) {
    super(glass.geometry, glassShadow);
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

/** Makes `body` cast as one solid: its panels with both their faces (three casts with the far one only), and its windows. */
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
}
