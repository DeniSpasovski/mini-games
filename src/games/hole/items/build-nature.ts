import { MOUND_BUILDERS } from './build-mounds';
import type { Builder } from './build-small';
import { Mesher, PAL as C } from './kit';
import { leafy, trunk } from './kit-nature';

/**
 * Animal Island scenery: flora and rocks (hills and mounds: build-mounds.ts). Every builder is `fitted` to its catalog box, so the
 * recipes only need the right proportions. Round parts are low-poly balls (`ball`): crowns, bushes,
 * boulders (jittered). Trunks, reeds and bamboo stay cylinders / boxes.
 */

const ROCK = 0x9a9a96;
const ROCK_DARK = 0x7a7a78;
const ROCK_LIGHT = 0xb9b9b1;

/** Builder from a recipe designed in a w x d x h box; the result is scaled to exactly that box. */
const fit =
  (
    fn: (f: Mesher, v: number, w: number, d: number, h: number) => void,
  ): Builder =>
  (m, v, w, d, h) =>
    m.fitted(w, d, h, (f) => fn(f, v, w, d, h));

type F = Mesher;
const blob = (
  f: F,
  x: number,
  y0: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
  o: Parameters<Mesher['ball']>[7] = {},
) => f.ball(x, y0 + h / 2, z, w / 2, h / 2, d / 2, color, o);

function crown(
  f: F,
  w: number,
  y0: number,
  h: number,
  c1: number,
  c2: number,
  seed = 1,
) {
  blob(f, 0, y0, 0, w, h * 0.62, w, c1, leafy(c1, { jitter: 0.06, seed }));
  const o = (color: number, k: number) =>
    leafy(color, { jitter: 0.06, seed: seed + k, seg: 8, rings: 5 });
  const s = w * 0.62;
  blob(f, w * 0.2, y0 + h * 0.3, w * 0.12, s, h * 0.55, s, c2, o(c2, 1));
  const l = w * 0.58;
  blob(f, -w * 0.18, y0 + h * 0.32, -w * 0.15, l, h * 0.5, l, c1, o(c1, 2));
  const t = w * 0.5;
  blob(f, 0, y0 + h * 0.55, 0, t, h * 0.45, t, c2, o(c2, 3));
}

const B: Record<string, Builder> = {};

// ------------------------------------------------------------------------------------------ small flora
B.mushroom = fit((f, _v, w, d, h) => {
  f.cyl(0, 0, 0, w * 0.1, w * 0.13, h * 0.55, 6, 0xf3e3c3);
  f.ball(0, h * 0.42, 0, w * 0.5, h * 0.58, d * 0.5, 0xd94a3a, {
    half: true,
    paint: true,
    seg: 8,
    rings: 6,
  });
  for (const [x, z] of [
    [0.14, 0.1],
    [-0.12, 0.16],
    [0.02, -0.2],
  ] as const)
    f.ball(x * w, h * 0.86, z * d, w * 0.06, h * 0.06, w * 0.06, C.white, {
      seg: 6,
      rings: 3,
    });
});
B.dandelion = fit((f, _v, w, d, h) => {
  f.cyl(0, 0, 0, w * 0.03, w * 0.025, h * 0.75, 5, C.leaf);
  f.ball(0, h * 0.85, 0, w * 0.3, h * 0.15, d * 0.3, 0xf6f6ee, {
    jitter: 0.1,
    seed: 2,
  });
  f.ball(w * 0.18, h * 0.06, 0, w * 0.18, h * 0.06, d * 0.07, C.leaf, {
    seg: 6,
    rings: 3,
  });
  f.ball(
    -w * 0.16,
    h * 0.1,
    w * 0.04,
    w * 0.16,
    h * 0.05,
    d * 0.06,
    C.leafDark,
    { seg: 6, rings: 3 },
  );
});
B.clover = fit((f, _v, w, d, h) => {
  for (const [x, z, y] of [
    [0.2, 0.0, 0.0],
    [-0.1, 0.18, 0.012],
    [-0.1, -0.18, 0.024],
    [0.3, -0.25, 0.008],
    [-0.3, 0.05, 0.02],
  ] as const)
    f.ball(
      x * w,
      (0.2 + y * 4) * h,
      z * d,
      w * 0.14,
      h * 0.2,
      d * 0.14,
      C.leaf,
      { half: true, seg: 6, rings: 4 },
    );
  f.ball(0.02 * w, h * 0.7, 0.02 * d, w * 0.06, h * 0.3, d * 0.06, 0xf6f6ee, {
    seg: 6,
    rings: 4,
  });
});
B.fern = fit((f, _v, w, d, h) => {
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    f.xf(
      Math.cos(a) * w * 0.12,
      h * 0.1,
      Math.sin(a) * d * 0.12,
      () =>
        f.ball(
          w * 0.2,
          h * (0.12 + (k % 2) * 0.04),
          0,
          w * 0.26,
          h * 0.06,
          d * 0.07,
          k % 2 ? C.leaf : C.leafDark,
          { seg: 6, rings: 3 },
        ),
      -a,
      0,
      0.35 + (k % 3) * 0.12,
    );
  }
  f.ball(0, h * 0.08, 0, w * 0.1, h * 0.08, d * 0.1, C.leafDark, {
    seg: 6,
    rings: 3,
  });
});
B.reeds = fit((f, _v, w, d, h) => {
  for (const [x, z, hh] of [
    [0, 0, 1],
    [0.2, 0.1, 0.8],
    [-0.2, 0.05, 0.9],
    [0.1, -0.22, 0.7],
    [-0.12, -0.2, 0.85],
  ] as const)
    f.cyl(
      x * w,
      0,
      z * d,
      w * 0.03,
      w * 0.012,
      h * hh,
      5,
      hh > 0.85 ? 0x8aa84a : 0x6a9a3a,
    );
});
B.cattail = fit((f, _v, w, d, h) => {
  for (const [x, z, hh] of [
    [0, 0, 1],
    [0.25, 0.1, 0.8],
    [-0.2, -0.1, 0.9],
  ] as const) {
    f.cyl(x * w, 0, z * d, w * 0.03, w * 0.02, h * hh, 5, 0x6a9a3a);
    f.ball(x * w, h * hh * 0.9, z * d, w * 0.07, h * 0.1, w * 0.07, 0x6a4a2a, {
      seg: 6,
      rings: 4,
    });
  }
});
B.lily_pad = fit((f, _v, w, d, h) => {
  f.ball(0, 0, 0, w * 0.5, h * 1.0, d * 0.5, 0x58b04c, {
    half: true,
    paint: true,
    seg: 10,
    rings: 4,
  });
  f.ball(w * 0.12, h * 0.9, 0, w * 0.1, h * 0.9, d * 0.1, 0xf08aa8, {
    seg: 6,
    rings: 4,
  });
});
B.pebble = fit((f, _v, w, d, h) => {
  f.ball(0, 0, 0, w * 0.5, h, d * 0.5, ROCK, {
    half: true,
    jitter: 0.1,
    seed: 3,
    seg: 6,
    rings: 4,
  });
});
B.seashell = fit((f, _v, w, d, h) => {
  f.ball(0, 0, 0, w * 0.5, h * 0.9, d * 0.5, 0xf5d9c8, {
    half: true,
    paint: true,
    seg: 8,
    rings: 4,
  });
  f.ball(w * 0.12, h * 0.55, 0, w * 0.22, h * 0.5, d * 0.22, 0xffffff, {
    seg: 6,
    rings: 4,
  });
});
B.starfish = fit((f, _v, w, d, h) => {
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    f.xf(
      Math.cos(a) * w * 0.28,
      0,
      Math.sin(a) * d * 0.28,
      () =>
        f.ball(0, h * 0.3, 0, w * 0.2, h * 0.3, d * 0.07, 0xf08a2b, {
          half: true,
          paint: true,
          seg: 6,
          rings: 4,
        }),
      -a,
    );
  }
  f.ball(0, 0, 0, w * 0.18, h * 0.9, d * 0.18, 0xf08a2b, {
    half: true,
    paint: true,
    seg: 8,
    rings: 4,
  });
});
B.egg_nest = fit((f, _v, w, d, h) => {
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    f.ball(
      Math.cos(a) * w * 0.38,
      h * 0.2,
      Math.sin(a) * d * 0.38,
      w * 0.14,
      h * 0.18,
      d * 0.12,
      k % 2 ? 0x8a6a4a : 0xa8845a,
      { seg: 6, rings: 3, jitter: 0.1, seed: k },
    );
  }
  f.ball(0, 0, 0, w * 0.3, h * 0.4, d * 0.3, 0x8a6a4a, {
    half: true,
    seg: 8,
    rings: 4,
  });
  for (const [x, z, c] of [
    [-0.12, -0.05, 0xf4f1ea],
    [0.1, -0.08, 0xcfe8f0],
    [0, 0.14, 0xf4f1ea],
  ] as const)
    f.ball(x * w, h * 0.65, z * d, w * 0.1, h * 0.28, d * 0.1, c, {
      seg: 6,
      rings: 4,
    });
});
B.flower_patch = fit((f, _v, w, d, h) => {
  const cols = [
    0xff5a7a, 0xffd23f, 0xffffff, 0xb06cf5, 0xff8a3d, 0xffd23f, 0xff5a7a,
  ];
  for (let k = 0; k < 7; k++) {
    const a = k * 2.4;
    const r = 0.1 + (k % 4) * 0.09;
    const x = Math.cos(a) * r * w;
    const z = Math.sin(a) * r * d;
    const hh = 0.55 + (k % 3) * 0.15;
    f.cyl(x, 0, z, w * 0.02, w * 0.015, h * hh, 4, C.leaf);
    if (f.lod === 0) {
      // five petals round a yellow eye
      for (let i = 0; i < 5; i++) {
        const b = (i / 5) * Math.PI * 2 + k;
        f.ball(
          x + Math.cos(b) * w * 0.045,
          h * hh,
          z + Math.sin(b) * w * 0.045,
          w * 0.036,
          h * 0.07,
          w * 0.036,
          cols[k],
          { seg: 5, rings: 2, hard: true },
        );
      }
      f.ball(x, h * (hh + 0.05), z, w * 0.028, h * 0.08, w * 0.028, 0xffb52e, {
        seg: 5,
        rings: 2,
        hard: true,
      });
    } else
      f.ball(x, h * hh, z, w * 0.07, h * 0.16, w * 0.07, cols[k], {
        seg: 6,
        rings: 4,
      });
  }
  // a low cushion of leaves in a few clumps, so the rim is not a neat plate
  f.ball(
    0,
    0,
    0,
    w * 0.38,
    h * 0.24,
    d * 0.38,
    C.leafDark,
    leafy(C.leafDark, { half: true, seg: 8, rings: 3, leaves: 0 }),
  );
  for (let k = 0; k < (f.lod === 0 ? 7 : 0); k++) {
    const a = k * 0.9 + 0.3;
    const r = 0.12 + (k % 3) * 0.02;
    f.ball(
      Math.cos(a) * w * 0.34,
      0,
      Math.sin(a) * d * 0.34,
      w * r,
      h * 0.2,
      d * r,
      k % 2 ? C.leaf : C.leafDark,
      leafy(k % 2 ? C.leaf : C.leafDark, {
        half: true,
        seg: 6,
        rings: 3,
        leaves: 0,
      }),
    );
  }
});
B.berry_bush = fit((f, _v, w, d, h) => {
  blob(
    f,
    0,
    0,
    0,
    w,
    h * 0.75,
    d,
    C.leafDark,
    leafy(C.leafDark, {
      leaves: 0.05,
      jitter: 0.06,
      seed: 6,
      seg: 8,
      rings: 5,
    }),
  );
  blob(
    f,
    w * 0.12,
    h * 0.3,
    -w * 0.08,
    w * 0.62,
    h * 0.7,
    d * 0.62,
    C.leaf,
    leafy(C.leaf, { leaves: 0.05, jitter: 0.06, seed: 7, seg: 8, rings: 5 }),
  );
  for (const [x, y, z] of [
    [0.38, 0.5, 0.2],
    [-0.35, 0.45, 0.25],
    [0.1, 0.8, 0.3],
    [-0.2, 0.7, -0.3],
    [0.34, 0.6, -0.34],
    [-0.46, 0.34, -0.12],
  ] as const)
    f.ball(x * w, y * h, z * d, w * 0.06, w * 0.06, w * 0.06, 0xd94a3a, {
      paint: true,
      seg: 6,
      rings: 3,
    });
});
B.jungle_plant = fit((f, _v, w, d, h) => {
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    f.xf(
      0,
      h * 0.05,
      0,
      () =>
        f.ball(
          w * 0.28,
          h * (0.25 + (k % 2) * 0.1),
          0,
          w * 0.3,
          h * 0.07,
          d * 0.14,
          k % 2 ? C.leaf : C.leafDark,
          { seg: 8, rings: 4 },
        ),
      -a,
      0,
      0.5 + (k % 3) * 0.12,
    );
  }
  f.cyl(0, 0, 0, w * 0.05, w * 0.04, h * 0.3, 5, C.leafDark);
});
B.bamboo_grove = fit((f, _v, w, d, h) => {
  const stalks: [number, number, number][] = [
    [0, 0, 1],
    [0.25, 0.1, 0.85],
    [-0.22, 0.15, 0.95],
    [0.1, -0.25, 0.8],
    [-0.2, -0.22, 0.9],
    [0.32, -0.2, 0.7],
    [-0.35, 0.0, 0.75],
  ];
  for (const [x, z, hh] of stalks) {
    f.cyl(x * w, 0, z * d, w * 0.035, w * 0.03, h * hh, 6, 0x8ab84a);
    f.cyl(
      x * w,
      h * hh * 0.5,
      z * d,
      w * 0.042,
      w * 0.042,
      h * 0.012,
      6,
      0x6a9a3a,
    );
  }
  blob(
    f,
    0,
    h * 0.78,
    0,
    w * 0.5,
    h * 0.22,
    d * 0.5,
    C.leaf,
    leafy(C.leaf, { jitter: 0.08, seed: 9, seg: 8, rings: 5 }),
  );
});

// ------------------------------------------------------------------------------------------ logs, stumps, rocks
B.log = fit((f, _v, w, _d, h) => {
  f.cyl(0, h * 0.5, 0, h * 0.5, h * 0.5, w, 7, C.woodDark, {
    axis: 'x',
    surf: 'wood',
  });
  for (const sx of [-1, 1])
    f.cyl(
      sx * (w / 2 + h * 0.03),
      h * 0.5,
      0,
      h * 0.4,
      h * 0.4,
      h * 0.06,
      7,
      0xd9b27a,
      { axis: 'x' },
    );
});
B.fallen_log = fit((f, _v, w, _d, h) => {
  f.cyl(0, h * 0.5, 0, h * 0.5, h * 0.5, w, 7, C.woodDark, {
    axis: 'x',
    surf: 'wood',
  });
  for (const sx of [-1, 1])
    f.cyl(
      sx * (w / 2 + h * 0.03),
      h * 0.5,
      0,
      h * 0.4,
      h * 0.4,
      h * 0.06,
      7,
      0xd9b27a,
      { axis: 'x' },
    );
  f.ball(w * 0.1, h * 0.95, 0, w * 0.18, h * 0.12, h * 0.3, 0x5a9a3a, {
    half: true,
    seg: 8,
    rings: 4,
  });
  f.cyl(
    -w * 0.2,
    h * 0.5,
    h * 0.55,
    h * 0.12,
    h * 0.09,
    h * 0.5,
    5,
    C.woodDark,
    { axis: 'z' },
  );
});
B.tree_stump = fit((f, _v, w, _d, h) => {
  f.cyl(0, 0, 0, w * 0.48, w * 0.4, h, 8, C.woodDark);
  f.cyl(0, h * 0.99, 0, w * 0.34, w * 0.34, h * 0.02, 8, 0xd9b27a);
  for (const a of [0.3, 2.3, 4.2])
    f.ball(
      Math.cos(a) * w * 0.42,
      h * 0.1,
      Math.sin(a) * w * 0.42,
      w * 0.12,
      h * 0.14,
      w * 0.1,
      C.woodDark,
      { seg: 6, rings: 3 },
    );
});
const rock = (
  parts: [number, number, number, number, number, number, number][],
  tint = 0,
): Builder =>
  fit((f) => {
    parts.forEach(([x, y, z, rw, rh, rd, k], i) =>
      f.ball(x, y, z, rw, rh, rd, k ? ROCK_DARK : ROCK + tint, {
        top: k ? ROCK : ROCK_LIGHT,
        jitter: 0.12,
        seed: 10 + i,
        half: false,
        seg: 8,
        rings: 5,
      }),
    );
  });
B.boulder_small = rock([
  [0, 0.34, 0, 0.5, 0.36, 0.45, 0],
  [0.4, 0.15, 0.2, 0.2, 0.16, 0.2, 1],
]);
B.boulder = rock([
  [0, 0.5, 0, 0.7, 0.5, 0.6, 0],
  [-0.45, 0.2, 0.3, 0.3, 0.22, 0.28, 1],
  [0.5, 0.25, -0.3, 0.3, 0.25, 0.3, 0],
]);
B.boulder_big = rock([
  [0, 0.7, 0, 0.95, 0.7, 0.8, 0],
  [0.6, 0.4, 0.35, 0.5, 0.4, 0.45, 1],
  [-0.7, 0.3, -0.3, 0.4, 0.3, 0.4, 0],
]);
B.boulder_huge = rock([
  [0, 1.9, 0, 3, 2.0, 2.5, 0],
  [2, 1.0, 1.2, 1.5, 1.0, 1.4, 1],
  [-2.1, 0.9, -1, 1.4, 0.9, 1.3, 0],
  [0.6, 3.4, -0.3, 1.5, 1.0, 1.3, 1],
]);
B.boulder_pile = rock([
  [-0.7, 0.7, 0, 1.0, 0.7, 0.9, 0],
  [0.9, 0.6, 0.4, 0.9, 0.6, 0.8, 1],
  [0.1, 1.2, -0.2, 0.9, 0.6, 0.8, 0],
  [0.3, 0.4, -1.0, 0.7, 0.4, 0.6, 1],
]);
B.rock_arch = fit((f, _v, w, d, h) => {
  for (const [sx, k] of [
    [-1, 0],
    [1, 1],
  ] as const) {
    blob(
      f,
      sx * w * 0.36,
      0,
      0,
      w * 0.3,
      h * 0.55,
      d * 0.9,
      k ? ROCK_DARK : ROCK,
      { jitter: 0.1, seed: 20 + k, seg: 8, rings: 5 },
    );
    blob(
      f,
      sx * w * 0.32,
      h * 0.4,
      0,
      w * 0.26,
      h * 0.4,
      d * 0.8,
      k ? ROCK : ROCK_DARK,
      { jitter: 0.1, seed: 22 + k, seg: 8, rings: 5 },
    );
  }
  blob(f, 0, h * 0.62, 0, w * 0.9, h * 0.38, d * 0.7, ROCK, {
    jitter: 0.08,
    seed: 24,
    seg: 10,
    rings: 5,
  });
});

// ------------------------------------------------------------------------------------------ big trees
B.oak = fit((f, v, w, _d, h) => {
  trunk(f, w * 0.14, h * 0.5, C.woodDark, 0.75);
  f.box(w * 0.1, h * 0.28, 0, w * 0.2, h * 0.04, w * 0.05, C.woodDark);
  crown(
    f,
    w,
    h * 0.34,
    h * 0.66,
    v ? 0x8ab84a : C.leafDark,
    v ? 0xb0c84a : C.leaf,
    30 + v,
  );
});
B.acacia = fit((f, _v, w, _d, h) => {
  trunk(f, w * 0.1, h * 0.7, 0x7a5a3a, 0.7);
  f.box(w * 0.14, h * 0.5, 0, w * 0.3, h * 0.04, w * 0.05, 0x7a5a3a);
  blob(
    f,
    0,
    h * 0.64,
    0,
    w,
    h * 0.22,
    w,
    0x8aa84a,
    leafy(0x8aa84a, { leaves: 0.1, jitter: 0.06, seed: 40, seg: 10, rings: 5 }),
  );
  blob(
    f,
    w * 0.18,
    h * 0.8,
    w * 0.1,
    w * 0.62,
    h * 0.2,
    w * 0.62,
    0x9ab85a,
    leafy(0x9ab85a, { leaves: 0.1, jitter: 0.06, seed: 41, seg: 8, rings: 5 }),
  );
});
B.baobab = fit((f, _v, w, _d, h) => {
  f.cyl(0, 0, 0, w * 0.34, w * 0.2, h * 0.7, 8, 0x9a8a7a);
  f.cyl(0, 0, 0, w * 0.39, w * 0.3, h * 0.12, 8, 0x8a7a6a);
  for (const a of [0.4, 2.2, 3.9, 5.3])
    f.xf(
      Math.cos(a) * w * 0.12,
      h * 0.62,
      Math.sin(a) * w * 0.12,
      () => f.box(0, 0, 0, w * 0.07, h * 0.25, w * 0.07, 0x8a7a6a),
      0,
      Math.sin(a) * 0.5,
      -Math.cos(a) * 0.5,
    );
  blob(
    f,
    0,
    h * 0.78,
    0,
    w * 0.9,
    h * 0.22,
    w * 0.9,
    0x6a9a3a,
    leafy(0x6a9a3a, { jitter: 0.08, seed: 50, seg: 10, rings: 5 }),
  );
  blob(
    f,
    w * 0.3,
    h * 0.7,
    w * 0.1,
    w * 0.4,
    h * 0.14,
    w * 0.4,
    0x7aaa4a,
    leafy(0x7aaa4a, { jitter: 0.08, seed: 51, seg: 8, rings: 5 }),
  );
});
B.jungle_tree = fit((f, _v, w, _d, h) => {
  f.cyl(0, 0, 0, w * 0.1, w * 0.06, h * 0.7, 7, 0x6a4a2a);
  for (const a of [0, 2.1, 4.2])
    f.xf(
      Math.cos(a) * w * 0.06,
      0,
      Math.sin(a) * w * 0.06,
      () =>
        f.box(0, 0, 0, w * 0.3, h * 0.2, w * 0.03, 0x6a4a2a, { taper: 0.2 }),
      -a,
    );
  blob(
    f,
    0,
    h * 0.5,
    0,
    w,
    h * 0.35,
    w,
    0x2f7a3a,
    leafy(0x2f7a3a, { jitter: 0.06, seed: 60, seg: 10, rings: 6 }),
  );
  blob(
    f,
    w * 0.12,
    h * 0.68,
    w * 0.1,
    w * 0.7,
    h * 0.3,
    w * 0.7,
    0x3c8a3e,
    leafy(0x3c8a3e, { jitter: 0.06, seed: 61, seg: 8, rings: 5 }),
  );
  blob(
    f,
    -w * 0.15,
    h * 0.62,
    -w * 0.15,
    w * 0.55,
    h * 0.26,
    w * 0.55,
    0x2f7a3a,
    leafy(0x2f7a3a, { jitter: 0.06, seed: 62, seg: 8, rings: 5 }),
  );
});
B.redwood = fit((f, _v, w, _d, h) => {
  if (f.lod === 0) {
    f.lathe(
      0,
      0,
      0,
      [
        [w * 0.5, 0],
        [w * 0.4, h * 0.02],
        [w * 0.34, h * 0.07],
        [w * 0.29, h * 0.3],
        [w * 0.1, h * 0.85],
      ],
      0x8a4a2a,
      { seg: 11, surf: 'wood' },
    );
    // root buttresses and the deep furrows of old bark
    for (let k = 0; k < 7; k++) {
      const a = k * 0.9;
      const [x, z] = [Math.cos(a), Math.sin(a)];
      if (k % 2 === 0)
        f.capsule(
          [x * w * 0.42, 0, z * w * 0.42],
          [x * w * 0.31, h * 0.085, z * w * 0.31],
          w * 0.065,
          0x7a3f24,
          { seg: 5, caps: false },
        );
      f.capsule(
        [x * w * 0.325, h * 0.09, z * w * 0.325],
        [x * w * 0.27, h * 0.33, z * w * 0.27],
        w * 0.028,
        k % 2 ? 0x6d3820 : 0xa15c38,
        { seg: 3, caps: false },
      );
    }
  } else f.cyl(0, 0, 0, w * 0.42, w * 0.12, h * 0.85, 8, 0x8a4a2a);
  const tiers: [number, number, number][] = [
    [0.9, 0.2, 0.3],
    [0.72, 0.22, 0.5],
    [0.52, 0.2, 0.68],
    [0.32, 0.18, 0.84],
  ];
  tiers.forEach(([rw, th, y], i) =>
    blob(
      f,
      0,
      h * y * 0.9,
      0,
      w * rw * 1.3,
      h * th * 0.9,
      w * rw * 1.3,
      i % 2 ? 0x2f6a3a : 0x3a7a42,
      leafy(0x3a7a42, {
        leaves: 0.08,
        jitter: 0.06,
        seed: 70 + i,
        seg: 8,
        rings: 5,
      }),
    ),
  );
});

// ------------------------------------------------------------------------------------------ water things
B.beaver_dam = fit((f, _v, w, d, h) => {
  const logs: [number, number, number][] = [
    [0, 0.25, 0.0],
    [0, 0.25, 0.34],
    [0, 0.25, -0.34],
    [0.02, 0.62, 0.17],
    [-0.02, 0.62, -0.17],
    [0, 0.95, 0.0],
  ];
  logs.forEach(([x, y, z], i) =>
    f.cyl(
      x * w,
      y * h,
      z * d,
      h * 0.2,
      h * 0.2,
      w * (0.96 - (i > 2 ? 0.1 : 0)),
      6,
      i % 2 ? C.woodDark : C.wood,
      { axis: 'x' },
    ),
  );
  f.ball(0, h * 0.7, 0, w * 0.3, h * 0.3, d * 0.3, 0x6a5a3a, {
    half: true,
    jitter: 0.1,
    seed: 80,
    seg: 8,
    rings: 4,
  });
});
B.log_bridge = fit((f, _v, w, d, h) => {
  for (const sz of [-1, 1])
    f.cyl(0, h * 0.2, sz * d * 0.34, h * 0.18, h * 0.18, w, 6, C.woodDark, {
      axis: 'x',
    });
  for (let k = 0; k < 10; k++)
    f.box(
      -w * 0.45 + k * w * 0.1,
      h * 0.3,
      0,
      w * 0.085,
      h * 0.2,
      d * 0.9,
      k % 2 ? C.wood : 0xb8844f,
    );
});

export const NATURE_BUILDERS: Record<string, Builder> = {
  ...B,
  ...MOUND_BUILDERS,
};
