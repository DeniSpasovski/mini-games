import {
  type Camera,
  DepthTexture,
  DoubleSide,
  HalfFloatType,
  LinearFilter,
  type Material,
  type Mesh,
  MeshDepthMaterial,
  NearestFilter,
  NoBlending,
  type Object3D,
  OrthographicCamera,
  type Scene,
  ShaderMaterial,
  type Side,
  UnsignedIntType,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { AO_LAYER } from './layers';
import { urlParam } from './url-param';
import { worldUniforms } from './world-shading';

/**
 * Ground occlusion (height-field ambient occlusion, as large outdoor engines do it): the sky light the things standing
 * on the ground shut out round their feet - arch pillars, barriers, walls, people, cars, props, rocks, logs. Without it
 * everything looks pasted on: the sun's shadow falls to one side only, and the shade round a foot is as bright as open
 * ground.
 *
 * How: every so often (the car moved `MOVE` m, or `EVERY` frames passed, so streamed-in props join) a box of `SIZE` m
 * round the car is drawn three times from straight above / below into small depth maps: the ground (terrain, roads:
 * non-instanced `RALLY_GROUND` meshes) seen from above, and the shadow casters standing on it seen from above (their
 * tops) and from below (their undersides, so an arch's beam or a bridge deck is a slab in the air, not a wall). A pass
 * then works out, per texel, how much of the sky a point on the ground there sees past those slabs (cosine weighted,
 * `DIRS` directions x `STEPS` steps out to `RADIUS` m), and a blur smooths it. Every lit material reads one texel
 * (`GROUND_AO` in engine/world-shading.ts): the ground at its own spot, anything else a little out from its face, fading
 * out over its first `0.6` m above the ground. Only the sky (indirect) light is dimmed; the sun has its shadow maps.
 * Trees are left out (the forest floor has its own shade: `GroundTint.shade`), so is the player's car (its contact
 * shadow).
 *
 * `?groundao=0` turns it off, `?groundao=<k>` sets its strength (default 1). Medium and High.
 */

/** Box side (m) and texels across: ~12.5 cm a texel. */
const SIZE = 64;
const RES = 512;
/** Recentre after the car moved this far (m), and redraw at least this often (frames): props stream in near the car. */
const MOVE = 6;
const EVERY = 90;
/** How far round a point an object occludes it (m), and the sampling. */
const RADIUS = 3;
const DIRS = 12;
const STEPS = 8;
/** The depth cameras sit this far above / below the car and see this deep (m). */
const ABOVE = 150;
const RANGE = 400;

/** `?groundao=<k>`: strength; 0 off, -1 shows the occlusion alone. */
export const GROUND_AO_STRENGTH = Number(urlParam('groundao') ?? 1);

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }`;

/**
 * Sky seen from the ground (R) and the ground's height (G), per texel. uv = ((x - x0) / SIZE, (z - z0) / SIZE); the
 * maps seen from above are flipped in v (their camera's up is -z).
 */
const OCCLUSION_FRAG = /* glsl */ `
  uniform sampler2D tBase;
  uniform sampler2D tTop;
  uniform sampler2D tBottom;
  uniform float topY;
  uniform float bottomY;
  uniform float range;
  uniform float size;
  varying vec2 vUv;
  float baseAt( vec2 u ) { return topY - textureLod( tBase, vec2( u.x, 1.0 - u.y ), 0.0 ).r * range; }
  float topAt( vec2 u ) { return topY - textureLod( tTop, vec2( u.x, 1.0 - u.y ), 0.0 ).r * range; }
  float bottomAt( vec2 u ) { return bottomY + textureLod( tBottom, u, 0.0 ).r * range; }
  float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
  void main() {
    float bz = texture( tBase, vec2( vUv.x, 1.0 - vUv.y ) ).r;
    float hg = baseAt( vUv );
    if ( bz >= 1.0 ) { gl_FragColor = vec4( 1.0, hg, 0.0, 1.0 ); return; }
    float occ = 0.0;
    float turn = ign( gl_FragCoord.xy ) * ${((2 * Math.PI) / DIRS).toFixed(6)};
    for ( int d = 0; d < ${DIRS}; d++ ) {
      float a = turn + float( d ) * ${((2 * Math.PI) / DIRS).toFixed(6)};
      vec2 dir = vec2( cos( a ), sin( a ) );
      float m = 0.0;
      for ( int s = 1; s <= ${STEPS}; s++ ) {
        float f = float( s ) / ${STEPS.toFixed(1)};
        float dist = 0.06 + ${RADIUS.toFixed(2)} * f * f;
        vec2 u = vUv + dir * ( dist / size );
        float t = topAt( u );
        // Only something standing on its own ground counts (not the next bank of the terrain or road).
        if ( t > baseAt( u ) + 0.05 ) {
          float h2 = t - hg;
          float h1 = max( bottomAt( u ), hg ) - hg;
          if ( h2 > 0.0 ) {
            // sin^2 of the elevation: the share of a level face's sky light below that height, in this direction.
            float s2 = h2 * h2 / ( h2 * h2 + dist * dist );
            float s1 = h1 * h1 / ( h1 * h1 + dist * dist );
            m = max( m, s2 - s1 );
          }
        }
      }
      occ += m;
    }
    gl_FragColor = vec4( 1.0 - occ / ${DIRS.toFixed(1)}, hg, 0.0, 1.0 );
  }`;

/** 3 x 3 tent blur of the sky share (the rotated directions' grain); the height is kept. */
const BLUR_FRAG = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 texel;
  varying vec2 vUv;
  void main() {
    vec4 c = texture( tSrc, vUv );
    float sum = c.r * 4.0;
    float w = 4.0;
    for ( int y = -1; y <= 1; y++ )
      for ( int x = -1; x <= 1; x++ ) {
        if ( x == 0 && y == 0 ) continue;
        float k = ( x == 0 || y == 0 ) ? 2.0 : 1.0;
        sum += texture( tSrc, vUv + vec2( x, y ) * texel ).r * k;
        w += k;
      }
    gl_FragColor = vec4( sum / w, c.g, 0.0, 1.0 );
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

function depthTarget(): WebGLRenderTarget {
  const t = new WebGLRenderTarget(RES, RES, {
    depthBuffer: true,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  t.depthTexture = new DepthTexture(RES, RES, UnsignedIntType);
  t.depthTexture.minFilter = NearestFilter;
  t.depthTexture.magFilter = NearestFilter;
  return t;
}

function isGround(m: Material | Material[]): boolean {
  const d = (Array.isArray(m) ? m[0] : m)?.defines;
  return !!d && d.RALLY_GROUND !== undefined && d.RALLY_FOLIAGE === undefined;
}

function isSolid(m: Material | Material[]): boolean {
  const mm = Array.isArray(m) ? m[0] : m;
  return !!mm && !mm.transparent;
}

type Drawn = Mesh & { isInstancedMesh?: boolean };

export class GroundAO {
  private readonly base = depthTarget();
  private readonly top = depthTarget();
  private readonly bottom = depthTarget();
  private readonly raw = new WebGLRenderTarget(RES, RES, {
    type: HalfFloatType,
    depthBuffer: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  });
  private readonly out = this.raw.clone();
  private readonly fsq = new FullScreenQuad();
  private readonly occlusion = quad(OCCLUSION_FRAG, {
    tBase: { value: this.base.depthTexture },
    tTop: { value: this.top.depthTexture },
    tBottom: { value: this.bottom.depthTexture },
    topY: { value: 0 },
    bottomY: { value: 0 },
    range: { value: RANGE },
    size: { value: SIZE },
  });
  private readonly blur = quad(BLUR_FRAG, {
    tSrc: { value: this.raw.texture },
    texel: { value: new Vector2(1 / RES, 1 / RES) },
  });
  private readonly down = new OrthographicCamera(
    -SIZE / 2,
    SIZE / 2,
    SIZE / 2,
    -SIZE / 2,
    0,
    RANGE,
  );
  private readonly up = new OrthographicCamera(
    -SIZE / 2,
    SIZE / 2,
    SIZE / 2,
    -SIZE / 2,
    0,
    RANGE,
  );
  private readonly depth = new MeshDepthMaterial();
  private cx = Number.NaN;
  private cz = 0;
  private age = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    /** Subtrees never drawn into the maps (the trees, the player's car, the horizon). */
    private readonly skip: () => (Object3D | undefined)[],
    /** 0 = off (no redraws), -1 = the debug view (`?groundao=`); the perf panel's "Ground occlusion" slider. */
    public strength = GROUND_AO_STRENGTH,
  ) {
    this.down.layers.set(AO_LAYER);
    this.up.layers.set(AO_LAYER);
    this.out.texture.name = 'ground occlusion';
    worldUniforms.wsGroundAO.value = this.out.texture;
  }

  /**
   * The load's warm-up: one redraw so this pass's own depth programs (the scene's fog, this target) link behind the
   * loading screen. The next `update` draws again.
   */
  warm(scene: Scene, x: number, y: number, z: number): void {
    this.cx = Number.NaN;
    this.update(scene, x, y, z);
    this.cx = Number.NaN;
  }

  /** Redraw round `focus` when it moved `MOVE` m since the last one, or every `EVERY` frames. */
  update(scene: Scene, x: number, y: number, z: number): void {
    if (this.strength === 0) {
      this.off();
      return;
    }
    const texel = SIZE / RES;
    const moved = Number.isNaN(this.cx)
      ? Infinity
      : Math.hypot(x - this.cx, z - this.cz);
    if (!(moved > MOVE) && ++this.age < EVERY) return;
    this.age = 0;
    // On the texel grid, so a recentre doesn't shift the texels (no crawl).
    this.cx = Math.round(x / texel) * texel;
    this.cz = Math.round(z / texel) * texel;
    const topY = y + ABOVE;
    const bottomY = y + ABOVE - RANGE;
    this.down.position.set(this.cx, topY, this.cz);
    this.down.up.set(0, 0, -1);
    this.down.lookAt(this.cx, topY - 1, this.cz);
    this.down.updateMatrixWorld();
    this.up.position.set(this.cx, bottomY, this.cz);
    this.up.up.set(0, 0, 1);
    this.up.lookAt(this.cx, bottomY + 1, this.cz);
    this.up.updateMatrixWorld();

    const ground: Drawn[] = [];
    const casters: Drawn[] = [];
    const skip = new Set(this.skip().filter((o) => !!o));
    const walk = (o: Object3D): void => {
      if (!o.visible || skip.has(o)) return;
      const m = o as Drawn;
      // Lights stay in these renders: without them every depth material would need another program.
      if ((o as { isLight?: boolean }).isLight) o.layers.enable(AO_LAYER);
      else if (m.isMesh && o.layers.isEnabled(0)) {
        if (!m.isInstancedMesh && isGround(m.material)) ground.push(m);
        else if (m.castShadow && isSolid(m.material)) casters.push(m);
      }
      for (const c of o.children) walk(c);
    };
    walk(scene);

    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAuto = r.shadowMap.autoUpdate;
    const prevClear = r.autoClear;
    const prevBg = scene.background;
    const prevOverride = scene.overrideMaterial;
    const prevFog = scene.fog;
    r.shadowMap.autoUpdate = false;
    r.autoClear = true;
    scene.background = null;
    scene.overrideMaterial = null;
    // As the shadow pass draws: a depth material first drawn here with the fog on would link a fogged program of its
    // own, mid-stage (people close up, whose lazy buckets bring new materials).
    scene.fog = null;
    const mats = new Map<Drawn, Material | Material[]>();
    // Seen from straight above / below, both faces: a caster's shadow material often draws only its back faces.
    const sides = new Map<Material, Side>();
    // Drawn by layer, not by hiding the rest: what shows itself during a render (LOD levels, the parked fleet's
    // near / far split) would be drawn with its full material and compile a program mid-stage (0.4-3 s).
    const draw = (list: Drawn[], cam: Camera, target: WebGLRenderTarget) => {
      for (const m of list) {
        m.layers.enable(AO_LAYER);
        if (!mats.has(m)) mats.set(m, m.material);
        const d = (m.customDepthMaterial as Material) ?? this.depth;
        if (!sides.has(d)) sides.set(d, d.side);
        d.side = DoubleSide;
        m.material = d;
      }
      r.setRenderTarget(target);
      r.clear(true, true, false);
      r.render(scene, cam);
      for (const m of list) m.layers.disable(AO_LAYER);
    };
    draw(ground, this.down, this.base);
    draw(casters, this.down, this.top);
    draw(casters, this.up, this.bottom);
    for (const [d, side] of sides) d.side = side;

    for (const [m, mat] of mats) m.material = mat;
    scene.background = prevBg;
    scene.overrideMaterial = prevOverride;
    scene.fog = prevFog;

    const u = this.occlusion.uniforms;
    u.topY.value = topY;
    u.bottomY.value = bottomY;
    r.setRenderTarget(this.raw);
    this.fsq.material = this.occlusion;
    this.fsq.render(r);
    r.setRenderTarget(this.out);
    this.fsq.material = this.blur;
    this.fsq.render(r);

    r.setRenderTarget(prevTarget);
    r.shadowMap.autoUpdate = prevAuto;
    r.autoClear = prevClear;
    worldUniforms.wsGroundAOMap.value.set(
      this.cx - SIZE / 2,
      this.cz - SIZE / 2,
      1 / SIZE,
      this.strength,
    );
  }

  /**
   * Debug: a map as 8-bit RGBA and its box: `out` R sky share, G ground height; `base` / `top` / `bottom` R their height.
   * Heights in 1 m steps, the car's at 128.
   */
  readback(which: 'out' | 'base' | 'top' | 'bottom' = 'out'): {
    map: number[];
    pixels: Uint8Array;
  } {
    const t = new WebGLRenderTarget(RES, RES);
    const topY = this.occlusion.uniforms.topY.value as number;
    const y0 = topY - ABOVE;
    const src =
      which === 'out'
        ? this.out.texture
        : (this[which].depthTexture as DepthTexture);
    const m = quad(
      `uniform sampler2D tSrc; uniform float y0; uniform float topY; uniform float bottomY; uniform int mode;
       varying vec2 vUv;
       void main() {
         vec4 c = texture( tSrc, mode == 3 ? vUv : vec2( vUv.x, 1.0 - vUv.y ) );
         if ( mode == 0 ) c = texture( tSrc, vUv );
         float h = mode == 0 ? c.g : mode == 3 ? bottomY + c.r * ${RANGE.toFixed(1)} : topY - c.r * ${RANGE.toFixed(1)};
         gl_FragColor = vec4( mode == 0 ? c.r : ( h - y0 + 128.0 ) / 255.0, clamp( ( h - y0 ) * 10.0 + 128.0, 0.0, 255.0 ) / 255.0, 0.0, 1.0 );
       }`,
      {
        tSrc: { value: src },
        y0: { value: y0 },
        topY: { value: topY },
        bottomY: { value: this.occlusion.uniforms.bottomY.value },
        mode: { value: ['out', 'base', 'top', 'bottom'].indexOf(which) },
      },
    );
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(t);
    this.fsq.material = m;
    this.fsq.render(r);
    const pixels = new Uint8Array(RES * RES * 4);
    r.readRenderTargetPixels(t, 0, 0, RES, RES, pixels);
    r.setRenderTarget(prev);
    t.dispose();
    m.dispose();
    return { map: worldUniforms.wsGroundAOMap.value.toArray(), pixels };
  }

  /** A new strength (0 = off), shown from the next frame. */
  setStrength(v: number): void {
    this.strength = v;
    if (v === 0) this.off();
    else if (!Number.isNaN(this.cx)) worldUniforms.wsGroundAOMap.value.w = v;
  }

  /** Stop drawing it (and redraw from scratch when it comes back). */
  off(): void {
    worldUniforms.wsGroundAOMap.value.w = 0;
    this.cx = Number.NaN;
  }

  dispose(): void {
    this.off();
    worldUniforms.wsGroundAO.value = null;
    for (const t of [this.base, this.top, this.bottom, this.raw, this.out])
      t.dispose();
    this.occlusion.dispose();
    this.blur.dispose();
    this.depth.dispose();
    this.fsq.dispose();
  }
}
