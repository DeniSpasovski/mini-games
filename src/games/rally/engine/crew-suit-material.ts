import {
  BackSide,
  DoubleSide,
  Material,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Texture,
} from 'three';
import { loadPicture } from './small-pictures';
import { CREW_SUIT } from './crew-suit.data';
import { gpuMaterial } from './gpu/switch';

/** A map of the suit from its bytes; undefined without a DOM (tests). */
function load(bytes: Uint8Array): Texture | undefined {
  if (typeof document === 'undefined') return undefined;
  const url = URL.createObjectURL(
    new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/webp' }),
  );
  const t = loadPicture(url, () => URL.revokeObjectURL(url));
  t.anisotropy = 4;
  return t;
}

/** The suit's maps: shared by every livery. */
let maps: { shade: Texture | null; normal: Texture | null } | undefined;

/**
 * The race suit of the crew in one livery: its painted colours (`paint`, builders/crew-suit-paint.ts) in the suit's uv
 * map, the vertex colours (cabin and strap shade) and the garment's folds and shading over them.
 */
export function crewSuitMaterial(paint: Texture): MeshStandardMaterial {
  if (!maps) {
    const shade = load(CREW_SUIT.shade);
    if (shade) shade.colorSpace = SRGBColorSpace;
    maps = { shade: shade ?? null, normal: load(CREW_SUIT.normal) ?? null };
  }
  const m = new MeshStandardMaterial({
    vertexColors: true,
    map: maps.shade,
    normalMap: maps.normal,
    roughness: 0.8,
    // A look in at the open neck meets the inside of the suit, not the scenery behind it. Shadows as before.
    side: DoubleSide,
    shadowSide: BackSide,
  });
  m.name = 'crew_suit';
  m.userData.paint = paint;
  gpuMaterial(m, 'suit', { paint });
  m.onBeforeCompile = (shader, renderer) => {
    Material.prototype.onBeforeCompile.call(m, shader, renderer);
    shader.uniforms.suitPaint = { value: paint };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D suitPaint;',
      )
      .replace(
        '#include <map_fragment>',
        '#include <map_fragment>\n#ifdef USE_MAP\n\tdiffuseColor.rgb *= texture2D( suitPaint, vMapUv ).rgb;\n#endif',
      );
  };
  const key = Material.prototype.customProgramCacheKey.call(m);
  m.customProgramCacheKey = () => `${key}|suit-paint`;
  return m;
}
