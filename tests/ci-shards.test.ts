import { expect, test } from '@rstest/core';
// @ts-expect-error plain .mjs script, no types
import * as ci from '../scripts/ci-shards.mjs';

const shards = (files: string[], count: number): string[][] =>
  Array.from({ length: count }, (_, i) =>
    ci.shard(files, i + 1, count),
  ) as string[][];

test('ci-shards: every test file lands in exactly one shard, whatever the count', () => {
  for (const dir of ['tests/rally', 'integration-tests/rally']) {
    const files = ci.testFiles([dir]) as string[];
    expect(files.length).toBeGreaterThan(5);
    for (const count of [1, 2, 3, 4, 7]) {
      const all = shards(files, count).flat().sort();
      expect(all).toEqual(files);
    }
  }
});

test('ci-shards: the split is the same every time and evens out the run time', () => {
  const files = ci.testFiles(['tests/rally']) as string[];
  expect(shards(files, 4)).toEqual(shards([...files].reverse(), 4));
  const w = ci.weightsFile() as Record<string, number>;
  const secs = shards(files, 4).map((s) =>
    s.reduce((a, f) => a + (w[f] ?? 5), 0),
  );
  // (the heaviest file alone is a quarter of a shard: the split can be this close, not closer)
  expect(Math.max(...secs)).toBeLessThan(Math.min(...secs) * 1.15);
});

test('ci-shards: weights come from a junit report (test times plus module loading), light files left out', () => {
  const xml = `<testsuites>
  <testcase name="a" classname="tests/x/a.test.ts" time="30.5"></testcase>
  <testcase name="b" classname="tests/x/a.test.ts" time="9.5"></testcase>
  <testcase name="c" classname="tests/x/b.test.ts" time="0.2"></testcase>
</testsuites>`;
  expect(ci.weightsFromJunit(xml)).toEqual({ 'tests/x/a.test.ts': 44 });
});
