import { expect, test } from '@rstest/core';
import { jackieMap } from '../../src/games/rally/maps/jackie/map';
import { sampleAt } from '../../src/games/rally/world/v2/alignment';
import { World } from '../../src/games/rally/world/world';

/**
 * The tunnel echo on a road-network map (World.tunnelAt): the Queens Blvd tunnel and the bridge decks over the stage
 * road are enclosed, the open road is not, and a walk of the whole stage returns (an overpass probe once re-entered
 * the field's shared nearest-way map and never did).
 */
test('jackie tunnel echo: tunnel and overpasses enclosed, open road dry', () => {
  const world = new World(jackieMap);
  const net = world.gen.net!;
  const way = net.ways.find((w) => w.stage)!;
  // (up = the car's centre over the road; a chase camera sits about 3.4 m up)
  const at = (s: number, up = 0.6) => {
    const i = sampleAt(way.al, s);
    return world.tunnelAt(
      way.al.x[i],
      net.surfaceAt(way, i, 0, 0) + up,
      way.al.z[i],
    );
  };
  // Queens Blvd tunnel: full inside, its length from portal to portal
  const tunnel = at(7375);
  expect(tunnel?.enclosure).toBe(1);
  expect(tunnel!.length).toBeGreaterThan(60);
  expect(tunnel!.length).toBeLessThan(120);
  expect(at(7375, 3.4)?.enclosure).toBe(1);
  // under the Myrtle Ave bridge, from the car and the chase camera (the rain hides there too): an echo, but not a
  // tunnel's (14 m of deck)
  for (const up of [0.6, 3.4]) {
    expect(at(4656, up)?.enclosure ?? 0).toBeGreaterThan(0.4);
    expect(at(4656, up)?.enclosure ?? 0).toBeLessThan(0.8);
  }
  // open road
  for (const s of [500, 3000, 7200]) expect(at(s)).toBeUndefined();
  // the whole stage, every 2 m: covered stretches add up to the tunnel and a few decks
  let covered = 0;
  for (let s = 0; s < way.al.length; s += 2)
    if ((at(s)?.enclosure ?? 0) > 0) covered += 2;
  expect(covered).toBeGreaterThan(120);
  expect(covered).toBeLessThan(400);
  // one way in and one way out: off and on again within a few metres would play the headwall whump twice
  const flickers: string[] = [];
  const { al } = way;
  for (const lat of [-2, 0, 2]) {
    let inside = false;
    let left = -Infinity;
    for (let i = 0; i < al.n - 1; i++) {
      const gap = al.s[i + 1] - al.s[i];
      for (let f = 0; f < gap; f += 0.5) {
        const k = f / gap;
        const s = al.s[i] + f;
        const x = al.x[i] + (al.x[i + 1] - al.x[i]) * k + al.tz[i] * lat;
        const z = al.z[i] + (al.z[i + 1] - al.z[i]) * k - al.tx[i] * lat;
        const y = net.surfaceAt(way, i, 0, 0) + 0.6;
        const now = (world.tunnelAt(x, y, z)?.enclosure ?? 0) > 0;
        if (now && !inside && s - left < 5)
          flickers.push(`${s.toFixed(1)} m, lateral ${lat}`);
        if (!now && inside) left = s;
        inside = now;
      }
    }
  }
  expect(flickers).toEqual([]);
}, 600_000);
