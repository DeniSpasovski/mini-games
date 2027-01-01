import type { BuildingDef } from '../../shared/types';
import { VILLAGE_ADDED } from '../village';

/**
 * The look of each building the village corrections add (../village.ts `ADD`), from the aerial photos (roof shape and
 * colour, size, the yard round it); walls, doors and windows as on the farms and houses of the plain round Skopje.
 * - hall: steel-framed farm hall, a block plinth, sheet cladding, a low two-pitch sheet roof, sliding doors.
 * - barn: an older long barn or stable, rendered (or brick) walls, a clay-tile gable roof, wooden doors, small windows.
 * - house: a two-storey village house, rendered, a hip (or low sheet gable) roof, a balcony over the door.
 * - block: a flat-roofed two- / three-storey concrete farm building (offices, stores), rows of windows.
 * - shed: an open-fronted machinery shed on steel posts, block back and end walls, a low two-pitch sheet roof.
 * - openbarn: the long roadside stock barn (open-barn.ts).
 * - unfinished: a concrete frame with bare brick infill, a flat slab roof with a low brick wall round it (`frame`).
 * - attic: a village house with rooms under a steep tiled gable roof (`attic`).
 * - modern: a new flat-roofed house, the upper floor cantilevered over wide glazing.
 */
export type FarmKind =
  | 'hall'
  | 'barn'
  | 'house'
  | 'block'
  | 'shed'
  | 'unfinished'
  | 'modern'
  | 'attic'
  | 'openbarn';

/**
 * The bays of an unfinished building's four walls, floor by floor from the ground, each as seen from outside, left to
 * right. `|` = a concrete post; a letter is one part of the bay between two posts: `#` bare brick, `o` open on its
 * columns, `L` an open loggia, `s` / `S` a low white window high up (`S` higher), `w` a small dark window, `t` a tall
 * one, `D` a white sheet door.
 */
export interface FrameModel {
  /** Tops of the floor slabs (m), the last one the roof. */
  slabs: number[];
  /** Height of the brick wall round the roof (m). */
  parapet: number;
  /** How far the roof slab stands out over the walls (m). */
  eave: number;
  faces: Record<'x+' | 'x-' | 'z+' | 'z-', string[]>;
}

/** A window: distance along its wall from the middle, height of its middle, width, height (m). */
export type AtticWindow = [u: number, y: number, w: number, h: number];

export interface AtticModel {
  /** Roof pitch (rad). */
  pitch: number;
  /** The top of each gable cut back under a small hip, this much of its height (0..1). */
  clip?: number;
  /** A gabled dormer on the front slope: middle along the front, width (m). */
  dormer?: [number, number];
  /** A lean-to sheet roof on posts along the front, this deep (m). */
  porch?: number;
  /** A band round the walls at this height. */
  band?: number;
  frame: string;
  /** Windows of the front wall, of the back wall and of the gable end nearest the road (local -x). */
  front: AtticWindow[];
  back: AtticWindow[];
  gable: AtticWindow[];
}

export interface FarmModel {
  kind: FarmKind;
  walls: string;
  roof: string;
  /** Brick walls (barns, houses) instead of render. (Clay tiles take `roof` as a tint over their own colour.) */
  brick?: boolean;
  /** Max blend of its terrace back into the land (m, default 6): short for a building close to a road. */
  pad?: number;
  /** Houses: a low two-pitch sheet roof instead of a tiled hip. */
  sheet?: boolean;
  /** Houses: a tiled gable roof, its ends in bare brick over the rendered walls. */
  gable?: boolean;
  /** Houses: a hip roof of painted steel sheet instead of clay tiles. */
  painted?: 'sheet';
  /** Houses: painted gutters and downpipes (default galvanised). */
  gutter?: string;
  /** Dark window frames and door (a newer house). */
  dark?: boolean;
  /** Houses: length of the hip roof's ridge (m), when longer than a near-square plan gives (steeper hip ends). */
  ridge?: number;
  /** The doors face the yard, away from the road. */
  back?: boolean;
  /** Buildings that touch share one terrace level (their yard; a `street` one's when it has one). */
  yard?: string;
  /** Where the terrace takes its level (default the middle of the building or of its yard): the low front of a hall dug into the slope. */
  levelAt?: [number, number];
  /** Right beside the stage road: its terrace at the road's level. */
  street?: boolean;
  /** A wire-mesh fence round its plot, local x0, x1, z0, z1 (m), with a gate on the side nearest the road. */
  fence?: [number, number, number, number];
  /** A solar water heater on the roof (a collector and its tank). */
  heater?: boolean;
  /** `unfinished` only. */
  frame?: FrameModel;
  /** `attic` only. */
  attic?: AtticModel;
}

const WHITE_SHEET = '#efeee9';

export const FARM_MODELS: Record<number, FarmModel> = {
  // ~1 390 m: the long barn beside the road.
  900027: {
    kind: 'openbarn',
    walls: '#cbc9c3',
    roof: '#f6f8f9',
    pad: 5,
  },
  // ~2 500 m: the low house under red sheet behind the cast white fence.
  900030: {
    kind: 'house',
    walls: '#ece6d8',
    roof: '#a4493a',
    sheet: true,
    pad: 3,
    heater: true,
  },
  // (the long low house behind it, over the yard)
  900040: { kind: 'house', walls: '#e4ddcc', roof: '#9a4a3c', sheet: true },
  // ~2 580 m: the cream house behind the brick wall: rooms and a dormer under a red tiled roof with clipped gables.
  900031: {
    kind: 'attic',
    walls: '#ece3d8',
    roof: '#a5b4b4',
    attic: {
      pitch: 0.62,
      clip: 0.3,
      dormer: [0.9, 3.9],
      porch: 2.6,
      band: 6,
      frame: '#6a5a50',
      front: [
        [-3.2, 1.7, 1.2, 1.4],
        [2.6, 1.7, 1.8, 2],
        [1.6, 4.6, 1.7, 1.4],
        [4, 4.6, 1.2, 1.4],
      ],
      back: [
        [-3, 1.7, 1.2, 1.4],
        [2.5, 1.7, 1.2, 1.4],
        [-3, 4.6, 1.2, 1.4],
        [2.5, 4.6, 1.2, 1.4],
      ],
      gable: [
        [-0.8, 7.6, 0.95, 1.4],
        [2.1, 7.3, 0.6, 0.8],
        [0.2, 4.7, 0.6, 0.9],
        [2.3, 4.8, 0.6, 0.9],
      ],
    },
  },
  // ~2 720 m: the tall cream house, its blank gable to the road under a steep roof.
  900032: {
    kind: 'attic',
    walls: '#e9e1cc',
    roof: '#6c8d98',
    attic: {
      pitch: 0.68,
      frame: '#5d4c3f',
      front: [
        [-4.6, 4.7, 1, 1.5],
        [-1.4, 4.7, 1, 1.5],
        [1.8, 4.7, 1, 1.5],
        [4.7, 4.7, 1, 1.5],
        [-4.6, 1.9, 1, 1.4],
        [2.2, 1.9, 1, 1.4],
        [4.7, 1.9, 1, 1.4],
      ],
      back: [
        [-3.5, 4.7, 1, 1.4],
        [3.5, 4.7, 1, 1.4],
        [-3.5, 1.9, 1, 1.4],
        [3.5, 1.9, 1, 1.4],
      ],
      gable: [
        [-0.75, 6.95, 1.05, 0.5],
        [0.75, 7.1, 1.3, 0.55],
      ],
    },
  },
  // ~2 800 m: the unfinished brick building, the new house and the white one beside it.
  // (the tower: closed brick and open loggias, on columns)
  900001: {
    kind: 'unfinished',
    walls: '#ffd9c2',
    roof: '#a9a59c',
    frame: {
      slabs: [3.2, 6.6, 9.8],
      parapet: 0.95,
      eave: 0.12,
      faces: {
        'x+': ['ooo|oo', '###LL', '###LL'],
        'x-': ['###|###', '###|###', '###|###'],
        'z+': ['ooo|ooo|###|###', '###|###|###|###', '###|###|###|###'],
        'z-': ['ooo|ooo|###|###', '###|###|###|###', '###|###|###|###'],
      },
    },
  },
  // (the long block beside it: pairs of small white windows high up, a white door)
  900002: {
    kind: 'unfinished',
    walls: '#ffd9c2',
    roof: '#a9a59c',
    frame: {
      slabs: [3, 7.6],
      parapet: 1.1,
      eave: 0.45,
      faces: {
        'z+': ['###|#D#|###|###', '#SS#|#ss#|#ss#|#SS#'],
        'x+': ['###|###|###|###', '###|###|###|###'],
        'z-': ['###|###|###|###', '###|###|###|###'],
        'x-': ['###|###|###|###', '###|###|###|###'],
      },
    },
  },
  900003: { kind: 'modern', walls: '#ebe4d2', roof: '#85888c' },
  900035: { kind: 'block', walls: '#f5f4f0', roof: '#9a9b98', back: true },
  // ~2 930 m: the unplastered brick house across the road.
  900036: { kind: 'house', walls: '#f2e2d6', roof: '#c9a090', brick: true },
  // ~3 160 m: the single-storey cream house at the road's edge.
  900037: {
    kind: 'house',
    walls: '#efe7d4',
    roof: '#74473a',
    sheet: true,
    street: true,
  },
  // ~3 400 m: the cream house with a balcony.
  900039: { kind: 'house', walls: '#f0e4c8', roof: '#d2907a' },
  // ~3 240 m: the teal-roofed machinery shed.
  900004: { kind: 'shed', walls: '#b8b3a8', roof: '#6f9c97' },
  // ~3 290 m: the green-roofed house and the tiled barns.
  900006: {
    kind: 'house',
    walls: '#efe4cc',
    roof: '#5f8a55',
    painted: 'sheet',
    ridge: 6,
  },
  900011: { kind: 'barn', walls: '#d8cebb', roof: '#cfa898' },
  900013: {
    kind: 'barn',
    walls: '#e6d2c2',
    roof: '#c9a090',
    brick: true,
    yard: 'barns',
  },
  900015: {
    kind: 'barn',
    walls: '#d3c9b5',
    roof: '#d2ac9c',
    back: true,
    street: true,
    yard: 'barns',
  },
  // ~3 400 m: the dark-roofed new house.
  900017: {
    kind: 'house',
    walls: '#f4f2ec',
    roof: '#4c4e52',
    sheet: true,
    dark: true,
    street: true,
  },
  // ~3 480 m: the farm hall, one L-shaped building in three parts (the same cladding and roof, one yard level), and the
  // white-roofed house.
  900018: {
    kind: 'hall',
    walls: '#f2eee3',
    roof: WHITE_SHEET,
    yard: 'halls',
    levelAt: [1523.5, -214.5],
  },
  900020: {
    kind: 'hall',
    walls: '#f2eee3',
    roof: WHITE_SHEET,
    yard: 'halls',
    levelAt: [1523.5, -214.5],
  },
  900021: {
    kind: 'hall',
    walls: '#f2eee3',
    roof: WHITE_SHEET,
    yard: 'halls',
    levelAt: [1523.5, -214.5],
  },
  // (still bare brick)
  900023: {
    kind: 'unfinished',
    walls: '#ffd9c2',
    roof: '#a9a59c',
    frame: {
      slabs: [3.4, 6.7],
      parapet: 1,
      eave: 0.2,
      faces: {
        'x-': ['##w|######', '#ww|######'],
        'z+': ['##t|#tt#|#t#', '#t#|#tt#|#t#'],
        'x+': ['###|#w##w#', '###|#w##w#'],
        'z-': ['#w#|###|#w#', '#w#|###|#w#'],
      },
    },
  },
  // ~3 600 m: the farm building in its fenced yard.
  900025: {
    kind: 'hall',
    walls: '#f5f1e7',
    roof: WHITE_SHEET,
    fence: [-16, 13, -8, 8],
  },
};

/** Roof pitch (rad) and overhang (m) per kind. */
export const ROOF = {
  hall: { pitch: 0.17, over: 0.35 },
  barn: { pitch: 0.42, over: 0.5 },
  house: { pitch: 0.38, over: 0.6 },
  sheetHouse: { pitch: 0.2, over: 0.5 },
  block: { pitch: 0, over: 0 },
  shed: { pitch: 0.2, over: 0.45 },
  openbarn: { pitch: 0.4, over: 0.7 },
  unfinished: { pitch: 0, over: 0 },
  attic: { pitch: 0.65, over: 0.5 },
  modern: { pitch: 0, over: 0 },
} as const;

export const roofOf = (m: FarmModel): { pitch: number; over: number } =>
  m.attic
    ? { ...ROOF.attic, pitch: m.attic.pitch }
    : m.kind === 'house' && m.sheet
      ? ROOF.sheetHouse
      : ROOF[m.kind];

/** Height of the roof's top over the wall top (m). */
export function roofRise(b: BuildingDef, m: FarmModel): number {
  const r = roofOf(m);
  if (m.frame) return m.frame.parapet;
  if (!r.pitch) return 0.6;
  return (b.d / 2) * Math.tan(r.pitch) + 0.2;
}

/** The footprints the landmark draws, with their models. */
export const FARMS: { b: BuildingDef; m: FarmModel }[] = VILLAGE_ADDED.filter(
  (b) => FARM_MODELS[b.id],
).map((b) => ({ b, m: FARM_MODELS[b.id] }));
