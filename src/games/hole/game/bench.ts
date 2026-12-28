/**
 * The speed test, `?bench=1`: on every map (or the `?map=` one) a bot plays from the start at hole levels 1, 8 and
 * 15, the game measures each frame and ends on a table to read off the screen (or copy). Same seed, same spots,
 * one sim step per frame, so two devices or two builds draw the same pictures.
 */
export const BENCH_LEVELS = [1, 8, 15];
/** Seconds skipped after a change of scene (shader compiles, first uploads), then measured. */
const WARMUP = 1.5;
const MEASURE = 7;

export interface BenchStep {
  map: string;
  level: number;
}

/** One frame: time since the last one, time spent making it, and what it drew. */
export interface BenchSample {
  frameMs: number;
  workMs: number;
  triangles: number;
  calls: number;
}

export interface BenchRow extends BenchStep {
  frames: number;
  fps: number;
  avgMs: number;
  /** 99th percentile and longest frame. */
  p99Ms: number;
  worstMs: number;
  /** JavaScript time per frame (game + draw calls; the GPU is not in it). */
  workMs: number;
  triangles: number;
  calls: number;
}

export function summarise(step: BenchStep, samples: BenchSample[]): BenchRow {
  const n = Math.max(1, samples.length);
  const sorted = samples.map((s) => s.frameMs).sort((a, b) => a - b);
  const sum = (pick: (s: BenchSample) => number): number =>
    samples.reduce((t, s) => t + pick(s), 0);
  const avgMs = sum((s) => s.frameMs) / n;
  return {
    ...step,
    frames: samples.length,
    fps: avgMs ? 1000 / avgMs : 0,
    avgMs,
    p99Ms: sorted[Math.floor((sorted.length - 1) * 0.99)] ?? 0,
    worstMs: sorted[sorted.length - 1] ?? 0,
    workMs: sum((s) => s.workMs) / n,
    triangles: Math.max(0, ...samples.map((s) => s.triangles)),
    calls: Math.max(0, ...samples.map((s) => s.calls)),
  };
}

export class Bench {
  readonly steps: BenchStep[];
  readonly rows: BenchRow[] = [];
  private index = 0;
  private time = 0;
  private samples: BenchSample[] = [];
  private note: HTMLElement;

  constructor(
    private root: HTMLElement,
    maps: string[],
    /** Set the scene of a step up. */
    private start: (step: BenchStep) => void,
    /** Shown under the table: what drew it. */
    private about: () => string,
  ) {
    this.steps = maps.flatMap((map) =>
      BENCH_LEVELS.map((level) => ({ map, level })),
    );
    this.note = box(root, 'left:8px;bottom:8px;');
  }

  /** Take the test's notes off the screen (left before the end). */
  stop(): void {
    this.note.remove();
  }

  get done(): boolean {
    return this.index >= this.steps.length;
  }

  /** Call once before the first frame. */
  begin(): void {
    this.open();
  }

  private open(): void {
    const step = this.steps[this.index];
    this.time = 0;
    this.samples = [];
    this.note.textContent = `Speed test ${this.index + 1} / ${this.steps.length}: ${step.map}, level ${step.level}`;
    this.start(step);
  }

  /** Feed one drawn frame. */
  frame(sample: BenchSample): void {
    if (this.done) return;
    this.time += sample.frameMs / 1000;
    if (this.time < WARMUP) return;
    this.samples.push(sample);
    if (this.time < WARMUP + MEASURE) return;
    this.rows.push(summarise(this.steps[this.index], this.samples));
    this.index++;
    if (this.done) this.report();
    else this.open();
  }

  private report(): void {
    this.note.remove();
    const head = [
      'map',
      'lv',
      'fps',
      'avg ms',
      '99% ms',
      'worst',
      'js ms',
      'tris',
      'calls',
    ];
    const lines = this.rows.map((r) => [
      r.map,
      String(r.level),
      r.fps.toFixed(0),
      r.avgMs.toFixed(1),
      r.p99Ms.toFixed(1),
      r.worstMs.toFixed(0),
      r.workMs.toFixed(1),
      `${(r.triangles / 1000).toFixed(0)}k`,
      String(r.calls),
    ]);
    const width = head.map((h, i) =>
      Math.max(h.length, ...lines.map((l) => l[i].length)),
    );
    const text = [head, ...lines]
      .map((l) =>
        l
          .map((v, i) => (i ? v.padStart(width[i]) : v.padEnd(width[i])))
          .join('  '),
      )
      .concat('', this.about())
      .join('\n');
    const panel = box(
      this.root,
      'left:50%;top:50%;transform:translate(-50%,-50%);max-height:92%;overflow:auto;pointer-events:auto;',
    );
    const table = document.createElement('div');
    table.textContent = text;
    const copy = document.createElement('button');
    copy.textContent = 'Copy results';
    copy.style.cssText = 'margin-top:10px;font:inherit;padding:8px 14px;';
    copy.onclick = () => {
      void navigator.clipboard?.writeText(text).then(
        () => (copy.textContent = 'Copied'),
        () => (copy.textContent = 'Could not copy: take a screenshot'),
      );
    };
    panel.append(table, copy);
  }
}

function box(root: HTMLElement, place: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'hg-bench';
  el.style.cssText = `position:absolute;z-index:30;padding:10px 12px;border-radius:8px;background:rgba(0,0,0,.78);color:#e8fff0;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre;pointer-events:none;${place}`;
  root.append(el);
  return el;
}
