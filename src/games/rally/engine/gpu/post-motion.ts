import {
  Color,
  DepthTexture,
  DoubleSide,
  HalfFloatType,
  NearestFilter,
  Scene,
  Vector2,
  WebGLRenderTarget,
  type Object3D,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import { NodeMaterial, type WebGPURenderer } from 'three/webgpu';
import {
  abs,
  clamp,
  cos,
  cross,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  ivec2,
  length,
  Loop,
  max,
  min,
  mix,
  perspectiveDepthToViewZ,
  renderGroup,
  screenCoordinate,
  sin,
  smoothstep,
  uniformArray,
  uniformTexture,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  MAX_BLUR,
  MotionStep,
  TAPS,
  WHEELS,
  withSolidParts,
  type MotionSpin,
} from '../motion-blur';
import { own, ScreenPass } from './pass';
import type { F, V2, V3, V4 } from './world';

/**
 * Motion blur while driving, WebGPU side: the passes of engine/motion-blur.ts (which has the why of each), its
 * `MotionStep` for what moved. Velocities are in the picture's pixels, x right and y down.
 */

type Map2 = {
  load(p: unknown): V4;
  sample(uv: unknown): { level(l: number): V4 };
  value: Texture;
};
export const mapFor = (t: Texture): Map2 =>
  uniformTexture(t) as unknown as Map2;

/** A picture value to 0..1 for a mean that no single bright pixel rules, and back (day: the picture is an estimate). */
const fold = (c: V3, display: boolean): V3 =>
  display
    ? (c.div(max(c.r, max(c.g, c.b)).add(1)) as unknown as V3)
    : (c as V3);
const unfold = (c: V3, display: boolean): V3 =>
  display
    ? (c.div(
        float(1).sub(min(max(c.r, max(c.g, c.b)), 0.999)),
      ) as unknown as V3)
    : (c as V3);

const cone = (dist: F, speed: F) => clamp(float(1).sub(dist.div(speed)), 0, 1);
const cylinder = (dist: F, speed: F) =>
  float(1).sub(smoothstep(speed.mul(0.95), speed.mul(1.05), dist));
/** 1 where a (m) is in front of b, fading over a tenth of the distance. */
const inFront = (a: F, b: F) =>
  clamp(float(1).sub(a.sub(b).div(min(a, b).mul(0.1).add(0.05))), 0, 1);
/** The same between two parts of the car (a tyre and the arch over it): a few centimetres decide. */
const inFrontTight = (a: F, b: F) =>
  clamp(float(1).sub(a.sub(b).div(0.04)), 0, 1);
/** 1 where a is in front of b by a clear margin: the car against the world. */
const clearFront = (a: F, b: F) =>
  clamp(b.sub(a).div(min(a, b).mul(0.1).add(0.5)).sub(1), 0, 1);

export class GpuMotionBlur {
  /** Shows the velocities instead of the picture. */
  debug = false;
  private readonly step = new MotionStep();
  private readonly vel: WebGLRenderTarget;
  private readonly tile: WebGLRenderTarget;
  private readonly tileN: WebGLRenderTarget;
  private readonly half = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthBuffer: false,
  });
  private readonly mask = new WebGLRenderTarget(1, 1, {
    depthTexture: new DepthTexture(1, 1),
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  private readonly maskScene = new Scene();
  private readonly maskDepth = new NodeMaterial();
  private readonly maskFlag = new NodeMaterial();
  private readonly clearColor = new Color();
  private readonly size = own(new Vector2(1, 1));
  private readonly depthSize = own(new Vector2(1, 1));
  private readonly k = own(1);
  private readonly gain = own(0);
  private readonly near = own(0.1);
  private readonly far = own(1000);
  private readonly frame = own(0);
  private readonly showing = own(0);
  private readonly src: Map2;
  private readonly passes: Record<
    'velocity' | 'tile' | 'around' | 'half' | 'gather',
    ScreenPass
  >;

  constructor(
    depth: Texture,
    picture: Texture,
    display: boolean,
    webgpu: boolean,
    private rigid: Object3D | null,
    private spin: MotionSpin | null,
  ) {
    const target = () =>
      new WebGLRenderTarget(1, 1, {
        type: HalfFloatType,
        depthBuffer: false,
        minFilter: NearestFilter,
        magFilter: NearestFilter,
      });
    this.vel = target();
    this.tile = target();
    this.tileN = target();
    this.maskScene.matrixWorldAutoUpdate = false;
    for (const m of [this.maskDepth, this.maskFlag]) {
      m.side = DoubleSide;
      m.fog = false;
    }
    this.maskDepth.name = 'motion mask';
    this.maskDepth.fragmentNode = vec4(0);
    this.maskFlag.name = 'motion mask wheels';
    this.maskFlag.fragmentNode = vec4(1);
    this.maskFlag.depthWrite = false;
    this.maskFlag.polygonOffset = true;
    this.maskFlag.polygonOffsetFactor = this.maskFlag.polygonOffsetUnits = -1;
    this.src = mapFor(picture);
    this.passes = {
      velocity: this.velocityPass(depth, webgpu),
      tile: this.tilePass(),
      around: this.aroundPass(),
      half: this.halfPass(display),
      gather: this.gatherPass(display),
    };
  }

  /** Half of each pixel's path over the shutter (xy), its distance (z), and the car's own path without its wheels (a; -1: the world). */
  private velocityPass(depth: Texture, webgpu: boolean): ScreenPass {
    const s = this.step;
    const map = mapFor(depth);
    const mask = mapFor(this.mask.depthTexture!);
    const flag = mapFor(this.mask.texture);
    const reproject = own(s.reproject);
    const reprojectRigid = own(s.reprojectRigid);
    const toRigid = own(s.toRigid);
    const fromRigid = own(s.fromRigid);
    const list = (v: unknown[], type: string) =>
      uniformArray(v as never, type).setGroup(renderGroup) as unknown as {
        element(i: unknown): V4;
      };
    const centre = list(s.wheelCentre, 'vec3') as unknown as {
      element(i: unknown): V3;
    };
    const turns = list(s.wheelTurn, 'vec4');
    const gains = list(s.wheelGain, 'float') as unknown as {
      element(i: unknown): F;
    };
    const metres = (d: unknown): F =>
      perspectiveDepthToViewZ(
        d as F,
        this.near as never,
        this.far as never,
      ).negate() as unknown as F;
    const uvOf = (c: V4): V2 =>
      vec2(
        c.x.div(c.w).mul(0.5).add(0.5),
        float(0.5).sub(c.y.div(c.w).mul(0.5)),
      ) as unknown as V2;
    return new ScreenPass(
      'motion velocity',
      Fn(() => {
        const p = screenCoordinate.xy;
        const uv = p.div(this.size).toVar();
        const d = map
          .load(
            ivec2(
              clamp(uv.mul(this.depthSize), vec2(0), this.depthSize.sub(1)),
            ),
          )
          .r.toVar();
        const m = mask.load(ivec2(p)).r.toVar();
        const z = metres(d).toVar();
        const zm = metres(m).toVar();
        // The car where it is what the picture shows: nothing in front of it, and not a face the picture left out.
        const rigid = m
          .lessThan(1)
          .and(abs(zm.sub(z)).lessThanEqual(z.mul(0.03).add(0.03)))
          .toVar();
        const at = rigid.select(m, d);
        const clip = vec4(
          uv.x.mul(2).sub(1),
          float(1).sub(uv.y.mul(2)),
          webgpu ? at : at.mul(2).sub(1),
          1,
        ).toVar();
        const prev = vec4(
          rigid.select(reprojectRigid.mul(clip), reproject.mul(clip)),
        ).toVar();
        const was = uvOf(prev as unknown as V4).toVar();
        const scale = this.size.mul(this.gain);
        const v = vec2(
          prev.w.greaterThan(0).select(uv.sub(was).mul(scale), vec2(0)),
        ).toVar();
        const body = float(-1).toVar();
        If(rigid, () => {
          body.assign(min(length(v), this.k));
          If(
            prev.w.greaterThan(0).and(flag.load(ivec2(p)).r.greaterThan(0.5)),
            () => {
              // A wheel: the nearest one's. Turned back by a small angle, the step times the rest of the turn.
              const p4 = vec4(toRigid.mul(clip)).toVar();
              const q0 = p4.xyz.div(p4.w).toVar();
              const best = float(1e9).toVar();
              const n = int(0).toVar();
              Loop(WHEELS, ({ i }) => {
                const o = q0.sub(centre.element(i));
                const d2 = dot(o, o).toVar();
                If(d2.lessThan(best), () => {
                  best.assign(d2);
                  n.assign(i);
                });
              });
              const c = centre.element(n).toVar();
              const turn = turns.element(n).toVar();
              const q = q0.sub(c).toVar();
              const cs = cos(turn.w).toVar();
              const back = q
                .mul(cs)
                .add(cross(turn.xyz, q).mul(sin(turn.w)))
                .add(turn.xyz.mul(dot(turn.xyz, q)).mul(float(1).sub(cs)));
              const spun = vec4(fromRigid.mul(vec4(c.add(back), 1))).toVar();
              If(spun.w.greaterThan(0), () => {
                v.addAssign(
                  was
                    .sub(uvOf(spun as unknown as V4))
                    .mul(scale)
                    .mul(gains.element(n)),
                );
              });
            },
          );
        });
        const l = length(v).toVar();
        If(l.greaterThan(this.k), () => {
          v.mulAssign(this.k.div(l));
        });
        return vec4(v, rigid.select(zm, z), body);
      })(),
    );
  }

  /** The longest velocity of each tile (every second pixel of it). */
  private tilePass(): ScreenPass {
    const vel = mapFor(this.vel.texture);
    return new ScreenPass(
      'motion tiles',
      Fn(() => {
        const base = floor(screenCoordinate.xy).mul(this.k).toVar();
        const last = this.size.sub(1);
        const best = vec2(0).toVar();
        const len = float(0).toVar();
        const n = int(this.k.div(2).ceil());
        const span = { start: int(0), end: n };
        Loop(span, span, ({ i, j }) => {
          const at = base.add(vec2(float(i), float(j)).mul(2));
          const v = vel.load(ivec2(min(at, last))).xy.toVar();
          const l = dot(v, v).toVar();
          If(l.greaterThan(len), () => {
            len.assign(l);
            best.assign(v);
          });
        });
        return vec4(best, 0, 1);
      })(),
    );
  }

  /** The longest velocity of a tile and its eight neighbours. */
  private aroundPass(): ScreenPass {
    const tile = mapFor(this.tile.texture);
    return new ScreenPass(
      'motion neighbours',
      Fn(() => {
        const last = this.size.div(this.k).ceil().sub(1);
        const best = vec2(0).toVar();
        const len = float(0).toVar();
        for (let y = -1; y <= 1; y++)
          for (let x = -1; x <= 1; x++) {
            const at = clamp(
              screenCoordinate.xy.add(vec2(x, y)),
              vec2(0),
              last,
            );
            const v = tile.load(ivec2(at)).xy.toVar();
            const l = dot(v, v).toVar();
            If(l.greaterThan(len), () => {
              len.assign(l);
              best.assign(v);
            });
          }
        return vec4(best, 0, 1);
      })(),
    );
  }

  /** The picture at half size: what the long streaks are made from. */
  private halfPass(display: boolean): ScreenPass {
    return new ScreenPass(
      'motion half',
      Fn(() => {
        const base = floor(screenCoordinate.xy).mul(2);
        const last = this.size.sub(1);
        const sum = vec3(0).toVar();
        for (const [x, y] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ])
          sum.addAssign(
            fold(
              this.src.load(ivec2(min(base.add(vec2(x, y)), last)))
                .rgb as unknown as V3,
              display,
            ),
          );
        return vec4(sum.mul(0.25), 1);
      })(),
    );
  }

  /** The blur (McGuire 2012; engine/motion-blur.ts GATHER). */
  private gatherPass(display: boolean): ScreenPass {
    const vel = mapFor(this.vel.texture);
    const tile = mapFor(this.tileN.texture);
    const half = mapFor(this.half.texture);
    const ign = (p: unknown) =>
      fract(fract(dot(p as V2, vec2(0.06711056, 0.00583715))).mul(52.9829189));
    return new ScreenPass(
      'motion gather',
      Fn(() => {
        const px = screenCoordinate.xy.toVar();
        const last = this.size.sub(1);
        const j = fract(ign(px).add(this.frame.mul(0.61803399))).toVar();
        // The tile is looked up a little off its place, per pixel: no tile edges in the picture.
        const off = vec2(j, ign(px.add(17)))
          .sub(0.5)
          .mul(this.k)
          .mul(0.5);
        const vN = tile
          .load(
            ivec2(
              clamp(
                px.add(off).div(this.k),
                vec2(0),
                this.size.div(this.k).ceil().sub(1),
              ),
            ),
          )
          .xy.toVar();
        const cx = this.src.load(ivec2(px)).toVar();
        const out = cx.rgb.toVar();
        const lN = length(vN).toVar();
        If(this.showing.greaterThan(0.5), () => {
          const v = vel.load(ivec2(px)).xy;
          out.assign(vec3(abs(v).div(this.k), lN.div(this.k).mul(0.5)));
        }).ElseIf(lN.greaterThanEqual(0.5), () => {
          const vx = vel.load(ivec2(px)).toVar();
          const coarse = lN.mul(2).greaterThan(TAPS).toVar();
          const zx = vx.z as unknown as F;
          const lxRaw = length(vx.xy).toVar();
          const lx = max(lxRaw, 0.5).toVar() as unknown as F;
          const carX = vx.w.greaterThanEqual(0).toVar();
          const ax = max(vx.w, 0.5).toVar() as unknown as F;
          const dN = vN.div(lN).toVar();
          const moving = lxRaw.greaterThan(0.5).toVar();
          const dX = vec2(moving.select(vx.xy.div(lxRaw), dN)).toVar();
          const w = float(1).div(lx).toVar();
          const sum = fold(cx.rgb as unknown as V3, display)
            .mul(w)
            .toVar();
          Loop(TAPS, ({ i }) => {
            const t = mix(-1, 1, float(i).add(j).div(TAPS));
            // Every second sample along the pixel's own path, the others along the neighbourhood's longest.
            const mine = moving.and(int(i).bitAnd(1).equal(1)).toVar();
            const d = vec2(mine.select(vx.xy, vN)).mul(t).toVar();
            const dir = vec2(mine.select(dX, dN)).toVar();
            const at = clamp(px.add(d), vec2(0.5), last.add(0.5)).toVar();
            const vy = vel.load(ivec2(at)).toVar();
            const zy = vy.z as unknown as F;
            const dist = length(d).toVar() as unknown as F;
            const lyRaw = length(vy.xy).toVar();
            const ly = max(lyRaw, 0.5).toVar() as unknown as F;
            // How far the two paths run along this line.
            const wA = abs(dot(dX, dir)).toVar();
            const wB = lyRaw
              .greaterThan(0.5)
              .select(abs(dot(vy.xy.div(max(lyRaw, 1e-4)), dir)), 1)
              .toVar();
            const carY = vy.w.greaterThanEqual(0).toVar();
            const both = max(wA, wB).mul(2);
            const a = float(0).toVar();
            If(carX.and(carY).or(carX.or(carY).not()), () => {
              const f = carX.select(inFrontTight(zy, zx), inFront(zy, zx));
              const b = carX.select(inFrontTight(zx, zy), inFront(zx, zy));
              a.assign(
                f
                  .mul(cone(dist, ly))
                  .mul(wB)
                  .add(b.mul(cone(dist, lx)).mul(wA))
                  .add(cylinder(dist, ly).mul(cylinder(dist, lx)).mul(both)),
              );
            })
              .ElseIf(carX, () => {
                // The world over the car: only what is clearly in front; behind the car's own streak, not its wheels'.
                a.assign(
                  clearFront(zy, zx)
                    .mul(cone(dist, ly))
                    .mul(wB)
                    .add(inFront(zx, zy).mul(cone(dist, ax)).mul(wA))
                    .add(cylinder(dist, ly).mul(cylinder(dist, ax)).mul(both)),
                );
              })
              .Else(() => {
                // The car over the world: by its own streak; behind the world's only where that is clearly in front.
                const ay = max(vy.w, 0.5).toVar() as unknown as F;
                a.assign(
                  inFront(zy, zx)
                    .mul(cone(dist, ay))
                    .mul(wB)
                    .add(clearFront(zx, zy).mul(cone(dist, lx)).mul(wA))
                    .add(cylinder(dist, ay).mul(cylinder(dist, lx)).mul(both)),
                );
              });
            const uv = at.div(this.size).toVar();
            const c = vec3(0).toVar();
            If(coarse, () => {
              c.assign(half.sample(uv).level(0).rgb);
            }).Else(() => {
              c.assign(
                fold(
                  this.src.sample(uv).level(0).rgb as unknown as V3,
                  display,
                ),
              );
            });
            sum.addAssign(c.mul(a));
            w.addAssign(a);
          });
          out.assign(unfold(sum.div(w) as unknown as V3, display));
        });
        return vec4(out, 1);
      })(),
    );
  }

  setRigid(rigid: Object3D | null, spin: MotionSpin | null): void {
    this.rigid = rigid;
    this.spin = spin;
    this.reset();
  }

  /** Forget the last frame (a camera cut). */
  reset(): void {
    this.step.reset();
  }

  setSize(w: number, h: number): void {
    const k = Math.max(4, Math.round(MAX_BLUR * h));
    this.k.value = k;
    this.size.value.set(w, h);
    this.vel.setSize(w, h);
    this.mask.setSize(w, h);
    this.half.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.tile.setSize(Math.ceil(w / k), Math.ceil(h / k));
    this.tileN.setSize(Math.ceil(w / k), Math.ceil(h / k));
  }

  /** The car's depth, alone, and a flag where what shows turns with the wheels. */
  private drawMask(r: WebGPURenderer, camera: PerspectiveCamera): void {
    const rigid = this.rigid;
    r.setRenderTarget(this.mask as never);
    const alpha = r.getClearAlpha();
    r.getClearColor(this.clearColor as never);
    r.setClearColor(0x000000, 0);
    const list = this.maskScene.children;
    const auto = r.autoClear;
    r.autoClear = true;
    if (rigid?.visible)
      withSolidParts(rigid, () => {
        list[0] = rigid;
        this.maskScene.overrideMaterial = this.maskDepth;
        r.render(this.maskScene, camera);
        list.length = 0;
        for (const o of this.spin?.meshes ?? []) if (o.visible) list.push(o);
        if (list.length > 0) {
          r.autoClear = false;
          this.maskScene.overrideMaterial = this.maskFlag;
          r.render(this.maskScene, camera);
          list.length = 0;
        }
      });
    else r.clear(true, true, false);
    r.autoClear = auto;
    r.setClearColor(this.clearColor, alpha);
  }

  /**
   * Blur `src` into `dst`. False (nothing drawn) while nothing moves or right after a cut; `force` draws all the same
   * (the first frame, so its shaders are ready).
   */
  render(
    renderer: unknown,
    src: Texture,
    dst: WebGLRenderTarget,
    camera: PerspectiveCamera,
    depthSize: Vector2,
    shutter: number,
    dt: number,
    force = false,
  ): boolean {
    const moved = this.step.take(camera, this.rigid, this.spin, shutter, dt);
    if (!moved && !force) return false;
    const r = renderer as WebGPURenderer;
    this.drawMask(r, camera);
    this.src.value = src;
    this.depthSize.value.copy(depthSize);
    this.gain.value = moved ? this.step.gain : 0;
    this.near.value = camera.near;
    this.far.value = camera.far;
    this.frame.value = (this.frame.value + 1) % 64;
    this.showing.value = this.debug ? 1 : 0;
    const p = this.passes;
    p.velocity.render(r, this.vel);
    p.tile.render(r, this.tile);
    p.around.render(r, this.tileN);
    p.half.render(r, this.half);
    p.gather.render(r, dst);
    return moved;
  }

  dispose(): void {
    for (const t of [this.vel, this.tile, this.tileN, this.half, this.mask])
      t.dispose();
    this.mask.depthTexture?.dispose();
    for (const p of Object.values(this.passes)) p.dispose();
    this.maskDepth.dispose();
    this.maskFlag.dispose();
  }
}
