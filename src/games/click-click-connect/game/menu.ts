import { aboutHtml } from '../../../shared/about';
import { portalUrl } from '../../../shared/portal-link';
import { button, el, fmtTime } from '../../hole/game/dom';
import { LEVELS, type Level, type LevelId } from '../sim/match';
import manifest from '../game.json';
import { CAR_CREDITS } from './cars';
import { PICTURES } from './pictures';
import type { ScoreEntry } from './scores';
import { SETS, type SetId } from './sets';
import { TABLES, type TableId } from './settings';

export const VERSION = manifest.version;

/** Time taken, whole seconds gone. */
export const clock = (s: number): string => fmtTime(Math.floor(s));

export interface MenuApi {
  best(level: LevelId): ScoreEntry | undefined;
  sound(): boolean;
  setSound(on: boolean): void;
  cards(): SetId;
  setCards(set: SetId): void;
  table(): TableId;
  setTable(table: TableId): void;
  play(level: LevelId): void;
  resume(): void;
  restart(): void;
  quit(): void;
}

export interface ResultData {
  /** Name of the card set. */
  cards: string;
  level: Level;
  score: number;
  time: number;
  bestStreak: number;
  hintsUsed: number;
  shufflesUsed: number;
  list: readonly ScoreEntry[];
  /** The new entry in `list`, 0 = not listed. */
  rank: number;
}

const num = (n: number) => n.toLocaleString('en-US');

/** The title / pause / result cards over the table. */
export class Menu {
  readonly el = el('div', 'ccc-screen');

  constructor(private readonly api: MenuApi) {}

  get open(): boolean {
    return this.el.classList.contains('on');
  }

  hide(): void {
    this.el.classList.remove('on');
    this.el.replaceChildren();
  }

  private mount(...kids: HTMLElement[]): void {
    this.el.replaceChildren(...kids);
    this.el.classList.add('on');
    this.el
      .querySelector<HTMLElement>('[data-primary]')
      ?.focus({ preventScroll: true });
  }

  private row(...kids: HTMLElement[]): HTMLElement {
    const r = el('div', 'ccc-row');
    r.append(...kids);
    return r;
  }

  private back(to: () => void): HTMLButtonElement {
    const b = button('Back', 'gray small', to, 'back');
    b.setAttribute('data-back', '');
    b.setAttribute('data-primary', '');
    return b;
  }

  /** The way back to the portal, where there is one. */
  private allGames(): HTMLButtonElement[] {
    const url = portalUrl();
    return url
      ? [button('All games', 'blue small', () => (location.href = url), 'back')]
      : [];
  }

  /** One button per table colour; the one in use is ringed. */
  private tables(): HTMLElement {
    const row = el('div', 'ccc-tables', '', {
      role: 'group',
      'aria-label': 'Table colour',
    });
    row.append(el('span', '', 'Table'));
    const buttons = TABLES.map((t) => {
      const b = el('button', 'ccc-table', '', {
        type: 'button',
        'aria-label': `${t.name} table`,
        title: t.name,
      });
      b.dataset.table = t.id;
      b.addEventListener('click', () => {
        this.api.setTable(t.id);
        show();
      });
      return b;
    });
    const show = () => {
      for (const b of buttons)
        b.setAttribute(
          'aria-pressed',
          `${b.dataset.table === this.api.table()}`,
        );
    };
    show();
    row.append(...buttons);
    return row;
  }

  /** Animals or cars on the cards. */
  private sets(): HTMLElement {
    const row = el('div', 'ccc-sets', '', {
      role: 'group',
      'aria-label': 'Cards',
    });
    for (const s of Object.values(SETS)) {
      const b = el('button', 'ccc-set', s.name, {
        type: 'button',
        'aria-pressed': `${s.id === this.api.cards()}`,
      });
      b.dataset.set = s.id;
      b.addEventListener('click', () => {
        this.api.setCards(s.id);
        this.start(); // its pictures and best results
        this.el
          .querySelector<HTMLElement>(`[data-set='${s.id}']`)
          ?.focus({ preventScroll: true });
      });
      row.append(b);
    }
    return row;
  }

  start(): void {
    const card = el('div', 'ccc-panel');
    const strip = el('div', 'ccc-strip');
    const set = SETS[this.api.cards()];
    for (const id of set.sample) {
      const k = set.cards.findIndex((c) => c.id === id);
      const s = el('span');
      s.style.background = set.cards[k].bg;
      s.append(el('img', '', '', { src: PICTURES[set.id][k], alt: '' }));
      strip.append(s);
    }
    const look = this.row(this.sets(), this.tables());
    look.classList.add('ccc-look');
    const levels = this.row(
      ...Object.values(LEVELS).map((l) => {
        const b = button('', 'go', () => this.api.play(l.id));
        b.classList.add('ccc-level');
        const best = this.api.best(l.id);
        b.append(
          el('b', '', l.name),
          el('span', '', `${l.rows} × ${l.cols}`),
          el(
            'small',
            '',
            best
              ? `Best ${num(best.score)} · ${clock(best.time)}`
              : 'Not played yet',
          ),
        );
        if (l.id === 'easy') b.setAttribute('data-primary', '');
        return b;
      }),
    );
    const sound = button(
      this.api.sound() ? 'Sound: on' : 'Sound: off',
      'gray small',
      () => {
        this.api.setSound(!this.api.sound());
        sound.textContent = this.api.sound() ? 'Sound: on' : 'Sound: off';
      },
    );
    const more = this.row(
      button('How to play', 'gray small', () => this.howTo()),
      sound,
      button('About', 'gray small', () => this.about()),
    );
    card.append(
      el('h1', 'ccc-title', 'CLICK CLICK CONNECT'),
      strip,
      el('p', 'ccc-sub', set.goal),
      look,
      levels,
      more,
    );
    card.append(...this.allGames());
    card.append(el('div', 'ccc-version', `v${VERSION}`));
    this.mount(card);
  }

  howTo(): void {
    const card = el('div', 'ccc-panel');
    const list = el('ul', 'ccc-list');
    for (const t of [
      SETS[this.api.cards()].rule,
      'A line has to join them: straight up, down or sideways, with at most two turns. It only crosses empty places and may go around the outside of the board.',
      'Clear every card. There is no time limit; your result is your score and your time.',
      'Pairs in quick succession build a streak that is worth more points.',
      'When no pair is left to join, the cards mix by themselves. You also have 3 hints and 3 shuffles.',
      'Keyboard: arrows and Enter, H for a hint, S to shuffle, Esc to pause. A gamepad works too.',
    ])
      list.append(el('li', '', t));
    card.append(
      el('h2', 'ccc-h2', 'How to play'),
      list,
      this.back(() => this.start()),
    );
    this.mount(card);
  }

  about(): void {
    const card = el('div', 'ccc-panel');
    const body = el('div', 'ccc-about');
    body.innerHTML = aboutHtml({
      version: VERSION,
      description:
        'A card matching puzzle with the animals of Hole Island’s Animal Island or the cars of Gravel Rally.',
      assets:
        'The animals, the cards and the sounds were generated by AI agents. The car pictures show the models listed below, repainted for Gravel Rally.',
      builtWith: [
        {
          label: 'Fredoka and Nunito',
          note: 'UI fonts, SIL Open Font License 1.1',
        },
        ...CAR_CREDITS.map((label) => ({
          label,
          note: 'car model, CC BY 4.0',
        })),
      ],
    });
    card.append(
      el('h2', 'ccc-h2', 'About'),
      body,
      this.back(() => this.start()),
    );
    this.mount(card);
  }

  pause(): void {
    const card = el('div', 'ccc-panel narrow');
    const resume = button('Resume', 'go', () => this.api.resume(), 'play');
    resume.setAttribute('data-primary', '');
    resume.setAttribute('data-back', '');
    resume.setAttribute('data-start', '');
    card.append(
      el('h2', 'ccc-h2', 'Paused'),
      resume,
      this.tables(),
      button('Restart', 'orange', () => this.api.restart()),
      button('Menu', 'gray', () => this.api.quit()),
      ...this.allGames(),
    );
    this.mount(card);
  }

  result(r: ResultData): void {
    const card = el('div', 'ccc-panel');
    const stat = (label: string, value: string, cls = '') => {
      const s = el('div', `ccc-stat ${cls}`.trim());
      s.append(el('small', '', label), el('b', '', value));
      return s;
    };
    const head = this.row(
      stat('Time', clock(r.time), 'big'),
      stat('Score', num(r.score), 'big'),
    );
    const stats = this.row(
      stat('Best streak', `${r.bestStreak}`),
      stat('Hints used', `${r.hintsUsed}`),
      stat('Shuffles used', `${r.shufflesUsed}`),
    );
    const table = el('table', 'ccc-scores');
    r.list.forEach((e, i) => {
      const tr = el('tr', i + 1 === r.rank ? 'you' : '');
      for (const t of [
        `${i + 1}.`,
        num(e.score),
        clock(e.time),
        new Date(e.date).toLocaleDateString(),
      ])
        tr.append(el('td', '', t));
      table.append(tr);
    });
    const again = button('Play again', 'go', () => this.api.restart(), 'play');
    again.setAttribute('data-primary', '');
    again.setAttribute('data-start', '');
    const menu = button('Menu', 'gray', () => this.api.quit(), 'back');
    menu.setAttribute('data-back', '');
    card.append(
      el('h2', 'ccc-h2', r.rank === 1 ? 'New best!' : 'Board cleared!'),
      head,
      stats,
    );
    if (r.list.length)
      card.append(
        el(
          'h3',
          'ccc-h3',
          `Top ${r.level.name} results, ${r.cards.toLowerCase()}`,
        ),
        table,
      );
    card.append(this.row(again, menu, ...this.allGames()));
    this.mount(card);
  }
}
