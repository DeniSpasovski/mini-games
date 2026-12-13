import { describe, expect, test } from '@rstest/core';
import { ALL_MAPS } from '../../src/games/rally/maps/all';
import { roadSurfaceAt } from '../../src/games/rally/maps/shared/types';
import {
  ROAD_SURFACE_LEN,
  roadSurfaceIds,
} from '../../src/games/rally/engine/road-surface';
import { paintPieces } from '../../src/games/rally/world/v2/mesh';
import {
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

  test("only Vodno paints its stage's lines, and it preloads the plain twins", () => {
    for (const map of ALL_MAPS) {
      if (!map.network?.stageOnNetwork) continue;
      expect(map.id).toBe('vodno');
      const ids = roadSurfaceIds(map);
      for (const sec of map.road.sections ?? []) {
        const p = (SURFACINGS as Record<string, Surfacing | undefined>)[
          roadSurfaceAt(map.road, sec.from).texture
        ]?.plain;
        if (p) expect(ids).toContain(p.tile);
      }
    }
    expect(ALL_MAPS.some((m) => m.network?.stageOnNetwork)).toBe(true);
  });
});
