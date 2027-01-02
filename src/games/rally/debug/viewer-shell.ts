import {
  BufferAttribute,
  GridHelper,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
} from 'three';
import { maxAnisotropy } from '../engine/gpu/switch';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DebugPanel, type PanelSection } from '../../../shared/debug-panel';
import '../game/ui-tokens.css';
import './viewer-shell.css';
import { StatsOverlay } from '../../../shared/stats-overlay';
import { bakeCropCards, setCropAntialias } from '../engine/crops';
import { setVineAntialias } from '../engine/vines';
import { Environment } from '../engine/environment';
import { LIGHTS_MIN_NEED } from '../engine/night';
import { setLampGlow } from '../engine/night-glow';
import { setStructureNight } from '../world/v2/mesh';
import {
  createPostFx,
  type PostEffects,
  postFxFromUrl,
} from '../engine/post-fx';
import { BLOOM_MIX, loadSettings } from '../game/settings';
import { loadQuality, type QualitySettings } from '../engine/quality';
import type { Season } from '../season';
import { groundTintFor } from '../maps/shared/season-map';
import { SPLAT_GRASS } from '../world/terrain-gen';
import { getTerrainMaterial, setGroundTint } from '../world/terrain-material';
import {
  bindCameraAspect,
  createRenderer,
  onContextLoss,
} from '../engine/renderer';
import { setTextureAnisotropy } from '../engine/textures';
import { groundDecoded } from '../engine/ground-textures';
import { testMap } from '../maps/test/map';
import { offeredWeathers, WEATHER_LABELS } from '../weather';
import { formatHour, slotFor, TIMES_OF_DAY } from '../game/time-of-day';
import type { EnvironmentDef } from '../maps/shared/types';

/**
 * Shared scaffolding for the rally tool pages: left DebugPanel in the Stage Board look (`viewer-shell.css`,
 * STYLEGUIDE.md -> Tool pages), renderer with the SAME lighting setup as the game, orbit camera, optional ground,
 * stats, the panel toggle and the Help section.
 */
export const TOOL_LINKS = [
  { label: 'Play', href: './' },
  { label: 'Map viewer', href: 'map-viewer.html' },
  { label: 'Car viewer', href: 'car-viewer.html' },
  { label: 'Assets', href: 'asset-debug.html' },
];

/**
 * URL params of a shareable camera (all tool pages): `cam=x,y,z` position, `look=x,y,z` orbit target,
 * `fov=<deg>` (0 = keep the page default), `clean=1` hides the panel. Spread into the page DEFAULTS.
 */
export const CAMERA_LINK_DEFAULTS = { cam: '', look: '', fov: 0, clean: false };
export type CameraLinkState = typeof CAMERA_LINK_DEFAULTS;

/** "x,y,z" -> numbers, or undefined when malformed. */
export function parseVec3(text: string): [number, number, number] | undefined {
  const v = text.split(',').map(Number);
  return v.length === 3 && v.every(Number.isFinite)
    ? (v as [number, number, number])
    : undefined;
}

const num3 = (n: number) => String(Math.round(n * 1000) / 1000);

/** The viewers' default hour of day (the test map's): an afternoon sun. */
export const VIEWER_HOUR = testMap.environment.timeOfDay!;

/** Mouse and panel keys of every orbit-camera tool page (`addHelp` puts the page's own keys after them). */
const ORBIT_KEYS: [string, string][] = [
  ['Left-drag', 'orbit'],
  ['Right-drag', 'pan'],
  ['Wheel', 'zoom'],
  ['H', 'hide / show the panel'],
  ['F3', 'stats'],
];

/**
 * A "Loading <what> ..." plate while a page builds what it shows: over the whole page before the shell exists (a map's
 * data), or over the view (`shell.panel.viewport`: a car's model, a tree's variants). Returns the function that removes it.
 */
export function showViewerLoading(
  text: string,
  parent: HTMLElement = document.body,
): () => void {
  document.body.classList.add('dp-body', 'rv-tool');
  const el = document.createElement('div');
  el.className = 'rv-loading';
  const box = document.createElement('div');
  box.textContent = text;
  el.append(box);
  parent.append(el);
  return () => el.remove();
}

export interface ShellOptions {
  title: string;
  ground?: boolean;
  env?: EnvironmentDef;
  far?: number;
  /** The ground's grass (default summer). */
  season?: Season;
  /** Half size of the sun's shadow box (m; default 12: tall trees need more). */
  shadowExtent?: number;
}

/**
 * The stages' own ground (scanned grass, `world/terrain-material.ts`) as one flat plane. The terrain shader reads the
 * surface per vertex: all grass (`splat`), no rubble or bank shade (`ground`).
 */
function grassGround(env: EnvironmentDef, season?: Season): Mesh {
  // (turned in the geometry: the terrain shader takes the normal as the world's)
  const g = new PlaneGeometry(800, 800).rotateX(-Math.PI / 2);
  const n = g.attributes.position.count;
  const splat = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) splat[i * 4 + SPLAT_GRASS] = 255;
  g.setAttribute('splat', new BufferAttribute(splat, 4, true));
  g.setAttribute('ground', new BufferAttribute(new Uint8Array(n * 2), 2, true));
  setGroundTint(season ? groundTintFor(env, season) : env.groundTint, season);
  const mesh = new Mesh(g, getTerrainMaterial());
  mesh.receiveShadow = true;
  return mesh;
}

export class ViewerShell {
  readonly panel: DebugPanel;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly renderer;
  readonly controls: OrbitControls;
  readonly env: Environment;
  readonly quality: QualitySettings;
  readonly stats: StatsOverlay;
  readonly ground?: Mesh;
  readonly grid: GridHelper;
  private callbacks: ((dt: number) => void)[] = [];
  /** While true the loop draws nothing (a page still building: its first frame would compile every shader on the main thread). */
  paused = false;
  private bloom?: PostEffects;
  envDef: EnvironmentDef;
  /**
   * Where the page's subject stands in the world (car viewer on a stage backdrop): camera links (`cam` / `look`) are in
   * its space. Identity = the world origin.
   */
  readonly frame = new Matrix4();

  constructor(opts: ShellOptions) {
    document.body.classList.add('rv-tool');
    this.panel = new DebugPanel({
      title: opts.title,
      links: TOOL_LINKS,
      rememberSections: `rally-tool-sections:${opts.title}`,
    });
    // The panel can always come back (H does the same); hidden on `clean=1` links (screenshots).
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'rv-toggle';
    toggle.textContent = 'Panel · H';
    toggle.addEventListener('click', () => DebugPanel.toggle());
    this.panel.viewport.append(toggle);
    const quality = (this.quality = loadQuality());
    this.renderer = createRenderer(this.panel.viewport, quality);
    // (the address holds the view)
    onContextLoss(
      this.renderer,
      () => {},
      () => location.reload(),
    );
    setCropAntialias(quality.antialias);
    setVineAntialias(quality.antialias);
    void bakeCropCards(this.renderer);
    setTextureAnisotropy(Math.min(8, maxAnisotropy(this.renderer)));
    this.camera = new PerspectiveCamera(45, 1, 0.05, opts.far ?? 3000);
    bindCameraAspect(this.renderer, this.camera);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.envDef = {
      ...(opts.env ?? testMap.environment),
      fogDensity: opts.env?.fogDensity ?? 0.006,
    };
    this.env = new Environment(this.scene, this.renderer, this.envDef, {
      ...quality,
      shadowExtent: opts.shadowExtent ?? 12,
    });
    this.stats = new StatsOverlay(this.renderer, this.panel.viewport, true);
    // The shared overlay on a glass plate (text sits on a plate, STYLEGUIDE.md).
    Object.assign(this.stats.el.style, {
      right: '10px',
      top: '10px',
      padding: '6px 10px',
      background: 'var(--ui-glass)',
      color: 'var(--ui-text-2)',
      borderLeft: '3px solid var(--ui-accent)',
      borderRadius: 'var(--ui-radius)',
      font: '12px/1.4 ui-monospace, Consolas, monospace',
    } satisfies Partial<CSSStyleDeclaration>);

    if (opts.ground !== false) {
      this.ground = grassGround(this.envDef, opts.season);
      this.scene.add(this.ground);
      // (the first frames draw it before the scans are in)
      void groundDecoded().then((maps) =>
        maps.forEach((t) => this.renderer.initTexture(t)),
      );
    }
    this.grid = new GridHelper(20, 20, 0x666666, 0x3a3a3a);
    this.grid.position.y = 0.005;
    this.grid.visible = false;
    this.scene.add(this.grid);

    let last = performance.now();
    const loop = (now: number) => {
      requestAnimationFrame(loop);
      if (this.paused) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.step(dt);
      this.stats.end();
    };
    requestAnimationFrame(loop);
  }

  /** One frame, `dt` s on (the loop's; picture scripts call it while `paused`). */
  step(dt: number): void {
    this.controls.update();
    for (const cb of this.callbacks) cb(dt);
    this.env.update(this.controls.target);
    this.env.follow(this.camera.position);
    if (this.bloom?.active) this.bloom.render();
    else this.renderer.render(this.scene, this.camera);
  }

  onFrame(cb: (dt: number) => void): void {
    this.callbacks.push(cb);
  }

  /**
   * Try another hour of day (the game's `?tod=`): night and dusk bring the moon, dark fog and `env.lightNeed`. The page
   * writes its own `tod` state to the URL first: the environment reads the URL before the map's hour.
   */
  setHour(hour: number): void {
    this.envDef.timeOfDay = hour;
    this.env.apply(this.envDef);
    // Lit signs and lamp lenses glow as in the game.
    setLampGlow(this.env.lightNeed >= LIGHTS_MIN_NEED ? this.env.lightNeed : 0);
    setStructureNight(this.env.lightNeed, this.env.weatherLook);
    this.bloom?.dispose();
    const settings = loadSettings();
    this.bloom =
      this.quality.name === 'high'
        ? createPostFx(
            this.renderer,
            this.scene,
            this.camera,
            this.quality.antialias,
            postFxFromUrl(
              this.env.lightNeed >= LIGHTS_MIN_NEED ? this.env.lightNeed : 0,
              BLOOM_MIX[settings.bloom],
              settings.ambientOcclusion,
            ),
          )
        : undefined;
    this.bloom?.setSun?.(this.env.sun);
  }

  /**
   * Apply `cam` / `look` / `fov` from the URL state (call after the page has framed its own default view);
   * `clean=1` hides the panel. Returns true when a free camera was applied.
   */
  applyCameraLink(state: CameraLinkState): boolean {
    if (state.clean) document.body.classList.add('dp-hidden', 'rv-clean');
    const p = parseVec3(state.cam);
    if (!p) return false;
    this.camera.position.set(...p).applyMatrix4(this.frame);
    const look = parseVec3(state.look);
    if (look) this.controls.target.set(...look).applyMatrix4(this.frame);
    if (state.fov > 0) {
      this.camera.fov = state.fov;
      this.camera.updateProjectionMatrix();
    }
    this.controls.update();
    return true;
  }

  /** Forget the shared camera (the page is about to frame something else). */
  static clearCameraLink(state: CameraLinkState): void {
    state.cam = '';
    state.look = '';
    state.fov = 0;
  }

  /**
   * "Copy camera link" button: writes the current orbit (position, target, fov - zoom is the distance) into
   * the URL params and copies the URL, so an exact view can be shared.
   */
  addCameraShare(
    section: PanelSection,
    state: CameraLinkState,
    sync: () => void,
  ): void {
    const label = 'Copy camera link';
    const btn = section.button(label, () => {
      const toFrame = this.frame.clone().invert();
      const c = this.camera.position.clone().applyMatrix4(toFrame);
      const t = this.controls.target.clone().applyMatrix4(toFrame);
      state.cam = [c.x, c.y, c.z].map(num3).join(',');
      state.look = [t.x, t.y, t.z].map(num3).join(',');
      state.fov = Math.round(this.camera.fov * 100) / 100;
      sync();
      const done = (ok: boolean) => {
        btn.textContent = ok
          ? 'Copied!'
          : 'Copy failed - link is in the URL bar';
        setTimeout(() => (btn.textContent = label), 1800);
      };
      // The async clipboard API is refused in some embedded panes / insecure origins: fall back to a
      // temporary textarea + execCommand.
      const legacyCopy = (): boolean => {
        const ta = document.createElement('textarea');
        ta.value = location.href;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.append(ta);
        ta.select();
        let ok: boolean;
        try {
          ok = document.execCommand('copy');
        } catch {
          ok = false;
        }
        ta.remove();
        return ok;
      };
      if (navigator.clipboard)
        navigator.clipboard.writeText(location.href).then(
          () => done(true),
          () => done(legacyCopy()),
        );
      else done(legacyCopy());
    });
  }

  /**
   * Weather and Time of day pickers (`?weather=`, `?tod=`, read by `Environment`). A weather change reloads the page (the
   * wet shading compiles into the shaders, as in the game); the hour changes live, then `onHour`. `own` = the page's
   * default: its `tod` value and the hour it means (none = fixed sun angles, no hour picker). Call after
   * `state.weather` is checked against `offeredWeathers()`.
   */
  addWeatherAndTime(
    section: PanelSection,
    state: { weather: string; tod: number },
    sync: () => void,
    own: { tod: number; hour: number } | undefined,
    onHour?: () => void,
  ): void {
    const weathers = offeredWeathers();
    if (weathers.length > 1)
      section.select(
        'Weather',
        state.weather,
        weathers.map((w) => ({ value: w, label: WEATHER_LABELS[w] })),
        (v) => {
          state.weather = v;
          sync();
          location.reload();
        },
      );
    if (!own) return;
    // The game's slots; the one nearest the page's own hour stands for that hour (as the stage screen, `slotFor`).
    const ownSlot = slotFor(own.hour).id;
    const options = TIMES_OF_DAY.map((t) =>
      t.id === ownSlot
        ? {
            value: String(own.tod),
            label: `${t.label} ${formatHour(own.hour)}`,
          }
        : { value: String(t.hour), label: `${t.label} ${formatHour(t.hour)}` },
    );
    if (!options.some((o) => o.value === String(state.tod)))
      options.push({ value: String(state.tod), label: formatHour(state.tod) });
    section.select('Time of day', String(state.tod), options, (v) => {
      state.tod = Number(v);
      // The environment reads `tod` from the URL before the map's hour: write it first.
      sync();
      this.setHour(state.tod === own.tod ? own.hour : state.tod);
      onHour?.();
    });
  }

  /** The Help section (closed): mouse and panel keys, then the page's own `[keys, what]` rows and notes. */
  addHelp(keys: [string, string][] = [], notes: string[] = []): PanelSection {
    const s = this.panel.section('Help', false);
    s.keys([...ORBIT_KEYS, ...keys]);
    for (const n of notes) s.note(n);
    return s;
  }

  /** Standard "Scene" section: sun, fog, ground, grid toggles (appended to `s` when the page has its own Scene section). */
  addSceneSection(
    open = false,
    s: PanelSection = this.panel.section('Scene', open),
  ): PanelSection {
    const apply = () => this.env.apply(this.envDef);
    s.slider(
      'Sun elevation',
      this.envDef.sunElevation,
      { min: 2, max: 89, step: 1 },
      (v) => {
        this.envDef.sunElevation = v;
        apply();
      },
    );
    s.slider(
      'Sun azimuth',
      this.envDef.sunAzimuth,
      { min: 0, max: 360, step: 1 },
      (v) => {
        this.envDef.sunAzimuth = v;
        apply();
      },
    );
    s.slider(
      'Exposure',
      this.envDef.exposure,
      { min: 0.2, max: 2, step: 0.05 },
      (v) => {
        this.envDef.exposure = v;
        apply();
      },
    );
    if (this.ground)
      s.checkbox('Ground', true, (v) => (this.ground!.visible = v));
    s.checkbox('Grid', false, (v) => (this.grid.visible = v));
    s.checkbox('Shadows', true, (v) => (this.env.sun.castShadow = v));
    return s;
  }
}
