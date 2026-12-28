import type { Builder } from './build-small';
import { Mesher, PAL as C, type Section } from './kit';

/**
 * Vehicles run along X and face +X. Bodies are lofts: the lower edge rises over the axles (wheel arches), the
 * glass house is a second loft with a painted roof on it. The simple mesh (far, shadows) keeps the silhouette
 * with a few sections; lamps, bumpers, mirrors and trim are full detail only.
 */

/** How far (m) a wheel sticks out of the body side, so its cap never shares a plane with the body. */
const WHEEL_OUT = 0.04;

/** A sharp small part (10 triangles). */
const HARD = { hard: true } as const;

/** Both sides of the vehicle. */
const SIDES = [-1, 1] as const;

/** Body cross-section: [x, bottom, top, width, round]. */
type Cut = [number, number, number, number, number?];

const cuts = (list: Cut[], round = 0.3): Section[] =>
  list.map(([at, y0, y1, w, r]) => ({
    at,
    y: y0,
    h: y1 - y0,
    w,
    round: r ?? round,
  }));

/** Wheel: axis along Z, centred on (x, r, z); it is pushed out by WHEEL_OUT. */
function wheel(m: Mesher, x: number, z0: number, r: number, width = 0.22) {
  const s = Math.sign(z0 || 1);
  const z = z0 + s * WHEEL_OUT;
  m.cyl(x, r, z, r, r, width, m.lod ? 6 : 8, C.rubber, {
    axis: 'z',
    bevel: r * 0.22,
  });
  if (m.lod) return;
  m.cyl(
    x,
    r,
    z + s * (width / 2 + 0.008),
    r * 0.56,
    r * 0.56,
    0.024,
    8,
    C.chrome,
    { axis: 'z' },
  );
}

/** Head lamps at `front`, tail lamps at `back` (both x), 4 cm deep around those planes. */
function lamps(
  m: Mesher,
  back: number,
  front: number,
  wid: number,
  y: number,
  h = 0.13,
) {
  if (m.lod) return;
  for (const s of SIDES) {
    m.box(front, y, s * wid * 0.31, 0.07, h, 0.3, C.lamp, {
      glow: true,
      bevel: 0.025,
    });
    m.box(back, y, s * wid * 0.33, 0.07, h, 0.26, C.red, { bevel: 0.025 });
  }
}

/** Bumpers, grille, plates (full detail). `back` / `front` are the body's end planes. */
function trim(m: Mesher, back: number, front: number, wid: number, y: number) {
  if (m.lod) return;
  for (const [x, s] of [
    [back, -1],
    [front, 1],
  ])
    m.box(x - s * 0.05, y, 0, 0.18, 0.17, wid * 0.93, C.dark, { bevel: 0.05 });
  m.box(front + 0.012, y + 0.2, 0, 0.03, 0.11, wid * 0.3, C.black, HARD);
  m.box(back - 0.012, y + 0.2, 0, 0.03, 0.12, wid * 0.26, C.white, HARD);
}

/** Wing mirrors on stalks at x, height y. */
function mirrors(
  m: Mesher,
  x: number,
  y: number,
  wid: number,
  color: number,
  paint?: boolean,
) {
  if (m.lod) return;
  for (const s of SIDES) {
    m.box(x, y + 0.02, s * (wid / 2 + 0.03), 0.06, 0.05, 0.1, C.dark, HARD);
    m.box(x, y, s * (wid / 2 + 0.09), 0.13, 0.14, 0.1, color, {
      paint,
      bevel: 0.04,
    });
  }
}

interface Car {
  len: number;
  wid: number;
  hei: number;
  wr: number;
  axle: number;
  /** Beltline (top of the painted body). */
  belt: number;
  /** Glass house along x: rear foot, rear top, front top, front foot. */
  cab: [number, number, number, number];
  color: number;
  paint?: boolean;
  /** Lower body colour (two-tone). */
  sill?: number;
}

/** Saloon / hatchback: what differs is the glass house. */
function car(m: Mesher, o: Car) {
  const { len, wid, hei, wr, axle, belt, color, paint } = o;
  const L = len / 2 - 0.03;
  const [c0, c1, c2, c3] = o.cab;
  for (const x of [-axle, axle])
    for (const s of SIDES) wheel(m, x, s * (wid / 2 - 0.11), wr);
  const low = wr * 0.7;
  const arch = wr * 2 + 0.07;
  const a = wr + 0.07;
  if (m.lod)
    m.loft(
      cuts([
        [-L, low + 0.12, belt - 0.08, wid * 0.9],
        [-L + 0.3, low, belt, wid],
        [c3, low, belt - 0.02, wid],
        [L, low + 0.1, belt - 0.2, wid * 0.86],
      ]),
      color,
      { paint },
    );
  else {
    const top = (x: number): number =>
      x <= c3 ? belt : belt - ((x - c3) / (L - c3)) * 0.12;
    const at = (x: number, y0: number, w = wid): Cut => [x, y0, top(x), w];
    m.loft(
      cuts([
        [-L, low + 0.16, belt - 0.14, wid * 0.82, 0.55],
        [-L + 0.07, low + 0.06, belt - 0.04, wid * 0.95],
        at(-axle - a - 0.08, low),
        at(-axle - a * 0.72, arch - 0.1),
        at(-axle, arch),
        at(-axle + a * 0.72, arch - 0.1),
        at(-axle + a + 0.08, low),
        at(axle - a - 0.08, low),
        at(axle - a * 0.72, arch - 0.1),
        at(axle, arch),
        at(axle + a * 0.72, arch - 0.1),
        at(axle + a + 0.08, low),
        [L - 0.1, low + 0.06, belt - 0.15, wid * 0.93, 0.4],
        [L, low + 0.14, belt - 0.24, wid * 0.8, 0.6],
      ]),
      color,
      { paint, seg: 12 },
    );
    // floor between the wheels, so the arches are not see-through
    m.box(0, low - 0.04, 0, len * 0.8, arch - low + 0.06, wid - 0.54, C.black, {
      hard: true,
    });
  }
  // glass house
  const g0 = belt - 0.14;
  m.loft(
    cuts(
      [
        [c0, g0, belt + 0.02, wid * 0.88],
        [c1, g0, hei - 0.07, wid * 0.86],
        [c2, g0, hei - 0.06, wid * 0.86],
        [c3, g0, belt - 0.01, wid * 0.9],
      ],
      0.35,
    ),
    C.glassDark,
  );
  // roof
  if (m.lod)
    m.box(
      (c1 + c2) / 2,
      hei - 0.09,
      0,
      c2 - c1 + 0.14,
      0.09,
      wid * 0.76,
      color,
      { paint, hard: true },
    );
  else {
    m.loft(
      cuts(
        [
          [c1 - 0.1, hei - 0.13, hei - 0.07, wid * 0.7],
          [c1 + 0.08, hei - 0.13, hei, wid * 0.8],
          [(c1 + c2) / 2, hei - 0.12, hei, wid * 0.82],
          [c2 - 0.04, hei - 0.12, hei - 0.005, wid * 0.8],
          [c2 + 0.12, hei - 0.12, hei - 0.07, wid * 0.7],
        ],
        0.4,
      ),
      color,
      { paint, seg: 10 },
    );
    // pillars between the side windows
    for (const s of SIDES)
      m.box(
        (c1 + c2) / 2 - 0.1,
        belt - 0.04,
        s * (wid * 0.43 - 0.012),
        0.1,
        hei - belt - 0.05,
        0.04,
        color,
        { paint, hard: true },
      );
  }
  lamps(m, -L - 0.005, L - 0.005, wid * 0.9, belt - 0.31);
  trim(m, -L, L, wid * 0.9, low + 0.02);
  mirrors(m, c3 - 0.2, belt + 0.01, wid, color, paint);
}

const SEDAN: Omit<Car, 'color'> = {
  len: 4.2,
  wid: 1.8,
  hei: 1.5,
  wr: 0.33,
  axle: 1.3,
  belt: 0.93,
  cab: [-1.45, -0.95, 0.25, 0.95],
};

/** Window strip with pillars along both sides of a tall body (bus, tram, van). */
function panes(
  m: Mesher,
  x0: number,
  x1: number,
  n: number,
  y: number,
  h: number,
  z: number,
) {
  const step = (x1 - x0) / n;
  for (const s of SIDES)
    for (let i = 0; i < n; i++)
      m.box(
        x0 + step * (i + 0.5),
        y,
        s * z,
        step - 0.14,
        h,
        0.05,
        C.glassDark,
        {
          hard: true,
        },
      );
}

export const VEHICLE_BUILDERS: Record<string, Builder> = {
  scooter(m) {
    for (const x of [-0.66, 0.66]) {
      m.cyl(x, 0.24, 0, 0.24, 0.24, 0.13, 8, C.rubber, {
        axis: 'z',
        bevel: 0.05,
      });
      if (!m.lod)
        m.cyl(x, 0.24, 0, 0.11, 0.11, 0.15, 8, C.chrome, { axis: 'z' });
    }
    // rear cowl under the seat, floor board, front shield
    m.loft(
      cuts(
        [
          [-0.9, 0.42, 0.66, 0.22, 1],
          [-0.66, 0.34, 0.76, 0.44],
          [-0.22, 0.26, 0.74, 0.42],
          [-0.06, 0.24, 0.4, 0.34],
        ],
        0.5,
      ),
      C.red,
      { paint: true },
    );
    m.box(0.22, 0.24, 0, 0.6, 0.1, 0.34, C.dark, { bevel: 0.03 });
    m.xf(
      0.55,
      0.28,
      0,
      () =>
        m.box(0, 0, 0, 0.13, 0.62, 0.42, C.red, { paint: true, bevel: 0.05 }),
      0,
      0,
      0.16,
    );
    m.box(-0.45, 0.76, 0, 0.62, 0.1, 0.28, C.black, { bevel: 0.04 });
    m.box(0.44, 0.92, 0, 0.12, 0.13, 0.2, C.red, { paint: true, bevel: 0.05 });
    m.box(0.42, 1.0, 0, 0.07, 0.07, 0.66, C.dark, { hard: true });
    m.box(0.52, 0.94, 0, 0.05, 0.09, 0.14, C.lamp, { glow: true, hard: true });
    if (m.lod) return;
    m.box(0.66, 0.48, 0, 0.36, 0.06, 0.2, C.red, { paint: true, bevel: 0.025 });
    m.box(-0.93, 0.52, 0, 0.06, 0.09, 0.16, C.darkRed, HARD);
    for (const s of SIDES)
      m.box(0.42, 1.03, s * 0.31, 0.09, 0.09, 0.08, C.black, { bevel: 0.02 });
  },
  car_compact(m) {
    car(m, {
      len: 3.5,
      wid: 1.7,
      hei: 1.5,
      wr: 0.31,
      axle: 1.1,
      belt: 0.9,
      cab: [-1.68, -1.45, 0.05, 0.78],
      color: C.red,
      paint: true,
    });
  },
  car_sedan(m) {
    car(m, { ...SEDAN, color: C.blue, paint: true });
  },
  taxi(m) {
    car(m, { ...SEDAN, color: C.yellow });
    m.box(-0.32, 1.48, 0, 0.3, 0.14, 0.62, C.lamp, {
      glow: true,
      bevel: 0.04,
    });
    if (m.lod) return;
    // checker band on the doors
    for (const s of SIDES)
      for (let i = 0; i < 10; i++)
        m.box(
          -0.78 + i * 0.16,
          0.66 + (i % 2) * 0.08,
          s * 0.9,
          0.16,
          0.08,
          0.03,
          C.black,
          HARD,
        );
  },
  police_car(m) {
    const o: Car = {
      len: 4.8,
      wid: 1.9,
      hei: 1.58,
      wr: 0.35,
      axle: 1.48,
      belt: 0.99,
      cab: [-1.6, -1.05, 0.3, 1.05],
      color: C.white,
    };
    car(m, o);
    // black doors
    for (const s of SIDES)
      m.box(-0.1, 0.34, s * 0.945, 1.7, 0.56, 0.04, C.dark, { bevel: 0.015 });
    for (const [z, c] of [
      [-0.36, C.red],
      [0.36, C.blue],
    ])
      m.box(-0.4, 1.57, z, 0.34, 0.13, 0.56, c, { glow: true, bevel: 0.05 });
    m.box(-0.4, 1.55, 0, 0.3, 0.09, 0.14, C.chrome, HARD);
    if (m.lod) return;
    for (const s of SIDES)
      m.box(-0.1, 0.6, s * 0.97, 0.5, 0.2, 0.02, C.yellow, HARD);
  },
  van(m) {
    const { wid, wr } = { wid: 2.0, wr: 0.38 };
    for (const x of [-1.8, 1.75])
      for (const s of SIDES) wheel(m, x, s * (wid / 2 - 0.12), wr, 0.24);
    // sill
    m.box(0, 0.26, 0, 5.3, 0.42, wid - 0.5, C.dark, HARD);
    const paint = true;
    m.loft(
      cuts(
        m.lod
          ? [
              [-2.72, 0.62, 2.2, wid],
              [1.35, 0.62, 2.3, wid],
              [2.1, 0.62, 1.55, wid * 0.98],
              [2.72, 0.5, 1.25, wid * 0.9],
            ]
          : [
              [-2.73, 0.7, 2.12, wid * 0.9, 0.55],
              [-2.62, 0.62, 2.25, wid],
              [-1.8, 0.82, 2.29, wid],
              [-1.25, 0.56, 2.3, wid],
              [1.2, 0.56, 2.3, wid],
              [1.45, 0.76, 2.22, wid],
              [1.75, 0.84, 1.98, wid],
              [2.12, 0.74, 1.52, wid * 0.98],
              [2.6, 0.48, 1.3, wid * 0.94],
              [2.73, 0.55, 1.12, wid * 0.82, 0.6],
            ],
        0.22,
      ),
      C.white,
      { paint },
    );
    // windscreen on the slope, cab side windows
    m.xf(
      2.14,
      1.55,
      0,
      () => m.box(0, 0, 0, 0.07, 0.6, wid * 0.8, C.glassDark, HARD),
      0,
      0,
      0.67,
    );
    for (const s of SIDES)
      m.box(1.05, 1.5, s * (wid / 2), 0.66, 0.56, 0.04, C.glassDark, HARD);
    lamps(m, -2.72, 2.71, wid * 0.9, 0.82, 0.15);
    trim(m, -2.72, 2.72, wid * 0.9, 0.42);
    mirrors(m, 1.6, 1.38, wid, C.dark);
    if (m.lod) return;
    // sliding door seam, roof ribs, rear window
    for (const s of SIDES) {
      m.box(-0.1, 0.8, s * (wid / 2), 0.04, 1.3, 0.025, C.dark, HARD);
      m.box(-1.3, 1.45, s * (wid / 2), 2.0, 0.05, 0.03, C.dark, HARD);
    }
    for (const z of [-0.5, 0, 0.5])
      m.box(-0.8, 2.28, z, 3.2, 0.05, 0.14, C.white, { paint, hard: true });
    m.box(-2.73, 1.55, 0, 0.03, 0.45, 1.2, C.glassDark, HARD);
  },
  pickup(m) {
    const wid = 2.0;
    const wr = 0.4;
    for (const x of [-1.62, 1.65])
      for (const s of SIDES) wheel(m, x, s * 0.88, wr, 0.26);
    m.box(0, 0.34, 0, 4.9, 0.4, 1.4, C.dark, HARD);
    const paint = true;
    // front clip: doors and bonnet
    m.loft(
      cuts(
        m.lod
          ? [
              [-0.1, 0.5, 1.2, wid],
              [1.9, 0.6, 1.2, wid],
              [2.66, 0.55, 1.05, wid * 0.9],
            ]
          : [
              [-0.1, 0.52, 1.18, wid * 0.96],
              [0.0, 0.48, 1.22, wid],
              [1.05, 0.48, 1.22, wid],
              [1.25, 0.84, 1.21, wid],
              [1.65, 0.96, 1.2, wid],
              [2.05, 0.84, 1.18, wid],
              [2.25, 0.54, 1.16, wid],
              [2.58, 0.52, 1.08, wid * 0.96],
              [2.66, 0.6, 0.98, wid * 0.84, 0.6],
            ],
      ),
      C.red,
      { paint },
    );
    // cab
    m.loft(
      cuts(
        [
          [-0.06, 1.05, 1.76, wid * 0.88],
          [0.1, 1.05, 1.84, wid * 0.86],
          [0.9, 1.05, 1.84, wid * 0.86],
          [1.45, 1.05, 1.2, wid * 0.9],
        ],
        0.3,
      ),
      C.glassDark,
    );
    m.box(0.45, 1.76, 0, 1.05, 0.14, wid * 0.8, C.red, {
      paint,
      bevel: 0.06,
    });
    for (const s of m.lod ? [] : SIDES)
      m.box(0.45, 1.15, s * (wid * 0.43 - 0.012), 0.1, 0.63, 0.04, C.red, {
        paint,
        hard: true,
      });
    // load bed: floor, sides with arches, tailgate
    if (m.lod) {
      m.box(-1.37, 0.6, 0, 2.6, 0.68, 2.0, C.red, { paint, hard: true });
      m.box(-1.37, 1.28, 0, 2.3, 0.02, 1.7, C.dark, HARD);
    } else m.box(-1.37, 0.72, 0, 2.5, 0.13, 1.7, C.dark, HARD);
    for (const s of m.lod ? [] : SIDES) {
      m.box(-1.39, 0.82, s * 0.92, 2.56, 0.46, 0.16, C.red, {
        paint,
        bevel: 0.05,
      });
      m.box(-2.34, 0.5, s * 0.915, 0.62, 0.315, 0.15, C.red, {
        paint,
        hard: true,
      });
      m.box(-0.58, 0.5, s * 0.915, 0.92, 0.315, 0.15, C.red, {
        paint,
        hard: true,
      });
    }
    if (!m.lod)
      m.box(-2.6, 0.6, 0, 0.13, 0.66, 1.72, C.red, { paint, bevel: 0.04 });
    lamps(m, -2.67, 2.65, wid * 0.9, 0.86, 0.16);
    trim(m, -2.67, 2.67, wid * 0.94, 0.45);
    mirrors(m, 1.3, 1.24, wid, C.red, paint);
    if (m.lod) return;
    for (const s of SIDES)
      m.box(0.45, 1.892, s * 0.62, 0.8, 0.02, 0.07, C.dark, HARD);
    // a spare crate and a rolled tarp in the bed
    m.box(-0.7, 0.83, -0.35, 0.55, 0.38, 0.55, C.wood, { surf: 'wood' });
    m.cyl(-1.75, 1.0, 0.2, 0.17, 0.17, 1.0, 8, C.darkGreen, { axis: 'z' });
  },
  delivery_truck(m) {
    for (const x of [-2.1, -1.05, 2.25])
      for (const s of SIDES) wheel(m, x, s * 1.03, 0.44, 0.28);
    m.box(0, 0.45, 0, 6.2, 0.34, 1.5, C.dark, HARD);
    const paint = true;
    // cargo box
    m.box(-0.75, 0.86, 0, 4.9, 2.54, 2.4, C.white, { bevel: 0.14 });
    // cab
    m.loft(
      cuts(
        [
          [1.78, 0.6, 2.42, 2.3],
          [2.7, 0.6, 2.42, 2.3],
          [3.0, 0.6, 1.9, 2.28],
          [3.2, 0.55, 1.6, 2.15, 0.45],
        ],
        0.2,
      ),
      C.blue,
      { paint },
    );
    m.xf(
      3.02,
      1.9,
      0,
      () => m.box(0, 0, 0, 0.07, 0.6, 1.96, C.glassDark, HARD),
      0,
      0,
      0.52,
    );
    for (const s of SIDES) {
      m.box(2.35, 1.6, s * 1.15, 0.7, 0.62, 0.04, C.glassDark, HARD);
      // livery band on the box
      m.box(-0.75, 1.55, s * 1.2, 4.3, 0.5, 0.04, C.blue, {
        paint,
        hard: true,
      });
    }
    lamps(m, -3.19, 3.2, 2.2, 0.82, 0.16);
    trim(m, -3.2, 3.2, 2.25, 0.48);
    mirrors(m, 2.85, 1.55, 2.3, C.dark);
    if (m.lod) return;
    for (const s of SIDES) {
      m.box(-0.2, 2.15, s * 1.2, 2.2, 0.14, 0.03, C.orange, HARD);
      m.box(-2.2, 1.2, s * 1.2, 0.5, 0.3, 0.03, C.orange, HARD);
      // mud flaps over the rear wheels
      m.box(-1.57, 0.92, s * 1.13, 1.9, 0.08, 0.2, C.dark, HARD);
    }
    // roof ribs and the roll-up door
    for (let i = 0; i < 6; i++)
      m.box(-2.7 + i * 0.78, 3.38, 0, 0.1, 0.045, 2.0, C.light, HARD);
    for (let i = 0; i < 6; i++)
      m.box(-3.2, 1.1 + i * 0.34, 0, 0.03, 0.03, 2.0, C.grey, HARD);
    m.box(2.3, 2.4, 0, 0.6, 0.14, 1.4, C.white, { bevel: 0.06 });
  },
  food_truck(m) {
    for (const x of [-2.5, 2.55])
      for (const s of SIDES) wheel(m, x, s * 1.0, 0.45, 0.28);
    m.box(0, 0.42, 0, 7.0, 0.4, 1.5, C.dark, HARD);
    const paint = true;
    m.loft(
      cuts(
        m.lod
          ? [
              [-3.7, 0.82, 2.9, 2.4],
              [2.1, 0.82, 2.9, 2.4],
              [3.2, 0.82, 2.0, 2.3],
              [3.72, 0.7, 1.55, 2.1],
            ]
          : [
              [-3.72, 0.9, 2.72, 2.2, 0.5],
              [-3.56, 0.8, 2.9, 2.4],
              [-3.05, 0.95, 2.92, 2.4],
              [-2.5, 1.04, 2.92, 2.4],
              [-1.95, 0.8, 2.92, 2.4],
              [1.95, 0.8, 2.92, 2.4],
              [2.55, 1.04, 2.82, 2.38],
              [2.95, 0.95, 2.4, 2.34],
              [3.3, 0.74, 1.9, 2.3],
              [3.66, 0.7, 1.7, 2.2],
              [3.74, 0.8, 1.45, 1.9, 0.6],
            ],
        0.2,
      ),
      C.red,
      { paint },
    );
    m.xf(
      3.3,
      1.96,
      0,
      () => m.box(0, 0, 0, 0.08, 0.95, 1.9, C.glassDark, HARD),
      0,
      0,
      0.68,
    );
    for (const s of SIDES) {
      m.box(2.3, 1.78, s * 1.2, 0.8, 0.7, 0.04, C.glassDark, HARD);
      m.box(-0.4, 1.02, s * 1.2, 6.0, 0.26, 0.035, C.cream, HARD);
    }
    // serving hatch, counter and striped awning
    m.box(-0.8, 1.5, 1.2, 2.9, 0.95, 0.06, C.black, HARD);
    m.box(-0.8, 1.42, 1.34, 3.1, 0.09, 0.34, C.chrome, HARD);
    const n = m.lod ? 3 : 8;
    for (let i = 0; i < n; i++)
      m.xf(
        -2.4 + (3.2 / n) * (i + 0.5),
        2.52,
        1.54,
        () =>
          m.box(0, 0, 0, 3.2 / n, 0.09, 0.82, i % 2 ? C.white : C.yellow, {
            hard: true,
            bottom: true,
          }),
        0,
        0.3,
      );
    lamps(m, -3.71, 3.72, 2.2, 0.98, 0.17);
    trim(m, -3.72, 3.73, 2.2, 0.55);
    // giant paper cup on the roof
    m.cyl(1.0, 2.91, -0.2, 0.44, 0.45, 0.21, 10, C.white);
    m.cyl(1.0, 3.11, -0.2, 0.47, 0.5, 0.09, 10, C.brick);
    m.box(-1.5, 2.9, 0, 1.0, 0.24, 1.1, C.light, { hard: m.lod === 1 });
    if (m.lod) return;
    m.cyl(1.12, 3.18, -0.2, 0.04, 0.04, 0.035, 6, C.red);
    mirrors(m, 2.9, 1.75, 2.4, C.dark);
    for (let i = 0; i < 3; i++) {
      m.box(-1.75 + i * 0.95, 1.55, 1.24, 0.5, 0.16, 0.14, C.orange, HARD);
      m.box(-1.75 + i * 0.95, 1.72, 1.24, 0.3, 0.12, 0.12, C.yellow, HARD);
    }
    m.cyl(-1.5, 3.13, 0, 0.3, 0.3, 0.05, 10, C.dark);
  },
  fire_truck(m) {
    for (const x of [-2.95, -1.6, 2.95])
      for (const s of SIDES) wheel(m, x, s * 1.08, 0.5, 0.3);
    m.box(0, 0.5, 0, 8.0, 0.36, 1.6, C.dark, HARD);
    // equipment body
    m.box(-0.95, 1.02, 0, 6.2, 1.34, 2.46, C.red, { bevel: 0.12 });
    // crew cab
    m.loft(
      cuts(
        [
          [2.3, 0.68, 2.85, 2.44],
          [3.75, 0.68, 2.85, 2.44],
          [4.08, 0.66, 2.55, 2.4],
          [4.22, 0.7, 2.2, 2.25, 0.45],
        ],
        0.18,
      ),
      C.red,
    );
    m.box(4.2, 1.7, 0, 0.08, 0.68, 2.0, C.glassDark, HARD);
    for (const s of SIDES) {
      for (const x of [2.75, 3.6])
        m.box(x, 1.75, s * 1.22, 0.62, 0.62, 0.04, C.glassDark, HARD);
      m.box(-0.95, 1.36, s * 1.235, 5.9, 0.14, 0.03, C.yellow, HARD);
      // roll-shutter lockers
      for (let i = 0; i < (m.lod ? 0 : 4); i++)
        m.box(-3.3 + i * 1.5, 1.56, s * 1.225, 1.2, 0.68, 0.04, C.light, HARD);
    }
    // turntable ladder
    for (const z of [-0.45, 0.45])
      m.box(-0.6, 2.62, z, 6.4, 0.14, 0.12, C.chrome, HARD);
    const rungs = m.lod ? 5 : 12;
    for (let i = 0; i < rungs; i++)
      m.box(
        -3.6 + (i * 5.75) / (rungs - 1),
        2.65,
        0,
        0.09,
        0.06,
        0.8,
        C.chrome,
        {
          hard: true,
        },
      );
    m.cyl(-2.4, 2.34, 0, 0.5, 0.5, 0.3, 10, C.dark);
    m.box(3.05, 2.83, 0, 0.42, 0.2, 1.7, C.blue, { glow: true, bevel: 0.06 });
    lamps(m, -4.09, 4.2, 2.3, 1.05, 0.18);
    trim(m, -4.1, 4.22, 2.4, 0.55);
    if (m.lod) return;
    mirrors(m, 4.0, 1.85, 2.44, C.dark);
    for (const s of SIDES) {
      for (let i = 0; i < 4; i++)
        for (const y of [1.72, 1.92, 2.08])
          m.box(-3.3 + i * 1.5, y, s * 1.245, 1.16, 0.035, 0.02, C.grey, HARD);
      // hose coupling
      m.cyl(1.9, 1.15, s * 1.25, 0.16, 0.16, 0.1, 8, C.chrome, { axis: 'z' });
    }
    m.box(3.9, 2.84, 0, 0.3, 0.09, 1.2, C.white, { bevel: 0.03 });
  },
  bus(m) {
    const paint = true;
    for (const x of [-3.2, 3.25])
      for (const s of SIDES) wheel(m, x, s * 1.11, 0.54, 0.3);
    m.box(0, 0.42, 0, 9.4, 0.5, 1.6, C.dark, HARD);
    m.loft(
      cuts(
        m.lod
          ? [
              [-5.0, 0.7, 2.95, 2.45],
              [-4.7, 0.6, 3.05, 2.5],
              [4.7, 0.6, 3.05, 2.5],
              [5.0, 0.7, 2.9, 2.35],
            ]
          : [
              [-5.0, 0.8, 2.85, 2.3, 0.5],
              [-4.85, 0.66, 3.02, 2.48],
              [-3.9, 0.66, 3.05, 2.5],
              [-3.65, 1.14, 3.05, 2.5],
              [-2.75, 1.14, 3.05, 2.5],
              [-2.5, 0.55, 3.05, 2.5],
              [2.55, 0.55, 3.05, 2.5],
              [2.8, 1.14, 3.05, 2.5],
              [3.7, 1.14, 3.05, 2.5],
              [3.95, 0.66, 3.05, 2.5],
              [4.85, 0.66, 3.02, 2.48],
              [5.0, 0.8, 2.85, 2.3, 0.5],
            ],
        0.16,
      ),
      C.blue,
      { paint },
    );
    panes(m, -4.6, 3.6, m.lod ? 2 : 7, 1.65, 0.92, 1.245);
    // windscreen, rear window, destination sign
    m.box(4.99, 1.35, 0, 0.06, 1.2, 2.06, C.glassDark, HARD);
    m.box(4.99, 2.62, 0, 0.07, 0.28, 1.4, C.lamp, { glow: true, hard: true });
    m.box(-5.0, 1.75, 0, 0.05, 0.8, 1.9, C.glassDark, HARD);
    // white roof with air-conditioning pods
    m.box(-0.1, 2.98, 0, 9.3, 0.12, 2.02, C.white, { bevel: 0.05 });
    m.box(-1.9, 3.08, 0, 2.4, 0.12, 1.5, C.light, { bevel: 0.05 });
    lamps(m, -4.99, 4.99, 2.3, 0.85, 0.18);
    if (m.lod) return;
    m.box(1.9, 3.08, 0, 1.6, 0.11, 1.3, C.light, { bevel: 0.05 });
    for (let i = 0; i < 4; i++)
      m.cyl(-2.8 + i * 0.6, 3.2, 0, 0.22, 0.22, 0.012, 8, C.dark, HARD);
    for (const s of SIDES) {
      m.box(-0.1, 1.38, s * 1.245, 9.2, 0.14, 0.035, C.white, HARD);
    }
    mirrors(m, 4.9, 2.0, 2.5, C.dark);
    // doors on the kerb side
    for (const x of [-1.2, 4.3]) {
      m.box(x, 0.68, 1.25, 0.95, 1.95, 0.05, C.dark, HARD);
      for (const dx of [-0.22, 0.22])
        m.box(x + dx, 0.95, 1.275, 0.34, 1.5, 0.03, C.glassDark, HARD);
    }
    trim(m, -5.0, 5.0, 2.3, 0.6);
  },
  tram(m) {
    for (const x of [-4, 4])
      for (const s of SIDES) wheel(m, x, s * 0.98, 0.32, 0.22);
    m.box(0, 0.22, 0, 11.0, 0.3, 1.5, C.dark, HARD);
    m.loft(
      cuts(
        m.lod
          ? [
              [-6.0, 0.6, 2.2, 1.8, 0.6],
              [-5.2, 0.45, 3.02, 2.6],
              [5.2, 0.45, 3.02, 2.6],
              [6.0, 0.6, 2.2, 1.8, 0.6],
            ]
          : [
              [-6.0, 0.7, 1.9, 1.6, 0.9],
              [-5.82, 0.52, 2.55, 2.2, 0.5],
              [-5.45, 0.45, 2.96, 2.55],
              [-5.0, 0.45, 3.04, 2.6],
              [5.0, 0.45, 3.04, 2.6],
              [5.45, 0.45, 2.96, 2.55],
              [5.82, 0.52, 2.55, 2.2, 0.5],
              [6.0, 0.7, 1.9, 1.6, 0.9],
            ],
        0.18,
      ),
      C.white,
    );
    panes(m, -5.0, 5.0, m.lod ? 2 : 8, 1.42, 1.05, 1.295);
    for (const s of SIDES) {
      m.box(0, 0.68, s * 1.295, 10.2, 0.45, 0.05, C.red, HARD);
      // sloped end windscreens
      m.xf(
        s * 6.02,
        1.52,
        0,
        () => m.box(0, 0, 0, 0.07, 1.04, 1.7, C.glassDark, HARD),
        0,
        0,
        s * 0.2,
      );
    }
    m.box(0, 2.96, 0, 10.2, 0.14, 2.2, C.red, { bevel: 0.06 });
    m.box(-2.6, 3.08, 0, 2.6, 0.16, 1.6, C.light, { bevel: 0.06 });
    // pantograph
    for (const s of SIDES)
      m.xf(
        1.0 + s * 0.22,
        3.08,
        0,
        () => m.box(0, 0, 0, 0.07, 0.34, 0.1 + s * 0.012, C.dark, HARD),
        0,
        0,
        s * 0.75,
      );
    m.box(1.0, 3.32, 0, 0.14, 0.06, 1.7, C.dark, HARD);
    lamps(m, -6.0, 6.0, 1.7, 0.95, 0.16);
    if (m.lod) return;
    m.box(2.8, 3.08, 0, 1.8, 0.14, 1.5, C.light, { bevel: 0.05 });
    for (const s of SIDES) {
      m.box(s * 5.74, 2.62, 0, 0.2, 0.22, 1.0, C.lamp, {
        glow: true,
        hard: true,
      });
      for (const x of [-2.5, 2.5]) {
        m.box(x, 0.55, s * 1.3, 1.05, 2.0, 0.07, C.dark, HARD);
        for (const dx of [-0.25, 0.25])
          m.box(x + dx, 0.85, s * 1.34, 0.4, 1.55, 0.025, C.glass, HARD);
      }
    }
  },
  speedboat(m) {
    // trailer
    for (const s of SIDES) wheel(m, -0.6, s * 0.98, 0.42, 0.25);
    m.box(0.2, 0.46, 0, 6.6, 0.14, 0.6, C.dark, HARD);
    m.box(-0.6, 0.38, 0, 0.14, 0.1, 2.0, C.dark, HARD);
    // hull: flat transom at the back, sharp raised bow
    const hull = (k: number, dy: number): Section[] =>
      cuts(
        (
          [
            [-3.5, 0.78, 1.5, 2.2],
            [-1.2, 0.62, 1.5, 2.42],
            [1.2, 0.66, 1.52, 2.3],
            [2.7, 0.86, 1.58, 1.5],
            [3.75, 1.34, 1.66, 0.06],
          ] as Cut[]
        ).map(([x, y0, y1, w]): Cut => [x * k, y0 + dy, y1 + dy, w * k]),
        0.35,
      );
    m.loft(hull(1, 0), C.blue, { paint: true });
    // white deck
    m.loft(
      cuts(
        [
          [-3.4, 1.4, 1.54, 2.06],
          [-1.2, 1.4, 1.55, 2.26],
          [1.2, 1.42, 1.58, 2.14],
          [2.7, 1.48, 1.63, 1.36],
          [3.6, 1.58, 1.69, 0.06],
        ],
        0.3,
      ),
      C.white,
    );
    // cockpit, windscreen, seats, outboard motor
    m.box(-1.25, 1.52, 0, 2.6, 0.07, 1.6, C.woodDark, { surf: 'wood' });
    m.xf(
      0.35,
      1.53,
      0,
      () => m.box(0, 0, 0, 0.08, 0.5, 1.75, C.glass, HARD),
      0,
      0,
      0.55,
    );
    for (const z of [-0.45, 0.45])
      m.box(-0.85, 1.57, z, 0.45, 0.34, 0.5, C.cream, { bevel: 0.1 });
    m.box(-2.3, 1.57, 0, 0.45, 0.26, 1.4, C.cream, { bevel: 0.09 });
    m.box(-3.62, 1.1, 0, 0.36, 0.72, 0.42, C.dark, { bevel: 0.12 });
    if (m.lod) return;
    m.box(-3.62, 0.8, 0, 0.16, 0.34, 0.12, C.grey, HARD);
    for (const s of SIDES) {
      m.box(1.55, 1.59, s * 0.86, 1.1, 0.07, 0.05, C.chrome, HARD);
      m.box(-0.6, 1.2, s * 1.215, 4.0, 0.1, 0.03, C.white, HARD);
    }
  },
  // ---------------------------------------------------------------- street / residential props that are not vehicles
  fence_section(m) {
    for (const x of [-1.0, 1.0]) m.box(x, 0, 0, 0.11, 1.2, 0.11, C.white, HARD);
    for (const y of [0.3, 0.8]) m.box(0, y, 0, 2.0, 0.09, 0.06, C.white, HARD);
    // the simple mesh has fewer, wider pickets: a map holds hundreds of these
    const n = m.lod ? 4 : 8;
    const step = 1.8 / n;
    for (let i = 0; i < n; i++) {
      const x = -0.9 + step * (i + 0.5);
      m.box(x, 0, 0.045, step * 0.62, 0.98, 0.03, C.white, HARD);
      if (!m.lod)
        m.box(x, 0.975, 0.045, step * 0.62, 0.11, 0.028, C.white, {
          hard: true,
          taper: 0.15,
        });
    }
  },
  garden_shed(m) {
    m.box(0, 0, 0, 3.7, 2.15, 2.7, C.cream, { paint: true, surf: 'wood' });
    // tiled pitched roof with gable ends
    const a = Math.atan2(0.62, 1.35);
    for (const s of SIDES)
      m.xf(
        0,
        2.4,
        s * 0.77,
        () =>
          m.box(0, 0, 0, 4.0, 0.1, 1.68, C.roofGrey, {
            surf: 'roof',
            hard: true,
            bottom: true,
          }),
        0,
        s * a,
      );
    for (const x of [-1.85, 1.85])
      m.tri(
        [x, 2.15, -1.35],
        [x, 2.15, 1.35],
        [x, 2.75, 0],
        C.cream,
        [x, 0, 0],
        true,
      );
    m.box(0, 2.77, 0, 4.06, 0.1, 0.22, C.dark, HARD);
    m.box(-0.8, 0, 1.36, 1.0, 1.75, 0.05, C.woodDark, {
      surf: 'wood',
      hard: true,
    });
    m.box(0.85, 0.95, 1.36, 0.95, 0.75, 0.04, C.glass, HARD);
    m.box(0.85, 0.88, 1.42, 1.15, 0.08, 0.14, C.white, HARD);
    for (const x of [-1.82, 1.82])
      for (const z of [-1.33, 1.33])
        m.box(x, 0, z, 0.12, 2.14, 0.12, C.white, HARD);
    if (m.lod) return;
    m.box(0.85, 0.95, 1.385, 0.05, 0.73, 0.02, C.white, HARD);
    m.box(0.85, 1.3, 1.39, 0.93, 0.05, 0.02, C.white, HARD);
    m.box(-0.45, 0.85, 1.41, 0.07, 0.18, 0.05, C.chrome, HARD);
    // tools against the wall and a water barrel
    m.cyl(1.66, 0, 1.45, 0.02, 0.02, 1.5, 6, C.wood);
    m.box(1.66, 1.45, 1.45, 0.3, 0.06, 0.08, C.grey, HARD);
    m.cyl(-1.62, 0, 1.45, 0.14, 0.14, 0.7, 10, C.blue, { mat: 'plastic' });
  },
  billboard(m, v) {
    for (const x of [-1.2, 1.2])
      m.box(x, 0, 0, 0.26, 4.0, 0.26, C.dark, { mat: 'metal' });
    m.box(0, 3.9, 0.05, 4.0, 2.05, 0.22, C.white);
    const [sky, hill, sun] = [
      [0x8fd0f0, 0x6bbd5a, C.yellow],
      [C.orange, 0x9c4a6e, C.cream],
      [C.darkBlue, 0x3f7f8c, C.white],
    ][v % 3];
    // the poster: a sky, two hills and a sun
    m.box(0, 4.02, 0.17, 3.74, 1.8, 0.03, sky, HARD);
    for (const [x, r, z] of [
      [-0.9, 0.9, 0.2],
      [0.55, 1.25, 0.215],
    ])
      m.tri(
        [x - r, 4.02, z],
        [x + r, 4.02, z],
        [x, 4.02 + r * 0.8, z],
        hill,
        [0, 0, 1],
      );
    m.cyl(-0.9, 5.3, 0.2, 0.34, 0.34, 0.03, m.lod ? 8 : 16, sun, { axis: 'z' });
    m.box(0, 3.72, 0.28, 3.9, 0.1, 0.56, C.grey, HARD);
    m.box(0, 5.92, 0.05, 4.04, 0.08, 0.28, C.dark, HARD);
    if (m.lod) return;
    for (const x of [-1.3, 0, 1.3]) {
      m.box(x, 5.94, 0.28, 0.06, 0.05, 0.4, C.dark, HARD);
      m.box(x, 5.9, 0.46, 0.3, 0.08, 0.14, C.lamp, { glow: true, hard: true });
    }
    for (let i = 0; i < 6; i++)
      m.box(-1.8 + i * 0.72, 3.82, 0.52, 0.05, 0.36, 0.05, C.grey, HARD);
    m.box(0, 4.16, 0.528, 3.7, 0.05, 0.05, C.grey, HARD);
  },
};
