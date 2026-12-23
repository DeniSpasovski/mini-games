import {
  Color,
  DoubleSide,
  MeshStandardMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  type Material,
} from 'three';
import { PEOPLE_BASE } from './people-base.data';
import { gpuMaterial } from './gpu/switch';
import { PEOPLE_CAST } from './people-cast.data';
import { addWorldUniforms } from './world-shading';

/**
 * The skin of the two base bodies (`scripts/people/bake-base.mjs`, credits: THIRD-PARTY.md): one painted map each (skin,
 * brows, lips, eyes) tinted to the person's skin tone; a second map marks the eyes and teeth that keep their own colour.
 */
export type SkinLook = string;

interface SkinMaps {
  map: Texture;
  mask: Texture;
}

const maps = new Map<'male' | 'female', SkinMaps | undefined>();

/** The model's textures; undefined without a DOM (tests). */
function skinMaps(model: 'male' | 'female'): SkinMaps | undefined {
  if (maps.has(model)) return maps.get(model);
  let made: SkinMaps | undefined;
  if (typeof document !== 'undefined') {
    const load = (uri: string, srgb: boolean): Texture => {
      const t = new TextureLoader().load(uri);
      // glTF uv: origin top left.
      t.flipY = false;
      t.anisotropy = 4;
      if (srgb) t.colorSpace = SRGBColorSpace;
      return t;
    };
    const d = PEOPLE_BASE[model];
    made = { map: load(d.map, true), mask: load(d.mask, false) };
  }
  maps.set(model, made);
  return made;
}

const cache = new Map<string, Material>();

/** Material of a body in a skin tone (shared by every figure that has it). */
export function bodySkinMaterial(
  model: 'male' | 'female',
  skin: SkinLook,
): Material {
  const key = `${model}|${skin}`;
  let m = cache.get(key);
  if (m) return m;
  const t = skinMaps(model);
  const base = new Color(...PEOPLE_BASE[model].skinBase);
  const tone = new Color(skin);
  const mul = new Color(
    Math.min(tone.r / base.r, 2.5),
    Math.min(tone.g / base.g, 2.5),
    Math.min(tone.b / base.b, 2.5),
  );
  m = new MeshStandardMaterial({ map: t?.map, roughness: 0.62 });
  const u = {
    uMask: { value: t?.mask ?? null },
    uSkinMul: { value: mul },
  };
  gpuMaterial(m, 'skin', { ...u, sameShader: t?.mask ? ' masked' : ' plain' });
  m.onBeforeCompile = (shader) => {
    addWorldUniforms(shader);
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uMask;
uniform vec3 uSkinMul;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
#ifdef USE_MAP
	{
		// The mask keeps the eyes and teeth white whatever the skin tone.
		float keep = texture2D(uMask, vMapUv).r;
		diffuseColor.rgb = mix(diffuseColor.rgb * uSkinMul, diffuseColor.rgb * 0.7, keep);
	}
#endif`,
      );
  };
  m.customProgramCacheKey = () => 'people_skin';
  cache.set(key, m);
  return m;
}

let mid: Material | undefined;

/** The mid-range figures: one smooth material, the colours are in the vertices. */
export function scanMidMaterial(): Material {
  return (mid ??= new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
  }));
}

const castCache = new Map<string, Material>();

const textures = new Map<string, Texture | undefined>();

/** A person's atlas or colour mask as a texture. */
function castTexture(i: number, what: 'atlas' | 'mask'): Texture | undefined {
  const key = `${i}|${what}`;
  if (textures.has(key)) return textures.get(key);
  let map: Texture | undefined;
  const bytes = PEOPLE_CAST[i][what] as Uint8Array<ArrayBuffer> | undefined;
  // No DOM in tests.
  if (bytes && typeof document !== 'undefined') {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
    map = new TextureLoader().load(url, () => URL.revokeObjectURL(url));
    map.flipY = false;
    map.anisotropy = 4;
    if (what === 'atlas') map.colorSpace = SRGBColorSpace;
  }
  textures.set(key, map);
  return map;
}

/** The linear value of the grey that stands for a full team colour in a staff atlas (scripts/people/uniform.py). */
const NEUTRAL = new Color('#c8c8c8').r;

/** Staff: the neutral cloth takes the colours of `uPaint` where the mask says (top, legs, trim, accent). */
const PAINT = `#include <map_fragment>
#ifdef USE_MAP
	{
		vec3 z = texture2D(uPaintMask, vMapUv).rgb;
		float acc = min(z.r, z.b);
		float top = z.r - acc;
		float trim = z.b - acc;
		vec3 col = uPaint[0] * top + uPaint[1] * z.g + uPaint[2] * trim + uPaint[3] * acc;
		float painted = min(top + z.g + trim + acc, 1.0);
		diffuseColor.rgb = diffuseColor.rgb * (1.0 - painted) + col * (0.85 * diffuseColor.r / NEUTRAL);
	}
#endif`;

/** Crowd: a top or trousers in another colour (`wear` attribute, people-cast.ts `wearAttribute`). */
const WEAR = `#include <map_fragment>
#ifdef USE_MAP
	diffuseColor.rgb = mix(diffuseColor.rgb, vWear.rgb * 32.0 * dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), vWear.a);
#endif`;

/**
 * A head that turns to the car (`wsWatch`) while the body stays put: `headTurn` = the neck's x / z (in 2 m units) and
 * how much the vertex goes with the head. Up to ~75 deg to a side; a car behind is let go.
 */
const HEAD_TURN_PARS = `#include <common>
attribute vec3 headTurn;
uniform vec4 wsWatch;
float headYaw() {
#ifdef USE_INSTANCING
	mat4 m = modelMatrix * instanceMatrix;
#else
	mat4 m = modelMatrix;
#endif
	vec3 d = vec3(wsWatch.x - m[3].x, 0.0, wsWatch.y - m[3].z);
	float a = atan(dot(d, normalize(m[0].xyz)), dot(d, normalize(m[2].xyz)) + 1e-5);
	float near = 1.0 - smoothstep(wsWatch.w, wsWatch.w + 6.0, length(d));
	return clamp(a, -1.3, 1.3) * (1.0 - smoothstep(1.9, 2.7, abs(a))) * near * wsWatch.z;
}`;

/**
 * Material of a person of the cast (assets/builders/people-cast.ts): their own atlas (skin, clothes, hair), cut out
 * where the hair and lashes are see-through. `low` = sitting or squatting: the head alone follows the car. `paint` =
 * staff: the four colours of their mask, hex, comma separated (without it the figure carries the `wear` attribute).
 */
export function castMaterial(
  i: number,
  low = false,
  paint = '',
  /** A repainted atlas (printed shirts, assets/shirts/) in place of the person's own. */
  print?: Texture,
): Material {
  const key = `${i}|${low}|${paint}`;
  let m = castCache.get(key);
  if (m) return m;
  m = new MeshStandardMaterial({
    map: print ?? castTexture(i, 'atlas'),
    roughness: 0.86,
    alphaTest: 0.5,
    side: DoubleSide,
  });
  const u =
    paint && !paint.startsWith('shirt:')
      ? {
          uPaintMask: { value: castTexture(i, 'mask') ?? null },
          uPaint: { value: paint.split(',').map((c) => new Color(c)) },
        }
      : undefined;
  gpuMaterial(m, 'cast', {
    paint: u && {
      mask: u.uPaintMask.value,
      colours: u.uPaint.value,
      neutral: NEUTRAL,
    },
    low,
    sameShader: `${low ? ' low' : ''}${u?.uPaintMask.value ? ' paint' : ' wear'}`,
  });
  m.onBeforeCompile = (shader) => {
    addWorldUniforms(shader);
    if (u) {
      Object.assign(shader.uniforms, u);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
#define NEUTRAL ${NEUTRAL.toFixed(4)}
uniform sampler2D uPaintMask;
uniform vec3 uPaint[4];`,
        )
        .replace('#include <map_fragment>', PAINT);
    }
    if (!u) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute vec4 wear;
varying vec4 vWear;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
	vWear = wear;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec4 vWear;`,
        )
        .replace('#include <map_fragment>', WEAR);
    }
    if (!low) return;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', HEAD_TURN_PARS)
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
	float headA = headTurn.z > 0.0 ? headYaw() * headTurn.z : 0.0;
	mat2 headR = mat2(cos(headA), -sin(headA), sin(headA), cos(headA));
	objectNormal.xz = headR * objectNormal.xz;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
	transformed.xz = headR * (transformed.xz - headTurn.xy * 2.0) + headTurn.xy * 2.0;`,
      );
  };
  m.customProgramCacheKey = () =>
    `people_cast${low ? '_low' : ''}${u ? '_paint' : '_wear'}`;
  castCache.set(key, m);
  return m;
}
