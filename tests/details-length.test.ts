import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from '@rstest/core';

/**
 * AGENTS.md "Write short": a DETAILS.md is condensed, not appended to. Rally's is the core reference, so it has its
 * own cap; every other tracked DETAILS.md shares one. Near a cap, condense (drop history, say each fact once) before adding.
 */
const CAPS: Record<string, number> = { 'src/games/rally/DETAILS.md': 1400 };
const DEFAULT_CAP = 800;

test('every DETAILS.md is within its line cap', () => {
  const files = execFileSync('git', ['ls-files', '-z', '*DETAILS.md'], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean);
  expect(files).toContain('src/games/rally/DETAILS.md');
  const long = files
    .map((f) => ({
      f,
      n: readFileSync(f, 'utf8').split('\n').length,
      cap: CAPS[f] ?? DEFAULT_CAP,
    }))
    .filter((r) => r.n > r.cap)
    .map((r) => `${r.f}: ${r.n} lines (cap ${r.cap})`);
  expect(long, 'condense the file before adding to it').toEqual([]);
});
