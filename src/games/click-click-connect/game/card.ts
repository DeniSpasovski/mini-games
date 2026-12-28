/** One picture of a card set. */
export interface Card {
  /** Its picture: `assets/<set>/<id>.webp`. */
  id: string;
  name: string;
  /** Card colour, one of those below. */
  bg: string;
}

/** The card colours (ui-tokens.css). */
export const CREAM = 'var(--ccc-cream)';
export const SKY = 'var(--ccc-sky)';
export const MINT = 'var(--ccc-mint)';
export const PEACH = 'var(--ccc-peach)';
export const PINK = 'var(--ccc-pink)';
export const LILAC = 'var(--ccc-lilac)';
export const BUTTER = 'var(--ccc-butter)';
export const STONE = 'var(--ccc-stone)';
