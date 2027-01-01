import { describe, expect, test } from '@rstest/core';
import { KEW_STYLES } from '../../src/games/rally/maps/jackie/landmarks/kew-styles';
import {
  at,
  lineAt,
  roofFaces,
  roofHeight,
  roofLine,
  type Rect,
  type Ridge,
} from '../../src/games/rally/maps/jackie/landmarks/tudor-roof';
import roofs from '../../src/games/rally/maps/jackie/landmarks/tudor-roofs.json';

/** A ridge along the street, one from it to the back and two gables to the front (a pair of Tudor houses). */
const ridges: Ridge[] = [
  { planes: [[0, 1.3, 9.5], [0, -1.3, 13.2]], within: [] }, // prettier-ignore
  { planes: [[0.9, 0, 10.9], [-0.9, 0, 10.9]], within: [[0, -1, 1.4]] }, // prettier-ignore
  { planes: [[1.2, 0, 12], [-1.2, 0, 6.7]], within: [[0, 1, -1.4]] }, // prettier-ignore
  { planes: [[1.2, 0, 6.7], [-1.2, 0, 12]], within: [[0, 1, -1.4]] }, // prettier-ignore
];
const plan: Rect = [-5.9, -7.1, 5.9, 7.1];

/** (u, v) lies in a convex polygon. */
function covers(pts: [number, number][], u: number, v: number): boolean {
  let side = 0;
  return pts.every(([x0, y0], i) => {
    const [x1, y1] = pts[(i + 1) % pts.length];
    const k = (x1 - x0) * (v - y0) - (y1 - y0) * (u - x0);
    if (Math.abs(k) < 1e-6) return true;
    side ||= Math.sign(k);
    return Math.sign(k) === side;
  });
}

describe('roofs of ridges that meet', () => {
  test('every spot of the plan has one face, at the highest ridge', () => {
    const faces = roofFaces(ridges, plan);
    for (let u = -5.83; u < 5.9; u += 0.31)
      for (let v = -7.03; v < 7.1; v += 0.37) {
        const here = faces.filter((f) => covers(f.pts, u, v));
        expect(here.length).toBeGreaterThan(0);
        for (const f of here)
          expect(at(f.plane, u, v)).toBeCloseTo(roofHeight(ridges, u, v), 2);
      }
  });

  test('the roof line over a wall follows the roof', () => {
    const line = roofLine(ridges, [-5.9, 7.1], [5.9, 7.1]);
    for (let s = 0.1; s < 11.8; s += 0.3)
      expect(lineAt(line, s)).toBeCloseTo(roofHeight(ridges, s - 5.9, 7.1), 3);
  });

  test('each measured roof belongs to Tudor houses of their own', () => {
    const bins = roofs.flatMap((r) => r.bins);
    expect(new Set(bins).size).toBe(bins.length);
    for (const b of bins) expect(KEW_STYLES[b]?.type).toBe('house');
  });
});
