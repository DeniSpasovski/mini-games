import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
} from 'three';
import { Rng } from '../../../../shared/rng';
import type { AssetBuilder } from '../types';
import leafUrl from './cabbage/leaf.webp';
import leafNormalUrl from './cabbage/leaf-n.webp';
import { untinted } from './tree-packs';

/** A bed's row of cabbages: this long along x (m), one plant every `GAP`. */
export const CABBAGE_ROW = 3;
const GAP = 0.5;

/** Outer leaves and leaves round the head, and the squares along / across each of them, per level. */
const LEVELS = [
  { outer: 9, head: 5, spread: [4, 4], wrapped: [4, 5] },
  { outer: 9, head: 3, spread: [3, 2], wrapped: [3, 4] },
  { outer: 6, head: 2, spread: [2, 2], wrapped: [2, 3] },
  { outer: 5, head: 1, spread: [2, 1], wrapped: [2, 2] },
];

let material: MeshStandardMaterial | null = null;

/** The leaves drawn by `scripts/crops/bake-cabbage.py`: matt, a little light through them. */
function leaves(): MeshStandardMaterial {
  if (material) return material;
  const loader = typeof document === 'undefined' ? null : new TextureLoader();
  const load = (url: string) => {
    const t = loader?.load(url) ?? null;
    if (t) {
      t.anisotropy = 8;
      t.minFilter = LinearMipmapLinearFilter;
    }
    return t;
  };
  const map = load(leafUrl);
  if (map) map.colorSpace = SRGBColorSpace;
  material = new MeshStandardMaterial({
    name: 'cabbage',
    map,
    normalMap: load(leafNormalUrl),
    normalScale: new Vector2(1.3, 1.3),
    vertexColors: true,
    roughness: 1,
    alphaTest: 0.5,
    side: DoubleSide,
  });
  material.defines = { RALLY_FOLIAGE: 0.3 };
  untinted(material);
  return material;
}

/** Head cabbages: big ribbed leaves spread round a ball of paler ones wrapped over each other. */
export const cabbageRow: AssetBuilder = ({ seed, lod }) => {
  const rng = new Rng(seed * 131 + 11);
  const { outer, head, spread, wrapped } = LEVELS[lod];
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  /** A leaf as a sheet: `at(u, v)` = [out, up, aside] at u = 0 (stem) .. 1 (tip), v = -1 .. 1; `half` of the picture. */
  const leaf = (
    x: number,
    z: number,
    turn: number,
    half: 0 | 1,
    tone: number,
    at: (u: number, v: number) => [number, number, number],
  ) => {
    const base = pos.length / 3;
    const [co, si] = [Math.cos(turn), Math.sin(turn)];
    const [along, across] = half ? wrapped : spread;
    for (let i = 0; i <= along; i++)
      for (let j = 0; j <= across; j++) {
        const u = i / along;
        const v = (j / across) * 2 - 1;
        const [out, up, aside] = at(u, v);
        pos.push(x + co * out - si * aside, up, z + si * out + co * aside);
        uv.push((half + 0.5 + v * 0.495) / 2, u);
        // (dark down between the leaves)
        const k = tone * (0.45 + 0.55 * Math.min(1, half ? u * 2 : u * 1.8));
        col.push(k, k, k);
      }
    const w = across + 1;
    for (let i = 0; i < along; i++)
      for (let j = 0; j < across; j++) {
        const p = base + i * w + j;
        const [b, c, d] = [p + 1, p + w + 1, p + w];
        // (front up on a spread leaf, outwards on the head)
        if (half) idx.push(p, c, b, p, d, c);
        else idx.push(p, b, c, p, c, d);
      }
  };
  for (let x = GAP / 2; x < CABBAGE_ROW; x += GAP) {
    const size = rng.range(0.8, 1.15);
    const cx = x - CABBAGE_ROW / 2 + rng.range(-0.05, 0.05);
    const cz = rng.range(-0.05, 0.05);
    const turn = rng.range(0, 6.28);
    const ball = size * rng.range(0.1, 0.125);
    for (let i = 0; i < outer; i++) {
      // The older ones lie lower and longer, the younger stand up round the head.
      const young = i % 3;
      const long = size * (0.3 - 0.03 * young) * rng.range(0.92, 1.08);
      const wide = long * rng.range(0.42, 0.48);
      const stand = 0.35 + 0.3 * young + rng.range(-0.08, 0.08);
      const curl = rng.range(0.7, 1.15);
      const cup = rng.range(0.25, 0.5);
      const wave = rng.range(0, 6);
      leaf(
        cx,
        cz,
        turn + ((i + rng.range(-0.2, 0.2)) * 6.283 * 2) / outer + young * 0.2,
        0,
        rng.range(0.85, 1),
        (u, v) => {
          // Along an arc that starts at `stand` + half its curl and leans over by the tip.
          const a = stand + curl * (0.5 - u * 0.9);
          const rim = Math.abs(v) * u;
          return [
            0.02 + long * u * Math.cos(a * 0.8) + 0.02 * young,
            0.03 +
              long * (Math.sin(stand + curl * 0.5) * u - 0.45 * curl * u * u) +
              wide * cup * v * v * Math.min(1, u * 1.6) +
              0.018 * rim * Math.sin(v * 5 + u * 7 + wave),
            wide * v * (1 - 0.12 * cup),
          ];
        },
      );
    }
    for (let i = 0; i < head; i++) {
      // Wrapped over the ball from its foot past its top, each a little further out than the last.
      const r = ball * (1 + 0.04 * i);
      const open = rng.range(0, 0.1);
      const over = 2.4 + rng.range(-0.05, 0.25);
      leaf(
        cx,
        cz,
        turn + i * 2.4 + rng.range(-0.15, 0.15),
        1,
        rng.range(0.9, 1.05),
        (u, v) => {
          const a = -0.5 + over * u;
          const b = v * (lod > 1 ? 1.9 : 1.5);
          const flare = 1 + open * u * u * Math.abs(v);
          return [
            r * flare * Math.cos(a) * Math.cos(b),
            ball * 1.05 + r * 0.92 * Math.sin(a),
            r * flare * Math.sin(b) * Math.max(0.12, Math.cos(a)),
          ];
        },
      );
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return { parts: [{ geometry: g, material: leaves() }] };
};
