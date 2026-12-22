import { expect, rs, test } from '@rstest/core';
import { jackieMap } from '../../src/games/rally/maps/jackie/map';
import { newRoadQuery } from '../../src/games/rally/world/road';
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
 * The Jackie Westbound: The Jackie's own world, driven on its westbound carriageway (`StageDef.line`). The world is
 * built the same for both stages; the stage road runs the whole parkway the other way.
 */
test('jackie westbound drives the westbound carriageway of the same world', () => {
  const east = new World(jackieMap, 'jackie');
  const world = new World(jackieMap, 'jackie_westbound');
  const net = world.gen.net!;
  expect(net.missingPatches).toEqual([]);
  // the same world: every way of the network where it is on The Jackie, the same walls on it
  const other = east.gen.net!;
  expect(net.ways.length).toBe(other.ways.length);
  net.ways.forEach((w, k) => {
    const o = other.ways[k];
    expect(w.id).toBe(o.id);
    expect(Array.from(w.y)).toEqual(Array.from(o.y));
    expect(Array.from(w.wall[0])).toEqual(Array.from(o.wall[0]));
    expect(Array.from(w.wall[1])).toEqual(Array.from(o.wall[1]));
  });
  expect(world.road.length).toBe(east.road.length);
  // the stage road: Kew Gardens (east) to East New York (west), on the westbound ways
  expect(world.stageRoad.length).toBeGreaterThan(8100);
  expect(world.stageRoad.length).toBeLessThan(8250);
  const a = world.stageRoad.at(500);
  const b = world.stageRoad.at(world.stageRoad.length - 500);
  expect(b.x).toBeLessThan(a.x - 3000);
  // ... on the road's own surface all the way, run-up included (no chord across where a way was joined back to front)
  for (let m = 0; m <= world.stageRoad.length; m += 5) {
    const s = world.stageRoad.at(m);
    expect(Math.abs(s.y - world.heightAt(s.x, s.z))).toBeLessThan(0.2);
  }
  // ... never on The Jackie's own carriageway
  const q = newRoadQuery();
  for (let m = 600; m < world.stageRoad.length - 300; m += 50) {
    const s = world.stageRoad.at(m);
    world.road.query(s.x, s.z, q);
    expect(q.found && q.distance < 2).toBe(false);
  }
  // every chevron stands beside one of the two carriageways (by The Jackie's road or across the median)
  for (const p of world.map.props.filter(
    (p) => p.asset === 'chevron_sign_w18',
  )) {
    world.road.query(p.x!, p.z!, q);
    expect(q.found).toBe(true);
    expect(Math.abs(q.lateral)).toBeLessThan(30);
  }
}, 900000);
