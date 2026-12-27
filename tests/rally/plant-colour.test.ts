import { describe, expect, test } from '@rstest/core';
import { Color } from 'three';
import { gradeColor, resolveGrade } from '../../src/games/rally/engine/grade';
import {
  aces,
  setPlantExposure,
  setPlants,
  worldUniforms,
} from '../../src/games/rally/engine/world-shading';
import { rattlerInfo } from '../../src/games/rally/maps/rattler/info';
import { vodnoInfo } from '../../src/games/rally/maps/vodno/info';

/** A mid-green leaf keeping `keep` of its colour, at an exposed brightness: its saturation on screen. */
function shown(
  keep: number,
  light: number,
  grade: Parameters<typeof resolveGrade>[0],
): number {
  const g = new Color('#505e2b');
  const l = 0.2126 * g.r + 0.7152 * g.g + 0.0722 * g.b;
  const c = new Color(l, l, l).lerp(g, keep);
  aces(c, light / l, c);
  c.setRGB(...gradeColor([c.r, c.g, c.b], resolveGrade(grade)));
  c.convertLinearToSRGB();
  return 1 - Math.min(c.r, c.g, c.b) / Math.max(c.r, c.g, c.b);
}

describe('plant colour (`setPlants`)', () => {
  for (const [name, info] of Object.entries({ rattlerInfo, vodnoInfo }))
    test(`${name}: a sunlit leaf reaches the screen at the target`, () => {
      const { grade } = info.environment;
      const light = 2 ** -2.5;
      expect(shown(1, light, grade)).toBeGreaterThan(0.55);
      setPlants(0.4, resolveGrade(grade));
      expect(
        shown(worldUniforms.wsPlantKeep.value.z, light, grade),
      ).toBeCloseTo(0.4, 2);
    });

  test('off at 1 and at night, whatever the exposure', () => {
    for (const target of [1, null]) {
      setPlants(target, resolveGrade(null));
      setPlantExposure(1.5);
      expect(worldUniforms.wsPlant.value).toBe(0);
    }
    setPlants(0.4, resolveGrade(null));
    setPlantExposure(1.5);
    expect(worldUniforms.wsPlant.value).toBe(1.5);
    setPlants(null, resolveGrade(null));
  });
});
