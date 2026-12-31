/**
 * The map tool: questions about a rally stage answered from the map's data in seconds, with no browser and no 3D picture.
 * It builds the World in node (as the tests do) and runs `src/games/rally/tools/map/cli.ts`; `--help` lists the commands.
 *
 *   node scripts/rally/map.mjs check --stage petralica --from 40 --to 735     badly placed things
 *   node scripts/rally/map.mjs near --stage vodno --along 1100                what stands round a spot, and what places it
 *   node scripts/rally/map.mjs plan --stage petralica --from 40 --to 300      top-down drawing (.verify/plan.png)
 *   node scripts/rally/map.mjs pin .verify/tour.jpg 64 95                     what is under a pin on a picture
 *
 * The code is bundled with the project's own Rsbuild into `.verify/map-tool/` (with source maps, so "what places it" is
 * a line of the source). A changed file is picked up by itself.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRsbuild } from '@rsbuild/core';
import { chromium } from './browser.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
// (one folder a run: two at once do not take each other's code away)
const out = path.join(root, '.verify/map-tool', String(process.pid));
process.on('exit', () => rmSync(out, { recursive: true, force: true }));
const rsbuild = await createRsbuild({
  cwd: root,
  config: {
    source: {
      entry: { cli: './src/games/rally/tools/map/cli.ts' },
      define: {
        __CAR_MODEL_FILES__: '[]',
        __MUSIC_FILES__: '[]',
        __TEST_BUILD__: 'true',
        __BUILD_ID__: JSON.stringify('map-tool'),
      },
    },
    output: {
      target: 'node',
      distPath: { root: out },
      // (baked .bin files are read back from disk: src/shared/data-bin.ts)
      assetPrefix: `${pathToFileURL(out).href}/`,
      sourceMap: { js: 'source-map' },
      minify: false,
    },
    logLevel: 'error',
  },
});
const { close } = await rsbuild.build();
await close();
const run = spawnSync(
  process.execPath,
  [
    '--enable-source-maps',
    '--max-old-space-size=8192',
    path.join(out, 'cli.js'),
    ...process.argv.slice(2),
  ],
  {
    stdio: 'inherit',
    cwd: root,
    // (a path on the command line is the caller's)
    env: { ...process.env, MAP_TOOL_FROM: process.cwd() },
  },
);
// The plan is drawn as SVG; a PNG of it for the thread.
const args = process.argv.slice(2);
if (run.status === 0 && args[0] === 'plan') {
  const i = args.indexOf('--out');
  const png =
    i < 0 ? path.join(root, '.verify/plan.png') : path.resolve(args[i + 1]);
  const svg = png.replace(/\.\w+$/, '.svg');
  if (existsSync(svg) && png !== svg) {
    const [, width, height] = readFileSync(svg, 'utf8').match(
      /width="(\d+)" height="(\d+)"/,
    );
    const browser = await (
      await chromium()
    ).launch({ executablePath: process.env.CHROMIUM_PATH });
    const page = await browser.newPage({
      viewport: { width: Number(width), height: Number(height) },
    });
    await page.goto(pathToFileURL(svg).href);
    await page.screenshot({ path: png });
    await browser.close();
    console.log(path.relative(process.cwd(), png));
  }
}
process.exit(run.status ?? 1);
