import { ConeGeometry, Matrix4 } from 'three';
import { Rng } from '../../../../../../shared/rng';
import { TENT_HALF } from '../yard';
import type { Local, V3 } from './shapes';

/**
 * Courtyard furniture of the hilltop (photos ref-60..63): park benches, the event marquees with trestle
 * tables, round flower beds. Each builder draws one item in its own `Local` (origin at the item, y up from
 * its ground; local +z = the front).
 */
const WOOD = '#8a5a33';
const IRON = '#2a2b2d';
const CANVAS = '#f5f5f1';
const CANVAS_UNDER = '#d9dad6';

/** Park bench: iron side frames, three seat slats, a two-slat backrest at -z; 1.8 m long. */
export function buildBench(l: Local): void {
  const L = 0.9;
  for (const x of [-L + 0.12, L - 0.12]) {
    l.box('metal', [x - 0.03, 0, -0.05], [x + 0.03, 0.43, 0.05], IRON);
    l.box('metal', [x - 0.03, 0.38, -0.24], [x + 0.03, 0.43, 0.22], IRON);
    l.box('metal', [x - 0.03, 0.43, -0.24], [x + 0.03, 0.85, -0.19], IRON);
    l.box('metal', [x - 0.03, 0, -0.2], [x + 0.03, 0.05, 0.2], IRON);
  }
  for (const z of [-0.16, -0.02, 0.12])
    l.box('paint', [-L, 0.43, z - 0.06], [L, 0.47, z + 0.06], WOOD);
  for (const y of [0.56, 0.72])
    l.box('paint', [-L, y - 0.05, -0.235], [L, y + 0.05, -0.2], WOOD);
}

/** A trestle table (2.4 x 0.8 m, top at 0.75 m) with a bench either side, along local x at z = `z`. */
function tableSet(l: Local, z: number): void {
  const L = 1.2;
  l.box('paint', [-L, 0.71, z - 0.4], [L, 0.75, z + 0.4], WOOD);
  for (const x of [-L + 0.25, L - 0.25]) {
    l.box('paint', [x - 0.04, 0, z - 0.32], [x + 0.04, 0.71, z - 0.26], WOOD);
    l.box('paint', [x - 0.04, 0, z + 0.26], [x + 0.04, 0.71, z + 0.32], WOOD);
  }
  for (const side of [-1, 1]) {
    const bz = z + side * 0.68;
    l.box('paint', [-L, 0.42, bz - 0.13], [L, 0.46, bz + 0.13], WOOD);
    for (const x of [-L + 0.2, L - 0.2])
      l.box(
        'paint',
        [x - 0.04, 0, bz - 0.04],
        [x + 0.04, 0.42, bz + 0.04],
        WOOD,
      );
  }
}

/**
 * Pagoda marquee (5 x 5 m, white): four poles, a scalloped valance, a roof that sweeps up from the eaves
 * to a peak (two slopes per side), open sides; two table sets under it.
 */
export function buildTent(l: Local): void {
  const H = TENT_HALF;
  const eave = 2.35;
  const kinkR = 1.05;
  const kinkY = 3.25;
  const peak = 4.3;
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ])
    l.box(
      'metal',
      [sx * H - 0.035, -0.5, sz * H - 0.035],
      [sx * H + 0.035, eave, sz * H + 0.035],
      '#e8e8e4',
    );
  // Roof: per side a lower trapezoid (eave -> kink) and an upper triangle (kink -> peak), both faces.
  const sides: [number, number][] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  for (const [nx, nz] of sides) {
    const r: [number, number] = [nz, -nx];
    const p = (half: number, s: number, y: number): V3 => [
      nx * half + r[0] * s,
      y,
      nz * half + r[1] * s,
    ];
    const lower = [
      p(H + 0.05, -H - 0.05, eave),
      p(H + 0.05, H + 0.05, eave),
      p(kinkR, kinkR, kinkY),
      p(kinkR, -kinkR, kinkY),
    ];
    const upper = [
      p(kinkR, -kinkR, kinkY),
      p(kinkR, kinkR, kinkY),
      [0, peak, 0] as V3,
    ];
    for (const pts of [lower, upper]) {
      const a = pts[0];
      const b = pts[1];
      const c = pts[2];
      const ux = b[0] - a[0];
      const uy = b[1] - a[1];
      const uz = b[2] - a[2];
      const vx = c[0] - a[0];
      const vy = c[1] - a[1];
      const vz = c[2] - a[2];
      const n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const up: V3 = n[1] >= 0 ? n : [-n[0], -n[1], -n[2]];
      l.fan('paint', pts, CANVAS, up, () => [0, 0]);
      l.fan('paint', pts, CANVAS_UNDER, [-up[0], -up[1], -up[2]], () => [0, 0]);
    }
    // Valance: a 0.28 m skirt under the eave, scalloped (a row of shallow V's), both faces.
    const n = 8;
    for (let i = 0; i < n; i++) {
      const s0 = -H - 0.05 + ((2 * H + 0.1) * i) / n;
      const s1 = -H - 0.05 + ((2 * H + 0.1) * (i + 1)) / n;
      const pts = [
        p(H + 0.06, s0, eave),
        p(H + 0.06, s1, eave),
        p(H + 0.06, s1, eave - 0.2),
        p(H + 0.06, (s0 + s1) / 2, eave - 0.3),
        p(H + 0.06, s0, eave - 0.2),
      ];
      l.fan('paint', pts, CANVAS, [nx, 0, nz], () => [0, 0]);
      l.fan('paint', pts, CANVAS_UNDER, [-nx, 0, -nz], () => [0, 0]);
    }
  }
  l.box(
    'metal',
    [-0.03, peak - 0.05, -0.03],
    [0.03, peak + 0.35, 0.03],
    '#cfcfcb',
  );
  tableSet(l, -1.15);
  tableSet(l, 1.15);
}

/** What a bed is planted with: two or three colours in drifts (red salvia, petunias, marigolds, white alyssum). */
const BEDS = [
  ['#c8262c', '#f1efe8', '#c8262c'],
  ['#d9478c', '#7a3fa8', '#f1efe8'],
  ['#f0a316', '#f2cf2a', '#c8262c'],
];
const LEAVES = ['#3c6428', '#4d7a2e', '#628c38', '#35561f'];

/**
 * A blossom: five rounded petals round a small eye, a flat rosette tipped by (`tx`, `tz`) off level,
 * `r` m across its petals, centred at (x, y, z).
 */
function blossom(
  l: Local,
  [x, y, z]: V3,
  r: number,
  turn: number,
  [tx, tz]: [number, number],
  color: string,
): void {
  const ring = (n: number, radius: (i: number) => number, up: number): V3[] =>
    Array.from({ length: n }, (_, i) => {
      const a = turn + (i / n) * Math.PI * 2;
      const dx = Math.cos(a) * radius(i);
      const dz = Math.sin(a) * radius(i);
      return [x + dx, y + up + dx * tx + dz * tz, z + dz];
    });
  const want: V3 = [-tx, 1, -tz];
  l.fan(
    'leaf',
    ring(10, (i) => (i % 2 ? r * 0.55 : r), 0),
    color,
    want,
    () => [0, 0],
  );
  l.fan(
    'leaf',
    ring(5, () => r * 0.28, 0.004),
    color === '#f2cf2a' ? '#8a5a12' : '#f2c52a',
    want,
    () => [0, 0],
  );
}

/**
 * Round flower bed (1.5 m): a kerb of rough stones, mounded soil, a cushion of small leaves and many small
 * blossoms in drifts of colour, a taller clump in the middle.
 */
export function buildBed(l: Local, seed: number): void {
  const rng = new Rng(5200 + seed);
  // Kerb stones, each a little different.
  const stones = 17;
  for (let i = 0; i < stones; i++) {
    const a = (i / stones) * Math.PI * 2 + rng.range(-0.04, 0.04);
    const half = rng.range(0.105, 0.135);
    const top = rng.range(0.12, 0.18);
    l.box(
      'ashlar',
      [-half, -0.15, -0.07],
      [half, top, 0.07],
      rng.chance(0.5) ? '#b9b2a4' : '#a59d8f',
      new Matrix4()
        .makeTranslation(Math.cos(a) * 0.72, 0, Math.sin(a) * 0.72)
        .multiply(new Matrix4().makeRotationY(Math.PI / 2 - a)),
    );
  }
  l.add(
    'leaf',
    new ConeGeometry(0.69, 0.14, 16, 1, true),
    '#5d4330',
    new Matrix4().makeTranslation(0, 0.12, 0),
  );
  // The plants' height over the bed: a low dome, highest in the middle.
  const dome = (r: number) => 0.2 + 0.18 * (1 - (r / 0.66) ** 2);
  const spot = (r1: number): [number, number, number] => {
    const r = Math.sqrt(rng.next()) * r1;
    const a = rng.range(0, Math.PI * 2);
    return [Math.cos(a) * r, Math.sin(a) * r, r];
  };
  for (let i = 0; i < 520; i++) {
    const [x, z, r] = spot(0.64);
    const y = dome(r) - rng.range(0.03, 0.14);
    const a = rng.range(0, Math.PI * 2);
    const len = rng.range(0.055, 0.095);
    const [ux, uz] = [Math.cos(a) * len, Math.sin(a) * len];
    const lift = rng.range(0.01, 0.06);
    const pts: V3[] = [
      [x - ux, y, z - uz],
      [x - uz * 0.55, y + lift * 0.5, z + ux * 0.55],
      [x + ux, y + lift, z + uz],
      [x + uz * 0.55, y + lift * 0.5, z - ux * 0.55],
    ];
    l.fan('leaf', pts, rng.pick(LEAVES), [0, 1, 0], () => [0, 0]);
  }
  const colors = BEDS[seed % BEDS.length];
  for (let i = 0; i < 230; i++) {
    const [x, z, r] = spot(0.62);
    // Drifts: the outer ring one colour, the inside split between the others.
    const color = colors[r > 0.45 ? 1 : Math.atan2(z, x) > 0 ? 0 : 2];
    blossom(
      l,
      [x, dome(r) + rng.range(-0.015, 0.035), z],
      rng.range(0.03, 0.045),
      rng.range(0, Math.PI),
      [rng.range(-0.35, 0.35), rng.range(-0.35, 0.35)],
      color,
    );
  }
  // The clump in the middle: upright spikes of small blooms (salvia / canna).
  for (let i = 0; i < 16; i++) {
    const [x, z] = spot(0.17);
    const h = rng.range(0.45, 0.58);
    l.box(
      'leaf',
      [x - 0.004, 0.2, z - 0.004],
      [x + 0.004, h, z + 0.004],
      LEAVES[1],
    );
    for (let k = 0; k < 7; k++)
      blossom(
        l,
        [
          x + rng.range(-0.012, 0.012),
          h - k * 0.022,
          z + rng.range(-0.012, 0.012),
        ],
        0.018 + k * 0.003,
        rng.range(0, Math.PI),
        [rng.range(-0.4, 0.4), rng.range(-0.4, 0.4)],
        colors[0],
      );
  }
}
