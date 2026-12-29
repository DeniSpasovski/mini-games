/**
 * Plain finishes of a cabin built in code (`cabin` in part-materials.ts): colour, roughness, metalness. A cabin script
 * points every small part's UVs at its finish, so seats, cage, switches and buttons are one draw call. The order is baked
 * into the GLBs' UVs: change values freely, but only append names once a car ships (tests/rally/cabin-swatches.test.ts).
 */
export const CABIN_SWATCHES = {
  interior: [0x2a2c30, 0.9, 0],
  interiorgrey: [0x7a766d, 0.9, 0],
  cage: [0xd6d8db, 0.45, 0.2],
  rubber: [0x101113, 0.88, 0],
  blackpanel: [0x101113, 0.6, 0],
  gloss: [0x08090a, 0.3, 0],
  lamphousing: [0x3a3b3e, 0.35, 0.6],
  satin: [0xb4b8be, 0.4, 0.85],
  steel: [0xdfe3e8, 0.32, 0.65],
  flagred: [0xd3202c, 0.4, 0],
  flagblue: [0x1d3a9e, 0.4, 0],
  flagwhite: [0xf1f1f1, 0.4, 0],
  winggreen: [0x2eaa4a, 0.4, 0],
  amber: [0xff9a1a, 0.3, 0],
} satisfies Record<string, [color: number, roughness: number, metal: number]>;

const NAMES = Object.keys(CABIN_SWATCHES);
/** Width of the strip: room to append without moving the swatches that GLBs already point at. */
export const SWATCH_SLOTS = 32;

/** UV of a finish, or undefined for a part that keeps its own material (carbon). */
export function swatchUv(name: string): [number, number] | undefined {
  const i = NAMES.indexOf(name);
  return i < 0 ? undefined : [(i + 0.5) / SWATCH_SLOTS, 0.5];
}
