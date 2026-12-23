import { afterAll, expect, test } from '@rstest/core';
import { ajvatovciMap } from '../../src/games/rally/maps/ajvatovci/map';
import { mapInSeason } from '../../src/games/rally/maps/shared/season-map';
import {
  GrassField,
  NEAR_TEXEL,
  TEXEL,
  TILE,
} from '../../src/games/rally/world/gpu-grass-field';
import {
  type GrassSpot,
  setGpuGrass,
} from '../../src/games/rally/world/scatter';
import { World } from '../../src/games/rally/world/world';

// The GPU grass' ground (engine/gpu/grass.ts): what grows where, and the tiles of it.
setGpuGrass(true);
const world = new World(mapInSeason(ajvatovciMap, 'summer'), 'ajvatovci');
afterAll(() => setGpuGrass(false));

const spot: GrassSpot = { density: 0, dry: 0, clearance: 0 };
const at = (x: number, z: number) => {
  world.scatter.grassAt(x, z, 0, spot);
  return { ...spot };
};
/** A point `side` metres off the stage road's middle at `along`. */
const beside = (along: number, side: number) => {
  const p = world.stageRoad.at(along);
  return { x: p.x - p.tz * side, z: p.z + p.tx * side };
};

test('no grass on the road, grass in the meadows beside it', () => {
  let meadow = 0;
  for (let along = 700; along < 4400; along += 100) {
    const on = beside(along, 0);
    expect(at(on.x, on.z).density).toBe(0);
    for (const side of [-12, 12]) {
      const off = beside(along, side);
      const s = at(off.x, off.z);
      if (s.density === 0) continue;
      meadow++;
      expect(s.clearance).toBeGreaterThan(0);
      expect(s.dry).toBeGreaterThanOrEqual(0);
      expect(s.dry).toBeLessThanOrEqual(1);
    }
  }
  expect(meadow).toBeGreaterThan(20);
});

test('a slope past a rule’s maxSlope loses that rule’s grass', () => {
  let flat = 0;
  let steep = 0;
  for (let along = 700; along < 4400; along += 100) {
    const p = beside(along, 12);
    world.scatter.grassAt(p.x, p.z, 0, spot);
    flat += spot.density;
    world.scatter.grassAt(p.x, p.z, 0.9, spot);
    steep += spot.density;
  }
  expect(steep).toBeLessThan(flat);
});

test('the grass assets are not scattered, their tints come along', () => {
  const p = beside(2000, 20);
  const cs = world.scatter.chunkSize;
  const assets = new Set(
    world.scatter
      .detail(Math.floor(p.x / cs), Math.floor(p.z / cs))
      .map((i) => i.asset),
  );
  for (const a of ['grass_tuft', 'dry_grass', 'spring_grass', 'tall_grass'])
    expect(assets.has(a)).toBe(false);
  const tints = world.scatter.grassTints();
  expect(tints.dry).toHaveLength(3);
  // (Ajvatovci's July straw: warmer than white)
  expect(tints.dry[0]).toBeGreaterThan(tints.dry[2]);
});

test('a tile holds the ground height and the cover of each texel, a row a step', () => {
  const p = beside(2000, 20);
  const tx = Math.floor(p.x / (TILE * TEXEL));
  const tz = Math.floor(p.z / (TILE * TEXEL));
  const out = new Float32Array(TILE * TILE * 4);
  const steps = new GrassField(world.scatter, world.gen).tile(tx, tz, out);
  let n = 0;
  while (!steps.next().done) n++;
  expect(n).toBe(TILE + 1 + TILE);
  for (const [i, j] of [
    [0, 0],
    [7, 19],
    [TILE - 1, TILE - 1],
  ]) {
    const x = (tx * TILE + i + 0.5) * TEXEL;
    const z = (tz * TILE + j + 0.5) * TEXEL;
    const k = (j * TILE + i) * 4;
    expect(out[k]).toBeCloseTo(world.gen.height(x, z), 3);
    expect(out[k + 3]).toBeCloseTo(at(x, z).clearance, 4);
    // straw per m², never more than all the grass there
    expect(out[k + 2]).toBeLessThanOrEqual(out[k + 1] + 1e-6);
  }
});

test('a near tile holds 1 m ground heights', () => {
  const p = beside(2000, 6);
  const tx = Math.floor(p.x / (TILE * NEAR_TEXEL));
  const tz = Math.floor(p.z / (TILE * NEAR_TEXEL));
  const out = new Float32Array(TILE * TILE);
  const steps = new GrassField(world.scatter, world.gen).nearTile(tx, tz, out);
  while (!steps.next().done);
  expect(out[5 * TILE + 3]).toBeCloseTo(
    world.gen.height(
      (tx * TILE + 3.5) * NEAR_TEXEL,
      (tz * TILE + 5.5) * NEAR_TEXEL,
    ),
    3,
  );
});
