import { BoxGeometry, type BufferGeometry } from 'three';
import { Rng } from '../../../../shared/rng';
import { merge, paint, planarUV } from '../../engine/geo';
import { getMaterial } from '../../engine/materials';
import type { AssetBuilder } from '../types';

/**
 * Street fronts of the house plots in a North Macedonian town (`yard_fence`): 3 m panels along local X, the street on
 * +Z, set end to end by world/v2/yards.ts. A concrete plinth under a steel railing is the usual one; rendered walls,
 * bare hollow block, boards, and the double gate of the drive. The foot runs 0.6 m into the ground, so panels step down
 * a slope without a gap.
 */

/** Length of a panel (m). */
export const FENCE_LEN = 3;
const FOOT = 0.6;

/** Variants by kind: `world/v2/yards.ts` keeps one kind along a plot. */
export const FENCE = {
  railing: [0, 1, 2],
  rendered: [3, 4],
  block: [5],
  boards: [6],
} as const;
/** The gate of each kind of fence. */
export const FENCE_GATE = {
  railing: 7,
  rendered: 8,
  block: 8,
  boards: 7,
} as const;

const box = (
  w: number,
  h: number,
  d: number,
  x: number,
  y0: number,
  z: number,
  color: string,
  rng?: Rng,
): BufferGeometry =>
  planarUV(
    paint(
      new BoxGeometry(w, h, d).translate(x, y0 + h / 2, z),
      color,
      rng,
      rng ? 0.04 : 0,
    ),
    0.5,
  );

/** Upright bars between x0 and x1: `n` of them, thin square steel. */
function bars(
  x0: number,
  x1: number,
  n: number,
  y0: number,
  h: number,
  t: number,
  color: string,
): BufferGeometry[] {
  return Array.from({ length: n }, (_, i) =>
    box(t, h, t, x0 + ((i + 0.5) * (x1 - x0)) / n, y0, 0, color),
  );
}

const PLINTH = '#a9a59b';
const RAILS = ['#2f3a34', '#5a4636', '#d9d8d2'];
const RENDER = ['#cfc3a6', '#b9b4a8'];

export const yardFence: AssetBuilder = ({ variant, seed, lod }) => {
  const rng = new Rng(seed);
  const near = lod === 0;
  const far = lod >= 2;
  const L = FENCE_LEN;
  const p: BufferGeometry[] = [];
  if (variant <= 2) {
    const c = RAILS[variant];
    p.push(
      box(L, 0.5 + FOOT, 0.2, 0, -FOOT, 0, PLINTH, rng),
      box(L, 0.05, 0.26, 0, 0.5, 0, '#8f8b82'),
      box(0.28, 1.45 + FOOT, 0.28, -L / 2, -FOOT, 0, PLINTH, rng),
      box(0.34, 0.07, 0.34, -L / 2, 1.45, 0, '#8f8b82'),
      box(L - 0.28, 0.04, 0.03, 0, 0.62, 0, c),
      box(L - 0.28, 0.04, 0.03, 0, 1.26, 0, c),
      ...bars(
        -1.36,
        1.36,
        near ? 21 : far ? 5 : 11,
        0.58,
        0.78,
        near ? 0.02 : far ? 0.05 : 0.03,
        c,
      ),
    );
  } else if (variant <= 5) {
    const bare = variant === 5;
    const c = bare ? '#8d8b86' : RENDER[variant - 3];
    const h = bare ? 1.6 : 1.45;
    p.push(box(L, h + FOOT, 0.2, 0, -FOOT, 0, c, rng));
    if (bare) {
      // the mortar joints of 40 x 20 cm hollow blocks, a little proud
      if (near)
        for (let y = 0.2; y < h; y += 0.2)
          p.push(box(L, 0.012, 0.206, 0, y, 0, '#a5a29b'));
    } else
      p.push(box(L, 0.07, 0.3, 0, h, 0, variant === 3 ? '#a4583c' : '#8f8b82'));
  } else if (variant === 6) {
    p.push(
      box(L, 0.3 + FOOT, 0.2, 0, -FOOT, 0, PLINTH, rng),
      box(0.08, 1.4, 0.08, -L / 2, 0.1, 0, '#4b4640'),
    );
    const n = far ? 1 : near ? 18 : 9;
    for (let i = 0; i < n; i++)
      p.push(
        box(
          far ? L - 0.1 : (L / n) * 0.84,
          near ? rng.range(1.02, 1.1) : 1.06,
          0.025,
          -L / 2 + ((i + 0.5) * L) / n,
          0.36,
          0.03,
          '#7a6047',
          rng,
        ),
      );
    if (near)
      p.push(
        box(L, 0.07, 0.04, 0, 0.55, -0.01, '#5f4a37'),
        box(L, 0.07, 0.04, 0, 1.15, -0.01, '#5f4a37'),
      );
  } else {
    // the drive's double gate between two piers: a railing over sheet steel, or sheet all the way up
    const c = variant === 7 ? '#343b37' : '#6b4a35';
    for (const s of [-1, 1]) {
      p.push(
        box(0.34, 1.65 + FOOT, 0.34, s * (L / 2 - 0.12), -FOOT, 0, PLINTH, rng),
        box(0.42, 0.08, 0.42, s * (L / 2 - 0.12), 1.65, 0, '#8f8b82'),
      );
      const x = s * 0.6;
      const w = 1.16;
      if (variant === 8) p.push(box(w, 1.4, 0.03, x, 0.08, 0, c, rng));
      else {
        p.push(box(w, 0.55, 0.03, x, 0.08, 0, c, rng));
        p.push(
          ...bars(
            x - w / 2,
            x + w / 2,
            near ? 10 : far ? 3 : 5,
            0.6,
            0.86,
            near ? 0.02 : 0.04,
            c,
          ),
        );
      }
      if (!far)
        for (const y of [0.08, 0.62, 1.44])
          p.push(box(w, 0.05, 0.05, x, y, 0, c));
    }
  }
  return {
    parts: [{ geometry: merge(p), material: getMaterial('props') }],
  };
};
