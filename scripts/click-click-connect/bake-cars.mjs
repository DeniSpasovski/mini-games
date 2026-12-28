/**
 * Renders the car cards: Gravel Rally's released cars in the liveries and team colours of `CARS` (game/cars.ts), from its car
 * viewer, cut out with a soft shadow under them -> src/games/click-click-connect/assets/cars/<id>.webp.
 *
 *   npm run dev:noreload                                   (dev server on http://localhost:3000)
 *   node scripts/click-click-connect/bake-cars.mjs [id ...] [--base <url>] [--out <dir>]
 *
 * Headless Chromium; `PLAYWRIGHT_MODULE` / `CHROMIUM_PATH` as in scripts/asphalt/bake.mjs.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const game = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../src/games/click-click-connect',
);
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? def : args.splice(i, 2)[1];
};
const base = opt('base', 'http://localhost:3000').replace(/\/$/, '');
const out = opt('out', path.join(game, 'assets/cars'));
/** Pictures are drawn at `DRAW` px and shrunk to `SIZE`. */
const DRAW = 1024;
const SIZE = 256;

/** The colours of Gravel Rally's service park teams. */
const teams = [
  ...readFileSync(
    path.join(game, '../rally/assets/builders/teams.ts'),
    'utf8',
  ).matchAll(/base: '(#\w+)',\s+accent: '(#\w+)',\s+accent2: '(#\w+)'/g),
].map(([, base, accent, accent2]) => ({ base, accent, accent2 }));

// `car('<rally car id>', <livery number>, ...)` and `team('<rally car id>', <team number>, ...)` rows of game/cars.ts
const cars = [
  ...readFileSync(path.join(game, 'game/cars.ts'), 'utf8').matchAll(
    /^ {2}(car|team)\('(\w+)', (\d+), '(\w+)',/gm,
  ),
]
  .map(([, kind, car, n, side]) => ({
    id: kind === 'team' ? `${car}-team-${n}` : `${car}-${n}`,
    car,
    // a team car is its first livery, repainted
    livery: kind === 'team' ? '0' : n,
    team: kind === 'team' ? teams[n] : null,
    side: side === 'left' ? 1 : -1,
  }))
  .filter((c) => !args.length || args.includes(c.id) || args.includes(c.car));
if (!cars.length) throw new Error('no such card in game/cars.ts');
mkdirSync(out, { recursive: true });

const playwright = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const chromium = playwright.chromium ?? playwright.default.chromium;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--mute-audio',
  ],
});

/** In the page: draws the car alone on black and on white, which gives its colour and how see-through each pixel is. */
async function cutOut({ size, side }) {
  const { shell, model } = window.__carViewer;
  await model.ready;
  const { scene, renderer, camera } = shell;
  scene.background = null;
  scene.fog = null;
  const inCar = (o) => {
    for (let p = o; p; p = p.parent) if (p === model.root) return true;
    return false;
  };
  const holds = new Set();
  for (let p = model.root; p; p = p.parent) holds.add(p);
  scene.traverse((o) => {
    if (!holds.has(o) && !inCar(o) && (o.isMesh || o.isPoints || o.isLine))
      o.visible = false;
  });

  // from the front quarter and well above: as near to square as a car gets
  const rad = Math.PI / 180;
  const [turn, up, far] = [side * 30 * rad, 34 * rad, 17];
  camera.aspect = 1;
  camera.fov = 18;
  camera.updateProjectionMatrix();
  camera.position.set(
    Math.sin(turn) * Math.cos(up) * far,
    0.6 + Math.sin(up) * far,
    Math.cos(turn) * Math.cos(up) * far,
  );
  camera.lookAt(0, 0.6, 0);
  camera.updateMatrixWorld();
  // the floor under the car, for its shadow
  model.root.updateWorldMatrix(true, true);
  const V = camera.position.constructor;
  const lo = new V(9, 9, 9);
  const hi = new V(-9, -9, -9);
  scene.traverseVisible((o) => {
    if (!o.isMesh || !inCar(o)) return;
    const at = o.geometry.attributes.position;
    const v = new V();
    for (let i = 0; i < at.count; i += 7) {
      v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld);
      if (Math.abs(v.x) > 1.3 || Math.abs(v.z) > 3) continue;
      lo.min(v);
      hi.max(v);
    }
  });

  const canvas = renderer.domElement;
  const w = canvas.width;
  const h = canvas.height;
  const read = (colour) => {
    renderer.setClearColor(colour, 1);
    renderer.render(scene, camera);
    const c = new OffscreenCanvas(w, h).getContext('2d');
    c.drawImage(canvas, 0, 0);
    return c.getImageData(0, 0, w, h);
  };
  const black = read(0x000000);
  const white = read(0xffffff);
  const px = black.data;
  for (let i = 0; i < px.length; i += 4) {
    const see =
      (white.data[i] -
        px[i] +
        white.data[i + 1] -
        px[i + 1] +
        white.data[i + 2] -
        px[i + 2]) /
      765;
    const a = Math.min(1, Math.max(0, 1 - see));
    for (let k = 0; k < 3; k++)
      px[i + k] = a > 0 ? Math.min(255, px[i + k] / a) : 0;
    px[i + 3] = Math.round(a * 255);
  }
  const car = new OffscreenCanvas(w, h);
  car.getContext('2d').putImageData(black, 0, 0);
  const full = new OffscreenCanvas(w, h);
  const f = full.getContext('2d');
  const floor = (grow) => {
    f.beginPath();
    for (const [x, z] of [
      [lo.x - grow, lo.z - grow],
      [hi.x + grow, lo.z - grow],
      [hi.x + grow, hi.z + grow],
      [lo.x - grow, hi.z + grow],
    ]) {
      const p = new V(x, 0, z).project(camera);
      f.lineTo(((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h);
    }
    f.fill();
  };
  f.fillStyle = 'rgba(20,24,40,0.4)';
  f.filter = 'blur(11px)';
  floor(0.02);
  f.fillStyle = 'rgba(20,24,40,0.6)';
  f.filter = 'blur(7px)';
  floor(-0.15);
  f.filter = 'none';
  f.drawImage(car, 0, 0);
  // crop to what shows
  const all = f.getImageData(0, 0, w, h).data;
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let i = 3; i < all.length; i += 4) {
    if (all[i] < 6) continue;
    const x = ((i - 3) / 4) % w;
    const y = Math.floor(i / 4 / w);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const url = async (c) => {
    const b = new Uint8Array(
      await (
        await c.convertToBlob({ type: 'image/webp', quality: 0.9 })
      ).arrayBuffer(),
    );
    let s = '';
    for (const v of b) s += String.fromCharCode(v);
    return btoa(s);
  };
  const c = new OffscreenCanvas(size, size);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.filter = 'saturate(1.2)'; // the paint tells small cars apart
  const k = (size - 4) / Math.max(x1 - x0, y1 - y0);
  g.drawImage(
    full,
    x0,
    y0,
    x1 - x0,
    y1 - y0,
    (size - (x1 - x0) * k) / 2,
    (size - (y1 - y0) * k) / 2,
    (x1 - x0) * k,
    (y1 - y0) * k,
  );
  return url(c);
}

/** In the page: paints the car in a team's colours, as Gravel Rally does for its service park (world/park-car-mesh.ts). */
function paintTeam(colours) {
  const { model } = window.__carViewer;
  const maps = new Set();
  model.root.traverse((o) => {
    if (o.material?.userData?.carPaint) maps.add(o.material.map);
  });
  if (!maps.size) throw new Error('no painted body');
  for (const map of maps) {
    const g = map.image.getContext('2d');
    g.reset();
    model.def.model.gltf.atlas.paint(g, { ...colours, design: 'team' });
    map.needsUpdate = true;
  }
}

/** One page per car: its liveries are picked in the viewer's own menu. */
for (const id of new Set(cars.map((c) => c.car))) {
  const page = await browser.newPage({ viewport: { width: 200, height: 200 } });
  page.on('pageerror', (e) => console.error(id, e.message));
  const query = new URLSearchParams({
    car: id,
    num: '0',
    crew: '0',
    clean: '1',
    mute: '1',
    quality: 'high',
    renderer: 'webgl',
  });
  await page.goto(`${base}/games/rally/car-viewer.html?${query}`);
  await page.waitForFunction('window.__carViewer?.model', null, {
    timeout: 300000,
  });
  await page.evaluate(async () => {
    await window.__carViewer.model.ready;
    // a few frames set up the light, then only the pictures are drawn
    await new Promise((r) => setTimeout(r, 1000));
    window.__carViewer.shell.paused = true;
  });
  await page.setViewportSize({ width: DRAW, height: DRAW });
  for (const c of cars.filter((x) => x.car === id)) {
    await page.evaluate((livery) => {
      const menu = [...document.querySelectorAll('select')].find((s) =>
        /^0 /.test(s.options[0]?.text ?? ''),
      );
      menu.value = livery;
      menu.dispatchEvent(new Event('change', { bubbles: true }));
    }, c.livery);
    if (c.team) {
      await page.evaluate(() => window.__carViewer.model.ready);
      await page.evaluate(paintTeam, c.team);
    }
    const data = await page.evaluate(cutOut, { size: SIZE, side: c.side });
    writeFileSync(path.join(out, `${c.id}.webp`), Buffer.from(data, 'base64'));
    console.log(c.id);
  }
  await page.close();
}
await browser.close();
