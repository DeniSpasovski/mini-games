import { hash3 } from '../../../../../shared/rng';
import type { BuildingDef } from '../../shared/types';
import { REPLACED, streetAt } from '../ginovci/layout';
import type { Roof } from '../house-kit';
import { VILLAGE_ID, villageHouses, villageRoof, villageRow } from '../village';
import { DRIVE_HOUSES } from './layout';

/**
 * The plain houses along the street from the crossroads to the motorway as they are built close up (houses.ts): roof
 * shape, clay, terraces and lean-tos by eye from aerial photos; floors and wall finish as `village.ts` has them (from
 * street photos). Openings, railings and what hangs on the walls are GUESSED from the region's houses, not seen. Pure: no
 * three.js.
 */

/** A side of a house, as someone on the stage road sees it: front, back, left end, right end. */
export type Face = 'F' | 'B' | 'L' | 'R';

/** A balcony: along its side from, to (m from the middle, + = right as seen from outside), how far out. */
export interface Balcony {
  on: Face;
  from: number;
  to: number;
  out: number;
  /** Iron bars, a rendered parapet, timber boards, cast balusters. */
  rail: 'iron' | 'wall' | 'timber' | 'cast';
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
  /** A lean-to of clay or of sheet or a small gable. */
  roof: 'lean' | 'sheet' | 'gable';
  color: string;
  /** Absent = open, on posts. */
  walls?: string;
  /** Openings of its outer wall (`StreetHouse.F`), floors split by `/`. */
  row?: string;
  /** Firewood stacked under it. */
  wood?: boolean;
}

/**
 * Openings of a side, floor by floor from the ground, left to right as seen from outside, evenly spaced: `w` window, `W`
 * double window, `s` small high one, `D` front door, `B` balcony door with its window, `G` garage
 * door, `-` nothing.
 */
type Rows = string[];

export interface StreetHouse {
  /** Its row in village.json. */
  row: number;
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
const SAGE = '#bfc2ac';
const GREY = '#c4bfb4';
const PINK = '#cfb0a4';
// Clay: new and orange, salmon, brown, old, maroon sheet.
const ORANGE = '#bb7350';
const SALMON = '#b57a5e';
const BROWN = '#8d6350';
const OLD = '#7a6156';
const DARK = '#5d5350';
const PALE = '#a98b75';
const MAROON = '#6c4040';
const ZINC = '#9da3a5';
const BROWN_FRAME = '#6a4a34';

export const STREET_HOUSES: StreetHouse[] = [
  // ----- Right, from the crossroads -----
  // A long old house of two joined ones, the near roof in old brown clay, the far one in dark sheet.
  {
    row: 285,
    walls: WARM,
    roof: { clay: OLD, clip: 0, pitch: 0.36, worn: 0.8 },
    F: ['w-wDw', 'ww-ww'],
    R: ['-w-', 'w-w'],
    L: ['-', '-'],
    B: ['w-w', 'w-w'],
    attic: 1,
    chimneys: [[2.5, true]],
    wings: [
      {
        on: 'R',
        at: 1.2,
        w: 5.5,
        out: 3.2,
        h: 2.2,
        roof: 'lean',
        color: OLD,
        wood: true,
      },
    ],
    hung: [['dish', 'F', 1.3, 4.9]],
  },
  {
    row: 286,
    walls: GREY,
    roof: { clay: DARK, clip: 0, pitch: 0.34, sheet: true },
    F: ['G-ww', 'wB-w'],
    R: ['-', '-'],
    L: ['w-w', 'w-w'],
    B: ['w-w', 'w-w'],
    attic: 1,
    chimneys: [[-3, false]],
    balconies: [{ on: 'F', from: -4.5, to: 1, out: 1.3, rail: 'iron' }],
    wings: [
      {
        on: 'L',
        at: -2.7,
        w: 4.4,
        out: 4.5,
        h: 2.4,
        roof: 'sheet',
        color: DARK,
        walls: GREY,
        row: 'w',
      },
    ],
  },
  {
    row: 284,
    walls: WHITE,
    roof: { clay: SALMON, worn: 0.7 },
    F: ['W-w', 'w-BW'],
    R: ['w-Dw', 'W-w'],
    L: ['-s', 's-w'],
    B: ['w-w', 'B-w'],
    chimneys: [[-0.5, true]],
    balconies: [
      { on: 'F', from: -0.4, to: 5.1, out: 1.3, rail: 'cast' },
      { on: 'B', from: -5, to: 5, out: 1.8, rail: 'iron', posts: true },
    ],
    hung: [['ac', 'R', 0.6, 3.1]],
  },
  {
    // (the row's plan reaches into the big house behind it)
    row: 287,
    size: [10, 9.4],
    shift: [-3, 0],
    walls: WARM,
    roof: { clay: ORANGE, worn: 0.6 },
    F: ['w-W', 'w-w'],
    R: ['w-D', 'w-B'],
    L: ['-s', 'w-'],
    chimneys: [[0.6, true]],
    balconies: [{ on: 'R', from: -0.4, to: 4.6, out: 1.4, rail: 'iron' }],
  },
  {
    row: 288,
    walls: WHITE,
    roof: { clay: SALMON, worn: 0.5 },
    R: ['W-Dw', 'w-B-w'],
    L: ['w-w', 'w-w'],
    B: ['w-W-w', 'w-BB-w'],
    chimneys: [[-3, true]],
    balconies: [
      { on: 'R', from: -2, to: 3, out: 1.3, rail: 'iron' },
      { on: 'B', from: -6.5, to: 6.5, out: 1.8, rail: 'iron', posts: true },
    ],
  },
  {
    row: 241,
    walls: PEACH,
    roof: { clay: SALMON },
    F: ['W-s', 'w-W'],
    R: ['w-D-w', 'w-B-w'],
    L: ['s--', 'w-s'],
    B: ['-w', 'B-w'],
    chimneys: [[1, true]],
    balconies: [
      { on: 'R', from: -2.6, to: 2.8, out: 1.4, rail: 'wall' },
      { on: 'B', from: -5.6, to: 5.6, out: 1.5, rail: 'iron', posts: true },
    ],
    wings: [
      {
        on: 'L',
        at: 0.5,
        w: 7,
        out: 3.4,
        h: 2.3,
        roof: 'sheet',
        color: ZINC,
        walls: GREY,
        row: '-D',
      },
    ],
    hung: [['dish', 'F', 1, 5.2]],
  },
  {
    row: 242,
    walls: WHITE,
    roof: { clay: ORANGE },
    F: ['w-w', 'W-B'],
    R: ['W-Dw', 'w--w'],
    L: ['s-w', '-w'],
    B: ['w-w', 'B-B'],
    chimneys: [
      [-1, true],
      [1.5, false],
    ],
    balconies: [
      {
        on: 'F',
        from: 0.6,
        to: 5.2,
        out: 1.3,
        rail: 'iron',
        rugs: ['#9c3b36', '#4a5f86'],
      },
      { on: 'B', from: -5.4, to: 5.4, out: 1.8, rail: 'wall', posts: true },
    ],
    hung: [['ac', 'F', -1.2, 3.2]],
  },
  {
    row: 243,
    walls: WARM,
    frame: BROWN_FRAME,
    roof: { clay: SALMON, worn: 0.6 },
    F: ['w-W', 'w-w'],
    R: ['W-D-', 'w-B-w'],
    L: ['-s', 'w-w'],
    B: ['w-w', 'B-w'],
    chimneys: [[0.3, true]],
    stairs: ['R', 1],
    balconies: [
      { on: 'B', from: -5.2, to: 5.2, out: 2, rail: 'iron', posts: true },
    ],
    wings: [
      {
        on: 'L',
        at: 1.4,
        w: 6.5,
        out: 3,
        h: 2.3,
        roof: 'sheet',
        color: ZINC,
        wood: true,
      },
    ],
  },
  {
    row: 245,
    walls: WHITE,
    roof: { clay: ORANGE, worn: 0.6 },
    F: ['W--w', 'w-W-'],
    R: ['W-Dw', 'B--w'],
    L: ['w-s', '-w'],
    B: ['W-w', 'B-B'],
    chimneys: [[1.4, true]],
    balconies: [
      { on: 'R', from: -6.4, to: -1.6, out: 1.4, rail: 'timber' },
      { on: 'B', from: -5.8, to: 5.8, out: 2, rail: 'cast', posts: true },
    ],
    hung: [
      ['dish', 'R', 2.4, 4.6],
      ['ac', 'F', 0, 5.3],
    ],
  },
  {
    row: 246,
    walls: WARM,
    roof: { clay: '#c48263', worn: 0.2 },
    F: ['w-W', 'W-w'],
    R: ['W-D', 'w-B'],
    L: ['s-w', 'w-s'],
    chimneys: [[0.5, true]],
    balconies: [
      { on: 'R', from: 0.6, to: 5.6, out: 1.3, rail: 'iron' },
      { on: 'B', from: -4.6, to: 4.6, out: 1.6, rail: 'iron', posts: true },
    ],
  },
  {
    row: 149,
    walls: OCHRE,
    roof: { clay: BROWN, clip: 0, worn: 0.8 },
    F: ['w-w'],
    R: ['w-D'],
    L: ['s-w'],
    attic: 1,
    chimneys: [[2, true]],
    wings: [
      {
        on: 'B',
        at: 0,
        w: 6.5,
        out: 3,
        h: 2.1,
        roof: 'lean',
        color: BROWN,
        walls: GREY,
        row: 'sD',
      },
    ],
  },
  {
    row: 131,
    walls: CREAM,
    roof: { clay: BROWN, clip: 0, worn: 0.7 },
    F: ['w-D-w', 'w-w-w'],
    R: ['-w', 'w-'],
    L: ['w-', '-w'],
    attic: 1,
    chimneys: [[-2, true]],
  },
  {
    row: 132,
    h: 5.6,
    walls: WHITE,
    roof: { clay: ORANGE, clip: 0, worn: 0.7 },
    F: ['w--', '-w-'],
    R: ['W', 'w-'],
    L: ['D-', 'B'],
    attic: 1,
    chimneys: [[1.5, true]],
    balconies: [
      { on: 'L', from: -2.6, to: 2.6, out: 1.5, rail: 'timber', posts: true },
    ],
  },
  {
    row: 130,
    walls: PINK,
    roof: { clay: OLD, clip: 0, worn: 0.8 },
    F: ['w-w'],
    L: ['Dw'],
    R: ['w-'],
    attic: 1,
    chimneys: [[-1.5, true]],
  },
  {
    row: 134,
    walls: WHITE,
    roof: { clay: ORANGE, clip: 0, worn: 0.6 },
    F: ['w-Dw', 'w-B-w'],
    R: ['W-', 'w-w'],
    L: ['-w', 'w-'],
    attic: 2,
    chimneys: [[2.6, true]],
    balconies: [{ on: 'F', from: -3.5, to: 2.8, out: 1.3, rail: 'timber' }],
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
    roof: { clay: ORANGE, worn: 0.6 },
    F: ['W-D-w'],
    L: ['w-W'],
    R: ['-'],
    chimneys: [[0.3, true]],
    wings: [
      {
        on: 'R',
        at: 0,
        w: 11,
        out: 3,
        h: 2.2,
        roof: 'sheet',
        color: '#8f8a80',
        walls: GREY,
        row: 's-D-',
      },
      {
        on: 'F',
        at: 1.2,
        w: 5.5,
        out: 2.2,
        h: 2.5,
        roof: 'lean',
        color: ORANGE,
      },
    ],
  },
  {
    row: 282,
    walls: PEACH,
    roof: { clay: PALE, worn: 0.9 },
    F: ['wDw'],
    L: ['w-w'],
    R: ['s-'],
    chimneys: [[0, true]],
    wings: [
      {
        on: 'R',
        at: -0.4,
        w: 5,
        out: 2.8,
        h: 2,
        roof: 'sheet',
        color: '#9b8f84',
        wood: true,
      },
    ],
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
  {
    row: 239,
    walls: GREY,
    bare: 'all',
    roof: { clay: '#a5674d', clip: 0.5 },
    F: ['W-D', 'w-B'],
    L: ['w-w-w', 'w-w-w'],
    R: ['-w-', 'w--w'],
    attic: 1,
    chimneys: [[-2.5, true]],
    balconies: [
      { on: 'F', from: -4.8, to: 4.8, out: 2.2, rail: 'iron', posts: true },
    ],
  },
  {
    row: 240,
    walls: GREY,
    bare: 'all',
    roof: { clay: '#ad6c4f', worn: 0.4 },
    F: ['W-D'],
    L: ['w-w-w'],
    R: ['-w'],
    chimneys: [[1.5, true]],
    wings: [
      {
        on: 'R',
        at: -3.4,
        w: 5,
        out: 2.8,
        h: 2.1,
        roof: 'sheet',
        color: '#857d76',
        walls: '#a49b8e',
        row: 'D',
      },
    ],
  },
  {
    row: 182,
    walls: OCHRE,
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
    walls: PINK,
    roof: { clay: '#9a6049', clip: 0, worn: 0.6 },
    F: ['wD'],
    L: ['w-w'],
    R: ['-w-'],
    attic: 1,
    chimneys: [[-2, true]],
  },
  {
    // The long one behind the walnuts.
    row: 186,
    walls: PINK,
    roof: { clay: '#b97453', clip: 0, pitch: 0.33, worn: 0.6 },
    F: ['W-D-w', 'wB-w'],
    L: ['w-G-w-w', 'w-w-B-w'],
    R: ['w-w-w', 'w-w-w'],
    attic: 2,
    chimneys: [
      [-5, true],
      [3.5, true],
    ],
    balconies: [
      { on: 'F', from: -5, to: 1.4, out: 1.4, rail: 'iron', rugs: ['#7b3a4c'] },
      { on: 'L', from: 1.2, to: 8.4, out: 1.5, rail: 'iron', posts: true },
    ],
    hung: [['ac', 'L', -3.4, 5.1]],
  },
  {
    row: 187,
    walls: OCHRE,
    roof: { clay: BROWN, clip: 0, pitch: 0.36, worn: 0.6 },
    F: ['W--w', 'w-Bw'],
    L: ['w-D-w', 'w-w-w'],
    R: ['w--', '-w-'],
    attic: 2,
    chimneys: [[-1.5, true]],
    balconies: [
      { on: 'F', from: -5.6, to: 5.6, out: 1.9, rail: 'wall', posts: true },
    ],
    stairs: ['L', -1],
  },
  {
    row: 188,
    walls: WARM,
    roof: { clay: SALMON, worn: 0.8 },
    F: ['W-w', 'B-w'],
    L: ['w-w-', 'w-w-w'],
    R: ['w--w', 'w-w-'],
    chimneys: [
      [-1, true],
      [2, true],
    ],
    balconies: [
      { on: 'F', from: -4.6, to: 4.6, out: 1.5, rail: 'iron', posts: true },
    ],
  },
  {
    row: 189,
    walls: WHITE,
    roof: { clay: '#87553f', clip: 0, worn: 0.5 },
    F: ['w-w'],
    L: ['w-D-w-G-'],
    attic: 1,
    chimneys: [[4, true]],
    wings: [
      {
        on: 'F',
        at: 0,
        w: 6,
        out: 2.4,
        h: 2.4,
        roof: 'sheet',
        color: '#c9c7c0',
      },
    ],
  },
  {
    // Brick, never rendered.
    row: 144,
    walls: GREY,
    bare: 'all',
    roof: { clay: BROWN, clip: 0, pitch: 0.34 },
    F: ['W-D-w', 'w-BB-'],
    L: ['w-w', 'w-w'],
    R: ['w-w', 'w--'],
    attic: 2,
    chimneys: [[2, true]],
    balconies: [{ on: 'F', from: -1.6, to: 4.8, out: 1.4, rail: 'iron' }],
  },
  {
    row: 146,
    walls: WHITE,
    roof: { clay: SALMON, clip: 0.3, pitch: 0.42 },
    F: ['W-D', 'B-W'],
    L: ['W-w-w', 'w-B-w'],
    R: ['w-s-', 'w-w-'],
    attic: 1,
    chimneys: [[-3, true]],
    balconies: [
      { on: 'F', from: -5.8, to: 5.8, out: 2.4, rail: 'cast', posts: true },
      { on: 'L', from: -2, to: 2.6, out: 1.2, rail: 'cast' },
    ],
    heater: 1,
  },
  {
    row: 148,
    walls: WARM,
    roof: { clay: BROWN, clip: 0, worn: 0.7 },
    F: ['w-D-w', 'w-B-w'],
    L: ['W-', 'w-w'],
    R: ['-s', 'w-'],
    attic: 1,
    chimneys: [[2.6, true]],
    balconies: [
      {
        on: 'F',
        from: -3.2,
        to: 3.2,
        out: 1.4,
        rail: 'timber',
        rugs: ['#a8894f'],
      },
    ],
  },
  {
    row: 129,
    size: [15, 10],
    walls: WHITE,
    roof: { clay: BROWN, worn: 0.8 },
    F: ['W-D-w', 'w-B-W'],
    L: ['w-w', 'w-w'],
    R: ['w-', 'w-w'],
    chimneys: [[1.5, true]],
    balconies: [{ on: 'F', from: -2, to: 2.2, out: 1.3, rail: 'iron' }],
    hung: [['ac', 'F', -3.6, 3.1]],
  },
  {
    row: 116,
    walls: CREAM,
    roof: { clay: ORANGE, clip: 0, worn: 0.5 },
    F: ['w-D', 'w-w'],
    L: ['W-', 'B-w'],
    R: ['-'],
    attic: 1,
    chimneys: [[1, true]],
    balconies: [{ on: 'L', from: -4, to: 0.6, out: 1.2, rail: 'iron' }],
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
  {
    row: 119,
    walls: SAGE,
    bare: 'upper',
    roof: { clay: ORANGE, worn: 0.6 },
    F: ['W-D', 'w-B'],
    L: ['w-w', 'w-w'],
    R: ['W-w', 'w-w'],
    chimneys: [
      [-1.2, true],
      [1, true],
    ],
    balconies: [{ on: 'F', from: 0.2, to: 4.4, out: 1.3, rail: 'iron' }],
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
  {
    row: 126,
    walls: OCHRE,
    roof: { clay: '#8b7d73', worn: 0.9 },
    F: ['wDw'],
    R: ['W-'],
    L: ['w-'],
    chimneys: [[0, true]],
  },
];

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
  const b = villageRow(h.row);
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
export const HOUSE_PLANS = [...STREET_HOUSES, ...PLAIN].map((h) => ({
  h,
  b: planOf(h),
}));
export const HOUSE_IDS = new Set(HOUSE_PLANS.map(({ b }) => b.id));
