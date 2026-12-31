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
 * - unfinished: a concrete frame with bare brick infill and empty window holes, a flat slab roof.
 * - modern: a new flat-roofed house, the upper floor cantilevered over wide glazing.
 */
export type FarmKind =
  'hall' | 'barn' | 'house' | 'block' | 'shed' | 'unfinished' | 'modern';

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
  /** Houses: a hip roof of painted steel sheet (`sheet`) or matt dark concrete tiles (`roofing`) instead of clay. */
  painted?: 'sheet' | 'roofing';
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
}

const WHITE_SHEET = '#efeee9';

export const FARM_MODELS: Record<number, FarmModel> = {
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
  // ~2 580 m: the three-storey cream house behind the brick wall.
  900031: { kind: 'house', walls: '#eadfcd', roof: '#e0a58c', ridge: 4 },
  // ~2 720 m: the tall cream house with its gable to the road.
  900032: { kind: 'house', walls: '#e9e0c8', roof: '#62483c', sheet: true },
  // ~2 800 m: the unfinished brick building, the new house and the white one beside it.
  900001: { kind: 'unfinished', walls: '#f6e9df', roof: '#a9a59c' },
  900002: { kind: 'unfinished', walls: '#f6e9df', roof: '#a9a59c' },
  900003: { kind: 'modern', walls: '#ecebe7', roof: '#7d8084' },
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
  900023: { kind: 'unfinished', walls: '#f6e9df', roof: '#a9a59c' },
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
  unfinished: { pitch: 0, over: 0 },
  modern: { pitch: 0, over: 0 },
} as const;

export const roofOf = (m: FarmModel) =>
  m.kind === 'house' && m.sheet ? ROOF.sheetHouse : ROOF[m.kind];

/** Height of the roof's top over the wall top (m). */
export function roofRise(b: BuildingDef, m: FarmModel): number {
  const r = roofOf(m);
  if (!r.pitch) return 0.6;
  return (b.d / 2) * Math.tan(r.pitch) + 0.2;
}

/** The footprints the landmark draws, with their models. */
export const FARMS: { b: BuildingDef; m: FarmModel }[] = VILLAGE_ADDED.filter(
  (b) => FARM_MODELS[b.id],
).map((b) => ({ b, m: FARM_MODELS[b.id] }));
