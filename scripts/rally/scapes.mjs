/**
 * Bakes the stages' scapes (game/stage-scape.ts: what stands round the car on the car select) from the running game: loads a
 * stage in the picture browser (browser.mjs) and takes the land round its spot, lit by the sky and by each hour's sun.
 * Raw pictures go to `--raw` (/tmp/scapes), scripts/rally/scape-pack.py makes the shipped files of them. WebGPU, 5-15 min a run;
 * the dev server must run (`npm run dev:noreload`), and be started again to see files that are new.
 *
 *     node scripts/rally/scapes.mjs --stage vodno                       # summer: sky, and the sun of every time of day
 *     node scripts/rally/scapes.mjs --stage vodno --season autumn --sky # another season: its sky pass is enough
 *     [--along 320]  metres along the stage (default: a car's wait before the start line)
 *     [--scale 0.75] [--hours 8,12] [--fresh] [--base http://localhost:3000]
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
const px = (deg) => Math.round(24 * deg * k);
const S = {
  eye: 1.5,
  slices: 8,
  width: Math.round(1080 * k),
  layers: {
    near: { near: 4, far: 20.2, low: -25, high: 26, height: px(53) },
    land: { near: 20, far: 40000, low: -14, high: 26, height: px(43) },
  },
  ground: 12,
  groundSize: 2048,
  tiles: 4,
  above: 14,
  lap: 1.12,
  detail: 1.5,
  detailSize: 512,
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
const halved = (l) => ({ ...l, height: Math.round(l.height / 2) });
const half = {
  ...full,
  width: Math.round(S.width / 2),
  layers: { near: halved(S.layers.near), land: halved(S.layers.land) },
  groundSize: S.groundSize / 2,
};
// (the road close up: beside the centre line, both sides)
const right = [Math.cos(spot.heading), -Math.sin(spot.heading)];
const close = [-2.1, -1.1, 1.1, 2.1].map((d) => [
  spot.at[0] + right[0] * d,
  spot.at[1] + right[1] * d,
]);
const meta = {
  stage,
  season,
  along: spawn,
  heading: spot.heading,
  shot: full,
  sunShot: half,
  lights: {},
};
const heights = (half, n) =>
  page.evaluate(([s, h, n]) => window.__bake.heights(s, h, n), [full, half, n]);
meta.heights = await heights(S.ground, 65);
// (how far off the ground lies in the strips)
meta.around = { half: 80, heights: await heights(80, 161) };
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
  const down = await page.evaluate(
    ([s, c]) => window.__bake.ground(s, c),
    [shot, close],
  );
  const n = S.tiles ** 2;
  down.forEach((p, i) =>
    save(i < n ? `${name}-ground-${i}.f16` : `${name}-close-${i - n}.f16`, p),
  );
  say(`${name} ground`);
  for (let i = 0; i < S.slices; i += 2) {
    const got = await page.evaluate(
      ([s, i, d]) => window.__bake.slices(s, i, d),
      [shot, i, sky],
    );
    got.forEach(({ px, z }, j) => {
      const at = `${j % 2 ? 'land' : 'near'}-${i + (j >> 1)}`;
      save(`${name}-${at}.f16`, px);
      save(`depth-${at}.f32`, z);
    });
    say(`${name} ${i}`);
  }
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
}
if (errors.length) console.log('errors', errors.slice(0, 8));
await browser.close();
say('done');
process.exit(0);
