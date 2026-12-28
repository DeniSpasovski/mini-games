import { readdirSync } from 'node:fs';
import { expect, test } from '@rstest/core';
import { ANIMALS } from '../../src/games/click-click-connect/game/animals';
import {
  CAR_CREDITS,
  CARS,
} from '../../src/games/click-click-connect/game/cars';
import { SETS } from '../../src/games/click-click-connect/game/sets';
import {
  Board,
  EMPTY,
  findMove,
} from '../../src/games/click-click-connect/sim/board';
import { layOut } from '../../src/games/click-click-connect/sim/deal';
import {
  COPIES,
  HINTS,
  LEVELS,
  Match,
  PAIR_POINTS,
  STREAK_POINTS,
  STREAK_WINDOW,
  SHUFFLES,
  kindsOn,
} from '../../src/games/click-click-connect/sim/match';
import { getItem } from '../../src/games/hole/items/catalog';
import { TEAMS } from '../../src/games/rally/assets/builders/teams';
import { ALL_CARS } from '../../src/games/rally/cars';
import { isTestCar } from '../../src/games/rally/release';
import { Rng } from '../../src/shared/rng';

const levels = Object.values(LEVELS);
const newMatch = (seed = 1, level = LEVELS.easy) =>
  new Match(level, seed, ANIMALS.length);

/** Joins the pair `findMove` offers. */
function playOne(m: Match) {
  const move = findMove(m.board)!;
  m.tap(move.a);
  return m.tap(move.b);
}

test('the boards: 6 x 12 on easy, twice the cards on hard, enough pictures in every set', () => {
  expect([LEVELS.easy.rows, LEVELS.easy.cols]).toEqual([6, 12]);
  expect(kindsOn(LEVELS.hard)).toBe(2 * kindsOn(LEVELS.easy));
  for (const l of levels)
    for (const s of Object.values(SETS))
      expect(kindsOn(l)).toBeLessThanOrEqual(s.cards.length);
});

for (const set of Object.values(SETS))
  test(`${set.name}: every card is different and has its picture, no picture is left over`, () => {
    const ids = set.cards.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(set.cards.map((c) => c.name)).size).toBe(ids.length);
    expect(
      readdirSync(`src/games/click-click-connect/assets/${set.id}`).sort(),
    ).toEqual(ids.map((id) => `${id}.webp`).sort());
    for (const id of set.sample) expect(ids).toContain(id);
  });

test('the animals are Animal Island items', () => {
  for (const a of ANIMALS) expect(getItem(a.id).map).toBe('animal');
});

test('the cars are released Gravel Rally cars in liveries they have, and every model on them is credited', () => {
  const credits = CAR_CREDITS.join(' ');
  for (const c of CARS) {
    const def = ALL_CARS.find((d) => d.id === c.car)!;
    expect(isTestCar(def.id)).toBe(false);
    if (c.team === undefined) expect(def.model.paints[c.livery!]).toBeDefined();
    else expect(TEAMS[c.team]).toBeDefined();
    expect(c.name.startsWith(`${def.name}, `)).toBe(true);
    // (`"<title>" by <author>`, as the car's own credit has it)
    const model = def.model.gltf!.credit;
    const [, title, author] = /"([^"]+)" by ([^,(]+)/.exec(model)!;
    expect(credits).toContain(`"${title}" by ${author.trim()}`);
  }
});

for (const level of levels)
  test(`${level.id}: ${COPIES} cards per picture, same seed = same deal`, () => {
    const m = newMatch(7, level);
    const n = new Map<number, number>();
    for (const k of m.board.cells) n.set(k, (n.get(k) ?? 0) + 1);
    expect(n.has(EMPTY)).toBe(false);
    expect([...n.values()]).toEqual(Array(kindsOn(level)).fill(COPIES));
    expect([...newMatch(7, level).board.cells]).toEqual([...m.board.cells]);
    expect([...newMatch(8, level).board.cells]).not.toEqual([...m.board.cells]);
  });

test('layOut fills any shape, down to a single column', () => {
  for (const cells of [
    [1, 5, 9, 13],
    [0, 3, 12, 15],
    [0, 1, 2, 3, 6, 9],
  ]) {
    const b = new Board(4, 4);
    layOut(
      b,
      cells,
      cells.slice(cells.length / 2).map((_, i) => i),
      new Rng(3),
    );
    expect(b.occupied()).toEqual([...cells].sort((x, y) => x - y));
    expect(findMove(b)).not.toBeNull();
  }
});

test('every game can be played to the end', () => {
  for (const level of levels)
    for (let seed = 1; seed <= 12; seed++) {
      const m = newMatch(seed, level);
      while (m.phase === 'playing') expect(playOne(m).type).toBe('match');
      expect(m.phase).toBe('won');
      expect(m.board.occupied()).toEqual([]);
    }
});

test('a pair that leaves the board stuck mixes it for free', () => {
  const m = newMatch();
  const { board } = m;
  board.cells.fill(EMPTY);
  // two animals crossed in a corner cannot be joined; a third pair sits apart
  const at = (r: number, c: number) => board.index({ r, c });
  board.cells[at(0, 0)] = board.cells[at(1, 1)] = 0;
  board.cells[at(0, 1)] = board.cells[at(1, 0)] = 1;
  board.cells[at(4, 5)] = board.cells[at(4, 6)] = 2;
  const places = [at(0, 0), at(0, 1), at(1, 0), at(1, 1)];
  m.tap(at(4, 5));
  const r = m.tap(at(4, 6));
  expect(r.type === 'match' && r.reshuffled).toBe(true);
  expect(m.shufflesLeft).toBe(SHUFFLES);
  expect(board.occupied()).toEqual(places);
  expect(findMove(board)).not.toBeNull();
});

test('tap: select, deselect, miss moves the selection and ends the streak', () => {
  const m = newMatch();
  playOne(m);
  expect(m.streak).toBe(1);
  const [a] = m.board.occupied();
  const other = m.board
    .occupied()
    .find((i) => m.board.cells[i] !== m.board.cells[a])!;
  expect(m.tap(a).type).toBe('select');
  expect(m.tap(a).type).toBe('deselect');
  m.tap(a);
  expect(m.tap(other)).toEqual({
    type: 'miss',
    from: a,
    card: other,
    blocked: false,
  });
  expect(m.selected).toBe(other);
  expect(m.streak).toBe(0);
});

test('points: pairs and streaks inside the window', () => {
  const m = newMatch();
  playOne(m);
  m.step(STREAK_WINDOW - 1);
  playOne(m);
  expect(m.score).toBe(2 * PAIR_POINTS + STREAK_POINTS);
  m.step(STREAK_WINDOW + 1);
  expect(m.streak).toBe(0);
  playOne(m);
  expect(m.score).toBe(3 * PAIR_POINTS + STREAK_POINTS);
});

test('no time limit: the clock counts up and stops when the board is clear', () => {
  const m = newMatch();
  m.step(3600);
  expect(m.phase).toBe('playing');
  while (m.phase === 'playing') playOne(m);
  m.step(10);
  expect(m.time).toBe(3600);
  expect(m.tap(0).type).toBe('none');
});

test('hints and shuffles run out', () => {
  const m = newMatch();
  const first = m.hint();
  expect(m.hint()).toBe(first); // still showing: free
  expect(m.hintsLeft).toBe(HINTS - 1);
  const before = [...m.board.cells];
  let shuffles = 0;
  while (m.shuffle()) shuffles++;
  expect(shuffles).toBe(SHUFFLES);
  expect(m.hinted).toBeNull();
  expect([...m.board.cells].sort()).toEqual(before.sort());
});
