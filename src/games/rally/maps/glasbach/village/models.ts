/**
 * The one-off house models of the Glasbach village: what each building beside the stage looks like, keyed by the state
 * building model's id (lod2.json, scripts/realmap/lod2_village.py). Shapes are the state's LoD2 and laser scan; roof materials are read
 * from the state aerial (house by house), and the walls of the houses seen in the 2026 onboard video from it. Walls of
 * the others are not surveyed: a village render / timber picked from the id.
 */

export type RoofKind =
  | 'red'
  | 'redPink'
  | 'orange'
  | 'orangeRed'
  | 'roseBrown'
  | 'brightRed'
  | 'redBrown'
  | 'brown'
  | 'greyBrown'
  | 'darkBrown'
  | 'wine'
  | 'weathered'
  | 'mossy'
  | 'anthracite'
  | 'greenGrey'
  | 'slateGrey'
  | 'sheetGrey'
  | 'sheetRed'
  | 'greenMetal'
  | 'orangeSheet'
  | 'rust'
  | 'felt'
  | 'planted'
  | 'glass';

export type WallKind =
  | 'white'
  | 'cream'
  | 'beige'
  | 'yellow'
  | 'grey'
  | 'mint'
  | 'brick'
  | 'darkBrick'
  | 'stained'
  | 'timber'
  | 'timberDark'
  | 'weathered'
  | 'slate';

export interface HouseSpec {
  roof?: RoofKind;
  wall?: WallKind;
  /** What the building is, where its state function says nothing useful. */
  kind?: 'house' | 'annex' | 'shed' | 'garage';
  /** A hand-written facade (build.ts `STYLES`). */
  style?:
    | 'slateHouse'
    | 'brickGarage'
    | 'loftHouse'
    | 'clubhouse'
    | 'rifleClub'
    | 'doubleHouse'
    | 'gableHouse'
    | 'barn'
    | 'busHut';
  plinth?: 'grey' | 'blue';
  /** Boards along the roof edges: brown timber, the tiles' own clay red, or near black. */
  trim?: 'timber' | 'clay' | 'dark';
  /** Cladding of the gables above the eaves. */
  gable?: WallKind;
  /** Window and door frames (else picked). */
  frame?: 'white' | 'brown';
  /** No windows or doors in the wall towards the road. */
  blind?: boolean;
  /** Chimneys the laser scan misses or shows too small: x, z, top, size along and across, angle. */
  stacks?: number[][];
  /** What the chimneys are clad in. */
  stack?: 'brick' | 'slate' | 'grey' | 'brown' | 'clay';
  skylights?: number;
  /** The skylights are on the slope away from the road, or in the roof of the dormer towards it. */
  skyAt?: 'far' | 'dormer';
  /** Solar panels on the sunny side. */
  pv?: boolean;
  /** A satellite dish on a gable. */
  dish?: boolean;
  /** How far the eaves stand out (m), where it shows. */
  eaves?: number;
  /** What the dormers' side walls are clad in (else the wall's or the roof's own finish). */
  cheeks?: WallKind | 'clay';
  /** Ignore the state model's roof: a flat shed this high (m). */
  flat?: number;
}

export const HOUSES: Record<string, HouseSpec> = {
  Cau3: { roof: 'felt' },
  // garage below Cau4, green-grey monopitch
  CatP: { roof: 'greenMetal', kind: 'garage', wall: 'grey' },
  // white render, grey-green pantiles, brown boards in the gable (t0-19)
  Cau4: {
    roof: 'greenGrey',
    wall: 'white',
    trim: 'dark',
    gable: 'timberDark',
    frame: 'brown',
    stack: 'grey',
  },
  NfOQ: { roof: 'planted' },
  CaKQ: { roof: 'anthracite', skylights: 3 },
  // long garage behind the rail: a bare, stained render wall (t0-20)
  'Cayb.1': { roof: 'sheetRed', wall: 'stained', trim: 'dark', blind: true },
  'Cayb.2': { roof: 'sheetRed', blind: true },
  '16VR4': { roof: 'rust' },
  'CauT.3': { roof: 'sheetGrey' },
  'CauT.4': { roof: 'sheetGrey' },
  'CauT.2': { roof: 'sheetGrey' },
  'CauT.1': { roof: 'sheetGrey' },
  ZN7X: { roof: 'sheetGrey' },
  'Cawh.1': { roof: 'felt' },
  'Cawh.2': { roof: 'felt' },
  CaBD: { roof: 'anthracite' },
  Cap2: { roof: 'slateGrey' },
  // grey-brown pantiles, a boarded chimney, skylights on the road side (t0-25)
  CauV: {
    roof: 'greyBrown',
    skylights: 2,
    skyAt: 'dormer',
    pv: true,
    trim: 'dark',
    stacks: [[-487.35, 1588.7, 46.7, 1.15, 0.75, -0.92]],
    stack: 'brown',
  },
  Caxy: { roof: 'orange' },
  'CaJv.1': { roof: 'glass' },
  'CaJv.2': { roof: 'glass' },
  'CaJv.3': { roof: 'glass' },
  CaJB: { roof: 'glass' },
  Canf: { roof: 'redBrown' },
  CavV: { roof: 'anthracite' },
  CamD: { roof: 'redBrown' },
  CaAi: { roof: 'sheetGrey' },
  CaBa: { roof: 'brown' },
  CaB4: { roof: 'wine', pv: true },
  // white approach gable with shutter boxes, slate cladding, tall slate chimney, porch
  CamE: { roof: 'slateGrey', style: 'slateHouse', trim: 'dark' },
  'CamC.1': { roof: 'redBrown' },
  CaLc: { roof: 'red' },
  'CamC.2': { roof: 'redBrown' },
  CaCs: { roof: 'felt' },
  Caxr: { roof: 'red' },
  Can1: { roof: 'red' },
  '1f95J': { roof: 'red' },
  '1f95K': { roof: 'felt' },
  Can2: { roof: 'redBrown' },
  'CaKn.1': { roof: 'redBrown' },
  'CaKn.2': { roof: 'redBrown' },
  Can3: { roof: 'brown' },
  CaBW: { roof: 'redBrown' },
  CaLk: { roof: 'brown' },
  'CauQ.2': { roof: 'darkBrown' },
  'Caud.1': { roof: 'darkBrown' },
  'CauQ.1': { roof: 'darkBrown', skylights: 3 },
  '1f95N': { roof: 'redBrown' },
  'Caud.2': { roof: 'darkBrown' },
  CaK6: { roof: 'red' },
  'Cauh.2': { roof: 'redBrown' },
  'Cauh.1': { roof: 'redBrown', skylights: 2 },
  // brick double garage, flat dark roof
  LYdd: {
    roof: 'felt',
    style: 'brickGarage',
    kind: 'garage',
    wall: 'brick',
    trim: 'dark',
  },
  Cawl: { roof: 'redBrown' },
  CaK5: { roof: 'felt' },
  'CarN.1': { roof: 'brown', pv: true },
  'CarN.2': { roof: 'brown' },
  'CarN.3': { roof: 'brown' },
  // cream house, a stout chimney on its ridge (t0-32, t0-33)
  'Cawn.1': {
    roof: 'orangeRed',
    wall: 'cream',
    stacks: [[-433.35, 1302.4, 65.3, 0.85, 0.75, 1.42]],
    stack: 'brown',
  },
  'Cawn.2': { roof: 'orangeRed' },
  'Cawn.3': { roof: 'orangeRed' },
  CaIj: { roof: 'brown' },
  'CaK8.2': { roof: 'orange' },
  'CayU.1': { roof: 'orange' },
  'CayU.2': { roof: 'orange' },
  // small white house, loft door in the gable
  CaAY: { roof: 'darkBrown', style: 'loftHouse', wall: 'cream', trim: 'dark' },
  'CaK8.1': { roof: 'orange' },
  CaJq: { roof: 'redBrown' },
  'Caoz.2': { roof: 'redBrown' },
  'Caoz.1': { roof: 'redBrown' },
  Caus: { roof: 'anthracite', pv: true },
  CaCD: { roof: 'anthracite' },
  CaLu: { roof: 'sheetGrey', pv: true },
  '1f95P': { roof: 'sheetGrey', pv: true },
  'CaCw.1': { roof: 'felt', skylights: 2 },
  // white gable with one wide window up in it, dark brick under the low eaves along the road, brown verges on purlin
  // ends (t0-37.5 to t0-38.5); the skylights are on the valley side (state aerial)
  CaBj: {
    roof: 'roseBrown',
    style: 'gableHouse',
    skylights: 2,
    skyAt: 'far',
    wall: 'white',
    trim: 'timber',
    stacks: [[-441.56, 1133.71, 73.8, 1, 0.9, -1.63]],
    stack: 'slate',
  },
  // the carport behind it, bright red (t0-39)
  '1k27K': { roof: 'brightRed' },
  '19RYA': { roof: 'red' },
  Cav9: { roof: 'sheetGrey' },
  Cark: { roof: 'redBrown' },
  CaqF: { roof: 'anthracite' },
  CaJX: { roof: 'redBrown' },
  Caw6: { roof: 'redBrown' },
  CasH: { roof: 'sheetGrey' },
  ZKzq: { roof: 'felt' },
  'CaBi.1': { roof: 'orangeRed', skylights: 2 },
  'CaBi.2': { roof: 'orangeRed' },
  CaAW: { roof: 'slateGrey' },
  // white double house: half-hipped gables, a wide shed dormer on each side with clay-red side walls (t0-52.5, t0-54)
  'Carj.1': {
    roof: 'orange',
    wall: 'white',
    style: 'doubleHouse',
    eaves: 0.72,
    cheeks: 'clay',
    trim: 'clay',
  },
  'Carj.2': { roof: 'orange' },
  // football clubhouse
  'LYfN.1': { roof: 'red', style: 'clubhouse', wall: 'white', eaves: 0.9 },
  CauJ: { roof: 'sheetGrey' },
  '19RYD.1': { roof: 'red' },
  '19RYD.2': { roof: 'red' },
  'CasY.2': { roof: 'red' },
  'CasY.1': { roof: 'red' },
  CasX: { roof: 'redPink' },
  CasW: { roof: 'red' },
  '1k27P': { roof: 'sheetGrey', skylights: 1 },
  CaAx: { roof: 'orangeRed' },
  CaAv: { roof: 'anthracite', skylights: 2 },
  // an old timber barn hard by the road, its boards gone grey (t0-59)
  A74z: {
    roof: 'weathered',
    style: 'barn',
    wall: 'weathered',
    kind: 'shed',
    trim: 'dark',
    eaves: 0.8,
  },
  CaAu: { roof: 'sheetGrey' },
  'CaAA.1': { roof: 'anthracite', pv: true },
  CavI: { roof: 'anthracite' },
  'CavK.1': { roof: 'brown' },
  'CavK.2': { roof: 'brown' },
  A74Y: { roof: 'felt', pv: true },
  // long mint clubhouse with murals and a target
  'Cape.1': {
    roof: 'orangeSheet',
    style: 'rifleClub',
    trim: 'clay',
    stack: 'clay',
    eaves: 0.9,
  },
  'CarA.2': { roof: 'sheetGrey' },
  'CarA.1': { roof: 'sheetGrey' },
  Caun: { roof: 'anthracite' },
  // (a little utility hut by the chicane)
  '14zAC': { kind: 'shed', wall: 'grey', roof: 'felt', flat: 1.6 },
  // (the state model's 21 m is the tree over it)
  '1k27J': { kind: 'shed', flat: 2.7 },
};
