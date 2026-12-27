/**
 * Bake the European ambulance: the CC BY "Mercedes Vito Ambulanta" van (credits in THIRD-PARTY.md; the GLB is not in the
 * repository) into `src/games/rally/assets/builders/eu-ambulance.data.ts` + its atlas `eu-ambulance.jpg`.
 *
 *   python scripts/car-model/street-pack-extract.py sources/street-cars/mercedes-vito-ambulance.glb <dir>/eu.json \
 *       --images <dir>/eu
 *   python scripts/car-model/bake-eu-ambulance-textures.py <dir>
 *   node scripts/car-model/bake-eu-ambulance.mjs <dir>        (a few minutes: the hidden cabin is found by rendering)
 *   npx prettier --write src/games/rally/assets/builders/eu-ambulance.data.ts
 *
 * Turned to face +X, origin on the ground under the middle, scaled to the real van. The maker's star and the headlight
 * lenses (the windows are drawn opaque, so a lens would hide its reflector) are left out, then every triangle no outside
 * view can see; the rest is reduced by meshopt, part by part, to a budget per LOD. Layout of a LOD: as bake-street-cars.mjs
 * (street-bake-lib.mjs `pack`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataBin } from '../data/data-bin.mjs';
import {
  bounds,
  clamp01,
  merge,
  onlyTriangles,
  pack,
  simplify,
  visibleTriangles,
  weld,
} from './street-bake-lib.mjs';

const dir = process.argv[2];
const OUT = 'src/games/rally/assets/builders';

/** Degrees about Y that bring the nose to +X; the model is 1/0.85 of the real van (wheelbase, tyre, roof). */
const TURN = 90;
const SCALE = 0.85;
/** The maker's badge on the grille. */
const BADGE = 'Object_14';

/** Triangles per part and LOD; a wheel's share is per wheel. */
const BUDGET = {
  body: [11000, 4500, 1000],
  trim: [6500, 2400, 350],
  chrome: [2200, 450, 80],
  lamps: [1600, 500, 160],
  glass: [1200, 500, 200],
  rubber: [1000, 250, 60],
  under: [300, 120, 40],
  cabin: [500, 100, 30],
  tyre: [900, 200, 72],
  rim: [800, 140, 32],
  hub: [350, 60, 0],
};
/** Simplifier error allowed per LOD (share of the part's size) and the weight of the uv in it. */
const ERROR = [0.02, 0.03, 0.15];
const UV_WEIGHT = 1.5;

const atlas = JSON.parse(fs.readFileSync(path.join(dir, 'atlas.json'), 'utf8'));
const [vehicle] = JSON.parse(
  fs.readFileSync(path.join(dir, 'eu.json'), 'utf8'),
);

const a = (TURN * Math.PI) / 180;
const rot = (p) => [
  (p[0] * Math.cos(a) + p[2] * Math.sin(a)) * SCALE,
  p[1] * SCALE,
  (-p[0] * Math.sin(a) + p[2] * Math.cos(a)) * SCALE,
];

const PART = {
  Body: 'body',
  Plastic: 'trim',
  Chrome: 'chrome',
  Chrome_Matte: 'chrome',
  underside_and_shades: 'under',
  rubber_exterior: 'rubber',
  glass: 'glass',
  'glass.22': 'glass',
  Glass_inside_black: 'glass',
  v_interior: 'cabin',
  v_interior_simple: 'cabin',
};
const WHEEL_PART = { tire: 'tyre', Chrome_Matte: 'rim', Plastic: 'hub' };

function mapUv(mat, uv) {
  const [u0, v0, u1, v1] = atlas.tiles[mat].rect;
  return [u0 + clamp01(uv[0]) * (u1 - u0), v0 + clamp01(uv[1]) * (v1 - v0)];
}

const parts = vehicle.mesh
  .filter((m) => m.node !== BADGE)
  .map((m) => {
    const wheel = Math.max(...m.pos.map((p) => p[1])) < 0.82;
    const pos = m.pos.map(rot);
    const corners = [];
    for (let t = 0; t < m.idx.length; t += 3) {
      const tri = [m.idx[t], m.idx[t + 1], m.idx[t + 2]];
      if (m.mat === 'glass') {
        const mid = [1, 2].map(
          (k) => tri.reduce((s, i) => s + m.pos[i][k], 0) / 3,
        );
        if (mid[0] < 1.3 && mid[1] > 2.6) continue; // a headlight lens
      }
      for (const i of tri)
        corners.push({ pos: pos[i], uv: mapUv(m.mat, m.uv[i]) });
    }
    const mesh = weld(corners);
    const name = wheel
      ? WHEEL_PART[m.mat]
      : (PART[m.mat] ?? 'lamps'); /* the lamp covers, beacons, grills */
    // One wheel = one (front / back, left / right) corner.
    const at = wheel
      ? `${name}:${Math.sign(mesh.pos[0][0])}:${Math.sign(mesh.pos[0][2])}`
      : name;
    return { name, at, mesh };
  });

const all = merge(parts.map((p) => p.mesh));
const { lo, hi } = bounds(all.pos);
const off = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
const centred = (m) => ({
  ...m,
  pos: m.pos.map((q) => q.map((c, k) => c - off[k])),
});

console.log(
  'source triangles',
  all.idx.length / 3,
  '- finding the hidden ones',
);
const seen = visibleTriangles(centred(all), [], true);
let first = 0;
const groups = new Map();
for (const p of parts) {
  const count = p.mesh.idx.length / 3;
  const shown = onlyTriangles(
    centred(p.mesh),
    seen.subarray(first, first + count),
  );
  first += count;
  if (!shown.idx.length) continue;
  if (!groups.has(p.at)) groups.set(p.at, { name: p.name, meshes: [] });
  groups.get(p.at).meshes.push(shown);
}

const joined = [...groups.values()].map((g) => {
  const m = merge(g.meshes);
  // (weld again: parts of a group share edges)
  return {
    name: g.name,
    mesh: weld(m.idx.map((i) => ({ pos: m.pos[i], uv: m.uv[i] }))),
  };
});
for (const g of joined)
  console.log(g.name, 'visible', g.mesh.idx.length / 3, 'triangles');

const lods = [0, 1, 2].map((lod) =>
  merge(
    joined
      .filter((g) => BUDGET[g.name][lod])
      .map((g) =>
        simplify(g.mesh, BUDGET[g.name][lod], ERROR[lod], UV_WEIGHT, ['Prune']),
      ),
  ),
);

const top = Math.max(...lods[0].pos.map((p) => p[1]));
const roof = lods[0].pos.filter((p) => p[1] > top - 0.3);
const size = bounds(lods[0].pos);
const r2 = (x) => Math.round(x * 100) / 100;
const row = {
  id: 'ambulance',
  length: r2(size.hi[0] - size.lo[0]),
  width: r2(size.hi[2] - size.lo[2]),
  height: r2(size.hi[1]),
  roofX: r2(roof.reduce((s, p) => s + p[0], 0) / roof.length),
  sideZ: r2((size.hi[2] - size.lo[2]) / 2),
  lods: lods.map(pack),
};
console.log(
  `${row.length} x ${row.width} x ${row.height} m, tris`,
  lods.map((l) => l.idx.length / 3).join(' / '),
  'verts',
  lods.map((l) => l.pos.length).join(' / '),
);

const ts = `// Generated by scripts/car-model/bake-eu-ambulance.mjs from the CC BY model credited in THIRD-PARTY.md. Do not edit.
import type { StreetCarData } from './street-cars.data';

/** The European ambulance (same layout as the street cars). */
export const EU_AMBULANCE_DATA: StreetCarData[] = ${JSON.stringify([row], null, 2).replaceAll('"', "'")};
`;
fs.writeFileSync(`${OUT}/eu-ambulance.data.ts`, ts);
dataBin(`${OUT}/eu-ambulance.data.ts`);
fs.copyFileSync(path.join(dir, 'atlas.jpg'), `${OUT}/eu-ambulance.jpg`);
console.log('wrote eu-ambulance.data.ts');
