import { seconds, track } from '../../../shared/analytics';
import {
  activateFocused,
  attachKeyNav,
  GamepadMenuNav,
  moveFocus,
  type NavAction,
} from '../../../shared/pad-nav';
import { button, el } from '../../hole/game/dom';
import { icon } from '../../hole/game/icons';
import { defaultStorage } from '../../hole/game/storage';
import { LEVELS, Match, type LevelId } from '../sim/match';
import { Sfx } from './audio';
import { BoardView, LINE_MS } from './board-view';
import { nearestCard, nextCard } from './layout';
import { clock, Menu, VERSION } from './menu';
import { PICTURES, preloadPictures } from './pictures';
import { loadScores, recordScore } from './scores';
import { SETS, type SetId } from './sets';
import { loadSettings, saveSettings, type TableId } from './settings';

const GAME = 'click-click-connect';

/** Runs a game: connects the rules (sim/), the board view, the screens and the sounds. */
export class ConnectGame {
  match: Match | null = null;
  paused = false;
  private readonly store = defaultStorage();
  private readonly settings = loadSettings(this.store);
  /** The card set in use; a dev link's (`?cards=`) is not saved. */
  private cards = this.settings.cards;
  private readonly sfx = new Sfx(this.settings.sound);
  private readonly root: HTMLElement;
  private readonly view: BoardView;
  private readonly menu: Menu;
  private readonly hud = el('div', 'ccc-hud');
  private readonly time = el('b');
  private readonly score = el('b');
  private readonly left = el('b');
  private readonly streak = el('div', 'ccc-streak');
  private readonly toast = el('div', 'ccc-toast');
  private readonly hintButton: HTMLButtonElement;
  private readonly shuffleButton: HTMLButtonElement;
  /** A fixed `?seed=` (or a test) deals the same board again and records nothing. */
  private seed: number | null = null;
  /** The cards are mixing: taps wait and the clock stands. */
  private busy = false;
  private last = 0;
  private toastTimer = 0;
  /** Bumped by every new or closed game, so a late timer of the old one does nothing. */
  private run = 0;

  constructor(host: HTMLElement) {
    this.root = el('div', 'ccc-root');
    this.setCards(this.cards);
    this.setTable(this.settings.table);
    this.view = new BoardView((i) => this.tap(i));
    this.menu = new Menu({
      best: (l) => loadScores(this.store, this.cards, l)[0],
      cards: () => this.cards,
      setCards: (set) => {
        this.setCards(set);
        this.settings.cards = set;
        saveSettings(this.store, this.settings);
      },
      sound: () => this.settings.sound,
      setSound: (on) => this.setSound(on),
      table: () => this.settings.table,
      setTable: (t) => {
        this.setTable(t);
        saveSettings(this.store, this.settings);
      },
      play: (l) => this.start(l),
      resume: () => this.resume(),
      restart: () => {
        this.trackQuit('restart');
        this.start(this.match!.level.id, this.seed);
      },
      quit: () => this.quit(),
    });

    const stat = (label: string, value: HTMLElement) => {
      const s = el('div', 'ccc-stat');
      s.append(el('small', '', label), value);
      return s;
    };
    this.hintButton = button('Hint', 'blue small', () => this.hint());
    this.shuffleButton = button(
      'Shuffle',
      'orange small',
      () => this.shuffle(),
      'dice',
    );
    const pause = button(
      '',
      'gray small ccc-pause',
      () => this.pause(),
      'pause',
    );
    pause.setAttribute('aria-label', 'Pause');
    this.hud.append(
      stat('Time', this.time),
      stat('Score', this.score),
      stat('Pairs left', this.left),
      this.streak,
      this.hintButton,
      this.shuffleButton,
      pause,
    );
    this.root.append(this.hud, this.view.el, this.toast, this.menu.el);
    host.append(this.root);

    attachKeyNav(
      () => true,
      (a) => this.nav(a),
    );
    new GamepadMenuNav(
      (a) => this.nav(a),
      () => this.menu.el.querySelector<HTMLElement>('.ccc-panel'),
    );
    window.addEventListener('keydown', (e) => this.key(e));
    document.addEventListener('pointerdown', () => this.sfx.unlock());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    requestAnimationFrame((t) => this.tick(t));
    this.menu.start();
  }

  /** Picks the card set of the next game, and the table that goes with it. */
  setCards(set: SetId): void {
    this.cards = set;
    document.documentElement.dataset.cards = set;
    preloadPictures(set);
  }

  start(level: LevelId, seed: number | null = null): void {
    this.run++;
    this.seed = seed;
    const set = this.cards;
    const { cards } = SETS[set];
    this.match = new Match(
      LEVELS[level],
      seed ?? (Math.random() * 2 ** 32) >>> 0,
      cards.length,
    );
    this.paused = false;
    this.busy = false;
    this.last = 0;
    this.menu.hide();
    this.root.classList.add('playing');
    this.root.classList.remove('paused');
    this.toast.classList.remove('on');
    this.view.load(this.match.board, cards, PICTURES[set]);
    this.refresh();
    if (this.seed === null) track(GAME, 'level_start', this.params());
  }

  pause(): void {
    if (!this.match || this.match.phase !== 'playing' || this.paused) return;
    this.paused = true;
    this.root.classList.add('paused');
    this.menu.pause();
  }

  resume(): void {
    this.paused = false;
    this.last = 0;
    this.root.classList.remove('paused');
    this.menu.hide();
  }

  /** Closes a ranked game left before the board was cleared. */
  private trackQuit(reason: 'quit' | 'restart'): void {
    const m = this.match;
    if (m && m.phase === 'playing' && this.seed === null)
      track(GAME, 'level_end', {
        ...this.params(),
        game_success: false,
        game_reason: reason,
        game_time_s: seconds(m.time),
      });
  }

  quit(): void {
    this.trackQuit('quit');
    this.run++;
    this.match = null;
    this.paused = false;
    this.root.classList.remove('playing', 'paused');
    this.menu.start();
  }

  tap(card: number): void {
    const m = this.match;
    if (!m || this.paused || this.busy) return;
    this.sfx.unlock();
    const byKeys = document.documentElement.dataset.input === 'pad';
    const r = m.tap(card);
    if (r.type === 'none') return;
    if (r.type === 'select' || r.type === 'deselect') this.sfx.pick();
    else if (r.type === 'miss') {
      this.sfx.miss();
      this.view.shake([r.from, r.card]);
      if (r.blocked) this.say('No clear line between them');
    } else {
      this.view.join(r.a, r.b, r.path, r.points);
      this.sfx.match(m.streak);
      if (byKeys) {
        const next = nearestCard(
          (i) => m.board.cell(i),
          m.board.occupied(),
          r.b,
        );
        if (next !== null) this.view.focus(next);
      }
      if (r.reshuffled) this.mix('No pairs left: mixing the cards', LINE_MS);
      if (m.phase === 'won') this.win();
    }
    this.refresh();
  }

  hint(): void {
    const m = this.match;
    if (!m || this.paused || this.busy) return;
    const was = m.hinted;
    if (m.hint() && !was) this.sfx.hint();
    this.refresh();
  }

  shuffle(): void {
    const m = this.match;
    if (!m || this.paused || this.busy || !m.shuffle()) return;
    this.mix('', 0);
    this.refresh();
  }

  /** Holds the board (after the leaving cards, `delay` ms) while the cards change places. */
  private mix(message: string, delay: number): void {
    const run = this.run;
    this.busy = true;
    if (message) this.say(message);
    setTimeout(() => {
      if (run !== this.run) return;
      this.sfx.mix();
      this.view.mix(() => {
        if (run !== this.run) return;
        this.busy = false;
        this.refresh();
      });
    }, delay);
  }

  private win(): void {
    const m = this.match!;
    const run = this.run;
    const entry = { score: m.score, time: m.time, date: Date.now() };
    const ranked = this.seed === null;
    const set = this.cards;
    const { list, rank } = ranked
      ? recordScore(this.store, set, m.level.id, entry)
      : { list: loadScores(this.store, set, m.level.id), rank: 0 };
    if (ranked) {
      const p = {
        ...this.params(),
        game_time_s: seconds(m.time),
        game_score: m.score,
      };
      track(GAME, 'level_end', { ...p, game_success: true });
      track(GAME, 'post_score', p);
    }
    setTimeout(() => {
      if (run !== this.run) return;
      this.sfx.win();
      this.menu.result({
        cards: SETS[set].name,
        level: m.level,
        score: m.score,
        time: m.time,
        bestStreak: m.bestStreak,
        hintsUsed: 3 - m.hintsLeft,
        shufflesUsed: 3 - m.shufflesLeft,
        list,
        rank,
      });
    }, LINE_MS + 250);
  }

  private params() {
    return {
      game_level_name: this.match!.level.id,
      game_version: VERSION,
      game_click_click_connect_cards: this.cards,
    };
  }

  private setSound(on: boolean): void {
    this.settings.sound = this.sfx.enabled = on;
    saveSettings(this.store, this.settings);
    if (on) {
      this.sfx.unlock();
      this.sfx.pick();
    }
  }

  private setTable(table: TableId): void {
    this.settings.table = table;
    const page = document.documentElement;
    page.dataset.table = table;
    // the browser's own bar takes the table's colour
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        'content',
        getComputedStyle(page).getPropertyValue('--ccc-felt-2').trim(),
      );
  }

  private say(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(
      () => this.toast.classList.remove('on'),
      1600,
    );
  }

  /** The HUD and the card marks, from the match. */
  private refresh(): void {
    const m = this.match;
    if (!m) return;
    const text = (e: HTMLElement, t: string) => {
      if (e.textContent !== t) e.textContent = t;
    };
    text(this.time, clock(m.time));
    text(this.score, m.score.toLocaleString('en-US'));
    text(this.left, `${m.pairsLeft}`);
    text(this.streak, m.streak > 1 ? `Streak ×${m.streak}` : '');
    const count = (b: HTMLButtonElement, label: string, n: number) => {
      const t = `${label} ${n}`;
      if (b.dataset.label === t) return;
      b.dataset.label = t;
      b.replaceChildren(
        ...(label === 'Shuffle' ? [icon('dice')] : []),
        el('span', '', label),
        el('em', '', `${n}`),
      );
    };
    count(this.hintButton, 'Hint', m.hintsLeft);
    count(this.shuffleButton, 'Shuffle', m.shufflesLeft);
    this.hintButton.disabled = m.hintsLeft === 0 && !m.hinted;
    this.shuffleButton.disabled = m.shufflesLeft === 0;
    if (!this.busy)
      this.view.mark(m.selected, m.hinted ? [m.hinted.a, m.hinted.b] : []);
  }

  private tick(now: number): void {
    requestAnimationFrame((t) => this.tick(t));
    const dt = this.last ? Math.min(0.25, (now - this.last) / 1000) : 0;
    this.last = now;
    const m = this.match;
    if (!m || this.paused || this.busy || m.phase !== 'playing') return;
    const [was, streak] = [Math.floor(m.time), m.streak];
    m.step(dt);
    if (Math.floor(m.time) !== was || m.streak !== streak) this.refresh();
  }

  private key(e: KeyboardEvent): void {
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    this.sfx.unlock();
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.paused) this.resume();
      else if (this.menu.open)
        this.menu.el.querySelector<HTMLElement>('[data-back]')?.click();
      else this.pause();
    } else if (e.code === 'KeyH') this.hint();
    else if (e.code === 'KeyS') this.shuffle();
  }

  /** Arrows / d-pad / stick, confirm, back and start, on the menus and on the board. */
  private nav(a: NavAction): void {
    this.sfx.unlock();
    if (this.menu.open) {
      const click = (sel: string) =>
        this.menu.el.querySelector<HTMLElement>(sel)?.click();
      if (a === 'back') click('[data-back]');
      else if (a === 'start') click('[data-start]');
      else if (a === 'confirm') activateFocused(this.menu.el);
      else moveFocus(this.menu.el, a);
      return;
    }
    const m = this.match;
    if (!m) return;
    if (a === 'start' || a === 'back') return this.pause();
    const cards = m.board.occupied();
    const at = this.view.focused();
    const onBoard = !this.hud.contains(document.activeElement);
    if (a === 'confirm') {
      if (at >= 0 || !onBoard) activateFocused(this.root);
      else if (cards.length) this.view.focus(cards[0]);
    } else if (at >= 0) {
      const next = nextCard(
        this.view.fit,
        (i) => m.board.cell(i),
        cards,
        at,
        a,
      );
      if (next !== null) this.view.focus(next);
      else if (a === 'up') this.hintButton.focus();
    } else if (onBoard) {
      if (cards.length) this.view.focus(m.selected ?? cards[0]);
    } else moveFocus(this.root, a);
  }
}
