// `npm run check`: the type check (src, tests, integration-tests), lint and Prettier check side by side, a line each and the
// full output of what failed.
//   npm run check                -> everything
//   npm run check -- types lint  -> some parts: types | lint | format
// The type check and Prettier keep a cache in node_modules/.cache, so a repeat run only looks at what changed.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const tsc = (name, project) => [
  'types',
  `types: ${name}`,
  `tsc --noEmit -p ${project} --incremental --tsBuildInfoFile node_modules/.cache/tsc/${name}.tsbuildinfo`,
];
const parts = [
  tsc('src', 'tsconfig.json'),
  tsc('tests', 'tests/tsconfig.json'),
  tsc('integration', 'integration-tests/tsconfig.json'),
  ['lint', 'lint', 'npm run --silent lint'],
  ['format', 'format', 'npm run --silent format:check'],
];

const only = process.argv.slice(2);
const unknown = only.filter((o) => !parts.some(([part]) => part === o));
if (unknown.length) {
  console.error(`check: no part "${unknown}" (types | lint | format)`);
  process.exit(1);
}
const picked = parts.filter(([part]) => !only.length || only.includes(part));
const results = await Promise.all(
  picked.map(
    ([, label, command]) =>
      new Promise((done) => {
        const start = Date.now();
        let out = '';
        // (`npm run` puts node_modules/.bin on the PATH)
        const run = spawn(command, { cwd: root, shell: true });
        run.stdout.on('data', (d) => (out += d));
        run.stderr.on('data', (d) => (out += d));
        run.on('close', (code) => {
          const s = ((Date.now() - start) / 1000).toFixed(0);
          console.log(`${code === 0 ? 'ok    ' : 'FAILED'} ${label} (${s} s)`);
          if (code !== 0) console.log(out);
          done(code === 0);
        });
      }),
  ),
);
process.exit(results.every(Boolean) ? 0 : 1);
