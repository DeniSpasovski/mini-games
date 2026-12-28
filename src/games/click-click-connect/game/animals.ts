import {
  BUTTER,
  type Card,
  CREAM,
  LILAC,
  MINT,
  PEACH,
  PINK,
  SKY,
  STONE,
} from './card';

/**
 * The animals on the cards: the ones of Hole Island's Animal Island (`id` = its item id in that catalog), modelled again for
 * a close look and rendered to pictures (scripts/click-click-connect/animals.py). Picked to be told apart on a card of about
 * 40 px: each has its own shape or colour, and similar shapes get different card colours. DOM-free.
 */
const animal = (id: string, name: string, bg: string): Card => ({
  id,
  name,
  bg,
});

export const ANIMALS: readonly Card[] = [
  animal('ladybug', 'Ladybug', MINT),
  animal('caterpillar', 'Caterpillar', PINK),
  animal('snail', 'Snail', SKY),
  animal('butterfly', 'Butterfly', LILAC),
  animal('bee', 'Bee', SKY),
  animal('mouse', 'Mouse', BUTTER),
  animal('frog', 'Frog', CREAM),
  animal('chick', 'Chick', SKY),
  animal('rooster', 'Rooster', CREAM),
  animal('duck', 'Duck', PINK),
  animal('squirrel', 'Squirrel', MINT),
  animal('hedgehog', 'Hedgehog', PEACH),
  animal('rabbit', 'Rabbit', LILAC),
  animal('monkey', 'Monkey', BUTTER),
  animal('parrot', 'Parrot', CREAM),
  animal('crab', 'Crab', SKY),
  animal('penguin', 'Penguin', PEACH),
  animal('seal', 'Seal', BUTTER),
  animal('fox', 'Fox', SKY),
  animal('seagull', 'Seagull', MINT),
  animal('owl', 'Owl', LILAC),
  animal('tortoise', 'Tortoise', PEACH),
  animal('sheep', 'Sheep', MINT),
  animal('panda', 'Panda', BUTTER),
  animal('tiger', 'Tiger', STONE),
  animal('lion', 'Lion', LILAC),
  animal('zebra', 'Zebra', PEACH),
  animal('giraffe', 'Giraffe', SKY),
  animal('elephant', 'Elephant', CREAM),
  animal('crocodile', 'Crocodile', PINK),
  animal('cow', 'Cow', SKY),
  animal('bear', 'Bear', CREAM),
  animal('gorilla', 'Gorilla', BUTTER),
  animal('kangaroo', 'Kangaroo', STONE),
  animal('camel', 'Camel', MINT),
  animal('hippo', 'Hippo', BUTTER),
];
