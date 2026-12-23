import {
  BufferAttribute,
  Color,
  DataTexture,
  DoubleSide,
  FloatType,
  Frustum,
  Group,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NearestFilter,
  RedFormat,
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
  cos,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  Fn,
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
  type GrassField,
  NEAR_TEXEL,
  NEAR_TILES,
  NEAR_WINDOW,
  TEXEL,
  TILE,
  TILES,
  WINDOW,
} from '../../world/gpu-grass-field';
import type { TerrainJobs } from '../../world/terrain-jobs';
import { CELLS, GRASS_SHEET, cardColor, cellRect, plantSheet } from '../grass';
import { card } from './props';
import { coordinatesOf, gpuMaterial } from './switch';
import { copyPart } from './transfer';
import { ws, type F, type V2, type V3, type V4 } from './world';

/**
 * The grass (WebGPU): the CPU says what grows where, the GPU does the rest. Round the camera lies a grid of cells per
 * distance ring, and everything about a cell's plant (place, turn, size, sheet) is a hash of its world cell, so nothing is
 * rebuilt while driving and nothing swims. Once a frame a compute pass walks the cells, reads the ground and the cover
 * (float textures of world/gpu-grass-field.ts, filled a tile at a time by the terrain worker), drops what the camera cannot
 * see and lists the cards left; one indirect draw shows the list, near cards first.
 */

interface Ring {
  /** Grid cell (m), shown from r0 to r1 from the camera (one ring grows in as the other sinks). */
  cell: number;
  r0: number;
  r1: number;
  planes: number;
  /** Card width and height, x the near ring's. */
  wide: number;
  tall: number;
}

const RINGS: Record<string, Ring[]> = {
  high: [
    { cell: 0.7, r0: 0, r1: 48, planes: 3, wide: 1, tall: 1 },
    { cell: 1.35, r0: 48, r1: 135, planes: 2, wide: 1.45, tall: 1.1 },
    { cell: 3, r0: 135, r1: 340, planes: 1, wide: 3, tall: 1.15 },
  ],
  medium: [
    { cell: 0.9, r0: 0, r1: 35, planes: 3, wide: 1.1, tall: 1 },
    { cell: 2, r0: 35, r1: 90, planes: 2, wide: 1.8, tall: 1.05 },
    { cell: 4, r0: 90, r1: 220, planes: 1, wide: 3.6, tall: 1.15 },
  ],
  low: [
    { cell: 1.1, r0: 0, r1: 30, planes: 2, wide: 1.2, tall: 1 },
    { cell: 2.6, r0: 30, r1: 80, planes: 1, wide: 2.2, tall: 1.05 },
  ],
};

const KINDS = ['dry', 'green', 'spring'] as const;
/** Tiles of one window out in the worker at once. */
const MAX_ASKED = 2;
/** The camera moved further than this between two updates (m): a jump. */
const JUMP = 40;
/** A near height texel that holds none. */
const NO_HEIGHT = -100000;
/** The largest share of a ring's cards one view shows (the widest lens sees a third of the circle). */
const SEEN = 0.55;
/** Added to a cell's number: hashes take whole numbers from 0. */
const ORIGIN = 1048576;

/** A toroidal window of tiles round the camera in a float texture, filled a tile at a time. */
class Layer {
  readonly texture: DataTexture;
  readonly data: Float32Array;
  private readonly tileTex: DataTexture;
  /** The world tile each window slot holds, and the one asked of the worker. */
  private readonly held = new Map<number, string>();
  readonly asked = new Map<number, string>();
  private readonly at = new Vector2();

  constructor(
    private readonly renderer: WebGLRenderer,
    readonly near: boolean,
    private readonly texel: number,
    private readonly tiles: number,
  ) {
    const channels = near ? 1 : 4;
    const make = (data: Float32Array, size: number) => {
      const t = new DataTexture(
        data,
        size,
        size,
        near ? RedFormat : RGBAFormat,
        FloatType,
      );
      t.minFilter = t.magFilter = NearestFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      return t;
    };
    const size = TILE * tiles;
    this.data = new Float32Array(TILE * TILE * channels);
    this.texture = make(new Float32Array(size * size * channels), size);
    this.tileTex = make(this.data, TILE);
  }

  /** `data` into window slot `slot`, now holding the world tile `key`. */
  put(slot: number, key: string): void {
    this.at.set(
      (slot % this.tiles) * TILE,
      Math.floor(slot / this.tiles) * TILE,
    );
    copyPart(this.renderer, this.tileTex, this.texture, null, this.at);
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
    this.data.fill(this.near ? NO_HEIGHT : 0);
    for (const { slot } of stale) {
      this.put(slot, '');
      this.held.delete(slot);
    }
  }

  dispose(): void {
    this.texture.dispose();
    this.tileTex.dispose();
  }
}

type U = Node<'uint'>;
type U2 = Node<'uvec2'>;

/** A hash of a cell and a number, 0..1. */
const rand = Fn(([p, s]: [U2, U]) => {
  const h = p.x
    .mul(uint(1597334677))
    .bitXor(p.y.mul(uint(3812015801)))
    .bitXor(s.mul(uint(2654435761)))
    .toVar();
  h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(2246822519)));
  h.assign(h.bitXor(h.shiftRight(uint(13))).mul(uint(3266489917)));
  h.assign(h.bitXor(h.shiftRight(uint(16))));
  return float(h.shiftRight(uint(8))).div(16777216);
}) as unknown as (p: U2, s: U) => F;

/** Value noise in -1..1, lattice 1. */
const noise = Fn(([p]: [V2]) => {
  const i = floor(p).toVar();
  const f = p.sub(i).toVar();
  f.assign(f.mul(f).mul(f.mul(-2).add(3)));
  const c = uvec2(ivec2(i).add(int(ORIGIN))).toVar() as unknown as U2;
  const at = (x: number, y: number) =>
    rand(c.add(uvec2(x, y)) as unknown as U2, uint(31));
  return mix(mix(at(0, 0), at(1, 0), f.x), mix(at(0, 1), at(1, 1), f.x), f.y)
    .mul(2)
    .sub(1);
}) as unknown as (p: V2) => F;

export interface GrassQuality {
  name: string;
  grassNear: number;
  detailDensity: number;
  antialias: boolean;
}
export interface GrassTints {
  dry: number[];
  green: number[];
  size: { dry: number; green: number };
  spring: boolean;
}

/** What the material needs of the list (`grassCards` builds it into the card material). */
interface CardData {
  cards: { element(i: unknown): unknown };
}

export class GpuGrass {
  readonly group = new Group();
  /** The near heights first: what the car is on. */
  private readonly layers: [Layer, Layer];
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

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly field: GrassField,
    quality: GrassQuality,
    tints: GrassTints,
    /** The terrain worker; tiles are filled on this thread until it is ready, at load, and if it fails. */
    private readonly jobs?: TerrainJobs,
  ) {
    this.group.name = 'gpu grass';
    const near = new Layer(renderer, true, NEAR_TEXEL, NEAR_TILES);
    const far = new Layer(renderer, false, TEXEL, TILES);
    this.layers = [near, far];
    const rings = RINGS[quality.name] ?? RINGS.high;
    const sides = rings.map((r) => Math.ceil((2 * r.r1 * 1.1) / r.cell) + 2);
    const room = rings.reduce(
      (n, r, i) => n + Math.ceil(sides[i] ** 2 * r.planes * SEEN),
      0,
    );
    this.stats.room = room;

    const geometry = (this.geometry = quad());
    const args = new IndirectStorageBufferAttribute(
      new Uint32Array([geometry.index!.count, 0, 0, 0, 0]),
      5,
    );
    geometry.setIndirect(args);
    const list = new StorageBufferAttribute(new Float32Array(room * 12), 4);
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
    const reach = rings[rings.length - 1].r1;
    rings.forEach((ring, i) =>
      this.passes.push(
        this.walk(ring, sides[i], i === 0, {
          ground: ground as never,
          heights: heights as never,
          reach,
          room,
          quality,
          tints,
          add: () => atomicAdd(first, uint(1)) as unknown as U,
          put: (k, a, b, c) => {
            const at = k.mul(uint(3)).toVar();
            out.element(at).assign(a);
            out.element(at.add(uint(1))).assign(b);
            out.element(at.add(uint(2))).assign(c);
          },
        }),
      ),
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
    m.defines = { RALLY_FOLIAGE: 0.25, RALLY_GROUND: 1 };
    m.name = 'gpu grass';
    gpuMaterial(m, 'gpu grass', {
      cards: storage(list, 'vec4').toReadOnly(),
    } satisfies CardData);
    const mesh = new Mesh(geometry, m);
    mesh.name = 'gpu grass';
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** The pass over one ring's cells: its cards in view onto the list. */
  private walk(
    ring: Ring,
    side: number,
    innermost: boolean,
    d: {
      ground: V4 & { load(at: unknown): V4 };
      heights: V4 & { load(at: unknown): V4 };
      reach: number;
      room: number;
      quality: GrassQuality;
      tints: GrassTints;
      add(): U;
      put(k: U, a: V4, b: V4, c: V4): void;
    },
  ): ComputeNode {
    const { cell: size, r0, r1, planes } = ring;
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
    const green = d.tints.spring ? 2 : 1;
    const { quality, tints } = d;
    return Fn(() => {
      const n = int(instanceIndex);
      const cell = ivec2(floor(this.eye.xz.div(size)))
        .sub(int(side >> 1))
        .add(ivec2(n.mod(int(side)), n.div(int(side))))
        .toVar();
      const id = uvec2(cell.add(int(ORIGIN))).toVar() as unknown as U2;
      const r = (s: number) => rand(id, uint(s));
      const p = vec2(cell)
        .add(vec2(r(1), r(2)))
        .mul(size)
        .toVar();
      const rel = p.sub(this.eye.xz).toVar();
      const away = length(rel).toVar();
      // Each plant has its own distance to change rings at, and grows or sinks over the last few metres.
      const own = away
        .add(
          r(3)
            .sub(0.5)
            .mul(0.16 * Math.max(r0, 20)),
        )
        .toVar();
      If(own.greaterThanEqual(r0).and(own.lessThan(r1)), () => {
        const g = four(p as unknown as V2, TEXEL);
        const [a, b, c, e] = g.at.map((t) => d.ground.load(wrap(t, WINDOW)));
        const s = mix(mix(a, b, g.f.x), mix(c, e, g.f.x), g.f.y).toVar();
        const boost = float(1).add(
          float(quality.grassNear - 1).mul(
            float(1).sub(smoothstep(17, 23, s.w)),
          ),
        );
        const grows = r(4).lessThan(
          s.y.mul(boost).mul(quality.detailDensity * size * size),
        );
        If(s.w.greaterThan(0.6).and(grows), () => {
          // Near the camera the height of the 1 m window (the 2 m texels miss banks and ditch lips).
          if (innermost || r0 < 60)
            If(away.lessThan(60), () => {
              const h = four(p as unknown as V2, NEAR_TEXEL);
              const [h1, h2, h3, h4] = h.at.map((t) =>
                d.heights.load(wrap(t, NEAR_WINDOW)).x.toVar(),
              );
              // (a blanked tile holds no heights: the 2 m ones then)
              If(
                min(min(h1, h2), min(h3, h4)).greaterThan(NO_HEIGHT / 2),
                () => {
                  s.x.assign(
                    mix(mix(h1, h2, h.f.x), mix(h3, h4, h.f.x), h.f.y),
                  );
                },
              );
            });
          const straw = r(5).mul(s.y).lessThan(s.z).toVar();
          // Meadow patches (world/meadow-patches.ts): yellower dry drifts, deeper green lush ones.
          const patch = noise(p.div(26) as unknown as V2)
            .mul(0.85)
            .add(
              noise(p.div(9).add(vec2(41.3, -17.9)) as unknown as V2).mul(0.45),
            )
            .toVar();
          const tone = vec3(1)
            .add(vec3(0.32, 0.1, -0.32).mul(smoothstep(0.08, 0.5, patch)))
            .add(vec3(-0.24, -0.07, -0.3).mul(smoothstep(-0.08, -0.5, patch)))
            .mul(
              noise(p.div(14) as unknown as V2)
                .mul(0.12)
                .add(1),
            )
            .toVar();
          const shade = r(12).mul(0.32).add(0.84).toVar();
          const tuft = r(7).mul(0.66).add(0.67).toVar();
          const grown = (innermost ? float(1) : smoothstep(r0, r0 * 1.06, own))
            .mul(
              float(1).sub(
                r1 === d.reach
                  ? smoothstep(d.reach - 40, d.reach, away)
                  : smoothstep(r1 * 0.94, r1, own),
              ),
            )
            .toVar();
          // The verge's knee-high seeding straw stands by the road.
          const tall = s.w
            .lessThan(3.5)
            .and(r(13).lessThan(0.4))
            .select(float(1.5), float(1))
            .mul(tuft)
            .mul(ring.tall)
            .mul(grown)
            .toVar();
          for (let k = 0; k < planes; k++) {
            // In a lush spot the last card of a straw tuft is a low green one.
            const under =
              planes > 1 && k === planes - 1
                ? straw
                    .and(
                      r(11).greaterThan(
                        smoothstep(-0.45, 0.45, patch).mul(0.5).add(0.45),
                      ),
                    )
                    .toVar()
                : null;
            const dry = (under ? straw.and(under.not()) : straw).toVar();
            const scale = dry.select(
              float(tints.size.dry),
              float(tints.size.green),
            );
            // Straw stands taller than the fresh tufts.
            const h = dry.select(float(0.64), float(0.49)).mul(tall).mul(scale);
            const high = (under ? h.mul(under.select(0.55, 1)) : h).toVar();
            const wide = tuft
              .mul(scale)
              .mul(0.9 * ring.wide)
              .toVar();
            const middle = vec3(p.x, s.x.add(high.mul(0.5)), p.y).toVar();
            const round = max(wide, high).mul(0.6).add(0.25).toVar();
            const inside = float(1e9).toVar();
            for (let j = 0; j < 6; j++) {
              const q = this.planesU.element(int(j)) as unknown as V4;
              inside.assign(min(inside, dot(q.xyz, middle).add(q.w)));
            }
            If(
              inside.greaterThan(round.negate()).and(high.greaterThan(0.02)),
              () => {
                const at = d.add().toVar();
                If(at.lessThan(uint(d.room)), () => {
                  // One card only: it faces the camera (a little off, so the rows do not comb).
                  const turn = (
                    planes === 1
                      ? atan(rel.x, rel.y.negate()).add(r(8).sub(0.5).mul(0.9))
                      : r(8)
                          .mul(Math.PI)
                          .add((k * Math.PI) / planes)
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
                    .mul(
                      dry.select(
                        vec3(...(tints.dry as [number, number, number])),
                        vec3(...(tints.green as [number, number, number])),
                      ),
                    );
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
      const steps = layer.near
        ? this.field.nearTile(tx, tz, layer.data)
        : this.field.tile(tx, tz, layer.data);
      return { layer, slot, key, steps };
    }
    return undefined;
  }

  /** Ask the worker for the nearest missing tiles, a few at a time (the terrain's own jobs queue behind them). */
  private ask(x: number, z: number): void {
    for (const layer of this.layers) {
      if (layer.asked.size >= MAX_ASKED) continue;
      for (const { tx, tz, slot, key } of layer.missing(x, z)) {
        const sent = this.jobs!.grass(tx, tz, layer.near, (r) => {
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
    this.material.dispose();
    this.geometry.dispose();
    for (const l of this.layers) l.dispose();
    for (const p of this.passes) p.dispose();
  }
}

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
