import {
  BufferAttribute,
  Color,
  DataTexture,
  DataUtils,
  DoubleSide,
  FloatType,
  Frustum,
  Group,
  HalfFloatType,
  InstancedBufferGeometry,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NearestFilter,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  Vector2,
  Vector3,
  Vector4,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';
import {
  IndirectStorageBufferAttribute,
  StorageBufferAttribute,
  type ComputeNode,
  type Node,
  type NodeMaterial,
  type WebGPURenderer,
} from 'three/webgpu';
import {
  atan,
  atomicAdd,
  atomicLoad,
  atomicStore,
  clamp,
  cos,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  instanceIndex,
  int,
  ivec2,
  length,
  max,
  min,
  mix,
  positionGeometry,
  sin,
  smoothstep,
  step,
  storage,
  texture,
  uint,
  uniform,
  uniformArray,
  uv,
  uvec2,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  CLEAR_STEPS,
  type GrassField,
  type GrassWindow,
  tileFloats,
  NEAR_TEXEL,
  NEAR_TILES,
  NEAR_WINDOW,
  TALL_SHARE,
  TEXEL,
  TILE,
  TILES,
  WIDE_TEXEL,
  WIDE_TILES,
  WINDOW,
} from '../../world/gpu-grass-field';
import { shaderGrass } from '../../world/shader-grass';
import type { TerrainJobs } from '../../world/terrain-jobs';
import { CELLS, GRASS_SHEET, cardColor, cellRect, plantSheet } from '../grass';
import { card } from './props';
import { coordinatesOf, gpuMaterial } from './switch';
import {
  looksAt,
  ORIGIN,
  patchAt,
  rand,
  swardLook,
  swardUniforms,
  TALL,
  toneAt,
} from './sward';
import { copyPart } from './transfer';
import { TURF } from './turf';
import { ws, type F, type V2, type V3, type V4 } from './world';

/**
 * The grass (WebGPU): the CPU says what grows where, the GPU does the rest. Round the camera lies a grid of cells
 * (`Reach`), and everything about a cell's plant (place, turn, size, sheet) is a hash of its world cell, so nothing is
 * rebuilt while driving and nothing swims. Once a frame a compute pass walks the cells, reads the ground and the cover
 * (float textures of world/gpu-grass-field.ts, filled a tile at a time by the terrain worker), drops what the camera cannot
 * see and lists the cards left; one indirect draw shows the list, near cards first. Past the last cards the ground's own
 * shader draws the grass, without geometry (sward.ts), from a third, coarse window.
 */

/**
 * One plant of every block of 2 x 2 cells is a keeper: it stands in its place from the camera to `end`, and changes its
 * look (`near` to `far`) slowly on the way. The other three (extras) stand only where grass is denser than one plant
 * a block, and thin out round `extras` m. So no plant is swapped for another one: with other plants near and far, a
 * belt of grass sinking and rising ran ahead of the car.
 */
interface Reach {
  /** Grid cell (m), one plant in each at most. */
  cell: number;
  /** Cards of a plant near the camera; one less far away. */
  planes: number;
  /** Half the extras are gone here (m). */
  extras: number;
  /** The last cards (m). */
  end: number;
  /** The ground's grass past them is as dense as one plant per cell of this size (m). */
  ground: number;
  /** Card width near and far, and height far. */
  wide: [number, number];
  tall: number;
}

const REACH: Record<string, Reach> = {
  high: {
    cell: 0.7,
    planes: 3,
    extras: 48,
    end: 135,
    ground: 1.35,
    wide: [1, 1.45],
    tall: 1.1,
  },
  medium: {
    cell: 0.95,
    planes: 3,
    extras: 35,
    end: 90,
    ground: 2,
    wide: [1.1, 1.8],
    tall: 1.05,
  },
  low: {
    cell: 1.25,
    planes: 2,
    extras: 30,
    end: 80,
    ground: 2.6,
    wide: [1.2, 2.2],
    tall: 1.05,
  },
};

/** Past the last cards the ground's shader draws the grass (engine/gpu/sward.ts): how far, and how closely it looks. */
const SWARD: Record<string, { far: number; steps: number }> = {
  high: { far: 1000, steps: 6 },
  medium: { far: 1000, steps: 4 },
  low: { far: 600, steps: 0 },
};

const KINDS = ['dry', 'green', 'spring'] as const;
/** The extras go over a strip round `Reach.extras` `width` wide (shares of it), each over `grow` at a distance of its own. */
const THIN = { width: 0.7, grow: 0.35 };
/** A plant's look changes from near to far between these (x `Reach.extras`). */
const MORPH = [0.5, 1.6];
/**
 * The last cards go over this share of `Reach.end`, each over `CARD_GOES` of that strip. The ground takes over along it so
 * that cards and ground together hide as much of it all the way (`shown` in engine/gpu/sward.ts).
 */
const CARDS_END = 0.37;
const CARD_GOES = 0.5;
/** The heights of the 1 m window hold up to x, those of the 2 m one from y (m from the camera). */
const NEAR_HEIGHTS = [60, 90];
/** Tiles of one window out in the worker at once. */
const MAX_ASKED = 2;
/** The camera moved further than this between two updates (m): a jump. */
const JUMP = 40;
/** A near height texel that holds none. */
const NO_HEIGHT = -100000;
/** The largest share of a pass's cards one view shows (the widest lens sees a third of the circle). */
const SEEN = 0.55;
/** A toroidal window of tiles round the camera in a float texture, filled a tile at a time. */
class Layer {
  readonly texture: DataTexture;
  readonly data: Float32Array;
  /** Tint and size of what grows at each texel (`packLooks`). */
  readonly looks: DataTexture | null = null;
  private readonly tileTex: DataTexture;
  private readonly tileLooks: DataTexture | null = null;
  /** The world tile each window slot holds, and the one asked of the worker. */
  private readonly held = new Map<number, string>();
  readonly asked = new Map<number, string>();
  private readonly at = new Vector2();

  constructor(
    private readonly renderer: WebGLRenderer,
    readonly window: GrassWindow,
    private readonly texel: number,
    private readonly tiles: number,
  ) {
    const near = window === 'near';
    const wide = window === 'wide';
    const channels = near ? 1 : 4;
    const make = (data: Float32Array, size: number) => {
      const t = new DataTexture(
        wide ? new Uint16Array(data.length) : data,
        size,
        size,
        near ? RedFormat : RGBAFormat,
        wide ? HalfFloatType : FloatType,
      );
      t.minFilter = t.magFilter = wide ? LinearFilter : NearestFilter;
      if (wide) t.wrapS = t.wrapT = RepeatWrapping;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      return t;
    };
    const size = TILE * tiles;
    this.data = new Float32Array(tileFloats(window));
    const cover = TILE * TILE * channels;
    this.texture = make(new Float32Array(size * size * channels), size);
    this.tileTex = make(this.data.subarray(0, cover), TILE);
    if (near) return;
    const looks = (data: Float32Array, side: number) => {
      const t = new DataTexture(data, side, side, RGBAFormat, FloatType);
      t.needsUpdate = true;
      return t;
    };
    this.looks = looks(new Float32Array(size * size * 4), size);
    this.tileLooks = looks(this.data.subarray(cover), TILE);
  }

  /** `data` into window slot `slot`, now holding the world tile `key`. */
  put(slot: number, key: string): void {
    this.at.set(
      (slot % this.tiles) * TILE,
      Math.floor(slot / this.tiles) * TILE,
    );
    if (this.window === 'wide') {
      const half = this.tileTex.image.data as unknown as Uint16Array;
      for (let i = 0; i < half.length; i++)
        half[i] = DataUtils.toHalfFloat(this.data[i]);
    }
    copyPart(this.renderer, this.tileTex, this.texture, null, this.at);
    if (this.looks)
      copyPart(this.renderer, this.tileLooks!, this.looks, null, this.at);
    this.held.set(slot, key);
  }

  /** Nearest first: the window's tiles that are neither held nor asked for. */
  *missing(x: number, z: number) {
    const n = this.tiles;
    const span = TILE * this.texel;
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

  /**
   * After a jump of the camera: every slot holding ground left behind is emptied (no cover; no near height), so
   * nothing stands on another place's ground while the tiles fill.
   */
  blankStale(x: number, z: number): void {
    const stale = [...this.missing(x, z)].filter((t) => this.held.has(t.slot));
    if (!stale.length) return;
    this.data.fill(this.window === 'near' ? NO_HEIGHT : 0);
    for (const { slot } of stale) {
      this.put(slot, '');
      this.held.delete(slot);
    }
  }

  dispose(): void {
    this.texture.dispose();
    this.tileTex.dispose();
    this.looks?.dispose();
    this.tileLooks?.dispose();
  }
}

type U = Node<'uint'>;
type U2 = Node<'uvec2'>;

export interface GrassQuality {
  name: string;
  grassNear: number;
  detailDensity: number;
  antialias: boolean;
}
/** What the material needs of the list (`grassCards` builds it into the card material). */
interface CardData {
  cards: { element(i: unknown): unknown };
}

export class GpuGrass {
  readonly group = new Group();
  /** The near heights first: what the car is on. */
  private readonly layers: Layer[];
  private readonly eye = uniform(new Vector3());
  private readonly planes = Array.from({ length: 6 }, () => new Vector4());
  private readonly planesU = uniformArray(this.planes, 'vec4');
  private readonly frustum = new Frustum();
  private readonly view = new Matrix4();
  private readonly lastView = new Matrix4();
  private readonly passes: ComputeNode[] = [];
  private readonly material: MeshStandardMaterial;
  private readonly geometry: InstancedBufferGeometry;
  /** A tile changed since the last list. */
  private changed = true;
  /** ms spent filling tiles on this thread, tiles filled, and the most cards the list holds (measurements). */
  readonly stats = { tiles: 0, ms: 0, room: 0 };
  /** The cards listed last, three texels each (measurements). */
  readonly list: StorageBufferAttribute;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly field: GrassField,
    quality: GrassQuality,
    /** The green grass is the fresh spring sheet. */
    spring: boolean,
    /** The terrain worker; tiles are filled on this thread until it is ready, at load, and if it fails. */
    private readonly jobs?: TerrainJobs,
  ) {
    this.group.name = 'gpu grass';
    const near = new Layer(renderer, 'near', NEAR_TEXEL, NEAR_TILES);
    const far = new Layer(renderer, 'mid', TEXEL, TILES);
    const wide = new Layer(renderer, 'wide', WIDE_TEXEL, WIDE_TILES);
    // (shader grass: no cards, the near ground's own blades instead, engine/gpu/turf.ts)
    this.layers = shaderGrass() ? [wide] : [near, far, wide];
    const reach = REACH[quality.name] ?? REACH.high;
    const { far: end, steps } = SWARD[quality.name] ?? SWARD.high;
    const last = reach.end;
    const u = swardUniforms;
    u.cover.value = wide.texture;
    u.range.value.set(last * (1 - CARDS_END), last, end * 0.75, end);
    if (shaderGrass()) u.range.value.set(TURF.from, TURF.to, end * 0.75, end);
    u.looks.value = wide.looks;
    u.density.value.x = quality.detailDensity * reach.ground ** 2;
    // (the wheat's own cards end at 90 m; without cards the ground takes over from plants.ts)
    const crop = shaderGrass() && field.hasCrop;
    Object.assign(swardLook, { on: true, steps, spring, crop });
    // Near cards first on the list: the keepers round the camera, the extras, then the keepers further out.
    const thinned = reach.extras * (1 + (THIN.width + THIN.grow) / 2);
    const walks = [
      { keeper: true, from: 0, to: reach.extras },
      { keeper: false, from: 0, to: thinned },
      { keeper: true, from: reach.extras, to: last },
    ].map((w) => ({
      ...w,
      side: Math.ceil((2 * w.to) / (reach.cell * (w.keeper ? 2 : 1))) + 2,
    }));
    const room = walks.reduce(
      (n, w) => n + Math.ceil(w.side ** 2 * reach.planes * SEEN),
      0,
    );
    this.stats.room = room;

    const geometry = (this.geometry = quad());
    const args = new IndirectStorageBufferAttribute(
      new Uint32Array([geometry.index!.count, 0, 0, 0, 0]),
      5,
    );
    geometry.setIndirect(args);
    const list = (this.list = new StorageBufferAttribute(
      new Float32Array(room * 12),
      4,
    ));
    const out = storage(list, 'vec4');
    const count = storage(
      new StorageBufferAttribute(new Uint32Array(1), 1),
      'uint',
    ).toAtomic();
    const first = count.element(uint(0));
    this.passes.push(
      Fn(() => {
        atomicStore(first, uint(0));
      })().compute(1),
    );
    const ground = texture(far.texture);
    const heights = texture(near.texture);
    const looks = texture(far.looks!);
    for (const w of walks)
      this.passes.push(
        this.walk(reach, w, {
          ground: ground as never,
          heights: heights as never,
          looks: looks as never,
          room,
          quality,
          spring,
          add: () => atomicAdd(first, uint(1)) as unknown as U,
          put: (k, a, b, c) => {
            const at = k.mul(uint(3)).toVar();
            out.element(at).assign(a);
            out.element(at.add(uint(1))).assign(b);
            out.element(at.add(uint(2))).assign(c);
          },
        }),
      );
    const argsOut = storage(args, 'uint');
    this.passes.push(
      Fn(() => {
        argsOut
          .element(uint(1))
          .assign(min(atomicLoad(first) as unknown as F, uint(room) as never));
      })().compute(1),
    );

    const m = (this.material = new MeshStandardMaterial({
      alphaTest: 0.35,
      side: DoubleSide,
      roughness: 1,
    }));
    m.alphaToCoverage = quality.antialias;
    m.defines = { RALLY_GROUND: 1 };
    m.userData.plant = true;
    m.name = 'gpu grass';
    gpuMaterial(m, 'gpu grass', {
      cards: storage(list, 'vec4').toReadOnly(),
    } satisfies CardData);
    const mesh = new Mesh(geometry, m);
    mesh.name = 'gpu grass';
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    if (!shaderGrass()) this.group.add(mesh);
  }

  /** The pass over the blocks (keepers) or the cells (extras) between two distances: their cards in view onto the list. */
  private walk(
    reach: Reach,
    walk: { keeper: boolean; from: number; to: number; side: number },
    d: {
      ground: V4 & { load(at: unknown): V4 };
      heights: V4 & { load(at: unknown): V4 };
      looks: V4 & { load(at: unknown): V4 };
      room: number;
      quality: GrassQuality;
      spring: boolean;
      add(): U;
      put(k: U, a: V4, b: V4, c: V4): void;
    },
  ): ComputeNode {
    const { planes, extras, end } = reach;
    const { keeper, side } = walk;
    const size = reach.cell * (keeper ? 2 : 1);
    // (whole numbers, made positive first: a float mod can give the window size itself)
    const wrap = (t: unknown, window: number) =>
      (t as ReturnType<typeof ivec2>)
        .add(int(window * 4096))
        .mod(int(window)) as unknown;
    /** The four texels round `p` and the place between them. */
    const four = (p: V2, texel: number) => {
      const g = p.div(texel).sub(0.5).toVar();
      const g0 = floor(g).toVar();
      const i = ivec2(g0).toVar();
      return {
        f: g.sub(g0).toVar(),
        at: [
          i,
          i.add(ivec2(1, 0)),
          i.add(ivec2(0, 1)),
          i.add(ivec2(1, 1)),
        ] as const,
      };
    };
    const green = d.spring ? 2 : 1;
    const { quality } = d;
    return Fn(() => {
      const n = int(instanceIndex);
      const cell = ivec2(floor(this.eye.xz.div(size)))
        .sub(int(side >> 1))
        .add(ivec2(n.mod(int(side)), n.div(int(side))))
        .toVar();
      const id = uvec2(cell.add(int(ORIGIN))).toVar() as unknown as U2;
      // (blocks and cells share their numbers: other hashes)
      const r = (s: number) => rand(id, uint(keeper ? s + 100 : s));
      /** The cell of a block its keeper stands in. */
      const kept = (block: U2) => {
        const i = int(rand(block, uint(114)).mul(3.999)).toVar();
        return ivec2(i.mod(int(2)), i.div(int(2)));
      };
      const jitter = vec2(r(1), r(2));
      const p = (
        keeper
          ? vec2(cell).add(vec2(kept(id)).add(jitter).mul(0.5))
          : vec2(cell).add(jitter)
      )
        .mul(size)
        .toVar();
      const rel = p.sub(this.eye.xz).toVar();
      const away = length(rel).toVar();
      /** 0..1: what is left of this plant, each going at a distance of its own. */
      const grown = (
        keeper
          ? float(1).sub(
              clamp(
                away
                  .div(end)
                  .sub(1 - CARDS_END)
                  .div(CARDS_END)
                  .sub(r(3).mul(1 - CARD_GOES))
                  .div(CARD_GOES),
                0,
                1,
              ),
            )
          : float(1).sub(
              smoothstep(
                -THIN.grow / 2,
                THIN.grow / 2,
                away.div(extras).sub(1).add(r(3).sub(0.5).mul(THIN.width)),
              ),
            )
      ).toVar();
      if (keeper)
        grown.mulAssign(
          away
            .greaterThanEqual(walk.from)
            .and(away.lessThan(walk.to))
            .select(1, 0),
        );
      else {
        const block = id.div(uint(2)).toVar() as unknown as U2;
        const own = id.sub(block.mul(uint(2)));
        const its = uvec2(
          kept(block.add(uint(ORIGIN / 2)) as unknown as U2),
        ).toVar();
        grown.mulAssign(
          own.x.equal(its.x).and(own.y.equal(its.y)).select(0, 1),
        );
      }
      If(grown.greaterThan(0), () => {
        const g = four(p as unknown as V2, TEXEL);
        const [a, b, c, e] = g.at.map((t) => d.ground.load(wrap(t, WINDOW)));
        // (each texel's packed clearance taken apart before they blend)
        const parts = [a, b, c, e].map((t) => {
          const v = t.toVar();
          const tall = v.z.mul(fract(v.w)).div(TALL_SHARE);
          return {
            v: vec4(v.xyz, floor(v.w).div(CLEAR_STEPS)),
            tall: tall.toVar(),
          };
        });
        const blend = <T>(q: T[]) =>
          mix(
            mix(q[0] as F, q[1] as F, g.f.x),
            mix(q[2] as F, q[3] as F, g.f.x),
            g.f.y,
          ) as unknown as T;
        const s = blend(parts.map((q) => q.v)).toVar();
        const tallHere = blend(parts.map((q) => q.tall)).toVar();
        const boost = float(1).add(
          float(quality.grassNear - 1).mul(
            float(1).sub(smoothstep(17, 23, s.w)),
          ),
        );
        // Plants wanted in a block of four cells: the first is the keeper, the extras share the rest.
        const block = s.y
          .mul(boost)
          .mul(quality.detailDensity * (2 * reach.cell) ** 2);
        const grows = r(4).lessThan(
          keeper ? block : min(block, 4).sub(min(block, 1)).div(3),
        );
        If(s.w.greaterThan(0.6).and(grows), () => {
          // Near the camera the height of the 1 m window (the 2 m texels miss banks and ditch lips).
          if (walk.from < NEAR_HEIGHTS[1])
            If(away.lessThan(NEAR_HEIGHTS[1]), () => {
              const h = four(p as unknown as V2, NEAR_TEXEL);
              const [h1, h2, h3, h4] = h.at.map((t) =>
                d.heights.load(wrap(t, NEAR_WINDOW)).x.toVar(),
              );
              // (a blanked tile holds no heights: the 2 m ones then)
              If(
                min(min(h1, h2), min(h3, h4)).greaterThan(NO_HEIGHT / 2),
                () => {
                  s.x.assign(
                    mix(
                      mix(mix(h1, h2, h.f.x), mix(h3, h4, h.f.x), h.f.y),
                      s.x,
                      smoothstep(NEAR_HEIGHTS[0], NEAR_HEIGHTS[1], away),
                    ),
                  );
                },
              );
            });
          const looks = looksAt(d.looks, p as unknown as V2, TEXEL, WINDOW);
          const straw = r(5).mul(s.y).lessThan(s.z).toVar();
          // The knee-high seeding straw of verges and fallow.
          const tallOne = straw.and(r(13).mul(s.z).lessThan(tallHere)).toVar();
          const patch = patchAt(p as unknown as V2).toVar();
          const tone = toneAt(
            p as unknown as V2,
            patch as unknown as F,
            straw.select(float(1), float(0)) as unknown as F,
          ).toVar();
          const shade = r(12).mul(0.32).add(0.84).toVar();
          const tuft = r(7).mul(0.66).add(0.67).toVar();
          /** 0..1: from the near look to the far one, a card less but wider ones. */
          const far = smoothstep(
            extras * MORPH[0],
            extras * MORPH[1],
            away,
          ).toVar();
          const tall = tuft
            .mul(mix(1, reach.tall, far))
            .mul(grown)
            .toVar();
          const girth = tuft
            .mul(mix(reach.wide[0], reach.wide[1], far))
            .mul(0.9)
            .mul(grown)
            .toVar();
          for (let k = 0; k < planes; k++) {
            // In a lush spot the second card of a tall tuft is a low green one.
            const under =
              k === 1
                ? tallOne
                    .and(
                      r(11).greaterThan(
                        smoothstep(-0.45, 0.45, patch).mul(0.5).add(0.45),
                      ),
                    )
                    .toVar()
                : null;
            const dry = (under ? straw.and(under.not()) : straw).toVar();
            const sort = <T>(of: (k: 'dry' | 'tall' | 'green') => T) =>
              dry.select(
                tallOne.select(of('tall') as F, of('dry') as F),
                of('green') as F,
              ) as unknown as T;
            const scale = sort((k) => looks[k].w).toVar();
            const h = sort((k) => float(TALL[k]))
              .mul(tall)
              .mul(scale);
            const high = (under ? h.mul(under.select(0.55, 1)) : h).toVar();
            // (the last card gets narrow, not low, on its way out)
            const wide = girth
              .mul(scale)
              .mul(k === planes - 1 ? float(1).sub(far) : 1)
              .toVar();
            const middle = vec3(p.x, s.x.add(high.mul(0.5)), p.y).toVar();
            const round = max(wide, high).mul(0.6).add(0.25).toVar();
            const inside = float(1e9).toVar();
            for (let j = 0; j < 6; j++) {
              const q = this.planesU.element(int(j)) as unknown as V4;
              inside.assign(min(inside, dot(q.xyz, middle).add(q.w)));
            }
            If(
              inside
                .greaterThan(round.negate())
                .and(min(high, wide).greaterThan(0.02)),
              () => {
                const at = d.add().toVar();
                If(at.lessThan(uint(d.room)), () => {
                  // The cards left stand evenly round the stem again.
                  const left = planes - 1;
                  const own = r(8).mul(Math.PI);
                  const turn = (
                    left > 1
                      ? own.add(
                          mix(
                            (k * Math.PI) / planes,
                            Math.min(k / left, 1) * Math.PI,
                            k < left ? far : 0,
                          ),
                        )
                      : // One card only: it turns to the camera (a little off, so the rows do not comb).
                        facing(
                          own.add((k * Math.PI) / planes) as unknown as F,
                          atan(rel.x, rel.y.negate()).add(
                            r(8).sub(0.5).mul(0.9),
                          ) as unknown as F,
                          far as unknown as F,
                        )
                  ).toVar();
                  const gain = (
                    under
                      ? under.select(
                          mix(vec3(1), tone, 0.3).mul(vec3(2, 1.55, 1.1)),
                          tone,
                        )
                      : tone
                  )
                    .mul(shade)
                    .mul(sort((k) => looks[k].xyz as unknown as V3));
                  const pick = dry
                    .select(float(0), float(green * 4))
                    .add(floor(r(6 + k).mul(3.999)));
                  const flip = r(20 + k)
                    .lessThan(0.5)
                    .select(float(-1), float(1));
                  d.put(
                    at as unknown as U,
                    vec4(p.x, s.x.sub(0.05), p.y, high) as unknown as V4,
                    vec4(
                      cos(turn).mul(wide),
                      sin(turn).mul(wide),
                      pick,
                      flip,
                    ) as unknown as V4,
                    vec4(
                      gain.mul(r(9).mul(0.12).add(0.92)),
                      away,
                    ) as unknown as V4,
                  );
                });
              },
            );
          }
        });
      });
    })().compute(side * side);
  }

  /** The tile being filled on this thread, kept across frames. */
  private job?: {
    layer: Layer;
    slot: number;
    key: string;
    steps: Generator<void, void>;
  };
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
    // (a reset to the road, a replay's camera cut: not the drive's own few metres a frame)
    if (Math.hypot(p.x - this.lastX, p.z - this.lastZ) > JUMP) {
      this.job = undefined;
      for (const layer of this.layers) {
        layer.asked.clear();
        layer.blankStale(p.x, p.z);
      }
      this.changed = true;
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
        job.layer.put(job.slot, job.key);
        this.stats.tiles++;
        this.changed = true;
        this.job = undefined;
      }
      this.stats.ms += performance.now() - a;
    } while (performance.now() - t0 < budget);
    return true;
  }

  /** Lists the cards `camera` sees: right before the frame is drawn (a still camera keeps its list). */
  place(camera: PerspectiveCamera): void {
    if (shaderGrass()) return;
    camera.updateMatrixWorld();
    this.view.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    if (!this.changed && this.view.equals(this.lastView)) return;
    this.lastView.copy(this.view);
    this.changed = false;
    this.eye.value.setFromMatrixPosition(camera.matrixWorld);
    this.frustum.setFromProjectionMatrix(
      this.view,
      coordinatesOf(this.renderer),
    );
    this.frustum.planes.forEach((q, i) =>
      this.planes[i].set(q.normal.x, q.normal.y, q.normal.z, q.constant),
    );
    void (this.renderer as unknown as WebGPURenderer).compute(this.passes);
  }

  private startTile(x: number, z: number) {
    for (const layer of this.layers) {
      const next = layer.missing(x, z).next().value;
      if (!next) continue;
      const { tx, tz, slot, key } = next;
      const steps = this.field.fill(layer.window, tx, tz, layer.data);
      return { layer, slot, key, steps };
    }
    return undefined;
  }

  /** Ask the worker for the nearest missing tiles, a few at a time (the terrain's own jobs queue behind them). */
  private ask(x: number, z: number): void {
    for (const layer of this.layers) {
      if (layer.asked.size >= MAX_ASKED) continue;
      for (const { tx, tz, slot, key } of layer.missing(x, z)) {
        const sent = this.jobs!.grass(tx, tz, layer.window, (r) => {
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
          this.changed = true;
        });
        if (!sent) return;
        layer.asked.set(slot, key);
        if (layer.asked.size >= MAX_ASKED) break;
      }
    }
  }

  dispose(): void {
    swardUniforms.cover.value = swardUniforms.looks.value = null;
    swardUniforms.range.value.setScalar(1e9);
    swardLook.on = false;
    this.material.dispose();
    this.geometry.dispose();
    for (const l of this.layers) l.dispose();
    for (const p of this.passes) p.dispose();
  }
}

/** The turn `a` on its way (`k`, 0..1) to `b`: the short way round, a card looks the same from behind. */
const facing = (a: F, b: F, k: F): F => {
  const off = b.sub(a).div(Math.PI);
  return a.add(
    off
      .sub(floor(off.add(0.5)))
      .mul(Math.PI)
      .mul(k),
  ) as unknown as F;
};

/** One card: x -0.5..0.5, y 0..1, facing up (it is lit like the ground). */
function quad(): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  const set = (name: string, size: number, a: number[]) =>
    g.setAttribute(name, new BufferAttribute(new Float32Array(a), size));
  set('position', 3, [-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]);
  set('uv', 2, [0, 0, 1, 0, 0, 1, 1, 1]);
  set('normal', 3, [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  g.setIndex([0, 1, 2, 2, 1, 3]);
  g.instanceCount = 1;
  return g;
}

/** The recipe of the card material: where a listed card stands and what is on it. */
export function grassCards(node: NodeMaterial, d: CardData): void {
  card(node);
  const cells = uniformArray(
    KINDS.flatMap((k) =>
      [0, 1, 2, 3].map((i) => {
        const pool: readonly number[] =
          k === 'dry' ? CELLS.dryTufts : CELLS.tufts;
        return new Vector4(...cellRect(GRASS_SHEET[k], pool[i % pool.length]));
      }),
    ),
    'vec4',
  );
  const base = instanceIndex.mul(uint(3));
  const at = (i: number) => d.cards.element(base.add(uint(i))) as unknown as V4;
  const n = node as unknown as { positionNode: unknown; colorNode: unknown };
  n.positionNode = Fn(() => {
    const a = at(0).toVar();
    const b = at(1).toVar();
    const top = positionGeometry.y;
    const h = a.w;
    const ph = ws.time
      .mul(ws.wind.w)
      .add(dot(a.xz, vec2(0.071, 0.093)))
      .toVar();
    const sway = vec2(
      sin(ph).add(sin(ph.mul(2.7).add(1.3)).mul(0.35)),
      cos(ph.mul(0.83).add(0.4)).mul(0.6),
    )
      .mul(ws.wind.z.mul(0.1))
      .mul(sin(ws.time.mul(0.31)).mul(0.35).add(0.65))
      .mul(h.mul(h).mul(top).mul(top))
      .mul(step(at(2).w, 120));
    const x = positionGeometry.x;
    return vec3(
      a.x.add(b.x.mul(x)).add(sway.x),
      a.y.add(top.mul(h)),
      a.z.add(b.y.mul(x)).add(sway.y),
    );
  })();
  const pick = at(1).z;
  const rect = cells.element(int(pick.add(0.5))) as unknown as V4;
  const flipped = vec2(at(1).w.mul(uv().x.sub(0.5)).add(0.5), uv().y);
  const place = varying(
    mix(rect.xy, rect.zw, flipped),
    'vGrassUv',
  ) as unknown as V2;
  const kind = varying(
    floor(pick.add(0.5).div(4)),
    'vGrassKind',
  ) as unknown as F;
  const root = varying(
    at(2).xyz.mul(min(1, uv().y.div(0.6)).mul(0.3).add(0.7)),
    'vGrassRoot',
  ) as unknown as V3;
  const sheets = KINDS.map((k) => ({
    map: texture(plantSheet(GRASS_SHEET[k])),
    tint: new Color(...cardColor(GRASS_SHEET[k])),
  }));
  n.colorNode = Fn(() => {
    const dx = dFdx(place).toVar();
    const dy = dFdy(place).toVar();
    const t = vec4(0).toVar();
    const show = (i: number) => () => {
      const { map, tint } = sheets[i];
      const s = map.sample(place).grad(dx, dy) as unknown as V4;
      t.assign(vec4(s.xyz.mul(vec3(tint.r, tint.g, tint.b)), s.w));
    };
    If(kind.lessThan(0.5), show(0))
      .ElseIf(kind.lessThan(1.5), show(1))
      .Else(show(2));
    return vec4(t.xyz.mul(root), t.w);
  })();
}
