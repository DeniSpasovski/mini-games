import { Color, SRGBColorSpace } from 'three';
import type { MatKey } from '../../ajvatovci/start-row/build/materials';
import type { RoofKind, WallKind } from './models';

/** Colours and materials of the village houses. */

/** The lot textures are not all neutral: the vertex colour that brings a texture's mean to the colour wanted. */
function tinted(want: string, mean: [number, number, number]): Color {
  const w = new Color(want);
  const m = new Color().setRGB(
    mean[0] / 255,
    mean[1] / 255,
    mean[2] / 255,
    SRGBColorSpace,
  );
  return new Color().setRGB(w.r / m.r, w.g / m.g, w.b / m.b);
}
/** Mean colour of the roof tile, trapezoid sheet and timber textures (lot-textures.ts, facades/timber_v.webp). */
const TILE_MEAN: [number, number, number] = [192, 86, 56];
const PANTILE_MEAN: [number, number, number] = [190, 187, 183];
const SHEET_MEAN: [number, number, number] = [205, 207, 211];
const TIMBER_MEAN: [number, number, number] = [178, 154, 144];

export interface Finish {
  key: MatKey;
  color: Color | string;
  /** The colour it reads as (ridge caps, trim). */
  tone: string;
  /** Multiplies the UVs (smaller tiles). */
  uv?: number;
}

const tile = (tone: string): Finish => ({
  key: 'pantiles',
  color: tinted(tone, PANTILE_MEAN),
  tone,
});
/** Small flat slates. */
const slates = (tone: string): Finish => ({
  key: 'tiles',
  color: tinted(tone, TILE_MEAN),
  tone,
  uv: 1.7,
});
const sheet = (tone: string): Finish => ({
  key: 'sheet',
  color: tinted(tone, SHEET_MEAN),
  tone,
});
const boards = (tone: string): Finish => ({
  key: 'timberPost',
  color: tinted(tone, TIMBER_MEAN),
  tone,
});
const flat = (tone: string, key: MatKey = 'roofing'): Finish => ({
  key,
  color: tone,
  tone,
});

export const ROOFS: Record<RoofKind, Finish> = {
  red: tile('#a8462f'),
  redPink: tile('#b4604e'),
  orange: tile('#b85c33'),
  orangeRed: tile('#9c4a33'),
  roseBrown: tile('#70463a'),
  brightRed: tile('#8c2f27'),
  redBrown: tile('#8a3c2c'),
  brown: tile('#6c4434'),
  greyBrown: tile('#685448'),
  darkBrown: tile('#4d392f'),
  wine: tile('#722f2b'),
  weathered: tile('#7b6a5b'),
  mossy: tile('#5a583b'),
  anthracite: tile('#404347'),
  greenGrey: tile('#36433f'),
  slateGrey: slates('#5d6166'),
  sheetGrey: sheet('#9da2a4'),
  sheetRed: sheet('#a2463a'),
  greenMetal: sheet('#7e8f7c'),
  orangeSheet: sheet('#cf6431'),
  rust: sheet('#8a5a3e'),
  felt: flat('#5d5b57'),
  planted: flat('#647240'),
  glass: flat('#dfe8ea', 'glass'),
};

export const WALLS: Record<WallKind, Finish> = {
  white: flat('#e6e4dd', 'render'),
  cream: flat('#e2d7bc', 'render'),
  beige: flat('#cfbf9f', 'render'),
  yellow: flat('#dcc88f', 'render'),
  grey: flat('#bdbbb4', 'render'),
  mint: flat('#a9cbc1', 'render'),
  brick: flat('#9b7f72', 'paleBrick'),
  darkBrick: flat('#75604f', 'paleBrick'),
  stained: flat('#c4b294', 'wall'),
  timber: boards('#8c6d52'),
  timberDark: boards('#5a4132'),
  weathered: boards('#4a4841'),
  slate: slates('#43474c'),
};

/** Flat clay-coloured boards on a dormer's sides. */
export const CLAY: Finish = flat('#b8653f', 'render');

export const PLINTHS = { grey: '#8d8981', blue: '#39588c' };
