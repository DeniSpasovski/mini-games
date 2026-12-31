import { describe, expect, test } from '@rstest/core';
import { ALL_MAPS } from '../../src/games/rally/maps/all';
import { roadSurfaceAt } from '../../src/games/rally/maps/shared/types';
import {
  ROAD_SURFACE_LEN,
  roadSurfaceIds,
} from '../../src/games/rally/engine/road-surface';
import { World } from '../../src/games/rally/world/world';
import { laneLines, paintPieces } from '../../src/games/rally/world/v2/mesh';
import {
  LINE_SETS,
  type Surfacing,
  SURFACINGS,
} from '../../src/games/rally/world/v2/props';

/**
 * Roads 2.5 step 4 (NetworkDef.stageOnNetwork): the stage road's lines are paint on its curve, not part of its tile. A
 * lined tile names its plain twin and its lines; the paint repeats the tile's own wear; only Vodno has it on.
 */
const lined = Object.values(SURFACINGS as Record<string, Surfacing>).filter(
  (s) => s.plain,
);

describe('roads 2.5: stage lines', () => {
  test('every lined tile has a plain twin of the same length, and lines in the road', () => {
    expect(lined.length).toBeGreaterThan(0);
    for (const s of lined) {
      const p = s.plain!;
      expect(s.lines).toBe(true);
      expect(SURFACINGS[p.tile].lines).toBe(false);
      const len = ROAD_SURFACE_LEN as Record<string, number>;
      expect(len[p.tile]).toBe(len[s.tile!]);
      expect(p.period).toBe(len[s.tile!]);
      for (const l of [p.left, p.centre, p.right])
        if (l !== 'solid')
          for (const [a, b] of l) {
            expect(a).toBeGreaterThanOrEqual(0);
            expect(b).toBeGreaterThan(a);
            expect(b).toBeLessThanOrEqual(p.period);
          }
    }
  });

  test('paint pieces: a solid line is the run, a worn one repeats inside it', () => {
    expect(paintPieces('solid', 7, 3, 20)).toEqual([[3, 20]]);
    const worn: [number, number][] = [
      [0, 2],
      [4, 6],
    ];
    expect(paintPieces(worn, 7, 3, 16)).toEqual([
      [4, 6],
      [7, 9],
      [11, 13],
      [14, 16],
    ]);
    // (a sliver at the run's end is left out)
    expect(paintPieces(worn, 7, 5.98, 6.5)).toEqual([]);
  });

  test('the maps whose stage the network draws preload the plain twins of its lined tiles', () => {
    const drawn = ALL_MAPS.filter((m) => m.network?.stageOnNetwork);
    expect(drawn.map((m) => m.id).sort()).toEqual([
      'ajvatovci',
      'petralica',
      'vodno',
    ]);
    for (const map of drawn) {
      const ids = roadSurfaceIds(map);
      for (const sec of map.road.sections ?? []) {
        const p = (SURFACINGS as Record<string, Surfacing | undefined>)[
          roadSurfaceAt(map.road, sec.from).texture
        ]?.plain;
        if (p) expect(ids).toContain(p.tile);
      }
    }
  });

  test('lines follow the lanes: a lane added on one side, the other keeps its lane from its edge', () => {
    const map = ALL_MAPS.find((m) => m.id === 'vodno')!;
    const net = new World(map).gen.net!;
    const w = net.stage;
    // (Vodno's first crossroad: two lanes uphill, the downhill lane 3.2 m from the left edge, a double centre line)
    const pr = w.props.at(405);
    // (... which parts round the turn lane: one line on either side of it)
    expect(pr.centre).toBe('double');
    expect(w.props.at(420).centre ?? 'single').toBe('single');
    expect(pr.lanes).toEqual([2, 1]);
    expect(pr.lines).toBe('white');
    expect(w.props.at(446).gap).toBe('left');
    expect(w.props.at(446).centre).toBe('none');
    expect(w.props.at(300).lanes).toEqual(w.tpl.lanes);
    const fr = {} as never;
    const at = (L: number, R: number) =>
      laneLines(
        w,
        pr,
        LINE_SETS.white,
        () => L,
        () => R,
      );
    // widened: 9.3 m, centre lines 1.45 m left of the reference line, the line between the uphill lanes in their middle
    const wide = at(4.65, 4.65);
    const ts = wide.map((l) => l.at(fr));
    expect(ts[0]).toBeCloseTo(1.45 - 0.12);
    expect(ts[1]).toBeCloseTo(1.45 + 0.12);
    expect(ts[2]).toBeCloseTo((1.45 - 4.65) / 2);
    expect(wide[2].shown!(fr)).toBe(true);
    // not widened yet: the line between the uphill lanes waits for room
    expect(at(3.2, 3.2)[2].shown!(fr)).toBe(false);
    // the template's lanes: one centre line on the reference line, nothing between lanes
    const plain = laneLines(
      w,
      w.props.at(300),
      LINE_SETS.white,
      () => 2.9,
      () => 2.9,
    );
    expect(plain.length).toBe(1);
    expect(plain[0].at(fr)).toBe(0);
  });
});
