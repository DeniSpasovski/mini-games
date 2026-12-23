/**
 * The buffers of the trees WebGPU draws (forest.ts), as the compute pass (cull.ts) and the shaders (materials.ts) read
 * them.
 *
 * - `trees`: TREE_ROWS vec4 a place, written as its scatter chunk streams in: foot xyz + scale (0 = empty); rotation
 *   quaternion; hue, value, wind phase, variant id x 4 + flags (ROADSIDE, HIDDEN).
 * - `shapes`: SHAPE_ROWS vec4 a variant, for good: sphere centre height + radius, crown half height, height; crown
 *   centre + radius; the part of an impostor's frame it fills; whose impostor it uses (rows 0-2 of that one place it),
 *   far sprite share to the plain shape's (TreeVariantInfo.farShare), near sprite share.
 * - `rules`: RULE_ROWS vec4 a variant: LOD0 / LOD1 / thinning thresholds + hysteresis; fade time, where its lists start,
 *   how many trees it has, where its shadow lists start.
 * - `state`: 1 vec4 a place, the GPU's own: packed levels, fade, sprite keep share, wind gust.
 * - `visible`: per view, per variant, per part: room for every tree of the variant. An entry is `place | role << 24`.
 * - `draws`: 1 uvec4 a draw slot: index count, first index, where its list starts in `visible`. The pass makes `args`
 *   (5 u32 a slot: indexCount, instanceCount, firstIndex, baseVertex, firstInstance) of it.
 */
export const TREE_ROWS = 3;
export const SHAPE_ROWS = 4;
export const RULE_ROWS = 2;

/** Flags beside the variant: in the first row along the road; seen only through other trees. */
export const ROADSIDE = 1;
export const HIDDEN = 2;

/** Main view parts of a variant. */
export const LOD0 = 0;
export const LOD1 = 1;
export const NEAR = 2;
export const MID = 3;
export const FAR = 4;
export const MAIN_PARTS = 5;
/** Shared by every variant, after the variants' slots: near impostors write their baked depth, far ones do not. */
export const IMPOSTOR_NEAR = 0;
export const IMPOSTOR_FAR = 1;
export const SHARED_PARTS = 2;
/** Shadow view parts of a variant. */
export const SHADOW_WOOD = 0;
export const SHADOW_CROWN = 1;
/** The leaves themselves, of the trees near the camera: a draw of its own, so what keeps still shadows can leave it out. */
export const SHADOW_LEAF = 2;
export const SHADOW_PARTS = 3;

/** The last share of the leaf shadows' distance, over which they give way to the crown proxy. */
export const LEAF_SHADOW_FADE = 0.3;
/** Share of a crown's leaf cards in the shadow map, grown to cover the same. */
export const LEAF_SHADOW_SHARE = 0.35;

/** Roles in a visible entry (`treeFade.y` of the WebGL trees). */
export const SOLID = 0;
export const OUTGOING = 1;
export const INCOMING = 2;

/** Places an entry can name (24 bits). */
export const MAX_TREES = 1 << 24;

/** The near sprites' depth goes in after the backdrop and before everything else (trees/draw.ts). */
export const PREPASS_ORDER = -0.25;
