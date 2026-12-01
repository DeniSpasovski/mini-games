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
  driverArms,
  type CrewParams,
  type DriverArm,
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
 * The driver's arms turning the steering wheel: the hands stay where they hold the rim and turn with it about the
 * column, each arm reaches for its hand (two bones from the shoulder, the elbow bent the way it is built). The
 * driver's figure is a skinned mesh on these bones (assets/builders/crew.ts `ARM_BONE`); they sit in the crew's group,
 * so a bone's matrix is the move of what rides it, in the car's frame.
 */
class DriverArms {
  readonly root = new Group();
  private readonly bones: Bone[] = [];
  private readonly skeleton: Skeleton;
  private readonly arms: (DriverArm & {
    lu: number;
    lf: number;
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
    this.arms = driverArms(params.cockpit).map((a) => {
      const sw = a.wrist.clone().sub(a.shoulder).normalize();
      const pole = a.elbow.clone().sub(a.shoulder);
      pole.addScaledVector(sw, -pole.dot(sw)).normalize();
      return {
        ...a,
        lu: a.elbow.distanceTo(a.shoulder),
        lf: a.wrist.distanceTo(a.elbow),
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

  /** The wheel turned by `angle` (rad, about the column toward the dash). */
  set(angle: number): void {
    this.arms.forEach((a, i) => {
      // A hand that cannot reach where the rim takes it lets the rim slide through it, as far round as it reaches.
      let turn = this.turn(angle);
      if (!this.reaches(a, turn)) {
        let lo = 0;
        let hi = angle;
        for (let k = 0; k < 12; k++) {
          const mid = (lo + hi) / 2;
          if (this.reaches(a, this.turn(mid))) lo = mid;
          else hi = mid;
        }
        turn = this.turn(lo);
      }
      this.put(ARM_BONE.hand[i], turn);
      // Where the glove's cuff goes; the wrist joint lies a little off it, turned with the forearm.
      const cuff = a.cuff.clone().applyMatrix4(turn);
      const off = a.cuff.clone().sub(a.wrist);
      const q1 = new Quaternion();
      const q = new Quaternion();
      const elbow = new Vector3();
      for (let k = 0; k < 3; k++) {
        const wrist = cuff.clone().sub(off.clone().applyQuaternion(q));
        const d = wrist.clone().sub(a.shoulder);
        const len = Math.min(
          a.lu + a.lf - 1e-4,
          Math.max(Math.abs(a.lu - a.lf) + 1e-4, d.length()),
        );
        d.normalize();
        const along = (a.lu * a.lu - a.lf * a.lf + len * len) / (2 * len);
        const h = Math.sqrt(Math.max(0, a.lu * a.lu - along * along));
        const p = a.pole.clone().addScaledVector(d, -a.pole.dot(d)).normalize();
        elbow.copy(a.shoulder).addScaledVector(d, along).addScaledVector(p, h);
        const end = a.shoulder.clone().addScaledVector(d, len);
        q1.setFromUnitVectors(
          a.elbow.clone().sub(a.shoulder).normalize(),
          elbow.clone().sub(a.shoulder).normalize(),
        );
        const q2 = new Quaternion().setFromUnitVectors(
          a.wrist.clone().sub(a.elbow).applyQuaternion(q1).normalize(),
          end.sub(elbow).normalize(),
        );
        q.copy(q2).multiply(q1);
      }
      this.put(ARM_BONE.up[i], pivot(q1, a.shoulder, a.shoulder));
      this.put(ARM_BONE.fore[i], pivot(q, elbow, a.elbow));
    });
  }

  dispose(): void {
    this.skeleton.dispose();
  }

  /** The move of the wheel turned by `angle`. */
  private turn(angle: number): Matrix4 {
    const { at, axis } = this;
    return new Matrix4()
      .makeTranslation(at.x, at.y, at.z)
      .multiply(new Matrix4().makeRotationAxis(axis, angle))
      .multiply(new Matrix4().makeTranslation(-at.x, -at.y, -at.z));
  }

  /** Whether the arm reaches its hand on the wheel moved by `turn` (short of straight). */
  private reaches(a: DriverArms['arms'][number], turn: Matrix4): boolean {
    const wrist = a.cuff.clone().applyMatrix4(turn).sub(a.cuff).add(a.wrist);
    return wrist.distanceTo(a.shoulder) < STRAIGHT * (a.lu + a.lf);
  }

  private put(bone: number, m: Matrix4): void {
    const b = this.bones[bone];
    b.matrix.copy(m);
    b.matrixWorldNeedsUpdate = true;
  }
}

/** Turn by `q` about `from`, then move `from` to `to`. */
function pivot(q: Quaternion, to: Vector3, from: Vector3): Matrix4 {
  return new Matrix4()
    .makeTranslation(to.x, to.y, to.z)
    .multiply(new Matrix4().makeRotationFromQuaternion(q))
    .multiply(new Matrix4().makeTranslation(-from.x, -from.y, -from.z));
}
