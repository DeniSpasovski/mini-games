import { el } from '../../hole/game/dom';
import { EMPTY, type Board, type Cell } from '../sim/board';
import type { Card } from './card';
import { centreOf, fitBoard, type Fit } from './layout';

const SVG = 'http://www.w3.org/2000/svg';
/** How long the line and the leaving cards stay, ms. */
export const LINE_MS = 380;
/** Half of the mix animation, ms: cards close, change, open. */
export const MIX_MS = 220;

/** The cards and the joining lines. Plain DOM: one button per cell, an SVG over them for the line. */
export class BoardView {
  readonly el = el('div', 'ccc-board');
  private readonly grid = el('div', 'ccc-grid');
  private readonly lines = document.createElementNS(SVG, 'svg');
  private cards: HTMLButtonElement[] = [];
  private board: Board | null = null;
  private faces: readonly Card[] = [];
  private pictures: readonly string[] = [];
  fit: Fit = fitBoard(1, 1, 100, 100);

  constructor(private readonly onTap: (card: number) => void) {
    this.lines.setAttribute('class', 'ccc-lines');
    this.el.append(this.grid);
    new ResizeObserver(() => this.layout()).observe(this.el);
  }

  /** Shows a new board; cell value k is card `faces[k]` with picture `pictures[k]`. */
  load(
    board: Board,
    faces: readonly Card[],
    pictures: readonly string[],
  ): void {
    this.board = board;
    this.faces = faces;
    this.pictures = pictures;
    this.cards = Array.from(board.cells, (_, i) => {
      const card = el('button', 'ccc-card', '', { type: 'button' });
      const img = el('img', '', '', { draggable: 'false', alt: '' });
      card.append(img);
      card.addEventListener('click', () => this.onTap(i));
      // (a shake left on would hide a later hint's ring)
      card.addEventListener('animationend', (e) => {
        if (e.animationName === 'ccc-shake') card.classList.remove('shake');
      });
      return card;
    });
    this.grid.replaceChildren(...this.cards, this.lines);
    this.render();
    this.layout();
  }

  /** Every cell as the board has it now. */
  render(): void {
    this.cards.forEach((card, i) => this.paint(card, i));
  }

  private paint(card: HTMLButtonElement, i: number): void {
    const k = this.board!.cells[i];
    card.className = 'ccc-card';
    card.disabled = k === EMPTY;
    if (k === EMPTY) return void card.classList.add('empty');
    const face = this.faces[k];
    card.style.backgroundColor = face.bg;
    card.setAttribute('aria-label', face.name);
    (card.firstChild as HTMLImageElement).src = this.pictures[k];
  }

  layout(): void {
    const { board } = this;
    if (!board || !this.el.clientWidth) return;
    const fit = (this.fit = fitBoard(
      board.rows,
      board.cols,
      this.el.clientWidth,
      this.el.clientHeight,
    ));
    this.grid.style.width = `${fit.width}px`;
    this.grid.style.height = `${fit.height}px`;
    this.grid.style.setProperty('--cell', `${Math.min(fit.cw, fit.ch)}px`);
    const gap = Math.max(1, Math.round(Math.min(fit.cw, fit.ch) * 0.04));
    this.cards.forEach((card, i) => {
      const { x, y } = centreOf(fit, board.cell(i));
      const s = card.style;
      s.left = `${x - fit.cw / 2 + gap}px`;
      s.top = `${y - fit.ch / 2 + gap}px`;
      s.width = `${fit.cw - 2 * gap}px`;
      s.height = `${fit.ch - 2 * gap}px`;
    });
    this.lines.setAttribute('viewBox', `0 0 ${fit.width} ${fit.height}`);
  }

  mark(selected: number | null, hinted: readonly number[]): void {
    this.cards.forEach((card, i) => {
      card.classList.toggle('sel', i === selected);
      card.classList.toggle('hint', hinted.includes(i));
    });
  }

  /** The line between a pair, with the points on it, while the two cards leave. */
  join(a: number, b: number, path: readonly Cell[], points: number): void {
    const pts = path.map((p) => centreOf(this.fit, p));
    const g = document.createElementNS(SVG, 'g');
    for (const cls of ['ccc-line-edge', 'ccc-line']) {
      const line = document.createElementNS(SVG, 'polyline');
      line.setAttribute('class', cls);
      line.setAttribute('points', pts.map((p) => `${p.x},${p.y}`).join(' '));
      g.append(line);
    }
    // the points float over the middle of the longest run of the line
    let at = pts[0];
    let longest = 0;
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [pts[i - 1], pts[i]];
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d > longest) {
        longest = d;
        at = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      }
    }
    const text = document.createElementNS(SVG, 'text');
    text.setAttribute('x', `${at.x}`);
    text.setAttribute('y', `${at.y}`);
    text.textContent = `+${points}`;
    g.append(text);
    this.lines.append(g);
    setTimeout(() => g.remove(), LINE_MS + 200);
    for (const i of [a, b]) {
      const card = this.cards[i];
      card.classList.remove('sel', 'hint');
      card.classList.add('gone');
      card.disabled = true;
    }
  }

  shake(cards: readonly number[]): void {
    for (const i of cards) {
      const card = this.cards[i];
      card.classList.remove('shake');
      void card.offsetWidth; // restart the animation
      card.classList.add('shake');
    }
  }

  /** The cards close, take their new places and open again. */
  mix(done: () => void): void {
    this.grid.classList.add('mixing');
    setTimeout(() => {
      this.render();
      this.grid.classList.remove('mixing');
      setTimeout(done, MIX_MS);
    }, MIX_MS);
  }

  focus(i: number): void {
    this.cards[i]?.focus({ preventScroll: true });
  }

  /** The cell of the focused card, or -1. */
  focused(): number {
    return this.cards.indexOf(document.activeElement as HTMLButtonElement);
  }
}
