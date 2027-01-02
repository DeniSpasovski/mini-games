// A released v1 map moved onto the road network (`NetworkDef.stageKept`) keeps its drive: the same ground, the same
// surfaces and the same solid things along the stage as before the move.
import { describe, expect, test } from '@rstest/core';
import { Vector3 } from 'three';
import {
  ajvatovciBase,
  ajvatovciMap,
} from '../../src/games/rally/maps/ajvatovci/map';
import { galichicaMap } from '../../src/games/rally/maps/galichica/map';
import { petralicaMap } from '../../src/games/rally/maps/petralica/map';
import type { MapDef } from '../../src/games/rally/maps/shared/types';
import { SURFACES } from '../../src/games/rally/physics/surfaces';
import type {
  GroundSample,
  StaticCollider,
} from '../../src/games/rally/physics/types';
import {
  ST_GROUND,
  type Way,
  worldT,
} from '../../src/games/rally/world/v2/network';
import { inPolygon, pointAt } from '../../src/games/rally/world/v2/alignment';
import { stageEdges } from '../../src/games/rally/world/v2/mesh';
import { mudTracksOf } from '../../src/games/rally/world/v2/mud-tracks';
import { turnsOf } from '../../src/games/rally/world/v2/turn-tracks';
import { newRoadQuery } from '../../src/games/rally/world/road';
import { World } from '../../src/games/rally/world/world';

const sample = (): GroundSample => ({
  height: 0,
  normal: new Vector3(),
  surface: SURFACES.tarmac,
});

/** The same drive on a stage of `map` as on its v1 self. */
function keepsDrive(map: MapDef, v1: World, v2: World): void {
  test('ground height and surface are v1, on the road and round it', () => {
    const a = sample();
    const b = sample();
    let worst = 0;
    let surfaces = 0;
    for (let d = 0; d < v1.road.length; d += 4) {
      const s = v1.road.at(d);
      for (const t of [-60, -25, -12, -6, -3, -1.5, 0, 1.5, 3, 6, 12, 25, 60]) {
        const x = s.x + s.tz * t;
        const z = s.z - s.tx * t;
        v1.sampleGround(x, z, a);
        v2.sampleGround(x, z, b);
        worst = Math.max(worst, Math.abs(a.height - b.height));
        if (a.surface.id !== b.surface.id) surfaces++;
      }
    }
    expect(worst).toBeLessThan(0.001);
    expect(surfaces).toBe(0);
  });

  test('nothing solid is new or gone within 8 m of the stage road', () => {
    // (by place, within a metre: a tree's branches are many capsules, and its variant may be drawn differently)
    const near = (w: World) => {
      // (each once: it is near several of the points)
      const found = new Set<StaticCollider>();
      const out: StaticCollider[] = [];
      for (let d = 0; d < w.road.length; d += 4) {
        const s = w.road.at(d);
        const n = w.queryColliders(s.x, s.z, 8, out);
        for (let i = 0; i < n; i++) found.add(out[i]);
      }
      return [...found];
    };
    const lone = (a: StaticCollider[], b: StaticCollider[]) =>
      a.filter((c) => !b.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 1));
    const before = near(v1);
    const after = near(v2);
    expect(before.length).toBeGreaterThan(100);
    expect(lone(after, before)).toEqual([]);
    expect(lone(before, after)).toEqual([]);
  });

  test('no house is lost to the network', () => {
    const lost = (map.buildings ?? []).filter(
      (b) =>
        v1.buildings.contains(b.x, b.z, 0.1) &&
        !v2.buildings.contains(b.x, b.z, 0.1),
    );
    expect(lost).toEqual([]);
  });
}

describe('ajvatovci keeps its v1 drive on the road network', () => {
  const v1 = new World(ajvatovciBase, ajvatovciBase.stages[0]);
  const v2 = new World(ajvatovciMap, ajvatovciMap.stages[0]);
  keepsDrive(ajvatovciMap, v1, v2);

  test('the network paving drives as tarmac', () => {
    const g = sample();
    let on = 0;
    let all = 0;
    for (const w of v2.gen.netField!.net.ways) {
      if (w.stage || w.internal) continue;
      const { al } = w;
      for (let i = 0; i < al.n; i++) {
        if (al.s[i] < w.cut0 || al.s[i] > al.length - w.cut1) continue;
        const u = worldT(w, i, 0, 0);
        v2.sampleGround(al.x[i] + al.tz[i] * u, al.z[i] - al.tx[i] * u, g);
        if (g.surface.id === 'tarmac') on++;
        all++;
      }
    }
    expect(all).toBeGreaterThan(1000);
    expect(on / all).toBeGreaterThan(0.98);
  });

  test('the network paving lies on that ground', () => {
    const net = v2.gen.netField!.net;
    const field = v2.gen.netField!;
    let worst = 0;
    let n = 0;
    let drops = 0;
    const check = (h: number, x: number, z: number) => {
      // (the ground as driven and drawn: its 1 m grid; along a drop up to the road's own level, over
      // the grid's slope)
      const ground = v2.heightfield.height(x, z);
      const over = h - ground > 0.05;
      const off = over ? h - v2.gen.height(x, z) : Math.abs(h - ground);
      worst = Math.max(worst, off);
      if (over) drops++;
      n++;
    };
    for (const w of net.ways) {
      if (w.stage || w.internal) continue;
      const { al } = w;
      for (let i = 0; i < al.n; i++) {
        if (al.s[i] < w.cut0 || al.s[i] > al.length - w.cut1) continue;
        // (a deck keeps its own height)
        if (w.st[i] !== ST_GROUND) continue;
        for (const t of [-w.sec.paveR, 0, w.sec.paveL]) {
          const u = worldT(w, i, 0, t);
          check(
            net.surfaceAt(w, i, 0, t),
            al.x[i] + al.tz[i] * u,
            al.z[i] - al.tx[i] * u,
          );
        }
      }
    }
    for (const j of net.junctions)
      for (let k = 0; k < j.poly.length; k += 2) {
        const [x, z] = [j.poly[k], j.poly[k + 1]];
        // (one at a bridge's end reaches onto its deck)
        if (net.atKeptDeck(j) && !Number.isNaN(net.deckLevel!(x, z))) continue;
        check(field.junctionHeight(j, x, z), x, z);
      }
    expect(n).toBeGreaterThan(1000);
    expect(worst).toBeLessThan(0.05);
    expect(drops / n).toBeLessThan(0.02);
  });

  test('every bridge ends at the level of the road it meets', () => {
    const paths = v2.gen.paths!;
    const p = { x: 0, z: 0 };
    const q = { x: 0, z: 0 };
    let ends = 0;
    for (const pi of v2.gen.deckPaths()) {
      const L = paths.lengths[pi];
      for (const [a, b] of [
        [0, 1],
        [L, L - 1],
      ]) {
        paths.pointAt(pi, a, p);
        paths.pointAt(pi, b, q);
        const h = v2.gen.height(2 * p.x - q.x, 2 * p.z - q.z);
        const off = Math.abs(h - v2.gen.pathHeight(pi, a));
        expect(off, `${paths.paths[pi].kind} ${p.x} ${p.z}`).toBeLessThan(0.2);
        ends++;
      }
    }
    expect(ends).toBeGreaterThan(20);
  });

  test('the bridge road over the A2 widens into its junctions, a trail crosses the canal', () => {
    const paths = v2.gen.paths!;
    const decks = v2.gen.deckPaths().map((pi) => {
      const [x, z] = paths.paths[pi].pts;
      return { x, z, length: paths.lengths[pi] };
    });
    // (100 m between the two junctions, the bridge itself only the middle of it)
    const over = decks.filter((d) => Math.hypot(d.x + 3412, d.z - 830) < 60);
    expect(over).toHaveLength(1);
    expect(over[0].length).toBeLessThan(60);
    for (const [x, z] of [
      [-3429.4, 782.8],
      [-3395, 876.8],
    ]) {
      const j = v2.gen.net!.junctions.find((q) =>
        q.nodes.some((o) => Math.hypot(o.x - x, o.z - z) < 3),
      )!;
      expect(j.arms.length).toBe(4);
      for (const arm of j.arms) {
        expect(arm.cut).toBeGreaterThan(9);
        expect(arm.way.sec.paint.filter((l) => !l.dash)).toHaveLength(2);
      }
    }
    expect(decks.some((d) => Math.hypot(d.x - 200, d.z - 2367) < 20)).toBe(
      false,
    );
  });

  test('every side road turns onto the road it joins, on the paving', () => {
    const net = v2.gen.net!;
    const turns = turnsOf(v2, net);
    const g = sample();
    let on = 0;
    let all = 0;
    for (const { line } of turns)
      for (const [x, z] of line) {
        v2.sampleGround(x, z, g);
        if (g.surface.id.startsWith('tarmac')) on++;
        all++;
      }
    // (a middle line cuts a tight corner at most)
    expect(on / all).toBeGreaterThan(0.9);
    // each junction pad has one through it (but a bend where two ways meet, and where one-way roads
    // merge or a two-way one splits into them)
    const bare = net.junctions.filter(
      (j) =>
        (j.mouth ||
          (j.arms.length > 2 &&
            j.arms.filter((a) => !a.way.oneway).length > 1)) &&
        !turns.some((t) => t.line.some(([x, z]) => inPolygon(j.poly, x, z))),
    );
    expect(bare.map((j) => [j.minX, j.minZ])).toEqual([]);
  });

  test('an unpaved lane leaves its dirt on the asphalt it comes in to', () => {
    const tracks = mudTracksOf(v2, v2.gen.net!);
    const g = sample();
    // (by where on the asphalt they start: a lane that runs on as a paved one, and one that ends on a road's side)
    for (const [x, z, n] of [
      [1106, -278, 1],
      [1310, -238, 2],
    ]) {
      const here = tracks.filter(
        ({ line }) => Math.hypot(line[0][0] - x, line[0][1] - z) < 2,
      );
      expect(here).toHaveLength(n);
      for (const { line, from } of here) {
        // (at its first metres a turn may still cross the lane's own ground)
        const past = line.filter((v) => v[5] >= from + 0.5);
        const on = past.filter(([px, pz]) => {
          v2.sampleGround(px, pz, g);
          return g.surface.id.startsWith('tarmac');
        });
        expect(on.length / past.length).toBeGreaterThan(0.9);
      }
    }
  });

  test('a slip road whose lane runs on as the third is flush with it', () => {
    let n = 0;
    for (const w of v2.gen.net!.ways)
      for (const end of [0, 1] as const) {
        if (w.laneOn?.[end] === undefined) continue;
        n++;
        const node = v2.gen.net!.nodes.get(w.nodes[end])!;
        const on = node.ends.find((e) => e.way.sec.lanesF > 2)!;
        const edge = ({ way, atEnd }: { way: Way; atEnd: boolean }) => {
          const p = { x: 0, z: 0, tx: 0, tz: 0 };
          pointAt(way.al, atEnd ? way.al.length : 0, p);
          const t = -way.sec.paveR;
          return [p.x + p.tz * t, p.z - p.tx * t, p.tx, p.tz];
        };
        const [a, b] = [edge({ way: w, atEnd: end === 1 }), edge(on)];
        // (how far one edge stands off the other, across the road)
        const step = (a[0] - b[0]) * b[3] - (a[1] - b[1]) * b[2];
        expect(Math.abs(step)).toBeLessThan(0.25);
      }
    expect(n).toBe(5);
  });

  test('the network draws the stage road as wide as it drives', () => {
    const net = v2.gen.net!;
    expect(net.stageOnNetwork).toBe(true);
    const { l, r } = stageEdges(net, v2.road.samples);
    v2.road.samples.forEach((s, i) => {
      expect(l[i]).toBeCloseTo(s.halfWidth, 1);
      expect(r[i]).toBeCloseTo(s.halfWidth, 1);
    });
  });

  test("its streets run over the map's bridges on their decks", () => {
    const net = v2.gen.net!;
    const field = v2.gen.netField!;
    const { gen } = v2;
    const at = { x: 0, z: 0 };
    let n = 0;
    for (const pi of gen.deckPaths()) {
      if (gen.streetReach(pi) === undefined) continue;
      n++;
      const half = gen.paths!.lengths[pi] / 2;
      gen.paths!.pointAt(pi, half, at);
      expect(field.top(at.x, at.z)!.h).toBeCloseTo(gen.pathHeight(pi, half), 1);
      expect(gen.deckHalfWidth(pi, half)).toBeGreaterThanOrEqual(
        net.deckReach(at.x, at.z)!,
      );
    }
    expect(n).toBeGreaterThan(15);
  });

  test("every paved road within 1.5 km of the stage is the network's", () => {
    const field = v2.gen.netField!;
    const stage: number[][] = [];
    for (let d = 0; d < v2.road.length; d += 10) {
      const s = v2.road.at(d);
      stage.push([s.x, s.z]);
    }
    const old: number[][] = [];
    // (the map's own paths: the v1 ones, the street along the A2 moved clear of it)
    for (const p of ajvatovciMap.paths ?? []) {
      if (p.surface !== 'tarmac') continue;
      let run = 0;
      for (let i = 0; i + 3 < p.pts.length; i += 2) {
        const [ax, az, bx, bz] = p.pts.slice(i, i + 4);
        const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
        for (let k = 0; k < n; k++) {
          const x = ax + ((bx - ax) * k) / n;
          const z = az + ((bz - az) * k) / n;
          const off = Math.min(
            ...stage.map(([sx, sz]) => Math.hypot(sx - x, sz - z)),
          );
          // (the stage road's own paving)
          if (off < 4 || off > 1450 || field.onPaving(x, z)) run = 0;
          else if (++run === 15) old.push([x, z]);
        }
      }
    }
    // (the hill road: its drawn line eases up to 5 m off the mapped one)
    expect(old.map(([x, z]) => [Math.round(x), Math.round(z)])).toEqual([
      [1728, -280],
    ]);
  });

  test('a one-way street keeps the width it had', () => {
    // (the divided road past Ilinden and the roundabout: one OSM lane each)
    const ways = v2.gen.net!.ways.filter((w) =>
      /^(428462774|1288238695|1395463180)\./.test(w.id),
    );
    expect(ways.length).toBeGreaterThan(10);
    for (const w of ways)
      expect(w.sec.paveL + w.sec.paveR).toBeCloseTo(
        w.kind === 'tertiary' ? 6 : 5.5,
        1,
      );
  });

  test('no paved road is left to v1', () => {
    const field = v2.gen.netField!;
    let all = 0;
    let bare = 0;
    for (const { pts, surface } of ajvatovciMap.paths!) {
      if (surface !== 'tarmac') continue;
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const [x, z] = [
          (pts[i] + pts[i + 2]) / 2,
          (pts[i + 1] + pts[i + 3]) / 2,
        ];
        all++;
        if (!field.onPaving(x, z)) bare++;
      }
    }
    expect(bare / all).toBeLessThan(0.02);
  });
});

describe('galichica keeps its v1 drive on the road network', () => {
  const base: MapDef = { ...galichicaMap, network: undefined };
  // (the west climb: the network's one junction is by its start)
  const west = galichicaMap.stages.find((s) => s.id === 'galichica_west')!;
  const v2 = new World(galichicaMap, west);
  keepsDrive(galichicaMap, new World(base, west), v2);

  test('its side road is washed out along some of its edge, never by the stage road', () => {
    const worn = v2.gen.net!.worn!;
    const pts = worn.runs.flatMap((r) => r.pts);
    const washed = pts.filter((p) => p.wash > 0.5);
    expect(washed.length / pts.length).toBeGreaterThan(0.1);
    expect(washed.length / pts.length).toBeLessThan(0.6);
    for (const p of washed) {
      // the drawn ground lies lower just past the edge, by a hand's depth at most
      const sink = worn.sink(p.x + p.nx * 0.2, p.z + p.nz * 0.2);
      expect(sink).toBeGreaterThan(0.04);
      expect(sink).toBeLessThan(0.15);
    }
    for (let d = 0; d < v2.road.length; d += 2) {
      const s = v2.road.at(d);
      expect(worn.sink(s.x, s.z)).toBe(0);
    }
  });
});

describe('petralica keeps its v1 drive on the road network', () => {
  const v1Map: MapDef = { ...petralicaMap, network: undefined };
  // (the move itself; the village fences are new scenery, checked below)
  const moved: MapDef = {
    ...petralicaMap,
    network: { ...petralicaMap.network!, yards: undefined },
  };
  const v1 = new World(v1Map, v1Map.stages[0]);
  const v2 = new World(moved, moved.stages[0]);
  keepsDrive(petralicaMap, v1, v2);

  // (a track's baked line starts at the verge: cut there, its asphalt ended short of the road or beside it)
  test('every asphalt side road opens onto the stage road in a mouth', () => {
    const net = v2.gen.net!;
    const mouths = new Set(net.junctions.map((j) => j.mouth?.way.id));
    const q = newRoadQuery();
    const beside = net.ways.filter(
      (w) =>
        !w.stage &&
        w.kind !== 'trunk' &&
        [0, w.al.n - 1].some((i) => {
          v2.road.query(w.al.x[i], w.al.z[i], q);
          return q.found && q.distance < 12 && q.along > 20;
        }),
    );
    expect(beside.length).toBeGreaterThan(14);
    expect(beside.filter((w) => !mouths.has(w.id)).map((w) => w.id)).toEqual(
      [],
    );
  });

  // the yards by the road in Ginovci are fenced at the verge, as they are there (5.2 m off its middle)
  test('no village fence or parked car stands on the stage road or its verge', () => {
    const w = new World(petralicaMap, petralicaMap.stages[0]);
    const out: StaticCollider[] = [];
    const bare: StaticCollider[] = [];
    let added = 0;
    for (let d = 0; d < w.road.length; d += 2) {
      const s = w.road.at(d);
      const n = w.queryColliders(s.x, s.z, 20, out);
      const m = v2.queryColliders(s.x, s.z, 20, bare);
      added += n - m;
      for (const c of out.slice(0, n))
        if (!bare.slice(0, m).some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 1))
          expect(Math.hypot(c.x - s.x, c.z - s.z)).toBeGreaterThan(5);
    }
    expect(added).toBeGreaterThan(100);
  });
});
