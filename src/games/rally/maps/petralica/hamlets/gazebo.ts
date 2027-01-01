import { BoxGeometry, Matrix4 } from 'three';
import { Local, type V3 } from '../../ajvatovci/hilltop/build/shapes';
import type { Bucket } from '../../ajvatovci/start-row/build/kit';
import { GAZEBO } from './layout';

/** The new wooden gazebo in the yard behind the plank gate: six posts on a concrete base, a dark shingle roof. */

const POST = '#a08e70';
const BOARD = '#b7a684';
const DARK = '#4b3a2e';
/** Eaves, top of the roof, height of the sides (m over the base). */
const [EAVE, TOP, SIDE] = [2.15, 3.2, 0.85];
/** Reach of the roof past the posts. */
const OVER = 0.42;

export function gazebo(
  bucket: Bucket,
  tile: string,
  ground: (x: number, z: number) => number,
): void {
  const { x, z, yaw, r } = GAZEBO;
  const rim = Array.from({ length: 6 }, (_, k) => {
    const a = yaw + (k * Math.PI) / 3;
    return ground(x + Math.cos(a) * r, z + Math.sin(a) * r);
  });
  const base = Math.max(...rim) + 0.1;
  const foot = Math.min(...rim) - base - 0.25;
  const half = r / 2;
  /** Distance of a side from the middle, for corners `c` out. */
  const flat = (c: number) => c * Math.cos(Math.PI / 6);
  for (let k = 0; k < 6; k++) {
    // (each side in its own frame, the side across +z)
    const l = new Local(
      bucket,
      tile,
      { x, z, yaw: yaw + (k * Math.PI) / 3 },
      base,
    );
    const out = r + 0.25;
    const rimAt: V3[] = [
      [-out / 2, 0, flat(out)],
      [out / 2, 0, flat(out)],
    ];
    l.fan('wall', [...rimAt, [0, 0, 0]], '#b9b3a6', [0, 1, 0], (p) => [
      p[0],
      p[2],
    ]);
    l.fan(
      'wall',
      [...rimAt, [out / 2, foot, flat(out)], [-out / 2, foot, flat(out)]],
      '#a59f93',
      [0, 0, 1],
      (p) => [p[0], p[1]],
    );
    const D = flat(r);
    l.box(
      'timberPost',
      [half - 0.06, 0, D - 0.06],
      [half + 0.06, EAVE + 0.05, D + 0.06],
      POST,
    );
    l.box(
      'timberPost',
      [-half, EAVE - 0.08, D - 0.045],
      [half, EAVE + 0.08, D + 0.045],
      POST,
    );
    // Braces under the beam.
    for (const s of [1, -1])
      l.add(
        'timberPost',
        new BoxGeometry(0.06, 0.56, 0.06),
        POST,
        new Matrix4()
          .makeRotationZ((-s * Math.PI) / 4)
          .setPosition(s * (half - 0.2), EAVE - 0.26, D),
      );
    // Boarded sides with a rail and a bench inside them, one side open.
    if (k !== GAZEBO.door) {
      const n = 9;
      for (let i = 0; i < n; i++) {
        const u = -half + 0.06 + ((r - 0.12) * i) / n;
        l.box(
          'timberPost',
          [u + 0.008, 0.08, D - 0.015],
          [u + (r - 0.12) / n - 0.008, SIDE, D + 0.015],
          i % 2 ? BOARD : '#a99878',
        );
      }
      l.box(
        'timberPost',
        [-half, SIDE, D - 0.06],
        [half, SIDE + 0.05, D + 0.06],
        POST,
      );
      l.box(
        'timberPost',
        [-half + 0.2, 0.4, D - 0.42],
        [half - 0.2, 0.45, D - 0.03],
        BOARD,
      );
      for (const s of [1, -1])
        l.box(
          'timberPost',
          [s * 0.45 - 0.03, 0, D - 0.38],
          [s * 0.45 + 0.03, 0.4, D - 0.32],
          POST,
        );
    }
    const [E, T] = [r + OVER, (TOP - EAVE) / flat(r)];
    const low = EAVE + 0.1 - (flat(E) - D) * T;
    const roof: V3[] = [
      [-E / 2, low, flat(E)],
      [E / 2, low, flat(E)],
      [0, TOP + 0.1, 0],
    ];
    const up: V3 = [0, 1, T];
    const slope = Math.hypot(1, T);
    const uv = (p: V3): [number, number] => [p[0], (flat(E) - p[2]) * slope];
    l.fan('shingles', roof, '#7c6657', up, uv);
    l.slab(roof, up, uv, {
      trim: [0],
      under: 0.1,
      soffit: '#8a7557',
      fascia: DARK,
    });
    // The hip between this side and the next.
    const long = Math.hypot(E, TOP + 0.1 - low);
    l.add(
      'paint',
      new BoxGeometry(long, 0.035, 0.14),
      DARK,
      new Matrix4()
        .makeRotationY(-Math.PI / 3)
        .multiply(new Matrix4().makeRotationZ(-Math.atan2(TOP + 0.1 - low, E)))
        .setPosition(E / 4, (TOP + 0.1 + low) / 2 + 0.015, flat(E) / 2),
    );
  }
  const l = new Local(bucket, tile, { x, z, yaw }, base);
  l.box('paint', [-0.09, TOP, -0.09], [0.09, TOP + 0.26, 0.09], DARK);
  // The table.
  l.box('timberPost', [-0.5, 0.7, -0.5], [0.5, 0.75, 0.5], BOARD);
  l.box('timberPost', [-0.08, 0, -0.08], [0.08, 0.7, 0.08], POST);
}
