import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
} from 'three';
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
 * `g` (positions and index) with the corners closer together than `cell` (m) made one: the same solid to a shadow map whose
 * texels are larger, at a fraction of the triangles. Each corner stays one of the model's own, so an outline does not shrink.
 */
export function coarse(g: BufferGeometry, cell: number): BufferGeometry {
  const pos = g.getAttribute('position');
  const index = g.index!;
  const first = new Map<number, number>();
  const now = new Int32Array(pos.count);
  const place: number[] = [];
  // (a car is under 20 m: 11 bits an axis at 1 cm)
  const at = (v: number) => (Math.round(v / cell) + 1024) & 2047;
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const key = at(x) + 2048 * (at(y) + 2048 * at(z));
    let k = first.get(key);
    if (k === undefined) {
      first.set(key, (k = place.length / 3));
      place.push(x, y, z);
    }
    now[i] = k;
  }
  const n = place.length / 3;
  const seen = new Set<number>();
  const out: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const t = [0, 1, 2].map((k) => now[index.getX(i + k)]);
    if (t[0] === t[1] || t[1] === t[2] || t[2] === t[0]) continue;
    // (both faces cast: a panel's inner skin on its outer one is the same triangle)
    const [a, b, c] = [...t].sort((p, q) => p - q);
    const key = a + n * (b + n * c);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(...t);
  }
  const small = new BufferGeometry();
  small.userData = { ...g.userData };
  small.setAttribute(
    'position',
    new BufferAttribute(new Float32Array(place), 3),
  );
  small.setIndex(out);
  return small;
}

/**
 * Makes `body` cast as one solid: its panels with both their faces (three casts with the far one only), and its windows.
 * What stands still on it casts as one mesh of its own (one draw per shadow map instead of one per material), no finer than
 * `cell` (m; 0 = as modelled).
 */
export function castSolid(body: Object3D, cell = 0): void {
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
  let geometry = joinGeometry(body, casters);
  if (cell) geometry = coarse(geometry, cell);
  const solid = new Mesh(geometry, shadowOnly);
  solid.name = 'body shadow';
  solid.castShadow = true;
  solid.layers.set(SHADOW_ONLY_LAYER);
  for (const m of casters) m.castShadow = false;
  body.add(solid);
}
