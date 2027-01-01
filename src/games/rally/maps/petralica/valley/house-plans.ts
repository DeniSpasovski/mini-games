import { hash3 } from '../../../../../shared/rng';
import type { BuildingDef } from '../../shared/types';
import { REPLACED, streetAt } from '../ginovci/layout';
import type { Roof } from '../house-kit';
import { VILLAGE_ID, villageHouses, villageRoof, villageRow } from '../village';
import { beside, DRIVE_HOUSES } from './layout';

/**
 * The houses along the street from the crossroads to the motorway as they are built close up (houses.ts): each on its
 * roof in the aerial photos, its storeys, walls, openings, balconies and yard sheds by eye from street photos (none
 * shipped). GUESSED: sides turned away from the street, and all of rows 118, 122, 124, 125, 127, 134, 182, 183, 236, 245
 * and 282, which stand behind trees. Pure: no three.js.
 */

/** A side of a house, as someone on the stage road sees it: front, back, left end, right end. */
export type Face = 'F' | 'B' | 'L' | 'R';

/** A balcony: along its side from, to (m from the middle, + = right as seen from outside), how far out. */
export interface Balcony {
  on: Face;
  from: number;
  to: number;
  out: number;
  /** Iron bars, a rendered parapet, timber boards, cast balusters, a wooden lattice. */
  rail: 'iron' | 'wall' | 'timber' | 'cast' | 'lattice';
  /** The parapet's colour when not the walls'. */
  color?: string;
  /** Under a strip of roof of its own, on posts from floor to eaves. */
  roofed?: boolean;
  /** Flower boxes along the railing: the flowers' colour. */
  flowers?: string;
  /** Columns under it, and what it is: the roof of the ground floor's terrace. */
  posts?: boolean;
  /** Rugs hung over the railing to air: colours. */
  rugs?: string[];
}

/** A lower part built on to a side: middle along it and width (m), how far out, the height of its outer wall. */
export interface Wing {
  on: Face;
  at: number;
  w: number;
  out: number;
  h: number;
  /** A lean-to of clay or of sheet, a small gable to the front, one whose ridge runs along the wall, or a terrace. */
  roof: 'lean' | 'sheet' | 'gable' | 'along' | 'terrace';
  color: string;
  /** Absent = open, on posts. */
  walls?: string;
  /** Openings of its outer wall (`StreetHouse.F`), floors split by `/`. */
  row?: string;
  /** Openings of its ends (left, right as seen from outside). */
  ends?: [string?, string?];
  /** Bare brick between concrete. */
  bare?: boolean;
  /** Railing of its terrace. */
  rail?: Balcony['rail'];
  /** Firewood stacked under it. */
  wood?: boolean;
}

/** A dormer in the slope over a side: metres along it, how wide. */
export type Dormer = [Face, number, number];

/**
 * Openings of a side, floor by floor from the ground, left to right as seen from outside, evenly spaced: `w` window, `W`
 * double window, `s` small high one, `D` front door, `B` balcony door with its window, `G` garage
 * door, `o` `O` holes of a house without windows yet, `x` bricked up, `h` a closed wooden hatch, `v` a vent of the loft,
 * `-` nothing.
 */
type Rows = string[];

export interface StreetHouse {
  /** Its row in village.json; a shed (`SHEDS`) has a number past them. */
  row: number;
  /** Where it stands when it is not a row's: x, z, angle. */
  pos?: [number, number, number];
  /** Seen only past other houses: its windows are drawn flat. */
  far?: boolean;
  /** Length and depth when not the row's (m, between the walls). */
  size?: [number, number];
  /** Moved along its length and across it (m). */
  shift?: [number, number];
  /** Wall height (m). */
  h?: number;
  walls: string;
  /** Bare hollow blocks between a concrete frame: all of it, or the upper floor only. */
  bare?: 'all' | 'upper';
  /** Of what colour (default old and dull). */
  brick?: 'red' | 'orange';
  /** Of boards or sheet metal instead of render. */
  skin?: 'timber' | 'sheet' | 'wall' | 'brick';
  /** Height from floor to floor when not the walls' share (m): a loft under the eaves is a low second row. */
  storey?: number;
  /** What its gables are made of: boards of this colour. */
  boards?: string;
  /** The colour of the concrete between bare bricks. */
  concrete?: string;
  /** Parts of a side in another colour: from, to, lower and upper edge (m). */
  panels?: [
    Face,
    number,
    number,
    number,
    number,
    string,
    ('paleBrick' | 'brick' | 'timberPost' | 'sheet')?,
  ][];
  /** The door's colour. */
  door?: string;
  dormers?: Dormer[];
  /** The roof runs on over the yard at this gable end, on posts: how far out. */
  porch?: [Face, number];
  /** Vines over a frame of posts: side, from, to, how far out. */
  pergola?: [Face, number, number, number];
  /** Window frames (default white), and their roller shutters. */
  frame?: string;
  roof: Roof;
  F?: Rows;
  B?: Rows;
  L?: Rows;
  R?: Rows;
  balconies?: Balcony[];
  wings?: Wing[];
  /** Outside stairs to the upper floor: on this side, from its left (-1) or right (+1) end. */
  stairs?: [Face, 1 | -1];
  /** Small windows under the gables. */
  attic?: number;
  /** Chimneys: metres along the ridge from its middle, + bare brick. */
  chimneys?: [number, boolean?][];
  /** What hangs on it: side, metres along, height: an air conditioner's box or a dish. */
  hung?: ['ac' | 'dish', Face, number, number][];
  /** A solar water heater on this slope (+1 = local +z). */
  heater?: 1 | -1;
}

// Render.
const WHITE = '#e9e6de';
const WARM = '#e6dfcf';
const CREAM = '#dbcfb6';
const PEACH = '#d6b49d';
const OCHRE = '#cdbb95';
const GREY = '#c4bfb4';
// Clay: new and orange, salmon, brown, old, maroon sheet.
const ORANGE = '#bb7350';
const SALMON = '#b57a5e';
const BROWN = '#8d6350';
const OLD = '#7a6156';
const DARK = '#5d5350';
const PALE = '#a98b75';
const MAROON = '#6c4040';
const BROWN_FRAME = '#6a4a34';

export const STREET_HOUSES: StreetHouse[] = [
  // ----- Right, from the crossroads -----
  // The shed at the lane: blocks, boards in its gable, open to the south.
  {
    row: 283,
    h: 2.9,
    walls: GREY,
    skin: 'wall',
    boards: '#5d4636',
    roof: { clay: ORANGE, clip: 0, worn: 0.5 },
    F: ['-'],
    wings: [
      {
        on: 'R',
        at: 0,
        w: 4.6,
        out: 2.4,
        h: 2.2,
        roof: 'lean',
        color: ORANGE,
        wood: true,
      },
    ],
  },
  // One long house along the road, nearly blank to it, under ribbed sheet.
  {
    row: 285,
    walls: WHITE,
    boards: '#5b4536',
    roof: { clay: '#5f4d44', clip: 0, pitch: 0.3, sheet: true },
    F: ['--s----w-', '----s----'],
    R: ['w-Dw', 'w-B-'],
    L: ['w-', '-w'],
    B: ['w-w-w-w', 'w-B-w-w'],
    chimneys: [[6, false]],
    balconies: [
      {
        on: 'R',
        from: -3.4,
        to: 3.8,
        out: 1.5,
        rail: 'wall',
        color: CREAM,
        flowers: '#b3322c',
      },
    ],
    hung: [['ac', 'F', 3.2, 4.9]],
  },
  // Close to the road, its gable to the south; an open garage with a terrace on top at its corner.
  {
    row: 284,
    walls: WHITE,
    roof: { clay: SALMON, clip: 0.35, cross: true, worn: 0.6, edge: '#4f3d32' },
    F: ['w--w', '-w-'],
    R: ['w-W', 'w-w-w'],
    L: ['-s', 's-w'],
    B: ['w-w', 'B-w'],
    attic: 1,
    chimneys: [[-2, true]],
    panels: [
      ['F', -5.1, 5.1, 0.6, 6, '#d8c3b8'],
      ['F', -1.6, 1.4, 0.6, 3.1, '#5f4636'],
    ],
    wings: [
      {
        on: 'R',
        at: 2.4,
        w: 5.6,
        out: 5.4,
        h: 2.75,
        roof: 'terrace',
        color: GREY,
        rail: 'lattice',
      },
    ],
    hung: [['ac', 'F', 2.6, 3.3]],
    heater: 1,
  },
  {
    row: 287,
    h: 4.2,
    storey: 2.9,
    walls: CREAM,
    roof: { clay: '#8f5f49', worn: 0.8 },
    F: ['--w-', '---v'],
    R: ['D-w'],
    L: ['-s'],
    chimneys: [[2.6, false]],
  },
  {
    row: 288,
    walls: '#e6dcd2',
    roof: { clay: '#a7674b', clip: 0, worn: 0.5 },
    F: ['w-w-w', 'w--w'],
    R: ['w-D-w', 'w-B-w'],
    L: ['-w', 'w-'],
    B: ['w-W-w', 'w--w'],
    attic: 1,
    chimneys: [[-3, true]],
    balconies: [{ on: 'R', from: -3, to: 3.6, out: 1.4, rail: 'iron' }],
    heater: 1,
  },
  // Two parts: the higher one's roof slopes to the road, the lower one turns its gable to it.
  {
    row: 241,
    size: [12.8, 6.3],
    shift: [0, 2.9],
    h: 5.5,
    walls: '#c8b5a7',
    frame: BROWN_FRAME,
    roof: { clay: BROWN, clip: 0, cross: true, pitch: 0.34, worn: 0.6 },
    F: ['--', '-s'],
    R: ['w-D-w', 'w--w'],
    B: ['w-', '-w'],
    chimneys: [[-2.4, true]],
    wings: [
      {
        on: 'L',
        at: 0,
        w: 12,
        out: 5.6,
        h: 4.9,
        roof: 'along',
        color: BROWN,
        walls: '#c8b5a7',
        row: 'w--w/w--w',
        ends: ['w/w', 'w/w'],
      },
    ],
  },
  {
    row: 242,
    h: 4.2,
    storey: 2.9,
    walls: WHITE,
    roof: { clay: '#a8694c', clip: 0, cross: true, pitch: 0.46, worn: 0.5 },
    F: ['-W-', '---v'],
    R: ['w-w'],
    L: ['-w'],
    B: ['w-D'],
    attic: 1,
    chimneys: [[-1.5, true]],
    wings: [
      {
        on: 'B',
        at: -1.6,
        w: 4.6,
        out: 5,
        h: 2.3,
        roof: 'gable',
        color: ORANGE,
        walls: WARM,
        row: 'w',
      },
    ],
    heater: 1,
  },
  {
    row: 243,
    size: [11.4, 5.8],
    shift: [0, 3],
    h: 4.7,
    storey: 2.9,
    walls: WHITE,
    frame: BROWN_FRAME,
    roof: { clay: '#6f5245', clip: 0, cross: true, pitch: 0.4, worn: 0.6 },
    F: ['--w', 'v--'],
    R: ['w-D-w'],
    B: ['w-w'],
    attic: 1,
    chimneys: [[-2.2, true]],
    wings: [
      {
        on: 'L',
        at: 0,
        w: 11.4,
        out: 5.8,
        h: 5.8,
        roof: 'along',
        color: BROWN,
        walls: WHITE,
        row: '-w-/w-w',
        ends: ['w/w', 'w/w'],
      },
    ],
    pergola: ['R', -4.5, 4.5, 2.8],
  },
  {
    row: 245,
    walls: CREAM,
    roof: { clay: '#b97b61', worn: 0.6 },
    F: ['W--w', 'w-W-'],
    R: ['W-Dw', 'B--w'],
    L: ['w-s', '-w'],
    B: ['W-w', 'w-w'],
    chimneys: [[1.4, true]],
    balconies: [{ on: 'R', from: -6, to: 1.6, out: 1.4, rail: 'iron' }],
  },
  // Rooms under the roof, a wide dormer to the road.
  {
    row: 246,
    h: 3.7,
    storey: 3,
    walls: '#e9e0cc',
    roof: { clay: '#c26f4b', clip: 0, cross: true, pitch: 0.5, worn: 0.1 },
    F: ['s-W-s'],
    R: ['w-D-w', '-B-'],
    L: ['w-w', '-w-'],
    B: ['w-w-w'],
    dormers: [
      ['F', -1.9, 2.9],
      ['F', 2.9, 1.3],
    ],
    chimneys: [[-3, true]],
    balconies: [{ on: 'R', from: -1.8, to: 1.8, out: 1.2, rail: 'iron' }],
    hung: [['ac', 'R', 3.6, 2.9]],
    heater: 1,
  },
  // Never finished: brick between concrete, no windows in it.
  {
    row: 149,
    h: 6.3,
    walls: GREY,
    bare: 'all',
    brick: 'red',
    roof: { clay: BROWN, clip: 0, pitch: 0.38, worn: 0.5 },
    F: ['O-o', 'o-o'],
    R: ['o-o-O', 'o-o-o'],
    L: ['o--o', 'o-o-o'],
    B: ['o-', 'o-o'],
    attic: 1,
  },
  // Past the lane: the low one with two windows bricked up, the tall one behind it, a shed.
  {
    row: 130,
    walls: '#dacdb3',
    door: '#e6e4dc',
    roof: { clay: '#aa6c4e', clip: 0, worn: 0.7, edge: '#43362d' },
    R: ['x-w'],
    B: ['x-D-w'],
    F: ['-w-'],
    L: ['w-'],
    attic: 1,
    chimneys: [[2.5, true]],
  },
  {
    row: 132,
    walls: '#dccbb9',
    roof: { clay: '#85705f', clip: 0, worn: 0.7 },
    R: ['w-w', 'w-B'],
    F: ['w--w', 'w-w-w'],
    B: ['-', 'w-w'],
    L: ['w-', '-w'],
    attic: 1,
    chimneys: [[1.5, true]],
    balconies: [{ on: 'R', from: -0.4, to: 3, out: 1.2, rail: 'iron' }],
  },
  {
    row: 131,
    h: 2.5,
    walls: '#f2e4da',
    skin: 'brick',
    roof: { clay: OLD, clip: 0, pitch: 0.3, worn: 0.8 },
    R: ['D-'],
    F: ['-s-'],
    wings: [
      {
        on: 'L',
        at: 0,
        w: 4.4,
        out: 2,
        h: 1.9,
        roof: 'lean',
        color: OLD,
        walls: GREY,
      },
    ],
  },
  {
    row: 134,
    walls: WHITE,
    roof: { clay: '#7c5f50', clip: 0, pitch: 0.3, worn: 0.6, edge: '#43362d' },
    R: ['-w', '-s-'],
    F: ['w-', 'w-w-'],
    B: ['w-D-w', 'w-w-w'],
    chimneys: [[2.6, true]],
  },
  {
    row: 124,
    walls: WARM,
    roof: { clay: SALMON, worn: 0.7 },
    F: ['wD'],
    R: ['W'],
    L: ['w-'],
    chimneys: [[0.2, true]],
  },
  {
    row: 127,
    walls: GREY,
    roof: { clay: SALMON, clip: 0.45, worn: 0.5 },
    F: ['W-w', 'wB'],
    R: ['w-D-w', 'w-w-w'],
    L: ['w-w-', 'w-B-w'],
    attic: 1,
    chimneys: [[-2, true]],
    balconies: [{ on: 'F', from: -0.5, to: 4.4, out: 1.3, rail: 'iron' }],
    wings: [
      {
        on: 'B',
        at: 0,
        w: 8.5,
        out: 5,
        h: 3,
        roof: 'gable',
        color: PALE,
        walls: GREY,
        row: 'w-w',
      },
    ],
  },

  // ----- Left -----
  {
    row: 281,
    walls: WHITE,
    roof: { clay: '#a9694a', worn: 0.6 },
    F: ['s-W'],
    L: ['w-D-w'],
    R: ['-s'],
    chimneys: [[0.3, true]],
    pergola: ['L', -4.6, 4.2, 3],
  },
  // A low hut in the bushes.
  {
    row: 282,
    h: 2.8,
    walls: '#bbab9b',
    roof: { clay: '#7d5646', worn: 0.9 },
    F: ['sD-'],
    L: ['-w'],
  },
  {
    // The big one behind the orchard: gables, rooms under the roof, terraces to the road and to the south.
    row: 236,
    walls: WHITE,
    roof: { clay: '#a96c50', clip: 0.35, pitch: 0.5 },
    F: ['W-D-W', 'w-BB-w'],
    L: ['W-W', 'wBw'],
    R: ['s-w', 'w-w'],
    B: ['w-w-w', 'w-w-w'],
    attic: 2,
    chimneys: [
      [-3, true],
      [3.4, true],
    ],
    balconies: [
      { on: 'F', from: -7, to: 7, out: 1.8, rail: 'cast', posts: true },
      { on: 'L', from: -5.5, to: 5.5, out: 2.2, rail: 'cast', posts: true },
    ],
    hung: [['dish', 'L', 5, 5.1]],
  },
  // Brick; the roof runs on over its upper balcony to the road.
  {
    row: 239,
    size: [13.4, 10],
    shift: [-1.1, 0],
    walls: GREY,
    bare: 'all',
    brick: 'red',
    roof: { clay: '#9c6249', clip: 0, pitch: 0.38, worn: 0.5 },
    F: ['W-D', 'w-B'],
    L: ['w-w-w', 'w-w-w'],
    R: ['-w-', 'w--w'],
    B: ['w-w', 'w-w'],
    attic: 1,
    chimneys: [[-2.5, true]],
    porch: ['F', 2.3],
    balconies: [{ on: 'F', from: -4.9, to: 4.9, out: 2, rail: 'iron' }],
  },
  {
    row: 240,
    size: [9.4, 8.4],
    shift: [-1.3, 0],
    h: 3.2,
    walls: '#f2e0d2',
    skin: 'brick',
    roof: { clay: '#b56d48', clip: 0, pitch: 0.6, worn: 0.3 },
    F: ['w-D'],
    L: ['--w'],
    R: ['-'],
    B: ['-w'],
    attic: 1,
    chimneys: [[-2.5, true]],
    porch: ['F', 2],
  },
  // North of the side street: two gables, one a step before the other.
  {
    row: 608,
    size: [7.6, 8.6],
    shift: [-1.7, 1],
    walls: WHITE,
    roof: { clay: '#a5664a', clip: 0, cross: true, worn: 0.5 },
    F: ['--'],
    L: ['W-D'],
    R: ['-w'],
    B: ['w-'],
    attic: 1,
    chimneys: [[-2, true]],
    wings: [
      {
        on: 'F',
        at: 1.2,
        w: 6,
        out: 3.6,
        h: 2.9,
        roof: 'along',
        color: '#a5664a',
        walls: WHITE,
        row: '-w-',
        ends: ['W', '-'],
      },
    ],
  },
  {
    row: 182,
    walls: WARM,
    frame: BROWN_FRAME,
    roof: { clay: BROWN, worn: 0.7 },
    F: ['w-Dw', 'W-w'],
    L: ['W-w', 'w-B'],
    R: ['s-', 'w-'],
    chimneys: [[0.3, true]],
    balconies: [{ on: 'L', from: 0.4, to: 5, out: 1.2, rail: 'timber' }],
  },
  {
    row: 183,
    walls: WARM,
    roof: { clay: '#9a6049', clip: 0, worn: 0.6 },
    F: ['wD'],
    L: ['w-w'],
    R: ['-w-'],
    attic: 1,
    chimneys: [[-2, true]],
  },
  // The long one behind the walnuts.
  {
    row: 186,
    walls: '#e5dfd0',
    roof: { clay: '#b97453', clip: 0, pitch: 0.33, worn: 0.6 },
    F: ['W-D-w', 'wB-w'],
    L: ['w-G-w-w', 'w-w-B-w'],
    R: ['w-w-w', 'w-w-w'],
    attic: 2,
    chimneys: [
      [-5, true],
      [3.5, true],
    ],
    balconies: [{ on: 'F', from: -5, to: 1.4, out: 1.4, rail: 'iron' }],
  },
  {
    row: 187,
    walls: '#a88b78',
    frame: BROWN_FRAME,
    roof: { clay: '#6f4437', clip: 0, pitch: 0.36, worn: 0.5 },
    F: ['W--w', '-w-B'],
    L: ['w-D-w', 'w-w-w'],
    R: ['w--', '-w-'],
    attic: 1,
    chimneys: [[-1.5, true]],
    balconies: [
      { on: 'F', from: -5.6, to: 5.6, out: 1.9, rail: 'wall', posts: true },
    ],
    stairs: ['L', 1],
  },
  {
    row: 188,
    walls: WHITE,
    boards: '#5a4334',
    roof: { clay: '#b56b45', clip: 0, worn: 0.4 },
    F: ['W-w', 'B-w'],
    L: ['w-w-', 'w-w-w'],
    R: ['w--w', 'w-w-'],
    chimneys: [[-1, true]],
    balconies: [{ on: 'F', from: -4.4, to: 0.6, out: 1.4, rail: 'iron' }],
    heater: 1,
  },
  {
    row: 189,
    walls: WHITE,
    roof: { clay: '#7d4438', clip: 0, worn: 0.4, edge: '#84302a' },
    F: ['w-w'],
    L: ['w-D-w-w-'],
    R: ['-w---w-'],
    attic: 1,
    chimneys: [[4, true]],
  },
  // Two of brick, never rendered: one with its wall by the road, one back in an open yard.
  {
    row: 144,
    walls: GREY,
    bare: 'all',
    brick: 'red',
    roof: { clay: BROWN, clip: 0, pitch: 0.32, worn: 0.5 },
    F: ['w-w-', 'w--B'],
    L: ['w-w', 'w-w'],
    R: ['-w', 'w-'],
    B: ['w-D', 'w-w'],
    attic: 1,
    chimneys: [[2, true]],
    balconies: [{ on: 'F', from: 2.7, to: 5.2, out: 0.8, rail: 'iron' }],
  },
  {
    row: 609,
    walls: GREY,
    bare: 'all',
    brick: 'red',
    roof: { clay: '#a5654b', clip: 0, pitch: 0.34, worn: 0.4 },
    F: ['W-W', 'W-x'],
    L: ['w-w-D', 'w-w-w'],
    R: ['w--w', '-w-w'],
    B: ['w-', 'w-w'],
    attic: 1,
    chimneys: [[-2, true]],
  },
  // Grey to the road, white to the south, pinkish to the north.
  {
    row: 146,
    walls: GREY,
    roof: { clay: ORANGE, clip: 0, pitch: 0.38, worn: 0.5 },
    F: ['-w-', '-w-'],
    L: ['w-W-D-w', 'w-wB--w'],
    R: ['w-s-', 'w-w-'],
    B: ['-', 'w-w'],
    attic: 1,
    chimneys: [[-3, true]],
    panels: [
      ['L', -7.8, 7.8, 0.6, 6, WHITE],
      ['R', -7.8, 7.8, 0.6, 6, '#cdb5a8'],
    ],
    balconies: [
      { on: 'L', from: -6.4, to: 5.6, out: 1.4, rail: 'wall', color: WHITE },
    ],
    wings: [
      {
        on: 'B',
        at: -3,
        w: 6,
        out: 4.6,
        h: 2.5,
        roof: 'lean',
        color: '#a96c50',
        walls: '#cdb5a8',
        row: 'G',
      },
    ],
  },
  // New brick between white concrete: two gables to the road, a balcony where they meet.
  {
    row: 610,
    h: 6.2,
    walls: GREY,
    bare: 'all',
    brick: 'orange',
    concrete: '#dedbd2',
    roof: { clay: '#b96d49', clip: 0, pitch: 0.4, worn: 0.1 },
    F: ['O-o', 'o-o'],
    L: ['o-o-o', 'o--o'],
    B: ['-o', 'o-'],
    attic: 1,
  },
  {
    row: 148,
    h: 6.2,
    walls: GREY,
    bare: 'all',
    brick: 'orange',
    concrete: '#dedbd2',
    roof: { clay: '#b96d49', clip: 0, cross: true, pitch: 0.34, worn: 0.1 },
    F: ['o-O-o', 'O--o-o'],
    L: ['o-o', 'o-o'],
    R: ['o-o', '-o-'],
    B: ['o-o', 'o-o'],
    attic: 1,
    panels: [['F', -6, 1, 0.6, 3.1, '#e4e1d8']],
    balconies: [
      {
        on: 'F',
        from: -6.2,
        to: -1.6,
        out: 1.2,
        rail: 'wall',
        color: '#dedbd2',
      },
    ],
  },
  // The white one by the road: a flat roof with a red edge, its long balcony to the south.
  {
    row: 611,
    walls: '#f0eee8',
    roof: {
      clay: '#a8593c',
      clip: 0,
      pitch: 0.24,
      off: 1.8,
      worn: 0.1,
      edge: '#9c3a2e',
    },
    F: ['W-w', 'w-W'],
    L: ['W-D-W', 'W-B-W'],
    R: ['w--', '-w-'],
    B: ['w-w', 'w-w'],
    chimneys: [[-2.5, false]],
    balconies: [
      {
        on: 'L',
        from: -5.5,
        to: 5.5,
        out: 1.7,
        rail: 'wall',
        color: '#f4f2ec',
        posts: true,
      },
    ],
    hung: [['ac', 'F', 0.2, 3.5]],
  },
  {
    row: 129,
    walls: WHITE,
    roof: { clay: OLD, pitch: 0.28, worn: 0.8, edge: '#8c3a31' },
    F: ['W-D-w', 'B--w'],
    L: ['w-w', 'w-w'],
    R: ['-', '-'],
    chimneys: [[1.5, true]],
    panels: [['R', -5.3, 5.3, 0.6, 6, GREY]],
    balconies: [
      {
        on: 'F',
        from: -5,
        to: -0.8,
        out: 1.3,
        rail: 'wall',
        color: '#efede6',
        rugs: ['#c9d3dc', '#a34a45'],
      },
    ],
    wings: [
      {
        on: 'R',
        at: 1.4,
        w: 7,
        out: 2.8,
        h: 4.4,
        roof: 'sheet',
        color: '#a9aba8',
        walls: GREY,
      },
      {
        on: 'B',
        at: -0.6,
        w: 8.6,
        out: 6.4,
        h: 3.5,
        roof: 'sheet',
        color: '#a9aba8',
        walls: GREY,
        row: 'w-w',
      },
    ],
  },
  {
    row: 116,
    h: 3.1,
    walls: '#efd8c8',
    skin: 'brick',
    roof: { clay: '#b56d48', clip: 0, pitch: 0.45, worn: 0.4 },
    F: ['w-D'],
    L: ['w-w'],
    R: ['-'],
    attic: 1,
    chimneys: [[1, true]],
    hung: [['dish', 'F', 2.6, 2.9]],
  },
  {
    // Under maroon painted sheet.
    row: 118,
    walls: WHITE,
    roof: { clay: MAROON, clip: 0, sheet: true },
    F: ['wD', 'B-'],
    R: ['w-w', 'w-w'],
    L: ['-', 'w'],
    attic: 1,
    chimneys: [[-2, false]],
    balconies: [
      { on: 'F', from: -3.2, to: 3.2, out: 1.3, rail: 'iron', posts: true },
    ],
  },
  // A low one by the road, a barn behind it.
  {
    row: 119,
    h: 2.9,
    walls: CREAM,
    roof: { clay: '#96644b', clip: 0, cross: true, worn: 0.8 },
    F: ['-w-'],
    L: ['w-D'],
    R: ['-'],
    chimneys: [[1, true]],
  },
  {
    row: 612,
    walls: '#dfdad0',
    roof: { clay: '#6d5444', clip: 0, sheet: true },
    F: ['-G', 'w-w'],
    L: ['w--', '-w-'],
    R: ['-w', '--'],
  },
  {
    row: 122,
    walls: WARM,
    roof: { clay: PALE, worn: 0.9 },
    F: ['w-D-w'],
    L: ['w-w'],
    R: ['s-'],
    chimneys: [[1, true]],
  },
  {
    row: 125,
    walls: WHITE,
    roof: { clay: PALE, worn: 0.8 },
    F: ['W-D-w', 'w-B-w'],
    L: ['w-W', 'w-w'],
    R: ['w-', 'w-w'],
    chimneys: [[-1.4, true]],
    balconies: [
      { on: 'F', from: -3, to: 3.4, out: 1.5, rail: 'cast', posts: true },
    ],
  },
  // An old cottage under the trees, its long side to the road.
  {
    row: 126,
    h: 2.5,
    walls: '#b3aea4',
    roof: { clay: '#7b6253', clip: 0, pitch: 0.48, worn: 0.9 },
    F: ['w-D-s'],
    R: ['-s'],
    L: ['-'],
    chimneys: [[1, true]],
  },
];

/**
 * Sheds and garages between them: m along the stage, m left of its middle line, turned against it, length along the road
 * and depth, then how they are built.
 */
const SHED_PLANS: [
  number,
  number,
  number,
  number,
  number,
  Omit<StreetHouse, 'row' | 'size'>,
][] = [
  // Left: blocks under old tiles by the cabbages.
  [
    256.2,
    8.6,
    0,
    5.4,
    4.2,
    {
      h: 2.4,
      walls: '#a9a59c',
      skin: 'wall',
      roof: { clay: OLD, clip: 0, pitch: 0.38, worn: 0.9 },
      F: ['-s'],
      L: ['D'],
    },
  ],
  // Tin, behind the wall with the red coping.
  [
    648.6,
    6.7,
    0,
    3.6,
    3,
    {
      h: 2,
      walls: '#8f9292',
      skin: 'sheet',
      roof: { clay: '#8a8d8c', clip: 0, pitch: 0.16, sheet: true },
      L: ['D'],
    },
  ],
  // Right: brick with a lean-to before the big house.
  [
    336.5,
    -21,
    0.1,
    4.2,
    3.4,
    {
      h: 2.3,
      walls: '#efdccd',
      skin: 'brick',
      roof: { clay: OLD, clip: 0, pitch: 0.34, worn: 0.8 },
      R: ['D'],
      wings: [
        { on: 'F', at: 0, w: 3.6, out: 1.8, h: 1.9, roof: 'lean', color: OLD },
      ],
    },
  ],
  // Dark boards.
  [
    386,
    -19.5,
    0,
    6,
    4.4,
    {
      h: 2.4,
      walls: '#5b4a3c',
      skin: 'timber',
      roof: { clay: '#8f9292', clip: 0, pitch: 0.2, sheet: true },
      F: ['-'],
      wings: [
        {
          on: 'F',
          at: 0,
          w: 5.2,
          out: 2,
          h: 2,
          roof: 'sheet',
          color: '#8b8279',
          wood: true,
        },
      ],
    },
  ],
  // Rusty sheet behind the slatted gate.
  [
    484.2,
    -12.4,
    0,
    4.4,
    5.6,
    {
      h: 2.3,
      walls: '#8f6a52',
      skin: 'sheet',
      roof: { clay: '#7b5a49', clip: 0, cross: true, pitch: 0.18, sheet: true },
      F: ['G'],
    },
  ],
  // Dark red boards at the street's edge, before the low house with the steep roof.
  [
    220.4,
    -7.1,
    0,
    4.6,
    3.4,
    {
      h: 2.2,
      walls: '#4b2622',
      skin: 'timber',
      roof: { clay: '#8b8279', clip: 0, pitch: 0.24, sheet: true },
    },
  ],
];
export const SHEDS: StreetHouse[] = SHED_PLANS.map(
  ([s, t, turn, w, d, h], i) => {
    const [[x, z], [x1, z1]] = [beside(s, t), beside(s + 1, t)];
    return {
      ...h,
      row: 20000 + i,
      size: [w, d],
      pos: [x, z, Math.atan2(z1 - z, x1 - x) + turn],
    };
  },
);

// ----- The houses behind them -----

/** The stage road every few metres. */
const ROAD = Array.from({ length: 330 }, (_, i) => streetAt(i * 4, 0));
/** The point of it nearest to (x, z), and how far that is. */
export function nearestRoad(
  x: number,
  z: number,
): { x: number; z: number; d: number } {
  let best = { x: 0, z: 0, d: Infinity };
  for (const p of ROAD) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < best.d) best = { x: p.x, z: p.z, d };
  }
  return best;
}

/** How far from the road the rest are built this way too (m); farther off the shared box houses do. */
const REACH = 90;
const pick = <T>(row: number, k: number, list: readonly T[]): T =>
  list[hash3(row, k, 7, 2207) % list.length];

/** A house seen only past others: its roof and finish vary with its row, nothing stands out of its walls. */
function plain(row: number, b: BuildingDef, dark: boolean): StreetHouse {
  const two = b.floors > 1;
  const long = pick(row, 1, ['w-w-w', 'w-D-w', 'W-w-w', 'w-W-D']);
  const end = pick(row, 2, ['w-w', '-w', 'W-', 'w-s']);
  const up = pick(row, 3, ['w-w-w', 'w-B-w', 'w--w', 'W-B-w']);
  return {
    row,
    far: true,
    walls: pick(row, 4, [WHITE, WARM, WHITE, GREY, CREAM, PEACH, WARM, OCHRE]),
    bare: hash3(row, 5, 7, 2207) % 8 === 0 ? 'all' : undefined,
    roof: {
      clay: dark
        ? pick(row, 6, [OLD, BROWN, DARK])
        : pick(row, 6, [ORANGE, SALMON, BROWN, SALMON, PALE, ORANGE, BROWN]),
      clip: pick(row, 7, [1, 0, 1, 0, 0.4]),
      worn: pick(row, 8, [0.3, 0.6, 0.9]),
    },
    F: two ? [long, up] : [long],
    L: two ? [end, 'w-w'] : [end],
    R: two ? ['w-', end] : ['-w'],
    chimneys: [[pick(row, 9, [-2, 1, 2.4]), true]],
  };
}

const taken = new Set([
  ...STREET_HOUSES.map((h) => h.row),
  ...DRIVE_HOUSES.map(({ b }) => b.id - VILLAGE_ID),
]);
const PLAIN = villageHouses.flatMap((b) => {
  const row = b.id - VILLAGE_ID;
  if (
    nearestRoad(b.x, b.z).d > REACH ||
    taken.has(row) ||
    REPLACED.has(b.id) ||
    b.type !== 'house'
  )
    return [];
  return [plain(row, b, villageRoof(row) === 'd')];
});

/** Each one's plan, between its walls. */
export const planOf = (h: StreetHouse): BuildingDef => {
  const b: BuildingDef = h.pos
    ? {
        id: VILLAGE_ID + h.row,
        x: h.pos[0],
        z: h.pos[1],
        angle: h.pos[2],
        w: 0,
        d: 0,
        h: 0,
        floors: 1,
        type: 'house',
        source: 'manual',
        along: 0,
      }
    : villageRow(h.row);
  const [w, d] = h.size ?? [b.w - 0.5, b.d - 0.5];
  const floors = (h.F ?? h.R)?.length ?? b.floors;
  const [u, v] = h.shift ?? [0, 0];
  const [c, n] = [Math.cos(b.angle), Math.sin(b.angle)];
  return {
    ...b,
    x: b.x + u * c - v * n,
    z: b.z + u * n + v * c,
    w,
    d,
    floors,
    h: h.h ?? (floors > 1 ? 6 : 3.3),
    type: 'house',
  };
};
export const HOUSE_PLANS = [...STREET_HOUSES, ...PLAIN, ...SHEDS].map((h) => ({
  h,
  b: planOf(h),
}));
export const HOUSE_IDS = new Set(HOUSE_PLANS.map(({ b }) => b.id));
