import {
  Color,
  DataTexture,
  FloatType,
  MeshStandardMaterial,
  LinearFilter,
  NearestFilter,
  RedFormat,
  RGBAFormat,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import {
  SHADER_GRASS,
  SHADER_GRASS_PARS,
  SHADER_GRASS_SHADE,
} from './shader-grass';
import type { EnvironmentDef, TurfDef } from '../maps/shared/types';
import { getTexture } from '../engine/textures';
import { urlParam } from '../engine/url-param';
import {
  GROUND_LAYER,
  GROUND_MEAN,
  GROUND_PBR,
  GROUND_SCAN,
  groundArray,
  groundNormalArray,
} from '../engine/ground-textures';
import { type Season } from '../season';
import { type CulvertSite, WALL_T, WING_FLARE } from './culverts';
import { gpuMaterial } from '../engine/gpu/switch';
import { addWorldUniforms, worldUniforms } from '../engine/world-shading';
import type { GroundMoisture } from './ground-moisture';

/**
 * Terrain splat material: MeshStandardMaterial (so it gets sun, shadows, fog and IBL for free) with the diffuse
 * replaced by a blend of tiling world-space scans (Poly Haven, `engine/ground-textures.ts`) driven by the per-vertex
 * `splat` attribute [grass, dirt, rock, gravel]:
 * - The channels are blended by height (each scan's brightness is its height: stones stand out of soil, leaves out of
 *   grass) instead of a plain cross-fade, so transitions follow the ground's own structure.
 * - Tiling is broken by a second, rotated, larger-scale tap of the same scan that only modulates the near one (3 taps
 *   per layer; far chunks one). Layers a fragment does not use are not sampled (`textureGrad`, branches are safe).
 * - Grass takes the season's scan (spring / summer / autumn) and the map's tint (`setGroundTint`); fallen leaves and
 *   forest-floor litter lie where the baked canopy texture says there are tree crowns (`wsCanopyCover`); where the
 *   map's pine covers are (`landcover.needles`, the moisture texture's G) that litter is a pine-needle carpet instead.
 * Relief: the blended scans' brightness doubles as a height map (bump from screen-space derivatives, faded out within
 * the relief distance `uDetail`) so a low sun picks out stones and leaves, plus the scans' own normal maps; roughness
 * is the scans' own (the colour array's alpha: stone tops smoother than the dust), blended like the colour and faded to
 * a flat 0.96 with the relief (`GROUND_PBR`, off with `?groundpbr=0`).
 * Weight the four channels leave unused (sum < 1) is drawn as ripe crop (wheat fields, stubble scan).
 * Grass moisture: lusher green in hollows / by water, straw on ridges and steep slopes (`setGroundMoisture`, a
 * baked map texture + the vertex normal + slow macro noise so flat land is not one colour either).
 *
 * One instance is shared by every near chunk and one `far` variant by every coarser chunk (beyond the first LOD
 * band, ~150 m): no relief (it fades out by 90 m anyway), one tap per layer, no specular environment lookup;
 * both read the same uniforms.
 */
let shared: MeshStandardMaterial | undefined;
let sharedFar: MeshStandardMaterial | undefined;
let sharedHoles: MeshStandardMaterial | undefined;
let sharedUniforms: Record<string, { value: unknown }> | undefined;

/** Ripe wheat. */
const DEFAULT_CROP = '#c2a552';
/** Gravel is sampled this much sharper than the mip chain asks: a scan averaged out by distance reads as blur (the gravel road shares it). */
export const GRAVEL_SHARP = 0.5;
/** 1 x 1 neutral moisture (0.5) for pages without a baked map: only slope + macro noise vary the grass. */
const NEUTRAL_MOISTURE = new DataTexture(
  new Uint8Array([128]),
  1,
  1,
  RedFormat,
);
// (smooth as a map's own: `WebGPURenderer` builds the lookup by the texture it first finds)
NEUTRAL_MOISTURE.magFilter = NEUTRAL_MOISTURE.minFilter = LinearFilter;
NEUTRAL_MOISTURE.needsUpdate = true;

/**
 * A surveyed stage's low spots on the shoulder (`setLowWater`, world/v2/mesh-tunnels.ts `lowWaterData`): in the rain
 * the
 * grass there holds the same water as the gravel beside it (gravel-road.ts `grHoleWater`).
 */
const lowWater = {
  tLowWater: { value: lowWaterTexture(new Float32Array(4)) },
  uLowWaterN: { value: 0 },
};

function lowWaterTexture(data: Float32Array): DataTexture {
  const t = new DataTexture(data, data.length / 4, 1, RGBAFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** The stage's low spots for the terrain's water (undefined = none: every other map). */
export function setLowWater(
  d: { data: Float32Array; count: number } | undefined,
): void {
  lowWater.tLowWater.value.dispose();
  lowWater.tLowWater.value = lowWaterTexture(d?.data ?? new Float32Array(4));
  lowWater.uLowWaterN.value = d?.count ?? 0;
}

/**
 * GLSL of the low spots' water (WS_LOW_WATER): `wsLowWater( xz, wet )` = vec3( cover, deep, rim ) as `grHoleWater`, from
 * the deepest dish at xz (a cosine dish over the spot's metre axis, relief.ts `lowDips`).
 */
const LOW_WATER_GLSL = /* glsl */ `
uniform highp sampler2D tLowWater;
uniform int uLowWaterN;
vec4 wsLowTex( int i ) { return texelFetch( tLowWater, ivec2( i, 0 ), 0 ); }
float wsLowHash( vec2 i ) { return fract( sin( dot( i, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float wsLowNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = p - i;
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( wsLowHash( i ), wsLowHash( i + vec2( 1.0, 0.0 ) ), u.x ), mix( wsLowHash( i + vec2( 0.0, 1.0 ) ), wsLowHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
}
vec3 wsLowWater( vec2 p, float wet ) {
  if ( wet <= 0.3 || uLowWaterN == 0 ) return vec3( 0.0 );
  float best = 0.0;
  for ( int j = 0; j < 32; j++ ) {
    if ( j >= uLowWaterN ) break;
    vec4 h = wsLowTex( 2 * j );
    if ( distance( p, h.xy ) > h.z ) continue;
    vec4 g = wsLowTex( 2 * j + 1 );
    int k0 = int( g.x );
    int n = int( g.y );
    // the nearest axis point, then the spot's own (along, across) from the axis' direction there
    float dm = 1e9;
    int km = k0;
    for ( int k = 0; k < 64; k++ ) {
      if ( k >= n ) break;
      vec2 a = wsLowTex( k0 + k ).xy - p;
      float d = dot( a, a );
      if ( d < dm ) { dm = d; km = k0 + k; }
    }
    vec4 c = wsLowTex( km );
    vec2 dir = wsLowTex( min( km + 1, k0 + n - 1 ) ).xy - wsLowTex( max( km - 1, k0 ) ).xy;
    dir /= max( length( dir ), 1e-4 );
    vec2 v = p - c.xy;
    float along = c.z + dot( v, dir );
    // (no painted stripe: the pool's middle wanders and its width swells and pinches along it, 2 - 3 m)
    float seed = dot( h.xy, vec2( 0.13, 0.29 ) );
    float across = v.x * dir.y - v.y * dir.x;
    across += g.w * 0.45 * ( wsLowNoise( vec2( along / 2.6 + seed, 4.3 ) ) - 0.5 );
    float width = g.w * ( 0.55 + 0.8 * wsLowNoise( vec2( along / 1.9 - seed, 9.1 ) ) );
    // (a ragged shore: the grass tufts and the ground's own lumps break the outline, metre and decimetre)
    float q = length( vec2( along / max( g.z, 0.5 ), across / width ) );
    q *= 1.0 + 0.36 * ( wsLowNoise( p / 0.9 + 3.1 ) - 0.5 ) + 0.18 * ( wsLowNoise( p / 0.25 + 7.7 ) - 0.5 );
    if ( q < 1.0 ) best = max( best, h.w * 0.5 * ( 1.0 + cos( PI * q ) ) );
  }
  if ( best <= 0.0 ) return vec3( 0.0 );
  // (the fill level broken by the grass and the ground's lumps: a soft, ragged shore; a wet dark band 20 - 40 cm round it)
  float w = best - ( 0.005 + 0.08 * sqrt( 1.0 - clamp( ( wet - 0.3 ) / 0.6, 0.0, 1.0 ) ) );
  w += 0.006 * ( wsLowNoise( p / 0.35 + 1.7 ) - 0.5 ) + 0.003 * ( wsLowNoise( p / 0.1 + 5.3 ) - 0.5 );
  return vec3( smoothstep( -0.002, 0.009, w ), smoothstep( 0.008, 0.035, w ), smoothstep( -0.016, 0.0, w ) );
}
`;

/**
 * The scans' own relief (their normal maps) in the near terrain: 1 = the scan's real slopes. Lit by a low sun the
 * stones, clumps and ruts throw their small shadows instead of the ground reading as a printed photo.
 */
const SCAN_RELIEF = 1;
/**
 * Where the relief (and the scans' roughness) starts to fade, as a share of the detail distance: an early, long fade
 * (`GROUND_PBR`) instead of the last 45 % of it, so the near detail does not end in a band.
 */
export const RELIEF_FADE = GROUND_PBR ? 0.2 : 0.55;
/**
 * Specular left on dry gravel (`GROUND_PBR`; wet, all of it). The full GGX sheen at grazing angles was half the light of
 * the gravel road 50 m out and a quarter of it at the car: the far road read grey and light, the near brown and dark.
 */
export const GRAVEL_SPEC = 0.5;
/**
 * `far`: the coarse tiles (no second taps, relief or specular). `holes`: the near tiles a culvert end stands on
 * (`setCulvertHoles`); only they carry the `discard`, which costs every other near tile its early depth test.
 */
export function getTerrainMaterial(
  far = false,
  holes = false,
): MeshStandardMaterial {
  const made = far ? sharedFar : holes ? sharedHoles : shared;
  if (made) return made;
  const mat = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0,
  });
  const uniforms = sharedUniforms ?? {
    tGround: { value: groundArray() },
    /** The scans' normal maps (engine/ground-textures.ts): stones, clumps and ruts in the near relief. */
    tGroundN: { value: groundNormalArray() },
    /** Strength of the scans' own relief (0 = off; `setTerrainRelief` scales it with the rest). */
    uScanRelief: { value: SCAN_RELIEF },
    /** x grass layer, y grass scan size (m), z litter under crowns 0..1, w fallen-leaf colour patches 0..1. */
    uGroundLook: { value: new Vector4(GROUND_LAYER.grassSummer, 2.51, 0.4, 0) },
    tMacro: { value: getTexture('macro') },
    uDebugSplat: { value: 0 },
    uTintGrass: { value: new Color(1, 1, 1) },
    /** Trial (`?pom=1`): parallax relief of the grass blades, 0 = off (see the grass block of the fragment shader). */
    /** Far ground (past the grass cards): grass mottle strength 0..1 (`?farmottle=0` = off). */
    uFarMottle: { value: Number(urlParam('farmottle') ?? 1) },
    uPom: { value: Number(urlParam('pom') ?? 0) || 0 },
    uTintAmount: { value: 0 },
    uTintCrop: { value: new Color(DEFAULT_CROP) },
    tMoist: { value: NEUTRAL_MOISTURE },
    /** Moisture texture on the ground: x0, z0, 1 / width, 1 / depth. */
    uMoistMap: { value: new Vector4(0, 0, 1, 1) },
    /** Moisture tint strength (0 = off, `groundTint.moisture`). */
    uMoist: { value: 1 },
    /** Meadow colour patches (0 = off, `groundTint.variety`). */
    uVariety: { value: 0 },
    /** Forest floor under the crowns 0..1 (`GroundTint.shade`): darker, browner humus soil. */
    uFloorShade: { value: 0 },
    uSheen: { value: 1 },
    /** Ground depth 0..1 (`GroundTint.depth`): tussocks and hummocks in the soft ground (bump + hollows), 0 = flat as before. */
    uDepth: { value: 0 },
    /** Straw drifts and mottle in the grass (`GroundTint.straw`). */
    uStraw: { value: 0 },
    /** Share of the depth kept out from under the crowns (`GroundTint.depthOpen`). */
    uDepthOpen: { value: 1 },
    /** Soil and stone shares of those hollows out in the open (`GroundTint.bare`); the rest is litter. */
    uDepthBare: { value: new Vector2(0.12, 0) },
    /** The stone's colour there (`GroundTint.bare.colour` / the rubble scan's mean; white = the rubble's own tint). */
    uStoneTint: { value: new Color(1, 1, 1) },
    uStoneOwn: { value: 0 },
    /** More stone on the high pasture (`GroundTint.bare.high`): from-height, to-height (world y, m) and the extra stone share. */
    uStoneHigh: { value: new Vector3(0, 1, 0) },
    /** Short shader grass (`TurfDef`): height, cover, tufts, shade; then the high ground's from, to, height, cover. */
    uTurf: { value: new Vector4(0.2, 1, 0, 0) },
    uTurfHigh: { value: new Vector4(1e6, 2e6, 0.2, 1) },
    /** Ploughed land (`landcover.fields.ploughed`): the furrows' direction, their distance (m), 1 = the map has any. */
    uPlough: { value: new Vector4(1, 0, 0.42, 0) },
    /** Bump strength (0 = flat, `setTerrainRelief`). */
    uRelief: { value: 1 },
    /** Distance (m) of the second taps and the relief (0 = off, `setTerrainDetail`). */
    uDetail: { value: 45 },
    /** Culvert ends near the focus (`setCulvertHoles`): 2 vec4 each, see there. */
    uCulvertHole: {
      value: Array.from({ length: CULVERT_HOLES * 2 }, () => new Vector4()),
    },
    uCulvertN: { value: 0 },
    /** Strength of the baked bank shade (`terrain.bankShade`, the near tiles' \`ground\`.y; 0 = off). */
    uBankShade: { value: 0 },
    /** Colour of the rubble scan (\`terrain.rubble.tint\`, a multiplier). */
    uRubbleTint: { value: new Color(1, 1, 1) },
    ...lowWater,
  };
  sharedUniforms = uniforms;
  mat.userData.uniforms = uniforms;
  // Canopy shadows beyond the shadow map (engine/world-shading.ts).
  mat.defines = {
    RALLY_GROUND: 1,
    ...(far ? { TERRAIN_FAR: 1 } : {}),
    ...(SHADER_GRASS && !far ? { SHADER_GRASS: 1 } : {}),
    ...(holes && !far ? { TERRAIN_HOLES: 1 } : {}),
    ...(far ? {} : { WS_LOW_WATER: 1 }),
    ...(GROUND_PBR ? { GROUND_PBR: 1 } : {}),
    RELIEF_FADE: RELIEF_FADE.toFixed(2),
    GRAVEL_SPEC: GRAVEL_SPEC.toFixed(2),
    HB_K: '0.15',
    MEADOW_HUE: 'vec3(1.11, 1.03, 0.38)',
    HB_D: '0.25',
    GY_SOIL: GROUND_LAYER.soil.toFixed(1),
    GY_GRAVEL: GROUND_LAYER.gravel.toFixed(1),
    GS_SHARP: GRAVEL_SHARP.toFixed(2),
    GY_ROCK: GROUND_LAYER.rock.toFixed(1),
    GY_LITTER: GROUND_LAYER.litter.toFixed(1),
    GY_LEAVES: GROUND_LAYER.leaves.toFixed(1),
    GY_STUBBLE: GROUND_LAYER.stubble.toFixed(1),
    GY_NEEDLES: GROUND_LAYER.needles.toFixed(1),
    GY_RUBBLE: GROUND_LAYER.rubble.toFixed(1),
    GM_RUBBLE: GROUND_MEAN.rubble.toFixed(4),
    GS_RUBBLE: (1 / GROUND_SCAN.rubble).toFixed(4),
    GM_NEEDLES: GROUND_MEAN.needles.toFixed(4),
    GS_NEEDLES: (1 / GROUND_SCAN.needles).toFixed(4),
    GM_GRASS: GROUND_MEAN.grassSummer.toFixed(4),
    GM_SOIL: GROUND_MEAN.soil.toFixed(4),
    GM_GRAVEL: GROUND_MEAN.gravel.toFixed(4),
    GM_ROCK: GROUND_MEAN.rock.toFixed(4),
    GM_LITTER: GROUND_MEAN.litter.toFixed(4),
    GM_STUBBLE: GROUND_MEAN.stubble.toFixed(4),
    GS_SOIL: (1 / GROUND_SCAN.soil).toFixed(4),
    GS_GRAVEL: (1 / GROUND_SCAN.gravel).toFixed(4),
    GS_ROCK: (1 / GROUND_SCAN.rock).toFixed(4),
    GS_LITTER: (1 / GROUND_SCAN.litter).toFixed(4),
    GS_LEAVES: (1 / GROUND_SCAN.leaves).toFixed(4),
    GS_STUBBLE: (1 / GROUND_SCAN.stubble).toFixed(4),
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldUniforms(shader);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 splat;
        varying vec4 vSplat;
        #ifndef TERRAIN_FAR
        // [rubble patch, bank shade] (world/heightfield.ts \`ground\`): near tiles only
        attribute vec2 ground;
        varying vec2 vGround;
        #endif
        varying vec3 vWPos;
        varying float vUpY;`,
      )
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        vSplat = splat;
        #ifndef TERRAIN_FAR
        vGround = ground;
        #endif
        vUpY = normal.y; // terrain meshes are only translated: object normal = world normal
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${SHADER_GRASS_PARS}
        uniform sampler2D tMacro;
        uniform mediump sampler2DArray tGround;
        uniform mediump sampler2DArray tGroundN;
        uniform float uScanRelief;
        uniform vec4 uGroundLook;
        uniform float uDetail;
        uniform float uDebugSplat;
        uniform vec3 uTintGrass;
        uniform float uPom;
        uniform float uFarMottle;
        uniform float uTintAmount;
        uniform float uVariety;
        uniform float uFloorShade;
        uniform float uSheen;
        uniform float uDepth;
        uniform float uStraw;
        uniform float uDepthOpen;
        uniform vec2 uDepthBare;
        uniform vec3 uStoneHigh;
        uniform vec4 uPlough;
        uniform vec3 uStoneTint;
        uniform float uStoneOwn;
        uniform vec3 uTintCrop;
        uniform float uRelief;
        uniform sampler2D tMoist;
        uniform vec4 uMoistMap;
        uniform float uMoist;
        uniform vec4 uCulvertHole[${CULVERT_HOLES * 2}];
        uniform int uCulvertN;
        uniform float uBankShade;
        uniform vec3 uRubbleTint;
        #ifndef TERRAIN_FAR
        varying vec2 vGround;
        #endif
        #ifdef WS_LOW_WATER
        ${LOW_WATER_GLSL}
        #endif
        varying vec4 vSplat;
        varying vec3 vWPos;
        varying float vUpY;
        // Bump from a screen-space height gradient (three's perturbNormalArb, Mikkelsen).
        vec3 terrainPerturb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
          // The offsets keep a zero derivative (screen edge, a lone helper pixel) from making a NaN.
          vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) + vec3( 1e-9 ) );
          vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) + vec3( 1e-9 ) );
          vec3 R1 = cross( vSigmaY, surf_norm );
          vec3 R2 = cross( surf_norm, vSigmaX );
          float fDet = dot( vSigmaX, R1 ) * faceDirection;
          vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
          return normalize( abs( fDet ) * surf_norm - vGrad + surf_norm * 1e-6 );
        }
        // One scan tap by explicit gradients (so layers can be skipped in a branch): p world metres, s = 1 / scan size.
        // rgb colour, a roughness.
        vec4 gTap4( float layer, vec2 p, float s, vec2 dx, vec2 dy ) {
          float sharp = layer == GY_GRAVEL ? GS_SHARP : 1.0;
          return textureGrad( tGround, vec3( p * s, layer ), dx * s * sharp, dy * s * sharp );
        }
        vec3 gTap( float layer, vec2 p, float s, vec2 dx, vec2 dy ) { return gTap4( layer, p, s, dx, dy ).rgb; }
        // Roughness of the last \`gVar\` (its near tap's alpha).
        float gRgh = 0.96;
        // Slope (dH/dx, dH/dz, world) of a scan's surface from its normal map (OpenGL: green = +v = +z here).
        vec2 gSlope( float layer, vec2 p, float s, vec2 dx, vec2 dy ) {
          vec2 n = textureGrad( tGroundN, vec3( p * s, layer ), dx * s, dy * s ).rg * 2.0 - 1.0;
          return - n / max( sqrt( max( 1.0 - dot( n, n ), 0.0 ) ), 0.35 );
        }
        // The scan with its tiling broken: a rotated, blurred tap at ~1/3 the scale modulates its brightness. ml = the scan's
        // mean linear luminance (GROUND_MEAN). hh = brightness relative to that mean (1 = average): x the near tap (the
        // height in the blend), y the blurred tap (the relief: derivatives of the fine one are 2 x 2 pixel noise).
        // near: 1 within the detail distance (uDetail), 0 beyond it: the second tap is only taken where near > 0.
        vec3 gVar( float layer, vec2 p, float s, float ml, vec2 dx, vec2 dy, float near, out vec2 hh ) {
          vec4 a4 = gTap4( layer, p, s, dx, dy );
          gRgh = a4.a;
          vec3 a = a4.rgb;
          hh = vec2( clamp( dot( a, vec3( 0.2126, 0.7152, 0.0722 ) ) / ml, 0.5, 1.5 ), 1.0 );
          #ifndef TERRAIN_FAR
          if ( near > 0.0 ) {
            mat2 R = mat2( 0.8, -0.6, 0.6, 0.8 );
            // Gradients x6: ~3 mip levels blurrier, so its brightness is a smooth height and a soft modulation.
            vec3 b = gTap( layer, R * p + 31.7, s * 0.31, R * dx * 6.0, R * dy * 6.0 );
            hh.y = mix( 1.0, clamp( dot( b, vec3( 0.2126, 0.7152, 0.0722 ) ) / ml, 0.0, 3.0 ), near );
            a *= mix( 1.0, clamp( hh.y, 0.45, 2.0 ), 0.55 );
          }
          #endif
          return a;
        }`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        #ifdef TERRAIN_HOLES
        // No ground between a culvert end's wing walls (the walls, apron and headwall close the hole).
        for (int i = 0; i < ${CULVERT_HOLES}; i++) {
          if (i >= uCulvertN) break;
          vec4 ca = uCulvertHole[i * 2];
          vec4 cb = uCulvertHole[i * 2 + 1];
          vec2 cd = vWPos.xz - ca.xy;
          float ct = dot(cd, ca.zw);
          float cv = abs(cd.x * ca.w - cd.y * ca.z);
          if (ct > cb.w && ct < cb.x && cv < (ct < 0.0 ? cb.y : cb.y + ct * cb.z)) discard;
        }
        #endif`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        #ifndef TERRAIN_FAR
        // No branch: screen-space derivatives are undefined in non-uniform control flow (0 relief = same normal).
        float reliefFade = uDetail > 0.0 ? uRelief * ( 1.0 - smoothstep( uDetail * RELIEF_FADE, uDetail, length( vWPos - cameraPosition ) ) ) : 0.0;
        // + the scans' own relief: their slope (world) taken along this pixel's screen steps.
        vec2 scanH = vec2( dot( terrainSlope, dpx ), dot( terrainSlope, dpy ) ) * uScanRelief;
        normal = terrainPerturb( - vViewPosition, normal, ( vec2( dFdx( terrainH ), dFdy( terrainH ) ) + scanH ) * reliefFade, faceDirection );
        #ifdef GROUND_PBR
        // Relief only adds light and shade by its slope: a facet tilted by t gets cos(t) of the overhead light, so the
        // bumped ground averaged darker than the flat ground past the fade (a dark band near the car). The albedo makes it up.
        diffuseColor.rgb /= max( dot( normal, nonPerturbedNormal ), 0.6 );
        #endif
        #endif`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        #if defined( GROUND_PBR ) && !defined( TERRAIN_FAR )
        // The scans' roughness, faded with the relief: beyond it the stones are sub-pixel and the flat value stands in.
        roughnessFactor = mix( roughnessFactor, terrainRough, uDetail > 0.0 ? 1.0 - smoothstep( uDetail * RELIEF_FADE, uDetail, length( vWPos - cameraPosition ) ) : 0.0 );
        #endif`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        #ifdef GROUND_PBR
        // Dry gravel's sheen (GRAVEL_SPEC), by the gravel's share of the blend: the verge as the gravel road beside it.
        float gSpec = mix( 1.0, mix( GRAVEL_SPEC, 1.0, clamp( wsWet.x, 0.0, 1.0 ) ), wb.w );
        // (the sky's sheen on grass and litter, \`GroundTint.sheen\`; wet ground keeps all of it)
        gSpec *= mix( 1.0, mix( uSheen, 1.0, clamp( wsWet.x, 0.0, 1.0 ) ), wb.x + wbL );
        reflectedLight.directSpecular *= gSpec;
        reflectedLight.indirectSpecular *= gSpec;
        #endif`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        // (the baked bank shade: the sky's light into a hollow / the foot of a bank)
        reflectedLight.indirectDiffuse *= 1.0 - bankAO;`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `#ifdef TERRAIN_FAR
        // Rough ground: the specular environment lookup adds next to nothing here (far chunks only).
        #define getIBLRadiance( v, n, r ) vec3( 0.0 )
        #endif
        #include <lights_fragment_maps>`,
      )
      .replace(
        '#include <map_fragment>',
        `
        vec2 wp = vWPos.xz;
        vec2 dpx = dFdx( wp );
        vec2 dpy = dFdy( wp );
        float macro = texture2D(tMacro, wp * 0.0031).r;
        float macro2 = texture2D(tMacro, wp * 0.027 + 0.37).r;
        const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
        // Meadow patches: deeper green and yellow-green drifts tens of metres across, so a tinted meadow is not one flat colour.
        float pv = texture2D(tMacro, wp * 0.019 + 0.21).r * 0.6 + texture2D(tMacro, wp * 0.083 + 0.53).r * 0.4;
        // Moisture -1 (dry) .. 1 (wet): baked hollows / banks, minus steepness, plus slow noise.
        vec2 moistMap = texture2D(tMoist, (wp - uMoistMap.xy) * uMoistMap.zw).rg;
        float wet = moistMap.r * 2.0 - 1.0;
        wet -= smoothstep(0.04, 0.25, 1.0 - vUpY) * 0.7;
        wet += (texture2D(tMacro, wp * 0.0017 + 0.61).r - 0.5) * 0.7;
        wet = clamp(wet * uMoist, -1.0, 1.0);
        // Ripe crop (wheat): the weight the 4 splat channels leave unused (0.02 = 8-bit rounding slack).
        float crop = max(0.0, 0.98 - (vSplat.x + vSplat.y + vSplat.z + vSplat.w)) / 0.98;
        // Patches, not gradients: the weights are normalised, then blended by height below.
        vec4 w = vSplat;
        w.y *= 0.6 + macro2 * 0.9;
        w.z *= 0.7 + macro2 * 0.8;
        float wSum = max(1e-4, w.x + w.y + w.z + w.w + crop);
        w /= wSum;
        crop /= wSum;
        // Leaf litter: under the tree crowns (baked canopy texture), broken up by noise; not on rock, little on gravel.
        float cover = wsCanopyCover(wp);
        // (forest-floor maps: the crown edges ragged, \`wsFloorCover\`; a lone tree paints no disc)
        float floorCover = uFloorShade > 0.0 ? wsFloorCover(wp) : cover;
        // Pine needles (landcover.needles): their share of the litter, in patches where the covers mix; a needle floor is a
        // carpet in every season (0.85), leaf litter follows the season (uGroundLook.z).
        float needle = moistMap.g > 0.0 ? smoothstep(0.3, 0.7, moistMap.g + (macro2 - 0.5) * 0.6) : 0.0;
        float lit = clamp((floorCover - 0.08) / 0.45 + (macro2 - 0.5) * 0.9, 0.0, 1.0) * mix(uGroundLook.z, 0.85, needle);
        lit *= (1.0 - w.z) * (1.0 - 0.6 * w.w);
        // Forest floor: the soil under closed crowns is dark humus, broken up like the litter (none on gravel).
        float humus = uFloorShade * smoothstep(0.05, 0.6, floorCover) * (0.75 + 0.5 * macro2) * (1.0 - w.w);
        // Rubble at the foot of cut banks (\`terrain.rubble\`): the baked patch weight, its edge ragged by decimetre noise;
        // leaf litter lies partly over it.
        float rub = 0.0;
        float stoneW = 0.0;
        float bankAO = 0.0;
        #ifndef TERRAIN_FAR
        if (vGround.x > 0.004) {
          float rn = texture2D(tMacro, wp * 0.37 + 0.11).r * 0.6 + texture2D(tMacro, wp * 1.3 + 0.47).r * 0.4;
          // (a soft edge: the height blend lets the bigger stones out into the grass first; some soil between them)
          rub = 0.85 * smoothstep(0.15, 0.85, vGround.x * 1.25 + (rn - 0.5) * 0.9) * min(1.0, vGround.x * 4.0);
          lit *= 1.0 - 0.6 * rub;
        }
        bankAO = vGround.y * uBankShade;
        #endif
        // Ground depth (\`GroundTint.depth\`): hummocks (~3 m), tussocks (~0.9 m) and clumps (~0.3 m) in the soft ground (tMacro
        // holds 4 blobs a tile: a blob is 1 / (4 x scale) m). In the hollows between them the sward thins over soil and last
        // year's litter (our own soil and litter scans), and a soil patch's edge breaks up the same way; the hollows are
        // darker and the bump goes into the relief (below).
        float dCav = 0.0;
        // (\`depthOpen\`: out from under the crowns the depth is that share of itself: a mown verge stays a sward)
        float dK = uDepth * mix(uDepthOpen, 1.0, smoothstep(0.05, 0.5, floorCover));
        if (dK > 0.0) {
          float dHum = texture2D(tMacro, wp * 0.083 + 0.83).r;
          float dTus = texture2D(tMacro, wp * 0.28 + 0.29).r;
          float dClu = texture2D(tMacro, wp * 0.83 + 0.51).r;
          dCav = (dHum - 0.5) * 0.8 + (dTus - 0.5) * 0.8 + (dClu - 0.5) * 0.5;
          // (bare where the tussocks and clumps part: small openings, not hummock-wide blotches; mostly old litter, a
          // little soil, which alone reads orange in the sun)
          float dGap = (dTus - 0.5) * 0.9 + (dClu - 0.5) * 0.6 + (dHum - 0.5) * 0.4;
          float bare = dK * w.x * (1.0 - smoothstep(-0.32, -0.12, dGap)) * 0.55;
          w.x -= bare;
          // (under the crowns that is old litter and a little soil; out in the open the map's own share of soil,
          // \`GroundTint.bare\`: dusty soil on a dry hillside)
          float bOpen = 1.0 - smoothstep(0.1, 0.5, floorCover);
          float bSoil = mix(0.12, uDepthBare.x, bOpen);
          // (soil past the litter's 12 % takes more of the opening from the grass: it has no litter's (1 - lit) on the grass
          // to win the height blend with, so the dusty core of the opening shows and blades stand round its edge)
          float bMore = bare * max(0.0, bSoil - 0.12) * 1.5;
          w.x = max(0.0, w.x - bMore);
          w.y += bare * bSoil + bMore;
          lit += (1.0 - lit) * bare * (1.0 - bSoil);
          // (stone, \`bare.stone\`: out in the open the bedrock breaks out of the crowns of the hummocks and clumps, through
          // the turf and the soil alike, as limestone does through karst pasture)
          if (uDepthBare.y > 0.0) {
            // (the fine scales fade out by 40 m, or their 1.2 m repeat reads as a grid of dots; the stone gathers in
            // outcrops tens of metres apart, and keeps off steep faces, where the scan smears)
            float dFine = 1.0 - smoothstep(15.0, 40.0, length(vWPos - cameraPosition));
            // (the hummock crests' 12 m pattern gives way to 50 m knolls beyond ~150-400 m: on a far hillside it reads as a grid)
            float dCrest = 1.0 - smoothstep(150.0, 400.0, length(vWPos - cameraPosition));
            // (two unrelated scales, so the knolls do not line up in rows)
            float dKnoll = (texture2D(tMacro, wp * 0.021 + 0.17).r - 0.5) * 0.5 + (texture2D(tMacro, wp * 0.0083 + 0.63).r - 0.5) * 0.45;
            float dStone = mix(dKnoll, (dHum - 0.5) * 0.8, dCrest) + ((dTus - 0.5) * 0.35 + (dClu - 0.5) * 0.3) * dFine;
            // (\`bare.high\`: up on the plateau the stone share rises, the outcrops widen and the crests break through sooner)
            float sHigh = uStoneHigh.z > 0.0 ? smoothstep(uStoneHigh.x, uStoneHigh.y, vWPos.y) : 0.0;
            float dOut = smoothstep(0.38 - 0.08 * sHigh, 0.62 - 0.1 * sHigh, texture2D(tMacro, wp * 0.011 + 0.41).r);
            // (a map with \`high\` stone also lets the far tiles' stone onto steeper ground: the scan cannot smear that far out)
            #ifdef TERRAIN_FAR
            float sSlope = uStoneHigh.z > 0.0 ? smoothstep(0.5, 0.78, vUpY) : smoothstep(0.78, 0.92, vUpY);
            #else
            float sSlope = smoothstep(0.78, 0.92, vUpY);
            #endif
            float stone = min(1.0, dK * (uDepthBare.y + uStoneHigh.z * sHigh) * 2.0) * bOpen * (w.x + w.y) * dOut * sSlope
              * smoothstep(0.03 - 0.03 * sHigh, 0.15 - 0.04 * sHigh, dStone);
            #ifdef TERRAIN_FAR
            // (out there it is the plain rock scan, far paler than the grass: less of it, or a summit reads as snow)
            stone *= 0.75;
            w.x *= 1.0 - stone;
            w.y *= 1.0 - stone;
            w.z += stone;
            #else
            rub = max(rub, stone);
            stoneW = stone;
            #endif
          }
          float dEdge = dK * 4.0 * w.x * w.y * (dTus - 0.5) * 0.9;
          w.y = max(0.0, w.y + dEdge);
          w.x = max(0.0, w.x - dEdge);
        }
        // Ploughed land (weights adding up to 1.1): furrows along the strip, broken into clods, dusty crowns over dark soil,
        // the passes of the plough as paler and darker bands further out, half-buried straw and tufts of seedlings.
        float plough = uPlough.w * smoothstep(0.03, 0.08, vSplat.x + vSplat.y + vSplat.z + vSplat.w - 1.0);
        // (the same sign with gravel in it: levelled fill, below)
        float fill = plough * smoothstep(0.08, 0.2, vSplat.w);
        plough -= fill;
        float plHeight = 0.0;
        vec3 plTone = vec3(1.0);
        float plStraw = 0.0;
        if (plough > 0.0) {
          vec2 plDir = uPlough.xy;
          vec2 plSide = vec2(-plDir.y, plDir.x);
          float plWave = texture2D(tMacro, wp * 0.0093 + 0.71).r;
          float plAt = dot(wp, plSide) + plWave * 5.0;
          // (each scale fades where a pixel spans it, measured across the furrows: looking along them they last longest)
          float plStep = abs(dot(dpx, plSide)) + abs(dot(dpy, plSide));
          float plWide = max(length(dpx), length(dpy));
          float plClod = texture2D(tMacro, wp * 0.93 + 0.27).r;
          float plLump = texture2D(tMacro, wp * 2.7 + 0.61).r;
          float plRow = sin((plAt / uPlough.z + (plClod - 0.5) * 0.9) * 6.2832) * (1.0 - smoothstep(0.12, 0.3, plStep));
          float plPass = sin((plAt / (uPlough.z * 8.0) + (texture2D(tMacro, wp * 0.05 + 0.13).r - 0.5) * 0.5) * 6.2832) * (1.0 - smoothstep(0.9, 2.4, plStep));
          float plFine = 1.0 - smoothstep(0.05, 0.16, plWide);
          float plMid = 1.0 - smoothstep(0.15, 0.45, plWide);
          float plRise = plRow * 0.95 + (plClod - 0.5) * 1.5 * plMid + (plLump - 0.5) * 1.6 * plFine;
          plHeight = plough * 0.05 * plRise;
          float plDry = texture2D(tMacro, wp * 0.0137 + 0.37).r * 0.6 + texture2D(tMacro, wp * 0.047 + 0.91).r * 0.4;
          plTone = mix(vec3(0.6, 0.53, 0.47), vec3(1.3, 1.24, 1.14), clamp(0.5 + 0.42 * plRise + 0.16 * plPass + (plDry - 0.5) * 1.3, 0.0, 1.0));
          plTone = mix(vec3(1.0), plTone, plough);
          // (bits of straw lie along the rows; from afar their mean)
          vec2 plLie = vec2(dot(wp, plDir) * 2.3, plAt * 7.0);
          plStraw = plough * mix(0.1, 0.55 * smoothstep(0.6, 0.72, texture2D(tMacro, plLie).r), plFine) * smoothstep(0.35, 0.6, plDry);
          // (seedlings and weeds in drifts, thickest in the furrows)
          float plGreen = smoothstep(0.56, 0.76, texture2D(tMacro, wp * 0.031 + 0.17).r) * smoothstep(0.5, 0.64, texture2D(tMacro, wp * 0.61 + 0.43).r * 0.4 + texture2D(tMacro, wp.yx * 0.143 + 0.19).r * 0.6 + 0.08 * plPass - 0.06 * plRow);
          float plMove = plough * w.y * 0.6 * plGreen;
          w.x = mix(w.x, 0.04, plough) + plMove;
          w.y = max(0.0, 1.0 - w.x - w.z - w.w);
        }
        // Levelled fill: pale trodden sand and gravel in patches, wheel tracks wandering across it two ways, damp hollows,
        // weeds where nothing drives.
        vec3 flTint = vec3(0.0);
        if (fill > 0.0) {
          float flBroad = texture2D(tMacro, wp * 0.0081 + 0.53).r;
          float flMid = texture2D(tMacro, wp * 0.034 + 0.29).r;
          float flSand = smoothstep(0.47, 0.6, flBroad * 0.65 + flMid * 0.35);
          float flGrey = smoothstep(0.48, 0.6, texture2D(tMacro, wp * 0.0121 + 0.11).r * 0.6 + flMid * 0.4) * (1.0 - flSand);
          flTint = mix(mix(vec3(0.29, 0.22, 0.13), vec3(0.5, 0.375, 0.2), flSand), vec3(0.17, 0.155, 0.13), flGrey);
          float flTrack = 0.0;
          for (int i = 0; i < 2; i++) {
            vec2 dir = i == 0 ? uPlough.xy : vec2(uPlough.x * 0.5 - uPlough.y * 0.866, uPlough.y * 0.5 + uPlough.x * 0.866);
            float al = dot(wp, dir);
            float ac = dot(wp, vec2(-dir.y, dir.x)) + 4.5 * sin(al * 0.045 + 1.3) + 1.6 * sin(al * 0.13);
            float lane = ac / 9.0;
            float own = fract(sin(floor(lane) * 12.9898 + float(i) * 4.1) * 43758.5453);
            float rut = abs(abs((fract(lane) - 0.5) * 9.0 + (own - 0.5) * 4.5) - 0.8);
            float wide = abs(dot(dpx, vec2(-dir.y, dir.x))) + abs(dot(dpy, vec2(-dir.y, dir.x)));
            float seen = 1.0 - smoothstep(0.4, 1.5, wide);
            flTrack = max(flTrack, (1.0 - smoothstep(0.1, 0.36 + wide, rut)) * step(0.3, own) * smoothstep(0.28, 0.46, flMid * 0.5 + own * 0.5) * seen);
          }
          float flHollow = smoothstep(0.6, 0.76, texture2D(tMacro, wp * 0.11 + 0.37).r);
          flTint *= (1.0 - 0.52 * flTrack) * (1.0 - 0.42 * flHollow) * (0.7 + 0.6 * texture2D(tMacro, wp * 0.41 + 0.67).r);
          float flGreen = smoothstep(0.46, 0.6, texture2D(tMacro, wp * 0.017 + 0.83).r) * smoothstep(0.47, 0.6, texture2D(tMacro, wp * 0.61 + 0.43).r * 0.4 + texture2D(tMacro, wp.yx * 0.143 + 0.19).r * 0.6) * (1.0 - flTrack);
          vec4 flW = vec4(0.75 * flGreen, 0.55 + 0.3 * flSand + 0.3 * flTrack, 0.0, 0.4 + 0.2 * flGrey);
          flW.yw *= 1.0 - flW.x;
          w = mix(w, flW / (flW.x + flW.y + flW.w), fill);
          plHeight -= fill * (0.06 * flTrack + 0.05 * flHollow);
        }
        w *= (1.0 - lit) * (1.0 - rub);
        crop *= (1.0 - lit) * (1.0 - rub);
        // Scans of the layers in use only (a = weight + height, -1 = unused; r = relief height).
        vec3 cGrass = vec3(0.0), cDirt = vec3(0.0), cRock = vec3(0.0), cGravel = vec3(0.0), cLit = vec3(0.0), cCrop = vec3(0.0), cRub = vec3(0.0);
        float aG = -1.0, aD = -1.0, aR = -1.0, aV = -1.0, aL = -1.0, aC = -1.0, aB = -1.0;
        // Relief height per layer: its scale at the scan's mean height (h.y = 1) unless sampled, so a layer crossing wCut
        // (sampled on one pixel, skipped on its neighbour) does not make the height jump: that jump made a row of dark
        // pixels along splat edges (the gravel at a bank top or a road side).
        float rG = 0.12, rD = 0.35, rR = 0.5, rV = 0.5, rL = 0.4, rC = 0.1, rB = 0.5;
        // The scans' own surface slopes (normal maps), near the camera only.
        vec2 sG = vec2(0.0), sD = vec2(0.0), sR = vec2(0.0), sV = vec2(0.0), sL = vec2(0.0), sC = vec2(0.0), sB = vec2(0.0);
        // The scans' roughness per layer (\`gRgh\` after its \`gVar\`).
        float kG = 0.96, kD = 0.96, kR = 0.96, kV = 0.96, kL = 0.96, kC = 0.96, kB = 0.96;
        vec2 h = vec2(1.0);
        // Second taps (tiling breakup, relief, fresh leaves) only within uDetail m (0 = never: medium / low quality).
        #ifdef TERRAIN_FAR
        float near = 0.0;
        #else
        float near = uDetail > 0.0 ? 1.0 - smoothstep(uDetail * 0.8, uDetail, length(vWPos - cameraPosition)) : 0.0;
        #endif
        // A layer can only show in the height blend if its weight is within ~0.5 of the strongest (heights are clamped to
        // 0.5..1.5): weaker ones are not sampled at all.
        float wCut = max(0.02, max(max(max(w.x, w.y), max(w.z, w.w)), max(max(lit, crop), rub)) - 0.5);
        if (w.x > wCut) {
          cGrass = gVar(uGroundLook.x, wp, 1.0 / uGroundLook.y, GM_GRASS, dpx, dpy, near, h);
          kG = gRgh;
          #ifndef TERRAIN_FAR
          if (near > 0.0) sG = gSlope(uGroundLook.x, wp, 1.0 / uGroundLook.y, dpx, dpy);
          #endif
          aG = w.x + HB_K * (h.x - 1.0);
          rG = 0.12 * mix(1.0, h.y, smoothstep(wCut, wCut + 0.15, w.x));
          // Recolour (0.09 = mean linear luminance of the grass scans).
          float grassLum = dot(cGrass, LUMA) / 0.09;
          // The tint sets the meadow's mean colour; each pixel keeps part of its own hue against the scans' mean (straw
          // stalks stay straw, green blades green, soil specks brown) instead of all turning one colour.
          vec3 own = clamp(cGrass / max(dot(cGrass, LUMA), 1e-4) / MEADOW_HUE, vec3(0.4), vec3(2.2));
          cGrass = mix(cGrass, uTintGrass * grassLum * mix(vec3(1.0), own, 0.6), uTintAmount);
          // The scan repeats every few metres: from 50 m out the tiling shows as a grid of squares on a hillside, so the
          // scan's own light and dark is faded to the mean level (the hue stays) and the mottle below carries the variety.
          float fflat = smoothstep(50.0, 160.0, length(vWPos - cameraPosition));
          float meanLum = mix(GM_GRASS, dot(uTintGrass, LUMA), uTintAmount);
          cGrass = mix(cGrass, cGrass / max(dot(cGrass, LUMA), 1e-4) * meanLum, fflat * 0.8 * uFarMottle);
          #ifndef TERRAIN_FAR
          // Clumps: a metre-scale drift between green and straw, and lighter tips over darker roots between them.
          float clump = texture2D(tMacro, wp * 0.43 + 0.13).r;
          float tuft = texture2D(tMacro, wp * 1.9 + 0.71).r;
          // Parallax relief of the blades (\`uPom\`, 15 - 120 m): a short steep march through a blade-height field, so the
          // turf shifts with the view (depth under the tips) instead of lying flat; roots darker, tips lighter.
          float popDepth = 0.0;
          float popAmt = 0.0;
          if (uPom > 0.0) {
            vec3 pvec = cameraPosition - vWPos;
            float pdist = length(pvec);
            float pfade = uPom * smoothstep(8.0, 15.0, pdist) * (1.0 - smoothstep(60.0, 120.0, pdist));
            if (pfade > 0.0) {
              vec2 pdir = -pvec.xz / max(pvec.y, 0.1 * pdist) * 0.14;
              float pd = 1.0;
              for (int i = 0; i < 4; i++) {
                float di = (float(i) + 0.5) * 0.25;
                vec2 pp = wp + pdir * di;
                float pb = smoothstep(0.3, 0.7, texture2D(tMacro, pp * 13.0 + 0.19).r * 0.6 + texture2D(tMacro, pp * 31.0 + 0.57).r * 0.4);
                if (di >= 1.0 - pb) { pd = di; break; }
              }
              tuft = mix(tuft, texture2D(tMacro, (wp + pdir * pd) * 1.9 + 0.71).r, pfade);
              popDepth = pd;
              popAmt = pfade;
            }
          }
          // (\`straw\`: more of the sward gone to straw, and a harder light and dark mottle from tuft to tuft)
          cGrass = mix(cGrass, dot(cGrass, LUMA) * vec3(1.6, 1.32, 0.62), smoothstep(0.52 - 0.14 * uStraw, 0.85, clump) * (0.4 + 0.35 * uStraw));
          cGrass *= 0.74 - 0.14 * uStraw + (0.52 + 0.3 * uStraw) * tuft;
          cGrass *= 1.0 + popAmt * (0.15 - 0.6 * popDepth);
          #endif
          vec3 cPatch = mix(cGrass * vec3(0.55, 0.8, 0.45), cGrass * vec3(1.35, 1.2, 0.6), smoothstep(0.38, 0.62, pv));
          cGrass = mix(cGrass, cPatch, uVariety);
          float gLum = dot(cGrass, LUMA);
          // Wet: deeper, more saturated green. Dry: pale golden straw (brighter, or it reads as bare dirt).
          vec3 cLush = cGrass * vec3(0.62, 1.0, 0.5);
          vec3 cStraw = gLum * vec3(1.9, 1.45, 0.62);
          cGrass = mix(cGrass, wet > 0.0 ? cLush : cStraw, wet > 0.0 ? min(1.0, wet * 1.15) : -wet * 0.55);
        }
        if (w.y > wCut) {
          cDirt = gVar(GY_SOIL, wp, GS_SOIL, GM_SOIL, dpx, dpy, near, h);
          kD = gRgh;
          #ifndef TERRAIN_FAR
          if (near > 0.0) sD = gSlope(GY_SOIL, wp, GS_SOIL, dpx, dpy);
          #endif
          cDirt *= mix(vec3(1.0), vec3(0.6, 0.52, 0.44), clamp(humus, 0.0, 1.0));
          cDirt = mix(cDirt * plTone, vec3(0.42, 0.33, 0.19), plStraw);
          cDirt = mix(cDirt, flTint * dot(cDirt, LUMA) / GM_SOIL, 0.85 * fill);
          aD = w.y + HB_K * (h.x - 1.0);
          rD = 0.35 * mix(1.0, h.y, smoothstep(wCut, wCut + 0.15, w.y));
        }
        if (w.z > wCut) {
          cRock = gVar(GY_ROCK, wp, GS_ROCK, GM_ROCK, dpx, dpy, near, h);
          kR = gRgh;
          #ifndef TERRAIN_FAR
          if (near > 0.0) sR = gSlope(GY_ROCK, wp, GS_ROCK, dpx, dpy);
          #endif
          aR = w.z + 0.05 + HB_K * (h.x - 1.0);
          rR = 0.5 * mix(1.0, h.y, smoothstep(wCut, wCut + 0.15, w.z));
        }
        if (w.w > wCut) {
          cGravel = gVar(GY_GRAVEL, wp, GS_GRAVEL, GM_GRAVEL, dpx, dpy, near, h);
          kV = gRgh;
          #ifndef TERRAIN_FAR
          if (near > 0.0) sV = gSlope(GY_GRAVEL, wp, GS_GRAVEL, dpx, dpy);
          #endif
          #ifndef TERRAIN_FAR
          // Close up the 512 px scan is magnified: a third tap at about a third of the size (the gravel road has it too, world/gravel-road.ts).
          float gNear = 1.0 - smoothstep(6.0, 20.0, length(vWPos - cameraPosition));
          if (gNear > 0.0) {
            mat2 R3 = mat2(0.6, 0.8, -0.8, 0.6);
            cGravel *= mix(1.0, clamp(dot(gTap(GY_GRAVEL, R3 * wp + 7.3, GS_GRAVEL * 3.1, R3 * dpx, R3 * dpy), LUMA) / GM_GRAVEL, 0.4, 2.2), 0.6 * gNear);
          }
          #endif
          cGravel = mix(cGravel, flTint * dot(cGravel, LUMA) / GM_GRAVEL, 0.7 * fill);
          aV = w.w + 0.1 + HB_K * (h.x - 1.0);
          rV = 0.5 * mix(1.0, h.y, smoothstep(wCut, wCut + 0.15, w.w));
        }
        if (lit > wCut) {
          // One scan per fragment (a second \`gVar\` doubled the shader's compile time): needles or leaf litter, dithered by a
          // fine noise where they mix, so a patch edge reads as needles strewn over the leaves.
          bool isN = needle > texture2D(tMacro, wp * 0.71 + 0.37).r;
          cLit = gVar(isN ? GY_NEEDLES : GY_LITTER, wp, isN ? GS_NEEDLES : GS_LITTER, isN ? GM_NEEDLES : GM_LITTER, dpx, dpy, near, h);
          kL = gRgh;
          #ifndef TERRAIN_FAR
          if (near > 0.0) sL = gSlope(isN ? GY_NEEDLES : GY_LITTER, wp, isN ? GS_NEEDLES : GS_LITTER, dpx, dpy);
          #endif
          // Fresh fallen leaves (autumn): golden, thickest near the trunks, in drifts further out (one tap, under crowns only;
          // none on a needle floor).
          if (uGroundLook.w > 0.01 && needle < 0.98) {
            vec3 cLeaf = gTap(GY_LEAVES, wp, GS_LEAVES, dpx, dpy) * vec3(1.3, 1.08, 0.62);
            float lp = uGroundLook.w * (1.0 - needle) * clamp(smoothstep(0.3, 0.6, texture2D(tMacro, wp * 0.06 + 0.77).r) + (cover - 0.55) * 1.6, 0.0, 1.0);
            cLit = mix(cLit, cLeaf, lp * 0.9);
          }
          aL = lit + 0.1 + HB_K * (h.x - 1.0);
          rL = 0.4 * mix(1.0, h.y, smoothstep(wCut, wCut + 0.15, lit));
        }
        if (crop > wCut) {
          float sl = dot(gVar(GY_STUBBLE, wp, GS_STUBBLE, GM_STUBBLE, dpx, dpy, near, h), LUMA) / 0.09;
          kC = gRgh;
          #ifndef TERRAIN_FAR
          if (near > 0.0) sC = gSlope(GY_STUBBLE, wp, GS_STUBBLE, dpx, dpy);
          #endif
          cCrop = uTintCrop * mix(0.8, 1.15, clamp(sl, 0.0, 2.0) * 0.5) * (0.85 + macro2 * 0.3);
          aC = crop + HB_K * (h.x - 1.0);
          rC = 0.1 * mix(1.0, h.y, smoothstep(wCut, wCut + 0.15, crop));
        }
        #ifndef TERRAIN_FAR
        if (rub > wCut) {
          // (broken stone: the chips stand out of the soil and litter round them)
          // (the depth's stone in its own colour, \`bare.colour\`, where it outweighs the baked rubble)
          vec3 rubTint = uStoneOwn > 0.5 ? mix(uRubbleTint, uStoneTint, clamp(stoneW / max(rub, 1e-4), 0.0, 1.0)) : uRubbleTint;
          cRub = gVar(GY_RUBBLE, wp, GS_RUBBLE, GM_RUBBLE, dpx, dpy, near, h) * rubTint;
          kB = gRgh;
          if (near > 0.0) sB = gSlope(GY_RUBBLE, wp, GS_RUBBLE, dpx, dpy);
          aB = rub + 0.08 + HB_K * (h.x - 1.0);
          rB = 0.5 * mix(1.0, h.y, smoothstep(wCut, wCut + 0.15, rub));
        }
        #endif
        // Height blend: a layer shows through where it stands higher than its neighbours (band HB_D).
        float ma = max(max(max(aG, aD), max(aR, aV)), max(max(aL, aC), aB));
        vec4 wb = vec4(
          aG > -0.5 ? max(aG - ma + HB_D, 0.0) : 0.0,
          aD > -0.5 ? max(aD - ma + HB_D, 0.0) : 0.0,
          aR > -0.5 ? max(aR - ma + HB_D, 0.0) : 0.0,
          aV > -0.5 ? max(aV - ma + HB_D, 0.0) : 0.0
        );
        float wbL = aL > -0.5 ? max(aL - ma + HB_D, 0.0) : 0.0;
        float wbC = aC > -0.5 ? max(aC - ma + HB_D, 0.0) : 0.0;
        float wbB = aB > -0.5 ? max(aB - ma + HB_D, 0.0) : 0.0;
        float wbSum = max(1e-4, wb.x + wb.y + wb.z + wb.w + wbL + wbC + wbB);
        wb /= wbSum;
        wbL /= wbSum;
        wbC /= wbSum;
        wbB /= wbSum;
        vec3 col = cGrass * wb.x + cDirt * wb.y + cRock * wb.z + cGravel * wb.w + cLit * wbL + cCrop * wbC + cRub * wbB;
        col *= mix(0.78, 1.16, macro);
        // From afar open ground is a patchwork, not one sheet: greener and browner patches (~50 m), drifts and mats in
        // them, on grass and soil, near and far tiles alike.
        float fp = smoothstep(60.0, 180.0, length(vWPos - cameraPosition)) * min(1.0, wb.x + wb.y) * uFarMottle * (1.0 - plough) * (1.0 - fill);
        if (fp > 0.0) {
          float pA = texture2D(tMacro, wp * 0.0047 + 0.47).r;
          float pB = texture2D(tMacro, wp * 0.021 + 0.19).r;
          float pC = texture2D(tMacro, wp * 0.083 + 0.83).r;
          float pLum = dot(col, LUMA);
          vec3 cFar = mix(col, pLum * vec3(0.9, 1.05, 0.75), (1.0 - smoothstep(0.36, 0.48, pA)) * 0.6);
          cFar = mix(cFar, pLum * vec3(1.06, 0.92, 0.72), smoothstep(0.54, 0.64, pA) * 0.6);
          // Straw-summer maps: flat open ground is farmland, long field parcels (110 x 38 m) - ploughed, green crop,
          // stubble or left as it is, one tone each.
          if (uStraw > 0.0) {
            vec2 q = vec2(0.79 * wp.x + 0.61 * wp.y, 0.79 * wp.y - 0.61 * wp.x) / vec2(110.0, 38.0);
            q.x += fract(floor(q.y) * 0.37);
            float r = fract(sin(dot(floor(q), vec2(12.9898, 78.233))) * 43758.5453);
            // (a parcel left as it is keeps the ground's own colour: its luminance alone would turn it grey)
            vec3 parcel = r < 0.26 ? pLum * vec3(0.92, 0.66, 0.46) : r < 0.44 ? pLum * vec3(0.76, 0.98, 0.56) : r < 0.68 ? pLum * vec3(1.3, 1.1, 0.64) : cFar;
            cFar = mix(cFar, parcel, smoothstep(0.96, 0.99, vUpY));
          }
          cFar *= 0.35 + 0.75 * pB + 0.55 * pC;
          col = mix(col, cFar, fp * 0.85);
        }
        // (ground depth: the hollows darker, the crowns a little lighter)
        float dSoft = dK > 0.0 ? w.x + 0.8 * lit + 0.5 * w.y : 0.0;
        col *= 1.0 + dK * dSoft * 0.8 * dCav;
        // Bank shade: the foot of a bank and a hollow hold damp, darker soil (the sky light is cut in \`aomap\` below).
        col *= 1.0 - 0.35 * bankAO;
        // Debug: the blended weights, grass green, dirt red, rock blue, gravel white, litter orange, crop yellow.
        if (uDebugSplat > 0.5) col = vec3(0.0, 0.6, 0.0) * wb.x + vec3(0.6, 0.05, 0.0) * wb.y + vec3(0.0, 0.1, 0.8) * wb.z + vec3(0.7) * wb.w + vec3(0.8, 0.3, 0.0) * wbL + vec3(0.8, 0.7, 0.0) * wbC + vec3(0.8, 0.0, 0.8) * wbB;
        ${SHADER_GRASS_SHADE}
        diffuseColor.rgb *= col;
        #ifndef TERRAIN_FAR
        // Height for the relief: the coarse scan tap per layer (smooth), by the splat weights (not the per-pixel height blend), rock / gravel bumpiest, grass nearly flat.
        // Centred on each layer's scale (rX - its default): the scales differ per layer, so their vertex-weighted sum is a slope
        // across every splat transition that changes with each triangle: a one-pixel line along the triangle edges (at the road side).
        vec2 terrainSlope = (sG * wb.x + sD * wb.y + sR * wb.z + sV * wb.w + sL * wbL + sC * wbC + sB * wbB) * near;
        // (the blades are their own relief)
        terrainSlope *= 1.0 - 0.8 * sgAmt;
        float terrainRough = kG * wb.x + kD * wb.y + kR * wb.z + kV * wb.w + kL * wbL + kC * wbC + kB * wbB;
        float terrainH = ((rG - 0.12) * w.x + (rD - 0.35) * w.y + (rR - 0.5) * w.z + (rV - 0.5) * w.w + (rL - 0.4) * lit + (rC - 0.1) * crop + (rB - 0.5) * rub) * 4.0;
        terrainH += dK * dSoft * dCav * 2.4 + plHeight;
        #endif
        `,
      );
  };
  mat.customProgramCacheKey = () =>
    far
      ? 'rally-terrain-far-v20'
      : holes
        ? 'rally-terrain-holes-v26'
        : 'rally-terrain-v26';
  gpuMaterial(mat, 'terrain', {
    far,
    holes,
    uniforms,
    gravelSharp: GRAVEL_SHARP,
    gravelSpec: GRAVEL_SPEC,
    reliefFade: RELIEF_FADE,
  });
  if (far) sharedFar = mat;
  else if (holes) sharedHoles = mat;
  else shared = mat;
  return mat;
}

/** Second scan taps (tiling breakup, fresh leaves) and relief within `metres` of the camera (0 = off: medium / low). */
export function setTerrainDetail(metres: number): void {
  getTerrainMaterial().userData.uniforms.uDetail.value = metres;
}

/** Terrain bump strength (0 = flat; low quality turns it off). */
export function setTerrainRelief(strength: number): void {
  getTerrainMaterial().userData.uniforms.uRelief.value = strength;
}

/** Grass scan, leaf litter under tree crowns and fallen-leaf patches per season (`GroundTint.litter` overrides the litter). */
const SEASON_LOOK: Record<
  Season,
  { grass: number; scan: number; litter: number; leaves: number }
> = {
  spring: {
    grass: GROUND_LAYER.grassSpring,
    scan: GROUND_SCAN.grassSpring,
    litter: 0.3,
    leaves: 0,
  },
  summer: {
    grass: GROUND_LAYER.grassSummer,
    scan: GROUND_SCAN.grassSummer,
    litter: 0.45,
    leaves: 0,
  },
  autumn: {
    grass: GROUND_LAYER.grassAutumn,
    scan: GROUND_SCAN.grassAutumn,
    litter: 1,
    leaves: 1,
  },
};

/** Per-map grass / crop recolour (EnvironmentDef.groundTint) and the season's scans; undefined = original colours. */
export function setGroundTint(
  tint: EnvironmentDef['groundTint'],
  season: Season = 'summer',
): void {
  const u = getTerrainMaterial().userData.uniforms;
  u.uTintGrass.value.set(tint?.grass ?? '#ffffff');
  u.uTintAmount.value = tint ? (tint.amount ?? 0.85) : 0;
  u.uTintCrop.value.set(tint?.crop ?? DEFAULT_CROP);
  u.uMoist.value = tint?.moisture ?? 1;
  u.uVariety.value = tint?.variety ?? 0;
  u.uFloorShade.value = tint?.shade ?? 0;
  u.uSheen.value = tint?.sheen ?? 1;
  u.uDepth.value = tint?.depth ?? 0;
  u.uStraw.value = tint?.straw ?? 0;
  u.uDepthOpen.value = tint?.depthOpen ?? 1;
  u.uDepthBare.value.set(tint?.bare?.soil ?? 0.12, tint?.bare?.stone ?? 0);
  const high = tint?.bare?.high;
  u.uStoneHigh.value.set(high?.from ?? 0, high?.to ?? 1, high?.stone ?? 0);
  // (the scan's mean brought to the stone's colour: limestone is far paler than the dark rubble scan)
  const stone = tint?.bare?.colour;
  u.uStoneOwn.value = stone ? 1 : 0;
  if (stone)
    (u.uStoneTint.value as Color)
      .set(stone)
      .multiplyScalar(1 / GROUND_MEAN.rubble);
  worldUniforms.wsCanopyAO.value = tint?.shade ?? 0;
  const look = SEASON_LOOK[season];
  u.uGroundLook.value.set(
    look.grass,
    look.scan,
    tint?.litter ?? look.litter,
    look.leaves,
  );
}

/** The furrows of the map's ploughed land (`landcover.fields.ploughed`), `angle` as the field strips'. */
export function setPlough(angle: number | undefined): void {
  getTerrainMaterial().userData.uniforms.uPlough.value.set(
    Math.cos(angle ?? 0),
    Math.sin(angle ?? 0),
    0.42,
    angle === undefined ? 0 : 1,
  );
}

/** The map's short shader grass (`MapDef.grassCover.turf`). */
export function setTurfLook(turf: TurfDef | undefined): void {
  const u = getTerrainMaterial().userData.uniforms;
  const { height = 0.2, cover = 1, tufts = 0, shade = 0, high } = turf ?? {};
  u.uTurf.value.set(height, cover, tufts, shade);
  if (high) u.uTurfHigh.value.set(high.from, high.to, high.height, high.cover);
  else u.uTurfHigh.value.set(1e6, 2e6, height, cover);
}

/** Strength of the baked bank shade (`TerrainDef.bankShade`; 0 = off) and the rubble's colour (`rubble.tint`). */
export function setBankShade(strength: number, rubbleTint = '#ffffff'): void {
  const u = getTerrainMaterial().userData.uniforms;
  u.uBankShade.value = strength;
  (u.uRubbleTint.value as Color).set(rubbleTint);
}

/** Map-wide ground moisture (world/ground-moisture.ts, `World.moisture`); null = neutral (slope + noise only). */
export function setGroundMoisture(m: GroundMoisture | null): void {
  const u = getTerrainMaterial().userData.uniforms;
  u.tMoist.value = m?.texture ?? NEUTRAL_MOISTURE;
  if (m) u.uMoistMap.value.set(m.map.x0, m.map.z0, m.map.invW, m.map.invD);
  else u.uMoistMap.value.set(0, 0, 1, 1);
}

/** Culvert ends the near terrain cuts open at once (the nearest to the focus). */
const CULVERT_HOLES = 8;
const holeEnds: { id: number; d: number }[] = [];

/**
 * The terrain's 1 m grid cannot step down from the bank to a culvert's apron, so the near terrain draws no ground
 * between the wing walls of the `CULVERT_HOLES` culvert ends nearest (`x`, `z`): from inside the headwall (the pipe
 * looks into concrete, not ground) to the wing tips, out to the walls' inner faces. Per end: (face x, z, axis out)
 * and (tip, half width at the face, flare, start behind the face).
 */
export function setCulvertHoles(
  sites: readonly CulvertSite[],
  x: number,
  z: number,
): void {
  const u = getTerrainMaterial().userData.uniforms as {
    uCulvertHole: { value: Vector4[] };
    uCulvertN: { value: number };
  };
  holeEnds.length = 0;
  sites.forEach((s, i) =>
    s.ends.forEach((_e, j) =>
      holeEnds.push({ id: i * 2 + j, d: Math.hypot(s.x - x, s.z - z) }),
    ),
  );
  holeEnds.sort((a, b) => a.d - b.d);
  const n = Math.min(CULVERT_HOLES, holeEnds.length);
  for (let k = 0; k < n; k++) {
    const id = holeEnds[k].id;
    const s = sites[id >> 1];
    const e = s.ends[id & 1];
    const ax = s.ax * e.side;
    const az = s.az * e.side;
    // Wing walls' inner faces (culvert-mesh.ts) plus 2 cm into them, so no seam shows.
    u.uCulvertHole.value[k * 2].set(s.x + ax * e.u, s.z + az * e.u, ax, az);
    u.uCulvertHole.value[k * 2 + 1].set(
      e.wing,
      e.half - 0.13,
      WING_FLARE,
      -WALL_T + 0.02,
    );
  }
  u.uCulvertN.value = n;
}
