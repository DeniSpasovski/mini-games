import { describe, expect, test } from '@rstest/core';
import { type BufferGeometry, type Mesh, MeshStandardMaterial } from 'three';
import { trailLotLandmark } from '../../src/games/rally/maps/vodno/landmarks';
import { vodnoMap } from '../../src/games/rally/maps/vodno/map';
import { rockFaceColliders } from '../../src/games/rally/world/cut-wall-colliders';
import { newRoadQuery } from '../../src/games/rally/world/road';
import {
  END_TAPER,
  rockCutSection,
} from '../../src/games/rally/world/rock-cut-section';
import {
  ROWS,
  rockCutMeshJob,
} from '../../src/games/rally/world/rock-cut-mesh';
import { World } from '../../src/games/rally/world/world';

describe('Vodno rock cuts', () => {
  const world = new World(vodnoMap);
  const q = newRoadQuery();

  test('faces stand beside the road, never on it', () => {
    const job = rockCutMeshJob(world, () => new MeshStandardMaterial());
    let r = job.next();
    while (!r.done) r = job.next();
    const meshes = (r.value?.children ?? []) as Mesh[];
    expect(meshes.length).toBeGreaterThan(0);
    const edge = vodnoMap.road.shoulder;
    for (const m of meshes) {
      const p = (m.geometry as BufferGeometry).attributes.position;
      for (let i = 0; i < p.count; i++) {
        world.road.query(p.getX(i), p.getZ(i), q);
        if (q.found)
          expect(Math.abs(q.distance) - q.halfWidth).toBeGreaterThan(edge);
      }
    }
  });

  test('the drawn ground (1 m triangles) never pokes through the middle of a face, and both its ends are under it', () => {
    const job = rockCutMeshJob(world, () => new MeshStandardMaterial());
    let r = job.next();
    while (!r.done) r = job.next();
    const ground = (x: number, z: number) => {
      const [x0, z0] = [Math.floor(x), Math.floor(z)];
      const [u, v] = [x - x0, z - z0];
      const h = (i: number, j: number) => world.gen.height(x0 + i, z0 + j);
      return (
        (h(0, 0) * (1 - u) + h(1, 0) * u) * (1 - v) +
        (h(0, 1) * (1 - u) + h(1, 1) * u) * v
      );
    };
    let faces = 0;
    for (const m of (r.value?.children ?? []) as Mesh[]) {
      if (m.name !== 'rock-cut') continue;
      const p = (m.geometry as BufferGeometry).attributes.position;
      const columns = p.count / ROWS;
      // (a piece of a longer face goes on in the next)
      if (columns > 110) continue;
      faces++;
      const over = (i: number, k: number) => {
        const n = i * ROWS + k;
        return p.getY(n) - ground(p.getX(n), p.getZ(n));
      };
      for (let k = 0; k < ROWS; k++)
        for (const i of [0, columns - 1]) expect(over(i, k)).toBeLessThan(0);
      for (let i = 8; i < columns - 8; i++)
        for (let k = 2; k < ROWS - 5; k++)
          expect(over(i, k), `column ${i} row ${k}`).toBeGreaterThan(0);
    }
    expect(faces).toBeGreaterThan(8);
  });

  test('the rock faces are solid: boxes from their foot back, beside the road, never on it', () => {
    const boxes = rockFaceColliders(world.road, world.gen, vodnoMap.road);
    // (94: the face opens at the trail up from 3 858 m, as on the v1 map)
    expect(boxes.length).toBeGreaterThan(90);
    for (const b of boxes) {
      world.road.query(b.x, b.z, q);
      // (the box's road side, half its depth in front of its centre, stays off the road and its shoulder)
      expect(Math.abs(q.distance) - b.hz! - q.halfWidth).toBeGreaterThan(
        vodnoMap.road.shoulder,
      );
    }
  });

  test('every full-height part of a drawn face has its box, and no box stands where the face is still under the bank', () => {
    const boxes = rockFaceColliders(world.road, world.gen, vodnoMap.road);
    const job = rockCutMeshJob(world, () => new MeshStandardMaterial());
    let r = job.next();
    while (!r.done) r = job.next();
    const columns: { x: number; z: number; over: number }[] = [];
    const bare: string[] = [];
    for (const m of (r.value?.children ?? []) as Mesh[]) {
      if (m.name !== 'rock-cut') continue;
      const p = (m.geometry as BufferGeometry).attributes.position;
      const count = p.count / ROWS;
      for (let i = 0; i < count; i++) {
        const [x, z] = [p.getX(i * ROWS), p.getZ(i * ROWS)];
        const mid = i * ROWS + (ROWS >> 1);
        const over = p.getY(mid) - world.gen.height(p.getX(mid), p.getZ(mid));
        columns.push({ x, z, over });
        if (i < END_TAPER || i > count - 1 - END_TAPER) continue;
        const { along } = world.road.query(x, z, q);
        // (past the closed side road's mouth the boxes start further in)
        if (world.gen.rockCutStretch(along, q.lateral)?.mouth && i < 8)
          continue;
        const solid = boxes.some((b) => {
          const [dx, dz] = [x - b.x, z - b.z];
          const [c, s] = [Math.cos(b.rot!), Math.sin(b.rot!)];
          return (
            Math.abs(dx * c - dz * s) < b.hx! + 0.3 &&
            Math.abs(dx * s + dz * c) < b.hz! + 1
          );
        });
        if (!solid) bare.push(`${along.toFixed(0)} m`);
      }
    }
    expect(bare).toEqual([]);
    for (const b of boxes)
      for (const e of [-1, 1]) {
        const x = b.x + e * b.hx! * Math.cos(b.rot!);
        const z = b.z - e * b.hx! * Math.sin(b.rot!);
        const near = columns.reduce((a, c) =>
          Math.hypot(c.x - x, c.z - z) < Math.hypot(a.x - x, a.z - z) ? c : a,
        );
        const { along } = world.road.query(x, z, q);
        expect(near.over, `box end at ${along.toFixed(0)} m`).toBeGreaterThan(
          0.05,
        );
      }
  });

  test('the carve is a steep face only where the land stands high above the road', () => {
    // On the road and with a shallow bank there is no cut.
    expect(world.gen.rockCutWeightAt(0, 0, 1, 1000)).toBe(0);
    const p = world.road.at(2050);
    const lat = (l: number) => [p.x + p.tz * l, p.z - p.tx * l] as const;
    const rise = (l: number) => {
      const [x, z] = lat(l);
      return world.gen.naturalHeight(x, z) - p.y;
    };
    // The higher side at 1110 m: a real face, steeper than 1 m per m somewhere on it.
    const s = rise(10) > rise(-10) ? 1 : -1;
    let steep = 0;
    for (let l = p.halfWidth; l < p.halfWidth + 10; l += 0.5) {
      const [x0, z0] = lat(l * s);
      const [x1, z1] = lat((l + 0.5) * s);
      steep = Math.max(
        steep,
        (world.gen.height(x1, z1) - world.gen.height(x0, z0)) / 0.5,
      );
    }
    expect(steep).toBeGreaterThan(1);
  });

  test('rock faces only on the stretches the references show (each one has its face), a low stone wall at Vidikovec', () => {
    const job = rockCutMeshJob(world, () => new MeshStandardMaterial());
    let r = job.next();
    while (!r.done) r = job.next();
    const stretches = vodnoMap.road.rockCuts!.stretches!;
    const seen = new Set<number>();
    const walls = vodnoMap.road.rockCuts!.walls!;
    for (const m of (r.value?.children ?? []) as Mesh[]) {
      const p = (m.geometry as BufferGeometry).attributes.position;
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < p.count; i++) {
        world.road.query(p.getX(i), p.getZ(i), q);
        if (m.name === 'rock-cut') {
          const k = stretches.findIndex(
            (st) => q.along > st.from - 15 && q.along < st.to + 15,
          );
          expect(k, `face at ${q.along.toFixed(0)} m`).toBeGreaterThanOrEqual(
            0,
          );
          // (the stretch the carve itself picks there, on its side)
          const st = world.gen.rockCutStretch(q.along, q.lateral);
          if (st) seen.add(stretches.indexOf(st));
        } else {
          expect(
            walls.some((w) => q.along > w.from - 5 && q.along < w.to + 5),
            `wall at ${q.along.toFixed(0)} m`,
          ).toBe(true);
          lo = Math.min(lo, p.getY(i) - world.road.at(q.along).y);
          hi = Math.max(hi, p.getY(i) - world.road.at(q.along).y);
        }
      }
      // The wall is about its height above the road, not a cliff.
      if (m.name === 'rock-cut-wall')
        expect(hi - Math.max(lo, 0)).toBeLessThan(
          Math.max(...walls.map((w) => w.height)) + 1,
        );
    }
    // every stretch has its face; a cut split by side (one side a bank, e.g. the big hairpin's island side) needs it on
    // one side: a stretch on the other side over the same metres with a face counts for it
    const faceless = stretches.filter(
      (st, i) =>
        !seen.has(i) &&
        ![...seen].some(
          (j) =>
            stretches[j].side !== st.side &&
            stretches[j].from < st.to &&
            stretches[j].to > st.from,
        ),
    );
    expect(faceless).toEqual([]);
  });

  test('the big hairpin: the shale stands right behind the outer lane from the side road on, none of it on the paving', () => {
    const field = world.gen.netField!;
    for (let d = 2018; d <= 2060; d += 2) {
      const sec = rockCutSection(world.road, world.gen, d, 1, newRoadQuery());
      expect(sec, `a face at ${d} m`).not.toBeNull();
      const at = (l: number) => [sec!.x + sec!.tz * l, sec!.z - sec!.tx * l];
      const [x, z] = at(sec!.lo);
      expect(field.occupied(x, z, 0.2, true), `paving at ${d} m`).toBe(false);
      // (8-10 m of rock over the lane, no step along it)
      const [tx, tz] = at(sec!.hi);
      const up = world.gen.height(tx, tz) - world.gen.height(x, z);
      expect(up, `face height at ${d} m`).toBeGreaterThan(7);
      expect(up, `face height at ${d} m`).toBeLessThan(10.5);
    }
  });

  test('the trail lot colliders stay off the stage road', () => {
    for (const c of trailLotLandmark.colliders(world.analytic)) {
      world.road.query(c.x, c.z, q);
      if (q.found)
        expect(Math.abs(q.distance) - q.halfWidth).toBeGreaterThan(1);
    }
  });
});
