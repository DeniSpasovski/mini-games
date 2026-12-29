import type { Matrix4, SpotLight, Texture, Vector3 } from 'three';
import { DoubleSide, Vector4 } from 'three';
import {
  SpotLightNode,
  type Node,
  type NodeBuilder,
  type NodeMaterial,
} from 'three/webgpu';
import {
  abs,
  asin,
  atan,
  attribute,
  cameraWorldMatrix,
  clamp,
  clearcoat,
  clearcoatRoughness,
  cos,
  cross,
  dFdx,
  dFdy,
  diffuseColor,
  Discard,
  dot,
  exp,
  faceDirection,
  float,
  floor,
  Fn,
  fract,
  frontFacing,
  fwidth,
  If,
  int,
  length,
  lightPosition,
  lightTargetPosition,
  Loop,
  materialEmissive,
  materialReference,
  max,
  metalness,
  min,
  mix,
  modelViewMatrix,
  normalize,
  normalView,
  normalViewGeometry,
  normalWorldGeometry,
  positionGeometry,
  positionView,
  positionViewDirection,
  positionWorld,
  pow,
  reflect,
  roughness,
  saturate,
  select,
  sign,
  sin,
  smoothstep,
  specularColor,
  sqrt,
  step,
  uniform,
  uniformArray,
  uv,
  vec2,
  vec3,
  vec4,
  renderGroup,
  vertexColor,
} from 'three/tsl';
import {
  carSurroundUniforms,
  SURROUND_BANDS,
  SURROUND_BLUR,
  SURROUND_RANGE,
  SURROUND_ROWS,
} from '../car-reflections';
import {
  carEnvStrength,
  HEAD_UNITS,
  HEAD_WALL_RAYS,
  HEAD_WALL_STEP,
  LOW_BEAM,
  worldUniforms,
} from '../world-shading';
import { camDistance, shared, type Assignable } from './ground';
import {
  after,
  gradientNoise,
  plainColour,
} from '../../../../shared/gpu/hooks';
import { liveTexture } from '../../../../shared/gpu/shell';
import { definesOf, lampHooks, lightEnd } from './lights';
import { dye, lowSky, wetFace, wetMore, wrapNormal } from './wet';
import {
  mapOf,
  uniformOf,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

/**
 * The cars (WebGPU): road dirt, worn paint and rain on the body (`CAR_DIRT`, the beads of `WET_PHYSICAL`), what stands
 * round the car in its paint and glass (`CAR_SURROUND_PARS`), the lamps' own glow, the tyres' levels and the low beam
 * (`LOW_BEAM_PARS`). What each term is for and where its numbers come from: engine/world-shading.ts.
 */

type M4 = Node<'mat4'> & { element(i: unknown): V4 };
const colour = diffuseColor as unknown as {
  rgb: Assignable<V3>;
  a: Assignable<F>;
};
const inv = (x: unknown): F => float(1).sub(x as F) as unknown as F;
const mul = (a: unknown, b: unknown): V4 =>
  (a as M4).mul(b as V4) as unknown as V4;

const u = worldUniforms;
const car = {
  dirt: uniformOf(u.wsCarDirt, 'vec4'),
  inv: uniformOf(u.wsCarInv, 'mat4'),
  box: uniformOf(u.wsCarBox, 'vec3'),
  wheel: uniformOf(u.wsCarWheel, 'vec4'),
  wipe: (u.wsCarWipe.value as Matrix4[]).map((m) =>
    uniformOf({ value: m }, 'mat4'),
  ),
};

// --- noise of the dirt (its own: the pattern a car's dirt has had all along) ---------------------------------------

const hash = Fn(([i]: [V2]) =>
  fract(sin(dot(i, vec2(127.1, 311.7))).mul(43758.5453)),
).setLayout({
  name: 'wsDirtH',
  type: 'float',
  inputs: [{ name: 'i', type: 'vec2' }],
}) as unknown as (i: unknown) => F;
const noise1 = Fn(([p]: [V2]) => {
  const i = floor(p).toVar();
  const f = p.sub(i).toVar();
  f.assign(f.mul(f).mul(f.mul(-2).add(3)));
  return mix(
    mix(hash(i), hash(i.add(vec2(1, 0))), f.x),
    mix(hash(i.add(vec2(0, 1))), hash(i.add(1)), f.x),
    f.y,
  );
}).setLayout({
  name: 'wsDirtN',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
}) as unknown as (p: unknown) => F;
const turned = (p: V2): V2 =>
  vec2(
    p.x.mul(0.8).add(p.y.mul(0.6)),
    p.y.mul(0.8).sub(p.x.mul(0.6)),
  ) as unknown as V2;
/** Three turned octaves. */
const noise3 = Fn(([p]: [V2]) => {
  const a = noise1(p).toVar();
  const q = turned(p).mul(2.03).add(17.3).toVar();
  a.addAssign(noise1(q).mul(0.5));
  q.assign(
    turned(q as unknown as V2)
      .mul(2.01)
      .add(31.7),
  );
  a.addAssign(noise1(q).mul(0.25));
  return a.div(1.75);
}).setLayout({
  name: 'wsDirtF',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
}) as unknown as (p: unknown) => F;
/** Round spots in a share `density` of the cells of p; `aa` = cells a pixel. */
const spots = Fn(([p, density, size, aa]: [V2, F, F, F]) => {
  const i = floor(p).toVar();
  const h = hash(i.add(0.37)).toVar();
  const mean = density.mul(2).mul(size).mul(size).mul(0.6).toVar();
  const blur = smoothstep(0.3, 0.9, aa).toVar();
  const out = mean.mul(blur).toVar();
  If(h.lessThan(density), () => {
    const c = vec2(hash(i.add(3.7)), hash(i.add(9.1)))
      .mul(2)
      .sub(1)
      .mul(float(0.5).sub(size))
      .add(0.5);
    const r = size.mul(fract(h.mul(7.13)).mul(0.55).add(0.45)).toVar();
    const d = p.sub(i).sub(c).toVar();
    const e = length(d).mul(
      hash(i.add(floor(atan(d.y, d.x).mul(1.6))))
        .mul(0.3)
        .add(0.85),
    );
    const soft = aa.mul(0.6);
    out.assign(mix(inv(smoothstep(r.sub(soft), r.add(soft), e)), mean, blur));
  });
  return out;
}).setLayout({
  name: 'wsDirtSpots',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'density', type: 'float' },
    { name: 'size', type: 'float' },
    { name: 'aa', type: 'float' },
  ],
}) as unknown as (
  p: unknown,
  density: unknown,
  size: unknown,
  aa: unknown,
) => F;

/** How surely `p` (car space) is on glass a wiper sweeps (`wiperSweep` in cars/shared/wipers.ts packs `w`). */
const wiped = Fn(([p, w]: [V3, M4]) => {
  const c = [0, 1, 2, 3].map((i) => vec4(w.element(int(i)) as never).toVar());
  const out = float(0).toVar();
  If(c[0].w.greaterThan(0), () => {
    const v = p.sub(c[0].xyz).toVar();
    v.subAssign(c[1].xyz.mul(dot(v, c[1].xyz)));
    const r = length(v).toVar();
    const a = atan(dot(v, c[3].xyz), dot(v, c[2].xyz))
      .sub(c[3].w.mul(clamp(r.sub(c[1].w).div(c[2].w.sub(c[1].w)), 0, 1)))
      .toVar();
    const e = float(0.015).div(max(r, 0.05)).toVar();
    out.assign(
      smoothstep(c[1].w.sub(0.03), c[1].w, r)
        .mul(inv(smoothstep(c[2].w, c[2].w.add(0.03), r)))
        .mul(smoothstep(e.negate(), e, a))
        .mul(inv(smoothstep(c[0].w.sub(e), c[0].w.add(e), a))),
    );
  });
  return out;
}).setLayout({
  name: 'wsWiped',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec3' },
    { name: 'w', type: 'mat4' },
  ],
}) as unknown as (p: unknown, w: unknown) => F;

const grey = (c: V3): V3 =>
  vec3(dot(c, vec3(0.3, 0.59, 0.11))) as unknown as V3;

/** Dirt over what three has worked out of the material: matte, no metal, no clear coat left on it. */
function cover(c: unknown, a: unknown, rough: number): void {
  const k = a as F;
  dye((x) => mix(x, c as V3, k));
  roughness.assign(mix(roughness, rough, k));
  metalness.mulAssign(inv(k));
  specularColor.assign(mix(specularColor, vec3(0.04), k));
}

/** Road dirt, dust on the glass, worn paint. */
export function carDirt(node: NodeMaterial): void {
  const defs = definesOf(node);
  const glass = 'RALLY_CAR_GLASS' in defs;
  const swipe = shared('float', 'carSwipe');
  const turn = shared('float', 'carGlassTurn');
  const { dirt, box, wheel } = car;
  const level = dirt.w;
  after(node, 'setupVariants', () => {
    swipe.assign(0);
    turn.assign(1);
    const cp = mul(car.inv, vec4(positionWorld, 1)).xyz.toVar();
    // Metres per pixel here, for the spots' blur.
    const px = length(fwidth(cp)).toVar();
    const dull = float(0).toVar();
    const chip = float(0).toVar();
    const scuff = float(0).toVar();
    const a = float(0).toVar();
    If(level.greaterThan(0).or(wheel.w.greaterThan(0)), () => {
      const face =
        (node as unknown as { side: number }).side === DoubleSide
          ? faceDirection
          : float(1);
      const n = normalize(
        mul(car.inv, vec4(normalWorldGeometry.mul(face), 0)).xyz,
      ).toVar();
      const h = cp.y.div(box.y).toVar();
      const rear = clamp(cp.z.negate().div(box.x), 0, 1).toVar();
      // The nearer wheel: how far behind it (+) and how far from its centre.
      const r = wheel.z;
      const az = abs(cp.z.sub(wheel.x))
        .lessThan(abs(cp.z.sub(wheel.y)))
        .select(wheel.x, wheel.y);
      const wd = vec2(az.sub(cp.z), cp.y.sub(r)).toVar();
      const wr = length(wd).toVar();
      const outer = smoothstep(
        box.z.sub(0.4),
        box.z.sub(0.12),
        abs(cp.x),
      ).toVar();
      const flank = smoothstep(0.3, 0.7, abs(n.x)).toVar();
      // Arch lip: the band just outside the tyre, over the top half of the wheel, on the outer skin.
      const lip = inv(smoothstep(0.05, 0.14, abs(wr.sub(r).sub(0.1))))
        .mul(smoothstep(r.mul(0.45), r.mul(0.9), cp.y))
        .mul(outer)
        .toVar();
      // The fan the tyre throws back and up.
      const fan = smoothstep(r.mul(0.55), r.mul(1.05), wd.x)
        .mul(inv(smoothstep(r.add(0.25), r.add(1.1), wr)))
        .mul(inv(smoothstep(r.mul(1.3), r.mul(2.1), cp.y)))
        .mul(max(outer.mul(flank), inv(smoothstep(-0.8, -0.3, n.z))))
        .toVar();
      if (glass) {
        // Some models' glass has its normals facing into the cabin: turned out, or a dust film on it stays dark.
        const middle = wheel.x.add(wheel.y).mul(0.5).toVar();
        const cabin = vec3(0, box.y.mul(0.45), middle);
        If(dot(n, cp.sub(cabin)).lessThan(0), () => {
          turn.assign(-1);
          n.assign(n.negate());
        });
        const side = smoothstep(0.45, 0.8, abs(n.x)).toVar();
        const split = middle.sub(0.35);
        const back = inv(side).mul(step(cp.z, split)).toVar();
        const front = inv(side)
          .mul(inv(step(cp.z, split)))
          .toVar();
        const foot = box.y.mul(0.64).toVar();
        const up = cp.y.sub(foot).mul(1.8).toVar();
        // The car's own wipers where it has them, else two arcs from the scuttle.
        const swept = float(0).toVar();
        const w0 = vec4(
          (car.wipe[0] as unknown as M4).element(int(0)) as never,
        ).w;
        If(w0.greaterThan(0), () => {
          swept.assign(
            max(
              max(wiped(cp, car.wipe[0]), wiped(cp, car.wipe[1])),
              wiped(cp, car.wipe[2]),
            ),
          );
        }).Else(() => {
          const wa = length(vec2(cp.x.add(box.z.mul(0.08)), up));
          const wb = length(vec2(cp.x.sub(box.z.mul(0.55)), up));
          swept.assign(
            max(
              inv(smoothstep(0.48, 0.56, wa)),
              inv(smoothstep(0.42, 0.5, wb)),
            ).mul(step(foot.sub(0.02), cp.y)),
          );
        });
        swipe.assign(front.mul(swept));
        If(level.greaterThan(0), () => {
          // A dry film everywhere, thick on the rear screen, on the windscreen only outside the wipers' arcs.
          const grain = noise3(
            vec2(cp.z.add(cp.x), cp.y.add(cp.x.mul(0.5))).mul(30),
          ).toVar();
          const patch = noise3(cp.zy.mul(2).add(cp.x.mul(1.7))).toVar();
          const g = float(0.18)
            .add(
              back.mul(patch.mul(0.25).add(0.7)).mul(
                inv(smoothstep(0.6, 0.9, h))
                  .mul(0.25)
                  .add(0.75),
              ),
            )
            .add(
              side.mul(
                inv(smoothstep(0.55, 0.8, h))
                  .mul(0.3)
                  .add(0.15)
                  .add(smoothstep(0.2, 1, rear).mul(0.25)),
              ),
            )
            .add(front.mul(inv(swept)).mul(0.45))
            .mul(level)
            .mul(grain.mul(0.5).add(0.75))
            .mul(inv(front.mul(swept).mul(0.85)));
          a.assign(clamp(g, 0, 0.9));
          const dust = mix(dirt.rgb, grey(dirt.rgb as unknown as V3), 0.35).mul(
            1.5,
          );
          cover(dust, a, 0.85);
          colour.a.assign(mix(colour.a, 1, a));
        });
      } else {
        If(level.greaterThan(0), () => {
          const patch = noise3(cp.zy.mul(2.3).add(cp.x.mul(1.7))).toVar();
          const grain = noise3(
            vec2(cp.z.add(cp.x), cp.y.add(cp.x.mul(0.5))).mul(38),
          ).toVar();
          // Low band: ragged top edge, reaching higher with the dirt.
          const edge = noise3(
            vec2(cp.z.mul(6).add(cp.x.mul(3)), cp.y.mul(1.5)),
          );
          const low = inv(
            smoothstep(0.06, edge.mul(level).mul(0.34).add(0.26), h),
          );
          const side = abs(n.x).mul(
            smoothstep(0.2, 1, rear.add(0.3)).mul(0.7).add(0.3),
          );
          const back = inv(smoothstep(-0.75, -0.25, n.z))
            .mul(smoothstep(0.5, 0.95, rear))
            .mul(patch.mul(0.45).add(0.4));
          // Upright streaks: on the flanks along z, on the tail along x; fading out upwards.
          const along = abs(n.x).greaterThan(abs(n.z)).select(cp.z, cp.x);
          const run = smoothstep(
            0.55,
            0.85,
            noise1(
              vec2(
                along
                  .mul(16)
                  .add(noise1(vec2(cp.y.mul(3), along.mul(2))).mul(4)),
                cp.y.mul(1.3),
              ),
            ),
          )
            .mul(inv(smoothstep(0.25, 0.75, h)))
            .mul(inv(smoothstep(0.35, 0.6, abs(n.y))))
            .mul(
              max(
                inv(smoothstep(-0.7, -0.3, n.z)),
                smoothstep(0, 0.5, rear.add(0.2)),
              )
                .mul(0.65)
                .add(0.35),
            );
          // Dried drops behind the wheels: coarse and fine, thinning out away from the wheel.
          const drops = spots(
            vec2(cp.z.add(cp.x), cp.y).mul(70),
            fan.mul(0.55),
            float(0.32),
            px.mul(70),
          ).add(
            spots(
              vec2(cp.z.sub(cp.x), cp.y).mul(160).add(5),
              fan.mul(0.6),
              float(0.3),
              px.mul(160),
            ).mul(0.7),
          );
          a.assign(
            low
              .mul(patch.mul(0.5).add(0.5))
              .mul(side.mul(0.4).add(0.6))
              .add(back)
              .add(fan.mul(patch).mul(0.35))
              .add(run.mul(level.mul(0.4).add(0.35)))
              .add(drops)
              .mul(level)
              .mul(grain.mul(0.3).add(0.85)),
          );
          a.assign(clamp(a, 0, 0.92));
          const mud = dirt.rgb.mul(patch.mul(0.4).add(0.75));
          dye((x) => mix(x, mud, a));
          // Dry dust on the tops: paler, an even film with a fine grain, the bonnet's front edge the cleanest.
          const film = smoothstep(0.55, 0.9, n.y)
            .mul(grain.mul(0.35).add(0.65))
            .mul(
              inv(smoothstep(-0.6, 0.9, cp.z.div(box.x)))
                .mul(0.65)
                .add(0.35),
            )
            .mul(patch.mul(0.3).add(0.7))
            .mul(smoothstep(0, 0.6, level).mul(0.38))
            .toVar();
          const dust = mix(dirt.rgb, grey(dirt.rgb as unknown as V3), 0.35).mul(
            1.6,
          );
          dye((x) => mix(x, dust, film));
          a.assign(max(a, film));
          roughness.assign(mix(roughness, 0.9, a));
          metalness.mulAssign(inv(a));
          specularColor.assign(mix(specularColor, vec3(0.04), a));
        });
        if ('RALLY_CAR_PAINT' in defs)
          If(wheel.w.greaterThan(0), () => {
            // Not on an atlas' matte patch (plastic arch extensions: roughness 1).
            const w = wheel.w
              .mul(inv(smoothstep(0.93, 0.98, roughness)))
              .toVar();
            const low = inv(smoothstep(0.3, 0.5, h)).toVar();
            const lead = smoothstep(box.x.sub(0.5), box.x.sub(0.2), cp.z);
            const front = smoothstep(0.25, 0.75, n.z)
              .mul(smoothstep(wheel.x.sub(0.3), wheel.x.add(0.4), cp.z))
              .mul(max(low, lead.mul(0.8)))
              .toVar();
            const sill = outer
              .mul(flank)
              .mul(inv(smoothstep(0.22, 0.42, h)))
              .toVar();
            const near = max(fan.mul(outer).mul(flank), lip).toVar();
            // Sandblasted gloss.
            dull.assign(
              w.mul(clamp(front.add(sill.mul(0.7)).add(near.mul(0.8)), 0, 1)),
            );
            // Chips: the plane the face looks along, 1-2 mm specks and rarer 3-5 mm ones.
            const an = abs(n).toVar();
            const plane = an.z
              .greaterThan(max(an.x, an.y))
              .select(cp.xy, an.x.greaterThan(an.y).select(cp.zy, cp.xz))
              .toVar();
            const many = w
              .mul(
                clamp(
                  front
                    .mul(
                      inv(smoothstep(0.1, 0.35, h))
                        .mul(0.6)
                        .add(0.4),
                    )
                    .add(sill.mul(0.3))
                    .add(near.mul(low).mul(0.6)),
                  0,
                  1,
                ),
              )
              .toVar();
            const coarse = plane.mul(70).add(11).toVar();
            const px70 = px.mul(70);
            chip.assign(
              max(
                spots(plane.mul(190), many.mul(0.28), float(0.3), px.mul(190)),
                spots(coarse, many.mul(0.07), float(0.28), px70),
              ),
            );
            const core = spots(
              coarse,
              many.mul(0.07),
              float(0.1),
              px70,
            ).toVar();
            // Scuffs: rubbed paint along the bumper corners and round the arch lips.
            const corner = smoothstep(0.15, 0.55, an.x)
              .mul(smoothstep(0.15, 0.5, an.z))
              .mul(low)
              .mul(
                max(
                  smoothstep(
                    wheel.x.add(r.mul(0.8)),
                    wheel.x.add(r.mul(1.6)),
                    cp.z,
                  ),
                  inv(
                    smoothstep(
                      wheel.y.sub(r.mul(1.6)),
                      wheel.y.sub(r.mul(0.8)),
                      cp.z,
                    ),
                  ),
                ),
              );
            const onLip = lip.greaterThan(0);
            const rub = smoothstep(
              0.5,
              0.8,
              noise3(
                vec2(
                  onLip.select(
                    atan(wd.y, wd.x).mul(r).mul(3),
                    cp.z.mul(1.5).add(cp.x),
                  ),
                  onLip.select(wr, cp.y).mul(45),
                ),
              ),
            );
            scuff.assign(w.mul(rub).mul(max(corner, lip)).mul(0.8));
            // Under the dirt.
            const under = inv(a.mul(0.85)).toVar();
            chip.mulAssign(under);
            core.mulAssign(under);
            scuff.mulAssign(under);
            const primer = mix(
              vec3(0.36, 0.36, 0.34),
              vec3(0.05, 0.05, 0.055),
              core,
            ).toVar();
            dye((x) => mix(x, x.mul(0.82).add(0.035), scuff));
            dye((x) => mix(x, primer, chip));
            const bare = max(chip, scuff).toVar();
            roughness.assign(max(roughness, bare.mul(0.6)));
            roughness.assign(
              mix(roughness, max(roughness, 0.6), dull.mul(0.5)),
            );
            metalness.mulAssign(inv(bare));
          });
      }
    });
    const coat = node as unknown as { clearcoat?: number };
    if ((coat.clearcoat ?? 0) > 0) {
      clearcoat.mulAssign(
        inv(a.mul(0.9))
          .mul(inv(chip))
          .mul(inv(scuff.mul(0.8)))
          .mul(inv(dull.mul(0.4))),
      );
      clearcoatRoughness.assign(
        mix(mix(clearcoatRoughness, 0.42, dull), 0.8, max(a, scuff)),
      );
    }
  });
  if (glass) wrapNormal(node, (n) => n.mul(select(turn.lessThan(0), -1, 1)));
}

/** Cells of the drops on the car, per metre. */
const BEADS = 44;

/**
 * Water beading on the paint: domed drops 3-9 mm on a ~2.3 cm grid in the car's own space (they ride with it), on the
 * roof, bonnet and boot, fewer on the flanks, where some have joined and run down in thin trails; each a tiny lens with a
 * sharp highlight that is gone a few metres away (from there it read as dust).
 */
export function carBeads(node: NodeMaterial): void {
  const defs = definesOf(node);
  const glass = 'RALLY_CAR_GLASS' in defs;
  const wipers = glass && 'RALLY_CAR_DIRT' in defs;
  const swipe = shared('float', 'carSwipe');
  const tilt = shared('vec3', 'carBeadTilt');
  const dome = shared('float', 'carBeadDome');
  const glint = shared('float', 'carBeadGlint');
  const ring = shared('float', 'carBeadRing');
  after(node, 'setupDiffuseColor', () => {
    tilt.assign(vec3(0));
    dome.assign(0);
    glint.assign(0);
    ring.assign(0);
  });
  wetMore.set(node, (w, up, rain) => {
    const o = positionGeometry;
    const top = up.greaterThan(0.5);
    const p = top
      .select(o.xz, vec2(o.z.add(o.x), o.y))
      .mul(BEADS)
      .toVar();
    const cell = floor(p).toVar();
    const at = p.sub(cell).toVar();
    const bead = vec3(0).toVar();
    // (upright windows hold more than paint; under the wipers only the drops landed since the last wipe)
    const share = (
      wipers
        ? mix(0.3, 0.5, up)
            .mul(rain)
            .mul(inv(swipe.mul(0.8)))
        : mix(0.16, 0.5, up).mul(w)
    ).toVar();
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const c = cell.add(vec2(i, j)).toVar();
        const h1 = hash(c).toVar();
        const h2 = fract(
          sin(dot(c, vec2(269.5, 183.3))).mul(43758.5453),
        ).toVar();
        const h3 = fract(h1.mul(17.13).add(h2.mul(3.7))).toVar();
        If(h3.lessThanEqual(share), () => {
          const d = vec2(h1, h2)
            .mul(0.7)
            .add(vec2(i, j))
            .add(0.15)
            .sub(at)
            .toVar();
          const r = h3.mul(0.42).add(0.14).toVar();
          const l = inv(length(d).div(r)).toVar();
          If(l.greaterThan(bead.z), () => {
            bead.assign(vec3(d.negate().div(r), l));
          });
        });
      }
    // Runs down the upright faces: a drop at the foot of each, its trail thinning out above it.
    If(ws.wet.y.greaterThan(0).and(up.lessThan(0.5)), () => {
      const x = o.z.add(o.x).mul(16).toVar();
      const id = floor(x).toVar();
      const h1 = hash(vec2(id, 3)).toVar();
      const h2 = hash(vec2(id, 71)).toVar();
      If(h2.lessThan(w.mul(1.3)), () => {
        const s = fract(
          o.y
            .mul(1.1)
            .add(ws.time.mul(h2.mul(0.5).add(0.12)))
            .add(h1.mul(7)),
        ).toVar();
        const bend = sin(o.y.mul(37).add(h1.mul(20))).mul(0.05);
        const across = x
          .sub(id)
          .sub(h1.mul(0.6).add(0.2))
          .sub(bend)
          .div(mix(0.05, 0.02, smoothstep(0, 0.05, s)))
          .toVar();
        const l = inv(abs(across))
          .mul(smoothstep(0, 0.012, s))
          .mul(inv(smoothstep(0.08, 0.4, s)))
          .toVar();
        If(l.greaterThan(bead.z), () => {
          bead.assign(vec3(across, 0, l));
        });
      });
    });
    If(bead.z.greaterThan(0), () => {
      dome.assign(smoothstep(0, 0.25, bead.z));
      const x = mul(modelViewMatrix, vec4(1, 0, 0, 0)).xyz.normalize();
      const z = mul(modelViewMatrix, vec4(0, 0, 1, 0)).xyz.normalize();
      tilt.assign(top.select(x.mul(bead.x).add(z.mul(bead.y)), z.mul(bead.x)));
      roughness.assign(mix(roughness, 0.03, dome));
      glint.assign(
        smoothstep(0.55, 0.85, bead.z)
          .mul(smoothstep(-0.2, 0.4, bead.y))
          .mul(inv(smoothstep(2, 6, camDistance()))),
      );
      if (glass) {
        // On a see-through window a drop shows by its rim and its glint.
        ring.assign(dome.mul(inv(bead.z)));
        diffuseColor.a.assign(
          max(diffuseColor.a, max(glint.mul(0.75), ring.mul(0.45))),
        );
      }
    });
  });
  wrapNormal(node, (n) =>
    normalize(mix(n, normalize(wetFace(node).view.add(tilt.mul(0.5))), dome)),
  );
  // The sky caught in the top of each drop: a small bright point (drops read as water, not dirt).
  const end = lightEnd.get(node) ?? [];
  end.push((l) => {
    (l.indirectSpecular as Assignable<V3>).addAssign(
      lowSky(1.6)
        .mul(glint.mul(0.35))
        .add(glass ? lowSky(1).mul(ring.mul(0.6)) : vec3(0)),
    );
  });
  lightEnd.set(node, end);
}

// --- what the paint reflects ------------------------------------------------------------------------------------------

const round = carSurroundUniforms;
const around = {
  map: mapOf(round.wsSurround),
  on: uniformOf(round.wsSurroundOn, 'vec2'),
  ground: uniformOf(round.wsEnvGround, 'float'),
};
const bandsOf = (a: V4, b: V4, x: F): F => {
  const at = clamp(x, 0, 7);
  return dot(
    a,
    max(vec4(0), inv(abs(at.sub(vec4(0, 1, 2, 3))) as unknown)),
  ).add(
    dot(b, max(vec4(0), inv(abs(at.sub(vec4(4, 5, 6, 7))) as unknown))),
  ) as unknown as F;
};

/** The sky's reflection with the car's surroundings laid over it (world/car-surround.ts). */
const surroundings = Fn(([sky, dir, rough]: [V3, V3, F]) => {
  const env = sky
    .mul(mix(around.ground, 1, smoothstep(-0.15, 0.05, dir.y)))
    .toVar();
  If(around.on.x.greaterThan(0), () => {
    const x = abs(dir.x).add(abs(dir.z)).lessThan(1e-5).select(1, dir.x);
    const at = atan(dir.z, x).mul(0.15915494).toVar();
    const f = clamp(sqrt(rough).mul(3.4).sub(0.3), 0, 3).toVar();
    const row = (block: number) =>
      vec4(
        around.map
          .sample(
            vec2(at, f.add(block * SURROUND_BLUR + 0.5).div(SURROUND_ROWS)),
          )
          .level(float(0)) as never,
      ).toVar() as unknown as V4;
    const [c0, c1, col] = [row(0), row(1), row(2)];
    const el = asin(clamp(dir.y, -1, 1)).toVar();
    // Band k is centred at (k + 0.5) bands up; a rough lobe averages over its neighbours too.
    const band = el
      .mul(SURROUND_BANDS / (Math.PI / 2))
      .sub(0.5)
      .toVar();
    const w = rough.mul(rough).mul(2.5).toVar();
    const cov = bandsOf(c0, c1, band.sub(w) as unknown as F)
      .add(bandsOf(c0, c1, band as unknown as F))
      .add(bandsOf(c0, c1, band.add(w) as unknown as F))
      .div(3)
      .mul(smoothstep(-0.09, -0.02, el));
    const occ = col.rgb
      .mul(col.rgb)
      .mul(SURROUND_RANGE)
      .mul(mix(0.6, 1, smoothstep(0, 0.45, el)));
    env.assign(mix(env, occ, clamp(cov, 0, 1).mul(around.on.x)));
    // The ground under crowns is in their shade.
    env.mulAssign(
      inv(
        col.a
          .mul(inv(smoothstep(-0.12, 0, el)))
          .mul(around.on.x)
          .mul(0.6),
      ),
    );
  });
  return env;
}).setLayout({
  name: 'wsSurroundEnv',
  type: 'vec3',
  inputs: [
    { name: 'sky', type: 'vec3' },
    { name: 'dir', type: 'vec3' },
    { name: 'rough', type: 'float' },
  ],
}) as unknown as (sky: unknown, dir: unknown, rough: unknown) => V3;

/** The car's own reflection strength (`carEnv`). */
const strength = (
  materialReference('envMapIntensity', 'float') as unknown as F
).mul(
  uniform(1)
    .setGroup(renderGroup)
    .onRenderUpdate(() => carEnvStrength({})),
) as unknown as F;

/** `carEnv` materials: `radiance` = the sky's reflection off `normal` at `rough`. */
export const carReflection = (radiance: V3, normal: V3, rough: F): V3 => {
  const view = positionViewDirection as unknown as V3;
  const ray = normalize(
    mix(reflect(view.negate(), normal), normal, pow(rough, 4) as unknown as F),
  );
  const world = mul(cameraWorldMatrix, vec4(ray, 0)).xyz.normalize();
  return surroundings(radiance, world, rough).mul(strength) as unknown as V3;
};
/** Each part's own share of the reflections in a mesh of joined parts (its `envMapIntensity`). */
const partShare = new WeakMap<NodeMaterial, F>();
/** How `node` reflects its surroundings. */
export const reflectionOf = (node: NodeMaterial): typeof carReflection => {
  const share = partShare.get(node);
  return share
    ? (sky, normal, rough) =>
        carReflection(sky, normal, rough).mul(share) as unknown as V3
    : carReflection;
};

/** Plain parts drawn as one mesh (cars/shared/join-parts.ts): two rows of `looks` per part, picked by its number. */
export function joinedParts(
  node: NodeMaterial,
  { looks }: { looks: Vector4[] },
): void {
  const table = uniformArray(looks, 'vec4');
  const row = int(attribute('part', 'float')).mul(2);
  const at = (i: unknown, name: string) =>
    (table.element(i as never) as unknown as V4).toVarying(name);
  const colour = at(row, 'vPartColour');
  const finish = at(row.add(1), 'vPartFinish');
  const n = node as unknown as Record<string, unknown>;
  n.colorNode = colour.xyz;
  n.roughnessNode = finish.x;
  n.metalnessNode = finish.y;
  if ('clearcoatNode' in node) {
    n.clearcoatNode = finish.z;
    n.clearcoatRoughnessNode = finish.w;
  }
  partShare.set(node, colour.w as unknown as F);
}

/** The share of the sky left over the car, for its diffuse light where the sky grid does not have it already. */
export const carSky = (gridShare: F): F =>
  mix(around.on.y, 1, gridShare) as unknown as F;

// --- lamps -----------------------------------------------------------------------------------------------------------

type Glow = { emissiveNode: unknown };
const glowOf = (node: NodeMaterial): V3 =>
  ((node as unknown as Glow).emissiveNode ?? materialEmissive) as V3;
const setGlow = (node: NodeMaterial, v: unknown) => {
  (node as unknown as Glow).emissiveNode = v;
};
/** The lamp's colour at its brightness now, without its picture. */
const fullGlow = (): V3 =>
  (materialReference('emissive', 'color') as unknown as V3).mul(
    materialReference('emissiveIntensity', 'float') as unknown as F,
  ) as unknown as V3;
const v3 = (c: number[]) => vec3(c[0], c[1], c[2]);

/** A lamp in a lit sheet the game never lights (`unlitZone`). */
export function unlit(
  node: NodeMaterial,
  d: { toBody: Matrix4; box: [number, number, number, number]; edge: number },
): void {
  const b = mul(uniform(d.toBody), vec4(positionGeometry, 1)).xyz;
  const [x0, x1, y0, y1] = d.box;
  const s = d.edge;
  const x = abs(b.x);
  const inside = smoothstep(x0 - s, x0 + s, x)
    .mul(inv(smoothstep(x1 - s, x1 + s, x)))
    .mul(smoothstep(y0 - s, y0 + s, b.y))
    .mul(inv(smoothstep(y1 - s, y1 + s, b.y)));
  setGlow(node, glowOf(node).mul(inv(inside)));
}

/** The inside of a lit lamp glows from its bulbs (`bulbScatter`). */
export function bulbs(
  node: NodeMaterial,
  d: {
    bulbs: { x: number; y: number; z: number }[];
    radius: number;
    add?: number;
  },
): void {
  let g = float(0) as unknown as F;
  for (const b of d.bulbs) {
    const to = positionGeometry.sub(vec3(b.x, b.y, b.z));
    g = g.add(exp(dot(to, to).div(-d.radius * d.radius))) as unknown as F;
  }
  const lit = min(g, 1.5);
  const own = glowOf(node);
  setGlow(
    node,
    d.add === undefined
      ? own.mul(lit)
      : own.add(fullGlow().mul(lit).mul(d.add)),
  );
}

/** A picture of the material that is drawn, whichever of a program's materials that is. */
const ownMap = (src: Record<string, unknown>, key: string) =>
  liveTexture(
    src[key] as Texture,
    (f) =>
      (f.material as unknown as Record<string, Texture | null | undefined>)[
        key
      ],
  );

export interface LampDepthData {
  bowls: number[][];
  depth: number;
  wallDark: number[];
  wallLit: number[];
  wallGlow: number;
  facing: number;
}

/** Round lamps set back inside the housing by parallax (`lampDepth`). */
export function lampDepth(
  node: NodeMaterial,
  d: LampDepthData,
  src: Record<string, unknown>,
): void {
  const at = shared('vec2', 'lampUv');
  const wall = shared('float', 'lampWall');
  const map = src.map ? ownMap(src, 'map') : null;
  const glow = src.emissiveMap ? ownMap(src, 'emissiveMap') : null;
  plainColour(node);
  after(node, 'setupDiffuseColor', () => {
    const t = uv().toVar();
    at.assign(t);
    wall.assign(0);
    const st0 = dFdx(t).toVar();
    const st1 = dFdy(t).toVar();
    const n = normalize(normalViewGeometry).mul(faceDirection).toVar();
    const ray = positionViewDirection.negate().toVar();
    const rn = dot(ray, n).toVar();
    const q0 = dFdx(positionView).toVar();
    const q1 = dFdy(positionView).toVar();
    const r1 = cross(q1, n).toVar();
    const r2 = cross(n, q0).toVar();
    const det = dot(q0, r1).toVar();
    const axis = mul(modelViewMatrix, vec4(0, 0, d.facing, 0))
      .xyz.toVarying('vLampAxis')
      .normalize()
      .toVar();
    If(rn.lessThan(-0.05).and(abs(det).greaterThan(1e-14)), () => {
      // Lamp-space step per metre of depth along the ray (grazing rays clamped).
      const gu = r1.mul(st0.x).add(r2.mul(st1.x)).div(det);
      const gv = r1.mul(st0.y).add(r2.mul(st1.y)).div(det);
      const o = ray
        .div(max(dot(ray, axis).negate(), 0.3))
        .add(axis)
        .toVar();
      const step1 = vec2(dot(o, gu), dot(o, gv)).toVar();
      for (const [cu, cv, ru, rv] of d.bowls) {
        const p0 = t.sub(vec2(cu, cv)).div(vec2(ru, rv)).toVar();
        const c = dot(p0, p0).sub(1).toVar();
        If(c.lessThan(0), () => {
          const s = step1.div(vec2(ru, rv)).toVar();
          const a = dot(s, s).toVar();
          const b = dot(p0, s).toVar();
          const z = a
            .greaterThan(1e-10)
            .select(
              sqrt(max(b.mul(b).sub(a.mul(c)), 0))
                .sub(b)
                .div(max(a, 1e-10)),
              1e9,
            )
            .toVar();
          If(z.greaterThanEqual(d.depth), () => {
            at.assign(t.add(step1.mul(d.depth)));
          }).Else(() => {
            const lit = smoothstep(-0.7, 0.9, p0.y.add(s.y.mul(z)));
            wall.assign(1);
            colour.rgb.mulAssign(
              mix(v3(d.wallDark), v3(d.wallLit), lit).mul(
                mix(1, 0.4, z.div(d.depth)),
              ),
            );
          });
        });
      }
    });
    if (map) {
      const s = vec4(map.sample(at).grad(st0, st1) as never);
      colour.rgb.mulAssign(mix(s.rgb, vec3(1), wall));
    }
  });
  const base = fullGlow();
  setGlow(
    node,
    glow
      ? base
          .mul(vec4(glow.sample(at).grad(dFdx(uv()), dFdy(uv())) as never).rgb)
          .mul(inv(wall.mul(1 - d.wallGlow)))
      : base,
  );
}

/** Single-sheet cockpits: the back of a face is a dark plastic shell. */
export function darkBack(node: NodeMaterial): void {
  after(node, 'setupDiffuseColor', () => {
    colour.rgb.assign(frontFacing.select(colour.rgb, vec3(0.03)));
  });
}

/** The gaps between body panels (`CarModel.recessMaterial`): the paint times COLOR_0, plus the light that bounces between the walls. */
export function panelGap(node: NodeMaterial): void {
  after(node, 'setupDiffuseColor', () => {
    const open = max(vertexColor().rgb as unknown as V3, 0.002);
    const paint = colour.rgb.div(open);
    colour.rgb.assign(
      colour.rgb.div(open.oneMinus().mul(paint).oneMinus()) as never,
    );
  });
}

// --- tyres -----------------------------------------------------------------------------------------------------------

/** The tyres' levels change over by a dither (tyre-tread.ts `tyreLodCompile`); the lettering has its own mip bias. */
export function tyre(
  node: NodeMaterial,
  _d: unknown,
  src: Record<string, unknown>,
): void {
  const range = materialReference(
    'userData.tyreLod.value',
    'vec2',
  ) as unknown as V2;
  const bias = materialReference(
    'userData.tyreLetterBias.value',
    'float',
  ) as unknown as F;
  const n = node as unknown as { colorNode: unknown };
  const base = materialReference('color', 'color') as unknown as V3;
  const map = src.map ? ownMap(src, 'map') : null;
  n.colorNode = Fn(() => {
    const d = gradientNoise().toVar();
    Discard(d.lessThan(range.x).or(d.greaterThanEqual(range.y)));
    const t = map ? vec4(map.sample(uv()).bias(bias) as never) : vec4(1);
    return vec4(base.mul(t.rgb), t.a);
  })();
}

// --- the low beam ---------------------------------------------------------------------------------------------------

/**
 * The beam's lists in one buffer (a shader stage reads 12 at most): the units, their lenses, then the wall rays.
 * Packed once a frame.
 */
const headList = Array.from(
  { length: HEAD_UNITS * 2 + HEAD_WALL_RAYS },
  () => new Vector4(),
);
const headLists = uniformArray(headList, 'vec4').setGroup(renderGroup);
headLists.onRenderUpdate(() => {
  const units = u.wsHeadUnit.value as Vector3[];
  const lenses = u.wsHeadUnitLens.value as Vector3[];
  const [inv, join] = [u.wsHeadInv, u.wsHeadJoin].map(
    (n) => n.value as number[],
  );
  const top = u.wsHeadTop.value;
  for (let i = 0; i < HEAD_UNITS; i++) {
    const [a, b] = [units[i], lenses[i]];
    headList[i].set(a.x, a.y, a.z, 0);
    headList[HEAD_UNITS + i].set(b.x, b.y, b.z, 0);
  }
  for (let i = 0; i < HEAD_WALL_RAYS; i++)
    headList[HEAD_UNITS * 2 + i].set(inv[i], join[i] ?? 0, top[i].x, top[i].y);
});
const headAt = (i: Node<'int'>) => headLists.element(i) as unknown as V4;

const head = {
  up: uniformOf(u.wsCarUp, 'vec3'),
  centre: uniformOf(u.wsHeadCentre, 'vec3'),
  back: uniformOf(u.wsHeadBack, 'vec3'),
  side: uniformOf(u.wsHeadSide, 'vec3'),
  lens: uniformOf(u.wsHeadLens, 'float'),
  units: uniformOf(u.wsHeadUnits, 'float'),
  soft: uniformOf(u.wsHeadSoft, 'float'),
  toCar: uniformOf(u.wsHeadToCar, 'mat4'),
  bodyMin: uniformOf(u.wsHeadBodyMin, 'vec3'),
  bodyMax: uniformOf(u.wsHeadBodyMax, 'vec3'),
  o: uniformOf(u.wsHeadO, 'vec3'),
  f: uniformOf(u.wsHeadF, 'vec3'),
  r: uniformOf(u.wsHeadR, 'vec3'),
  unit: (i: Node<'int'>) => headAt(i).xyz,
  unitLens: (i: Node<'int'>) => headAt(i.add(HEAD_UNITS) as never).xyz,
  /** Per ray: 1 / distance of the wall, joined to the next, its top and lower edge. */
  ray: (i: Node<'int'>) => headAt(i.add(HEAD_UNITS * 2) as never),
};
const L = LOW_BEAM;

/** The beam's vertical shape at sine e above the car's horizontal. */
const beamShape = Fn(([e, soft]: [F, F]) => {
  const below = pow(
    float(L.hot).div(max(e.negate(), -L.cut).add(L.hot + L.cut)),
    L.fall,
  ).mul(L.gain);
  const above = smoothstep(float(L.cut).sub(soft), float(L.cut).add(soft), e);
  const tail = exp(max(e.sub(L.cut), 0).div(-L.strayFade))
    .mul(L.stray)
    .add(L.glare)
    .mul(L.gain);
  return mix(below, tail, above)
    .mul(smoothstep(L.floor[0], L.floor[1], e))
    .mul(inv(smoothstep(L.ceiling[0], L.ceiling[1], e)));
}).setLayout({
  name: 'wsBeamShape',
  type: 'float',
  inputs: [
    { name: 'e', type: 'float' },
    { name: 'soft', type: 'float' },
  ],
}) as unknown as (e: unknown, soft: unknown) => F;

/** three's distance falloff. */
const falloff = (d: F, reach: F, decay: F): F => {
  const k = saturate(inv(pow(d.div(reach), 4)));
  return float(1)
    .div(max(pow(d, decay), 0.01))
    .mul(k)
    .mul(k) as unknown as F;
};

/** A low beam's share of the lamp's colour at p; s = the light's place, dir = from its target to it (all world space). */
const lowBeam = Fn(
  ([p, s, dir, cone, reach, decay]: [V3, V3, V3, V2, F, F]) => {
    const out = float(0).toVar();
    const off = p.sub(s).toVar();
    const far = reach.add(3);
    // Past the beam's reach or behind the lamps nothing is lit: most of the picture, at night.
    If(
      dot(off, off)
        .lessThanEqual(far.mul(far))
        .and(dot(off, dir).lessThanEqual(3)),
      () => {
        // Nothing of the car's own body (a few cm round its box).
        const pc = mul(head.toCar, vec4(p, 1)).xyz.toVar();
        const o3 = max(head.bodyMin.sub(pc), pc.sub(head.bodyMax)).toVar();
        const own = inv(
          smoothstep(0.03, 0.08, max(o3.x, max(o3.y, o3.z))),
        ).toVar();
        If(own.lessThanEqual(0.999), () => {
          const up = normalize(
            select(
              dot(head.up, head.up).greaterThan(0.25),
              head.up,
              vec3(0, 1, 0),
            ),
          ).toVar();
          const spot = (to: V3) => {
            const d = length(to).toVar() as unknown as F;
            return smoothstep(cone.x, cone.y, dot(to.div(d), dir)).mul(
              falloff(d, reach, decay)
                .mul(d)
                .mul(d)
                .div(d.mul(d).add(head.lens.mul(head.lens))),
            );
          };
          const so = s.sub(head.centre).toVar();
          const centred = dot(so, so).lessThan(0.04).toVar();
          const lc = s.sub(p).add(head.back).toVar();
          const dc = length(lc).toVar();
          const w = spot(lc as unknown as V3).toVar();
          If(dc.lessThan(15).and(centred), () => {
            // Out to ~15 m one beam from each lamp, overlapping in the middle.
            const two = spot(lc.add(head.side) as unknown as V3)
              .add(spot(lc.sub(head.side) as unknown as V3))
              .mul(0.5);
            w.assign(mix(two, w, smoothstep(8, 15, dc)));
          });
          // (beside the cone only the car's own units, up close, light anything)
          If(w.greaterThan(0).or(dc.lessThan(3)), () => {
            const soft = head.soft.add(head.lens.div(max(dc, 0.5))).toVar();
            w.mulAssign(beamShape(dot(normalize(off), up), soft));
            If(dc.lessThan(3).and(head.units.greaterThan(0)), () => {
              // Closer, the light comes from the car's own lit units, each through its lens.
              const sg = dot(so, head.side).toVar();
              const rx = normalize(
                head.side.sub(up.mul(dot(head.side, up))),
              ).toVar();
              const near = float(0).toVar();
              const count = float(0).toVar();
              Loop(HEAD_UNITS, ({ i }: { i: unknown }) => {
                const k = i as ReturnType<typeof int>;
                const at = head.unit(k).toVar();
                const lens = head.unitLens(k).toVar();
                const mine = float(k)
                  .lessThan(head.units)
                  .and(centred.or(dot(at, head.side).mul(sg).greaterThan(0)));
                If(mine, () => {
                  const c = head.centre.add(at).toVar();
                  const v = p.sub(c).toVar();
                  const q = vec2(dot(v, rx), dot(v, up)).toVar();
                  q.assign(
                    select(
                      lens.z.greaterThan(0.5),
                      q.mul(min(1, lens.x.div(max(length(q), 1e-5)))),
                      clamp(q, lens.xy.negate(), lens.xy),
                    ),
                  );
                  const to = c.add(rx.mul(q.x)).add(up.mul(q.y)).sub(p).toVar();
                  const d = max(length(to), 1e-4).toVar() as unknown as F;
                  near.addAssign(
                    smoothstep(0.08, 0.25, dot(v, dir.negate()))
                      .mul(smoothstep(cone.x, cone.y, dot(to.div(d), dir)))
                      .mul(
                        falloff(d, reach, decay)
                          .mul(d)
                          .mul(d)
                          .div(d.mul(d).add(lens.x.mul(lens.y))),
                      )
                      .mul(beamShape(dot(normalize(v), up), soft)),
                  );
                  count.addAssign(1);
                });
              });
              If(count.greaterThan(0), () => {
                w.assign(mix(near.div(count), w, smoothstep(1.5, 3, dc)));
              });
            });
            w.mulAssign(inv(own));
            // Up close no surface gets more light than one a few metres ahead: the eye stops down for a wall at the bumper.
            w.assign(min(w, 1 / (L.clamp * L.clamp)));
            // A wall in the beam (`Headlights.clip`) keeps the light off what stands behind it.
            const rel = p.sub(head.o).toVar();
            const al = dot(rel, head.f).toVar();
            const ac = dot(rel, head.r).toVar();
            const mid = (HEAD_WALL_RAYS - 1) / 2;
            const th = clamp(
              atan(ac, al).div(HEAD_WALL_STEP).add(mid),
              0,
              HEAD_WALL_RAYS - 1,
            ).toVar();
            const i = min(floor(th), HEAD_WALL_RAYS - 2).toVar();
            const k = int(i).toVar();
            const joined = head.ray(k).y.greaterThan(0.5);
            If(al.greaterThan(0).and(joined), () => {
              const a0 = i.sub(mid).mul(HEAD_WALL_STEP).toVar();
              const a1 = a0.add(HEAD_WALL_STEP);
              const h0 = vec2(cos(a0), sin(a0)).div(head.ray(k).x).toVar();
              const h1 = vec2(cos(a1), sin(a1)).div(head.ray(k.add(1)).x);
              const e = h1.sub(h0).toVar();
              const P = vec2(al, ac).toVar();
              const dist = length(P).toVar();
              const c = P.x.mul(e.y).sub(P.y.mul(e.x)).div(dist).toVar();
              const hit = select(
                abs(c).greaterThan(1e-4),
                h0.x.mul(e.y).sub(h0.y.mul(e.x)).div(c),
                -1,
              ).toVar();
              If(hit.greaterThan(0), () => {
                const edge = mix(
                  head.ray(k).zw,
                  head.ray(k.add(1)).zw,
                  clamp(
                    dot(P.mul(hit).div(dist).sub(h0), e).div(dot(e, e)),
                    0,
                    1,
                  ),
                ).toVar();
                const at = rel.y.mul(hit).div(dist).toVar();
                const n = normalize(vec2(e.y, e.x.negate())).toVar();
                n.mulAssign(sign(dot(n, h0).add(1e-6)));
                const past = dot(P.sub(h0), n);
                const bow = min(0.4, dot(e, e).div(600)).toVar();
                const behind = smoothstep(bow.add(0.3), bow.add(0.65), past);
                w.mulAssign(
                  inv(
                    behind
                      .mul(smoothstep(edge.y.sub(0.05), edge.y.add(0.05), at))
                      .mul(
                        inv(smoothstep(edge.x.sub(0.05), edge.x.add(0.05), at)),
                      ),
                  ),
                );
              });
            });
            out.assign(max(w, 0));
          });
        });
      },
    );
    return out;
  },
).setLayout({
  name: 'wsLowBeam',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec3' },
    { name: 's', type: 'vec3' },
    { name: 'dir', type: 'vec3' },
    { name: 'cone', type: 'vec2' },
    { name: 'reach', type: 'float' },
    { name: 'decay', type: 'float' },
  ],
}) as unknown as (...a: unknown[]) => F;

/** Every spot light: the ones that reach far are the headlights, shaped as a low beam. */
export class RallySpotLightNode extends SpotLightNode {
  static get type() {
    return 'RallySpotLightNode';
  }
  setupDirect(b: NodeBuilder) {
    const plain = (
      SpotLightNode.prototype as unknown as {
        setupDirect(b: NodeBuilder): { lightColor: V3; lightDirection: V3 };
      }
    ).setupDirect.call(this, b);
    const self = this as unknown as {
      light: SpotLight;
      colorNode: V3;
      coneCosNode: F;
      penumbraCosNode: F;
      cutoffDistanceNode: F;
      decayExponentNode: F;
    };
    const at = lightPosition(self.light);
    const dir = normalize(at.sub(lightTargetPosition(self.light)));
    const hooks = b.material && lampHooks.get(b.material);
    const beam = self.colorNode.mul(
      lowBeam(
        hooks?.at ?? positionWorld,
        at,
        dir,
        vec2(self.coneCosNode, self.penumbraCosNode),
        self.cutoffDistanceNode,
        self.decayExponentNode,
      ),
    );
    let to = plain.lightDirection;
    if (hooks) {
      // Turned towards or away from the normal, until that gets the light the material asks for.
      const l = to.toVar() as unknown as V3;
      const n = normalView as unknown as V3;
      const k = hooks.light(l, at as unknown as V3).toVar();
      const t = l.sub(n.mul(dot(n, l))).toVar();
      to = n
        .mul(k)
        .add(
          t.mul(sqrt(max(inv(k.mul(k)), 0).div(max(dot(t, t), 1e-6)))),
        ) as unknown as V3;
    }
    const tail = self.cutoffDistanceNode.lessThan(20);
    return {
      lightDirection: select(tail, plain.lightDirection, to),
      lightColor: select(tail, plain.lightColor, beam),
    };
  }
}
