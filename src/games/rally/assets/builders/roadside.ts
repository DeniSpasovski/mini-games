import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
} from 'three';
import { Rng } from '../../../../shared/rng';
import { merge, planarUV } from '../../engine/geo';
import { getMaterial } from '../../engine/materials';
import type { AssetBuilder } from '../types';
import { box, finish, solid } from './vehicles';

/**
 * Hill-climb start furniture and country roadside pieces (first built for Glasbach): the start light post with its
 * countdown clock, the officials' office container, a scaffold tower with a platform, a bus stop pole, a glazed bus
 * shelter and a stack of spruce logs by a forest track. Boxes and cylinders in the `vehicle` material (vertex colours,
 * one draw call each; the logs in `props`); the origin is on the ground under the middle. No logos or lettering (the bus stop "H" is the
 * traffic sign's symbol).
 */

const GALV = '#b4b8bb';
const DARK = '#1c1d20';
const WHITE = '#eceeec';

/** Vertical round post from the ground. */
const pole = (
  x: number,
  z: number,
  h: number,
  r: number,
  color: string,
  sides = 8,
  y0 = 0,
): BufferGeometry =>
  solid(
    new CylinderGeometry(r, r, h, sides).translate(x, y0 + h / 2, z),
    color,
  );

/** A round tube from a to b. */
function tube(
  a: [number, number, number],
  b: [number, number, number],
  r: number,
  color: string,
  sides = 6,
): BufferGeometry {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(dx, dy, dz);
  const g = new CylinderGeometry(r, r, len, sides);
  // Lay the cylinder's Y along the direction.
  const yaw = Math.atan2(dx, dz);
  const pitch = Math.acos(dy / len);
  g.rotateX(pitch).rotateY(yaw);
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return solid(g, color);
}

/** A flat disc facing +Z (or -Z with `back`) at (x, y, z). */
const disc = (
  r: number,
  x: number,
  y: number,
  z: number,
  color: string,
  back = false,
  sides = 16,
): BufferGeometry => {
  const g = new CircleGeometry(r, sides);
  if (back) g.rotateY(Math.PI);
  return solid(g.translate(x, y, z), color);
};

/** Seven-segment digits (red LED) on a plane facing +Z: `digits` is a string of 0-9 and ':'. */
function sevenSeg(
  digits: string,
  x0: number,
  y: number,
  z: number,
  h: number,
  color: string,
): BufferGeometry[] {
  const SEG: Record<string, string> = {
    '0': 'abcdef',
    '1': 'bc',
    '2': 'abdeg',
    '3': 'abcdg',
    '4': 'bcfg',
    '5': 'acdfg',
    '6': 'acdefg',
    '7': 'abc',
    '8': 'abcdefg',
    '9': 'abcdfg',
  };
  const w = h * 0.5;
  const t = h * 0.12;
  const out: BufferGeometry[] = [];
  let x = x0;
  for (const ch of digits) {
    if (ch === ':') {
      out.push(box(t, t, 0.01, x + t, y + h * 0.2, z, color));
      out.push(box(t, t, 0.01, x + t, y - h * 0.2, z, color));
      x += t * 3;
      continue;
    }
    const cx = x + w / 2;
    for (const s of SEG[ch] ?? '') {
      const [sx, sy, sw, sh] = {
        a: [0, h / 2, w, t],
        d: [0, -h / 2, w, t],
        g: [0, 0, w, t],
        b: [w / 2, h / 4, t, h / 2],
        c: [w / 2, -h / 4, t, h / 2],
        f: [-w / 2, h / 4, t, h / 2],
        e: [-w / 2, -h / 4, t, h / 2],
      }[s as 'a'] as number[];
      out.push(box(sw, sh, 0.01, cx + sx, y + sy, z, color));
    }
    x += w + t * 2.2;
  }
  return out;
}

/**
 * Start light post (hill-climb start, as on the Glasbach onboards): a galvanised post on a base plate just behind the
 * rail beside the start line, a black light column with two red and two green lamps under visors (the reds lit), a
 * countdown clock with red LED digits below it and the round photocell head lower down. Faces +Z (towards the car on the
 * line).
 */
export const startLights: AssetBuilder = ({ lod }) => {
  const near = lod === 0;
  const H = 2.75;
  const parts: BufferGeometry[] = [
    box(0.4, 0.03, 0.4, 0, 0.015, 0, '#6f7377'),
    pole(0, 0, H, 0.045, GALV, near ? 10 : 6),
    // Light column: housing, back plate with a white rim (seen against the trees).
    box(0.3, 0.98, 0.17, 0, 2.2, 0.11, DARK),
    box(0.36, 1.04, 0.02, 0, 2.2, 0.015, WHITE),
    // Countdown clock box.
    box(0.62, 0.26, 0.13, 0, 1.43, 0.1, DARK),
    // Photocell head (the timing beam's receiver) on a bracket.
    box(0.05, 0.05, 0.18, 0, 0.62, 0.09, GALV),
    solid(
      new CylinderGeometry(0.08, 0.08, 0.14, near ? 14 : 8)
        .rotateX(Math.PI / 2)
        .translate(0, 0.62, 0.2),
      DARK,
    ),
  ];
  const lamps: [number, string][] = [
    [2.56, '#ff3b26'],
    [2.32, '#ff3b26'],
    [2.08, '#163a1f'],
    [1.84, '#163a1f'],
  ];
  for (const [y, c] of lamps) {
    parts.push(disc(0.085, 0, y, 0.197, c, false, near ? 16 : 8));
    if (near) {
      // Visor over the lamp.
      parts.push(box(0.2, 0.012, 0.1, 0, y + 0.1, 0.245, DARK));
      parts.push(box(0.012, 0.1, 0.1, -0.095, y + 0.05, 0.245, DARK));
      parts.push(box(0.012, 0.1, 0.1, 0.095, y + 0.05, 0.245, DARK));
    }
  }
  if (near) {
    parts.push(box(0.56, 0.2, 0.005, 0, 1.43, 0.168, '#2a0a08'));
    parts.push(...sevenSeg('0:30', -0.2, 1.43, 0.172, 0.13, '#ff2a1a'));
    parts.push(disc(0.05, 0, 0.62, 0.272, '#55606a', false, 12));
  } else {
    parts.push(box(0.5, 0.14, 0.005, 0, 1.43, 0.168, '#c82016'));
  }
  return finish(parts);
};

/**
 * Officials' office container (start control / timing), a standard 6 x 2.4 m site cabin: white wall panels with seams,
 * red corner posts and grey top / bottom frames, two windows and a door on the road side (+Z, the door at the +X end),
 * a step box in front of the door, a red warning lamp box on the roof. On short blocks. Long side along X.
 */
export const officeContainer: AssetBuilder = ({ lod }) => {
  const near = lod === 0;
  const L = 6.06;
  const W = 2.44;
  const H = 2.6;
  const Y0 = 0.12;
  const RED = '#b5262a';
  const FRAME = '#8e9296';
  const GLASS = '#2e3d48';
  const fz = W / 2;
  const parts: BufferGeometry[] = [
    // Body, roof deck, frames.
    box(L - 0.1, H - 0.2, W - 0.1, 0, Y0 + H / 2, 0, WHITE),
    box(L, 0.14, W, 0, Y0 + H - 0.07, 0, FRAME),
    box(L, 0.16, W, 0, Y0 + 0.08, 0, FRAME),
    box(L - 0.3, 0.05, W - 0.3, 0, Y0 + H + 0.02, 0, '#c9ccce'),
  ];
  // Corner posts.
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      parts.push(
        box(
          0.14,
          H,
          0.14,
          sx * (L / 2 - 0.07),
          Y0 + H / 2,
          sz * (W / 2 - 0.07),
          RED,
        ),
      );
  // Blocks under the corners.
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      parts.push(
        box(
          0.3,
          Y0,
          0.3,
          sx * (L / 2 - 0.3),
          Y0 / 2,
          sz * (W / 2 - 0.3),
          '#8a8a86',
        ),
      );
  // Road side: two windows, the door at +X.
  const win = (x: number, side: number) => {
    const z = side * (fz - 0.03);
    parts.push(box(1.24, 1.14, 0.04, x, Y0 + 1.55, z, FRAME));
    parts.push(box(1.1, 1.0, 0.04, x, Y0 + 1.55, z + side * 0.01, GLASS));
    if (near) {
      parts.push(box(0.04, 1.0, 0.05, x, Y0 + 1.55, z + side * 0.015, FRAME));
      // Sill.
      parts.push(box(1.3, 0.04, 0.1, x, Y0 + 0.97, z + side * 0.04, FRAME));
    }
  };
  win(-1.9, 1);
  win(0.1, 1);
  win(-0.9, -1);
  // Door: frame, leaf with a small window, handle; a step box.
  const dx = L / 2 - 0.85;
  parts.push(box(1.02, 2.1, 0.04, dx, Y0 + 1.1, fz - 0.02, FRAME));
  parts.push(box(0.9, 2.0, 0.04, dx, Y0 + 1.07, fz - 0.01, '#d9dcdc'));
  parts.push(box(0.4, 0.5, 0.04, dx, Y0 + 1.6, fz, GLASS));
  parts.push(box(1.1, 0.24, 0.55, dx, 0.12, fz + 0.3, '#5d6064'));
  // Rooftop red lamp box (seen on the onboards), and its feet.
  parts.push(box(0.5, 0.22, 0.3, -1.6, Y0 + H + 0.16, fz - 0.4, '#c3201c'));
  parts.push(box(0.56, 0.04, 0.36, -1.6, Y0 + H + 0.05, fz - 0.4, DARK));
  if (near) {
    // Wall panel seams (every ~1 m) on both long sides and the ends.
    for (let x = -L / 2 + 1; x < L / 2 - 0.4; x += 1)
      for (const side of [-1, 1]) {
        if (
          side > 0 &&
          (Math.abs(x - dx) < 0.6 ||
            Math.abs(x + 1.9) < 0.7 ||
            Math.abs(x - 0.1) < 0.7)
        )
          continue;
        if (side < 0 && Math.abs(x + 0.9) < 0.7) continue;
        parts.push(
          box(
            0.03,
            H - 0.3,
            0.02,
            x,
            Y0 + H / 2,
            side * (W / 2 - 0.04),
            '#d6d8d6',
          ),
        );
      }
    // Handle, an air-conditioning box on the back wall, a cable reel at the end.
    parts.push(box(0.12, 0.03, 0.06, dx - 0.35, Y0 + 1.05, fz + 0.03, DARK));
    parts.push(box(0.7, 0.5, 0.25, 1.4, Y0 + 2.0, -fz - 0.12, '#d0d2d0'));
  }
  return finish(parts);
};

/**
 * Scaffold tower: a two-lift frame scaffold, 2.6 x 1.4 m, its platform deck at 4 m with guard rails and toe boards (a
 * commentator / photographer stand by the start), diagonal braces on the long sides, a ladder up the -X end, base plates;
 * two flags on poles at the back corners (variant 0: Germany and Thuringia; 1: plain club colours). Long side along X,
 * the open front at +Z.
 */
export const scaffoldTower: AssetBuilder = ({ variant, lod }) => {
  const near = lod === 0;
  const L = 2.6;
  const D = 1.4;
  const DECK = 4;
  const TOP = DECK + 1;
  const r = 0.024;
  const sides = near ? 6 : 4;
  const hx = L / 2;
  const hz = D / 2;
  const parts: BufferGeometry[] = [];
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      parts.push(pole(sx * hx, sz * hz, TOP, r, GALV, sides));
      parts.push(box(0.15, 0.01, 0.15, sx * hx, 0.005, sz * hz, '#7c8084'));
    }
  // Ledgers (along X) and transoms (along Z) at every lift, the guard rails above the deck.
  for (const y of [0.2, 2, DECK, DECK + 0.5, TOP]) {
    for (const sz of [-1, 1])
      parts.push(tube([-hx, y, sz * hz], [hx, y, sz * hz], r, GALV, sides));
    for (const sx of [-1, 1])
      parts.push(tube([sx * hx, y, -hz], [sx * hx, y, hz], r, GALV, sides));
  }
  // Diagonal braces on the long sides.
  for (const sz of [-1, 1]) {
    parts.push(tube([-hx, 0.2, sz * hz], [hx, 2, sz * hz], r, GALV, sides));
    parts.push(tube([hx, 2, sz * hz], [-hx, DECK, sz * hz], r, GALV, sides));
  }
  // Deck boards and toe boards.
  parts.push(box(L, 0.05, D, 0, DECK + 0.025, 0, '#9a7a50'));
  parts.push(box(L, 0.04, D, 0, 2.02, 0, '#8d7149'));
  for (const sz of [-1, 1])
    parts.push(
      box(L, 0.15, 0.025, 0, DECK + 0.12, sz * (hz + 0.02), '#c7a24a'),
    );
  for (const sx of [-1, 1])
    parts.push(
      box(0.025, 0.15, D, sx * (hx + 0.02), DECK + 0.12, 0, '#c7a24a'),
    );
  // Ladder up the -X end.
  const lx = -hx - 0.12;
  if (near) {
    parts.push(tube([lx, 0, -0.22], [lx, TOP - 0.2, -0.22], 0.02, GALV, 5));
    parts.push(tube([lx, 0, 0.22], [lx, TOP - 0.2, 0.22], 0.02, GALV, 5));
    for (let y = 0.3; y < TOP - 0.3; y += 0.3)
      parts.push(box(0.03, 0.03, 0.44, lx, y, 0, GALV));
  } else {
    parts.push(box(0.04, TOP - 0.2, 0.5, lx, (TOP - 0.2) / 2, 0, GALV));
  }
  // Flags on poles at the back corners.
  const flags: string[][] =
    variant % 2
      ? [
          ['#1f4fa0', '#f2f2f2'],
          ['#f2c40f', '#1f4fa0'],
        ]
      : [
          ['#111111', '#d8251d', '#f4c20d'],
          ['#f4f4f4', '#d0262b'],
        ];
  const FH = 2.6;
  flags.forEach((stripes, i) => {
    const x = (i ? 1 : -1) * (hx - 0.1);
    const z = -hz - 0.06;
    parts.push(pole(x, z, FH, 0.018, '#d8dadc', 5, TOP - 0.6));
    const fw = 1.1;
    const fh = 0.66;
    const top = TOP - 0.6 + FH - 0.06;
    const sh = fh / stripes.length;
    stripes.forEach((c, k) => {
      const y = top - sh * (k + 0.5);
      parts.push(
        solid(
          new BoxGeometry(fw, sh, 0.01).translate(
            x + (i ? -1 : 1) * (fw / 2 + 0.02),
            y,
            z,
          ),
          c,
        ),
      );
    });
  });
  return finish(parts);
};

/**
 * German bus stop pole (Zeichen 224): a grey post, a round yellow sign with a green ring and a green "H" readable from
 * both sides at the top, a timetable case under it. Faces +Z (the sign is seen along the road from both ways when the
 * prop is turned across it).
 */
export const busStopSign: AssetBuilder = ({ lod }) => {
  const near = lod === 0;
  const GREEN = '#1f8a3e';
  const YELLOW = '#f4cf0a';
  const Y = 2.55;
  const R = 0.21;
  const n = near ? 24 : 12;
  const parts: BufferGeometry[] = [
    pole(0, 0, 2.8, 0.03, '#a0a4a8', near ? 8 : 5),
    // Sign plate (a thin disc) with the ring and the H on both faces.
    solid(
      new CylinderGeometry(R + 0.02, R + 0.02, 0.012, n)
        .rotateX(Math.PI / 2)
        .translate(0, Y, 0.04),
      GREEN,
    ),
    // Timetable case.
    box(0.36, 0.5, 0.05, 0, 1.6, 0.05, '#7d8287'),
  ];
  for (const s of [1, -1]) {
    const z = 0.04 + s * 0.007;
    parts.push(disc(R, 0, Y, z, YELLOW, s < 0, n));
    const H = (w: number, h: number, x: number, y: number) =>
      parts.push(box(w, h, 0.002, x, Y + y, z + s * 0.001, GREEN));
    H(0.045, 0.22, -0.065, 0);
    H(0.045, 0.22, 0.065, 0);
    H(0.13, 0.04, 0, 0);
  }
  parts.push(box(0.3, 0.42, 0.005, 0, 1.6, 0.077, '#eef0ee'));
  if (near) {
    // Two clamps of the sign and the case on the post.
    parts.push(box(0.08, 0.04, 0.08, 0, Y - 0.12, 0.02, '#6d7176'));
    parts.push(box(0.08, 0.04, 0.08, 0, 1.82, 0.02, '#6d7176'));
    parts.push(box(0.08, 0.04, 0.08, 0, 1.38, 0.02, '#6d7176'));
  }
  return finish(parts);
};

/**
 * Bus shelter at a country stop: a 3 x 1.5 m steel frame shelter, a back wall and two side walls of glass (blue-grey,
 * with a white band to stop birds), a mono-pitch roof falling to the back, a wooden bench along the back wall and a bin.
 * Open front at +Z, long side along X.
 */
export const busShelter: AssetBuilder = ({ lod }) => {
  const near = lod === 0;
  const L = 3;
  const D = 1.5;
  const FRAME = '#4a5258';
  const GLASS = '#6f8589';
  const hx = L / 2;
  const hz = D / 2;
  const front = 2.45;
  const back = 2.25;
  const parts: BufferGeometry[] = [];
  // Posts: four corners, a middle post at the back.
  for (const [x, z, h] of [
    [-hx, hz, front],
    [hx, hz, front],
    [-hx, -hz, back],
    [hx, -hz, back],
    [0, -hz, back],
  ] as const)
    parts.push(box(0.08, h, 0.08, x, h / 2, z, FRAME));
  // Roof: a slab falling to the back, with an edge fascia.
  const tilt = Math.atan2(front - back, D);
  parts.push(
    solid(
      new BoxGeometry(L + 0.25, 0.08, D + 0.3)
        .rotateX(-tilt)
        .translate(0, (front + back) / 2 + 0.06, 0),
      '#59626a',
    ),
  );
  // Glass: back (two panes) and the two sides, a white band across each.
  const pane = (w: number, x: number, z: number, alongX: boolean) => {
    const g = alongX
      ? box(w, 1.9, 0.02, x, 1.15, z, GLASS)
      : box(0.02, 1.9, w, x, 1.15, z, GLASS);
    parts.push(g);
    if (near)
      parts.push(
        alongX
          ? box(w, 0.06, 0.025, x, 1.55, z, '#dfe5e8')
          : box(0.025, 0.06, w, x, 1.55, z, '#dfe5e8'),
      );
  };
  pane(hx - 0.08, -hx / 2, -hz, true);
  pane(hx - 0.08, hx / 2, -hz, true);
  pane(D - 0.5, -hx, -0.2, false);
  pane(D - 0.5, hx, -0.2, false);
  // Bench: two steel brackets, a slatted wooden seat.
  for (const x of [-0.9, 0.9])
    parts.push(box(0.05, 0.45, 0.38, x, 0.225, -hz + 0.25, FRAME));
  parts.push(box(2.1, 0.05, 0.4, 0, 0.47, -hz + 0.26, '#8a5e36'));
  if (near) {
    parts.push(box(2.1, 0.02, 0.02, 0, 0.5, -hz + 0.13, '#6a4528'));
    parts.push(box(2.1, 0.02, 0.02, 0, 0.5, -hz + 0.39, '#6a4528'));
    // Bin on the right front post.
    parts.push(
      solid(
        new CylinderGeometry(0.17, 0.15, 0.5, 10).translate(
          hx + 0.2,
          0.8,
          hz - 0.05,
        ),
        '#3d4247',
      ),
    );
    parts.push(box(0.04, 0.8, 0.04, hx + 0.08, 0.4, hz - 0.05, FRAME));
  }
  return finish(parts);
};

/**
 * Stack of spruce logs by a forest track (a "Polter"): 4 m logs lying along Z, piled across X in rows that narrow to the
 * top (about 5.5 m long and 1.7 m high), their sawn ends at +Z / -Z: pale wood with a darker heart and the bark's rim,
 * a few ends sprayed with the forester's mark. In the `props` material (its detail texture breaks up the bark and the
 * sawn faces). The seed picks the log sizes; variant 1 is a shorter pile (3.5 m).
 */
export const logStack: AssetBuilder = ({ seed, variant, lod }) => {
  const rng = new Rng(seed);
  const near = lod === 0;
  const LOG = 4;
  const width = variant % 2 ? 3.5 : 5.5;
  const BARK = ['#5f5448', '#6a5c4c', '#574c42', '#66584a'];
  const ENDS = ['#c4a272', '#bb9866', '#caa97a', '#b38f5e'];
  const MARK = ['#e0397a', '#2f7fd0', '#e8e8e8'];
  // Lay the pile out first: a log is buried when it has neighbours on both sides and the row above covers it.
  type Log = {
    x: number;
    y: number;
    r: number;
    len: number;
    dz: number;
    row: number;
  };
  const rows: Log[][] = [];
  let y = 0;
  let half = width / 2;
  while (half > 0.4 && y < 1.6) {
    const rr = 0.13 + rng.next() * 0.06;
    const logs: Log[] = [];
    let x = -half + rr * (1 + rng.next() * 0.3);
    while (x + rr <= half) {
      const r = rr * (0.8 + rng.next() * 0.35);
      logs.push({
        x,
        y: y + r,
        r,
        len: LOG + (rng.next() - 0.5) * 0.3,
        dz: (rng.next() - 0.5) * 0.18,
        row: rows.length,
      });
      x += 2 * rr * (0.98 + rng.next() * 0.08);
    }
    rows.push(logs);
    // The next row sits in the hollows of this one.
    y += rr * 1.7;
    half -= rr * (1 + rng.next() * 0.6);
  }
  // Indexed pieces with their own UVs (shared vertices: a third of `paint`'s unshared triangles), coloured per vertex.
  const tint = <G extends BufferGeometry>(
    g: G,
    color: string,
    jitter: number,
  ): G => {
    const c = new Color(color);
    const n = g.getAttribute('position').count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const j = 1 + (rng.next() - 0.5) * 2 * jitter;
      arr.set([c.r * j, c.g * j, c.b * j], i * 3);
    }
    g.setAttribute('color', new BufferAttribute(arr, 3));
    return g;
  };
  const face = (
    r: number,
    x: number,
    y: number,
    z: number,
    color: string,
    back: boolean,
    n: number,
  ) => {
    const g = new CircleGeometry(r, n);
    if (back) g.rotateY(Math.PI);
    return planarUV(tint(g.translate(x, y, z), color, 0.05), 2.5);
  };
  const parts: BufferGeometry[] = [];
  rows.forEach((logs, k) => {
    const above = rows[k + 1];
    logs.forEach((l, i) => {
      const buried =
        i > 0 &&
        i < logs.length - 1 &&
        !!above?.length &&
        above[0].x <= l.x - l.r * 0.5 &&
        above[above.length - 1].x >= l.x + l.r * 0.5;
      // A buried log shows only slivers of bark in the cracks: a coarse barrel does.
      const sides = buried ? (near ? 6 : 5) : near ? 12 : 7;
      const bark = new CylinderGeometry(l.r, l.r * 1.03, l.len, sides, 1, true);
      const uv = bark.getAttribute('uv');
      for (let j = 0; j < uv.count; j++)
        uv.setXY(j, uv.getX(j) * 2, uv.getY(j) * l.len * 1.5);
      parts.push(
        tint(bark, BARK[rng.int(0, BARK.length - 1)], 0.08)
          .rotateX(Math.PI / 2)
          .translate(l.x, l.y, l.dz),
      );
      const end = ENDS[rng.int(0, ENDS.length - 1)];
      for (const s of [1, -1]) {
        const z = l.dz + (s * l.len) / 2;
        const back = s < 0;
        // Past 90 m an end is a couple of pixels: one disc of sawn wood.
        if (!near) {
          parts.push(face(l.r, l.x, l.y, z, end, back, 6));
          continue;
        }
        // the bark's rim, the sawn face, its darker heart (each a few mm proud of the one under it)
        parts.push(face(l.r, l.x, l.y, z, '#4a4038', back, 12));
        parts.push(face(l.r * 0.9, l.x, l.y, z + s * 0.003, end, back, 12));
        parts.push(
          face(
            l.r * 0.38,
            l.x + l.r * 0.08,
            l.y - l.r * 0.05,
            z + s * 0.006,
            '#a07d50',
            back,
            8,
          ),
        );
        if (l.row === 0 && rng.next() < 0.25)
          parts.push(
            face(
              l.r * 0.3,
              l.x,
              l.y + l.r * 0.3,
              z + s * 0.009,
              MARK[rng.int(0, MARK.length - 1)],
              back,
              6,
            ),
          );
      }
    });
  });
  return {
    parts: [{ geometry: merge(parts), material: getMaterial('props') }],
  };
};
