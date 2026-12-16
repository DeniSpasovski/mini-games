import { describe, expect, test } from '@rstest/core';
import { Vector3 } from 'three';
import type {
  LandcoverDef,
  RoadDef,
} from '../../src/games/rally/maps/shared/types';
import type { TerrainSampler } from '../../src/games/rally/world/heightfield';
import { Landcover } from '../../src/games/rally/world/real-data';
import { Road } from '../../src/games/rally/world/road';
import { ScatterField } from '../../src/games/rally/world/scatter';

/** Bytes -> the bake's run-length base64 (runs < 128). */
function rle(bytes: number[]): string {
  const out: number[] = [];
  for (let i = 0; i < bytes.length;) {
    let j = i;
    while (j < bytes.length && bytes[j] === bytes[i] && j - i < 127) j++;
    out.push(bytes[i], j - i);
    i = j;
  }
  return btoa(String.fromCharCode(...out));
}

const flat: TerrainSampler = {
  chunkSize: 64,
  height: () => 0,
  normal: (_x, _z, out: Vector3) => out.set(0, 1, 0),
};

// Along z = 120, far north of the chunks the tests count (z < 0): road distance never decides there.
const road = new Road(
  {
    points: [
      [-300, 120],
      [0, 120],
      [300, 120],
    ],
    width: 6,
    shoulder: 0.5,
    ditch: 0,
    crown: 0,
    smoothing: 0,
    surface: 'gravel',
  } as RoadDef,
  () => 0,
);

/** 4 m cells over x, z in [-128, 128]: wood (zone 0) everywhere but a meadow (zone 1) at x >= 64. */
function landcover(): Landcover {
  const zones: number[] = [];
  for (let j = 0; j < 64; j++)
    for (let i = 0; i < 64; i++) zones.push(i >= 48 ? 1 : 0);
  return new Landcover({
    originX: -128,
    originZ: -128,
    cell: 4,
    cols: 64,
    rows: 64,
    rle: rle(zones),
    zones: [{ cover: 'wood' }, { cover: 'meadow' }],
    splat: {},
  } as LandcoverDef);
}

function field(
  lc: Landcover,
  keep: number,
  thinDeep = true,
  rows?: number,
): ScatterField {
  return new ScatterField(
    flat,
    road,
    7,
    [
      {
        asset: 'oak_tree',
        cover: ['wood'],
        density: 20,
        scale: [1, 1],
        deep: { from: 20, keep, woods: ['wood'], rows },
      },
    ],
    () => true,
    () => false,
    flat,
    { landcover: lc, thinDeep },
  );
}

describe('scatter: woods thinned deep in the stand', () => {
  test('depth = distance to the nearest cell of another cover; the raster edge is no edge', () => {
    const lc = landcover();
    // meadow cells start at x = 64: the wood cell centred at 62 is one cell (4 m) from it
    expect(lc.depthAt(['wood'], 62, 0)).toBe(4);
    expect(lc.depthAt(['wood'], 42, 0)).toBe(24);
    expect(lc.depthAt(['wood'], 70, 0)).toBe(0);
    // next to the raster's west edge: deep (the edge is not open ground)
    expect(lc.depthAt(['wood'], -126, 0)).toBeGreaterThan(150);
    expect(lc.depthAt(['wood'], 500, 0)).toBe(Infinity);
  });

  test('deep trees thinned to the keep share; the first rows by the meadow untouched', () => {
    const lc = landcover();
    const all = field(lc, 1);
    const thin = field(lc, 0.3);
    const count = (f: ScatterField, cx: number) => f.chunk(cx, -1).instances;
    // chunk x -128..-64: all deep
    const deepAll = count(all, -2).length;
    const deepThin = count(thin, -2).length;
    expect(deepAll).toBeGreaterThan(60);
    expect(deepThin / deepAll).toBeGreaterThan(0.18);
    // (above the share: fewer trees, fewer cleared for crowding)
    expect(deepThin / deepAll).toBeLessThan(0.5);
    // chunk x 0..64: within 20 m of the meadow (x >= 48) nothing goes; every kept tree stands exactly where it did
    const key = (p: { x: number; z: number }) =>
      `${p.x.toFixed(3)},${p.z.toFixed(3)}`;
    const edgeThin = new Set(count(thin, 0).map(key));
    const edgeAll = count(all, 0).filter((p) => p.x >= 48);
    expect(edgeAll.length).toBeGreaterThan(10);
    for (const p of edgeAll) expect(edgeThin.has(key(p))).toBe(true);
    const deepKeys = new Set(count(all, -2).map(key));
    for (const p of count(thin, -2)) expect(deepKeys.has(key(p))).toBe(true);
    // the kept deep trees stand in for the dropped ones in the canopy maps; the first rows count once
    for (const p of count(thin, -2)) {
      expect(p.weight).toBeCloseTo(1 / 0.3);
      expect(p.deep).toBe(true);
    }
    for (const p of count(thin, 0).filter((q) => q.x >= 48)) {
      expect(p.weight).toBeUndefined();
      expect(p.deep).toBeUndefined();
    }
    expect(thin.marksDeep).toBe(true);
  });

  test('rows: trees behind the first rows of a tree line marked deep, only past `from` thinned', () => {
    const lc = landcover();
    const all = field(lc, 1).chunk(0, -1).instances;
    const rows = field(lc, 0.3, true, 12).chunk(0, -1).instances;
    const depth = (p: { x: number; z: number }) =>
      lc.depthAt(['wood'], p.x, p.z);
    // chunk x 0..64: less than 20 m deep nothing is thinned, the same trees stand
    const shallow = (p: { x: number; z: number }) => depth(p) < 20;
    expect(rows.filter(shallow).length).toBe(all.filter(shallow).length);
    const behind = rows.filter((p) => shallow(p) && depth(p) >= 12);
    const first = rows.filter((p) => depth(p) < 12);
    expect(behind.length).toBeGreaterThan(3);
    expect(first.length).toBeGreaterThan(3);
    for (const p of behind) {
      expect(p.deep).toBe(true);
      expect(p.weight).toBeUndefined();
    }
    for (const p of first) expect(p.deep).toBeUndefined();
  });

  test('free drive (thinDeep false) keeps every tree, still marked deep', () => {
    const lc = landcover();
    const all = field(lc, 1).chunk(-2, -1).instances;
    const free = field(lc, 0.3, false).chunk(-2, -1).instances;
    expect(free.length).toBe(all.length);
    for (const p of free) {
      expect(p.deep).toBe(true);
      expect(p.weight).toBeUndefined();
    }
  });
});
