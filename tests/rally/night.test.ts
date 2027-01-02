import { describe, expect, test } from '@rstest/core';
import {
  isNightHour,
  lightNeed,
  moonAt,
  NIGHT,
  NIGHT_FROM,
  NIGHT_UNTIL,
  nightGround,
} from '../../src/games/rally/engine/night';
import { sunAt } from '../../src/games/rally/engine/environment';

describe('night hours', () => {
  test('the day keeps the sun, the small hours switch to the moon', () => {
    for (const h of [5, 6, 8, 12, 16.5, 18, 19])
      expect(isNightHour(h)).toBe(false);
    for (const h of [20, 22, 0, 1, 3, 4.5, 24, 25])
      expect(isNightHour(h)).toBe(true);
  });

  test('night starts after the sun clamp (golden hour stays a day look)', () => {
    expect(NIGHT_FROM).toBeGreaterThan(18);
    expect(NIGHT_UNTIL).toBeLessThan(6);
  });

  test('the moon stays above the horizon all night and moves east to west', () => {
    let last = Infinity;
    for (const h of [20, 22, 0, 2, 4]) {
      const m = moonAt(h);
      expect(m.elevation).toBeGreaterThanOrEqual(8);
      expect(m.elevation).toBeLessThanOrEqual(42);
      // Azimuth (from +Z towards +X): east is 90, falling to the west (270 = -90).
      const az = m.azimuth > 180 ? m.azimuth - 360 : m.azimuth;
      expect(az).toBeLessThan(last);
      last = az;
    }
  });

  test('a dark night gives open ground its least light, and trees no more than it', () => {
    const dark = nightGround(0.02);
    expect(0.02 + dark.missing).toBeCloseTo(NIGHT.floor, 6);
    expect(dark.leafShare).toBeCloseTo(NIGHT.floor * NIGHT.leafFill, 6);
    // (the leaves' fill is an irradiance of 0.06 pi by day)
    expect(dark.leafShare * 0.06 * Math.PI).toBeLessThan(NIGHT.floor);
    // A bright moon needs no help, and no leaf gets more than a day's fill.
    expect(nightGround(0.3).missing).toBe(0);
    expect(nightGround(9).leafShare).toBe(1);
  });

  test('sunAt is unchanged for daylight hours', () => {
    expect(sunAt(12).elevation).toBeCloseTo(58, 5);
    expect(sunAt(6).elevation).toBe(2);
  });

  test('lights fade in as the sun sets', () => {
    expect(lightNeed(sunAt(12).elevation)).toBe(0);
    expect(lightNeed(sunAt(15.5).elevation)).toBe(0);
    const evening = lightNeed(sunAt(17.5).elevation);
    expect(evening).toBeGreaterThan(0.3);
    expect(evening).toBeLessThan(1);
    expect(lightNeed(-20)).toBe(1);
    expect(lightNeed(2)).toBeGreaterThan(lightNeed(8));
  });
});
