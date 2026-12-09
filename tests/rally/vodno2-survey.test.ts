import { expect, test } from '@rstest/core';
import { writeFileSync } from 'node:fs';
import { vodnoMap } from '../../src/games/rally/maps/vodno/map';
import survey from '../../src/games/rally/maps/vodno-2/spot-heights.json';
import { World } from '../../src/games/rally/world/world';

/**
 * Vodno 2's stage survey (maps/vodno-2/spot-heights.json) is Vodno's own stage road: its heights and widths every
 * 10 m (the elevation data with the checked cuts, climb and lifts). VODNO2_BAKE=1 rewrites it from the Vodno map.
 */
test('Vodno 2 stage survey = the Vodno stage road', () => {
  const w = new World(vodnoMap);
  const route: number[][] = [];
  const widths: number[][] = [];
  for (const s of w.road.samples) {
    if (Math.round(s.dist) % 10 !== 0) continue;
    route.push([+s.x.toFixed(2), +s.z.toFixed(2), +s.y.toFixed(2)]);
    widths.push([Math.round(s.dist), +(s.halfWidth * 2).toFixed(2)]);
  }
  if (process.env.VODNO2_BAKE) {
    writeFileSync(
      'src/games/rally/maps/vodno-2/spot-heights.json',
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
