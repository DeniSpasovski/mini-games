import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@rstest/core';

/**
 * AGENTS.md "keep skill links valid": a repo path in backticks in a tracked doc, skill or agent file must exist.
 * Local-only files (git-ignored: per-car / per-map DETAILS, TASKS, TODO, sources/) are not checked.
 */
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
const docs = tracked.filter(
  (f) =>
    /\.md$/.test(f) &&
    (/^(AGENTS|README|DETAILS|THIRD-PARTY)\.md$/.test(f) ||
      /^\.claude\/(skills|agents)\//.test(f) ||
      /^src\/.*\/(README|DETAILS|PHYSICS|STYLEGUIDE)\.md$/.test(f)),
);

const PATH =
  /`((?:scripts|src|tests|integration-tests|public|\.claude|\.github)\/[A-Za-z0-9_./-]+\.(?:ts|mjs|py|md|json|js|bin|webp|glb|yml|jpg|png))`/g;

function ignored(paths: string[]): Set<string> {
  if (!paths.length) return new Set();
  try {
    return new Set(
      execFileSync('git', ['check-ignore', '--stdin', '-z'], {
        input: paths.join('\0'),
        encoding: 'utf8',
      })
        .split('\0')
        .filter(Boolean),
    );
  } catch {
    return new Set(); // exit 1: none of them is ignored
  }
}

test('repo paths named in the docs and skills exist', () => {
  const refs = docs.flatMap((doc) =>
    [...readFileSync(doc, 'utf8').matchAll(PATH)].map((m) => ({
      doc,
      path: m[1],
    })),
  );
  const missing = refs.filter((r) => !existsSync(r.path));
  const local = ignored([...new Set(missing.map((r) => r.path))]);
  const broken = missing
    .filter((r) => !local.has(r.path))
    .map((r) => `${r.doc}: ${r.path}`);
  expect(broken, 'fix or remove the stale path').toEqual([]);
});
