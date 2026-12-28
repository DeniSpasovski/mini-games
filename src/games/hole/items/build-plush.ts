import type { Builder } from './build-small';
import type { Mesher, Vec3 } from './kit';
import { T, decal, ell, shade, stitches, tube, type Blob } from './kit-toy';

/**
 * One parametric plush rig drives every plush family and size (TOY-STORE.md D9).
 * A plush sits and faces +Z (the whale faces +X). It is designed by proportion in
 * a unit space and stretched to the catalog size (`Mesher.fitted`). `q` (0..3,
 * by item size) sets how many facets the round parts get.
 */

/** Facets for the main masses / the small parts, per size class. */
const MAIN = [
  { seg: 10, rings: 6 },
  { seg: 10, rings: 6 },
  { seg: 11, rings: 7 },
  { seg: 13, rings: 8 },
];
const PART = [
  { seg: 7, rings: 4 },
  { seg: 7, rings: 4 },
  { seg: 8, rings: 4 },
  { seg: 8, rings: 5 },
];

interface Kit {
  m: Mesher;
  q: number;
  main: { seg: number; rings: number };
  part: { seg: number; rings: number };
  /** A fixed ribbon colour; without one the ribbon takes the instance paint. */
  ribbon?: number;
}

const kit = (m: Mesher, q: number): Kit => ({
  m,
  q,
  main: MAIN[q],
  part: PART[q],
});

type EarStyle = 'round' | 'long' | 'point' | 'floppy' | 'fan' | 'none';

interface Spec {
  body: number;
  head?: number;
  belly?: number;
  limbs?: number;
  ear: number;
  earIn?: number;
  earStyle: EarStyle;
  muzzle?: number;
  nose?: number;
  /** Foot / paw pads. */
  pad: number;
  /** Dark eye patches. */
  patch?: number;
  /** One arm raised. */
  wave?: boolean;
  /** The family draws its own eyes. */
  ownEyes?: boolean;
  /** Stitch thread colour. */
  thread?: number;
  extra?: (k: Kit, head: Blob, body: Blob) => void;
}

/** Glossy bead eye with a white glint, looking along `dir` from a head blob. */
function eye(k: Kit, head: Blob, dir: Vec3, r: number, ring?: number): void {
  const { m } = k;
  const l = Math.hypot(...dir);
  const p = dir.map(
    (v, i) => head.c[i] + (v / l) * head.r[i] * (ring ? 1.035 : 1.0),
  ) as Vec3;
  if (m.lod === 1) {
    decal(m, head, dir, r * 6, r * 6.5, T.black, 0.09, 6, true);
    return;
  }
  if (ring !== undefined)
    decal(m, head, dir, r * 3.3, r * 3.5, ring, 0.028, 10);
  m.ball(p[0], p[1], p[2], r, r * 1.08, r * 0.8, T.black, {
    mat: 'plastic',
    seg: 8,
    rings: 4,
  });
  {
    const bead: Blob = {
      c: p,
      r: [r, r * 1.08, r * 0.8],
      taper: 0,
      rot: [0, 0, 0],
    };
    decal(m, bead, [0.45, 0.6, 0.75], 0.34, 0.34, T.white, 0.09, 6);
  }
}

/** Painted ribbon bow with two tails, in the instance colour. */
function bow(k: Kit, x: number, y: number, z: number, s: number): void {
  const { m, part } = k;
  const tint = k.ribbon ?? T.panda;
  const o = { paint: k.ribbon === undefined, seg: part.seg, rings: 4 };
  for (const sx of [-1, 1]) {
    ell(
      m,
      x + sx * 0.085 * s,
      y,
      z - 0.01 * s,
      0.085 * s,
      0.055 * s,
      0.035 * s,
      T.panda,
      {
        ...o,
        rz: sx * 0.3,
        ry: sx * 0.35,
      },
    );
    if (m.lod === 0)
      ell(
        m,
        x + sx * 0.05 * s,
        y - 0.075 * s,
        z,
        0.028 * s,
        0.07 * s,
        0.022 * s,
        T.panda,
        {
          ...o,
          rz: sx * 0.5,
        },
      );
  }
  ell(m, x, y, z + 0.012 * s, 0.035 * s, 0.038 * s, 0.035 * s, tint, o);
}

/** Pointed ear (kitten, unicorn, giraffe) standing at (x, y, z), leaning out by `lean`. */
function pointEar(
  k: Kit,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  lean: number,
  color: number,
  inner?: number,
): void {
  const { m, part } = k;
  m.xf(
    x,
    y,
    z,
    () => {
      const cone = (s: number, c: number, dz: number): void =>
        m.loft(
          [
            { at: 0, w: w * s, h: w * 0.55 * s, y: dz },
            { at: h * 0.5 * s, w: w * 0.72 * s, h: w * 0.4 * s, y: dz },
            { at: h * 0.86 * s, w: w * 0.3 * s, h: w * 0.2 * s, y: dz },
            { at: h * s, w: 0, h: 0, y: dz },
          ],
          c,
          { axis: 'y', seg: part.seg, caps: false },
        );
      cone(1, color, 0);
      if (inner !== undefined && m.lod === 0) cone(0.66, inner, w * 0.19);
    },
    0,
    0,
    lean,
  );
}

/** The sitting body shared by most families. Returns the head and body blobs (head turned back a little). */
function sitter(k: Kit, s: Spec): void {
  const { m, q, main, part } = k;
  const limbs = s.limbs ?? s.body;
  const thread = s.thread ?? shade(s.body, 0.72);

  const body = ell(m, 0, 0.27, -0.03, 0.25, 0.27, 0.22, s.body, {
    ...main,
    taper: 0.22,
  });
  if (s.belly !== undefined)
    decal(m, body, [0, -0.08, 1], 0.68, 0.78, s.belly, 0.016, 14);
  stitches(m, body, [0, 0.8, -0.6], [0, -0.6, -0.8], 7, thread);

  for (const sx of [-1, 1]) {
    // legs stick out in front, soles towards the viewer
    const leg = ell(m, sx * 0.19, 0.098, 0.19, 0.108, 0.098, 0.2, limbs, {
      ...part,
      ry: sx * 0.38,
    });
    decal(m, leg, [0, 0.12, 1], 0.66, 0.66, s.pad, 0.02, 10);
    if (q > 0 && m.lod === 0)
      for (const t of [-0.45, 0, 0.45])
        decal(m, leg, [t, 0.9, 0.85], 0.13, 0.13, s.pad, 0.026, 6);
    // arms rest on the legs; a waving one goes up
    const up = s.wave && sx === 1;
    const arm = up
      ? ell(m, 0.31, 0.45, 0.04, 0.085, 0.17, 0.085, limbs, {
          ...part,
          rz: -0.95,
        })
      : ell(m, sx * 0.235, 0.31, 0.09, 0.087, 0.175, 0.09, limbs, {
          ...part,
          rz: sx * 0.42,
          rx: -0.62,
        });
    if (up) decal(m, arm, [0, 0.75, 0.66], 0.55, 0.45, s.pad, 0.025, 10);
  }

  m.xf(
    0,
    0.475,
    0,
    () => {
      const head = ell(
        m,
        0,
        0.205,
        0.025,
        0.31,
        0.252,
        0.268,
        s.head ?? s.body,
        {
          ...main,
        },
      );
      stitches(m, head, [0, 0.72, 0.7], [0, -0.1, -1], 9, thread);
      if (s.patch !== undefined)
        for (const sx of [-1, 1])
          decal(
            m,
            head,
            [sx * 0.46, 0.14, 0.88],
            0.27,
            0.34,
            s.patch,
            0.018,
            12,
          );

      for (const sx of [-1, 1]) {
        if (s.earStyle === 'round') {
          const ear = ell(
            m,
            sx * 0.235,
            0.41,
            -0.01,
            0.108,
            0.108,
            0.058,
            s.ear,
            {
              ...part,
              rz: -sx * 0.55,
              rx: -0.2,
            },
          );
          if (s.earIn !== undefined)
            decal(m, ear, [0, 0.05, 1], 0.62, 0.62, s.earIn, 0.04, 10);
        } else if (s.earStyle === 'long') {
          const lean = sx > 0 ? -0.2 : 0.36;
          const ear = ell(
            m,
            sx * 0.125 - Math.sin(lean) * 0.21,
            0.4 + Math.cos(lean) * 0.21,
            -0.04,
            0.078,
            0.25,
            0.048,
            s.ear,
            { ...part, rz: lean },
          );
          if (s.earIn !== undefined)
            decal(m, ear, [0, 0, 1], 0.55, 1.05, s.earIn, 0.05, 12);
        } else if (s.earStyle === 'point') {
          pointEar(k, sx * 0.19, 0.38, 0, 0.2, 0.19, -sx * 0.4, s.ear, s.earIn);
        } else if (s.earStyle === 'floppy') {
          ell(m, sx * 0.31, 0.21, 0.0, 0.072, 0.19, 0.115, s.ear, {
            ...part,
            rz: sx * 0.42,
          });
        } else if (s.earStyle === 'fan') {
          const ear = ell(m, sx * 0.4, 0.22, -0.03, 0.2, 0.225, 0.048, s.ear, {
            ...main,
            ry: sx * 0.28,
            rx: -0.3,
          });
          if (s.earIn !== undefined)
            decal(m, ear, [sx * 0.08, 0, 1], 0.72, 0.72, s.earIn, 0.06, 14);
        }
      }

      if (s.muzzle !== undefined) {
        const muzzle = ell(m, 0, 0.125, 0.262, 0.13, 0.092, 0.088, s.muzzle, {
          ...part,
        });
        if (s.nose !== undefined && m.lod === 0)
          m.ball(0, 0.175, 0.345, 0.05, 0.034, 0.032, s.nose, {
            mat: 'plastic',
            seg: 8,
            rings: 4,
          });
        // embroidered mouth
        stitches(m, muzzle, [0, 0.2, 1], [0, -0.3, 1], 1, T.cocoa, 0.11);
        for (const sx of [-1, 1])
          stitches(
            m,
            muzzle,
            [0, -0.3, 1],
            [sx * 0.55, -0.12, 0.85],
            1,
            T.cocoa,
            0.09,
          );
      }
      for (const sx of s.ownEyes ? [] : [-1, 1])
        eye(
          k,
          head,
          [sx * 0.42, 0.18, 0.89],
          0.045,
          s.patch !== undefined ? T.white : undefined,
        );
      s.extra?.(k, head, body);
    },
    0,
    -0.28,
  );
}

// ---------------------------------------------------------------- families
function whiskers(k: Kit, color: number): void {
  if (k.m.lod !== 0) return;
  for (const sx of [-1, 1])
    for (const dy of [-0.03, 0.02])
      tube(
        k.m,
        [
          [sx * 0.09, 0.13 + dy, 0.335],
          [sx * 0.3, 0.13 + dy * 2.6, 0.31],
        ],
        [0.006, 0.003],
        color,
        3,
      );
}

/** Facets of the many little tufts (manes). */
const TUFT = { seg: 8, rings: 5 };

const RAINBOW = [T.red, T.orange, T.yellow, T.green, T.blue, T.purple];

const SITTERS: Record<string, Spec> = {
  panda: {
    body: T.panda,
    limbs: T.black,
    ear: T.black,
    earStyle: 'round',
    muzzle: T.white,
    nose: T.black,
    pad: 0x565b62,
    patch: T.black,
    extra: (k) => {
      const { m, main } = k;
      // the black shoulder saddle and a white bobble tail
      m.xf(
        0,
        -0.475,
        0,
        () => {
          ell(m, 0, 0.42, -0.04, 0.215, 0.105, 0.19, T.black, main);
          ell(m, 0, 0.13, -0.26, 0.09, 0.085, 0.085, T.panda, k.part);
        },
        0,
        0,
      );
    },
  },
  brown_bear: {
    body: T.brown,
    belly: T.tan,
    ear: T.brown,
    earIn: T.tan,
    earStyle: 'round',
    muzzle: T.tan,
    nose: 0x3a2618,
    pad: T.tan,
    extra: (k) => {
      ell(k.m, 0, -0.33, -0.27, 0.085, 0.085, 0.08, T.brown, k.part);
    },
  },
  gray_rabbit: {
    body: T.gray,
    belly: T.panda,
    ear: T.gray,
    earIn: T.rose,
    earStyle: 'long',
    muzzle: T.panda,
    nose: T.hotPink,
    pad: T.rose,
    thread: T.grayDark,
    extra: (k) => {
      const { m } = k;
      for (const sx of m.lod === 0 ? [-1, 1] : [])
        m.box(sx * 0.023, 0.028, 0.325, 0.042, 0.05, 0.016, T.white, {
          hard: true,
        });
      whiskers(k, T.white);
      ell(m, 0, -0.31, -0.28, 0.115, 0.11, 0.105, T.white, k.part);
    },
  },
  elephant: {
    body: 0x93aed6,
    belly: 0xcbdbf2,
    ear: 0x93aed6,
    earIn: 0xf4b6c0,
    earStyle: 'fan',
    pad: 0xf4b6c0,
    extra: (k) => {
      const { m, q } = k;
      const c = 0x93aed6;
      const path: Vec3[] = [
        [0, 0.17, 0.22],
        [0, 0.1, 0.33],
        [0, -0.01, 0.39],
        [0, -0.11, 0.43],
        [0, -0.17, 0.5],
        [0, -0.15, 0.58],
        [0, -0.08, 0.6],
      ];
      tube(m, path, [0.11, 0.09, 0.075, 0.064, 0.056, 0.049, 0.045], c, 8 + q);
      ell(m, 0, -0.078, 0.6, 0.054, 0.034, 0.054, 0xf4b6c0, k.part);
      for (const sx of [-1, 1])
        tube(
          m,
          [
            [sx * 0.09, 0.11, 0.24],
            [sx * 0.13, 0.03, 0.34],
            [sx * 0.13, 0.06, 0.42],
          ],
          [0.035, 0.027, 0],
          T.white,
          6,
        );
      // hair tuft
      for (const sx of [-1, 0, 1])
        ell(m, sx * 0.035, 0.455, 0.05, 0.022, 0.05, 0.022, 0x6f89b5, {
          seg: 6,
          rings: 4,
          rz: -sx * 0.6,
        });
    },
  },
  unicorn: {
    body: T.panda,
    belly: 0xffd9ec,
    ear: T.panda,
    earIn: 0xffa8d2,
    earStyle: 'point',
    muzzle: 0xffd0e6,
    pad: T.gold,
    wave: true,
    thread: 0xc9b8d8,
    extra: (k) => {
      const { m, q, part } = k;
      for (const sx of m.lod === 0 ? [-1, 1] : [])
        m.ball(sx * 0.05, 0.14, 0.34, 0.017, 0.022, 0.014, T.hotPink, {
          seg: 6,
          rings: 3,
        });
      // twisted golden horn
      m.xf(
        0,
        0.43,
        0.12,
        () =>
          m.lathe(
            0,
            0,
            0,
            [
              [0.066, 0],
              [0.046, 0.065],
              [0.056, 0.075],
              [0.033, 0.14],
              [0.042, 0.15],
              [0.018, 0.215],
              [0, 0.29],
            ],
            T.gold,
            { seg: 8, mat: 'metal' },
          ),
        0,
        0.32,
      );
      // rainbow mane: forelock, crest and locks down one side
      const locks: [number, number, number, number][] = [
        [0.085, 0.44, 0.2, 0.085],
        [-0.07, 0.48, 0.07, 0.115],
        [-0.1, 0.48, -0.09, 0.125],
        [-0.17, 0.39, -0.19, 0.13],
        [-0.24, 0.25, -0.18, 0.12],
        [-0.27, 0.1, -0.12, 0.105],
      ];
      locks.forEach(([x, y, z, r], i) => {
        if (m.lod === 0 || i === 1 || i === 4)
          ell(m, x, y, z, r, r * 0.82, r, RAINBOW[i], TUFT);
      });
      RAINBOW.slice(0, m.lod === 0 ? 4 : 1).forEach((c, i) => {
        const a = (i - 1.5) * 0.09;
        tube(
          m,
          [
            [a * 0.4, -0.33, -0.21],
            [a * 1.4, -0.26, -0.33],
            [a * 2.2, -0.34, -0.4],
            [a * 2.4, -0.44, -0.37],
          ],
          [0.04, 0.05, 0.045, 0],
          c,
          5,
        );
      });
    },
  },
  dino: {
    body: T.green,
    belly: 0xf1e58e,
    ear: T.green,
    earStyle: 'none',
    ownEyes: true,
    pad: 0xf1e58e,
    thread: T.darkGreen,
    extra: (k, head) => {
      const { m, q, main, part } = k;
      const snout = ell(m, 0, 0.13, 0.27, 0.2, 0.125, 0.18, T.green, main);
      for (const sx of [-1, 1]) {
        decal(
          m,
          snout,
          [sx * 0.3, 0.75, 0.7],
          0.11,
          0.09,
          T.darkGreen,
          0.02,
          6,
        );
        // smile with two felt teeth
        stitches(
          m,
          snout,
          [0, -0.2, 1],
          [sx, -0.1, 0.45],
          1,
          T.darkGreen,
          0.07,
        );
        m.xf(sx * 0.085, 0.095, 0.425, () =>
          m.lathe(
            0,
            -0.055,
            0,
            [
              [0.028, 0.05],
              [0, 0],
            ],
            T.white,
            { seg: 6 },
          ),
        );
        // high round eyes, seen well from above
        const lid = ell(
          m,
          sx * 0.15,
          0.39,
          0.15,
          0.092,
          0.1,
          0.085,
          T.white,
          part,
        );
        ell(m, sx * 0.152, 0.425, 0.105, 0.1, 0.085, 0.085, T.green, part);
        eye(k, lid, [sx * 0.05, 0.12, 1], 0.043);
        decal(m, head, [sx * 0.9, 0.55, -0.3], 0.2, 0.2, T.darkGreen, 0.02, 8);
        decal(
          m,
          head,
          [sx * 0.75, 0.2, -0.65],
          0.13,
          0.13,
          T.darkGreen,
          0.02,
          8,
        );
      }
      const plate = (y: number, z: number, s: number, pitch: number): void =>
        m.xf(
          0,
          y,
          z,
          () =>
            m.loft(
              [
                { at: 0, w: 0.07 * s, h: 0.13 * s },
                { at: 0.07 * s, w: 0.055 * s, h: 0.085 * s },
                { at: 0.135 * s, w: 0, h: 0 },
              ],
              T.orange,
              { axis: 'y', seg: 6 + (q > 1 ? 4 : 2), caps: false },
            ),
          0,
          pitch,
        );
      plate(0.435, 0.02, 0.9, 0.05);
      plate(0.4, -0.13, 1.1, -0.65);
      plate(0.26, -0.23, 1.15, -1.25);
      plate(0.07, -0.22, 1.0, -1.45);
      plate(-0.22, -0.225, 0.95, -1.1);
      // fat tail lying round to one side
      tube(
        m,
        [
          [0, -0.33, -0.19],
          [0.12, -0.38, -0.33],
          [0.29, -0.4, -0.33],
          [0.43, -0.42, -0.21],
          [0.47, -0.435, -0.04],
        ],
        [0.12, 0.1, 0.075, 0.048, 0],
        T.green,
        8 + q,
      );
    },
  },
  puppy: {
    body: 0xe8ad55,
    belly: T.panda,
    ear: 0x7a4a2c,
    earStyle: 'floppy',
    muzzle: T.panda,
    nose: T.black,
    pad: T.rose,
    wave: true,
    extra: (k, head) => {
      const { m } = k;
      decal(m, head, [0.45, 0.24, 0.86], 0.34, 0.4, 0x7a4a2c, 0.012, 12);
      // forehead blaze and lolling tongue
      decal(m, head, [-0.02, 0.5, 0.82], 0.13, 0.5, T.panda, 0.018, 12);
      ell(m, 0.02, 0.035, 0.31, 0.048, 0.04, 0.03, T.hotPink, {
        ...k.part,
        rx: -0.3,
      });
      tube(
        m,
        [
          [0.05, -0.33, -0.22],
          [0.2, -0.36, -0.3],
          [0.32, -0.28, -0.28],
          [0.36, -0.16, -0.25],
        ],
        [0.06, 0.055, 0.048, 0.035],
        0xe8ad55,
        7,
      );
      ell(m, 0.36, -0.15, -0.248, 0.042, 0.045, 0.042, T.panda, k.part);
    },
  },
  kitten: {
    body: 0xf59a35,
    belly: T.panda,
    ear: 0xf59a35,
    earIn: T.rose,
    earStyle: 'point',
    muzzle: T.panda,
    nose: T.hotPink,
    pad: T.rose,
    wave: true,
    extra: (k, head, body) => {
      const { m } = k;
      const stripe = 0xc4620f;
      for (const x of [-0.25, 0.25])
        decal(m, head, [x, 0.82, 0.52], 0.055, 0.3, stripe, 0.036, 8);
      for (const sx of [-1, 1])
        for (const y of [0.02, 0.28])
          decal(m, head, [sx, y, 0.1], 0.3, 0.05, stripe, 0.02, 8);
      whiskers(k, T.white);
      m.xf(0, -0.475, 0, () => {
        for (const y of [0.1, 0.45])
          decal(m, body, [0, y, -1], 0.6, 0.075, stripe, 0.02, 10);
      });
      const tail: Vec3[] = [
        [0.02, -0.37, -0.22],
        [0.2, -0.4, -0.3],
        [0.36, -0.34, -0.24],
        [0.42, -0.2, -0.18],
        [0.38, -0.08, -0.17],
      ];
      tube(m, tail, [0.055, 0.055, 0.055, 0.05, 0.045], 0xf59a35, 7);
      ell(m, 0.375, -0.068, -0.17, 0.05, 0.055, 0.05, T.panda, k.part);
    },
  },
  lion: {
    body: 0xf0bc55,
    belly: 0xffe6ad,
    ear: 0xf0bc55,
    earIn: 0xffe6ad,
    earStyle: 'none',
    muzzle: 0xffe6ad,
    nose: 0x8a4a22,
    pad: 0xffe6ad,
    extra: (k) => {
      const { m, part } = k;
      const mane = [0xc4641a, 0xa94f14];
      // a full ruff of tufts round the face
      const tufts = m.lod === 0 ? 11 : 7;
      const fat = m.lod === 0 ? 1.08 : 1.35;
      for (let i = 0; i < tufts; i++) {
        const a = (i / tufts) * Math.PI * 2 + 0.22;
        ell(
          m,
          Math.cos(a) * 0.315,
          0.205 + Math.sin(a) * 0.268,
          -0.01 - Math.max(0, Math.sin(a)) * 0.04,
          0.118 * fat,
          0.118 * fat,
          0.095,
          mane[i % 2],
          TUFT,
        );
      }
      if (m.lod === 0)
        ell(m, 0, 0.25, -0.11, 0.33, 0.28, 0.19, mane[1], k.main);
      for (const sx of [-1, 1]) {
        const ear = ell(
          m,
          sx * 0.265,
          0.47,
          0.03,
          0.09,
          0.09,
          0.055,
          0xf0bc55,
          {
            ...part,
            rz: -sx * 0.55,
          },
        );
        decal(m, ear, [0, 0.05, 1], 0.6, 0.6, 0xffe6ad, 0.04, 10);
      }
      whiskers(k, T.white);
      tube(
        m,
        [
          [0.05, -0.37, -0.22],
          [0.24, -0.41, -0.29],
          [0.4, -0.41, -0.17],
          [0.43, -0.34, -0.03],
        ],
        [0.045, 0.04, 0.036, 0.034],
        0xf0bc55,
        7,
      );
      ell(m, 0.43, -0.32, 0.01, 0.065, 0.065, 0.085, mane[0], part);
    },
  },
};

function penguin(k: Kit): void {
  const { m, q, main, part } = k;
  const black = 0x2b3350;
  const body = ell(m, 0, 0.43, -0.01, 0.31, 0.43, 0.28, black, {
    seg: main.seg + 2,
    rings: main.rings + 3,
    taper: 0.16,
  });
  decal(m, body, [0, -0.3, 1], 0.78, 0.86, T.panda, 0.014, 18);
  // white face: two round cheeks joined under a black widow's peak
  for (const sx of [-1, 1]) {
    decal(
      m,
      body,
      [sx * 0.3, 0.42, 0.85],
      0.33,
      0.34,
      T.panda,
      0.024 + sx * 0.005,
      12,
      true,
    );
    decal(m, body, [sx * 0.5, 0.25, 0.82], 0.13, 0.09, T.rose, 0.048, 8);
    eye(k, body, [sx * 0.31, 0.47, 0.85], 0.043);
    ell(m, sx * 0.34, 0.36, 0.0, 0.052, 0.21, 0.12, black, {
      ...part,
      rz: sx * 0.5,
    });
    ell(m, sx * 0.135, 0.038, 0.245, 0.11, 0.04, 0.15, T.orange, {
      ...part,
      ry: sx * 0.35,
    });
  }
  m.lathe(
    0,
    0.575,
    0.22,
    [
      [0.075, 0],
      [0.055, 0.07],
      [0, 0.15],
    ],
    T.orange,
    { axis: 'z', seg: 8 + q },
  );
  for (const sx of [-1, 0, 1])
    ell(m, sx * 0.035, 0.87, -0.02, 0.022, 0.055, 0.022, black, {
      seg: 6,
      rings: 4,
      rz: -sx * 0.6,
    });
  // knitted scarf
  const ring = Array.from({ length: 17 }, (_, i): Vec3 => {
    const a = (i / 16) * Math.PI * 2;
    return [
      Math.sin(a) * 0.285,
      0.45 - Math.cos(a) * 0.025,
      Math.cos(a) * 0.26 - 0.01,
    ];
  });
  tube(
    m,
    ring,
    ring.map(() => 0.045),
    T.panda,
    6 + (q > 1 ? 2 : 0),
    true,
  );
  ell(m, 0.14, 0.34, 0.27, 0.052, 0.13, 0.03, T.panda, {
    ...part,
    paint: true,
    rz: 0.25,
  });
}

function giraffe(k: Kit): void {
  const { m, q, main, part } = k;
  const coat = 0xf6bd3e;
  const spot = 0x9a5a24;
  const body = ell(m, 0, 0.3, -0.04, 0.215, 0.28, 0.18, coat, {
    ...main,
    taper: 0.2,
  });
  decal(m, body, [0, -0.1, 1], 0.6, 0.75, T.tan, 0.016, 14);
  for (const [x, y, z, r] of [
    [-0.85, 0.3, 0.45, 0.24],
    [0.9, 0.0, 0.4, 0.26],
    [0.7, 0.6, -0.4, 0.22],
    [-0.6, -0.1, -0.8, 0.28],
    [0.3, 0.2, -1, 0.3],
    [-0.4, 0.75, -0.6, 0.2],
  ])
    decal(m, body, [x, y, z], r, r, spot, 0.018, 8);
  for (const sx of [-1, 1]) {
    const leg = ell(m, sx * 0.17, 0.085, 0.15, 0.095, 0.085, 0.18, coat, {
      ...part,
      ry: sx * 0.42,
    });
    decal(m, leg, [0, 0, 1], 0.62, 0.62, spot, 0.025, 10);
    ell(m, sx * 0.11, 0.25, 0.14, 0.058, 0.2, 0.062, coat, {
      ...part,
      rx: -0.2,
    });
  }
  tube(
    m,
    [
      [0, 0.45, -0.03],
      [0, 0.75, 0.0],
      [0, 1.02, 0.025],
      [0, 1.28, 0.05],
    ],
    [0.12, 0.095, 0.088, 0.088],
    coat,
    9 + q * 2,
  );
  // spots up the neck and a brown mane down its back
  const neck: Blob = {
    c: [0, 0.85, 0.01],
    r: [0.094, 1.3, 0.094],
    taper: 0,
    rot: [0, 0, 0],
  };
  [
    [0.5, 0.0, 1],
    [-1, 0.07, 0.2],
    [0.9, 0.13, -0.2],
    [-0.6, 0.19, 0.8],
    [0.7, -0.09, 0.7],
    [-0.8, -0.14, -0.3],
  ].forEach(([x, y, z]) =>
    decal(m, neck, [x, y * 1.4, z], 0.5, 0.045, spot, 0.07, 8),
  );
  tube(
    m,
    [
      [0, 0.56, -0.13],
      [0, 0.95, -0.075],
      [0, 1.36, -0.07],
    ],
    [0.03, 0.038, 0.03],
    spot,
    6,
  );
  const head = ell(m, 0, 1.36, 0.08, 0.15, 0.135, 0.17, coat, main);
  const muzzle = ell(m, 0, 1.305, 0.235, 0.122, 0.09, 0.1, T.tan, part);
  for (const sx of [-1, 1]) {
    decal(m, muzzle, [sx * 0.4, 0.45, 0.8], 0.14, 0.14, spot, 0.025, 6);
    stitches(m, muzzle, [0, -0.35, 1], [sx * 0.7, -0.15, 0.7], 1, spot, 0.08);
    eye(k, head, [sx * 0.62, 0.27, 0.74], 0.036);
    // horns with knobs, ears out to the sides
    tube(
      m,
      [
        [sx * 0.06, 1.46, 0.03],
        [sx * 0.085, 1.59, 0.02],
      ],
      [0.026, 0.022],
      coat,
      6,
    );
    ell(m, sx * 0.087, 1.6, 0.02, 0.043, 0.04, 0.043, spot, part);
    const ear = ell(m, sx * 0.21, 1.42, 0.0, 0.1, 0.052, 0.035, coat, {
      ...part,
      rz: sx * 0.4,
    });
    decal(m, ear, [0, 0.1, 1], 0.65, 0.6, T.rose, 0.05, 8);
  }
  decal(m, head, [0, 0.95, 0.2], 0.32, 0.3, spot, 0.012, 10);
  tube(
    m,
    [
      [0, 0.18, -0.2],
      [0.06, 0.1, -0.31],
      [0.13, 0.06, -0.3],
    ],
    [0.025, 0.022, 0.02],
    coat,
    6,
  );
  ell(m, 0.15, 0.055, -0.29, 0.042, 0.042, 0.042, spot, part);
  bow(k, 0, 0.53, 0.14, 0.85);
}

function octopus(k: Kit): void {
  const { m, q, main, part } = k;
  const skin = 0x9d68e6;
  const pale = 0xd6b8ff;
  const head = ell(m, 0, 0.53, -0.02, 0.32, 0.37, 0.31, skin, {
    seg: main.seg + 2,
    rings: main.rings + 2,
  });
  // eight curling arms
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const turn = 0.19;
    const at = (r: number, y: number, t: number): Vec3 => [
      Math.cos(a + t) * r,
      y,
      Math.sin(a + t) * r,
    ];
    tube(
      m,
      [
        [c * 0.14, 0.3, s * 0.14],
        at(0.3, 0.13, 0),
        at(0.43, 0.075, turn * 0.4),
        at(0.52, 0.1, turn),
        at(0.52, 0.2, turn * 1.8),
      ],
      [0.12, 0.105, 0.075, 0.052, 0.038],
      skin,
      7 + q,
    );
    const tip = at(0.52, 0.2, turn * 1.8);
    ell(m, tip[0], tip[1], tip[2], 0.043, 0.043, 0.043, pale, part);
  }
  // pale speckles on the crown, big glossy eyes, stitched smile
  for (const [x, y, z, r] of [
    [-0.35, 0.9, -0.2, 0.17],
    [0.3, 0.85, -0.4, 0.12],
    [0.05, 0.7, -0.75, 0.15],
    [-0.65, 0.65, -0.4, 0.09],
  ])
    decal(m, head, [x, y, z], r, r, pale, 0.014, 10);
  for (const sx of [-1, 1]) {
    const white = ell(
      m,
      sx * 0.13,
      0.57,
      0.255,
      0.098,
      0.11,
      0.065,
      T.white,
      part,
    );
    eye(k, white, [0, 0.08, 1], 0.058);
    decal(m, head, [sx * 0.62, -0.1, 0.75], 0.13, 0.09, T.hotPink, 0.016, 8);
  }
  stitches(m, head, [-0.2, -0.16, 0.95], [0, -0.3, 0.95], 1, 0x4a2a80, 0.04);
  stitches(m, head, [0, -0.3, 0.95], [0.2, -0.16, 0.95], 1, 0x4a2a80, 0.04);
  // yellow bow on the crown
  for (const sx of [-1, 1])
    ell(m, -0.17 + sx * 0.09, 0.855, 0.09, 0.09, 0.055, 0.045, T.yellow, {
      ...part,
      rz: sx * 0.45 + 0.35,
    });
  ell(m, -0.17, 0.855, 0.1, 0.038, 0.042, 0.045, T.orange, part);
}

function whale(k: Kit): void {
  const { m, q, main, part } = k;
  const skin = 0x3f8fe0;
  const pale = 0xe4f1ff;
  const hull: [number, number, number, number][] = [
    // x, width (z), height, bottom
    [-0.62, 0.07, 0.09, 0.3],
    [-0.5, 0.17, 0.16, 0.24],
    [-0.33, 0.4, 0.34, 0.1],
    [-0.1, 0.6, 0.53, 0.015],
    [0.15, 0.68, 0.62, 0],
    [0.38, 0.65, 0.59, 0.005],
    [0.53, 0.5, 0.45, 0.05],
    [0.6, 0.3, 0.27, 0.13],
    [0.63, 0, 0, 0.26],
  ];
  const rows =
    m.lod === 0 ? hull : hull.filter((_, i) => i % 2 === 0 || i === 7);
  m.loft(
    rows.map(([at, w, h, y]) => ({ at, w, h, y })),
    skin,
    { axis: 'x', seg: main.seg + 4 },
  );
  // pale pleated belly bulging from the lower half
  m.loft(
    rows.slice(1).map(([at, w, h, y]) => ({
      at: at * 1.008,
      w: w * 1.035,
      h: h * 0.47,
      y: y * 0.97,
    })),
    pale,
    { axis: 'x', seg: main.seg + 2 },
  );
  const bulk: Blob = {
    c: [0.17, 0.31, 0],
    r: [0.5, 0.31, 0.338],
    taper: 0,
    rot: [0, 0, 0],
  };
  for (const [x, y, z, r] of [
    [-0.2, 1, 0.1, 0.16],
    [0.2, 1, -0.35, 0.1],
    [-0.55, 0.85, -0.2, 0.09],
  ])
    decal(m, bulk, [x, y, z], r * 0.8, r, 0x78b6f2, 0.022, 10);
  for (const sz of [-1, 1]) {
    const white = ell(
      m,
      0.43,
      0.37,
      sz * 0.292,
      0.066,
      0.075,
      0.04,
      T.white,
      part,
    );
    eye(k, white, [0.2, 0.05, sz], 0.042);
    decal(m, bulk, [0.72, -0.02, sz * 0.7], 0.11, 0.09, T.hotPink, 0.05, 8);
    stitches(
      m,
      bulk,
      [0.55, -0.08, sz * 0.83],
      [1, 0.06, sz * 0.22],
      3,
      0x1c3f73,
      0.03,
      0.05,
    );
    // flippers and tail flukes
    ell(m, 0.1, 0.11, sz * 0.38, 0.12, 0.038, 0.14, skin, {
      ...part,
      ry: -sz * 0.5,
      rx: sz * 0.35,
    });
    ell(m, -0.68, 0.62, sz * 0.14, 0.085, 0.036, 0.17, skin, {
      ...part,
      ry: -sz * 0.6,
      rx: -sz * 0.18,
    });
  }
  tube(
    m,
    [
      [-0.55, 0.3, 0],
      [-0.66, 0.42, 0],
      [-0.68, 0.6, 0],
    ],
    [0.08, 0.055, 0.035],
    skin,
    8,
  );
  // spout
  const spout = 0xa9dcff;
  tube(
    m,
    [
      [0.26, 0.58, 0],
      [0.26, 0.76, 0],
    ],
    [0.03, 0.02],
    spout,
    6,
  );
  for (let i = 0; i < (m.lod === 0 ? 5 : 3); i++) {
    const a = (i / 5) * Math.PI * 2 + q * 0.1;
    ell(
      m,
      0.26 + Math.cos(a) * 0.085,
      0.77,
      Math.sin(a) * 0.085,
      0.042,
      0.035,
      0.042,
      spout,
      {
        seg: 7,
        rings: 4,
      },
    );
  }
  ell(m, 0.26, 0.82, 0, 0.038, 0.045, 0.038, spout, part);
}

function sitting(k: Kit, family: string): void {
  const s = SITTERS[family];
  sitter(k, s);
  // the ribbon at the neck is the painted part, so every plush gets its own colour
  bow(k, 0, 0.455, family === 'lion' ? 0.3 : 0.235, 1.15);
}

const FAMILIES: Record<string, (k: Kit) => void> = {
  ...Object.fromEntries(
    Object.keys(SITTERS).map((f) => [f, (k: Kit) => sitting(k, f)]),
  ),
  penguin,
  giraffe,
  octopus,
  whale,
};

/** A plush of `family` filling w x d x h at the current transform; `q` = 0..3 facet class. */
export function plushToy(
  m: Mesher,
  family: string,
  w: number,
  d: number,
  h: number,
  q: number,
  ribbon?: number,
): void {
  const draw = FAMILIES[family];
  if (!draw) throw new Error(`no plush family ${family}`);
  const prev = m.defaultMat;
  m.defaultMat = 'plush';
  m.fitted(w, d, h, (mm) => draw({ ...kit(mm, q), ribbon }));
  m.defaultMat = prev;
}

/** Facet class of a plush by its catalog size. */
const facets = (w: number, d: number, h: number): number => {
  const size = Math.max(w, d, h / 4);
  return size < 1.6 ? 0 : size < 3.6 ? 1 : size < 7 ? 2 : 3;
};

/** plush_<family>_<size>: the family comes from the id. */
export function plushBuilder(family: string): Builder {
  if (!FAMILIES[family]) throw new Error(`no plush family ${family}`);
  return (m, _v, w, d, h) => plushToy(m, family, w, d, h, facets(w, d, h));
}

// ---------------------------------------------------------------- mini stock and fixtures
/** A few-triangle teddy for shelves, bins and heaps; `s` = its height, feet at (x, y, z). */
export function miniPlush(
  m: Mesher,
  x: number,
  y: number,
  z: number,
  s: number,
  color: number,
  kind: 'bear' | 'bunny' | 'panda' = 'bear',
  yaw = 0,
): void {
  const limb = kind === 'panda' ? T.black : color;
  const o = { seg: 8, rings: 5, mat: 'plush' as const };
  m.xf(
    x,
    y,
    z,
    () => {
      if (m.lod === 1) {
        // two balls and two ears are enough far away
        for (const [y, rx, ry] of [
          [0.26, 0.26, 0.27],
          [0.66, 0.32, 0.26],
        ])
          m.ball(0, y * s, 0, rx * s, ry * s, rx * 0.85 * s, color, {
            seg: 6,
            rings: 3,
            mat: 'plush',
          });
        for (const sx of [-1, 1])
          m.box(
            sx * (kind === 'bunny' ? 0.13 : 0.24) * s,
            0.8 * s,
            0,
            0.16 * s,
            (kind === 'bunny' ? 0.44 : 0.2) * s,
            0.1 * s,
            limb,
            { mat: 'plush' },
          );
        return;
      }
      ell(m, 0, 0.26 * s, 0, 0.26 * s, 0.27 * s, 0.22 * s, color, o);
      const head = ell(
        m,
        0,
        0.66 * s,
        0.02 * s,
        0.32 * s,
        0.26 * s,
        0.27 * s,
        color,
        o,
      );
      const small = { ...o, seg: 6, rings: 4 };
      for (const sx of [-1, 1]) {
        const ex = sx * (kind === 'bunny' ? 0.13 : 0.24) * s;
        const ey = (kind === 'bunny' ? 1.04 : 0.9) * s;
        const ew = (kind === 'bunny' ? 0.08 : 0.11) * s;
        const eh = (kind === 'bunny' ? 0.22 : 0.11) * s;
        ell(
          m,
          sx * 0.2 * s,
          0.09 * s,
          0.17 * s,
          0.11 * s,
          0.09 * s,
          0.17 * s,
          limb,
          small,
        );
        ell(m, ex, ey, -0.01 * s, ew, eh, 0.06 * s, limb, small);
      }
      ell(
        m,
        0,
        0.59 * s,
        0.26 * s,
        0.13 * s,
        0.09 * s,
        0.08 * s,
        kind === 'bear' ? T.tan : T.white,
        small,
      );
      if (m.lod === 0) {
        for (const sx of [-1, 1]) {
          if (kind === 'panda')
            decal(m, head, [sx * 0.42, 0.1, 0.9], 0.24, 0.3, T.black, 0.03, 6);
          else
            decal(
              m,
              head,
              [sx * 0.42, 0.18, 0.9],
              0.13,
              0.15,
              T.black,
              0.03,
              6,
            );
        }
        m.box(0, 0.62 * s, 0.34 * s, 0.07 * s, 0.045 * s, 0.03 * s, T.black, {
          hard: true,
        });
      }
    },
    yaw,
  );
}

const HEAP: [number, 'bear' | 'bunny' | 'panda'][] = [
  [T.brown, 'bear'],
  [T.panda, 'panda'],
  [T.gray, 'bunny'],
  [T.pink, 'bunny'],
  [0xe8ad55, 'bear'],
  [T.sky, 'bear'],
  [0x9d68e6, 'bunny'],
  [0x74c95a, 'bear'],
];

function plushPile(m: Mesher, w: number, d: number, h: number): void {
  m.fitted(w, d, h, (m) => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const [c, kind] = HEAP[i];
      m.xf(
        Math.sin(a) * 0.3,
        0,
        Math.cos(a) * 0.3,
        () => miniPlush(m, 0, 0, 0, 0.5 + (i % 2) * 0.06, c, kind),
        a,
        0.18 - (i % 3) * 0.2,
        ((i % 3) - 1) * 0.2,
      );
    }
    miniPlush(m, 0, 0.22, -0.02, 0.62, T.yellow, 'bear', 0.3);
  });
}

function plushBin(m: Mesher, w: number, d: number, h: number): void {
  m.fitted(w, d, h, (m) => {
    // a padded pink tub with a white rim, stuffed full
    for (const sz of [-1, 1]) {
      m.box(0, 0, sz * 0.46, 1, 0.34, 0.08, T.hotPink, { bevel: 0.035 });
      m.box(sz * 0.46, 0, 0, 0.08, 0.34, 0.84, T.hotPink, { bevel: 0.035 });
      m.box(0, 0.34, sz * 0.46, 1.02, 0.06, 0.1, T.white, { bevel: 0.025 });
      m.box(sz * 0.46, 0.34, 0, 0.1, 0.06, 0.82, T.white, { bevel: 0.025 });
    }
    m.box(0, 0, 0, 0.84, 0.2, 0.84, T.pink, { hard: true });
    for (let i = 0; i < 6; i++) {
      const [c, kind] = HEAP[i];
      const mid = i === 5;
      const a = (i / 5) * Math.PI * 2;
      miniPlush(
        m,
        mid ? 0 : Math.sin(a) * 0.25,
        mid ? 0.3 : 0.2 + (i % 2) * 0.04,
        mid ? 0 : Math.cos(a) * 0.25,
        0.42,
        c,
        kind,
        mid ? 0.4 : a * 0.5,
      );
    }
  });
}

/** The clip-on bear: a small teddy with a painted ribbon, hanging from a split ring. */
function keychain(m: Mesher, w: number, d: number, h: number): void {
  const prev = m.defaultMat;
  m.defaultMat = 'plush';
  m.fitted(w, d, h, (m) => {
    miniPlush(m, 0, 0, 0, 1, T.brown);
    for (const sx of [-1, 1])
      ell(m, sx * 0.12, 0.45, 0.25, 0.12, 0.073, 0.047, T.panda, {
        seg: 6,
        rings: 4,
        paint: true,
        rz: sx * 0.3,
      });
    const n = m.lod === 0 ? 12 : 6;
    const ring = Array.from({ length: n + 1 }, (_, i): Vec3 => {
      const a = (i / n) * Math.PI * 2;
      return [Math.sin(a) * 0.1, 1.08 + Math.cos(a) * 0.1, -0.03];
    });
    tube(
      m,
      ring,
      ring.map(() => 0.04),
      T.chrome,
      5,
    );
  });
  m.defaultMat = prev;
}

export const PLUSH_BUILDERS: Record<string, Builder> = {
  plush_keychain: (m, _v, w, d, h) => keychain(m, w, d, h),
  plush_pile: (m, _v, w, d, h) => plushPile(m, w, d, h),
  plush_bin: (m, _v, w, d, h) => plushBin(m, w, d, h),
};
