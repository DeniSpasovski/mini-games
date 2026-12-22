import { expect, test } from '@rstest/core';
import { glasbachMap } from '../../src/games/rally/maps/glasbach/map';
import { World } from '../../src/games/rally/world/world';

test('two side streets forking at a sharp angle meet the pad with no step (`levelForks`)', () => {
  const field = new World(glasbachMap, glasbachMap.stages[0]).gen.netField!;
  const { net } = field;
  expect(net.forked.size).toBeGreaterThan(1);
  for (const j of net.junctions) {
    if (j.mouth || !j.arms.every((a) => net.forked.has(a.way) || a.way.stage))
      continue;
    for (const a of j.arms) {
      const { al, y } = a.way;
      const s = a.atEnd ? al.length - a.cut : a.cut;
      const i = Math.min(al.n - 2, Math.floor((s / al.length) * (al.n - 1)));
      const f = (s - al.s[i]) / (al.s[i + 1] - al.s[i]);
      const x = al.x[i] + (al.x[i + 1] - al.x[i]) * f;
      const z = al.z[i] + (al.z[i + 1] - al.z[i]) * f;
      const own = y[i] + (y[i + 1] - y[i]) * f;
      expect(Math.abs(field.junctionHeight(j, x, z) - own)).toBeLessThan(0.08);
    }
  }
});
