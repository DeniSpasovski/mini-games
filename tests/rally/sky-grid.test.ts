import { expect, test } from '@rstest/core';
import { Color, type WebGLRenderer } from 'three';
import type { Environment } from '../../src/games/rally/engine/environment';
import {
  GRID_REACH,
  PROBE_FLOATS,
  TILE_PROBES,
  type SkyTileJob,
} from '../../src/games/rally/world/sky-bake';
import { SkyGrid } from '../../src/games/rally/world/sky-grid';
import type {
  TerrainAnswer,
  TerrainJobs,
} from '../../src/games/rally/world/terrain-jobs';
import type { World } from '../../src/games/rally/world/world';

const rays = () =>
  ({
    open: new Float32Array(3),
    groundSun: [1, 1, 1],
    groundSky: [1, 1, 1],
    groundAlbedo: [1, 1, 1],
    sun: [0, 1, 0],
  }) as unknown as NonNullable<Environment['skyRays']>;

type Done = (r: TerrainAnswer | null) => void;

/** A grid on open land whose worker answers when the test says so. */
function setup() {
  const sent: { job: SkyTileJob; done: Done }[] = [];
  const jobs = {
    failed: false,
    sky(job: SkyTileJob, done: Done) {
      sent.push({ job, done });
      return true;
    },
  };
  const env = { skyRays: rays() as Environment['skyRays'] };
  let uploads = 0;
  const grid = new SkyGrid(
    {
      initTexture() {},
      copyTextureToTexture() {
        uploads++;
      },
    } as unknown as WebGLRenderer,
    {
      heightAt: () => 0,
      scatter: { chunkSize: 64, cachedChunk: () => ({ instances: [] }) },
    } as unknown as World,
    env as Environment,
    jobs as unknown as TerrainJobs,
    new Color(0.1, 0.1, 0.1),
    { x: 0, z: 0 },
  );
  const sky = new Float32Array(2 * TILE_PROBES ** 2 * PROBE_FLOATS);
  const answer = (ok = true) => {
    for (const s of sent.splice(0)) s.done(ok ? { id: 0, sky } : null);
  };
  let now = 0;
  const frame = (x: number) => grid.update({ x, z: 0 }, (now += 50));
  /** Frames of 50 ms at (x, 0), each answered; the most jobs out at once. */
  const run = (frames: number, x = 0) => {
    let most = 0;
    for (let i = 0; i < frames; i++) {
      frame(x);
      most = Math.max(most, sent.length);
      answer();
    }
    return most;
  };
  return { grid, env, jobs, sent, answer, frame, run, uploads: () => uploads };
}

test('a load ends with the whole area lit', async () => {
  const s = setup();
  let most = 0;
  await s.grid.fill({ x: 0, z: 0 }, async () => {
    most = Math.max(most, s.sent.length);
    s.answer();
  });
  expect(s.grid.reach).toBe(GRID_REACH);
  expect(most).toBe(5);
});

test('a load without daylight or a worker does not wait', async () => {
  const night = setup();
  night.env.skyRays = null;
  const broken = setup();
  broken.jobs.failed = true;
  for (const s of [night, broken]) {
    await s.grid.fill({ x: 0, z: 0 }, () => {
      throw new Error('waited');
    });
    expect(s.grid.reach).toBe(0);
  }
});

test('after a jump the light starts again at the camera and grows', () => {
  const s = setup();
  s.run(200);
  expect(s.grid.reach).toBe(GRID_REACH);
  s.frame(5000);
  expect(s.grid.reach).toBe(0);
  s.answer();
  expect(s.run(200, 5000)).toBeLessThanOrEqual(5);
  expect(s.grid.reach).toBe(GRID_REACH);
});

test('a tile that fails is not asked for again', async () => {
  const s = setup();
  let ticks = 0;
  await s.grid.fill({ x: 0, z: 0 }, async () => {
    ticks++;
    s.answer(false);
  });
  expect(s.grid.reach).toBe(GRID_REACH);
  expect(ticks).toBeLessThan(20);
});

test('a new sky drops the old tiles and the answers still out', () => {
  const s = setup();
  s.run(200);
  s.frame(5000);
  const before = s.uploads();
  s.env.skyRays = rays();
  s.frame(5000);
  s.sent.shift()!.done({ id: 0, sky: new Float32Array(1) });
  expect(s.uploads()).toBe(before);
  expect(s.grid.reach).toBe(0);
});
