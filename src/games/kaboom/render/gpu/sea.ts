import type { Material, Texture } from 'three';
import type { NodeMaterial } from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  cos,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  int,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  pmremTexture,
  positionGeometry,
  positionWorld,
  pow,
  reflect,
  sin,
  smoothstep,
  step,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { shell, uniformsOf, type Uniforms } from '../../../../shared/gpu/shell';
import type { F, V2, V3, V4 } from '../../../../shared/gpu/types';
import {
  CHOP,
  CHOP_LOW,
  ENV_GAIN,
  ENV_ROUGHNESS,
  REACH,
  RIPPLE_S,
  RIPPLES,
  SWELLS,
  WIND,
  type SeaData,
} from '../sea';

/** The sea (../sea.ts) for `WebGPURenderer`. */

const hash = Fn(([at]: [V2]) => {
  const p = fract(at.mul(vec2(123.34, 456.21))).toVar();
  p.addAssign(dot(p, p.add(45.32)));
  return fract(p.x.mul(p.y));
}) as unknown as (p: unknown) => F;
const noise = Fn(([p]: [V2]) => {
  const i = floor(p).toVar();
  const f0 = fract(p).toVar();
  const f = f0
    .mul(f0)
    .mul(float(3).sub(f0.mul(2)))
    .toVar();
  return mix(
    mix(hash(i), hash(i.add(vec2(1, 0))), f.x),
    mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), f.x),
    f.y,
  );
}) as unknown as (p: unknown) => F;

/** One wave (`waveGlsl`): its height, and its slope where a pixel (`fw` m) is finer than it. */
function wave(
  [len, amp, ang, phase]: readonly number[],
  steep: boolean,
  p: V2,
  t: F,
  fw: F | null,
): { h: F; s: V2 } {
  const k = (2 * Math.PI) / len;
  const w = Math.sqrt(9.81 * k) * 0.55;
  const dir = vec2(Math.cos(WIND + ang), Math.sin(WIND + ang));
  const ph = dot(p, dir).mul(k).sub(t.mul(w)).add(phase).toVar();
  const slope = steep ? amp : amp * k;
  const seen = fw
    ? float(1).sub(smoothstep(len * 0.12, len * 0.45, fw))
    : float(1);
  return {
    h: sin(ph).mul(amp) as unknown as F,
    s: dir.mul(cos(ph).mul(slope).mul(seen)) as unknown as V2,
  };
}

export function sea(src: Material, data: unknown): NodeMaterial {
  const { low, env } = data as SeaData;
  const u = uniformsOf(data as { uniforms: Uniforms });
  const time = u.f('uTime');
  const splashes = uniformArray(
    (data as { uniforms: Uniforms }).uniforms.uRip.value as never,
    'vec4',
  ) as unknown as { element(i: unknown): V4 };
  const m = shell(src);

  (m as unknown as { positionNode: unknown }).positionNode = Fn(() => {
    const p = positionGeometry.xz as unknown as V2;
    const h = float(positionGeometry.y).toVar();
    for (const w of SWELLS) h.addAssign(wave(w, false, p, time, null).h);
    return vec3(p.x, h, p.y);
  })();

  /** Distance to the nearest hull or the raft's edge (m). */
  const contact = (p: unknown): F => {
    const box = u.v4('uFieldBox');
    return u
      .map('uField')
      .sample((p as V2).sub(box.xy).mul(box.zw))
      .r.mul(REACH) as unknown as F;
  };
  const sky = (at: F): V3 => {
    const y = clamp(at, 0, 1).toVar();
    return mix(
      mix(u.v3('uSkyLow'), u.v3('uSkyMid'), smoothstep(0, 0.3, y)),
      u.v3('uSkyTop'),
      smoothstep(0.25, 0.85, y),
    ) as unknown as V3;
  };

  m.fragmentNode = Fn(() => {
    const p = positionWorld.xz.toVar() as unknown as V2;
    const t = time;
    const V = normalize(cameraPosition.sub(positionWorld)).toVar();
    const fw = length(fwidth(p)).toVar() as unknown as F;
    const c = contact(p).toVar() as unknown as F;
    const edge = abs(p).sub(u.v2('uHalf')).toVar();
    const sd = length(max(edge, 0))
      .add(min(max(edge.x, edge.y), 0))
      .toVar();

    // wind patches: the chop is livelier in some places than others
    const patchy = noise(p.mul(0.045).add(vec2(t.mul(0.012), t.mul(-0.008))))
      .mul(0.65)
      .add(noise(p.mul(0.13).sub(t.mul(0.02))).mul(0.35))
      .toVar();
    const h = float(0).toVar();
    const s = vec2(0).toVar();
    for (const w of SWELLS) {
      const v = wave(w, false, p, t, fw);
      h.addAssign(v.h);
      s.addAssign(v.s);
    }
    const gain = patchy
      .mul(0.9)
      .add(0.55)
      .mul(smoothstep(0, 1.2, c).mul(0.55).add(0.45))
      .toVar();
    // the chop on a gently warped grid
    const q = p
      .add(
        vec2(noise(p.mul(0.23)), noise(p.mul(0.23).add(7.3)))
          .sub(0.5)
          .mul(2.2),
      )
      .toVar() as unknown as V2;
    for (const w of low ? CHOP.slice(0, CHOP_LOW) : CHOP)
      s.addAssign(wave(w, true, q, t, fw).s.mul(gain));
    if (!low) {
      // wavelets lapping out from every hull
      const cg = vec2(
        contact(p.add(vec2(0.12, 0))).sub(c),
        contact(p.add(vec2(0, 0.12))).sub(c),
      ).div(0.12);
      s.addAssign(
        cg.mul(
          sin(c.mul(8.5).sub(t.mul(3.2)))
            .mul(0.09)
            .mul(exp(c.mul(-0.9)))
            .mul(step(0.02, c)),
        ),
      );
    }
    const N = normalize(vec3(s.x.negate(), 1, s.y.negate())).toVar();
    const NV = max(dot(N, V), 0);

    // the water itself
    const far = noise(p.mul(0.018).add(3.7));
    const body = mix(
      vec3(0.02, 0.17, 0.22),
      vec3(0.012, 0.085, 0.15),
      smoothstep(5, 40, c.add(far.mul(20))),
    ).toVar();
    body.assign(mix(body, vec3(0.04, 0.3, 0.32), exp(c.mul(-0.45)).mul(0.55)));
    body.mulAssign(noise(p.mul(0.06).add(11)).mul(0.2).add(0.9));
    const L = normalize(vec3(-0.5, 1, 0.7));
    body.mulAssign(max(dot(N, L), 0).mul(0.45).add(0.8));
    body.addAssign(vec3(0.01, 0.05, 0.045).mul(smoothstep(0, 0.07, h)));

    // the sky in it
    const R = reflect(V.negate(), N).toVar();
    const fres = clamp(
      pow(float(1).sub(NV), 5).mul(0.96).add(0.04).mul(1.6).add(0.05),
      0,
      1,
    );
    const refl = sky(R.y as unknown as F)
      .mul(0.85)
      .toVar();
    if (env)
      refl.assign(
        mix(
          refl,
          (
            pmremTexture(
              env as Texture,
              vec3(R.x, abs(R.y), R.z),
              float(ENV_ROUGHNESS),
            ) as unknown as V3
          ).mul(ENV_GAIN),
          0.7,
        ),
      );
    const col = mix(body, refl, fres).toVar();
    if (!low) {
      const sun = max(dot(R, L), 0).toVar();
      col.addAssign(
        vec3(1, 0.92, 0.76).mul(
          pow(sun, 90)
            .mul(0.6)
            .add(
              pow(sun, 900)
                .mul(4)
                .mul(smoothstep(0.4, 0.8, patchy)),
            ),
        ),
      );
    }

    // in the shade of the raft and the hulls
    col.mulAssign(
      float(1).sub(
        float(1)
          .sub(smoothstep(-0.5, 0.1, sd))
          .mul(0.55),
      ),
    );
    col.mulAssign(float(1).sub(exp(c.mul(-3.5)).mul(0.3)));

    // foam along every hull and the raft's edge
    const n1 = noise(p.mul(2.3).add(vec2(t.mul(0.35), t.mul(-0.25)))).toVar();
    const n2 = noise(p.mul(6.1).sub(vec2(t.mul(0.5), t.mul(0.3)))).toVar();
    const surge = sin(t.mul(1.4).add(noise(p.mul(0.35)).mul(6.28)))
      .mul(0.5)
      .add(0.5);
    const band = float(1).sub(c.div(surge.mul(0.3).add(0.14)));
    const trail = smoothstep(0.68, 0.85, n1.mul(0.6).add(n2.mul(0.5)))
      .mul(exp(c.mul(-1.6)))
      .mul(step(0.05, c));
    const foam = max(
      smoothstep(
        0.15,
        0.5,
        band.add(n1.sub(0.5).mul(0.9)).add(n2.sub(0.5).mul(0.35)),
      ),
      trail.mul(0.55),
    ).mul(smoothstep(-0.3, 0, sd));
    col.assign(mix(col, vec3(0.74, 0.86, 0.88), foam.mul(0.8)));

    // splashes: a foam blob where the tile went in, a ring racing outwards
    Loop({ start: int(0), end: int(RIPPLES), type: 'int' }, ({ i }) => {
      const r = splashes.element(i).toVar();
      const age = t.sub(r.z).toVar();
      If(age.greaterThan(0).and(age.lessThan(RIPPLE_S)), () => {
        const dist = length(p.sub(r.xy)).toVar();
        const k = age.div(RIPPLE_S).toVar();
        const ring = float(1)
          .sub(smoothstep(0, 0.2, abs(dist.sub(age.mul(2.4)))))
          .mul(float(1).sub(k));
        const blob = float(1)
          .sub(smoothstep(0, 0.75, dist))
          .mul(float(1).sub(smoothstep(0.35, 0.9, k)));
        col.assign(
          mix(
            col,
            vec3(0.9, 0.97, 0.98),
            clamp(ring.mul(0.7).add(blob.mul(0.85)), 0, 1),
          ),
        );
      });
    });
    return vec4(col, 1);
  })();
  return m;
}
