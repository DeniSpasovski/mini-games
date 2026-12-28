import type { BufferGeometry } from 'three';
import { getItem, type ItemGroup } from './catalog';
import { BUILDING_BUILDERS } from './build-buildings';
import { SMALL_BUILDERS, type Builder } from './build-small';
import { VEHICLE_BUILDERS } from './build-vehicles';
import { LANDMARK_BUILDERS } from './build-landmarks';
import { PLUSH_BUILDERS, plushBuilder } from './build-plush';
import { animalBuilder } from './build-animals';
import { NATURE_BUILDERS } from './build-nature';
import { ZOO_BUILDERS } from './build-zoo';
import { TOY_BUILDERS } from './build-toys';
import { TOYVEH_BUILDERS } from './build-toyveh';
import { SITE_BUILDERS } from './build-site';
import { MACHINE_BUILDERS } from './build-machines';
import { Mesher, type Mat } from './kit';
import { modelGeometry } from './models';

const BUILDERS: Record<string, Builder> = {
  ...SMALL_BUILDERS,
  ...VEHICLE_BUILDERS,
  ...BUILDING_BUILDERS,
  ...TOY_BUILDERS,
  ...TOYVEH_BUILDERS,
  ...LANDMARK_BUILDERS,
  ...PLUSH_BUILDERS,
  ...NATURE_BUILDERS,
  ...ZOO_BUILDERS,
  ...SITE_BUILDERS,
  ...MACHINE_BUILDERS,
};

/** plush_<family>_<size> ids share one parametric rig. */
function plushFamily(id: string): string | null {
  const m = /^plush_([a-z_]+?)_(xs|s|m|l|xl|xxl)$/.exec(id);
  return m ? m[1] : null;
}
function resolveBuilder(id: string): Builder | undefined {
  if (BUILDERS[id]) return BUILDERS[id];
  const animal = animalBuilder(id);
  if (animal) return (BUILDERS[id] = animal);
  const fam = plushFamily(id);
  if (fam) {
    try {
      return (BUILDERS[id] = plushBuilder(fam));
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Material class of parts that name none, by item group (matte where not listed). */
const GROUP_MATS: Partial<Record<ItemGroup, Mat>> = {
  // City Island
  nature: 'foliage',
  vehicle: 'plastic',
  // Toy Emporium
  bricks: 'plastic',
  figures: 'plastic',
  toys: 'plastic',
  plush: 'plush',
  dolls: 'plastic',
  toyveh: 'plastic',
  robots: 'plastic',
  games: 'plastic',
  outdoor: 'plastic',
  store: 'plastic',
  // Animal Island
  bugs: 'plastic',
  critters: 'plush',
  animals: 'plush',
  giants: 'plush',
  flora: 'foliage',
  labveh: 'plastic',
  // Construction Site
  tools: 'plastic',
  plant: 'plastic',
  trucks: 'plastic',
  cranes: 'plastic',
  mining: 'plastic',
};

/** Chamfers narrower than this share of the item's size are left out (about a pixel at the game camera). */
const BEVEL_SHARE = 0.012;

/** Level of detail: 0 = full, 1 = simple (also casts the shadows; the only one `low` quality draws). */
export type Lod = 0 | 1;

const cache = new Map<string, BufferGeometry>();

export function hasBuilder(id: string): boolean {
  return !!resolveBuilder(id);
}

/** Geometry of an item variant as triangle soup, cached (tests and viewers; the game keeps `makeItemGeometry`'s). */
export function buildItemGeometry(
  id: string,
  variant = 0,
  lod: Lod = 0,
): BufferGeometry {
  const key = `${id}#${variant}#${lod}`;
  let g = cache.get(key);
  if (!g) cache.set(key, (g = makeItemGeometry(id, variant, lod)));
  return g;
}

/** A newly built geometry: the modelled mesh if one is loaded (`items/models.ts`), else the builder's. */
export function makeItemGeometry(
  id: string,
  variant: number,
  lod: Lod,
): BufferGeometry {
  const info = getItem(id);
  const v = variant % info.variants;
  const model = modelGeometry(id, v, lod, info.w, info.d, info.h);
  if (model) return model;
  const b = resolveBuilder(id);
  if (!b) throw new Error(`no builder for item "${id}"`);
  const m = new Mesher(lod);
  m.defaultMat = GROUP_MATS[info.group] ?? 'matte';
  m.minBevel = Math.max(
    m.minBevel,
    Math.max(info.w, info.d, info.h) * BEVEL_SHARE,
  );
  const prev = Mesher.decoplanar;
  Mesher.decoplanar = info.map === 'toy' || info.map === 'construction';
  try {
    b(m, v, info.w, info.d, info.h);
  } finally {
    Mesher.decoplanar = prev;
  }
  return m.build();
}

/** Triangle count of a built geometry. */
export function triCount(g: BufferGeometry): number {
  return g.getAttribute('position').count / 3;
}
