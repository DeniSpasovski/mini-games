import {
  type DepthTexture,
  type DirectionalLight,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  NoBlending,
  type PerspectiveCamera,
  ShaderMaterial,
  Vector2,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { urlParam } from './url-param';

/**
 * Trial `?shafts=1` (with `?hdr=1`, High, day): sun shafts, the sunlight the air scatters towards the camera between
 * the shadows of trunks and crowns. Per pixel (half resolution) a march from the camera to the surface it sees (at
 * most `RANGE` m) through the sun's shadow map counts the lit stretches, with a forward-peaked phase (Henyey-Greenstein
 * g 0.7): strongest looking towards the sun. The light is added in scene light before the tone mapping, so it goes
 * through the same tone curve and grade as everything else.
 *
 * Only the contrast is drawn: a ray in open air (all lit) or deep shade (all dark) adds little, a ray crossing light
 * and shadow the most (x 4 f (1 - f), f = its lit share). Even, unbroken light in the air is the aerial haze's (engine
 * /world-shading.ts `HAZE_FRAGMENT`); counted here too it laid a milky veil over open country.
 *
 * `?shaftdensity=<per m>` sets the scattering (default `SCATTER`), `?shafts=<n>` the march steps (default 40).
 */
export const LIGHT_SHAFTS = Number(urlParam('shafts') ?? 0) > 0;
const STEPS = (() => {
  const n = Number(urlParam('shafts') ?? 0);
  return n > 1 ? Math.min(96, Math.round(n)) : 40;
})();
/** Scattering per metre in the forest air near the ground (moisture, dust, pollen): ~2 km visibility. */
const SCATTER = 0.002;
const RANGE = 70;

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }`;

const WORLD_FROM_DEPTH = /* glsl */ `
  uniform sampler2D tDepth;
  uniform vec2 depthUvScale;
  uniform mat4 invViewProj;
  vec3 worldAt( vec2 uv, float z ) {
    vec4 p = invViewProj * vec4( uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0 );
    return p.xyz / p.w;
  }
`;

/** The march (half resolution): rgb lit length x phase x contrast, a = the distance marched (for the upsample). */
const MARCH = /* glsl */ `
  precision highp sampler2DShadow;
  uniform sampler2DShadow tShadow;
  uniform mat4 shadowMatrix;
  uniform vec3 eye;
  uniform vec3 sunDir;
  ${WORLD_FROM_DEPTH}
  varying vec2 vUv;
  float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
  void main() {
    float z = texture2D( tDepth, vUv * depthUvScale ).r;
    vec3 ray = worldAt( vUv, z ) - eye;
    float len = z >= 1.0 ? ${RANGE.toFixed(1)} : min( length( ray ), ${RANGE.toFixed(1)} );
    vec3 dir = normalize( ray );
    float j = ign( gl_FragCoord.xy );
    float lit = 0.0;
    float inBox = 0.0;
    for ( int i = 0; i < ${STEPS}; i++ ) {
      // Quadratic spacing: more steps near the camera, where a shaft is wide on screen (weight 2t: dt of t^2).
      float t = ( float( i ) + j ) / ${STEPS.toFixed(1)};
      vec4 s = shadowMatrix * vec4( eye + dir * ( t * t * len ), 1.0 );
      vec3 q = s.xyz / s.w;
      // Only the air inside the shadow map's box: past it nothing says where the shadows are. Faded out over the box's
      // last 4 % and the march's last 15 m, so the box sliding with the camera leaves no seam.
      vec3 e = min( q, 1.0 - q );
      float w = smoothstep( 0.0, 0.04, min( min( e.x, e.y ), e.z ) ) * ( 1.0 - smoothstep( ${(RANGE - 15).toFixed(1)}, ${RANGE.toFixed(1)}, t * t * len ) );
      if ( w > 0.0 ) {
        lit += texture( tShadow, vec3( q.xy, q.z - 0.0005 ) ) * 2.0 * t * w;
        inBox += 2.0 * t * w;
      }
    }
    float f = inBox > 0.0 ? lit / inBox : 0.0;
    lit *= len / ${STEPS.toFixed(1)} * 4.0 * f * ( 1.0 - f );
    float mu = dot( dir, sunDir );
    float g = 0.7;
    float hg = ( 1.0 - g * g ) / pow( 1.0 + g * g - 2.0 * g * mu, 1.5 ) / ( 4.0 * 3.14159 );
    gl_FragColor = vec4( vec3( lit * ( 0.85 * hg + 0.15 / ( 4.0 * 3.14159 ) ) ), len );
  }`;

/** Depth-aware 3 x 3 upsample of the march (smooths its per-pixel jitter), added onto the scene light. */
const MIX = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tShafts;
  uniform vec2 lowTexel;
  uniform vec3 sunLight;
  uniform float debug;
  uniform vec3 eye;
  ${WORLD_FROM_DEPTH}
  varying vec2 vUv;
  void main() {
    float z = texture2D( tDepth, vUv * depthUvScale ).r;
    float len = z >= 1.0 ? ${RANGE.toFixed(1)} : min( distance( worldAt( vUv, z ), eye ), ${RANGE.toFixed(1)} );
    vec3 sum = vec3( 0.0 );
    float wsum = 0.0;
    for ( int y = -1; y <= 1; y++ )
      for ( int x = -1; x <= 1; x++ ) {
        vec4 s = texture2D( tShafts, vUv + vec2( x, y ) * lowTexel );
        // (falls off fast: a branch 8 m away in front of 70 m of air takes almost none of the air's shafts)
        float w = exp( - abs( s.a - len ) / max( 0.5, 0.08 * len ) ) + 1e-4;
        sum += s.rgb * w;
        wsum += w;
      }
    vec3 air = sum / wsum * sunLight;
    gl_FragColor = vec4( debug > 0.0 ? air * debug : texture2D( tScene, vUv ).rgb + air, 1.0 );
  }`;

function quad(
  fragmentShader: string,
  uniforms: Record<string, { value: unknown }>,
): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    vertexShader: QUAD_VERT,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
  });
}

export class LightShafts {
  private readonly fsq = new FullScreenQuad();
  private readonly low = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthBuffer: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  });
  private readonly march = quad(MARCH, {
    tDepth: { value: null },
    depthUvScale: { value: new Vector2(1, 1) },
    invViewProj: { value: new Matrix4() },
    tShadow: { value: null },
    shadowMatrix: { value: new Matrix4() },
    eye: { value: new Vector3() },
    sunDir: { value: new Vector3() },
  });
  private readonly mix = quad(MIX, {
    tScene: { value: null },
    tShafts: { value: null },
    tDepth: { value: null },
    depthUvScale: { value: new Vector2(1, 1) },
    invViewProj: { value: new Matrix4() },
    lowTexel: { value: new Vector2() },
    sunLight: { value: new Vector3() },
    debug: { value: Number(urlParam('shaftdebug') ?? 0) },
    eye: { value: new Vector3() },
  });
  private readonly scatter = Number(urlParam('shaftdensity') ?? 0) || SCATTER;
  private readonly invViewProj = new Matrix4();

  setSize(w: number, h: number): void {
    this.low.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
  }

  /** `src` (scene light) + the shafts into `out`; false (nothing drawn) without a sun or its shadow map. */
  render(
    renderer: WebGLRenderer,
    src: WebGLRenderTarget,
    depth: DepthTexture,
    depthUvScale: Vector2,
    camera: PerspectiveCamera,
    sun: DirectionalLight,
    out: WebGLRenderTarget,
  ): boolean {
    const map = sun.shadow.map;
    // (a depth texture without compare mode would not read as a sampler2DShadow)
    if (
      !map?.depthTexture?.compareFunction ||
      sun.intensity <= 0 ||
      !sun.visible
    )
      return false;
    this.invViewProj
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .invert();
    const m = this.march.uniforms;
    m.tDepth.value = depth;
    (m.depthUvScale.value as Vector2).copy(depthUvScale);
    (m.invViewProj.value as Matrix4).copy(this.invViewProj);
    m.tShadow.value = map.depthTexture;
    (m.shadowMatrix.value as Matrix4).copy(sun.shadow.matrix);
    (m.eye.value as Vector3).copy(camera.position);
    (m.sunDir.value as Vector3)
      .copy(sun.position)
      .sub(sun.target.position)
      .normalize();
    renderer.setRenderTarget(this.low);
    this.fsq.material = this.march;
    this.fsq.render(renderer);

    const x = this.mix.uniforms;
    x.tScene.value = src.texture;
    x.tShafts.value = this.low.texture;
    x.tDepth.value = depth;
    (x.depthUvScale.value as Vector2).copy(depthUvScale);
    (x.invViewProj.value as Matrix4).copy(this.invViewProj);
    (x.lowTexel.value as Vector2).set(1 / this.low.width, 1 / this.low.height);
    // The sun's light (scene units, as the materials take it) x the scattering per metre.
    (x.sunLight.value as Vector3)
      .set(sun.color.r, sun.color.g, sun.color.b)
      .multiplyScalar(sun.intensity * this.scatter);
    (x.eye.value as Vector3).copy(camera.position);
    renderer.setRenderTarget(out);
    this.fsq.material = this.mix;
    this.fsq.render(renderer);
    return true;
  }

  dispose(): void {
    this.low.dispose();
    this.march.dispose();
    this.mix.dispose();
    this.fsq.dispose();
  }
}
