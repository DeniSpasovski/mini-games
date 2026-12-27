import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  ShapeUtils,
  Vector2,
} from 'three';
import type { Landmark } from '../../world/landmarks';
import { netMaterial } from '../../world/v2/net-material';
import type { World } from '../../world/world';
import { START_JUNCTION_PAVING } from './junction-paving';

/**
 * The junction behind the start, traced on the state's 20 cm aerial (2024): the side road's mouth opens far wider than
 * its two lanes, with a long pale island lying in it. World x, z.
 */

/** The island in the mouth. */
const ISLAND: number[] = [
  -1038.4, 1881.9, -1036, 1882.6, -1032, 1883.2, -1028, 1883.4, -1024, 1883.2,
  -1020.8, 1883, -1022.4, 1884.3, -1025, 1885.2, -1028, 1885.7, -1032, 1885.6,
  -1035.2, 1884.8, -1037.6, 1883.3,
];
/** The streets' asphalt and kerb concrete repeat every so many metres (mesh-base `TEX`, `SIDEWALK_TEX`). */
const TEX = 8;
const SIDEWALK_TEX = 3;
/** The mouth's paving: its squares (m) and how far it lies under the lanes (m). */
const CELL = 3;
const UNDER = 0.015;
/** Its top over the paving (m). */
const ISLAND_H = 0.07;

const inside = (p: number[], x: number, z: number): boolean => {
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if (
      p[i + 1] > z !== p[j + 1] > z &&
      x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]
    )
      hit = !hit;
  return hit;
};
const near = (x: number, z: number): boolean =>
  x > -1052 && x < -1008 && z > 1856 && z < 1901;

/** The island as a low slab: its top, and a face down into the paving round it. */
function island(world: World): Mesh {
  const hf = world.heightfield;
  const skins = world.gen.netField?.gapSkins() ?? [];
  const y = (x: number, z: number) =>
    skins.find((s) => s.has(x, z))?.height(x, z) ?? hf.height(x, z);
  const n = ISLAND.length / 2;
  const at = (k: number) => [ISLAND[(k % n) * 2], ISLAND[(k % n) * 2 + 1]];
  const pos: number[] = [];
  const point = (x: number, z: number, h: number) =>
    pos.push(x, y(x, z) + h, z);
  const ring = Array.from({ length: n }, (_, k) => new Vector2(...at(k)));
  for (const f of ShapeUtils.triangulateShape(ring, [])) {
    const [a, b, c] = f.map((k) => ring[k]);
    // (wound to face up)
    const up = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y) > 0;
    for (const p of up ? [a, b, c] : [a, c, b]) point(p.x, p.y, ISLAND_H);
  }
  let turn = 0;
  for (let k = 0; k < n; k++)
    turn += at(k)[0] * at(k + 1)[1] - at(k + 1)[0] * at(k)[1];
  for (let k = 0; k < n; k++) {
    const [p, q] = turn > 0 ? [at(k), at(k + 1)] : [at(k + 1), at(k)];
    point(p[0], p[1], ISLAND_H);
    point(q[0], q[1], ISLAND_H);
    point(q[0], q[1], -0.05);
    point(p[0], p[1], ISLAND_H);
    point(q[0], q[1], -0.05);
    point(p[0], p[1], -0.05);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  // (the streets' own kerb concrete)
  const m = mesh('junction island', pos, SIDEWALK_TEX, 0.82);
  m.material = netMaterial('island') ?? m.material;
  return m;
}

/** The corners of `poly` (x, z pairs) on the `side` of x or z = `at` (Sutherland-Hodgman, one edge). */
function clip(
  poly: number[][],
  axis: 0 | 1,
  at: number,
  side: 1 | -1,
): number[][] {
  const out: number[][] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const dp = (p[axis] - at) * side;
    const dq = (q[axis] - at) * side;
    if (dp >= 0) out.push(p);
    if (dp >= 0 !== dq >= 0) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  });
  return out;
}

/**
 * The mouth's paving, in the very asphalt the side road's junction is drawn with: the outline cut into `CELL` m
 * squares (the streets' triangle budget), each corner `UNDER` the shared height of the gap's skin, so the lanes it
 * reaches in under stay on top.
 */
function paving(world: World): Mesh {
  const skins = world.gen.netField?.gapSkins() ?? [];
  const skin = skins.find((s) => s.has(ISLAND[0], ISLAND[1]));
  const pos: number[] = [];
  const outline = Array.from(
    { length: START_JUNCTION_PAVING.length / 2 },
    (_, k) => START_JUNCTION_PAVING.slice(k * 2, k * 2 + 2),
  );
  for (let x = -1052; skin && x < -1000; x += CELL)
    for (let z = 1854; z < 1902; z += CELL) {
      let p = clip(clip(outline, 0, x, 1), 0, x + CELL, -1);
      p = clip(clip(p, 1, z, 1), 1, z + CELL, -1);
      if (p.length < 3) continue;
      const ring = p.map(([px, pz]) => new Vector2(px, pz));
      for (const f of ShapeUtils.triangulateShape(ring, [])) {
        const [a, b, c] = f.map((k) => ring[k]);
        const up = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y);
        if (Math.abs(up) < 1e-4) continue;
        for (const q of up > 0 ? [a, b, c] : [a, c, b]) {
          const h = skin.height(q.x, q.y);
          const y = Number.isFinite(h) ? h : world.heightfield.height(q.x, q.y);
          pos.push(q.x, y - UNDER, q.y);
        }
      }
    }
  const m = mesh('junction mouth asphalt', pos, TEX, 1);
  m.material = netMaterial('junction') ?? m.material;
  return m;
}

/** A paving of the streets' own look: uv by world x, z every `tile` m, one shade. */
function mesh(name: string, pos: number[], tile: number, shade: number): Mesh {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  const uv = pos.flatMap((v, i) =>
    i % 3 ? [] : [v / tile, pos[i + 2] / tile],
  );
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute(
    'color',
    new BufferAttribute(new Float32Array(pos.length).fill(shade), 3),
  );
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = new Mesh(g);
  m.name = name;
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  return m;
}

export const glasbachJunctionLandmark: Landmark = {
  id: 'glasbach-junction',

  occupies: (x, z, m) =>
    near(x, z) &&
    [
      [0, 0],
      [m, 0],
      [-m, 0],
      [0, m],
      [0, -m],
    ].some(([dx, dz]) => inside(START_JUNCTION_PAVING, x + dx, z + dz)),

  replaces: () => false,

  colliders: () => [],

  instances: () => [],

  surfaceAt: (x, z) =>
    near(x, z) && inside(START_JUNCTION_PAVING, x, z) ? 'tarmac' : undefined,

  *build(world) {
    const g = new Group();
    g.name = 'glasbach-junction';
    g.add(paving(world));
    yield;
    g.add(island(world));
    return g;
  },
};
