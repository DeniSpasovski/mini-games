import { Vector2 } from 'three';
import type { World } from '../../../world/world';
import type { Frame } from '../../ajvatovci/start-row/build/kit';
import { meshFence } from '../../ajvatovci/start-row/build/props';
import type { P } from '../ginovci/layout';
import { railing, run, type Lift } from '../ginovci/runs';
import {
  beside,
  BRIDGE,
  HALF,
  KERB,
  RAILING,
  SCREENS,
  stageOf,
} from './layout';

/**
 * What stands on the edges of the stage's bridge over the motorway (its deck: world/bridge-mesh.ts): the concrete kerb
 * strips the guard rail is bolted to, galvanised railings, mesh screens over the lanes, the expansion joints.
 */

const CONCRETE = '#cbc6ba';
const STEEL = '#b3b8bb';

/** The stage road's own height where it is nearest: the deck's, right past its edge. */
export const deckOf =
  (world: World): Lift =>
  (x, z) =>
    world.road.at(stageOf(x, z)!.s).y;

/** Points along the stage `t` m to its left. */
const along = (from: number, to: number, t: number, step = 4): P[] => {
  const n = Math.ceil((to - from) / step);
  return Array.from({ length: n + 1 }, (_, i) =>
    beside(from + ((to - from) * i) / n, t),
  );
};

export function bridge(f: Frame, deck: Lift): void {
  for (const side of [1, -1]) {
    // (each run goes along the road, so left of it is out on the left side and back over the deck on the right)
    const kerb = along(BRIDGE.from - 0.4, BRIDGE.to + 0.4, side * HALF);
    const [a, b] = [side * 0.02, side * KERB.out].sort((p, q) => p - q);
    run(f, 'wall', kerb, {
      off: [a, b],
      y: [-0.5, KERB.tall],
      color: CONCRETE,
      lift: deck,
    });
    // (its outer face drips: a darker lip under it)
    const lip = [side * (KERB.out - 0.05), side * (KERB.out + 0.03)].sort(
      (p, q) => p - q,
    );
    run(f, 'wall', kerb, {
      off: [lip[0], lip[1]],
      y: [-0.62, KERB.tall - 0.08],
      color: '#a9a498',
      lift: deck,
    });
    const rail = along(RAILING.from, RAILING.to, side * (HALF + RAILING.off));
    railing(f, rail, {
      off: 0,
      lift: deck,
      y: KERB.tall,
      tall: RAILING.tall,
      gap: 0.14,
      color: STEEL,
    });
    // (a flat hand rail on top)
    run(f, 'metal', rail, {
      off: [-0.03, 0.03],
      y: [KERB.tall + RAILING.tall - 0.02, KERB.tall + RAILING.tall + 0.03],
      color: STEEL,
      lift: deck,
      step: 4,
    });
    const screen = along(
      SCREENS[0],
      SCREENS[1],
      side * (HALF + KERB.out - 0.05),
      2,
    ).map(([x, z]) => new Vector2(x, z));
    meshFence(f, screen, {
      bottom: KERB.tall + 0.05,
      top: 2.35,
      post: STEEL,
      postTop: 2.4,
      square: true,
      even: true,
      lift: deck,
    });
  }
  // The joints at the deck's ends: a pale strip of new concrete across the road, the steel gap in it.
  for (const s of [BRIDGE.from, BRIDGE.to]) {
    const strip = (s0: number, s1: number, y: number, color: string) => {
      const rows = [-1, -0.5, 0, 0.5, 1].map((u) => u * (HALF + 0.02));
      for (let i = 0; i + 1 < rows.length; i++) {
        const q = [
          [s0, rows[i]],
          [s1, rows[i]],
          [s1, rows[i + 1]],
          [s0, rows[i + 1]],
        ].map(([at, t]): [number, number, number] => {
          const [x, z] = beside(at, t);
          // (over the deck's crown)
          return [x, deck(x, z) + 0.04 * (1 - (t / HALF) ** 2) + y, z];
        });
        f.quad('marking', q[0], q[1], q[2], q[3], color);
      }
    };
    strip(s - 0.32, s + 0.32, 0.03, '#8d877b');
    strip(s - 0.035, s + 0.035, 0.034, '#2c2c2b');
  }
}
