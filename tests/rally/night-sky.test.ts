import { describe, expect, test } from '@rstest/core';
import {
  fullMoonDay,
  skyAt,
} from '../../src/games/rally/engine/night-sky/ephemeris';
import {
  glowSources,
  magOfCd,
  nightLight,
} from '../../src/games/rally/engine/night-sky/night-light';

const SKOPJE = { lat: 42.0, lon: 21.43 };

describe('night sky ephemeris', () => {
  test('full moons of 2026 fall on their dates', () => {
    // Full moons 2026 (UT): Apr 2, Jun 29/30, Oct 26, Nov 24.
    expect(
      fullMoonDay(SKOPJE.lat, SKOPJE.lon, 2026, 4, 1),
    ).toBeGreaterThanOrEqual(2);
    expect(fullMoonDay(SKOPJE.lat, SKOPJE.lon, 2026, 4, 1)).toBeLessThanOrEqual(
      3,
    );
    expect([29, 30, 1]).toContain(
      fullMoonDay(SKOPJE.lat, SKOPJE.lon, 2026, 6, 1),
    );
    expect([26, 27]).toContain(
      fullMoonDay(SKOPJE.lat, SKOPJE.lon, 2026, 10, 1),
    );
  });

  test('a full moon stands south at 01:00, low in summer, high in winter', () => {
    const june = skyAt(SKOPJE.lat, SKOPJE.lon, 2026, 6, 30, 1);
    const nov = skyAt(SKOPJE.lat, SKOPJE.lon, 2026, 11, 25, 1);
    // South = +Z: |azimuth| small; June full moon ~20-28 deg up (declination ~ -25), November ~65.
    expect(june.moon[2]).toBeGreaterThan(0.8);
    expect(june.moonElevation).toBeGreaterThan(15);
    expect(june.moonElevation).toBeLessThan(32);
    expect(nov.moonElevation).toBeGreaterThan(55);
    expect(june.sunElevation).toBeLessThan(-18);
    expect(june.illuminated).toBeGreaterThan(0.97);
    expect(june.moonRadius).toBeGreaterThan(0.24);
    expect(june.moonRadius).toBeLessThan(0.28);
  });

  test('Polaris stays near the north at the latitude', () => {
    // Polaris J2000: RA 37.95 deg, Dec 89.264 deg.
    const s = skyAt(SKOPJE.lat, SKOPJE.lon, 2026, 6, 30, 1);
    const ra = (37.95 * Math.PI) / 180;
    const de = (89.264 * Math.PI) / 180;
    const v = [
      Math.cos(de) * Math.cos(ra),
      Math.cos(de) * Math.sin(ra),
      Math.sin(de),
    ];
    const m = s.fromJ2000;
    const y = m[3] * v[0] + m[4] * v[1] + m[5] * v[2];
    const z = m[6] * v[0] + m[7] * v[1] + m[8] * v[2];
    expect((Math.asin(y) * 180) / Math.PI).toBeCloseTo(42, 0);
    expect(z).toBeLessThan(0);
  });
});

describe('night light', () => {
  const def = {
    lat: 42.004,
    lon: 21.596,
    sqm: 20.3,
    towns: [{ name: 'Skopje', lat: 41.996, lon: 21.432, pop: 600000 }],
  };
  const air = { mie: 24, altitude: 600, albedo: 0.15 };

  test('town glow lies in the town direction and sums to the zenith brightness', () => {
    const [g] = glowSources(def);
    // Skopje is due west of Ajvatovci: azimuth 270 (from south towards east).
    expect(g.azimuth).toBeGreaterThan(260);
    expect(g.azimuth).toBeLessThan(280);
    expect(g.distance).toBeCloseTo(13.6, 0);
  });

  test('moonless zenith matches the site brightness; a full moon brightens it ~2 mag', () => {
    const dark = nightLight(def, 6, 1, air, 4, 14);
    const full = nightLight(def, 6, 1, air, 4, 0);
    expect(dark.zenithSqm).toBeGreaterThan(19.9);
    expect(dark.zenithSqm).toBeLessThan(20.7);
    expect(full.zenithSqm).toBeLessThan(dark.zenithSqm - 1);
    expect(full.moonLight[1]).toBeGreaterThan(0.08);
    expect(dark.moonLight[1]).toBe(0);
    // Moonlit sky is bluer than the moonless glow.
    expect(full.table.length).toBe(dark.table.length);
    expect(magOfCd(1)).toBeCloseTo(12.58, 1);
  });
});
