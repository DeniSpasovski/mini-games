import { describe, expect, test } from '@rstest/core';
import {
  daylight,
  luminance,
  mieFromTurbidity,
  type SkyStats,
  skyStats,
} from '../../src/games/rally/engine/atmosphere';
import targets from './fixtures/sky-targets.json';

/** Real clear skies with the sun 15 deg up or more (scripts/rally/sky-targets.py). */
const real = Object.values(
  targets as unknown as Record<string, SkyStats>,
).filter((s) => s.sunEl >= 15);
/** Sky patches and the total light; the sky's own light only in clear air (hazy air's aureole warms it past these skies). */
const PAIRS = [
  'total_rg_bg',
  'zenith_rg_bg',
  'midAnti_rg_bg',
  'horizonSide_rg_bg',
  'horizonAnti_rg_bg',
] as const;
const range = (f: (s: SkyStats) => number) => {
  const v = real.map(f);
  return [Math.min(...v), Math.max(...v)];
};
const day = (turbidity: number, el: number, hue: boolean) =>
  skyStats(
    daylight(el, {
      mie: mieFromTurbidity(turbidity),
      altitude: 600,
      albedo: 0.15,
      hue,
    }),
    el,
  );

describe('sky against real clear skies (?skyhue=1)', () => {
  test('every map air and sun height stays inside the real range', () => {
    const misses: string[] = [];
    for (const t of [2, 3, 4])
      for (const el of [18, 30, 41, 53]) {
        const s = day(t, el, true);
        const [lo, hi] = range((r) => r.skyShare);
        if (s.skyShare < lo || s.skyShare > hi)
          misses.push(`t${t} ${el}deg skyShare ${s.skyShare}`);
        for (const k of t <= 3 ? [...PAIRS, 'sky_rg_bg' as const] : PAIRS)
          for (const c of [0, 1]) {
            const [a, b] = range((r) => r[k][c]);
            if (s[k][c] < a - 0.03 || s[k][c] > b + 0.03)
              misses.push(`t${t} ${el}deg ${k}[${c}] ${s[k][c]} (${a}..${b})`);
          }
      }
    expect(misses).toEqual([]);
  });

  test('in hazy air the zenith and horizon sit near the real midday median', () => {
    const median = (f: (s: SkyStats) => number) => {
      const v = real
        .filter((r) => r.sunEl >= 35)
        .map(f)
        .sort((a, b) => a - b);
      return v[v.length >> 1];
    };
    const s = day(4, 45, true);
    for (const k of ['zenith_rg_bg', 'horizonSide_rg_bg'] as const)
      expect(Math.abs(s[k][1] / median((r) => r[k][1]) - 1)).toBeLessThan(0.06);
  });

  test('the correction is a hue: sky brightness and the noon balance stay', () => {
    const before = daylight(41, { mie: 24, altitude: 600, albedo: 0.15 });
    const after = daylight(41, {
      mie: 24,
      altitude: 600,
      albedo: 0.15,
      hue: true,
    });
    expect(
      Math.abs(luminance(after.sky) / luminance(before.sky) - 1),
    ).toBeLessThan(0.02);
    expect(
      Math.abs(luminance(after.sun) / luminance(before.sun) - 1),
    ).toBeLessThan(0.02);
    const noon = day(4, 58, true).total_rg_bg;
    for (const c of noon) expect(Math.abs(c - 1)).toBeLessThan(0.04);
  });

  test('the uncorrected model is bluer than real skies (why the correction exists)', () => {
    const s = day(2, 41, false);
    expect(s.zenith_rg_bg[1]).toBeGreaterThan(
      range((r) => r.zenith_rg_bg[1])[1],
    );
  });
});
