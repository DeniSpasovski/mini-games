import {
  cross,
  GOLDEN,
  len,
  madd,
  mix32,
  norm,
  scale,
  sub,
  tcos,
  tsin,
  unit,
  type V3,
} from './math';
import type { LeafPoint, Segment, Skeleton } from './skeleton';
import { FINE_GROWN, type SpeciesDef } from './species';
import type { LeafStyle } from './leaftex';
import type { Country } from '../maps/shared/types';

/**
 * The fine tree shapes (spec: trees/Lod.md#fine-shapes), for a renderer that draws near trees a piece at a time
 * (trees/gpu/pieces.ts): the same grammar, seeds, trunks and collision as the plain species, but limbs curve between
 * their joints, twigs carry small sprays at the size leaves have, and most conifers hang flat boughs. `fineOf` makes the
 * species, `refine` its skeleton; where the trees stand and what a car hits stay the plain shape's (trees/variants.ts).
 */

/** Bump when `refine` or the numbers below change what grows, or impostor.ts how a fine crown's far picture is baked: the cached variants regenerate. */
const FINE_VERSION = 12;
/** Branch triangles a fine tree may have: this many times its plain budget (a tree, a shrub), up to a most. */
const FINE_TRIANGLES = { tree: 8, shrub: 6, most: 20000 };
/** The thinnest twig (m), and the leaf points a crown keeps at least room for. */
const FINE_TWIG = 0.003;
const FINE_SPRITES = 1400;
/** Broadleaf leaf points left without a branchlet: the sky shows between the sprays. */
const BARE_POINTS = 0.45;
/**
 * A broadleaf tree carries its leaves in tufts at the ends of its limbs, with bare wood and sky between them. `share`: how
 * many of its leaf points are in a tuft (the others stay bare); `dense`: how many times more branchlets than `keep` those
 * have. Chosen by species to come near the crown density foresters measure, 42-50 % of the crown's outline (trees/Lod.md#fine-shapes).
 */
export interface Clumps {
  share: number;
  dense: number;
}
const CLUMPS: Readonly<Record<string, Clumps>> & { other: Clumps } = {
  // Beech, oak, walnut, plane, locust.
  other: { share: 0.5, dense: 1.5 },
  Hornbeam: { share: 0.6, dense: 1.3 },
  Birch: { share: 0.45, dense: 0.8 },
  'Fruit tree': { share: 0.8, dense: 1.25 },
  Poplar: { share: 0.6, dense: 1.4 },
  // Leaves all along its hanging shoots.
  Willow: { share: 1, dense: 1 },
};
/** Branch order of a limb with a tuft of its own, and how ragged the tuft's inner edge is (share of the limb). */
const LIMB = 3;
const RAGGED = 0.35;
/** A late-autumn crown has shed most of its leaves by itself. */
const SHED = 0.5;

/** A broadleaf tree's `form` (trees/species.ts). A willow's shoots hang. */
const FORM = { sag: 5, fork: 0.88 };
const formOf = (def: SpeciesDef): SpeciesDef['form'] =>
  isShrub(def) || def.foliage.kind !== 'broadleaf'
    ? undefined
    : def.name === 'Willow'
      ? { fork: FORM.fork }
      : FORM;

interface Boughs {
  /** The painted bough and its length on a long limb (m). */
  leaf: 'fir' | 'bough' | 'whitepine';
  spriteSize: number;
  /** Share of the boughs left out: the sky shows between the limbs. */
  open: number;
  /** Share of a limb next to the trunk without any. */
  inner: number;
  /** Boughs along the segment each plain burst sat on the end of. */
  along: number;
  /** Boughs this many times longer. */
  grow?: number;
  /** Shoots on both sides of the limb from this share of it on, where the plain limb is bare. */
  fill?: number;
  /** This share of them hangs from the limb: a Norway spruce's side shoots. */
  hang?: number;
}

/** Conifers whose needle bursts turn into painted boughs. */
const BOUGHS: Readonly<Record<string, Boughs>> = {
  Pine: {
    leaf: 'bough',
    spriteSize: 1.1,
    open: 0.05,
    inner: 0.15,
    along: 3,
    grow: 1.4,
    fill: 0.22,
  },
  'Plantation pine': {
    leaf: 'bough',
    spriteSize: 1.1,
    open: 0.08,
    inner: 0.15,
    along: 2,
    grow: 1.4,
  },
  'Black pine': {
    leaf: 'bough',
    spriteSize: 1,
    open: 0.1,
    inner: 0.2,
    along: 3,
  },
  'Tall black pine': {
    leaf: 'bough',
    spriteSize: 0.85,
    open: 0.2,
    inner: 0.2,
    along: 2,
  },
  'White pine': {
    leaf: 'whitepine',
    spriteSize: 1,
    open: 0.25,
    inner: 0.12,
    along: 3,
    grow: 1.1,
  },
  Hemlock: { leaf: 'fir', spriteSize: 1.35, open: 0.22, inner: 0.1, along: 2 },
  Spruce: {
    leaf: 'fir',
    spriteSize: 1.35,
    open: 0.12,
    inner: 0.08,
    along: 2,
    hang: 0.6,
  },
};
/**
 * A bough's length (m) by its limb's: BOUGH_LIMB[0] + BOUGH_LIMB[1] x limb, a BOUGH_TIP shorter at the limb's end, so the
 * short limbs of a top carry short boughs and it ends in a point.
 */
const BOUGH_LIMB = [0.22, 0.42];
const BOUGH_TIP = 0.45;
/** The boughs at the top of the leader (m). */
const LEADER_BOUGH = 0.45;

/** A shrub by its budget: leaves to the ground, its limbs inside them. */
export const isShrub = (def: Pick<SpeciesDef, 'maxBranchTriangles'>): boolean =>
  def.maxBranchTriangles < 2000;

/** Whether a species' leaves are gathered in `CLUMPS`. Not a conifer's: its twig tips would stand bare. */
const clumped = (def: SpeciesDef): boolean =>
  !isShrub(def) &&
  def.foliage.kind === 'broadleaf' &&
  (def.foliage.leafy ?? 1) >= SHED;

const isBough = (def: SpeciesDef): boolean =>
  def.foliage.leaf === 'fir' ||
  def.foliage.leaf === 'bough' ||
  def.foliage.leaf === 'whitepine';

interface Sprays {
  leaf?: LeafStyle;
  spriteSize: number;
  /** Share of the plain leaf points that grow a branchlet. */
  keep: number;
}

/**
 * Broadleaves whose leaves the plain atlas has too small, or in another shape: a spray's size (m) from the length of
 * the real leaf, on fewer branchlets, so the crown stays as open.
 */
const SPRAYS: Readonly<Record<string, Sprays>> = {
  // Feathered leaves: 25 cm with leaflets of 4 cm; 35 cm with up to 15 cm.
  Locust: { leaf: 'feather', spriteSize: 0.54, keep: 0.6 },
  Walnut: { leaf: 'walnut', spriteSize: 0.85, keep: 0.6 },
  // 3 to 7 cm.
  Birch: { spriteSize: 0.64, keep: 0.38 },
  // 10 to 23 cm.
  Plane: { spriteSize: 1.05, keep: 0.32 },
  // 6 to 12 cm, round and toothed; a bramble's leaflets and a dogwood's leaves 4 to 8 cm.
  Hazel: { leaf: 'broad', spriteSize: 0.42, keep: 0.45 },
  Bramble: { leaf: 'broad', spriteSize: 0.27, keep: 0.4 },
  Bush: { leaf: 'broad', spriteSize: 0.32, keep: 0.5 },
  // 2 to 4.5 cm (hawthorn, blackthorn), and an elm's 4 to 10 cm.
  Thicket: { spriteSize: 0.5, keep: 0.3 },
  Scrub: { spriteSize: 0.38, keep: 0.3 },
  Sapling: { spriteSize: 0.52, keep: 0.3 },
};

/**
 * Real trees that share a species here and differ by their leaves: some of its variants wear them, so a stand is mixed
 * and no tree moves.
 */
const KINDS = {
  // Pin, red, scarlet and black oak: pointed lobes, 7 to 25 cm.
  redOak: { leaf: 'pointed', spriteSize: 0.62, keep: 0.58 },
  // 20 to 35 cm with 7 to 13 leaflets.
  ash: { leaf: 'ash', spriteSize: 0.6, keep: 0.34 },
} as const satisfies Record<string, Sprays>;
type Kind = keyof typeof KINDS;

/** The one oak variant in six that keeps its round lobes in America: 18 % of New York's oaks are white oaks. */
const WHITE_OAK = 3;

/** Which of them a variant of a species is on a map of `country`, or none: the species' own leaves. */
export function kindOf(
  def: SpeciesDef,
  index: number,
  country?: Country,
): Kind | undefined {
  if (def.name === 'Oak' && country === 'us' && index !== WHITE_OAK)
    return 'redOak';
  // "Elm / ash sapling": half and half.
  if (def.name === 'Sapling' && index % 2) return 'ash';
  return undefined;
}

/** Every kind a species may be, and its own leaves. */
export const kindsOf = (def: SpeciesDef): (Kind | undefined)[] => [
  undefined,
  ...(def.name === 'Oak' ? (['redOak'] as const) : []),
  ...(def.name === 'Sapling' ? (['ash'] as const) : []),
];

/** Size of a branchlet's spray to the plain spray it stands in for. */
const spraySize = (def: SpeciesDef): number =>
  def.foliage.kind === 'needles'
    ? 0.5
    : def.foliage.leaf === 'ovate'
      ? 0.36
      : 0.46;

const fines = new WeakMap<SpeciesDef, Map<Kind | undefined, SpeciesDef>>();

/** The species with the fine shapes (itself when it has them already), as one of its `KINDS`. */
export function fineOf(def: SpeciesDef, kind?: Kind): SpeciesDef {
  if (def.fine) return def;
  let made = fines.get(def);
  if (!made) fines.set(def, (made = new Map()));
  let out = made.get(kind);
  if (!out) {
    const { twigRadius, maxBranchTriangles, maxSprites, foliage } = def;
    const { axiom, rules, iterations, bark } = def;
    const { leaf, spriteSize } = foliage;
    const bough = foliage.bare ? undefined : BOUGHS[def.name];
    const spray: Sprays | undefined = foliage.bare
      ? undefined
      : kind
        ? KINDS[kind]
        : SPRAYS[def.name];
    out = {
      ...def,
      ...FINE_GROWN[def.name],
      ...(formOf(def) && { form: formOf(def) }),
      twigRadius: Math.min(twigRadius, FINE_TWIG),
      maxBranchTriangles: Math.max(
        maxBranchTriangles,
        Math.min(
          FINE_TRIANGLES.most,
          maxBranchTriangles * FINE_TRIANGLES[isShrub(def) ? 'shrub' : 'tree'],
        ),
      ),
      maxSprites: Math.max(maxSprites, FINE_SPRITES),
      foliage: {
        ...foliage,
        ...(bough
          ? { leaf: bough.leaf, spriteSize: bough.spriteSize }
          : {
              leaf: spray?.leaf ?? leaf,
              spriteSize: spray?.spriteSize ?? spriteSize * spraySize(def),
            }),
      },
      fine: {
        version: FINE_VERSION,
        ...(kind && { kind }),
        ...(clumped(def) && { clumps: CLUMPS[def.name] ?? CLUMPS.other }),
        plain: {
          twigRadius,
          maxBranchTriangles,
          maxSprites,
          leaf,
          spriteSize,
          axiom,
          rules,
          iterations,
          bark,
        },
      },
    };
    made.set(kind, out);
  }
  return out;
}

/** The plain species a fine one was made from (a copy: a worker has only what it was sent). */
export function plainOf(def: SpeciesDef): SpeciesDef {
  if (!def.fine) return def;
  const { fine, form: _form, ...rest } = def;
  const { leaf, spriteSize, ...own } = fine.plain;
  return {
    ...rest,
    ...own,
    foliage: { ...rest.foliage, leaf, spriteSize },
  };
}

/** Whether a fine species' crown is grown anew (`FINE_GROWN`), not refined from the plain one. */
export const regrown = (def: SpeciesDef): boolean =>
  !!def.fine &&
  def.fine.plain.axiom + JSON.stringify(def.fine.plain.rules) !==
    def.axiom + JSON.stringify(def.rules);

/** The plain tree as the far levels show it: a fine species' crown and bark on the plain budget. */
export function farOf(def: SpeciesDef): SpeciesDef {
  const { axiom, rules, iterations, bark, lengthScale, form } = def;
  return {
    ...plainOf(def),
    axiom,
    rules,
    iterations,
    bark,
    lengthScale,
    ...(form && { form }),
  };
}

const jitter = (s: number, i: number): V3 => [
  unit(mix32(s, i * 3 + 1)) - 0.5,
  unit(mix32(s, i * 3 + 2)) - 0.5,
  unit(mix32(s, i * 3 + 3)) - 0.5,
];

/** The segment each segment runs on into (its branch's next, else its thickest child), -1 = none. */
function continuations(segs: readonly Segment[]): Int32Array {
  const next = new Int32Array(segs.length).fill(-1);
  segs.forEach((s, i) => {
    if (s.parent < 0) return;
    const { branch } = segs[s.parent];
    const n = next[s.parent];
    if (
      s.branch === branch ||
      n < 0 ||
      (segs[n].branch !== branch && s.r0 > segs[n].r0)
    )
      next[s.parent] = i;
  });
  return next;
}

/** Broadleaf wood thinner than this (m) curves in two pieces. */
const THIN = 0.02;

interface Curves {
  segments: Segment[];
  /** Of each old segment: the piece that ends where it did, and how many it became (they follow each other). */
  last: Int32Array;
  pieces: Int32Array;
}

/**
 * Every segment as a few on a curve through its joints, the finer orders a little crooked. The joints stay, so LOD1's straight segments lie on it.
 */
function curved(
  old: readonly Segment[],
  seed: number,
  needles: boolean,
): Curves {
  const dir = old.map((s) => norm(sub(s.end, s.start)));
  const next = continuations(old);
  const segments: Segment[] = [];
  const last = new Int32Array(old.length);
  const pieces = new Int32Array(old.length);
  old.forEach((s, i) => {
    const length = len(sub(s.end, s.start));
    const p = s.parent;
    const goesOn = p >= 0 && next[p] === i;
    // Tangents through the joints; a side limb leaves its parent on a curve.
    const t0 =
      p < 0
        ? dir[i]
        : norm(madd(scale(dir[i], goesOn ? 1 : 1.6), dir[p], goesOn ? 1 : 0.7));
    const t1 = next[i] >= 0 ? norm(madd(dir[i], dir[next[i]], 1)) : dir[i];
    // (thin wood in fewer: the budget then reaches out to every leaf)
    const most = needles || s.r0 > THIN ? 4 : 2;
    const n =
      p < 0 ? 1 : Math.min(most, length > 0.9 ? 4 : length > 0.35 ? 3 : 2);
    const crook = Math.min(0.1 * length, 0.12);
    // The wood is one piece: a branch starts as thick as what it runs on from, a side limb swells into its parent.
    const swell =
      p < 0
        ? 0
        : goesOn
          ? old[p].r1 - s.r0
          : Math.max(0, Math.min(SWELL * s.r0, 0.9 * old[p].r1) - s.r0);
    const radius = (u: number) =>
      s.r0 + (s.r1 - s.r0) * u + swell * (1 - u) * (1 - u) * (1 - u);
    let parent = p < 0 ? -1 : last[p];
    let start = s.start;
    for (let k = 1; k <= n; k++) {
      const u = k / n;
      const v = (k - 1) / n;
      const [u2, u3] = [u * u, u * u * u];
      const at = (q: 0 | 1 | 2) =>
        (2 * u3 - 3 * u2 + 1) * s.start[q] +
        (u3 - 2 * u2 + u) * t0[q] * length +
        (3 * u2 - 2 * u3) * s.end[q] +
        (u3 - u2) * t1[q] * length;
      let end: V3 = k === n ? s.end : [at(0), at(1), at(2)];
      if (k < n && s.order > 0)
        end = madd(end, jitter(mix32(seed, i), k), crook);
      segments.push({
        ...s,
        start,
        end,
        r0: radius(v),
        r1: radius(u),
        parent,
        dist: s.dist + length * v,
        branchDist: s.branchDist + length * v,
      });
      parent = segments.length - 1;
      start = end;
    }
    last[i] = parent;
    pieces[i] = n;
  });
  return { segments, last, pieces };
}

/** How much thicker a side limb is where it leaves its parent. */
const SWELL = 1.45;

/** Nodes of a branchlet and its thickness (m) at the foot. */
const NODES = 3;
const BRANCHLET = 0.007;

/** A conifer's leaf points as boughs along their limbs. */
function boughs(
  sk: Skeleton,
  def: SpeciesDef,
  seed: number,
  { segments, last, pieces }: Curves,
): LeafPoint[] {
  const segs = sk.segments;
  const shape = BOUGHS[def.name];
  const { open, inner, along: rows, grow = 1, fill = 1, hang = 0 } = shape;
  const { spriteSize } = def.foliage;
  // Each limb's length: how far its last segment ends along it.
  const reach = new Map<number, number>();
  const end = (s: Segment) => s.branchDist + len(sub(s.end, s.start));
  for (const s of segs)
    reach.set(s.branch, Math.max(reach.get(s.branch) ?? 0, end(s)));
  const length = (limb: number, along: number) =>
    (BOUGH_LIMB[0] + BOUGH_LIMB[1] * limb) *
    (1 - BOUGH_TIP * along * along) *
    grow;
  const leaves: LeafPoint[] = [];
  const count = sk.leaves.length;
  sk.leaves.forEach((l, li) => {
    if (l.segment < 0) {
      leaves.push(l);
      return;
    }
    const s = segs[l.segment];
    if (s.order === 0) {
      leaves.push({
        ...l,
        segment: last[l.segment],
        size: LEADER_BOUGH / spriteSize,
      });
      return;
    }
    const limb = reach.get(s.branch)!;
    // One where the plain burst was, the others back along its segment. Each lies along its limb: its painted stem
    // starts on the wood.
    const to = last[l.segment];
    const n = s.parent < 0 ? 1 : pieces[l.segment];
    for (let k = 0; k < Math.min(rows, n); k++) {
      const piece = to - Math.round((k * n) / rows);
      const w = segments[piece];
      const along = (w.branchDist + len(sub(w.end, w.start))) / limb;
      const drop = unit(mix32(seed ^ 0xb0, li + k * count));
      if (along < inner || (along < 0.95 && drop < open)) continue;
      const size = Math.min(1, length(limb, along) / spriteSize);
      const down =
        along < 0.95 && unit(mix32(seed ^ 0xd0, li + k * count)) < hang;
      leaves.push({
        ...l,
        segment: piece,
        pos: w.end,
        size: size * (down ? 0.8 : 1),
        heading: down ? norm(madd(l.heading, [0, -1, 0], 1.6)) : l.heading,
      });
    }
  });
  if (fill >= 1) return leaves;
  // Further in, where the plain limb is bare: a shoot left and right of every piece of a living limb.
  const green = new Set(sk.leaves.map((l) => l.segment));
  const alive = new Set(sk.leaves.map((l) => l.branch));
  segs.forEach((s, si) => {
    if (s.order === 0 || green.has(si) || !alive.has(s.branch)) return;
    const limb = reach.get(s.branch)!;
    for (let k = 0; k < pieces[si]; k++) {
      const piece = last[si] - k;
      const w = segments[piece];
      const h = norm(sub(w.end, w.start));
      const along = (w.branchDist + len(sub(w.end, w.start))) / limb;
      if (along < fill) continue;
      const across = norm(cross(h, [0, 1, 0]));
      const up = cross(across, h);
      for (const side of [-1, 1]) {
        const r = unit(mix32(seed ^ 0xf1, piece * 2 + (side > 0 ? 1 : 0)));
        leaves.push({
          pos: w.end,
          heading: norm(
            madd(madd(h, across, side * (0.7 + 0.5 * r)), up, 0.3 * (r - 0.3)),
          ),
          up,
          order: s.order + 1,
          segment: piece,
          branch: s.branch,
          index: leaves.length,
          size: Math.min(1, (length(limb, along) * 0.8) / spriteSize),
        });
      }
    }
  });
  return leaves;
}

/**
 * Which leaf points keep their leaves: `share` of each limb's, the ones furthest out along it (the inside of a crown is too
 * dark for leaves), with a ragged edge. The same ones every load.
 */
function outer(sk: Skeleton, share: number, seed: number): Uint8Array {
  const segs = sk.segments;
  const limbs = new Map<number, number[]>();
  sk.leaves.forEach((l, i) => {
    let s = l.segment;
    while (s >= 0 && segs[s].order > LIMB) s = segs[s].parent;
    const limb = s < 0 ? -1 : segs[s].branch;
    const own = limbs.get(limb);
    if (own) own.push(i);
    else limbs.set(limb, [i]);
  });
  const out = new Uint8Array(sk.leaves.length);
  for (const own of limbs.values()) {
    const far = own.map((i) =>
      Math.max(0, segs[sk.leaves[i].segment]?.dist ?? 0),
    );
    const [lo, hi] = [Math.min(...far), Math.max(...far)];
    const at = own.map(
      (i, k) =>
        (far[k] - lo) / Math.max(0.1, hi - lo) +
        RAGGED * unit(mix32(seed ^ 0xc2, i)),
    );
    [...own.keys()]
      .sort((a, b) => at[b] - at[a] || a - b)
      .slice(0, Math.max(1, Math.round(share * own.length)))
      .forEach((k) => (out[own[k]] = 1));
  }
  return out;
}

/** Without the thin twigs that carry no leaves: the branch budget then reaches out to the ones that do. */
function pruned({ segments, leaves, height }: Skeleton): Skeleton {
  const used = new Uint8Array(segments.length);
  const use = (i: number) => {
    for (; i >= 0 && !used[i]; i = segments[i].parent) used[i] = 1;
  };
  leaves.forEach((l) => use(l.segment));
  segments.forEach((s, i) => s.r0 > THIN && use(i));
  const at = new Int32Array(segments.length).fill(-1);
  const kept = segments.filter((_, i) => used[i]);
  let n = 0;
  used.forEach((u, i) => u && (at[i] = n++));
  const moved = (i: number) => (i < 0 ? i : at[i]);
  return {
    segments: kept.map((s) => ({ ...s, parent: moved(s.parent) })),
    leaves: leaves.map((l) => ({ ...l, segment: moved(l.segment) })),
    height,
  };
}

/** The skeleton of a fine species, from the plain one's. */
export function refine(sk: Skeleton, def: SpeciesDef, seed: number): Skeleton {
  if (def.foliage.bare || !sk.leaves.length) return sk;
  const needles = def.foliage.kind === 'needles';
  const curves = curved(sk.segments, seed, needles);
  const { segments, last } = curves;
  const { height } = sk;
  if (isBough(def))
    return { segments, leaves: boughs(sk, def, seed, curves), height };
  const size = plainOf(def).foliage.spriteSize * (needles ? 1 : 0.95);
  const spray = KINDS[def.fine?.kind as Kind] ?? SPRAYS[def.name];
  const { share, dense } = def.fine?.clumps ?? { share: 1, dense: 1 };
  const keep = needles ? 1 : (spray?.keep ?? 1 - BARE_POINTS) * dense;
  const leafy = share < 1 ? outer(sk, share, seed) : null;
  const leaves: LeafPoint[] = [];
  let branch = sk.segments.reduce((m, s) => Math.max(m, s.branch), 0) + 1;
  sk.leaves.forEach((l, li) => {
    if (leafy && !leafy[li]) return;
    if (unit(mix32(seed ^ 0x51, li)) > keep) return;
    const r = (n: number) => unit(mix32(mix32(seed ^ 0x77, li), n));
    const left = cross(l.heading, l.up);
    const phi = l.index * GOLDEN + r(1) * 0.9;
    const side = madd(scale(l.up, tcos(phi)), left, tsin(phi));
    // Broadleaf branchlets splay round the twig, needle ones run on along it.
    let h = norm(madd(l.heading, side, needles ? 0.25 : 0.8));
    // (a tuft hangs less far below a limb than it stands above it)
    if (def.form?.sag && h[1] < 0) h = norm([h[0], h[1] * 0.5, h[2]]);
    const step = (size * (needles ? 0.55 : 0.62) * (0.8 + 0.4 * r(2))) / NODES;
    let p = needles ? madd(l.pos, l.heading, -0.45 * size) : l.pos;
    let parent = l.segment < 0 ? -1 : last[l.segment];
    const order = l.order + 1;
    const own = branch++;
    for (let k = 0; k < NODES; k++) {
      const bend = scale(jitter(mix32(seed, li), k + 9), 0.45);
      h = norm(madd(madd(h, bend, 1), [0, -1, 0], 0.06));
      const end = madd(p, h, step);
      const r0 = BRANCHLET * (1 - k / (NODES + 1));
      segments.push({
        start: p,
        end,
        r0,
        r1: r0 * 0.75,
        order,
        parent,
        dist: 0,
        branch: own,
        branchDist: k * step,
        priority: 0.001,
      });
      parent = segments.length - 1;
      p = end;
      const up = norm(cross(cross(h, [0, 1, 0]), h));
      const across = cross(h, up);
      // Needles: a shoot left and right, flat; broadleaf: one, by turns round the twig; both one at the tip.
      const shoots: V3[] = needles
        ? [norm(madd(h, across, 0.95)), norm(madd(h, across, -0.95))]
        : [
            norm(
              madd(
                madd(h, across, k % 2 ? 1 : -1),
                up,
                0.35 * (r(5 + k) - 0.3),
              ),
            ),
          ];
      if (k === NODES - 1) shoots.push(h);
      for (const heading of shoots)
        leaves.push({
          pos: needles && heading !== h ? madd(p, heading, size * 0.2) : p,
          heading,
          up,
          order,
          segment: parent,
          branch: own,
          index: leaves.length,
        });
    }
  });
  return leafy
    ? pruned({ segments, leaves, height })
    : { segments, leaves, height };
}
