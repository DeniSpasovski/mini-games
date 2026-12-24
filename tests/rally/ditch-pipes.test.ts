import { expect, test } from '@rstest/core';
import { ajvatovciMap } from '../../src/games/rally/maps/ajvatovci/map';
import { ditchPipeEnds } from '../../src/games/rally/world/ditch-pipes';
import { World } from '../../src/games/rally/world/world';

// A lane, trail or railway that crosses a ditch on an earth fill lets the water through (world/ditch-pipes.ts).
test('every fill over a ditch has a pipe that opens over the water on both sides', () => {
  const { gen } = new World(ajvatovciMap);
  const ground = (x: number, z: number) => gen.height(x, z);
  const pipes = gen.ditchPipes;
  for (const p of pipes) {
    const water = (channel: number, along: number) =>
      gen.channelWaterLevel(channel, along);
    const ends = ditchPipeEnds(p, gen.channels!, ground, water);
    // Covered in the middle, its mouths clear of the fill.
    expect(ground(p.x, p.z)).toBeGreaterThan(
      water(p.channel, p.along) + p.radius,
    );
    expect(ends).toHaveLength(2);
    for (const e of ends) expect(ground(e.x, e.z)).toBeLessThan(e.water);
  }
  // (the foot trail over the canal south of the cemetery)
  expect(pipes.some((p) => Math.hypot(p.x - 199, p.z - 2370) < 3)).toBe(true);
  expect(pipes.length).toBeGreaterThan(5);
});
