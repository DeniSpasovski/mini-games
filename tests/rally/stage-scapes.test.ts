import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from '@rstest/core';
import { isNightHour } from '../../src/games/rally/engine/night';
import { TIMES_OF_DAY } from '../../src/games/rally/game/time-of-day';
import { ALL_STAGE_DEFS } from '../../src/games/rally/maps/all';
import { getStage } from '../../src/games/rally/maps';
import { slotHour } from '../../src/games/rally/maps/shared/day-temperature';
import { STAGES_LIST } from '../../src/games/rally/release';
import { SEASONS } from '../../src/games/rally/season';
import { mapFolder } from '../../src/games/rally/tools/stage-card';
import { isReleased } from '../../src/shared/release';

/**
 * Released stages have a scape (`maps/<map>/scape/`, game/stage-scape.ts): what stands round the car on the car select.
 * Without one the car stands on plain gravel. Bake: scripts/rally/scapes.mjs, then scripts/rally/scape-pack.py.
 */
const mapsDir = path.resolve(__dirname, '../../src/games/rally/maps');
/** What one look at a stage may fetch (KB): the season's pictures, the sun's share of them and the shape. */
const MOST = 1400;
const SHARED = [
  '.json',
  '-sun.webp',
  '-sun-near.webp',
  '-sun-ground.webp',
  '-detail.webp',
];
const SEASONAL = ['.webp', '-near.webp', '-ground.webp'];

describe('stage scapes', () => {
  const released = ALL_STAGE_DEFS.filter((d) =>
    isReleased(STAGES_LIST, d.stage.id),
  ).map((d) => [d.stage.id, d.map.id] as const);

  test.each(released)('%s has its scape in every season', (id, mapId) => {
    const dir = path.join(mapsDir, mapFolder(mapId), 'scape');
    const size = (name: string) => {
      const file = path.join(dir, name);
      expect(fs.existsSync(file), `${name} is missing`).toBe(true);
      return fs.statSync(file).size;
    };
    const sum = (names: string[]) =>
      names.reduce((n, name) => n + size(name), 0) / 1024;
    const shared = sum(SHARED.map((n) => id + n));
    for (const s of SEASONS)
      expect(
        shared + sum(SEASONAL.map((n) => `${id}-${s}${n}`)),
        `${id} ${s}`,
      ).toBeLessThan(MOST);
  });

  test.each(released)('%s: its shape and its hours', (id, mapId) => {
    const d = JSON.parse(
      fs.readFileSync(
        path.join(mapsDir, mapFolder(mapId), 'scape', `${id}.json`),
        'utf8',
      ),
    );
    const bytes = (s: string) => Buffer.from(s, 'base64').length;
    for (const { nx, ny, depth } of [d.strips.near, d.strips.land])
      expect(bytes(depth)).toBe(nx * (ny + 1) * 2);
    expect(bytes(d.ground.heights)).toBe(d.ground.n ** 2 * 2);
    // a sun picture for every time of day the stage screen offers by day
    const stage = getStage(id);
    const hours = TIMES_OF_DAY.map((t) => slotHour(stage, t)).filter(
      (h) => !isNightHour(h),
    );
    for (const h of hours)
      expect(
        Math.min(...d.hours.map((x: number) => Math.abs(x - h))),
      ).toBeLessThan(0.3);
  });
});
