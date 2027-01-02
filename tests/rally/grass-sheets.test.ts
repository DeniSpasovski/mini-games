import { expect, test } from '@rstest/core';
import type { Box2, DataTexture, Texture, Vector3, WebGLRenderer } from 'three';
import {
  GRASS_SHEET,
  PLANT_SHEETS,
  plantSheet,
} from '../../src/games/rally/engine/grass';
import { laySheets, sheetPair } from '../../src/games/rally/engine/gpu/sward';

// The ground's shader reads 16 textures at night, as many as some graphics cards offer: its two grass sheets are one.

const SIZE = { width: 1024, height: 512 };
test('every grass sheet has the size and the cells of the pair', () => {
  for (const id of Object.values(GRASS_SHEET)) {
    const { w, h, cols } = PLANT_SHEETS[id];
    expect([w, h, cols]).toEqual([SIZE.width, SIZE.height, 2]);
  }
});

test('the dry and the green sheet go into one texture, every level of both', async () => {
  // As the sheets are once decoded: their levels, down to a single texel (nothing decodes in node).
  for (const id of [GRASS_SHEET.dry, GRASS_SHEET.spring])
    (plantSheet(id) as DataTexture).mipmaps = Array.from(
      { length: 11 },
      (_, i) => ({
        data: new Uint8Array(4),
        width: Math.max(1, SIZE.width >> i),
        height: Math.max(1, SIZE.height >> i),
      }),
    );
  const copied: [string, number, number, number, number, number][] = [];
  const renderer = {
    copyTextureToTexture(
      from: Texture,
      to: Texture,
      part: Box2,
      at: Vector3,
      level: number,
      toLevel: number,
    ) {
      expect(to).toBe(sheetPair('spring'));
      expect(toLevel).toBe(level);
      copied.push([from.name, at.z, level, part.max.x, part.max.y, at.x]);
    },
  } as unknown as WebGLRenderer;
  await laySheets(renderer, true);
  expect(copied).toHaveLength(22);
  expect(copied[0]).toEqual(['plants:grass-dry', 0, 0, 1024, 512, 0]);
  expect(copied[10]).toEqual(['plants:grass-dry', 0, 10, 1, 1, 0]);
  expect(copied[11]).toEqual(['plants:grass-spring', 1, 0, 1024, 512, 0]);
  expect(sheetPair('spring').image).toMatchObject({ ...SIZE, depth: 2 });
  // (else three makes the levels of both anew after each copy into level 0)
  expect(sheetPair('spring').mipmapsAutoUpdate).toBe(false);
  // (once a page: the pair stays)
  await laySheets(renderer, true);
  expect(copied).toHaveLength(22);
});
