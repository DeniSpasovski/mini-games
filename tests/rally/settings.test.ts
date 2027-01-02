import { expect, rs, test } from '@rstest/core';
import { customLivery } from '../../src/games/rally/cars/shared/livery';
import {
  DEFAULT_SETTINGS,
  sanitizeSettings,
} from '../../src/games/rally/game/settings';
import { loadBest, loadTimes } from '../../src/games/rally/game/stage';

test('invalid fields fall back to defaults, valid ones are kept', () => {
  const s = sanitizeSettings({
    camera: 'sky',
    objectDistance: 'huge',
    automatic: 'yes',
    volume: NaN,
    carNumber: 500,
    car: 'skoda-rally',
  });
  expect(s.camera).toBe(DEFAULT_SETTINGS.camera);
  expect(s.objectDistance).toBe(DEFAULT_SETTINGS.objectDistance);
  expect(s.automatic).toBe(DEFAULT_SETTINGS.automatic);
  expect(s.volume).toBe(DEFAULT_SETTINGS.volume);
  expect(sanitizeSettings({ musicVolume: 'loud' }).musicVolume).toBe(
    DEFAULT_SETTINGS.musicVolume,
  );
  expect(sanitizeSettings({ musicVolume: 0 }).musicVolume).toBe(0);
  expect(s.carNumber).toBeLessThanOrEqual(99);
  expect(s.car).toBe('skoda-rally');
});

test('a phone on the old 100 % render scale moves to Auto once; a later pick and a PC keep theirs', () => {
  const old = { renderScale: '100' };
  expect(sanitizeSettings(old).renderScale).toBe('100');
  rs.stubGlobal('matchMedia', () => ({ matches: true }));
  expect(sanitizeSettings(old).renderScale).toBe('auto');
  expect(sanitizeSettings({ ...old, scaleAuto: true }).renderScale).toBe('100');
  expect(sanitizeSettings({ renderScale: '70' }).renderScale).toBe('70');
  rs.unstubAllGlobals();
});

test('the stage cache (disk space) is off unless picked', () => {
  expect(DEFAULT_SETTINGS.stageCache).toBe(false);
  expect(sanitizeSettings({ stageCache: 'yes' }).stageCache).toBe(false);
  expect(sanitizeSettings({ stageCache: true }).stageCache).toBe(true);
});

test('a livery is remembered per car; anything but a whole number is dropped', () => {
  const own = customLivery('#12ab34');
  const { liveries } = sanitizeSettings({
    // the one livery number of older versions means another paint now
    livery: 3,
    liveries: { bimmer_m3: 2, fiesta: own, a: -1, b: 1.5, c: '1', 'x y': 1 },
  });
  expect(liveries).toEqual({ bimmer_m3: 2, fiesta: own });
  expect(sanitizeSettings({ livery: 3 }).liveries).toEqual({});
});

test("the season, time and weather picks are remembered; an unknown one is the stage's own / dry", () => {
  const picks = { season: 'autumn', time: 'evening', weather: 'rain_heavy' };
  expect(sanitizeSettings(picks)).toMatchObject(picks);
  expect(
    sanitizeSettings({ season: 'monsoon', time: 17.5, weather: 'hail' }),
  ).toMatchObject({ season: '', time: '', weather: 'dry' });
});

test('non-objects give defaults', () => {
  expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  expect(sanitizeSettings('x')).toEqual(DEFAULT_SETTINGS);
});

test('corrupt saved times and best runs never throw', () => {
  const store = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  });
  store.set('rally.times.m', '{"a":1}');
  expect(loadTimes('m', [])).toEqual([]);
  store.set(
    'rally.times.m',
    '[null, 3, {"time":"x"}, {"time":5,"car":"c","date":1}]',
  );
  expect(loadTimes('m', [])).toHaveLength(1);
  store.set('rally.best.m.c', '{"total":"x"}');
  expect(loadBest('rally.best.m.c')).toBeNull();
  store.set('rally.best.m.c', 'null');
  expect(loadBest('rally.best.m.c')).toBeNull();
});

test('render scale 50 is a valid option', () => {
  expect(sanitizeSettings({ renderScale: '50' }).renderScale).toBe('50');
  expect(sanitizeSettings({ renderScale: '40' }).renderScale).toBe(
    DEFAULT_SETTINGS.renderScale,
  );
});
