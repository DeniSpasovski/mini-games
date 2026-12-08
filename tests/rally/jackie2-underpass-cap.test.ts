import { expect, rs, test } from '@rstest/core';
import { jackie2Map } from '../../src/games/rally/maps/jackie-2/map';
import { World } from '../../src/games/rally/world/world';

const noCtx: unknown = new Proxy(
  {},
  {
    get: (_, p) =>
      p === 'measureText'
        ? (t: string) => ({ width: t.length * 10 })
        : p === 'createImageData' || p === 'getImageData'
          ? (w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            })
          : () => noCtx,
    set: () => true,
  },
);
rs.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
  noCtx as never,
);

/** The Highland Way II underpass (in-game 2 587 m): its two street ways take a lawn behind the coping, no other way does. */
test('jackie 2 underpass street walls get a lawn cap, other ways keep stone', () => {
  const net = new World(jackie2Map).gen.net!;
  const under = ['1362347043', '1126549028'];
  let mine = 0;
  for (const w of net.ways) {
    if (w.internal) continue;
    const osm = w.id.split('.')[0];
    for (let i = 0; i < w.al.n; i++) {
      const cap = net.wallStyle(w, i).cap;
      if (under.includes(osm)) {
        expect(cap).toBe('lawn');
        mine++;
      } else expect(cap).toBeUndefined();
    }
  }
  expect(mine).toBeGreaterThan(20);
});
