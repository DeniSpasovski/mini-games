/**
 * How each surveyed building at the Kew Gardens end looks (one record per building, by its city BIN): the walls,
 * windows, trim and roof details seen in the drive video (opposite lane 0:36-1:20), the 2024 state aerial photo and openly
 * licensed street photos (Wikimedia Commons, KartaView), by eye.
 * The shapes (walls and roofs) are the city's 3-D building model (kew-shapes.json); this file adds what the survey has
 * not got. Faces are picked by the compass bearing they face (0 = north, 90 = east).
 */

/** Apartment blocks, towers and offices: the city model's walls with windows cut in. */
export interface BlockStyle {
  type: 'block';
  /** Raise (+) / lower (-) the whole building (m): where the survey's ground or roofs disagree with the lidar. */
  lift?: number;
  /** Top of the walls (m over the ground), where the survey has them higher than the laser scan. */
  cut?: number;
  /** Wall finish: face brick (tinted), painted render, or a glass curtain wall. */
  wall: 'brick' | 'render' | 'glass';
  /** Brick / render / glass colour. */
  tint: string;
  /** Glass curtain walls: the lighter panes on the faces of these bearings (deg, +-12), no wider than `maxWidth` m. */
  light?: {
    bearings: number[];
    tint: string;
    maxWidth?: number;
    stripe?: string;
    /** Where the band steps in lower down: the wall at world (x, z) is dark below this height. */
    steps?: [number, number, number][];
    /** The lobby: dark glass up to this height. */
    lobby?: number;
    /** Glass boxes standing `out` m proud over the entrance, on the band's walls within `r` m of world (x, z). */
    canopy?: {
      at: [number, number];
      r: number;
      from: number;
      to: number;
      out: number;
    }[];
  };
  /** Glass curtain walls: every other row of panes (half a storey each) in this lighter glass. */
  rows?: string;
  /** Glass curtain walls: the mullion grid colour (default `frame`). */
  mullion?: string;
  /** Ground floor height (m) and the typical floor above it. */
  ground: number;
  floor: number;
  /** Window: width, height, sill above the floor line, bay pitch; `pair` windows per bay (0.3 m pier between). */
  win: { w: number; h: number; sill: number; bay: number; pair?: number };
  /** Window frames (double-hung sashes) and the glass. */
  frame: string;
  /** Stone sills under the windows. */
  sill?: string;
  /** A brick soldier course / stone lintel over the windows. */
  lintel?: string;
  /** Stone string courses (heights above ground, m). */
  bands?: { at: number[]; color: string };
  /** Projecting cornice under the parapet coping. */
  cornice?: string;
  /** Parapet coping. */
  coping: string;
  /** Share of windows with an air conditioner in the lower sash. */
  ac?: number;
  /** Steel fire escapes: the face (bearing) and where along it (0..1 of the face). */
  fire?: {
    face: number;
    at: number[];
    /** Only on the walls whose middle lies within `near[2]` m of world (x, z). */
    near?: [number, number, number];
  }[];
  /**
   * Stacked balconies (slab + railing) on the faces of these bearings, from floor `from` up: across the whole face, or
   * stacks `width` m wide centred at `at` (0..1 of the face).
   */
  balconies?: {
    faces: number[];
    from: number;
    rail: string;
    at?: number[];
    width?: number;
  };
  /** Stone base over the ground floor (walls standing on the ground). */
  plinth?: string;
  /** The top of the walls, from `from` m up, in another brick. */
  upper?: { from: number; tint: string };
  /** Flat roof colour (tar / white coating). */
  roof: string;
  /** Pitched (hipped) roofs instead of flat ones: the eaves `rise` m under the survey height, slate / shingle colour. */
  hip?: {
    rise: number;
    tiles: string;
    /** A white pediment on the wing's end within 6 m of world (x, z). */
    gable?: [number, number];
  };
  /** Piers (flat pilasters) between every window bay. */
  piers?: { width: number; color: string };
  /** A lantern cupola on the roof over world (x, z). */
  cupola?: { x: number; z: number; color: string; roof: string };
  /** Window frame width (m, default 0.055). */
  frameWidth?: number;
  /** Sliding windows, two panes side by side: what each pane shows (sky, blinds), one picked per pane. */
  panes?: string[];
  /** A strip of lighter brick `h` m high over each row of windows. */
  stripe?: { h: number; color: string };
  /** Widths of the windows in turn along a wall (m, default `win.w`); under 0.7 m a small high bathroom window. */
  widths?: number[];
  /** Sill of the lowest row over the ground (m, default `win.sill`, at least 1). */
  firstSill?: number;
  /** Stone surrounds with a keystone round the wide windows of these rows (0 = the ground floor). */
  surround?: { rows: number[]; color: string };
  /** A steep skirt of roof tiles over the top `h` m of the walls, under a flat roof. */
  skirt?: { h: number; tiles: string };
  /**
   * Stretches of a wall in another finish, between two world points on it and from `low` m up (to the skirt / parapet):
   * half-timbering (white render between dark posts and rails at the windows) or plain white terracotta.
   */
  zones?: {
    from: [number, number];
    to: [number, number];
    low: number;
    timber?: string;
    color: string;
  }[];
  /** Blank wall over the top row of windows (m, default 0.5). */
  attic?: number;
  /** Windows as one unbroken ribbon a floor (`win.bay` = its posts), ending this far from the ends of long faces (m). */
  ribbon?: number;
  /** The parapet's height all round (m), where the survey has part of it up to 4.5 m lower. */
  parapet?: number;
  /** Round openings at world (x, z), `y` m up, in the face of this bearing. */
  rounds?: { at: [number, number]; y: number; face: number }[];
  /** No windows. */
  blind?: boolean;
  /**
   * The street front as layers, bottom to top, on walls standing on the ground (no windows cut behind them): a glazed
   * shop front, brick (`slits` = dark grooves every so many m) or a stone / metal band standing `out` m proud. The last
   * one may go to the top of the wall (no `to`).
   */
  front?: {
    from: number;
    to?: number;
    of: 'glass' | 'brick' | 'band';
    color: string;
    out?: number;
    slits?: number;
    /** Columns every so many m standing on the layer, and blind round-headed arches between them. */
    columns?: { every: number; width: number; color: string; arch?: boolean };
  }[];
  /** Glass fins on the roof edge: a quarter arch, `top` m high at world `from`, down to 0.38 of it at `to`, on legs from
   *  the roof line (`base` m). */
  fins?: {
    from: [number, number];
    to: [number, number];
    base: number;
    top: number;
  }[];
  /** Phone antennas on the roof edge: `n` panels from world (x, z) to (x, z). */
  antennas?: { from: [number, number]; to: [number, number]; n: number }[];
  /** Far off the road: windows as panes on the wall face (no holes, reveals or trim). */
  far?: boolean;
  /**
   * Parts with their own windows / trim: walls whose top is at least `minTop` (at most `maxTop`) m and, with `near`, whose middle lies
   * within `near[2]` m of world (`near[0]`, `near[1]`) (first match).
   */
  parts?: {
    minTop: number;
    maxTop?: number;
    near?: [number, number, number];
    style: Partial<BlockStyle>;
  }[];
}

/** Tudor houses (tudor-houses.ts): of a pair under one roof the lower BIN's colours count. */
export interface HouseStyle {
  type: 'house';
  lift?: number;
  /** Ground floor brick colour. */
  brick: string;
  stucco: string;
  /** Roof tiles. */
  tiles: string;
  /** The bearing its front faces (the street side). */
  front: number;
  /** A house of the Burns Street row with a gable through its roof. */
  gabled?: boolean;
}

/** A house of a pair on 82nd Avenue (row-houses.ts `buildRow`). */
export interface RowHouseStyle {
  type: 'row';
  lift?: number;
  brick: string;
  /** Side of the party wall seen from the street: the porch, door and gable sit beside it. */
  party: 'left' | 'right';
  /** The gable's face. */
  gable: 'brick' | 'cream' | 'white';
  tiles: string;
  door: string;
  /** Awning over the outer upstairs window. */
  awning?: string;
  /** Half of the chimney on the party wall. */
  chimney?: boolean;
}

/** A shop front at the row's west end (row-houses.ts `buildShop`). */
export interface ShopRowStyle {
  type: 'shop';
  lift?: number;
  brick: string;
  sign: string;
  /** Roller shutter colour; without one the front is glazed. */
  shutter?: string;
  awning?: string;
}

export type KewStyle = BlockStyle | HouseStyle | RowHouseStyle | ShopRowStyle;

// Prewar six-storey blocks (1923-1932) along Union Tpke and Austin St: liver / red-brown brick, white double-hung
// sashes, limestone sills and string courses, air conditioners, black steel fire escapes (frames t1-06 .. t1-10).
const PREWAR: BlockStyle = {
  type: 'block',
  wall: 'brick',
  tint: '#a0837a',
  ground: 3.6,
  floor: 3.05,
  win: { w: 0.85, h: 1.6, sill: 0.8, bay: 2.9, pair: 2 },
  frame: '#ece9e2',
  sill: '#cfc6b4',
  lintel: '#86685e',
  bands: { at: [3.3], color: '#cbbfa9' },
  cornice: '#bdb3a2',
  coping: '#b7ad9c',
  ac: 0.22,
  roof: '#9a9792',
};

// Four-storey walk-ups (C1) of the same years: the same brick and trim, lower.
const WALKUP: BlockStyle = { ...PREWAR, tint: '#b3a592', ground: 3.4 };

// Half-timbering: painted render between brown posts.
const TIMBER = { timber: '#665a50', color: '#dfddd6' };

const AUSTIN_WALKUP: BlockStyle = {
  ...PREWAR,
  tint: '#75665f',
  ground: 2.2,
  floor: 3.15,
  // (the basement's row is behind the hedge)
  firstSill: 30,
  win: { w: 0.95, h: 1.65, sill: 0.8, bay: 2 },
  widths: [0.95, 0.6, 0.6, 1.6],
  frame: '#57493f',
  sill: '#5f483f',
  lintel: undefined,
  bands: { at: [2, 11.9], color: '#aca18c' },
  cornice: undefined,
  coping: '#6a5850',
  ac: 0.15,
};

// The two 20-storey tan brick towers of 1973-74 (118-17 / 118-18 Union Tpke): plain ends with a few columns of
// small windows and a fine line at each floor, balcony stacks with pale rails at both ends of the long sides, the
// machine room on top (openly licensed photo of 118-17 from Queens Blvd, frames t1-03 .. t1-06).
const TOWER: BlockStyle = {
  type: 'block',
  wall: 'brick',
  tint: '#ae9f8a',
  ground: 4,
  floor: 2.75,
  win: { w: 1.05, h: 1.35, sill: 0.75, bay: 4.6 },
  frame: '#d9d8d2',
  stripe: { h: 0.12, color: '#8f826d' },
  coping: '#cfccc4',
  ac: 0.08,
  roof: '#77756f',
  balconies: {
    faces: [145, 325],
    from: 2,
    rail: '#c9cfd2',
    at: [0.12, 0.88],
    width: 4.2,
  },
};

// Kew Gardens' Tudor houses on Union Tpke and Markwood Pl (1920-25): brick ground floor, stucco and dark timber
// upstairs, steep clay tile roofs with a timbered gable to the street (aerial photo, frames t1-12 .. t1-20).
const TUDOR: HouseStyle = {
  type: 'house',
  brick: '#86695a',
  stucco: '#e9e4d9',
  tiles: '#a05f4e',
  front: 135,
};

// The tower of Boulevard Towers: brown brick with a lighter stripe over each row of windows.
const STRIPED: Partial<BlockStyle> = {
  tint: '#847665',
  stripe: { h: 0.8, color: '#a39781' },
  ground: 9.3,
  floor: 2.62,
  win: { w: 1.6, h: 1.25, sill: 0.35, bay: 3.1 },
  frameWidth: 0.15,
  panes: ['#6b7278', '#7c8387', '#596168', '#3d444b'],
  ac: 0,
  front: undefined,
};

// The Kew-Forest School's hall: brick bays between white pilasters under a white entablature and a row of high windows;
// three blind arches on the end.
const PILASTERS = { width: 0.75, color: '#f1efe8' };
const HALL_BRICK = '#6b5049';
const HALL: Partial<BlockStyle> = {
  wall: 'render',
  tint: '#f1efe8',
  ground: 8.2,
  floor: 3,
  win: { w: 1.25, h: 1.7, sill: 0.2, bay: 7, pair: 4 },
  front: [
    {
      from: 0,
      to: 4.2,
      of: 'brick',
      color: HALL_BRICK,
      columns: { every: 7, ...PILASTERS },
    },
    {
      from: 4.2,
      to: 6.3,
      of: 'glass',
      color: '#727a84',
      columns: { every: 7, ...PILASTERS },
    },
    { from: 6.3, to: 7.3, of: 'band', color: '#f4f2ec', out: 0.35 },
    {
      from: 7.3,
      to: 8.2,
      of: 'brick',
      color: HALL_BRICK,
      columns: { every: 7, ...PILASTERS },
    },
  ],
};
const HALL_END: Partial<BlockStyle> = {
  ...HALL,
  blind: true,
  front: [
    {
      from: 0,
      to: 6.3,
      of: 'brick',
      color: HALL_BRICK,
      columns: { every: 5.6, ...PILASTERS, arch: true },
    },
    { from: 6.3, to: 7.3, of: 'band', color: '#f4f2ec', out: 0.35 },
  ],
};

// Tan concrete office slabs: long dark ribbon windows between deep spandrels (frames t0-27 .. t0-31).
const RIBBON: BlockStyle = {
  type: 'block',
  wall: 'render',
  tint: '#ccb995',
  ground: 5,
  floor: 3.5,
  win: { w: 2.85, h: 1.45, sill: 1.0, bay: 3.0 },
  frame: '#2b2a28',
  coping: '#d6c9ab',
  roof: '#8f8c85',
  far: true,
};

// Tall buff brick towers far off the road: punched windows in pairs.
const FAR_TOWER: BlockStyle = {
  type: 'block',
  wall: 'brick',
  tint: '#c9ad88',
  ground: 4.5,
  floor: 2.8,
  win: { w: 1.2, h: 1.4, sill: 0.8, bay: 3.2, pair: 2 },
  frame: '#3a3936',
  coping: '#d8cfbe',
  roof: '#85837e',
  far: true,
};

// Two-storey brick row houses: white sashes, a soldier course over the windows, a light flat roof.
const ROW: BlockStyle = {
  type: 'block',
  wall: 'brick',
  tint: '#9b6e5d',
  ground: 3.1,
  floor: 2.9,
  win: { w: 0.9, h: 1.45, sill: 0.85, bay: 2.3 },
  frame: '#eeebe4',
  sill: '#cfc6b4',
  lintel: '#7d5a4d',
  coping: '#c9c2b5',
  ac: 0.15,
  roof: '#d4d1ca',
};

const PAIR: RowHouseStyle = {
  type: 'row',
  brick: '#98675a',
  party: 'right',
  gable: 'brick',
  tiles: '#9a5f4c',
  door: '#7a4a2c',
};
const ORANGE = '#b87c50';
const SHOP: ShopRowStyle = { type: 'shop', brick: '#8a5546', sign: '#55504a' };
const WHITE_SIGN = '#e6e3dc';

export const KEW_STYLES: Record<number, KewStyle> = {
  // 118-17 Union Tpke
  4079634: TOWER,
  // 118-18 Union Tpke: its twin across the parkway, pale floor lines and dark balconies (same photo set)
  4079667: {
    ...TOWER,
    stripe: { h: 0.14, color: '#cfc4ae' },
    balconies: { ...TOWER.balconies!, rail: '#4a4441' },
  },
  // 80-02 Kew Gardens Rd (80-02 Queens Blvd): glass office tower of 1989: rows of near-black panels and lighter grey
  // glass in turn, a band of that lighter glass stepping down its east corner (frames t0-36 .. t0-47)
  4312089: {
    type: 'block',
    wall: 'glass',
    tint: '#b09a98',
    rows: '#656a68',
    light: {
      bearings: [20, 75, 200, 260],
      tint: '#656a68',
      maxWidth: 4,
      stripe: '#2c3135',
      steps: [
        // the entrance corner (photo)
        [2708.5, -1746.6, 37],
        [2699, -1757.4, 37],
        [2706.5, -1748.8, 25],
        [2699.6, -1756.1, 25],
      ],
      lobby: 5.3,
      canopy: [
        { at: [2703.6, -1752.5], r: 5.2, from: 9.2, to: 13.2, out: 0.6 },
        { at: [2703.6, -1752.5], r: 9.5, from: 5.3, to: 9.2, out: 1.2 },
      ],
    },
    fins: [
      { from: [2709.4, -1744.5], to: [2711.2, -1736.9], base: 51, top: 57.6 },
      { from: [2696, -1758.9], to: [2688.4, -1762.1], base: 51, top: 57.6 },
    ],
    // the low white annexe on the parkway side
    parts: [
      {
        minTop: 0,
        maxTop: 9,
        near: [2640, -1748, 17],
        style: { wall: 'render', tint: '#d9d8d2', blind: true },
      },
    ],
    mullion: '#6e7680',
    ground: 4.5,
    floor: 3.9,
    win: { w: 1.5, h: 3.9, sill: 0, bay: 1.5 },
    frame: '#20262e',
    coping: '#b9bcc0',
    roof: '#8d8b86',
  },
  // 78-14 Austin St (1932): six storeys of dark liver brick, a fine string course under the roof, fire escapes on the
  // parkway side (openly licensed photo from Queens Blvd)
  4079633: {
    ...PREWAR,
    tint: '#82706b',
    cornice: undefined,
    coping: '#8f857b',
    bands: { at: [3.3, 21.8], color: '#a99d8d' },
    fire: [{ face: 140, at: [0.3, 0.75] }],
  },
  // 117-14 Union Tpke (1923): six storeys of red-brown brick under green tiles, half-timbered at the Park Ln corner and
  // over the upper floors, a white terracotta strip up the Union Tpke front, brown sashes, fire escapes in the recesses
  // (openly licensed street photos from Union Tpke, 2018; the sides away from Union Tpke and Park Ln are guessed)
  4079199: {
    ...PREWAR,
    tint: '#83726a',
    ground: 3.7,
    floor: 3.3,
    win: { w: 1, h: 1.7, sill: 0.8, bay: 2.3 },
    widths: [1.9, 0.95, 0.95],
    frame: '#6b5d52',
    sill: '#7a5c50',
    bands: { at: [3.5], color: '#5f5049' },
    cornice: undefined,
    coping: '#4d5f57',
    skirt: { h: 2.4, tiles: '#4b5f55' },
    zones: [
      // the Park Ln corner, both sides
      { from: [2311, -1519.9], to: [2314.6, -1515.7], low: 3.7, ...TIMBER },
      { from: [2311, -1519.9], to: [2315.8, -1523.4], low: 3.7, ...TIMBER },
      // upper floors on Park Ln and at the east end of the front
      { from: [2318, -1511.7], to: [2333.3, -1493.8], low: 10.3, ...TIMBER },
      { from: [2344.9, -1544.7], to: [2353.4, -1550.9], low: 13.6, ...TIMBER },
      // the white strip
      {
        from: [2340.8, -1541.8],
        to: [2344.9, -1544.7],
        low: 0,
        color: '#dcdad4',
      },
    ],
    fire: [
      { face: 230, at: [0.175], near: [2326, -1502, 20] },
      { face: 324, at: [0.15], near: [2337, -1539, 20] },
    ],
  },
  // 80-15 Grenfell St (1930): dark red-brown brick over a red painted base, cream stone surrounds round the first floor's
  // windows, wide and narrow sashes in turn, a skirt of red clay tiles, fire escapes (same photos; the rear is guessed)
  4079666: {
    ...PREWAR,
    tint: '#6b5d57',
    ground: 4.2,
    floor: 2.85,
    firstSill: 2.5,
    win: { w: 1, h: 1.55, sill: 0.85, bay: 2.2 },
    widths: [1, 1.5, 0.55],
    frame: '#57493f',
    sill: '#8d7f70',
    lintel: undefined,
    surround: { rows: [1], color: '#d3c9b2' },
    bands: { at: [6.95], color: '#665049' },
    cornice: undefined,
    coping: '#5a4a42',
    skirt: { h: 1.4, tiles: '#96604a' },
    front: [
      { from: 0, to: 1.95, of: 'band', color: '#5d2e2d', out: 0.06 },
      { from: 1.95, to: 2.12, of: 'band', color: '#cfc4ac', out: 0.1 },
    ],
    fire: [
      { face: 230, at: [0.15], near: [2396, -1566, 16] },
      { face: 230, at: [0.5], near: [2415, -1590, 4] },
    ],
  },
  // 119-40 Union Tpke (1926): six storeys of dark red-brown brick at the parkway, a broad cream course under the top
  // floor, which is of lighter grey brick, fine ones under the parapet and over the ground floor, the parapet painted
  // red, three fire escapes on the parkway side and one on the Queens Blvd side (openly licensed photo from the overpass)
  4080004: {
    ...PREWAR,
    tint: '#6c554d',
    win: { w: 0.95, h: 1.7, sill: 0.75, bay: 3.1 },
    frame: '#8b8780',
    sill: '#5d4a43',
    lintel: undefined,
    upper: { from: 15.9, tint: '#807c79' },
    bands: { at: [3.4, 15.5, 15.7, 15.9, 19.3], color: '#c9c1b0' },
    cornice: '#7d4134',
    coping: '#7d4134',
    fire: [
      { face: 320, at: [0.2, 0.5, 0.8] },
      { face: 50, at: [0.3] },
    ],
  },
  // 119-14 / 119-20 Union Tpke (1923-26): four-storey walk-ups, the eastern one pale grey-green stucco, the western one
  // taupe brick (same photo; openings guessed)
  4080002: {
    ...WALKUP,
    tint: '#95887b',
    lift: -0.6,
    fire: [{ face: 320, at: [0.5] }],
  },
  4080003: {
    ...WALKUP,
    wall: 'render',
    tint: '#b7b3a1',
    fire: [{ face: 320, at: [0.5] }],
  },
  // 80-04 Austin St (1930): two wings of three storeys over a basement, dark red-brown brick with brown sashes, a cream
  // water table and a stone moulding under a tall brick parapet, one fire escape (same photos; the rear wing is guessed)
  4434543: {
    ...AUSTIN_WALKUP,
    fire: [{ face: 230, at: [0.5], near: [2467.5, -1622.5, 6] }],
  },
  4434541: AUSTIN_WALKUP,
  // Boulevard Towers by the tunnel portal (no lot record): a ten-storey tower of two browns of brick in stripes with
  // single dark-framed windows, over a podium (shop front, dark brick, cream band), and a lower office wing with rows of
  // narrow windows over a blank base. Seen from the south-east (openly licensed photos); the sides away from the road
  // are guessed.
  4312087: {
    type: 'block',
    wall: 'brick',
    tint: '#655948',
    ground: 3.4,
    floor: 3.0,
    win: { w: 1, h: 1.5, sill: 0.8, bay: 3 },
    frame: '#2b2927',
    coping: '#b9b2a4',
    roof: '#8a8884',
    front: [
      { from: 0.3, to: 2.9, of: 'glass', color: '#6a7078' },
      { from: 2.9, to: 3.45, of: 'band', color: '#8f8270', out: 0.5 },
      { from: 3.45, to: 7.5, of: 'brick', color: '#655948', slits: 4.4 },
      { from: 7.5, of: 'band', color: '#918b7e', out: 0.3 },
    ],
    antennas: [
      { from: [2629.6, -1806.2], to: [2632.6, -1808.3], n: 4 },
      { from: [2618.8, -1798.6], to: [2624, -1802.2], n: 5 },
    ],
    parts: [
      // the blank bay at the north-east corner
      {
        minTop: 25,
        near: [2634, -1815.4, 2.5],
        style: { ...STRIPED, blind: true },
      },
      { minTop: 25, style: STRIPED },
      {
        minTop: 12,
        style: {
          tint: '#948875',
          ground: 6,
          floor: 3.9,
          win: { w: 0.75, h: 2.2, sill: 0.7, bay: 1.85 },
          front: [
            { from: 0, to: 5.4, of: 'brick', color: '#655948', slits: 3.7 },
          ],
        },
      },
    ],
  },
  // 119-17 Union Tpke (Kew-Forest School) on the cut's north rim: one-storey classrooms of brick with tall white
  // windows under grey slate hips, a two-storey brick wing at the west end under a white cupola, the hall at the east
  // end (openly licensed photos from Union Tpke, aerial photo; the north sides are guessed)
  4079979: {
    type: 'block',
    wall: 'brick',
    tint: '#80594d',
    ground: 4.0,
    floor: 3.9,
    win: { w: 1.35, h: 2.5, sill: 0.8, bay: 2.3 },
    frame: '#f2f0ea',
    sill: '#e4e1d8',
    lintel: '#e4e1d8',
    frameWidth: 0.12,
    coping: '#f4f2ec',
    roof: '#7d8085',
    hip: { rise: 2.6, tiles: '#80848a', gable: [2556.6, -1760.2] },
    cupola: { x: 2481.2, z: -1705.1, color: '#f6f5f0', roof: '#6f7378' },
    parts: [
      {
        minTop: 10.5,
        near: [2556.6, -1760.2, 2.5],
        style: HALL_END,
      },
      { minTop: 10.5, near: [2541, -1752, 24], style: HALL },
      {
        minTop: 0,
        near: [2481, -1705, 14],
        style: {
          win: { w: 1.1, h: 1.9, sill: 0.9, bay: 2.6 },
        },
      },
    ],
  },
  // 112-09 (118-35) Queens Blvd (1983): office tower of tan precast concrete, an unbroken ribbon of dark glass at each
  // floor, a tall blank top with a round opening at each end of the long face (openly licensed photo from Queens Blvd;
  // the sides away from it are guessed)
  4052811: {
    type: 'block',
    wall: 'render',
    tint: '#beb09a',
    ground: 4.5,
    floor: 3.6,
    win: { w: 1.5, h: 1.5, sill: 0.9, bay: 1.6 },
    ribbon: 4.5,
    parapet: 71.2,
    frame: '#2c2b2a',
    coping: '#c8baa2',
    roof: '#85837e',
    parts: [{ minTop: 60, style: { attic: 7 } }],
    rounds: [
      { at: [2726.9, -1883.9], y: 66.4, face: 136 },
      { at: [2758.9, -1915.6], y: 66.4, face: 136 },
    ],
  },
  // 118-01 (118-29) Queens Blvd (1963): office block at the Union Tpke corner, pale grey with a ribbon of white-framed
  // windows at each floor, a machine room on the white roof (openly licensed photo, aerial photo)
  4052809: {
    type: 'block',
    lift: -0.6,
    wall: 'render',
    tint: '#c3c1ba',
    ground: 4.8,
    floor: 3.9,
    win: { w: 1.5, h: 1.7, sill: 1.0, bay: 1.75 },
    ribbon: 1.5,
    frame: '#e6e6e2',
    coping: '#d9d7d0',
    roof: '#c9c7c1',
  },
  // 78-11 Kew Forest Ln (1920): four-storey walk-up on the cut's north rim
  4079999: { ...WALKUP, tint: '#a3887a', fire: [{ face: 140, at: [0.5] }] },
  // Queens Borough Hall, 120-55 Queens Blvd (1940): long four-storey wings of red-brown brick with limestone trim,
  // rows of white sashes, tar roofs with plant rooms (aerial photo, frames t0-27 .. t0-35)
  4052812: {
    type: 'block',
    wall: 'brick',
    tint: '#94604f',
    ground: 4.4,
    floor: 4.0,
    win: { w: 1.3, h: 2.1, sill: 0.9, bay: 3.0 },
    frame: '#ece9e2',
    sill: '#d9d1bf',
    lintel: '#d9d1bf',
    bands: { at: [4.2], color: '#d8d0bd' },
    cornice: '#d6cfbf',
    coping: '#cfc8b8',
    plinth: '#d3cbb9',
    roof: '#434447',
  },
  // 120-10 Queens Blvd (1923): five-storey brick apartment house over a row of one-storey shops, white roofs
  4080149: {
    type: 'block',
    wall: 'render',
    tint: '#d3cbbd',
    ground: 4.0,
    floor: 3.6,
    win: { w: 2.6, h: 2.3, sill: 0.5, bay: 3.3 },
    frame: '#3b3c3e',
    coping: '#c9c3b6',
    roof: '#cbc8c1',
    parts: [{ minTop: 10, style: { ...WALKUP, tint: '#a07f70' } }],
  },
  // 119-66 80 Rd (1929): four-storey walk-up, white roof
  4080025: { ...WALKUP, tint: '#a8826f', roof: '#cfccc5' },
  // Past the finish, 300 - 450 m off the road (frames t0-27 .. t0-35, aerial photo): the tan court buildings by
  // 126 St with long dark ribbon windows and a curved front, and the tall towers south of Queens Blvd
  4206522: { ...RIBBON },
  4458617: { ...RIBBON, tint: '#c6b08c' },
  4080169: { ...FAR_TOWER, tint: '#cdb894' },
  4533202: { ...FAR_TOWER, tint: '#c2a987', floor: 2.9 },
  4206486: { ...FAR_TOWER, tint: '#bf9f7e' },
  4206485: { ...FAR_TOWER, tint: '#b8987a' },
  4080168: { ...WALKUP, tint: '#a5836f', roof: '#bdbab3', far: true },
  4080160: {
    ...WALKUP,
    wall: 'render',
    tint: '#cfc9bc',
    roof: '#9a9893',
    ac: 0,
    far: true,
  },
  // East of the finish (aerial photo): two staggered red-brown brick apartment blocks with white roofs, and the
  // two-storey brick school by the expressway under brown hipped roofs
  4206529: {
    ...FAR_TOWER,
    tint: '#8f5f4f',
    roof: '#d6d4ce',
    win: { w: 1.2, h: 1.4, sill: 0.8, bay: 3.0 },
  },
  4206530: {
    ...FAR_TOWER,
    tint: '#94634f',
    roof: '#d6d4ce',
    win: { w: 1.2, h: 1.4, sill: 0.8, bay: 3.0 },
  },
  4314908: {
    ...WALKUP,
    tint: '#9c6a58',
    lift: -2.5,
    ac: 0,
    far: true,
    hip: { rise: 3, tiles: '#6f5b4f' },
  },
  // Multi-storey car park by the finish (rank 33): bare concrete decks with long open bays, solar panels on top
  4206524: {
    ...RIBBON,
    tint: '#bab6ad',
    win: { w: 2.85, h: 1.7, sill: 0.9, bay: 3.0 },
    floor: 3.1,
    ground: 3.4,
    roof: '#4f5866',
  },
  // 118-18 / 118-20 Queens Blvd (1931): low brick shop buildings by the portal, tar roofs
  4079997: {
    type: 'block',
    wall: 'brick',
    tint: '#a3735f',
    ground: 4.2,
    floor: 3.4,
    win: { w: 2.4, h: 2.2, sill: 0.6, bay: 3.2 },
    frame: '#3b3c3e',
    sill: '#cfc6b4',
    cornice: '#bdb3a2',
    coping: '#b7ad9c',
    roof: '#55575b',
  },
  4079998: {
    type: 'block',
    wall: 'brick',
    tint: '#9b6c5a',
    ground: 4.2,
    floor: 3.4,
    win: { w: 2.4, h: 2.2, sill: 0.6, bay: 3.2 },
    frame: '#3b3c3e',
    sill: '#cfc6b4',
    cornice: '#bdb3a2',
    coping: '#b7ad9c',
    roof: '#55575b',
  },
  4079996: {
    type: 'block',
    wall: 'brick',
    tint: '#a87a64',
    ground: 4.2,
    floor: 3.4,
    win: { w: 2.4, h: 2.2, sill: 0.6, bay: 3.2 },
    frame: '#3b3c3e',
    sill: '#cfc6b4',
    cornice: '#bdb3a2',
    coping: '#b7ad9c',
    roof: '#55575b',
  },
  4079995: {
    type: 'block',
    wall: 'brick',
    tint: '#9f705d',
    ground: 4.2,
    floor: 3.4,
    win: { w: 2.4, h: 2.2, sill: 0.6, bay: 3.2 },
    frame: '#3b3c3e',
    sill: '#cfc6b4',
    cornice: '#bdb3a2',
    coping: '#b7ad9c',
    roof: '#55575b',
  },
  // 77-54 Austin St: a six-storey prewar block over the cut; 80-04 Austin St's third wing
  4079660: { ...PREWAR, tint: '#97786b' },
  4434542: { ...WALKUP, tint: '#a08a7a' },
  // More Tudor houses seen from the road: 116-45 Union Tpke, 52 Markwood Pl, 2 Upshaw Rd, 78-18 Burns St's garage
  4079071: { ...TUDOR, tiles: '#a96753' },
  4079192: TUDOR,
  4079181: { ...TUDOR, front: 225 },
  4521557: TUDOR,
  // 412 - 416 Burns St (1935): brick two-family houses
  4079639: { ...TUDOR, front: 225, tiles: '#a96753' },
  4079640: { ...TUDOR, front: 225, gabled: true },
  4079641: { ...TUDOR, front: 225, brick: '#7d6053' },
  // 418 - 422 Burns St (1935): brick two-family houses like 424, tile roofs
  4079636: { ...TUDOR, front: 225 },
  4079637: { ...TUDOR, front: 225, tiles: '#965646' },
  4079638: { ...TUDOR, front: 225, brick: '#7d6053' },
  // 116-23 .. 116-45 Union Tpke (1920-25): the row of Tudor houses at the west end of the stretch
  4079072: TUDOR,
  4079073: { ...TUDOR, brick: '#7d6053' },
  4079074: { ...TUDOR, tiles: '#965646' },
  4079075: TUDOR,
  4079076: { ...TUDOR, tiles: '#a96753' },
  4079077: TUDOR,
  4079078: TUDOR,
  // (the lift is for its solid walls: the house itself stands on the scan's ground)
  4079079: { ...TUDOR, lift: -1.5 },
  // 424 Burns St (1935): a brick two-family house, tile roof
  4079635: { ...TUDOR, front: 225, gabled: true },
  // Tudor houses on the north side of Union Tpke and Markwood Pl
  4079189: TUDOR,
  4079186: { ...TUDOR, tiles: '#965646' },
  4079183: TUDOR,
  4079182: { ...TUDOR, tiles: '#965646' },
  4079190: TUDOR,
  4079070: TUDOR,
  4079188: TUDOR,
  4521553: TUDOR,
  4079187: { ...TUDOR, tiles: '#965646' },
  4079184: TUDOR,
  4079185: TUDOR,
  4079191: { ...TUDOR, front: 225 },
  4079069: { ...TUDOR, tiles: '#a96753' },
  // Mid stretch, beside Cypress Hills Cemetery (stage ~3 000 m): the cemetery's 1931 three-storey mausoleum, pale cast
  // stone walls with tall narrow stained-glass windows between piers, a dark flat roof behind a stone parapet.
  4091324: {
    type: 'block',
    cut: 15.5,
    wall: 'render',
    tint: '#e4dac3',
    ground: 5.5,
    floor: 5.5,
    win: { w: 0.9, h: 3.4, sill: 1.2, bay: 4.2 },
    frame: '#3e3a35',
    sill: '#c9bea4',
    piers: { width: 0.9, color: '#cbbfa2' },
    cornice: '#cdc2a8',
    coping: '#e0d8c5',
    plinth: '#b9ad94',
    roof: '#4b4a47',
  },
  // 89-24 .. 89-46 83 Ave (1920-40, stage ~4 800 m behind the stone wall): two-storey brick row houses in pairs,
  // fronts to the parkway, white-coated flat roofs (2024 aerial photo).
  4094671: { ...ROW, tint: '#9b6e5d' },
  4094672: { ...ROW, tint: '#9b6e5d' },
  4094673: { ...ROW, tint: '#a27a66' },
  4094674: { ...ROW, tint: '#a27a66' },
  4094675: { ...ROW, tint: '#8f6656' },
  4094676: { ...ROW, tint: '#8f6656' },
  4094677: { ...ROW, tint: '#9b6e5d' },
  4094678: { ...ROW, tint: '#9b6e5d' },
  4094679: { ...ROW, tint: '#a27a66' },
  4094680: { ...ROW, tint: '#a27a66' },
  4094681: { ...ROW, tint: '#94705f' },
  // Stage ~1 340 m: the 1949 Parks Department building on Cypress Ave above the parkway, red-brown brick with grey
  // slate hipped roofs (2024 aerial photo).
  4555478: {
    type: 'block',
    wall: 'brick',
    tint: '#9c7465',
    ground: 3.6,
    floor: 3.2,
    win: { w: 1.0, h: 1.5, sill: 0.9, bay: 3.2 },
    frame: '#ebe7de',
    sill: '#cfc6b4',
    coping: '#b9b1a3',
    plinth: '#a59a88',
    roof: '#6d6e70',
    hip: { rise: 2.6, tiles: '#6a6c6f' },
  },
  // Stage ~1 600 m: Congregation Emanu-El's 1931 cemetery chapel on Cypress Hills St, red brick, tall windows between
  // piers, grey slate hipped roofs over the hall and the apse.
  4554843: {
    type: 'block',
    wall: 'brick',
    tint: '#9a5d4b',
    ground: 4.2,
    floor: 3.6,
    win: { w: 1.1, h: 2.6, sill: 1.1, bay: 3.6 },
    frame: '#3f3a35',
    sill: '#d2c8b4',
    piers: { width: 0.7, color: '#8d5443' },
    coping: '#cfc5b2',
    plinth: '#b5a991',
    roof: '#6d6e70',
    hip: { rise: 2.8, tiles: '#707377' },
  },
  // Stage ~4 580 - 4 780 m, left above the wall. 87-55 Myrtle Ave: two-storey brick row houses with flat roofs.
  4094159: { ...ROW, tint: '#9b6e5d' },
  4094160: { ...ROW, tint: '#9b6e5d' },
  4094161: { ...ROW, tint: '#a27a66' },
  4094162: { ...ROW, tint: '#a27a66' },
  // 88-1 to 88-9 82 Ave: shop fronts with flats over them, west to east (street pictures)
  4094606: { ...SHOP, brick: '#85503f', sign: '#3a3d45', awning: '#2f3550' },
  4094605: { ...SHOP, brick: '#8d5543', sign: '#27336b' },
  4094604: { ...SHOP, brick: '#7d5546', sign: WHITE_SIGN, shutter: '#d9b3ad' },
  4094603: { ...SHOP, brick: '#94594a', sign: '#2c5aa8', awning: '#c9c6bd' },
  4094602: { ...SHOP, brick: '#8a5546', sign: '#55504a', shutter: '#b9bcbe' },
  // 88-11 to 88-49 82 Ave: the tile-roofed pairs (west house's party wall on its right, seen from the street)
  4094654: { ...PAIR, party: 'left', gable: 'cream' },
  4094653: { ...PAIR, party: 'right', gable: 'cream', door: '#e8e5dd' },
  4094652: { ...PAIR, party: 'left', gable: 'cream', door: '#2e2623' },
  4094651: { ...PAIR, party: 'right', chimney: true },
  4094650: { ...PAIR, party: 'left', chimney: true, awning: '#cfd3d6' },
  4094649: { ...PAIR, party: 'right', gable: 'white', door: '#5f7560' },
  4094648: { ...PAIR, party: 'left', gable: 'white', tiles: ORANGE },
  4094647: { ...PAIR, party: 'right' },
  4094646: { ...PAIR, party: 'left' },
  4094645: { ...PAIR, party: 'right', gable: 'cream' },
  4094644: { ...PAIR, party: 'left', gable: 'cream' },
  4094643: { ...PAIR, party: 'right', chimney: true },
  4094642: { ...PAIR, party: 'left', chimney: true },
  4094641: { ...PAIR, party: 'right', chimney: true },
  4094640: { ...PAIR, party: 'left', chimney: true, awning: '#d8d6cf' },
  4094639: { ...PAIR, party: 'left' },
};
