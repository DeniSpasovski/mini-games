import { describe, expect, test } from '@rstest/core';
import {
  GATE_MARGIN,
  PENALTY_MISSED_GATE,
  type StageEvent,
  StageTimer,
} from '../../src/games/rally/game/stage';
import { testMap } from '../../src/games/rally/maps/test/map';
import { World } from '../../src/games/rally/world/world';

/**
 * A split / finish line crossed outside the road is a missed gate: no reset, +PENALTY_MISSED_GATE each at the finish.
 */
const world = new World(testMap);
const DT = 1 / 240;
const { start, finish } = world.stage;

/** Drive the whole stage; `off(along)` = metres beyond the left road edge (0 = on the road). */
function run(off: (along: number) => number): {
  timer: StageTimer;
  events: StageEvent[];
} {
  const timer = new StageTimer(world, 'test.missedgate');
  const events: StageEvent[] = [];
  timer.on((e) => events.push(e));
  timer.countdown = 0;
  timer.update(DT, 0, 0, 0, 1, 0);
  for (let a = start - 9; a < finish + 10; a += 20 * DT) {
    const s = world.road.at(a);
    const hw = world.road.samples[Math.round(a)].halfWidth;
    const o = off(a);
    const lat = o > 0 ? hw + o : 0;
    timer.update(DT, s.x + s.tz * lat, s.z - s.tx * lat, s.tx, s.tz, 20);
  }
  return { timer, events };
}

const nearLine = (a: number, line: number, w = 6) => Math.abs(a - line) < w;

describe('missed gates', () => {
  test('a clean run has no gate penalty', () => {
    const { timer, events } = run(() => 0);
    expect(timer.phase).toBe('finished');
    expect(timer.missedGates).toBe(0);
    expect(timer.penalty).toBe(0);
    expect(events.some((e) => e.missed)).toBe(false);
  });

  test('just beside the road edge (inside the margin) counts as passed', () => {
    const { timer } = run((a) =>
      world.stage.splits.some((l) => nearLine(a, l)) || nearLine(a, finish)
        ? GATE_MARGIN * 0.5
        : 0,
    );
    expect(timer.missedGates).toBe(0);
  });

  test('a split crossed outside the road: no reset, +10 s only at the finish', () => {
    const split = world.stage.splits[0];
    const { timer, events } = run((a) => (nearLine(a, split) ? 4 : 0));
    const sp = events.find((e) => e.type === 'split' && e.index === 0);
    expect(sp?.missed).toBe(true);
    expect(events.some((e) => e.type === 'cut')).toBe(false);
    expect(timer.missedGates).toBe(1);
    const fin = events.find((e) => e.type === 'finish')!;
    expect(fin.penalty).toBe(PENALTY_MISSED_GATE);
    expect(fin.missedGates).toBe(1);
    // the clock only jumps at the finish: the split time has no penalty in it
    expect(timer.splitTimes[0]).toBeLessThan(timer.finishTime! / 2);
    expect(timer.finishTime).toBeCloseTo(timer.time, 5);
  });

  test('missing the finish line itself and a split adds both', () => {
    const split = world.stage.splits[0];
    const { timer } = run((a) =>
      nearLine(a, split) || nearLine(a, finish) ? 4 : 0,
    );
    expect(timer.missedGates).toBe(2);
    expect(timer.penalty).toBe(2 * PENALTY_MISSED_GATE);
  });
});
