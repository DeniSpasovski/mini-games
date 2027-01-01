import { beforeAll, describe, expect, rs, test } from '@rstest/core';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BufferAttribute, Mesh } from 'three';
import {
  loadVehicles,
  VEHICLE_GROUPS,
} from '../../src/games/rally/assets/builders/vehicle-data';
import { ALL_MAPS } from '../../src/games/rally/maps/all';
import type { MapDef } from '../../src/games/rally/maps/shared/types';
import { buildRoadMesh } from '../../src/games/rally/world/road-mesh';
import {
  inPolygon,
  polygonDistance,
} from '../../src/games/rally/world/v2/alignment';
import { unpaved, worldT } from '../../src/games/rally/world/v2/network';
import { World } from '../../src/games/rally/world/world';

/**
 * Road engine v2 geometry checks on every network map: no NaN vertex in the road group; no hole (a point inside a
 * pavement with no upward road face over it) in a 4 m cell outside the map's known holes (`road-geometry-holes.json`,
 * holes not yet sorted out: a fixed one leaves its cell, `GEOMETRY_UPDATE=1` rewrites the file; a new hole fails);
 * triangles and meshes per km of stage under budget; a warning when a map's hand patches grow. "Inside a pavement" =
 * across the stage road and every way drawn as a mesh (not `pave: 'terrain'`) at its real width there (`worldT`: the
 * surveyed widths, narrower than its template on many stretches) from cut to cut, and over every junction's outline,
 * `INSET` in from the edges, `END` off a way's open ends.
 */

/** Sample step across a pavement and over a junction, along a way (m), and the inset from the edges. */
const STEP = 0.5;
const ALONG = 1;
const INSET = 0.4;
/** Left out at each end of a way (its end lies on a junction's or a mouth's edge, m). */
const END = 0.5;
/** The known holes' cells (m) and their file. */
const HOLE_CELL = 4;
const HOLES_FILE = 'integration-tests/rally/road-geometry-holes.json';

type Budget = {
  trisPerKm: number;
  meshesPerKm: number;
  patchOps: number;
};
/** Today's numbers plus headroom (tris / meshes per km of the stage road, hand patch ops). */
const BUDGET: Record<string, Budget> = {
  // (some 4 of its meshes the turning cars' wheel tracks, 1 the start's houses)
  jackie: { trisPerKm: 745_000, meshesPerKm: 141, patchOps: 69 },
  // (some 20 000 and 10 of them the city's far streets, `NetworkDef.farPaths`; 5 000 the start street's block walls)
  vodno: { trisPerKm: 242_000, meshesPerKm: 161, patchOps: 69 },
  // (some 1 000 of them turning cars' wheel tracks, `NetworkDef.wornJunctions`)
  glasbach: { trisPerKm: 55_000, meshesPerKm: 38, patchOps: 3 },
  rattler: { trisPerKm: 79_000, meshesPerKm: 11.5, patchOps: 0 },
};

const noCtx: unknown = new Proxy(
  {},
  {
    get: (_, p) =>
      p === 'measureText'
        ? (t: string) => ({ width: t.length * 10 })
        : p === 'createImageData' || p === 'getImageData'
          ? (...a: number[]) => ({
              data: new Uint8ClampedArray(
                a[a.length - 2] * a[a.length - 1] * 4,
              ),
            })
          : () => noCtx,
    set: () => true,
  },
);

const CELL = 2;
const key = (x: number, z: number) =>
  `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

/**
 * The road group's upward triangles in world space, bucketed by XZ cell. On a map that keeps its v1 ground
 * (`NetworkDef.stageKept`) the network's paving is draped on it: a face is as steep as the ground there (Ajvatovci's
 * village lanes cross steps of up to 2.5 m in 1 m).
 */
function surface(world: World) {
  const upward = world.map.network?.stageKept ? 0.3 : 0.6;
  const road = buildRoadMesh(world);
  road.updateMatrixWorld(true);
  const tris: number[] = [];
  let all = 0;
  let meshes = 0;
  let nan = 0;
  let degenerate = 0;
  road.traverse((o) => {
    const m = o as Mesh;
    if (
      !m.isMesh ||
      (m as unknown as { isInstancedMesh?: boolean }).isInstancedMesh
    )
      return;
    meshes++;
    const g = m.geometry;
    const p = g.attributes.position as BufferAttribute;
    const idx = g.index?.array;
    const n = idx ? idx.length : p.count;
    all += n / 3;
    const e = m.matrixWorld.elements;
    const v = (i: number): [number, number, number] => {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      return [
        e[0] * x + e[4] * y + e[8] * z + e[12],
        e[1] * x + e[5] * y + e[9] * z + e[13],
        e[2] * x + e[6] * y + e[10] * z + e[14],
      ];
    };
    for (let t = 0; t < n; t += 3) {
      const a = v(idx ? idx[t] : t);
      const b = v(idx ? idx[t + 1] : t + 1);
      const c = v(idx ? idx[t + 2] : t + 2);
      if ([...a, ...b, ...c].some((q) => !Number.isFinite(q))) {
        nan++;
        continue;
      }
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2];
      const wx = c[0] - a[0],
        wy = c[1] - a[1],
        wz = c[2] - a[2];
      const cx = uy * wz - uz * wy,
        cy = uz * wx - ux * wz,
        cz = ux * wy - uy * wx;
      const len = Math.hypot(cx, cy, cz);
      if (len / 2 < 1e-7) {
        degenerate++;
        continue;
      }
      // up-facing in either winding (double-sided paint) counts as surface
      if (Math.abs(cy) / len < upward) continue;
      tris.push(a[0], a[2], b[0], b[2], c[0], c[2]);
    }
  });
  const grid = new Map<string, number[]>();
  for (let i = 0; i < tris.length; i += 6) {
    const xs = [tris[i], tris[i + 2], tris[i + 4]];
    const zs = [tris[i + 1], tris[i + 3], tris[i + 5]];
    for (
      let gx = Math.floor(Math.min(...xs) / CELL);
      gx <= Math.floor(Math.max(...xs) / CELL);
      gx++
    )
      for (
        let gz = Math.floor(Math.min(...zs) / CELL);
        gz <= Math.floor(Math.max(...zs) / CELL);
        gz++
      ) {
        const k = `${gx},${gz}`;
        let l = grid.get(k);
        if (!l) grid.set(k, (l = []));
        l.push(i);
      }
  }
  const covered = (x: number, z: number): boolean => {
    for (const i of grid.get(key(x, z)) ?? []) {
      const [ax, az, bx, bz, cx, cz] = tris.slice(i, i + 6);
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (l1 >= -1e-6 && l2 >= -1e-6 && 1 - l1 - l2 >= -1e-6) return true;
    }
    return false;
  };
  return { covered, all, meshes, nan, degenerate };
}

/** Points inside every pavement (stage road + network ways, junctions), `INSET` in from the edges. */
function pavementPoints(world: World): [number, number, string][] {
  const out: [number, number, string][] = [];
  const r = world.stageRoad;
  for (let s = END; s <= r.length - END; s += STEP) {
    const p = r.at(s);
    for (let l = -p.halfWidth + INSET; l <= p.halfWidth - INSET; l += STEP)
      out.push([p.x + p.tz * l, p.z - p.tx * l, `stage@${s.toFixed(0)}`]);
  }
  const net = world.gen.netField?.net;
  for (const w of net?.ways ?? []) {
    if (w.internal || w.stage || w.tpl.pave === 'terrain') continue;
    const al = w.al;
    // (from cut to cut: past them the junctions' own points, below; not on the joint itself, whose hairline seams are
    // `road-holes-<map>`'s to judge)
    const to = al.length - Math.max(END, w.cut1 + INSET);
    for (let s = Math.max(END, w.cut0 + INSET), i = 0; s <= to; s += ALONG) {
      while (i < al.n - 2 && al.s[i + 1] < s) i++;
      const f = (s - al.s[i]) / (al.s[i + 1] - al.s[i]);
      const mix = (a: ArrayLike<number>) => a[i] + (a[i + 1] - a[i]) * f;
      const L = worldT(w, i, f, w.sec.paveL) - INSET;
      const R = -worldT(w, i, f, -w.sec.paveR) - INSET;
      if (L + R < STEP) continue;
      for (let l = -R; l <= L; l += STEP)
        out.push([
          mix(al.x) + mix(al.tz) * l,
          mix(al.z) - mix(al.tx) * l,
          `${w.id}@${s.toFixed(0)}`,
        ]);
    }
  }
  // (a plaza's surface stands for its junctions; a crossing of tracks alone is bare land)
  for (const j of net?.junctions ?? []) {
    if (j.plaza || unpaved(j)) continue;
    for (let x = j.minX; x <= j.maxX; x += STEP)
      for (let z = j.minZ; z <= j.maxZ; z += STEP)
        if (inPolygon(j.poly, x, z) && polygonDistance(j.poly, x, z) > INSET)
          out.push([x, z, `junction ${j.index}`]);
  }
  return out;
}

const networkMaps = ALL_MAPS.filter((m: MapDef) => m.network);

describe('road geometry (network maps)', () => {
  beforeAll(() => loadVehicles(...VEHICLE_GROUPS));
  for (const map of networkMaps)
    test(`${map.id}: the drawn road is whole`, () => {
      rs.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        noCtx as never,
      );
      const world = new World(map);
      const { covered, all, meshes, nan, degenerate } = surface(world);
      const holes = pavementPoints(world).filter(([x, z]) => !covered(x, z));
      const cellOf = ([x, z]: [number, number, string]) =>
        `${Math.floor(x / HOLE_CELL)},${Math.floor(z / HOLE_CELL)}`;
      const cells = [...new Set(holes.map(cellOf))].sort();
      const file = join(process.cwd(), HOLES_FILE);
      const known = JSON.parse(readFileSync(file, 'utf8')) as Record<
        string,
        string[]
      >;
      if (process.env.GEOMETRY_UPDATE) {
        known[map.id] = cells;
        const sorted = Object.fromEntries(
          Object.entries(known).sort(([a], [b]) => a.localeCompare(b)),
        );
        writeFileSync(file, `${JSON.stringify(sorted, null, 2)}\n`);
      }
      const knownCells = new Set(known[map.id] ?? []);
      const fresh = holes.filter((h) => !knownCells.has(cellOf(h)));
      const fixed = (known[map.id] ?? []).filter((c) => !cells.includes(c));
      if (fixed.length)
        console.log(
          `${map.id}: ${fixed.length} known hole cells are whole now: GEOMETRY_UPDATE=1 drops them`,
        );
      // cluster the holes 3 m apart for a readable report
      const spots: { x: number; z: number; n: number; at: string }[] = [];
      for (const [x, z, at] of fresh) {
        const s = spots.find((q) => Math.hypot(q.x - x, q.z - z) < 3);
        if (s) s.n++;
        else spots.push({ x, z, n: 1, at });
      }
      const km = world.road.length / 1000;
      const patches = map.network!.patches?.length ?? 0;
      console.log(
        `${map.id}: ${(all / km).toFixed(0)} tris/km, ${(meshes / km).toFixed(1)} meshes/km, ${patches} patch ops, ` +
          `${nan} NaN, ${degenerate} degenerate, ${cells.length} known hole cells, ${spots.length} new hole spots` +
          spots
            .slice(0, 20)
            .map(
              (s) =>
                `\n  ${s.at} (${s.x.toFixed(1)}, ${s.z.toFixed(1)}) ${s.n} pts`,
            )
            .join(''),
      );
      const b = BUDGET[map.id];
      if (b && patches > b.patchOps)
        console.warn(
          `${map.id}: ${patches} hand patch ops (was ${b.patchOps}): fix by rule where you can`,
        );
      expect(nan).toBe(0);
      expect(spots).toEqual([]);
      if (b) {
        expect(all / km).toBeLessThan(b.trisPerKm);
        expect(meshes / km).toBeLessThan(b.meshesPerKm);
      }
    }, 900_000);
});
