import type { CrewLivery } from '../../cars/shared/livery';
import { RIGS } from './people-body';
import type { Surf } from './people-surf';
import {
  alongOf,
  between,
  heightIn,
  mask,
  type Field,
  type Tailor,
  type Where,
} from './people-tailor';

/**
 * What is drawn on the crew's race suit: the livery's graphics as layers of colour over the garment in its rest frame,
 * painted into the suit's texture (crew-suit-paint.ts), so a design costs no triangles. A livery names its own design
 * (`CrewLivery.suit`) where the car's graphics can be carried onto a suit; the rest wear their motif. Shoulders, sleeves
 * and the middle of the chest show most: the harness covers the chest from 7 to 16 cm either side of the middle.
 */

/** A colour as CSS, or computed per point (sRGB 0..255). */
export type Paint = string | ((s: Surf, i: number) => readonly number[]);

/** One graphic: where (all fields >= 0), in what. A `dim` darkens whatever lies under it instead. */
export interface Layer {
  fields: Field[];
  color?: Paint;
  dim?: number;
}

/** The stand-up collar's piece of the suit's maps: left of this u, above this v (scripts/crew/suit.py COLLAR, YOKE). */
export const COLLAR_UV = [0.31, 0.9];

/** Measures of the suit in its rest frame (male, pelvis origin; heights are above the soles). */
function measures(t: Tailor) {
  const rig = RIGS[t.m];
  const unit = (a: number[]): number[] => {
    const l = Math.hypot(...a);
    return a.map((x) => x / l);
  };
  const cross = (a: number[], b: number[]): number[] => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const upper = unit(rig.elbow.map((x, k) => x - rig.shoulder[k]));
  const fore = unit(rig.wrist.map((x, k) => x - rig.elbow[k]));
  const inward = unit(cross(upper, fore));
  /** Both arms as the left one. */
  const armM =
    (from: number[], dir: number[], k = 1): Field =>
    (s, i) => {
      const p = s.a.pos;
      return (
        k *
        ((Math.abs(p[i * 3]) - from[0]) * dir[0] +
          (p[i * 3 + 1] + rig.hip - from[1]) * dir[1] +
          (p[i * 3 + 2] - from[2]) * dir[2])
      );
    };
  const Xs: Field = (s, i) => s.a.pos[i * 3];
  const Y: Field = heightIn(t);
  const Z: Field = (s, i) => s.a.pos[i * 3 + 2];
  return {
    rig,
    Y,
    /** Across the body, + = the figure's left; `X` from the middle either way. */
    Xs,
    X: ((s, i) => Math.abs(s.a.pos[i * 3])) as Field,
    Z,
    /** Metres round the trunk from the middle of the chest, + = to the figure's left. */
    round: ((s, i) =>
      Math.atan2(s.a.pos[i * 3], s.a.pos[i * 3 + 2] - t.torsoZ) *
      0.16) as Field,
    front: ((s, i) => s.a.nor[i * 3 + 2] * 0.05) as Field,
    /** > 0 on the outside of a leg. */
    side: ((s, i) =>
      Math.sign(s.a.pos[i * 3]) * s.a.nor[i * 3] * 0.05) as Field,
    /** Back from the wrist along the forearm. */
    upArm: armM(rig.wrist, fore, -1),
    /** Out of the plane of the arm: > 0 on its outside. */
    outer: armM(rig.shoulder, inward, -1),
    /** Across the upper arm / the forearm, + = its front. */
    acU: armM(rig.shoulder, cross(inward, upper)),
    acF: armM(rig.elbow, cross(inward, fore)),
    /** Past the elbow: < 0 on the upper arm, > 0 on the forearm. */
    elbow: armM(rig.elbow, unit(upper.map((x, k) => x + fore[k]))),
    /** Down the arm from the shoulder joint. */
    along: alongOf(t),
  };
}

const neg =
  (f: Field): Field =>
  (s, i) =>
    -f(s, i);

const rgbOf = (css: string): number[] =>
  [1, 3, 5].map((o) => parseInt(css.slice(o, o + 2), 16));

/** Colours blended along a measure: stops in ascending order. */
function ramp(m: Field, stops: [number, string][]): Paint {
  const at = stops.map(([v, c]) => [v, ...rgbOf(c)]);
  const out = [0, 0, 0];
  return (s, i) => {
    const v = m(s, i);
    let k = 1;
    while (k < at.length - 1 && v > at[k][0]) k++;
    const a = at[k - 1];
    const b = at[k];
    const f = Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0])));
    for (let c = 0; c < 3; c++) out[c] = a[c + 1] + (b[c + 1] - a[c + 1]) * f;
    return out;
  };
}

/** Inside a disc of a plane of two measures. */
const disc =
  (U: Field, V: Field, u: number, v: number, r: number): Field =>
  (s, i) =>
    r - Math.hypot(U(s, i) - u, V(s, i) - v);

/** Under a ridge line through `pts` (ascending in U): how far below it a point is. */
function under(U: Field, V: Field, pts: [number, number][]): Field {
  return (s, i) => {
    const u = U(s, i);
    let k = 1;
    while (k < pts.length - 1 && u > pts[k][0]) k++;
    const [a, b] = [pts[k - 1], pts[k]];
    const f = Math.max(0, Math.min(1, (u - a[0]) / (b[0] - a[0])));
    return a[1] + (b[1] - a[1]) * f - V(s, i);
  };
}

/**
 * A crescent in a plane of two measures, from `p` to `q`: between two arcs over that chord, one bulging `deep` to the
 * right of p -> q, one `flat` (0 = the chord itself). Pointed at both ends, widest in the middle.
 */
function lune(
  U: Field,
  V: Field,
  p: [number, number],
  q: [number, number],
  deep: number,
  flat: number,
): Field[] {
  const c = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const n = [(q[1] - p[1]) / c, -(q[0] - p[0]) / c];
  const arc = (sag: number): { x: number; y: number; r: number } => {
    const r = (c * c) / (8 * sag) + sag / 2;
    return { x: mid[0] + n[0] * (sag - r), y: mid[1] + n[1] * (sag - r), r };
  };
  const a = arc(deep);
  const inside = disc(U, V, a.x, a.y, a.r);
  if (flat < 1e-4)
    return [
      inside,
      (s, i) => (U(s, i) - p[0]) * n[0] + (V(s, i) - p[1]) * n[1],
    ];
  const b = arc(flat);
  return [inside, neg(disc(U, V, b.x, b.y, b.r))];
}

/** A tapering wedge in a plane of two measures: `wide` at `p`, a point at `q`. */
function wedge(
  U: Field,
  V: Field,
  p: [number, number],
  q: [number, number],
  wide: number,
): Field[] {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const d = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
  const t: Field = (s, i) => (U(s, i) - p[0]) * d[0] + (V(s, i) - p[1]) * d[1];
  const o: Field = (s, i) => (V(s, i) - p[1]) * d[0] - (U(s, i) - p[0]) * d[1];
  const half: Field = (s, i) => (wide / 2) * (1 - t(s, i) / len);
  return [t, (s, i) => half(s, i) - Math.abs(o(s, i))];
}

/** Collects layers, what lies on top first. */
function sheet(t: Tailor) {
  const layers: Layer[] = [];
  return {
    layers,
    /** Anywhere on the suit. */
    all(fields: Field[], color: Paint): void {
      layers.push({ fields, color });
    },
    on(where: Where, fields: Field[], color: Paint): void {
      layers.push({ fields: [...mask[where], ...fields], color });
    },
    /** The suit's own colour: under everything. */
    base(color: Paint): Layer[] {
      layers.push({ fields: [], color });
      return layers;
    },
    m: measures(t),
  };
}
type Sheet = ReturnType<typeof sheet>;

/** The raised trims of the suit (crew.ts cuts them into the cloth): where each is. */
export function suitTrims(t: Tailor): {
  epaulette: Field[];
  belt: Field[];
  flap: Field[];
} {
  const { rig, X, Y, Z, Xs, front } = measures(t);
  return {
    /** The straps a marshal pulls a driver out by. */
    epaulette: [
      ...between(X, 0.09, 0.165),
      ...between(Z, rig.shoulder[2], rig.shoulder[2] + 0.04),
      (s, i) => (s.a.nor[i * 3 + 1] - 0.3) * 0.05,
      (s, i) => Y(s, i) - rig.shoulder[1] + 0.08,
    ],
    belt: between(Y, rig.waist + 0.05, rig.waist + 0.095),
    /** The flap over the zip. */
    flap: [
      ...between(Xs, -0.011, 0.011),
      front,
      (s, i) => rig.chest + 0.04 - Y(s, i),
    ],
  };
}

// --- the motifs: what a livery without its own design wears --------------------------------------

/** A yoke over the shoulders and a band down the outside of each leg. */
function yokeAndBands(d: Sheet, color: string): void {
  const { rig, Y } = d.m;
  d.all([(s, i) => Y(s, i) - (rig.chest - 0.075)], color);
  legBand(d, color);
}

/** A band down the outside of each leg. */
const legBand = (d: Sheet, color: string, wide = 0.04): void => {
  const { X, Z, side } = d.m;
  d.on(
    'leg',
    [
      ...between(Z, -wide / 2, wide / 2),
      (s, i) => side(s, i) - 0.02,
      (s, i) => X(s, i) - 0.1,
    ],
    color,
  );
};

/** Leaning speed lines round the upper arms: [from, to] down the arm (m) and the colour of each. */
const armLines = (d: Sheet, lines: [number, number, string][]): void => {
  const { X, along, acU } = d.m;
  const ring: Field = (s, i) => along(s, i) + 0.6 * acU(s, i);
  for (const [lo, up, c] of lines)
    // Clear of the armpit, where the sleeve meets the trunk in a ragged line.
    d.on('arm', [...between(ring, lo, up), (s, i) => X(s, i) - 0.268], c);
};

const MOTIF: Record<CrewLivery['motif'], (d: Sheet, lv: CrewLivery) => void> = {
  plain(d, { second }) {
    yokeAndBands(d, second);
  },
  stripes(d, { second }) {
    // Twin stripes from the collar over the shoulder and down the outside of the arm to the cuff, and down the legs.
    const { rig, X, Y, Z, acU, acF, outer, elbow, side } = d.m;
    for (const [a, b] of [
      [-0.031, -0.007],
      [0.007, 0.031],
    ]) {
      d.on('arm', [...between(acU, a, b), outer, neg(elbow)], second);
      d.on('arm', [...between(acF, a, b), outer, elbow], second);
      d.on(
        'torso',
        [
          ...between(acU, a, b),
          (s, i) => X(s, i) - 0.095,
          (s, i) => (s.a.nor[i * 3 + 1] - 0.25) * 0.05,
          (s, i) => Y(s, i) - rig.shoulder[1] + 0.08,
        ],
        second,
      );
      d.on(
        'leg',
        [
          ...between(Z, a, b),
          (s, i) => side(s, i) - 0.02,
          (s, i) => X(s, i) - 0.1,
        ],
        second,
      );
    }
  },
  slant(d, { second, third }) {
    // Leaning bands that thin out, like speed stripes: a sash of them up the chest to one shoulder, and round the
    // upper arms.
    const { rig, Xs, Y, along, acU } = d.m;
    const a = 0.66;
    const up: Field = (s, i) =>
      (Y(s, i) - 1.19) * Math.cos(a) - Xs(s, i) * Math.sin(a);
    for (const [lo, hi, c] of [
      [0.05, 0.11, second],
      [0.008, 0.038, third],
      [-0.022, -0.004, second],
      [-0.043, -0.031, third],
      [-0.058, -0.051, second],
    ] as const)
      d.on('torso', [...between(up, lo, hi), (s, i) => Y(s, i) - rig.waist], c);
    const ring: Field = (s, i) => along(s, i) + 0.6 * acU(s, i);
    for (const [lo, hi, c] of [
      [0.06, 0.12, second],
      [0.133, 0.163, third],
      [0.175, 0.193, second],
      [0.203, 0.213, third],
    ] as const)
      d.on('arm', between(ring, lo, hi), c);
  },
  split(d, { second, third }) {
    // Two blocks of colour on a leaning line with a line of the third between them.
    const { Xs, Y } = d.m;
    const f: Field = (s, i) => Y(s, i) - 1.24 + 0.75 * Xs(s, i);
    d.all(between(f, -0.015, 0.015), third);
    d.all([f], second);
    const g: Field = (s, i) => 0.44 - Y(s, i) - 0.6 * Xs(s, i);
    d.on('leg', between(g, -0.012, 0.012), third);
    d.on('leg', [g], second);
  },
  peaks(d, { second, third }) {
    const { round, Y, upArm, acF } = d.m;
    d.all(
      [
        under(round, Y, [
          [-0.3, 1.12],
          [-0.16, 1.25],
          [-0.05, 1.15],
          [0.06, 1.28],
          [0.18, 1.14],
          [0.3, 1.22],
        ]),
      ],
      second,
    );
    d.all(
      [
        under(round, Y, [
          [-0.3, 1.2],
          [-0.1, 1.31],
          [0, 1.2],
          [0.12, 1.32],
          [0.3, 1.18],
        ]),
      ],
      third,
    );
    d.on(
      'arm',
      [
        under(acF, upArm, [
          [-0.05, 0.2],
          [0, 0.27],
          [0.05, 0.19],
        ]),
      ],
      second,
    );
  },
  swoosh(d, { second, third }) {
    const { Xs, Y, acU, along } = d.m;
    const p: [number, number] = [-0.18, 1.12];
    const q: [number, number] = [0.2, 1.41];
    d.on('torso', lune(Xs, Y, p, q, 0.075, 0.03), second);
    d.on('torso', lune(Xs, Y, p, q, 0.094, 0.084), third);
    d.on('torso', lune(Xs, Y, p, q, 0.112, 0.105), second);
    d.on(
      'arm',
      lune(acU, along, [-0.04, 0.02], [0.04, 0.215], 0.034, 0.008),
      second,
    );
    d.on(
      'arm',
      lune(acU, along, [-0.04, 0.02], [0.04, 0.215], 0.05, 0.042),
      third,
    );
    legBand(d, second);
  },
  checker(d, { second, third }) {
    // A band of checkers across the chest and round the upper arms, under a yoke of the second colour.
    const { Xs, Y, acU, along } = d.m;
    const w = 0.04;
    for (const [lo, up] of [
      [1.222, 1.229],
      [1.321, 1.328],
    ])
      d.on('torso', between(Y, lo, up), third);
    for (let r = 0; r < 2; r++)
      for (let k = -5; k < 5; k++)
        if ((k + r) & 1)
          d.on(
            'torso',
            [
              ...between(Y, 1.235 + r * w, 1.235 + (r + 1) * w),
              ...between(Xs, k * w, (k + 1) * w),
            ],
            second,
          );
    const h = 0.034;
    for (const [lo, up] of [
      [0.088, 0.094],
      [0.174, 0.18],
    ])
      d.on('arm', between(along, lo, up), third);
    for (let r = 0; r < 2; r++)
      for (let k = -2; k < 2; k++)
        if ((k + r) & 1)
          d.on(
            'arm',
            [
              ...between(along, 0.1 + r * h, 0.1 + (r + 1) * h),
              ...between(acU, k * 0.03, (k + 1) * 0.03),
            ],
            second,
          );
    yokeAndBands(d, second);
  },
};

// --- the designs of single liveries ---------------------------------------------------------------

export type SuitId =
  | 'diagonal'
  | 'blocks-band'
  | 'disc'
  | 'white-roof'
  | 'wedges'
  | 'mountains'
  | 'blades'
  | 'bars'
  | 'crescent'
  | 'fade'
  | 'pinstripes';

/** Returns the suit's own colour. */
const DESIGN: Record<SuitId, (d: Sheet, lv: CrewLivery) => Paint> = {
  /** White in front, red behind a leaning edge with a silver and a black band along it. */
  diagonal(d, { main, second, third }) {
    const { Xs, Y, along, acU } = d.m;
    const SILVER = '#a9adb3';
    // The edge climbs from the figure's right hip to the left shoulder.
    const cut: Field = (s, i) => (Y(s, i) - 1.2) * 0.8 - Xs(s, i) * 0.6 - 0.005;
    d.on('torso', between(cut, -0.001, 0.02), SILVER);
    d.on('torso', between(cut, 0.03, 0.055), third);
    d.on('torso', [neg(cut)], second);
    const ring: Field = (s, i) => along(s, i) + 0.8 * acU(s, i);
    const clear: Field = (s, i) => d.m.X(s, i) - 0.268;
    d.on('arm', [...between(ring, 0.1, 0.125), clear], third);
    d.on('arm', [...between(ring, 0.135, 0.153), clear], SILVER);
    d.on('arm', [(s, i) => ring(s, i) - 0.153], second);
    d.on('leg', [], second);
    return main;
  },
  /** A wide band low down and three leaning blocks on one shoulder and hip. */
  'blocks-band'(d, { main, second, third }) {
    const { Xs, Y, along, acU, elbow } = d.m;
    const RED = '#c8141c';
    const GREY = '#8d9096';
    const lean: Field = (s, i) => Xs(s, i) + 0.55 * (Y(s, i) - 1.3);
    const blocks = [
      [0.03, 0.075, third],
      [0.085, 0.12, GREY],
      [0.13, 0.17, RED],
    ] as const;
    for (const [lo, up, c] of blocks)
      d.on('torso', [...between(lean, lo, up), (s, i) => Y(s, i) - 1.24], c);
    const ring: Field = (s, i) => along(s, i) - 0.9 * acU(s, i);
    for (const [lo, up, c] of [
      [0.07, 0.11, third],
      [0.118, 0.15, GREY],
      [0.158, 0.195, RED],
    ] as const)
      d.on('arm', [...between(ring, lo, up), (s, i) => d.m.X(s, i) - 0.268], c);
    d.on('arm', [elbow], second);
    d.on('torso', [(s, i) => 1.13 - Y(s, i)], second);
    d.on('leg', [], second);
    return main;
  },
  /** Blue ahead of a leaning line, red behind it, and the big yellow disc where they meet. */
  disc(d, { main, second, third }) {
    const { Xs, Y, along, acU, outer } = d.m;
    const GOLD = '#f2b01c';
    d.on('torso', [disc(Xs, Y, 0, 1.22, 0.105), d.m.front], GOLD);
    d.on('arm', [disc(acU, along, 0, 0.11, 0.045), outer], GOLD);
    const cut: Field = (s, i) => Y(s, i) - 1.2 + 0.85 * Xs(s, i);
    d.all(between(cut, -0.008, 0.008), third);
    d.on('torso', [cut], second);
    d.on('arm', [(s, i) => 0.17 - along(s, i)], second);
    d.on('leg', [(s, i) => 0.4 - Y(s, i)], second);
    return main;
  },
  /** A white roof over the shoulders, the red and blue of the flanks split by a white line. */
  'white-roof'(d, { main, second, third }) {
    const { rig, Xs, Y, X, along, elbow } = d.m;
    const WHITE = '#f1f2f4';
    const roof: Field = (s, i) => Y(s, i) - 1.375 + 0.12 * X(s, i);
    d.on('torso', [roof], WHITE);
    d.on('torso', [(s, i) => roof(s, i) + 0.02], third);
    d.on('torso', [(s, i) => roof(s, i) + 0.038], '#e8561c');
    d.on('arm', [(s, i) => 0.05 - along(s, i)], WHITE);
    d.on('arm', between(along, 0.05, 0.068), third);
    const cut: Field = (s, i) => rig.waist + 0.13 - Y(s, i) - 0.75 * Xs(s, i);
    d.on('torso', between(cut, -0.014, 0), WHITE);
    d.on('torso', [cut], second);
    d.on('arm', between(elbow, -0.014, 0), WHITE);
    d.on('arm', [elbow], second);
    d.on(
      'leg',
      between((s, i) => 0.56 - Y(s, i), -0.016, 0),
      WHITE,
    );
    d.on('leg', [(s, i) => 0.56 - Y(s, i)], second);
    return main;
  },
  /** White with a grey flank and long red wedges rising across it. */
  wedges(d, { main, second, third }) {
    const { Xs, Y, X, round, along, acU, elbow, side, Z } = d.m;
    d.on('torso', wedge(round, Y, [-0.26, 1.08], [0.2, 1.36], 0.075), second);
    d.on('torso', wedge(round, Y, [-0.24, 1.205], [0.1, 1.38], 0.022), second);
    d.on('torso', wedge(round, Y, [-0.14, 1.04], [0.24, 1.22], 0.022), third);
    d.on(
      'torso',
      [(s, i) => 1.19 - Y(s, i) + 0.5 * Xs(s, i), (s, i) => X(s, i) - 0.085],
      third,
    );
    d.on('arm', wedge(acU, along, [0, 0.02], [0.03, 0.24], 0.06), second);
    d.on('arm', [elbow], third);
    d.on('arm', between(elbow, -0.014, 0), second);
    d.on('leg', wedge(Z, Y, [-0.05, 0.16], [0.07, 0.75], 0.07), second);
    d.on('leg', [(s, i) => side(s, i) - 0.035], third);
    return main;
  },
  /** A mountain range right round the suit: pale peaks behind, darker ones in front, a green valley at the hem. */
  mountains(d, { main, second, third }) {
    const { round, Y, upArm, acF, Z } = d.m;
    const BLUE = '#1d5fb4';
    const GREEN = '#1f9a55';
    /** Jagged ridge lines every few cm round the trunk. */
    const ridge = (base: number, heights: number[]): [number, number][] =>
      heights.map((h, k) => [-0.5 + (k / (heights.length - 1)) * 1, base + h]);
    const peaks: [string, [number, number][]][] = [
      [
        second,
        ridge(
          1.04,
          [
            0.03, 0.1, 0.02, 0.08, 0, 0.11, 0.03, 0.06, 0.01, 0.09, 0.02, 0.12,
            0.01, 0.07, 0, 0.1, 0.03,
          ],
        ),
      ],
      [
        BLUE,
        ridge(
          1.08,
          [
            0.06, 0.01, 0.11, 0.03, 0.13, 0.02, 0.09, 0.04, 0.14, 0.03, 0.08, 0,
            0.12, 0.02, 0.1, 0.03, 0.07,
          ],
        ),
      ],
      [
        third,
        ridge(
          1.14,
          [
            0.02, 0.13, 0.04, 0.09, 0.02, 0.15, 0.05, 0.14, 0.03, 0.16, 0.04,
            0.1, 0.02, 0.14, 0.05, 0.11, 0.02,
          ],
        ),
      ],
    ];
    for (const [color, pts] of peaks)
      d.on('torso', [under(round, Y, pts)], color);
    d.on('arm', [(s, i) => 0.13 - upArm(s, i)], GREEN);
    const cuff = (color: string, pts: [number, number][]): void =>
      d.on('arm', [under(acF, upArm, pts)], color);
    cuff(second, [
      [-0.06, 0.2],
      [-0.03, 0.16],
      [0, 0.23],
      [0.03, 0.17],
      [0.06, 0.21],
    ]);
    cuff(BLUE, [
      [-0.06, 0.18],
      [-0.02, 0.25],
      [0.01, 0.19],
      [0.04, 0.25],
      [0.06, 0.18],
    ]);
    cuff(third, [
      [-0.06, 0.22],
      [-0.04, 0.29],
      [-0.01, 0.2],
      [0.02, 0.3],
      [0.06, 0.2],
    ]);
    d.on('leg', [(s, i) => 0.2 - Y(s, i)], GREEN);
    const leg = (color: string, base: number, k: number): void =>
      d.on(
        'leg',
        [
          under(Z, Y, [
            [-0.12, base],
            [-0.06, base + 0.13 * k],
            [-0.01, base + 0.02],
            [0.04, base + 0.17 * k],
            [0.12, base],
          ]),
        ],
        color,
      );
    leg(second, 0.24, 0.8);
    leg(BLUE, 0.3, 1);
    leg(third, 0.36, 1.2);
    return main;
  },
  /** A black blade sweeping up across the suit, a blue line over it and a silver one under it. */
  blades(d, { main, second, third }) {
    const { Xs, Y, Z } = d.m;
    const SILVER = '#c3c7cc';
    const p: [number, number] = [-0.22, 1.06];
    const q: [number, number] = [0.22, 1.39];
    d.on('torso', lune(Xs, Y, p, q, 0.082, 0.008), second);
    d.on('torso', lune(Xs, Y, [-0.22, 1.1], [0.22, 1.43], 0.078, 0.05), third);
    d.on('torso', lune(Xs, Y, p, q, 0.11, 0.094), SILVER);
    armLines(d, [
      [0.098, 0.11, third],
      [0.12, 0.175, second],
      [0.185, 0.198, SILVER],
    ]);
    d.on('leg', wedge(Z, Y, [-0.01, 0.62], [0.04, 0.12], 0.08), second);
    legBand(d, third, 0.02);
    return main;
  },
  /** Level bars shading from dark to bright, cut through by two leaning gaps in the suit's own colour. */
  bars(d, { main, second, third }) {
    const { Xs, Y, round, along, side } = d.m;
    const lean: Field = (s, i) => round(s, i) - 0.45 * (Y(s, i) - 1.2);
    const tone = ramp(round, [
      [-0.2, third],
      [0.2, second],
    ]);
    const gaps = (f: Field): void => {
      d.on('torso', [...between(f, -0.012, 0.022)], main);
    };
    gaps(lean);
    gaps((s, i) => lean(s, i) + 0.11);
    const bars = [
      [1.06, 0.012],
      [1.09, 0.02],
      [1.127, 0.024],
      [1.168, 0.024],
      [1.209, 0.022],
      [1.247, 0.016],
      [1.278, 0.01],
    ];
    for (const [y, h] of bars) d.on('torso', [...between(Y, y, y + h)], tone);
    for (const [k, [, h]] of bars.slice(1, 6).entries())
      d.on(
        'arm',
        between(along, 0.07 + k * 0.034, 0.07 + k * 0.034 + h * 0.8),
        k & 1 ? second : third,
      );
    for (const [y, h] of bars.slice(1, 5))
      d.on(
        'leg',
        [...between(Y, y - 0.62, y - 0.62 + h), (s, i) => side(s, i) - 0.02],
        ramp(Xs, [
          [-0.2, third],
          [0.2, second],
        ]),
      );
    return main;
  },
  /** The big crescent round the right of the chest with its three lines running back up to the left shoulder. */
  crescent(d, { main, second, third }) {
    const { round, Y } = d.m;
    // Measured round the trunk, so the belly lies on the figure's right flank, past the harness.
    const low: [number, number] = [0.04, 1.045];
    const tip: [number, number] = [-0.04, 1.37];
    d.on('torso', lune(round, Y, low, tip, 0.23, 0.14), second);
    d.on('torso', lune(round, Y, low, tip, 0.248, 0.23), third);
    for (const [from, to, w] of [
      [-0.14, 1.345, 0.062],
      [-0.18, 1.275, 0.048],
      [-0.19, 1.2, 0.036],
    ])
      d.on('torso', wedge(round, Y, [from, to], [0.27, to + 0.12], w), second);
    armLines(d, [
      [0.102, 0.148, second],
      [0.158, 0.165, third],
      [0.175, 0.2, second],
      [0.214, 0.226, second],
    ]);
    legBand(d, second);
    return main;
  },
  /** Ice blue at the shoulders through blue and violet to magenta at the feet, torn by dark splinters. */
  fade(d, { second }) {
    const { Xs, Y, along, acU, round, Z } = d.m;
    const slope: Field = (s, i) => Y(s, i) + 0.45 * Xs(s, i);
    const stops: [number, string][] = [
      [0.15, '#bb30d0'],
      [0.6, '#8d30ca'],
      [0.95, '#4343cf'],
      [1.18, '#2f6be0'],
      [1.34, '#22a3e8'],
      [1.48, '#7bdcf2'],
    ];
    const tone = ramp(slope, stops);
    const yoke: Field = (s, i) => Y(s, i) - 1.43 - 0.1 * Xs(s, i);
    d.on('torso', [yoke], second);
    // Splinters in from the sides, leaning.
    for (const [u, v, len, w] of [
      [-0.26, 1.34, 0.2, 0.035],
      [-0.27, 1.25, 0.24, 0.045],
      [-0.26, 1.15, 0.18, 0.038],
      [-0.25, 1.07, 0.22, 0.03],
      [0.27, 1.29, 0.19, 0.04],
      [0.26, 1.18, 0.23, 0.045],
      [0.27, 1.08, 0.16, 0.03],
      [-0.08, 1.02, 0.16, 0.028],
    ]) {
      const to = u < 0 ? 1 : -1;
      d.on(
        'torso',
        wedge(round, Y, [u, v], [u + to * len * 0.85, v + len * 0.42], w),
        second,
      );
    }
    for (const [u, v, len, w] of [
      [0.06, 0.05, 0.14, 0.03],
      [-0.06, 0.09, 0.16, 0.034],
      [0.05, 0.14, 0.12, 0.026],
      [-0.05, 0.19, 0.13, 0.024],
    ])
      d.on(
        'arm',
        wedge(acU, along, [u, v], [u - Math.sign(u) * 0.07, v - len * 0.5], w),
        second,
      );
    for (const [u, v, len, w] of [
      [-0.08, 0.62, 0.17, 0.04],
      [-0.08, 0.5, 0.2, 0.048],
      [-0.08, 0.37, 0.15, 0.036],
      [-0.08, 0.24, 0.17, 0.03],
    ])
      d.on(
        'leg',
        wedge(Z, Y, [u, v], [u + len * 0.8, v + len * 0.55], w),
        second,
      );
    return tone;
  },
  /** Navy with a bright chevron on the chest and white pinstripes leaning across one side down to a red hem. */
  pinstripes(d, { main, second, third }) {
    const { Y, X, round, along, acU, elbow } = d.m;
    const RED = '#c8141c';
    const v: Field = (s, i) => Y(s, i) - 1.2 - 1.1 * X(s, i);
    for (const [lo, up] of [
      [0.052, 0.082],
      [0.03, 0.042],
      [0.012, 0.02],
    ])
      d.on('torso', [...between(v, lo, up), d.m.front], third);
    const lean: Field = (s, i) =>
      round(s, i) * 0.8 - (Y(s, i) - 1.1) * 0.6 - 0.02;
    // Ever wider stripes that close up into white.
    let at = 0;
    for (const [gap, wide] of [
      [0.018, 0.004],
      [0.015, 0.007],
      [0.012, 0.01],
      [0.01, 0.014],
      [0.007, 0.018],
    ]) {
      at += gap;
      d.on('torso', [...between(lean, at, at + wide)], second);
      at += wide;
    }
    d.on('torso', [(s, i) => lean(s, i) - at - 0.008], second);
    const ring: Field = (s, i) => along(s, i) + 0.7 * acU(s, i);
    for (const [lo, up] of [
      [0.08, 0.086],
      [0.1, 0.112],
      [0.124, 0.144],
    ])
      d.on('arm', between(ring, lo, up), second);
    d.on('arm', between(elbow, 0.02, 0.05), third);
    d.on('leg', [(s, i) => 0.17 - Y(s, i)], RED);
    for (const [y, h] of [
      [0.19, 0.035],
      [0.245, 0.024],
      [0.29, 0.014],
      [0.325, 0.007],
    ])
      d.on(
        'leg',
        [...between((s, i) => Y(s, i) - 0.4 * d.m.Z(s, i), y, y + h)],
        second,
      );
    legBand(d, third, 0.022);
    return main;
  },
};

/** The layers of a livery's suit, what lies on top first; the last is the suit's own colour. */
export function suitLayers(t: Tailor, lv: CrewLivery): Layer[] {
  const d = sheet(t);
  const { epaulette, belt, flap } = suitTrims(t);
  const { main, second, third, motif, suit } = lv;
  // The stand-up collar.
  d.all(
    [
      (s, i) => COLLAR_UV[0] - s.a.uv![i * 2],
      (s, i) => s.a.uv![i * 2 + 1] - COLLAR_UV[1],
    ],
    motif === 'plain' ? shadeOf(second, 0.9) : third,
  );
  // The flap darkens what runs over it; so does the belt, unless the livery's stripes dress it.
  d.layers.push({ fields: [...mask.torso, ...flap], dim: 0.8 });
  if (motif !== 'stripes' || suit) d.on('torso', epaulette, third);
  if (motif === 'stripes' && !suit) d.on('torso', belt, third);
  else d.layers.push({ fields: [...mask.torso, ...belt], dim: 0.82 });
  if (suit) return d.base(DESIGN[suit](d, lv));
  MOTIF[motif](d, lv);
  return d.base(main);
}

const shadeOf = (css: string, k: number): string =>
  `#${rgbOf(css)
    .map((c) =>
      Math.round(c * k)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
