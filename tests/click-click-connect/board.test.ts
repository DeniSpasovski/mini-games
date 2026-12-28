import { expect, test } from '@rstest/core';
import {
  Board,
  findMove,
  findPath,
} from '../../src/games/click-click-connect/sim/board';

/** '.' = free, a letter = a card with that animal. */
function board(...rows: string[]): Board {
  const b = new Board(rows.length, rows[0].length);
  rows.forEach((row, r) =>
    [...row].forEach((ch, c) => {
      if (ch !== '.') b.cells[r * b.cols + c] = ch.charCodeAt(0) - 97;
    }),
  );
  return b;
}
const path = (b: Board, r1: number, c1: number, r2: number, c2: number) =>
  findPath(b, { r: r1, c: c1 }, { r: r2, c: c2 })?.map((p) => [p.r, p.c]);

test('neighbours and a clear straight line join without a turn', () => {
  const two = [
    [1, 0],
    [1, 1],
  ];
  expect(path(board('bbb', 'aab', 'bbb'), 1, 0, 1, 1)).toEqual(two);
  expect(path(board('bbbb', 'a..a', 'bbbb'), 1, 0, 1, 3)).toEqual([
    [1, 0],
    [1, 3],
  ]);
});

test('one and two turns through free cells', () => {
  expect(path(board('a.b', 'b.b', 'b.a'), 0, 0, 2, 2)).toEqual([
    [0, 0],
    [0, 1],
    [2, 1],
    [2, 2],
  ]);
  expect(path(board('bbbb', 'ba.b', 'bbab', 'bbbb'), 1, 1, 2, 2)).toEqual([
    [1, 1],
    [1, 2],
    [2, 2],
  ]);
});

test('the line may run around the outside of the board', () => {
  expect(path(board('aba', 'bbb'), 0, 0, 0, 2)).toEqual([
    [0, 0],
    [-1, 0],
    [-1, 2],
    [0, 2],
  ]);
});

test('three turns are too many, and cards block the line', () => {
  // from the top edge to the left edge: up, across, down, in
  expect(path(board('bab', 'abb', 'bbb'), 0, 1, 1, 0)).toBeUndefined();
  // closed in on all sides
  expect(path(board('bbbbb', 'babab', 'bbbbb'), 1, 1, 1, 3)).toBeUndefined();
});

test('a card is not joined with itself', () => {
  expect(path(board('a.'), 0, 0, 0, 0)).toBeUndefined();
});

test('findMove: the simplest pair, null when stuck', () => {
  const m = findMove(board('abba', 'cdcd'))!;
  expect([m.a, m.b]).toEqual([1, 2]);
  expect(findMove(board('ab', 'ba'))).toBeNull();
  expect(findMove(board('..', '..'))).toBeNull();
});
