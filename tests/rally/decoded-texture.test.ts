import { afterEach, beforeEach, expect, rs, test } from '@rstest/core';
import { decodedTexture } from '../../src/games/rally/engine/decoded-texture';

const made: { width: number; height: number; close: () => void }[] = [];
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  made.length = 0;
  rs.stubGlobal('createImageBitmap', async () => {
    const b = { width: 8, height: 4, close: rs.fn() };
    made.push(b);
    return b;
  });
});
afterEach(() => {
  rs.unstubAllGlobals();
});

test('the picture goes after its upload, and comes back for an upload that finds it gone', async () => {
  const t = decodedTexture(new Uint8Array(4));
  expect(t.version).toBe(0);
  await tick();
  expect(t.image).toBe(made[0]);
  expect(t.version).toBe(1);

  // (what three does at the end of every upload)
  t.onUpdate?.(t);
  expect(made[0].close).toHaveBeenCalledTimes(1);
  expect(t.source.dataReady).toBe(false);
  expect(t.image).toEqual({ width: 8, height: 4 });

  // Another renderer: two uploads before the decode ends ask for it once.
  t.onUpdate?.(t);
  t.onUpdate?.(t);
  await tick();
  expect(made.length).toBe(2);
  expect(t.image).toBe(made[1]);
  expect(t.source.dataReady).toBe(true);
  expect(t.version).toBe(2);
});
