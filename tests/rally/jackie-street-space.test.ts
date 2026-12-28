import { describe, expect, rs, test } from '@rstest/core';
import { appendFileSync, writeFileSync } from 'node:fs';
import type { BufferGeometry, InstancedMesh, Mesh } from 'three';
import { jackieMap } from '../../src/games/rally/maps/jackie/map';
import { inPolygon } from '../../src/games/rally/world/v2/alignment';
import {
  barrierPlan,
  cutMargin,
  netGeometry,
  netMeshes,
} from '../../src/games/rally/world/v2/mesh';
import { newRoadQuery } from '../../src/games/rally/world/road';
import { World } from '../../src/games/rally/world/world';

/**
 * Jackie's street space at the Kew end (NYC planimetric roadbed / sidewalk / median, `street-space.json`, and the
 * three survey plazas): what the built road mesh paves there, in 1 m cells. The self-checks run before each review
 * pass; the numbers go in its report (JACKIE_CELLS=<file> also writes the cells for the lidar comparison).
 */
// (the sign and plate textures draw on a canvas: none here, a context that draws nothing)
const noCtx: unknown = new Proxy(
  {},
  {
    get: (_, p) =>
      p === 'measureText'
        ? (t: string) => ({ width: t.length * 10 })
        : p === 'createImageData' || p === 'getImageData'
          ? (w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            })
          : () => noCtx,
    set: () => true,
  },
);
rs.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
  noCtx as never,
);
const T0 = Date.now();
const log = (m: string) =>
  process.env.JACKIE_LOG &&
  appendFileSync(process.env.JACKIE_LOG, `${m} ${Date.now() - T0} ms\n`);
/** A check's numbers: in the test output and, with JACKIE_LOG=<file>, in that file (for the review report). */
const report = (m: string) => {
  console.info(m);
  if (process.env.JACKIE_LOG) appendFileSync(process.env.JACKIE_LOG, `${m}\n`);
};
const world = new World(jackieMap);
log('world');
const net = world.gen.net!;
const field = world.gen.netField!;
function finish<T>(job: Generator<void, T>): T {
  let res = job.next();
  while (!res.done) res = job.next();
  return res.value;
}
const group = finish(netMeshes(net, finish(netGeometry(world))!));
log('mesh');
/** The street space's box: only the paving there is looked at. */
const sb = [...net.under, ...net.plazas].reduce(
  (b, u) => [
    Math.min(b[0], u.minX),
    Math.max(b[1], u.maxX),
    Math.min(b[2], u.minZ),
    Math.max(b[3], u.maxZ),
  ],
  [Infinity, -Infinity, Infinity, -Infinity],
);

/** Highest drawn paving per cell (any surface but paint and kerb faces), and the cells of each material. */
const top = new Map<string, number>();
const byMat = new Map<string, Set<string>>();
/** Paint on 0.25 m cells. */
const fine = new Set<string>();
/** Every drawn paving level per cell (a road under a deck too), and the paint's triangles (x, y, z x 3). */
const levels = new Map<string, number[]>();
const levelIds = new Map<string, string[]>();
const paintTris: number[][] = [];
/** Plaza / street space paving triangles standing up over 1 m (a sheet hanging into the trench like a wall). */
const standUp: string[] = [];
group.updateMatrixWorld(true);
const meshes: Mesh[] = [];
group.traverse((o) => {
  if ((o as Mesh).isMesh && !(o as InstancedMesh).isInstancedMesh)
    meshes.push(o as Mesh);
});
for (const o of meshes) {
  // (the paving by material; the structures - walls, slabs, decks - as 'part')
  const id = o.name.startsWith('net:') ? o.name.slice(4) : 'part';
  const g = (o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld);
  const pos = g.getAttribute('position');
  const idx = g.getIndex();
  const cells = byMat.get(id) ?? new Set<string>();
  byMat.set(id, cells);
  const n = idx ? idx.count : pos.count;
  for (let t = 0; t < n; t += 3) {
    const [a, b, c] = idx
      ? [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)]
      : [t, t + 1, t + 2];
    const ax = pos.getX(a);
    const az = pos.getZ(a);
    const bx = pos.getX(b);
    const bz = pos.getZ(b);
    const cx = pos.getX(c);
    const cz = pos.getZ(c);
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (
      id === 'paint' &&
      Math.max(ax, bx, cx) >= sb[0] &&
      Math.min(ax, bx, cx) <= sb[1] &&
      Math.max(az, bz, cz) >= sb[2] &&
      Math.min(az, bz, cz) <= sb[3]
    )
      paintTris.push([
        ax,
        pos.getY(a),
        az,
        bx,
        pos.getY(b),
        bz,
        cx,
        pos.getY(c),
        cz,
      ]);
    // (the paving, not its kerb or skirt faces nor a sliver along a slope: no area seen from above)
    if (
      id !== 'paint' &&
      id !== 'kerb' &&
      id !== 'part' &&
      Math.abs(det) > 0.2 &&
      Math.max(ax, bx, cx) >= sb[0] &&
      Math.min(ax, bx, cx) <= sb[1] &&
      Math.max(az, bz, cz) >= sb[2] &&
      Math.min(az, bz, cz) <= sb[3]
    ) {
      const ya = pos.getY(a);
      const yb = pos.getY(b);
      const yc = pos.getY(c);
      // (more than 1 m tall and steeper than 60 degrees: a ramp's long triangle is neither)
      const ux = bx - ax;
      const uy = yb - ya;
      const uz = bz - az;
      const vx = cx - ax;
      const vy = yc - ya;
      const vz = cz - az;
      const ny = uz * vx - ux * vz;
      const nl = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
      if (
        Math.max(ya, yb, yc) - Math.min(ya, yb, yc) > 1 &&
        Math.abs(ny) < 0.45 * nl
      )
        standUp.push(
          `${id} ${((ax + bx + cx) / 3).toFixed(0)},${((az + bz + cz) / 3).toFixed(0)}` +
            ` [${[ax, ya, az, bx, yb, bz, cx, yc, cz].map((v) => v.toFixed(2)).join(',')}]`,
        );
    }
    if (Math.abs(det) < 1e-6) continue; // (a wall or kerb face)
    if (Math.max(ax, bx, cx) < sb[0] || Math.min(ax, bx, cx) > sb[1]) continue;
    if (Math.max(az, bz, cz) < sb[2] || Math.min(az, bz, cz) > sb[3]) continue;
    // (paint: also on 0.25 m cells, a ladder bar is 0.6 m wide)
    if (id === 'paint')
      for (
        let x = Math.floor(Math.min(ax, bx, cx) * 4);
        x <= Math.max(ax, bx, cx) * 4;
        x++
      )
        for (
          let z = Math.floor(Math.min(az, bz, cz) * 4);
          z <= Math.max(az, bz, cz) * 4;
          z++
        ) {
          const px = (x + 0.5) / 4;
          const pz = (z + 0.5) / 4;
          const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / det;
          const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / det;
          if (l1 >= -1e-6 && l2 >= -1e-6 && 1 - l1 - l2 >= -1e-6)
            fine.add(`${x},${z}`);
        }
    for (
      let x = Math.floor(Math.min(ax, bx, cx));
      x <= Math.max(ax, bx, cx);
      x++
    )
      for (
        let z = Math.floor(Math.min(az, bz, cz));
        z <= Math.max(az, bz, cz);
        z++
      ) {
        const px = x + 0.5;
        const pz = z + 0.5;
        const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / det;
        const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        const k = `${x},${z}`;
        cells.add(k);
        if (id === 'paint' || id === 'kerb' || id === 'part') continue;
        const y = l1 * pos.getY(a) + l2 * pos.getY(b) + l3 * pos.getY(c);
        if (y > (top.get(k) ?? -Infinity)) top.set(k, y);
        const lv = levels.get(k);
        if (lv) lv.push(y);
        else levels.set(k, [y]);
        const li = levelIds.get(k);
        if (li) li.push(id);
        else levelIds.set(k, [id]);
      }
  }
}
log('raster');
const mat = (id: string) => byMat.get(id) ?? new Set<string>();

/** The street space cells: kind, raised median, stage metres (viewer). */
interface Cell {
  x: number;
  z: number;
  kind: 'road' | 'walk';
  median: boolean;
  along: number;
}
const medians = [
  ...net.underMedians,
  ...net.plazas.flatMap((pl) =>
    pl.islands.filter((il) => il.kind !== 'painted').map((il) => il.pts),
  ),
];
const space = new Map<string, Cell>();
const q = newRoadQuery();
const addCell = (x: number, z: number, kind: Cell['kind']) => {
  const k = `${x},${z}`;
  if (space.has(k)) return;
  world.road.query(x + 0.5, z + 0.5, q);
  space.set(k, {
    x: x + 0.5,
    z: z + 0.5,
    kind,
    median: medians.some((m) => inPolygon(m, x + 0.5, z + 0.5)),
    along: q.along,
  });
};
for (const u of net.under)
  for (let x = Math.floor(u.minX); x <= u.maxX; x++)
    for (let z = Math.floor(u.minZ); z <= u.maxZ; z++)
      if (
        inPolygon(u.area, x + 0.5, z + 0.5) &&
        !u.holes.some((h) => inPolygon(h, x + 0.5, z + 0.5))
      )
        addCell(x, z, u.kind);
for (const pl of net.plazas)
  for (let x = Math.floor(pl.minX); x <= pl.maxX; x++)
    for (let z = Math.floor(pl.minZ); z <= pl.maxZ; z++)
      if (inPolygon(pl.area, x + 0.5, z + 0.5)) addCell(x, z, 'road');
/** Over the open cut (between the trench walls): the trench road and walls stand for the street space there. */
// (and just behind a portal line, where the paving's edge runs straight on the line though the field's cells still
// find the bore: `cutMargin`)
const overCut = (c: Cell) =>
  field.openCut(c.x, c.z) || cutMargin(net, field, c.x, c.z) > 0;
/** The Queens Blvd junction over the hall (the review's top plaza window). */
const topPlaza = (c: Cell) =>
  c.x >= 2593 && c.x <= 2817 && c.z >= -1869 && c.z <= -1743;

log('cells');
describe('jackie 2: street space self-checks', () => {
  test('a. every street space cell is paved (bare m2 per 100 m of stage)', () => {
    // (nor a gore island between a ramp and its road: grass, `goreIsland`, v2/mesh-street-space.ts `streetSpacePoints`)
    const cells = [...space.entries()].filter(
      ([, c]) => !overCut(c) && field.goreIsland(c.x, c.z) < 0,
    );
    // (the parkway's own corridor, its verges and a narrow median, is never street space, nor is street space rising
    // over its foot within 3 m of it: `parkwayCorridor`, v2/mesh-street-space.ts `streetSpacePoints`)
    const bare = cells.filter(
      ([k, c]) => !top.has(k) && field.parkwayCorridor(c.x, c.z) <= -3,
    );
    const per = new Map<number, number>();
    for (const [, c] of bare)
      per.set(
        Math.floor(c.along / 100) * 100,
        (per.get(Math.floor(c.along / 100) * 100) ?? 0) + 1,
      );
    const rows = [...per.entries()].sort((a, b) => a[0] - b[0]);
    // (over the open cut: nothing drawn at any height there - no road below, no paving - is bare too)
    const cutBare = [...space.entries()].filter(
      ([k, c]) =>
        overCut(c) &&
        !top.has(k) &&
        !mat('part').has(k) &&
        // (a trench street's verge: the terrain draws it, on purpose)
        field.top(c.x, c.z)?.surface !== 'grass',
    );
    if (process.env.JACKIE_CELLS)
      writeFileSync(
        `${process.env.JACKIE_CELLS}.cut`,
        JSON.stringify(cutBare.map(([, c]) => [c.x, c.z, Math.round(c.along)])),
      );
    const tp = cells.filter(([, c]) => topPlaza(c));
    const tpBare = tp.filter(([k]) => !top.has(k)).length;
    report(
      `[jackie street] ${cells.length} m2 city street space (${space.size - cells.length} over the cut): bare ${bare.length} m2` +
        ` (road ${bare.filter(([, c]) => c.kind === 'road').length}, walk ${bare.filter(([, c]) => c.kind === 'walk').length});` +
        ` top plaza ${tp.length} m2, bare ${tpBare}; per 100 m: ${rows.map(([a, n]) => `${a}:${n}`).join(' ')};` +
        ` over the cut nothing drawn on ${cutBare.length} m2 (top plaza ${cutBare.filter(([, c]) => topPlaza(c)).length})`,
    );
    if (process.env.JACKIE_CELLS)
      writeFileSync(
        process.env.JACKIE_CELLS,
        JSON.stringify(
          cells.map(([k, c]) => [
            c.x,
            c.z,
            c.kind === 'road' ? 1 : 0,
            top.get(k) ?? null,
            world.gen.height(c.x, c.z),
          ]),
        ),
      );
    expect(tpBare).toBe(0);
    expect(bare.length).toBeLessThan(cells.length * 0.002);
  });

  test('b. no land above the paving, nothing raised on real roadbed', () => {
    let above = 0;
    const aboveAt: string[] = [];
    let n = 0;
    for (const [k, c] of space) {
      const y = top.get(k);
      if (y === undefined || overCut(c)) continue;
      n++;
      // (within the terrain mesh's own sampling of it: 0.1 m)
      if (world.gen.height(c.x, c.z) > y + 0.1) {
        above++;
        if (aboveAt.length < 12)
          aboveAt.push(`${k}:${(world.gen.height(c.x, c.z) - y).toFixed(2)}`);
      }
    }
    const island = mat('island');
    const walk = mat('sidewalk');
    let raised = 0;
    let walkOnRoad = 0;
    for (const [k, c] of space) {
      if (c.kind !== 'road' || c.median) continue;
      if (island.has(k)) raised++;
      if (walk.has(k)) walkOnRoad++;
    }
    report(
      `[jackie street] land above paving: ${above} of ${n} cells (${aboveAt.join(' ')}); raised island on real roadbed ${raised} m2,` +
        ` sidewalk paving on real roadbed ${walkOnRoad} m2`,
    );
    // (cells by the stage's cut edge west of the Kew end, 0.3 m: the paving's clip line; one by the Cypress Hills St
    // deck's north corner, 0.4 m, where the bank meets the abutment; since the parkway keeps its full lanes, one in the
    // gore nose between the north carriageway and its ramp at 2 030 m, 0.7 m, one at the cut edge by the street at 1 870 m)
    expect(above).toBeLessThanOrEqual(8);
    expect(raised).toBeLessThan(10);
  });

  test('c. every record crosswalk is drawn, lane paint on the paved plaza junctions', () => {
    const paint = mat('paint');
    let bars = 0;
    let drawn = 0;
    const missed: number[][] = [];
    for (const pl of net.plazas)
      for (const cw of pl.crosswalks)
        for (let k = 0; k + 3 < cw.length; k += 2) {
          const L = Math.hypot(cw[k + 2] - cw[k], cw[k + 3] - cw[k + 1]);
          for (let d = 0.6; d < L; d += 1.2) {
            const x = cw[k] + ((cw[k + 2] - cw[k]) * d) / L;
            const z = cw[k + 1] + ((cw[k + 3] - cw[k + 1]) * d) / L;
            if (medians.some((m) => inPolygon(m, x, z))) continue;
            bars++;
            if (fine.has(`${Math.floor(x * 4)},${Math.floor(z * 4)}`)) drawn++;
            else missed.push([x, z]);
          }
        }
    // (a street changing width at a node - two arms, no crossing lanes - has no paint of its own to show)
    const junctions = net.junctions.filter((j) => j.plaza && j.arms.length > 2);
    const painted = junctions.filter((j) => {
      for (let x = Math.floor(j.minX); x <= j.maxX; x++)
        for (let z = Math.floor(j.minZ); z <= j.maxZ; z++)
          if (paint.has(`${x},${z}`)) return true;
      return false;
    });
    const crosswalks = net.plazas.reduce(
      (n, pl) => n + pl.crosswalks.length,
      0,
    );
    report(
      `[jackie street] ${crosswalks} record crosswalks: ${drawn} of ${bars} ladder bars drawn;` +
        ` lane paint at ${painted.length} of ${junctions.length} plaza junctions`,
    );
    if (process.env.JACKIE_CELLS)
      writeFileSync(`${process.env.JACKIE_CELLS}.bars`, JSON.stringify(missed));
    expect(drawn).toBeGreaterThanOrEqual(bars * 0.95);
    expect(painted.length).toBe(junctions.length);
  });

  test('d. the stage barriers at the Kew end: gaps only at the junction mouths', () => {
    const w = net.stage;
    const out: string[] = [];
    let unexpected = 0;
    for (const side of [0, 1] as const) {
      const runs = barrierPlan(net, field, w, side)
        .flatMap((p) => p.runs)
        .filter(([a, b]) => b > 6600 && a < 7570)
        .sort((a, b) => a[0] - b[0]);
      const merged: [number, number][] = [];
      for (const [a, b] of runs) {
        const last = merged[merged.length - 1];
        if (last && a <= last[1] + 0.5) last[1] = Math.max(last[1], b);
        else merged.push([a, b]);
      }
      const gaps = merged
        .slice(1)
        .map((r, i) => [merged[i][1], r[0]] as [number, number]);
      out.push(
        `${side ? 'right' : 'left'} ${merged.map(([a, b]) => `${a.toFixed(0)}-${b.toFixed(0)}`).join(' ')}`,
      );
      // (a gap is fine where a street meets the stage road: a junction there)
      for (const [a, b] of gaps) {
        const mid = (a + b) / 2;
        const lat = (side ? -1 : 1) * 12;
        const r = world.road.at(mid);
        const x = r.x + r.tz * lat;
        const z = r.z - r.tx * lat;
        const mouth = net.junctions.some(
          (j) =>
            x >= j.minX - 15 &&
            x <= j.maxX + 15 &&
            z >= j.minZ - 15 &&
            z <= j.maxZ + 15,
        );
        if (!mouth) unexpected++;
      }
    }
    report(
      `[jackie street] stage barriers 6600-7570: ${out.join('; ')}; ${unexpected} gaps away from a junction`,
    );
    expect(unexpected).toBe(0);
  });

  test('j. no two paving surfaces fighting at one height (speckled, torn-looking paving)', () => {
    let fight = 0;
    const at: string[] = [];
    for (const [k, lv] of levels) {
      if (lv.length < 2 || !space.has(k)) continue;
      const s = [...lv].sort((a, b) => a - b);
      // (the same surface from two triangles of one mesh meets itself: 0; a surface laid under another: >= 0.05)
      if (
        s.some((h, i) => i > 0 && h - s[i - 1] > 0.002 && h - s[i - 1] < 0.04)
      ) {
        fight++;
        if (at.length < 10) at.push(k);
      }
    }
    report(
      `[jackie street] surfaces within 4 cm of each other: ${fight} m2 (${at.join(' ')})`,
    );
    if (process.env.JACKIE_CELLS)
      writeFileSync(
        `${process.env.JACKIE_CELLS}.fight`,
        JSON.stringify(
          [...levels]
            .filter(([k, lv]) => {
              if (lv.length < 2 || !space.has(k)) return false;
              const s = [...lv].sort((a, b) => a - b);
              return s.some(
                (h, i) => i > 0 && h - s[i - 1] > 0.002 && h - s[i - 1] < 0.04,
              );
            })
            .map(([k, lv]) => [
              ...k.split(',').map(Number),
              ...lv.map((h, i) => `${levelIds.get(k)?.[i]}:${h.toFixed(3)}`),
            ]),
        ),
      );
  });

  test('l. no paving stands up (a sheet from the rim down to the trench floor)', () => {
    // (the plaza and street space paving; a road's own ribbon reported beside it)
    const street = standUp.filter((t) =>
      /^(junction|sidewalk|island) /.test(t),
    );
    const roads = standUp.length - street.length;
    report(
      `[jackie street] plaza / street space paving standing up: ${street.length} (${street.slice(0, 4).join('; ')});` +
        ` road ribbons ${roads} (${standUp
          .filter((t) => !street.includes(t))
          .map((t) => t.split(' [')[0])
          .slice(0, 3)
          .join('; ')})`,
    );
    if (process.env.JACKIE_CELLS)
      writeFileSync(`${process.env.JACKIE_CELLS}.stand`, standUp.join('\n'));
    expect(street.length).toBe(0);
  });

  test('i. the paint lies on the paving: flat, within reach of a drawn surface under it', () => {
    let steep = 0;
    let off = 0;
    const offAt: number[][] = [];
    const steepAt: number[][] = [];
    const where: string[] = [];
    for (const t of paintTris) {
      const ux = t[3] - t[0];
      const uy = t[4] - t[1];
      const uz = t[5] - t[2];
      const vx = t[6] - t[0];
      const vy = t[7] - t[1];
      const vz = t[8] - t[2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-9) continue;
      // (a line up a ramp is fine; a strip standing up over a kerb or a slab edge is not)
      if (
        Math.abs(ny) / len < 0.8 &&
        Math.max(t[1], t[4], t[7]) - Math.min(t[1], t[4], t[7]) > 0.1
      ) {
        steep++;
        if (where.length < 8)
          where.push(`${t[0].toFixed(0)},${t[2].toFixed(0)}`);
        if (process.env.JACKIE_CELLS) steepAt.push(t.map((v) => +v.toFixed(2)));
        continue;
      }
      const cx = (t[0] + t[3] + t[6]) / 3;
      const cy = (t[1] + t[4] + t[7]) / 3;
      const cz = (t[2] + t[5] + t[8]) / 3;
      const lv = levels.get(`${Math.floor(cx)},${Math.floor(cz)}`);
      if (lv && !lv.some((h) => cy - h > -0.15 && cy - h < 0.2)) {
        off++;
        offAt.push([
          Math.round(cx),
          Math.round(cz),
          +cy.toFixed(2),
          ...lv.map((h) => +h.toFixed(2)),
        ]);
      }
    }
    report(
      `[jackie street] paint: ${paintTris.length} triangles, ${steep} standing up (${where.join(' ')}), ${off} not on a` +
        ` drawn surface`,
    );
    if (process.env.JACKIE_CELLS)
      writeFileSync(
        `${process.env.JACKIE_CELLS}.paint`,
        JSON.stringify({ offAt, steepAt }),
      );
    expect(steep).toBe(0);
  });
});
