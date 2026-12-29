import { worldNow } from '../../engine/world-clock';
import {
  BufferAttribute,
  BufferGeometry,
  Euler,
  Group,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  type Material,
  Mesh,
  MathUtils,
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
  type ShadowLight,
  type TreePart,
  type TreeRendererOptions,
  type Trees,
} from '../draw';
import type { LeafStyle } from '../leaftex';
import type { LoadedVariant, TreeLibrary } from '../load';
import { barkKind, farLeafCoverage, treeUniforms } from '../materials';
import {
  FOREST_REACH,
  lodOf,
  NEAR_SPRITES,
  ROAD_REACH,
  ROADSIDE_EDGE,
} from '../species';
import { emptyFrameStats, type TreeFrameStats } from '../stats';
import { handOver } from '../../../../shared/gpu/renderer';
import { cullPasses, CullView, type N } from './cull';
import { PAGE, TreePlaces } from './places';
import {
  FAR,
  HIDDEN,
  LOD0,
  LOD1,
  MAIN_PARTS,
  MAX_TREES,
  MID,
  NEAR,
  FAR_DEPTH_ORDER,
  FAR_ORDER,
  PREPASS_ORDER,
  ROADSIDE,
  RULE_ROWS,
  SHADOW_CROWN,
  SHADOW_PARTS,
  SHADOW_WOOD,
  SHAPE_ROWS,
  SHARED_PARTS,
} from './layout';
import {
  crownShadowNode,
  impostorNode,
  leafDepthNode,
  leafNode,
  listed,
  woodNode,
} from './materials';

import { blank, TreePieces, TreeShapes } from './pieces';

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

/** Near trees are drawn a leaf card and a twig at a time (pieces.ts); `?pieces=0`: whole, to compare. */
const PIECES = new URLSearchParams(location.search).get('pieces') !== '0';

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

/** The same buffers with their own draws (`indirect` belongs to a geometry). */
function withDraws(
  of: BufferGeometry,
  args: IndirectStorageBufferAttribute,
  slots: number[],
): BufferGeometry {
  const g = new BufferGeometry();
  for (const [n, a] of Object.entries(of.attributes)) g.setAttribute(n, a);
  g.setIndex(of.index);
  g.boundingSphere = of.boundingSphere;
  g.setIndirect(
    args,
    slots.map((s) => s * 20),
  );
  return g;
}

/** Many variants' geometries as one: interleaved (WebGPU allows 8 vertex buffers, a sprite has 9 attributes). */
class Merged {
  readonly geometry = new BufferGeometry();
  readonly ranges: Range[] = [];
  readonly bytes: number;

  constructor(
    renderer: WebGPURenderer,
    sources: BufferGeometry[],
    names: string[],
  ) {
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
    // (three sorts the draws by it)
    this.geometry.computeBoundingSphere();
    handOver(renderer, 'vertex', [buffer]);
    handOver(renderer, 'index', [this.geometry.index!]);
  }

  draws(args: IndirectStorageBufferAttribute, slots: number[]): BufferGeometry {
    return withDraws(this.geometry, args, slots);
  }
}

const WOOD = ['position', 'normal', 'uv', 'color', 'treeWind'];
const LEAF = [...WOOD, 'treeSprite', 'treeRank'];
const CROWN = ['position', 'normal', 'treeWind'];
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

/**
 * Its far sprites are as many (and as large) as the plain shape's: a fine one has more, smaller ones. Never under half of
 * them: a fine pine has ten times the cards, and a crown of 30 huge ones is blobs.
 */
const farShareOf = (v: LoadedVariant): number =>
  Math.max(0.5, v.info.farShare ?? 1);
/** A fine crown shows every leaf it has near by. */
const nearShareOf = (v: LoadedVariant): number =>
  v.def.fine ? 1 : NEAR_SPRITES;

/** What a variant is, for good (layout.ts `shapes`). */
export function shapeRows(library: TreeLibrary): StorageBufferAttribute {
  const { bounds } = library.impostors!;
  const all = library.all();
  const rows = new Float32Array(all.length * SHAPE_ROWS * 4);
  for (const v of all) {
    const s = v.info.sphere;
    const c = v.info.shadeCrown;
    rows.set(
      [
        ...[s.cy, s.r, c.r[1], v.info.height],
        ...[c.c[0], c.c[1], c.c[2], c.r[0]],
        ...bounds[v.slot],
        ...[v.slot, farShareOf(v), nearShareOf(v), 0],
      ],
      v.id * SHAPE_ROWS * 4,
    );
  }
  return new StorageBufferAttribute(rows, 4);
}

const _q = new Quaternion();
const _e = new Euler();
const _rq = {} as RoadQuery;
/** A chunk as one number (no strings: thousands are looked up every few metres). */
const CHUNK_ROW = 1 << 20;
const chunkKey = (cx: number, cz: number): number => cx * CHUNK_ROW + cz;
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
  /** One list for good: three keeps an entry for every list it is given. */
  private passes!: ComputeNode[];
  private readonly dt = uniform(0);
  private readonly cut = uniform(1);
  private readonly maxDistance = uniform(0);
  private readonly main = new CullView();
  private readonly shadows = Array.from(
    { length: SHADOWS },
    () => new CullView(),
  );

  private trees!: StorageBufferAttribute;
  private readonly shapes: StorageBufferAttribute;
  /** Buffers as long as there are places: new ones when those grow. */
  private perRoom: StorageBufferAttribute[] = [];
  private rules!: StorageBufferAttribute;
  private draws!: StorageBufferAttribute;
  private args!: IndirectStorageBufferAttribute;
  /** Index range of each draw slot, and the part it belongs to. */
  private readonly ranges = new Map<
    number,
    { first: number; count: number; part: TreePart; far?: LoadedVariant }
  >();
  private readonly hiddenParts = new Set<TreePart>();

  private readonly places: TreePlaces;
  /** Lists or thresholds to write before the next pass. */
  private stale = true;

  private job: Generator<void, void> | null = null;
  private readonly focus = new Vector3(Infinity, 0, 0);
  /** Look for chunks again wherever the camera is (the reach changed). */
  private look = false;
  private readonly steady = new Vector3();
  private readonly merged = new Map<string, Merged>();
  private crowns: Pick<Merged, 'draws' | 'ranges'> | null = null;
  /** The variants whose crown has a shadow caster. */
  private readonly crowned: LoadedVariant[];
  private readonly shapesOf: TreeShapes | null = null;
  /** The near trees' leaves and branches. */
  private pieces: TreePieces | null = null;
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
    for (const v of library.all()) this.variants[v.id] = v;
    this.crowned = this.variants.filter((v) => v.spriteCount > 0 && v.proxy);
    this.places = new TreePlaces(
      ROOM,
      this.variants.length,
      (at, count) => {
        this.trees.addUpdateRange(at, count);
        this.trees.needsUpdate = true;
      },
      () => this.grow(),
    );
    treeUniforms.tlShadowD.value = opts.shadowDistance;
    treeUniforms.tlForest.value = opts.forestDistance ?? 0;
    this.maxDistance.value = opts.maxDistance;
    this.shapes = shapeRows(library);
    const debug = new URLSearchParams(location.search).get('treedebug');
    if (debug) this.debugMode = Number(debug) || 1;
    if (PIECES) this.shapesOf = new TreeShapes(this.renderer, this.variants);
    this.build();
    library.release(renderer);
  }

  /** Shapes merged into one, made once: `grow` draws the same buffers. */
  private merge(
    key: string,
    names: string[],
    sources: () => BufferGeometry[],
  ): Merged {
    let m = this.merged.get(key);
    if (!m)
      this.merged.set(key, (m = new Merged(this.renderer, sources(), names)));
    return m;
  }

  /** The buffers for as many trees as there are places, the passes over them and the meshes that draw them. */
  private build(): void {
    const { room } = this.places;
    if (room >= MAX_TREES) throw new Error('trees: too many for the GPU lists');
    const V = this.variants.length;
    const sharedSlot = V * MAIN_PARTS;
    const shadowSlot = sharedSlot + SHARED_PARTS;
    const slots = shadowSlot + V * SHADOW_PARTS;
    const make = (n: number, size: number) =>
      new StorageBufferAttribute(new Float32Array(Math.max(1, n) * size), size);
    const trees = new StorageBufferAttribute(this.places.data, 4);
    this.trees = trees;
    this.rules ??= make(V * RULE_ROWS, 4);
    this.draws ??= new StorageBufferAttribute(new Uint32Array(slots * 4), 4);
    this.args ??= new IndirectStorageBufferAttribute(
      new Uint32Array(slots * 5),
      5,
    );
    const state = make(room, 4);
    const visible = new StorageBufferAttribute(
      new Uint32Array(room * (MAIN_PARTS + SHARED_PARTS + SHADOW_PARTS)),
      1,
    );
    // (written by the passes alone)
    handOver(this.renderer, 'storage', [state, visible]);
    this.perRoom = [trees, state, visible];
    this.b = {
      room,
      slots,
      sharedSlot,
      shadowSlot,
      maxDistance: this.maxDistance,
      trees: storage(trees, 'vec4').toReadOnly(),
      shapes: storage(this.shapes, 'vec4').toReadOnly(),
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
      pieces: PIECES,
    });
    this.meshes();
    this.pieces?.dispose();
    this.pieces =
      this.shapesOf &&
      new TreePieces(
        this.renderer,
        this.b,
        this.shapesOf,
        this.main,
        this.group,
      );
    this.passes.push(...(this.pieces?.passes ?? []));
    this.stale = true;
  }

  /** Draws of crowns whose cards the shader looks up (`TreeShapes.crown`). */
  private crownDraws(): Pick<Merged, 'draws' | 'ranges'> {
    const n = Math.max(1, ...this.variants.map((v) => v.spriteCount));
    const index = Array.from({ length: n }, (_, j) =>
      [0, 1, 2, 0, 2, 3].map((k) => j * 4 + k),
    ).flat();
    const all = blank(n * 4, index);
    return {
      ranges: this.variants.map(() => ({ first: 0, count: index.length })),
      draws: (args, slots) => withDraws(all, args, slots),
    };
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
      v.id * MAIN_PARTS + part;
    const castSlot = (v: LoadedVariant, part: number) =>
      b.shadowSlot + v.id * SHADOW_PARTS + part;

    // (drawn a piece at a time: the pass still lists the near trees, for the counts, but they have no draws here)
    const NONE: Range = { first: 0, count: 0 };
    for (const list of grouped(variants, (v) => barkKind(v.def)).values()) {
      const kind = barkKind(list[0].def);
      const m = this.merge(`bark ${kind}`, WOOD, () => [
        ...list.map((v) => v.levels[1]),
        ...(PIECES ? [] : list.map((v) => v.levels[0])),
      ]);
      const main = list.map((v, i) =>
        slot(mainSlot(v, LOD1), m.ranges[i], 'lod1'),
      );
      list.forEach((v, i) => {
        const r = PIECES ? NONE : m.ranges[list.length + i];
        const at = slot(mainSlot(v, LOD0), r, 'lod0');
        if (!PIECES) main.push(at);
      });
      const cast = list.map((v, i) =>
        slot(castSlot(v, SHADOW_WOOD), m.ranges[i], 'lod1'),
      );
      const mat = woodNode(source, kind);
      add(`bark ${kind}`, m.draws(args, main), mat);
      add(`bark ${kind} shadow`, m.draws(args, cast), mat, { shadow: true });
    }

    const leafy = variants.filter((v) => v.spriteCount > 0);
    /** The most sprites a crown shows from where its near ones end (`spriteKeep` with the variant's own shares). */
    const midShare = (v: LoadedVariant): number =>
      Math.max(
        ...[FOREST_REACH, ROAD_REACH].map((r) => {
          const w = MathUtils.smoothstep(r.near, r.full, r.full + r.ramp);
          const far = treeUniforms.tlFar.value.x * farShareOf(v);
          return nearShareOf(v) + (far - nearShareOf(v)) * w;
        }),
      );
    const crowns = this.shapesOf && (this.crowns ??= this.crownDraws());
    // (one for all styles: they share their shaders)
    const shape = this.shapesOf?.crown(b);
    for (const [style, list] of grouped(leafy, (v) => v.def.foliage.leaf)) {
      const leaf = style as LeafStyle;
      // (their cards are in the pieces' buffer already)
      const quads =
        crowns ??
        this.merge(`quads ${style}`, LEAF, () => list.map((v) => v.quads));
      const at = this.shapesOf?.styles.indexOf(leaf);
      const far = list.flatMap((v, i) => {
        const { first } = quads.ranges[i];
        const count = prefix(v.quadEnds, v.spriteCount, midShare(v));
        return [
          slot(mainSlot(v, MID), { first, count }, 'far'),
          // (as many as the far share asks for: `write`)
          slot(mainSlot(v, FAR), { first, count: 0 }, 'far', v),
        ];
      });
      if (PIECES) {
        for (const v of list) slot(mainSlot(v, NEAR), NONE, 'near');
      } else {
        const outlines = this.merge(`outlines ${style}`, LEAF, () =>
          list.map((v) => v.sprites),
        );
        const near = list.map((v, i) => {
          const { first } = outlines.ranges[i];
          const count = prefix(v.spriteEnds, v.spriteCount, nearShareOf(v));
          return slot(mainSlot(v, NEAR), { first, count }, 'near');
        });
        const draws = outlines.draws(args, near);
        add(`leaves ${style} depth`, draws, leafDepthNode(source, leaf), {
          order: PREPASS_ORDER,
          receive: false,
        });
        add(`leaves ${style} near`, draws, leafNode(source, leaf, true));
      }
      // (alpha to coverage needs its edges lit as they are drawn)
      const first = !farLeafCoverage();
      const draws = quads.draws(args, far);
      if (first)
        add(
          `leaves ${style} far depth`,
          draws,
          leafDepthNode(source, leaf, shape, at),
          { order: FAR_DEPTH_ORDER, receive: false },
        );
      add(
        `leaves ${style} far`,
        draws,
        leafNode(source, leaf, first, shape, at),
        {
          order: FAR_ORDER,
        },
      );
    }

    const { crowned } = this;
    if (crowned.length) {
      const m = this.merge('crowns', CROWN, () => crowned.map((v) => v.proxy!));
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
        const { atlas } = this.library.impostors!;
        if (!p) {
          const m = impostorNode(source, atlas, false);
          add('impostors', g, m, { receive: false });
          return;
        }
        add(
          'impostors far depth',
          g,
          impostorNode(source, atlas, true, 'depth'),
          {
            receive: false,
            order: FAR_DEPTH_ORDER,
          },
        );
        add('impostors far', g, impostorNode(source, atlas, true, 'lit'), {
          receive: false,
          order: FAR_ORDER,
        });
      });
  }

  /** The thresholds, and where each list starts for the trees there are. */
  private write(): void {
    this.stale = false;
    const { b } = this;
    const { perVariant, trees } = this.places;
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
    for (let p = 0; p < SHARED_PARTS; p++, at += trees)
      start[b.sharedSlot + p] = at;
    for (const [s, r] of this.ranges) {
      const { far } = r;
      const count = far
        ? prefix(
            far.quadEnds,
            far.spriteCount,
            treeUniforms.tlFar.value.x * farShareOf(far),
          )
        : r.count;
      draws.set(
        [this.hiddenParts.has(r.part) ? 0 : count, r.first, start[s], 0],
        s * 4,
      );
    }
    this.rules.needsUpdate = this.draws.needsUpdate = true;
  }

  // --- streaming -------------------------------------------------------------------------------------------------

  /** The way the camera goes over the ground (length 1, or 0 after a jump). */
  private readonly heading = new Vector3();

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

  /** One tree's rows of the `trees` buffer; its variant. */
  private readonly row = (
    inst: ScatterInstance,
    data: Float32Array,
    at: number,
  ): number => {
    const { tree } = inst;
    const lv = tree && this.library.variant(tree.species, inst.variant);
    if (!tree || !lv) return -1;
    _q.setFromEuler(_e.set(inst.tiltX, inst.rotY, inst.tiltZ, 'YXZ'));
    data[at] = inst.x;
    // (sunk by the trunk's radius: no surface shared with the ground, trees/Drawing.md#depth)
    data[at + 1] = inst.y - lv.def.baseRadius * inst.scale;
    data[at + 2] = inst.z;
    data[at + 3] = inst.scale;
    _q.toArray(data, at + 4);
    data[at + 8] = tree.hue * (lv.def.foliage.hueSpread ?? 1);
    data[at + 9] = tree.value;
    data[at + 10] = tree.phase;
    data[at + 11] = lv.id * 4 + this.flags(inst);
    return lv.id;
  };

  /** Half as much room again: new buffers and meshes (the shaders are the same ones). */
  private grow(): void {
    this.clear();
    const room = Math.ceil((this.places.room * 1.5) / PAGE) * PAGE;
    console.info(`trees: room for ${room}`);
    this.places.grow(room);
    this.build();
    this.jumped = true;
  }

  private clear(): void {
    for (const m of [...this.group.children] as Mesh[]) {
      if (!m.name.startsWith('trees ')) continue;
      this.group.remove(m);
      // (not its geometry: the buffers are the next draws' too, `merge`)
      (m.material as Material).dispose();
    }
    this.ranges.clear();
    for (const p of this.passes) p.dispose();
    for (const a of this.perRoom) a.dispose();
  }

  /**
   * Brings the chunks round `focus` in, nearest first and those ahead before those behind, and lets the ones left behind
   * go.
   */
  private *stream(focus: Vector3): Generator<void, void> {
    const { scatter, map } = this.world;
    const cs = scatter.chunkSize;
    const maxD = this.opts.maxDistance;
    const farD = Math.min(maxD, this.opts.forestDistance ?? Infinity) + cs / 4;
    for (const key of [...this.places.keys]) {
      const cx = Math.round(key / CHUNK_ROW);
      const cz = key - cx * CHUNK_ROW;
      if (away(cx * cs, cz * cs, cs, focus) > farD + KEEP)
        this.stale = this.places.take(key) || this.stale;
    }
    const { minX, maxX, minZ, maxZ } = map.bounds;
    const x0 = Math.floor(Math.max(minX - 300, focus.x - maxD) / cs);
    const x1 = Math.floor(Math.min(maxX + 300, focus.x + maxD) / cs);
    const z0 = Math.floor(Math.max(minZ - 300, focus.z - maxD) / cs);
    const z1 = Math.floor(Math.min(maxZ + 300, focus.z + maxD) / cs);
    const todo: { cx: number; cz: number; d: number }[] = [];
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        const d = away(cx * cs, cz * cs, cs, focus);
        if (d > maxD || (d <= farD && this.places.has(chunkKey(cx, cz))))
          continue;
        if (d > farD && scatter.cachedChunk(cx, cz)) continue;
        todo.push({ cx, cz, d });
      }
    this.lastJob = { cells: todo.length, occluded: 0 };
    const { x: hx, z: hz } = this.heading;
    // (a chunk behind the car counts as far again as it lies behind)
    const rank = ({ cx, cz, d }: (typeof todo)[number]): number =>
      d +
      Math.max(
        0,
        -((cx + 0.5) * cs - focus.x) * hx - ((cz + 0.5) * cs - focus.z) * hz,
      );
    todo.sort((a, b) => rank(a) - rank(b));
    for (const { cx, cz, d } of todo) {
      // (generated out to maxD, past the last trees: the canopy map paints the far forest from the chunks)
      const chunk = scatter.chunk(cx, cz);
      if (d <= farD)
        this.stale =
          this.places.put(chunkKey(cx, cz), chunk.instances, this.row) ||
          this.stale;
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
    if (!this.job && (this.look || moved >= (this.opts.rebuildDistance ?? 5))) {
      this.look = false;
      // (a jump has no direction)
      if (moved > CUT_DISTANCE) this.heading.set(0, 0, 0);
      else if (moved > 0.1)
        this.heading.subVectors(steady, this.focus).setY(0).normalize();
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
    const now = worldNow() / 1000;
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
    this.pieces?.set(this.renderer, this.viewScale);
    void this.renderer.compute(this.passes);
    // (the pass has seen them empty: their next trees start afresh)
    this.places.passed();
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
      .then(async (data) => {
        const near = await this.pieces?.counts(this.renderer);
        this.count(new Uint32Array(data as ArrayBuffer));
        const s = this.current;
        for (const { leaf, pieces, triangles } of near ?? []) {
          if (!pieces) continue;
          // (leaves are drawn twice: depth, then lit)
          const times = leaf ? 2 : 1;
          s.mainDraws += times;
          s.mainTriangles += triangles * times;
          if (leaf) s.sprites += pieces;
        }
      })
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
      const twice =
        part === 'near' ||
        part === 'farImpostors' ||
        (part === 'far' && !farLeafCoverage());
      const times = twice ? 2 : 1;
      if (cast) {
        s.shadowDraws++;
        s.shadowTriangles += (indices / 3) * n;
        continue;
      }
      if (indices) s.mainDraws += times;
      s.mainTriangles += (indices / 3) * n * times;
      if (part === 'lod0') s.levels[0] += n;
      else if (part === 'lod1') s.levels[1] += n;
      else if (part === 'near' || part === 'far')
        s.sprites += (indices / 6) * n;
      else s.levels[2] += n;
    }
    s.statics = this.places.trees;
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
  private viewScale = 1;
  setViewScale(scale: number): void {
    this.viewScale = scale;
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
    this.look = true;
  }
  setPartVisible(part: TreePart, on: boolean): void {
    if (on) this.hiddenParts.delete(part);
    else this.hiddenParts.add(part);
    // (the far ones stay: their lit draws write no depth)
    for (const m of this.group.children)
      if (m.name.endsWith(' depth') && m.renderOrder === PREPASS_ORDER)
        m.visible = !this.hiddenParts.has('prepass');
    this.pieces?.hide(this.hiddenParts);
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
    for (const m of this.group.children as Mesh[]) m.geometry.dispose();
    this.clear();
    this.pieces?.dispose();
    this.shapesOf?.dispose();
    for (const a of [this.rules, this.draws, this.args, this.shapes])
      a.dispose();
  }
}
