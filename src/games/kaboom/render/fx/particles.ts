import {
  AddEquation,
  BoxGeometry,
  BufferGeometry,
  CustomBlending,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type IUniform,
} from 'three';
import { gpuMaterial } from '../../../../shared/gpu/switch';
import { PUFF_GLSL, puffAtlas } from './puff-atlas';
import type { FxTint } from '../themes/theme';

/**
 * Particle kinds. Sprites face the camera (fire, dust, smoke, flash), sparks are streaks stretched along their motion,
 * ring / scorch lie flat on the floor, splinters are little lit boards.
 */
export type ParticleKind =
  | 'fire'
  | 'dust'
  | 'splinter'
  | 'spark'
  | 'smoke'
  | 'flash'
  | 'ring'
  | 'scorch';

/** Shared clock for every FX shader: one uniform written once per frame. */
export type TimeUniform = IUniform<number>;

/** The level's non-fire colours (dust, splinters, scorch): one uniform bundle shared by every pool (`Fx.setTint`). */
export interface ParticleTint {
  uDustDark: IUniform<Vector3>;
  uDustLight: IUniform<Vector3>;
  uWood0: IUniform<Vector3>;
  uWood1: IUniform<Vector3>;
  uWood2: IUniform<Vector3>;
  uScorch: IUniform<Vector3>;
}

export function makeTint(): ParticleTint {
  const v = () => ({ value: new Vector3() });
  return {
    uDustDark: v(),
    uDustLight: v(),
    uWood0: v(),
    uWood1: v(),
    uWood2: v(),
    uScorch: v(),
  };
}

export function applyTint(t: ParticleTint, c: FxTint): void {
  t.uDustDark.value.set(...c.dustDark);
  t.uDustLight.value.set(...c.dustLight);
  t.uWood0.value.set(...c.wood[0]);
  t.uWood1.value.set(...c.wood[1]);
  t.uWood2.value.set(...c.wood[2]);
  t.uScorch.value.set(...c.scorch);
}

/** Quarry's dust, splinters and scorch: the look every other level starts from. */
export const QUARRY_FX: FxTint = {
  dustDark: [0.66, 0.58, 0.47],
  dustLight: [0.98, 0.93, 0.82],
  wood: [
    [0.82, 0.56, 0.28],
    [0.62, 0.4, 0.19],
    [0.9, 0.7, 0.4],
  ],
  scorch: [0.07, 0.05, 0.04],
};

const TINT_GLSL = /* glsl */ `
  uniform vec3 uDustDark;
  uniform vec3 uDustLight;
  uniform vec3 uWood0;
  uniform vec3 uWood1;
  uniform vec3 uWood2;
  uniform vec3 uScorch;
`;

export const KIND_ID = {
  fire: 0,
  dust: 1,
  splinter: 2,
  spark: 3,
  smoke: 4,
  flash: 5,
  ring: 6,
  scorch: 7,
} as const satisfies Record<ParticleKind, number>;

/** Draw order among the see-through FX: scorch under everything, then ring, smoke / dust, fire, sparks, flash on top. */
const ORDER: Record<ParticleKind, number> = {
  scorch: 1,
  ring: 2,
  dust: 3,
  smoke: 3,
  splinter: 3,
  fire: 5,
  spark: 6,
  flash: 7,
};

const VERT = /* glsl */ `
  uniform float uTime;
  ${TINT_GLSL}
  attribute vec4 aSpawn; // xyz = spawn position, w = spawn time
  attribute vec4 aVel;   // xyz = velocity, w = life (s)
  attribute vec4 aMisc;  // x = size, y = spin (rad/s), z = seed, w = gravity (negative = rises)
  varying vec2 vUv;
  varying float vK;
  varying float vSeed;
  varying vec3 vColor;
  varying float vUp;

  vec3 rotateAround(vec3 v, vec3 axis, float a) {
    float c = cos(a);
    float s = sin(a);
    return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
  }

  float sizeCurve(float k) {
    #if KIND == 0
      return mix(0.45, 1.0, smoothstep(0.0, 0.22, k)) * (1.0 - 0.35 * k);
    #elif KIND == 1
      return 0.55 + 0.75 * smoothstep(0.0, 0.7, k);
    #elif KIND == 4
      // billows out, then shrinks a little as it thins away
      return (0.5 + 1.3 * (1.0 - exp(-2.2 * k))) * (1.0 - 0.3 * smoothstep(0.55, 1.0, k));
    #elif KIND == 5
      return 0.7 + 0.5 * k;
    #elif KIND == 6
      return (1.0 - exp(-7.0 * k)) / (1.0 - exp(-7.0));
    #elif KIND == 7
      return 1.0;
    #else
      return 1.0 - smoothstep(0.7, 1.0, k);
    #endif
  }

  void main() {
    float age = uTime - aSpawn.w;
    float life = aVel.w;
    if (age < 0.0 || age > life) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // dead slot: outside clip space
      return;
    }
    float k = age / life;
    float seed = aMisc.z;
    vK = k;
    vSeed = seed;
    vColor = vec3(1.0);
    #if KIND == 0 || KIND == 1 || KIND == 4
      // air drag: puffs slow down quickly, then drift (gravity < 0 = buoyant)
      float drag = 2.6;
      vec3 p = aSpawn.xyz + aVel.xyz * ((1.0 - exp(-drag * age)) / drag);
    #else
      vec3 p = aSpawn.xyz + aVel.xyz * age;
    #endif
    p.y -= 0.5 * aMisc.w * age * age;
    float size = abs(aMisc.x) * sizeCurve(k);
    vUp = 0.0;

    #if KIND == 2
      // splinter / plank chunk (size > 0) or stone chip (size < 0): tumbles, lands, slides a little and lies still
      float floorY = 0.02 + size * 0.3;
      float g = max(aMisc.w, 1e-3);
      float land = (aVel.y + sqrt(max(aVel.y * aVel.y + 2.0 * g * (aSpawn.y - floorY), 0.0))) / g;
      float t = age;
      if (age > land) {
        float rest = age - land;
        t = land + 0.12 * (1.0 - exp(-rest * 8.0));
        p = aSpawn.xyz + aVel.xyz * t;
      }
      vec3 axis = normalize(vec3(sin(seed * 12.9), cos(seed * 7.3) + 0.2, sin(seed * 5.1)));
      float a = aMisc.y * t + seed * 6.0;
      vec3 local = rotateAround(position * size, axis, a);
      vec3 n = rotateAround(normal, axis, a);
      float pick = fract(seed * 3.7);
      vec3 wood = pick < 0.34 ? uWood0 : (pick < 0.67 ? uWood1 : uWood2);
      if (aMisc.x < 0.0) wood = vec3(0.55, 0.53, 0.5) * (0.85 + 0.3 * pick);
      vColor = wood * (0.55 + 0.6 * max(dot(n, normalize(vec3(-0.4, 0.85, 0.35))), 0.0));
      p.y = max(p.y, floorY);
      gl_Position = projectionMatrix * viewMatrix * vec4(p + local, 1.0);
    #elif KIND == 6 || KIND == 7
      // flat on the floor; a ring's spin slot can carry a colour (0xRRGGBB, packColor), 0 = the blast's own
      vUv = position.xy + 0.5;
      if (aMisc.y > 0.0) {
        float cv = aMisc.y;
        vColor = vec3(floor(cv / 65536.0), mod(floor(cv / 256.0), 256.0), mod(cv, 256.0)) / 255.0;
      } else vColor = vec3(1.0, 0.82, 0.55);
      float r = seed * 6.2832;
      vec2 c = mat2(cos(r), -sin(r), sin(r), cos(r)) * position.xy * size * 2.0;
      gl_Position = projectionMatrix * viewMatrix * vec4(p.x + c.x, p.y, p.z + c.y, 1.0);
    #elif KIND == 3
      // spark: a streak along its screen-space motion
      vec3 vel = aVel.xyz - vec3(0.0, aMisc.w * age, 0.0);
      p.y = max(p.y, 0.03);
      vec4 mv = viewMatrix * vec4(p, 1.0);
      vec2 dir = (viewMatrix * vec4(vel, 0.0)).xy;
      float speed = length(dir);
      dir = speed > 1e-4 ? dir / speed : vec2(1.0, 0.0);
      vec2 side = vec2(-dir.y, dir.x);
      float len = size * (1.0 + speed * 0.9);
      vUv = position.xy + 0.5;
      mv.xy += dir * (position.x * len - len * 0.35) + side * position.y * size * 0.9;
      gl_Position = projectionMatrix * mv;
    #else
      // camera-facing sprite, turned by its seed (+ spin) so no two puffs match
      p.y = max(p.y, size * 0.3);
      vec4 mv = viewMatrix * vec4(p, 1.0);
      float r = seed * 6.2832 + aMisc.y * age;
      vec2 c = mat2(cos(r), -sin(r), sin(r), cos(r)) * position.xy;
      vUv = position.xy + 0.5;
      vUp = c.y; // screen-space up across the sprite, for smoke lit from above
      if (fract(seed * 7.13) > 0.5) vUv.x = 1.0 - vUv.x;
      mv.xy += c * size * 2.0;
      gl_Position = projectionMatrix * mv;
    #endif
  }
`;

const FRAG = /* glsl */ `
  ${TINT_GLSL}
  varying vec2 vUv;
  varying float vK;
  varying float vSeed;
  varying vec3 vColor;
  varying float vUp;
  ${PUFF_GLSL}

  void main() {
    float k = vK;
    #if KIND == 2
      gl_FragColor = vec4(vColor, 1.0);
    #elif KIND == 0
      // fire puff: hot and dense when young, cooling to deep red and thinning out
      vec2 pf = puffAt(vUv, k * k * 0.8 + vSeed * 0.12);
      float d = pf.r;
      float heat = clamp(d * (1.1 - k * 1.0) + 0.05, 0.0, 1.0);
      vec3 c = fireRamp(heat) * (1.1 - 0.3 * k);
      float a = d * (1.0 - smoothstep(0.7, 1.0, k));
      // premultiplied, mostly additive: it glows over the floor but still has some body
      gl_FragColor = vec4(c * a, a * 0.75);
    #elif KIND == 1 || KIND == 4
      vec2 pf = puffAt(vUv, KIND == 4 ? 0.03 + k * 0.28 : 0.08 + k * 0.4);
      #if KIND == 1
        vec3 dark = uDustDark;
        vec3 light = uDustLight;
        float strength = 0.75;
      #else
        // sooty purple-grey: a dark billow, lit on top
        vec3 dark = vec3(0.13, 0.11, 0.14);
        vec3 light = vec3(0.6, 0.56, 0.6);
        float strength = 0.8;
      #endif
      #if KIND == 4
        // a round billow: lit on top, darker underneath, the edge softened into a ball; while young the fire inside
        // glows through it, strongest on the underside and in the dense middle, and dies out as it rises
        float lit = clamp(pf.g * 0.55 + smoothstep(-0.45, 0.4, vUp) * 0.6, 0.0, 1.0);
        vec3 c = mix(dark, light, lit);
        float ball = 1.0 - smoothstep(0.55, 1.0, length(vUv - 0.5) * 2.0);
        float a = pf.r * ball * strength * smoothstep(0.0, 0.05, k) * (1.0 - smoothstep(0.5, 1.0, k));
        float glow = (1.0 - smoothstep(0.04, 0.32, k)) * (1.0 - lit * 0.7) * smoothstep(0.25, 0.8, pf.r);
        vec3 ember = fireRamp(0.35 + 0.4 * glow) * 1.4;
        gl_FragColor = vec4(c * a * (1.0 - glow) + ember * glow * a, a * (1.0 - 0.35 * glow));
      #else
        vec3 c = mix(dark, light, pf.g);
        float a = pf.r * strength * smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.5, 1.0, k));
        gl_FragColor = vec4(c * a, a);
      #endif
    #elif KIND == 3
      // spark streak: a hot core line, fading along its tail
      float across = 1.0 - abs(vUv.y - 0.5) * 2.0;
      float along = smoothstep(0.0, 0.6, vUv.x) * (1.0 - smoothstep(0.85, 1.0, vUv.x));
      float g = across * across * along;
      vec3 c = mix(vec3(1.0, 0.95, 0.7), vec3(1.0, 0.5, 0.12), k);
      gl_FragColor = vec4(c * g * 2.2 * (1.0 - k * 0.5), 0.0);
    #elif KIND == 5
      // flash: a soft white-hot glow, gone in a blink
      float r = length(vUv - 0.5) * 2.0;
      float g = exp(-r * r * 3.5) * (1.0 - k) * (1.0 - k);
      gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * g * 1.5, 0.0);
    #elif KIND == 6
      // shockwave: a bright band racing outwards over the floor
      float r = length(vUv - 0.5) * 2.0;
      float band = smoothstep(0.62, 0.9, r) * (1.0 - smoothstep(0.9, 1.0, r));
      float fade = pow(1.0 - k, 1.6);
      gl_FragColor = vec4(vColor * band * fade * 1.1, band * fade * 0.25);
    #else
      // scorch: a sooty blotch with a ragged edge and cracks running out of it, glowing like embers for its first
      // moments, fading away slowly
      vec2 p = vUv - 0.5;
      float r = length(p) * 2.0;
      float fine = texture2D(uPuff, vUv * 0.25 + vec2(0.5, 0.5)).b;
      float a = (1.0 - smoothstep(0.3, 0.95, r + (fine - 0.5) * 0.5)) * 0.78;
      float ang = atan(p.y, p.x);
      float crack = pow(abs(sin(ang * 3.5 + vSeed * 6.283 + fine * 2.5)), 26.0);
      a = max(a, crack * smoothstep(1.0, 0.45, r) * smoothstep(0.15, 0.4, r) * 0.7);
      float life = smoothstep(0.0, 0.05, k) * (1.0 - smoothstep(0.55, 1.0, k));
      a *= life;
      float ember = (1.0 - smoothstep(0.02, 0.12, k)) * smoothstep(0.2, 0.7, a) * fine;
      gl_FragColor = vec4(uScorch * a + vec3(1.0, 0.35, 0.06) * ember * 0.9, a);
    #endif
  }
`;

/** A colour as a ring's spin value (see the ring shader): 0xRRGGBB, + 0 never (0 = the default colour). */
export const packColor = (hex: number): number => Math.max(1, hex & 0xffffff);

function geometryFor(kind: ParticleKind): BufferGeometry {
  if (kind === 'splinter') return new BoxGeometry(1, 0.3, 0.16);
  // sprites, streaks and floor decals: one quad, the shader places it
  return new PlaneGeometry(1, 1);
}

/**
 * One ring buffer of GPU particles of one kind: a single InstancedMesh. Spawning writes one slot of three instanced
 * attributes (position + time, velocity + life, size / spin / seed / gravity); motion, size, colour and death are all
 * computed in the vertex shader from the shared clock, so the CPU does nothing per particle per frame and a blast costs
 * the same however many particles are alive. Dead slots collapse outside clip space. The oldest slot is reused when the
 * buffer is full (graceful under a 60-TNT chain). Soft kinds read the shared puff flipbook (`puff-atlas.ts`) and blend
 * premultiplied (glowing fire and sparks, see-through smoke) without writing depth.
 */
export class ParticleSystem {
  readonly mesh: InstancedMesh;
  private readonly spawn: InstancedBufferAttribute;
  private readonly vel: InstancedBufferAttribute;
  private readonly misc: InstancedBufferAttribute;
  private head = 0;
  /** Slots written at least once: only these are drawn (the rest of the pool costs nothing until a chain needs it). */
  private used = 0;
  private dirty = false;
  private readonly material: ShaderMaterial;

  constructor(
    readonly kind: ParticleKind,
    readonly capacity: number,
    time: TimeUniform,
    tint: Partial<ParticleTint> = {},
  ) {
    const geo = geometryFor(kind);
    this.spawn = new InstancedBufferAttribute(
      new Float32Array(capacity * 4),
      4,
    );
    this.vel = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.misc = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    // every slot starts dead: spawn time far in the future, life 0
    for (let i = 0; i < capacity; i++) this.spawn.setW(i, 1e9);
    geo.setAttribute('aSpawn', this.spawn);
    geo.setAttribute('aVel', this.vel);
    geo.setAttribute('aMisc', this.misc);
    const soft = kind !== 'splinter';
    this.material = new ShaderMaterial({
      uniforms: {
        uTime: time,
        uPuff: { value: puffAtlas() },
        ...makeTint(),
        ...tint,
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { KIND: KIND_ID[kind] },
      transparent: soft,
      depthWrite: !soft,
      blending: soft ? CustomBlending : undefined,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });
    gpuMaterial(this.material, 'particles', {
      uniforms: this.material.uniforms,
      kind: KIND_ID[kind],
      sameShader: kind,
    });
    this.mesh = new InstancedMesh(geo, this.material, capacity);
    this.mesh.frustumCulled = false;
    const id = new Matrix4();
    for (let i = 0; i < capacity; i++) this.mesh.setMatrixAt(i, id);
    this.mesh.renderOrder = ORDER[kind];
    this.mesh.count = 0;
  }

  /** Spawn one particle at `(x, y, z)` with velocity `(vx, vy, vz)` m/s at clock time `t`. */
  emit(
    t: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    seed: number,
    spin = 0,
    gravity = 0,
  ): void {
    const i = this.head;
    this.head = (this.head + 1) % this.capacity;
    if (this.used < this.capacity) this.used = Math.max(this.used, i + 1);
    this.spawn.setXYZW(i, x, y, z, t);
    this.vel.setXYZW(i, vx, vy, vz, life);
    this.misc.setXYZW(i, size, spin, seed, gravity);
    this.dirty = true;
  }

  /** Upload spawns written since the last call (one small buffer upload, only on frames that spawned something). */
  flush(): void {
    this.mesh.count = this.used;
    if (!this.dirty) return;
    this.dirty = false;
    this.spawn.needsUpdate = true;
    this.vel.needsUpdate = true;
    this.misc.needsUpdate = true;
  }

  /** Kill everything (new round). */
  clear(): void {
    for (let i = 0; i < this.capacity; i++) this.spawn.setW(i, 1e9);
    this.spawn.needsUpdate = true;
    this.used = 0;
    this.mesh.count = 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}
