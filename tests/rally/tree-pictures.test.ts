import { describe, expect, it } from '@rstest/core';
import { sharedPictures } from '../../src/games/rally/trees/pictures';

const tree = (species: string, height: number) => ({
  species,
  height,
  radius: 2,
  foliageColor: [0.2, 0.3, 0.1] as [number, number, number],
});
const forest = [
  tree('oak', 10),
  tree('oak', 14),
  tree('oak', 10.2),
  tree('pine', 10.1),
  tree('pine', 20),
];

describe('far pictures of the trees', () => {
  it('every variant has its own while there is room', () => {
    expect(sharedPictures(forest, 5)).toEqual([0, 1, 2, 3, 4]);
  });

  it('the most alike of one species share first', () => {
    expect(sharedPictures(forest, 4)).toEqual([0, 1, 0, 3, 4]);
  });

  it('keeps to the room, and only ever uses a picture that is there', () => {
    const many = Array.from({ length: 91 }, (_, i) =>
      tree(`s${i % 15}`, 8 + ((i * 37) % 23)),
    );
    const of = sharedPictures(many, 85);
    expect(new Set(of).size).toBe(85);
    of.forEach((p, i) => {
      expect(of[p]).toBe(p);
      expect(many[p].species).toBe(many[i].species);
    });
  });
});
