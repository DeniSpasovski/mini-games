import {
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';
import type { BufferAttribute } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { splitBy } from './car-gltf';
import { partMaterial } from './part-materials';
import type { CarWipers, WiperDef } from './types';

/**
 * Windscreen wipers that sweep: an imported model's own arms and blades (`model.wipers`) cut out of its parts at load,
 * or our own built on its glass (`build`: a model with none, or whose own are fused into the scuttle), turned about
 * their spindles (`WiperMotor`: a wipe now and then on dusty ground, steadily in the rain), and where
 * they sweep, for the windscreen's dust (engine/world-shading.ts `setCarWipers`).
 */

/**
 * A piece of the parts is a wiper's when all of it lies this close to the wipers' lines seen from above (`reach`), and
 * none of it further than DROP below the spindle's pivot (m).
 */
const REACH = 0.06;
const DROP = 0.1;
/** What lies within this of the scuttle (`scuttle`) is the scuttle's (m). */
const SCUTTLE = 0.006;

/** One wiper on its spindle (body space). */
export interface Wiper {
  pivot: Object3D;
  /** The pivot's frame without the turn (undoes whatever places the model in the body). */
  base: Matrix4;
  at: Vector3;
  axis: Vector3;
  /** The full sweep, radians, signed so that + turns the blade up the glass. */
  sweep: number;
  /** Parked in the middle of its sweep: it swings half of it each way. */
  centre: boolean;
  /** Geometry of our own (`build`: the arm and blade, the sheet under the scuttle), the car's to dispose of. */
  built: BufferGeometry[];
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
 * The wipers of `def` cut out of the parts in `obj` onto pivots in it, parked. `toBody` places `obj` in the car body
 * (a loaded model before it is added to the car: its own matrix; the body itself: none). Only whole pieces go (welded
 * at their shared corners), so the cowl and the bonnet beside a spindle stay where they are.
 */
export function cutWipers(
  obj: Object3D,
  def: CarWipers,
  toBody = new Matrix4(),
): Wiper[] {
  obj.updateMatrixWorld(true);
  const local = obj.matrixWorld.clone().invert();
  const lines = def.arms.map((a) => a.lines ?? []);
  const reachMax = def.reach ?? REACH;
  const meshes: Mesh[] = [];
  obj.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && def.parts.includes(m.userData.partName as string))
      meshes.push(m);
  });
  const pieces: Mesh[][] = def.arms.map(() => []);
  // The scuttle the wipers came off (plan x, z of its corners): the holes they leave in it are closed.
  const floor: number[] = [];
  const v = new Vector3();
  for (const m of meshes) {
    const frame = toBody.clone().multiply(local).multiply(m.matrixWorld);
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
    const at = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i)
        .applyMatrix4(frame)
        .toArray(at, i * 3);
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
    // Each piece's farthest corner from the nearest wiper's lines: whole pieces only.
    const reach = new Map<number, number>();
    for (let i = 0; i < pos.count; i++) {
      const r = root(corner[i]);
      let near = Infinity;
      for (let w = 0; w < lines.length; w++)
        near = Math.min(near, far[i * lines.length + w]);
      reach.set(r, Math.max(reach.get(r) ?? 0, near));
    }
    // A piece taken goes to the wipers triangle by triangle, each to the nearest one's lines (some models have the
    // wipers in one piece, where they touch).
    const owner = new Int8Array(tris).fill(-1);
    for (let t = 0; t < tris; t++) {
      if ((reach.get(root(corner[vert(t, 0)])) ?? Infinity) >= reachMax)
        continue;
      if (def.scuttle) {
        // A scuttle modelled in one piece with the wipers stays.
        const [y0, dz, bow] = def.scuttle;
        let x = 0;
        let y = 0;
        let z = 0;
        for (let k = 0; k < 3; k++) {
          x += at[vert(t, k) * 3] / 3;
          y += at[vert(t, k) * 3 + 1] / 3;
          z += at[vert(t, k) * 3 + 2] / 3;
        }
        if (y - (y0 + dz * z + bow * x * x) < SCUTTLE) {
          for (let k = 0; k < 3; k++)
            floor.push(at[vert(t, k) * 3], at[vert(t, k) * 3 + 2]);
          continue;
        }
      }
      let best = Infinity;
      for (let w = 0; w < lines.length; w++) {
        const d =
          far[vert(t, 0) * lines.length + w] +
          far[vert(t, 1) * lines.length + w] +
          far[vert(t, 2) * lines.length + w];
        if (d < best) {
          best = d;
          owner[t] = w;
        }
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
  const glass = def.build ? glassOf(obj, local, toBody) : [];
  const sheet =
    def.build &&
    def.scuttle &&
    floor.length &&
    scuttleSheet(def.scuttle, floor);
  if (sheet) {
    const m = new Mesh(sheet, partMaterial('trim')!);
    m.name = 'scuttle sheet';
    m.matrixAutoUpdate = false;
    m.matrix.copy(toBody).invert();
    obj.add(m);
  }
  def.arms.forEach((d, w) => {
    const built: BufferGeometry[] = w === 0 && sheet ? [sheet] : [];
    if (def.build) {
      // The model's own (fused) wipers go; ours take their place.
      for (const p of pieces[w]) p.removeFromParent();
      const g = buildWiper(d, glass);
      built.push(g);
      const m = new Mesh(g, partMaterial('trim')!);
      m.name = `wiper ${w}`;
      m.castShadow = true;
      m.receiveShadow = true;
      pieces[w] = [m];
    }
    if (!pieces[w].length) return;
    const pivot = new Object3D();
    pivot.name = `wiper ${w}`;
    pivot.userData.moves = true;
    pivot.matrixAutoUpdate = false;
    const base = toBody.clone().invert();
    pivot.matrix.copy(base);
    obj.add(pivot);
    pivot.updateMatrixWorld(true);
    // Ours are drawn in body space, in the pivot's frame as it is.
    for (const p of pieces[w]) {
      if (def.build) pivot.add(p);
      else pivot.attach(p);
    }
    out.push({
      built,
      pivot,
      base,
      at: new Vector3(...d.pivot),
      axis: new Vector3(...d.axis).normalize(),
      sweep: (upTheGlass(d) * d.sweep * Math.PI) / 180,
      centre: !!d.centre,
    });
  });
  return out;
}

/** The windscreen's triangles in body space (`glass` parts), to lay our own blades on. */
function glassOf(obj: Object3D, local: Matrix4, toBody: Matrix4): Vector3[] {
  const out: Vector3[] = [];
  obj.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || m.userData.partName !== 'glass') return;
    const frame = toBody.clone().multiply(local).multiply(m.matrixWorld);
    const g = m.geometry;
    const pos = g.getAttribute('position') as BufferAttribute;
    const n = g.index ? g.index.count : pos.count;
    for (let i = 0; i < n; i++)
      out.push(
        new Vector3()
          .fromBufferAttribute(pos, g.index ? g.index.getX(i) : i)
          .applyMatrix4(frame),
      );
  });
  return out;
}

/** The outermost point of the glass along `n` through `p` (both ways), or none. */
function glassAt(glass: Vector3[], p: Vector3, n: Vector3): Vector3 | null {
  const e1 = new Vector3();
  const e2 = new Vector3();
  const h = new Vector3();
  const s = new Vector3();
  const q = new Vector3();
  let best: number | null = null;
  for (let i = 0; i + 2 < glass.length; i += 3) {
    const a = glass[i];
    e1.subVectors(glass[i + 1], a);
    e2.subVectors(glass[i + 2], a);
    h.crossVectors(n, e2);
    const det = e1.dot(h);
    if (Math.abs(det) < 1e-12) continue;
    s.subVectors(p, a);
    const u = s.dot(h) / det;
    if (u < 0 || u > 1) continue;
    q.crossVectors(s, e1);
    const v = n.dot(q) / det;
    if (v < 0 || u + v > 1) continue;
    const t = e2.dot(q) / det;
    if (Math.abs(t) < 0.15 && (best === null || t > best)) best = t;
  }
  return best === null ? null : p.clone().addScaledVector(n, best);
}

/**
 * A bar along `path` (each point with its up `ups` and its width and height there), its foot on the path: four long
 * faces and the two ends.
 */
function bar(
  path: Vector3[],
  ups: Vector3[],
  width: (i: number) => number,
  height: (i: number) => number,
): BufferGeometry {
  const rings = path.map((p, i) => {
    const along = path[Math.min(i + 1, path.length - 1)]
      .clone()
      .sub(path[Math.max(i - 1, 0)])
      .normalize();
    const side = new Vector3()
      .crossVectors(ups[i], along)
      .normalize()
      .multiplyScalar(width(i) / 2);
    const up = ups[i].clone().multiplyScalar(height(i));
    return [
      p.clone().sub(side),
      p.clone().add(side),
      p.clone().add(side).add(up),
      p.clone().sub(side).add(up),
    ];
  });
  const out: number[] = [];
  const tri = (a: Vector3, b: Vector3, c: Vector3) =>
    out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  const quad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3) => {
    tri(a, b, c);
    tri(a, c, d);
  };
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < 4; k++) {
      const [a, b] = [rings[i][k], rings[i][(k + 1) % 4]];
      const [c, d] = [rings[i + 1][(k + 1) % 4], rings[i + 1][k]];
      quad(a, d, c, b);
    }
  const [f, l] = [rings[0], rings[rings.length - 1]];
  quad(f[0], f[1], f[2], f[3]);
  quad(l[3], l[2], l[1], l[0]);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * A dark sheet 1.5 cm under the scuttle (`scuttle`) over its plan (`floor`: x, z pairs), in 2 cm strips across the
 * car: where the wipers were joined to it, the scuttle has no surface of its own.
 */
function scuttleSheet(
  [y0, dz, bow]: [number, number, number],
  floor: number[],
): BufferGeometry | null {
  const STEP = 0.02;
  const span = new Map<number, [number, number]>();
  for (let i = 0; i < floor.length; i += 2) {
    const b = Math.round(floor[i] / STEP);
    const s = span.get(b);
    const z = floor[i + 1];
    if (s) {
      s[0] = Math.min(s[0], z);
      s[1] = Math.max(s[1], z);
    } else span.set(b, [z, z]);
  }
  const at = (x: number, z: number) =>
    new Vector3(x, y0 + dz * z + bow * x * x - 0.015, z);
  const out: number[] = [];
  for (const [b, [z0, z1]] of span) {
    const [xa, xb] = [(b - 0.5) * STEP, (b + 0.5) * STEP];
    // Facing up (+y): x to -x along the front edge, then back.
    const q = [
      at(xb, z0 - 0.01),
      at(xa, z0 - 0.01),
      at(xa, z1 + 0.01),
      at(xb, z1 + 0.01),
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) out.push(q[i].x, q[i].y, q[i].z);
  }
  if (!out.length) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}

/** Blade (frame over a rubber lip), arm and spindle cap, sizes in metres. */
const BLADE_W = 0.02;
const BLADE_H = 0.012;
const LIP_W = 0.005;
const LIP_H = 0.005;
const ARM_W = 0.016;
const ARM_H = 0.008;
const ARM_UP = 0.022;
const CAP_R = 0.017;
const CAP_H = 0.03;

/**
 * Our own wiper, parked (body space): a flat blade lying on the glass from end to end of `blade` (over its rubber
 * lip), an arm from the spindle's cap clipped to the blade's middle, a little above the glass all the way.
 */
function buildWiper(d: WiperDef, glass: Vector3[]): BufferGeometry {
  const n = new Vector3(...d.axis).normalize();
  const at = new Vector3(...d.pivot);
  const lay = (p: Vector3) => glassAt(glass, p, n) ?? p;
  const N = 14;
  const [[ax, az], [bx, bz]] = d.blade;
  const blade: Vector3[] = [];
  for (let i = 0; i <= N; i++)
    blade.push(
      lay(onGlass(d, ax + ((bx - ax) * i) / N, az + ((bz - az) * i) / N)),
    );
  const ups = blade.map(() => n);
  // Tapered to its ends, like a flat blade's end caps.
  const taper = (i: number) => 1 - 0.35 * Math.abs((2 * i) / N - 1) ** 4;
  const parts = [
    bar(
      blade,
      ups,
      () => LIP_W,
      () => LIP_H + 0.001,
    ),
    bar(
      blade.map((p) => p.clone().addScaledVector(n, LIP_H)),
      ups,
      (i) => BLADE_W * taper(i),
      (i) => BLADE_H * taper(i),
    ),
  ];
  // The arm: from the top of the cap to above the blade's middle, then down onto its clip.
  const clip = blade[N >> 1].clone().addScaledVector(n, LIP_H + BLADE_H);
  const from = at.clone().addScaledVector(n, CAP_H * 0.7);
  const M = 10;
  const arm: Vector3[] = [];
  for (let i = 0; i <= M; i++) {
    const p = from.clone().lerp(clip, i / M);
    const g = i < M && glassAt(glass, p, n);
    if (g && p.clone().sub(g).dot(n) < ARM_UP)
      p.copy(g).addScaledVector(n, ARM_UP);
    arm.push(p);
  }
  parts.push(
    bar(
      arm,
      arm.map(() => n),
      (i) => ARM_W - (0.005 * i) / arm.length,
      () => ARM_H,
    ),
  );
  const cap = new CylinderGeometry(CAP_R * 0.85, CAP_R, CAP_H, 14);
  cap.deleteAttribute('uv');
  cap.applyQuaternion(
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), n),
  );
  cap.translate(at.x, at.y, at.z);
  parts.push(cap.toNonIndexed());
  cap.dispose();
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

/**
 * The wipers at `t` of a wipe (0 parked, 0.5 at the top, 1 parked again): the crank's turn, smooth out of and into the
 * park and quickest mid-glass; one parked in the middle swings to one side and back through to the other.
 */
export function turnWipers(wipers: Wiper[], t: number): void {
  const m = new Matrix4();
  for (const w of wipers) {
    w.pivot.matrix
      .copy(w.base)
      .multiply(m.makeTranslation(w.at.x, w.at.y, w.at.z))
      .multiply(
        m.makeRotationAxis(
          w.axis,
          w.centre
            ? 0.5 * w.sweep * Math.sin(2 * Math.PI * t)
            : w.sweep * (0.5 - 0.5 * Math.cos(2 * Math.PI * t)),
        ),
      )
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
  // A blade modelled in one piece with its arm starts at the pivot: its inner end gives no direction there, so the
  // blade is taken as running straight out from the pivot.
  if (a.length() < 0.3 * b.length())
    a = b.clone().multiplyScalar(0.06 / b.length());
  const r0 = a.length();
  const r1 = b.length();
  let e = a.clone().normalize();
  const s = upTheGlass(d);
  let f = new Vector3().crossVectors(axis, e).multiplyScalar(s);
  if (d.centre) {
    // Its sweep starts half of it back from the park.
    const h = (d.sweep * Math.PI) / 360;
    [e, f] = [
      e.clone().multiplyScalar(Math.cos(h)).addScaledVector(f, -Math.sin(h)),
      f.clone().multiplyScalar(Math.cos(h)).addScaledVector(e, Math.sin(h)),
    ];
  }
  const phi = Math.atan2(b.dot(f), b.dot(e)) - Math.atan2(a.dot(f), a.dot(e));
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
 * returns how far through a wipe the blades are (`turnWipers`; 0 parked). A wipe once started runs to its end.
 */
export class WiperMotor {
  /** How far through the wipe (0..1), < 0 parked. */
  private t = -1;
  /** Time left before the next wipe on dust (s). */
  private wait = 0;
  /** A stroke started in the last update and takes this long (s), else undefined (its sound). */
  stroke?: number;

  reset(): void {
    this.t = -1;
    this.wait = 0;
  }

  update(dt: number, mode: 0 | 1 | 2 | 3): number {
    this.wait = Math.max(0, this.wait - dt);
    const length = mode === 3 ? WIPE_FAST : WIPE;
    this.stroke = undefined;
    if (this.t < 0 && mode > 0 && (mode >= 2 || this.wait <= 0)) {
      this.t = 0;
      this.stroke = length;
    }
    if (this.t < 0) return 0;
    this.t += dt / length;
    if (this.t >= 1) {
      if (mode >= 2) {
        this.t -= 1;
        this.stroke = length;
      } else {
        this.t = -1;
        this.wait = PAUSE_DUST;
        return 0;
      }
    }
    return this.t;
  }
}
