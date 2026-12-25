import { Rng } from '../../../../../shared/rng';
import type { AtlasKit, Pt } from '../atlas-painter';
import type { CrewLivery, LiveryInfo } from '../livery';
import { CELL, blocks } from './blocks-pattern';

/** A car's girth table (scripts/car-model/girth-table.py): arc length (mm) round the body per z row. */
export interface Girth {
  z0: number;
  dz: number;
  d: number;
  dx: number;
  top: number[][];
  side: number[][];
}

/** The tail of the car: where the pearl plate area ends (rear chart, metres). */
export interface BlocksFit {
  /** |x| where the red blocks start on the rear end (half-way across a tail light). */
  rearX: number;
  /** The pearl edge is slightly narrower up on the boot lid. */
  lidX: number;
  /** y where the pearl edge steps in from `rearX` to `lidX`. */
  lidSideY: number;
  /** y of the boot lid's lower edge, and its extra height at the middle. */
  lidY: number;
  lidArch: number;
}

const PEARL = '#ece4d8';
const WHITES = [
  '#ece4d8',
  '#ece4d8',
  '#f4eee4',
  '#e2dad0',
  '#dcdbdd',
  '#cdd2da',
];
const BLUES = [
  '#0b3a8f',
  '#1252b8',
  '#1b78e0',
  '#3aa0f2',
  '#6cc3fb',
  '#082a6b',
];
const REDS = ['#d71f26', '#ee2f33', '#ff3d3a', '#f2594f', '#b0141f'];
const PALETTES = [WHITES, BLUES, REDS];

const hex = (c: string): [number, number, number] => [
  parseInt(c.slice(1, 3), 16),
  parseInt(c.slice(3, 5), 16),
  parseInt(c.slice(5, 7), 16),
];
const css = (c: number[]) =>
  `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v)))).join(',')})`;
/** Shade of the pattern colour: whites darken toward blue-grey, the rest plainly. */
const shaded = (c: string, f: number, white: boolean) => {
  const [r, g, b] = hex(c);
  return white
    ? css([r * f * 0.92, g * f * 0.96, b * f + 4])
    : css([r * f, g * f, b * f]);
};

/**
 * Diagonal white / blue / red pixel blocks (`blocks-pattern.ts`), pearl white behind the plate. The pattern follows the
 * body through its girth table, so a new car needs that table and the five numbers of `BlocksFit`; a `team` livery draws
 * the same blocks in the colours given. Painted in steps (a block each): some 60 ms in all.
 */
export function pixelBlocks(kit: AtlasKit, G: Girth, fit: BlocksFit) {
  const { Painter, baseCoat } = kit;
  /**
   * The pattern's across-car coordinate p follows the girth: arc length round the body from the roof centre line
   * (`girth.json`, scripts/car-model/girth-table.py). The top chart reads it at |x|, the side charts at y, so a pillar or
   * shoulder that switches charts face by face gets the same block from both.
   */
  /** Girth below which a block is all roof (no side-chart face sits that high). */
  const SIDE_P = 0.3;
  /** Row of the table at z (linear between the two nearest cuts), metres; cached per millimetre of z. */
  const rowCache = new Map<string, number[]>();
  const girthRow = (rows: number[][], z: number): number[] => {
    const key = `${rows === G.top ? 't' : 's'}${Math.round(z * 1000)}`;
    let row = rowCache.get(key);
    if (!row) {
      const t = Math.min(rows.length - 1, Math.max(0, (z - G.z0) / G.dz));
      const i = Math.min(rows.length - 2, Math.floor(t));
      const f = t - i;
      row = rows[i].map((v, k) => ((1 - f) * v + f * rows[i + 1][k]) / 1000);
      rowCache.set(key, row);
    }
    return row;
  };
  /** Inverse of a monotone row: the sample coordinate where the row reaches girth g; 1:1 past either end. Top rows (rising,
   * |x| every dx) or side rows (falling, y every d). */
  const invert = (row: number[], g: number, rising: boolean): number => {
    const n = row.length;
    const step = rising ? G.dx : G.d;
    const at = (k: number) => (rising ? row[k] : -row[k]);
    const v = rising ? g : -g;
    if (v <= at(0)) return v - at(0);
    for (let k = 1; k < n; k++)
      if (v <= at(k)) {
        const f = (v - at(k - 1)) / (at(k) - at(k - 1) || 1);
        return (k - 1 + f) * step;
      }
    return (n - 1) * step + v - at(n - 1);
  };
  /**
   * Below the waist the side keeps straight rows: p = P_REF + (yRef - y), so the rear quarter and doors read level although
   * the section shrinks behind the cabin (boot lower than the roof). Above it p is the girth scaled to fit the section
   * (P_REF at yRef); where that would squash the top more than F_MIN (hood, nose), yRef drops instead (rows dip forward).
   */
  const Y_REF = 0.75;
  const P_REF = 1.18;
  /** Least top squash: the boot corner takes more (its rows stay level by the vent), the hood less. */
  const F_MIN = (z: number) => (z < 0 ? 0.65 : 0.8);
  /** Table rows past the body ends cut the wing / diffuser: read the end rows instead. */
  const zClamp = (z: number) => Math.min(2.1, Math.max(-2.2, z));
  const refCache = new Map<number, [number, number]>();
  /** [yRef, girth at yRef] at z. */
  const ref = (z: number): [number, number] => {
    const key = Math.round(z * 1000);
    let r = refCache.get(key);
    if (!r) {
      const row = girthRow(G.side, z);
      const y = Math.min(Y_REF, invert(row, F_MIN(z) * P_REF, false));
      const t = Math.min(row.length - 1.001, Math.max(0, y / G.d));
      const k = Math.floor(t);
      r = [y, row[k] + (t - k) * (row[k + 1] - row[k])];
      refCache.set(key, r);
    }
    return r;
  };
  /** Body girth of pattern coordinate |p| at z. */
  const girthOf = (z: number, p: number) => {
    const [, s] = ref(z);
    return p <= P_REF ? (p * s) / P_REF : s + p - P_REF;
  };
  /** x on the top chart of pattern coordinate p at z (signed like p). */
  const topX = (z: number, p: number) => {
    const zc = zClamp(z);
    return (
      Math.sign(p) * invert(girthRow(G.top, zc), girthOf(zc, Math.abs(p)), true)
    );
  };
  /** y on the side charts of pattern coordinate |p| at z. */
  const sideY = (z: number, p: number) => {
    const zc = zClamp(z);
    const a = Math.abs(p);
    return a >= P_REF
      ? ref(zc)[0] - (a - P_REF)
      : invert(girthRow(G.side, zc), girthOf(zc, a), false);
  };
  /** Pattern polygon with its edges cut into STEP pieces, so the curved mapping bends them with the body. */
  const STEP = 0.02;
  const dense = (poly: Pt[]): Pt[] =>
    poly.flatMap(([z0, p0], i) => {
      const [z1, p1] = poly[(i + 1) % poly.length];
      const n = Math.max(1, Math.ceil(Math.hypot(z1 - z0, p1 - p0) / STEP));
      return Array.from({ length: n }, (_, k): Pt => [
        z0 + ((z1 - z0) * k) / n,
        p0 + ((p1 - p0) * k) / n,
      ]);
    });

  return function* (
    ctx: CanvasRenderingContext2D,
    info: LiveryInfo,
  ): Generator<void, void> {
    baseCoat(ctx, PEARL);
    const P = new Painter(ctx);
    const own = info.design !== 'team';
    // the reference colours, or the team's base -> accent -> accent2 (shades of each)
    const bands = own ? PALETTES : [[PEARL], [info.accent], [info.accent2]];
    const colour = (band: number, shade: number) =>
      bands[band][shade % bands[band].length];

    const draw = (poly: Pt[], fill: string) => {
      const pts = dense(poly);
      P.top(
        pts.map(([z, p]): Pt => [z, topX(z, p)]),
        fill,
        false,
      );
      // sides: the left side shows p > 0, the right side p < 0 (a block over the centre line never reaches a side)
      if (poly.some(([, p]) => p > SIDE_P))
        P.side(
          pts.map(([z, p]): Pt => [z, sideY(z, Math.max(0, p))]),
          fill,
          'left',
        );
      if (poly.some(([, p]) => p < -SIDE_P))
        P.side(
          pts.map(([z, p]): Pt => [z, sideY(z, Math.min(0, p))]),
          fill,
          'right',
        );
    };

    // a chessboard grown in 3D: every square keeps its full face, and the lines grow back from the faces that start one.
    // Faces first, then the shaded trails over the neighbours, then the faces that own a trail on top again.
    const all = blocks();
    yield;
    for (const b of all) {
      draw(b.face, colour(b.band, b.shade));
      yield;
    }
    for (const b of all) {
      if (!b.trail) continue;
      const base = colour(b.band, b.shade);
      draw(b.trail, own ? shaded(base, b.trailF, b.band === 0) : base);
      yield;
    }
    for (const b of all) {
      if (!b.trail) continue;
      draw(b.face, colour(b.band, b.shade));
      yield;
    }
    // front end: white / silver-white squares (same block size); rear end: pearl white behind the plate
    const front = new Rng(5);
    for (let x = -1.2; x < 1.2; x += CELL)
      for (let y = 0; y < 1.4; y += CELL)
        P.end(
          'front',
          [
            [x, y],
            [x + CELL, y],
            [x + CELL, y + CELL],
            [x, y + CELL],
          ],
          own ? front.pick(WHITES) : PEARL,
          false,
        );
    P.end(
      'rear',
      [
        [-1.2, 0],
        [1.2, 0],
        [1.2, 1.4],
        [-1.2, 1.4],
      ],
      PEARL,
    );
    // rear end: red blocks on the boot lid and the outer corners; the middle (plate area) stays pearl below an arched edge
    // that follows the lid's curve, and the vertical edges at +-fit.rearX run straight down to the bumper
    if (own) {
      const rear = new Rng(9);
      for (let y = 0; y < 1.4; y += CELL)
        for (let x = -1.2; x < 1.2; x += CELL)
          P.end(
            'rear',
            [
              [x, y],
              [x + CELL, y],
              [x + CELL, y + CELL],
              [x, y + CELL],
            ],
            rear.pick(REDS),
            false,
          );
      const arch: Pt[] = [];
      for (let i = 0; i <= 16; i++) {
        const x = -fit.lidX + (2 * fit.lidX * i) / 16;
        arch.push([x, fit.lidY + fit.lidArch * (1 - (x / fit.lidX) ** 2)]);
      }
      P.end(
        'rear',
        [
          [-fit.rearX, 0],
          [fit.rearX, 0],
          [fit.rearX, fit.lidSideY],
          [fit.lidX, fit.lidSideY],
          ...arch.reverse(),
          [-fit.lidX, fit.lidSideY],
          [-fit.rearX, fit.lidSideY],
        ],
        PEARL,
        false,
      );
    }
  };
}

/** The pixel blocks come back as checkers, in the blue and red of the blocks. */
export const blocksCrew = (info: LiveryInfo): CrewLivery => ({
  main: PEARL,
  second: info.design === 'team' ? info.accent : BLUES[1],
  third: info.design === 'team' ? info.accent2 : REDS[0],
  motif: 'checker',
});
