import '../../hole/game/ui-tokens.css';
import '../game/ui-tokens.css';
import '../game/connect.css';
import { installMobileGuards } from '../../../shared/mobile-guards';
import { paramOneOf } from '../../../shared/url-params';
import { findMove, findPath } from '../sim/board';
import { ConnectGame } from '../game/connect-game';
import { SETS } from '../game/sets';

installMobileGuards('.ccc-panel');
const game = new ConnectGame(document.getElementById('root')!);

/** Dev links: `?level=easy|hard` starts at once, `&seed=7` deals that board (not ranked), `&cards=animals|cars` picks the set. */
const query = new URLSearchParams(location.search);
const level = paramOneOf(query.get('level'), ['', 'easy', 'hard'], '');
const cards = paramOneOf(query.get('cards'), ['', 'animals', 'cars'], '');
if (cards) game.setCards(cards);
const seed = Number(query.get('seed'));
if (level)
  game.start(level, query.has('seed') && Number.isFinite(seed) ? seed : null);

/** Console / browser-test hook. */
(window as unknown as { __connect: unknown }).__connect = {
  game,
  sets: SETS,
  get match() {
    return game.match;
  },
  /** A pair that can be joined now, or null; with `turns`, one whose line has that many. */
  findPair: (turns?: number) => {
    const board = game.match?.board;
    if (!board) return null;
    if (turns === undefined) {
      const move = findMove(board);
      return move ? [move.a, move.b] : null;
    }
    const cards = board.occupied();
    for (const a of cards)
      for (const b of cards) {
        if (a >= b || board.cells[a] !== board.cells[b]) continue;
        const path = findPath(board, board.cell(a), board.cell(b));
        if (path && path.length - 2 === turns) return [a, b];
      }
    return null;
  },
  /** Joins up to `n` pairs that can be joined. */
  playPairs: (n = 1) => {
    for (let i = 0; i < n && game.match; i++) {
      const move = findMove(game.match.board);
      if (!move) return;
      game.tap(move.a);
      game.tap(move.b);
    }
  },
};
