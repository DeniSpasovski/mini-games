import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@rstest/core';
import { pavingImage, setMapPaving } from '../../src/games/rally/engine/paving';

const DIR = 'src/games/rally/engine/paving/nyc';
/** Texture id -> its file. */
const FILES = {
  asphalt_street: 'street',
  asphalt_parkway: 'parkway',
  sidewalk: 'sidewalk',
  road_paint: 'paint',
  crosswalk: 'crosswalk',
  street_wear: 'wear',
};

/** [width, height] from a WebP's header (lossy, lossless or extended). */
function webpSize(path: string): [number, number] {
  const b = readFileSync(path);
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X')
    return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (kind === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

describe('paving scans', () => {
  // (the GPU texture is made at this size before the file decodes: a wrong one loses the image)
  test("each listed size is its file's size", () => {
    setMapPaving('nyc');
    for (const [id, file] of Object.entries(FILES)) {
      const image = pavingImage(id)!;
      expect([id, image.w, image.h]).toEqual([
        id,
        ...webpSize(join(DIR, `${file}.webp`)),
      ]);
    }
    setMapPaving(undefined);
  });

  test("Glasbach's tiles are its own, and it lays no wear", () => {
    setMapPaving('glasbach');
    for (const file of ['street', 'parkway']) {
      const image = pavingImage(`asphalt_${file}`)!;
      expect([image.w, image.h]).toEqual(
        webpSize(`src/games/rally/engine/paving/glasbach/${file}.webp`),
      );
    }
    expect(pavingImage('street_wear')).toBeUndefined();
    setMapPaving(undefined);
  });
});
