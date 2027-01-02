import {
  BackSide,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
  RepeatWrapping,
  Vector3,
  type Camera,
  type IUniform,
  type ShaderMaterial,
  type Texture,
  type Vector4,
} from 'three';
import { NodeMaterial } from 'three/webgpu';
import {
  abs,
  acos,
  asin,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  If,
  inverseSqrt,
  log2,
  Loop,
  max,
  min,
  mix,
  modelViewProjection,
  normalize,
  positionWorld,
  smoothstep,
  sqrt,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
  renderGroup,
} from 'three/tsl';
import { SKY_LUT_H, SKY_LUT_W } from '../atmosphere';
import type { SkyClouds } from './clouds';
import { skyDeck, type F, type V2, type V3, type V4 } from './world';

/**
 * The sky dome for `WebGPURenderer`: three's `SkyNode` (examples/jsm/objects/SkyMesh.js, MIT) with what `patchSky`
 * and `SKY_V2` (engine/environment.ts) change in the WebGL one, on the WebGL material's own uniforms.
 */

/** The cloud noise tiles over this many cells, in a texture of this many texels. */
const SIZE = 512;
const CELLS = 32;
/** log2(2.08): the mip step between two octaves. */
const OCTAVE = 1.0566;

let noise: DataTexture | null = null;
/** Tiling gradient noise for the clouds (three bakes it on the GPU; a stage has one sky, so 40 ms once is fine). */
function noiseTexture(): DataTexture {
  if (noise) return noise;
  const fr = (x: number) => x - Math.floor(x);
  const grad = new Float32Array(CELLS * CELLS * 2);
  for (let j = 0; j < CELLS; j++)
    for (let i = 0; i < CELLS; i++) {
      let x = fr(i * 0.1031);
      let y = fr(j * 0.103);
      let z = fr(i * 0.0973);
      const d = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33);
      x += d;
      y += d;
      z += d;
      grad[(j * CELLS + i) * 2] = fr((x + y) * z) * 2 - 1;
      grad[(j * CELLS + i) * 2 + 1] = fr((x + z) * y) * 2 - 1;
    }
  const data = new Uint16Array(SIZE * SIZE);
  const at = (i: number, j: number, x: number, y: number) => {
    const k = ((j % CELLS) * CELLS + (i % CELLS)) * 2;
    return grad[k] * x + grad[k + 1] * y;
  };
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let py = 0; py < SIZE; py++)
    for (let px = 0; px < SIZE; px++) {
      const x = ((px + 0.5) / SIZE) * CELLS;
      const y = ((py + 0.5) / SIZE) * CELLS;
      const i = Math.floor(x);
      const j = Math.floor(y);
      const fx = x - i;
      const fy = y - j;
      const u = fade(fx);
      const v = fade(fy);
      const a = at(i, j, fx, fy);
      const b = at(i + 1, j, fx - 1, fy);
      const c = at(i, j + 1, fx, fy - 1);
      const d = at(i + 1, j + 1, fx - 1, fy - 1);
      const top = a + (b - a) * u;
      data[py * SIZE + px] = DataUtils.toHalfFloat(
        (top + (c + (d - c) * u - top) * v) * 1.6,
      );
    }
  noise = new DataTexture(data, SIZE, SIZE, RedFormat, HalfFloatType);
  noise.wrapS = noise.wrapT = RepeatWrapping;
  noise.magFilter = LinearFilter;
  noise.minFilter = LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.needsUpdate = true;
  return noise;
}

const hash = Fn(([i]: [V2]) => {
  const p = fract(i.xyx.mul(0.1031)).toVar();
  p.addAssign(dot(p, p.yzx.add(33.33)));
  return fract(p.x.add(p.y).mul(p.z));
}).setLayout({
  name: 'skyHash',
  type: 'float',
  inputs: [{ name: 'i', type: 'vec2' }],
});
const vnoise = Fn(([p]: [V2]) => {
  const i = floor(p).toVar();
  const r = fract(p).toVar();
  const u = r
    .mul(r)
    .mul(float(3).sub(r.mul(2)))
    .toVar();
  return mix(
    mix(hash(i), hash(i.add(vec2(1, 0))), u.x),
    mix(hash(i.add(vec2(0, 1))), hash(i.add(1)), u.x),
    u.y,
  )
    .mul(2)
    .sub(1);
}).setLayout({
  name: 'skyValueNoise',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
});

/** The uneven base of a cloud deck (`DECK_CLOUDS` in engine/environment.ts): soft lighter and darker banks, none at the horizon. */
const deckClouds = (dir: V3, time: F): F => {
  const p = dir.xz
    .div(max(dir.y, 0).add(0.18))
    .mul(1.3)
    .add(time.mul(vec2(0.012, 0.007)))
    .toVar();
  // (`vnoise` is -1..1)
  const n = vnoise(p.add(40) as unknown as V2)
    .mul(0.55)
    .add(vnoise(p.mul(2.1).add(71) as unknown as V2).mul(0.3))
    .add(vnoise(p.mul(4.7).add(13) as unknown as V2).mul(0.15));
  return n
    .mul(0.45)
    .mul(smoothstep(0.02, 0.3, dir.y))
    .add(1) as unknown as F;
};

const view = new Vector3();

/** The WebGPU counterpart of a `patchSky` material. */
export function skyMaterial(src: ShaderMaterial): NodeMaterial {
  const u = src.uniforms as Record<string, IUniform>;
  const v2 = !!src.defines && 'SKY_V2' in src.defines;
  // (daylight only: the studio keeps the flat ones)
  const heaps = v2 ? ((u.skyClouds?.value ?? null) as SkyClouds | null) : null;
  const num = (k: string): F =>
    uniform(0)
      .setGroup(renderGroup)
      .onRenderUpdate(() => Number(u[k].value)) as unknown as F;
  const vec = (k: string): V3 =>
    uniform(u[k].value as Vector3)
      .setGroup(renderGroup)
      .onRenderUpdate(() => u[k].value as Vector3) as unknown as V3;
  const vec4u = (k: string): V4 =>
    uniform(u[k].value as Vector4)
      .setGroup(renderGroup)
      .onRenderUpdate(() => u[k].value as Vector4) as unknown as V4;
  const map = texture(noiseTexture());
  const at = (p: V2, level: F): F =>
    (map.sample(p.div(CELLS)).level(level) as unknown as V4).r as F;
  const next = (p: V2, drift: F): V2 =>
    vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.y.mul(0.8).sub(p.x.mul(0.6)))
      .mul(2.08)
      .add(drift) as V2;
  const coverage = num('cloudCoverage');
  const density = num('cloudDensity');
  const elevationK = num('cloudElevation');
  const scale = num('cloudScale');
  const speed = num('cloudSpeed');
  const time = num('time');
  const sunE = vec('skySunE');
  const amb = vec('skyAmb');
  const pixelAngle = uniform(0.001)
    .setGroup(renderGroup)
    .onRenderUpdate(
      ({ renderer, camera }: { renderer: unknown; camera: unknown }) => {
        const r = renderer as {
          getRenderTarget(): { viewport: { w: number } } | null;
          domElement: { height: number };
        };
        const t = r.getRenderTarget();
        const h = t ? t.viewport.w : r.domElement.height;
        return 2 / ((camera as Camera).projectionMatrix.elements[5] * h);
      },
    ) as unknown as F;
  const cameraDirection = uniform(view)
    .setGroup(renderGroup)
    .onRenderUpdate(({ camera }: { camera: unknown }) =>
      view.setFromMatrixColumn((camera as Camera).matrixWorld, 2).negate(),
    ) as unknown as V3;

  const color = Fn(() => {
    const dir = normalize(positionWorld.sub(cameraPosition)).toVar();
    const sun = normalize(vec('sunPosition')).toVar();
    const angle = clamp(sun.y, -1, 1);
    const rayleigh = vec3(
      5.804542996261093e-6,
      1.3562911419845635e-5,
      3.0265902468824876e-5,
    );
    const cosTheta = dot(dir, sun).toVar();

    // --- Preetham (the studio; by day the sky-view table replaces it) ---
    let inscatter: V3;
    let base: V3;
    let sunColor: V3;
    let ambient: V3;
    let through: (elev: F) => F;
    const radius = float(0.009308389071322325).mul(num('sunSize'));
    const mu2 = clamp(
      float(1).sub(float(1).sub(cosTheta).mul(2).div(radius.mul(radius))),
      0,
      1,
    );
    const disc = vec3(0.561, 0.479, 0.3568)
      .add(vec3(0.6585, 0.7815, 0.9648).mul(sqrt(mu2)))
      .mul(smoothstep(0, 0.1, mu2))
      .mul(num('showSunDisc'))
      .mul(smoothstep(-0.002, 0.002, dir.y));
    if (v2) {
      const lut = texture(u.skyLut.value as Texture);
      const az = acos(
        clamp(
          dot(normalize(dir.xz.add(1e-5)), normalize(sun.xz.add(1e-5))),
          -1,
          1,
        ),
      ).div(Math.PI);
      const v = sqrt(clamp(asin(clamp(dir.y, 0, 1)).div(Math.PI / 2), 0, 1));
      const uv = vec2(az, v)
        .mul(vec2(SKY_LUT_W - 1, SKY_LUT_H - 1))
        .add(0.5)
        .div(vec2(SKY_LUT_W, SKY_LUT_H));
      inscatter = (
        lut.sample(uv).level(float(0)) as unknown as V4
      ).rgb.toVar() as unknown as V3;
      // (capped as the WebGL sky's: past a half float's range the disc is infinite, and a light target shows a dark dot)
      base = min(inscatter.add(disc.mul(sunE).mul(1.4e4)), vec3(5000)) as V3;
      sunColor = sunE.mul(0.3) as V3;
      ambient = amb;
      through = () => smoothstep(0, 0.3, dir.y) as F;
    } else {
      const intensity = max(
        0,
        float(1).sub(
          exp(float(1.6110731556870734).sub(acos(angle)).div(1.5).negate()),
        ),
      ).mul(1000);
      const cosSun = max(0, angle);
      const ozone = vec('absorptionColor').mul(
        num('absorptionScale').mul(0.016),
      );
      const vSunE = exp(
        ozone.mul(float(1).div(sqrt(cosSun.mul(cosSun).add(0.004)))).negate(),
      )
        .mul(intensity)
        .toVar();
      const fade = float(1).sub(clamp(float(1).sub(exp(sun.y)), 0, 1));
      const betaR = rayleigh
        .mul(max(0, num('rayleigh').sub(float(1).sub(fade))))
        .toVar();
      const betaME = vec('mieColor')
        .mul(num('mieCoefficient'))
        .mul(0.434 * 0.2 * 2 * 10e-18 * 4.0790479543861094e14)
        .toVar();
      const betaM = betaME.mul(vec('mieAlbedo')).toVar();
      const cloudCos = max(0, angle.add(0.03));
      const airMass = float(2).div(
        cloudCos.add(sqrt(cloudCos.mul(cloudCos).add(0.012))),
      );
      const sunFex = exp(
        betaR.mul(4600).add(betaME.mul(190)).mul(airMass).negate(),
      );
      const zen = max(0, dir.y);
      const inverse = float(1).div(
        zen.add(float(0.02739).div(zen.mul(zen.mul(26).add(18.6)).add(1))),
      );
      const sR = inverse.mul(8.4e3).toVar();
      const sM = inverse.mul(1.25e3).toVar();
      const fex = exp(betaR.mul(sR).add(betaME.mul(sM)).negate()).toVar();
      const c = cosTheta
        .mul(smoothstep(-0.15, 0, dir.y))
        .mul(0.5)
        .add(0.5);
      const betaRT = betaR.mul(c.mul(c).add(1).mul(0.05968310365946075));
      const g = clamp(
        num('mieDirectionalG').add(
          num('mieDirectionalGSpread').mul(vec3(-1, 0, 1)),
        ),
        -0.99,
        0.99,
      );
      const g2 = g.mul(g);
      const inv = inverseSqrt(
        max(vec3(1e-4), float(1).sub(g.mul(2).mul(cosTheta)).add(g2)),
      );
      const phase = float(1)
        .sub(g2)
        .mul(0.07957747154594767)
        .mul(inv.mul(inv).mul(inv))
        .mul(smoothstep(-0.06, 0, dir.y));
      const ratio = betaRT.add(betaM.mul(phase)).div(betaR.add(betaME)).toVar();
      const linBase = max(vec3(0), vSunE.mul(ratio).mul(float(1).sub(fex)));
      const h = clamp(float(1).sub(sun.y), 0, 1);
      const h5 = h.mul(h).mul(h).mul(h).mul(h);
      const lin = linBase
        .mul(sqrt(linBase))
        .mul(mix(vec3(1), sqrt(max(vec3(0), vSunE.mul(ratio).mul(fex))), h5));
      inscatter = lin
        .mul(0.04)
        .add(vec3(0, 0.0003, 0.00075))
        .toVar() as unknown as V3;
      base = inscatter
        .add(fex.mul(0.004))
        .add(min(vSunE.mul(fex), 80).mul(760).mul(disc)) as V3;
      sunColor = vSunE
        .mul(sunFex)
        .mul(mix(0.011, 0.028, smoothstep(0, 0.5, sun.y))) as V3;
      const ambBase = max(
        vec3(0),
        vSunE
          .mul(
            betaR
              .mul(0.05968310365946075 * 1.5)
              .add(betaM.mul(0.07957747154594767))
              .div(betaR.add(betaME)),
          )
          .mul(float(1).sub(fex)),
      );
      ambient = ambBase
        .mul(sqrt(ambBase))
        .mul(0.04)
        .add(vec3(0, 0.0003, 0.00075)) as V3;
      through = (elev) => {
        const air = mix(0.35, 0.08, elev);
        return exp(
          dot(
            betaR
              .mul(sR)
              .mul(air)
              .add(betaME.mul(sM).mul(min(1, air.mul(2.5)))),
            vec3(0.2126, 0.7152, 0.0722),
          ).negate(),
        ) as F;
      };
    }
    const out = vec3(base).toVar('skyColor');

    // --- clouds: with a body (clouds.ts), or a slab between two shells, four steps through it ---
    if (heaps)
      If(dir.y.greaterThan(0), () => {
        out.assign(heaps.over(out, inscatter, dir, sunE, ambient));
      });
    const flat = (heaps ? () => null : If) as typeof If;
    flat(dir.y.greaterThan(0).and(coverage.greaterThan(0)), () => {
      const elevation = mix(1, 0.1, elevationK).toVar();
      const thick = mix(0.45, 1, smoothstep(0.02, 0.2, dir.y)).mul(0.26);
      const y2 = dir.y.mul(dir.y).toVar();
      const shell = sqrt(y2.add(0.015)).toVar();
      const shellBase = float(2).div(shell.add(dir.y)).toVar();
      const topScale = thick.add(1);
      const shellTop = topScale
        .mul(2)
        .div(sqrt(y2.add(topScale.mul(0.015))).add(dir.y));
      const drift = time.mul(speed);
      const uvBase = dir.xz
        .mul(shellBase.div(elevation))
        .mul(scale)
        .add(drift)
        .toVar();
      const uvTop = dir.xz
        .mul(shellTop.div(elevation))
        .mul(scale)
        .add(drift)
        .add(vec2(0.75, 0.3).mul(scale))
        .toVar();
      const tangential = shellBase.mul(0.5).toVar();
      const radial = dir.y
        .mul(tangential)
        .add(
          float(1)
            .sub(y2)
            .mul(tangential)
            .mul(tangential)
            .mul(dir.y.div(shell).add(1)),
        );
      const footprint = pixelAngle
        .mul(max(dot(dir, cameraDirection), 0.05))
        .mul(max(tangential, radial));
      const level = log2(
        footprint
          .mul(scale)
          .mul((1200 * SIZE) / CELLS)
          .div(elevation)
          .add(1e-8),
      ).toVar();
      const oct = (n: number) => level.add(n * OCTAVE) as F;
      const evolve = drift.mul(200).toVar();
      const covEnv = coverage.mul(float(1).sub(coverage)).toVar();
      const least = float(1).sub(min(1, coverage.add(covEnv.mul(0.75))));
      const macro = (p: V2 & { assign(v: unknown): void }): F => {
        const m = at(p, level).mul(0.55).toVar();
        p.assign(next(p, evolve));
        return m
          .add(at(p, oct(1)).mul(0.275))
          .mul(0.72)
          .add(0.5)
          .toVar() as unknown as F;
      };
      const pBase = uvBase.mul(600).toVar();
      const macroBase = macro(pBase as never);
      If(macroBase.add(0.34).greaterThan(least), () => {
        const weather = vnoise(uvBase.add(uvTop).mul(75).add(vec2(2.1, 1.3)));
        const cov = covEnv
          .greaterThan(0.005)
          .select(
            clamp(coverage.add(weather.mul(covEnv).mul(0.65)), 0, 1),
            coverage,
          )
          .toVar();
        const threshold = float(1).sub(cov).toVar();
        If(
          cov
            .greaterThan(0.005)
            .and(macroBase.add(0.34).greaterThan(threshold)),
          () => {
            const pTop = uvTop.mul(600).toVar();
            const macroTop = macro(pTop as never);
            If(
              max(macroBase, macroTop).add(0.24).greaterThan(threshold),
              () => {
                const hit = smoothstep(
                  threshold.sub(0.12),
                  threshold.add(0.18),
                  macroBase,
                );
                const slope = macroTop.sub(macroBase);
                const peak = clamp(
                  slope.mul(0.45).div(abs(slope).add(0.12)).add(0.5),
                  0.15,
                  0.82,
                );
                const probe = mix(peak, 0.18, hit.mul(0.8));
                const p = next(mix(pBase, pTop, probe) as V2, evolve).toVar();
                const n3 = at(p as unknown as V2, oct(2)).toVar();
                p.assign(next(p as unknown as V2, evolve));
                const n4 = at(p as unknown as V2, oct(3)).toVar();
                const detail = smoothstep(0.025, 0.24, dir.y).toVar();
                const micro = float(0).toVar();
                const mid = max(macroBase, macroTop)
                  .add(n3.mul(0.12))
                  .add(n4.mul(0.06).mul(detail))
                  .toVar();
                If(
                  detail
                    .greaterThan(0.01)
                    .and(mid.add(0.1).greaterThan(threshold)),
                  () => {
                    p.assign(next(p as unknown as V2, evolve));
                    const n5 = at(p as unknown as V2, oct(4)).toVar();
                    const ep = vec2(
                      p.x.mul(0.8).add(p.y.mul(0.6)),
                      p.y.mul(0.8).sub(p.x.mul(0.6)),
                    )
                      .mul(2.15)
                      .sub(evolve.mul(0.7));
                    const n6 = at(
                      ep as V2,
                      level.add(4 * OCTAVE + 1.1043) as F,
                    ).toVar();
                    const wispy = n5.mul(0.65).add(n6.mul(0.35));
                    const billow = abs(n5)
                      .mul(0.66)
                      .add(abs(n6).mul(0.34))
                      .sub(0.46)
                      .mul(1.45);
                    micro.assign(
                      mix(
                        wispy.mul(0.09),
                        billow.mul(0.16),
                        smoothstep(
                          threshold.sub(0.01),
                          threshold.add(0.15),
                          mid,
                        ),
                      ),
                    );
                  },
                );
                const sculpt = n3
                  .mul(0.12)
                  .add(n4.mul(0.06).add(micro).mul(detail))
                  .toVar();
                const fieldBase = clamp(
                  macroBase.add(
                    sculpt.mul(mix(0.9, 0.6, clamp(macroBase, 0, 1))),
                  ),
                  0,
                  1,
                ).toVar();
                const fieldTop = clamp(
                  macroTop.add(
                    sculpt.mul(mix(1.2, 0.8, clamp(macroTop, 0, 1))),
                  ),
                  0,
                  1,
                ).toVar();
                If(max(fieldBase, fieldTop).greaterThan(threshold), () => {
                  const depth = max(
                    0.18,
                    float(0.88).sub(threshold.mul(0.88)),
                  ).toVar();
                  const stretch = float(1).div(max(dir.y, 0.28));
                  const sigma = density
                    .mul(22 / 4)
                    .mul(mix(1, stretch, 0.55))
                    .toVar();
                  const vis = float(1).toVar();
                  const sum = float(0).toVar();
                  const accH = float(0).toVar();
                  const accT = float(0).toVar();
                  const accF = float(0).toVar();
                  Loop(4, ({ i }) => {
                    const h = float(i).add(0.5).mul(0.25).toVar();
                    const n = mix(fieldBase, fieldTop, h).toVar();
                    const col = clamp(
                      n.sub(threshold).div(depth),
                      0,
                      1,
                    ).toVar();
                    const tower = col
                      .mul(2.25)
                      .div(col.mul(1.25).add(1))
                      .toVar();
                    const local = col
                      .mul(smoothstep(0, 0.13, h).mul(0.75).add(0.45))
                      .mul(smoothstep(0, 0.32, tower.sub(h).add(0.07)))
                      .toVar();
                    const x = local.mul(sigma).toVar();
                    const pass = float(1)
                      .div(x.add(x.mul(x).mul(0.5)).add(1))
                      .toVar();
                    const w = vis.mul(float(1).sub(pass)).toVar();
                    accH.addAssign(w.mul(h));
                    accT.addAssign(w.mul(tower));
                    accF.addAssign(w.mul(n));
                    vis.mulAssign(pass);
                    sum.addAssign(local);
                  });
                  const horizon = smoothstep(
                    0,
                    elevationK.mul(0.03).add(0.015),
                    dir.y,
                  );
                  const alpha = float(1)
                    .sub(exp(sum.mul(sigma).negate()))
                    .mul(horizon)
                    .toVar();
                  If(alpha.greaterThan(0.001), () => {
                    const invW = float(1).div(max(float(1).sub(vis), 1e-4));
                    const hEff = accH.mul(invW).toVar();
                    const towerEff = accT.mul(invW);
                    const fieldEff = accF.mul(invW);
                    const sunUp = max(0, sun.y).toVar();
                    const sunStep = sun.xz.mul(
                      mix(0.95, 0.5, sunUp)
                        .mul(float(1.15).sub(hEff.mul(0.5)))
                        .div(elevation)
                        .mul(scale),
                    );
                    const q = mix(uvBase, uvTop, hEff)
                      .add(sunStep)
                      .mul(600)
                      .toVar();
                    const q0 = at(q as unknown as V2, level)
                      .mul(0.58)
                      .toVar();
                    q.assign(next(q as unknown as V2, evolve));
                    const sunRaw = q0
                      .add(at(q as unknown as V2, oct(1)).mul(0.32))
                      .mul(0.72)
                      .add(0.5)
                      .toVar();
                    const sunCol = clamp(
                      sunRaw.sub(threshold).div(depth),
                      0,
                      1,
                    ).toVar();
                    const sunTower = sunCol
                      .mul(2.25)
                      .div(sunCol.mul(1.25).add(1));
                    const shade = max(
                      0,
                      sunTower.sub(hEff.add(sunUp.mul(0.26))),
                    );
                    const slopeShade = max(0, sunRaw.sub(fieldEff));
                    const overhead = max(0, towerEff.sub(hEff)).toVar();
                    const tau = density
                      .mul(density.mul(1.3).add(0.7))
                      .mul(
                        shade
                          .mul(3.8)
                          .add(slopeShade.mul(6))
                          .add(overhead.mul(mix(0.8, 3, sunUp)))
                          .add(sunCol.mul(0.8)),
                      )
                      .toVar();
                    const fwd = inverseSqrt(
                      float(1.5184).sub(cosTheta.mul(1.44)),
                    );
                    const back = inverseSqrt(cosTheta.mul(0.5).add(1.0625));
                    const phase = mix(
                      back.mul(back).mul(back).mul(0.9375),
                      min(fwd.mul(fwd).mul(fwd).mul(0.4816), 4.5),
                      0.6,
                    ).toVar();
                    const powder = mix(
                      float(1).sub(exp(sum.mul(sigma).mul(-1.3)).mul(0.36)),
                      1,
                      max(0, cosTheta),
                    );
                    const scatter = exp(tau.negate())
                      .mul(phase)
                      .mul(powder)
                      .add(
                        float(0.48)
                          .div(tau.mul(0.32).add(1))
                          .mul(mix(1, min(phase, 1.3), 0.28)),
                      );
                    const day = max(smoothstep(-0.1, 0.02, sun.y), 0.03);
                    const albedo = mix(0.42, 0.2, density);
                    const access = exp(
                      overhead.mul(density.mul(1.65).add(0.65)).negate(),
                    );
                    const bounce = albedo.add(
                      float(1.08)
                        .sub(albedo)
                        .mul(access)
                        .mul(mix(0.72, 1, hEff)),
                    );
                    const cloud = ambient
                      .mul(bounce)
                      .add(sunColor.mul(scatter))
                      .mul(day);
                    out.assign(
                      mix(
                        out,
                        mix(inscatter, cloud, through(elevationK)),
                        alpha,
                      ),
                    );
                  });
                });
              },
            );
          },
        );
      });
    });
    const overcast = vec4u('skyOvercast');
    const gaps = num('skyGaps');
    If(overcast.a.greaterThan(0), () => {
      const deck = skyDeck(dir as unknown as V3, pixelAngle, (m, px) => {
        // Billows of 300, 140 and 70 m, each fading out once it is smaller than a pixel (the tile's mips).
        const p = m.div(300).toVar();
        const level = log2(px.mul(SIZE / CELLS / 300).add(1e-8)).toVar();
        const sum = at(p as unknown as V2, level as unknown as F)
          .mul(0.1)
          .toVar();
        p.assign(next(p as unknown as V2, float(3.1) as unknown as F));
        sum.addAssign(at(p as unknown as V2, level.add(OCTAVE) as F).mul(0.06));
        p.assign(next(p as unknown as V2, float(1.7) as unknown as F));
        sum.addAssign(
          at(p as unknown as V2, level.add(2 * OCTAVE) as F).mul(0.035),
        );
        return sum as unknown as F;
      }).toVar();
      const open = deck.x.mul(gaps).toVar();
      // Thin cloud lets the light through, a thick bank is grey underneath; all one grey low over the land.
      const bank = mix(1.24, 0.74, deck.y);
      out.assign(
        mix(
          out,
          overcast.rgb
            .mul(max(dir.y, 0).mul(0.5).add(0.5))
            .mul(deckClouds(dir as unknown as V3, time))
            .mul(mix(1, bank, smoothstep(0.03, 0.25, dir.y)))
            // (the thin cloud left in a gap is lit through)
            .mul(open.mul(0.7).add(1)),
          overcast.a.mul(float(1).sub(open)),
        ),
      );
    });
    out.mulAssign(num('skyGain'));
    // The fog layer over the dome (`SKY_FOG_LAYER`).
    const fog = vec4u('skyFog');
    If(fog.w.greaterThan(0), () => {
      const dy = max(dir.y, 1e-3);
      const below = fog.y
        .div(fog.z)
        .mul(exp(fog.z.mul(fog.x)))
        .div(dy);
      const tau = fog.x
        .greaterThan(0)
        .select(
          fog.y.mul(fog.x.div(dy).add(float(1).div(fog.z.mul(dy)))),
          dir.y.lessThanEqual(0).select(float(1e3), below),
        );
      out.assign(
        mix(
          out,
          vec('skyFogColor') as unknown as V3,
          float(1).sub(exp(tau.negate())),
        ),
      );
    });
    return vec4(out, 1);
  });

  const m = new NodeMaterial();
  m.side = BackSide;
  m.depthWrite = false;
  m.fog = false;
  // At the far plane: every pixel something covers is skipped.
  m.vertexNode = Fn(() => {
    const p = vec4(modelViewProjection as unknown as V4).toVar();
    p.z.assign(p.w);
    return p;
  })();
  m.fragmentNode = color();
  return m;
}
