import { expect, test } from '@rstest/core';
import {
  loadSettings,
  saveSettings,
} from '../../src/games/click-click-connect/game/settings';
import { memoryStorage } from '../../src/games/hole/game/storage';
import {
  centreOf,
  fitBoard,
  nearestCard,
  nextCard,
} from '../../src/games/click-click-connect/game/layout';
import {
  TOP_N,
  loadScores,
  recordScore,
  scoreKey,
} from '../../src/games/click-click-connect/game/scores';
import { Board } from '../../src/games/click-click-connect/sim/board';
import { Rng } from '../../src/shared/rng';

test('fitBoard: inside the area, turned on a tall screen', () => {
  for (const [w, h] of [
    [1260, 640],
    [780, 396],
    [374, 690],
  ]) {
    const fit = fitBoard(9, 16, w, h);
    expect(fit.transposed).toBe(h > w);
    expect([fit.rows, fit.cols]).toEqual(h > w ? [16, 9] : [9, 16]);
    expect(fit.width).toBeLessThanOrEqual(w);
    expect(fit.height).toBeLessThanOrEqual(h);
    expect(Math.min(fit.cw, fit.ch)).toBeGreaterThanOrEqual(36);
  }
});

test('centreOf: the lane around the board stays inside the drawing', () => {
  for (const fit of [fitBoard(6, 12, 800, 400), fitBoard(6, 12, 400, 800)])
    for (const p of [
      { r: -1, c: -1 },
      { r: 6, c: 12 },
    ]) {
      const { x, y } = centreOf(fit, p);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(fit.width);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(fit.height);
    }
});

test('nextCard / nearestCard move over the cards that are left', () => {
  const b = new Board(3, 3);
  const cell = (i: number) => b.cell(i);
  const fit = fitBoard(3, 3, 600, 600);
  // 0 . 2
  // . . .
  // . 7 .
  const cards = [0, 2, 7];
  expect(nextCard(fit, cell, cards, 0, 'right')).toBe(2);
  expect(nextCard(fit, cell, cards, 0, 'down')).toBe(7);
  expect(nextCard(fit, cell, cards, 0, 'left')).toBeNull();
  expect(nextCard(fit, cell, cards, 7, 'up')).not.toBeNull();
  expect(nearestCard(cell, cards, 1)).toBe(0);
});

test('scores: best score first, then the faster time, top five kept', () => {
  const store = memoryStorage();
  const add = (score: number, time: number) =>
    recordScore(store, 'animals', 'easy', { score, time, date: 1 });
  expect(add(5000, 100).rank).toBe(1);
  expect(add(5000, 90).rank).toBe(1);
  expect(add(6000, 500).rank).toBe(1);
  add(4000, 10);
  add(3000, 10);
  expect(add(2000, 10).rank).toBe(0);
  const list = loadScores(store, 'animals', 'easy');
  expect(list.length).toBe(TOP_N);
  expect(list.map((e) => [e.score, e.time]).slice(0, 3)).toEqual([
    [6000, 500],
    [5000, 90],
    [5000, 100],
  ]);
  expect(loadScores(store, 'animals', 'hard')).toEqual([]);
  expect(loadScores(store, 'cars', 'easy')).toEqual([]);
  store.setItem(scoreKey('animals', 'hard'), 'not json');
  expect(loadScores(store, 'animals', 'hard')).toEqual([]);
});

test('nextCard: arrows reach every card, however the board has emptied', () => {
  const rng = new Rng(11);
  const fit = fitBoard(6, 12, 1200, 600);
  const b = new Board(6, 12);
  for (let round = 0; round < 200; round++) {
    const cards = [...b.cells.keys()].filter(() => rng.chance(rng.next()));
    for (const from of cards) {
      const seen = new Set([from]);
      const open = [from];
      for (const i of open)
        for (const dir of ['up', 'down', 'left', 'right'] as const) {
          const n = nextCard(fit, (k) => b.cell(k), cards, i, dir);
          if (n !== null && !seen.has(n)) {
            seen.add(n);
            open.push(n);
          }
        }
      expect(seen.size).toBe(cards.length);
    }
  }
});

test('settings: table colour and cards are kept, unknown ones fall back to the first', () => {
  const store = memoryStorage();
  expect(loadSettings(store)).toEqual({
    sound: true,
    table: 'meadow',
    cards: 'animals',
  });
  saveSettings(store, {
    sound: false,
    table: 'berry',
    cards: 'cars',
  });
  expect(loadSettings(store)).toEqual({
    sound: false,
    table: 'berry',
    cards: 'cars',
  });
  store.setItem('connect.settings', '{"table":"mud","cards":"dogs"}');
  expect(loadSettings(store)).toMatchObject({
    table: 'meadow',
    cards: 'animals',
  });
});
