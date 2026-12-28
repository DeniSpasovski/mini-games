import {
  activateFocused,
  ensureFocus,
  focusables,
  attachKeyNav,
  GamepadMenuNav,
  watchMenuTick,
  moveFocus,
  type NavAction,
} from '../../../shared/pad-nav';
import { aboutHtml } from '../../../shared/about';
import { portalUrl } from '../../../shared/portal-link';
import gameManifest from '../game.json';
import { HOLE_COLORS } from '../render/hole-mesh';
import {
  DIFFICULTIES,
  MAX_LEVEL,
  TIER_COUNT,
  type Difficulty,
} from '../sim/progression';
import { button, el, fmtTime } from './dom';
import type { IconName } from './icons';
import { MAP_SCORING_VERSIONS, TOP_N, type ScoreEntry } from './scores';
import type { HoleSettings } from './settings';

/** Game version (game.json, semver 0.x.y), shown in the menu + About. */
const VERSION = gameManifest.version;

/** Map card pictures (640 x 360 in-game shots, see screenshots/); a map without one gets a plain card. */
const MAP_THUMBS: Record<string, string> = {
  city: new URL('../screenshots/menu-city.jpg', import.meta.url).href,
  toy: new URL('../screenshots/menu-toy.jpg', import.meta.url).href,
  animal: new URL('../screenshots/menu-animal.jpg', import.meta.url).href,
  construction: new URL('../screenshots/menu-construction.jpg', import.meta.url)
    .href,
};

export interface MapChoice {
  id: string;
  name: string;
  blurb: string;
  noun: string;
  /** Show the seed stepper. */
  seeded: boolean;
}

export interface MenuApi {
  settings: HoleSettings;
  /** Menu highlight moved (keyboard, controller, mouse hover): play the tick. */
  onTick: () => void;
  /** Playable maps; with more than one, Play asks for the map first. */
  maps: MapChoice[];
  /** The map the game is set to right now. */
  mapId(): string;
  /** Switch the map (the menu background follows). */
  onMap(id: string): void;
  /** Pick another island / store seed of the current map (the menu background follows). */
  onVariant(v: { seed?: number }): void;
  best(map: string, difficulty: Difficulty['id']): number;
  scores(map: string, difficulty: Difficulty['id']): ScoreEntry[];
  onPlay(d: Difficulty): void;
  onColor(id: string): void;
  onSettings(): void;
  onResume(): void;
  onRestart(): void;
  onMainMenu(): void;
  onAgain(): void;
  onClick(): void;
  /** Controller Start while no menu is up (pauses a run). */
  onPadStart(): void;
  /** The colour screen shows the live 3D hole behind a bottom card: the game frames the demo hole close up. */
  onPreview(on: boolean): void;
}

export interface ResultData {
  difficulty: Difficulty;
  /** Name of the map that was played and what its cleared state is called. */
  mapName: string;
  noun: string;
  /** Highest level this map allows (shown as `level/maxLevel`). */
  maxLevel: number;
  score: number;
  level: number;
  eaten: number;
  pct: number;
  cleared: boolean;
  clearBonus: number;
  /** Items eaten per size tier (index 1..25). */
  perTier: number[];
  list: ScoreEntry[];
  rank: number;
  entry: ScoreEntry;
}

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

/** Mark a button: `primary` = focused first by the controller, `back` = the B button, `start` = the Start button. */
function mark<T extends HTMLElement>(
  b: T,
  ...roles: ('primary' | 'back' | 'start')[]
): T {
  for (const r of roles) b.setAttribute(`data-${r}`, '');
  return b;
}

/** All menu screens (welcome, colour, difficulty, scores, options, pause, results). */
export class Menu {
  readonly el = el('div', 'hg-screen');

  constructor(
    root: HTMLElement,
    private api: MenuApi,
  ) {
    root.append(this.el);
    watchMenuTick(this.el, () => this.api.onTick());
    attachKeyNav(
      () => this.el.classList.contains('on'),
      (a) => this.padNav(a),
    );
    new GamepadMenuNav(
      (a) => this.padNav(a),
      () => this.el.querySelector<HTMLElement>('.hg-scroll'),
    );
  }

  /** Controller (shared/pad-nav.ts): d-pad / stick move focus, A clicks, B = `[data-back]`, Start = `[data-start]`. */
  private padNav(a: NavAction): void {
    if (!this.el.classList.contains('on')) {
      if (a === 'start') this.api.onPadStart();
      return;
    }
    if (a === 'back')
      this.el.querySelector<HTMLElement>('[data-back]')?.click();
    else if (a === 'start')
      this.el.querySelector<HTMLElement>('[data-start]')?.click();
    else if (a === 'confirm') activateFocused(this.el);
    else moveFocus(this.el, a);
    if (this.el.classList.contains('on')) ensureFocus(this.el); // the next screen's primary control
  }

  hide(): void {
    this.el.classList.remove('on', 'bottom');
    this.el.replaceChildren();
    this.api.onPreview(false);
  }

  private mount(card: HTMLElement, dim = false, preview = false): void {
    this.el.replaceChildren(card);
    this.el.classList.add('on');
    this.el.classList.toggle('dim', dim);
    this.el.classList.toggle('bottom', preview);
    this.api.onPreview(preview);
    if (document.documentElement.dataset.input === 'pad') ensureFocus(this.el);
  }

  private click(fn: () => void): () => void {
    return () => {
      this.api.onClick();
      fn();
    };
  }

  /** Rebuild the same screen (tab, seed step) and keep the controller focus on the same control. */
  private refresh(fn: () => void): () => void {
    return this.click(() => {
      const i = focusables(this.el).findIndex(
        (n) => n === document.activeElement,
      );
      fn();
      if (i >= 0) focusables(this.el)[i]?.focus({ preventScroll: true });
    });
  }

  private row(...kids: HTMLElement[]): HTMLElement {
    const r = el('div', 'hg-row');
    r.append(...kids);
    return r;
  }

  /** The welcome card's small buttons, on one line. */
  private minorRow(...kids: HTMLElement[]): HTMLElement {
    const r = this.row(...kids);
    r.classList.add('hg-minor');
    return r;
  }

  /** "All games" button when the game runs inside the portal (PWA has no back button). */
  private portal(cls = 'gray small'): HTMLButtonElement[] {
    const url = portalUrl();
    if (!url) return [];
    return [
      button(
        'All games',
        cls,
        this.click(() => (location.href = url)),
        'back',
      ),
    ];
  }

  private back(label = 'Back', iconName: IconName = 'back'): HTMLButtonElement {
    return mark(
      button(
        label,
        'gray small',
        this.click(() => this.welcome()),
        iconName,
      ),
      'back',
    );
  }

  // ------------------------------------------------------------------ welcome
  welcome(): void {
    const card = el('div', 'hg-card');
    const mc = this.api.maps.find((m) => m.id === this.api.mapId());
    const ribbon = mc
      ? el(
          'div',
          'hg-ribbon',
          mc.seeded ? `${mc.name} · #${this.api.settings.seed}` : mc.name,
        )
      : null;
    card.append(
      el('h1', 'hg-title', 'HOLE ISLAND'),
      el(
        'p',
        'hg-sub',
        'Swallow the world. Start tiny, finish with the biggest thing in sight.',
      ),
      mark(
        button(
          'Play',
          '',
          this.click(() =>
            this.api.maps.length > 1 ? this.mapScreen() : this.difficulty(true),
          ),
          'play',
        ),
        'primary',
        'start',
      ),
      this.row(
        button(
          'Hole colour',
          'blue',
          this.click(() => this.colour()),
        ),
        button(
          'Top scores',
          'orange',
          this.click(() => this.scoresScreen()),
        ),
      ),
      this.minorRow(
        button(
          'Options',
          'gray small',
          this.click(() => this.options()),
        ),
        button(
          'How to play',
          'gray small',
          this.click(() => this.howTo()),
        ),
        button(
          'About',
          'gray small',
          this.click(() => this.about()),
        ),
        ...this.portal(),
      ),
    );
    // Map ribbon on top, version just under the menu card.
    const stack = el('div', 'hg-stack');
    if (ribbon) stack.append(ribbon);
    stack.append(card, el('div', 'hg-version', `v${VERSION}`));
    this.mount(stack);
  }

  // ------------------------------------------------------------------ how to play
  howTo(): void {
    const card = el('div', 'hg-card wide');
    const ul = el('ul', 'hg-list hg-scroll');
    for (const t of [
      'Touch and drag anywhere to steer the hole (arrow keys / WASD on a keyboard, left stick or d-\u2060pad on a controller).',
      'Swallow anything smaller than the hole. Bigger things lean over the edge but stay put.',
      `Eat enough to level up: the hole grows, up to level ${MAX_LEVEL}, and can swallow bigger things.`,
      'Eat the whole island before the time runs out for a bonus on the seconds you have left.',
      'Pause with the II button, Esc, P or Start.',
    ])
      ul.append(el('li', '', t));
    card.append(el('h2', 'hg-h2', 'How to play'), ul, this.back());
    this.mount(card);
  }

  // ------------------------------------------------------------------ about
  about(): void {
    const card = el('div', 'hg-card wide');
    const body = el('div', 'hg-about hg-scroll');
    body.innerHTML = aboutHtml({
      version: VERSION,
      description:
        'A simple game in which you play a gravity hole eating the world around you, built with three.js to learn the library. Steer the hole and swallow everything that fits; every item you eat makes it bigger. Four maps: a city island (trash cans to skyscrapers), a giant toy store, an island of animals with a secret lab, and a construction site with an open-pit mine. You play against the clock, and each map keeps a top 10 for each time limit. It is a touch-first game (one finger steers), with keyboard, mouse and gamepad support.',
      assets:
        'Everything was generated by AI agents: the maps (City Island, Toy Emporium, Animal Island, Construction Site), every model and item, the textures and the sounds. No outside models, textures or sounds are used.',
      builtWith: [
        { label: 'three.js', note: 'rendering, MIT' },
        {
          label: 'Fredoka and Nunito',
          note: 'UI fonts, SIL Open Font License 1.1',
        },
      ],
    });
    card.append(el('h2', 'hg-h2', 'About'), body, this.back());
    this.mount(card);
  }

  // ------------------------------------------------------------------ colour
  colour(): void {
    const card = el('div', 'hg-card');
    const cur = () =>
      HOLE_COLORS.find((c) => c.id === this.api.settings.color) ??
      HOLE_COLORS[0];
    const grid = el('div', 'hg-swatches');
    for (const c of HOLE_COLORS) {
      const s = el(
        'button',
        'hg-swatch' + (c.id === cur().id ? ' sel' : ''),
        '',
        { type: 'button', 'aria-label': c.name },
      );
      s.style.background = hex(c.hex);
      if (c.id === cur().id) mark(s, 'primary');
      s.addEventListener('click', () => {
        this.api.onClick();
        this.api.settings.color = c.id;
        this.api.onColor(c.id);
        grid
          .querySelectorAll('.hg-swatch')
          .forEach((n) => n.classList.remove('sel'));
        s.classList.add('sel');
      });
      grid.append(s);
    }
    card.append(
      el('h2', 'hg-h2', 'Hole colour'),
      grid,
      this.back('Done', 'check'),
    );
    this.mount(card, false, true);
  }

  // ------------------------------------------------------------------ map
  mapScreen(): void {
    const card = el('div', 'hg-card picker');
    const list = el('div', 'hg-maps');
    for (const m of this.api.maps) {
      const b = el(
        'button',
        `hg-map hg-map-${m.id}` + (m.id === this.api.mapId() ? ' on' : ''),
        '',
        { type: 'button' },
      );
      if (m.id === this.api.mapId()) mark(b, 'primary');
      const best = Math.max(
        ...DIFFICULTIES.map((d) => this.api.best(m.id, d.id)),
      );
      const pic = MAP_THUMBS[m.id];
      if (pic) {
        const img = el('img', 'hg-map-img', '', {
          src: pic,
          alt: '',
          loading: 'lazy',
          draggable: 'false',
        });
        b.classList.add('pic');
        b.append(img);
      }
      b.title = m.blurb;
      b.append(
        el('b', '', m.name),
        el('em', '', best ? `Best ${best}` : 'No score yet'),
      );
      b.addEventListener(
        'click',
        this.click(() => {
          this.api.onMap(m.id);
          this.difficulty(true);
        }),
      );
      list.append(b);
    }
    card.append(el('h2', 'hg-h2', 'Pick a map'), list, this.back());
    this.mount(card);
  }

  // ------------------------------------------------------------------ difficulty
  /** `fresh` (coming from Play / the map picker) rolls a random island seed. */
  difficulty(fresh = false): void {
    const mc = this.api.maps.find((m) => m.id === this.api.mapId());
    if (fresh && mc?.seeded)
      this.api.onVariant({ seed: 1 + Math.floor(Math.random() * 999) });
    const card = el('div', 'hg-card');
    const row = el('div', 'hg-diffs');
    const mapId = this.api.mapId();
    const noun = this.api.maps.find((m) => m.id === mapId)?.noun ?? 'island';
    for (const d of DIFFICULTIES) {
      const b = el('button', `hg-diff ${d.id}`, '', { type: 'button' });
      if (d.id === this.api.settings.difficulty) mark(b, 'primary', 'start');
      const best = this.api.best(mapId, d.id);
      const pips = el('span', 'hg-pips');
      pips.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < DIFFICULTIES.length; i++)
        pips.append(el('i', i <= DIFFICULTIES.indexOf(d) ? 'on' : ''));
      b.append(
        pips,
        el('b', '', d.label),
        el('span', '', fmtTime(d.seconds)),
        el('span', '', best ? `Best ${best}` : 'No score yet'),
      );
      b.addEventListener(
        'click',
        this.click(() => this.api.onPlay(d)),
      );
      row.append(b);
    }
    card.append(
      el('h2', 'hg-h2', 'Pick your time'),
      el('p', 'hg-sub', `Less time = faster game. Same ${noun}.`),
      ...this.variantPicker(),
      row,
      this.api.maps.length > 1
        ? mark(
            button(
              'Back',
              'gray small',
              this.click(() => this.mapScreen()),
              'back',
            ),
            'back',
          )
        : this.back(),
    );
    this.mount(card);
  }

  /** Seed stepper above the time buttons. */
  private variantPicker(): HTMLElement[] {
    const mc = this.api.maps.find((m) => m.id === this.api.mapId());
    const s = this.api.settings;
    if (mc?.seeded) {
      const again = (seed: number) => {
        this.api.onVariant({ seed: Math.min(999, Math.max(1, seed)) });
        this.difficulty();
      };
      const step = (
        label: string,
        cls: string,
        to: () => number,
        title: string,
        iconName: IconName,
      ) => {
        const b = button(
          label,
          cls,
          this.refresh(() => again(to())),
          iconName,
        );
        b.title = title;
        b.setAttribute('aria-label', title);
        return b;
      };
      const stepper = el('div', 'hg-seed');
      stepper.append(
        step(
          '',
          'gray hg-arrow',
          () => (s.seed <= 1 ? 999 : s.seed - 1),
          'Previous island',
          'back',
        ),
        el(
          'p',
          'hg-variant',
          `${mc.noun[0].toUpperCase()}${mc.noun.slice(1)} #${s.seed}`,
        ),
        step(
          '',
          'gray hg-arrow',
          () => (s.seed >= 999 ? 1 : s.seed + 1),
          'Next island',
          'next',
        ),
        step(
          'Random',
          'gray small hg-random',
          () => 1 + Math.floor(Math.random() * 999),
          'Random island',
          'dice',
        ),
      );
      return [stepper];
    }
    return [];
  }

  // ------------------------------------------------------------------ scores
  scoresScreen(
    selected: Difficulty['id'] = 'medium',
    mapId = this.api.mapId(),
  ): void {
    const card = el('div', 'hg-card wide');
    const mapTabs = el('div', 'hg-tabs');
    if (this.api.maps.length > 1)
      for (const m of this.api.maps) {
        const t = el(
          'button',
          'hg-tab' + (m.id === mapId ? ' on' : ''),
          m.name,
          { type: 'button' },
        );
        t.addEventListener(
          'click',
          this.refresh(() => this.scoresScreen(selected, m.id)),
        );
        mapTabs.append(t);
      }
    const tabs = el('div', 'hg-tabs');
    for (const d of DIFFICULTIES) {
      const t = el(
        'button',
        'hg-tab' + (d.id === selected ? ' on' : ''),
        d.label,
        {
          type: 'button',
        },
      );
      t.addEventListener(
        'click',
        this.refresh(() => this.scoresScreen(d.id, mapId)),
      );
      tabs.append(t);
    }
    const wrap = el('div', 'hg-scroll');
    wrap.append(
      this.scoreTable(
        this.api.scores(mapId, selected),
        -1,
        MAP_SCORING_VERSIONS[mapId],
      ),
    );
    card.append(
      el('h2', 'hg-h2', 'Top 10'),
      ...(mapTabs.childElementCount ? [mapTabs] : []),
      tabs,
      wrap,
      this.back(),
    );
    this.mount(card);
  }

  private scoreTable(
    list: ScoreEntry[],
    highlight: number,
    currentVer: number | undefined,
    extra?: ScoreEntry,
  ): HTMLElement {
    const table = el('table', 'hg-table');
    const head = el('tr');
    for (const h of ['#', 'SCORE', 'LEVEL', 'EATEN', 'DONE'])
      head.append(el('th', '', h));
    if (list.length || extra) table.append(head);
    const isOld = (e: ScoreEntry) =>
      e.ver !== undefined && e.ver !== currentVer;
    const row = (e: ScoreEntry, rank: string, me: boolean) => {
      const tr = el('tr', me ? 'me' : isOld(e) ? 'old' : '');
      tr.append(
        el('td', '', rank),
        el('td', '', String(e.score)),
        el('td', '', String(e.level)),
        el('td', '', String(e.eaten)),
        el('td', '', `${Math.round(e.pct * 100)}%`),
      );
      table.append(tr);
    };
    const current = list.filter((e) => !isOld(e));
    const older = list.filter(isOld);
    current.forEach((e, i) => row(e, String(i + 1), i + 1 === highlight));
    if (!current.length) {
      const tr = el('tr');
      const td = el('td', '', 'No runs yet. Go eat something!', {
        colspan: '5',
      });
      td.style.textAlign = 'center';
      tr.append(td);
      table.append(tr);
    }
    if (extra && current.length) {
      const gap = el('tr', 'gap');
      gap.append(el('td', '', '⋮', { colspan: '5' }));
      table.append(gap);
      row(extra, 'you', true);
    } else if (extra) row(extra, 'you', true);
    if (older.length) {
      const div = el('tr', 'divider');
      div.append(
        el('td', '', 'Older versions · set before a scoring update', {
          colspan: '5',
        }),
      );
      table.append(div);
      // 10 rows in all (a pinned run counts): older versions only fill what is left.
      const room = TOP_N - Math.min(current.length, TOP_N) - (extra ? 1 : 0);
      for (const e of older.slice(0, Math.max(room, 0)))
        row(e, `v${e.ver}`, false);
    }
    return table;
  }

  // ------------------------------------------------------------------ options
  options(fromPause = false): void {
    const s = this.api.settings;
    const card = el('div', 'hg-card');
    const vol = el('label', 'hg-slider', 'Volume');
    const input = el('input', '', '', {
      type: 'range',
      min: '0',
      max: '1',
      step: '0.05',
    });
    input.value = String(s.volume);
    input.addEventListener('input', () => {
      s.volume = Number(input.value);
      this.api.onSettings();
    });
    vol.append(input);
    const q = el('label', 'hg-slider', 'Graphics');
    const sel = el('select', 'hg-select');
    for (const [v, l] of [
      ['auto', 'Auto'],
      ['high', 'High (shadows)'],
      ['low', 'Low (faster)'],
    ])
      sel.append(el('option', '', l, { value: v }));
    sel.value = s.quality;
    sel.addEventListener('change', () => {
      s.quality = sel.value as HoleSettings['quality'];
      this.api.onSettings();
    });
    q.append(sel);
    card.append(
      el('h2', 'hg-h2', 'Options'),
      vol,
      q,
      el('p', 'hg-sub', 'Graphics changes apply on the next run.'),
      fromPause
        ? mark(
            button(
              'Back',
              'gray small',
              this.click(() => this.pause()),
              'back',
            ),
            'back',
          )
        : this.back(),
    );
    this.mount(card, fromPause);
  }

  // ------------------------------------------------------------------ pause
  pause(): void {
    const card = el('div', 'hg-card');
    card.append(
      el('h2', 'hg-h2', 'Paused'),
      mark(
        button(
          'Resume',
          '',
          this.click(() => this.api.onResume()),
          'play',
        ),
        'primary',
        'back',
        'start',
      ),
      this.row(
        button(
          'Restart',
          'orange',
          this.click(() => this.api.onRestart()),
        ),
        button(
          'Options',
          'gray',
          this.click(() => this.options(true)),
        ),
      ),
      this.row(
        button(
          'Main menu',
          'gray small',
          this.click(() => this.api.onMainMenu()),
        ),
        ...this.portal(),
      ),
    );
    this.mount(card, true);
  }

  // ------------------------------------------------------------------ results
  results(r: ResultData): void {
    const card = el('div', 'hg-card wide hg-scroll');
    const newBest = r.rank === 1;
    const noun = r.noun.toUpperCase();
    const pct = Math.round(r.pct * 100);
    // the headline follows the run: cleared, most of the map, or just out of time
    const head = r.cleared
      ? `${noun} CLEARED!`
      : pct >= 50
        ? `${pct}% OF THE ${noun}!`
        : "TIME'S UP!";
    card.append(
      el('h2', 'hg-result-head', head),
      el('div', 'hg-big', String(r.score)),
      el(
        'p',
        'hg-sub',
        newBest
          ? 'New best score!'
          : r.rank
            ? `#${r.rank} on the ${r.difficulty.label} top 10`
            : `Not in the ${r.difficulty.label} top 10 yet`,
      ),
    );
    const stats = el('div', 'hg-stats');
    for (const [v, l] of [
      [`${r.level}/${r.maxLevel}`, 'LEVEL'],
      [String(r.eaten), 'ITEMS EATEN'],
      [`${pct}%`, `OF THE ${noun}`],
    ]) {
      const s = el('div', 'hg-stat');
      s.append(el('b', '', v), el('span', '', l));
      stats.append(s);
    }
    card.append(stats);
    if (r.cleared)
      card.append(el('p', 'hg-sub', `Time bonus +${r.clearBonus}`));
    // actions first, the table and the chart below
    card.append(
      this.row(
        mark(
          button(
            'Play again',
            '',
            this.click(() => this.api.onAgain()),
            'play',
          ),
          'primary',
          'start',
        ),
        button(
          'Main menu',
          'gray',
          this.click(() => this.api.onMainMenu()),
        ),
      ),
      ...this.portal(),
      el('h2', 'hg-h2', `${r.mapName} · ${r.difficulty.label} · Top 10`),
      this.scoreTable(
        r.list,
        r.rank,
        r.entry.ver,
        r.rank === 0 ? r.entry : undefined,
      ),
    );
    // items eaten per size tier: only worth a chart once the run reached a few tiers
    if (r.perTier.filter((n) => n > 0).length >= 3) {
      const max = Math.max(1, ...r.perTier);
      const bars = el('div', 'hg-bars');
      for (let l = 1; l <= TIER_COUNT; l++) {
        const b = el('i');
        b.style.height = `${Math.max(4, ((r.perTier[l] ?? 0) / max) * 100)}%`;
        b.style.opacity = r.perTier[l] ? '1' : '0.25';
        // one hue per tier (blue -> violet -> red) so the 25 bars stay apart; every fifth bar is darker
        b.style.background = `hsl(${205 + ((l - 1) * 150) / (TIER_COUNT - 1)}deg 78% ${l % 5 === 0 ? 42 : 56}%)`;
        b.title = `Size tier ${l}: ${r.perTier[l] ?? 0}`;
        bars.append(b);
      }
      const axis = el('div', 'hg-bars-axis');
      axis.append(
        el('span', '', 'tier 1 · small'),
        el('span', '', 'big · tier 25'),
      );
      card.append(el('p', 'hg-sub', 'Items eaten by size tier'), bars, axis);
    }
    this.mount(card, true);
  }
}
