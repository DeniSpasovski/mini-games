/**
 * Bakes the stages' scapes (game/stage-scape.ts: what stands round the car on the car select) from the running game: loads a
 * stage in the picture browser (browser.mjs) and takes the land round its spot, lit by the sky and by each hour's sun.
 * Raw pictures go to `--raw` (/tmp/scapes), scripts/rally/scape-pack.py makes the shipped files of them. WebGPU, 5-15 min a run;
 * the dev server must run (`npm run dev:noreload`), and be started again to see files that are new.
 *
 *     node scripts/rally/scapes.mjs --stage vodno                       # summer: sky, and the sun of every time of day
 *     node scripts/rally/scapes.mjs --stage vodno --season autumn --sky # another season: its sky pass is enough
 *     [--along 320]  metres along the stage (default: a car's wait before the start line)
 *     [--scale 0.75] [--ground 1024] [--hours 8,12] [--fresh] [--base http://localhost:3000]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { openBrowser, stagePage, stageView } from './browser.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const base = opt('base', 'http://localhost:3000');
const stage = opt('stage', 'vodno');
const season = opt('season', 'summer');
const along = opt('along', 'start');
const asked = opt('hours', '');
const k = Number(opt('scale', '0.75'));
const only = args.includes('--sky') ? 'sky' : '';
const raw = opt('raw', '/tmp/scapes');
const S = {
  eye: 1.5,
  near: 14,
  slices: 8,
  width: Math.round(1080 * k),
  height: Math.round(1040 * k),
  low: -14,
  high: 26,
  ground: 16,
  groundSize: Number(opt('ground', '1024')),
  samples: 1,
};
const dir = path.join(raw, `${stage}-${season}`);
mkdirSync(dir, { recursive: true });
const t0 = Date.now();
const say = (s) =>
  console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(5)} s  ${s}`);
const save = (name, b64) =>
  b64 && writeFileSync(path.join(dir, name), Buffer.from(b64, 'base64'));

const browser = await openBrowser();
const q = new URLSearchParams({
  mute: '1',
  quality: opt('quality', 'high'),
  renderer: 'webgpu',
  stage,
  season,
  tod: '12',
  spawn: 'start',
});
const { page, errors } = await stagePage(browser, `${base}/games/rally/?${q}`, {
  key: `scape-${stage}-${season}`,
  width: 320,
  height: 180,
  fresh: args.includes('--fresh'),
});
say('loaded');
// (default: the car waits a car's length before the start line, the arch in sight)
const spawn =
  along === 'start'
    ? (await page.evaluate(() => window.__rally.world.stage.start)) - 17
    : Number(along);
await page.evaluate(stageView, {
  spawn: String(spawn),
  cam: { at: [0, 3, 0], look: [0, 3, 10] },
});
const spot = await page.evaluate(async (along) => {
  window.__bake ??= await window.__scape();
  const s = window.__rally.world.roadSpawn(along);
  return { at: [s.position.x, s.position.z], heading: s.heading };
}, spawn);
const hours = asked
  ? asked.split(',').map(Number)
  : await page.evaluate((s) => window.__bake.dayHours(s), stage);
say(`at ${spot.at.map((v) => v.toFixed(1))}`);
const full = { ...S, at: spot.at };
// (the sun's share ships at half the strip's size)
const half = {
  ...full,
  width: Math.round(S.width / 2),
  height: Math.round(S.height / 2),
  groundSize: S.groundSize / 2,
};
const meta = {
  stage,
  season,
  along: spawn,
  heading: spot.heading,
  shot: full,
  sunShot: half,
  slices: [],
  lights: {},
};
meta.heights = await page.evaluate((s) => window.__bake.heights(s, 65), full);
console.log((await page.evaluate(() => window.__bake.names())).join(' | '));

const passes = [['sky', 12], ...hours.map((h) => [`sun${h}`, h])];
for (const [name, hour] of passes) {
  if (only && name !== only) continue;
  const sky = name === 'sky';
  const shot = sky ? full : half;
  meta.lights[name] = await page.evaluate(
    ([h, sky, season]) => window.__bake.setLight(h, sky, season),
    [hour, sky, season],
  );
  for (let i = 0; i < S.slices; i++) {
    const r = await page.evaluate(
      ([s, i, d]) => window.__bake.slice(s, i, d),
      [shot, i, sky],
    );
    save(`${name}-${i}.f16`, r.px);
    save(`depth-${i}.f32`, r.z);
    meta.slices[i] = { yaw: r.yaw, tan: r.tan };
    say(`${name} ${i}`);
  }
  save(
    `${name}-ground.f16`,
    await page.evaluate((s) => window.__bake.ground(s), shot),
  );
  say(`${name} ground`);
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
}
if (errors.length) console.log('errors', errors.slice(0, 8));
await browser.close();
say('done');
process.exit(0);
