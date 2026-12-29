import { afterEach, expect, rs, test } from '@rstest/core';

/** The ground with depth (`?earth=march`) is a trial: a page that does not ask for it, or cannot have it, must not get it. */
async function on(search: string, gpu: boolean, quality: string) {
  rs.resetModules();
  rs.stubGlobal('location', { search });
  rs.doMock('../../src/games/rally/engine/gpu/switch', () => ({
    gpuBackend: () => (gpu ? {} : null),
  }));
  rs.doMock('../../src/games/rally/engine/quality', () => ({
    loadQuality: () => ({ name: quality }),
  }));
  const { earthMarch } = await import('../../src/games/rally/engine/earth');
  return earthMarch();
}

afterEach(() => {
  rs.unstubAllGlobals();
  rs.resetModules();
});

test('the ground march is on only when asked for, with WebGPU on High', async () => {
  expect(await on('?earth=march', true, 'high')).toBe(true);
  expect(await on('', true, 'high')).toBe(false);
  expect(await on('?earth=other', true, 'high')).toBe(false);
  expect(await on('?earth=march', false, 'high')).toBe(false);
  expect(await on('?earth=march', true, 'medium')).toBe(false);
});
