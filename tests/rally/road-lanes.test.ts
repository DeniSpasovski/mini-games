import { describe, expect, test } from '@rstest/core';
import {
  LANE_RULE,
  laneProfile,
  type LaneBase,
} from '../../src/games/rally/world/v2/lanes';
import {
  PropTrack,
  type RoadProps,
  type RoadRole,
  SURFACINGS,
} from '../../src/games/rally/world/v2/props';

const props = (role: RoadRole, lanes: [number, number]): RoadProps => ({
  role,
  lanes,
  laneW: 3,
  material: 'asphalt',
  condition: SURFACINGS.asphalt.condition,
});

/**
 * Roads 2.5 lanes along the curve (world/v2/lanes.ts): the pavement's width and the lane lines of a road whose lane
 * count changes along it, from its property track alone.
 */
describe('roads 2.5: lanes along the curve', () => {
  test('one lane count all along: nothing to work out', () => {
    const t = new PropTrack(100, props('street', [1, 1]));
    t.set({ from: 20, to: 60, material: 'road_tarmac_new' });
    expect(
      laneProfile(t, { lanes: [1, 1], oneway: false, laneW: 3 }),
    ).toBeUndefined();
  });

  test('a turn lane opens on the right of a two-way street before its end', () => {
    const base: LaneBase = { lanes: [1, 1], oneway: false, laneW: 3 };
    const t = new PropTrack(100, props('street', [1, 1]));
    t.set({ from: 60, lanes: [2, 1] });
    const p = laneProfile(t, base)!;
    expect(p.runs.map((r) => [r.from, r.to, ...r.lanes])).toEqual([
      [0, 60, 1, 1],
      [60, 100, 2, 1],
    ]);
    // the narrow run keeps its width up to the change; the taper lies in the wider run, a street's 6 m per metre
    const T = LANE_RULE.taper.street * 3;
    expect(p.extra(30)).toEqual([0, 0]);
    expect(p.extra(60)[1]).toBeCloseTo(0, 6);
    expect(p.extra(60 + T / 2)[1]).toBeCloseTo(1.5, 6);
    expect(p.extra(60 + T)[1]).toBeCloseTo(3, 6);
    expect(p.extra(99)).toEqual([0, 3]);
    // the oncoming side never moves
    for (let s = 0; s <= 100; s += 5) expect(p.extra(s)[0]).toBe(0);
    // it widens smoothly: no step in the edge
    for (let s = 0; s < 100; s += 0.5)
      expect(Math.abs(p.extra(s + 0.5)[1] - p.extra(s)[1])).toBeLessThan(0.3);
    // lines: the centre line all along, the new lane's line once the lane has most of its width
    const centre = p.lines.filter((l) => l.kind === 'centre');
    expect(centre.length).toBe(1);
    expect([centre[0].from, centre[0].to, centre[0].t]).toEqual([0, 100, 0]);
    const lane = p.lines.filter((l) => l.kind === 'lane');
    expect(lane.length).toBe(1);
    expect(lane[0].t).toBe(-3);
    expect(lane[0].to).toBe(100);
    expect(lane[0].from).toBeGreaterThan(60 + T * 0.5);
    expect(lane[0].from).toBeLessThan(60 + T);
    expect(p.extra(lane[0].from + 0.25)[1]).toBeGreaterThan(
      3 * LANE_RULE.room - 0.05,
    );
  });

  test('a carriageway drops from three lanes to two and gains one again: long tapers, lines that run on', () => {
    // (built as its two-lane middle, as the way's own cross-section is)
    const base: LaneBase = { lanes: [2, 0], oneway: true, laneW: 3 };
    const t = new PropTrack(600, props('primary', [2, 0]));
    t.set({ from: 0, to: 200, lanes: [3, 0] });
    t.set({ from: 450, lanes: [3, 0] });
    const p = laneProfile(t, base)!;
    expect(p.runs.length).toBe(3);
    const T = LANE_RULE.taper.primary * 3;
    // the third lane lies on the right (the rule's side), the left edge runs straight
    expect(p.half(50)).toEqual([3, 6]);
    expect(p.half(300)).toEqual([3, 3]);
    expect(p.half(590)).toEqual([3, 6]);
    for (let s = 0; s <= 600; s += 10) expect(p.half(s)[0]).toBe(3);
    // closing into the end of the wide run, opening from the start of the next wide run
    expect(p.half(200 - T)[1]).toBeCloseTo(6, 6);
    expect(p.half(200 - T / 2)[1]).toBeCloseTo(4.5, 6);
    expect(p.half(200)[1]).toBeCloseTo(3, 6);
    expect(p.half(450 + T / 2)[1]).toBeCloseTo(4.5, 6);
    // the line between the two lanes that run through is one line end to end
    const mid = p.lines.filter((l) => l.t === 0);
    expect(mid.length).toBe(1);
    expect([mid[0].from, mid[0].to]).toEqual([0, 600]);
    // the third lane's line stops as its lane closes and starts again as it opens
    const outer = p.lines.filter((l) => l.t === -3);
    expect(outer.length).toBe(2);
    expect(outer[0].from).toBe(0);
    expect(outer[0].to).toBeGreaterThan(200 - T);
    expect(outer[0].to).toBeLessThan(200 - T / 2);
    expect(outer[1].from).toBeGreaterThan(450 + T / 2);
    expect(outer[1].to).toBe(600);
  });

  test('a one-way road can gain its lane on the left', () => {
    const base: LaneBase = { lanes: [1, 0], oneway: true, laneW: 3 };
    const t = new PropTrack(80, props('ramp', [1, 0]));
    t.set({ from: 40, lanes: [2, 0] });
    const p = laneProfile(t, base, LANE_RULE, () => 0)!;
    expect(p.half(79)).toEqual([4.5, 1.5]);
    expect(p.extra(79)).toEqual([3, 0]);
    expect(p.lines.map((l) => l.t)).toEqual([1.5]);
  });

  test('a short run takes a short taper: never more than its share of the run', () => {
    const base: LaneBase = { lanes: [1, 1], oneway: false, laneW: 3 };
    const t = new PropTrack(100, props('secondary', [1, 1]));
    t.set({ from: 88, lanes: [2, 1] });
    const p = laneProfile(t, base)!;
    // (30 m by the rule, 12 m of run: 6 m)
    expect(p.extra(88 + 6)[1]).toBeCloseTo(3, 6);
    expect(p.extra(88 + 3)[1]).toBeCloseTo(1.5, 6);
  });
});
