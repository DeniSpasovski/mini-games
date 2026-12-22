import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import type { Landmark } from '../../../world/landmarks';
import { newRoadQuery } from '../../../world/road';
import { Bucket } from '../../ajvatovci/start-row/build/kit';
import { buildHouse, buildShed, RoofEdges, type VillageEnv } from './build';
import { busHut } from './bus-hut';
import data from './lod2.json';
import scan from './roofs.json';
import {
  boxOf,
  inRing,
  solidsOf,
  toRing,
  type Lod2,
  type Measured,
  type Outbuilding,
  type Solid,
} from './solids';

/**
 * The houses beside the stage, each its own model in place of the placeholder box: every building within 60 m of the
 * road in the shape the state's 3D building data (lod2.json) and laser scan (roofs.json) give it, dressed house by house (models.ts, build.ts).
 */

const SOLIDS = [
  ...solidsOf(
    data.buildings as unknown as Lod2[],
    scan.roofs as unknown as Record<string, Measured>,
  ),
  busHut(),
];
const SHEDS = data.sheds as Outbuilding[];
const REPLACES = new Set<number>(data.replaces);

/** Solids and sheds by 24 m cell, for the point tests. */
const CELL = 24;
const rings: { ring: number[][]; solid?: Solid }[] = [
  ...SOLIDS.map((solid) => ({ ring: solid.b.ground, solid })),
  ...SHEDS.map((o) => {
    const c = Math.cos(o.angle);
    const s = Math.sin(o.angle);
    return {
      ring: [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([i, j]) => {
        const u = (i * o.w) / 2;
        const v = (j * o.d) / 2;
        return [o.x + u * c - v * s, o.z + u * s + v * c];
      }),
    };
  }),
];
const cells = new Map<string, typeof rings>();
for (const r of rings) {
  const xs = r.ring.map((p) => p[0]);
  const zs = r.ring.map((p) => p[1]);
  for (
    let i = Math.floor((Math.min(...xs) - 4) / CELL);
    i <= Math.floor((Math.max(...xs) + 4) / CELL);
    i++
  )
    for (
      let j = Math.floor((Math.min(...zs) - 4) / CELL);
      j <= Math.floor((Math.max(...zs) + 4) / CELL);
      j++
    ) {
      const key = `${i},${j}`;
      const list = cells.get(key);
      if (list) list.push(r);
      else cells.set(key, [r]);
    }
}
const around = (x: number, z: number) =>
  cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [];

function collidersOf(ground: TerrainSampler): StaticCollider[] {
  const out: StaticCollider[] = [];
  const box = (
    x: number,
    z: number,
    hx: number,
    hz: number,
    angle: number,
    top: number,
  ) => {
    const y = ground.height(x, z) - 0.5;
    out.push({
      kind: 'box',
      x,
      z,
      y,
      h: Math.max(1.5, top - y),
      hx,
      hz,
      rot: -angle,
      r: Math.hypot(hx, hz),
    });
  };
  for (const s of SOLIDS) {
    // (open canopies: only their corner posts)
    if (s.kind === 'canopy') {
      for (const [x, z] of s.b.ground)
        out.push({
          kind: 'cylinder',
          x,
          z,
          y: ground.height(x, z) - 0.2,
          h: 2.8,
          r: 0.15,
        });
      continue;
    }
    const b = boxOf(s.b.ground);
    box(b.x, b.z, b.hx, b.hz, b.angle, s.top);
  }
  for (const o of SHEDS)
    box(o.x, o.z, o.w / 2, o.d / 2, o.angle, ground.height(o.x, o.z) + 2.6);
  return out;
}

export const glasbachVillageLandmark: Landmark = {
  id: 'glasbach-village',

  occupies: (x, z, m) =>
    around(x, z).some(
      ({ ring }) => inRing(ring, x, z) || toRing(ring, x, z) < m,
    ),

  replaces: (b) => REPLACES.has(b.id),

  colliders: collidersOf,

  instances: () => [],

  *build(world) {
    const bucket = new Bucket();
    const query = newRoadQuery();
    const env: VillageEnv = {
      ground: (x, z) => world.analytic.height(x, z),
      road: (x, z) => {
        const q = world.road.query(x, z, query);
        // (far off the road: straight up the map)
        const along = q.found ? q.along : 0;
        const a = world.road.at(Math.max(0, along - 4));
        const b = world.road.at(along + 4);
        const p = world.road.at(along);
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        return { x: p.x, z: p.z, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l };
      },
      blocked: (x, z, y, self) =>
        around(x, z).some(
          ({ ring, solid }) =>
            solid !== self &&
            solid?.kind !== 'canopy' &&
            (solid ? solid.top > y + 0.2 : false) &&
            inRing(ring, x, z),
        ),
    };
    const edges = new RoofEdges(SOLIDS);
    const houses = new Map<string, Solid[]>();
    for (const s of SOLIDS) {
      const list = houses.get(s.b.gid);
      if (list) list.push(s);
      else houses.set(s.b.gid, [s]);
    }
    let n = 0;
    for (const parts of houses.values()) {
      buildHouse(bucket, parts, edges, env);
      if (++n % 6 === 0) yield;
    }
    for (const o of SHEDS) buildShed(bucket, o, env);
    return bucket.build('glasbach-village', { own: true });
  },
};
