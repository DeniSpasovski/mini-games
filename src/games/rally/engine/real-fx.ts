/**
 * The realism effects that only `WebGPURenderer` draws (engine/gpu/post-real.ts), on High. To compare: `?real=0` turns all
 * off, `?taa=0` one of them, `?real=0&taa=1` leaves one; a number other than 1 is that effect's strength (`?rays=2`).
 */

export const REAL_EFFECTS = [
  /** The scene drawn as light and tone mapped after the effects (by day; night already is). */
  'raw',
  /** Anti-aliasing over time in place of multisampling; a lower render scale is worked up to the full picture by it. */
  'taa',
  /** The exposure follows the picture's brightness, as an onboard camera's does. */
  'autoexp',
  /** That exposure leaves the car out: or a white bonnet would darken the road and a black one light it. */
  'meter',
  /** The car's shadow from a map of its own, sharp where the tyres stand (gpu/car-shadow.ts). */
  'carshadow',
  /** Short shadows where things meet, marched through the depth towards the sun. */
  'contact',
  /** Sun rays through the trees. */
  'rays',
  /** Light thrown from lit surfaces onto those around them. */
  'bounce',
  /** Less of the sky's light where things stand close: ditches, grass roots, the inside of a crown. */
  'shade',
  /** Large dark regions brought up before the tone curve, the contrast inside each left as it is. */
  'local',
  /** Dust in the trees' shadows stays dark, in the sun it glows. */
  'dustlight',
] as const;

export type RealEffect = (typeof REAL_EFFECTS)[number];
export type RealFx = Record<RealEffect, number>;

export function realFx(search: string): RealFx {
  const p = new URLSearchParams(search);
  const all = p.get('real') === '0' ? 0 : 1;
  return Object.fromEntries(
    REAL_EFFECTS.map((name) => {
      const v = p.get(name);
      const n = v === null || v === '' ? all : Number(v);
      return [name, Number.isFinite(n) ? Math.min(Math.max(n, 0), 4) : 0];
    }),
  ) as RealFx;
}
