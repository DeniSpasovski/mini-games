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
/** Triangles: close up, mid range (0 = left out). */
const BUDGET = {
  shell: [2600, 950],
  visor: [320, 120],
  vents: [200, 48],
  hinges: [128, 32],
};

await MeshoptSimplifier.ready;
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

/** The triangles of a thin walled part with nothing of the part farther out: its outer face alone. */
function outerFace(pos, idx) {
  const keep = [];
  for (let f = 0; f < idx.length; f += 3) {
    const q = [0, 1, 2].map(
      (k) =>
        (pos[idx[f] * 3 + k] +
          pos[idx[f + 1] * 3 + k] +
          pos[idx[f + 2] * 3 + k]) /
        3,
    );
    if (reach(q, pos, idx) < Math.hypot(q[0], q[2]) + 0.0008)
      keep.push(idx[f], idx[f + 1], idx[f + 2]);
  }
  return Uint32Array.from(keep);
}

/** How far the visor stays outside the shell (m). */
const CLEAR = 0.0025;

/** Where the ray from the helmet's axis through point `q` leaves a mesh: the farthest hit's distance from the axis. */
function reach(q, pos, idx) {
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
    far = Math.max(far, (e2[0] * g[0] + e2[1] * g[1] + e2[2] * g[2]) / det);
  }
  return far;
}

/**
 * Pushes the simplified visor out wherever the simplified shell would cut through it: its vertices and the middles of
 * its triangles against the shell, and the shell's vertices against the visor.
 */
function clearOfShell(pos, index, shellPos, shellIndex) {
  const out = pos.slice();
  const push = (v, by) => {
    const r = Math.hypot(out[v * 3], out[v * 3 + 2]);
    out[v * 3] *= 1 + by / r;
    out[v * 3 + 2] *= 1 + by / r;
  };
  for (let pass = 0; pass < 4; pass++) {
    const need = new Map();
    const want = (v, by) => need.set(v, Math.max(need.get(v) ?? 0, by));
    const short = (q) => {
      const s = reach(q, shellPos, shellIndex);
      const r = Math.hypot(q[0], q[2]);
      // Only where the shell is just outside: the rest of the shell lies far behind or ahead.
      return s && s - r < 0.02 ? s + CLEAR - r : 0;
    };
    for (let f = 0; f < index.length; f += 3) {
      const tri = [index[f], index[f + 1], index[f + 2]];
      for (const w of [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        [1 / 3, 1 / 3, 1 / 3],
        [0.5, 0.5, 0],
        [0, 0.5, 0.5],
        [0.5, 0, 0.5],
      ]) {
        const q = [0, 1, 2].map((k) =>
          tri.reduce((t, v, i) => t + out[v * 3 + k] * w[i], 0),
        );
        const by = short(q);
        if (by > 0) tri.forEach((v, i) => w[i] && want(v, by));
      }
    }
    for (const v of new Set(shellIndex)) {
      const q = [0, 1, 2].map((k) => shellPos[v * 3 + k]);
      const s = reach(q, out, index);
      const by = Math.hypot(q[0], q[2]) + CLEAR - s;
      if (!s || by <= 0 || by > 0.02) continue;
      // The visor triangle in the way: its nearest corners.
      const d = (i) => Math.hypot(...q.map((x, k) => out[i * 3 + k] - x));
      [...new Set(index)]
        .sort((a, b) => d(a) - d(b))
        .slice(0, 3)
        .forEach((i) => want(i, by));
    }
    if (!need.size) break;
    for (const [v, by] of need) push(v, by);
  }
  return out;
}

/**
 * Normals from the simplified faces themselves (area weighted). A welded vertex keeps one of the source's normals,
 * which may be a rim's: across the large triangles of a simplified part that shades as dents and spikes.
 */
function faceNormals(pos, index) {
  const nor = new Float32Array(pos.length);
  for (let f = 0; f < index.length; f += 3) {
    const [a, b, c] = [index[f] * 3, index[f + 1] * 3, index[f + 2] * 3];
    const e1 = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]);
    const e2 = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
    const n = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) nor[v + k] += n[k];
  }
  for (let v = 0; v < nor.length; v += 3) {
    const r = Math.hypot(nor[v], nor[v + 1], nor[v + 2]) || 1;
    for (let k = 0; k < 3; k++) nor[v + k] /= r;
  }
  return nor;
}

const out = [];
const report = [];
/** The shell's simplified levels, for the parts that must clear it. */
let shell;
for (const [name, { verts, tris }] of Object.entries(meta)) {
  const pos = take(Float32Array, verts * 3);
  const nor = take(Float32Array, verts * 3);
  const idx = take(Uint32Array, tris * 3);
  const all = welded(pos, idx);
  const whole = name === 'visor' ? outerFace(pos, all) : all;
  const simplified = BUDGET[name].map((target) => {
    if (!target) return null;
    const [simple] = MeshoptSimplifier.simplify(
      whole,
      pos,
      3,
      target * 3,
      1,
      [],
    );
    return simple;
  });
  if (name === 'shell') shell = { pos, index: simplified };
  const levels = simplified.map((index, l) => {
    if (!index) return null;
    const at =
      name === 'visor'
        ? clearOfShell(pos, index, shell.pos, shell.index[l])
        : pos;
    // The visor at both levels and the far shell are cut hard enough to need their own normals.
    const own = name === 'visor' || (name === 'shell' && l === 1);
    return pack(at, own ? faceNormals(at, index) : nor, index);
  });
  out.push(`  ${name}: [${levels.map((l) => l?.text ?? 'null').join(', ')}],`);
  report.push(`${name} ${levels.map((l) => l?.tris ?? 0).join('/')}`);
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
