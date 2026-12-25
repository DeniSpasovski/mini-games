import {
  Break,
  cameraPosition,
  dot,
  float,
  Fn,
  If,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  normalWorldGeometry,
  positionWorld,
  smoothstep,
  sqrt,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { WIDE_TEXEL, WIDE_WINDOW } from '../../world/gpu-grass-field';
import { FADE, uniforms } from '../../world/shader-plants';
import type { Footing } from './ground';
import { CROP_LIGHT } from './plants';
import { noise, swardUniforms } from './sward';
import { mapOf, uniformOf, type F, type V2, type V4 } from './world';

/** Seen from far the tops are all ears, their lit sides out. */
const CLEAR = vec3(1.14, 1.19, 1.34);
/** Looks on the way through the crop. */
const STEPS = 14;

/**
 * Standing wheat past the stems of engine/gpu/plants.ts, to a kilometre, without geometry: the ground's shader follows
 * the view ray back through the layer the crop stands in, to where it came in: over the tops, or through the wall at the
 * near edge of a field. So a field hides what lies behind it. rgb its colour, a how much of the ground it hides.
 */
export function farCrop(p: V2, g: Footing, away: F): V4 {
  const cover = mapOf(swardUniforms.cover) as unknown as {
    sample(p: unknown): { level(n: unknown): V4 };
  };
  const range = uniformOf(swardUniforms.range, 'vec4');
  const height = uniformOf(uniforms.uPlCropH, 'float');
  const stalk = uniformOf(uniforms.uPlCrop, 'vec3').mul(CROP_LIGHT);
  const ear = uniformOf(uniforms.uPlEar, 'vec3').mul(CROP_LIGHT);
  /** Metres inside a crop. */
  const inside = (q: unknown) =>
    cover.sample((q as V2).div(WIDE_TEXEL * WIDE_WINDOW)).level(float(0))
      .w as unknown as F;

  return Fn(() => {
    const out = vec4(0).toVar();
    // (it starts under the last stems, which stand before it)
    const shown = smoothstep(FADE - 20, FADE, away)
      .mul(float(1).sub(smoothstep(range.z, range.w, away)))
      .toVar();
    If(shown.greaterThan(0), () => {
      const v = normalize(positionWorld.sub(cameraPosition)).toVar();
      const fall = max(dot(v, normalize(normalWorldGeometry)).negate(), 1e-3);
      /** Metres the ray falls for a metre along the ground. */
      const steep = fall
        .div(sqrt(max(float(1).sub(fall.mul(fall)), 1e-4)))
        .toVar();
      const back = normalize(v.xz.add(vec2(1e-6, 0)))
        .negate()
        .toVar();
      const top = height.mul(0.95).toVar();
      /** Where the ray comes down to the tops, m before the ground it meets (not back into the near plants' reach). */
      const from = min(
        top.div(steep),
        max(away.sub(FADE - 20), 0).min(160),
      ).toVar();
      const h = float(from).toVar();
      const least = from.div(STEPS - 1).toVar();
      const hit = float(0).toVar();
      /** The last look outside the crop, on the camera's side. */
      const before = float(h).toVar();
      Loop(STEPS, () => {
        const d = inside(p.add(back.mul(h))).toVar();
        If(d.greaterThan(0), () => {
          hit.assign(1);
          Break();
        });
        If(h.lessThanEqual(0), () => {
          Break();
        });
        before.assign(h);
        h.assign(max(0, h.sub(max(d.negate(), least))));
      });
      // Stepped over the field's edge: back onto it.
      If(hit.greaterThan(0).and(before.greaterThan(h)), () => {
        Loop(5, () => {
          const middle = before.add(h).mul(0.5).toVar();
          If(inside(p.add(back.mul(middle))).greaterThan(0), () => {
            h.assign(middle);
          }).Else(() => {
            before.assign(middle);
          });
        });
      });
      If(hit.greaterThan(0), () => {
        const q = p.add(back.mul(h)).toVar() as unknown as V2;
        /** 0 the foot of the crop .. 1 its tops. */
        const s = min(1, h.mul(steep).div(top)).toVar();
        const pixel = max(
          min(length(g.dx), length(g.dy)),
          away.mul(2e-4),
        ).toVar();
        const seen = (size: number) =>
          float(1).sub(smoothstep(size * 0.3, size, pixel));
        const mottle = noise(q.div(0.45) as unknown as V2)
          .mul(seen(0.45))
          .mul(0.16)
          .add(
            noise(q.div(2.3) as unknown as V2)
              .mul(seen(2.3))
              .mul(0.1),
          )
          .add(noise(q.div(19) as unknown as V2).mul(0.08));
        // Over the tops one looks a little way down between the ears.
        const at = min(s, 0.93);
        out.assign(
          vec4(
            mix(stalk, ear, smoothstep(0.62, 0.9, at))
              .mul(at.mul(at).mul(0.62).add(0.38))
              .mul(mottle.add(1))
              .mul(CLEAR),
            shown,
          ),
        );
      });
    });
    return out;
  })() as unknown as V4;
}
