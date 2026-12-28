import {
  Mesher,
  PAL as C,
  roundDetail,
  type BallOpts,
  type Mat,
  type SweepOpts,
} from './kit';
import { leafy, pineTier, trunk } from './kit-nature';

/** Builder: (mesher, variant, w, d, h) in catalog metres. */
export type Builder = (
  m: Mesher,
  v: number,
  w: number,
  d: number,
  h: number,
) => void;

/**
 * Round part by its bounding box (like `box`: (cx, cz) centre, y0 bottom): a ball / egg / dome whose widest
 * ring really reaches w x d (faceted balls with an odd number of rings have no equator row, so the radii
 * are widened to compensate), so the built size equals the catalog size.
 */
function blob(
  m: Mesher,
  cx: number,
  y0: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  color: number,
  o: BallOpts = {},
): void {
  const rings = o.rings ?? roundDetail(Math.max(w, h, d) / 2).rings;
  const k = rings % 2 === 0 ? 1 : 1 / Math.cos(Math.PI / (2 * rings));
  if (o.half) m.ball(cx, y0, cz, (w / 2) * k, h, (d / 2) * k, color, o);
  else m.ball(cx, y0 + h / 2, cz, (w / 2) * k, h / 2, (d / 2) * k, color, o);
}

function cluster(n: number, w: number, fn: (x: number, i: number) => void) {
  const step = w / n;
  for (let i = 0; i < n; i++) fn(-w / 2 + step * (i + 0.5), i);
}

/** Stacked cones (a pine): `n` tiers from `y0`, each `h` tall, spaced `step`, radius shrinking from `r0` by `dr`. */
function pine(
  m: Mesher,
  n: number,
  y0: number,
  step: number,
  h: number,
  r0: number,
  dr: number,
  colors: [number, number],
): void {
  for (let k = 0; k < n; k++)
    pineTier(m, y0 + k * step, h, r0 - k * dr, colors[k % 2]);
}

/** The rounded pedestrian, as [radius, height] profiles. */
const LEG: [number, number][] = [
  [0.062, 0],
  [0.07, 0.09],
  [0.055, 0.4],
  [0.07, 0.84],
];
const ARM: [number, number][] = [
  [0, 0.83],
  [0.05, 0.88],
  [0.052, 1.3],
  [0, 1.38],
];
const TORSO: [number, number][] = [
  [0.13, 0.78],
  [0.16, 0.95],
  [0.18, 1.28],
  [0.06, 1.43],
];
const HEAD: [number, number][] = [
  [0.05, 1.41],
  [0.12, 1.48],
  [0.12, 1.58],
  [0.07, 1.65],
];
const HAIR: [number, number][] = [
  [0.128, 1.56],
  [0.14, 1.63],
  [0.1, 1.72],
  [0, 1.75],
];
/** A sharp part (10 triangles): the default for small details. */
const HARD = { hard: true } as const;

const SIDES = [-1, 1] as const;

/** Square bar between two points. */
function bar(
  m: Mesher,
  a: [number, number, number],
  b: [number, number, number],
  r: number,
  color: number,
  mat?: Mat,
): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  m.xf(
    a[0],
    a[1],
    a[2],
    () => m.box(0, 0, 0, r * 1.7, len, r * 1.7, color, { mat, hard: true }),
    Math.atan2(dx, dz),
    Math.acos(dy / len),
  );
}

/** Round rod; the simple mesh draws a square bar. */
function rod(
  m: Mesher,
  a: [number, number, number],
  b: [number, number, number],
  r: number,
  color: number,
  o: SweepOpts = {},
): void {
  if (m.lod) bar(m, a, b, r, color, o.mat);
  else m.capsule(a, b, r, color, { seg: 6, ...o });
}

/** Tent roof in wedges of two colours (white and `color`), with a short valance round the rim. */
function stripedCone(
  m: Mesher,
  cx: number,
  y: number,
  cz: number,
  r: number,
  rise: number,
  valance: number,
  n: number,
  color: number,
  paint: boolean,
): void {
  const top: [number, number, number] = [cx, y + rise, cz];
  const at = (i: number, dy: number): [number, number, number] => {
    const a = (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * r, y + dy, cz + Math.sin(a) * r];
  };
  for (let i = 0; i < n; i++) {
    const p = i % 2 === 0;
    const c = p ? color : C.white;
    const out = at(i + 0.5, 0);
    const side: [number, number, number] = [out[0] - cx, 0, out[2] - cz];
    m.tri(top, at(i, 0), at(i + 1, 0), c, [side[0], r, side[2]], p && paint);
    m.quad(
      at(i, -valance),
      at(i + 1, -valance),
      at(i + 1, 0),
      at(i, 0),
      c,
      side,
      p && paint,
    );
    // underside
    m.tri(
      [cx, y + rise * 0.4, cz],
      at(i, -0.004),
      at(i + 1, -0.004),
      c,
      [0, -1, 0],
      p && paint,
    );
  }
}

export const SMALL_BUILDERS: Record<string, Builder> = {
  // ---------------------------------------------------------------- litter
  soda_can(m) {
    if (m.lod) {
      m.cyl(0, 0, 0, 0.06, 0.06, 0.19, 8, C.red, { paint: true });
      m.cyl(0, 0.19, 0, 0.05, 0.05, 0.01, 8, C.chrome);
      return;
    }
    m.lathe(
      0,
      0,
      0,
      [
        [0.045, 0],
        [0.06, 0.018],
        [0.06, 0.17],
        [0.047, 0.192],
      ],
      C.red,
      { paint: true, mat: 'metal', seg: 10 },
    );
    m.cyl(0, 0.19, 0, 0.049, 0.045, 0.01, 10, C.chrome);
    m.cyl(0, 0.07, 0, 0.0646, 0.0646, 0.05, 10, C.white, {
      caps: false,
      mat: 'metal',
    });
  },
  litter_paper(m) {
    m.box(0, 0, 0, 0.26, 0.015, 0.24, C.white, HARD);
    m.xf(
      0.02,
      0.012,
      0,
      () => m.box(0, 0, 0, 0.2, 0.012, 0.18, C.cream, HARD),
      0.7,
      0.1,
    );
    if (!m.lod)
      for (let i = 0; i < 3; i++)
        m.box(
          -0.04,
          0.0155,
          -0.06 + i * 0.05,
          0.14,
          0.002,
          0.012,
          C.grey,
          HARD,
        );
    m.ball(-0.06, 0.028, 0.05, 0.05, 0.022, 0.05, C.white, {
      jitter: 0.18,
      seed: 5,
      hard: true,
      seg: 6,
      rings: 3,
    });
  },
  trash_bag(m) {
    const o = { paint: true, mat: 'plastic' as const, hard: true };
    m.ball(0, 0.22, 0, 0.29, 0.23, 0.24, C.black, {
      ...o,
      jitter: 0.06,
      seed: 3,
      seg: m.lod ? 6 : 10,
      rings: m.lod ? 3 : 6,
    });
    m.cyl(0, 0.41, 0, 0.11, 0.035, 0.12, 6, C.black, o);
    m.cyl(0, 0.52, 0, 0.03, 0.08, 0.08, 5, C.black, o);
    if (m.lod) return;
    m.cyl(0, 0.505, 0, 0.042, 0.042, 0.03, 8, C.yellow);
    m.ball(0.14, 0.13, 0.08, 0.16, 0.135, 0.15, C.black, {
      ...o,
      jitter: 0.08,
      seed: 8,
      seg: 8,
      rings: 5,
    });
  },

  // ---------------------------------------------------------------- street
  trash_can(m, v) {
    if (v === 0) {
      m.cyl(0, 0, 0, 0.25, 0.27, 0.8, m.lod ? 8 : 14, C.green, {
        mat: 'metal',
      });
      m.cyl(0, 0.78, 0, 0.3, 0.3, 0.09, m.lod ? 8 : 14, C.darkGreen, {
        mat: 'plastic',
      });
      m.ball(0, 0.86, 0, 0.27, 0.14, 0.27, C.darkGreen, {
        half: true,
        seg: 8,
        rings: 4,
        mat: 'plastic',
      });
      if (m.lod) return;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        m.xf(
          Math.cos(a) * 0.268,
          0.1,
          Math.sin(a) * 0.268,
          () => m.box(0, 0, 0, 0.03, 0.6, 0.05, C.darkGreen, HARD),
          -a,
        );
      }
      m.box(0, 0.87, 0.245, 0.2, 0.08, 0.05, C.black, HARD);
    } else {
      m.box(0, 0, 0, 0.54, 0.86, 0.54, C.grey, { taper: 1.05, mat: 'metal' });
      m.box(0, 0.86, 0, 0.6, 0.08, 0.6, C.dark);
      m.box(0, 0.94, 0, 0.5, 0.06, 0.5, C.dark, { taper: 0.6, hard: true });
      m.box(0, 0.52, 0.285, 0.34, 0.16, 0.02, C.black, HARD);
      if (m.lod) return;
      m.box(0, 0.2, 0.28, 0.3, 0.22, 0.015, C.green, HARD);
      m.box(0, 0.68, 0.29, 0.38, 0.03, 0.03, C.chrome, HARD);
    }
  },
  flower(m) {
    m.cyl(0, 0, 0, 0.02, 0.02, 0.3, 6, C.green);
    m.box(0.07, 0.12, 0, 0.1, 0.03, 0.04, C.green);
    [
      [0.08, 0],
      [-0.08, 0],
      [0, 0.08],
      [0, -0.08],
    ].forEach(([dx, dz], i) =>
      // every petal at its own height so no two tops share a plane
      m.box(dx, 0.3 + i * 0.008, dz, 0.09, 0.07, 0.09, C.white, {
        paint: true,
      }),
    );
    m.box(0, 0.3, 0, 0.08, 0.1, 0.08, C.yellow);
  },
  grass_tuft(m) {
    // blades only, fanning out from the middle: no ground square under them
    const greens = [C.leaf, C.leafDark, 0x6fbf55];
    for (let k = 0; k < 9; k++) {
      const yaw = (k / 8) * Math.PI * 2 + (k % 3) * 0.12;
      const [r, hh, lean] =
        k === 8 ? [0, 0.3, 0] : k % 2 ? [0.07, 0.24, 0.7] : [0.09, 0.29, 0.55];
      m.xf(
        Math.cos(yaw) * r,
        k === 8 ? 0 : 0.03,
        -Math.sin(yaw) * r,
        () =>
          m.cyl(0, 0, 0, 0.045, 0.004, hh, 3, greens[k % 3], { caps: false }),
        yaw,
        0,
        -lean,
      );
    }
  },
  traffic_cone(m) {
    m.box(0, 0, 0, 0.4, 0.05, 0.4, C.dark, { hard: m.lod === 1 });
    m.cyl(0, 0.05, 0, 0.155, 0.035, 0.63, m.lod ? 8 : 14, C.orange, {
      mat: 'plastic',
      bevel: 0,
    });
    for (const [y, h] of [
      [0.24, 0.11],
      [0.44, 0.07],
    ]) {
      const r = (at: number) => 0.155 - ((at - 0.05) / 0.63) * 0.12 + 0.006;
      m.cyl(0, y, 0, r(y), r(y + h), h, m.lod ? 8 : 14, C.white, {
        caps: false,
        mat: 'plastic',
      });
    }
    m.ball(0, 0.67, 0, 0.038, 0.03, 0.038, C.orange, {
      half: true,
      seg: 8,
      rings: 4,
      mat: 'plastic',
    });
  },
  fire_hydrant(m) {
    const red = { paint: true, mat: 'plastic' as const };
    m.cyl(0, 0, 0, 0.19, 0.19, 0.08, m.lod ? 6 : 9, C.dark);
    m.cyl(0, 0.08, 0, 0.14, 0.13, 0.48, m.lod ? 6 : 10, C.red, red);
    m.cyl(0, 0.54, 0, 0.17, 0.17, 0.07, m.lod ? 6 : 10, C.red, red);
    if (m.lod) m.cyl(0, 0.6, 0, 0.14, 0.04, 0.13, 6, C.red, red);
    else
      m.ball(0, 0.6, 0, 0.14, 0.14, 0.14, C.red, {
        ...red,
        half: true,
        seg: 8,
        rings: 4,
      });
    m.cyl(0, 0.72, 0, 0.045, 0.035, 0.08, 6, C.chrome);
    m.cyl(0, 0.38, 0, 0.065, 0.065, 0.45, 8, C.red, {
      ...red,
      axis: 'x',
    });
    for (const s of m.lod ? [] : SIDES)
      m.cyl(s * 0.21, 0.38, 0, 0.08, 0.08, 0.04, 8, C.chrome, { axis: 'x' });
    if (m.lod) return;
    m.cyl(0, 0.34, 0.15, 0.09, 0.09, 0.07, 10, C.chrome, { axis: 'z' });
    m.cyl(0, 0.34, 0.195, 0.04, 0.04, 0.03, 6, C.dark, { axis: 'z' });
    for (let i = 0; i < 2; i++)
      m.cyl(
        Math.cos(i * 1.57 + 0.78) * 0.16,
        0.08,
        Math.sin(i * 1.57 + 0.78) * 0.16,
        0.018,
        0.018,
        0.02,
        6,
        C.chrome,
      );
  },
  parking_meter(m) {
    m.cyl(0, 0, 0, 0.035, 0.03, 1.0, 6, C.dark, { mat: 'metal' });
    m.box(0, 0.98, 0, 0.27, 0.18, 0.22, C.grey, { mat: 'metal' });
    m.cyl(0, 1.16, 0, 0.14, 0.14, 0.2, 10, C.grey, { axis: 'z', mat: 'metal' });
    m.cyl(0, 1.16, 0.108, 0.105, 0.105, 0.02, 10, C.white, { axis: 'z' });
    if (m.lod) return;
    m.cyl(0, 0, 0, 0.11, 0.09, 0.05, 10, C.dark);
    m.box(0.012, 1.16, 0.122, 0.016, 0.075, 0.008, C.red, HARD);
    m.box(0, 1.03, 0.113, 0.07, 0.025, 0.012, C.black, HARD);
  },
  bollard(m) {
    m.cyl(0, 0, 0, 0.15, 0.13, 0.12, 10, C.dark, { mat: 'metal' });
    m.cyl(0, 0.1, 0, 0.11, 0.1, 0.68, 10, C.dark, { mat: 'metal' });
    m.cyl(0, 0.6, 0, 0.12, 0.12, 0.09, 10, C.yellow, { mat: 'plastic' });
    m.ball(0, 0.78, 0, 0.12, 0.12, 0.12, C.dark, {
      half: true,
      seg: 8,
      rings: 4,
      mat: 'metal',
    });
  },
  street_sign(m, v) {
    m.cyl(0, 0, -0.01, 0.035, 0.035, 2.25, 6, C.grey, { mat: 'metal' });
    if (v === 0) {
      // eight-sided red plate with a white bar
      m.cyl(0, 2.2, 0.03, 0.32, 0.32, 0.035, 8, C.white, {
        axis: 'z',
        hard: true,
      });
      m.cyl(0, 2.2, 0.045, 0.275, 0.275, 0.036, 8, C.red, {
        axis: 'z',
        hard: true,
      });
      m.box(0, 2.155, 0.064, 0.34, 0.09, 0.012, C.white, HARD);
    } else if (v === 1) {
      m.box(0, 1.9, 0.03, 0.6, 0.6, 0.04, C.blue);
      m.box(-0.1, 2.0, 0.055, 0.09, 0.4, 0.012, C.white, HARD);
      m.box(0.02, 2.31, 0.0605, 0.2, 0.085, 0.012, C.white, HARD);
      m.box(0.02, 2.15, 0.0605, 0.2, 0.085, 0.012, C.white, HARD);
      m.box(0.14, 2.151, 0.065, 0.08, 0.235, 0.012, C.white, HARD);
    } else {
      m.box(0, 2.0, 0.03, 0.6, 0.26, 0.04, C.dark);
      m.box(-0.06, 2.1, 0.055, 0.3, 0.06, 0.012, C.white, HARD);
      m.xf(
        0.17,
        2.13,
        0.061,
        () => m.box(0, -0.057, 0, 0.115, 0.115, 0.012, C.white, HARD),
        0,
        0,
        0.785,
      );
      m.box(0, 2.29, 0, 0.55, 0.14, 0.06, C.green);
      if (!m.lod) m.box(0, 2.345, 0.036, 0.4, 0.035, 0.012, C.white, HARD);
    }
  },
  newspaper_box(m) {
    m.box(0, 0, 0, 0.26, 0.36, 0.26, C.dark, HARD);
    m.box(0, 0.34, 0, 0.6, 0.68, 0.48, C.red, {
      paint: true,
      mat: 'plastic',
      bevel: 0.06,
    });
    m.vault(0, 1.02, 0, 0.6, 0.48, 0.08, C.dark, { mat: 'metal' });
    m.box(0, 0.56, 0.245, 0.44, 0.34, 0.015, C.white, HARD);
    if (m.lod) return;
    m.box(0, 0.79, 0.255, 0.34, 0.06, 0.012, C.dark, HARD);
    for (let i = 0; i < 3; i++)
      m.box(0, 0.62 + i * 0.045, 0.255, 0.32, 0.015, 0.012, C.grey, HARD);
    m.box(0, 0.93, 0.255, 0.34, 0.035, 0.03, C.chrome, HARD);
    m.box(0.17, 0.42, 0.247, 0.1, 0.08, 0.012, C.chrome, HARD);
  },
  mailbox(m, v) {
    const post = v === 0 ? C.dark : C.woodDark;
    for (const x of [-0.3, 0.3]) m.box(x, 0, 0, 0.09, 0.82, 0.09, post, HARD);
    m.box(0, 0.8, 0, 0.93, 0.07, 0.3, post, HARD);
    cluster(3, 0.95, (x, i) => {
      const c = [C.blue, C.red, C.green][(i + v) % 3];
      m.box(x, 0.87, 0, 0.27, 0.19, 0.46, c, {
        mat: 'plastic',
        hard: m.lod === 1,
      });
      m.xf(
        x,
        1.055,
        0,
        () => m.vault(0, 0, 0, 0.474, 0.27, 0.14, c, { mat: 'plastic' }),
        Math.PI / 2,
      );
      if (m.lod) return;
      m.box(x, 0.93, 0.232, 0.17, 0.035, 0.012, C.dark, HARD);
      m.box(x + 0.145, 0.96, -0.02, 0.02, 0.2, 0.035, C.yellow, HARD);
    });
  },
  planter(m) {
    m.box(0, 0, 0, 0.92, 0.36, 0.92, C.brick, {
      surf: 'brick',
      hard: m.lod === 1,
      taper: 1.04,
    });
    m.box(0, 0.36, 0, 1, 0.09, 1, C.stone, { bevel: 0.025 });
    m.box(0, 0.43, 0, 0.82, 0.035, 0.82, C.woodDark, HARD);
    blob(m, 0, 0.46, 0, 0.76, 0.14, 0.76, C.leafDark, {
      half: true,
      seg: 8,
      rings: 4,
      mat: 'foliage',
      hard: true,
    });
    for (const [x, z] of [
      [-0.21, -0.2],
      [0.22, -0.17],
      [-0.19, 0.22],
      [0.2, 0.2],
      [0, 0],
    ]) {
      const y = x === 0 ? 0.54 : 0.49;
      blob(m, x, y, z, 0.26, x === 0 ? 0.16 : 0.18, 0.26, C.white, {
        paint: true,
        seg: m.lod ? 4 : 7,
        rings: m.lod ? 2 : 3,
        hard: true,
      });
      if (!m.lod)
        m.cyl(
          x,
          y + (x === 0 ? 0.14 : 0.16),
          z,
          0.045,
          0.03,
          0.04,
          6,
          C.yellow,
          HARD,
        );
    }
  },
  shopping_cart(m) {
    if (m.lod) {
      m.box(0.02, 0.36, 0, 0.9, 0.4, 0.54, C.light, {
        mat: 'metal',
        hard: true,
        taper: 1.05,
      });
      m.box(-0.47, 0.93, 0, 0.06, 0.06, 0.6, C.red, HARD);
      for (const s of SIDES) {
        m.box(-0.02, 0.2, s * 0.22, 0.86, 0.035, 0.035, C.grey, HARD);
        for (const x of [-0.38, 0.4])
          m.box(x, 0, s * 0.22, 0.09, 0.2, 0.05, C.rubber, HARD);
      }
      m.box(-0.472, 0.73, 0, 0.035, 0.22, 0.5, C.grey, HARD);
      return;
    }
    const o = { mat: 'metal' as const, hard: true };
    m.box(0.02, 0.36, 0, 0.82, 0.04, 0.46, C.light, o);
    for (const s of SIDES) {
      m.box(0.02, 0.72, s * 0.27, 0.95, 0.045, 0.045, C.chrome, o);
      const n = 7;
      for (let i = 0; i < n; i++)
        m.box(
          -0.39 + (i * 0.82) / (n - 1),
          0.38,
          s * 0.245,
          0.028,
          0.36,
          0.028,
          C.light,
          o,
        );
      m.box(-0.02, 0.2, s * 0.22, 0.86, 0.035, 0.035, C.grey, o);
    }
    for (const x of [-0.45, 0.485])
      m.box(x, 0.715, 0, 0.04, 0.042, 0.56, C.chrome, o);
    for (const x of [-0.4, 0.44])
      for (const z of [-0.15, 0, 0.15])
        m.box(x, 0.39, z, 0.028, 0.34, 0.028, C.light, o);
    m.box(-0.47, 0.93, 0, 0.06, 0.06, 0.6, C.red, { mat: 'plastic' });
    for (const s of SIDES) {
      m.box(-0.455, 0.73, s * 0.258, 0.02, 0.22, 0.035, C.grey, o);
      for (const x of [-0.38, 0.4]) {
        m.box(x, 0.08, s * 0.22, 0.04, 0.3, 0.052, C.grey, o);
        m.cyl(x, 0.06, s * 0.22, 0.06, 0.06, 0.068, 8, C.rubber, {
          axis: 'z',
        });
      }
    }
    m.box(0.12, 0.4, -0.05, 0.3, 0.3, 0.24, C.wood, { surf: 'fabric' });
    m.cyl(-0.2, 0.4, 0.08, 0.08, 0.08, 0.3, 8, C.green, { mat: 'plastic' });
  },
  wooden_crate(m) {
    const w = { surf: 'wood' as const, hard: true };
    m.box(0, 0.02, 0, 0.9, 0.93, 0.9, C.wood, w);
    for (const sx of SIDES)
      for (const sz of SIDES)
        m.box(sx * 0.455, 0, sz * 0.455, 0.09, 1.0, 0.09, C.woodDark, HARD);
    for (const y of [0.001, 0.92]) {
      for (const s of SIDES) {
        m.box(0, y, s * 0.458, 0.83, 0.075, 0.075, C.woodDark, HARD);
        m.box(s * 0.458, y + 0.003, 0, 0.075, 0.072, 0.83, C.woodDark, HARD);
      }
    }
    // braces and lid boards
    for (const s of SIDES)
      m.xf(
        0,
        0.5,
        s * 0.455,
        () =>
          m.box(0, -0.045, 0, 1.08, 0.09, 0.03, C.woodDark, {
            hard: true,
            bottom: true,
          }),
        0,
        0,
        s * 0.74,
      );
    if (m.lod) return;
    for (let i = 0; i < 4; i++)
      m.box(
        -0.315 + i * 0.21,
        0.95,
        0,
        0.19,
        0.028,
        0.82,
        i % 2 ? C.wood : 0xb98550,
        w,
      );
  },
  lamp_post(m) {
    // a map holds hundreds: the simple mesh is a square pole and the head
    if (m.lod) m.box(0, 0, 0, 0.13, 4.3, 0.13, C.dark, { hard: true });
    else {
      m.cyl(0, 0, 0, 0.17, 0.12, 0.34, 8, C.dark, { mat: 'metal' });
      m.cyl(0, 0.3, 0, 0.07, 0.05, 4.0, 8, C.dark, { mat: 'metal', bevel: 0 });
      m.cyl(0, 4.18, 0, 0.09, 0.09, 0.08, 8, C.dark, { bevel: 0 });
    }
    m.box(0, 4.27, 0, 0.35, 0.1, 0.3, C.dark, { hard: true });
    m.box(0, 4.22, 0, 0.3, 0.07, 0.26, C.lamp, { glow: true, hard: true });
    if (!m.lod) m.hip(0, 4.36, 0, 0.3, 0.26, 0.14, 0.3, C.dark);
  },
  phone_booth(m) {
    const red = { mat: 'plastic' as const };
    m.box(0, 0, 0, 1.1, 0.14, 1.1, C.darkRed, HARD);
    for (const sx of SIDES)
      for (const sz of SIDES)
        m.box(sx * 0.48, 0.14, sz * 0.48, 0.13, 2.02, 0.13, C.red, red);
    m.box(0, 2.1, 0, 1.1, 0.14, 1.1, C.red, red);
    for (const s of m.lod ? [] : SIDES) {
      m.box(0, 2.0, s * 0.485, 0.86, 0.11, 0.09, C.red, HARD);
      m.box(s * 0.485, 2.0, 0, 0.09, 0.11, 0.86, C.red, HARD);
    }
    if (m.lod)
      m.box(0, 2.24, 0, 1.06, 0.16, 1.06, C.red, { hard: true, taper: 0.6 });
    else
      m.ball(0, 2.22, 0, 0.55, 0.18, 0.55, C.red, {
        half: true,
        square: 4,
        seg: 12,
        rings: 6,
        mat: 'plastic',
      });
    m.box(0, 0.14, -0.5, 0.84, 1.88, 0.03, C.glass, HARD);
    for (const s of SIDES)
      m.box(s * 0.5, 0.14, 0, 0.03, 1.88, 0.84, C.glass, HARD);
    m.box(0, 0.14, 0.49, 0.84, 0.55, 0.05, C.red, red);
    m.box(0, 0.69, 0.485, 0.84, 1.33, 0.03, C.glass, HARD);
    for (const z of m.lod ? [] : SIDES)
      m.box(0, 2.11, z * 0.555, 0.6, 0.11, 0.015, C.lamp, {
        glow: true,
        hard: true,
      });
    if (m.lod) return;
    m.box(0.12, 1.0, -0.42, 0.34, 0.4, 0.13, C.dark, HARD);
    for (const y of [1.02, 1.35, 1.68])
      m.box(0, y, 0.51, 0.82, 0.035, 0.02, C.red, HARD);
    for (const x of [-0.14, 0.14])
      m.box(x, 0.71, 0.519, 0.035, 1.29, 0.02, C.red, HARD);
    m.capsule([0.1, 1.32, -0.34], [0.14, 1.12, -0.34], 0.03, C.black);
  },
  vending_machine(m) {
    m.box(0, 0.05, 0, 1.1, 1.85, 0.78, C.red, {
      paint: true,
      mat: 'plastic',
      bevel: 0.1,
    });
    m.box(0, 0, 0, 1.0, 0.1, 0.72, C.dark, HARD);
    m.box(-0.13, 0.58, 0.39, 0.72, 1.16, 0.02, C.black, HARD);
    for (let i = 0; i < 3; i++) {
      const y = 0.66 + i * 0.36;
      const colors = [C.yellow, C.blue, C.green, C.orange];
      if (m.lod) m.box(-0.13, y, 0.405, 0.62, 0.2, 0.02, colors[i], HARD);
      else {
        for (let k = 0; k < 4; k++) {
          const x = -0.4 + k * 0.18;
          m.cyl(x, y, 0.42, 0.055, 0.055, 0.19, 8, colors[(k + i) % 4], {
            mat: 'metal',
            hard: true,
          });
          m.box(x, y + 0.19, 0.42, 0.06, 0.02, 0.06, C.chrome, HARD);
        }
        m.box(-0.13, y - 0.035, 0.43, 0.7, 0.028, 0.09, C.chrome, HARD);
      }
    }
    m.box(0.37, 0.8, 0.4, 0.2, 0.7, 0.025, C.chrome, HARD);
    m.box(0.37, 1.32, 0.42, 0.13, 0.1, 0.012, C.lamp, {
      glow: true,
      hard: true,
    });
    m.box(-0.1, 0.22, 0.4, 0.66, 0.2, 0.025, C.black, HARD);
    m.box(0, 1.76, 0.4, 0.86, 0.1, 0.02, C.white, { glow: true, hard: true });
    if (m.lod) return;
    for (let i = 0; i < 4; i++)
      m.box(
        0.34 + (i % 2) * 0.07,
        0.9 + Math.floor(i / 2) * 0.08,
        0.418,
        0.045,
        0.045,
        0.012,
        C.dark,
        HARD,
      );
  },
  recycling_bins(m) {
    [C.blue, C.green, C.yellow].forEach((c, i) => {
      const x = -0.47 + i * 0.47;
      m.box(x, 0.08, 0, 0.42, 0.98, 0.62, c, {
        taper: 1.07,
        mat: 'plastic',
        bevel: 0.06,
      });
      m.box(x, 1.075, 0.02 + i * 0.004, 0.46, 0.09 + i * 0.01, 0.68, C.dark, {
        mat: 'plastic',
        bevel: 0.035,
      });
      if (m.lod) return;
      m.box(x, 1.14, -0.31, 0.34, 0.06, 0.06, C.dark, HARD);
      m.cyl(x, 0.62, 0.33, 0.1, 0.1, 0.02, 6, C.white, { axis: 'z' });
      for (const s of SIDES)
        m.cyl(x + s * 0.16, 0.09, -0.27, 0.09, 0.09, 0.07, 6, C.rubber, {
          axis: 'x',
        });
    });
  },
  traffic_light(m) {
    const n = m.lod ? 6 : 10;
    m.cyl(-0.6, 0, 0, 0.11, 0.09, 4.15, n, C.dark, { mat: 'metal' });
    m.box(-0.08, 4.1, 0, 1.28, 0.11, 0.11, C.dark, { mat: 'metal' });
    m.box(0.55, 3.3, 0, 0.38, 1.12, 0.34, C.black, {
      bevel: 0.09,
      mat: 'plastic',
    });
    [C.red, C.yellow, C.green].forEach((c, i) => {
      const y = 4.2 - i * 0.33;
      m.cyl(0.55, y, 0.18, 0.11, 0.11, 0.03, m.lod ? 6 : 12, c, {
        axis: 'z',
        glow: i === 2,
      });
      if (!m.lod)
        m.box(0.55, y + 0.11, 0.205, 0.27, 0.035, 0.11, C.black, HARD);
    });
    m.box(-0.6, 3.1, 0.09, 0.22, 0.34, 0.1, C.light, HARD);
    if (m.lod) return;
    m.cyl(-0.6, 0, 0, 0.17, 0.15, 0.25, 10, C.dark);
    m.box(-0.6, 3.2, 0.145, 0.12, 0.14, 0.012, C.orange, {
      glow: true,
      hard: true,
    });
    m.capsule([-0.56, 3.7, 0], [-0.1, 4.1, 0], 0.03, C.dark);
  },
  bus_stop(m) {
    for (const x of [-1.24, 1.24])
      m.box(x, 0, -0.62, 0.11, 2.22, 0.11, C.dark, { mat: 'metal' });
    m.vault(0, 2.2, 0, 2.6, 1.4, 0.3, 0x3f7f8c, {
      mat: 'plastic',
      endColor: C.dark,
    });
    m.box(0, 2.14, 0, 2.56, 0.08, 1.36, C.dark, HARD);
    m.box(0, 0.25, -0.63, 2.36, 1.8, 0.035, C.glass, HARD);
    m.box(-1.24, 0.25, 0, 0.035, 1.8, 1.12, C.glass, HARD);
    for (const z of [-0.36, -0.2])
      m.box(-0.05, 0.45, z, 1.7, 0.06, 0.13, C.wood, {
        surf: 'wood',
        hard: true,
      });
    for (const x of m.lod ? [] : [-0.75, 0.65])
      m.box(x, 0, -0.28, 0.08, 0.45, 0.3, C.dark, HARD);
    // stop sign on its own pole and a poster panel
    m.cyl(1.17, 0, 0.56, 0.05, 0.05, 2.15, 6, C.grey, { mat: 'metal' });
    m.cyl(1.17, 1.98, 0.6, 0.24, 0.24, 0.06, m.lod ? 6 : 14, C.blue, {
      axis: 'z',
    });
    if (m.lod) return;
    m.box(0.55, 0.75, -0.6, 0.8, 1.1, 0.03, C.cream, HARD);
    m.box(1.17, 1.93, 0.64, 0.26, 0.11, 0.014, C.white, HARD);
    m.cyl(0.55, 1.5, -0.578, 0.2, 0.2, 0.014, 12, C.orange, { axis: 'z' });
    m.box(0.55, 0.88, -0.578, 0.62, 0.26, 0.012, C.green, HARD);
    m.box(0, 0.25, -0.63, 2.4, 0.08, 0.07, C.dark, HARD);
  },
  dumpster(m) {
    const o = { paint: true, mat: 'metal' as const };
    m.box(0, 0.18, 0, 1.98, 0.9, 1.1, C.green, {
      ...o,
      taper: 1.04,
      hard: m.lod === 1,
    });
    m.box(0, 1.06, 0, 2.1, 0.08, 1.2, C.green, { ...o, hard: true });
    for (const s of SIDES)
      m.xf(
        s * 0.52,
        1.17,
        0,
        () =>
          m.box(0, 0, 0, 1.0, 0.09, 1.18, C.dark, {
            mat: 'plastic',
            hard: m.lod === 1,
          }),
        0,
        0.06,
      );
    for (const x of [-0.8, 0.8])
      for (const z of [-0.4, 0.4])
        m.cyl(x, 0.1, z, 0.1, 0.1, 0.09, m.lod ? 6 : 10, C.rubber, {
          axis: 'z',
        });
    if (m.lod) return;
    for (const x of [-0.65, 0, 0.65])
      m.box(x, 0.3, 0.575, 0.08, 0.68, 0.04, C.green, { ...o, hard: true });
    for (const s of SIDES)
      m.box(s * 1.02, 0.72, 0, 0.06, 0.12, 0.7, C.dark, HARD);
    for (const s of SIDES)
      m.box(s * 0.52, 1.215, 0.42, 0.5, 0.06, 0.08, C.black, HARD);
  },
  hotdog_stand(m) {
    m.box(-0.1, 0.36, 0, 1.45, 0.72, 0.9, C.red, {
      paint: true,
      mat: 'plastic',
      bevel: 0.08,
      hard: m.lod === 1,
    });
    m.box(-0.1, 1.08, 0, 1.55, 0.08, 1.0, C.chrome, {
      mat: 'metal',
      hard: true,
    });
    for (const x of [-0.6, 0.4])
      for (const s of SIDES) {
        m.cyl(x, 0.3, s * 0.5, 0.3, 0.3, 0.09, m.lod ? 5 : 10, C.rubber, {
          axis: 'z',
          hard: true,
        });
        if (!m.lod && s > 0)
          m.cyl(x, 0.3, s * 0.56, 0.11, 0.11, 0.04, 8, C.chrome, {
            axis: 'z',
            hard: true,
          });
      }
    if (!m.lod) m.box(0.85, 0.82, 0, 0.3, 0.05, 0.06, C.dark, HARD);
    if (!m.lod)
      m.cyl(-0.1, 1.1, -0.1, 0.035, 0.035, 0.85, 6, C.chrome, { mat: 'metal' });
    stripedCone(m, 0, 1.93, 0, 1.1, 0.6, 0.37, m.lod ? 6 : 12, C.red, true);
    // a hot dog on show
    rod(m, [0.22, 1.24, 0.18], [0.54, 1.24, 0.18], 0.1, 0xe2ab62);
    rod(m, [0.19, 1.31, 0.19], [0.57, 1.31, 0.19], 0.055, 0xb5452f);
    if (m.lod) return;
    for (let i = 0; i < 2; i++)
      m.box(
        0.3 + i * 0.14,
        1.36,
        0.19 + (i % 2) * 0.03,
        0.055,
        0.02,
        0.03,
        C.yellow,
        HARD,
      );
    for (const [x, c] of [
      [-0.62, C.red],
      [-0.4, C.yellow],
    ]) {
      m.cyl(x, 1.16, 0.28, 0.055, 0.055, 0.2, 8, c, {
        mat: 'plastic',
        hard: true,
      });
      m.cyl(x, 1.36, 0.28, 0.035, 0.012, 0.07, 6, c, HARD);
    }
  },
  // ---------------------------------------------------------------- nature
  bush_small(m) {
    blob(
      m,
      0,
      0,
      0,
      1.0,
      0.7,
      1.0,
      C.leafDark,
      leafy(C.leafDark, { jitter: 0.05, seed: 1 }),
    );
    blob(
      m,
      0.18,
      0.3,
      0.12,
      0.6,
      0.5,
      0.6,
      C.leaf,
      leafy(C.leaf, { seg: 6, rings: 4, jitter: 0.05, seed: 2 }),
    );
  },
  bush_large(m) {
    blob(
      m,
      0,
      0,
      0,
      1.4,
      0.9,
      1.4,
      C.leafDark,
      leafy(C.leafDark, { jitter: 0.05, seed: 3 }),
    );
    blob(
      m,
      0.05,
      0.5,
      -0.05,
      1.0,
      0.7,
      1.0,
      C.leaf,
      leafy(C.leaf, { jitter: 0.05, seed: 4 }),
    );
    blob(
      m,
      -0.4,
      0.15,
      0.4,
      0.6,
      0.55,
      0.6,
      C.leaf,
      leafy(C.leaf, { seg: 6, rings: 4, jitter: 0.05, seed: 5 }),
    );
    blob(
      m,
      0.45,
      0.2,
      -0.35,
      0.55,
      0.5,
      0.55,
      C.leafDark,
      leafy(C.leafDark, { seg: 6, rings: 4, jitter: 0.05, seed: 6 }),
    );
  },
  flower_bed(m) {
    m.box(0, 0, 0, 1.2, 0.15, 1.2, C.woodDark);
    m.box(0, 0.15, 0, 1.1, 0.06, 1.1, C.leafDark);
    for (const [x, z, hh] of [
      [-0.35, -0.3, 0.14],
      [0.1, -0.35, 0.1],
      [0.38, -0.05, 0.16],
      [-0.2, 0.1, 0.12],
      [0.25, 0.35, 0.1],
      [-0.4, 0.38, 0.15],
    ])
      blob(m, x, 0.21, z, 0.22, hh + 0.01, 0.22, C.white, {
        paint: true,
        seg: 6,
        rings: 3,
      });
  },
  tree_small(m, v) {
    trunk(m, 0.25, 1.5, C.woodDark);
    if (v === 2) {
      // a small pine
      pine(m, 3, 0.9, 0.8, 1.0, 0.8, 0.2, [C.leafDark, C.leaf]);
    } else if (v === 0) {
      // one egg crown
      blob(
        m,
        0,
        1.3,
        0,
        1.6,
        2.2,
        1.6,
        C.leaf,
        leafy(C.leaf, { taper: 0.22, jitter: 0.04, seed: 7 }),
      );
    } else {
      // three balls
      blob(
        m,
        0,
        1.2,
        0,
        1.5,
        1.4,
        1.5,
        C.leafDark,
        leafy(C.leafDark, { jitter: 0.05, seed: 8 }),
      );
      blob(
        m,
        0.2,
        2.1,
        0.1,
        1.2,
        1.2,
        1.2,
        C.leaf,
        leafy(C.leaf, { jitter: 0.05, seed: 9 }),
      );
      blob(
        m,
        -0.25,
        2.5,
        -0.15,
        0.9,
        1.0,
        0.9,
        C.leaf,
        leafy(C.leaf, { seg: 6, rings: 4, jitter: 0.05, seed: 10 }),
      );
    }
  },
  palm_tree(m) {
    for (let i = 0; i < 4; i++) {
      const r = 0.18 - i * 0.02;
      const color = i % 2 ? C.woodDark : C.wood;
      if (m.lod === 0)
        m.lathe(
          i * 0.05,
          i * 1.6,
          0,
          [
            [r * 1.12, 0],
            [r, 0.2],
            [r - 0.02, 1.6],
          ],
          color,
          { seg: 9, surf: 'wood' },
        );
      else m.cyl(i * 0.05, i * 1.6, 0, r, r - 0.02, 1.6, 6, color);
    }
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      m.xf(
        0.2,
        6.4,
        0,
        () => {
          if (m.lod === 0) {
            // one curved blade from the crown to a drooping tip
            m.loft(
              [
                { at: 0, w: 0.1, h: 0.08, y: 0.03 },
                { at: 0.3, w: 0.34, h: 0.08, y: 0.11 },
                { at: 0.55, w: 0.3, h: 0.06, y: 0.08 },
                { at: 0.94, w: 0.02, h: 0.02, y: -0.24 },
              ],
              i % 2 ? C.leaf : C.leafDark,
              { seg: 8 },
            );
            return;
          }
          m.box(0.3, 0, 0, 0.6, 0.07, 0.3, C.leaf);
          m.xf(
            0.6,
            0,
            0,
            () => m.box(0.2, 0, 0, 0.4, 0.06, 0.2, C.leafDark),
            0,
            0,
            -0.6,
          );
        },
        a,
        0,
        0.3,
      );
    }
    for (const [x, z] of [
      [0.06, 0.1],
      [0.34, 0.1],
      [0.2, -0.14],
    ])
      m.ball(x, 6.3, z, 0.13, 0.13, 0.13, C.woodDark, { seg: 6, rings: 3 });
  },
  hedge(m) {
    for (const [x, c, sd] of [
      [-0.55, C.leafDark, 11],
      [0, C.leaf, 12],
      [0.55, C.leafDark, 13],
    ] as const)
      blob(
        m,
        x,
        0,
        0,
        1.0,
        1.2,
        0.8,
        c,
        leafy(c, { seg: 8, rings: 5, jitter: 0.04, seed: sd, leaves: 0.09 }),
      );
  },
  tree(m, v) {
    trunk(m, 0.4, 2.4, C.woodDark);
    if (v === 2) {
      // a pine: four cones
      pine(m, 4, 1.4, 1.0, 1.6, 1.3, 0.25, [C.leafDark, C.leaf]);
    } else if (v === 0) {
      // stacked balls, big to small
      blob(
        m,
        0,
        1.9,
        0,
        2.6,
        2.4,
        2.6,
        C.leaf,
        leafy(C.leaf, { jitter: 0.04, seed: 14 }),
      );
      blob(
        m,
        0,
        3.4,
        0,
        2.0,
        1.8,
        2.0,
        C.leafDark,
        leafy(C.leafDark, { jitter: 0.04, seed: 15 }),
      );
      blob(
        m,
        0,
        4.7,
        0,
        1.3,
        1.3,
        1.3,
        C.leaf,
        leafy(C.leaf, { jitter: 0.04, seed: 16 }),
      );
    } else {
      // a cloud of four
      blob(
        m,
        0,
        1.9,
        0,
        2.2,
        2.4,
        2.2,
        C.leafDark,
        leafy(C.leafDark, { jitter: 0.05, seed: 17 }),
      );
      blob(
        m,
        0.4,
        2.6,
        0.2,
        1.8,
        2.2,
        1.8,
        C.leaf,
        leafy(C.leaf, { seg: 6, rings: 4, jitter: 0.05, seed: 18 }),
      );
      blob(
        m,
        -0.4,
        2.4,
        -0.25,
        1.8,
        2.0,
        1.8,
        C.leaf,
        leafy(C.leaf, { seg: 6, rings: 4, jitter: 0.05, seed: 19 }),
      );
      blob(
        m,
        0,
        4.3,
        0,
        1.6,
        1.7,
        1.6,
        C.leafDark,
        leafy(C.leafDark, { jitter: 0.05, seed: 20 }),
      );
    }
  },
  tree_big(m, v) {
    trunk(m, 0.9, 4.2, C.woodDark);
    if (v === 1) {
      // a big pine: five cones
      pine(m, 5, 2.2, 1.55, 1.6, 2.75, 0.45, [C.leafDark, C.leaf]);
      return;
    }
    m.box(0, 1.6, 0.45, 0.5, 0.9, 0.3, C.woodDark);
    const o = (seed: number, color: number): BallOpts =>
      leafy(color, { seg: 8, rings: 5, jitter: 0.04, seed });
    blob(m, 0, 3.0, 0, 5.5, 3.2, 5.5, C.leafDark, o(21, C.leafDark));
    blob(m, 0, 5.2, 0, 4.4, 3.0, 4.4, C.leaf, o(22, C.leaf));
    blob(m, 0, 7.4, 0, 2.8, 2.6, 2.8, C.leafDark, o(23, C.leafDark));
    blob(
      m,
      1.9,
      3.3,
      1.2,
      1.7,
      1.5,
      1.7,
      C.leaf,
      leafy(C.leaf, { seg: 6, rings: 4, jitter: 0.05, seed: 24 }),
    );
  },
  // ---------------------------------------------------------------- people
  pedestrian(m) {
    if (m.lod === 0) {
      const turned = (
        x: number,
        profile: [number, number][],
        color: number,
        seg: number,
        paint = false,
      ): void => m.lathe(x, 0, 0, profile, color, { seg, paint });
      for (const sx of [-1, 1]) {
        turned(sx * 0.07, LEG, C.darkBlue, 6);
        turned(sx * 0.205, ARM, C.red, 6, true);
      }
      turned(0, TORSO, C.red, 8, true);
      turned(0, HEAD, C.skin, 8);
      turned(0, HAIR, C.hair, 8);
      return;
    }
    m.box(-0.07, 0, 0, 0.13, 0.8, 0.14, C.darkBlue);
    m.box(0.07, 0, 0, 0.13, 0.8, 0.14, C.darkBlue);
    m.box(0, 0.8, 0, 0.34, 0.6, 0.22, C.red, { paint: true });
    m.box(-0.21, 0.82, 0, 0.09, 0.55, 0.13, C.red, { paint: true });
    m.box(0.21, 0.82, 0, 0.09, 0.55, 0.13, C.red, { paint: true });
    m.box(0, 1.4, 0, 0.22, 0.23, 0.22, C.skin);
    m.box(0, 1.6, -0.01, 0.24, 0.15, 0.25, C.hair);
  },
  // ---------------------------------------------------------------- park
  statue(m) {
    const bronze = 0x5f9a85;
    const o = { mat: 'metal' as const };
    m.box(0, 0, 0, 1.3, 0.22, 1.3, C.stone);
    m.box(0, 0.22, 0, 0.98, 0.7, 0.98, C.stone, { taper: 0.92 });
    m.box(0, 0.9, 0, 1.08, 0.14, 1.08, C.concrete);
    if (!m.lod)
      m.box(0, 0.4, 0.475, 0.5, 0.26, 0.03, 0xc9a44c, { ...o, hard: true });
    // a figure in a long coat holding up a star
    for (const s of SIDES)
      m.capsule([s * 0.13, 1.08, 0], [s * 0.11, 1.55, 0], 0.085, bronze, o);
    m.lathe(
      0,
      1.36,
      0,
      [
        [0.34, 0],
        [0.27, 0.3],
        [0.21, 0.62],
        [0.25, 0.84],
        [0.13, 0.98],
      ],
      bronze,
      o,
    );
    m.ball(0, 2.5, 0, 0.19, 0.2, 0.19, bronze, o);
    m.capsule([-0.23, 2.15, 0], [-0.43, 1.72, 0.08], 0.075, bronze, o);
    m.capsule([0.23, 2.15, 0], [0.44, 2.5, 0.04], 0.075, bronze, o);
    m.capsule([0.44, 2.5, 0.04], [0.42, 2.74, 0.04], 0.065, bronze, o);
    m.cyl(0.42, 2.88, 0.04, 0.13, 0.13, 0.07, 5, 0xe0b447, {
      ...o,
      axis: 'z',
      hard: true,
    });
    if (!m.lod)
      m.cyl(0.42, 2.88, 0.04, 0.085, 0.085, 0.09, 4, 0xe0b447, {
        ...o,
        axis: 'x',
        hard: true,
      });
  },
  bench(m) {
    const w = { surf: 'wood' as const, hard: m.lod === 1 };
    const n = m.lod ? 3 : 4;
    for (let i = 0; i < n; i++) {
      const d = 0.46 / n;
      m.box(
        0,
        0.43 + i * 0.001,
        -0.17 + i * (d + 0.012),
        1.8,
        0.055,
        d,
        C.wood,
        w,
      );
    }
    for (const [y, z] of [
      [0.58, -0.25],
      [0.75, -0.275],
    ])
      m.box(0, y, z, 1.8, 0.14, 0.045, C.wood, w);
    for (const x of [-0.78, 0.78]) {
      for (const z of [-0.2, 0.22])
        m.box(x, 0, z, 0.08, 0.43, 0.075, C.dark, { mat: 'metal', hard: true });
      m.xf(
        x,
        0.4,
        -0.25,
        () =>
          m.box(0, 0, 0, 0.066, 0.5, 0.06, C.dark, {
            mat: 'metal',
            hard: true,
          }),
        0,
        -0.08,
      );
      if (m.lod) continue;
      m.capsule([x, 0.62, -0.24], [x, 0.65, 0.24], 0.035, C.dark, {
        mat: 'metal',
      });
      m.capsule([x, 0.44, 0.22], [x, 0.63, 0.24], 0.03, C.dark, {
        mat: 'metal',
      });
    }
  },
  picnic_table(m) {
    const w = { surf: 'wood' as const, hard: m.lod === 1 };
    const n = m.lod ? 1 : 4;
    for (let i = 0; i < n; i++)
      m.box(
        0,
        0.72,
        -0.4 + (0.8 / n) * (i + 0.5),
        1.8,
        0.075 + i * 0.001,
        0.8 / n - (n > 1 ? 0.015 : 0),
        C.wood,
        w,
      );
    for (const z of [-0.63, 0.63])
      m.box(0, 0.42, z, 1.8, 0.07, 0.34, C.wood, w);
    for (const x of [-0.68, 0.68]) {
      for (const s of SIDES)
        m.xf(
          x + s * 0.008,
          0,
          s * 0.42,
          () => m.box(0, 0, 0, 0.08, 0.8, 0.09, C.woodDark, HARD),
          0,
          -s * 0.5,
        );
      m.box(x, 0.35, 0, 0.05, 0.07, 1.4, C.woodDark, HARD);
    }
    if (m.lod) return;
    // a checked cloth and a basket
    m.box(-0.2, 0.797, 0, 0.7, 0.012, 0.84, C.red, {
      surf: 'fabric',
      hard: true,
    });
    for (const s of SIDES)
      m.box(-0.2 + s * 0.17, 0.804, 0, 0.09, 0.011, 0.852, C.white, HARD);
    m.box(0.48, 0.8, -0.08, 0.38, 0.055, 0.26, C.woodDark, { surf: 'fabric' });
  },
  fountain(m) {
    const n = m.lod ? 8 : 16;
    const stone = { seg: n, caps: false };
    // basin wall with a rounded lip, water inside
    m.lathe(
      0,
      0,
      0,
      [
        [1.5, 0],
        [1.42, 0.12],
        [1.42, 0.42],
        [1.5, 0.48],
        [1.47, 0.58],
        [1.3, 0.58],
        [1.25, 0.42],
      ],
      C.stone,
      stone,
    );
    m.cyl(0, 0.3, 0, 1.27, 1.27, 0.14, n, C.water, { mat: 'glass' });
    m.lathe(
      0,
      0.3,
      0,
      [
        [0.42, 0],
        [0.22, 0.25],
        [0.18, 0.75],
        [0.34, 0.95],
      ],
      C.concrete,
      stone,
    );
    m.lathe(
      0,
      1.22,
      0,
      [
        [0.2, 0],
        [0.72, 0.16],
        [0.78, 0.28],
        [0.66, 0.29],
      ],
      C.stone,
      stone,
    );
    m.cyl(0, 1.4, 0, 0.67, 0.67, 0.07, n, C.water, { mat: 'glass' });
    m.cyl(0, 1.45, 0, 0.14, 0.09, 0.22, m.lod ? 4 : 8, C.concrete);
    if (!m.lod) m.ball(0, 1.7, 0, 0.09, 0.1, 0.09, C.white, { mat: 'glass' });
    // water arcing into the basin
    const jets = m.lod ? 0 : 8;
    for (let i = 0; i < jets; i++) {
      const a = (i / jets) * Math.PI * 2;
      const at = (r: number, y: number): [number, number, number] => [
        Math.cos(a) * r,
        y,
        Math.sin(a) * r,
      ];
      bar(m, at(0.73, 1.48), at(0.95, 1.2), 0.035, 0xbfe6f7, 'glass');
      bar(m, at(0.95, 1.2), at(1.05, 0.5), 0.03, 0xbfe6f7, 'glass');
      if (!m.lod)
        m.cyl(
          Math.cos(a) * 1.05,
          0.443,
          Math.sin(a) * 1.05,
          0.13,
          0.13,
          0.012,
          6,
          C.white,
        );
    }
  },
  playground_slide(m) {
    const o = { mat: 'plastic' as const };
    for (const x of [-1.42, -0.6])
      for (const z of [-0.43, 0.43])
        m.cyl(x, 0, z, 0.06, 0.06, 1.75, m.lod ? 6 : 10, C.blue, o);
    m.box(-1.01, 1.38, 0, 0.96, 0.12, 0.985, C.yellow, o);
    // little roof and side walls of the platform
    m.hip(-1.01, 1.74, 0, 1.0, 1.0, 0.46, 0.08, C.red, false, {
      mat: 'plastic',
      hard: true,
    });
    for (const z of [-0.43, 0.43])
      m.box(-1.01, 1.5, z, 0.8, 0.26, 0.06, C.green, o);
    // chute: a smooth curve down to a flat run-out
    const path: [number, number][] = [
      [-0.55, 1.42],
      [-0.15, 1.2],
      [0.6, 0.55],
      [1.0, 0.3],
      [1.48, 0.27],
    ];
    m.loft(
      path.map(([at, y]) => ({ at, y, w: 0.66, h: 0.09, round: 0.2 })),
      C.light,
      { mat: 'metal', seg: 8 },
    );
    for (const s of m.lod ? [] : SIDES)
      for (let i = 0; i + 1 < path.length; i++)
        rod(
          m,
          [path[i][0], path[i][1] + 0.14, s * 0.34],
          [path[i + 1][0], path[i + 1][1] + 0.14, s * 0.34],
          0.05 + (i % 2) * 0.007,
          C.red,
          o,
        );
    m.box(1.3, 0, 0, 0.08, 0.28, 0.4, C.blue, HARD);
    // ladder
    for (const z of [-0.26, 0.26])
      rod(m, [-1.46, 0.04, z], [-1.42, 1.5, z], 0.035, C.red, o);
    for (let i = 0; i < 4; i++)
      m.box(
        -1.459 + i * 0.008,
        0.28 + i * 0.3,
        0,
        0.1,
        0.05,
        0.5,
        C.chrome,
        HARD,
      );
  },
  swing_set(m) {
    const o = { mat: 'plastic' as const };
    for (const x of [-1.42, 1.42]) {
      for (const s of SIDES)
        rod(
          m,
          [x, 0.07, s * 0.92],
          [x, 2.08, 0],
          0.07 - (s + 1) * 0.004,
          C.red,
          o,
        );
      rod(m, [x, 0.8, -0.55], [x, 0.8, 0.55], 0.04, C.red, o);
      if (!m.lod)
        for (const s of SIDES)
          m.cyl(x, 0, s * 0.92, 0.1, 0.09, 0.08, 8, C.dark);
    }
    rod(m, [-1.45, 2.11, 0], [1.45, 2.11, 0], 0.085, C.yellow, o);
    [C.blue, C.green].forEach((c, i) => {
      const x = i ? 0.62 : -0.62;
      for (const s of SIDES)
        m.box(x + s * 0.2, 0.5, 0, 0.028, 1.55, 0.028, C.grey, {
          mat: 'metal',
          hard: true,
        });
      m.box(x, 0.44, 0, 0.5, 0.07, 0.26, c, o);
    });
  },
  // ---------------------------------------------------------------- beach
  beach_chair(m) {
    const w = { surf: 'wood' as const, hard: true };
    for (const z of [-0.26, 0.26])
      m.box(0.1, 0.19, z, 1.32, 0.06, 0.07, C.wood, w);
    for (const x of [-0.42, 0.62])
      for (const z of [-0.255, 0.255])
        m.box(x, 0, z, 0.07, 0.2, 0.06, C.woodDark, HARD);
    const n = m.lod ? 1 : 5;
    // striped cushions: seat and raised back
    const cushion = (len: number) => {
      for (let i = 0; i < n; i++) {
        const stripe = i % 2 === 1;
        m.box(
          -len / 2 + (len / n) * (i + 0.5),
          0,
          0,
          len / n,
          0.09 - (i % 2) * 0.004,
          0.55 - (len < 0.7 ? 0.014 : 0),
          C.white,
          { paint: !stripe, hard: true },
        );
      }
    };
    m.xf(0.22, 0.24, 0, () => cushion(0.95));
    m.xf(-0.5, 0.46, 0, () => cushion(0.62), 0, 0, -0.75);
    m.box(-0.66, 0.66, 0, 0.14, 0.1, 0.4, C.white, { bevel: 0.04 });
    if (m.lod) return;
    for (const z of [-0.31, 0.31])
      m.box(0.05, 0.38, z, 0.5, 0.045, 0.07, C.wood, w);
    for (const z of [-0.305, 0.305])
      m.box(0.05, 0.2, z, 0.05, 0.18, 0.05, C.woodDark, HARD);
  },
  beach_umbrella(m) {
    m.cyl(0, 0, 0, 0.04, 0.035, 2.2, 6, C.white, { mat: 'metal' });
    stripedCone(m, 0, 1.75, 0, 0.95, 0.48, 0.14, m.lod ? 8 : 16, C.red, true);
    m.ball(0, 2.25, 0, 0.055, 0.05, 0.055, C.white, { seg: 8, rings: 4 });
    if (m.lod) return;
    // a towel in the shade
    m.box(0.25, 0, 0.45, 0.7, 0.02, 0.42, C.white, {
      surf: 'fabric',
      hard: true,
    });
    for (const x of [0.04, 0.46])
      m.box(x, 0, 0.45, 0.09, 0.025, 0.44, C.red, { paint: true, hard: true });
  },
  lifeguard_tower(m) {
    const w = { surf: 'wood' as const, hard: true };
    for (const x of SIDES)
      for (const z of SIDES)
        m.box(x * 1.0, 0, z * 0.95, 0.18, 2.0, 0.18, C.woodDark, w);
    for (const x of SIDES)
      m.xf(
        x * 1.0,
        1.0,
        0,
        () =>
          m.box(0, -0.05, 0, 0.08, 0.1, 2.3, C.woodDark, {
            hard: true,
            bottom: true,
          }),
        0,
        0.72 * x,
      );
    m.box(0, 2.0, 0, 2.5, 0.16, 2.3, C.wood, w);
    m.box(0, 2.16, -0.25, 1.7, 1.35, 1.6, C.white);
    m.box(0, 2.16, -0.25, 1.74, 0.34, 1.64, C.red, HARD);
    m.box(0, 2.75, 0.56, 1.3, 0.55, 0.03, C.glassDark, HARD);
    for (const s of SIDES)
      m.box(s * 0.86, 2.75, -0.25, 0.03, 0.55, 0.9, C.glassDark, HARD);
    m.xf(
      0,
      3.62,
      -0.12,
      () =>
        m.box(0, 0, 0, 2.3, 0.14, 2.3, C.red, {
          mat: 'plastic',
          hard: m.lod === 1,
          bottom: true,
        }),
      0,
      0.09,
    );
    m.box(1.05, 3.6, 0.85, 0.05, 0.4, 0.05, C.dark, HARD);
    m.box(1.19, 3.84, 0.85, 0.24, 0.15, 0.02, C.yellow, HARD);
    // railing, lifebuoy and ramp
    for (const x of [-1.2, 1.2]) {
      for (const z of [0.2, 1.08])
        m.box(x, 2.16, z, 0.07, 0.6, 0.07, C.white, HARD);
      m.box(x, 2.74, 0.45, 0.08, 0.07, 1.4, C.white, HARD);
    }
    m.cyl(-0.7, 2.45, 1.12, 0.27, 0.27, 0.08, m.lod ? 8 : 14, C.orange, {
      axis: 'z',
      mat: 'plastic',
    });
    if (!m.lod)
      m.cyl(-0.7, 2.45, 1.165, 0.12, 0.12, 0.02, m.lod ? 8 : 14, C.white, {
        axis: 'z',
      });
    m.xf(
      0.2,
      0,
      1.25,
      () => m.box(0, 0, 0, 0.75, 2.12, 0.09, C.wood, w),
      0,
      -0.04,
    );
    if (m.lod) return;
    for (let i = 0; i < 7; i++)
      m.box(
        0.2,
        0.25 + i * 0.27,
        1.3 - i * 0.012,
        0.8,
        0.05,
        0.05,
        C.woodDark,
        HARD,
      );
  },
  kiosk_shop(m) {
    // eight-sided stall under a striped tent roof
    m.cyl(0, 0, 0, 1.85, 1.85, 2.45, 8, C.white, { paint: true, hard: true });
    m.cyl(0, 0, 0, 1.93, 1.93, 0.25, 8, C.stone, { hard: true });
    m.cyl(0, 0.95, 0, 2.1, 2.1, 0.09, 8, C.wood, { hard: true, surf: 'wood' });
    stripedCone(m, 0, 2.45, 0, 2.3, 0.72, 0.2, 16, C.red, true);
    m.ball(0, 3.2, 0, 0.14, 0.12, 0.14, C.yellow, { seg: 8, rings: 4 });
    // hatches on the four main sides
    for (let i = 0; i < 4; i++)
      m.xf(
        0,
        0,
        0,
        () => {
          m.xf(
            0,
            0,
            0,
            () => {
              m.box(0, 1.05, 1.72, 1.05, 0.95, 0.05, C.glassDark, HARD);
              m.box(0, 2.02, 1.74, 1.2, 0.11, 0.09, C.white, HARD);
              if (m.lod) return;
              for (let k = 0; k < 4; k++)
                m.box(
                  -0.36 + k * 0.24,
                  1.04,
                  1.93,
                  0.18,
                  0.24,
                  0.06,
                  [C.yellow, C.green, C.orange, C.blue][(k + i) % 4],
                  HARD,
                );
              m.box(0, 0.45, 1.73, 0.8, 0.42, 0.03, C.cream, HARD);
            },
            Math.PI / 8,
          );
        },
        (i * Math.PI) / 2,
      );
  },
  beach_hut(m) {
    const w = { surf: 'wood' as const, hard: true };
    for (const x of SIDES)
      for (const z of SIDES)
        m.box(x * 2.2, 0, z * 1.9, 0.25, 0.6, 0.25, C.woodDark, w);
    m.box(0, 0.6, 0.2, 5.0, 0.16, 4.6, C.wood, w);
    const n = m.lod ? 4 : 8;
    for (let i = 0; i < n; i++)
      m.box(
        -2.04 + (4.08 / n) * (i + 0.5),
        0.76,
        -0.2,
        4.08 / n,
        2.1 - (i % 2) * 0.01,
        3.5,
        i % 2 ? C.white : C.red,
        { paint: i % 2 === 0, hard: true, surf: 'wood' },
      );
    m.box(0, 0.76, 1.57, 1.0, 1.65, 0.05, C.woodDark, w);
    for (const x of [-1.25, 1.25]) {
      m.box(x, 1.5, 1.57, 0.75, 0.75, 0.05, C.glass, HARD);
      m.box(x, 1.43, 1.62, 0.95, 0.09, 0.12, C.white, HARD);
    }
    // shingled roof with white barge boards
    const a = Math.atan2(1.05, 2.0);
    for (const s of SIDES)
      m.xf(
        0,
        3.25,
        -0.2 + s * 1.15,
        () =>
          m.box(0, 0, 0, 4.9 + s * 0.012, 0.14, 2.6, C.red, {
            paint: true,
            hard: true,
            surf: 'roof',
            bottom: true,
          }),
        0,
        s * a,
      );
    for (const x of [-2.02, 2.02]) {
      m.tri([x, 2.85, -1.95], [x, 2.85, 1.55], [x, 3.82, -0.2], C.white, [
        x,
        0,
        0,
      ]);
    }
    m.box(0, 3.86, -0.2, 5.0, 0.13, 0.3, C.white, HARD);
    // porch rail and a surfboard
    for (const x of m.lod ? [] : [-2.4, -1.4, 1.4, 2.4])
      m.box(x, 0.76, 2.4, 0.1, 0.7, 0.1, C.white, HARD);
    for (const x of m.lod ? [] : [-1.9, 1.9])
      m.box(x, 1.44, 2.4, 1.08, 0.09, 0.12, C.white, HARD);
    m.box(0, 0.001, 2.62, 1.3, 0.35, 0.36, C.wood, w);
    m.ball(2.25, 1.6, 1.68, 0.3, 0.95, 0.07, C.yellow, {
      seg: m.lod ? 6 : 10,
      rings: m.lod ? 4 : 8,
      mat: 'plastic',
      hard: m.lod === 1,
    });
    if (m.lod) return;
    m.box(2.25, 0.95, 1.745, 0.07, 1.3, 0.02, C.blue, HARD);
    m.cyl(-2.3, 1.2, 1.62, 0.32, 0.32, 0.09, 14, C.orange, {
      axis: 'z',
      mat: 'plastic',
    });
    m.cyl(-2.3, 1.2, 1.675, 0.15, 0.15, 0.02, 14, C.white, { axis: 'z' });
  },
  rowboat(m) {
    // hull: [x, keel, top, width]
    const cut: [number, number, number, number][] = [
      [-1.72, 0.1, 0.52, 0.94],
      [-0.9, 0, 0.48, 1.28],
      [0.2, 0, 0.48, 1.3],
      [1.1, 0.06, 0.53, 0.9],
      [1.7, 0.24, 0.63, 0.06],
    ];
    m.loft(
      cut.map(([at, y0, y1, w]) => ({ at, y: y0, h: y1 - y0, w, round: 0.55 })),
      C.red,
      { paint: true, mat: 'plastic' },
    );
    // wooden floor and a white gunwale round it
    m.loft(
      cut.map(([at, , y1, w]) => ({
        at: at * 0.94,
        y: y1 - 0.04,
        h: 0.06,
        w: w * 0.78,
        round: 0.4,
      })),
      C.wood,
      { surf: 'wood', seg: 10 },
    );
    for (const s of SIDES)
      for (let i = 0; i + 1 < cut.length; i++) {
        const [x0, , y0, w0] = cut[i];
        const [x1, , y1, w1] = cut[i + 1];
        rod(
          m,
          [x0, y0 + 0.07, s * w0 * 0.49],
          [x1, y1 + 0.07, s * w1 * 0.49],
          0.06,
          C.white,
          { mat: 'plastic' },
        );
      }
    rod(m, [-1.72, 0.59, -0.45], [-1.72, 0.59, 0.45], 0.06, C.white, {
      seg: 8,
    });
    for (const x of [-1.05, -0.15, 0.75])
      m.box(x, 0.52, 0, 0.28, 0.07, x > 0.5 ? 1.02 : 1.2, C.woodDark, {
        surf: 'wood',
        hard: m.lod === 1,
      });
    for (const s of SIDES)
      m.xf(
        -0.25,
        0.68,
        s * 0.34,
        () => {
          m.box(0, -0.02, 0, 1.9, 0.04, 0.05, C.wood, HARD);
          if (!m.lod) m.box(-1.05, -0.02, 0, 0.36, 0.035, 0.15, C.white, HARD);
        },
        s * 0.14,
      );
  },
};
