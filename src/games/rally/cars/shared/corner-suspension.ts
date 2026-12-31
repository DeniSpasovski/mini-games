import {
  BufferGeometry,
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  BoxGeometry,
  SphereGeometry,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';
import type { CarPhysicsDef, SetupPreset } from '../../physics/types';
import { joinKinds, type Piece } from './join-parts';
import { buildCoilover, SUSPENSION_STYLE_COLORS } from './suspension-mesh';
import type { SuspensionStyle } from './suspension-mesh';

/**
 * How one axle is built (all in the car's root frame, hub = static wheel centre):
 *   strut     - coil-over from a top mount in the strut tower down to the hub, one lower A-arm, a tie rod
 *   wishbone  - upper + lower double wishbones, coil-over leaning from the lower arm to the body
 *   axle      - rigid axle tube between the wheels, trailing arms, upright coil-over beside the wheel
 */
export type AxleLayout = 'strut' | 'wishbone' | 'axle';

export interface CornerSuspensionDef {
  style: SuspensionStyle;
  front: AxleLayout;
  rear: AxleLayout;
  /** Top mount height above the static hub centre (m): the strut tower / shock mount. */
  topY: { front: number; rear: number };
  /** Top mount distance inboard of the hub centre (m). */
  topIn: { front: number; rear: number };
  /** Axles whose wheels are driven: a drive shaft shows from the hub inboard (not on a rigid axle). */
  driven: ('front' | 'rear')[];
  /** false = only the upright and the coil-over show: no arms, bars, crossmember or drive shaft inboard (Fiat 126p: nothing shows under the bumper). */
  inboard?: boolean;
  /** Wishbone: the coil-over's lower eye on the lower arm (default) or clamped on top of the upright, like a strut - a shallow wheel well
   * (inner wall close to the wheel) needs the upright, or the unit ends up behind the wall. */
  damperOn?: 'arm' | 'upright';
}

const Y = new Vector3(0, 1, 0);
const RODS_PER_CORNER = 9;
/** Coil-over thickness vs the setup screen's unit (a car-sized unit is stouter than a bench model). */
const GIRTH = 1.35;

const armMat = new MeshStandardMaterial({
  color: 0x2c2f33,
  roughness: 0.5,
  metalness: 0.6,
});
const chromeMat = new MeshStandardMaterial({
  color: 0xc8ccd0,
  roughness: 0.3,
  metalness: 0.9,
});

/** The copies of a few things, each kind of thing up to its own count: one draw for them all where the renderer can. */
class Copies {
  readonly meshes: InstancedMesh[];
  private joined: InstancedMesh | null;
  private used: number[];
  private total = 0;

  constructor(kinds: { pieces: Piece[]; most: number }[]) {
    this.used = kinds.map(() => 0);
    this.joined = joinKinds(
      kinds.map((k) => k.pieces),
      kinds.reduce((n, k) => n + k.most, 0),
    );
    this.byKind = this.joined
      ? []
      : kinds.map((k) =>
          k.pieces.map(([g, m]) => new InstancedMesh(g, m, k.most)),
        );
    this.meshes = this.joined ? [this.joined] : this.byKind.flat();
    for (const im of this.meshes) {
      im.castShadow = true;
      im.frustumCulled = false;
    }
  }

  private byKind: InstancedMesh[][];

  start(): void {
    this.used.fill(0);
    this.total = 0;
  }

  add(kind: number, m: Matrix4): void {
    const at = this.used[kind]++;
    if (!this.joined) {
      for (const im of this.byKind[kind]) im.setMatrixAt(at, m);
      return;
    }
    const kinds = this.joined.geometry.getAttribute('instVariant');
    if (kinds.getX(this.total) !== kind) {
      kinds.setX(this.total, kind);
      kinds.needsUpdate = true;
    }
    this.joined.setMatrixAt(this.total++, m);
  }

  end(): void {
    if (this.joined) this.joined.count = this.total;
    else
      this.byKind.forEach((set, k) => {
        for (const im of set) im.count = this.used[k];
      });
    for (const im of this.meshes) im.instanceMatrix.needsUpdate = true;
  }

  /** (the pieces' own geometries stay with who made them) */
  dispose(): void {
    for (const im of this.meshes) im.dispose();
    if (!this.joined) return;
    this.joined.geometry.dispose();
    (this.joined.material as MeshStandardMaterial).dispose();
  }
}

const ROD = 0;
const UPRIGHT = 1;
const JOINT = 2;

/**
 * Visible suspension for the four wheels of an imported car whose model has empty wheel wells: a real coil-over
 * (`buildCoilover`, the setup screen's unit, in the car's hardware style) between a fixed body point and the
 * bouncing hub, plus arms. Everything follows the wheels each frame (`sync`), like the real parts would.
 */
export class CornerSuspension {
  readonly group = new Object3D();
  /** Rods, uprights and ball joints. */
  private arms: Copies;
  /** The coil-overs, front and rear. */
  private units: Copies;
  private geoms: BufferGeometry[] = [];
  private unitLength: [number, number];
  private m = new Matrix4();
  private q = new Quaternion();
  private qd = new Quaternion();
  private scale = new Vector3();
  private dir = new Vector3();
  private mid = new Vector3();
  private lower = new Vector3();
  private upper = new Vector3();
  private top = new Vector3();
  private chassis = new Vector3();
  private tmp = new Vector3();

  constructor(
    private def: CornerSuspensionDef,
    private p: CarPhysicsDef,
    preset: SetupPreset,
  ) {
    const rod = new CylinderGeometry(1, 1, 1, 6, 1);
    const knuckle = new BoxGeometry(0.045, p.wheelRadius * 0.8, 0.085);
    knuckle.translate(-p.wheelWidth / 2 + 0.015, 0, 0);
    this.geoms.push(rod, knuckle);
    const colors = SUSPENSION_STYLE_COLORS[def.style];
    const unit = (axle: 'front' | 'rear') => {
      const u = buildCoilover(def.style, preset, axle);
      this.geoms.push(u.body, u.chrome, u.spring);
      const body = new MeshStandardMaterial({
        color: colors.body,
        roughness: 0.4,
        metalness: 0.7,
      });
      const spring = new MeshStandardMaterial({
        color: 0xe0a020,
        roughness: 0.45,
        metalness: 0.5,
      });
      const pieces: Piece[] = [
        [u.body, body],
        [u.chrome, chromeMat],
        [u.spring, spring],
      ];
      return { length: u.length, pieces, most: 2 };
    };
    const f = unit('front');
    const r = unit('rear');
    this.unitLength = [f.length, r.length];
    this.units = new Copies([f, r]);
    const ball = new SphereGeometry(1, 8, 6);
    this.geoms.push(ball);
    this.arms = new Copies([
      { pieces: [[rod, armMat]], most: 4 * RODS_PER_CORNER + 12 },
      { pieces: [[knuckle, armMat]], most: 4 },
      { pieces: [[ball, chromeMat]], most: 48 },
    ]);
    this.group.add(...this.units.meshes, ...this.arms.meshes);
  }

  private rod(a: Vector3, b: Vector3, r: number): void {
    const len = a.distanceTo(b) || 1e-4;
    this.dir.copy(b).sub(a).divideScalar(len);
    this.q.setFromUnitVectors(Y, this.dir);
    this.m.compose(
      this.mid.copy(a).add(b).multiplyScalar(0.5),
      this.q,
      this.scale.set(r, len, r),
    );
    this.arms.add(ROD, this.m);
  }

  /** Ball joint / bushing / strut-top dome: a small sphere. */
  private joint(at: Vector3, r: number): void {
    this.m.compose(at, this.q.identity(), this.scale.set(r, r, r));
    this.arms.add(JOINT, this.m);
  }

  /** One coil-over from `low` (hub / arm) to `top` (body); the spring squashes and stretches with the travel. */
  private damper(idx: number, low: Vector3, top: Vector3, rear: boolean): void {
    const len = low.distanceTo(top) || 1e-4;
    this.dir.copy(top).sub(low).divideScalar(len);
    this.q.setFromUnitVectors(Y, this.dir);
    // Reservoir to the car's outside whatever the lean: spin about the unit axis (left / right).
    this.qd.setFromAxisAngle(Y, idx % 2 === 0 ? 0 : Math.PI);
    this.q.multiply(this.qd);
    this.m.compose(
      low,
      this.q,
      this.scale.set(GIRTH, len / this.unitLength[rear ? 1 : 0], GIRTH),
    );
    this.units.add(rear ? 1 : 0, this.m);
  }

  /** Move everything to the current hub positions (root frame) and wheel orientations. */
  sync(hub: Vector3[], hubQuat: Quaternion[]): void {
    this.arms.start();
    this.units.start();
    const p = this.p;
    const restY = p.wheelRadius - p.comHeight;
    const { topY, topIn } = this.def;
    const inner = -p.wheelWidth / 2 + 0.015;
    const { lower, upper, top, chassis, tmp } = this;
    for (let i = 0; i < 4; i++) {
      const isRear = i >= 2;
      const layout = isRear ? this.def.rear : this.def.front;
      const axle = isRear ? 'rear' : 'front';
      const sgn = i % 2 === 0 ? 1 : -1; // +x = left
      const h = hub[i];
      const q = hubQuat[i];
      const axleX = (isRear ? p.rear.track : p.front.track) / 2;
      this.m.compose(h, q, this.one);
      this.arms.add(UPRIGHT, this.m);
      lower
        .set(inner, -p.wheelRadius * 0.36, 0)
        .applyQuaternion(q)
        .add(h);
      upper
        .set(inner, p.wheelRadius * 0.36, 0)
        .applyQuaternion(q)
        .add(h);
      top.set(sgn * (axleX - topIn[axle]), restY + topY[axle], h.z);
      const cx = sgn * axleX * 0.38;
      if (
        this.def.inboard !== false &&
        this.def.driven.includes(axle) &&
        layout !== 'axle'
      ) {
        tmp.set(inner, 0, 0).applyQuaternion(q).add(h);
        this.rod(tmp, chassis.set(cx * 0.3, restY + 0.02, h.z + 0.04), 0.024);
      }
      if (layout === 'strut') {
        this.damper(i, upper, top, isRear);
        for (const dz of [0.22, -0.22]) {
          this.rod(lower, chassis.set(cx, restY - 0.11, h.z + dz), 0.02);
          this.joint(chassis, 0.03); // rubber bushing
        }
        this.joint(lower, 0.032); // ball joint
        this.joint(top, 0.055); // strut top mount
        tmp.set(inner, 0, -0.12).applyQuaternion(q).add(h);
        this.rod(tmp, chassis.set(cx, restY + 0.02, h.z - 0.2), 0.014);
        this.swayBar(i, h.z, cx, restY);
      } else if (layout === 'wishbone') {
        if (this.def.inboard === false) {
          this.joint(lower, 0.032);
          this.joint(upper, 0.028);
          chassis.set(cx, restY - 0.1, h.z);
          this.damper(i, this.damperLow(lower, upper, chassis), top, isRear);
          continue;
        }
        for (const dz of [0.2, -0.2]) {
          this.rod(lower, chassis.set(cx, restY - 0.1, h.z + dz), 0.02);
          this.joint(chassis, 0.03);
        }
        for (const dz of [0.16, -0.16]) {
          this.rod(upper, chassis.set(cx, restY + 0.2, h.z + dz), 0.016);
          this.joint(chassis, 0.026);
        }
        this.joint(lower, 0.032);
        this.joint(upper, 0.028);
        this.swayBar(i, h.z, cx, restY);
        chassis.set(cx, restY - 0.1, h.z);
        this.damper(i, this.damperLow(lower, upper, chassis), top, isRear);
      } else {
        // Rigid axle: trailing arm forward to the floor, upper link, coil-over beside the wheel.
        lower
          .set(inner * 0.4, -p.wheelRadius * 0.05, 0)
          .applyQuaternion(q)
          .add(h);
        this.rod(lower, chassis.set(cx, restY + 0.04, h.z + 0.7), 0.02);
        upper
          .set(inner, p.wheelRadius * 0.12, 0)
          .applyQuaternion(q)
          .add(h);
        this.rod(
          upper,
          chassis.set(sgn * axleX * 0.7, restY + 0.12, h.z + 0.5),
          0.012,
        );
        this.damper(i, lower, top, isRear);
      }
    }
    if (this.def.rear === 'axle') this.rod(hub[2], hub[3], 0.04);
    this.arms.end();
    this.units.end();
  }

  /** Lower end of a wishbone corner's coil-over: on the lower arm, or on top of the upright. */
  private damperLow(lower: Vector3, upper: Vector3, chassis: Vector3): Vector3 {
    if (this.def.damperOn === 'upright') return this.tmp.copy(upper);
    return this.tmp.copy(lower).lerp(chassis, 0.35);
  }

  private one = new Vector3(1, 1, 1);
  private bar = new Vector3();

  /**
   * Axle crossmember (subframe tube, drawn once per axle) and anti-roll bar with a drop link to this wheel's lower
   * arm. The bar sits at fixed body points; only the link follows the wheel.
   */
  private swayBar(i: number, z: number, cx: number, restY: number): void {
    const { bar, chassis, lower } = this;
    bar.set(cx * 1.1, restY - 0.04, z + 0.36);
    if (i % 2 === 1) {
      chassis.set(-cx * 1.1, restY - 0.04, z + 0.36);
      this.rod(bar, chassis, 0.011); // the bar itself
      this.joint(bar, 0.018);
      this.joint(chassis, 0.018);
      bar.set(cx, restY - 0.11, z + 0.22);
      chassis.set(-cx, restY - 0.11, z + 0.22);
      this.rod(bar, chassis, 0.032); // crossmember
      bar.set(cx, restY - 0.11, z - 0.22);
      chassis.set(-cx, restY - 0.11, z - 0.22);
      this.rod(bar, chassis, 0.032);
    }
    bar.set(cx * 1.1, restY - 0.04, z + 0.36);
    this.rod(bar, chassis.copy(lower).setZ(z + 0.3), 0.008); // drop link
  }

  dispose(): void {
    for (const g of this.geoms) g.dispose();
    this.arms.dispose();
    this.units.dispose();
  }
}
