/**
 * A real photo beside the game, seen from the same spot. A photo is kept once with where it was taken from; `show` takes
 * the game's view from there and puts the two side by side. A position within 9 m of the stage road is moved into the
 * road's lane (street pictures' recorded positions are often metres off); `add --no-snap` keeps it as given.
 *
 *   node scripts/rally/photo.mjs add <photo.jpg> --stage petralica --link "<maps street view address>"
 *   node scripts/rally/photo.mjs add <photo.jpg> --stage petralica --at 41.99,21.51 --heading 250 [--pitch 0] [--fov 60]
 *   node scripts/rally/photo.mjs add <photo.jpg> --stage petralica --along 130 [--side left|right]
 *   node scripts/rally/photo.mjs show --stage petralica [--from m] [--to m] [--name <photo>]   (npm run dev:noreload)
 *
 * The list and copies of the photos go in `sources/maps/<map>/` (git-ignored: reference pictures are never committed);
 * `--list <file>` keeps them elsewhere. `add` takes `--name` and `--height` (camera above the ground, 2.2 m). `show` takes
 * `--base`, `--out` (default `.verify/photo`), `--quality`, `--renderer`, `--draft`, `--season`, `--fresh`, and writes
 * `<out>/sheet-<n>.jpg` (+ `.pins.json`: `map.mjs pin` names what is under a pin on the game's half).
 */
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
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
const fail = (why) => {
  console.error(why);
  process.exit(2);
};
const [command, photo] = args;
const stage = opt('stage');
if (!['add', 'show'].includes(command) || !stage)
  fail('photo.mjs add <photo> | show, with --stage <id> (see the header)');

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
const kept = () => {
  const out = run(
    'map.mjs',
    [
      'photos',
      '--stage',
      stage,
      ...passed(
        command === 'show'
          ? ['list', 'from', 'to', 'name', 'season']
          : ['list'],
      ),
    ],
    { encoding: 'utf8', maxBuffer: 1 << 26 },
  );
  return JSON.parse(out.split('\n').find((l) => l.startsWith('{"map"')));
};

/** Where a maps street view address looks from: `@lat,lon,3a,75y,250h,90t` (the `a` number is the altitude: any). */
function fromLink(link) {
  const at = link.match(/@(-?[\d.]+),(-?[\d.]+),[\d.]+a((?:,-?[\d.]+[a-z])*)/);
  if (!at) fail('not a street view address (@lat,lon,..a,..y,..h,..t)');
  const part = (letter) => {
    const m = at[3].match(new RegExp(`,(-?[\\d.]+)${letter}(?![a-z])`));
    return m ? Number(m[1]) : undefined;
  };
  const tilt = part('t');
  return {
    lat: Number(at[1]),
    lon: Number(at[2]),
    heading: part('h') ?? 0,
    fov: part('y'),
    pitch: tilt === undefined ? 0 : tilt - 90,
  };
}

if (command === 'add') {
  if (!photo || !existsSync(photo)) fail(`no photo ${photo}`);
  const number = (k) => (opt(k) === undefined ? undefined : Number(opt(k)));
  const at = opt('at')?.split(',').map(Number);
  const from = opt('link')
    ? fromLink(opt('link'))
    : at
      ? { lat: at[0], lon: at[1], heading: number('heading') ?? 0 }
      : number('along') === undefined
        ? fail('where from? --link, --at lat,lon or --along m')
        : { along: number('along'), side: opt('side') };
  const { list } = kept();
  const name = opt('name', path.basename(photo).replace(/\.\w+$/, ''));
  const file = `photos/${name}${path.extname(photo).toLowerCase()}`;
  mkdirSync(path.join(path.dirname(list), 'photos'), { recursive: true });
  copyFileSync(photo, path.join(path.dirname(list), file));
  const all = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) : [];
  const extra = Object.fromEntries(
    ['pitch', 'fov', 'height']
      .filter((k) => opt(k) !== undefined)
      .map((k) => [k, number(k)]),
  );
  if (args.includes('--no-snap')) extra.snap = false;
  writeFileSync(
    list,
    JSON.stringify(
      [
        ...all.filter((p) => p.name !== name || p.stage !== stage),
        { name, file, stage, ...from, ...extra },
      ],
      null,
      2,
    ),
  );
  console.log(`kept ${name} in ${path.relative(process.cwd(), list)}`);
} else {
  const { views, list } = kept();
  if (!views.length) fail(`no photos of ${stage} there (${list})`);
  const out = path.resolve(opt('out', '.verify/photo'));
  mkdirSync(out, { recursive: true });
  /** Width and height of a JPEG or PNG. */
  const sizeOf = (file) => {
    const b = readFileSync(file);
    if (b.toString('ascii', 1, 4) === 'PNG')
      return [b.readUInt32BE(16), b.readUInt32BE(20)];
    for (let i = 2; i + 9 < b.length; i += 2 + b.readUInt16BE(i + 2))
      if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc3)
        return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    return fail(`not a JPEG or PNG: ${file}`);
  };
  // The game's picture takes the photo's shape: one run a shape.
  const runs = new Map();
  for (const v of views) {
    const [w, h] = sizeOf(v.file);
    const size = `768x${Math.round((768 * h) / w / 2) * 2}`;
    runs.set(size, [...(runs.get(size) ?? []), v]);
  }
  for (const [size, some] of runs) {
    const manifest = path.join(out, `views-${size}.json`);
    writeFileSync(
      manifest,
      JSON.stringify(
        some.map((v) => ({
          id: v.name,
          file: `${v.name}.jpg`,
          stage,
          spawn: '0',
          cam: v.cam,
          ...(opt('season') ? { season: opt('season') } : {}),
        })),
      ),
    );
    run(
      'screenshots.mjs',
      [
        ...['--manifest', manifest, '--out', out, '--size', size],
        ...['--base', opt('base', 'http://localhost:3000')],
        ...passed(['quality', 'renderer']),
        ...args.filter((a) => a === '--fresh' || a === '--draft'),
      ],
      { stdio: 'inherit' },
    );
  }
  const browser = await (
    await chromium()
  ).launch({ executablePath: process.env.CHROMIUM_PATH });
  for (let i = 0; i < views.length; i += 4) {
    const file = path.join(out, `sheet-${i / 4 + 1}.jpg`);
    await writeSheet(
      browser,
      file,
      views.slice(i, i + 4).map((v) => {
        const at =
          v.along === undefined
            ? v.name
            : `${Math.round(v.along)} m, ${v.name}`;
        return [
          { file: v.file, label: `photo: ${at}` },
          { file: path.join(out, `${v.name}.jpg`), label: `game: ${at}` },
        ];
      }),
    );
    console.log(path.relative(process.cwd(), file));
  }
  await browser.close();
}
