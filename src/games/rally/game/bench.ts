import './bench.css';
import { glOf, gpuBackend } from '../engine/gpu/switch';
import { gpuName } from '../engine/quality';
import { realFx } from '../engine/real-fx';
import gameManifest from '../game.json';
import { Autopilot } from './autopilot';
import {
  ALL,
  BENCH_STAGES,
  benchRow,
  benchText,
  type BenchSamples,
  type BenchStage,
} from './bench-table';
import { SWITCHES } from './perf-panel';
import type { RallyGame } from './rally-game';

/**
 * The speed test, `?bench=1`: the autopilot drives a stretch of Rattler, Vodno and The Jackie (`&stage=<id>`, `&spawn=<m>`:
 * one of them, or any other) as the device is set up, then the start of it again with one costly part switched off at a
 * time, and ends on a table to copy. Each stage is a page load of its own; the results wait in the tab's storage, so a
 * page the browser closed (a phone out of memory) goes on with the next stage. `quality`, `renderer`, `car`, `tod` and
 * `weather` in the address count as on any stage. Loaded only for that address: nothing of it reaches a player.
 */

/** Seconds: the drive that shows what a player gets, the one before it (shaders, Auto finding its scale), one without a part. */
const DRIVE = 20;
const SETTLE = 12;
const PART = 7;
/** Left out at the start of each (s): what was drawn before it still comes in. */
const SKIP = 0.5;
/** It starts rolling (m/s), or a short drive is all standing start. */
const ROLLING = 15;
/** Frames timed on their own, after some that only let the restart settle. */
const ALONE = 40;
const SETTLING = 20;
/** A stage that closed the page this often is left out. */
const TRIES = 2;

interface State {
  /** The address it began with. */
  search: string;
  at: number;
  tries: number;
  about: string[];
  stages: BenchStage[];
}
const KEY = 'rally.bench';

function load(): State | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as State | null;
  } catch {
    return null;
  }
}

let state: State;
const save = (): void => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // No storage: one stage at a time still works.
  }
};

/** The address of the stage it is at. */
function address(next: 'run' | '1'): string {
  const p = new URLSearchParams(state.search);
  if (next === 'run') {
    const { stage, from } = state.stages[state.at];
    p.set('stage', stage);
    p.set('spawn', String(from));
    p.set('mute', '1');
  }
  p.set('bench', next);
  return `${location.pathname}?${p}`;
}

/**
 * Before the page reads its address: which stage this load drives. False = every stage is done, only the table is left
 * (`showBench`).
 */
export function beginBench(): boolean {
  const search = new URLSearchParams(location.search);
  const kept = search.get('bench') === 'run' ? load() : null;
  if (kept) state = kept;
  else {
    const stage = search.get('stage');
    const from = Number(search.get('spawn'));
    const stages = stage
      ? [
          {
            stage,
            from:
              from || BENCH_STAGES.find((s) => s.stage === stage)?.from || 1000,
          },
        ]
      : BENCH_STAGES;
    state = {
      search: location.search,
      at: 0,
      tries: 0,
      about: [],
      stages: stages.map((s) => ({ ...s, parts: [] })),
    };
  }
  const now = state.stages[state.at];
  if (now && state.tries >= TRIES) {
    now.note = `The browser closed the page ${TRIES} times here: no more of this stage.`;
    state.at++;
    state.tries = 0;
  }
  if (state.at >= state.stages.length) {
    save();
    return false;
  }
  const s = state.stages[state.at];
  state.stages[state.at] = { stage: s.stage, from: s.from, parts: [] };
  state.tries++;
  save();
  // (a reload goes on from here)
  history.replaceState(history.state, '', address('run'));
  return true;
}

const wait = (s: number) => new Promise<void>((r) => setTimeout(r, s * 1000));
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));

/** What can be switched off live, without a shader to compile: a name and what it does, off and on. */
function partsOf(game: RallyGame): [string, (on: boolean) => void][] {
  const panel = (name: string, id: string): [string, (on: boolean) => void] => {
    const s = SWITCHES.find((x) => x.id === id)!;
    return [name, (on) => s.set(game, on)];
  };
  const sun = game.env.sun.shadow;
  const blades = () =>
    game.scene.traverse((o) => {
      if (o.name === 'plant blades' && o.type === 'Group') grass.push(o);
    });
  const grass: { visible: boolean }[] = [];
  const out: [string, (on: boolean) => void][] = [
    panel('no trees', 'trees'),
    [
      'no shadow drawing',
      (on) => {
        // (the near map stays as it is, the far one is left out)
        sun.autoUpdate = on;
        if (game.far) game.far.enabled = on;
      },
    ],
    [
      'no grass',
      (on) => {
        if (!grass.length) blades();
        for (const g of grass) g.visible = on;
        if (!grass.length)
          SWITCHES.find((x) => x.id === 'grass')!.set(game, on);
      },
    ],
    panel('no objects', 'objects'),
    panel('no car', 'car'),
  ];
  const fx = gpuBackend() ? game.post?.opts.real : undefined;
  if (fx) {
    const was = { ...fx };
    const off = (
      name: string,
      ...keys: (keyof ReturnType<typeof realFx>)[]
    ): [string, (on: boolean) => void] => [
      name,
      (on) => {
        for (const k of keys) fx[k] = on ? was[k] : 0;
      },
    ];
    out.push(
      off('no smoothing over time', 'taa'),
      off('no contact shade, rays', 'contact', 'rays', 'shade'),
      off('no bounce light', 'bounce'),
      off('no auto exposure', 'autoexp'),
      off('no lifted shade', 'local'),
    );
  }
  const scale = game.drawnScale;
  out.push([
    'half of the pixels',
    (on) => game.holdScale(on ? scale : scale * Math.SQRT1_2),
  ]);
  return out;
}

/** Runs the stage this page loaded, then goes on to the next page. `leave` opens it. */
export async function runBench(
  game: RallyGame,
  root: HTMLElement,
  leave: (url: string) => void,
): Promise<void> {
  const s = state.stages[state.at];
  s.loadS = game.loadMs / 1000;
  const r = game.renderer;
  const size = () => {
    const c = r.domElement;
    return `${c.width} x ${c.height}`;
  };
  const { settings, quality } = game.opts;
  state.about = [
    `Gravel Rally ${gameManifest.version} speed test, ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
    `${gpuName(glOf(r)) || 'graphics card not named'}, ${gpuBackend() ? 'WebGPU' : 'WebGL'}`,
    `${quality.name}, object distance ${settings.objectDistance}, frame limit ${settings.frameLimit}, ${devicePixelRatio} pixels a point, ${navigator.hardwareConcurrency} threads`,
    navigator.userAgent,
  ];
  const plate = document.createElement('div');
  plate.className = 'bench-plate';
  plate.innerHTML = `<b></b><span></span><button class="menu-btn">Stop</button>`;
  root.append(plate);
  const [title, text] = [...plate.children] as HTMLElement[];
  title.textContent = `Speed test ${state.at + 1} / ${state.stages.length}`;
  let stopped = false;
  plate.querySelector('button')!.onclick = () => {
    stopped = true;
    text.textContent = 'stopping';
  };
  // The screen stays on (where the browser can).
  const awake = () =>
    void navigator.wakeLock?.request('screen').catch(() => {});
  awake();
  let left = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) left = true;
    else awake();
  });
  // (each drive starts as a restart does, everything there loaded, but without its loading screen)
  game.restartLoad = { begin() {}, progress() {}, end() {} };

  /** One drive from the start of the stretch: again from there if the page was hidden or paused meanwhile. */
  const drive = async (
    says: string,
    seconds: number,
    alone: boolean,
  ): Promise<BenchSamples & { metres: number; low: number }> => {
    for (;;) {
      const out: BenchSamples = { gaps: [], page: [], graphics: [], alone: [] };
      let low = 1;
      let broken = false;
      left = false;
      if (!stopped) text.textContent = `${s.stage}: ${says}`;
      await game.restart();
      if (alone && !stopped) {
        game.stop();
        // (the loop's last frame is still asked for: let it pass, or `start` makes a second loop beside it)
        await nextFrame();
        for (let i = -SETTLING; i < ALONE; i++) {
          const ms = await game.frameAlone();
          if (i >= 0) out.alone.push(ms);
        }
        game.start();
      }
      const v = game.vehicle;
      const pilot = new Autopilot(game.world.stageRoad);
      pilot.reset(s.from);
      game.autopilot = pilot;
      v.velocity.copy(v.forward).multiplyScalar(ROLLING);
      for (const w of v.wheels) w.omega = ROLLING / w.radius;
      const begun = performance.now() + SKIP * 1000;
      let last = Number.NaN;
      game.meter = {
        frame: (start, page) => {
          if (left || game.paused) broken = true;
          low = Math.min(low, game.drawnScale);
          if (start >= begun) {
            if (last) out.gaps.push(start - last);
            out.page.push(page);
          }
          last = start;
        },
        graphics: (ms) => {
          if (performance.now() >= begun) out.graphics.push(ms);
        },
      };
      for (let t = 0; t < seconds + SKIP && !stopped && !broken; t += 0.25) {
        await wait(0.25);
        if (left) broken = true;
      }
      game.meter = undefined;
      game.autopilot = undefined;
      if (!broken || stopped)
        return { ...out, metres: Math.round(pilot.along - s.from), low };
      text.textContent = 'waiting for the page to be in view again';
      while ((document.hidden || game.paused) && !stopped) await wait(0.5);
    }
  };

  await drive('getting ready. Leave the screen on', SETTLE, false);
  const played = stopped ? null : await drive('as it is played', DRIVE, true);
  if (played && !stopped) {
    s.drive = benchRow(ALL, played);
    s.metres = played.metres;
    s.canvas = size();
    s.scale = {
      low: played.low,
      last: game.drawnScale,
      auto: settings.renderScale === 'auto',
    };
    save();
    game.holdScale(game.drawnScale);
    const parts = partsOf(game);
    const rows = [
      ...parts.slice(0, parts.length >> 1),
      null,
      ...parts.slice(parts.length >> 1),
    ];
    for (const [i, part] of [null, ...rows, null].entries()) {
      if (stopped) break;
      const name = part?.[0] ?? ALL;
      part?.[1](false);
      const says = `${name}, ${i + 1} of ${rows.length + 2}`;
      const got = await drive(says, PART, true);
      part?.[1](true);
      if (!stopped) s.parts.push(benchRow(name, got));
      save();
    }
  }
  if (stopped) {
    s.note = 'Stopped here.';
    for (const x of state.stages.slice(state.at + 1)) x.note = 'Not driven.';
    state.at = state.stages.length;
  } else state.at++;
  state.tries = 0;
  save();
  plate.remove();
  if (state.at < state.stages.length) return leave(address('run'));
  game.stop();
  showBench(root, leave);
}

/** The table, with a button that copies it. */
export function showBench(
  root: HTMLElement,
  leave: (url: string) => void,
): void {
  const text = benchText(state.about, state.stages);
  const el = document.createElement('div');
  el.className = 'overlay bench';
  el.innerHTML = `<div class="box"><h2>Speed test</h2><pre tabindex="0"></pre><div class="bench-buttons">
    <button class="menu-btn primary" data-a="copy">Copy the table</button>
    <button class="menu-btn" data-a="again">Run again</button>
    <button class="menu-btn" data-a="menu">Main menu</button></div></div>`;
  const table = el.querySelector('pre')!;
  table.textContent = text;
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    if (b?.dataset.a === 'copy')
      void copy(text, table).then((ok) => {
        b.textContent = ok ? 'Copied' : 'Selected: copy it by hand';
      });
    if (b?.dataset.a === 'again') leave(address('1'));
    if (b?.dataset.a === 'menu') leave(location.pathname);
  });
  root.append(el);
  console.info(text);
}

/** True once `text` is on the clipboard; a page without one (plain http) is left with `el` selected. */
async function copy(text: string, el: HTMLElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    getSelection()?.selectAllChildren(el);
    return document.execCommand('copy');
  }
}
