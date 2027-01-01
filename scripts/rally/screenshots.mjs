/**
 * Retakes the rally pictures listed in `scripts/rally/screenshots.json` (README / map screenshots, the start picture, the
 * stage select, the portal cover and the link preview). Every entry names the stage, car, season, time of day, where on
 * the road (`spawn`: `start` or metres = `?spawn=<m>` of the play URL) and the camera, so a picture can be retaken the
 * same way after the look changes. `src/games/rally/DETAILS.md` -> Screenshots lists them.
 *
 *   npm run dev:noreload                                  (dev server on http://localhost:3000)
 *   node scripts/rally/screenshots.mjs                    all pictures
 *   node scripts/rally/screenshots.mjs --only start-street,night-ajvatovci   some (ids from the json)
 *   node scripts/rally/screenshots.mjs --list             ids and files
 *
 * `--manifest <file>` takes another list (scripts/rally/verify.mjs uses it), `--report <file.json>` writes per picture the console errors, draw calls and
 * triangles of one frame, the megabytes on the graphics card (gpu-memory.mjs) and the stage load time.
 * `--phone`: as a phone draws it (its screen, touch, WebGL on Low), in place of `--size`, `--quality` and `--renderer`.
 * Options: `--settle <s>` (seconds the car viewer gets before a car's pictures, default 60), `--base <url>` (dev server), `--out <dir>` (write the pictures there under their names instead of over the
 * repo's files, for a trial), `--quality high|medium|low` (for the repo's pictures an entry's own `quality` wins: night ones are `medium`, the software
 * GPU cannot draw the ground at night on high), `--renderer webgl|webgpu` (default `webgpu`, what players get), `--size <w>x<h>`
 * (stage pictures, default 1536x864), `--fresh` (load the stage again). Headless Chromium with the software GPU (webgpu-canvas.mjs); stages stay
 * loaded in a browser that stays open (browser.mjs, with how long things take). Car pictures are WebGL.
 * `PLAYWRIGHT_MODULE` / `CHROMIUM_PATH` as in scripts/asphalt/bake.mjs.
 * Entries with the same stage, car, season, time and weather share one page load. Each play picture is the game canvas
 * (no HUD) rendered once everything round the camera is loaded; the car is dropped on the road at `spawn` (free drive,
 * no clock) and the camera is the game's chase camera unless `cam` says otherwise:
 *   cam.at / cam.look   camera and target in the car frame, metres (right, up, forward)
 *   cam.atWorld         camera as world [x, z, metres above the ground] instead of `at`; the car is parked just behind it
 *                       so the stage loads its terrain and trees there
 *   cam.lookWorld       target as world [x, z] + `cam.lookUp` metres above the ground (the car frame `at` stays)
 *   cam.fov             vertical field of view (deg)
 * `kind`: `play` (default), `stage-select` (the stage screen of the menu, 1280x720), `setup` (its setup screen, the
 * same size), `thumbnail` (the portal cover:
 * thumbnail.jpg 1280x720 + thumbnail-640.jpg of a play view), `og` (public/og-image.jpg from the portal page) and `car`
 * (a car's README pictures, 1280x720: the car viewer's short road, gravel or tarmac as the car's `pictureRoad` says, one
 * file per name in `views` under `file`; `fov` overrides a view's field of view, `livery` picks a paint and `suffix`
 * goes on the file names).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  openBrowser,
  PHONE,
  remember,
  stagePage,
  stageView,
} from './browser.mjs';
import { GPU_ARGS, readableCanvas } from './webgpu-canvas.mjs';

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
const quality = opt('quality', 'high');
// (what players get)
// (`--draft`: the old WebGL renderer, about half the wait after an edit; things stand the same, grass and shade do not)
const renderer = args.includes('--draft') ? 'webgl' : opt('renderer', 'webgpu');
/** `--phone`: the page sees a phone and picks its own renderer and quality. */
const phone = args.includes('--phone');
// Seconds of real time the car viewer gets before a car's pictures (a stage loads what a view needs at once).
const settleSeconds = Number(opt('settle', '60'));
const only = opt('only')?.split(',');
const reportFile = opt('report');
/** Per picture: console errors, the cost of one frame and the stage load time (`--report`). */
const report = [];
const entries = JSON.parse(
  readFileSync(
    opt('manifest', path.join(root, 'scripts/rally/screenshots.json')),
    'utf8',
  ),
).filter((e) => !only || only.includes(e.id));
if (args.includes('--list')) {
  for (const e of entries) console.log(`${e.id.padEnd(24)} ${e.file}`);
  process.exit(0);
}
const [width, height] = phone
  ? [PHONE.width, PHONE.height]
  : opt('size', '1536x864').split('x').map(Number);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const target = (file) =>
  outDir
    ? path.join(
        outDir,
        file
          .replace(/^(src\/games\/rally\/|public\/)/, '')
          .replace(/maps\/|screenshots\//g, '')
          .replace(/\//g, '-'),
      )
    : path.join(root, file);
const save = (file, dataUrl) => {
  const out = target(file);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log(`  saved ${path.relative(root, out)}`);
};

/** A browser of its own for the menu, portal and car pages (stages share one that stays open, browser.mjs). */
let pages;
const newPage = async (options) => {
  pages ??= await (
    await chromium()
  ).launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: GPU_ARGS,
  });
  return pages.newPage(options);
};

const playUrl = (e) => {
  const p = new URLSearchParams({
    stage: e.stage,
    car: e.car ?? 'skoda_rally',
    mute: '1',
  });
  if (!phone) {
    // (a comparison draws at the quality asked for)
    p.set(
      'quality',
      args.includes('--manifest') ? quality : (e.quality ?? quality),
    );
    // Always named: the software GPU is a "fallback adapter", which the game takes only when the address asks.
    p.set('renderer', renderer);
  }
  if (e.livery != null) p.set('livery', e.livery);
  if (e.season) p.set('season', e.season);
  if (e.tod != null) p.set('tod', e.tod);
  if (e.weather) p.set('weather', e.weather);
  p.set('spawn', String(e.spawn));
  return `${base}/games/rally/?${p}`;
};
/** Pictures with the same key share a loaded page: the same address but for the metre on the road. */
const groupKey = (e) =>
  playUrl({ ...e, spawn: e.spawn === 'start' ? 'start' : 'road' });

/** Plays a stage and takes every view of the group. */
async function playGroup(group) {
  console.log(group[0].stage);
  const { page, errors } = await stagePage(browser, playUrl(group[0]), {
    key: groupKey(group[0]),
    width,
    height,
    phone,
    fresh: args.includes('--fresh'),
  });
  if (
    !phone &&
    renderer === 'webgpu' &&
    !(await page.evaluate(() => window.__rally.renderer.isWebGPURenderer))
  )
    console.log('  warning: WebGPU did not start, this picture is WebGL');
  for (const e of group) {
    const start = Date.now();
    await page.evaluate(stageView, e);
    const data = await page.evaluate(
      async ({ kind, count, probe }) => {
        const g = window.__rally;
        // The picture is the last frame drawn, and `cost` its cost: counted over every pass (the renderer resets its
        // counters on each render call). Two at least, a second each (a tree picked in one has faded in by the next, or
        // the picture keeps its dither), and one more while the last one still had shaders to compile (WebGPU).
        // A WebGL canvas is only readable in the task that drew it; WebGPU is read back from a texture, after every
        // frame: the software GPU has to be through with one before the next.
        const info = g.renderer.info;
        const meter = g.post?.real?.u.restart;
        info.autoReset = false;
        let shot;
        for (let i = 0, left = 2; i < 6 && left > 0; i++) {
          await new Promise((r) => setTimeout(r, 200));
          const compiled = window.__compiled;
          info.reset();
          if (meter) meter.value = 1; // (the exposure of this view at once, not eased from the last one's)
          g.frame(1);
          shot = await window.__frame(g.renderer.domElement);
          left = window.__compiled > compiled ? 1 : left - 1;
        }
        const cost = count && {
          // (WebGPU counts `calls` since the page's start, a picture's in `drawCalls`)
          calls: info.render?.drawCalls ?? info.render?.calls ?? null,
          triangles: info.render?.triangles ?? null,
          ...window.__gpuMemory(),
        };
        info.autoReset = true;
        // (where this picture was taken from, for pins put on it; and what it draws, by asset)
        const cam = g.camera;
        cam.updateMatrixWorld();
        const view = {
          matrix: [...cam.matrixWorld.elements],
          fov: cam.fov,
          aspect: cam.aspect,
        };
        const out = {
          cost,
          view,
          probe: probe ? window.__rallyProbe?.(true) : null,
          loadMs: g.loadMs,
          full: shot.toDataURL('image/jpeg', 0.9),
        };
        if (kind === 'thumbnail') {
          // As src/shared/thumbnail.ts (F9): the 16:9 centre of the canvas at 1280 and 640 px.
          const crop = (w, q) => {
            const h = (w * 9) / 16;
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            c.getContext('2d').drawImage(
              shot,
              0,
              0,
              shot.width,
              shot.height,
              0,
              0,
              w,
              h,
            );
            return c.toDataURL('image/jpeg', q);
          };
          out.full = crop(1280, 0.82);
          out.small = crop(640, 0.85);
        }
        return out;
      },
      { kind: e.kind, count: !!reportFile, probe: args.includes('--probe') },
    );
    console.log(`${e.id} (${Math.round((Date.now() - start) / 1000)} s)`);
    save(e.file, data.full);
    // Pictures of a run (not the README's): the camera kept beside each, so a pin on it names what is there
    // (`node scripts/rally/map.mjs pin <picture> <x%> <y%>`).
    if (args.includes('--manifest'))
      writeFileSync(
        `${target(e.file)}.pins.json`,
        JSON.stringify({
          stage: e.stage,
          season: e.season,
          tiles: [{ rect: [0, 0, 1, 1], label: e.id, ...data.view }],
        }),
      );
    report.push({
      id: e.id,
      file: target(e.file),
      loadMs: data.loadMs,
      ...data.cost,
      view: data.view,
      probe: data.probe ?? undefined,
      errors: [...errors],
    });
    if (data.small) save(e.file.replace('.jpg', '-640.jpg'), data.small);
  }
  await remember(page); // (what the views loaded)
}

/** A menu screen, 1280x720: the stage screen (the first stage highlighted), or `kind: 'setup'` the setup screen. */
async function stageSelect(e) {
  console.log(`${e.id}`);
  const page = await newPage({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  });
  await page.addInitScript(readableCanvas);
  await page.goto(
    `${base}/games/rally/?mute=1&quality=${quality}&renderer=${renderer}`,
    {
      waitUntil: 'load',
      timeout: 120000,
    },
  );
  if (e.kind === 'setup') {
    // (dev server only: the menu's handle)
    await page.waitForFunction(() => window.__rallyMenu, null, {
      timeout: 120000,
    });
    await page.evaluate(() => window.__rallyMenu.show('setup'));
  } else {
    await page.click('.menu-btn[data-a="start"]', { timeout: 120000 });
    await page.waitForSelector('text=Select stage', { timeout: 60000 });
  }
  await sleep(e.settle ?? 20000);
  await page.evaluate(async () => {
    for (const canvas of document.querySelectorAll('canvas')) {
      const shot = await window.__frame(canvas);
      if (shot === canvas) continue;
      shot.style.cssText = canvas.style.cssText;
      shot.className = canvas.className;
      canvas.replaceWith(shot);
    }
  });
  const png = await page.screenshot({
    type: 'jpeg',
    quality: 90,
    timeout: 120000,
  });
  save(e.file, `data:image/jpeg;base64,${png.toString('base64')}`);
  await page.close();
}

/** The car viewer's README views, in the car's own space: camera, target and field of view. */
const CAR_VIEWS = {
  'front-34': { cam: [4.2, 1.5, 5.2], look: [0, 0.55, 0], fov: 28 },
  'rear-34': { cam: [-4.6, 1.5, -5], look: [0, 0.55, 0], fov: 28 },
  side: { cam: [6.8, 0.9, 0], look: [0, 0.55, 0], fov: 33 },
  cockpit: { cam: [2.3, 2.35, 2.2], look: [0, 0.85, 0], fov: 36 },
};

/** One car's pictures, parked on its road in the car viewer. */
async function carViews(e) {
  console.log(`${e.id}`);
  const dir = path.basename(path.dirname(e.file));
  const road = readFileSync(
    path.join(root, `src/games/rally/cars/${dir}/${dir}.ts`),
    'utf8',
  ).match(/pictureRoad: '(\w+)'/)[1];
  const page = await newPage({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  });
  page.on('pageerror', (err) =>
    console.log('  pageerror', String(err).slice(0, 200)),
  );
  const query = new URLSearchParams({
    car: e.car,
    backdrop: road,
    clean: '1',
    mute: '1',
    quality,
  });
  if (e.livery != null) query.set('livery', e.livery);
  await page.goto(`${base}/games/rally/car-viewer.html?${query}`, {
    waitUntil: 'load',
    timeout: 120000,
  });
  await page.waitForFunction(
    () => window.__carViewer?.model && window.__carViewer.backdrop,
    null,
    { timeout: 1500000, polling: 1000 },
  );
  await sleep(settleSeconds * 1000);
  for (const name of e.views) {
    const view = {
      ...CAR_VIEWS[name],
      fov: e.fov?.[name] ?? CAR_VIEWS[name].fov,
    };
    const data = await page.evaluate(async ({ cam, look, fov }) => {
      const s = window.__carViewer.shell;
      const frames = () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
      s.controls.enableDamping = false;
      s.camera.position.set(...cam).applyMatrix4(s.frame);
      s.controls.target.set(...look).applyMatrix4(s.frame);
      s.controls.update();
      s.camera.fov = fov;
      s.camera.updateProjectionMatrix();
      // the trees are placed for the camera over the next frames
      await new Promise((r) => setTimeout(r, 4000));
      await frames();
      // a WebGL canvas is only readable in the task that drew it
      s.paused = true;
      s.renderer.render(s.scene, s.camera);
      const url = s.renderer.domElement.toDataURL('image/jpeg', 0.88);
      s.paused = false;
      return url;
    }, view);
    save(`${e.file}/${name}${e.suffix ?? ''}.jpg`, data);
  }
  await page.close();
}

const groups = new Map();
for (const e of entries.filter(
  (x) => (x.kind ?? 'play') === 'play' || x.kind === 'thumbnail',
)) {
  const k = groupKey(e);
  groups.set(k, [...(groups.get(k) ?? []), e]);
}
const browser = groups.size ? await openBrowser() : null;
for (const group of groups.values()) await playGroup(group);
for (const e of entries.filter((x) =>
  ['stage-select', 'setup'].includes(x.kind),
))
  await stageSelect(e);
for (const e of entries.filter((x) => x.kind === 'og')) {
  // The portal page as scripts/portal/og-image.mjs takes it (its Gravel Rally card shows thumbnail.jpg, so after the cover).
  console.log(`${e.id}`);
  const page = await newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
  });
  await page.goto(`${base}/?mute=1`, { waitUntil: 'load', timeout: 120000 });
  await sleep(4000);
  await page.evaluate(() => {
    document.querySelector('.portal-footer')?.remove();
    document
      .querySelectorAll('.tools-toggle')
      .forEach((t) => (t.style.visibility = 'hidden'));
    document.querySelectorAll('img').forEach((i) => (i.loading = 'eager'));
  });
  await sleep(1500);
  const jpg = await page.screenshot({ type: 'jpeg', quality: 86 });
  save(e.file, `data:image/jpeg;base64,${jpg.toString('base64')}`);
  await page.close();
}
for (const e of entries.filter((x) => x.kind === 'car')) await carViews(e);
await pages?.close();
if (reportFile) writeFileSync(reportFile, JSON.stringify(report, null, 2));
process.exit(0); // (the stages' browser stays open, connected or not)
