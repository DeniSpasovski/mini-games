/**
 * Bakes the road asphalt tiles (colour, normal, roughness as WebP) into src/games/rally/engine/asphalt/.
 *
 *   node scripts/asphalt/bake.mjs [id ...]        (default: every id, both sizes)
 *
 * The tiles are drawn by `gen.js` in headless Chromium (it needs a 2D canvas). Needs Playwright:
 * `PLAYWRIGHT_MODULE=<path to playwright/index.mjs>` if it is not importable as `playwright`,
 * `CHROMIUM_PATH=<chrome binary>` if Playwright's own browser is not installed. The output is committed (the game
 * and the build never run this); rerun it after changing gen.js or a preset, and keep `ROAD_SURFACE_LEN` in
 * engine/road-surface.ts equal to the presets' `len`.
 *
 * Files: <id>.<size>.{color,normal,rough}.webp. 1024 is the High tier, 512 is Medium and Low.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '../../src/games/rally/engine/asphalt');
const SIZES = [1024, 512];

const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE ?? 'playwright'
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');
/**
 * Scanned bases for presets with `photo`, kept out of git. Poly Haven (CC0, https://polyhaven.com/a/<id>):
 * sources/rally/textures/<id>/<id>_{diff,disp,rough}.png, the 2k maps saved as 8-bit PNG (disp and rough as grey).
 * ambientCG (CC0, https://ambientcg.com/view?id=<id>): its "1K-JPG" zip unpacked into sources/rally/textures/ambientcg/<id>/.
 */
const PHOTOS = ['asphalt_04', 'Asphalt023L'];
const photoDir = path.resolve(here, '../../sources/rally/textures');
const AMBIENT = { diff: 'Color', disp: 'Displacement', rough: 'Roughness' };
const photoFile = (id, map) =>
  /^[A-Z]/.test(id)
    ? path.join(photoDir, 'ambientcg', id, `${id}_1K-JPG_${AMBIENT[map]}.jpg`)
    : path.join(photoDir, id, `${id}_${map}.png`);
await page.addScriptTag({ path: path.join(here, 'gen.js') });
const ids =
  process.argv.length > 2
    ? process.argv.slice(2)
    : await page.evaluate(() => window.asphaltIds);
// (only the scans the asked tiles are drawn on)
const scans = await page.evaluate((l) => l.map(window.asphaltPhoto), ids);
await page.evaluate(() => (window.asphaltPhotos = {}));
for (const id of PHOTOS.filter((p) => scans.includes(p))) {
  const urls = {};
  for (const map of ['diff', 'disp', 'rough']) {
    const file = photoFile(id, map);
    if (!fs.existsSync(file)) throw new Error(`missing ${file} (see PHOTOS)`);
    const type = file.endsWith('.jpg') ? 'jpeg' : 'png';
    urls[map] =
      `data:image/${type};base64,${fs.readFileSync(file).toString('base64')}`;
  }
  await page.evaluate(
    async ([i, u]) => {
      const load = async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        return img;
      };
      window.asphaltPhotos[i] = {
        diff: await load(u.diff),
        disp: await load(u.disp),
        rough: await load(u.rough),
      };
    },
    [id, urls],
  );
}
for (const id of ids)
  for (const size of SIZES) {
    const t0 = Date.now();
    const tile = await page.evaluate(
      ([i, s]) => window.asphaltTile(i, s),
      [id, size],
    );
    for (const part of ['color', 'normal', 'rough']) {
      // (a map's own set, `<paving>/<id>`, is a folder of its own)
      const file = path.join(out, `${id}.${size}.${part}.webp`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(tile[part], 'base64'));
    }
    const kb = ['color', 'normal', 'rough']
      .map((p) =>
        Math.round(
          fs.statSync(path.join(out, `${id}.${size}.${p}.webp`)).size / 1024,
        ),
      )
      .join(' + ');
    console.log(`${id} ${size}: ${kb} KB (${Date.now() - t0} ms)`);
  }
await browser.close();
