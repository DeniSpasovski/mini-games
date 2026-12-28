import { SETS, type SetId } from './sets';

const files = import.meta.webpackContext('../assets', {
  regExp: /\/(animals|cars)\/[^/]+\.webp$/,
});

const addresses = (set: SetId): string[] =>
  SETS[set].cards.map((c) => files(`./${set}/${c.id}.webp`) as string);

/** A set's card pictures (URLs), in the order of its cards. */
export const PICTURES: Record<SetId, readonly string[]> = {
  animals: addresses('animals'),
  cars: addresses('cars'),
};

const keep = new Map<SetId, HTMLImageElement[]>();

/** Fetches and decodes a set ahead, so a board never fills in card by card. */
export function preloadPictures(set: SetId): void {
  if (keep.has(set)) return;
  keep.set(
    set,
    PICTURES[set].map((src) => {
      const img = new Image();
      img.src = src;
      img.decode().catch(() => {}); // a failed one is fetched again by its card
      return img;
    }),
  );
}
