import { describe, expect, test } from '@rstest/core';
import { ALL_MAPS } from '../../src/games/rally/maps/all';
import { roadSurfaceAt } from '../../src/games/rally/maps/shared/types';
import { World } from '../../src/games/rally/world/world';
import { inPolygon } from '../../src/games/rally/world/v2/alignment';
import { JUNCTION_ASPHALT } from '../../src/games/rally/world/junctions';
import { applyPatches } from '../../src/games/rally/world/v2/patches';
import {
  PropTrack,
  ROLE_ORDER,
  type RoadProps,
  roleOf,
  SURFACINGS,
} from '../../src/games/rally/world/v2/props';
import type { NetworkPatch } from '../../src/games/rally/world/v2/types';

/**
 * Roads 2.5 property tracks (world/v2/props.ts): what a road is, as a function of the distance along it. The track's
 * own rules, the `setProps` patch, and on every network map that each way has one whole track of known values.
 */
const base: RoadProps = {
  role: 'street',
  lanes: [1, 1],
  laneW: 3,
  material: 'asphalt',
  condition: SURFACINGS.asphalt.condition,
};

describe('property track', () => {
  test('one piece until a span is laid; spans split it, later spans win', () => {
    const t = new PropTrack(100, base);
    expect(t.uniform).toBe(true);
    t.set({ from: 20, to: 60, material: 'road_tarmac_new' });
    t.set({ from: 50, to: 80, lanes: [2, 1] });
    expect(t.spans.map((s) => [s.from, s.to])).toEqual([
      [0, 20],
      [20, 50],
      [50, 60],
      [60, 80],
      [80, 100],
    ]);
    expect(t.at(10).material).toBe('asphalt');
    expect(t.at(30).material).toBe('road_tarmac_new');
    expect(t.at(30).lanes).toEqual([1, 1]);
    expect(t.at(55).material).toBe('road_tarmac_new');
    expect(t.at(55).lanes).toEqual([2, 1]);
    expect(t.at(70).material).toBe('asphalt');
    expect(t.at(70).lanes).toEqual([2, 1]);
    expect(t.at(100).lanes).toEqual([1, 1]);
    // a span boundary belongs to the piece that starts there
    expect(t.at(20).material).toBe('road_tarmac_new');
    expect(t.at(60).material).toBe('asphalt');
  });

  test('a new paving brings its own condition, a span can set its own', () => {
    const t = new PropTrack(100, base);
    t.set({ from: 0, to: 40, material: 'road_tarmac_new' });
    expect(t.at(10).condition).toEqual(SURFACINGS.road_tarmac_new.condition);
    t.set({ from: 0, to: 20, condition: { cracks: 0.9 } });
    expect(t.at(10).condition.cracks).toBe(0.9);
    expect(t.at(10).condition.age).toBe(
      SURFACINGS.road_tarmac_new.condition.age,
    );
    expect(t.at(30).condition.cracks).toBe(
      SURFACINGS.road_tarmac_new.condition.cracks,
    );
  });

  test('pieces alike join again; spans off the way do nothing', () => {
    const t = new PropTrack(100, base);
    t.set({ from: 20, to: 60, role: 'service' });
    t.set({ from: 20, to: 60, role: 'street' });
    expect(t.uniform).toBe(true);
    t.set({ from: 120, to: 140, role: 'service' });
    t.set({ from: 50, to: 50, role: 'service' });
    expect(t.uniform).toBe(true);
    t.set({ from: 90, role: 'service' });
    expect(t.spans.map((s) => [s.from, s.to, s.props.role])).toEqual([
      [0, 90, 'street'],
      [90, 100, 'service'],
    ]);
  });

  test('roles by class: the stage road is primary, a link a ramp, a footpath a trail', () => {
    expect(roleOf('residential', true)).toBe('primary');
    expect(roleOf('motorway_link', false)).toBe('ramp');
    expect(roleOf('path', false, true)).toBe('trail');
    expect(roleOf('service', false)).toBe('service');
    expect(roleOf('tertiary', false)).toBe('secondary');
    expect(ROLE_ORDER.primary).toBeGreaterThan(ROLE_ORDER.street);
    expect(ROLE_ORDER.street).toBeGreaterThan(ROLE_ORDER.service);
    expect(ROLE_ORDER.service).toBeGreaterThan(ROLE_ORDER.trail);
  });

  test('every paving names itself; a junction asphalt is a paving in the list', () => {
    for (const [id, s] of Object.entries(SURFACINGS)) {
      expect(s.id).toBe(id);
      if (s.junction) expect(SURFACINGS[s.junction]).toBeDefined();
    }
    expect(JUNCTION_ASPHALT.road_tarmac_new).toBe('road_tarmac_new_junction');
    expect(JUNCTION_ASPHALT.road_parkway).toBeUndefined();
  });
});

describe('setProps patch', () => {
  const data = {
    stage: { spans: [] },
    nodes: [],
    tagSets: [{}],
    edges: [
      {
        id: '1.0',
        kind: 'service',
        oneway: false,
        pts: [0, 0, 50, 0],
        nodes: [1, 2],
        tags: [[0, 0]],
      },
    ],
  } as unknown as Parameters<typeof applyPatches>[0];

  test('spans are kept per edge in patch order; unknown edges and pavings are reported', () => {
    const patches = [
      { op: 'setProps', edge: '1.0', from: 5, to: 20, material: 'road_city' },
      { op: 'setProps', edge: 'stage', role: 'primary' },
      { op: 'setProps', edge: '1.0', condition: { cracks: 1 } },
      { op: 'setProps', edge: '9.0', material: 'road_city' },
      { op: 'setProps', edge: '1.0', material: 'marble' },
    ] as NetworkPatch[];
    const r = applyPatches(data, patches);
    expect(r.props.get('1.0')).toEqual([
      {
        from: 5,
        to: 20,
        role: undefined,
        material: 'road_city',
        condition: undefined,
      },
      {
        from: undefined,
        to: undefined,
        role: undefined,
        material: undefined,
        condition: { cracks: 1 },
      },
    ]);
    expect(r.props.get('stage')?.length).toBe(1);
    expect(r.missing.length).toBe(2);
  });
});

describe.each(ALL_MAPS.filter((m) => m.network).map((m) => [m.id, m] as const))(
  'property tracks of %s',
  (_id, map) => {
    const world = new World(map);
    const net = world.gen.net!;

    test('every way has one whole track of known roles and pavings', () => {
      for (const w of net.ways) {
        const sp = w.props.spans;
        expect(sp[0].from).toBe(0);
        expect(sp[sp.length - 1].to).toBeCloseTo(w.al.length, 6);
        for (let k = 0; k < sp.length; k++) {
          if (k) expect(sp[k].from).toBe(sp[k - 1].to);
          expect(sp[k].to).toBeGreaterThan(sp[k].from);
          expect(ROLE_ORDER[sp[k].props.role]).toBeDefined();
          expect(SURFACINGS[sp[k].props.material]).toBeDefined();
          expect(sp[k].props.lanes[0]).toBeGreaterThanOrEqual(1);
        }
        expect(w.props.at(0).role).toBe(
          roleOf(w.kind, w.stage, w.tpl.footpath),
        );
      }
      expect(net.stage.props.at(0).role).toBe('primary');
    });

    test('through junctions: the road in line runs through a T uncut, the road joining it ends in a mouth on its edge', () => {
      const field = world.gen.netField!;
      const through = [...net.nodes.values()].filter((n) => n.through);
      if (!map.network!.throughJunctions) {
        expect(through.length).toBe(0);
        expect(net.junctions.some((j) => j.mouth?.host)).toBe(false);
        return;
      }
      expect(through.length).toBeGreaterThan(5);
      for (const n of through) {
        const [a, b] = n.through!;
        expect(a).not.toBe(b);
        // neither is cut back at the node, and they meet in one line there
        const dir = (w: typeof a): [number, number] => {
          const end = w.nodes[1] === n.id;
          expect(end ? w.cut1 : w.cut0).toBe(0);
          const i = end ? w.al.n - 1 : 0;
          // (away from the node)
          return [w.al.tx[i] * (end ? -1 : 1), w.al.tz[i] * (end ? -1 : 1)];
        };
        const da = dir(a);
        const db = dir(b);
        expect(da[0] * db[0] + da[1] * db[1]).toBeCloseTo(-1, 9);
        // a lane laid with the stage road keeps its own junction (the big hairpin's islands)
        for (const e of n.ends) expect(e.way.tpl.stageTarmac).toBeFalsy();
        // every other paved road there ends on the through road's edge, in a mouth of its own
        for (const e of n.ends) {
          if (e.way === a || e.way === b || e.way.tpl.footpath) continue;
          expect(e.atEnd ? e.way.cut1 : e.way.cut0).toBeGreaterThan(1);
          const j = net.junctions.find(
            (q) => q.mouth?.way === e.way && q.nodes[0] === n,
          );
          expect(j?.mouth?.host).toEqual([a, b]);
          // the through road's kerb and sidewalk open for it
          expect(
            (a.mouthGaps?.length ?? 0) + (b.mouthGaps?.length ?? 0),
          ).toBeGreaterThan(0);
          // the mouth drives as one surface: no kerb of the through road across it
          const poly = j!.poly;
          let inside = 0;
          for (let k = 0; k < poly.length; k += 2) {
            // (a little inside the outline, towards its middle)
            const cx = (j!.minX + j!.maxX) / 2;
            const cz = (j!.minZ + j!.maxZ) / 2;
            const x = poly[k] + (cx - poly[k]) * 0.15;
            const z = poly[k + 1] + (cz - poly[k + 1]) * 0.15;
            if (!inPolygon(poly, x, z)) continue;
            inside++;
            const top = field.top(x, z);
            expect(top).toBeDefined();
            expect(
              Math.abs(top!.h - field.junctionHeight(j!, x, z)),
            ).toBeLessThan(0.08);
          }
          expect(inside).toBeGreaterThan(poly.length / 6);
        }
      }
    });

    test('islands: a space lanes enclose is paved, with a kerbed island where it has room', () => {
      const field = world.gen.netField!;
      const opt = map.network!.islands;
      if (!opt) {
        expect(net.channels.length).toBe(0);
        return;
      }
      expect(net.channels.length).toBeGreaterThan(0);
      const except = opt === true ? [] : (opt.except ?? []);
      for (const c of net.channels) {
        // none where the map draws its own (the big hairpin)
        for (const e of except)
          expect(c.cx > e[0] && c.cx < e[2] && c.cz > e[1] && c.cz < e[3]).toBe(
            false,
          );
        // its paving is level with the roads round it: no step onto it anywhere on its rim
        let checked = 0;
        for (const ring of c.gap)
          for (let k = 0; k < ring.length; k += 2) {
            const [x, z] = [ring[k], ring[k + 1]];
            // (a fixed way out of the gap: a share of the way from its middle measured a long gap's road grade)
            const d = Math.hypot(x - c.cx, z - c.cz);
            const out = field.top(
              x + ((x - c.cx) / d) * 0.2,
              z + ((z - c.cz) / d) * 0.2,
            );
            const at = field.top(x, z);
            if (!out || !at || field.channelAt(x, z)?.island) continue;
            // (only where the gap's own paving is on top: a step between two roads there is not the gap's)
            if (Math.abs(at.h - field.channelLevel(c, x, z)) > 0.005) continue;
            checked++;
            expect(Math.abs(out.h - at.h)).toBeLessThan(0.06);
          }
        expect(checked).toBeGreaterThan(20);
        for (const il of c.islands) {
          // an island stands a kerb high, clear of every lane, the land held under it
          const o = il.outline;
          let x = 0;
          let z = 0;
          for (let k = 0; k < o.length; k += 2) {
            x += (o[k] * 2) / o.length;
            z += (o[k + 1] * 2) / o.length;
          }
          const mid = field.channelAt(x, z);
          if (mid?.island) {
            const level = field.channelLevel(c, x, z);
            expect(field.top(x, z)!.h).toBeCloseTo(level + c.kerbH, 6);
            expect(field.top(x, z)!.surface).toBe(
              mid.bed ? 'grass' : 'concrete',
            );
            expect(field.ground(x, z)).toBeLessThan(level);
            expect(field.ground(x, z)).toBeGreaterThan(level - 0.1);
          }
          // (no point of its kerb on a carriageway)
          for (let k = 0; k < o.length; k += 2)
            expect(field.occupied(o[k], o[k + 1], 0, false, true)).toBe(false);
        }
      }
      // (Vodno: the triangle by the start, planted)
      if (map.id === 'vodno') {
        const c = net.channels.find(
          (q) => Math.hypot(q.cx - 1572, q.cz + 1152) < 5,
        );
        expect(c).toBeDefined();
        expect(c!.islands.length).toBe(1);
        expect(c!.islands[0].area).toBeGreaterThan(40);
        expect(c!.islands[0].bed).toBeDefined();
      }
    });

    test("under the map's own stage ribbon the tracks hold the map's road tiles", () => {
      if (!net.stageRibbon) {
        // (the network draws the stage road in its own material)
        expect(net.stage.props.at(0).material).toBe('stage');
        for (const w of net.ways)
          for (const sp of w.props.spans)
            expect(SURFACINGS[sp.props.material].tile).toBeUndefined();
        return;
      }
      // the stage road: its surface sections, station by station
      for (let s = 0; s < net.stage.al.length; s += 25)
        expect(net.stage.props.at(s).material).toBe(
          roadSurfaceAt(map.road, s).texture,
        );
      // a paved side way: one tile, a city map's street asphalt on its streets, or the one a patch lays on it
      const laid = new Map(
        (map.network!.patches ?? []).flatMap((p) =>
          p.op === 'setProps' && p.material ? [[p.edge, p.material]] : [],
        ),
      );
      for (const w of net.ways) {
        if (w.stage || w.tpl.pave !== 'asphalt') continue;
        const m = w.props.at(w.al.length / 2).material;
        expect(SURFACINGS[m].tile).toBe(m);
        if (map.cityStreets?.asphalt && !w.tpl.stageTarmac)
          expect(m).toBe(laid.get(w.id) ?? map.cityStreets.asphalt);
      }
    });
  },
);
