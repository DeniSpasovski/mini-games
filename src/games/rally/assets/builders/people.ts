import { CREW_LONG, SPECTATOR_CAST, SPECTATOR_WINTER } from '../catalog';
import {
  CylinderGeometry,
  BufferAttribute,
  Euler,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  Shape,
  SphereGeometry,
  Vector2,
  Vector3,
  BufferGeometry,
  type Material,
} from 'three';
import { Rng } from '../../../../shared/rng';
import { merge, paint } from '../../engine/geo';
import { getMaterial } from '../../engine/materials';
import { castLookMaterial, shirtLook } from '../shirts/spectator-shirts';
import {
  BAG,
  GLOVE,
  HAIR,
  HAT,
  HEAD,
  HIVIS,
  JEANS,
  KNIT,
  REFLECT,
  SHOE,
  SKIN,
  TROUSERS,
  along,
  block,
  cellUV,
  mapCell,
  tag,
  tube,
} from './people-parts';
import { packNormals, type BodyModel, type BodyPose } from './people-body';
import {
  type ArmRest,
  CAST_SIZE,
  COLD_CAST,
  castGeometry,
  castIndex,
  castPerson,
  castPose,
  wearAttribute,
  type Wear,
  headTurnAttribute,
  reachHands,
  settleLimbs,
} from './people-cast';
import type { AssetBuilder } from '../types';
import { buildTyre, rimLip } from '../../cars/shared/tyre-mesh';
import { WHEEL_RIM } from '../../engine/people-cast.data';
import { EVENT_COLOR, TEAMS } from './teams';

/**
 * People kit. Close up (LOD 0 / 1) a figure is a person of the cast (people-cast.ts: MakeHuman people, credits in
 * THIRD-PARTY.md) posed by joint angles, with props on the posed hands; staff wear their team's or vest's colours. Far
 * away it is a low-poly stand-in in an outfit's colours: `farJointedFigure` / `farCrowdFigure` at 60-220 m (LOD 2),
 * `farSilhouette` at 220-520 m (LOD 3). Static: the poses are the animation. Front faces +Z, the origin is on the
 * ground between the feet (a figure is lifted so its lowest point sits there, whatever the pose).
 */

/** Segment lengths (m). */
export const THIGH = 0.44;
export const SHIN = 0.43;
export const TORSO = 0.56;
export const UPPER = 0.29;
export const FORE = 0.27;
export const HEAD_R = 0.124;

/** Arm / leg pose: swing (rad, + = forward) and spread (+ = outward) of the upper part, bend of the lower part. */
interface Limb {
  /** Upper arm / thigh swing forward from hanging straight down. */
  p: number;
  /** Spread away from the body. */
  ab: number;
  /** Elbow / knee bend: the lower part swings forward (arm) / back (leg) by this much more. */
  bend: number;
  /** Spread of the forearm when it differs from the upper arm (negative = across the body). */
  ab2?: number;
  /** Turns a leg outward about the upright: knee and toes away from the middle. */
  out?: number;
}

type Prop =
  | 'tyre'
  | 'laptop'
  | 'camera'
  | 'phone'
  | 'phoneUp'
  | 'helmet'
  | 'bottle'
  | 'lens'
  | 'lensLow'
  | 'video'
  | 'tripod'
  | 'flag'
  | 'smallFlag'
  | 'flagMk'
  | 'flagUs'
  | 'flagDe'
  | 'sign'
  | 'radio';

export interface Pose {
  /** Torso pitch forward / roll sideways, head pitch / turn (rad). */
  lean?: number;
  sway?: number;
  head?: number;
  turn?: number;
  legL: Limb;
  legR: Limb;
  armL: Limb;
  armR: Limb;
  prop?: Prop;
  /** Lie on the back (a creeper under a car), feet towards +Z. */
  lie?: boolean;
  /** Soles flat on the ground however far the shins lean. */
  flatFeet?: boolean;
  /** The arms reach for this instead of taking `armL` / `armR` (cast figures, each to their own joints). */
  rest?: ArmRest;
  /** Cast figures fold their arms (`foldedArms`); `armL` / `armR` are the far stand-ins'. */
  folded?: boolean;
}

const UP = new Vector3(0, 1, 0);

const limb = (p: number, ab = 0.1, bend = 0.1, ab2?: number): Limb => ({
  p,
  ab,
  bend,
  ab2,
});

/**
 * Down on the left knee: the knee on the ground under the hip, the shin back along the ground with the foot on its
 * toes, the right thigh level and its foot flat in front (the angles put all three on the ground).
 */
const KNEEL_LEGS = {
  legL: limb(0, 0.1, 1.82),
  legR: limb(1.66, 0.15, 1.56),
};

const POSES = {
  stand: {
    legL: limb(0, 0.05, 0),
    legR: limb(0, 0.05, 0),
    armL: limb(0.05, 0.12, 0.15),
    armR: limb(-0.05, 0.12, 0.15),
  },
  stand2: {
    legL: limb(0.12, 0.08, 0.1),
    legR: limb(-0.1, 0.1, 0.05),
    armL: limb(0.1, 0.18, 0.3),
    armR: limb(-0.1, 0.1, 0.1),
    sway: 0.03,
  },
  pockets: {
    legL: limb(0, 0.06, 0),
    legR: limb(0.08, 0.06, 0.05),
    armL: limb(0.12, 0.2, 0.7, -0.15),
    armR: limb(0.12, 0.2, 0.7, -0.15),
    head: -0.05,
  },
  crossed: {
    legL: limb(0, 0.07, 0),
    legR: limb(0.1, 0.07, 0.05),
    // Forearms level across the chest: a pitch near 0 lets ab2 swing them sideways (at a pitch near 90 deg they
    // point forward whatever ab2 is).
    armL: limb(0.5, 0.05, -0.25, -1.5),
    armR: limb(0.45, 0.05, -0.15, -1.4),
    folded: true,
  },
  wave: {
    legL: limb(0, 0.06, 0),
    legR: limb(0, 0.06, 0),
    armL: limb(0.05, 0.12, 0.15),
    armR: limb(0.2, 2.5, 0.5, 2.7),
    sway: -0.05,
    prop: 'smallFlag',
  },
  // A fan waving a national hand flag (North Macedonia / USA / Germany).
  waveMk: {
    legL: limb(0, 0.06, 0),
    legR: limb(0, 0.06, 0),
    armL: limb(0.05, 0.12, 0.15),
    armR: limb(0.2, 2.5, 0.5, 2.7),
    sway: -0.05,
    prop: 'flagMk',
  },
  waveUs: {
    legL: limb(0, 0.06, 0),
    legR: limb(0, 0.06, 0),
    armL: limb(0.05, 0.12, 0.15),
    armR: limb(0.2, 2.5, 0.5, 2.7),
    sway: -0.05,
    prop: 'flagUs',
  },
  waveDe: {
    legL: limb(0, 0.06, 0),
    legR: limb(0, 0.06, 0),
    armL: limb(0.05, 0.12, 0.15),
    armR: limb(0.2, 2.5, 0.5, 2.7),
    sway: -0.05,
    prop: 'flagDe',
  },
  camera: {
    legL: limb(0.1, 0.07, 0.05),
    legR: limb(-0.05, 0.07, 0),
    armL: limb(1.0, 0.2, 2.1, 0.55),
    armR: limb(1.0, 0.2, 2.1, 0.55),
    head: 0.05,
    prop: 'camera',
  },
  // Spectators: cheering with both arms up, clapping, hands on hips, filming on a phone held up in both hands.
  cheer: {
    legL: limb(-0.05, 0.1, 0),
    legR: limb(0.05, 0.1, 0),
    armL: limb(0.25, 2.45, 0.5, 2.75),
    armR: limb(0.2, 2.6, 0.4, 2.8),
    head: -0.14,
  },
  clap: {
    lean: 0.05,
    legL: limb(0.1, 0.07, 0.05),
    legR: limb(-0.05, 0.07, 0),
    armL: limb(0.35, 0.18, 2.05, 0.82),
    armR: limb(0.35, 0.18, 2.05, 0.82),
  },
  hips: {
    legL: limb(0, 0.11, 0),
    legR: limb(0.06, 0.09, 0.05),
    armL: limb(-0.25, 0.65, 0.35, -0.75),
    armR: limb(-0.25, 0.65, 0.35, -0.75),
  },
  filmPhone: {
    legL: limb(0.1, 0.08, 0.05),
    legR: limb(-0.08, 0.08, 0),
    armL: limb(0.95, 0.2, 2.0, 0.5),
    armR: limb(1.0, 0.2, 2.05, 0.5),
    head: 0.04,
    prop: 'phoneUp',
  },
  phone: {
    legL: limb(0, 0.06, 0),
    legR: limb(0.1, 0.06, 0.1),
    armL: limb(0.05, 0.12, 0.15),
    armR: limb(0.7, 0.1, 1.25, -0.1),
    head: 0.35,
    prop: 'phone',
  },
  point: {
    legL: limb(0.1, 0.1, 0.05),
    legR: limb(-0.1, 0.1, 0.05),
    armL: limb(0.05, 0.12, 0.2),
    armR: limb(1.45, 0.2, 0.1),
    turn: 0.25,
  },
  helmet: {
    legL: limb(0, 0.06, 0),
    legR: limb(0.1, 0.06, 0.05),
    armL: limb(0.05, 0.12, 0.15),
    armR: limb(0.05, 0.22, 0.2),
    prop: 'helmet',
  },
  laptop: {
    legL: limb(0, 0.08, 0),
    legR: limb(0.12, 0.08, 0.1),
    armL: limb(0.55, 0.05, 1.0, -0.25),
    armR: limb(0.65, 0.12, 1.1, -0.2),
    head: 0.3,
    prop: 'laptop',
  },
  sit: {
    lean: 0.12,
    legL: limb(1.5, 0.08, 1.45),
    legR: limb(1.45, 0.14, 1.4),
    armL: limb(0.3, 0.1, 1.0, -0.1),
    armR: limb(0.35, 0.1, 1.1, -0.1),
    head: 0.1,
  },
  // Over an open end of a car: hands down on the work, one reaching further in.
  bend: {
    lean: 0.85,
    head: -0.3,
    legL: limb(0.1, 0.1, 0.2),
    legR: limb(0.38, 0.12, 0.45),
    armL: limb(0.85, 0.16, 0.45, -0.08),
    armR: limb(0.5, 0.2, 0.9, -0.12),
  },
  kneel: {
    lean: 0.35,
    head: -0.3,
    ...KNEEL_LEGS,
    armL: limb(0.35, 0.14, 0.95, -0.08),
    armR: limb(0.6, 0.16, 0.8, -0.1),
  },
  // The same, leaning in lower: one hand on the tyre, one underneath.
  kneelLow: {
    lean: 0.4,
    head: -0.2,
    ...KNEEL_LEGS,
    armL: limb(0.1, 0.18, 0.85, -0.05),
    armR: limb(0.5, 0.18, 0.75, -0.08),
  },
  // On their back under a car, one knee up a little, elbows down and hands up at the work (hips at the origin, head
  // towards -Z). Low: a car on stands leaves about 0.45 m.
  under: {
    lie: true,
    head: 0.2,
    legL: limb(0.05, 0.14, 0.05),
    legR: limb(0.4, 0.22, 0.9),
    armL: limb(0.1, 0.28, 1.5, 0.05),
    armR: limb(0.3, 0.28, 1.2, 0.05),
  },
  carry: {
    lean: -0.08,
    legL: limb(0.28, 0.06, 0.25),
    legR: limb(-0.22, 0.06, 0.2),
    armL: limb(0.7, 0.05, 1.0, -0.05),
    armR: limb(0.7, 0.05, 1.0, -0.05),
    prop: 'tyre',
  },
  lie: {
    lie: true,
    legL: limb(0.2, 0.15, 0.1),
    legR: limb(0.4, 0.25, 0.9),
    armL: limb(0.9, 0.1, 1.2, -0.1),
    armR: limb(1.2, 0.15, 0.6, 0.05),
  },
  walk: {
    legL: limb(0.38, 0.05, 0.1),
    legR: limb(-0.32, 0.05, 0.4),
    armL: limb(-0.35, 0.1, 0.25),
    armR: limb(0.35, 0.1, 0.35),
  },
  // Photographers: raised camera with a long lens, low / kneeling shots, a shoulder video camera, a tripod.
  shoot: {
    legL: limb(0.15, 0.2, 0.1),
    legR: limb(-0.2, 0.15, 0.1),
    armL: limb(1.05, 0.2, 2.05, 0.5),
    armR: limb(1.0, 0.2, 2.1, 0.55),
    head: 0.02,
    prop: 'lens',
  },
  shootLow: {
    lean: 0.35,
    head: -0.2,
    legL: limb(1.3, 0.25, 1.45),
    legR: limb(1.2, 0.3, 1.35),
    armL: limb(1.05, 0.2, 2.05, 0.5),
    armR: limb(1.0, 0.2, 2.1, 0.55),
    prop: 'lens',
  },
  shootKneel: {
    lean: 0.2,
    head: -0.1,
    ...KNEEL_LEGS,
    armL: limb(1.05, 0.2, 2.05, 0.5),
    armR: limb(1.0, 0.2, 2.1, 0.55),
    prop: 'lens',
  },
  film: {
    legL: limb(0.1, 0.18, 0.05),
    legR: limb(-0.12, 0.14, 0.05),
    armL: limb(0.9, 0.1, 1.0, -0.15),
    armR: limb(0.5, 0.25, 1.6, -0.3),
    head: 0.05,
    prop: 'video',
  },
  tripod: {
    legL: limb(0.05, 0.12, 0.05),
    legR: limb(0, 0.12, 0),
    armL: limb(0.8, 0.12, 0.6, -0.1),
    armR: limb(0.8, 0.12, 0.6, -0.1),
    prop: 'tripod',
  },
  lower: {
    legL: limb(0.12, 0.1, 0.05),
    legR: limb(-0.12, 0.1, 0.1),
    armL: limb(0.7, 0.12, 1.2, -0.1),
    armR: limb(0.75, 0.1, 1.25, -0.1),
    head: 0.3,
    prop: 'lensLow',
  },
  // Marshals: yellow flag, green sign on a pole, radio, arms crossed.
  flag: {
    legL: limb(0.05, 0.14, 0),
    legR: limb(-0.05, 0.14, 0.05),
    armL: limb(0.05, 0.12, 0.15),
    armR: limb(0.25, 1.9, 0.3, 1.9),
    prop: 'flag',
  },
  sign: {
    legL: limb(0, 0.08, 0),
    legR: limb(0.08, 0.08, 0.05),
    armL: limb(0.45, 0.06, 0.7, -0.05),
    armR: limb(0.45, 0.06, 0.7, -0.05),
    prop: 'sign',
  },
  radio: {
    legL: limb(0, 0.08, 0),
    legR: limb(0.1, 0.08, 0.05),
    armL: limb(0.05, 0.12, 0.15),
    armR: limb(0.8, 0.1, 1.9, -0.1),
    head: 0.1,
    prop: 'radio',
  },
  // Low ones: sitting on a slope (legs out leaning back on the hands, or knees up with arms round them), and the
  // deep squat of the flat: heels down, hips by the heels, knees out, forearms on the knees.
  sitGround: {
    lean: -0.22,
    head: 0.18,
    legL: limb(1.62, 0.18, 0.02),
    legR: limb(1.6, 0.32, 0.03),
    armL: limb(-0.65, 0.35, 0.05),
    armR: limb(-0.6, 0.45, 0.05),
    rest: 'ground',
  },
  sitKnees: {
    lean: 0.1,
    legL: { ...limb(2.35, 0.06, 1.65), out: 0.12 },
    legR: { ...limb(2.4, 0.06, 1.72), out: 0.16 },
    armL: limb(0.6, 0.1, 0.9, -0.3),
    armR: limb(0.6, 0.1, 0.9, -0.3),
    head: 0.05,
    flatFeet: true,
    rest: 'shins',
  },
  squat: {
    lean: 0.5,
    head: -0.35,
    legL: { ...limb(2.05, 0.06, 2.7), out: 0.5 },
    legR: { ...limb(2.08, 0.06, 2.72), out: 0.55 },
    armL: limb(0.45, 0.2, 1.0, -0.2),
    armR: limb(0.45, 0.2, 1.0, -0.2),
    flatFeet: true,
    rest: 'knees',
  },
  drink: {
    legL: limb(0, 0.06, 0),
    legR: limb(0.1, 0.06, 0.05),
    armL: limb(0.05, 0.12, 0.15),
    armR: limb(0.6, 0.1, 1.5, -0.05),
    head: -0.1,
    prop: 'bottle',
  },
} satisfies Record<string, Pose>;

export type PoseName = keyof typeof POSES;

type HatKind = 'none' | 'cap' | 'beanie' | 'helmet' | 'hood';
/** `long` keeps the scan's own hair, `short` / `bald` crop it close to the head. */
type HairKind = 'short' | 'long' | 'bald';

export interface Outfit {
  /** A cast person's top and trousers in other colours (crowds). */
  wear?: Wear;
  /** Which base body (people-body.ts). */
  model: BodyModel;
  /** Hand-flag cloth for the plain `wave` pose: [main, lower band] (never a national flag). */
  flag?: [string, string];
  shoes: string;
  legs: string;
  torso: string;
  /** Sleeve colour (default the torso). */
  sleeves?: string;
  /** Short sleeves / shorts show skin. */
  shortSleeves?: boolean;
  shorts?: boolean;
  skin: string;
  hair: string;
  hairKind: HairKind;
  hat: HatKind;
  hatColor: string;
  /** Hi-vis tabard over the torso. */
  vest?: string;
  /** Skirt / dress hem colour and length below the waist (m). */
  skirt?: string;
  skirtLen?: number;
  /** Tights under a skirt. */
  tights?: string;
  /** Sunglasses / glasses. */
  glasses?: boolean;
  /** Head size factor (children ~1.25). */
  headScale?: number;
  /** Reflective bands round the vest. */
  bands?: boolean;
  /** Backpack. */
  pack?: string;
  /** Gloves (default skin). */
  gloves?: string;
  /** Overall size (1 = 1.76 m). */
  scale: number;
  /** Shoulder / hip width factor. */
  broad: number;
}

const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/** Direction hanging down, swung forward by `pitch` and spread outward by `ab` (mirrored with `side`). */
export function dirDown(pitch: number, ab: number, side: number): Vector3 {
  const x = 0;
  const y = -Math.cos(pitch);
  const z = Math.sin(pitch);
  const phi = ab * side;
  return v(
    x * Math.cos(phi) - y * Math.sin(phi),
    x * Math.sin(phi) + y * Math.cos(phi),
    z,
  );
}

/** A thin flat polygon (points in x / y about `at`), `depth` thick: the printed pieces of a hand flag. */
function flatPoly(
  pts: [number, number][],
  at: Vector3,
  color: string,
  depth = 0.01,
): BufferGeometry {
  const g = new ExtrudeGeometry(
    new Shape(pts.map(([x, y]) => new Vector2(x, y))),
    {
      depth,
      bevelEnabled: false,
    },
  );
  g.translate(at.x, at.y, at.z - depth / 2);
  return tag(paint(g, color), REFLECT);
}

/**
 * Marks parts as a hand flag (pole + cloth) that the `people_flag` material waves about the hand `pivot`: `flagRel` =
 * vertex minus pivot, `flutter` = 0 for the pole (first part), 1 for the cloth (its pieces turn together).
 */
function markFlag(parts: BufferGeometry[], pivot: Vector3): void {
  for (const [k, g] of parts.entries()) {
    const p = g.getAttribute('position');
    const rel = new Float32Array(p.count * 3);
    const fl = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      rel[i * 3] = p.getX(i) - pivot.x;
      rel[i * 3 + 1] = p.getY(i) - pivot.y;
      rel[i * 3 + 2] = p.getZ(i) - pivot.z;
      fl[i] = k === 0 ? 0 : 1;
    }
    g.setAttribute('flagRel', new BufferAttribute(rel, 3));
    g.setAttribute('flutter', new BufferAttribute(fl, 1));
    g.userData.flag = true;
  }
}

interface FigureOpts {
  pose: Pose;
  outfit: Outfit;
  lod: number;
  rng: Rng;
}

/** Far stand-in at 60-220 m (LOD 2): sculpted low-poly jointed figure with shoes, hats, vests, scarves, and packs. */
function farJointedFigure({
  pose,
  outfit: o,
  lite = false,
}: Pick<FigureOpts, 'pose' | 'outfit'> & {
  /** A crowd figure: hands, neck and glasses are left out (a few pixels at this range). */
  lite?: boolean;
}): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const sides = 4;
  const torsoSides = 4;
  const headSeg = 4;
  const headLat = 3;
  const broad = o.broad;
  const R = new Matrix4().makeRotationFromEuler(
    new Euler(pose.lean ?? 0, 0, pose.sway ?? 0, 'ZXY'),
  );
  const rot = (x: number, y: number, z: number): Vector3 =>
    v(x, y, z).applyMatrix4(R);
  const P = v(0, 0, 0);

  const legCell = JEAN_COLORS.includes(o.legs) ? JEANS : TROUSERS;
  // Legs: hips, knees, ankles, shoes.
  for (const [side, leg] of [
    [1, pose.legL],
    [-1, pose.legR],
  ] as const) {
    const H = v(side * 0.095 * broad, 0, 0);
    const turn = (leg.out ?? 0) * side;
    const out = (d: Vector3): Vector3 => d.applyAxisAngle(UP, turn);
    const K = H.clone().add(
      out(dirDown(leg.p, leg.ab, side)).multiplyScalar(THIGH),
    );
    const shin = leg.p - leg.bend;
    const A = K.clone().add(
      out(dirDown(shin, leg.ab * 0.5, side)).multiplyScalar(SHIN),
    );
    const thighColor = o.shorts ? o.skin : o.legs;
    const lc = o.shorts ? SKIN : legCell;
    const calfColor = o.skirt ? (o.tights ?? o.skin) : thighColor;
    const cc = o.skirt ? (o.tights ? KNIT : SKIN) : lc;
    parts.push(tube(H, K, 0.096, 0.072, thighColor, sides, 1, lc));
    parts.push(tube(K, A, 0.07, 0.052, calfColor, sides, 1, cc));
    // Foot / shoe aligned slightly forward with natural toe-off pitch.
    const footLean = pose.flatFeet
      ? 0
      : -(shin - Math.min(0.4, Math.max(-0.4, shin)));
    const footRot = new Matrix4()
      .makeRotationY(turn)
      .multiply(new Matrix4().makeRotationX(footLean));
    const heel = A.clone().add(v(0, -0.025, 0.045).applyMatrix4(footRot));
    parts.push(block(0.092, 0.068, 0.21, heel, o.shoes, footRot, SHOE));
  }

  // Pelvis, tapered torso, shoulders.
  const S = rot(0, TORSO, 0);
  if (!o.skirt) {
    const pelvisTop = P.clone().add(rot(0, 0.09, 0));
    const pelvisBot = P.clone().add(rot(0, -0.05, 0));
    parts.push(
      tube(
        pelvisBot,
        pelvisTop,
        0.165 * broad,
        0.172 * broad,
        o.legs,
        torsoSides,
        0.66,
        legCell,
      ),
    );
  }
  const waist = P.clone().add(rot(0, 0.06, 0));
  if (o.skirt) {
    const len = o.skirtLen ?? 0.45;
    parts.push(
      tube(
        waist.clone().add(rot(0, 0.02, 0)),
        waist.clone().add(rot(0, -len, 0)),
        0.168 * broad,
        0.172 * broad + len * 0.36,
        o.skirt,
        torsoSides,
        0.85,
        KNIT,
      ),
    );
  }
  const chest = S.clone().add(rot(0, -0.02, 0));
  parts.push(
    tube(waist, chest, 0.168 * broad, 0.212 * broad, o.torso, torsoSides, 0.62),
  );
  if (o.vest) {
    parts.push(
      tube(
        waist.clone().add(rot(0, 0.03, 0)),
        chest.clone().add(rot(0, -0.02, 0)),
        0.18 * broad,
        0.224 * broad,
        o.vest,
        torsoSides,
        0.72,
        HIVIS,
      ),
    );
    if (o.bands) {
      const y0 = waist.clone().add(rot(0, 0.2, 0));
      const y1 = waist.clone().add(rot(0, 0.25, 0));
      parts.push(
        tube(
          y0,
          y1,
          0.205 * broad,
          0.21 * broad,
          '#cfd2d6',
          torsoSides,
          0.72,
          REFLECT,
        ),
      );
    }
  }
  // Rounded shoulder bridge so silhouettes lose the square block shoulders.
  const shMid = S.clone().add(rot(0, -0.04, 0));
  parts.push(
    tube(
      S.clone().add(rot(-0.18 * broad, -0.045, 0)),
      S.clone().add(rot(0.18 * broad, -0.045, 0)),
      0.072 * broad,
      0.072 * broad,
      o.vest ?? o.torso,
      sides,
      0.9,
      o.vest ? HIVIS : KNIT,
    ),
  );
  // Backpack riding the torso matrix.
  if (o.pack) {
    const packPos = shMid.clone().add(rot(0, -0.15, -0.17 * broad));
    parts.push(block(0.28 * broad, 0.35, 0.13, packPos, o.pack, R, BAG));
  }
  // Arms.
  const hands: Vector3[] = [];
  for (const [side, arm] of [
    [1, pose.armL],
    [-1, pose.armR],
  ] as const) {
    const J = S.clone().add(rot(side * 0.205 * broad, -0.04, 0));
    const E = J.clone().add(dirDown(arm.p, arm.ab, side).multiplyScalar(UPPER));
    const fd = dirDown(arm.p + arm.bend, arm.ab2 ?? arm.ab, side);
    const F = E.clone().add(fd.clone().multiplyScalar(FORE));
    const sleeve = o.sleeves ?? o.torso;
    const ac = o.shortSleeves ? SKIN : KNIT;
    parts.push(
      tube(J, E, 0.06, 0.049, o.shortSleeves ? o.skin : sleeve, sides, 1, ac),
    );
    parts.push(
      tube(E, F, 0.048, 0.039, o.shortSleeves ? o.skin : sleeve, sides, 1, ac),
    );
    const hand = F.clone().add(fd.clone().multiplyScalar(0.045));
    hands.push(hand);
    if (!lite)
      parts.push(
        block(
          0.078,
          0.1,
          0.064,
          hand,
          o.gloves ?? o.skin,
          along(fd),
          o.gloves ? GLOVE : SKIN,
        ),
      );
  }

  // Neck + rounded head.
  const neck = S.clone().add(rot(0, 0.075, 0));
  if (!lite)
    parts.push(
      tube(
        S.clone().add(rot(0, -0.01, 0)),
        neck,
        0.058,
        0.05,
        o.skin,
        sides,
        1,
        SKIN,
      ),
    );
  const M = R.clone().multiply(
    new Matrix4().makeRotationFromEuler(
      new Euler(pose.head ?? 0, pose.turn ?? 0, 0, 'YXZ'),
    ),
  );
  const hs = o.headScale ?? 1;
  const head = headParts(o, headSeg, headLat, lite).map((g) =>
    g.applyMatrix4(M).scale(hs, hs, hs),
  );
  const Hc = S.clone().add(rot(0, 0.06 + HEAD_R * 0.95 * hs, 0.01));
  for (const g of head) {
    g.translate(Hc.x, Hc.y, Hc.z);
    parts.push(g);
  }

  // What is held.
  if (pose.prop)
    parts.push(...propParts(pose.prop, hands, S, R, Hc, false, false, o.flag));

  const built = finishBody(parts, pose, o.scale);
  if (built.flag) built.atlas!.userData.flag = built.flag;
  return built.atlas!;
}

interface Built {
  /** Atlas-mapped parts (merged), the base body, the hand flag. */
  atlas?: BufferGeometry;
  scan?: BufferGeometry;
  flag?: BufferGeometry;
}

/**
 * Merges the parts, lies a figure down when posed so, stands it on the ground (the lowest point of the parts and the
 * base body) and scales it by `o.scale` (and `extra`).
 */
function finishBody(
  parts: BufferGeometry[],
  pose: Pose,
  scale: number,
  scan?: BufferGeometry,
): Built {
  const cloth = parts.filter((p) => p.userData.flag);
  const mapped = parts
    .filter((p) => !p.userData.flag)
    .map((p) => {
      const m = p.userData.cell === -1 ? p : mapCell(p, p.userData.cell ?? HAT);
      // One merge needs all parts indexed or none: the figure's own cloth is indexed.
      if (!m.index)
        m.setIndex(
          Array.from({ length: m.getAttribute('position').count }, (_, i) => i),
        );
      return m;
    });
  const atlas = mapped.length ? merge(mapped) : undefined;
  const geoms = [atlas, scan].filter((g): g is BufferGeometry => !!g);
  const k = scale;
  if (pose.lie) {
    // On the back: face up, head towards -Z (feet at the origin side).
    for (const g of geoms)
      g.applyMatrix4(new Matrix4().makeRotationX(-Math.PI / 2));
  }
  let minY = Infinity;
  for (const g of geoms) {
    g.computeBoundingBox();
    minY = Math.min(minY, g.boundingBox!.min.y);
  }
  for (const g of geoms) {
    g.translate(0, -minY, 0);
    if (k !== 1) g.scale(k, k, k);
    g.computeBoundingSphere();
  }
  let flag: BufferGeometry | undefined;
  if (cloth.length) {
    // A hand flag is its own mesh (the `people_flag` material waves it); it follows the body's placement.
    flag = merge(cloth);
    flag.translate(0, -minY, 0);
    flag.scale(k, k, k);
    const rel = flag.getAttribute('flagRel');
    for (let i = 0; i < rel.count; i++)
      rel.setXYZ(i, rel.getX(i) * k, rel.getY(i) * k, rel.getZ(i) * k);
  }
  return { atlas, scan, flag };
}

/** Joint angles of a pose for the body. */
function bodyPose(pose: Pose): BodyPose {
  const arm = (a: Limb, side: number) => ({
    up: dirDown(a.p, a.ab, side),
    low: dirDown(a.p + a.bend, a.ab2 ?? a.ab, side),
  });
  const leg = (l: Limb, side: number) => {
    const shin = l.p - l.bend;
    // The foot stays flat until the shin leans past ~0.4 rad, then follows it (toe-off, kneeling).
    const lean = shin - Math.min(0.4, Math.max(-0.4, shin));
    return {
      up: dirDown(l.p, l.ab, side),
      low: dirDown(shin, l.ab * 0.5, side),
      foot: pose.flatFeet ? 0 : -lean,
      turn: (l.out ?? 0) * side,
    };
  };
  return {
    lean: new Matrix4().makeRotationFromEuler(
      new Euler(pose.lean ?? 0, 0, pose.sway ?? 0, 'ZXY'),
    ),
    head: new Matrix4().makeRotationFromEuler(
      new Euler(pose.head ?? 0, pose.turn ?? 0, 0, 'YXZ'),
    ),
    headScale: 1,
    broad: 1,
    arm: [arm(pose.armL, 1), arm(pose.armR, -1)],
    leg: [leg(pose.legL, 1), leg(pose.legR, -1)],
  };
}

/** Maps a head sphere onto the two-cell head texture: u = angle round the head (0.5 = face), v = chin to crown. */
function headMap(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const [u, w] = cellUV(
      HEAD,
      0.5 + Math.atan2(p.getX(i), p.getZ(i)) / (Math.PI * 2),
      0.5 - p.getY(i) / 0.275,
      2,
    );
    uv.setXY(i, u, w);
  }
  return tag(g, -1);
}

function headParts(
  o: Outfit,
  seg: number,
  lat: number,
  lite: boolean,
): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const head = new SphereGeometry(HEAD_R, seg, lat);
  head.scale(0.92, 1.1, 1);
  out.push(headMap(paint(head, o.skin)));
  const hatLow = o.hat === 'cap' || o.hat === 'beanie' || o.hat === 'helmet';
  if (o.hat === 'helmet') {
    const d = new SphereGeometry(
      HEAD_R * 1.12,
      seg,
      lat,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.62,
    );
    d.scale(0.97, 1.05, 1.06);
    out.push(paint(d, o.hatColor));
  } else if (o.hat === 'cap') {
    const d = new SphereGeometry(
      HEAD_R * 1.07,
      seg,
      lat,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.5,
    );
    d.scale(0.97, 1, 1.02);
    out.push(paint(d, o.hatColor));
    out.push(
      block(
        0.18,
        0.014,
        0.095,
        v(0, HEAD_R * 0.12, HEAD_R * 1.05),
        o.hatColor,
        new Matrix4().makeRotationX(0.1),
      ),
    );
  } else if (o.hat === 'beanie') {
    const d = new SphereGeometry(
      HEAD_R * 1.1,
      seg,
      lat,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.55,
    );
    d.scale(0.97, 1.06, 1.03);
    out.push(paint(d, o.hatColor));
  } else if (o.hat === 'hood') {
    const d = new SphereGeometry(
      HEAD_R * 1.14,
      seg,
      lat,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.8,
    );
    d.scale(0.98, 1.06, 1.04);
    d.translate(0, 0, -0.018);
    out.push(paint(d, o.hatColor));
  }
  if (!hatLow && o.hat !== 'hood' && o.hairKind !== 'bald') {
    const d = new SphereGeometry(
      HEAD_R * 1.07,
      seg,
      lat,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.55,
    );
    d.scale(0.96, 1.05, 1.03);
    d.rotateX(-0.45);
    out.push(tag(paint(d, o.hair), HAIR));
    if (o.hairKind === 'long') {
      const back = new CylinderGeometry(
        HEAD_R * 0.72,
        HEAD_R * 0.84,
        0.22,
        Math.max(4, seg - 1),
        1,
        true,
      );
      back.scale(1.06, 1, 0.42);
      back.translate(0, -0.055, -HEAD_R * 0.86);
      out.push(tag(paint(back, o.hair), HAIR));
    }
  }
  if (o.glasses && !lite) {
    out.push(
      block(
        HEAD_R * 1.24,
        0.036,
        0.018,
        v(0, HEAD_R * 0.14, HEAD_R * 0.96),
        '#18202a',
        undefined,
        REFLECT,
      ),
    );
  }
  return out;
}

/** A round part lying along the forward axis of `R`: a lens, a hub. */
function barrel(
  at: Vector3,
  R: Matrix4,
  r: number,
  len: number,
  color: string,
  hi: boolean,
): BufferGeometry {
  const g = new CylinderGeometry(r, r, len, hi ? 14 : 6);
  g.rotateX(Math.PI / 2);
  g.applyMatrix4(R);
  g.translate(at.x, at.y, at.z);
  return tag(paint(g, color), SKIN);
}

/** A reflex camera: body with its grip and viewfinder, and a lens `len` long. */
function camera(
  at: Vector3,
  R: Matrix4,
  len: number,
  hi: boolean,
): BufferGeometry[] {
  const off = (x: number, y: number, z: number): Vector3 =>
    at.clone().add(v(x, y, z).applyMatrix4(R));
  const out = [
    tag(block(0.14, 0.092, 0.062, at, '#1d1e22', R), SKIN),
    barrel(off(0, -0.004, 0.031 + len / 2), R, 0.038, len, '#222327', hi),
  ];
  if (!hi) return out;
  out.push(
    tag(block(0.05, 0.03, 0.055, off(0, 0.058, 0), '#1d1e22', R), SKIN),
    tag(block(0.035, 0.095, 0.035, off(-0.058, 0, 0.035), '#17181a', R), SKIN),
    barrel(
      off(0, -0.004, 0.031 + len),
      R,
      len > 0.2 ? 0.056 : 0.042,
      0.04,
      '#0f1012',
      hi,
    ),
  );
  // A long lens has a pale barrel.
  if (len > 0.2)
    out.push(
      barrel(off(0, -0.004, len * 0.62), R, 0.047, len * 0.5, '#d9d8d2', hi),
    );
  return out;
}

/** An open-face rally helmet: white shell open over the face, peak, dark lining and chin strap. */
function helmet(at: Vector3, hi: boolean): BufferGeometry[] {
  const R = 0.135;
  // The face opening: a slice of the front left out below the brow.
  const shell = (
    from: number,
    span: number,
    top: number,
    drop: number,
  ): BufferGeometry => {
    const g = new SphereGeometry(R, 16, 8, from, span, top, drop);
    g.scale(0.96, 1, 1.08);
    g.translate(at.x, at.y, at.z);
    return tag(paint(g, '#eceef0'), SKIN);
  };
  // (Far off, a whole ball: the open shell at a few facets reads as a scrap.)
  if (!hi) {
    const ball = new SphereGeometry(R, 8, 5);
    ball.translate(at.x, at.y, at.z);
    return [tag(paint(ball, '#eceef0'), SKIN)];
  }
  // Sphere angles run from -X round through +Z (the front, at PI / 2).
  const out = [
    shell(0, Math.PI * 2, 0, 1.15),
    shell(Math.PI * 0.82, Math.PI * 1.36, 1.15, 1.25),
  ];
  const lining = new SphereGeometry(R * 0.93, 12, 8);
  lining.translate(at.x, at.y, at.z);
  out.push(
    tag(paint(lining, '#1d1f23'), SKIN),
    tag(
      block(0.19, 0.012, 0.07, at.clone().add(v(0, 0.06, 0.13)), '#1c1d21'),
      SKIN,
    ),
  );
  return out;
}

/** The rally wheel the crew carries: a car's rim (its own mesh) in a gravel tyre, 15 in. */
const WHEEL = { radius: 0.324, width: 0.205, aspect: 65, rim: 15 };

let rimMesh: BufferGeometry | undefined;

function rim(): BufferGeometry {
  if (rimMesh) return rimMesh;
  const view = (b: Uint8Array): [ArrayBufferLike, number, number] => [
    b.buffer,
    b.byteOffset,
    b.byteLength,
  ];
  const [pb, po, pn] = view(WHEEL_RIM.position);
  const [nb, no, nn] = view(WHEEL_RIM.normal);
  const [ib, io, inn] = view(WHEEL_RIM.index);
  const g = new BufferGeometry();
  g.setAttribute(
    'position',
    new BufferAttribute(new Float32Array(pb, po, pn / 4).slice(), 3),
  );
  g.setAttribute(
    'normal',
    new BufferAttribute(
      Float32Array.from(new Int8Array(nb, no, nn), (n) => n / 127),
      3,
    ),
  );
  g.setIndex(new BufferAttribute(new Uint16Array(ib, io, inn / 2), 1));
  g.scale(WHEEL.width, WHEEL.radius, WHEEL.radius);
  return (rimMesh = g);
}

/** Plain cell and the colour of a part of the wheel, and no uv of its own. */
function wheelPart(g: BufferGeometry, color?: string): BufferGeometry {
  const part = g.index ? g.toNonIndexed() : g;
  part.setAttribute(
    'uv',
    new BufferAttribute(
      new Float32Array(part.getAttribute('position').count * 2),
      2,
    ),
  );
  return tag(color ? paint(part, color) : part, SKIN);
}

/**
 * The wheel held upright, its face forwards. `level`: 0 = close up (the car's rim, a moulded tyre with its tread
 * blocks), 1 = mid range (a ringed tyre and six spokes), 2 = far (a disc).
 */
function wheel(at: Vector3, level: 0 | 1 | 2): BufferGeometry[] {
  const R = WHEEL.radius;
  let out: BufferGeometry[];
  if (level === 2)
    out = [barrel(new Vector3(), new Matrix4(), R, 0.21, '#1c1c1e', false)];
  else if (level === 1) {
    const ring = (profile: [number, number][], color: string) => {
      const g = new LatheGeometry(
        profile.map(([r, z]) => new Vector2(r, z)),
        16,
      );
      g.rotateX(Math.PI / 2);
      return tag(paint(g, color), SKIN);
    };
    out = [
      ring(
        [
          [0.2, -0.085],
          [0.29, -0.105],
          [R, -0.07],
          [R, 0.07],
          [0.29, 0.105],
          [0.2, 0.085],
        ],
        '#1a1a1c',
      ),
      ring(
        [
          [0.2, 0.085],
          [0.19, 0.05],
          [0.001, 0.05],
        ],
        '#2a2b2f',
      ),
      // The rim's lip round the spokes.
      ring(
        [
          [0.2, 0.086],
          [0.17, 0.066],
        ],
        '#c9c9c2',
      ),
      barrel(v(0, 0, 0.065), new Matrix4(), 0.055, 0.02, '#c9c9c2', false),
    ];
    for (let i = 0; i < 6; i++) {
      const turn = new Matrix4().makeRotationZ((i / 6) * Math.PI * 2);
      out.push(
        tag(
          block(
            0.05,
            0.17,
            0.012,
            v(0, 0.11, 0.062).applyMatrix4(turn),
            '#c9c9c2',
            turn,
          ),
          SKIN,
        ),
      );
    }
  } else {
    // Wheel space (axle X) like the cars'.
    const hw = WHEEL.width / 2;
    const tyre = buildTyre({
      radius: R - 0.006,
      size: WHEEL,
      compound: null,
      lod: 'low',
      fit: rimLip(rim(), hw) ?? undefined,
    });
    out = [wheelPart(rim().clone(), '#c9c9c2'), wheelPart(tyre, '#1b1b1d')];
    // The gravel tread: two staggered rows of blocks and one along each shoulder.
    const blocks = 30;
    for (const [x, w, h, shift] of [
      [-0.03, 0.05, 0.012, 0],
      [0.03, 0.05, 0.012, 0.5],
      [-0.082, 0.028, 0.009, 0.25],
      [0.082, 0.028, 0.009, 0.75],
    ])
      for (let i = 0; i < blocks; i++) {
        const turn = new Matrix4().makeRotationX(
          ((i + shift) / blocks) * Math.PI * 2,
        );
        out.push(
          wheelPart(
            block(
              w,
              h,
              0.038,
              v(x, R - h / 2 - 0.001, 0).applyMatrix4(turn),
              '#19191b',
              turn,
            ),
          ),
        );
      }
    // The axle turned to point forwards.
    for (const g of out) g.rotateY(-Math.PI / 2);
  }
  for (const g of out) g.translate(at.x, at.y, at.z);
  return out;
}

/** Where a held thing is: the camera's body (level, or tipped down when lowered) and the tripod's head. */
function cameraPlace(
  prop: Prop,
  S: Vector3,
  Hc: Vector3,
): { at: Vector3; R: Matrix4; len: number } {
  const R = new Matrix4();
  // At the eye; lowered, at the chest and looking down.
  if (prop === 'lensLow')
    return {
      at: S.clone().add(v(0, -0.23, 0.24)),
      R: R.makeRotationX(0.6),
      len: 0.34,
    };
  return {
    at: Hc.clone().add(v(0, 0, 0.135)),
    R,
    len: prop === 'lens' ? 0.34 : 0.07,
  };
}

/** The wheel's, the shoulder camera's and the tripod head's middles. */
const wheelAt = (S: Vector3, R: Matrix4): Vector3 =>
  S.clone().add(v(0, -0.46, 0.3).applyMatrix4(R));
const videoAt = (S: Vector3, R: Matrix4): Vector3 =>
  S.clone().add(v(-0.17, 0.06, 0.1).applyMatrix4(R));
const tripodTop = (S: Vector3, R: Matrix4): Vector3 =>
  S.clone().add(v(0, -0.08, 0.4).applyMatrix4(R));

/** Where the hands hold the marshal's sign pole. */
const signAt = (S: Vector3, R: Matrix4): Vector3 =>
  S.clone().add(v(-0.19, -0.2, 0.25).applyMatrix4(R));

/** Arms folded (left, right hand): one tucked under the other arm, one on top of the upper arm. */
const foldedArms = (S: Vector3, R: Matrix4): [Vector3, Vector3] => [
  S.clone().add(v(-0.11, -0.27, 0.15).applyMatrix4(R)),
  S.clone().add(v(0.15, -0.2, 0.18).applyMatrix4(R)),
];

/**
 * Where the hands go to hold a prop (left, right), for the cast's arms to reach (people-cast.ts `reachHands`);
 * undefined for the props that sit wherever the pose's hand is.
 */
function grips(
  prop: Prop,
  S: Vector3,
  Hc: Vector3,
  R: Matrix4,
): [Vector3, Vector3] | undefined {
  const from = (at: Vector3, turn: Matrix4, x: number, y: number, z: number) =>
    at.clone().add(v(x, y, z).applyMatrix4(turn));
  if (prop === 'camera' || prop === 'lens' || prop === 'lensLow') {
    // The right hand on the grip, the left under the lens.
    const c = cameraPlace(prop, S, Hc);
    return [
      from(c.at, c.R, 0.035, -0.07, c.len > 0.2 ? 0.14 : 0.02),
      from(c.at, c.R, -0.075, -0.02, 0.01),
    ];
  }
  if (prop === 'video') {
    const at = videoAt(S, R);
    return [from(at, R, 0.07, -0.05, 0.2), from(at, R, -0.03, -0.11, 0.13)];
  }
  if (prop === 'tripod') {
    const top = tripodTop(S, R);
    return [from(top, R, 0.08, 0.08, -0.18), from(top, R, -0.08, 0.08, -0.18)];
  }
  if (prop === 'sign') {
    const at = signAt(S, R);
    return [from(at, R, 0.03, 0.03, -0.02), from(at, R, -0.03, -0.09, -0.02)];
  }
  if (prop === 'laptop') {
    // Under its two sides.
    const at = S.clone().add(v(0, -0.3, 0.3).applyMatrix4(R));
    return [from(at, R, 0.16, 0, 0), from(at, R, -0.16, 0, 0)];
  }
  if (prop === 'tyre') {
    const at = wheelAt(S, R);
    return [from(at, R, 0.325, 0.02, -0.02), from(at, R, -0.325, 0.02, -0.02)];
  }
  return undefined;
}

function propParts(
  prop: Prop,
  hands: Vector3[],
  S: Vector3,
  R: Matrix4,
  Hc: Vector3,
  hi: boolean,
  /** The near figure: flags get their rays, stripes and stars. */
  fine = false,
  flag: [string, string] = ['#d8322a', '#d8322a'],
  /** The mid and near figures, and where their soles stand. */
  near = false,
  foot = -0.93,
): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const rot = (x: number, y: number, z: number): Vector3 =>
    v(x, y, z).applyMatrix4(R);
  const [hl, hr] = hands;
  const mid = (): Vector3 => hl.clone().add(hr).multiplyScalar(0.5);
  if (prop === 'tyre') {
    out.push(...wheel(wheelAt(S, R), hi ? 0 : near ? 1 : 2));
  } else if (prop === 'laptop') {
    // The lid stands at the far edge, its screen towards the one typing.
    const at = mid().add(v(0, 0.03, 0));
    const open = new Matrix4().makeRotationX(0.25);
    out.push(tag(block(0.32, 0.018, 0.22, at, '#8d9096'), SKIN));
    out.push(
      tag(
        block(
          0.32,
          0.21,
          0.012,
          at.clone().add(v(0, 0.1, 0.13)),
          '#3a3d42',
          open,
        ),
        SKIN,
      ),
    );
    if (hi)
      out.push(
        // The keys, towards the one typing.
        tag(
          block(
            0.28,
            0.004,
            0.11,
            at.clone().add(v(0, 0.01, -0.02)),
            '#22242a',
          ),
          SKIN,
        ),
      );
  } else if (prop === 'camera' || prop === 'lens' || prop === 'lensLow') {
    const c = cameraPlace(prop, S, Hc);
    out.push(...camera(c.at, c.R, c.len, hi));
  } else if (prop === 'phone') {
    out.push(
      block(0.065, 0.12, 0.012, hr.clone().add(v(0, 0.035, 0.02)), '#16181c'),
    );
  } else if (prop === 'phoneUp') {
    // Landscape, between the raised hands, the screen towards the face.
    const at = hl
      .clone()
      .add(hr)
      .multiplyScalar(0.5)
      .add(v(0, 0.045, 0.02));
    out.push(block(0.15, 0.074, 0.011, at, '#16181c'));
    if (hi)
      out.push(
        block(
          0.13,
          0.062,
          0.004,
          at.clone().add(v(0, 0, -0.006)),
          '#2d3f55',
          undefined,
          REFLECT,
        ),
      );
  } else if (prop === 'helmet') {
    // Hung from the fingers by its top edge, clear of the thigh.
    out.push(...helmet(hr.clone().add(v(-0.03, -0.135, 0.02)), hi));
  } else if (prop === 'video') {
    const at = videoAt(S, R);
    out.push(tag(block(0.13, 0.17, 0.34, at, '#2c2e34', R), SKIN));
    out.push(
      barrel(at.clone().add(rot(0, 0.02, 0.23)), R, 0.055, 0.13, '#141517', hi),
    );
    out.push(
      tag(
        block(
          0.03,
          0.03,
          0.2,
          at.clone().add(rot(0, 0.13, -0.02)),
          '#17181b',
          R,
        ),
        SKIN,
      ),
    );
  } else if (prop === 'tripod') {
    const top = tripodTop(S, R);
    for (const [dx, dz] of [
      [0.28, 0.2],
      [-0.28, 0.2],
      [0, -0.22],
    ])
      out.push(
        tube(top, v(top.x + dx, foot, top.z + dz), 0.015, 0.012, '#26282c', 3),
      );
    out.push(
      tag(
        block(0.13, 0.15, 0.3, top.clone().add(v(0, 0.1, 0)), '#2c2e34'),
        SKIN,
      ),
      barrel(top.clone().add(v(0, 0.11, 0.22)), R, 0.055, 0.14, '#141517', hi),
    );
    if (hi)
      out.push(
        barrel(top.clone().add(v(0, 0.11, 0.3)), R, 0.068, 0.03, '#0b0c0d', hi),
        tag(
          block(0.03, 0.03, 0.18, top.clone().add(v(0, 0.19, 0)), '#17181b'),
          SKIN,
        ),
      );
  } else if (prop === 'flag') {
    const at = hr.clone();
    out.push(
      tube(
        at.clone().add(v(0, -0.15, 0)),
        at.clone().add(v(0, 0.45, 0)),
        0.012,
        0.012,
        '#6b5a40',
        3,
      ),
    );
    out.push(
      block(0.34, 0.26, 0.01, at.clone().add(v(0.17, 0.34, 0)), '#f2d21c'),
    );
  } else if (prop === 'smallFlag') {
    // A fan's hand flag: short pole held upright, cloth streaming to the side.
    const f0 = out.length;
    out.push(
      tube(
        hr.clone().add(v(0, -0.06, 0)),
        hr.clone().add(v(0, 0.3, 0)),
        0.008,
        0.008,
        '#6b5a40',
        3,
      ),
    );
    out.push(block(0.2, 0.13, 0.008, hr.clone().add(v(0.1, 0.23, 0)), flag[0]));
    if (flag[1] !== flag[0])
      out.push(
        block(0.2, 0.05, 0.012, hr.clone().add(v(0.1, 0.2, 0)), flag[1]),
      );
    markFlag(out.slice(f0), hr);
  } else if (prop === 'flagMk' || prop === 'flagUs' || prop === 'flagDe') {
    const f0 = out.length;
    out.push(
      tube(
        hr.clone().add(v(0, -0.06, 0)),
        hr.clone().add(v(0, 0.31, 0)),
        0.008,
        0.008,
        '#6b5a40',
        3,
      ),
    );
    const c = hr.clone().add(v(0.15, 0.22, 0));
    // Flag units: W x H, origin at the cloth centre, +y up.
    const W = 0.3;
    const H = 0.15;
    if (prop === 'flagDe') {
      // Germany: three equal horizontal bands, black, red, gold (3:5).
      const band = H / 3;
      (
        [
          ['#000000', 1],
          ['#dd0000', 0],
          ['#ffcc00', -1],
        ] as const
      ).forEach(([col, k]) =>
        out.push(
          block(
            W,
            band,
            0.006,
            v(c.x, c.y + band * k, c.z),
            col,
            undefined,
            REFLECT,
          ),
        ),
      );
    } else if (prop === 'flagMk') {
      // North Macedonia: red field, a yellow disc and eight rays reaching the edges (a ray = two inner points near the
      // disc and two on the border).
      out.push(block(W, H, 0.006, c, '#d82126', undefined, REFLECT));
      const disc = new CylinderGeometry(0.0215, 0.0215, 0.02, fine ? 10 : 6);
      disc.rotateX(Math.PI / 2);
      disc.translate(c.x, c.y, c.z);
      out.push(tag(paint(disc, '#f8e92e'), REFLECT));
      if (fine) {
        const edge: [number, number][][] = [
          [
            [-W / 2, -H / 2],
            [-W / 2 + 0.15 * W, -H / 2],
          ],
          [
            [W / 2, -H / 2],
            [W / 2 - 0.15 * W, -H / 2],
          ],
          [
            [-W / 2, H / 2],
            [-W / 2 + 0.15 * W, H / 2],
          ],
          [
            [W / 2, H / 2],
            [W / 2 - 0.15 * W, H / 2],
          ],
          [
            [-0.05 * W, -H / 2],
            [0.05 * W, -H / 2],
          ],
          [
            [-0.05 * W, H / 2],
            [0.05 * W, H / 2],
          ],
          [
            [-W / 2, -0.1 * H],
            [-W / 2, 0.1 * H],
          ],
          [
            [W / 2, -0.1 * H],
            [W / 2, 0.1 * H],
          ],
        ];
        for (const [p1, p2] of edge) {
          const inner = (p: [number, number]): [number, number] => {
            const k = (0.029 * 1.0) / Math.hypot(p[0], p[1]);
            return [p[0] * k, p[1] * k];
          };
          out.push(
            flatPoly([inner(p1), inner(p2), p2, p1], c, '#f8e92e', 0.02),
          );
        }
      }
    } else {
      // USA: thirteen stripes, the blue canton (two fifths wide, seven stripes tall) with rows of stars.
      const stripe = H / 13;
      out.push(block(W, H, 0.006, c, '#f4f4f4', undefined, REFLECT));
      if (fine) {
        for (let i = 0; i < 13; i += 2)
          out.push(
            block(
              W,
              stripe,
              0.016,
              v(c.x, c.y + H / 2 - stripe * (i + 0.5), c.z),
              '#bb1030',
              undefined,
              REFLECT,
            ),
          );
      } else
        out.push(
          block(
            W,
            H * 0.4,
            0.01,
            v(c.x, c.y - H * 0.25, c.z),
            '#bb1030',
            undefined,
            REFLECT,
          ),
        );
      const cw = W * 0.4;
      const ch = stripe * 7;
      const cc = v(c.x - W / 2 + cw / 2, c.y + H / 2 - ch / 2, c.z);
      out.push(block(cw, ch, 0.022, cc, '#002060', undefined, REFLECT));
      if (fine)
        for (let r = 0; r < 5; r++)
          for (let k = 0; k < (r % 2 === 0 ? 4 : 3); k++)
            out.push(
              block(
                0.0075,
                0.0075,
                0.028,
                v(
                  cc.x - cw / 2 + (cw / 9) * ((r % 2 === 0 ? 1 : 2) + k * 2),
                  cc.y + ch / 2 - (ch / 6) * (r + 1),
                  cc.z,
                ),
                '#ffffff',
                undefined,
                REFLECT,
              ),
            );
    }
    markFlag(out.slice(f0), hr);
  } else if (prop === 'sign') {
    const at = signAt(S, R);
    out.push(
      tube(
        v(at.x, foot, at.z),
        v(at.x, at.y + 0.78, at.z),
        0.015,
        0.015,
        '#6b5a40',
        3,
      ),
    );
    const top = v(at.x, at.y + 0.78, at.z);
    out.push(
      block(0.4, 0.4, 0.015, top.clone().add(v(0, 0.06, 0.02)), '#1f8a4c'),
    );
    if (hi)
      out.push(
        block(0.28, 0.28, 0.018, top.clone().add(v(0, 0.06, 0.022)), '#e8f0ea'),
      );
    if (hi)
      out.push(
        block(0.2, 0.2, 0.02, top.clone().add(v(0, 0.06, 0.024)), '#1f8a4c'),
      );
  } else if (prop === 'radio') {
    out.push(
      block(0.05, 0.13, 0.04, hr.clone().add(v(0, 0.035, 0.01)), '#17191c'),
    );
  } else if (prop === 'bottle') {
    // A drinks bottle: clear blue body, shoulder, white cap.
    const at = hr.clone().add(v(0, 0.02, 0.012));
    const part = (
      top: number,
      bottom: number,
      h: number,
      y: number,
      color: string,
    ): BufferGeometry => {
      const g = new CylinderGeometry(top, bottom, h, hi ? 10 : 5);
      g.translate(at.x, at.y + y, at.z);
      return tag(paint(g, color), SKIN);
    };
    out.push(part(0.033, 0.033, 0.15, 0, '#8fb4d2'));
    if (hi)
      out.push(
        part(0.014, 0.033, 0.035, 0.0925, '#8fb4d2'),
        part(0.016, 0.016, 0.022, 0.121, '#e9ecef'),
        part(0.0342, 0.0342, 0.055, 0, '#2f6fb0'),
      );
  }
  return out;
}

/** Far stand-in at 220-520 m (LOD 3): tapered 4-sided silhouette (<40 tris) respecting seated/squat height and outfit colours. */
function farSilhouette(o: Outfit, pose: PoseName = 'stand'): BufferGeometry {
  const low = pose === 'sitGround' || pose === 'sitKnees' || pose === 'squat';
  const kneel =
    pose === 'kneel' ||
    pose === 'kneelLow' ||
    pose === 'shootKneel' ||
    pose === 'shootLow';
  const legTop = low ? 0.36 : kneel ? 0.56 : 0.86;
  const torsoTop = legTop + 0.58;
  const legColor = o.skirt ?? (o.shorts ? o.skin : o.legs);
  const legCell = o.skirt
    ? KNIT
    : o.shorts
      ? SKIN
      : JEAN_COLORS.includes(o.legs)
        ? JEANS
        : TROUSERS;
  const lower = new CylinderGeometry(
    0.155 * o.broad,
    o.skirt ? 0.24 * o.broad : 0.13 * o.broad,
    legTop,
    4,
    1,
    true,
  );
  lower.scale(1, 1, 0.72);
  lower.translate(0, legTop * 0.5, 0);
  const torso = new CylinderGeometry(
    0.205 * o.broad,
    0.16 * o.broad,
    0.6,
    4,
    1,
    true,
  );
  torso.scale(1, 1, 0.65);
  torso.translate(0, legTop + 0.3, 0);
  const head = new SphereGeometry(HEAD_R * 1.02 * (o.headScale ?? 1), 4, 3);
  head.scale(0.92, 1.08, 1);
  head.translate(0, torsoTop + 0.12, 0);
  const parts: BufferGeometry[] = [
    tag(paint(lower, legColor), legCell),
    tag(paint(torso, o.vest ?? o.torso), o.vest ? HIVIS : KNIT),
    tag(
      paint(head, o.hat === 'none' ? o.skin : o.hatColor),
      o.hat === 'none' ? HEAD : HAT,
    ),
  ];
  const g = merge(parts.map((p) => mapCell(p, p.userData.cell ?? HAT)));
  g.scale(o.scale, o.scale, o.scale);
  return g;
}

/** Far stand-in at 60-220 m (LOD 2) of a crowd fan: sculpted pose-aware low-poly figure preserving seats, flags, shoes, and gear. */
function farCrowdFigure(o: Outfit, pose: PoseName): BufferGeometry {
  return farJointedFigure({
    pose: POSES[pose] as Pose,
    outfit: o,
    lite: true,
  });
}

/**
 * While true (`withLooks`, run by the worker: assets/people-worker.ts) the detailed figures carry the look of their
 * material (`skin|<model>|<tone>`, `atlas`, `flag`) instead of the material, which needs a DOM; the main thread attaches
 * it (assets/people-pool.ts).
 */
let looksOnly = false;

/** Runs a builder so that its parts carry a look in place of a material (see `looksOnly`). */
export function withLooks<T>(build: () => T): T {
  looksOnly = true;
  try {
    return build();
  } finally {
    looksOnly = false;
  }
}

/** The parts of a figure close up: the body (`look` names its material), what it holds, a hand flag. */
function nearParts(b: Built, look: string, body: () => Material) {
  const made = (name: string, make: () => Material): Material =>
    looksOnly ? (name as unknown as Material) : make();
  const parts = [{ geometry: b.scan!, material: made(look, body) }];
  if (b.atlas)
    parts.push({
      geometry: b.atlas,
      material: made('atlas', () => getMaterial('people')),
    });
  if (b.flag)
    parts.push({
      geometry: b.flag,
      material: made('flag', () => getMaterial('people_flag')),
    });
  return { parts };
}

/** The stand-ins of the far levels (LOD 2 / 3). */
function farParts(
  pose: PoseName,
  outfit: Outfit,
  lod: number,
  /** Crowd figure: LOD 2 is `farCrowdFigure`, not `farJointedFigure`. */
  crowd: boolean,
) {
  const g =
    lod >= 3
      ? farSilhouette(outfit, pose)
      : crowd
        ? farCrowdFigure(outfit, pose)
        : farJointedFigure({ pose: POSES[pose] as Pose, outfit });
  const parts = [{ geometry: g, material: getMaterial('people') }];
  const flag = g.userData.flag as BufferGeometry | undefined;
  if (flag)
    parts.push({ geometry: flag, material: getMaterial('people_flag') });
  return { parts };
}

/**
 * A person of the cast (people-cast.ts) in a pose: their own mesh close up, a stand-in in `o`'s colours far away. `paint`
 * = staff: the team's or vest's colours on the neutral cloth; or a printed shirt (`shirtLook`).
 */
function castFigure(
  pose: PoseName,
  cast: number,
  o: Outfit,
  lod: number,
  crowd: boolean,
  paint = '',
) {
  if (lod >= 2) return farParts(pose, o, lod, crowd);
  const posed = POSES[pose] as Pose;
  const sp = bodyPose(posed);
  if (posed.rest) settleLimbs(cast, lod, sp, posed.rest);
  let bp = castPose(cast, sp);
  // What a prop at the face goes by: a camera's viewfinder sits at the right eye.
  const face = () =>
    posed.prop === 'camera' || posed.prop === 'lens'
      ? bp.eye.clone().add(v(-0.02, -0.045, -0.085))
      : bp.Hc;
  const held = posed.folded
    ? foldedArms(bp.S, sp.lean)
    : posed.prop && grips(posed.prop, bp.S, face(), sp.lean);
  if (held) {
    reachHands(cast, sp, held, posed.folded ? 0.5 : -0.15);
    bp = castPose(cast, sp);
  }
  const body = castGeometry(cast, lod, bp.bones);
  const hi = lod === 0;
  body.computeBoundingBox();
  const props = posed.prop
    ? propParts(
        posed.prop,
        bp.hands,
        bp.S,
        sp.lean,
        face(),
        hi,
        hi,
        o.flag,
        true,
        body.boundingBox!.min.y,
      )
    : [];
  const built = finishBody(props, posed, o.scale, body);
  packNormals(built.scan!);
  // Sitting and squatting: the body stays put, the head follows the car.
  const low = !!posed.rest;
  // Staff wear their team's paint instead; a printed top still takes other trousers.
  if (!paint || paint.startsWith('shirt:'))
    built.scan!.setAttribute('wear', wearAttribute(cast, lod, o.wear));
  if (low)
    built.scan!.setAttribute(
      'headTurn',
      headTurnAttribute(cast, lod, sp.lean, o.scale),
    );
  const look = `${low ? 'castlow' : 'cast'}|${cast}${paint && `|${paint}`}`;
  return nearParts(built, look, () => castLookMaterial(cast, low, paint));
}

/** What a cast person wears, for the far stand-ins. */
function castOutfit(cast: number, scale: number): Outfit {
  const { female, headwear, colors } = castPerson(cast);
  return {
    model: female ? 'female' : 'male',
    skin: colors.skin,
    torso: colors.torso,
    legs: colors.legs,
    shoes: colors.shoes,
    hair: colors.hair,
    hairKind: female ? 'long' : 'short',
    hat: headwear ?? (colors.hat ? 'cap' : 'none'),
    hatColor: colors.hat ?? colors.hair,
    shortSleeves: colors.shortSleeves,
    scale,
    broad: 1,
  };
}

// --- spectators --------------------------------------------------------------------------------

export const JEAN_COLORS = ['#34486b', '#2a3a58', '#3f5578'];

/** Standing fans take these in turn (variant % 8), the cast's people in turn too (variant % their number). */
const SPECTATOR_POSES: PoseName[] = [
  'stand',
  'wave',
  'camera',
  'pockets',
  'cheer',
  'clap',
  'hips',
  'filmPhone',
];

/** Variants from here on sit or squat at the roadside. */
export const SPECTATOR_STANDING = 24;
/** Variants from here wave a hand flag: 6 fans x (North Macedonia, USA, Germany). */
const SPECTATOR_FLAG_FROM = 42;
/** Fans per seated pose / flag. */
const SPECTATOR_GROUP = 6;
/** Plain hand flags (solid or two-tone, no national colour combinations). */
const FAN_FLAGS: [string, string][] = [
  ['#1c6fd1', '#1c6fd1'],
  ['#1f9e5a', '#1f9e5a'],
  ['#7a35b8', '#7a35b8'],
  ['#f07a10', '#f07a10'],
  ['#14a6b8', '#14a6b8'],
  ['#d8322a', '#d8322a'],
  ['#1c6fd1', '#f07a10'],
  ['#1f9e5a', '#f2f2f2'],
  ['#7a35b8', '#f2c21c'],
  ['#14181c', '#f2f2f2'],
  ['#d8327a', '#14a6b8'],
  ['#f2c21c', '#14181c'],
];
const FLAG_POSES: PoseName[] = ['waveMk', 'waveUs', 'waveDe'];
const SPECTATOR_SEATED: PoseName[] = ['sitGround', 'sitKnees', 'squat'];

/** Colours a crowd's tops and trousers come in; `undefined` = the person's own. */
const CROWD_TOPS = [
  undefined,
  undefined,
  undefined,
  '#8e2a24',
  '#2c4a78',
  '#2f5d48',
  '#6c7078',
  '#2a2d33',
  '#96784c',
  '#b8ae9a',
  '#b8862c',
  '#5a2f4e',
  '#356a73',
];
const CROWD_TROUSERS = [
  undefined,
  undefined,
  undefined,
  '#2f4266',
  '#5f7796',
  '#26282c',
  '#6e6a55',
  '#8a7a5e',
  '#4a4e55',
];

/** The outfit in some other colours, near and far. A `printed` top keeps its own. */
function dressed(o: Outfit, rng: Rng, printed = false): Outfit {
  const top = rng.pick(CROWD_TOPS);
  const wear = {
    top: printed ? undefined : top,
    legs: rng.pick(CROWD_TROUSERS),
  };
  return { ...o, wear, torso: wear.top ?? o.torso, legs: wear.legs ?? o.legs };
}

/** Everyone who stands at the roadside (cast indices: the everyday people, then those in winter jackets). */
export const SPECTATOR_PEOPLE: readonly number[] = [
  ...Array(CAST_SIZE).keys(),
  ...COLD_CAST,
];
/** Every pose a spectator takes (with the hand flags). */
export const SPECTATOR_ALL_POSES: readonly PoseName[] = [
  ...SPECTATOR_POSES,
  ...SPECTATOR_SEATED,
  ...FLAG_POSES,
];

/** Who a spectator variant is (a cast index) and what they do. */
export function spectatorPick(variant: number): {
  who: number;
  pose: PoseName;
} {
  const v = variant % SPECTATOR_WINTER;
  // A cold day: someone in a jacket, another one for the same pose further on.
  const who =
    variant >= SPECTATOR_WINTER
      ? COLD_CAST[(v + Math.floor(v / 8)) % COLD_CAST.length]
      : v % CAST_SIZE;
  const group = (from: number) => Math.floor((v - from) / SPECTATOR_GROUP) % 3;
  const pose =
    v >= SPECTATOR_FLAG_FROM
      ? FLAG_POSES[group(SPECTATOR_FLAG_FROM)]
      : v >= SPECTATOR_STANDING
        ? SPECTATOR_SEATED[group(SPECTATOR_STANDING)]
        : SPECTATOR_POSES[v % SPECTATOR_POSES.length];
  return { who, pose };
}

/** One spectator (the builder below; the asset debugger picks person and pose itself). */
export function spectatorFigure(
  who: number,
  pose: PoseName,
  lod: number,
  rng: Rng,
  shirt = '',
) {
  const flag = FAN_FLAGS[rng.int(0, FAN_FLAGS.length - 1)];
  const o = { ...castOutfit(who, rng.range(0.97, 1.03)), flag };
  return castFigure(pose, who, dressed(o, rng, !!shirt), lod, true, shirt);
}

export const spectator: AssetBuilder = ({ seed, variant, lod }) => {
  const { who, pose } = spectatorPick(variant);
  // Printed tops by turns: logo, then livery, as the variants come round the cast again.
  const turn = Math.floor((variant % SPECTATOR_WINTER) / SPECTATOR_CAST);
  return spectatorFigure(who, pose, lod, new Rng(seed), shirtLook(who, turn));
};

// --- service park crews --------------------------------------------------------------------------

/** Pose sets: the variant is `team + TEAMS.length * poseIndex`. */
// --- staff and visitors ------------------------------------------------------------------------

const MECHANIC_POSES: PoseName[] = ['kneelLow', 'bend', 'kneel', 'under'];
const CREW_POSES: PoseName[] = ['carry', 'laptop', 'crossed'];
const mechanicPose = (variant: number): PoseName =>
  MECHANIC_POSES[Math.floor(variant / TEAMS.length) % MECHANIC_POSES.length];
/** This mechanic is on their back, so lower than anyone standing or kneeling. */
export const mechanicLies = (variant: number) =>
  mechanicPose(variant) === 'under';
const SUITS = ['team_a', 'team_b', 'team_c'].map(castIndex);
/** Without caps or gloves: drivers, and the crew in long sleeves. */
const BARE_SUITS = ['team_b', 'team_c'].map(castIndex);
const SHIRTS = ['team_tee', 'team_tee_w'].map(castIndex);
const COAT = castIndex('team_coat');
const MARSHALS = ['marshal_m', 'marshal_w'].map(castIndex);
const PHOTOGRAPHERS = ['photo_m', 'photo_old'].map(castIndex);
/** The crew's trousers when not in overalls. */
const CARGO = '#23262c';
/** White cloth: a warm, pearly cotton. A paint white glares flat on a figure in the sun. */
const COTTON = '#ddd2bd';
const cloth = (c: string) => (c === '#f2f2f2' || c === '#eeeeee' ? COTTON : c);

/** A team's man or woman: overalls (`legs` the team colour) or shirt / jacket over dark trousers. */
function teamFigure(
  pose: PoseName,
  team: number,
  cast: number,
  lod: number,
  rng: Rng,
  wear: { overall?: boolean; collar?: string; shortSleeves?: boolean },
) {
  const t = TEAMS[team % TEAMS.length];
  const cap = cloth(t.accent === '#f2f2f2' ? t.accent2 : t.accent);
  const base = cloth(t.base);
  const legs = wear.overall ? base : CARGO;
  const o: Outfit = {
    ...castOutfit(cast, rng.range(0.97, 1.03)),
    torso: base,
    legs,
    hatColor: cap,
    shortSleeves: wear.shortSleeves,
  };
  const trim = cloth(t.accent2);
  const paint = [base, legs, trim, cloth(wear.collar ?? cap)].join();
  return castFigure(pose, cast, o, lod, false, paint);
}

/**
 * Mechanic in team overalls: down on one knee at a wheel (leaning in low or upright), bent over an open nose, or on
 * their back under the car.
 */
export const mechanic: AssetBuilder = ({ seed, variant, lod }) => {
  const team = variant % TEAMS.length;
  const p = Math.floor(variant / TEAMS.length) % MECHANIC_POSES.length;
  const cast = SUITS[(team + p) % SUITS.length];
  return teamFigure(mechanicPose(variant), team, cast, lod, new Rng(seed), {
    overall: true,
  });
};

/**
 * Team crew: carrying a tyre (in overalls), an engineer with a laptop, the manager with crossed arms. Variants from
 * `CREW_LONG` on are in long sleeves, from twice that on in team jackets.
 */
export const crew: AssetBuilder = ({ seed, variant, lod }) => {
  const v = variant % CREW_LONG;
  const warmth = Math.floor(variant / CREW_LONG) % 3;
  const team = v % TEAMS.length;
  const pose = CREW_POSES[Math.floor(v / TEAMS.length) % 3];
  const overall = pose === 'carry' && warmth < 2;
  const short = warmth === 0 && !overall;
  const cast =
    warmth === 2
      ? COAT
      : overall
        ? SUITS[team % SUITS.length]
        : (short ? SHIRTS : BARE_SUITS)[(team + v) % 2];
  return teamFigure(pose, team, cast, lod, new Rng(seed), {
    overall,
    shortSleeves: short,
  });
};

const DRIVER_POSES: PoseName[] = ['helmet', 'crossed'];

/** Driver / co-driver in a race suit (team colour, white yoke, stripes), helmet in hand or arms crossed. */
export const driver: AssetBuilder = ({ seed, variant, lod }) => {
  const team = variant % TEAMS.length;
  const p = Math.floor(variant / TEAMS.length) % 2;
  return teamFigure(
    DRIVER_POSES[p],
    team,
    BARE_SUITS[(team + p) % 2],
    lod,
    new Rng(seed),
    { overall: true, collar: '#f2f2f2' },
  );
};

/** Marshals and officials: orange / yellow / white / event-blue vests with reflective bands, caps, flags and signs. */
const MARSHAL_VESTS = [
  '#f05a10',
  '#f05a10',
  '#d4e21c',
  '#d4e21c',
  COTTON,
  EVENT_COLOR,
];
/** Variants 0-11 (pose = variant % 4); 12+ cycle these. */
const MARSHAL_POSES: PoseName[] = ['stand2', 'point', 'pockets', 'phone'];
const MARSHAL_POSES_EXTRA: PoseName[] = ['flag', 'sign', 'radio', 'crossed'];
export const marshal: AssetBuilder = ({ seed, variant, lod }) => {
  const rng = new Rng(seed);
  const cast = MARSHALS[Math.floor(variant / 4) % MARSHALS.length];
  const vest = MARSHAL_VESTS[variant % MARSHAL_VESTS.length];
  const cap = rng.pick(['#222222', '#d4e21c', '#f05a10', '#2a4a8a']);
  const o: Outfit = {
    ...castOutfit(cast, rng.range(0.97, 1.03)),
    vest,
    bands: true,
    hatColor: cap,
  };
  const pose =
    variant < 12
      ? MARSHAL_POSES[variant % 4]
      : MARSHAL_POSES_EXTRA[variant % 4];
  return castFigure(pose, cast, o, lod, false, [vest, vest, vest, cap].join());
};

/** Press photographers and camera operators: dark jackets, caps, a coloured press bib, long lenses, a tripod. */
const BIBS = ['#e0306e', '#f05a10', '#e0306e', '#d4e21c'];
const PHOTO_POSES: PoseName[] = [
  'shoot',
  'shootLow',
  'shootKneel',
  'film',
  'tripod',
  'lower',
];
export const photographer: AssetBuilder = ({ seed, variant, lod }) => {
  const rng = new Rng(seed);
  const set = Math.floor(variant / PHOTO_POSES.length);
  const cast = PHOTOGRAPHERS[(variant + set) % PHOTOGRAPHERS.length];
  const bib = BIBS[set % BIBS.length];
  const cap = rng.pick(['#c0302a', '#2a4a8a', '#222222', '#e6e6e6']);
  const o: Outfit = {
    ...castOutfit(cast, rng.range(0.97, 1.03)),
    vest: bib,
    hatColor: cap,
  };
  const pose = PHOTO_POSES[variant % PHOTO_POSES.length];
  return castFigure(pose, cast, o, lod, false, [bib, bib, bib, cap].join());
};

/**
 * A person visiting the park or a stage: variant % 4 = pose (walk, drink, phone, stand), variant / 4 = persona (man,
 * woman, child, older man, ...), so a crowd of visitors mixes ages, sizes and clothes. Each persona is a cast person
 * (two for the children, who take turns) and a size.
 */
export const VISITOR_PERSONAS = 12;
const VISITORS: [names: string[], scale: number][] = [
  [['winter_grey'], 1], // man in a hooded jacket
  [['redknit'], 1], // woman, knit and jeans
  [['kid_boy', 'kid_girl'], 1], // child
  [['capman'], 1], // older man
  [['blouse'], 1], // woman in a blouse
  [['elder'], 0.98], // older woman
  [['sweater'], 0.92], // teenager
  [['whitetee'], 1], // man in a T-shirt
  [['kofta'], 1], // woman in a knitted jacket
  [['stripes'], 1.04], // big man
  [['kid_girl', 'kid_boy'], 0.86], // small child
  [['polo'], 1], // fan in a polo shirt
];
const VISITOR_CAST = VISITORS.map(([names]) => names.map(castIndex));
export const visitor: AssetBuilder = ({ seed, variant, lod }) => {
  const rng = new Rng(seed);
  const persona = Math.floor(variant / 4) % VISITOR_PERSONAS;
  const who = VISITOR_CAST[persona];
  const cast = who[((variant % 4) >> 1) % who.length];
  const o = castOutfit(cast, VISITORS[persona][1] * rng.range(0.97, 1.03));
  const pose: PoseName = (['walk', 'drink', 'phone', 'stand2'] as const)[
    variant % 4
  ];
  const shirt = shirtLook(cast, variant);
  return castFigure(pose, cast, dressed(o, rng, !!shirt), lod, true, shirt);
};
