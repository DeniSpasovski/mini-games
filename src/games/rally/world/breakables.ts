import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { getAssetMeta } from '../assets/catalog';
import type { ScatterField, ScatterInstance } from './scatter';

/** How a prop is hit: its own `hit` (drawn by its own mesh) or its catalog asset's `breakable`. */
export const breakableOf = (
  inst: ScatterInstance,
):
  | { r: number; h: number; pivot?: number; slow?: number; burst?: string }
  | undefined => inst.hit ?? getAssetMeta(inst.asset).breakable;

/**
 * Breakable props (catalog `breakable`, e.g. marker posts): the car drives through them, they tip over in the
 * direction the car pushed them and slide a little, then lie on the ground until `reset()` (stage restart). Pure
 * (three.js math only, no scene) so tests run in node; the game patches the drawn matrices via `InstanceStreamer`.
 */

/** Car footprint for the hit test (world frame). */
export interface CarFootprint {
  position: Vector3;
  quaternion: Quaternion;
  velocity: Vector3;
  /** Body length / width (m). */
  length: number;
  width: number;
}

interface Fall {
  inst: ScatterInstance;
  t: number;
  /** Unit push direction (XZ). */
  dx: number;
  dz: number;
  /** Tip-over rate at the hit (rad/s) and slide distance (m). */
  spin: number;
  slide: number;
  /** Half width (m) of a fat prop (a sand drum) that tips about its bottom edge and lies on its side; 0 = a thin post. */
  pivot: number;
  /** A burst drum's twin (`sand_spill`): shown where the drum stood, the drum itself hidden. */
  twin?: ScatterInstance;
  /** Where its spill lies now (XZ), and the wheels (bit per wheel) that already ploughed through it. */
  sx: number;
  sz: number;
  plowed: number;
  done: boolean;
}

/** The body clears a post when its centre is this far above the post's top (a jump over it). */
const CLEAR_ABOVE = 0.45;
/** Tip-over acceleration once the post is leaning (rad/s^2). */
const TIP_ACCEL = 30;
const SLIDE_RATE = 5;
/** Radius (m) of a spill a wheel ploughs through. */
const SPILL_R = 0.75;

const _inv = new Quaternion();
const _l = new Vector3();
const _e = new Euler();
const _q = new Quaternion();
const _r = new Quaternion();
const _axis = new Vector3();
const _p = new Vector3();
const _pv = new Vector3();
const _s = new Vector3();
const _m = new Matrix4();

export class Breakables {
  private falls = new Map<ScatterInstance, Fall>();
  /** The falls that left a spill (a subset of `falls`). */
  private spills: Fall[] = [];

  constructor(
    private scatter: ScatterField,
    /** Ground height (World.heightAt) the posts slide over. */
    private ground: (x: number, z: number) => number,
    /** Breakables outside the scatter chunks: the split boards. */
    private loose: ScatterInstance[] = [],
  ) {}

  /** Posts knocked over since the last reset. */
  get count(): number {
    return this.falls.size;
  }

  isDown(inst: ScatterInstance): boolean {
    return this.falls.has(inst);
  }

  /** Knock over every standing breakable under the car's footprint; returns the newly hit ones. */
  hit(car: CarFootprint): ScatterInstance[] {
    const out: ScatterInstance[] = [];
    const cs = this.scatter.chunkSize;
    const reach = Math.hypot(car.length, car.width) / 2 + 0.5;
    const { x, z } = car.position;
    _inv.copy(car.quaternion).invert();
    for (
      let cz = Math.floor((z - reach) / cs);
      cz <= Math.floor((z + reach) / cs);
      cz++
    )
      for (
        let cx = Math.floor((x - reach) / cs);
        cx <= Math.floor((x + reach) / cs);
        cx++
      )
        for (const inst of this.scatter.chunk(cx, cz).breakables)
          if (this.under(inst, car, reach)) {
            this.knock(
              inst,
              car.velocity,
              this.scatter.chunk(cx, cz).instances,
            );
            out.push(inst);
          }
    for (const inst of this.loose)
      if (this.under(inst, car, reach)) {
        this.knock(inst, car.velocity, this.loose);
        out.push(inst);
      }
    return out;
  }

  /** A standing prop under the car's footprint (`_inv` = the car's inverse rotation). */
  private under(
    inst: ScatterInstance,
    car: CarFootprint,
    reach: number,
  ): boolean {
    if (this.falls.has(inst)) return false;
    const { x, z } = car.position;
    if (Math.abs(inst.x - x) > reach || Math.abs(inst.z - z) > reach)
      return false;
    const b = breakableOf(inst)!;
    const r = b.r * inst.scale;
    const h = b.h * inst.scale * (inst.sy ?? 1);
    if (car.position.y > inst.y + h + CLEAR_ABOVE) return false;
    _l.set(inst.x - x, 0, inst.z - z).applyQuaternion(_inv);
    return (
      Math.abs(_l.x) <= car.width / 2 + r &&
      Math.abs(_l.z) <= car.length / 2 + r
    );
  }

  private knock(
    inst: ScatterInstance,
    v: Vector3,
    among: ScatterInstance[],
  ): void {
    const speed = Math.hypot(v.x, v.z);
    const meta = breakableOf(inst)!;
    // Pushed along the car's travel; a near-standstill nudge tips it away from the road side it faces.
    const dx = speed > 0.5 ? v.x / speed : Math.sin(inst.rotY);
    const dz = speed > 0.5 ? v.z / speed : Math.cos(inst.rotY);
    const fall: Fall = {
      inst,
      t: 0,
      dx,
      dz,
      spin: Math.min(14, 1 + speed * 0.5),
      slide: Math.min(4, speed * 0.1),
      pivot: meta.burst ? meta.r * inst.scale : (meta.pivot ?? 0),
      twin: meta.burst ? twinOf(inst, among) : undefined,
      sx: inst.x,
      sz: inst.z,
      plowed: 0,
      done: false,
    };
    this.falls.set(inst, fall);
    if (fall.twin) this.spills.push(fall);
  }

  /** Advance the fall animations; `draw` gets the new world matrix of every post that moved (reused: copy it). */
  update(dt: number, draw: (inst: ScatterInstance, m: Matrix4) => void): void {
    for (const f of this.falls.values()) {
      if (f.done) continue;
      f.t += dt;
      if (f.twin) {
        // A burst drum: gone at once, its spill shown in its place (flung a little along the push, growing as the cloud settles)
        if (f.t === dt) draw(f.inst, _m.makeScale(0, 0, 0));
        f.done = spillMatrix(f, this.ground, _m);
        draw(f.twin, _m);
        continue;
      }
      f.done = fallMatrix(f, this.ground, _m);
      draw(f.inst, _m);
    }
  }

  /**
   * A wheel at (x, z) running through a spill (once per wheel and spill): true. `wheel` is 0-3. A spill is a heap about
   * `SPILL_R` across, there from the moment its drum bursts.
   */
  plough(wheel: number, x: number, z: number): boolean {
    let hit = false;
    for (const f of this.falls.values()) {
      if (!f.twin || f.plowed & (1 << wheel)) continue;
      if (Math.hypot(f.sx - x, f.sz - z) > SPILL_R) continue;
      f.plowed |= 1 << wheel;
      hit = true;
    }
    return hit;
  }

  /** Is (x, z) inside a spilled-sand heap (a wheel there grips as on loose gravel, `Vehicle.sandAt`)? */
  sandAt = (x: number, z: number): boolean => {
    for (const f of this.spills)
      if (Math.hypot(f.sx - x, f.sz - z) < SPILL_R) return true;
    return false;
  };

  /** Stand every post back up (stage restart); `restore` gets each one that was down. */
  reset(restore: (inst: ScatterInstance) => void): void {
    for (const f of this.falls.values()) {
      restore(f.inst);
      if (f.twin) restore(f.twin);
    }
    this.falls.clear();
    this.spills.length = 0;
  }
}

/** World matrix of a falling post at `f.t`; true once it lies still. */
function fallMatrix(
  f: Fall,
  ground: (x: number, z: number) => number,
  out: Matrix4,
): boolean {
  const { inst, t } = f;
  const angle = Math.min(Math.PI / 2, f.spin * t + 0.5 * TIP_ACCEL * t * t);
  const s = f.slide * (1 - Math.exp(-SLIDE_RATE * t));
  const x = inst.x + f.dx * s;
  const z = inst.z + f.dz * s;
  // Rotating about up x push turns the post's top towards the push direction; lift by its half thickness as it lies.
  _axis.set(f.dz, 0, -f.dx);
  _r.setFromAxisAngle(_axis, angle);
  _e.set(inst.tiltX, inst.rotY, inst.tiltZ, 'YXZ');
  _q.setFromEuler(_e).premultiply(_r);
  // Follow the ground it slides over (relative to the base, so the start matches the placed instance).
  const y =
    inst.y +
    (s > 0.01 ? ground(x, z) - ground(inst.x, inst.z) : 0) +
    0.05 * Math.sin(angle);
  // A drum tips about its bottom edge on the push side (not its base centre, which would sink half of it into the road).
  _p.set(x, y, z);
  if (f.pivot > 0) {
    _pv.set(f.dx * f.pivot, 0, f.dz * f.pivot);
    _p.add(_pv).sub(_pv.applyQuaternion(_r));
  }
  out.compose(
    _p,
    _q,
    _s.set(
      inst.scale * (inst.sx ?? 1),
      inst.scale * (inst.sy ?? 1),
      inst.scale * (inst.sz ?? 1),
    ),
  );
  return angle >= Math.PI / 2 && t > 1 / SLIDE_RATE + 0.6;
}

/** The `sand_spill` standing on the same spot as a burst drum (placed hidden beside it); undefined: the drum tips instead. */
function twinOf(
  inst: ScatterInstance,
  among: ScatterInstance[],
): ScatterInstance | undefined {
  return among.find(
    (i) =>
      i.asset === 'sand_spill' &&
      Math.abs(i.x - inst.x) < 0.05 &&
      Math.abs(i.z - inst.z) < 0.05,
  );
}

/** World matrix of a drum's spill `f.t` s after the hit; true once it lies still. */
function spillMatrix(
  f: Fall,
  ground: (x: number, z: number) => number,
  out: Matrix4,
): boolean {
  const { twin, inst, t } = f;
  if (!twin) return true;
  const s = f.slide * (1 - Math.exp(-SLIDE_RATE * t));
  const x = (f.sx = inst.x + f.dx * s);
  const z = (f.sz = inst.z + f.dz * s);
  const grow = Math.min(0.8, 0.4 + t * 3);
  _e.set(0, Math.atan2(f.dx, f.dz), 0);
  out.compose(
    _p.set(
      x,
      inst.y + (s > 0.01 ? ground(x, z) - ground(inst.x, inst.z) : 0),
      z,
    ),
    _q.setFromEuler(_e),
    _s.set(grow, grow, grow),
  );
  return t > 1 / SLIDE_RATE + 0.3;
}
