import { expect, rs, test } from '@rstest/core';
import { jackieWestboundMap } from '../../src/games/rally/maps/jackie-westbound/map';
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
 * The Jackie Westbound: The Jackie's world with the stage on the westbound carriageway (scripts/realmap/reverse_stage.py).
 * It builds, its stage runs the whole parkway the other way, and the forward map's hand edits all find their ways.
 */
test('jackie westbound builds on the westbound carriageway', () => {
  const world = new World(jackieWestboundMap);
  const net = world.gen.net!;
  expect(net.missingPatches).toEqual([]);
  expect(world.road.length).toBeGreaterThan(8100);
  expect(world.road.length).toBeLessThan(8250);
  // the stage starts in Kew Gardens (east) and ends in East New York (west): it heads west overall
  const a = world.road.at(500);
  const b = world.road.at(world.road.length - 500);
  expect(b.x).toBeLessThan(a.x - 3000);
  expect(net.ways.some((w) => w.corr)).toBe(true);
}, 600000);
