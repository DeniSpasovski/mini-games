/**
 * Evidence for a visual rally change: loads named spots (a stage, car, season, hour, road position and camera, see
 * `scripts/rally/verify-spots.json` and the pictures of `scripts/rally/screenshots.json`), takes the same view on the
 * running dev server and, with `--vs`, on a second one (main), then prints what a reviewer needs and writes it to `--out`:
 * the console errors, the cost of one frame (draw calls, triangles) and a before | after sheet per spot.
 *
 *   npm run dev:noreload                                          (the change, http://localhost:3000)
 *   node scripts/rally/verify.mjs --list                          the spots and the feature each one shows
 *   node scripts/rally/verify.mjs --spot jackie-start-gate      one spot, no comparison
 *   node scripts/rally/verify.mjs --spot jackie-start-gate --vs http://localhost:3001
 *                                                                 against another build (a checkout of main on port 3001)
 *
 * Options: `--base <url>` (default http://localhost:3000), `--out <dir>` (default `.verify/`, git-ignored), `--settle <s>`
 * (default 20; a README picture uses 60), `--quality high|medium|low`, `--renderer webgl|webgpu` (default `webgl`:
 * WebGPU is many times slower on the software GPU). Exit code 1 when the changed side logged a console
 * error. Output: `<out>/after/<spot>.jpg`, `<out>/before/<spot>.jpg`, `<out>/compare-<spot>.jpg`, `<out>/summary.md`.
 * The pictures and the sheet are for the PR thread, not for the repo. Pictures come from `scripts/rally/screenshots.mjs`
 * (headless Chromium, software GPU: a stage loads in minutes; PLAYWRIGHT_MODULE / CHROMIUM_PATH as there).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const read = (f) => JSON.parse(readFileSync(path.join(here, f), 'utf8'));
// The README pictures are spots too; verify-spots.json adds the feature spots (it wins on a repeated id).
const spots = new Map();
for (const e of [...read('screenshots.json'), ...read('verify-spots.json')])
  if ((e.kind ?? 'play') === 'play') spots.set(e.id, e);

if (args.includes('--list') || !opt('spot')) {
  for (const e of spots.values())
    console.log(
      `${e.id.padEnd(28)} ${e.stage} ${e.car ?? 'skoda_rally'} ${e.season ?? ''} ${e.tod ?? ''}h @${e.spawn}  ${e.note ?? ''}`,
    );
  process.exit(args.includes('--list') ? 0 : 2);
}
const ids = opt('spot').split(',');
const unknown = ids.filter((id) => !spots.has(id));
if (unknown.length) {
  console.error(`unknown spot: ${unknown.join(', ')} (--list shows them)`);
  process.exit(2);
}
const base = opt('base', 'http://localhost:3000');
const vs = opt('vs');
const outDir = path.resolve(opt('out', '.verify'));
const settle = opt('settle', '20');
const quality = opt('quality', 'high');
mkdirSync(outDir, { recursive: true });
// One manifest of just these spots; `file` = the picture's name under --out.
const manifest = path.join(outDir, 'spots.json');
writeFileSync(
  manifest,
  JSON.stringify(
    ids.map((id) => ({ ...spots.get(id), file: `${id}.jpg` })),
    null,
    2,
  ),
);

function take(side, url) {
  const dir = path.join(outDir, side);
  mkdirSync(dir, { recursive: true });
  const report = path.join(outDir, `${side}.json`);
  console.log(`\n== ${side}: ${url}`);
  const r = spawnSync(
    process.execPath,
    [
      path.join(here, 'screenshots.mjs'),
      ...['--manifest', manifest, '--base', url, '--out', dir],
      ...['--settle', settle, '--quality', quality, '--report', report],
      ...['--renderer', opt('renderer', 'webgl')],
    ],
    { stdio: 'inherit' },
  );
  if (r.status !== 0) {
    console.error(`${side}: the screenshot run failed (exit ${r.status})`);
    process.exit(2);
  }
  return JSON.parse(readFileSync(report, 'utf8'));
}

const after = take('after', base);
const before = vs ? take('before', vs) : [];

if (vs) {
  const playwright = await import(
    process.env.PLAYWRIGHT_MODULE ?? 'playwright'
  );
  const chromium = playwright.chromium ?? playwright.default.chromium;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  const uri = (side, id) =>
    `data:image/jpeg;base64,${readFileSync(path.join(outDir, side, `${id}.jpg`)).toString('base64')}`;
  for (const id of ids) {
    const page = await browser.newPage({
      viewport: { width: 1536, height: 450 },
    });
    await page.setContent(
      `<body style="margin:0;background:#111;color:#eee;font:14px sans-serif;display:flex;gap:4px">${[
        'before',
        'after',
      ]
        .map(
          (s) =>
            `<figure style="margin:0;width:50%"><img src="${uri(s, id)}" style="width:100%;display:block"><figcaption style="padding:4px 8px">${s}: ${id}</figcaption></figure>`,
        )
        .join('')}</body>`,
    );
    await page.waitForLoadState('load');
    await page.screenshot({
      path: path.join(outDir, `compare-${id}.jpg`),
      type: 'jpeg',
      quality: 88,
      fullPage: true,
    });
    await page.close();
  }
  await browser.close();
}

const delta = (a, b) => {
  if (a == null || b == null) return b == null ? '-' : String(b);
  const d = b - a;
  return `${a} -> ${b} (${d >= 0 ? '+' : ''}${d})`;
};
const lines = [
  '| spot | console errors | draw calls | triangles |',
  '| --- | --- | --- | --- |',
];
let failed = false;
for (const id of ids) {
  const a = after.find((r) => r.id === id);
  const b = before.find((r) => r.id === id);
  if (a?.errors.length) failed = true;
  // At the stage start the crowd and scenery still stream in with load timing: the same build gave 774 and 893 draw
  // calls on two loads. Compare the picture there; compare the counts on road spots (a number of metres).
  const note =
    spots.get(id).spawn === 'start' ? ' (start: varies by load)' : '';
  lines.push(
    `| ${id} | ${a?.errors.length ?? '?'}${b ? ` (before ${b.errors.length})` : ''} | ${delta(b?.calls, a?.calls)}${note} | ${delta(b?.triangles, a?.triangles)}${note} |`,
  );
}
for (const r of after)
  for (const e of new Set(r.errors)) lines.push(`\nerror at ${r.id}: ${e}`);
writeFileSync(path.join(outDir, 'summary.md'), `${lines.join('\n')}\n`);
console.log(`\n${lines.join('\n')}\n\nevidence in ${outDir}`);
process.exit(failed ? 1 : 0);
