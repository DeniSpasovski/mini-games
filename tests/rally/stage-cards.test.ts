import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from '@rstest/core';
import {
  cardImageName,
  cardPoint,
  mapFolder,
  routeRect,
  type StageCardData,
} from '../../src/games/rally/tools/stage-card';
import { mapSeason } from '../../src/games/rally/maps/shared/climate';
import { SEASONS } from '../../src/games/rally/season';
import { ALL_STAGE_DEFS } from '../../src/games/rally/maps/all';
import { isReleased } from '../../src/shared/release';
import { STAGES_LIST } from '../../src/games/rally/release';

/**
 * Released stages need a baked stage card (`maps/<map>/preview/<stage id>.json` + `<stage id>-<season>.jpg`) for the stage select (tools/stage-card.ts). Only existence + format are
 * checked: an out-of-date card is a dev console warning, re-baked only when the user asks.
 */
const mapsDir = path.resolve(__dirname, '../../src/games/rally/maps');

describe('stage cards', () => {
  const released = ALL_STAGE_DEFS.filter((d) =>
    isReleased(STAGES_LIST, d.stage.id),
  );
  test.each(released.map((d) => [d.stage.id, d.map.id] as const))(
    '%s has a baked card',
    (id, mapId) => {
      const dir = path.join(mapsDir, mapFolder(mapId), 'preview');
      const jsonFile = path.join(dir, `${id}.json`);
      expect(
        fs.existsSync(jsonFile),
        `no card - bake /games/rally/?bakecard=${id}`,
      ).toBe(true);
      const card = JSON.parse(
        fs.readFileSync(jsonFile, 'utf8'),
      ) as StageCardData;
      const own = card.season ?? 'summer';
      expect(
        fs.existsSync(
          path.join(dir, `${cardImageName(card.images ?? id, own)}.jpg`),
        ),
      ).toBe(true);
      expect(card.map).toBe(id);
      expect(card.stage.length % 3).toBe(0);
      expect(card.grid.nx * card.grid.nz * 2).toBe(
        Buffer.from(card.grid.heights, 'base64').length,
      );
    },
  );

  // One picture per season the map has its own ground for (`groundTints`) (bake: /games/rally/?bakecard=<stage id>&season=all).
  test.each(
    released.map(
      (d) =>
        [d.stage.id, d.map.id, d.map, d.stage.season ?? undefined] as const,
    ),
  )('%s has a card picture for each season', (id, mapId, map, opens) => {
    const dir = path.join(mapsDir, mapFolder(mapId), 'preview');
    const card = JSON.parse(
      fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'),
    ) as StageCardData;
    const own = mapSeason(map.environment);
    expect(card.season ?? 'summer').toBe(own);
    for (const season of SEASONS) {
      if (
        !map.environment.groundTints?.[season] &&
        season !== own &&
        season !== opens
      )
        continue;
      const name = cardImageName(card.images ?? id, season);
      expect(
        fs.existsSync(path.join(dir, `${name}.jpg`)),
        `no ${season} picture - bake /games/rally/?bakecard=${id}&season=${season}`,
      ).toBe(true);
      if (season === own) continue;
      expect(card.seasons?.[season]?.hash).toBeTruthy();
      expect(card.seasons?.[season]?.floor).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  // A card turned along the route (`MapDef.previewCut: 'route'`): the smallest rectangle round it, margin on every side.
  test('routeRect fits a diagonal route tightly', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({
      x: i * 100,
      z: i * 70 + 40 * Math.sin(i / 3),
    }));
    const r = routeRect(pts, 200);
    expect(r.w).toBeGreaterThan(r.h);
    expect(Math.abs(r.a)).toBeLessThanOrEqual(Math.PI / 2);
    expect((r.a * 180) / Math.PI).toBeCloseTo(35, -1);
    expect(r.h).toBeLessThan(600);
    // Every point inside, at least the margin from each side (card coordinates back from the corner).
    const c = Math.cos(r.a);
    const s = Math.sin(r.a);
    for (const p of pts) {
      const dx = p.x - r.x0;
      const dz = p.z - r.z0;
      const u = dx * c + dz * s;
      const v = -dx * s + dz * c;
      expect(u).toBeGreaterThanOrEqual(199.9);
      expect(u).toBeLessThanOrEqual(r.w - 199.9);
      expect(v).toBeGreaterThanOrEqual(199.9);
      expect(v).toBeLessThanOrEqual(r.h - 199.9);
    }
    const far = cardPoint(r, 1, 1);
    expect(Math.hypot(far.x - r.x0, far.z - r.z0)).toBeCloseTo(
      Math.hypot(r.w, r.h),
      3,
    );
  });
});
