import { Vector2 } from 'three';
import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import {
  FENCE,
  FENCE_GATE,
  FENCE_LEN,
  STREET_FENCE,
} from '../../../assets/builders/yard-fences';
import type { Frame } from '../../ajvatovci/start-row/build/kit';
import { meshFence } from '../../ajvatovci/start-row/build/props';
import { FENCE_T, streetAt, type FenceKind, type FenceRun } from './layout';
import type { Lift } from './runs';

/** The fences along the stage's street: rally asset panels, or chain link drawn with the village (layout.ts `FenceRun`). */

const PANEL: Record<
  Exclude<FenceKind, 'mesh'>,
  [panel: number, gate: number]
> = {
  iron: [STREET_FENCE.iron, FENCE_GATE.railing],
  greenIron: [STREET_FENCE.greenIron, FENCE_GATE.railing],
  stone: [STREET_FENCE.stone, STREET_FENCE.blueGate],
  block: [FENCE.block[0], STREET_FENCE.blueGate],
  white: [FENCE.railing[2], FENCE_GATE.railing],
};

/** A panel every 3 m, its front to the road. */
export function fencePanels(
  runs: FenceRun[],
  ground: TerrainSampler,
  put: (
    asset: string,
    x: number,
    z: number,
    rotY: number,
    o: { variant: number; y: number },
  ) => void,
): void {
  for (const { side, from, to, kind, gates = [] } of runs) {
    if (kind === 'mesh') continue;
    const [panel, gate] = PANEL[kind];
    const n = Math.floor((to - from) / FENCE_LEN);
    const at = (i: number) => streetAt(from + i * FENCE_LEN, side * FENCE_T);
    const gated = new Set(
      gates.map((g) =>
        Math.max(0, Math.min(n - 1, Math.floor((g - from) / FENCE_LEN))),
      ),
    );
    for (let i = 0; i < n; i++) {
      const a = at(i);
      const b = at(i + 1);
      put(
        'yard_fence',
        (a.x + b.x) / 2,
        (a.z + b.z) / 2,
        -Math.atan2(side * (b.z - a.z), side * (b.x - a.x)),
        {
          variant: gated.has(i) ? gate : panel,
          y: Math.min(ground.height(a.x, a.z), ground.height(b.x, b.z)) + 0.05,
        },
      );
    }
  }
}

/** The chain-link runs' (the panels bring their own). */
export function meshColliders(
  runs: FenceRun[],
  ground: TerrainSampler,
): StaticCollider[] {
  const out: StaticCollider[] = [];
  for (const run of runs) {
    if (run.kind !== 'mesh') continue;
    for (let s = run.from; s < run.to; s += 4) {
      const l = Math.min(4, run.to - s);
      const p = streetAt(s + l / 2, run.side * FENCE_T);
      out.push({
        kind: 'box',
        x: p.x,
        z: p.z,
        y: ground.height(p.x, p.z) - 0.3,
        h: 1.8,
        hx: l / 2,
        hz: 0.08,
        rot: -Math.atan2(p.tz, p.tx),
        r: Math.hypot(l / 2, 0.08),
      });
    }
  }
  return out;
}

export function meshFences(
  runs: FenceRun[],
  frame: (x: number, z: number) => Frame,
  lift: Lift,
): void {
  for (const run of runs) {
    if (run.kind !== 'mesh') continue;
    const line: Vector2[] = [];
    const n = Math.max(1, Math.round((run.to - run.from) / 2.5));
    for (let i = 0; i <= n; i++) {
      const s = run.from + ((run.to - run.from) * i) / n;
      const p = streetAt(s, run.side * FENCE_T);
      line.push(new Vector2(p.x, p.z));
    }
    meshFence(frame(line[0].x, line[0].y), line, {
      bottom: run.base ? 0.35 : 0.05,
      top: 1.4,
      base: run.base,
      post: run.base ? '#2f5f45' : '#c6c1b6',
      postTop: 1.55,
      square: true,
      even: true,
      lift,
    });
  }
}
