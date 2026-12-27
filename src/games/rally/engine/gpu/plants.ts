import {
  Color,
  DepthTexture,
  FloatType,
  Matrix4,
  NearestFilter,
  NoBlending,
  RenderTarget,
  Scene,
  Vector2,
  type Camera,
  type Object3D,
} from 'three';
import { NodeMaterial, type WebGPURenderer } from 'three/webgpu';
import {
  abs,
  bool,
  Break,
  cameraFar,
  cameraNear,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  Continue,
  cos,
  depth,
  dFdx,
  diffuseColor,
  Discard,
  distance,
  dot,
  exp2,
  float,
  floor,
  Fn,
  fract,
  ivec2,
  If,
  int,
  length,
  log2,
  Loop,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalGeometry,
  normalize,
  positionGeometry,
  positionLocal,
  positionWorld,
  property,
  renderGroup,
  screenCoordinate,
  sin,
  smoothstep,
  sqrt,
  uint,
  uniform,
  uniformTexture,
  uvec2,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  viewZToPerspectiveDepth,
} from 'three/tsl';
import type { PlantLook } from '../../world/shader-plants';
import { after } from '../../../../shared/gpu/hooks';
import { before } from '../../../../shared/gpu/instancing';
import { lampHooks, plantLamp } from './lights';
import { raw } from './output';
import { patchAt, toneAt } from './sward';
import { cells, four } from './turf';
import {
  mapOf,
  uniformOf,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

/** The plants' colours here against the GLSL's: stems are round and shade each other, so the same ones turn out darker. */
export const CROP_LIGHT = vec3(1.25, 1.32, 1.55);
const GREEN_LIGHT = vec3(1.75, 1.48, 1.85);

/** How far a tip hangs over its root, in its height (a few on uneven ground further). */
const HANG = 0.3;
/** The tallest tall grass reckoned with, in its mean height: the odd stem is taller, and loses its tip. */
const TALLEST = 0.98;
/** Steps of a ray at most (fewer leave hard lines across a rough meadow); more from down among the plants, with no surface to start again at. */
const STEPS = 36;
const STEPS_INSIDE = 160;

/** The leaves of a tuft against its seed stalks: their height, how far they fall open, how broad they are. */
const LEAF_HIGH = 0.78;
const LEAF_OPEN = 1.5;
const LEAF_WIDE = 1.35;
/** Blades from one foot: the stem of a cell and leaves beside it. Few cells of many blades are fewer steps for a ray. */
const BLADES = 4;

/** The longest way of a ray through the plants (m). */
const REACH = 30;
/** Roots stand this deep in the drawn ground (m), which hides their ends: no foot shows over it. */
const ROOT = 0.03;

/** Where the stem met stands. */
const metAt = property('vec3', 'plantMet');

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

/** What grows by the map and how it looks: the same for the pass that finds the stems and the one that draws them. */
function growth(d: PlantLook) {
  const u = d.uniforms;
  const map = mapOf(u.tPlants);
  const grows = (p: V2): V4 =>
    map.sample(p.div(d.size)).level(float(0)) as unknown as V4;
  const heights = mapOf(u.tPlGround);
  const base = uniformOf(u.uPlBase, 'float');
  /** The drawn ground's height (a texel is a whole metre). */
  const ground = (p: V2): F =>
    (
      heights.sample(p.add(0.5).div(d.size)).level(float(0)) as unknown as V4
    ).x.add(base) as unknown as F;
  const cropH = uniformOf(u.uPlCropH, 'float');
  const reedH = uniformOf(u.uPlReedH, 'float');
  const share = uniformOf(u.uPlShare, 'vec2');
  const species = uniformOf(u.uPlMix, 'vec4');
  const fine = uniformOf(u.uPlFine, 'float');
  const col = (k: keyof PlantLook['uniforms']) => uniformOf(u[k], 'vec3');
  /** A mixed meadow is olive, not the green of a lawn (dry grass has its own colour). */
  const tallGreen = col('uPlTall')
    .mul(GREEN_LIGHT)
    .mul(
      mix(
        vec3(1),
        vec3(1.16, 0.84, 0.95),
        fine.lessThan(0.99).select(0, species.w),
      ),
    );
  /** (reeds and wheat stand as far apart as ever) */
  const sparse = fine.mul(fine);
  /** Height of the tallest plant of what `m` says, each kind a little over its mean. */
  const topOf = (m: V4, tall: number, crop: number, reed: number) =>
    max(
      max(
        m.x
          .greaterThan(0.01)
          .select(m.w.mul(2 * tall).mul(species.w.mul(0.25).add(1)), 0),
        m.y.greaterThan(0.01).select(cropH.mul(crop), 0),
      ),
      m.z.greaterThan(0.01).select(reedH.mul(reed), 0),
    );
  return {
    grows,
    ground,
    topOf,
    cropH,
    reedH,
    share,
    species,
    fine,
    col,
    tallGreen,
    sparse,
  };
}
type Growth = ReturnType<typeof growth>;

// x the lift (m), yz the slope of the ground, w how much is left of the plants with the distance.
const lifted = varyingProperty('vec4', 'vPlants');

/** The ground tile lifted to the tops of what grows on it: the surface the view rays come in through. */
function hull(node: NodeMaterial, { grows, topOf }: Growth, d: PlantLook) {
  before(node, () => {
    const w = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz.toVar();
    const left = float(1)
      .sub(smoothstep(d.fade, d.far, distance(w, cameraPosition)))
      .toVar();
    const top = float(0).toVar();
    If(left.greaterThan(0), () => {
      // (the highest plant within a cell of the vertex, so no stem at a field's edge is cut off by the slope of the lift)
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++)
          top.assign(
            max(
              top,
              topOf(
                grows(
                  w.xz.add(vec2(i * 1.2, j * 1.2)) as unknown as V2,
                ).toVar(),
                TALLEST,
                1.1,
                1.15,
              ),
            ),
          );
    });
    const lift = top.greaterThan(0).select(top.mul(left), -0.4).toVar();
    positionLocal.y.addAssign(lift);
    const n = normalGeometry;
    const slope = n.xz.negate().div(max(n.y, 0.2)).toVar();
    slope.mulAssign(min(1, float(1.5).div(max(length(slope), 1e-3))));
    lifted.assign(vec4(lift, slope, left));
  });
}

/** The view ray through this pixel, from where it comes in among the plants (inside a function that has begun). */
function rayOf(d: PlantLook) {
  const v = positionWorld.sub(cameraPosition).toVar();
  // Where the ray starts: at the tops, or at a camera down among the plants.
  const p = (d.inside ? cameraPosition : positionWorld).toVar() as V3;
  const dist = (d.inside ? float(0.1) : length(v)).toVar() as unknown as F;
  v.assign(normalize(v));
  /** A pixel's width a metre away. */
  const pixel = length(dFdx(v)).toVar();
  const entry = d.inside ? uniformOf(d.inside, 'vec4') : lifted;
  const lift = entry.x.toVar();
  const left = entry.w.toVar();
  return { p, v, dist, pixel, entry, lift, left };
}
type Ray = ReturnType<typeof rayOf>;

/** A stem and the ray's meeting with it. `stand` and `tufts` say what grows at `stem`, `meet` whether the ray hits it. */
function stems(d: PlantLook, g: Growth, ray: Ray) {
  const { grows, ground, cropH, reedH, share, species, fine, sparse } = g;
  const { p, v, dist, pixel, entry, left } = ray;
  // How fast the ray nears the ground, by the slope where it came in: for the length of its steps only.
  const fall = v.y.sub(dot(entry.yz, v.xz)).toVar();
  // Further out only a stem in 4, 16 or 64 is drawn, wider: the others thin out over the second half of each doubling.
  const far = clamp(log2(dist.div(12)).add(0.5), 0, 3).toVar();
  const level = floor(far).toVar();
  const leaving = smoothstep(0.5, 1, fract(far)).toVar();
  const one = fine.mul(0.058).toVar();
  const size = exp2(level).mul(one).toVar() as unknown as F;
  const thin = exp2(level.add(leaving).mul(0.88)).mul(0.006).toVar();
  /** Cells of this size in a tuft (4 x 4 stems) each way. */
  const tuftCells = max(1, float(4).div(exp2(level))).toVar();
  // Wind: the plants bend together (m sideways per m of height), so the ray is bent back instead.
  const ph = ws.time
    .mul(ws.wind.w)
    .add(dot(p.xz, vec2(0.35, 0.27)))
    .toVar();
  const gust = sin(ws.time.mul(0.31).add(dot(p.xz, vec2(0.05, 0.03))))
    .mul(0.35)
    .add(0.65);
  const bend = vec2(
    sin(ph).add(sin(ph.mul(2.7).add(1.3)).mul(0.35)),
    cos(ph.mul(0.83).add(0.4)).mul(0.6),
  )
    .mul(ws.wind.z.mul(0.09))
    .mul(gust)
    .toVar();
  // The stem of this cell, as a cell of the finest layout; the ray's start over the ground at its root.
  const stem = vec2(0).toVar();
  const above = float(0).toVar();
  const height = (t: unknown) => above.add((t as F).mul(v.y));
  // The stem the ray has come to: what grows there, its tuft, its own random numbers, its kind, how far up it is met.
  const m = vec4(0).toVar();
  const tuft = vec4(0).toVar();
  const r = vec4(0).toVar();
  const r2 = vec4(0).toVar();
  const clump = vec4(0).toVar();
  const crop = float(0).toVar();
  const reed = bool(false).toVar();
  const wheat = bool(false).toVar();
  const s = float(0).toVar();
  const off = float(0).toVar();
  const pick = (a: unknown, b: unknown, c: unknown) =>
    reed.select(a as F, wheat.select(b as F, c as F));
  const forb = () => clump.x.lessThan(species.x).and(r2.w.lessThan(0.7));
  const flower = () =>
    clump.z
      .lessThan(species.y)
      .and(r.w.lessThan(0.45))
      .and(s.greaterThan(0.94));
  const cattail = () => r.x.lessThan(share.y);
  const plume = () =>
    cattail().select(
      float(1).sub(abs(s.sub(0.86)).div(0.08)),
      s.sub(0.8).div(0.2),
    );
  const seeding = () => r.x.lessThan(share.x);
  const spike = () => clump.w.lessThan(species.z);
  /** A blade of the tuft's foot, not a stalk that goes to seed. (Of `r` and `clump` alone, as `seeding` and `forb`.) */
  const leaf = () => seeding().not().and(forb().not());
  const grassy = bool(false).toVar();
  const hitAt = float(-1).toVar();
  /**
   * How much a cell still shows of its own stem (1 .. 0): each goes at a distance of its own. A cell that has lost it looks for
   * the one of its four that stays: so that one is whole before the cells double, or stands would thin out and fill again.
   */
  const keeps = (cell: V2, parent: V2): F => {
    const at = lot(cell).mul(0.75).toVar();
    return heir(parent)
      .equal(cell.sub(parent.mul(2)))
      .all()
      .select(
        1,
        float(1).sub(smoothstep(at, at.add(0.25), leaving)),
      ) as unknown as F;
  };
  const stand = () => {
    const place = stem.add(0.5).mul(one).toVar() as unknown as V2;
    m.assign(grows(place));
    above.assign(p.y.sub(ground(place)).add(ROOT));
  };
  const tufts = () => {
    // Grass grows in tufts: the stems of 4 x 4 cells share a height, and where it is thin whole tufts are missing.
    tuft.assign(four(floor(stem.mul(0.25)).add(7919) as unknown as V2));
    grassy.assign(tuft.x.lessThan(m.x.mul(1.9)));
  };
  /** (`cell`: the stem's, in the layout of this distance) */
  const meet = (cell: V2) => {
    // One stem to a cell: a reed (a third of the cells), else wheat, else grass.
    crop.assign(smoothstep(0.3, 0.7, m.y));
    r2.assign(four(stem.add(4801) as unknown as V2));
    reed.assign(r2.x.lessThan(m.z.mul(0.34).mul(sparse)));
    wheat.assign(r2.x.lessThan(crop.mul(0.95).mul(sparse)));
    If(
      // (a tuft is full, however few of them stand there)
      reed.or(wheat).or(grassy.and(r2.x.lessThan(m.x.mul(0.2).add(0.75)))),
      () => {
        // (the lower bits of the same numbers)
        r.assign(fract(r2.mul(255.996)));
        // Kinds stand together in clumps about a metre wide, their borders frayed: each with its own height and plant.
        clump.assign(
          four(
            floor(stem.mul(one).add(r2.yz.sub(0.5).mul(0.6)).div(0.95)).add(
              3571,
            ) as unknown as V2,
          ),
        );
        const uneven = mix(1, clump.y.mul(0.75).add(0.5), species.w);
        const high = pick(
          reedH.mul(r.z.mul(0.42).add(0.7)),
          cropH.mul(r.z.mul(0.18).add(0.86)),
          m.w
            .mul(2)
            .mul(tuft.y.mul(0.35).add(r.z.mul(0.3)).add(0.5))
            .mul(uneven)
            .mul(leaf().select(LEAF_HIGH, 1)),
        )
          .mul(left)
          .max(0.05)
          .toVar();
        const root = stem.add(r.xy.mul(0.6).add(0.2)).mul(one).toVar();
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
                pick(0, 0, species.w.mul(leaf().select(LEAF_OPEN, 0.7) as F)),
              ),
          )
          // (and a clump a little one way)
          .add(clump.xz.sub(0.5).mul(0.16))
          .mul(high)
          .toVar();
        // (over the middle of its cell half way up: a ray looks for it there only, and what hangs out of it is cut off)
        root.subAssign(lean.div(left).mul(0.5));
        const side = float(0).toVar();
        const first = vec4(lean, high, 0).toVar();
        /** The nearest blade met so far: how far off, and `s`, `off`. */
        const best = vec3(-1, 0, 0).toVar();
        const beside = float(0).toVar();
        Loop(reed.or(wheat).select(int(1), int(BLADES)), () => {
          If(side.greaterThan(0), () => {
            // A leaf from the same foot, shorter, falling its own way.
            const h = fract(r.yzw.mul(side.mul(7.31)).add(r2.xyz)).toVar();
            high.assign(first.z.mul(h.z.mul(0.4).add(0.5)));
            lean.assign(
              first.xy.div(first.z).add(h.xy.sub(0.5).mul(1.25)).mul(high),
            );
          });
          // The ray's nearest point to the stem, straight first.
          const slant = lean.div(high).add(bend).toVar();
          const a = p.xz.sub(root).sub(slant.mul(above)).toVar();
          const b = v.xz.sub(slant.mul(v.y)).toVar();
          const at = dot(a, b)
            .negate()
            .div(max(dot(b, b), 1e-6))
            .toVar();
          /** (between the tip and the root, as the ray comes down) */
          const settle = () => {
            If(v.y.lessThan(-1e-4), () => {
              at.assign(
                clamp(
                  at,
                  high.sub(above).div(v.y),
                  above.negate().div(v.y).sub(1e-4),
                ),
              );
            });
            s.assign(height(at).div(high));
          };
          settle();
          // (never thinner than about a pixel)
          const thick = clamp(
            dist.add(at).mul(pixel).mul(0.75),
            // (short grass is fine grass)
            thin.mul(wheat.or(reed).select(1, clamp(high.div(0.8), 0.45, 1))),
            size.mul(0.3),
          ).toVar();
          /** No part of a plant is wider. */
          const most = thick
            .mul(
              pick(2.7, 1.7, species.x.greaterThan(0).select(3.7, LEAF_WIDE)),
            )
            .toVar();
          const apart = length(a.add(b.mul(at))).toVar();
          // (nor does the ray come near its leaves)
          If(
            side.lessThan(0.5).and(apart.greaterThan(most.add(high.mul(0.6)))),
            () => {
              Break();
            },
          );
          // (what stands here is worked out for the few rays that come near)
          If(apart.lessThan(most.add(length(lean).mul(0.3))), () => {
            // Bent: at half its height a stem has a quarter of its lean, not half. Once more against the stem as it stands.
            a.addAssign(
              lean.mul(clamp(s, 0, 1)).mul(float(1).sub(clamp(s, 0, 1))),
            );
            at.assign(
              dot(a, b)
                .negate()
                .div(max(dot(b, b), 1e-6)),
            );
            settle();
            const parent = floor(cell.mul(0.5)).toVar();
            const stays = keeps(cell, parent as unknown as V2).toVar();
            thick.mulAssign(stays);
            most.mulAssign(stays);
            const gap = length(a.add(b.mul(at))).toVar();
            If(
              gap
                .lessThan(most)
                .and(
                  at
                    // (none right against the lens)
                    .greaterThan(d.inside ? 0.35 : 0),
                )
                .and(s.greaterThanEqual(0))
                .and(s.lessThanEqual(1)),
              () => {
                const wide = float(1).sub(s.mul(0.65)).toVar();
                If(reed, () => {
                  // (leaves along the stem: its width comes and goes)
                  wide.assign(
                    wave(s.mul(4).add(r.x.mul(7)) as unknown as F)
                      .mul(float(1).sub(s))
                      .mul(1.5)
                      .add(0.9),
                  );
                  const p = plume().toVar();
                  If(p.greaterThan(0), () => {
                    // A cattail's spike is round at both ends, a plume loose and thin towards its tip.
                    wide.assign(
                      cattail().select(
                        sqrt(min(1, p.mul(5))).mul(1.6),
                        float(1.05)
                          .sub(p)
                          .mul(2.1)
                          .mul(smoothstep(-0.12, 0.15, p))
                          .mul(
                            wave(s.mul(43).add(r.x.mul(9)) as unknown as F)
                              .mul(0.6)
                              .add(0.5),
                          )
                          .add(0.2),
                      ),
                    );
                  });
                })
                  .ElseIf(wheat, () => {
                    const ear = float(1)
                      .sub(abs(s.sub(0.91)).div(0.09))
                      .toVar();
                    wide.assign(
                      ear.greaterThan(0).select(
                        sqrt(max(ear, 0)).add(0.6),
                        wave(s.mul(3).add(r.x.mul(5)) as unknown as F)
                          .mul(0.7)
                          .add(0.75),
                      ),
                    );
                  })
                  .ElseIf(side.lessThan(0.5).and(forb()), () => {
                    // A leafy forb: leaves up the whole stem, some under a flat white head.
                    wide.assign(
                      // (an umbel: flat below, round above)
                      flower().select(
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
                  .ElseIf(side.lessThan(0.5).and(seeding()), () => {
                    const head = float(1)
                      .sub(abs(s.sub(0.86)).div(0.14))
                      .toVar();
                    // (timothy: a dense narrow spike at the very top)
                    If(spike().and(s.greaterThan(0.84)), () => {
                      wide.assign(
                        sqrt(min(1, float(1).sub(s).mul(14))).mul(1.15),
                      );
                    }).ElseIf(head.greaterThan(0), () => {
                      wide.assign(
                        wave(s.mul(23).add(r.x.mul(9)) as unknown as F)
                          .mul(0.8)
                          .add(0.6)
                          .mul(head)
                          .mul(0.85)
                          .add(0.35),
                      );
                    });
                  })
                  .Else(() => {
                    // A blade: broad from the foot, to a point.
                    wide.assign(
                      sqrt(max(float(1).sub(s), 0))
                        .mul(LEAF_WIDE)
                        .add(0.1),
                    );
                  });
                off.assign(gap.div(thick.mul(wide)));
                If(off.lessThan(1), () => {
                  If(best.x.lessThan(0).or(at.lessThan(best.x)), () => {
                    best.assign(vec3(at, s, off));
                    beside.assign(side);
                  });
                });
              },
            );
          });
          side.addAssign(1);
        });
        If(best.x.greaterThanEqual(0), () => {
          hitAt.assign(best.x);
          s.assign(best.y);
          off.assign(best.z);
          If(beside.greaterThan(0.5), () => {
            // (coloured as a leaf: neither seed stalk nor forb)
            r.x.assign(1);
            clump.x.assign(1);
          });
        });
      },
    );
  };
  return {
    fall,
    level,
    leaving,
    keeps,
    thin,
    one,
    size,
    tuftCells,
    bend,
    stem,
    above,
    height,
    m,
    tuft,
    r,
    r2,
    clump,
    crop,
    reed,
    wheat,
    s,
    off,
    hitAt,
    grassy,
    forb,
    flower,
    cattail,
    plume,
    seeding,
    spike,
    stand,
    tufts,
    meet,
  };
}

const noDepth = new DepthTexture(1, 1);
noDepth.minFilter = noDepth.magFilter = NearestFilter;
new RenderTarget(1, 1).depthTexture = noDepth;

/**
 * The frame before, as its depth still stands in the target this one is about to be drawn into: most of a wooded slope's
 * plants are behind trees and the next rise, and a ray costs the same whether they are seen or not.
 */
const lastFrame = {
  depth: uniformTexture(noDepth) as unknown as {
    value: DepthTexture;
    load(at: unknown): V4;
  },
  /** World to its clip space. */
  clip: new Matrix4(),
  /** Its size in texels (0: there is none), and what makes a distance of its depth: y / (depth + x). */
  size: new Vector2(),
  toDistance: new Vector2(),
};
const ofLast = {
  clip: uniform(lastFrame.clip).setGroup(renderGroup),
  size: uniform(lastFrame.size).setGroup(renderGroup),
  toDistance: uniform(lastFrame.toDistance).setGroup(renderGroup),
};

/** Whether the point `p` of the view ray along `v`, `dist` away, was behind something in the frame before, and still is. */
const covered = Fn(([p, v, dist]: [V3, V3, F]) => {
  const out = bool(false).toVar();
  If(ofLast.size.x.greaterThan(0), () => {
    /** The farthest of what was drawn round `at` (0..1; off the picture: nothing was). */
    const seen = (at: V2): F => {
      const d = float(1e6).toVar();
      If(
        at.x
          .greaterThan(0.004)
          .and(at.x.lessThan(0.996))
          .and(at.y.greaterThan(0.004))
          .and(at.y.lessThan(0.996)),
        () => {
          d.assign(0);
          const c = at.mul(ofLast.size).toVar();
          for (const [x, y] of [
            [-2, -3],
            [2, -1],
            [-1, 2],
            [2, 4],
          ])
            d.assign(
              max(
                d,
                ofLast.toDistance.y.div(
                  lastFrame.depth
                    .load(ivec2(c.add(vec2(x, y))))
                    .x.add(ofLast.toDistance.x),
                ),
              ),
            );
        },
      );
      return d as unknown as F;
    };
    /** Where a point was on that picture, and how deep in it (behind its camera: off it). */
    const was = (q: unknown) => {
      const c = ofLast.clip.mul(vec4(q as V3, 1)).toVar();
      const at = c.w
        .greaterThan(0.1)
        .select(c.xy.div(max(c.w, 0.1)).mul(vec2(0.5, -0.5)).add(0.5), vec2(-1))
        .toVar() as unknown as V2;
      return { at, deep: c.w };
    };
    const { at, deep } = was(p);
    // (what grows here hides itself: by more than a stem's height)
    const near = deep.mul(0.97).sub(0.8).toVar();
    const first = seen(at).toVar();
    If(first.lessThan(near), () => {
      // What covered it moves over the picture faster than it does: is it on this ray now? And what goes along with the
      // camera, the car, is where it was.
      const cover = cameraPosition.add(v.mul(dist.mul(first.div(deep))));
      const here = screenCoordinate.xy
        .div(vec2(SHARE.x, SHARE.y))
        .div(ofLast.size) as unknown as V2;
      out.assign(
        seen(was(cover).at).lessThan(near).and(seen(here).lessThan(near)),
      );
    });
  });
  return out;
}) as unknown as (p: V3, v: V3, dist: F) => ReturnType<F['lessThan']>;

/**
 * The stems the rays of a frame meet (`plantFinder`), found right before the frame is drawn: `scene` holds what the rays
 * come in through, of the plants `owner` (an object of the world they stand in) belongs to.
 */
export class PlantStems {
  readonly scene = new Scene();
  private readonly target = new RenderTarget(1, 1, {
    type: FloatType,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  private readonly size = new Vector2();
  /** The depth the last frame left behind. */
  private kept: DepthTexture | null = null;

  constructor(
    private owner: Object3D,
    private u: PlantLook['uniforms'],
  ) {
    u.tPlStems.value = this.target.texture;
    all.add(this);
  }

  /** True: its texture is another one now. */
  draw(r: WebGPURenderer, camera: Camera): boolean {
    const was = r.getRenderTarget();
    const { target } = this;
    const full = was ?? r.getDrawingBufferSize(this.size as never);
    const [fw, fh] = 'x' in full ? [full.x, full.y] : [full.width, full.height];
    const { width, height } = target;
    target.setSize(Math.ceil(fw * SHARE.x), Math.ceil(fh * SHARE.y));
    const resized = target.width !== width || target.height !== height;
    // (a render scale draws into a part of it)
    const w = Math.ceil((was ? was.viewport.z : fw) * SHARE.x);
    const h = Math.ceil((was ? was.viewport.w : fh) * SHARE.y);
    target.viewport.set(0, 0, w, h);
    this.u.uPlStems.value.set(w - 1, h - 1);
    const { autoClear } = r;
    const alpha = r.getClearAlpha();
    r.getClearColor(clear as never);
    r.setClearColor(0x000000, 0);
    r.autoClear = true;
    const depths =
      was && !was.samples && this.kept === was.depthTexture
        ? was.depthTexture
        : null;
    lastFrame.depth.value = depths ?? noDepth;
    if (!depths) lastFrame.size.set(0, 0);
    r.setRenderTarget(this.target as never);
    r.render(this.scene, camera);
    // (for the next frame: this one is drawn with the same camera, right after)
    this.kept = was?.depthTexture ?? null;
    if (was) lastFrame.size.set(was.viewport.z, was.viewport.w);
    const m = camera.projectionMatrix;
    lastFrame.clip.multiplyMatrices(m, camera.matrixWorldInverse);
    lastFrame.toDistance.set(m.elements[10], m.elements[14]);
    r.setRenderTarget(was);
    r.autoClear = autoClear;
    r.setClearColor(clear, alpha);
    return resized;
  }

  /** The plants of the world whose picture is `scene`. */
  static of(scene: Scene): PlantStems | undefined {
    for (const s of all) {
      let o = s.owner;
      while (o.parent) o = o.parent;
      if (o === scene) return s;
    }
    return undefined;
  }

  dispose(): void {
    all.delete(this);
    this.target.dispose();
  }
}
const all = new Set<PlantStems>();
const clear = new Color();

/** Rays of the first pass to a pixel of the picture: a stem is thin across, and long upwards. */
const SHARE = { x: 1 / 3, y: 1 / 6 };

/** Nothing was met / a stem / the shade deep in a crop / no more steps, down among the grass. */
const MET = { none: 0, stem: 1, deep: 2, spent: 3 };

/**
 * First pass, a ray for 3 x 6 pixels (`SHARE`): which stem each ray meets (its cell in the finest layout, how far away, `MET`).
 * The walk is what costs; the picture then only looks at the stems its neighbours here have met.
 */
export function plantFinder(d: PlantLook): NodeMaterial {
  const node = raw(new NodeMaterial());
  node.fog = false;
  node.blending = NoBlending;
  const g = growth(d);
  const { topOf, cropH, species } = g;
  if (!d.inside) hull(node, g, d);
  node.fragmentNode = Fn(() => {
    const ray = rayOf(d);
    const { p, v, dist, lift, left } = ray;
    const met = vec4(0).toVar();
    const grown = lift.greaterThan(0.02).and(left.greaterThan(0));
    const open = d.inside
      ? grown
      : grown.and(covered(p, v as unknown as V3, dist).not());
    If(open, () => {
      const plant = stems(d, g, ray);
      const {
        fall,
        level,
        size,
        leaving,
        keeps,
        tuftCells,
        bend,
        stem,
        height,
        m,
        tuft,
        crop,
        hitAt,
        grassy,
        stand,
        tufts,
        meet,
      } = plant;
      const walk = cells(
        p.xz.sub(bend.mul(lift)) as unknown as V2,
        v.xz.sub(bend.mul(fall)) as unknown as V2,
        size,
      );
      const pace = max(length(walk.d), 0.2).toVar();
      const deep = bool(false).toVar();
      /** How far over the tops the ray last was, and where. */
      const clear = float(-1).toVar();
      const last = float(0).toVar();
      /** As far as it has stepped back from: each stretch is gone over again once, or a field's edge would use up the steps. */
      const again = float(0).toVar();
      const jump = (to: F) => {
        If(to.greaterThan(REACH), () => {
          Break();
        });
        walk.jump(to);
        Continue();
      };
      const next = () => {
        walk.next();
        If(walk.t.greaterThan(REACH), () => {
          Break();
        });
        // Deep in a standing crop: nothing but shaded stalks from here down.
        If(
          crop
            .greaterThan(0.95)
            .and(height(walk.t).lessThan(cropH.mul(0.4).mul(left))),
          () => {
            hitAt.assign(walk.t);
            deep.assign(true);
            Break();
          },
        );
      };

      // (one flat loop: with an inner one for the way to the next stem the pixels of a group wait for each other)
      Loop(d.inside ? STEPS_INSIDE : STEPS, () => {
        const cell = walk.cell.toVar() as unknown as V2;
        If(leaving.greaterThan(0), () => {
          const parent = floor(cell.mul(0.5)).toVar() as unknown as V2;
          If(keeps(cell, parent).lessThanEqual(0), () => {
            (cell as unknown as { assign(v: unknown): void }).assign(
              parent.mul(2).add(heir(parent)),
            );
          });
        });
        stem.assign(cell);
        for (let k = 3; k > 0; k--)
          If(level.greaterThanEqual(k), () => {
            stem.assign(stem.mul(2).add(heir(stem as unknown as V2)));
          });
        stand();
        // Over the tops of what stands here (or on bare ground): on to where the ray comes down to them, less than a metre at a time.
        const over = height(walk.t)
          .sub(topOf(m, TALLEST, 1.05, 1.12).mul(left))
          .toVar();
        // The ground rises faster than reckoned: back to where the ray came down to the tops.
        If(over.lessThan(-0.08).and(clear.greaterThan(0)), () => {
          const back = mix(last, walk.t, clear.div(clear.sub(over))).toVar();
          clear.assign(-1);
          again.assign(walk.t);
          walk.jump(back as unknown as F);
          Continue();
        });
        // (into the ground, by more than it can slope within a cell)
        If(height(walk.t).lessThan(size.mul(2).add(0.1).negate()), () => {
          Break();
        });
        clear.assign(walk.t.lessThan(again).select(-1, over));
        last.assign(walk.t);
        If(over.greaterThan(0), () => {
          jump(
            walk.t
              .add(
                clamp(
                  fall.lessThan(0).select(over.negate().div(fall), 1e4),
                  size,
                  float(0.9).div(pace),
                ),
              )
              .add(1e-3)
              .toVar() as unknown as F,
          );
        });
        tufts();
        // Only grass here: over a missing tuft in one step, and over a standing one on to where the ray is down among its
        // stems.
        const top = m.w
          .mul(2)
          .mul(tuft.y.mul(0.35).add(TALLEST - 0.3))
          .mul(species.w.mul(0.25).add(1))
          .mul(left)
          .max(0.05);
        const free = grassy
          .select(
            fall
              .lessThan(-1e-4)
              .select(
                height(walk.t)
                  .sub(top)
                  .div(fall.negate())
                  .sub(top.mul(HANG).div(pace)),
                1e4,
              ),
            1e4,
          )
          .toVar();
        If(
          m.y.lessThan(0.3).and(m.z.lessThan(0.01)).and(free.greaterThan(size)),
          () => {
            jump(
              min(walk.t.add(free), walk.leaves(tuftCells as unknown as F))
                .add(2e-3)
                .toVar() as unknown as F,
            );
          },
        );
        meet(cell);
        If(hitAt.greaterThanEqual(0), () => {
          Break();
        });
        next();
      });

      If(hitAt.greaterThanEqual(0), () => {
        met.assign(vec4(stem, hitAt, deep.select(MET.deep, MET.stem)));
      }).ElseIf(
        walk.t.lessThan(REACH).and(height(walk.t).greaterThan(0)),
        () => {
          // (it would have met one)
          met.assign(vec4(stem, walk.t, MET.spent));
        },
      );
    });
    Discard(met.w.lessThan(0.5));
    const z = cameraViewMatrix.mul(vec4(p.add(v.mul(met.z)), 1)).z;
    (depth as unknown as { assign(n: unknown): { toStack(): void } })
      .assign(clamp(viewZToPerspectiveDepth(z, cameraNear, cameraFar), 0, 1))
      .toStack();
    return met;
  })() as never;
  return node;
}

/**
 * Tall grass, wheat, reeds and cattails without a polygon of their own (WebGPU): the near ground tile lifted to the tops
 * of what grows on it. `plantFinder` has followed the view rays down through cells of one stem each; here each pixel takes
 * the nearest stem it meets of those found round it, and that stem's depth (world/shader-plants.ts has the map of what grows
 * where, and the GLSL).
 */
export function shaderPlants(node: NodeMaterial, d: PlantLook): void {
  const g = growth(d);
  const { species, share, col, tallGreen } = g;
  if (!d.inside) hull(node, g, d);
  const found = mapOf(d.uniforms.tPlStems) as unknown as {
    load(at: unknown): V4;
  };
  const edge = uniformOf(d.uniforms.uPlStems, 'vec2');

  after(node, 'setupDiffuseColor', (b) => {
    lampHooks.set(b.material!, plantLamp(metAt as unknown as V3));
    const ray = rayOf(d);
    const { p, v, lift, left } = ray;
    const hitAt = float(-1).toVar();
    const hitCol = vec3(0).toVar();
    /** 1: the stem met is grass. */
    const meadow = float(0).toVar();
    // (not only a `Discard`: a discarded pixel may run on to the end)
    If(lift.greaterThan(0.02).and(left.greaterThan(0)), () => {
      const plant = stems(d, g, ray);
      const {
        stem,
        m,
        tuft,
        r,
        r2,
        clump,
        reed,
        wheat,
        s,
        off,
        level,
        one,
        thin,
        height,
        forb,
        flower,
        cattail,
        plume,
        seeding,
        spike,
      } = plant;
      const deep = bool(false).toVar();
      // The four rays of the first pass round this pixel: the first of their stems it meets too.
      const at = screenCoordinate.xy
        .mul(vec2(SHARE.x, SHARE.y))
        .sub(0.5)
        .toVar();
      const covered = float(0).toVar();
      const last = vec4(0).toVar();
      const rays = [
        [0, 0],
        [1, 1],
        [1, 0],
        [0, 1],
      ].map(([i, j]) => {
        const texel = clamp(floor(at).add(vec2(i, j)), vec2(0), edge);
        const f = found.load(ivec2(texel)).toVar();
        If(f.w.greaterThan(0.5), () => {
          covered.addAssign(1);
          last.assign(f);
        });
        return f;
      });
      const NONE = 1e9;
      /** How far away each one's stem is. */
      const away = vec4(
        ...(rays.map((f) =>
          f.w.greaterThan(0.5).and(f.w.lessThan(1.5)).select(f.z, NONE),
        ) as [F, F, F, F]),
      ).toVar();
      // The nearest first, and none after the one that is met.
      Loop(4, () => {
        const next = min(min(away.x, away.y), min(away.z, away.w)).toVar();
        If(next.greaterThanEqual(NONE), () => {
          Break();
        });
        const [ra, rb, rc, rd] = rays;
        const cell = away.x
          .equal(next)
          .select(
            ra.xy,
            away.y
              .equal(next)
              .select(rb.xy, away.z.equal(next).select(rc.xy, rd.xy)),
          )
          .toVar() as unknown as V2;
        // (often they have all met the same one)
        const same = (f: V4) => f.xy.equal(cell).all().select(1, 0);
        away.assign(
          mix(away, vec4(NONE), vec4(same(ra), same(rb), same(rc), same(rd))),
        );
        stem.assign(cell);
        plant.stand();
        plant.tufts();
        plant.meet(floor(stem.div(exp2(level))) as unknown as V2);
        If(plant.hitAt.greaterThanEqual(0), () => {
          hitAt.assign(plant.hitAt);
          Break();
        });
      });
      const behind = float(0).toVar();
      If(hitAt.lessThan(0).and(covered.greaterThan(2.5)), () => {
        // Between the stems it was shown, in thick growth: one more behind them.
        stem.assign(last.xy);
        plant.stand();
        plant.tufts();
        const t = last.z;
        If(last.w.equal(MET.deep), () => {
          deep.assign(true);
          hitAt.assign(t);
        }).Else(() => {
          const tall = m.w.mul(2).mul(left).max(0.05).toVar();
          const up = height(t).div(tall).toVar();
          If(
            up
              .greaterThan(0)
              // (not among the tips, and not in a thin stand: there one sees through)
              .and(up.lessThan(smoothstep(0.45, 0.9, m.x).mul(0.8))),
            () => {
              const bunch = floor(stem.mul(0.25)).toVar();
              const across = p.xz
                .add(v.xz.mul(t))
                .sub(bunch.add(0.5).mul(one.mul(4)))
                .dot(normalize(vec2(v.z.negate(), v.x)))
                .add(tuft.z.sub(0.5).mul(up).mul(0.2))
                .div(thin.mul(1.6))
                .toVar();
              r2.assign(
                four(
                  bunch.mul(7).add(vec2(floor(across), 2377)) as unknown as V2,
                ),
              );
              r.assign(fract(r2.mul(255.996)));
              clump.assign(r2.wxyz);
              reed.assign(false);
              wheat.assign(false);
              hitAt.assign(t);
              s.assign(
                min(0.92, up.div(tuft.y.mul(0.35).add(r.z.mul(0.3)).add(0.5))),
              );
              off.assign(fract(across).mul(2).sub(1));
              behind.assign(1);
            },
          );
        });
      });

      // The colour of the one stem met.
      If(hitAt.greaterThanEqual(0), () => {
        const shade = s
          .mul(0.55)
          .add(0.5)
          // (no sky down between the stems: a stand sits on its ground, not over it)
          .mul(mix(mix(1, 0.45, m.x), 1, smoothstep(0, 0.3, s)))
          .toVar();
        If(deep, () => {
          hitCol.assign(col('uPlCrop').mul(CROP_LIGHT).mul(0.4));
        })
          .ElseIf(reed, () => {
            hitCol.assign(
              plume()
                .greaterThan(0)
                .select(
                  cattail().select(
                    vec3(0.17, 0.1, 0.058),
                    col('uPlPlume').mul(vec3(1.5, 1.6, 1.75)) as never,
                  ),
                  col('uPlReed')
                    .mul(GREEN_LIGHT)
                    .mul(mix(vec3(0.85, 1, 0.8), vec3(1.3, 1.1, 0.8), r2.y)),
                ),
            );
          })
          .ElseIf(wheat, () => {
            hitCol.assign(
              mix(
                col('uPlCrop').mul(CROP_LIGHT),
                col('uPlEar').mul(CROP_LIGHT),
                smoothstep(0.7, 0.88, s),
              ).mul(mix(vec3(0.72, 0.68, 0.6), vec3(1.16, 1.12, 1.05), r2.y)),
            );
            shade.assign(s.mul(s).mul(0.62).add(0.38));
          })
          .ElseIf(forb(), () => {
            meadow.assign(1);
            hitCol.assign(
              flower().select(
                // (small florets, green between them)
                mix(
                  vec3(0.34, 0.42, 0.22),
                  vec3(0.62, 0.62, 0.52),
                  smoothstep(
                    0.25,
                    0.6,
                    fract(
                      sin(
                        floor(off.mul(3.5))
                          .mul(12.99)
                          .add(floor(s.mul(120)).mul(78.23))
                          .add(r.x.mul(41)),
                      ).mul(437.58),
                    ),
                  ),
                ),
                tallGreen.mul(
                  mix(vec3(0.52, 0.8, 0.5), vec3(0.78, 0.98, 0.6), r2.y),
                ),
              ),
            );
          })
          .Else(() => {
            meadow.assign(1);
            hitCol.assign(
              mix(
                tallGreen.mul(
                  mix(vec3(0.6, 0.85, 0.55), vec3(1.2, 1.05, 0.7), r2.y),
                ),
                col('uPlSeed').mul(
                  spike().select(
                    vec3(0.95, 1.15, 1.35),
                    mix(vec3(1.2), vec3(0.95, 0.72, 1), clump.z.mul(species.w)),
                  ),
                ),
                seeding().select(smoothstep(0.35, 0.8, s), r2.z.mul(0.12)),
              ),
            );
          });
        // (round: darker towards its edges)
        If(deep.not(), () => {
          hitCol.mulAssign(
            shade
              .mul(r.z.mul(0.4).add(0.8))
              // (behind the stems in front of it)
              .mul(mix(1, r.x.mul(0.3).add(0.68), behind))
              .mul(float(1.1).sub(off.mul(off).mul(0.4))),
          );
        });
      });
    });
    Discard(hitAt.lessThan(0));
    metAt.assign(p.add(v.mul(hitAt)));
    // The meadow's drifts, as the grass further out has them.
    If(meadow.greaterThan(0.5), () => {
      const at = p.xz as unknown as V2;
      hitCol.mulAssign(toneAt(at, patchAt(at), share.x));
    });
    diffuseColor.rgb.assign(hitCol);
    const z = cameraViewMatrix.mul(vec4(p.add(v.mul(hitAt)), 1)).z;
    (depth as unknown as { assign(n: unknown): { toStack(): void } })
      .assign(clamp(viewZToPerspectiveDepth(z, cameraNear, cameraFar), 0, 1))
      .toStack();
  });
}
