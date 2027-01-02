import {
  BufferAttribute,
  Frustum,
  Group,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import {
  IndirectStorageBufferAttribute,
  StorageBufferAttribute,
  type ComputeNode,
  type NodeMaterial,
  type WebGPURenderer,
} from 'three/webgpu';
import {
  abs,
  atomicAdd,
  atomicLoad,
  atomicStore,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  cos,
  cross,
  distance,
  dot,
  exp2,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  instanceIndex,
  int,
  length,
  log2,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  positionWorld,
  sin,
  smoothstep,
  sqrt,
  step,
  storage,
  uint,
  uniform,
  uniformArray,
  uvec2,
  ivec2,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { after } from '../../../../shared/gpu/hooks';
import type { PlantLook } from '../../world/shader-plants';
import {
  lampHooks,
  plantLamp,
  standLight,
  standLights,
  type StandLight,
} from './lights';
import { noise, patchAt, toneAt } from './sward';
import { coordinatesOf, gpuMaterial } from './switch';
import { four } from './turf';
import {
  mapOf,
  sunMost,
  uniformOf,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

/**
 * Tall grass, wheat, reeds and cattails (WebGPU): a stem a cell, everything about it a hash of its world cell. Once a
 * frame compute passes walk the cells round the camera, read what grows there and the drawn ground's height
 * (world/shader-plants.ts) and list the stems in view; two indirect draws show them, each blade a ribbon that faces the
 * camera. Nothing is rebuilt while driving, and the processor only starts the passes.
 */

/** The plants' colours here against the GLSL's: stems are round and shade each other, so the same ones turn out darker. */
export const CROP_LIGHT = vec3(1.25, 1.32, 1.55);
const GREEN_LIGHT = vec3(1.75, 1.48, 1.85);

/** Side (m) of a stem's cell near the camera; a map's mix may have finer ones (`uPlFine`). */
const CELL = 0.058;
/**
 * Every stem is drawn up to half of `STEP_AT` m, one in 4 of them at `STEP_AT`, one in 16 at twice that and so on, each time
 * wider. They go one by one all the way: within a short strip of it a bank visibly filled up in steps as the car came.
 */
const STEP_AT = 24;
const LEVELS = 4;
/** The leaves of a tuft against its seed stalks: their height, how far they fall open, how broad they are. */
const LEAF_HIGH = 0.78;
const LEAF_OPEN = 1.5;
const LEAF_WIDE = 1.35;
/** Blades from one foot: the stem of a cell and leaves beside it (wheat: a dry leaf and a second stem). */
const BLADES = 3;
/**
 * Ripe wheat (m; winter wheat stands 0.8 - 1 m with 400 - 600 ears to the m2): half a stem's width, half an ear's, how far
 * and how low a ripe ear nods, how long the dry leaves are. The ear starts at `EAR` of the stem's height, its bristles
 * go on from `AWNS` to a point.
 */
const WHEAT = { stem: 0.0021, ear: 0.0068, nod: 0.085, sink: 0.04, leaf: 0.27 };
const EAR = 0.86;
/**
 * Reeds and cattails (m): half the width of a stem and of a reed's leaf, how long its leaves are, half the width of its loose
 * plume and of the tassel that hangs beside it, that one's length, half a cattail's leaf (a strap from the foot), brown
 * spike and the thin pale one over it. Not every stalk is in flower.
 */
const REED = {
  stem: 0.004,
  leaf: 0.011,
  long: 0.42,
  plume: 0.011,
  tassel: 0.0085,
  hang: 0.17,
  strap: 0.0085,
  spike: 0.013,
  tip: 0.0045,
  plumed: 0.45,
  spiked: 0.4,
};
/** Share of the cells of a field with a plant: two ears each, some 420 to the m2. */
const WHEAT_STANDS = 0.7;
/** Share of the cells of a reed bed with a stalk. */
const REED_STANDS = 0.3;
/** Wheat plants lose their leaf and second stem between these (m), each at its own: there one stem is as wide as a pixel. */
const WHEAT_ALONE = [12, 24];
/** The same for the leaves of reeds and cattails, which are broader. */
const REED_ALONE = [18, 34];
/** Where a reed's plume begins (0..1 of its height). */
const PLUME = 0.8;
const AWNS = 0.955;
/** Grains one above the other on each side of an ear. */
const GRAINS = 8;
/** Roots stand this deep in the drawn ground (m), which hides their ends: no foot shows over it. */
const ROOT = 0.03;
/** Stems the two lists hold: near, and all further ones. */
const ROOM = [130_000, 160_000];
/**
 * A dry stand's nodding oats (m): half the width of a spikelet, how long the thread it hangs by is with it, how far and
 * how low the head nods. A dead stalk stands `DEAD_HIGH` times the others' height.
 */
const OAT = { spikelet: 0.0046, hang: 0.11, nod: 0.11, sink: 0.07 };
const DEAD_HIGH = 1.32;
/** Vec4s of a listed stem. */
const SIZE = 4;

/** Heights (0..1) of a stem's rows of vertices, near the camera and further out: close together where heads are. */
const STEM_ROWS = [
  [0, 0.3, 0.55, 0.72, 0.8, 0.86, 0.91, 0.955, 1],
  [0, 0.5, 0.78, 0.89, 1],
];
const LEAF_ROWS = [
  [0, 0.35, 0.7, 1],
  [0, 0.5, 1],
];

/** The bits of a cell's two numbers, well mixed. */
const mixed = (cell: V2) => {
  const c = uvec2(ivec2(cell));
  const n = c.x
    .mul(uint(0x9e3779b1))
    .bitXor(c.y.mul(uint(0x85ebca77)))
    .toVar();
  n.bitXorAssign(n.shiftRight(uint(15)));
  n.mulAssign(uint(0x2c1b3c6d));
  return n;
};
/**
 * Which of a cell's 2 x 2 halves has the stem that is left when the cells double with the distance: every stem further out is
 * one of those near the camera, in its own place.
 */
const heir = (cell: V2): V2 => {
  const n = mixed(cell);
  return vec2(
    float(n.shiftRight(uint(30))).mod(2),
    float(n.shiftRight(uint(31))),
  ) as unknown as V2;
};
/** 0..1, a number of the cell's own. */
const lot = (cell: V2): F =>
  float(mixed(cell).shiftRight(uint(16)).bitAnd(uint(1023))).div(
    1023,
  ) as unknown as F;
/** 0..1 and back over each whole step: how a stem's width comes and goes along it. */
const wave = (x: F): F => abs(fract(x).mul(2).sub(1)) as unknown as F;

/** Three numbers of 0..1 in one float, 255 steps each. */
const packed3 = (a: F, b: F, c: F): F =>
  floor(
    clamp(vec3(a, b, c), 0, 1)
      .mul(255)
      .add(0.5),
  ).dot(vec3(1, 256, 65536)) as unknown as F;
const unpacked3 = (x: F): V3 =>
  vec3(x.mod(256), floor(x.div(256)).mod(256), floor(x.div(65536))).div(
    255,
  ) as unknown as V3;

const KIND = { grass: 0, wheat: 1, reed: 2 };
/** The ground's slope is packed beside the kind: this many steps each way, up to this slope. */
const SLOPE = { steps: 32, most: 1.6 };

/** A stem's own numbers, by its cell in the finest layout: the same for the pass that lists it and the one that draws it. */
function numbers(stem: V2, one: number) {
  const r2 = (four(stem.add(4801) as unknown as V2) as unknown as V4).toVar();
  // (the lower bits of the same numbers)
  const r = fract(r2.mul(255.996)).toVar();
  // Kinds stand together in clumps about a metre wide, their borders frayed: each with its own height and plant.
  const clump = (
    four(
      floor(stem.mul(one).add(r2.yz.sub(0.5).mul(0.6)).div(0.95)).add(
        3571,
      ) as unknown as V2,
    ) as unknown as V4
  ).toVar();
  return { r, r2, clump };
}

export interface BladeData {
  stems: { element(i: unknown): unknown };
  look: PlantLook;
  one: number;
}

export class PlantBlades {
  readonly group = new Group();
  private readonly passes: ComputeNode[] = [];
  private readonly eye = uniform(new Vector3());
  /** The way the camera looks over the ground (0, 0: down on it). */
  private readonly ahead = uniform(new Vector2());
  /** A pixel's width a metre away. */
  private readonly pixel = uniform(0.001);
  private readonly base = uniform(0);
  private readonly cropH = uniform(1);
  private readonly reedH = uniform(1.5);
  private readonly share = uniform(new Vector2());
  private readonly mix = uniform(new Vector4());
  private readonly planes = Array.from({ length: 6 }, () => new Vector4());
  private readonly planesU = uniformArray(this.planes, 'vec4');
  private readonly frustum = new Frustum();
  private readonly view = new Matrix4();
  private readonly size = new Vector2();
  private readonly one: number;
  /** Stems listed by the last pass, near and far (measurements). */
  readonly counts: StorageBufferAttribute;
  private readonly made: { dispose(): void }[] = [];

  constructor(private readonly look: PlantLook) {
    this.group.name = 'plant blades';
    this.one = look.uniforms.uPlFine.value * CELL;
    this.counts = new StorageBufferAttribute(new Uint32Array(2), 1);
    const count = storage(this.counts, 'uint').toAtomic();
    const lists = ROOM.map(
      (n) => new StorageBufferAttribute(new Float32Array(n * SIZE * 4), 4),
    );
    this.freed(this.counts, ...lists);
    this.passes.push(
      Fn(() => {
        atomicStore(count.element(uint(0)), uint(0));
        atomicStore(count.element(uint(1)), uint(0));
      })().compute(1),
    );
    for (let level = 0; level < LEVELS; level++) {
      const far = level ? 1 : 0;
      const out = storage(lists[far], 'vec4');
      this.passes.push(
        this.walk(level, (put) => {
          const k = atomicAdd(count.element(uint(far)), uint(1)).toVar();
          If(k.lessThan(uint(ROOM[far])), () => {
            const at = k.mul(uint(SIZE)).toVar();
            put.forEach((v, i) => {
              out.element(at.add(uint(i))).assign(v);
            });
          });
        }),
      );
    }
    ROOM.forEach((room, i) => {
      const geometry = bladeGeometry(STEM_ROWS[i], LEAF_ROWS[i]);
      const args = new IndirectStorageBufferAttribute(
        new Uint32Array([geometry.index!.count, 0, 0, 0, 0]),
        5,
      );
      geometry.setIndirect(args);
      this.freed(args);
      const argsOut = storage(args, 'uint');
      this.passes.push(
        Fn(() => {
          argsOut
            .element(uint(1))
            .assign(
              min(
                atomicLoad(count.element(uint(i))) as unknown as F,
                uint(room) as never,
              ),
            );
        })().compute(1),
      );
      const m = new MeshLambertMaterial({ color: 0xffffff });
      m.defines = { RALLY_GROUND: 1, RALLY_FOLIAGE: 0.12 };
      m.name = 'plant blades';
      gpuMaterial(m, 'plant blades', {
        stems: storage(lists[i], 'vec4').toReadOnly(),
        look,
        one: this.one,
      } satisfies BladeData);
      const mesh = new Mesh(geometry, m);
      mesh.name = 'plant blades';
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.made.push(geometry, m);
    });
    all.add(this);
  }

  /** Buffers three frees with neither a geometry nor a pass. */
  private freed(...buffers: unknown[]): void {
    this.made.push(...(buffers as { dispose(): void }[]));
  }

  /** The pass over the cells of one level: its stems in view onto the list. */
  private walk(level: number, add: (put: V4[]) => void): ComputeNode {
    const { one, look } = this;
    const step = 2 ** level;
    const size = one * step;
    const to = Math.min(STEP_AT * step, look.far);
    const from = level ? (STEP_AT * step) / 2 : 0;
    const last = level === LEVELS - 1;
    // (whole blocks of 8 x 8 cells go to the next level together: one that begins before `to` may end past it)
    const side = 2 * Math.ceil((to + size * 8) / size) + 2;
    // The fine heights near the camera, the coarse ones further out; the level both lie in goes from one to the other.
    const { plants, near, wide } = look.grids;
    const u = look.uniforms;
    const both = to > near.reach && from < near.reach;
    const read = (g: typeof near, map: typeof u.tPlants, p: V2, at = 0) =>
      mapOf(map)
        .sample(p.add(at).div(g.texels * g.texel))
        .level(float(0)) as unknown as V4;
    const height = (p: V2): V4 => {
      const fine = () => read(near, u.tPlGround, p, near.texel / 2);
      const coarse = () => read(wide, u.tPlGroundWide, p, wide.texel / 2);
      if (!both) return to > near.reach ? coarse() : fine();
      const over = smoothstep(
        near.reach - 14,
        near.reach - 2,
        length(p.sub(this.eye.xz)),
      );
      return mix(fine(), coarse(), over) as unknown as V4;
    };
    const ground = (p: V2): F => height(p).x.add(this.base) as unknown as F;
    /** How far the middle of the block of `n` x `n` cells round `cell` is. */
    const blockAway = (cell: V2, n: number): F =>
      length(
        floor(cell.div(n))
          .add(0.5)
          .mul(n * size)
          .sub(this.eye.xz),
      ) as unknown as F;
    return Fn(() => {
      const n = int(instanceIndex);
      const cell = floor(this.eye.xz.div(size))
        .sub(side >> 1)
        .add(vec2(n.mod(int(side)), n.div(int(side))))
        .toVar() as unknown as V2;
      const rel = cell.add(0.5).mul(size).sub(this.eye.xz);
      // (behind the camera; and what the levels before and after this one have)
      const mine = dot(rel, this.ahead)
        .greaterThan(-3)
        .and(
          last
            ? length(rel).lessThan(look.far)
            : blockAway(cell, 8).lessThan(STEP_AT * step),
        );
      If(
        level ? mine.and(blockAway(cell, 4).greaterThanEqual(from)) : mine,
        () => {
          const stem = cell.toVar() as unknown as V2;
          for (let k = 0; k < level; k++)
            (stem as unknown as { assign(v: unknown): void }).assign(
              stem.mul(2).add(heir(stem)),
            );
          const place = stem.add(0.5).mul(one).toVar() as unknown as V2;
          const m = read(plants, u.tPlants, place).toVar();
          If(max(max(m.x, m.y), m.z).greaterThan(0.01), () => {
            const y = ground(place).toVar();
            const away = distance(vec3(place.x, y, place.y), this.eye).toVar();
            // Grass grows in tufts: the stems of 4 x 4 cells share a height, and where it is thin whole tufts are missing.
            const tuft = (
              four(
                floor(stem.mul(0.25)).add(7919) as unknown as V2,
              ) as unknown as V4
            ).toVar();
            const { r, r2, clump } = numbers(stem, one);
            const sparse = (one / CELL) ** 2;
            // (a field's margin is thin and low: the map goes from none to full within a metre there)
            const crop = smoothstep(0.22, 0.9, m.y);
            const reed = r2.x.lessThan(m.z.mul(REED_STANDS * sparse)).toVar();
            const wheat = r2.x
              .lessThan(crop.mul(WHEAT_STANDS * sparse))
              .toVar();
            const left = float(1)
              .sub(
                wheat.select(
                  smoothstep(look.crop.fade, look.crop.far, away),
                  smoothstep(look.fade, look.far, away),
                ),
              )
              .toVar();
            const grass = tuft.x
              .lessThan(m.x.mul(1.9))
              // (a tuft is full, however few of them stand there)
              .and(r2.x.lessThan(m.x.mul(0.2).add(0.75)));
            /** How much of the way to the next level: the stems it leaves out go, each at a distance of its own. */
            const leaving = last
              ? float(0)
              : clamp(log2(away.div(STEP_AT)).add(1 - level), 0, 1).toVar();
            const stays = float(1).toVar();
            if (!last) {
              const parent = floor(cell.mul(0.5)).toVar() as unknown as V2;
              const at = lot(cell).mul(0.75).toVar();
              stays.assign(
                heir(parent)
                  .equal(cell.sub(parent.mul(2)))
                  .all()
                  .select(
                    1,
                    float(1).sub(smoothstep(at, at.add(0.25), leaving)),
                  ),
              );
            }
            If(
              reed
                .or(wheat)
                .or(grass)
                .and(left.greaterThan(0))
                .and(stays.greaterThan(0)),
              () => {
                const pick = (a: unknown, b: unknown, c: unknown) =>
                  reed.select(
                    a as F,
                    wheat.select(b as F, c as F),
                  ) as unknown as F;
                const seeding = r.x.lessThan(this.share.x);
                const forb = clump.x
                  .lessThan(this.mix.x)
                  .and(r2.w.lessThan(0.7));
                const leaf = seeding.not().and(forb.not()).toVar();
                const uneven = mix(1, clump.y.mul(0.75).add(0.5), this.mix.w);
                const full = pick(
                  this.reedH.mul(r.z.mul(0.42).add(0.7)),
                  this.cropH
                    .mul(r.z.mul(0.2).add(0.84))
                    .mul(smoothstep(0.1, 1, m.y).mul(0.24).add(0.76)),
                  m.w
                    .mul(2)
                    .mul(tuft.y.mul(0.35).add(r.z.mul(0.3)).add(0.5))
                    .mul(uneven)
                    .mul(leaf.select(LEAF_HIGH, 1)),
                ).toVar();
                // (it sinks into the ground on its way out)
                const high = full.mul(left).max(0.05).toVar();
                // How far the tip hangs over the root: a tuft falls apart to all sides, and each stem its own way.
                const lean = r2.yz
                  .sub(0.5)
                  .mul(pick(0.16, 0.05, 0.34))
                  .add(tuft.zw.sub(0.5).mul(pick(0.05, 0.02, 0.22)))
                  // (a bunch opens like a fountain from its middle)
                  .add(
                    fract(stem.add(0.5).mul(0.25))
                      .sub(0.5)
                      .mul(
                        pick(
                          0,
                          0,
                          this.mix.w.mul(leaf.select(LEAF_OPEN, 0.7) as F),
                        ),
                      ),
                  )
                  // (and a clump a little one way)
                  .add(clump.xz.sub(0.5).mul(0.16))
                  .toVar();
                const root = stem
                  .add(r.xy.mul(0.6).add(0.2))
                  .mul(one)
                  .sub(lean.mul(full).mul(0.5))
                  .toVar() as unknown as V2;
                const thin = exp2(float(level).add(leaving).mul(0.88)).mul(
                  0.006,
                );
                // (never thinner than about a pixel; short grass is fine grass)
                const thick = clamp(
                  away.mul(this.pixel).mul(0.75),
                  thin.mul(
                    pick(
                      REED.stem / 0.006,
                      WHEAT.stem / 0.006,
                      clamp(high.div(0.8), 0.45, 1) as never,
                    ),
                  ),
                  size * 0.3,
                ).mul(stays);
                const foot = ground(root).toVar();
                const middle = vec3(root.x, foot.add(high.mul(0.5)), root.y);
                const round = high.mul(0.9).add(0.1).toVar();
                const inside = float(1e9).toVar();
                for (let j = 0; j < 6; j++) {
                  const q = this.planesU.element(int(j)) as unknown as V4;
                  inside.assign(min(inside, dot(q.xyz, middle).add(q.w)));
                }
                If(inside.greaterThan(round.negate()), () => {
                  const slope = vec2(
                    ground(place.add(vec2(1, 0)) as unknown as V2).sub(
                      ground(place.sub(vec2(1, 0)) as unknown as V2),
                    ),
                    ground(place.add(vec2(0, 1)) as unknown as V2).sub(
                      ground(place.sub(vec2(0, 1)) as unknown as V2),
                    ),
                  ).mul(0.5);
                  const packed = floor(
                    clamp(slope.div(SLOPE.most), -1, 1)
                      .mul(0.5)
                      .add(0.5)
                      .mul(SLOPE.steps - 1)
                      .add(0.5),
                  );
                  const kind = reed.select(
                    KIND.reed,
                    wheat.select(KIND.wheat, KIND.grass),
                  );
                  // The world's light, once a stem: all of it changes over metres.
                  const light = standLight(
                    middle as unknown as V3,
                    normalize(
                      vec3(slope.x.negate(), 1, slope.y.negate()),
                    ) as unknown as V3,
                  );
                  add([
                    vec4(root.x, foot.sub(ROOT), root.y, high) as unknown as V4,
                    vec4(
                      lean.mul(high),
                      thick,
                      float(kind)
                        .add(packed.x.mul(4))
                        .add(packed.y.mul(4 * SLOPE.steps)),
                    ) as unknown as V4,
                    vec4(
                      stem,
                      packed3(
                        wheat.select(m.y, m.x) as unknown as F,
                        light.dark,
                        light.open,
                      ),
                      packed3(
                        light.sun.div(sunMost()) as unknown as F,
                        light.far,
                        float(0) as unknown as F,
                      ),
                    ) as unknown as V4,
                    vec4(light.sky, 0) as unknown as V4,
                  ]);
                });
              },
            );
          });
        },
      );
    })().compute(side * side);
  }

  /** Lists the stems `camera` sees, right before the frame is drawn. */
  place(r: WebGPURenderer, camera: PerspectiveCamera): void {
    camera.updateMatrixWorld();
    this.view.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    this.eye.value.setFromMatrixPosition(camera.matrixWorld);
    const e = camera.matrixWorld.elements;
    this.ahead.value.set(-e[8], -e[10]);
    // (a view down on the ground, or straight up, sees some of what lies behind it)
    if (this.ahead.value.length() < 0.8) this.ahead.value.set(0, 0);
    this.frustum.setFromProjectionMatrix(this.view, coordinatesOf(r as never));
    this.frustum.planes.forEach((q, i) =>
      this.planes[i].set(q.normal.x, q.normal.y, q.normal.z, q.constant),
    );
    const target = r.getRenderTarget();
    const h = target
      ? target.viewport.w
      : r.getDrawingBufferSize(this.size as never).y;
    this.pixel.value =
      2 / (camera.projectionMatrix.elements[5] * Math.max(1, h));
    const u = this.look.uniforms;
    this.base.value = u.uPlBase.value;
    this.cropH.value = u.uPlCropH.value;
    this.reedH.value = u.uPlReedH.value;
    this.share.value.copy(u.uPlShare.value);
    this.mix.value.copy(u.uPlMix.value);
    void r.compute(this.passes);
  }

  /** The plants of the world whose picture is `scene`. */
  static of(scene: Scene): PlantBlades | undefined {
    for (const s of all) {
      let o: Object3D = s.group;
      while (o.parent) o = o.parent;
      if (o === scene) return s;
    }
    return undefined;
  }

  dispose(): void {
    all.delete(this);
    this.group.removeFromParent();
    for (const m of this.made) m.dispose();
    for (const p of this.passes) p.dispose();
  }
}
const all = new Set<PlantBlades>();

/** Ribbons: x the side (-1, 1; 0 at a tip), y the height (0..1), z which blade (0: the stem of the cell). */
function bladeGeometry(
  stem: number[],
  leaf: number[],
): InstancedBufferGeometry {
  const at: number[] = [];
  const index: number[] = [];
  for (let b = 0; b < BLADES; b++) {
    const rows = b ? leaf : stem;
    const from = at.length / 3;
    rows.forEach((s, i) => {
      const n = from + i * 2;
      if (s === 1) {
        at.push(0, 1, b);
        index.push(n - 2, n - 1, n);
        return;
      }
      at.push(-1, s, b, 1, s, b);
      if (i) index.push(n - 2, n - 1, n, n, n - 1, n + 1);
    });
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute(
    'normal',
    new BufferAttribute(new Float32Array(at.map((_, i) => +(i % 3 === 1))), 3),
  );
  g.setIndex(index);
  g.instanceCount = 1;
  return g;
}

/** Colour, and how far to the side of its blade a point is (-1..1). */
const shown = varyingProperty('vec4', 'vBlade');
/** How far up the ear of wheat (0..1, over 1 in its bristles) or a reed's plume (from 2), under 0 on everything else. */
const eared = varyingProperty('float', 'vBladeEar');
/** The world's light on the stem (`standLight`): sun, far and dark; the sky's glow, then `open`. */
const sunOf = varyingProperty('vec3', 'vBladeSun');
const skyOf = varyingProperty('vec4', 'vBladeSky');
/** The ground's normal: a stand is lit like the ground it hides. */
const upright = varyingProperty('vec3', 'vBladeUp');

/** The recipe of the blades' material: where a vertex of a listed stem is, and its colour. */
export function plantBlades(node: NodeMaterial, d: BladeData): void {
  const u = d.look.uniforms;
  const share = uniformOf(u.uPlShare, 'vec2');
  const species = uniformOf(u.uPlMix, 'vec4');
  const stand = uniformOf(u.uPlDry, 'vec2');
  const col = (k: keyof PlantLook['uniforms']) => uniformOf(u[k], 'vec3');
  /** A mixed meadow is olive, not the green of a lawn (dry grass has its own colour). */
  const tallGreen = col('uPlTall')
    .mul(GREEN_LIGHT)
    .mul(
      mix(vec3(1), vec3(1.16, 0.84, 0.95), d.one < CELL * 0.99 ? 0 : species.w),
    );
  const base = instanceIndex.mul(uint(SIZE));
  const at = (i: number) => d.stems.element(base.add(uint(i))) as unknown as V4;
  const n = node as unknown as {
    positionNode: unknown;
    normalNode: unknown;
    colorNode: unknown;
  };
  n.positionNode = Fn(() => {
    const a = at(0).toVar();
    const b = at(1).toVar();
    const c = at(2).toVar();
    const kept = unpacked3(c.z as unknown as F).toVar();
    sunOf.assign(vec3(unpacked3(c.w as unknown as F).xy, kept.y));
    skyOf.assign(vec4(at(3).xyz, kept.z));
    /** How thick the plants stand here. */
    const cover = kept.x;
    const side = positionGeometry.x;
    const s = positionGeometry.y.toVar();
    const blade = positionGeometry.z;
    const { r, r2, clump } = numbers(c.xy as unknown as V2, d.one);
    const packed = floor(b.w.add(0.5)).toVar();
    const kind = packed.mod(4).toVar();
    const reed = kind.greaterThan(1.5).toVar();
    const wheat = kind.equal(1).toVar();
    const beside = blade.greaterThan(0.5).toVar();
    const seeding = r.x.lessThan(share.x).and(beside.not()).toVar();
    const forb = clump.x
      .lessThan(species.x)
      .and(r2.w.lessThan(0.7))
      .and(beside.not())
      .toVar();
    const flower = clump.z
      .lessThan(species.y)
      .and(r.w.lessThan(0.45))
      .and(s.greaterThan(0.935));
    const spike = clump.w.lessThan(species.z);
    const cattail = reed.and(r.x.lessThan(share.y)).toVar();
    /** A stalk in flower: a reed's plume, a cattail's spike. The others end in a leaf. */
    const flowers = reed
      .and(beside.not())
      .and(
        r2.w.lessThan(cattail.select(REED.spiked, REED.plumed) as unknown as F),
      )
      .toVar();
    /** The side branch of a reed's plume, in place of a leaf. */
    const tassel = reed
      .and(cattail.not())
      .and(blade.equal(1))
      .and(r2.w.lessThan(REED.plumed))
      .toVar();
    // A leaf from the same foot, shorter, falling its own way.
    const own = fract(r.yzw.mul(blade.mul(7.31)).add(r2.xyz)).toVar();
    // (wheat: the dry leaf hangs from the stem itself, the second stem is a little lower)
    const dry = wheat.and(blade.equal(1)).toVar();
    // (green wheat in spring is half as high, and all leaves)
    const ripe = smoothstep(0.55, 0.8, uniformOf(u.uPlCropH, 'float')).toVar();
    const more = fract(own.z.mul(13.7)).toVar();
    // A dry stand (`uPlDry`): tall grass that nods as oats do, and last year's dead stalks among it.
    const grass = reed.or(wheat).not().toVar();
    const leafy = clump.x.lessThan(species.x).and(r2.w.lessThan(0.7));
    const oat = grass
      .and(r.x.lessThan(share.x))
      .and(leafy.not())
      .and(fract(r2.w.mul(7.13)).lessThan(stand.x))
      .toVar();
    const dead = grass
      .and(beside.not())
      .and(oat.not())
      .and(leafy.not())
      .and(fract(r2.w.mul(31.7).add(r.x.mul(5.9))).lessThan(stand.y))
      .toVar();
    /** A spikelet on its thread, in place of a leaf. */
    const spikelet = oat.and(beside).toVar();
    /** A leaf that hangs from the stem (of ripe wheat, of a reed), or an oat's spikelet. */
    const hangs = dry
      .or(reed.and(beside).and(cattail.not()))
      .or(spikelet)
      .toVar();
    const high = a.w
      .mul(
        beside.select(
          hangs.select(
            1,
            wheat.select(
              own.z.mul(0.2).add(0.76),
              cattail.select(
                own.z.mul(0.35).add(0.75),
                own.z.mul(0.4).add(0.5),
              ),
            ),
          ) as F,
          dead.select(DEAD_HIGH, 1),
        ) as F,
      )
      .toVar();
    const lean = b.xy
      .div(a.w)
      .add(
        own.xy
          .sub(0.5)
          .mul(
            hangs.select(
              0,
              wheat.select(0.3, cattail.select(0.42, 1.25)),
            ) as unknown as never,
          )
          .mul(beside.select(1, 0) as never),
      )
      // (a dry stand lies every way, none of it combed)
      .mul(
        grass
          .and(dead.not())
          .select(
            fract(r.x.mul(23.1)).mul(stand.x.min(1)).mul(1.5).add(1),
            1,
          ) as unknown as F,
      )
      .mul(high)
      .toVar();
    // Wind: the plants bend together (m sideways per m of height).
    const ph = ws.time
      .mul(ws.wind.w)
      .add(dot(a.xz, vec2(0.35, 0.27)))
      .toVar();
    const gust = sin(ws.time.mul(0.31).add(dot(a.xz, vec2(0.05, 0.03))))
      .mul(0.35)
      .add(0.65);
    const bend = vec2(
      sin(ph).add(sin(ph.mul(2.7).add(1.3)).mul(0.35)),
      cos(ph.mul(0.83).add(0.4)).mul(0.6),
    )
      .mul(ws.wind.z.mul(0.09))
      .mul(gust)
      .mul(high);
    // Wheat has its rows of vertices where the ear is: one right under it, where it starts all at once.
    If(wheat.and(dry.not()), () => {
      s.assign(
        beside.select(
          s
            .lessThan(0.6)
            .select(
              s.mul((EAR - 0.004) / 0.35).min(EAR + 0.02),
              s.lessThan(0.8).select(EAR + 0.025, s) as unknown as F,
            ),
          s
            .lessThan(0.75)
            .select(
              s.mul(1.11),
              s
                .lessThan(0.83)
                .select(
                  EAR - 0.004,
                  s.lessThan(0.88).select(EAR + 0.01, s),
                ) as unknown as F,
            ) as unknown as F,
        ) as unknown as F,
      );
    });
    // (and a cattail where its spike is)
    If(cattail.and(flowers), () => {
      s.assign(
        s
          .lessThan(0.76)
          .select(
            s.mul(1.104),
            s
              .lessThan(0.83)
              .select(
                0.805,
                s
                  .lessThan(0.88)
                  .select(0.895, s.lessThan(0.93).select(0.905, s)),
              ),
          ) as unknown as F,
      );
    });
    // (and most of a reed's in its plume)
    If(flowers.and(cattail.not()), () => {
      s.assign(
        s
          .lessThan(0.6)
          .select(s.mul(1.42), s.mul(0.625).add(0.375)) as unknown as F,
      );
    });
    // Bent: at half its height a stem has a quarter of its lean, not half.
    const over = lean.mul(s).add(bend).mul(s);
    const p = vec3(
      a.x.add(over.x),
      a.y.add(s.mul(high)),
      a.z.add(over.y),
    ).toVar();
    const slant = lean.mul(s).mul(2).add(bend).toVar();
    /** The way the blade runs at this point. */
    const run = vec3(slant.x, high, slant.y).toVar();
    If(wheat, () => {
      // Ripe ears nod, most of them the same way over a few metres; green ones stand up.
      const turn = noise(a.xz.div(6) as unknown as V2)
        .mul(2)
        .add(own.x.sub(0.5).mul(3.6))
        .toVar();
      const way = vec2(cos(turn), sin(turn)).toVar();
      const t = clamp(s.sub(0.8).div(0.2), 0, 1).toVar();
      const nods = ripe.mul(own.y.mul(1.1).add(0.25)).toVar();
      const far = nods.mul(WHEAT.nod);
      const low = nods.mul(nods).mul(WHEAT.sink);
      p.addAssign(
        vec3(way.x.mul(far), low.negate(), way.y.mul(far)).mul(t.mul(t)),
      );
      run.addAssign(
        vec3(way.x.mul(far), low.negate(), way.y.mul(far)).mul(t.mul(8)),
      );
    });
    /** Which way an oat's head nods, and how far the point `at` (0..1) up its stem has gone with it. */
    const nod = (at: F): V3 => {
      const turn = noise(a.xz.div(3) as unknown as V2)
        .mul(2)
        .add(r.y.mul(4));
      const t = clamp(at.sub(0.65).div(0.35), 0, 1);
      return vec3(
        cos(turn).mul(OAT.nod),
        -OAT.sink,
        sin(turn).mul(OAT.nod),
      ).mul(t.mul(t)) as unknown as V3;
    };
    If(oat.and(beside.not()), () => {
      p.addAssign(nod(s));
      run.addAssign(nod(s).mul(4));
    });
    // A plume hangs to one side, and so does the tip of a leaf.
    const turn = tassel.select(r2.x, own.x).mul(6.283).toVar();
    const far = tassel
      .select(r2.y, own.y)
      .mul(0.16)
      .add(cattail.select(0.05, 0.07))
      .toVar();
    const droop = vec3(cos(turn).mul(far), far.mul(-0.6), sin(turn).mul(far))
      .mul(cattail.and(flowers).select(0, 1) as unknown as F)
      .toVar();
    If(reed.and(hangs.not()), () => {
      const t = clamp(s.sub(0.6).div(0.4), 0, 1).toVar();
      p.addAssign(droop.mul(t.mul(t)));
      run.addAssign(droop.mul(t.mul(5)));
    });
    If(hangs, () => {
      // Out and up from its place on the stem, over, and down.
      const from = reed
        .select(
          tassel.select(own.z.mul(0.08).add(0.83), own.z.mul(0.55).add(0.28)),
          spikelet.select(own.z.mul(0.24).add(0.72), own.z.mul(0.42).add(0.3)),
        )
        .toVar() as unknown as F;
      const spin = own.x.mul(6.283).toVar();
      const long = own.y
        .mul(0.5)
        .add(0.7)
        .mul(
          reed.select(
            tassel.select(REED.hang, REED.long),
            spikelet.select(OAT.hang, WHEAT.leaf),
          ) as unknown as F,
        )
        .toVar();
      const falls = reed
        .select(
          more.mul(0.6).add(0.55),
          spikelet.select(more.mul(0.5).add(1.2), ripe.mul(0.7).add(0.45)),
        )
        .toVar() as unknown as F;
      const out = vec2(cos(spin), sin(spin)).toVar();
      const bow = lean.mul(from).add(bend).mul(from);
      p.assign(
        vec3(a.x.add(bow.x), a.y.add(from.mul(high)), a.z.add(bow.y)).add(
          vec3(
            out.x.mul(s).mul(0.75),
            s.mul(0.85).sub(s.mul(s).mul(falls)),
            out.y.mul(s).mul(0.75),
          ).mul(long),
        ),
      );
      If(tassel, () => {
        const t = clamp(from.sub(0.6).div(0.4), 0, 1);
        p.addAssign(droop.mul(t.mul(t)));
      });
      If(spikelet, () => {
        p.addAssign(nod(from));
      });
      run.assign(
        vec3(
          out.x.mul(0.75),
          float(0.85).sub(s.mul(falls).mul(2)),
          out.y.mul(0.75),
        ),
      );
    });
    const across = normalize(
      cross(run, cameraPosition.sub(p)) as unknown as V3,
    );

    /** Half its width, in `thick`. */
    const wide = sqrt(max(float(1).sub(s), 0))
      .mul(LEAF_WIDE)
      .add(0.1)
      .toVar();
    If(reed, () => {
      // (in stems' widths, as an ear below)
      const of = (half: number) => max(float(half).div(b.z), 1.2);
      const head = s
        .sub(PLUME)
        .div(1 - PLUME)
        .toVar();
      // (tassels: each side juts out where it likes)
      const juts = fract(head.mul(37.7).add(side.mul(5.3)).add(own.x.mul(9.1)));
      const taper = sqrt(max(float(1).sub(s), 0)).toVar();
      wide.assign(
        hangs.select(
          taper
            .mul(s.mul(4).add(0.3).min(1))
            .mul(tassel.select(of(REED.tassel), of(REED.leaf))),
          flowers.select(
            cattail.select(
              s
                .greaterThan(0.8)
                .select(
                  s.lessThan(0.9).select(of(REED.spike), of(REED.tip)),
                  1,
                ),
              // (loose: broadest low down, thin at both ends)
              head.greaterThan(0).select(
                sqrt(max(head.mul(float(1).sub(head)), 0))
                  .mul(2)
                  .mul(more.mul(0.5).add(0.75))
                  .mul(juts.mul(1.5).add(0.25))
                  .mul(of(REED.plume))
                  .max(0.6),
                1,
              ),
            ),
            // a strap from the foot, or the last leaf of a reed
            cattail.select(
              float(1).sub(s).mul(4).min(1).mul(of(REED.strap)),
              float(1).sub(s).mul(5).min(1),
            ),
          ),
        ) as unknown as F,
      );
    })
      .ElseIf(wheat, () => {
        // (in stems' widths: far off, where a stem is as wide as a pixel, an ear is hardly wider)
        const ear = max(float(WHEAT.ear).div(b.z), 1.3).toVar();
        wide.assign(
          dry.or(ripe.lessThan(0.5)).select(
            // (narrow where it leaves the stem, then broad, then to a point)
            sqrt(max(float(1).sub(s), 0))
              .mul(s.mul(4).add(0.4).min(1))
              .mul(ear.mul(0.85)),
            s.greaterThan(EAR - 0.004).select(
              s.lessThan(AWNS - 0.003).select(
                ear,
                ear.mul(0.7).mul(
                  float(1)
                    .sub(s)
                    .div(1 - AWNS),
                ),
              ),
              1,
            ) as unknown as F,
          ),
        );
      })
      .ElseIf(spikelet, () => {
        // (a thread, then the spikelet; the leaf's rows of vertices are at 0.35 and 0.7, far off at 0.5)
        wide.assign(
          s
            .greaterThan(0.45)
            .select(max(float(OAT.spikelet).div(b.z), 1.4), 0.45)
            .mul(
              sqrt(max(float(1).sub(s), 0))
                .mul(1.6)
                .min(1),
            ),
        );
      })
      .ElseIf(dead, () => {
        // (a bare stalk with a dry knot at its top)
        wide.assign(s.greaterThan(0.92).and(s.lessThan(0.98)).select(2, 0.9));
      })
      .ElseIf(forb, () => {
        // A leafy forb: leaves up the whole stem, some under a flat white head (an umbel: flat below, round above).
        wide.assign(
          flower.select(
            sqrt(max(float(1).sub(s.sub(0.94).div(0.06)), 0))
              .mul(3)
              .add(0.3),
            wave(s.mul(9).add(r.x.mul(7)) as unknown as F)
              .mul(2.6)
              .mul(float(1.15).sub(s))
              .add(0.7),
          ),
        );
      })
      .ElseIf(seeding, () => {
        const head = float(1)
          .sub(abs(s.sub(0.86)).div(0.14))
          .toVar();
        // (timothy: a dense narrow spike at the very top)
        wide.assign(
          spike
            .and(s.greaterThan(0.83))
            .and(oat.not())
            .select(
              sqrt(min(1, float(1).sub(s).mul(14))).mul(1.15),
              head.greaterThan(0).select(
                wave(s.mul(23).add(r.x.mul(9)) as unknown as F)
                  .mul(0.8)
                  .add(0.6)
                  .mul(head)
                  .mul(0.85)
                  .add(0.35)
                  // (an oat's head is its hanging spikelets: the stem stays thin)
                  .mul(oat.select(0.6, 1)),
                float(1).sub(s.mul(0.65)),
              ) as never,
            ),
        );
      });
    If(beside.and(wheat.or(reed)), () => {
      const gone = reed
        .select(
          mix(REED_ALONE[0] + 3, REED_ALONE[1], r.w),
          mix(WHEAT_ALONE[0] + 3, WHEAT_ALONE[1], r.w),
        )
        .toVar() as unknown as F;
      const away = length(cameraPosition.xz.sub(a.xz));
      wide.mulAssign(smoothstep(gone.sub(3), gone, away).oneMinus());
    });
    p.addAssign(across.mul(side.mul(b.z).mul(wide)));

    const rgb = vec3(0).toVar();
    const shade = s
      .mul(0.65)
      .add(0.38)
      // (no sky down between the stems: a stand sits on its ground, not over it)
      .mul(mix(mix(1, 0.45, cover), 1, smoothstep(0, 0.3, s)))
      .toVar();
    If(reed, () => {
      // A cattail's leaves are bluer than a reed's; old ones turn straw from their tips.
      const green = col('uPlReed').mul(GREEN_LIGHT).toVar();
      const plume = col('uPlPlume').mul(vec3(1.3, 1.5, 1.65));
      rgb.assign(
        green
          .mul(
            cattail.select(
              mix(vec3(0.72, 0.9, 0.78), vec3(0.98, 1.06, 0.8), own.y),
              mix(vec3(0.8, 0.95, 0.75), vec3(1.25, 1.12, 0.8), own.y),
            ) as unknown as V3,
          )
          .mul(
            mix(
              vec3(1),
              vec3(1.9, 1.3, 1.05),
              smoothstep(0.75, 1, s).mul(more),
            ),
          ),
      );
      If(tassel.or(flowers.and(s.greaterThan(0.8))), () => {
        rgb.assign(
          cattail.select(
            s
              .lessThan(0.9)
              .select(vec3(0.105, 0.06, 0.036), vec3(0.34, 0.26, 0.14)),
            plume.mul(mix(0.8, 1.25, own.y)),
          ) as unknown as V3,
        );
      });
      const up = clamp(p.y.sub(a.y).div(a.w), 0, 1).toVar();
      shade.assign(mix(0.42, 1.05, up));
    })
      .ElseIf(wheat, () => {
        const straw = col('uPlCrop').mul(CROP_LIGHT).toVar();
        const gold = col('uPlEar').mul(CROP_LIGHT).toVar();
        rgb.assign(
          dry
            .select(
              // (bleached, and greyer than the stems)
              mix(straw, gold, 0.55).mul(vec3(1, 1.03, 1.12)),
              // (the bristles are paler than the grain)
              mix(
                mix(straw, gold, smoothstep(0.35, 0.85, s).mul(0.8)),
                gold.mul(mix(vec3(0.9, 0.84, 0.76), vec3(1.12), own.z)),
                smoothstep(EAR - 0.01, EAR + 0.03, s),
              ).mul(smoothstep(AWNS, 1, s).mul(0.18).add(1)),
            )
            .mul(mix(vec3(0.78, 0.75, 0.68), vec3(1.14, 1.12, 1.07), own.x)),
        );
        // How deep in the crop: light comes in from the side at a field's edge, and all the way down into green leaves.
        const up = clamp(p.y.sub(a.y).div(a.w), 0, 1).toVar();
        const deep = mix(
          0.62,
          mix(0.58, 0.34, ripe),
          smoothstep(0.35, 1, cover),
        );
        shade.assign(mix(deep, mix(1.15, 1, ripe), up.mul(mix(1, up, ripe))));
      })
      .Else(() => {
        rgb.assign(
          mix(
            tallGreen.mul(
              mix(vec3(0.6, 0.85, 0.55), vec3(1.2, 1.05, 0.7), r2.y),
            ),
            col('uPlSeed').mul(
              spike.select(
                vec3(0.95, 1.15, 1.35),
                mix(vec3(1.2), vec3(0.95, 0.72, 1), clump.z.mul(species.w)),
              ),
            ),
            seeding.select(smoothstep(0.35, 0.8, s), r2.z.mul(0.12)),
          ),
        );
        If(forb, () => {
          rgb.assign(
            flower.select(
              vec3(0.52, 0.55, 0.42),
              tallGreen.mul(
                mix(vec3(0.52, 0.8, 0.5), vec3(0.78, 0.98, 0.6), r2.y),
              ),
            ),
          );
        });
        // A dry stand: still green low down here and there, pale spikelets, dark dead stalks.
        rgb.mulAssign(
          mix(
            vec3(1),
            vec3(0.62, 0.92, 0.5),
            smoothstep(0.15, 0.55, s)
              .oneMinus()
              .mul(step(0.5, fract(r.x.mul(41.7))))
              .mul(stand.x.min(1)),
          ),
        );
        If(spikelet, () => {
          rgb.assign(
            col('uPlSeed')
              .mul(vec3(1.7, 1.95, 2.5))
              .mul(mix(0.85, 1.15, own.y)),
          );
          shade.assign(1);
        });
        If(dead, () => {
          rgb.assign(vec3(0.13, 0.098, 0.063));
        });
        // The meadow's drifts, as the grass further out has them.
        const where = a.xz as unknown as V2;
        rgb.mulAssign(toneAt(where, patchAt(where), share.x));
      });
    eared.assign(
      wheat
        .and(dry.not())
        .and(ripe.greaterThan(0.5))
        .select(
          s.sub(EAR).div(AWNS - EAR),
          flowers.and(cattail.not()).select(
            s
              .sub(PLUME)
              .div(1 - PLUME)
              .add(2)
              .max(1.5),
            tassel.select(s.mul(0.5).add(2), -1),
          ),
        ) as unknown as F,
    );
    shown.assign(vec4(rgb.mul(shade).mul(r.z.mul(0.4).add(0.8)), side));
    const slope = vec2(
      floor(packed.div(4)).mod(SLOPE.steps),
      floor(packed.div(4 * SLOPE.steps)),
    )
      .div(SLOPE.steps - 1)
      .mul(2)
      .sub(1)
      .mul(SLOPE.most);
    upright.assign(normalize(vec3(slope.x.negate(), 1, slope.y.negate())));
    return p;
  })();
  n.normalNode = normalize(cameraViewMatrix.mul(vec4(upright, 0)).xyz);
  // (round: darker towards its edges)
  // (a pixel that only one corner of a thin blade covers reads past the blade's edge: far wheat was full of black specks)
  const side = clamp(shown.w, -1, 1);
  // An ear: two rows of grains, one half a step above the other, dark between them, as long as they are a few pixels long.
  const row = eared.mul(GRAINS);
  const gap = smoothstep(
    0.05,
    0.55,
    wave(
      row.sub(abs(side).mul(0.6)).add(step(0, side).mul(0.5)) as unknown as F,
    ),
  );
  const close = float(1)
    .sub(smoothstep(0.2, 0.6, fwidth(row)))
    .mul(step(0, eared))
    .mul(float(1).sub(step(1, eared)));
  // The bristles over it: fine lines side by side, not one leaf.
  const lines = step(1, eared).mul(
    float(1).sub(smoothstep(0.3, 0.9, fwidth(side).mul(2.5))),
  );
  const plumed = eared.greaterThan(1.49);
  const grains = mix(
    vec3(1),
    mix(vec3(0.58, 0.5, 0.42), vec3(1.1), gap),
    close,
  ).mul(
    mix(
      1,
      // (a plume's hang outwards from its middle)
      wave(
        plumed.select(
          abs(side)
            .mul(1.3)
            .sub(eared.mul(17))
            .add(wave(eared.mul(5.3) as unknown as F).mul(1.4)),
          side.mul(2.5),
        ) as unknown as F,
      )
        .mul(plumed.select(0.3, 0.5) as unknown as F)
        .add(plumed.select(0.8, 0.62) as unknown as F),
      lines,
    ),
  );
  n.colorNode = vec4(
    shown.xyz.mul(float(1.1).sub(side.mul(side).mul(0.4))).mul(grains),
    1,
  );
  const light: StandLight = {
    sun: sunOf.x.mul(sunMost()) as unknown as F,
    far: sunOf.y as unknown as F,
    dark: sunOf.z as unknown as F,
    sky: skyOf.xyz as unknown as V3,
    open: skyOf.w as unknown as F,
  };
  standLights.set(node, light);
  after(node, 'setupDiffuseColor', (b) => {
    // (the lights ask by the material it was made from)
    standLights.set(b.material!, light);
    lampHooks.set(b.material!, plantLamp(positionWorld as unknown as V3));
  });
}
