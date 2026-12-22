import { describe, expect, test } from '@rstest/core';
import {
  CHANNEL_RULE,
  channelise,
  contours,
  distanceField,
  enclosedGaps,
  paveGrid,
  ringArea,
} from '../../src/games/rally/world/v2/islands';
import { inPolygon } from '../../src/games/rally/world/v2/alignment';

/** An axis-aligned rectangle as a flat ring. */
const rect = (x0: number, z0: number, x1: number, z1: number) => [
  x0,
  z0,
  x1,
  z0,
  x1,
  z1,
  x0,
  z1,
];

/** A square ring road: outer side `side`, pavement `w` wide, its south wall open by `crack` m in the middle. */
const ringRoad = (side: number, w: number, crack = 0) => [
  rect(0, 0, side, w),
  rect(0, side - w, side / 2 - crack / 2, side),
  rect(side / 2 + crack / 2, side - w, side, side),
  rect(0, 0, w, side),
  rect(side - w, 0, side, side),
];

describe('roads 2.5: islands from the pavements', () => {
  test('the distance field is exact', () => {
    const w = 23;
    const h = 17;
    const on = new Uint8Array(w * h);
    let seed = 7;
    const rnd = () =>
      (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let k = 0; k < w * h; k++) on[k] = rnd() < 0.04 ? 1 : 0;
    on[5] = 1;
    const d = distanceField(on, w, h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        let best = Infinity;
        for (let q = 0; q < h; q++)
          for (let p = 0; p < w; p++)
            if (on[q * w + p]) best = Math.min(best, Math.hypot(p - i, q - j));
        expect(d[j * w + i]).toBeCloseTo(best, 4);
      }
  });

  test('contours close round a disc, with its area', () => {
    const g = { minX: -10, minZ: -10, cell: 0.25, w: 80, h: 80 };
    const f = new Float32Array(80 * 80);
    for (let j = 0; j < 80; j++)
      for (let i = 0; i < 80; i++)
        f[j * 80 + i] =
          6 - Math.hypot(-10 + (i + 0.5) * 0.25, -10 + (j + 0.5) * 0.25);
    const rings = contours(f, g);
    expect(rings.length).toBe(1);
    expect(ringArea(rings[0])).toBeCloseTo(Math.PI * 36, 0);
  });

  test('a space pavement closes in is a gap; one open to the land is not', () => {
    const closed = paveGrid(ringRoad(60, 6), -5, -5, 65, 65, 1);
    const gaps = enclosedGaps(closed, 3, 5000);
    expect(gaps.length).toBe(1);
    expect(gaps[0].area).toBeCloseTo(48 * 48, -1);
    // (a block of land between streets is no gap)
    expect(enclosedGaps(closed, 3, 1500).length).toBe(0);
    const open = paveGrid(ringRoad(60, 6, 8), -5, -5, 65, 65, 1);
    expect(enclosedGaps(open, 3, 5000).length).toBe(0);
  });

  test('a wide gap holds a kerbed island set back from the lanes, its corners rounded', () => {
    const g = paveGrid(ringRoad(30, 6), -3, -3, 33, 33, 0.2);
    const [c, ...more] = channelise(g, 3, 5000);
    expect(more.length).toBe(0);
    expect(c.area).toBeCloseTo(18 * 18, -1);
    expect(c.width).toBeCloseTo(18, 0);
    expect(c.islands.length).toBe(1);
    const { shy, nose } = CHANNEL_RULE;
    const side = 18 - 2 * shy;
    // (to the raster: a 0.2 m cell sets the kerb back up to a quarter cell more)
    const want = side * side - (4 - Math.PI) * nose * nose;
    expect(Math.abs(c.islands[0].area - want)).toBeLessThan(want * 0.02);
    // every point of its kerb stands `shy` clear of the pavement, inside the gap
    const o = c.islands[0].outline;
    for (let k = 0; k < o.length; k += 2) {
      expect(o[k]).toBeGreaterThan(6 + shy - 0.15);
      expect(o[k]).toBeLessThan(24 - shy + 0.15);
      expect(o[k + 1]).toBeGreaterThan(6 + shy - 0.15);
      expect(o[k + 1]).toBeLessThan(24 - shy + 0.15);
    }
    // its corners are arcs of the nose radius: the gap's own corner lies well outside it
    expect(inPolygon(o, 6 + shy + 0.1, 6 + shy + 0.1)).toBe(false);
    expect(inPolygon(o, 6 + shy + nose, 6 + shy + nose)).toBe(true);
    // its kerb lines are a builder's: four straight sides (no point between their ends) and four arcs
    const { straight } = CHANNEL_RULE;
    let onSide = 0;
    for (let k = 0; k < o.length; k += 2) {
      const sideX = Math.min(
        Math.abs(o[k] - 6 - shy),
        Math.abs(o[k] - 24 + shy),
      );
      const sideZ = Math.min(
        Math.abs(o[k + 1] - 6 - shy),
        Math.abs(o[k + 1] - 24 + shy),
      );
      // (a point is on a side - within the raster's ripple of the set-back line - or on a corner's arc)
      const corner = sideX < nose + straight && sideZ < nose + straight;
      if (!corner) {
        expect(Math.min(sideX, sideZ)).toBeLessThan(straight);
        onSide++;
      }
    }
    expect(onSide).toBeLessThan(12);
    // an island this size is planted: its bed a kerb stone in from the outline
    const { kerb } = CHANNEL_RULE;
    const bed = c.islands[0].bed!;
    expect(bed).toBeDefined();
    const inner = side - 2 * kerb;
    const wantBed = inner * inner - (4 - Math.PI) * (nose - kerb) ** 2;
    expect(Math.abs(ringArea(bed) - wantBed)).toBeLessThan(wantBed * 0.02);
    // the fill covers the gap and runs a little under the pavement round it, its rim's points close together
    expect(c.fill.length).toBe(1);
    expect(inPolygon(c.fill[0], 6.1, 15)).toBe(true);
    expect(inPolygon(c.fill[0], 5.85, 15)).toBe(true);
    expect(inPolygon(c.fill[0], 5.4, 15)).toBe(false);
    const f = c.fill[0];
    for (let k = 0; k < f.length; k += 2) {
      const q = (k + 2) % f.length;
      expect(Math.hypot(f[q] - f[k], f[q + 1] - f[k + 1])).toBeLessThan(1.01);
    }
    // ... and the gap's own outline lies inside the fill, a hair inside the pavements' edges
    expect(c.gap.length).toBe(1);
    expect(inPolygon(c.gap[0], 6.2, 15)).toBe(true);
    expect(inPolygon(c.gap[0], 5.95, 15)).toBe(false);
  });

  test('a narrow gap is paved over: no island', () => {
    // two lanes 2 m apart, closed at both ends
    const g = paveGrid(
      [
        rect(0, 0, 40, 4),
        rect(0, 6, 40, 10),
        rect(0, 0, 4, 10),
        rect(36, 0, 40, 10),
      ],
      -3,
      -3,
      43,
      13,
      0.2,
    );
    const [c] = channelise(g, 3, 5000);
    expect(c.area).toBeCloseTo(32 * 2, 0);
    expect(c.width).toBeCloseTo(2, 0);
    expect(c.islands.length).toBe(0);
    expect(inPolygon(c.fill[0], 20, 5)).toBe(true);
  });

  test('a wedge between parting lanes: the island stands only where it has room', () => {
    // a triangle gap 40 m long opening from 0 to 8 m
    const g = paveGrid(
      [
        [0, 0, 44, 0, 44, -4, 0, -4],
        [0, 0, 44, 8.8, 44, 12.8, 0, 4],
        rect(40, -4, 44, 12.8),
      ],
      -3,
      -7,
      47,
      16,
      0.2,
    );
    const [c] = channelise(g, 3, 5000);
    expect(c.islands.length).toBe(1);
    const o = c.islands[0].outline;
    let minX = Infinity;
    for (let k = 0; k < o.length; k += 2) minX = Math.min(minX, o[k]);
    // the gap is 2 (shy + nose) = 2.5 m wide 12.5 m from its tip (measured square to its sides a little further)
    expect(minX).toBeGreaterThan(11);
    expect(minX).toBeLessThan(15);
    expect(c.islands[0].area).toBeLessThan(c.area * 0.75);
    // (its long sides are straight lines: a handful of points, the rest on its noses)
    expect(o.length / 2).toBeLessThan(60);
  });

  test('two pavements a crack apart still close a gap', () => {
    const g = paveGrid(ringRoad(30, 6, 0.3), -3, -3, 33, 33, 0.2);
    const cs = channelise(g, 3, 5000);
    expect(cs.length).toBe(1);
    expect(cs[0].islands.length).toBe(1);
  });
});
