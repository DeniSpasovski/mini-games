/**
 * Elevation profile of a stage (setup screen's stage strip), from its card's polyline (stage-card.ts `stage`: flat
 * [x, y, z, ...] from start to finish with the road's heights). No DOM.
 */
export interface StageProfile {
  /** Metres climbed, start to finish (every rise added up). */
  climb: number;
  /** The line as SVG polyline points in a `width` x `height` box, start at the left. */
  line: string;
  /** Where the split times are taken, as x in that box. */
  splits: number[];
}

/** The least height the box stands for (m): a flat stage stays flat, its road noise is not blown up into hills. */
const MIN_RANGE = 40;
const PAD = 3;

export function stageProfile(
  stage: readonly number[],
  splits: number,
  width: number,
  height: number,
): StageProfile {
  const count = Math.floor(stage.length / 3);
  const along = [0];
  let climb = 0;
  let min = stage[1];
  let max = stage[1];
  for (let i = 1; i < count; i++) {
    const a = (i - 1) * 3;
    const b = i * 3;
    along.push(
      along[i - 1] +
        Math.hypot(stage[b] - stage[a], stage[b + 2] - stage[a + 2]),
    );
    climb += Math.max(0, stage[b + 1] - stage[a + 1]);
    min = Math.min(min, stage[b + 1]);
    max = Math.max(max, stage[b + 1]);
  }
  const total = along[count - 1] || 1;
  const range = Math.max(MIN_RANGE, max - min);
  const floor = (min + max - range) / 2;
  const line = along
    .map((d, i) => {
      const x = (d / total) * width;
      const y =
        height -
        PAD -
        ((stage[i * 3 + 1] - floor) / range) * (height - 2 * PAD);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return {
    climb,
    line,
    splits: Array.from(
      { length: splits },
      (_, i) => ((i + 1) / (splits + 1)) * width,
    ),
  };
}
