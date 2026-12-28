/**
 * Retakes the Click Click Connect pictures: the portal cover (thumbnail.jpg + thumbnail-640.jpg) and the README screenshots.
 * The game is drawn with page elements, not one canvas, so the F9 capture of the other games does not apply. Every board
 * is a fixed seed, so two runs draw the same cards.
 *
 *   npm run dev:noreload                          (dev server on http://localhost:3000)
 *   node scripts/click-click-connect/screenshots.mjs      [--base <url>]
 *
 * Headless Chromium; `PLAYWRIGHT_MODULE` / `CHROMIUM_PATH` as in scripts/asphalt/bake.mjs.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const game = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../src/games/click-click-connect',
);
const args = process.argv.slice(2);
const base = (
  args[args.indexOf('--base') + 1 || args.length] ?? 'http://localhost:3000'
).replace(/\/$/, '');

const playwright = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const chromium = playwright.chromium ?? playwright.default.chromium;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.error(e.message));

async function open(query) {
  await page.goto(`${base}/games/click-click-connect/?mute=1${query}`);
  await page.waitForFunction('window.__connect');
}

/** Removes some pairs, then takes one more with a two-turn line and stops the moment with the line showing. */
async function joinMidGame(pairs) {
  await page.evaluate((n) => {
    for (let i = 0; i < n; i++) {
      window.__connect.match.step(i % 4 === 0 ? 8 : 4); // a believable clock and streak
      window.__connect.playPairs(1);
    }
  }, pairs);
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    const connect = window.__connect;
    const [a, b] =
      connect.findPair(2) ?? connect.findPair(1) ?? connect.findPair();
    connect.game.tap(a);
    connect.game.tap(b);
    for (const anim of document.getAnimations()) {
      if (anim.playState === 'finished') continue; // the pairs taken before stay gone
      anim.pause();
      anim.currentTime = 80;
    }
  });
}

const shot = (file, quality = 88) =>
  page.screenshot({ path: path.join(game, file), type: 'jpeg', quality });

mkdirSync(path.join(game, 'screenshots'), { recursive: true });
await open('');
await shot('screenshots/ui-welcome.jpg');
await open('&level=easy&seed=12');
await joinMidGame(9);
await shot('screenshots/easy.jpg');
await open('&level=hard&seed=4&cards=cars');
await joinMidGame(20);
await shot('screenshots/hard.jpg');

// the pause and result cards, the latter with a list to rank in
await open('&level=easy&seed=12');
await page.evaluate(() => {
  const row = (score, time, day) => ({
    score,
    time,
    date: new Date(2026, 11, day).getTime(),
  });
  localStorage.setItem(
    'connect.scores.animals.easy',
    JSON.stringify([row(5040, 262, 20), row(4620, 305, 18)]),
  );
  window.__connect.game.seed = null; // ranked
});
await page.evaluate(() => {
  window.__connect.match.step(49);
  window.__connect.playPairs(10);
});
await page.evaluate('__connect.game.pause()');
await shot('screenshots/ui-pause.jpg');
await page.evaluate('__connect.game.resume()');
for (let i = 0; i < 40; i++)
  await page.evaluate((k) => {
    const { game, match, playPairs } = window.__connect;
    if (!match || match.phase === 'won') return;
    match.step(k % 3 ? 5 : 8);
    if (!game.busy) playPairs(1);
  }, i);
await page.waitForSelector('.ccc-scores');
await shot('screenshots/ui-results.jpg');
await page.evaluate('localStorage.clear()');

// the cover: the board alone
await open('&level=easy&seed=12');
await page.addStyleTag({ content: '.ccc-hud { display: none !important; }' });
await joinMidGame(9);
await shot('thumbnail.jpg', 82);
const small = await page.evaluate(
  async (data) => {
    const img = new Image();
    img.src = data;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    canvas.getContext('2d').drawImage(img, 0, 0, 640, 360);
    return canvas.toDataURL('image/jpeg', 0.85);
  },
  `data:image/jpeg;base64,${(await page.screenshot({ type: 'jpeg', quality: 95 })).toString('base64')}`,
);
writeFileSync(
  path.join(game, 'thumbnail-640.jpg'),
  Buffer.from(small.split(',')[1], 'base64'),
);
await browser.close();
console.log('wrote the cover and 5 screenshots');
