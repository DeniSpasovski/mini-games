import type { NetworkDef } from './types';

/** A kerbed gore island's stations resampled this often (m); the last this long blends into the land (m). */
export const KERBED_STEP = 1;
export const KERBED_FADE = 2;
/** Its kerb: this high over the paving, its sloped face this wide (m). */
export const KERBED_H = 0.15;
export const KERBED_IN = 0.15;

/**
 * How far the grass of a kerbed island (`NetworkDef.kerbedIslands`, drawn by mesh-street-space.ts) stands over the
 * paving under it at
 * `along` m of the stage road, `right` m right of its centre line; 0 off every island. For things that stand on it.
 */
export function kerbedIslandLift(
  net: NetworkDef | undefined,
  along: number,
  right: number,
): number {
  for (const il of net?.kerbedIslands ?? []) {
    const st = il.stations;
    if (st.length < 2 || along < st[0][0] || along > st[st.length - 1][0])
      continue;
    let k = 0;
    while (k < st.length - 2 && st[k + 1][0] < along) k++;
    const f = (along - st[k][0]) / Math.max(1e-6, st[k + 1][0] - st[k][0]);
    const a = st[k][1] + (st[k + 1][1] - st[k][1]) * f;
    const b = st[k][2] + (st[k + 1][2] - st[k][2]) * f;
    if (
      right < Math.min(a, b) + KERBED_IN ||
      right > Math.max(a, b) - KERBED_IN
    )
      continue;
    return KERBED_H * Math.min(1, (along - st[0][0]) / KERBED_FADE);
  }
  return 0;
}
