import { Matrix4, Mesh, Object3D, Vector3 } from 'three';
import type { BufferAttribute } from 'three';
import { splitBy } from './car-gltf';
import type { CarWipers, WiperDef } from './types';

/**
 * Windscreen wipers that sweep: an imported model's own arms and blades (`model.wipers`) cut out of its parts at load
 * and turned about their spindles (`WiperMotor`: a wipe now and then on dusty ground, steadily in the rain), and where
 * they sweep, for the windscreen's dust (engine/world-shading.ts `setCarWipers`).
 */

/**
 * A piece of the parts is a wiper's when all of it lies this close to the wiper's lines seen from above, and none of it
 * further than DROP below the spindle's pivot (m).
 */
const REACH = 0.06;
const DROP = 0.1;

/** One wiper on its spindle (body space). */
export interface Wiper {
  pivot: Object3D;
  /** The pivot's frame without the turn (undoes whatever places the model in the body). */
  base: Matrix4;
  at: Vector3;
  axis: Vector3;
  /** The full sweep, radians, signed so that + turns the blade up the glass. */
  sweep: number;
}

/** Distance from (x, z) to the nearest of `lines` (each a polyline in plan). */
function planDist(x: number, z: number, lines: [number, number][][]): number {
  let best = Infinity;
  for (const l of lines)
    for (let i = 0; i + 1 < l.length; i++) {
      const [ax, az] = l[i];
      const [bx, bz] = l[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.min(
        1,
        Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)),
      );
      best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
    }
  return best;
}

/** The point of the glass's plane through the pivot above (x, z) in plan. */
function onGlass(d: WiperDef, x: number, z: number): Vector3 {
  const [px, py, pz] = d.pivot;
  const [nx, ny, nz] = d.axis;
  return new Vector3(x, py - (nx * (x - px) + nz * (z - pz)) / ny, z);
}

/** Which way (+1 / -1) about the axis turns the blade up the glass (towards the back: -z). */
function upTheGlass(d: WiperDef): number {
  const at = new Vector3(...d.pivot);
  const axis = new Vector3(...d.axis).normalize();
  const [[ax, az], [bx, bz]] = d.blade;
  const mid = onGlass(d, (ax + bx) / 2, (az + bz) / 2).sub(at);
  const turned = mid.clone().applyAxisAngle(axis, 0.1);
  return turned.z < mid.z ? 1 : -1;
}

/**
 * The wipers of `def` cut out of `obj` (the loaded model before it is added to the car: its world space is the body's)
 * onto pivots in it, parked. Only whole pieces go (welded at their shared corners), so the cowl and the bonnet beside a
 * spindle stay where they are.
 */
export function cutWipers(obj: Object3D, def: CarWipers): Wiper[] {
  obj.updateMatrixWorld(true);
  const lines = def.arms.map((a): [number, number][][] => [
    a.arm,
    [...a.blade],
  ]);
  const meshes: Mesh[] = [];
  obj.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && def.parts.includes(m.userData.partName as string))
      meshes.push(m);
  });
  const pieces: Mesh[][] = def.arms.map(() => []);
  const v = new Vector3();
  for (const m of meshes) {
    const g = m.geometry;
    const pos = g.getAttribute('position') as BufferAttribute;
    const idx = g.index;
    const tris = (idx ? idx.count : pos.count) / 3;
    const vert = (t: number, k: number): number =>
      idx ? idx.getX(t * 3 + k) : t * 3 + k;
    // Corners welded by position (0.5 mm), then the pieces: triangles joined through shared corners.
    const weld = new Map<number, number>();
    const corner = new Int32Array(pos.count);
    const far = new Float32Array(pos.count * def.arms.length);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const key =
        ((Math.round(v.x * 2000) + 8192) * 16384 +
          Math.round(v.y * 2000) +
          8192) *
          16384 +
        Math.round(v.z * 2000) +
        8192;
      let c = weld.get(key);
      if (c === undefined) weld.set(key, (c = weld.size));
      corner[i] = c;
      // Seen from above; and nothing well below the spindle (the engine bay's parts under the scuttle are not the wiper's).
      for (let w = 0; w < lines.length; w++)
        far[i * lines.length + w] =
          v.y < def.arms[w].pivot[1] - DROP
            ? Infinity
            : planDist(v.x, v.z, lines[w]);
    }
    const parent = new Int32Array(weld.size).map((_, i) => i);
    const root = (a: number): number => {
      while (parent[a] !== a) a = parent[a] = parent[parent[a]];
      return a;
    };
    for (let t = 0; t < tris; t++) {
      const a = root(corner[vert(t, 0)]);
      parent[root(corner[vert(t, 1)])] = a;
      parent[root(corner[vert(t, 2)])] = a;
    }
    // Each piece's farthest corner from each wiper's lines.
    const reach = new Map<number, Float32Array>();
    for (let i = 0; i < pos.count; i++) {
      const r = root(corner[i]);
      let f = reach.get(r);
      if (!f) reach.set(r, (f = new Float32Array(lines.length)));
      for (let w = 0; w < lines.length; w++)
        f[w] = Math.max(f[w], far[i * lines.length + w]);
    }
    const owner = new Int8Array(tris).fill(-1);
    for (let t = 0; t < tris; t++) {
      const f = reach.get(root(corner[vert(t, 0)]));
      if (!f) continue;
      for (let w = 0; w < lines.length; w++)
        if (f[w] < REACH) {
          owner[t] = w;
          break;
        }
    }
    // splitBy numbers the triangles of the geometry as it is: after each cut, those it kept, in order.
    let kept = Array.from({ length: tris }, (_, t) => t);
    for (let w = 0; w < lines.length; w++) {
      const before = kept;
      const piece = splitBy(m, m.matrix, (_, t) => owner[before[t]] === w);
      if (!piece) continue;
      piece.userData.partName = m.userData.partName;
      piece.name = `wiper ${w}`;
      pieces[w].push(piece);
      kept = before.filter((t) => owner[t] !== w);
    }
  }
  const out: Wiper[] = [];
  def.arms.forEach((d, w) => {
    if (!pieces[w].length) return;
    const pivot = new Object3D();
    pivot.name = `wiper ${w}`;
    pivot.matrixAutoUpdate = false;
    const base = obj.matrix.clone().invert();
    pivot.matrix.copy(base);
    obj.add(pivot);
    pivot.updateMatrixWorld(true);
    for (const p of pieces[w]) pivot.attach(p);
    out.push({
      pivot,
      base,
      at: new Vector3(...d.pivot),
      axis: new Vector3(...d.axis).normalize(),
      sweep: (upTheGlass(d) * d.sweep * Math.PI) / 180,
    });
  });
  return out;
}

/** The wipers turned to `f` of their sweep (0 parked, 1 at the top). */
export function turnWipers(wipers: Wiper[], f: number): void {
  const m = new Matrix4();
  for (const w of wipers) {
    w.pivot.matrix
      .copy(w.base)
      .multiply(m.makeTranslation(w.at.x, w.at.y, w.at.z))
      .multiply(m.makeRotationAxis(w.axis, w.sweep * f))
      .multiply(m.makeTranslation(-w.at.x, -w.at.y, -w.at.z));
    w.pivot.matrixWorldNeedsUpdate = true;
  }
}

/**
 * Where a wiper sweeps, for the glass shader (engine/world-shading.ts `wsWiped`), columns: the pivot + the sweep
 * (radians, 0 = none), the axis + the blade's inner end's radius, the direction to that end parked + the outer end's
 * radius, the direction the blade sweeps (in the glass, square to the last) + the outer end's angle parked from the
 * inner's (radians, + up the sweep).
 */
export function wiperSweep(d: WiperDef): Matrix4 {
  const at = new Vector3(...d.pivot);
  const axis = new Vector3(...d.axis).normalize();
  const flat = (x: number, z: number): Vector3 => {
    const p = onGlass(d, x, z).sub(at);
    return p.addScaledVector(axis, -p.dot(axis));
  };
  let a = flat(...d.blade[0]);
  let b = flat(...d.blade[1]);
  if (a.length() > b.length()) [a, b] = [b, a];
  const r0 = a.length();
  const r1 = b.length();
  const e = a.clone().normalize();
  const s = upTheGlass(d);
  const f = new Vector3().crossVectors(axis, e).multiplyScalar(s);
  const phi = Math.atan2(b.dot(f), b.dot(e));
  const m = new Matrix4();
  // Column-major: elements[4 * column + row].
  m.elements.splice(
    0,
    16,
    at.x,
    at.y,
    at.z,
    (d.sweep * Math.PI) / 180,
    axis.x,
    axis.y,
    axis.z,
    r0,
    e.x,
    e.y,
    e.z,
    r1,
    f.x,
    f.y,
    f.z,
    phi,
  );
  return m;
}

/** Seconds per wipe (up and back): steady in the rain, quicker in a downpour; and the pause between wipes on dust. */
const WIPE = 1.1;
const WIPE_FAST = 0.8;
const PAUSE_DUST = 3.5;

/**
 * Runs the wipers: `update` once a frame with what the crew wants (0 off, 1 a wipe now and then, 2 steady, 3 fast);
 * returns how far up the sweep the blades are. A wipe once started runs to its end (the blades park at the bottom).
 */
export class WiperMotor {
  /** How far through the wipe (0..1), < 0 parked. */
  private t = -1;
  /** Time left before the next wipe on dust (s). */
  private wait = 0;

  reset(): void {
    this.t = -1;
    this.wait = 0;
  }

  update(dt: number, mode: 0 | 1 | 2 | 3): number {
    this.wait = Math.max(0, this.wait - dt);
    if (this.t < 0 && mode > 0 && (mode >= 2 || this.wait <= 0)) this.t = 0;
    if (this.t < 0) return 0;
    this.t += dt / (mode === 3 ? WIPE_FAST : WIPE);
    if (this.t >= 1) {
      if (mode >= 2) this.t -= 1;
      else {
        this.t = -1;
        this.wait = PAUSE_DUST;
        return 0;
      }
    }
    // The crank's turn: smooth out of and into the park, quickest mid-glass.
    return 0.5 - 0.5 * Math.cos(2 * Math.PI * this.t);
  }
}
