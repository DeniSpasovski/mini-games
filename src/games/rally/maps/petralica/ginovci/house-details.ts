import type { StreetHouse } from '../valley/house-plans';

/**
 * How the houses of the first 230 m look (layout.ts places them), by eye from street-level photos: roof shape, openings,
 * balconies, finish. Sides are told from the street (`Face`). Sides no photo shows are guessed. Pure: no three.js.
 */
export type HouseDetail = Omit<StreetHouse, 'row' | 'size' | 'shift' | 'pos'>;

const WHITE = '#ece9e1';
const BEIGE = '#ddd4c2';
const BROWN_FRAME = '#6a4a34';

export const DETAILS = {
  /** The big white one left of the first bend: rooms under the roof, a strip of pale brick up its south wall. */
  canopy: {
    walls: WHITE,
    frame: BROWN_FRAME,
    roof: { clay: '#a9684b', pitch: 0.46, worn: 0.5, edge: '#4f3d32' },
    F: ['W-D-W', 'W--W-W'],
    L: ['w--w', 'w--w'],
    R: ['-w-', 'w-w'],
    B: ['w-w-w', 'w-w-w'],
    dormers: [
      ['F', -2.9, 2.7],
      ['F', 2.9, 2.7],
      ['L', 0, 2.5],
    ],
    chimneys: [
      [-4.4, true],
      [0.5, true],
      [4.5, true],
    ],
    panels: [['L', -1, 1, 0.6, 6.3, '#f4dcc0', 'paleBrick']],
    balconies: [
      {
        on: 'F',
        from: -8.3,
        to: -3.2,
        out: 1.5,
        rail: 'wall',
        color: '#f2efe8',
      },
    ],
    heater: -1,
  },
  /** The white outbuilding beside it. */
  outbuilding: {
    walls: WHITE,
    roof: { clay: '#b87352', clip: 0, worn: 0.5 },
    F: ['w-'],
    L: ['w-D-w'],
    R: ['-w-'],
    attic: 1,
  },
  /** Behind the market: a dark clipped gable to the street. */
  market: {
    walls: WHITE,
    boards: '#57433a',
    roof: {
      clay: '#5f4a40',
      clip: 0.35,
      pitch: 0.44,
      worn: 0.3,
      edge: '#46362c',
    },
    F: ['w-w', 'w-B'],
    R: ['w-D-w', 'w-w-w'],
    L: ['w--w', '-w-w'],
    B: ['w-w', 'w-w'],
    attic: 1,
    chimneys: [[2, true]],
    balconies: [{ on: 'F', from: 0.8, to: 4, out: 0.8, rail: 'iron' }],
    hung: [['ac', 'F', -1.2, 4.9]],
  },
  /** Behind the red wall with the flower pots: a deep balcony under the roof on posts, boards behind it. */
  loggia: {
    walls: '#e5dbc8',
    roof: { clay: '#8a5a45', clip: 0, pitch: 0.4, worn: 0.8 },
    F: ['W-D', 'w-B'],
    R: ['w-w-w', 'w--w-w'],
    L: ['-w-', 'w-w'],
    B: ['w-', 'w-w'],
    chimneys: [[-3, true]],
    panels: [['F', -3.1, 3.1, 3.3, 5.7, '#c79a66', 'timberPost']],
    balconies: [
      {
        on: 'F',
        from: -3.1,
        to: 3.1,
        out: 2.5,
        rail: 'timber',
        posts: true,
        roofed: true,
      },
    ],
  },
  /** Small, rendered with mud, patched at its foot. */
  mud: {
    walls: '#bfa577',
    roof: { clay: '#87503e', clip: 0, pitch: 0.45, worn: 1 },
    F: ['-s'],
    R: ['D-w'],
    L: ['-'],
    chimneys: [[1, true]],
  },
  /** Behind the blue fence: blank to the street but for one small window. */
  blue: {
    walls: '#dccdb0',
    frame: '#4a7aa8',
    roof: { clay: '#9c6047', clip: 0, pitch: 0.42, worn: 0.8 },
    boards: '#d38b7c',
    F: ['---s---'],
    R: ['w-D'],
    L: ['-'],
    B: ['w-D-w-w'],
    chimneys: [[1.5, true]],
    panels: [
      ['R', -3.1, 3.1, 0.6, 3.3, WHITE],
      // (sheets of iron leaning on the wall)
      ['F', -7.6, -3.9, 0.1, 1.9, '#9aa0a0', 'sheet'],
    ],
  },
  /** Before the pink one: planks, wide doors, firewood at its side. */
  planks: {
    walls: '#b3a48e',
    skin: 'timber',
    roof: { clay: '#8d5342', worn: 0.8 },
    F: ['G'],
    wings: [
      {
        on: 'R',
        at: 0,
        w: 4.6,
        out: 1.7,
        h: 1.8,
        roof: 'sheet',
        color: '#8b8279',
        wood: true,
      },
    ],
  },
  pink: {
    walls: '#cfb0a4',
    frame: BROWN_FRAME,
    boards: '#ece6da',
    roof: {
      clay: '#5a463c',
      clip: 0.35,
      pitch: 0.44,
      worn: 0.3,
      edge: '#43362d',
    },
    F: ['W-W', 'W-B'],
    R: ['w-D-w', 'w-w-w'],
    L: ['w--w', '-w-w'],
    B: ['w-w', 'w-w'],
    attic: 1,
    chimneys: [[2, true]],
    balconies: [{ on: 'F', from: -4.4, to: 4.4, out: 1.4, rail: 'timber' }],
  },
  /** Long, its blank end to the street. */
  long: {
    walls: '#d6bcaa',
    roof: { clay: '#a5654b', clip: 0, pitch: 0.42, worn: 0.6, edge: '#7c2f2a' },
    F: ['-'],
    R: ['--w---D---'],
    L: ['-w--w-'],
    B: ['w-'],
    chimneys: [[-3, true]],
    panels: [['R', -11.1, 11.1, 0.6, 3.2, WHITE]],
  },
  /** Low, under a steep old roof. */
  steep: {
    walls: '#dfd8c8',
    roof: { clay: '#80594a', clip: 0, pitch: 0.66, worn: 1 },
    F: ['w-w'],
    R: ['w-D-w'],
    L: ['-w-'],
    B: ['-w'],
    attic: 1,
    chimneys: [[2, true]],
  },
  /** By the walnut. */
  walnut: {
    walls: '#e8d6cb',
    roof: { clay: '#b9724f', worn: 0.5 },
    F: ['W-w', 'B-w'],
    L: ['w-D', 'w-B'],
    R: ['w-', '-w'],
    B: ['w-w', 'w-w'],
    chimneys: [[0.5, true]],
    balconies: [
      { on: 'F', from: -3.9, to: -1, out: 1, rail: 'iron' },
      { on: 'L', from: 0.8, to: 4, out: 1, rail: 'iron' },
    ],
  },
  /** Behind the concrete yard: the upper floor's grey parapet runs round the corner. */
  yard: {
    walls: BEIGE,
    roof: { clay: '#7d4438', pitch: 0.3, worn: 0.5 },
    F: ['W-D', 'W-W'],
    L: ['w-w-D-w-W-w', 'w-w-w-B-w-w'],
    R: ['w-w-w-w', 'w--w-w-w'],
    B: ['w-w', 'w-w'],
    chimneys: [
      [-6, true],
      [3.5, true],
    ],
    balconies: [
      {
        on: 'F',
        from: -5.3,
        to: 5.3,
        out: 1.5,
        rail: 'wall',
        color: '#a9a8a2',
      },
      {
        on: 'L',
        from: -2,
        to: 12.7,
        out: 1.5,
        rail: 'wall',
        color: '#a9a8a2',
        posts: true,
      },
    ],
    stairs: ['L', -1],
  },
  /** One tall floor on a raised base, a steep gable. */
  gable: {
    walls: WHITE,
    roof: { clay: '#a5674c', clip: 0, pitch: 0.74, worn: 0.6, edge: '#3f342c' },
    F: ['w-w'],
    L: ['w-D-w'],
    R: ['-w-'],
    B: ['w-'],
    attic: 2,
    chimneys: [[-2, true]],
  },
  /** Hollow brick under a sheet. */
  hut: {
    walls: '#f2dfd2',
    skin: 'brick',
    roof: { clay: '#8f9291', clip: 0, pitch: 0.07, sheet: true },
    F: ['-s'],
    L: ['D'],
  },
  /** Never rendered: grey, a deep open storey to the street on square pillars. */
  grey: {
    walls: '#aaa79f',
    roof: { clay: '#b9704c', worn: 0.3 },
    F: ['W-D', 'w-B'],
    L: ['w-w', 'w-w-w'],
    R: ['-w', 'w-w'],
    B: ['w-w', 'w-w'],
    chimneys: [[1, true]],
    balconies: [
      {
        on: 'F',
        from: -5.4,
        to: 5.4,
        out: 2.1,
        rail: 'wall',
        posts: true,
        roofed: true,
      },
    ],
  },
  /** Brick to the south, pale to the street. */
  brick: {
    walls: '#ddd5c4',
    roof: { clay: '#7f5f51', worn: 0.9 },
    F: ['W-w', 'w-B'],
    L: ['w-D-w', 'w-w-w'],
    R: ['w-', '-w'],
    B: ['w-w', 'w-w'],
    chimneys: [
      [-1.4, true],
      [1.5, true],
    ],
    panels: [['L', -5.55, 5.55, 0.6, 6.25, '#f0d8c8', 'brick']],
    balconies: [{ on: 'F', from: -0.4, to: 4.6, out: 1.3, rail: 'iron' }],
    pergola: ['F', -5, 2, 3.6],
  },
  /** White and ochre behind its vines. */
  ochre: {
    walls: WHITE,
    roof: { clay: '#b9724f', worn: 0.5 },
    F: ['W-D-w', 'w-B-W'],
    L: ['w-w-w', 'w--w-w'],
    R: ['w-', 'w-w'],
    B: ['w-w', 'w-w'],
    chimneys: [[1, true]],
    panels: [['F', -5.6, 5.6, 0.6, 3.1, '#d2b077']],
    balconies: [
      { on: 'F', from: -5.4, to: 5.4, out: 1.5, rail: 'iron', posts: true },
    ],
    pergola: ['L', -5.5, 5.5, 3],
  },
} satisfies Record<string, HouseDetail>;
