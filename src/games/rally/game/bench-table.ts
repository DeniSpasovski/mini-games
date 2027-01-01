/**
 * The speed test's numbers and its table (`?bench=1`, game/bench.ts): what was measured on each stage, as text that fits a
 * message. No DOM: tests/rally/bench-table.test.ts.
 */

/** The stretches it drives (metres along the stage road), the lightest stage first: a phone that runs out of memory on the last one still has the others. */
export const BENCH_STAGES = [
  // Woods and meadow.
  { stage: 'rattler', from: 5300 },
  // The hairpins in the forest.
  { stage: 'vodno', from: 1200 },
  // The parkway.
  { stage: 'jackie', from: 2250 },
] as const;

/** What the frames of one drive took. */
export interface BenchSamples {
  /** ms from one frame to the next. */
  gaps: number[];
  /** ms the page worked on each. */
  page: number[];
  /** ms the graphics card worked on each, where the browser tells. */
  graphics: number[];
  /** ms a frame takes from start to finish when nothing else runs: page and graphics card, not held to the screen's rate. */
  alone: number[];
}

export interface BenchRow {
  /** What was changed (`no trees`); the drives with everything on are `ALL`. */
  name: string;
  frames: number;
  avg: number;
  /** The mean of the slowest 1 % of frames. */
  slow: number;
  /** Frames over 20 ms. */
  over20: number;
  page: number;
  /** null: the browser does not time its graphics. */
  graphics: number | null;
  alone: number | null;
}

export interface BenchStage {
  stage: string;
  from: number;
  loadS?: number;
  /** The drive as a player has it (render scale Auto at work). */
  drive?: BenchRow;
  /** Metres it covered. */
  metres?: number;
  /** Lowest and last render scale in it; the parts are measured at the last. */
  scale?: { low: number; last: number; auto: boolean };
  canvas?: string;
  parts: BenchRow[];
  /** Why there is no more of it. */
  note?: string;
}

export const ALL = 'everything on';

const mean = (a: number[]): number =>
  a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);

/** The value `share` of the numbers lie below. */
export function quantile(a: number[], share: number): number | null {
  if (!a.length) return null;
  return [...a].sort((x, y) => x - y)[Math.floor(a.length * share)];
}

export function benchRow(name: string, s: BenchSamples): BenchRow {
  const sorted = [...s.gaps].sort((a, b) => b - a);
  return {
    name,
    frames: s.gaps.length,
    avg: mean(s.gaps),
    slow: mean(sorted.slice(0, Math.max(1, Math.round(sorted.length / 100)))),
    over20: s.gaps.filter((ms) => ms > 20).length,
    page: quantile(s.page, 0.5) ?? 0,
    graphics: quantile(s.graphics, 0.5),
    // (the quicker ones: whatever else the device does only makes a frame slower)
    alone: quantile(s.alone, 0.25),
  };
}

const ms = (x: number | null | undefined): string =>
  x === null || x === undefined ? '-' : x.toFixed(1);

/** What a part costs: the drives with everything on, before and after the parts, less the drive without it. */
function saved(
  parts: BenchRow[],
  row: BenchRow,
  of: 'graphics' | 'alone',
): number | null {
  const all = parts
    .filter((p) => p.name === ALL)
    .map((p) => p[of])
    .filter((x) => x !== null);
  const without = row[of];
  return all.length && without !== null ? mean(all) - without : null;
}

/** Columns lined up; the first to the left, the numbers to the right. */
export function columns(lines: string[][]): string {
  const width = lines[0].map((_, i) =>
    Math.max(...lines.map((l) => (l[i] ?? '').length)),
  );
  return lines
    .map((l) =>
      l
        .map((c, i) => (i ? c.padStart(width[i]) : c.padEnd(width[i])))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}

const signed = (x: number | null): string =>
  x === null ? '-' : `${x < 0 ? '-' : '+'}${Math.abs(x).toFixed(1)}`;

/** One stage as text. */
export function stageText(s: BenchStage): string {
  const head = [
    `${s.stage} from ${s.from} m`,
    s.loadS === undefined ? '' : `loaded in ${s.loadS.toFixed(0)} s`,
    s.canvas ?? '',
  ]
    .filter(Boolean)
    .join(', ');
  const out = [`== ${head}`];
  const d = s.drive;
  if (d) {
    const scale = s.scale!;
    out.push(
      `drive, ${s.metres} m: ${(1000 / d.avg).toFixed(0)} fps, frame ${ms(d.avg)} ms, slowest 1 % ${ms(d.slow)} ms, ` +
        `${d.over20} of ${d.frames} frames over 20 ms`,
      `page ${ms(d.page)} ms, graphics ${d.graphics === null ? 'not timed by this browser' : `${ms(d.graphics)} ms`}, ` +
        `render scale ${Math.round(scale.last * 100)} %${scale.auto ? ` (Auto, lowest ${Math.round(scale.low * 100)} %)` : ''}`,
    );
  }
  const by = s.parts.some((p) => p.graphics !== null) ? 'graphics' : 'alone';
  if (s.parts.length)
    out.push(
      columns([
        ['', 'frame', 'slow 1%', 'page', 'graph', 'alone', 'saves'],
        ...s.parts.map((p) => [
          p.name,
          ms(p.avg),
          ms(p.slow),
          ms(p.page),
          ms(p.graphics),
          ms(p.alone),
          p.name === ALL ? '' : signed(saved(s.parts, p, by)),
        ]),
      ]),
    );
  if (s.note) out.push(s.note);
  return out.join('\n');
}

/** The whole result, as it is copied. */
export function benchText(about: string[], stages: BenchStage[]): string {
  return [
    about.join('\n'),
    ...stages.map(stageText),
    'ms. alone = one frame from start to finish, page and graphics card, not held to the screen; saves = graphics ms, or alone where graphics are not timed.',
  ].join('\n\n');
}
