import { describe, expect, test } from '@rstest/core';
import { ALL_CARS } from '../../src/games/rally/cars';
import { skyDrift, weatherEnv } from '../../src/games/rally/engine/environment';
import {
  CLOUD_WIND,
  layerTau,
} from '../../src/games/rally/engine/world-shading';
import { bestKey } from '../../src/games/rally/game/stage';
import { STAGES } from '../../src/games/rally/maps';
import { stageTemps } from '../../src/games/rally/maps/shared/day-temperature';
import { carSurfaces } from '../../src/games/rally/physics/car-tyres';
import {
  SURFACES,
  type SurfaceId,
} from '../../src/games/rally/physics/surfaces';
import {
  TYRE_IDS,
  TYRES,
  tyreChoices,
  wetTyre,
} from '../../src/games/rally/physics/tyres';
import { WEATHERS_LIST } from '../../src/games/rally/release';
import { isReleased } from '../../src/shared/release';
import { puddleDepth, puddleField } from '../../src/games/rally/puddles';
import {
  WEATHER_LOOKS,
  WEATHERS,
  offeredWeathers,
  sprayShare,
  weatherLook,
  weatherParam,
  weatherTemps,
} from '../../src/games/rally/weather';

/** Weather (weather.ts, src/games/rally/DETAILS.md "Weather"): looks, temperatures, wet grip, puddles, fog layer. */
const fabia =
  ALL_CARS.find((c) => c.id === 'skoda_fabia')?.physics ?? ALL_CARS[0].physics;
const SURFACE_IDS = Object.keys(SURFACES) as SurfaceId[];

describe('weather picker', () => {
  test('a missing or unknown ?weather= is dry', () => {
    expect(weatherParam(null)).toBe('dry');
    expect(weatherParam('')).toBe('dry');
    expect(weatherParam('snowstorm')).toBe('dry');
    expect(weatherParam('rain_heavy')).toBe('rain_heavy');
  });

  test('the release build offers only released weathers (WEATHERS_LIST); dev offers all', () => {
    expect(offeredWeathers(false)).toEqual([...WEATHERS]);
    const release = offeredWeathers(true);
    expect(release).toContain('dry');
    for (const w of WEATHERS) {
      expect(release.includes(w)).toBe(isReleased(WEATHERS_LIST, w));
      // A hidden weather in the URL of a release build drives dry.
      expect(weatherParam(w, true)).toBe(release.includes(w) ? w : 'dry');
    }
  });

  test('dry keeps the map its own environment', () => {
    const def = STAGES[0].environment;
    expect(weatherEnv(def, WEATHER_LOOKS.dry)).toBe(def);
  });

  test('the camera opens up under a dark sky, most in heavy rain', () => {
    const def = STAGES[0].environment;
    const shown = (w: (typeof WEATHERS)[number]) =>
      weatherEnv(def, WEATHER_LOOKS[w]).exposure / def.exposure;
    for (const w of WEATHERS) expect(shown(w)).toBeGreaterThanOrEqual(1);
    for (const w of WEATHERS)
      if (w !== 'rain_heavy')
        expect(shown('rain_heavy')).toBeGreaterThan(shown(w));
  });

  test('sun gaps only under a deck that keeps some sun, brighter than it', () => {
    for (const w of WEATHERS) {
      const { gaps, sun, deck } = WEATHER_LOOKS[w];
      if (!gaps) continue;
      expect(deck).toBeGreaterThan(0);
      expect(sun).toBeGreaterThan(0);
      expect(gaps.sun).toBeGreaterThan(sun);
    }
  });

  test('tyres throw hardly any spray below 50 km/h, twice as much for 28 % more speed', () => {
    const at = (kmh: number) => sprayShare(kmh / 3.6);
    expect(at(20)).toBe(0);
    expect(at(50)).toBeLessThan(0.1);
    expect(at(100 * 1.28) / at(100)).toBeCloseTo(2, 1);
  });

  test('each weather has its own split reference, dry keeps the old key', () => {
    expect(bestKey('vodno', 'peugeot_206')).toBe(
      'rally.best.vodno.peugeot_206',
    );
    expect(bestKey('vodno', 'peugeot_206', 'dry')).toBe(
      'rally.best.vodno.peugeot_206',
    );
    const keys = new Set(
      WEATHERS.map((w) => bestKey('vodno', 'peugeot_206', w)),
    );
    expect(keys.size).toBe(WEATHERS.length);
  });

  test('a stage retunes a weather field by field', () => {
    const vodno = STAGES.find((s) => s.id === 'vodno')!;
    const fog = weatherLook('fog', vodno.weather);
    expect(fog.fog!.top).toBe(110);
    expect(fog.fog!.damp).toBe(WEATHER_LOOKS.fog.fog!.damp);
    expect(weatherLook('rain_heavy', vodno.weather)).toBe(
      WEATHER_LOOKS.rain_heavy,
    );
  });
});

describe('weather temperatures', () => {
  test('dry changes nothing; rain is colder and the road sits at the air', () => {
    const t = { air: 20, road: 35 };
    expect(weatherTemps(t, WEATHER_LOOKS.dry)).toEqual(t);
    const rain = weatherTemps(t, WEATHER_LOOKS.rain_heavy);
    expect(rain.air).toBeLessThan(t.air);
    expect(rain.road).toBe(rain.air);
  });

  test('every stage is colder in heavy rain than dry', () => {
    for (const s of STAGES) {
      const dry = stageTemps(s, 13, 'summer');
      const wet = stageTemps(s, 13, 'summer', 0, 'rain_heavy');
      expect(wet.air).toBeLessThan(dry.air);
      expect(wet.road).toBeLessThan(dry.road);
    }
  });
});

describe('wet grip', () => {
  test('wet ground is never grippier than dry, on any tyre or surface', () => {
    for (const t of TYRE_IDS) {
      const dry = carSurfaces(fabia, t, 'front', 0);
      for (const wet of [0.6, 1]) {
        const w = carSurfaces(fabia, t, 'front', wet);
        for (const s of SURFACE_IDS) {
          expect(w[s].mu).toBeLessThanOrEqual(dry[s].mu);
          expect(w[s].slide).toBeLessThanOrEqual(dry[s].slide + 1e-9);
        }
      }
    }
  });

  test('on a soaked road Tarmac Wet grips best, the near-slicks worst of the tarmac tyres', () => {
    const mu = (t: (typeof TYRE_IDS)[number]) =>
      carSurfaces(fabia, t, 'front', 1).tarmac.mu;
    for (const t of TYRE_IDS)
      if (t !== 'tarmac_wet') expect(mu('tarmac_wet')).toBeGreaterThan(mu(t));
    expect(mu('tarmac')).toBeLessThan(mu('mixed'));
    // Dry, the soft slick still wins.
    expect(carSurfaces(fabia, 'tarmac', 'front', 0).tarmac.mu).toBeGreaterThan(
      carSurfaces(fabia, 'tarmac_wet', 'front', 0).tarmac.mu,
    );
  });

  test('gravel: light rain costs little, a downpour turns it to mud', () => {
    for (const s of ['gravel', 'gravel_loose', 'dirt'] as const) {
      const at = (wet: number) => carSurfaces(fabia, 'gravel', 'front', wet)[s];
      const dry = at(0);
      const light = at(WEATHER_LOOKS.rain_light.wet);
      const heavy = at(WEATHER_LOOKS.rain_heavy.wet);
      expect(light.mu / dry.mu).toBeGreaterThan(0.9);
      expect(heavy.mu / dry.mu).toBeLessThan(light.mu / dry.mu - 0.04);
      // It gives way under the tyre (grip peaks later) and drags.
      expect(heavy.peakSlip).toBeGreaterThan(dry.peakSlip * 1.2);
      expect(heavy.peakAngle).toBeGreaterThan(dry.peakAngle * 1.2);
      expect(heavy.rolling).toBeGreaterThan(dry.rolling * 2);
    }
    // Asphalt does neither.
    const road = (wet: number) => carSurfaces(fabia, 'mixed', 'front', wet);
    expect(road(1).tarmac.rolling).toBe(road(0).tarmac.rolling);
    expect(road(1).tarmac.peakSlip).toBe(road(0).tarmac.peakSlip);
  });

  test('in the mud the deep tread of Gravel Soft grips best', () => {
    const mu = (t: (typeof TYRE_IDS)[number]) =>
      carSurfaces(fabia, t, 'front', 1).gravel.mu;
    for (const t of TYRE_IDS)
      if (t !== 'gravel') expect(mu('gravel')).toBeGreaterThan(mu(t));
  });

  test('no near-slicks in the rain; a tarmac stage recommends Tarmac Wet when wet', () => {
    const rain = tyreChoices(true);
    expect(rain).not.toContain('tarmac');
    expect(rain).not.toContain('tarmac_hard');
    expect(rain).toContain('tarmac_wet');
    expect(tyreChoices(false)).toEqual(TYRE_IDS);
    // No wet weather offered: Tarmac Wet stays out of the menu.
    expect(tyreChoices(false, false)).not.toContain('tarmac_wet');
    expect(tyreChoices(false, false)).toHaveLength(TYRE_IDS.length - 1);
    for (const t of rain) expect(TYRES[t].dryOnly).toBeFalsy();
    expect(wetTyre('tarmac', WEATHER_LOOKS.rain_heavy.wet)).toBe('tarmac_wet');
    expect(wetTyre('tarmac_hard', WEATHER_LOOKS.post_rain.wet)).toBe(
      'tarmac_wet',
    );
    expect(wetTyre('tarmac', 0)).toBe('tarmac');
    expect(wetTyre('mixed', 1)).toBe('mixed');
    expect(wetTyre('gravel_hard', 1)).toBe('gravel');
  });

  test('the wet tyre runs cool: its window is below the dry tarmac tyres', () => {
    expect(TYRES.tarmac_wet.temp.hi).toBeLessThan(TYRES.tarmac.temp.lo + 20);
    expect(TYRES.tarmac_wet.family).toBe('tarmac');
  });
});

describe('puddles', () => {
  test('none on dry ground, more the wetter it is', () => {
    let light = 0;
    let heavy = 0;
    let steep = 0;
    for (let i = 0; i < 4000; i++) {
      const x = (i % 63) * 3.1 - 90;
      const z = Math.floor(i / 63) * 2.7 - 80;
      expect(puddleDepth(x, z, 0)).toBe(0);
      if (puddleDepth(x, z, 0.6) > 0) light++;
      if (puddleDepth(x, z, 1) > 0) heavy++;
      // (paving: what stands on the level runs off a climb)
      const [level, climb] = [0, 0.09].map((s) => puddleDepth(x, z, 1, s));
      expect(climb).toBeLessThanOrEqual(level * 0.4);
      if (climb > 0) steep++;
    }
    expect(heavy).toBeGreaterThan(light);
    // A soaked road has puddles here and there, not a lake.
    expect(heavy / 4000).toBeGreaterThan(0.02);
    expect(heavy / 4000).toBeLessThan(0.3);
    expect(steep).toBeGreaterThan(0);
    expect(steep).toBeLessThan(heavy / 2);
  });

  test('the field is seeded: the same water in the same place, negative coordinates too', () => {
    expect(puddleField(-1234.5, 987.25)).toBe(puddleField(-1234.5, 987.25));
    for (const [x, z] of [
      [-500.3, 12.1],
      [3021.7, -4410.2],
    ]) {
      const n = puddleField(x, z);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(1);
    }
  });
});

describe('clouds in the sky', () => {
  test('cross it at the speed and the way of their shadows, not at 340 km/h', () => {
    const [scale, elevation, height] = [2e-4, 0.5, 1200];
    // (three's Sky, straight up: what it looks up for each unit of tan(angle from the zenith))
    const perTan = (2 / (Math.sqrt(1.015) + 1) / 0.55) * scale;
    const drift = skyDrift(scale, elevation, height);
    const metres = (-drift * Math.SQRT2 * height) / perTan;
    expect(metres).toBeCloseTo(Math.hypot(...CLOUD_WIND), 3);
    expect(metres * 3.6).toBeLessThan(30);
  });
});

describe('fog layer', () => {
  const vodno = weatherLook(
    'fog',
    STAGES.find((s) => s.id === 'vodno')!.weather,
  ).fog!;
  const sigma = 3.9 / vodno.visibility;
  test('the start is in thick fog, the top of the climb above it in clear air', () => {
    // 200 m of view along the road at the start (0 m) and at the finish (+220 m).
    const start =
      1 - Math.exp(-layerTau(1.5, 1.5, 200, vodno.top, sigma, 0.05));
    const finish =
      1 - Math.exp(-layerTau(221.5, 221.5, 200, vodno.top, sigma, 0.05));
    expect(start).toBeGreaterThan(0.9);
    expect(finish).toBeLessThan(0.05);
  });
});
