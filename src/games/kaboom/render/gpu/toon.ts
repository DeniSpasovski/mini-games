import type { NodeMaterial } from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  diffuseColor,
  dot,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  int,
  ivec2,
  length,
  Loop,
  mat3,
  max,
  min,
  mix,
  normalView,
  positionGeometry,
  positionViewDirection,
  pow,
  smoothstep,
  varying,
  vec3,
} from 'three/tsl';
import { after } from '../../../../shared/gpu/hooks';
import { uniformsOf, type Uniforms } from '../../../../shared/gpu/shell';
import type { F, V3, V4 } from '../../../../shared/gpu/types';

/** The critters' paint (../toon.ts, where the mark texture's layout is) for `WebGPURenderer`. */

const hash = Fn(([at]: [V3]) => {
  const p = fract(at.mul(0.3183099).add(0.1)).mul(17).toVar();
  return fract(p.x.mul(p.y).mul(p.z).mul(p.x.add(p.y).add(p.z)));
}) as unknown as (p: unknown) => F;

const noise = Fn(([p]: [V3]) => {
  const i = floor(p).toVar();
  const f0 = fract(p).toVar();
  const f = f0
    .mul(f0)
    .mul(float(3).sub(f0.mul(2)))
    .toVar();
  const at = (x: number, y: number, z: number) => hash(i.add(vec3(x, y, z)));
  const row = (y: number, z: number) => mix(at(0, y, z), at(1, y, z), f.x);
  return mix(
    mix(row(0, 0), row(1, 0), f.y),
    mix(row(0, 1), row(1, 1), f.y),
    f.z,
  );
}) as unknown as (p: unknown) => F;

export function toon(node: NodeMaterial, data: unknown): void {
  const u = uniformsOf(data as { uniforms: Uniforms });
  const vBind = varying(positionGeometry, 'tBind');
  const vToon = varying(attribute('aToon', 'float'), 'tBody');
  const marks = u.map('uToonMarks');

  /** The body's colour at `p` (bind pose); `w` = the pixel's size there. */
  const paint = (p: V3, w: F): V3 => {
    const col = u.v3('uToonBase').toVar();
    Loop({ start: int(0), end: int(u.f('uToonN')), type: 'int' }, ({ i }) => {
      const row = int(i).toVar();
      const tm = (k: number) =>
        marks.load(ivec2(int(k), row)).toVar() as unknown as V4;
      const t0 = tm(0);
      const t1 = tm(1);
      const t2 = tm(2);
      const t3 = tm(3);
      const d = float(0).toVar();
      const along = float(0).toVar();
      const axis = float(0).toVar();
      If(t0.w.greaterThan(0.5), () => {
        const ba = t2.xyz.sub(t0.xyz).toVar();
        const pa = p.sub(t0.xyz).toVar();
        const t = clamp(dot(pa, ba).div(dot(ba, ba)), 0, 1).toVar();
        along.assign(p.x.add(p.z));
        axis.assign(dot(pa, ba).div(length(ba)));
        d.assign(length(pa.sub(ba.mul(t))).sub(mix(t1.x, t1.y, t)));
      }).Else(() => {
        const m = mat3(t3.xyz, tm(4).xyz, tm(5).xyz).toVar();
        const q = m.mul(p.sub(t0.xyz)).toVar() as unknown as V3;
        along.assign(q.x);
        axis.assign(q.x);
        const least = (r: V3) => min(r.x, min(r.y, r.z));
        const r = t1.xyz as unknown as V3;
        d.assign(length(q.div(r)).sub(1).mul(least(r)));
        const r2 = tm(10).xyz.toVar() as unknown as V3;
        If(r2.x.greaterThan(0), () => {
          const q2 = m.mul(p.sub(tm(9).xyz)) as unknown as V3;
          d.assign(
            max(
              d,
              float(1)
                .sub(length(q2.div(r2)))
                .mul(least(r2)),
            ),
          );
        });
        const cut = tm(7);
        d.assign(
          max(
            d,
            dot(q, cut.xyz)
              .sub(cut.w)
              .sub(t1.w.mul(u.f('uBlink'))),
          ),
        );
      });
      If(t2.w.greaterThan(0), () => {
        d.addAssign(
          t2.w.mul(
            abs(fract(along.mul(t3.w)).sub(0.5))
              .mul(2)
              .sub(0.5),
          ),
        );
      });
      const x = tm(8);
      If(x.x.greaterThan(0), () => {
        const k = fract(axis.mul(x.x).add(x.z));
        const half = x.y.mul(0.5);
        d.assign(max(d, abs(k.sub(half)).sub(half).div(x.x)));
      });
      col.assign(
        mix(col, tm(6).rgb, float(1).sub(smoothstep(w.negate(), w, d))),
      );
    });
    return col as unknown as V3;
  };

  /** Soft mottling and fur strokes on it. */
  const texture = (col: V3, p: V3): V3 => {
    const k = u.f('uToonTex');
    const out = col.toVar();
    If(k.greaterThan(0), () => {
      const mott = noise(p.mul(9))
        .mul(0.65)
        .add(noise(p.mul(21)).mul(0.35))
        .sub(0.5)
        .toVar();
      const sp = p.mul(vec3(62, 11, 62)).toVar();
      const streak = noise(sp).sub(0.5);
      const tip = noise(sp.mul(vec3(0.5, 2.5, 0.5))).sub(0.5);
      const v = mott
        .mul(0.3)
        .add(streak.mul(0.34))
        .add(tip.mul(0.1))
        .mul(k)
        .add(1);
      out.assign(
        mix(
          col,
          col.mul(vec3(1.04, 1, 0.94)),
          k.mul(clamp(mott.add(0.5), 0, 1)).mul(0.6),
        ).mul(v),
      );
    });
    return out as unknown as V3;
  };

  after(node, 'setupDiffuseColor', () => {
    const w = max(length(fwidth(vBind)), 1e-4).toVar();
    If(vToon.greaterThan(0.5), () => {
      const p = vBind.toVar() as unknown as V3;
      diffuseColor.rgb.mulAssign(
        texture(paint(p, w as unknown as F).toVar() as unknown as V3, p),
      );
    });
  });
  (node as unknown as { emissiveNode: unknown }).emissiveNode = vec3(
    1,
    0.94,
    0.84,
  ).mul(
    pow(float(1).sub(abs(dot(normalView, positionViewDirection))), 4).mul(0.18),
  );
}
