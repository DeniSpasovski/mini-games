/**
 * The browser the rally picture scripts share (screenshots.mjs, verify.mjs): headless Chromium with the software GPU that
 * stays open between runs, so a stage loads once and every later picture of it skips the load.
 *
 *   node scripts/rally/browser.mjs close       closes it (it closes by itself after IDLE_MIN minutes without a picture)
 *
 * On a 4-core cloud container (Vodno, WebGPU, High): the first load of a map's trees 3 minutes, a load after that 1; the
 * first picture 2 minutes (shaders), the next ones 30-60 s, less with a small `--size`.
 *
 * - It keeps its profile in `.verify/browser/` (git-ignored): the generated trees are read back from disk (they are keyed
 *   by content, trees/cache.ts), half of a first load.
 * - `stagePage` opens a stage without the load's warm-up drawing (WebGPU: frames the software GPU needs a minute for and no
 *   picture uses), or hands back the page that already has it. A page is loaded again when the code it runs (every script
 *   it loaded, compared as the server has it now) or a file in `public/` changed: another map's or a tool's edit does not
 *   count.
 * - `stageView` puts the car and the camera on a spot and loads everything there at once, as a restart does
 *   (game/rally-game.ts `restart`), so there is no waiting for trees to stream in.
 * - One run at a time: a second one waits for the first (they would close each other's page).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countGpuMemory } from './gpu-memory.mjs';
import { GPU_ARGS, readableCanvas } from './webgpu-canvas.mjs';

/** A phone held sideways (`verify.mjs --phone`): its screen in points, and pixels a point. */
export const PHONE = { width: 915, height: 412, ratio: 2.625 };

const self = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(self), '../..');
const DIR = path.join(root, '.verify/browser');
const STATE = path.join(DIR, 'state.json');
/** The run that uses the browser now: its pid, touched while it runs. */
const RUN = path.join(DIR, 'run.json');
const LOG = path.join(DIR, 'keeper.log');
/** Minutes without a picture after which the browser closes. */
const IDLE_MIN = 20;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Playwright's Chromium: `PLAYWRIGHT_MODULE`, or the one installed here or for the whole machine (cloud containers). */
export async function chromium() {
  const module = process.env.PLAYWRIGHT_MODULE;
  const p = module
    ? await import(module)
    : createRequire(import.meta.url)('playwright');
  return p.chromium ?? p.default.chromium;
}
const readState = (file = STATE) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The process that owns the browser: starts it, says where it listens, closes it once idle or once STATE is not its own. */
async function keep() {
  const context = await (
    await chromium()
  ).launchPersistentContext(path.join(DIR, 'profile'), {
    executablePath: process.env.CHROMIUM_PATH,
    args: [...GPU_ARGS, '--remote-debugging-port=0'],
  });
  const port = readFileSync(
    path.join(DIR, 'profile/DevToolsActivePort'),
    'utf8',
  ).split('\n')[0];
  writeFileSync(STATE, JSON.stringify({ pid: process.pid, port }));
  const mine = () => readState()?.pid === process.pid;
  const forget = () => mine() && rmSync(STATE, { force: true });
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    forget();
    // (a stuck browser does not close: Playwright kills it as this process ends)
    await Promise.race([context.close().catch(() => {}), sleep(5000)]);
    process.exit(0);
  };
  context.on('close', () => {
    forget();
    process.exit(0);
  });
  setInterval(() => {
    if (!mine() || Date.now() - statSync(STATE).mtimeMs > IDLE_MIN * 60000)
      void close();
  }, 500);
}

/** Tells the browser, and other runs, that this one still needs it. */
const touch = () => {
  const now = new Date();
  for (const f of [STATE, RUN]) if (existsSync(f)) utimesSync(f, now, now);
};

/** Waits until no other run uses the browser, then takes it until this process ends. */
async function takeTurn() {
  mkdirSync(DIR, { recursive: true });
  for (let told = false; ;) {
    try {
      writeFileSync(RUN, JSON.stringify({ pid: process.pid }), { flag: 'wx' });
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
    const pid = readState(RUN)?.pid;
    if (pid === process.pid) return;
    // (a run that was killed leaves its file: its process is gone, or another program has its number and touches nothing)
    const at = statSync(RUN, { throwIfNoEntry: false })?.mtimeMs;
    if (at && ((pid && !alive(pid)) || Date.now() - at > 90000)) {
      rmSync(RUN, { force: true });
      continue;
    }
    if (!told) console.log('waiting for another picture run to end');
    told = true;
    await sleep(500);
  }
  process.on('exit', () => {
    if (readState(RUN)?.pid === process.pid) rmSync(RUN, { force: true });
  });
}

/** The open browser, started when there is none. Disconnecting (or this process ending) leaves it open. */
export async function openBrowser() {
  await takeTurn();
  const timer = setInterval(touch, 30000);
  timer.unref();
  for (let tries = 0; ; tries++) {
    const s = readState();
    if (s && alive(s.pid))
      try {
        const browser = await (
          await chromium()
        ).connectOverCDP(`http://127.0.0.1:${s.port}`, { timeout: 10000 });
        touch();
        return browser;
      } catch (err) {
        if (tries > 1) throw err;
        await closeBrowser(); // (stuck: a run was cut off, or it ran out of memory)
        continue;
      }
    if (tries > 3)
      throw new Error(`the picture browser did not start: see ${LOG}`);
    rmSync(STATE, { force: true });
    const log = openSync(LOG, 'w');
    spawn(process.execPath, [self, 'keep'], {
      detached: true,
      stdio: ['ignore', log, log],
    }).unref();
    closeSync(log);
    for (let i = 0; i < 120 && !readState(); i++) await sleep(250);
  }
}

/** Closes the browser, if one is open: its keeper does it once STATE is gone (never by pid, it may be another program's now). */
export async function closeBrowser() {
  const s = readState();
  rmSync(STATE, { force: true });
  if (!s || !alive(s.pid)) return false;
  for (let i = 0; i < 40 && alive(s.pid); i++) await sleep(250);
  return true;
}

/** When the newest file the game is built from was changed (ms), in this checkout: another one's server needs `--fresh`. */
function newestSource(dirs = ['src/games/rally', 'src/shared', 'public']) {
  let newest = 0;
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (/^screenshots$|\.md$/.test(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else newest = Math.max(newest, statSync(p).mtimeMs);
    }
  };
  for (const d of dirs)
    if (existsSync(path.join(root, d))) walk(path.join(root, d));
  return newest;
}

/** The scripts at `urls` as the server has them now: url -> hash. */
async function codeOf(urls) {
  const out = {};
  await Promise.all(
    urls.map(async (url) => {
      const r = await fetch(url);
      out[url] = createHash('sha1')
        .update(await r.text())
        .digest('hex');
    }),
  );
  return out;
}

/**
 * Notes on the page what it runs: every script it loaded, with `more` (the workers'). Once after the load and again after
 * the pictures, for the chunks those loaded; a script keeps the hash it was first seen with.
 */
export async function remember(page, more = []) {
  const urls = await page.evaluate(
    (more) => [
      ...new Set(
        [
          ...more,
          ...performance.getEntriesByType('resource').map((e) => e.name),
        ].filter((n) => /^http.*\.js(\?|$)/.test(n)),
      ),
    ],
    more,
  );
  const code = await codeOf(urls);
  await page.evaluate((code) => {
    window.__picture.code = { ...code, ...window.__picture.code };
  }, code);
}

/** True when the page runs something that has changed since it loaded. */
async function outdated({ loaded, code }) {
  if (newestSource() <= loaded) return false;
  if (!code || newestSource(['public']) > loaded) return true;
  // (the dev server needs a moment to see a file just saved)
  if (Date.now() - newestSource() < 3000) await sleep(3000);
  const now = await codeOf(Object.keys(code)).catch(() => null);
  return !now || Object.keys(code).some((url) => now[url] !== code[url]);
}

/**
 * Runs in the page before it loads: WebGPU draws nothing of the stage while it loads (the first picture's frame does it).
 * WebGL does: it checks there how it can draw the trees (trees/draw.ts `checkPrepass`).
 */
function skipWarmUp() {
  let game;
  Object.defineProperty(window, '__rally', {
    configurable: true,
    get: () => game,
    set: (g) => {
      game = g;
      if (!g.renderer.isWebGPURenderer) return;
      const draw = g.renderer.render;
      g.renderer.render = function (scene, ...rest) {
        // (the tree and crop pictures baked at load are scenes of their own)
        if (scene === g.scene && !(g.loadMs > 0)) return undefined;
        return draw.call(this, scene, ...rest);
      };
    },
  });
}

/**
 * Runs in the page before it loads. On the road WebGPU compiles a shader the load missed in the background and leaves its
 * object out until then: here it is made at once and in the next frame. `__compiled` counts them.
 */
function compileAtOnce() {
  window.__compiled = 0;
  if (!window.GPUDevice) return;
  GPUDevice.prototype.createRenderPipelineAsync = async function (pipeline) {
    window.__compiled++;
    return this.createRenderPipeline(pipeline);
  };
}

/** Runs in the page before it loads: no live reload from `npm run dev`, the page is loaded again when it is needed. */
function noLiveReload() {
  window.WebSocket = class extends EventTarget {
    readyState = 0;
    send() {}
    close() {}
  };
}

/**
 * The page sees a phone: touch, a finger for a pointer, a sharp small screen. After every `setViewportSize`, which ends it.
 */
async function bePhone(page) {
  const cdp = await page.context().newCDPSession(page);
  const { width, height, ratio } = PHONE;
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: ratio,
    mobile: true,
  });
  await cdp.send('Emulation.setTouchEmulationEnabled', {
    enabled: true,
    maxTouchPoints: 5,
  });
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'pointer', value: 'coarse' },
      { name: 'any-pointer', value: 'coarse' },
    ],
  });
}

/**
 * A page with the stage of `url` loaded and its loop stopped, `width` x `height`, or as a `phone` has it. `key`: what makes two addresses the same
 * page (all but the spot on the road). It is loaded again when what it runs changed since (`outdated`), or with `fresh`.
 */
export async function stagePage(
  browser,
  url,
  { key, width, height, phone = false, fresh = false },
) {
  const resize = (w, h) =>
    page
      .setViewportSize({ width: w, height: h })
      .then(() => phone && bePhone(page));
  const context = browser.contexts()[0];
  const open = [];
  for (const page of context.pages()) {
    // (no answer from a page that crashed or is still busy with a run cut off: it is closed below)
    const at = await Promise.race([
      page.evaluate(() => window.__picture ?? null).catch(() => null),
      sleep(10000),
    ]);
    if (at) open.push({ page, ...at });
  }
  const same = open.find((p) => p.key === key);
  const stale = same && (fresh || (await outdated(same)));
  let page = same?.page;
  const errors = [];
  const listen = () => {
    page.on('pageerror', (err) => {
      console.log('  pageerror', String(err).slice(0, 200));
      errors.push(`pageerror: ${String(err).slice(0, 200)}`);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 200));
    });
  };
  if (!same || stale) {
    // One stage at a time (with WebGPU a page takes up to 6 GB), and none an interrupted run left half loaded.
    for (const p of context.pages())
      if (p.url() !== 'about:blank') await p.close();
    page = await context.newPage();
    await resize(640, 360); // (the load's own frames: small ones are quick)
    await page.addInitScript(countGpuMemory);
    await page.addInitScript(readableCanvas);
    await page.addInitScript(skipWarmUp);
    await page.addInitScript(compileAtOnce);
    await page.addInitScript(noLiveReload);
    listen();
    // (the workers' scripts too)
    const scripts = [];
    page.on('request', (r) => scripts.push(r.url()));
    const loaded = Date.now();
    await page.goto(url, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(
      '!!(window.__rally && __rally.loadMs > 0)',
      null,
      { timeout: 1500000, polling: 500 },
    );
    await page.evaluate(
      ({ at, errs }) => {
        window.__rally.stop(); // its own frame loop would draw nonstop on the software GPU: the pictures step the frames
        window.__picture = { ...at, errors: errs };
      },
      { at: { key, loaded }, errs: errors },
    );
    await remember(page, scripts);
    await resize(width, height);
    console.log(
      `  loaded in ${Math.round((Date.now() - loaded) / 1000)} s${stale ? ' (the code changed)' : ''}`,
    );
  } else {
    listen();
    errors.push(...same.errors); // (what its load logged)
    await resize(width, height);
    console.log('  already loaded');
  }
  return { page, errors };
}

/**
 * Runs in a stage page: the car at `view.spawn` and the camera as `view.cam` says (screenshots.mjs), with the ground,
 * props, grass, trees, shadows and light there loaded. The next frame drawn is the picture.
 */
export async function stageView(view) {
  const g = window.__rally;
  const pause = () => new Promise((r) => setTimeout(r, 0));
  /** Calls `step` until it says it is done. */
  const until = async (what, step) => {
    const end = performance.now() + 300000;
    while (!step()) {
      if (performance.now() > end) throw new Error(`${what} never finished`);
      await pause();
    }
  };
  const place = async (position, heading) => {
    if (!g.freeDrive) {
      g.freeDrive = true;
      g.stage.freeDrive();
    }
    // (the ground first: the car would fall through what is not there)
    await until('the ground', () => g.terrain.update(position, 300));
    g.vehicle.reset(position, heading);
    g.tyreMarks.breakStrips();
    g.rig.snap();
  };
  if (view.cam?.atWorld) {
    // The stage loads (terrain detail, trees) round the car: park it just behind the camera, out of the view.
    const [x, z] = view.cam.atWorld;
    const to = view.cam.lookWorld ?? [x, z + 1];
    const len = Math.hypot(to[0] - x, to[1] - z) || 1;
    const bx = x - ((to[0] - x) / len) * 14;
    const bz = z - ((to[1] - z) / len) * 14;
    const car = g.world.roadSpawn(0);
    const p = car.position.clone().set(bx, g.world.heightAt(bx, bz) + 1, bz);
    await place(p, car.heading);
  } else if (view.spawn === 'start') {
    // (on the line with the countdown from its start, as just loaded)
    g.freeDrive = false;
    g.placeAtSpawn();
  } else {
    const s = g.world.roadSpawn(Number(view.spawn));
    await place(s.position, s.heading);
  }
  const { rig, camera: cam } = g;
  if (!rig.__orig) {
    rig.__orig = rig.update.bind(rig);
    g.__fov0 = cam.fov;
  }
  rig.update = (dt, v, pos, fwd, up) => {
    rig.__orig(dt, v, pos, fwd, up);
    const c = view.cam;
    if (!c) return;
    const right = fwd.clone().cross(up).normalize();
    const at = (o) =>
      pos
        .clone()
        .addScaledVector(right, o[0])
        .addScaledVector(up, o[1])
        .addScaledVector(fwd, o[2]);
    const ground = (p, h) => [p[0], g.world.heightAt(p[0], p[1]) + h, p[1]];
    if (c.atWorld) cam.position.set(...ground(c.atWorld, c.atWorld[2]));
    else if (c.at) cam.position.copy(at(c.at));
    cam.up.set(0, 1, 0);
    if (c.lookWorld) cam.lookAt(...ground(c.lookWorld, c.lookUp ?? 0));
    else if (c.look) cam.lookAt(at(c.look));
    cam.fov = c.fov ?? g.__fov0;
    cam.updateProjectionMatrix();
  };
  if (!view.cam) {
    cam.fov = g.__fov0;
    cam.updateProjectionMatrix();
  }
  /** `n` frames of the game that draw nothing (WebGPU's tree culling neither: seconds a frame, for a drawn frame only). */
  const run = (n, dt) => {
    const kept = [
      [g.renderer, 'render'],
      [g.renderer, 'compute'],
      [g.post, 'render'],
    ]
      .filter(([o, k]) => o?.[k])
      .map(([o, k]) => [o, k, o[k]]);
    for (const [o, k] of kept) o[k] = () => {};
    try {
      for (let i = 0; i < n; i++) g.frame(dt);
    } finally {
      for (const [o, k, f] of kept) o[k] = f;
    }
  };
  // (clouds, wind and water stand at the same moment in every picture, so two of a view can be compared; loading
  // happens ten seconds earlier, so the level fades it starts are over by then - held at one time they never ran)
  g.env.heldTime = 50;
  // The car settles on its springs and the camera behind it.
  run(20, 0.05);
  // Everything round the camera, whole.
  const p = cam.position;
  await until('the ground', () => g.terrain.update(p, 300));
  g.roadCull.update(p);
  for (let i = 0; i < 4000; i++) {
    const roads = g.farRoads;
    if (roads.building < 0 && !roads.job && roads.nearest(p.x, p.z) < 0) break;
    roads.update(p, 50);
    await pause();
  }
  await g.streamer.loadView(p, pause);
  await g.streamer.ready;
  await until('the grass', () => !g.grass?.fill(cam, 50, true));
  g.trees.updateNow(cam, rig.steady);
  g.farForest.fillNow(p);
  g.canopy.update(performance.now(), undefined, Infinity);
  g.trunks?.update(p, performance.now(), Infinity);
  await g.skyGrid?.fill(p, pause);
  await until('the light', () => {
    if (!g.terrainLight.done) g.terrainLight.step(50);
    return g.terrainLight.done;
  });
  g.terrainLight.strength = 1;
  // The exposure takes what is there now at once; then the frames that hand all this to the shaders.
  g.env.liftAt = -1;
  g.env.heldTime = 60;
  run(6, 0.05);
  // What those frames thought they had drawn: the shade under the car and the far shadows.
  if (g.groundAO) g.groundAO.cx = NaN;
  if (g.far) g.far.rendered.x = Infinity;
}

if (process.argv[1] && path.resolve(process.argv[1]) === self) {
  if (process.argv[2] === 'keep') await keep();
  else if (process.argv[2] === 'close')
    console.log((await closeBrowser()) ? 'closed' : 'no browser open');
  else console.log('node scripts/rally/browser.mjs close');
}
