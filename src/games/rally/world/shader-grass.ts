/**
 * Shader grass (every WebGPU page; WebGL has the scattered grass cards, `?shadergrass=1`: this there too): grass with no
 * polygons. The near ground's fragment shader takes each view ray through a thin layer over the ground and walks the
 * blade cells it crosses, one tapered, leaning blade per cell (all of it from a hash: no textures, no instances, nothing
 * on the CPU). With it on, the grass cards are not scattered. Blades lie inside the ground's own outline: none stand against the sky or lean over the road.
 * The tall grass-like plants (meadow, wheat, reeds) stand up from the ground: world/shader-plants.ts.
 */
import { gpuBackend } from '../engine/gpu/switch';
import { urlParam } from '../engine/url-param';
import type { ScatterRule } from '../maps/shared/types';

const TRIAL = urlParam('shadergrass') === '1';
let told: boolean | null = null;

/** Does this page draw shader grass? Known once its renderer has started (`prepareRenderer`), before any world is built. */
export function shaderGrass(): boolean {
  return told ?? (TRIAL || gpuBackend() !== null);
}

/** The terrain worker draws nothing itself: its page tells it. */
export function tellShaderGrass(on: boolean): void {
  told = on;
}

export type PlantKind = 'tall' | 'crop' | 'reed';
/** Mean height (m) of the grass assets at scale 1. */
const HEIGHT: Record<string, number> = {
  tall_grass: 0.9,
  dry_grass: 0.57,
  grass_tuft: 0.46,
  spring_grass: 0.4,
};
const REEDS = /^(reeds|cattails)(_|$)/;

/** What a detail rule grows as a shader plant (undefined: it stays cards). Low grass is the ground shader's turf. */
export function plantKind(rule: ScatterRule): PlantKind | undefined {
  if (!rule.detail) return undefined;
  if (/^(green_)?wheat(_block)?$/.test(rule.asset)) return 'crop';
  // (a ditch's reeds belong to its reed bed, world/reed-bed.ts)
  if (REEDS.test(rule.asset)) return rule.channelDist ? undefined : 'reed';
  if (rule.asset === 'tall_grass') return 'tall';
  if (rule.asset in HEIGHT && rule.scale[1] >= 1.8) return 'tall';
  return undefined;
}

/** Mean height (m) of a rule's plants. */
export function plantHeight(rule: ScatterRule): number {
  const s = (rule.scale[0] + rule.scale[1]) / 2;
  if (REEDS.test(rule.asset))
    return (rule.asset.endsWith('_young') ? 1 : 2) * s;
  return (HEIGHT[rule.asset] ?? 1) * s;
}

/** Declarations (global scope of the fragment shader). */
export const SHADER_GRASS_PARS = `
#ifdef SHADER_GRASS
uniform vec4 uTurf;
uniform vec4 uTurfHigh;
vec3 sgHash(vec2 c) {
  vec3 p = fract(vec3(c.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx);
}
// The ray into the ground point g, coming along toCam (unit, ground to eye), through blades up to hMax tall: the first
// blade it meets, as (height on the blade 0 root .. 1 tip, the blade's random number); x = -1: it reached the soil.
// cover: the share of the cells that grow a blade.
vec2 sgMarch(vec2 g, vec3 toCam, float cell, float hMax, float halfWidth, float cover) {
  vec2 run = toCam.xz / max(toCam.y, 0.08);
  vec2 start = g + run * hMax;
  vec2 d = -run * hMax;
  d += vec2(equal(d, vec2(0.0))) * 1e-5;
  vec2 c = floor(start / cell);
  vec2 stp = sign(d);
  vec2 tDelta = abs(cell / d);
  vec2 tMax = (c * cell + step(vec2(0.0), d) * cell - start) / d;
  float dd = dot(d, d);
  float t = 0.0;
  for (int i = 0; i < 18; i++) {
    vec3 r = sgHash(mod(c, 1024.0));
    if (fract(r.x * 13.71) < cover) {
      // Tufts: the blades of a patch of 4 x 4 cells share a height.
      float tuft = sgHash(mod(floor(c * 0.25), 1024.0) + 71.0).x;
      vec2 root = (c + 0.08 + 0.84 * r.xy) * cell;
      float bh = hMax * (0.3 + 0.7 * tuft) * (0.6 + 0.4 * r.z);
      vec2 lean = (sgHash(mod(c, 1024.0) + 19.0).xy - 0.5) * cell * 1.1;
      // The ray's nearest point to the blade, no higher than its tip.
      float u = max(clamp(dot(root + lean * 0.3 - start, d) / dd, 0.0, 1.0), 1.0 - bh / hMax);
      float s = hMax * (1.0 - u) / bh;
      if (length(start + d * u - root - lean * s * s) < halfWidth * (1.0 - 0.8 * s)) return vec2(s, fract(tuft + r.x * 0.35));
    }
    if (tMax.x < tMax.y) {
      t = tMax.x;
      tMax.x += tDelta.x;
      c.x += stp.x;
    } else {
      t = tMax.y;
      tMax.y += tDelta.y;
      c.y += stp.y;
    }
    if (t > 1.0) return vec2(-1.0, 0.0);
  }
  // (a long grazing ray: by now it is in among the blades)
  return cover > 0.6 ? vec2(0.45, 0.5) : vec2(-1.0, 0.0);
}
#endif
`;

/**
 * Shades `col` (the blended ground colour) as blades where the grass layer of the blend shows (`wb.x`). Sets `sgAmt`,
 * the share of the pixel that is blades (0 = untouched), declared whether or not the trial is on.
 */
export const SHADER_GRASS_SHADE = `
float sgAmt = 0.0;
#if defined( SHADER_GRASS ) && !defined( TERRAIN_FAR )
{
  vec3 sgRay = cameraPosition - vWPos;
  float sgDist = length(sgRay);
  // Thick where the grass layer of the blend shows, thin over the soil openings of a grass surface (splat grass).
  float sgCover = max(smoothstep(0.2, 0.75, wb.x), 0.3 * smoothstep(0.5, 0.9, vSplat.x));
  float sgUp = smoothstep(uTurfHigh.x, uTurfHigh.y, vWPos.y);
  float sgCrown = uTurf.w * floorCover;
  sgCover *= mix(uTurf.y, uTurfHigh.w, sgUp) * (1.0 - 0.5 * sgCrown);
  sgAmt = (1.0 - smoothstep(28.0, 45.0, sgDist)) * smoothstep(0.02, 0.25, sgCover);
  if (sgAmt > 0.0) {
    // Bigger cells further out (dithered between the steps), and a blade never thinner than about a pixel.
    float sgDither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float sgLevel = floor(clamp(log2(sgDist / 11.0) + sgDither, 0.0, 2.0));
    float sgCell = 0.065 * exp2(sgLevel);
    float sgPixel = min(length(dpx), length(dpy));
    float sgHalf = clamp(sgPixel * 0.8, 0.011 * exp2(sgLevel * 0.7), sgCell * 0.34);
    // Tufts and thin patches: the height drifts over a metre or two.
    float sgHigh = mix(uTurf.x, uTurfHigh.z, sgUp) * (1.0 - 0.6 * sgCrown) * (0.45 + 1.1 * texture2D(tMacro, wp * 0.21 + 0.31).r);
    // (a slow warp of the cells, so their rows never line up into a comb)
    vec2 sgWarp = vec2(texture2D(tMacro, wp * 0.21 + 0.11).r, texture2D(tMacro, wp * 0.21 + 0.57).r) * 0.24;
    vec2 hit = sgMarch(wp + sgWarp, sgRay / sgDist, sgCell, sgHigh, sgHalf, sgCover);
    vec3 sgCol = col * mix(1.0, 0.66, sgCover);
    if (hit.x >= 0.0) {
      // Dark at the root, light at the tip; some blades gone to straw, some still green.
      sgCol = col * (0.55 + 1.05 * hit.x) * (0.82 + 0.36 * hit.y);
      sgCol *= mix(vec3(0.86, 1.04, 0.8), vec3(1.16, 1.02, 0.76), smoothstep(0.25, 0.75, hit.y));
    }
    col = mix(col, sgCol, sgAmt);
  }
}
#endif
`;
