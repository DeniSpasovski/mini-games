import { BoxGeometry, type BufferGeometry, CylinderGeometry } from 'three';
import { Rng } from '../../../../shared/rng';
import { merge, paint, planarUV } from '../../engine/geo';
import { getMaterial } from '../../engine/materials';
import type { AssetBuilder } from '../types';

/**
 * Street fronts of the house plots in a North Macedonian town (`yard_fence`): 3 m panels along local X, the street on
 * +Z, set end to end by world/v2/yards.ts. A concrete plinth under a steel railing is the usual one; rendered walls,
 * bare hollow block, boards, and the double gate of the drive. Ginovci's street (maps/petralica/ginovci) adds iron
 * railings on a kerb, stone-faced plinths, blue sheet gates, a low block wall with firewood behind its slats, a
 * park's cobble piers with rusty bars and a wall of pink block with flowers on it. The foot runs 0.6 m into the
 * ground, so panels step down a slope without a gap.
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
/** The fences of a village street set by hand (not in the town's draw). */
export const STREET_FENCE = {
  iron: 9,
  greenIron: 10,
  stone: 11,
  blueGate: 12,
  firewood: 13,
  parkStone: 14,
  rose: 15,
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
const STONES = ['#a89c86', '#8f8778', '#b7ab95', '#9a8d7a', '#c0b6a3'];

/** Split-stone facing, `w` x `h` m from x0, y0 on both faces of a wall `d` thick: courses of uneven stones. */
function stones(
  x0: number,
  w: number,
  y0: number,
  h: number,
  d: number,
  near: boolean,
  rng: Rng,
): BufferGeometry[] {
  const p = [box(w, h, d, x0 + w / 2, y0, 0, '#8b8478')];
  if (!near) return p;
  const courses = Math.max(1, Math.round(h / 0.17));
  const ch = h / courses;
  for (let c = 0; c < courses; c++)
    for (let x = 0; x < w - 0.02;) {
      const left = w - x;
      const l = left < 0.45 ? left : rng.range(0.16, 0.36);
      p.push(
        box(
          l - 0.02,
          ch - 0.02,
          d + rng.range(0.02, 0.055),
          x0 + x + l / 2,
          y0 + c * ch + 0.01,
          0,
          rng.pick(STONES),
          rng,
        ),
      );
      x += l;
    }
  return p;
}

/** Four courses of hollow block, green posts and old boards on top, the winter's wood stacked behind them. */
function woodWall(rng: Rng, near: boolean, far: boolean): BufferGeometry[] {
  const L = FENCE_LEN;
  const top = 0.86;
  const p = [box(L, top + FOOT, 0.2, 0, -FOOT, 0, '#99968f', rng)];
  if (near)
    for (let c = 0; c < 4; c++) {
      const y = 0.06 + c * 0.2;
      p.push(box(L, 0.014, 0.206, 0, y, 0, '#b3b0a8'));
      for (let x = c % 2 ? 0.2 : 0.4; x < L; x += 0.4)
        p.push(box(0.014, 0.2, 0.206, x - L / 2, y, 0, '#b3b0a8'));
    }
  for (const x of far ? [-L / 2] : [-L / 2, 0])
    p.push(box(0.05, 1, 0.05, x, top, 0.02, '#2f5a41'));
  for (let i = 0; i < 4; i++)
    p.push(
      box(
        L - rng.range(0.02, 0.2),
        0.09,
        0.022,
        rng.range(-0.04, 0.04),
        top + 0.08 + i * 0.22 + rng.range(-0.02, 0.02),
        -0.03,
        rng.pick(['#a98f6c', '#b89d78', '#8f7a5e']),
        rng,
      ),
    );
  const LOGS = ['#8a6a47', '#6f5840', '#9c7c55', '#5f4c3a'];
  if (!near) {
    p.push(box(L, 0.78, 0.7, 0, top - 0.1, -0.5, '#5d4a38', rng));
    return p;
  }
  // (the cut ends to the street, no two rows level)
  p.push(box(L - 0.3, 0.6, 0.5, 0, top - 0.1, -0.55, '#2e251d'));
  for (let j = 0; j < 5; j++)
    for (let x = -L / 2 + 0.08; x < L / 2 - 0.05;) {
      const r = rng.range(0.06, 0.1);
      p.push(
        paint(
          new CylinderGeometry(r, r, 0.8, 6)
            .rotateX(Math.PI / 2)
            .rotateZ(rng.range(0, 1))
            .translate(
              x + r,
              top + 0.02 + j * 0.155 + rng.range(-0.02, 0.02),
              -0.5 + rng.range(-0.04, 0.04),
            ),
          rng.pick(LOGS),
          rng,
          0.08,
        ),
      );
      x += r * 2;
    }
  return p;
}

const RUST = '#6b3c2f';
const ROSE = '#84625c';

/** A wall of pink split block between low piers, boxes of flowers along its top. */
function roseWall(rng: Rng, near: boolean): BufferGeometry[] {
  const L = FENCE_LEN;
  const p = [
    box(L, 0.8 + FOOT, 0.2, 0, -FOOT, 0, ROSE, rng),
    box(L, 0.05, 0.26, 0, 0.8, 0, '#6e534e'),
    box(0.4, 1.3 + FOOT, 0.4, -L / 2, -FOOT, 0, ROSE, rng),
    box(0.46, 0.06, 0.46, -L / 2, 1.3, 0, '#6e534e'),
  ];
  if (near)
    for (let y = 0.2; y < 0.8; y += 0.2)
      p.push(box(L, 0.012, 0.206, 0, y, 0, '#9c7c75'));
  for (const x of [-0.75, 0, 0.75]) {
    p.push(
      box(0.6, 0.14, 0.18, x, 0.85, 0, '#6f4a35'),
      box(0.56, 0.12, 0.2, x, 0.98, 0, '#4c6b34', rng),
    );
    if (near)
      for (let i = 0; i < 9; i++)
        p.push(
          box(
            0.07,
            0.06,
            0.07,
            x + rng.range(-0.26, 0.26),
            1.02 + rng.range(0, 0.1),
            rng.range(-0.1, 0.1),
            rng.pick(['#b3202c', '#c43a4a', '#e8e3dc']),
          ),
        );
  }
  return p;
}

/** The fences of `STREET_FENCE`. */
function streetFence(
  variant: number,
  rng: Rng,
  near: boolean,
  far: boolean,
): BufferGeometry[] {
  const L = FENCE_LEN;
  const p: BufferGeometry[] = [];
  const railing = (y0: number, y1: number, c: string, x0: number) => {
    const x1 = L / 2 - 0.04;
    for (const y of [y0 + 0.06, y1 - 0.16])
      p.push(box(x1 - x0, 0.035, 0.025, (x0 + x1) / 2, y, 0, c));
    p.push(
      ...bars(
        x0,
        x1,
        near ? 22 : far ? 5 : 11,
        y0,
        y1 - y0,
        near ? 0.018 : far ? 0.05 : 0.03,
        c,
      ),
    );
  };
  if (variant === STREET_FENCE.firewood) return woodWall(rng, near, far);
  if (variant === STREET_FENCE.rose) return roseWall(rng, near);
  if (variant === STREET_FENCE.parkStone) {
    p.push(
      box(L, FOOT + 0.05, 0.3, 0, -FOOT, 0, PLINTH),
      ...stones(-L / 2, L, 0.05, 0.36, 0.3, near, rng),
      box(L, 0.05, 0.34, 0, 0.41, 0, '#a8a297'),
      box(0.42, FOOT + 0.05, 0.42, -L / 2, -FOOT, 0, PLINTH),
      ...stones(-L / 2 - 0.2, 0.4, 0.05, 1.15, 0.4, near, rng),
    );
    railing(0.44, 1.1, RUST, -L / 2 + 0.22);
    return p;
  }
  if (variant === STREET_FENCE.stone) {
    p.push(
      box(L, FOOT + 0.05, 0.24, 0, -FOOT, 0, PLINTH),
      ...stones(-L / 2 + 0.4, L - 0.4, 0.05, 0.6, 0.24, near, rng),
      box(L, 0.05, 0.34, 0, 0.65, 0, '#b9b5ab'),
      box(0.42, FOOT + 0.05, 0.42, -L / 2 + 0.2, -FOOT, 0, PLINTH),
      ...stones(-L / 2, 0.4, 0.05, 1.5, 0.4, near, rng),
      box(0.52, 0.07, 0.52, -L / 2 + 0.2, 1.55, 0, '#b9b5ab'),
    );
    railing(0.7, 1.45, '#26282a', -L / 2 + 0.42);
  } else if (variant === STREET_FENCE.blueGate) {
    const c = '#3f6f9e';
    for (const s of [-1, 1]) {
      const x = s * (L / 2 - 0.2);
      p.push(
        box(0.42, FOOT + 0.05, 0.42, x, -FOOT, 0, PLINTH),
        ...stones(x - 0.2, 0.4, 0.05, 1.7, 0.4, near, rng),
        box(0.52, 0.07, 0.52, x, 1.75, 0, '#b9b5ab'),
        box(1.07, 1.5, 0.025, s * 0.545, 0.1, 0, c, rng),
      );
      if (far) continue;
      // the leaf's tube frame, its ribs, the handle
      for (const y of [0.1, 0.82, 1.56])
        p.push(box(1.07, 0.045, 0.05, s * 0.545, y, 0, '#355f88'));
      if (near)
        for (let k = 0; k < 7; k++)
          p.push(
            box(0.02, 1.4, 0.04, s * (0.1 + k * 0.15), 0.14, 0, '#38648f'),
          );
      p.push(box(0.03, 0.14, 0.09, s * 0.06, 0.9, 0, '#c9cbcc'));
    }
  } else {
    const c = variant === STREET_FENCE.iron ? '#1f2123' : '#2f5a41';
    p.push(
      box(L, 0.28 + FOOT, 0.18, 0, -FOOT, 0, PLINTH, rng),
      box(0.07, 1.25, 0.07, -L / 2, 0.2, 0, c),
      box(0.1, 0.03, 0.1, -L / 2, 1.45, 0, c),
    );
    railing(0.34, 1.4, c, -L / 2 + 0.04);
  }
  return p;
}

/** The kinds a `fence_corner` is made for, by variant. */
export const FENCE_CORNER = {
  block: 0,
  white: 1,
  stone: 2,
  iron: 3,
  greenIron: 4,
  /** (the gate post beside it) */
  firewood: 5,
  parkStone: 6,
  rose: 7,
} as const;

/**
 * Where two sides of a street fence meet: the pier or post that takes both ends, a little stouter and higher than they are
 * and deep enough for the lower one. A hollow-block wall has a cast column there.
 */
export const fenceCorner: AssetBuilder = ({ variant, seed, lod }) => {
  const rng = new Rng(seed);
  const near = lod === 0;
  const deep = FOOT + 0.6;
  const p: BufferGeometry[] = [];
  if (variant === FENCE_CORNER.block)
    p.push(box(0.27, 1.64 + deep, 0.27, 0, -deep, 0, '#a19e97', rng));
  else if (variant === FENCE_CORNER.firewood)
    p.push(box(0.3, 1.95 + deep, 0.3, 0, -deep, 0, '#a7a196', rng));
  else if (variant === FENCE_CORNER.rose)
    p.push(
      box(0.44, 1.32 + deep, 0.44, 0, -deep, 0, ROSE, rng),
      box(0.5, 0.06, 0.5, 0, 1.32, 0, '#6e534e'),
    );
  else if (variant === FENCE_CORNER.parkStone)
    p.push(
      box(0.44, deep + 0.05, 0.44, 0, -deep, 0, PLINTH),
      ...stones(-0.21, 0.42, 0.05, 1.18, 0.42, near, rng),
    );
  else if (variant === FENCE_CORNER.white)
    p.push(
      box(0.32, 1.5 + deep, 0.32, 0, -deep, 0, PLINTH, rng),
      box(0.4, 0.07, 0.4, 0, 1.5, 0, '#8f8b82'),
    );
  else if (variant === FENCE_CORNER.stone)
    p.push(
      box(0.46, deep + 0.05, 0.46, 0, -deep, 0, PLINTH),
      ...stones(-0.22, 0.44, 0.05, 1.54, 0.44, near, rng),
      box(0.56, 0.07, 0.56, 0, 1.59, 0, '#b9b5ab'),
    );
  else {
    const c = variant === FENCE_CORNER.iron ? '#1f2123' : '#2f5a41';
    p.push(
      box(0.22, 0.3 + deep, 0.22, 0, -deep, 0, PLINTH, rng),
      box(0.09, 1.2, 0.09, 0, 0.29, 0, c),
      box(0.12, 0.03, 0.12, 0, 1.49, 0, c),
    );
  }
  return {
    parts: [{ geometry: merge(p), material: getMaterial('props') }],
  };
};

export const yardFence: AssetBuilder = ({ variant, seed, lod }) => {
  const rng = new Rng(seed);
  const near = lod === 0;
  const far = lod >= 2;
  const L = FENCE_LEN;
  const p: BufferGeometry[] = [];
  if (variant >= STREET_FENCE.iron) {
    p.push(...streetFence(variant, rng, near, far));
  } else if (variant <= 2) {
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
