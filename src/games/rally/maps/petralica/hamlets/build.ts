import { Color, type Group, Vector2 } from 'three';
import { Noise2D, smoothstep } from '../../../../../shared/noise';
import { LOT_SET } from '../lot-set';
import type { World } from '../../../world/world';
import { fitOf } from '../../ajvatovci/farms';
import { buildFarm, type Site } from '../../ajvatovci/farms/build';
import { Local } from '../../ajvatovci/hilltop/build/shapes';
import { Bucket, Frame } from '../../ajvatovci/start-row/build/kit';
import {
  type FenceOptions,
  meshFence,
} from '../../ajvatovci/start-row/build/props';
import { concrete } from '../ginovci/concrete';
import { nearPolygon, offLine, type P, streetAt } from '../ginovci/layout';
import { woodHeap } from '../ginovci/market-yard';
import { type Lift, railing } from '../ginovci/runs';
import { layer, overDrawn, range, tone } from '../valley/ground';
import { gazebo } from './gazebo';
import {
  cottage,
  leanTo,
  mudHouse,
  porchHouse,
  stoneBarn,
  villa,
} from './houses';
import {
  by,
  DRIVE,
  type Fence,
  FENCES,
  GAZEBO,
  HOMES,
  LAUREL_T,
  MOUTHS,
  STACKS,
  TRACKS,
  WELL,
  WOOD_HEAPS,
  YARD_FROM,
  YARD_GATES,
  YARD_T,
  YARD_TO,
} from './layout';

/** Geometry of the two hamlets (layout.ts), in the start row's kit; the houses themselves are in houses.ts. */

const tile = (x: number, z: number) =>
  `${Math.floor(x / 128)},${Math.floor(z / 128)}`;

const big = new Noise2D(0x91);
const fine = new Noise2D(0x92);
const RED = new Color().setRGB(0.98, 0.6, 0.38);
const DUST = new Color().setRGB(1.12, 0.98, 0.78);
const DUG = new Color().setRGB(1.12, 0.84, 0.58);
const RUT = new Color().setRGB(0.9, 0.74, 0.55);
const MULCH = new Color().setRGB(0.36, 0.27, 0.2);

const LOOKS: Record<Exclude<Fence['look'], 'pales'>, FenceOptions> = {
  black: {
    base: true,
    bottom: 0.42,
    baseColor: '#9d968a',
    post: '#25272a',
    rail: '#3a3d40',
    top: 1.55,
    postTop: 1.6,
    half: 0.025,
    square: true,
    even: true,
  },
  concrete: {
    bottom: 0.06,
    top: 1.45,
    post: '#8f8a7e',
    postTop: 1.65,
    half: 0.06,
    square: true,
    even: true,
  },
  stakes: {
    bottom: 0.05,
    top: 1.15,
    post: '#80705c',
    postTop: 1.35,
    half: 0.045,
    square: true,
    even: true,
  },
};

/** Split pales side by side, no two of a height, on two rails. */
function pales(f: Frame, line: P[], lift: Lift): void {
  let k = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.17);
    for (let j = 0; j < n; j++, k++) {
      const [x, z] = [
        a[0] + ((b[0] - a[0]) * j) / n,
        a[1] + ((b[1] - a[1]) * j) / n,
      ];
      const h = 1.15 + 0.14 * Math.sin(k * 2.3) + 0.09 * Math.sin(k * 5.1);
      const y = lift(x, z);
      f.box(
        'timberPost',
        [x - 0.045, y - 0.1, z - 0.045],
        [x + 0.045, y + h, z + 0.045],
        ['#8a7b67', '#75674f', '#9a8b75'][k % 3],
        { bottom: false },
      );
    }
  }
}

export function* buildHamlets(world: World): Generator<void, Group> {
  const ground = world.analytic;
  const lift: Lift = (x, z) => ground.height(x, z);
  const bucket = new Bucket();
  const frame = (x: number, z: number) =>
    new Frame(bucket, tile(x, z), undefined, { x: 0, z: 0 });

  for (const [i, { b, m, front }] of HOMES.entries()) {
    const { base, foot } = fitOf(b, ground);
    const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
    const l = new Local(
      bucket,
      tile(b.x, b.z),
      { x: b.x, z: b.z, yaw: b.angle },
      base,
    );
    const site: Site = {
      front,
      foot,
      ground: (x, z) => lift(b.x + x * c - z * s, b.z + x * s + z * c) - base,
      free: () => true,
    };
    if (m.kind === 'cottage') cottage(l, b, m, site);
    else if (m.kind === 'mudHouse') mudHouse(l, b, site);
    else if (m.kind === 'porchHouse') porchHouse(l, b, site);
    else if (m.kind === 'leanTo') leanTo(l, b, site);
    else if (m.kind === 'stoneBarn') stoneBarn(l, b, site);
    else if (m.kind === 'villa') villa(l, b, site);
    else buildFarm(l, b, m, site);
    if (i % 4 === 3) yield;
  }
  yield;

  for (const { look, line } of FENCES)
    if (look === 'pales') pales(frame(...line[0]), line, lift);
    else
      meshFence(
        frame(...line[0]),
        line.map(([x, z]) => new Vector2(x, z)),
        { ...LOOKS[look], lift },
      );
  for (const [a, b] of YARD_GATES)
    railing(frame(...by([a, YARD_T])[0]), by([a, YARD_T], [b, YARD_T]), {
      off: 0,
      lift,
      y: 0.05,
      tall: 1.5,
      gap: 0.11,
    });
  yield;

  for (const [i, [x, z]] of WOOD_HEAPS.entries())
    woodHeap(new Local(bucket, tile(x, z), { x, z, yaw: i * 1.7 }, lift(x, z)));
  for (const [i, [x, z, yaw]] of STACKS.entries()) {
    const l = new Local(bucket, tile(x, z), { x, z, yaw }, lift(x, z));
    const rows = [5, 3, 4][i];
    for (let r = 0; r < rows; r++)
      for (let k = 0; k < 5; k++) {
        const [dx, dz] = [
          0.03 * Math.sin(r * 3 + k * 2 + i),
          0.03 * Math.sin(r * 5 + k * 7),
        ];
        l.box(
          'brick',
          [-0.6 + k * 0.24 + dx, r * 0.15 - 0.05, -0.36 + dz],
          [-0.375 + k * 0.24 + dx, r * 0.15 + 0.095, 0.36 + dz],
          ['#e8b8a0', '#d99f86', '#f0cbb8'][(r + k) % 3],
        );
      }
  }
  gazebo(bucket, tile(GAZEBO.x, GAZEBO.z), lift);
  const well = new Local(
    bucket,
    tile(WELL.x, WELL.z),
    WELL,
    lift(WELL.x, WELL.z),
  );
  well.box(
    'wall',
    [-WELL.half, -0.4, -WELL.half],
    [WELL.half, 0.42, WELL.half],
    '#a8a296',
  );
  well.box('metal', [-0.3, 0.42, -0.3], [0.3, 0.46, 0.3], '#6f6a62');
  yield;

  const drawn = overDrawn(world);
  // The earth dug up round the new gazebo.
  layer(
    frame(GAZEBO.x, GAZEBO.z),
    (u, v) => [GAZEBO.x + u, GAZEBO.z + v],
    [-4.2, 4.2, 0.4],
    range(-4.2, 4.2, 0.4),
    drawn,
    (x, z) => [
      tone(DUG, x, z, 0.16),
      0.9 *
        (1 -
          smoothstep(
            2.3,
            3.7,
            Math.hypot(x - GAZEBO.x, z - GAZEBO.z) +
              0.9 * big.noise2(x * 0.5, z * 0.5) +
              0.4 * fine.noise2(x, z),
          )),
    ],
  );
  // Bare earth at the drives' mouths, the wheels' ruts in it.
  for (const { from, to, side, deep, soil } of MOUTHS) {
    const mid = (from + to) / 2;
    layer(
      frame(...by([mid, side * 5])[0]),
      (u, v) => {
        const p = streetAt(u, side * v);
        return [p.x, p.z];
      },
      [from - 1, to + 1, 0.5],
      range(2.4, deep + 1, 0.4),
      drawn,
      (x, z, u, v) => {
        const wide = ((to - from) / 2) * (1 - 0.55 * smoothstep(2.6, 6, v));
        const n = 0.45 * fine.noise2(x, z) + 0.4 * big.noise2(x * 0.4, z * 0.4);
        const rut = Math.max(
          ...[-0.8, 0.8].map((o) => 1 - Math.abs(u - mid - o) / 0.35),
          0,
        );
        return [
          tone(soil === 'red' ? RED : DUST, x, z, 0.14).multiplyScalar(
            1 - 0.18 * rut,
          ),
          0.95 *
            smoothstep(2.65, 3.1, v + 0.3 * fine.noise2(x * 1.7, z)) *
            smoothstep(-0.3, 0.5, wide - Math.abs(u - mid) + n) *
            (1 - smoothstep(deep - 2.5, deep, v + n)),
        ];
      },
    );
  }
  // The tracks past them: two worn lines in the grass.
  for (const line of TRACKS) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [tx, tz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
      layer(
        frame((a[0] + b[0]) / 2, (a[1] + b[1]) / 2),
        (u, v) => [a[0] + tx * u + tz * v, a[1] + tz * u - tx * v],
        [0, long, 1],
        range(-1.5, 1.5, 0.3),
        drawn,
        (x, z) => {
          const d = offLine(line, x, z);
          const near = Math.hypot(x - line[0][0], z - line[0][1]);
          return [
            tone(RUT, x, z, 0.15),
            smoothstep(1, 6, near) *
              (0.75 + 0.5 * big.noise2(x * 0.3, z * 0.3)) *
              (1 - smoothstep(0.12, 0.42, Math.abs(d - 0.8))),
          ];
        },
      );
    }
    yield;
  }
  // Dark mulch under the laurels.
  layer(
    frame(...by([(YARD_FROM + YARD_TO) / 2, LAUREL_T])[0]),
    (u, v) => {
      const p = streetAt(u, LAUREL_T + v);
      return [p.x, p.z];
    },
    [YARD_FROM, YARD_TO, 0.5],
    range(-0.9, 0.9, 0.3),
    drawn,
    (x, z, u, v) => [
      tone(MULCH, x, z, 0.2),
      YARD_GATES.some(([a, b]) => u > a - 0.7 && u < b + 0.7) ||
      nearPolygon(DRIVE, x, z, 0.3)
        ? 0
        : 1 - smoothstep(0.5, 0.85, Math.abs(v) + 0.2 * fine.noise2(x, z)),
    ],
  );

  const group = bucket.build('petralica hamlets', LOT_SET);
  group.add(concrete('petralica hamlet drive', [DRIVE], world, 0.04, lift));
  return group;
}
