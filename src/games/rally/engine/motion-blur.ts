import {
  Color,
  DepthTexture,
  DoubleSide,
  HalfFloatType,
  Matrix4,
  type Mesh,
  MeshBasicMaterial,
  NearestFilter,
  NoBlending,
  type Object3D,
  type PerspectiveCamera,
  Scene,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Motion blur of the driving picture (the Motion blur option, `?mblur=`): what a camera's open shutter does to
 * everything that moves across the frame. One scene render, as before; the blur is made from the finished image and
 * its depth.
 *
 * - Velocity: the world stands still, so a pixel's path over the shutter follows from its depth and the camera's last
 *   two poses (the depth-reprojection of GPU Gems 3, ch. 27). The car moves by itself: it is drawn once more, depth
 *   only, into a mask, and its pixels take the path of its own last two poses (sharp in the chase and cockpit views,
 *   streaked past a trackside camera that stands still). Its wheels turn on top of that: what turns with them is
 *   drawn once more into the mask as a flag, and those pixels also go round their axle (`MotionSpin`).
 * - Blur: the reconstruction filter of McGuire et al. 2012 ("A reconstruction filter for plausible motion blur"): the
 *   largest velocity of each tile and its neighbours sets how far a pixel looks along it, and every sample counts by
 *   its depth and its own velocity, so a fast post smears over the slow hills behind it. As in Guertin et al. 2014
 *   ("A fast and stable feature-aware motion blur filter") every second sample lies along the pixel's own path and a
 *   sample counts by how far its path runs along that line: a wheel streaks round its hub, not along the road. The
 *   car and the world only mix where one is clearly in front of the other, so the car keeps a clean outline against
 *   the streaked road.
 */

/** A wheel of the rigid body: its centre and axle in the body's own space, and how far it turns this frame (rad). */
export interface MotionWheel {
  readonly centre: Vector3;
  readonly axis: Vector3;
  turn: number;
}

/** What turns on the rigid body: the meshes (drawn within it) and the wheels they turn with (at most 4). */
export interface MotionSpin {
  readonly meshes: readonly Object3D[];
  readonly wheels: readonly MotionWheel[];
}

/** Longest streak either way from a pixel, as a share of the picture's height (also the tile size). */
export const MAX_BLUR = 0.02;
/** Samples along the streak. */
export const TAPS = 13;
/** A camera jump (replay cut, restart, teleport): no blur across it. Metres per second and radians per frame. */
const CUT_SPEED = 140;
const CUT_TURN = 0.6;
/** Blur drawn for at most this many frame times (a very high frame rate with a slow shutter). */
const MAX_EXPOSURE = 4;
/** A wheel's turn goes to the shader as an angle of at most this (rad) and a factor: the streak stays a tangent. */
const SPIN_STEP = 0.3;
export const WHEELS = 4;

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }`;

/**
 * Half the path of each pixel over the shutter, in pixels (xy, at most `maxPx` long), its distance in metres (z), and
 * (a) for the car the length of its path without the wheels' turn, -1 for the world. `reproject` takes this frame's
 * clip position of a point of the still world to the last frame's; `reprojectRigid` does the same for a point of the
 * car; `toRigid` / `fromRigid` go by way of the car's own space, where a wheel's pixels are turned back on their axle.
 */
const VELOCITY = /* glsl */ `
  #include <packing>
  uniform sampler2D tDepth, tMask, tSpin;
  uniform mat4 reproject, reprojectRigid, toRigid, fromRigid;
  uniform vec3 wheelCentre[ ${WHEELS} ];
  uniform vec4 wheelTurn[ ${WHEELS} ];
  uniform float wheelGain[ ${WHEELS} ];
  uniform vec2 depthUvScale, size;
  uniform float gain, maxPx, near, far;
  varying vec2 vUv;
  void main() {
    float d = texture2D( tDepth, vUv * depthUvScale ).x;
    float m = texture2D( tMask, vUv ).x;
    float z = - perspectiveDepthToViewZ( d, near, far );
    float zm = - perspectiveDepthToViewZ( m, near, far );
    // The car where it is what the picture shows: nothing in front of it, and not a face the picture left out (seen
    // from behind, from a camera inside the body).
    bool rigid = m < 1.0 && abs( zm - z ) <= z * 0.03 + 0.03;
    vec4 clip = vec4( vUv * 2.0 - 1.0, ( rigid ? m : d ) * 2.0 - 1.0, 1.0 );
    vec4 prev = rigid ? reprojectRigid * clip : reproject * clip;
    vec2 uvPrev = prev.xy / prev.w * 0.5 + 0.5;
    vec2 v = prev.w > 0.0 ? ( vUv - uvPrev ) * size * gain : vec2( 0.0 );
    float own = - 1.0;
    if ( rigid ) {
      own = min( length( v ), maxPx );
      if ( prev.w > 0.0 && texture2D( tSpin, vUv ).x > 0.5 ) {
        // A wheel: the nearest one's. Turned back by a small angle, the step times the rest of the turn.
        vec4 p4 = toRigid * clip;
        vec3 p = p4.xyz / p4.w;
        vec3 c = wheelCentre[ 0 ];
        vec4 turn = wheelTurn[ 0 ];
        float g = wheelGain[ 0 ];
        float best = dot( p - c, p - c );
        for ( int i = 1; i < ${WHEELS}; i++ ) {
          vec3 q = p - wheelCentre[ i ];
          float d2 = dot( q, q );
          if ( d2 < best ) {
            best = d2;
            c = wheelCentre[ i ];
            turn = wheelTurn[ i ];
            g = wheelGain[ i ];
          }
        }
        vec3 q = p - c;
        float cs = cos( turn.w );
        vec3 back = q * cs + cross( turn.xyz, q ) * sin( turn.w ) + turn.xyz * dot( turn.xyz, q ) * ( 1.0 - cs );
        vec4 spun = fromRigid * vec4( c + back, 1.0 );
        if ( spun.w > 0.0 ) v += ( uvPrev - ( spun.xy / spun.w * 0.5 + 0.5 ) ) * size * gain * g;
      }
    }
    float l = length( v );
    if ( l > maxPx ) v *= maxPx / l;
    gl_FragColor = vec4( v, rigid ? zm : z, own );
  }`;

/** The longest velocity of each `k` px tile (every second pixel of it). */
const TILE_MAX = /* glsl */ `
  uniform sampler2D tVel;
  uniform vec2 texel;
  uniform float k;
  void main() {
    vec2 base = floor( gl_FragCoord.xy ) * k;
    vec2 best = vec2( 0.0 );
    float len = 0.0;
    for ( float y = 0.5; y < k; y += 2.0 ) {
      for ( float x = 0.5; x < k; x += 2.0 ) {
        vec2 v = texture2D( tVel, ( base + vec2( x, y ) ) * texel ).xy;
        float l = dot( v, v );
        if ( l > len ) { len = l; best = v; }
      }
    }
    gl_FragColor = vec4( best, 0.0, 1.0 );
  }`;

/** The longest velocity of a tile and its eight neighbours. */
const NEIGHBOUR_MAX = /* glsl */ `
  uniform sampler2D tTile;
  uniform vec2 texel;
  void main() {
    vec2 best = vec2( 0.0 );
    float len = 0.0;
    for ( int y = -1; y <= 1; y++ ) {
      for ( int x = -1; x <= 1; x++ ) {
        vec2 v = texture2D( tTile, ( gl_FragCoord.xy + vec2( x, y ) ) * texel ).xy;
        float l = dot( v, v );
        if ( l > len ) { len = l; best = v; }
      }
    }
    gl_FragColor = vec4( best, 0.0, 1.0 );
  }`;

const FOLD = /* glsl */ `
  uniform float display;
  vec3 fold( vec3 c ) {
    return display > 0.5 ? c / ( 1.0 + max( c.r, max( c.g, c.b ) ) ) : c;
  }
  vec3 unfold( vec3 c ) {
    return display > 0.5 ? c / ( 1.0 - min( max( c.r, max( c.g, c.b ) ), 0.999 ) ) : c;
  }`;

/** The picture at half size (each pixel the mean of four, folded as GATHER's): what the long streaks are made from. */
const HALF = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 texel;
  varying vec2 vUv;
  ${FOLD}
  void main() {
    vec3 c = fold( texture2D( tDiffuse, vUv + texel * vec2( -0.5, -0.5 ) ).rgb )
      + fold( texture2D( tDiffuse, vUv + texel * vec2( 0.5, -0.5 ) ).rgb )
      + fold( texture2D( tDiffuse, vUv + texel * vec2( -0.5, 0.5 ) ).rgb )
      + fold( texture2D( tDiffuse, vUv + texel * vec2( 0.5, 0.5 ) ).rgb );
    gl_FragColor = vec4( c * 0.25, 1.0 );
  }`;

/**
 * The blur (McGuire 2012): samples along the neighbourhood's longest velocity; one counts where it is in front and its
 * own streak reaches this pixel, where it is behind and this pixel's streak reaches it, or where both blur over each
 * other. `display`: the picture is an HDR estimate of a tone-mapped image (post-fx.ts SANITIZE), where a near-white
 * pixel is hundreds of times brighter than its neighbours: the mean is taken of the tone-mapped values (FOLD). At
 * night (real scene light) it is the plain mean, so lamps draw light trails. A streak whose samples would lie more
 * than a pixel apart is made from the half-size picture (no gaps between them: thin bright things, leaves against
 * the sky, would break into dashes); the samples shift from frame to frame (`frame`).
 */
const GATHER = /* glsl */ `
  uniform sampler2D tDiffuse, tHalf, tVel, tTile;
  uniform vec2 texel, tileTexel;
  uniform float k, debug, frame;
  varying vec2 vUv;
  ${FOLD}
  float ign( vec2 p ) {
    return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) );
  }
  float cone( float dist, float speed ) {
    return clamp( 1.0 - dist / speed, 0.0, 1.0 );
  }
  float cylinder( float dist, float speed ) {
    return 1.0 - smoothstep( 0.95 * speed, 1.05 * speed, dist );
  }
  // 1 where a (m) is in front of b, fading over a tenth of the distance.
  float inFront( float a, float b ) {
    return clamp( 1.0 - ( a - b ) / ( 0.1 * min( a, b ) + 0.05 ), 0.0, 1.0 );
  }
  // The same between two parts of the car (a tyre and the arch over it): a few centimetres decide.
  float inFrontTight( float a, float b ) {
    return clamp( 1.0 - ( a - b ) / 0.04, 0.0, 1.0 );
  }
  // 1 where a is in front of b by a clear margin: the car against the world (the road it stands on is not in front
  // of its tyres, a post it passes is).
  float clearFront( float a, float b ) {
    float margin = 0.1 * min( a, b ) + 0.5;
    return clamp( ( b - a ) / margin - 1.0, 0.0, 1.0 );
  }
  void main() {
    vec2 px = gl_FragCoord.xy;
    float j = fract( ign( px ) + frame * 0.61803399 );
    // The tile is looked up a little off its place, per pixel: no tile edges in the picture.
    vec2 off = ( vec2( j, ign( px + 17.0 ) ) - 0.5 ) * k * 0.5;
    vec2 vN = texture2D( tTile, ( px + off ) / k * tileTexel ).xy;
    vec4 cx = texture2D( tDiffuse, vUv );
    vec4 vx = texture2D( tVel, vUv );
    if ( debug > 0.5 ) {
      gl_FragColor = vec4( abs( vx.xy ) / k, length( vN ) / k * 0.5, 1.0 );
      return;
    }
    float lN = length( vN );
    if ( lN < 0.5 ) {
      gl_FragColor = cx;
      return;
    }
    bool coarse = 2.0 * lN > float( ${TAPS} );
    float zx = vx.z;
    float lxRaw = length( vx.xy );
    float lx = max( lxRaw, 0.5 );
    // The car: its path without the wheels' turn (what its outline does against the world).
    bool carX = vx.a >= 0.0;
    float ax = max( vx.a, 0.5 );
    vec2 dN = vN / lN;
    bool moving = lxRaw > 0.5;
    vec2 dX = moving ? vx.xy / lxRaw : dN;
    float w = 1.0 / lx;
    vec3 sum = fold( cx.rgb ) * w;
    for ( int i = 0; i < ${TAPS}; i++ ) {
      float t = mix( -1.0, 1.0, ( float( i ) + j ) / float( ${TAPS} ) );
      // Every second sample along the pixel's own path, the others along the neighbourhood's longest.
      bool own = moving && ( i - ( i / 2 ) * 2 == 1 );
      vec2 d = ( own ? vx.xy : vN ) * t;
      vec2 dir = own ? dX : dN;
      vec2 uv = vUv + d * texel;
      // (level 0, the only one: the early returns above leave no gradient to pick a level with)
      vec4 vy = textureLod( tVel, uv, 0.0 );
      float dist = length( d );
      float lyRaw = length( vy.xy );
      float ly = max( lyRaw, 0.5 );
      // How far the two paths run along this line.
      float wA = abs( dot( dX, dir ) );
      float wB = lyRaw > 0.5 ? abs( dot( vy.xy / lyRaw, dir ) ) : 1.0;
      bool carY = vy.a >= 0.0;
      float a;
      if ( carX == carY ) {
        float f = carX ? inFrontTight( vy.z, zx ) : inFront( vy.z, zx );
        float b = carX ? inFrontTight( zx, vy.z ) : inFront( zx, vy.z );
        a = f * cone( dist, ly ) * wB + b * cone( dist, lx ) * wA
          + cylinder( dist, ly ) * cylinder( dist, lx ) * max( wA, wB ) * 2.0;
      } else if ( carX ) {
        // The world over the car: only what is clearly in front; behind the car's own streak, not behind its wheels'.
        a = clearFront( vy.z, zx ) * cone( dist, ly ) * wB + inFront( zx, vy.z ) * cone( dist, ax ) * wA
          + cylinder( dist, ly ) * cylinder( dist, ax ) * max( wA, wB ) * 2.0;
      } else {
        // The car over the world: by its own streak; behind the world's only where that is clearly in front.
        float ay = max( vy.a, 0.5 );
        a = inFront( vy.z, zx ) * cone( dist, ay ) * wB + clearFront( zx, vy.z ) * cone( dist, lx ) * wA
          + cylinder( dist, ay ) * cylinder( dist, lx ) * max( wA, wB ) * 2.0;
      }
      sum += ( coarse ? textureLod( tHalf, uv, 0.0 ).rgb : fold( textureLod( tDiffuse, uv, 0.0 ).rgb ) ) * a;
      w += a;
    }
    gl_FragColor = vec4( unfold( sum / w ), cx.a );
  }`;

function quadMaterial(
  fragmentShader: string,
  uniforms: ShaderMaterial['uniforms'],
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

/**
 * What moved since the last frame, as the matrices and wheel turns the velocity pass takes (both renderers): from this
 * frame's clip space back to the last one's.
 */
export class MotionStep {
  readonly reproject = new Matrix4();
  readonly reprojectRigid = new Matrix4();
  readonly toRigid = new Matrix4();
  readonly fromRigid = new Matrix4();
  readonly wheelCentre = wheelArray(() => new Vector3());
  readonly wheelTurn = wheelArray(() => new Vector4(1, 0, 0, 0));
  readonly wheelGain = wheelArray(() => 0);
  /** Half the shutter's share of the frame. */
  gain = 0;
  /** Last frame's camera (view, projection, place) and car pose; `fresh` until a first frame is in. */
  private readonly lastView = new Matrix4();
  private readonly lastProj = new Matrix4();
  private readonly lastPos = new Vector3();
  private readonly lastDir = new Vector3();
  private readonly lastRigid = new Matrix4();
  private fresh = true;
  private readonly m = new Matrix4();
  private readonly projInv = new Matrix4();
  private readonly pos = new Vector3();
  private readonly dir = new Vector3();

  /** Forget the last frame (a camera cut). */
  reset(): void {
    this.fresh = true;
  }

  /** Takes this frame in. False while nothing moves, or right after a cut: nothing to blur. */
  take(
    camera: PerspectiveCamera,
    rigid: Object3D | null,
    spin: MotionSpin | null,
    shutter: number,
    dt: number,
  ): boolean {
    camera.getWorldPosition(this.pos);
    camera.getWorldDirection(this.dir);
    let draw = !this.fresh && dt > 1e-4 && shutter > 0;
    if (draw) {
      const cut =
        this.pos.distanceTo(this.lastPos) > CUT_SPEED * Math.max(dt, 1 / 240) ||
        this.dir.angleTo(this.lastDir) > CUT_TURN;
      if (cut) draw = false;
    }
    if (draw) {
      // This frame's clip space -> the world -> the last frame's clip space, in doubles (the camera sits kilometres
      // from the origin; only the small step between the frames goes to the shader).
      this.projInv.copy(camera.projectionMatrixInverse);
      const world = this.m
        .multiplyMatrices(this.lastView, camera.matrixWorld)
        .premultiply(this.lastProj)
        .multiply(this.projInv);
      this.reproject.copy(world);
      let still = isIdentity(world);
      if (rigid) {
        const car = this.m
          .copy(rigid.matrixWorld)
          .invert()
          .premultiply(this.lastRigid)
          .premultiply(this.lastView)
          .multiply(camera.matrixWorld)
          .premultiply(this.lastProj)
          .multiply(this.projInv);
        this.reprojectRigid.copy(car);
        still &&= isIdentity(car);
        // The same in two steps, by way of the car's own space (its wheels turn there).
        this.toRigid
          .copy(rigid.matrixWorld)
          .invert()
          .multiply(camera.matrixWorld)
          .multiply(this.projInv);
        this.fromRigid
          .multiplyMatrices(this.lastView, this.lastRigid)
          .premultiply(this.lastProj);
        const centres = this.wheelCentre;
        const turns = this.wheelTurn;
        const gains = this.wheelGain;
        for (let i = 0; i < WHEELS; i++) {
          const wheel = spin?.wheels[i];
          const turn = wheel?.turn ?? 0;
          const step = Math.max(-SPIN_STEP, Math.min(SPIN_STEP, turn));
          gains[i] = Math.abs(step) > 1e-5 ? turn / step : 0;
          if (!wheel) continue;
          centres[i].copy(wheel.centre);
          // Back in time: against the turn.
          turns[i].set(wheel.axis.x, wheel.axis.y, wheel.axis.z, -step);
          if (gains[i] !== 0) still = false;
        }
      }
      if (still) draw = false;
    }
    this.lastView.copy(camera.matrixWorldInverse);
    this.lastProj.copy(camera.projectionMatrix);
    this.lastPos.copy(this.pos);
    this.lastDir.copy(this.dir);
    if (rigid) this.lastRigid.copy(rigid.matrixWorld);
    this.fresh = false;
    this.gain = 0.5 * Math.min(MAX_EXPOSURE, shutter / dt);
    return draw;
  }
}

/** Whatever of the car writes no depth of its own (glows, prints), hidden while `draw` runs. */
export function withSolidParts(rigid: Object3D, draw: () => void): void {
  hidden.length = 0;
  rigid.traverse((o) => {
    if (!o.visible) return;
    const mesh = o as Mesh;
    if (mesh.isMesh) {
      const mat = mesh.material;
      // Whatever writes depth is the car's surface in the picture's depth too (its glass as well). One such
      // material is enough: a tyre's second one is the print on its sidewall, which writes none.
      const solid = Array.isArray(mat)
        ? mat.some((m) => m.visible && m.depthWrite)
        : mat.depthWrite;
      if (solid) return;
    } else if (
      !(o as { isPoints?: boolean }).isPoints &&
      !(o as { isLine?: boolean }).isLine &&
      !(o as { isSprite?: boolean }).isSprite
    )
      return;
    o.visible = false;
    hidden.push(o);
  });
  draw();
  for (const o of hidden) o.visible = true;
  hidden.length = 0;
}
const hidden: Object3D[] = [];

export class MotionBlur {
  /** Shows the velocities instead of the picture (red / green: a pixel's own, blue: its neighbourhood's longest). */
  debug = false;
  private readonly quad = new FullScreenQuad();
  private readonly vel: WebGLRenderTarget;
  private readonly tile: WebGLRenderTarget;
  private readonly tileN: WebGLRenderTarget;
  private readonly half: WebGLRenderTarget;
  private frame = 0;
  private readonly mask: WebGLRenderTarget;
  private readonly maskScene = new Scene();
  /** The mask's two materials: depth only (the whole car), then a flag in the colour (what turns with the wheels). */
  private readonly maskDepth = new MeshBasicMaterial({
    colorWrite: false,
    side: DoubleSide,
  });
  private readonly maskFlag = new MeshBasicMaterial({
    color: 0xffffff,
    side: DoubleSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  private readonly clearColor = new Color();
  private readonly step = new MotionStep();
  private readonly velocity = quadMaterial(VELOCITY, {
    tDepth: { value: null },
    tMask: { value: null },
    tSpin: { value: null },
    reproject: { value: this.step.reproject },
    reprojectRigid: { value: this.step.reprojectRigid },
    toRigid: { value: this.step.toRigid },
    fromRigid: { value: this.step.fromRigid },
    wheelCentre: { value: this.step.wheelCentre },
    wheelTurn: { value: this.step.wheelTurn },
    wheelGain: { value: this.step.wheelGain },
    depthUvScale: { value: new Vector2(1, 1) },
    size: { value: new Vector2(1, 1) },
    gain: { value: 0 },
    maxPx: { value: 1 },
    near: { value: 0.1 },
    far: { value: 1000 },
  });
  private readonly tileMax = quadMaterial(TILE_MAX, {
    tVel: { value: null },
    texel: { value: new Vector2() },
    k: { value: 1 },
  });
  private readonly neighbourMax = quadMaterial(NEIGHBOUR_MAX, {
    tTile: { value: null },
    texel: { value: new Vector2() },
  });
  private readonly halve = quadMaterial(HALF, {
    tDiffuse: { value: null },
    texel: { value: new Vector2() },
    display: { value: 0 },
  });
  private readonly gather = quadMaterial(GATHER, {
    tDiffuse: { value: null },
    tHalf: { value: null },
    frame: { value: 0 },
    tVel: { value: null },
    tTile: { value: null },
    texel: { value: new Vector2() },
    tileTexel: { value: new Vector2() },
    k: { value: 1 },
    display: { value: 0 },
    debug: { value: 0 },
  });
  /** Tile size = longest streak (px). */
  private k = 1;
  /** `rigid`: what moves by itself as one body (the car); null = none. `spin`: what turns on it (its wheels). */
  constructor(
    private rigid: Object3D | null,
    private spin: MotionSpin | null = null,
  ) {
    const target = (): WebGLRenderTarget => {
      const t = new WebGLRenderTarget(1, 1, {
        type: HalfFloatType,
        depthBuffer: false,
        minFilter: NearestFilter,
        magFilter: NearestFilter,
      });
      return t;
    };
    this.vel = target();
    this.tile = target();
    this.tileN = target();
    this.half = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      depthBuffer: false,
    });
    this.mask = new WebGLRenderTarget(1, 1, {
      depthTexture: new DepthTexture(1, 1),
      minFilter: NearestFilter,
      magFilter: NearestFilter,
    });
    this.maskScene.matrixWorldAutoUpdate = false;
  }

  setRigid(rigid: Object3D | null, spin: MotionSpin | null = null): void {
    this.rigid = rigid;
    this.spin = spin;
    this.step.reset();
  }

  /** Forget the last frame (a camera cut). */
  reset(): void {
    this.step.reset();
  }

  setSize(w: number, h: number): void {
    this.k = Math.max(4, Math.round(MAX_BLUR * h));
    this.vel.setSize(w, h);
    this.mask.setSize(w, h);
    const tw = Math.ceil(w / this.k);
    const th = Math.ceil(h / this.k);
    this.half.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.halve.uniforms.texel.value.set(1 / w, 1 / h);
    this.tile.setSize(tw, th);
    this.tileN.setSize(tw, th);
    this.velocity.uniforms.size.value.set(w, h);
    this.velocity.uniforms.maxPx.value = this.k;
    this.tileMax.uniforms.texel.value.set(1 / w, 1 / h);
    this.tileMax.uniforms.k.value = this.k;
    this.neighbourMax.uniforms.texel.value.set(1 / tw, 1 / th);
    this.gather.uniforms.texel.value.set(1 / w, 1 / h);
    this.gather.uniforms.tileTexel.value.set(1 / tw, 1 / th);
    this.gather.uniforms.k.value = this.k;
  }

  private pass(
    r: WebGLRenderer,
    material: ShaderMaterial,
    target: WebGLRenderTarget,
  ): void {
    r.setRenderTarget(target);
    this.quad.material = material;
    this.quad.render(r);
  }

  /**
   * The car's depth, alone (without its glows and other parts that leave the depth to what is behind them), and in the
   * colour a flag where what shows is a part that turns with the wheels.
   */
  private drawMask(r: WebGLRenderer, camera: PerspectiveCamera): void {
    const rigid = this.rigid;
    r.setRenderTarget(this.mask);
    const alpha = r.getClearAlpha();
    r.getClearColor(this.clearColor);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    r.setClearColor(this.clearColor, alpha);
    if (!rigid || !rigid.visible) return;
    // The car stays in the game's scene: the mask scene only lists it.
    const list = this.maskScene.children;
    withSolidParts(rigid, () => {
      list[0] = rigid;
      this.maskScene.overrideMaterial = this.maskDepth;
      r.render(this.maskScene, camera);
      list.length = 0;
      if (this.spin) {
        for (const o of this.spin.meshes) if (o.visible) list.push(o);
        if (list.length > 0) {
          const auto = r.autoClear;
          r.autoClear = false;
          this.maskScene.overrideMaterial = this.maskFlag;
          r.render(this.maskScene, camera);
          r.autoClear = auto;
          list.length = 0;
        }
      }
    });
  }

  /**
   * Blur `src` into `dst` by the camera's and the car's move since the last call, `dt` s ago, as seen through a
   * shutter open for `shutter` s. Returns false (and draws nothing) while nothing moves or right after a cut.
   */
  render(
    r: WebGLRenderer,
    src: Texture,
    dst: WebGLRenderTarget,
    depth: Texture,
    depthUvScale: Vector2,
    camera: PerspectiveCamera,
    shutter: number,
    dt: number,
    display: boolean,
  ): boolean {
    const u = this.velocity.uniforms;
    if (!this.step.take(camera, this.rigid, this.spin, shutter, dt))
      return false;

    this.drawMask(r, camera);
    u.tDepth.value = depth;
    u.tMask.value = this.mask.depthTexture;
    u.tSpin.value = this.mask.texture;
    u.depthUvScale.value.copy(depthUvScale);
    u.gain.value = this.step.gain;
    u.near.value = camera.near;
    u.far.value = camera.far;
    this.pass(r, this.velocity, this.vel);
    this.tileMax.uniforms.tVel.value = this.vel.texture;
    this.pass(r, this.tileMax, this.tile);
    this.neighbourMax.uniforms.tTile.value = this.tile.texture;
    this.pass(r, this.neighbourMax, this.tileN);
    this.halve.uniforms.tDiffuse.value = src;
    this.halve.uniforms.display.value = display ? 1 : 0;
    this.pass(r, this.halve, this.half);
    const g = this.gather.uniforms;
    this.frame = (this.frame + 1) % 64;
    g.frame.value = this.frame;
    g.tHalf.value = this.half.texture;
    g.tDiffuse.value = src;
    g.tVel.value = this.vel.texture;
    g.tTile.value = this.tileN.texture;
    g.display.value = display ? 1 : 0;
    g.debug.value = this.debug ? 1 : 0;
    this.pass(r, this.gather, dst);
    return true;
  }

  dispose(): void {
    for (const t of [this.vel, this.tile, this.tileN, this.half, this.mask])
      t.dispose();
    this.mask.depthTexture?.dispose();
    for (const m of [
      this.velocity,
      this.halve,
      this.tileMax,
      this.neighbourMax,
      this.gather,
    ])
      m.dispose();
    this.maskDepth.dispose();
    this.maskFlag.dispose();
    this.quad.dispose();
  }
}

function wheelArray<T>(make: () => T): T[] {
  return Array.from({ length: WHEELS }, make);
}

/** True for a matrix that moves no pixel by a visible amount. */
function isIdentity(m: Matrix4): boolean {
  const e = m.elements;
  for (let i = 0; i < 16; i++)
    if (Math.abs(e[i] - (i % 5 === 0 ? 1 : 0)) > 2e-5) return false;
  return true;
}
