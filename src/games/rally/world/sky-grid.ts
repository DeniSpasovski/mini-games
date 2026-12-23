import {
  Color,
  Data3DTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RepeatWrapping,
  RGBAFormat,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { copyPart } from '../engine/gpu/transfer';
import type { Environment } from '../engine/environment';
import { setSkyGrid } from '../engine/world-shading';
import { canopyOf, isVegetation } from './aerial-trees';
import type { ScatterChunk } from './scatter';
import {
  GRID_REACH,
  GRID_TILES,
  PROBE_CELL,
  PROBE_FLOATS,
  TILE_PROBES,
  TILE_SIZE,
  TREE_REACH,
} from './sky-bake';
import type { TerrainJobs } from './terrain-jobs';
import type { World } from './world';

/**
 * The sky light by place (daylight only): a grid of light probes round the camera, three r188's `LightProbeGrid` idea
 * fed by our own rays (world/sky-bake.ts, in the terrain worker) instead of six renders a probe. Each probe holds what
 * the hills, woods and buildings round it change in the open sky's light (`SkyProbe`); the vertex shaders add it
 * (`SKY_GRID_VERTEX` in engine/world-shading.ts), so it costs no fragment lookups and none of the road's 16 samplers.
 *
 * The texture is a window of `SIDE` probes that wraps: a tile keeps its texels while the camera moves, and a new one
 * overwrites the tile a window's width behind. It lights as far as every tile is in (`reach`, at most `GRID_REACH`): a load
 * waits for all of them (`fill`), after a jump without one the light grows outwards from the camera.
 */

const TILES = GRID_TILES;
const SIDE = TILES * TILE_PROBES;
/** Tiles are asked for this long before they are drawn (m). */
const LEAD = 60;
/**
 * Jobs with the worker at once: while the lit area misses a tile, and for the next ones. It answers in order, the terrain's
 * up to six among them: with fewer the light falls behind on a map that keeps the worker busy (Vodno).
 */
const FILLING = 5;
const AHEAD = 2;
/** `fill` gives up after this long (ms): the rest comes in on the move. */
const FILL_MAX = 5000;
/** How fast the lit area grows (m/s). */
const GROWTH = 120;
/** A tile baked before all the woods round it were generated is baked again, at the earliest after this long (ms). */
const RETRY = 2000;
/** Leaves pass light on besides sending it back: a crown is brighter than its colour. */
const CROWN_GAIN = 1.4;

const EMPTY = new Float32Array(2 * TILE_PROBES * TILE_PROBES * PROBE_FLOATS);

interface Tile {
  tx: number;
  tz: number;
  /** All the scatter round it was generated when it was baked. */
  whole: boolean;
  at: number;
}

export class SkyGrid {
  readonly texture: Data3DTexture;
  /** How far from the camera it lights now (m, 0 = off). */
  reach = 0;
  private slots: (Tile | undefined)[] = [];
  private pending = new Set<number>();
  private readonly stage: Data3DTexture;
  private readonly baseY: number;
  private rays: Environment['skyRays'] = null;
  private epoch = 0;
  private last = 0;
  private loading = false;
  private veg = new WeakMap<ScatterChunk, Float32Array>();
  private at = new Vector3();

  constructor(
    private renderer: WebGLRenderer,
    private world: World,
    private env: Environment,
    private jobs: TerrainJobs,
    /** The mean crown colour (linear). */
    private crown: Color,
    /** About where the stage is (the heights are kept relative to the ground there). */
    focus: { x: number; z: number },
  ) {
    this.baseY = Math.round(world.heightAt(focus.x, focus.z));
    this.texture = volume(SIDE);
    this.texture.wrapS = this.texture.wrapT = RepeatWrapping;
    this.stage = volume(TILE_PROBES);
    renderer.initTexture(this.texture);
  }

  /** Behind a loading screen: every tile in reach of `p`, lit at once. `tick` = the next frame. */
  async fill(
    p: { x: number; z: number },
    tick: () => Promise<void>,
  ): Promise<void> {
    const t0 = performance.now();
    this.loading = true;
    try {
      do {
        this.update(p);
        if (!this.rays || this.jobs.failed || this.reach >= GRID_REACH) return;
        await tick();
      } while (performance.now() - t0 < FILL_MAX);
    } finally {
      this.loading = false;
    }
  }

  /** Once a frame: asks for the tiles that come into reach, nearest first. */
  update(p: { x: number; z: number }, now = performance.now()): void {
    // (behind a loading screen as many as there is room for)
    while (this.step(p, now) && this.loading);
    this.at.set(p.x, p.z, this.baseY);
    setSkyGrid(this.texture, this.at, this.reach);
  }

  /** The lit area, and the next tile asked for (true). */
  private step(p: { x: number; z: number }, now: number): boolean {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.env.skyRays !== this.rays) {
      this.rays = this.env.skyRays;
      this.slots.length = 0;
      this.pending.clear();
      this.reach = 0;
      this.epoch++;
    }
    if (!this.rays || this.jobs.failed) {
      this.reach = 0;
      return false;
    }
    let nearX = 0;
    let nearZ = 0;
    let best = Infinity;
    let full = GRID_REACH;
    const reach = GRID_REACH + LEAD;
    const t0x = Math.floor((p.x - reach) / TILE_SIZE);
    const t0z = Math.floor((p.z - reach) / TILE_SIZE);
    for (let tz = t0z; tz * TILE_SIZE < p.z + reach; tz++)
      for (let tx = t0x; tx * TILE_SIZE < p.x + reach; tx++) {
        const dx = Math.max(
          0,
          tx * TILE_SIZE - PROBE_CELL - p.x,
          p.x - (tx + 1) * TILE_SIZE,
        );
        const dz = Math.max(
          0,
          tz * TILE_SIZE - PROBE_CELL - p.z,
          p.z - (tz + 1) * TILE_SIZE,
        );
        const d = Math.hypot(dx, dz);
        if (d > reach) continue;
        const slot = this.slots[slotOf(tx, tz)];
        const have = slot?.tx === tx && slot.tz === tz;
        if (!have) full = Math.min(full, d);
        if (this.pending.has(keyOf(tx, tz))) continue;
        if (have) {
          if (slot.whole || now - slot.at < RETRY) continue;
          slot.at = now;
          if (!this.wooded(tx, tz)) continue;
        }
        // (the missing ones first, then those baked before their woods were there)
        const rank = d + (have ? 1000 : 0);
        if (rank < best) {
          best = rank;
          nearX = tx;
          nearZ = tz;
        }
      }
    this.reach = this.loading ? full : Math.min(full, this.reach + GROWTH * dt);
    if (best === Infinity) return false;
    const room = this.pending.size < (full < GRID_REACH ? FILLING : AHEAD);
    return room && this.ask(nearX, nearZ);
  }

  /** All the scatter that reaches a tile is generated. */
  private wooded(tx: number, tz: number): boolean {
    let all = true;
    this.chunksRound(tx, tz, (c) => (all &&= !!c));
    return all;
  }

  private chunksRound(
    tx: number,
    tz: number,
    visit: (c: ScatterChunk | undefined) => void,
  ): void {
    const s = this.world.scatter;
    const cs = s.chunkSize;
    const x0 = Math.floor((tx * TILE_SIZE - TREE_REACH) / cs);
    const x1 = Math.floor(((tx + 1) * TILE_SIZE + TREE_REACH) / cs);
    const z0 = Math.floor((tz * TILE_SIZE - TREE_REACH) / cs);
    const z1 = Math.floor(((tz + 1) * TILE_SIZE + TREE_REACH) / cs);
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) visit(s.cachedChunk(cx, cz));
  }

  /** A chunk's trees, packed once (`TREE_FLOATS`); bushes shut out no sky. */
  private trees(chunk: ScatterChunk): Float32Array {
    let v = this.veg.get(chunk);
    if (v) return v;
    const out: number[] = [];
    for (const inst of chunk.instances) {
      if (!isVegetation(inst.asset)) continue;
      const c = canopyOf(inst.asset);
      const r = c.radius * inst.scale;
      if (r < 1) continue;
      out.push(
        inst.x,
        inst.z,
        r,
        inst.y + c.height * inst.scale,
        c.ry * inst.scale,
      );
    }
    v = new Float32Array(out);
    this.veg.set(chunk, v);
    return v;
  }

  private ask(tx: number, tz: number): boolean {
    const rays = this.rays!;
    const lists: Float32Array[] = [];
    let whole = true;
    let n = 0;
    this.chunksRound(tx, tz, (c) => {
      if (!c) {
        whole = false;
        return;
      }
      const v = this.trees(c);
      lists.push(v);
      n += v.length;
    });
    const trees = new Float32Array(n);
    n = 0;
    for (const v of lists) {
      trees.set(v, n);
      n += v.length;
    }
    const a = rays.groundAlbedo;
    const key = keyOf(tx, tz);
    const epoch = this.epoch;
    const sent = this.jobs.sky(
      {
        tx,
        tz,
        trees,
        light: {
          open: rays.open,
          groundSun: rays.groundSun,
          groundSky: rays.groundSky,
          leaf: [
            (CROWN_GAIN * this.crown.r) / a[0],
            (CROWN_GAIN * this.crown.g) / a[1],
            (CROWN_GAIN * this.crown.b) / a[2],
          ],
          sun: rays.sun,
        },
      },
      (r) => {
        if (epoch !== this.epoch) return;
        this.pending.delete(key);
        // (a tile that failed counts for nothing in the shaders: the older cuts stay there, and it is not asked again)
        this.upload(tx, tz, r?.sky ?? EMPTY);
        this.slots[slotOf(tx, tz)] = {
          tx,
          tz,
          whole: whole || !r?.sky,
          at: performance.now(),
        };
      },
    );
    if (sent) this.pending.add(key);
    return sent;
  }

  /** A baked tile into its place in the window: per layer first the colour + ground height, then the direction. */
  private upload(tx: number, tz: number, probes: Float32Array): void {
    const data = this.stage.image.data as unknown as Uint16Array;
    const half = DataUtils.toHalfFloat;
    const n = TILE_PROBES * TILE_PROBES;
    for (let layer = 0; layer < 2; layer++)
      for (let k = 0; k < n; k++) {
        const o = (layer * n + k) * PROBE_FLOATS;
        const a = (layer * n + k) * 4;
        const b = a + 2 * n * 4;
        for (let c = 0; c < 4; c++) {
          data[a + c] = half(probes[o + c] - (c === 3 ? this.baseY : 0));
          data[b + c] = half(probes[o + 4 + c]);
        }
      }
    this.stage.needsUpdate = true;
    copyPart(
      this.renderer,
      this.stage,
      this.texture,
      null,
      new Vector3(wrap(tx) * TILE_PROBES, wrap(tz) * TILE_PROBES, 0),
    );
  }

  dispose(): void {
    this.epoch++;
    setSkyGrid(null, this.at, 0);
    this.texture.dispose();
    this.stage.dispose();
  }
}

const wrap = (t: number): number => ((t % TILES) + TILES) % TILES;
const keyOf = (tx: number, tz: number): number => tx * 65536 + tz;
const slotOf = (tx: number, tz: number): number => wrap(tz) * TILES + wrap(tx);

/** `side` x `side` probes, 4 slices: colour low, high, direction low, high (the layers blend in the lookup). */
function volume(side: number): Data3DTexture {
  const t = new Data3DTexture(
    new Uint16Array(side * side * 4 * 4),
    side,
    side,
    4,
  );
  t.format = RGBAFormat;
  t.type = HalfFloatType;
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}
