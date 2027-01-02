import {
  CustomBlending,
  type Material,
  NormalBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  type PointsMaterial,
  ReverseSubtractEquation,
  type ShaderMaterial,
  SrcAlphaFactor,
  type Texture,
  ZeroFactor,
} from 'three';
import { NodeMaterial } from 'three/webgpu';
import {
  abs,
  asin,
  atan,
  attribute,
  cameraProjectionMatrix,
  cameraViewMatrix,
  ceil,
  clamp,
  cos,
  cross,
  degrees,
  Discard,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  length,
  log,
  log2,
  max,
  min,
  mix,
  mod,
  modelViewMatrix,
  normalize,
  normalLocal,
  positionGeometry,
  pow,
  screenDPR,
  sin,
  smoothstep,
  sqrt,
  step,
  transformNormalToView,
  uniformArray,
  uv,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  viewportSize,
} from 'three/tsl';
import { NIGHT_SKY_LOOK } from '../night-sky/real-sky';
import { CROWN_DRY } from '../../weather';
import { LUX, NIGHT_TABLE_H } from '../night-sky/night-light';
import { raw } from './output';
import { liveTexture } from '../../../../shared/gpu/shell';
import {
  canopyCoverByVertex,
  uniformOf,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

/**
 * The effects that are shaders of their own in WebGL (lamp glows, beam, rain, night skies, sun glare), for
 * `WebGPURenderer`: each reads the uniforms of the material it stands for, whose file has the why of its look.
 */

type Map2 = {
  sample(uv: unknown): { r: F; level(l: unknown): V4 };
};

/** A bare material with the source's way of drawing. */
function shell(src: Material): NodeMaterial {
  const m = new NodeMaterial();
  m.side = src.side;
  m.blending = src.blending;
  m.transparent = src.transparent;
  m.depthTest = src.depthTest;
  m.depthWrite = src.depthWrite;
  m.fog = false;
  return m;
}
const uniforms = (src: ShaderMaterial) => {
  const at = (k: string) => src.uniforms[k] as { value: unknown };
  return {
    f: (k: string): F => uniformOf(at(k), 'float'),
    v2: (k: string): V2 => uniformOf(at(k), 'vec2'),
    v3: (k: string): V3 => uniformOf(at(k), 'vec3'),
    v4: (k: string): V4 => uniformOf(at(k), 'vec4'),
    m3: (k: string) =>
      uniformOf(at(k), 'mat3' as never) as unknown as {
        mul(v: unknown): V3;
      },
    map: (k: string): Map2 =>
      liveTexture(
        at(k).value as Texture,
        () => at(k).value as Texture | null,
      ) as unknown as Map2,
  };
};
const LUMA = vec3(0.2126, 0.7152, 0.0722);
const local = (x: number, y: number, z: number, w: number) =>
  vec4(modelViewMatrix.mul(vec4(x, y, z, w)));

// --- lamps (cars/shared/lamp-halo.ts) -------------------------------------------------------

/** A quad that faces the camera, `lift` of its size nearer to it: `each` gets the way to the camera and the quad's size. */
function facing(lift: number, each: (toCam: V3) => void): V4 {
  return Fn(() => {
    const centre = local(0, 0, 0, 1).toVar();
    const toCam = normalize(centre.xyz.negate()).toVar();
    each(toCam as unknown as V3);
    const size = length(local(1, 0, 0, 0).xyz).toVar();
    centre.xyz.addAssign(toCam.mul(size).mul(lift));
    centre.xy.addAssign(positionGeometry.xy.mul(size));
    return cameraProjectionMatrix.mul(centre);
  })() as unknown as V4;
}
const axis = (z: number) => normalize(local(0, 0, z, 0).xyz);
const fromCentre = () => length(uv().sub(0.5)).mul(2).toVar();

export function lampGlare(src: ShaderMaterial): NodeMaterial {
  const u = uniforms(src);
  const m = shell(src);
  const v = varyingProperty('float', 'glFacing');
  m.vertexNode = facing(0.5, (toCam) => v.assign(max(dot(axis(1), toCam), 0)));
  m.fragmentNode = Fn(() => {
    const r = fromCentre();
    const a = exp(r.mul(r).mul(-40))
      .mul(0.8)
      .add(exp(r.mul(r).mul(-7)).mul(0.2))
      .mul(float(1).sub(smoothstep(0.7, 1, r)));
    const k = smoothstep(0.15, 1, v);
    return vec4(u.v3('uColour').mul(u.f('uLevel').mul(a).mul(k).mul(k)), 1);
  })();
  return m;
}

export function lampCorona(src: ShaderMaterial): NodeMaterial {
  const u = uniforms(src);
  const m = shell(src);
  const v = varyingProperty('float', 'glSide');
  const side = u.v3('uSide');
  m.vertexNode = facing(0.25, (toCam) => {
    const d = dot(axis(-1), toCam).toVar();
    v.assign(
      smoothstep(-0.3, 0.2, d).mul(
        float(1).sub(smoothstep(0.35, 0.8, d).mul(0.75)),
      ),
    );
    If(side.x.notEqual(0), () => {
      const outward = dot(
        normalize(vec4(modelViewMatrix.mul(vec4(side, 0))).xyz),
        toCam,
      );
      v.mulAssign(
        max(smoothstep(0.35, 0.6, d), smoothstep(-0.1, 0.2, outward)),
      );
    });
  });
  const gain = Number(src.defines!.CORONA_GAIN);
  m.fragmentNode = Fn(() => {
    const r = fromCentre();
    const a = exp(r.mul(r).mul(-7))
      .add(exp(r.mul(r).mul(-3)))
      .mul(0.5)
      .mul(float(1).sub(smoothstep(0.55, 1, r)));
    return vec4(u.v3('uColour').mul(u.f('uLevel').mul(gain).mul(a).mul(v)), 1);
  })();
  return m;
}

export function lampHalo(src: ShaderMaterial): NodeMaterial {
  const u = uniforms(src);
  const m = shell(src);
  const v = varyingProperty('float', 'glTurned');
  m.vertexNode = Fn(() => {
    const eye = vec4(modelViewMatrix.mul(vec4(positionGeometry, 1))).toVar();
    v.assign(
      smoothstep(0.5, 0.85, abs(dot(axis(1), normalize(eye.xyz.negate())))),
    );
    return cameraProjectionMatrix.mul(eye);
  })() as unknown as V4;
  const a = pow(max(u.map('uMask').sample(uv()).r, 1e-5), u.f('uSharp')).mul(v);
  m.fragmentNode = vec4(u.v3('uColour').mul(u.f('uLevel').mul(a)), 1);
  return m;
}

/** The headlamps' beam in misty air (game/headlights.ts). */
export function beam(src: ShaderMaterial): NodeMaterial {
  const u = uniforms(src);
  const m = shell(src);
  const eye = varying(
    vec4(modelViewMatrix.mul(vec4(positionGeometry, 1))).xyz,
    'bmEye',
  );
  const n = varying(transformNormalToView(normalLocal), 'bmNormal');
  const at = varying(positionGeometry, 'bmAt');
  const aim = varying(axis(1), 'bmAim');
  // The camera's distance from the lamp (m).
  const lamp = varying(length(local(0, 0, 0, 1).xyz), 'bmLamp');
  m.vertexNode = cameraProjectionMatrix.mul(
    modelViewMatrix.mul(vec4(positionGeometry, 1)),
  ) as unknown as V4;
  m.fragmentNode = Fn(() => {
    const toCam = normalize(eye.negate()).toVar();
    const t = float(1).sub(uv().y).toVar();
    const face = abs(dot(normalize(n), toCam)).toVar();
    const wet = u.v4('wsWet').x;
    const f = exp(t.mul(-2))
      .mul(mix(face.mul(0.45).add(0.55), smoothstep(0, 0.6, face), wet))
      .mul(smoothstep(0.03, 0.45, t))
      .mul(0.55)
      .toVar();
    // Only the part above the lamps, not from in front, and not right at the camera.
    f.mulAssign(smoothstep(-0.1, 0.5, at.y));
    const along = dot(toCam.negate(), normalize(aim)).toVar();
    f.mulAssign(
      smoothstep(-0.75, -0.1, along).mul(smoothstep(1.5, 5, length(eye))),
    );
    // A wall in the way stops the beam: no lit air behind it.
    const clip = u.v3('uClip');
    const side = clamp(
      atan(at.x, max(at.z, 1e-3)).div(u.f('uSpread')),
      -1,
      1,
    ).toVar();
    const hit = side
      .lessThan(0)
      .select(mix(clip.y, clip.x, side.negate()), mix(clip.y, clip.z, side))
      .toVar();
    f.mulAssign(float(1).sub(smoothstep(hit.sub(1.5), hit, at.z)));
    f.mulAssign(u.f('uGain'));
    // In the rain the drops show the beam: the lit air is thin looking down it, and nothing from inside it.
    f.mulAssign(float(1).sub(smoothstep(0.7, 0.96, along).mul(wet).mul(0.75)));
    f.mulAssign(
      float(1).sub(
        float(1)
          .sub(smoothstep(3, 5, lamp))
          .mul(wet),
      ),
    );
    return vec4(u.v3('uTint').mul(f), f);
  })();
  return m;
}

// --- rain (game/rain.ts) --------------------------------------------------------------------

/**
 * The rain's materials. While the scene is drawn for the anti-aliasing over time they leave minus their cover in the
 * picture's alpha (`markFresh`), which nothing else does: a streak is somewhere else in the next frame, blended with the
 * frames before it would fade to a tenth.
 */
const falling = new Set<Material>();
/** (`src`: what the pipeline takes the blending from) */
function fresh(src: Material): void {
  if (falling.has(src)) return;
  src.blendSrc = SrcAlphaFactor;
  src.blendDst = OneMinusSrcAlphaFactor;
  src.blendSrcAlpha = OneFactor;
  src.blendDstAlpha = ZeroFactor;
  src.blendEquationAlpha = ReverseSubtractEquation;
  falling.add(src);
  src.addEventListener('dispose', () => falling.delete(src));
}
export function markFresh(on: boolean): void {
  for (const m of falling) m.blending = on ? CustomBlending : NormalBlending;
}

export function rainDrops(src: ShaderMaterial): NodeMaterial {
  fresh(src);
  const u = uniforms(src);
  const m = shell(src);
  const drop = attribute<'vec4'>('aDrop', 'vec4');
  const corner = attribute<'vec2'>('aCorner', 'vec2');
  const vAlpha = varyingProperty('float', 'rnAlpha');
  const vBeam = varyingProperty('float', 'rnBeam');
  const vCorner = varying(corner, 'rnCorner');
  const cam = u.v3('uCam');
  const box = u.v3('uBox');
  const wind = u.v2('uWind');
  m.vertexNode = Fn(() => {
    const out = vec4(2, 2, 2, 1).toVar();
    // (drops past the rain's density collapse to nothing)
    If(drop.w.lessThanEqual(u.f('uDensity')), () => {
      const vel = vec3(
        wind.x,
        u
          .f('uFall')
          .negate()
          .mul(fract(drop.w.mul(7.31)).mul(0.4).add(0.8)),
        wind.y,
      ).toVar();
      const p = drop.xyz.mul(box).add(vel.mul(u.f('uTime')));
      const half = box.mul(0.5);
      const head = cam
        .add(mod(p.sub(cam).add(half), box))
        .sub(half)
        .toVar();
      // The streak: where the drop was, seen from a camera that moved, over a 1/50 s exposure.
      const dir = vel.sub(u.v3('uCamVel')).mul(0.02).toVar();
      const at = head.sub(dir.mul(corner.y)).toVar();
      const toCam = cam.sub(at).toVar();
      const dist = length(toCam).toVar();
      const side = cross(dir, toCam).toVar();
      const sl = length(side).toVar();
      side.assign(sl.greaterThan(1e-5).select(side.div(sl), vec3(1, 0, 0)));
      // ~1.2 mm drops, never thinner than about a pixel far away (fainter instead).
      const width = max(0.0012, dist.mul(0.0012)).toVar();
      at.addAssign(side.mul(corner.x).mul(width));
      vAlpha.assign(
        fract(drop.w.mul(13.7).add(drop.x.mul(5.3)))
          .mul(0.65)
          .add(0.35)
          .mul(smoothstep(u.f('uNear'), u.f('uNear').add(1.9), dist))
          .mul(
            float(1).sub(
              smoothstep(
                box.x.mul(0.3),
                box.x.mul(0.5),
                length(head.xz.sub(cam.xz)),
              ),
            ),
          )
          .mul(min(1, float(0.005).div(width)))
          // (the crowns hold most of it back)
          .mul(float(1).sub(canopyCoverByVertex(head.xz).mul(CROWN_DRY))),
      );
      // Glint in the low beam: in the cone ahead of the lamps, fading with distance.
      const toDrop = at.sub(ws.headPos).toVar();
      const ld = length(toDrop).toVar();
      vBeam.assign(
        smoothstep(0.9, 0.97, dot(toDrop.div(max(ld, 1e-3)), ws.headDir)).mul(
          clamp(float(1).sub(ld.div(45)), 0, 1),
        ),
      );
      out.assign(cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(at, 1))));
    });
    return out;
  })() as unknown as V4;
  m.fragmentNode = Fn(() => {
    const along = smoothstep(0, 0.25, vCorner.y).mul(
      float(1).sub(smoothstep(0.6, 1, vCorner.y)),
    );
    const a = u
      .f('uAlpha')
      .mul(vAlpha)
      .mul(float(1).sub(abs(vCorner.x)))
      .mul(along.mul(0.65).add(0.35));
    return vec4(
      u.v3('uColor').add(ws.head.mul(vBeam).mul(0.6)),
      a.mul(vBeam.mul(2).add(1)),
    );
  })();
  return m;
}

export function rainCurtain(src: ShaderMaterial): NodeMaterial {
  fresh(src);
  const u = uniforms(src);
  const m = shell(src);
  const layers = uniformArray(
    src.uniforms.uLayers.value as never,
    'vec3',
  ) as unknown as { element(i: unknown): V3 };
  const cam = u.v3('uCam');
  const p = positionGeometry;
  const l = layers.element(p.z.add(0.5).toInt());
  const world = cam.add(
    vec3(cos(p.x).mul(l.x), p.y.sub(0.35).mul(l.y), sin(p.x).mul(l.x)),
  );
  const vWorld = varying(world, 'rcWorld');
  const vArc = varying(p.x.mul(l.x), 'rcArc');
  const vLayer = varying(l, 'rcLayer');
  const hash = (n: unknown) =>
    fract(sin((n as F).mul(91.3458)).mul(47453.5453));
  m.vertexNode = cameraProjectionMatrix.mul(
    cameraViewMatrix.mul(vec4(world, 1)),
  ) as unknown as V4;
  m.fragmentNode = Fn(() => {
    const y = vWorld.y.sub(cam.y).toVar();
    const width = vLayer.x.mul(0.0018).toVar();
    const lane = width.mul(7).toVar();
    // Lanes slant with the wind.
    const x = vArc.add(y.mul(u.v2('uWind').x).div(u.f('uFall'))).toVar();
    const px = fwidth(x).toVar();
    const id = floor(x.div(lane)).add(vLayer.x).toVar();
    const r1 = hash(id).toVar();
    Discard(r1.greaterThan(u.f('uDensity')));
    const r2 = hash(id.add(17)).toVar();
    const dx = fract(x.div(lane)).sub(0.2).sub(r2.mul(0.6)).mul(lane);
    const w = max(width, px).toVar();
    const across = float(1)
      .sub(smoothstep(w.mul(0.5), w.mul(0.5).add(px), abs(dx)))
      .mul(width)
      .div(w);
    const s = fract(
      vWorld.y
        .add(u.f('uTime').mul(u.f('uFall')).mul(r2.mul(0.3).add(0.85)))
        .div(vLayer.x.mul(0.15))
        .add(r1.mul(7)),
    ).toVar();
    const along = smoothstep(0, 0.05, s).mul(
      float(1).sub(smoothstep(0.2, 0.33, s)),
    );
    const t = y.div(vLayer.y).add(0.35).toVar();
    const band = smoothstep(0, 0.1, t).mul(float(1).sub(smoothstep(0.7, 1, t)));
    const a = across
      .mul(along)
      .mul(band)
      .mul(u.f('uAlpha'))
      .mul(vLayer.z)
      .toVar();
    Discard(a.lessThan(0.002));
    return vec4(u.v3('uColor'), a);
  })();
  return m;
}

// --- night skies (engine/night.ts, engine/night-sky/real-sky.ts) ------------------------------

const onDome = (m: NodeMaterial) => {
  m.vertexNode = cameraProjectionMatrix.mul(
    modelViewMatrix.mul(vec4(positionGeometry, 1)),
  ) as unknown as V4;
  return normalize(varying(positionGeometry, 'domeAt'));
};

export function nightDome(src: ShaderMaterial): NodeMaterial {
  const u = uniforms(src);
  const m = shell(src);
  const dir = onDome(m);
  m.fragmentNode = Fn(() => {
    const d = dir.toVar();
    const y = max(d.y, 0).toVar();
    const c = mix(
      u.v3('uHorizon'),
      u.v3('uZenith'),
      smoothstep(0, 0.55, y),
    ).toVar();
    c.addAssign(
      u
        .v3('uGlow')
        .mul(exp(y.mul(-9)))
        .mul(0.8)
        .mul(step(-0.02, d.y)),
    );
    const k = dot(d, u.v3('uMoonDir')).toVar();
    const disc = smoothstep(1 - 3e-4, 1 - 2.4e-4, k);
    const halo = exp(k.sub(1).mul(260))
      .mul(0.35)
      .add(exp(k.sub(1).mul(4000)).mul(0.2));
    c.addAssign(u.v3('uMoonColor').mul(disc.add(halo.mul(0.04))));
    return vec4(c, 1);
  })();
  return m;
}

/** The plain night's stars: squares of a few pixels (`pixelPoints`). */
export function nightPoints(src: PointsMaterial): NodeMaterial {
  const m = shell(src);
  const at = vec4(
    cameraProjectionMatrix.mul(
      modelViewMatrix.mul(vec4(attribute<'vec3'>('place', 'vec3'), 1)),
    ),
  );
  m.vertexNode = Fn(() => {
    const p = at.toVar();
    p.xy.addAssign(
      positionGeometry.xy
        .mul(screenDPR.mul(src.size))
        .div(viewportSize)
        .mul(p.w),
    );
    return p;
  })() as unknown as V4;
  m.fragmentNode = vec4(varying(attribute<'vec3'>('color', 'vec3')), 1);
  return m;
}

const PI = Math.PI;
/** The night's light table towards `d` (`SKY_GLSL` skyAt). */
const skyAt = (map: Map2, d: V3): V3 => {
  const el = asin(clamp(d.y, -1, 1));
  const v = sqrt(clamp(el, 0.0035, PI / 2).div(PI / 2));
  return map
    .sample(
      vec2(
        fract(atan(d.x, d.z).div(2 * PI)),
        v
          .mul(NIGHT_TABLE_H - 1)
          .add(0.5)
          .div(NIGHT_TABLE_H),
      ),
    )
    .level(0).rgb as unknown as V3;
};
const airMass = (y: F): F => {
  const e = degrees(asin(clamp(y, 0, 1)));
  return float(1).div(
    max(y, 0).add(pow(e.add(6.07995), -1.6364).mul(0.50572)),
  ) as unknown as F;
};
const log10 = (x: unknown): F => log(x as F).div(Math.LN10) as unknown as F;

export function realNight(src: ShaderMaterial): NodeMaterial {
  const u = uniforms(src);
  const m = shell(src);
  const dir = onDome(m);
  const sky = u.map('uSky');
  const milky = u.map('uMw');
  const face = u.map('uMoonTex');
  const eq = u.m3('uEq');
  const moon = u.v3('uMoonDir');
  const west = u.v3('uMoonW');
  const north = u.v3('uMoonN');
  const withMoon = !!src.defines && 'WITH_MOON' in src.defines;
  const L = NIGHT_SKY_LOOK;
  m.fragmentNode = Fn(() => {
    const d = dir.toVar() as unknown as V3;
    const c = skyAt(sky, d).toVar();
    const behind = dot(c, LUMA).toVar();
    const gain = u.f('uMwGain');
    // The Milky Way: the J2000 equatorial direction into the map, where it stands out of the sky's own glow.
    If(gain.greaterThan(0).and(d.y.greaterThan(0)), () => {
      const e = eq.mul(d).toVar();
      const t = milky
        .sample(
          vec2(
            fract(float(0.5).sub(atan(e.y, e.x).div(2 * PI))),
            asin(clamp(e.z, -1, 1))
              .div(PI)
              .add(0.5),
          ),
        )
        .level(0).r;
      const air = pow(
        10,
        airMass(d.y as unknown as F)
          .sub(1)
          .mul(u.f('uExtK'))
          .mul(-0.4),
      );
      const k = gain.mul(t).mul(t).mul(air).toVar();
      c.addAssign(
        vec3(0.95, 1, 1.08)
          .mul(k)
          .mul(smoothstep(0.06, 0.5, k.div(max(behind, 1e-9)))),
      );
    });
    if (!withMoon) return vec4(c, 1);
    // The dark-adapted eye's response.
    const lum = max(dot(c, LUMA), 1e-7);
    c.mulAssign(pow(lum, L.eyePower - 1).mul(L.eye));
    const k = dot(d, moon).toVar();
    const o = d.sub(moon.mul(k)).toVar();
    const p = vec2(dot(o, west), dot(o, north)).div(u.f('uMoonSin')).toVar();
    const r = length(p).toVar();
    const aa = max(fwidth(r), 1e-4).toVar();
    If(k.greaterThan(u.f('uMoonCos').sub(0.002)), () => {
      const cover = float(1)
        .sub(smoothstep(float(1).sub(aa), aa.add(1), r))
        .toVar();
      If(cover.greaterThan(0), () => {
        const q = p.div(max(r, 1)).mul(min(r, 0.999)).toVar();
        const z = sqrt(max(0, float(1).sub(dot(q, q)))).toVar();
        const n = west.mul(q.x).add(north.mul(q.y)).sub(moon.mul(z));
        const alb = face
          .sample(
            vec2(
              atan(q.x, z)
                .div(2 * PI)
                .add(0.5),
              asin(q.y).div(PI).add(0.5),
            ),
          )
          .level(max(log2(aa.mul(128)), 0))
          .rgb.div(0.55);
        const mu = dot(n, u.v3('uSunDir')).toVar();
        // Lommel-Seeliger: the full moon stays bright to its limb.
        const lit = mu.greaterThan(0).select(mu.mul(2).div(mu.add(z)), 0);
        const small = smoothstep(0.03, 0.25, aa).mul(1.5).add(1);
        c.addAssign(
          alb
            .mul(u.v3('uMoonRad'))
            .mul(lit.add(u.f('uEarthshine')))
            .mul(small)
            .mul(cover),
        );
      });
    });
    c.addAssign(
      u.v3('uGlare').mul(
        exp(k.sub(1).mul(60000))
          .mul(0.5)
          .add(exp(k.sub(1).mul(1500)).mul(0.03)),
      ),
    );
    return vec4(c, 1);
  })();
  return m;
}

/** Blackbody colour of `k` kelvin at luminance 1 (real-sky.ts `kelvin`). */
const kelvin = (k: F): V3 => {
  const t = k.div(100).toVar();
  const hot = t.lessThanEqual(66);
  const beyond = max(t.sub(60), 1);
  const c = pow(
    vec3(
      hot.select(1, clamp(pow(beyond, -0.1332).mul(1.293), 0, 1)),
      hot.select(
        clamp(log(t).mul(0.39).sub(0.631), 0, 1),
        clamp(pow(beyond, -0.0755).mul(1.13), 0, 1),
      ),
      t.greaterThanEqual(66).select(
        1,
        t.lessThanEqual(19).select(
          0,
          clamp(
            log(max(t.sub(10), 1))
              .mul(0.543)
              .sub(1.196),
            0,
            1,
          ),
        ),
      ),
    ),
    vec3(2.2),
  ).toVar() as unknown as V3;
  return c.div(dot(c, LUMA)) as unknown as V3;
};

export function stars(src: ShaderMaterial): NodeMaterial {
  const u = uniforms(src);
  const m = shell(src);
  const place = attribute<'vec3'>('place', 'vec3');
  const star = attribute<'vec2'>('star', 'vec2');
  const sky = u.map('uSky');
  const from = u.m3('uFrom');
  const ext = u.f('uExtK');
  const time = u.f('uTime');
  const vCol = varyingProperty('vec3', 'stCol');
  const vSigma = varyingProperty('float', 'stSigma');
  const vAt = varyingProperty('vec2', 'stAt');
  m.vertexNode = Fn(() => {
    const out = vec4(2, 2, 2, 1).toVar();
    const d = normalize(from.mul(place)).toVar() as unknown as V3;
    If(d.y.greaterThan(0), () => {
      const X = airMass(d.y as unknown as F).toVar();
      const mag = star.x.add(ext.mul(X)).toVar();
      // Limiting magnitude from the sky's brightness here (Schaefer).
      const L = max(dot(skyAt(sky, d), LUMA).div(LUX), 1e-9);
      const S = log10(L.div(1.08e5)).mul(-2.5);
      const lim = float(7.93)
        .sub(log10(pow(10, float(4.316).sub(S.div(5))).add(1)).mul(5))
        .toVar();
      const vis = float(1)
        .sub(smoothstep(lim.sub(0.9), lim.add(0.3), mag))
        .toVar();
      If(vis.greaterThan(0), () => {
        // Twinkling: stronger through more air.
        const h = fract(
          sin(dot(place.xy, vec2(12.9898, 78.233))).mul(43758.5453),
        ).toVar();
        const tw = pow(float(1).sub(d.y), 3)
          .mul(0.22)
          .add(0.06)
          .mul(sin(time.mul(h.mul(7).add(9)).add(h.mul(40))))
          .mul(sin(time.mul(h.mul(2.3).add(3.1)).add(h.mul(17))))
          .add(1);
        const peak = u
          .f('uPeak')
          .mul(pow(10, u.f('uGamma').mul(mag).mul(-0.4)))
          .mul(vis)
          .mul(tw);
        const sat = float(1)
          .sub(smoothstep(1, 4.5, mag))
          .mul(0.6);
        const c = mix(vec3(1), kelvin(star.y as unknown as F), sat).mul(
          exp(vec3(0, -0.08, -0.22).mul(ext.div(0.3)).mul(X.sub(1))),
        );
        vCol.assign(c.mul(peak));
        const sigma = u
          .f('uSigma')
          .mul(u.f('uPx'))
          .mul(max(0, float(2.5).sub(mag)).mul(0.8).add(1))
          .toVar();
        vSigma.assign(sigma);
        const wide = ceil(sigma.mul(7)).mul(0.5).toVar();
        vAt.assign(positionGeometry.xy.mul(wide));
        const p = vec4(
          cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(d.mul(1400), 1))),
        ).toVar();
        p.xy.addAssign(
          positionGeometry.xy.mul(wide).mul(2).div(viewportSize).mul(p.w),
        );
        out.assign(p);
      });
    });
    return out;
  })() as unknown as V4;
  m.fragmentNode = Fn(() => {
    const r = length(vAt).toVar();
    const g = exp(r.mul(r).negate().div(vSigma.mul(vSigma).mul(2))).add(
      exp(r.negate().div(vSigma.mul(1.5))).mul(0.08),
    );
    return vec4(vCol.mul(g), 1);
  })();
  return m;
}

// --- sun glare (engine/sun-glare.ts) ----------------------------------------------------------

export function sunGlare(src: ShaderMaterial): NodeMaterial {
  const u = uniforms(src);
  const m = shell(src);
  const ndc = varying(positionGeometry.xy, 'sgAt');
  m.vertexNode = vec4(positionGeometry.xy, 0, 1);
  const sun = u.v2('uSun');
  const wide = vec2(u.f('uAspect'), 1);
  const ghost = (k: number, r: number) =>
    float(1).sub(
      smoothstep(r * 0.55, r, length(ndc.sub(sun.mul(k)).mul(wide))),
    );
  m.fragmentNode = Fn(() => {
    const r = length(ndc.sub(sun).mul(wide)).toVar();
    const c = vec3(
      float(0.01)
        .div(r.mul(r).add(0.01))
        .add(exp(r.mul(-3)).mul(0.03)),
    ).toVar();
    c.addAssign(vec3(0.55, 0.75, 1).mul(ghost(0.4, 0.07).mul(0.07)));
    c.addAssign(vec3(1, 0.8, 0.5).mul(ghost(-0.25, 0.11).mul(0.05)));
    c.addAssign(vec3(0.6, 1, 0.7).mul(ghost(-0.7, 0.05).mul(0.06)));
    c.addAssign(vec3(0.7, 0.7, 1).mul(ghost(-1.1, 0.16).mul(0.04)));
    // (made as screen brightness)
    return vec4(c.mul(u.v3('uColor')), 1);
  })();
  return raw(m);
}
