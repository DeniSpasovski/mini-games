import {
  BufferAttribute,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Mesh,
  type MeshStandardMaterial,
} from 'three';
import { Noise2D, smoothstep } from '../../../../../shared/noise';
import type { World } from '../../../world/world';
import { lotMaterial } from '../../ajvatovci/start-row/build/materials';
import { lotAsphalt } from '../../vodno/landmarks/gap-asphalt';
import { LOT, nearPolygon, streetAt, type P } from './layout';
import type { Lift } from './runs';

/**
 * The loose, trodden gravel over the lot's old asphalt: deep by the walls, worn off where the cars pass along the
 * street, crumbs of it over the street's edge. One tile of crushed stone, shown through a mask drawn here.
 */

/** The mask's box (x0, z0, x1, z1) and its size in pixels. */
const BOX = [-1356, 3856, -1304, 3878];
const SIZE = [1024, 448];
const LIFT = 0.016;
/** How far the crumbs lie out on the street (m). */
const OUT = 0.9;

/** The lot, its street side moved out by `OUT`. */
const outline = (): P[] => {
  const out = [21.4, 16, 10.5, 5].map((s): P => {
    const p = streetAt(s, 2.6 - OUT);
    return [p.x, p.z];
  });
  const i = LOT.findIndex(([x]) => x > -1311.5);
  return [...LOT.slice(0, i + 1), ...out, ...LOT.slice(i + 5)];
};

/** 0..1: how much of the asphalt the gravel covers here. */
function cover(big: Noise2D, fine: Noise2D, x: number, z: number): number {
  const o = streetAt(8);
  // (metres into the lot from the street's edge)
  const t = (x - o.x) * o.tz - (z - o.z) * o.tx - 2.7;
  const ragged = big.noise2(x * 0.45, z * 0.45) * 0.9;
  const far = big.noise2(x * 0.13 + 40, z * 0.13);
  const edge =
    0.34 * (1 - smoothstep(0.1, 1, Math.abs(t + 0.1 + ragged * 0.5)));
  const deep = 0.78 * smoothstep(2.6, 7, t + ragged * 1.6 + far * 1.5);
  // (two wheel tracks along the lot, past the park)
  const lane = 3861.3 - (x + 1340) * 0.06;
  const wheels = Math.min(
    Math.abs(z - lane - 0.8 + ragged * 0.2),
    Math.abs(z - lane + 0.8 + ragged * 0.2),
  );
  const worn = 0.34 * (1 - smoothstep(0.15, 0.7, wheels)) * smoothstep(5, 9, t);
  const c = Math.max(edge, deep) - worn + far * 0.16;
  const n =
    0.5 +
    0.22 * big.noise2(x * 1.7, z * 1.7) +
    0.16 * fine.noise2(x * 5.5, z * 5.5) +
    0.14 * fine.noise2(x * 17 + 9, z * 17);
  return smoothstep(n - 0.1, n + 0.14, c);
}

function mask(): DataTexture {
  const [W, H] = SIZE;
  const [x0, z0, x1, z1] = BOX;
  const big = new Noise2D(0x51);
  const fine = new Noise2D(0x52);
  const area = outline();
  const data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const x = x0 + ((x1 - x0) * (i + 0.5)) / W;
      const z = z0 + ((z1 - z0) * (j + 0.5)) / H;
      const v = nearPolygon(area, x, z, 0.1) ? cover(big, fine, x, z) : 0;
      data.fill(Math.round(v * 255), (j * W + i) * 4, (j * W + i) * 4 + 4);
    }
  const t = new DataTexture(data, W, H);
  t.channel = 1;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export function lotDirt(world: World, lift: number, land: Lift): Mesh {
  const mesh = lotAsphalt(
    'ginovci lot gravel',
    [outline()],
    world,
    lift + LIFT,
    undefined,
    land,
  );
  const base = lotMaterial('gritTint') as MeshStandardMaterial;
  const material = base.clone();
  material.name = 'ginovci lot gravel';
  material.alphaMap = mask();
  material.polygonOffsetFactor = -3;
  material.polygonOffsetUnits = -6;
  mesh.material = material;
  const { position } = mesh.geometry.attributes;
  const n = position.count;
  const uv = new Float32Array(n * 2);
  const uv1 = new Float32Array(n * 2);
  const col = new Float32Array(n * 3);
  const tone = new Noise2D(0x53);
  const c = new Color();
  const [x0, z0, x1, z1] = BOX;
  for (let i = 0; i < n; i++) {
    const [x, z] = [position.getX(i), position.getZ(i)];
    uv.set([x / 2.2, z / 2.2], i * 2);
    uv1.set([(x - x0) / (x1 - x0), (z - z0) / (z1 - z0)], i * 2);
    const k = tone.noise2(x * 0.22, z * 0.22);
    c.set('#a8977f').multiplyScalar(1 + 0.16 * k);
    col.set([c.r, c.g, c.b], i * 3);
  }
  mesh.geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  mesh.geometry.setAttribute('uv1', new BufferAttribute(uv1, 2));
  mesh.geometry.setAttribute('color', new BufferAttribute(col, 3));
  // (over the scanned cracks of the asphalt)
  mesh.renderOrder = -0.1;
  return mesh;
}
