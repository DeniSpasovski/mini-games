import { afterAll, beforeAll, expect, test } from '@rstest/core';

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
  jobs.grass(0, 0, 'near', () => done.push('grass'));
  jobs.grass(1, 0, 'near', () => done.push('grass'));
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
