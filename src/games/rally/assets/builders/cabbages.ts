import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  MeshStandardMaterial,
} from 'three';
import { Rng } from '../../../../shared/rng';
import type { AssetBuilder } from '../types';

/** A bed's row of cabbages: this long along x (m), one plant every `GAP`. */
export const CABBAGE_ROW = 3;
const GAP = 0.5;

/** Leaves round a plant and points along / across each, per level. */
const LEVELS = [
  { outer: 8, inner: 5, along: 4, across: 4 },
  { outer: 8, inner: 5, along: 3, across: 2 },
  { outer: 6, inner: 3, along: 2, across: 2 },
  { outer: 4, inner: 0, along: 2, across: 1 },
];

const DEEP = new Color('#36523d');
const LEAF = new Color('#5d8060');
const BLOOM = new Color('#7a9a7f');
const VEIN = new Color('#a9bb9a');
const HEART = new Color('#97b076');

let material: MeshStandardMaterial | null = null;

/** Head cabbages: a rosette of cupped, blue-green leaves with pale ribs round a tighter heart. */
export const cabbageRow: AssetBuilder = ({ seed, lod }) => {
  const rng = new Rng(seed * 131 + 11);
  const { outer, inner, along, across } = LEVELS[lod];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new Color();
  const leaf = (
    x: number,
    z: number,
    turn: number,
    long: number,
    wide: number,
    rise: number,
    heart: boolean,
  ) => {
    const base = pos.length / 3;
    const [co, si] = [Math.cos(turn), Math.sin(turn)];
    const wave = rng.range(0, 6);
    for (let i = 0; i <= along; i++)
      for (let j = 0; j <= across; j++) {
        const u = i / along;
        const v = (j / across) * 2 - 1;
        // Out and up in a curve that leans back over at the tip; its sides cupped, its rim crimped.
        const half = wide * Math.sin(Math.PI * Math.min(0.93, 0.14 + u * 0.8));
        const out = long * u * (heart ? 0.75 - 0.35 * u : 1);
        const crimp =
          0.018 * Math.abs(v) * u * Math.sin(v * 7 + u * 5 + wave) * 2;
        const y =
          0.03 +
          rise * (heart ? Math.sin(u * 1.75) : Math.sin(u * 2.1)) +
          (heart ? -0.02 : 0.055) * v * v * u +
          crimp;
        const across_ = v * half;
        pos.push(x + co * out - si * across_, y, z + si * out + co * across_);
        c.copy(heart ? HEART : DEEP).lerp(heart ? LEAF : BLOOM, 0.25 + 0.6 * u);
        if (!heart) c.lerp(LEAF, 0.35);
        if (Math.abs(v) < 0.2) c.lerp(VEIN, 0.6 * (1 - 0.6 * u));
        // (dark down between the leaves)
        c.multiplyScalar(0.45 + 0.55 * Math.min(1, u * 1.5));
        col.push(c.r, c.g, c.b);
      }
    const w = across + 1;
    for (let i = 0; i < along; i++)
      for (let j = 0; j < across; j++) {
        const p = base + i * w + j;
        idx.push(p, p + 1, p + w + 1, p, p + w + 1, p + w);
      }
  };
  for (let x = GAP / 2; x < CABBAGE_ROW; x += GAP) {
    const size = rng.range(0.8, 1.15);
    const cx = x - CABBAGE_ROW / 2 + rng.range(-0.05, 0.05);
    const cz = rng.range(-0.05, 0.05);
    const turn = rng.range(0, 6.28);
    for (let i = 0; i < outer; i++)
      leaf(
        cx,
        cz,
        turn + ((i + rng.range(-0.2, 0.2)) * 6.283) / outer,
        size * rng.range(0.22, 0.28),
        size * 0.13,
        size * (i % 2 ? 0.17 : 0.11),
        false,
      );
    for (let i = 0; i < inner; i++)
      leaf(
        cx,
        cz,
        turn + 0.4 + (i * 6.283) / inner,
        size * 0.15,
        size * 0.11,
        size * 0.21,
        true,
      );
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  material ??= new MeshStandardMaterial({
    name: 'cabbage',
    vertexColors: true,
    roughness: 0.62,
    side: DoubleSide,
  });
  return { parts: [{ geometry: g, material }] };
};
