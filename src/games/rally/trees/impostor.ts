import {
  Color,
  DataArrayTexture,
  DoubleSide,
  FrontSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type BufferGeometry,
  type Texture,
} from 'three';
import { freeContext, glOf, isGpu } from '../engine/gpu/switch';
import {
  ALPHA_TEST,
  coverageChains,
  type MipLevel,
  hemiOctDecode,
  IMPOSTOR_FRAMES,
  IMPOSTOR_LAYERS,
} from './materials';
import { TREE_SPRITE_AXES } from './sprite-attr';

/**
 * Stage 4, impostor baking (spec: trees/Lod.md#levels): LOD0 branches and every foliage sprite (billboarded towards
 * each bake view) rendered from N x N directions over the upper hemisphere (hemi-octahedral grid, frame (i, j)
 * looks from `hemiOctDecode(i / (N-1), j / (N-1))`) into three atlases: albedo (sRGB) + coverage, object-space
 * normal + depth along the view (0.5 = the bounding sphere centre), and thickness + the sprites' AO. All are premultiplied by coverage
 * (empty texels are 0), so frame blending and mipmaps never pull in a background colour; the impostor shader divides
 * by the blended coverage and lights the result like the geometry (trees/materials.ts).
 */

/**
 * Pixels per frame (a tree is 75-100 px tall where the impostor takes over, on a 1080p-1440p screen; 72 px keeps the
 * 6 x 6 atlas at 432 px, and 128 px views looked no different in paired stills).
 */
export const IMPOSTOR_FRAME_PX = 72;

export interface ImpostorPixels {
  size: number;
  albedo: Uint8Array;
  normal: Uint8Array;
  thickness: Uint8Array;
}

const BRANCH_VERT = /* glsl */ `
attribute vec4 treeWind;
uniform vec3 uCenter;
uniform vec3 uDir;
uniform float uR;
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vR;
varying vec3 vU;
varying float vDepth;
varying float vAO;
void main() {
	vColor = color;
	vUv = uv;
	vN = normal;
	vR = vec3( 0.0 );
	vU = vec3( 0.0 );
	vAO = treeWind.w;
	vDepth = 0.5 + 0.5 * dot( position - uCenter, uDir ) / uR;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

/** Billboards face the bake view (the impostor is seen from that direction); leaf cards stay fixed, as in the game. */
const SPRITE_VERT = /* glsl */ `
attribute vec4 treeWind;
attribute vec4 treeSprite;
attribute vec4 treeCrown;
attribute float treeCrownY;
uniform vec3 uCenter;
uniform vec3 uDir;
uniform float uR;
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vR;
varying vec3 vU;
varying float vDepth;
varying float vAO;
${TREE_SPRITE_AXES}
void main() {
	vec3 right = cross( vec3( 0.0, 1.0, 0.0 ), uDir );
	right = dot( right, right ) > 1e-6 ? normalize( right ) : vec3( 1.0, 0.0, 0.0 );
	vec3 up = cross( uDir, right );
	vec2 corner;
	vec3 heading;
	float aligned;
	float card;
	treeSpriteCorner( treeSprite, corner, heading, aligned, card );
	float stretch;
	treeSpriteAxes( right, up, heading, aligned, card, treeCardRoll( position ), treeWind.y, 0.0, vR, vU, stretch );
	float lift = card < 0.5 ? TREE_SPRITE_LIFT : 0.0;
	vec3 p = position + ( uDir * lift + vR * ( corner.x * stretch ) + vU * corner.y ) * treeSprite.z;
	vColor = color;
	vUv = uv;
	// Seen as far as an impostor, a sprite is lit by the crown's ellipsoid normal, not its clump's (trees/materials.ts CLUMP_FADE).
	vec3 cr = vec3( treeCrown.w, treeCrownY, treeCrown.w );
	vN = normalize( ( position - treeCrown.xyz ) / ( cr * cr ) );
	vAO = treeWind.w;
	vDepth = 0.5 + 0.5 * dot( p - uCenter, uDir ) / uR;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uNormalMap;
uniform float uGain;
uniform float uAlphaTest;
uniform int uMode;
uniform int uSprite;
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vR;
varying vec3 vU;
varying float vDepth;
varying float vAO;
vec3 toSRGB( vec3 c ) {
	return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( vec3( 0.0031308 ), c ) );
}
void main() {
	vec4 t = texture2D( uMap, vUv );
	if ( t.a < uAlphaTest ) discard;
	vec3 n = normalize( vN );
	float thick = 1.0;
	if ( uSprite == 1 ) {
		vec4 nt = texture2D( uNormalMap, vUv );
		vec3 tn = nt.xyz * 2.0 - 1.0;
		n = normalize( n + ( vR * tn.x + vU * tn.y ) * SPRITE_BEND );
		thick = nt.w;
	}
	// Albedo as the game draws it (bark: its own darkening, trees/materials.ts FRAGMENT_COLOR; the AO darkens the sky
	// light, FRAGMENT_AMBIENT), so the third layer carries the AO: thickness in r, AO in g, leaf share in b (0 = bark:
	// lit as the wood, not as leaves).
	if ( uMode == 0 ) gl_FragColor = vec4( toSRGB( vColor * t.rgb * uGain * ( uSprite == 1 ? 1.0 : mix( 0.85, 1.0, vAO ) ) ), 1.0 );
	else if ( uMode == 1 ) gl_FragColor = vec4( n * 0.5 + 0.5, clamp( vDepth, 0.0, 1.0 ) );
	else gl_FragColor = vec4( thick, vAO, uSprite == 1 ? 1.0 : 0.0, 1.0 );
}`;

const shared = {
  uCenter: { value: new Vector3() },
  uDir: { value: new Vector3() },
  uR: { value: 1 },
  uMode: { value: 0 },
};

export interface BakePart {
  geometry: BufferGeometry;
  map: Texture;
  /** Sprites: their normal + thickness map. */
  normalMap?: Texture;
  /** The material colour over `map` (bark: the scan's `BARK_GAIN`); default 1. */
  gain?: number;
}

function bakeMaterial(p: BakePart): ShaderMaterial {
  const sprite = !!p.normalMap;
  return new ShaderMaterial({
    vertexShader: sprite ? SPRITE_VERT : BRANCH_VERT,
    fragmentShader: FRAG,
    vertexColors: true,
    side: sprite ? DoubleSide : FrontSide,
    // The atlas normals' bend as the game draws it past 80 m (trees/materials.ts SPRITE_NORMAL: 0.8, x 0.4 far).
    defines: { SPRITE_BEND: '0.32' },
    uniforms: {
      ...shared,
      uMap: { value: p.map },
      uNormalMap: { value: p.normalMap ?? p.map },
      uGain: { value: p.gain ?? 1 },
      uSprite: { value: sprite ? 1 : 0 },
      uAlphaTest: { value: sprite ? ALPHA_TEST : 0 },
    },
  });
}

/**
 * A fine crown is drawn this many times larger and averaged down. Its cards are ~3 px of a frame and a tenth leaf: drawn
 * at the frame's size most of its leaves miss the alpha test, and a far hill of them is bare trunks.
 */
const FINE_SCALE = 4;

const shrinkMaterial = (map: Texture): ShaderMaterial =>
  new ShaderMaterial({
    vertexShader:
      'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: /* glsl */ `
uniform sampler2D uMap;
void main() {
	vec4 sum = vec4( 0.0 );
	for ( int y = 0; y < ${FINE_SCALE}; y ++ )
		for ( int x = 0; x < ${FINE_SCALE}; x ++ )
			sum += texelFetch( uMap, ivec2( gl_FragCoord.xy ) * ${FINE_SCALE} + ivec2( x, y ), 0 );
	gl_FragColor = sum / ${FINE_SCALE * FINE_SCALE}.0;
}`,
    uniforms: { uMap: { value: map } },
    depthTest: false,
    depthWrite: false,
  });

/** Scales averaged-down pixels until as many pass the alpha test as the crown really covers (all layers: premultiplied). */
export function keepCover([albedo, ...rest]: Uint8Array[]): void {
  const n = albedo.length / 4;
  const alphas = new Uint8Array(n);
  let cover = 0;
  for (let i = 0; i < n; i++) cover += alphas[i] = albedo[i * 4 + 3];
  alphas.sort();
  const least = Math.max(1, alphas[n - Math.max(1, Math.round(cover / 255))]);
  const s = Math.max(1, Math.ceil(ALPHA_TEST * 255) / least);
  for (let i = 0; i < n * 4; i += 4) {
    const a = albedo[i + 3];
    if (!a) continue;
    const k = Math.min(255 / a, s);
    for (const d of [albedo, ...rest])
      for (let c = i; c < i + 4; c++)
        d[c] = Math.min(255, Math.round(d[c] * k));
  }
}

/**
 * On a WebGPU page the bake has a small WebGL renderer of its own: the pixels go into the disk cache both renderers read,
 * so they have to be the same ones (only for variants that are not in it yet).
 */
let own: WebGLRenderer | null = null;
export function endBake(): void {
  if (!own) return;
  own.dispose();
  freeContext(own);
  own = null;
}

export function bakeImpostor(
  page: WebGLRenderer,
  parts: BakePart[],
  sphere: { cy: number; r: number },
  fine = false,
): ImpostorPixels {
  const renderer = isGpu(page) ? (own ??= new WebGLRenderer()) : page;
  const N = IMPOSTOR_FRAMES;
  const scale = fine ? FINE_SCALE : 1;
  const F = IMPOSTOR_FRAME_PX * scale;
  const size = N * IMPOSTOR_FRAME_PX;
  const scene = new Scene();
  const mats = parts.map(bakeMaterial);
  parts.forEach((p, i) => scene.add(new Mesh(p.geometry, mats[i])));
  for (const o of scene.children) o.frustumCulled = false;
  const R = sphere.r;
  const center = new Vector3(0, sphere.cy, 0);
  const cam = new OrthographicCamera(-R, R, R, -R, R * 0.01, R * 4);
  const rt = new WebGLRenderTarget(N * F, N * F);
  const small = fine ? new WebGLRenderTarget(size, size) : rt;
  const shrink = fine
    ? new Mesh(new PlaneGeometry(2, 2), shrinkMaterial(rt.texture))
    : null;
  if (shrink) shrink.frustumCulled = false;
  const prevTarget = renderer.getRenderTarget();
  const prevColor = renderer.getClearColor(new Color());
  const prevAlpha = renderer.getClearAlpha();
  const prevAutoClear = renderer.autoClear;
  const prevShadow = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);
  const out: Uint8Array[] = [];
  shared.uCenter.value.copy(center);
  shared.uR.value = R;
  for (let mode = 0; mode < 3; mode++) {
    shared.uMode.value = mode;
    rt.scissorTest = false;
    rt.viewport.set(0, 0, N * F, N * F);
    renderer.setRenderTarget(rt);
    renderer.clear(true, true, false);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const d = hemiOctDecode(i / (N - 1), j / (N - 1));
        shared.uDir.value.set(...d);
        cam.position.copy(center).addScaledVector(shared.uDir.value, R * 2);
        // Upright like the impostor billboard; looking straight down, +X stays the frame's right.
        cam.up.set(
          ...((d[1] > 0.999 ? [0, 0, -1] : [0, 1, 0]) as [
            number,
            number,
            number,
          ]),
        );
        cam.lookAt(center);
        cam.updateMatrixWorld();
        rt.viewport.set(i * F, j * F, F, F);
        rt.scissor.set(i * F, j * F, F, F);
        rt.scissorTest = true;
        renderer.setRenderTarget(rt);
        renderer.clearDepth();
        renderer.render(scene, cam);
      }
    if (shrink) {
      renderer.setRenderTarget(small);
      renderer.render(shrink, cam);
    }
    const px = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(small, 0, 0, size, size, px);
    out.push(px);
  }
  if (fine) keepCover(out);
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevColor, prevAlpha);
  renderer.autoClear = prevAutoClear;
  renderer.shadowMap.autoUpdate = prevShadow;
  rt.dispose();
  if (shrink) {
    small.dispose();
    shrink.geometry.dispose();
    shrink.material.dispose();
  }
  for (const m of mats) m.dispose();
  return { size, albedo: out[0], normal: out[1], thickness: out[2] };
}

/**
 * Every variant's impostor in ONE texture array (trees/Performance.md#mitigations: all impostors draw in a single
 * call): layers 3i, 3i + 1, 3i + 2 = variant i's albedo + coverage, normal + depth, thickness, all premultiplied by
 * coverage. The albedo stays sRGB-encoded (one array has one colour space; the shader decodes it). Mip levels are the
 * coverage-preserving chain (trees/Foliage.md#alpha), written into the array after three allocates it (three uploads
 * only level 0 of an array texture itself).
 */
/**
 * The part of an impostor's frames any baked view covers (frame coordinates 0..1: u0, v0, u1, v1, 1 texel margin):
 * the billboard is cropped to it, so a narrow conifer does not cost the pixels of a square around its sphere.
 */
export function impostorBounds(
  px: ImpostorPixels,
): [number, number, number, number] {
  const N = IMPOSTOR_FRAMES;
  const F = px.size / N;
  let x0 = F;
  let y0 = F;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < px.size; y++)
    for (let x = 0; x < px.size; x++) {
      if (px.albedo[(y * px.size + x) * 4 + 3] < 8) continue;
      const fx = x % F;
      const fy = y % F;
      if (fx < x0) x0 = fx;
      if (fx > x1) x1 = fx;
      if (fy < y0) y0 = fy;
      if (fy > y1) y1 = fy;
    }
  if (x1 < 0) return [0, 0, 1, 1];
  const c = (t: number) => Math.min(1, Math.max(0, t / F));
  return [c(x0 - 1), c(y0 - 1), c(x1 + 2), c(y1 + 2)];
}

/** The mip chains of one impostor's layers (albedo, normal, thickness; `impostorArray`). */
export function impostorChains(px: ImpostorPixels): MipLevel[][] {
  const r = coverageChains(px.albedo, px.size, px.size, true, [
    px.normal,
    px.thickness,
  ]);
  return [r.main, r.companions[0], r.companions[1]];
}

/** Layers a texture array may have on this device (256 is all WebGL 2 and WebGPU promise). */
export function maxLayers(renderer: WebGLRenderer): number {
  const gl = glOf(renderer);
  if (gl) return gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) as number;
  const { backend } = renderer as unknown as {
    backend: { device?: GPUDevice };
  };
  return backend.device?.limits.maxTextureArrayLayers ?? 256;
}

/** `ready`: chains made ahead (`impostorChains`) by impostor; the rest are made here. */
export function impostorArray(
  renderer: WebGLRenderer,
  pixels: ImpostorPixels[],
  ready?: Map<ImpostorPixels, MipLevel[][]>,
): DataArrayTexture {
  const size = pixels[0].size;
  const layer = size * size * 4;
  const L = IMPOSTOR_LAYERS;
  const data = new Uint8Array(layer * pixels.length * L);
  const chains = pixels.map((px, i) => {
    data.set(px.albedo, layer * (L * i));
    data.set(px.normal, layer * (L * i + 1));
    data.set(px.thickness, layer * (L * i + 2));
    return ready?.get(px) ?? impostorChains(px);
  });
  const t = new DataArrayTexture(data, size, size, pixels.length * L);
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  renderer.initTexture(t);
  const gl = glOf(renderer);
  if (!gl) {
    writeLevels(renderer, t, chains);
    return t;
  }
  const handle = (
    renderer.properties.get(t) as { __webglTexture?: WebGLTexture }
  ).__webglTexture;
  if (handle) {
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, handle);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    chains.forEach((c, i) => {
      c.forEach((chain, k) => {
        for (let level = 1; level < chain.length; level++) {
          const m = chain[level];
          gl.texSubImage3D(
            gl.TEXTURE_2D_ARRAY,
            level,
            0,
            0,
            L * i + k,
            m.width,
            m.height,
            1,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            m.data,
          );
        }
      });
    });
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    renderer.resetState();
    // Uploaded once and never updated: drop the CPU copy (every layer, ~180 MB on a forest map) so the heap does not keep it.
    (t.image as { data: Uint8Array | null }).data = null;
  }
  return t;
}

/** The mip levels of `impostorArray` for WebGPU (its WebGL 2 fallback draws no trees). */
function writeLevels(
  renderer: WebGLRenderer,
  t: DataArrayTexture,
  chains: MipLevel[][][],
): void {
  const { backend } = renderer as unknown as {
    backend: {
      device?: GPUDevice;
      get(o: object): { texture: GPUTexture };
    };
  };
  if (!backend.device) return;
  const { texture } = backend.get(t);
  chains.forEach((c, i) =>
    c.forEach((chain, k) =>
      chain.forEach((m, mipLevel) => {
        if (!mipLevel) return;
        backend.device!.queue.writeTexture(
          { texture, mipLevel, origin: [0, 0, IMPOSTOR_LAYERS * i + k] },
          m.data as Uint8Array<ArrayBuffer>,
          { bytesPerRow: m.width * 4 },
          [m.width, m.height],
        );
      }),
    ),
  );
  (t.image as { data: Uint8Array | null }).data = null;
}
