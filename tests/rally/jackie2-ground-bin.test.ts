import { expect, test } from '@rstest/core';
import { createHash } from 'node:crypto';
import { jackie2Map } from '../../src/games/rally/maps/jackie-2/map';
import data from '../../src/games/rally/maps/jackie-2/data.json';

/**
 * Jackie 2's height grids come from maps/jackie-2/ground.bin (maps/shared/ground-bin.ts, scripts/realmap/ground_bin.py):
 * the same int16 values as the base64 grids that were in data.json before, so the same ground bit for bit. The hash is
 * of every grid's values (little-endian, data.json order) as they were in data.json; a new lidar bake changes it.
 */
const GRID_VALUES_SHA256 =
  // (2026-12-09: the cemetery lanes' ramps at ~2 760 m filled in from the NOAA 2017 lidar, their bridge-class returns)
  '5a2d16db5594d33c8c4e7929efdeedeedd4cfc41afbde9fb4034e052a0408da8';

test('ground.bin holds the same grid values as the base64 grids did', () => {
  const grids = jackie2Map.terrain.heightmap!.grids;
  expect(grids.length).toBe(data.heightmap.grids.length);
  const h = createHash('sha256');
  grids.forEach((g, k) => {
    const box = data.heightmap.grids[k];
    expect([g.originX, g.originZ, g.cell, g.cols, g.rows]).toEqual([
      box.originX,
      box.originZ,
      box.cell,
      box.cols,
      box.rows,
    ]);
    expect(g.data).toBeUndefined();
    expect(g.values!.length).toBe(g.cols * g.rows);
    h.update(
      new Uint8Array(
        g.values!.buffer,
        g.values!.byteOffset,
        g.values!.byteLength,
      ),
    );
  });
  expect(h.digest('hex')).toBe(GRID_VALUES_SHA256);
});
