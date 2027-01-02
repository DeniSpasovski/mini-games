import { valueNoise } from '../puddles';
import type { RoadSample } from './road';

/**
 * After the rain (`WeatherLook.drying`) a tarmac stage dries first where the cars run: their tyres throw the water off two
 * strips along the driven line. The shaders draw them (`DRY_TRACK_GLSL`, `dryTrack` in engine/gpu/wet.ts, on the road with
 * the wear attributes, world/road-wear.ts) and the wheels grip on them (`World.roofed`): keep the copies in step.
 */

/** The middle of a strip from the driven line, its half width and the soft damp edge beside it (m). */
export const DRY_TRACK = { at: 0.78, half: 0.27, soft: 0.22 };
/** Its edges wander this far (m) over `size` m; only drawn: they fray this far over `fine` m. */
export const DRY_EDGE_WANDER = { by: 0.3, size: 2.6, fray: 0.16, fine: 0.28 };
/** Damp stretches in it: size (m) and how dry it stays there at least. */
export const DRY_BREAK = { size: 7, least: 0.55 };

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How dry the road is, 0..1, `off` m from the driven line at world x / z. */
export function dryTrack(off: number, x: number, z: number): number {
  const { at, half, soft } = DRY_TRACK;
  const { by, size } = DRY_EDGE_WANDER;
  const d =
    Math.abs(Math.abs(off) - at) +
    by * (valueNoise(x / size + 5.3, z / size + 1.9) - 0.5);
  if (d >= half + soft) return 0;
  const n = valueNoise(x / DRY_BREAK.size, z / DRY_BREAK.size);
  return (
    (1 - smooth(half, half + soft, d)) *
    (DRY_BREAK.least + (1 - DRY_BREAK.least) * smooth(0.25, 0.55, n))
  );
}

/** GLSL twin of `dryTrack` (needs `wsVNoise`). */
export const DRY_TRACK_GLSL = /* glsl */ `
float wsDryTrack( float off, vec2 xz ) {
	float d = abs( abs( off ) - ${DRY_TRACK.at.toFixed(3)} ) + ${DRY_EDGE_WANDER.by.toFixed(3)} * ( wsVNoise( xz / ${DRY_EDGE_WANDER.size.toFixed(3)} + vec2( 5.3, 1.9 ) ) - 0.5 );
	d += ${DRY_EDGE_WANDER.fray.toFixed(3)} * ( wsVNoise( xz / ${DRY_EDGE_WANDER.fine.toFixed(3)} ) - 0.5 );
	return ( 1.0 - smoothstep( ${DRY_TRACK.half.toFixed(3)}, ${(DRY_TRACK.half + DRY_TRACK.soft).toFixed(3)}, d ) ) * mix( ${DRY_BREAK.least.toFixed(3)}, 1.0, smoothstep( 0.25, 0.55, wsVNoise( xz / ${DRY_BREAK.size.toFixed(3)} ) ) );
}`;

/** Metres the driven line moves into a bend per 1/m of curvature (a 30 m radius bend: ~1 m towards the inside). */
const LINE_GAIN = 32;

/**
 * Lateral offset (m, + left) of the line cars drive along a stage road: the middle on a straight (one lane), cut
 * towards the inside of a bend (curvature smoothed over ~30 m so the line starts turning in before the bend), kept so
 * the outer wheel stays ~0.3 m off the edge.
 */
export function drivenLine(samples: readonly RoadSample[]): Float32Array {
  const n = samples.length;
  const out = new Float32Array(n);
  let lo = 0;
  let hi = 0;
  let sum = 0;
  let wsum = 0;
  const R = 16;
  for (let i = 0; i < n; i++) {
    const d = samples[i].dist;
    while (hi < n && samples[hi].dist <= d + R) {
      const w = Math.max(
        1e-3,
        (samples[Math.min(n - 1, hi + 1)].dist -
          samples[Math.max(0, hi - 1)].dist) /
          2,
      );
      sum += samples[hi].curvature * w;
      wsum += w;
      hi++;
    }
    while (samples[lo].dist < d - R) {
      const w = Math.max(
        1e-3,
        (samples[Math.min(n - 1, lo + 1)].dist -
          samples[Math.max(0, lo - 1)].dist) /
          2,
      );
      sum -= samples[lo].curvature * w;
      wsum -= w;
      lo++;
    }
    const k = wsum > 0 ? sum / wsum : 0;
    const lim = Math.max(0, samples[i].halfWidth - 1.1);
    out[i] = Math.max(-lim, Math.min(lim, k * LINE_GAIN));
  }
  return out;
}
