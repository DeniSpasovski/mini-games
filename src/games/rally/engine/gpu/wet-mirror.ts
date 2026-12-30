import {
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Vector3,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import {
  abs,
  Break,
  clamp,
  dot,
  float,
  Fn,
  fract,
  If,
  int,
  length,
  log2,
  Loop,
  max,
  min,
  mix,
  screenCoordinate,
  screenUV,
  smoothstep,
  sqrt,
  toneMappingExposure,
  uniform,
  uniformTexture,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { ACES_IN_INV, ACES_OUT_INV } from '../world-shading';
import { own, ScreenPass } from './pass';
import type { F, V2, V3, V4 } from './world';

/**
 * What water on the road mirrors (High): the last frame, kept small as light with each pixel's 1 / distance
 * (it runs straight over the screen, so it may be averaged). A puddle or a
 * wet road follows its mirrored ray through that picture while it is drawn, so the drops' rings, the film and the road's
 * own relief bend the reflection, and no pass over the whole screen has to find out where water stands. What the last
 * picture did not show (behind the camera, under the car) stays the plain sky of `wetPhysical`.
 */

/** The kept picture: the same size on every screen (a road's reflection is never sharp), so nothing is bound anew. */
const WIDTH = 960;
const HEIGHT = 540;
/** Steps along the mirrored ray, halvings of the one that hit, and how far the ray goes (m). */
const STEPS = 32;
const REFINE = 4;
const REACH = 160;
/** Brightest light kept: one lamp's core would sparkle in every ripple. */
const CAP = 24;

type Picture = {
  sample(uv: unknown): { level(l: unknown): V4 };
  value: Texture;
};

const target = (): WebGLRenderTarget => {
  const t = new WebGLRenderTarget(WIDTH, HEIGHT, {
    type: HalfFloatType,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  });
  t.texture.name = 'wet mirror';
  return t;
};

const u = {
  on: own(0),
  /** The last frame's camera: world to clip. */
  view: own(new Matrix4()),
  /** The car then and how far it has come since: its reflection keeps to its wheels. */
  car: own(new Vector3(0, -1e4, 0)),
  moved: own(new Vector3()),
};
let kept: WebGLRenderTarget | null = null;
/** The kept picture is in use: the materials built from now on read it. */
export const mirrors = (): boolean => kept !== null;
let picture: Picture | null = null;

const inside = (uv: V2) =>
  uv.x
    .greaterThan(0)
    .and(uv.x.lessThan(1))
    .and(uv.y.greaterThan(0))
    .and(uv.y.lessThan(1));

/**
 * The light that reaches `from` (world) along `dir`, as the last frame saw it: rgb, and in a how sure that is. `blur` =
 * the level of the picture a rough surface sees a far thing in. `soft` = a rough film: what the widening ray passes
 * adds up, so no pixel differs from the next one (a sharp hit flickers there from grain to grain).
 */
export const mirrored = (from: V3, dir: V3, blur: number, soft = false): V4 => {
  const map = picture!;
  const trace = Fn(() => {
    const out = vec4(0).toVar();
    If(u.on.greaterThan(0.5), () => {
      // Near the car the world is taken as it stood round the car then.
      const near = float(1).sub(
        smoothstep(5, 14, length(from.xz.sub(u.car.xz))),
      );
      const p = from.sub(u.moved.mul(near)).toVar();
      const a = vec4(u.view.mul(vec4(p, 1))).toVar();
      const d = vec4(u.view.mul(vec4(dir, 0))).toVar();
      // (a ray towards the camera ends just in front of it)
      const far = d.w
        .lessThan(0)
        .select(min(a.w.sub(0.3).div(d.w.negate()), REACH), float(REACH))
        .toVar();
      If(a.w.greaterThan(0.3).and(far.greaterThan(0.05)), () => {
        const b = a.add(d.mul(far)).toVar();
        const at = (k: F): V3 => {
          // Even steps over the screen: x / w and 1 / w run straight there.
          const w = mix(float(1).div(a.w), float(1).div(b.w), k);
          const xy = mix(a.xy.div(a.w), b.xy.div(b.w), k);
          return vec3(
            xy.mul(vec2(0.5, -0.5)).add(0.5),
            float(1).div(w),
          ) as unknown as V3;
        };
        // (a little smeared: the gaps between a crown's leaves would flicker)
        const depth = (uv: V2): F =>
          float(1).div(max(map.sample(uv).level(2.5).a, 1e-5)) as unknown as F;
        // What stands close to the water is sharp in it, what is far is smeared by the roughness.
        const level = (z: F) =>
          mix(blur, blur * 0.35, float(1).div(abs(z.sub(s.z)).mul(0.3).add(1)));
        const edge = (uv: V2) =>
          smoothstep(0, 0.06, min(uv.x, float(1).sub(uv.x))).mul(
            smoothstep(0, 0.2, uv.y).mul(
              smoothstep(0, 0.08, float(1).sub(uv.y)),
            ),
          );
        // The part of the way that is on the screen.
        const [s, e] = [at(float(0) as never), at(float(1) as never)];
        const way = e.xy.sub(s.xy).toVar();
        const room = max(
          mix(s.xy, float(1).sub(s.xy), way.step(0)).div(max(abs(way), 1e-5)),
          0,
        );
        const end = min(min(room.x, room.y), 1).toVar();
        const step = end.div(STEPS).toVar();
        if (soft) {
          // (as wide as the steps are apart, or the gaps between them show)
          const least = log2(
            max(length(way.mul(end).mul(vec2(WIDTH, HEIGHT))).div(STEPS), 1),
          )
            .sub(1.5)
            .toVar();
          const left = float(1).toVar();
          const sure = float(0).toVar();
          const sum = vec3(0).toVar();
          // Each pixel starts at its own place in the first step: from a common start, a thin thing overhead (the start arch)
          // is hit from one row of the road and missed from the next, and bands lie across it.
          const start = fract(
            fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(
              52.9829189,
            ),
          );
          const k = step.mul(start).toVar();
          const before = s.z.toVar();
          Loop(STEPS, () => {
            // (all of it seen: what lies further back is hidden)
            If(left.lessThan(0.02), () => {
              Break();
            });
            const q = at(k as unknown as F).toVar();
            const m = map
              .sample(q.xy)
              .level(max(level(q.z), least))
              .toVar();
            // 1 = the ray is at what is seen there, more = behind it. Thick things: a thin one between two steps would
            // leave a ghost of itself.
            const b = q.z.mul(m.a).toVar();
            const thick = max(q.z.div(before), 2.5).toVar();
            // (never what stands nearer than the road itself, or the car gets a rim of its own blur)
            const on = smoothstep(1, 1.03, b)
              .mul(float(1).sub(smoothstep(0.98, 1.03, s.z.mul(m.a))))
              .mul(float(1).sub(smoothstep(thick, thick.mul(1.4), b)))
              .mul(left)
              .toVar();
            const known = on.mul(edge(q.xy as unknown as V2)).toVar();
            sum.addAssign(m.rgb.mul(known));
            sure.addAssign(known);
            left.subAssign(on);
            before.assign(q.z);
            k.addAssign(step);
          });
          const q = at(end as unknown as F).toVar();
          const uv = q.xy as unknown as V2;
          const m = map
            .sample(uv)
            .level(max(float(blur), least))
            .toVar();
          const open = float(1)
            .sub(smoothstep(2.5, 3.5, q.z.mul(m.a)))
            .mul(edge(uv))
            .mul(left)
            .toVar();
          sum.addAssign(m.rgb.mul(open));
          sure.addAssign(open);
          out.assign(vec4(sum.div(max(sure, 1e-3)), sure));
          return;
        }
        const k = step.toVar();
        const hit = float(0).toVar();
        const before = s.z.toVar();
        Loop(STEPS, () => {
          const q = at(k as unknown as F).toVar();
          const behind = q.z.sub(depth(q.xy as unknown as V2)).toVar();
          // Behind what is seen there, and not further than this step went or the thing is thick.
          If(
            behind
              .greaterThan(q.z.mul(0.004).add(0.03))
              .and(
                behind.lessThan(
                  max(abs(q.z.sub(before)).mul(1.5), q.z.mul(0.3).add(0.4)),
                ),
              ),
            () => {
              hit.assign(1);
              Break();
            },
          );
          before.assign(q.z);
          k.addAssign(step);
        });
        If(hit.greaterThan(0.5), () => {
          const lo = max(k.sub(step), 0).toVar();
          const hi = k.toVar();
          Loop({ start: int(0), end: int(REFINE) }, () => {
            const m = lo.add(hi).mul(0.5).toVar();
            const q = at(m as unknown as F).toVar();
            const under = q.z.greaterThan(depth(q.xy as unknown as V2));
            hi.assign(under.select(m, hi));
            lo.assign(under.select(lo, m));
          });
          k.assign(hi);
        }).Else(() => {
          // Nothing in the way: the sky, where the ray leaves for it, or the leaves it went by.
          k.assign(1);
        });
        const q = at(k as unknown as F).toVar();
        const uv = q.xy as unknown as V2;
        const open = hit
          .greaterThan(0.5)
          .or(inside(uv).and(depth(uv).greaterThan(s.z)));
        If(open, () => {
          out.assign(vec4(map.sample(uv).level(level(q.z)).rgb, edge(uv)));
        });
      });
    });
    return out;
  });
  return trace() as unknown as V4;
};

const screenOut = uniform(ACES_OUT_INV);
const screenIn = uniform(ACES_IN_INV);
/** three's `ACESFilmicToneMapping` undone (`inverseAces` in engine/world-shading.ts): the light behind a picture. */
const light = (c: V3): V3 => {
  const y = screenOut.mul(clamp(c, 0, 0.96)).toVar();
  const a = float(1).sub(y.mul(0.983729)).toVar();
  const b = float(0.0245786).sub(y.mul(0.432951)).toVar();
  const k = y.mul(-0.238081).sub(0.000090537);
  const v = b
    .negate()
    .add(sqrt(max(b.mul(b).sub(a.mul(k).mul(4)), 0)))
    .div(a.mul(2));
  return max(screenIn.mul(max(v, 0)), 0).mul(
    float(0.6).div(toneMappingExposure as unknown as F),
  ) as unknown as V3;
};

/** Keeps each frame for the next one's water. */
export class WetMirror {
  private readonly target = target();
  private readonly pass: ScreenPass;
  private readonly was = new Vector3();
  private started = false;

  /**
   * `picture` = the frame so far (day: the finished picture's estimate c / (1 - max), else light), `distance` = how far
   * away it is at a place on the screen (m).
   */
  constructor(
    private readonly r: WebGPURenderer,
    frame: (uv: V2) => V3,
    distance: (uv: V2) => F,
    display: boolean,
  ) {
    kept = this.target;
    picture = uniformTexture(this.target.texture) as unknown as Picture;
    this.pass = new ScreenPass(
      'wet mirror',
      Fn(() => {
        const uv = screenUV as unknown as V2;
        const c = frame(uv).toVar();
        const l = display
          ? light(c.div(max(c.r, max(c.g, c.b)).add(1)) as unknown as V3)
          : (c as unknown as V3);
        return vec4(min(l, CAP), float(1).div(max(distance(uv), 0.01)));
      })(),
    );
    u.on.value = 0;
    // (bound by the materials before the first frame is kept)
    const now = r.getRenderTarget();
    r.setRenderTarget(this.target as never);
    r.clear();
    r.setRenderTarget(now);
  }

  /** `car` = where the car is in the frame just drawn. */
  keep(camera: PerspectiveCamera, car: Vector3 | null): void {
    this.pass.render(this.r, this.target as never);
    u.view.value.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    if (car) this.was.copy(car);
    else this.was.set(0, -1e4, 0);
    u.car.value.copy(this.was);
    u.moved.value.set(0, 0, 0);
    this.started = true;
  }

  /** Before a frame is drawn: how far the car has come since the kept one. */
  aim(on: boolean, car: Vector3 | null): void {
    if (!on) this.started = false;
    u.on.value = on && this.started ? 1 : 0;
    if (!car) return;
    u.moved.value.subVectors(car, this.was);
    // (put somewhere else, not driven there)
    if (u.moved.value.lengthSq() > 25) u.moved.value.set(0, 0, 0);
    u.car.value.copy(car);
  }

  dispose(): void {
    if (kept === this.target) kept = picture = null;
    this.target.dispose();
    this.pass.dispose();
  }
}
