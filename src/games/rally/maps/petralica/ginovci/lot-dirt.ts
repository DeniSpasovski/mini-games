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
import { named } from '../../../world/named-materials';
import type { World } from '../../../world/world';
import { lotMaterial } from '../../ajvatovci/start-row/build/materials';
import { lotAsphalt } from '../../vodno/landmarks/gap-asphalt';
import {
  LOT,
  LOT_SIDE,
  nearPolygon,
  offLine,
  streetAt,
  type P,
} from './layout';
import type { Lift } from './runs';

/**
 * What years of parking did to the lot's old asphalt: worn down to its stone and stained brown with dust, soil in its
 * broken seams, along the walls and where the street's newer strip has crumbled off. One tile of crushed stone, shown
 * through a mask drawn here: thin over most of the lot, so the asphalt stays the ground.
 */

/** The mask's box (x0, z0, x1, z1) and its size in pixels. */
const BOX = [-1356, 3856, -1304, 3878];
const SIZE = [1024, 448];
const LIFT = 0.006;
/** How far the dust lies out on the street (m). */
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

/** 0..1: how much of the asphalt the dust and soil hide here. */
function cover(big: Noise2D, fine: Noise2D, x: number, z: number): number {
  const o = streetAt(8);
  // (metres into the lot from the street's edge)
  const t = (x - o.x) * o.tz - (z - o.z) * o.tx - 2.7;
  const ragged = big.noise2(x * 0.45, z * 0.45);
  const small = fine.noise2(x * 2.6, z * 2.6);
  // The newer strip along the street ends in a crumbled edge with soil in it; past it the old asphalt.
  const past = t - 3.1 - ragged * 1.3 - small * 0.25;
  const old = smoothstep(-0.1, 0.35, past);
  if (!old) return 0;
  const speck =
    0.5 +
    0.3 * fine.noise2(x * 5.5, z * 5.5) +
    0.3 * fine.noise2(x * 14 + 9, z * 14);
  const edge = smoothstep(-0.15, 0.1, past) * (1 - smoothstep(0.35, 1.2, past));
  // Thin veins where it has broken up, not everywhere.
  const vein =
    (1 - smoothstep(0.03, 0.11, Math.abs(big.noise2(x * 0.32 + 7, z * 0.32)))) *
    smoothstep(-0.1, 0.3, big.noise2(x * 0.16, z * 0.16 + 21));
  const wall = 1 - smoothstep(0.2, 0.9, offLine(LOT_SIDE, x, z) + small * 0.25);
  const soil =
    old *
    Math.max(edge, vein * 0.8, wall) *
    smoothstep(0.25, 0.7, speck + 0.12);
  // Bare, pale spots between the stains.
  const stain =
    old *
    (0.34 +
      0.2 * big.noise2(x * 0.21 + 40, z * 0.21) +
      0.14 * ragged +
      0.1 * small) *
    (0.6 + 0.8 * speck);
  return Math.max(0, Math.min(0.9, Math.max(0.85 * soil, stain)));
}

function mask(): Uint8Array<ArrayBuffer> {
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
  return data;
}

const material = named('lot dust', (cover: Uint8Array<ArrayBuffer>) => {
  const m = (lotMaterial('gritTint') as MeshStandardMaterial).clone();
  m.name = 'ginovci lot dust';
  const t = new DataTexture(cover, ...(SIZE as [number, number]));
  t.channel = 1;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  m.alphaMap = t;
  m.polygonOffsetFactor = -1;
  m.polygonOffsetUnits = -2;
  return m;
});

export function lotDirt(world: World, lift: number, land: Lift): Mesh {
  const mesh = lotAsphalt(
    'ginovci lot dust',
    [outline()],
    world,
    lift + LIFT,
    undefined,
    land,
  );
  mesh.material = material(mask());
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
    c.set('#93877a').multiplyScalar(1 + 0.16 * k);
    col.set([c.r, c.g, c.b], i * 3);
  }
  mesh.geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  mesh.geometry.setAttribute('uv1', new BufferAttribute(uv1, 2));
  mesh.geometry.setAttribute('color', new BufferAttribute(col, 3));
  // (under the scanned cracks)
  mesh.renderOrder = -0.3;
  return mesh;
}
