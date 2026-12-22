import {
  Bone,
  Group,
  Matrix4,
  Mesh,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
} from 'three';
import {
  DRIVER_BONES,
  codriverPose,
  codriverRig,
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
/** The co-driver turns a sheet of the notes every this far (m), taking this long (s). */
const PAGE_EVERY = 280;
const PAGE_TAKES = 1.1;
/** A gear change: the hand is on the lever this long after it got there, and takes this long there and back (s). */
const SHIFT_HOLD = 0.22;
const REACH_TIME = 0.14;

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
  /** The bones of each seat (driver, co-driver), once a figure on them is in. */
  private readonly bones: (CrewBones | undefined)[] = [];
  private angle = 0;
  private time = 0;
  private readonly motion: DriverMotion = { breath: 0, bob: 0, sway: 0 };
  private readonly body = new BodyMotion();
  /** Metres driven since the last sheet of notes, and how far the turn of one is (s; < 0 = none). */
  private driven = 0;
  private turning = -1;
  private gear?: number;
  private handbrake = false;
  /** Time since a gear change (s), which way it went (+1 up, -1 down), how far the hand is at each lever (0..1). */
  private shiftAge = Infinity;
  private shiftDir = 1;
  private onGear = 0;
  private onBrake = 0;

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
    this.bones[0]?.set(angle, this.motion);
  }

  /** The car's controls, for the hand on the middle of the car: the gear engaged and the handbrake. */
  drive(gear: number, handbrake: number): void {
    if (this.gear !== undefined && gear !== this.gear) {
      this.shiftDir = gear > this.gear ? 1 : -1;
      this.shiftAge = 0;
    }
    this.gear = gear;
    this.handbrake = handbrake > 0.3;
  }

  /**
   * Picks the level of detail for a camera `distance` m from the car and moves the figures: thrown about by the car's
   * own movement, breathing, the driver's hand to the levers, the co-driver's eyes and notes.
   */
  update(distance: number, dt = 0): void {
    if (!this.params) return;
    // A band between the two, so a camera hovering at the limit does not swap every frame.
    if (distance < NEAR) this.show(0);
    else if (distance > NEAR + 1.5) this.show(1);
    if (dt <= 0) return;
    const step = Math.min(dt, 0.1);
    this.time += step;
    const moved = this.body.update(this.group, step);
    this.driven += moved;
    if (this.turning >= 0) this.turning += step;
    if (this.turning > PAGE_TAKES) this.turning = -1;
    if (this.turning < 0 && this.driven > PAGE_EVERY) {
      this.driven = 0;
      this.turning = 0;
    }
    this.shiftAge += step;
    const toward = (now: number, on: boolean): number =>
      Math.max(0, Math.min(1, now + (on ? step : -step) / REACH_TIME));
    this.onGear = toward(this.onGear, this.shiftAge < REACH_TIME + SHIFT_HOLD);
    this.onBrake = toward(this.onBrake, this.handbrake);
    if (distance >= NEAR + 3) return;

    const t = this.time;
    const m = this.motion;
    m.pitch = this.body.pitch;
    m.roll = this.body.roll;
    m.breath = Math.sin(t * 1.45);
    m.bob = Math.sin(t * 1.45 - 0.6) * 0.6 + Math.sin(t * 3.1) * 0.2;
    m.sway = Math.sin(t * 0.62) * 0.7 + Math.sin(t * 1.73) * 0.25;
    const lever = Math.max(this.onGear, this.onBrake);
    m.lever = lever * lever * (3 - 2 * lever);
    m.brake =
      this.onBrake + this.onGear > 0
        ? this.onBrake / (this.onBrake + this.onGear)
        : 0;
    // Pushed or pulled once the hand is there: back for a gear up.
    const stroke = (this.shiftAge - REACH_TIME * 0.7) / SHIFT_HOLD;
    m.throw =
      stroke > 0 && stroke < 1
        ? Math.sin(Math.PI * stroke) * 0.035 * this.shiftDir
        : 0;
    this.bones[0]?.set(this.angle, m);
    // The co-driver reads, and looks up at the road now and then.
    const look = (t + Math.sin(t * 0.37) * 1.6) % 4.6;
    m.glance = Math.max(0, Math.min(1, Math.min(look, 1.3 - look) / 0.25));
    m.page = this.turning < 0 ? 0 : this.turning / PAGE_TAKES;
    this.bones[1]?.set(0, m);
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
            ? this.bonesFor(params, seat).bind(part.geometry, part.material)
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

  private bonesFor(params: CrewParams, seat: number): CrewBones {
    let bones = this.bones[seat];
    if (!bones) {
      bones = this.bones[seat] = new CrewBones(params, seat === 1);
      this.group.add(bones.root);
      bones.set(this.angle);
    }
    return bones;
  }

  dispose(): void {
    this.disposed = true;
    for (const b of this.bones) b?.dispose();
    this.group.removeFromParent();
    // The figures are this car's own (built for its cockpit and colours); the materials are shared.
    this.group.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }
}

/** How a head on a neck answers a throw: the spring's frequency (rad/s) and damping (of critical). */
const SPRING = 14;
const DAMPING = 0.5;

/**
 * What the car's own movement does to the people in it, from where their group is from frame to frame (so it works the
 * same driving, in a replay and in the viewer): a damped spring for the head, thrown forward by braking and landings and
 * out of a corner.
 */
class BodyMotion {
  /** Head forward (rad) and to the figure's right (rad). */
  pitch = 0;
  roll = 0;
  private dPitch = 0;
  private dRoll = 0;
  private readonly at = new Vector3();
  private readonly velocity = new Vector3();
  private readonly accel = new Vector3();
  private seen = false;

  /** Returns how far the car has moved (m). */
  update(group: Group, dt: number): number {
    const here = group.getWorldPosition(new Vector3());
    const d = here.clone().sub(this.at);
    const moved = d.length();
    // Frozen (paused) while going: hold everything as it is.
    if (this.seen && moved < 1e-6 && this.velocity.lengthSq() > 1) return 0;
    this.at.copy(here);
    // The first frame, or a jump (reset, replay scrub): nothing to feel.
    const jumped = !this.seen || moved > 2 + this.velocity.length() * dt * 2;
    this.seen = true;
    if (jumped) {
      this.velocity.set(0, 0, 0);
      this.accel.set(0, 0, 0);
      return 0;
    }
    const v = d.divideScalar(dt);
    const a = v.clone().sub(this.velocity).divideScalar(dt);
    this.velocity.copy(v);
    // In the car's frame, smoothed: frame to frame differences are rough.
    a.applyQuaternion(group.getWorldQuaternion(new Quaternion()).invert());
    a.clampLength(0, 30);
    this.accel.lerp(a, 1 - Math.exp(-dt / 0.06));
    const pitch = Math.max(
      -0.07,
      Math.min(0.2, -this.accel.z * 0.014 + Math.max(0, this.accel.y) * 0.006),
    );
    const roll = Math.max(-0.17, Math.min(0.17, this.accel.x * 0.012));
    for (let left = dt; left > 1e-6; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.dPitch +=
        (SPRING * SPRING * (pitch - this.pitch) -
          2 * DAMPING * SPRING * this.dPitch) *
        h;
      this.pitch += this.dPitch * h;
      this.dRoll +=
        (SPRING * SPRING * (roll - this.roll) -
          2 * DAMPING * SPRING * this.dRoll) *
        h;
      this.roll += this.dRoll * h;
    }
    return moved;
  }
}

/**
 * The bones of a rigged figure (assets/builders/crew.ts `driverPose` / `codriverPose`): its parts are skinned meshes on
 * them. They sit in the crew's group, so a bone's matrix is in the car's frame.
 */
class CrewBones {
  readonly root = new Group();
  private readonly bones: Bone[] = [];
  private readonly skeleton: Skeleton;
  private readonly rig: DriverRig;
  private readonly pose: Matrix4[] = [];
  private readonly bounds: Sphere;

  constructor(
    params: CrewParams,
    private readonly codriver: boolean,
  ) {
    this.root.name = codriver ? 'co-driver bones' : 'driver bones';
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
    this.rig = (codriver ? codriverRig : driverRig)(params.cockpit);
    // The figure, whatever its pose: round a point above the hips.
    this.bounds = new Sphere(
      new Vector3(0, 0.3, 0.2).applyMatrix4(this.rig.place),
      1.1,
    );
  }

  /** A skinned mesh of the figure (in its rest frame) on these bones. */
  bind(geometry: Mesh['geometry'], material: Mesh['material']): SkinnedMesh {
    const m = new SkinnedMesh(geometry, material);
    m.bind(this.skeleton, new Matrix4());
    m.boundingSphere = this.bounds.clone();
    return m;
  }

  /** The wheel turned by `angle` (rad, about the column toward the dash: + = a right turn; the driver only). */
  set(angle: number, motion?: DriverMotion): void {
    if (this.codriver) codriverPose(this.rig, this.pose, motion);
    else driverPose(this.rig, angle, this.pose, motion);
    this.bones.forEach((b, i) => {
      b.matrix.copy(this.pose[i]);
      b.matrixWorldNeedsUpdate = true;
    });
  }

  dispose(): void {
    this.skeleton.dispose();
  }
}
