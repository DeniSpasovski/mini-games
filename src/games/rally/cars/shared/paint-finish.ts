/** Paint finishes of the body (`atlasMaterial`; the service park's copies of the cars share them). */
export type PaintFinish = 'gloss' | 'satin' | 'matte' | 'metallic' | 'pearl';

/**
 * MeshPhysicalMaterial parameters of a paint finish ('gloss' = street paint: no metal, a soft thin clearcoat;
 * 'metallic' = a thin but sharp clearcoat over the flake, so the sky edge reads crisp without washing the roof white;
 * 'pearl' = mica under a deep clearcoat: the colour shifts a little, warm to cool, as the panel turns away).
 */
export function paintParams(finish: PaintFinish) {
  if (finish === 'pearl')
    return {
      metalness: 0.12,
      roughness: 0.34,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      iridescence: 0.55,
      iridescenceIOR: 1.45,
      // Film thickness (nm): a champagne to pearl-blue shift.
      iridescenceThicknessMaximum: 330,
      envMapIntensity: 1,
    };
  const matte = finish === 'matte';
  const satin = finish === 'satin';
  const metallic = finish === 'metallic';
  return {
    metalness: matte ? 0 : satin ? 0.1 : metallic ? 0.3 : 0.05,
    roughness: matte ? 0.88 : satin ? 0.58 : metallic ? 0.4 : 0.5,
    clearcoat: matte ? 0 : satin ? 0.35 : metallic ? 0.5 : 0.6,
    clearcoatRoughness: satin ? 0.4 : metallic ? 0.08 : 0.2,
    envMapIntensity: 1,
  };
}
