/**
 * Close-ups of a car from all round in daylight, both sides (one is in the sun, one in shade): what a person finds when they
 * walk round it. Look at every picture in full size before sending one; what to look for is in the `rally-car-import`
 * skill, step 7.
 *
 *   npm run dev:noreload                                          (dev server on http://localhost:3000)
 *   node scripts/rally/car-closeups.mjs --car citroen_c4          sheets of four pictures
 *   node scripts/rally/car-closeups.mjs --car citroen_c4 --only tail,bonnet   the views with these words in their name
 *
 * Options: `--base <url>`, `--out <dir>` (default `.verify/closeups/<car>/`, git-ignored), `--query <a=b&c=d>` (more for the car
 * viewer's URL, e.g. `livery=1`). Output: `<view>.jpg` each and `sheet-<n>.jpg`. The cameras follow the car's own size. Headless
 * Chromium with the software GPU; PLAYWRIGHT_MODULE / CHROMIUM_PATH as in scripts/asphalt/bake.mjs.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { GPU_ARGS, readableCanvas } from './webgpu-canvas.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const car = opt('car');
if (!car) {
  console.error('--car <id> is missing');
  process.exit(2);
}
const base = opt('base', 'http://localhost:3000').replace(/\/$/, '');
const out = path.resolve(opt('out', `.verify/closeups/${car}`));
const only = opt('only')?.split(',');
const [W, H] = [960, 540];

/**
 * Where the camera stands and what it looks at: x in half widths (+ = the car's left), y in heights, z from the middle in
 * half lengths (+ = the nose); `fov` in degrees.
 */
const BOTH = {
  'lamp-wing': [[1.6, 0.85, 2.0], [0.66, 0.5, 0.82], 20],
  'wing-bonnet-gap': [[2.4, 0.95, 0.95], [0.8, 0.52, 0.42], 20],
  'front-arch-sill': [[2.9, 0.5, -0.1], [0.9, 0.3, 0.45], 20],
  'door-sill': [[3.6, 0.8, 0], [0.9, 0.4, -0.1], 24],
  'sill-low': [[4.6, 0.22, 0], [0.9, 0.14, -0.1], 20],
  'grille-end': [[-2.0, 0.42, 1.9], [0.48, 0.36, 0.86], 10],
  'rear-side-window': [[3.0, 1.05, 0.0], [0.3, 0.62, -0.5], 16],
  'rear-shoulder': [[2.6, 1.0, -1.45], [0.8, 0.5, -0.65], 20],
  'tail-lamp-side': [[4.2, 0.6, -0.8], [0.85, 0.48, -0.88], 11],
  'tail-lamp-behind': [[1.7, 0.75, -2.0], [0.6, 0.48, -0.95], 16],
};
const ONCE = {
  front: [[0, 0.55, 3.2], [0, 0.42, 0.9], 26],
  'front-low': [[0.9, 0.2, 2.3], [0.1, 0.25, 0.9], 28],
  bonnet: [[0.5, 1.5, 1.7], [0, 0.6, 0.55], 26],
  roof: [[1.2, 1.9, -1.7], [0, 0.95, -0.2], 28],
  rear: [[0, 0.6, -3.2], [0, 0.45, -0.9], 26],
  'rear-low': [[-0.9, 0.2, -2.3], [-0.1, 0.25, -0.9], 28],
};
const views = [
  ...Object.entries(BOTH).flatMap(([name, [from, to, fov]]) =>
    [1, -1].map((side) => ({
      name: `${name}-${side > 0 ? 'left' : 'right'}`,
      from: [from[0] * side, from[1], from[2]],
      to: [to[0] * side, to[1], to[2]],
      fov,
    })),
  ),
  ...Object.entries(ONCE).map(([name, [from, to, fov]]) => ({
    name,
    from,
    to,
    fov,
  })),
].filter((v) => !only || only.some((word) => v.name.includes(word)));

const module = process.env.PLAYWRIGHT_MODULE;
const playwright = module
  ? await import(module)
  : createRequire(import.meta.url)('playwright');
const chromium = playwright.chromium ?? playwright.default.chromium;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: GPU_ARGS,
});
mkdirSync(out, { recursive: true });

/** Pictures `list` one after the other on a page of its own. */
async function shoot(list) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) =>
    console.log('  pageerror', String(e).slice(0, 200)),
  );
  await page.addInitScript(readableCanvas);
  await page.goto(
    `${base}/games/rally/car-viewer.html?car=${car}&clean=1&mute=1&renderer=webgl&${opt('query', '')}`,
    { waitUntil: 'load', timeout: 120000 },
  );
  await page.waitForFunction(() => window.__carViewer?.model, null, {
    timeout: 120000,
  });
  const shown = await page.evaluate(async () => {
    const v = window.__carViewer;
    v.shell.paused = true; // (the software GPU would draw nonstop: frames are drawn here)
    v.shell.controls.enableDamping = false;
    await v.model.ready;
    await new Promise((r) => setTimeout(r, 2500)); // lamps and glow maps come after the model
    // The body's box in the car's own axes.
    const { root, body } = v.model;
    root.updateWorldMatrix(true, true);
    const home = v.shell.frame?.clone().invert();
    const p = root.position.clone();
    const lo = [Infinity, 0, Infinity];
    const hi = [0, 0, -Infinity];
    body.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      for (const c of [
        o.geometry.boundingBox.min,
        o.geometry.boundingBox.max,
      ]) {
        p.copy(c).applyMatrix4(o.matrixWorld);
        if (home) p.applyMatrix4(home);
        hi[0] = Math.max(hi[0], Math.abs(p.x));
        hi[1] = Math.max(hi[1], p.y);
        lo[2] = Math.min(lo[2], p.z);
        hi[2] = Math.max(hi[2], p.z);
      }
    });
    window.__box = {
      half: hi[0] * 0.92, // (the mirrors stand out)
      high: hi[1],
      mid: (lo[2] + hi[2]) / 2,
      long: (hi[2] - lo[2]) / 2,
    };
    return v.car;
  });
  if (shown !== car) throw new Error(`no such car: ${car}`);
  for (const view of list) {
    const url = await page.evaluate(async ({ from, to, fov }) => {
      const { shell } = window.__carViewer;
      const { camera, controls, frame } = shell;
      const { half, high, mid, long } = window.__box;
      const put = (v, [x, y, z]) => {
        v.set(x * half, y * high, mid + z * long);
        if (frame) v.applyMatrix4(frame);
      };
      put(camera.position, from);
      put(controls.target, to);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      controls.update();
      let picture;
      for (let n = 0; n < 2; n++) {
        shell.step(0.1);
        picture = await window.__frame(shell.renderer.domElement);
      }
      const c = document.createElement('canvas');
      c.width = picture.width;
      c.height = picture.height;
      c.getContext('2d').drawImage(picture, 0, 0);
      return c.toDataURL('image/jpeg', 0.9);
    }, view);
    view.jpg = Buffer.from(url.split(',')[1], 'base64');
    writeFileSync(path.join(out, `${view.name}.jpg`), view.jpg);
  }
  await page.close();
}

try {
  // two pages side by side
  const half = Math.ceil(views.length / 2);
  await Promise.all([shoot(views.slice(0, half)), shoot(views.slice(half))]);
  const page = await browser.newPage({
    viewport: { width: 2 * W, height: 2 * H },
  });
  for (let i = 0; i < views.length; i += 4) {
    await page.setContent(
      `<body style="margin:0;background:#111;display:grid;grid-template-columns:${W}px ${W}px">${views
        .slice(i, i + 4)
        .map(
          (v) =>
            `<div style="position:relative;height:${H}px"><img src="data:image/jpeg;base64,${v.jpg.toString('base64')}"><b style="position:absolute;left:8px;top:6px;font:16px sans-serif;color:#fff;background:#000a;padding:2px 6px">${v.name}</b></div>`,
        )
        .join('')}</body>`,
    );
    const file = path.join(out, `sheet-${i / 4 + 1}.jpg`);
    writeFileSync(file, await page.screenshot({ type: 'jpeg', quality: 88 }));
    console.log(file);
  }
} finally {
  await browser.close();
}
