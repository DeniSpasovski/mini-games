import { AdditiveBlending, NormalBlending, type Material } from 'three';
import type { NodeMaterial } from 'three/webgpu';
import { clamp, float, Fn, max, mix, pow, vec4 } from 'three/tsl';
import { own } from './pass';
import type { V3, V4 } from './world';

/**
 * See-through layers. The looks (dust, tinted glass, tyre marks, glows) were made by day on a picture already encoded
 * for the screen, where they were mixed as the eye sees it. This renderer mixes the scene's light, in which the same
 * opacity lets much more of a bright layer or a dark background through, so opacity and colour are turned into the ones
 * that end up looking the same over `behind`, the light usually behind the layer.
 */

/** 1 by day, 0 where the looks were made on the scene's light too (the night's post effects). */
export const screenLayers = own(1);

const GAMMA = 2.2;
/** Usual light behind a layer: the ground by day; a cabin behind tinted glass. */
const GROUND = 0.1;
export const CABIN = 0.015;
const shown = (c: unknown): V3 =>
  pow(max(c as V3, 0), 1 / GAMMA) as unknown as V3;

/** `out` (colour, opacity) laid over the picture. */
export const layOver = (out: V4, behind = GROUND): V4 =>
  Fn(() => {
    const o = vec4(out).toVar();
    const a = clamp(o.a, 0, 1).toVar();
    const clear = float(1).sub(a).toVar();
    const b = clear.mul(behind ** (1 / GAMMA)).toVar();
    const alpha = float(1).sub(pow(clear, GAMMA)).toVar();
    const add = pow(shown(o.rgb).mul(a).add(b), GAMMA).sub(pow(b, GAMMA));
    return vec4(
      mix(o.rgb, add.div(max(alpha, 1e-4)), screenLayers),
      mix(a, alpha, screenLayers),
    );
  })() as unknown as V4;

/** Light `c` added to the picture. */
export const addLight = (c: V3, behind = GROUND): V3 =>
  mix(
    c,
    pow(shown(c).add(behind ** (1 / GAMMA)), GAMMA).sub(behind),
    screenLayers,
  ) as unknown as V3;

/** `node` (made for `src`) with its see-through colour turned into the one for this renderer. */
export function layered(node: NodeMaterial, src: Material): void {
  if (!src.transparent || src.premultipliedAlpha) return;
  const add = src.blending === AdditiveBlending;
  if (!add && src.blending !== NormalBlending) return;
  const glass = 'RALLY_CAR_GLASS' in (src.defines ?? {});
  const h = node as unknown as { setupOutput(b: unknown, out: V4): V4 };
  const output = h.setupOutput.bind(node);
  h.setupOutput = (b, out) => {
    const o = output(b, out);
    if (!add) return layOver(o, glass ? CABIN : GROUND);
    const v = vec4(o).toVar();
    return vec4(addLight(v.rgb.mul(v.a) as unknown as V3), 1) as unknown as V4;
  };
}
