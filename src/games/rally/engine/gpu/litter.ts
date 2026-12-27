import {
  clamp,
  float,
  If,
  max,
  min,
  mix,
  smoothstep,
  vec3,
  vec4,
} from 'three/tsl';
import { luma, scanOf, tap, type Footing } from './ground';
import {
  canopyCover,
  floorCover,
  roadNoise,
  mapOf,
  uniformOf,
  worldMaps,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

export type Uniforms = Record<string, { value: unknown }>;

/** The terrain's uniforms a road reads for its litter, and the map's own amount (world/road-litter.ts). */
export interface LitterData {
  uniforms: Uniforms;
  roadLitter: { value: unknown };
}

const at = (p: V2, size: number, move = 0): F =>
  roadNoise(p.div(size).add(move) as unknown as V2) as unknown as F;

/**
 * Fallen leaves and needles on a road under the crowns, as the forest floor beside it has them: how much of this pixel
 * they cover, their colour and roughness. `mask`: where they may lie; `stand`: the surface's own height round its mean
 * (stones stick out of a thin cover).
 */
export function litterOn(
  d: LitterData,
  g: Footing,
  y: F,
  mask: F,
  stand: F,
): { cover: F; colour: V3; rough: F } {
  const u = d.uniforms;
  const { p } = g;
  const look = uniformOf(u.uGroundLook, 'vec4');
  const own = uniformOf(d.roadLitter, 'vec4');
  const px = vec4(g.lx, g.ly) as unknown as V4;
  const cover = float(0).toVar();
  const colour = vec3(0).toVar();
  const rough = float(0.96).toVar();
  const amount = mix(own.x, own.w, smoothstep(own.y, own.z, y)).toVar();
  const trees = ws.canopyMap.z
    .greaterThan(0)
    .or(ws.canopyLocalMap.z.greaterThan(0));
  If(
    look.z.greaterThan(0).and(mask.mul(amount).greaterThan(0)).and(trees),
    () => {
      const crowns = canopyCover(p, px).toVar();
      const around = float(0).toVar();
      If(ws.canopyMap.z.greaterThan(0), () => {
        const uv = p.sub(ws.canopyMap.xy).mul(ws.canopyMap.zw).toVar();
        const mip = (l: number) =>
          (worldMaps.canopy.sample(uv).level(float(l)) as unknown as V4).g;
        around.assign(mip(2));
        If(amount.greaterThan(2.5), () => {
          around.assign(max(around, min(1, amount.sub(2.5)).mul(mip(3))));
        });
      });
      If(max(crowns, around).greaterThanEqual(0.02), () => {
        const floor = float(crowns).toVar();
        If(uniformOf(u.uFloorShade, 'float').greaterThan(0), () => {
          floor.assign(floorCover(p, px));
        });
        floor.assign(max(floor, around.mul(0.85)));
        crowns.assign(max(crowns, around.mul(0.85)));
        const patch = still(p, 0.027, 0.37).toVar();
        const moist = uniformOf(u.uMoistMap, 'vec4');
        const pine = (
          mapOf(u.tMoist)
            .sample(p.sub(moist.xy).mul(moist.zw))
            .level(float(0)) as unknown as V4
        ).g.toVar();
        const needle = pine
          .greaterThan(0)
          .select(smoothstep(0.3, 0.7, pine.add(patch.sub(0.5).mul(0.6))), 0)
          .toVar();
        const share = clamp(
          floor.sub(0.08).div(0.45).add(patch.sub(0.5).mul(0.9)),
          0,
          1,
        )
          .mul(mix(look.z, 0.85, needle))
          .mul(mask)
          .mul(amount)
          // (in drifts a few metres long, ragged leaf by leaf)
          .mul(
            at(p, 1.8, 41)
              .mul(0.9)
              .add(0.3)
              .add(at(p, 0.35, 13).sub(0.5).mul(0.35)),
          )
          .toVar();
        If(share.greaterThan(0.02), () => {
          const strewn = needle.greaterThan(still(p, 0.71, 0.37));
          const n = scanOf('needles');
          const l = scanOf('litter');
          const pick = (k: 'layer' | 'size' | 'mean') =>
            strewn.select(float(n[k] as number), float(l[k] as number));
          const t = tap(
            { layer: pick('layer') as F, size: pick('size') as F, mean: 1 },
            g,
          );
          colour.assign(t.rgb);
          rough.assign(t.a);
          const high = luma(t.rgb as unknown as V3).div(pick('mean'));
          If(look.w.greaterThan(0.01).and(needle.lessThan(0.98)), () => {
            const fresh = tap(scanOf('leaves'), g).rgb.mul(
              vec3(1.3, 1.08, 0.62),
            );
            const drift = clamp(
              smoothstep(0.3, 0.6, still(p, 0.06, 0.77)).add(
                crowns.sub(0.55).mul(1.6),
              ),
              0,
              1,
            );
            colour.assign(
              mix(
                colour,
                fresh,
                look.w.mul(float(1).sub(needle)).mul(drift).mul(0.9),
              ),
            );
          });
          // Leaf by leaf: the scan's bright leaves and the surface's low spots first.
          const edge = float(0.5)
            .sub(high.sub(1).mul(0.35))
            .add(stand.sub(1).mul(0.3))
            .add(at(p, 0.09, 3).sub(0.5).mul(0.3))
            .toVar();
          cover.assign(
            smoothstep(edge.sub(0.1), edge.add(0.1), share.mul(1.6)),
          );
        });
      });
    },
  );
  return {
    cover: cover as unknown as F,
    colour: colour as unknown as V3,
    rough: rough as unknown as F,
  };
}

/** The macro noise at full detail (so it may be read in a branch). */
export const still = (p: V2, scale: number, move = 0): F =>
  (
    worldMaps.macro
      .sample(p.mul(scale).add(move))
      .level(float(0)) as unknown as V4
  ).r as F;
