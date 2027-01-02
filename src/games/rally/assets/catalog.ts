/**
 * Asset catalog: pure metadata (no three.js geometry here) so the world /
 * physics layer can ask about variants and colliders without building meshes.
 * Geometry lives in assets/builders/*, wired up in assets/library.ts.
 *
 * Adding an asset:
 *   1. add an entry here (id, category, variants, lods, colliders)
 *   2. add a builder in assets/builders/<category>.ts and register it in BUILDERS
 *   3. reference it from a map (scatter / roadside / props)
 *   4. inspect it at /games/rally/asset-debug.html?asset=<id>
 */
export type AssetCategory =
  | 'vegetation'
  | 'rocks'
  | 'props'
  | 'buildings'
  | 'structures'
  | 'markers'
  | 'cars'
  | 'textures';

export interface ColliderSpec {
  kind: 'cylinder' | 'sphere' | 'box';
  /** box: half extents (local X / Z), scaled by the instance's sx / sz. */
  hx?: number;
  hz?: number;
  /** Local offset (before instance rotation/scale). */
  x?: number;
  y?: number;
  z?: number;
  r: number;
  h?: number;
}

export interface LodSpec {
  /** Use this LOD while camera distance < maxDistance (m). */
  maxDistance: number;
  castShadow: boolean;
  /** Every instance uses variant 0's geometry (one draw call per asset instead of per variant: far LODs). */
  oneVariant?: boolean;
  /** One InstancedMesh per variant, never a merged variant set (heavy variants: every instance would run the vertex shader over all of them). */
  separateVariants?: boolean;
  /**
   * Costly to build (a person: tens of ms, ~100 ms close up): not built for every variant at load. The streamer builds
   * it ahead of the camera, one at a time (`StreamerOptions.prefetch`), and draws the next cheaper LOD until it is there.
   */
  lazy?: boolean;
}

export interface AssetMeta {
  id: string;
  name: string;
  category: AssetCategory;
  description: string;
  /** How many seed variants the world uses (each is a separate shared mesh). */
  variants: number;
  /** Ordered near -> far. Instances beyond the last LOD are culled. */
  lods: LodSpec[];
  colliders?: ColliderSpec[];
  /** Colliders per variant (index = variant), in place of `colliders`: models of very different trunks (pack trees). */
  variantColliders?: ColliderSpec[][];
  /** Per-instance colour jitter (0 = none), applied via instanceColor. */
  tint?: number;
  /** Grass: dry / lush meadow patches from a noise field over the jitter, this strong (0-1; world/meadow-patches.ts). */
  patches?: number;
  /**
   * Knocked over when the car drives through it (no collider, the car is not slowed): falls down and costs a time
   * penalty (world/breakables.ts). `r` = radius and `h` = height (m, unscaled) of the hit test.
   */
  breakable?: {
    r: number;
    h: number;
    slow?: number;
    /** Bursts when hit: the car throws this spray (game/sand-burst.ts) and the drum is replaced by its `sand_spill` twin. */
    burst?: 'sand';
  };
  /** Moved at run time (`InstanceStreamer.setMatrix`): its draw slot is tracked from the first draw, so a move shows at once. */
  moves?: boolean;
  /**
   * Variants the load builds at the `lazy` LODs (default `[0]`): one per distinct set of materials, so every shader
   * compiles behind the loading screen (a test checks that no other variant adds one).
   */
  warm?: number[];
  /**
   * Detail layer only: the scatter places this many times the rule's density and the streamer keeps all of them
   * near the camera (up to the quality preset's `grassNear`), thinning to the rule's density further out.
   */
  nearBoost?: number;
  /**
   * Detail layer only: LOD 0 is for instances within this many metres of a road edge (set when placed, so nothing
   * swaps as the car drives on); the rest start at LOD 1.
   */
  nearRoad?: number;
  /**
   * Streamed instances dither from one level to the next and in / out at the end of the last level instead of popping
   * (world/lod-fade.ts): the plants and the people, the many small things whose pops show.
   */
  fade?: boolean;
  /**
   * Streamed plants end at distances of their own, spread over this share of the last level's reach: with one end for
   * all, the edge of the grass ran over the hillsides ahead of the car.
   */
  thin?: number;
}

/** Standing fans (variants 0-23); 24-41 are low (SPECTATOR_SEATED_FROM..): 24-35 sit, 36-41 squat. */
export const SPECTATOR_VARIANTS = 24;
export const SPECTATOR_SEATED_FROM = 24;
export const SPECTATOR_SEATED_COUNT = 18;
/** Fans waving a hand flag (from variant 42): 6 outfits of North Macedonia, 6 of the USA, then 6 of Germany. */
export const SPECTATOR_FLAG_FROM = 42;
export const SPECTATOR_FLAG_COUNT = 18;
/** The same fans again in winter jackets, from this variant on (`variant % SPECTATOR_WINTER` is the pose). */
export const SPECTATOR_WINTER = 60;
/** Everyday people of the cast (engine/people-cast.data.ts, the winter ones follow them), and those with bare arms. */
export const SPECTATOR_CAST = 15;
export const SPECTATOR_BARE_ARMS: readonly number[] = [4, 6, 11];
/** Team crews again in long sleeves, from this variant on. */
export const CREW_LONG = 36;

/** Most grass the detail layer places near the camera (x the rule density; quality `grassNear` takes a share). */
export const NEAR_GRASS = 5;

/** Grass: blade strips (`nearRoad`, none at present) to 35 m, crossed cards to 110 m. */
const GRASS_LODS: LodSpec[] = [
  { maxDistance: 35, castShadow: false },
  { maxDistance: 110, castShadow: false },
];
/**
 * Grass verge with blade strips: this close to a road edge (m). 0 = none: next to the cards further out the blade
 * tufts read as bare ground, so the verge looked empty as the car came close.
 */
const GRASS_BLADES_ROAD = 0;
/** Grass thins out over this last share of its reach (`AssetMeta.thin`). */
const GRASS_THIN = 0.45;

/** Wheat: 1 m card patches baked from the model, to 90 m (the parcel colour past that). */
const WHEAT_LODS: LodSpec[] = [{ maxDistance: 90, castShadow: false }];

/**
 * Corn: plant cards baked from the model (`engine/maize.ts`) along the roads (the map's rules), row cards further into the fields, both out
 * to the grass range (the parcel colour past that).
 */
const CORN_LODS: LodSpec[] = [{ maxDistance: 110, castShadow: false }];

/** Vineyard rows: full detail near, plainer trunks to 60 m (the end of the shadows), trunks + 2 cards to 160 m, the cards out to 450 m (seen across the plain). */
const VINE_LODS: LodSpec[] = [
  { maxDistance: 30, castShadow: true },
  { maxDistance: 60, castShadow: true },
  { maxDistance: 160, castShadow: false },
  { maxDistance: 450, castShadow: false },
];

/** Service park vehicles built from boxes + wheels, a plain body far away. */
const VEHICLE_LODS: LodSpec[] = [
  { maxDistance: 140, castShadow: true },
  { maxDistance: 480, castShadow: false },
];

/** Service park small props. */
const PROP_LODS: LodSpec[] = [
  { maxDistance: 90, castShadow: true },
  { maxDistance: 260, castShadow: false },
];

/** Forest-floor debris (scans scattered by the hundred): shadows to 65 m, gone by 110 m (the small ones by 80 m). */
const FOREST_LODS: LodSpec[] = [
  { maxDistance: 30, castShadow: true },
  { maxDistance: 65, castShadow: true },
  { maxDistance: 110, castShadow: false, oneVariant: true },
];
const FOREST_SMALL_LODS: LodSpec[] = [
  { maxDistance: 20, castShadow: true },
  { maxDistance: 45, castShadow: false },
  { maxDistance: 80, castShadow: false, oneVariant: true },
];

/** Figures: the base body and its clothes (~7k + ~10k triangles) close up, the same on the 2.5k mid mesh, then far stand-ins (people.ts `farJointedFigure` / `farCrowdFigure`, then `farSilhouette`). The two detailed ones are `lazy`. */
const PEOPLE_LODS: LodSpec[] = [
  { maxDistance: 16, castShadow: true, lazy: true },
  { maxDistance: 60, castShadow: true, lazy: true },
  { maxDistance: 220, castShadow: false },
  { maxDistance: 520, castShadow: false },
];

/** Pack cars: the full model up close, a reduced one out to the end of the shadows, then a plain one (no shadow). */
const carLods = (full: number, reduced: number, far: number): LodSpec[] => [
  { maxDistance: full, castShadow: true, separateVariants: true },
  { maxDistance: reduced, castShadow: true, separateVariants: true },
  { maxDistance: far, castShadow: false, separateVariants: true },
];

/** Service park vans and trucks (pack models, `carLods`): the full model near, shadows out to the end of the park. */
const PACK_VEHICLE_LODS = carLods(50, 140, 480);

/**
 * Reed, cattail and weed cards of the ditches end here (m), as the reed bed's own cards (world/reed-bed.ts
 * WALL_NEAR): past it the ground carries the look on its own.
 */
const DITCH_CARDS = 100;

export const ASSET_CATALOG: AssetMeta[] = [
  // --- vegetation (detail layer; trees and bushes grow from L-systems: trees/species.ts) ---
  {
    id: 'reeds',
    name: 'Reeds',
    category: 'vegetation',
    fade: true,
    description:
      'Reeds for canal / drain banks, one variant cattails: cards baked from CC BY reed and cattail models (no collision, detail layer only).',
    variants: 3,
    lods: [{ maxDistance: DITCH_CARDS, castShadow: false }],
  },
  {
    id: 'cattails',
    name: 'Cattails',
    category: 'vegetation',
    fade: true,
    description:
      'Cattail (Typha) stands for the water of canals and drains: green blades with brown spikes, cards of the reed sheet (no collision, detail layer only).',
    variants: 3,
    lods: [{ maxDistance: DITCH_CARDS, castShadow: false }],
  },
  {
    id: 'cattails_dry',
    name: 'Cattails (dry)',
    category: 'vegetation',
    fade: true,
    description:
      'The cattail stands gone to straw (autumn): the cattail cards recoloured (no collision, detail layer only).',
    variants: 3,
    lods: [{ maxDistance: DITCH_CARDS, castShadow: false }],
  },
  {
    id: 'cattails_young',
    name: 'Cattails (young)',
    category: 'vegetation',
    fade: true,
    description:
      'New cattail shoots of spring (0.7-1.2 m) among the spikes of the year before: the cattail cards drawn short (no collision, detail layer only).',
    variants: 3,
    lods: [{ maxDistance: DITCH_CARDS, castShadow: false }],
  },
  {
    id: 'reeds_dry',
    name: 'Reeds (dry)',
    category: 'vegetation',
    fade: true,
    description:
      'The November reed stand: olive green below, straw above, beige plumes (the reeds-autumn sheet; no collision, detail layer only).',
    variants: 3,
    lods: [{ maxDistance: DITCH_CARDS, castShadow: false }],
  },
  {
    id: 'reeds_old',
    name: 'Reeds (last year)',
    category: 'vegetation',
    fade: true,
    description:
      "Last year's reed stand in spring, bleached straw-grey (the reeds-winter sheet; no collision, detail layer only).",
    variants: 3,
    lods: [{ maxDistance: DITCH_CARDS, castShadow: false }],
  },
  {
    id: 'rust_weeds',
    name: 'Dead weeds (rust)',
    category: 'vegetation',
    fade: true,
    description:
      'Dead docks and knotweed of ditch banks in autumn, a dull rust brown with dark seed spikes, 0.6-1.1 m (no collision, detail layer only).',
    variants: 3,
    lods: [{ maxDistance: 100, castShadow: false }],
  },
  {
    id: 'spoil_heap',
    name: 'Ditch spoil heap',
    category: 'vegetation',
    fade: true,
    description:
      'A heap of earth dredged out of a ditch, 2.5-4 m long and 0.6-1 m high, with cut straw stems sticking out of it. No collision.',
    variants: 4,
    // Near: the clods and the straw, with a shadow; far: a low mound of the same colours (one variant, one draw).
    lods: [
      { maxDistance: DITCH_CARDS, castShadow: true },
      { maxDistance: 220, castShadow: false, oneVariant: true },
    ],
  },
  {
    id: 'reeds_young',
    name: 'Reeds (young)',
    category: 'vegetation',
    fade: true,
    description:
      'New reed shoots of spring (0.8-1.4 m): the reed cards drawn short (no collision, detail layer only).',
    variants: 3,
    lods: [{ maxDistance: DITCH_CARDS, castShadow: false }],
  },
  {
    id: 'fern',
    name: 'Fern',
    category: 'vegetation',
    fade: true,
    description:
      'Fern stands (male fern / bracken, ~0.6 m) of shaded oak and beech woods: cards baked from the CC0 Poly Haven fern scan (no collision, detail layer).',
    variants: 3,
    lods: [{ maxDistance: 90, castShadow: false }],
  },
  {
    id: 'fern_autumn',
    name: 'Fern (autumn)',
    category: 'vegetation',
    fade: true,
    description:
      'The fern stands as rust-brown dead bracken (autumn): the fern cards recoloured by the bake (no collision, detail layer).',
    variants: 3,
    lods: [{ maxDistance: 90, castShadow: false }],
  },
  {
    id: 'pack_pine',
    name: 'Scots pine (pack)',
    category: 'vegetation',
    fade: true,
    description:
      'Scots pines (13, 15 and 31 m) of a CC BY pack: a bare trunk under a few needle clumps, three meshes and the pack billboard far away. Hero trees near the road; solid trunk.',
    variants: 3,
    lods: [
      { maxDistance: 45, castShadow: true },
      { maxDistance: 120, castShadow: true },
      { maxDistance: 480, castShadow: false },
      { maxDistance: 1500, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.22, h: 12 }],
    variantColliders: [
      [{ kind: 'cylinder', r: 0.12, h: 8 }],
      [{ kind: 'cylinder', r: 0.25, h: 10 }],
      [{ kind: 'cylinder', r: 0.4, h: 12 }],
    ],
    tint: 0.08,
  },
  {
    id: 'pack_lilac',
    name: 'Lilac (pack)',
    category: 'vegetation',
    fade: true,
    description:
      'Lilac shrubs and a small tree (2-7 m) of a CC BY pack: the understorey of a car park or a roadside. Drive-through.',
    variants: 3,
    lods: [
      { maxDistance: 40, castShadow: true },
      { maxDistance: 100, castShadow: false },
      { maxDistance: 300, castShadow: false },
    ],
    tint: 0.1,
  },
  {
    id: 'pack_bush',
    name: 'Bush (pack)',
    category: 'vegetation',
    fade: true,
    description:
      'Bushes of 1-1.6 m of a CC BY pack, three levels of detail. Drive-through.',
    variants: 3,
    lods: [
      { maxDistance: 35, castShadow: false },
      { maxDistance: 90, castShadow: false },
      { maxDistance: 240, castShadow: false },
    ],
    tint: 0.1,
  },
  {
    id: 'clipped_hedge',
    name: 'Clipped hedge',
    category: 'vegetation',
    fade: true,
    description:
      'A 2.1 m stretch of a garden hedge clipped square, 1.5 m high, laid end to end. Evergreen. Drive-through.',
    variants: 3,
    lods: [
      { maxDistance: 30, castShadow: true },
      { maxDistance: 90, castShadow: true },
      { maxDistance: 300, castShadow: false },
    ],
    tint: 0.06,
  },
  {
    id: 'cabbage_row',
    name: 'Cabbages',
    category: 'vegetation',
    fade: true,
    description:
      'A 3 m row of head cabbages for a kitchen garden, laid end to end. Drive-through.',
    variants: 3,
    lods: [
      { maxDistance: 7, castShadow: true },
      { maxDistance: 22, castShadow: true },
      { maxDistance: 60, castShadow: false },
      { maxDistance: 160, castShadow: false },
    ],
  },
  // Pack oaks, firs, birches, maples, elms and willows: their models are a chunk of their own (`loadTreePacks`, tree-packs.ts).
  {
    id: 'pack_oak',
    name: 'Oak (pack)',
    category: 'vegetation',
    fade: true,
    description:
      'Oaks of a CC BY pack, young to old (5, 10, 13, 20 m and a broad forked 21 m field oak), the pack season leaves; three meshes and the pack billboard far away. Solid trunk.',
    variants: 5,
    lods: [
      { maxDistance: 40, castShadow: true },
      { maxDistance: 110, castShadow: true },
      { maxDistance: 350, castShadow: false },
      { maxDistance: 1500, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.3, h: 8 }],
    variantColliders: [
      [],
      [{ kind: 'cylinder', r: 0.15, h: 5 }],
      [{ kind: 'cylinder', r: 0.15, h: 6 }],
      [{ kind: 'cylinder', r: 0.5, h: 8 }],
      [{ kind: 'cylinder', r: 0.45, h: 8 }],
    ],
    tint: 0.08,
  },
  {
    id: 'pack_fir',
    name: 'Fir (pack)',
    category: 'vegetation',
    fade: true,
    description:
      'Young firs of a CC BY pack (4.4, 6.6 and 9.3 m, branches to the ground); three meshes and the pack billboard far away. Solid trunk.',
    variants: 3,
    lods: [
      { maxDistance: 30, castShadow: true },
      { maxDistance: 80, castShadow: true },
      { maxDistance: 220, castShadow: false },
      { maxDistance: 1500, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.1, h: 3 }],
    variantColliders: [
      [{ kind: 'cylinder', r: 0.08, h: 2 }],
      [{ kind: 'cylinder', r: 0.1, h: 3 }],
      [{ kind: 'cylinder', r: 0.14, h: 4 }],
    ],
    tint: 0.08,
  },
  {
    id: 'pack_birch',
    name: 'Birch (pack)',
    category: 'vegetation',
    fade: true,
    description:
      'Silver birches of a CC BY pack (10 m: a slim leaning one, a mature one, a broad old one); three meshes and crossed cards baked from the model far away. Solid trunk.',
    variants: 3,
    lods: [
      { maxDistance: 35, castShadow: true },
      { maxDistance: 100, castShadow: true },
      { maxDistance: 250, castShadow: false },
      { maxDistance: 1500, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.25, h: 6 }],
    variantColliders: [
      [{ kind: 'cylinder', r: 0.14, h: 6 }],
      [{ kind: 'cylinder', r: 0.3, h: 6 }],
      [{ kind: 'cylinder', r: 0.35, h: 5 }],
    ],
    tint: 0.08,
  },
  {
    id: 'pack_maple',
    name: 'Maple (pack)',
    category: 'vegetation',
    fade: true,
    description:
      'Maples of a CC BY pack (6, 10, 13.5 and 24 m); three meshes and the pack billboard far away. Solid trunk.',
    variants: 4,
    lods: [
      { maxDistance: 40, castShadow: true },
      { maxDistance: 110, castShadow: true },
      { maxDistance: 300, castShadow: false },
      { maxDistance: 1500, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.2, h: 8 }],
    variantColliders: [
      [{ kind: 'cylinder', r: 0.08, h: 3 }],
      [{ kind: 'cylinder', r: 0.16, h: 5 }],
      [{ kind: 'cylinder', r: 0.17, h: 6 }],
      [{ kind: 'cylinder', r: 0.37, h: 8 }],
    ],
    tint: 0.08,
  },
  {
    id: 'pack_elm',
    name: 'Elm (pack)',
    category: 'vegetation',
    fade: true,
    description:
      'Elms of a CC BY collection (21, 24 and 32 m, open vase-shaped crowns), simplified to three meshes, and crossed cards baked from the model far away. Solid trunk.',
    variants: 3,
    lods: [
      { maxDistance: 40, castShadow: true },
      { maxDistance: 110, castShadow: true },
      { maxDistance: 300, castShadow: false },
      { maxDistance: 1500, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.3, h: 8 }],
    variantColliders: [
      [{ kind: 'cylinder', r: 0.24, h: 6 }],
      [{ kind: 'cylinder', r: 0.3, h: 7 }],
      [{ kind: 'cylinder', r: 0.4, h: 8 }],
    ],
    tint: 0.08,
  },
  {
    id: 'pack_willow',
    name: 'Weeping willow (pack)',
    category: 'vegetation',
    fade: true,
    description:
      'Weeping willows of a CC BY collection (10, 14 and 19 m, curtains of hanging shoots), simplified to three meshes, and crossed cards baked from the model far away. Solid trunk.',
    variants: 3,
    lods: [
      { maxDistance: 40, castShadow: true },
      { maxDistance: 110, castShadow: true },
      { maxDistance: 300, castShadow: false },
      { maxDistance: 1500, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.25, h: 3 }],
    variantColliders: [
      [{ kind: 'cylinder', r: 0.14, h: 2 }],
      [{ kind: 'cylinder', r: 0.22, h: 3 }],
      [{ kind: 'cylinder', r: 0.5, h: 3 }],
    ],
    tint: 0.08,
  },
  {
    id: 'fern',
    name: 'Fern',
    category: 'vegetation',
    fade: true,
    description:
      'Fern stands (male fern / bracken, ~0.6 m) of shaded oak and beech woods: cards baked from the CC0 Poly Haven fern scan (no collision, detail layer).',
    variants: 3,
    lods: [{ maxDistance: 90, castShadow: false }],
  },
  {
    id: 'fern_autumn',
    name: 'Fern (autumn)',
    category: 'vegetation',
    fade: true,
    description:
      'The fern stands as rust-brown dead bracken (autumn): the fern cards recoloured by the bake (no collision, detail layer).',
    variants: 3,
    lods: [{ maxDistance: 90, castShadow: false }],
  },
  {
    id: 'tall_weeds',
    name: 'Tall weeds',
    category: 'vegetation',
    fade: true,
    description:
      'Nettle stands, green and dried, for field margins and ditches: cards of the scanned nettle (no collision, detail layer only).',
    variants: 3,
    lods: [{ maxDistance: 120, castShadow: false }],
  },
  {
    id: 'green_weeds',
    name: 'Green weeds',
    category: 'vegetation',
    fade: true,
    description:
      'Green nettle stands only, for summer woodland edges: the green cells of the nettle scan (no collision, detail layer only).',
    variants: 3,
    lods: [{ maxDistance: 120, castShadow: false }],
  },
  {
    id: 'flower_weeds',
    name: 'Flowering weeds',
    category: 'vegetation',
    fade: true,
    description:
      'Flowering forbs of late-summer verges: the green nettle cards with white and yellow flower heads (no collision, detail layer only).',
    variants: 3,
    lods: [{ maxDistance: 120, castShadow: false }],
  },
  {
    id: 'dry_weeds',
    name: 'Dry weeds',
    category: 'vegetation',
    fade: true,
    description:
      'Nettles and docks dried off yellow-brown: the dried cells of the nettle scan (no collision, detail layer only).',
    variants: 3,
    lods: [{ maxDistance: DITCH_CARDS, castShadow: false }],
  },
  {
    id: 'grass_tuft',
    name: 'Grass tuft',
    category: 'vegetation',
    fade: true,
    description:
      'Blade strips up close, crossed cards of scanned grass further out; variant 1 has a weed margin card (dandelion, celandine). Detail layer.',
    variants: 2,
    lods: GRASS_LODS,
    nearBoost: NEAR_GRASS,
    nearRoad: GRASS_BLADES_ROAD,
    thin: GRASS_THIN,
    tint: 0.2,
    patches: 1,
  },
  {
    id: 'dry_grass',
    name: 'Dry grass',
    category: 'vegetation',
    fade: true,
    description:
      'Golden summer grass: the scans in their dry colour (detail layer). Same construction as grass_tuft.',
    variants: 2,
    lods: GRASS_LODS,
    nearBoost: NEAR_GRASS,
    nearRoad: GRASS_BLADES_ROAD,
    thin: GRASS_THIN,
    tint: 0.18,
    patches: 0.7,
  },
  {
    id: 'tall_grass',
    name: 'Seeding grass',
    category: 'vegetation',
    fade: true,
    description:
      'Knee-high seeding grass of uncut verges and fallow, straw and green stalks mixed (summer, autumn; detail layer). The grass scans drawn tall.',
    variants: 2,
    lods: GRASS_LODS,
    nearBoost: NEAR_GRASS,
    nearRoad: GRASS_BLADES_ROAD,
    thin: GRASS_THIN,
    tint: 0.16,
    patches: 0.9,
  },
  {
    id: 'spring_grass',
    name: 'Spring grass',
    category: 'vegetation',
    fade: true,
    description:
      'Fresh spring grass (detail layer) for maps with a green ground tint; variant 1 has a flowering dandelion margin card. Same construction as grass_tuft.',
    variants: 2,
    lods: GRASS_LODS,
    nearBoost: NEAR_GRASS,
    nearRoad: GRASS_BLADES_ROAD,
    thin: GRASS_THIN,
    tint: 0.16,
    patches: 0.6,
  },
  // Field crops: cards baked from the CC BY wheat model and our corn plant (engine/crops.ts).
  {
    id: 'wheat',
    name: 'Wheat (ripe)',
    category: 'vegetation',
    fade: true,
    description:
      'Ripe wheat: 1 m card patches baked from the CC BY model. Detail layer on wheat parcels, denser along the roads.',
    variants: 4,
    lods: WHEAT_LODS,
    nearBoost: 2,
  },
  {
    id: 'green_wheat',
    name: 'Wheat (spring)',
    category: 'vegetation',
    fade: true,
    description:
      'Young green wheat: the wheat model recoloured green, shorter (set by the map rule). Detail layer.',
    variants: 4,
    lods: WHEAT_LODS,
    nearBoost: 2,
  },
  {
    id: 'wheat_block',
    name: 'Wheat field block',
    category: 'vegetation',
    fade: true,
    description:
      'A 3 x 2 m block of ripe wheat as one instance: the card patch repeated along strips both ways. Fields away from the road.',
    variants: 4,
    lods: WHEAT_LODS,
  },
  {
    id: 'green_wheat_block',
    name: 'Wheat field block (spring)',
    category: 'vegetation',
    fade: true,
    description: 'A 3 x 2 m block of young green wheat as one instance.',
    variants: 4,
    lods: WHEAT_LODS,
  },
  {
    id: 'corn',
    name: 'Corn plant',
    category: 'vegetation',
    fade: true,
    description:
      'Three corn plants (our own model, CC BY leaf texture, cobs in husks) as a baked crossed card. Planted rows along the roads, detail layer.',
    variants: 4,
    lods: CORN_LODS,
  },
  {
    id: 'dry_corn',
    name: 'Corn plant (dry)',
    category: 'vegetation',
    fade: true,
    description:
      'Autumn corn: the corn model recoloured straw-tan. Planted rows, detail layer.',
    variants: 4,
    lods: CORN_LODS,
  },
  {
    id: 'corn_row',
    name: 'Corn row',
    category: 'vegetation',
    fade: true,
    description:
      'A 3 m stretch of a corn row as one baked card: the fields away from the roads (the plants stand along them).',
    variants: 4,
    lods: CORN_LODS,
  },
  {
    id: 'dry_corn_row',
    name: 'Corn row (dry)',
    category: 'vegetation',
    fade: true,
    description: 'A 3 m stretch of an autumn corn row as one baked card.',
    variants: 4,
    lods: CORN_LODS,
  },
  {
    id: 'vine_row',
    name: 'Vineyard row',
    category: 'vegetation',
    fade: true,
    description:
      'A 6 m stretch of a vineyard row (post, wires, five trunks on the cordon, a leaf hedge with grapes). Planted rows.',
    variants: 2,
    lods: VINE_LODS,
  },
  {
    id: 'vine_row_spring',
    name: 'Vineyard row (spring)',
    category: 'vegetation',
    fade: true,
    description: 'The vineyard row in April: young shoots along the cordon.',
    variants: 2,
    lods: VINE_LODS,
  },
  {
    id: 'vine_row_autumn',
    name: 'Vineyard row (autumn)',
    category: 'vegetation',
    fade: true,
    description: 'The vineyard row in October: yellow and rust leaves, picked.',
    variants: 2,
    lods: VINE_LODS,
  },

  // --- rocks -------------------------------------------------------------------
  {
    id: 'rock_boulder',
    name: 'Boulder',
    category: 'rocks',
    description: 'Large scanned mossy boulder. Solid.',
    variants: 4,
    lods: [
      { maxDistance: 60, castShadow: true },
      { maxDistance: 160, castShadow: true },
      { maxDistance: 1000, castShadow: false, oneVariant: true },
    ],
    colliders: [{ kind: 'sphere', r: 0.85, y: 0.35 }],
    tint: 0.1,
  },
  {
    id: 'rock_outcrop',
    name: 'Rock outcrop',
    category: 'rocks',
    description:
      'A piece of a rock band breaking out of a steep hillside (~3 m across, its face at +Z, open back buried in the slope): CC0 Poly Haven rock-face scans; placed in rows along the contour by a scatter rule with `outcrop` (world/outcrops.ts). Solid.',
    variants: 4,
    lods: [
      { maxDistance: 70, castShadow: true, separateVariants: true },
      { maxDistance: 220, castShadow: true, separateVariants: true },
      { maxDistance: 900, castShadow: false, oneVariant: true },
    ],
    colliders: [{ kind: 'box', hx: 1.3, hz: 0.6, z: -0.2, h: 1.6, r: 1.45 }],
    tint: 0.06,
  },
  {
    id: 'rock_small',
    name: 'Small rock',
    category: 'rocks',
    description:
      'Fist-to-football sized rocks scattered on verges. No collision.',
    variants: 4,
    lods: [
      { maxDistance: 40, castShadow: false },
      { maxDistance: 220, castShadow: false, oneVariant: true },
    ],
    tint: 0.12,
  },
  // --- props ---------------------------------------------------------------------
  {
    id: 'hay_bale',
    name: 'Hay bale',
    category: 'props',
    description: 'Round bale used to protect the outside of tight corners.',
    variants: 2,
    lods: [
      { maxDistance: 120, castShadow: true },
      { maxDistance: 700, castShadow: false },
    ],
    colliders: [{ kind: 'sphere', r: 0.7, y: 0.6 }],
  },
  {
    id: 'hay_bale_square',
    name: 'Square hay bales',
    category: 'props',
    description:
      'Stack of three small square straw bales (two side by side, one on top), 1 m long along local X, 0.72 m high. Protects the outside of tight corners.',
    variants: 2,
    lods: [
      { maxDistance: 120, castShadow: true },
      { maxDistance: 700, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 0.52, hz: 0.47, h: 0.72, r: 0.71 }],
  },
  {
    id: 'spectator',
    name: 'Spectator',
    category: 'props',
    description:
      'Fan: one of 15 MakeHuman people, each in their own clothes (scripts/people/cast_list.py). Variant % 15 = person, variant % 8 = standing pose (stand, wave, camera, hands in pockets, cheering, clapping, hands on hips, filming on a phone); variants 24-35: sitting on the ground (only placed on slopes: legs out, knees up), 36-41: deep squat; 42-59: waving a North Macedonia (42-47), USA (48-53) or Germany (54-59) hand flag. 60-119: the same in winter jackets (cold days).',
    variants: SPECTATOR_WINTER * 2,
    lods: PEOPLE_LODS,
    fade: true,
    // A figure on its own, one holding a prop (2: the camera) and one with a hand flag: each brings its materials.
    warm: [0, 2, SPECTATOR_SEATED_FROM, SPECTATOR_FLAG_FROM, SPECTATOR_WINTER],
  },
  {
    id: 'mechanic',
    name: 'Mechanic',
    category: 'props',
    description:
      'Service-park mechanic in team overalls. Variant % 12 = team (builders/teams.ts), variant / 12 = pose (on one knee leaning in low, bent over the nose, on one knee, on their back under a car).',
    variants: 48,
    lods: PEOPLE_LODS,
    fade: true,
  },
  {
    id: 'crew',
    name: 'Team crew',
    category: 'props',
    description:
      'Team member in a team shirt. Variant % 12 = team, variant / 12 = pose (carrying a tyre, engineer with a laptop, manager with crossed arms); 36-71 the same in long sleeves, 72-107 in team jackets (cold days).',
    variants: CREW_LONG * 3,
    lods: PEOPLE_LODS,
    fade: true,
    // With and without something in the hands.
    warm: [0, 24],
  },
  {
    id: 'driver',
    name: 'Driver',
    category: 'props',
    description:
      'Driver / co-driver in a race suit. Variant % 12 = team, variant / 12 = pose (helmet on, arms crossed).',
    variants: 24,
    lods: PEOPLE_LODS,
    fade: true,
    // With and without the helmet.
    warm: [0, 12],
  },
  {
    id: 'crew_seated',
    name: 'Crew in the seats',
    category: 'props',
    description:
      "Driver and co-driver strapped in their seats: closed-visor helmet, head restraint, harness, gloves on the wheel / the pace notes (game/car-crew.ts builds them for each car's cockpit). Here in a demo cockpit: variant % 2 = seat (driver, co-driver), variant / 2 = team (each livery motif in turn).",
    variants: 24,
    lods: PEOPLE_LODS,
  },
  {
    id: 'marshal',
    name: 'Marshal',
    category: 'props',
    description:
      'Stage marshal / official in a hi-vis vest with reflective bands (variant % 6 = vest colour; variants 0-11: variant % 4 = pose stand, pointing, hands in pockets, phone; 12-23: yellow flag, green sign on a pole, radio, arms crossed).',
    variants: 24,
    lods: PEOPLE_LODS,
    fade: true,
    // With and without something in the hands.
    warm: [0, 3],
  },
  {
    id: 'photographer',
    name: 'Photographer',
    category: 'props',
    description:
      'Press photographer / camera operator in a coloured bib. Variant % 6 = pose (long lens raised, low shot, kneeling, shoulder video camera, tripod, camera lowered), variant / 6 % 4 = bib colour.',
    variants: 24,
    lods: PEOPLE_LODS,
    fade: true,
  },
  {
    id: 'visitor',
    name: 'Visitor',
    category: 'props',
    description:
      'Casual person visiting: variant % 4 = pose (walking, drinking, on the phone, standing), variant / 4 = persona (man, woman, child, older man / woman, dress, teen, tourist, coat, big man, small child, fan).',
    variants: 48,
    lods: PEOPLE_LODS,
    fade: true,
    // With and without something in the hands.
    warm: [0, 1],
  },
  {
    id: 'tape_post',
    name: 'Tape post',
    category: 'props',
    description: 'Thin post the spectator tape ties to.',
    variants: 1,
    lods: [{ maxDistance: 300, castShadow: false }],
  },
  {
    id: 'tape_span',
    name: 'Tape span',
    category: 'props',
    description:
      'Red / white spectator tape, 1 m long along X: scaled (sx) to the gap between two tape posts and tilted to the slope (world/tape.ts).',
    variants: 1,
    lods: [{ maxDistance: 300, castShadow: false }],
  },
  {
    id: 'fan_flag',
    name: 'Fan flag',
    category: 'props',
    description:
      'Flag on a pole stuck in the ground among the fans (variant = generic design, saturated colours). Flies along +X.',
    variants: 8,
    lods: [
      { maxDistance: 90, castShadow: true },
      { maxDistance: 450, castShadow: false },
    ],
  },
  {
    id: 'flagpole',
    name: 'Flagpole',
    category: 'props',
    description:
      'National flag of North Macedonia on an 11 m mast (Sredno Vodno car park). Flies along +X. Solid pole.',
    variants: 1,
    lods: [
      { maxDistance: 160, castShadow: true },
      { maxDistance: 600, castShadow: false },
    ],
  },
  {
    id: 'road_barrier',
    name: 'Road barrier',
    category: 'props',
    description:
      'Police / marshal road-closed barrier (boards striped red-white at 45 degrees on tube legs, 2.2 m long, front faces +Z). Closes side-road mouths (MapDef.junctionBarriers). Solid.',
    variants: 1,
    lods: [
      { maxDistance: 250, castShadow: true },
      { maxDistance: 700, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 1.1, hz: 0.08, h: 1, r: 1.1 }],
  },
  {
    id: 'village_sign',
    name: 'Village sign',
    category: 'props',
    description:
      'Village name board on two posts (variant 0 Ajvatovci, 1 Ginovci; Latin + Cyrillic), front faces +Z, back plate has the red end-of-village slash. Solid posts.',
    variants: 2,
    lods: [
      { maxDistance: 140, castShadow: true },
      { maxDistance: 600, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 1, hz: 0.08, h: 2.4, r: 1.1 }],
  },
  {
    id: 'greenhouse_tunnel',
    name: 'Greenhouse tunnel',
    category: 'props',
    description:
      'Plastic garden greenhouse tunnel: milky film over steel hoops, 6 m wide, 2.8 m high, long axis along X (variant 0 18 m long, 1 12 m). Solid.',
    variants: 2,
    lods: [
      { maxDistance: 150, castShadow: true },
      { maxDistance: 900, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 9, hz: 3.1, h: 2.4, r: 9.6 }],
    variantColliders: [
      [{ kind: 'box', hx: 9, hz: 3.1, h: 2.4, r: 9.6 }],
      [{ kind: 'box', hx: 6, hz: 3.1, h: 2.4, r: 6.8 }],
    ],
  },
  {
    id: 'swimming_pool',
    name: 'Swimming pool',
    category: 'props',
    description:
      'Garden swimming pool in a stone coping, long axis along X (variant 0 8 x 4 m, 1 6 x 3.5 m).',
    variants: 2,
    lods: [
      { maxDistance: 120, castShadow: false },
      { maxDistance: 400, castShadow: false },
    ],
  },
  {
    id: 'street_lamp',
    name: 'Street lamp',
    category: 'props',
    description:
      'Galvanised village street lamp, arm over the road (+Z). Solid pole.',
    variants: 1,
    lods: [
      { maxDistance: 110, castShadow: true },
      { maxDistance: 700, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.12, h: 8 }],
  },
  {
    id: 'cobra_lamp',
    name: 'Highway lamp',
    category: 'props',
    description:
      'Galvanised ~10 m highway mast, a long arm over the lanes (+Z) and a cobra-head housing. Solid pole.',
    variants: 1,
    lods: [
      { maxDistance: 140, castShadow: true },
      { maxDistance: 800, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.16, h: 10 }],
  },
  {
    id: 'twin_lamp',
    name: 'Median highway lamp',
    category: 'props',
    description:
      'Galvanised ~12 m mast for a median barrier, an arm over each carriageway (+Z / -Z) with a flat head. Solid pole.',
    variants: 1,
    lods: [
      { maxDistance: 140, castShadow: true },
      { maxDistance: 800, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.17, h: 12 }],
  },
  {
    id: 'tree_pit',
    name: 'Street tree pit',
    category: 'props',
    description:
      'Square soil pit with a granite edging round a street tree, flat on the sidewalk. No collider.',
    variants: 1,
    lods: [{ maxDistance: 90, castShadow: false }],
  },
  {
    id: 'traffic_signal',
    name: 'Traffic signal',
    category: 'props',
    description:
      'City traffic signal: grey pole, 5 m mast arm over the road (+Z), three-lamp heads facing +X (on the arm and the pole), a pedestrian head. Generic. Solid pole.',
    variants: 1,
    lods: [
      { maxDistance: 120, castShadow: true },
      { maxDistance: 500, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.14, h: 6 }],
  },
  {
    id: 'wall_lamp',
    name: 'Wall lamp',
    category: 'props',
    description:
      'Caged bulkhead lamp (Poly Haven model) on a retaining wall face (z = 0), its middle at 3.6 m, lens towards the sidewalk (+Z).',
    variants: 1,
    lods: [
      { maxDistance: 90, castShadow: false },
      { maxDistance: 300, castShadow: false },
    ],
  },
  // --- buildings (unit footprint, scaled per instance: sx = width, sy = height, sz = depth) ---
  {
    id: 'house_pitched',
    name: 'House (sloped roof)',
    category: 'buildings',
    description:
      'Village house: rendered / brick walls, red tile hip or gable roof with eaves, gutters and a chimney (windows = `house_windows`, front door = `house_door`). Unit 1x1x1, scaled to the real footprint. Variants 0-3 one floor (0-2 render, 3 clay brick; hip on even, gable on odd), 4-7 two floors.',
    variants: 8,
    lods: [
      { maxDistance: 160, castShadow: true },
      { maxDistance: 2600, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 0.5, hz: 0.5, h: 1, r: 0.71 }],
    tint: 0.06,
  },
  {
    id: 'house_stone',
    name: 'House (rubble stone)',
    category: 'buildings',
    description:
      'Old mountain-village house in lime-plastered rubble stone, red tile roof with eaves and a chimney (a separate asset so the render houses stay a small variant set). Variants 0 hip / 1 gable one floor, 2-3 two floors.',
    variants: 4,
    lods: [
      { maxDistance: 160, castShadow: true },
      { maxDistance: 2600, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 0.5, hz: 0.5, h: 1, r: 0.71 }],
    tint: 0.06,
  },
  {
    id: 'building_flat',
    name: 'Building (flat roof)',
    category: 'buildings',
    description:
      'Flat-roofed building: 0/1 industrial hall (roof fascia, roller door, side door), 2 unfinished brick block, 3 rendered block (overhanging roof slab; windows = `house_windows`, front door = `house_door`). Unit 1x1x1, scaled to the footprint. Variants 4-7 two floors.',
    variants: 8,
    lods: [
      { maxDistance: 160, castShadow: true },
      { maxDistance: 2600, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 0.5, hz: 0.5, h: 1, r: 0.71 }],
    tint: 0.05,
  },
  {
    id: 'house_windows',
    name: 'House windows',
    category: 'buildings',
    description:
      'The windows of a box building, on the same unit box scaled to its footprint and wall height: real size (frame, glass, mullion and transom, sill), about one per 3.2 m of wall, at most 8 along the long walls and 4 along the short ones (a longer wall keeps the pitch and leaves its ends blank); the front wall leaves a column to the door. Their own asset, without shadows, so the box stays light. Variants: 0 / 1 one floor (white / grey frames), 2 / 3 two floors.',
    variants: 4,
    lods: [{ maxDistance: 160, castShadow: false, separateVariants: true }],
  },
  {
    id: 'house_door',
    name: 'House door',
    category: 'buildings',
    description:
      'Front door of the box buildings, real size (never scaled): frame, leaf with a top light, handle, a concrete step that goes into the ground. Stands on the ground at the wall the building faces the road or the slope with (world/buildings.ts). Variants: 0 house, 1 unfinished brick house, 2 rendered block, 3 brick block. Opens to +Z.',
    variants: 4,
    lods: [{ maxDistance: 160, castShadow: false }],
  },
  // --- street vehicles (city maps) --------------------------------------------------
  {
    id: 'street_car',
    name: 'Street car',
    category: 'props',
    description:
      'Parked car: a model of the CC BY packs with its own textures (street-car-models.ts). Variants 0-9 are the models (hatch, pickup, sport, minivan, SUV, coupe, off-road, compact, sedan, wagon) in a seeded paint; 10 = white hatch, 11 = dark sedan, 12 = white minivan, 13 = red hatch (placed on purpose). Faces +X. Solid.',
    variants: 14,
    lods: carLods(40, 100, 420),
    colliders: [{ kind: 'box', hx: 2.3, hz: 0.96, h: 1.4, r: 2.5 }],
  },
  {
    id: 'taxi',
    name: 'Taxi',
    category: 'props',
    description:
      'Yellow cab with a lit "TAXI" roof sign (generic word, no operator name) and a black stripe (the sedan model, faces +X). Solid.',
    variants: 1,
    lods: carLods(40, 100, 420),
    colliders: [{ kind: 'box', hx: 2.3, hz: 0.96, h: 1.5, r: 2.5 }],
  },
  {
    id: 'police_car',
    name: 'Police car',
    category: 'props',
    description:
      'US patrol car (its own model and textures): black and white, red / blue roof light bar, push bumper, "POLICE" (generic, no real agency name). 5.2 m, faces +X. Solid.',
    variants: 1,
    lods: carLods(50, 120, 480),
    colliders: [{ kind: 'box', hx: 2.6, hz: 1.0, h: 1.65, r: 2.8 }],
  },
  {
    id: 'fire_truck',
    name: 'Fire truck (USA)',
    category: 'props',
    description:
      'US fire engine (its own model and textures, roof ladder and light bar; ~9 m): the one of the USA map. Faces +X. Solid.',
    variants: 1,
    lods: carLods(40, 120, 600),
    colliders: [{ kind: 'box', hx: 4.5, hz: 1.4, h: 3.3, r: 4.8 }],
  },
  {
    id: 'fire_truck_mk',
    name: 'Fire truck (North Macedonia)',
    category: 'props',
    description:
      'Fire engine of the Macedonian maps (its own model and textures, roof ladder, blue lights; 8 m). Faces +X. Solid.',
    variants: 1,
    lods: carLods(40, 120, 600),
    colliders: [{ kind: 'box', hx: 4.0, hz: 1.3, h: 3.1, r: 4.3 }],
  },
  {
    id: 'old_tractor',
    name: 'Old tractor',
    category: 'props',
    description:
      'Small 1950s farm tractor, red with grey rims (its own model and textures; 2.9 m). Faces +X. Solid.',
    variants: 1,
    lods: carLods(35, 110, 420),
    colliders: [{ kind: 'box', hx: 1.45, hz: 0.8, h: 1.3, r: 1.7 }],
  },
  {
    id: 'ambulance',
    name: 'Ambulance (Europe)',
    category: 'props',
    description:
      'European ambulance (a high-roof van with its own shape and textures): orange stripes, blue light bar, "AMBULANCE", 112 and the Star of Life (no agency name or maker badge; 5 m). Faces +X. Solid.',
    variants: 1,
    lods: carLods(50, 130, 520),
    colliders: [{ kind: 'box', hx: 2.58, hz: 1.0, h: 2.4, r: 2.8 }],
  },
  {
    id: 'ambulance_us',
    name: 'Ambulance (USA)',
    category: 'props',
    description:
      'US box ambulance (its own model, textures and lettering: "AMBULANCE", Star of Life, no agency name; 7 m). Faces +X. Solid.',
    variants: 1,
    lods: carLods(50, 140, 520),
    colliders: [{ kind: 'box', hx: 3.45, hz: 1.25, h: 2.6, r: 3.7 }],
  },
  // --- service park (rally paddock; builders/service.ts, teams in builders/teams.ts) ---------------
  {
    id: 'service_truck',
    name: 'Service truck',
    category: 'props',
    description:
      'Team box truck (8 m) in team colours (variant = team) with a side awning on +Z. Faces +X. Solid body + awning legs.',
    variants: 12,
    lods: PACK_VEHICLE_LODS,
    colliders: [
      { kind: 'box', hx: 4.0, hz: 1.2, h: 3.1, r: 4.2 },
      { kind: 'cylinder', x: -3.8, z: 4.8, r: 0.07, h: 2.7 },
      { kind: 'cylinder', x: 0.5, z: 4.8, r: 0.07, h: 2.7 },
    ],
  },
  {
    id: 'service_semi',
    name: 'Team semi truck',
    category: 'props',
    description:
      'Team tractor-trailer (17.5 m) in team colours (variant = team), the baked lorry model with its textures, the back row of a parc. Faces +X. Solid.',
    variants: 12,
    lods: VEHICLE_LODS,
    colliders: [{ kind: 'box', hx: 8.8, hz: 1.35, h: 4, r: 9.2 }],
  },
  {
    id: 'service_tow',
    name: 'Recovery tow truck',
    category: 'props',
    description:
      'Roll-back tow truck (7 m) of a parc fermé, one colour all over (variant 0 yellow, 1 white, 2 red, 3 blue), the baked lorry cab with its textures. Faces +X. Solid.',
    variants: 4,
    lods: VEHICLE_LODS,
    colliders: [{ kind: 'box', hx: 3.5, hz: 1.35, h: 2.9, r: 3.8 }],
  },
  {
    id: 'service_van',
    name: 'Service van',
    category: 'props',
    description:
      'Team panel van (5.6 m, variant = team) with side stripes. Faces +X. Solid.',
    variants: 12,
    lods: PACK_VEHICLE_LODS,
    colliders: [{ kind: 'box', hx: 2.8, hz: 1.1, h: 2.6, r: 3.0 }],
  },
  {
    id: 'car_trailer',
    name: 'Car trailer',
    category: 'props',
    description:
      'Car transporter trailer, tandem axle: two runways on a ladder chassis, ramps pinned upright at the back, wheel stops, tie-down rails, mudguards, tail lamps, A-frame drawbar with jockey wheel to +X (variant 0 galvanised, 1 dark). Solid.',
    variants: 2,
    lods: VEHICLE_LODS,
    colliders: [{ kind: 'box', hx: 2.6, hz: 1.05, h: 0.9, r: 2.9 }],
  },
  {
    id: 'pickup',
    name: 'Pickup',
    category: 'props',
    description:
      'Double-cab pickup in team colours (variant = team), open bed. Faces +X. Solid.',
    variants: 12,
    lods: PACK_VEHICLE_LODS,
    colliders: [{ kind: 'box', hx: 2.6, hz: 1.0, h: 1.9, r: 2.8 }],
  },
  {
    id: 'gazebo',
    name: 'Gazebo 3 x 3',
    category: 'props',
    description:
      'Pop-up tent 3 x 3 m, open sides: peaked canopy with a valance on a folding frame, weighted feet (variant = team, 12 = white timekeeper tent). Solid legs.',
    variants: 13,
    lods: PROP_LODS,
    // The legs with the weights on their feet.
    colliders: [-1.45, 1.45].flatMap((x) =>
      [-1.45, 1.45].map((z) => ({
        kind: 'cylinder' as const,
        x,
        z,
        r: 0.18,
        h: 2.45,
      })),
    ),
  },
  {
    id: 'gazebo_long',
    name: 'Gazebo 3 x 6',
    category: 'props',
    description:
      'Pop-up tent 6 x 3 m (long side along X), open sides: canopy with a ridge between two peaks, valance, folding frame, weighted feet (variant = team, 12 = white timekeeper tent). Solid legs.',
    variants: 13,
    lods: PROP_LODS,
    colliders: [-2.95, 0, 2.95].flatMap((x) =>
      [-1.45, 1.45].map((z) => ({
        kind: 'cylinder' as const,
        x,
        z,
        r: 0.18,
        h: 2.45,
      })),
    ),
  },
  {
    id: 'team_car',
    name: 'Team car',
    category: 'props',
    description:
      'Service-park rally car (placement + collider only: world/park-car-mesh.ts draws the real car model, world/park-cars.ts picks it per team). Variants 0-11 = team on its wheels, 12-23 = raised on axle stands with the rear wheels off. Faces +X. Solid.',
    variants: 24,
    lods: [{ maxDistance: 1, castShadow: false, oneVariant: true }],
    colliders: [{ kind: 'box', hx: 2.3, hz: 0.96, h: 1.4, r: 2.5 }],
  },
  {
    id: 'tyre_stack',
    name: 'Tyre stack',
    category: 'props',
    description: 'Stack of 2-4 rally tyres (variant % 3).',
    variants: 3,
    lods: PROP_LODS,
    colliders: [{ kind: 'cylinder', r: 0.36, h: 0.9 }],
  },
  {
    id: 'tool_chest',
    name: 'Tool chest',
    category: 'props',
    description:
      'Rolling tool chest, top box on a cabinet (SimReady scan, variant = body colour). Front faces +Z. Solid.',
    variants: 4,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.38, hz: 0.2, h: 1.12, r: 0.45 }],
  },
  {
    id: 'tyre_rack',
    name: 'Tyre rack',
    category: 'props',
    description:
      'Wire tyre rack (SimReady scan) with rally tyres in its two cradles (variant = full, half, a few). Front faces +Z. Solid.',
    variants: 3,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.64, hz: 0.31, h: 1.3, r: 0.72 }],
  },
  {
    id: 'tyre_stillage',
    name: 'Tyre stillage',
    category: 'props',
    description:
      'Open steel tyre stillage (SimReady scan), 2.3 m along X, rally tyres standing on its base rails (variant = 6, 4, 2). Solid.',
    variants: 3,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 1.15, hz: 0.46, h: 1.03, r: 1.25 }],
  },
  {
    id: 'jerrycan',
    name: 'Jerrycan',
    category: 'props',
    description:
      'Green steel jerrycan, one or two side by side along X (variant; Poly Haven model). Drive-through.',
    variants: 2,
    lods: PROP_LODS,
  },
  {
    id: 'jack_stands',
    name: 'Axle stands',
    category: 'props',
    description:
      'Two axle stands and a small red pail on the works bay floor (SimReady scans). Drive-through.',
    variants: 1,
    lods: PROP_LODS,
  },
  {
    id: 'table_chairs',
    name: 'Table and chairs',
    category: 'props',
    description:
      'Slatted bistro table with a folding chair on each side (+Z / -Z; Poly Haven model). Solid table.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.4, hz: 0.4, h: 0.75, r: 0.9 }],
  },
  {
    id: 'generator',
    name: 'Generator',
    category: 'props',
    description:
      'Portable petrol generator in its tube frame, control panel towards +Z (Poly Haven model). Solid.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.41, hz: 0.29, h: 0.58, r: 0.5 }],
  },
  {
    id: 'feather_flag',
    name: 'Feather flag',
    category: 'props',
    description:
      'Team feather flag on a pole (variant = team), two-sided, faces +Z. No collision.',
    variants: 12,
    lods: PROP_LODS,
  },
  {
    id: 'ground_sheet',
    name: 'Ground sheet',
    category: 'props',
    description:
      'Flat tarp 1 x 1 m, scaled by the instance (sx / sz) to a work area; variants slate, grey, olive, black. No collision.',
    variants: 4,
    lods: [{ maxDistance: 160, castShadow: false }],
  },
  {
    id: 'trolley_jack',
    name: 'Trolley jack',
    category: 'props',
    description:
      'Low-profile floor jack, handle up (SimReady scan). No collision.',
    variants: 1,
    lods: PROP_LODS,
  },
  {
    id: 'tripod_light',
    name: 'Tripod flood light',
    category: 'props',
    description:
      'Three-head LED flood light on a tripod, lamps towards +Z (SimReady scan). No collision.',
    variants: 1,
    lods: PROP_LODS,
  },
  {
    id: 'extinguisher_stand',
    name: 'Fire extinguisher',
    category: 'props',
    description:
      'Fire extinguisher in its orange cone stand (SimReady scan). No collision.',
    variants: 1,
    lods: PROP_LODS,
  },
  {
    id: 'wheelbarrow',
    name: 'Wheelbarrow',
    category: 'props',
    description: 'Metal wheelbarrow (SimReady scan), wheel towards +Z. Solid.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.33, hz: 0.85, h: 0.7, r: 0.95 }],
  },
  {
    id: 'hand_truck',
    name: 'Hand truck',
    category: 'props',
    description: 'Red two-wheel hand truck (SimReady scan). No collision.',
    variants: 1,
    lods: PROP_LODS,
  },
  {
    id: 'step_ladder',
    name: 'Step ladder',
    category: 'props',
    description: 'Aluminium step ladder, open (SimReady scan). No collision.',
    variants: 1,
    lods: PROP_LODS,
  },
  {
    id: 'wheelie_bin',
    name: 'Wheelie bin',
    category: 'props',
    description: 'Green wheeled bin with lid (SimReady scan). Solid.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.42, hz: 0.44, h: 1.1, r: 0.6 }],
  },
  {
    id: 'utility_box',
    name: 'Utility cabinet',
    category: 'props',
    description:
      'Green roadside electrical cabinet, doors towards +Z (Poly Haven models; variant 0 narrow, 1 wide). Village streets. Solid.',
    variants: 2,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.46, hz: 0.22, h: 1.12, r: 0.5 }],
  },
  {
    id: 'street_bin',
    name: 'Dustbin',
    category: 'props',
    description:
      'Galvanised dustbin, its lid leaning against it (Poly Haven model). Village streets. Solid.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'cylinder', r: 0.3, h: 0.9 }],
  },
  {
    id: 'bench',
    name: 'Bench',
    category: 'props',
    description:
      'Slatted bench with a back rest, seat towards +Z, 2 m along X (Poly Haven model). Village streets. Solid.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 1.02, hz: 0.34, h: 0.87, r: 1.08 }],
  },
  {
    id: 'picnic_table',
    name: 'Picnic table',
    category: 'props',
    description:
      'Weathered wooden picnic table with its two benches, 3 m along X (Poly Haven model). Solid.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 1.5, hz: 1.1, h: 0.75, r: 1.6 }],
  },
  {
    id: 'pallet_stack',
    name: 'Pallet stack',
    category: 'props',
    description:
      'Wooden pallets, 1-4 stacked (SimReady scans; variant % 3 = euro, block, plain; variant / 3 = height). Solid.',
    variants: 12,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.6, hz: 0.5, h: 0.9, r: 0.8 }],
  },
  {
    id: 'drum',
    name: 'Drum',
    category: 'props',
    description:
      'Steel drum, small blue drum or tall blue barrel (SimReady scans, variant). Solid.',
    variants: 3,
    lods: PROP_LODS,
    colliders: [{ kind: 'cylinder', r: 0.32, h: 0.9 }],
  },
  {
    id: 'ibc_tank',
    name: 'IBC tank',
    category: 'props',
    description: 'IBC tank in a cage on a pallet (SimReady scan). Solid.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.53, hz: 0.63, h: 1.2, r: 0.85 }],
  },
  {
    id: 'crate',
    name: 'Plywood crate',
    category: 'props',
    description: 'Plywood shipping crate (SimReady scan). Solid.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.5, hz: 0.5, h: 1.0, r: 0.75 }],
  },
  {
    id: 'forklift',
    name: 'Pallet stacker',
    category: 'props',
    description:
      'Walk-behind electric pallet stacker, forks towards +Z (SimReady scan). Solid.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.42, hz: 0.95, h: 1.9, r: 1.1 }],
  },
  {
    id: 'pallet_jack',
    name: 'Pallet jack',
    category: 'props',
    description:
      'Hand pallet jack, forks towards +Z (SimReady scan). No collision.',
    variants: 1,
    lods: PROP_LODS,
  },
  {
    id: 'forest_stump',
    name: 'Tree stump',
    category: 'props',
    description:
      'Old tree stump in its litter skirt, sunk into the ground (Poly Haven scans, variant 0 / 1). Solid.',
    variants: 2,
    lods: FOREST_LODS,
    fade: true,
    colliders: [{ kind: 'cylinder', r: 0.32, h: 0.35 }],
    tint: 0.08,
  },
  {
    id: 'forest_log',
    name: 'Dead log',
    category: 'props',
    description:
      'Thin dead log lying on the ground, 3 m along X (Poly Haven scan). Solid.',
    variants: 1,
    lods: FOREST_LODS,
    fade: true,
    colliders: [{ kind: 'box', hx: 1.45, hz: 0.13, h: 0.24, r: 1.5 }],
    tint: 0.08,
  },
  {
    id: 'forest_trunk',
    name: 'Fallen trunk',
    category: 'props',
    description:
      'Heavy fallen trunk with split bark and a broken branch stub, 4 m along X (Poly Haven scan). Solid.',
    variants: 1,
    lods: FOREST_LODS,
    fade: true,
    colliders: [{ kind: 'box', hx: 1.9, hz: 0.3, h: 0.55, r: 2 }],
    tint: 0.08,
  },
  {
    id: 'forest_branches',
    name: 'Dead branches',
    category: 'props',
    description:
      'Dry fallen branches, about 1.1 x 1.3 m (Poly Haven scan; variant 1 = a small pile). No collision.',
    variants: 2,
    lods: FOREST_SMALL_LODS,
    fade: true,
    tint: 0.1,
  },
  {
    id: 'forest_roots',
    name: 'Exposed roots',
    category: 'props',
    description:
      'Patch of exposed pine roots in dark forest soil, about 1.7 x 0.9 m (Poly Haven scan, variant 0 / 1). No collision.',
    variants: 2,
    lods: FOREST_SMALL_LODS,
    fade: true,
    tint: 0.08,
  },
  {
    id: 'food_truck',
    name: 'Catering van',
    category: 'props',
    description:
      'Catering van (variant = colour) with a serving hatch and awning flap on +Z. Faces +X. Solid.',
    variants: 3,
    lods: PACK_VEHICLE_LODS,
    colliders: [{ kind: 'box', hx: 2.8, hz: 1.1, h: 2.4, r: 3.0 }],
  },
  {
    id: 'porta_toilet',
    name: 'Portable toilet',
    category: 'props',
    description: 'Portable toilet cabin (variant = colour), door on +Z. Solid.',
    variants: 3,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 0.6, hz: 0.6, h: 2.3, r: 0.85 }],
  },
  {
    id: 'fuel_trailer',
    name: 'Fuel trailer',
    category: 'props',
    description:
      'Refuelling trailer: lying tank on a two-wheel chassis. Faces +X. Solid.',
    variants: 1,
    lods: VEHICLE_LODS,
    colliders: [{ kind: 'box', hx: 1.7, hz: 0.75, h: 2, r: 1.9 }],
  },
  {
    id: 'control_board',
    name: 'Control board',
    category: 'props',
    description:
      'Time-control board on a post, symbols only (variant 0 yellow with a clock disc, 1 red with a white bar). Faces +Z. Solid post.',
    variants: 2,
    lods: PROP_LODS,
    colliders: [{ kind: 'cylinder', r: 0.07, h: 2.3 }],
  },
  {
    id: 'finish_board',
    name: 'Flying finish board',
    category: 'props',
    description:
      'Low square orange-red flying finish board with a black ring and a chequered flag (no wording) on a short wooden stake, one in each verge (StageDef.finishSign boards). Faces +Z. Breakable.',
    variants: 1,
    lods: PROP_LODS,
    breakable: { r: 0.1, h: 1 },
  },
  {
    id: 'start_lights',
    name: 'Start light post',
    category: 'props',
    description:
      'Hill-climb start light post beside the start line: a black light column (two red lamps lit, two green), a countdown clock with red LED digits and a photocell head on a galvanised post. Faces +Z. Solid post.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'cylinder', r: 0.12, h: 2.8 }],
  },
  {
    id: 'office_container',
    name: 'Office container',
    category: 'props',
    description:
      "Officials' site office container, 6 x 2.4 m: white panels, red corner posts, two windows and a door on +Z, a red lamp box on the roof. Long side along X. Solid.",
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 3.03, hz: 1.22, h: 2.8, r: 3.3 }],
  },
  {
    id: 'scaffold_tower',
    name: 'Scaffold tower',
    category: 'props',
    description:
      'Two-lift frame scaffold, 2.6 x 1.4 m, platform at 4 m with guard rails, a ladder at -X, two flags at the back (variant 0 Germany and Thuringia, 1 plain club colours). Long side along X. Solid.',
    variants: 2,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 1.35, hz: 0.75, h: 5, r: 1.55 }],
  },
  {
    id: 'bus_stop_sign',
    name: 'Bus stop pole',
    category: 'props',
    description:
      'German bus stop pole: round yellow sign with a green ring and "H" (both faces), timetable case. Faces +Z. Breakable.',
    variants: 1,
    lods: PROP_LODS,
    breakable: { r: 0.06, h: 2.8 },
  },
  {
    id: 'bus_shelter',
    name: 'Bus shelter',
    category: 'props',
    description:
      'Country bus shelter, 3 x 1.5 m: steel frame, glass back and sides, mono-pitch roof, wooden bench, a bin. Open front at +Z, long side along X. Solid.',
    variants: 1,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 1.55, hz: 0.8, h: 2.5, r: 1.75 }],
  },
  {
    id: 'log_stack',
    name: 'Log stack',
    category: 'props',
    description:
      'Stack of 4 m spruce logs by a forest track, the logs along Z, the pile ~5.5 m along X and ~1.7 m high (variant 1: 3.5 m), sawn ends at +/-Z. Solid.',
    variants: 2,
    lods: PROP_LODS,
    colliders: [{ kind: 'box', hx: 2.8, hz: 2.05, h: 1.7, r: 3.4 }],
  },
  // --- highway structures ----------------------------------------------------------
  {
    id: 'power_pylon',
    name: 'Power pylon',
    category: 'structures',
    description:
      'Lattice transmission tower, 28 m, the line runs along local X (arms along Z). The cables are a line mesh (world/power-line-mesh.ts). Solid legs.',
    variants: 1,
    lods: [
      { maxDistance: 320, castShadow: true },
      { maxDistance: 2800, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 2.4, h: 12 }],
  },
  {
    id: 'power_pole',
    name: 'Power pole',
    category: 'structures',
    description:
      'Wooden distribution pole, 10 m, steel cross arm along local Z with three insulators each way along the line (the line runs along local X; Poly Haven model). Solid.',
    variants: 1,
    lods: [
      { maxDistance: 160, castShadow: true },
      { maxDistance: 900, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.14, h: 10 }],
  },
  {
    id: 'catenary_mast',
    name: 'Catenary mast',
    category: 'structures',
    description:
      'Railway overhead-line mast, 7.9 m H-beam, the cantilever reaches 3.1 m along local +Z to the track centre (world/railways.ts). The wires are a line mesh (world/rail-mesh.ts). Solid.',
    variants: 1,
    lods: [
      { maxDistance: 180, castShadow: true },
      { maxDistance: 1100, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 0.28, h: 8 }],
  },
  {
    id: 'millennium_cross',
    name: 'Millennium Cross',
    category: 'structures',
    description:
      '66 m white lattice steel Latin cross (the 2002 monument above Skopje): LOD 0 full lattice, LOD 1 coarse, LOD 2 solid slabs (drawn with the horizon backdrop, world/horizon.ts). Foot 8 m below the origin. Solid.',
    variants: 1,
    lods: [
      { maxDistance: 450, castShadow: true },
      { maxDistance: 1100, castShadow: false },
      { maxDistance: 6000, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 2.2, h: 20 }],
  },
  {
    id: 'antenna_mast',
    name: 'Antenna mast',
    category: 'structures',
    description:
      '155 m red / white triangular lattice mast (the antenna tower on the Vodno ridge): LOD 2 = tapered prism for the horizon backdrop. Solid base.',
    variants: 1,
    lods: [
      { maxDistance: 500, castShadow: true },
      { maxDistance: 1500, castShadow: false },
      { maxDistance: 6000, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 3.2, h: 20 }],
  },
  {
    id: 'gondola_pylon',
    name: 'Cable car pylon',
    category: 'structures',
    description:
      'Lattice support of a gondola line, 20 m at unit scale (instances scale it), ropes along local X over two sheave trains (world/aerialway.ts, aerialway-mesh.ts). Solid legs.',
    variants: 1,
    lods: [
      { maxDistance: 300, castShadow: true },
      { maxDistance: 2800, castShadow: false },
    ],
    colliders: [{ kind: 'cylinder', r: 1.8, h: 12 }],
  },
  {
    id: 'concrete_block',
    name: 'Concrete block',
    category: 'structures',
    description:
      'Weathered concrete block, unit 1x1x1 scaled per instance (sx / sy / sz): bridge piers, abutments, retaining walls. Solid.',
    variants: 1,
    lods: [
      { maxDistance: 220, castShadow: true },
      { maxDistance: 1800, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 0.5, hz: 0.5, h: 1, r: 0.71 }],
  },
  {
    id: 'jersey_barrier',
    name: 'Jersey barrier',
    category: 'structures',
    description:
      'New Jersey concrete barrier, 4 m long along local X, 0.81 m high. Median / bridge-edge barrier, placed every 4 m. Solid.',
    variants: 3,
    lods: [
      { maxDistance: 180, castShadow: true },
      { maxDistance: 900, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 2, hz: 0.3, h: 0.81, r: 2.02 }],
  },
  {
    id: 'crash_cushion',
    name: 'Crash cushion',
    category: 'structures',
    description:
      'Concrete backup block with a graduated row of yellow sand drums (black bands), 5.2 m long along local X, nose at +X. Placed at the nose of a gore area facing the traffic. Solid.',
    variants: 1,
    lods: [
      { maxDistance: 110, castShadow: true },
      { maxDistance: 400, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 2.85, hz: 0.95, h: 0.9, r: 3 }],
  },
  {
    id: 'sand_barrel',
    name: 'Sand barrel',
    category: 'structures',
    description:
      'Yellow sand-filled crash cushion drum with a black lid, 0.9 m across, 1.05 m tall. Placed in rows in front of a rigid nose facing traffic (a gore Jersey, a rail end). Bursts when hit: sprays sand, leaves a `sand_spill` and takes a little speed off the car.',
    variants: 1,
    lods: [
      { maxDistance: 90, castShadow: true },
      { maxDistance: 350, castShadow: false },
    ],
    breakable: { r: 0.45, h: 1.05, slow: 0.97, burst: 'sand' },
    moves: true,
  },
  {
    id: 'sand_spill',
    name: 'Sand spill',
    category: 'structures',
    description:
      'A sand barrel burst open: a low heap of sand, the drum base ring, torn pieces of the yellow shell and the lid. Placed hidden (scale ~0) beside every sand barrel and shown when the barrel is hit. Not solid.',
    variants: 1,
    lods: [
      { maxDistance: 90, castShadow: false },
      { maxDistance: 250, castShadow: false },
    ],
    moves: true,
  },
  {
    id: 'barrier_delineator',
    name: 'Barrier delineator',
    category: 'structures',
    description:
      'Flat white post with an amber reflector, 0.5 m tall, bolted on a Jersey barrier top. Placed along the median Jersey where the map lists it, some knocked off. Not solid (the Jersey is).',
    variants: 1,
    lods: [
      { maxDistance: 70, castShadow: false },
      { maxDistance: 260, castShadow: false },
    ],
  },
  {
    id: 'guard_rail',
    name: 'Guard rail',
    category: 'structures',
    description:
      'Steel W-beam guard rail on posts, 4 m long along local X (front faces +Z), placed every 4 m. Solid.',
    variants: 1,
    lods: [
      { maxDistance: 160, castShadow: true },
      { maxDistance: 700, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 2, hz: 0.1, h: 0.78, r: 2.0, z: 0.06 }],
  },
  {
    id: 'yard_fence',
    name: 'Yard fence',
    category: 'structures',
    description:
      'Street front of a house plot in a Macedonian town, 3 m panels along local X (street on +Z). Variants: 0-2 railing on a concrete plinth (green, brown, white), 3-4 rendered wall, 5 bare hollow block, 6 boards, 7 railing gate, 8 sheet steel gate, 9-10 iron railing on a kerb (black, green), 11 stone-faced plinth and piers with a railing, 12 blue sheet gate between stone piers, 13 low block wall with firewood behind boards, 14 cobble piers with rusty bars, 15 pink block wall with flower boxes. Solid.',
    variants: 16,
    // (a set would draw every kind for every panel, and a town has thousands of them)
    lods: [
      { maxDistance: 40, castShadow: true, separateVariants: true },
      { maxDistance: 110, castShadow: true, separateVariants: true },
      { maxDistance: 320, castShadow: false, separateVariants: true },
    ],
    colliders: [{ kind: 'box', hx: 1.5, hz: 0.12, h: 1.45, r: 1.5 }],
  },
  {
    id: 'fence_corner',
    name: 'Yard fence corner',
    category: 'structures',
    description:
      'The pier or post where two sides of a yard fence meet. Variants: 0 cast column of a block wall, 1 pier of the white railing, 2 stone pier, 3-4 iron post on a kerb (black, green), 5 tall gate post beside the firewood wall, 6 cobble pier, 7 pink block pier. Solid.',
    variants: 8,
    lods: [
      { maxDistance: 40, castShadow: true },
      { maxDistance: 320, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 0.13, hz: 0.13, h: 1.45, r: 0.18 }],
  },
  // --- markers ---------------------------------------------------------------------
  {
    id: 'marker_post',
    name: 'Marker post',
    category: 'markers',
    // No collider: flimsy posts would stop the car dead. Breakable: the car knocks it over (no penalty).
    description:
      'Road-edge delineator post with reflector. Breakable: the car drives over it and it falls down.',
    variants: 1,
    lods: [{ maxDistance: 450, castShadow: false }],
    breakable: { r: 0.06, h: 1.05 },
  },
  {
    id: 'marker_post_mk',
    name: 'Marker post (North Macedonia)',
    category: 'markers',
    description:
      'Red reflector for traffic that has the post on its right, a white one on its left; black slanted head. Breakable as the marker post.',
    variants: 1,
    lods: [{ maxDistance: 450, castShadow: false }],
    breakable: { r: 0.06, h: 1.05 },
  },
  {
    id: 'marker_post_de',
    name: 'Marker post (Germany)',
    category: 'markers',
    description:
      'White: one upright bar for traffic that has the post on its right, two dots on its left; black slanted band. Breakable as the marker post.',
    variants: 1,
    lods: [{ maxDistance: 450, castShadow: false }],
    breakable: { r: 0.06, h: 1.05 },
  },
  {
    id: 'marker_post_us',
    name: 'Marker post (United States)',
    category: 'markers',
    description:
      'Flat flexible white post of an undivided road, a white reflective square near its top each way. Breakable as the marker post.',
    variants: 1,
    lods: [{ maxDistance: 450, castShadow: false }],
    breakable: { r: 0.06, h: 1.05 },
  },
  {
    id: 'chevron_sign',
    name: 'Chevron sign',
    category: 'markers',
    description:
      'Corner chevron board. Variant 0 points left, 1 points right. Breakable: the car knocks it over and loses a little speed.',
    variants: 2,
    lods: [{ maxDistance: 500, castShadow: true }],
    breakable: { r: 0.65, h: 1.6, slow: 0.93 },
  },
  {
    id: 'chevron_sign_us',
    name: 'Chevron sign (US)',
    category: 'markers',
    description:
      'US curve warning board: a black arrow on retroreflective yellow, on two posts. Variant 0 points left, 1 points right. Breakable like the chevron sign.',
    variants: 2,
    lods: [{ maxDistance: 500, castShadow: true }],
    breakable: { r: 0.65, h: 1.6, slow: 0.93 },
  },
  {
    id: 'chevron_sign_w18',
    name: 'Chevron sign (US freeway)',
    category: 'markers',
    description:
      'US freeway curve chevron: one bold black chevron on a portrait yellow board, on one post, high enough to read over a Jersey barrier. Variant 0 points left, 1 points right. Breakable like the chevron sign.',
    variants: 2,
    lods: [{ maxDistance: 500, castShadow: true }],
    breakable: { r: 0.5, h: 2.75, slow: 0.95 },
  },
  {
    id: 'us_road_sign',
    name: 'US road sign',
    category: 'markers',
    description:
      'US post-mounted road signs, one per variant: 0-3 the green EXIT 2-5 gore sign on two posts with a yellow object marker on each (EXIT 2 with a 25 MPH plate), 4 SPEED LIMIT 45, 5 curve right and 6 winding road diamonds with a 25 MPH plate. Front faces +Z.',
    variants: 7,
    lods: [{ maxDistance: 500, castShadow: true }],
    breakable: { r: 0.5, h: 2.2, slow: 0.93 },
  },
  {
    id: 'motorway_sign_mk',
    name: 'Motorway sign (North Macedonia)',
    category: 'markers',
    description:
      'Roadside boards of the A2 at Ilinden, white on green, Cyrillic over Latin: 0-1 exit 29 Ilinden in 1000 / 500 m, 2 the exit with its arrow at the gore, 3-4 the slip roads to Kumanovo and Skopje, 5 the 120 disc. Front faces +Z. Solid.',
    variants: 6,
    lods: [
      { maxDistance: 200, castShadow: true },
      { maxDistance: 700, castShadow: false },
    ],
    colliders: [{ kind: 'box', hx: 1.2, hz: 0.1, h: 3.9, r: 1.2 }],
  },
  {
    id: 'forest_sign',
    name: 'Forest road sign',
    category: 'markers',
    description:
      'Small plain forest-road signs, no wording: 0-3 plates for a trunk (yellow, blue, green, pale), 4 white plate on a short wooden post, 5 blue disc on a white stake, 6 narrow white sign on a post with a thin post beside, 7 dark post with a green plate. Front faces +Z. Breakable.',
    variants: 8,
    lods: [{ maxDistance: 220, castShadow: false }],
    breakable: { r: 0.1, h: 1.2 },
  },
];

/** The box buildings: unit boxes scaled per instance to a real footprint (world/buildings.ts). */
export const BOX_BUILDINGS = ['house_pitched', 'house_stone', 'building_flat'];

/** house_pitched: wall top as a fraction of the total (unit) height; the roof is the rest. */
export const HOUSE_WALL_FRACTION = 0.68;

const byId = new Map(ASSET_CATALOG.map((a) => [a.id, a]));

export function getAssetMeta(id: string): AssetMeta {
  const m = byId.get(id);
  if (!m)
    throw new Error(`Unknown asset "${id}" - add it to assets/catalog.ts`);
  return m;
}

export function hasAsset(id: string): boolean {
  return byId.has(id);
}
