/**
 * Thins named parts of a built car GLB in place: fewer triangles where a part is flat or evenly shaded, by shape AND by what
 * its vertices carry (normals, UVs, COLOR_0, the glow in TEXCOORD_1). For parts made after stl-to-glb.mjs (lamp insides and
 * their glass, laid out on even grids).
 *
 *   node scripts/car-model/glb-thin-parts.mjs <car.glb> <part>=<error> [<part>=<error> ...]      error in millimetres
 *
 * Run it once, last: after the lamp script, before park-lods.mjs.
 */
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

const [file, ...rules] = process.argv.slice(2);
const errors = new Map(
  rules.map((r) => {
    const at = r.lastIndexOf('=');
    return [r.slice(0, at), Number(r.slice(at + 1)) / 1000];
  }),
);
if (!file || !errors.size || [...errors.values()].some((e) => !(e > 0)))
  throw new Error('usage: glb-thin-parts.mjs <car.glb> <part>=<error mm> ...');

/** An attribute's weight: metres of shape error that a change of 1 in it counts for. UVs are in metres (not the body's, which
 * lie in the livery atlas: thin that one in stl-to-glb.mjs). */
const WEIGHTS = {
  NORMAL: 0.0015,
  COLOR_0: 0.004,
  TEXCOORD_0: 1,
  TEXCOORD_1: 0.004,
};
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

const buf = fs.readFileSync(file);
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const bin = buf.subarray(28 + jsonLen);

/** A float or index accessor as a tightly packed copy. */
function read(index) {
  const a = json.accessors[index];
  const v = json.bufferViews[a.bufferView];
  const Type = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[
    a.componentType
  ];
  if (!Type || v.byteStride) throw new Error(`accessor ${index}: not packed`);
  const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const length = a.count * SIZE[a.type] * Type.BYTES_PER_ELEMENT;
  return new Type(Uint8Array.from(bin.subarray(start, start + length)).buffer);
}

await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures = true;

/** New contents of the accessors that change, by index. */
const written = new Map();
for (const p of json.meshes.flatMap((m) => m.primitives)) {
  const name = json.materials[p.material].name;
  const error = errors.get(name);
  if (!error) continue;
  errors.delete(name);
  const index = Uint32Array.from(read(p.indices));
  const position = read(p.attributes.POSITION);
  const count = position.length / 3;
  const parts = Object.keys(WEIGHTS)
    .filter((k) => p.attributes[k] !== undefined)
    .map((k) => ({
      weight: WEIGHTS[k],
      size: SIZE[json.accessors[p.attributes[k]].type],
      data: read(p.attributes[k]),
    }));
  const stride = parts.reduce((n, a) => n + a.size, 0);
  const attributes = new Float32Array(count * stride);
  let at = 0;
  for (const { data, size } of parts) {
    for (let i = 0; i < count; i++)
      for (let k = 0; k < size; k++)
        attributes[i * stride + at + k] = data[i * size + k];
    at += size;
  }
  // The simplifier measures against the part's own size: metres in, metres out.
  const scale = MeshoptSimplifier.getScale(position, 3);
  const weights = parts.flatMap((a) => Array(a.size).fill(a.weight / scale));
  const [small] = MeshoptSimplifier.simplifyWithAttributes(
    index,
    position,
    3,
    attributes,
    stride,
    weights,
    null,
    0,
    error / scale,
    ['LockBorder'],
  );
  const used = new Map();
  const next = small.map((i) => {
    if (!used.has(i)) used.set(i, used.size);
    return used.get(i);
  });
  written.set(p.indices, next);
  json.accessors[p.indices].componentType = 5125; // `next` is 32 bit
  for (const attribute of Object.values(p.attributes)) {
    const size = SIZE[json.accessors[attribute].type];
    const from = read(attribute);
    const to = new Float32Array(used.size * size);
    for (const [i, n] of used)
      to.set(from.subarray(i * size, (i + 1) * size), n * size);
    written.set(attribute, to);
  }
  console.log(`${name}: ${index.length / 3} -> ${small.length / 3} triangles`);
}
if (errors.size) throw new Error(`no part ${[...errors.keys()].join(', ')}`);

// Every accessor again, one after the other.
const chunks = [];
let length = 0;
const views = [];
json.accessors.forEach((a, i) => {
  const data = written.get(i) ?? read(i);
  const { target } = json.bufferViews[a.bufferView];
  views.push({
    buffer: 0,
    byteOffset: length,
    byteLength: data.byteLength,
    ...(target && { target }),
  });
  if (written.has(i)) {
    const size = SIZE[a.type];
    a.count = data.length / size;
    if (a.min)
      for (let k = 0; k < size; k++) {
        const own = data.filter((_, n) => n % size === k);
        a.min[k] = own.reduce((x, y) => Math.min(x, y));
        a.max[k] = own.reduce((x, y) => Math.max(x, y));
      }
  }
  a.bufferView = i;
  delete a.byteOffset;
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  chunks.push(bytes, Buffer.alloc(-bytes.length & 3));
  length += bytes.length + (-bytes.length & 3);
});
json.bufferViews = views;
json.buffers[0].byteLength = length;
let head = Buffer.from(JSON.stringify(json));
head = Buffer.concat([head, Buffer.alloc(-head.length & 3, 0x20)]);
const u32 = (...v) => Buffer.from(Uint32Array.from(v).buffer);
fs.writeFileSync(
  file,
  Buffer.concat([
    u32(0x46546c67, 2, 28 + head.length + length, head.length, 0x4e4f534a),
    head,
    u32(length, 0x004e4942),
    ...chunks,
  ]),
);
