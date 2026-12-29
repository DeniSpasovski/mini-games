import { uniformOf } from '../../engine/gpu/world';
import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  type Group,
  type Material,
  Vector2,
  Vector4,
} from 'three';
import {
  IndirectStorageBufferAttribute,
  StorageBufferAttribute,
  type ComputeNode,
  type WebGPURenderer,
} from 'three/webgpu';
import {
  atomicAdd,
  atomicMin,
  atomicStore,
  cross,
  float,
  Fn,
  If,
  instanceIndex,
  Loop,
  max,
  normalize,
  reference,
  Return,
  storage,
  uint,
  uniform,
  uniformArray,
  uvec2,
  uvec4,
  vec2,
  vec3,
  vec4,
  vertexIndex,
} from 'three/tsl';
import type { BarkScan, BarkTexture } from '../species';
import { CLUSTER_COLS, CLUSTER_ROWS, type LeafStyle } from '../leaftex';
import type { TreePart } from '../draw';
import type { LoadedVariant } from '../load';
import { barkKind, treeUniforms } from '../materials';
import { CORNER_BITS } from '../sprite-attr';
import { handOver } from '../../../../shared/gpu/renderer';
import { nearOf, type CullView, type N } from './cull';
import type { ForestBuffers } from './forest';
import {
  INCOMING,
  OUTGOING,
  PREPASS_ORDER,
  ROADSIDE,
  SOLID,
  TREE_ROWS,
} from './layout';
import {
  leafDepthNode,
  leafNode,
  leafStyle,
  pieceKeep,
  sourceOf,
  turn,
  unturn,
  woodNode,
  type Shape,
} from './materials';

/**
 * Near trees a piece at a time (spec: trees/Lod.md#pieces). A tree with full branches or near sprites is not a draw of its
 * whole mesh: `expand` cuts it into runs of RUN leaf cards and tube rings, and a pass over every one of those lists the
 * ones in view, thick enough to see and not thinned away. A card is 2 triangles and a ring 2 to 24 by its width on the
 * screen, their vertices read out of storage buffers (`Shape`).
 */

/** Pieces a workgroup looks at. */
const RUN = 64;
/** Runs a frame, and pieces listed for each leaf style / for each bark and ring size (4K lists the most rings). */
const RUNS = 48 * 1024;
const LEAF_ROOM = 200 * 1024;
const STRIP_ROOM = 128 * 1024;
const TUBE_ROOM = 16 * 1024;
/** A view that asks for more leaf cards than there is room for thins them (`pieceKeep`) to this share of it. */
const FILL = 0.92;
/** How much of the way back they come a frame. */
const REFILL = 0.05;
const CARD_ROWS = 5;
/** Of a style's pictures, 4 each (`cards`). */
const CORNERS = CLUSTER_COLS * CLUSTER_ROWS * 4;
const WOOD_FLOATS = 15;
/** Sides a ring is drawn with: 2 = a flat strip turned to the camera, the rest a tube's own (trees/mesh.ts) or fewer. */
const SIDES = [2, 3, 4, 6, 8, 12];
/** [pixels wide, sides]: enough for a ring no wider than that; a wider one has all of its own. */
const ENOUGH: readonly [number, number][] = [
  [2.5, 2],
  [7, 4],
  [18, 6],
];
const trianglesOf = (sides: number): number => (sides === 2 ? 2 : sides * 2);
/** A bark's draws share one geometry and shader: index = which of SIDES x SIZE + the corner. */
const SIZE = 32;
const RING_ROWS = 4;
/**
 * A ring is drawn once it is this many pixels wide, each at a number of its own between the two, and never narrower than
 * WIDE pixels: thinner, it breaks into dots (the rule the shader grass has for its stems).
 */
const THIN = [0.2, 0.45];
const WIDE = 0.9;

/** What one draw of the pieces listed in the last frame read back. */
export interface PieceCount {
  name: string;
  leaf: boolean;
  pieces: number;
  triangles: number;
}

/** Rows of a storage buffer being filled: `count` pieces so far. */
class Rows {
  readonly data: Float32Array;
  count = 0;
  private at = 0;
  constructor(floats: number) {
    this.data = new Float32Array(Math.max(1, floats));
  }
  push(...x: number[]): void {
    for (const v of x) this.data[this.at++] = v;
  }
}

/**
 * Leaf cards of a variant's quads: centre + size; normal + rank; colour + flags; wind; heading + which picture. `corners`
 * gets the box of each of the style's 8 pictures, 4 corners each: as `packSprite` stores them, then the atlas uv.
 */
function cards(g: BufferGeometry, out: Rows, corners: Vector4[]): number {
  const at = (n: string) => g.getAttribute(n);
  const [p, n, c, w, s, r, u] = [
    'position',
    'normal',
    'color',
    'treeWind',
    'treeSprite',
    'treeRank',
    'uv',
  ].map(at);
  const count = p.count / 4;
  for (let i = 0; i < count; i++) {
    const v = i * 4;
    const middle = (at: (v: number) => number) => (at(v) + at(v + 2)) / 2;
    const image =
      Math.floor(middle((v) => u.getX(v)) * CLUSTER_COLS) +
      Math.floor(middle((v) => u.getY(v)) * CLUSTER_ROWS) * CLUSTER_COLS;
    out.push(p.getX(v), p.getY(v), p.getZ(v), s.getZ(v));
    out.push(n.getX(v), n.getY(v), n.getZ(v), r.getX(v));
    out.push(c.getX(v), c.getY(v), c.getZ(v), s.getX(v) % 16);
    out.push(w.getX(v), w.getY(v), w.getZ(v), w.getW(v));
    out.push(s.getY(v), s.getW(v), image, 0);
    for (let k = 0; k < 4; k++) {
      const corner = Math.floor(s.getX(v + k) / 16);
      corners[image * 4 + k].set(
        Math.floor(corner / CORNER_BITS),
        corner % CORNER_BITS,
        u.getX(v + k),
        u.getY(v + k),
      );
    }
  }
  out.count += count;
  return count;
}

/** Which of SIDES a tube of `sides` is drawn with at each step of ENOUGH, then whole (4 of them, 3 bits each). */
function drawnSides(sides: number): number {
  // (an evenly spaced choice of its own corners; none that few: all of them)
  const fit = (most: number) =>
    SIDES.reduce(
      (at, n, i) => (n > 2 && n <= most && sides % n === 0 ? i : at),
      -1,
    );
  let code = 0;
  [...ENOUGH.map(([, n]) => n), sides].forEach((most, k) => {
    const at = most === 2 ? 0 : fit(most);
    code += (at < 0 ? SIDES.indexOf(sides) : at) << (3 * k);
  });
  return code;
}

/** Rings of a tube mesh (trees/mesh.ts `tube`: a ring's indices start i0, i0 + 1, i1 with i1 sides + 1 vertices on). */
function ringCount(g: BufferGeometry): number {
  const idx = g.index!.array;
  let count = 0;
  for (let i = 0; i < idx.length; i += (idx[i + 2] - idx[i] - 1) * 6) count++;
  return count;
}

/** The middle and radius of a ring's two ends, while `rings` works them out. */
const ends = new Float64Array(8);

/**
 * Tube rings of a variant's full branches: middle + bound; first vertex, thickness (radius), `drawnSides`, its own sides;
 * the middle and radius of each end.
 */
function rings(g: BufferGeometry, base: number, out: Rows): number {
  const p = g.getAttribute('position').array;
  const idx = g.index!.array;
  const e = ends;
  let count = 0;
  for (let i = 0; i < idx.length;) {
    const v = idx[i];
    const sides = idx[i + 2] - v - 1;
    e.fill(0);
    for (let k = 0; k < 2; k++) {
      const from = (v + k * (sides + 1)) * 3;
      const o = k * 4;
      for (let q = 0; q < sides * 3; q++) e[o + (q % 3)] += p[from + q] / sides;
      for (let q = from; q < from + sides * 3; q += 3)
        e[o + 3] +=
          Math.hypot(p[q] - e[o], p[q + 1] - e[o + 1], p[q + 2] - e[o + 2]) /
          sides;
    }
    out.push(
      ...[(e[0] + e[4]) / 2, (e[1] + e[5]) / 2, (e[2] + e[6]) / 2],
      Math.hypot(e[0] - e[4], e[1] - e[5], e[2] - e[6]) / 2 +
        Math.max(e[3], e[7]) * 1.3,
    );
    out.push(base + v, e[3], drawnSides(sides), sides);
    out.push(...e);
    i += sides * 6;
    count++;
  }
  out.count += count;
  return count;
}

/** `n` vertices a shader works out itself. */
export function blank(n: number, index: number[]): BufferGeometry {
  const g = new BufferGeometry();
  for (const [k, s] of [
    ['position', 3],
    ['normal', 3],
    ['uv', 2],
  ] as const)
    g.setAttribute(k, new BufferAttribute(new Float32Array(n * s), s));
  g.setIndex(index);
  return g;
}

/** The leaves and near branches of every variant, as the shaders read them. */
export class TreeShapes {
  readonly styles: LeafStyle[];
  readonly barks: (BarkTexture | BarkScan)[];
  /** Of each style (`cards`). */
  readonly corners: Vector4[][];
  readonly cards: StorageBufferAttribute;
  readonly rings: StorageBufferAttribute;
  readonly verts: StorageBufferAttribute;
  /** Of each variant: its first ring, how many, its first card, how many; its style and bark. */
  readonly of: StorageBufferAttribute;

  constructor(renderer: WebGPURenderer, variants: LoadedVariant[]) {
    this.styles = [
      ...new Set(
        variants.filter((v) => v.spriteCount).map((v) => v.def.foliage.leaf),
      ),
    ] as LeafStyle[];
    this.barks = [...new Set(variants.map((v) => barkKind(v.def)))] as (
      BarkTexture | BarkScan
    )[];
    const total = (of: (v: LoadedVariant) => number) =>
      variants.reduce((n, v) => n + of(v), 0);
    const leafRows = new Rows(total((v) => v.spriteCount) * CARD_ROWS * 4);
    const woodRows = new Rows(
      total((v) => ringCount(v.levels[0])) * RING_ROWS * 4,
    );
    const verts = new Float32Array(
      total((v) => v.levels[0].getAttribute('position').count) * WOOD_FLOATS,
    );
    const { styles, barks } = this;
    this.corners = styles.map(() =>
      Array.from({ length: CORNERS }, () => new Vector4()),
    );
    let vertex = 0;
    const of = new Uint32Array(variants.length * 8);
    for (const v of variants) {
      const g = v.levels[0];
      const base = vertex;
      const { count } = g.getAttribute('position');
      let to = 0;
      for (const n of ['position', 'normal', 'uv', 'color', 'treeWind']) {
        const { array, itemSize } = g.getAttribute(n);
        for (let i = 0; i < count; i++)
          for (let c = 0; c < itemSize; c++)
            verts[(base + i) * WOOD_FLOATS + to + c] = array[i * itemSize + c];
        to += itemSize;
      }
      vertex += count;
      const w0 = woodRows.count;
      const wn = rings(g, base, woodRows);
      const c0 = leafRows.count;
      const style = Math.max(
        0,
        styles.indexOf(v.def.foliage.leaf as LeafStyle),
      );
      const cn = v.spriteCount
        ? cards(v.quads, leafRows, this.corners[style])
        : 0;
      of.set(
        [...[w0, wn, c0, cn], ...[style, barks.indexOf(barkKind(v.def))]],
        v.id * 8,
      );
    }
    this.cards = new StorageBufferAttribute(leafRows.data, 4);
    this.rings = new StorageBufferAttribute(woodRows.data, 4);
    this.verts = new StorageBufferAttribute(verts, 1);
    this.of = new StorageBufferAttribute(of, 4);
    handOver(renderer, 'storage', this.buffers);
  }

  /** The cards of the style being drawn (`leafStyle`), one a draw: `at` = which one, and which of its corners. */
  card(at: () => [unit: N, corner: N], room?: () => N): Shape {
    const cardsB = storage(this.cards, 'vec4').toReadOnly() as N;
    const boxes: N = uniformArray(this.corners.flat(), 'vec4');
    return () => {
      const [unit, corner] = at();
      const row: N = unit.mul(uint(CARD_ROWS)).toVar();
      const get = (i: number): N => cardsB.element(row.add(uint(i))).toVar();
      const [a, n, c, w, h] = [0, 1, 2, 3, 4].map(get);
      const box: N = leafStyle.mul(uint(CORNERS)).add(uint(h.z).mul(uint(4)));
      const k: N = boxes.element(box.add(corner)).toVar();
      return {
        position: a.xyz,
        normal: n.xyz,
        color: c.xyz,
        wind: w,
        rank: n.w,
        // (the WebGL sprites' packing: corner x CORNER_BITS + corner, over the flags)
        sprite: vec4(
          k.x.mul(CORNER_BITS).add(k.y).mul(16).add(c.w),
          h.x,
          a.w,
          h.y,
        ),
        uv: uvOf(k.z, k.w),
        room: room?.(),
      };
    };
  }

  /** The crown of each tree `b` lists, from its first card on (index: 6 a card). */
  crown(b: ForestBuffers): Shape {
    const ofB = storage(this.of, 'uvec4').toReadOnly() as N;
    return this.card(() => {
      const id: N = b.visibleIn.element(instanceIndex).bitAnd(uint(0xffffff));
      const w: N = b.treesIn.element(id.mul(TREE_ROWS).add(2)).w;
      const variant: N = uint(w).shiftRight(uint(2));
      const vertex: N = uint(vertexIndex);
      return [
        ofB.element(variant.mul(2)).z.add(vertex.div(uint(4))),
        vertex.mod(uint(4)),
      ];
    });
  }

  private get buffers(): StorageBufferAttribute[] {
    return [this.cards, this.rings, this.verts, this.of];
  }

  dispose(): void {
    for (const a of this.buffers) a.dispose();
  }
}

export class TreePieces {
  /** Each draw: its name, whether it draws leaves, the triangles of a piece. */
  private readonly slots: { name: string; leaf: boolean; triangles: number }[] =
    [];
  private readonly meshes: { mesh: Mesh; part: TreePart; depth: boolean }[] =
    [];
  private readonly buffers: BufferAttribute[] = [];
  private readonly args: IndirectStorageBufferAttribute;
  /** What lists the pieces, after the forest's own pass (one list with it: forest.ts). */
  readonly passes: ComputeNode[];
  private readonly size = new Vector2();
  private readonly height = uniform(1080);

  constructor(
    renderer: WebGPURenderer,
    b: ForestBuffers,
    shapes: TreeShapes,
    main: CullView,
    private readonly group: Group,
  ) {
    const { styles, barks } = shapes;
    const slots = styles.length + barks.length * SIDES.length;
    const keep = <A extends BufferAttribute>(a: A): A => {
      this.buffers.push(a);
      return a;
    };
    /** `n` numbers only the passes write. */
    const own = (n: number, size: number) => {
      const a = keep(new StorageBufferAttribute(new Uint32Array(n), size));
      handOver(renderer, 'storage', [a]);
      return a;
    };
    const cardsB = storage(shapes.cards, 'vec4').toReadOnly() as N;
    const ringsB = storage(shapes.rings, 'vec4').toReadOnly() as N;
    const vertsB = storage(shapes.verts, 'float').toReadOnly() as N;
    const ofB = storage(shapes.of, 'uvec4').toReadOnly() as N;

    this.args = keep(
      new IndirectStorageBufferAttribute(new Uint32Array(slots * 5), 1),
    );
    const args = storage(this.args, 'uint').toAtomic() as N;
    // Every bark's rings, by size: their indices follow each other.
    const ringIndex: number[] = [];
    const ringFirst = SIDES.map((sides, j) => {
      const first = ringIndex.length;
      const o = j * SIZE;
      if (sides === 2) ringIndex.push(...[0, 1, 2, 1, 3, 2].map((i) => o + i));
      else
        for (let i = o; i < o + sides; i++) {
          const q = i + sides + 1;
          ringIndex.push(i, i + 1, q, i + 1, q + 1, q);
        }
      return first;
    });
    /** Of each draw: indices of a piece, the first of them, where its list starts, the room it has. */
    const info = new Uint32Array(slots * 4);
    let at = 0;
    for (let s = 0; s < slots; s++) {
      const j = (s - styles.length) % SIDES.length;
      const leaves = s < styles.length;
      const room = leaves ? LEAF_ROOM : j ? TUBE_ROOM : STRIP_ROOM;
      info.set(
        [
          leaves ? 6 : trianglesOf(SIDES[j]) * 3,
          leaves ? 0 : ringFirst[j],
          at,
          room,
        ],
        s * 4,
      );
      at += room;
    }
    const listA = own(at * 2, 2);
    const list = storage(listA, 'uvec2') as N;
    const listIn = storage(listA, 'uvec2').toReadOnly() as N;
    const infoB = storage(
      keep(new StorageBufferAttribute(info, 4)),
      'uvec4',
    ).toReadOnly() as N;

    const runs = [0, 1].map(() => storage(own(RUNS * 4, 4), 'uvec4') as N);
    const dispatch = [0, 1].map(() =>
      keep(new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1)),
    );
    const runArgs = dispatch.map((a) => storage(a, 'uint').toAtomic() as N);

    // Of each leaf style: the share of its cards there is room for, and how many the last frame asked for at that share.
    const roomA = keep(
      new StorageBufferAttribute(
        new Float32Array(styles.length * 2).map((_, i) => 1 - (i % 2)),
        2,
      ),
    );
    const roomB = storage(roomA, 'vec2') as N;
    const roomIn = storage(roomA, 'vec2').toReadOnly() as N;

    const reset = Fn(() => {
      const o: N = instanceIndex.mul(5).toVar();
      const d: N = infoB.element(instanceIndex).toVar();
      If(instanceIndex.lessThan(uint(styles.length)), () => {
        const was: N = roomB.element(instanceIndex).toVar();
        const fits: N = was.x
          .mul(FILL * LEAF_ROOM)
          .div(max(was.y, 1))
          .min(1)
          .toVar();
        // (too many: at once; fewer again: over some frames, so that nothing pops)
        was.x.assign(
          was.y
            .greaterThan(LEAF_ROOM * 0.98)
            .select(fits, was.x.add(fits.sub(was.x).mul(REFILL))),
        );
        roomB.element(instanceIndex).assign(was);
      });
      atomicStore(args.element(o), d.x);
      atomicStore(args.element(o.add(1)), uint(0));
      atomicStore(args.element(o.add(2)), d.y);
      atomicStore(args.element(o.add(3)), uint(0));
      atomicStore(args.element(o.add(4)), d.z);
    })().compute(slots);
    const resetRuns = Fn(() => {
      for (const a of runArgs) {
        atomicStore(a.element(uint(0)), uint(0));
        atomicStore(a.element(uint(1)), uint(1));
        atomicStore(a.element(uint(2)), uint(1));
      }
    })().compute(1);

    // (what did not fit was not written: draw and look at only what was)
    const fitRuns = Fn(() => {
      for (const a of runArgs) atomicMin(a.element(uint(0)), uint(RUNS));
    })().compute(1);
    const last = Fn(() => {
      const asked: N = (
        atomicMin(
          args.element(instanceIndex.mul(5).add(1)),
          infoB.element(instanceIndex).w,
        ) as N
      ).toVar();
      If(instanceIndex.lessThan(uint(styles.length)), () => {
        roomB
          .element(instanceIndex)
          .assign(vec2(roomB.element(instanceIndex).x, float(asked)));
      });
    })().compute(slots);

    const cam: N = uniform(treeUniforms.tlCam.value);
    const treePx: N = reference('value', 'float', treeUniforms.tlPx);
    const treesB = b.treesIn;
    /** Cuts the near trees into runs, by the levels the forest's pass has just picked (cull.ts). */
    const expand = Fn(() => {
      const id: N = instanceIndex;
      const st: N = b.stateIn.element(id).toVar();
      const code: N = uint(st.x).toVar();
      If(code.bitAnd(uint(32)).equal(uint(0)), () => {
        Return();
      });
      const from: N = code.bitAnd(uint(3)).toVar();
      const to: N = code.shiftRight(uint(2)).bitAnd(uint(3)).toVar();
      If(from.equal(uint(2)).and(to.equal(uint(2))), () => {
        Return();
      });
      const t0: N = treesB.element(id.mul(TREE_ROWS)).toVar();
      const w: N = uint(treesB.element(id.mul(TREE_ROWS).add(2)).w).toVar();
      const variant: N = w.shiftRight(uint(2)).toVar();
      const road: N = w.bitAnd(uint(ROADSIDE)).notEqual(uint(0));
      const dist: N = t0.xyz
        .add(vec3(0, b.shapes.element(variant.mul(4)).x.mul(t0.w), 0))
        .sub(cam)
        .length()
        .max(0.5)
        .toVar();
      const o: N = ofB.element(variant.mul(2)).toVar();
      const push = (k: number, first: N, count: N, role: N): void => {
        const n: N = count
          .add(uint(RUN - 1))
          .div(uint(RUN))
          .toVar();
        const p: N = (atomicAdd(runArgs[k].element(uint(0)), n) as N).toVar();
        Loop({ start: uint(0), end: n, type: 'uint', condition: '<' }, (({
          i,
        }: {
          i: N;
        }) => {
          If(p.add(i).lessThan(uint(RUNS)), () => {
            runs[k]
              .element(p.add(i))
              .assign(
                uvec4(
                  id.bitOr(role.shiftLeft(uint(24))),
                  first.add(i.mul(uint(RUN))),
                  count.sub(i.mul(uint(RUN))).min(uint(RUN)),
                  variant,
                ),
              );
          });
        }) as never);
      };
      const both: N = from.equal(to);
      const pick = (a: N, z: N): N =>
        both.select(
          uint(SOLID),
          a.select(uint(OUTGOING), z.select(uint(INCOMING), uint(SOLID))),
        );
      If(from.equal(uint(0)).or(to.equal(uint(0))), () => {
        push(0, o.x, o.y, pick(from.equal(uint(0)), to.equal(uint(0))).toVar());
      });
      If(
        dist.lessThan(nearOf(road, true)).and(o.w.greaterThan(uint(0))),
        () => {
          push(
            1,
            o.z,
            o.w,
            pick(to.equal(uint(2)), from.equal(uint(2))).toVar(),
          );
        },
      );
    })().compute(b.room);

    const each = (k: number, body: (r: N, unit: N, t0: N, q: N) => void) => {
      // (as many as `expand` made)
      return Fn(() => {
        const r: N = runs[k].element(instanceIndex.div(uint(RUN))).toVar();
        const lane: N = instanceIndex.mod(uint(RUN));
        If(lane.greaterThanEqual(r.z), () => {
          Return();
        });
        const id: N = r.x.bitAnd(uint(0xffffff)).toVar();
        body(
          r,
          r.y.add(lane).toVar(),
          treesB.element(id.mul(TREE_ROWS)).toVar(),
          treesB.element(id.mul(TREE_ROWS).add(1)).toVar(),
        );
      })().compute(dispatch[k], [RUN]);
    };
    const put = (slot: N, r: N, unit: N): void => {
      const d: N = infoB.element(slot).toVar();
      const n: N = (
        atomicAdd(args.element(slot.mul(5).add(1)), uint(1)) as N
      ).toVar();
      If(n.lessThan(d.w), () => {
        list.element(d.z.add(n)).assign(uvec2(r.x, unit));
      });
    };
    const wood = each(0, (r, unit, t0, q) => {
      const a: N = ringsB.element(unit.mul(uint(RING_ROWS))).toVar();
      const c: N = ringsB
        .element(unit.mul(uint(RING_ROWS)).add(uint(1)))
        .toVar();
      const p: N = t0.xyz.add(turn(q, a.xyz.mul(t0.w))).toVar();
      const dist: N = p.sub(cam).length().max(0.3).toVar();
      const px: N = c.y.mul(2).mul(t0.w).mul(treePx).mul(this.height).div(dist);
      const dice: N = float(unit).mul(0.61803).fract();
      If(
        main
          .inside(p, a.w.mul(t0.w).add(0.3))
          .and(px.greaterThan(dice.mul(THIN[1] - THIN[0]).add(THIN[0]))),
        () => {
          const bark: N = ofB.element(r.w.mul(2).add(1)).y;
          let step: N = uint(0);
          for (const [most] of ENOUGH)
            step = step.add(px.greaterThan(most).select(uint(1), uint(0)));
          const sides: N = uint(c.z)
            .shiftRight(step.mul(uint(3)))
            .bitAnd(uint(7));
          put(
            uint(styles.length).add(bark.mul(SIDES.length)).add(sides).toVar(),
            r,
            unit,
          );
        },
      );
    });
    const leaf = each(1, (r, unit, t0, q) => {
      const a: N = cardsB.element(unit.mul(CARD_ROWS)).toVar();
      const rank: N = cardsB.element(unit.mul(CARD_ROWS).add(1)).w;
      const p: N = t0.xyz.add(turn(q, a.xyz.mul(t0.w))).toVar();
      const dist: N = p.sub(cam).length().max(0.3).toVar();
      const style: N = ofB.element(r.w.mul(2).add(1)).x.toVar();
      const keep: N = pieceKeep(
        b.stateIn.element(r.x.bitAnd(uint(0xffffff))).z,
        dist,
        roomIn.element(style).x,
      ).toVar();
      const reach: N = a.w
        .mul(t0.w)
        .mul(max(keep, 1e-3).inverseSqrt())
        .mul(0.75)
        .add(0.3);
      If(main.inside(p, reach).and(rank.lessThan(keep.mul(1.08))), () => {
        put(style, r, unit);
      });
    });
    this.passes = [
      ...[reset, resetRuns, expand, fitRuns],
      ...[wood, leaf, last],
    ] as unknown as ComputeNode[];

    // --- what draws them
    const add = (
      name: string,
      slots: number[],
      g: BufferGeometry,
      m: Material,
      part: TreePart,
      depth = false,
    ): void => {
      g.setIndirect(
        this.args,
        slots.map((s) => s * 20),
      );
      const mesh = new Mesh(g, m);
      mesh.name = `tree pieces ${name}`;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = !depth;
      // (the leaves' depth: as the whole trees', forest.ts PREPASS_ORDER)
      if (depth) mesh.renderOrder = PREPASS_ORDER;
      this.meshes.push({ mesh, part, depth });
      group.add(mesh);
    };
    const entry = (): N => listIn.element(instanceIndex).toVar();
    const source = sourceOf(b, () => entry().x);
    const sizes: N = uniformArray(SIDES, 'uint');
    // (the passes' own uniforms are read a dispatch, these a render)
    const eye: N = uniformOf(treeUniforms.tlCam, 'vec3');
    const px: N = uniformOf(treeUniforms.tlPx, 'float');
    const high: N = uniformOf(this.height, 'float');
    const ring: Shape = () => {
      const e: N = entry();
      const size: N = uint(vertexIndex).div(uint(SIZE)).toVar();
      const drawn: N = sizes.element(size).toVar();
      const corner: N = uint(vertexIndex).mod(uint(SIZE)).toVar();
      const strip: N = size.equal(uint(0)).toVar();
      const row: N = e.y.mul(uint(RING_ROWS)).toVar();
      const mid: N = ringsB.element(row).xyz;
      const c: N = ringsB.element(row.add(uint(1))).toVar();
      const tree: N = e.x.bitAnd(uint(0xffffff)).mul(TREE_ROWS);
      const t0: N = treesB.element(tree).toVar();
      const q: N = treesB.element(tree.add(1)).toVar();
      const toCam: N = eye.sub(t0.xyz.add(turn(q, mid.mul(t0.w)))).toVar();
      // Metres of the tree a tube WIDE pixels across has from its middle to its side.
      const least: N = toCam
        .length()
        .mul(WIDE / 2)
        .div(px.mul(high).mul(t0.w))
        .toVar();
      const own: N = uint(c.w).toVar();
      // The ring's other end (a strip has two corners at each), and which of its own corners this one is.
      const end: N = corner.greaterThan(strip.select(uint(1), drawn)).toVar();
      const k: N = strip.select(
        uint(0),
        corner
          .sub(end.select(drawn.add(uint(1)), uint(0)))
          .mul(own)
          .div(drawn),
      );
      const v: N = uint(c.x)
        .add(end.select(own.add(uint(1)), uint(0)))
        .add(k)
        .mul(uint(WOOD_FLOATS))
        .toVar();
      const f = (i: number): N => vertsB.element(v.add(uint(i)));
      const position: N = vec3(0).toVar();
      const normal: N = vec3(0).toVar();
      If(strip, () => {
        const a: N = ringsB.element(row.add(uint(2))).toVar();
        const b: N = ringsB.element(row.add(uint(3))).toVar();
        const here: N = end.select(b, a).toVar();
        const look: N = normalize(unturn(q, toCam)).toVar();
        const side: N = normalize(
          cross(b.xyz.sub(a.xyz), look).add(vec3(1e-6, 0, 0)),
        )
          .mul(corner.bitAnd(uint(1)).equal(uint(1)).select(1, -1))
          .toVar();
        // (lit as if round: its edges face away to the sides)
        normal.assign(normalize(look.add(side)));
        position.assign(here.xyz.add(side.mul(max(here.w, least))));
      }).Else(() => {
        normal.assign(vec3(f(3), f(4), f(5)));
        position.assign(
          vec3(f(0), f(1), f(2)).add(normal.mul(max(least.sub(c.y), 0))),
        );
      });
      return {
        position,
        normal,
        uv: uvOf(f(6), f(7)),
        color: vec3(f(8), f(9), f(10)).toVar(),
        wind: vec4(f(11), f(12), f(13), f(14)).toVar(),
      };
    };
    // (one for all styles: they share their shaders)
    const shape = shapes.card(
      () => [entry().y, uint(vertexIndex)],
      () => roomIn.element(leafStyle).x.toVar(),
    );
    styles.forEach((style, s) => {
      this.slots.push({
        name: `leaves ${style}`,
        leaf: true,
        triangles: 2,
      });
      const leaves = (name: string, m: Material, depth: boolean) =>
        add(name, [s], blank(4, [0, 1, 2, 0, 2, 3]), m, 'near', depth);
      leaves(`${style} depth`, leafDepthNode(source, style, shape, s), true);
      leaves(style, leafNode(source, style, true, shape, s), false);
    });
    barks.forEach((kind, k) => {
      const at = SIDES.map((_, j) => styles.length + k * SIDES.length + j);
      for (const sides of SIDES)
        this.slots.push({
          name: `bark ${kind} ${sides}`,
          leaf: false,
          triangles: trianglesOf(sides),
        });
      const g = blank(SIDES.length * SIZE, ringIndex);
      add(kind, at, g, woodNode(source, kind, ring), 'lod0');
    });
  }

  /** Before the passes run. */
  set(renderer: WebGPURenderer, scale = 1): void {
    this.height.value = renderer.getDrawingBufferSize(this.size).y * scale;
  }

  /** Leaves out the parts the perf panel hides. */
  hide(parts: ReadonlySet<TreePart>): void {
    for (const { mesh, part, depth } of this.meshes)
      mesh.visible = !parts.has(part) && !(depth && parts.has('prepass'));
  }

  /** What the last frame listed. */
  async counts(renderer: WebGPURenderer): Promise<PieceCount[]> {
    const d = new Uint32Array(
      (await renderer.getArrayBufferAsync(this.args as never)) as ArrayBuffer,
    );
    return this.slots.map(({ name, leaf, triangles }, s) => ({
      name,
      leaf,
      pieces: d[s * 5 + 1],
      triangles: d[s * 5 + 1] * triangles,
    }));
  }

  dispose(): void {
    for (const { mesh } of this.meshes) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as Material).dispose();
    }
    for (const c of this.passes) c.dispose();
    for (const a of this.buffers) (a as StorageBufferAttribute).dispose();
  }
}

const uvOf = (x: N, y: N): N => vec2(x, y).toVar();
