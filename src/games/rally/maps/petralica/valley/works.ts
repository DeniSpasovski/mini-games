import {
  BufferAttribute,
  BufferGeometry,
  type ColorRepresentation,
} from 'three';
import { Noise2D } from '../../../../../shared/noise';
import type { Local, V3 } from '../../ajvatovci/hilltop/build/shapes';
import { tileOf } from '../../ajvatovci/start-row/build/materials';
import { STACKS } from './layout';

/** What the works leave about: a heap of dug soil, skips on trucks, stacks of slabs, sheet metal, the tiled gate. */

/** A dumped heap `r` m across its foot, `h` m high, smooth over lumps. */
export function heap(l: Local, r: number, h: number, color: string): void {
  const noise = new Noise2D(0x77);
  const [rings, round] = [9, 28];
  const top = (x: number, z: number): number => {
    const d = Math.hypot(x, z) / (r * (1 + 0.18 * noise.noise2(x / r, z / r)));
    if (d >= 1) return -0.15;
    const cone = (1.12 - Math.sqrt(d * d + 0.045)) / 0.91;
    return h * cone * (1 + 0.16 * noise.noise2(x * 0.9, z * 0.9)) - 0.12;
  };
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const [tu, tv] = tileOf('sand');
  for (let i = 0; i <= rings; i++)
    for (let k = 0; k <= round; k++) {
      const d = (r * 1.18 * i) / rings;
      const a = (k / round) * Math.PI * 2;
      const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
      const e = 0.15;
      const [dx, dz] = [
        (top(x - e, z) - top(x + e, z)) / (2 * e),
        (top(x, z - e) - top(x, z + e)) / (2 * e),
      ];
      const n = Math.hypot(dx, 1, dz);
      pos.push(x, top(x, z), z);
      nor.push(dx / n, 1 / n, dz / n);
      uv.push(x / tu, z / tv);
      const s = 1 + 0.2 * noise.noise2(x * 1.7 + 9, z * 1.7);
      col.push(s, s, s);
      if (i < rings && k < round) {
        const q = i * (round + 1) + k;
        idx.push(q, q + 1, q + round + 1, q + 1, q + round + 2, q + round + 1);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  l.add('sand', g, color);
}

/** An open skip, its long side along x, on the ground at y = 0: sloped ends, ribs down its sides, a rim. */
export function skip(l: Local, color: string, load: string): void {
  const [top, foot, W, H] = [1.9, 1.25, 0.92, 1.25];
  const xAt = (y: number) => foot + ((top - foot) * y) / H;
  const uvOf = (p: V3): [number, number] => [p[0] + p[2], p[1]];
  for (const s of [1, -1]) {
    l.fan(
      'metal',
      [
        [-foot, 0, s * W],
        [foot, 0, s * W],
        [top, H, s * W],
        [-top, H, s * W],
      ],
      color,
      [0, 0, s],
      uvOf,
    );
    l.fan(
      'metal',
      [
        [s * foot, 0, -W],
        [s * foot, 0, W],
        [s * top, H, W],
        [s * top, H, -W],
      ],
      color,
      [s, -0.4, 0],
      uvOf,
    );
    for (const x of [-0.8, 0, 0.8])
      l.box(
        'metal',
        [x - 0.05, 0.05, s * W - 0.02],
        [x + 0.05, H, s * W + 0.06],
        color,
      );
    l.box(
      'metal',
      [-top, H - 0.08, s * W - 0.05],
      [top, H, s * W + 0.07],
      color,
    );
    l.box(
      'metal',
      [s * top - 0.05, H - 0.08, -W],
      [s * top + 0.05, H, W],
      color,
    );
    // (the arms' pins)
    for (const x of [-0.55, 0.55])
      l.box(
        'metal',
        [x - 0.06, 0.75, s * W],
        [x + 0.06, 0.87, s * W + 0.14],
        '#3c3f41',
      );
  }
  const fill = H - 0.22;
  l.fan(
    'aggregate',
    [
      [-xAt(fill), fill, -W + 0.02],
      [xAt(fill), fill - 0.18, -W + 0.02],
      [xAt(fill), fill, W - 0.02],
      [-xAt(fill), fill - 0.1, W - 0.02],
    ],
    load,
    [0, 1, 0],
    (p) => [p[0], p[2]],
  );
}

/** Stacks of concrete slabs on timbers, each stack in its own frame. */
export function slabs(l: Local, i: number): void {
  const n = STACKS[i][3];
  const wobble = (k: number) => 0.06 * Math.sin(k * 2.7 + i * 1.9);
  for (let k = 0; k < n; k++) {
    const y = 0.02 + k * 0.25;
    for (const x of [-0.7, 0.7])
      l.box(
        'timber',
        [x - 0.05, y, -0.5],
        [x + 0.05, y + 0.09, 0.5],
        '#8b735a',
      );
    const [dx, dz] = [wobble(k), wobble(k + 3)];
    l.box(
      'wall',
      [-1.1 + dx, y + 0.09, -0.55 + dz],
      [1.1 + dx, y + 0.24, 0.55 + dz],
      ['#bcb6a9', '#aca699', '#c6c0b3'][(k + i) % 3],
    );
  }
}

/** `n` wooden pallets (1.2 x 0.8 m) on top of each other. */
export function pallets(l: Local, n: number): void {
  for (let k = 0; k < n; k++) {
    const y = k * 0.144;
    const dx = 0.03 * Math.sin(k * 3.1);
    const wood = ['#b39a78', '#a18a6c', '#8f7c64'][k % 3];
    for (const z of [-0.35, 0, 0.35])
      l.box(
        'timber',
        [-0.6 + dx, y, z - 0.05],
        [0.6 + dx, y + 0.1, z + 0.05],
        '#86735b',
      );
    for (let i = 0; i < 5; i++) {
      const x = -0.55 + i * 0.275 + dx;
      l.box(
        'timber',
        [x - 0.05, y + 0.1, -0.4],
        [x + 0.05, y + 0.122, 0.4],
        wood,
      );
    }
  }
}

/** A run of sheet metal `w` m wide on posts, its face at +z to the road, up a slope of `rise` m over its length. */
export function sheetFence(
  l: Local,
  w: number,
  h: number,
  color: ColorRepresentation,
  foot: (x: number) => number,
): void {
  const n = Math.max(1, Math.round(w / 2.3));
  for (let i = 0; i < n; i++) {
    const [x0, x1] = [-w / 2 + (w * i) / n, -w / 2 + (w * (i + 1)) / n];
    const y = Math.min(foot(x0), foot(x1));
    l.box('sheet', [x0, y - 0.2, -0.015], [x1 - 0.02, y + h, 0.015], color);
    for (const at of [0.25, h - 0.2])
      l.box(
        'metal',
        [x0, y + at, -0.07],
        [x1, y + at + 0.05, -0.02],
        '#8b8f90',
      );
    l.box(
      'metal',
      [x0 - 0.03, y - 0.5, -0.1],
      [x0 + 0.03, y + h + 0.05, -0.03],
      '#7f8385',
    );
  }
  const y = foot(w / 2);
  l.box(
    'metal',
    [w / 2 - 0.04, y - 0.5, -0.1],
    [w / 2 + 0.04, y + h + 0.05, -0.03],
    '#7f8385',
  );
}

/** A pair of iron gates `w` m wide between stone pillars, a small tiled roof over them. The road is at +z. */
export function tiledGate(l: Local, w: number): void {
  const [x1, h] = [w / 2 + 0.25, 2.55];
  for (const s of [1, -1]) {
    l.box(
      'rubble',
      [s * x1 - 0.27, -0.5, -0.27],
      [s * x1 + 0.27, h, 0.27],
      '#c9bda8',
    );
    l.box(
      'wall',
      [s * x1 - 0.32, h, -0.32],
      [s * x1 + 0.32, h + 0.08, 0.32],
      '#d2cdc1',
    );
  }
  const y = h + 0.1;
  for (const z of [-0.2, 0.2])
    l.box(
      'timber',
      [-x1 - 0.45, y, z - 0.06],
      [x1 + 0.45, y + 0.14, z + 0.06],
      '#6b4a32',
    );
  const [e, d, up] = [x1 + 0.6, 0.85, 0.55];
  for (const s of [1, -1])
    l.roof(
      [
        [-e, y + 0.12, s * d],
        [e, y + 0.12, s * d],
        [e, y + 0.12 + up, 0],
        [-e, y + 0.12 + up, 0],
      ],
      { color: '#c3e6ee', trim: [0], under: 0.07 },
    );
  for (const s of [1, -1])
    l.fan(
      'timber',
      [
        [s * (e - 0.1), y + 0.1, -d + 0.12],
        [s * (e - 0.1), y + 0.1, d - 0.12],
        [s * (e - 0.1), y + 0.06 + up, 0],
      ],
      '#7a573c',
      [s, 0, 0],
      (p) => [p[2], p[1]],
    );
  // The two leaves: a frame, bars, a sheet lower half.
  const iron = '#24282b';
  for (const s of [1, -1]) {
    const [a, b] = [0.03, w / 2 - 0.04];
    const x = (k: number) => s * (a + (b - a) * k);
    const bar = (k0: number, k1: number, y0: number, y1: number, t: number) => {
      const [p, q] = [x(k0), x(k1)];
      l.box('metal', [Math.min(p, q), y0, -t], [Math.max(p, q), y1, t], iron);
    };
    bar(0, 0.02, 0.08, 2.05, 0.025);
    bar(0.98, 1, 0.08, 2.05, 0.025);
    for (const at of [0.08, 0.95, 1.95]) bar(0, 1, at, at + 0.05, 0.025);
    bar(0.02, 0.98, 0.13, 0.95, 0.006);
    for (let k = 1; k < 16; k++)
      bar(k / 16 - 0.004, k / 16 + 0.004, 1, 2.12, 0.009);
  }
}
