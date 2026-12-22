import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Line3,
  Matrix4,
  Quaternion,
  Ray,
  Vector3,
  type Material,
} from 'three';
import { merge } from '../../engine/geo';
import {
  colorGap,
  plainCrew,
  type CrewLivery,
  type CrewMotif,
} from '../../cars/shared/livery';
import type { Cockpit } from '../../cars/shared/types';
import { fitted, wheelAt } from '../../cars/shared/cockpit';
import {
  camLock,
  gripGlove,
  knuckles,
  notes,
  NOTES_TOP,
  tubeAlong,
  slab,
  strap,
  type Grip,
} from './crew-gear';
import { racingBoots } from './crew-boots';
import { helmet, HELMET_BACK, HELMET_POST, HELMET_TOP } from './crew-helmet';
import { suitSurf } from './crew-suit';
import { CREW_SUIT } from '../../engine/crew-suit.data';
import {
  BONE,
  BONES,
  bodyRig,
  pose as poseBones,
  RIGS,
  skinPoints,
  widen,
  type BodyModel,
  type BodyPose,
} from './people-body';
import { GLOVE, HAT, REFLECT, RIB, mapCell, tag } from './people-parts';
import { clipAll, field, join, offset, posed, type Surf } from './people-surf';
import {
  alongOf,
  between,
  heightIn,
  smooth,
  split,
  splitIn,
  tailor,
  type Field,
  type Piece,
  type SplitOpts,
  type Tailor,
  type Where,
} from './people-tailor';
import type { AssetBuilder } from '../types';
import { TEAMS } from './teams';

/**
 * The crew in a rally car: the driver with both hands on the wheel, the co-driver with the pace notes, strapped into
 * the seats of one car. Built for that car's cockpit (`Cockpit`, measured on its model: seats, steering wheel, roof)
 * in the car's own frame (y = 0 the ground, +Z the nose, +X the car's left), so game/car-crew.ts adds it to the body
 * as it is. The figure is the people kit's base body in a race suit cut from it (people-tailor.ts), posed by reach:
 * hips in the seat, back along the backrest, the arms bent to wherever the wheel is. What makes it a rally crew is
 * worn over that: helmet (crew-helmet.ts), head restraint and six-point harness, gloves closed round the rim
 * (crew-gear.ts).
 */

export interface CrewParams {
  cockpit: Cockpit;
  /** What the crew wears with the car's livery: the colours and the motif of suit and helmet. */
  livery: CrewLivery;
  /**
   * The figures come as rigs to pose (`driverPose`: hands turning the wheel; `codriverPose`) and not in one pose: in
   * the figure's rest frame, with skin weights on `DRIVER_BONES`.
   */
  rigged?: boolean;
}

/** What a part is drawn with: the people atlas (cloth and matt gear), a glossy paint (helmet shells and visors). */
export type CrewLook = 'atlas' | 'crew_suit' | 'crew_gloss';

export interface CrewPart {
  geometry: BufferGeometry;
  look: CrewLook;
}

const MODEL: BodyModel = 'male';
/** Hip joint above the cushion and ahead of the backrest of someone sat in a seat (m). */
const HIP_UP = 0.085;
/** The same on a cushion pressed down as far as it goes. */
const HIP_LOW = 0.045;
/** Where the back meets a backrest, in the body's frame (pelvis origin): [y, z] of the seat and the shoulder blades. */
const BACK: [number, number][] = [
  [0.03, -0.132],
  [0.47, -0.153],
];
/** Size of the figure against the base body (a tall one): a driver of average height. */
const SCALE = 0.96;
/** How straight the arms reach for the wheel at most (1 = straight) while the seat can still move forward. */
const REACH = 0.9;
/** How far forward of the model's seat a driver may sit for that (m): little, the wheel comes to the driver instead. */
const SLIDE = 0.04;
/** Upper arms of the crew against the base body's (which are short for a seated reach). */
const ARM = 1.18;
/** How far a driver sits up from the slouch to reach the wheel (rad). */
const SIT_UP = 0.14;
/** The lowest the pace notes are held above the hips: on the thighs. */
const LAP = 0.2;
/** The wrist to the knuckles (people-body.ts poses a hand this far past the wrist). */
const HAND = 0.085;
/** The middle of the body's wrist from its wrist joint (rest frame, left arm). */
const WRIST_OFF = [-0.021, 0.008, 0.027];
/** How small a figure may get to fit under a low roof: under that it sinks into the seat instead. */
const MIN_SCALE = 0.9;
const HEADROOM = 0.02;
/** Radius of a steering wheel's rim. */
const RIM = 0.016;
const CARBON = '#1c1d20';
/** Harness webbing: the one that shows best on the suit. */
const WEBBING = ['#b8202a', '#1d3f9c', '#18191c'];
const GLOVE_COLOR = '#1a1b1f';
const BALACLAVA = '#d6d4cb';

const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

const shade = (css: string, k: number): string =>
  `#${new Color(css).multiplyScalar(k).getHexString()}`;

/** The harness webbing that shows best on a suit of these colours. */
/** A piece of the suit in its colour, for the vertex colours. */
function withColor(s: Surf, color: string): Surf {
  const c = new Color(color);
  const out = new Float32Array(s.n * 3);
  for (let i = 0; i < s.n; i++) out.set([c.r, c.g, c.b], i * 3);
  return { ...s, a: { ...s.a, color: out } };
}

const webbingOn = (lv: CrewLivery): string =>
  WEBBING.reduce((best, x) => {
    const d = (y: string): number =>
      Math.min(colorGap(y, lv.main), colorGap(y, lv.second));
    return d(x) > d(best) ? x : best;
  });

/** The elbow / knee of a two-bone limb from `from` reaching `to`, bent towards `pole`. */
function reach(
  from: Vector3,
  to: Vector3,
  l1: number,
  l2: number,
  pole: Vector3,
): { up: Vector3; low: Vector3; mid: Vector3; end: Vector3 } {
  const d = to.clone().sub(from);
  const len = Math.min(
    l1 + l2 - 1e-4,
    Math.max(Math.abs(l1 - l2) + 1e-4, d.length()),
  );
  d.normalize();
  const a = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  const mid = from.clone().addScaledVector(d, a).addScaledVector(p, h);
  const end = from.clone().addScaledVector(d, len);
  return {
    up: mid.clone().sub(from).normalize(),
    low: end.clone().sub(mid).normalize(),
    mid,
    end,
  };
}

/** The body's surface in the rest frame (pelvis origin), for what lies on it. */
function surface(t: Tailor) {
  const s = t.cloth.s;
  const p = s.a.pos;
  const arm = s.a.arm;
  const neckY = RIGS[t.m].neck[0] - RIGS[t.m].hip - 0.03;
  const pick = (
    ok: (x: number, y: number, z: number) => boolean,
    score: (x: number, y: number, z: number) => number,
  ): number => {
    let best = -1;
    let bs = -Infinity;
    for (let i = 0; i < s.n; i++) {
      if (arm[i] > 0.6) continue;
      const x = p[i * 3];
      const y = p[i * 3 + 1];
      const z = p[i * 3 + 2];
      if (!ok(x, y, z)) continue;
      const sc = score(x, y, z);
      if (sc > bs) {
        bs = sc;
        best = i;
      }
    }
    return best;
  };
  return {
    /** Front (dir 1) or back (-1) of the torso at (x, y). */
    z(x: number, y: number, dir = 1): number {
      for (const win of [0.018, 0.035, 0.07]) {
        // On that side of it: a coarse mesh may have only a point of the other side this near.
        const i = pick(
          (px, py, pz) =>
            Math.abs(px - x) < win &&
            Math.abs(py - y) < win &&
            (pz - t.torsoZ) * dir > 0,
          (_x, _y, pz) => pz * dir,
        );
        if (i >= 0) return p[i * 3 + 2];
      }
      return t.torsoZ + dir * t.torsoB;
    },
    /** Top of the shoulder at x: its height and where it is front to back. */
    top(x: number): { y: number; z: number } {
      const i = pick(
        (px, py) => Math.abs(px - x) < 0.02 && py < neckY,
        (_x, py) => py,
      );
      // Its crest is a fifth of the way back (the highest point of a coarse mesh can be anywhere on it).
      const y = p[i * 3 + 1];
      const back = this.z(x, y - 0.03, -1);
      return { y, z: back + 0.79 * (this.z(x, y - 0.03) - back) };
    },
    /** Bone weights of the body next to a point. */
    weights(at: Vector3): Float32Array {
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < s.n; i++) {
        const d =
          (p[i * 3] - at.x) ** 2 +
          (p[i * 3 + 1] - at.y) ** 2 +
          (p[i * 3 + 2] - at.z) ** 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      return s.a.w.subarray(best * BONES, best * BONES + BONES);
    },
  };
}

/** A mountain in a plane of two measures: under both slopes (`k` = rise over run) of a peak at (u0, v0). */
const peakOf = (
  U: Field,
  V: Field,
  u0: number,
  v0: number,
  k: number,
): Field[] => [
  (s, i) => v0 - V(s, i) - k * (U(s, i) - u0),
  (s, i) => v0 - V(s, i) + k * (U(s, i) - u0),
];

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
  const inside: Field = (s, i) =>
    a.r - Math.hypot(U(s, i) - a.x, V(s, i) - a.y);
  if (flat < 1e-4)
    return [
      inside,
      (s, i) => (U(s, i) - p[0]) * n[0] + (V(s, i) - p[1]) * n[1],
    ];
  const b = arc(flat);
  return [inside, (s, i) => Math.hypot(U(s, i) - b.x, V(s, i) - b.y) - b.r];
}

/**
 * A race suit: close-cut overalls in the livery's main colour that carry its motif in the other two - on the shoulders
 * and sleeves first (what shows through the glass), then on the chest and legs. Matching, not a copy of the car: the
 * stripes, the split, the mountains come back as a suit maker would cut them. Every graphic is a straight or circular
 * cut of the cloth in its rest frame (people-tailor.ts `split`), so its edges are sharp at any mesh density.
 */
function raceSuit(t: Tailor, lv: CrewLivery, hi: boolean): Piece[] {
  const rig = RIGS[t.m];
  const { main, second, third, motif } = lv;
  const Y = heightIn(t);
  const Xs: Field = (s, i) => s.a.pos[i * 3];
  const X: Field = (s, i) => Math.abs(s.a.pos[i * 3]);
  const Z: Field = (s, i) => s.a.pos[i * 3 + 2];
  const front: Field = (s, i) => s.a.nor[i * 3 + 2] * 0.05;
  const neg =
    (f: Field): Field =>
    (s, i) =>
      -f(s, i);
  let out: Piece[] = [{ s: suitSurf(t.lod), color: main, cell: -1 }];
  // A cut is never cut again, so what lies on top is cut first.
  const all = (f: Field[], color: string, o: SplitOpts = {}): void => {
    out = split(out, f, { color, fixed: true, ...o });
  };
  const on = (
    where: Where,
    f: Field[],
    color: string,
    o: SplitOpts = {},
  ): void => {
    out = splitIn(out, { [where]: f }, { color, fixed: true, ...o });
  };

  // The arms' own measures (both arms as the left one): along and across the upper arm and the forearm.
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
  /** Back from the wrist along the forearm. */
  const upArm = armM(rig.wrist, fore, -1);
  /** Out of the plane of the arm: > 0 on its outside. */
  const outer = armM(rig.shoulder, inward, -1);
  /** Across the upper arm / the forearm, + = its front. */
  const acU = armM(rig.shoulder, cross(inward, upper));
  const acF = armM(rig.elbow, cross(inward, fore));
  /** Past the elbow: < 0 on the upper arm, > 0 on the forearm. */
  const elbow = armM(rig.elbow, unit(upper.map((x, k) => x + fore[k])));
  const along = alongOf(t);

  // The gauntlets of the gloves over the ends of the sleeves, a band of trim round their edge: cut square to the
  // forearm, measured back from the wrist.
  on('arm', [(s, i) => 0.1 - upArm(s, i)], GLOVE_COLOR, {
    cell: GLOVE,
    raise: 0.005,
    slope: 0.004,
  });
  on('arm', [(s, i) => 0.116 - upArm(s, i)], third, {
    cell: GLOVE,
    raise: 0.005,
    slope: 0.004,
  });
  // The stand-up collar.
  on(
    'torso',
    [
      (s, i) => COLLAR_UV[0] - s.a.uv![i * 2],
      (s, i) => s.a.uv![i * 2 + 1] - COLLAR_UV[1],
    ],
    motif === 'plain' ? shade(second, 0.9) : third,
  );
  // Epaulettes: the straps a marshal pulls a driver out by.
  if (motif !== 'stripes')
    on(
      'torso',
      [
        ...between(X, 0.09, 0.165),
        ...between(Z, rig.shoulder[2], rig.shoulder[2] + 0.04),
        (s, i) => (s.a.nor[i * 3 + 1] - 0.3) * 0.05,
        (s, i) => Y(s, i) - rig.shoulder[1] + 0.08,
      ],
      third,
      { raise: 0.005, slope: 0.006 },
    );
  // The belt of the suit.
  const under = motif === 'peaks' ? second : main;
  on(
    'torso',
    between(Y, rig.waist + 0.05, rig.waist + 0.095),
    motif === 'stripes' ? third : shade(under, 0.82),
    { raise: 0.003 },
  );
  /** Yoke over the shoulders, front and back. */
  const yoke: Field = (s, i) => Y(s, i) - (rig.chest - 0.075);
  /** Knee to ankle: a band down the outside of each leg. */
  const legBand = (color: string): void =>
    on(
      'leg',
      [(s, i) => (Math.sign(Xs(s, i)) * s.a.nor[i * 3] - 0.9) * 0.05],
      color,
    );

  switch (motif) {
    case 'plain':
      all([yoke], second);
      legBand(second);
      break;
    case 'stripes': {
      // Twin stripes from the collar over the shoulder and down the outside of the arm to the cuff, and down the legs.
      for (const [a, b] of [
        [-0.031, -0.007],
        [0.007, 0.031],
      ]) {
        on('arm', [...between(acU, a, b), outer, neg(elbow)], second);
        on('arm', [...between(acF, a, b), outer, elbow], second);
        on(
          'torso',
          [
            ...between(acU, a, b),
            (s, i) => X(s, i) - 0.095,
            (s, i) => (s.a.nor[i * 3 + 1] - 0.25) * 0.05,
            (s, i) => Y(s, i) - rig.shoulder[1] + 0.08,
          ],
          second,
        );
        // One stripe down each leg from further off: two cost more triangles than they show.
        if (hi || a < 0)
          on(
            'leg',
            [
              ...between(Z, a, b),
              (s, i) => (Math.sign(Xs(s, i)) * s.a.nor[i * 3] - 0.4) * 0.05,
              (s, i) => X(s, i) - 0.1,
            ],
            second,
          );
      }
      break;
    }
    case 'slant': {
      // Leaning bands that thin out, like speed stripes: a sash of them up the chest to one shoulder, and round the
      // upper arms.
      const a = 0.66;
      const d: Field = (s, i) =>
        (Y(s, i) - 1.19) * Math.cos(a) - Xs(s, i) * Math.sin(a);
      const sash: [number, number, string][] = [
        [0.05, 0.11, second],
        [0.008, 0.038, third],
        [-0.022, -0.004, second],
        [-0.043, -0.031, third],
        [-0.058, -0.051, second],
      ];
      // The thinnest of them on the close-up mesh only.
      for (const [lo, up, c] of sash.slice(0, hi ? 5 : 3))
        on('torso', [...between(d, lo, up), (s, i) => Y(s, i) - rig.waist], c);
      const ring: Field = (s, i) => along(s, i) + 0.6 * acU(s, i);
      const rings: [number, number, string][] = [
        [0.06, 0.12, second],
        [0.133, 0.163, third],
        [0.175, 0.193, second],
        [0.203, 0.213, third],
      ];
      for (const [lo, up, c] of rings.slice(0, hi ? 4 : 3))
        on('arm', between(ring, lo, up), c);
      break;
    }
    case 'split': {
      // Two blocks of colour on a leaning line with a line of the third between them: one shoulder and its sleeve, and
      // the lower legs the other way.
      const f: Field = (s, i) => Y(s, i) - 1.24 + 0.75 * Xs(s, i);
      all(between(f, -0.015, 0.015), third);
      all([f], second);
      const g: Field = (s, i) => 0.44 - Y(s, i) - 0.6 * Xs(s, i);
      on('leg', between(g, -0.012, 0.012), third);
      on('leg', [g], second);
      break;
    }
    case 'peaks': {
      // A mountain range: the second colour from the legs up to a ridge across the chest, the third as the higher range
      // behind it; the same at the cuffs.
      on('leg', [() => 1], second);
      on('torso', [(s, i) => 1.13 - Y(s, i)], second);
      for (const [x, y] of [
        [-0.165, 1.245],
        [-0.05, 1.21],
        [0.065, 1.265],
        [0.175, 1.225],
      ])
        on('torso', peakOf(Xs, Y, x, y, 1.35), second);
      for (const [x, y] of [
        [-0.105, 1.3],
        [0.01, 1.275],
        [0.125, 1.315],
      ])
        on('torso', peakOf(Xs, Y, x, y, 1.35), third);
      on('arm', [(s, i) => 0.17 - upArm(s, i)], second);
      on('arm', peakOf(acF, upArm, 0, 0.245, 1.5), second);
      on('arm', peakOf(acF, upArm, 0.03, 0.275, 1.8), third);
      on('arm', peakOf(acF, upArm, -0.035, 0.24, 1.8), third);
      break;
    }
    case 'swoosh': {
      // A swoosh of three lines: a crescent from one hip up to the other shoulder with two thinner ones under it, and
      // one down each upper arm.
      const p: [number, number] = [-0.18, 1.12];
      const q: [number, number] = [0.2, 1.41];
      on('torso', lune(Xs, Y, p, q, 0.075, 0.03), second);
      if (hi) {
        on('torso', lune(Xs, Y, p, q, 0.094, 0.084), third);
        on('torso', lune(Xs, Y, p, q, 0.112, 0.105), second);
      }
      const a: [number, number] = [-0.04, 0.02];
      const b: [number, number] = [0.04, 0.215];
      on('arm', lune(acU, along, a, b, 0.034, 0.008), second);
      if (hi) on('arm', lune(acU, along, a, b, 0.05, 0.042), third);
      legBand(second);
      break;
    }
    case 'checker': {
      // A band of checkers across the chest and round the upper arms, under a yoke of the second colour.
      all([yoke], second);
      const w = 0.04;
      if (hi)
        for (const [lo, up] of [
          [1.222, 1.229],
          [1.321, 1.328],
        ])
          on('torso', between(Y, lo, up), third);
      for (let r = 0; r < 2; r++)
        for (let k = -5; k < 5; k++)
          if ((k + r) & 1)
            on(
              'torso',
              [
                ...between(Y, 1.235 + r * w, 1.235 + (r + 1) * w),
                ...between(Xs, k * w, (k + 1) * w),
              ],
              second,
            );
      const h = 0.034;
      if (hi)
        for (const [lo, up] of [
          [0.088, 0.094],
          [0.174, 0.18],
        ])
          on('arm', between(along, lo, up), third);
      for (let r = 0; r < 2; r++)
        for (let k = -2; k < 2; k++)
          if ((k + r) & 1)
            on(
              'arm',
              [
                ...between(along, 0.1 + r * h, 0.1 + (r + 1) * h),
                ...between(acU, k * 0.03, (k + 1) * 0.03),
              ],
              second,
            );
      legBand(second);
      break;
    }
  }
  // The flap over the zip, where the suit is still its own colour: a graphic runs over it.
  out = splitIn(
    out,
    {
      torso: [
        ...between(Xs, -0.011, 0.011),
        front,
        (s, i) => rig.chest + 0.04 - Y(s, i),
      ],
    },
    { color: shade(main, 0.8), raise: 0.002, fixed: true },
  );
  return out;
}

/** How a figure sits in a seat: where the hips are, how far the back leans, its size. */
interface Sit {
  hip: Vector3;
  lean: number;
  scale: number;
}

interface Posed {
  sit: Sit;
  pose: BodyPose;
  /** Grips of the hands (left, right) with their wrist and forearm, in the figure's frame. */
  hands: { grip: Grip; wrist: Vector3; fore: Vector3 }[];
  /** The pace notes: centre, up the page, out of the page. */
  book?: [Vector3, Vector3, Vector3];
}

/** Sits the figure in its seat and finds the pose that brings its hands to the wheel / the notes. */
function sitIn(model: Cockpit, codriver: boolean): Posed {
  const cp = fitted(model);
  const rig = bodyRig(MODEL);
  const side = (cp.rhd ? -1 : 1) * (codriver ? -1 : 1);
  const [z0, y0, z1, y1] = cp.seat.back;
  const recline = Math.atan2(z0 - z1, y1 - y0);
  const backZ = (y: number): number => z0 + ((z1 - z0) * (y - y0)) / (y1 - y0);
  const lu = rig.elbow.distanceTo(rig.shoulder) * ARM;
  const lf = rig.wrist.distanceTo(rig.elbow) + HAND;
  const lt = rig.kneeJ.distanceTo(rig.hipJ);
  const ls = rig.ankleJ.distanceTo(rig.kneeJ);
  const inward = -side;
  const leanM = (lean: number): Matrix4 => new Matrix4().makeRotationX(-lean);
  const headM = (lean: number): Matrix4 => {
    const pitch = new Matrix4().makeRotationX(
      lean * 0.9 + (codriver ? 0.36 : 0.04),
    );
    if (!codriver) return pitch;
    // Co-driver angles slightly toward the notes and centre of the car instead of staring dead straight.
    return pitch
      .multiply(new Matrix4().makeRotationY(inward * 0.09))
      .multiply(new Matrix4().makeRotationZ(-inward * 0.045));
  };

  // Size and height: the helmet has to clear the roof (measured with the head up, the driver's, for both).
  const topOf = (lean: number): number => {
    const m = leanM(lean);
    const neck = rig.neck.clone().applyMatrix4(m);
    const up = rig.head
      .clone()
      .sub(rig.neck)
      .applyMatrix4(
        m.clone().multiply(new Matrix4().makeRotationX(lean * 0.9 + 0.04)),
      );
    return neck.y + up.y + HELMET_TOP;
  };
  // Under a low roof: first the cushion gives, then the figure gets smaller, then it sits lower still.
  const slouch = Math.min(0.55, Math.max(recline, 0.3));
  // Both of the crew are one size: what fits the driver sat up.
  const top = topOf(slouch - SIT_UP);
  const ceil = cp.roof - HEADROOM;
  let scale = SCALE;
  let hipY = cp.seat.cushion + HIP_UP * scale;
  if (hipY + scale * top > ceil) {
    hipY = Math.max(cp.seat.cushion + HIP_LOW * scale, ceil - scale * top);
    scale = Math.min(SCALE, Math.max(MIN_SCALE, (ceil - hipY) / top));
    hipY = Math.min(hipY, ceil - scale * top);
  }
  const place = (lean: number, slide: number): Sit => {
    // Back against the backrest: the seat of the pants or the shoulder blades, whichever meets it first.
    const m = leanM(lean);
    let z = -Infinity;
    for (const [by, bz] of BACK) {
      const b = v(0, by, bz).applyMatrix4(m).multiplyScalar(scale);
      z = Math.max(z, backZ(Math.max(y0, hipY + b.y)) - b.z);
    }
    return { hip: v(side * cp.seat.x, hipY, z + slide), lean, scale };
  };

  // The wheel in the car, and the hands' grips on it: a little above quarter to three.
  const tilt = (cp.wheel.tilt * Math.PI) / 180;
  const axis = v(0, Math.sin(tilt), -Math.cos(tilt));
  const upW = v(0, Math.cos(tilt), Math.sin(tilt));
  const gripsOf = (sit: Sit): Grip[] => {
    const toBody = (p: Vector3): Vector3 =>
      p.clone().sub(sit.hip).divideScalar(sit.scale);
    if (!codriver) {
      const a = 0.2;
      return [1, -1].map((sd) => {
        const out = v(sd, 0, 0)
          .multiplyScalar(Math.cos(a))
          .addScaledVector(upW, Math.sin(a));
        return {
          at: toBody(wheelAt(cp).addScaledVector(out, cp.wheel.r)),
          bar: v(sd, 0, 0)
            .multiplyScalar(-Math.sin(a))
            .addScaledVector(upW, Math.cos(a)),
          outer: out,
          far: axis.clone().negate(),
          r: RIM / sit.scale,
        };
      });
    }
    // The notes: held slightly canted by staggered hands (supporting spine hand lower, turning hand higher).
    const [at, up, nor] = bookOf();
    const leftDir = nor.clone().cross(up).normalize();
    return [1, -1].map((sd) => ({
      at: at
        .clone()
        .addScaledVector(leftDir, sd * 0.071)
        .addScaledVector(up, sd > 0 ? 0.004 : 0.022),
      bar: up,
      outer: leftDir.clone().multiplyScalar(sd),
      far: nor.clone().negate(),
      r: 0.005,
    }));
  };
  const bookOf = (): [Vector3, Vector3, Vector3] => {
    const a = 0.75;
    // Below and ahead of the shoulders, shifted slightly toward the car's centre and angled naturally in the wrists.
    const sh = v(0, rig.shoulder.y, rig.shoulder.z).applyMatrix4(leanM(lean));
    const rot = new Matrix4()
      .makeRotationY(inward * 0.09)
      .multiply(new Matrix4().makeRotationZ(-inward * 0.03));
    return [
      v(inward * 0.012, Math.max(sh.y - 0.25, LAP), sh.z + 0.39),
      v(0, Math.sin(a), Math.cos(a)).applyMatrix4(rot).normalize(),
      v(0, Math.cos(a), -Math.sin(a)).applyMatrix4(rot).normalize(),
    ];
  };

  const arms = (sit: Sit, grips: Grip[]) =>
    [1, -1].map((sd, i) => {
      const sh = v(
        rig.shoulder.x * sd,
        rig.shoulder.y,
        rig.shoulder.z,
      ).applyMatrix4(leanM(sit.lean));
      const to = knuckles(grips[i]);
      return {
        sh,
        to,
        far: to.distanceTo(sh) / (lu + lf),
        pole: codriver
          ? sd > 0
            ? v(0.72, -1, -0.45)
            : v(-0.88, -0.92, -0.56)
          : v(sd * 0.55, -1, -0.2),
      };
    });

  // Sit back in the seat, a little slouched like in a bucket seat. A wheel out of comfortable reach: sit up some,
  // then move forward (the seat on its rails), and stretch the arms only for what is left.
  let lean = slouch;
  let slide = 0;
  let sit = place(lean, slide);
  if (!codriver) {
    const far = (): number =>
      Math.max(...arms(sit, gripsOf(sit)).map((a) => a.far));
    for (let k = 0; k < 200 && far() > REACH; k++) {
      if (lean > slouch - SIT_UP) lean -= 0.01;
      else if (slide < SLIDE) slide += 0.005;
      else if (far() > 0.96) slide += 0.005;
      else break;
      sit = place(lean, slide);
    }
  }
  // Legs: natural asymmetry on pedals (driver: right foot extended on throttle/brake, left poised on clutch/dead pedal)
  // and footrest (co-driver braced with staggered ankles and slight knee splay).
  const leg = [1, -1].map((sd) => {
    const hip = v(rig.hipJ.x * sd, rig.hipJ.y, rig.hipJ.z);
    const dy = (cp.floor + 0.1 - sit.hip.y) / sit.scale;
    const dx = codriver ? (sd > 0 ? 0.046 : -0.036) : sd > 0 ? 0.048 : -0.044;
    const stretch = codriver
      ? sd > 0
        ? 0.855
        : 0.878
      : sd > 0
        ? 0.895
        : 0.935;
    const len = (lt + ls) * stretch;
    const dz = Math.sqrt(Math.max(0.04, len * len - dy * dy - dx * dx));
    const r = reach(
      hip,
      hip.clone().add(v(dx, dy, dz)),
      lt,
      ls,
      v(sd * 0.24, 1, 0),
    );
    const foot = codriver ? (sd > 0 ? -0.49 : -0.39) : sd > 0 ? -0.52 : -0.36;
    return { up: r.up, low: r.low, foot };
  });

  const grips = gripsOf(sit);
  const a = arms(sit, grips);
  // The forearm of the body runs beside the line of its joints: aim the joints so that the wrist itself meets the hand.
  const off = [v(0, 0, 0), v(0, 0, 0)];
  let arm = a.map((x) => reach(x.sh, x.to, lu, lf, x.pole));
  const wrists = [v(0, 0, 0), v(0, 0, 0)];
  const poseOf = (): BodyPose => ({
    lean: leanM(sit.lean),
    head: headM(sit.lean),
    headScale: 1,
    broad: 1,
    armLong: ARM,
    arm: [
      { up: arm[0].up, low: arm[0].low },
      { up: arm[1].up, low: arm[1].low },
    ],
    leg: [leg[0], leg[1]],
  });
  for (let k = 0; k < 4; k++) {
    arm = a.map((x, i) =>
      reach(x.sh, x.to.clone().sub(off[i]), lu, lf, x.pole),
    );
    const bones = poseBones(MODEL, poseOf()).bones;
    [1, -1].forEach((sd, i) => {
      wrists[i]
        .set(
          (rig.wrist.x + WRIST_OFF[0]) * sd,
          rig.wrist.y + WRIST_OFF[1],
          rig.wrist.z + WRIST_OFF[2],
        )
        .applyMatrix4(bones[BONE.foreL + i]);
      const joint = arm[i].end.clone().addScaledVector(arm[i].low, -HAND);
      off[i].copy(wrists[i]).sub(joint);
    });
  }

  return {
    sit,
    pose: poseOf(),
    hands: arm.map((r, i) => ({
      grip: grips[i],
      wrist: wrists[i],
      fore: r.low,
    })),
    book: codriver ? bookOf() : undefined,
  };
}

/** Where the lap straps head for from the buckle: this far below the hip joints, and this far back (m). */
const LAP_DROP = 0.06;
const LAP_BACK = 0.12;

/** How far down the chest the legs of the head restraint's yoke reach (m below the shoulder). */
const YOKE = 0.15;

/**
 * How far a mesh reaches from a point inside it in a direction (m): the last of its faces on that ray (closer than
 * `cap`), among the faces within `near` of the origin of its frame. 0 when the ray meets none.
 */
function reachOf(
  g: BufferGeometry,
  near: number,
): (from: Vector3, dir: Vector3, cap?: number) => number {
  const pos = g.getAttribute('position');
  const idx = g.getIndex();
  const count = idx ? idx.count : pos.count;
  const tris: Vector3[] = [];
  for (let k = 0; k < count; k += 3) {
    const abc = [0, 1, 2].map((j) =>
      new Vector3().fromBufferAttribute(pos, idx ? idx.getX(k + j) : k + j),
    );
    if (abc.some((p) => p.length() < near)) tris.push(...abc);
  }
  // A ball round each face: most rays are nowhere near most of them.
  const balls = new Float32Array((tris.length / 3) * 4);
  for (let k = 0, b = 0; k < tris.length; k += 3, b += 4) {
    const c = tris[k]
      .clone()
      .add(tris[k + 1])
      .add(tris[k + 2])
      .divideScalar(3);
    const r = Math.max(
      ...[0, 1, 2].map((j) => c.distanceToSquared(tris[k + j])),
    );
    balls.set([c.x, c.y, c.z, r * 1.001 + 1e-9], b);
  }
  const ray = new Ray();
  const hit = new Vector3();
  return (from, dir, cap = Infinity) => {
    ray.set(from, dir);
    let far = 0;
    for (let k = 0, b = 0; k < tris.length; k += 3, b += 4) {
      const x = balls[b] - from.x;
      const y = balls[b + 1] - from.y;
      const z = balls[b + 2] - from.z;
      const t = x * dir.x + y * dir.y + z * dir.z;
      if (x * x + y * y + z * z - t * t > balls[b + 3]) continue;
      if (
        ray.intersectTriangle(tris[k], tris[k + 1], tris[k + 2], false, hit)
      ) {
        const d = hit.distanceTo(from);
        if (d < cap) far = Math.max(far, d);
      }
    }
    return far;
  };
}

/** The stand-up collar's piece of the suit's maps: left of this u, above this v (scripts/crew/suit.py COLLAR, YOKE). */
const COLLAR_UV = [0.31, 0.9];

/** The suit without its collar: the straps lie on the shoulders beside that, not on it. */
function belowCollar(suit: BufferGeometry): BufferGeometry {
  const uv = suit.getAttribute('uv');
  const all = suit.index!.array;
  const idx: number[] = [];
  for (let i = 0; i < all.length; i += 3) {
    const tri = [all[i], all[i + 1], all[i + 2]];
    if (tri.some((k) => uv.getX(k) > COLLAR_UV[0] || uv.getY(k) < 0.898))
      idx.push(...tri);
  }
  return new BufferGeometry()
    .setAttribute('position', suit.getAttribute('position'))
    .setIndex(idx);
}

/** How far a strap's underside is above the suit (m). */
const CINCH = 0.003;
/** The same at mid range, where the coarse suit's facets rise between the strap's own points. */
const CINCH_FAR = 0.007;
/** The same over the head restraint's yoke, which lies between the two. */
const CINCH_YOKE = 0.017;
/** How far off the suit a tight strap may span a hollow (m). */
const SPAN = 0.02;

/** Half the width of the harness's webbing (m). */
const HALF = 0.034;

/** Turns the normals of a strap (points `p`) sideways by the slope under its width: `rise` across it per point (m). */
function bank(p: Vector3[], n: Vector3[], rise: number[]): void {
  const MOST = 0.45;
  let even = rise.map((r) =>
    Math.max(-MOST, Math.min(MOST, Math.atan(r / (2 * HALF)))),
  );
  // Webbing twists slowly.
  for (let k = 0; k < 4; k++)
    even = even.map(
      (a, i) => (a * 2 + (even[i - 1] ?? a) + (even[i + 1] ?? a)) / 4,
    );
  n.forEach((q, i) => {
    const along = p[Math.min(p.length - 1, i + 1)]
      .clone()
      .sub(p[Math.max(0, i - 1)])
      .normalize();
    q.applyAxisAngle(along, even[i]);
  });
}

/**
 * Lays a strap (points `p`, normals `n`; the head restraint's yoke is under it up to point `yoke`) on the suit under
 * it: turned the way that slopes across its width, over the highest of what is there. Its first point, behind the
 * seat, is only lifted clear. `turn`: how much of that turn a point takes (0 at a buckle, where it lies flat).
 */
function cinch(
  p: Vector3[],
  n: Vector3[],
  yoke: number,
  reach: (at: Vector3, dir: Vector3, cap?: number) => number,
  far: boolean,
  turn: (i: number) => number = () => 1,
): void {
  const IN = 0.24;
  const EDGE = 0.028;
  const bare = far ? CINCH_FAR : CINCH;
  /** How far the suit is above the strap (+) under its two edges and its middle, `f` of the way from `i` to the next. */
  const under = (i: number, f: number): (number | null)[] => {
    const j = Math.min(p.length - 1, i + 1);
    const at = p[i].clone().lerp(p[j], f);
    const up = n[i].clone().lerp(n[j], f).normalize();
    const side = p[j]
      .clone()
      .sub(p[f || !i ? i : i - 1])
      .cross(up)
      .normalize();
    return [-EDGE, 0, EDGE].map((e) => {
      const r = reach(
        at.clone().addScaledVector(side, e).addScaledVector(up, -IN),
        up,
        IN + 0.05,
      );
      return r ? r - IN : null;
    });
  };
  /** How far the strap has to move there to lie on the suit. */
  const need = (i: number, f: number): number => {
    const hit = under(i, f).filter((r) => r !== null);
    const over =
      i < yoke ? CINCH_YOKE : i > yoke ? bare : (CINCH_YOKE + bare) / 2;
    return hit.length ? Math.max(...hit) + over : 0;
  };
  bank(
    p,
    n,
    p.map((_, i) => {
      const [a, , b] = under(i, 0);
      return i && a !== null && b !== null
        ? (turn(i) * (a - b) * HALF) / EDGE
        : 0;
    }),
  );
  const move = p.map((_, i) => (i ? need(i, 0) : 0));
  // The end behind the seat comes down with the next.
  if (yoke > 0) p[0].addScaledVector(n[1], move[1]);
  move[0] = Math.max(0, need(0, 0));
  p.forEach((q, i) => q.addScaledVector(n[i], move[i]));
  // The suit may still rise between two points: both go up by what is missing there.
  const lift = p.map(() => 0);
  for (let i = 0; i < p.length - 1; i++) {
    const m = Math.max(0, ...[0.25, 0.5, 0.75].map((f) => need(i, f)));
    // Behind the seat's edge only the hidden end gives way.
    lift[i] = Math.max(lift[i], i ? m : m * 1.6);
    if (i) lift[i + 1] = Math.max(lift[i + 1], m);
  }
  // Tight: it spans a hollow of the chest instead of following it all the way in.
  const low = lift.slice();
  for (let k = 0; k < 24; k++)
    for (let i = 1; i < p.length - 1; i++) {
      const at = (q: number): Vector3 =>
        p[q].clone().addScaledVector(n[q], lift[q]);
      const [a, b, c] = [at(i - 1), at(i), at(i + 1)];
      const f = a.distanceTo(b) / (a.distanceTo(b) + b.distanceTo(c));
      const d = a.lerp(c, f).sub(b).dot(n[i]);
      lift[i] = Math.max(
        low[i],
        Math.min(low[i] + (i < yoke - 1 ? 1.6 : 1) * SPAN, lift[i] + d * 0.7),
      );
    }
  p.forEach((q, i) => q.addScaledVector(n[i], lift[i]));
  // Square to where it runs now, so what is laid under it stays under it.
  n.forEach((q, i) => {
    const d = p[Math.min(p.length - 1, i + 1)]
      .clone()
      .sub(p[Math.max(0, i - 1)])
      .normalize();
    q.addScaledVector(d, -q.dot(d)).normalize();
  });
}

/**
 * A line round a body pulled tight: the distances `far` from a point along the flat directions `dirs`, each raised
 * to the straight line between its neighbours where the body is hollow.
 */
function taut(far: number[], dirs: number[][]): number[] {
  const at = dirs.map(([x, y], i) => [far[i] * x, far[i] * y]);
  return far.map((r, i) => {
    const [dx, dy] = dirs[i];
    let best = r;
    for (let j = 0; j < i; j++)
      for (let k = i + 1; k < far.length; k++) {
        const [ex, ey] = [at[k][0] - at[j][0], at[k][1] - at[j][1]];
        const den = dx * ey - dy * ex;
        if (den > 1e-6)
          best = Math.max(best, (at[j][0] * ey - at[j][1] * ex) / den);
      }
    return best;
  });
}

/**
 * What a part of the restraint moves with on a rigged driver (`userData.rides`): the chest as a whole, or the chest at
 * one end and the helmet at the other (a tether). Not set: the body it lies on.
 */
type Rides = 'chest' | { from: Vector3; to: Vector3 };

/** The six-point harness and the head restraint under it, on the posed body. */
function restraint(
  t: Tailor,
  bones: Matrix4[],
  headAt: Matrix4,
  suit: BufferGeometry,
  webbing: string,
  hi: boolean,
): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const rig = bodyRig(t.m);
  const sf = surface(t);
  const OFF = 0.027;
  /** Rest-frame points to where the body next to them went. */
  const skinned = (pts: Vector3[], nor: Vector3[]): [Vector3[], Vector3[]] => {
    const n = pts.length;
    const rest = new Float32Array(n * 3);
    const rn = new Float32Array(n * 3);
    const w = new Float32Array(n * BONES);
    pts.forEach((p, i) => {
      rest.set([p.x, p.y, p.z], i * 3);
      rn.set([nor[i].x, nor[i].y, nor[i].z], i * 3);
      w.set(sf.weights(p), i * BONES);
    });
    const pos = new Float32Array(n * 3);
    const no = new Float32Array(n * 3);
    skinPoints(n, rest, rn, w, bones, pos, no);
    return [
      pts.map((_, i) => v(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])),
      pts.map((_, i) => v(no[i * 3], no[i * 3 + 1], no[i * 3 + 2]).normalize()),
    ];
  };
  /** Normals of a path over the body: square to it, turned from `up` at its start to the front at its end. */
  const over = (
    pts: Vector3[],
    from: Vector3,
    to: Vector3,
    turn: number,
  ): Vector3[] =>
    pts.map((_p, i) => {
      const d = pts[Math.min(pts.length - 1, i + 1)]
        .clone()
        .sub(pts[Math.max(0, i - 1)])
        .normalize();
      const ref = i < turn ? from : to;
      return ref.clone().addScaledVector(d, -ref.dot(d)).normalize();
    });
  const spine = bones[BONE.spine];
  const X0 = 0.105;
  const buckleY = 0.13;
  const buckle = v(0, buckleY, sf.z(0, buckleY) + OFF + 0.004);

  const [[guess], [lockN]] = skinned([buckle], [v(0, 0.15, 1).normalize()]);
  // The plane of the lap straps: across the hips, and from the buckle steeply down and back to where they are
  // bolted behind the seat.
  const lapTo = v(0, guess.y + LAP_DROP, LAP_BACK).normalize();
  const lapFrom = guess.clone().addScaledVector(lapTo, -0.12);
  const lapAcross = v(0, lapTo.z, -lapTo.y);
  const reach = reachOf(suit, 0.32);
  const chest = reachOf(belowCollar(suit), 0.8);
  /** How far out the lap straps are where they meet. */
  let meet = reach(lapFrom, lapTo);
  for (const sd of [1, -1]) {
    // Lap strap: from the buckle round the hip and down to the seat, in one plane. Every point of it is as far out
    // as the suit reaches that way, across its whole width, so it lies on the seated body.
    {
      const step = hi ? 6 : 11;
      const dirs: Vector3[] = [];
      for (let a = 4; a <= 130; a += step) {
        const rad = (a * Math.PI) / 180;
        dirs.push(
          lapTo
            .clone()
            .multiplyScalar(Math.cos(rad))
            .add(v(sd * Math.sin(rad), 0, 0)),
        );
      }
      const far = taut(
        dirs.map((d) =>
          Math.max(
            ...[-HALF, 0, HALF].map((e) =>
              reach(lapFrom.clone().addScaledVector(lapAcross, e), d),
            ),
          ),
        ),
        dirs.map((d) => [d.dot(lapTo), Math.abs(d.x)]),
      );
      // Webbing does not follow every fold of the suit: over the highest of its neighbours, then evened out.
      const up = far.map((r, i) =>
        Math.max(
          r,
          far[Math.max(0, i - 1)],
          far[Math.min(far.length - 1, i + 1)],
        ),
      );
      const even = up.map(
        (r, i) =>
          (up[Math.max(0, i - 1)] +
            2 * r +
            up[Math.min(up.length - 1, i + 1)]) /
          4,
      );
      const pts = dirs.map((d, i) =>
        lapFrom.clone().addScaledVector(d, Math.max(even[i], far[i]) + 0.003),
      );
      const nor = dirs.map((d) => d.clone());
      const end = pts.length - 1;
      // Flat in the buckle and at the seat.
      cinch(
        pts,
        nor,
        -1,
        reach,
        !hi,
        (i) => smooth(0.12, 0.4, i / end) * (1 - smooth(0.75, 1, i / end)),
      );
      for (const q of pts)
        if (Math.abs(q.x) < 0.03)
          meet = Math.max(meet, q.clone().sub(lapFrom).dot(lapTo));
      out.push(strap(pts, nor, 2 * HALF, 0.004, webbing, RIB, hi));
    }
  }
  // The buckle sits on the webbing where the lap straps meet in the middle of the belly.
  const lock = lapFrom.clone().addScaledVector(lapTo, meet + 0.007);

  for (const sd of [1, -1]) {
    const tp = sf.top(X0);
    // Shoulder strap: from the seat over the yoke, down the chest to the buckle.
    {
      const pts = [
        // Over the shoulder a little further out, clear of the slope up to the neck.
        v(sd * 0.132, tp.y - 0.04, tp.z - 0.17),
        v(sd * 0.13, tp.y + OFF + 0.005, tp.z - 0.085),
        v(sd * 0.126, tp.y + OFF + 0.014, tp.z - 0.03),
        v(sd * 0.117, tp.y + OFF + 0.009, tp.z + 0.032),
      ];
      const y0 = tp.y - 0.05;
      const y1 = buckleY + 0.035;
      const steps = hi ? 9 : 6;
      // Over the yoke to just past its end, and only then down on to the suit.
      const off = tp.y - YOKE - 0.012;
      const ys = [off, off - 0.035];
      for (let k = 0; k <= steps; k++) {
        const y = y0 + ((y1 - y0) * k) / steps;
        if (ys.every((o) => Math.abs(o - y) > 0.012)) ys.push(y);
      }
      ys.sort((a, b) => b - a);
      for (const y of ys) {
        const f = (y - y0) / (y1 - y0);
        const x = X0 + (0.036 - X0) * f * f * (3 - 2 * f);
        const onYoke = y > off - 0.001 ? 0.011 : 0;
        pts.push(v(sd * x, y, sf.z(x, y) + OFF + onYoke));
      }
      // Pulled tight: straight over a hollow of the chest, not down into it.
      for (let i = 5; i < pts.length - 1; i++)
        for (let j = 4; j < i; j++)
          for (let k = i + 1; k < pts.length; k++) {
            const f = (pts[i].y - pts[j].y) / (pts[k].y - pts[j].y);
            pts[i].z = Math.max(pts[i].z, pts[j].z + (pts[k].z - pts[j].z) * f);
          }
      const nor = over(pts, v(0, 1, 0), v(0, 0.15, 1).normalize(), 4);
      const [p, n] = skinned(pts, nor);
      const last = 3 + ys.filter((y) => y > off - 0.001).length;
      cinch(p, n, last, chest, !hi);
      // Its tongue goes into the buckle.
      p.push(
        lock
          .clone()
          .addScaledVector(lockN, -0.004)
          .add(v(sd * 0.02, 0.012, 0)),
      );
      n.push(lockN.clone());
      out.push(strap(p, n, 0.068, 0.004, webbing, RIB, hi));
      // Head restraint: a leg of its yoke over each collarbone. It lies under the strap all the way, so the two
      // stay apart however the chest is posed, and its end tucks in.
      {
        const under = (i: number): number =>
          i === 1 ? 0.016 : i === last ? 0.014 : 0.011;
        out.push(
          strap(
            p
              .slice(1, last + 1)
              .map((q, i) =>
                q.clone().addScaledVector(n[i + 1], -under(i + 1)),
              ),
            n.slice(1, last + 1),
            0.048,
            0.006,
            CARBON,
            HAT,
          ),
        );
      }
      // The adjuster on the chest.
      const at = y0 + (y1 - y0) * 0.45;
      const k =
        4 +
        ys.reduce(
          (best, y, i) =>
            Math.abs(y - at) < Math.abs(ys[best] - at) ? i : best,
          0,
        );
      const d = p[k + 1]
        .clone()
        .sub(p[k - 1])
        .normalize();
      const sideways = d.clone().cross(n[k]).normalize();
      const up = sideways.clone().cross(d).normalize();
      out.push(
        slab(
          p[k].clone().addScaledVector(up, 0.006),
          sideways.clone().multiplyScalar(0.037),
          d.clone().multiplyScalar(0.016),
          up.clone().multiplyScalar(0.003),
          '#aeb1b7',
          REFLECT,
        ),
      );
      if (hi)
        out.push(
          slab(
            p[k].clone().addScaledVector(up, 0.0085),
            sideways.clone().multiplyScalar(0.031),
            d.clone().multiplyScalar(0.0035),
            up.clone().multiplyScalar(0.0012),
            '#222429',
            HAT,
          ),
        );
    }
  }
  // Sub straps: a pair from under the buckle, down over the belly and in between the thighs to the seat.
  for (const sd of [1, -1]) {
    const fwd = v(0, 0, 1);
    const pts = [
      lock
        .clone()
        .addScaledVector(lockN, -0.005)
        .add(v(sd * 0.016, 0, 0)),
    ];
    for (let k = 1; k <= 10; k++) {
      const y = lock.y - 0.012 * k;
      const x = sd * (0.022 + 0.08 * (lock.y - y));
      // Only the front of the body here: no further than the belly reaches (not along the thigh).
      const r = reach(v(x, y, t.torsoZ), fwd, 0.22);
      const prev = pts[pts.length - 1];
      if (!r || t.torsoZ + r > prev.z + 0.02) break;
      pts.push(v(x, y, Math.max(t.torsoZ + r + 0.003, prev.z - 0.025)));
    }
    // In between the thighs.
    const end = pts[pts.length - 1];
    pts.push(end.clone().add(v(0, -0.03, -0.03)));
    if (pts.length > 2)
      out.push(
        strap(
          pts,
          pts.map(() => fwd),
          0.046,
          0.004,
          webbing,
          RIB,
          hi,
        ),
      );
  }
  out.push(...camLock(lock, lockN, v(0, 1, 0)));

  // The collar of the head restraint, standing behind the helmet, and its tethers to the helmet.
  {
    const tp = sf.top(X0);
    const base = tp.y + OFF - 0.012;
    // It stands close behind the helmet wherever the head is: the helmet's middle in the frame of the chest.
    const hc = v(0, -0.05, 0)
      .applyMatrix4(headAt)
      .applyMatrix4(spine.clone().invert());
    const span = 1.05;
    const seg = hi ? 14 : 8;
    const mix = (p: number, q: number, k: number): number => p + (q - p) * k;
    const at = (a: number, h: number, inner: number): Vector3 => {
      const f = Math.pow(
        Math.max(0, Math.cos((a / span) * (Math.PI / 2))),
        0.8,
      );
      // Out to clear the helmet in its first third, then straight up behind it.
      const k = Math.min(1, h / 0.35);
      const out = k * k * (3 - 2 * k) * Math.min(1, f * 1.6);
      const top = base + 0.03 + Math.max(0, hc.y + 0.01 - base - 0.03) * f;
      const r = mix(0.094, HELMET_BACK + 0.02, out) - inner;
      const w = mix(0.086, 0.125, out) - inner;
      return v(
        w * Math.sin(a),
        mix(base, top, h),
        mix(rig.neck.z - 0.01, hc.z, out) - r * Math.cos(a),
      ).applyMatrix4(spine);
    };
    const pos: number[] = [];
    const idx: number[] = [];
    const rows = hi ? 5 : 3;
    // Outer face, top edge, inner face: one strip folded over the top.
    const prof: [number, number][] = [];
    for (let j = 0; j <= rows; j++) prof.push([j / rows, 0]);
    for (let j = rows; j >= 0; j--) prof.push([j / rows, 0.012]);
    prof.forEach(([h, inner]) => {
      for (let i = 0; i <= seg; i++) {
        const p = at(-span + (2 * span * i) / seg, h, inner);
        pos.push(p.x, p.y, p.z);
      }
    });
    for (let j = 0; j < prof.length - 1; j++)
      for (let i = 0; i < seg; i++) {
        const a = j * (seg + 1) + i;
        const b = a + 1;
        const c = a + seg + 1;
        idx.push(a, b, c, b, c + 1, c);
      }
    const collar = sheet(pos, idx, CARBON, HAT);
    collar.userData.rides = 'chest' satisfies Rides;
    out.push(collar);
    for (const sd of [1, -1]) {
      const from = at(sd * 0.6, 0.85, -0.002);
      const to = v(HELMET_POST[0] * sd, HELMET_POST[1], HELMET_POST[2])
        .multiplyScalar(1.03)
        .applyMatrix4(headAt);
      const n = v(sd, 0, -0.4).normalize();
      const tether = strap(
        [from, from.clone().lerp(to, 0.5), to],
        [n, n, n],
        0.02,
        0.002,
        '#101114',
      );
      tether.userData.rides = { from, to } satisfies Rides;
      out.push(tether);
    }
  }
  return out;
}

/** A painted part from points and triangles (smooth normals), on a cell of the atlas. */
function sheet(
  pos: number[],
  idx: number[],
  color: string,
  cell: number,
): BufferGeometry {
  const pts: Vector3[] = [];
  for (let i = 0; i < pos.length; i += 3)
    pts.push(v(pos[i], pos[i + 1], pos[i + 2]));
  const nor = pts.map(() => v(0, 0, 0));
  for (let k = 0; k < idx.length; k += 3) {
    const [a, b, c] = [pts[idx[k]], pts[idx[k + 1]], pts[idx[k + 2]]];
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    for (const i of [idx[k], idx[k + 1], idx[k + 2]]) nor[i].add(n);
  }
  const col = new Color(color);
  const P = new Float32Array(idx.length * 3);
  const N = new Float32Array(idx.length * 3);
  const C = new Float32Array(idx.length * 3);
  idx.forEach((i, k) => {
    P.set([pts[i].x, pts[i].y, pts[i].z], k * 3);
    const n = nor[i].clone().normalize();
    N.set([n.x, n.y, n.z], k * 3);
    C.set([col.r, col.g, col.b], k * 3);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(P, 3));
  g.setAttribute('normal', new BufferAttribute(N, 3));
  g.setAttribute('color', new BufferAttribute(C, 3));
  g.setAttribute(
    'uv',
    new BufferAttribute(new Float32Array(idx.length * 2), 2),
  );
  return tag(g, cell);
}

/**
 * Where the armpit is from the shoulder joint (rest frame, left side: a crease from the front to the back), and how
 * far round it the weights are eased (m).
 */
const ARMPIT = [-0.015, -0.085];
const ARMPIT_NEAR = 0.06;
const ARMPIT_FAR = 0.15;
/** Over how far the say of the arm is evened out there (m). */
const ARMPIT_BLUR = 0.055;

/**
 * The body's weights change from the trunk to the arm within one row of triangles in the armpit: with the arm out in
 * front for the wheel that row is pulled into a flap from the flank to the arm. Here the arm's say is evened out
 * round the armpit (the mean of the body's `body` within `ARMPIT_BLUR`, a function of the place alone, so the cuts of
 * a garment stay shut): the pull is shared by the cloth all round, as a gusset's.
 */
function easeArmpits(s: Surf, body: Surf): Surf {
  const rig = bodyRig(MODEL);
  const w = new Float32Array(s.a.w);
  for (const side of [0, 1]) {
    const sd = side ? -1 : 1;
    const pit = v(
      (rig.shoulder.x + ARMPIT[0]) * sd,
      rig.shoulder.y + ARMPIT[1],
      0,
    );
    const arm = [BONE.upL + side, BONE.foreL + side];
    // Below the shoulder joint the arm hangs beside the flank, apart from it: what is on the arm's side of the line
    // between them (from the armpit along the arm) is the arm's, all of it, and the flank is the trunk's alone. (The
    // body's own rule goes by the distance from the arm's bone: half an arm in front of it, some of the flank.)
    const sh = v(rig.shoulder.x * sd, rig.shoulder.y, rig.shoulder.z);
    const along = v(rig.elbow.x * sd, rig.elbow.y, rig.elbow.z)
      .sub(sh)
      .normalize();
    // The line between them, in the plane across the chest: from the armpit down, half way between the arm and the
    // flank (which goes straight down); `out` is square to it, toward the arm.
    const between = v(along.x, along.y - Math.hypot(along.x, along.y), 0);
    const out = v(-between.y * sd, between.x * sd, 0).normalize();
    const say = (q: Surf, i: number): number => {
      const has = q.a.w[i * BONES + arm[0]] + q.a.w[i * BONES + arm[1]];
      const x = q.a.pos[i * 3];
      const y = q.a.pos[i * 3 + 1];
      const z = q.a.pos[i * 3 + 2];
      const t =
        (x - sh.x) * along.x + (y - sh.y) * along.y + (z - sh.z) * along.z;
      const trust = smooth(0, 0.07, t) * (1 - smooth(0.3, 0.4, t));
      if (trust <= 0) return has;
      const off = (x - pit.x) * out.x + (y - pit.y) * out.y;
      return has + (smooth(-0.01, 0.01, off) - has) * trust;
    };
    // The body round the armpit: what the mean is taken over.
    const near: number[] = [];
    const reach = ARMPIT_FAR + 2 * ARMPIT_BLUR;
    for (let j = 0; j < body.n; j++)
      if (
        Math.hypot(body.a.pos[j * 3] - pit.x, body.a.pos[j * 3 + 1] - pit.y) <
        reach
      )
        near.push(j);
    const bodySay = new Float32Array(body.n);
    for (const j of near) bodySay[j] = say(body, j);
    for (let i = 0; i < s.n; i++) {
      const x = s.a.pos[i * 3];
      const y = s.a.pos[i * 3 + 1];
      const z = s.a.pos[i * 3 + 2];
      const k =
        1 - smooth(ARMPIT_NEAR, ARMPIT_FAR, Math.hypot(x - pit.x, y - pit.y));
      const was = w[i * BONES + arm[0]] + w[i * BONES + arm[1]];
      const own = say(s, i);
      if (k <= 0 && own === was) continue;
      let sum = 0;
      let tot = 0;
      if (k > 0)
        for (const j of near) {
          const d2 =
            (body.a.pos[j * 3] - x) ** 2 +
            (body.a.pos[j * 3 + 1] - y) ** 2 +
            (body.a.pos[j * 3 + 2] - z) ** 2;
          const g = Math.exp(-d2 / (2 * ARMPIT_BLUR * ARMPIT_BLUR));
          sum += g * bodySay[j];
          tot += g;
        }
      const now = tot > 0 ? own + (sum / tot - own) * k : own;
      // The arm's bones share what it has as before (all of it the upper arm's where it had none), the others the rest.
      const rest = 1 - was;
      for (let b = 0; b < BONES; b++) {
        if (b === arm[0])
          w[i * BONES + b] = was > 1e-4 ? (w[i * BONES + b] / was) * now : now;
        else if (b === arm[1])
          w[i * BONES + b] = was > 1e-4 ? (w[i * BONES + b] / was) * now : 0;
        else if (rest > 1e-4) w[i * BONES + b] *= (1 - now) / rest;
        else w[i * BONES + b] = b === BONE.spine ? 1 - now : 0;
      }
    }
  }
  return { ...s, a: { ...s.a, w } };
}

/**
 * A crew that moves (`CrewParams.rigged`) is not built in one pose: each figure comes in its rest frame with
 * `skinIndex` / `skinWeight` on these bones, and game/car-crew.ts poses it every frame with `driverPose` /
 * `codriverPose`. The bones are the body's (people-body.ts `BONE`: rest frame -> posed frame), then one per hand
 * (left, right) for the gloves, built in their grip (how a hand has moved since), and one for what the figure has beside
 * it: the driver's levers (still), the sheet the co-driver turns over.
 */
export const DRIVER_BONES = BONES + 3;
const HAND_BONE = [BONES, BONES + 1];
const PROP_BONE = BONES + 2;

/** A part on one bone as a whole. */
function rideBone(g: BufferGeometry, bone: number): void {
  const n = g.getAttribute('position').count;
  const idx = new Uint8Array(n * 4);
  const w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    idx[i * 4] = bone;
    w[i * 4] = 1;
  }
  g.setAttribute('skinIndex', new BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new BufferAttribute(w, 4));
}

/**
 * A posed part of the body (`dense`: its weights on the body's bones) on its four strongest bones, picked and
 * normalised the way `skinPoints` posed it: taking the pose off again (`unpose`) gives the rest shape exactly.
 */
function rideBody(g: BufferGeometry, dense: ArrayLike<number>): void {
  const n = g.getAttribute('position').count;
  const idx = new Uint8Array(n * 4);
  const w = new Float32Array(n * 4);
  const top = [0, 0, 0, 0];
  const topW = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    top.fill(0);
    topW.fill(0);
    for (let b = 0; b < BONES; b++) {
      const x = dense[i * BONES + b];
      if (x <= 0 || x <= topW[3]) continue;
      let k = 3;
      while (k > 0 && topW[k - 1] < x) {
        topW[k] = topW[k - 1];
        top[k] = top[k - 1];
        k--;
      }
      topW[k] = x;
      top[k] = b;
    }
    const sum = topW[0] + topW[1] + topW[2] + topW[3] || 1;
    for (let k = 0; k < 4; k++) {
      idx[i * 4 + k] = top[k];
      w[i * 4 + k] = topW[k] / sum;
    }
  }
  g.setAttribute('skinIndex', new BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new BufferAttribute(w, 4));
}

/** Bones a harness does not move with: it lies on the trunk, an arm lifts away under it. */
const NOT_HARNESS: number[] = [BONE.upL, BONE.upR, BONE.foreL, BONE.foreR];

/**
 * What lies on the posed suit (`on`, with its bones): each vertex rides the bones of the suit next to it, the arms'
 * left out. `step` thins the suit's vertices it looks among.
 */
function rideNear(g: BufferGeometry, on: BufferGeometry, step: number): void {
  const sp = on.getAttribute('position');
  const si = on.getAttribute('skinIndex');
  const sw = on.getAttribute('skinWeight');
  // Only the trunk's: where the arms have little say.
  const pick: number[] = [];
  for (let j = 0; j < sp.count; j += step) {
    let arm = 0;
    for (let k = 0; k < 4; k++)
      if (NOT_HARNESS.includes(si.getComponent(j, k)))
        arm += sw.getComponent(j, k);
    if (arm < 0.35) pick.push(j);
  }
  const pos = g.getAttribute('position');
  const n = pos.count;
  const idx = new Uint8Array(n * 4);
  const w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    let best = -1;
    let bd = Infinity;
    for (const j of pick) {
      const dx = sp.getX(j) - x;
      const dy = sp.getY(j) - y;
      const dz = sp.getZ(j) - z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bd) {
        bd = d;
        best = j;
      }
    }
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const b = best < 0 ? 0 : si.getComponent(best, k);
      const x =
        best < 0 || NOT_HARNESS.includes(b) ? 0 : sw.getComponent(best, k);
      idx[i * 4 + k] = b;
      w[i * 4 + k] = x;
      sum += x;
    }
    if (sum > 0) for (let k = 0; k < 4; k++) w[i * 4 + k] /= sum;
    else {
      idx[i * 4] = BONE.spine;
      w[i * 4] = 1;
    }
  }
  g.setAttribute('skinIndex', new BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new BufferAttribute(w, 4));
}

/** A tether from the collar on the chest (`from`) to the helmet (`to`): each end rides its own, in between both. */
function rideTether(g: BufferGeometry, from: Vector3, to: Vector3): void {
  const pos = g.getAttribute('position');
  const n = pos.count;
  const idx = new Uint8Array(n * 4);
  const w = new Float32Array(n * 4);
  const d = to.clone().sub(from);
  const len2 = d.lengthSq() || 1;
  const p = new Vector3();
  for (let i = 0; i < n; i++) {
    const t = Math.max(
      0,
      Math.min(1, p.fromBufferAttribute(pos, i).sub(from).dot(d) / len2),
    );
    idx.set([BONE.spine, BONE.head, 0, 0], i * 4);
    w.set([1 - t, t, 0, 0], i * 4);
  }
  g.setAttribute('skinIndex', new BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new BufferAttribute(w, 4));
}

/** Takes the pose `bones` off a posed part with skin weights: back to the frame its bones move it from. */
function unpose(g: BufferGeometry, bones: Matrix4[]): void {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const si = g.getAttribute('skinIndex');
  const sw = g.getAttribute('skinWeight');
  const m = new Matrix4();
  const e = m.elements;
  const p = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    e.fill(0);
    for (let k = 0; k < 4; k++) {
      const x = sw.getComponent(i, k);
      if (x <= 0) continue;
      const be = bones[si.getComponent(i, k)].elements;
      for (let j = 0; j < 16; j++) e[j] += x * be[j];
    }
    m.invert();
    p.fromBufferAttribute(pos, i).applyMatrix4(m);
    pos.setXYZ(i, p.x, p.y, p.z);
    p.fromBufferAttribute(nor, i).transformDirection(m);
    nor.setXYZ(i, p.x, p.y, p.z);
  }
}

/**
 * Turned in all the way, the driver's body goes with the arms: the chest turns into the corner (rad), the back comes a
 * little off the seat (rad), the head looks into the corner (rad), and a shoulder comes forward for a hand that is far
 * (m). It is what lets the upper hand reach the top of the rim.
 */
const TWIST = 0.2;
const SIT_IN = 0.06;
const LOOK = 0.32;
/** Slight head tilt into a turn toward the apex (rad at full lock). */
const HEAD_ROLL = 0.085;
const SHRUG = 0.035;

/** What moves a crew besides the wheel, passed optionally to the pose (all zero / unset = the pose as built). */
export interface DriverMotion {
  /** Chest breathing settle (-1..1). */
  breath: number;
  /** Subtle head pitch bob (-1..1). */
  bob: number;
  /** Subtle head glance/roll micro-drift (-1..1). */
  sway: number;
  /** Thrown by the car: the head and shoulders forward (braking, landing; rad at the head) ... */
  pitch?: number;
  /** ... and to the figure's right (a left-hand corner; rad at the head). */
  roll?: number;
  /** Driver: how far the hand on the middle of the car is off the rim and on a lever (0..1) ... */
  lever?: number;
  /** ... which one (0 = gear lever, 1 = handbrake) ... */
  brake?: number;
  /** ... and which way it moves it (+ = pulled back, m). */
  throw?: number;
  /** Co-driver: eyes up from the notes to the road (0..1). */
  glance?: number;
  /** Co-driver: a sheet of the notes being turned over (0..1; 0 = none). */
  page?: number;
}
/** How much of a throw the shoulders take, of what the head does (the harness holds the chest). */
const CHEST = 0.3;
/** How straight an arm is (of 1) before its shoulder starts to come forward. */
const EASY = 0.88;
/**
 * How far a hand follows the rim (rad): down, the bottom hand of a turn (further it would be under the hub and the arm
 * in the lap), and up, the top one. Past that the rim slides through it, one hand pulling and the other feeding.
 */
const HAND_DOWN = 0.9;
const HAND_UP = 1.15;
/** How far a fist rolls round the rim for the back of the hand to stay in line with the forearm (rad). */
const FIST_ROLL = 0.9;
/** How straight a driver's arm gets at most turning the wheel (1 = locked straight). */
const STRAIGHT = 0.97;
/** The steering wheel's turn at which the driver has turned in all the way (rad). */
const TURNED_IN = Math.PI / 2;

/** Turn by `angle` about the line through `at` along `axis` (unit). */
function about(at: Vector3, axis: Vector3, angle: number): Matrix4 {
  return new Matrix4()
    .makeTranslation(at.x, at.y, at.z)
    .multiply(new Matrix4().makeRotationAxis(axis, angle))
    .multiply(new Matrix4().makeTranslation(-at.x, -at.y, -at.z));
}

/**
 * The levers beside the wheel, on the middle of the car, as grips of the hand that works them (figure frame): a
 * sequential gear lever and the hydraulic handbrake, both within the driver's reach.
 */
function leversOf(cp: Cockpit, sat: Posed): { grips: Grip[]; hand: number } {
  const rig = bodyRig(MODEL);
  const { hip, scale } = sat.sit;
  const wheel = wheelAt(cp).sub(hip).divideScalar(scale);
  // The driver's side of the car (+x = left): the levers are on the other hand.
  const side = cp.rhd ? -1 : 1;
  const hand = side > 0 ? 1 : 0;
  const shoulder = v(
    -rig.shoulder.x * side,
    rig.shoulder.y,
    rig.shoulder.z,
  ).applyMatrix4(sat.pose.lean);
  const most =
    0.93 *
    (rig.elbow.distanceTo(rig.shoulder) * ARM +
      rig.wrist.distanceTo(rig.elbow));
  const out = cp.wheel.r / scale;
  const grips = [
    [out + 0.07, -0.11, 0.0],
    [out + 0.11, 0.02, -0.13],
  ].map(([x, y, z]): Grip => {
    const at = wheel.clone().add(v(-side * x, y, z));
    const d = at.distanceTo(shoulder);
    if (d > most)
      at.sub(shoulder)
        .multiplyScalar(most / d)
        .add(shoulder);
    return {
      at,
      bar: v(0, 1, 0.12).normalize(),
      outer: v(-side, 0, 0),
      far: v(0, -0.12, 1).normalize(),
      r: 0.014,
    };
  });
  return { grips, hand };
}

/** The levers themselves: a rod from the tunnel to each grip, with a knob or a sleeve where the hand goes. */
function leverParts(cp: Cockpit, sat: Posed, hi: boolean): BufferGeometry[] {
  const { hip, scale } = sat.sit;
  const floor = (cp.floor - hip.y) / scale;
  const sides = hi ? 6 : 4;
  return leversOf(cp, sat).grips.flatMap((g, i) => {
    const along = (d: number): Vector3 =>
      g.at.clone().addScaledVector(g.bar, d);
    const foot = v(g.at.x, floor + 0.05, g.at.z + 0.07);
    return [
      tubeAlong(
        [foot, along(-0.05), along(0.03)],
        [0.011, 0.008, 0.008],
        sides,
        i ? '#8d9298' : '#b4b8bd',
        HAT,
        undefined,
        1,
        [false, false],
      ),
      tubeAlong(
        [along(-0.045), along(-0.02), along(0.035)],
        [g.r, g.r + 0.002, g.r],
        sides,
        i ? '#b3201c' : '#17181b',
        HAT,
      ),
    ];
  });
}

/** A figure of a crew as built, for posing: the driver (`driverRig`) or the co-driver (`codriverRig`). */
export type DriverRig = ReturnType<typeof seatRig>;

function seatRig(cockpit: Cockpit, codriver: boolean) {
  const cp = fitted(cockpit);
  const sat = sitIn(cockpit, codriver);
  const rig = bodyRig(MODEL);
  const bones = poseBones(MODEL, sat.pose).bones;
  const { hip, scale } = sat.sit;
  const place = new Matrix4()
    .makeTranslation(hip.x, hip.y, hip.z)
    .multiply(new Matrix4().makeScale(scale, scale, scale));
  const tilt = (cp.wheel.tilt * Math.PI) / 180;
  const arms = [1, -1].map((sd, i) => {
    /** The middle of the wrist in the rest frame: the glove's wrist is built where the pose takes it. */
    const mid = v(
      (rig.wrist.x + WRIST_OFF[0]) * sd,
      rig.wrist.y + WRIST_OFF[1],
      rig.wrist.z + WRIST_OFF[2],
    );
    const fore = bones[BONE.foreL + i];
    const joint = v(rig.wrist.x * sd, rig.wrist.y, rig.wrist.z).applyMatrix4(
      fore,
    );
    const h = sat.hands[i];
    const shoulder = v(rig.shoulder.x * sd, rig.shoulder.y, rig.shoulder.z);
    return {
      shoulder,
      /** How far the arm reaches as built: only past that does the shoulder come forward. */
      built: joint.distanceTo(shoulder.clone().applyMatrix4(sat.pose.lean)),
      mid,
      lu: rig.elbow.distanceTo(rig.shoulder) * ARM,
      lf: rig.wrist.distanceTo(rig.elbow),
      pole: codriver
        ? sd > 0
          ? v(0.72, -1, -0.45)
          : v(-0.88, -0.92, -0.56)
        : v(sd * 0.55, -1, -0.2),
      grip: h.grip,
      wrist: h.wrist.clone(),
      fore: h.fore.clone(),
      /** From the wrist joint to the middle of the wrist as built. */
      off: h.wrist.clone().sub(joint),
    };
  });
  return {
    pose: sat.pose,
    /** The bones as built. */
    built: bones,
    place,
    /** The wheel in the figure's frame: the centre of its rim, the column toward the dash. */
    wheel: wheelAt(cp).sub(hip).divideScalar(scale),
    axis: v(0, -Math.sin(tilt), Math.cos(tilt)),
    arms,
    levers: codriver ? undefined : leversOf(cp, sat),
    book: sat.book,
  };
}

/** The driver of a cockpit as built, for posing with `driverPose`. */
export const driverRig = (cockpit: Cockpit): DriverRig =>
  seatRig(cockpit, false);
/** The co-driver, for `codriverPose`. */
export const codriverRig = (cockpit: Cockpit): DriverRig =>
  seatRig(cockpit, true);

/** A rigid move of a hand from the grip it was built in to `to`. */
function regrip(from: Grip, to: Grip): Matrix4 {
  const basis = (g: Grip): Matrix4 => {
    const x = g.bar.clone().normalize();
    const y = g.outer.clone().addScaledVector(x, -g.outer.dot(x)).normalize();
    const z = x.clone().cross(y);
    return new Matrix4().makeBasis(x, y, z);
  };
  return new Matrix4()
    .makeTranslation(to.at.x, to.at.y, to.at.z)
    .multiply(basis(to).multiply(basis(from).transpose()))
    .multiply(
      new Matrix4().makeTranslation(-from.at.x, -from.at.y, -from.at.z),
    );
}

/** `hand` (a rigid move of the glove built at `grip`) taken `t` of the way to another one. */
function between2(
  hand: Matrix4,
  other: Matrix4,
  grip: Vector3,
  t: number,
): Matrix4 {
  const p = grip.clone().applyMatrix4(hand);
  const q = new Quaternion().setFromRotationMatrix(hand);
  p.lerp(grip.clone().applyMatrix4(other), t);
  // Up and over what lies between.
  p.y += Math.sin(Math.PI * t) * 0.03;
  q.slerp(new Quaternion().setFromRotationMatrix(other), t);
  return new Matrix4()
    .compose(p, q, new Vector3(1, 1, 1))
    .multiply(new Matrix4().makeTranslation(-grip.x, -grip.y, -grip.z));
}

/**
 * The body with the trunk and head where they are and the arms reaching for the hands: `handOf` gives each hand's move
 * from its built grip, knowing where its forearm comes from.
 */
function reachFor(
  rig: DriverRig,
  lean: Matrix4,
  head: Matrix4,
  handOf: (i: number, low: Vector3) => Matrix4,
): { bones: Matrix4[]; hands: Matrix4[] } {
  const state = rig.arms.map((a, i) => ({
    sh: a.shoulder.clone().applyMatrix4(lean),
    off: a.off.clone(),
    low: rig.pose.arm[i].low.clone(),
    up: rig.pose.arm[i].up.clone(),
    hand: new Matrix4(),
    shrug: v(0, 0, 0),
  }));
  let bones: Matrix4[] = [];
  for (let pass = 0; pass < 4; pass++) {
    rig.arms.forEach((a, i) => {
      const s = state[i];
      s.hand = handOf(i, s.low);
      // The shoulder comes forward for what the arm does not reach with ease.
      const to = a.wrist.clone().applyMatrix4(s.hand).sub(s.off);
      const far = to.clone().sub(s.sh);
      const over = far.length() - Math.max(a.built, EASY * (a.lu + a.lf));
      s.shrug.copy(far).setLength(Math.max(0, Math.min(SHRUG, over)));
      // The rising hand's elbow flares slightly outward while the falling hand's elbow tucks closer to the ribs.
      const sd = i === 0 ? 1 : -1;
      const at = a.grip.at.clone().applyMatrix4(s.hand);
      const lift = Math.max(-1, Math.min(1, (at.y - a.grip.at.y) / 0.16));
      const pole = a.pole
        .clone()
        .add(
          v(
            sd * Math.max(-0.18, Math.min(0.28, lift * 0.25)),
            lift * 0.16,
            -Math.abs(lift) * 0.08,
          ),
        );
      const r = reach(s.sh.clone().add(s.shrug), to, a.lu, a.lf, pole);
      s.up = r.up;
      s.low = r.low;
    });
    bones = poseBones(MODEL, {
      ...rig.pose,
      lean,
      head,
      arm: [
        { up: state[0].up, low: state[0].low },
        { up: state[1].up, low: state[1].low },
      ],
    }).bones;
    rig.arms.forEach((a, i) => {
      const sd = i === 0 ? 1 : -1;
      // The arm hangs off the shoulder where it has come to.
      const { x, y, z } = state[i].shrug;
      const moved = new Matrix4().makeTranslation(x, y, z);
      for (const b of [BONE.upL + i, BONE.foreL + i])
        bones[b].premultiply(moved);
      const fore = bones[BONE.foreL + i];
      const jointRest = a.mid
        .clone()
        .sub(v(WRIST_OFF[0] * sd, WRIST_OFF[1], WRIST_OFF[2]));
      state[i].off
        .copy(a.mid)
        .applyMatrix4(fore)
        .sub(jointRest.applyMatrix4(fore));
    });
  }
  return { bones, hands: state.map((s) => s.hand) };
}

/**
 * The bones of a co-driver (`DRIVER_BONES`, into `out`, in the car's frame): the notes stay with the chest, the head
 * comes up to the road and down again, and the hand at the sheet's edge lifts it over the top.
 */
export function codriverPose(
  rig: DriverRig,
  out: Matrix4[],
  motion?: DriverMotion,
): void {
  const pitch = motion?.pitch ?? 0;
  const roll = motion?.roll ?? 0;
  const lean = new Matrix4()
    .makeRotationZ(roll * CHEST)
    .multiply(
      new Matrix4().makeRotationX(
        pitch * CHEST + (motion?.breath ?? 0) * 0.008,
      ),
    )
    .multiply(rig.pose.lean);
  const head = new Matrix4()
    .makeRotationZ(roll * (1 - CHEST))
    .multiply(
      new Matrix4().makeRotationX(
        pitch * (1 - CHEST) +
          (motion?.bob ?? 0) * 0.012 -
          (motion?.glance ?? 0) * 0.3,
      ),
    )
    .multiply(rig.pose.head)
    .multiply(new Matrix4().makeRotationY((motion?.sway ?? 0) * 0.02));
  // How the chest has moved since the figure was built: the notes and the hands go with it.
  const chest = poseBones(MODEL, { ...rig.pose, lean }).bones[BONE.spine];
  const moved = chest.clone().multiply(rig.built[BONE.spine].clone().invert());
  // The sheet turns about the top edge of the notes: towards the co-driver, up and round behind the board.
  const page = motion?.page ?? 0;
  const [at, up, nor] = rig.book!;
  const top = at.clone().addScaledVector(up, NOTES_TOP);
  const across = up.clone().cross(nor).normalize();
  // Turning from below the hinge towards `nor` is a turn about -across (across x -up = nor).
  const turn = (angle: number): Matrix4 => about(top, across, -angle);
  const sheet = turn(Math.PI * 2 * smooth(0.15, 0.85, page));
  // The hand takes the edge, lifts it part of the way and lets go.
  const lift = turn(Math.sin(Math.PI * smooth(0, 0.75, page)) * 0.75);
  const { bones, hands } = reachFor(rig, lean, head, (i) =>
    i === 1 ? moved.clone().multiply(lift) : moved,
  );
  for (let b = 0; b < BONES; b++) out[b].multiplyMatrices(rig.place, bones[b]);
  hands.forEach((h, i) => out[HAND_BONE[i]].multiplyMatrices(rig.place, h));
  out[PROP_BONE].copy(rig.place).multiply(moved).multiply(sheet);
}

/**
 * The bones of a rigged driver (`DRIVER_BONES`, into `out`, in the car's frame) with the steering wheel turned by
 * `angle` (rad about the column toward the dash: + = a right turn). The hands stay on the rim and turn with it (each
 * as far as it follows, `HAND_UP` / `HAND_DOWN`, and as the arm reaches), rolling round it so that the wrist stays in
 * line with the forearm; the arms reach for them; the chest turns a little into the corner and the head looks into it.
 * `motion` throws the body about and takes a hand to the levers. Returns how far each hand turned with the wheel
 * (left, right).
 */
export function driverPose(
  rig: DriverRig,
  angle: number,
  out: Matrix4[],
  motion?: DriverMotion,
): number[] {
  const share = Math.max(-1, Math.min(1, angle / TURNED_IN));
  const breath = motion?.breath ?? 0;
  const bob = motion?.bob ?? 0;
  const sway = motion?.sway ?? 0;
  const pitch = motion?.pitch ?? 0;
  const roll = motion?.roll ?? 0;
  // Off the seat back: none of it round the straight-ahead, where the wheel only wanders.
  const sit = SIT_IN * share * share + breath * 0.008;
  const lean = new Matrix4()
    .makeRotationZ(roll * CHEST)
    .multiply(new Matrix4().makeRotationX(sit + pitch * CHEST))
    .multiply(rig.pose.lean)
    .multiply(new Matrix4().makeRotationY(-TWIST * share));
  // The head looks into the corner and leans slightly toward the apex (+Z roll dips right ear down on a right turn).
  const head = new Matrix4()
    .makeRotationZ(roll * (1 - CHEST))
    .multiply(
      new Matrix4().makeRotationX(
        pitch * (1 - CHEST) - sit * 0.9 + bob * 0.014,
      ),
    )
    .multiply(rig.pose.head)
    .multiply(new Matrix4().makeRotationY(-LOOK * share + sway * 0.018))
    .multiply(new Matrix4().makeRotationZ(HEAD_ROLL * share + sway * 0.008));
  const { wheel, axis } = rig;
  const turns = rig.arms.map((a) => {
    const sh = a.shoulder.clone().applyMatrix4(lean);
    // How far this hand goes with the rim.
    const rises =
      a.grip.at.clone().applyMatrix4(about(wheel, axis, angle)).y > a.grip.at.y;
    const most = rises ? HAND_UP : HAND_DOWN;
    const turn = Math.max(-most, Math.min(most, angle));
    const reaches = (t: number): boolean =>
      a.wrist
        .clone()
        .applyMatrix4(about(wheel, axis, t))
        .sub(a.off)
        .distanceTo(sh) <
      STRAIGHT * (a.lu + a.lf) + SHRUG;
    if (reaches(turn)) return turn;
    let lo = 0;
    let hi = turn;
    for (let k = 0; k < 10; k++) {
      const mid = (lo + hi) / 2;
      if (reaches(mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  });
  const flat = (x: Vector3, n: Vector3): Vector3 =>
    x.clone().addScaledVector(n, -x.dot(n));
  // The hand on the middle of the car's way to a lever.
  const off = motion?.lever ?? 0;
  const levers = rig.levers;
  let lever: Matrix4 | undefined;
  if (off > 0 && levers) {
    const [gear, brake] = levers.grips;
    const built = rig.arms[levers.hand].grip;
    const mix = motion?.brake ?? 0;
    lever = regrip(built, {
      ...gear,
      at: gear.at.clone().lerp(brake.at, mix),
    });
    lever.premultiply(
      new Matrix4().makeTranslation(0, 0, -(motion?.throw ?? 0)),
    );
  }
  const { bones, hands } = reachFor(rig, lean, head, (i, low) => {
    const a = rig.arms[i];
    const turned = about(wheel, axis, turns[i]);
    // The fist rolls round the rim, toward where the forearm now comes from.
    const at = a.grip.at.clone().applyMatrix4(turned);
    const bar = a.grip.bar.clone().transformDirection(turned);
    const was = flat(a.fore.clone().transformDirection(turned), bar);
    const now = flat(low, bar);
    let roll = 0;
    if (was.lengthSq() > 1e-6 && now.lengthSq() > 1e-6) {
      roll = Math.atan2(was.clone().cross(now).dot(bar), was.dot(now));
      roll = Math.max(-FIST_ROLL, Math.min(FIST_ROLL, roll));
    }
    const hand = about(at, bar, roll).multiply(turned);
    return lever && i === levers!.hand
      ? between2(hand, lever, a.grip.at, Math.min(1, off))
      : hand;
  });
  for (let b = 0; b < BONES; b++) out[b].multiplyMatrices(rig.place, bones[b]);
  hands.forEach((h, i) => out[HAND_BONE[i]].multiplyMatrices(rig.place, h));
  // What stands beside the figure stays where it is.
  out[PROP_BONE].copy(rig.place);
  return turns;
}

/** The crew hold their heads up over the shoulders: how far behind the base body's own (m). */
const HEAD_BACK = 0.045;

/**
 * The balaclava's neck: a sleeve from inside the suit's collar up into the helmet (pelvis frame), carried by the chest
 * at its foot and by the head at its top.
 */
function balaclavaNeck(hi: boolean): Surf {
  const [cols, rows] = hi ? [20, 5] : [10, 3];
  const n = (cols + 1) * (rows + 1);
  const a = {
    pos: new Float32Array(n * 3),
    nor: new Float32Array(n * 3),
    w: new Float32Array(n * BONES),
    arm: new Float32Array(n),
    leg: new Float32Array(n),
  };
  const idx: number[] = [];
  for (let r = 0; r <= rows; r++)
    for (let c = 0; c <= cols; c++) {
      const i = r * (cols + 1) + c;
      const up = r / rows;
      const at = (c / cols) * Math.PI * 2;
      const y = 0.575 + 0.145 * up;
      a.pos.set(
        [Math.sin(at) * 0.063, y, -0.03 + Math.cos(at) * (0.05 + 0.006 * up)],
        i * 3,
      );
      a.nor.set([Math.sin(at), 0, Math.cos(at)], i * 3);
      const head = 0.08 + 0.82 * up * up;
      a.w[i * BONES + BONE.spine] = 1 - head;
      a.w[i * BONES + BONE.head] = head;
      if (r < rows && c < cols)
        idx.push(i, i + 1, i + cols + 2, i, i + cols + 2, i + cols + 1);
    }
  return { n, idx, a };
}

/** The white of a name patch: it takes its letters and border from the suit's shading map. */
const PATCH = '#f4f4f0';
/** A name patch on the left of the chest, outside the harness: its middle (from the neck down) and width (m). */
const PATCH_AT = { x: 0.168, down: 0.17, width: 0.072 };

/**
 * The name patch of a seat: the piece of the suit's chest it covers, a hair above it, showing the patch drawn in an
 * unused corner of the shading map (scripts/crew/suit.py).
 */
function namePatch(
  lod: number,
  abs: (typeof RIGS)['male'],
  codriver: boolean,
): Surf {
  const s = suitSurf(lod);
  const [u0, v0, lw, lh] = CREW_SUIT.labels[codriver ? 1 : 0];
  const { x: cx, down, width } = PATCH_AT;
  const height = (width * lh) / lw;
  const cy = abs.neck[0] - down;
  const x = (i: number): number => s.a.pos[i * 3] - (cx - width / 2);
  const y = (i: number): number =>
    s.a.pos[i * 3 + 1] + abs.hip - (cy - height / 2);
  const cut = clipAll(s, [
    field(s, x),
    field(s, (i) => width - x(i)),
    field(s, y),
    field(s, (i) => height - y(i)),
    field(s, (i) => s.a.nor[i * 3 + 2] - 0.25),
  ]);
  const uv = new Float32Array(cut.n * 2);
  for (let i = 0; i < cut.n; i++) {
    uv[i * 2] = u0 + ((cut.a.pos[i * 3] - (cx - width / 2)) / width) * lw;
    uv[i * 2 + 1] =
      v0 + ((cut.a.pos[i * 3 + 1] + abs.hip - (cy - height / 2)) / height) * lh;
  }
  return {
    n: cut.n,
    idx: cut.idx,
    a: { ...cut.a, pos: offset(cut, () => 0.0035).a.pos, uv },
  };
}

/** How much light reaches the bottom of the cabin, of what reaches the shoulders. */
const FOOTWELL = 0.5;

/**
 * Darkens what sits low in the cabin (heights in the figure's frame: `low` and below the darkest, from `high` up
 * untouched). Baked into the colours: the crew casts no shadow of its own, to keep it cheap.
 */
function cabinShade(parts: BufferGeometry[], low: number, high: number): void {
  for (const g of parts) {
    const pos = g.getAttribute('position');
    const color = g.getAttribute('color');
    for (let i = 0; i < pos.count; i++) {
      const k = FOOTWELL + (1 - FOOTWELL) * smooth(low, high, pos.getY(i));
      color.setXYZ(i, color.getX(i) * k, color.getY(i) * k, color.getZ(i) * k);
    }
  }
}

/** How far round a strap the suit is in its shade (m), and how dark right at its edge. */
const CONTACT = 0.022;
const CONTACT_DARK = 0.55;

/** Darkens the suit along the edges of the harness, so the webbing sits in the cloth and not on a picture of it. */
function shadeUnder(suit: BufferGeometry, harness: BufferGeometry[]): void {
  const pos = suit.getAttribute('position');
  const color = suit.getAttribute('color');
  const straps = harness.flatMap(
    (g) => (g.userData.strap as { pts: Vector3[]; width: number }) ?? [],
  );
  const p = new Vector3();
  const on = new Vector3();
  const line = new Line3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    let gap = CONTACT;
    for (const s of straps)
      for (let k = 1; k < s.pts.length; k++) {
        line.set(s.pts[k - 1], s.pts[k]).closestPointToPoint(p, true, on);
        gap = Math.min(gap, p.distanceTo(on) - s.width / 2);
      }
    if (gap >= CONTACT) continue;
    const k = CONTACT_DARK + (1 - CONTACT_DARK) * Math.max(0, gap / CONTACT);
    color.setXYZ(i, color.getX(i) * k, color.getY(i) * k, color.getZ(i) * k);
  }
}

/** The crew of a car as parts with the look of their material: `codriver` picks the seat. */
export function buildCrew(
  codriver: boolean,
  lod: number,
  params: CrewParams,
): CrewPart[] {
  const hi = lod === 0;
  const lv = params.livery;
  const sat = sitIn(params.cockpit, codriver);
  const bp = poseBones(MODEL, sat.pose);
  const t = tailor(MODEL, lod);
  const abs = RIGS[MODEL];
  const rig = bodyRig(MODEL);
  const warp = (s: Surf, out: Float32Array): void =>
    widen(s.a.pos, s.a.arm, s.n, abs, 1, out);

  // The suit. Nothing of the body itself shows: between the collar and the helmet there is the balaclava.
  const suit = raceSuit(t, lv, hi);
  // A rigged figure: every part is built posed as ever, with the bones it rides; the pose comes off at the end.
  const skin = !!params.rigged;
  const neck = balaclavaNeck(hi);
  const sock = posed(neck, bp.bones, warp, []);
  if (skin) rideBody(sock, neck.a.w);
  const sockPos = sock.getAttribute('position');
  const count = sockPos.count;
  const sockColor = new Color(BALACLAVA);
  const neckLo = abs.neck[0] - abs.hip - 0.08;
  const neckHi = abs.head[1] - abs.hip - 0.1;
  const sockColors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    // Subtle shading down the balaclava neck crease so it does not glow flat under the helmet rim.
    const t = Math.max(
      0,
      Math.min(1, (sockPos.getY(i) - neckLo) / Math.max(0.05, neckHi - neckLo)),
    );
    const k = 0.78 + 0.22 * (1 - Math.abs(t * 2 - 1));
    sockColors[i * 3] = sockColor.r * k;
    sockColors[i * 3 + 1] = sockColor.g * k;
    sockColors[i * 3 + 2] = sockColor.b * k;
  }
  sock.setAttribute('color', new BufferAttribute(sockColors, 3));
  sock.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
  const cloth = (list: Surf[]): BufferGeometry => {
    const s = easeArmpits(join(list), t.body.s);
    const g = posed(s, bp.bones, warp, ['uv', 'color']);
    if (skin) rideBody(g, s.a.w);
    g.userData.cell = -1;
    return g;
  };
  // The suit keeps its own uvs (its fold maps): a material of its own.
  const suited = join([
    ...suit.map((p) => withColor(p.s, p.color)),
    ...(hi ? [withColor(namePatch(t.lod, abs, codriver), PATCH)] : []),
  ]);
  const worn = posed(suited, bp.bones, warp, ['uv', 'color']);
  if (skin) rideBody(worn, suited.a.w);
  const parts: BufferGeometry[] = [
    cloth(
      racingBoots(
        MODEL,
        { upper: '#17181b', sole: '#2b2c30', band: '#3a3c42' },
        hi,
      ),
    ),
    tag(sock, HAT),
  ];

  // Helmet on the head.
  const headAt = bp.bones[BONE.head]
    .clone()
    .multiply(
      new Matrix4().makeTranslation(
        rig.head.x,
        rig.head.y,
        rig.head.z - HEAD_BACK,
      ),
    );
  const hel = helmet(lv, hi);
  hel.shell.applyMatrix4(headAt);
  const trim = hel.trim.toNonIndexed();
  hel.trim.dispose();
  trim.applyMatrix4(headAt);
  parts.push(tag(trim, HAT));

  if (skin)
    for (const g of parts)
      if (!g.getAttribute('skinIndex')) rideBone(g, BONE.head);
  sat.hands.forEach((h, i) => {
    for (const g of gripGlove(
      h.grip,
      h.wrist,
      h.fore,
      GLOVE_COLOR,
      hi,
      lv.second,
    )) {
      if (skin) rideBone(g, HAND_BONE[i]);
      parts.push(g);
    }
  });
  if (sat.book) {
    const { pad, sheet } = notes(...sat.book, hi);
    if (skin) {
      for (const g of pad) rideBone(g, BONE.spine);
      for (const g of sheet) rideBone(g, PROP_BONE);
    }
    parts.push(...pad, ...sheet);
  }
  if (!codriver)
    for (const g of leverParts(fitted(params.cockpit), sat, hi)) {
      if (skin) rideBone(g, PROP_BONE);
      parts.push(g);
    }
  const harness = restraint(t, bp.bones, headAt, worn, webbingOn(lv), hi);
  shadeUnder(worn, harness);
  for (const g of harness) {
    if (skin) {
      const rides = g.userData.rides as Rides | undefined;
      if (rides === 'chest') rideBone(g, BONE.spine);
      else if (rides) rideTether(g, rides.from, rides.to);
      else rideNear(g, worn, hi ? 5 : 2);
    }
    parts.push(g);
  }

  const atlas = merge(
    parts.map((p) => {
      const m = p.userData.cell === -1 ? p : mapCell(p, p.userData.cell ?? HAT);
      if (!m.index)
        m.setIndex(
          Array.from({ length: m.getAttribute('position').count }, (_, i) => i),
        );
      return m;
    }),
  );

  // Into the car: the figure's frame has its origin at the hips.
  const { hip, scale } = sat.sit;
  const place = new Matrix4()
    .makeTranslation(hip.x, hip.y, hip.z)
    .multiply(new Matrix4().makeScale(scale, scale, scale));
  // Low in the cabin less of the sky gets in: the lap and legs sit in the shade of the doors and the dash.
  const cp = fitted(params.cockpit);
  cabinShade(
    [atlas, worn],
    (cp.seat.cushion - hip.y) / scale,
    (wheelAt(cp).y + 0.08 - hip.y) / scale,
  );
  if (skin) {
    // Out of the pose: `driverPose` / `codriverPose` put the figure in the car.
    rideBone(hel.shell, BONE.head);
    const built = [...bp.bones, new Matrix4(), new Matrix4(), new Matrix4()];
    for (const g of [atlas, worn, hel.shell]) {
      unpose(g, built);
      g.computeBoundingSphere();
    }
  } else
    for (const g of [atlas, worn, hel.shell]) {
      g.applyMatrix4(place);
      g.computeBoundingSphere();
    }
  return [
    { geometry: atlas, look: 'atlas' },
    { geometry: worn, look: 'crew_suit' },
    { geometry: hel.shell, look: 'crew_gloss' },
  ];
}

/** How the crew sits in a cockpit (tests, tuning): hips, lean of the back (rad), size. */
export function crewSit(
  cockpit: Cockpit,
  codriver: boolean,
): { hip: Vector3; lean: number; scale: number; recline: number } {
  const [z0, y0, z1, y1] = fitted(cockpit).seat.back;
  return {
    ...sitIn(cockpit, codriver).sit,
    recline: Math.atan2(z0 - z1, y1 - y0),
  };
}

/** A cockpit to show the crew in on its own (asset viewer): a modern rally car's. */
const DEMO: Cockpit = {
  seat: { x: 0.33, cushion: 0.32, back: [-0.42, 0.55, -0.56, 1.0] },
  wheel: { at: [0.315, 0.848, 0.14], r: 0.161, tilt: 16.8 },
  roof: 1.38,
  floor: 0.25,
};

const MOTIFS: CrewMotif[] = [
  'plain',
  'stripes',
  'slant',
  'split',
  'peaks',
  'swoosh',
  'checker',
];

/** A livery to show the crew in on its own: the colours of a service-park team, each motif in turn. */
function demoLivery(k: number): CrewLivery {
  const team = TEAMS[k % TEAMS.length];
  const motif = MOTIFS[k % MOTIFS.length];
  return motif === 'plain'
    ? plainCrew(team.base)
    : { main: team.base, second: team.accent, third: team.accent2, motif };
}

/**
 * Catalog builder. Variant % 2 = the seat (driver, co-driver); `params` (`CrewParams`) names the car, without them it
 * is a demo cockpit and the livery of team variant / 2 (every motif in turn). The parts carry the look of their
 * material (`CrewLook`) in place of one: assets/people-pool.ts `materialOf` turns it into the material.
 */
export const crewSeated: AssetBuilder = ({ variant, lod, params }) => {
  const p = (params as CrewParams | undefined) ?? {
    cockpit: DEMO,
    livery: demoLivery(Math.floor(variant / 2)),
  };
  return {
    parts: buildCrew(variant % 2 === 1, lod, p).map((part) => ({
      geometry: part.geometry,
      material: part.look as unknown as Material,
    })),
  };
};
