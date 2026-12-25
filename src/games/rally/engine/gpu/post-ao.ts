import {
  HalfFloatType,
  RedFormat,
  UnsignedByteType,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import {
  abs,
  acos,
  array,
  clamp,
  cos,
  cross,
  dot,
  float,
  Fn,
  If,
  int,
  ivec2,
  Loop,
  max,
  min,
  mix,
  normalize,
  perspectiveDepthToViewZ,
  pow,
  renderGroup,
  screenCoordinate,
  sin,
  sqrt,
  uniform,
  uniformTexture,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { Vector2 } from 'three';
import { gradientNoise } from '../../../../shared/gpu/hooks';
import { ScreenPass } from './pass';
import type { F, V2, V3, V4 } from './world';

/**
 * Ambient occlusion in the picture (GTAO, Jimenez 2016, after three's `GTAOPass`; engine/three-gtao/), at half size from
 * the scene's depth. The first pass keeps each pixel's normal and distance next to its occlusion, so the smoothing reads
 * one texel a sample where the WebGL one works the normal out of nine depths each time.
 */

/** The scene's depth as places in front of the camera: `uv` runs down the picture, `z` is the distance in front. */
export class DepthView {
  private readonly at = new Vector2();
  private readonly slope = uniform(this.at).setGroup(renderGroup);
  readonly near = uniform(0.1).setGroup(renderGroup);
  readonly far = uniform(1000).setGroup(renderGroup);
  /** Pixels of the depth map the scene fills (render scale). */
  readonly size = uniform(new Vector2(1, 1)).setGroup(renderGroup);
  private readonly map;

  constructor(depth: Texture) {
    this.map = uniformTexture(depth) as unknown as { load(p: unknown): V4 };
  }

  update(camera: PerspectiveCamera, w: number, h: number): void {
    const e = camera.projectionMatrixInverse.elements;
    this.at.set(e[0], e[5]);
    this.near.value = camera.near;
    this.far.value = camera.far;
    this.size.value.set(w, h);
  }

  readonly texel = (uv: V2): V2 =>
    clamp(uv.mul(this.size), vec2(0), this.size.sub(1)) as unknown as V2;
  /** The depth map's value at one of its pixels. */
  readonly raw = (p: V2): F => this.map.load(ivec2(p)).r as unknown as F;
  readonly distance = (d: F): F =>
    perspectiveDepthToViewZ(d, this.near, this.far).negate() as unknown as F;
  /** View space (y up, the camera looks along -z). */
  readonly place = (uv: V2, z: F): V3 =>
    vec3(
      uv.x.mul(2).sub(1).mul(this.slope.x).mul(z),
      float(1).sub(uv.y.mul(2)).mul(this.slope.y).mul(z),
      z.negate(),
    ) as unknown as V3;
  readonly project = (p: V3): V2 => {
    const q = p.xy.div(this.slope.mul(p.z.negate()));
    return vec2(
      q.x.mul(0.5).add(0.5),
      float(0.5).sub(q.y.mul(0.5)),
    ) as unknown as V2;
  };
}

/** A direction in two numbers (octahedron). */
const pack = (n: V3): V2 => {
  const p = n.xy.div(abs(n.x).add(abs(n.y)).add(abs(n.z)));
  const s = vec2(
    p.x.greaterThanEqual(0).select(1, -1),
    p.y.greaterThanEqual(0).select(1, -1),
  );
  return n.z
    .greaterThanEqual(0)
    .select(p, vec2(1).sub(abs(p.yx)).mul(s)) as unknown as V2;
};
const unpack = (e: V2): V3 => {
  const z = float(1).sub(abs(e.x)).sub(abs(e.y));
  const t = max(z.negate(), 0);
  return normalize(
    vec3(
      e.x.sub(e.x.greaterThanEqual(0).select(t, t.negate())),
      e.y.sub(e.y.greaterThanEqual(0).select(t, t.negate())),
      z,
    ),
  ) as unknown as V3;
};

export interface AoLook {
  radius: number;
  distanceExponent: number;
  thickness: number;
  distanceFallOff: number;
  samples: number;
}

/** The smoothing: samples, their turns, how far out (px), and what counts as another surface. */
const SOFT = {
  samples: 16,
  rings: 2,
  radius: 8,
  luma: 10,
  depth: 2,
  normal: 3,
};

export class AmbientOcclusion {
  /** Occlusion, normal, distance (0: the sky). */
  private readonly raw = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthBuffer: false,
  });
  private readonly out = new WebGLRenderTarget(1, 1, {
    type: UnsignedByteType,
    format: RedFormat,
    depthBuffer: false,
  });
  private readonly gather: ScreenPass;
  private readonly smooth: ScreenPass;
  private readonly size = uniform(new Vector2(1, 1)).setGroup(renderGroup);

  constructor(view: DepthView, look: AoLook) {
    const directions = look.samples < 30 ? 3 : 5;
    const steps = Math.ceil(look.samples / directions);
    this.gather = new ScreenPass(
      'ambient occlusion',
      Fn(() => {
        const uv = screenCoordinate.xy.div(this.size).toVar() as unknown as V2;
        const p = view.texel(uv).toVar() as unknown as V2;
        const at = (x: number, y: number) =>
          view.raw(
            clamp(
              p.add(vec2(x, y)),
              vec2(0),
              view.size.sub(1),
            ) as unknown as V2,
          );
        const c0 = view.raw(p).toVar();
        const out = vec4(1, 0, 0, 0).toVar();
        If(c0.lessThan(1), () => {
          const px = vec2(1).div(view.size).toVar();
          const here = view.place(uv, view.distance(c0)).toVar();
          // The normal from the depths beside, on the side that lies on the same surface.
          const step = (x: number, y: number): V3 => {
            const back = at(-x, -y).toVar();
            const on = at(x, y).toVar();
            const db = abs(
              back
                .mul(2)
                .sub(at(-2 * x, -2 * y))
                .sub(c0),
            );
            const dn = abs(
              on
                .mul(2)
                .sub(at(2 * x, 2 * y))
                .sub(c0),
            );
            const o = px.mul(vec2(x, y));
            return db
              .lessThan(dn)
              .select(
                here.sub(
                  view.place(uv.sub(o) as unknown as V2, view.distance(back)),
                ),
                view
                  .place(uv.add(o) as unknown as V2, view.distance(on))
                  .sub(here),
              ) as unknown as V3;
          };
          // (down x right: the picture's rows run down)
          const normal = normalize(cross(step(0, 1), step(1, 0))).toVar();
          const eye = normalize(here.negate()).toVar();
          // A turn a pixel: a 5 x 5 square of 25 directions.
          const q = screenCoordinate.xy.floor().mod(5);
          const turn = q.x
            .add(q.y.mul(2))
            .mod(5)
            .mul(5)
            .add(q.x.mul(2).add(q.y).mod(5))
            .mul((2 * Math.PI) / 25)
            .toVar();
          const ao = float(0).toVar();
          Loop(directions, ({ i }) => {
            const a = float(i)
              .mul(Math.PI / directions)
              .add(turn);
            const dir = vec3(cos(a), sin(a), 0).toVar();
            const across = normalize(cross(dir, eye)).toVar();
            const tangent = cross(across, eye).toVar();
            const flat = normalize(
              normal.sub(across.mul(dot(normal, across))),
            ).toVar();
            const side = cross(flat, across).toVar();
            const h = vec2(dot(eye, side), dot(eye, side.negate())).toVar();
            Loop(steps, ({ i: j }) => {
              const reach = dir
                .mul(
                  pow(float(j).add(1).div(steps), look.distanceExponent).mul(
                    look.radius,
                  ),
                )
                .toVar();
              const fall = mix(
                1,
                float(2).div(float(j).add(2)),
                look.distanceFallOff,
              ).toVar();
              const seen = (o: unknown, was: F): F => {
                const u = view.project(here.add(o as V3) as unknown as V3);
                const v = u.toVar() as unknown as V2;
                const s = view
                  .place(v, view.distance(view.raw(view.texel(v))))
                  .sub(here)
                  .toVar();
                return abs(s.z)
                  .lessThan(look.thickness)
                  .select(
                    was.add(max(dot(eye, normalize(s)).sub(was).mul(fall), 0)),
                    was,
                  ) as unknown as F;
              };
              h.x.assign(seen(reach, h.x as unknown as F));
              h.y.assign(seen(reach.negate(), h.y as unknown as F));
            });
            h.assign(clamp(h, -1, 1));
            const s = sqrt(vec2(1).sub(h.mul(h)));
            const nx = dot(flat, tangent);
            const ny = dot(flat, eye);
            const nxb = acos(h.y)
              .sub(acos(h.x))
              .add(s.x.mul(h.x))
              .sub(s.y.mul(h.y))
              .mul(0.5);
            const nyb = float(2).sub(h.x.mul(h.x)).sub(h.y.mul(h.y)).mul(0.5);
            ao.addAssign(nx.mul(nxb).add(ny.mul(nyb)));
          });
          out.assign(
            vec4(
              clamp(ao.div(directions), 0, 1),
              pack(normal as unknown as V3),
              here.z.negate(),
            ),
          );
        });
        return out;
      })(),
    );
    const raw = uniformTexture(this.raw.texture) as unknown as {
      load(p: unknown): V4;
    };
    const disk = array(
      Array.from({ length: SOFT.samples }, (_, i) => {
        const a = (2 * Math.PI * SOFT.rings * i) / SOFT.samples;
        const r = 1 + (i / (SOFT.samples - 1)) ** 2 * (SOFT.radius - 1);
        return vec2(Math.cos(a) * r, Math.sin(a) * r);
      }) as never,
    ) as unknown as { element(i: unknown): V2 };
    this.smooth = new ScreenPass(
      'ambient occlusion smooth',
      Fn(() => {
        const p = screenCoordinate.xy.toVar();
        const last = this.size.sub(1);
        const read = (q: unknown) => raw.load(ivec2(q as never)).toVar();
        const c = read(p);
        const sum = c.r.toVar();
        const n = float(1).toVar();
        If(c.w.greaterThan(0), () => {
          const uv = p.div(this.size);
          const here = view.place(uv as unknown as V2, c.w as F).toVar();
          const normal = unpack(c.yz as unknown as V2).toVar();
          const a = gradientNoise()
            .mul(2 * Math.PI)
            .toVar();
          const turn = vec2(cos(a), sin(a)).toVar();
          Loop({ start: int(0), end: int(SOFT.samples) }, ({ i }) => {
            const d = disk.element(i);
            const q = clamp(
              p.add(
                vec2(
                  d.x.mul(turn.x).sub(d.y.mul(turn.y)),
                  d.x.mul(turn.y).add(d.y.mul(turn.x)),
                ),
              ),
              vec2(0),
              last,
            ).toVar();
            const s = read(q);
            const at = view.place(
              q.div(this.size) as unknown as V2,
              s.w as unknown as F,
            );
            const w = max(
              float(1).sub(abs(dot(here.sub(at), normal)).div(SOFT.depth)),
              0,
            )
              .mul(
                pow(
                  max(dot(normal, unpack(s.yz as unknown as V2)), 0),
                  SOFT.normal,
                ),
              )
              .mul(float(1).sub(abs(s.r.sub(c.r)).div(SOFT.luma)))
              .mul(min(s.w.mul(1e3), 1))
              .toVar();
            sum.addAssign(s.r.mul(w));
            n.addAssign(w);
          });
        });
        return vec4(sum.div(n));
      })(),
    );
  }

  setSize(w: number, h: number): void {
    this.raw.setSize(w, h);
    this.out.setSize(w, h);
    this.size.value.set(w, h);
  }

  /** How much of the light around gets to each pixel (r). */
  get texture(): Texture {
    return this.out.texture;
  }

  render(renderer: unknown): void {
    this.gather.render(renderer, this.raw);
    this.smooth.render(renderer, this.out);
  }

  dispose(): void {
    this.raw.dispose();
    this.out.dispose();
    this.gather.dispose();
    this.smooth.dispose();
  }
}
