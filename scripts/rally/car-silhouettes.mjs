/**
 * Bakes the side silhouettes on the "All cars" tiles of Select car (`game/car-silhouettes.ts`) from the cars' own models, as
 * the menu's showroom loads them: body with the windows cut out, tyres as rings, all cars at one scale.
 *
 *   npm run dev:noreload                              (dev server on http://localhost:3000)
 *   node scripts/rally/car-silhouettes.mjs [id ...]   those cars, or all of them (a new car, a changed body)
 *
 * `--base <url>` = another dev server. Headless Chromium; `PLAYWRIGHT_MODULE` / `CHROMIUM_PATH` as in scripts/asphalt/bake.mjs.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import { chromium } from './browser.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const out = path.join(root, 'src/games/rally/game/car-silhouettes.ts');
const args = process.argv.slice(2);
const at = args.indexOf('--base');
const base = at < 0 ? 'http://localhost:3000' : args.splice(at, 2)[1];
const list = readFileSync(
  path.join(root, 'src/games/rally/release.ts'),
  'utf8',
).match(/CARS_LIST[^=]*=\s*[[{]([\s\S]*?)\n[\]}]/)[1];
const all = [...list.matchAll(/id: '([^']+)'/g)].map((m) => m[1]);
const ids = args.length ? args : all;
/** Cars with no glass in the driver's window. */
const OPEN_WINDOW = new Set(['audi_quatro_gto']);
/** Cars whose black panels beside the rear windows read as window too. */
const BLACK_PANELS = new Set(['skoda_rally']);
/** Cars with one pane over the door pillar: the black pillar right behind it is drawn. */
const HIDDEN_PILLAR = new Set(['bimmer_m3']);

const browser = await (
  await chromium()
).launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});

/** In the page: load the car and look at it from its left side (nose to the left). Returns the SVG path (cm, ground = 0). */
async function trace({ id, openWindow, blackPanels, hiddenPillar }) {
  const CELL = 0.006;
  const GAP = 0.03;
  /** Cells: the least roof and pillar round a window. */
  const FRAME = 6;
  const show = window.__rallyMenu.showroom;
  show.setCar(id, 0);
  await show.model.ready;
  const car = show.model.root;
  car.updateMatrixWorld(true);
  const inv = car.matrixWorld.clone().invert();
  const tris = [];
  const wheels = [];
  car.traverseVisible((o) => {
    // (what only casts a shadow is drawn elsewhere: car-shadow.ts moves the windows' along the sun's rays)
    if (!o.isMesh || / shadow$/.test(o.name)) return;
    const pos = o.geometry.attributes.position;
    if (!pos) return;
    const m = inv.clone().multiply(o.matrixWorld);
    if (o.isInstancedMesh) {
      if (!/^tyre-/.test([].concat(o.material)[0].name)) return;
      let r = 0;
      for (let i = 0; i < pos.count; i++)
        r = Math.max(r, Math.hypot(pos.getY(i), pos.getZ(i)));
      for (let i = 0; i < o.count; i++) {
        const e = o.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
        const v = o.position.clone().set(e[12], e[13], e[14]).applyMatrix4(m);
        if (v.x > 0 && !wheels.some((w) => Math.abs(w.u + v.z) < 0.1))
          wheels.push({ u: -v.z, y: v.y, r });
      }
      return;
    }
    const v = o.position.clone();
    const p = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      p.set([-v.z, v.y, v.x], i * 3);
    }
    const idx = o.geometry.index;
    tris.push({
      p,
      idx,
      n: (idx ?? pos).count,
      glass: o.children.some((c) => c.name === 'glass shadow'),
      black: blackPanels && o.userData.partName === 'trim',
      pillar: hiddenPillar && o.userData.partName === 'trim',
      inside: /^(interior|cage|rubber|steel|flagred)/.test(o.userData.partName),
    });
  });
  let [u0, u1, y1] = [Infinity, -Infinity, 0];
  for (const { p } of tris)
    for (let i = 0; i < p.length; i += 3) {
      u0 = Math.min(u0, p[i]);
      u1 = Math.max(u1, p[i]);
      y1 = Math.max(y1, p[i + 1]);
    }
  const ground = Math.min(...wheels.map((w) => w.y - w.r));
  u0 -= 6 * CELL;
  const W = Math.ceil((u1 - u0) / CELL) + 6;
  const H = Math.ceil((y1 - ground) / CELL) + 12;
  const depth = new Float32Array(W * H).fill(-Infinity);
  const kind = new Uint8Array(W * H);
  const behind = new Float32Array(W * H).fill(-Infinity);
  for (const { p, idx, n, glass, inside, black, pillar } of tris)
    for (let t = 0; t < n; t += 3) {
      const q = [0, 1, 2].map((k) => (idx ? idx.getX(t + k) : t + k) * 3);
      const X = q.map((i) => (p[i] - u0) / CELL);
      const Y = q.map((i) => (p[i + 1] - ground) / CELL + 6);
      const Z = q.map((i) => p[i + 2] + (glass ? 0.004 : 0));
      const d = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]);
      if (Math.abs(d) < 1e-9) continue;
      const jEnd = Math.min(H - 1, Math.max(...Y));
      const iEnd = Math.min(W - 1, Math.max(...X));
      for (let j = Math.max(0, Math.ceil(Math.min(...Y))); j <= jEnd; j++)
        for (let i = Math.max(0, Math.ceil(Math.min(...X))); i <= iEnd; i++) {
          const a = ((X[1] - i) * (Y[2] - j) - (X[2] - i) * (Y[1] - j)) / d;
          const b = ((X[2] - i) * (Y[0] - j) - (X[0] - i) * (Y[2] - j)) / d;
          const c = 1 - a - b;
          if (a < -1e-6 || b < -1e-6 || c < -1e-6) continue;
          const z = a * Z[0] + b * Z[1] + c * Z[2];
          const k = j * W + i;
          if (pillar) behind[k] = Math.max(behind[k], z);
          if (z <= depth[k]) continue;
          depth[k] = z;
          kind[k] = glass ? 2 : inside ? 3 : black ? 4 : 1;
        }
    }

  const morph = (src, r, grow) => {
    const pass = (s, step, len, lines, stride) => {
      const o = new Uint8Array(s.length);
      for (let l = 0; l < lines; l++)
        for (let i = 0; i < len; i++) {
          let v = grow ? 0 : 1;
          for (let d = -r; d <= r; d++) {
            const x = i + d;
            const c = x < 0 || x >= len ? 0 : s[l * stride + x * step];
            if (grow ? c : !c) {
              v = grow ? 1 : 0;
              break;
            }
          }
          o[l * stride + i * step] = v;
        }
      return o;
    };
    return pass(pass(src, 1, W, H, W), W, H, W, 1);
  };
  const open = (m, r) => morph(morph(m, r, false), r, true);
  const close = (m, r) => morph(morph(m, r, true), r, false);
  // The car's outline without the aerial, filled: `out` = what the background reaches from the picture's edge.
  const cover = open(
    close(
      kind.map((k) => (k ? 1 : 0)),
      3,
    ),
    1,
  );
  const out = new Uint8Array(W * H);
  const todo = [0];
  while (todo.length) {
    const k = todo.pop();
    if (out[k] || cover[k]) continue;
    out[k] = 1;
    const i = k % W;
    if (i) todo.push(k - 1);
    if (i < W - 1) todo.push(k + 1);
    if (k >= W) todo.push(k - W);
    if (k < W * (H - 1)) todo.push(k + W);
  }
  const solid = out.map((v) => (v ? 0 : 1));
  // The windows: glass, or (open, with a net) a view right through the car or of the cabin, no lower than the glass.
  let low = H;
  kind.forEach((k, i) => {
    if (k === 2) low = Math.min(low, Math.floor(i / W));
  });
  const clear = kind.map((k, i) => {
    if (k === 2 && depth[i] - behind[i] < 0.04) return 0;
    if (k === 2 || (!k && solid[i])) return 1;
    if (k === 4 && i >= low * W && u0 + (i % W) * CELL > 0) return 1;
    return openWindow && i >= low * W && (k === 3 || depth[i] < 0.25) ? 1 : 0;
  });
  // A frame stays round them: the windscreen, seen from its edge, would take a bite out of the outline.
  const frame = morph(solid, FRAME, false);
  const panes = open(
    close(clear, 2).map((v, i) => (v && frame[i] ? 1 : 0)),
    4,
  );
  const mask = solid.map((v, i) => (v && !panes[i] ? 1 : 0));
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++)
      for (const w of wheels) {
        const du = u0 + i * CELL - w.u;
        const dy = ground + (j - 6) * CELL - w.y;
        const R = w.r + GAP;
        if (dy < 0 ? Math.abs(du) < R : Math.hypot(du, dy) < R)
          mask[j * W + i] = 0;
      }

  // Outlines: walk the cell edges between in and out (in on the left), then simplify.
  const on = (i, j) => i >= 0 && j >= 0 && i < W && j < H && mask[j * W + i];
  const next = new Map();
  const edge = (a, b, c, d) => {
    const k = `${a},${b}`;
    if (!next.has(k)) next.set(k, []);
    next.get(k).push([c, d]);
  };
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      if (!on(i, j)) continue;
      if (!on(i, j - 1)) edge(i, j, i + 1, j);
      if (!on(i + 1, j)) edge(i + 1, j, i + 1, j + 1);
      if (!on(i, j + 1)) edge(i + 1, j + 1, i, j + 1);
      if (!on(i - 1, j)) edge(i, j + 1, i, j);
    }
  const simplify = (pts, eps) => {
    if (pts.length < 3) return pts;
    const [a, b] = [pts[0], pts.at(-1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let [best, far] = [0, 0];
    pts.forEach((p, i) => {
      const d = len
        ? Math.abs(
            (b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1]),
          ) / len
        : Math.hypot(p[0] - a[0], p[1] - a[1]);
      if (d > far) [best, far] = [i, d];
    });
    if (far <= eps) return [a, b];
    return [
      ...simplify(pts.slice(0, best + 1), eps).slice(0, -1),
      ...simplify(pts.slice(best), eps),
    ];
  };
  const mid = (u0 + u1) / 2 / 0.01;
  const cm = (v) => Math.round(v * 2) / 2;
  let d = '';
  while (next.size) {
    const start = next.keys().next().value;
    const loop = [start.split(',').map(Number)];
    for (let k = start; next.has(k);) {
      const to = next.get(k);
      const p = to.pop();
      if (!to.length) next.delete(k);
      loop.push(p);
      k = p.join();
      if (k === start) break;
    }
    let area = 0;
    for (let i = 1; i < loop.length; i++)
      area += loop[i - 1][0] * loop[i][1] - loop[i][0] * loop[i - 1][1];
    if (Math.abs(area / 2) * CELL * CELL < 0.03) continue;
    const pts = simplify(loop, 1.2).slice(0, -1);
    d += `M${pts.map(([i, j]) => `${cm((u0 + (i - 0.5) * CELL) * 100 - mid)} ${cm(-(j - 6.5) * CELL * 100)}`).join('L')}Z`;
  }
  const ring = (x, y, r) =>
    `M${cm(x - r)} ${cm(y)}a${cm(r)} ${cm(r)} 0 1 0 ${2 * cm(r)} 0a${cm(r)} ${cm(r)} 0 1 0 ${-2 * cm(r)} 0Z`;
  for (const w of wheels) {
    const [x, y, r] = [w.u * 100 - mid, -(w.y - ground) * 100, w.r * 100];
    d += ring(x, y, r) + ring(x, y, r * 0.64);
  }
  return d;
}

const done = existsSync(out)
  ? Object.fromEntries(
      [...readFileSync(out, 'utf8').matchAll(/^\s+(\w+):\s+'([^']+)'/gm)].map(
        (m) => [m[1], m[2]],
      ),
    )
  : {};
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 200 } });
  await page.goto(`${base}/games/rally/?mute=1&quality=low&renderer=webgl`);
  await page.waitForFunction(() => window.__rallyMenu, null, {
    timeout: 90000,
  });
  for (const id of ids) {
    done[id] = await page.evaluate(trace, {
      id,
      openWindow: OPEN_WINDOW.has(id),
      blackPanels: BLACK_PANELS.has(id),
      hiddenPillar: HIDDEN_PILLAR.has(id),
    });
    console.log(`${id}: ${done[id].length} characters`);
  }
} finally {
  await browser.close();
}
const text = `/**
 * Side silhouette of every car, an SVG path in cm (nose to the left, 0 = middle of the car and the ground, up = minus; fill rule
 * \`evenodd\`). Baked from the models, do not edit by hand: \`node scripts/rally/car-silhouettes.mjs <car id>\`.
 */
export const CAR_SILHOUETTES: Record<string, string> = {
${all
  .filter((id) => done[id])
  .map((id) => `${id}: '${done[id]}',`)
  .join('\n')}
};
`;
writeFileSync(
  out,
  await format(text, { ...(await resolveConfig(out)), parser: 'typescript' }),
);
console.log(path.relative(root, out));
