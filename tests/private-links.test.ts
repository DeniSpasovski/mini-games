import { execFileSync } from 'node:child_process';
import { expect, test } from '@rstest/core';

/** The repo is public: no links to private Claude project threads or sessions in any tracked file. */
const ALLOWED = new Set([
  'scripts/pr-hygiene.mjs',
  'tests/pr-hygiene.test.ts',
  'tests/private-links.test.ts',
]);

test('no private project / session links in tracked files', () => {
  let out = '';
  try {
    out = execFileSync(
      'git',
      ['grep', '-I', '-l', '-E', 'claude\\.ai/code/(project|session)'],
      { encoding: 'utf8' },
    );
  } catch {
    // exit 1: no match
  }
  const hits = out.split('\n').filter((f) => f && !ALLOWED.has(f));
  expect(hits).toEqual([]);
});
