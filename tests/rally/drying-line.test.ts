import { describe, expect, it } from '@rstest/core';
import { vodnoMap } from '../../src/games/rally/maps/vodno/map';
import {
  DRY_BREAK,
  DRY_TRACK,
  dryTrack,
} from '../../src/games/rally/world/drying-line';
import { WEATHER_LOOKS, WEATHERS } from '../../src/games/rally/weather';
import { World } from '../../src/games/rally/world/world';

describe('the drying line after the rain', () => {
  it('is two strips, a wheel apart, with damp between and beside them', () => {
    for (const x of [0, 40, 91.5]) {
      for (const side of [-1, 1])
        expect(dryTrack(side * DRY_TRACK.at, x, 7)).toBeGreaterThanOrEqual(
          DRY_BREAK.least,
        );
      expect(dryTrack(0, x, 7)).toBe(0);
      expect(dryTrack(1.5, x, 7)).toBe(0);
    }
  });

  it('only after the rain', () => {
    for (const w of WEATHERS)
      expect((WEATHER_LOOKS[w].drying ?? 0) > 0).toBe(w === 'post_rain');
  });

  it('runs along the road the wheels are on', () => {
    const world = new World(vodnoMap, vodnoMap.stages[0]);
    const s = world.road.at(600);
    const at = (lat: number) =>
      world.roofed(s.x + s.tz * lat, s.y, s.z - s.tx * lat);
    const driest = () =>
      Math.max(...Array.from({ length: 61 }, (_, i) => at(i * 0.1 - 3)));
    expect(driest()).toBe(0);
    world.drying = 0.7;
    expect(driest()).toBeGreaterThan(0.3);
    expect(driest()).toBeLessThanOrEqual(0.7);
    // (on the verge: none)
    expect(at(s.halfWidth + 1)).toBe(0);
  });
});
