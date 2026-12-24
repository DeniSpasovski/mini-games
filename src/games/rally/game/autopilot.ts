import {
  CHICANE_SPEED,
  chicaneAhead,
  chicaneLine,
} from '../maps/shared/chicane';
import { roadSurfaceAt } from '../maps/shared/types';
import { SURFACES } from '../physics/surfaces';
import type { CarPhysicsDef, VehicleControls } from '../physics/types';
import { PHYSICS_HZ, type Vehicle } from '../physics/vehicle';
import { newRoadQuery, type Road } from '../world/road';

/**
 * Simple road-following driver. No DOM, so it runs in tests too:
 *  - pure pursuit on the VELOCITY direction (not the nose), so it counter-steers
 *    naturally when the car slides
 *  - speed plan from curvature ahead + braking distance
 *  - lifts off when the car is sliding too much
 *  - corner speed follows the grip of the fitted tyre on the road surface ahead (never above the
 *    gravel-grade baseline, so the right tyre drives like before and a wrong one slows down)
 * Used by integration-tests/rally/stage-*.test.ts (stage is completable, no flips) and
 * in-game with F8 (soak / perf testing, screenshots).
 */
/** Surface mu the cornering plan (0.7 g) was tuned for (gravel); more grip only speeds it up with `useExtraGrip`. */
const REF_MU = 0.86;

/** Pedal per m/s of speed over the plan, for brakes pulling `BRAKE_REF_DECEL` m/s² (a rally car's, 1.37 g). */
const BRAKE_GAIN = 0.15;
const BRAKE_REF_DECEL = 13.4;

/** The foot brake after the finish line (0..1) at speed, and how fast it builds up (pedal per second). */
const FINISH_BRAKE = 0.9;
const FINISH_BRAKE_RAMP = 3;

/** A floor lower than this (m) hangs on a hard road's edge with two wheels off it: such a car is kept on the road. */
const LOW_FLOOR = 0.05;

/** Whether the car's underside (its fitted hull) runs lower than `LOW_FLOOR`. */
const hasLowFloor = (d: CarPhysicsDef): boolean =>
  !!d.hull?.some(([, y, , r]) => d.comHeight + y - r < LOW_FLOOR);

export class Autopilot {
  /** 0..1, scales cornering speed (1 = brave). */
  aggression = 0.6;
  /**
   * Corner (and braking) speed also rises with grip above the gravel baseline, so a tyre that grips more
   * is actually driven faster. Off by default: the stage tests and the F8 autopilot keep the tuned pace.
   * integration-tests/rally/tyres.test.ts turns it on to measure what a tyre is worth over a whole stage.
   */
  useExtraGrip = false;
  /** Fastest it ever goes (m/s; 42 = 151 km/h keeps the stage tests' pace). Tests raise it to measure top speed. */
  maxSpeed = 42;
  private q = newRoadQuery();
  private progress = 0;
  private lowFloor?: boolean;
  /** Signed distance from the centreline at the last drive() (+ = left). */
  lateral = 0;
  /** The foot brake of the stop after the finish line (kept here: the game rewrites the car's pedals every frame). */
  finishBrake = 0;

  constructor(private road: Road) {}

  reset(progress = 0): void {
    this.progress = progress;
  }

  /** Cornering-speed scale (0.45..1, up to 1.5 with `useExtraGrip`) for the tyre on the road surface `d` m ahead. */
  private gripAhead(v: Vehicle, d: number): number {
    const id = roadSurfaceAt(this.road.def, this.progress + d).surface;
    // Cold / overheated tyres (physics/tyre-temp.ts) slow it down too.
    const mu = v.surfaceFor(id).mu * v.tempGripFor(id);
    return Math.min(this.useExtraGrip ? 1.5 : 1, Math.max(0.45, mu / REF_MU));
  }

  drive(v: Vehicle, out: VehicleControls): VehicleControls {
    const p = v.position;
    const q = this.road.query(p.x, p.z, this.q);
    if (q.found && Math.abs(q.along - this.progress) < 40)
      this.progress = q.along;
    const speed = v.speed;
    const def = v.def;
    const maxSteer = (def.maxSteerDeg * Math.PI) / 180;

    // Body sideslip beta: velocity direction relative to the nose (+ = towards the left).
    const vLong = v.velocity.dot(v.forward);
    const vLat = v.velocity.dot(v.right); // +X is left
    const moving = Math.hypot(vLong, vLat) > 2;
    const beta = moving ? Math.atan2(vLat, Math.max(0.5, vLong)) : 0;

    // Pure pursuit relative to the direction of travel.
    // (in a tyre chicane a short look: pure pursuit cuts the corners, the walls' ends stand on that line)
    const inChicane = chicaneAhead(this.road.def.chicanes, this.progress) === 0;
    const railed = this.road.def.railed;
    const look = inChicane
      ? 5 + Math.max(0, speed) * 0.2
      : railed
        ? 6 + Math.max(0, speed) * 0.35
        : 8 + Math.max(0, speed) * 0.5;
    const t = this.road.at(this.progress + look);
    // (a tyre chicane: aim at its line, beside the centre; left = (tz, -tx))
    const cl = chicaneLine(this.road.def.chicanes, this.progress + look);
    if (cl) {
      t.x += t.tz * cl;
      t.z -= t.tx * cl;
    }
    const travel = moving
      ? Math.atan2(v.velocity.x, v.velocity.z)
      : Math.atan2(v.forward.x, v.forward.z);
    let alpha = Math.atan2(t.x - p.x, t.z - p.z) - travel;
    alpha = Math.atan2(Math.sin(alpha), Math.cos(alpha));
    // Wheel angle (+ = left): proportional on the pursuit angle (the tyres need
    // slip angle, not just the kinematic angle, to bend the path) + partial
    // sideslip compensation (= counter-steer when the rear steps out).
    const delta = alpha * 1.6 + beta * 1.0;
    // Steer input + = right.
    out.steer = Math.max(-1, Math.min(1, -delta / maxSteer));
    // (rails along both edges, or a floor too low to cut a bend over a hard road's edge: pull back once the car's side
    // comes within half a metre of it; a gravel road has no such edge)
    this.lowFloor ??= hasLowFloor(def);
    const keepOn =
      railed ||
      (this.lowFloor &&
        SURFACES[roadSurfaceAt(this.road.def, this.progress).surface].loose <
          0.5);
    if (keepOn && q.found) {
      const over = Math.abs(q.lateral) - (q.halfWidth - 1.4);
      if (over > 0)
        out.steer = Math.max(
          -1,
          Math.min(1, out.steer + Math.sign(q.lateral) * over * 0.5),
        );
    }

    // Speed plan: for each point ahead, the speed we could still brake down
    // to its cornering limit (v^2 = v_corner^2 + 2 a d); take the minimum.
    const grip = 0.7 * 9.81 * (0.55 + this.aggression * 0.45);
    // Conservative: gravel + downhill; faded or cold brakes (physics/brakes.ts) cap it at what they pull now.
    const decel = Math.min(4.2 * this.gripAhead(v, 0), 0.85 * v.brakeDecel);
    let target = this.maxSpeed;
    const horizon = 30 + Math.max(0, speed) * 3;
    // Over a crest that launches the car (v^2 * vertical curvature > g) there is
    // no braking in the air: corners after it get that much less braking distance.
    let flight = 0;
    for (let d = 0; d < horizon; d += 4) {
      const s = this.road.at(this.progress + d);
      if (!flight && d > 0) {
        const y0 = this.road.at(this.progress + d - 4).y;
        const y2 = this.road.at(this.progress + d + 4).y;
        const kv = (y2 - 2 * s.y + y0) / 16;
        if (-kv * speed * speed > 9.81 * 0.8) flight = speed * 0.55;
      }
      // Low grip (a wrong tyre) also caps speed on straights - there is no braking left for the
      // next surprise - by pretending the road bends a little. Zero effect at gravel-grade grip.
      const g = this.gripAhead(v, d);
      const k = Math.max(
        Math.abs(s.curvature),
        1e-3 + Math.max(0, 1 - g) * 0.01,
      );
      const vc = Math.sqrt((grip * g) / k);
      const braking = Math.max(0, d - flight);
      target = Math.min(target, Math.sqrt(vc * vc + 2 * decel * braking));
    }
    // (a tyre chicane ahead: brake to walking-pace-plus in time, hold it through the walls)
    const toChicane = chicaneAhead(this.road.def.chicanes, this.progress);
    if (toChicane < Infinity)
      target = Math.min(
        target,
        Math.sqrt(CHICANE_SPEED * CHICANE_SPEED + 2 * decel * toChicane),
      );
    const lateral = q.found ? q.lateral : 0;
    this.lateral = lateral;
    target *= 1 - Math.min(0.5, Math.max(0, Math.abs(lateral) - 1.5) * 0.12);
    const e = target - speed;
    // Lift off while sliding (|beta| > 3 deg) so the tyres can recover.
    const slideCut = Math.max(0, 1 - Math.max(0, Math.abs(beta) - 0.05) / 0.12);
    out.throttle = e > 0 ? Math.min(1, e * 0.4 + 0.3) * slideCut : 0;
    // Pedal in proportion to the speed to shed, scaled to what the brakes pull now (the same time constant for a
    // strong, a weak or a faded brake).
    out.brake =
      e < -1.5
        ? Math.min(1, (-e * BRAKE_GAIN * BRAKE_REF_DECEL) / v.brakeDecel)
        : 0;
    out.handbrake = 0;
    return out;
  }

  get along(): number {
    return this.progress;
  }

  /** Road left beyond the current progress (m). */
  get roadLeft(): number {
    return this.road.length - this.progress;
  }
}

/**
 * Controls for the automatic stop after the finish line: keep following the
 * road, no throttle, progressive braking (firm at speed, gentle near 0 so the
 * wheels don't lock and spin the car) with ABS. Vehicle auto-hold takes over at rest.
 */
export function finishStopControls(
  pilot: Autopilot,
  v: Vehicle,
  out: VehicleControls,
): VehicleControls {
  const prevBrake = pilot.finishBrake;
  pilot.drive(v, out);
  const sp = Math.abs(v.speed);
  // Pull back towards the centreline while slowing down (+lateral = left -> steer right).
  out.steer = Math.max(-1, Math.min(1, out.steer + pilot.lateral * 0.06));
  out.throttle = 0;
  out.handbrake = 0;
  // Below 0.3 m/s release so Vehicle auto-hold (engages < 0.5 m/s, no pedals) parks it.
  // Firm while there is speed to shed (the car's own ABS keeps the tyres at their peak, so no lockup), easing off as
  // it slows so the nose settles, and below walking pace a firm brake: on a 3 % run-out a lighter pedal held a car
  // at a steady 1.2 km/h crawl, never slow enough to park.
  let brake =
    sp > 0.3 ? (sp < 1.5 ? 0.9 : Math.min(FINISH_BRAKE, 0.45 + sp / 20)) : 0;
  // A short run-out (the road ends soon after the line): brake as hard as the ABS allows while the stopping
  // distance at ~0.5 g does not fit into the road left.
  if (sp > 3 && pilot.roadLeft - 10 < ((sp * sp) / (2 * 5)) * 1.3) brake = 1;
  // Built up smoothly (never a stab: the car dips onto its nose and the tyres load up). Without the car's ABS (the
  // setting is off, or a car without one) the pilot eases the pedal itself from locked wheels - eased, not switched
  // every step (that bounced the car on its springs).
  if (sp > 3) {
    const locking =
      (!v.abs || v.def.noAbs) &&
      v.wheels.some((w) => w.contact && w.slipRatio < -0.2);
    brake = locking
      ? prevBrake - 3 / PHYSICS_HZ
      : Math.min(brake, prevBrake + FINISH_BRAKE_RAMP / PHYSICS_HZ);
  }
  pilot.finishBrake = Math.max(0, brake);
  out.brake = pilot.finishBrake;
  return out;
}
