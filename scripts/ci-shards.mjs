// CI: splits test files into balanced shards, so a slow suite runs as parallel jobs.
//   node scripts/ci-shards.mjs <index>/<count> <file or folder>...   -> prints that shard's test files, space separated
//   node scripts/ci-shards.mjs --update <junit.xml>                  -> rewrites ci-shard-weights.json from a timed run
// Folders are walked for *.test.ts; the files are shared out longest first, each to the lightest shard (ci-shard-weights.json:
// seconds per file, measured with a junit run; a file it does not list counts DEFAULT_S). Every file lands in exactly one
// shard whatever the weights say - stale weights only make the split uneven, never skip a test.
// Refresh the weights now and then (a new slow test, a big speed-up):
//   npx rstest run --exclude 'integration-tests/**' --exclude '.claude/**' tests/rally --reporter junit > junit.xml
//   node scripts/ci-shards.mjs --update junit.xml
// (rstest's own `--shard` splits by file name hash and ignores run time: one slow file can leave a shard twice as long.)
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEIGHTS = join(root, 'scripts/ci-shard-weights.json');
/** Seconds of a file the weights do not list (module loading alone is about this much). */
const DEFAULT_S = 5;
/** Module loading per file, added to the test times of a junit run. */
const OVERHEAD_S = 4;
/** Files lighter than this are left out of the weights file (they count DEFAULT_S). */
const MIN_LISTED_S = 8;

const posix = (p) => relative(root, p).split(sep).join('/');

const walk = (p) =>
  statSync(p).isDirectory()
    ? readdirSync(p).flatMap((n) => walk(join(p, n)))
    : /\.test\.ts$/.test(p)
      ? [p]
      : [];

export const weightsFile = () => JSON.parse(readFileSync(WEIGHTS, 'utf8'));

/** The test files (repo-relative paths) of the given files and folders, sorted. */
export const testFiles = (paths) =>
  [...new Set(paths.flatMap((p) => walk(resolve(root, p))).map(posix))].sort();

/** `files` split into `count` shards by weight, longest first into the lightest shard; shard `index` (1-based). */
export const shard = (files, index, count, weights = weightsFile()) => {
  const w = (f) => weights[f] ?? DEFAULT_S;
  const sorted = [...files].sort((a, b) => w(b) - w(a) || (a < b ? -1 : 1));
  const shards = Array.from({ length: count }, () => ({ s: 0, files: [] }));
  for (const f of sorted) {
    const lightest = shards.reduce((a, b) => (b.s < a.s ? b : a));
    lightest.files.push(f);
    lightest.s += w(f);
  }
  return shards[index - 1].files.sort();
};

/** Weights (seconds per file) from a junit report: the sum of a file's test times plus the module loading. */
export const weightsFromJunit = (xml) => {
  const sum = {};
  for (const m of xml.matchAll(
    /<testcase [^>]*classname="([^"]+)"[^>]*time="([0-9.]+)"/g,
  ))
    sum[m[1]] = (sum[m[1]] ?? 0) + Number(m[2]);
  return Object.fromEntries(
    Object.entries(sum)
      .map(([f, s]) => [f, Math.round(s + OVERHEAD_S)])
      .filter(([, s]) => s >= MIN_LISTED_S)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
};

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [first, ...rest] = process.argv.slice(2);
  if (first === '--update') {
    const next = {
      ...weightsFile(),
      ...weightsFromJunit(readFileSync(rest[0], 'utf8')),
    };
    writeFileSync(
      WEIGHTS,
      JSON.stringify(
        Object.fromEntries(
          Object.entries(next).sort(([a], [b]) => (a < b ? -1 : 1)),
        ),
        null,
        2,
      ) + '\n',
    );
    console.log(`ci-shards: ${Object.keys(next).length} weights written`);
  } else {
    const m = /^(\d+)\/(\d+)$/.exec(first ?? '');
    if (!m || !rest.length || +m[1] < 1 || +m[1] > +m[2]) {
      console.error(
        'usage: node scripts/ci-shards.mjs <index>/<count> <file or folder>...',
      );
      process.exit(2);
    }
    console.log(shard(testFiles(rest), +m[1], +m[2]).join(' '));
  }
}
