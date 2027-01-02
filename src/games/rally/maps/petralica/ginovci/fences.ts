import { BoxGeometry, Matrix4, Vector2 } from 'three';
import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import {
  FENCE,
  FENCE_CORNER,
  FENCE_GATE,
  FENCE_LEN,
  STREET_FENCE,
} from '../../../assets/builders/yard-fences';
import type { Frame } from '../../ajvatovci/start-row/build/kit';
import { meshFence } from '../../ajvatovci/start-row/build/props';
import {
  BLACK,
  FENCE_T,
  streetAt,
  onwardOf,
  turnsOf,
  type FenceKind,
  type FenceRun,
  type P,
} from './layout';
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
  plaster: [FENCE.rendered[1], STREET_FENCE.blueGate],
  white: [FENCE.railing[2], FENCE_GATE.railing],
  firewood: [STREET_FENCE.firewood, FENCE_GATE.railing],
  parkStone: [STREET_FENCE.parkStone, FENCE_GATE.railing],
  rose: [STREET_FENCE.rose, FENCE_GATE.railing],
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
    o: { variant: number; y: number; sx?: number },
  ) => void,
): void {
  for (const run of runs) {
    const { side, from, to, kind, gates = [] } = run;
    if (kind === 'mesh') continue;
    const [panel, gate] = PANEL[kind];
    const n = Math.floor((to - from) / FENCE_LEN);
    const at = (i: number) => streetAt(from + i * FENCE_LEN, side * FENCE_T);
    // A panel lies level, its foot in the ground: on the lower of its two ends.
    const level = (ax: number, az: number, bx: number, bz: number) =>
      Math.min(ground.height(ax, az), ground.height(bx, bz)) + 0.05;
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
          y: level(a.x, a.z, b.x, b.z),
          // (the street's 3 m are longer on the outside of a bend, shorter inside it)
          sx: Math.hypot(b.x - a.x, b.z - a.z) / FENCE_LEN,
        },
      );
    }
    for (const { a, b, back } of turnsOf(run)) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [ux, uz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const rotY = -Math.atan2(side * uz, side * ux);
      // (whole panels from the corner; what is left at the far end one more, a hand behind the last)
      const whole = Math.floor(l / FENCE_LEN + 0.05);
      const rest = l - whole * FENCE_LEN > 0.4;
      for (let i = 0; i < whole + (rest ? 1 : 0); i++) {
        const last = i === whole;
        const d = last ? l - FENCE_LEN / 2 : (i + 0.5) * FENCE_LEN;
        const k = back === a ? l - d : d;
        const [x, z] = [a[0] + ux * k, a[1] + uz * k];
        const h = FENCE_LEN / 2;
        const set = last ? 0.03 : 0;
        put(
          'yard_fence',
          x - Math.sin(rotY) * set,
          z - Math.cos(rotY) * set,
          rotY,
          {
            variant: panel,
            y: level(x - ux * h, z - uz * h, x + ux * h, z + uz * h),
          },
        );
      }
      // The post that joins the two sides, as high as the higher of them.
      const corner = back === a ? b : a;
      const u = back === a ? -FENCE_LEN : FENCE_LEN;
      const [p, q] = back === a ? [at(0), at(1)] : [at(n - 1), at(n)];
      put('fence_corner', corner[0], corner[1], rotY, {
        variant: FENCE_CORNER[kind === 'plaster' ? 'block' : kind],
        y: Math.max(
          level(p.x, p.z, q.x, q.z),
          level(...corner, corner[0] + ux * u, corner[1] + uz * u),
        ),
      });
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
    if (run.kind === 'mesh')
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
    const sides = run.kind === 'mesh' ? turnsOf(run) : [];
    for (const [a, b] of [
      ...sides.map((t) => [t.a, t.b]),
      ...onwardOf(run).flatMap((line) =>
        line.slice(1).map((b, i) => [line[i], b]),
      ),
    ]) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.ceil(l / 4);
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n;
        const [x, z] = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
        out.push({
          kind: 'box',
          x,
          z,
          y: ground.height(x, z) - 0.3,
          h: 1.8,
          hx: l / n / 2,
          hz: 0.08,
          rot: -Math.atan2(b[1] - a[1], b[0] - a[0]),
          r: Math.hypot(l / n / 2, 0.08),
        });
      }
    }
  }
  return out;
}

/** a -> b in steps of 2.5 m, so a fence follows the ground. */
function steps(a: P, b: P): Vector2[] {
  const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.5));
  return Array.from({ length: n + 1 }, (_, i) =>
    new Vector2(...a).lerp(new Vector2(...b), i / n),
  );
}

/** Posts at the line's points, two rails, a cross of laths between. */
function lathFence(f: Frame, line: Vector2[], color: string, lift: Lift): void {
  for (const [i, a] of line.entries()) {
    const ya = lift(a.x, a.y);
    f.box(
      'paint',
      [a.x - 0.05, ya - 0.3, a.y - 0.05],
      [a.x + 0.05, ya + 1.12, a.y + 0.05],
      color,
    );
    const b = line[i + 1];
    if (!b) return;
    const yb = lift(b.x, b.y);
    const yaw = new Matrix4().makeRotationY(-Math.atan2(b.y - a.y, b.x - a.x));
    const long = a.distanceTo(b);
    for (const [from, to] of [
      [1, 1],
      [0.25, 0.25],
      [0.3, 0.95],
      [0.95, 0.3],
    ]) {
      const [y0, y1] = [ya + from, yb + to];
      const l = Math.hypot(long, y1 - y0) / 2;
      f.box('paint', [-l, -0.045, -0.015], [l, 0.045, 0.015], color, {
        matrix: new Matrix4()
          .makeTranslation((a.x + b.x) / 2, (y0 + y1) / 2, (a.y + b.y) / 2)
          .multiply(yaw)
          .multiply(new Matrix4().makeRotationZ(Math.atan2(y1 - y0, long))),
      });
    }
  }
}

/** Posts at the line's points, two rails, upright bars between. */
function barFence(f: Frame, line: Vector2[], color: string, lift: Lift): void {
  const post = (x: number, z: number, h: number, r: number) => {
    const y = lift(x, z);
    f.box('paint', [x - r, y - 0.2, z - r], [x + r, y + h, z + r], color);
  };
  for (const [i, a] of line.entries()) {
    post(a.x, a.y, 1.5, 0.035);
    const b = line[i + 1];
    if (!b) return;
    const long = a.distanceTo(b);
    const [ya, yb] = [lift(a.x, a.y), lift(b.x, b.y)];
    // (up and down with the ground, its bars upright)
    const turn = new Matrix4()
      .makeTranslation((a.x + b.x) / 2, (ya + yb) / 2, (a.y + b.y) / 2)
      .multiply(new Matrix4().makeRotationY(-Math.atan2(b.y - a.y, b.x - a.x)))
      .multiply(new Matrix4().makeShear((yb - ya) / long, 0, 0, 0, 0, 0));
    for (const y of [0.18, 1.3])
      f.box(
        'paint',
        [-long / 2, y, -0.015],
        [long / 2, y + 0.04, 0.015],
        color,
        { matrix: turn },
      );
    const n = Math.round(long / 0.125);
    for (let k = 1; k < n; k++) {
      const u = -long / 2 + (long * k) / n;
      f.box(
        'paint',
        [u - 0.009, 0.12, -0.009],
        [u + 0.009, 1.42, 0.009],
        color,
        {
          matrix: turn,
        },
      );
    }
  }
}

/** A square concrete pillar at a fence's end. */
function pillar(f: Frame, at: Vector2, lift: Lift): void {
  const g = new BoxGeometry(0.34, 1.6, 0.34);
  f.add('castPole', g, '#c4c1b8', {
    matrix: new Matrix4().makeTranslation(at.x, lift(at.x, at.y) + 0.5, at.y),
  });
}

export function meshFences(
  runs: FenceRun[],
  frame: (x: number, z: number) => Frame,
  lift: Lift,
): void {
  for (const run of runs) {
    for (const line of onwardOf(run))
      line.slice(1).forEach((b, i) => {
        const wire = steps(line[i], b);
        meshFence(frame(wire[0].x, wire[0].y), wire, {
          ...{ bottom: 0.05, top: 1.4, postTop: 1.55 },
          base: false,
          post: run.kind === 'mesh' && run.paint ? run.paint : '#c6c1b6',
          square: true,
          even: true,
          lift,
        });
      });
    if (run.kind !== 'mesh') continue;
    const street: Vector2[] = [];
    const n = Math.max(1, Math.round((run.to - run.from) / 2.5));
    for (let i = 0; i <= n; i++) {
      const s = run.from + ((run.to - run.from) * i) / n;
      const p = streetAt(s, run.side * FENCE_T);
      street.push(new Vector2(p.x, p.z));
    }
    const lines = [street, ...turnsOf(run).map(({ a, b }) => steps(a, b))];
    const old = typeof run.base === 'number' ? run.base : undefined;
    const bottom = old ?? (run.base ? 0.35 : 0.05);
    const wire = run.timber ? BLACK : run.paint;
    for (const line of lines) {
      const f = frame(line[0].x, line[0].y);
      if (run.timber) {
        if (line === street) {
          lathFence(f, line, run.paint ?? '#dcdad2', lift);
          pillar(f, line[line.length - 1], lift);
          continue;
        }
      }
      if (run.bars) {
        barFence(f, line, run.paint ?? BLACK, lift);
        continue;
      }
      if (run.net)
        f.sweep(
          'shadeNet',
          line,
          [
            [run.side * 0.03, bottom + 0.03],
            [run.side * 0.03, (old ?? 0.35) + 1],
          ],
          run.net,
          { lift },
        );
      meshFence(f, line, {
        ...(run.gate
          ? { bottom: 0.1, top: 1.2, postTop: 1.22, midRail: 0.8 }
          : {
              bottom,
              top: (old ?? 0.35) + 1.05,
              postTop: old ? old + 1.2 : 1.55,
            }),
        base: !!run.base,
        baseColor: old ? '#a89f92' : undefined,
        post: wire ?? (run.base ? '#2f5f45' : '#c6c1b6'),
        rail: wire,
        ...(run.piers && { post: run.piers, half: 0.14, postTop: 1.5 }),
        square: true,
        even: true,
        lift,
      });
    }
  }
}
