import { expect, rs, test } from '@rstest/core';
import { jackie2Map } from '../../src/games/rally/maps/jackie-2/map';
import { ST_DECK } from '../../src/games/rally/world/v2/network';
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

/**
 * At ~2 760 m (in-game 2 587) the cemetery lanes Memory Road and Highland Way II end on the abutments of their old bridge
 * over the parkway (lidar: 12.4 m, the parkway 7.6 m under them): no lane under the parkway, both carriageways on the
 * ground there (OSM's bridge tag is stale), each lane well up on the land beside the cut.
 */
test('jackie 2 cemetery lanes end on their abutments, the parkway on the ground', () => {
  const net = new World(jackie2Map).gen.net!;
  let parkway = 0;
  for (const w of net.ways) {
    if (!w.stage && !w.corr) continue;
    for (let i = 0; i < w.al.n; i++) {
      // (the old bridge's line across both carriageways)
      if (Math.hypot(w.al.x[i] + 1057, w.al.z[i] - 280) > 22) continue;
      expect(w.st[i]).not.toBe(ST_DECK);
      parkway++;
    }
  }
  expect(parkway).toBeGreaterThan(20);
  for (const id of ['1126549028.0', '1362347043.0']) {
    const w = net.ways.find((q) => q.id === id)!;
    expect(w).toBeDefined();
    let lo = Infinity;
    for (let i = 0; i < w.al.n; i++)
      lo = Math.min(lo, net.surfaceAt(w, i, 0, 0));
    // (the lanes climb from the cemetery at ~9.6 m; never down into a cut under the parkway, 7.6 m)
    expect(lo).toBeGreaterThan(9);
  }
});
