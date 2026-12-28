import type { Cell } from '../sim/board';

/** Where the cards go on screen. DOM-free. */

/** Width of the free lane drawn around the board, in cells. */
export const LANE = 0.5;
/** A card cell is at most this much longer one way than the other. */
const STRETCH = 1.2;
const MAX_CELL = 110;

export interface Fit {
  /** The board is turned on its side (rows run across), for screens taller than wide. */
  transposed: boolean;
  /** Rows and columns as drawn. */
  rows: number;
  cols: number;
  cw: number;
  ch: number;
  width: number;
  height: number;
}

export function fitBoard(
  rows: number,
  cols: number,
  areaW: number,
  areaH: number,
): Fit {
  const transposed = areaH > areaW && cols > rows;
  const r = transposed ? cols : rows;
  const c = transposed ? rows : cols;
  const w = Math.min(areaW / (c + 2 * LANE), MAX_CELL);
  const h = Math.min(areaH / (r + 2 * LANE), MAX_CELL);
  const cw = Math.floor(Math.min(w, h * STRETCH));
  const ch = Math.floor(Math.min(h, w * STRETCH));
  return {
    transposed,
    rows: r,
    cols: c,
    cw,
    ch,
    width: cw * (c + 2 * LANE),
    height: ch * (r + 2 * LANE),
  };
}

/** A board cell as drawn (turned when the board is). */
const shown = (fit: Fit, p: Cell): Cell =>
  fit.transposed ? { r: p.c, c: p.r } : p;

/** Centre of one axis, in cells from the board's edge; -1 and `n` are the lane. */
const along = (i: number, n: number): number =>
  i < 0 ? LANE / 2 : i >= n ? LANE * 1.5 + n : LANE + i + 0.5;

/** Pixel centre of a board cell, lane included. */
export function centreOf(fit: Fit, p: Cell): { x: number; y: number } {
  const s = shown(fit, p);
  return {
    x: along(s.c, fit.cols) * fit.cw,
    y: along(s.r, fit.rows) * fit.ch,
  };
}

export type Direction = 'up' | 'down' | 'left' | 'right';

/** Keyboard / pad: the card to go to from `from` in a direction, among `cards`. Null = none that way. */
export function nextCard(
  fit: Fit,
  cellOf: (i: number) => Cell,
  cards: readonly number[],
  from: number,
  dir: Direction,
): number | null {
  const a = shown(fit, cellOf(from));
  const [dr, dc] = {
    up: [-1, 0],
    down: [1, 0],
    left: [0, -1],
    right: [0, 1],
  }[dir];
  let best: number | null = null;
  let bestCost = Infinity;
  for (const i of cards) {
    const b = shown(fit, cellOf(i));
    const forward = (b.r - a.r) * dr + (b.c - a.c) * dc;
    if (forward <= 0) continue;
    const side = Math.abs((b.r - a.r) * dc - (b.c - a.c) * dr);
    const cost = forward + side * 2.5;
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return best;
}

/** The card closest to `from` (which may be gone), for keeping the focus after a pair. */
export function nearestCard(
  cellOf: (i: number) => Cell,
  cards: readonly number[],
  from: number,
): number | null {
  const a = cellOf(from);
  let best: number | null = null;
  let bestCost = Infinity;
  for (const i of cards) {
    const b = cellOf(i);
    const cost = (b.r - a.r) ** 2 + (b.c - a.c) ** 2;
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return best;
}
