/**
 * Gives a car whose model is an empty shell an interior from another model of the same car, in its built GLB.
 *
 *   node scripts/car-model/glb-borrow-interior.mjs <car>/model.source.json        (the last step on the GLB)
 *
 * The `interior` block of model.source.json (x is always |x|, a box takes both sides):
 *
 *   clear    [{ material, x, y, z }]  our own loose pieces that lie whole in the box go: a dummy cabin, a sunroof's glass and frame
 *   close    [{ x, y, z }]  the opening of our body in the box is closed with a panel that carries on the skin around it
 *   source   the lending GLB (sources/, not in the repo)
 *   yawDeg, scale, offset   turn about y, one scale, then move: straight into the output's coordinates
 *   parts    [{ node, material, triangles? }]  that mesh node, simplified to about `triangles`, as part `material`
 *   shift    [{ x, y, z, by, fade }]  borrowed vertices in the box move by `by` (x: outwards), those up to `fade` m from it less
 *            and less: where the other car is wider or longer than ours and would poke through the glass or the skin
 *   lining   { from, boxes, inset, middle, material }  triangles of our own parts `from` with their centre in a box, turned
 *            inside out and moved `inset` m (or [[z, m], ...], even changes in between) towards the cabin's middle line (x 0,
 *            y `middle`): door cards, pillar trim and headliner in the shape of this body. A box may have its own `from`
 *            and `inset`. A step in the inset opens a crack.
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

/** How far a point is from a box (m, 0 inside); `x` counts on both sides. */
const outside = (box, x, y, z) =>
  Math.hypot(
    ...[
      [Math.abs(x), box.x],
      [y, box.y],
      [z, box.z],
    ].map(([v, [lo, hi]]) => Math.max(lo - v, 0, v - hi)),
  );

/** Moves the borrowed vertices the `shift` rules take. */
function shift({ pos }) {
  for (const rule of IN.shift ?? [])
    for (let v = 0; v < pos.length; v += 3) {
      const far = outside(rule, pos[v], pos[v + 1], pos[v + 2]);
      const share = rule.fade ? Math.max(0, 1 - far / rule.fade) : +(far === 0);
      const ease = share * share * (3 - 2 * share);
      pos[v] += Math.sign(pos[v]) * rule.by[0] * ease;
      pos[v + 1] += rule.by[1] * ease;
      pos[v + 2] += rule.by[2] * ease;
    }
}

const placeKey = (pos, v) =>
  [0, 1, 2].map((k) => Math.round(pos[v * 3 + k] * 1e4)).join();

/** Our own part without its loose pieces that lie whole in the box. */
function clear(part, box) {
  const { pos, index } = part;
  const at = new Map();
  const id = Array.from({ length: pos.length / 3 }, (_, v) => {
    const key = placeKey(pos, v);
    if (!at.has(key)) at.set(key, v);
    return at.get(key);
  });
  const up = id.map((_, v) => v);
  const root = (v) => {
    while (up[v] !== v) v = up[v] = up[up[v]];
    return v;
  };
  for (let t = 0; t < index.length; t += 3)
    for (const k of [1, 2]) up[root(id[index[t]])] = root(id[index[t + k]]);
  const stays = new Set();
  for (const v of index)
    if (outside(box, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]) > 0)
      stays.add(root(id[v]));
  part.index = index.filter((v) => stays.has(root(id[v])));
  console.log(
    `${part.name}: ${(index.length - part.index.length) / 3} triangles of loose pieces cleared`,
  );
}

/** Least squares fit of rows * c = values (normal equations). */
function solve(rows, values) {
  const n = rows[0].length;
  const m = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) =>
      rows.reduce((s, r, k) => s + r[i] * (j < n ? r[j] : values[k]), 0),
    ),
  );
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let r = i + 1; r < n; r++)
      if (Math.abs(m[r][i]) > Math.abs(m[best][i])) best = r;
    [m[i], m[best]] = [m[best], m[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = m[r][i] / m[i][i];
      for (let j = i; j <= n; j++) m[r][j] -= f * m[i][j];
    }
  }
  return m.map((r, i) => r[n] / r[i]);
}

/** Closes the one opening of our body in the box: a panel from its rim inwards, in the curve the rim's skin has. */
function close(part, box) {
  const { pos, nor, uv, index } = part;
  const edges = new Map();
  for (let t = 0; t < index.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [index[t + k], index[t + ((k + 1) % 3)]];
      edges.set(`${placeKey(pos, a)}|${placeKey(pos, b)}`, [a, b]);
    }
  const next = new Map();
  for (const [key, [a, b]] of edges) {
    const [from, to] = key.split('|');
    const inBox = [a, b].every(
      (v) => !outside(box, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]),
    );
    if (from !== to && inBox && !edges.has(`${to}|${from}`))
      next.set(from, { to, v: a });
  }
  const first = [...next.keys()][0];
  const rim = [];
  for (let k = first; rim.length === 0 || k !== first; k = next.get(k).to) {
    if (!next.has(k) || rim.length > next.size)
      throw new Error('close: the open edge is not a loop');
    rim.push(next.get(k).v);
  }
  if (rim.length !== next.size)
    throw new Error('close: more than one opening in the box');
  // Height over (x, z), fitted to the rim's points and slopes; what is left at the rim fades out inwards.
  const P = rim.map((v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]);
  const N = rim.map((v) => [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]]);
  const terms = (x, z) => [1, z, z * z, x * x, x * x * z, x ** 4];
  const dx = (x, z) => [0, 0, 0, 2 * x, 2 * x * z, 4 * x ** 3];
  const dz = (x, z) => [0, 1, 2 * z, 0, x * x, 0];
  const slope = 0.1; // a slope of 1 counts like 0.1 m of height
  const rows = [];
  const values = [];
  P.forEach(([x, y, z], i) => {
    rows.push(
      terms(x, z),
      ...[dx, dz].map((d) => d(x, z).map((c) => c * slope)),
    );
    values.push(y, (-N[i][0] / N[i][1]) * slope, (-N[i][2] / N[i][1]) * slope);
  });
  const c = solve(rows, values);
  const dot = (t) => t.reduce((s, a, i) => s + a * c[i], 0);
  const flat = P.map(([x, , z]) => [1, x, z]);
  const map = [0, 1].map((k) =>
    solve(
      flat,
      rim.map((v) => uv[v * 2 + k]),
    ),
  );
  const mid = [0, 2].map((k) => P.reduce((s, p) => s + p[k], 0) / P.length);
  const RINGS = 5;
  const newPos = [];
  const newNor = [];
  const newUv = [];
  const put = (x, y, z, n) => {
    const len = Math.hypot(...n);
    newPos.push(x, y, z);
    newNor.push(...n.map((a) => a / len));
    newUv.push(...map.map((m) => m[0] + m[1] * x + m[2] * z));
  };
  for (let r = 1; r < RINGS; r++) {
    const s = 1 - r / RINGS;
    P.forEach(([px, py, pz], i) => {
      const x = mid[0] + (px - mid[0]) * s;
      const z = mid[1] + (pz - mid[1]) * s;
      const rest = [
        N[i][0] / N[i][1] + dot(dx(px, pz)),
        N[i][2] / N[i][1] + dot(dz(px, pz)),
      ];
      put(x, dot(terms(x, z)) + (py - dot(terms(px, pz))) * s * s, z, [
        -dot(dx(x, z)) + rest[0] * s * s,
        1,
        -dot(dz(x, z)) + rest[1] * s * s,
      ]);
    });
  }
  const [cx, cz] = mid;
  put(cx, dot(terms(cx, cz)), cz, [-dot(dx(cx, cz)), 1, -dot(dz(cx, cz))]);
  const base = pos.length / 3;
  const n = rim.length;
  const at = (r, i) => (r === 0 ? rim[i % n] : base + (r - 1) * n + (i % n));
  const faces = [];
  // The rim runs along the skin's triangles, so the panel's run the other way.
  for (let i = 0; i < n; i++) {
    for (let r = 0; r < RINGS - 1; r++)
      faces.push(
        at(r, i + 1), at(r, i), at(r + 1, i),
        at(r, i + 1), at(r + 1, i), at(r + 1, i + 1),
      ); // prettier-ignore
    faces.push(at(RINGS - 1, i + 1), at(RINGS - 1, i), base + (RINGS - 1) * n);
  }
  part.pos = Float32Array.from([...pos, ...newPos]);
  part.nor = Float32Array.from([...nor, ...newNor]);
  part.uv = Float32Array.from([...uv, ...newUv]);
  part.index = Uint32Array.from([...index, ...faces]);
  const worst = Math.max(
    ...P.map(([x, y, z]) => Math.abs(y - dot(terms(x, z)))),
  );
  console.log(
    `${part.name}: opening of ${n} edges closed with ${faces.length / 3} triangles (curve within ${(worst * 1000).toFixed(1)} mm of the rim)`,
  );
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

// Our own parts, then the new ones.
const prims = out.json.meshes[out.json.nodes[0].mesh].primitives;
const parts = prims.map((p) => ({
  name: out.json.materials[p.material].name,
  material: p.material,
  pos: accessor(out, p.attributes.POSITION),
  nor: accessor(out, p.attributes.NORMAL),
  uv: accessor(out, p.attributes.TEXCOORD_0),
  index: Uint32Array.from(accessor(out, p.indices)),
}));
const ours = (name) => {
  const part = parts.find((p) => p.name === name);
  if (!part) throw new Error(`${cfg.output}: no part ${name}`);
  return part;
};
for (const rule of IN.clear ?? []) clear(ours(rule.material), rule);
for (const box of IN.close ?? []) close(ours('body'), box);

const groups = new Map();
const add = (material, mesh) => {
  if (!groups.has(material)) groups.set(material, []);
  groups.get(material).push(mesh);
};

const meshes = sourceMeshes(readGlb(IN.source));
for (const part of IN.parts) {
  const mesh = meshes.get(part.node);
  if (!mesh) throw new Error(`${IN.source}: no mesh node ${part.node}`);
  shift(mesh);
  const small = simplify(mesh, part.triangles);
  console.log(
    `${part.node}: ${mesh.index.length / 3} -> ${small.index.length / 3} triangles (${part.material})`,
  );
  add(part.material, small);
}

/** An inset: metres, or [[z, metres], ...] with even changes in between, so that no step opens along the car. */
function insetAt(inset, z) {
  if (typeof inset === 'number') return inset;
  const k = inset.findIndex(([at]) => at >= z);
  if (k <= 0) return inset[k < 0 ? inset.length - 1 : 0][1];
  const [[z0, a], [z1, b]] = [inset[k - 1], inset[k]];
  return a + ((b - a) * (z - z0)) / (z1 - z0);
}

if (IN.lining) {
  const L = IN.lining;
  const inPos = [];
  const inNor = [];
  const from = [
    ...new Set([...L.from, ...L.boxes.flatMap((b) => b.from ?? [])]),
  ];
  for (const name of from) {
    const { pos, nor, index } = ours(name);
    const boxes = L.boxes.filter((b) => (b.from ?? L.from).includes(name));
    for (let t = 0; t < index.length; t += 3) {
      const corners = [index[t], index[t + 2], index[t + 1]]; // turned inside out
      const centre = [0, 1, 2].map(
        (k) => corners.reduce((s, v) => s + pos[v * 3 + k], 0) / 3,
      );
      const box = boxes.find((b) => outside(b, ...centre) === 0);
      if (!box) continue;
      for (const v of corners) {
        // Towards the cabin's middle line, not along the normals: the walls of a panel gap would come out beside it.
        const dx = pos[v * 3];
        const dy = pos[v * 3 + 1] - L.middle;
        const by =
          insetAt(box.inset ?? L.inset, pos[v * 3 + 2]) / Math.hypot(dx, dy);
        inPos.push(dx - dx * by, pos[v * 3 + 1] - dy * by, pos[v * 3 + 2]);
        inNor.push(-nor[v * 3], -nor[v * 3 + 1], -nor[v * 3 + 2]);
      }
    }
  }
  const lining = simplify({
    pos: Float32Array.from(inPos),
    nor: Float32Array.from(inNor),
    index: Uint32Array.from({ length: inPos.length / 3 }, (_, k) => k),
  });
  console.log(`lining: ${lining.index.length / 3} triangles (${L.material})`);
  add(L.material, lining);
}

for (const [name, list] of groups) {
  const part = { name, pos: [], nor: [], index: [] };
  for (const m of list) {
    const base = part.pos.length / 3;
    for (const x of m.pos) part.pos.push(x);
    for (const x of m.nor) part.nor.push(x);
    for (const i of m.index) part.index.push(base + i);
  }
  part.uv = new Float32Array((part.pos.length / 3) * 2);
  part.material =
    out.json.materials.push({
      name,
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] },
    }) - 1;
  parts.push(part);
}

// Written anew, each part with only the vertices its triangles use.
const chunks = [];
let length = 0;
out.json.bufferViews = [];
out.json.accessors = [];
function put(array, type, componentType, bounds) {
  out.json.bufferViews.push({
    buffer: 0,
    byteOffset: length,
    byteLength: array.byteLength,
    target: type === 'SCALAR' ? 34963 : 34962,
  });
  const pad = (4 - (array.byteLength % 4)) % 4;
  chunks.push(
    Buffer.from(array.buffer, array.byteOffset, array.byteLength),
    Buffer.alloc(pad),
  );
  length += array.byteLength + pad;
  const a = {
    bufferView: out.json.bufferViews.length - 1,
    componentType,
    count: array.length / WIDTH[type],
    type,
  };
  if (bounds)
    for (const [key, pick] of [
      ['min', Math.min],
      ['max', Math.max],
    ])
      a[key] = [0, 1, 2].map((k) => {
        let m = array[k];
        for (let i = k; i < array.length; i += 3) m = pick(m, array[i]);
        return m;
      });
  return out.json.accessors.push(a) - 1;
}
prims.length = 0;
for (const { name, material, pos, nor, uv, index } of parts) {
  const used = new Map();
  for (const v of index) if (!used.has(v)) used.set(v, used.size);
  const pick = (from, n) => {
    const to = new Float32Array(used.size * n);
    for (const [v, i] of used)
      for (let k = 0; k < n; k++) to[i * n + k] = from[v * n + k];
    return to;
  };
  const wide = used.size > 65535;
  const attributes = {
    POSITION: put(pick(pos, 3), 'VEC3', 5126, true),
    NORMAL: put(pick(nor, 3), 'VEC3', 5126),
    TEXCOORD_0: put(pick(uv, 2), 'VEC2', 5126),
  };
  const faces = Array.from(index, (v) => used.get(v));
  prims.push({
    attributes,
    indices: put(
      (wide ? Uint32Array : Uint16Array).from(faces),
      'SCALAR',
      wide ? 5125 : 5123,
    ),
    material,
  });
  console.log(`${name}: ${index.length / 3} triangles`);
}

const bin = Buffer.concat(chunks);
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
