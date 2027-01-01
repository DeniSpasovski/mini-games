import { describe, expect, test } from '@rstest/core';
import {
  ALL,
  BENCH_STAGES,
  benchRow,
  benchText,
  type BenchStage,
  columns,
  stageText,
} from '../../src/games/rally/game/bench-table';
import { STAGES_LIST } from '../../src/games/rally/release';

const samples = (gap: number, graphics: number[] = [], alone = [20]) => ({
  gaps: Array.from({ length: 200 }, (_, i) => (i < 2 ? gap * 3 : gap)),
  page: [3, 5, 4],
  graphics,
  alone,
});

describe('speed test table', () => {
  test('a row: average, slowest 1 %, late frames and medians', () => {
    const r = benchRow(ALL, samples(10, [7, 9, 8]));
    expect(r.frames).toBe(200);
    expect(r.avg).toBeCloseTo(10.2);
    expect(r.slow).toBe(30);
    expect(r.over20).toBe(2);
    expect(r.page).toBe(4);
    expect(r.graphics).toBe(8);
  });

  test('a part saves what the drives round it took more', () => {
    const stage: BenchStage = {
      stage: 'vodno',
      from: 1200,
      parts: [
        benchRow(ALL, samples(16, [10])),
        benchRow('no trees', samples(16, [7])),
        benchRow(ALL, samples(16, [11])),
      ],
    };
    expect(stageText(stage)).toMatch(/no trees .*\+3\.5$/m);
  });

  test('a browser that times no graphics: the frames drawn alone say it', () => {
    const stage: BenchStage = {
      stage: 'vodno',
      from: 1200,
      drive: benchRow(ALL, samples(16)),
      metres: 300,
      scale: { low: 0.7, last: 0.75, auto: true },
      parts: [
        benchRow(ALL, samples(16, [], [22])),
        benchRow('no trees', samples(16, [], [17])),
      ],
    };
    const text = stageText(stage);
    expect(text).toContain('not timed by this browser');
    expect(text).toContain('render scale 75 % (Auto, lowest 70 %)');
    expect(text).toMatch(/no trees .*\+5\.0$/m);
  });

  test('a stage the browser closed says so, the others keep their rows', () => {
    const text = benchText(
      ['a phone'],
      [
        { stage: 'rattler', from: 1, parts: [benchRow(ALL, samples(16))] },
        { stage: 'jackie', from: 1, parts: [], note: 'closed' },
      ],
    );
    expect(text).toContain('everything on');
    expect(text).toContain('== jackie from 1 m\nclosed');
  });

  test('columns line up', () => {
    expect(
      columns([
        ['', 'ms'],
        ['trees', '12.5'],
      ]),
    ).toBe('         ms\ntrees  12.5');
  });

  test('its stages are released ones', () => {
    const shipped = STAGES_LIST.filter((s) => !s.hideInProd).map((s) => s.id);
    for (const s of BENCH_STAGES) expect(shipped).toContain(s.stage);
  });
});
