import {
  DataTexture,
  DataUtils,
  FloatType,
  HalfFloatType,
  LinearFilter,
  RepeatWrapping,
  RGBAFormat,
  Vector2,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';
import {
  type GrassField,
  TILE,
  TILE_FLOATS,
  WIDE_TEXEL,
  WIDE_TILES,
  WIDE_WINDOW,
} from '../../world/gpu-grass-field';
import type { TerrainJobs } from '../../world/terrain-jobs';
import { laySheets, swardLook, swardUniforms } from './sward';
import { copyPart } from './transfer';
import { TURF } from './turf';

/**
 * What grows where, for the grass the ground's shader draws past the short blades near the camera (WebGPU; sward.ts,
 * crop.ts): a coarse window of the map round the camera in float textures (world/gpu-grass-field.ts), filled a tile at a
 * time by the terrain worker. The blades themselves need none of it: turf.ts, blades.ts.
 */

/** How far the ground's shader draws the grass, how closely it looks, and its density: a plant per cell this wide (m). */
const SWARD: Record<string, { far: number; steps: number; cell: number }> = {
  high: { far: 1000, steps: 6, cell: 1.35 },
  medium: { far: 1000, steps: 4, cell: 2 },
  low: { far: 600, steps: 0, cell: 2.6 },
};
/** Tiles out in the worker at once. */
const MAX_ASKED = 2;
/** The camera moved further than this between two updates (m): a jump. */
const JUMP = 40;

/** The window: tiles that wrap round, so a move of the camera only fills the new ones. */
class Layer {
  readonly texture: DataTexture;
  readonly data = new Float32Array(TILE_FLOATS);
  /** Tint and size of what grows at each texel (`packLooks`). */
  readonly looks: DataTexture;
  private readonly tileTex: DataTexture;
  private readonly tileLooks: DataTexture;
  /** The world tile each window slot holds, and the one asked of the worker. */
  private readonly held = new Map<number, string>();
  readonly asked = new Map<number, string>();
  private readonly at = new Vector2();

  constructor(private readonly renderer: WebGLRenderer) {
    const cover = (size: number) => {
      const t = new DataTexture(
        new Uint16Array(size * size * 4),
        size,
        size,
        RGBAFormat,
        HalfFloatType,
      );
      t.minFilter = t.magFilter = LinearFilter;
      t.wrapS = t.wrapT = RepeatWrapping;
      t.needsUpdate = true;
      return t;
    };
    const looks = (data: Float32Array, side: number) => {
      const t = new DataTexture(data, side, side, RGBAFormat, FloatType);
      t.needsUpdate = true;
      return t;
    };
    this.texture = cover(WIDE_WINDOW);
    this.tileTex = cover(TILE);
    this.looks = looks(new Float32Array(WIDE_WINDOW ** 2 * 4), WIDE_WINDOW);
    this.tileLooks = looks(this.data.subarray(TILE * TILE * 4), TILE);
  }

  /** `data` into window slot `slot`, now holding the world tile `key`. */
  put(slot: number, key: string): void {
    this.at.set(
      (slot % WIDE_TILES) * TILE,
      Math.floor(slot / WIDE_TILES) * TILE,
    );
    const half = this.tileTex.image.data as unknown as Uint16Array;
    for (let i = 0; i < half.length; i++)
      half[i] = DataUtils.toHalfFloat(this.data[i]);
    copyPart(this.renderer, this.tileTex, this.texture, null, this.at);
    copyPart(this.renderer, this.tileLooks, this.looks, null, this.at);
    this.held.set(slot, key);
  }

  /** Nearest first: the window's tiles that are neither held nor asked for. */
  *missing(x: number, z: number) {
    const n = WIDE_TILES;
    const span = TILE * WIDE_TEXEL;
    const cx = Math.floor(x / span);
    const cz = Math.floor(z / span);
    const half = n >> 1;
    for (let r = 0; r <= half; r++)
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          // (an even window has one tile less on the far side)
          if (n % 2 === 0 && (dx === half || dz === half)) continue;
          const tx = cx + dx;
          const tz = cz + dz;
          const slot = (((tz % n) + n) % n) * n + (((tx % n) + n) % n);
          const key = `${tx},${tz}`;
          if (this.held.get(slot) === key || this.asked.get(slot) === key)
            continue;
          yield { tx, tz, slot, key };
        }
  }

  /** After a jump of the camera: every slot holding ground left behind is emptied, so nothing grows on another place's ground. */
  blankStale(x: number, z: number): void {
    const stale = [...this.missing(x, z)].filter((t) => this.held.has(t.slot));
    if (!stale.length) return;
    this.data.fill(0);
    for (const { slot } of stale) {
      this.put(slot, '');
      this.held.delete(slot);
    }
  }

  dispose(): void {
    this.texture.dispose();
    this.tileTex.dispose();
    this.looks.dispose();
    this.tileLooks.dispose();
  }
}

export interface GrassQuality {
  name: string;
  detailDensity: number;
}

export class GpuGrass {
  private readonly layer: Layer;
  /** ms spent filling tiles on this thread, and tiles filled (measurements). */
  readonly stats = { tiles: 0, ms: 0 };

  constructor(
    renderer: WebGLRenderer,
    private readonly field: GrassField,
    quality: GrassQuality,
    /** The green grass is the fresh spring sheet. */
    spring: boolean,
    /** The terrain worker; tiles are filled on this thread until it is ready, at load, and if it fails. */
    private readonly jobs?: TerrainJobs,
  ) {
    this.layer = new Layer(renderer);
    const { far, steps, cell } = SWARD[quality.name] ?? SWARD.high;
    const u = swardUniforms;
    u.cover.value = this.layer.texture;
    u.looks.value = this.layer.looks;
    u.range.value.set(TURF.from, TURF.to, far * 0.75, far);
    u.density.value.x = quality.detailDensity * cell ** 2;
    Object.assign(swardLook, { on: true, steps, spring, crop: field.hasCrop });
    void laySheets(renderer, spring);
  }

  /** The tile being filled on this thread, kept across frames. */
  private job?: { slot: number; key: string; steps: Generator<void, void> };
  /** The worker failed a tile: this thread fills from then on. */
  private workerFailed = false;
  private lastX = Infinity;
  private lastZ = Infinity;

  /**
   * Fills missing tiles round the camera, nearest first, for about `budget` ms. `here` = on this thread whatever the
   * worker says (the load). False once nothing is left to fill on this thread.
   */
  fill(camera: PerspectiveCamera, budget: number, here = false): boolean {
    const p = camera.position;
    const { layer } = this;
    // (a reset to the road, a replay's camera cut: not the drive's own few metres a frame)
    if (Math.hypot(p.x - this.lastX, p.z - this.lastZ) > JUMP) {
      this.job = undefined;
      layer.asked.clear();
      layer.blankStale(p.x, p.z);
    }
    this.lastX = p.x;
    this.lastZ = p.z;
    if (!here && !this.workerFailed && this.jobs?.ready && !this.jobs.failed) {
      this.job = undefined;
      this.ask(p.x, p.z);
      return false;
    }
    const t0 = performance.now();
    do {
      this.job ??= this.startTile(p.x, p.z);
      const job = this.job;
      if (!job) return false;
      const a = performance.now();
      if (job.steps.next().done) {
        layer.put(job.slot, job.key);
        this.stats.tiles++;
        this.job = undefined;
      }
      this.stats.ms += performance.now() - a;
    } while (performance.now() - t0 < budget);
    return true;
  }

  private startTile(x: number, z: number) {
    const next = this.layer.missing(x, z).next().value;
    if (!next) return undefined;
    const { tx, tz, slot, key } = next;
    return { slot, key, steps: this.field.tile(tx, tz, this.layer.data) };
  }

  /** Ask the worker for the nearest missing tiles, a few at a time (the terrain's own jobs queue behind them). */
  private ask(x: number, z: number): void {
    const { layer } = this;
    if (layer.asked.size >= MAX_ASKED) return;
    for (const { tx, tz, slot, key } of layer.missing(x, z)) {
      const sent = this.jobs!.grass(tx, tz, (r) => {
        // (a later tile took the slot meanwhile: this one is for ground left behind)
        if (layer.asked.get(slot) !== key) return;
        layer.asked.delete(slot);
        if (!r?.grass) {
          this.workerFailed = true;
          return;
        }
        layer.data.set(r.grass);
        layer.put(slot, key);
        this.stats.tiles++;
      });
      if (!sent) return;
      layer.asked.set(slot, key);
      if (layer.asked.size >= MAX_ASKED) return;
    }
  }

  dispose(): void {
    swardUniforms.cover.value = swardUniforms.looks.value = null;
    swardUniforms.range.value.setScalar(1e9);
    swardLook.on = swardLook.crop = false;
    this.layer.dispose();
  }
}
