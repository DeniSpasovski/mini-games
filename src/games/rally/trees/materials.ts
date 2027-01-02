import {
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  LessEqualDepth,
  type Material,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  RedFormat,
  RepeatWrapping,
  RGBADepthPacking,
  SRGBColorSpace,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { addWorldUniforms } from '../engine/world-shading';
import { urlParam } from '../engine/url-param';
import { BAYER_DITHER_8 } from '../world/lod-fade';
import {
  ALPHA_TEST,
  CLUSTER_COLS,
  CLUSTER_ROWS,
  spriteAtlas,
  type LeafStyle,
  type SpriteAtlas,
} from './leaftex';
import { imageReady, imageTexture } from '../engine/image-texture';
import { mix32, unit } from './math';
import type { Crown } from './mesh';
import {
  FAR_RAMP,
  FAR_SPRITES,
  FULL_DETAIL_DISTANCE,
  NEAR_SPRITES,
  ROAD_REACH,
  type BarkScan,
  type BarkTexture,
  type SpeciesDef,
} from './species';
import furrowedUrl from './bark/furrowed.webp';
import pineUrl from './bark/pine.webp';
import beechUrl from './bark/beech.webp';
import planeUrl from './bark/plane.webp';
import willowUrl from './bark/willow.webp';
import cedarUrl from './bark/cedar.webp';
import furrowedNUrl from './bark/furrowed-n.webp';
import pineNUrl from './bark/pine-n.webp';
import beechNUrl from './bark/beech-n.webp';
import planeNUrl from './bark/plane-n.webp';
import willowNUrl from './bark/willow-n.webp';
import cedarNUrl from './bark/cedar-n.webp';
import { TREE_SPRITE_AXES } from './sprite-attr';

/**
 * Shared materials of the tree module (the impostor bake and the drawing stage): bark and sprite atlas textures and
 * the tree shader code injected into three's standard / Lambert / depth / basic materials, so branches, foliage sprites and
 * impostors all go through the game's normal lit path (sun, sky, fog, shadow maps: trees/Foliage.md#shading).
 *
 * - **Level cross-fade** (trees/Lod.md#transition): the level and its fade are chosen on the CPU, once per frame per
 *   tree (trees/draw.ts); every instance carries `treeFade` = (fade 0..1, role, casts shadow, debug code): ONE number
 *   per tree, nothing derived from a vertex or pixel. Role 0 = solid, 1 = outgoing (keeps the pixels whose dither
 *   value is >= fade), 2 = incoming (keeps < fade), 3 = shadow caster only. The dither is an 8x8 ordered (Bayer)
 *   tile anchored to screen pixels: no gradient, no direction, nothing that could read as a wipe. Shadow casters are
 *   never dithered. Instances with nothing to draw collapse in the vertex shader.
 * - **Sprites** (trees/Foliage.md#sprites): every sprite vertex carries the sprite centre, its outline corner, size
 *   and heading (trees/sprite-attr.ts); `SPRITE_PROJECT` turns it into a quad facing the camera POSITION (`tlCam`, before shake), in every
 *   pass (depth prepass, lit pass, shadow pass) with the same code, so their depths match. Thinning
 *   (trees/Foliage.md#simplification) is computed there too, per tree, from its projected height.
 * - **Wind** (trees/Foliage.md#wind): the trunk bends with height^2, each limb sways about the trunk with its own
 *   phase and an amplitude growing with branch order and distance along the limb (`treeWind`), a sprite moves with
 *   its branch and flutters by a small turn. The impostor applies the trunk term only.
 * - **Shading**: per-tree hue / value (`treeInst`), baked AO, sprite normals = the crown ellipsoid's bent by the
 *   atlas normal map, light through the leaves = a wrap term weighted by the thickness map (engine/world-shading.ts
 *   `RALLY_FOLIAGE`). Foliage shaders read the 2 sprite atlas textures (the thickness rides in the normal map's
 *   alpha) + the shadow map + the cloud noise; the sky's diffuse light comes from spherical harmonics of the
 *   environment (`setTreeSky`) instead of a 4th texture, so sprites get the same sky ambient as the terrain.
 */

/**
 * Shared uniforms: `tlDebug` = debug view (trees/Lod.md#debug-view, trees/Drawing.md#debug: 0 off, 1 level tint
 * / fades / flicker, 2 lighting only, 3 normals only, 4 depth, 5 sprites failing the equal-depth test: magenta), `tlCam` / `tlPx` = the camera position before shake and the screen-height share
 * per (m / m) (sprite facing + thinning), `tlSky` = the environment's diffuse light as spherical harmonics and
 * `tlSkyOn` (0 until it is computed: then the hemisphere ambient is boosted instead).
 */
export const treeUniforms = {
  tlDebug: { value: 0 },
  tlCam: { value: new Vector3() },
  tlPx: { value: 0.87 },
  tlSky: { value: Array.from({ length: 9 }, () => new Vector3()) },
  tlSkyOn: { value: 0 },
  /** The fixed fills in leaves and wood (`TREE_LEAF_FILL`, `TREE_WOOD_FILL`) x this: the scene's light over a day's (`setTreeFill`). */
  tlFill: { value: 1 },
  /** Trees cast shadows within this horizontal distance of `tlCam` (m): decided per instance here, so the shadow
   * distance never makes a tree re-selected on the CPU (trees/Lod.md#active-set). */
  tlShadowD: { value: 1e9 },
  /**
   * Far crowns' sprite share (trees/draw.ts `spriteKeep`): x just past FAR_RAMP beyond the full-detail distance, y at
   * the impostor threshold. Far crowns are vertex bound, so they draw few, large sprites (`setFarSprites`).
   */
  tlFar: { value: new Vector2(FAR_SPRITES[0], FAR_SPRITES[1]) },
  /** Trees end here (m; 0 = no edge): they dissolve over its last 15% (trees/draw.ts `forestDistance`). */
  tlForest: { value: 0 },
  /** Per-tree data of the multi-drawn batches (trees/multi-draw.ts TreePool). */
  tmData: { value: null as Texture | null },
  /**
   * Sun flecks through the crown shadow proxies (`environment.canopyGaps`, 0 = the plain leafy holes): more and
   * larger gaps, lined up along the sun so a gap goes through both faces of a crown (`PROXY_HOLES`).
   */
  tlGaps: { value: 0 },
};

/** Sub-draws per multi-draw call, in ivec4s (`tmBase`): 128 batches. */
export const TREE_MULTI_DRAWS = 32;

/** The multi-draw path (trees/multi-draw.ts) for a tree material: per-tree data from the texture, gl_DrawID. */
/**
 * Tree sub-draws go in one `multiDrawElementsInstancedWEBGL` per material and part (trees/multi-draw.ts);
 * `?multidraw=0` draws them one call each (the path without WEBGL_multi_draw), for comparing.
 */
export const multiDrawExt = (): boolean =>
  (hasExt ??=
    (typeof location === 'undefined' ||
      new URLSearchParams(location.search).get('multidraw') !== '0') &&
    hasMultiDraw());
/** (asked for the first time by WebGL's own trees: the test makes a context, up to a second and a half) */
let hasExt: boolean | undefined;

/** Whether the browser has WEBGL_multi_draw (Firefox does not): without it the shaders have no gl_DrawID. */
function hasMultiDraw(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ok = !!gl.getExtension('WEBGL_multi_draw');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

function multi(m: Material): void {
  m.defines = {
    ...m.defines,
    TREE_MULTI: 1,
    TREE_MULTI_DRAWS,
    ...(multiDrawExt() ? { TREE_MULTI_EXT: 1 } : {}),
  };
  (m as Material & { extensions?: Record<string, boolean> }).extensions = {
    multiDraw: multiDrawExt(),
  };
}

// Dev: inspect / tweak from the console (`__treeUniforms.tlDebug.value = 2`).
(globalThis as { __treeUniforms?: typeof treeUniforms }).__treeUniforms =
  treeUniforms;

export { ALPHA_TEST };

/** The environment's diffuse light (SH, already times its intensity) for the foliage (engine/environment.ts). */
export function setTreeSky(coefficients: Vector3[], intensity: number): void {
  coefficients.forEach((c, i) =>
    treeUniforms.tlSky.value[i].copy(c).multiplyScalar(intensity),
  );
  treeUniforms.tlSkyOn.value = 1;
}

/** The trees' fixed fills stand for light thrown about among the leaves: `share` of a day's at night. */
export function setTreeFill(share: number): void {
  treeUniforms.tlFill.value = share;
}

/** Ambient boost while the sky SH is not computed yet (the IBL's share of the ambient). */
export const FALLBACK_AMBIENT = 2.4;

// --- GLSL ------------------------------------------------------------------------------------------------------

const VERTEX_PARS = /* glsl */ `
// Bit-identical positions in every program of a mesh (the sprite depth prepass and its lit pass).
invariant gl_Position;
uniform vec3 tlCam;
uniform float tlPx;
uniform float tlShadowD;
uniform vec2 tlFar;
uniform float tlForest;
const float TREE_FAR_RAMP = ${FAR_RAMP.toFixed(1)};
/** The first row's zones (species.ts ROAD_REACH): the fraction of the variant slot (treeInst.w) flags the tree. */
const float TREE_FULL_ROAD = ${ROAD_REACH.full.toFixed(1)};
const float TREE_FAR_RAMP_ROAD = ${ROAD_REACH.ramp.toFixed(1)};
/** Wind fades out towards this distance (m): past it a sway is under a pixel, so its vertex maths is skipped. */
const float TREE_WIND_FAR = 110.0;
#ifdef TREE_IMPOSTOR_GRID
// Placed by the vertex shader itself (world/far-forest.ts FAR_TREES), not instance attributes.
vec4 treeInst;
vec4 treeFade;
mat4 instanceMatrix;
float tgOut;
#elif defined( TREE_MULTI )
// One multi-draw per material and part (trees/multi-draw.ts): the tree's data from the shared texture, 8 texels a
// tree, at its batch's base (per sub-draw) + the instance. Read once, first thing in main (treeFetch).
// The sub-draw: gl_DrawID with the extension enabled, else a uniform set per draw (GL_ANGLE_multi_draw is defined
// whenever the GPU supports it, enabled or not: it cannot tell the two apart).
#ifdef TREE_MULTI_EXT
#define TREE_DRAW gl_DrawID
#else
uniform int tmDraw;
#define TREE_DRAW tmDraw
#endif
uniform highp sampler2D tmData;
uniform ivec4 tmBase[ TREE_MULTI_DRAWS ];
vec4 treeInst;
vec4 treeFade;
mat4 tmMatrix;
#define instanceMatrix tmMatrix
#ifdef TREE_SPRITE
vec4 treeLod;
#endif
void treeFetch() {
	int i = tmBase[ TREE_DRAW >> 2 ][ TREE_DRAW & 3 ] + gl_InstanceID;
	ivec2 p = ivec2( ( i & 255 ) << 3, i >> 8 );
	tmMatrix = mat4( texelFetch( tmData, p, 0 ), texelFetch( tmData, p + ivec2( 1, 0 ), 0 ), texelFetch( tmData, p + ivec2( 2, 0 ), 0 ), texelFetch( tmData, p + ivec2( 3, 0 ), 0 ) );
	treeInst = texelFetch( tmData, p + ivec2( 4, 0 ), 0 );
	treeFade = texelFetch( tmData, p + ivec2( 5, 0 ), 0 );
	#ifdef TREE_SPRITE
		treeLod = texelFetch( tmData, p + ivec2( 6, 0 ), 0 );
	#endif
}
#else
attribute vec4 treeInst;
attribute vec4 treeFade;
#endif
#ifndef TREE_IMPOSTOR
attribute vec4 treeWind;
#endif
#ifdef TREE_SPRITE
attribute vec4 treeSprite;
attribute float treeRank;
/** The crown's ellipsoid (object space): centre, horizontal radius; vertical radius. */
attribute vec4 treeCrown;
attribute float treeCrownY;
#ifndef TREE_MULTI
attribute vec4 treeLod;
#endif
varying vec3 vSprRight;
varying vec3 vSprUp;
/** Share of the sun its own crown lets through to the sprite (SPRITE_SHADOW_LOOKUP). */
varying float vTreeSelfT;
/** How much of its underside a card shows (TREE_UNDERSIDE): per card, from below. */
varying float vTreeUnder;
${TREE_SPRITE_AXES}
#endif
varying vec2 vTreeKeep;
varying vec2 vTreeTint;
varying float vTreeAO;
varying vec2 vTreeDebug;
/** Trunk sway (object space metres along the wind) at height y: light wind, a 20 m top about +-0.15 m, ~4 s a swing. */
float treeTrunk( float y, float phase, float gust ) {
	float hy = max( y, 0.0 );
	return 0.0003 * hy * hy * gust * ( sin( wsTime * 1.6 + phase ) + 0.3 * sin( wsTime * 3.5 + phase * 1.7 ) );
}
#ifdef TREE_SPRITE
/**
 * Sprite thinning (trees/Foliage.md#simplification), per tree: keep share k = TREE_KEEP_NEAR (species.ts NEAR_SPRITES)
 * inside the tree's full-detail distance (the first row's reaches farther) and above the thinning threshold (treeLod.z), falling to 0.25 at the impostor threshold
 * (treeLod.w); a sprite of rank r shrinks to nothing as k passes it, the rest grow by 1 / sqrt(k) so the crown keeps
 * its coverage.
 */
float treeSpriteScale( vec3 origin, float rank ) {
	vec3 centre = origin + vec3( 0.0, treeLod.x, 0.0 );
	float dist = max( distance( centre, tlCam ), 0.5 );
	float h = treeLod.y * tlPx / dist;
	float f = h < treeLod.z ? clamp( log( treeLod.z / h ) / log( treeLod.z / treeLod.w ), 0.0, 1.0 ) : 0.0;
	float road = step( 0.125, fract( treeInst.w ) );
	float full = mix( TREE_FULL, TREE_FULL_ROAD, road );
	float ramp = mix( TREE_FAR_RAMP, TREE_FAR_RAMP_ROAD, road );
	float k = mix( TREE_KEEP_NEAR, mix( tlFar.x, tlFar.y, f ), smoothstep( full, full + ramp, dist ) );
	const float w = 0.08;
	return smoothstep( rank, rank + w, k * ( 1.0 + w ) ) * inversesqrt( k );
}
#endif
`;

/** After begin_vertex: wind on branch vertices, the level visibility, tint / AO / debug varyings. */
const VERTEX_MAIN = /* glsl */ `
	vec3 tOrigin = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
	float tScale = length( instanceMatrix[ 0 ].xyz );
	mat3 tRot = mat3( instanceMatrix ) / tScale;
	vec3 tWindW = vec3( wsWind.x, 0.0, wsWind.y );
	tWindW = dot( tWindW, tWindW ) > 1e-6 ? normalize( tWindW ) : vec3( 1.0, 0.0, 0.0 );
	vec3 tWind = transpose( tRot ) * tWindW;
	float tWindK = wsWind.z * ( 1.0 - smoothstep( TREE_WIND_FAR * 0.7, TREE_WIND_FAR, distance( tOrigin, tlCam ) ) );
	float tGust = 0.0;
	if ( tWindK > 0.0 ) tGust = tWindK * ( 0.65 + 0.35 * sin( wsTime * 0.31 + treeInst.z * 0.5 + dot( tOrigin.xz, vec2( 0.011, 0.007 ) ) ) );
	#ifndef TREE_IMPOSTOR
		// Trunk bend + limb sway (phase per limb, more for higher orders and further out). Sprites: at their centre.
		if ( tGust > 0.0 ) {
			float tBranch = 0.006 * tGust * ( 1.0 + 0.35 * treeWind.x ) * treeWind.z * sin( wsTime * 3.0 + treeWind.y + treeInst.z );
			transformed += tWind * treeTrunk( position.y, treeInst.z, tGust ) + ( tWind + vec3( 0.0, 0.3, 0.0 ) ) * tBranch;
		}
	#endif
	// Kept dither range [lo, hi): solid, outgoing (>= fade), incoming (< fade), or nothing.
	#ifdef TREE_SHADOW_PASS
		vTreeKeep = treeFade.z > 0.5 && distance( tOrigin.xz, tlCam.xz ) < tlShadowD ? vec2( 0.0, 2.0 ) : vec2( 1.0, 0.0 );
	#else
		float tRole = treeFade.y;
		vTreeKeep = tRole < 0.5 ? vec2( 0.0, 2.0 ) : tRole < 1.5 ? vec2( treeFade.x, 2.0 ) : tRole < 2.5 ? vec2( 0.0, treeFade.x ) : vec2( 1.0, 0.0 );
		#ifdef TREE_IMPOSTOR_GRID
			// No forest edge: no far trees (an empty cell must never fall back to the solid default).
			vTreeKeep = vec2( 1.0, 0.0 );
		#endif
		// The forest edge (trees/draw.ts forestDistance): trees dissolve in with the same dither, never pop.
		if ( tlForest > 0.0 ) {
			float tEdge = 1.0 - smoothstep( tlForest * 0.85, tlForest, distance( tOrigin.xz, tlCam.xz ) );
			#ifdef TREE_IMPOSTOR_GRID
				// The far trees take the other side of the same dither: in where the trees dissolve out.
				vTreeKeep = vec2( tEdge, tgOut );
			#else
				if ( tEdge < 1.0 ) vTreeKeep.y = min( vTreeKeep.y, tEdge );
			#endif
		}
	#endif
	vTreeDebug = vec2( treeFade.w, treeFade.x );
	vTreeTint = treeInst.xy;
	#ifdef TREE_IMPOSTOR
		vTreeAO = 1.0;
	#else
		vTreeAO = treeWind.w;
	#endif
`;

/** Per-card spread of a leaf sprite's value (0.3 = +-15 %) and hue (turns) round its tree's tint (`SPRITE_PROJECT`). */
export const CARD_VALUE = 0.3;
export const CARD_HUE = 0.025;
/**
 * Leaf to leaf inside a card (`FRAGMENT_COLOR`): hue (turns, +-) and value (+-) spread over a smooth pattern with
 * patches about `LEAF_SPREAD_PX` pixels of a `LEAF_SPREAD_IMAGE` px atlas image across (two or three leaves).
 */
export const LEAF_HUE = 0.018;
export const LEAF_VALUE = 0.07;
export const LEAF_SPREAD_PX = 40;
export const LEAF_SPREAD_IMAGE = 512;
/** The least share of its underside a card seen from below shows (`vTreeUnder`): leaves tilt, not all face down. */
export const UNDER_MIN = 0.3;

/**
 * Replaces project_vertex for sprites (every pass): the sprite centre (`transformed`, already swayed) in the world, a
 * leaf card fixed along its heading or a billboard facing the camera position, its x axis along the sprite's heading
 * (+ a small flutter), scaled by the thinning.
 */
const SPRITE_PROJECT = /* glsl */ `
	vec3 sprCentre = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
	vec3 sprToCam = normalize( tlCam - sprCentre );
	vec3 sprRight = cross( vec3( 0.0, 1.0, 0.0 ), sprToCam );
	sprRight = dot( sprRight, sprRight ) > 1e-6 ? normalize( sprRight ) : vec3( 1.0, 0.0, 0.0 );
	vec3 sprUp = cross( sprToCam, sprRight );
	vec2 sprCorner;
	vec3 sprHeading;
	float sprAligned;
	float sprCard;
	treeSpriteCorner( treeSprite, sprCorner, sprHeading, sprAligned, sprCard );
	float sprFlutter = 0.0;
	// Leaves shimmer (a small, quick turn), clusters do not wave.
	if ( tWindK > 0.0 ) sprFlutter = 0.04 * tWindK * sin( wsTime * 12.0 + treeWind.y * 2.7 );
	vec3 sprR;
	vec3 sprU;
	float sprStretch;
	treeSpriteAxes( sprRight, sprUp, tRot * sprHeading, sprAligned, sprCard, treeCardRoll( position ), treeWind.y, sprFlutter, sprR, sprU, sprStretch );
	float sprSize = treeSprite.z * tScale * treeSpriteScale( tOrigin, treeRank );
	#ifndef TREE_SHADOW_PASS
		if ( sprCard < 0.5 ) sprCentre += sprToCam * ( sprSize * TREE_SPRITE_LIFT );
	#endif
	vec3 sprWorld = sprCentre +( sprR * ( sprCorner.x * sprStretch ) + sprU * sprCorner.y ) * sprSize;
	vec4 mvPosition = viewMatrix * vec4( sprWorld, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	if ( sprSize <= 0.0 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
	#ifndef TREE_SHADOW_PASS
		vSprRight = ( viewMatrix * vec4( sprR, 0.0 ) ).xyz;
		vSprUp = ( viewMatrix * vec4( sprU, 0.0 ) ).xyz;
		// Each card a little lighter or darker and warmer or cooler than its neighbours (seeded by its centre, mean 1):
		// a crown is never one flat tone where the light on its cards is alike.
		float sprJit = fract( sin( dot( position, vec3( 39.346, 11.135, 83.155 ) ) ) * 43758.5453 );
		vTreeTint += vec2( ${CARD_HUE.toFixed(3)} * ( fract( sprJit * 7.31 ) - 0.5 ), vTreeTint.y * ${CARD_VALUE.toFixed(2)} * ( sprJit - 0.5 ) );
		// Seen from below (full at 30 deg up), a card shows its leaves' underside by how far they tilt: a share per card.
		vTreeUnder = saturate( 2.0 * normalize( sprCentre - tlCam ).y ) * mix( ${UNDER_MIN.toFixed(2)}, 1.0, fract( sprJit * 13.17 ) );
	#endif
`;

/**
 * Light through a sprite's own crown (Beer-Lambert, per metre of crown the sun crosses to reach it): ~0.5 m^2 of
 * leaf per m^3 of crown, half of it facing the sun. A 3 m path keeps ~35 %, the heart of a big crown a few %.
 */
export const CROWN_EXTINCTION = 0.55;
/**
 * Near the camera a sprite is either in a sun fleck or in the shade of the leaves above it (a seeded roll against the
 * light that reaches its depth, so the mean stays `exp(-k x path)`): the pack trees' lit and dark cards. It eases into
 * the smooth mean over DAPPLE_FADE metres, as the clump normals do, so the impostor (baked with the mean) still matches.
 */
export const DAPPLE_SHADE = 0.06;
/**
 * How much of that fleck-or-shade roll a near sprite takes (the rest is the smooth mean): all of it split a sunlit
 * crown into a few full-sun clumps among dark ones, a single limb outside the crown reading far lighter than the rest.
 */
export const DAPPLE_MIX = 0.5;
export const DAPPLE_FADE: [number, number] = [30, 70];
/** The shadow lookup sits this far (m) past the crown's sunward surface: clear of its own shadow proxies. */
export const CROWN_EXIT = 0.6;

/**
 * Replaces worldpos_vertex for sprites: the shadow lookup point (see injectVertex) and the light through the sprite's
 * own crown. The crown shades its own sprites smoothly by how deep they sit along the sun (`vTreeSelfT`), and the
 * shadow maps are read just outside it, so they only add other crowns', the terrain's and buildings' shadows: the
 * proxies' all-or-nothing holes never cut a crown into lit and dark patches.
 */
const SPRITE_SHADOW_LOOKUP = /* glsl */ `
	vec3 tcC = ( modelMatrix * instanceMatrix * vec4( treeCrown.xyz, 1.0 ) ).xyz;
	vec3 tcR = vec3( treeCrown.w, treeCrownY, treeCrown.w ) * tScale;
	vec3 tcQ = ( sprCentre - tcC ) / tcR;
	vec3 tcD = wsSunDir / tcR;
	float tcA = dot( tcD, tcD );
	float tcB = dot( tcQ, tcD );
	float tcDisc = tcB * tcB - tcA * ( dot( tcQ, tcQ ) - 1.0 );
	float tcOut = tcDisc > 0.0 ? max( ( - tcB + sqrt( tcDisc ) ) / tcA, 0.0 ) : 0.0;
	float tcT = exp( - ${CROWN_EXTINCTION.toFixed(3)} * tcOut );
	float tcRoll = fract( sin( dot( position, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
	float tcLit = mix( tcT, mix( ${DAPPLE_SHADE.toFixed(2)}, 1.0, smoothstep( tcRoll - 0.08, tcRoll + 0.08, tcT ) ), ${DAPPLE_MIX.toFixed(2)} );
	vTreeSelfT = mix( tcLit, tcT, smoothstep( ${DAPPLE_FADE[0].toFixed(1)}, ${DAPPLE_FADE[1].toFixed(1)}, distance( sprWorld, tlCam ) ) );
	vec4 worldPosition = vec4( sprWorld + wsSunDir * ( tcOut + ${CROWN_EXIT.toFixed(2)} ), 1.0 );
`;

/**
 * Sprites' lit pass, after beginnormal_vertex: the clump normal (a dome per limb, trees/mesh.ts `leafClumps`) gives a
 * near crown its depth but reads as blotches once the clumps are a few pixels: it turns into the crown's ellipsoid
 * normal between CLUMP_FADE metres (the impostor bake uses the far end: trees/impostor.ts).
 */
export const CLUMP_FADE: [number, number] = [30, 90];
const SPRITE_CLUMP_FADE = /* glsl */ `
	{
		vec3 tcR2 = vec3( treeCrown.w, treeCrownY, treeCrown.w );
		vec3 tcN = normalize( ( position - treeCrown.xyz ) / ( tcR2 * tcR2 ) );
		float tcD = distance( ( modelMatrix * instanceMatrix * vec4( position, 1.0 ) ).xyz, tlCam );
		objectNormal = normalize( mix( objectNormal, tcN, smoothstep( ${CLUMP_FADE[0].toFixed(1)}, ${CLUMP_FADE[1].toFixed(1)}, tcD ) ) );
	}
`;

const VERTEX_COLLAPSE = /* glsl */ `
	if ( vTreeKeep.x >= vTreeKeep.y ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
`;

const FRAGMENT_PARS = /* glsl */ `
const float TREE_SKY_LEAN = 0.5;
const float TREE_LEAF_FILL = 0.06;
const float TREE_WOOD_FILL = 0.1;
const float DAPPLE_SKY = 0.5;
// Bark is matte and dusty: a third of the standard sky sheen (on a dark trunk the full one outshines its own brown: blue-grey).
const float TREE_BARK_SHEEN = 0.35;
#ifdef TREE_SPRITE
uniform sampler2D tlSprNormal;
uniform float tlDepthOnly;
varying vec3 vSprRight;
varying vec3 vSprUp;
varying float vTreeSelfT;
varying float vTreeUnder;
#endif
uniform float tlDebug;
uniform vec3 tlSky[ 9 ];
uniform float tlSkyOn;
uniform float tlFill;
varying vec2 vTreeKeep;
varying vec2 vTreeTint;
varying float vTreeAO;
varying vec2 vTreeDebug;
/** Debug view: level colour (0 green, 1 orange, impostor blue); fading = magenta -> white with the fade value;
 * changed level more than twice in the last second = flashing red. Code = level + 4 fading + 8 flickering. */
vec3 treeDebugColor( vec2 dbg ) {
	if ( dbg.x >= 7.5 ) return vec3( 1.0, 0.0, 0.0 ) * ( 0.55 + 0.45 * sin( wsTime * 12.0 ) );
	if ( dbg.x >= 3.5 ) return mix( vec3( 1.0, 0.0, 1.0 ), vec3( 1.0 ), dbg.y );
	return dbg.x < 0.5 ? vec3( 0.1, 0.8, 0.1 ) : dbg.x < 1.5 ? vec3( 0.95, 0.55, 0.05 ) : vec3( 0.15, 0.35, 0.95 );
}
${BAYER_DITHER_8}
vec3 treeHue( vec3 c, float turn ) {
	const mat3 toYIQ = mat3( 0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312 );
	const mat3 toRGB = mat3( 1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703 );
	vec3 yiq = toYIQ * c;
	float a = turn * 6.2831853;
	// Rotated, then held inside the hues leaves have (orange-red ~0.2 rad .. blue-green ~-2.2 rad in the IQ plane): a red
	// autumn leaf turned on never goes magenta, a dark needle never cyan.
	float h0 = atan( yiq.z, yiq.y );
	float r = length( yiq.yz );
	float h = clamp( h0 + a, min( h0, -2.2 ), max( h0, 0.2 ) );
	yiq.yz = r * vec2( cos( h ), sin( h ) );
	return max( toRGB * yiq, 0.0 );
}
`;

const FRAGMENT_DITHER = /* glsl */ `
	float tD = bayerDither8();
	if ( tD < vTreeKeep.x || tD >= vTreeKeep.y ) discard;
`;

/**
 * After color_fragment (sprites: after the alpha test): per-tree tint, baked AO, the debug colours (1 = level, 2 =
 * lighting only: white albedo).
 */
const FRAGMENT_COLOR = /* glsl */ `
	// Baked AO darkens the albedo a little (the ambient gets the rest, FRAGMENT_AMBIENT); sprites: the ambient only.
	#ifdef TREE_SPRITE
		// Leaf to leaf inside a card (the atlas is grey, the tint flat): a smooth hue / value pattern over the atlas
		// (\`LEAF_SPREAD_PX\` image pixels, a few leaves), no texture fetch; it fades out where a pixel spans a patch.
		vec2 tLp = vMapUv * vec2( ${CLUSTER_COLS * LEAF_SPREAD_IMAGE}.0, ${CLUSTER_ROWS * LEAF_SPREAD_IMAGE}.0 ) / ${LEAF_SPREAD_PX.toFixed(1)};
		float tLn = sin( tLp.x * 1.7 + 2.0 * sin( tLp.y * 1.3 ) ) * sin( tLp.y * 1.9 + 1.5 * sin( tLp.x * 1.1 ) );
		float tLv = sin( tLp.x * 1.23 - tLp.y * 0.71 + 3.0 * tLn );
		float tLk = saturate( 1.5 - length( fwidth( tLp ) ) );
		diffuseColor.rgb = treeHue( diffuseColor.rgb, vTreeTint.x + ${LEAF_HUE.toFixed(3)} * tLk * tLn ) * ( vTreeTint.y * ( 1.0 + ${LEAF_VALUE.toFixed(2)} * tLk * tLv ) );
		#ifdef TREE_UNDERSIDE
			// Seen from below, a broad leaf shows its underside: paler and greyer (~1.2 x, matte hairs and wax).
			float tUnder = vTreeUnder;
			vec3 tPale = mix( diffuseColor.rgb, vec3( dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.1 ) * 1.2;
			diffuseColor.rgb = mix( diffuseColor.rgb, tPale, tUnder );
		#endif
	#else
		diffuseColor.rgb = treeHue( diffuseColor.rgb, vTreeTint.x ) * vTreeTint.y * mix( 0.85, 1.0, vTreeAO );
	#endif
	if ( tlDebug > 0.5 && tlDebug < 1.5 ) diffuseColor.rgb = treeDebugColor( vTreeDebug );
	if ( tlDebug > 1.5 && tlDebug < 2.5 ) diffuseColor.rgb = vec3( 0.75 );
`;

/** After lights_fragment_end: baked AO on the ambient; the sky's diffuse light (SH) where IBL is not sampled. */
const FRAGMENT_AMBIENT = /* glsl */ `
	#ifdef TREE_IMPOSTOR
		// The far sprites' AO, baked (IMPOSTOR_FRAGMENT's third layer).
		float tlAO = tiAO;
	#else
		float tlAO = vTreeAO;
	#endif
	reflectedLight.indirectDiffuse *= tlAO;
	#if defined( TREE_SPRITE ) || defined( TREE_IMPOSTOR )
		// A leaf in the shade of the leaves above it sees less sky too (DAPPLE_SKY of it).
		#ifdef TREE_SPRITE
			float tlSkyK = mix( DAPPLE_SKY, 1.0, vTreeSelfT );
		#else
			// (an impostor's bark: the wood's sky, below)
			float tlSkyK = mix( 1.0, mix( DAPPLE_SKY, 1.0, tiSelfT ), tiLeaf );
		#endif
		reflectedLight.indirectDiffuse *= tlSkyK;
	#endif
	#ifdef TREE_SKY
		if ( tlSkyOn > 0.5 ) {
			vec3 tSkyN = inverseTransformDirection( normal, viewMatrix );
			#if defined( TREE_SPRITE ) || defined( TREE_IMPOSTOR )
				// Foliage: the sky light of a leaf is soft whatever way its crown faces (light bounces between the
				// leaves, and the ground), so the sky normal leans up and a little light is always there.
				#ifdef TREE_IMPOSTOR
					tSkyN = normalize( tSkyN + vec3( 0.0, TREE_SKY_LEAN * tiLeaf, 0.0 ) );
					reflectedLight.indirectDiffuse += material.diffuseColor * ( TREE_LEAF_FILL * tlFill * tlAO * tiLeaf );
				#else
					tSkyN = normalize( tSkyN + vec3( 0.0, TREE_SKY_LEAN, 0.0 ) );
					reflectedLight.indirectDiffuse += material.diffuseColor * ( TREE_LEAF_FILL * tlFill * tlAO );
				#endif
			#endif
			reflectedLight.indirectDiffuse += shGetIrradianceAt( tSkyN, tlSky ) * BRDF_Lambert( material.diffuseColor ) * tlAO
			#if defined( TREE_SPRITE ) || defined( TREE_IMPOSTOR )
				* tlSkyK
			#endif
			;
		} else reflectedLight.indirectDiffuse *= FALLBACK_AMBIENT;
	#endif
	#if ! defined( TREE_SPRITE )
		#ifdef TREE_IMPOSTOR
			// An impostor's bark (its leaf share 0) as the wood up close: else its trunks stood pale against the dark
			// trunks they turn into at LOD1.
			float tlWood = 1.0 - tiLeaf;
			vec3 tLeafAmb = reflectedLight.indirectDiffuse;
			vec3 tLeafSpec = reflectedLight.indirectSpecular;
		#endif
		// Wood in a crown's shade is dark grey-brown, never black: leaves, trunks and the ground bounce light into it (the
		// baked AO is for the leaves' own shading), so its ambient keeps a floor and a little fill.
		reflectedLight.indirectDiffuse += material.diffuseColor * ( TREE_WOOD_FILL * tlFill );
		// Wood sees the ground and the leaves round it as much as the sky (a trunk stands upright), and under a canopy
		// mostly those: that share of its ambient loses the sky's tint (a trunk in the shade reads grey-brown, not blue).
		vec3 tAmb = reflectedLight.indirectDiffuse;
		reflectedLight.indirectDiffuse = mix( vec3( dot( tAmb, vec3( 0.2126, 0.7152, 0.0722 ) ) ) * vec3( 1.0, 0.94, 0.8 ), tAmb, 0.3 * tlAO );
		// The sky's sheen on rough bark (IBL specular, strong at grazing angles) is hidden by the same canopy.
		reflectedLight.indirectSpecular *= tlAO * TREE_BARK_SHEEN;
		#ifdef TREE_IMPOSTOR
			reflectedLight.indirectDiffuse = mix( tLeafAmb, reflectedLight.indirectDiffuse, tlWood );
			reflectedLight.indirectSpecular = mix( tLeafSpec, reflectedLight.indirectSpecular, tlWood );
		#endif
	#endif
`;

/**
 * The sprite depth prepass (`tlDepthOnly`, the lit program itself) stops right after the colour: only the coverage
 * counts, so it skips the tint and underside maths. Same alpha as the lit pass (neither touches it), so the same
 * pixels pass. It writes depth and discards, so every sprite layer it draws runs this far (no early depth test).
 */
const SPRITE_DEPTH_EXIT = /* glsl */ `
	if ( tlDepthOnly > 0.5 ) {
		#include <alphamap_fragment>
		#include <alphatest_fragment>
		gl_FragColor = vec4( 1.0, 0.0, 1.0, diffuseColor.a );
		return;
	}
`;

/** At the very end: debug 3 = the shading normal (view space) as colour. */
const FRAGMENT_NORMALS = /* glsl */ `
	if ( tlDebug > 2.5 && tlDebug < 3.5 ) gl_FragColor = vec4( normalize( normal ) * 0.5 + 0.5, 1.0 );
	// Debug 4: the depth this pixel wrote (log of the view distance, 1 m white .. 2 km black), impostor depth included.
	if ( tlDebug > 3.5 && tlDebug < 4.5 ) gl_FragColor = vec4( vec3( 1.0 - clamp( log( max( TREE_VIEW_Z, 1.0 ) ) / log( 2000.0 ), 0.0, 1.0 ) ), 1.0 );
`;

/** Foliage shaders skip the environment map (IBL): its diffuse light comes as SH (`tlSky`), not a 4th texture. */
const NO_ENVMAP = '#undef USE_ENVMAP';

/** Sprite shading normal: the crown normal (vNormal) bent by the atlas normal map; thickness for the wrap term. */
const SPRITE_NORMAL = /* glsl */ `
	vec4 tlNT = texture2D( tlSprNormal, vMapUv );
	vec3 tlTN = tlNT.xyz * 2.0 - 1.0;
	// The leaf-scale bend fades out with distance: past ~20 m it only speckles the clumps' light and shade.
	float tlBend = TREE_BEND * ( 1.0 - 0.6 * smoothstep( 20.0, 80.0, length( vViewPosition ) ) );
	normal = normalize( normalize( vNormal ) + ( normalize( vSprRight ) * tlTN.x + normalize( vSprUp ) * tlTN.y ) * tlBend );
	nonPerturbedNormal = normal;
	float tlThickness = tlNT.w;
`;

function injectVertex(
  shader: WebGLProgramParametersWithUniforms,
  project: boolean,
  sprite = false,
): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
    .replace(
      'void main() {',
      'void main() {\n#ifdef TREE_MULTI\n\ttreeFetch();\n#endif',
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\n${VERTEX_MAIN}`,
    );
  if (sprite)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <project_vertex>',
        `${SPRITE_PROJECT}\n${VERTEX_COLLAPSE}`,
      )
      // Shadow lookup lifted out of its own crown towards the sun (the crown's own shade: `vTreeSelfT`).
      .replace('#include <worldpos_vertex>', SPRITE_SHADOW_LOOKUP);
  else if (project)
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>\n${VERTEX_COLLAPSE}`,
    );
}

function injectFragment(shader: WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
    .replace('void main() {', `void main() {\n${FRAGMENT_DITHER}`);
}

/** The lit path of branches (standard) and sprites (Lambert): three's material + the tree code. */
function hookStandard(
  m: MeshStandardMaterial | MeshLambertMaterial,
  key: string,
  sprite: boolean,
  extra: Record<string, unknown> = {},
): void {
  m.onBeforeCompile = (shader) => {
    addWorldUniforms(shader);
    Object.assign(shader.uniforms, treeUniforms, extra);
    injectVertex(shader, true, sprite);
    injectFragment(shader);
    shader.fragmentShader = (
      sprite
        ? shader.fragmentShader
            // Sprites tint after the alpha test (it only reads alpha): the pixels it discards, most of a far quad's,
            // skip the hue maths. First: the depth exit below brings its own alpha test, earlier in the source.
            .replace(
              '#include <alphatest_fragment>',
              `#include <alphatest_fragment>\n${FRAGMENT_COLOR}`,
            )
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>\n${SPRITE_DEPTH_EXIT}`,
            )
        : shader.fragmentShader.replace(
            '#include <color_fragment>',
            `#include <color_fragment>\n${FRAGMENT_COLOR}`,
          )
    )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>\n${FRAGMENT_AMBIENT}`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>\n${FRAGMENT_NORMALS}`,
      );
    if (sprite) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>\n${SPRITE_CLUMP_FADE}`,
      );
      shader.fragmentShader = `${NO_ENVMAP}\n${shader.fragmentShader}`.replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>\n${SPRITE_NORMAL}`,
      );
    }
  };
  m.customProgramCacheKey = () => key;
}

// --- textures --------------------------------------------------------------------------------------------------

function noise2(
  x: number,
  y: number,
  seed: number,
  wrapX: number,
  wrapY: number,
): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const h = (i: number, j: number) =>
    unit(
      mix32(
        mix32(seed, (((xi + i) % wrapX) + wrapX) % wrapX),
        (((yi + j) % wrapY) + wrapY) % wrapY,
      ),
    );
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = h(0, 0) + (h(1, 0) - h(0, 0)) * sx;
  const b = h(0, 1) + (h(1, 1) - h(0, 1)) * sx;
  return a + (b - a) * sy;
}

const textures = new Map<string, Texture>();

/** Scanned bark tiles and their normal tiles (trees/bark/<kind>.webp, <kind>-n.webp, scripts/trees/bake-bark.py; 256 x 512). */
const BARK_URLS: Partial<Record<BarkTexture | BarkScan, [string, string]>> = {
  furrowed: [furrowedUrl, furrowedNUrl],
  pine: [pineUrl, pineNUrl],
  beech: [beechUrl, beechNUrl],
  plane: [planeUrl, planeNUrl],
  willow: [willowUrl, willowNUrl],
  cedar: [cedarUrl, cedarNUrl],
};
/** Lifts a scanned tile (its own contrast) to the procedural tiles' mean brightness; printed by the baker. */
const BARK_GAIN: Partial<Record<BarkTexture | BarkScan, number>> = {
  furrowed: 2.67,
  pine: 1.34,
  beech: 1.38,
  plane: 1.48,
  willow: 1.4,
  cedar: 1.11,
};
/** Procedural tiles (px): the birch's lenticels need the finer one. */
const PROCEDURAL_SIZE: Partial<
  Record<BarkTexture | BarkScan, [number, number]>
> = {
  birch: [128, 256],
};

/** A species' bark tile: its own scan, else its kind. */
export function barkKind(def: SpeciesDef): BarkTexture | BarkScan {
  return def.bark.scan ?? def.bark.texture;
}

/** The bark material's colour over its tile (`BARK_GAIN`); the impostor bake applies the same. */
export function barkGain(kind: BarkTexture | BarkScan): number {
  return BARK_GAIN[kind] ?? 1;
}

/** Side of a bark tile (px): a scan or the procedural one; its normal tile is the same size. */
export function barkTileSize(kind: BarkTexture | BarkScan): [number, number] {
  return BARK_URLS[kind] ? [256, 512] : (PROCEDURAL_SIZE[kind] ?? [64, 128]);
}

/** Resolves when these bark tiles hold their scans: the impostor bake reads them once (trees/load.ts). */
export function barkReady(kinds: (BarkTexture | BarkScan)[]): Promise<void> {
  return Promise.all(
    [...new Set(kinds)].map((k) => imageReady(barkTexture(k))),
  ).then(() => undefined);
}

/** A procedural tile's grey value (0..1) at texel x, y of a w x h tile (wraps). */
function barkHeight(
  kind: BarkTexture | BarkScan,
  x: number,
  y: number,
  w: number,
  h: number,
): number {
  if (kind === 'birch') {
    // White papery bark: short dark horizontal lenticels, a few dark rough patches, faint peeling bands.
    const base = noise2(x / 16, y / 16, 31, w / 16, h / 16);
    const band = noise2(x / 64, y / 5, 32, w / 64, h / 5);
    const len = noise2(x / 14, y / 1.6, 33, w / 14, h / 1.6);
    const patch = noise2(x / 18, y / 12, 34, w / 18, h / 12);
    let v = 0.86 + 0.08 * base + 0.06 * band;
    if (len > 0.8) v -= 0.5 * Math.min(1, (len - 0.8) / 0.08);
    if (patch > 0.84) v = Math.min(v, 0.32 + 0.2 * base);
    return Math.max(0.15, Math.min(1, v));
  }
  if (kind === 'furrowed') {
    // Vertical plates split by dark furrows.
    const ridge = noise2(x / 6, y / 24, 11, w / 6, h / 24);
    const plate = noise2(x / 3, y / 6, 12, w / 3, h / 6);
    return Math.min(
      1,
      0.45 +
        0.55 * Math.pow(Math.abs(ridge * 2 - 1), 0.6) * (0.75 + 0.25 * plate),
    );
  }
  // Smooth bark with faint horizontal lenticels.
  const base = noise2(x / 8, y / 8, 21, w / 8, h / 8);
  const len = noise2(x / 10, y / 1.5, 22, w / 10, h / 1.5);
  return Math.min(1, 0.82 + 0.14 * base - (len > 0.82 ? 0.25 : 0));
}

function dataTexture(
  data: Uint8Array,
  w: number,
  h: number,
  srgb: boolean,
): Texture {
  const t = new DataTexture(data, w, h);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Grey bark detail (multiplies the bark vertex colour): u around the branch, v along it. */
export function barkTexture(kind: BarkTexture | BarkScan): Texture {
  let t = textures.get(`bark:${kind}`);
  if (t) return t;
  const url = BARK_URLS[kind];
  if (url) {
    t = imageTexture(url[0], 256, 512, `bark:${kind}`, '#9a9a9a');
    textures.set(`bark:${kind}`, t);
    return t;
  }
  const [w, h] = barkTileSize(kind);
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = Math.round(barkHeight(kind, x, y, w, h) * 255);
      data.set([c, c, c, 255], (y * w + x) * 4);
    }
  t = dataTexture(data, w, h, true);
  textures.set(`bark:${kind}`, t);
  return t;
}

/** Bark relief (tangent space, OpenGL): the scan's own normal tile, a procedural tile's from its grey value. */
export function barkNormalTexture(kind: BarkTexture | BarkScan): Texture {
  let t = textures.get(`bark-n:${kind}`);
  if (t) return t;
  const url = BARK_URLS[kind];
  if (url) {
    t = imageTexture(url[1], 256, 512, `bark-n:${kind}`, '#8080ff', false);
    textures.set(`bark-n:${kind}`, t);
    return t;
  }
  const [w, h] = barkTileSize(kind);
  const data = new Uint8Array(w * h * 4);
  const at = (x: number, y: number) =>
    barkHeight(kind, (x + w) % w, (y + h) % h, w, h);
  const k = 3;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = [
        -k * (at(x + 1, y) - at(x - 1, y)),
        -k * (at(x, y + 1) - at(x, y - 1)),
        1,
      ];
      const l = Math.hypot(n[0], n[1], n[2]);
      data.set(
        [
          Math.round((n[0] / l) * 127.5 + 127.5),
          Math.round((n[1] / l) * 127.5 + 127.5),
          Math.round((n[2] / l) * 127.5 + 127.5),
          255,
        ],
        (y * w + x) * 4,
      );
    }
  t = dataTexture(data, w, h, false);
  textures.set(`bark-n:${kind}`, t);
  return t;
}

/** Atlases and mip chains made elsewhere (a worker: trees/worker.ts; photo styles, trees/leafphoto.ts), by leaf style. */
const primedMips = new Map<
  LeafStyle,
  { main: MipLevel[]; companion: MipLevel[] }
>();
const primedAtlases = new Map<LeafStyle, SpriteAtlas>();
/** Styles whose textures are on the graphics card alone (`handOverSprites`). */
const handedOver = new Set<LeafStyle>();

/** The atlas and mips of a style, made in a worker: `spriteTextures` uses them. */
export function primeSpriteTextures(
  style: LeafStyle,
  atlas: SpriteAtlas,
  mips: { main: MipLevel[]; companion: MipLevel[] },
): void {
  if (textures.has(`sprite:${style}:a`)) return;
  primedAtlases.set(style, atlas);
  primedMips.set(style, mips);
}

/** A load bakes with new textures: ones without their pixels are no use to it. */
export function dropHandedOver(): void {
  for (const style of handedOver)
    for (const k of [`sprite:${style}:a`, `sprite:${style}:n`]) {
      textures.get(k)?.dispose();
      textures.delete(k);
    }
  handedOver.clear();
}

/** Uploads a style's textures, without their `skip` sharpest levels, and lets their pixels go (~13 MB a style). */
export function handOverSprites(
  renderer: { initTexture(t: Texture): void },
  style: LeafStyle,
  skip = 0,
): void {
  if (handedOver.has(style)) return;
  handedOver.add(style);
  for (const t of Object.values(spriteTextures(style))) {
    if (skip) {
      // (the far pictures were made with all of them: made anew, smaller)
      t.dispose();
      t.mipmaps = t.mipmaps!.slice(skip);
      t.image = t.mipmaps[0];
      t.needsUpdate = true;
    }
    renderer.initTexture(t);
    for (const level of [t.image, ...t.mipmaps!] as { data: unknown }[])
      level.data = null;
  }
}

/**
 * The sprite atlas textures of a leaf style (pixels from trees/leaftex.ts): albedo + alpha (sRGB) and normal +
 * thickness (linear, half the albedo's size), both with coverage-preserving mipmaps (the normal map follows the
 * albedo's alpha scale).
 */
export function spriteTextures(style: LeafStyle): {
  albedo: Texture;
  normal: Texture;
} {
  const key = `sprite:${style}`;
  const hit = textures.get(`${key}:a`);
  if (hit) return { albedo: hit, normal: textures.get(`${key}:n`)! };
  // The drawn atlas only without a primed one (no worker, no photo decode): `spriteAtlas` stays the drawn one (vines).
  const atlas = primedAtlases.get(style) ?? spriteAtlas(style);
  const mips =
    (primedAtlases.has(style) ? primedMips.get(style) : undefined) ??
    coverageMips(atlas.albedo, atlas.width, atlas.height, false, atlas.normal);
  const make = (levels: MipLevel[], srgb: boolean) => {
    const t = new DataTexture(
      levels[0].data,
      levels[0].width,
      levels[0].height,
    );
    t.mipmaps = levels;
    t.generateMipmaps = false;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    if (srgb) t.colorSpace = SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  // The normal + thickness map is read at the albedo's uv at half its resolution (a leaf's tilt and glow need no more),
  // which saves a quarter of the atlas' memory.
  const albedo = make(mips.main, true);
  const normal = make(mips.companion.slice(1), false);
  textures.set(`${key}:a`, albedo);
  textures.set(`${key}:n`, normal);
  primedAtlases.delete(style);
  primedMips.delete(style);
  return { albedo, normal };
}

export interface MipLevel {
  data: Uint8Array;
  width: number;
  height: number;
}

/**
 * Coverage-preserving mip chain (trees/Foliage.md#alpha) of RGBA8 `data`: each level is a 2x2 box filter of the one
 * above (colour weighted by alpha unless `premultiplied`), then its alpha is scaled so the share of texels passing
 * ALPHA_TEST matches level 0, so crowns do not thin out with distance. A premultiplied texture (impostor atlas)
 * scales its colour and the `companion` texture (the normal atlas, divided by the same alpha) by the same factor.
 */
export function coverageMips(
  data: Uint8Array,
  width: number,
  height: number,
  premultiplied: boolean,
  companion?: Uint8Array,
): { main: MipLevel[]; companion: MipLevel[] } {
  const r = coverageChains(
    data,
    width,
    height,
    premultiplied,
    companion ? [companion] : [],
  );
  return { main: r.main, companion: r.companions[0] ?? [] };
}

/** `coverageMips` with several companion textures (the impostor's normal and thickness atlases) in one pass. */
export function coverageChains(
  data: Uint8Array,
  width: number,
  height: number,
  premultiplied: boolean,
  companions: Uint8Array[],
): { main: MipLevel[]; companions: MipLevel[][] } {
  const thr = ALPHA_TEST * 255;
  // Texels passing the alpha test after a scale: counted per alpha value, not per texel.
  const hist = new Uint32Array(256);
  const coverage = (n: number, s: number) => {
    let c = 0;
    for (let a = 0; a < 256; a++) if (a * s >= thr) c += hist[a];
    return c / n;
  };
  const count = (d: Uint8Array) => {
    hist.fill(0);
    for (let i = 3; i < d.length; i += 4) hist[d[i]]++;
  };
  count(data);
  const target = coverage(data.length / 4, 1);
  const main: MipLevel[] = [{ data, width, height }];
  const comps: MipLevel[][] = companions.map((c) => [
    { data: c, width, height },
  ]);
  const nc = comps.length;
  const cacc = new Float64Array(4);
  let w = width;
  let h = height;
  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1);
    const nh = Math.max(1, h >> 1);
    const src = main[main.length - 1].data;
    const out = new Uint8Array(nw * nh * 4);
    const couts = comps.map(() => new Uint8Array(nw * nh * 4));
    for (let y = 0; y < nh; y++)
      for (let x = 0; x < nw; x++) {
        let a0 = 0;
        let a1 = 0;
        let a2 = 0;
        let a3 = 0;
        let n = 0;
        for (let dy = 0; dy < 2; dy++)
          for (let dx = 0; dx < 2; dx++) {
            const sx = Math.min(w - 1, x * 2 + dx);
            const sy = Math.min(h - 1, y * 2 + dy);
            const k = (sy * w + sx) * 4;
            const a = src[k + 3];
            const wt = premultiplied ? 1 : a;
            a0 += src[k] * wt;
            a1 += src[k + 1] * wt;
            a2 += src[k + 2] * wt;
            a3 += a;
            n++;
          }
        const o = (y * nw + x) * 4;
        const wsum = premultiplied ? n : a3;
        if (wsum > 0) {
          out[o] = Math.round(a0 / wsum);
          out[o + 1] = Math.round(a1 / wsum);
          out[o + 2] = Math.round(a2 / wsum);
        } else {
          const k = (Math.min(h - 1, y * 2) * w + Math.min(w - 1, x * 2)) * 4;
          out[o] = src[k];
          out[o + 1] = src[k + 1];
          out[o + 2] = src[k + 2];
        }
        out[o + 3] = Math.round(a3 / n);
        for (let q = 0; q < nc; q++) {
          const csrc = comps[q][comps[q].length - 1].data;
          cacc.fill(0);
          for (let dy = 0; dy < 2; dy++)
            for (let dx = 0; dx < 2; dx++) {
              const sx = Math.min(w - 1, x * 2 + dx);
              const sy = Math.min(h - 1, y * 2 + dy);
              const k = (sy * w + sx) * 4;
              for (let c = 0; c < 4; c++) cacc[c] += csrc[k + c];
            }
          for (let c = 0; c < 4; c++) couts[q][o + c] = Math.round(cacc[c] / n);
        }
      }
    // Alpha scale that restores the level-0 coverage (binary search).
    count(out);
    let lo = 0.5;
    let hi = 16;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (coverage(out.length / 4, mid) < target) lo = mid;
      else hi = mid;
    }
    const s = (lo + hi) / 2;
    for (let i = 0; i < out.length; i += 4) {
      const a = out[i + 3];
      if (!a) continue;
      const na = Math.min(255, a * s);
      if (premultiplied) {
        const k = na / a;
        for (let c = 0; c < 3; c++)
          out[i + c] = Math.min(255, Math.round(out[i + c] * k));
        for (const cout of couts)
          for (let c = 0; c < 4; c++)
            cout[i + c] = Math.min(255, Math.round(cout[i + c] * k));
      }
      out[i + 3] = Math.round(na);
    }
    main.push({ data: out, width: nw, height: nh });
    couts.forEach((cout, q) =>
      comps[q].push({ data: cout, width: nw, height: nh }),
    );
    w = nw;
    h = nh;
  }
  return { main, companions: comps };
}

// --- materials -------------------------------------------------------------------------------------------------

const materials = new Map<
  string,
  | MeshStandardMaterial
  | MeshLambertMaterial
  | MeshBasicMaterial
  | MeshDepthMaterial
>();
let foliageA2C = false;
let nearA2C = false;

/** Alpha to coverage on the leaves past the depth prepass (trees/gpu/). */
export const farLeafCoverage = (): boolean => foliageA2C;

/**
 * Alpha-to-coverage of a sprite material: the far quads only, unless `setNearSpriteSmoothing`. The near sprites are
 * tight outlines, so MSAA already smooths most of their edges: on them it cost GPU time (in the depth prepass) for no
 * difference visible in paired stills (trees/Foliage.md#alpha).
 */
function spriteA2C(key: string): boolean {
  return foliageA2C && (nearA2C || key.startsWith('sprite:far:'));
}

function applySpriteA2C(): void {
  for (const [k, m] of materials) {
    if (!k.startsWith('sprite:')) continue;
    const on = spriteA2C(k);
    if (m.alphaToCoverage !== on) {
      m.alphaToCoverage = on;
      m.needsUpdate = true;
    }
  }
}

/** Alpha-to-coverage on the sprites when the renderer has MSAA (engine/materials.ts `setFoliageAntialias`). */
export function setTreeFoliageAntialias(on: boolean): void {
  foliageA2C = on;
  applySpriteA2C();
}

/** Alpha-to-coverage on the near crowns' sprites too (perf panel): the prepass and the lit pass alike. */
export function setNearSpriteSmoothing(on: boolean): void {
  nearA2C = on;
  applySpriteA2C();
}

export function barkMaterial(
  kind: BarkTexture | BarkScan,
): MeshStandardMaterial {
  const key = `bark:${kind}`;
  let m = materials.get(key) as MeshStandardMaterial | undefined;
  if (m) return m;
  m = new MeshStandardMaterial({
    vertexColors: true,
    map: barkTexture(kind),
    normalMap: barkNormalTexture(kind),
    roughness: 0.95,
  });
  m.color.setScalar(barkGain(kind));
  m.name = `tree ${key}`;
  m.defines = {
    TREE_FULL: FULL_DETAIL_DISTANCE.toFixed(1),
    TREE_KEEP_NEAR: NEAR_SPRITES.toFixed(3),
    TREE_VIEW_Z: 'vViewPosition.z',
  };
  multi(m);
  hookStandard(m, 'tree-bark-v12', false);
  materials.set(key, m);
  return m;
}

/** How far the atlas normal map bends the crown normal. */
export const SPRITE_BEND = 1.3;

let spritePrepass = true;

/**
 * Sprite depth prepass on / off (trees/Performance.md#mitigations; off = the debug toggle or a driver failing the
 * load-time equal-depth check, trees/draw.ts `checkPrepass`). On: the lit sprites shade only where the prepass left
 * their own depth (EQUAL, no depth write; positions are `invariant`), so each covered pixel is shaded once. Off:
 * the normal depth test, writing depth (trees/Drawing.md#depth). Depth state only: no program changes.
 */
export function setSpritePrepass(on: boolean): void {
  spritePrepass = on;
  for (const [k, m] of materials)
    if (k.startsWith('sprite:lit:')) litSpriteDepth(m);
}

/** Lit sprites: after the prepass they pass where the depth is the prepass' (or nearer: a tiny offset covers the last bit). */
function litSpriteDepth(m: Material): void {
  m.depthFunc = LessEqualDepth;
  m.depthWrite = !spritePrepass;
  m.polygonOffset = spritePrepass;
  m.polygonOffsetFactor = -1;
  m.polygonOffsetUnits = -2;
}

/** The lit foliage sprites (trees/Foliage.md#shading), after the depth prepass while it is on (`setSpritePrepass`). */
export function spriteMaterial(style: LeafStyle): MeshLambertMaterial {
  const key = `sprite:lit:${style}`;
  let m = materials.get(key) as MeshLambertMaterial | undefined;
  if (m) return m;
  m = spriteLit(style, false);
  m.name = `tree ${key}`;
  m.alphaToCoverage = spriteA2C(key);
  litSpriteDepth(m);
  materials.set(key, m);
  return m;
}

/**
 * Far sprites (trees/draw.ts: quads, one lit pass): the sprite program with the normal depth test, writing depth,
 * whatever `setSpritePrepass` says (no prepass draws them).
 */
export function spriteFarMaterial(style: LeafStyle): MeshLambertMaterial {
  const key = `sprite:far:${style}`;
  let m = materials.get(key) as MeshLambertMaterial | undefined;
  if (m) return m;
  m = spriteLit(style, false);
  m.name = `tree ${key}`;
  m.alphaToCoverage = spriteA2C(key);
  materials.set(key, m);
  return m;
}

/**
 * Main material of the crown shadow proxies (trees/proxy.ts), which the main pass never draws (trees/draw.ts sets
 * their count to 0 there): only its `shadowSide` matters, both faces, so the lathe's winding does not.
 */
export function proxyMaterial(): MeshBasicMaterial {
  const key = 'proxy';
  let m = materials.get(key) as MeshBasicMaterial | undefined;
  if (m) return m;
  m = new MeshBasicMaterial({ shadowSide: DoubleSide });
  m.name = 'tree shadow proxy';
  materials.set(key, m);
  return m;
}

/**
 * A sprite material on the ONE sprite program (same source, defines and cache key for the prepass and the lit pass:
 * the same compiled vertex code, so the depths match bit for bit; two different programs did not on every driver,
 * `invariant` or not). `depthOnly` = the prepass: `tlDepthOnly` returns after the alpha test (SPRITE_DEPTH_EXIT).
 * Lambert, not standard: a leaf cluster at roughness ~0.85 has next to no specular, and the sprites are most of the
 * tree pixels (trees/Performance.md#hotspots); the same sun, sky ambient, shadows, fog and leaf translucency.
 */
function spriteLit(style: LeafStyle, depthOnly: boolean): MeshLambertMaterial {
  const tex = spriteTextures(style);
  const m = new MeshLambertMaterial({
    vertexColors: true,
    map: tex.albedo,
    alphaTest: ALPHA_TEST,
    side: DoubleSide,
  });
  m.defines = {
    TREE_SPRITE: 1,
    TREE_SKY: 1,
    TREE_VIEW_Z: 'vViewPosition.z',
    TREE_FULL: FULL_DETAIL_DISTANCE.toFixed(1),
    TREE_KEEP_NEAR: NEAR_SPRITES.toFixed(3),
    TREE_BEND: SPRITE_BEND.toFixed(2),
    FALLBACK_AMBIENT: FALLBACK_AMBIENT.toFixed(2),
    RALLY_FOLIAGE: 0.45,
    // Broad leaves have a pale underside; needles and scale leaves do not.
    ...(style === 'pine' || style === 'longpine' || style === 'juniper'
      ? {}
      : { TREE_UNDERSIDE: 1 }),
  };
  multi(m);
  hookStandard(m, 'tree-sprite-v23', true, {
    tlSprNormal: { value: tex.normal },
    tlDepthOnly: { value: depthOnly ? 1 : 0 },
  });
  return m;
}

/** Equal-test debug view (trees/Drawing.md#debug): the depth prepass also paints magenta, under the lit pass. */
export function setSpritePrepassDebug(on: boolean): void {
  for (const [k, m] of materials)
    if (k.startsWith('sprite:prepass:') && m.colorWrite !== on)
      m.colorWrite = on;
}

/**
 * Sprite depth prepass: the lit sprites' own program (`spriteLit`) stopping after the alpha test, depth only.
 * Colour only in the equal-test debug view: magenta, so what the lit pass then fails to cover stays magenta.
 */
export function spritePrepassMaterial(style: LeafStyle): MeshLambertMaterial {
  const key = `sprite:prepass:${style}`;
  let m = materials.get(key) as MeshLambertMaterial | undefined;
  if (m) return m;
  m = spriteLit(style, true);
  m.name = `tree ${key}`;
  m.alphaToCoverage = spriteA2C(key);
  m.colorWrite = false;
  materials.set(key, m);
  return m;
}

export type TreeDepthKind = 'branch' | 'sprite' | 'proxy';

/** Cells of the proxies' hole texture (a tile of value noise, one random value per texel, wrapped). */
export const PROXY_HOLE_CELLS = 64;
/** Holes where the bilinear noise passes this: 13 % of the crown, as the old 3D value noise past 0.72. */
export const PROXY_HOLE_CUT = 0.732;
/** What share of a crown's shadow is open at `tlGaps` 1 (for the comment). */
const PROXY_GAP_SHARE = '~15 %';
/**
 * `?crowns=0`: the crown shadows as before (fewer gaps, a clean rim) for comparing. Default: a broadleaf crown lets
 * ~15-25 % of the sun through in small spots, and its edge is leaves and twigs against the sky, not a line.
 */
export const CROWN_OPEN = urlParam('crowns') !== '0';

/** The proxies' hole noise: one R8 texel per 0.6 m cell, bilinear in the shader (deterministic, made once). */
export function proxyHoleTexture(): Texture {
  let t = textures.get('proxy-holes');
  if (t) return t;
  const n = PROXY_HOLE_CELLS;
  const data = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++)
    data[i] = Math.round(unit(mix32(0x7e11, i)) * 255);
  t = new DataTexture(data, n, n, RedFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  textures.set('proxy-holes', t);
  return t;
}

/**
 * Leafy holes in a crown proxy's shadow: value noise over the world position (about 0.6 m cells), so light falls
 * through the crown in dapples that do not crawl with the camera. One bilinear fetch of a 2D tile with the height
 * folded into the offset: eight sin hashes a pixel made the proxies the dearest tree shadow part.
 */
const PROXY_HOLES = /* glsl */ `
	${
    CROWN_OPEN
      ? `// The crown's rim as the sun sees it (its surface turned edge-on to the sun): thinner there, leaves and twigs with
	// sky between them, so its shadow's edge is ragged instead of the lathe's clean line. Finer noise (~0.2 m), cut
	// lower towards the very edge.
	float tpRim = smoothstep( 0.45, 0.95, 1.0 - abs( dot( normalize( vTreeN ), wsSunDir ) ) );
	vec2 tpR = vTreeWorld.xz - wsSunDir.xz / max( wsSunDir.y, 0.15 ) * vTreeWorld.y;
	if ( tpRim > 0.0 && texture2D( tlHoles, tpR * ( 5.0 / ${PROXY_HOLE_CELLS.toFixed(1)} ) + 0.37 ).r > 0.78 - 0.4 * tpRim ) discard;`
      : ''
  }
	if ( tlGaps > 0.0 ) {
		// Sun flecks: the point carried down the sun's ray to y = 0, so the crown's sunward face and its far face (and
		// the crowns under it) share the gap and the sun gets through to the ground. Small, scattered gaps (~0.4 m
		// cells, the noise's isolated peaks: round spots, not a network of holes); ${PROXY_GAP_SHARE} of the crown at tlGaps 1.
		vec2 tpS = vTreeWorld.xz - wsSunDir.xz / max( wsSunDir.y, 0.15 ) * vTreeWorld.y;
		${
      CROWN_OPEN
        ? `// (~0.3 m spots: the penumbra blurs the smallest into the soft light under a crown)
		if ( texture2D( tlHoles, tpS * ( 3.4 / ${PROXY_HOLE_CELLS.toFixed(1)} ) ).r > 0.79 - 0.06 * tlGaps ) discard;`
        : `if ( texture2D( tlHoles, tpS * ( 2.5 / ${PROXY_HOLE_CELLS.toFixed(1)} ) ).r > 0.86 - 0.06 * tlGaps ) discard;`
    }
	} else {
		vec2 tpP = ( vTreeWorld.xz + vTreeWorld.y * vec2( 0.37, 0.61 ) ) * ( 1.7 / ${PROXY_HOLE_CELLS.toFixed(1)} );
		if ( texture2D( tlHoles, tpP ).r > ${PROXY_HOLE_CUT.toFixed(3)} ) discard;
	}
`;

/**
 * Shadow-pass material: the same positions (wind, sprite facing + thinning), the caster flag (no dither) and, for
 * sprites, the material's map and ALPHA_TEST, which three copies over. `proxy`: a crown shadow proxy (trees/proxy.ts)
 * with leafy holes.
 */
export function treeDepthMaterial(kind: TreeDepthKind): MeshDepthMaterial {
  const key = `depth:${kind}`;
  let m = materials.get(key) as MeshDepthMaterial | undefined;
  if (m) return m;
  const sprite = kind === 'sprite';
  const proxy = kind === 'proxy';
  m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  m.defines = {
    TREE_SHADOW_PASS: 1,
    TREE_FULL: FULL_DETAIL_DISTANCE.toFixed(1),
    TREE_KEEP_NEAR: NEAR_SPRITES.toFixed(3),
    ...(sprite ? { TREE_SPRITE: 1 } : {}),
  };
  m.onBeforeCompile = (shader) => {
    addWorldUniforms(shader);
    Object.assign(shader.uniforms, treeUniforms);
    injectVertex(shader, true, sprite);
    injectFragment(shader);
    if (proxy) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vTreeWorld;\nvarying vec3 vTreeN;',
        )
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n\tvTreeWorld = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;\n\tvTreeN = mat3( modelMatrix * instanceMatrix ) * normal;',
        );
      shader.uniforms.tlHoles = { value: proxyHoleTexture() };
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vTreeWorld;\nvarying vec3 vTreeN;\nuniform sampler2D tlHoles;\nuniform float tlGaps;',
        )
        .replace('void main() {', `void main() {\n${PROXY_HOLES}`);
    }
  };
  multi(m);
  m.customProgramCacheKey = () =>
    `tree-depth-v14-${kind}${CROWN_OPEN ? '' : '-old'}`;
  materials.set(key, m);
  return m;
}

// --- impostor --------------------------------------------------------------------------------------------------

/**
 * Octahedral impostor atlas: N x N frames over the upper hemisphere (trees/impostor.ts bakes them). Fewer, larger frames
 * than 8 x 8: a tree at the impostor distance is ~100+ px tall, so pixels per view matter more than views (the shader
 * blends three).
 */
export const IMPOSTOR_FRAMES = 6;

/** Hemi-octahedral map of a unit direction with y >= 0 -> [0, 1]^2 (the same formula as the shader). */
export function hemiOctEncode(d: [number, number, number]): [number, number] {
  const s = Math.abs(d[0]) + Math.abs(d[2]) + Math.max(d[1], 0);
  const px = d[0] / s;
  const pz = d[2] / s;
  return [(px + pz) * 0.5 + 0.5, (px - pz) * 0.5 + 0.5];
}

export function hemiOctDecode(u: number, v: number): [number, number, number] {
  const fx = u * 2 - 1;
  const fy = v * 2 - 1;
  const x = (fx + fy) * 0.5;
  const z = (fx - fy) * 0.5;
  const y = 1 - Math.abs(x) - Math.abs(z);
  const l = Math.sqrt(x * x + y * y + z * z);
  return [x / l, y / l, z / l];
}

/** Layers per variant in the impostor texture array: albedo + coverage, normal + depth, thickness + AO. */
export const IMPOSTOR_LAYERS = 3;

const IMPOSTOR_VERTEX = /* glsl */ `
	// This instance's variant: its array layers and bounding sphere.
	int tiVariant = int( treeInst.w + 0.5 );
	vec2 tlSphere = tlSpheres[ tiVariant ];
	vTiLayer = float( tiVariant * IMPOSTOR_LAYERS );
	// Billboard around the bounding sphere centre, facing the camera, upright like the bake cameras.
	vec3 tiCenter = tOrigin + vec3( 0.0, tlSphere.x * tScale, 0.0 );
	vec3 tiToCam = normalize( cameraPosition - tiCenter );
	vec3 tiRight = cross( vec3( 0.0, 1.0, 0.0 ), tiToCam );
	tiRight = dot( tiRight, tiRight ) > 1e-6 ? normalize( tiRight ) : tRot * vec3( 1.0, 0.0, 0.0 );
	vec3 tiUp = cross( tiToCam, tiRight );
	float tiR = tlSphere.y * tScale;
	// The quad sits at the FRONT of the bounding sphere: the baked depth only ever pushes a pixel away from the
	// camera (trees/Drawing.md#depth), never in front of the quad.
	// The billboard cropped to what its baked views cover (impostor.ts impostorBounds): frame uv and quad position.
	vec4 tiB = tlBounds[ tiVariant ];
	vec2 tiQ = mix( tiB.xy, tiB.zw, position.xy * 0.5 + 0.5 );
	vec2 tiCorner = tiQ * 2.0 - 1.0;
	#ifdef TREE_IMPOSTOR_FLAT
		// Far impostors write no baked depth (it costs the early depth test): the quad stands through the centre.
		vec3 tiWorld = tiCenter + ( tiRight * tiCorner.x + tiUp * tiCorner.y ) * tiR;
	#else
		vec3 tiWorld = tiCenter + ( tiToCam + tiRight * tiCorner.x + tiUp * tiCorner.y ) * tiR;
	#endif
	// Trunk sway at this corner's height above the foot (object space), the same as the geometry levels.
	tiWorld += tWindW * treeTrunk( ( tiWorld.y - tOrigin.y ) / tScale, treeInst.z, tGust ) * tScale;
	vec4 mvPosition = viewMatrix * vec4( tiWorld, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	// Frames: the grid cell around the object-space view direction (the fragment shader blends 3 of its corners).
	vec3 tiDir = transpose( tRot ) * tiToCam;
	tiDir.y = max( tiDir.y, 0.0 );
	float tiS = abs( tiDir.x ) + abs( tiDir.z ) + tiDir.y;
	vec2 tiP = tiDir.xz / tiS;
	vec2 tiGrid = ( vec2( tiP.x + tiP.y, tiP.x - tiP.y ) * 0.5 + 0.5 ) * ( TREE_FRAMES - 1.0 );
	vec2 tiF0 = min( floor( tiGrid ), vec2( TREE_FRAMES - 2.0 ) );
	vTiFrame = tiF0;
	vTiWeight = tiGrid - tiF0;
	vTiUv = tiQ;
	vTiRot0 = tRot[ 0 ];
	vTiRot1 = tRot[ 1 ];
	vTiRot2 = tRot[ 2 ];
	vTiDepth = tiR;
	vTiToCamView = normalize( ( viewMatrix * vec4( tiToCam, 0.0 ) ).xyz );
	// Its crown's ellipsoid in the world (IMPOSTOR_SELF_SHADE): upright, so the yaw leaves its radii alone.
	vec4 tiCrown = tlCrowns[ tiVariant ];
	vTiCrown = tOrigin + tRot * tiCrown.xyz * tScale;
	vTiCrownR = vec2( tiCrown.w, tlCrownsY[ tiVariant ] ) * tScale;
`;

/** Albedo (sRGB-decoded), coverage and the three samples' blend; the normal / depth / thickness after it. */
const IMPOSTOR_FRAGMENT = /* glsl */ `
	// The three baked views nearest the view direction (the grid triangle it falls in), barycentric weights.
	vec2 tiF = vTiWeight;
	vec2 tiC0 = vec2( 0.0 );
	vec3 tiW = vec3( 1.0 - tiF.x - tiF.y, tiF.x, tiF.y );
	if ( tiF.x + tiF.y > 1.0 ) {
		tiC0 = vec2( 1.0 );
		tiW = vec3( tiF.x + tiF.y - 1.0, 1.0 - tiF.y, 1.0 - tiF.x );
	}
	vec2 tiUv = clamp( vTiUv, 0.002, 0.998 );
	vec2 tiU0 = ( vTiFrame + tiC0 + tiUv ) / TREE_FRAMES;
	vec2 tiU1 = ( vTiFrame + vec2( 1.0, 0.0 ) + tiUv ) / TREE_FRAMES;
	vec2 tiU2 = ( vTiFrame + vec2( 0.0, 1.0 ) + tiUv ) / TREE_FRAMES;
	float tiA = floor( vTiLayer + 0.5 );
	// Albedo + coverage: the three views blended (no jump between views as the camera passes).
	vec4 tiA0 = texture( tlAtlas, vec3( tiU0, tiA ) );
	vec4 tiA1 = texture( tlAtlas, vec3( tiU1, tiA ) );
	vec4 tiA2 = texture( tlAtlas, vec3( tiU2, tiA ) );
	vec4 tiAlbedo = tiA0 * tiW.x + tiA1 * tiW.y + tiA2 * tiW.z;
	// Out before the normal: most of a billboard is empty (trees/Performance.md#mitigations).
	if ( tiAlbedo.a < TREE_ALPHA_TEST ) discard;
	// Normal + depth from the heaviest view only (cheap: impostors are far trees), un-premultiplied by its own coverage.
	vec2 tiUN = tiW.x >= tiW.y && tiW.x >= tiW.z ? tiU0 : tiW.y >= tiW.z ? tiU1 : tiU2;
	float tiAN = tiW.x >= tiW.y && tiW.x >= tiW.z ? tiA0.a : tiW.y >= tiW.z ? tiA1.a : tiA2.a;
	vec4 tiNormal = texture( tlAtlas, vec3( tiUN, tiA + 1.0 ) );
	float tiInvN = 1.0 / max( tiAN, 1e-3 );
	float tiInvA = 1.0 / max( tiAlbedo.a, 1e-3 );
	diffuseColor.rgb = sRGBTransferEOTF( vec4( tiAlbedo.rgb * tiInvA, 1.0 ) ).rgb;
	diffuseColor.a = 1.0;
`;

/**
 * An impostor's crown shade, the sprites' (SPRITE_SHADOW_LOOKUP at its smooth far end) from the baked surface: the
 * pixel's point in the world from its baked depth, the light that reaches it through its crown's ellipsoid
 * (`tiSelfT`: the sun in SUN_TERMS, the sky in FRAGMENT_AMBIENT). Without it a far crown was lit like a solid ball:
 * one flat tone on its sunlit side, no darker heart or underside.
 */
const IMPOSTOR_SELF_SHADE = /* glsl */ `
	vec3 tiP = cameraPosition + ( vec4( tiView, 0.0 ) * viewMatrix ).xyz;
	vec3 tiR3 = vTiCrownR.xyx;
	vec3 tiQ = ( tiP - vTiCrown ) / tiR3;
	vec3 tiDs = wsSunDir / tiR3;
	float tiDa = dot( tiDs, tiDs );
	float tiDb = dot( tiQ, tiDs );
	float tiDisc = tiDb * tiDb - tiDa * ( dot( tiQ, tiQ ) - 1.0 );
	float tiOut = tiDisc > 0.0 ? max( ( - tiDb + sqrt( tiDisc ) ) / tiDa, 0.0 ) : 0.0;
	float tiSelfT = exp( - ${CROWN_EXTINCTION.toFixed(3)} * tiOut );
`;

/** An impostor material whose vertex shader places its own trees (world/far-forest.ts): it sets `treeInst`,
 * `treeFade`, `instanceMatrix` and `tgOut` (the far end of its dither) before the tree code runs. */
export interface ImpostorGrid {
  uniforms: Record<string, { value: unknown }>;
  pars: string;
  main: string;
  key: string;
}

/**
 * The ONE impostor material of every variant of every species (trees/Performance.md#mitigations): the texture array
 * of trees/impostor.ts `impostorArray` and each variant's bounding sphere (cy, r), picked per instance by
 * `treeInst.w` = variant slot. Lit like the geometry (trees/Lod.md#levels): the baked normal through the standard
 * lights, the sky SH, shadows, fog, and the baked thickness in the translucency term; never albedo alone.
 */
export function impostorMaterial(
  atlas: Texture,
  spheres: { cy: number; r: number }[],
  bounds: [number, number, number, number][],
  crowns: Crown[],
  flat = false,
  grid?: ImpostorGrid,
): MeshLambertMaterial {
  // Lambert: impostors are far trees (diffuse only, like the sprites); their meshes receive no shadow (beyond the
  // shadow box), so the shadow map is not read either (trees/draw.ts).
  const m = new MeshLambertMaterial();
  m.name = flat ? 'tree impostors far' : 'tree impostors';
  m.defines = {
    ...(flat ? { TREE_IMPOSTOR_FLAT: 1 } : {}),
    ...(grid ? { TREE_IMPOSTOR_GRID: 1 } : {}),
    TREE_IMPOSTOR: 1,
    TREE_SKY: 1,
    TREE_VIEW_Z: '-tiView.z',
    TREE_FULL: FULL_DETAIL_DISTANCE.toFixed(1),
    TREE_KEEP_NEAR: NEAR_SPRITES.toFixed(3),
    TREE_FRAMES: `${IMPOSTOR_FRAMES}.0`,
    TREE_ALPHA_TEST: `${ALPHA_TEST.toFixed(3)}`,
    TREE_VARIANTS: Math.max(1, spheres.length),
    IMPOSTOR_LAYERS,
    FALLBACK_AMBIENT: FALLBACK_AMBIENT.toFixed(2),
    RALLY_FOLIAGE: 0.45,
  };
  const uniforms = {
    tlAtlas: { value: atlas },
    tlSpheres: { value: spheres.map((s) => new Vector2(s.cy, s.r)) },
    tlBounds: {
      value: bounds.map((b) => new Vector4(b[0], b[1], b[2], b[3])),
    },
    tlCrowns: {
      value: crowns.map((c) => new Vector4(c.c[0], c.c[1], c.c[2], c.r[0])),
    },
    tlCrownsY: { value: crowns.map((c) => c.r[1]) },
  };
  m.onBeforeCompile = (shader) => {
    addWorldUniforms(shader);
    Object.assign(shader.uniforms, treeUniforms, uniforms, grid?.uniforms);
    if (grid)
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
${grid.pars}`,
        )
        .replace(
          '#include <begin_vertex>',
          `${grid.main}
#include <begin_vertex>`,
        );
    const vary = /* glsl */ `
varying vec2 vTiFrame;
varying vec2 vTiWeight;
varying vec2 vTiUv;
varying vec3 vTiRot0;
varying vec3 vTiRot1;
varying vec3 vTiRot2;
varying float vTiDepth;
varying vec3 vTiToCamView;
varying float vTiLayer;
varying vec3 vTiCrown;
varying vec2 vTiCrownR;
`;
    injectVertex(shader, false);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform vec2 tlSpheres[ TREE_VARIANTS ];\nuniform vec4 tlBounds[ TREE_VARIANTS ];\nuniform vec4 tlCrowns[ TREE_VARIANTS ];\nuniform float tlCrownsY[ TREE_VARIANTS ];\n${vary}`,
      )
      .replace(
        '#include <project_vertex>',
        `${IMPOSTOR_VERTEX}\n${VERTEX_COLLAPSE}`,
      )
      .replace(
        '#include <worldpos_vertex>',
        'vec4 worldPosition = vec4( tiWorld, 1.0 );',
      );
    injectFragment(shader);
    shader.fragmentShader = `${NO_ENVMAP}\n${shader.fragmentShader}`
      .replace(
        '#include <common>',
        `#include <common>\nuniform highp sampler2DArray tlAtlas;\nuniform mat4 projectionMatrix;\n${vary}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>\n${IMPOSTOR_FRAGMENT}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n${FRAGMENT_COLOR}`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>\n${FRAGMENT_AMBIENT}`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>\n${FRAGMENT_NORMALS}`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
	vec3 tiN = mat3( vTiRot0, vTiRot1, vTiRot2 ) * ( tiNormal.xyz * tiInvN * 2.0 - 1.0 );
	normal = normalize( ( viewMatrix * vec4( tiN, 0.0 ) ).xyz );
	nonPerturbedNormal = normal;
	// Leaf thickness (r), AO (g) and the leaf share (b; the rest is bark) from the third layer, the heaviest view only.
	vec4 tiTA = texture( tlAtlas, vec3( tiUN, tiA + 2.0 ) ) * tiInvN;
	float tlThickness = tiTA.r;
	float tiAO = tiTA.g;
	float tiLeaf = clamp( tiTA.b, 0.0, 1.0 );
	// Depth: the baked surface sits this far behind the quad (baked 1 = the sphere's front = the quad, 0 = its back;
	// a far impostor's quad stands through the centre, so 0.5 is the quad there).
	#ifdef TREE_IMPOSTOR_FLAT
		vec3 tiView = - vViewPosition + vTiToCamView * ( ( tiNormal.w * tiInvN ) * 2.0 - 1.0 ) * vTiDepth;
	#else
		vec3 tiView = - vViewPosition + vTiToCamView * ( ( tiNormal.w * tiInvN ) * 2.0 - 2.0 ) * vTiDepth;
	#endif
	vec4 tiClip = projectionMatrix * vec4( tiView, 1.0 );
	#ifndef TREE_IMPOSTOR_FLAT
		gl_FragDepth = clamp( tiClip.z / tiClip.w * 0.5 + 0.5, 0.0, 1.0 );
	#endif
${IMPOSTOR_SELF_SHADE}`,
      );
  };
  m.customProgramCacheKey = () =>
    `tree-impostor-v15-${spheres.length}${flat ? '-flat' : ''}${grid ? `-${grid.key}` : ''}`;
  return m;
}
