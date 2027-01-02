import {
  Box3,
  HalfFloatType,
  Matrix4,
  NearestFilter,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type DirectionalLight,
  type InstancedMesh,
  type Mesh,
  type Object3D,
  type PerspectiveCamera,
  type SkinnedMesh,
  type Texture,
} from 'three';
import { StorageBufferAttribute, type WebGPURenderer } from 'three/webgpu';
import {
  abs,
  clamp,
  cos,
  cross,
  dot,
  exp,
  exp2,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  ivec2,
  length,
  log2,
  Loop,
  max,
  min,
  mix,
  normalize,
  pow,
  screenCoordinate,
  screenUV,
  sin,
  smoothstep,
  sqrt,
  sRGBTransferEOTF,
  storage,
  toneMappingExposure,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { gradientNoise } from '../../../../shared/gpu/hooks';
import type { MotionSpin } from '../motion-blur';
import type { RealFx } from '../real-fx';
import { markFresh } from './effects';
import { own, ScreenPass } from './pass';
import type { DepthView } from './post-ao';
import { mapFor } from './post-motion';
import { CarShadow, carMapUsed } from './car-shadow';
import {
  nearSun,
  setDustLight,
  setShadowTurn,
  updateSunShadow,
} from './sun-shadow';
import {
  farSun,
  terrainLight,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

/**
 * The realism effects only `WebGPURenderer` draws (flags: engine/real-fx.ts). All of it is work for the graphics card:
 * a few full-screen passes and one compute pass, nothing read back, no second draw of the scene, so a frame costs the
 * processor about what it did.
 *
 * - contact shadows, sun rays and sky shade: one half-size pass, marching the depth and the sun's shadow maps, and
 *   looking round each point for what hides the sky from it
 * - bounced light: a half-size pass gathering what lit surfaces nearby show (screen space, one bounce)
 * - anti-aliasing over time: the picture jittered by a part of a pixel and blended with the frame before, moved by the
 *   depth and the camera, and by the car's own move for what lies in its box
 * - dark regions brought up: a guided filter (He 2013) splits the brightness into regions and detail, the last pass lifts
 *   the dark regions alone
 * - exposure: the picture's mean brightness measured and followed on the graphics card
 */

const LUMA = vec3(0.2126, 0.7152, 0.0722);
const brightest = (c: V3): F => max(c.r, max(c.g, c.b)) as unknown as F;

/** Halton points (2, 3): where in its pixel each of 16 frames samples (8 would leave gaps at a lower render scale). */
const halton = (i: number, b: number): number => {
  let f = 1;
  let r = 0;
  for (let k = i; k > 0; k = Math.floor(k / b)) {
    f /= b;
    r += f * (k % b);
  }
  return r;
};
const JITTER = Array.from({ length: 16 }, (_, i) => [
  halton(i + 1, 2) - 0.5,
  halton(i + 1, 3) - 0.5,
]);

/** Sun rays: how far the march goes (m), its steps, and how much of the light the air turns towards the eye. */
const RAY_FAR = 80;
const RAY_STEPS = 20;
const RAY_STRENGTH = 0.22;
/** Contact shadows: how far from the camera (m) they are drawn, the march's steps and how dark they get. */
const CONTACT_FAR = 32;
const CONTACT_STEPS = 12;
const CONTACT_DARK = 0.35;
/** Bounced light: the reach (m), the samples and how much of what they see comes back. */
const BOUNCE_REACH = 2.5;
const BOUNCE_SAMPLES = 10;
const BOUNCE_FAR = 40;
const BOUNCE_ALBEDO = 0.22;
/** Sky light kept out: how far (m) what stands around counts, close up and at most further off, the samples, and to where it is drawn. */
const SHADE_REACH = 1.2;
const SHADE_REACH_MOST = 5;
const SHADE_SAMPLES = 10;
const SHADE_FAR = 220;
/** The small picture its samples are read from: this part of a side of the whole one. */
const SMALL = 4;
/** Exposure: the brightness it goes for (log mean of the finished picture), how far it follows, and its limits. */
const KEY = 0.09;
const FOLLOW = 0.35;
const DARKEST = 0.85;
const BRIGHTEST = 1.25;
/**
 * Dark regions brought up (`balance`): the brightness (exposed light) under which a region counts as dark, how much of the
 * way back to it is made up (in stops) and the most of it (stops). Over it nothing changes: what stands in the sun stays (a fleck
 * of sun smaller than a region's pixel rises with the shade round it).
 */
const REGION_FROM = 0.06;
const REGION_SHARE = 0.75;
const REGION_MOST = 2.4;
/** The regions' picture: its height in pixels whatever the screen's, its blur, and the step (stops, squared) that counts as an edge. */
const REGION_ROWS = 135;
const REGION_BLUR = 6;
const REGION_EDGE = 1;
/** Which of `regions` each of its passes draws: the last one may take the first's place again. */
const REGION_TO = [0, 1, 2, 3, 0];

const half = (): WebGLRenderTarget =>
  new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthBuffer: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
const history = (): WebGLRenderTarget =>
  new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });

export interface RealInput {
  /** The scene's depth, and its colour (the canvas's encoding while `encoded`, else light). */
  view: DepthView;
  scene: Texture;
  encoded: boolean;
  /** The picture the passes after the first one work on. */
  picture: Texture;
  /** It is the estimate of the finished picture (else light, tone mapped last). */
  estimate: boolean;
  /** Night: no sun effects, no exposure of its own. */
  night: boolean;
}

/**
 * The car's box in `root`'s own space, from what writes depth: whatever lies in it is blended as moving with the car, so
 * the road must not. Instanced parts (wheels, suspension joints) count where their instances stand, not where their
 * shared shape was made (a joint's is a ball 1 m in radius). The crew (skinned) is left out: its shape's bounds are of
 * the standing figure it was made as, and it sits inside the body anyway.
 */
export function carBounds(root: Object3D, box: Box3): Box3 {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const part = new Box3();
  const m = new Matrix4();
  box.makeEmpty();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !o.visible || (o as SkinnedMesh).isSkinnedMesh) return;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    // (glows and shadows painted round the car are not the car)
    if (!mat.depthWrite) return;
    const own = (o as InstancedMesh).isInstancedMesh
      ? (o as InstancedMesh)
      : mesh.geometry;
    // (instances move: their bounds are taken anew)
    if (own !== mesh.geometry || !own.boundingBox) own.computeBoundingBox();
    part
      .copy(own.boundingBox!)
      .applyMatrix4(m.multiplyMatrices(inverse, mesh.matrixWorld));
    box.union(part);
  });
  return box;
}

/** How far over the tyres' feet (m) the car's box starts: the drawn road and its crown stay out of it. */
const CLEAR = 0.12;

/**
 * The plane through the wheels' `centres` (in the car's own space) as height, slope across and slope along: the road under
 * the car is this less a wheel's radius, wherever the springs hold the body.
 */
export function wheelPlane(centres: readonly Vector3[], out: Vector3): Vector3 {
  const n = centres.length;
  let [x, y, z] = [0, 0, 0];
  for (const c of centres) {
    x += c.x / n;
    y += c.y / n;
    z += c.z / n;
  }
  let [xx, xy, zz, zy] = [0, 0, 0, 0];
  for (const c of centres) {
    xx += (c.x - x) ** 2;
    xy += (c.x - x) * (c.y - y);
    zz += (c.z - z) ** 2;
    zy += (c.z - z) * (c.y - y);
  }
  const across = xx > 0 ? xy / xx : 0;
  const along = zz > 0 ? zy / zz : 0;
  return out.set(y - across * x - along * z, across, along);
}

export class RealPasses {
  private sun: DirectionalLight | null = null;
  private frame = 0;
  private readonly sunPass: WebGLRenderTarget = half();
  private readonly sunSoft = half();
  /** The scene's light and distance, small: what `bounce` and the sky shade gather from. */
  private readonly small = half();
  private readonly bounce = half();
  private readonly bounceSoft = half();
  /** The regions' brightness: [mean, mean square], then the filter's [slope, offset], each blurred across and down. */
  private readonly regions = [history(), history(), history(), history()];
  private readonly history = [history(), history()];
  private at = 0;
  /** Frames blended since `reset`. */
  private taken = 0;
  private readonly last = {
    viewProj: new Matrix4(),
    rigid: new Matrix4(),
    pos: new Vector3(),
    dir: new Vector3(),
    fresh: true,
  };
  private readonly kept = new Matrix4();
  private readonly keptInverse = new Matrix4();
  private rigid: Object3D | null = null;
  private carShadow: CarShadow | null = null;
  private readonly box = new Box3();
  private wheels: readonly Vector3[] = [];
  /** From the wheels' middles down to their feet. */
  private drop = 0;
  private boxed = false;
  /** The picture's pixels. */
  private readonly size = new Vector2(1, 1);
  private readonly pos = new Vector3();
  private readonly dir = new Vector3();
  private readonly sunDir = new Vector3(0, 1, 0);

  private readonly u = {
    size: own(new Vector2(1, 1)),
    /** The pixels drawn (render scale), and where in its pixel this frame samples. */
    drawn: own(new Vector2(1, 1)),
    jitter: own(new Vector2()),
    frame: own(0),
    contact: own(0),
    rays: own(0),
    bounce: own(0),
    shade: own(0),
    camWorld: own(new Matrix4()),
    camPos: own(new Vector3()),
    sunWorld: own(new Vector3(0, 1, 0)),
    sunView: own(new Vector3(0, 1, 0)),
    sunColor: own(new Vector3(1, 1, 1)),
    reproject: own(new Matrix4()),
    reprojectCar: own(new Matrix4()),
    toCar: own(new Matrix4()),
    carMin: own(new Vector3()),
    carMax: own(new Vector3()),
    car: own(0),
    /** The car's underside in its own space: height, slope across, slope along (`wheelPlane`). */
    carFloor: own(new Vector3()),
    history: own(0),
    dt: own(0),
    restart: own(1),
    exposing: own(0),
    meter: own(0),
    local: own(0),
  };
  private readonly exposure = new StorageBufferAttribute(2, 1);
  private readonly from = mapFor(this.history[0].texture);
  private readonly now;
  private readonly measured;
  private readonly judged;
  private readonly passes;
  private readonly meter;

  constructor(
    private readonly fx: RealFx,
    private readonly input: RealInput,
  ) {
    this.now = mapFor(input.picture);
    this.measured = mapFor(input.picture);
    this.judged = mapFor(input.picture);
    this.passes = {
      sun: this.sunMarch(),
      sunSoft: this.soften('real sun soft', this.sunPass, true),
      small: this.shrink(),
      bounce: this.gather(),
      bounceSoft: this.soften('real bounce soft', this.bounce, false),
      resolve: this.resolvePass(),
      regions: this.regionPasses(),
    };
    this.meter = this.meterPass();
  }

  private get marching(): boolean {
    const { contact, rays, shade } = this.fx;
    return !this.input.night && (contact > 0 || rays > 0 || shade > 0);
  }
  private get bouncing(): boolean {
    return !this.input.night && this.fx.bounce > 0;
  }
  /** Every pixel has had all its samples since the last cut or new size (a picture to keep waits for it). */
  get settled(): boolean {
    return !this.temporal || this.taken >= JITTER.length;
  }

  /** Anti-aliasing over time is on. */
  get temporal(): boolean {
    return this.fx.taa > 0;
  }
  private get exposing(): boolean {
    return !this.input.night && this.fx.autoexp > 0;
  }

  setSun(sun: DirectionalLight): void {
    this.sun = sun;
  }

  setRigid(rigid: Object3D | null, spin: MotionSpin | null): void {
    this.rigid = rigid;
    this.wheels = spin?.wheels.map((w) => w.centre) ?? [];
    this.boxed = false;
    this.reset();
  }

  /** Before the scene's draw: the car into its own shadow map. */
  cast(renderer: unknown): void {
    const { sun, rigid } = this;
    const on =
      carMapUsed() &&
      this.fx.carshadow > 0 &&
      !this.input.night &&
      !!sun?.castShadow &&
      !!rigid;
    if (on) this.carBox();
    if (!on || this.box.isEmpty()) this.carShadow?.off();
    else
      (this.carShadow ??= new CarShadow()).draw(renderer, sun, rigid, this.box);
  }

  /** Forget the frames before (a camera cut, a new size). */
  reset(): void {
    this.taken = 0;
    this.last.fresh = true;
    this.u.restart.value = 1;
  }

  setSize(w: number, h: number): void {
    this.size.set(w, h);
    this.u.size.value.set(w, h);
    const [hw, hh] = [Math.max(1, w >> 1), Math.max(1, h >> 1)];
    for (const t of [this.sunPass, this.sunSoft, this.bounce, this.bounceSoft])
      t.setSize(hw, hh);
    this.small.setSize(
      Math.max(1, Math.floor(w / SMALL)),
      Math.max(1, Math.floor(h / SMALL)),
    );
    for (const t of this.history) t.setSize(w, h);
    for (const t of this.regions)
      t.setSize(Math.max(1, Math.round((REGION_ROWS * w) / h)), REGION_ROWS);
    this.reset();
  }

  /** Moves the camera by this frame's part of a pixel (of the `drawn` pixels the scene fills). */
  jitter(camera: PerspectiveCamera, drawn: Vector2): void {
    this.frame = (this.frame + 1) % 64;
    this.kept.copy(camera.projectionMatrix);
    this.keptInverse.copy(camera.projectionMatrixInverse);
    setShadowTurn(this.temporal ? (this.frame * 0.618034) % 1 : 0);
    if (!this.temporal) return;
    markFresh(true);
    const [x, y] = JITTER[this.frame % JITTER.length];
    const e = camera.projectionMatrix.elements;
    // (+x moves the picture left, +y down: a pixel shows what lies this far from its middle)
    this.u.jitter.value.set(x, -y);
    e[8] += (2 * x) / drawn.x;
    e[9] += (2 * y) / drawn.y;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  /** The camera as it was before `jitter`. */
  still(camera: PerspectiveCamera): void {
    markFresh(false);
    camera.projectionMatrix.copy(this.kept);
    camera.projectionMatrixInverse.copy(this.keptInverse);
  }

  /** After the scene's draw, before the first pass: contact shadows, rays and bounced light. `on` false: photo blur. */
  light(renderer: unknown, camera: PerspectiveCamera, on: boolean): void {
    const { u, fx, sun } = this;
    updateSunShadow(sun);
    setDustLight(this.input.night ? 0 : fx.dustlight);
    u.frame.value = this.temporal ? this.frame : 0;
    u.contact.value = on && this.marching && sun ? fx.contact : 0;
    u.rays.value = on && this.marching && sun ? fx.rays : 0;
    u.bounce.value = on && this.bouncing ? fx.bounce : 0;
    u.shade.value = on && this.marching ? fx.shade : 0;
    u.camWorld.value.copy(camera.matrixWorld);
    camera.getWorldPosition(u.camPos.value);
    this.carBox();
    // The road under the car stands still: the box starts over it, also with the springs pressed.
    const floor = u.carFloor.value;
    if (this.wheels.length) wheelPlane(this.wheels, floor).x -= this.drop;
    else floor.set(this.box.min.y, 0, 0);
    floor.x += CLEAR;
    u.car.value = this.rigid && !this.box.isEmpty() ? 1 : 0;
    if (this.rigid)
      u.toCar.value
        .copy(this.rigid.matrixWorld)
        .invert()
        .multiply(camera.matrixWorld);
    if (sun) {
      this.sunDir
        .setFromMatrixPosition(sun.matrixWorld)
        .sub(this.pos.setFromMatrixPosition(sun.target.matrixWorld))
        .normalize();
      u.sunWorld.value.copy(this.sunDir);
      u.sunView.value
        .copy(this.sunDir)
        .transformDirection(camera.matrixWorldInverse);
      // The sun's colour alone: how strong the rays are is theirs to say, in the picture's own range.
      const { r, g, b } = sun.color;
      const top = Math.max(r, g, b, 1e-3);
      u.sunColor.value.set(r / top, g / top, b / top);
    }
    const p = this.passes;
    if (u.bounce.value > 0 || u.shade.value > 0)
      p.small.render(renderer, this.small);
    if (u.contact.value > 0 || u.rays.value > 0 || u.shade.value > 0) {
      p.sun.render(renderer, this.sunPass);
      p.sunSoft.render(renderer, this.sunSoft);
    }
    if (u.bounce.value > 0) {
      p.bounce.render(renderer, this.bounce);
      p.bounceSoft.render(renderer, this.bounceSoft);
    }
  }

  /** Lays them on the picture (inside the first pass): `c` at `uv` of the whole picture. */
  composite(c: V3, uv: V2): V3 {
    const { u, input } = this;
    const { view } = input;
    const sun = mapFor(this.sunSoft.texture);
    const bounce = mapFor(this.bounceSoft.texture);
    // Half size up to full: the four nearest texels, those at this pixel's distance.
    const up = (map: ReturnType<typeof mapFor>): V4 =>
      Fn(() => {
        const z = view.distance(view.raw(view.texel(uv))).toVar();
        const size = floor(u.size.mul(0.5)).toVar();
        const at = uv.mul(size).sub(0.5).toVar();
        const base = floor(at).toVar();
        const f = fract(at).toVar();
        const sum = vec4(0).toVar();
        const all = float(0).toVar();
        for (const [x, y] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const s = map
            .load(ivec2(clamp(base.add(vec2(x, y)), vec2(0), size.sub(1))))
            .toVar();
          // (blue / alpha: the distance it was made for)
          const zs = (map === sun ? s.b : s.a) as unknown as F;
          const w = (x ? f.x : float(1).sub(f.x))
            .mul(y ? f.y : float(1).sub(f.y))
            .div(abs(zs.sub(z)).div(z.mul(0.03).add(0.05)).add(1))
            .add(1e-5)
            .toVar();
          sum.addAssign(s.mul(w));
          all.addAssign(w);
        }
        return sum.div(all);
      })() as unknown as V4;
    return Fn(() => {
      const out = vec3(c).toVar();
      // (the picture's own brightness: light by day is not exposed yet)
      const exposed = input.estimate
        ? float(1)
        : (toneMappingExposure as unknown as F);
      const s = vec4(1, 0, 0, 1).toVar();
      If(
        u.contact
          .greaterThan(0)
          .or(u.rays.greaterThan(0))
          .or(u.shade.greaterThan(0)),
        () => {
          s.assign(up(sun));
        },
      );
      If(u.contact.greaterThan(0), () => {
        out.mulAssign(mix(1, s.r, min(u.contact, 1)));
      });
      If(u.shade.greaterThan(0), () => {
        // (the sun's own light is not the sky's: what stands in it keeps most of its brightness)
        const l = dot(out, LUMA).mul(exposed);
        const sky = float(1).sub(smoothstep(0.12, 0.6, l).mul(0.75));
        out.mulAssign(pow(s.a, u.shade.mul(sky)));
      });
      If(u.bounce.greaterThan(0), () => {
        const l = dot(out, LUMA).toVar();
        const chroma = min(out.div(max(l, 1e-3)), vec3(2.5));
        // (what already stands in the sun takes little more: the gather knows nothing of that)
        const shade = float(1).sub(smoothstep(0.12, 0.6, l.mul(exposed)));
        out.addAssign(
          up(bounce)
            .rgb.mul(chroma)
            .mul(BOUNCE_ALBEDO)
            .mul(shade.mul(0.75).add(0.25))
            .mul(u.bounce),
        );
      });
      If(u.rays.greaterThan(0), () => {
        out.addAssign(
          u.sunColor.mul(s.g).mul(u.rays.mul(RAY_STRENGTH)).div(exposed),
        );
      });
      return out;
    })() as unknown as V3;
  }

  /** A place in view space lies in the car's box. */
  private onCar(at: V3) {
    const { u } = this;
    const local = u.toCar.mul(vec4(at, 1)).xyz.toVar();
    return u.car
      .greaterThan(0.5)
      .and(local.greaterThan(u.carMin).all())
      .and(local.y.greaterThan(dot(u.carFloor, vec3(1, local.x, local.z))))
      .and(local.lessThan(u.carMax).all());
  }

  /**
   * Where a half-size pass's pixel looks: the middle of one pixel of the picture. Its own middle is the corner of four, and
   * which of them is read there then goes by rounding, which turns over half way down (a line across the screen).
   */
  private pixel(): V2 {
    const { size } = this.input.view;
    return floor(screenUV.mul(size).sub(0.25))
      .add(0.5)
      .div(size) as unknown as V2;
  }

  /** The view-space normal from the depth: the flatter side across and down. */
  private normal(uv: V2, at: V3): V3 {
    const { view } = this.input;
    const px = vec2(1, 1).div(view.size);
    const place = (d: V2): V3 => {
      const q = uv.add(d) as unknown as V2;
      return view.place(q, view.distance(view.raw(view.texel(q))));
    };
    const step = (x: number, y: number): V3 => {
      const a = place(px.mul(vec2(x, y)) as unknown as V2)
        .sub(at)
        .toVar();
      const b = at.sub(place(px.mul(vec2(-x, -y)) as unknown as V2)).toVar();
      return abs(a.z).lessThan(abs(b.z)).select(a, b) as unknown as V3;
    };
    // (y up in view space, down in the picture)
    return normalize(cross(step(1, 0), step(0, -1))) as unknown as V3;
  }

  /** 1 = the sky's light reaches `at`, down to 0 where things stand all round it. */
  private openness(uv: V2, at: V3, z: F, noise: F): F {
    const { view } = this.input;
    const small = mapFor(this.small.texture);
    const across = floor(this.u.size.div(SMALL)).toVar();
    const n = this.normal(uv, at).toVar();
    // (what a few pixels far off cover is metres wide: a tree's whole crown shades itself)
    const reach = clamp(z.mul(0.06), SHADE_REACH, SHADE_REACH_MOST).toVar();
    const radius = clamp(
      abs(view.project(vec3(reach, reach, z.negate()) as never).sub(0.5)),
      vec2(2).div(across),
      vec2(0.12),
    ).toVar();
    const shut = float(0).toVar();
    Loop(SHADE_SAMPLES, ({ i }) => {
      const r = float(i).add(noise).div(SHADE_SAMPLES).toVar();
      const a = float(i)
        .mul(2.39996)
        .add(noise.mul(2 * Math.PI));
      const cell = clamp(
        floor(uv.add(vec2(cos(a), sin(a)).mul(r).mul(radius)).mul(across)),
        vec2(0),
        across.sub(1),
      ).toVar();
      const to = view
        .place(
          cell.add(0.5).div(across) as unknown as V2,
          small.load(ivec2(cell)).a as unknown as F,
        )
        .sub(at)
        .toVar();
      const d = max(length(to), 1e-3).toVar();
      const close = max(float(1).sub(d.div(reach).pow(2)), 0);
      shut.addAssign(max(dot(n, to).div(d).sub(0.12), 0).mul(close));
    });
    return clamp(
      float(1).sub(shut.div(SHADE_SAMPLES).mul(2.4)),
      0.12,
      1,
    ) as unknown as F;
  }

  private sunMarch(): ScreenPass {
    const { u } = this;
    const { view } = this.input;
    return new ScreenPass(
      'real sun',
      Fn(() => {
        const uv = this.pixel().toVar() as unknown as V2;
        const z = view.distance(view.raw(view.texel(uv))).toVar();
        const at = view.place(uv, z as unknown as F).toVar();
        const noise = fract(gradientNoise().add(u.frame.mul(0.618034))).toVar();

        const contact = float(1).toVar();
        // (not on the car: its wing and cage, seen past its panels, would stripe them; the shadow map has its shadows)
        const near = u.contact.greaterThan(0).and(z.lessThan(CONTACT_FAR));
        If(near.and(this.onCar(at as unknown as V3).not()), () => {
          const n = this.normal(uv, at as unknown as V3).toVar();
          const l = u.sunView;
          If(dot(n, l).greaterThan(0.08), () => {
            const world = u.camWorld.mul(vec4(at, 1)).xyz;
            const wn = u.camWorld.mul(vec4(n, 0)).xyz;
            // Only where the shadow map calls it lit: what it already shades is not shaded twice.
            const lit = nearSun(
              world.add(wn.mul(0.1)).add(u.sunWorld.mul(0.15)) as never,
            ).x;
            If(lit.greaterThan(0.5), () => {
              const reach = clamp(z.mul(0.015).add(0.2), 0.2, 0.8).toVar();
              const from = at.add(n.mul(z.mul(0.0015).add(0.01))).toVar();
              const hit = float(0).toVar();
              Loop(CONTACT_STEPS, ({ i }) => {
                const t = float(i)
                  .add(noise)
                  .div(CONTACT_STEPS)
                  .mul(reach)
                  .toVar();
                const q = from.add(l.mul(t)).toVar();
                const quv = view.project(q as unknown as V3).toVar();
                If(
                  q.z
                    .lessThan(-0.2)
                    .and(quv.x.greaterThan(0))
                    .and(quv.x.lessThan(1))
                    .and(quv.y.greaterThan(0))
                    .and(quv.y.lessThan(1)),
                  () => {
                    const seen = view.distance(
                      view.raw(view.texel(quv as unknown as V2)),
                    );
                    const behind = q.z.negate().sub(seen).toVar();
                    If(
                      behind
                        .greaterThan(z.mul(0.0015).add(0.012))
                        .and(behind.lessThan(0.18)),
                      () => {
                        hit.assign(
                          max(
                            hit,
                            float(1).sub(float(i).div(CONTACT_STEPS).mul(0.4)),
                          ),
                        );
                      },
                    );
                  },
                );
              });
              contact.assign(
                float(1).sub(
                  hit
                    .mul(CONTACT_DARK)
                    .mul(
                      float(1).sub(
                        smoothstep(CONTACT_FAR * 0.65, CONTACT_FAR, z),
                      ),
                    ),
                ),
              );
            });
          });
        });

        const open = float(1).toVar();
        If(u.shade.greaterThan(0).and(z.lessThan(SHADE_FAR)), () => {
          // (faded out: a hedge would brighten in one step on the way there)
          open.assign(
            mix(
              this.openness(uv, at as unknown as V3, z, noise),
              1,
              smoothstep(SHADE_FAR * 0.6, SHADE_FAR, z),
            ),
          );
        });

        const glow = float(0).toVar();
        If(u.rays.greaterThan(0), () => {
          const to = u.camWorld.mul(vec4(at, 0)).xyz.toVar();
          const far = length(to).toVar();
          const d = to.div(far).toVar();
          const len = min(far, RAY_FAR).toVar();
          // Forward scattering (Henyey-Greenstein, g 0.7): rays show looking towards the sun, hardly away from it.
          const g = 0.7;
          const phase = float((1 - g * g) / (4 * Math.PI))
            .div(pow(float(1 + g * g).sub(dot(d, u.sunWorld).mul(2 * g)), 1.5))
            .toVar();
          If(phase.greaterThan(0.025), () => {
            const lit = float(0).toVar();
            Loop(RAY_STEPS, ({ i }) => {
              const t = float(i).add(noise).div(RAY_STEPS).mul(len);
              const p = u.camPos.add(d.mul(t)).toVar();
              const near = nearSun(p as never).toVar();
              If(near.y.greaterThan(0.5), () => {
                lit.addAssign(near.x);
              }).Else(() => {
                lit.addAssign(
                  farSun(p as never, vec3(0, 1, 0) as never).x.mul(
                    terrainLight(p as never).x,
                  ),
                );
              });
            });
            const share = lit.div(RAY_STEPS).toVar();
            // Only what the air adds where trees cut it: an open sky keeps the haze it has.
            glow.assign(
              share
                .mul(share)
                .mul(float(1).sub(exp(len.mul(-0.025))))
                .mul(min(phase, 1)),
            );
          });
        });
        return vec4(contact, glow, z, open);
      })(),
    );
  }

  /**
   * The picture's light and distance in one small map. The gather reads places far apart: from the whole picture and its
   * depth each read is one the graphics card has to wait for.
   */
  private shrink(): ScreenPass {
    const { view, encoded } = this.input;
    const scene = mapFor(this.input.scene);
    return new ScreenPass(
      'real small',
      Fn(() => {
        const uv = screenUV.toVar() as unknown as V2;
        const z = view.distance(view.raw(view.texel(uv))).toVar();
        const across = floor(this.u.size.div(SMALL)).toVar();
        const sum = vec3(0).toVar();
        const all = float(0).toVar();
        // (four places in the texel, those at its middle's distance)
        for (const [x, y] of [
          [0, 0],
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          const q = uv.add(vec2(x, y).mul(0.25).div(across)) as unknown as V2;
          const zq = view.distance(view.raw(view.texel(q)));
          const w = float(1)
            .div(abs(zq.sub(z)).div(z.mul(0.03).add(0.05)).add(1))
            .toVar();
          let c = scene.load(ivec2(view.texel(q))).rgb;
          if (encoded) c = sRGBTransferEOTF(c) as unknown as typeof c;
          sum.addAssign(min(c, vec3(8)).mul(w));
          all.addAssign(w);
        }
        return vec4(sum.div(all), z);
      })(),
    );
  }

  /** One bounce of light from what the picture shows: lit surfaces near a pixel light it by where they lie. */
  private gather(): ScreenPass {
    const { u } = this;
    const { view } = this.input;
    const small = mapFor(this.small.texture);
    return new ScreenPass(
      'real bounce',
      Fn(() => {
        const uv = this.pixel().toVar() as unknown as V2;
        const z = view.distance(view.raw(view.texel(uv))).toVar();
        const sum = vec3(0).toVar();
        const across = floor(u.size.div(SMALL)).toVar();
        If(z.lessThan(BOUNCE_FAR), () => {
          const at = view.place(uv, z as unknown as F).toVar();
          const n = this.normal(uv, at as unknown as V3).toVar();
          const turn = fract(gradientNoise().add(u.frame.mul(0.618034)))
            .mul(2 * Math.PI)
            .toVar();
          // The reach in the picture, as uv: what one metre at this distance covers.
          const spread = view
            .project(vec3(BOUNCE_REACH, BOUNCE_REACH, z.negate()) as never)
            .sub(0.5);
          const radius = min(abs(spread), vec2(0.18)).toVar();
          Loop(BOUNCE_SAMPLES, ({ i }) => {
            const r = sqrt(float(i).add(0.5).div(BOUNCE_SAMPLES)).toVar();
            const a = float(i).mul(2.39996).add(turn).toVar();
            const quv = uv
              .add(vec2(cos(a), sin(a)).mul(r).mul(radius))
              .toVar() as unknown as V2;
            If(
              quv.x
                .greaterThan(0)
                .and(quv.x.lessThan(1))
                .and(quv.y.greaterThan(0))
                .and(quv.y.lessThan(1)),
              () => {
                const cell = floor(quv.mul(across)).toVar();
                const s = small.load(ivec2(cell)).toVar();
                const to = view
                  .place(
                    cell.add(0.5).div(across) as unknown as V2,
                    s.a as unknown as F,
                  )
                  .sub(at)
                  .toVar();
                const d = length(to).toVar();
                If(
                  d.greaterThan(0.05).and(d.lessThan(BOUNCE_REACH * 2)),
                  () => {
                    const facing = max(dot(n, to.div(d)).sub(0.05), 0).toVar();
                    If(facing.greaterThan(0), () => {
                      sum.addAssign(
                        s.rgb.mul(facing.div(d.mul(d).mul(0.4).add(1))),
                      );
                    });
                  },
                );
              },
            );
          });
        });
        return vec4(sum.div(BOUNCE_SAMPLES).mul(2), z);
      })(),
    );
  }

  /** The noise of a half-size pass smoothed out, within surfaces at one distance. */
  private soften(
    name: string,
    from: WebGLRenderTarget,
    sun: boolean,
  ): ScreenPass {
    const src = mapFor(from.texture);
    const { u } = this;
    return new ScreenPass(
      name,
      Fn(() => {
        const size = floor(u.size.mul(0.5)).toVar();
        const p = screenCoordinate.xy.toVar();
        const c = src.load(ivec2(p)).toVar();
        const z = (sun ? c.b : c.a) as unknown as F;
        const sum = vec4(0).toVar();
        const all = float(0).toVar();
        for (let y = -1; y <= 1; y++)
          for (let x = -1; x <= 1; x++) {
            const s = src
              .load(ivec2(clamp(p.add(vec2(x, y)), vec2(0), size.sub(1))))
              .toVar();
            const zs = (sun ? s.b : s.a) as unknown as F;
            const w = float((x ? 1 : 2) * (y ? 1 : 2))
              .div(abs(zs.sub(z)).div(z.mul(0.02).add(0.05)).add(1))
              .toVar();
            sum.addAssign(s.mul(w));
            all.addAssign(w);
          }
        const out = sum.div(all);
        // (the distance stays its own)
        return sun
          ? vec4(out.r, out.g, z, out.a)
          : vec4(out.rgb, z as unknown as F);
      })(),
    );
  }

  /**
   * Blends this frame's picture with the last one (Karis 2014, Salvi's variance clipping): the last frame's pixel is
   * found by the depth and how the camera (or the car) moved, and held to the colours around it now.
   */
  private resolvePass(): ScreenPass {
    const { u } = this;
    const { view } = this.input;
    const tame = (c: V3): V3 => c.div(brightest(c).add(1)) as unknown as V3;
    const toYc = (c: V3): V3 =>
      vec3(
        dot(c, vec3(0.25, 0.5, 0.25)),
        dot(c, vec3(0.5, 0, -0.5)),
        dot(c, vec3(-0.25, 0.5, -0.25)),
      ) as unknown as V3;
    const fromYc = (c: V3): V3 =>
      vec3(
        c.x.add(c.y).sub(c.z),
        c.x.add(c.z),
        c.x.sub(c.y).sub(c.z),
      ) as unknown as V3;
    const past = this.from;
    const now = this.now;
    return new ScreenPass(
      'real temporal',
      Fn(() => {
        const size = u.size;
        const uv = screenUV.toVar() as unknown as V2;
        const drawn = u.drawn;
        // The nearest of a pixel and its four neighbours: an edge moves with what is in front.
        const z = view.distance(view.raw(view.texel(uv))).toVar();
        const nuv = vec2(uv).toVar();
        for (const [x, y] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const quv = uv.add(vec2(x, y).div(drawn)) as unknown as V2;
          const zq = view.distance(view.raw(view.texel(quv))).toVar();
          If(zq.lessThan(z), () => {
            z.assign(zq);
            nuv.assign(quv);
          });
        }
        const at = view.place(nuv as unknown as V2, z as unknown as F).toVar();
        const clip = u.reproject.mul(vec4(at, 1)).toVar();
        const car = this.onCar(at as unknown as V3).toVar();
        If(car, () => {
          clip.assign(u.reprojectCar.mul(vec4(at, 1)));
        });
        const was = vec2(
          clip.x.div(clip.w).mul(0.5).add(0.5),
          float(0.5).sub(clip.y.div(clip.w).mul(0.5)),
        )
          .add(uv.sub(nuv))
          .toVar();

        // This frame's samples round the pixel, each where the jitter took it: `cur` from those within the pixel, `wide`
        // as a plain stretch (all there is where nothing is kept from before).
        const at0 = uv.mul(drawn).toVar();
        const base = floor(at0).toVar();
        const ratio = size.x.div(drawn.x);
        const cur = vec3(0).toVar();
        const wide = vec3(0).toVar();
        const near = float(1e-5).toVar();
        const all = float(1e-5).toVar();
        const m1 = vec3(0).toVar();
        const m2 = vec3(0).toVar();
        for (let y = -1; y <= 1; y++)
          for (let x = -1; x <= 1; x++) {
            const t = clamp(
              base.add(vec2(x, y)),
              vec2(0),
              drawn.sub(1),
            ).toVar();
            const s = toYc(
              tame(now.load(ivec2(t)).rgb as unknown as V3),
            ).toVar();
            const o = t.add(0.5).add(u.jitter).sub(at0);
            const d = dot(o, o).toVar();
            const w = exp(d.mul(-2.3)).toVar();
            const n = exp(d.mul(ratio.mul(ratio)).mul(-2.3)).toVar();
            wide.addAssign(s.mul(w));
            all.addAssign(w);
            cur.addAssign(s.mul(n));
            near.addAssign(n);
            m1.addAssign(s);
            m2.addAssign(s.mul(s));
          }
        m1.divAssign(9);
        const sd = sqrt(max(m2.div(9).sub(m1.mul(m1)), vec3(0))).toVar();

        wide.divAssign(all);
        cur.assign(mix(wide, cur.div(near), clamp(near.mul(4), 0, 1)));

        const out = vec3(wide).toVar();
        const ok = u.history
          .greaterThan(0.5)
          .and(clip.w.greaterThan(0))
          .and(was.x.greaterThan(0))
          .and(was.x.lessThan(1))
          .and(was.y.greaterThan(0))
          .and(was.y.lessThan(1));
        If(ok, () => {
          // Catmull-Rom with five linear samples: the history stays sharp while it moves.
          const sp = was.mul(size).toVar();
          const t1 = floor(sp.sub(0.5)).add(0.5).toVar();
          const f = sp.sub(t1).toVar();
          const w0 = f.mul(f.mul(float(1).sub(f.mul(0.5))).sub(0.5)).toVar();
          const w1 = f.mul(f).mul(f.mul(1.5).sub(2.5)).add(1).toVar();
          const w2 = f.mul(f.mul(float(2).sub(f.mul(1.5))).add(0.5)).toVar();
          const w3 = f.mul(f).mul(f.mul(0.5).sub(0.5)).toVar();
          const w12 = w1.add(w2).toVar();
          const t0 = t1.sub(1).div(size);
          const t3 = t1.add(2).div(size);
          const t12 = t1.add(w2.div(w12)).div(size);
          const sum = vec4(0).toVar();
          const tap = (x: unknown, y: unknown, w: F) => {
            sum.addAssign(
              vec4(
                past
                  .sample(vec2(x as F, y as F))
                  .level(0)
                  .rgb.mul(w),
                w,
              ),
            );
          };
          tap(t12.x, t0.y, w12.x.mul(w0.y) as unknown as F);
          tap(t0.x, t12.y, w0.x.mul(w12.y) as unknown as F);
          tap(t12.x, t12.y, w12.x.mul(w12.y) as unknown as F);
          tap(t3.x, t12.y, w3.x.mul(w12.y) as unknown as F);
          tap(t12.x, t3.y, w12.x.mul(w3.y) as unknown as F);
          const h = toYc(
            tame(max(sum.rgb.div(sum.w), vec3(0)) as unknown as V3),
          ).toVar();
          // Held to the colours around the pixel now (towards their mean): what left the picture cannot trail. The mean is
          // that round this pixel, not round the drawn pixel it lies in: off centre, a lower render scale loses fine detail.
          const reach = sd.mul(1.1).add(1e-4).toVar();
          const off = h.sub(wide).toVar();
          const k = max(
            abs(off.x).div(reach.x),
            max(abs(off.y).div(reach.y), abs(off.z).div(reach.z)),
          );
          const held = wide.add(off.div(max(k, 1))).toVar();
          // Where something else stood a frame ago (the depth does not match) nothing is kept.
          const kept = past.load(ivec2(was.mul(size))).a.toVar();
          const zWas = abs(kept);
          const same = float(1)
            .sub(
              smoothstep(
                clip.w.mul(0.08).add(0.2),
                clip.w.mul(0.2).add(0.5),
                abs(zWas.sub(clip.w)),
              ),
            )
            .toVar();
          // Road the car stood before a frame ago: a bumper is too near it for the depth to tell.
          If(car.not().and(kept.lessThan(0)), () => {
            same.assign(0);
          });
          const moved = length(uv.sub(was).mul(size));
          // (a frame that has no sample near this pixel says little about it)
          const share = mix(0.1, 0.25, clamp(moved.div(30), 0, 1)).mul(
            clamp(near, 0.25, 1),
          );
          // Rain is new in every frame (`markFresh`).
          const rain = clamp(now.load(ivec2(base)).a.mul(-8), 0, 0.9);
          out.assign(
            mix(wide, mix(cur, held, max(share, rain).oneMinus()), same),
          );
        });
        const light = max(fromYc(out as unknown as V3), vec3(0)).toVar();
        return vec4(
          light.div(
            float(1).sub(min(brightest(light as unknown as V3), 0.999)),
          ),
          // (the distance, below zero on the car)
          car.select(z.negate(), z),
        );
      })(),
    );
  }

  /** The car's box in its own space: what lies in it moves with it. */
  private carBox(): void {
    if (this.boxed || !this.rigid) return;
    this.boxed = true;
    carBounds(this.rigid, this.box);
    if (this.box.isEmpty()) return;
    this.u.carMin.value.copy(this.box.min).addScalar(-0.05);
    this.drop = this.wheels.length
      ? wheelPlane(this.wheels, this.pos).x - this.box.min.y
      : 0;
    this.u.carMax.value.copy(this.box.max).addScalar(0.05);
  }

  /** Where this frame's pixels were a frame ago. */
  private move(camera: PerspectiveCamera, dt: number): void {
    const { u, last } = this;
    camera.getWorldPosition(this.pos);
    camera.getWorldDirection(this.dir);
    // (a cut: further or round faster than any camera goes)
    const cut =
      this.pos.distanceTo(last.pos) > 150 * Math.max(dt, 1 / 240) ||
      this.dir.angleTo(last.dir) > 0.35;
    u.history.value = last.fresh || cut ? 0 : 1;
    if (cut) this.taken = 0;
    u.reproject.value.multiplyMatrices(last.viewProj, camera.matrixWorld);
    const rigid = this.rigid;
    if (rigid) {
      // (`toCar`: `light`, earlier in the frame)
      u.reprojectCar.value
        .multiplyMatrices(last.viewProj, last.rigid)
        .multiply(u.toCar.value);
      last.rigid.copy(rigid.matrixWorld);
    }
    last.viewProj.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    last.pos.copy(this.pos);
    last.dir.copy(this.dir);
    last.fresh = false;
  }

  /** `src` anti-aliased with the frames before (the camera as `still` left it). */
  resolve(
    renderer: unknown,
    src: Texture,
    camera: PerspectiveCamera,
    drawn: Vector2,
    dt: number,
  ): Texture {
    this.u.drawn.value.copy(drawn);
    this.move(camera, dt);
    const to = this.history[1 - this.at];
    this.now.value = src;
    this.from.value = this.history[this.at].texture;
    this.passes.resolve.render(renderer, to);
    this.at = 1 - this.at;
    this.taken++;
    return to.texture;
  }

  /** The picture's log mean, on a grid weighted to the middle, and the exposure eased towards what it asks for. */
  private meterPass() {
    const { u } = this;
    const { estimate, view } = this.input;
    const src = this.measured;
    const store = storage(this.exposure, 'float');
    const [across, down] = [32, 18];
    return Fn(() => {
      const sum = float(0).toVar();
      const all = float(0).toVar();
      const carSum = float(0).toVar();
      const carAll = float(0).toVar();
      Loop(across * down, ({ i }) => {
        const n = int(i);
        const uv = vec2(
          float(n.mod(int(across)))
            .add(0.5)
            .div(across),
          float(n.div(int(across)))
            .add(0.5)
            .div(down),
        ).toVar();
        const c = max(
          src.load(ivec2(uv.mul(u.size))).rgb as unknown as V3,
          vec3(0),
        ).toVar();
        // (near enough the picture's brightness; the tone mapping itself reads the screen position: not in compute)
        const x = estimate ? c : c.mul(toneMappingExposure as unknown as F);
        const shown = x.div(brightest(x as unknown as V3).add(1));
        const w = float(1.2)
          .sub(length(uv.sub(vec2(0.5, 0.55))))
          .toVar();
        const bright = log2(max(dot(shown, LUMA), 0.004)).toVar();
        // (the car's own paint says nothing about the light: a white one would darken the road)
        If(u.meter.greaterThan(0), () => {
          const z = view.distance(
            view.raw(view.texel(uv as unknown as V2)),
          ) as unknown as F;
          If(this.onCar(view.place(uv as unknown as V2, z)), () => {
            carSum.addAssign(bright.mul(w));
            carAll.addAssign(w);
            w.assign(0);
          });
        });
        sum.addAssign(bright.mul(w));
        all.addAssign(w);
      });
      // (the car nearly all over the picture: the little left says less than the whole)
      const whole = all.add(carAll).toVar();
      const mean = exp2(
        mix(
          sum.add(carSum).div(whole),
          sum.div(max(all, 1e-3)),
          smoothstep(0.03, 0.15, all.div(whole)),
        ),
      ).toVar();
      const want = clamp(
        pow(float(KEY).div(mean), u.exposing.mul(FOLLOW)),
        DARKEST,
        BRIGHTEST,
      ).toVar();
      const was = store.element(0).toVar();
      // Down fast into a bright scene, up slowly into the dark, as an eye or a camera does.
      const rate = want.lessThan(was).select(float(3), float(1.3));
      const next = u.restart
        .greaterThan(0.5)
        .or(was.lessThanEqual(0))
        .select(
          want,
          mix(was, want, float(1).sub(exp(u.dt.mul(rate).negate()))),
        );
      store.element(0).assign(next);
      // (the mean it was measured at: read back only by hand, to set `KEY`)
      store.element(1).assign(mean);
    })().compute(1);
  }

  /** Measures `src` (the picture the last pass shows) and moves the exposure. */
  expose(renderer: unknown, src: Texture, dt: number): void {
    const { u } = this;
    u.exposing.value = this.exposing ? this.fx.autoexp : 0;
    u.meter.value = this.fx.meter;
    if (!this.exposing) return;
    this.measured.value = src;
    u.dt.value = dt;
    void (renderer as WebGPURenderer).compute(this.meter as never);
    u.restart.value = 0;
  }

  /** The brightness of a place as the regions count it (stops, exposed). */
  private stops(c: V3): F {
    const exposed = this.input.estimate
      ? float(1)
      : (toneMappingExposure as unknown as F);
    return log2(clamp(dot(c, LUMA).mul(exposed), 2 ** -10, 4)) as unknown as F;
  }

  /** `judged` made small, and the guided filter's two rounds of blur over it. */
  private regionPasses(): ScreenPass[] {
    const blur = (i: number, x: number, y: number, fit: boolean) => {
      const src = mapFor(this.regions[i].texture);
      return new ScreenPass(
        `real regions ${i + 1}`,
        Fn(() => {
          const px = vec2(x, y).mul(
            vec2(this.u.size.y.div(this.u.size.x), 1).div(REGION_ROWS),
          );
          const sum = vec2(0).toVar();
          let all = 0;
          for (let k = -REGION_BLUR; k <= REGION_BLUR; k++) {
            const w = Math.exp(-2 * (k / REGION_BLUR) ** 2);
            all += w;
            sum.addAssign(
              src
                .sample(screenUV.add(px.mul(k)))
                .level(0)
                .rg.mul(w),
            );
          }
          sum.divAssign(all);
          if (!fit) return vec4(sum, 0, 1);
          // Where a window holds an edge the region follows the picture (slope 1), else it is the window's mean.
          const spread = max(sum.y.sub(sum.x.mul(sum.x)), 0);
          const slope = spread.div(spread.add(REGION_EDGE)).toVar();
          return vec4(slope, sum.x.mul(slope.oneMinus()), 0, 1);
        })(),
      );
    };
    const first = new ScreenPass(
      'real regions 0',
      Fn(() => {
        const px = vec2(this.u.size.y.div(this.u.size.x), 1).div(REGION_ROWS);
        const sum = vec2(0).toVar();
        for (let y = 0; y < 4; y++)
          for (let x = 0; x < 4; x++) {
            const at = vec2((x - 1.5) / 4, (y - 1.5) / 4);
            const s = this.stops(
              this.judged.sample(screenUV.add(px.mul(at))).level(0)
                .rgb as unknown as V3,
            ).toVar();
            sum.addAssign(vec2(s, s.mul(s)));
          }
        return vec4(sum.div(16), 0, 1);
      })(),
    );
    return [
      first,
      blur(0, 1, 0, false),
      blur(1, 0, 1, true),
      blur(2, 1, 0, false),
      blur(3, 0, 1, false),
    ];
  }

  /** Measures the regions of `src` (the picture the last pass shows) for `lift`. */
  balance(renderer: unknown, src: Texture): void {
    const on = !this.input.night && this.fx.local > 0;
    this.u.local.value = on ? this.fx.local : 0;
    if (!on) return;
    this.judged.value = src;
    const r = this.regions;
    this.passes.regions.forEach((p, i) => p.render(renderer, r[REGION_TO[i]]));
  }

  /** What a pixel of colour `c` at `uv` is brightened by: its region's share of the way out of the dark. */
  lift(c: V3, uv: V2): F {
    const k = float(1).toVar();
    If(this.u.local.greaterThan(0), () => {
      const f = mapFor(this.regions[0].texture).sample(uv).level(0);
      const region = f.r.mul(this.stops(c)).add(f.g);
      const under = max(float(Math.log2(REGION_FROM)).sub(region), 0);
      // (eased in from nothing, and towards the most)
      const up = under.mul(under).div(under.add(1)).mul(REGION_SHARE);
      k.assign(exp2(up.div(up.div(REGION_MOST).add(1)).mul(this.u.local)));
    });
    return k as unknown as F;
  }

  /** What the last pass multiplies the picture by. */
  gain(): F {
    const store = storage(this.exposure, 'float').toReadOnly();
    const k = store.element(0);
    return this.u.exposing
      .greaterThan(0)
      .and(k.greaterThan(0))
      .select(k, float(1)) as unknown as F;
  }

  dispose(): void {
    for (const t of [
      this.sunPass,
      this.sunSoft,
      this.small,
      this.bounce,
      this.bounceSoft,
      ...this.regions,
      ...this.history,
    ])
      t.dispose();
    for (const p of Object.values(this.passes).flat()) p.dispose();
    (this.meter as unknown as { dispose(): void }).dispose();
    updateSunShadow(null);
    setDustLight(0);
    this.carShadow?.dispose();
  }
}
