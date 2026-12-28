import type { Builder } from './build-small';
import type { Mesher } from './kit';
import {
  S,
  bar,
  barZ,
  beacon,
  beam,
  bucket,
  cab,
  exhaust,
  grille,
  hazardX,
  hazardZ,
  hull,
  jib,
  ladder,
  lamps,
  mast,
  pod,
  railX,
  railZ,
  ram,
  rubbleLoad,
  track,
  wheel,
} from './kit-site';

/**
 * Construction Site: plant, trucks, cranes, mining machines and buildings under construction (tiers 13-25).
 * Metres at the catalog size, pivot at the ground centre, machines run along X with the front at +X.
 * A design that serves two sizes is built through `Mesher.fitted`.
 */

const P = { paint: true };
const W = S.white;

/** Identity colours of the machines that take no paint. */
const M = {
  shovel: 0xe2662c,
  dragline: 0x2f6fb5,
  wheelBody: 0x2e8f94,
  wheel: 0xf2b12e,
  crusher: 0x4f9a5c,
  drill: 0xd0453a,
  titan: 0xd23f2f,
  conveyor: 0x6d8796,
  lowboy: 0xd94a3a,
} as const;

// ------------------------------------------------------------------------------------------- trucks

/** Wheels on both sides of each axle. */
function axles(
  m: Mesher,
  xs: number[],
  z: number,
  r: number,
  width: number,
  hub?: number,
) {
  for (const x of xs)
    for (const s of [-1, 1]) wheel(m, x, s * z, r, width, { hub });
}

/** Mudguard arching over a wheel of radius r. */
function fender(
  m: Mesher,
  x: number,
  r: number,
  z: number,
  wid: number,
  color: number,
  o: { paint?: boolean } = {},
) {
  const g = r * 1.12;
  if (m.lod === 1) return;
  for (const s of [-1, 1])
    hull(
      m,
      [
        [x - g, r * 0.95, r * 0.95 + r * 0.12, wid, s * z],
        [x - g * 0.6, g + r * 0.62, g + r * 0.76, wid, s * z],
        [x + g * 0.6, g + r * 0.62, g + r * 0.76, wid, s * z],
        [x + g, r * 0.95, r * 0.95 + r * 0.12, wid, s * z],
      ],
      color,
      o,
    );
}

/**
 * Truck cab at the front (+X) from x0, `len` long: rounded shell, sloped windscreen, bumper, grille, lamps,
 * mirrors, steps and a beacon.
 */
function truckCab(
  m: Mesher,
  x0: number,
  len: number,
  wid: number,
  hgt: number,
  y0: number,
  color: number,
  paint: boolean,
) {
  const x1 = x0 + len;
  const o = { paint, soft: 0.12 };
  const belt = y0 + hgt * 0.48;
  const roof = y0 + hgt * 0.9;
  pod(m, x0, x1, y0, belt, wid, color, o);
  // glass house with a raked windscreen
  hull(
    m,
    [
      [x0 + len * 0.08, belt, roof, wid - 0.1],
      [x1 - len * 0.3, belt, roof, wid - 0.1],
      [x1 - len * 0.05, belt, belt + 0.06, wid - 0.1],
    ],
    S.pane,
    { mat: 'glass', round: 0.1 },
  );
  for (const x of [x0 + len * 0.1, x0 + len * 0.45])
    m.box(x, belt, 0, len * 0.1, roof - belt, wid - 0.015, color, o);
  pod(m, x0, x1 - len * 0.22, roof, y0 + hgt, wid, color, o);
  grille(m, x1 + 0.006, y0 + 0.1, 0, hgt * 0.3, wid * 0.55);
  m.box(x1, y0 - 0.45, 0, 0.3, 0.36, wid + 0.06, S.steelDark, {
    mat: 'metal',
  });
  lamps(m, x1 + 0.15, y0 - 0.36, wid * 0.36);
  beacon(m, x0 + len * 0.35, y0 + hgt, 0);
  if (m.lod === 1) return;
  for (const s of [-1, 1]) {
    // mirrors on stalks, a step under the door
    m.box(
      x1 - len * 0.12,
      belt + 0.1,
      s * (wid / 2 + 0.09),
      0.05,
      0.05,
      0.18,
      S.dark,
    );
    m.box(
      x1 - len * 0.12,
      belt,
      s * (wid / 2 + 0.18),
      0.08,
      0.42,
      0.09,
      S.black,
    );
    m.box(
      x0 + len * 0.45,
      y0 - 0.34,
      s * (wid / 2 - 0.12),
      len * 0.35,
      0.08,
      0.3,
      S.galv,
    );
    m.box(
      x0 + len * 0.72,
      belt - 0.14,
      s * (wid / 2 + 0.012),
      0.2,
      0.05,
      0.02,
      S.dark,
    );
  }
}

/** Ladder frame and fuel tank under a road truck. */
function chassis(m: Mesher, x0: number, x1: number, y: number) {
  for (const s of [-1, 1])
    m.box((x0 + x1) / 2, y, s * 0.45, x1 - x0, 0.34, 0.18, S.steelDark, {
      mat: 'metal',
    });
  m.cyl((x0 + x1) / 2 + (x1 - x0) * 0.08, y, 0.85, 0.3, 0.3, 1.1, 10, S.galv, {
    axis: 'x',
    mat: 'metal',
  });
}

function dumpTruck(m: Mesher) {
  axles(m, [3.0, -1.6, -3.0], 1.05, 0.55, 0.42);
  chassis(m, -4.2, 3.6, 0.6);
  fender(m, -1.6, 0.55, 1.05, 0.46, S.dark);
  fender(m, -3.0, 0.55, 1.05, 0.46, S.dark);
  fender(m, 3.0, 0.55, 1.05, 0.46, S.dark);
  truckCab(m, 2.35, 1.95, 2.4, 2.35, 0.95, W, true);
  // tipper body: open, with ribs and a cab guard
  m.box(-1.1, 1.0, 0, 5.9, 0.2, 2.4, W, P);
  for (const s of [-1, 1]) {
    m.box(-1.1, 1.18, s * 1.22, 6.0, 1.35, 0.14, W, P);
    m.box(-1.1, 2.5, s * 1.23, 6.08, 0.12, 0.2, S.steelDark);
    for (let x = -3.6; x <= 1.5; x += 1.25)
      m.box(x, 1.14, s * 1.3, 0.14, 1.36, 0.05, W, P);
  }
  m.box(1.92, 1.18, 0, 0.16, 1.75, 2.34, W, P);
  hull(
    m,
    [
      [1.8, 2.8, 2.95, 2.3],
      [2.75, 3.12, 3.24, 2.3],
    ],
    W,
    P,
  );
  beam(m, -4.05, 1.1, -4.2, 2.5, 0, 0.14, 0.14, 2.4, W, {
    paint: true,
    pins: false,
  });
  rubbleLoad(m, -1.1, 1.7, 0, 2.7, 1.2, 1.1);
  lamps(m, -4.24, 0.85, 0.9, 0.16, S.red);
  exhaust(m, 2.15, 1.0, -1.05, 2.3, 0.08);
}

function mixerTruck(m: Mesher) {
  axles(m, [3.5, -1.7, -3.1], 1.05, 0.55, 0.42);
  chassis(m, -4.4, 4.0, 0.6);
  for (const x of [3.5, -1.7, -3.1]) fender(m, x, 0.55, 1.05, 0.46, S.dark);
  truckCab(m, 2.85, 1.95, 2.4, 2.35, 0.95, S.white, false);
  m.box(1.9, 0.9, 0, 0.45, 1.0, 1.5, S.steelDark);
  m.box(-3.2, 0.9, 0, 0.45, 1.35, 1.5, S.steelDark);
  // the drum: a pear turned about its own axis, tipped up to the chute, with mixing stripes
  m.xf(
    -0.55,
    2.2,
    0,
    () => {
      m.lathe(
        0,
        0,
        0,
        [
          [0.55, 2.35],
          [1.0, 1.55],
          [1.22, 0.4],
          [1.22, -0.5],
          [0.85, -1.75],
          [0.62, -2.05],
        ],
        W,
        { axis: 'x', paint: true, mat: 'plastic' },
      );
      for (const [x, r] of [
        [-1.2, 1.06],
        [0.0, 1.24],
        [1.2, 1.12],
      ])
        m.cyl(x, 0, 0, r, r - 0.04, 0.32, 12, S.hivis, {
          axis: 'x',
          caps: false,
        });
      m.cyl(-2.12, 0, 0, 0.5, 0.5, 0.14, 10, S.dark, { axis: 'x' });
    },
    0,
    0,
    0.12,
  );
  hull(
    m,
    [
      [-3.6, 2.5, 3.3, 1.2],
      [-2.85, 2.5, 2.9, 0.7],
    ],
    S.steelDark,
  );
  beam(m, -3.5, 2.1, -4.7, 1.25, 0, 0.14, 0.1, 0.55, S.galv, {
    mat: 'metal',
    pins: false,
  });
  m.cyl(1.55, 1.45, -0.8, 0.36, 0.36, 0.7, 10, S.blue, { axis: 'x' });
  ladder(m, -3.45, 0.82, 0.9, 2.5);
  lamps(m, -4.45, 0.85, 0.9, 0.16, S.red);
}

function pumpTruck(m: Mesher) {
  axles(m, [4.5, 3.2, -2.5, -3.9], 1.05, 0.55, 0.42);
  chassis(m, -5.2, 4.8, 0.6);
  for (const x of [4.5, 3.2, -2.5, -3.9])
    fender(m, x, 0.55, 1.05, 0.46, S.dark);
  truckCab(m, 4.1, 1.8, 2.4, 2.1, 0.95, W, true);
  pod(m, 2.2, 3.8, 1.0, 2.55, 1.9, W, P);
  pod(m, -4.6, 2.0, 1.0, 1.55, 1.9, S.steelDark);
  // the folded boom: three arms doubling back over each other, joints and the pipe
  for (const [x0, x1, y, t, z] of [
    [3.0, -5.6, 2.72, 0.42, 0.34],
    [-5.3, 2.2, 3.2, 0.36, -0.02],
    [1.9, -4.4, 3.64, 0.32, 0.3],
  ])
    beam(m, x0, y, x1, y, z, t, t * 0.85, 0.42, W, P);
  for (const [x, y] of [
    [-5.45, 2.96],
    [2.05, 3.42],
  ])
    m.cyl(x, y, 0.16, 0.34, 0.34, 0.86, 10, S.steelDark, {
      axis: 'z',
      mat: 'metal',
    });
  m.cyl(-1.2, 3.9, 0.3, 0.09, 0.09, 6.0, 8, S.dark, { axis: 'x' });
  m.box(3.1, 2.4, 0.3, 0.8, 0.5, 0.8, S.steelDark);
  // outriggers with their pads, the hopper at the back
  for (const x of [2.55, -2.9])
    for (const s of [-1, 1]) {
      m.box(x, 1.05, s * 1.0, 0.5, 0.36, 0.6, W, P);
      m.box(x, 1.06, s * 1.305, 0.36, 0.28, 0.02, S.yellow);
      m.box(x, 0.3, s * 1.14, 0.14, 0.75, 0.14, S.chrome);
      m.box(x, 0.2, s * 1.14, 0.55, 0.12, 0.4, S.steelDark);
    }
  hull(
    m,
    [
      [-6.0, 1.2, 1.7, 1.6],
      [-5.6, 0.7, 1.8, 2.0],
      [-4.9, 0.7, 1.8, 2.0],
      [-4.6, 1.1, 1.6, 1.6],
    ],
    S.steelDark,
  );
  hazardX(m, -6.01, 1.25, 0, 0.3, 1.5, 6);
}

function lowboy(m: Mesher) {
  for (const x of [7.0, 4.6, 3.4])
    for (const s of [-1, 1]) wheel(m, x, s * 1.1, 0.55, 0.42);
  for (const x of [-6.2, -7.35])
    for (const s of [-1, 1]) wheel(m, x, s * 1.1, 0.48, 0.42);
  m.box(5.4, 0.6, 0, 5.4, 0.3, 1.1, S.steelDark);
  for (const x of [7.0, 4.6, 3.4]) fender(m, x, 0.55, 1.1, 0.46, S.dark);
  truckCab(m, 6.0, 2.0, 2.5, 2.4, 0.95, M.lowboy, false);
  for (const s of [-1, 1]) exhaust(m, 5.82, 1.0, s * 1.05, 3.5, 0.09);
  // gooseneck, sunken deck, rear axle bridge
  beam(m, 3.9, 1.35, 1.9, 1.35, 0, 0.5, 0.5, 2.4, S.steelDark, {
    pins: false,
  });
  beam(m, 2.0, 1.4, 0.9, 0.75, 0, 0.4, 0.4, 2.4, S.steelDark, {
    pins: false,
  });
  m.box(-2.3, 0.55, 0, 6.8, 0.35, 3.0, S.steelDark);
  m.box(-6.8, 1.05, 0, 2.9, 0.3, 3.0, S.steelDark);
  beam(m, -5.6, 0.75, -5.2, 1.05, 0, 0.3, 0.3, 2.9, S.steelDark, {
    pins: false,
  });
  for (const s of [-1, 1]) {
    hazardZ(m, -2.3, 0.6, s * 1.52, 0.24, 6.6, 14);
    m.box(-2.3, 0.9, s * 1.1, 6.6, 0.05, 0.6, S.timber);
  }
  lamps(m, -8.26, 1.1, 1.0, 0.16, S.red);
  // a small dozer as the load
  for (const z of [-0.95, 0.95])
    hull(
      m,
      [
        [-4.2, 1.1, 1.6, 0.55, z],
        [-3.85, 0.92, 1.82, 0.55, z],
        [-1.15, 0.92, 1.82, 0.55, z],
        [-0.8, 1.1, 1.6, 0.55, z],
      ],
      S.rubber,
    );
  pod(m, -3.9, -1.0, 1.3, 2.25, 1.35, S.machine);
  pod(m, -2.0, -0.7, 2.2, 2.7, 1.1, S.machine, { soft: 0.3 });
  cab(m, -3.1, 2.22, 0, 1.3, 1.55, 1.3, S.machine, { glass0: 0.2 });
  hull(
    m,
    [
      [-0.35, 0.95, 2.35, 2.7],
      [-0.1, 0.95, 2.35, 2.7],
    ],
    S.machine,
  );
  exhaust(m, -1.5, 2.6, -0.4, 1.0, 0.09);
}

function haulTruck(m: Mesher, paint: boolean, titan: boolean) {
  const body = titan ? M.titan : W;
  const o = { paint };
  const trim = titan ? S.white : S.steelDark;
  for (const s of [-1, 1]) {
    wheel(m, 4.6, s * 3.4, 1.75, 1.4, { hub: titan ? S.yellow : S.machine });
    wheel(m, -3.4, s * 2.7, 1.75, 1.25, { hub: titan ? S.yellow : S.machine });
    wheel(m, -3.4, s * 4.2, 1.75, 1.25, { hub: titan ? S.yellow : S.machine });
  }
  pod(m, -6.0, 6.2, 1.7, 2.9, 3.0, S.steelDark);
  // engine bay, radiator, bumper
  pod(m, 4.4, 6.9, 2.0, 3.9, 2.8, body, o);
  grille(m, 6.91, 2.1, 0, 1.55, 2.3);
  m.box(6.85, 1.25, 0, 0.55, 0.75, 7.2, S.steelDark, { mat: 'metal' });
  hazardX(m, 7.14, 1.4, 0, 0.45, 6.9, 14);
  lamps(m, 6.9, 3.15, 1.75, 0.3);
  // front deck with its rail, fenders, the cab on the camera side, stairs across the nose
  m.box(5.6, 3.9, 0, 2.7, 0.22, 8.9, body, o);
  for (const s of [-1, 1])
    hull(
      m,
      [
        [3.0, 3.55, 3.8, 1.9, s * 3.4],
        [3.9, 3.9, 4.12, 1.9, s * 3.4],
        [6.6, 3.9, 4.12, 1.9, s * 3.4],
      ],
      body,
      o,
    );
  railZ(m, 6.86, -4.35, 4.35, 4.12, 1.0, S.hivis, 0.09);
  railX(m, 4.6, 6.9, -4.38, 4.135, 1.0, S.hivis, 0.09);
  cab(m, 5.45, 4.12, 2.7, 2.0, 2.0, 2.3, body, { paint, glass0: 0.3 });
  beacon(m, 5.0, 6.12, 2.7, 0.2);
  beam(m, 7.25, 1.2, 7.25, 1.25, 1.9, 0.2, 0.2, 0.3, S.galv, { pins: false });
  for (let i = 0; i < 7; i++)
    m.box(
      7.22 - i * 0.04,
      1.5 + i * 0.38,
      2.2 - i * 0.55,
      0.4,
      0.1,
      0.9,
      S.galv,
      { mat: 'metal' },
    );
  exhaust(m, 4.35, 2.9, -2.0, 1.0, 0.28);
  // fuel and hydraulic tanks amidships
  for (const s of [-1, 1]) {
    pod(m, -0.6, 2.4, 1.2, 2.8, 1.2, s > 0 ? S.galv : S.steelDark, {
      z: s * 2.3,
      soft: 0.5,
      round: 0.5,
    });
    ram(m, 0.4, 2.2, -0.9, 3.9, s * 1.75, 0.28);
  }
  // the dump body: deep V floor, flared sides, headboard, canopy over the cab, ducktail
  hull(
    m,
    [
      [-6.9, 4.3, 4.75, 6.6],
      [-4.4, 3.1, 3.6, 6.4],
      [3.4, 3.35, 3.85, 6.6],
    ],
    body,
    o,
  );
  for (const s of [-1, 1]) {
    hull(
      m,
      [
        [-7.2, 4.4, 5.7, 0.4, s * 4.25],
        [-4.4, 3.2, 5.95, 0.4, s * 4.25],
        [2.0, 3.35, 6.25, 0.4, s * 4.25],
        [3.9, 3.8, 6.85, 0.4, s * 4.25],
      ],
      body,
      o,
    );
    // sloped floor wings out to the sides
    m.xf(
      -1.5,
      3.75,
      s * 3.65,
      () => m.box(0, -0.1, 0, 9.4, 0.24, 1.3, body, o),
      0,
      -s * 0.55,
    );
    hull(
      m,
      [
        [-7.25, 5.6, 5.9, 0.62, s * 4.3],
        [-4.4, 5.85, 6.15, 0.62, s * 4.3],
        [2.0, 6.15, 6.45, 0.62, s * 4.3],
        [3.95, 6.75, 7.05, 0.62, s * 4.3],
      ],
      trim,
    );
    for (const x of [-5.2, -3.0, -0.8, 1.4])
      m.box(x, 3.6, s * 4.49, 0.34, 2.2 + (x + 5.2) * 0.05, 0.12, body, o);
  }
  m.box(3.6, 3.6, 0, 0.5, 3.3, 8.4, body, o);
  hull(
    m,
    [
      [3.5, 6.7, 7.1, 8.9],
      [5.6, 7.1, 7.45, 8.7],
      [6.85, 7.0, 7.25, 8.3],
    ],
    body,
    o,
  );
  hazardX(m, 6.88, 6.95, 0, 0.26, 8.2, 16);
  if (titan)
    for (const s of [-1, 1])
      m.box(-1.6, 4.9, s * 4.52, 8.6, 0.55, 0.05, S.white);
  rubbleLoad(m, -1.5, 4.0, 0, 4.9, 3.3, 3.9, 0x9c6840);
}

// -------------------------------------------------------------------------------------- earth movers

/** Dozer at 6.2 x 3.4 x 3.4; bigger ones go through `Mesher.fitted`. */
function dozer(m: Mesher, paint: boolean, ripper = true) {
  const c = paint ? W : S.machine;
  const o = { paint };
  for (const s of [-1, 1]) track(m, -0.45, s * 1.15, 4.0, 1.05, 0.75);
  pod(m, -2.0, 1.2, 0.55, 1.35, 1.5, S.steelDark);
  // engine hood, narrowing to the nose
  hull(
    m,
    [
      [-0.45, 1.2, 2.25, 1.45],
      [1.0, 1.2, 2.1, 1.35],
      [1.65, 1.25, 1.95, 1.2],
    ],
    c,
    { paint, round: 0.4 },
  );
  grille(m, 1.66, 1.3, 0, 0.55, 0.9);
  exhaust(m, 0.55, 2.0, -0.42, 1.15, 0.1);
  for (const s of [-1, 1])
    pod(m, -2.3, -0.1, 1.08, 1.4, 0.8, c, { ...o, z: s * 1.14 });
  cab(m, -1.15, 1.35, 0, 1.35, 1.95, 1.55, c, { paint, glass0: 0.32 });
  pod(m, -2.55, -1.85, 1.35, 2.1, 1.5, c, o);
  beacon(m, -1.35, 3.3, 0, 0.09);
  // the curved blade on its push arms
  beam(m, 2.72, 0.08, 2.45, 0.72, 0, 0.2, 0.2, 3.3, c, { paint, pins: false });
  beam(m, 2.45, 0.68, 2.72, 1.52, 0, 0.2, 0.18, 3.3, c, { paint, pins: false });
  for (const s of [-1, 1]) {
    m.box(2.62, 0.02, s * 1.69, 0.5, 1.52, 0.08, S.steelDark);
    beam(m, -0.4, 0.62, 2.45, 0.55, s * 1.62, 0.26, 0.26, 0.16, S.steelDark);
    ram(m, 1.3, 2.0, 2.5, 1.1, s * 0.62, 0.09);
  }
  m.box(2.9, 0, 0, 0.12, 0.13, 3.34, S.galv, { mat: 'metal' });
  hazardX(m, 2.84, 1.38, 0, 0.16, 3.3, 14);
  if (ripper) {
    beam(m, -2.2, 1.0, -2.95, 1.15, 0, 0.3, 0.26, 1.2, S.steelDark);
    beam(m, -2.9, 1.2, -3.1, 0.05, 0, 0.24, 0.1, 0.22, S.steelDark, {
      pins: false,
    });
  }
}

/** Excavator at 9.8 x 3.2 x 4.6; the big one goes through `Mesher.fitted`. */
function excavator(m: Mesher) {
  for (const s of [-1, 1]) track(m, -1.6, s * 1.18, 4.6, 1.05, 0.72);
  m.box(-1.6, 0.45, 0, 2.4, 0.55, 1.7, S.steelDark);
  m.cyl(-1.6, 0.98, 0, 0.95, 0.95, 0.3, 14, S.dark);
  // deck, engine house with its grilles, the rounded counterweight
  pod(m, -3.5, -0.1, 1.28, 1.6, 2.6, S.steelDark);
  pod(m, -3.3, -1.5, 1.55, 2.62, 2.55, W, P);
  pod(m, -4.15, -3.15, 1.3, 2.5, 2.65, S.dark, { soft: 0.45 });
  pod(m, -1.6, -0.2, 1.55, 2.3, 1.45, W, { paint: true, z: -0.55 });
  for (let i = 0; i < 4; i++)
    m.box(-3.0 + i * 0.3, 2.615, -0.45, 0.16, 0.025, 1.0, S.dark, {
      hard: true,
    });
  exhaust(m, -2.0, 2.55, -0.9, 0.7, 0.1);
  cab(m, -0.75, 1.58, 0.8, 1.3, 1.7, 0.95, W, { paint: true, glass0: 0.24 });
  beacon(m, -1.1, 3.28, 0.8);
  railX(m, -3.2, -1.7, 1.2, 2.6, 0.5, S.hivis, 0.05);
  hazardX(m, -4.17, 1.75, 0, 0.3, 2.0, 8);
  // gooseneck boom, stick, bucket, three rams
  beam(m, -0.5, 1.7, 1.25, 3.95, -0.25, 0.55, 0.68, 0.46, W, P);
  beam(m, 1.25, 3.95, 3.0, 4.15, -0.25, 0.68, 0.42, 0.38, W, P);
  beam(m, 3.0, 4.2, 4.15, 1.35, -0.25, 0.42, 0.28, 0.34, W, P);
  for (const z of [-0.56, 0.06]) ram(m, 0.1, 1.6, 1.45, 3.5, z, 0.1);
  ram(m, 1.5, 4.55, 3.15, 4.5, -0.25, 0.11);
  ram(m, 3.55, 3.15, 4.3, 1.5, -0.25, 0.08);
  m.xf(
    4.1,
    1.3,
    -0.25,
    () => bucket(m, -0.45, -1.15, 0, 1.25, 0.95, 1.25, S.steelDark),
    0,
    0,
    -0.12,
  );
}

// -------------------------------------------------------------------------------------------- cranes

interface CraneSpec {
  w: number;
  d: number;
  h: number;
  /** Counter-jib share of the width. */
  cj: number;
}

/** Tower crane: footing, lattice mast, slewing ring, cab, jib (+X) and counter-jib with weights, cat-head ties, hook with a load. */
function towerCrane(m: Mesher, p: CraneSpec) {
  const { w, d, h } = p;
  const cjLen = w * p.cj;
  const x0 = -w / 2 + cjLen;
  const s = Math.min(d * 0.42, 2.4);
  const t = s * 0.13;
  const apex = Math.max(4, h * 0.11);
  const jibH = s * 0.9;
  const yJ = h - apex;
  const mastTop = yJ - 1.0;
  // footing with ballast blocks
  const base = Math.min(d, s * 2.2);
  m.box(x0, 0, 0, base, 0.6, base, S.concrete);
  for (const sx of [-1, 1])
    m.box(
      x0 + sx * base * 0.3,
      0.6,
      0,
      base * 0.3,
      0.8,
      base * 0.8,
      S.concreteDark,
    );
  mast(m, x0, 0, 1.0, mastTop - 1.0, s, t, W, {
    paint: true,
    step: s * 1.5,
  });
  if (m.lod === 0) {
    ladder(m, x0, 0, 1.0, mastTop, S.galv, s * 0.25);
    // flat frames at every other joint, so the four faces read as one lattice tube
    for (let y = 1 + s * 3; y < mastTop - 1; y += s * 3)
      for (const sx of [-1, 1])
        m.box(x0 + sx * (s / 2 - t / 2), y, 0, t * 0.6, t * 0.6, s - t, W, {
          paint: true,
          hard: true,
        });
  }
  m.cyl(x0, mastTop, 0, s * 0.72, s * 0.72, 1.0, 12, S.steelDark, {
    mat: 'metal',
  });
  cab(m, x0 + s * 0.5 + 0.7, mastTop - 0.4, s * 0.5 + 0.55, 1.5, 1.7, 1.1, W, {
    paint: true,
    glass0: 0.25,
  });
  jib(m, x0, w / 2, yJ, s * 0.85, jibH, t * 0.8, W, {
    paint: true,
    step: jibH * 1.6,
  });
  // counter-jib: deck, rails, the stack of weights
  m.box((-w / 2 + x0) / 2, yJ, 0, cjLen, 0.4, s * 0.85, W, P);
  for (const sz of [-1, 1])
    railX(
      m,
      -w / 2 + 2.6,
      x0 - s / 2,
      sz * (s * 0.4),
      yJ + 0.4,
      0.9,
      S.hivis,
      0.08,
    );
  for (let i = 0; i < 3; i++)
    m.box(
      -w / 2 + 0.45 + i * 0.75,
      yJ - 1.9,
      0,
      0.66,
      2.9,
      s * 0.95,
      i % 2 ? S.concreteDark : S.concrete,
    );
  pod(
    m,
    -w / 2 + cjLen * 0.45,
    -w / 2 + cjLen * 0.65,
    yJ + 0.4,
    yJ + 1.4,
    s * 0.7,
    S.steelDark,
  );
  // cat head and tie rods
  for (const sz of [-1, 1])
    beam(
      m,
      x0 - s * 0.25,
      yJ,
      x0,
      h - 0.2,
      sz * s * 0.2,
      t * 1.3,
      t,
      t * 1.2,
      W,
      {
        paint: true,
        pins: false,
      },
    );
  bar(
    m,
    x0,
    h - 0.2,
    x0 + (w / 2 - x0) * 0.62,
    yJ + jibH - 0.1,
    0,
    0.14,
    0.14,
    S.steelDark,
    { hard: true },
  );
  bar(m, x0, h - 0.2, -w / 2 + 0.6, yJ + 0.4, 0, 0.14, 0.11, S.steelDark, {
    hard: true,
  });
  beacon(m, x0, h - 0.2, 0, 0.14);
  // trolley, fall, hook block and a sling of timber
  const tx = x0 + (w / 2 - x0) * 0.55;
  const hy = h * 0.28;
  m.box(tx, yJ - 0.45, 0, 1.2, 0.45, s * 0.75, S.dark);
  m.box(tx, hy + 0.9, 0, 0.07, yJ - 0.45 - hy - 0.9, 0.07, S.dark, {
    hard: true,
  });
  pod(m, tx - 0.4, tx + 0.4, hy, hy + 0.9, 0.55, S.yellow);
  const lw = Math.min(5, w * 0.16);
  for (let i = 0; i < 3; i++)
    m.box(
      tx,
      hy - 1.35,
      (i - 1) * 0.34,
      lw,
      0.34,
      0.3,
      i % 2 ? S.timber : S.timberDark,
    );
  for (const sz of [-1, 1])
    bar(
      m,
      tx,
      hy,
      tx + sz * lw * 0.35,
      hy - 1.02,
      0,
      0.05,
      sz > 0 ? 0.05 : 0.04,
      S.dark,
      { hard: true },
    );
}

/** Lattice boom built along X, then raised by `angle` about its foot at (x, y). */
function raisedBoom(
  m: Mesher,
  x: number,
  y: number,
  len: number,
  angle: number,
  s: number,
  hh: number,
  t: number,
  paint: boolean,
  color: number = S.white,
) {
  m.xf(
    x,
    y,
    0,
    () => jib(m, 0, len, -hh / 2, s, hh, t, color, { paint, step: hh * 1.5 }),
    0,
    0,
    angle,
  );
}

/** Outrigger: a beam out from the carrier, a ram and a pad. */
function outrigger(m: Mesher, x: number, z: number, y: number, r: number) {
  for (const s of [-1, 1]) {
    m.box(x, y, s * (z - r * 0.5), r * 1.2, r * 0.7, r * 1.4, S.steelDark);
    m.cyl(x, 0.18, s * z, r * 0.24, r * 0.24, y - 0.1, 8, S.chrome);
    m.cyl(x, 0, s * z, r * 0.75, r * 0.75, 0.2, 10, S.dark);
    hazardZ(m, x, y + r * 0.1, s * (z + r * 0.22), r * 0.45, r * 1.1, 4);
  }
}

// ------------------------------------------------------------------------------------- buildings

/** Concrete frame: slabs with a light edge every `fh` m, a grid of columns. */
function frame(
  m: Mesher,
  w: number,
  d: number,
  floors: number,
  fh: number,
  cols: number,
  rows: number,
  y0 = 0,
  slab = 0.3,
) {
  for (let f = 0; f <= floors; f++)
    m.box(0, y0 + f * fh, 0, w, slab, d, S.concrete);
  for (let f = 0; f < floors; f++)
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        const x = -w / 2 + 0.6 + ((w - 1.2) * i) / (cols - 1);
        const z = -d / 2 + 0.6 + ((d - 1.2) * j) / (rows - 1);
        m.box(x, y0 + f * fh + slab, z, 0.45, fh - slab, 0.45, S.concreteLight);
      }
}

/** A bay of safety netting on the +Z face: dithered green with a toe board. */
function netting(
  m: Mesher,
  x: number,
  y0: number,
  z: number,
  w: number,
  h: number,
  color: number = S.green,
) {
  m.box(x, y0 + 0.2, z, w, h - 0.2, 0.04, color, { glass: true });
  m.box(x, y0, z + 0.01, w, 0.2, 0.06, S.hivis);
}

/** Starter bars standing out of a slab. */
function rebar(m: Mesher, xs: number[], zs: number[], y: number, h: number) {
  for (const x of xs)
    for (const z of zs) m.box(x, y, z, 0.09, h, 0.09, S.rust, { hard: true });
}

/** What lies on a working deck: a rebar mat, a pallet of blocks, a timber stack and a skip. */
function deckLitter(m: Mesher, w: number, d: number, y: number) {
  for (let i = 0; i < 6; i++)
    m.box(
      -w * 0.22,
      y + 0.04,
      -d * 0.3 + i * d * 0.055,
      w * 0.32,
      0.05,
      0.07,
      S.rust,
      { hard: true },
    );
  for (let i = 0; i < 6; i++)
    m.box(
      -w * 0.36 + i * w * 0.056,
      y + 0.085,
      -d * 0.16,
      0.07,
      0.05,
      d * 0.32,
      S.rust,
      { hard: true },
    );
  m.box(w * 0.2, y, d * 0.22, w * 0.11, d * 0.07, d * 0.1, S.brick, {
    surf: 'brick',
  });
  for (let i = 0; i < 4; i++)
    m.box(
      -w * 0.2,
      y + i * 0.16,
      d * 0.27 + (i % 2) * 0.1,
      w * 0.26,
      0.15,
      d * 0.1,
      i % 2 ? S.timber : S.timberDark,
    );
  m.box(w * 0.28, y, -d * 0.02, w * 0.1, d * 0.06, d * 0.16, S.blue, {
    taper: 1.2,
  });
}

/** Climbing screens round the top floors of a tower under construction: ribbed panels with a walkway. */
function screens(m: Mesher, w: number, d: number, y0: number, h: number) {
  for (const s of [-1, 1]) {
    m.box(0, y0, s * (d / 2 + 0.25), w + 0.6, h, 0.1, S.hivis);
    m.box(s * (w / 2 + 0.25), y0, 0, 0.1, h, d + 0.4, S.hivis);
    for (let i = 0; i <= 6; i++) {
      m.box(
        -w / 2 + (w * i) / 6,
        y0 - 0.2,
        s * (d / 2 + 0.34),
        0.22,
        h + 0.5,
        0.08,
        S.steelDark,
      );
      m.box(
        s * (w / 2 + 0.34),
        y0 - 0.2,
        -d / 2 + (d * i) / 6,
        0.08,
        h + 0.5,
        0.22,
        S.steelDark,
      );
    }
    m.box(0, y0 + h, s * (d / 2), w + 0.4, 0.12, 0.7, S.galv);
    m.box(s * (w / 2), y0 + h, 0, 0.7, 0.12, d - 0.8, S.galv);
  }
}

/** High-rise under construction: glazed lower part (window tiles), open frame floors, the core on top. */
function highrise(
  m: Mesher,
  w: number,
  d: number,
  h: number,
  glazedTo: number,
  fh: number,
  color: number,
) {
  const core = Math.min(w, d) * 0.3;
  m.box(0, 0, 0, w - 0.4, glazedTo, d - 0.4, color, { wall: true });
  // a podium band and floor-slab noses that break up the glass
  m.box(0, 0, 0, w, 3.6, d, S.concreteLight);
  if (m.lod === 0) m.box(0, 3.6, 0, w + 0.1, 0.5, d + 0.1, S.concreteDark);
  for (let y = 16; y < glazedTo - 2 && m.lod === 0; y += 12)
    m.box(0, y, 0, w - 0.1, 0.45, d - 0.1, S.concreteLight);
  const floors = Math.floor((h - 2 - glazedTo) / fh);
  const top = glazedTo + floors * fh;
  for (let f = 1; f <= floors; f++)
    m.box(0, glazedTo + f * fh - 0.3, 0, w - 0.4, 0.3, d - 0.4, S.concrete);
  for (let f = 0; f < floors; f++)
    for (const sx of [-1, 0, 1])
      for (const sz of [-1, 0, 1]) {
        if (sx === 0 && sz === 0) continue;
        m.box(
          sx * (w / 2 - 0.8),
          glazedTo + f * fh,
          sz * (d / 2 - 0.8),
          0.6,
          fh - 0.3,
          0.6,
          S.concreteLight,
        );
      }
  netting(m, 0, glazedTo, d / 2 - 0.3, w - 1.6, fh - 0.3);
  m.box(0, glazedTo, 0, core, h - glazedTo, core, S.concreteDark);
  screens(m, w - 0.4, d - 0.4, top - fh * 1.5, fh * 1.4);
  deckLitter(m, w, d, top);
  return top;
}

/** Brick walls with window gaps: horizontal bands + piers, for one storey. */
function brickWalls(
  m: Mesher,
  w: number,
  d: number,
  y0: number,
  hh: number,
  t: number,
  color: number,
) {
  const sill = y0 + hh * 0.33;
  const lintel = y0 + hh * 0.8;
  const o = { surf: 'brick' as const };
  for (const s of [-1, 1]) {
    m.box(0, y0, s * (d / 2 - t / 2), w, sill - y0, t, color, o);
    m.box(0, lintel, s * (d / 2 - t / 2), w, y0 + hh - lintel, t, color, o);
    m.box(s * (w / 2 - t / 2), y0, 0, t, hh, d - 2 * t, color, o);
    for (const f of [-0.5, -0.17, 0.17, 0.5]) {
      const x = f * (w - 0.8);
      m.box(x, sill, s * (d / 2 - t / 2), 0.8, lintel - sill, t, color, o);
      if (f < 0.5)
        m.box(
          x + (w - 0.8) * 0.165,
          sill,
          s * (d / 2 + 0.01),
          (w - 0.8) * 0.33 - 0.8,
          0.14,
          0.1,
          S.concreteLight,
        );
    }
  }
}

export const MACHINE_BUILDERS: Record<string, Builder> = {
  // ---------------------------------------------------------------- tier 13 / 14
  site_van(m) {
    axles(m, [1.6, -1.6], 0.84, 0.4, 0.28);
    fender(m, 1.6, 0.4, 0.84, 0.3, S.dark);
    fender(m, -1.6, 0.4, 0.84, 0.3, S.dark);
    pod(m, -2.45, 1.45, 0.4, 2.15, 1.92, W, { ...P, soft: 0.3 });
    hull(
      m,
      [
        [1.3, 0.4, 2.1, 1.88],
        [1.85, 0.4, 1.55, 1.86],
        [2.35, 0.4, 1.2, 1.78],
        [2.5, 0.45, 1.0, 1.6],
      ],
      W,
      P,
    );
    // windscreen, side and rear glass
    beam(m, 1.42, 2.02, 1.93, 1.5, 0, 0.08, 0.08, 1.7, S.pane, {
      mat: 'glass',
      pins: false,
    });
    m.box(0.95, 1.35, 0, 0.8, 0.55, 2.0, S.pane, { mat: 'glass' });
    m.box(-2.46, 1.3, 0, 0.02, 0.55, 1.4, S.pane, { mat: 'glass' });
    for (const s of [-1, 1]) {
      m.box(-0.5, 2.15, s * 0.7, 3.0, 0.08, 0.06, S.dark);
      m.box(-0.7, 0.85, s * 0.995, 2.9, 0.22, 0.012, S.hivis);
      m.box(1.55, 1.3, s * 1.0, 0.08, 0.22, 0.14, S.black);
    }
    ladder(m, -1.3, 1.005, 0.5, 2.1);
    for (const x of [-1.4, -0.4, 0.6])
      m.box(x, 2.22, 0, 0.08, 0.05, 1.46, S.galv);
    m.box(-0.5, 2.24, -0.4, 2.8, 0.1, 0.18, S.timber);
    beacon(m, 1.0, 2.15, 0, 0.08);
    lamps(m, 2.515, 0.72, 0.6, 0.14);
    lamps(m, -2.47, 0.8, 0.8, 0.28, S.red);
    m.box(2.5, 0.35, 0, 0.16, 0.22, 1.85, S.dark);
  },
  site_pickup(m) {
    axles(m, [1.6, -1.55], 0.84, 0.42, 0.3);
    fender(m, 1.6, 0.42, 0.84, 0.34, S.dark);
    fender(m, -1.55, 0.42, 0.84, 0.34, S.dark);
    pod(m, -2.6, 2.6, 0.45, 1.05, 1.86, W, { ...P, soft: 0.28 });
    pod(m, 1.3, 2.55, 0.95, 1.22, 1.7, W, P);
    // double cab: glass house and roof
    hull(
      m,
      [
        [-0.55, 1.02, 1.68, 1.7],
        [0.85, 1.02, 1.68, 1.7],
        [1.45, 1.02, 1.12, 1.7],
      ],
      S.pane,
      { mat: 'glass', round: 0.1 },
    );
    for (const x of [-0.5, 0.25]) m.box(x, 1.02, 0, 0.14, 0.66, 1.78, W, P);
    pod(m, -0.62, 0.95, 1.66, 1.84, 1.76, W, P);
    // open bed with what a crew carries
    for (const s of [-1, 1]) m.box(-1.65, 1.0, s * 0.925, 1.9, 0.38, 0.1, W, P);
    m.box(-2.55, 1.0, 0, 0.1, 0.38, 1.7, W, P);
    m.box(-1.1, 1.03, -0.3, 0.6, 0.34, 0.8, S.red);
    m.box(-1.8, 1.03, 0.25, 1.1, 0.16, 0.6, S.timber);
    m.cyl(-2.2, 1.03, -0.45, 0.2, 0.2, 0.45, 8, S.blue);
    m.box(-0.45, 1.84, 0, 0.14, 0.05, 1.2, S.dark);
    beacon(m, 0.45, 1.83, 0, 0.07);
    grille(m, 2.61, 0.62, 0, 0.3, 0.9);
    lamps(m, 2.615, 0.75, 0.65, 0.16);
    lamps(m, -2.62, 0.72, 0.76, 0.22, S.red);
    m.box(2.6, 0.42, 0, 0.14, 0.18, 1.9, S.galv, { mat: 'metal' });
  },
  telehandler(m) {
    axles(m, [1.55, -1.55], 0.85, 0.65, 0.48, S.machine);
    fender(m, 1.55, 0.65, 0.85, 0.52, S.dark);
    fender(m, -1.55, 0.65, 0.85, 0.52, S.dark);
    pod(m, -2.2, 2.15, 0.55, 1.15, 1.2, W, P);
    cab(m, -0.1, 1.1, 0.6, 1.35, 1.25, 0.95, W, { paint: true, glass0: 0.18 });
    pod(m, -1.5, 0.5, 1.1, 1.7, 0.85, W, { paint: true, z: -0.55 });
    pod(m, -2.5, -1.8, 0.7, 1.55, 1.7, S.dark, { soft: 0.3 });
    // telescopic boom over the cab line, fork carriage
    beam(m, -1.9, 1.75, 0.8, 1.55, -0.08, 0.46, 0.46, 0.42, W, P);
    beam(m, 0.6, 1.56, 2.4, 1.0, -0.08, 0.34, 0.3, 0.34, S.steelDark);
    ram(m, -0.6, 0.95, 0.9, 1.45, -0.08, 0.1);
    m.box(2.45, 0.1, -0.08, 0.14, 1.15, 1.15, S.steelDark);
    for (const s of [-1, 1])
      m.box(2.75, 0.08, -0.08 + s * 0.32, 0.55, 0.07, 0.14, S.steel, {
        mat: 'metal',
      });
    hazardX(m, -2.51, 0.9, 0, 0.22, 1.3, 6);
    beacon(m, -0.4, 2.35, 0.6);
  },
  bulldozer(m) {
    dozer(m, true);
  },
  backhoe(m) {
    for (const s of [-1, 1]) {
      wheel(m, 1.55, s * 0.9, 0.52, 0.36, { hub: S.white });
      wheel(m, -0.85, s * 0.88, 0.82, 0.52, { hub: S.white });
    }
    fender(m, -0.85, 0.82, 0.88, 0.56, S.dark);
    pod(m, -1.7, 2.0, 0.65, 1.3, 1.25, W, P);
    hull(
      m,
      [
        [0.3, 1.25, 2.05, 1.05],
        [1.55, 1.25, 1.9, 0.95],
        [2.0, 1.25, 1.7, 0.85],
      ],
      W,
      { paint: true, round: 0.4 },
    );
    grille(m, 2.01, 1.28, 0, 0.36, 0.65);
    exhaust(m, 0.55, 1.9, -0.35, 1.0, 0.08);
    cab(m, -0.55, 1.3, 0, 1.35, 1.9, 1.3, W, { paint: true, glass0: 0.18 });
    // loader arms and front bucket
    for (const s of [-1, 1]) {
      beam(m, -0.1, 2.0, 2.45, 0.75, s * 0.78, 0.22, 0.2, 0.12, W, P);
      ram(m, 0.4, 1.15, 1.6, 1.25, s * 0.78, 0.07);
    }
    bucket(m, 2.35, 0.08, 0, 0.9, 0.85, 2.25, S.steelDark, { teeth: 6 });
    // the back arm: boom, dipper, bucket, stabilisers
    beam(m, -1.75, 1.1, -2.35, 3.55, 0, 0.36, 0.3, 0.3, W, P);
    beam(m, -2.35, 3.55, -3.0, 1.15, 0, 0.3, 0.2, 0.24, W, P);
    ram(m, -1.7, 1.55, -2.15, 2.8, 0.24, 0.07);
    m.xf(
      -2.85,
      0.35,
      0,
      () => bucket(m, -0.3, 0, 0, 0.7, 0.75, 0.62, S.steelDark, { teeth: 3 }),
      Math.PI,
    );
    for (const s of [-1, 1]) {
      beam(m, -1.6, 1.0, -1.6, 0.25, s * 0.98, 0.22, 0.2, 0.2, S.dark, {
        pins: false,
      });
      m.box(-1.6, 0, s * 1.0, 0.55, 0.14, 0.4, S.steelDark);
    }
    beacon(m, -0.6, 3.2, 0, 0.09);
  },
  asphalt_paver(m) {
    for (const s of [-1, 1]) track(m, 0.4, s * 1.02, 3.6, 0.75, 0.5);
    // hopper: open wings full of hot mix at the front
    m.box(2.3, 0.5, 0, 1.7, 0.25, 1.9, S.steelDark);
    for (const s of [-1, 1])
      barZ(m, s * 0.95, 0.65, s * 1.5, 1.45, 2.3, 0.1, 1.7, S.steelDark);
    pod(m, 3.0, 3.2, 0.55, 1.25, 2.0, W, P);
    rubbleLoad(m, 2.3, 0.7, 0, 0.75, 0.6, 1.0, S.tarmac);
    pod(m, -1.0, 1.4, 0.65, 1.95, 2.3, W, P);
    grille(m, 1.41, 0.95, 0, 0.7, 1.4);
    // screed beam, auger and the operator deck under its canopy
    m.box(-2.7, 0.05, 0, 0.8, 0.45, 3.1, S.steelDark, { mat: 'metal' });
    hazardX(m, -3.11, 0.12, 0, 0.3, 3.0, 12);
    m.cyl(-2.0, 0.45, 0, 0.24, 0.24, 2.9, 10, S.galv, {
      axis: 'z',
      mat: 'metal',
    });
    m.box(-1.55, 0.72, 0, 1.3, 0.14, 2.5, S.dark);
    for (const s of [-1, 1]) {
      pod(m, -1.6, -1.1, 0.85, 1.55, 0.5, S.dark, { z: s * 0.65 });
      railX(m, -2.2, -1.0, s * 1.22, 0.86, 1.0, S.hivis, 0.06);
      for (const x of [-2.1, -0.9])
        m.box(x, 0.85, s * 1.05, 0.08, 2.6, 0.08, S.dark);
    }
    pod(m, -2.35, -0.6, 3.4, 3.6, 2.6, W, P);
    beacon(m, -0.8, 3.6, 0.9, 0.08);
    exhaust(m, 0.6, 1.9, -0.75, 1.3, 0.09);
    lamps(m, 1.42, 1.65, 0.9, 0.14);
  },
  // ---------------------------------------------------------------- tier 15 / 16
  foundation_slab(m) {
    m.box(0, 0, 0, 7.2, 0.34, 7.2, S.concrete, { surf: 'sand' });
    for (const s of [-1, 1]) {
      m.box(0, 0, s * 3.64, 7.4, 0.46, 0.12, S.ply, { surf: 'wood' });
      m.box(s * 3.64, 0, 0, 0.12, 0.46, 7.2, S.ply, { surf: 'wood' });
      for (const x of [-2.4, 0, 2.4]) {
        m.box(x, 0, s * 3.72, 0.14, 0.5, 0.06, S.timberDark);
        m.box(s * 3.72, 0, x, 0.06, 0.5, 0.14, S.timberDark);
      }
    }
    for (const x of [-3, -1.8, -0.6, 0.6, 1.8, 3])
      for (const s of [-1, 1]) {
        m.box(x, 0.34, s * 3.1, 0.07, 0.56, 0.07, S.rust, { hard: true });
        m.box(s * 3.1, 0.34, x * 0.8, 0.07, 0.56, 0.07, S.rust, { hard: true });
      }
    m.box(0, 0.342, -0.9, 6.0, 0.012, 0.08, S.concreteDark);
    m.box(1.8, 0.34, -1.8, 1.3, 0.42, 0.95, S.concreteLight);
    m.box(-1.6, 0.34, 1.4, 1.8, 0.1, 0.16, S.timber);
    m.cyl(-2.2, 0.34, -1.6, 0.34, 0.3, 0.4, 10, S.blue);
  },
  wheel_loader(m) {
    for (const x of [1.45, -1.6])
      for (const s of [-1, 1])
        wheel(m, x, s * 1.02, 0.82, 0.62, { hub: S.white });
    fender(m, -1.6, 0.82, 1.05, 0.66, W, P);
    fender(m, 1.45, 0.82, 1.05, 0.66, W, P);
    pod(m, -3.2, -1.0, 0.75, 2.05, 1.5, W, { ...P, soft: 0.35 });
    pod(m, -3.55, -2.9, 0.65, 1.75, 1.85, S.dark, { soft: 0.3 });
    grille(m, -3.57, 1.0, 0, 0.55, 1.0);
    hazardX(m, -3.58, 0.72, 0, 0.22, 1.6, 8);
    cab(m, -0.6, 1.5, 0, 1.45, 1.75, 1.45, W, { paint: true, glass0: 0.2 });
    pod(m, -1.4, 0.35, 0.8, 1.55, 1.4, W, P);
    pod(m, 0.45, 1.9, 0.6, 1.35, 1.15, S.steelDark);
    for (const s of [-1, 1]) {
      beam(m, 0.5, 1.75, 1.9, 1.85, s * 0.56, 0.36, 0.34, 0.24, W, {
        paint: true,
        pins: false,
      });
      beam(m, 1.9, 1.85, 2.95, 0.75, s * 0.56, 0.34, 0.24, 0.18, W, P);
      ram(m, 0.6, 1.0, 1.9, 1.55, s * 0.56, 0.1);
      railZ(m, -3.0, s * 0.3, s * 0.75, 2.05, 0.6, S.hivis, 0.05);
    }
    ram(m, 0.7, 2.25, 2.9, 1.5, 0, 0.09);
    bucket(m, 2.75, 0.06, 0, 1.2, 1.25, 2.8, S.steelDark, { teeth: 7 });
    exhaust(m, -2.0, 2.0, -0.4, 1.0, 0.1);
    beacon(m, -0.9, 3.25, 0);
    lamps(m, 0.14, 3.05, 0.55, 0.1);
  },
  piling_rig(m) {
    for (const s of [-1, 1]) track(m, -0.8, s * 1.6, 5.0, 1.05, 0.9);
    m.cyl(-1.4, 1.0, 0, 1.2, 1.2, 0.35, 14, S.dark);
    pod(m, -3.5, 0.2, 1.3, 3.0, 2.8, W, P);
    pod(m, -3.95, -3.2, 1.2, 2.8, 2.85, S.dark, { soft: 0.3 });
    cab(m, 0.9, 1.3, 1.0, 1.45, 2.0, 1.2, W, { paint: true, glass0: 0.25 });
    for (let i = 0; i < 5; i++)
      m.box(-2.8 + i * 0.45, 3.0, -0.4, 0.22, 0.04, 1.3, S.dark);
    exhaust(m, -2.8, 2.9, 0.8, 1.2, 0.16);
    // leader mast, auger with its flights, rotary head and stays
    m.box(3.0, 0, 0, 1.4, 0.5, 1.4, S.dark);
    hazardZ(m, 3.0, 0.1, 0.72, 0.3, 1.4, 6);
    mast(m, 3.0, 0, 0.5, 29.0, 0.95, 0.17, W, {
      paint: true,
      step: m.lod === 0 ? 1.9 : 3,
    });
    pod(m, 2.3, 3.7, 17.6, 21.8, 1.4, S.steelDark, { soft: 0.3 });
    m.cyl(3.0, 0.5, 0, 0.3, 0.3, 17.4, 8, S.steel, { mat: 'metal' });
    for (let y = 1.2; y < (m.lod === 0 ? 16 : 0); y += 0.9)
      m.xf(
        3.0,
        y,
        0,
        () =>
          m.cyl(0, 0, 0, 0.62, 0.62, 0.08, 8, S.steelDark, {
            bevel: 0,
          }),
        0,
        0.2,
        0.12,
      );
    m.box(3.0, 29.6, 0, 1.2, 0.4, 0.7, S.dark);
    beacon(m, 3.0, 29.86, 0, 0.14);
    for (const s of [-1, 1]) ram(m, 0.0, 3.0, 2.5, 13, s * 0.6, 0.18);
    railX(m, -3.3, 0.0, -1.35, 3.0, 0.9, S.hivis, 0.07);
  },
  dump_truck(m) {
    dumpTruck(m);
  },
  house_frame(m) {
    m.box(0, 0, 0, 8.8, 0.3, 7.4, S.concrete, { surf: 'sand' });
    for (const s of [-1, 1]) {
      for (let x = -4.25; x <= 4.26; x += 0.85)
        m.box(x, 0.3, s * 3.55, 0.12, 2.6, 0.17, S.timber);
      for (let z = -2.8; z <= 2.81; z += 0.8)
        m.box(s * 4.3, 0.3, z, 0.17, 2.6, 0.12, S.timber);
      m.box(0, 2.9, s * 3.55, 8.7, 0.12, 0.22, S.timberDark);
      m.box(s * 4.3, 2.9, 0, 0.22, 0.12, 6.9, S.timberDark);
      m.box(0, 1.5, s * 3.56, 8.5, 0.08, 0.1, S.timberDark);
    }
    for (const x of [-4.0, -2.4, -0.8, 0.8, 2.4, 4.0]) {
      barZ(m, -3.7, 3.0, 0, 6.36, x, 0.17, 0.12, S.timberDark);
      barZ(m, 3.7, 3.0, 0, 6.36, x, 0.17, 0.1, S.timberDark);
      m.box(x, 3.0, 0, 0.16, 0.13, 7.4, S.timberDark);
    }
    m.box(0, 6.3, 0, 8.8, 0.16, 0.18, S.timberDark);
    // roof battens and the first courses of tiles on the camera side
    for (let i = 1; i <= 3; i++)
      m.box(0, 3.0 + i * 0.82 + 0.1, 3.7 - i * 0.9, 8.5, 0.09, 0.12, S.timber);
    m.xf(
      1.9,
      3.62,
      2.95,
      () => m.box(0, 0, 0, 4.4, 0.1, 1.7, S.roof, { surf: 'roof' }),
      0,
      0.74,
    );
    m.box(-2.5, 0.3, 3.69, 3.0, 2.6, 0.04, S.ply, { surf: 'wood' });
    m.box(-4.39, 0.3, 1.5, 0.04, 2.6, 3.0, S.ply, { surf: 'wood' });
    // inside: a pallet of blocks, plasterboard, a trestle
    m.box(1.8, 0.3, -0.8, 1.2, 0.8, 1.0, S.concrete);
    m.box(-1.2, 0.3, 0.9, 2.2, 0.35, 1.2, S.concreteLight);
    m.box(1.0, 0.3, 1.6, 1.4, 0.7, 0.5, S.blue);
  },
  motor_grader(m) {
    for (const x of [3.7, -2.2, -3.65])
      for (const s of [-1, 1])
        wheel(m, x, s * 0.98, 0.65, 0.42, { hub: S.white });
    // long arched neck to the front axle
    beam(m, 3.9, 1.05, 2.5, 2.0, 0, 0.4, 0.4, 0.55, W, P);
    beam(m, 2.5, 2.0, 0.0, 1.7, 0, 0.4, 0.5, 0.6, W, P);
    m.box(3.7, 0.55, 0, 0.45, 0.4, 1.5, S.steelDark);
    m.box(4.3, 0.5, 0, 0.3, 0.5, 1.9, S.steelDark);
    // the mouldboard under the middle, set at an angle
    m.xf(
      0.7,
      0,
      0,
      () => {
        beam(m, 0.24, 0.06, -0.02, 0.45, 0, 0.14, 0.14, 2.9, W, {
          pins: false,
          paint: true,
        });
        beam(m, -0.02, 0.42, 0.22, 0.92, 0, 0.14, 0.12, 2.9, W, {
          pins: false,
          paint: true,
        });
        m.box(0.3, 0, 0, 0.1, 0.1, 3.02, S.galv, { mat: 'metal' });
      },
      -0.5,
    );
    m.cyl(0.7, 0.9, 0, 0.75, 0.75, 0.16, 14, S.dark);
    for (const s of [-1, 1]) ram(m, 1.6, 2.0, 0.75, 1.05, s * 0.45, 0.08);
    pod(m, -3.6, -1.9, 1.0, 2.2, 1.75, W, { ...P, soft: 0.35 });
    grille(m, -3.63, 1.25, 0, 0.65, 1.1);
    cab(m, -1.05, 1.25, 0, 1.55, 2.15, 1.6, W, { paint: true, glass0: 0.2 });
    fender(m, -2.2, 0.65, 0.98, 0.46, W, P);
    fender(m, -3.65, 0.65, 0.98, 0.46, W, P);
    beam(m, -4.4, 0.95, -4.55, 0.15, 0, 0.22, 0.12, 1.5, S.steelDark, {
      pins: false,
    });
    exhaust(m, -2.3, 2.15, -0.55, 1.0, 0.1);
    beacon(m, -1.3, 3.4, 0, 0.09);
    lamps(m, 4.46, 0.7, 0.7, 0.14);
  },
  // ---------------------------------------------------------------- tier 17 / 18
  drill_rig(m) {
    for (const s of [-1, 1]) track(m, -1.2, s * 1.1, 5.0, 0.95, 0.65);
    m.box(-1.2, 0.5, 0, 3.4, 0.45, 1.5, S.steelDark);
    pod(m, -4.1, -0.6, 0.95, 2.45, 2.2, M.drill, { soft: 0.35 });
    pod(m, -4.65, -3.9, 0.95, 2.1, 1.9, S.steelDark, { soft: 0.25 });
    grille(m, -4.66, 1.1, 0, 0.75, 1.2);
    cab(m, 0.6, 0.95, 0.65, 1.5, 1.95, 1.3, M.drill, { glass0: 0.25 });
    for (const s of [-1, 1])
      m.cyl(-2.9, 2.75, s * 0.5, 0.32, 0.32, 1.4, 10, S.galv, {
        axis: 'x',
        mat: 'metal',
      });
    exhaust(m, -1.4, 2.4, -0.7, 0.9, 0.14);
    beam(m, 0.2, 1.6, 3.9, 1.8, -0.35, 0.42, 0.36, 0.4, S.steelDark);
    ram(m, 0.8, 1.2, 3.2, 1.6, -0.35, 0.11);
    m.box(4.2, 0, 0, 1.05, 0.25, 1.05, S.dark);
    hazardZ(m, 4.2, 0.02, 0.54, 0.2, 1.0, 4);
    mast(m, 4.2, 0, 0.25, 8.45, 0.85, 0.14, S.galv, { step: 1.4 });
    m.cyl(4.2, 0.25, 0, 0.12, 0.12, 8.2, 8, S.chrome);
    pod(m, 3.7, 4.7, 6.3, 7.6, 0.9, M.drill);
    m.box(4.2, 8.65, 0, 0.9, 0.35, 0.7, S.dark);
    railX(m, -3.9, -0.9, -1.05, 2.45, 0.7, S.hivis, 0.06);
  },
  mixer_truck(m) {
    mixerTruck(m);
  },
  excavator(m) {
    excavator(m);
  },
  house_shell(m) {
    m.box(0, 0, 0, 10, 0.25, 8, S.concrete);
    brickWalls(m, 9.6, 7.6, 0.25, 2.6, 0.3, S.brick);
    m.box(0, 2.85, 0, 9.6, 0.25, 7.6, S.concrete, { surf: 'sand' });
    brickWalls(m, 9.6, 7.6, 3.1, 2.5, 0.3, 0xc46a3e);
    // trusses, half the roof already tiled
    for (const x of [-4.4, -3.1, -1.8]) {
      barZ(m, -3.8, 5.6, 0, 6.92, x, 0.15, 0.12, S.timberDark);
      barZ(m, 3.8, 5.6, 0, 6.92, x, 0.15, 0.1, S.timberDark);
    }
    m.box(-3.0, 6.83, 0, 3.0, 0.16, 0.18, S.timberDark);
    for (const s of [-1, 1]) {
      m.xf(
        2.2,
        6.25,
        s * 1.95,
        () => m.box(0, 0, 0, 5.4, 0.14, 4.1, S.roof, { surf: 'roof' }),
        0,
        s * 0.335,
      );
      barZ(m, s * 3.8, 5.6, 0, 6.92, 4.7, 0.2, s > 0 ? 0.1 : 0.13, S.cream);
    }
    m.box(2.2, 6.84, 0, 5.5, 0.16, 0.34, S.darkRed);
    m.box(3.4, 6.0, -1.6, 0.8, 1.0, 0.7, S.brick, { surf: 'brick' });
    // scaffold along the front (+Z) with boards and netting
    for (let x = -4.5; x <= 4.51; x += 1.8)
      m.box(x, 0.25, 4.14, 0.08, 5.9, 0.08, S.galv);
    for (const y of [2.8, 5.6]) {
      m.box(0, y, 4.14, 9.2, 0.06, 0.06, S.galv);
      m.box(0, y + 0.06, 4.0, 9.1, 0.06, 0.34, S.ply, { surf: 'wood' });
    }
    netting(m, -2.25, 3.1, 4.18, 4.5, 2.4);
  },
  articulated_hauler(m) {
    for (const x of [3.8, -1.5, -3.6])
      for (const s of [-1, 1])
        wheel(m, x, s * 1.25, 0.9, 0.72, { hub: S.white });
    for (const x of [3.8, -1.5, -3.6]) fender(m, x, 0.9, 1.3, 0.76, S.dark);
    pod(m, 3.0, 5.3, 0.9, 2.15, 1.7, W, { ...P, soft: 0.4 });
    grille(m, 5.31, 1.05, 0, 0.8, 1.2);
    m.box(5.25, 0.65, 0, 0.35, 0.4, 3.0, S.steelDark, { mat: 'metal' });
    lamps(m, 5.42, 0.75, 1.15);
    cab(m, 2.35, 1.45, 0, 1.65, 2.25, 1.9, W, { paint: true, glass0: 0.22 });
    pod(m, 1.3, 3.2, 0.9, 1.45, 2.0, S.steelDark);
    // articulation joint
    m.cyl(0.9, 0.9, 0, 0.5, 0.5, 0.9, 10, S.dark);
    hazardZ(m, 0.9, 1.0, 0.52, 0.3, 0.9, 4);
    m.box(-2.3, 1.0, 0, 5.4, 0.5, 1.2, S.steelDark);
    // flared body
    hull(
      m,
      [
        [-5.3, 2.0, 2.3, 2.5],
        [-4.0, 1.5, 1.8, 2.4],
        [0.3, 1.6, 1.9, 2.4],
      ],
      W,
      P,
    );
    for (const s of [-1, 1]) {
      hull(
        m,
        [
          [-5.45, 2.0, 2.75, 0.2, s * 1.55],
          [-4.0, 1.6, 2.95, 0.2, s * 1.55],
          [0.4, 1.7, 3.15, 0.2, s * 1.55],
        ],
        W,
        P,
      );
      m.xf(
        -2.4,
        1.92,
        s * 1.35,
        () => m.box(0, -0.08, 0, 5.0, 0.16, 0.55, W, P),
        0,
        -s * 0.5,
      );
      for (const x of [-4.0, -2.4, -0.8])
        m.box(x, 1.75, s * 1.69, 0.18, 1.1, 0.07, W, P);
    }
    m.box(0.45, 1.7, 0, 0.24, 1.9, 3.1, W, P);
    hull(
      m,
      [
        [0.3, 3.5, 3.66, 3.0],
        [1.5, 3.72, 3.84, 2.6],
      ],
      W,
      P,
    );
    rubbleLoad(m, -2.3, 2.0, 0, 2.6, 1.4, 1.45);
    for (const s of [-1, 1]) ram(m, 0.0, 1.1, -1.6, 1.9, s * 0.72, 0.13);
    exhaust(m, 3.25, 2.1, -0.75, 1.5, 0.11);
    beacon(m, 2.1, 3.7, 0);
    lamps(m, -5.36, 2.05, 1.0, 0.18, S.red);
  },
  big_excavator(m, _v, w, d, h) {
    m.fitted(w, d, h, excavator);
  },
  foundation_pit(m) {
    m.box(0, 0, 0, 12, 0.15, 9, S.dirtDark, { surf: 'dirt' });
    m.box(-0.6, 0.14, 0, 10, 0.05, 8, S.concreteDark, { surf: 'sand' });
    for (let i = 0; i < 8; i++)
      m.box(-0.6, 0.19, -3.6 + i * 1.03, 9.6, 0.06, 0.06, S.rust, {
        hard: true,
      });
    for (let i = 0; i < 9; i++)
      m.box(-4.9 + i * 1.08, 0.24, 0, 0.06, 0.06, 7.7, S.rust, { hard: true });
    // formwork walls with walers and props
    for (const s of [-1, 1]) {
      m.box(0, 0, s * 4.4, 12, 1.2, 0.2, S.ply, { surf: 'wood' });
      m.box(s * 5.9, 0, 0, 0.2, 1.2, 8.6, S.ply, { surf: 'wood' });
      m.box(0, 0.5, s * 4.53, 12, 0.14, 0.08, S.timberDark);
      m.box(0, 1.16, s * 4.4, 11.9, 0.08, 0.3, S.steelDark);
      for (const x of [-4.5, -1.5, 1.5, 4.5]) {
        m.box(x, 0, s * 4.58, 0.16, 1.22, 0.1, S.steelDark);
        barZ(m, s * 4.3, 0.95, s * 3.6, 0.15, x, 0.08, 0.08, S.galv);
      }
    }
    // column cages, a puddle, a stack of bars and a ladder out
    for (const x of [-3.6, -0.6, 2.4])
      for (const z of [-1.8, 1.8]) {
        for (const sx of [-1, 1])
          for (const sz of [-1, 1])
            m.box(x + sx * 0.3, 0.2, z + sz * 0.3, 0.07, 1.0, 0.07, S.rust, {
              hard: true,
            });
        m.box(x, 0.9, z, 0.72, 0.05, 0.72, S.rust, { hard: true });
      }
    m.box(3.9, 0.19, 2.4, 1.9, 0.02, 2.0, S.water, { mat: 'glass' });
    m.box(4.4, 0.19, -2.2, 0.7, 0.7, 2.2, 0x8a4a2e);
    ladder(m, -5.0, 4.2, 0.2, 1.2);
  },
  pump_truck(m) {
    pumpTruck(m);
  },
  // ---------------------------------------------------------------- tier 19
  mining_dozer(m, _v, w, d, h) {
    m.fitted(w, d, h, (q) => dozer(q, false));
  },
  truck_crane(m) {
    axles(m, [4.6, 3.2, -2.6, -4.0], 1.15, 0.65, 0.46, S.white);
    for (const x of [4.6, 3.2, -2.6, -4.0])
      fender(m, x, 0.65, 1.15, 0.5, S.dark);
    pod(m, -6.2, 6.0, 0.95, 1.45, 2.3, W, P);
    cab(m, 5.75, 0.9, 0.55, 1.6, 1.85, 1.35, W, { paint: true, glass0: 0.4 });
    lamps(m, 6.55, 1.2, 0.85);
    outrigger(m, 1.0, 1.55, 0.95, 0.55);
    outrigger(m, -5.6, 1.55, 0.95, 0.55);
    m.cyl(-2.6, 1.4, 0, 1.15, 1.15, 0.35, 14, S.dark);
    pod(m, -4.4, -1.2, 1.7, 2.6, 2.3, W, P);
    pod(m, -6.1, -4.3, 1.55, 2.75, 2.45, S.dark, { soft: 0.35 });
    hazardX(m, -6.12, 2.0, 0, 0.35, 2.1, 8);
    cab(m, -1.9, 1.75, 0.9, 1.15, 1.45, 0.75, W, { paint: true, glass0: 0.3 });
    // telescopic boom lying forward over the cab
    beam(m, -4.2, 2.95, 1.6, 3.2, -0.35, 0.85, 0.8, 0.8, W, P);
    beam(m, 1.4, 3.19, 4.8, 3.36, -0.35, 0.62, 0.6, 0.6, S.galv, {
      mat: 'metal',
    });
    beam(m, 4.6, 3.35, 6.5, 3.44, -0.35, 0.45, 0.42, 0.44, W, P);
    ram(m, -2.4, 1.9, 0.6, 2.75, -0.35, 0.2);
    m.box(6.55, 2.2, -0.35, 0.07, 1.2, 0.07, S.dark);
    pod(m, 6.3, 6.8, 1.6, 2.25, 0.45, S.yellow);
    beacon(m, 5.4, 2.75, 0.55);
  },
  self_erecting_crane(m) {
    pod(m, -5.6, -2.4, 0.25, 1.0, 2.4, W, P);
    for (const s of [-1, 1]) {
      m.box(-4.0, 0.3, s * 1.6, 0.4, 0.3, 1.0, S.steelDark);
      m.cyl(-5.4, 0, s * 1.6, 0.4, 0.4, 0.14, 10, S.dark);
      m.cyl(-2.6, 0, s * 1.6, 0.4, 0.4, 0.14, 10, S.dark);
      m.box(-4.0, 0.14, s * 1.75, 3.2, 0.26, 0.3, W, P);
    }
    for (let i = 0; i < 3; i++)
      m.box(
        -5.5 + i * 0.5,
        1.0,
        0,
        0.42,
        1.1,
        2.6,
        i % 2 ? S.concreteDark : S.concrete,
      );
    mast(m, -4.0, 0, 1.0, 20.3, 1.2, 0.17, W, { paint: true, step: 1.8 });
    pod(m, -4.7, -3.3, 21.2, 21.7, 1.4, S.dark);
    m.box(-4.0, 21.7, 0, 0.25, 0.3, 0.25, W, P);
    jib(m, -4.0, 7.0, 20.6, 0.9, 0.7, 0.12, W, { paint: true, step: 1.1 });
    bar(m, -4.0, 21.9, 3.0, 21.3, 0, 0.07, 0.07, S.dark, { hard: true });
    bar(m, -5.4, 2.0, -4.0, 21.9, 0, 0.07, 0.05, S.dark, { hard: true });
    m.box(3.0, 20.25, 0, 0.7, 0.34, 0.85, S.dark);
    m.box(3.0, 8.0, 0, 0.05, 12.25, 0.05, S.dark);
    pod(m, 2.75, 3.25, 7.25, 8.0, 0.35, S.yellow);
    m.box(3.0, 6.4, 0, 1.6, 0.6, 1.2, S.concreteLight);
    beacon(m, -4.0, 21.7, 0.5, 0.12);
  },
  apartment_frame(m) {
    frame(m, 14, 12, 4, 3.4, 3, 3);
    m.box(4.0, 0.3, -3.0, 3.0, 13.6, 3.0, S.concreteDark);
    rebar(m, [-6.4, 0, 6.4], [-5.4, 0, 5.4], 13.9, 0.1);
    railX(m, -6.9, 6.9, 5.95, 13.9, 0.09, S.hivis, 0.07);
    netting(m, -3.2, 3.7, 6.03, 7.0, 3.1);
    netting(m, 3.4, 7.1, 6.03, 5.4, 3.1, S.blue);
    deckLitter(m, 13, 11, 13.9);
  },
  // ---------------------------------------------------------------- tier 20
  haul_truck(m) {
    haulTruck(m, true, false);
  },
  rock_crusher(m) {
    for (const s of [-1, 1]) track(m, 0, s * 2.2, 9.0, 1.45, 1.2);
    pod(m, -6.0, 6.0, 1.4, 2.4, 3.6, S.steelDark);
    // feed hopper full of rock, jaw housing with its flywheels, discharge belt
    hull(
      m,
      [
        [-7.4, 4.4, 7.0, 4.4],
        [-6.0, 3.6, 6.4, 3.8],
        [-2.6, 3.6, 6.4, 3.8],
        [-2.0, 4.4, 6.0, 3.2],
      ],
      M.crusher,
    );
    pod(m, -5.6, -3.2, 2.4, 3.7, 2.6, S.steelDark);
    rubbleLoad(m, -4.6, 5.9, 0, 2.3, 1.5, 1.6, S.rubble);
    pod(m, -1.8, 1.8, 2.4, 6.2, 3.0, M.crusher, { soft: 0.6 });
    for (const s of [-1, 1]) {
      m.cyl(0.3, 4.5, s * 1.72, 1.35, 1.35, 0.32, 16, S.steelDark, {
        axis: 'z',
        mat: 'metal',
      });
      m.cyl(0.3, 4.5, s * 1.93, 0.4, 0.4, 0.1, 10, S.yellow, { axis: 'z' });
    }
    pod(m, -1.6, 1.6, 6.2, 8.2, 3.2, M.crusher, { soft: 0.5 });
    grille(m, 1.61, 6.5, 0, 1.3, 2.4);
    railX(m, -1.6, 1.6, 1.55, 8.2, 0.8, S.hivis, 0.08);
    exhaust(m, -0.8, 8.0, -0.9, 1.0, 0.22);
    beam(m, 2.0, 1.7, 8.3, 4.9, 0, 0.45, 0.4, 1.5, S.steelDark);
    beam(m, 2.1, 2.05, 8.3, 5.2, 0, 0.12, 0.12, 1.1, S.rubber, {
      pins: false,
    });
    for (const [x, r] of [
      [3.6, 0.45],
      [5.2, 0.55],
      [6.9, 0.4],
    ])
      m.ball(x, 2.2 + (x - 2.1) * 0.51 + r * 0.7, 0, r, r * 0.8, r, S.rubble, {
        jitter: 0.25,
        seed: 4,
        seg: 6,
        rings: 4,
        hard: true,
      });
    hazardX(m, -6.02, 1.6, 0, 0.45, 3.2, 10);
  },
  apartment_shell(m) {
    m.box(0, 0, 0, 15.6, 12.8, 11.6, S.cream, { wall: true });
    m.box(0, 0, 0, 15.9, 0.6, 11.9, S.concreteDark);
    for (const y of [6.4, 12.6])
      m.box(0, y, 0, 15.8, 0.3, 11.8, S.concreteLight);
    frame(m, 15.6, 11.6, 2, 3.2, 4, 3, 12.9);
    m.box(4.5, 12.9, -2.5, 3.0, 6.4, 3.0, S.concreteDark);
    railX(m, -7.6, 7.6, 5.6, 19.6, 0.4, S.hivis, 0.08);
    for (let x = -7.2; x <= 7.21; x += 2.4)
      m.box(x, 0, 6.15, 0.1, 19.2, 0.1, S.galv);
    for (let y = 2.0; y < 19; y += 2.0) {
      m.box(0, y, 6.15, 14.6, 0.07, 0.07, S.galv);
      m.box(0, y + 0.07, 6.02, 14.5, 0.07, 0.36, S.ply);
    }
    netting(m, -3.6, 8.0, 6.24, 7.2, 4.0);
    netting(m, 4.8, 14.0, 6.24, 4.8, 4.0, S.blue);
    deckLitter(m, 14.6, 10.6, 19.6);
  },
  lowboy(m) {
    lowboy(m);
  },
  // ---------------------------------------------------------------- tier 21
  mobile_crane(m) {
    axles(m, [-7.2, -5.8, -2.0, -0.6, 1.0], 1.2, 0.68, 0.46, S.white);
    for (const x of [-7.2, -5.8, -2.0, -0.6, 1.0])
      fender(m, x, 0.68, 1.2, 0.5, S.dark);
    pod(m, -8.6, 3.0, 1.0, 1.6, 2.4, W, P);
    cab(m, 3.4, 0.95, 0.55, 1.8, 2.0, 1.4, W, { paint: true, glass0: 0.4 });
    lamps(m, 4.32, 1.3, 0.9);
    outrigger(m, 2.0, 1.6, 1.0, 0.6);
    outrigger(m, -8.2, 1.6, 1.0, 0.6);
    m.cyl(-5.4, 1.5, 0, 1.22, 1.22, 0.4, 14, S.dark);
    pod(m, -7.6, -3.6, 1.85, 2.9, 2.5, W, P);
    pod(m, -9.0, -7.2, 1.8, 3.2, 2.85, S.dark, { soft: 0.4 });
    hazardX(m, -9.02, 2.3, 0, 0.4, 2.5, 10);
    cab(m, -3.9, 1.95, 1.05, 1.3, 1.85, 0.8, W, { paint: true, glass0: 0.3 });
    const ang = (66 * Math.PI) / 180;
    const foot: [number, number] = [-5.0, 2.9];
    const tip = (L: number): [number, number] => [
      foot[0] + Math.cos(ang) * L,
      foot[1] + Math.sin(ang) * L,
    ];
    const [x1, y1] = tip(11);
    const [x2, y2] = tip(21);
    const [x3, y3] = tip(29.3);
    beam(m, foot[0], foot[1], x1, y1, 0, 1.05, 0.95, 1.0, W, P);
    beam(m, ...tip(10.4), x2, y2, 0, 0.75, 0.7, 0.75, S.galv, { mat: 'metal' });
    beam(m, ...tip(20.4), x3, y3, 0, 0.55, 0.45, 0.55, W, P);
    ram(m, -3.4, 2.9, ...tip(8), 0, 0.3);
    m.box(x3 + 0.45, 6.0, 0, 0.07, y3 - 6.2, 0.07, S.dark);
    pod(m, x3 + 0.1, x3 + 0.8, 4.9, 6.1, 0.55, S.yellow);
    beacon(m, 3.2, 2.95, 0.55, 0.14);
  },
  batching_plant(m) {
    // mixing tower on legs with its bands, the control cabin and the belt up from the bins
    for (const x of [-6.6, -1.4])
      for (const z of [-2.6, 2.6]) m.box(x, 0, z, 0.55, 6.0, 0.55, S.steelDark);
    for (const z of [-2.6, 2.6]) {
      bar(m, -6.4, 0.4, -1.6, 5.6, z, 0.25, 0.2, S.steelDark);
    }
    m.box(-4.0, 6.0, 0, 6.0, 9.6, 6.0, S.white);
    m.box(-4.0, 6.0, 0, 6.14, 0.8, 6.14, S.blue);
    m.box(-4.0, 13.4, 0, 6.12, 0.8, 6.12, S.blue);
    for (const x of [-5.4, -2.6])
      m.box(x, 9.4, 3.02, 1.4, 1.6, 0.06, S.pane, { mat: 'glass' });
    m.cyl(-4.0, 3.2, 0, 0.5, 2.0, 2.8, 10, S.steel);
    m.box(-4.0, 15.6, 0, 5.2, 2.9, 5.2, S.grey, { taper: 0.82 });
    railX(m, -6.1, -1.9, 2.1, 18.5, 1.0, S.hivis, 0.1);
    for (const z of [-2.9, 2.9]) {
      m.cyl(-7.45, 1.9, z, 0.4, 1.5, 1.6, 12, S.light);
      m.cyl(-7.45, 3.5, z, 1.5, 1.5, 15.6, 12, S.light, { mat: 'metal' });
      for (const y of [8, 13])
        m.cyl(-7.45, y, z, 1.53, 1.53, 0.2, 12, S.steelDark, { caps: false });
      m.cyl(-7.45, 19.1, z, 1.5, 0.3, 0.6, 12, S.light);
      for (const s of [-1, 1])
        m.box(-7.45 + s * 1.0, 0, z, 0.24, 2.6, 0.24, S.galv);
      ladder(m, -7.45, z + 1.54, 3.5, 19);
    }
    // aggregate bins with sand and gravel heaps in them
    for (let i = 0; i < 3; i++) {
      const x = 2.0 + i * 2.8;
      m.box(x - 1.35, 0, -2.6, 0.24, 3.0, 4.2, S.concrete);
      rubbleLoad(m, x, 0, -2.6, 1.25, 2.6, 1.9, [S.sand, S.gravel, S.dirt][i]);
    }
    m.box(8.95, 0, -2.6, 0.1, 3.0, 4.2, S.concrete);
    m.box(4.8, 0, -4.8, 8.4, 3.4, 0.3, S.concreteDark);
    beam(m, 5.0, 2.6, -1.2, 14.2, 0.9, 0.55, 0.55, 1.2, S.steelDark);
    beam(m, 5.0, 3.0, -1.2, 14.6, 0.9, 0.14, 0.14, 0.9, S.rubber, {
      pins: false,
    });
    for (const x of [1.0, 3.8])
      m.box(x, 0, 0.9, 0.24, x > 2 ? 3.0 : 8.3, 0.24, S.galv);
    pod(m, 1.0, 5.4, 0.3, 3.1, 2.2, S.white, { z: 3.6 });
    m.box(3.2, 1.3, 4.72, 3.4, 1.0, 0.04, S.pane, { mat: 'glass' });
    m.box(3.2, 3.1, 3.6, 4.6, 0.18, 2.4, S.blue);
  },
  office_frame(m) {
    const xs = [-8.6, -3.4, 3.4, 8.6];
    for (const x of xs)
      for (const z of xs) m.box(x, 0, z, 0.55, 24, 0.55, S.primer);
    for (let f = 1; f <= 5; f++) {
      const y = f * 4;
      for (const z of [-8.6, 8.6])
        m.box(0, y - 0.5, z, 17.6, 0.45, 0.38, S.primer);
      for (const x of [-8.6, 8.6])
        m.box(x, y - 0.5, 0, 0.38, 0.45, 17.6, S.primer);
      for (const z of [-3.4, 3.4])
        m.box(0, y - 0.5, z, 17.4, 0.4, 0.3, S.primer);
      if (f <= 3) m.box(0, y - 0.05, 0, 17.6, 0.2, 17.6, S.concrete);
    }
    for (let f = 0; f < 3; f++) {
      bar(m, -8.6, f * 4 + 0.3, -3.4, f * 4 + 3.4, 8.75, 0.22, 0.14, S.primer);
      barZ(m, -8.6, f * 4 + 0.3, -3.4, f * 4 + 3.4, 8.75, 0.22, 0.14, S.primer);
    }
    netting(m, 3.0, 4.2, 8.9, 11.2, 3.4);
    deckLitter(m, 17, 17, 12.15);
    for (const x of [-6, 0, 6]) m.box(x, 20, 0, 0.4, 0.4, 17.0, S.rust);
    railX(m, -8.8, 8.8, 8.8, 12.15, 1.0, S.hivis, 0.1);
  },
  // ---------------------------------------------------------------- tier 22
  highrise_shell(m) {
    highrise(m, 20, 20, 44, 30, 4, S.light);
  },
  mining_shovel(m) {
    for (const s of [-1, 1]) track(m, -2.0, s * 3.7, 9.4, 2.3, 2.4);
    pod(m, -5.0, 1.0, 1.4, 2.6, 5.2, S.steelDark);
    m.cyl(-2.4, 2.5, 0, 2.6, 2.6, 0.7, 16, S.dark);
    // machine house, counterweight, roof with fans and vents
    pod(m, -7.6, 0.4, 3.2, 7.4, 7.6, M.shovel, { soft: 0.9 });
    pod(m, -8.9, -7.0, 2.9, 6.6, 7.2, S.steelDark, { soft: 0.8 });
    hazardX(m, -8.93, 4.2, 0, 0.9, 6.0, 14);
    for (const s of [-1, 1])
      for (let i = 0; i < 6; i++)
        m.box(-5.8 + i * 0.6, 4.2, s * 3.82, 0.34, 2.2, 0.06, S.dark);
    pod(m, -6.6, -1.6, 7.4, 8.4, 5.0, S.white, { soft: 0.4 });
    for (const x of [-5.6, -3.4])
      for (const z of [-1.2, 1.2]) {
        m.cyl(x, 8.4, z, 0.9, 0.9, 0.24, 14, S.steelDark);
        m.cyl(x, 8.64, z, 0.3, 0.3, 0.1, 8, S.dark);
      }
    exhaust(m, -6.4, 8.2, -2.0, 1.8, 0.3);
    cab(m, -0.4, 7.4, 2.5, 2.3, 2.6, 2.2, M.shovel, { glass0: 0.25 });
    beacon(m, -0.8, 10.0, 2.5, 0.25);
    railX(m, -7.2, -1.8, -3.6, 7.4, 1.1, S.hivis, 0.12);
    railZ(m, -7.2, -3.5, 3.5, 7.4, 1.1, S.hivis, 0.12);
    ladder(m, -4.4, 3.92, 0.4, 3.4, S.galv, 0.8);
    // gantry, boom, dipper stick and the great bucket
    for (const s of [-1, 1]) {
      beam(m, -2.6, 7.4, -1.6, 14.4, s * 1.6, 0.5, 0.4, 0.4, S.steelDark);
      bar(m, -1.6, 14.4, -6.6, 8.2, s * 1.6, 0.16, 0.16, S.dark);
      bar(m, -1.6, 14.5, 5.9, 13.4, s * 1.2, 0.18, 0.18, S.dark);
    }
    m.box(-1.6, 14.2, 0, 0.6, 0.6, 3.9, S.steelDark);
    beam(m, 0.4, 5.2, 6.2, 13.0, 0, 1.6, 1.2, 1.8, M.shovel);
    beam(m, 2.9, 8.4, 8.2, 4.0, 0, 1.0, 0.9, 2.6, S.steelDark);
    for (const s of [-1, 1]) ram(m, 1.0, 4.6, 6.2, 5.4, s * 1.5, 0.32);
    bucket(m, 6.9, 0.3, 0, 4.0, 4.6, 5.0, M.shovel, { teeth: 5 });
    rubbleLoad(m, 8.7, 0.7, 0, 1.5, 2.6, 2.0, S.rubble);
    lamps(m, 0.42, 6.7, 2.0, 0.5);
  },
  tower_crane_s(m, _v, w, d, h) {
    towerCrane(m, { w, d, h, cj: 0.28 });
  },
  conveyor(m) {
    const y = (x: number) => 1.2 + ((x + 10.6) * (8.4 - 1.2)) / 21;
    // side guards, the belt with its load, trestle legs, drive drum and hoppers
    for (const s of [-1, 1])
      bar(m, -10.6, 1.45, 10.4, 8.65, s * 0.86, 0.5, 0.16, S.yellow);
    bar(m, -10.6, 1.1, 10.4, 8.3, 0, 0.5, 1.5, M.conveyor);
    bar(m, -10.6, 1.68, 10.4, 8.88, 0, 0.16, 1.3, S.rubber);
    for (const x of [-6, -1, 4, 8]) {
      for (const s of [-1, 1]) {
        m.box(x, 0, s * 1.15, 0.6, 0.18, 0.5, S.concrete);
        m.box(x, 0.18, s * 1.1, 0.28, y(x) - 0.55, 0.28, M.conveyor);
      }
      m.box(x, y(x) - 0.65, 0, 0.24, 0.24, 2.4, M.conveyor);
      if (y(x) > 4)
        barZ(m, -1.1, 0.4, 1.1, y(x) - 0.9, x, 0.14, 0.14, S.steelDark);
    }
    m.cyl(-10.6, 1.2, 0, 0.55, 0.55, 1.9, 12, S.steelDark, { axis: 'z' });
    m.cyl(10.4, 8.4, 0, 0.6, 0.6, 1.9, 12, S.steelDark, { axis: 'z' });
    hull(
      m,
      [
        [-10.8, 2.0, 3.2, 2.4],
        [-8.6, 2.6, 3.2, 1.8],
      ],
      S.yellow,
    );
    pod(m, 9.7, 11.1, 7.4, 9.0, 0.7, S.yellow, { z: -1.25 });
    for (let i = 0; i < 9; i++) {
      const x = -8 + i * 2.15;
      const r = 0.3 + ((i * 7) % 5) * 0.06;
      m.ball(
        x,
        y(x) + 0.7 + r * 0.3,
        (i % 3) * 0.18 - 0.18,
        r * 1.4,
        r * 0.8,
        r,
        0xa8704a,
        {
          jitter: 0.25,
          seed: 5 + i,
          seg: 6,
          rings: 4,
          hard: true,
          mat: 'matte',
        },
      );
    }
  },
  // ---------------------------------------------------------------- tier 23
  highrise_tall(m) {
    highrise(m, 24, 24, 60, 44, 4, S.glass);
  },
  titan_truck(m, _v, w, d, h) {
    m.fitted(w, d, h, (q) => haulTruck(q, false, true));
  },
  crawler_crane(m) {
    for (const s of [-1, 1]) track(m, -6.0, s * 2.9, 9.0, 1.5, 1.6);
    pod(m, -8.0, -4.0, 0.8, 2.3, 4.2, S.steelDark);
    pod(m, -10.6, -3.4, 2.2, 5.0, 4.6, W, { ...P, soft: 0.6 });
    pod(m, -12.6, -10.0, 1.8, 4.8, 5.2, S.dark, { soft: 0.6 });
    hazardX(m, -12.63, 2.6, 0, 0.6, 4.4, 12);
    cab(m, -2.8, 2.3, 2.05, 1.6, 2.1, 1.3, W, { paint: true, glass0: 0.25 });
    for (let i = 0; i < 5; i++)
      m.box(-9.2 + i * 0.6, 5.0, -0.8, 0.3, 0.05, 2.2, S.dark);
    const ang = Math.atan2(36, 15.5);
    const L = Math.hypot(36, 15.5);
    raisedBoom(m, -3.5, 3.0, L, ang, 1.8, 1.6, 0.24, true);
    const tx = -3.5 + 15.5;
    const ty = 3.0 + 36;
    pod(m, tx - 0.7, tx + 0.7, ty - 0.6, ty + 1.0, 1.4, W, P);
    for (const s of [-1, 1]) {
      beam(m, -8.0, 5.0, -6.5, 9.0, s * 1.2, 0.35, 0.28, 0.28, S.steelDark);
      bar(m, -6.5, 9.0, tx, ty, s * 0.5, 0.1, 0.08, S.dark, { hard: true });
    }
    m.box(tx + 0.4, 12.9, 0, 0.08, ty - 0.6 - 12.9, 0.08, S.dark);
    pod(m, tx - 0.05, tx + 0.85, 12.0, 12.9, 0.6, S.yellow);
    m.box(tx + 0.4, 10.6, 0, 1.6, 1.4, 1.6, S.concreteLight);
    beacon(m, tx, ty + 1.0, 0, 0.2);
  },
  tower_crane(m, _v, w, d, h) {
    towerCrane(m, { w, d, h, cj: 0.27 });
  },
  // ---------------------------------------------------------------- tier 24
  skyscraper_core(m) {
    highrise(m, 28, 28, 50, 28, 4, S.light);
    m.box(0, 48, 0, 12, 28, 12, S.concreteDark);
    for (let y = 56; y < 76; y += 4)
      m.box(0, y, 0, 12.3, 0.3, 12.3, S.concrete);
    m.box(0, 76, 0, 14, 3.2, 14, S.machine);
    for (const s of [-1, 1]) {
      m.box(0, 77.6, s * 7.15, 14.2, 2.2, 0.1, S.hivis);
      for (let x = -6; x <= 6; x += 3)
        m.box(x, 76, s * 7.24, 0.3, 4.0, 0.1, S.steelDark);
    }
    rebar(m, [-4.5, -1.5, 1.5, 4.5], [-4.5, 4.5], 79.2, 0.8);
    m.box(-3, 79.2, 0, 3, 0.5, 5, S.blue);
    m.box(4, 79.2, 1, 1.5, 0.8, 1.5, S.dark);
  },
  dragline(m) {
    m.cyl(-4.0, 0, 0, 6.5, 6.5, 1.2, 20, S.steelDark, { mat: 'metal' });
    for (const s of [-1, 1]) {
      pod(m, -7.4, -0.6, 0.0, 1.2, 1.8, S.dark, { z: s * 6.1, soft: 0.6 });
      m.box(-4.0, 0.9, s * 5.4, 1.4, 1.6, 1.0, M.dragline);
    }
    pod(m, -11.4, 1.0, 1.2, 7.2, 9.0, S.white, { soft: 1.2 });
    pod(m, -13.6, -10.4, 1.8, 6.0, 8.2, S.steelDark, { soft: 0.9 });
    hazardX(m, -13.63, 3.2, 0, 1.0, 7.0, 14);
    for (const s of [-1, 1]) {
      m.box(-5.2, 5.6, s * 4.52, 11.0, 0.8, 0.06, M.dragline);
      for (let i = 0; i < 7; i++)
        m.box(-9.4 + i * 0.9, 2.6, s * 4.52, 0.5, 2.2, 0.06, S.dark);
    }
    pod(m, -10.0, -2.0, 7.2, 8.8, 7.0, M.dragline, { soft: 0.6 });
    for (const x of [-8.4, -5.8, -3.2]) {
      m.cyl(x, 8.8, 0, 1.0, 1.0, 0.3, 14, S.steelDark);
      m.cyl(x, 9.1, 0, 0.35, 0.35, 0.12, 8, S.dark);
    }
    cab(m, 1.6, 2.0, 3.0, 2.4, 2.5, 2.3, S.white, { glass0: 0.25 });
    beacon(m, 1.2, 4.5, 3.0, 0.3);
    for (const s of [-1, 1]) {
      bar(m, -3.0, 7.2, -1.0, 18.0, s * 3.0, 0.6, 0.55, M.dragline);
      bar(m, -8.0, 8.8, -1.0, 18.0, s * 3.0, 0.6, 0.45, M.dragline);
    }
    m.box(-1.0, 17.8, 0, 0.7, 0.7, 6.6, M.dragline);
    m.box(-1.0, 18.45, 0, 1.3, 1.25, 1.3, S.steelDark);
    const ang = (32 * Math.PI) / 180;
    const L = 15.4;
    raisedBoom(m, 1.0, 3.0, L, ang, 2.6, 2.0, 0.34, false, M.dragline);
    const tx = 1.0 + Math.cos(ang) * L;
    const ty = 3.0 + Math.sin(ang) * L;
    m.cyl(tx, ty, 0, 0.8, 0.8, 0.5, 12, S.yellow, { axis: 'z' });
    bar(m, tx, ty, -1.0, 18.4, 0, 0.14, 0.14, S.dark);
    bucket(m, 10.4, 0.3, 0, 4.0, 2.7, 3.4, S.machine, { teeth: 4 });
    rubbleLoad(m, 12.2, 0.6, 0, 1.4, 1.6, 1.4, S.rubble);
    m.box(tx - 0.3, 3.0, 0, 0.09, ty - 3.0, 0.09, S.dark);
    bar(m, 10.4, 2.2, 2.0, 3.0, 0, 0.14, 0.14, S.dark);
  },
  tower_crane_l(m, _v, w, d, h) {
    towerCrane(m, { w, d, h, cj: 0.27 });
  },
  // ---------------------------------------------------------------- tier 25
  tower_topping(m) {
    m.box(0, 0, 0, 31.6, 40, 31.6, S.glass, { wall: true });
    m.box(0, 40, 0, 26, 32, 26, S.glass, { wall: true });
    m.box(0, 0, 0, 32, 4.4, 32, S.concreteLight);
    for (const [y, w] of [
      [4.4, 32],
      [21, 31.9],
      [39.6, 31.9],
      [55, 26.3],
    ])
      m.box(0, y, 0, w, 0.6, w, S.concreteDark);
    railX(m, -15.4, 15.4, 15.4, 40, 1.4, S.hivis, 0.3);
    for (const x of [-10, 10])
      m.box(x, 40, 14.4, 5, 2.4, 2.2, x < 0 ? S.blue : S.white);
    const top = highrise(m, 20, 20, 88, 72, 4, S.glass);
    m.box(0, top, 0, 6.0, 1.0, 6.0, S.concrete);
    mast(m, 0, 0, 72 + 1, 96 - 73 - 3.5, 1.2, 0.18, S.yellow, { step: 1.8 });
    jib(m, 0, 9.5, 92.6, 0.9, 0.8, 0.14, S.yellow, { step: 1.4 });
    m.box(-2.5, 92.6, 0, 5.0, 0.4, 0.9, S.yellow);
    m.box(-4.0, 91.4, 0, 1.6, 1.2, 0.8, S.concrete);
    // the topping-out tree
    m.cyl(-6, top, -6, 0.9, 0.0, 2.6, 8, S.darkGreen);
    m.box(0, 95.4, 0, 0.4, 0.6, 0.4, S.yellow);
  },
  giant_tower_crane(m, _v, w, d, h) {
    towerCrane(m, { w, d, h, cj: 0.26 });
  },
  bucket_wheel(m) {
    for (const s of [-1, 1]) track(m, -2.0, s * 4.3, 10.4, 2.3, 2.8);
    pod(m, -5.6, 1.6, 1.6, 4.0, 6.4, S.steelDark, { soft: 0.6 });
    m.cyl(-2.0, 4.0, 0, 3.8, 3.8, 1.0, 18, S.dark, { mat: 'metal' });
    pod(m, -7.6, 1.6, 5.0, 9.0, 6.0, M.wheelBody, { soft: 0.9 });
    for (const s of [-1, 1])
      for (let i = 0; i < 7; i++)
        m.box(-6.2 + i * 0.8, 6.0, s * 3.02, 0.44, 2.0, 0.06, S.dark);
    // lattice mast
    mast(m, -2.5, 0, 9.0, 11.0, 2.2, 0.36, M.wheelBody, { step: 2.2 });
    pod(m, -4.0, -1.0, 20.0, 21.0, 3.0, S.dark);
    beacon(m, -2.5, 21.0, 0, 0.4);
    // wheel boom with its belt, the wheel and its buckets
    beam(m, 1.0, 7.4, 12.8, 5.6, 0, 1.6, 1.1, 2.0, M.wheelBody);
    beam(m, 1.0, 8.35, 12.0, 6.55, 0, 0.18, 0.18, 1.4, S.rubber, {
      pins: false,
    });
    for (let i = 0; i < 6; i++) {
      const x = 2.2 + i * 1.6;
      m.ball(x, 8.55 - (x - 1) * 0.163, 0, 0.55, 0.4, 0.5, 0xa8704a, {
        jitter: 0.25,
        seed: i,
        seg: 6,
        rings: 4,
        hard: true,
        mat: 'matte',
      });
    }
    m.cyl(13.6, 6.2, 0, 3.2, 3.2, 1.1, 18, M.wheel, { axis: 'z' });
    for (const s of [-1, 1]) {
      m.cyl(13.6, 6.2, s * 0.62, 2.2, 2.2, 0.1, 16, S.steelDark, { axis: 'z' });
      m.cyl(13.6, 6.2, s * 0.76, 0.9, 0.9, 0.16, 10, M.wheel, { axis: 'z' });
    }
    for (let i = 0; i < 9; i++)
      m.xf(
        13.6,
        6.2,
        0,
        () =>
          bucket(m, -0.85, 3.05, 0, 1.7, 1.1, 1.8, S.steelDark, { teeth: 3 }),
        0,
        0,
        (i / 9) * Math.PI * 2,
      );
    // counter boom, ballast and the stays
    beam(m, -5.0, 9.6, -15.5, 12.0, 0, 1.3, 1.1, 1.6, M.wheelBody);
    pod(m, -17.3, -14.5, 9.0, 13.0, 4.4, S.concrete, { soft: 0.5 });
    hazardX(m, -17.33, 10.4, 0, 0.8, 3.6, 10);
    for (const s of [-1, 1]) {
      bar(m, -2.5, 20.6, 12.0, 6.8, s * 0.8, 0.2, 0.2, S.dark);
      bar(m, -2.5, 20.6, -15.5, 13.0, s * 0.8, 0.2, 0.16, S.dark);
    }
    cab(m, 3.2, 7.6, 2.6, 2.0, 2.2, 1.4, S.white, { glass0: 0.3 });
    railX(m, -7.0, 1.0, -2.9, 9.0, 1.1, S.hivis, 0.14);
    ladder(m, -6.4, 3.1, 2.3, 5.0, S.galv, 0.8);
  },
};
