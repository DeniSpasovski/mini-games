import { Group, Matrix4, Vector2 } from 'three';
import type { World } from '../../../world/world';
import { Bucket, Frame } from '../../ajvatovci/start-row/build/kit';
import { meshFence } from '../../ajvatovci/start-row/build/props';
import {
  fenceRuns,
  GATES,
  gateEnds,
  SLEEPER,
  TANK,
  TANK_PAIRS,
  tankBase,
} from './layout';

/**
 * Geometry of the hazelnut farm (see index.ts): chain-link mesh on small square concrete posts (the common farm
 * fence of the region), and plank gates - varnished slats on a steel frame between two concrete posts - all draped
 * on the terrain. World coordinates (the kit frame with origin 0, 0).
 */

/** Top of the chain-link mesh (m). */
export const FENCE_TOP = 1.5;
const POST = '#cfcac0';
const PILLAR = '#a9a69b';
const PLANKS = ['#7d4630', '#6f3d2b', '#875338'];
const STEEL = '#4a4c4f';
const COPPER = '#c97d48';
const COPPER_DARK = '#8a4c2a';
const SLEEPER_GREY = '#a9a59c';

/** The run with extra points so no piece is longer than `step` m (the mesh is draped at its points only). */
function densify(run: [number, number][], step: number): Vector2[] {
  const out = [new Vector2(run[0][0], run[0][1])];
  for (let i = 1; i < run.length; i++) {
    const [ax, az] = run[i - 1];
    const [bx, bz] = run[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++)
      out.push(new Vector2(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n));
  }
  return out;
}

export function* buildProperties(world: World): Generator<void, Group> {
  const ground = world.analytic;
  const bucket = new Bucket();
  const f = new Frame(bucket, 'farm', undefined, { x: 0, z: 0 });
  const lift = (x: number, z: number) => ground.height(x, z);

  for (const run of fenceRuns()) {
    meshFence(f, densify(run, 3), {
      bottom: 0.05,
      top: FENCE_TOP,
      post: POST,
      postTop: FENCE_TOP + 0.15,
      square: true,
      even: true,
      lift,
    });
    yield;
  }

  for (const g of GATES) {
    const [a, b] = gateEnds(g);
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    const y = Math.min(lift(...a), lift(...b));
    // Local frame: x along the gate from pillar a, y up, z across.
    const m = new Matrix4()
      .makeTranslation(a[0], y, a[1])
      .multiply(new Matrix4().makeRotationY(Math.atan2(-dz, dx)));
    const o = { matrix: m };
    // Which way is out: the slats hang on the road's side of the frame.
    const [cx, cz] = [0, 1].map(
      (k) => g.ring.reduce((t, p) => t + p[k], 0) / g.ring.length,
    );
    const out = (cx - a[0]) * -dz + (cz - a[1]) * dx > 0 ? -1 : 1;
    const box = (
      key: 'paint' | 'metal',
      [x0, y0, z0]: [number, number, number],
      [x1, y1, z1]: [number, number, number],
      color: string,
    ) =>
      f.box(
        key,
        [x0, y0, Math.min(out * z0, out * z1)],
        [x1, y1, Math.max(out * z0, out * z1)],
        color,
        o,
      );
    // Cast concrete posts, standing outside the opening, a sill between them.
    for (const px of [-0.12, len + 0.12])
      box('paint', [px - 0.11, -0.3, -0.11], [px + 0.11, 1.9, 0.11], PILLAR);
    box('paint', [0, -0.3, -0.08], [len, 0.07, 0.08], PILLAR);
    // Two equal leaves: steel frame, upright slats with gaps before it, rising a little to where they meet.
    const split = len / 2;
    for (const [x0, x1] of [
      [0.03, split - 0.02],
      [split + 0.02, len - 0.03],
    ]) {
      for (const yy of [0.35, 1.35])
        box('metal', [x0, yy, -0.05], [x1, yy + 0.05, 0], STEEL);
      for (const x of [x0, x1 - 0.05])
        box('metal', [x, 0.12, -0.05], [x + 0.05, 1.6, 0], STEEL);
      const n = Math.round((x1 - x0) / 0.118);
      for (let k = 0; k < n; k++) {
        const x = x0 + ((x1 - x0) * k) / n;
        const top = 1.62 + 0.2 * (1 - Math.abs(x + 0.053 - split) / split);
        box(
          'paint',
          [x + 0.006, 0.12, 0.002],
          [x + 0.1, top, 0.026],
          PLANKS[(k * 5) % 3],
        );
      }
    }
    yield;
  }

  // Copper water tanks, two per pair, on two concrete sleepers (symmetrical about the pair centre).
  for (const pair of TANK_PAIRS) {
    const base = tankBase(pair, lift);
    // Local frame: x along the tanks, z across, y = 0 at the sleeper tops (three's rotation is clockwise from +x).
    const o = {
      matrix: new Matrix4()
        .makeTranslation(pair.x, base, pair.z)
        .multiply(new Matrix4().makeRotationY(-pair.yaw)),
    };
    const L = TANK.length / 2;
    const W = TANK.width + TANK.gap / 2 + SLEEPER.overhang;
    for (const u of [-SLEEPER.at, SLEEPER.at])
      f.box(
        'paint',
        [u - SLEEPER.length / 2, -1, -W],
        [u + SLEEPER.length / 2, 0, W],
        SLEEPER_GREY,
        o,
      );
    for (const side of [-1, 1]) {
      const z0 = side < 0 ? -TANK.gap / 2 - TANK.width : TANK.gap / 2;
      const z1 = z0 + TANK.width;
      f.box('paint', [-L, 0, z0], [L, TANK.height, z1], COPPER, o);
      // Seam bands and a hatch on top, an outlet at each end.
      for (const u of [-L / 2, L / 2])
        f.box(
          'metal',
          [u - 0.04, -0.005, z0 - 0.01],
          [u + 0.04, TANK.height + 0.01, z1 + 0.01],
          COPPER_DARK,
          o,
        );
      const zc = (z0 + z1) / 2;
      f.box(
        'metal',
        [-0.25, TANK.height, zc - 0.25],
        [0.25, TANK.height + 0.08, zc + 0.25],
        COPPER_DARK,
        o,
      );
      for (const end of [-1, 1])
        f.box(
          'metal',
          [end * L - (end > 0 ? 0 : 0.12), 0.2, zc - 0.05],
          [end * L + (end > 0 ? 0.12 : 0), 0.3, zc + 0.05],
          STEEL,
          o,
        );
    }
    yield;
  }

  // Untextured keys only: the plain group material skips the start-row lot texture array.
  return bucket.build('properties', { plain: true });
}
