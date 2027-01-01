import { type Material, MeshBasicMaterial } from 'three';

/**
 * Materials a landmark's parts wear, by name: a worker builds the parts (world/landmark-parts.ts) but has neither textures
 * nor a renderer, so there each maker hands out a stand-in that says which maker to ask, and with what. The page asks.
 */
export interface MaterialName {
  maker: string;
  args: unknown[];
}

const makers = new Map<string, (...args: never[]) => Material | undefined>();
let naming = false;
/** In a worker: from now on the makers only name what they would make. */
export const nameMaterials = (): void => {
  naming = true;
};

/** `make` as a maker with a name. Its arguments have to survive a message to another thread. */
export function named<A extends unknown[], M extends Material | undefined>(
  maker: string,
  make: (...args: A) => M,
): (...args: A) => M {
  makers.set(maker, make as never);
  return (...args) => {
    if (!naming) return make(...args);
    const m = new MeshBasicMaterial();
    m.userData.named = { maker, args } satisfies MaterialName;
    return m as unknown as M;
  };
}

/** The name of a stand-in; a landmark whose materials have none is built on the page. */
export function nameOf(m: Material | Material[]): MaterialName {
  const name = Array.isArray(m) ? undefined : m.userData.named;
  if (!name) throw new Error('a landmark material without a name');
  return name as MaterialName;
}

export const materialOf = ({
  maker,
  args,
}: MaterialName): Material | undefined =>
  makers.get(maker)!(...(args as never[]));
