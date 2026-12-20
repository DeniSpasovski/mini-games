import {
  Bone,
  Group,
  Matrix4,
  Mesh,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
} from 'three';
import {
  DRIVER_BONES,
  crewSeated,
  driverPose,
  driverRig,
  type CrewParams,
  type DriverMotion,
  type DriverRig,
} from '../assets/builders/crew';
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
  /** The bones that pose the driver with the steering wheel, once a figure on them is in. */
  private bones?: DriverBones;
  private angle = 0;
  private time = 0;
  private readonly motion: DriverMotion = { breath: 0, bob: 0, sway: 0 };

  constructor(def: CarDef, livery: CrewLivery) {
    this.group.name = 'crew';
    // Not the car's body: the dirt shader stays off the figures (their materials are shared with every person).
    this.group.userData.noDirt = true;
    const { cockpit, glass } = def.model;
    if (!cockpit || !glass) return;
    this.params = { cockpit, livery, rigged: true };
    this.show(1);
  }

  /** Poses the driver with the steering wheel (`CarModel.steeringAngle`, rad): hands on the rim, looking into the corner. */
  steer(angle: number): void {
    if (angle === this.angle) return;
    this.angle = angle;
    this.bones?.set(angle, this.motion);
  }

  /** Picks the level of detail for a camera `distance` m from the car and advances subtle idle motion up close. */
  update(distance: number, dt = 0): void {
    if (!this.params) return;
    // A band between the two, so a camera hovering at the limit does not swap every frame.
    if (distance < NEAR) this.show(0);
    else if (distance > NEAR + 1.5) this.show(1);
    if (dt > 0 && distance < NEAR + 3 && this.bones) {
      this.time += Math.min(dt, 0.1);
      const t = this.time;
      this.motion.breath = Math.sin(t * 1.45);
      this.motion.bob =
        Math.sin(t * 1.45 - 0.6) * 0.6 + Math.sin(t * 3.1) * 0.2;
      this.motion.sway = Math.sin(t * 0.62) * 0.7 + Math.sin(t * 1.73) * 0.25;
      this.bones.set(this.angle, this.motion);
    }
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
            ? this.bonesFor(params).bind(part.geometry, part.material)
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

  private bonesFor(params: CrewParams): DriverBones {
    if (!this.bones) {
      this.bones = new DriverBones(params);
      this.group.add(this.bones.root);
      this.bones.set(this.angle);
    }
    return this.bones;
  }

  dispose(): void {
    this.disposed = true;
    this.bones?.dispose();
    this.group.removeFromParent();
    // The figures are this car's own (built for its cockpit and colours); the materials are shared.
    this.group.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }
}

/**
 * The bones of the rigged driver (assets/builders/crew.ts `driverPose`): the figure is a skinned mesh on them, posed
 * with the steering wheel's angle. They sit in the crew's group, so a bone's matrix is in the car's frame.
 */
class DriverBones {
  readonly root = new Group();
  private readonly bones: Bone[] = [];
  private readonly skeleton: Skeleton;
  private readonly rig: DriverRig;
  private readonly pose: Matrix4[] = [];
  private readonly bounds: Sphere;

  constructor(params: CrewParams) {
    this.root.name = 'driver bones';
    for (let i = 0; i < DRIVER_BONES; i++) {
      const b = new Bone();
      b.matrixAutoUpdate = false;
      this.bones.push(b);
      this.root.add(b);
      this.pose.push(new Matrix4());
    }
    this.skeleton = new Skeleton(
      this.bones,
      this.bones.map(() => new Matrix4()),
    );
    this.rig = driverRig(params.cockpit);
    // The figure, whatever its pose: round a point above the hips.
    this.bounds = new Sphere(
      new Vector3(0, 0.3, 0.2).applyMatrix4(this.rig.place),
      1.1,
    );
  }

  /** A skinned mesh of the driver's figure (in its rest frame) on these bones. */
  bind(geometry: Mesh['geometry'], material: Mesh['material']): SkinnedMesh {
    const m = new SkinnedMesh(geometry, material);
    m.bind(this.skeleton, new Matrix4());
    m.boundingSphere = this.bounds.clone();
    return m;
  }

  /** The wheel turned by `angle` (rad, about the column toward the dash: + = a right turn). */
  set(angle: number, motion?: DriverMotion): void {
    driverPose(this.rig, angle, this.pose, motion);
    this.bones.forEach((b, i) => {
      b.matrix.copy(this.pose[i]);
      b.matrixWorldNeedsUpdate = true;
    });
  }

  dispose(): void {
    this.skeleton.dispose();
  }
}
