/** Paint finishes of the body (`atlasMaterial`; the service park's copies of the cars share them). */
export type PaintFinish =
  'gloss' | 'satin' | 'matte' | 'metallic' | 'candy' | 'pearl';

/**
 * MeshPhysicalMaterial parameters of a paint finish ('gloss' = street paint: no metal, a soft thin clearcoat;
 * 'metallic' = a thin but sharp clearcoat over the flake, so the sky edge reads crisp without washing the roof white;
 * 'candy' = a deep tinted coat over metal: the sky's reflection takes the paint's own colour; 'pearl' = candy under more
 * clear coat, turning to a second colour, `flip`, where the body curves away from the eye).
 */
export function paintParams(finish: PaintFinish, flip = '#ffffff') {
  if (finish === 'pearl')
    return {
      metalness: 0.85,
      roughness: 0.28,
      clearcoat: 0.25,
      clearcoatRoughness: 0.04,
      envMapIntensity: 0.85,
      sheen: 0.6,
      sheenColor: flip,
      sheenRoughness: 0.35,
    };
  const matte = finish === 'matte';
  const satin = finish === 'satin';
  const metallic = finish === 'metallic';
  const candy = finish === 'candy';
  return {
    metalness: matte ? 0 : satin ? 0.1 : metallic ? 0.3 : candy ? 0.85 : 0.05,
    roughness: matte ? 0.88 : satin ? 0.58 : metallic ? 0.4 : candy ? 0.3 : 0.5,
    clearcoat: matte ? 0 : satin ? 0.35 : metallic ? 0.5 : candy ? 0.08 : 0.6,
    clearcoatRoughness: satin ? 0.4 : metallic || candy ? 0.08 : 0.2,
    envMapIntensity: candy ? 0.7 : 1,
  };
}
