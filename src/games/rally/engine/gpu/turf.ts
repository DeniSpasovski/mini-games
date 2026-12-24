import {
  abs,
  Break,
  clamp,
  dot,
  exp2,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  ivec2,
  length,
  log2,
  Loop,
  max,
  min,
  mix,
  positionWorld,
  cameraPosition,
  smoothstep,
  step,
  uint,
  uvec2,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import { gradientNoise } from '../../../../shared/gpu/hooks';
import { noise, type Footing } from './ground';
import { ORIGIN } from './sward';
import type { F, V2, V3, V4 } from './world';

/**
 * The short grass near the camera without a polygon (WebGPU, `?shadergrass=1`): `SHADER_GRASS_SHADE` of
 * world/shader-grass.ts for the terrain's recipe. The view ray is followed through cells of one blade each in a thin
 * layer over the ground. Past `TURF.to` the same ground draws its grass by sward.ts.
 */

/** The blades thin out between these (m from the camera). */
export const TURF = { from: 30, to: 52 };

type U = Node<'uint'>;

/** Four random numbers 0..1 of a cell (pcg2d, 16 bits each): one hash for all a blade needs. */
export const four = Fn(([cell]: [V2]) => {
  const v = uvec2(ivec2(cell).add(int(ORIGIN))).toVar();
  const mul = uint(1664525);
  v.assign(v.mul(mul).add(uint(1013904223)));
  for (let i = 0; i < 2; i++) {
    v.x.addAssign(v.y.mul(mul));
    v.y.addAssign(v.x.mul(mul));
    v.x.assign((v.x as U).bitXor((v.x as U).shiftRight(uint(16))));
    v.y.assign((v.y as U).bitXor((v.y as U).shiftRight(uint(16))));
  }
  const low = (n: unknown) => float((n as U).bitAnd(uint(0xffff)));
  const high = (n: unknown) => float((n as U).shiftRight(uint(16)));
  return vec4(low(v.x), high(v.x), low(v.y), high(v.y)).div(65535);
}) as unknown as (cell: V2) => V4;

/** Walks a ray through square cells: `next()` steps to the following one and moves `t` to where it is entered. */
export function cells(from: V2, along: V2, size: F) {
  const d = along
    .add(
      vec2(along.x.equal(0).select(1e-5, 0), along.y.equal(0).select(1e-5, 0)),
    )
    .toVar() as unknown as V2;
  const cell = floor(from.div(size)).toVar();
  const ahead = d.sign().toVar();
  const each = abs(vec2(size).div(d)).toVar();
  const t = float(0).toVar();
  const edge = vec2(0).toVar();
  const aim = () => {
    edge.assign(
      cell
        .add(step(vec2(0), d))
        .mul(size)
        .sub(from)
        .div(d),
    );
  };
  aim();
  return {
    cell,
    t,
    d,
    next() {
      If(edge.x.lessThan(edge.y), () => {
        t.assign(edge.x);
        edge.x.addAssign(each.x);
        cell.x.addAssign(ahead.x);
      }).Else(() => {
        t.assign(edge.y);
        edge.y.addAssign(each.y);
        cell.y.addAssign(ahead.y);
      });
    },
    /** Where the ray leaves the block of `n` x `n` cells it is in. */
    leaves(n: number): F {
      const side = floor(cell.div(n))
        .add(step(vec2(0), d))
        .mul(n)
        .mul(size);
      const out = side.sub(from).div(d).toVar();
      return min(out.x, out.y) as unknown as F;
    },
    /** On to `to` along the ray, over the cells between. */
    jump(to: F) {
      t.assign(to);
      cell.assign(floor(from.add(d.mul(to)).div(size)));
      aim();
    },
  };
}

/** `ground` (its colour) as blades where grass grows: `share` of it in the blend here, `splat` its share of the surface. */
export function turf(
  ground: V3,
  share: F,
  splat: F,
  p: V2,
  g: Footing,
  away: F,
  /** Mean height (m), cover, tufts (`TurfDef`), where the camera looks. */
  look: V3,
): V3 {
  return Fn(() => {
    const out = vec3(ground).toVar();
    // Thick where the grass shows, thin over the soil openings of a grass surface.
    const cover = max(
      smoothstep(0.2, 0.75, share),
      smoothstep(0.5, 0.9, splat).mul(0.3).mul(look.y),
    ).toVar();
    const { x: height, y: full, z: tufts } = look;
    // A thin sward opens in patches of a few metres; what is left stands in tufts, whole ones missing.
    cover.mulAssign(
      mix(
        1,
        smoothstep(0.3, 0.5, noise(p, 0.047, 0.67).add(full.mul(0.25))),
        float(1).sub(full),
      ),
    );
    const some = mix(full, 1, tufts).toVar();
    const bunch = mix(1, full, tufts).toVar();
    const thick = cover.mul(full).toVar();
    const shown = float(1)
      .sub(smoothstep(TURF.from, TURF.to, away))
      .mul(smoothstep(0.02, 0.25, cover))
      .toVar();
    If(shown.greaterThan(0), () => {
      const toCam = cameraPosition.sub(positionWorld).div(away).toVar();
      // Bigger cells further out (dithered between the steps), and a blade never thinner than about a pixel.
      const level = floor(
        clamp(log2(away.div(9)).add(gradientNoise()), 0, 3),
      ).toVar();
      const cell = exp2(level).mul(0.05).toVar() as unknown as F;
      const pixel = min(length(g.dx), length(g.dy));
      const half = clamp(
        pixel.mul(0.8),
        exp2(level.mul(0.7)).mul(0.0085),
        cell.mul(0.34),
      ).toVar();
      // Tufts and thin patches: the height drifts over a metre or two.
      const top = noise(p, 0.21, 0.31).mul(1.1).add(0.45).mul(height).toVar();
      const run = toCam.xz.div(max(toCam.y, 0.08)).mul(top).toVar();
      const from = p.add(run).toVar() as unknown as V2;
      const walk = cells(from, run.negate() as unknown as V2, cell);
      const { d } = walk;
      const dd = dot(d, d).toVar();
      // The first blade met: x how high on it (0 root .. 1 tip), y its shade. -1: the ray reached the soil.
      const hit = vec2(-1, 0).toVar();
      const soil = float(0).toVar();
      Loop(24, () => {
        const r = four(walk.cell as unknown as V2).toVar();
        // Tufts: the blades of a patch of 4 x 4 cells share a height, and stand or are missing together.
        const own = four(
          // (their borders frayed where bare ground shows between, or the gaps line up in rows)
          floor(walk.cell.add(r.xy.sub(0.5).mul(tufts).mul(3)).mul(0.25)).add(
            7919,
          ) as unknown as V2,
        ).toVar();
        If(r.w.lessThan(cover.mul(some)).and(own.y.lessThan(bunch)), () => {
          const tuft = own.x;
          const root = walk.cell
            .add(r.xy.mul(0.84).add(0.08))
            .mul(cell)
            .toVar();
          const high = top
            .mul(tuft.mul(0.7).add(0.3))
            .mul(r.z.mul(0.4).add(0.6))
            .toVar();
          const lean = vec2(fract(r.z.mul(37)), fract(r.w.mul(53)))
            .sub(0.5)
            .mul(cell)
            .mul(1.1)
            .toVar();
          // The ray's nearest point to the blade, no higher than its tip.
          const at = max(
            clamp(dot(root.add(lean.mul(0.3)).sub(from), d).div(dd), 0, 1),
            float(1).sub(high.div(top)),
          ).toVar();
          const s = top.mul(float(1).sub(at)).div(high).toVar();
          const off = length(
            from.add(d.mul(at)).sub(root).sub(lean.mul(s).mul(s)),
          );
          If(off.lessThan(half.mul(float(1).sub(s.mul(0.8)))), () => {
            hit.assign(vec2(s, fract(tuft.add(r.x.mul(0.35)))));
          });
        });
        If(hit.x.greaterThanEqual(0), () => {
          Break();
        });
        walk.next();
        If(walk.t.greaterThan(1), () => {
          soil.assign(1);
          Break();
        });
      });
      // (a long grazing ray: by now it is in among the blades)
      If(
        hit.x.lessThan(0).and(soil.lessThan(0.5)).and(thick.greaterThan(0.6)),
        () => {
          hit.assign(vec2(0.45, 0.5));
        },
      );
      const col = ground.mul(mix(1, 0.66, thick)).toVar();
      If(hit.x.greaterThanEqual(0), () => {
        // Dark at the root, light at the tip; some blades gone to straw, some still green.
        col.assign(
          ground
            .mul(hit.x.mul(1.05).add(0.55))
            .mul(hit.y.mul(0.36).add(0.82))
            .mul(
              mix(
                vec3(0.86, 1.04, 0.8),
                vec3(1.16, 1.02, 0.76),
                smoothstep(0.25, 0.75, hit.y),
              ),
            ),
        );
      });
      out.assign(mix(out, col, shown));
    });
    return out;
  })() as unknown as V3;
}
