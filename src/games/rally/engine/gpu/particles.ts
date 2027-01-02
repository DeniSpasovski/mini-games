import {
  BufferAttribute,
  Color,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  Vector3,
  type Texture,
} from 'three';
import { NodeMaterial } from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  Discard,
  dot,
  exp,
  float,
  floor,
  Fn,
  If,
  length,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  sin,
  smoothstep,
  sqrt,
  texture,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Particles } from '../../game/dust';
import { finish } from './output';
import { own } from './pass';
import { dustLight, nearSun } from './sun-shadow';
import {
  canopyCoverByVertex,
  particleSun,
  uniformOf,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

/** Floats a particle: where, when and how it started (`emit`). */
const STRIDE = 22;

/**
 * Dust and spray for `WebGPURenderer` (game/dust.ts `ParticleSystem`, same looks). A particle's whole life follows from
 * how it started: the vertex shader works out its place, size, turn and fade from its age, so a frame costs the CPU
 * nothing and only new particles are uploaded.
 */
export class GpuParticles implements Particles {
  readonly points: Mesh<InstancedBufferGeometry, NodeMaterial>;
  hold = false;
  private readonly data: Float32Array;
  private readonly buffer: InstancedInterleavedBuffer;
  private next = 0;
  private used = 0;
  private now = 0;
  /** When the last particle is gone. */
  private over = -1;
  /** How far the breeze has carried everything so far (m). */
  private readonly drift = { x: 0, z: 0 };
  private wind = { x: 0, z: 0 };
  private readonly u = {
    now: own(0),
    drag: own(1.6),
    gravity: own(-0.3),
    drift: own(new Vector3()),
    hold: own(0),
    gain: own(1),
    /** The camera's velocity (m/s) and how long its shutter is open (s, 0 = sharp drops). */
    camera: own(new Vector3()),
    shutter: own(0),
  };
  private readonly light = {
    sun: { value: new Color(0, 0, 0) },
    ambient: { value: new Color(1, 1, 1) },
    head: { value: new Color(0, 0, 0) },
    headPos: { value: new Vector3() },
    headDir: { value: new Vector3(0, 0, 1) },
    tail: { value: new Color(0, 0, 0) },
    tailPos: { value: new Vector3() },
  };

  constructor(
    readonly max: number,
    map: Texture,
    private readonly floor?: (x: number, z: number) => number,
  ) {
    this.data = new Float32Array(max * STRIDE);
    this.buffer = new InstancedInterleavedBuffer(this.data, STRIDE, 1);
    const g = new InstancedBufferGeometry();
    g.setAttribute(
      'position',
      new BufferAttribute(
        new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]),
        3,
      ),
    );
    g.setIndex([0, 1, 2, 2, 1, 3]);
    ['pFrom', 'pSpeed', 'pColor', 'pSize', 'pFloor'].forEach((name, i) =>
      g.setAttribute(
        name,
        new InterleavedBufferAttribute(this.buffer, 4, i * 4),
      ),
    );
    g.setAttribute('pWind', new InterleavedBufferAttribute(this.buffer, 2, 20));
    g.instanceCount = 0;
    const m = this.material(map);
    this.points = new Mesh(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  private material(map: Texture): NodeMaterial {
    const { u } = this;
    const col = (k: keyof GpuParticles['light']) =>
      uniformOf(this.light[k], 'vec3');
    const m = new NodeMaterial();
    m.name = 'particles';
    m.transparent = true;
    m.depthWrite = false;
    m.fog = false;
    const from = attribute<'vec4'>('pFrom', 'vec4');
    const speed = attribute<'vec4'>('pSpeed', 'vec4');
    const color = attribute<'vec4'>('pColor', 'vec4');
    const shape = attribute<'vec4'>('pSize', 'vec4');
    const ground = attribute<'vec4'>('pFloor', 'vec4');
    const born = attribute<'vec2'>('pWind', 'vec2');

    const vAlpha = varyingProperty('float', 'pAlpha');
    const vWorld = varyingProperty('vec3', 'pWorld');
    const vSize = varyingProperty('float', 'pWide');
    const vFloor = varyingProperty('float', 'pAbove');
    const vTurn = varyingProperty('vec2', 'pTurn');
    const vCell = varyingProperty('vec2', 'pCell');
    const vLit = varyingProperty('vec2', 'pLit');
    const vSun = varyingProperty('vec2', 'pSunAcross');
    const vUp = varyingProperty('vec2', 'pUp');
    const vColor = varyingProperty('vec3', 'pTint');
    // (screen x right, y up, -1..1)
    const corner = varying(positionGeometry.xy, 'pCorner') as unknown as V2;

    m.vertexNode = Fn(() => {
      const age = u.now.sub(from.w).toVar();
      const life = max(speed.w, 1e-3).toVar();
      const t = age.div(life).toVar();
      const out = vec4(2, 2, 2, 1).toVar();
      If(t.greaterThanEqual(0).and(t.lessThan(1)), () => {
        // Air drag and a pull down, worked out for this age.
        const k = max(u.drag, 1e-3).toVar();
        const gone = float(1)
          .sub(exp(k.mul(age).negate()))
          .div(k)
          .toVar();
        const fall = vec3(0, u.gravity.div(k), 0).toVar();
        const at = from.xyz
          .add(speed.xyz.sub(fall).mul(gone))
          .add(fall.mul(age))
          .toVar();
        at.addAssign(vec3(u.drift.x.sub(born.x), 0, u.drift.z.sub(born.y)));
        const size = shape.x
          .add(shape.y.mul(life).mul(t.sub(t.mul(t).mul(0.5))))
          .toVar();
        // Quick fade in, long fade out (hanging dust: slow in, hold, out late).
        const rest = float(1).sub(t);
        vAlpha.assign(
          color.w.mul(
            u.hold
              .greaterThan(0.5)
              .select(
                min(t.mul(4), 1).mul(float(1).sub(t.mul(t))),
                min(t.mul(8), 1).mul(rest).mul(rest),
              ),
          ),
        );
        const a = shape.z.add(shape.w.mul(age));
        vTurn.assign(vec2(cos(a), sin(a)));
        vCell.assign(vec2(ground.x.mod(2), floor(ground.x.div(2))).mul(0.5));
        vColor.assign(color.rgb);
        vWorld.assign(at);
        vSize.assign(size);
        // The surface it fades into: at its start, half way and at its end.
        vFloor.assign(
          at.y.sub(
            t
              .lessThan(0.5)
              .select(
                mix(ground.y, ground.z, t.mul(2)),
                mix(ground.z, ground.w, t.mul(2).sub(1)),
              ),
          ),
        );
        // (how far its right and up rise in the world)
        vUp.assign(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xy);
        vSun.assign(cameraViewMatrix.mul(vec4(ws.sunDir, 0)).xy);
        const inSun = float(particleSun(at as unknown as V3)).toVar();
        // `?dustlight=1`: the trees' and the car's own shadows darken the dust too.
        If(dustLight.greaterThan(0), () => {
          inSun.mulAssign(
            mix(1, nearSun(at as never).x, min(dustLight, 1).mul(0.85)),
          );
        });
        vLit.assign(
          vec2(inSun, float(1).sub(canopyCoverByVertex(at.xz).mul(0.45))),
        );
        const eye = vec4(cameraViewMatrix.mul(vec4(at, 1))).toVar();
        // (a sprite nearer than half a metre stops growing)
        const near = eye.z.negate().div(max(eye.z.negate(), 0.5));
        // Flying water smears along its way across the picture while the shutter is open, and thins out as it does.
        const along = vec2(0, 1).toVar();
        const smear = float(0).toVar();
        If(u.shutter.greaterThan(0), () => {
          const v = speed.xyz
            .sub(fall)
            .mul(exp(k.mul(age).negate()))
            .add(fall)
            .sub(u.camera);
          const seen = cameraViewMatrix.mul(vec4(v, 0)).toVar();
          // (a drop that nears the camera also runs away from the picture's middle)
          const over = seen.xy
            .add(eye.xy.mul(seen.z).div(max(eye.z.negate(), 0.5)))
            .toVar();
          const fast = length(over).toVar();
          If(fast.greaterThan(0.1), () => {
            along.assign(over.div(fast));
            smear.assign(min(fast.mul(u.shutter), 0.5));
          });
        });
        const across = vec2(along.y, along.x.negate()).toVar();
        const long = smear.div(max(size, 1e-3)).add(1).toVar();
        vAlpha.divAssign(sqrt(long));
        eye.xy.addAssign(
          across
            .mul(positionGeometry.x)
            .add(along.mul(positionGeometry.y).mul(long))
            .mul(size)
            .mul(0.5)
            .mul(max(near, 0)),
        );
        // (the sprite's own right and up, as seen)
        vUp.assign(vec2(dot(vUp, across), dot(vUp, along).mul(long)));
        vSun.assign(vec2(dot(vSun, across), dot(vSun, along)));
        out.assign(cameraProjectionMatrix.mul(eye));
      });
      return out;
    })() as unknown as V4;

    const puffs = texture(map);
    m.fragmentNode = Fn(() => {
      const q = corner.mul(0.5).toVar();
      const pc = vec2(
        vTurn.x.mul(q.x).add(vTurn.y.mul(q.y)),
        vTurn.x.mul(q.y).sub(vTurn.y.mul(q.x)),
      ).add(0.5);
      // This particle's puff in the 2 x 2 atlas (each cell fades to 0 at its border).
      const dens = puffs.sample(vCell.add(clamp(pc, 0, 1).mul(0.5))).a.toVar();
      // (over 1 = water: a solid core with a crisp edge)
      const a = min(dens.mul(vAlpha), 1).toVar();
      // Soft edge on the floor: this pixel's height above it on the camera-facing sprite.
      a.mulAssign(
        smoothstep(
          0,
          min(vSize.mul(0.3), 0.8),
          vFloor.add(dot(q, vUp).mul(vSize)),
        ),
      );
      Discard(a.lessThan(0.01));
      const ray = vWorld.sub(cameraPosition);
      const toSun = max(dot(normalize(ray), ws.sunDir), 0).toVar();
      const two = toSun.mul(toSun);
      const fwd = two.mul(two).mul(toSun);
      // The side towards the sun lit, the thick far side in the puff's own shade, thin edges glowing against the light.
      const thick = clamp(dens.mul(1.4), 0, 1).toVar();
      const sunSide = clamp(dot(corner, vSun).mul(0.7).add(0.5), 0, 1);
      const body = mix(1, sunSide.mul(0.6).add(0.5), thick);
      // (`?dustlight=1`: the sunlit dust glows more against the light, where the shadows leave it in the sun)
      const scatter = body
        .mul(0.75)
        .add(
          fwd
            .mul(dustLight.mul(1.4).add(1.6))
            .mul(float(1.25).sub(thick.mul(0.55))),
        )
        .mul(vLit.x);
      const sky = clamp(corner.y.add(0.5), 0, 1)
        .mul(0.22)
        .add(0.82)
        .mul(vLit.y);
      // Inside the headlight beam, and red right behind the tail lamps (night).
      const toP = vWorld.sub(col('headPos')).toVar();
      const dHead = max(length(toP), 0.5).toVar();
      const head = col('head')
        .mul(smoothstep(0.9, 0.97, dot(toP.div(dHead), col('headDir'))))
        .mul(float(6).div(dHead.mul(0.08).add(1)));
      const back = vWorld.sub(col('tailPos')).toVar();
      const tail = col('tail').mul(
        float(2.5).div(dot(back, back).mul(0.3).add(1)),
      );
      const lit = vColor
        .mul(u.gain)
        .mul(
          col('ambient')
            .mul(sky)
            .add(col('sun').mul(scatter))
            .add(head)
            .add(tail),
        );
      return vec4(lit, a);
    })();
    finish(m, {
      additive: false,
      at: vWorld as unknown as V3,
      depth: cameraViewMatrix.mul(vec4(vWorld, 1)).z.negate() as unknown as F,
      first: true,
    });
    return m;
  }

  setHeadlight(color: Color, pos: Vector3, dir: Vector3): void {
    this.light.head.value.copy(color);
    this.light.headPos.value.copy(pos);
    this.light.headDir.value.copy(dir);
  }

  setTaillight(color: Color, pos: Vector3): void {
    this.light.tail.value.copy(color);
    this.light.tailPos.value.copy(pos);
  }

  setLight(sun: Color, ambient: Color): void {
    this.light.sun.value.copy(sun);
    this.light.ambient.value.copy(ambient);
  }

  setGain(k: number): void {
    this.u.gain.value = k;
  }

  setShutter(seconds: number, camera: Vector3): void {
    this.u.shutter.value = seconds;
    this.u.camera.value.copy(camera);
  }

  /** (The sprites are sized in metres: nothing to follow.) */
  setViewport(): void {}

  emit(
    p: Vector3,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    grow: number,
    life: number,
    color: Color,
    alpha: number,
  ): void {
    const i = this.next;
    this.next = (i + 1) % this.max;
    this.used = Math.max(this.used, i + 1);
    const k = Math.max(1e-3, this.u.drag.value);
    const floorAt = (age: number): number => {
      if (!this.floor) return -1e6;
      const gone = (1 - Math.exp(-k * age)) / k;
      return this.floor(
        p.x + vx * gone + this.wind.x * age,
        p.z + vz * gone + this.wind.z * age,
      );
    };
    const o = i * STRIDE;
    // prettier-ignore
    this.data.set([
      p.x, p.y, p.z, this.now,
      vx, vy, vz, life,
      color.r, color.g, color.b, alpha,
      size, grow, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 1.2,
      Math.floor(Math.random() * 4), floorAt(0), floorAt(life / 2), floorAt(life),
      this.drift.x, this.drift.z,
    ], o);
    this.buffer.addUpdateRange(o, STRIDE);
    this.buffer.needsUpdate = true;
    this.over = Math.max(this.over, this.now + life);
  }

  update(dt: number, drag = 1.6, gravity = -0.3, windX = 0, windZ = 0): void {
    this.now += dt;
    this.wind.x = windX;
    this.wind.z = windZ;
    this.drift.x += windX * dt;
    this.drift.z += windZ * dt;
    const { u } = this;
    u.now.value = this.now;
    u.drag.value = drag;
    u.gravity.value = gravity;
    u.drift.value.set(this.drift.x, 0, this.drift.z);
    u.hold.value = this.hold ? 1 : 0;
    this.points.geometry.instanceCount = this.now < this.over ? this.used : 0;
  }

  get aliveCount(): number {
    let n = 0;
    for (let i = 0; i < this.used; i++)
      if (this.now - this.data[i * STRIDE + 3] < this.data[i * STRIDE + 7]) n++;
    return n;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
