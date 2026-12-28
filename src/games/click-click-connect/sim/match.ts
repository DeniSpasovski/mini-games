import { Rng } from '../../../shared/rng';
import {
  EMPTY,
  findMove,
  findPath,
  type Board,
  type Cell,
  type Move,
} from './board';
import { deal, reshuffle } from './deal';

export type LevelId = 'easy' | 'hard';

export interface Level {
  id: LevelId;
  name: string;
  rows: number;
  cols: number;
}

/** Every picture is on this many cards. */
export const COPIES = 4;

export const LEVELS: Record<LevelId, Level> = {
  easy: { id: 'easy', name: 'Easy', rows: 6, cols: 12 },
  hard: { id: 'hard', name: 'Hard', rows: 9, cols: 16 },
};

export const kindsOn = (l: Level): number => (l.rows * l.cols) / COPIES;

export const HINTS = 3;
export const SHUFFLES = 3;

/** Points: per pair, extra per step of a streak (pairs at most `STREAK_WINDOW` seconds apart). */
export const PAIR_POINTS = 100;
export const STREAK_POINTS = 20;
export const STREAK_MAX = 10;
export const STREAK_WINDOW = 6;

export type Phase = 'playing' | 'won';

export type TapResult =
  | { type: 'none' }
  | { type: 'select'; card: number }
  | { type: 'deselect'; card: number }
  /** Two different pictures, or no line between them (`blocked`); the second card is now the selected one. */
  | { type: 'miss'; from: number; card: number; blocked: boolean }
  | {
      type: 'match';
      a: number;
      b: number;
      path: Cell[];
      points: number;
      /** Nothing was left to join, so the cards were mixed for free. */
      reshuffled: boolean;
    };

/**
 * One game: the board, the clock and the points. There is no time limit: the clock counts up, and the result is the time
 * and the score. DOM-free; the view calls `tap`, `hint`, `shuffle` and `step`.
 */
export class Match {
  readonly board: Board;
  readonly pairs: number;
  phase: Phase = 'playing';
  /** Seconds played. */
  time = 0;
  score = 0;
  pairsLeft: number;
  streak = 0;
  bestStreak = 0;
  hintsLeft = HINTS;
  shufflesLeft = SHUFFLES;
  selected: number | null = null;
  /** The pair a hint is showing, until it is taken or the cards move. */
  hinted: Move | null = null;
  private sinceMatch = Infinity;
  private readonly rng: Rng;

  /** `kinds`: how many different pictures there are to pick from. */
  constructor(
    readonly level: Level,
    readonly seed: number,
    kinds: number,
  ) {
    this.rng = new Rng(seed);
    const all = Array.from({ length: kinds }, (_, i) => i);
    for (let i = all.length - 1; i > 0; i--) {
      const j = this.rng.int(0, i);
      [all[i], all[j]] = [all[j], all[i]];
    }
    const used = all.slice(0, kindsOn(level));
    if (used.length < kindsOn(level))
      throw new Error('not enough kinds of card');
    this.board = deal(level.rows, level.cols, used, COPIES, this.rng);
    this.pairs = this.pairsLeft = (level.rows * level.cols) / 2;
  }

  step(dt: number): void {
    if (this.phase !== 'playing') return;
    this.time += dt;
    this.sinceMatch += dt;
    if (this.sinceMatch > STREAK_WINDOW) this.streak = 0;
  }

  tap(card: number): TapResult {
    const { board, selected } = this;
    if (this.phase !== 'playing' || (board.cells[card] ?? EMPTY) === EMPTY)
      return { type: 'none' };
    if (selected === null) {
      this.selected = card;
      return { type: 'select', card };
    }
    if (selected === card) {
      this.selected = null;
      return { type: 'deselect', card };
    }
    const same = board.cells[selected] === board.cells[card];
    const path = same
      ? findPath(board, board.cell(selected), board.cell(card))
      : null;
    if (!path) {
      this.streak = 0;
      this.sinceMatch = Infinity;
      this.selected = card;
      return { type: 'miss', from: selected, card, blocked: same };
    }
    return this.take(selected, card, path);
  }

  private take(a: number, b: number, path: Cell[]): TapResult {
    const { board } = this;
    board.cells[a] = board.cells[b] = EMPTY;
    this.selected = null;
    this.hinted = null;
    this.pairsLeft--;
    this.streak = this.sinceMatch <= STREAK_WINDOW ? this.streak + 1 : 1;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.sinceMatch = 0;
    const points =
      PAIR_POINTS + STREAK_POINTS * (Math.min(this.streak, STREAK_MAX) - 1);
    this.score += points;
    let reshuffled = false;
    if (this.pairsLeft === 0) this.phase = 'won';
    else if (!findMove(board)) {
      reshuffle(board, this.rng);
      reshuffled = true;
    }
    return { type: 'match', a, b, path, points, reshuffled };
  }

  /** Shows a pair that can be joined; pressing again while it shows costs nothing. */
  hint(): Move | null {
    if (this.phase !== 'playing') return null;
    if (this.hinted) return this.hinted;
    if (this.hintsLeft === 0) return null;
    this.hinted = findMove(this.board);
    if (this.hinted) this.hintsLeft--;
    return this.hinted;
  }

  shuffle(): boolean {
    if (this.phase !== 'playing' || this.shufflesLeft === 0) return false;
    this.shufflesLeft--;
    this.selected = null;
    this.hinted = null;
    reshuffle(this.board, this.rng);
    return true;
  }
}
