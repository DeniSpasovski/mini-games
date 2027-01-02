import {
  BufferGeometry,
  type Material,
  Mesh,
  type PerspectiveCamera,
  type Texture,
  Vector2,
  type Vector4,
  type WebGLRenderer,
} from 'three';
import {
  IndirectStorageBufferAttribute,
  StorageBufferAttribute,
  type ComputeNode,
  type WebGPURenderer,
} from 'three/webgpu';
import {
  atomicAdd,
  atomicLoad,
  atomicStore,
  float,
  floor,
  Fn,
  If,
  instanceIndex,
  int,
  ivec2,
  mix,
  Return,
  smoothstep,
  storage,
  uint,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { mapOf, uniformOf } from '../../engine/gpu/world';
import { impostorQuad } from '../draw';
import type { TreeLibrary } from '../load';
import { treeUniforms } from '../materials';
import { CullView, type N } from './cull';
import { shapeRows } from './forest';
import { FAR_ORDER, SHAPE_ROWS, TREE_ROWS } from './layout';
import { forestEdge, impostorNode, treeRows, type Source } from './materials';

/** What world/far-forest.ts lets the far trees grow by. */
export interface FarTreesData {
  /** The canopy map: R crown top, G far cover, B ground, A the scatter's cover (heights over `base`). */
  shape: { value: Texture };
  /** The crowns' colour, and in A the variant slot + 1. */
  tint: { value: Texture };
  /** Corner and 1 / size of the map on the ground. */
  map: { value: Vector4 };
  base: { value: number };
  /** From / to (m from the camera). */
  near: { value: number };
  reach: number;
  /** The share of `reach` past which they dissolve. */
  end: number;
  /** Side of a cell (m): one tree at most. */
  cell: number;
  /** A tree grows with chance cover x fill. */
  fill: number;
  /** Over this many m the scatter's cover turns into the far one. */
  ramp: number;
  /** Share of a tree's height the map's crown tops are at. */
  top: number;
  /** Per variant slot: how far its trees' hues spread. */
  spreads: number[];
}

/** Trees in view at most (6 km² of closed forest): past it, which ones are left out changes from frame to frame. */
const ROOM = 160 * 1024;

/** `ftHash` of world/far-forest.ts: the same trees stand with either renderer. */
const rand = (c: N, k: number): N => {
  const h: N = uint(c.x)
    .mul(uint(0x8da6b343))
    .bitXor(uint(c.y).mul(uint(0xd8163841)))
    .bitXor(uint(Math.imul(k, 0xcb1ab31f) >>> 0))
    .toVar();
  h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x2c1b3c6d)));
  h.assign(h.bitXor(h.shiftRight(uint(12))).mul(uint(0x297a2d39)));
  h.assign(h.bitXor(h.shiftRight(uint(15))));
  return float(h.shiftRight(uint(8))).div(16777216);
};

/**
 * The far trees of world/far-forest.ts with WebGPU: a compute pass walks the cells round the camera, grows the trees of
 * the canopy map and lists the ones in view; one indirect draw shows them as impostors.
 */
export class GpuFarTrees {
  readonly mesh: Mesh;
  private readonly depth: Mesh;
  private readonly passes: ComputeNode[];
  private readonly buffers: StorageBufferAttribute[];
  private readonly view = new CullView();
  /** Cells along a side of the square walked, and the cell it starts at. */
  private readonly side: number;
  private readonly corner = uniform(new Vector2(), 'ivec2');

  constructor(
    library: TreeLibrary,
    private readonly d: FarTreesData,
  ) {
    const imp = library.impostors!;
    const list = new StorageBufferAttribute(
      new Float32Array(ROOM * TREE_ROWS * 4),
      4,
    );
    const args = new IndirectStorageBufferAttribute(
      new Uint32Array([6, 0, 0, 0, 0]),
      5,
    );
    const spreadList = new StorageBufferAttribute(
      new Float32Array(d.spreads),
      1,
    );
    const shapeList = shapeRows(library);
    this.buffers = [list, args, spreadList, shapeList];
    const spreads = storage(spreadList, 'float').toReadOnly() as N;
    const shapes = storage(shapeList, 'vec4').toReadOnly() as N;
    const out = storage(list, 'vec4') as N;
    const count = storage(args, 'uint').toAtomic() as N;
    const side = (this.side = Math.ceil((2 * d.reach) / d.cell) + 1);
    const cam: N = uniform(treeUniforms.tlCam.value);
    const near: N = uniformOf(d.near, 'float');
    const map: N = uniformOf(d.map, 'vec4');
    const base: N = uniformOf(d.base, 'float');
    const shapeMap: N = mapOf(d.shape);
    const tintMap: N = mapOf(d.tint);
    const corner = this.corner as N;

    const reset = Fn(() => {
      atomicStore(count.element(uint(1)), uint(0));
    })().compute(1);
    const walk = Fn(() => {
      const n: N = int(instanceIndex);
      const c: N = corner
        .add(ivec2(n.mod(int(side)), n.div(int(side))))
        .toVar();
      const xz: N = vec2(c)
        .add(0.15)
        .add(vec2(rand(c, 0), rand(c, 1)).mul(0.7))
        .mul(d.cell)
        .toVar();
      const away: N = xz.sub(cam.xz).length().toVar();
      const uv: N = xz.sub(map.xy).mul(map.zw).toVar();
      const inside: N = uv.x
        .greaterThanEqual(0)
        .and(uv.y.greaterThanEqual(0))
        .and(uv.x.lessThan(1))
        .and(uv.y.lessThan(1));
      If(
        away
          .lessThanEqual(near)
          .or(away.greaterThanEqual(d.reach))
          .or(inside.not()),
        () => {
          Return();
        },
      );
      const shape: N = shapeMap.sample(uv).level(float(0)).toVar();
      const h: N = shape.r
        .sub(shape.b)
        .div(d.top)
        .mul(rand(c, 3).mul(0.3).add(0.85))
        .toVar();
      const cover: N = mix(
        shape.a,
        shape.g,
        smoothstep(near, near.add(d.ramp), away),
      );
      If(
        h.lessThanEqual(2).or(rand(c, 2).greaterThanEqual(cover.mul(d.fill))),
        () => {
          Return();
        },
      );
      const ground: N = base.add(shape.b).toVar();
      const centre: N = vec3(xz.x, ground.add(h.mul(0.5)), xz.y);
      If(this.view.inside(centre, h).not(), () => {
        Return();
      });
      const size: N = vec2(tintMap.size(int(0)));
      const slot: N = int(
        floor(
          tintMap
            .load(ivec2(uv.mul(size)))
            .a.mul(255)
            .add(0.5),
        ),
      )
        .sub(int(1))
        .toVar();
      If(slot.lessThan(int(0)), () => {
        Return();
      });
      const k: N = (atomicAdd(count.element(uint(1)), uint(1)) as N).toVar();
      If(k.greaterThanEqual(uint(ROOM)), () => {
        Return();
      });
      const at: N = k.mul(TREE_ROWS).toVar();
      const turn: N = rand(c, 4).mul(Math.PI).toVar();
      const tall: N = shapes.element(slot.mul(int(SHAPE_ROWS))).w;
      out.element(at).assign(vec4(xz.x, ground, xz.y, h.div(tall)));
      out.element(at.add(1)).assign(vec4(0, turn.sin(), 0, turn.cos()));
      out
        .element(at.add(2))
        .assign(
          vec4(
            rand(c, 5).sub(0.5).mul(0.06).mul(spreads.element(slot)),
            rand(c, 6).mul(0.26).add(0.86),
            rand(c, 7).mul(6.2832),
            float(slot.mul(int(4))),
          ),
        );
    })().compute(side * side);
    const cap = Fn(() => {
      const n: N = count.element(uint(1));
      atomicStore(n, (atomicLoad(n) as N).min(uint(ROOM)));
    })().compute(1);
    this.passes = [reset, walk, cap] as unknown as ComputeNode[];

    const read = storage(list, 'vec4').toReadOnly() as N;
    const eye: N = uniformOf(treeUniforms.tlCam, 'vec3');
    const source: Source = () => {
      const t = treeRows(read, shapes, instanceIndex);
      const away: N = t.origin.xz.sub(eye.xz).length();
      return {
        ...t,
        // The other side of the trees' own dither: in where those dissolve out.
        range: vec2(
          forestEdge(t.origin),
          float(1).sub(smoothstep(d.reach * d.end, d.reach, away)),
        ),
        keep: float(1),
        gust: float(0),
        debug: vec2(2, 1),
      };
    };
    const quad = impostorQuad();
    const g = new BufferGeometry();
    for (const [name, a] of Object.entries(quad.attributes))
      g.setAttribute(name, a);
    g.setIndex(quad.index);
    g.setIndirect(args);
    this.mesh = new Mesh(g, impostorNode(source, imp.atlas, true, 'lit'));
    this.depth = new Mesh(g, impostorNode(source, imp.atlas, true, 'depth'));
    this.depth.name = 'far trees depth';
    this.depth.frustumCulled = false;
    this.depth.matrixAutoUpdate = false;
    // (after the forest's: its trees hide most of these)
    this.depth.renderOrder = FAR_ORDER + 1;
    this.mesh.renderOrder = FAR_ORDER + 2;
    this.mesh.add(this.depth);
    this.mesh.name = 'far trees';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }

  /** Lists the trees `camera` sees (after the forest's own `place`: they share the camera's place). */
  place(renderer: WebGLRenderer, camera: PerspectiveCamera): void {
    camera.updateWorldMatrix(true, false);
    this.view.set(camera);
    const p = treeUniforms.tlCam.value;
    const { cell } = this.d;
    this.corner.value
      .set(Math.floor(p.x / cell), Math.floor(p.z / cell))
      .subScalar(this.side >> 1);
    void (renderer as unknown as WebGPURenderer).compute(this.passes);
  }

  dispose(): void {
    for (const p of this.passes) p.dispose();
    for (const a of this.buffers) a.dispose();
    this.mesh.geometry.dispose();
    for (const m of [this.mesh, this.depth]) (m.material as Material).dispose();
  }
}
