import { SPECTATOR_CAST } from '../catalog';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Matrix4,
  Vector3,
} from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { PEOPLE_CAST, type CastPerson } from '../../engine/people-cast.data';
import { dataView } from '../../../../shared/data-bin';
import {
  BONE,
  pose as poseBones,
  type BodyPose,
  type PosedBody,
  type PoseRig,
} from './people-body';

/**
 * The spectator cast (MakeHuman people, baked by scripts/people/cast.py + pack-cast.mjs; credits: THIRD-PARTY.md): each
 * one a clothed mesh with its own skin weights and one texture atlas, posed on the CPU like the other figures
 * (people-body.ts). Two bones the base bodies do not have, the collarbones, lift the shoulders with raised arms.
 */

await MeshoptDecoder.ready;

export const CAST_SIZE = SPECTATOR_CAST;
/** Who turns out on a cold day: the two jacket wearers of the everyday cast and the winter people. */
export const COLD_CAST: readonly number[] = PEOPLE_CAST.flatMap((p, i) =>
  p.name === 'jacket' ||
  p.name === 'hoodie' ||
  p.name === 'hoodman' ||
  p.name.startsWith('winter_')
    ? [i]
    : [],
);
export const castPerson = (i: number): CastPerson => PEOPLE_CAST[i];
/** A person by their name in scripts/people/cast_list.py (staff and children). */
export function castIndex(name: string): number {
  const i = PEOPLE_CAST.findIndex((p) => p.name === name);
  if (i < 0) throw new Error(`no cast person ${name}`);
  return i;
}

/** The left collarbone's index in `bones`, the right one follows it (after `BONE`). */
const CLAV_L = 13;
/** Bytes of a packed vertex (scripts/people/pack-cast.mjs). */
const STRIDE = 24;

interface CastMesh {
  n: number;
  pos: Float32Array;
  nor: Float32Array;
  uv: Uint16Array;
  index: Uint16Array;
  bone: Uint8Array;
  weight: Uint8Array;
  /** Cloth: 1 = top, 2 = trousers. */
  zone: Uint8Array;
}

const meshes = new Map<number, CastMesh>();

/** A person's unpacked mesh in their rest pose (also the printed shirts' canvas work). */
export function castMesh(i: number, lod: number): CastMesh {
  const key = i * 2 + lod;
  let m = meshes.get(key);
  if (m) return m;
  const u8 = PEOPLE_CAST[i].lods[lod];
  const dv = dataView(u8);
  const n = dv.getUint32(0, true);
  const nt = dv.getUint32(4, true);
  const vertexBytes = dv.getUint32(8, true);
  const lo = [12, 16, 20].map((o) => dv.getFloat32(o, true));
  const size = [24, 28, 32].map((o) => dv.getFloat32(o, true));
  const vertex = new Uint8Array(n * STRIDE);
  MeshoptDecoder.decodeVertexBuffer(
    vertex,
    n,
    STRIDE,
    u8.subarray(36, 36 + vertexBytes),
  );
  const indexBytes = new Uint8Array(nt * 6);
  MeshoptDecoder.decodeIndexBuffer(
    indexBytes,
    nt * 3,
    2,
    u8.subarray(36 + vertexBytes),
  );
  const v = new DataView(vertex.buffer);
  m = {
    n,
    pos: new Float32Array(n * 3),
    nor: new Float32Array(n * 3),
    uv: new Uint16Array(n * 2),
    index: new Uint16Array(indexBytes.buffer),
    bone: new Uint8Array(n * 4),
    weight: new Uint8Array(n * 4),
    zone: new Uint8Array(n),
  };
  for (let k = 0; k < n; k++) {
    const at = k * STRIDE;
    for (let c = 0; c < 3; c++) {
      m.pos[k * 3 + c] =
        lo[c] + (size[c] * v.getUint16(at + c * 2, true)) / 65535;
      m.nor[k * 3 + c] = v.getInt8(at + 12 + c) / 127;
    }
    m.zone[k] = v.getUint8(at + 6);
    m.uv[k * 2] = v.getUint16(at + 8, true);
    m.uv[k * 2 + 1] = v.getUint16(at + 10, true);
    for (let c = 0; c < 4; c++) {
      m.bone[k * 4 + c] = v.getUint8(at + 16 + c);
      m.weight[k * 4 + c] = v.getUint8(at + 20 + c);
    }
  }
  meshes.set(key, m);
  return m;
}

/** The joints of a person in the form `pose` takes (heights from the soles). */
function rigOf({ joints: j }: CastPerson): PoseRig {
  const up = ([x, y, z]: [number, number, number]): [
    number,
    number,
    number,
  ] => [x, y + j.hip, z];
  return {
    hip: j.hip,
    hipJ: up(j.hipJ),
    kneeJ: up(j.kneeJ),
    ankleJ: up(j.ankleJ),
    neck: [j.neck[1] + j.hip, j.neck[2]],
    shoulder: up(j.shoulder),
    elbow: up(j.elbow),
    wrist: up(j.wrist),
    head: up(j.head),
    chest: j.shoulder[1] + j.hip + 0.05,
  };
}

/** Bone matrices of a pose for a person: `pose` plus the collarbones, which carry the arms up with them. */
export function castPose(i: number, p: BodyPose): PosedBody & { eye: Vector3 } {
  const person = PEOPLE_CAST[i];
  const posed = poseBones(rigOf(person), p);
  // Between the eyes: a little under and well ahead of the head joint.
  const [, hy, hz] = person.joints.head;
  const eye = new Vector3(0, hy - 0.04, hz + 0.095).applyMatrix4(
    posed.bones[BONE.head],
  );
  const { clav, shoulder } = person.joints;
  for (const [k, side] of [
    [0, 1],
    [1, -1],
  ] as const) {
    // A hanging arm leaves the shoulder down, one held overhead shrugs it up ~20 deg.
    const raise = Math.min(1, Math.max(0, (p.arm[k].up.y + 0.4) / 1.4)) * 0.35;
    const root = new Vector3(clav[0] * side, clav[1], clav[2]);
    const local = new Matrix4()
      .makeTranslation(root.x, root.y, root.z)
      .multiply(new Matrix4().makeRotationZ(raise * side))
      .multiply(new Matrix4().makeTranslation(-root.x, -root.y, -root.z));
    posed.bones[CLAV_L + k] = p.lean.clone().multiply(local);
    // How far the shoulder joint moved: the arm and hand move with it.
    const joint = new Vector3(shoulder[0] * side, shoulder[1], shoulder[2]);
    const lift = joint
      .clone()
      .applyMatrix4(local)
      .applyMatrix4(p.lean)
      .sub(joint.applyMatrix4(p.lean));
    for (const b of [BONE.upL + k, BONE.foreL + k])
      posed.bones[b].premultiply(
        new Matrix4().makeTranslation(lift.x, lift.y, lift.z),
      );
    posed.hands[k].add(lift);
  }
  return { ...posed, eye };
}

/** What the arms of a low pose reach for: the knees under the forearms, the shins to hug, the ground behind. */
export type ArmRest = 'knees' | 'shins' | 'ground';

const X = new Vector3(1, 0, 0);

/**
 * Fits a low pose to this person's own build (fixed angles miss by a hand on half of them): the arms reach for `rest`,
 * and sitting, the legs tip until the heels and the seat are on the same ground.
 */
export function settleLimbs(
  i: number,
  lod: number,
  p: BodyPose,
  rest: ArmRest,
): void {
  restArms(i, p, rest);
  if (rest === 'knees') return;
  // Twice: the seat moves a little with the legs that tip.
  for (let n = 0; n < 2; n++) {
    const g = castGeometry(i, lod, castPose(i, p).bones);
    const pos = g.getAttribute('position');
    let seat = Infinity;
    let heel = Infinity;
    let reach = 0;
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k);
      const z = pos.getZ(k);
      if (z > -0.24 && z < 0.08) seat = Math.min(seat, y);
      else if (z > 0.42 && y < heel) [heel, reach] = [y, z];
    }
    if (!reach) return;
    const tip = Math.atan2(heel - seat, reach);
    for (const leg of p.leg) {
      leg.up.applyAxisAngle(X, tip);
      leg.low.applyAxisAngle(X, tip);
    }
  }
  restArms(i, p, rest);
}

/**
 * Bends the arms of `p` so the hands (left, right) are at `at`, elbows down and out (`elbowZ`: back or forward), as
 * near as the arm's length lets them.
 */
export function reachHands(
  i: number,
  p: BodyPose,
  at: [Vector3, Vector3],
  elbowZ: number,
): void {
  const { joints: j } = PEOPLE_CAST[i];
  for (const [k, side] of [
    [0, 1],
    [1, -1],
  ] as const) {
    const joint = ([x, y, z]: [number, number, number]): Vector3 =>
      new Vector3(x * side, y, z);
    const shoulder = joint(j.shoulder).applyMatrix4(p.lean);
    const a = joint(j.elbow).distanceTo(joint(j.shoulder));
    // The hand's middle sits past the wrist (people-body.ts `pose`).
    const b = joint(j.wrist).distanceTo(joint(j.elbow)) + 0.085;
    const to = at[k].clone().sub(shoulder);
    const d = Math.min(
      a + b - 0.005,
      Math.max(Math.abs(a - b) + 0.01, to.length()),
    );
    to.normalize();
    const cos = (a * a + d * d - b * b) / (2 * a * d);
    const out = new Vector3(0.6 * side, -1, elbowZ);
    out.addScaledVector(to, -out.dot(to)).normalize();
    const up = to
      .clone()
      .multiplyScalar(cos)
      .addScaledVector(out, Math.sqrt(Math.max(0, 1 - cos * cos)));
    const low = to.multiplyScalar(d).addScaledVector(up, -a).normalize();
    p.arm[k] = { up, low };
  }
}

/** Points the arms of `p` at `rest`. */
function restArms(i: number, p: BodyPose, rest: ArmRest): void {
  const { joints: j } = PEOPLE_CAST[i];
  const at = ([x, y, z]: [number, number, number], side: number): Vector3 =>
    new Vector3(x * side, y, z);
  for (const [k, side] of [
    [0, 1],
    [1, -1],
  ] as const) {
    const shoulder = at(j.shoulder, side).applyMatrix4(p.lean);
    const upper = at(j.elbow, side).distanceTo(at(j.shoulder, side));
    const hip = at(j.hipJ, side);
    const knee = p.leg[k].up
      .clone()
      .normalize()
      .applyAxisAngle(new Vector3(0, 1, 0), p.leg[k].turn ?? 0)
      .multiplyScalar(at(j.kneeJ, side).distanceTo(hip))
      .add(hip);
    let elbow: Vector3;
    let wrist: Vector3;
    if (rest === 'knees') {
      // Forearm over the knee, the hand hanging just inside and past it.
      elbow = knee.clone().add(new Vector3(0, 0.08, 0));
      wrist = knee.clone().add(new Vector3(-0.13 * side, -0.01, 0.14));
    } else if (rest === 'shins') {
      // Elbows outside the knees, hands meeting in front of the shins.
      elbow = knee.clone().add(new Vector3(0.1 * side, -0.06, -0.06));
      wrist = new Vector3(0.04 * side, knee.y - 0.13, knee.z + 0.11);
    } else {
      // Propped on straight arms behind the hips.
      wrist = new Vector3(shoulder.x * 1.4, -0.06, shoulder.z - 0.14);
      elbow = shoulder.clone().lerp(wrist, 0.5);
    }
    const up = elbow.sub(shoulder).normalize();
    const low = wrist.sub(shoulder.addScaledVector(up, upper)).normalize();
    p.arm[k] = { up, low };
  }
}

/**
 * The `headTurn` attribute of a posed figure (engine/people-skin-material.ts): the neck's x / z, and each vertex's
 * share of the head bone. `lean` = the torso's turn, `scale` = the figure's size.
 */
export function headTurnAttribute(
  i: number,
  lod: number,
  lean: Matrix4,
  scale: number,
): BufferAttribute {
  const m = castMesh(i, lod);
  const neck = new Vector3(...PEOPLE_CAST[i].joints.neck)
    .applyMatrix4(lean)
    .multiplyScalar(scale);
  const unit = (v: number): number => Math.round((v / 2) * 32767);
  const out = new Int16Array(m.n * 3);
  for (let k = 0; k < m.n; k++) {
    let head = 0;
    for (let c = 0; c < 4; c++)
      if (m.bone[k * 4 + c] === BONE.head) head += m.weight[k * 4 + c] / 255;
    out[k * 3] = unit(neck.x);
    out[k * 3 + 1] = unit(neck.z);
    out[k * 3 + 2] = Math.round(Math.min(1, head) * 32767);
  }
  return new BufferAttribute(out, 3, true);
}

/** Other colours for a person's top and trousers (absent = their own). */
export interface Wear {
  top?: string;
  legs?: string;
}

const luma = (c: Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/**
 * The `wear` attribute of a figure (engine/people-skin-material.ts): per vertex the new colour over the garment's own
 * brightness (1/32 scale), alpha = recoloured. Folds, seams and patterns stay, without a material per colour.
 */
export function wearAttribute(
  i: number,
  lod: number,
  wear: Wear = {},
): BufferAttribute {
  const m = castMesh(i, lod);
  const { colors } = PEOPLE_CAST[i];
  const of = (colour: string | undefined, own: string): number[] | null => {
    if (!colour) return null;
    const ref = Math.max(luma(new Color(own)), 0.012);
    const c = new Color(colour);
    return [c.r, c.g, c.b].map((v) =>
      Math.round(Math.min(1, v / ref / 32) * 65535),
    );
  };
  const by = [null, of(wear.top, colors.torso), of(wear.legs, colors.legs)];
  const out = new Uint16Array(m.n * 4);
  for (let k = 0; k < m.n; k++) {
    const tint = by[m.zone[k]];
    if (tint) out.set([...tint, 65535], k * 4);
  }
  return new BufferAttribute(out, 4, true);
}

/** The posed figure of a person at a level of detail (0 = close up, 1 = mid range), in the pelvis frame. */
export function castGeometry(
  i: number,
  lod: number,
  bones: Matrix4[],
): BufferGeometry {
  const m = castMesh(i, lod);
  const mat = bones.map((b) => b.elements);
  const pos = new Float32Array(m.n * 3);
  const nor = new Float32Array(m.n * 3);
  for (let k = 0; k < m.n; k++) {
    const x = m.pos[k * 3];
    const y = m.pos[k * 3 + 1];
    const z = m.pos[k * 3 + 2];
    const nx = m.nor[k * 3];
    const ny = m.nor[k * 3 + 1];
    const nz = m.nor[k * 3 + 2];
    let px = 0;
    let py = 0;
    let pz = 0;
    let qx = 0;
    let qy = 0;
    let qz = 0;
    for (let c = 0; c < 4; c++) {
      const w = m.weight[k * 4 + c] / 255;
      if (!w) continue;
      const e = mat[m.bone[k * 4 + c]];
      px += w * (e[0] * x + e[4] * y + e[8] * z + e[12]);
      py += w * (e[1] * x + e[5] * y + e[9] * z + e[13]);
      pz += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
      qx += w * (e[0] * nx + e[4] * ny + e[8] * nz);
      qy += w * (e[1] * nx + e[5] * ny + e[9] * nz);
      qz += w * (e[2] * nx + e[6] * ny + e[10] * nz);
    }
    const l = Math.hypot(qx, qy, qz) || 1;
    pos.set([px, py, pz], k * 3);
    nor.set([qx / l, qy / l, qz / l], k * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  // Copies: a worker hands these buffers over to the main thread.
  g.setAttribute('uv', new BufferAttribute(m.uv.slice(), 2, true));
  g.setIndex(new BufferAttribute(m.index.slice(), 1));
  return g;
}
