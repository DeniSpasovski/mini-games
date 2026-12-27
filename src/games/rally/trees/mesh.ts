import {
  atlasShape,
  atlasUv,
  CLUSTER_IMAGES,
  SPRAY_BASE,
  type LeafStyle,
} from './leaftex';
import {
  cross,
  GOLDEN,
  hexToLinear,
  len,
  madd,
  mix32,
  norm,
  scale,
  sub,
  tcos,
  tsin,
  TreeRng,
  unit,
  type V3,
} from './math';
import { segmentDir, type LeafPoint, type Skeleton } from './skeleton';
import type { SpeciesDef } from './species';

/**
 * Stage 3, meshing (spec: trees/Lod.md#levels, trees/Foliage.md): the branch levels of a variant from its one
 * skeleton, and its foliage sprites on the skeleton's leaf points. Pure (typed arrays, no engine), so it runs in the
 * generator worker.
 *
 *  - LOD0: every segment at least the species' `twigRadius` thick as a tapered tube (fewer sides per higher order);
 *    thinner twigs are left out, the sprites cover them. Capped at `maxBranchTriangles` (the twig radius grows until
 *    it fits).
 *  - LOD1: the trunk and the thicker first-order limbs of LOD0 (the levels nest: same segments, same place and radius).
 *  - Sprites: a pair of crossed leaf cards (or one needle-burst billboard) per leaf point, at most `maxSprites` leaf
 *    points (the most important ones, grown to keep the crown's area), drawn with every branch level and thinned
 *    continuously with distance by the shader (trees/materials.ts).
 * The impostor is baked from LOD0 + the sprites (trees/impostor.ts).
 *
 * Branch vertices: position, normal, uv, color (linear), `treeWind` = (branch order, phase, distance along the
 * limb, baked ambient occlusion).
 */

export interface MeshData {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  color: Float32Array;
  wind: Float32Array;
  index: Uint32Array;
}

/**
 * Foliage sprites (trees/Foliage.md#sprites): every vertex of a sprite's outline carries the sprite's centre
 * (`position`, object space), the crown's normal there (`normal`), its atlas uv, colour, `treeWind` (as branches,
 * w = the sprite's baked AO), `treeSprite` = (outline corner x, y in sprite units -0.5..0.5, size m, card), its
 * `heading` (the way a spray grows, trees/sprite-attr.ts packs them) and `treeRank` (0 = kept longest .. 1 = thinned
 * first). The shader lays a leaf card (card 1 / 2) along its heading, fixed in the tree, and turns a billboard (card
 * 0) to face the camera position.
 */
export interface SpriteData {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  color: Float32Array;
  wind: Float32Array;
  sprite: Float32Array;
  /** Unit, object space, 3 per vertex; a needle burst (round image) has none: the first vertex's y is 2. */
  heading: Float32Array;
  rank: Float32Array;
  index: Uint32Array;
  /** Index count up to and including sprite j (sprites are stored in rank order: a thinned crown draws a prefix). */
  ends: Uint32Array;
  /** Sprites (not vertices). */
  count: number;
}

/** The crown's fitted ellipsoid (object space): centre and radii. */
export interface Crown {
  c: V3;
  r: V3;
}

export interface VariantMeshes {
  /** LOD0 and LOD1 branches. */
  levels: [MeshData, MeshData];
  /** Segments drawn per branch level. */
  segments: [number, number];
  sprites: SpriteData;
  /** The leaves' bounding ellipsoid (colour by exposure, AO, normals, shadow proxies, far trees). */
  crown: Crown;
  /** The ellipsoid the sprites' own crown shades them through (trees/materials.ts, impostors). */
  shadeCrown: Crown;
  /** Top of the tree incl. foliage (m) and its widest horizontal reach. */
  height: number;
  radius: number;
  /** Bounding sphere centre height and radius (impostor frames, level selection). */
  sphere: { cy: number; r: number };
  /** Mean foliage colour (linear). */
  foliageColor: V3;
}

/** Radius of a segment's overlap tip, as a share of its end radius (`tube`). */
const OVERLAP_TIP = 0.75;
/** Segments thinner than this at their end (m) draw no overlap. */
const OVERLAP_MIN = 0.01;

/** LOD1 keeps the trunk and the first-order limbs at least `height / LOD1_LIMB_DIV` thick. */
const LOD1_LIMB_DIV = 120;

/** Tube sides per level for a branch at least this thick (m): [radius, LOD0 sides, LOD1 sides]. */
const SIDES: [number, number, number][] = [
  [0.1, 8, 6],
  [0.035, 6, 4],
  [0.015, 4, 4],
  [0, 3, 3],
];
/** The same for the near trees' fine shapes (trees/refine.ts), LOD0 only: a round trunk. */
const FINE_SIDES: [number, number][] = [
  [0.1, 12],
  [0.06, 8],
  [0.03, 6],
  [0.015, 4],
  [0, 3],
];
/** How far a fine trunk stays fluted above its root flare (share of its radius). */
const FLUTES = 0.045;

/** Young shoots' bark (`bark.twig` overrides) and the radii (m) over which it turns to the grown bark. */
const TWIG_BARK = '#4d4239';
const YOUNG_BARK: [number, number] = [0.012, 0.045];

/** A limb's collar where it leaves its parent (x its radius) and how far along it it runs (x the parent's radius). */
const COLLAR: [number, number] = [1.3, 1.6];
/** The trunk's root flare (x its radius), its buttress lobes (share of the radius, count) and height (x the radius). */
const ROOT_FLARE = 1.7;
const ROOT_LOBES: [number, number] = [0.2, 5];
const ROOT_HEIGHT = 3.5;

class Builder {
  p: number[] = [];
  n: number[] = [];
  uv: number[] = [];
  c: number[] = [];
  w: number[] = [];
  idx: number[] = [];

  get count(): number {
    return this.p.length / 3;
  }

  vertex(
    p: V3,
    n: V3,
    u: number,
    v: number,
    c: V3,
    w: [number, number, number, number],
  ): void {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.c.push(c[0], c[1], c[2]);
    this.w.push(w[0], w[1], w[2], w[3]);
  }

  build(): MeshData {
    return {
      position: new Float32Array(this.p),
      normal: new Float32Array(this.n),
      uv: new Float32Array(this.uv),
      color: new Float32Array(this.c),
      wind: new Float32Array(this.w),
      index: new Uint32Array(this.idx),
    };
  }
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function fitCrown(sk: Skeleton, size: number): Crown {
  const ls = sk.leaves;
  if (!ls.length) return { c: [0, sk.height * 0.6, 0], r: [1, 1, 1] };
  let c: V3 = [0, 0, 0];
  for (const l of ls) c = madd(c, l.pos, 1 / ls.length);
  let rxz = 0;
  let ry = 0;
  for (const l of ls) {
    const d = sub(l.pos, c);
    rxz = Math.max(rxz, Math.sqrt(d[0] * d[0] + d[2] * d[2]));
    ry = Math.max(ry, Math.abs(d[1]));
  }
  rxz = Math.max(0.3, rxz + size * 0.4);
  ry = Math.max(0.3, ry + size * 0.4);
  return { c, r: [rxz, ry, rxz] };
}

/**
 * The ellipsoid a sprite's own crown shades it through (`VariantMeshes.shadeCrown`): the middle of the leaves' spread
 * on each axis and the radii that hold most of them, not all. One long or low limb must not size it (as it does
 * `fitCrown`): the rest of the crown would sit deep inside it, in its own shade on the sunlit side too, with only that
 * limb in full sun.
 */
function fitShadeCrown(sk: Skeleton, size: number): Crown {
  const ls = sk.leaves;
  if (!ls.length) return { c: [0, sk.height * 0.6, 0], r: [1, 1, 1] };
  const at = (v: number[], p: number) =>
    v.sort((a, b) => a - b)[Math.round(p * (v.length - 1))];
  const span = (k: 0 | 1 | 2): [number, number] => {
    const v = ls.map((l) => l.pos[k]);
    return [at(v, CROWN_FIT[0]), at(v, 1 - CROWN_FIT[0])];
  };
  const [x, y, z] = [span(0), span(1), span(2)];
  const c: V3 = [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2];
  const flat = ls.map((l) => Math.hypot(l.pos[0] - c[0], l.pos[2] - c[2]));
  const rxz = Math.max(0.3, at(flat, CROWN_FIT[1]) + size * 0.4);
  const ry = Math.max(0.3, (y[1] - y[0]) / 2 + size * 0.4);
  return { c, r: [rxz, ry, rxz] };
}
/** `fitShadeCrown`: the share of the leaves left outside at each end of an axis, and the share inside its horizontal radius. */
const CROWN_FIT: [number, number] = [0.04, 0.92];

/** Crown-relative position: ellipsoid "radius" (1 on its surface) and outward normal. */
function crownAt(cr: Crown, p: V3): { e: number; n: V3 } {
  const d: V3 = [
    (p[0] - cr.c[0]) / cr.r[0],
    (p[1] - cr.c[1]) / cr.r[1],
    (p[2] - cr.c[2]) / cr.r[2],
  ];
  const e = len(d);
  return { e, n: norm([d[0] / cr.r[0], d[1] / cr.r[1], d[2] / cr.r[2]]) };
}

/** How much of the sky a tree's own crown hides from the wood under it (leaves let some through). */
const OWN_CROWN = 0.7;

/**
 * Ambient occlusion from how deep a point sits inside the crown (0.5 at its heart: sky still reaches in), and the
 * sky the canopy above hides. A lone tree's own crown hides most of an upward face's sky but under half of a side's
 * (bark facing `up`, the normal's y), which still sees the sky round it and the light off the ground. A closed
 * stand's canopy (species `shade`) hides that share of the sky from all of the wood below its crowns' middle, sides
 * too: the neighbours' trunks and crowns close the view round it.
 */
function occlusion(cr: Crown, p: V3, shade: number, up = 1): number {
  const own = OWN_CROWN * underCrown(cr, p, 1) * (0.4 + 0.6 * Math.max(0, up));
  const stand =
    shade *
    (1 - smoothstep(cr.c[1] - 0.3 * cr.r[1], cr.c[1] + 0.3 * cr.r[1], p[1]));
  return (
    (0.5 + 0.5 * smoothstep(0.1, 1.0, crownAt(cr, p).e)) *
    (1 - Math.max(own, stand))
  );
}

/**
 * A sprite's: leaves in a crown's heart are shaded but not black (0.8 at the heart), its lower half less sky, and one
 * deep in its clump (`clump`, 0 at the clump's heart .. 1 at its surface) a little less again.
 */
function spriteOcclusion(
  cr: Crown,
  p: V3,
  shade: number,
  clump: number,
): number {
  return keptLight(
    0.8 + 0.2 * smoothstep(0.1, 1.0, crownAt(cr, p).e),
    1 - 0.5 * shade * underCrown(cr, p, STAND_CANOPY),
    0.5 + 0.5 * smoothstep(0.1, 0.9, clump),
  );
}

/**
 * Darkening terms (each the share of light it keeps) together: the strongest counts fully and the others a third, so
 * terms that each make sense alone do not multiply a leaf down to black.
 */
export function keptLight(...keep: number[]): number {
  let max = 0;
  let sum = 0;
  for (const k of keep) {
    const d = 1 - k;
    sum += d;
    max = Math.max(max, d);
  }
  return 1 - max - (sum - max) / 3;
}

/** A stand's crowns close over a tree: the canopy disc that hides the sky is this much wider than its own crown. */
const STAND_CANOPY = 1.6;

/**
 * Share of the sky (cosine-weighted) a canopy `wide` times the crown's radius hides from a point under it: a disc of
 * radius R at the crown's bottom, seen from h below it, hides R^2 / (R^2 + h^2); full in the crown's lower half, none
 * in its upper half, fading out towards the canopy's edge.
 */
function underCrown(cr: Crown, p: V3, wide: number): number {
  const rr = cr.r[0] * wide;
  const h = Math.max(0, cr.c[1] - cr.r[1] - p[1]);
  const d = Math.hypot(p[0] - cr.c[0], p[2] - cr.c[2]);
  return (
    ((rr * rr) / (rr * rr + h * h)) *
    (1 - smoothstep(rr * 0.62, rr, d)) *
    (1 - smoothstep(cr.c[1] - 0.3 * cr.r[1], cr.c[1] + 0.3 * cr.r[1], p[1]))
  );
}

function perpendicular(d: V3): V3 {
  return norm(cross(d, Math.abs(d[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0]));
}

interface WindData {
  /** Phase of each segment's first-order limb (rad) and the distance along that limb at the segment start (m). */
  phase: Float32Array;
  dist: Float32Array;
}

/**
 * Wind data per segment: every segment of a first-order limb (and its twigs) shares the limb's phase, and the
 * distance runs along the path from where the limb leaves the trunk, so a twig sways with the limb it grows on.
 */
function windData(sk: Skeleton, seed: number): WindData {
  const n = sk.segments.length;
  const phase = new Float32Array(n);
  const dist = new Float32Array(n);
  sk.segments.forEach((s, i) => {
    const p = s.parent >= 0 ? sk.segments[s.parent] : null;
    if (s.order === 0 || !p || p.order === 0) {
      phase[i] = unit(mix32(seed, s.branch + 1)) * Math.PI * 2;
      dist[i] = 0;
    } else {
      phase[i] = phase[s.parent];
      dist[i] = dist[s.parent] + len(sub(p.end, p.start));
    }
  });
  return { phase, dist };
}

function leafWind(sk: Skeleton, wd: WindData, l: LeafPoint): [number, number] {
  if (l.segment < 0) return [0, 0];
  const s = sk.segments[l.segment];
  return [wd.phase[l.segment], wd.dist[l.segment] + len(sub(s.end, s.start))];
}

/** How a segment's tube ends and how its bark wraps (`branches`). */
interface TubeStyle {
  sides: number;
  /** Bark tile repeats around it (whole: seamless), the same along its branch. */
  around: number;
  /** Its continuation is drawn too (overlap into it); else it ends here: a tip or a cut twig tapers to a point. */
  continued: boolean;
  /** It starts a limb on a drawn parent of this radius (a collar); 0 = none. */
  collar: number;
  /** Its section all along (share of its radius, as the root's lobes): 0 = round. */
  flutes: number;
}

/** Bark colours: young shoots' bark to the grown one by radius, and the trunk's foot below its height. */
interface BarkColors {
  bark: V3;
  twig: V3;
  foot?: { color: V3; height: number };
}

function barkAt(bc: BarkColors, r: number, y: number): V3 {
  const t = smoothstep(YOUNG_BARK[0], YOUNG_BARK[1], r);
  let c = madd(scale(bc.twig, 1 - t), bc.bark, t);
  if (bc.foot) {
    const f = 1 - smoothstep(bc.foot.height * 0.4, bc.foot.height, y);
    c = madd(scale(c, 1 - f), bc.foot.color, f);
  }
  return c;
}

function tube(
  b: Builder,
  sk: Skeleton,
  i: number,
  st: TubeStyle,
  bc: BarkColors,
  tiling: number,
  cr: Crown,
  wd: WindData,
  shade: number,
): void {
  const s = sk.segments[i];
  const d = segmentDir(s);
  const a = perpendicular(d);
  const c = cross(d, a);
  const length = len(sub(s.end, s.start));
  const at = (t: number) => s.r0 + (s.r1 - s.r0) * t;
  // Rings: centre, radius, distance along, buttress lobes.
  const rings: [V3, number, number, number][] = [];
  if (s.parent < 0) {
    // Root flare: buttresses at the foot easing (squared) into the round trunk a few radii up, no shoulder.
    const h = Math.min(length * 0.5, s.r0 * ROOT_HEIGHT);
    for (const t of [0, 0.3, 0.65, 1]) {
      const f = (1 - t) * (1 - t);
      rings.push([
        madd(s.start, d, h * t),
        at((h * t) / length) * (1 + (ROOT_FLARE - 1) * f),
        h * t,
        ROOT_LOBES[0] * f + st.flutes * (1 - f),
      ]);
    }
  } else if (st.collar > 0) {
    const h = Math.min(length * 0.4, st.collar * COLLAR[1]);
    // No wider than its parent there: a collar standing out of the bark reads as a knob.
    rings.push([
      s.start,
      Math.min(s.r0 * COLLAR[0], Math.max(s.r0, st.collar * 0.9)),
      0,
      0,
    ]);
    rings.push([madd(s.start, d, h), at(h / length), h, 0]);
  } else rings.push([s.start, s.r0, 0, st.flutes]);
  if (st.continued) {
    // Overlap into the next segment: no gap on the outside of a bend. The overlap narrows to OVERLAP_TIP of the end
    // radius, so it sits inside the next segment instead of on its surface (no z-fighting, trees/Drawing.md#depth).
    // A twig's gap is under a pixel: no overlap, a third fewer triangles.
    rings.push([s.end, s.r1, length, st.flutes]);
    if (s.r1 >= OVERLAP_MIN) {
      const over = Math.min(s.r1 * 0.6, length * 0.5);
      rings.push([
        madd(s.end, d, over),
        s.r1 * OVERLAP_TIP,
        length + over,
        st.flutes,
      ]);
    }
  } else rings.push([s.end, s.r1 * 0.35, length, 0]);
  const sides = st.sides;
  const base = b.count;
  for (const [o, r, along, lobe] of rings) {
    const v = (s.dist + along) * tiling;
    const wd2 = wd.dist[i] + along;
    const col = barkAt(bc, r, o[1]);
    for (let k = 0; k <= sides; k++) {
      const t = (k / sides) * Math.PI * 2;
      const n = norm(madd(scale(a, tcos(t)), c, tsin(t)));
      const p = madd(o, n, r * (1 + lobe * tcos(t * ROOT_LOBES[1])));
      b.vertex(p, n, (k / sides) * st.around, v, col, [
        s.order,
        wd.phase[i],
        wd2,
        occlusion(cr, p, shade, n[1]),
      ]);
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring++)
    for (let k = 0; k < sides; k++) {
      const i0 = base + ring * (sides + 1) + k;
      const i1 = i0 + sides + 1;
      b.idx.push(i0, i0 + 1, i1, i0 + 1, i1 + 1, i1);
    }
}

/**
 * A leaf's colour: a seeded palette pick; on a season's ramp (`foliage.turn`) the variant's stage, further along the
 * more exposed the leaf (0..1), a little jitter, between two ramp colours.
 */
function leafColor(
  def: SpeciesDef,
  seed: number,
  l: number,
  exposure: number,
  clump: number,
): V3 {
  const rng = new TreeRng(mix32(seed ^ 0x51ed27, l));
  // One limb's leaves share a little of their look (a branch turns ahead of its neighbours, sits in its own light).
  const cu = (k: number) =>
    2 * unit(mix32(mix32(seed ^ 0x3c1a9, clump), k)) - 1;
  const f = def.foliage;
  const pal = f.palette;
  let c: V3;
  if (f.turn === undefined)
    c = hexToLinear(pal[Math.floor(rng.next() * pal.length)]);
  else {
    const stage =
      (f.stage ?? 0.5) + (f.stages ?? 0) * (2 * unit(mix32(seed, 0x57a6e)) - 1);
    const t =
      Math.min(
        1,
        Math.max(
          0,
          stage +
            f.turn * (exposure - 0.5) +
            CLUMP_STAGE * Math.abs(f.turn) * 4 * cu(1) +
            0.15 * (2 * rng.next() - 1),
        ),
      ) *
      (pal.length - 1);
    const i = Math.min(pal.length - 2, Math.floor(t));
    const a = hexToLinear(pal[i]);
    const b = hexToLinear(pal[i + 1]);
    // Neighbours far apart on the ramp (green leaf, yellow bloom): a leaf is one or the other, never their muddy mix.
    if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > RAMP_PICK)
      c = rng.next() < t - i ? b : a;
    else c = madd(scale(a, i + 1 - t), b, t - i);
  }
  // Sun leaves at the crown's surface and top are lighter and warmer, shade leaves inside darker and cooler; each clump
  // a little lighter or darker, warmer or cooler than its neighbours.
  const e = exposure - 0.5;
  const ev = f.colorSpread?.exposure ?? EXPOSURE_VALUE;
  const cv = f.colorSpread?.clump ?? CLUMP_VALUE;
  const v = (1 + ev * e + cv * cu(2)) * rng.range(0.9, 1.08);
  const w =
    (EXPOSURE_WARM * ev * e) / EXPOSURE_VALUE +
    (CLUMP_WARM * cv * cu(3)) / CLUMP_VALUE;
  return [c[0] * v * (1 + w), c[1] * v, c[2] * v * (1 - 2 * w)];
}

/**
 * Share of a variant's leaf points that carry a sprite: the season's cover (`leafy`) times the species' `cover`, a
 * `sparse` variant's own (picked by its seed), 0 for a bare tree.
 */
export function leafCover(def: SpeciesDef, seed: number): number {
  const f = def.foliage;
  const sparse =
    f.sparse && unit(mix32(seed, 0x5ba45e)) < f.sparse.share
      ? f.sparse.cover
      : 1;
  return f.bare ? 0 : (f.leafy ?? 1) * (f.cover ?? 1) * sparse;
}

const EXPOSURE_VALUE = 0.6;
const EXPOSURE_WARM = 0.12;
const CLUMP_VALUE = 0.09;
const CLUMP_WARM = 0.035;
/** How far a clump's leaves stand ahead of / behind the tree's stage on a season ramp, per unit of `turn` x 4. */
const CLUMP_STAGE = 0.1;
/** `leafColor`: two ramp colours this far apart (linear RGB) are picked between per leaf, not mixed. */
const RAMP_PICK = 0.3;

function mean(cs: V3[]): V3 {
  let m: V3 = [0, 0, 0];
  for (const c of cs) m = madd(m, c, 1 / cs.length);
  return m;
}

/** LOD0 / LOD1 branch tubes for a twig radius; the triangle count of LOD0. */
function branches(
  sk: Skeleton,
  def: SpeciesDef,
  twig: number,
  cr: Crown,
  wd: WindData,
  limbOrder: number,
): { levels: [MeshData, MeshData]; segments: [number, number]; tris: number } {
  const bc: BarkColors = {
    bark: hexToLinear(def.bark.color),
    twig: hexToLinear(def.bark.twig ?? TWIG_BARK),
    foot: def.bark.foot && {
      color: hexToLinear(def.bark.foot.color),
      height: def.bark.foot.height,
    },
  };
  const shade = def.shade ?? 0;
  const segs = sk.segments;
  const sides = (lod: number, r: number) =>
    def.fine && lod === 0
      ? FINE_SIDES.find((e) => r >= e[0])![1]
      : SIDES.find((e) => r >= e[0])![lod + 1];
  // LOD1 starts where a tree is 7 % of the screen high: a limb under 1 / 120 of its height is under a pixel wide there.
  const limb = sk.height / LOD1_LIMB_DIV;
  const in0 = segs.map((s) => s.r0 >= twig);
  const in1 = segs.map(
    (s, i) =>
      in0[i] && (s.order === 0 || (s.order <= limbOrder && s.r0 >= limb)),
  );
  // A segment's continuation: the next one of its branch, else (a fork whose shoots all start new branches) its
  // thickest child, so the wood runs on into it instead of ending in a point under a ring of collars.
  const next = new Int32Array(segs.length).fill(-1);
  segs.forEach((s, i) => {
    if (s.parent < 0) return;
    const p = segs[s.parent];
    const n = next[s.parent];
    if (
      p.branch === s.branch ||
      (n < 0 ? true : segs[n].branch !== p.branch && s.r0 > segs[n].r0)
    )
      next[s.parent] = i;
  });
  // Bark wraps a whole number of times around a branch, at the tile's own aspect (1 : 2) where the branch starts.
  const around = new Map<number, number>();
  for (const s of segs)
    if (!around.has(s.branch))
      around.set(
        s.branch,
        Math.max(1, Math.round(2 * Math.PI * s.r0 * def.bark.tiling * 2)),
      );
  const b0 = new Builder();
  const b1 = new Builder();
  let n0 = 0;
  let n1 = 0;
  segs.forEach((s, i) => {
    if (!in0[i]) return;
    const p = s.parent >= 0 ? segs[s.parent] : null;
    const style = (lod: number, drawn: boolean[]): TubeStyle => ({
      sides: sides(lod, s.r0),
      around: around.get(s.branch)!,
      continued: next[i] >= 0 && drawn[next[i]],
      collar:
        p && p.branch !== s.branch && drawn[s.parent] && next[s.parent] !== i
          ? p.r1
          : 0,
      flutes: def.fine && lod === 0 && s.order === 0 ? FLUTES : 0,
    });
    tube(b0, sk, i, style(0, in0), bc, def.bark.tiling, cr, wd, shade);
    n0++;
    if (in1[i]) {
      tube(b1, sk, i, style(1, in1), bc, def.bark.tiling, cr, wd, shade);
      n1++;
    }
  });
  return {
    levels: [b0.build(), b1.build()],
    segments: [n0, n1],
    tris: b0.idx.length / 3,
  };
}

/**
 * Sprite rank (trees/Foliage.md#simplification): leaf points on the branches carrying the most wood (prune priority
 * of the segment they hang from) first, with a seeded jitter so thinning does not follow branch boundaries.
 */
function spriteOrder(sk: Skeleton, seed: number): number[] {
  const importance = sk.leaves.map((l, i) => {
    const pr = l.segment >= 0 ? sk.segments[l.segment].priority : 0;
    return Math.log(1e-4 + pr) + (unit(mix32(seed ^ 0x2a7e, i)) - 0.5) * 1.5;
  });
  return [...sk.leaves.keys()].sort(
    (a, b) => importance[b] - importance[a] || a - b,
  );
}

/**
 * Leaf clumps (trees/Foliage.md#shading): the leaves of one limb (the branch of order CLUMP_ORDER they grow on, or its
 * parent while that holds under CLUMP_MIN leaves) form a clump with its own centre and radius, so a crown shades as
 * lit domes with darker gaps between them, not as one smooth ball.
 */
const CLUMP_ORDER = 2;
const CLUMP_MIN = 8;
/** A sprite's normal: the crown's ellipsoid normal plus this much of its clump's. */
const CLUMP_NORMAL = 3;

interface Clump {
  c: V3;
  r: number;
}

function leafClumps(sk: Skeleton): { of: Int32Array; list: Clump[] } {
  const segs = sk.segments;
  // The segment of order <= o a segment grows from (itself when it is one).
  const up = (i: number, o: number) => {
    while (i >= 0 && segs[i].order > o) i = segs[i].parent;
    return i;
  };
  const group = (o: number) => {
    const m = new Map<number, number[]>();
    sk.leaves.forEach((l, i) => {
      const s = up(l.segment, o);
      const key = s < 0 ? -1 : segs[s].branch;
      let a = m.get(key);
      if (!a) m.set(key, (a = []));
      a.push(i);
    });
    return m;
  };
  const fine = group(CLUMP_ORDER);
  const coarse = group(CLUMP_ORDER - 1);
  const of = new Int32Array(sk.leaves.length).fill(-1);
  const list: Clump[] = [];
  const add = (ids: number[]) => {
    let c: V3 = [0, 0, 0];
    for (const i of ids) c = madd(c, sk.leaves[i].pos, 1 / ids.length);
    let d2 = 0;
    for (const i of ids) {
      const d = sub(sk.leaves[i].pos, c);
      d2 += len(d) ** 2 / ids.length;
    }
    for (const i of ids) of[i] = list.length;
    list.push({ c, r: Math.max(0.4, 1.3 * Math.sqrt(d2)) });
  };
  for (const ids of fine.values()) if (ids.length >= CLUMP_MIN) add(ids);
  for (const ids of coarse.values()) {
    const rest = ids.filter((i) => of[i] < 0);
    if (rest.length) add(rest);
  }
  return { of, list };
}

/** A broadleaf spray is longer than wide: grown so a crown covers about what round clumps did. */
const SPRAY_GROW = 1.15;
/** A spray leans this far from the twig's heading, round it by the golden angle, and droops. */
const SPRAY_SPLAY = 0.55;
const SPRAY_DROOP = 0.18;

/** How far a conifer's flat bough hangs below its limb's line: a pine's shoots turn up. */
const BOUGH_DROOP = { fir: 0.12, bough: -0.22, whitepine: -0.12 };

/** The way the spray of leaf point `l` grows: along its twig, splayed round it, drooping; a bough along its limb. */
function sprayHeading(l: LeafPoint, jitter: number, leaf: LeafStyle): V3 {
  if (leaf === 'fir' || leaf === 'bough' || leaf === 'whitepine')
    return norm([l.heading[0], l.heading[1] - BOUGH_DROOP[leaf], l.heading[2]]);
  const left = cross(l.heading, l.up);
  const phi = l.index * GOLDEN + jitter * 0.9;
  const side = madd(scale(l.up, tcos(phi)), left, tsin(phi));
  const h = madd(l.heading, side, SPRAY_SPLAY);
  return norm([h[0], h[1] - SPRAY_DROOP, h[2]]);
}

function sprites(
  sk: Skeleton,
  def: SpeciesDef,
  seed: number,
  cr: Crown,
  wd: WindData,
  colors: V3[],
): SpriteData {
  const atlas = atlasShape(def.foliage.leaf);
  // The palette is the cluster's mean albedo: the atlas shades around it (trees/leaftex.ts `mean`).
  const gain = 1 / atlas.mean;
  const order = spriteOrder(sk, seed);
  const capped = order.slice(0, def.maxSprites);
  // Season leaf cover: a seeded share of the leaf points goes bare (the same ones every load) and the rest shrink.
  // A thin crown (`cover`, a `sparse` variant) drops more, keeping the size: gaps, not smaller leaves. Bare: none.
  const leafy = leafCover(def, seed);
  const kept =
    leafy < 1
      ? capped.filter((li) => unit(mix32(mix32(seed, li), 7)) < leafy)
      : capped;
  const clumps = leafClumps(sk);
  // Fewer sprites than leaf points: each kept one grows so the crown covers the same area (not for a season's bare ones).
  const grow =
    Math.sqrt(order.length / Math.max(1, capped.length)) *
    (def.foliage.leafSize ?? 1);
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const wind: number[] = [];
  const spr: number[] = [];
  const head: number[] = [];
  const rank: number[] = [];
  const idx: number[] = [];
  const ends: number[] = [];
  kept.forEach((li, k) => {
    const l = sk.leaves[li];
    const r = (n: number) => unit(mix32(mix32(seed, li), n));
    const image = Math.min(
      CLUSTER_IMAGES - 1,
      Math.floor(r(1) * CLUSTER_IMAGES),
    );
    // Size from the cluster: the finer the branch it hangs on, the smaller the bunch.
    const size =
      def.foliage.spriteSize *
      (l.size ?? 1) *
      grow *
      (0.8 + 0.4 * r(2)) *
      (l.order <= 1 ? 1.15 : 1) *
      (atlas.aligned ? SPRAY_GROW * atlas.grow : 1);
    // A spray grows along its heading from the twig; a round burst has none.
    const heading = atlas.aligned
      ? sprayHeading(l, r(3) - 0.5, def.foliage.leaf)
      : null;
    // Needle bursts sit along the twig behind its tip; a spray's stem starts on its leaf point and grows out; bunches
    // around it.
    const centre = heading
      ? madd(l.pos, heading, SPRAY_BASE * size)
      : def.foliage.kind === 'needles'
        ? madd(l.pos, l.heading, -0.3 * size)
        : l.pos;
    // Lit like its clump (a dome on the crown) and the crown; a sprite deep in its clump is shaded a little more.
    const cl = clumps.list[clumps.of[li]];
    const off = sub(centre, cl.c);
    const dc = len(off);
    const n = norm(
      madd(
        crownAt(cr, centre).n,
        dc > 1e-3 ? scale(off, 1 / dc) : [0, 1, 0],
        CLUMP_NORMAL,
      ),
    );
    const ao = spriteOcclusion(cr, centre, def.shade ?? 0, dc / cl.r);
    const w = leafWind(sk, wd, l);
    const shape = atlas.outlines[image];
    // A spray is two leaf cards crossed along its heading, fixed in the tree (trees/sprite-attr.ts); a round burst one
    // billboard. Each card is a sprite of its own, next to its pair in rank order.
    for (const card of heading ? [1, 2] : [0]) {
      const base = pos.length / 3;
      for (const [u, v] of shape) {
        pos.push(...centre);
        nrm.push(...n);
        uv.push(...atlasUv(image, u, v));
        col.push(...scale(colors[li], gain));
        wind.push(l.order, w[0], w[1], ao);
        spr.push(u - 0.5, v - 0.5, size, card);
        head.push(...(heading ?? [0, 2, 0]));
        rank.push(k / Math.max(1, kept.length));
      }
      for (let j = 1; j + 1 < shape.length; j++)
        idx.push(base, base + j, base + j + 1);
      ends.push(idx.length);
    }
  });
  return {
    position: new Float32Array(pos),
    normal: new Float32Array(nrm),
    uv: new Float32Array(uv),
    color: new Float32Array(col),
    wind: new Float32Array(wind),
    sprite: new Float32Array(spr),
    heading: new Float32Array(head),
    rank: new Float32Array(rank),
    index: new Uint32Array(idx),
    ends: new Uint32Array(ends),
    count: ends.length,
  };
}

export function buildMeshes(
  sk: Skeleton,
  def: SpeciesDef,
  seed: number,
  /** Branch orders LOD1 keeps where they are thick enough: the open crown of a fine tree shows its second. */
  limbOrder = 1,
): VariantMeshes {
  const cr = fitCrown(sk, def.foliage.spriteSize);
  const wd = windData(sk, seed);
  // Exposure: out at the crown's surface and up at its top (where autumn starts).
  const clumpOf = leafClumps(sk).of;
  const colors = sk.leaves.map((l, i) =>
    leafColor(
      def,
      seed,
      i,
      Math.min(
        1,
        Math.max(
          0,
          0.6 * crownAt(cr, l.pos).e +
            0.4 * ((l.pos[1] - cr.c[1]) / cr.r[1] + 0.5),
        ),
      ),
      clumpOf[i],
    ),
  );
  // Branch cap: thicker twigs drop out until LOD0 fits (deterministic, the levels still nest).
  let twig = def.twigRadius;
  let br = branches(sk, def, twig, cr, wd, limbOrder);
  while (br.tris > def.maxBranchTriangles) {
    twig *= def.fine ? 1.08 : 1.2;
    br = branches(sk, def, twig, cr, wd, limbOrder);
  }
  const sp = sprites(sk, def, seed, cr, wd, colors);

  // Bounds: branches + sprites (a sprite reaches half its diagonal around its centre).
  let height = 0;
  let radius = 0;
  const reach = (x: number, y: number, z: number, r: number) => {
    height = Math.max(height, y + r);
    radius = Math.max(radius, Math.sqrt(x * x + z * z) + r);
  };
  const p0 = br.levels[0].position;
  for (let i = 0; i < p0.length; i += 3) reach(p0[i], p0[i + 1], p0[i + 2], 0);
  for (let i = 0; i < sp.position.length / 3; i++)
    reach(
      sp.position[i * 3],
      sp.position[i * 3 + 1],
      sp.position[i * 3 + 2],
      sp.sprite[i * 4 + 2] * 0.71,
    );
  const cy = height / 2;
  let r = 0;
  for (let i = 0; i < p0.length; i += 3)
    r = Math.max(
      r,
      Math.sqrt(p0[i] ** 2 + (p0[i + 1] - cy) ** 2 + p0[i + 2] ** 2),
    );
  for (let i = 0; i < sp.position.length / 3; i++) {
    const [x, y, z] = [
      sp.position[i * 3],
      sp.position[i * 3 + 1] - cy,
      sp.position[i * 3 + 2],
    ];
    r = Math.max(
      r,
      Math.sqrt(x * x + y * y + z * z) + sp.sprite[i * 4 + 2] * 0.71,
    );
  }

  return {
    levels: br.levels,
    segments: br.segments,
    sprites: sp,
    crown: cr,
    shadeCrown: fitShadeCrown(sk, def.foliage.spriteSize),
    height,
    radius,
    sphere: { cy, r: r * 1.02 },
    foliageColor: colors.length
      ? mean(colors)
      : hexToLinear(def.foliage.palette[0]),
  };
}

/** Every typed array buffer of a variant's meshes (transferred from the worker, not copied). */
export function meshBuffers(m: VariantMeshes): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  for (const d of m.levels)
    for (const a of [d.position, d.normal, d.uv, d.color, d.wind, d.index])
      out.push(a.buffer as ArrayBuffer);
  const s = m.sprites;
  for (const a of [
    s.position,
    s.normal,
    s.uv,
    s.color,
    s.wind,
    s.sprite,
    s.rank,
    s.index,
    s.ends,
  ])
    out.push(a.buffer as ArrayBuffer);
  return out;
}
