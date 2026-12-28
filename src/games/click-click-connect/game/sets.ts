import { ANIMALS } from './animals';
import type { Card } from './card';
import { CARS } from './cars';

/** What is on the cards; the player picks one on the start screen. */
export interface CardSet {
  id: 'animals' | 'cars';
  name: string;
  cards: readonly Card[];
  /** Shown on the start screen (card ids). */
  sample: readonly string[];
  /** The start screen's line and the first line of How to play. */
  goal: string;
  rule: string;
}
export type SetId = CardSet['id'];

export const SETS: Record<SetId, CardSet> = {
  animals: {
    id: 'animals',
    name: 'Animals',
    cards: ANIMALS,
    sample: ['tiger', 'panda', 'frog', 'penguin', 'elephant'],
    goal: 'Join two of the same animal. Clear the board.',
    rule: 'Tap two cards with the same animal to remove them.',
  },
  cars: {
    id: 'cars',
    name: 'Cars',
    cards: CARS,
    sample: [
      'porsche_911_930-9',
      'bimmer_m3-team-10',
      'pezetka-3',
      'subie_wrx_sti-8',
      'lancer_evo_6-7',
    ],
    goal: 'Join two of the same car and paint. Clear the board.',
    rule: 'Tap two cards with the same car in the same paint to remove them.',
  },
};
