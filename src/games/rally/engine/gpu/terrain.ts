import type { NodeMaterial } from 'three/webgpu';
import {
  attribute,
  Break,
  clamp,
  Discard,
  dot,
  float,
  Fn,
  If,
  int,
  Loop,
  max,
  min,
  length,
  mix,
  normalGeometry,
  positionWorld,
  smoothstep,
  step,
  uniformArray,
  vec2,
  vec3,
  vec4,
  renderGroup,
  sin,
  abs,
} from 'three/tsl';
import { EARTH_LAYER, earthMarch } from '../earth';
import { GROUND_MEAN, GROUND_PBR, GROUND_SCAN } from '../ground-textures';
import {
  castStones,
  earthLook,
  gapShade,
  grainLeft,
  ray,
  walk,
  type Walk,
} from './earth';
import { after } from '../../../../shared/gpu/hooks';
import { lowWater } from './low-water';
import { farCrop } from './crop';
import { sward, swardLook } from './sward';
import { turf } from './turf';
import { shaderGrass } from '../../world/shader-grass';
import { skyOf } from './lights';
import { plantShare, plantsOn, waterOf, wetStage } from './wet';
import { WET_GRAVEL_SPEC, worldUniforms } from '../world-shading';
import {
  camDistance,
  footing,
  groundMaterial,
  layGround,
  luma,
  noise,
  scanOf,
  tap,
  turnedFooting,
  type Footing,
  type ScanLayer,
} from './ground';
import {
  canopyCover,
  floorCover,
  mapOf,
  uniformOf,
  ws,
  type F,
  type V2,
  type V3,
  type V4,
} from './world';

/**
 * The land (world/terrain-material.ts has the uniforms and what each map setting means): grass, soil, rock and gravel
 * by the baked `splat`, crop where they leave room, litter under the crowns, rubble at the banks.
 */
export interface TerrainData {
  far: boolean;
  holes: boolean;
  uniforms: Record<string, { value: unknown }>;
  gravelSharp: number;
  gravelSpec: number;
  reliefFade: number;
}

const w3 = (r: number, g: number, b: number) => vec3(r, g, b);
/** The mean hue of the grass scans against grey. */
const MEADOW = w3(1.11, 1.03, 0.38);

export function terrain(node: NodeMaterial, d: TerrainData): void {
  const { far, uniforms: u } = d;
  const num = (k: string): F => uniformOf(u[k], 'float');
  const col = (k: string): V3 => uniformOf(u[k], 'vec3');
  if (d.holes && !far) cutHoles(node, u);
  plantsOn.add(node);
  // (rough ground far off mirrors next to none of the sky)
  if (far) skyOf.set(node, { reflect: () => vec3(0) as unknown as V3 });
  // (only where water gathers: one texture more is one too many for some graphics cards)
  if (
    !far &&
    worldUniforms.wsWet.value.x > 0.3 &&
    Number(u.uLowWaterN.value) > 0
  ) {
    const water = lowWater(u.tLowWater, u.uLowWaterN);
    waterOf.set(node, {
      level: true,
      wide: true,
      at: (p, wet) => water(p.xz as unknown as V2, wet),
    });
  }

  groundMaterial(node, (builder) => {
    const p = positionWorld.xz.toVar() as unknown as V2;
    const splat = attribute('splat', 'vec4').toVarying('vSplat');
    const up = normalGeometry.y.toVarying('vUpY');
    const away = camDistance().toVar() as unknown as F;
    const detail = num('uDetail');
    const near = far
      ? null
      : (detail
          .greaterThan(0)
          .select(
            float(1).sub(smoothstep(detail.mul(0.8), detail, away)),
            0,
          ) as unknown as F);
    let g = footing(p, near);
    const deep = !far && earthMarch() ? walkVerge(g, away, splat) : null;
    if (deep) {
      p.assign(p.add(deep.dir.mul(deep.s)));
      g = { ...g, p };
      castStones(builder.material!, deep.sun);
    }

    const broad = noise(p, 0.0031);
    const patch = noise(p, 0.027, 0.37).toVar();
    const look = uniformOf(u.uGroundLook, 'vec4');
    const moist = uniformOf(u.uMoistMap, 'vec4');
    const moistAt = vec4(
      mapOf(u.tMoist).sample(p.sub(moist.xy).mul(moist.zw)) as unknown as V4,
    ).toVar();
    // -1 dry .. 1 wet: hollows against ridges and slopes, with a slow drift.
    const damp = clamp(
      moistAt.r
        .mul(2)
        .sub(1)
        .sub(smoothstep(0.04, 0.25, float(1).sub(up)).mul(0.7))
        .add(noise(p, 0.0017, 0.61).sub(0.5).mul(0.7))
        .mul(num('uMoist')),
      -1,
      1,
    ).toVar();

    // --- how much of each -------------------------------------------------------------------
    const w = vec4(
      splat.x,
      splat.y.mul(patch.mul(0.9).add(0.6)),
      splat.z.mul(patch.mul(0.8).add(0.7)),
      splat.w,
    ).toVar();
    const crop = max(
      0,
      float(0.98)
        .sub(dot(splat, vec4(1)))
        .div(0.98),
    ).toVar();
    const sum = max(1e-4, dot(w, vec4(1)).add(crop)).toVar();
    w.divAssign(sum);
    crop.divAssign(sum);

    const px = vec4(g.lx, g.ly) as unknown as V4;
    const cover = canopyCover(p, px).toVar();
    const floor = float(cover).toVar();
    If(num('uFloorShade').greaterThan(0), () => {
      floor.assign(floorCover(p, px));
    });
    const needle = moistAt.g
      .greaterThan(0)
      .select(smoothstep(0.3, 0.7, moistAt.g.add(patch.sub(0.5).mul(0.6))), 0)
      .toVar();
    const litter = clamp(
      floor.sub(0.08).div(0.45).add(patch.sub(0.5).mul(0.9)),
      0,
      1,
    )
      .mul(mix(look.z, 0.85, needle))
      .mul(float(1).sub(w.z))
      .mul(float(1).sub(w.w.mul(0.6)))
      .toVar();
    const humus = num('uFloorShade')
      .mul(smoothstep(0.05, 0.6, floor))
      .mul(patch.mul(0.5).add(0.75))
      .mul(float(1).sub(w.w))
      .toVar();

    const rubble = float(0).toVar();
    const stone = float(0).toVar();
    let bank: F = float(0) as unknown as F;
    /** Pale matted dead grass beside the road (`RoadDef.verge.straw`). */
    const mat = float(0).toVar();
    if (!far) {
      const baked = attribute('ground', 'vec4').toVarying('vGround');
      bank = baked.y.mul(num('uBankShade')).toVar() as unknown as F;
      mat.assign(baked.z);
      If(baked.x.greaterThan(0.004), () => {
        const n = noise(p, 0.37, 0.11)
          .mul(0.6)
          .add(noise(p, 1.3, 0.47).mul(0.4));
        rubble.assign(
          smoothstep(0.15, 0.85, baked.x.mul(1.25).add(n.sub(0.5).mul(0.9)))
            .mul(0.85)
            .mul(min(1, baked.x.mul(4))),
        );
        litter.mulAssign(float(1).sub(rubble.mul(0.6)));
      });
    }

    // Hummocks, tussocks and clumps: the sward opens over soil and old litter between them, stone breaks through on top.
    const depth = num('uDepth')
      .mul(mix(num('uDepthOpen'), 1, smoothstep(0.05, 0.5, floor)))
      .toVar();
    const hollow = float(0).toVar();
    /** The same without the sizes a pixel spans: on a face seen edge-on they would tilt every other pixel. */
    const bumps = float(0).toVar();
    If(depth.greaterThan(0), () => {
      const hum = noise(p, 0.083, 0.83).sub(0.5).toVar();
      const tus = noise(p, 0.28, 0.29).sub(0.5).toVar();
      const clu = noise(p, 0.83, 0.51).sub(0.5).toVar();
      hollow.assign(hum.add(tus).mul(0.8).add(clu.mul(0.5)));
      const step = max(length(g.dx), length(g.dy)).toVar();
      const seen = (size: number) =>
        float(1).sub(smoothstep(size * 0.25, size * 0.8, step));
      bumps.assign(
        hum
          .mul(seen(3))
          .add(tus.mul(seen(0.9)))
          .mul(0.8)
          .add(clu.mul(seen(0.3)).mul(0.5)),
      );
      const gap = tus.mul(0.9).add(clu.mul(0.6)).add(hum.mul(0.4));
      const bare = depth
        .mul(w.x)
        .mul(float(1).sub(smoothstep(-0.32, -0.12, gap)))
        .mul(0.55)
        .toVar();
      const open = float(1)
        .sub(smoothstep(0.1, 0.5, floor))
        .toVar();
      const share = uniformOf(u.uDepthBare, 'vec2');
      const soil = mix(0.12, share.x, open).toVar();
      const more = bare.mul(max(0, soil.sub(0.12))).mul(1.5);
      w.x.assign(max(0, w.x.sub(bare).sub(more)));
      w.y.addAssign(bare.mul(soil).add(more));
      litter.addAssign(float(1).sub(litter).mul(bare).mul(float(1).sub(soil)));
      If(share.y.greaterThan(0), () => {
        const high = uniformOf(u.uStoneHigh, 'vec3');
        const fine = float(1).sub(smoothstep(15, 40, away));
        const crest = float(1).sub(smoothstep(150, 400, away));
        const knoll = noise(p, 0.021, 0.17)
          .sub(0.5)
          .mul(0.5)
          .add(noise(p, 0.0083, 0.63).sub(0.5).mul(0.45));
        const rise = mix(knoll, hum.mul(0.8), crest).add(
          tus.mul(0.35).add(clu.mul(0.3)).mul(fine),
        );
        const up01 = high.z
          .greaterThan(0)
          .select(smoothstep(high.x, high.y, positionWorld.y), 0)
          .toVar();
        const crop0 = smoothstep(
          float(0.38).sub(up01.mul(0.08)),
          float(0.62).sub(up01.mul(0.1)),
          noise(p, 0.011, 0.41),
        );
        const steep = far
          ? high.z
              .greaterThan(0)
              .select(smoothstep(0.5, 0.78, up), smoothstep(0.78, 0.92, up))
          : smoothstep(0.78, 0.92, up);
        stone.assign(
          min(1, depth.mul(share.y.add(high.z.mul(up01))).mul(2))
            .mul(open)
            .mul(w.x.add(w.y))
            .mul(crop0)
            .mul(steep)
            .mul(
              smoothstep(
                float(0.03).sub(up01.mul(0.03)),
                float(0.15).sub(up01.mul(0.04)),
                rise,
              ),
            ),
        );
        if (far) {
          stone.mulAssign(0.75);
          w.xy.mulAssign(float(1).sub(stone));
          w.z.addAssign(stone);
        } else rubble.assign(max(rubble, stone));
      });
      const edge = depth.mul(4).mul(w.x).mul(w.y).mul(tus).mul(0.9).toVar();
      w.y.assign(max(0, w.y.add(edge)));
      w.x.assign(max(0, w.x.sub(edge)));
    });
    // Ploughed land, as the GLSL has it (world/terrain-material.ts).
    const furrow = uniformOf(u.uPlough, 'vec4');
    const plough = furrow.w
      .mul(smoothstep(0.03, 0.08, dot(splat, vec4(1)).sub(1)))
      .toVar();
    const clods = float(0).toVar();
    const soilTone = vec3(1).toVar();
    const strawBits = float(0).toVar();
    // (two sizes, one turned: a single one repeats every 1.6 m)
    const tufts = () =>
      noise(p, 0.61, 0.43)
        .mul(0.4)
        .add(noise(p.yx as unknown as V2, 0.143, 0.19).mul(0.6));
    If(plough.greaterThan(0), () => {
      const side = vec2(furrow.y.negate(), furrow.x);
      const at = dot(p, side)
        .add(noise(p, 0.0093, 0.71).mul(5))
        .toVar();
      const across = abs(dot(g.dx, side))
        .add(abs(dot(g.dy, side)))
        .toVar();
      const wide = max(length(g.dx), length(g.dy)).toVar();
      const gone = (from: number, to: number, x: F) =>
        float(1).sub(smoothstep(from, to, x));
      const clod = noise(p, 0.93, 0.27).sub(0.5).toVar();
      const fine = gone(0.05, 0.16, wide as unknown as F).toVar();
      const row = sin(at.div(furrow.z).add(clod.mul(0.9)).mul(6.2832))
        .mul(gone(0.12, 0.3, across as unknown as F))
        .toVar();
      const pass = sin(
        at
          .div(furrow.z.mul(8))
          .add(noise(p, 0.05, 0.13).sub(0.5).mul(0.5))
          .mul(6.2832),
      )
        .mul(gone(0.9, 2.4, across as unknown as F))
        .toVar();
      const rise = row
        .mul(0.95)
        .add(clod.mul(1.5).mul(gone(0.15, 0.45, wide as unknown as F)))
        .add(noise(p, 2.7, 0.61).sub(0.5).mul(1.6).mul(fine))
        .toVar();
      clods.assign(rise.mul(plough).mul(0.05));
      const dust = noise(p, 0.0137, 0.37)
        .mul(0.6)
        .add(noise(p, 0.047, 0.91).mul(0.4))
        .toVar();
      soilTone.assign(
        mix(
          vec3(1),
          mix(
            vec3(0.6, 0.53, 0.47),
            vec3(1.3, 1.24, 1.14),
            clamp(
              rise
                .mul(0.42)
                .add(pass.mul(0.16))
                .add(dust.sub(0.5).mul(1.3))
                .add(0.5),
              0,
              1,
            ),
          ),
          plough,
        ),
      );
      const lie = vec2(dot(p, furrow.xy).mul(2.3), at.mul(7));
      strawBits.assign(
        mix(
          0.1,
          smoothstep(0.6, 0.72, noise(lie as unknown as V2, 1)).mul(0.55),
          fine,
        )
          .mul(smoothstep(0.35, 0.6, dust))
          .mul(plough),
      );
      const green = smoothstep(0.56, 0.76, noise(p, 0.031, 0.17)).mul(
        smoothstep(0.5, 0.64, tufts().add(pass.mul(0.08)).sub(row.mul(0.06))),
      );
      const seedlings = plough.mul(w.y).mul(0.6).mul(green).toVar();
      w.x.assign(mix(w.x, 0.04, plough).add(seedlings));
      w.y.assign(max(0, float(1).sub(w.x).sub(w.z).sub(w.w)));
    });
    /** The shader grass here: height (m), cover, tufts (`TurfDef`). */
    const blades = vec3(0).toVar();
    if (shaderGrass() && !far) {
      const own = uniformOf(u.uTurf, 'vec4');
      const high = uniformOf(u.uTurfHigh, 'vec4');
      const look = mix(
        own.xy,
        high.zw,
        smoothstep(high.x, high.y, positionWorld.y),
      ).mul(vec2(1).sub(vec2(0.6, 0.5).mul(own.w.mul(floor))));
      blades.assign(vec3(look, own.z));
      // A dry sward is bunches a hand to a foot wide with the earth showing between them (their mean where a pixel spans them).
      const gaps = float(1).sub(blades.y).mul(float(1).sub(floor)).toVar();
      If(gaps.greaterThan(0.01), () => {
        const n = noise(p, 0.61, 0.37)
          .mul(0.5)
          .add(noise(p, 1.7, 0.19).mul(0.5));
        const between = float(1).sub(
          smoothstep(-0.06, 0.06, n.sub(0.32).sub(gaps.mul(0.36))),
        );
        const step = max(length(g.dx), length(g.dy));
        const open = mix(between, gaps, smoothstep(0.15, 0.5, step))
          .mul(w.x)
          .mul(0.85)
          .toVar();
        w.x.subAssign(open);
        w.y.addAssign(open);
      });
    }
    if (!far) {
      If(mat.greaterThan(0.004), () => {
        // (in tatters towards its edges, not a painted band)
        const torn = noise(p, 1.7, 0.83)
          .sub(0.5)
          .add(noise(p, 0.47, 0.29).sub(0.5).mul(0.7));
        mat.assign(
          smoothstep(0.1, 0.6, mat.add(torn.mul(0.7))).mul(min(1, mat.mul(4))),
        );
        const soil = w.y.add(w.w).mul(mat).toVar();
        w.y.mulAssign(float(1).sub(mat));
        w.w.mulAssign(float(1).sub(mat));
        w.x.addAssign(soil);
        // (the stalks themselves: the strewn needles' scan, drawn large and bleached)
        litter.assign(max(litter, mat.mul(0.8)));
        // (trodden flat: little of the short turf stands up from it)
        blades.x.mulAssign(float(1).sub(mat.mul(0.6)));
      });
    }
    const rest = float(1).sub(litter).mul(float(1).sub(rubble)).toVar();
    w.mulAssign(rest);
    crop.mulAssign(rest);

    // --- the scans ---------------------------------------------------------------------------
    const tint = col('uTintGrass');
    const straw = num('uStraw');
    const drift = noise(p, 0.019, 0.21)
      .mul(0.6)
      .add(noise(p, 0.083, 0.53).mul(0.4))
      .toVar();
    const grass = (scan: V3): V3 => {
      const l = luma(scan).toVar();
      const own = clamp(scan.div(max(l, 1e-4)).div(MEADOW), 0.4, 2.2);
      const c = mix(
        scan,
        tint.mul(l.div(0.09)).mul(mix(vec3(1), own, 0.6)),
        num('uTintAmount'),
      ).toVar();
      if (!far) {
        const clump = noise(p, 0.43, 0.13);
        const tuft = noise(p, 1.9, 0.71);
        c.assign(
          mix(
            c,
            w3(1.6, 1.32, 0.62).mul(luma(c as unknown as V3)),
            smoothstep(float(0.52).sub(straw.mul(0.14)), 0.85, clump).mul(
              straw.mul(0.35).add(0.4),
            ),
          ),
        );
        c.mulAssign(
          float(0.74)
            .sub(straw.mul(0.14))
            .add(tuft.mul(straw.mul(0.3).add(0.52))),
        );
      }
      c.mulAssign(
        mix(
          vec3(1),
          mix(
            w3(0.55, 0.8, 0.45),
            w3(1.35, 1.2, 0.6),
            smoothstep(0.38, 0.62, drift),
          ),
          num('uVariety'),
        ),
      );
      const lush = c.mul(w3(0.62, 1, 0.5));
      const dry = w3(1.9, 1.45, 0.62).mul(luma(c as unknown as V3));
      const living = mix(
        c,
        damp.greaterThan(0).select(lush, dry),
        damp.greaterThan(0).select(min(1, damp.mul(1.15)), damp.mul(-0.55)),
      ) as unknown as V3;
      if (far) return living;
      // (the mat's ground: bleached)
      const bleached = w3(0.3, 0.23, 0.11).mul(
        clamp(l.div(0.09), 0.2, 2).mul(0.45).add(0.55),
      );
      return mix(living, bleached, mat.mul(0.9)) as unknown as V3;
    };
    const strewn = needle
      .greaterThan(noise(p, 0.71, 0.37))
      .or(mat.greaterThan(0.2))
      .toVar();
    const needles = scanOf('needles');
    const leaves = scanOf('litter');
    const layers: ScanLayer[] = [
      {
        scan: {
          layer: look.x as unknown as F,
          size: look.y as unknown as F,
          mean: GROUND_MEAN.grassSummer,
        },
        weight: w.x as unknown as F,
        relief: 0.12,
        colour: grass,
      },
      {
        scan: scanOf('soil'),
        weight: w.y as unknown as F,
        relief: 0.35,
        colour: (c) =>
          mix(
            c
              .mul(mix(vec3(1), w3(0.6, 0.52, 0.44), clamp(humus, 0, 1)))
              .mul(soilTone),
            w3(0.42, 0.33, 0.19),
            strawBits,
          ) as unknown as V3,
      },
      { scan: scanOf('rock'), weight: w.z as unknown as F, lift: 0.05 },
      {
        scan: scanOf('gravel', d.gravelSharp),
        weight: w.w as unknown as F,
        lift: 0.1,
        colour: (c) => {
          if (far) return c;
          // (close up the scan is magnified: once more at a third of the size)
          const k = float(1)
            .sub(smoothstep(6, 20, away))
            .toVar();
          const fine = float(1).toVar();
          If(k.greaterThan(0), () => {
            const s = scanOf('gravel', d.gravelSharp);
            const t = tap(s, turnedFooting(g, 0.6, -0.8, 7.3), 3.1);
            fine.assign(
              mix(
                1,
                clamp(luma(t.rgb as unknown as V3).div(s.mean), 0.4, 2.2),
                deep ? k.mul(0.6).mul(grainLeft(deep)) : k.mul(0.6),
              ),
            );
          });
          return c.mul(fine) as unknown as V3;
        },
      },
      {
        // (one scan a pixel: strewn needles over leaves where they mix)
        scan: {
          layer: strewn.select(
            float(needles.layer as number),
            float(leaves.layer as number),
          ) as unknown as F,
          size: strewn
            .select(float(needles.size as number), float(leaves.size as number))
            .mul(mat.greaterThan(0.2).select(1.6, 1)) as unknown as F,
          mean: strewn.select(
            float(needles.mean as number),
            float(leaves.mean as number),
          ) as unknown as F,
        },
        weight: litter as unknown as F,
        lift: 0.1,
        relief: 0.4,
        colour: (c) => {
          const out = c.toVar();
          // Fresh leaves in autumn: thickest near the trunks, in drifts further out.
          If(look.w.greaterThan(0.01).and(needle.lessThan(0.98)), () => {
            const leaf = tap({ ...scanOf('leaves'), mean: 1 }, g).rgb.mul(
              w3(1.3, 1.08, 0.62),
            );
            const k = look.w
              .mul(float(1).sub(needle))
              .mul(
                clamp(
                  smoothstep(0.3, 0.6, noise(p, 0.06, 0.77)).add(
                    cover.sub(0.55).mul(1.6),
                  ),
                  0,
                  1,
                ),
              );
            out.assign(mix(out, leaf, k.mul(0.9)));
          });
          If(mat.greaterThan(0), () => {
            const l = luma(c).div(float(needles.mean as number));
            out.assign(
              mix(
                out,
                // (the scan is soft: its stalks and the gaps between set apart)
                w3(0.34, 0.26, 0.12).mul(clamp(l.mul(l), 0.3, 2.4)),
                min(1, mat.mul(1.3)),
              ),
            );
          });
          return out as unknown as V3;
        },
      },
      {
        scan: scanOf('stubble'),
        weight: crop as unknown as F,
        relief: 0.1,
        colour: (c) =>
          col('uTintCrop')
            .mul(mix(0.8, 1.15, clamp(luma(c).div(0.09), 0, 2).mul(0.5)))
            .mul(patch.mul(0.3).add(0.85)) as unknown as V3,
      },
    ];
    if (!far)
      layers.push({
        scan: scanOf('rubble'),
        weight: rubble as unknown as F,
        lift: 0.08,
        colour: (c) =>
          c.mul(
            mix(
              col('uRubbleTint'),
              col('uStoneTint'),
              clamp(stone.div(max(rubble, 1e-4)), 0, 1).mul(num('uStoneOwn')),
            ),
          ) as unknown as V3,
      });
    const laid = layGround(layers, g);
    if (deep) laid.colour.mulAssign(gapShade(deep));
    const soft = depth.mul(w.x.add(litter.mul(0.8)).add(w.y.mul(0.5))).toVar();
    const lit = laid.colour
      .mul(mix(0.78, 1.16, broad))
      .mul(soft.mul(hollow).mul(0.8).add(1))
      .mul(float(1).sub(bank.mul(0.35)))
      .toVar();
    if (shaderGrass() && !far) {
      lit.assign(
        turf(
          lit as unknown as V3,
          laid.shares[0] as F,
          splat.x as unknown as F,
          p,
          g,
          away,
          blades as unknown as V3,
        ),
      );
    }
    // Far grass (sward.ts), over what little shows between its plants.
    const uncovered = float(1).toVar();
    if (swardLook.on) {
      const s = sward(p, g, away).toVar();
      lit.assign(mix(lit.mul(float(1).sub(s.w.mul(0.3))), s.xyz, s.w));
      uncovered.subAssign(s.w);
    }
    if (swardLook.crop) {
      const s = farCrop(p, g, away).toVar();
      lit.assign(mix(lit, s.xyz, s.w));
      uncovered.mulAssign(float(1).sub(s.w));
    }
    const colour = lit;
    // (what grows here soaks less dark than the soil: wet.ts)
    if (wetStage())
      plantShare.assign(
        max(laid.shares[0], laid.shares[5])
          .add(laid.shares[4].mul(min(1, mat.mul(1.3))))
          .mul(uncovered)
          .add(uncovered.oneMinus()),
      );

    const wetness = clamp(ws.wet.x, 0, 1);
    const sheen = GROUND_PBR
      ? (mix(
          1,
          mix(d.gravelSpec, WET_GRAVEL_SPEC, wetness),
          laid.shares[3],
        ).mul(
          mix(
            1,
            mix(num('uSheen'), 1, wetness),
            laid.shares[0].add(laid.shares[4]),
          ),
        ) as unknown as F)
      : undefined;
    if (far)
      return {
        colour: colour as unknown as V3,
        sheen: sheen && (sheen.mul(uncovered) as unknown as F),
      };
    const shown = detail
      .greaterThan(0)
      .select(
        float(1).sub(smoothstep(detail.mul(d.reliefFade), detail, away)),
        0,
      )
      .toVar() as unknown as F;
    return {
      colour: colour as unknown as V3,
      rough: GROUND_PBR
        ? (mix(0.96, laid.rough, shown) as unknown as F)
        : undefined,
      relief: {
        slope: laid.slope.mul(num('uScanRelief')) as unknown as V2,
        deep: deep?.near,
        height: laid.height
          .add(soft.mul(bumps).mul(2.4))
          .add(clods) as unknown as F,
        amount: shown.mul(num('uRelief')).mul(uncovered) as unknown as F,
        g,
      },
      sheen: sheen && (sheen.mul(uncovered) as unknown as F),
      sky: float(1).sub(bank) as unknown as F,
    };
  });
}

/** The ray's walk through the bare ground beside a road (engine/gpu/earth.ts): gravel or soil, whichever there is more of. */
function walkVerge(g: Footing, away: F, splat: V4): Walk {
  const r = ray();
  const gravel = splat.w.greaterThan(splat.y).toVar();
  const layer = gravel.select(
    float(EARTH_LAYER.gravel),
    float(EARTH_LAYER.soil),
  );
  const size = gravel.select(
    float(GROUND_SCAN.gravel),
    float(GROUND_SCAN.soil),
  );
  // (none where the two are as much, so the change from one to the other has no step)
  const tall = smoothstep(0.45, 0.8, max(splat.w, splat.y))
    .mul(gravel.select(earthLook.loose, earthLook.soil))
    .toVar() as unknown as F;
  const shape = () => ({ base: float(0) as unknown as F, stones: tall });
  return walk(
    g,
    away,
    { ...r, steep: r.steep.mul(step(0.001, tall)) as unknown as F },
    tall.mul(0.6).toVar() as unknown as F,
    shape,
    () => shape,
    {
      layer: layer.toVar() as unknown as F,
      size: size.toVar() as unknown as F,
    },
  );
}

/** No ground between a culvert end's wing walls (`setCulvertHoles`). */
function cutHoles(
  node: NodeMaterial,
  u: Record<string, { value: unknown }>,
): void {
  const ends = u.uCulvertHole.value as V4[];
  const at = uniformArray(ends as never, 'vec4').setGroup(renderGroup);
  const n = int(uniformOf(u.uCulvertN, 'float'));
  after(node, 'setupDiffuseColor', () => {
    const cut = Fn(() => {
      const out = float(0).toVar();
      Loop(ends.length / 2, ({ i }) => {
        If(i.greaterThanEqual(n), () => {
          Break();
        });
        const a = at.element(i.mul(2)) as unknown as V4;
        const b = at.element(i.mul(2).add(1)) as unknown as V4;
        const v = positionWorld.xz.sub(a.xy).toVar();
        const t = dot(v, a.zw).toVar();
        const side = v.x.mul(a.w).sub(v.y.mul(a.z)).abs();
        If(
          t
            .greaterThan(b.w)
            .and(t.lessThan(b.x))
            .and(side.lessThan(b.y.add(max(t, 0).mul(b.z)))),
          () => {
            out.assign(1);
          },
        );
      });
      return out;
    })();
    Discard(cut.greaterThan(0.5));
  });
}
