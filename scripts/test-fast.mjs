// The quick part of the regular tests, for use while working: every test file that scripts/ci-shard-weights.json does not
// list (under ~4 s of tests each). CI runs all of them.
//   npm run test:fast                     -> every game and shared
//   npm run test:fast -- tests/rally      -> one folder
// Run a slow file you need by name:
//   npx rstest run --exclude 'integration-tests/**' --exclude '.claude/**' tests/rally/<file>.test.ts
// A new slow test file joins the weights (steps in the header of scripts/ci-shards.mjs).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testFiles, weightsFile } from './ci-shards.mjs';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const folders = process.argv.slice(2);
const slow = weightsFile();
const files = testFiles(folders.length ? folders : ['tests']).filter(
  (f) => !(f in slow),
);
const run = spawnSync(
  process.execPath,
  [
    resolve(root, 'node_modules/@rstest/core/bin/rstest.js'),
    'run',
    '--exclude',
    'integration-tests/**',
    '--exclude',
    '.claude/**',
    ...files,
  ],
  { cwd: root, stdio: 'inherit' },
);
process.exit(run.status ?? 1);
