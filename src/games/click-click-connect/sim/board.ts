/** One place on the board. Row / column -1 and `rows` / `cols` are the free lane around it, where lines may run. */
export interface Cell {
  r: number;
  c: number;
}

export const EMPTY = -1;

/** The grid of cards: each cell holds a kind of card (its index in the set) or `EMPTY`. DOM-free. */
export class Board {
  readonly cells: Int16Array;

  constructor(
    readonly rows: number,
    readonly cols: number,
  ) {
    this.cells = new Int16Array(rows * cols).fill(EMPTY);
  }

  index(p: Cell): number {
    return p.r * this.cols + p.c;
  }

  cell(i: number): Cell {
    return { r: Math.floor(i / this.cols), c: i % this.cols };
  }

  /** The card at a place; the lane around the board is always free. */
  at(r: number, c: number): number {
    if (r < 0 || c < 0 || r >= this.rows || c >= this.cols) return EMPTY;
    return this.cells[r * this.cols + c];
  }

  /** Indices of the cells that still hold a card. */
  occupied(): number[] {
    const out: number[] = [];
    this.cells.forEach((k, i) => {
      if (k !== EMPTY) out.push(i);
    });
    return out;
  }
}

/** Every step of the line through these corners is free (its two ends are the cards themselves). */
function isFree(board: Board, corners: Cell[]): boolean {
  const last = corners.length - 1;
  for (let i = 0; i < last; i++) {
    const p = corners[i];
    const q = corners[i + 1];
    const dr = Math.sign(q.r - p.r);
    const dc = Math.sign(q.c - p.c);
    let { r, c } = p;
    while (r !== q.r || c !== q.c) {
      r += dr;
      c += dc;
      const end = i === last - 1 && r === q.r && c === q.c;
      if (!end && board.at(r, c) !== EMPTY) return false;
    }
  }
  return true;
}

/** Drop repeated points and points in the middle of a straight run. */
function simplify(corners: Cell[]): Cell[] {
  const out: Cell[] = [];
  for (const p of corners) {
    const a = out[out.length - 1];
    if (a && a.r === p.r && a.c === p.c) continue;
    const b = out[out.length - 2];
    if (
      a &&
      b &&
      ((a.r === b.r && a.r === p.r) || (a.c === b.c && a.c === p.c))
    )
      out.pop();
    out.push(p);
  }
  return out;
}

const lengthOf = (path: Cell[]): number =>
  path
    .slice(1)
    .reduce(
      (n, p, i) => n + Math.abs(p.r - path[i].r) + Math.abs(p.c - path[i].c),
      0,
    );

/**
 * The line between two cells: horizontal and vertical runs over free cells, at most two turns. Returns its corners from
 * `a` to `b` (fewest turns, then shortest), or null. Says nothing about the pictures on them.
 *
 * A line with at most two turns crosses over on one row or one column, so trying each of them covers every case.
 */
export function findPath(board: Board, a: Cell, b: Cell): Cell[] | null {
  if (a.r === b.r && a.c === b.c) return null;
  let best: Cell[] | null = null;
  let bestCost = Infinity;
  const consider = (corners: Cell[]) => {
    const path = simplify(corners);
    const cost = path.length * 1000 + lengthOf(path);
    if (cost < bestCost && isFree(board, path)) {
      best = path;
      bestCost = cost;
    }
  };
  for (let r = -1; r <= board.rows; r++)
    consider([a, { r, c: a.c }, { r, c: b.c }, b]);
  for (let c = -1; c <= board.cols; c++)
    consider([a, { r: a.r, c }, { r: b.r, c }, b]);
  return best;
}

export interface Move {
  a: number;
  b: number;
  path: Cell[];
}

/** A pair that can be joined now: the one with the simplest line. Null = stuck (or cleared). */
export function findMove(board: Board): Move | null {
  const byAnimal = new Map<number, number[]>();
  for (const i of board.occupied()) {
    const k = board.cells[i];
    byAnimal.set(k, [...(byAnimal.get(k) ?? []), i]);
  }
  let best: Move | null = null;
  let bestCost = Infinity;
  for (const cells of byAnimal.values())
    for (let i = 0; i < cells.length; i++)
      for (let j = i + 1; j < cells.length; j++) {
        const path = findPath(
          board,
          board.cell(cells[i]),
          board.cell(cells[j]),
        );
        if (!path) continue;
        const cost = path.length * 1000 + lengthOf(path);
        if (cost < bestCost) {
          best = { a: cells[i], b: cells[j], path };
          bestCost = cost;
        }
      }
  return best;
}
