import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  type Group,
  type Material,
  Vector2,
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
  uvec2,
  uvec4,
  vec2,
  vec3,
  vec4,
  vertexIndex,
} from 'three/tsl';
import type { BarkScan, BarkTexture } from '../species';
import type { LeafStyle } from '../leaftex';
import type { TreePart } from '../draw';
import type { LoadedVariant } from '../load';
import { barkKind, treeUniforms } from '../materials';
import { CORNER_BITS } from '../sprite-attr';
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
  pieceKeep,
  sourceOf,
  turn,
  unturn,
  woodNode,
  type Shape,
  type Vertex,
} from './materials';

/**
 * Near trees a piece at a time (spec: trees/Lod.md#pieces). A tree with full branches or near sprites is not a draw of its
 * whole mesh: `expand` cuts it into runs of RUN leaf cards and tube rings, and a pass over every one of those lists the
 * ones in view, thick enough to see and not thinned away. A card is 2 triangles and a ring 2 to 24 by its width on the screen, their vertices read
 * out of storage buffers (`Shape`).
 */

/** Pieces a workgroup looks at. */
const RUN = 64;
/** Runs a frame, and pieces listed for each leaf style / for each bark and ring size. */
const RUNS = 48 * 1024;
const LEAF_ROOM = 160 * 1024;
const WOOD_ROOM = 64 * 1024;
const CARD_ROWS = 7;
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

interface Rows {
  data: number[];
  count: number;
}

/** Leaf cards of a variant's quads: centre + size; normal + rank; colour + code; wind; heading; corners; uv corners. */
function cards(g: BufferGeometry, out: Rows): number {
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
    const code = s.getX(v);
    const flags = code % 16;
    const a = Math.floor(code / 16);
    const b = Math.floor(s.getX(v + 2) / 16);
    out.data.push(p.getX(v), p.getY(v), p.getZ(v), s.getZ(v));
    out.data.push(n.getX(v), n.getY(v), n.getZ(v), r.getX(v));
    out.data.push(c.getX(v), c.getY(v), c.getZ(v), flags);
    out.data.push(w.getX(v), w.getY(v), w.getZ(v), w.getW(v));
    out.data.push(s.getY(v), s.getW(v), 0, 0);
    out.data.push(Math.floor(a / CORNER_BITS), a % CORNER_BITS);
    out.data.push(Math.floor(b / CORNER_BITS), b % CORNER_BITS);
    out.data.push(u.getX(v), u.getY(v), u.getX(v + 2), u.getY(v + 2));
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

/**
 * Tube rings of a variant's full branches: middle + bound; first vertex, thickness (radius), `drawnSides`, its own sides;
 * the middle and radius of each end.
 */
function rings(g: BufferGeometry, base: number, out: Rows): number {
  const p = g.getAttribute('position');
  const idx = g.index!.array;
  let count = 0;
  for (let i = 0; i < idx.length;) {
    // (trees/mesh.ts `tube`: i0, i0 + 1, i1 with i1 a ring of sides + 1 vertices on)
    const v = idx[i];
    const sides = idx[i + 2] - v - 1;
    const [a, b] = [v, v + sides + 1].map((at) => {
      const c = [0, 0, 0];
      let r = 0;
      const corner = (q: number) => [
        p.getX(at + q),
        p.getY(at + q),
        p.getZ(at + q),
      ];
      for (let q = 0; q < sides; q++)
        corner(q).forEach((x, k) => (c[k] += x / sides));
      for (let q = 0; q < sides; q++) {
        const [x, y, z] = corner(q);
        r += Math.hypot(x - c[0], y - c[1], z - c[2]) / sides;
      }
      return [...c, r];
    });
    const half = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2;
    out.data.push(
      ...[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      half + Math.max(a[3], b[3]) * 1.3,
    );
    out.data.push(base + v, a[3], drawnSides(sides), sides);
    out.data.push(...a, ...b);
    i += sides * 6;
    count++;
  }
  out.count += count;
  return count;
}

export class TreePieces {
  /** Each draw: its name, whether it draws leaves, the triangles of a piece. */
  private readonly slots: { name: string; leaf: boolean; triangles: number }[] =
    [];
  private readonly meshes: { mesh: Mesh; part: TreePart; depth: boolean }[] =
    [];
  private readonly buffers: BufferAttribute[] = [];
  private readonly args: IndirectStorageBufferAttribute;
  private readonly runArgs: IndirectStorageBufferAttribute[];
  private readonly first: ComputeNode[];
  private readonly wood: ComputeNode;
  private readonly leaf: ComputeNode;
  private readonly last: ComputeNode;
  private readonly size = new Vector2();
  private readonly height = uniform(1080);

  constructor(
    b: ForestBuffers,
    variants: LoadedVariant[],
    main: CullView,
    private readonly group: Group,
  ) {
    const styles = [
      ...new Set(
        variants.filter((v) => v.spriteCount).map((v) => v.def.foliage.leaf),
      ),
    ] as LeafStyle[];
    const barks = [...new Set(variants.map((v) => barkKind(v.def)))] as (
      BarkTexture | BarkScan
    )[];
    const slots = styles.length + barks.length * SIDES.length;
    const leafRows: Rows = { data: [], count: 0 };
    const woodRows: Rows = { data: [], count: 0 };
    const verts: number[] = [];
    const of = new Uint32Array(variants.length * 8);
    for (const v of variants) {
      const g = v.levels[0];
      const base = verts.length / WOOD_FLOATS;
      const parts = ['position', 'normal', 'uv', 'color', 'treeWind'].map((n) =>
        g.getAttribute(n),
      );
      for (let i = 0; i < parts[0].count; i++)
        for (const a of parts)
          for (let c = 0; c < a.itemSize; c++) verts.push(a.getComponent(i, c));
      const w0 = woodRows.count;
      const wn = rings(g, base, woodRows);
      const c0 = leafRows.count;
      const cn = v.spriteCount ? cards(v.quads, leafRows) : 0;
      of.set(
        [
          ...[w0, wn, c0, cn],
          ...[
            Math.max(0, styles.indexOf(v.def.foliage.leaf as LeafStyle)),
            barks.indexOf(barkKind(v.def)),
          ],
        ],
        v.id * 8,
      );
    }
    const keep = <A extends BufferAttribute>(a: A): A => {
      this.buffers.push(a);
      return a;
    };
    const buf = (d: number[], size: number) =>
      keep(new StorageBufferAttribute(new Float32Array(d), size));
    const cardsB = storage(buf(leafRows.data, 4), 'vec4').toReadOnly() as N;
    const ringsB = storage(buf(woodRows.data, 4), 'vec4').toReadOnly() as N;
    const vertsB = storage(buf(verts, 1), 'float').toReadOnly() as N;
    const ofB = storage(
      keep(new StorageBufferAttribute(of, 4)),
      'uvec4',
    ).toReadOnly() as N;

    const starts: number[] = [];
    let at = 0;
    for (let s = 0; s < slots; s++) {
      starts.push(at);
      at += s < styles.length ? LEAF_ROOM : WOOD_ROOM;
    }
    const listA = keep(new StorageBufferAttribute(new Uint32Array(at * 2), 2));
    const list = storage(listA, 'uvec2') as N;
    const listIn = storage(listA, 'uvec2').toReadOnly() as N;
    this.args = keep(
      new IndirectStorageBufferAttribute(new Uint32Array(slots * 5), 1),
    );
    const args = storage(this.args, 'uint').toAtomic() as N;
    const info = new Uint32Array(slots * 2);
    for (let s = 0; s < slots; s++)
      info.set(
        [
          s < styles.length
            ? 6
            : trianglesOf(SIDES[(s - styles.length) % SIDES.length]) * 3,
          starts[s],
        ],
        s * 2,
      );
    const infoB = storage(
      keep(new StorageBufferAttribute(info, 2)),
      'uvec2',
    ).toReadOnly() as N;

    const runs = [0, 1].map(
      () =>
        storage(
          keep(new StorageBufferAttribute(new Uint32Array(RUNS * 4), 4)),
          'uvec4',
        ) as N,
    );
    this.runArgs = [0, 1].map(() =>
      keep(new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1)),
    );
    const runArgs = this.runArgs.map((a) => storage(a, 'uint').toAtomic() as N);

    const reset = Fn(() => {
      const o: N = instanceIndex.mul(5).toVar();
      const d: N = infoB.element(instanceIndex).toVar();
      atomicStore(args.element(o), d.x);
      atomicStore(args.element(o.add(1)), uint(0));
      atomicStore(args.element(o.add(2)), uint(0));
      atomicStore(args.element(o.add(3)), uint(0));
      atomicStore(args.element(o.add(4)), d.y);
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
    this.last = Fn(() => {
      atomicMin(
        args.element(instanceIndex.mul(5).add(1)),
        instanceIndex
          .lessThan(uint(styles.length))
          .select(uint(LEAF_ROOM), uint(WOOD_ROOM)),
      );
    })().compute(slots) as unknown as ComputeNode;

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

    const each = (k: number, body: (r: N, unit: N, t0: N, q: N) => void) =>
      Fn(() => {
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
      })().computeKernel([RUN]);
    const put = (slot: N, room: number, r: N, unit: N): void => {
      const n: N = (
        atomicAdd(args.element(slot.mul(5).add(1)), uint(1)) as N
      ).toVar();
      If(n.lessThan(uint(room)), () => {
        list.element(infoB.element(slot).y.add(n)).assign(uvec2(r.x, unit));
      });
    };
    this.wood = each(0, (r, unit, t0, q) => {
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
            WOOD_ROOM,
            r,
            unit,
          );
        },
      );
    }) as unknown as ComputeNode;
    this.leaf = each(1, (r, unit, t0, q) => {
      const a: N = cardsB.element(unit.mul(CARD_ROWS)).toVar();
      const rank: N = cardsB.element(unit.mul(CARD_ROWS).add(1)).w;
      const p: N = t0.xyz.add(turn(q, a.xyz.mul(t0.w))).toVar();
      const dist: N = p.sub(cam).length().max(0.3).toVar();
      const keep: N = pieceKeep(
        b.stateIn.element(r.x.bitAnd(uint(0xffffff))).z,
        dist,
      ).toVar();
      const reach: N = a.w
        .mul(t0.w)
        .mul(max(keep, 1e-3).inverseSqrt())
        .mul(0.75)
        .add(0.3);
      If(main.inside(p, reach).and(rank.lessThan(keep.mul(1.08))), () => {
        put(ofB.element(r.w.mul(2).add(1)).x.toVar(), LEAF_ROOM, r, unit);
      });
    }) as unknown as ComputeNode;
    this.first = [
      reset,
      resetRuns,
      expand,
      fitRuns,
    ] as unknown as ComputeNode[];

    // --- what draws them
    const blank = (n: number, index: number[]): BufferGeometry => {
      const g = new BufferGeometry();
      for (const [k, s] of [
        ['position', 3],
        ['normal', 3],
        ['uv', 2],
      ] as const)
        g.setAttribute(k, new BufferAttribute(new Float32Array(n * s), s));
      g.setIndex(index);
      return g;
    };
    const add = (
      name: string,
      slot: number,
      g: BufferGeometry,
      m: Material,
      part: TreePart,
      depth = false,
    ): void => {
      g.setIndirect(this.args, slot * 20);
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
    const card: Shape = () => {
      const row: N = entry().y.mul(uint(CARD_ROWS)).toVar();
      const get = (i: number): N => cardsB.element(row.add(uint(i))).toVar();
      const [a, n, c, w, h, k, u] = [0, 1, 2, 3, 4, 5, 6].map(get);
      const right: N = vertexIndex.equal(1).or(vertexIndex.equal(2));
      const top: N = vertexIndex.greaterThanEqual(2);
      const x: N = right.select(k.z, k.x);
      const y: N = top.select(k.w, k.y);
      return {
        position: a.xyz,
        normal: n.xyz,
        color: c.xyz,
        wind: w,
        rank: n.w,
        // (the WebGL sprites' packing: corner x CORNER_BITS + corner, over the flags)
        sprite: vec4(x.mul(CORNER_BITS).add(y).mul(16).add(c.w), h.x, a.w, h.y),
        uv: uvOf(right.select(u.z, u.x), top.select(u.w, u.y)),
        pieces: true,
      };
    };
    /** A ring drawn with `drawn` sides. */
    const ring =
      (drawn: number): Shape =>
      () => {
        const e: N = entry();
        const row: N = e.y.mul(uint(RING_ROWS)).toVar();
        const mid: N = ringsB.element(row).xyz;
        const c: N = ringsB.element(row.add(uint(1))).toVar();
        const tree: N = e.x.bitAnd(uint(0xffffff)).mul(TREE_ROWS);
        const t0: N = treesB.element(tree).toVar();
        const q: N = treesB.element(tree.add(1)).toVar();
        const toCam: N = cam.sub(t0.xyz.add(turn(q, mid.mul(t0.w)))).toVar();
        // Metres of the tree a tube WIDE pixels across has from its middle to its side.
        const least: N = toCam
          .length()
          .mul(WIDE / 2)
          .div(treePx.mul(this.height).mul(t0.w))
          .toVar();
        const own: N = uint(c.w).toVar();
        const strip = drawn === 2;
        // The ring's other end (a strip has two corners at each), and which of its own corners this one is.
        const end: N = vertexIndex.greaterThan(uint(strip ? 1 : drawn)).toVar();
        const k: N = strip
          ? uint(0)
          : vertexIndex
              .sub(end.select(uint(drawn + 1), uint(0)))
              .mul(own)
              .div(uint(drawn));
        const v: N = uint(c.x)
          .add(end.select(own.add(uint(1)), uint(0)))
          .add(k)
          .mul(uint(WOOD_FLOATS))
          .toVar();
        const f = (i: number): N => vertsB.element(v.add(uint(i)));
        const shape = (position: N, normal: N): Vertex => ({
          position: position.toVar(),
          normal,
          uv: uvOf(f(6), f(7)),
          color: vec3(f(8), f(9), f(10)).toVar(),
          wind: vec4(f(11), f(12), f(13), f(14)).toVar(),
          pieces: true,
        });
        if (strip) {
          const a: N = ringsB.element(row.add(uint(2))).toVar();
          const b: N = ringsB.element(row.add(uint(3))).toVar();
          const here: N = end.select(b, a).toVar();
          const look: N = normalize(unturn(q, toCam)).toVar();
          const side: N = normalize(
            cross(b.xyz.sub(a.xyz), look).add(vec3(1e-6, 0, 0)),
          )
            .mul(vertexIndex.bitAnd(uint(1)).equal(uint(1)).select(1, -1))
            .toVar();
          // (lit as if round: its edges face away to the sides)
          const normal: N = normalize(look.add(side)).toVar();
          return shape(here.xyz.add(side.mul(max(here.w, least))), normal);
        }
        const normal: N = vec3(f(3), f(4), f(5)).toVar();
        return shape(
          vec3(f(0), f(1), f(2)).add(normal.mul(max(least.sub(c.y), 0))),
          normal,
        );
      };
    styles.forEach((style, s) => {
      this.slots.push({ name: `leaves ${style}`, leaf: true, triangles: 2 });
      const quad = () => blank(4, [0, 1, 2, 0, 2, 3]);
      add(
        `${style} depth`,
        s,
        quad(),
        leafDepthNode(source, style, card),
        'near',
        true,
      );
      add(style, s, quad(), leafNode(source, style, true, card), 'near');
    });
    barks.forEach((kind, k) =>
      SIDES.forEach((sides, j) => {
        this.slots.push({
          name: `bark ${kind} ${sides}`,
          leaf: false,
          triangles: trianglesOf(sides),
        });
        const index = sides === 2 ? [0, 1, 2, 1, 3, 2] : [];
        for (let i = 0; i < sides && sides > 2; i++) {
          const o = i + sides + 1;
          index.push(i, i + 1, o, i + 1, o + 1, o);
        }
        add(
          `${kind} ${sides}`,
          styles.length + k * SIDES.length + j,
          blank(sides === 2 ? 4 : 2 * (sides + 1), index),
          woodNode(source, kind, ring(sides)),
          'lod0',
        );
      }),
    );
  }

  /** After the forest's own pass, before the frame. */
  run(renderer: WebGPURenderer): void {
    this.height.value = renderer.getDrawingBufferSize(this.size).y;
    void renderer.compute(this.first);
    void renderer.compute(this.wood, this.runArgs[0] as never);
    void renderer.compute(this.leaf, this.runArgs[1] as never);
    void renderer.compute(this.last);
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
    for (const c of [...this.first, this.wood, this.leaf, this.last])
      c.dispose();
    for (const a of this.buffers) (a as StorageBufferAttribute).dispose();
  }
}

const uvOf = (x: N, y: N): N => vec2(x, y).toVar();
