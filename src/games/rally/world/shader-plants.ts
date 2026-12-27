/**
 * Shader plants (WebGPU, with the shader grass, world/shader-grass.ts): the tall grass-like plants - meadow and seeding
 * grass, wheat, reeds and cattails. `PlantField` keeps a map round the camera of what the map's scatter rules grow where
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

/** Wheat fades out between these (m from the camera), over the far wheat (engine/gpu/crop.ts). */
export const FADE = 85;
const FAR = 108;
/** The other plants: further, where they are a few pixels high. The far grass has no strip as narrow as a verge. */
const WIDE = { fade: 125, far: 180 };
/** A square map round the camera: texels a side, metres a texel, and how far from the camera it is read (m). */
export interface Grid {
  texels: number;
  texel: number;
  reach: number;
}
/** Metre by metre near the camera, twice as coarse from there on. */
export const GRIDS: { near: Grid; wide: Grid } = {
  near: { texels: 128, texel: 1, reach: 56 },
  wide: { texels: 192, texel: 2, reach: WIDE.far },
};
/** The maps follow the camera in steps of this many metres. */
const STEP = 4;
/** Texels of each map sampled in one update while driving (a step straight ahead brings 512 and 384 new ones). */
const BUDGET = 150;
const wrap = (v: number, n: number) => ((v % n) + n) % n;

/** (the far wheat reads them too, engine/gpu/crop.ts) */
export const uniforms = {
  /** What grows (`PlantField`), near and wide (`GRIDS`). */
  tPlants: { value: null as DataTexture | null },
  tPlantsWide: { value: null as DataTexture | null },
  /** The drawn ground's height at each texel's first corner (`PlantGround`), over `uPlBase`. */
  tPlGround: { value: null as DataTexture | null },
  tPlGroundWide: { value: null as DataTexture | null },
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

/** What the blades (engine/gpu/blades.ts) need: the uniforms, the maps, where the plants and the wheat fade out. */
export interface PlantLook {
  uniforms: typeof uniforms;
  grids: typeof GRIDS;
  fade: number;
  far: number;
  crop: { fade: number; far: number };
}

const LOOK: PlantLook = {
  uniforms,
  grids: GRIDS,
  ...WIDE,
  crop: { fade: FADE, far: FAR },
};

/**
 * How steep the land is (1 - its normal's y) by heights `CELL` m apart, each worked out when first asked for. The 1 m
 * heightfield builds a whole chunk for one place it does not have yet, 10-25 ms: near the camera the terrain worker has
 * brought them, as far out as the wide map not.
 */
class Steepness {
  private static readonly CELL = 4;
  private static readonly SIDE = 128;
  private height = new Float32Array(Steepness.SIDE ** 2);
  /** Which node each height is of. */
  private node = new Float64Array(Steepness.SIDE ** 2).fill(Number.NaN);

  constructor(private land: World['analytic']) {}

  private at(i: number, j: number): number {
    const { SIDE, CELL } = Steepness;
    const k = wrap(j, SIDE) * SIDE + wrap(i, SIDE);
    const id = j * 1e6 + i;
    if (this.node[k] !== id) {
      this.node[k] = id;
      this.height[k] = this.land.height(i * CELL, j * CELL);
    }
    return this.height[k];
  }

  readonly of = (x: number, z: number): number => {
    const { CELL } = Steepness;
    const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    const [a, b] = [this.at(i, j), this.at(i + 1, j)];
    const [c, d] = [this.at(i, j + 1), this.at(i + 1, j + 1)];
    const dx = (b + d - a - c) / 2 / CELL;
    const dz = (c + d - a - b) / 2 / CELL;
    return 1 - 1 / Math.sqrt(1 + dx * dx + dz * dz);
  };
}

/** Which plants stand round the camera (r tall grass, g crop, b reeds: cover 0..1; a the tall grass's height / 2 m), over one `Grid`. */
class PlantField {
  readonly texture: DataTexture;
  private data: Uint8Array;
  /** Waiting texels: where in the map, and their ground. */
  private queue: number[] = [];
  private cx = Number.NaN;
  private cz = Number.NaN;
  private out = new Float32Array(4);

  constructor(
    private world: World,
    private grid: Grid,
    private steep?: Steepness,
  ) {
    const n = grid.texels;
    this.data = new Uint8Array(n * n * 4);
    const t = new DataTexture(this.data, n, n, RGBAFormat);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.magFilter = t.minFilter = LinearFilter;
    this.texture = t;
  }

  /**
   * Follow the camera: what a step brings into the window (it wraps round) lies past the grid's reach until the next step, so
   * it is spread over the frames between them and there by then at any speed.
   */
  update(focus: Vector3): void {
    const cx = Math.round(focus.x / STEP) * STEP;
    const cz = Math.round(focus.z / STEP) * STEP;
    let budget = BUDGET;
    if (cx !== this.cx || cz !== this.cz) {
      const { texels, texel, reach } = this.grid;
      const half = (texels * texel) / 2;
      const dx = cx - this.cx;
      const dz = cz - this.cz;
      this.sample(Infinity);
      this.cx = cx;
      this.cz = cz;
      // (a start, from NaN, or a jump fills at once: ground within reach would be missing until it is all sampled)
      if (!(Math.max(Math.abs(dx), Math.abs(dz)) <= half - reach - STEP))
        budget = Infinity;
      const x0 = cx - half;
      const z0 = cz - half;
      const x1 = cx + half;
      const z1 = cz + half;
      if (!(Math.abs(dx) < 2 * half && Math.abs(dz) < 2 * half))
        this.wait(x0, z0, x1, z1);
      else {
        if (dx) this.wait(dx > 0 ? x1 - dx : x0, z0, dx > 0 ? x1 : x0 - dx, z1);
        // (the rest of the rows: the columns above have their ends)
        const [a, b] = dx > 0 ? [x0, x1 - dx] : [x0 - dx, x1];
        if (dz) this.wait(a, dz > 0 ? z1 - dz : z0, b, dz > 0 ? z1 : z0 - dz);
      }
    }
    this.sample(budget);
  }

  private wait(x0: number, z0: number, x1: number, z1: number): void {
    const { texels: n, texel } = this.grid;
    for (let z = z0; z < z1; z += texel)
      for (let x = x0; x < x1; x += texel)
        this.queue.push(wrap(z / texel, n) * n + wrap(x / texel, n), x, z);
  }

  /** Up to `left` waiting texels; the map goes to the graphics card with the last of them. */
  private sample(left: number): void {
    const q = this.queue;
    if (!q.length) return;
    const middle = this.grid.texel / 2;
    while (q.length && left-- > 0) {
      const z = q.pop()!;
      const x = q.pop()!;
      const s = q.pop()!;
      this.world.scatter.plantAt(
        x + middle,
        z + middle,
        this.out,
        this.steep?.of,
      );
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
 * The height of the ground tiles as they are drawn, over one `Grid` round the camera: every stem stands on it, wherever
 * the view ray came in.
 */
export class PlantGround {
  readonly texture: DataTexture;
  base = 0;
  private data: Uint16Array;
  private height: Float32Array;
  private tiles = new Map<Mesh, GroundTile>();
  private cx = Number.NaN;
  private cz = Number.NaN;

  constructor(private grid: Grid) {
    const n = grid.texels;
    this.data = new Uint16Array(n * n);
    this.height = new Float32Array(n * n);
    const t = new DataTexture(this.data, n, n, RedFormat, HalfFloatType);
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
    const h = (this.grid.texels * this.grid.texel) / 2;
    const [dx, dz] = [cx - this.cx, cz - this.cz];
    this.cx = cx;
    this.cz = cz;
    // (only what the move brought in; all of it at a start, from NaN, or after a jump)
    const all = !(Math.abs(dx) < 2 * h && Math.abs(dz) < 2 * h);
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
    const { texels: n, texel } = this.grid;
    const h = (n * texel) / 2;
    const { pos, step, nx, nz } = g;
    const first = (v: number) => Math.ceil(v / texel) * texel;
    const ax = first(Math.max(g.x, x0, this.cx - h));
    const az = first(Math.max(g.z, z0, this.cz - h));
    const bx = Math.min(g.x + (nx - 1) * step, x1 - 1, this.cx + h - 1);
    const bz = Math.min(g.z + (nz - 1) * step, z1 - 1, this.cz + h - 1);
    if (!(ax <= bx && az <= bz)) return;
    for (let z = az; z <= bz; z += texel) {
      // (the last row and column: from the cell before them)
      const j = Math.min(nz - 2, Math.floor((z - g.z) / step));
      const fz = (z - g.z) / step - j;
      const row = wrap(z / texel, n) * n;
      for (let x = ax; x <= bx; x += texel) {
        const i = Math.min(nx - 2, Math.floor((x - g.x) / step));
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
        const at = row + wrap(x / texel, n);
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
  private fields: PlantField[] = [];
  private near?: PlantGround;
  private wide?: PlantGround;

  constructor(private world: World) {
    const rules = world.scatter.plantRules;
    if (!rules.length) return;
    const near = new PlantField(world, GRIDS.near);
    const wide = new PlantField(
      world,
      GRIDS.wide,
      new Steepness(world.analytic),
    );
    this.fields.push(near, wide);
    uniforms.tPlants.value = near.texture;
    uniforms.tPlantsWide.value = wide.texture;
    this.setLook(rules);
    this.near = new PlantGround(GRIDS.near);
    this.wide = new PlantGround(GRIDS.wide);
    uniforms.tPlGround.value = this.near.texture;
    uniforms.tPlGroundWide.value = this.wide.texture;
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

  /** A ground tile is drawn with a new geometry: the plants stand on it, but near the camera on none as coarse as `lod` > 1. */
  attach(tile: Mesh, lod: number): void {
    this.wide?.put(tile);
    if (lod > 1) this.near?.drop(tile);
    else this.near?.put(tile);
  }

  update(focus: Vector3): void {
    const { near, wide } = this;
    if (!near || !wide) return;
    for (const f of this.fields) f.update(focus);
    // (not the focus' own height: the map viewer's is not the camera's)
    const y = this.world.heightfield.height(focus.x, focus.z);
    for (const g of [near, wide])
      g.follow(
        Math.round(focus.x / STEP) * STEP,
        Math.round(focus.z / STEP) * STEP,
        y,
      );
    // (both follow the same height: one base)
    uniforms.uPlBase.value = near.base;
  }

  dispose(): void {
    this.blades?.dispose();
    for (const f of this.fields) f.texture.dispose();
    this.near?.texture.dispose();
    this.wide?.texture.dispose();
  }

  forget(tile: Mesh): void {
    this.near?.drop(tile);
    this.wide?.drop(tile);
  }
}
