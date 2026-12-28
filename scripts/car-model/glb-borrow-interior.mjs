/**
 * Gives a car whose model is an empty shell an interior from another model of the same car, in its built GLB.
 *
 *   node scripts/car-model/glb-borrow-interior.mjs <car>/model.source.json        (the last step on the GLB)
 *
 * The `interior` block of model.source.json:
 *
 *   source   the lending GLB (sources/, not in the repo)
 *   yawDeg, scale, offset   turn about y, one scale, then move: straight into the output's coordinates
 *   parts    [{ node, material, triangles? }]  that mesh node, simplified to about `triangles`, as part `material`
 *   lining   { x, y, z, inset, material }  our own body triangles with their centre in the box (|x| up to x), turned inside
 *            out and moved `inset` m inwards: door cards, pillar trim and headliner in the shape of this body
 *
 * Writes the same GLB with one more primitive per material. It does not run twice on one file.
 */
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const IN = cfg.interior;

function readGlb(file) {
  const d = fs.readFileSync(file);
  const len = d.readUInt32LE(12);
  const json = JSON.parse(d.subarray(20, 20 + len).toString('utf8'));
  return { json, bin: d.subarray(28 + len) };
}

const SIZE = {
  5121: Uint8Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function accessor({ json, bin }, i) {
  const a = json.accessors[i];
  const view = json.bufferViews[a.bufferView];
  const Type = SIZE[a.componentType];
  const n = WIDTH[a.type];
  const step = view.byteStride || n * Type.BYTES_PER_ELEMENT;
  const start = (view.byteOffset || 0) + (a.byteOffset || 0);
  const out = new Type(a.count * n);
  for (let v = 0; v < a.count; v++) {
    const at = start + v * step;
    out.set(
      new Type(
        bin.buffer.slice(
          bin.byteOffset + at,
          bin.byteOffset + at + n * Type.BYTES_PER_ELEMENT,
        ),
      ),
      v * n,
    );
  }
  return out;
}

/** 4 x 4 column-major product a * b. */
function mul(a, b) {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
}

function matrixOf(node) {
  if (node.matrix) return node.matrix;
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ]; // prettier-ignore
}

/** The meshes of a source model by node name, in the output's coordinates. */
function sourceMeshes(src) {
  const cos = Math.cos((IN.yawDeg * Math.PI) / 180);
  const sin = Math.sin((IN.yawDeg * Math.PI) / 180);
  const turn = (x, z) => [x * cos + z * sin, -x * sin + z * cos];
  const meshes = new Map();
  const walk = (i, parent) => {
    const node = src.json.nodes[i];
    const m = mul(parent, matrixOf(node));
    if (node.mesh !== undefined) {
      for (const prim of src.json.meshes[node.mesh].primitives) {
        const p = accessor(src, prim.attributes.POSITION);
        const n = accessor(src, prim.attributes.NORMAL);
        const pos = new Float32Array(p.length);
        const nor = new Float32Array(p.length);
        for (let v = 0; v < p.length; v += 3) {
          const world = [0, 1, 2].map(
            (r) =>
              m[r] * p[v] +
              m[4 + r] * p[v + 1] +
              m[8 + r] * p[v + 2] +
              m[12 + r],
          );
          // Normals go through the cofactor matrix, so a squashed node keeps them square to its faces.
          const col = [0, 1, 2].map((c) => [
            m[c * 4],
            m[c * 4 + 1],
            m[c * 4 + 2],
          ]);
          const cross = (a, b) => [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
          ];
          const cof = [
            cross(col[1], col[2]),
            cross(col[2], col[0]),
            cross(col[0], col[1]),
          ];
          const dir = [0, 1, 2].map(
            (r) =>
              cof[0][r] * n[v] + cof[1][r] * n[v + 1] + cof[2][r] * n[v + 2],
          );
          const len = Math.hypot(...dir) || 1;
          const [x, z] = turn(world[0] * IN.scale, world[2] * IN.scale);
          pos.set(
            [
              x + IN.offset[0],
              world[1] * IN.scale + IN.offset[1],
              z + IN.offset[2],
            ],
            v,
          );
          const [nx, nz] = turn(dir[0] / len, dir[2] / len);
          nor.set([nx, dir[1] / len, nz], v);
        }
        const index =
          prim.indices === undefined
            ? Uint32Array.from({ length: p.length / 3 }, (_, k) => k)
            : Uint32Array.from(accessor(src, prim.indices));
        meshes.set(node.name, { pos, nor, index });
      }
    }
    for (const c of node.children ?? []) walk(c, m);
  };
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const i of src.json.scenes[src.json.scene ?? 0].nodes) walk(i, identity);
  return meshes;
}

/** Joins vertices that sit at one place with one normal, then simplifies to about `triangles`. */
function simplify({ pos, nor, index }, triangles) {
  const seen = new Map();
  const outPos = [];
  const outNor = [];
  const remap = new Uint32Array(pos.length / 3);
  for (let v = 0; v < remap.length; v++) {
    const key = [0, 1, 2]
      .map(
        (k) =>
          `${Math.round(pos[v * 3 + k] * 2e4)},${Math.round(nor[v * 3 + k] * 8)}`,
      )
      .join();
    let id = seen.get(key);
    if (id === undefined) {
      id = outPos.length / 3;
      seen.set(key, id);
      outPos.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      outNor.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]);
    }
    remap[v] = id;
  }
  let idx = index.map((i) => remap[i]);
  const P = Float32Array.from(outPos);
  if (triangles && idx.length > triangles * 3)
    idx = MeshoptSimplifier.simplify(idx, P, 3, triangles * 3, 0.02)[0];
  return { pos: P, nor: Float32Array.from(outNor), index: idx };
}

const out = readGlb(cfg.output);
const extras = (out.json.asset.extras ??= {});
if (extras.borrowedInterior)
  throw new Error(`${cfg.output} already has its interior`);
extras.borrowedInterior = true;

await MeshoptSimplifier.ready;
const groups = new Map();
const add = (material, mesh) => {
  if (!groups.has(material)) groups.set(material, []);
  groups.get(material).push(mesh);
};

const meshes = sourceMeshes(readGlb(IN.source));
for (const part of IN.parts) {
  const mesh = meshes.get(part.node);
  if (!mesh) throw new Error(`${IN.source}: no mesh node ${part.node}`);
  const small = simplify(mesh, part.triangles);
  console.log(
    `${part.node}: ${mesh.index.length / 3} -> ${small.index.length / 3} triangles (${part.material})`,
  );
  add(part.material, small);
}

if (IN.lining) {
  const L = IN.lining;
  const mesh = out.json.meshes[out.json.nodes[0].mesh];
  const body = mesh.primitives.find(
    (p) => out.json.materials[p.material].name === 'body',
  );
  const pos = accessor(out, body.attributes.POSITION);
  const nor = accessor(out, body.attributes.NORMAL);
  const index = accessor(out, body.indices);
  const inPos = [];
  const inNor = [];
  for (let t = 0; t < index.length; t += 3) {
    const corners = [index[t], index[t + 2], index[t + 1]]; // turned inside out
    const centre = [0, 1, 2].map(
      (k) => corners.reduce((s, v) => s + pos[v * 3 + k], 0) / 3,
    );
    if (
      Math.abs(centre[0]) > L.x ||
      centre[1] < L.y[0] ||
      centre[1] > L.y[1] ||
      centre[2] < L.z[0] ||
      centre[2] > L.z[1]
    )
      continue;
    for (const v of corners) {
      inPos.push(
        ...[0, 1, 2].map((k) => pos[v * 3 + k] - nor[v * 3 + k] * L.inset),
      );
      inNor.push(-nor[v * 3], -nor[v * 3 + 1], -nor[v * 3 + 2]);
    }
  }
  const soup = {
    pos: Float32Array.from(inPos),
    nor: Float32Array.from(inNor),
    index: Uint32Array.from({ length: inPos.length / 3 }, (_, k) => k),
  };
  const lining = simplify(soup);
  console.log(`lining: ${lining.index.length / 3} triangles (${L.material})`);
  add(L.material, lining);
}

const chunks = [out.bin];
let length = out.bin.length;
function view(array, target) {
  const pad = (4 - (length % 4)) % 4;
  chunks.push(
    Buffer.alloc(pad),
    Buffer.from(array.buffer, array.byteOffset, array.byteLength),
  );
  length += pad;
  out.json.bufferViews.push({
    buffer: 0,
    byteOffset: length,
    byteLength: array.byteLength,
    target,
  });
  length += array.byteLength;
  return out.json.bufferViews.length - 1;
}
function accessorFor(array, type, componentType, target, bounds) {
  const a = {
    bufferView: view(array, target),
    componentType,
    count: array.length / WIDTH[type],
    type,
  };
  if (bounds) {
    a.min = [0, 1, 2].map((k) =>
      array.reduce((m, x, i) => (i % 3 === k ? Math.min(m, x) : m), Infinity),
    );
    a.max = [0, 1, 2].map((k) =>
      array.reduce((m, x, i) => (i % 3 === k ? Math.max(m, x) : m), -Infinity),
    );
  }
  out.json.accessors.push(a);
  return out.json.accessors.length - 1;
}

for (const [name, list] of groups) {
  // Only the vertices the triangles still use.
  const pos = [];
  const nor = [];
  const index = [];
  for (const m of list) {
    const used = new Map();
    for (const i of m.index) {
      let id = used.get(i);
      if (id === undefined) {
        id = pos.length / 3;
        used.set(i, id);
        pos.push(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]);
        nor.push(m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2]);
      }
      index.push(id);
    }
  }
  out.json.materials.push({
    name,
    pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] },
  });
  out.json.meshes[out.json.nodes[0].mesh].primitives.push({
    attributes: {
      POSITION: accessorFor(Float32Array.from(pos), 'VEC3', 5126, 34962, true),
      NORMAL: accessorFor(Float32Array.from(nor), 'VEC3', 5126, 34962),
      TEXCOORD_0: accessorFor(
        new Float32Array((pos.length / 3) * 2),
        'VEC2',
        5126,
        34962,
      ),
    },
    indices: accessorFor(Uint32Array.from(index), 'SCALAR', 5125, 34963),
    material: out.json.materials.length - 1,
  });
  console.log(`${name}: ${index.length / 3} triangles`);
}

const bin = Buffer.concat([...chunks, Buffer.alloc((4 - (length % 4)) % 4)]);
out.json.buffers[0].byteLength = bin.length;
let json = Buffer.from(JSON.stringify(out.json));
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const head = (...words) => Buffer.from(Uint32Array.from(words).buffer);
fs.writeFileSync(
  cfg.output,
  Buffer.concat([
    head(0x46546c67, 2, 28 + json.length + bin.length),
    head(json.length, 0x4e4f534a),
    json,
    head(bin.length, 0x004e4942),
    bin,
  ]),
);
console.log(`wrote ${cfg.output}`);
