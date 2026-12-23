/**
 * Simplifies and packs the spectator cast of cast.py into src/games/rally/engine/people-cast.data.ts (+ .bin).
 *
 *   python3 scripts/people/cast.py <dir>
 *   node scripts/people/pack-cast.mjs <dir>
 *
 * Packed mesh (little endian): u32 vertices, u32 triangles, u32 bytes of the vertex stream, f32 lo[3], f32 size[3],
 * then the vertex and index streams in the meshopt codec. A vertex is 24 bytes: u16 position[3] (0..65535 across the
 * box), u8 zone (cloth: 1 = top, 2 = trousers) + 1 unused, u16 uv[2], i8 normal[3] (/127) + 1 unused, u8 bone[4], u8 weight[4] (/255). Indices are u16.
 * Pelvis frame: +Z forward, +Y up, +X the figure's left; bones as in engine/people-cast.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { dataBin } from '../data/data-bin.mjs';

const dir = process.argv[2];
const OUT = 'src/games/rally/engine/people-cast.data.ts';
const BONES = 15;
/** Bytes per vertex before compression (see the file comment). */
const STRIDE = 24;

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
MeshoptSimplifier.useExperimentalFeatures = true;

/** Triangles kept per part role: close up (LOD 0) and mid range (LOD 1). Roles with several parts share theirs. */
const BUDGET = {
  skin: [4600, 1300],
  cloth: [5200, 1600],
  hair: [1800, 1800],
  shoes: [900, 220],
  eyes: [180, 40],
  lashes: [120, 0],
  glasses: [350, 0],
  hat: [400, 150],
  headwear: [600, 200],
  vest: [1300, 420],
};

/** The order of the people in the file is the order of cast_list.py. */
const NAMES = [
  ...fs
    .readFileSync(new URL('./cast_list.py', import.meta.url), 'utf8')
    .matchAll(/^ {4}'(\w+)': (?:man|woman)\(/gm),
].map((m) => m[1]);

function read(name) {
  const meta = JSON.parse(
    fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'),
  );
  const bin = fs.readFileSync(path.join(dir, `${name}.bin`));
  const bytes = new Uint8Array(bin).buffer;
  let at = 0;
  const take = (Type, n) => {
    const a = new Type(bytes, at, n);
    at += n * 4;
    return a;
  };
  for (const p of meta.parts) {
    p.pos = take(Float32Array, p.verts * 3);
    p.nor = take(Float32Array, p.verts * 3);
    p.uv = take(Float32Array, p.verts * 2);
    p.w = take(Float32Array, p.verts * BONES);
    p.idx = take(Uint32Array, p.tris * 3);
  }
  return meta;
}

function simplify(part, tris) {
  if (part.tris <= tris) return part.idx;
  const attrs = new Float32Array(part.verts * 5);
  for (let i = 0; i < part.verts; i++) {
    attrs.set(part.uv.subarray(i * 2, i * 2 + 2), i * 5);
    attrs.set(part.nor.subarray(i * 3, i * 3 + 3), i * 5 + 2);
  }
  const [out] = MeshoptSimplifier.simplifyWithAttributes(
    part.idx,
    part.pos,
    3,
    attrs,
    5,
    [1.5, 1.5, 0.3, 0.3, 0.3],
    null,
    tris * 3,
    1,
    [],
  );
  return out;
}

/**
 * Which cloth is the top and which the trousers (for the spectators' colours): each shell of a garment by where it
 * lies (pelvis frame), one that spans both split at the waist.
 */
function zones(part) {
  const at = new Map();
  const id = [];
  const parent = [];
  for (let v = 0; v < part.verts; v++) {
    const k = [0, 1, 2]
      .map((c) => Math.round(part.pos[v * 3 + c] * 1e4))
      .join();
    if (!at.has(k)) at.set(k, parent.push(parent.length) - 1);
    id.push(at.get(k));
  }
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let t = 0; t < part.idx.length; t += 3)
    for (let e = 1; e < 3; e++)
      parent[root(id[part.idx[t + e]])] = root(id[part.idx[t]]);
  const span = new Map();
  for (let v = 0; v < part.verts; v++) {
    const r = root(id[v]);
    const y = part.pos[v * 3 + 1];
    const s = span.get(r) ?? [y, y];
    span.set(r, [Math.min(s[0], y), Math.max(s[1], y)]);
  }
  return Uint8Array.from({ length: part.verts }, (_, v) => {
    const [lo, hi] = span.get(root(id[v]));
    if (hi < 0.14) return 2;
    if (lo > -0.3) return 1;
    return part.pos[v * 3 + 1] < 0.06 ? 2 : 1;
  });
}

/** One level of a person: every part simplified to its share, joined into one mesh. */
function level(meta, lod) {
  const total = {};
  for (const p of meta.parts)
    total[p.role] = (total[p.role] ?? 0) + Math.max(p.tris, 1);
  const verts = [];
  const index = [];
  for (const p of meta.parts) {
    const tris = Math.round((BUDGET[p.role][lod] * p.tris) / total[p.role]);
    if (!tris) continue;
    const at = new Map();
    for (const v of simplify(p, tris)) {
      let j = at.get(v);
      if (j === undefined) {
        j = verts.length;
        at.set(v, j);
        verts.push([p, v]);
      }
      index.push(j);
    }
  }
  return { verts, index: Uint32Array.from(index) };
}

function pack({ verts, index }) {
  if (verts.length > 65535)
    throw new Error(`${verts.length} vertices do not fit a u16 index`);
  // Cache and fetch order: it draws faster and compresses better.
  const [remap, n] = MeshoptEncoder.reorderMesh(index, true, true);
  const ordered = [];
  for (let i = 0; i < verts.length; i++)
    if (remap[i] !== 0xffffffff) ordered[remap[i]] = verts[i];
  const lo = [1e9, 1e9, 1e9];
  const hi = [-1e9, -1e9, -1e9];
  for (const [p, v] of ordered)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p.pos[v * 3 + k]);
      hi[k] = Math.max(hi[k], p.pos[v * 3 + k]);
    }
  const size = hi.map((h, k) => Math.max(h - lo[k], 1e-6));
  const vertex = Buffer.alloc(n * STRIDE);
  ordered.forEach(([p, v], i) => {
    const at = i * STRIDE;
    for (let k = 0; k < 3; k++)
      vertex.writeUInt16LE(
        Math.round(((p.pos[v * 3 + k] - lo[k]) / size[k]) * 65535),
        at + k * 2,
      );
    vertex.writeUInt8(p.zone?.[v] ?? 0, at + 6);
    // Byte 7 stays zero; uv and the rest sit on 4-byte boundaries.
    for (let k = 0; k < 2; k++)
      vertex.writeUInt16LE(
        Math.round(Math.min(1, Math.max(0, p.uv[v * 2 + k])) * 65535),
        at + 8 + k * 2,
      );
    for (let k = 0; k < 3; k++)
      vertex.writeInt8(
        Math.round(Math.max(-1, Math.min(1, p.nor[v * 3 + k])) * 127),
        at + 12 + k,
      );
    const top = Array.from({ length: BONES }, (_, b) => [b, p.w[v * BONES + b]])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const sum = top.reduce((s, [, w]) => s + w, 0) || 1;
    const w = top.map(([, x]) => Math.round((x / sum) * 255));
    w[0] += 255 - w.reduce((s, x) => s + x, 0);
    for (let k = 0; k < 4; k++) {
      vertex.writeUInt8(top[k][0], at + 16 + k);
      vertex.writeUInt8(w[k], at + 20 + k);
    }
  });
  const vb = MeshoptEncoder.encodeVertexBuffer(vertex, n, STRIDE);
  const ib = MeshoptEncoder.encodeIndexBuffer(
    new Uint8Array(new Uint16Array(index).buffer),
    index.length,
    2,
  );
  const head = Buffer.alloc(36);
  head.writeUInt32LE(n, 0);
  head.writeUInt32LE(index.length / 3, 4);
  head.writeUInt32LE(vb.length, 8);
  [...lo, ...size].forEach((v, i) => head.writeFloatLE(v, 12 + i * 4));
  return Buffer.concat([head, vb, ib]).toString('base64');
}

/** The rim of one of the cars' wheels (its own mesh), for the wheel a crew member carries. */
function rim(file) {
  const glb = fs.readFileSync(file);
  const length = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + length).toString());
  const data = glb.subarray(20 + length + 8);
  const mesh = json.meshes.find((m) => m.name === 'rim').primitives[0];
  const view = (i) => {
    const a = json.accessors[i];
    const v = json.bufferViews[a.bufferView];
    const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const size = a.componentType === 5123 ? 2 : 4;
    const count = a.count * (a.type === 'VEC3' ? 3 : 1);
    return data.subarray(at, at + count * size);
  };
  const normals = view(mesh.attributes.NORMAL);
  const small = Buffer.alloc(normals.length / 4);
  for (let i = 0; i < small.length; i++)
    small.writeInt8(Math.round(normals.readFloatLE(i * 4) * 127), i);
  return `
/** A rally wheel's rim in unit wheel space (cars/shared/stl-wheel.ts): f32 positions, i8 normals, u16 indices. */
export const WHEEL_RIM = {
  position: '${view(mesh.attributes.POSITION).toString('base64')}',
  normal: '${small.toString('base64')}',
  index: '${view(mesh.indices).toString('base64')}',
};
`;
}

const round = (v) =>
  Array.isArray(v) ? v.map(round) : Math.round(v * 1e4) / 1e4;

let ts = `// Generated by scripts/people/cast.py + pack-cast.mjs from MakeHuman assets (THIRD-PARTY.md). Do not edit.
/** Joint positions of the rest pose (m, pelvis frame, the figure's left side; the right mirrors x). */
export interface CastJoints {
  /** Height of the pelvis above the soles. */
  hip: number;
  clav: [number, number, number];
  shoulder: [number, number, number];
  elbow: [number, number, number];
  wrist: [number, number, number];
  hipJ: [number, number, number];
  kneeJ: [number, number, number];
  ankleJ: [number, number, number];
  neck: [number, number, number];
  head: [number, number, number];
}
/** What the far stand-ins wear. */
export interface CastColors {
  skin: string;
  torso: string;
  legs: string;
  hair: string;
  shoes: string;
  hat?: string;
  shortSleeves: boolean;
}
export interface CastPerson {
  name: string;
  female: boolean;
  headwear: 'cap' | 'beanie' | null;
  joints: CastJoints;
  colors: CastColors;
  /** The texture atlas (WebP with alpha). */
  atlas: Uint8Array;
  /** Staff: where the team's / vest's colours go (WebP; red = top, green = legs, blue = trim, red + blue = accent). */
  mask?: Uint8Array;
  /** Packed meshes: close up, mid range. */
  lods: [Uint8Array, Uint8Array];
}

export const PEOPLE_CAST: CastPerson[] = [
`;
const report = [];
for (const name of NAMES) {
  const meta = read(name);
  for (const p of meta.parts) if (p.role === 'cloth') p.zone = zones(p);
  const lods = [level(meta, 0), level(meta, 1)];
  const atlas = fs.readFileSync(path.join(dir, `${name}.webp`));
  const maskFile = path.join(dir, `${name}.mask.webp`);
  const mask = fs.existsSync(maskFile)
    ? `\n    mask: '${fs.readFileSync(maskFile).toString('base64')}',`
    : '';
  const joints = Object.fromEntries(
    Object.entries(meta.joints).map(([k, v]) => [k, round(v)]),
  );
  ts += `  {
    name: '${name}',
    female: ${meta.female},
    headwear: ${meta.headwear ? `'${meta.headwear}'` : null},
    joints: ${JSON.stringify(joints)},
    colors: ${JSON.stringify(meta.colors)},
    atlas: '${atlas.toString('base64')}',${mask}
    lods: ['${pack(lods[0])}', '${pack(lods[1])}'],
  },
`;
  report.push(
    `${name} ${lods.map((l) => `${l.index.length / 3}/${l.verts.length}`).join(' ')}`,
  );
}
ts += '];\n';
ts += rim('public/models/cars/skoda_rally_wheel.glb');
fs.writeFileSync(OUT, ts);
dataBin(OUT);
console.log(report.join('\n'));
console.log(
  `${(fs.statSync(OUT.replace(/ts$/, 'bin')).size / 1e6).toFixed(2)} MB`,
);
