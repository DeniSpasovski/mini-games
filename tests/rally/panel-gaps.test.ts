import { describe, expect, it } from '@rstest/core';
import { cutPanelGaps } from '../../src/games/rally/cars/shared/panel-gaps';

/** A 1 m panel facing +z, as two triangles, with a shut line up its middle. */
const POS = [
  ...[-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0],
  ...[-0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0],
];
const UV = [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1];
const SEAM = {
  path: [
    [0, -0.6],
    [0, 0.6],
  ] as [number, number][],
  plane: ([x, y]: [number, number, number]) => [x, y] as [number, number],
  on: () => true,
};

describe('panel gaps', () => {
  const { skin, dark } = cutPanelGaps(POS, UV, [SEAM]);
  const points = [skin, dark].flatMap((g) => {
    const p = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    return Array.from({ length: p.count }, (_, i) => ({
      x: p.getX(i),
      y: p.getY(i),
      z: p.getZ(i),
      u: uv.getX(i),
    }));
  });

  it('presses the skin in beside the line and leaves the rest alone', () => {
    expect(Math.min(...points.map((p) => p.z))).toBeCloseTo(-0.008, 4);
    for (const p of points) {
      if (Math.abs(p.x) > 0.006) expect(p.z).toBeCloseTo(0, 6);
      expect(p.u).toBeCloseTo(p.x + 0.5, 4);
    }
  });

  it('has an unpainted floor, narrower than the gap', () => {
    const p = dark.getAttribute('position');
    expect(p.count).toBeGreaterThan(0);
    for (let i = 0; i < p.count; i++)
      expect(Math.abs(p.getX(i))).toBeLessThan(0.003);
  });

  it('keeps the pieces joined: one depth for each point of the panel', () => {
    const depth = new Map<string, number>();
    for (const { x, y, z } of points) {
      const k = `${x.toFixed(4)},${y.toFixed(4)}`;
      expect(depth.get(k) ?? z).toBeCloseTo(z, 5);
      depth.set(k, z);
    }
  });

  it("keeps the model's own shading normals outside the gap", () => {
    const lean = [0.6, 0, 0.8];
    const own = Array.from({ length: 6 }, () => lean).flat();
    const cut = cutPanelGaps(POS, UV, [SEAM], 35, own).skin;
    const p = cut.getAttribute('position');
    const n = cut.getAttribute('normal');
    for (let i = 0; i < p.count; i++)
      if (Math.abs(p.getX(i)) > 0.006) expect(n.getX(i)).toBeCloseTo(0.6, 4);
  });
});
