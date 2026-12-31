/**
 * Pictures of a rally view while working and as evidence for a change: loads named spots (a stage, car, season, hour,
 * road position and camera, see `scripts/rally/verify-spots.json` and the pictures of `scripts/rally/screenshots.json`), takes the same view on the
 * running dev server and, with `--vs`, on a second one (main), then prints what a reviewer needs and writes it to `--out`:
 * the console errors, the cost of one frame (draw calls, triangles) and a before | after sheet per spot.
 *
 *   npm run dev:noreload                                          (the change, http://localhost:3000)
 *   node scripts/rally/verify.mjs --list                          the spots and the feature each one shows
 *   node scripts/rally/verify.mjs --spot jackie-start-gate      one spot, no comparison
 *   node scripts/rally/verify.mjs --spot jackie-start-gate --vs http://localhost:3001
 *                                                                 against another build (a checkout of main on port 3001)
 *   node scripts/rally/verify.mjs --view "stage=vodno&spawn=1100&at=3,1.6,-7&look=0,0.5,4"
 *                                                                 any view, no spot needed; repeat --view for more
 *
 * `--view` takes the query of a play link (or the whole link: stage, car, livery, season, tod, weather, spawn = `start` or
 * metres) and a camera, as `cam` in screenshots.mjs: `at` / `look` = right,up,forward of the car in metres, `atWorld` =
 * x,z,metres above the ground, `lookWorld` = x,z (+ `lookUp`), `fov`; none = the chase camera.
 *
 * The stage stays loaded in a browser of its own (browser.mjs): a first picture takes 1-4 minutes, the next ones on that
 * stage, car, season and hour under one. After an edit it loads again by itself. Main's pictures (`--vs`) are taken once and
 * kept in `--out`: `--fresh` once main, or another checkout served at `--base`, has moved.
 *
 * Options: `--base <url>` (default http://localhost:3000), `--out <dir>` (default `.verify/`, git-ignored),
 * `--quality high|medium|low`, `--renderer webgpu|webgl` (default webgpu, what players get), `--draft` (WebGL: about half
 * the wait after an edit, for where things stand; grass and shade differ, so not the picture to send), `--size 1536x864` (640x360 is
 * the quick look), `--fresh` (load again, main's pictures too). Exit code 1 when the changed side logged a console error.
 * Output: `<out>/after/<spot>.jpg`, `<out>/before/<spot>.jpg`, `<out>/compare-<spot>.jpg`, `<out>/summary.md`.
 * The pictures and the sheet are for the PR thread, not for the repo. Pictures come from `scripts/rally/screenshots.mjs`
 * (headless Chromium, software GPU; PLAYWRIGHT_MODULE / CHROMIUM_PATH as there).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from './browser.mjs';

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

/** A `--view` as a spot. */
const viewSpot = (link, i) => {
  const q = new URLSearchParams(link.replace(/^[^?]*\?/, ''));
  const numbers = (k) => q.get(k)?.split(',').map(Number);
  const cam = Object.fromEntries(
    ['at', 'look', 'atWorld', 'lookWorld', 'lookUp', 'fov']
      .filter((k) => q.has(k))
      .map((k) => [k, numbers(k)])
      .map(([k, v]) => [k, v.length === 1 ? v[0] : v]),
  );
  if (!q.get('stage')) {
    console.error(`--view needs a stage: ${link}`);
    process.exit(2);
  }
  return {
    id: `view-${i + 1}`,
    spawn: q.get('spawn') ?? (cam.atWorld ? '0' : 'start'),
    ...Object.fromEntries(
      ['stage', 'car', 'livery', 'season', 'tod', 'weather']
        .filter((k) => q.has(k))
        .map((k) => [k, q.get(k)]),
    ),
    ...(Object.keys(cam).length ? { cam } : {}),
  };
};
const views = args.filter((_, i) => args[i - 1] === '--view').map(viewSpot);
for (const v of views) spots.set(v.id, v);

if (args.includes('--list') || !(opt('spot') || views.length)) {
  for (const e of spots.values())
    console.log(
      `${e.id.padEnd(28)} ${e.stage} ${e.car ?? 'skoda_rally'} ${e.season ?? ''} ${e.tod ?? ''}h @${e.spawn}  ${e.note ?? ''}`,
    );
  process.exit(args.includes('--list') ? 0 : 2);
}
const ids = [...(opt('spot')?.split(',') ?? []), ...views.map((v) => v.id)];
const unknown = ids.filter((id) => !spots.has(id));
if (unknown.length) {
  console.error(`unknown spot: ${unknown.join(', ')} (--list shows them)`);
  process.exit(2);
}
const base = opt('base', 'http://localhost:3000');
const vs = opt('vs');
const outDir = path.resolve(opt('out', '.verify'));
/** Handed on to screenshots.mjs. */
const passed = ['quality', 'renderer', 'size'].flatMap((k) =>
  opt(k) ? [`--${k}`, opt(k)] : [],
);
if (args.includes('--draft')) passed.push('--draft');
const fresh = args.includes('--fresh');
mkdirSync(outDir, { recursive: true });
/** The spots of a run as screenshots.mjs takes them; `file` = the picture's name under --out. */
const entry = (id) => ({ ...spots.get(id), file: `${id}.jpg` });

/** Takes `some` spots from `url` into `<out>/<side>/`: their reports (errors, frame cost). */
function take(side, url, some) {
  if (!some.length) return [];
  const dir = path.join(outDir, side);
  mkdirSync(dir, { recursive: true });
  const report = path.join(outDir, `${side}-run.json`);
  const manifest = path.join(outDir, 'spots.json');
  writeFileSync(manifest, JSON.stringify(some.map(entry), null, 2));
  console.log(`\n== ${side}: ${url}`);
  const r = spawnSync(
    process.execPath,
    [
      path.join(here, 'screenshots.mjs'),
      ...['--manifest', manifest, '--base', url, '--out', dir],
      ...['--report', report, ...passed, ...(fresh ? ['--fresh'] : [])],
    ],
    { stdio: 'inherit' },
  );
  if (r.status !== 0) {
    console.error(`${side}: the screenshot run failed (exit ${r.status})`);
    process.exit(2);
  }
  return JSON.parse(readFileSync(report, 'utf8'));
}

/** Main's pictures do not change with an edit here: taken once per view and kept (`before.json`), until `--fresh`. */
function takeBefore() {
  const file = path.join(outDir, 'before.json');
  const kept = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const key = (id) => JSON.stringify([vs, passed, entry(id)]);
  const old = ids.filter(
    (id) =>
      !fresh &&
      kept[id]?.key === key(id) &&
      existsSync(path.join(outDir, 'before', `${id}.jpg`)),
  );
  if (old.length) console.log(`\n== before: kept ${old.join(', ')}`);
  for (const r of take(
    'before',
    vs,
    ids.filter((id) => !old.includes(id)),
  ))
    kept[r.id] = { key: key(r.id), report: r };
  writeFileSync(file, JSON.stringify(kept, null, 2));
  return ids.map((id) => kept[id].report);
}

// (main first: the changed stage is the one that stays loaded)
const before = vs ? takeBefore() : [];
const after = take('after', base, ids);

if (vs) {
  const browser = await (
    await chromium()
  ).launch({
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
