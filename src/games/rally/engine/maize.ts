import { BufferAttribute, BufferGeometry } from 'three';
import type { Rng } from '../../../shared/rng';

/**
 * A maize plant in July, built in code (m): a straight stalk, a dozen long narrow leaves in two ranks that rise, arch
 * over and hang, one or two ears in their husks and a tassel on top. It wears the corn texture of `crops.ts`.
 */

/** Places in the corn texture (u0, v0, u1, v1): the leaf with its midrib, the midrib alone, `TASSEL`, `SILK`. */
type Rect = readonly [number, number, number, number];
const LEAF: Rect = [0.055, 0.4, 0.2, 0.85];
const STALK: Rect = [0.115, 0.4, 0.15, 0.85];
const HUSK: Rect = [0.25, 0.3, 0.5, 0.8];
/** Plain patches `crops.ts` paints in the empty right half of the texture. */
export const TASSEL: Rect = [0.6, 0.1, 0.75, 0.9];
export const SILK: Rect = [0.82, 0.1, 0.97, 0.9];

const LEAF_STEPS = 9;
type P3 = [number, number, number];

class Plant {
  pos: number[] = [];
  uv: number[] = [];
  idx: number[] = [];

  /** A grid of points (rows of the same length), the texture's `r` stretched over it. */
  sheet(rows: P3[][], r: Rect): void {
    const v0 = this.pos.length / 3;
    const nc = rows[0].length;
    rows.forEach((row, i) =>
      row.forEach((p, j) => {
        this.pos.push(...p);
        this.uv.push(
          r[0] + ((r[2] - r[0]) * j) / (nc - 1),
          r[1] + ((r[3] - r[1]) * i) / (rows.length - 1),
        );
      }),
    );
    for (let i = 0; i + 1 < rows.length; i++)
      for (let j = 0; j + 1 < nc; j++) {
        const a = v0 + i * nc + j;
        this.idx.push(a, a + 1, a + nc + 1, a, a + nc + 1, a + nc);
      }
  }

  /** A round rod along `line`, `radius(t)` thick. */
  rod(line: P3[], radius: (t: number) => number, sides: number, r: Rect): void {
    this.sheet(
      line.map(([x, y, z], i) => {
        const q = radius(i / (line.length - 1));
        return Array.from({ length: sides + 1 }, (_, k): P3 => {
          const a = (k / sides) * Math.PI * 2;
          return [x + Math.cos(a) * q, y, z + Math.sin(a) * q];
        });
      }),
      r,
    );
  }

  /**
   * A leaf from the stalk at height `y`, out towards `yaw`: `length` long, `width` at its widest, leaving the stalk
   * `rise` rad over the horizon and bending down by `bend` rad on the way to its tip; folded a little along its midrib.
   */
  leaf(
    y: number,
    yaw: number,
    length: number,
    width: number,
    rise: number,
    bend: number,
    twist: number,
  ): void {
    const rows: P3[][] = [];
    let d = 0.012;
    let h = y;
    for (let i = 0; i <= LEAF_STEPS; i++) {
      const t = i / LEAF_STEPS;
      const a = rise - bend * t ** 1.4;
      if (i) {
        d += (Math.cos(a) * length) / LEAF_STEPS;
        h += (Math.sin(a) * length) / LEAF_STEPS;
      }
      // (widest a third out, a long point)
      const half = (width / 2) * Math.min(1, 0.55 + t * 2) * (1 - t ** 2.6);
      const turn = yaw + twist * t * t;
      const [cx, cz] = [Math.cos(turn) * d, Math.sin(turn) * d];
      const [sx, sz] = [-Math.sin(turn), Math.cos(turn)];
      const fold = half * 0.45 * (1 - 0.6 * t);
      // (the leaf's own up, tipped with its slope)
      const ux = -Math.sin(a) * Math.cos(turn) * fold;
      const uz = -Math.sin(a) * Math.sin(turn) * fold;
      const uy = Math.cos(a) * fold;
      rows.push([
        [cx + sx * half + ux, h + uy, cz + sz * half + uz],
        [cx, h, cz],
        [cx - sx * half + ux, h + uy, cz - sz * half + uz],
      ]);
    }
    this.sheet(rows, LEAF);
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(this.pos), 3),
    );
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

/** One plant on the origin, about 2.4 m to the tassel's tip. */
export function maizePlant(rng: Rng): BufferGeometry {
  const p = new Plant();
  const top = rng.range(1.95, 2.15);
  const lean = rng.range(-0.05, 0.05);
  const at = (y: number): number => lean * (y / top) ** 2;
  p.rod(
    [0, 0.25, 0.5, 0.75, 1].map((t): P3 => [at(t * top), t * top, 0]),
    (t) => 0.014 - 0.008 * t,
    5,
    STALK,
  );
  // the leaves, one every 15 cm or so, left and right in turn: short at the foot and the top, longest at the ears
  const n = 12;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const y = 0.22 + t * (top - 0.34);
    const size = 1 - 1.5 * (t - 0.5) ** 2 - (t < 0.2 ? 0.15 : 0);
    p.leaf(
      y,
      (i % 2) * Math.PI + rng.range(-0.45, 0.45),
      0.86 * size * rng.range(0.9, 1.1),
      0.1 * size * rng.range(0.9, 1.1),
      rng.range(0.95, 1.2) + 0.15 * t,
      rng.range(1.7, 2.5) - 0.7 * t,
      rng.range(-0.5, 0.5),
    );
  }
  // the ears against the stalk, silk hanging out of their tips
  for (let e = 0; e < rng.int(1, 2); e++) {
    const y = 0.95 + e * 0.17;
    const a = e * Math.PI + rng.range(-0.3, 0.3);
    const out = (h: number, d: number): P3 => [
      Math.cos(a) * d + at(y),
      y + h,
      Math.sin(a) * d,
    ];
    p.rod(
      [out(0, 0.02), out(0.08, 0.05), out(0.17, 0.075), out(0.25, 0.095)],
      (t) => 0.012 + 0.02 * Math.sin(Math.PI * Math.min(1, 0.2 + t * 0.75)),
      6,
      HUSK,
    );
    p.rod(
      [out(0.24, 0.095), out(0.28, 0.115), out(0.25, 0.14)],
      (t) => 0.012 * (1 - 0.5 * t),
      3,
      SILK,
    );
  }
  // the tassel: a spike and thin branches spreading from its foot
  const foot: P3 = [at(top), top - 0.02, 0];
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4 + rng.range(-0.3, 0.3);
    const open = k ? rng.range(0.25, 0.6) : 0.04;
    const len = k ? rng.range(0.18, 0.26) : 0.34;
    const y0 = k * 0.01;
    p.rod(
      [0, 0.5, 1].map((t): P3 => [
        foot[0] + Math.cos(a) * Math.sin(open * (0.7 + 0.6 * t)) * len * t,
        foot[1] + y0 + Math.cos(open * (0.7 + 0.6 * t)) * len * t,
        Math.sin(a) * Math.sin(open * (0.7 + 0.6 * t)) * len * t,
      ]),
      (t) => 0.007 - 0.003 * t,
      3,
      TASSEL,
    );
  }
  return p.geometry();
}
