import { derive } from './grammar';
import { leafPhoto, type LeafStyle } from './leaftex';
import { hashText, mix32, type V3 } from './math';
import { buildMeshes, type Crown, type VariantMeshes } from './mesh';
import { buildSkeleton, type Skeleton } from './skeleton';
import { farOf, isShrub, plainOf, refine, regrown } from './refine';
import { summerOf } from './seasons';
import {
  getSpecies,
  speciesHash,
  variantCount,
  type SpeciesDef,
} from './species';

/**
 * A species' variant pool (spec: trees/Placement.md#variants): each variant grows from its own seed through
 * grammar -> skeleton -> meshing. `generateVariant` is pure (the worker runs it, tests and tools call it directly);
 * the registry holds the summaries placement and drawing read, filled when a stage loads (trees/load.ts).
 */

/**
 * Bump when generated output changes for the same species and seed, or the leaf atlases change (trees/leaftex.ts,
 * `coverageMips`): cached variants and atlases regenerate. A re-baked photo leaf style (scripts/trees/bake-leaves.py)
 * changes its baked mean, which the keys carry (`photoStamp`).
 */
export const GENERATOR_VERSION = 48;

/** A photo leaf style's bake in the cache keys (its mean shade), '' for a drawn style. */
function photoStamp(style: LeafStyle): string {
  const p = leafPhoto(style);
  return p ? `:p${Math.round(p.mean * 1e4)}` : '';
}

export interface TreeVariantInfo {
  species: string;
  index: number;
  seed: number;
  /** Cache key: species hash, variant seed, generator version. */
  key: string;
  height: number;
  radius: number;
  sphere: { cy: number; r: number };
  crown: Crown;
  shadeCrown: Crown;
  foliageColor: V3;
  /** Collision capsules (object space), 7 floats each: ax ay az bx by bz radius. */
  capsules: Float32Array;
  /** Fine shapes (trees/refine.ts): how many foliage sprites the plain shape has to each of this one's (none = 1). */
  farShare?: number;
}

export interface GeneratedVariant {
  info: TreeVariantInfo;
  meshes: VariantMeshes;
}

/**
 * Every variant's seed, rolled once and kept (trees/Placement.md#variants): a tree on a stage stays the same tree when
 * the species or the generator is tuned, and in every season (trees/seasons.ts). A new species or variant appends its
 * own (`variantSeed` gives one from the name until then); never change one.
 */
export const VARIANT_SEEDS: Readonly<Record<string, readonly number[]>> = {
  Pine: [70358897, 4269693251, 1578089916, 1076235523, 683012891, 177544273],
  'Plantation pine': [3997988242, 448287570, 1952667911, 3425810768],
  'Black pine': [30515455, 2221014150, 4294701043, 2983813763],
  'Tall black pine': [1925759533, 3797966878, 1611007792, 4072343043],
  Juniper: [361934921, 1368382076, 1350965330, 1622798451],
  Oak: [1932688229, 2022549835, 810071768, 492729341, 128271731, 514585895],
  Beech: [3810229138, 2546762649, 1672154091, 3124777938],
  Hornbeam: [
    2404071533, 1473670604, 3485273760, 1679923533, 389003024, 3254031550,
  ],
  Walnut: [4038579136, 3383763749, 1270247989, 3007778671],
  'Fruit tree': [3853375954, 3196243622, 548633855, 379381166],
  Plane: [2207387001, 2639677162, 497512196, 2426748478],
  Birch: [3256760060, 2197522715, 384213437, 1608311229],
  Sapling: [1146873700, 533498965, 2424633801, 3078496375],
  Poplar: [3111684880, 4112212371, 3368391776, 471519129],
  Willow: [505561106, 3328646694, 886461919, 987516325],
  Bush: [65603520, 2063287230, 2716028405, 742087121, 2371281032, 3368636538],
  Scrub: [475267810, 525001194, 697908077, 4231664369, 1936238187, 1605077440],
  Hazel: [3129011351, 3794751088, 284786258, 1545100490],
  Thicket: [521185137, 1907814690, 1125057516, 2894165268],
  Broom: [2031750893, 2294386544, 827513804, 2424757531],
  Cypress: [109503874, 25088071, 2002313316, 2425597756],
  'Hedge cypress': [4129058333, 1338393590, 743902381, 2499167811],
  Locust: [1046467012, 2549771480, 820080498, 3887742723],
  Bramble: [997559168, 2581106789, 3213389530, 2692139484],
  'Bare oak': [2500806541, 3944580060, 862084218],
  'Bare locust': [1728467607, 2241591944, 3068857894],
  'Dead pine': [403697114, 1823714893, 1811637147],
  Hemlock: [3137917149, 2105660741, 33649633, 1514693938],
  'White pine': [355792699, 876654725, 3306822033, 740402359],
  Spruce: [4250868778, 590362104, 774267314, 2165939702],
};

/** Seed of a species' variant: its kept seed, the same in every season. */
export function variantSeed(def: SpeciesDef, index: number): number {
  const name = summerOf(def).name;
  return VARIANT_SEEDS[name]?.[index] ?? mix32(hashText(name), index + 1);
}

export function cacheKey(def: SpeciesDef, seed: number): string {
  return `${def.name}:${speciesHash(def).toString(16)}:${seed.toString(16)}:v${GENERATOR_VERSION}${photoStamp(def.foliage.leaf)}`;
}

/** The disk cache key of a leaf style's atlas + mips (trees/worker.ts). */
export function atlasCacheKey(style: LeafStyle): string {
  return `atlas:${style}:v${GENERATOR_VERSION}${photoStamp(style)}`;
}

/** Trunk and first-order limb segments at least `collisionRadius` thick, as capsules (trees/Placement.md#collision). */
export function skeletonCapsules(sk: Skeleton, def: SpeciesDef): Float32Array {
  const out: number[] = [];
  for (const s of sk.segments) {
    if (s.order > 1 || s.r0 < def.collisionRadius) continue;
    out.push(...s.start, ...s.end, s.r0);
  }
  return new Float32Array(out);
}

export function generateVariant(
  def: SpeciesDef,
  index: number,
  limbOrder = 1,
): GeneratedVariant {
  if (def.fine) return generateFine(def, index);
  const seed = variantSeed(def, index);
  const sk = buildSkeleton(derive(def, seed), def);
  const meshes = buildMeshes(sk, def, seed, limbOrder);
  return {
    info: {
      species: def.name,
      index,
      seed,
      key: cacheKey(def, seed),
      height: meshes.height,
      radius: meshes.radius,
      sphere: meshes.sphere,
      crown: meshes.crown,
      shadeCrown: meshes.shadeCrown,
      foliageColor: meshes.foliageColor,
      capsules: skeletonCapsules(sk, def),
    },
    meshes,
  };
}

/**
 * A variant with the fine shapes: near branches and foliage of its own, the plain shape's far branches (they lie on the
 * fine ones' joints; a tree's with its thick second-order limbs), collision and outline, so every tree stands where it would with the plain shapes. A regrown crown
 * (trees/species.ts `FINE_GROWN`) has far branches of its own, scaled to the plain tree's height.
 */
function generateFine(fine: SpeciesDef, index: number): GeneratedVariant {
  // (a shrub's limbs stay inside its leaves)
  const limbs = isShrub(fine.fine!.plain) ? 1 : 2;
  const plain = generateVariant(plainOf(fine), index, limbs);
  const { seed, height, radius, capsules } = plain.info;
  const { share, dense } = fine.fine!.clumps ?? { share: 1, dense: 1 };
  const own = regrown(fine);
  let def = fine;
  if (own) {
    const h = generateVariant(farOf(fine), index).info.height;
    def = { ...fine, lengthScale: (fine.lengthScale * height) / h };
  }
  // (a structured clone keeps shared objects shared)
  const same = !own && !fine.form && fine.bark === fine.fine!.plain.bark;
  const far = same ? plain : generateVariant(farOf(def), index, limbs);
  const sk = buildSkeleton(derive(def, seed), def);
  const meshes = buildMeshes(refine(sk, def, seed), def, seed);
  meshes.levels[1] = far.meshes.levels[1];
  meshes.segments[1] = far.meshes.segments[1];
  return {
    info: {
      ...far.info,
      key: cacheKey(fine, seed),
      height,
      radius,
      capsules,
      sphere: meshes.sphere,
      shadeCrown: meshes.shadeCrown,
      farShare: Math.min(
        1,
        // (a crown with gaps between its clumps is as thin far off)
        (Math.min(1, share * dense) * plain.meshes.sprites.count) /
          Math.max(1, meshes.sprites.count),
      ),
    },
    meshes,
  };
}

/** A variant's foliage (leaf cluster points, object space x y z) and how far its sprites reach past them (m). */
export interface VariantFoliage {
  points: Float32Array;
  margin: number;
}

const foliageCache = new Map<string, VariantFoliage>();

/**
 * Where a variant's leaves are (world/scatter.ts keeps low crowns off the road): its skeleton's leaf points, rebuilt
 * on the spot (a few ms, the same deterministic tree) and kept.
 */
export function variantFoliage(species: string, index: number): VariantFoliage {
  const key = `${species}#${index}`;
  let f = foliageCache.get(key);
  if (!f) {
    const def = getSpecies(species);
    const sk = buildSkeleton(derive(def, variantSeed(def, index)), def);
    const points = new Float32Array(sk.leaves.length * 3);
    let reach = 0;
    sk.leaves.forEach((l, i) => {
      points.set(l.pos, i * 3);
      reach = Math.max(reach, Math.hypot(l.pos[0], l.pos[2]));
    });
    f = {
      points,
      margin: Math.max(0, variantInfo(species, index).radius - reach),
    };
    foliageCache.set(key, f);
  }
  return f;
}

const registry = new Map<string, TreeVariantInfo>();

export function registerVariant(info: TreeVariantInfo): void {
  registry.set(`${info.species}#${info.index}`, info);
}

/**
 * A variant's summary: registered at stage load; generated on the spot where nothing loaded them (node tests,
 * tools), which is the same deterministic result.
 */
export function variantInfo(species: string, index: number): TreeVariantInfo {
  const key = `${species}#${index}`;
  let info = registry.get(key);
  if (!info) {
    info = generateVariant(getSpecies(species), index).info;
    registry.set(key, info);
  }
  return info;
}

export function variantsOf(def: SpeciesDef): number[] {
  return [...Array(variantCount(def)).keys()];
}
