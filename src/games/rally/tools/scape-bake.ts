/**
 * DEV ONLY (scripts/rally/scapes.mjs drives it in a loaded stage page): takes what a stage's scape
 * (game/stage-scape.ts) is made of from the running game - the land round one spot of the road as a strip of slices all
 * round, and the ground under the car from above - each lit by the sky alone, then by the sun of every time of day
 * alone, plus its depth and the ground's heights. Raw numbers in scene light: scripts/rally/scape-pack.py makes the files.
 */
import {
  DepthTexture,
  type DirectionalLight,
  FloatType,
  HalfFloatType,
  PerspectiveCamera,
  SpotLight,
  Vector3,
  type Camera,
  type Object3D,
  type Scene,
  type Texture,
  WebGLRenderTarget,
} from 'three';
import { readPixels } from '../engine/gpu/transfer';
import { setInferredParams } from '../engine/url-param';
import { setPlants, setSkyProbe, worldUniforms } from '../engine/world-shading';
import { resolveGrade } from '../engine/grade';
import type { RallyGame } from '../game/rally-game';
import { TIMES_OF_DAY } from '../game/time-of-day';
import { isNightHour } from '../engine/night';
import { slotHour } from '../maps/shared/day-temperature';
import { getStage } from '../maps';

export interface ScapeShot {
  /** World x, z of the spot and the height of the eye over its ground (m). */
  at: [number, number];
  eye: number;
  /** Nothing nearer than this is in the strip (m): it is on the ground picture, or left out. */
  near: number;
  /** Slices round the circle and their size (px); the strip's lowest and highest angle (deg). */
  slices: number;
  width: number;
  height: number;
  low: number;
  high: number;
  /** The ground picture: half its side (m), and its size (px). */
  ground: number;
  groundSize: number;
  samples: number;
}

interface Inner {
  renderer: RallyGame['renderer'];
  scene: Scene;
  camera: PerspectiveCamera;
  env: RallyGame['env'];
  rig: { update: (...a: unknown[]) => void };
  frame(dt: number): void;
  model: { root: Object3D };
  post?: unknown;
  streamer: { group: Object3D };
  groundAO?: { setStrength(v: number): void };
  trees: { updateNow(c: PerspectiveCamera, at?: Vector3): void };
  grass?: {
    fill(c: PerspectiveCamera, ms: number, here?: boolean): boolean;
  };
  world: RallyGame['world'];
}

/** WebGPU's own flags (`GPUBufferUsage`, `GPUMapMode`), which the type check has no globals for. */
const MAP_READ = 1;
const COPY_DST = 8;
const MAP_MODE_READ = 1;

/** Past the last ridge of any map's horizon (m). */
const FAR = 40000;
const rad = Math.PI / 180;
const game = (): Inner =>
  (window as unknown as { __rally: Inner }).__rally as Inner;

/** One picture of the scene's light through `cam`: RGBA half floats (bottom row first), alpha 0 = sky. */
async function shoot(
  cam: Camera,
  w: number,
  h: number,
  samples: number,
  depth: boolean,
): Promise<{ px: Uint16Array; z?: Float32Array }> {
  const g = game();
  const r = g.renderer as typeof g.renderer & {
    backend?: { device?: GPUDevice };
  };
  const target = new WebGLRenderTarget(w, h, {
    type: HalfFloatType,
    samples: depth ? 0 : samples,
    ...(depth ? { depthTexture: new DepthTexture(w, h, FloatType) } : {}),
  });
  const draw = r.render;
  let drawn = false;
  r.render = function (this: typeof r, scene: Object3D, c: Camera) {
    if (scene !== g.scene || c !== g.camera) return draw.call(r, scene, c);
    drawn = true;
    const was = r.getRenderTarget();
    r.setRenderTarget(target);
    draw.call(r, scene, cam);
    r.setRenderTarget(was);
    return undefined;
  } as typeof r.render;
  // (WebGPU compiles a shader it has not met in the background and leaves its object out until the next frame)
  const count = () =>
    (window as unknown as { __compiled?: number }).__compiled ?? 0;
  try {
    for (let i = 0; i < 6; i++) {
      const before = count();
      g.frame(1e-4);
      await r.backend?.device?.queue.onSubmittedWorkDone();
      await new Promise((done) => setTimeout(done, 100));
      if (count() === before) break;
    }
  } finally {
    r.render = draw;
  }
  if (!drawn) throw new Error('scape: the frame drew no scene');
  const px = await readPixels(
    r,
    target,
    0,
    0,
    w,
    h,
    new Uint16Array(w * h * 4),
  );
  const z = depth ? await depths(target.depthTexture!, cam, w, h) : undefined;
  target.depthTexture?.dispose();
  target.dispose();
  return { px, z };
}

/** Distance along the view axis of every pixel (m), bottom row first. */
async function depths(
  t: Texture,
  cam: Camera,
  w: number,
  h: number,
): Promise<Float32Array> {
  const { backend } = game().renderer as unknown as {
    backend: {
      device: GPUDevice;
      get(t: Texture): { texture: GPUTexture };
    };
  };
  const { device } = backend;
  const row = Math.ceil((w * 4) / 256) * 256;
  const buffer = device.createBuffer({
    size: row * h,
    usage: COPY_DST | MAP_READ,
  });
  const e = device.createCommandEncoder();
  e.copyTextureToBuffer(
    { texture: backend.get(t).texture, aspect: 'depth-only' },
    { buffer, bytesPerRow: row },
    [w, h],
  );
  device.queue.submit([e.finish()]);
  await buffer.mapAsync(MAP_MODE_READ);
  const src = new Float32Array(buffer.getMappedRange());
  const out = new Float32Array(w * h);
  const p = cam.projectionMatrix.elements;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = src[(y * row) / 4 + x];
      out[(h - 1 - y) * w + x] = p[14] / (d + p[10]);
    }
  buffer.destroy();
  return out;
}

const b64 = (a: ArrayBufferView): string => {
  const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000)
    s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};

/** What is not the place: the car and everything on it, its dust, the lamps. */
function clearScene(g: Inner): void {
  g.model.root.visible = false;
  g.post = undefined;
  // (the car's contact patch shows itself again every frame)
  for (const o of [...g.scene.children]) {
    if (/contact/i.test(o.name)) o.removeFromParent();
    else if (/shadow|dust|beam|tyre/i.test(o.name)) o.visible = false;
  }
  g.scene.traverse((o) => {
    if ((o as SpotLight).isSpotLight) (o as SpotLight).intensity = 0;
  });
}

/** Sky light alone: as strong as the whole day's light, so that plants keep the colour they have in it (`setPlants`). */
function lightSky(g: Inner): void {
  const { env } = g;
  const sh = env.probe.sh.coefficients;
  env.sun.intensity = 0;
  setSkyProbe(sh, env.probe.intensity);
}
function lightSun(g: Inner): void {
  const { env } = g;
  env.probe.intensity = 0;
  // (what shines of the sky on a road or a wall is in the sky's picture)
  g.scene.environmentIntensity = 0;
  setSkyProbe(env.probe.sh.coefficients, 0);
  worldUniforms.wsProbeGain.value = 0;
}

export interface ScapeLight {
  sun: number[];
  /** The sun's light on a flat white floor, and the sky's (scene light x pi). */
  dir: number[];
  sky: number[];
}

/**
 * The stage at `hour`, standing still: no clouds' shadows, haze or wind. `sky` = its sky light alone, else its sun alone.
 */
export async function setLight(
  hour: number,
  sky: boolean,
  season: string,
): Promise<ScapeLight> {
  const g = game();
  setInferredParams({ tod: String(hour), season });
  g.env.relight();
  for (let i = 0; i < 400 && g.env.probe.intensity === 0; i++)
    await new Promise((r) => setTimeout(r, 25));
  clearScene(g);
  g.env.lightNeed = 0;
  g.env.sky.visible = false;
  g.scene.fog = null;
  g.scene.background = null;
  worldUniforms.wsCloud.value.x = 0;
  worldUniforms.wsFog.value.w = 0;
  worldUniforms.wsWind.value.z = 0;
  const { sun, probe } = g.env;
  const c = probe.sh.coefficients;
  const k = probe.intensity;
  const out: ScapeLight = {
    sun: [
      sun.color.r * sun.intensity,
      sun.color.g * sun.intensity,
      sun.color.b * sun.intensity,
    ],
    dir: g.env.sunDir.toArray(),
    // (the probe's light on a floor looking up: three's shGetIrradianceAt at (0, 1, 0))
    sky: (['x', 'y', 'z'] as const).map(
      (i) =>
        k *
        (c[0][i] * 0.886227 +
          2 * 0.511664 * c[1][i] -
          0.247708 * c[6][i] -
          0.429043 * c[8][i]),
    ),
  };
  setPlants(g.env.night ? null : 0.5, resolveGrade(null), 1);
  // (no shadow maps drawn for a sun that is off)
  g.scene.traverse((o) => {
    const { shadow } = o as DirectionalLight;
    if (!shadow) return;
    shadow.autoUpdate = !sky;
    shadow.needsUpdate = !sky;
  });
  (sky ? lightSky : lightSun)(g);
  return out;
}

/** Slice `i` of the strip: a level camera, its picture from `low` to `high` degrees. */
export async function slice(s: ScapeShot, i: number, depth: boolean) {
  const g = game();
  const half = Math.PI / s.slices;
  const yaw = (i + 0.5) * 2 * half;
  const y = g.world.heightAt(...s.at) + s.eye;
  const cam = new PerspectiveCamera(60, 1, s.near, FAR);
  cam.position.set(s.at[0], y, s.at[1]);
  cam.lookAt(s.at[0] + Math.sin(yaw), y, s.at[1] + Math.cos(yaw));
  const t = Math.tan(half) * s.near;
  const k = s.near / Math.cos(half);
  const lo = Math.tan(s.low * rad) * k;
  const hi = Math.tan(s.high * rad) * k;
  const frustum = () =>
    cam.projectionMatrix.makePerspective(
      -t,
      t,
      hi,
      lo,
      s.near,
      FAR,
      g.camera.coordinateSystem,
    );
  cam.coordinateSystem = g.camera.coordinateSystem;
  frustum();
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  cam.updateProjectionMatrix = frustum;
  cam.updateMatrixWorld();
  // The game streams, culls and shades for its own camera: the same view, a little wider.
  aim(g, cam.position, yaw, 2 * Math.atan(Math.max(hi, -lo, t) / s.near));
  const { px, z } = await shoot(cam, s.width, s.height, s.samples, depth);
  return { px: b64(px), z: z && b64(z), yaw, tan: [Math.tan(half), lo, hi, k] };
}

function aim(g: Inner, at: Vector3, yaw: number, fov: number): void {
  g.rig.update = () => {
    const c = g.camera;
    c.position.copy(at);
    c.up.set(0, 1, 0);
    c.lookAt(at.x + Math.sin(yaw), at.y, at.z + Math.cos(yaw));
    c.fov = Math.min(100, (fov / rad) * 1.1);
    c.near = 0.5;
    c.updateProjectionMatrix();
  };
  g.rig.update();
  g.grass?.fill(g.camera, 1e4, true);
  g.trees.updateNow(g.camera, at.clone());
}

/** The ground under the car from above: image right = +X, image up = -Z. Only the land, the road and what lies on it. */
export async function ground(s: ScapeShot) {
  const g = game();
  const [x, z] = s.at;
  const y = g.world.heightAt(x, z);
  // (from high up, near enough straight down all over)
  const cam = new PerspectiveCamera(
    (2 * Math.atan(s.ground / 150)) / rad,
    1,
    100,
    200,
  );
  cam.coordinateSystem = g.camera.coordinateSystem;
  cam.up.set(0, 0, -1);
  cam.position.set(x, y + 150, z);
  cam.lookAt(x, y, z);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  aim(g, new Vector3(x, y + 3, z), 0, 1);
  const hidden: Object3D[] = [];
  const hide = (o?: Object3D) => {
    if (o?.visible) {
      o.visible = false;
      hidden.push(o);
    }
  };
  for (const o of g.scene.children)
    if (/tree|forest|streamer|people|instances/i.test(o.name)) hide(o);
  hide(g.streamer.group);
  // (the dark round the feet of trees that are not in the picture)
  g.groundAO?.setStrength(0);
  const { px } = await shoot(cam, s.groundSize, s.groundSize, s.samples, false);
  for (const o of hidden) o.visible = true;
  g.groundAO?.setStrength(1);
  return b64(px);
}

/** Heights of the ground picture's square over the spot's own (m), `n` x `n`, rows from -Z to +Z. */
export function heights(s: ScapeShot, n: number): number[] {
  const { world } = game();
  const y = world.heightAt(...s.at);
  return Array.from({ length: n * n }, (_, k) => {
    const u = (k % n) / (n - 1);
    const v = Math.floor(k / n) / (n - 1);
    return (
      world.heightAt(
        s.at[0] + (2 * u - 1) * s.ground,
        s.at[1] + (2 * v - 1) * s.ground,
      ) - y
    );
  });
}

/** The hours the stage screen offers by day. */
export const dayHours = (stage: string): number[] =>
  TIMES_OF_DAY.map((t) => slotHour(getStage(stage), t)).filter(
    (h) => !isNightHour(h),
  );

/** The names of what is in the scene (to see what a shot may have to hide). */
export const names = (): string[] =>
  game().scene.children.map(
    (o) => `${o.type} ${o.name} ${o.visible ? '' : '(hidden)'}`,
  );
