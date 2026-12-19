import {
  Box3,
  type DirectionalLight,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  type Mesh,
  NearestFilter,
  type Object3D,
  NoBlending,
  type PerspectiveCamera,
  RGBAFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { urlParam } from './url-param';

/**
 * Trial effects after the pool demo (research doc "The Afterlight pool demo"), each behind a URL flag, High only
 * (`PostFx`): `?taa=1` temporal anti-aliasing (MSAA off), `?meter=1` exposure metered on the frame, `?shafts=1` sun
 * shafts in the air, plus a GPU timer per pass (`?gputime=1` logs it, `__rally.post.timings()`). The bounce light is
 * in engine/world-shading.ts (`?bounce=1`).
 */
export const TRIALS = {
  taa: urlParam('taa') === '1',
  meter: urlParam('meter') === '1',
  shafts: Number(urlParam('shafts') ?? 0) > 0,
  /** Shaft ray steps (`?shafts=<n>`, 1 = the default). */
  shaftSteps: (() => {
    const n = Number(urlParam('shafts') ?? 0);
    return n > 1 ? Math.min(96, Math.round(n)) : 32;
  })(),
  gpuTime: urlParam('gputime') === '1',
};

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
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

/** World position of a depth-buffer texel (shared by the temporal pass and the shafts). */
const WORLD_FROM_DEPTH = /* glsl */ `
  uniform sampler2D tDepth;
  uniform vec2 depthUvScale;
  uniform mat4 invViewProj;
  vec3 worldAt( vec2 uv, float z ) {
    vec4 p = invViewProj * vec4( uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0 );
    return p.xyz / p.w;
  }
`;

// ---------------------------------------------------------------------------------------------------------------------
// Temporal anti-aliasing

/** Halton (2, 3) points, 8 of them, centred: the camera's sub-pixel offsets, one a frame. */
const JITTER = Array.from({ length: 8 }, (_, i) => {
  const halton = (n: number, b: number): number => {
    let f = 1;
    let r = 0;
    for (let k = n; k > 0; k = Math.floor(k / b)) {
      f /= b;
      r += f * (k % b);
    }
    return r;
  };
  return [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5];
});

/**
 * Resolve: this frame's jittered picture into the history. The history is reprojected through the depth (camera
 * motion; things moving with the camera, like the car, rely on the clip), fetched with a sharp cubic filter, clipped
 * to the colour box of the pixel's 3 x 3 neighbourhood (mean +- spread in luma / chroma) and dropped where the depth
 * it stored doesn't match (a fence and the field behind it never blend). Blended in a tone-mapped space so a bright
 * highlight can't flicker through. Alpha carries the distance to the camera for the next frame's depth test.
 */
const TAA_FRAG = /* glsl */ `
  uniform sampler2D tCur;
  uniform sampler2D tHist;
  uniform vec2 texel;
  uniform vec2 jitter;
  uniform mat4 prevViewProj;
  uniform vec3 eye;
  uniform vec3 prevEye;
  uniform float reset;
  uniform mat4 carInv;
  uniform mat4 carPrev;
  uniform vec3 carMin;
  uniform vec3 carMax;
  ${WORLD_FROM_DEPTH}
  varying vec2 vUv;

  vec3 toYCoCg( vec3 c ) {
    return vec3( dot( c, vec3( 0.25, 0.5, 0.25 ) ), 0.5 * ( c.r - c.b ), 0.5 * c.g - 0.25 * ( c.r + c.b ) );
  }
  vec3 fromYCoCg( vec3 c ) {
    return vec3( c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z );
  }
  // Tone-mapped weight: averages taken on c / (1 + luma) keep a sun glint from smearing over its neighbours.
  vec3 squash( vec3 c ) { return c / ( 1.0 + dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ); }
  vec3 unsquash( vec3 c ) { return c / max( 1e-4, 1.0 - dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ); }

  // Catmull-Rom history, five bilinear taps.
  vec4 history( vec2 uv ) {
    vec2 size = 1.0 / texel;
    vec2 p = uv * size;
    vec2 c = floor( p - 0.5 ) + 0.5;
    vec2 f = p - c;
    vec2 w0 = f * ( -0.5 + f * ( 1.0 - 0.5 * f ) );
    vec2 w1 = 1.0 + f * f * ( -2.5 + 1.5 * f );
    vec2 w2 = f * ( 0.5 + f * ( 2.0 - 1.5 * f ) );
    vec2 w3 = f * f * ( -0.5 + 0.5 * f );
    vec2 w12 = w1 + w2;
    vec2 t0 = ( c - 1.0 ) * texel;
    vec2 t3 = ( c + 2.0 ) * texel;
    vec2 t12 = ( c + w2 / w12 ) * texel;
    vec3 sum = texture( tHist, vec2( t12.x, t0.y ) ).rgb * ( w12.x * w0.y )
      + texture( tHist, vec2( t0.x, t12.y ) ).rgb * ( w0.x * w12.y )
      + texture( tHist, t12 ).rgb * ( w12.x * w12.y )
      + texture( tHist, vec2( t3.x, t12.y ) ).rgb * ( w3.x * w12.y )
      + texture( tHist, vec2( t12.x, t3.y ) ).rgb * ( w12.x * w3.y );
    float wsum = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
    return vec4( max( sum / wsum, 0.0 ), texture( tHist, uv ).a );
  }

  void main() {
    vec3 cur = squash( texture( tCur, vUv ).rgb );
    float z = texture( tDepth, vUv * depthUvScale ).r;
    // This pixel was drawn through the jittered projection: the point it shows sits \`jitter\` away on the still one.
    vec3 wp = worldAt( vUv + jitter, z );
    float dist = z >= 1.0 ? 1e4 : distance( wp, eye );
    if ( reset > 0.5 ) { gl_FragColor = vec4( unsquash( cur ), dist ); return; }

    // Neighbourhood box (3 x 3) in luma / chroma.
    vec3 m1 = vec3( 0.0 ), m2 = vec3( 0.0 );
    for ( int y = -1; y <= 1; y++ )
      for ( int x = -1; x <= 1; x++ ) {
        vec3 s = toYCoCg( squash( texture( tCur, vUv + vec2( x, y ) * texel ).rgb ) );
        m1 += s;
        m2 += s * s;
      }
    m1 /= 9.0;
    vec3 sigma = sqrt( max( vec3( 0.0 ), m2 / 9.0 - m1 * m1 ) );

    // The player's car moves with the camera: a point inside its box was where the car's last pose puts it.
    vec3 pp = wp;
    vec3 lp = ( carInv * vec4( wp, 1.0 ) ).xyz;
    if ( all( greaterThan( lp, carMin ) ) && all( lessThan( lp, carMax ) ) ) pp = ( carPrev * vec4( lp, 1.0 ) ).xyz;
    vec4 prev = prevViewProj * vec4( pp, 1.0 );
    // The history is on the still pixel grid: move by the point's own motion only, not by the jitter.
    vec2 puv = prev.xy / prev.w * 0.5 + 0.5 - jitter;
    bool inside = prev.w > 0.0 && all( greaterThan( puv, vec2( 0.0 ) ) ) && all( lessThan( puv, vec2( 1.0 ) ) );
    if ( z >= 1.0 ) { inside = true; puv = vUv; }
    if ( ! inside ) { gl_FragColor = vec4( unsquash( cur ), dist ); return; }
    vec4 h = history( puv );
    vec3 old = toYCoCg( squash( h.rgb ) );

    // Depth test: the history stored its distance from the camera then; this point is expected at its distance from it.
    float expect = z >= 1.0 ? 1e4 : distance( pp, prevEye );
    float depthOk = 1.0 - smoothstep( 0.03, 0.12, abs( h.a - expect ) / max( 0.5, expect ) );

    float speed = length( ( puv - vUv ) / texel );
    vec3 extent = sigma * mix( 1.25, 0.9, smoothstep( 0.0, 4.0, speed ) ) + 0.002;
    vec3 d = old - m1;
    float out_ = max( max( abs( d.x ) / extent.x, abs( d.y ) / extent.y ), abs( d.z ) / extent.z );
    old = m1 + d / max( 1.0, out_ );

    float keep = 0.9 * depthOk * ( 1.0 - 0.25 * smoothstep( 1.0, 12.0, speed ) );
    vec3 c = mix( toYCoCg( cur ), old, keep );
    gl_FragColor = vec4( unsquash( max( vec3( 0.0 ), fromYCoCg( c ) ) ), dist );
  }`;

export class TemporalAA {
  readonly history: WebGLRenderTarget;
  private readonly material = quad(TAA_FRAG, {
    tCur: { value: null },
    tHist: { value: null },
    tDepth: { value: null },
    depthUvScale: { value: new Vector2(1, 1) },
    invViewProj: { value: new Matrix4() },
    prevViewProj: { value: new Matrix4() },
    texel: { value: new Vector2() },
    jitter: { value: new Vector2() },
    eye: { value: new Vector3() },
    prevEye: { value: new Vector3() },
    reset: { value: 1 },
    carInv: { value: new Matrix4() },
    carPrev: { value: new Matrix4() },
    // An empty box until a car is set (min above max): no point is inside it.
    carMin: { value: new Vector3(1, 1, 1) },
    carMax: { value: new Vector3(-1, -1, -1) },
  });
  private car: Object3D | null = null;
  private carBox: Box3 | null = null;
  private readonly carPrev = new Matrix4();
  private hasCarPrev = false;
  private frame = 0;
  private readonly saved = new Matrix4();
  private readonly viewProj = new Matrix4();
  private readonly prevViewProj = new Matrix4();
  private readonly prevEye = new Vector3();
  private hasHistory = false;
  private readonly jitterPx = new Vector2();

  constructor() {
    this.history = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      depthBuffer: false,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
    });
  }

  setSize(w: number, h: number): void {
    this.history.setSize(w, h);
    this.hasHistory = false;
  }

  /** Before the scene render: shift the projection by this frame's sub-pixel offset (undone by `unjitter`). */
  jitter(camera: PerspectiveCamera, w: number, h: number): void {
    const j = JITTER[this.frame % JITTER.length];
    this.frame++;
    this.jitterPx.set(j[0], j[1]);
    this.saved.copy(camera.projectionMatrix);
    const e = camera.projectionMatrix.elements;
    e[8] += (2 * j[0]) / w;
    e[9] += (2 * j[1]) / h;
  }

  unjitter(camera: PerspectiveCamera): void {
    camera.projectionMatrix.copy(this.saved);
  }

  /** The player's car (it moves with the camera, so its pixels follow its own pose, not the world's). */
  setRigid(car: Object3D | null): void {
    this.car = car;
    this.carBox = null;
    this.hasCarPrev = false;
  }

  /**
   * The car's box in its own frame, from the meshes that draw into the depth (as the motion blur picks them; lamp glows
   * and hidden helpers would stretch it over the road). 5 cm wider, but 3 cm short of the tyres' foot: the road under the
   * car stays the world's. Measured again every second: the car's own model arrives after its stand-in body.
   */
  private carBounds(car: Object3D): Box3 | null {
    if (this.carBox && this.frame % 60 !== 0) return this.carBox;
    car.updateWorldMatrix(true, true);
    const inv = car.matrixWorld.clone().invert();
    const box = new Box3();
    const m = new Matrix4();
    car.traverseVisible((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const mats = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      if (!mats.some((mat) => mat.visible && mat.depthWrite)) return;
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (g.boundingBox)
        box.union(
          g.boundingBox
            .clone()
            .applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld)),
        );
    });
    if (box.isEmpty()) return this.carBox;
    box.expandByScalar(0.05);
    box.min.y += 0.08;
    this.carBox = box;
    return box;
  }

  /** Forget the history (a cut, a resize, photo mode). */
  reset(): void {
    this.hasHistory = false;
  }

  /** Resolve `current` into `out` and keep `out` as the next frame's history (a blit). */
  resolve(
    renderer: WebGLRenderer,
    fsq: FullScreenQuad,
    current: WebGLRenderTarget,
    depth: WebGLRenderTarget,
    depthUvScale: Vector2,
    camera: PerspectiveCamera,
    out: WebGLRenderTarget,
  ): void {
    const u = this.material.uniforms;
    this.viewProj.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    u.tCur.value = current.texture;
    u.tHist.value = this.history.texture;
    u.tDepth.value = depth.depthTexture;
    (u.depthUvScale.value as Vector2).copy(depthUvScale);
    (u.invViewProj.value as Matrix4).copy(this.viewProj).invert();
    (u.prevViewProj.value as Matrix4).copy(this.prevViewProj);
    (u.texel.value as Vector2).set(1 / current.width, 1 / current.height);
    (u.jitter.value as Vector2).set(
      this.jitterPx.x / current.width,
      this.jitterPx.y / current.height,
    );
    (u.eye.value as Vector3).copy(camera.position);
    (u.prevEye.value as Vector3).copy(this.prevEye);
    u.reset.value = this.hasHistory ? 0 : 1;
    const car = this.car;
    const box = car && this.carBounds(car);
    if (car && box) {
      (u.carInv.value as Matrix4).copy(car.matrixWorld).invert();
      (u.carPrev.value as Matrix4).copy(
        this.hasCarPrev ? this.carPrev : car.matrixWorld,
      );
      (u.carMin.value as Vector3).copy(box.min);
      (u.carMax.value as Vector3).copy(box.max);
      this.carPrev.copy(car.matrixWorld);
      this.hasCarPrev = true;
    }
    renderer.setRenderTarget(out);
    fsq.material = this.material;
    fsq.render(renderer);
    renderer.copyTextureToTexture(out.texture, this.history.texture);
    this.prevViewProj.copy(this.viewProj);
    this.prevEye.copy(camera.position);
    this.hasHistory = true;
  }

  dispose(): void {
    this.history.dispose();
    this.material.dispose();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Exposure meter

const METER_W = 32;
const METER_H = 18;

/**
 * The frame's brightness, a texel per 1/32 x 1/18 of it: the mean log2 luminance of 4 taps, clamped to 2^-12 .. 2^8,
 * in two 8-bit channels (high and low byte) for the CPU to read back without a stall.
 */
const METER_FRAG = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 cell;
  varying vec2 vUv;
  void main() {
    float sum = 0.0;
    for ( int i = 0; i < 4; i++ ) {
      vec2 o = ( vec2( i & 1, i >> 1 ) - 0.5 ) * 0.5 * cell;
      vec3 c = texture( tSrc, vUv + o ).rgb;
      sum += log2( clamp( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ), 1.0 / 4096.0, 256.0 ) );
    }
    float v = clamp( ( sum * 0.25 + 12.0 ) / 20.0, 0.0, 1.0 ) * 255.0;
    float hi = floor( v );
    gl_FragColor = vec4( hi / 255.0, fract( v ), 0.0, 1.0 );
  }`;

export class ExposureMeter {
  private readonly target = new WebGLRenderTarget(METER_W, METER_H, {
    type: UnsignedByteType,
    format: RGBAFormat,
    depthBuffer: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  private readonly material = quad(METER_FRAG, {
    tSrc: { value: null },
    cell: { value: new Vector2(1 / METER_W, 1 / METER_H) },
  });
  private readonly pixels = new Uint8Array(METER_W * METER_H * 4);
  private pending = false;
  private frame = 0;
  /** Centre-weighted mean log2 luminance of the last reading (NaN until the first). */
  reading = Number.NaN;

  /** Meter `src` (every 4th frame) and read it back asynchronously; `onReading` gets the mean log2 luminance. */
  update(
    renderer: WebGLRenderer,
    fsq: FullScreenQuad,
    src: WebGLRenderTarget,
    onReading: (log2: number) => void,
  ): void {
    if (this.pending || this.frame++ % 4) return;
    this.material.uniforms.tSrc.value = src.texture;
    renderer.setRenderTarget(this.target);
    fsq.material = this.material;
    fsq.render(renderer);
    this.pending = true;
    renderer
      .readRenderTargetPixelsAsync(
        this.target,
        0,
        0,
        METER_W,
        METER_H,
        this.pixels,
      )
      .then(() => {
        this.pending = false;
        let sum = 0;
        let wsum = 0;
        for (let y = 0; y < METER_H; y++)
          for (let x = 0; x < METER_W; x++) {
            const i = (y * METER_W + x) * 4;
            const v = (this.pixels[i] + this.pixels[i + 1] / 255) / 255;
            const log2 = v * 20 - 12;
            // Centre-weighted: the middle of the frame (the road ahead) counts most, the top rows (sky) least.
            const dx = (x + 0.5) / METER_W - 0.5;
            const dy = (y + 0.5) / METER_H - 0.45;
            const w = Math.exp(-(dx * dx) / 0.08 - (dy * dy) / 0.06);
            sum += log2 * w;
            wsum += w;
          }
        this.reading = sum / wsum;
        onReading(this.reading);
      })
      .catch(() => {
        this.pending = false;
      });
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Sun shafts

/**
 * Light in the air (half resolution): a march from the camera to the visible surface (at most SHAFT_RANGE m) through
 * the sun's shadow map, jittered per pixel and frame (the temporal pass averages it), with a forward-peaked phase.
 * Air outside the shadow map's box adds nothing. Alpha: the distance marched (for the depth-aware upsample).
 */
const SHAFT_RANGE = 70;
const SHAFTS_FRAG = /* glsl */ `
  precision highp sampler2DShadow;
  uniform sampler2DShadow tShadow;
  uniform mat4 shadowMatrix;
  uniform vec3 eye;
  uniform vec3 sunDir;
  uniform float frame;
  uniform int steps;
  ${WORLD_FROM_DEPTH}
  varying vec2 vUv;
  float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
  void main() {
    float z = texture( tDepth, vUv * depthUvScale ).r;
    vec3 wp = worldAt( vUv, z );
    vec3 ray = wp - eye;
    float len = z >= 1.0 ? ${SHAFT_RANGE.toFixed(1)} : min( length( ray ), ${SHAFT_RANGE.toFixed(1)} );
    vec3 dir = normalize( ray );
    float j = fract( ign( gl_FragCoord.xy ) + frame * 0.618034 );
    float lit = 0.0;
    float dt = len / float( steps );
    for ( int i = 0; i < 96; i++ ) {
      if ( i >= steps ) break;
      // Quadratic spacing: more steps near the camera, where a shaft is wide on screen.
      float t = ( float( i ) + j ) / float( steps );
      vec3 p = eye + dir * ( t * t * len );
      vec4 s = shadowMatrix * vec4( p, 1.0 );
      vec3 q = s.xyz / s.w;
      // Only the air inside the shadow map's box: past it nothing says where the shadows are, and counting it lit laid
      // an even veil over open country (the map's fog already has that light).
      float v = 0.0;
      if ( all( greaterThan( q, vec3( 0.0 ) ) ) && all( lessThan( q, vec3( 1.0 ) ) ) )
        v = texture( tShadow, vec3( q.xy, q.z - 0.0005 ) );
      lit += v * 2.0 * t;
    }
    lit *= len / float( steps );
    float mu = dot( dir, sunDir );
    // Henyey-Greenstein, g = 0.7, mixed with a little isotropic light.
    float g = 0.7;
    float hg = ( 1.0 - g * g ) / pow( 1.0 + g * g - 2.0 * g * mu, 1.5 ) / ( 4.0 * 3.14159 );
    float phase = 0.85 * hg + 0.15 / ( 4.0 * 3.14159 );
    gl_FragColor = vec4( vec3( lit * phase ), len );
  }`;

/** Depth-aware upsample of the half-resolution shafts, added onto the picture. */
const SHAFT_MIX_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tShafts;
  uniform vec2 lowTexel;
  uniform vec3 sunColor;
  uniform float density;
  uniform float debug;
  uniform vec3 eye;
  ${WORLD_FROM_DEPTH}
  varying vec2 vUv;
  void main() {
    float z = texture( tDepth, vUv * depthUvScale ).r;
    float len = z >= 1.0 ? ${SHAFT_RANGE.toFixed(1)} : min( distance( worldAt( vUv, z ), eye ), ${SHAFT_RANGE.toFixed(1)} );
    vec3 sum = vec3( 0.0 );
    float wsum = 0.0;
    for ( int i = 0; i < 4; i++ ) {
      vec2 o = ( vec2( i & 1, i >> 1 ) - 0.5 ) * lowTexel;
      vec4 s = texture( tShafts, vUv + o );
      float w = 1.0 / ( 1e-3 + abs( s.a - len ) / max( 1.0, len ) );
      sum += s.rgb * w;
      wsum += w;
    }
    vec3 air = sum / wsum * density * sunColor;
    gl_FragColor = vec4( debug > 0.0 ? air * debug : texture( tScene, vUv ).rgb + air, 1.0 );
  }`;

export class LightShafts {
  private readonly low = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthBuffer: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  });
  private readonly march = quad(SHAFTS_FRAG, {
    tDepth: { value: null },
    depthUvScale: { value: new Vector2(1, 1) },
    invViewProj: { value: new Matrix4() },
    tShadow: { value: null },
    shadowMatrix: { value: new Matrix4() },
    eye: { value: new Vector3() },
    sunDir: { value: new Vector3() },
    frame: { value: 0 },
    steps: { value: TRIALS.shaftSteps },
  });
  private readonly mix = quad(SHAFT_MIX_FRAG, {
    tScene: { value: null },
    tShafts: { value: null },
    tDepth: { value: null },
    depthUvScale: { value: new Vector2(1, 1) },
    invViewProj: { value: new Matrix4() },
    lowTexel: { value: new Vector2() },
    sunColor: { value: new Vector3() },
    density: { value: 0 },
    debug: { value: Number(urlParam('shaftdebug') ?? 0) },
    eye: { value: new Vector3() },
  });
  private frame = 0;
  private readonly viewProj = new Matrix4();
  /**
   * Scattering per metre: the map's haze (its FogExp2 density, ~0.0003) x this: the forest air near the ground holds
   * far more moisture and dust than the haze over the whole view (`?shaftdensity=` sets the scattering itself).
   */
  scatterPerFog = 25;
  private readonly fixedScattering = Number(urlParam('shaftdensity') ?? 0);

  setSize(w: number, h: number): void {
    this.low.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
  }

  render(
    renderer: WebGLRenderer,
    fsq: FullScreenQuad,
    src: WebGLRenderTarget,
    depth: WebGLRenderTarget,
    depthUvScale: Vector2,
    camera: PerspectiveCamera,
    sun: DirectionalLight,
    exposure: number,
    fogDensity: number,
    out: WebGLRenderTarget,
  ): boolean {
    const map = sun.shadow.map;
    if (!map?.depthTexture || sun.intensity <= 0) return false;
    this.viewProj
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .invert();
    const m = this.march.uniforms;
    m.tDepth.value = depth.depthTexture;
    (m.depthUvScale.value as Vector2).copy(depthUvScale);
    (m.invViewProj.value as Matrix4).copy(this.viewProj);
    m.tShadow.value = map.depthTexture;
    (m.shadowMatrix.value as Matrix4).copy(sun.shadow.matrix);
    (m.eye.value as Vector3).copy(camera.position);
    (m.sunDir.value as Vector3)
      .copy(sun.position)
      .sub(sun.target.position)
      .normalize();
    m.frame.value = this.frame++ % 64;
    m.steps.value = TRIALS.shaftSteps;
    renderer.setRenderTarget(this.low);
    fsq.material = this.march;
    fsq.render(renderer);

    const x = this.mix.uniforms;
    x.tScene.value = src.texture;
    x.tShafts.value = this.low.texture;
    x.tDepth.value = depth.depthTexture;
    (x.depthUvScale.value as Vector2).copy(depthUvScale);
    (x.invViewProj.value as Matrix4).copy(this.viewProj);
    (x.lowTexel.value as Vector2).set(1 / this.low.width, 1 / this.low.height);
    (x.sunColor.value as Vector3)
      .set(sun.color.r, sun.color.g, sun.color.b)
      .multiplyScalar(sun.intensity * exposure);
    x.density.value = this.fixedScattering || fogDensity * this.scatterPerFog;
    (x.eye.value as Vector3).copy(camera.position);
    renderer.setRenderTarget(out);
    fsq.material = this.mix;
    fsq.render(renderer);
    return true;
  }

  dispose(): void {
    this.low.dispose();
    this.march.dispose();
    this.mix.dispose();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// GPU timer

interface TimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/**
 * GPU time per named pass (EXT_disjoint_timer_query_webgl2; none in software renderers): queries are read a few frames
 * later and averaged (exponential, ~30 frames). `timings()` returns ms per pass.
 */
export class GpuTimer {
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: TimerExt | null;
  private readonly pending: { name: string; q: WebGLQuery }[] = [];
  private readonly avg = new Map<string, number>();
  private open: { name: string; q: WebGLQuery } | null = null;
  private lastLog = 0;
  /** No timer extension (software renderers): `gl.finish()` around each pass and wall time instead (relative costs). */
  private readonly finish: boolean;
  private cpuOpen: { name: string; t: number } | null = null;

  constructor(renderer: WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.ext = TRIALS.gpuTime
      ? (this.gl.getExtension(
          'EXT_disjoint_timer_query_webgl2',
        ) as TimerExt | null)
      : null;
    this.finish = TRIALS.gpuTime && !this.ext;
  }

  get on(): boolean {
    return !!this.ext || this.finish;
  }

  private add(name: string, ms: number): void {
    const a = this.avg.get(name);
    this.avg.set(name, a === undefined ? ms : a + (ms - a) / 30);
  }

  begin(name: string): void {
    if (this.finish) {
      this.end();
      this.gl.finish();
      this.cpuOpen = { name, t: performance.now() };
      return;
    }
    if (!this.ext) return;
    this.end();
    const q = this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.open = { name, q };
  }

  end(): void {
    if (this.cpuOpen) {
      this.gl.finish();
      this.add(this.cpuOpen.name, performance.now() - this.cpuOpen.t);
      this.cpuOpen = null;
      return;
    }
    if (!this.ext || !this.open) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.open);
    this.open = null;
  }

  /** Collect finished queries (once a frame). */
  poll(): void {
    if (this.finish) this.log();
    if (!this.ext) return;
    const gl = this.gl;
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT) as boolean;
    while (this.pending.length) {
      const p = this.pending[0];
      if (!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) break;
      this.pending.shift();
      const ns = gl.getQueryParameter(p.q, gl.QUERY_RESULT) as number;
      gl.deleteQuery(p.q);
      if (disjoint) continue;
      this.add(p.name, ns / 1e6);
    }
    this.log();
  }

  private log(): void {
    const now = performance.now();
    if (now - this.lastLog > 2000 && this.avg.size) {
      this.lastLog = now;
      console.info(
        '[gpu ms]',
        [...this.avg].map(([k, v]) => `${k} ${v.toFixed(2)}`).join(' | '),
      );
    }
  }

  timings(): Record<string, number> {
    return Object.fromEntries(
      [...this.avg].map(([k, v]) => [k, Math.round(v * 1000) / 1000]),
    );
  }
}
