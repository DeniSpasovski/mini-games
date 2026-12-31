import { expect, test } from '@rstest/core';
import { giveBin, loadBin } from '../src/shared/data-bin';

const built = new URL('https://x.test/static/assets/crowd.data.0a1b2c.bin');

test('a worker given a file does not download it, under its source or built name', async () => {
  giveBin('crowd.data', Promise.resolve(new Uint8Array([1, 2, 3, 4])));
  for (const url of [built, new URL('https://x.test/src/crowd.data.bin')])
    expect([...(await loadBin(url))(1, 2)]).toEqual([2, 3]);
});

test('a file this thread never reads comes in empty', async () => {
  giveBin('crowd.data');
  expect((await loadBin(built))(1, 2).length).toBe(0);
});
