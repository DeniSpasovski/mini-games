import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from '@rstest/core';

/** AGENTS.md "Write short": a README aims for 60 lines; past 120 its detail belongs in the DETAILS.md next to it. */
const MAX_LINES = 120;

test(`every README is at most ${MAX_LINES} lines`, () => {
  const readmes = execFileSync('git', ['ls-files', '-z', '*README.md'], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean);
  const long = readmes
    .map((f) => ({ f, n: readFileSync(f, 'utf8').split('\n').length }))
    .filter((r) => r.n > MAX_LINES)
    .map((r) => `${r.f}: ${r.n} lines`);
  expect(long, 'move detail into the DETAILS.md next to it').toEqual([]);
});
