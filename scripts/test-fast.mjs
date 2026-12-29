// The regular tests to run while working; CI runs all of them.
//   npm run test:changed                  -> tests that reach a file this branch changed (since it left origin/main,
//                                            uncommitted and new files too), plus the shared repo checks (tests/*.test.ts)
//   npm run test:changed -- HEAD          -> the same for the uncommitted changes only (any commit or branch works)
//   npm run test:fast                     -> every quick test
//   npm run test:fast -- tests/rally      -> one folder's quick tests
// Quick = not listed in scripts/ci-shard-weights.json. A slow test file runs only when it was changed itself; the others
// the change reaches are printed, run one by name:
//   npx rstest run --exclude 'integration-tests/**' --exclude '.claude/**' tests/rally/<file>.test.ts
// A new slow test file joins the weights (steps in the header of scripts/ci-shards.mjs).
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { closure, RUN_ALL } from './ci-affected.mjs';
import { testFiles, weightsFile } from './ci-shards.mjs';

const root = resolve(fileURLToPath(import.meta.url), '../..');

/** Files changed since `base` (a branch: since we left it), uncommitted and new ones too; repo-relative. */
const changedSince = (base) => {
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
  let from;
  try {
    from = git('merge-base', base, 'HEAD')[0];
  } catch {
    console.error(
      `test:changed: no common commit with ${base}; fetch it, or give another (npm run test:changed -- HEAD)`,
    );
    process.exit(1);
  }
  return [
    ...git('diff', '--name-only', from),
    ...git('ls-files', '--others', '--exclude-standard'),
  ];
};

/**
 * The regular test files a list of changed files can break: the ones that import a changed file (directly or not) and the
 * shared repo checks. A changed file no test imports (a model, a picture, a doc) may be read from disk: then the game's
 * tests that read files run too. A config file can break every test.
 */
export const testsFor = (changed) => {
  const all = testFiles(['tests']);
  if (changed.some((f) => RUN_ALL.some((re) => re.test(f)))) return all;
  const reach = new Map(
    all.map((t) => [
      t,
      new Set(
        [...closure(resolve(root, t))].map((f) =>
          relative(root, f).split(sep).join('/'),
        ),
      ),
    ]),
  );
  const unseen = changed.filter(
    (f) => ![...reach.values()].some((files) => files.has(f)),
  );
  // the game a file belongs to: src/games/<id>/, integration-tests/<id>/; public/models/ = rally's cars
  const games = new Set(
    unseen.map((f) =>
      f.startsWith('public/models/')
        ? 'rally'
        : f.match(/^(?:src\/games|integration-tests)\/([^/]+)\//)?.[1],
    ),
  );
  return all.filter((t) => {
    if (dirname(t) === 'tests' || changed.some((f) => reach.get(t).has(f)))
      return true;
    return (
      games.has(t.split('/')[1]) &&
      /\b(readFile|readdir|exists)Sync\b/.test(
        readFileSync(resolve(root, t), 'utf8'),
      )
    );
  });
};

const main = (args) => {
  const slow = weightsFile();
  let files;
  if (args[0] === '--changed') {
    const changed = changedSince(args[1] ?? 'origin/main');
    const reached = testsFor(changed);
    files = reached.filter((f) => !(f in slow) || changed.includes(f));
    const left = reached.filter((f) => !files.includes(f));
    console.log(
      `${changed.length} changed files, ${files.length} test files to run`,
    );
    if (left.length)
      console.log(`Slow ones left to CI:\n  ${left.join('\n  ')}`);
  } else
    files = testFiles(args.length ? args : ['tests']).filter(
      (f) => !(f in slow),
    );
  // (no file filters would run every test)
  if (!files.length) {
    console.error('No quick test files there; run a slow one by name (header)');
    return 1;
  }
  // resolved like any import, so a worktree without its own node_modules uses the parent folder's
  const rstest = dirname(
    createRequire(import.meta.url).resolve('@rstest/core/package.json'),
  );
  const run = spawnSync(
    process.execPath,
    [
      resolve(rstest, 'bin/rstest.js'),
      'run',
      '--exclude',
      'integration-tests/**',
      '--exclude',
      '.claude/**',
      ...files,
    ],
    { cwd: root, stdio: 'inherit' },
  );
  return run.status ?? 1;
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exit(main(process.argv.slice(2)));
