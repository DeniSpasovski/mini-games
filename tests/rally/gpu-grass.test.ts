import { afterAll, expect, test } from '@rstest/core';
import { ajvatovciMap } from '../../src/games/rally/maps/ajvatovci/map';
import { mapInSeason } from '../../src/games/rally/maps/shared/season-map';
import {
  GrassField,
  packLooks,
  SIZE_STEPS,
  TILE,
  TILE_FLOATS,
  TINT_STEPS,
  WIDE_TEXEL,
} from '../../src/games/rally/world/gpu-grass-field';
import {
  type GrassSpot,
  newGrassSpot,
  setGpuGrass,
} from '../../src/games/rally/world/scatter';
import { newRoadQuery } from '../../src/games/rally/world/road';
import { World } from '../../src/games/rally/world/world';

// The GPU grass' ground (engine/gpu/grass.ts): what grows where, and the tiles of it.
setGpuGrass(true);
const world = new World(mapInSeason(ajvatovciMap, 'summer'), 'ajvatovci');
afterAll(() => setGpuGrass(false));

const spot = newGrassSpot();
const at = (x: number, z: number) => {
  world.scatter.grassAt(x, z, 0, spot);
  return { ...spot, looks: spot.looks.slice() };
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

test('the grass assets are not scattered', () => {
  const p = beside(2000, 20);
  const cs = world.scatter.chunkSize;
  const assets = new Set(
    world.scatter
      .detail(Math.floor(p.x / cs), Math.floor(p.z / cs))
      .map((i) => i.asset),
  );
  for (const a of ['grass_tuft', 'dry_grass', 'spring_grass', 'tall_grass'])
    expect(assets.has(a)).toBe(false);
});

test('each sort of grass has the tint and size of the rules it grows by there', () => {
  let straw = 0;
  for (let along = 700; along < 4400; along += 50)
    for (const side of [-40, -5, 5, 40]) {
      const p = beside(along, side);
      const { looks, dry, tall, density } = at(p.x, p.z);
      const [green, short, high] = [0, 4, 8].map((k) => looks.slice(k, k + 4));
      // (what does not grow has no size, what grows has one)
      expect(green[3] > 0).toBe(density > 0 && dry < 1);
      expect(high[3] > 0).toBe(density > 0 && dry > 0 && tall > 0);
      if (short[3] === 0) continue;
      straw++;
      // Ajvatovci's July straw is warmer than white, the seeding straw beside it is not tinted.
      expect(short[0]).toBeGreaterThan(short[2] * 1.4);
      if (high[3] > 0)
        for (const c of high.slice(0, 3)) expect(c).toBeCloseTo(1, 5);
    }
  expect(straw).toBeGreaterThan(20);
});

test('packed looks come back within a step', () => {
  const looks = new Float32Array([
    1.3, 0.92, 0.68, 1.1, 0.95, 1.08, 1.15, 2.8, 0, 0, 0, 0,
  ]);
  const out = new Float32Array(4);
  packLooks(looks, out, 0);
  const bytes = [...out].map((v) => [v % 256, (v >> 8) % 256, v >> 16]);
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < 3; i++)
      expect(bytes[k][i] / TINT_STEPS).toBeCloseTo(looks[k * 4 + i], 2);
    expect(bytes[3][k] / SIZE_STEPS).toBeCloseTo(looks[k * 4 + 3], 1);
  }
});

test('seeding straw stands by the road, not out in the meadow', () => {
  let verge = 0;
  let meadow = 0;
  for (let along = 700; along < 4400; along += 50)
    for (const side of [-1, 1]) {
      const near = beside(along, side * 5);
      const s = at(near.x, near.z);
      if (s.clearance < 3.5) verge = Math.max(verge, s.tall);
      const off = beside(along, side * 40);
      const m = at(off.x, off.z);
      if (m.clearance > 25 && m.dry > 0) meadow = Math.max(meadow, 1 - m.tall);
    }
  expect(verge).toBeGreaterThan(0.3);
  expect(meadow).toBe(1);
});

test('a tile holds the cover of each texel, a row a step', () => {
  const p = beside(2000, 20);
  const tx = Math.floor(p.x / (TILE * WIDE_TEXEL));
  const tz = Math.floor(p.z / (TILE * WIDE_TEXEL));
  const out = new Float32Array(TILE_FLOATS);
  const steps = new GrassField(world.scatter, world.gen).tile(tx, tz, out);
  let n = 0;
  while (!steps.next().done) n++;
  expect(n).toBe(TILE + 1 + TILE);
  let grown = 0;
  for (let i = 0; i < TILE * TILE; i++) {
    const [tall, all, straw] = out.subarray(i * 4, i * 4 + 3);
    expect(tall).toBeLessThanOrEqual(straw + 1e-6);
    expect(straw).toBeLessThanOrEqual(all + 1e-6);
    if (all > 0) grown++;
  }
  expect(grown).toBeGreaterThan(100);
});

test('the depth in a crop is above 0 where wheat stands, and its edge lies where the wheat ends', () => {
  const { scatter } = world;
  let wheat = 0;
  let same = 0;
  let all = 0;
  for (let along = 700; along < 4400; along += 25)
    for (let side = -200; side <= 200; side += 7) {
      const p = beside(along, side);
      const stands =
        world.gen.cropAt(p.x, p.z) === 'wheat' && Math.abs(side) > 9;
      if (stands) wheat++;
      if (stands === scatter.cropDepth(p.x, p.z) > 0) same++;
      all++;
    }
  expect(wheat).toBeGreaterThan(500);
  expect(same / all).toBeGreaterThan(0.98);
});

test('a narrow verge beside a steep drop keeps the grass its rules allow', () => {
  // Level up to x = 1, then falling away at 45 degrees: the first texel's step runs over the edge.
  const ground = { height: (x: number) => (x < 1 ? 0 : 1 - x) };
  let steepest = 0;
  const scatter = {
    grassAt(_x: number, _z: number, steep: number, out: GrassSpot) {
      steepest = Math.max(steepest, steep);
      Object.assign(out, { density: 3, dry: 1, tall: 1, clearance: 1 });
    },
    cropDepth: () => 0,
  };
  const out = new Float32Array(TILE_FLOATS);
  const field = new GrassField(
    scatter as unknown as typeof world.scatter,
    ground as unknown as typeof world.gen,
  );
  for (const _ of field.tile(0, 0, out));
  // (how steep is too steep is the rules' say, `maxSlope`: the field hands them the slope and drops nothing itself)
  expect(steepest).toBeCloseTo(1 - Math.SQRT1_2, 3);
  for (let i = 0; i < 4; i++) expect(out[i * 4 + 1]).toBe(3);
});

test('the bald spots of the carpet are bare for the GPU too', () => {
  let bald = 0;
  let grown = 0;
  for (let i = 0; i < 4000; i++) {
    const x = ((i * 37) % 800) - 400;
    const z = ((i * 61) % 900) - 450;
    const { density } = at(x, z);
    if (world.scatter.baldAt(x, z)) {
      expect(density).toBe(0);
      bald++;
    } else if (density > 0) grown++;
  }
  expect(bald).toBeGreaterThan(100);
  expect(grown).toBeGreaterThan(100);
});

test('short dry grass stands in low tufts where nothing taller grows', () => {
  const out = new Float32Array(4);
  let low = 0;
  let none = 0;
  for (let i = 0; i < 6000; i++) {
    const x = ((i * 37) % 800) - 400;
    const z = ((i * 61) % 900) - 450;
    world.scatter.plantAt(x + 0.5, z + 0.5, out);
    // (but in the uncut verge along a field, `ScatterRule.stand`)
    const q = world.road.query(x + 0.5, z + 0.5, newRoadQuery());
    const verge = q.found && q.distance - q.halfWidth <= 3.5;
    if (!verge && world.scatter.baldAt(x + 0.5, z + 0.5))
      expect(out[0]).toBe(0);
    if (out[0] > 0 && out[3] * 2 < 0.45) low++;
    else if (out[0] === 0) none++;
  }
  expect(low).toBeGreaterThan(100);
  expect(none).toBeGreaterThan(low);
});

test('the uncut verge along a field has tall grass with no bald spots, and straw at its edge', () => {
  const out = new Float32Array(4);
  const lc = world.gen.landcover!;
  let bald = 0;
  for (let along = 650; along < 1050; along += 2)
    for (const side of [-1, 1]) {
      const half = world.stageRoad.at(along).halfWidth;
      const p = beside(along, side * (half + 2.5));
      const zone = lc.zoneAt(p.x, p.z);
      if (zone < 0 || lc.def.zones[zone].cover !== 'crop') continue;
      if (!world.scatter.baldAt(p.x, p.z)) continue;
      world.scatter.plantAt(p.x, p.z, out);
      expect(out[0]).toBeGreaterThan(0.2);
      bald++;
    }
  expect(bald).toBeGreaterThan(10);
  const straw = (along: number, off: number) => {
    const half = world.stageRoad.at(along).halfWidth;
    const p = beside(along, half + off);
    return world.gen.strawAt(p.x, p.z, half + off, half);
  };
  expect(straw(720, 1)).toBeGreaterThan(0.8);
  expect(straw(720, 5)).toBe(0);
  // (not along the kerbed street at the start)
  expect(straw(300, 1)).toBe(0);
});
