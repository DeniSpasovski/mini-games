/**
 * A street tour of a stretch: a picture to each side of the road every few metres, put together on sheets, and what each
 * view draws by kind of thing.
 *
 *   npm run dev:noreload
 *   node scripts/rally/tour.mjs --stage petralica --from 0 --to 400 [--every 40] [--side left|right]
 *   node scripts/rally/tour.mjs --stage petralica --along 130,170     only these spots
 *
 * Options: `--base <url>` (default http://localhost:3000), `--out <dir>` (default `.verify/tour`), `--size 768x432`,
 * `--season`, `--quality`, `--renderer`, `--draft` (WebGL: quicker, grass and shade differ), `--fresh`. Writes `<out>/sheet-<n>.jpg` (+ `.pins.json`: `map.mjs pin` names what
 * is under a pin on a sheet) and `<out>/cost.md`. Pictures come from screenshots.mjs; a stage loads once (browser.mjs).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from './browser.mjs';
import { writeSheet } from './sheet.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const passed = (names) =>
  names.flatMap((k) => (opt(k) ? [`--${k}`, opt(k)] : []));
const stage = opt('stage');
if (!stage) {
  console.error('--stage <stage id> is needed (see the header)');
  process.exit(2);
}
const out = path.resolve(opt('out', '.verify/tour'));
mkdirSync(out, { recursive: true });
const run = (script, extra, options) => {
  const r = spawnSync(
    process.execPath,
    [path.join(here, script), ...extra],
    options,
  );
  if (r.status !== 0) {
    process.stderr.write(r.stderr ?? '');
    process.exit(2);
  }
  return r.stdout;
};

const planned = run(
  'map.mjs',
  [
    'views',
    '--stage',
    stage,
    ...passed(['from', 'to', 'every', 'side', 'along', 'season']),
  ],
  { encoding: 'utf8', maxBuffer: 1 << 26 },
);
// (the tool's own build may log before the answer)
const { views, groups } = JSON.parse(
  planned.split('\n').find((l) => l.startsWith('{"views"')),
);
const manifest = path.join(out, 'views.json');
writeFileSync(
  manifest,
  JSON.stringify(
    views.map((v) => ({
      id: v.id,
      file: `${v.id}.jpg`,
      stage,
      spawn: '0',
      cam: v.cam,
      ...(opt('season') ? { season: opt('season') } : {}),
    })),
  ),
);
const report = path.join(out, 'run.json');
run(
  'screenshots.mjs',
  [
    ...['--manifest', manifest, '--out', out, '--report', report, '--probe'],
    ...['--base', opt('base', 'http://localhost:3000')],
    ...['--size', opt('size', '768x432')],
    ...passed(['quality', 'renderer']),
    ...args.filter((a) => a === '--fresh' || a === '--draft'),
  ],
  { stdio: 'inherit' },
);

// The sheets: left | right of a spot on a row, five rows each.
const rows = [];
for (const v of views) {
  const cell = {
    file: path.join(out, `${v.id}.jpg`),
    label: `${Math.round(v.along)} m, ${v.side}`,
  };
  const last = rows.at(-1);
  if (last?.along === v.along) last.cells.push(cell);
  else rows.push({ along: v.along, cells: [cell] });
}
const browser = await (
  await chromium()
).launch({ executablePath: process.env.CHROMIUM_PATH });
for (let i = 0; i < rows.length; i += 5) {
  const file = path.join(out, `sheet-${i / 5 + 1}.jpg`);
  await writeSheet(
    browser,
    file,
    rows.slice(i, i + 5).map((r) => r.cells),
  );
  console.log(path.relative(process.cwd(), file));
}
await browser.close();

// What each view draws: scatter by kind of thing, the rest by part of the scene.
const columns = {
  fence: 'fences',
  crop: 'crops',
  bush: 'bushes and grass',
  vehicle: 'vehicles',
  person: 'people',
  prop: 'props',
  building: 'huts',
};
const k = (n) => `${Math.round(n / 1000)}k`;
const results = JSON.parse(readFileSync(report, 'utf8'));
// The heaviest models of the stretch, each at the view where it weighs most.
const heavy = new Map();
const table = [
  `| view | calls | triangles | road + hand-built | ${Object.values(columns).join(' | ')} |`,
  `|${' --- |'.repeat(4 + Object.keys(columns).length)}`,
];
for (const v of views) {
  const r = results.find((x) => x.id === v.id);
  if (!r?.probe) continue;
  const by = new Map();
  for (const a of r.probe.assets) {
    const name = a.name.replace(/(#all)? lod\d.*$/, '');
    const h = heavy.get(name) ?? { draws: 0, triangles: 0, along: v.along };
    if (a.triangles > h.triangles)
      Object.assign(h, { triangles: a.triangles, along: v.along });
    h.draws = Math.max(h.draws, a.draws);
    if (name) heavy.set(name, h);
    // (the rest: tree crowns, the far shadow's stand-ins)
    const g = groups[name];
    if (!g) continue;
    const e = by.get(g) ?? { draws: 0, triangles: 0 };
    e.draws += a.draws;
    e.triangles += a.triangles;
    by.set(g, e);
  }
  const cell = (e) => (e ? `${e.draws ?? e.meshes} / ${k(e.triangles)}` : '-');
  table.push(
    `| ${Math.round(v.along)} m ${v.side} | ${r.calls} | ${k(r.triangles)} | ${cell(r.probe.groups.road)} | ${Object.keys(
      columns,
    )
      .map((c) => cell(by.get(c)))
      .join(' | ')} |`,
  );
}
const cost = `Draw calls / triangles a view. "calls" and "triangles" are the whole frame (shadows included); the kinds are what is\ndrawn there without shadows (props, cars and people a little outside the view too).\n\n${table.join('\n')}\n\nHeaviest models (one detail level of it, where it weighs most):\n\n${[
  ...heavy,
]
  .sort((a, b) => b[1].triangles - a[1].triangles)
  .slice(0, 12)
  .map(
    ([name, h]) =>
      `- ${name}: ${k(h.triangles)} triangles at ${Math.round(h.along)} m, at most ${h.draws} calls`,
  )
  .join('\n')}\n`;
writeFileSync(path.join(out, 'cost.md'), cost);
console.log(`\n${cost}`);
