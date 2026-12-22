import {
  BackSide,
  DoubleSide,
  MeshStandardMaterial,
  SRGBColorSpace,
  TextureLoader,
  type Texture,
} from 'three';
import { CREW_SUIT } from './crew-suit.data';

/** A map of the suit from its bytes; undefined without a DOM (tests). */
function load(bytes: Uint8Array): Texture | undefined {
  if (typeof document === 'undefined') return undefined;
  const url = URL.createObjectURL(
    new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/webp' }),
  );
  const t = new TextureLoader().load(url, () => URL.revokeObjectURL(url));
  t.anisotropy = 4;
  return t;
}

/** The race suit of the crew: the livery in the vertex colours, the garment's folds and shading over it. */
export function crewSuitMaterial(): MeshStandardMaterial {
  const shade = load(CREW_SUIT.shade);
  if (shade) shade.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({
    vertexColors: true,
    map: shade ?? null,
    normalMap: load(CREW_SUIT.normal) ?? null,
    roughness: 0.8,
    // A look in at the open neck meets the inside of the suit, not the scenery behind it. Shadows as before.
    side: DoubleSide,
    shadowSide: BackSide,
  });
}
