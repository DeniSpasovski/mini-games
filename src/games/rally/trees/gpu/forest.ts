import {
  BufferAttribute,
  BufferGeometry,
  Euler,
  Group,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  type Material,
  Mesh,
  type PerspectiveCamera,
  Quaternion,
  Vector3,
  type WebGLRenderer,
} from 'three';
import {
  IndirectStorageBufferAttribute,
  StorageBufferAttribute,
  type ComputeNode,
  type WebGPURenderer,
} from 'three/webgpu';
import { storage, uniform } from 'three/tsl';
import { SHADOW_ONLY_LAYER } from '../../engine/layers';
import type { RoadQuery } from '../../world/road';
import type { ScatterInstance } from '../../world/scatter';
import type { World } from '../../world/world';
import {
  impostorQuad,
  spriteKeep,
  type ShadowLight,
  type TreePart,
  type TreeRendererOptions,
  type Trees,
} from '../draw';
import type { LeafStyle } from '../leaftex';
import type { LoadedVariant, TreeLibrary } from '../load';
import { barkKind, treeUniforms } from '../materials';
import {
  FOREST_REACH,
  lodOf,
  NEAR_SPRITES,
  ROAD_REACH,
  ROADSIDE_EDGE,
} from '../species';
import { emptyFrameStats, type TreeFrameStats } from '../stats';
import { cullPasses, CullView, type N } from './cull';
import {
  FAR,
  HIDDEN,
  LOD0,
  LOD1,
  MAIN_PARTS,
  MAX_TREES,
  MID,
  NEAR,
  ROADSIDE,
  RULE_ROWS,
  SHADOW_CROWN,
  SHADOW_PARTS,
  SHADOW_WOOD,
  SHAPE_ROWS,
  SHARED_PARTS,
  TREE_ROWS,
} from './layout';
import {
  crownShadowNode,
  impostorNode,
  leafDepthNode,
  leafNode,
  listed,
  woodNode,
} from './materials';

export interface ForestBuffers {
  /** Places for trees. */
  room: number;
  /** Draw slots (`args` records): the variants' main parts, the shared impostors, the variants' shadow parts. */
  slots: number;
  sharedSlot: number;
  shadowSlot: number;
  /** Nothing is drawn further than this (m). */
  maxDistance: N;
  trees: N;
  shapes: N;
  rules: N;
  draws: N;
  state: N;
  visible: N;
  args: N;
  /** The same buffers as a vertex shader may see them (read only). */
  treesIn: N;
  stateIn: N;
  visibleIn: N;
}

/** Places a chunk's trees are put in at a time. */
const PAGE = 64;
/** Places at first; more are made when a denser wood needs them. */
const ROOM = 96 * 1024;
/** Chunks this far past the last trees keep their places (m), so a turn at the edge does not write them twice. */
const KEEP = 60;
/** Shadow maps at once: the sun's, and a pair of lamps'. */
const SHADOWS = 3;
/** Camera jump (m) that counts as a cut: every tree takes its level at once. */
const CUT_DISTANCE = 50;
/** ms between two reads of the draw counts (only while something shows them). */
const READ_EVERY = 400;

/** The shader's sprite fade window (trees/materials.ts `treeSpriteScale`), as trees/draw.ts KEEP_WINDOW. */
const KEEP_WINDOW = 0.08;

interface Range {
  first: number;
  count: number;
}

/** Many variants' geometries as one: interleaved (WebGPU allows 8 vertex buffers, a sprite has 9 attributes). */
class Merged {
  readonly geometry = new BufferGeometry();
  readonly ranges: Range[] = [];
  readonly bytes: number;

  constructor(sources: BufferGeometry[], names: string[]) {
    const sizes = names.map((n) => sources[0].getAttribute(n).itemSize);
    const stride = sizes.reduce((a, b) => a + b, 0);
    const vertices = sources.reduce(
      (n, g) => n + g.getAttribute('position').count,
      0,
    );
    const indices = sources.reduce((n, g) => n + g.index!.count, 0);
    const data = new Float32Array(vertices * stride);
    const index = new Uint32Array(indices);
    let v = 0;
    let i = 0;
    for (const g of sources) {
      const n = g.getAttribute('position').count;
      let at = 0;
      names.forEach((name, k) => {
        const src = g.getAttribute(name).array;
        const size = sizes[k];
        for (let q = 0; q < n; q++)
          for (let c = 0; c < size; c++)
            data[(v + q) * stride + at + c] = src[q * size + c];
        at += size;
      });
      const idx = g.index!.array;
      for (let q = 0; q < idx.length; q++) index[i + q] = idx[q] + v;
      this.ranges.push({ first: i, count: idx.length });
      v += n;
      i += idx.length;
    }
    const buffer = new InterleavedBuffer(data, stride);
    let at = 0;
    names.forEach((name, k) => {
      this.geometry.setAttribute(
        name,
        new InterleavedBufferAttribute(buffer, sizes[k], at),
      );
      at += sizes[k];
    });
    this.geometry.setIndex(new BufferAttribute(index, 1));
    this.bytes = data.byteLength + index.byteLength;
  }

  /** The same buffers with their own draws (`indirect` belongs to a geometry). */
  draws(args: IndirectStorageBufferAttribute, slots: number[]): BufferGeometry {
    const g = new BufferGeometry();
    for (const [n, a] of Object.entries(this.geometry.attributes))
      g.setAttribute(n, a);
    g.setIndex(this.geometry.index);
    g.setIndirect(
      args,
      slots.map((s) => s * 20),
    );
    return g;
  }
}

const WOOD = ['position', 'normal', 'uv', 'color', 'treeWind'];
const LEAF = [...WOOD, 'treeSprite', 'treeRank'];
const CROWN = ['position', 'treeWind'];
/** The near sprites' depth goes in after the backdrop and before everything else (trees/draw.ts). */
const PREPASS_ORDER = -0.25;

/** Index count of the first `share` of a crown's sprites (rank order). */
const prefix = (ends: Uint32Array, count: number, share: number): number => {
  const n = Math.min(
    count,
    Math.max(1, Math.ceil(share * (1 + KEEP_WINDOW) * count)),
  );
  return count ? ends[n - 1] : 0;
};

function grouped(
  list: LoadedVariant[],
  key: (v: LoadedVariant) => string,
): Map<string, LoadedVariant[]> {
  const out = new Map<string, LoadedVariant[]>();
  for (const v of list) {
    const k = key(v);
    const l = out.get(k);
    if (l) l.push(v);
    else out.set(k, [v]);
  }
  return out;
}

/** What a variant is, for good (layout.ts `shapes`). */
export function shapeRows(library: TreeLibrary): StorageBufferAttribute {
  const { bounds, heights } = library.impostors!;
  const rows = new Float32Array(heights.length * SHAPE_ROWS * 4);
  for (const v of library.all()) {
    const s = v.info.sphere;
    const c = v.info.shadeCrown;
    rows.set(
      [
        ...[s.cy, s.r, c.r[1], heights[v.slot]],
        ...[c.c[0], c.c[1], c.c[2], c.r[0]],
        ...bounds[v.slot],
      ],
      v.slot * SHAPE_ROWS * 4,
    );
  }
  return new StorageBufferAttribute(rows, 4);
}

/** Trees of a scatter chunk in the buffers. */
interface Block {
  x0: number;
  z0: number;
  pages: number[];
  /** Trees by variant slot, as pairs. */
  counts: [slot: number, n: number][];
}

const _q = new Quaternion();
const _e = new Euler();
const _rq = {} as RoadQuery;
/** Distance on the ground from `p` to a chunk's square. */
const away = (x0: number, z0: number, size: number, p: Vector3): number =>
  Math.hypot(
    Math.max(x0 - p.x, 0, p.x - x0 - size),
    Math.max(z0 - p.z, 0, p.z - z0 - size),
  );

/**
 * The trees drawn by WebGPU, in place of `TreeRenderer` (trees/draw.ts; the look and its rules are the same). The trees of
 * the scatter chunks round the camera lie in GPU buffers, written once as their chunk streams in. Before a frame is drawn
 * a compute pass (cull.ts) picks each tree's level and lists the visible ones, and one mesh per material draws its list
 * (indirect draws, one per variant and part): no per-tree work on the CPU, whatever the forest.
 */
export class GpuTrees implements Trees {
  readonly group = new Group();
  readonly timer = null;
  readonly occlusion = false;
  readonly horizon = null;
  readonly prepassOn = true;
  readonly prepassMisses = NaN;
  readonly prepassCovered = 0;
  readonly flickering = 0;
  measure = false;
  commits = 0;
  lastJob = { cells: 0, occluded: 0 };
  stats: TreeFrameStats = emptyFrameStats();
  current: TreeFrameStats = emptyFrameStats();

  private readonly variants: LoadedVariant[] = [];
  private readonly renderer: WebGPURenderer;
  private b!: ForestBuffers;
  private passes!: { reset: ComputeNode; step: ComputeNode };
  private readonly dt = uniform(0);
  private readonly cut = uniform(1);
  private readonly maxDistance = uniform(0);
  private readonly main = new CullView();
  private readonly shadows = Array.from(
    { length: SHADOWS },
    () => new CullView(),
  );

  private trees!: StorageBufferAttribute;
  private rules!: StorageBufferAttribute;
  private draws!: StorageBufferAttribute;
  private args!: IndirectStorageBufferAttribute;
  /** Index range of each draw slot, and the part it belongs to. */
  private readonly ranges = new Map<
    number,
    { first: number; count: number; part: TreePart; far?: LoadedVariant }
  >();
  private readonly hiddenParts = new Set<TreePart>();

  private readonly blocks = new Map<string, Block>();
  private free: number[] = [];
  /** Pages given up since the last pass: it empties them, then they are free. */
  private emptied: number[] = [];
  private readonly perVariant: Uint32Array;
  /** Lists or thresholds to write before the next pass. */
  private stale = true;

  private job: Generator<void, void> | null = null;
  private readonly focus = new Vector3(Infinity, 0, 0);
  private readonly steady = new Vector3();
  private last = -1;
  private jumped = true;
  private asked = -Infinity;
  private readAt = 0;
  private reading = false;

  constructor(
    private readonly world: World,
    private readonly library: TreeLibrary,
    private readonly opts: TreeRendererOptions,
    renderer: WebGLRenderer,
  ) {
    this.renderer = renderer as unknown as WebGPURenderer;
    this.group.name = 'trees';
    for (const v of library.all()) this.variants[v.slot] = v;
    this.perVariant = new Uint32Array(this.variants.length);
    treeUniforms.tlShadowD.value = opts.shadowDistance;
    treeUniforms.tlForest.value = opts.forestDistance ?? 0;
    this.maxDistance.value = opts.maxDistance;
    this.build(ROOM);
  }

  /** The buffers for `room` trees, the passes over them and the meshes that draw them. */
  private build(room: number): void {
    if (room >= MAX_TREES) throw new Error('trees: too many for the GPU lists');
    const V = this.variants.length;
    const sharedSlot = V * MAIN_PARTS;
    const shadowSlot = sharedSlot + SHARED_PARTS;
    const slots = shadowSlot + V * SHADOW_PARTS;
    const make = (n: number, size: number) =>
      new StorageBufferAttribute(new Float32Array(Math.max(1, n) * size), size);
    const trees = make(room * TREE_ROWS, 4);
    const had = this.trees as StorageBufferAttribute | undefined;
    if (had) (trees.array as Float32Array).set(had.array as Float32Array);
    this.trees = trees;
    this.rules ??= make(V * RULE_ROWS, 4);
    this.draws ??= new StorageBufferAttribute(new Uint32Array(slots * 4), 4);
    this.args ??= new IndirectStorageBufferAttribute(
      new Uint32Array(slots * 5),
      5,
    );
    const pages = room / PAGE;
    for (let p = pages - 1; p >= (had ? had.count / TREE_ROWS / PAGE : 0); p--)
      this.free.push(p);
    const state = make(room, 4);
    const visible = new StorageBufferAttribute(
      new Uint32Array(room * (MAIN_PARTS + SHARED_PARTS + SHADOW_PARTS)),
      1,
    );
    this.b = {
      room,
      slots,
      sharedSlot,
      shadowSlot,
      maxDistance: this.maxDistance,
      trees: storage(trees, 'vec4').toReadOnly(),
      shapes: storage(shapeRows(this.library), 'vec4').toReadOnly(),
      rules: storage(this.rules, 'vec4').toReadOnly(),
      draws: storage(this.draws, 'uvec4').toReadOnly(),
      state: storage(state, 'vec4'),
      visible: storage(visible, 'uint'),
      args: storage(this.args, 'uint').toAtomic(),
      treesIn: storage(trees, 'vec4').toReadOnly(),
      stateIn: storage(state, 'vec4').toReadOnly(),
      visibleIn: storage(visible, 'uint').toReadOnly(),
    };
    this.passes = cullPasses(this.b, this.dt, this.main, this.shadows, {
      cut: this.cut,
    });
    this.meshes();
    this.stale = true;
  }

  /** One mesh per material. */
  private meshes(): void {
    const { b, args, variants } = this;
    const source = listed(b);
    const add = (
      name: string,
      geometry: BufferGeometry,
      material: Material,
      o: { shadow?: boolean; order?: number; receive?: boolean } = {},
    ): void => {
      const mesh = new Mesh(geometry, material);
      mesh.name = `trees ${name}`;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = !!o.shadow;
      mesh.receiveShadow = o.receive ?? !o.shadow;
      if (o.shadow) mesh.layers.set(SHADOW_ONLY_LAYER);
      if (o.order) mesh.renderOrder = o.order;
      this.group.add(mesh);
    };
    const slot = (
      at: number,
      r: Range,
      part: TreePart,
      far?: LoadedVariant,
    ): number => {
      this.ranges.set(at, { ...r, part, far });
      return at;
    };
    const mainSlot = (v: LoadedVariant, part: number) =>
      v.slot * MAIN_PARTS + part;
    const castSlot = (v: LoadedVariant, part: number) =>
      b.shadowSlot + v.slot * SHADOW_PARTS + part;

    for (const list of grouped(variants, (v) => barkKind(v.def)).values()) {
      const m = new Merged(
        list.flatMap((v) => [v.levels[0], v.levels[1]]),
        WOOD,
      );
      const main = list.flatMap((v, i) => [
        slot(mainSlot(v, LOD0), m.ranges[i * 2], 'lod0'),
        slot(mainSlot(v, LOD1), m.ranges[i * 2 + 1], 'lod1'),
      ]);
      const cast = list.map((v, i) =>
        slot(castSlot(v, SHADOW_WOOD), m.ranges[i * 2 + 1], 'lod1'),
      );
      const kind = barkKind(list[0].def);
      const mat = woodNode(source, kind);
      add(`bark ${kind}`, m.draws(args, main), mat);
      add(`bark ${kind} shadow`, m.draws(args, cast), mat, { shadow: true });
    }

    const leafy = variants.filter((v) => v.spriteCount > 0);
    const midShare = Math.max(
      spriteKeep(Infinity, FOREST_REACH.near, 1, 0.5),
      spriteKeep(Infinity, ROAD_REACH.near, 1, 0.5, ROAD_REACH),
    );
    for (const [style, list] of grouped(leafy, (v) => v.def.foliage.leaf)) {
      const outlines = new Merged(
        list.map((v) => v.sprites),
        LEAF,
      );
      const quads = new Merged(
        list.map((v) => v.quads),
        LEAF,
      );
      const near = list.map((v, i) => {
        const count = prefix(v.spriteEnds, v.spriteCount, NEAR_SPRITES);
        return slot(
          mainSlot(v, NEAR),
          { first: outlines.ranges[i].first, count },
          'near',
        );
      });
      const far = list.flatMap((v, i) => {
        const { first } = quads.ranges[i];
        const count = prefix(v.quadEnds, v.spriteCount, midShare);
        return [
          slot(mainSlot(v, MID), { first, count }, 'far'),
          // (as many as the far share asks for: `write`)
          slot(mainSlot(v, FAR), { first, count: 0 }, 'far', v),
        ];
      });
      const leaf = style as LeafStyle;
      const nearDraws = outlines.draws(args, near);
      add(`leaves ${style} depth`, nearDraws, leafDepthNode(source, leaf), {
        order: PREPASS_ORDER,
        receive: false,
      });
      add(`leaves ${style} near`, nearDraws, leafNode(source, leaf, true));
      add(
        `leaves ${style} far`,
        quads.draws(args, far),
        leafNode(source, leaf, false),
      );
    }

    const crowned = leafy.filter((v) => v.proxy);
    if (crowned.length) {
      const m = new Merged(
        crowned.map((v) => v.proxy!),
        CROWN,
      );
      const slotsOf = crowned.map((v, i) =>
        slot(castSlot(v, SHADOW_CROWN), m.ranges[i], 'proxy'),
      );
      add('crown shadows', m.draws(args, slotsOf), crownShadowNode(source), {
        shadow: true,
      });
    }

    const quad = impostorQuad();
    const parts = ['impostors', 'farImpostors'] as const;
    if (this.library.impostors)
      parts.forEach((part, p) => {
        const g = new BufferGeometry();
        for (const [n, a] of Object.entries(quad.attributes))
          g.setAttribute(n, a);
        g.setIndex(quad.index);
        g.setIndirect(
          args,
          slot(b.sharedSlot + p, { first: 0, count: 6 }, part) * 20,
        );
        add(
          p ? 'impostors far' : 'impostors',
          g,
          impostorNode(source, this.library.impostors!.atlas, p === 1),
          { receive: false },
        );
      });
  }

  /** The thresholds, and where each list starts for the trees there are. */
  private write(): void {
    this.stale = false;
    const { b, perVariant } = this;
    const rules = this.rules.array as Float32Array;
    const draws = this.draws.array as Uint32Array;
    const start = new Uint32Array(b.slots);
    let at = 0;
    this.variants.forEach((v, i) => {
      const l = lodOf(v.def);
      const k = 1 / this.opts.lodScale;
      const n = perVariant[i];
      const main = at;
      for (let p = 0; p < MAIN_PARTS; p++, at += n)
        start[i * MAIN_PARTS + p] = at;
      const cast = at;
      for (let p = 0; p < SHADOW_PARTS; p++, at += n)
        start[b.shadowSlot + i * SHADOW_PARTS + p] = at;
      const impostor = Math.min(
        l.thresholds[1],
        this.opts.impostorAt ?? l.thresholds[2],
      );
      rules.set(
        [
          ...[l.thresholds[1] * k, impostor * k],
          ...[l.thresholds[0] * k, l.hysteresis],
          ...[l.fadeTime, main, n, cast],
        ],
        i * RULE_ROWS * 4,
      );
    });
    const all = perVariant.reduce((a, n) => a + n, 0);
    for (let p = 0; p < SHARED_PARTS; p++, at += all)
      start[b.sharedSlot + p] = at;
    for (const [s, r] of this.ranges) {
      const { far } = r;
      const count = far
        ? prefix(far.quadEnds, far.spriteCount, treeUniforms.tlFar.value.x)
        : r.count;
      draws.set(
        [this.hiddenParts.has(r.part) ? 0 : count, r.first, start[s], 0],
        s * 4,
      );
    }
    this.rules.needsUpdate = this.draws.needsUpdate = true;
  }

  // --- streaming -------------------------------------------------------------------------------------------------

  /** The first row along the road, and trees nobody sees but through others (trees/draw.ts `reachOf`, `hidden`). */
  private flags(inst: ScatterInstance): number {
    const q = this.world.road.query(inst.x, inst.z, _rq);
    const row = q.found && q.distance - q.halfWidth <= ROADSIDE_EDGE;
    const d = this.opts.fakeFrom;
    let hidden = false;
    if (d !== undefined) {
      const { scatter } = this.world;
      const past = q.found && q.distance > d;
      hidden = scatter.marksDeep
        ? !!inst.deep ||
          past ||
          (!q.found && scatter.farRoadDist(inst.x, inst.z) > d)
        : !q.found || past;
    }
    return (row ? ROADSIDE : 0) | (hidden ? HIDDEN : 0);
  }

  /** Puts a chunk's trees into free pages. */
  private put(
    key: string,
    x0: number,
    z0: number,
    list: ScatterInstance[],
  ): void {
    const block: Block = { x0, z0, pages: [], counts: [] };
    this.blocks.set(key, block);
    const counts = new Map<number, number>();
    let data = this.trees.array as Float32Array;
    let at = 0;
    let left = 0;
    for (const inst of list) {
      const { tree } = inst;
      const lv = tree && this.library.variant(tree.species, inst.variant);
      if (!tree || !lv) continue;
      if (!left) {
        if (!this.free.length) {
          this.grow();
          data = this.trees.array as Float32Array;
        }
        const page = this.free.pop()!;
        block.pages.push(page);
        at = page * PAGE * TREE_ROWS * 4;
        left = PAGE;
        this.trees.addUpdateRange(at, PAGE * TREE_ROWS * 4);
        data.fill(0, at, at + PAGE * TREE_ROWS * 4);
      }
      _q.setFromEuler(_e.set(inst.tiltX, inst.rotY, inst.tiltZ, 'YXZ'));
      // (sunk by the trunk's radius: no surface shared with the ground, trees/Drawing.md#depth)
      data[at] = inst.x;
      data[at + 1] = inst.y - lv.def.baseRadius * inst.scale;
      data[at + 2] = inst.z;
      data[at + 3] = inst.scale;
      _q.toArray(data, at + 4);
      data[at + 8] = tree.hue * (lv.def.foliage.hueSpread ?? 1);
      data[at + 9] = tree.value;
      data[at + 10] = tree.phase;
      data[at + 11] = lv.slot * 4 + this.flags(inst);
      at += TREE_ROWS * 4;
      left--;
      counts.set(lv.slot, (counts.get(lv.slot) ?? 0) + 1);
    }
    block.counts = [...counts];
    for (const [v, n] of block.counts) this.perVariant[v] += n;
    if (!block.pages.length) return;
    this.trees.needsUpdate = true;
    this.stale = true;
  }

  private take(key: string, block: Block): void {
    this.blocks.delete(key);
    for (const [v, n] of block.counts) this.perVariant[v] -= n;
    const data = this.trees.array as Float32Array;
    for (const page of block.pages) {
      const at = page * PAGE * TREE_ROWS * 4;
      data.fill(0, at, at + PAGE * TREE_ROWS * 4);
      this.trees.addUpdateRange(at, PAGE * TREE_ROWS * 4);
      this.emptied.push(page);
    }
    if (!block.pages.length) return;
    this.trees.needsUpdate = true;
    this.stale = true;
  }

  /** Half as much room again: new buffers and meshes (the shaders are the same ones). */
  private grow(): void {
    this.clear();
    const room = Math.ceil((this.b.room * 1.5) / PAGE) * PAGE;
    console.info(`trees: room for ${room}`);
    this.build(room);
    this.jumped = true;
  }

  private clear(): void {
    for (const m of [...this.group.children] as Mesh[]) {
      if (!m.name.startsWith('trees ')) continue;
      this.group.remove(m);
      m.geometry.dispose();
      (m.material as Material).dispose();
    }
    this.ranges.clear();
    this.passes.reset.dispose();
    this.passes.step.dispose();
  }

  /** Brings the chunks round `focus` in, nearest first, and lets the ones left behind go. */
  private *stream(focus: Vector3): Generator<void, void> {
    const { scatter, map } = this.world;
    const cs = scatter.chunkSize;
    const maxD = this.opts.maxDistance;
    const farD = Math.min(maxD, this.opts.forestDistance ?? Infinity) + cs / 4;
    for (const [key, block] of this.blocks)
      if (away(block.x0, block.z0, cs, focus) > farD + KEEP)
        this.take(key, block);
    const { minX, maxX, minZ, maxZ } = map.bounds;
    const x0 = Math.floor(Math.max(minX - 300, focus.x - maxD) / cs);
    const x1 = Math.floor(Math.min(maxX + 300, focus.x + maxD) / cs);
    const z0 = Math.floor(Math.max(minZ - 300, focus.z - maxD) / cs);
    const z1 = Math.floor(Math.min(maxZ + 300, focus.z + maxD) / cs);
    const todo: { cx: number; cz: number; d: number }[] = [];
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        const d = away(cx * cs, cz * cs, cs, focus);
        if (d > maxD || (d <= farD && this.blocks.has(`${cx},${cz}`))) continue;
        if (d > farD && scatter.cachedChunk(cx, cz)) continue;
        todo.push({ cx, cz, d });
      }
    this.lastJob = { cells: todo.length, occluded: 0 };
    todo.sort((a, b) => a.d - b.d);
    for (const { cx, cz, d } of todo) {
      // (generated out to maxD, past the last trees: the canopy map paints the far forest from the chunks)
      const chunk = scatter.chunk(cx, cz);
      if (d <= farD) this.put(`${cx},${cz}`, cx * cs, cz * cs, chunk.instances);
      yield;
    }
    this.commits++;
  }

  // --- the frame ------------------------------------------------------------------------------------------------

  update(camera: PerspectiveCamera, steady: Vector3 = camera.position): void {
    this.stats = { ...this.current, jobMs: 0, selectMs: 0 };
    this.current.jobMs = 0;
    this.steady.copy(steady);
    const moved = this.focus.distanceTo(steady);
    if (moved > CUT_DISTANCE) {
      this.jumped = true;
      this.job = null;
    }
    if (!this.job && moved >= (this.opts.rebuildDistance ?? 5)) {
      this.focus.copy(steady);
      this.job = this.stream(this.focus.clone());
    }
    if (!this.job) return;
    const t0 = performance.now();
    const budget = this.opts.budgetMs ?? 1.5;
    do {
      if (this.job.next().done) this.job = null;
    } while (this.job && performance.now() - t0 < budget);
    this.current.jobMs = performance.now() - t0;
  }

  updateNow(
    camera: PerspectiveCamera,
    steady: Vector3 = camera.position,
  ): void {
    this.steady.copy(steady);
    this.focus.copy(steady);
    for (const _ of this.stream(this.focus)) void _;
    this.job = null;
    this.jumped = true;
  }

  /** Picks what `camera` and the `lights`' shadow maps see: right before the frame is drawn. */
  place(camera: PerspectiveCamera, lights: ShadowLight[] = []): void {
    const t0 = performance.now();
    const now = t0 / 1000;
    this.dt.value = this.last < 0 ? 0 : Math.min(0.1, now - this.last);
    this.last = now;
    this.cut.value = this.jumped ? 1 : 0;
    this.jumped = false;
    camera.updateWorldMatrix(true, false);
    treeUniforms.tlCam.value.copy(this.steady);
    treeUniforms.tlPx.value = camera.projectionMatrix.elements[5] / 2;
    this.main.set(camera);
    this.shadows.forEach((view, i) => {
      const light = lights[i];
      if (!light?.castShadow || !light.visible) return view.none();
      light.updateWorldMatrix(true, false);
      light.target.updateWorldMatrix(true, false);
      const cam = light.shadow.camera;
      if (cam.coordinateSystem !== this.renderer.coordinateSystem) {
        cam.coordinateSystem = this.renderer.coordinateSystem;
        cam.updateProjectionMatrix();
      }
      light.shadow.updateMatrices(light as never);
      view.set(cam, false);
    });
    if (this.stale) this.write();
    const { reset, step } = this.passes;
    void this.renderer.compute([reset, step]);
    // (the pass has seen them empty: their next trees start afresh)
    this.free.push(...this.emptied.splice(0));
    this.current.selectMs = performance.now() - t0;
    if (t0 - this.asked < 1000 && t0 - this.readAt > READ_EVERY) this.read();
  }

  /** Trees in the last read of the draw counts, which the asking keeps going (tools, the perf panel). */
  get drawn(): number {
    this.asked = performance.now();
    const [a, b, c] = this.current.levels;
    return a + b + c;
  }

  private read(): void {
    if (this.reading) return;
    this.reading = true;
    this.readAt = performance.now();
    this.renderer
      .getArrayBufferAsync(this.args as never)
      .then((data) => this.count(new Uint32Array(data as ArrayBuffer)))
      .catch(() => {})
      .finally(() => {
        this.reading = false;
      });
  }

  private count(data: Uint32Array): void {
    const s = this.current;
    s.levels = [0, 0, 0];
    s.sprites = s.mainDraws = s.mainTriangles = 0;
    s.shadowDraws = s.shadowTriangles = 0;
    for (const [slot, { part }] of this.ranges) {
      const [indices, n] = [data[slot * 5], data[slot * 5 + 1]];
      if (!n) continue;
      const cast = slot >= this.b.shadowSlot;
      // (drawn twice: depth, then lit)
      const times = part === 'near' ? 2 : 1;
      if (cast) {
        s.shadowDraws++;
        s.shadowTriangles += (indices / 3) * n;
        continue;
      }
      s.mainDraws += times;
      s.mainTriangles += (indices / 3) * n * times;
      if (part === 'lod0') s.levels[0] += n;
      else if (part === 'lod1') s.levels[1] += n;
      else if (part === 'near' || part === 'far')
        s.sprites += (indices / 6) * n;
      else s.levels[2] += n;
    }
    s.statics = this.perVariant.reduce((a, n) => a + n, 0);
  }

  // --- options --------------------------------------------------------------------------------------------------

  get debugMode(): number {
    return treeUniforms.tlDebug.value;
  }
  set debugMode(m: number) {
    treeUniforms.tlDebug.value = m;
  }
  get debug(): boolean {
    const on = this.debugMode > 0;
    if (on) this.asked = performance.now();
    return on;
  }
  set debug(on: boolean) {
    this.debugMode = on ? 1 : 0;
  }
  cycleDebug(): number {
    this.debugMode = (this.debugMode + 1) % 4;
    return this.debugMode;
  }
  mitigations(): Record<string, boolean> {
    return {
      occlusionCulling: false,
      spritePrepass: true,
      shadowCascadeRules: true,
      spriteThinning: true,
    };
  }
  get lodScale(): number {
    return this.opts.lodScale;
  }
  setFarSprites(start: number, end: number): void {
    treeUniforms.tlFar.value.set(start, end);
    this.stale = true;
  }
  setJobBudget(ms: number): void {
    this.opts.budgetMs = ms;
  }
  setOptions(o: Partial<TreeRendererOptions>): void {
    Object.assign(this.opts, o);
    treeUniforms.tlShadowD.value = this.opts.shadowDistance;
    treeUniforms.tlForest.value = this.opts.forestDistance ?? 0;
    this.maxDistance.value = this.opts.maxDistance;
    this.stale = true;
    // (the forest may reach further: look for chunks again)
    this.focus.x += this.opts.rebuildDistance ?? 5;
    this.job = null;
  }
  setPartVisible(part: TreePart, on: boolean): void {
    if (on) this.hiddenParts.delete(part);
    else this.hiddenParts.add(part);
    for (const m of this.group.children)
      if (m.name.endsWith(' depth'))
        m.visible = !this.hiddenParts.has('prepass');
    this.stale = true;
  }
  get busy(): boolean {
    return this.job !== null;
  }
  get meshCount(): number {
    return this.group.children.length;
  }
  setPrepass(): void {}
  checkPrepass(): boolean {
    return true;
  }
  attachRenderer(): void {}
  /** Every mesh is there from the start, so the loading compiles all of them. */
  prewarm(): void {}
  settle(): void {}

  dispose(): void {
    this.clear();
    this.blocks.clear();
  }
}
