import {
  AddEquation,
  Color,
  CustomBlending,
  DepthTexture,
  HalfFloatType,
  OneFactor,
  OneMinusSrcAlphaFactor,
  SrcAlphaFactor,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  WebGPUCoordinateSystem,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type DirectionalLight,
  type Texture,
  type ToneMapping,
  UnsignedByteType,
} from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import {
  atan,
  clamp,
  dot,
  float,
  floatBitsToUint,
  floor,
  Fn,
  fract,
  If,
  ivec2,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  screenUV,
  sin,
  cos,
  smoothstep,
  sqrt,
  sRGBTransferEOTF,
  sRGBTransferOETF,
  toneMapping,
  toneMappingExposure,
  vec2,
  vec3,
  vec4,
  abs,
} from 'three/tsl';
import {
  AO,
  AO_INTENSITY,
  BLOOM_CAP,
  DAY_MIPS,
  gcd,
  NIGHT_CAP,
  NIGHT_KNEE,
  NIGHT_RADIUS,
  NIGHT_STRENGTH,
  NIGHT_THRESHOLD,
  PHOTO_FILTERS,
  PHOTO_TAPS,
  photoLens,
  type PostEffects,
  type PostFxOptions,
  type Shutter,
} from '../post-fx';
import { TAPS as DOF_TAPS } from '../depth-of-field';
import type { MotionSpin } from '../motion-blur';
import { worldUniforms } from '../world-shading';
import { gradientNoise } from '../../../../shared/gpu/hooks';
import { canCompute, compiling } from '../../../../shared/gpu/renderer';
import { own, ScreenPass } from './pass';
import { upscaled } from './upscale';
import { LIGHT, SCREEN, screenFormat } from './output';
import { AmbientOcclusion, DepthView } from './post-ao';
import { mirrors as mirrorKept, WetMirror } from './wet-mirror';
import { wetStage } from './wet';
import { GpuMotionBlur, mapFor } from './post-motion';
import { RealPasses } from './post-real';
import type { F, V2, V3 } from './world';

/**
 * High quality post effects, WebGPU side of engine/post-fx.ts (which has the why of each effect): the scene is drawn in
 * its own light, and by day the first pass turns it into the same estimate of the finished picture the WebGL effects
 * work on, so both renderers bloom and blur alike. What was a pass of its own there and needs no neighbours is folded
 * into the first pass (tone, occlusion) or the last one (bloom, lens drops, photo filter, the screen's encoding).
 */

const brightest = (c: V3): F => max(c.r, max(c.g, c.b)) as unknown as F;
const LUMA = vec3(0.2126, 0.7152, 0.0722);

/** Is every channel a number? (By its bits: a shader compiler may drop a comparison only NaN fails.) */
const finite = (c: V3) => {
  const ok = (x: unknown) =>
    (floatBitsToUint(x as F) as unknown as { bitAnd(n: number): F })
      .bitAnd(0x7f800000)
      .notEqual(0x7f800000);
  return ok(c.r).and(ok(c.g)).and(ok(c.b));
};

/** The finished picture (linear, 0..1) as light: c / (1 - max), undone exactly by the last pass. */
const estimate = (l: V3): V3 =>
  l.div(float(1).sub(min(brightest(l), 0.999))) as unknown as V3;

const NIGHT_KERNELS = [6, 10, 14, 18, 22];
const NIGHT_FACTORS = [1, 0.8, 0.6, 0.4, 0.2];

const target = (): WebGLRenderTarget =>
  new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });

/** Added onto what the target holds. */
function add(p: ScreenPass): ScreenPass {
  const m = p.material;
  m.blendEquation = AddEquation;
  m.blendSrc = m.blendSrcAlpha = OneFactor;
  m.blendDst = m.blendDstAlpha = OneFactor;
  return p;
}
/** Laid over it by its alpha. */
function over(p: ScreenPass): ScreenPass {
  const m = p.material;
  m.blendEquation = AddEquation;
  m.blendSrc = SrcAlphaFactor;
  m.blendDst = OneMinusSrcAlphaFactor;
  return p;
}

/** On the road a few objects may join late; more missing at once than this shows. */
const MISSING = 8;

export class GpuPostFx implements PostEffects {
  dt = 1 / 60;
  readonly opts: PostFxOptions;
  private readonly r: WebGPURenderer;
  private readonly scene: WebGLRenderTarget;
  private a = target();
  private b = target();
  private readonly mips: WebGLRenderTarget[] = [];
  /** Night glow: the bright parts at half size, and each level blurred across and then down. */
  private readonly bright = target();
  private readonly across: WebGLRenderTarget[] = [];
  private readonly glow: WebGLRenderTarget[] = [];
  private shutterMean?: WebGLRenderTarget;
  private readonly shutter = { done: 0, total: 0, stride: 1 };
  private scale = 1;
  /** The effects work on the estimate of the finished picture; else (night, `?raw=1`) on the scene's light. */
  private readonly display: boolean;
  private readonly night: boolean;
  /** `?raw=1` by day. */
  private readonly raw: boolean;
  /** The WebGPU realism effects, with their flags on (post-real.ts). */
  private real?: RealPasses;
  private sun: DirectionalLight | null = null;
  /** Drawn after the effects, over the finished picture (the sun's glare, `?raw=1`). */
  overlay: Object3D | null = null;
  private readonly view: DepthView;
  private readonly occlusion: AmbientOcclusion;
  private motion?: GpuMotionBlur;
  /** Rain: each frame kept for the next one's puddles. */
  private readonly mirror: WetMirror | null;
  private readonly carAt = new Vector3();
  private rigid: Object3D | null = null;
  private spin: MotionSpin | null = null;
  private warmed = false;
  private tone: ToneMapping;
  private debugMotion = false;

  private readonly u = {
    /** Pixels of the scene target the scene fills (render scale), and the picture's size. */
    drawn: own(new Vector2(1, 1)),
    size: own(new Vector2(1, 1)),
    ao: own(0),
    weight: own(1),
    /** Shutter images are averaged as linear pictures: no estimate yet. */
    linear: own(0),
    opacity: own(1),
    day: own(0),
    night: own(0),
    time: own(0),
    drops: own(0),
    dropSpeed: own(0),
    focus: own(8),
    lens: own(0),
    maxPx: own(24),
    exposure: own(1),
    tint: own(new Vector3(1, 1, 1)),
    /** Saturation, contrast, fade, vignette of the photo filter, and how much of it. */
    sat: own(1),
    contrast: own(0),
    fade: own(0),
    vignette: own(0),
    look: own(0),
    sharpen: own(0),
  };
  /** One texel of the picture and of each bloom level, and of each level of the night glow. */
  private readonly texel = Array.from({ length: DAY_MIPS + 1 }, () =>
    own(new Vector2()),
  );
  private readonly glowTexel = NIGHT_KERNELS.map(() => own(new Vector2()));
  /** Textures that change from frame to frame. */
  private readonly from = mapFor(this.a.texture);
  private readonly mean = mapFor(this.a.texture);
  private readonly kept: ReturnType<typeof mapFor>;
  private passes: ReturnType<GpuPostFx['build']>;

  constructor(
    renderer: unknown,
    private readonly world: Scene,
    private readonly camera: PerspectiveCamera,
    antialias: boolean,
    opts: Partial<PostFxOptions> = {},
  ) {
    this.r = renderer as WebGPURenderer;
    this.opts = {
      night: 0,
      day: 0,
      ao: false,
      drops: 0,
      dropSpeed: 0,
      photo: null,
      motion: 0,
      wetMirror: true,
      ...opts,
    };
    this.night = this.opts.night > 0;
    this.raw = !this.night && (this.opts.real?.raw ?? 0) > 0;
    this.display = !this.night && !this.raw;
    this.tone = this.r.toneMapping;
    const depthTexture = new DepthTexture(1, 1);
    this.scene = new WebGLRenderTarget(1, 1, {
      type: this.display ? UnsignedByteType : HalfFloatType,
      // (over time every pixel gets its samples: `RealPasses.jitter`)
      samples:
        antialias && !((this.opts.real?.taa ?? 0) > 0 && canCompute(this.r))
          ? 4
          : 0,
      depthTexture,
    });
    if (this.display) {
      this.scene.texture.name = SCREEN;
      this.scene.texture.internalFormat = screenFormat(this.r) as never;
    } else this.scene.texture.name = LIGHT;
    this.view = new DepthView(depthTexture);
    this.occlusion = new AmbientOcclusion(this.view, AO);
    for (let i = 0; i < DAY_MIPS; i++) this.mips.push(target());
    for (let i = 0; i < NIGHT_KERNELS.length; i++) {
      this.across.push(target());
      this.glow.push(target());
    }
    this.real = this.makeReal();
    this.passes = this.build();
    const kept = mapFor(this.a.texture);
    this.kept = kept;
    this.mirror =
      wetStage() && !mirrorKept()
        ? new WetMirror(
            this.r,
            (uv) => kept.sample(uv).level(0).rgb as unknown as V3,
            (uv) => this.view.distance(this.view.raw(this.view.texel(uv))),
            this.display,
          )
        : null;
    this.r.domElement.addEventListener('resized', this.onResize);
    this.resize();
  }

  /** What the screen shows of scene light: tone mapped and graded, linear. */
  private shown(c: V3): V3 {
    return clamp(
      (
        toneMapping(this.tone, toneMappingExposure, c as never) as unknown as {
          rgb: V3;
        }
      ).rgb,
      0,
      1,
    ) as unknown as V3;
  }

  private makeReal(): RealPasses | undefined {
    const fx = this.opts.real;
    if (!fx || !canCompute(this.r) || !Object.values(fx).some((v) => v > 0))
      return undefined;
    const real = new RealPasses(fx, {
      view: this.view,
      scene: this.scene.texture,
      encoded: this.display,
      picture: this.a.texture,
      estimate: this.display,
      night: this.night,
    });
    if (this.sun) real.setSun(this.sun);
    real.setRigid(this.rigid, this.spin);
    return real;
  }

  private build() {
    const { u } = this;
    const scene = mapFor(this.scene.texture);
    const ao = mapFor(this.occlusion.texture);
    const occluded = (uv: unknown) =>
      mix(1, ao.sample(uv).level(0).r, u.ao) as unknown as F;

    const sharp = () =>
      upscaled(
        this.scene.texture,
        screenUV as unknown as V2,
        u.drawn as unknown as V2,
      );

    // (with anti-aliasing over time the picture stays at the size it is drawn: `resolve` makes the whole one of it)
    const small = !!this.real?.temporal;
    const first = Fn(() => {
      const uv = small
        ? screenUV
        : min(screenUV.mul(u.drawn), u.drawn.sub(0.5)).div(u.size);
      const c = scene.sample(uv).level(0).rgb.toVar();
      if (this.display && !small)
        If(u.drawn.x.lessThan(u.size.x), () => {
          c.assign(sharp());
        });
      // A NaN or infinite pixel would be blurred into a black square: it takes the mean of its finite neighbours.
      If(finite(c as unknown as V3).not(), () => {
        const p = uv.mul(u.size).toVar();
        const sum = vec3(0).toVar();
        const n = float(0).toVar();
        for (const [x, y] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const s = scene
            .load(ivec2(clamp(p.add(vec2(x, y)), vec2(0), u.size.sub(1))))
            .rgb.toVar();
          If(finite(s as unknown as V3), () => {
            sum.addAssign(s);
            n.addAssign(1);
          });
        }
        c.assign(sum.div(max(n, 1)));
      });
      c.assign(clamp(c, 0, this.display ? 1e4 : 2000));
      if (this.display) {
        c.assign(sRGBTransferEOTF(clamp(c, 0, 1)) as unknown as V3);
        If(u.linear.lessThan(0.5), () => {
          c.assign(estimate(c as unknown as V3));
        });
      }
      const whole = small ? screenUV.mul(u.size).div(u.drawn) : screenUV;
      const lit = c.mul(occluded(whole)) as unknown as V3;
      return vec4(
        (
          (this.real?.composite(lit, whole as unknown as V2) ??
            lit) as unknown as typeof c
        ).mul(u.weight),
        // (below 0 = rain: `markFresh`)
        small ? min(scene.sample(uv).level(0).a, 1) : 1,
      );
    })();

    const down = this.mips.map((_, i) => {
      const src = i === 0 ? this.from : mapFor(this.mips[i - 1].texture);
      const px = this.texel[i];
      const s = (x: number, y: number): V3 => {
        const c = src
          .sample(screenUV.add(px.mul(vec2(x, y))))
          .level(0)
          .rgb.toVar();
        // First level: the brightest pixels (the sun, a glint) are capped so they spread as a glow, not a flood.
        return (i === 0
          ? c.mul(
              min(float(BLOOM_CAP).div(max(brightest(c as never), 1e-4)), 1),
            )
          : c
        ).toVar() as unknown as V3;
      };
      const group = (p: V3, q: V3, r: V3, t: V3, k: number) => {
        const m = p.add(q).add(r).add(t).mul(0.25).toVar();
        const w = i === 0 ? float(k).div(dot(m, LUMA).add(1)) : float(k);
        return vec4(m.mul(w), w);
      };
      return new ScreenPass(
        `bloom down ${i}`,
        Fn(() => {
          const [a, b, c] = [s(-2, 2), s(0, 2), s(2, 2)];
          const [d, e, f] = [s(-2, 0), s(0, 0), s(2, 0)];
          const [g, h, k] = [s(-2, -2), s(0, -2), s(2, -2)];
          const o = group(s(-1, 1), s(1, 1), s(-1, -1), s(1, -1), 0.5)
            .add(group(a, b, d, e, 0.125))
            .add(group(b, c, e, f, 0.125))
            .add(group(d, e, g, h, 0.125))
            .add(group(e, f, h, k, 0.125))
            .toVar();
          return vec4(o.rgb.div(o.w), 1);
        })(),
      );
    });
    // Each level's 3 x 3 tent, added onto the next larger one.
    const up = this.mips.slice(1).map((m, i) => {
      const src = mapFor(m.texture);
      const p = new ScreenPass(
        `bloom up ${i}`,
        Fn(() => {
          const sum = vec3(0).toVar();
          for (let y = -1; y <= 1; y++)
            for (let x = -1; x <= 1; x++)
              sum.addAssign(
                src
                  .sample(screenUV.add(this.texel[i + 2].mul(vec2(x, y))))
                  .level(0)
                  .rgb.mul((x ? 1 : 2) * (y ? 1 : 2)),
              );
          return vec4(sum.div(16), 1);
        })(),
        CustomBlending,
      );
      add(p);
      return p;
    });

    const bright = new ScreenPass(
      'night glow bright',
      Fn(() => {
        const c = this.from.sample(screenUV).level(0).rgb.toVar();
        const k = smoothstep(
          NIGHT_THRESHOLD,
          NIGHT_THRESHOLD + NIGHT_KNEE,
          dot(c, LUMA),
        );
        return vec4(
          c
            .mul(min(float(NIGHT_CAP).div(max(brightest(c as never), 1e-4)), 1))
            .mul(k),
          1,
        );
      })(),
    );
    const blurs = NIGHT_KERNELS.map((radius, i) => {
      const sigma = radius / 3;
      const g = Array.from({ length: radius + 1 }, (_, k) =>
        k < radius
          ? (0.39894 * Math.exp((-0.5 * k * k) / (sigma * sigma))) / sigma
          : 0,
      );
      const blur = (from: Texture, x: number, y: number) => {
        const src = mapFor(from);
        return new ScreenPass(
          `night glow ${i} ${x ? 'across' : 'down'}`,
          Fn(() => {
            const px = this.glowTexel[i].mul(vec2(x, y)).toVar();
            const at = (o: number) =>
              src.sample(screenUV.add(px.mul(o))).level(0).rgb;
            const sum = at(0).mul(g[0]).toVar();
            // (two texels a sample, between them)
            for (let k = 1; k < radius; k += 2) {
              const w = g[k] + g[k + 1];
              const o = (k * g[k] + (k + 1) * g[k + 1]) / w;
              sum.addAssign(at(o).add(at(-o)).mul(w));
            }
            return vec4(sum, 1);
          })(),
        );
      };
      return [
        blur((i === 0 ? this.bright : this.glow[i - 1]).texture, 1, 0),
        blur(this.across[i].texture, 0, 1),
      ];
    });

    return {
      /** A lower render scale and nothing else: straight to the canvas. */
      scaled: new ScreenPass('post scaled', Fn(() => vec4(sharp(), 1))()),
      first: new ScreenPass('post first', first),
      firstAdd: add(new ScreenPass('post first add', first, CustomBlending)),
      blend: over(
        new ScreenPass(
          'shutter blend',
          vec4(this.mean.sample(screenUV).level(0).rgb, u.opacity),
          CustomBlending,
        ),
      ),
      shutterOut: new ScreenPass(
        'shutter out',
        Fn(() => {
          const c = this.mean.sample(screenUV).level(0).rgb.toVar();
          if (this.display) c.assign(estimate(clamp(c, 0, 1) as unknown as V3));
          return vec4(c.mul(occluded(screenUV)), 1);
        })(),
      ),
      lens: this.lensPass(),
      down,
      up,
      bright,
      blurs,
      last: this.lastPass(),
    };
  }

  /** Photo mode: thin-lens depth of field and exposure (engine/post-fx.ts PHOTO). */
  private lensPass(): ScreenPass {
    const { u, view } = this;
    const coc = (z: F): F =>
      min(
        u.maxPx,
        abs(z.sub(u.focus)).mul(u.lens).div(max(z, 1e-3)),
      ) as unknown as F;
    const far = (uv: V2): F => view.distance(view.raw(view.texel(uv)));
    return new ScreenPass(
      'photo lens',
      Fn(() => {
        const uv = screenUV.toVar() as unknown as V2;
        const sum = this.from.sample(uv).level(0).rgb.toVar();
        const n = float(1).toVar();
        const z0 = far(uv).toVar();
        const r0 = coc(z0 as unknown as F).toVar();
        If(r0.greaterThan(0.5), () => {
          const turn = gradientNoise()
            .mul(2 * Math.PI)
            .toVar();
          Loop(PHOTO_TAPS, ({ i }) => {
            const rad = sqrt(float(i).add(0.5).div(PHOTO_TAPS)).mul(r0).toVar();
            const a = float(i).mul(2.39996).add(turn).toVar();
            const at = uv
              .add(vec2(cos(a), sin(a)).mul(rad).div(u.size))
              .toVar() as unknown as V2;
            const z = far(at).toVar();
            const w = z
              .greaterThanEqual(z0.sub(0.3))
              .select(1, smoothstep(rad.mul(0.5), rad, coc(z as unknown as F)))
              .toVar();
            sum.addAssign(this.from.sample(at).level(0).rgb.mul(w));
            n.addAssign(w);
          });
        });
        return vec4(sum.div(n).mul(u.exposure), 1);
      })(),
    );
  }

  /** Bloom, the drops on the lens, the tone (night), the photo filter and the screen's encoding. */
  private lastPass(): ScreenPass {
    const { u } = this;
    const day = mapFor(this.mips[0].texture);
    const glow = this.glow.map((t) => mapFor(t.texture));
    const picture = (uv: unknown): V3 => {
      const c = this.from.sample(uv).level(0).rgb.toVar();
      if (this.real?.temporal) {
        // A little of the edge back that the blend over frames took.
        If(u.sharpen.greaterThan(0), () => {
          const px = vec2(1, 1).div(u.size);
          const lo = vec3(c).toVar();
          const hi = vec3(c).toVar();
          const sum = vec3(0).toVar();
          for (const [x, y] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const s = this.from
              .sample(vec2(uv as V2).add(px.mul(vec2(x, y))))
              .level(0)
              .rgb.toVar();
            lo.assign(min(lo, s));
            hi.assign(max(hi, s));
            sum.addAssign(s);
          }
          c.assign(clamp(c.add(c.mul(4).sub(sum).mul(u.sharpen)), lo, hi));
        });
      }
      if (!this.night) {
        If(u.day.greaterThan(0), () => {
          c.assign(mix(c, day.sample(uv).level(0).rgb.div(DAY_MIPS), u.day));
        });
      } else {
        If(u.night.greaterThan(0), () => {
          const sum = vec3(0).toVar();
          glow.forEach((g, i) => {
            const f = NIGHT_FACTORS[i];
            sum.addAssign(
              g
                .sample(uv)
                .level(0)
                .rgb.mul(f + (1.2 - 2 * f) * NIGHT_RADIUS),
            );
          });
          c.addAssign(sum.mul(u.night.mul(3)));
        });
      }
      if (this.real) {
        const up = this.real.lift(c as unknown as V3, uv as V2).toVar();
        c.mulAssign(this.real.gain().mul(up));
      }
      return c as unknown as V3;
    };
    const hash = (p: V2) =>
      fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
    // (y runs up here: a drop runs down)
    const drop = Fn(([uv, cells, seed, size]: [V2, F, F, F]) => {
      const aspect = u.size.x.div(u.size.y);
      const p = uv.mul(vec2(cells.mul(aspect), cells)).toVar();
      const id = floor(p).toVar();
      const f = fract(p).sub(0.5);
      const r1 = hash(id.add(seed) as unknown as V2).toVar();
      const r2 = hash(id.add(seed).add(7.31) as unknown as V2).toVar();
      const r3 = hash(id.add(seed).add(3.17) as unknown as V2).toVar();
      const out = vec3(0).toVar();
      If(r3.lessThanEqual(u.drops), () => {
        const t = fract(u.time.div(r2.mul(4).add(2.5)).add(r1)).toVar();
        const flow = mix(
          vec2(0, -0.25),
          normalize(uv.sub(0.5).add(1e-4)).mul(0.5),
          u.dropSpeed,
        );
        const c = vec2(r1, r2)
          .sub(0.5)
          .mul(0.3)
          .add(
            flow.mul(smoothstep(0.2, 1, t)).mul(u.dropSpeed.mul(0.3).add(0.2)),
          );
        const rad = size.mul(r3.div(max(u.drops, 1e-3)).mul(0.4).add(0.6));
        const d = f.sub(c).div(rad).toVar();
        d.y.mulAssign(smoothstep(0.3, 1, t).mul(0.6).add(1));
        // No drop is a circle: a few slow waves round its edge, its own.
        const a = atan(d.y, d.x.add(1e-5)).toVar();
        d.mulAssign(
          sin(a.mul(2).add(r1.mul(6.3)))
            .mul(0.17)
            .add(sin(a.mul(3).add(r2.mul(19))).mul(0.1))
            .add(sin(a.mul(5).add(r1.mul(31))).mul(0.05))
            .add(1),
        );
        const fade = smoothstep(0, 0.04, t).mul(
          float(1).sub(smoothstep(0.6, 1, t)),
        );
        out.assign(
          vec3(
            d,
            float(1)
              .sub(smoothstep(0.7, 1, length(d)))
              .mul(fade),
          ),
        );
      });
      return out;
    }) as unknown as (uv: unknown, c: number, s: number, r: number) => V3;

    return new ScreenPass(
      'post last',
      Fn(() => {
        const uv = screenUV.toVar();
        const c = picture(uv).toVar();
        If(u.drops.greaterThan(0), () => {
          const up = vec2(uv.x, float(1).sub(uv.y)).toVar();
          const big = drop(up, 7, 0, 0.2).toVar();
          const small = drop(up, 19, 13.7, 0.22).toVar();
          const d = vec3(
            big.z.greaterThanEqual(small.z).select(big, small),
          ).toVar();
          If(d.z.greaterThan(0), () => {
            const l = length(d.xy).toVar();
            // A water lens: the view behind it flipped and squeezed; only its upper edge is darker (no even ring: a bubble
            // has one).
            const o = d.xy
              .mul(vec2(u.size.y.div(u.size.x), -1))
              .mul(big.z.greaterThanEqual(small.z).select(float(0.05), 0.02))
              .toVar();
            const r = picture(clamp(uv.sub(o), 0.002, 0.998))
              .mul(
                float(1).sub(
                  smoothstep(0.45, 1, l)
                    .mul(clamp(d.y.div(max(l, 1e-3)).add(0.3), 0, 1))
                    .mul(0.28),
                ),
              )
              .toVar();
            // The light above the view caught at the top of the drop: dark at night. (Light is still to be exposed.)
            const e = this.display
              ? float(1)
              : max(toneMappingExposure as unknown as F, 1e-3);
            const sky = picture(
              vec2(uv.x.sub(o.x), max(uv.y.sub(o.y).sub(0.3), 0.03)),
            );
            r.addAssign(
              float(1)
                .sub(smoothstep(0, 0.35, length(d.xy.sub(vec2(-0.25, 0.45)))))
                .mul(
                  min(dot(sky, LUMA).mul(e), 0.4).mul(0.3).add(0.004).div(e),
                ),
            );
            c.assign(mix(c, r, d.z.mul(0.85)));
          });
        });
        if (this.display) {
          const h = max(c, 0).toVar();
          c.assign(min(h.div(brightest(h as unknown as V3).add(1)), 1));
        } else c.assign(this.shown(c as unknown as V3));
        c.assign(sRGBTransferOETF(c) as unknown as V3);
        If(u.look.greaterThan(0), () => {
          const c0 = clamp(c, 0, 1).toVar();
          const p = mix(vec3(dot(c0, LUMA)), c0, u.sat).toVar();
          p.assign(clamp(p.mul(u.tint), 0, 1));
          p.assign(mix(p, p.mul(p).mul(float(3).sub(p.mul(2))), u.contrast));
          p.assign(mix(p, p.mul(0.84).add(0.1), u.fade));
          const a = vec2(u.size.x.div(u.size.y), 1).toVar();
          const far = length(uv.sub(0.5).mul(a)).div(length(a.mul(0.5)));
          p.mulAssign(float(1).sub(u.vignette.mul(smoothstep(0.3, 1.05, far))));
          c.assign(mix(c0, p, u.look));
        });
        return vec4(c, 1);
      })(),
    );
  }

  // --- the game's side (engine/post-fx.ts PostFx) ---------------------------------------------

  get sceneTarget(): WebGLRenderTarget | null {
    return this.active ? this.scene : null;
  }

  /** By day the target draws with the canvas's shaders (`shareScreen`): a lower scale needs no effect on. */
  get scalesAlone(): boolean {
    return this.display;
  }

  /** An effect is on: the scene is drawn into the post target whatever the render scale. */
  get effects(): boolean {
    const o = this.opts;
    return (
      o.night > 0 ||
      o.day > 0 ||
      o.ao ||
      o.drops > 0 ||
      !!o.photo ||
      o.motion > 0 ||
      !!this.real
    );
  }

  get active(): boolean {
    return this.effects || this.scale < 1;
  }

  setScale(scale: number): void {
    this.scale = scale;
    this.applyScale();
  }

  private applyScale(): void {
    const t = this.scene;
    const w = Math.max(1, Math.round(t.width * this.scale));
    const h = Math.max(1, Math.round(t.height * this.scale));
    t.viewport.set(0, 0, w, h);
    t.scissor.set(0, 0, w, h);
    t.scissorTest = this.scale < 1;
    this.u.drawn.value.set(w, h);
  }

  set(o: Partial<PostFxOptions>): void {
    Object.assign(this.opts, o);
    // (without effects no frame is kept, and an old one must not stay in the puddles)
    if (!this.effects) this.mirror?.aim(false, null);
  }

  private readonly onResize = (): void => this.resize();
  private readonly clearColor = new Color();

  private resize(): void {
    const { x, y } = this.r.getDrawingBufferSize(new Vector2() as never);
    const w = Math.max(1, x);
    const h = Math.max(1, y);
    this.u.size.value.set(w, h);
    for (const t of [this.scene, this.a, this.b]) t.setSize(w, h);
    this.real?.setSize(w, h);
    this.shutterMean?.setSize(w, h);
    this.shutter.done = 0;
    this.motion?.setSize(w, h);
    this.occlusion.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    let [mw, mh] = [w, h];
    this.texel[0].value.set(1 / w, 1 / h);
    this.mips.forEach((m, i) => {
      mw = Math.max(1, mw >> 1);
      mh = Math.max(1, mh >> 1);
      m.setSize(mw, mh);
      this.texel[i + 1].value.set(1 / mw, 1 / mh);
    });
    // (the night glow only at night: full buffers of nothing by day)
    [mw, mh] = this.night ? [Math.round(w / 2), Math.round(h / 2)] : [1, 1];
    this.bright.setSize(mw, mh);
    this.glow.forEach((g, i) => {
      g.setSize(mw, mh);
      this.across[i].setSize(mw, mh);
      this.glowTexel[i].value.set(1 / mw, 1 / mh);
      mw = Math.max(1, Math.round(mw / 2));
      mh = Math.max(1, Math.round(mh / 2));
    });
    this.applyScale();
  }

  setMotionRigid(rigid: Object3D | null, spin: MotionSpin | null = null): void {
    this.rigid = rigid;
    this.spin = spin;
    this.motion?.setRigid(rigid, spin);
    this.real?.setRigid(rigid, spin);
  }

  setSun(sun: DirectionalLight): void {
    this.sun = sun;
    this.real?.setSun(sun);
  }

  motionDebug(on: boolean): void {
    this.debugMotion = on;
  }

  private swap(): void {
    [this.a, this.b] = [this.b, this.a];
  }

  private drawScene(autoClear: boolean): void {
    const { r } = this;
    this.real?.cast(r);
    r.autoClear = autoClear;
    r.setRenderTarget(this.scene as never);
    r.render(this.world, this.camera);
    r.autoClear = false;
  }

  /** Photo mode motion blur: this frame's share of the shutter's images into the running mean (`PostFx.renderShutter`). */
  private renderShutter(sh: Shutter, autoClear: boolean): void {
    const { r, u, passes: p } = this;
    const st = this.shutter;
    const per = Math.max(1, Math.min(sh.perFrame, sh.samples));
    const total = Math.ceil(sh.samples / per) * per;
    if (!this.shutterMean) {
      this.shutterMean = target();
      this.shutterMean.setSize(this.a.width, this.a.height);
      st.done = 0;
    }
    if (sh.restart || total !== st.total) {
      st.done = 0;
      st.total = total;
      st.stride = Math.max(1, Math.round(total * 0.618));
      while (gcd(st.stride, total) > 1) st.stride++;
    }
    if (st.done >= total) return;
    const alpha = r.getClearAlpha();
    r.getClearColor(this.clearColor as never);
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.b as never);
    r.clear();
    r.setClearColor(this.clearColor, alpha);
    u.weight.value = 1 / per;
    u.linear.value = 1;
    u.ao.value = 0;
    const mid = total >> 1;
    for (let i = 0; i < per; i++) {
      const k = (mid + (st.done + i + 1) * st.stride) % total;
      sh.pose((k + 0.5) / total - 0.5);
      // (each image at another part of the pixel: their mean has smooth edges on what stands still too)
      this.real?.jitter(this.camera, u.drawn.value);
      this.drawScene(autoClear);
      this.real?.still(this.camera);
      p.firstAdd.render(r, this.b);
    }
    u.weight.value = 1;
    u.linear.value = 0;
    st.done += per;
    this.mean.value = this.b.texture;
    u.opacity.value = per / st.done;
    p.blend.render(r, this.shutterMean);
  }

  get shutterProgress(): number {
    const st = this.shutter;
    return st.total > 0 ? Math.min(1, st.done / st.total) : 1;
  }

  get settled(): boolean {
    return this.real?.settled ?? true;
  }

  releaseShutter(): void {
    this.shutterMean?.dispose();
    this.shutterMean = undefined;
    this.shutter.done = 0;
  }

  render(shutter?: Shutter): boolean {
    const { r, u, opts: o } = this;
    if (r.toneMapping !== this.tone) {
      this.tone = r.toneMapping;
      this.disposePasses();
      this.passes = this.build();
    }
    const p = this.passes;
    const autoClear = r.autoClear;
    const many = !!shutter && shutter.samples > 1;
    const car = this.rigid?.getWorldPosition(this.carAt) ?? null;
    const mirrors = !!o.wetMirror && this.effects;
    this.mirror?.aim(mirrors, car);
    const real = this.real;
    // (the glare is made as screen brightness: into light it would be tone mapped to a grey smudge)
    const glare = this.raw && this.overlay?.visible ? this.overlay : null;
    if (glare) glare.visible = false;
    if (many) this.renderShutter(shutter, autoClear);
    else {
      real?.jitter(this.camera, u.drawn.value);
      this.drawScene(autoClear);
      real?.still(this.camera);
    }
    if (glare) glare.visible = true;
    // (a finished shutter draws no scene: the passes below still add to each other)
    r.autoClear = false;
    // The first pictures after the effects come on (photo mode, an option): each shader compiles again for their target.
    // The last whole picture stays up until they are in, and a shutter starts over.
    if (compiling() > (o.photo ? 0 : MISSING)) {
      this.shutter.done = 0;
      r.autoClear = autoClear;
      r.setRenderTarget(null);
      return false;
    }
    if (this.scalesAlone && !this.effects && !many) {
      p.scaled.render(r, null);
      r.autoClear = autoClear;
      return true;
    }
    const { x: dw, y: dh } = u.drawn.value;
    this.view.update(this.camera, dw, dh);
    if (o.ao) this.occlusion.render(r);
    u.ao.value = o.ao ? AO_INTENSITY : 0;
    real?.light(r, this.camera, !many);
    if (many) {
      this.mean.value = this.shutterMean!.texture;
      p.shutterOut.render(r, this.a);
    } else if (real?.temporal) {
      this.a.viewport.set(0, 0, dw, dh);
      p.first.render(r, this.a);
      this.a.viewport.set(0, 0, this.a.width, this.a.height);
    } else p.first.render(r, this.a);

    const { photo } = o;
    let src: Texture = this.a.texture;
    if (real?.temporal && !many)
      src = real.resolve(r, src, this.camera, u.drawn.value, this.dt);
    else real?.reset();
    // (before the drops and the bloom, at the picture's full size)
    if (mirrors && this.mirror && !many) {
      this.kept.value = src;
      this.mirror.keep(this.camera, car);
    }
    u.sharpen.value = real?.temporal && !many ? 0.25 : 0;
    if (o.motion > 0 && !photo) {
      if (!this.motion) {
        this.motion = new GpuMotionBlur(
          this.scene.depthTexture!,
          this.a.texture,
          this.display,
          (r.coordinateSystem as number) === WebGPUCoordinateSystem,
          this.rigid,
          this.spin,
        );
        this.motion.setSize(this.a.width, this.a.height);
      }
      this.motion.debug = this.debugMotion;
      if (
        this.motion.render(
          r,
          src,
          this.b,
          this.camera,
          u.drawn.value,
          o.motion,
          this.dt,
          !this.warmed,
        )
      ) {
        this.swap();
        src = this.a.texture;
      }
      this.warmed = true;
    } else this.motion?.reset();

    this.from.value = src;
    if (photo) {
      const h = this.a.height;
      u.focus.value = photo.focus;
      u.lens.value = photoLens(photo, h);
      // Largest blur: 2.5 % of the height (a long lens wide open).
      u.maxPx.value = 0.025 * h;
      u.exposure.value = 2 ** photo.ev;
      p.lens.render(r, this.b);
      this.swap();
      src = this.a.texture;
      this.from.value = src;
    }
    u.day.value = this.night ? 0 : o.day;
    if (u.day.value > 0) {
      p.down.forEach((q, i) => q.render(r, this.mips[i]));
      for (let i = p.up.length - 1; i >= 0; i--)
        p.up[i].render(r, this.mips[i]);
    }
    u.night.value = this.night ? NIGHT_STRENGTH * o.night * o.night : 0;
    if (u.night.value > 0) {
      p.bright.render(r, this.bright);
      p.blurs.forEach(([across, down], i) => {
        across.render(r, this.across[i]);
        down.render(r, this.glow[i]);
      });
    }
    u.time.value = worldUniforms.wsTime.value;
    u.drops.value = photo ? 0 : o.drops;
    u.dropSpeed.value = o.dropSpeed;
    const look = photo && photo.filter !== 'none' ? photo.filterStrength : 0;
    u.look.value = look;
    if (look > 0) {
      const f = PHOTO_FILTERS[photo!.filter];
      u.tint.value.fromArray(f.tint as number[]);
      u.sat.value = f.sat;
      u.contrast.value = f.contrast;
      u.fade.value = f.fade;
      u.vignette.value = f.vignette;
    }
    real?.balance(r, src);
    real?.expose(r, src, this.dt);
    if (glare) {
      p.last.renderUnder(r);
      r.render(glare as never, this.camera);
    } else p.last.render(r, null);
    r.autoClear = autoClear;
    return !shutter || this.shutter.done >= this.shutter.total;
  }

  private disposePasses(): void {
    for (const p of Object.values(this.passes).flat(2)) p.dispose();
  }

  dispose(): void {
    this.r.domElement.removeEventListener('resized', this.onResize);
    this.releaseShutter();
    this.disposePasses();
    this.real?.dispose();
    for (const t of [
      this.scene,
      this.a,
      this.b,
      this.bright,
      ...this.mips,
      ...this.across,
      ...this.glow,
    ])
      t.dispose();
    this.scene.depthTexture?.dispose();
    this.occlusion.dispose();
    this.motion?.dispose();
    this.mirror?.dispose();
  }
}

/** The menu's shallow depth of field (engine/depth-of-field.ts). */
export class GpuDepthOfField {
  private readonly target: WebGLRenderTarget;
  private readonly view: DepthView;
  private readonly size = new Vector2();
  private readonly u = {
    size: own(new Vector2(1, 1)),
    focus: own(8),
    range: own(0.4),
    aperture: own(20),
    maxPx: own(12),
  };
  private pass?: ScreenPass;
  private tone?: ToneMapping;

  constructor(
    private readonly renderer: unknown,
    msaa: boolean,
  ) {
    const depthTexture = new DepthTexture(1, 1);
    this.target = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      samples: msaa ? 4 : 0,
      depthTexture,
    });
    this.view = new DepthView(depthTexture);
  }

  private build(tone: ToneMapping): ScreenPass {
    const { u, view } = this;
    const src = mapFor(this.target.texture);
    const coc = (z: F): F =>
      min(
        u.maxPx,
        max(0, abs(float(1).sub(u.focus.div(z))).sub(u.range)).mul(u.aperture),
      ) as unknown as F;
    const far = (uv: V2): F => view.distance(view.raw(view.texel(uv)));
    return new ScreenPass(
      'depth of field',
      Fn(() => {
        const uv = screenUV.toVar() as unknown as V2;
        const sum = src.sample(uv).level(0).rgb.toVar();
        const n = float(1).toVar();
        const z0 = far(uv).toVar();
        const r0 = coc(z0 as unknown as F).toVar();
        If(r0.greaterThan(0.5), () => {
          Loop(DOF_TAPS, ({ i }) => {
            const rad = sqrt(float(i).add(0.5).div(DOF_TAPS)).mul(r0).toVar();
            const a = float(i).mul(2.39996).toVar();
            const at = uv
              .add(vec2(cos(a), sin(a)).mul(rad).div(u.size))
              .toVar() as unknown as V2;
            const z = far(at).toVar();
            // A nearer sample only counts if its own blur reaches this pixel (no halo of the sharp car).
            const w = z
              .greaterThanEqual(z0.sub(0.5))
              .select(1, smoothstep(rad.mul(0.5), rad, coc(z as unknown as F)))
              .toVar();
            sum.addAssign(src.sample(at).level(0).rgb.mul(w));
            n.addAssign(w);
          });
        });
        const c = (
          toneMapping(
            tone,
            toneMappingExposure,
            sum.div(n) as never,
          ) as unknown as { rgb: V3 }
        ).rgb;
        return vec4(sRGBTransferOETF(clamp(c, 0, 1)) as unknown as V3, 1);
      })(),
    );
  }

  render(
    scene: Scene,
    camera: PerspectiveCamera,
    focus: number,
    maxBlur = 0.011,
    range = 0.4,
  ): void {
    const r = this.renderer as WebGPURenderer;
    const { x: w, y: h } = r.getDrawingBufferSize(this.size as never);
    if (this.target.width !== w || this.target.height !== h)
      this.target.setSize(w, h);
    if (!this.pass || this.tone !== r.toneMapping) {
      this.pass?.dispose();
      this.pass = this.build((this.tone = r.toneMapping));
    }
    const { u } = this;
    u.size.value.set(w, h);
    u.focus.value = focus;
    u.range.value = range;
    u.maxPx.value = maxBlur * h;
    u.aperture.value = (maxBlur * h) / Math.max(0.1, (1 - range) * 0.55);
    r.setRenderTarget(this.target as never);
    r.render(scene, camera);
    this.view.update(camera, w, h);
    // (drawn as a scene: a later draw over the canvas keeps the picture)
    this.pass.renderUnder(r);
  }

  dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.pass?.dispose();
  }
}
