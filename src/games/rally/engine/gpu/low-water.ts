import type { DataTexture } from 'three';
import { StorageBufferAttribute } from 'three/webgpu';
import {
  Break,
  Continue,
  cos,
  distance,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  length,
  Loop,
  max,
  mix,
  sin,
  smoothstep,
  sqrt,
  storage,
  clamp,
  vec2,
  vec3,
} from 'three/tsl';
import { uniformOf, type F, type V2, type V3, type V4 } from './world';

type Value = { value: unknown };

const hash = (i: V2): F =>
  fract(sin(dot(i, vec2(127.1, 311.7))).mul(43758.5453)) as unknown as F;
const noise = Fn(([p]: [V2]) => {
  const i = floor(p).toVar() as unknown as V2;
  const f = p.sub(i).toVar();
  const u = f.mul(f).mul(f.mul(-2).add(3)).toVar();
  const at = (x: number, y: number) => hash(i.add(vec2(x, y)) as unknown as V2);
  return mix(mix(at(0, 0), at(1, 0), u.x), mix(at(0, 1), at(1, 1), u.x), u.y);
}) as unknown as (p: unknown) => F;

/**
 * Rain water in the low spots of a surveyed stage's shoulder (world/terrain-material.ts `setLowWater`, `wsLowWater`):
 * x cover, y deep, z rim, from the deepest dish at `p`.
 */
export function lowWater(map: Value, count: Value): (p: V2, wet: F) => V3 {
  // (a buffer, not the texture it is in WebGL: the land's shader has no texture to spare on a card that offers 16)
  const { data } = (map.value as DataTexture).image;
  const table = storage(
    new StorageBufferAttribute(data as Float32Array, 4),
    'vec4',
  ).toReadOnly();
  const at = (i: unknown): V4 => table.element(int(i as F)) as unknown as V4;
  const n = uniformOf(count, 'float');
  return (p, wet) =>
    Fn(() => {
      const out = vec3(0).toVar();
      If(wet.greaterThan(0.3).and(n.greaterThan(0.5)), () => {
        const best = float(0).toVar();
        // (its own copy of the count: the loop inside has an `i` too)
        Loop(32, ({ i }) => {
          const j = i.toVar();
          If(float(j).greaterThanEqual(n), () => {
            Break();
          });
          const h = at(j.mul(2)).toVar();
          If(distance(p, h.xy).greaterThan(h.z), () => {
            Continue();
          });
          const g = at(j.mul(2).add(1)).toVar();
          const k0 = int(g.x).toVar();
          const last = k0.add(int(g.y)).sub(1).toVar();
          // The nearest point of the spot's axis, then along and across it there.
          const near = float(1e9).toVar();
          const km = k0.toVar();
          Loop(64, ({ i: step }) => {
            const k = k0.add(step).toVar();
            If(k.greaterThan(last), () => {
              Break();
            });
            const a = at(k).xy.sub(p).toVar();
            const d = dot(a, a).toVar();
            If(d.lessThan(near), () => {
              near.assign(d);
              km.assign(k);
            });
          });
          const c = at(km).toVar();
          const dir = at(km.lessThan(last).select(km.add(1), last))
            .xy.sub(at(km.greaterThan(k0).select(km.sub(1), k0)).xy)
            .toVar();
          dir.divAssign(max(length(dir), 1e-4));
          const v = p.sub(c.xy).toVar();
          const along = c.z.add(dot(v, dir)).toVar();
          const seed = dot(h.xy, vec2(0.13, 0.29)).toVar();
          const across = v.x
            .mul(dir.y)
            .sub(v.y.mul(dir.x))
            .add(
              g.w
                .mul(0.45)
                .mul(noise(vec2(along.div(2.6).add(seed), 4.3)).sub(0.5)),
            );
          const width = g.w.mul(
            noise(vec2(along.div(1.9).sub(seed), 9.1))
              .mul(0.8)
              .add(0.55),
          );
          const r = length(vec2(along.div(max(g.z, 0.5)), across.div(width)))
            .mul(
              noise(p.div(0.9).add(3.1))
                .sub(0.5)
                .mul(0.36)
                .add(noise(p.div(0.25).add(7.7)).sub(0.5).mul(0.18))
                .add(1),
            )
            .toVar();
          If(r.lessThan(1), () => {
            best.assign(
              max(best, h.w.mul(0.5).mul(cos(r.mul(Math.PI)).add(1))),
            );
          });
        });
        If(best.greaterThan(0), () => {
          const w = best
            .sub(
              sqrt(float(1).sub(clamp(wet.sub(0.3).div(0.6), 0, 1)))
                .mul(0.08)
                .add(0.005),
            )
            .add(noise(p.div(0.35).add(1.7)).sub(0.5).mul(0.006))
            .add(noise(p.div(0.1).add(5.3)).sub(0.5).mul(0.003))
            .toVar();
          out.assign(
            vec3(
              smoothstep(-0.002, 0.009, w),
              smoothstep(0.008, 0.035, w),
              smoothstep(-0.016, 0, w),
            ),
          );
        });
      });
      return out;
    })() as unknown as V3;
}
