import type { PadDef } from '../../shared/types';
import { type Site, toLocal, toWorld } from '../hilltop/site';

/**
 * The hotel by the A2 west of Ilinden (aerial photos, street-level photos): a cream tower with balconies and
 * red-tiled wings, a glazed hall, a pond, bungalows, a small stone church, an old empty pool and the old camp
 * under big trees. World metres (+X east, +Z south). No name or brand of the real one.
 */

type P = [number, number];
type Rect = readonly [number, number, number, number];

export const HOTEL: Site = { x: -3645, z: 795, yaw: 0.125 };
export const NORTH: Site = { x: -3629, z: 763, yaw: 0.17 };

/** Local rectangles [x0, x1, z0, z1] of the hotel's parts (`HOTEL`), solid. */
export const HALL: Rect = [-33, -14, -11.5, 19.5];
export const MID: Rect = [-14, -1, -10, 13];
export const SOUTH_HIP: Rect = [-16, -5.5, 9, 19];
export const TOWER_LEFT: Rect = [8, 15.5, -5, 9];
export const TOWER_RIGHT: Rect = [15.5, 22.5, -3, 11];
export const NE_WING: Rect = [9, 24, -26, -5];
export const SOUTH_WING: Rect = [4, 21, 11, 22];
export const ENTRANCE: Rect = [22.5, 27, 2, 16];
export const HOTEL_PARTS = [
  HALL,
  MID,
  SOUTH_HIP,
  TOWER_LEFT,
  TOWER_RIGHT,
  NE_WING,
  SOUTH_WING,
  ENTRANCE,
];
/** The low north building's two parts (`NORTH`), and the hut behind it (world). */
export const NORTH_PARTS: Rect[] = [
  [-11, 11, -9, -1],
  [1, 11, -1, 10],
];
export const HUT: Site = { x: -3644, z: 753, yaw: 0.17 };

/** The bungalows: [x, z, yaw]; each `BUNGALOW_HALF` m from its middle to a wall. */
export const BUNGALOW_HALF = 3.8;
export const BUNGALOWS: [number, number, number][] = [
  ...(
    [
      [-3697.2, 697.8],
      [-3687.8, 702.2],
      [-3675, 700],
      [-3662.2, 696.7],
      [-3650, 693.9],
      [-3639.4, 700.6],
      [-3655.6, 715],
      [-3657.8, 726.7],
      [-3659.4, 738.9],
      [-3673.9, 744.4],
      [-3637.8, 711],
      [-3632, 723],
    ] as P[]
  ).map(([x, z]): [number, number, number] => [x, z, 0.2]),
  ...(
    [
      [-3592.5, 770],
      [-3584, 782],
      [-3594, 799.6],
      [-3575, 794.6],
      [-3600, 817],
      [-3560.6, 814.4],
      [-3551, 826],
      [-3570, 830],
    ] as P[]
  ).map(([x, z]): [number, number, number] => [x, z, 0.15]),
];

/** The low white buildings with solar panels, and the long red-roofed one: [x, z, width, depth, yaw]. */
export const SOLAR_BLOCKS: [number, number, number, number, number][] = [
  [-3758, 703, 15, 14, 0.1],
  [-3732, 704, 16, 14, 0.1],
  [-3756.5, 722.5, 20, 17, 0.1],
  [-3771.5, 739, 13, 38, 0.1],
];
export const LONG_HOUSE: [number, number, number, number, number] = [
  -3708, 675, 16, 9, 0.12,
];

/** The camp's pavilions (red roofs): arms from a middle, [x, z, [arm yaw, arm length]...]. */
export const PAVILIONS: { x: number; z: number; arms: [number, number][] }[] = [
  {
    x: -3832.2,
    z: 736.7,
    arms: [
      [-2.3, 6],
      [0.1, 8],
      [2.3, 9],
    ],
  },
  {
    x: -3840,
    z: 797,
    arms: [
      [-1.7, 9],
      [0.6, 9],
      [2.8, 6],
    ],
  },
  {
    x: -3781,
    z: 829.4,
    arms: [
      [3.05, 11],
      [1.2, 6],
      [-0.4, 5],
    ],
  },
];
/** Small square huts and the gate house: [x, z, width, depth, yaw]. */
export const HUTS: [number, number, number, number, number][] = [
  [-3826.7, 804.4, 4, 5, 0.6],
  [-3832.8, 841.7, 4.5, 4.5, 0.3],
  [-3721, 866.5, 7, 7, 0.25],
  [-3713.5, 871, 7, 6, 0.25],
  [-3706, 867, 6, 6, 0.25],
];
export const CAMP_GAZEBO: P = [-3834, 819];
export const POND_GAZEBO: P = [-3678, 817.5];
export const FOUNTAIN: P = [-3660.4, 832];
export const DUCK_HOUSE: P = [-3672, 831.7];
export const WHEEL: P = [-3688.5, 845];

export const CHURCH: Site = { x: -3704, z: 837, yaw: 0.1 };
export const CHURCH_RECT: Rect = [-4.5, 4.5, -3, 3];

/** The pond's water (the open data's outline without its narrow arms). */
export const POND: number[] = [
  -3695.5, 813.8, -3693.6, 819.9, -3686.5, 823.1, -3676.9, 824.4, -3663.4,
  823.4, -3655.6, 820.9, -3642.1, 822.3, -3638.4, 840.8, -3628.6, 843, -3628.8,
  847.6, -3647.2, 849.4, -3648, 851.5, -3692.1, 860.4, -3691.5, 845.7, -3690.8,
  839.5, -3687.5, 836.1,
];
/** The pond's water level (world y). */
export const POND_Y = -7.6;

/** The old empty swimming pool: its outline and the walls across it. */
export const POOL: P[] = [
  [-3737.8, 720.6],
  [-3715.6, 725],
  [-3703.3, 710.6],
  [-3680.6, 718.3],
  [-3691.7, 728.9],
  [-3691.1, 730.6],
  [-3716.7, 746.1],
  [-3740, 735],
];
export const POOL_WALLS: [P, P][] = [
  [
    [-3715.6, 725],
    [-3717, 746],
  ],
  [
    [-3715.6, 725],
    [-3691.7, 728.9],
  ],
];
/** The pool's depth under the land round it (m). */
export const POOL_DEPTH = 1.2;

/** The level floor the pool sits on, a pool's depth under the land at its middle. */
export function poolPad(): PadDef {
  const cx = POOL.reduce((s, p) => s + p[0], 0) / POOL.length;
  const cz = POOL.reduce((s, p) => s + p[1], 0) / POOL.length;
  return {
    name: 'resort pool',
    // (a little outside its walls, so no slope of the land shows inside them: the deck round it covers that)
    polygon: POOL.flatMap(([x, z]) => {
      const d = Math.hypot(x - cx, z - cz);
      return [x + ((x - cx) / d) * 0.8, z + ((z - cz) / d) * 0.8];
    }),
    blend: 0.3,
    level: { at: [cx, cz], lift: -POOL_DEPTH },
  };
}

/** Where the ground is painted as lawn (flat x, z): the park, the bungalows' greens, the camp. */
export const RESORT_LAWNS: { pts: number[]; wet: number }[] = [
  {
    pts: [
      -3852, 724, -3822, 719, -3792, 694, -3772, 672, -3726, 668, -3722, 700,
      -3743, 752, -3700, 754, -3684, 744, -3672, 680, -3638, 684, -3612, 716,
      -3600, 745, -3550, 810, -3548, 836, -3620, 855, -3718, 876, -3765, 885,
      -3852, 884,
    ],
    wet: 1,
  },
];

/** The grounds: no scatter, no placeholder houses. */
export const GROUNDS: P[] = [
  [-3855, 722],
  [-3822, 716],
  [-3792, 690],
  [-3772, 668],
  [-3700, 660],
  [-3636, 678],
  [-3548, 808],
  [-3545, 838],
  [-3620, 857],
  [-3718, 880],
  [-3765, 889],
  [-3855, 888],
];

/** Asphalt drives (middle lines) and their widths. */
export const DRIVES: { w: number; pts: P[] }[] = [
  // the hotel's drive in from the frontage road
  {
    w: 5.5,
    pts: [
      [-3624, 860],
      [-3619, 835],
      [-3615, 793],
      [-3611, 757],
      [-3610, 747],
      [-3611, 739],
      [-3628, 712],
      [-3648, 692],
      [-3671, 691],
      [-3697, 693],
    ],
  },
  // the camp's road from the gate up to the car park
  {
    w: 5.5,
    pts: [
      [-3718, 878],
      [-3720, 855],
      [-3721, 838],
      [-3736, 822],
      [-3754, 800],
      [-3782, 768],
      [-3813, 726],
    ],
  },
  // the road behind the east bungalows
  {
    w: 4,
    pts: [
      [-3610, 747],
      [-3599, 754],
      [-3594, 760],
      [-3572, 794],
      [-3560, 812],
      [-3549, 834],
    ],
  },
  // camp paths
  {
    w: 2.5,
    pts: [
      [-3807, 792],
      [-3796, 818],
      [-3788, 838],
      [-3782, 853],
      [-3762, 850],
      [-3741, 827],
    ],
  },
  {
    w: 2.5,
    pts: [
      [-3846, 855],
      [-3800, 843],
      [-3760, 832],
      [-3741, 827],
    ],
  },
];

/** Paved lots (light, sun-bleached). */
export const LOTS: P[][] = [
  // the parking north of the hotel
  [
    [-3647, 747],
    [-3634, 728],
    [-3618, 712],
    [-3609, 720],
    [-3597, 741],
    [-3592, 752],
    [-3603, 756],
    [-3616, 751],
    [-3642, 749],
  ],
  // the strip east of the hotel, down past the pond
  [
    [-3618, 762],
    [-3607, 762],
    [-3609, 842],
    [-3621, 842],
    [-3621, 820],
    [-3617, 800],
  ],
  // the camp's car park
  [
    [-3819, 722],
    [-3787, 719],
    [-3783, 753],
    [-3808, 755],
  ],
  // the yard behind the white buildings
  [
    [-3765, 674],
    [-3724, 675],
    [-3724, 693],
    [-3766, 691],
  ],
];
/** The terrace between the hotel and the pond. */
export const TERRACE: P[] = [
  [-3666, 813],
  [-3643, 815],
  [-3640, 821],
  [-3656, 819.5],
  [-3664, 821.5],
];

/** Clipped hedges (middle lines): along the frontage road. */
export const HEDGES: P[][] = [
  [
    [-3694, 866],
    [-3660, 861],
    [-3628, 852],
  ],
  [
    [-3845, 886],
    [-3800, 885],
    [-3746, 881],
  ],
];

export function inPoly(
  poly: readonly P[],
  x: number,
  z: number,
  m = 0,
): boolean {
  let inside = false;
  let near = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
      inside = !inside;
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)),
    );
    near = Math.min(near, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return inside || near < m;
}

/** A local rectangle of `site` as a box: its middle (world), half sizes and yaw. */
export function boxOf(
  site: Site,
  [x0, x1, z0, z1]: Rect,
): { x: number; z: number; hx: number; hz: number; yaw: number } {
  const [x, z] = toWorld(site, (x0 + x1) / 2, (z0 + z1) / 2);
  return { x, z, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, yaw: site.yaw };
}

/** A box of `w` by `d` m at (x, z), turned `yaw`, as a local rectangle round its own middle. */
export const rectOf = (w: number, d: number): Rect => [
  -w / 2,
  w / 2,
  -d / 2,
  d / 2,
];

/** Every solid building's footprint. */
export const SOLIDS: { site: Site; rect: Rect; h: number }[] = [
  ...HOTEL_PARTS.map((rect) => ({ site: HOTEL, rect, h: 8 })),
  ...NORTH_PARTS.map((rect) => ({ site: NORTH, rect, h: 4 })),
  { site: HUT, rect: rectOf(6, 6), h: 3 },
  ...BUNGALOWS.map(([x, z, yaw]) => ({
    site: { x, z, yaw },
    rect: rectOf(BUNGALOW_HALF * 2, BUNGALOW_HALF * 2),
    h: 3,
  })),
  ...[...SOLAR_BLOCKS, LONG_HOUSE, ...HUTS].map(([x, z, w, d, yaw]) => ({
    site: { x, z, yaw },
    rect: rectOf(w, d),
    h: 3.5,
  })),
  { site: CHURCH, rect: CHURCH_RECT, h: 4 },
];

/** Whether (x, z) lies on one of the buildings, grown by `m`. */
export function onBuilt(x: number, z: number, m = 0): boolean {
  return SOLIDS.some(({ site, rect: [x0, x1, z0, z1] }) => {
    const [lx, lz] = toLocal(site, x, z);
    return lx > x0 - m && lx < x1 + m && lz > z0 - m && lz < z1 + m;
  });
}
