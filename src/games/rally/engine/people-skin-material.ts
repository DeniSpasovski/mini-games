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

const atlases = new Map<number, Texture | undefined>();

function castAtlas(i: number): Texture | undefined {
  if (atlases.has(i)) return atlases.get(i);
  let map: Texture | undefined;
  // No DOM in tests.
  if (typeof document !== 'undefined') {
    const bytes = PEOPLE_CAST[i].atlas as Uint8Array<ArrayBuffer>;
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
    map = new TextureLoader().load(url, () => URL.revokeObjectURL(url));
    map.flipY = false;
    map.anisotropy = 4;
    map.colorSpace = SRGBColorSpace;
  }
  atlases.set(i, map);
  return map;
}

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
 * Material of a spectator of the cast (assets/builders/people-cast.ts): its own atlas (skin, clothes, hair), cut out
 * where the hair and lashes are see-through. `low` = sitting or squatting: the head alone follows the car.
 */
export function castMaterial(i: number, low = false): Material {
  const key = `${i}|${low}`;
  let m = castCache.get(key);
  if (m) return m;
  m = new MeshStandardMaterial({
    map: castAtlas(i),
    roughness: 0.86,
    alphaTest: 0.5,
    side: DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    addWorldUniforms(shader);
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
  m.customProgramCacheKey = () => (low ? 'people_cast_low' : 'people_cast');
  castCache.set(key, m);
  return m;
}
