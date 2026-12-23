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
import type { SpeciesDef } from './species';

/**
 * The fine tree shapes (spec: trees/Lod.md#fine-shapes), for a renderer that draws near trees a piece at a time
 * (trees/gpu/pieces.ts): the same grammar, seeds, trunks and collision as the plain species, but limbs curve between
 * their joints, twigs carry small sprays at the size leaves have, and most conifers hang flat boughs. `fineOf` makes the
 * species, `refine` its skeleton; where the trees stand and what a car hits stay the plain shape's (trees/variants.ts).
 */

/** Bump when `refine` or the numbers below change what grows: the cached variants regenerate. */
const FINE_VERSION = 1;
/** Branch triangles a fine tree may have: this many times its plain budget, up to a most. */
const FINE_TRIANGLES: [number, number] = [6, 15000];
/** The thinnest twig (m), and the leaf points a crown keeps at least room for. */
const FINE_TWIG = 0.003;
const FINE_SPRITES = 1400;
/** Broadleaf leaf points left without a branchlet: the sky shows between the sprays. */
const BARE_POINTS = 0.45;

/** Conifers whose needle bursts turn into painted boughs: the image and its size (m). */
const BOUGHS: Readonly<
  Record<string, { leaf: 'fir' | 'bough'; spriteSize: number }>
> = {
  Pine: { leaf: 'bough', spriteSize: 1.5 },
  'Plantation pine': { leaf: 'bough', spriteSize: 1.3 },
  'Black pine': { leaf: 'bough', spriteSize: 1.6 },
  'Tall black pine': { leaf: 'bough', spriteSize: 0.95 },
  Hemlock: { leaf: 'fir', spriteSize: 1.7 },
  Spruce: { leaf: 'fir', spriteSize: 1.7 },
};

export const isBough = (def: SpeciesDef): boolean =>
  def.foliage.leaf === 'fir' || def.foliage.leaf === 'bough';

/** Size of a branchlet's spray to the plain spray it stands in for. */
const spraySize = (def: SpeciesDef): number =>
  def.foliage.kind === 'needles'
    ? 0.5
    : def.foliage.leaf === 'ovate'
      ? 0.36
      : 0.46;

const fines = new WeakMap<SpeciesDef, SpeciesDef>();

/** The species with the fine shapes (itself when it has them already). */
export function fineOf(def: SpeciesDef): SpeciesDef {
  if (def.fine) return def;
  let out = fines.get(def);
  if (!out) {
    const { twigRadius, maxBranchTriangles, maxSprites, foliage } = def;
    const { leaf, spriteSize } = foliage;
    const bough = foliage.bare ? undefined : BOUGHS[def.name];
    out = {
      ...def,
      twigRadius: Math.min(twigRadius, FINE_TWIG),
      maxBranchTriangles: Math.max(
        maxBranchTriangles,
        Math.min(FINE_TRIANGLES[1], maxBranchTriangles * FINE_TRIANGLES[0]),
      ),
      maxSprites: Math.max(maxSprites, FINE_SPRITES),
      foliage: {
        ...foliage,
        ...(bough ?? { spriteSize: spriteSize * spraySize(def) }),
      },
      fine: {
        version: FINE_VERSION,
        plain: { twigRadius, maxBranchTriangles, maxSprites, leaf, spriteSize },
      },
    };
    fines.set(def, out);
  }
  return out;
}

/** The plain species a fine one was made from (a copy: a worker has only what it was sent). */
export function plainOf(def: SpeciesDef): SpeciesDef {
  if (!def.fine) return def;
  const { fine, ...rest } = def;
  const { leaf, spriteSize, ...budget } = fine.plain;
  return {
    ...rest,
    ...budget,
    foliage: { ...rest.foliage, leaf, spriteSize },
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

/**
 * Every segment as a few on a curve through its joints, the finer orders a little crooked; `last[i]` = the piece that
 * ends where segment i did. The joints stay, so LOD1's straight segments lie on it.
 */
function curved(
  old: readonly Segment[],
  seed: number,
): { segments: Segment[]; last: Int32Array } {
  const dir = old.map((s) => norm(sub(s.end, s.start)));
  const next = continuations(old);
  const segments: Segment[] = [];
  const last = new Int32Array(old.length);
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
    const n = p < 0 ? 1 : length > 0.9 ? 4 : length > 0.35 ? 3 : 2;
    const crook = Math.min(0.1 * length, 0.12);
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
        r0: s.r0 + (s.r1 - s.r0) * v,
        r1: s.r0 + (s.r1 - s.r0) * u,
        parent,
        dist: s.dist + length * v,
        branchDist: s.branchDist + length * v,
      });
      parent = segments.length - 1;
      start = end;
    }
    last[i] = parent;
  });
  return { segments, last };
}

/** Nodes of a branchlet and its thickness (m) at the foot. */
const NODES = 3;
const BRANCHLET = 0.007;

/** The skeleton of a fine species, from the plain one's. */
export function refine(sk: Skeleton, def: SpeciesDef, seed: number): Skeleton {
  if (def.foliage.bare || !sk.leaves.length) return sk;
  const { segments, last } = curved(sk.segments, seed);
  const { height } = sk;
  if (isBough(def)) {
    // A bough lies along its limb: its painted stem starts on the wood.
    const leaves = sk.leaves.map((l) => {
      if (l.segment < 0) return l;
      const s = sk.segments[l.segment];
      return {
        ...l,
        segment: last[l.segment],
        pos: s.order === 0 ? l.pos : s.end,
      };
    });
    return { segments, leaves, height };
  }
  const needles = def.foliage.kind === 'needles';
  const size = plainOf(def).foliage.spriteSize * (needles ? 1 : 0.95);
  const leaves: LeafPoint[] = [];
  let branch = sk.segments.reduce((m, s) => Math.max(m, s.branch), 0) + 1;
  sk.leaves.forEach((l, li) => {
    if (!needles && unit(mix32(seed ^ 0x51, li)) > 1 - BARE_POINTS) return;
    const r = (n: number) => unit(mix32(mix32(seed ^ 0x77, li), n));
    const left = cross(l.heading, l.up);
    const phi = l.index * GOLDEN + r(1) * 0.9;
    const side = madd(scale(l.up, tcos(phi)), left, tsin(phi));
    // Broadleaf branchlets splay round the twig, needle ones run on along it.
    let h = norm(madd(l.heading, side, needles ? 0.25 : 0.8));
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
  return { segments, leaves, height };
}
