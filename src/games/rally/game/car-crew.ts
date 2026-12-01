import {
  Bone,
  Group,
  Matrix4,
  Mesh,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three';
import {
  ARM_BONE,
  ARM_BONES,
  crewSeated,
  driverRig,
  type CrewParams,
  type DriverArm,
  type DriverRig,
} from '../assets/builders/crew';
import { wheelAt, wheelAxis } from '../cars/shared/cockpit';
import { variantSeed } from '../assets/library';
import {
  canRequestPerson,
  materialOf,
  requestPerson,
} from '../assets/people-pool';
import type { BuiltAsset } from '../assets/types';
import type { CarDef } from '../cars/shared/types';
import type { CrewLivery } from '../cars/shared/livery';

const ASSET = 'crew_seated';
/** How straight a driver's arm gets at most turning the wheel (1 = locked straight). */
const STRAIGHT = 0.97;
/** At full lock: how far the chest turns into the corner and the head looks into it (rad). */
const TWIST = 0.12;
const LOOK = 0.3;
/** How far a shoulder reaches toward its hand, or gives way to it (m). */
const SHOULDER_REACH = 0.03;
const SHOULDER_BACK = 0.015;
/** How much of a hand's turn about the forearm the forearm rolls with. */
const ROLL = 0.5;
/**
 * How far a hand follows the rim (rad): down, the bottom hand of a turn (it would hide under the hub), and up, the top
 * one (past it the arm lifts high off the side).
 */
const DOWN = 0.95;
const UP = 1.1;
/** Up close (replay cameras, photo mode, the car viewer) the full figures, otherwise the mid-range ones. */
const NEAR = 4.5;

/**
 * Driver and co-driver in the seats of a car whose cockpit shows through its glass (`model.glass` + `model.cockpit`):
 * built for that cockpit, dressed to match its livery (assets/builders/crew.ts), in the people worker, so the car shows up
 * first and the crew a moment later. Add `group` to the body (model space); it rolls and pitches with it.
 */
export class CarCrew {
  readonly group = new Group();
  private disposed = false;
  private readonly params?: CrewParams;
  /** Per level of detail: its figures, once asked for. */
  private readonly levels: (Group | undefined)[] = [];
  private level = -1;
  /** The driver's arms on the steering wheel, once a figure with them is in. */
  private arms?: DriverArms;
  private angle = 0;

  constructor(def: CarDef, livery: CrewLivery) {
    this.group.name = 'crew';
    // Not the car's body: the dirt shader stays off the figures (their materials are shared with every person).
    this.group.userData.noDirt = true;
    const { cockpit, glass } = def.model;
    if (!cockpit || !glass) return;
    this.params = { cockpit, livery };
    this.show(1);
  }

  /** Turns the driver's hands with the steering wheel (`CarModel.steeringAngle`, rad). */
  steer(angle: number): void {
    if (angle === this.angle) return;
    this.angle = angle;
    this.arms?.set(angle);
  }

  /** Picks the level of detail for a camera `distance` m from the car. */
  update(distance: number): void {
    if (!this.params) return;
    // A band between the two, so a camera hovering at the limit does not swap every frame.
    if (distance < NEAR) this.show(0);
    else if (distance > NEAR + 1.5) this.show(1);
  }

  private show(lod: number): void {
    if (this.level === lod) return;
    this.level = lod;
    if (!this.levels[lod]) this.build(lod);
    this.sync();
  }

  /** The wanted level when it is built, till then whichever is. */
  private sync(): void {
    const seats = this.params?.cockpit.solo ? 1 : 2;
    const ready = (g?: Group): boolean => !!g && g.children.length === seats;
    const want = this.levels[this.level];
    const pick = ready(want) ? want : this.levels.find((g) => ready(g));
    for (const g of this.levels) if (g) g.visible = g === pick;
  }

  private build(lod: number): void {
    const params = this.params!;
    const level = new Group();
    this.levels[lod] = level;
    this.group.add(level);
    // A single-seater has no co-driver.
    for (const seat of params.cockpit.solo ? [0] : [0, 1]) {
      const seed = variantSeed(ASSET, seat);
      const add = (a: BuiltAsset): void => {
        if (this.disposed) {
          for (const p of a.parts) p.geometry.dispose();
          return;
        }
        const figure = new Group();
        for (const part of a.parts) {
          const skinned = !!part.geometry.getAttribute('skinIndex');
          const m = skinned
            ? this.armsFor(params).bind(part.geometry, part.material)
            : new Mesh(part.geometry, part.material);
          m.receiveShadow = true;
          m.castShadow = false;
          figure.add(m);
        }
        level.add(figure);
        this.sync();
      };
      const inline = (): BuiltAsset => ({
        parts: crewSeated({ seed, variant: seat, lod, params }).parts.map(
          (p) => ({
            geometry: p.geometry,
            material: materialOf(p.material as unknown as string),
          }),
        ),
      });
      if (canRequestPerson(ASSET))
        requestPerson(
          ASSET,
          seed,
          seat,
          lod,
          (a) => add(a ?? inline()),
          params,
        );
      else add(inline());
    }
  }

  private armsFor(params: CrewParams): DriverArms {
    if (!this.arms) {
      this.arms = new DriverArms(params);
      this.group.add(this.arms.root);
      this.arms.set(this.angle);
    }
    return this.arms;
  }

  dispose(): void {
    this.disposed = true;
    this.arms?.dispose();
    this.group.removeFromParent();
    // The figures are this car's own (built for its cockpit and colours); the materials are shared.
    this.group.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }
}

/**
 * The driver turning the steering wheel: the hands stay where they hold the rim and turn with it about the column; the
 * chest turns a little into the corner and the head looks into it; each shoulder reaches toward its hand and each arm
 * reaches for it (two bones from the shoulder, the elbow bent the way it is built), the forearm rolling with the hand.
 * The driver's figure is a skinned mesh on these bones (assets/builders/crew.ts `ARM_BONE`); they sit in the crew's
 * group, so a bone's matrix is the move of what rides it, in the car's frame.
 */
class DriverArms {
  readonly root = new Group();
  private readonly bones: Bone[] = [];
  private readonly skeleton: Skeleton;
  private readonly rig: DriverRig;
  private readonly arms: (DriverArm & {
    lu: number;
    lf: number;
    rest: number;
    pole: Vector3;
  })[];
  private readonly at: Vector3;
  private readonly axis: Vector3;

  constructor(params: CrewParams) {
    this.root.name = 'driver arms';
    for (let i = 0; i < ARM_BONES; i++) {
      const b = new Bone();
      b.matrixAutoUpdate = false;
      this.bones.push(b);
      this.root.add(b);
    }
    this.skeleton = new Skeleton(
      this.bones,
      this.bones.map(() => new Matrix4()),
    );
    this.at = wheelAt(params.cockpit);
    this.axis = wheelAxis(params.cockpit);
    this.rig = driverRig(params.cockpit);
    this.arms = this.rig.arms.map((a) => {
      const sw = a.wrist.clone().sub(a.shoulder).normalize();
      const pole = a.elbow.clone().sub(a.shoulder);
      pole.addScaledVector(sw, -pole.dot(sw)).normalize();
      return {
        ...a,
        lu: a.elbow.distanceTo(a.shoulder),
        lf: a.wrist.distanceTo(a.elbow),
        rest: a.wrist.distanceTo(a.shoulder),
        pole,
      };
    });
  }

  /** A skinned mesh of the driver's figure on these bones. */
  bind(geometry: Mesh['geometry'], material: Mesh['material']): SkinnedMesh {
    const m = new SkinnedMesh(geometry, material);
    m.bind(this.skeleton, new Matrix4());
    // Culled by the figure as built, with room for the arms' reach.
    geometry.computeBoundingSphere();
    m.boundingSphere = geometry.boundingSphere!.clone();
    m.boundingSphere.radius += 0.25;
    return m;
  }

  /** The wheel turned by `angle` (rad, about the column toward the dash: + = a right turn). */
  set(angle: number): void {
    const { hip, neck, up } = this.rig;
    // Share of a quarter turn, the most the wheel turns.
    const share = Math.max(-1, Math.min(1, angle / (Math.PI / 2)));
    const chest = about(hip, up, -TWIST * share);
    this.put(ARM_BONE.chest, chest);
    this.put(
      ARM_BONE.head,
      chest.clone().multiply(about(neck, up, -LOOK * share)),
    );
    const chestQ = new Quaternion().setFromAxisAngle(up, -TWIST * share);
    this.arms.forEach((a, i) => {
      // A hand that cannot reach where the rim takes it lets the rim slide through it, as far round as it reaches.
      // A hand stops short of the bottom and the top of the rim: the rim slides through it, one hand pulling and the
      // other feeding.
      const lower =
        a.cuff.clone().applyMatrix4(about(this.at, this.axis, angle)).y <
        a.cuff.y;
      const most = lower ? DOWN : UP;
      let turn = Math.max(-most, Math.min(most, angle));
      if (!this.reaches(a, chest, turn)) {
        let lo = 0;
        let hi = turn;
        for (let k = 0; k < 12; k++) {
          const mid = (lo + hi) / 2;
          if (this.reaches(a, chest, mid)) lo = mid;
          else hi = mid;
        }
        turn = lo;
      }
      const hand = about(this.at, this.axis, turn);
      this.put(ARM_BONE.hand[i], hand);
      const cuff = a.cuff.clone().applyMatrix4(hand);
      const shoulder = this.shoulder(a, chest, cuff);
      const pole = a.pole.clone().applyQuaternion(chestQ);
      // Where the wrist joint goes: a little off the glove's cuff, turned with the forearm.
      const off = a.cuff.clone().sub(a.wrist);
      const q1 = new Quaternion();
      const q = new Quaternion();
      const elbow = new Vector3();
      for (let k = 0; k < 3; k++) {
        const wrist = cuff.clone().sub(off.clone().applyQuaternion(q));
        const d = wrist.clone().sub(shoulder);
        const len = Math.min(
          a.lu + a.lf - 1e-4,
          Math.max(Math.abs(a.lu - a.lf) + 1e-4, d.length()),
        );
        d.normalize();
        const along = (a.lu * a.lu - a.lf * a.lf + len * len) / (2 * len);
        const h = Math.sqrt(Math.max(0, a.lu * a.lu - along * along));
        const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
        elbow.copy(shoulder).addScaledVector(d, along).addScaledVector(p, h);
        const end = shoulder.clone().addScaledVector(d, len);
        // The upper arm turns with the chest first, so that the shoulder, which rides both, keeps its shape.
        q1.setFromUnitVectors(
          a.elbow.clone().sub(a.shoulder).applyQuaternion(chestQ).normalize(),
          elbow.clone().sub(shoulder).normalize(),
        ).multiply(chestQ);
        const fore = end.sub(elbow).normalize();
        const q2 = new Quaternion().setFromUnitVectors(
          a.wrist.clone().sub(a.elbow).applyQuaternion(q1).normalize(),
          fore,
        );
        // The forearm rolls with the hand, by part of the hand's turn about the forearm.
        const roll = new Quaternion().setFromAxisAngle(
          fore,
          ROLL * turn * this.axis.dot(fore),
        );
        q.copy(roll).multiply(q2).multiply(q1);
      }
      this.put(ARM_BONE.up[i], pivot(q1, shoulder, a.shoulder));
      this.put(ARM_BONE.fore[i], pivot(q, elbow, a.elbow));
    });
  }

  /** The shoulder moved with the chest, then reaching toward (or giving way to) a hand whose cuff goes to `cuff`. */
  private shoulder(
    a: DriverArms['arms'][number],
    chest: Matrix4,
    cuff: Vector3,
  ): Vector3 {
    const s = a.shoulder.clone().applyMatrix4(chest);
    const to = cuff.clone().sub(a.cuff).add(a.wrist).sub(s);
    const far = to.length() - a.rest;
    const shift = Math.max(-SHOULDER_BACK, Math.min(SHOULDER_REACH, far * 0.6));
    return s.addScaledVector(to.normalize(), shift);
  }

  /** Whether the arm reaches its hand on the wheel turned by `angle` (short of straight). */
  private reaches(
    a: DriverArms['arms'][number],
    chest: Matrix4,
    angle: number,
  ): boolean {
    const cuff = a.cuff.clone().applyMatrix4(about(this.at, this.axis, angle));
    const wrist = cuff.clone().sub(a.cuff).add(a.wrist);
    return (
      wrist.distanceTo(this.shoulder(a, chest, cuff)) < STRAIGHT * (a.lu + a.lf)
    );
  }

  dispose(): void {
    this.skeleton.dispose();
  }

  private put(bone: number, m: Matrix4): void {
    const b = this.bones[bone];
    b.matrix.copy(m);
    b.matrixWorldNeedsUpdate = true;
  }
}

/** Turn by `angle` about the line through `at` along `axis`. */
function about(at: Vector3, axis: Vector3, angle: number): Matrix4 {
  return new Matrix4()
    .makeTranslation(at.x, at.y, at.z)
    .multiply(new Matrix4().makeRotationAxis(axis, angle))
    .multiply(new Matrix4().makeTranslation(-at.x, -at.y, -at.z));
}

/** Turn by `q` about `from`, then move `from` to `to`. */
function pivot(q: Quaternion, to: Vector3, from: Vector3): Matrix4 {
  return new Matrix4()
    .makeTranslation(to.x, to.y, to.z)
    .multiply(new Matrix4().makeRotationFromQuaternion(q))
    .multiply(new Matrix4().makeTranslation(-from.x, -from.y, -from.z));
}
