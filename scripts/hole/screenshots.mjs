/**
 * Retakes the Hole Island pictures listed in `scripts/hole/screenshots.json` (README, menu cards, portal cover), so
 * they show the same places after the look changes. Every entry names the map and where the hole stands; the island /
 * store is always seed 1, nothing is played and the frame loop is stopped, so two runs draw the same picture.
 *
 *   npm run dev:noreload                                  (dev server on http://localhost:3000)
 *   node scripts/hole/screenshots.mjs                     all pictures
 *   node scripts/hole/screenshots.mjs --only city-early,ui-hud   some (ids from the json)
 *   node scripts/hole/screenshots.mjs --list              ids
 *
 * Options: `--base <url>` (dev server), `--out <dir>` (write the pictures there instead of over the repo's files).
 * Headless Chromium with the software GPU; `PLAYWRIGHT_MODULE` / `CHROMIUM_PATH` as in scripts/asphalt/bake.mjs.
 *
 * Entry fields:
 *   map, x, z, level   the map and the hole (its size sets the camera distance)
 *   zoom, yaw          camera distance factor, camera turn around the hole (degrees); default 1 and 0
 *   size               picture size, default [1280, 720] (rendered at 1280x720 and scaled)
 *   hud                {score, pct, time}: keep the in-game HUD, with these numbers (time = seconds left)
 *   banner             true: hold the level-up banner on screen
 *   results            {score, level, eaten, pct}: the results screen over the posed view
 *   screen             `welcome` | `maps` | `time`: a menu screen, with the menu camera at `angle` (radians)
 *   thumbnail          true: writes thumbnail.jpg + thumbnail-640.jpg
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const base = opt('base', 'http://localhost:3000').replace(/\/$/, '');
const outDir = opt('out');
const only = opt('only')?.split(',');
const entries = JSON.parse(
  readFileSync(path.join(root, 'scripts/hole/screenshots.json'), 'utf8'),
).filter((e) => !only || only.includes(e.id));
if (args.includes('--list')) {
  for (const e of entries) console.log(e.id);
  process.exit(0);
}

const playwright = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const chromium = playwright.chromium ?? playwright.default.chromium;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--mute-audio',
  ],
});

/** A saved top 10 behind the results screen. */
const SCORES = [
  [9120, 19, 2290, 0.97],
  [6004, 15, 1506, 0.8],
  [2911, 11, 800, 0.5],
];

// tagged as today's scoring, or the game would list them under "older versions"
const scoringVersion = readFileSync(
  path.join(root, 'src/games/hole/game/scores.ts'),
  'utf8',
).match(/MAP_SCORING_VERSIONS[^{]*\{\s*city: (\d+)/)[1];

async function open(entry) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(300000);
  page.on('pageerror', (e) => console.error(entry.id, e.message));
  await page.addInitScript(
    ([scores, version]) => {
      // no frame loop: nothing moves until the script draws
      window.requestAnimationFrame = () => 0;
      localStorage.setItem('hole.scores.version', version);
      localStorage.setItem(
        'hole.scores.city.medium',
        JSON.stringify(
          scores.map(([score, level, eaten, pct], i) => ({
            score,
            level,
            eaten,
            pct,
            color: 'blue',
            date: Date.UTC(2026, 0, 1 + i),
            ver: Number(version),
          })),
        ),
      );
    },
    [entry.results ? SCORES : [], scoringVersion],
  );
  const query = new URLSearchParams({
    mute: '1',
    quality: 'high',
    seed: '1',
    map: entry.map ?? 'city',
  });
  if (!entry.screen) {
    query.set('difficulty', 'medium');
    query.set('x', String(entry.x));
    query.set('z', String(entry.z));
  }
  await page.goto(`${base}/games/hole/?${query}`, { timeout: 300000 });
  await page.waitForFunction(() => window.__hole?.sim);
  // a shot taken half way through a fade is never the same twice
  await page.addStyleTag({
    content:
      '* { transition: none !important; } .hg-badge.bump { animation: none !important; }',
  });
  return page;
}

/** Stand the hole on its spot, aim the camera and draw one frame. */
function pose(entry) {
  const { game, sim } = window.__hole;
  game.state = 'paused';
  game.hud.count(null);
  game.hud.show(Boolean(entry.hud));
  sim.hole.x = entry.x;
  sim.hole.z = entry.z;
  sim.setLevel(entry.level);
  sim.hole.diameter = sim.targetDiameter;
  sim.drainEvents();
  if (entry.hud) {
    sim.score = entry.hud.score;
    sim.pointsEaten = entry.hud.pct * sim.world.totalPoints;
    sim.time = sim.limit - entry.hud.time;
    game.hudUpdate();
  }
  game.prev = { x: entry.x, z: entry.z, d: sim.hole.diameter };
  game.syncHole(1);
  game.rig.tuning.distanceScale = entry.zoom ?? 1;
  game.rig.snap();
  game.updateRig(0);
  if (entry.yaw) {
    const { camera, target } = game.rig;
    const a = (entry.yaw * Math.PI) / 180;
    const dx = camera.position.x - target.x;
    const dz = camera.position.z - target.z;
    camera.position.x = target.x + dx * Math.cos(a) + dz * Math.sin(a);
    camera.position.z = target.z - dx * Math.sin(a) + dz * Math.cos(a);
    camera.lookAt(target);
  }
  game.fadeBuildings();
  for (let i = 0; i < 3; i++) game.tick(0, false);
  game.tick(0, true);
  if (entry.banner) {
    // it lives 1.3 s: hold it half way
    const css = document.createElement('style');
    css.textContent =
      '.hg-banner { animation-delay: -0.5s !important; animation-play-state: paused !important; }';
    document.head.append(css);
    game.hud.banner(`LEVEL ${entry.level}`);
  }
}

async function menuScreen(page, entry) {
  await page.evaluate((angle) => {
    const { game } = window.__hole;
    game.menuAngle = angle;
    game.tick(0, true);
  }, entry.angle);
  if (entry.screen === 'welcome') return;
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  if (entry.screen === 'time') {
    // picking a map rolls a random island: keep it #1
    await page.evaluate(() => (Math.random = () => 0));
    await page.getByRole('button', { name: /City Island/ }).click();
  }
}

/** A JPEG data URL scaled to w x h (null = the game canvas). */
function scaled([url, w, h]) {
  const draw = (src) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.88);
  };
  if (!url) return draw(window.__hole.game.captureCanvas());
  const img = new Image();
  img.src = url;
  return img.decode().then(() => draw(img));
}

function write(file, data) {
  const out = outDir
    ? path.join(outDir, path.basename(file))
    : path.join(root, 'src/games/hole', file);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, data);
  console.log(path.relative(root, out));
}

for (const entry of entries) {
  const page = await open(entry);
  if (entry.screen) await menuScreen(page, entry);
  else await page.evaluate(pose, entry);
  if (entry.results)
    await page.evaluate(({ score, level, eaten, pct }) => {
      const { game, sim } = window.__hole;
      sim.hole.level = level;
      sim.score = score;
      sim.itemsEaten = eaten;
      sim.pointsEaten = pct * sim.world.totalPoints;
      game.finishRun();
    }, entry.results);
  // let the menu cards and their pictures settle
  await page.waitForTimeout(entry.screen || entry.results ? 4000 : 500);
  const dom = entry.screen || entry.hud || entry.results;
  const shot = dom
    ? await page.screenshot({ type: 'jpeg', quality: 90, timeout: 300000 })
    : null;
  const take = async (w, h) => {
    if (shot && w === 1280) return shot;
    const url = shot && `data:image/jpeg;base64,${shot.toString('base64')}`;
    const data = await page.evaluate(scaled, [url, w, h]);
    return Buffer.from(data.split(',')[1], 'base64');
  };
  if (entry.thumbnail) {
    write('thumbnail.jpg', await take(1280, 720));
    write('thumbnail-640.jpg', await take(640, 360));
  } else {
    write(
      `screenshots/${entry.id}.jpg`,
      await take(...(entry.size ?? [1280, 720])),
    );
  }
  await page.context().close();
}
await browser.close();
