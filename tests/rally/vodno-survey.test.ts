import { expect, test } from '@rstest/core';
import { writeFileSync } from 'node:fs';
import { vodnoBase } from '../../src/games/rally/maps/vodno/map';
import survey from '../../src/games/rally/maps/vodno/spot-heights.json';
import { World } from '../../src/games/rally/world/world';

/**
 * Vodno's stage survey (maps/vodno/spot-heights.json), the line the network's stage profile follows, is the stage road
 * of the v1 rules (`vodnoBase`): its heights and widths every 10 m (the elevation data with the checked cuts, climb and
 * lifts). VODNO_BAKE=1 rewrites it.
 */
test('Vodno stage survey = the v1 stage road', () => {
  const w = new World(vodnoBase);
  const route: number[][] = [];
  const widths: number[][] = [];
  for (const s of w.road.samples) {
    if (Math.round(s.dist) % 10 !== 0) continue;
    route.push([+s.x.toFixed(2), +s.z.toFixed(2), +s.y.toFixed(2)]);
    widths.push([Math.round(s.dist), +(s.halfWidth * 2).toFixed(2)]);
  }
  if (process.env.VODNO_BAKE) {
    writeFileSync(
      'src/games/rally/maps/vodno/spot-heights.json',
      `${JSON.stringify({ source: survey.source, route, widths })}\n`,
    );
    return;
  }
  expect(survey.route.length).toBe(route.length);
  let worst = 0;
  route.forEach((p, i) => {
    const q = survey.route[i];
    worst = Math.max(
      worst,
      Math.hypot(p[0] - q[0], p[1] - q[1]),
      Math.abs(p[2] - q[2]),
    );
  });
  expect(worst).toBeLessThan(0.05);
  expect(survey.widths).toEqual(widths);
}, 600000);
