/**
 * Shader plants (with the shader grass, world/shader-grass.ts): the tall grass-like plants - meadow and seeding grass,
 * wheat, reeds and cattails - without a polygon of their own. `PlantField` keeps a 1 m map round the camera of what the
 * map's scatter rules grow where (`Scatter.plantAt`). `ShaderPlants` draws each near ground tile a second time, lifted to
 * the top of the plants in the vertex shader: only the surface where the view rays enter. Its fragment shader walks the
 * ray down through cells of one stem each, writes the depth of the stem it meets and discards the pixel when it meets
 * none, so the plants have ragged tops, stand against the sky and hide the car's wheels. On WebGPU every stem has one
 * place at all distances (further out some are left out) and stands on the drawn ground (`PlantGround`), wherever the ray
 * came in: nothing in the walk but the wind may depend on where that is. Weeds, ferns, corn, vines and
 * the ditches' reed beds stay models.
 */
import {
  type BufferGeometry,
  Color,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type PerspectiveCamera,
  PlaneGeometry,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  type Texture,
  Vector2,
  type Vector3,
  Vector4,
} from 'three';
import type { ScatterRule } from '../maps/shared/types';
import { turfColours } from '../engine/grass';
import { gpuAlso, gpuBackend, gpuMaterial } from '../engine/gpu/switch';
import type { PlantBlades } from '../engine/gpu/blades';
import type { PlantStems } from '../engine/gpu/plants';
import { groundLitCard } from '../engine/world-shading';
import { mapSeason } from '../maps/shared/climate';
import { plantHeight, type PlantKind } from './shader-grass';
import type { World } from './world';

/** The map's side (texels = m): the plants fade out by FAR, inside half of it. */
const SIZE = 256;
export const FADE = 85;
const FAR = 108;
/** The map follows the camera in steps of this many metres. */
const STEP = 4;
/** Texels sampled in one update while driving (a step brings 1024 new ones). */
const BUDGET = 300;
/** A move of more metres than this is a jump: ground nearer than `FAR` would be missing until it is all sampled. */
const JUMP = SIZE / 2 - FAR - STEP;

/** (the far wheat reads them too, engine/gpu/crop.ts) */
export const uniforms = {
  tPlants: { value: null as DataTexture | null },
  /** The drawn ground's height at each whole metre (`PlantGround`; WebGPU), over `uPlBase`. */
  tPlGround: { value: null as DataTexture | null },
  uPlBase: { value: 0 },
  /** The stems met by the rays of this frame, fewer than its pixels (`PlantStems`; WebGPU), and the last texel. */
  tPlStems: { value: null as Texture | null },
  uPlStems: { value: new Vector2() },
  uPlCropH: { value: 1 },
  uPlReedH: { value: 1.5 },
  /** x share of the tall grass in seed, y share of cattails among the reeds. */
  uPlShare: { value: new Vector2(0.4, 0.4) },
  /** In the tall grass: forbs, flowers among them, spikes among the seed heads, uneven clumps (`grassCover.mix`; WebGPU). */
  uPlMix: { value: new Vector4() },
  /** Distance between the stems against the usual 58 mm (`grassCover.mix.fine`; WebGPU). */
  uPlFine: { value: 1 },
  uPlTall: { value: new Color() },
  uPlSeed: { value: new Color(0.3, 0.235, 0.1) },
  uPlCrop: { value: new Color() },
  uPlEar: { value: new Color() },
  uPlReed: { value: new Color() },
  uPlPlume: { value: new Color() },
};

/** What the WebGPU counterpart (engine/gpu/plants.ts) needs: the uniforms, the map's side (m), where the plants fade out. */
export interface PlantLook {
  uniforms: typeof uniforms;
  size: number;
  fade: number;
  far: number;
  /** The camera is down among the plants (`Inside`): its height over the ground, the ground's slope there, 1. */
  inside?: { value: Vector4 };
}

const LOOK: PlantLook = { uniforms, size: SIZE, fade: FADE, far: FAR };

/** Side (m) of the blocks `PlantField.any` knows. */
const BLOCK = 16;
const BLOCKS = SIZE / BLOCK;

/** Which plants stand on each metre round the camera (r tall grass, g crop, b reeds: cover 0..1; a the tall grass's height / 2 m). */
class PlantField {
  readonly texture: DataTexture;
  private data = new Uint8Array(SIZE * SIZE * 4);
  private ix = new Int32Array(SIZE * SIZE).fill(0x7fffffff);
  private iz = new Int32Array(SIZE * SIZE).fill(0x7fffffff);
  private queue: number[] = [];
  private cx = Number.NaN;
  private cz = Number.NaN;
  private out = new Float32Array(4);
  /** Planted texels in each block of the window. */
  private planted = new Uint16Array(BLOCKS * BLOCKS);

  constructor(private world: World) {
    const t = new DataTexture(this.data, SIZE, SIZE, RGBAFormat);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.magFilter = t.minFilter = LinearFilter;
    this.texture = t;
  }

  /** Height (m) of the tallest plants within `r` m of (x, z). */
  topAt(x: number, z: number, r: number): number {
    let top = 0;
    const { data } = this;
    const wrap = (v: number) => ((v % SIZE) + SIZE) % SIZE;
    for (let j = Math.floor(z - r); j <= z + r; j++)
      for (let i = Math.floor(x - r); i <= x + r; i++) {
        const at = (wrap(j) * SIZE + wrap(i)) * 4;
        if (data[at]) top = Math.max(top, (data[at + 3] / 255) * 2.3);
        if (data[at + 1]) top = Math.max(top, uniforms.uPlCropH.value * 1.1);
        if (data[at + 2]) top = Math.max(top, uniforms.uPlReedH.value * 1.15);
      }
    return top;
  }

  /** Does anything grow within `r` m of (x, z)? (It may say yes for a block of the window's far side.) */
  any(x: number, z: number, r: number): boolean {
    const n = Math.min(BLOCKS, Math.ceil((2 * r) / BLOCK) + 1);
    const bx = Math.floor((x - r) / BLOCK);
    const bz = Math.floor((z - r) / BLOCK);
    const wrap = (v: number) => ((v % BLOCKS) + BLOCKS) % BLOCKS;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++)
        if (this.planted[wrap(bz + j) * BLOCKS + wrap(bx + i)]) return true;
    return false;
  }

  /**
   * Follow the camera: a texel is sampled again once its metre has left the window (it wraps round). What a step brings in
   * lies past `FAR` until the next one, so it is spread over the frames between them and there by then at any speed.
   */
  update(focus: Vector3): void {
    const cx = Math.round(focus.x / STEP) * STEP;
    const cz = Math.round(focus.z / STEP) * STEP;
    let budget = BUDGET;
    if (cx !== this.cx || cz !== this.cz) {
      const moved = Math.max(Math.abs(cx - this.cx), Math.abs(cz - this.cz));
      // (a start, from NaN, or a jump fills at once)
      if (moved <= JUMP) this.sample(Infinity);
      else budget = Infinity;
      this.cx = cx;
      this.cz = cz;
      this.queue.length = 0;
      const x0 = cx - SIZE / 2;
      const z0 = cz - SIZE / 2;
      for (let j = 0; j < SIZE; j++)
        for (let i = 0; i < SIZE; i++) {
          const x = x0 + ((((i - x0) % SIZE) + SIZE) % SIZE);
          const z = z0 + ((((j - z0) % SIZE) + SIZE) % SIZE);
          const s = j * SIZE + i;
          if (this.ix[s] !== x || this.iz[s] !== z) this.queue.push(s, x, z);
        }
    }
    this.sample(budget);
  }

  /** Up to `left` waiting texels; the map goes to the graphics card with the last of them. */
  private sample(left: number): void {
    const q = this.queue;
    if (!q.length) return;
    while (q.length && left-- > 0) {
      const z = q.pop()!;
      const x = q.pop()!;
      const s = q.pop()!;
      this.ix[s] = x;
      this.iz[s] = z;
      this.world.scatter.plantAt(x + 0.5, z + 0.5, this.out);
      const { data } = this;
      const at = s * 4;
      const had = data[at] + data[at + 1] + data[at + 2] > 0;
      for (let k = 0; k < 4; k++)
        data[at + k] = Math.round(Math.min(1, this.out[k]) * 255);
      const has = data[at] + data[at + 1] + data[at + 2] > 0;
      if (has !== had)
        this.planted[
          Math.floor(s / SIZE / BLOCK) * BLOCKS + Math.floor((s % SIZE) / BLOCK)
        ] += has ? 1 : -1;
    }
    if (!q.length) this.texture.needsUpdate = true;
  }
}

/** Ground heights are kept within this of the base height while driving (m): a half float is exact to 16 mm there. */
const REBASE = 24;

interface GroundTile {
  pos: ArrayLike<number>;
  /** Of the first vertex, in whole metres; the vertices' spacing (m) and count. */
  x: number;
  z: number;
  step: number;
  nx: number;
  nz: number;
}

/**
 * The height of the ground tiles as they are drawn, each metre of the plant map's window: every stem stands on it, wherever
 * the view ray came in.
 */
export class PlantGround {
  readonly texture: DataTexture;
  base = 0;
  private data = new Uint16Array(SIZE * SIZE);
  private height = new Float32Array(SIZE * SIZE);
  private tiles = new Map<Mesh, GroundTile>();
  private cx = Number.NaN;
  private cz = Number.NaN;

  constructor() {
    const t = new DataTexture(this.data, SIZE, SIZE, RedFormat, HalfFloatType);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.magFilter = t.minFilter = LinearFilter;
    this.texture = t;
  }

  /** `tile` is new, or has another geometry (its grid row by row, then the skirt: world/terrain-renderer.ts). */
  put(tile: Mesh): void {
    const p = tile.geometry.getAttribute('position');
    const pos = p.array;
    let nx = 1;
    while (nx < p.count && pos[nx * 3 + 2] === pos[2]) nx++;
    const g: GroundTile = {
      pos,
      x: Math.round(tile.position.x + pos[0]),
      z: Math.round(tile.position.z + pos[2]),
      step: Math.round(pos[3] - pos[0]),
      nx,
      nz: (p.count - 2 * nx) / (nx + 2),
    };
    this.tiles.set(tile, g);
    this.write(g, -Infinity, -Infinity, Infinity, Infinity);
  }

  drop(tile: Mesh): void {
    this.tiles.delete(tile);
  }

  /** The window's middle, and the camera's height. */
  follow(cx: number, cz: number, y: number): void {
    if (Math.abs(y - this.base) > REBASE) {
      this.base = Math.round(y / 16) * 16;
      for (let i = 0; i < this.data.length; i++)
        this.data[i] = DataUtils.toHalfFloat(this.over(this.height[i]));
      this.texture.needsUpdate = true;
    }
    if (cx === this.cx && cz === this.cz) return;
    const h = SIZE / 2;
    const [dx, dz] = [cx - this.cx, cz - this.cz];
    this.cx = cx;
    this.cz = cz;
    // (only what the move brought in; all of it at a start, from NaN, or after a jump)
    const all = !(Math.abs(dx) < SIZE && Math.abs(dz) < SIZE);
    for (const g of this.tiles.values()) {
      if (all) this.write(g, cx - h, cz - h, cx + h, cz + h);
      if (all) continue;
      if (dx > 0) this.write(g, cx + h - dx, cz - h, cx + h, cz + h);
      if (dx < 0) this.write(g, cx - h, cz - h, cx - h - dx, cz + h);
      if (dz > 0) this.write(g, cx - h, cz + h - dz, cx + h, cz + h);
      if (dz < 0) this.write(g, cx - h, cz - h, cx + h, cz - h - dz);
    }
  }

  private over(y: number): number {
    return Math.max(-2000, Math.min(2000, y - this.base));
  }

  /** The part of a tile in the window and in x0 <= x < x1, z0 <= z < z1. */
  private write(
    g: GroundTile,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
  ): void {
    const h = SIZE / 2;
    const { pos, step, nx, nz } = g;
    const ax = Math.max(g.x, x0, this.cx - h);
    const az = Math.max(g.z, z0, this.cz - h);
    const bx = Math.min(g.x + (nx - 1) * step, x1 - 1, this.cx + h - 1);
    const bz = Math.min(g.z + (nz - 1) * step, z1 - 1, this.cz + h - 1);
    if (!(ax <= bx && az <= bz)) return;
    for (let z = az; z <= bz; z++) {
      const j = Math.floor((z - g.z) / step);
      const fz = (z - g.z) / step - j;
      const row = (((z % SIZE) + SIZE) % SIZE) * SIZE;
      for (let x = ax; x <= bx; x++) {
        const i = Math.floor((x - g.x) / step);
        const fx = (x - g.x) / step - i;
        const v = (j * nx + i) * 3 + 1;
        let y = pos[v];
        if (fx || fz) {
          // (a coarser tile: between its vertices)
          const r = fx ? 3 : 0;
          const d = fz ? nx * 3 : 0;
          y =
            (pos[v] * (1 - fx) + pos[v + r] * fx) * (1 - fz) +
            (pos[v + d] * (1 - fx) + pos[v + d + r] * fx) * fz;
        }
        const at = row + (((x % SIZE) + SIZE) % SIZE);
        this.height[at] = y;
        this.data[at] = DataUtils.toHalfFloat(this.over(y));
      }
    }
    this.texture.needsUpdate = true;
  }
}

const VERTEX_PARS = /* glsl */ `#include <common>
uniform sampler2D tPlants;
uniform float uPlCropH;
uniform float uPlReedH;
varying vec3 vPlW;
varying float vPlLift;
varying vec2 vPlGrad;
varying float vPlFade;
float plTop(vec2 p) {
  vec4 m = textureLod(tPlants, p / ${SIZE.toFixed(1)}, 0.0);
  float h = m.r > 0.01 ? m.a * 2.0 * 1.15 : 0.0;
  if (m.g > 0.01) h = max(h, uPlCropH * 1.1);
  if (m.b > 0.01) h = max(h, uPlReedH * 1.15);
  return h;
}`;

const VERTEX = /* glsl */ `#include <begin_vertex>
{
  vec3 w = (modelMatrix * vec4(position, 1.0)).xyz;
  float d = distance(w, cameraPosition);
  vPlFade = 1.0 - smoothstep(${FADE.toFixed(1)}, ${FAR.toFixed(1)}, d);
  float top = 0.0;
  if (vPlFade > 0.0) {
    // (the highest plant within a cell of the vertex, so no stem at a field's edge is cut off by the slope of the lift)
    for (int j = -1; j <= 1; j++)
      for (int i = -1; i <= 1; i++) top = max(top, plTop(w.xz + vec2(i, j) * 1.2));
  }
  vPlLift = top > 0.0 ? top * vPlFade : -0.4;
  transformed.y += vPlLift;
  vPlW = vec3(w.x, w.y + vPlLift, w.z);
  // (a hummock's slope does not go on under the plants behind it)
  vPlGrad = -normal.xz / max(normal.y, 0.2);
  vPlGrad *= min(1.0, 0.35 / max(length(vPlGrad), 1e-3));
}`;

const FRAGMENT_PARS = /* glsl */ `#include <common>
uniform mat4 projectionMatrix;
uniform sampler2D tPlants;
uniform float uPlCropH;
uniform float uPlReedH;
uniform vec2 uPlShare;
uniform vec3 uPlTall;
uniform vec3 uPlSeed;
uniform vec3 uPlCrop;
uniform vec3 uPlEar;
uniform vec3 uPlReed;
uniform vec3 uPlPlume;
varying vec3 vPlW;
varying float vPlLift;
varying vec2 vPlGrad;
varying float vPlFade;
vec3 plHash(vec2 c) {
  vec3 p = fract(vec3(c.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx);
}`;

const FRAGMENT = /* glsl */ `#include <color_fragment>
{
  vec3 V = vPlW - cameraPosition;
  float dist = length(V);
  V /= dist;
  float pixel = dist * max(length(dFdx(V)), length(dFdy(V)));
  if (vPlLift < 0.02 || vPlFade <= 0.0) discard;
  // Height over the ground along the ray: vPlLift + u * k (the ground as a plane through the point below).
  float k = V.y - dot(vPlGrad, V.xz);
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float level = floor(clamp(log2(dist / 12.0) + dither, 0.0, 3.0));
  float cell = 0.058 * exp2(level);
  float hw = clamp(pixel * 0.75, 0.006 * exp2(level * 0.8), cell * 0.3);
  float crop = 0.0;
  float uEnd = min(k < -1e-4 ? -vPlLift / k : 1e4, 30.0);
  // Wind and a slow lean: the plants bend together (m sideways per m of height), so the ray is bent back instead and the
  // stems stay straight.
  float ph = wsTime * wsWind.w + dot(vPlW.xz, vec2(0.35, 0.27));
  float gust = 0.65 + 0.35 * sin(wsTime * 0.31 + dot(vPlW.xz, vec2(0.05, 0.03)));
  vec2 bend = vec2(sin(ph) + 0.35 * sin(ph * 2.7 + 1.3), 0.6 * cos(ph * 0.83 + 0.4)) * 0.09 * wsWind.z * gust;
  bend += 0.09 * vec2(sin(vPlW.x * 0.83 + vPlW.z * 0.31), sin(vPlW.z * 0.71 - vPlW.x * 0.47 + 1.7));
  vec2 q0 = vPlW.xz - bend * vPlLift;
  vec2 dq = V.xz - bend * k;
  dq += vec2(equal(dq, vec2(0.0))) * 1e-5;
  vec2 c = floor(q0 / cell);
  vec2 stp = sign(dq);
  vec2 tDelta = abs(cell / dq);
  vec2 tMax = (c * cell + step(vec2(0.0), dq) * cell - q0) / dq;
  float u = 0.0;
  float hitU = -1.0;
  vec3 hitCol = vec3(0.0);
  for (int i = 0; i < 64; i++) {
    vec2 id = mod(c, 2048.0);
    vec3 r = plHash(id);
    vec3 r2 = plHash(id + 37.0);
    vec4 m = textureLod(tPlants, (c + 0.5) * cell / ${SIZE.toFixed(1)}, 0.0);
    // Over the tops of what stands here (or on bare ground): on to where the ray comes down to them, half a metre at most.
    float top = max(max(m.r > 0.01 ? m.a * 2.3 : 0.0, m.g > 0.01 ? uPlCropH * 1.05 : 0.0), m.b > 0.01 ? uPlReedH * 1.12 : 0.0) * vPlFade;
    float over = vPlLift + u * k - top;
    if (over > 0.0) {
      u += clamp(k < 0.0 ? -over / k : 1e4, cell, 0.5 / max(length(dq), 0.2)) + 1e-3;
      if (u > uEnd) break;
      c = floor((q0 + dq * u) / cell);
      tMax = (c * cell + step(vec2(0.0), dq) * cell - q0) / dq;
      continue;
    }
    // One stem to a cell: a reed, else wheat, else grass. (reeds stand apart: a third of the cells)
    // Grass grows in tufts: the stems of 4 x 4 cells share a height, and where it is thin whole tufts are missing.
    float tuft = plHash(mod(floor(c * 0.25), 2048.0) + 71.0).x;
    crop = smoothstep(0.3, 0.7, m.g);
    int kind = r2.x < m.b * 0.34 ? 3 : r2.x < crop * 0.95 ? 2 : tuft < m.r * 1.15 && r2.x < 0.45 + 0.5 * m.r ? 1 : 0;
    if (kind > 0) {
      float bh;
      float lean;
      if (kind == 1) {
        bh = m.a * 2.0 * (0.5 + 0.35 * fract(tuft * 7.3) + 0.3 * r.z);
        lean = 1.7;
      } else if (kind == 2) {
        bh = uPlCropH * (0.86 + 0.18 * r.z);
        lean = 0.45;
      } else {
        bh = uPlReedH * (0.7 + 0.42 * r.z);
        lean = 1.4;
      }
      bh *= vPlFade;
      vec2 root = (c + 0.2 + 0.6 * r.xy) * cell;
      vec2 L = (r2.yz - 0.5) * cell * lean / max(bh, 0.05);
      vec2 a = q0 - root - L * vPlLift;
      vec2 b = dq - L * k;
      // The ray's nearest point to the stem, no higher than its tip.
      float un = -dot(a, b) / max(dot(b, b), 1e-6);
      if (vPlLift + un * k > bh && k < 0.0) un = (bh - vPlLift) / k;
      un = min(un, uEnd);
      float s = (vPlLift + un * k) / max(bh, 0.05);
      if (un > 0.0 && s >= 0.0 && s <= 1.0) {
        float w = 1.0 - 0.65 * s;
        vec3 col;
        float shade = 0.2 + 0.85 * s;
        if (kind == 1) {
          bool seed = r.x < uPlShare.x;
          float head = seed ? 1.0 - abs(s - 0.86) / 0.14 : 0.0;
          if (head > 0.0) w = 0.35 + 0.85 * head * (0.6 + 0.8 * fract(s * 23.0 + r.x * 9.0));
          col = mix(uPlTall * mix(vec3(0.6, 0.85, 0.55), vec3(1.2, 1.05, 0.7), r2.y), uPlSeed, seed ? smoothstep(0.35, 0.8, s) : 0.12 * r2.z);
        } else if (kind == 2) {
          float ear = 1.0 - abs(s - 0.91) / 0.09;
          w = 0.75 + 0.7 * fract(s * 3.0 + r.x * 5.0);
          if (ear > 0.0) w = 0.6 + 1.0 * sqrt(ear);
          col = mix(uPlCrop, uPlEar, smoothstep(0.7, 0.88, s)) * mix(vec3(0.72, 0.68, 0.6), vec3(1.16, 1.12, 1.05), r2.y);
          shade = 0.2 + 0.8 * s * s;
        } else {
          // (leaves along the stem: its width comes and goes)
          w = 0.9 + 1.5 * fract(s * 4.0 + r.x * 7.0) * (1.0 - s);
          col = uPlReed * mix(vec3(0.85, 1.0, 0.8), vec3(1.3, 1.1, 0.8), r2.y);
          bool tail = r.x < uPlShare.y;
          float plume = tail ? 1.0 - abs(s - 0.86) / 0.08 : (s - 0.8) / 0.2;
          if (plume > 0.0) {
            w = tail ? 1.7 : 2.4 * (1.05 - plume) * (0.45 + 0.9 * fract(s * 19.0 + r.x * 9.0));
            col = tail ? vec3(0.075, 0.034, 0.016) : uPlPlume;
          }
        }
        float off = length(a + b * un) / (hw * w);
        if (off < 1.0) {
          hitU = un;
          // (round: darker towards its edges)
          hitCol = col * shade * (0.8 + 0.4 * r.z) * (1.1 - 0.4 * off * off);
          break;
        }
      }
    }
    if (tMax.x < tMax.y) {
      u = tMax.x;
      tMax.x += tDelta.x;
      c.x += stp.x;
    } else {
      u = tMax.y;
      tMax.y += tDelta.y;
      c.y += stp.y;
    }
    if (u > uEnd) break;
    // Deep in a standing crop: nothing but shaded stalks from here down.
    if (crop > 0.95 && vPlLift + u * k < 0.4 * uPlCropH * vPlFade) {
      hitU = u;
      hitCol = uPlCrop * 0.3;
      break;
    }
  }
  if (hitU < 0.0) discard;
  diffuseColor.rgb = hitCol;
  vec4 clip = projectionMatrix * viewMatrix * vec4(vPlW + V * hitU, 1.0);
  gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
}`;

let material: MeshLambertMaterial | undefined;
let finder: MeshBasicMaterial | undefined;

function plantMaterial(): MeshLambertMaterial {
  if (material) return material;
  const m = new MeshLambertMaterial({ color: 0xffffff });
  m.defines = { RALLY_GROUND: 1, RALLY_FOLIAGE: 0.12 };
  groundLitCard(m, 'shader-plants', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_PARS)
      .replace('#include <begin_vertex>', VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAGMENT_PARS)
      .replace('#include <color_fragment>', FRAGMENT);
  });
  gpuAlso(m, 'shader plants', LOOK);
  m.name = 'shader plants';
  material = m;
  return m;
}

/** What finds the stems in `PlantStems` (WebGPU). */
const finderMaterial = (look: PlantLook): MeshBasicMaterial => {
  const m = new MeshBasicMaterial();
  gpuMaterial(m, 'plant finder', look);
  m.name = 'plant finder';
  return m;
};

/** How far in front of the camera `Inside` hangs (m). */
const PANE = 0.3;

/**
 * The plants round a camera that is down among them (WebGPU): no ray comes in through their tops there, so a pane right
 * before the camera starts the rays at the camera itself. It has no size while the camera is above them.
 */
class Inside extends Mesh<PlaneGeometry, MeshLambertMaterial> {
  private at = { value: new Vector4() };
  /** The same pane for `PlantStems`. */
  readonly finder: Mesh;

  constructor(
    private field: PlantField,
    private world: World,
  ) {
    super(new PlaneGeometry(2, 2), new MeshLambertMaterial());
    const m = this.material;
    m.defines = { RALLY_GROUND: 1, RALLY_FOLIAGE: 0.12 };
    groundLitCard(m, 'shader-plants-inside');
    const look = { ...LOOK, inside: this.at };
    gpuAlso(m, 'shader plants', look);
    m.name = this.name = 'shader plants inside';
    this.frustumCulled = false;
    this.matrixAutoUpdate = this.matrixWorldAutoUpdate = false;
    this.receiveShadow = true;
    this.onBeforeRender = (_renderer, _scene, camera) =>
      this.place(camera as PerspectiveCamera);
    const f = new Mesh(this.geometry, finderMaterial(look));
    f.frustumCulled = false;
    f.matrixAutoUpdate = f.matrixWorldAutoUpdate = false;
    f.matrixWorld = this.matrixWorld;
    f.onBeforeRender = this.onBeforeRender;
    this.finder = f;
  }

  private place(camera: PerspectiveCamera): void {
    const e = camera.matrixWorld.elements;
    const [x, y, z] = [e[12], e[13], e[14]];
    const ground = this.world.heightfield;
    const h = ground.height(x, z);
    const inside =
      camera.isPerspectiveCamera && y - h < this.field.topAt(x, z, 2) + 0.1;
    this.at.value.set(
      Math.max(0.03, y - h),
      (ground.height(x + 1, z) - ground.height(x - 1, z)) / 2,
      (ground.height(x, z + 1) - ground.height(x, z - 1)) / 2,
      inside ? 1 : 0,
    );
    const high = inside
      ? (PANE * 1.05) / camera.projectionMatrix.elements[5]
      : 0;
    const wide = inside
      ? (PANE * 1.05) / camera.projectionMatrix.elements[0]
      : 0;
    this.matrixWorld
      .makeScale(wide, high, 1)
      .setPosition(0, 0, -PANE)
      .premultiply(camera.matrixWorld);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    (this.finder.material as MeshBasicMaterial).dispose();
  }
}

export class ShaderPlants {
  /** To be added to the scene (WebGPU only). */
  readonly inside?: Inside;
  private field?: PlantField;
  private ground?: PlantGround;
  private hulls = new Map<Mesh, Mesh>();
  readonly blades?: PlantBlades;
  private stems?: PlantStems;
  /** Each hull's twin in `stems`. */
  private finders = new Map<Mesh, Mesh>();

  constructor(private world: World) {
    const rules = world.scatter.plantRules;
    if (!rules.length) return;
    this.field = new PlantField(world);
    uniforms.tPlants.value = this.field.texture;
    this.setLook(rules);
    if (!gpuBackend()) return;
    this.ground = new PlantGround();
    uniforms.tPlGround.value = this.ground.texture;
    if (!/rays/.test(location.search)) {
      this.blades = gpuBackend()!.plantBlades(LOOK);
      return;
    }
    this.inside = new Inside(this.field, world);
    this.stems = gpuBackend()!.plantStems(this.inside, uniforms);
    this.stems.scene.add(this.inside.finder);
  }

  /** Heights and colours of the plants, from the rules of the map's season. */
  private setLook(rules: { rule: ScatterRule; kind: PlantKind }[]): void {
    const u = uniforms;
    let tall = 0;
    let seed = 0;
    let reed = 0;
    let reedH = 0;
    let tails = 0;
    let dry = 0;
    for (const { rule, kind } of rules) {
      const d = rule.density;
      if (kind === 'tall') {
        tall += d;
        if (rule.asset === 'tall_grass') seed += d;
      } else if (kind === 'reed') {
        reed += d;
        reedH += d * plantHeight(rule);
        if (rule.asset.startsWith('cattails')) tails += d;
        if (/_(dry|old)$/.test(rule.asset)) dry += d;
      }
    }
    // (all of it seeding grass: verges and fallow, straw with green stalks in it)
    u.uPlShare.value.set(
      tall > 0 ? 0.12 + (0.36 * seed) / tall : 0,
      reed > 0 ? tails / reed : 0,
    );
    const mix = this.world.map.grassCover?.mix;
    const autumn = mapSeason(this.world.map.environment) === 'autumn';
    u.uPlMix.value.set(
      mix?.forbs ?? 0,
      autumn ? 0 : (mix?.flowers ?? 0),
      mix?.spikes ?? 0,
      mix?.uneven ?? 0,
    );
    u.uPlFine.value = mix?.fine ?? 1;
    if (reed > 0) u.uPlReedH.value = reedH / reed;
    const straw = reed > 0 ? dry / reed : 0;
    u.uPlReed.value
      .setRGB(0.1, 0.15, 0.05)
      .lerp(new Color(0.42, 0.3, 0.14), straw);
    u.uPlPlume.value
      .setRGB(0.15, 0.095, 0.05)
      .lerp(new Color(0.5, 0.4, 0.27), straw);
    const green = mapSeason(this.world.map.environment) === 'spring';
    u.uPlCropH.value = green ? 0.5 : 0.95;
    if (green) {
      u.uPlCrop.value.setRGB(0.09, 0.17, 0.05);
      // (young wheat: its tips no paler than its leaves by much)
      u.uPlEar.value.setRGB(0.105, 0.2, 0.055);
    } else {
      u.uPlCrop.value.setRGB(0.27, 0.18, 0.065);
      u.uPlEar.value.setRGB(0.44, 0.285, 0.1);
    }
    const tint = this.world.map.environment.groundTint?.grass;
    const c = u.uPlTall.value;
    if (tint) c.set(tint).multiplyScalar(0.82);
    else c.setRGB(...turfColours({ green: 1 }).tip);
    // (dead stems bleach: paler and less yellow than the sward they stand in)
    if (!green) c.lerp(new Color(0.3, 0.25, 0.16), mix?.straw ?? 0);
  }

  /** Give a ground tile its plant surface, or take it off a tile too coarse to have any, after its geometry changed. */
  attach(tile: Mesh, lod: number): void {
    if (!this.field) return;
    const had = this.hulls.get(tile);
    if (lod > 1) {
      if (had) tile.remove(had);
      this.forget(tile);
      return;
    }
    this.ground?.put(tile);
    if (this.blades) return;
    if (had) {
      had.geometry = tile.geometry as BufferGeometry;
      const f = this.finders.get(tile);
      if (f) f.geometry = had.geometry;
      return;
    }
    const hull = new Mesh(tile.geometry, plantMaterial());
    hull.receiveShadow = true;
    hull.name = 'shader plants';
    tile.add(hull);
    this.hulls.set(tile, hull);
    if (!this.stems) return;
    const f = new Mesh(tile.geometry, (finder ??= finderMaterial(LOOK)));
    f.matrixAutoUpdate = f.matrixWorldAutoUpdate = false;
    f.matrixWorld = hull.matrixWorld;
    this.stems.scene.add(f);
    this.finders.set(tile, f);
  }

  update(focus: Vector3): void {
    if (!this.field) return;
    this.field.update(focus);
    if (this.ground) {
      this.ground.follow(
        Math.round(focus.x / STEP) * STEP,
        Math.round(focus.z / STEP) * STEP,
        focus.y,
      );
      uniforms.uPlBase.value = this.ground.base;
    }
    for (const [tile, hull] of this.hulls) {
      const g = tile.geometry.boundingSphere;
      if (!g) continue;
      const x = tile.position.x + g.center.x;
      const z = tile.position.z + g.center.z;
      hull.visible =
        Math.hypot(x - focus.x, z - focus.z) < g.radius + FAR &&
        this.field.any(x, z, g.radius + 2);
      const f = this.finders.get(tile);
      if (!f) continue;
      f.visible = hull.visible;
      // (they are drawn before the world's own places are worked out)
      if (f.visible) hull.updateWorldMatrix(true, false);
    }
  }

  dispose(): void {
    this.blades?.dispose();
    this.stems?.dispose();
    this.inside?.dispose();
    this.field?.texture.dispose();
    this.ground?.texture.dispose();
  }

  forget(tile: Mesh): void {
    // (the WebGPU renderer keeps what it knows of a mesh until it hears this)
    this.hulls.get(tile)?.dispatchEvent({ type: 'dispose' } as never);
    this.hulls.delete(tile);
    const f = this.finders.get(tile);
    f?.dispatchEvent({ type: 'dispose' } as never);
    f?.removeFromParent();
    this.finders.delete(tile);
    this.ground?.drop(tile);
  }
}
