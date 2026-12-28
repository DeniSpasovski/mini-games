/**
 * Surface detail tiles: names only (DOM- and three-free, so item builders can use them). The picture of each
 * tile is drawn in `render/surfaces.ts`; `look.y` of a vertex is the index here.
 */
export const SURFACES = [
  'none',
  'grass',
  'asphalt',
  'paving',
  'dirt',
  'sand',
  'wood',
  'brick',
  'roof',
  'fabric',
] as const;
export type Surface = (typeof SURFACES)[number];

/** Metres one repeat of each tile covers. */
export const SURFACE_METRES: Record<Surface, number> = {
  none: 1,
  grass: 5,
  asphalt: 4,
  paving: 2.4,
  dirt: 6,
  sand: 5,
  wood: 1.6,
  brick: 1.6,
  roof: 2,
  fabric: 0.8,
};
