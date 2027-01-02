import { Quaternion, Vector3 } from 'three';
import {
  brakeKit,
  brakeStartTemp,
  brakeTorque,
  brakeThermal,
  padFactor,
  stepBrakeTemp,
  type BrakeDef,
  type BrakeHeatInput,
  type BrakeThermal,
} from './brakes';
import { Drivetrain } from './drivetrain';
import { SURFACES, type SurfaceDef, type SurfaceId } from './surfaces';
import { computeTire, type TireInput, type TireOutput } from './tire';
import {
  airAtRise,
  startTemp,
  stepTemp,
  tempGrip,
  type Climate,
  type TyreHeatInput,
} from './tyre-temp';
import { axleRadius, carSurfaces, drivenRadius, WET } from './car-tyres';
import { staticComHeight } from './car-setup';
import { autoHull } from './hull';
import { TYRES, type TyreId } from './tyres';
import { PAVED_PUDDLE_DEPTH, PUDDLE_DEPTH, puddleDepth } from '../puddles';
import type {
  AxleDef,
  CarPhysicsDef,
  GroundProvider,
  GroundSample,
  StaticCollider,
  VehicleControls,
  WheelId,
} from './types';

/**
 * Raycast-suspension rigid-body car.
 *
 * Per fixed step (default 240 Hz, see PHYSICS_HZ):
 *   1. each wheel raycasts the ground along the body's down axis
 *   2. spring + damper + anti-roll bar -> suspension force (= tyre load)
 *   3. drivetrain -> drive torque, brakes, wheel spin integrated semi-implicitly
 *   4. combined-slip tyre model -> longitudinal + lateral force at contact
 *   5. gravity, aero, then rigid body integration
 *   6. hull spheres vs ground / static colliders (impulses + position fix)
 *
 * Tuning guide: PHYSICS.md in this game folder.
 */
export { autoHull };

export const PHYSICS_HZ = 240;
const GRAVITY = 9.81;
const AIR_DENSITY = 1.2;
const WATER_DENSITY = 1000;
/** Drag coefficients wading through water: tyre (cylinder side-on) and body (bluff box). */
const WHEEL_WATER_CD = 1.0;
/** The same for a rolling tyre pushing a puddle aside (measured on aircraft and car tyres: ~0.7). */
const PUDDLE_CD = 0.7;
/** Speed (m/s) a Mixed tread starts to aquaplane in a full puddle: ~90 km/h. */
const AQUAPLANE_SPEED = 25;
/** Share of the grip a Mixed tread loses on the muddy bottom of a full puddle on ground that goes soft (`WET` `soft`). */
const PUDDLE_MUD = 0.2;
/** Water (m) that drains into the ground's own roughness under a tyre: asphalt, gravel and dirt. */
const DRAIN_HARD = 0.003;
const DRAIN_LOOSE = 0.01;
/** Surfaces puddles stand on: the road (grass soaks it up; mud and snow are their own). */
const PUDDLE_SURFACES: ReadonlySet<SurfaceId> = new Set<SurfaceId>([
  'tarmac',
  'tarmac_gravel',
  'asphalt_city',
  'concrete',
  'paint',
  'gravel',
  'gravel_loose',
  'dirt',
]);
/** Deepest puddle (m) a surface holds: soft ground has holes, paving shallow dips. */
const deepestPuddle = (id: SurfaceId): number =>
  WET[id].soft ? PUDDLE_DEPTH : PAVED_PUDDLE_DEPTH;
const BODY_WATER_CD = 1.05;
/** Traction control stability term: combined slip (1 = peak) above which a driven wheel trims throttle. */
const TC_REAR_SLIP = 1.15;
const TC_FRONT_SLIP = 2.0;
/**
 * ABS: release a wheel's foot brake past this multiple of the surface's peak slip ratio and `ABS_SLIDE` m/s of
 * sliding (slip ratios blow up near rest), above `ABS_MIN_SPEED` m/s (~11 km/h, like real systems).
 */
const ABS_SLIP = 1.3;
const ABS_SLIDE = 1;
const ABS_MIN_SPEED = 3;
/** Share of the pad friction lost while the brakes are wet (water at the wheels). */
const WET_PADS = 0.3;
/** Progressive bump stop length (fraction of the suspension travel). */
const STOP_ZONE = 0.35;

export interface WheelState {
  id: WheelId;
  axle: AxleDef;
  isFront: boolean;
  isLeft: boolean;
  driven: boolean;
  /** Suspension top mount in body frame (wheel centre at full bump). */
  mount: Vector3;
  radius: number;
  nominalLoad: number;
  // --- dynamic -------------------------------------------------------------
  steerAngle: number;
  /** Distance mount -> wheel centre along body down (0 = full bump, travel = full droop). */
  ext: number;
  compression: number;
  prevCompression: number;
  /** Penetration past full bump (m), pushed back by a stiff bump stop. */
  bumpStop: number;
  omega: number;
  /** Accumulated spin angle for rendering. */
  spin: number;
  contact: boolean;
  load: number;
  slipRatio: number;
  slipAngle: number;
  /** Normalised combined slip (>1 sliding). */
  slip: number;
  fx: number;
  fy: number;
  /** Contact patch speed (m/s), used for effects. */
  contactSpeed: number;
  /** Speed at which the tyre is sliding over the ground (m/s). */
  slideSpeed: number;
  /** ABS share of the foot brake on this wheel (1 = full pressure). */
  absFactor: number;
  surface: SurfaceDef;
  /** Puddle water under the tyre (m, puddles.ts; 0 = none): drag, and hydroplaning at speed. */
  puddle: number;
  /** How dry the road is here on a wet day, 0..1: under a roof, on the cars' drying line (`GroundProvider.roofed`). */
  roofed: number;
  /** Grip on a road half in the dry against its `surface` (1 = all of it wet or all dry). */
  roofGrip: number;
  /**
   * Tyre temperatures (°C): tread surface (fast), core (slow, the HUD's fill) and the blend grip follows (`gripTemp`),
   * and the grip factor it gives on the current surface (1 without a climate).
   */
  surfaceTemp: number;
  coreTemp: number;
  temp: number;
  tempGrip: number;
  /** The fitted brake (`setTyre` picks the kit), its torque at full pad friction (N m) and its thermal numbers. */
  brake: BrakeDef;
  brakeFull: number;
  brakeHeat: BrakeThermal;
  /** Disc / drum temperature (°C) and the share of full torque the pads give at it (1 without a climate). */
  brakeTemp: number;
  brakeFactor: number;
  /** Power the brake took in the last step (W): the heat in. */
  brakePower: number;
  contactPoint: Vector3;
  contactNormal: Vector3;
  driveTorque: number;
}

export interface VehicleSnapshot {
  position: Vector3;
  quaternion: Quaternion;
}

const _v1 = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();
const _v4 = new Vector3();
const _q = new Quaternion();
// waterPass temporaries (applyForce uses _v4).
const _w1 = new Vector3();
const _w2 = new Vector3();
const _w3 = new Vector3();
const _w4 = new Vector3();

export class Vehicle {
  readonly def: CarPhysicsDef;
  readonly mass: number;
  /** Body-frame principal inertia. */
  readonly inertia = new Vector3();
  readonly invInertia = new Vector3();
  readonly wheels: WheelState[];
  readonly hull: [number, number, number, number][];
  readonly drivetrain: Drivetrain;

  // Rigid body state (world).
  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  readonly velocity = new Vector3();
  readonly angularVelocity = new Vector3();
  /** State before the last step, for render interpolation. */
  readonly prev: VehicleSnapshot = {
    position: new Vector3(),
    quaternion: new Quaternion(),
  };

  controls: VehicleControls = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
  /** Hold the car with full brakes on all wheels (start line), bypassing pedals. */
  parked = false;
  /**
   * Auto handbrake / hill hold: when (nearly) stopped with no pedal pressed the
   * car is held so it never rolls back; throttle (or brake = reverse) releases it.
   */
  autoHold = true;
  /** True while auto-hold is holding the car. */
  holding = true;
  /** Arcade helper: holding brake at standstill engages reverse. */
  autoReverse = true;
  /** Driver aid: trims throttle on wheelspin and when driven tyres exceed peak combined slip (T in game). */
  tractionControl = true;
  /** Current traction-control throttle multiplier (1 = not intervening). */
  tcFactor = 1;
  /** Driver aid: anti-lock brakes - eases a wheel's foot brake off while it locks (B in game; `def.noAbs` = not fitted). */
  abs = true;

  // Derived each step (world-space basis).
  readonly right = new Vector3();
  readonly up = new Vector3();
  readonly forward = new Vector3();
  /** Last body contact impulse magnitude (for crash sounds / camera shake). */
  impact = 0;
  /** Seconds since any wheel touched the ground. */
  airTime = 0;
  /** Deepest water around the car (m above the lowest wheel / underside), 0 when dry. */
  waterDepth = 0;
  /** Engine power left with water at the air intake (1 = dry intake). */
  engineWater = 1;

  /** Ground wetness 0..1 (`setWet`). */
  wet = 0;
  /** Fitted tyre (see tyres.ts); null = raw ground surfaces (tests, viewers). Set via `setTyre`. */
  tyre: TyreId | null = null;
  /** Effective surfaces per axle [front, rear] for the fitted tyre (the same table when both axles run one size). */
  private tyreSurfaces:
    [Record<SurfaceId, SurfaceDef>, Record<SurfaceId, SurfaceDef>] | null =
    null;
  /** The same on dry ground, for the road under a roof on a wet day (`roofUnder`). */
  private drySurfaces: typeof this.tyreSurfaces = null;
  /** Rolling radius the gearbox sees (driven axle, fitted tyre): ground speed -> wheel speed for the drivetrain. */
  private drivenR = 0;
  /** Air + sun at the car's height: tyre temperatures run only with a climate AND a tyre (`setClimate`). */
  climate: Climate | null = null;
  /** The climate's air at `climateRef` (m, world y), or null for the same air at any height. */
  private climateAir = 0;
  private climateRef: number | null = null;
  private heatIn: TyreHeatInput = {
    surfaceTemp: 0,
    coreTemp: 0,
    surfaceShare: 0.4,
    contact: false,
    force: 0,
    slideSpeed: 0,
    speed: 0,
    load: 0,
    nominalLoad: 1,
    surface: SURFACES.gravel,
    water: 0,
  };

  private ground: GroundProvider;
  /**
   * Loose sand on the pavement (a burst sand drum's spill, world/breakables.ts): true where the point (x, z) lies in a
   * heap. A wheel on one grips as on loose gravel, on any harder surface. Unset: none (tests, viewers, replays).
   */
  sandAt?: (x: number, z: number) => boolean;
  private sample: GroundSample = {
    height: 0,
    normal: new Vector3(0, 1, 0),
    surface: SURFACES.gravel,
  };
  private tireIn: TireInput = {
    omega: 0,
    radius: 0,
    vx: 0,
    vy: 0,
    load: 0,
    nominalLoad: 1,
    grip: 1,
    surface: SURFACES.gravel,
  };
  private tireOut: TireOutput = {
    fx: 0,
    fy: 0,
    slipRatio: 0,
    slipAngle: 0,
    slip: 0,
  };
  private brakeIn: BrakeHeatInput = { temp: 0, power: 0, speed: 0, water: 0 };
  private force = new Vector3();
  private torque = new Vector3();
  private colliders: StaticCollider[] = [];
  private reverseTimer = 0;

  constructor(def: CarPhysicsDef, ground: GroundProvider) {
    this.def = def;
    this.ground = ground;
    this.mass = def.mass;
    const { length: l, width: w, height: h, inertiaScale: s } = def;
    const m = def.mass / 12;
    this.inertia.set(
      m * (h * h + l * l) * s,
      m * (w * w + l * l) * s,
      m * (w * w + h * h) * s,
    );
    this.invInertia.set(
      1 / this.inertia.x,
      1 / this.inertia.y,
      1 / this.inertia.z,
    );
    this.drivetrain = new Drivetrain(def);
    this.wheels = this.buildWheels();
    this.drivenR = drivenRadius(def, null);
    this.hull = def.hull ?? autoHull(def);
  }

  /**
   * Fit a tyre compound: wheels then grip on this car's effective surfaces for it (compound x the car's tyre size x
   * its current set-up, `def.setup` - build the Vehicle from `applySetup(def, id)` to change the suspension).
   */
  setTyre(tyre: TyreId | null): void {
    this.tyre = tyre;
    this.tyreSurfaces = tyre
      ? [
          carSurfaces(this.def, tyre, 'front', this.wet),
          carSurfaces(this.def, tyre, 'rear', this.wet),
        ]
      : null;
    this.drySurfaces =
      tyre && this.wet > 0
        ? [
            carSurfaces(this.def, tyre, 'front'),
            carSurfaces(this.def, tyre, 'rear'),
          ]
        : null;
    // Each size rolls on its own radius: the hubs stay put in the body, so a taller tyre lifts its end of the car.
    for (const w of this.wheels)
      w.radius = axleRadius(this.def, tyre, w.isFront ? 'front' : 'rear');
    this.drivenR = drivenRadius(this.def, tyre);
    // The 15 in gravel wheels carry the smaller brake kit.
    const kit = brakeKit(this.def.brakes, this.def.gravelBrakes, tyre);
    for (const w of this.wheels)
      Object.assign(w, brakeFields(kit[w.isFront ? 'front' : 'rear']));
  }

  /**
   * How wet the ground is, 0..1 (weather.ts `wet`): less grip on the fitted tyre's tables (physics/car-tyres.ts `WET`)
   * and a water film that cools the tyres. Set before or after `setTyre`.
   */
  setWet(wet: number): void {
    this.wet = Math.min(1, Math.max(0, wet));
    if (this.tyre) this.setTyre(this.tyre);
  }

  /**
   * Stage climate for tyre temperatures (physics/tyre-temp.ts); null = none (every tyre at full grip). `c` holds at
   * world height `refHeight` (a stage's table is for its start); the air then falls with the car's height
   * (`AIR_LAPSE`), the sun gap stays. No `refHeight` = the same climate everywhere. Also sets the start temperature
   * (`resetTyreTemps`).
   */
  setClimate(c: Climate | null, refHeight?: number): void {
    this.climate = c && { ...c };
    this.climateAir = c ? c.air : 0;
    this.climateRef = refHeight ?? null;
    this.resetTyreTemps();
  }

  /** The air at the car's height (a no-op without a reference height). */
  private climatePass(): void {
    if (this.climate && this.climateRef !== null)
      this.climate.air = airAtRise(
        this.climateAir,
        this.position.y - this.climateRef,
      );
  }

  /** Tyres and brakes back to the start temperature (stage start / restart; reset-to-road keeps them). */
  resetTyreTemps(): void {
    this.climatePass();
    const t = this.climate ? startTemp(this.climate) : 20;
    for (const w of this.wheels) {
      w.surfaceTemp = w.coreTemp = w.temp = t;
      w.brakeTemp = this.climate ? brakeStartTemp(this.climate) : 20;
      w.brakeFactor = this.climate ? padFactor(w.brakeTemp, w.brake) : 1;
      w.tempGrip = this.tempGripOf(w, w.surface);
    }
  }

  private tempGripOf(w: WheelState, s: SurfaceDef): number {
    return this.climate && this.tyre
      ? tempGrip(w.temp, TYRES[this.tyre].temp, s.loose)
      : 1;
  }

  /**
   * How far a tyre rides up on a puddle, 0 (on the ground) .. 1 (afloat). It starts at a speed its tread sets
   * (`AQUAPLANE_SPEED`; a slick sooner, a cut wet tyre later) once the water stands over the ground's own roughness, where
   * it drains away: a deep puddle floats the tyre on gravel too, a shallow one only on asphalt and later.
   */
  private planing(w: WheelState, speed: number): number {
    const drain = WET[w.surface.id].soft ? DRAIN_LOOSE : DRAIN_HARD;
    if (!(w.puddle > drain)) return 0;
    const full = 0.7 * deepestPuddle(w.surface.id);
    const film = Math.min(1, (w.puddle - drain) / (full - drain));
    const onset =
      AQUAPLANE_SPEED / Math.sqrt(this.tyre ? TYRES[this.tyre].wetLoss : 1);
    return film * smooth01((speed - onset * (1.25 - 0.25 * film)) / 12);
  }

  /**
   * Grip left on a puddle (1 = none): down to a quarter afloat (`planing`). On ground that goes soft the muddy bottom has
   * less at any speed (`PUDDLE_MUD`).
   */
  private puddleGrip(w: WheelState, speed: number): number {
    if (w.puddle <= 0) return 1;
    const grip = 1 - 0.75 * this.planing(w, speed);
    if (!WET[w.surface.id].soft) return grip;
    const film = Math.min(1, w.puddle / (0.7 * PUDDLE_DEPTH));
    return (
      grip *
      (1 - PUDDLE_MUD * film * (this.tyre ? TYRES[this.tyre].mudLoss : 1))
    );
  }

  /** Average temperature grip factor of the four tyres on a surface (the autopilot plans with it). */
  tempGripFor(id: SurfaceId): number {
    if (!this.climate || !this.tyre) return 1;
    const s = SURFACES[id];
    let f = 0;
    for (const w of this.wheels) f += this.tempGripOf(w, s) / 4;
    return f;
  }

  /** The surface as the wheels see it (fitted tyre + set-up applied; raw without a tyre) - the lower-grip axle's. */
  surfaceFor(id: SurfaceId): SurfaceDef {
    if (!this.tyreSurfaces) return SURFACES[id];
    const [f, r] = this.tyreSurfaces;
    return r[id].mu < f[id].mu ? r[id] : f[id];
  }

  private buildWheels(): WheelState[] {
    const d = this.def;
    const wheelbase = d.front.z - d.rear.z;
    // The set-up's ride height lifts the body (and its hull) over the wheels: the wheels hang that much lower. The hubs
    // sit at the reference `wheelRadius` (the model's hubs); a taller tyre than that lifts its end of the car.
    const restY = d.wheelRadius - staticComHeight(d);
    const mk = (
      id: WheelId,
      axle: AxleDef,
      isFront: boolean,
      isLeft: boolean,
    ): WheelState => {
      // Static corner load from the weight distribution.
      const otherZ = isFront ? d.rear.z : d.front.z;
      const nominalLoad = (d.mass * GRAVITY * Math.abs(otherZ)) / wheelbase / 2;
      const staticComp = Math.min(axle.travel * 0.9, nominalLoad / axle.spring);
      const mountY = restY + (axle.travel - staticComp);
      const split = d.drivetrain.frontSplit;
      return {
        id,
        axle,
        isFront,
        isLeft,
        driven: isFront ? split > 0 : split < 1,
        mount: new Vector3(
          ((isLeft ? 1 : -1) * axle.track) / 2,
          mountY,
          axle.z,
        ),
        radius: axleRadius(d, this.tyre, isFront ? 'front' : 'rear'),
        nominalLoad,
        steerAngle: 0,
        ext: axle.travel - staticComp,
        compression: staticComp,
        prevCompression: staticComp,
        bumpStop: 0,
        omega: 0,
        spin: 0,
        contact: false,
        load: 0,
        slipRatio: 0,
        slipAngle: 0,
        slip: 0,
        fx: 0,
        fy: 0,
        contactSpeed: 0,
        slideSpeed: 0,
        absFactor: 1,
        surface: SURFACES.gravel,
        surfaceTemp: 20,
        coreTemp: 20,
        temp: 20,
        tempGrip: 1,
        puddle: 0,
        roofed: 0,
        roofGrip: 1,
        ...brakeFields(
          brakeKit(d.brakes, d.gravelBrakes, this.tyre)[
            isFront ? 'front' : 'rear'
          ],
        ),
        brakeTemp: 20,
        brakeFactor: 1,
        brakePower: 0,
        contactPoint: new Vector3(),
        contactNormal: new Vector3(0, 1, 0),
        driveTorque: 0,
      };
    };
    return [
      mk('FL', d.front, true, true),
      mk('FR', d.front, true, false),
      mk('RL', d.rear, false, true),
      mk('RR', d.rear, false, false),
    ];
  }

  /** Forward speed (m/s, negative when reversing). */
  get speed(): number {
    return this.velocity.dot(this.forward);
  }

  /**
   * Direction the front axle is travelling relative to the car's nose (rad, + = left, same sense as a wheel's
   * `steerAngle`): steering the fronts to it leaves them with no slip angle. 0 when barely moving. Read-only (input).
   */
  frontTravel(): number {
    let x = 0;
    let z = 0;
    for (const w of this.wheels) {
      if (!w.isFront) continue;
      const r = _v1.copy(w.mount).applyQuaternion(this.quaternion);
      const vp = _v2.crossVectors(this.angularVelocity, r).add(this.velocity);
      x += vp.dot(this.right);
      z += vp.dot(this.forward);
    }
    return Math.hypot(x, z) < 1 ? 0 : Math.atan2(x, Math.abs(z));
  }

  /** Front tyres' peak slip angle (rad) on the surface under them (tyre and set-up included). */
  frontPeakAngle(): number {
    let a = 0;
    let n = 0;
    for (const w of this.wheels)
      if (w.isFront) {
        a += w.surface.peakAngle;
        n++;
      }
    return ((a / Math.max(1, n)) * Math.PI) / 180;
  }

  /** Place the car at rest at `position` (ground level under the car), facing `heading` (rad, 0 = +Z). */
  reset(groundPosition: Vector3, heading: number): void {
    this.position.copy(groundPosition);
    this.position.y += staticComHeight(this.def) + 0.05;
    this.quaternion.setFromAxisAngle(_v1.set(0, 1, 0), heading);
    this.velocity.set(0, 0, 0);
    this.angularVelocity.set(0, 0, 0);
    for (const w of this.wheels) {
      w.omega = 0;
      w.ext = w.axle.travel - w.nominalLoad / w.axle.spring;
      w.compression = w.prevCompression = w.axle.travel - w.ext;
    }
    this.drivetrain.setGear(1);
    this.drivetrain.shiftTimer = 0;
    this.drivetrain.start();
    this.holding = this.autoHold;
    this.prev.position.copy(this.position);
    this.prev.quaternion.copy(this.quaternion);
    this.updateBasis();
  }

  private updateBasis(): void {
    this.right.set(1, 0, 0).applyQuaternion(this.quaternion); // NOTE: +X is the car's LEFT
    this.up.set(0, 1, 0).applyQuaternion(this.quaternion);
    this.forward.set(0, 0, 1).applyQuaternion(this.quaternion);
  }

  step(dt: number): void {
    this.prev.position.copy(this.position);
    this.prev.quaternion.copy(this.quaternion);
    this.updateBasis();
    this.force.set(0, -GRAVITY * this.mass, 0);
    this.torque.set(0, 0, 0);

    this.updateHold();
    const pedals =
      this.parked || this.holding
        ? { throttle: this.controls.throttle, brake: 2 }
        : this.resolvePedals(dt);
    const brake = pedals.brake;
    const throttle =
      pedals.throttle * this.tractionAssist(dt) * this.engineWater;
    const d = this.def;
    const steerAngle = -this.controls.steer * d.maxSteerDeg * (Math.PI / 180);

    this.suspensionPass(dt);

    // --- drivetrain ------------------------------------------------------------
    const handbrake = this.controls.handbrake;
    let drivenOmega = 0;
    let drivenWeight = 0;
    for (const w of this.wheels) {
      if (!w.driven) continue;
      const share = w.isFront
        ? d.drivetrain.frontSplit
        : 1 - d.drivetrain.frontSplit;
      drivenOmega += w.omega * share;
      drivenWeight += share;
    }
    drivenOmega /= drivenWeight || 1;
    // Pulling the handbrake declutches the rear axle (rally hydraulic handbrake).
    const handbrakeOn = handbrake > 0.1;
    const rwd = d.drivetrain.frontSplit === 0;
    if (d.engine.electric) this.drivetrain.recovery = this.recoveryAssist(dt);
    this.drivetrain.update(
      dt,
      throttle,
      drivenOmega,
      this.speed / this.drivenR,
      handbrakeOn && rwd,
    );
    this.distributeTorque(handbrakeOn);
    const coupled = this.wheels.filter(
      (w) => w.driven && !(handbrakeOn && !w.isFront),
    );
    const reflected = coupled.length
      ? this.drivetrain.reflectedInertia() / coupled.length
      : 0;

    // --- wheels: tyre forces + spin ---------------------------------------------
    let anyContact = false;
    for (const w of this.wheels) {
      w.steerAngle = steerAngle * w.axle.steer;
      const inertia = d.wheelInertia + (coupled.includes(w) ? reflected : 0);
      const brakeT =
        brake * w.brakeFull * w.brakeFactor * this.absPass(w, brake, dt) +
        handbrake * w.axle.handbrakeTorque;
      if (w.contact) anyContact = true;
      this.wheelPass(w, dt, inertia, brakeT);
    }
    this.airTime = anyContact ? 0 : this.airTime + dt;

    this.waterPass();
    this.climatePass();
    this.tyreTempPass(dt);
    this.brakeTempPass(dt);

    // --- aero ---------------------------------------------------------------------
    const v2 = this.velocity.lengthSq();
    if (v2 > 0.01) {
      const v = Math.sqrt(v2);
      this.force.addScaledVector(
        this.velocity,
        -0.5 * AIR_DENSITY * d.dragArea * v,
      );
      this.force.addScaledVector(
        this.up,
        -0.5 * AIR_DENSITY * d.downforceArea * v2,
      );
    }

    // --- integrate ----------------------------------------------------------------
    this.velocity.addScaledVector(this.force, dt / this.mass);
    // Angular: Euler's equations in body frame.
    const qInv = _q.copy(this.quaternion).invert();
    const wb = _v1.copy(this.angularVelocity).applyQuaternion(qInv);
    const tb = _v2.copy(this.torque).applyQuaternion(qInv);
    const I = this.inertia;
    const Iw = _v3.set(I.x * wb.x, I.y * wb.y, I.z * wb.z);
    const gyro = _v4.crossVectors(wb, Iw);
    tb.sub(gyro);
    wb.x += tb.x * this.invInertia.x * dt;
    wb.y += tb.y * this.invInertia.y * dt;
    wb.z += tb.z * this.invInertia.z * dt;
    this.angularVelocity.copy(wb.applyQuaternion(this.quaternion));

    // Static friction while held: the slip-based tyre model is viscous at
    // ~0 m/s and would let a braked car creep down hills.
    if (
      (this.parked || this.holding) &&
      anyContact &&
      this.velocity.lengthSq() < 0.25
    ) {
      const vn = this.velocity.dot(this.up);
      this.velocity.multiplyScalar(0.1).addScaledVector(this.up, vn * 0.9);
      this.angularVelocity.multiplyScalar(0.5);
    }

    this.resolveContacts();

    this.position.addScaledVector(this.velocity, dt);
    const w = this.angularVelocity;
    const q = this.quaternion;
    const hdt = 0.5 * dt;
    _q.set(w.x * hdt, w.y * hdt, w.z * hdt, 0).multiply(q);
    q.set(q.x + _q.x, q.y + _q.y, q.z + _q.z, q.w + _q.w).normalize();
  }

  private updateHold(): void {
    if (!this.autoHold) {
      this.holding = false;
      return;
    }
    const c = this.controls;
    if (c.throttle > 0.05 || c.brake > 0.05) this.holding = false;
    else if (this.velocity.lengthSq() < 0.25 && !this.parked)
      this.holding = true;
  }

  private tractionAssist(dt: number): number {
    if (!this.tractionControl || this.def.noTractionControl)
      return (this.tcFactor = 1);
    let excess = 0;
    for (const w of this.wheels) {
      if (!w.driven || !w.contact) continue;
      excess = Math.max(
        excess,
        Math.abs(w.slipRatio) / (w.surface.peakSlip * 1.2) - 1,
      );
      // Stability: also back off when cornering + traction exceed peak combined grip
      // (stops power-oversteer spins when the throttle is held flat mid-corner). Driven FRONT tyres get a much
      // higher threshold: past their peak they are understeering (too much lock), and cutting power there only bogged
      // the AWD / FWD cars down mid-corner; it still catches them at high speed on loose ground.
      if (this.speed > 5)
        excess = Math.max(
          excess,
          (w.slip - (w.isFront ? TC_FRONT_SLIP : TC_REAR_SLIP)) * 0.9,
        );
    }
    const target = excess > 0 ? Math.max(0.25, 1 - excess * 1.2) : 1;
    this.tcFactor += (target - this.tcFactor) * Math.min(1, dt * 15);
    return this.tcFactor;
  }

  /**
   * Share of an electric car's energy recovery the tyres can take: it backs off as a driven wheel nears its peak slip
   * ratio or leaves the ground. Part of the motor control, so always on: ABS only eases the foot brake, and recovery
   * alone locks the rear wheels on gravel.
   */
  private recoveryAssist(dt: number): number {
    let grip = 1;
    for (const w of this.wheels) {
      if (!w.driven) continue;
      if (!w.contact) grip = 0;
      else if (Math.abs(this.speed) > ABS_MIN_SPEED) {
        const drag = -w.slipRatio * Math.sign(this.speed);
        grip = Math.min(grip, 2 - (2 * drag) / w.surface.peakSlip);
      }
    }
    grip = Math.max(0, grip);
    const now = this.drivetrain.recovery;
    return grip < now ? grip : Math.min(grip, now + 6 * dt);
  }

  /**
   * ABS on one wheel (foot brake only, so the handbrake still locks the rear): while the wheel is past its peak slip
   * ratio under braking the pressure drops fast, then builds back up - the tyre stays near peak grip and keeps steering.
   */
  private absPass(w: WheelState, brake: number, dt: number): number {
    if (
      !this.abs ||
      this.def.noAbs ||
      brake < 0.05 ||
      !w.contact ||
      Math.abs(this.speed) < ABS_MIN_SPEED
    )
      return (w.absFactor = 1);
    const locking =
      w.slipRatio < -w.surface.peakSlip * ABS_SLIP &&
      -w.slipRatio * Math.abs(this.speed) > ABS_SLIDE;
    w.absFactor = locking
      ? Math.max(0.1, w.absFactor - 20 * dt)
      : Math.min(1, w.absFactor + 6 * dt);
    return w.absFactor;
  }

  /** What the brakes can pull the car down at right now (m/s², pads at their current friction): hot discs fade. */
  get brakeDecel(): number {
    let t = 0;
    for (const w of this.wheels) t += (w.brakeFull * w.brakeFactor) / w.radius;
    return t / this.mass;
  }

  /** True while ABS is easing any wheel's brake. */
  get absActive(): boolean {
    return this.wheels.some((w) => w.absFactor < 0.95);
  }

  /** Map raw pedals to throttle/brake, handling automatic reverse. */
  private resolvePedals(dt: number): { throttle: number; brake: number } {
    const c = this.controls;
    const dtr = this.drivetrain;
    if (!this.autoReverse) return { throttle: c.throttle, brake: c.brake };
    const v = this.velocity.dot(this.forward);
    if (dtr.gear >= 1) {
      if (c.brake > 0.5 && c.throttle < 0.1 && Math.abs(v) < 0.6)
        this.reverseTimer += dt;
      else this.reverseTimer = 0;
      if (this.reverseTimer > 0.25) {
        dtr.setGear(-1);
        dtr.shiftTimer = 0;
        this.reverseTimer = 0;
      }
      return { throttle: c.throttle, brake: c.brake };
    }
    if (dtr.gear === -1) {
      if (c.throttle > 0.5 && v > -0.6) {
        dtr.setGear(1);
        dtr.shiftTimer = 0;
        return { throttle: c.throttle, brake: 0 };
      }
      // In reverse the pedals swap: "brake" drives backwards, "throttle" brakes.
      return { throttle: c.brake, brake: c.throttle };
    }
    return { throttle: c.throttle, brake: c.brake };
  }

  private distributeTorque(handbrakeOn: boolean): void {
    const d = this.def.drivetrain;
    const T = this.drivetrain.wheelTorque;
    const [fl, fr, rl, rr] = this.wheels;
    const recovering = T * this.drivetrain.ratio() < 0;
    const front =
      (recovering ? this.def.engine.electric?.regenFront : undefined) ??
      d.frontSplit;
    let tf = T * front;
    let tr = T * (1 - front);
    // Hydraulic handbrake disconnects the rear axle (like a real rally car).
    if (handbrakeOn) {
      tf = d.frontSplit > 0 ? T : 0;
      tr = 0;
    } else if (d.frontSplit > 0 && d.frontSplit < 1) {
      const tc =
        d.centerLock * ((fl.omega + fr.omega) / 2 - (rl.omega + rr.omega) / 2);
      tf -= tc;
      tr += tc;
    }
    const axle = (l: WheelState, r: WheelState, t: number, lock: number) => {
      const tl = lock * (l.omega - r.omega) * 0.5;
      l.driveTorque = l.driven ? t / 2 - tl : 0;
      r.driveTorque = r.driven ? t / 2 + tl : 0;
    };
    axle(fl, fr, tf, d.frontDiffLock);
    axle(rl, rr, tr, d.rearDiffLock);
  }

  /** Raycast every wheel and apply spring/damper/anti-roll forces. */
  private suspensionPass(dt: number): void {
    this.probeGround();
    // Forces (second pass, so anti-roll bars can see both sides).
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      if (!w.contact) {
        w.load = 0;
        continue;
      }
      const other = this.wheels[i ^ 1];
      const a = w.axle;
      const compVel = (w.compression - w.prevCompression) / dt;
      let f =
        a.spring * w.compression + (compVel > 0 ? a.bump : a.rebound) * compVel;
      f += a.antiRoll * (w.compression - other.compression);
      if (this.def.hardBumpStop) f += a.spring * 12 * w.bumpStop;
      else {
        // Progressive bump stop over the last part of the travel: rate 0 -> 2 x spring at full bump, rising on.
        const zone = STOP_ZONE * a.travel;
        const d = Math.max(0, w.compression - a.travel + zone) + w.bumpStop;
        f += (a.spring * d * d) / zone;
      }
      f = Math.max(0, f);
      w.load = f;
      const mountW = _v1
        .copy(w.mount)
        .applyQuaternion(this.quaternion)
        .add(this.position);
      this.applyForce(_v2.copy(this.up).multiplyScalar(f), mountW);
    }
  }

  /**
   * The ground under each wheel at the current pose (a ray along body down from the mount): extension, contact,
   * surface, contact point and normal. Pure geometry: replay playback (game/replay/playback.ts) calls it to put
   * the wheels on the ground from the recorded pose alone. `updateBasis` must have run for this pose.
   */
  probeGround(): void {
    const s = this.sample;
    for (const w of this.wheels) {
      const mountW = _v1
        .copy(w.mount)
        .applyQuaternion(this.quaternion)
        .add(this.position);
      const dy = -this.up.y; // y component of the down axis
      w.prevCompression = w.compression;
      w.contact = false;
      w.bumpStop = 0;
      if (dy > -0.25) {
        // Upside down / on its side: no wheel contact.
        w.ext = w.axle.travel;
        w.compression = 0;
        continue;
      }
      // Ray along body down: P + t*D. Solve P.y + t*D.y = ground(P.xz + t*D.xz).
      const dx = -this.up.x;
      const dz = -this.up.z;
      let t = 0;
      for (let it = 0; it < 3; it++) {
        const x = mountW.x + t * dx;
        const z = mountW.z + t * dz;
        this.ground.sampleGround(x, z, s, mountW.y + t * dy);
        const gh = s.height + surfaceBump(x, z, s.surface.bump);
        t += (mountW.y + t * dy - gh) / -dy;
      }
      const reach = w.axle.travel + w.radius;
      if (t > reach) {
        w.ext = w.axle.travel;
        w.compression = 0;
        continue;
      }
      w.contact = true;
      w.ext = Math.max(0, t - w.radius);
      w.compression = w.axle.travel - w.ext;
      w.contactNormal.copy(s.normal);
      w.contactPoint.set(
        mountW.x + t * dx,
        mountW.y + t * dy,
        mountW.z + t * dz,
      );
      // (Sand heaped on pavement or loose ground that is firmer than gravel: the tyre rides on loose stuff.)
      const id =
        this.sandAt &&
        s.surface.loose < SURFACES.gravel_loose.loose &&
        this.sandAt(w.contactPoint.x, w.contactPoint.z)
          ? 'gravel_loose'
          : s.surface.id;
      w.surface = this.surfaceUnder(w, id);
      // Bump stop when the wheel would have to go past full compression.
      w.bumpStop = Math.max(0, w.radius - t);
    }
  }

  /** The surface a wheel grips on: the fitted tyre's on the wet road, on the dry one under a roof or on a drying line. */
  private surfaceUnder(w: WheelState, id: SurfaceId): SurfaceDef {
    w.roofed = this.roofUnder(w);
    w.roofGrip = 1;
    if (!this.tyreSurfaces) return SURFACES[id];
    const axle = w.isFront ? 0 : 1;
    const wet = this.tyreSurfaces[axle][id];
    if (!(w.roofed > 0) || !this.drySurfaces) return wet;
    const dry = this.drySurfaces[axle][id];
    const s = w.roofed < 0.5 ? wet : dry;
    w.roofGrip = (wet.mu + (dry.mu - wet.mu) * w.roofed) / s.mu;
    return s;
  }

  /** How dry a wheel stands on a wet day, 0..1 (`WheelState.roofed`; a replay asks too). */
  roofUnder(w: WheelState): number {
    if (!(this.wet > 0)) return 0;
    const p = w.contactPoint;
    return this.ground.roofed?.(p.x, p.y, p.z) ?? 0;
  }

  private wheelPass(
    w: WheelState,
    dt: number,
    inertia: number,
    brakeT: number,
  ): void {
    if (!w.contact) {
      w.omega += (w.driveTorque / inertia) * dt;
      w.omega = this.brakeWheel(w, w.omega, brakeT, inertia, dt);
      w.omega *= 1 - 0.5 * dt;
      w.spin += w.omega * dt;
      w.fx = w.fy = w.slip = w.slipAngle = 0;
      w.slipRatio = 0;
      w.contactSpeed = w.slideSpeed = 0;
      return;
    }
    const n = w.contactNormal;
    // Wheel heading, steered, projected on the ground plane.
    const fwd = _v1
      .set(Math.sin(w.steerAngle), 0, Math.cos(w.steerAngle))
      .applyQuaternion(this.quaternion);
    fwd.addScaledVector(n, -fwd.dot(n)).normalize();
    const side = _v2.crossVectors(n, fwd).normalize(); // points to the wheel's left
    // Contact patch velocity.
    const r = _v3.subVectors(w.contactPoint, this.position);
    const vp = _v4.crossVectors(this.angularVelocity, r).add(this.velocity);
    const vx = vp.dot(fwd);
    const vy = vp.dot(side);

    const ti = this.tireIn;
    ti.radius = w.radius;
    ti.vx = vx;
    ti.vy = vy;
    ti.load = Math.min(w.load, w.nominalLoad * 3.5);
    ti.nominalLoad = w.nominalLoad;
    w.tempGrip = this.tempGripOf(w, w.surface);
    ti.grip =
      w.axle.grip * w.tempGrip * w.roofGrip * this.puddleGrip(w, Math.abs(vx));
    ti.surface = w.surface;

    // Semi-implicit wheel spin: linearise Fx around the current omega so stiff
    // tyres stay stable at the physics rate.
    const to = this.tireOut;
    ti.omega = w.omega;
    const f0 = computeTire(ti, to).fx;
    const dOmega = 0.05;
    ti.omega = w.omega + dOmega;
    const dFdw = Math.max(0, (computeTire(ti, to).fx - f0) / dOmega);
    const rolling =
      w.surface.rolling *
      ti.load *
      Math.tanh(w.omega * w.radius * 2) *
      w.radius;
    // The brake acts on the same effective inertia as the tyre torque, so the tyre force settles at brakeT / radius.
    const effInertia = inertia + dt * w.radius * dFdw;
    let omega =
      w.omega + (dt * (w.driveTorque - f0 * w.radius - rolling)) / effInertia;
    omega = this.brakeWheel(w, omega, brakeT, effInertia, dt);
    w.omega = omega;
    w.spin += omega * dt;

    ti.omega = omega;
    computeTire(ti, to);
    w.fx = to.fx;
    w.fy = to.fy;
    w.slipRatio = to.slipRatio;
    w.slipAngle = to.slipAngle;
    w.slip = to.slip;
    w.contactSpeed = Math.hypot(vx, vy);
    w.slideSpeed = Math.hypot(omega * w.radius - vx, vy);

    // Apply at a point raised towards the COM (roll-centre style tuning knob).
    const app = _v3.copy(w.contactPoint);
    const h = _v4.subVectors(this.position, app).dot(this.up);
    app.addScaledVector(this.up, h * w.axle.forceHeight);
    const f = fwd.multiplyScalar(to.fx).addScaledVector(side, to.fy);
    this.applyForce(f, app);
  }

  /** Tyre temperatures (physics/tyre-temp.ts): surface + core per tyre, sliding / rolling heat, air / ground / water cooling. */
  private tyreTempPass(dt: number): void {
    const c = this.climate;
    if (!c || !this.tyre) return;
    const h = this.heatIn;
    h.surfaceShare = TYRES[this.tyre].temp.surface;
    for (const w of this.wheels) {
      h.surfaceTemp = w.surfaceTemp;
      h.coreTemp = w.coreTemp;
      h.contact = w.contact;
      h.force = Math.hypot(w.fx, w.fy);
      h.slideSpeed = w.slideSpeed;
      h.speed = w.contactSpeed;
      h.load = Math.min(w.load, w.nominalLoad * 3.5);
      h.nominalLoad = w.nominalLoad;
      h.surface = w.surface;
      // A wet road's film (a few mm) cools like shallow water.
      h.water = Math.max(this.waterDepth, this.wet * (1 - w.roofed) * 0.03);
      w.temp = stepTemp(h, c, dt);
      w.surfaceTemp = h.surfaceTemp;
      w.coreTemp = h.coreTemp;
    }
  }

  /** The brake slows the wheel; the work it does (torque x wheel speed) is the heat going into the disc. */
  private brakeWheel(
    w: WheelState,
    omega: number,
    torque: number,
    inertia: number,
    dt: number,
  ): number {
    const after = applyBrake(omega, torque, inertia, dt);
    const applied = Math.min(torque, (inertia * Math.abs(omega)) / dt);
    w.brakePower =
      Math.max(0, applied) * 0.5 * (Math.abs(omega) + Math.abs(after));
    return after;
  }

  /** Brake temperatures (physics/brakes.ts): braking work in, air / radiation / water out, pad friction from it. */
  private brakeTempPass(dt: number): void {
    const c = this.climate;
    if (!c) return;
    const h = this.brakeIn;
    h.speed = Math.abs(this.speed);
    h.water = this.waterDepth;
    // Wet pads grip less, dry again at once.
    const wet = 1 - WET_PADS * Math.min(1, this.waterDepth / 0.2);
    for (const w of this.wheels) {
      h.temp = w.brakeTemp;
      h.power = w.brakePower;
      w.brakeTemp = stepBrakeTemp(h, w.brakeHeat, c, dt);
      w.brakeFactor = padFactor(w.brakeTemp, w.brake) * wet;
    }
  }

  /** Depth (m) of the puddle a wheel stands in, 0 = none (a replay asks too: it runs no physics). */
  puddleUnder(w: WheelState): number {
    if (!w.contact || !(this.wet > 0) || !PUDDLE_SURFACES.has(w.surface.id))
      return 0;
    const { x, z } = w.contactPoint;
    const n = w.contactNormal;
    const paved = WET[w.surface.id].soft
      ? undefined
      : Math.hypot(n.x, n.z) / Math.max(n.y, 0.1);
    // (none under a roof)
    const wet = this.wet * (1 - this.roofUnder(w));
    return (
      this.ground.puddle?.(x, z, wet, paved) ?? puddleDepth(x, z, wet, paved)
    );
  }

  /**
   * Share of a puddle `depth` m deep the wheel has to push aside, 0..1. A front wheel meets all of it; a rear one runs in
   * the track the front one cleared, as far as the water has not flowed back (from both sides, at the speed of a wave that
   * deep) and the car does not slide beside its own tracks.
   */
  private uncleared(w: WheelState, depth: number): number {
    if (w.mount.z > 0) return 1;
    const along = Math.abs(this.velocity.dot(this.forward));
    const base = this.wheels[0].mount.z - w.mount.z;
    const back = 2 * Math.sqrt(GRAVITY * depth) * (base / Math.max(along, 1));
    const beside =
      (base * Math.abs(this.velocity.dot(this.right))) / Math.max(along, 1);
    return Math.min(1, (back + beside) / this.def.wheelWidth);
  }

  /**
   * Wading: hydrodynamic drag 0.5 * rho * Cd * A * v^2 on each tyre (A = tyre width x
   * depth) and on the submerged body (frontal / side / plan area x depth by direction),
   * applied at the submerged centre so the nose dips when the car hits the water.
   * Water at the air intake chokes the engine. No buoyancy (cars are not watertight).
   */
  private waterPass(): void {
    this.waterDepth = 0;
    const ground = this.ground;
    const d = this.def;
    let deepest = 0;
    for (const w of this.wheels) {
      // A puddle on a wet road (puddles.ts: the same water the road shows) drags like shallow water.
      w.puddle = this.puddleUnder(w);
      if (!w.contact) continue;
      const level = ground.waterLevel
        ? ground.waterLevel(w.contactPoint.x, w.contactPoint.z)
        : -Infinity;
      // (NaN where no open water is near)
      const wading = level - w.contactPoint.y > w.puddle;
      const depth = wading
        ? Math.min(level - w.contactPoint.y, 2 * w.radius)
        : w.puddle;
      if (!(depth > 0)) continue;
      deepest = Math.max(deepest, depth);
      const r = _w3.subVectors(w.contactPoint, this.position);
      const v = _w4.crossVectors(this.angularVelocity, r).add(this.velocity);
      v.y = 0;
      // A tyre afloat pushes less of the puddle aside.
      const cd = wading
        ? WHEEL_WATER_CD
        : PUDDLE_CD *
          this.uncleared(w, depth) *
          (1 - 0.5 * this.planing(w, v.length()));
      const k = -0.5 * WATER_DENSITY * cd * d.wheelWidth * depth * v.length();
      const app = _w2.copy(w.contactPoint);
      app.y += depth / 2;
      this.applyForce(v.multiplyScalar(k), app);
    }
    if (!ground.waterLevel) {
      this.waterDepth = deepest;
      this.engineWater = 1;
      return;
    }
    // Body: underside = lowest hull point (body frame), sampled under the centre.
    const level = ground.waterLevel(this.position.x, this.position.z);
    let bottom = Infinity;
    for (const [, hy, , hr] of this.hull) bottom = Math.min(bottom, hy - hr);
    const underside = this.position.y + this.up.y * bottom;
    const sub = Math.min(level - underside, d.height);
    if (sub > 0) {
      deepest = Math.max(deepest, sub);
      const k = -0.5 * WATER_DENSITY * BODY_WATER_CD * sub;
      const vf = this.velocity.dot(this.forward);
      const vs = this.velocity.dot(this.right);
      const vy = this.velocity.y;
      // Entering from above: the plan area slaps the surface, fading in over 10 cm.
      const plan = (d.width * d.length * Math.min(1, sub / 0.1)) / sub;
      const f = _w1
        .copy(this.forward)
        .multiplyScalar(k * d.width * Math.abs(vf) * vf)
        .addScaledVector(this.right, k * d.length * Math.abs(vs) * vs);
      f.y += k * plan * Math.abs(vy) * vy;
      const app = _w2
        .copy(this.position)
        .addScaledVector(this.up, bottom + sub / 2);
      this.applyForce(f, app);
    }
    this.waterDepth = deepest;
    // Air intake ~45% of the body height above the underside: power fades as it floods.
    const intake = d.height * 0.45;
    this.engineWater =
      sub > 0 ? 1 - 0.8 * smooth01((sub - intake + 0.15) / 0.25) : 1;
  }

  private applyForce(f: Vector3, point: Vector3): void {
    this.force.add(f);
    const r = _v4.subVectors(point, this.position);
    this.torque.x += r.y * f.z - r.z * f.y;
    this.torque.y += r.z * f.x - r.x * f.z;
    this.torque.z += r.x * f.y - r.y * f.x;
  }

  /** Apply world inverse inertia to a world vector, in place. */
  private applyInvInertia(v: Vector3): Vector3 {
    const qInv = _q.copy(this.quaternion).invert();
    v.applyQuaternion(qInv);
    v.x *= this.invInertia.x;
    v.y *= this.invInertia.y;
    v.z *= this.invInertia.z;
    return v.applyQuaternion(this.quaternion);
  }

  private resolveContacts(): void {
    this.impact = 0;
    const s = this.sample;
    const c = new Vector3();
    const n = new Vector3();
    const count =
      this.ground.queryColliders?.(
        this.position.x,
        this.position.z,
        4,
        this.colliders,
      ) ?? 0;
    for (const [hx, hy, hz, hr] of this.hull) {
      c.set(hx, hy, hz).applyQuaternion(this.quaternion).add(this.position);
      // Ground.
      this.ground.sampleGround(c.x, c.z, s, c.y);
      const depth = (s.height - (c.y - hr)) * s.normal.y;
      if (depth > 0) {
        n.copy(s.normal);
        this.contact(c.clone().addScaledVector(n, -hr), n, depth, 0.1, 0.45);
      }
      // Static obstacles.
      for (let i = 0; i < count; i++) {
        const o = this.colliders[i];
        if (o.kind === 'cylinder') {
          if (c.y < o.y - hr || c.y > o.y + o.h + hr) continue;
          const dx = c.x - o.x;
          const dz = c.z - o.z;
          const dist = Math.hypot(dx, dz);
          const pen = o.r + hr - dist;
          if (pen <= 0 || dist < 1e-6) continue;
          n.set(dx / dist, 0, dz / dist);
          this.contact(c.clone().addScaledVector(n, -hr), n, pen, 0.25, 0.3);
        } else if (o.kind === 'box') {
          if (c.y < o.y - hr || c.y > o.y + o.h + hr) continue;
          // Into the box frame (inverse of the yaw), closest point, push out.
          const cs = Math.cos(o.rot ?? 0);
          const sn = Math.sin(o.rot ?? 0);
          const dx = c.x - o.x;
          const dz = c.z - o.z;
          const lx = dx * cs - dz * sn;
          const lz = dx * sn + dz * cs;
          const bx = o.hx ?? 0;
          const bz = o.hz ?? 0;
          const ex = lx - Math.max(-bx, Math.min(bx, lx));
          const ez = lz - Math.max(-bz, Math.min(bz, lz));
          const dist = Math.hypot(ex, ez);
          let nx: number;
          let nz: number;
          let pen: number;
          if (dist > 1e-6) {
            pen = hr - dist;
            if (pen <= 0) continue;
            nx = ex / dist;
            nz = ez / dist;
          } else {
            // Centre inside: leave through the nearest face.
            const fx = bx - Math.abs(lx);
            const fz = bz - Math.abs(lz);
            if (fx < fz) [nx, nz, pen] = [Math.sign(lx) || 1, 0, fx + hr];
            else [nx, nz, pen] = [0, Math.sign(lz) || 1, fz + hr];
          }
          n.set(nx * cs + nz * sn, 0, -nx * sn + nz * cs);
          this.contact(c.clone().addScaledVector(n, -hr), n, pen, 0.2, 0.35);
        } else if (o.kind === 'capsule') {
          if (c.y < o.y - hr || c.y > o.y + o.h + hr) continue;
          // Closest point on the axis a-b, push out along it.
          const [ax, ay, az] = o.a!;
          const [bx, by, bz] = o.b!;
          const ex = bx - ax;
          const ey = by - ay;
          const ez = bz - az;
          const ll = ex * ex + ey * ey + ez * ez;
          const t =
            ll > 1e-9
              ? Math.max(
                  0,
                  Math.min(
                    1,
                    ((c.x - ax) * ex + (c.y - ay) * ey + (c.z - az) * ez) / ll,
                  ),
                )
              : 0;
          const dx = c.x - (ax + ex * t);
          const dy = c.y - (ay + ey * t);
          const dz = c.z - (az + ez * t);
          const dist = Math.hypot(dx, dy, dz);
          const pen = (o.rc ?? 0) + hr - dist;
          if (pen <= 0 || dist < 1e-6) continue;
          n.set(dx / dist, dy / dist, dz / dist);
          this.contact(c.clone().addScaledVector(n, -hr), n, pen, 0.25, 0.3);
        } else {
          const dx = c.x - o.x;
          const dy = c.y - o.y;
          const dz = c.z - o.z;
          const dist = Math.hypot(dx, dy, dz);
          const pen = o.r + hr - dist;
          if (pen <= 0 || dist < 1e-6) continue;
          n.set(dx / dist, dy / dist, dz / dist);
          this.contact(c.clone().addScaledVector(n, -hr), n, pen, 0.2, 0.4);
        }
      }
    }
  }

  /** Single impulse contact against a static body + positional correction. */
  private contact(
    point: Vector3,
    n: Vector3,
    depth: number,
    restitution: number,
    friction: number,
  ): void {
    const r = new Vector3().subVectors(point, this.position);
    const vRel = new Vector3()
      .crossVectors(this.angularVelocity, r)
      .add(this.velocity);
    const vn = vRel.dot(n);
    if (vn < 0) {
      const rxn = new Vector3().crossVectors(r, n);
      const k =
        1 / this.mass + this.applyInvInertia(rxn.clone()).cross(r).dot(n);
      const j = (-(1 + (vn < -2 ? restitution : 0)) * vn) / k;
      this.applyImpulse(n.clone().multiplyScalar(j), r);
      this.impact = Math.max(this.impact, j);
      // Coulomb friction.
      const vt = vRel.addScaledVector(n, -vn);
      const vtLen = vt.length();
      if (vtLen > 1e-4) {
        const t = vt.multiplyScalar(1 / vtLen);
        const rxt = new Vector3().crossVectors(r, t);
        const kt = 1 / this.mass + this.applyInvInertia(rxt).cross(r).dot(t);
        const jt = Math.min(vtLen / kt, friction * j);
        this.applyImpulse(t.multiplyScalar(-jt), r);
      }
    }
    // Push out of penetration (static world takes nothing).
    const slop = 0.01;
    if (depth > slop) this.position.addScaledVector(n, (depth - slop) * 0.5);
  }

  private applyImpulse(j: Vector3, r: Vector3): void {
    this.velocity.addScaledVector(j, 1 / this.mass);
    const dw = this.applyInvInertia(new Vector3().crossVectors(r, j));
    this.angularVelocity.add(dw);
  }

  /** Wheel centre in body frame (for rendering). */
  wheelLocalPosition(w: WheelState, out: Vector3): Vector3 {
    return out.set(w.mount.x, w.mount.y - w.ext, w.mount.z);
  }
}

/** The wheel state a fitted brake gives. */
function brakeFields(b: BrakeDef) {
  return { brake: b, brakeFull: brakeTorque(b), brakeHeat: brakeThermal(b) };
}

function applyBrake(
  omega: number,
  torque: number,
  inertia: number,
  dt: number,
): number {
  if (torque <= 0) return omega;
  const dw = (torque / inertia) * dt;
  if (Math.abs(omega) <= dw) return 0;
  return omega - Math.sign(omega) * dw;
}

/**
 * Smooth pseudo-random undulation (~2-6 m wavelength) felt by the tyres.
 * Keep wavelengths long: the wheel is a single ray with no unsprung mass, so
 * short bumps at speed turn into huge damper spikes.
 */
function surfaceBump(x: number, z: number, amp: number): number {
  if (amp <= 0) return 0;
  const b =
    Math.sin(x * 1.3 + z * 0.6) * Math.sin(z * 1.1 - x * 0.4) * 0.6 +
    Math.sin(x * 2.3 - z * 1.7) * 0.4;
  return b * amp;
}

function smooth01(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}
