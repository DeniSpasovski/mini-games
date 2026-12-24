/**
 * Test flags for the realism effects that only `WebGPURenderer` draws (engine/gpu/post-real.ts), High quality only and
 * off without them. `?real=1` turns all on; each also goes alone, and `0` turns one off again (`?real=1&taa=0`). A
 * number other than 1 is that effect's strength (`?rays=2`).
 */

export const REAL_EFFECTS = [
  /** The scene drawn as light and tone mapped after the effects (by day; night already is). */
  'raw',
  /** Temporal anti-aliasing. */
  'taa',
  /** The exposure follows the picture's brightness, as an onboard camera's does. */
  'autoexp',
  /** Short shadows where things meet, marched through the depth towards the sun. */
  'contact',
  /** Sun rays through the trees. */
  'rays',
  /** Light thrown from lit surfaces onto those around them. */
  'bounce',
  /** Dust in the trees' shadows stays dark, in the sun it glows. */
  'dustlight',
] as const;

export type RealEffect = (typeof REAL_EFFECTS)[number];
export type RealFx = Record<RealEffect, number>;

export function realFx(search: string): RealFx {
  const p = new URLSearchParams(search);
  const all = p.get('real') === '1' ? 1 : 0;
  return Object.fromEntries(
    REAL_EFFECTS.map((name) => {
      const v = p.get(name);
      const n = v === null || v === '' ? all : Number(v);
      return [name, Number.isFinite(n) ? Math.min(Math.max(n, 0), 4) : 0];
    }),
  ) as RealFx;
}
