import type { NodeMaterial } from 'three/webgpu';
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
  dFdy,
  diffuseColor,
  Discard,
  distance,
  dot,
  exp2,
  float,
  floor,
  fract,
  If,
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
  sin,
  smoothstep,
  sqrt,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  viewZToPerspectiveDepth,
} from 'three/tsl';
import type { PlantLook } from '../../world/shader-plants';
import { after, gradientNoise } from '../../../../shared/gpu/hooks';
import { before } from '../../../../shared/gpu/instancing';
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
/** Steps of a ray at most; from down among the plants it has no further surface to start again at. */
const STEPS = 40;
const STEPS_INSIDE = 160;

/** 0..1 and back over each whole step: how a stem's width comes and goes along it. */
const wave = (x: F): F => abs(fract(x).mul(2).sub(1)) as unknown as F;

/**
 * Tall grass, wheat, reeds and cattails without a polygon of their own (WebGPU): the near ground tile lifted to the tops
 * of what grows on it, whose shader follows the view ray down through cells of one stem each and leaves the depth of the
 * stem it meets (world/shader-plants.ts has the map of what grows where, and the GLSL).
 */
export function shaderPlants(node: NodeMaterial, d: PlantLook): void {
  const u = d.uniforms;
  const map = mapOf(u.tPlants);
  const grows = (p: V2): V4 =>
    map.sample(p.div(d.size)).level(float(0)) as unknown as V4;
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
  // x the lift (m), yz the slope of the ground, w how much is left of the plants with the distance.
  const lifted = varyingProperty('vec4', 'vPlants');

  if (!d.inside)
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
      // (a hummock's slope does not go on under the plants behind it)
      const n = normalGeometry;
      const slope = n.xz.negate().div(max(n.y, 0.2)).toVar();
      slope.mulAssign(min(1, float(0.35).div(max(length(slope), 1e-3))));
      lifted.assign(vec4(lift, slope, left));
    });

  after(node, 'setupDiffuseColor', () => {
    const v = positionWorld.sub(cameraPosition).toVar();
    // Where the ray starts: at the tops, or at a camera down among the plants.
    const p = (d.inside ? cameraPosition : positionWorld).toVar() as V3;
    const dist = (d.inside ? float(0.1) : length(v)).toVar() as unknown as F;
    v.assign(normalize(v));
    /** A pixel's width a metre away. */
    const pixel = max(length(dFdx(v)), length(dFdy(v))).toVar();
    const entry = d.inside ? uniformOf(d.inside, 'vec4') : lifted;
    const lift = entry.x.toVar();
    const left = entry.w.toVar();
    const hitAt = float(-1).toVar();
    const hitCol = vec3(0).toVar();
    /** 1: the stem met is grass. */
    const meadow = float(0).toVar();
    // (not only a `Discard`: a discarded pixel may run on to the end)
    If(lift.greaterThan(0.02).and(left.greaterThan(0)), () => {
      // Height over the ground along the ray: lift + t * fall (the ground as a plane through the point below).
      const fall = v.y.sub(dot(entry.yz, v.xz)).toVar();
      // (cells of two sizes side by side only in a narrow band: neighbouring pixels then walk alike)
      const level = floor(
        clamp(
          log2(dist.div(12)).add(gradientNoise().sub(0.5).mul(0.25).add(0.5)),
          0,
          3,
        ),
      ).toVar();
      const size = exp2(level).mul(0.058).mul(fine).toVar() as unknown as F;
      const thin = exp2(level.mul(0.8)).mul(0.006).toVar();
      const end = min(
        fall.lessThan(-1e-4).select(lift.negate().div(fall), 1e4),
        30,
      ).toVar();
      // Wind and a slow lean: the plants bend together (m sideways per m of height), so the ray is bent back instead.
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
        .add(
          vec2(
            sin(p.x.mul(0.83).add(p.z.mul(0.31))),
            sin(p.z.mul(0.71).sub(p.x.mul(0.47)).add(1.7)),
          ).mul(0.09),
        )
        .toVar();
      const from = p.xz.sub(bend.mul(lift)).toVar() as unknown as V2;
      const walk = cells(from, v.xz.sub(bend.mul(fall)) as unknown as V2, size);
      const along = walk.d;
      const pace = max(length(along), 0.2).toVar();
      const height = (t: unknown) => lift.add((t as F).mul(fall));
      // The stem the ray has come to: what grows there, its tuft, its own random numbers, its kind, how far up it is met.
      const m = vec4(0).toVar();
      const tuft = vec4(0).toVar();
      const r = vec4(0).toVar();
      const r2 = vec4(0).toVar();
      const clump = vec4(0).toVar();
      const crop = float(0).toVar();
      const reed = bool(false).toVar();
      const wheat = bool(false).toVar();
      const deep = bool(false).toVar();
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
      const jump = (to: F) => {
        If(to.greaterThan(end), () => {
          Break();
        });
        walk.jump(to);
        Continue();
      };
      const next = () => {
        walk.next();
        If(walk.t.greaterThan(end), () => {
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
        m.assign(grows(walk.cell.add(0.5).mul(size) as unknown as V2));
        // Over the tops of what stands here (or on bare ground): on to where the ray comes down to them, less than a metre at a time.
        const over = height(walk.t)
          .sub(topOf(m, TALLEST, 1.05, 1.12).mul(left))
          .toVar();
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
        // Grass grows in tufts: the stems of 4 x 4 cells share a height, and where it is thin whole tufts are missing.
        tuft.assign(
          four(floor(walk.cell.mul(0.25)).add(7919) as unknown as V2),
        );
        const grassy = tuft.x.lessThan(m.x.mul(1.15)).toVar();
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
              min(walk.t.add(free), walk.leaves(4))
                .add(2e-3)
                .toVar() as unknown as F,
            );
          },
        );
        // One stem to a cell: a reed (a third of the cells), else wheat, else grass.
        crop.assign(smoothstep(0.3, 0.7, m.y));
        r2.assign(four(walk.cell.add(4801) as unknown as V2));
        reed.assign(r2.x.lessThan(m.z.mul(0.34).mul(sparse)));
        wheat.assign(r2.x.lessThan(crop.mul(0.95).mul(sparse)));
        If(
          reed.or(wheat).or(grassy.and(r2.x.lessThan(m.x.mul(0.5).add(0.45)))),
          () => {
            // (the lower bits of the same numbers)
            r.assign(fract(r2.mul(255.996)));
            // Kinds stand together in clumps about a metre wide, their borders frayed: each with its own height and plant.
            clump.assign(
              four(
                floor(
                  walk.cell.mul(size).add(r2.yz.sub(0.5).mul(0.6)).div(0.95),
                ).add(3571) as unknown as V2,
              ),
            );
            const uneven = mix(1, clump.y.mul(0.75).add(0.5), species.w);
            const high = pick(
              reedH.mul(r.z.mul(0.42).add(0.7)),
              cropH.mul(r.z.mul(0.18).add(0.86)),
              m.w
                .mul(2)
                .mul(tuft.y.mul(0.35).add(r.z.mul(0.3)).add(0.5))
                .mul(uneven),
            )
              .mul(left)
              .max(0.05)
              .toVar();
            const root = walk.cell
              .add(r.xy.mul(0.6).add(0.2))
              .mul(size)
              .toVar();
            // How far the tip hangs over the root: a tuft falls apart to all sides, and each stem its own way.
            const lean = r2.yz
              .sub(0.5)
              .mul(pick(0.16, 0.05, 0.34))
              .add(tuft.zw.sub(0.5).mul(pick(0.05, 0.02, 0.22)))
              // (a bunch opens like a fountain from its middle)
              .add(
                fract(walk.cell.add(0.5).mul(0.25))
                  .sub(0.5)
                  .mul(pick(0, 0, species.w.mul(0.7))),
              )
              .mul(high)
              .toVar();
            // The ray's nearest point to the stem, straight first.
            const slant = lean.div(high).toVar();
            const a = from.sub(root).sub(slant.mul(lift)).toVar();
            const b = along.sub(slant.mul(fall)).toVar();
            const at = dot(a, b)
              .negate()
              .div(max(dot(b, b), 1e-6))
              .toVar();
            /** (no higher than the tip, no further than the ray goes) */
            const settle = () => {
              If(fall.lessThan(0).and(height(at).greaterThan(high)), () => {
                at.assign(high.sub(lift).div(fall));
              });
              at.assign(min(at, end));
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
              .mul(pick(2.7, 1.7, species.x.greaterThan(0).select(3.7, 1.6)))
              .toVar();
            // (what stands here is worked out for the few rays that come near)
            If(
              length(a.add(b.mul(at))).lessThan(
                most.add(length(lean).mul(0.3)),
              ),
              () => {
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
                      .ElseIf(forb(), () => {
                        // A leafy forb: leaves up the whole stem, some under a flat white head.
                        wide.assign(
                          flower().select(
                            3,
                            wave(s.mul(9).add(r.x.mul(7)) as unknown as F)
                              .mul(2.6)
                              .mul(float(1.15).sub(s))
                              .add(0.7),
                          ),
                        );
                      })
                      .ElseIf(seeding(), () => {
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
                      });
                    off.assign(gap.div(thick.mul(wide)));
                    If(off.lessThan(1), () => {
                      hitAt.assign(at);
                    });
                  },
                );
              },
            );
          },
        );
        If(hitAt.greaterThanEqual(0), () => {
          Break();
        });
        next();
      });

      // The colour of the one stem met.
      If(hitAt.greaterThanEqual(0), () => {
        const shade = s.mul(0.55).add(0.5).toVar();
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
                    col('uPlPlume').mul(vec3(1.5, 1.6, 1.75)),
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
                vec3(0.62, 0.62, 0.52),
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
              .mul(float(1.1).sub(off.mul(off).mul(0.4))),
          );
        });
      });
    });
    Discard(hitAt.lessThan(0));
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
