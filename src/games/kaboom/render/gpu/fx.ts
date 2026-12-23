import type { Material } from 'three';
import type { NodeMaterial } from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  cross,
  Discard,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  If,
  length,
  max,
  min,
  mix,
  mod,
  modelViewMatrix,
  modelWorldMatrix,
  normalGeometry,
  normalize,
  positionGeometry,
  pow,
  select,
  sin,
  smoothstep,
  sqrt,
  step,
  uv,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { placed, placeInstances } from '../../../../shared/gpu/instancing';
import { raw } from '../../../../shared/gpu/picture';
import {
  looseShell,
  shell,
  uniformsOf,
  type Uniforms,
} from '../../../../shared/gpu/shell';
import type { F, V2, V3, V4 } from '../../../../shared/gpu/types';
import { KIND_ID as Kind } from '../fx/particles';
import { PUFF_FRAMES } from '../fx/puff-atlas';
import { WORDS } from '../fx/word-burst';

/**
 * The effects and floor marks that are shaders of their own (blasts, words, fuse sparks, team rings, warning squares) for
 * `WebGPURenderer`. The GLSL beside each source has the why of its look.
 */

type U = ReturnType<typeof uniformsOf>;
type Of = { uniforms: Uniforms };
const attr4 = (name: string) => attribute(name, 'vec4') as unknown as V4;
const attr1 = (name: string) => attribute(name, 'float') as unknown as F;
const HIDDEN = () => vec4(2, 2, 2, 1);
const hash1 = (n: F): F => fract(sin(n).mul(43758.5453)) as unknown as F;
/** `mat2(cos r, -sin r, sin r, cos r) * p` */
const turn = (p: V2, r: F): V2 => {
  const c = cos(r).toVar();
  const s = sin(r).toVar();
  return vec2(
    c.mul(p.x).add(s.mul(p.y)),
    c.mul(p.y).sub(s.mul(p.x)),
  ) as unknown as V2;
};
const toScreen = (view: unknown): V4 =>
  cameraProjectionMatrix.mul(view as V4) as unknown as V4;
const toView = (at: unknown): V4 =>
  vec4(cameraViewMatrix.mul(vec4(at as V3, 1))).toVar() as unknown as V4;
const quadUv = positionGeometry.xy.add(0.5);
const rise = (a: number, b: number, x: unknown): F =>
  smoothstep(a, b, x as F) as unknown as F;
const fall = (a: number, b: number, x: unknown): F =>
  float(1).sub(smoothstep(a, b, x as F)) as unknown as F;

// --- the puff flipbook (../fx/puff-atlas.ts) ------------------------------------------------

/** Density and fake light at life fraction `k`: two frames blended. */
function puffAt(u: U, at: V2, k: F): V2 {
  const last = PUFF_FRAMES * PUFF_FRAMES - 1;
  const n = float(PUFF_FRAMES);
  const f = clamp(k, 0, 1).mul(last).toVar();
  const cell = (i: F) => vec2(mod(i, n), floor(i.div(n)));
  const f0 = floor(f).toVar() as unknown as F;
  const f1 = min(f0.add(1), last).toVar() as unknown as F;
  const map = u.map('uPuff');
  return mix(
    map.sample(cell(f0).add(at).div(n)).rg,
    map.sample(cell(f1).add(at).div(n)).rg,
    fract(f),
  ).toVar() as unknown as V2;
}

function fireRamp(t: F): V3 {
  const c = mix(
    vec3(0.22, 0.04, 0.02),
    vec3(0.92, 0.19, 0.03),
    smoothstep(0, 0.3, t),
  ).toVar();
  c.assign(mix(c, vec3(1, 0.5, 0.06), smoothstep(0.25, 0.55, t)));
  c.assign(mix(c, vec3(1, 0.8, 0.3), smoothstep(0.5, 0.78, t)));
  return mix(
    c,
    vec3(1, 0.97, 0.86),
    smoothstep(0.78, 0.96, t),
  ) as unknown as V3;
}

// --- flames (../fx/flames.ts) ---------------------------------------------------------------

export function flames(src: Material, d: unknown): NodeMaterial {
  const u = uniformsOf(d as Of);
  const m = raw(looseShell(src));
  const cell = attr4('aCell');
  const layer = attr1('aLayer');
  const vK = varyingProperty('float', 'fK');
  const vSeed = varyingProperty('float', 'fSeed');
  const vUv = varying(quadUv, 'fUv') as unknown as V2;
  m.vertexNode = Fn(() => {
    const out = HIDDEN().toVar();
    const time = u.f('uTime');
    const k = time.sub(cell.y).div(u.f('uLife')).toVar();
    If(k.greaterThanEqual(0).and(k.lessThanEqual(1)), () => {
      const at = cell.xz.add(layer.mul(7.13)).add(cell.y);
      const seed = hash1(
        dot(at, vec2(12.9898, 78.233)) as unknown as F,
      ).toVar();
      const type = cell.w;
      const l = layer.sub(1).toVar();
      const c = vec3(cell.x, 0, cell.z).toVar();
      const size = float(0.62).toVar();
      If(type.lessThan(0.5), () => {
        const a = layer.mul(2.094).add(seed);
        c.xz.addAssign(vec2(cos(a), sin(a)).mul(0.16));
        size.assign(0.8);
      })
        .ElseIf(type.lessThan(2.5), () => {
          const axis = select(
            type.lessThan(1.5),
            vec2(1, 0),
            vec2(0, 1),
          ).toVar();
          c.xz.addAssign(
            axis
              .mul(l)
              .mul(0.3)
              .add(axis.yx.mul(seed.sub(0.5)).mul(0.14)),
          );
        })
        .Else(() => {
          const back = select(
            type.lessThan(3.5),
            vec2(-1, 0),
            select(
              type.lessThan(4.5),
              vec2(1, 0),
              select(type.lessThan(5.5), vec2(0, -1), vec2(0, 1)),
            ),
          );
          c.xz.addAssign(back.mul(l.mul(0.12).add(0.12)));
          size.assign(0.5);
        });
      size.mulAssign(
        mix(0.35, 1, smoothstep(0, 0.16, k))
          .mul(
            sin(time.mul(31).add(seed.mul(40)))
              .mul(0.08)
              .add(1),
          )
          .mul(seed.mul(0.25).add(0.9)),
      );
      c.y.assign(size.mul(0.55).add(l.add(1).mul(0.08)).add(k.mul(0.3)));
      const mv = toView(c);
      const r = seed.mul(6.2832).add(time.mul(seed.sub(0.5)).mul(3));
      mv.xy.addAssign(
        turn(positionGeometry.xy as unknown as V2, r as unknown as F)
          .mul(size)
          .mul(2),
      );
      vK.assign(k);
      vSeed.assign(seed);
      out.assign(toScreen(mv));
    });
    return out;
  })() as unknown as V4;
  m.fragmentNode = Fn(() => {
    const k = vK;
    const d1 = puffAt(
      u,
      vUv,
      k.mul(k).mul(0.7).add(vSeed.mul(0.12)) as unknown as F,
    ).x;
    const heat = clamp(d1.mul(float(1).sub(k.mul(0.7))), 0, 1);
    const a = d1.mul(fall(0.75, 1, k)).toVar();
    return vec4(
      fireRamp(heat as unknown as F)
        .mul(0.95)
        .mul(a),
      a.mul(0.8),
    );
  })();
  return m;
}

// --- particles (../fx/particles.ts) ---------------------------------------------------------

function sizeCurve(kind: number, k: F): F {
  switch (kind) {
    case Kind.fire:
      return mix(0.45, 1, smoothstep(0, 0.22, k)).mul(
        float(1).sub(k.mul(0.35)),
      ) as unknown as F;
    case Kind.dust:
      return smoothstep(0, 0.7, k).mul(0.75).add(0.55) as unknown as F;
    case Kind.smoke:
      return float(1)
        .sub(exp(k.mul(-2.2)))
        .mul(1.3)
        .add(0.5)
        .mul(float(1).sub(smoothstep(0.55, 1, k).mul(0.3))) as unknown as F;
    case Kind.flash:
      return k.mul(0.5).add(0.7) as unknown as F;
    case Kind.ring:
      return float(1)
        .sub(exp(k.mul(-7)))
        .div(1 - Math.exp(-7)) as unknown as F;
    case Kind.scorch:
      return float(1) as unknown as F;
    default:
      return fall(0.7, 1, k);
  }
}

const around = (v: V3, axis: V3, a: F): V3 => {
  const c = cos(a).toVar();
  return v
    .mul(c)
    .add(cross(axis, v).mul(sin(a)))
    .add(axis.mul(dot(axis, v)).mul(float(1).sub(c))) as unknown as V3;
};

export function particles(src: Material, data: unknown): NodeMaterial {
  const { kind } = data as { kind: number };
  const u = uniformsOf(data as Of);
  const m = raw(looseShell(src));
  const spawn = attr4('aSpawn');
  const vel = attr4('aVel');
  const misc = attr4('aMisc');
  const vK = varyingProperty('float', 'pK');
  const vSeed = varyingProperty('float', 'pSeed');
  const vColor = varyingProperty('vec3', 'pTint');
  const vUp = varyingProperty('float', 'pUp');
  const vUv = varyingProperty('vec2', 'pUv') as unknown as V2;
  const corner = positionGeometry.xy as unknown as V2;

  m.vertexNode = Fn(() => {
    const out = HIDDEN().toVar();
    const age = u.f('uTime').sub(spawn.w).toVar();
    const life = vel.w;
    If(age.greaterThanEqual(0).and(age.lessThanEqual(life)), () => {
      const k = age.div(life).toVar() as unknown as F;
      const seed = misc.z;
      vK.assign(k);
      vSeed.assign(seed);
      vUv.assign(quadUv as never);
      const drags =
        kind === Kind.fire || kind === Kind.dust || kind === Kind.smoke;
      const p = spawn.xyz
        .add(
          vel.xyz.mul(
            drags
              ? float(1)
                  .sub(exp(age.mul(-2.6)))
                  .div(2.6)
              : age,
          ),
        )
        .toVar();
      p.y.subAssign(misc.w.mul(age).mul(age).mul(0.5));
      const size = abs(misc.x).mul(sizeCurve(kind, k)).toVar();

      if (kind === Kind.splinter) {
        const floorY = size.mul(0.3).add(0.02).toVar();
        const g = max(misc.w, 1e-3).toVar();
        const land = vel.y
          .add(
            sqrt(
              max(vel.y.mul(vel.y).add(g.mul(2).mul(spawn.y.sub(floorY))), 0),
            ),
          )
          .div(g)
          .toVar();
        const t = age.toVar();
        If(age.greaterThan(land), () => {
          t.assign(
            land.add(
              float(1)
                .sub(exp(age.sub(land).mul(-8)))
                .mul(0.12),
            ),
          );
          p.assign(spawn.xyz.add(vel.xyz.mul(t)));
        });
        const axis = normalize(
          vec3(
            sin(seed.mul(12.9)),
            cos(seed.mul(7.3)).add(0.2),
            sin(seed.mul(5.1)),
          ),
        ).toVar() as unknown as V3;
        const a = misc.y.mul(t).add(seed.mul(6)).toVar() as unknown as F;
        const local = around(
          positionGeometry.mul(size) as unknown as V3,
          axis,
          a,
        );
        const n = around(normalGeometry as unknown as V3, axis, a);
        const pick = fract(seed.mul(3.7)).toVar();
        const wood = select(
          pick.lessThan(0.34),
          u.v3('uWood0'),
          select(pick.lessThan(0.67), u.v3('uWood1'), u.v3('uWood2')),
        );
        const stone = vec3(0.55, 0.53, 0.5).mul(pick.mul(0.3).add(0.85));
        vColor.assign(
          select(misc.x.lessThan(0), stone, wood).mul(
            max(dot(n, normalize(vec3(-0.4, 0.85, 0.35))), 0)
              .mul(0.6)
              .add(0.55),
          ),
        );
        p.y.assign(max(p.y, floorY));
        out.assign(toScreen(toView(p.add(local))));
      } else if (kind === Kind.ring || kind === Kind.scorch) {
        const cv = misc.y;
        vColor.assign(
          select(
            cv.greaterThan(0),
            vec3(
              floor(cv.div(65536)),
              mod(floor(cv.div(256)), 256),
              mod(cv, 256),
            ).div(255),
            vec3(1, 0.82, 0.55),
          ),
        );
        const c = turn(corner, seed.mul(6.2832) as unknown as F)
          .mul(size)
          .mul(2)
          .toVar();
        out.assign(toScreen(toView(vec3(p.x.add(c.x), p.y, p.z.add(c.y)))));
      } else if (kind === Kind.spark) {
        const v = vel.xyz.sub(vec3(0, misc.w.mul(age), 0));
        p.y.assign(max(p.y, 0.03));
        const mv = toView(p);
        const dir = cameraViewMatrix.mul(vec4(v, 0)).xy.toVar();
        const speed = length(dir).toVar();
        dir.assign(select(speed.greaterThan(1e-4), dir.div(speed), vec2(1, 0)));
        const side = vec2(dir.y.negate(), dir.x);
        const len = size.mul(speed.mul(0.9).add(1)).toVar();
        mv.xy.addAssign(
          dir
            .mul(corner.x.mul(len).sub(len.mul(0.35)))
            .add(side.mul(corner.y).mul(size).mul(0.9)),
        );
        out.assign(toScreen(mv));
      } else {
        p.y.assign(max(p.y, size.mul(0.3)));
        const mv = toView(p);
        const c = turn(
          corner,
          seed.mul(6.2832).add(misc.y.mul(age)) as unknown as F,
        ).toVar();
        vUp.assign(c.y);
        vUv.x.assign(
          select(
            fract(seed.mul(7.13)).greaterThan(0.5),
            float(0.5).sub(corner.x),
            corner.x.add(0.5),
          ),
        );
        mv.xy.addAssign(c.mul(size).mul(2));
        out.assign(toScreen(mv));
      }
    });
    return out;
  })() as unknown as V4;

  m.fragmentNode = Fn(() => {
    const k = vK;
    const from = () => length(vUv.sub(0.5)).mul(2).toVar();
    switch (kind) {
      case Kind.splinter:
        return vec4(vColor, 1);
      case Kind.fire: {
        const d = puffAt(
          u,
          vUv,
          k.mul(k).mul(0.8).add(vSeed.mul(0.12)) as unknown as F,
        ).x;
        const heat = clamp(d.mul(float(1.1).sub(k)).add(0.05), 0, 1);
        const a = d.mul(fall(0.7, 1, k)).toVar();
        return vec4(
          fireRamp(heat as unknown as F)
            .mul(float(1.1).sub(k.mul(0.3)))
            .mul(a),
          a.mul(0.75),
        );
      }
      case Kind.dust: {
        const pf = puffAt(u, vUv, k.mul(0.4).add(0.08) as unknown as F);
        const a = pf.x
          .mul(0.75)
          .mul(rise(0, 0.08, k))
          .mul(fall(0.5, 1, k))
          .toVar();
        return vec4(mix(u.v3('uDustDark'), u.v3('uDustLight'), pf.y).mul(a), a);
      }
      case Kind.smoke: {
        const pf = puffAt(u, vUv, k.mul(0.28).add(0.03) as unknown as F);
        const lit = clamp(
          pf.y.mul(0.55).add(rise(-0.45, 0.4, vUp).mul(0.6)),
          0,
          1,
        ).toVar();
        const c = mix(vec3(0.13, 0.11, 0.14), vec3(0.6, 0.56, 0.6), lit);
        const a = pf.x
          .mul(fall(0.55, 1, from()))
          .mul(0.8)
          .mul(rise(0, 0.05, k))
          .mul(fall(0.5, 1, k))
          .toVar();
        const glow = fall(0.04, 0.32, k)
          .mul(float(1).sub(lit.mul(0.7)))
          .mul(rise(0.25, 0.8, pf.x))
          .toVar();
        const ember = fireRamp(
          glow.mul(0.4).add(0.35).toVar() as unknown as F,
        ).mul(1.4);
        return vec4(
          c.mul(a).mul(float(1).sub(glow)).add(ember.mul(glow).mul(a)),
          a.mul(float(1).sub(glow.mul(0.35))),
        );
      }
      case Kind.spark: {
        const across = float(1).sub(abs(vUv.y.sub(0.5)).mul(2));
        const along = rise(0, 0.6, vUv.x).mul(fall(0.85, 1, vUv.x));
        const c = mix(vec3(1, 0.95, 0.7), vec3(1, 0.5, 0.12), k);
        return vec4(
          c
            .mul(across.mul(across).mul(along))
            .mul(2.2)
            .mul(float(1).sub(k.mul(0.5))),
          0,
        );
      }
      case Kind.flash: {
        const r = from();
        const rest = float(1).sub(k);
        return vec4(
          vec3(1, 0.86, 0.6)
            .mul(exp(r.mul(r).mul(-3.5)).mul(rest).mul(rest))
            .mul(1.5),
          0,
        );
      }
      case Kind.ring: {
        const r = from();
        const band = rise(0.62, 0.9, r)
          .mul(fall(0.9, 1, r))
          .mul(pow(float(1).sub(k), 1.6))
          .toVar();
        return vec4(vColor.mul(band).mul(1.1), band.mul(0.25));
      }
      default: {
        const p = vUv.sub(0.5).toVar();
        const r = from();
        const fine = u.map('uPuff').sample(vUv.mul(0.25).add(0.5)).b.toVar();
        const ragged = r.add(fine.sub(0.5).mul(0.5));
        const a = fall(0.3, 0.95, ragged).mul(0.78).toVar();
        const ang = atan(p.y, p.x);
        const crack = pow(
          abs(sin(ang.mul(3.5).add(vSeed.mul(6.283)).add(fine.mul(2.5)))),
          26,
        );
        a.assign(
          max(
            a,
            crack
              .mul(fall(0.45, 1, r))
              .mul(rise(0.15, 0.4, r))
              .mul(0.7),
          ),
        );
        a.mulAssign(rise(0, 0.05, k).mul(fall(0.55, 1, k)));
        const ember = fall(0.02, 0.12, k)
          .mul(rise(0.2, 0.7, a))
          .mul(fine);
        return vec4(
          u
            .v3('uScorch')
            .mul(a)
            .add(vec3(1, 0.35, 0.06).mul(ember).mul(0.9)),
          a,
        );
      }
    }
  })();
  return m;
}

// --- the words over a blast (../fx/word-burst.ts) -------------------------------------------

export function words(src: Material, data: unknown): NodeMaterial {
  const u = uniformsOf(data as Of);
  const m = raw(looseShell(src));
  const spawn = attr4('aSpawn');
  const misc = attr4('aMisc');
  const vUv = varying(
    vec2(uv().x.add(misc.x).div(WORDS.length), uv().y),
    'wUv',
  );
  m.vertexNode = Fn(() => {
    const out = HIDDEN().toVar();
    const age = u.f('uTime').sub(spawn.w).toVar();
    const life = misc.y;
    If(age.greaterThanEqual(0).and(age.lessThanEqual(life)), () => {
      const k = age.div(life).toVar();
      const t = clamp(age.div(0.2), 0, 1).toVar();
      const c1 = 1.70158;
      const b = t.sub(1).toVar();
      const pop = b
        .mul(b)
        .mul(b)
        .mul(c1 + 1)
        .add(b.mul(b).mul(c1))
        .add(1);
      const s = pop.mul(fall(0.75, 1, k)).mul(misc.z);
      const rot = fract(misc.w.mul(7))
        .sub(0.5)
        .mul(0.4)
        .add(sin(age.mul(22)).mul(0.035).mul(float(1).sub(k)));
      const centre = spawn.xyz.add(vec3(0, age.mul(0.9).add(t.mul(0.2)), 0));
      const mv = vec4(modelViewMatrix.mul(vec4(centre, 1))).toVar();
      mv.xy.addAssign(
        turn(
          positionGeometry.xy.mul(s) as unknown as V2,
          rot.negate() as unknown as F,
        ),
      );
      out.assign(toScreen(mv));
    });
    return out;
  })() as unknown as V4;
  m.fragmentNode = Fn(() => {
    const c = u.map('uMap').sample(vUv).toVar();
    Discard(c.a.lessThan(0.5));
    return vec4(c.rgb, 1);
  })();
  return m;
}

// --- the fuse's spark and its glow (../tnt.ts) ----------------------------------------------

export function fuseGlow(src: Material): NodeMaterial {
  const m = raw(looseShell(src));
  const vUv = varying(uv(), 'gUv');
  m.vertexNode = Fn(() => {
    const c = vec4(modelViewMatrix.mul(vec4(placed.element(3).xyz, 1))).toVar();
    c.xy.addAssign(positionGeometry.xy.mul(length(placed.element(0).xyz)));
    return toScreen(c);
  })() as unknown as V4;
  m.fragmentNode = Fn(() => {
    const r = length(vUv.sub(0.5)).mul(2).toVar();
    return vec4(
      vec3(1, 0.62, 0.2)
        .mul(exp(r.mul(r).mul(-5)))
        .mul(1.4),
      1,
    );
  })();
  return m;
}

export function fuseSpark(src: Material, data: unknown): NodeMaterial {
  const u = uniformsOf(data as Of);
  const m = raw(looseShell(src));
  const kind = attr1('aKind');
  const vUv = varying(uv(), 'sUv');
  const vKind = varying(kind, 'sKind');
  const vFade = varyingProperty('float', 'sFade');
  const vSeed = varyingProperty('float', 'sSeed');
  m.vertexNode = Fn(() => {
    const w = placed.element(3).xyz.toVar();
    const size = length(placed.element(0).xyz).toVar();
    const seed = w.x.mul(3.1).add(w.z.mul(7.7)).toVar();
    const off = vec3(0).toVar();
    const s = size.toVar();
    vFade.assign(1);
    vSeed.assign(seed);
    If(kind.greaterThan(0.5), () => {
      const t = u
        .f('uTime')
        .mul(1.8)
        .add(hash1(kind.mul(1.37).add(seed) as unknown as F))
        .toVar();
      const ph = fract(t).toVar();
      const a = hash1(
        kind.mul(4.1).add(seed).add(floor(t)) as unknown as F,
      ).mul(6.2832);
      off.assign(
        vec3(cos(a), 0, sin(a))
          .mul(ph)
          .mul(0.17)
          .add(vec3(0, ph.mul(0.14).sub(ph.mul(ph).mul(0.3)), 0))
          .mul(size.div(0.16)),
      );
      s.assign(size.mul(0.17).mul(float(1).sub(ph.mul(0.6))));
      vFade.assign(float(1).sub(ph));
    });
    const c = vec4(modelViewMatrix.mul(vec4(w.add(off), 1))).toVar();
    c.xy.addAssign(positionGeometry.xy.mul(s));
    return toScreen(c);
  })() as unknown as V4;
  m.fragmentNode = Fn(() => {
    const p = vUv.sub(0.5).toVar();
    const r = length(p).mul(2).toVar();
    const out = vec3(0).toVar();
    If(vKind.lessThan(0.5), () => {
      const a = atan(p.y, p.x).toVar();
      const spin = u.f('uTime').mul(7).add(vSeed).toVar();
      const rays = pow(abs(cos(a.mul(3).add(spin))), 14).add(
        pow(abs(cos(a.mul(4).sub(spin.mul(1.3)).add(0.5))), 22).mul(0.7),
      );
      const core = exp(r.mul(r).mul(-10)).toVar();
      const g = core.mul(1.8).add(rays.mul(fall(0.05, 1, r)).mul(1.1));
      out.assign(
        mix(
          vec3(1, 0.5, 0.12),
          vec3(1, 0.96, 0.82),
          clamp(core.mul(1.5), 0, 1),
        ).mul(g),
      );
    }).Else(() => {
      out.assign(
        vec3(1, 0.68, 0.28)
          .mul(exp(r.mul(r).mul(-5)).mul(vFade))
          .mul(1.6),
      );
    });
    return vec4(out, 1);
  })();
  return m;
}

// --- marks on the floor ---------------------------------------------------------------------

/** Team rings (../characters.ts `ringMaterial`). */
export function teamRing(src: Material, data: unknown): NodeMaterial {
  const u = uniformsOf(data as Of);
  const m = shell(src);
  m.toneMapped = false;
  placeInstances(m);
  const you = varying(attr1('aYou'), 'rYou');
  m.fragmentNode = Fn(() => {
    const r = length(uv().sub(0.5)).mul(2).toVar();
    const inner = mix(0.72, 0.6, you).toVar();
    const band = smoothstep(inner.sub(0.05), inner, r)
      .mul(fall(0.9, 0.97, r))
      .toVar();
    const pulse = sin(u.f('uTime').mul(5)).mul(you).mul(0.25).add(1).toVar();
    const a = band
      .mul(0.9)
      .mul(min(1, pulse))
      .add(
        float(1)
          .sub(smoothstep(inner.sub(0.1), inner, r))
          .mul(0.14),
      );
    return vec4(
      varyingProperty('vec3', 'vInstanceColor')
        .mul(mix(1, 1.25, band))
        .mul(pulse),
      a,
    );
  })();
  return m;
}

/** Warning squares where the next walls land (../arena.ts). */
export function warning(src: Material, data: unknown): NodeMaterial {
  const u = uniformsOf(data as Of);
  const m = shell(src);
  m.toneMapped = false;
  placeInstances(m);
  const near = varying(placed.element(1).y, 'wNear');
  m.fragmentNode = Fn(() => {
    const q = uv().mul(2).sub(1).toVar();
    const e = max(abs(q.x), abs(q.y)).toVar();
    const beat = sin(u.f('uTime').mul(near.mul(16).add(9)))
      .mul(0.5)
      .add(0.5)
      .toVar();
    const line = rise(0.74, 0.82, e)
      .mul(fall(0.93, 0.99, e))
      .toVar();
    const aLine = line
      .mul(beat.mul(0.45).add(0.55))
      .add(
        float(1)
          .sub(line)
          .mul(0.12)
          .mul(step(e, float(0.82))),
      )
      .toVar();
    const s = mix(0.25, 0.85, near).toVar();
    const aShade = float(1)
      .sub(smoothstep(s.mul(0.6), s, length(q)))
      .mul(0.6)
      .mul(near);
    return vec4(
      u.v3('uColor').mul(aLine).mul(beat.mul(0.4).add(1)),
      aLine.add(aShade.mul(float(1).sub(aLine))),
    );
  })();
  return m;
}

// --- the crowd (../crowd.ts) ----------------------------------------------------------------

/** How far this fan sits from the arena, 0..1 (`RECEDE_VERT`). */
const farness = (u: U): F =>
  varying(
    smoothstep(
      0.5,
      6,
      length(
        max(
          abs(modelWorldMatrix.mul(vec4(placed.element(3).xyz, 1)).xz).sub(
            u.v2('uHalf'),
          ),
          0,
        ),
      ),
    ),
    'cFar',
  ) as unknown as F;
function recede(color: V3, far: F): V3 {
  const c = mix(
    color,
    vec3(dot(color, vec3(0.3, 0.59, 0.11))),
    far.mul(0.1).add(0.12),
  ).mul(mix(0.9, 0.8, far));
  return mix(c, vec3(0.6, 0.7, 0.78), far.mul(0.14)) as unknown as V3;
}

export function fans(src: Material, data: unknown): NodeMaterial {
  const u = uniformsOf(data as Of);
  const m = shell(src);
  placeInstances(m);
  const tile = attr1('aTile');
  const pad = u.f('uPad');
  const cell = vec2(mod(tile, u.f('uCols')), floor(tile.div(u.f('uCols'))));
  // (a render target's first row is its top)
  const at = vec2(uv().x, float(1).sub(uv().y));
  const vUv = varying(
    cell.add(mix(vec2(pad), vec2(float(1).sub(pad)), at)).mul(u.f('uCell')),
    'cUv',
  );
  const far = farness(u);
  m.fragmentNode = Fn(() => {
    const t = u.map('uMap').sample(vUv).toVar();
    Discard(t.a.lessThan(0.45));
    return vec4(recede(t.rgb as unknown as V3, far), 1);
  })();
  return m;
}

export function flags(src: Material, data: unknown): NodeMaterial {
  const { w, h, mid } = data as { w: number; h: number; mid: number };
  const u = uniformsOf(data as Of);
  const m = shell(src);
  placeInstances(m);
  const shirt = varying(attribute('aColor', 'vec3'), 'cColor');
  const side = varying(attr1('aSide'), 'cSide');
  const phase = varying(attr1('aPhase'), 'cPhase');
  const far = farness(u);
  m.fragmentNode = Fn(() => {
    const time = u.f('uTime');
    const q = uv().sub(0.5).mul(vec2(w, h)).add(vec2(0, mid)).toVar();
    const along = float(0).toVar();
    /** Distance to a stroke; how far along it in `along`. */
    const stroke = (a: V2, b: V2) => {
      const pa = q.sub(a).toVar();
      const ba = b.sub(a).toVar();
      along.assign(clamp(dot(pa, ba).div(dot(ba, ba)), 0, 1));
      return length(pa.sub(ba.mul(along)));
    };
    const wave = sin(time.mul(5.5).add(phase));
    const shoulder = vec2(side.mul(0.2), 0) as unknown as V2;
    const hand = vec2(
      side.mul(0.27),
      wave.mul(0.17).add(0.2),
    ).toVar() as unknown as V2;
    const top = hand.add(vec2(0, 0.72)).toVar() as unknown as V2;
    const paw = vec3(0.26, 0.13, 0.06);
    const col = vec3(0).toVar();
    const hit = float(0).toVar();
    If(stroke(shoulder, hand).lessThan(0.075), () => {
      col.assign(select(along.greaterThan(0.7), paw, shirt));
      hit.assign(1);
    });
    If(length(q.sub(hand)).lessThan(0.095), () => {
      col.assign(paw);
      hit.assign(1);
    });
    If(stroke(hand, top).lessThan(0.022), () => {
      col.assign(vec3(0.15, 0.07, 0.03));
      hit.assign(1);
    });
    const fx = q.x.sub(top.x).mul(side).toVar();
    const fy = q.y
      .sub(top.y)
      .add(
        sin(fx.mul(11).sub(time.mul(9)).add(phase))
          .mul(0.035)
          .mul(fx)
          .div(0.5),
      )
      .toVar();
    If(
      fx
        .greaterThan(0)
        .and(fx.lessThan(0.5))
        .and(fy.lessThan(0))
        .and(fy.greaterThan(-0.34)),
      () => {
        col.assign(
          select(fy.lessThan(-0.13).and(fy.greaterThan(-0.21)), vec3(1), shirt),
        );
        hit.assign(1);
      },
    );
    Discard(hit.lessThan(0.5));
    return vec4(recede(col as unknown as V3, far), 1);
  })();
  return m;
}

/** The card display, laid out on the screen. */
export function cards(src: Material, data: unknown): NodeMaterial {
  const { fill, riseS } = data as { fill: number; riseS: number };
  const u = uniformsOf(data as Of);
  const m = looseShell(src);
  m.toneMapped = false;
  const cell = attribute('aCell', 'vec2') as unknown as V2;
  const lit = attribute('aLit', 'vec2') as unknown as V2;
  const vColor = varying(attribute('aColor', 'vec3'), 'dColor');
  const vLit = varying(lit.x, 'dLit');
  const vP = varyingProperty('float', 'dUp');
  m.vertexNode = Fn(() => {
    const p = select(
      u.f('uRise').greaterThan(0.5),
      clamp(u.f('uT').sub(lit.y).div(riseS), 0, 1),
      1,
    ).toVar();
    vP.assign(p);
    const k = p.sub(1).toVar();
    const pop = k.mul(k).mul(k).mul(2.5).add(k.mul(k).mul(1.5)).add(1);
    const board = u.v4('uBoard');
    const size = abs(board.zw).div(u.v2('uGrid'));
    const centre = board.xy.add(cell.add(0.5).mul(board.zw).div(u.v2('uGrid')));
    return vec4(
      centre.add(positionGeometry.xy.mul(size).mul(fill).mul(max(pop, 0))),
      0,
      1,
    );
  })() as unknown as V4;
  m.fragmentNode = Fn(() => {
    Discard(vP.lessThanEqual(0.001));
    const q = uv();
    const e = min(min(q.x, float(1).sub(q.x)), min(q.y, float(1).sub(q.y)));
    return vec4(
      select(
        e.lessThan(0.12),
        u.v3('uInk'),
        select(vLit.greaterThan(0.5), vColor, u.v3('uCream')),
      ),
      1,
    );
  })();
  return m;
}
