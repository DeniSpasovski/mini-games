import type { NodeMaterial } from 'three/webgpu';
import {
  abs,
  asin,
  atan,
  cameraViewMatrix,
  clamp,
  cos,
  diffuseColor,
  diffuseContribution,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  frontFacing,
  If,
  int,
  length,
  max,
  metalness,
  min,
  mix,
  mod,
  negateOnBackSide,
  normalize,
  normalView,
  normalViewGeometry,
  normalWorldGeometry,
  positionViewDirection,
  positionWorld,
  pow,
  reflect,
  roughness,
  saturate,
  sin,
  smoothstep,
  step,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { PUDDLES } from '../../puddles';
import { rainHits, TREE_LINE, worldUniforms } from '../world-shading';
import { camDistance, shared, type Assignable } from './ground';
import { after, hooked } from '../../../../shared/gpu/hooks';
import { definesOf, lampBack, lightEnd } from './lights';
import { mirrored, mirrors } from './wet-mirror';
import { CROWN_DRY } from '../../weather';
import {
  canopyCoverByVertex,
  dryAt,
  fogScene,
  uniformOf,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

/**
 * Rain on every surface (`WET_PHYSICAL`, `PUDDLE_SKY` in engine/world-shading.ts): darker and glossier where water
 * soaks in, a mirror where it stands. Only in the shaders of a wet stage (a weather is fixed for a page).
 */
export const wetStage = (): boolean => worldUniforms.wsWet.value.x > 0;

const permute = (x: F): F => mod(x.mul(34).add(1).mul(x), 289) as unknown as F;
/** The puddles' own hash: integers only, the same as the physics' copy (puddles.ts). */
const hash = Fn(([i]: [V2]) =>
  permute(
    mod(permute(mod(i.x, 289) as unknown as F).add(mod(i.y, 289)), 289) as F,
  ).div(289),
).setLayout({
  name: 'wsHash',
  type: 'float',
  inputs: [{ name: 'i', type: 'vec2' }],
});
const vnoise = Fn(([p]: [V2]) => {
  const i = floor(p).toVar();
  const r = p.sub(i).toVar();
  const u = r
    .mul(r)
    .mul(float(3).sub(r.mul(2)))
    .toVar();
  return mix(
    mix(hash(i), hash(i.add(vec2(1, 0))), u.x),
    mix(hash(i.add(vec2(0, 1))), hash(i.add(1)), u.x),
    u.y,
  );
}).setLayout({
  name: 'wsVNoise',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
});

/** The standing water at x / z: x cover, y how deep, z the damp rim (each 0..1). */
const puddle = Fn(([xz, wet, slope]: [V2, F, F]) => {
  const out = vec3(0).toVar();
  const k = PUDDLES;
  If(wet.greaterThan(0.3), () => {
    const run = smoothstep(k.runFrom, k.runTo, slope).toVar();
    const e = mix(k.dryEdge, k.wetEdge, min(1, wet.sub(0.5).div(0.5)))
      .add(run.mul(k.runLevel))
      .toVar();
    const q = xz.div(k.warpCell);
    const w = xz
      .add(
        vec2(vnoise(q.add(vec2(7.3, 2.9))), vnoise(q.add(vec2(17.1, 41.7))))
          .sub(0.5)
          .mul(k.warp),
      )
      .toVar();
    const n = vnoise(w.div(k.big))
      .mul(0.62)
      .add(vnoise(w.div(k.small).add(vec2(31.7, 11.3))).mul(0.38))
      .add(
        vnoise(xz.div(0.35).add(vec2(3.1, 5.7)))
          .sub(0.5)
          .mul(0.03),
      )
      .toVar();
    out.assign(
      vec3(
        smoothstep(e.sub(0.006), e.add(0.02), n),
        smoothstep(e.add(0.015), e.add(0.1), n).mul(
          float(1).sub(run.mul(k.runDepth)),
        ),
        smoothstep(e.sub(0.14), e, n),
      ),
    );
  });
  return out;
}).setLayout({
  name: 'wsPuddle',
  type: 'vec3',
  inputs: [
    { name: 'xz', type: 'vec2' },
    { name: 'wet', type: 'float' },
    { name: 'slope', type: 'float' },
  ],
});

const rings = Fn(([p, cell, t, rate, seed]: [V2, F, F, F, F]) => {
  const out = vec2(0).toVar();
  const q = p.div(cell);
  const id = floor(q).toVar();
  const h = hash(id.add(seed)).toVar();
  const age = t.mul(h.mul(0.5).add(0.8)).add(h.mul(31)).toVar();
  const ph = fract(age).toVar();
  const cycle = floor(age);
  const cid = id
    .add(vec2(cycle.mul(13.7), cycle.mul(5.3)))
    .add(seed)
    .toVar();
  If(hash(cid.add(91)).lessThanEqual(rate), () => {
    const c = vec2(hash(cid), hash(cid.add(17)))
      .sub(0.5)
      .mul(cell.mul(0.4));
    const v = q.sub(id).sub(0.5).mul(cell).sub(c).toVar();
    const d = length(v).toVar();
    const x = d.sub(ph.mul(cell).mul(0.27).add(0.03)).toVar();
    const fade = float(1).sub(ph);
    out.assign(
      v.div(max(d, 1e-3)).mul(
        fade
          .mul(fade)
          .mul(smoothstep(0, 0.2, ph))
          .mul(smoothstep(0, 0.05, d))
          .mul(cos(x.mul(160)))
          .mul(exp(x.mul(x).mul(-900))),
      ),
    );
  });
  return out;
}).setLayout({
  name: 'wsRings',
  type: 'vec2',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'cell', type: 'float' },
    { name: 't', type: 'float' },
    { name: 'rate', type: 'float' },
    { name: 'seed', type: 'float' },
  ],
});
/** Slope (x, z) of water that rain falls on. */
export const ripples = (xz: V2, rate: F): V2 =>
  rings(xz, float(0.6), ws.time, rate, float(3)).add(
    rings(xz.add(5.3), float(0.9), ws.time.mul(0.8).add(7), rate, float(11)),
  ) as unknown as V2;

/** Water with silt in it, as an overcast sky lights it: ochre, no darker than the wet gravel round it. */
const SILT = [0.095, 0.07, 0.045] as const;

/** Water that stands on a material: x cover, y deep, z rim. */
export interface Water {
  at(wp: V3, wet: F): V3;
  /** Brown water lying level in a hole, not a film on the road's own slope. */
  level?: boolean;
  /** The open land: its water keeps the plain sky (its shader has most of the textures it may have). */
  wide?: boolean;
}
export const waterOf = new WeakMap<object, Water>();
/** More of the wet look a material adds (beads on a car): gets the film here, how far the face looks up and how wet the place is. */
export const wetMore = new WeakMap<object, (w: F, up: F, rain: F) => void>();

/** How wet a point is: under the weather's height, not under a roof. */
const wetAt = (): F => {
  const wp = positionWorld as unknown as V3;
  const w = float(ws.wet.x).toVar();
  If(ws.wet.w.greaterThan(0.5), () => {
    w.mulAssign(
      float(1).sub(smoothstep(ws.wet.z.sub(15), ws.wet.z.add(5), wp.y)),
    );
  });
  If(ws.dryN.greaterThan(0).and(w.greaterThan(0)), () => {
    w.mulAssign(float(1).sub(dryAt(wp)));
  });
  return w as unknown as F;
};
/** Darkens a colour a lit material has already split into its parts. */
export const dye = (f: (c: V3) => unknown): void => {
  diffuseColor.rgb.assign(f(diffuseColor.rgb as unknown as V3) as never);
  diffuseContribution.assign(f(diffuseContribution as unknown as V3) as never);
};

/** The face's own normal, as seen from this side of it (`nonPerturbedNormal`). */
const faceWorld = negateOnBackSide(
  normalWorldGeometry as never,
) as unknown as V3;
const faceView = negateOnBackSide(
  normalize(normalViewGeometry) as never,
) as unknown as V3;
/** A window's face, whichever way its model has it: the side towards the eye holds the drops. */
const towardsEye = (v: V3): V3 =>
  v.mul(
    dot(faceView, positionViewDirection).lessThan(0).select(float(-1), 1),
  ) as unknown as V3;
/** A wet material's own face, in the world and as seen. */
export const wetFace = (node: NodeMaterial): { world: V3; view: V3 } =>
  'RALLY_CAR_GLASS' in definesOf(node)
    ? { world: towardsEye(faceWorld), view: towardsEye(faceView) }
    : { world: faceWorld, view: faceView };
/** The sky low over the land, in scene light: what water mirrors at a glance (`bright`: by day, times this). */
export const lowSky = (bright: number): V3 =>
  ws.haze.w.greaterThan(0.5).select(
    ws.haze.rgb.mul(bright),
    // (at night what stands round the water is black: the whole deck's glow in it read as white paint)
    fogScene.color.mul(0.35),
  ) as unknown as V3;
/** How wet a ground card is here. */
export const cardWet = shared('float', 'cardWet');

/**
 * How much of the ground's colour is plants (0..1): they soak less dark than the soil under them, the same whether a
 * plant is drawn as blades or into the ground. Only on the materials in `plantsOn`.
 */
export const plantShare = shared('float', 'plantShare');
export const plantsOn = new WeakSet<object>();
/**
 * What rain does to a plant's colour: little to a waxy green leaf; straw and dead leaves on the ground go dark and dull
 * brown. (Leaves on a tree keep their autumn colour.)
 */
const plantSoak = (c: V3, wet: F, ground = true): V3 => {
  const straw = smoothstep(0.9, 1.25, c.r.div(max(c.g, 1e-4))).toVar();
  const less = float(1).sub(mix(0.18, ground ? 0.55 : 0.36, straw).mul(wet));
  if (!ground) return c.mul(less) as unknown as V3;
  const dull = vec3(1.12, 0.98, 0.8).mul(dot(c, vec3(0.2126, 0.7152, 0.0722)));
  return mix(c, dull, straw.mul(0.5).mul(wet)).mul(less) as unknown as V3;
};

/** Side (m) of the cells rain hits one drop at a time, and how far (m) the hits are drawn. */
const HIT_CELL = 0.1;
const HIT_FAR = 11;
/** A hit's brightness (x the sky low over the land), by day and at night. */
const HIT_LIGHT = 0.45;
const HIT_NIGHT = 0.2;
/** Drops hitting the ground: a tiny ring that jumps up and is gone in about a tenth of a second, 0..1. */
const hits = Fn(([xz, rate]: [V2, F]) => {
  const q = xz.div(HIT_CELL).toVar();
  const id = floor(q).toVar();
  const h = hash(id.add(23)).toVar();
  const age = ws.time.mul(h.mul(3).add(6)).add(h.mul(31)).toVar();
  const t = fract(age).toVar();
  const c = id.add(floor(age).mul(vec2(13, 5))).toVar();
  const at = vec2(hash(c.add(3)), hash(c.add(57)))
    .sub(0.5)
    .mul(0.55);
  const d = length(q.sub(id).sub(0.5).sub(at)).toVar();
  const left = float(1).sub(t).toVar();
  const ring = float(1).sub(smoothstep(0, 0.07, abs(d.sub(t.mul(0.24)))));
  const drop = float(1)
    .sub(smoothstep(0, 0.1, d))
    .mul(left);
  // (most are faint, a few big drops bright)
  const size = hash(c.add(211));
  return hash(c.add(131))
    .lessThan(rate)
    .select(
      max(ring.mul(0.55), drop)
        .mul(left)
        .mul(size.mul(size).mul(size).mul(1.7).add(0.07)),
      0,
    );
}).setLayout({
  name: 'wsHits',
  type: 'float',
  inputs: [
    { name: 'xz', type: 'vec2' },
    { name: 'rate', type: 'float' },
  ],
});

const carInv = uniformOf(worldUniforms.wsCarInv, 'mat4');
const carBox = uniformOf(worldUniforms.wsCarBox, 'vec3');
/**
 * How wet rain running down an upright face (a wall, a barrier, a trunk) leaves it, 0..1: streaks in the plan's own noise,
 * so they run straight down whichever way the face looks. Nothing under an overhang, nor on the car (it moves through the
 * noise).
 */
const wetRuns = Fn(([wp, faceY, far]: [V3, F, F]) => {
  const out = float(0).toVar();
  const c = abs(carInv.mul(vec4(wp, 1)).xyz).toVar();
  const onCar = c.x
    .lessThan(carBox.z.add(0.3))
    .and(c.y.lessThan(carBox.y.add(0.3)))
    .and(c.z.lessThan(carBox.x.add(0.3)));
  If(onCar.not(), () => {
    const q = wp.xz.mul(4.5).add(vec2(0.13, -0.09).mul(wp.y)).toVar();
    const run = smoothstep(
      0.36,
      0.64,
      vnoise(q)
        .mul(0.65)
        .add(vnoise(q.mul(3.1).add(19.7)).mul(0.35)),
    );
    out.assign(
      mix(0.68, 1, mix(run, 0.5, smoothstep(25, 70, far))).mul(
        smoothstep(-0.6, -0.15, faceY),
      ),
    );
  });
  return out;
}).setLayout({
  name: 'wsWetRuns',
  type: 'float',
  inputs: [
    { name: 'wp', type: 'vec3' },
    { name: 'faceY', type: 'float' },
    { name: 'far', type: 'float' },
  ],
});

/** How much of the sky along `dir` the trees and the land round the car hide, 0..1 (`wsTreesAt`). */
const treesAt = Fn(([dir, soft]: [V3, F]) => {
  // (the noise runs on a circle: it meets itself all the way round)
  const h = dir.xz.div(max(length(dir.xz), 1e-4)).toVar();
  const az = atan(h.y, h.x.add(1e-6))
    .mul(TREE_LINE / (2 * Math.PI))
    .add(TREE_LINE)
    .toVar();
  const high = (i: unknown): F => {
    const n = int(i as never)
      .mod(TREE_LINE)
      .toVar();
    const four = ws.treeLine.element(n.div(4)) as unknown as V4;
    const m = n.mod(4).toVar();
    return m
      .lessThan(2)
      .select(
        m.equal(0).select(four.x, four.y),
        m.equal(2).select(four.z, four.w),
      ) as unknown as F;
  };
  const top = mix(high(floor(az)), high(floor(az).add(1)), fract(az)).toVar();
  // (crowns: a ragged edge)
  top.mulAssign(
    vnoise(h.mul(9.7) as unknown as V2)
      .mul(0.65)
      .add(vnoise(h.mul(32) as unknown as V2).mul(0.35))
      .mul(0.5)
      .add(0.75),
  );
  const el = asin(clamp(dir.y, -1, 1)).toVar();
  // (sky between the leaves, more of it towards the top)
  const leaf = smoothstep(
    0.2,
    0.75,
    vnoise(h.mul(el.mul(46).add(46)) as unknown as V2),
  );
  return float(1)
    .sub(smoothstep(top.sub(soft), top.add(soft), el))
    .mul(
      mix(
        1,
        leaf.mul(0.55).add(0.45),
        smoothstep(0.3, 0.9, el.div(max(top, 0.01))),
      ),
    );
}).setLayout({
  name: 'wsTreesAt',
  type: 'float',
  inputs: [
    { name: 'dir', type: 'vec3' },
    { name: 'soft', type: 'float' },
  ],
});

/** The player's car in a wet road's mirror: how much of it hides the sky, how bright it is against it (`wsCarAt`). */
const carAt = Fn(([wp, dir]: [V3, V3]) => {
  const out = vec2(0).toVar();
  const o = carInv.mul(vec4(wp, 1)).xyz.toVar();
  If(dot(o.xz, o.xz).lessThan(100), () => {
    const d = carInv.mul(vec4(dir, 0)).xyz.toVar();
    d.addAssign(step(vec3(0), d).mul(2).sub(1).mul(1e-4));
    const size = vec3(carBox.z, carBox.y.mul(0.5), carBox.x).toVar();
    const mid = o
      .sub(vec3(0, size.y, 0))
      .div(d)
      .toVar();
    const reach = size.div(abs(d)).toVar();
    const a = mid.negate().sub(reach).toVar();
    const b = reach.sub(mid).toVar();
    const from = max(max(a.x, a.y), max(a.z, 0)).toVar();
    const to = min(b.x, min(b.y, b.z)).toVar();
    If(to.greaterThan(from), () => {
      // (how far inside the ray passes: soft edges, and the cabin narrower than the body)
      const p = o.add(d.mul(from.add(to).mul(0.5)));
      const e = size.sub(abs(p.sub(vec3(0, size.y, 0)))).toVar();
      const up = o.y.add(d.y.mul(from)).div(carBox.y).toVar();
      const cabin = smoothstep(0.5, 0.85, up).toVar();
      const inside = min(
        e.y,
        min(e.x.sub(cabin.mul(0.15)), e.z.sub(cabin.mul(0.9))),
      );
      out.assign(
        vec2(
          smoothstep(0, 0.45, inside),
          mix(0.12, 0.55, smoothstep(0.08, 0.35, up)).mul(
            float(1).sub(cabin.mul(0.5)),
          ),
        ),
      );
    });
  });
  return out;
}).setLayout({
  name: 'wsCarAt',
  type: 'vec2',
  inputs: [
    { name: 'wp', type: 'vec3' },
    { name: 'dir', type: 'vec3' },
  ],
});

export function wetPhysical(node: NodeMaterial): void {
  const defs = definesOf(node);
  const gloss = Number(defs.RALLY_WET ?? 0.55);
  /** Ferns, weeds, corn, vines, a mown lawn: a plant all over. */
  const leaf = 'RALLY_FOLIAGE' in defs || 'WS_PLANTS' in defs;
  const film = shared('float', 'wetFilm');
  const pool = shared('float', 'wetPool');
  const deep = shared('float', 'wetDeep');
  const flat = shared('vec3', 'wetFlat');
  const hit = shared('float', 'wetHit');
  const wp = positionWorld as unknown as V3;
  const face = wetFace(node);
  const water = (): Water | undefined =>
    waterOf.get(node) ??
    ('RALLY_PUDDLES' in defs
      ? {
          // (a paved road's slope: water runs off it; gravel holds it in its holes)
          at: (p, w) => {
            const n = face.world;
            const slope =
              gloss < 0.3 ? length(n.xz).div(max(n.y, 0.1)) : float(0);
            return puddle(p.xz, w, slope as unknown as F) as unknown as V3;
          },
        }
      : undefined);

  /** Roads and paths: rain hits them hard, and their film throws a lamp's light on, away from the driver. */
  const paved = 'RALLY_WET' in defs;
  const splashes = paved && rainHits.on;
  if (paved)
    lampBack.set(
      node,
      () =>
        float(1)
          .sub(film.mul(0.55))
          .mul(float(1).sub(pool.mul(0.7))) as unknown as F,
    );

  after(node, 'setupVariants', () => {
    film.assign(0);
    pool.assign(0);
    if (splashes) hit.assign(0);
    const amount = wetAt();
    If(amount.greaterThan(0), () => {
      const up = smoothstep(0.1, 0.85, face.world.y).toVar();
      // Rain soaks what it falls on within minutes: a road or a wall is as dark in light rain as in a downpour (plants are not).
      // (a fog only dampens)
      const rained = smoothstep(0.25, 0.45, amount).toVar();
      const soaked = min(amount.mul(rained.mul(0.35).add(1)), 1).toVar();
      const w = (paved ? soaked : amount).mul(mix(0.3, 1, up)).toVar();
      const porous = smoothstep(0.35, 0.9, roughness)
        .mul(float(1).sub(metalness))
        .toVar();
      if (!leaf)
        If(porous.greaterThan(0).and(up.lessThan(1)), () => {
          const runs = wetRuns(
            wp,
            face.world.y as unknown as F,
            camDistance() as unknown as F,
          );
          w.assign(
            max(w, mix(porous.mul(soaked).mul(rained).mul(runs), w, up)),
          );
        });
      const soaks = porous.mul(0.55).toVar();
      const held = w
        .mul(up)
        .mul((1 - gloss) * 0.8)
        .toVar();
      const shine = w.toVar();
      if (leaf || plantsOn.has(node)) {
        // (blades stand every way: no film lies over them)
        const plants = (leaf ? float(1) : clamp(plantShare, 0, 1)).toVar();
        held.mulAssign(float(1).sub(plants.mul(0.8)));
        shine.mulAssign(float(1).sub(plants.mul(0.6)));
        dye((c) =>
          mix(c.mul(float(1).sub(soaks.mul(w))), plantSoak(c, w), plants),
        );
      } else dye((c) => c.mul(float(1).sub(soaks.mul(w))));
      roughness.assign(
        mix(roughness, min(roughness, mix(0.6, gloss, up)), shine),
      );
      film.assign(held);
      wetMore.get(node)?.(
        w as unknown as F,
        up as unknown as F,
        amount as unknown as F,
      );
      if (splashes)
        If(ws.wet.y.greaterThan(0).and(camDistance().lessThan(HIT_FAR)), () => {
          hit.assign(
            hits(
              wp.xz as unknown as V2,
              clamp(ws.wet.y.div(8), 0, 1)
                .mul(0.6)
                .mul(
                  float(1).sub(
                    canopyCoverByVertex(wp.xz as unknown as V2).mul(CROWN_DRY),
                  ),
                ) as unknown as F,
            )
              .mul(w)
              .mul(float(1).sub(smoothstep(4, HIT_FAR, camDistance()))),
          );
        });
      const stands = water();
      if (!stands) return;
      const s = vec3(0).toVar();
      If(ws.puddles.greaterThan(0.5), () => {
        s.assign(stands.at(wp, amount).mul(up));
      });
      dye((c) => c.mul(float(1).sub(porous.mul(s.z).mul(0.22))));
      roughness.assign(
        mix(roughness, min(roughness, gloss + 0.1), s.z.mul(0.7)),
      );
      If(s.x.greaterThan(0), () => {
        const rate = clamp(ws.wet.y.div(8), 0, 1).toVar();
        dye((c) => c.mul(float(1).sub(s.y.mul(0.3).add(0.3).mul(s.x))));
        if (stands.level)
          dye((c) => mix(c, vec3(...SILT), s.x.mul(s.y.mul(0.35).add(0.6))));
        roughness.assign(
          mix(
            roughness,
            mix(stands.level ? 0.16 : 0.2, 0.06, s.y).add(rate.mul(0.05)),
            s.x,
          ),
        );
        pool.assign(s.x);
        deep.assign(s.y);
        const n = (stands.level ? vec3(0, 1, 0) : faceWorld).toVar();
        const near = float(1)
          .sub(smoothstep(8, 26, camDistance()))
          .toVar();
        If(rate.greaterThan(0).and(near.greaterThan(0)), () => {
          const r = ripples(wp.xz as unknown as V2, rate.mul(0.9) as never).mul(
            near.mul(0.17).mul(s.y.mul(0.65).add(0.35)),
          );
          n.addAssign(vec3(r.x, 0, r.y));
        });
        flat.assign(cameraViewMatrix.mul(vec4(n, 0)).xyz);
      });
    });
  });
  wrapNormal(node, (n) =>
    normalize(mix(normalize(mix(n, face.view, film)), flat, pool)),
  );
  const end = lightEnd.get(node) ?? [];
  /** How much of a mirror the film alone is: a tight wet asphalt, not a gravel. */
  const smooth = Math.max(0, Math.min(1, (0.4 - gloss) / 0.2));
  if (splashes)
    end.push((light) => {
      If(hit.greaterThan(0), () => {
        (light.indirectSpecular as Assignable<V3>).addAssign(
          lowSky(1.6)
            .mul(hit)
            .mul(
              ws.haze.w.greaterThan(0.5).select(float(HIT_LIGHT), HIT_NIGHT),
            ),
        );
      });
    });
  end.push((light) => {
    const stands = water();
    if (!stands) return;
    const scale = (to: V3, by: unknown) => (to as Assignable<V3>).mulAssign(by);
    If(pool.greaterThan(0), () => {
      const view = positionViewDirection as unknown as V3;
      const cosine = saturate(dot(normalView, view)).toVar();
      const fresnel = pow(float(1).sub(cosine), 5).mul(0.98).add(0.02);
      const ray = cameraViewMatrix
        .transpose()
        .mul(vec4(reflect(view.negate(), normalView), 0))
        .xyz.toVar();
      const high = max(ray.y, 0).toVar();
      const sky = lowSky(1.6)
        .mul(mix(1, 0.3, smoothstep(0.05, 0.8, high)))
        .mul(mix(0.45, 1, smoothstep(0.02, 0.2, high)))
        .toVar();
      const clear =
        1 -
        0.5 *
          ('RALLY_WET' in defs
            ? Math.min(1, Math.max(0, (gloss - 0.2) / 0.2)) ** 2 *
              (3 - 2 * Math.min(1, Math.max(0, (gloss - 0.2) / 0.2)))
            : 0);
      const mirror = float(0.4).toVar();
      if (stands.level) {
        // Brown water: looking down its own colour, at a glance the sky over the tree line.
        const graze = smoothstep(0.5, 0.92, float(1).sub(cosine)).toVar();
        scale(light.indirectDiffuse, float(1).sub(pool.mul(0.5)));
        const az = atan(ray.z, ray.x).mul(7).toVar();
        const i = floor(az).toVar();
        const h = (x: unknown) =>
          fract(sin((x as F).mul(127.1)).mul(43758.5453));
        const top = mix(h(i), h(i.add(1)), smoothstep(0, 1, az.sub(i)))
          .mul(0.24)
          .add(0.1)
          .toVar();
        const tree = float(1)
          .sub(smoothstep(top.sub(0.025), top.add(0.025), high))
          .toVar();
        const gap = smoothstep(0.55, 0.85, h(floor(az.mul(6)).mul(2.45)));
        sky.mulAssign(mix(1, mix(0.12, 0.45, gap), tree));
        scale(
          light.indirectSpecular,
          float(1).sub(
            pool.mul(
              mix(0.75, tree.mul(0.9).mul(float(1).sub(gap.mul(0.4))), graze),
            ),
          ),
        );
        mirror.assign(mix(0.4, 0.9, graze));
      }
      (light.indirectSpecular as Assignable<V3>).addAssign(
        sky
          .mul(fresnel)
          .mul(pool)
          .mul(mix(0.3, 0.75, deep))
          .mul(mirror)
          .mul(clear),
      );
    });
    // What stands round the car, in the puddles and smeared in the film on a wet road (what the last picture shows of
    // it lies over this: wet-mirror.ts).
    if (!stands.level) {
      const share = max(pool, film.mul(0.7 * smooth)).toVar();
      If(share.greaterThan(0.04).and(ws.treeTone.w.greaterThan(0)), () => {
        const ray = cameraViewMatrix
          .transpose()
          .mul(
            vec4(
              reflect(
                (positionViewDirection as unknown as V3).negate(),
                normalView,
              ),
              0,
            ),
          )
          .xyz.toVar();
        const trees = mix(
          vec3(1),
          ws.treeTone.xyz,
          treesAt(ray as unknown as V3, mix(0.22, 0.06, pool) as unknown as F),
        );
        const car = carAt(wp, ray as unknown as V3).toVar();
        scale(
          light.indirectSpecular,
          mix(
            vec3(1),
            mix(trees, vec3(car.y), car.x),
            share.mul(ws.treeTone.w),
          ),
        );
      });
      // The sun on wet asphalt (not gravel): the stones' wet tops glitter, the water between them lies every way; not one white sheet.
      if ('RALLY_WET' in defs && !('GR_LAYER' in defs))
        If(ws.haze.w.greaterThan(0.5).and(film.greaterThan(0)), () => {
          const grit = smoothstep(
            0.52,
            0.8,
            vnoise(wp.xz.mul(95) as unknown as V2),
          );
          const glitter = mix(
            grit.mul(0.9).add(0.06),
            0.22,
            smoothstep(5, 22, camDistance()),
          );
          scale(
            light.directSpecular,
            mix(1, glitter, saturate(film.mul(1.3)).mul(float(1).sub(pool))),
          );
        });
    }
    if (!mirrors() || stands.wide) return;
    // What stands round the water, mirrored in it (wet-mirror.ts): sharp in a puddle, smeared in the film on the road.
    const show = (n: V3, share: F, blur: number, soft: boolean, much: number) =>
      If(share.greaterThan(0.04), () => {
        const view = positionViewDirection as unknown as V3;
        const ray = cameraViewMatrix
          .transpose()
          .mul(vec4(reflect(view.negate(), n), 0))
          .xyz.toVar();
        // Never into the road, and from a little above it: in a dip the water would mirror the road's own rise, darker
        // with every frame.
        ray.addAssign(
          faceWorld.mul(max(float(0.02).sub(dot(ray, faceWorld)), 0)),
        );
        const from = wp.add(faceWorld.mul(camDistance().mul(0.003).add(0.03)));
        const seen = mirrored(
          from as unknown as V3,
          normalize(ray) as unknown as V3,
          blur,
          soft,
        ).toVar();
        const fresnel = pow(float(1).sub(saturate(dot(n, view))), 5)
          .mul(0.98)
          .add(0.02)
          .mul(much);
        const spec = light.indirectSpecular as unknown as V3;
        (light.indirectSpecular as Assignable<V3>).assign(
          mix(spec, seen.rgb.mul(fresnel), seen.a.mul(share)) as never,
        );
      });
    if (smooth > 0)
      show(
        face.view as unknown as V3,
        film.mul(smooth).mul(float(1).sub(pool)).toVar() as unknown as F,
        3.5,
        true,
        0.6,
      );
    show(normalView as unknown as V3, pool as unknown as F, 1, false, 1);
  });
  lightEnd.set(node, end);
}

/** Leaves, cards and other plain materials: a little darker, a ground card where and how its field is. */
export function wetLambert(node: NodeMaterial, card: boolean): void {
  // (plants on the ground keep to its dry places; not worth the search on a tree's leaves)
  const standing = 'RALLY_GROUND' in definesOf(node);
  after(node, 'setupVariants', () => {
    if (card) {
      cardWet.assign(wetAt().mul(frontFacing.select(float(1), float(0.3))));
      diffuseColor.rgb.assign(
        plantSoak(diffuseColor.rgb as unknown as V3, cardWet) as never,
      );
    } else
      diffuseColor.rgb.assign(
        plantSoak(
          diffuseColor.rgb as unknown as V3,
          standing ? wetAt() : ws.wet.x,
          standing,
        ) as never,
      );
  });
}

/** Changes the finished normal (view space) of a material, whatever makes it. */
export function wrapNormal(node: NodeMaterial, f: (n: V3) => unknown): void {
  const h = hooked(node);
  const own = h.setupNormal.bind(node);
  h.setupNormal = (b) => {
    // (in a function of its own: the normal is built apart from the rest, a variable would land in both)
    const n = own(b) as V3;
    return Fn(() => vec3(f(vec3(n).toVar() as unknown as V3) as never))();
  };
}
