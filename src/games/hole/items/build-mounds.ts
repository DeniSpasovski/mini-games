import type { Builder } from './build-small';
import { Mesher, PAL as C } from './kit';

/**
 * Animal Island's hills and animal mounds. Every builder is `fitted` to its catalog box. Hills are
 * lumpy grass domes on an earth apron, so from above each one has shoulders, rocks and tufts.
 */
const GRASS = 0x6fbf55;
const GRASS_LIGHT = 0x86cd5e;
const GRASS_DARK = 0x58a648;
const EARTH = 0x93794f;
const ROCK = 0x9a9a96;
const ROCK_DARK = 0x7a7a78;
const SAND = 0xe6d29a;

type F = Mesher;
const fit =
  (fn: (f: F, v: number, w: number, d: number, h: number) => void): Builder =>
  (m, v, w, d, h) =>
    m.fitted(w, d, h, (f) => fn(f, v, w, d, h));

/** Small tree for hill tops: trunk + crown balls, sized by `s`. */
function miniTree(f: F, x: number, y: number, z: number, s: number) {
  f.cyl(x, y - s * 0.3, z, s * 0.1, s * 0.07, s * 1.5, 5, C.woodDark);
  const crown = {
    jitter: 0.06,
    seg: f.lod === 0 ? 8 : 6,
    rings: f.lod === 0 ? 5 : 4,
    mat: 'foliage',
  } as const;
  f.ball(x, y + s * 1.3, z, s * 0.55, s * 0.55, s * 0.55, C.leaf, {
    ...crown,
    seed: 5,
  });
}

/** A golden-angle spread: the i-th of n spots on the unit disc, turned by the seed. */
function spot(i: number, n: number, seed: number): [number, number, number] {
  const a = i * 2.39996 + seed;
  const r = Math.sqrt((i + 0.5) / n);
  return [Math.cos(a) * r, Math.sin(a) * r, a];
}

/** v0 bare, v1 little trees, v2 rocks and flowers. */
function hill(f: F, v: number, w: number, d: number, h: number, seed: number) {
  const full = f.lod === 0;
  f.ball(0, 0, 0, w * 0.52, h * 0.16, d * 0.52, EARTH, {
    half: true,
    surf: 'dirt',
    jitter: 0.07,
    seed: seed + 1,
    seg: 10,
    rings: 4,
  });
  f.ball(0, 0, 0, w * 0.45, h, d * 0.45, GRASS, {
    half: true,
    surf: 'grass',
    jitter: 0.035,
    seed,
    seg: full ? 12 : 9,
    rings: full ? 8 : 6,
  });
  // shoulders: lower lumps round the foot, each its own green
  const lumps = [0, 1].map((k) => {
    const a = seed * 1.7 + k * 2.5;
    return {
      x: Math.cos(a) * w * 0.34,
      z: Math.sin(a) * d * 0.34,
      r: 0.2 - k * 0.03,
      h: h * (0.5 - k * 0.1),
      color: [GRASS_DARK, GRASS_LIGHT][k],
    };
  });
  for (const l of lumps)
    f.ball(l.x, 0, l.z, w * l.r, l.h, d * l.r, l.color, {
      half: true,
      surf: 'grass',
      jitter: 0.05,
      seed: seed + 2,
      seg: full ? 8 : 6,
      rings: full ? 5 : 3,
    });
  /** Height of the ground at (x, z), a little under, so things sit in it. */
  const dome = (x: number, z: number, rx: number, rz: number, rise: number) =>
    rise * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2 - (z / rz) ** 2));
  const top = (x: number, z: number) =>
    Math.max(
      dome(x, z, w * 0.45, d * 0.45, h),
      ...lumps.map((l) => dome(x - l.x, z - l.z, w * l.r, d * l.r, l.h)),
    ) * 0.94;
  const s = Math.min(w, d) * 0.05;
  // a lighter crest
  if (full)
    f.ball(0, h * 0.82, 0, w * 0.17, h * 0.22, d * 0.17, GRASS_LIGHT, {
      half: true,
      surf: 'grass',
      jitter: 0.08,
      seed: seed + 3,
      seg: 10,
      rings: 5,
    });
  // grass tufts
  if (full)
    for (let i = 0; i < 10; i++) {
      const [u, t] = spot(i, 10, seed + 0.5);
      const x = u * w * 0.4;
      const z = t * d * 0.4;
      f.cyl(
        x,
        top(x, z) - s * 0.2,
        z,
        s * 0.34,
        s * 0.02,
        s * 0.8,
        5,
        i % 3 ? GRASS_DARK : GRASS_LIGHT,
        { hard: true, mat: 'foliage' },
      );
    }
  // rocks breaking through the slopes
  for (let i = 0; i < (full ? 3 : v === 1 ? 0 : 1); i++) {
    const [u, t] = spot(i, 4, seed * 3.1);
    const x = u * w * 0.38;
    const z = t * d * 0.38;
    const k = v === 2 ? 1.5 : 1;
    f.ball(
      x,
      top(x, z),
      z,
      s * 0.62 * k,
      s * 0.42 * k,
      s * 0.52 * k,
      i % 2 ? ROCK_DARK : ROCK,
      { jitter: 0.18, seed: seed + i, seg: 7, rings: 4, hard: true },
    );
  }
  if (v === 1) {
    const trees: [number, number, number][] = [
      [0.1, 0.05, 1],
      [-0.17, -0.1, 0.8],
      [0.02, 0.22, 0.7],
    ];
    for (const [x, z, k] of trees.slice(0, full ? 3 : 2))
      miniTree(f, w * x, top(w * x, d * z), d * z, s * k);
  } else if (v === 2) {
    const flowers = [0xffd23f, 0xff5a7a, 0xffffff, 0xb06cf5];
    for (let i = 0; i < (full ? 6 : 3); i++) {
      const [u, t] = spot(i, full ? 6 : 3, seed * 5.3);
      const x = u * w * 0.34;
      const z = t * d * 0.34;
      f.ball(
        x,
        top(x, z) * 1.04 + s * 0.3,
        z,
        s * 0.28,
        s * 0.24,
        s * 0.28,
        flowers[i % 4],
        { seg: 6, rings: 3, hard: true },
      );
    }
  }
}

const B: Record<string, Builder> = {};
const hillB = (seed: number): Builder =>
  fit((f, v, w, d, h) => hill(f, v, w, d, h, seed));
for (const [id, seed] of [
  ['hill_5', 101],
  ['hill_7', 102],
  ['hill_9', 103],
  ['hill_10', 104],
  ['hill_12', 105],
  ['hill_14', 106],
  ['hill_16', 107],
  ['hill_19', 108],
  ['hill_22', 109],
  ['hill_26', 110],
  ['hill_30', 111],
  ['hill_great', 112],
  ['hillock', 113],
  ['knoll', 114],
] as const)
  B[id] = hillB(seed);

/** Loose clods round the foot of a mound (full detail). */
function clods(
  f: F,
  w: number,
  d: number,
  r: number,
  color: number,
  seed: number,
) {
  if (f.lod !== 0) return;
  for (let i = 0; i < 7; i++) {
    const a = i * 2.39996 + seed;
    f.ball(
      Math.cos(a) * w * 0.5,
      r * w * 0.6,
      Math.sin(a) * d * 0.5,
      r * w * (1 - (i % 3) * 0.2),
      r * w * 0.8,
      r * w,
      color,
      { jitter: 0.15, seed: seed + i, seg: 6, rings: 3 },
    );
  }
}

B.molehill = fit((f, v, w, d, h) => {
  f.ball(0, 0, 0, w * 0.5, h, d * 0.5, 0x7a5a3a, {
    half: true,
    surf: 'dirt',
    jitter: 0.08,
    seed: 120,
    seg: 8,
    rings: 5,
  });
  f.ball(w * 0.42, 0, d * 0.1, w * 0.12, h * 0.4, d * 0.1, 0x6a4a2a, {
    half: true,
    seg: 6,
    rings: 4,
  });
  clods(f, w, d, 0.055, 0x6a4a2a, 3);
  if (v === 1)
    f.ball(-w * 0.1, h * 0.9, 0, w * 0.1, h * 0.25, d * 0.1, C.leaf, {
      seg: 6,
      rings: 3,
    });
  if (v === 2)
    f.ball(0.02 * w, h * 0.97, 0, w * 0.13, h * 0.09, d * 0.13, 0x2a1a10, {
      seg: 6,
      rings: 3,
    });
});
B.anthill = fit((f, _v, w, d, h) => {
  f.ball(0, 0, 0, w * 0.5, h * 0.55, d * 0.5, SAND, {
    half: true,
    surf: 'sand',
    jitter: 0.06,
    seed: 121,
    seg: 8,
    rings: 5,
  });
  f.ball(0, h * 0.4, 0, w * 0.32, h * 0.6, d * 0.32, 0xd8c288, {
    half: true,
    surf: 'sand',
    jitter: 0.06,
    seed: 122,
    seg: 8,
    rings: 5,
  });
  f.ball(0, h * 0.97, 0, w * 0.08, h * 0.06, w * 0.08, 0x2a1a10, {
    seg: 6,
    rings: 3,
  });
  clods(f, w, d, 0.04, 0xcbb478, 5);
});
B.dirt_mound = fit((f, _v, w, d, h) => {
  f.ball(0, 0, 0, w * 0.5, h, d * 0.5, 0x8a6a4a, {
    half: true,
    surf: 'dirt',
    jitter: 0.08,
    seed: 123,
    seg: 8,
    rings: 5,
  });
  for (const [x, z, k] of [
    [0.56, 0.2, 0],
    [-0.55, 0.28, 1],
    [-0.1, -0.58, 0],
  ] as const)
    f.ball(
      w * x,
      h * 0.03,
      d * z,
      w * 0.08,
      h * 0.25,
      w * 0.08,
      k ? ROCK_DARK : ROCK,
      { half: true, seg: 6, rings: 3 },
    );
  clods(f, w, d, 0.045, 0x7a5a3c, 9);
});
B.termite_mound = fit((f, _v, w, _d, h) => {
  const tiers: [number, number, number][] = [
    [0.5, 0.0, 0.42],
    [0.38, 0.3, 0.3],
    [0.26, 0.55, 0.28],
    [0.15, 0.78, 0.22],
  ];
  tiers.forEach(([r, y, th], i) =>
    f.cyl(
      0,
      y * h,
      0,
      w * r,
      w * r * 0.7,
      th * h,
      8,
      i % 2 ? 0xc07a4a : 0xa8643a,
      { surf: 'dirt', bevel: w * r * 0.25 },
    ),
  );
  f.ball(w * 0.12, h * 0.25, w * 0.3, w * 0.1, w * 0.1, w * 0.1, 0x8a5a30, {
    seg: 6,
    rings: 3,
  });
  f.ball(0, h * 0.98, 0, w * 0.1, h * 0.06, w * 0.1, 0xa8643a, {
    seg: 6,
    rings: 3,
  });
});

export const MOUND_BUILDERS: Record<string, Builder> = B;
