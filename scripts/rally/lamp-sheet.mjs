/**
 * A picture sheet of the cars' lamps, two rows per car: front off (day) and lit (night), rear off (day), lit, braking and
 * reversing (night; `no such lamp` = the model has no reversing lamp), and under each one a close-up of the lamp that lights
 * there (braking: the tail lamp, not a third brake light). One look finds a lamp that stays dark, lights on one side only, glows beside its glass (the close-up) or hardly
 * differs from its off state.
 *
 *   npm run dev:noreload                                    (dev server on http://localhost:3000)
 *   node scripts/rally/lamp-sheet.mjs                       every car
 *   node scripts/rally/lamp-sheet.mjs --car citroen_c4,fiesta   some
 *
 * Options: `--base <url>`, `--out <dir>` (default `.verify/lamps/`, git-ignored), `--renderer webgl|webgpu` (default webgl:
 * the software GPU needs minutes a car with WebGPU). Output: `<out>/<car>.jpg` (the car in full size) and `<out>/sheet-<n>.jpg`
 * (ROWS cars each). It also measures how much each state lights up left and right against the state before it (night, same
 * camera) and prints CHECK where hardly anything or one side alone does, exit code 1 then: look at that car's rows. A lamp the real
 * car has on one side only (a single reversing or fog lamp) is listed in ONE_SIDE.
 * Headless Chromium with the software GPU; PLAYWRIGHT_MODULE / CHROMIUM_PATH as in scripts/asphalt/bake.mjs.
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
const base = opt('base', 'http://localhost:3000').replace(/\/$/, '');
const out = path.resolve(opt('out', '.verify/lamps'));
const renderer = opt('renderer', 'webgl');
const [W, H] = [640, 360];
/** Cars on one sheet. */
const ROWS = 4;
const NIGHT = 1;
const DAY = 14;
/**
 * The states, each against the one before it in the same view (`over`): what must light up, on both sides. `close` = the shot
 * whose lit lamp its close-up is aimed at (-1 = its own).
 */
const SHOTS = [
  { name: 'front dark', view: 'front', hour: NIGHT, lamps: 'off', hide: true },
  {
    name: 'front lit',
    view: 'front',
    hour: NIGHT,
    lamps: 'on',
    over: 0,
    close: -1,
  },
  { name: 'rear dark', view: 'rear', hour: NIGHT, lamps: 'off', hide: true },
  {
    name: 'rear lit',
    view: 'rear',
    hour: NIGHT,
    lamps: 'on',
    over: 2,
    close: -1,
  },
  {
    name: 'braking',
    view: 'rear',
    hour: NIGHT,
    lamps: 'brake',
    over: 3,
    close: 3,
  },
  {
    name: 'reversing',
    view: 'rear',
    hour: NIGHT,
    lamps: 'reverse',
    over: 3,
    close: -1,
  },
  { name: 'front off', view: 'front', hour: DAY, lamps: 'off', close: 1 },
  { name: 'rear off', view: 'rear', hour: DAY, lamps: 'off', close: 3 },
];
/** The row, left to right. */
const ROW = [
  'front off',
  'front lit',
  'rear off',
  'rear lit',
  'braking',
  'reversing',
];
/** Lamps the real car has on one side only. */
const ONE_SIDE = { abarth_500: ['reversing'] };
/** Brighter by this much (0..255) = lit; a side with fewer lit pixels than this is dark; one side with this many times the other is uneven. */
const BRIGHTER = 24;
const FEW = 60;
const UNEVEN = 4;
/** Brighter by this much = the lamp itself, not its light on the ground: where a close-up looks. */
const LAMP = 110;

const module = process.env.PLAYWRIGHT_MODULE;
const playwright = module
  ? await import(module)
  : createRequire(import.meta.url)('playwright');
const chromium = playwright.chromium ?? playwright.default.chromium;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: GPU_ARGS,
});
/** Cars one page pictures before a new one is opened: each leaves its textures behind. */
const PER_PAGE = 6;
let page;
/** A new car viewer page, on car `id`. */
const open = async (id) => {
  await page?.close();
  page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) =>
    console.log('  pageerror', String(e).slice(0, 200)),
  );
  await page.addInitScript(readableCanvas);
  const query = new URLSearchParams({
    car: id,
    tod: NIGHT,
    beam: '0',
    lamps: 'off',
    clean: '1',
    mute: '1',
    renderer,
  });
  await page.goto(`${base}/games/rally/car-viewer.html?${query}`, {
    waitUntil: 'load',
    timeout: 120000,
  });
  await page.waitForFunction(() => window.__carViewer?.model, null, {
    timeout: 600000,
  });
};
await open(opt('car', 'skoda_rally').split(',')[0]);
const every = await page.evaluate(() => window.__carViewer.cars);
const cars = opt('car')?.split(',') ?? every;
// (the viewer shows the Skoda for a car it does not know)
const unknown = cars.filter((id) => !every.includes(id));
if (unknown.length) {
  console.error(`no such car: ${unknown.join(', ')} (${every.join(', ')})`);
  await browser.close();
  process.exit(2);
}
mkdirSync(out, { recursive: true });

/** Runs in the page: `shots` of a car, and how much of each picture is brighter than the state before it. */
async function carShots({ id, shots, BRIGHTER, LAMP }) {
  const v = window.__carViewer;
  const s = v.shell;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  s.paused = true; // (the software GPU would draw nonstop: frames are drawn here)
  if (v.car !== id) v.setCar(id);
  const { model } = v;
  await model.ready;
  // The lamps' glow maps and halos come after the model, some of them in a second round: until nothing new comes in.
  for (let i = 0, was = ''; i < 40; i++) {
    const loads = [];
    model.root.traverse((o) => loads.push(o.material?.userData?.lampLoaded));
    await Promise.allSettled(loads);
    await wait(300);
    const now = `${model.haloBuild} ${model.headBuild} ${model.halos?.group.uuid} ${model.headHalos?.group.uuid}`;
    if (now === was && model.halos && model.headHalos) break;
    was = now;
  }
  // The body's ends and height, from the modelled parts (viewer space: +z nose).
  model.root.updateWorldMatrix(true, true);
  const at = model.root.position.clone();
  let [minZ, maxZ, high] = [Infinity, -Infinity, 0];
  model.body.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const { min, max } = o.geometry.boundingBox;
    for (const p of [min, max]) {
      at.copy(p).applyMatrix4(o.matrixWorld);
      minZ = Math.min(minZ, at.z);
      maxZ = Math.max(maxZ, at.z);
      high = Math.max(high, at.y);
    }
  });
  s.controls.enableDamping = false;
  const [w, h] = [640, 360];
  const pictures = [];
  /** The next picture of the view, `frames` frames in. */
  const take = async (frames) => {
    let picture;
    for (let i = 0; i < frames; i++) {
      s.step(0.1);
      picture = await window.__frame(s.renderer.domElement);
    }
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(picture, 0, 0, w, h);
    return {
      url: c.toDataURL('image/jpeg', 0.9),
      data: g.getImageData(0, 0, w, h).data,
    };
  };
  /** The part of the picture round a lamp's box (one near the middle: all of it), 16:9, or null when none lights. */
  const aim = ({ x0, y0, x1, y1 }) => {
    if (x1 < x0) return null;
    const right = x1 < w / 2 && x1 > w / 2 - 24 ? w - x0 : x1;
    const cw = Math.min(w, Math.max(120, (right - x0) * 1.8, (y1 - y0) * 3.2));
    const ch = (cw * h) / w;
    const clamp = (v, max) => Math.min(Math.max(v, 0), max);
    return [
      clamp((x0 + right - cw) / 2, w - cw),
      clamp((y0 + y1 - ch) / 2, h - ch),
      cw,
      ch,
    ];
  };
  let hour;
  for (const shot of shots) {
    if (shot.hour !== hour) v.setHour((hour = shot.hour));
    v.setLamps(shot.lamps);
    const front = shot.view === 'front' ? 1 : -1;
    const face = front > 0 ? maxZ : minZ;
    const mount = front > 0 ? model.headlampMount : model.taillampMount;
    const y = Math.min(
      high * 0.6,
      mount ? mount.y + model.root.position.y : 0.7,
    );
    s.camera.position.set(0, y + 0.35, face + front * 3.6);
    s.controls.target.set(0, y - 0.05, face);
    s.camera.fov = 26;
    s.camera.updateProjectionMatrix();
    s.controls.update();
    const { url, data } = await take(2);
    let sides = null;
    // The lamp on the left and on the right of the picture.
    const boxes = [0, 1].map(() => ({ x0: w, y0: h, x1: -1, y1: -1 }));
    if (shot.over !== undefined) {
      const was = pictures[shot.over].data;
      sides = [0, 0];
      for (let i = 0; i < data.length; i += 4) {
        const more = Math.max(
          data[i] - was[i],
          data[i + 1] - was[i + 1],
          data[i + 2] - was[i + 2],
        );
        const x = (i / 4) % w;
        if (more > BRIGHTER) sides[x < w / 2 ? 0 : 1]++;
        if (more > LAMP) {
          const box = boxes[x < w / 2 ? 0 : 1];
          const y = Math.floor(i / 4 / w);
          box.x0 = Math.min(box.x0, x);
          box.x1 = Math.max(box.x1, x);
          box.y0 = Math.min(box.y0, y);
          box.y1 = Math.max(box.y1, y);
        }
      }
    }
    const lamp = aim(boxes[0]) ?? aim(boxes[1]);
    const look = shot.close >= 0 ? pictures[shot.close].lamp : lamp;
    let close = null;
    if (shot.close !== undefined && look) {
      s.camera.setViewOffset(w, h, ...look);
      close = (await take(1)).url;
      s.camera.clearViewOffset();
    }
    pictures.push({ data, sides, url, close, lamp });
  }
  // (an old or a race car may have no reversing lamp at all)
  const white = (m) => {
    const lamp = m.userData.brakeLamp;
    return lamp.reverseGlow || lamp.reverseColor !== undefined;
  };
  return {
    shots: pictures.map(({ sides, url, close }) => ({ sides, url, close })),
    reverse: model.brakeLamps.some(white) || model.glassReverse.length > 0,
  };
}

/** What to look at in a car's shots: shot name -> note. */
const check = (id, { shots, reverse }) => {
  const notes = {};
  SHOTS.forEach(({ name }, i) => {
    const { sides } = shots[i];
    if (!sides) return;
    if (name === 'reversing' && !reverse) {
      notes[name] = 'no such lamp';
      return;
    }
    const [least, most] = [Math.min(...sides), Math.max(...sides)];
    if (most < FEW) notes[name] = 'CHECK hardly lights';
    else if (least * UNEVEN < most && !ONE_SIDE[id]?.includes(name))
      notes[name] = `CHECK ${sides[0] < sides[1] ? 'left' : 'right'} dark`;
  });
  return notes;
};

const faults = (notes) =>
  Object.values(notes).filter((n) => n.startsWith('CHECK')).length;

const rows = [];
let bad = 0;
for (const [n, id] of cars.entries()) {
  const t = Date.now();
  if (n > 0 && n % PER_PAGE === 0) await open(id);
  let taken;
  let notes;
  // (once more when something looks dark: a glow map that came late is not a fault of the car)
  for (let i = 0; i < 2; i++) {
    taken = await page.evaluate(carShots, { id, shots: SHOTS, BRIGHTER, LAMP });
    notes = check(id, taken);
    if (!faults(notes)) break;
  }
  const { shots } = taken;
  bad += faults(notes);
  rows.push({
    id,
    notes,
    tiles: ROW.map((name) => {
      const { url, close } = shots[SHOTS.findIndex((x) => x.name === name)];
      return { name, url, close };
    }),
  });
  console.log(
    `${id.padEnd(18)} ${Math.round((Date.now() - t) / 1000)} s  ${SHOTS.map(
      (x, i) => shots[i].sides && `${x.name} ${shots[i].sides.join('|')}`,
    )
      .filter(Boolean)
      .join('  ')}${Object.entries(notes)
      .map(([k, n]) => `  ${k}: ${n}`)
      .join('')}`,
  );
}

const paper = await browser.newPage({ viewport: { width: 1920, height: 200 } });
const print = async (some, file, tile) => {
  await paper.setViewportSize({ width: tile * ROW.length, height: 200 });
  await paper.setContent(
    `<body style="margin:0;background:#111;color:#eee;font:14px sans-serif">${some
      .map(
        (r) =>
          `<div style="padding:4px 8px"><b>${r.id}</b></div><div style="display:flex">${r.tiles
            .map(
              (t) =>
                `<figure style="margin:0;width:${tile}px"><img src="${t.url}" style="width:100%;display:block">${t.close ? `<img src="${t.close}" style="width:100%;display:block;margin-top:2px">` : ''}<figcaption style="padding:2px 8px">${t.name} <b style="color:#fb5">${r.notes[t.name] ?? ''}</b></figcaption></figure>`,
            )
            .join('')}</div>`,
      )
      .join('')}</body>`,
  );
  await paper.screenshot({
    path: path.join(out, file),
    type: 'jpeg',
    quality: 88,
    fullPage: true,
  });
};
for (const r of rows) await print([r], `${r.id}.jpg`, W);
for (let i = 0; i < rows.length; i += ROWS)
  await print(rows.slice(i, i + ROWS), `sheet-${i / ROWS + 1}.jpg`, 400);
await browser.close();
writeFileSync(
  path.join(out, 'lamps.json'),
  JSON.stringify(Object.fromEntries(rows.map((r) => [r.id, r.notes])), null, 2),
);
console.log(
  `\n${bad ? `${bad} to check` : 'all lamps light'}; pictures in ${out}`,
);
process.exit(bad ? 1 : 0);
