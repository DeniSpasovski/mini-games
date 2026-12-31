/**
 * A sheet of pictures side by side with a caption under each (tour.mjs, verify.mjs, map.mjs photo), written with its
 * `<sheet>.pins.json`: a pin on the sheet names what is there, as on a single picture.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const uri = (file) =>
  `data:image/${file.endsWith('.png') ? 'png' : 'jpeg'};base64,${readFileSync(file).toString('base64')}`;
const pinsOf = (file) =>
  existsSync(`${file}.pins.json`)
    ? JSON.parse(readFileSync(`${file}.pins.json`, 'utf8'))
    : null;
const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** `rows`: arrays of `{ file, label }`; `browser`: a Playwright one. */
export async function writeSheet(browser, out, rows, { width = 1536 } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 400 } });
  const cell = ({ file, label }) =>
    `<figure style="margin:0;flex:1;min-width:0"><img src="${uri(file)}" style="width:100%;display:block"><figcaption style="padding:3px 8px">${esc(label)}</figcaption></figure>`;
  await page.setContent(
    `<body style="margin:0;background:#111;color:#eee;font:14px sans-serif">${rows
      .map(
        (r) =>
          `<div style="display:flex;gap:4px">${r.map(cell).join('')}</div>`,
      )
      .join('')}</body>`,
  );
  await page.waitForLoadState('load');
  const size = await page.evaluate(() => ({
    w: document.body.scrollWidth,
    h: document.body.scrollHeight,
    at: [...document.images].map((i) => {
      const r = i.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height];
    }),
  }));
  await page.screenshot({
    path: out,
    type: 'jpeg',
    quality: 88,
    fullPage: true,
  });
  await page.close();
  const tiles = [];
  let stage;
  let season;
  rows.flat().forEach(({ file, label }, n) => {
    const pins = pinsOf(file);
    if (!pins) return;
    ({ stage, season } = pins);
    const [x, y, w, h] = size.at[n];
    tiles.push({
      ...pins.tiles[0],
      label,
      rect: [x / size.w, y / size.h, w / size.w, h / size.h],
    });
  });
  if (tiles.length)
    writeFileSync(`${out}.pins.json`, JSON.stringify({ stage, season, tiles }));
}
