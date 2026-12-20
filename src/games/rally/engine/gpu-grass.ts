import {
  BufferAttribute,
  Color,
  DataTexture,
  DoubleSide,
  FloatType,
  Group,
  InstancedBufferGeometry,
  Material,
  Mesh,
  MeshStandardMaterial,
  NearestFilter,
  RedFormat,
  RGBAFormat,
  Vector2,
  Vector3,
  Vector4,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';
import {
  GrassField,
  NEAR_TEXEL,
  NEAR_TILES,
  NEAR_WINDOW,
  TEXEL,
  TILE,
  TILES,
  WINDOW,
} from '../world/gpu-grass-field';
import type { TerrainJobs } from '../world/terrain-jobs';
import { CELLS, GRASS_SHEET, cardColor, cellRect, plantSheet } from './grass';
import { groundLitCard, worldUniforms } from './world-shading';

/**
 * GPU-placed grass prototype (`?grass=gpu`). One instanced draw per distance ring: instance = a cell of a world grid
 * round the camera, everything else (jitter, rotation, size, sheet, cell) a hash of that world cell in the vertex
 * shader, so nothing is rebuilt while driving and nothing swims. Height and cover come from a toroidal float texture
 * (world/gpu-grass-field.ts) filled a tile at a time.
 */

interface Ring {
  /** Grid cell (m), shown from r0 to r1 from the camera (cross-faded by a per-plant hash). */
  cell: number;
  r0: number;
  r1: number;
  planes: number;
  /** Card width and height, x the near ring's. */
  wide: number;
  tall: number;
}

const RINGS: Record<string, Ring[]> = {
  high: [
    { cell: 0.7, r0: 0, r1: 48, planes: 3, wide: 1, tall: 1 },
    { cell: 1.35, r0: 48, r1: 135, planes: 2, wide: 1.45, tall: 1.1 },
    { cell: 3, r0: 135, r1: 340, planes: 1, wide: 3, tall: 1.15 },
  ],
  medium: [
    { cell: 0.9, r0: 0, r1: 35, planes: 3, wide: 1.1, tall: 1 },
    { cell: 2, r0: 35, r1: 90, planes: 2, wide: 1.8, tall: 1.05 },
    { cell: 4, r0: 90, r1: 220, planes: 1, wide: 3.6, tall: 1.15 },
  ],
  low: [
    { cell: 1.1, r0: 0, r1: 30, planes: 2, wide: 1.2, tall: 1 },
    { cell: 2.6, r0: 30, r1: 80, planes: 1, wide: 2.2, tall: 1.05 },
  ],
};

const KINDS = ['dry', 'green', 'spring'] as const;
/** Tiles of one window out in the worker at once. */
const MAX_ASKED = 2;
/** The camera moved further than this between two updates (m): a jump. */
const JUMP = 40;
/** A near height texel that holds none. */
const NO_HEIGHT = -100000;

const VERTEX_PARS = /* glsl */ `
uniform highp sampler2D ggGround;
uniform highp sampler2D ggNear;
uniform vec4 ggRing;
uniform vec4 ggCard;
uniform vec3 ggCam;
uniform vec2 ggFwd;
uniform float ggBoost;
uniform float ggDensity;
uniform float ggGreen;
uniform vec4 ggCells[ 12 ];
uniform float ggTime;
uniform vec4 ggWind;
uniform vec3 ggRuleTint[ 2 ];
uniform vec2 ggRuleSize;
attribute float ggPlane;
flat out float vGgKind;
out vec3 vGgRoot;
out vec2 vGgUv;
uint ggHash( uvec2 p, uint s ) {
	uint h = p.x * 1597334677u ^ p.y * 3812015801u ^ s * 2654435761u;
	h = ( h ^ ( h >> 15u ) ) * 2246822519u;
	h = ( h ^ ( h >> 13u ) ) * 3266489917u;
	return h ^ ( h >> 16u );
}
float ggRand( uvec2 p, uint s ) { return float( ggHash( p, s ) >> 8u ) / 16777216.0; }
/** Value noise in -1..1, lattice 1. */
float ggNoise( vec2 p ) {
	vec2 i = floor( p ), f = p - i;
	f = f * f * ( 3.0 - 2.0 * f );
	uvec2 c = uvec2( ivec2( i ) + 1048576 );
	float a = ggRand( c, 31u ), b = ggRand( c + uvec2( 1u, 0u ), 31u ), d = ggRand( c + uvec2( 0u, 1u ), 31u ), e = ggRand( c + uvec2( 1u, 1u ), 31u );
	return mix( mix( a, b, f.x ), mix( d, e, f.x ), f.y ) * 2.0 - 1.0;
}
// (whole numbers: a float mod can give the window size itself; made positive first, % of a negative is undefined)
float ggNearTexel( ivec2 t ) { return texelFetch( ggNear, ( t + ${NEAR_WINDOW * 4096} ) % ${NEAR_WINDOW}, 0 ).r; }
vec4 ggTexel( ivec2 t ) { return texelFetch( ggGround, ( t + ${WINDOW * 1024} ) % ${WINDOW}, 0 ); }
`;

const VERTEX_MAIN = /* glsl */ `
{
	// ring: x cell (m), y r0, z r1, w grid side (cells)
	int side = int( ggRing.w );
	ivec2 cell = ivec2( floor( ggCam.xz / ggRing.x ) ) - side / 2 + ivec2( gl_InstanceID % side, gl_InstanceID / side );
	uvec2 id = uvec2( cell + 1048576 );
	vec2 p = ( vec2( cell ) + vec2( ggRand( id, 1u ), ggRand( id, 2u ) ) ) * ggRing.x;
	vec2 rel = p - ggCam.xz;
	float d = length( rel );
	float dj = d + ( ggRand( id, 3u ) - 0.5 ) * 0.16 * max( ggRing.y, 20.0 );
	transformed = vec3( 0.0 );
	vGgKind = 0.0;
	vGgRoot = vec3( 1.0 );
	vGgUv = vec2( 0.0 );
	if ( dj >= ggRing.y && dj < ggRing.z && ( d < 12.0 || dot( rel, ggFwd ) > -0.2 * d - 4.0 ) ) {
		vec2 g = p / ${TEXEL}.0 - 0.5;
		ivec2 g0 = ivec2( floor( g ) );
		vec2 f = g - vec2( g0 );
		vec4 a = ggTexel( g0 ), b = ggTexel( g0 + ivec2( 1, 0 ) ), c = ggTexel( g0 + ivec2( 0, 1 ) ), e = ggTexel( g0 + ivec2( 1, 1 ) );
		vec4 s = mix( mix( a, b, f.x ), mix( c, e, f.x ), f.y );
		// Near the camera the height of the 1 m window (the 2 m texels miss banks and ditch lips).
		if ( d < 60.0 ) {
			vec2 n = p / ${NEAR_TEXEL}.0 - 0.5;
			ivec2 n0 = ivec2( floor( n ) );
			vec2 nf = n - vec2( n0 );
			vec4 h4 = vec4( ggNearTexel( n0 ), ggNearTexel( n0 + ivec2( 1, 0 ) ), ggNearTexel( n0 + ivec2( 0, 1 ) ), ggNearTexel( n0 + ivec2( 1, 1 ) ) );
			// (a blanked tile holds no heights: the 2 m ones then)
			if ( all( greaterThan( h4, vec4( ${NO_HEIGHT / 2}.0 ) ) ) ) s.r = mix( mix( h4.x, h4.y, nf.x ), mix( h4.z, h4.w, nf.x ), nf.y );
		}
		// The extra grass along the road (quality grassNear), as the scattered grass had it.
		float boost = 1.0 + ( ggBoost - 1.0 ) * ( 1.0 - smoothstep( 17.0, 23.0, s.a ) );
		if ( s.a > 0.6 && ggRand( id, 4u ) < s.g * ggDensity * boost * ggRing.x * ggRing.x ) {
			float kind = ggRand( id, 5u ) * s.g < s.b ? 0.0 : ggGreen;
			// Meadow patches (world/meadow-patches.ts): yellower dry drifts, deeper green lush ones.
			float patchN = ggNoise( p / 26.0 ) * 0.85 + ggNoise( p / 9.0 + vec2( 41.3, -17.9 ) ) * 0.45;
			float dryP = smoothstep( 0.08, 0.5, patchN ), lushP = smoothstep( -0.08, -0.5, patchN );
			// In a lush spot the last card of a straw tuft is a low green one (the two-variant straw).
			bool under = kind == 0.0 && PLANES_GT1 && ggPlane == float( PLANES_ - 1 ) && ggRand( id, 11u ) > smoothstep( -0.45, 0.45, patchN ) * 0.5 + 0.45;
			if ( under ) kind = 1.0;
			vec3 gain = ( 1.0 + vec3( 0.32, 0.1, -0.32 ) * dryP + vec3( -0.24, -0.07, -0.3 ) * lushP ) * ( 1.0 + ggNoise( p / 14.0 ) * 0.12 );
			if ( under ) gain = mix( vec3( 1.0 ), gain, 0.3 ) * vec3( 2.0, 1.55, 1.1 );
			gain *= ( 0.84 + 0.32 * ggRand( id, 12u ) ) * ggRuleTint[ under || kind == 0.0 ? 0 : 1 ];
			int pick = int( kind ) * 4 + int( ggRand( id, 6u + uint( ggPlane ) ) * 3.999 );
			// (round the rules' mean scale: straw x, green y)
			float scale = ( 0.67 + 0.66 * ggRand( id, 7u ) ) * ( kind == 0.0 ? ggRuleSize.x : ggRuleSize.y );
			float w = ggCard.x * ggCard.z * scale;
			// kind 0 (straw) stands taller than the fresh tufts
			// (the verge's knee-high seeding straw stands by the road)
			float h = ( kind == 0.0 ? 0.64 : 0.49 ) * ( under ? 0.55 : 1.0 ) * ( s.a < 3.5 && ggRand( id, 13u ) < 0.4 ? 1.5 : 1.0 ) * ggCard.y * scale * ( 1.0 - smoothstep( ggCard.w - 40.0, ggCard.w, d ) );
			float turn = ggRand( id, 8u ) * 3.14159 + ggPlane * 3.14159 / float( PLANES_ );
			// one card only: face the camera (a little off, so the rows do not comb)
			if ( PLANES_ == 1 ) turn = atan( rel.x, -rel.y ) + ( ggRand( id, 8u ) - 0.5 ) * 0.9;
			vec2 across = vec2( cos( turn ), sin( turn ) );
			float top = position.y;
			float ph = ggTime * ggWind.w + dot( p, vec2( 0.071, 0.093 ) );
			vec2 sway = vec2( sin( ph ) + 0.35 * sin( ph * 2.7 + 1.3 ), 0.6 * cos( ph * 0.83 + 0.4 ) )
				* 0.1 * ggWind.z * ( 0.65 + 0.35 * sin( ggTime * 0.31 ) ) * h * h * top * top * step( d, 120.0 );
			transformed = vec3( p.x + across.x * position.x * w + sway.x, s.r - 0.05 + top * h, p.y + across.y * position.x * w + sway.y );
			vGgKind = kind;
			vGgRoot = gain * ( 0.92 + 0.12 * ggRand( id, 9u ) ) * ( 0.7 + 0.3 * min( 1.0, top / 0.6 ) );
			vec4 r = ggCells[ pick ];
			float u = ggRand( id, 10u + uint( ggPlane ) ) < 0.5 ? 1.0 - uv.x : uv.x;
			vGgUv = mix( r.xy, r.zw, vec2( u, uv.y ) );
		}
	}
}
`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D ggGreenMap;
uniform sampler2D ggSpringMap;
uniform vec3 ggTint[ 3 ];
flat in float vGgKind;
in vec3 vGgRoot;
in vec2 vGgUv;
`;

const FRAGMENT_MAP = /* glsl */ `
{
	vec2 dx = dFdx( vGgUv ), dy = dFdy( vGgUv );
	int kind = int( vGgKind + 0.5 );
	vec4 t = kind == 0 ? textureGrad( map, vGgUv, dx, dy )
		: kind == 1 ? textureGrad( ggGreenMap, vGgUv, dx, dy ) : textureGrad( ggSpringMap, vGgUv, dx, dy );
	diffuseColor *= vec4( t.rgb * ggTint[ kind ] * vGgRoot, t.a );
}
`;

/** A card of `planes` quads: position x in -0.5..0.5, y 0..1; `ggPlane` = which quad. */
function cardGeometry(planes: number, count: number): InstancedBufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const plane: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < planes; k++) {
    const v0 = k * 4;
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      pos.push(u - 0.5, v, 0);
      uv.push(u, v);
      plane.push(k);
    }
    index.push(v0, v0 + 1, v0 + 2, v0 + 2, v0 + 1, v0 + 3);
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute(
    'normal',
    new BufferAttribute(
      new Float32Array(pos.map((_, i) => (i % 3 === 1 ? 1 : 0))),
      3,
    ),
  );
  g.setAttribute('ggPlane', new BufferAttribute(new Float32Array(plane), 1));
  g.setIndex(index);
  g.instanceCount = count;
  return g;
}

/** A toroidal window of tiles round the camera in a float texture, filled a tile at a time. */
class Layer {
  readonly texture: DataTexture;
  readonly data: Float32Array;
  private readonly tileTex: DataTexture;
  /** The world tile each window slot holds, and the one asked of the worker. */
  private readonly held = new Map<number, string>();
  readonly asked = new Map<number, string>();
  private readonly at = new Vector2();

  constructor(
    private readonly renderer: WebGLRenderer,
    readonly near: boolean,
    private readonly texel: number,
    private readonly tiles: number,
  ) {
    const channels = near ? 1 : 4;
    const float = (data: Float32Array, size: number) => {
      const t = new DataTexture(
        data,
        size,
        size,
        near ? RedFormat : RGBAFormat,
        FloatType,
      );
      t.minFilter = t.magFilter = NearestFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      return t;
    };
    const size = TILE * tiles;
    this.data = new Float32Array(TILE * TILE * channels);
    this.texture = float(new Float32Array(size * size * channels), size);
    this.tileTex = float(this.data, TILE);
    renderer.initTexture(this.texture);
  }

  /** `data` into window slot `slot`, now holding the world tile `key`. */
  put(slot: number, key: string): void {
    this.tileTex.needsUpdate = true;
    this.renderer.copyTextureToTexture(
      this.tileTex,
      this.texture,
      null,
      this.at.set(
        (slot % this.tiles) * TILE,
        Math.floor(slot / this.tiles) * TILE,
      ),
    );
    this.held.set(slot, key);
  }

  /** Nearest first: the window's tiles that are neither held nor asked for. */
  *missing(x: number, z: number) {
    const n = this.tiles;
    const span = TILE * this.texel;
    const cx = Math.floor(x / span);
    const cz = Math.floor(z / span);
    const half = n >> 1;
    for (let r = 0; r <= half; r++)
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          // (an even window has one tile less on the far side)
          if (n % 2 === 0 && (dx === half || dz === half)) continue;
          const tx = cx + dx;
          const tz = cz + dz;
          const slot = (((tz % n) + n) % n) * n + (((tx % n) + n) % n);
          const key = `${tx},${tz}`;
          if (this.held.get(slot) === key || this.asked.get(slot) === key)
            continue;
          yield { tx, tz, slot, key };
        }
  }

  /**
   * After a jump of the camera: every slot holding ground left behind is emptied (no cover; no near height), so
   * nothing stands on another place's ground while the tiles fill.
   */
  blankStale(x: number, z: number): void {
    const stale = [...this.missing(x, z)].filter((t) => this.held.has(t.slot));
    if (!stale.length) return;
    this.data.fill(this.near ? NO_HEIGHT : 0);
    for (const { slot } of stale) {
      this.put(slot, '');
      this.held.delete(slot);
    }
  }

  dispose(): void {
    this.texture.dispose();
    this.tileTex.dispose();
  }
}

export class GpuGrass {
  readonly group = new Group();
  /** The near heights first: what the car is on. */
  private readonly layers: [Layer, Layer];
  private readonly cam = { value: new Vector3() };
  private readonly fwd = { value: new Vector2(0, -1) };
  private readonly dir = new Vector3();
  private readonly materials: Material[] = [];
  /** ms spent filling tiles on this thread, and tiles filled (measurements). */
  readonly stats = { tiles: 0, ms: 0 };

  constructor(
    renderer: WebGLRenderer,
    private readonly field: GrassField,
    quality: {
      name: string;
      grassNear: number;
      detailDensity: number;
      antialias: boolean;
    },
    tints: {
      dry: number[];
      green: number[];
      size: { dry: number; green: number };
      spring: boolean;
    },
    /** The terrain worker; tiles are filled on this thread until it is ready, at load, and if it fails. */
    private readonly jobs?: TerrainJobs,
  ) {
    this.group.name = 'gpu grass';
    const near = new Layer(renderer, true, NEAR_TEXEL, NEAR_TILES);
    const far = new Layer(renderer, false, TEXEL, TILES);
    this.layers = [near, far];
    const cells = KINDS.flatMap((k) =>
      [0, 1, 2, 3].map((i) => {
        const pool: readonly number[] =
          k === 'dry' ? CELLS.dryTufts : CELLS.tufts;
        return new Vector4(...cellRect(GRASS_SHEET[k], pool[i % pool.length]));
      }),
    );
    const tint = KINDS.map((k) => new Color(...cardColor(GRASS_SHEET[k])));
    const rings = RINGS[quality.name] ?? RINGS.high;
    const reach = rings[rings.length - 1].r1;
    for (const [n, ring] of rings.entries()) {
      const side = Math.ceil((2 * ring.r1 * 1.1) / ring.cell) + 2;
      const m = new MeshStandardMaterial({
        map: plantSheet(GRASS_SHEET.dry),
        alphaTest: 0.35,
        side: DoubleSide,
        roughness: 1,
      });
      m.alphaToCoverage = quality.antialias;
      m.defines = { RALLY_FOLIAGE: 0.25, RALLY_GROUND: 1 };
      m.name = `gpu grass ring ${n}`;
      const uniforms = {
        ggGround: { value: far.texture },
        ggNear: { value: near.texture },
        ggRing: { value: new Vector4(ring.cell, ring.r0, ring.r1, side) },
        ggCard: { value: new Vector4(0.9 * ring.wide, ring.tall, 1, reach) },
        ggCam: this.cam,
        ggFwd: this.fwd,
        ggBoost: { value: quality.grassNear },
        ggDensity: { value: quality.detailDensity },
        ggGreen: { value: tints.spring ? 2 : 1 },
        ggCells: { value: cells },
        ggTime: worldUniforms.wsTime,
        ggWind: worldUniforms.wsWind,
        ggGreenMap: { value: plantSheet(GRASS_SHEET.green) },
        ggSpringMap: { value: plantSheet(GRASS_SHEET.spring) },
        ggTint: { value: tint },
        ggRuleSize: { value: new Vector2(tints.size.dry, tints.size.green) },
        ggRuleTint: {
          value: [new Vector3(...tints.dry), new Vector3(...tints.green)],
        },
      };
      groundLitCard(m, `gpu-grass-${ring.planes}`, (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>\n${VERTEX_MAIN.split('PLANES_GT1')
              .join(String(ring.planes > 1))
              .split('PLANES_')
              .join(String(ring.planes))}`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
          .replace('#include <map_fragment>', FRAGMENT_MAP);
      });
      m.customProgramCacheKey = () => `gpu-grass|${ring.planes}`;
      this.materials.push(m);
      const mesh = new Mesh(cardGeometry(ring.planes, side * side), m);
      mesh.name = `gpu grass ${n}`;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  /** The tile being filled on this thread, kept across frames. */
  private job?: {
    layer: Layer;
    slot: number;
    key: string;
    steps: Generator<void, void>;
  };

  /** The worker failed a tile: this thread fills from then on. */
  private workerFailed = false;
  private lastX = Infinity;
  private lastZ = Infinity;

  /**
   * Place the rings at the camera and fill missing tiles, nearest first, for about `budget` ms. `here` = on this
   * thread whatever the worker says (the load). False once nothing is left to fill on this thread.
   */
  update(camera: PerspectiveCamera, budget: number, here = false): boolean {
    const p = camera.position;
    // (a reset to the road, a replay's camera cut: not the drive's own few metres a frame)
    if (Math.hypot(p.x - this.lastX, p.z - this.lastZ) > JUMP) {
      this.job = undefined;
      for (const layer of this.layers) {
        layer.asked.clear();
        layer.blankStale(p.x, p.z);
      }
    }
    this.lastX = p.x;
    this.lastZ = p.z;
    this.cam.value.copy(p);
    camera.getWorldDirection(this.dir);
    const l = Math.hypot(this.dir.x, this.dir.z);
    // (looking down: no half to drop)
    this.fwd.value.set(
      l > 0.3 ? this.dir.x / l : 0,
      l > 0.3 ? this.dir.z / l : 0,
    );
    if (!here && !this.workerFailed && this.jobs?.ready && !this.jobs.failed) {
      this.job = undefined;
      this.ask(p.x, p.z);
      return false;
    }
    const t0 = performance.now();
    do {
      this.job ??= this.startTile(p.x, p.z);
      const job = this.job;
      if (!job) return false;
      const a = performance.now();
      if (job.steps.next().done) {
        job.layer.put(job.slot, job.key);
        this.stats.tiles++;
        this.job = undefined;
      }
      this.stats.ms += performance.now() - a;
    } while (performance.now() - t0 < budget);
    return true;
  }

  private startTile(x: number, z: number) {
    for (const layer of this.layers) {
      const next = layer.missing(x, z).next().value;
      if (!next) continue;
      const { tx, tz, slot, key } = next;
      const steps = layer.near
        ? this.field.nearTile(tx, tz, layer.data)
        : this.field.tile(tx, tz, layer.data);
      return { layer, slot, key, steps };
    }
    return undefined;
  }

  /** Ask the worker for the nearest missing tiles, a few at a time (the terrain's own jobs queue behind them). */
  private ask(x: number, z: number): void {
    for (const layer of this.layers) {
      if (layer.asked.size >= MAX_ASKED) continue;
      for (const { tx, tz, slot, key } of layer.missing(x, z)) {
        const sent = this.jobs!.grass(tx, tz, layer.near, (r) => {
          // (a later tile took the slot meanwhile: this one is for ground left behind)
          if (layer.asked.get(slot) !== key) return;
          layer.asked.delete(slot);
          if (!r?.grass) {
            this.workerFailed = true;
            return;
          }
          layer.data.set(r.grass);
          layer.put(slot, key);
          this.stats.tiles++;
        });
        if (!sent) return;
        layer.asked.set(slot, key);
        if (layer.asked.size >= MAX_ASKED) break;
      }
    }
  }

  dispose(): void {
    for (const m of this.materials) m.dispose();
    for (const c of this.group.children) (c as Mesh).geometry.dispose();
    for (const l of this.layers) l.dispose();
  }
}
