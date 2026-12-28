import { expect, test } from '@rstest/core';
import { zastavaRally } from '../../src/games/rally/cars/zastava-rally/zastava-rally';

test('Zastava Rally Edition body: wide arches, clear of the ground, within its triangle budget', () => {
  const { paint, parts } = zastavaRally.model.custom!.build(zastavaRally);
  let maxX = 0;
  let minY = Infinity;
  let tris = 0;
  for (const [name, g] of Object.entries({ paint, ...parts })) {
    const pos = g.getAttribute('position');
    tris += pos.count / 3;
    for (let i = 0; i < pos.count; i++) {
      if (name === 'paint') maxX = Math.max(maxX, Math.abs(pos.getX(i)));
      // The splitter and the dam: well off the ground, ahead of the front wheels.
      if (pos.getZ(i) > 1.35) minY = Math.min(minY, pos.getY(i));
      expect(Number.isFinite(pos.getY(i))).toBe(true);
    }
  }
  expect(maxX * 2).toBeGreaterThan(1.68);
  expect(maxX * 2).toBeLessThan(1.71);
  expect(minY).toBeGreaterThan(0.2);
  console.info(`[zastava_rally] body ${Math.round(tris)} triangles`);
  expect(tris).toBeLessThan(85000);
});
