/**
 * Shader plants (WebGPU, with the shader grass, world/shader-grass.ts): the tall grass-like plants - meadow and seeding
 * grass, wheat, reeds and cattails. `PlantField` keeps a 1 m map round the camera of what the map's scatter rules grow where
 * (`Scatter.plantAt`), `PlantGround` the height of the drawn ground there; the graphics card places the blades from both
 * (engine/gpu/blades.ts). Weeds, ferns, corn, vines and the ditches' reed beds stay models.
 */
import {
  Color,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  type Mesh,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  Vector2,
  type Vector3,
  Vector4,
} from 'three';
import type { ScatterRule } from '../maps/shared/types';
import { turfColours } from '../engine/grass';
import { gpuBackend } from '../engine/gpu/switch';
import type { PlantBlades } from '../engine/gpu/blades';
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

/** What the blades (engine/gpu/blades.ts) need: the uniforms, the map's side (m), where the plants fade out. */
export interface PlantLook {
  uniforms: typeof uniforms;
  size: number;
  fade: number;
  far: number;
}

const LOOK: PlantLook = { uniforms, size: SIZE, fade: FADE, far: FAR };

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

  constructor(private world: World) {
    const t = new DataTexture(this.data, SIZE, SIZE, RGBAFormat);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.magFilter = t.minFilter = LinearFilter;
    this.texture = t;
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
      for (let k = 0; k < 4; k++)
        data[at + k] = Math.round(Math.min(1, this.out[k]) * 255);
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

export class ShaderPlants {
  /** Its group is to be added to the scene. */
  readonly blades?: PlantBlades;
  private field?: PlantField;
  private ground?: PlantGround;

  constructor(private world: World) {
    const rules = world.scatter.plantRules;
    if (!rules.length) return;
    this.field = new PlantField(world);
    uniforms.tPlants.value = this.field.texture;
    this.setLook(rules);
    this.ground = new PlantGround();
    uniforms.tPlGround.value = this.ground.texture;
    this.blades = gpuBackend()?.plantBlades(LOOK);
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

  /** A ground tile is drawn with a new geometry: the plants stand on it, but on none as coarse as `lod` > 1. */
  attach(tile: Mesh, lod: number): void {
    if (!this.field) return;
    if (lod > 1) this.forget(tile);
    else this.ground?.put(tile);
  }

  update(focus: Vector3): void {
    if (!this.field) return;
    this.field.update(focus);
    if (this.ground) {
      this.ground.follow(
        Math.round(focus.x / STEP) * STEP,
        Math.round(focus.z / STEP) * STEP,
        // (not the focus' own height: the map viewer's is not the camera's)
        this.world.heightfield.height(focus.x, focus.z),
      );
      uniforms.uPlBase.value = this.ground.base;
    }
  }

  dispose(): void {
    this.blades?.dispose();
    this.field?.texture.dispose();
    this.ground?.texture.dispose();
  }

  forget(tile: Mesh): void {
    this.ground?.drop(tile);
  }
}
