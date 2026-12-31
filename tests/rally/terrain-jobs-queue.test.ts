import { afterAll, beforeAll, expect, rs, test } from '@rstest/core';
import { TerrainLight } from '../../src/games/rally/world/terrain-light';

/** The terrain worker as a list of what it was handed; the test answers. */
interface Sent {
  id: number;
  kind: string;
}
const sent: Sent[] = [];
let worker: { onmessage?: (e: { data: { id: number } }) => void };
const real = globalThis.Worker;

beforeAll(() => {
  globalThis.Worker = function () {
    worker = {};
    return Object.assign(worker, { postMessage: (m: Sent) => sent.push(m) });
  } as unknown as typeof Worker;
});
afterAll(() => {
  globalThis.Worker = real;
});

test('a grass tile waits for the job in hand, not for the ground tiles before it', async () => {
  const { TerrainJobs } =
    await import('../../src/games/rally/world/terrain-jobs');
  const jobs = new TerrainJobs({
    map: 'test',
    stage: 'test',
    season: 'summer',
  });
  const answer = () => worker.onmessage!({ data: { id: answered++ } });
  let answered = sent[0].id;
  answer();
  expect(jobs.ready).toBe(true);
  sent.length = 0;

  const done: string[] = [];
  for (let i = 0; i < 6; i++) jobs.chunk(i, 0, () => done.push('chunk'));
  jobs.grass(0, 0, () => done.push('grass'));
  jobs.grass(1, 0, () => done.push('grass'));
  for (let i = 0; i < 8; i++) answer();

  expect(sent.map((s) => s.kind)).toEqual([
    'chunk',
    'chunk',
    'grass',
    'grass',
    'chunk',
    'chunk',
    'chunk',
    'chunk',
  ]);
  expect(done.length).toBe(8);
});

test('ground asked for early waits for what is wanted now', async () => {
  const { LANE, TerrainJobs } =
    await import('../../src/games/rally/world/terrain-jobs');
  const jobs = new TerrainJobs({
    map: 'test',
    stage: 'test',
    season: 'summer',
  });
  const order: string[] = [];
  const ask = (name: string, lane?: number) =>
    jobs.chunk(0, 0, () => order.push(name), lane);
  sent.length = 0;
  for (const n of ['a', 'b', 'c']) ask(`early ${n}`, LANE.early);
  ask('now');
  jobs.grass(0, 0, () => order.push('grass'));
  let next = sent[0].id;
  for (let i = 0; i < 6; i++) worker.onmessage!({ data: { id: next++ } });
  // (the worker has had its first two already)
  expect(order).toEqual(['early a', 'early b', 'grass', 'now', 'early c']);
});

test('the terrain light is asked for slice by slice, last of all, and left to the page once the worker is silent', async () => {
  const { TerrainJobs } =
    await import('../../src/games/rally/world/terrain-jobs');
  const jobs = new TerrainJobs({
    map: 'test',
    stage: 'test',
    season: 'summer',
  });
  const light = new TerrainLight(() => 0, {
    bounds: { minX: 0, maxX: 80, minZ: 0, maxZ: 80 },
    sunDir: { x: 1, y: 1, z: 0 },
  });
  sent.length = 0;
  let now = 1000;
  const clock = rs.spyOn(performance, 'now').mockImplementation(() => now);
  const answer = (more = {}) =>
    worker.onmessage!({ data: { id: id++, ...more } });
  expect(jobs.light(light)).toBe(true);
  expect(jobs.light(light)).toBe(true);
  let id = sent.at(-1)?.id ?? NaN;
  // (one slice at a time, and the next once it is back)
  expect(sent.map((s) => s.kind)).toEqual(['light']);
  answer();
  expect(light.done).toBe(false);
  expect(jobs.light(light)).toBe(true);
  expect(sent.length).toBe(2);
  now += 60_000;
  expect(jobs.light(light)).toBe(false);
  // (an answer after all is still taken)
  answer({ light: { out: new Uint16Array(11 * 11 * 4), baseY: 0 } });
  expect(light.done).toBe(true);
  clock.mockRestore();
});
