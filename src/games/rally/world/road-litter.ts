import { Vector4, type WebGLProgramParametersWithUniforms } from 'three';
import {
  GROUND_LAYER,
  GROUND_MEAN,
  GROUND_SCAN,
} from '../engine/ground-textures';
import type { LitterData } from '../engine/gpu/litter';
import type { RoadDef } from '../maps/shared/types';
import { getTerrainMaterial } from './terrain-material';

/**
 * Fallen litter on the roads (gravel ribbon, stage asphalt, road engine v2 paving): the forest floor's own litter
 * (world/terrain-material.ts) where the baked canopy has crowns over the road (`wsCanopyCover`), with the same season
 * amount, pine-needle share and autumn leaves, so it runs on from the verge. Each road shader says where it may lie (a
 * mask: edges, not the wheel paths) and how thick the surface lets it settle; the map scales it (`RoadDef.roadLitter`).
 */

/** x amount at and below the stage start, y / z world heights it ramps over, w amount from z up (`setRoadLitter`). */
const uRoadLitter = { value: new Vector4(1, 0, 1, 1) };
/** The same for the WebGPU roads (engine/gpu/litter.ts): the terrain's uniforms and the map's amount. */
export const roadLitterData = (): LitterData => ({
  uniforms: getTerrainMaterial().userData.uniforms,
  roadLitter: uRoadLitter,
});

/** The map's road litter (`RoadDef.roadLitter`); `startY` = the stage start's height (the climb is counted from it). */
export function setRoadLitter(
  def: RoadDef['roadLitter'],
  startY: number,
): void {
  const amount = def?.amount ?? 1;
  const [r0, r1] = def?.climb?.rise ?? [0, 1];
  uRoadLitter.value.set(
    amount,
    startY + r0,
    startY + Math.max(r1, r0 + 1),
    def?.climb?.amount ?? amount,
  );
}

export const ROAD_LITTER_DEFINES = {
  RL_LIT_LAYER: GROUND_LAYER.litter.toFixed(1),
  RL_LIT_SCALE: (1 / GROUND_SCAN.litter).toFixed(4),
  RL_LIT_MEAN: GROUND_MEAN.litter.toFixed(4),
  RL_NDL_LAYER: GROUND_LAYER.needles.toFixed(1),
  RL_NDL_SCALE: (1 / GROUND_SCAN.needles).toFixed(4),
  RL_NDL_MEAN: GROUND_MEAN.needles.toFixed(4),
  RL_LEAF_LAYER: GROUND_LAYER.leaves.toFixed(1),
  RL_LEAF_SCALE: (1 / GROUND_SCAN.leaves).toFixed(4),
};

/** Uniforms of the chunk (the terrain's own: tGround, the season look, the needle share; and the map's scale). */
export function addRoadLitterUniforms(
  shader: WebGLProgramParametersWithUniforms,
): void {
  const t = getTerrainMaterial().userData.uniforms as Record<
    string,
    { value: unknown }
  >;
  Object.assign(shader.uniforms, {
    tGround: t.tGround,
    uGroundLook: t.uGroundLook,
    uFloorShade: t.uFloorShade,
    tMoist: t.tMoist,
    uMoistMap: t.uMoistMap,
    uRoadLitter,
  });
}

/**
 * GLSL: uniforms (without tGround, which the road shaders declare) and `rlLitter`. `rlLitter( wp, y, mask,
 * hBase, dpx, dpy, out col, out rgh )` = the share of this pixel the litter covers (0..1), its colour and roughness:
 * `mask` 0..1 where it may lie, `hBase` the surface's own height round its mean (1: stones stand out of a thin cover).
 */
export const ROAD_LITTER_GLSL = /* glsl */ `
uniform vec4 uGroundLook;
uniform float uFloorShade;
uniform sampler2D tMoist;
uniform vec4 uMoistMap;
uniform vec4 uRoadLitter;
float rlHash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float rlNoise( vec2 p ) {
  vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( rlHash( i ), rlHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( rlHash( i + vec2( 0.0, 1.0 ) ), rlHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float rlLitter( vec2 wp, float y, float mask, float hBase, vec2 dpx, vec2 dpy, out vec3 col, out float rgh ) {
  col = vec3( 0.0 );
  rgh = 0.96;
  float amt = mix( uRoadLitter.x, uRoadLitter.w, smoothstep( uRoadLitter.y, uRoadLitter.z, y ) );
  if ( uGroundLook.z <= 0.0 || mask * amt <= 0.0 ) return 0.0;
  // (a map with no canopy texture at all: no trees to drop any)
  if ( wsCanopyMap.z <= 0.0 && wsCanopyLocalMap.z <= 0.0 ) return 0.0;
  // Crowns over the road, and the stand round it (crown cover over ~12 m, mip 2 of the 3 m canopy texture: leaves blow
  // in where no crown hangs right over the road); an amount past 2.5 also gathers them from the woods ~25 m round (mip
  // 3: a road whose woods stand back from it).
  float cover = wsCanopyCover( wp );
  float stand = 0.0;
  if ( wsCanopyMap.z > 0.0 ) {
    vec2 su = ( wp - wsCanopyMap.xy ) * wsCanopyMap.zw;
    stand = textureLod( wsCanopy, su, 2.0 ).g;
    if ( amt > 2.5 ) stand = max( stand, min( 1.0, amt - 2.5 ) * textureLod( wsCanopy, su, 3.0 ).g );
  }
  // No trees near: nothing to lie here, and nothing more to read.
  if ( max( cover, stand ) < 0.02 ) return 0.0;
  float floorCover = max( uFloorShade > 0.0 ? wsFloorCover( wp ) : cover, 0.85 * stand );
  cover = max( cover, 0.85 * stand );
  float m2 = texture2D( wsMacro, wp * 0.027 + 0.37 ).r;
  float mg = texture2D( tMoist, ( wp - uMoistMap.xy ) * uMoistMap.zw ).g;
  float needle = mg > 0.0 ? smoothstep( 0.3, 0.7, mg + ( m2 - 0.5 ) * 0.6 ) : 0.0;
  float lit = clamp( ( floorCover - 0.08 ) / 0.45 + ( m2 - 0.5 ) * 0.9, 0.0, 1.0 ) * mix( uGroundLook.z, 0.85, needle );
  // (in drifts along the road, a few metres long, ragged leaf by leaf)
  lit *= mask * amt * ( 0.3 + 0.9 * rlNoise( wp / 1.8 + 41.0 ) + 0.35 * ( rlNoise( wp / 0.35 + 13.0 ) - 0.5 ) );
  if ( lit <= 0.02 ) return 0.0;
  // One scan: needles or leaf litter, dithered where they mix (the terrain's rule).
  bool isN = needle > texture2D( wsMacro, wp * 0.71 + 0.37 ).r;
  float ls = isN ? RL_NDL_SCALE : RL_LIT_SCALE;
  vec4 l4 = textureGrad( tGround, vec3( wp * ls, isN ? RL_NDL_LAYER : RL_LIT_LAYER ), dpx * ls, dpy * ls );
  col = l4.rgb;
  rgh = l4.a;
  float hl = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) ) / ( isN ? RL_NDL_MEAN : RL_LIT_MEAN );
  // Fresh fallen leaves (autumn): golden, in drifts, thickest under the crowns (the terrain's).
  if ( uGroundLook.w > 0.01 && needle < 0.98 ) {
    vec3 cLeaf = textureGrad( tGround, vec3( wp * RL_LEAF_SCALE, RL_LEAF_LAYER ), dpx * RL_LEAF_SCALE, dpy * RL_LEAF_SCALE ).rgb * vec3( 1.3, 1.08, 0.62 );
    float lp = uGroundLook.w * ( 1.0 - needle ) * clamp( smoothstep( 0.3, 0.6, texture2D( wsMacro, wp * 0.06 + 0.77 ).r ) + ( cover - 0.55 ) * 1.6, 0.0, 1.0 );
    col = mix( col, cLeaf, lp * 0.9 );
  }
  // Leaf by leaf: \`lit\` is the share of the ground covered; the scan's own leaves (bright) and the surface's low spots go
  // first, a thin cover leaves the high stones bare.
  float lt = 0.5 - 0.35 * ( hl - 1.0 ) + 0.3 * ( hBase - 1.0 ) + 0.3 * ( rlNoise( wp / 0.09 + 3.0 ) - 0.5 );
  return smoothstep( lt - 0.1, lt + 0.1, 1.6 * lit );
}
`;
