import type { Material } from 'three';

/**
 * One of the network's own materials by id, for a map landmark paving on to its streets. A module of its own, so a
 * landmark does not import the mesh builders (an import cycle through `world/landmarks.ts`); `mesh-base` fills it.
 */
let lookup: ((id: string) => Material) | undefined;
export const provideNetMaterials = (f: (id: string) => Material): void => {
  lookup = f;
};
export const netMaterial = (id: string): Material | undefined => lookup?.(id);
