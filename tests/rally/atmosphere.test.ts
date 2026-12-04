import { describe, expect, test } from '@rstest/core';
import {
  canopyLift,
  daylight,
  lowSunLift,
  luminance,
  mieFromTurbidity,
  noonGroundLight,
  sampleSkyView,
} from '../../src/games/rally/engine/atmosphere';

const HAZY = { mie: mieFromTurbidity(4), altitude: 600, albedo: 0.15 };
const CLEAR = { mie: mieFromTurbidity(2), altitude: 600, albedo: 0.15 };
const sinD = (deg: number) => Math.sin((deg * Math.PI) / 180);

describe('physical light atmosphere', () => {
  const noon = daylight(58, HAZY);
  const morning = daylight(20, HAZY);
  const low = daylight(5, HAZY);

  test('noon light on flat ground is white (daylight balance) and the sun ~4.5', () => {
    const total = [0, 1, 2].map((c) => noon.sun[c] * sinD(58) + noon.sky[c]);
    const l = luminance(total);
    for (const c of total) expect(Math.abs(c / l - 1)).toBeLessThan(0.08);
    expect(luminance(noon.sun)).toBeGreaterThan(3.5);
    expect(luminance(noon.sun)).toBeLessThan(5);
  });

  test('a low sun is dimmer and redder; the sky blue', () => {
    expect(luminance(low.sun)).toBeLessThan(luminance(noon.sun) * 0.6);
    expect(low.sun[2] / low.sun[0]).toBeLessThan(0.3);
    expect(noon.sun[2] / noon.sun[0]).toBeGreaterThan(0.75);
    expect(noon.sky[2]).toBeGreaterThan(noon.sky[0]);
  });

  test('the sky carries a larger share of the light as the sun sinks, and in hazy air', () => {
    const share = (d: typeof noon, el: number) =>
      luminance(d.sky) / (luminance(d.sun) * sinD(el) + luminance(d.sky));
    expect(share(noon, 58)).toBeGreaterThan(0.1);
    expect(share(noon, 58)).toBeLessThan(0.3);
    expect(share(morning, 20)).toBeGreaterThan(share(noon, 58));
    expect(share(low, 5)).toBeGreaterThan(0.5);
    expect(share(noon, 58)).toBeGreaterThan(share(daylight(58, CLEAR), 58));
  });

  test('the horizon is brighter than the zenith, and the haze fit matches the horizon', () => {
    const zen = sampleSkyView(noon.lut, Math.PI / 2 - 0.01, Math.PI / 2);
    const hor = sampleSkyView(noon.lut, Math.PI / 180, Math.PI / 2);
    expect(luminance(hor)).toBeGreaterThan(luminance(zen));
    const { a, b, d } = noon.horizon;
    for (const az of [0, Math.PI / 2, Math.PI]) {
      const s = sampleSkyView(noon.lut, Math.PI / 180, az);
      const c = Math.cos(az);
      const fit = [0, 1, 2].map(
        (k) => a[k] + b[k] * c + d[k] * Math.max(c, 0) ** 12,
      );
      expect(Math.abs(luminance(fit) / luminance(s) - 1)).toBeLessThan(0.15);
    }
  });

  test('far land turns blue: blue is dimmed most', () => {
    expect(noon.extinction[2]).toBeGreaterThan(noon.extinction[1]);
    expect(noon.extinction[1]).toBeGreaterThan(noon.extinction[0]);
  });
});

describe('physical light exposure reference', () => {
  test('the noon light on sunlit ground: mostly sun, more sky through hazier air', () => {
    const opts = { mie: mieFromTurbidity(2), altitude: 600, albedo: 0.15 };
    const day = daylight(58, opts);
    const e = noonGroundLight(opts);
    // mostly the sun: the sky gives a sixth or so of it
    expect(luminance(day.sky) / e).toBeGreaterThan(0.08);
    expect(luminance(day.sky) / e).toBeLessThan(0.3);
    // hazier air moves light from the sun into the sky
    const hazy = { ...opts, mie: mieFromTurbidity(6) };
    expect(
      luminance(daylight(58, hazy).sky) / noonGroundLight(hazy),
    ).toBeGreaterThan(luminance(day.sky) / e);
  });
});

describe('physical light exposure under trees', () => {
  test('no lift in the open or at the edge of a stand, the full lift in a closed stand, rising in between', () => {
    expect(canopyLift(0, 1)).toBe(1);
    expect(canopyLift(0.3, 1)).toBe(1);
    expect(canopyLift(1, 1)).toBe(2);
    expect(canopyLift(0.8, 1)).toBe(2);
    let prev = 1;
    for (let c = 0.35; c < 0.8; c += 0.05) {
      const l = canopyLift(c, 1);
      expect(l).toBeGreaterThan(prev);
      prev = l;
    }
  });
});

describe('physical light exposure for a low sun', () => {
  test('none while the sky keeps most of its noon light, then a share of the further drop in stops', () => {
    const noonSky = luminance(daylight(58, HAZY).sky);
    for (const el of [58, 45, 30]) {
      expect(
        lowSunLift(luminance(daylight(el, HAZY).sky), noonSky, 0.8, 0.6),
      ).toBe(1);
    }
    expect(lowSunLift(0.2, 1, 0.8, 0.5)).toBeCloseTo(2);
    let prev = 1;
    for (const el of [20, 15, 10, 6]) {
      const l = lowSunLift(
        luminance(daylight(el, HAZY).sky),
        noonSky,
        0.8,
        0.6,
      );
      expect(l).toBeGreaterThan(prev);
      expect(l).toBeLessThan(2.5);
      prev = l;
    }
  });
});
