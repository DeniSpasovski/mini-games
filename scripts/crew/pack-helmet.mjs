/**
 * Simplifies the helmet parts of helmet.py into src/games/rally/engine/crew-helmet.data.ts (+ .bin).
 *
 *   python3 scripts/crew/helmet.py racing_helmet.glb <dir>
 *   node scripts/crew/pack-helmet.mjs <dir>
 *
 * Per part and level: f32 positions, i8 normals (/127), u16 indices; head frame (crew-helmet.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import { dataBin } from '../data/data-bin.mjs';

const dir = process.argv[2];
const OUT = 'src/games/rally/engine/crew-helmet.data.ts';
/** The visor is rebuilt as a sheet of this many columns round the head by rows up it: close up, mid range. */
const VISOR = [
  [41, 4],
  [21, 3],
];
/** Triangles: close up, mid range (0 = left out). */
const BUDGET = {
  shell: [2600, 1150],
  vents: [200, 200],
  hinges: [190, 32],
};

await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures = true;
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'helmet.json'), 'utf8'));
const bytes = new Uint8Array(fs.readFileSync(path.join(dir, 'helmet.bin')))
  .buffer;
let at = 0;
const take = (Type, n) => {
  const a = new Type(bytes, at, n);
  at += n * 4;
  return a;
};

/** One point per place: the seams of the model's normals would hold the edges apart. */
function welded(pos, idx) {
  const first = new Map();
  return Uint32Array.from(idx, (v) => {
    const key = `${pos[v * 3].toFixed(4)},${pos[v * 3 + 1].toFixed(4)},${pos[v * 3 + 2].toFixed(4)}`;
    if (!first.has(key)) first.set(key, v);
    return first.get(key);
  });
}

function pack(pos, nor, index) {
  const used = new Map();
  const verts = [];
  const idx = Uint16Array.from(index, (v) => {
    let j = used.get(v);
    if (j === undefined) {
      j = verts.length;
      used.set(v, j);
      verts.push(v);
    }
    return j;
  });
  const p = new Float32Array(verts.length * 3);
  const n = new Int8Array(verts.length * 3);
  verts.forEach((v, i) => {
    for (let k = 0; k < 3; k++) {
      p[i * 3 + k] = pos[v * 3 + k];
      n[i * 3 + k] = Math.round(nor[v * 3 + k] * 127);
    }
  });
  const b64 = (a) => Buffer.from(a.buffer).toString('base64');
  return {
    tris: idx.length / 3,
    text: `{ position: '${b64(p)}', normal: '${b64(n)}', index: '${b64(idx)}' }`,
  };
}

/** How far the visor's edges run on under the lips of the brow and the chin bar (m). */
const TUCK = 0.0025;
/** How far under the visor the shell and the vents stay, and how far through it they may be to count (m). */
const CLEAR = 0.0015;
const THROUGH = 0.012;

/**
 * Where the ray from the helmet's axis through point `q` leaves a mesh: the farthest hit's distance from the axis, and
 * in `hit.face` (where given) the triangle there.
 */
function reach(q, pos, idx, hit) {
  const r = Math.hypot(q[0], q[2]);
  const d = [q[0] / r, 0, q[2] / r];
  let far = 0;
  for (let f = 0; f < idx.length; f += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => {
      const v = idx[f + k] * 3;
      return [pos[v], pos[v + 1] - q[1], pos[v + 2]];
    });
    const e1 = b.map((x, k) => x - a[k]);
    const e2 = c.map((x, k) => x - a[k]);
    const h = [
      d[1] * e2[2] - d[2] * e2[1],
      d[2] * e2[0] - d[0] * e2[2],
      d[0] * e2[1] - d[1] * e2[0],
    ];
    const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(det) < 1e-12) continue;
    const u = -(a[0] * h[0] + a[1] * h[1] + a[2] * h[2]) / det;
    if (u < 0 || u > 1) continue;
    const t = [-a[0], -a[1], -a[2]];
    const g = [
      t[1] * e1[2] - t[2] * e1[1],
      t[2] * e1[0] - t[0] * e1[2],
      t[0] * e1[1] - t[1] * e1[0],
    ];
    const v = (d[0] * g[0] + d[1] * g[1] + d[2] * g[2]) / det;
    if (v < 0 || u + v > 1) continue;
    const at = (e2[0] * g[0] + e2[1] * g[1] + e2[2] * g[2]) / det;
    if (at <= far) continue;
    far = at;
    if (hit) hit.face = f;
  }
  return far;
}

/** The triangles of a mesh that a ray from the axis towards `phi` can meet at all: the rest need not be tried. */
function towards(mesh, phi) {
  const keep = [];
  for (let f = 0; f < mesh.index.length; f += 3) {
    const d = [0, 1, 2].map((k) => {
      const v = mesh.index[f + k] * 3;
      const a = Math.atan2(mesh.pos[v], mesh.pos[v + 2]) - phi;
      return Math.atan2(Math.sin(a), Math.cos(a));
    });
    const lo = Math.min(...d);
    const hi = Math.max(...d);
    if (lo <= 0.001 && hi >= -0.001 && hi - lo < Math.PI)
      keep.push(mesh.index[f], mesh.index[f + 1], mesh.index[f + 2]);
  }
  return { pos: mesh.pos, index: keep };
}

/**
 * The visor as a clean sheet: per direction round the head, from its lower to its upper edge as far as it shows - in
 * front of the `others` - on its outer face; its edges run on just under the lips of the brow and the chin bar. A triangle
 * simplifier rounds off the outline, which then hangs over the vents. The columns go where the outline and the curve
 * need them most.
 */
function sheet(pos, idx, others, cols, rows) {
  const seen = new Map();
  const slices = (phi) => {
    if (!seen.has(phi))
      seen.set(
        phi,
        [{ pos, index: idx }, ...others].map((m) => towards(m, phi)),
      );
    return seen.get(phi);
  };
  const hit = (mesh, phi, y) =>
    reach([Math.sin(phi) * 0.2, y, Math.cos(phi) * 0.2], mesh.pos, mesh.index);
  const out = (phi, y) => hit(slices(phi)[0], phi, y);
  const STEP = 0.0005;
  const fine = [];
  for (let phi = -Math.PI * 0.75; phi <= Math.PI * 0.75; phi += 0.008) {
    let lo;
    let hi;
    let run = 0;
    for (let y = -0.06; y <= 0.1; y += STEP) {
      const r = out(phi, y);
      const shows =
        r &&
        slices(phi)
          .slice(1)
          .every((o) => hit(o, phi, y) < r);
      run = shows ? run + 1 : 0;
      // A few steps in a row: a speck of the shell showing through is not an edge.
      if (run < 6) continue;
      lo ??= y - 5 * STEP - TUCK;
      hi = y + TUCK;
    }
    if (lo !== undefined && hi - lo > 0.004)
      fine.push({ phi, lo, hi, r: out(phi, (lo + hi) / 2) });
  }
  // Where the shell all but touches the visor its edge comes out ragged: each value is the middle one of its neighbours.
  const raw = fine.map((f) => ({ ...f }));
  fine.forEach((f, i) => {
    const near = raw.slice(Math.max(0, i - 4), i + 5);
    for (const k of ['lo', 'hi', 'r'])
      f[k] = near.map((n) => n[k]).sort((a, b) => a - b)[near.length >> 1];
  });
  // Most columns evenly round the head (a flat one would cut inside the curve), the rest where the outline turns.
  const even = Math.round(cols * 0.7);
  const chosen = [
    ...new Set(
      Array.from({ length: even }, (_, i) =>
        Math.round((i * (fine.length - 1)) / (even - 1)),
      ),
    ),
  ];
  while (chosen.length < cols) {
    let worst = 0;
    let at = -1;
    for (let c = 0; c + 1 < chosen.length; c++) {
      const a = fine[chosen[c]];
      const b = fine[chosen[c + 1]];
      for (let i = chosen[c] + 1; i < chosen[c + 1]; i++) {
        const t = (fine[i].phi - a.phi) / (b.phi - a.phi);
        const off = Math.max(
          ...['lo', 'hi', 'r'].map((k) =>
            Math.abs(fine[i][k] - (a[k] + (b[k] - a[k]) * t)),
          ),
        );
        if (off > worst) [worst, at] = [off, i];
      }
    }
    if (at < 0) break;
    chosen.push(at);
    chosen.sort((a, b) => a - b);
  }
  const at = new Float32Array(chosen.length * (rows + 1) * 3);
  chosen.forEach((c, i) => {
    const { phi, lo, hi, r } = fine[c];
    for (let j = 0; j <= rows; j++) {
      const y = lo + ((hi - lo) * j) / rows;
      // At the edges the ray may miss: the radius of the nearest height that has the visor.
      let far = 0;
      for (let d = 1; !far && d <= 40; d++)
        far = out(phi, y + d * STEP * (y < (lo + hi) / 2 ? 1 : -1));
      far ||= r;
      at.set(
        [Math.sin(phi) * far, y, Math.cos(phi) * far],
        (i * (rows + 1) + j) * 3,
      );
    }
  });
  const index = [];
  for (let i = 0; i + 1 < chosen.length; i++) {
    for (let j = 0; j < rows; j++) {
      const a = i * (rows + 1) + j;
      const b = a + rows + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return { pos: at, index: Uint32Array.from(index) };
}

/**
 * The part with whatever of it shows through the visor pulled in under it: the visor keeps the model's own shape, and
 * what lies behind it gives way (nobody sees that). Its vertices against the visor, then the visor's points against it,
 * as a flat triangle of the simplified visor sags inside the curve.
 */
function tuckUnder(pos, index, visorPos, visor) {
  const out = pos.slice();
  const pull = (v, to) => {
    const r = Math.hypot(out[v * 3], out[v * 3 + 2]);
    if (to >= r) return;
    out[v * 3] *= to / r;
    out[v * 3 + 2] *= to / r;
  };
  const inside = (q) =>
    [-2, 2].every((n) => reach([q[0], q[1] + n * TUCK, q[2]], visorPos, visor));
  const samples = [];
  for (let f = 0; f < visor.length; f += 3) {
    const t = [visor[f], visor[f + 1], visor[f + 2]];
    for (let i = 0; i <= 4; i++) {
      for (let j = 0; i + j <= 4; j++) {
        const w = [i / 4, j / 4, 1 - (i + j) / 4];
        samples.push(
          [0, 1, 2].map((k) =>
            t.reduce((sum, v, n) => sum + visorPos[v * 3 + k] * w[n], 0),
          ),
        );
      }
    }
  }
  for (let pass = 0; pass < 3; pass++) {
    for (const v of new Set(index)) {
      const q = [0, 1, 2].map((k) => out[v * 3 + k]);
      // Not along its edges: there the lips stand in front of the visor.
      if (!inside(q)) continue;
      const s = reach(q, visorPos, visor);
      const over = Math.hypot(q[0], q[2]) - (s - CLEAR);
      if (s && over > 0 && over < THROUGH) pull(v, s - CLEAR);
    }
    for (const q of samples) {
      if (!inside(q)) continue;
      const hit = {};
      const s = reach(q, out, index, hit);
      const r = Math.hypot(q[0], q[2]);
      const over = s - (r - CLEAR);
      if (!s || over <= 0 || over >= THROUGH) continue;
      for (let k = 0; k < 3; k++) {
        const v = index[hit.face + k];
        pull(v, Math.hypot(out[v * 3], out[v * 3 + 2]) - over);
      }
    }
  }
  return out;
}

/**
 * Normals from the simplified faces themselves (area weighted), from the faces that look out of the head where a vertex
 * has any: a rim's faces would tip the edge over. A welded vertex keeps one of the source's normals, which may be a
 * rim's: across the large triangles of a simplified part that shades as dents and spikes.
 */
function faceNormals(pos, index) {
  const nor = new Float32Array(pos.length);
  const all = new Float32Array(pos.length);
  for (let f = 0; f < index.length; f += 3) {
    const [a, b, c] = [index[f] * 3, index[f + 1] * 3, index[f + 2] * 3];
    const e1 = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]);
    const e2 = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
    const n = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    const size = Math.hypot(...n);
    for (const v of [a, b, c]) {
      const out =
        (n[0] * pos[v] + n[1] * pos[v + 1] + n[2] * pos[v + 2]) /
        (size * Math.hypot(pos[v], pos[v + 1], pos[v + 2]) || 1);
      for (let k = 0; k < 3; k++) {
        all[v + k] += n[k];
        if (out > 0.45) nor[v + k] += n[k];
      }
    }
  }
  for (let v = 0; v < nor.length; v += 3) {
    if (!nor[v] && !nor[v + 1] && !nor[v + 2])
      for (let k = 0; k < 3; k++) nor[v + k] = all[v + k];
  }
  for (let v = 0; v < nor.length; v += 3) {
    const r = Math.hypot(nor[v], nor[v + 1], nor[v + 2]) || 1;
    for (let k = 0; k < 3; k++) nor[v + k] /= r;
  }
  return nor;
}

/** How far the far shell's outline may stray from the model's (m). */
const OUTLINE = 0.003;

/**
 * The vertices that hold the outline of an open mesh (the neck, the eye port, the vents' holes): the ends of the
 * longest straight runs along its edges that stay within `OUTLINE` of them.
 */
function anchors(pos, index) {
  const edges = new Map();
  for (let f = 0; f < index.length; f += 3) {
    for (let k = 0; k < 3; k++) {
      const a = index[f + k];
      const b = index[f + ((k + 1) % 3)];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      edges.set(key, edges.has(key) ? null : [a, b]);
    }
  }
  const next = new Map();
  for (const e of edges.values())
    if (e) next.set(e[0], [...(next.get(e[0]) ?? []), e[1]]);
  const lock = new Uint8Array(pos.length / 3);
  const at = (v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
  const off = (v, a, b) => {
    const [p, q, r] = [at(v), at(a), at(b)];
    const d = r.map((x, k) => x - q[k]);
    const l = d.reduce((t, x) => t + x * x, 0) || 1;
    const t = Math.max(
      0,
      Math.min(1, d.reduce((t, x, k) => t + x * (p[k] - q[k]), 0) / l),
    );
    return Math.hypot(...p.map((x, k) => x - q[k] - d[k] * t));
  };
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const loop = [start];
      for (let v = start; next.get(v)?.length;) {
        v = next.get(v).pop();
        loop.push(v);
      }
      let from = 0;
      for (let to = 2; to < loop.length; to++) {
        const run = loop.slice(from + 1, to);
        if (run.every((v) => off(v, loop[from], loop[to]) < OUTLINE)) continue;
        from = to - 1;
        lock[loop[from]] = 1;
      }
      lock[start] = 1;
    }
  }
  return lock;
}

/** Each part as the model has it. */
const sources = {};
for (const [name, { verts, tris }] of Object.entries(meta)) {
  const pos = take(Float32Array, verts * 3);
  const nor = take(Float32Array, verts * 3);
  const idx = take(Uint32Array, tris * 3);
  sources[name] = { pos, nor, index: welded(pos, idx) };
}

const parts = {};
for (const [name, { pos, nor, index }] of Object.entries(sources)) {
  parts[name] =
    name === 'visor'
      ? VISOR.map(([cols, rows]) =>
          sheet(pos, index, [sources.shell, sources.vents], cols, rows),
        )
      : BUDGET[name].map((target, l) => {
          // The far shell keeps its outline: the vents and the visor sit in it.
          const [simple] =
            name === 'shell' && l === 1
              ? MeshoptSimplifier.simplifyWithAttributes(
                  index,
                  pos,
                  3,
                  nor,
                  3,
                  [0, 0, 0],
                  anchors(pos, index),
                  target * 3,
                  1,
                  [],
                )
              : MeshoptSimplifier.simplify(index, pos, 3, target * 3, 1, []);
          return { pos, nor, index: simple };
        });
}

const out = [];
const report = [];
for (const [name, levels] of Object.entries(parts)) {
  const packed = levels.map((part, l) => {
    const visor = parts.visor[l];
    const at =
      name === 'shell' || name === 'vents'
        ? tuckUnder(part.pos, part.index, visor.pos, visor.index)
        : part.pos;
    // The visor and the shell have their own normals.
    const own = name === 'visor' || name === 'shell';
    return pack(at, own ? faceNormals(at, part.index) : part.nor, part.index);
  });
  out.push(`  ${name}: [${packed.map((l) => l.text).join(', ')}],`);
  report.push(`${name} ${packed.map((l) => l.tris).join('/')}`);
}
fs.writeFileSync(
  OUT,
  `// Generated by scripts/crew/helmet.py + pack-helmet.mjs from a CC BY 4.0 model (THIRD-PARTY.md). Do not edit.
/** A part of the helmet at one level: f32 positions, i8 normals, u16 indices. */
export interface HelmetMesh {
  position: Uint8Array;
  normal: Uint8Array;
  index: Uint8Array;
}

/** Close up, mid range. */
export const CREW_HELMET: Record<
  'shell' | 'visor' | 'vents' | 'hinges',
  [HelmetMesh | null, HelmetMesh | null]
> = {
${out.join('\n')}
};
`,
);
dataBin(OUT);
console.log(report.join(', '));
