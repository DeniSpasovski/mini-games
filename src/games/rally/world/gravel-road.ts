import {
  DataTexture,
  FloatType,
  Material,
  NearestFilter,
  RGBAFormat,
  type MeshStandardMaterialParameters,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import {
  GROUND_LAYER,
  GROUND_MEAN,
  GROUND_PBR,
  GROUND_SCAN,
} from '../engine/ground-textures';
import { getTexture } from '../engine/textures';
import { addWorldUniforms } from '../engine/world-shading';
import { HOLE_BIN_MAX, HOLE_ROW, type RoadRelief } from './v2/relief';
import type { GravelStone } from './v2/types';
import {
  GRAVEL_SHARP,
  GRAVEL_SPEC,
  RELIEF_FADE,
  getTerrainMaterial,
} from './terrain-material';

/**
 * The gravel road is the terrain's own gravel (`engine/ground-textures.ts`, the layer the verge beside it is made of),
 * laid in world space with the same second tap, brightness variation and relief rule as the terrain
 * (`world/terrain-material.ts`), so road and verge are one surface and no seam shows where they meet. What makes it a
 * road, on the road ribbon: two wheel tracks along the line cars drive (packed: the same stones pressed flat, lower
 * contrast, a little lower), the loose gravel the tyres push aside (a ridge between the tracks and a berm along each edge,
 * coarser), and an edge that thins out into the verge (dithered) instead of ending on a line. Near the camera the
 * scan's own normals and roughness (`GROUND_PBR`) as on the verge: the loose stones' tops catch a low sun, the packed
 * tracks are flatter and fully rough. Under tree crowns (GR_LITTER) the forest floor's own litter lies on it as on the
 * verge (`wsCanopyCover`, the season's litter, pine needles, autumn leaves): blown into the edges and the loose ridge,
 * thin across the rest, none in the wheel tracks the cars keep clear.
 * Texture u runs across the road (0 = right edge, 1 = left edge), v along it (`texLength` metres).
 */
/** A foot way's trodden tread: about half its width (half-width in u). */
const TREAD_HALF = 0.28;

/** A white 1 x 1 map: gives the material its map UVs (`vMapUv`); the shader overwrites the colour. */
const WHITE = new DataTexture(
  new Uint8Array([255, 255, 255, 255]),
  1,
  1,
  RGBAFormat,
);
WHITE.needsUpdate = true;

/** Constants of the gravel layer for the shader. */
export const GRAVEL_DEFINES = {
  RALLY_GROUND: 1,
  GR_LAYER: GROUND_LAYER.gravel.toFixed(1),
  GR_SCALE: (1 / GROUND_SCAN.gravel).toFixed(4),
  GR_MEAN: GROUND_MEAN.gravel.toFixed(4),
  /** Metres of road per texture v (road-mesh.ts `texLength('road')`). */
  GR_TEXLEN: '7.0',
  GR_SHARP: GRAVEL_SHARP.toFixed(2),
  GR_TREAD_W: (1 / TREAD_HALF).toFixed(3),
  GR_SOIL_LAYER: GROUND_LAYER.soil.toFixed(1),
  GR_SOIL_SCALE: (1 / GROUND_SCAN.soil).toFixed(4),
  GR_SOIL_MEAN: GROUND_MEAN.soil.toFixed(4),
  /** Packed wheel tracks: fines pressed flat over the stones, this much darker than the loose gravel. */
  GR_TRACK_TONE: '0.8',
  ...(GROUND_PBR ? { GR_PBR: 1 } : {}),
  RELIEF_FADE: RELIEF_FADE.toFixed(2),
  GRAVEL_SPEC: GRAVEL_SPEC.toFixed(2),
  // The terrain's floor litter (GR_LITTER: leaf litter, pine needles, fresh autumn leaves).
  GR_LIT_LAYER: GROUND_LAYER.litter.toFixed(1),
  GR_LIT_SCALE: (1 / GROUND_SCAN.litter).toFixed(4),
  GR_LIT_MEAN: GROUND_MEAN.litter.toFixed(4),
  GR_NDL_LAYER: GROUND_LAYER.needles.toFixed(1),
  GR_NDL_SCALE: (1 / GROUND_SCAN.needles).toFixed(4),
  GR_NDL_MEAN: GROUND_MEAN.needles.toFixed(4),
  GR_LEAF_LAYER: GROUND_LAYER.leaves.toFixed(1),
  GR_LEAF_SCALE: (1 / GROUND_SCAN.leaves).toFixed(4),
};

/**
 * The tyre tracks' per-track hashes (GR_TRACKS: ten tracks, three each): `fract( sin( i * a + b ) * c )`, which the
 * shader worked out per pixel, once here in the GPU's 32-bit steps (fused multiply-add; matches the compiled loop's
 * values to 4 decimals).
 */
const TYRE_HASH = Array.from({ length: 10 }, (_, i) => {
  const f = Math.fround;
  const h = (a: number, b: number, c: number): string => {
    const x = f(f(Math.sin(f(i * f(a) + f(b)))) * f(c));
    return (x - Math.floor(x)).toFixed(6);
  };
  return `vec3( ${h(12.9898, 1.3, 43758.5453)}, ${h(78.233, 4.1, 24634.6345)}, ${h(39.425, 7.7, 13758.937)} )`;
}).join(', ');

/** Parameters of a gravel road material (as matte as the terrain, which is 0.96). */
export function gravelBase(): MeshStandardMaterialParameters {
  return { map: WHITE, roughness: 0.96, metalness: 0 };
}

/**
 * Put the gravel on a program: call from `onBeforeCompile` after the material's own replacements. `fade` = the road
 * ribbon, whose edges thin out into the verge.
 */
export function gravelShader(
  shader: WebGLProgramParametersWithUniforms,
  fade: boolean,
  holes?: HoleUniforms,
): void {
  const terrain = getTerrainMaterial().userData.uniforms as Record<
    string,
    { value: unknown }
  >;
  addWorldUniforms(shader);
  Object.assign(shader.uniforms, {
    tGround: terrain.tGround,
    tGroundN: terrain.tGroundN,
    tMacro: { value: getTexture('macro') },
    uRelief: terrain.uRelief,
    uDetail: terrain.uDetail,
    uScanRelief: terrain.uScanRelief,
    // (the floor litter: the season's amount, the forest floor's ragged crown edges, the pine-needle share)
    uGroundLook: terrain.uGroundLook,
    uFloorShade: terrain.uFloorShade,
    tMoist: terrain.tMoist,
    uMoistMap: terrain.uMoistMap,
  });
  if (holes) Object.assign(shader.uniforms, holes);
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec2 vGWP;
      #ifdef GR_TRACKS
      attribute vec3 grX;
      varying vec3 vGrX;
      #endif`,
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vGWP = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;
      #ifdef GR_TRACKS
      vGrX = grX;
      #endif`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      uniform mediump sampler2DArray tGround;
      uniform mediump sampler2DArray tGroundN;
      uniform sampler2D tMacro;
      uniform float uRelief;
      uniform float uDetail;
      uniform float uScanRelief;
      #ifdef GR_LITTER
      uniform vec4 uGroundLook;
      uniform float uFloorShade;
      uniform sampler2D tMoist;
      uniform vec4 uMoistMap;
      #endif
      varying vec2 vGWP;
      #ifdef GR_TRACKS
      varying vec3 vGrX;
      // Per tyre track pair: three fixed hashes (TYRE_HASH).
      const vec3 GR_TYRE_H[ 10 ] = vec3[ 10 ]( ${TYRE_HASH} );
      #endif
      float grHash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      float grNoise( vec2 p ) {
        vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( grHash( i ), grHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( grHash( i + vec2( 0.0, 1.0 ) ), grHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
      }
      ${HOLES_GLSL}
      // One scan tap by explicit gradients: p world metres, s = 1 / scan size (as the terrain's gTap).
      vec4 grTap4( vec2 p, float s, vec2 dx, vec2 dy ) {
        return textureGrad( tGround, vec3( p * s, GR_LAYER ), dx * s * GR_SHARP, dy * s * GR_SHARP );
      }
      vec3 grTap( vec2 p, float s, vec2 dx, vec2 dy ) { return grTap4( p, s, dx, dy ).rgb; }
      // Bump from a screen-space height gradient (the terrain's terrainPerturb).
      vec3 grPerturb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
        vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) + vec3( 1e-9 ) );
        vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) + vec3( 1e-9 ) );
        vec3 R1 = cross( vSigmaY, surf_norm );
        vec3 R2 = cross( surf_norm, vSigmaX );
        float fDet = dot( vSigmaX, R1 ) * faceDirection;
        vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
        return normalize( abs( fDet ) * surf_norm - vGrad + surf_norm * 1e-6 );
      }`,
    )
    .replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      float grH = 0.0;
      float grRut = 0.0;
      // A hole here: depth (m), its slope along / across the road (m per m, + = deeper).
      vec3 grHole = vec3( 0.0 );
      float grHoleStone = 0.0;
      // The scan's roughness (colour alpha) and its normals' height steps along this pixel's screen x / y (GR_PBR).
      float grRgh = 0.96;
      vec2 grScanH = vec2( 0.0 );
      // Floor litter's cover on this pixel (GR_LITTER) and where it may lie (1 = edge / ridge, 0 = wheel track).
      float grLit = 0.0;
      float grLitM = 1.0;
      {
        vec2 wp = vGWP;
        vec2 dpx = dFdx( wp );
        vec2 dpy = dFdy( wp );
        // The terrain's gravel: the fine tap, and the blurred rotated one at about a third of the scale that breaks up
        // the tiling and is the relief height (the fine tap's derivatives are 2 x 2 pixel noise).
        vec4 a4 = grTap4( wp, GR_SCALE, dpx, dpy );
        vec3 a = a4.rgb;
        grRgh = a4.a;
        #ifdef GR_PBR
        // The scan's slope (dH/dx, dH/dz) from its normal map, within the relief distance only (the terrain's gSlope).
        if ( uDetail > 0.0 && length( vViewPosition ) < uDetail ) {
          vec2 n = textureGrad( tGroundN, vec3( wp * GR_SCALE, GR_LAYER ), dpx * GR_SCALE, dpy * GR_SCALE ).rg * 2.0 - 1.0;
          vec2 sl = - n / max( sqrt( max( 1.0 - dot( n, n ), 0.0 ) ), 0.35 );
          grScanH = vec2( dot( sl, dpx ), dot( sl, dpy ) ) * uScanRelief;
        }
        #endif
        mat2 R = mat2( 0.8, -0.6, 0.6, 0.8 );
        vec3 b = grTap( R * wp + 31.7, GR_SCALE * 0.31, R * dpx * 6.0, R * dpy * 6.0 );
        float hy = clamp( dot( b, vec3( 0.2126, 0.7152, 0.0722 ) ) / GR_MEAN, 0.0, 3.0 );
        a *= mix( 1.0, clamp( hy, 0.45, 2.0 ), 0.55 );
        // Close up the 512 px scan is magnified: a third tap at about a third of the size (the terrain's gravel has it too).
        float near = 1.0 - smoothstep( 6.0, 20.0, length( vViewPosition ) );
        if ( near > 0.0 ) {
          mat2 R3 = mat2( 0.6, 0.8, -0.8, 0.6 );
          a *= mix( 1.0, clamp( dot( grTap( R3 * wp + 7.3, GR_SCALE * 3.1, R3 * dpx, R3 * dpy ), vec3( 0.2126, 0.7152, 0.0722 ) ) / GR_MEAN, 0.4, 2.2 ), 0.6 * near );
        }
        // A foot way (u + 2, world/road-mesh.ts) is worn earth with one trodden tread down its middle, no wheel tracks.
        float foot = step( 1.5, vMapUv.x );
        float u = vMapUv.x - 2.0 * foot;
        float rut = 0.0;
        float loose = 0.0;
        float grRoot = 0.0;
        if ( foot > 0.5 ) {
          float tread = 1.0 - abs( u - 0.5 + 0.12 * ( grNoise( vec2( vMapUv.y * 9.0, 3.0 ) ) - 0.5 ) ) * GR_TREAD_W;
          rut = pow( max( tread, 0.0 ), 0.7 );
          // (litter off the trodden tread)
          grLitM = 1.0 - 0.9 * smoothstep( 0.1, 0.6, rut );
          // A foot way is worn earth, not a road: soil all across, packed (the blurred tap), darker and warmer down the
          // tread, the gravel's stones only in patches off it, and now and then a root across the tread (one per 1.7 m
          // cell at most, slanted, its ends hidden in the verge).
          vec3 soil = textureGrad( tGround, vec3( wp * GR_SOIL_SCALE, GR_SOIL_LAYER ), dpx * GR_SOIL_SCALE, dpy * GR_SOIL_SCALE ).rgb;
          vec3 packed = textureGrad( tGround, vec3( wp * GR_SOIL_SCALE, GR_SOIL_LAYER ), dpx * GR_SOIL_SCALE * 6.0, dpy * GR_SOIL_SCALE * 6.0 ).rgb;
          float t = smoothstep( 0.0, 0.8, rut );
          vec3 earth = mix( soil, mix( soil, packed, 0.6 ) * vec3( 0.86, 0.8, 0.74 ), t ) * vec3( 1.0, 0.92, 0.8 ) * ( GR_MEAN / GR_SOIL_MEAN ) * mix( 0.68, 0.52, t );
          float stones = smoothstep( 0.66, 0.84, 0.7 * grNoise( wp / 0.4 + 9.0 ) + 0.3 * grNoise( wp / 0.12 + 2.0 ) ) * ( 1.0 - 0.8 * t );
          a = mix( earth, a, stones );
          // Worn earth: soil's matte and flat, the stones keep their own.
          grRgh = mix( 0.93, grRgh, stones );
          grScanH *= stones;
          float s = vMapUv.y * 7.0;
          float cell = floor( s / 1.7 );
          float h1 = grHash( vec2( cell, 5.1 ) );
          float h2 = grHash( vec2( cell, 8.3 ) );
          float h3 = grHash( vec2( cell, 2.7 ) );
          float line = ( cell + 0.25 + 0.5 * h2 ) * 1.7 + ( u - 0.5 ) * ( h3 - 0.5 ) * 1.4 + 0.05 * ( grNoise( vec2( u * 9.0, cell ) ) - 0.5 );
          float span = step( 0.55, h1 ) * ( 1.0 - smoothstep( 0.3 + 0.15 * h3, 0.42 + 0.15 * h3, abs( u - 0.5 - 0.2 * ( h2 - 0.5 ) ) ) );
          grRoot = ( 1.0 - smoothstep( 0.02, 0.05 + 0.02 * h3, abs( s - line ) ) ) * span;
          a = mix( a, vec3( 0.045, 0.034, 0.025 ) * ( 0.8 + 0.4 * grNoise( vec2( u * 30.0, s * 3.0 ) ) ), grRoot );
        }
        #ifdef GR_TRACKS
        if ( foot < 0.5 ) {
          // Wheel tracks, in metres from the line cars drive (vGrX.x, + left; road-mesh.ts drivenLine): ~1.55 m apart. No
          // two drivers hold the same line, so each track is many passes of 0.2 m tyres spread ~0.6 - 0.9 m wide, and the
          // line wanders, more in bends. Fainter tracks of wider vehicles (vans, course cars) ~1.9 m apart.
          float along = vMapUv.y * GR_TEXLEN;
          // vGrX.z = how far the line cuts into the bend (m, + left): 0 on a straight.
          float bend = clamp( abs( vGrX.z ) / 1.2, 0.0, 1.0 );
          float x = vGrX.x + ( 0.36 + 0.3 * bend ) * ( grNoise( vec2( along / 27.0, 3.1 ) ) - 0.5 ) + 0.12 * ( grNoise( vec2( along / 5.3, 8.3 ) ) - 0.5 );
          float hsp = 0.775 + 0.08 * ( grNoise( vec2( along / 37.0, 1.7 ) ) - 0.5 );
          float w = 0.24 + 0.08 * grNoise( vec2( along / 11.0, 5.5 ) );
          float prof = 1.0 - smoothstep( w * 0.25, w * 1.6, min( abs( x - hsp ), abs( x + hsp ) ) );
          prof = max( prof, 0.4 * ( 1.0 - smoothstep( w * 0.3, w * 1.8, abs( abs( x + 0.1 ) - 0.95 ) ) ) );
          // In a bend the average line gives way to the cars' own tracks (below), over a faint tint of where most of them
          // run: three broad arcs from tighter than the average line to out wide, each fading in and out.
          float outM = 0.0;
          prof *= 1.0 - 0.8 * bend;
          if ( bend > 0.0 ) {
            for ( int i = 0; i < 3; i++ ) {
              float fi = float( i );
              float k = -0.35 + 0.6 * fi + 0.3 * ( grNoise( vec2( along / ( 19.0 + 7.0 * fi ), 4.1 + fi * 3.3 ) ) - 0.5 );
              float xi = x + vGrX.z * k + 0.25 * ( grNoise( vec2( along / ( 8.0 + 3.0 * fi ), 7.7 + fi ) ) - 0.5 );
              float wi = w * ( 0.8 + 0.2 * fi );
              float si = bend * ( 0.32 - 0.05 * fi ) * smoothstep( 0.3, 0.65, grNoise( vec2( along / ( 23.0 + 5.0 * fi ), 9.1 + fi * 2.0 ) ) );
              prof = max( prof, si * ( 1.0 - smoothstep( wi * 0.2, wi * 1.6, min( abs( xi - hsp ), abs( xi + hsp ) ) ) ) );
            }
            // On the outer edge of the bend (lat = x + line has the opposite sign to the cut): the slides throw gravel there.
            outM = ( vGrX.x + vGrX.z ) * vGrX.z < 0.0 ? bend : 0.0;
          }
          // Patchy along the road (stones kicked back in, some stretches worn harder).
          prof *= ( 0.75 + 0.25 * grNoise( vec2( along / 2.3, x * 1.3 + 2.0 ) ) ) * ( 0.8 + 0.2 * grNoise( vec2( along / 17.0, x * 0.4 + 6.0 ) ) );
          // Every car's own tracks: ten tyre-width pairs (~0.2 m, ~1.5 m apart), each on its own line that drifts
          // across the others, coming and going along the road. On a straight they keep close to the line; in a bend they
          // spread over the road, more towards the outside (late turn-ins, running wide), and a sliding car's rear tyres run
          // outside its fronts (four tracks). Thinner than a pixel far away, so they fade out beyond ~40 m.
          float camD = length( vViewPosition );
          float tyreFar = 1.0 - smoothstep( 25.0, 55.0, camD );
          float tyres = 0.0;
          if ( tyreFar > 0.0 ) {
            float outS = vGrX.z == 0.0 ? 1.0 : -sign( vGrX.z );
            float spread = 0.25 + 2.0 * bend;
            for ( int i = 0; i < 10; i++ ) {
              float fi = float( i );
              float h1 = GR_TYRE_H[ i ].x;
              float h2 = GR_TYRE_H[ i ].y;
              float h3 = GR_TYRE_H[ i ].z;
              float off = outS * spread * ( mix( -0.45, 1.0, h1 ) + 0.5 * ( grNoise( vec2( along / ( 7.0 + 9.0 * h2 ), fi * 3.7 + 0.5 ) ) - 0.5 ) );
              float xi = x - off;
              float hp = 0.72 + 0.08 * h3;
              float tw = 0.07 + 0.04 * h2;
              float t = 1.0 - smoothstep( tw * 0.7, tw * 1.15, min( abs( xi - hp ), abs( xi + hp ) ) );
              // Sliding (some cars, in bends): the rear pair out towards the outside of the bend.
              float yawOff = outS * bend * step( 0.55, h3 ) * ( 0.25 + 0.45 * h1 );
              float xr = xi - yawOff;
              t = max( t, step( 0.001, abs( yawOff ) ) * 0.85 * ( 1.0 - smoothstep( tw * 0.7, tw * 1.3, min( abs( xr - hp ), abs( xr + hp ) ) ) ) );
              float on = smoothstep( 0.5, 0.62, grNoise( vec2( along / ( 5.0 + 10.0 * h3 ), fi * 5.1 + 1.3 ) ) );
              tyres = 1.0 - ( 1.0 - tyres ) * ( 1.0 - t * on * ( 0.5 + 0.3 * h2 ) );
            }
            tyres *= tyreFar * ( 0.5 + 0.5 * bend );
          }
          // Height blended stone by stone: the loose stones (bright = high in the fine tap) stay on a track's edge, and the
          // biggest ones lie in the track too, so it ends in stones, not on a soft line.
          float hs = dot( a, vec3( 0.2126, 0.7152, 0.0722 ) ) / GR_MEAN;
          rut = clamp( ( prof - 0.2 ) * 2.2 - 0.9 * ( hs - 1.0 ), 0.0, 1.0 ) * smoothstep( 0.2, 0.35, prof );
          // The cars' own tracks are graded, not thresholded: one track is a light print, where several cross it is packed.
          rut = max( rut, clamp( tyres - 0.35 * ( hs - 1.0 ), 0.0, 1.0 ) * smoothstep( 0.05, 0.2, tyres ) );
          rut *= 1.0 - 0.7 * smoothstep( 1.25, 1.7, hs );
          // Packed: the stones pressed flat under a skin of fines, darker (GR_TRACK_TONE), a little flatter (relief below); a third
          // of the fine grain stays, with faint tyre streaks along it.
          float streak = grNoise( vec2( x * 28.0, along / 9.0 ) ) - 0.5;
          float bl = max( dot( b, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-4 );
          vec3 packed = b * GR_TRACK_TONE * mix( 1.0, clamp( hs * GR_MEAN / bl, 0.5, 1.6 ), 0.35 );
          a = mix( a, packed, rut ) * ( 1.0 + 0.1 * streak * rut );
          // Pressed flat: the stones' own relief mostly gone in the tracks.
          grScanH *= 1.0 - 0.7 * rut;
          // Loose gravel the tyres push aside: a low ridge between the tracks and a berm along each edge (vGrX.y = metres
          // to the edge), coarser and a touch lighter (drier) than the road, broken up along it.
          float ridge = 1.0 - smoothstep( 0.18, 0.5, abs( x ) );
          // On the outside of a bend the bank is wider: the gravel the slides throw out.
          float berm = 1.0 - smoothstep( 0.1, 0.55 + 1.4 * outM, vGrX.y );
          loose = max( ridge * ( 0.55 + 0.45 * grNoise( vec2( along / 6.0, 4.4 ) ) ), berm ) * ( 1.0 - rut );
          a *= mix( 1.0, clamp( hs, 0.5, 1.9 ), 0.35 * loose ) * ( 1.0 + 0.06 * loose );
          // Where fallen litter stays: blown into a band along each edge (~1 m) and onto the loose ridge, thin across the
          // rest; the tyres sweep the tracks clear, a single car's print too.
          grLitM = max( max( 1.0 - smoothstep( 0.25, 1.6, vGrX.y ), 0.3 * ( 1.0 - smoothstep( 0.05, 0.7, abs( x ) ) ) * smoothstep( 0.3, 0.75, grNoise( vec2( along / 3.5, 7.0 ) ) ) ), 0.25 ) * ( 1.0 - smoothstep( 0.05, 0.45, rut ) );
          // Wet (engine/world-shading.ts wsWet.x): water stands in the packed tracks (darker, glossier: roughness below) and
          // drains out of the loose stones first.
          a *= 1.0 - 0.15 * wsWet.x * rut + 0.05 * wsWet.x * loose;
          grRut = rut;
        }
        #endif
        #ifdef GR_HOLES
        // A hole (relief.ts, the physics' own): its floor of washed-in fines, darker and finer than the road round it.
        grHole = grHoleAt( vMapUv.y * GR_TEXLEN * uHoleK, vGrX.x + vGrX.z );
        float grIn = smoothstep( 0.0, 0.02, grHole.x );
        // (silt and fines settle in the floor: darker, browner, finer, with a few loose stones lying in it; the stones the
        // tyres throw out lie round the rim; the ground just round it stays damp and darker)
        float grStone = grIn * smoothstep( 0.64, 0.74, grNoise( vGWP * 9.0 + 3.0 ) ) * ( 0.6 + 0.4 * grNoise( vGWP * 2.3 ) );
        grHoleStone = grStone;
        diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.7, 0.66, 0.6 ), grIn ) * ( 1.0 + 0.5 * grStone ) * ( 1.0 + 0.14 * grHoleRim * ( 1.0 - grIn ) ) * ( 1.0 - 0.1 * grHoleNear * ( 1.0 - grIn ) );
        grScanH *= 1.0 - 0.6 * grIn * ( 1.0 - grStone );
        #endif
        #ifdef GR_GREY
        // (a map's own crushed stone: greyer / paler / warmer than the scan, NetworkDef.surveyed.stone, and by stretch:
        // bleached in the sun, red-brown where another quarry's stone was spread, grHoleAt's grStretch)
        a = mix( a, vec3( dot( a, vec3( 0.2126, 0.7152, 0.0722 ) ) ), GR_GREY ) * GR_BRIGHT * GR_TINT;
        a *= ( 1.0 + grStretch.x ) * ( vec3( 1.0 ) + grStretch.y * vec3( 0.16, -0.02, -0.2 ) );
        #endif
        #ifdef GR_LITTER
        // Floor litter under the crowns: the terrain's own (world/terrain-material.ts), the same cover, season amount and
        // needle share, so it runs on from the verge; masked to the edges and the ridge (grLitM), not in a hole's floor.
        if ( uGroundLook.z > 0.0 ) {
          float cover = wsCanopyCover( wp );
          float floorCover = uFloorShade > 0.0 ? wsFloorCover( wp ) : cover;
          float m2 = texture2D( tMacro, wp * 0.027 + 0.37 ).r;
          float mg = texture2D( tMoist, ( wp - uMoistMap.xy ) * uMoistMap.zw ).g;
          float needle = mg > 0.0 ? smoothstep( 0.3, 0.7, mg + ( m2 - 0.5 ) * 0.6 ) : 0.0;
          float lit = clamp( ( floorCover - 0.08 ) / 0.45 + ( m2 - 0.5 ) * 0.9, 0.0, 1.0 ) * mix( uGroundLook.z, 0.85, needle );
          // (in drifts along the road, a few metres long, ragged leaf by leaf)
          lit *= grLitM * ( 0.3 + 0.9 * grNoise( wp / 1.8 + 41.0 ) + 0.35 * ( grNoise( wp / 0.35 + 13.0 ) - 0.5 ) );
          #ifdef GR_HOLES
          lit *= 1.0 - smoothstep( 0.0, 0.02, grHole.x );
          #endif
          if ( lit > 0.02 ) {
            // One scan: needles or leaf litter, dithered where they mix (the terrain's rule).
            bool isN = needle > texture2D( tMacro, wp * 0.71 + 0.37 ).r;
            float ls = isN ? GR_NDL_SCALE : GR_LIT_SCALE;
            vec4 l4 = textureGrad( tGround, vec3( wp * ls, isN ? GR_NDL_LAYER : GR_LIT_LAYER ), dpx * ls, dpy * ls );
            vec3 cl = l4.rgb;
            float hl = dot( cl, vec3( 0.2126, 0.7152, 0.0722 ) ) / ( isN ? GR_NDL_MEAN : GR_LIT_MEAN );
            // Fresh fallen leaves (autumn): golden, in drifts, thickest under the crowns (the terrain's).
            if ( uGroundLook.w > 0.01 && needle < 0.98 ) {
              vec3 cLeaf = textureGrad( tGround, vec3( wp * GR_LEAF_SCALE, GR_LEAF_LAYER ), dpx * GR_LEAF_SCALE, dpy * GR_LEAF_SCALE ).rgb * vec3( 1.3, 1.08, 0.62 );
              float lp = uGroundLook.w * ( 1.0 - needle ) * clamp( smoothstep( 0.3, 0.6, texture2D( tMacro, wp * 0.06 + 0.77 ).r ) + ( cover - 0.55 ) * 1.6, 0.0, 1.0 );
              cl = mix( cl, cLeaf, lp * 0.9 );
            }
            // Leaf by leaf between the stones: \`lit\` is the share of the ground covered; the scan's own leaves (bright) and the
            // gaps between the big stones (dark in the gravel's fine tap) go first, a thin cover leaves the stones bare.
            float hsA = dot( a4.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) / GR_MEAN;
            float lt = 0.5 - 0.35 * ( hl - 1.0 ) + 0.3 * ( hsA - 1.0 ) + 0.3 * ( grNoise( wp / 0.09 + 3.0 ) - 0.5 );
            grLit = smoothstep( lt - 0.1, lt + 0.1, 1.6 * lit );
            a = mix( a, cl, grLit );
            grRgh = mix( grRgh, l4.a, grLit );
            grScanH *= 1.0 - 0.7 * grLit;
          }
        }
        #endif
        // Same brightness variation as the terrain's ground.
        float macro = texture2D( tMacro, wp * 0.0031 ).r;
        diffuseColor.rgb *= a * mix( 0.78, 1.16, macro );
        // Relief height as the terrain's gravel (scale 0.5 around the mean, x 4), flatter in the ruts.
        grH = 2.0 * ( hy - 1.0 ) * ( 1.0 - 0.2 * rut ) * ( 1.0 + 0.8 * loose );
        // The tracks sit a little lower (packed): their edges catch the light.
        grH -= 0.2 * rut;
        // Lumps and dips of the road bed (about 1.3 m and 0.45 m across; the car's own bumps are the same order in
        // physics/vehicle.ts surfaceBump), lit by the normal and a little darker in the dips.
        float lump = 1.6 * ( grNoise( wp / 1.3 + 17.0 ) - 0.5 ) + 1.0 * ( grNoise( wp / 0.45 + 5.0 ) - 0.5 );
        grH += lump * ( 1.0 - 0.5 * rut ) + 2.5 * grRoot;
        // (the litter lies flat over the stones)
        grH *= 1.0 - 0.6 * grLit;
        #ifdef GR_HOLES
        // (the rim's loose stones stand proud; the floor is smooth silt)
        grH = grH * ( 1.0 - 0.6 * smoothstep( 0.0, 0.02, grHole.x ) ) + 1.2 * grHoleRim * ( 1.0 - smoothstep( 0.0, 0.02, grHole.x ) ) + 1.6 * grHoleStone;
        #endif
        diffuseColor.rgb *= 1.0 + 0.07 * lump;
        ${
          fade
            ? `// Edge: from the road's edge (u 0.02 / 0.98) the stones thin out into the verge, ragged at 0.3 m / 1.5 m (a foot
        // way's over a third of its width: worn into the grass, no edge line).
        float edge = min( u, 1.0 - u );
        float rag = 0.6 * grNoise( vec2( u * 6.0, vMapUv.y * 7.0 ) / 1.5 + 11.0 ) + 0.4 * grNoise( vec2( u * 6.0, vMapUv.y * 7.0 ) / 0.3 + 3.0 );
        float grA = smoothstep( 0.0, 1.0, ( edge - 0.012 ) / ( 0.075 + 0.25 * foot ) + ( 0.55 + 0.4 * foot ) * ( rag - 0.5 ) );
        // Dithered (interleaved gradient noise) instead of blended: the ribbon stays opaque, so it is drawn first and the
        // terrain under it is never shaded; where a pixel is dropped the terrain's own gravel shows, the same stones.
        if ( grA < fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) ) discard;`
            : ''
        }
      }`,
    )
    .replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      #ifdef GR_PBR
      // The loose stones' own roughness near the camera (the terrain's fade): beyond it the flat value.
      roughnessFactor = mix( roughnessFactor, grRgh, uDetail > 0.0 ? 1.0 - smoothstep( uDetail * RELIEF_FADE, uDetail, length( vViewPosition ) ) : 0.0 );
      #endif
      // Dry, the packed fines are as matte as the loose stones (fully rough, no sheen against a low sun); wet, glossier.
      roughnessFactor = mix( roughnessFactor, 1.0, grRut ) - 0.6 * wsWet.x * grRut;`,
    )
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      {
        // No branch: screen-space derivatives are undefined in non-uniform control flow (0 relief = same normal).
        float grFade = uDetail > 0.0 ? uRelief * ( 1.0 - smoothstep( uDetail * RELIEF_FADE, uDetail, length( vViewPosition ) ) ) : 0.0;
        #ifdef GR_RELIEF
        grFade *= GR_RELIEF;
        #endif
        normal = grPerturb( - vViewPosition, normal, ( vec2( dFdx( grH ), dFdy( grH ) ) + grScanH ) * grFade, faceDirection );
        #ifdef GR_HOLES
        // The hole's wall at full resolution (the mesh rows are half a metre apart): its slope from road (s, t) to world
        // x / z by the screen derivatives (d(s, t) / d(x, z) = Mst * inverse( Mxz )).
        {
          vec2 grSt = vec2( vMapUv.y * GR_TEXLEN * uHoleK, vGrX.x + vGrX.z );
          mat2 Mst = mat2( dFdx( grSt ), dFdy( grSt ) );
          mat2 Mxz = mat2( dFdx( vGWP ), dFdy( vGWP ) );
          float det = determinant( Mxz );
          if ( grHole.x > 0.0 && abs( det ) > 1e-8 ) {
            vec2 g = transpose( Mst * inverse( Mxz ) ) * grHole.yz;
            float near = 1.0 - smoothstep( 40.0, 80.0, length( vViewPosition ) );
            // (the water's flat top covers it: grHoleWater)
            normal = normalize( normal + ( viewMatrix * vec4( g.x, 0.0, g.y, 0.0 ) ).xyz * near );
          }
        }
        #endif
        #ifdef GR_PBR
        // Mean kept: the relief shades by its slope, not darker on average than the flat road past the fade (the terrain's rule).
        diffuseColor.rgb /= max( dot( normal, nonPerturbedNormal ), 0.6 );
        #endif
      }`,
    )
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      #ifdef GR_PBR
      // Dry gravel's sheen (see GRAVEL_SPEC); wet, the full reflection.
      reflectedLight.directSpecular *= mix( GRAVEL_SPEC, 1.0, clamp( wsWet.x, 0.0, 1.0 ) );
      reflectedLight.indirectSpecular *= mix( GRAVEL_SPEC, 1.0, clamp( wsWet.x, 0.0, 1.0 ) );
      #endif`,
    );
}

/**
 * A gravel road ribbon material: opaque with a dithered edge (it lies 2 cm over the terrain it blends into; the mesh is
 * drawn before the terrain so the terrain under it fails the depth test and is not shaded twice).
 */
export function setupGravelRibbon(
  m: Material & { defines?: object },
  relief?: {
    r: RoadRelief;
    k: number;
    stone?: GravelStone;
  },
): void {
  const holes =
    relief && holeUniforms(relief.r, relief.k, relief.stone?.stretches);
  const st = relief?.stone;
  m.defines = {
    ...(m.defines ?? {}),
    ...GRAVEL_DEFINES,
    GR_TRACKS: 1,
    GR_LITTER: 1,
    ...(relief ? { GR_HOLES: 1, GR_HOLE_N: relief.r.n } : {}),
    ...(st
      ? {
          GR_GREY: st.grey.toFixed(3),
          GR_BRIGHT: st.bright.toFixed(3),
          GR_TINT: `vec3(${(st.tint ?? [1, 1, 1]).map((v) => v.toFixed(3)).join(', ')})`,
          GR_RELIEF: (st.relief ?? 1).toFixed(3),
          ...(st.fine
            ? { GR_SCALE: (st.fine / GROUND_SCAN.gravel).toFixed(4) }
            : {}),
          ...(st.tracks ? { GR_TRACK_TONE: st.tracks.toFixed(3) } : {}),
        }
      : {}),
  };
  // (no holes: the very same patch as before, so the released maps' road materials stay as they were)
  m.onBeforeCompile = holes
    ? (shader: WebGLProgramParametersWithUniforms) =>
        gravelShader(shader, true, holes)
    : (shader: WebGLProgramParametersWithUniforms) =>
        gravelShader(shader, true);
  m.customProgramCacheKey = () =>
    relief ? 'gravel-road-ribbon-holes-lit' : 'gravel-road-ribbon-lit';
  m.needsUpdate = true;
}

/** The surveyed stage's holes (relief.ts `gpuHoles`) for GR_HOLES. */
export interface HoleUniforms {
  tHoleRec: { value: DataTexture };
  tHoleBin: { value: DataTexture };
  /** Survey stations per metre of the ribbon's v (Way.relief.k). */
  uHoleK: { value: number };
}

function holeUniforms(
  r: RoadRelief,
  k: number,
  stretches?: [number, number, number, number][],
): HoleUniforms {
  const g = r.gpuHoles(stretches);
  const tex = (data: Float32Array, rows: number) => {
    const t = new DataTexture(data, HOLE_ROW, rows, RGBAFormat, FloatType);
    t.minFilter = t.magFilter = NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  };
  return {
    tHoleRec: { value: tex(g.rec, g.recRows) },
    tHoleBin: { value: tex(g.bin, g.binRows) },
    uHoleK: { value: k },
  };
}

/**
 * GR_HOLES: the surveyed stage's potholes and low spots per pixel, the same shapes as relief.ts `dips` (visual): a
 * pothole is a flat floor with a steep worn wall, a low spot a cosine dish. `grHoleAt( st, t )` = vec3( depth, slope
 * along, slope across ); `grHoleWater( wet )` = the puddle cover / deep / damp rim (world-shading.ts `wsPuddle`'s
 * shape) of the water standing in it, `holeGap` below the road.
 */
const HOLES_GLSL = /* glsl */ `
#ifdef GR_HOLES
uniform highp sampler2D tHoleRec;
uniform highp sampler2D tHoleBin;
uniform float uHoleK;
vec4 grHoleTex( highp sampler2D t, int i ) { return texelFetch( t, ivec2( i % ${HOLE_ROW}, i / ${HOLE_ROW} ), 0 ); }
// The loose stones thrown out of the holes round their rims (0..1), and the damp, darker ground just round a pothole
// (0..1), set by grHoleAt.
float grHoleRim = 0.0;
float grHoleNear = 0.0;
// The stone's brightness and warmth on this metre (GravelStone.stretches), set by grHoleAt.
vec2 grStretch = vec2( 0.0 );
vec3 grHoleAt( float st, float tt ) {
  float rim = 0.0;
  int m = int( floor( st ) );
  if ( m < 0 || m >= GR_HOLE_N ) return vec3( 0.0 );
  vec4 b = grHoleTex( tHoleBin, m );
  grStretch = b.zw;
  int k0 = int( b.x );
  int cnt = int( b.y );
  vec3 best = vec3( 0.0 );
  for ( int j = 0; j < ${HOLE_BIN_MAX}; j++ ) {
    if ( j >= cnt ) break;
    vec4 p = grHoleTex( tHoleRec, ( k0 + j ) * 2 );
    vec4 q = grHoleTex( tHoleRec, ( k0 + j ) * 2 + 1 );
    float ds = st - p.x;
    float dt = tt - p.y;
    float a = ( ds * q.x + dt * q.y ) / p.z;
    float c = ( dt * q.x - ds * q.y ) / p.w;
    float r = sqrt( a * a + c * c );
    // (visual only, cm: the tyres do not feel it) a ragged outline - lobes the size of the hole, then broken stone by
    // stone -, a rim of thrown-out stones that is heavy on one side and gone on another, a floor of uneven depth
    float lob = 0.0;
    if ( q.w < 0.5 ) {
      vec2 hn = vec2( a, c );
      lob = grNoise( hn * 1.4 + p.xy * 3.7 );
      r *= 1.0 + 0.42 * ( lob - 0.5 ) + 0.14 * ( grNoise( vec2( ds, dt ) * 7.0 + p.yx ) - 0.5 ) + 0.05 * ( grNoise( vec2( ds, dt ) * 22.0 + p.xy ) - 0.5 );
      if ( r < 1.9 ) grHoleNear = max( grHoleNear, smoothstep( 1.9, 1.0, r ) );
      float broken = smoothstep( 0.3, 0.7, grNoise( hn * 2.1 + p.yx * 5.3 + 4.0 ) );
      if ( r < 1.4 ) rim = max( rim, broken * smoothstep( 1.4, 1.05, r ) * smoothstep( 0.9, 1.02, r ) );
    }
    if ( r >= 1.0 ) continue;
    float d;
    float dr;
    if ( q.w < 0.5 ) {
      float x = clamp( ( 1.0 - r ) / 0.45, 0.0, 1.0 );
      float fl = 0.7 + 0.6 * grNoise( vec2( ds, dt ) * 3.3 + p.yx * 1.9 + 8.0 );
      d = q.z * fl * x * x * ( 3.0 - 2.0 * x );
      dr = - q.z * fl * 6.0 * x * ( 1.0 - x ) / 0.45;
    } else {
      d = q.z * 0.5 * ( 1.0 + cos( PI * r ) );
      dr = - q.z * 0.5 * PI * sin( PI * r );
    }
    if ( d > best.x ) {
      vec2 drds = ( a * vec2( q.x, q.y ) / p.z + c * vec2( - q.y, q.x ) / p.w ) / max( r, 1e-4 );
      best = vec3( d, dr * drds );
    }
  }
  grHoleRim = rim;
  return best;
}
vec3 grHoleWater( float d, float wet ) {
  if ( wet <= 0.3 ) return vec3( 0.0 );
  float w = d - ( 0.005 + 0.08 * sqrt( 1.0 - clamp( ( wet - 0.3 ) / 0.6, 0.0, 1.0 ) ) );
  return vec3( smoothstep( -0.002, 0.003, w ), smoothstep( 0.008, 0.04, w ), smoothstep( -0.03, 0.0, w ) * step( 0.002, d ) );
}
#endif
`;
