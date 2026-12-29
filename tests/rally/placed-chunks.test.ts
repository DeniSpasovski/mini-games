import { describe, expect, it } from '@rstest/core';
import { testMap } from '../../src/games/rally/maps/test/map';
import {
  chunksRound,
  PlacedChunks,
} from '../../src/games/rally/world/placed-chunks';
import { packObjects } from '../../src/games/rally/world/gen-cache';
import type { ScatterChunk } from '../../src/games/rally/world/scatter';
import type { TerrainAnswer } from '../../src/games/rally/world/terrain-jobs';
import { World } from '../../src/games/rally/world/world';

// What a worker places (world/placed-chunks.ts) is what the page would have placed itself.

type Cells = (readonly [number, number])[];
const scope = { map: 'test', stage: 'test', season: 'summer' } as const;
const ALL = { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 };

/** A worker with a World of its own that answers when told to. */
function worker() {
  const world = new World(testMap);
  const asked: { cells: Cells; answer: () => void }[] = [];
  const work = (cells: Cells, done: (r: TerrainAnswer | null) => void) =>
    asked.push({
      cells,
      answer: () =>
        done({
          id: 0,
          placed: cells.map(([cx, cz]) => {
            const steps = world.scatter.placeSteps(cx, cz);
            for (;;) {
              const s = steps.next();
              if (s.done) return packObjects(s.value);
            }
          }),
        }),
    });
  const pool = {
    post(
      job: { kind: string; cells: Cells },
      _: unknown,
      done: (r: TerrainAnswer | null) => void,
    ) {
      if (job.kind === 'placed') work(job.cells, done);
      return true;
    },
    close() {},
  };
  return { asked, pool: pool as never };
}
const plain = (c: ScatterChunk) => JSON.stringify(c.instances);

describe('placed chunks', () => {
  it('lists the chunks round a place, nearest first, inside the map', () => {
    const cells = chunksRound(5, 5, 60, 48, { ...ALL, minX: 0 });
    expect(cells[0]).toEqual([0, 0]);
    expect(cells.some(([cx]) => cx < 0)).toBe(false);
  });

  it('hands the page the same objects as its own generator', () => {
    const { asked, pool } = worker();
    const here = new World(testMap);
    const page = new World(testMap);
    const placed = new PlacedChunks(scope, pool);
    page.scatter.placed = placed;
    const { x, z } = here.spawn('start').position;
    const size = here.scatter.chunkSize;
    const cells = chunksRound(x, z, 160, size, here.map.bounds);
    placed.load([...cells]);
    while (asked.length) asked.shift()!.answer();
    expect(placed.busy).toBe(false);
    let objects = 0;
    for (const [cx, cz] of cells) {
      const mine = here.scatter.chunk(cx, cz);
      objects += mine.instances.length;
      expect(plain(page.scatter.chunk(cx, cz))).toBe(plain(mine));
    }
    expect(objects).toBeGreaterThan(20);
    expect(placed.taken).toBe(cells.length);
  });

  it('leaves the rest to the page when its worker is gone', () => {
    const { pool } = worker();
    const placed = new PlacedChunks(scope, pool);
    placed.load([
      [0, 0],
      [1, 0],
    ]);
    placed.close();
    expect(placed.busy).toBe(false);
    expect(placed.help()).toBeUndefined();
    expect(placed.take(0, 0)).toBeUndefined();
  });
});
