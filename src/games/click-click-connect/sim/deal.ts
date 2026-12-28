import type { Rng } from '../../../shared/rng';
import { Board, EMPTY, findPath } from './board';

/** How often a neighbour is passed over for a card further away, so a deal is not full of side-by-side pairs. */
const SKIP_NEIGHBOUR = 0.85;

function shuffled<T>(list: readonly T[], rng: Rng): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Puts `pairs` (one kind per pair) on the given cells so that the board can always be cleared: play it out blind, taking
 * any two cells a line can join and giving both the next kind. That order is a solution of the finished board.
 *
 * It never gets stuck: the top cards of any two columns can be joined over the top, and in a single column so can two
 * cards next to each other.
 */
export function layOut(
  board: Board,
  cells: readonly number[],
  pairs: readonly number[],
  rng: Rng,
): void {
  if (cells.length !== pairs.length * 2)
    throw new Error('layOut: two cells per pair');
  const left = new Board(board.rows, board.cols);
  for (const i of cells) left.cells[i] = 0;
  board.cells.fill(EMPTY);
  for (const kind of shuffled(pairs, rng)) {
    const [a, b] = pickJoinable(left, rng);
    left.cells[a] = left.cells[b] = EMPTY;
    board.cells[a] = board.cells[b] = kind;
  }
}

function pickJoinable(left: Board, rng: Rng): [number, number] {
  const order = shuffled(left.occupied(), rng);
  for (const a of order) {
    const pa = left.cell(a);
    let neighbour = -1;
    for (const b of order) {
      if (a === b) continue;
      const pb = left.cell(b);
      if (!findPath(left, pa, pb)) continue;
      const beside = Math.abs(pa.r - pb.r) + Math.abs(pa.c - pb.c) === 1;
      if (!beside || !rng.chance(SKIP_NEIGHBOUR)) return [a, b];
      neighbour = b;
    }
    if (neighbour >= 0) return [a, neighbour];
  }
  throw new Error('layOut: no two cells can be joined');
}

/** A full board: every kind in `kinds` on `copies` cards (an even number). */
export function deal(
  rows: number,
  cols: number,
  kinds: readonly number[],
  copies: number,
  rng: Rng,
): Board {
  const board = new Board(rows, cols);
  const pairs = kinds.flatMap((k) => Array<number>(copies / 2).fill(k));
  layOut(
    board,
    Array.from({ length: rows * cols }, (_, i) => i),
    pairs,
    rng,
  );
  return board;
}

/** Mixes the cards that are left over the places they stand on; the result can be cleared. */
export function reshuffle(board: Board, rng: Rng): void {
  const cells = board.occupied();
  const kinds = cells.map((i) => board.cells[i]).sort((x, y) => x - y);
  layOut(
    board,
    cells,
    kinds.filter((_, i) => i % 2 === 0),
    rng,
  );
}
