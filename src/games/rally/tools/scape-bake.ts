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
  /** Slices round the circle and their width (px). */
  slices: number;
  width: number;
  /** What stands near (the verge's grass, bushes), and the land behind it. */
  layers: Record<'near' | 'land', ScapeLayer>;
  /** The ground picture: half its side (m), its size (px), and how many pictures a side it is put together of. */
  ground: number;
  groundSize: number;
  tiles: number;
  /** From how high up (m): as near as the game draws a road in full. */
  above: number;
  /** How much wider than its part each is taken: on a slope the edges shift. */
  lap: number;
  /** The close-up of the road: its side (m) and size (px). */
  detail: number;
  detailSize: number;
}

/** A strip: what stands between these distances (m), its lowest and highest angle (deg), its slices' height (px). */
export interface ScapeLayer {
  near: number;
  far: number;
  low: number;
  high: number;
  height: number;
}

/** A camera and the size of its picture. */
interface Shot {
  cam: Camera;
  w: number;
  h: number;
  depth?: boolean;
  /** What of the scene is not in it. */
  without?: Object3D;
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

const rad = Math.PI / 180;
const game = (): Inner =>
  (window as unknown as { __rally: Inner }).__rally as Inner;

/** Pictures of the scene's light, all in one frame: RGBA half floats (bottom row first), alpha 0 = sky. */
async function shoot(
  shots: Shot[],
): Promise<{ px: Uint16Array; z?: Float32Array }[]> {
  const g = game();
  const r = g.renderer as typeof g.renderer & {
    backend?: { device?: GPUDevice };
  };
  const targets = shots.map(
    ({ w, h, depth }) =>
      new WebGLRenderTarget(w, h, {
        type: HalfFloatType,
        ...(depth ? { depthTexture: new DepthTexture(w, h, FloatType) } : {}),
      }),
  );
  const draw = r.render;
  let drawn = false;
  r.render = function (this: typeof r, scene: Object3D, c: Camera) {
    if (scene !== g.scene || c !== g.camera) return draw.call(r, scene, c);
    drawn = true;
    const was = r.getRenderTarget();
    shots.forEach(({ cam, without }, i) => {
      if (without) without.visible = false;
      r.setRenderTarget(targets[i]);
      draw.call(r, scene, cam);
      if (without) without.visible = true;
    });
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
  const out: { px: Uint16Array; z?: Float32Array }[] = [];
  for (const [i, { cam, w, h, depth }] of shots.entries()) {
    const t = targets[i];
    const px = await readPixels(r, t, 0, 0, w, h, new Uint16Array(w * h * 4));
    out.push({
      px,
      z: depth ? await depths(t.depthTexture!, cam, w, h) : undefined,
    });
    t.depthTexture?.dispose();
    t.dispose();
  }
  return out;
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

/**
 * Slices `i` and `i` + 1 of both strips, in one frame (a frame's shadows take longer than its pictures): level cameras,
 * their pictures from `low` to `high` degrees. Near, land, near, land.
 */
export async function slices(s: ScapeShot, i: number, depth: boolean) {
  const g = game();
  const half = Math.PI / s.slices;
  const y = g.world.heightAt(...s.at) + s.eye;
  const shots = [i, i + 1].flatMap((n) => {
    const yaw = (n + 0.5) * 2 * half;
    return (['near', 'land'] as const).map((name): Shot => {
      const { near, far, low, high, height } = s.layers[name];
      const cam = new PerspectiveCamera(60, 1, near, far);
      cam.position.set(s.at[0], y, s.at[1]);
      cam.lookAt(s.at[0] + Math.sin(yaw), y, s.at[1] + Math.cos(yaw));
      const t = Math.tan(half) * near;
      const k = near / Math.cos(half);
      const frustum = () =>
        cam.projectionMatrix.makePerspective(
          -t,
          t,
          Math.tan(high * rad) * k,
          Math.tan(low * rad) * k,
          near,
          far,
          g.camera.coordinateSystem,
        );
      cam.coordinateSystem = g.camera.coordinateSystem;
      frustum();
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      cam.updateProjectionMatrix = frustum;
      cam.updateMatrixWorld();
      // (the far hills are drawn whatever the camera's range)
      const without =
        name === 'near' ? g.scene.getObjectByName('horizon') : undefined;
      return { cam, w: s.width, h: height, depth, without };
    });
  });
  aim(g, shots[0].cam.position, (i + 1) * 2 * half);
  return (await shoot(shots)).map(({ px, z }) => ({
    px: b64(px),
    z: z && b64(z),
  }));
}

/** The game streams, culls and shades for its own camera: both slices wide. */
function aim(g: Inner, at: Vector3, yaw: number): void {
  g.rig.update = () => {
    const c = g.camera;
    c.position.copy(at);
    c.up.set(0, 1, 0);
    c.lookAt(at.x + Math.sin(yaw), at.y, at.z + Math.cos(yaw));
    c.fov = 90;
    c.near = 0.5;
    c.updateProjectionMatrix();
  };
  g.rig.update();
  g.grass?.fill(g.camera, 1e4, true);
  g.trees.updateNow(g.camera, at.clone());
}

/** A camera straight over x, z: `side` m of ground, image right = +X, image up = -Z. */
function over(g: Inner, x: number, z: number, side: number, up: number) {
  const y = g.world.heightAt(x, z);
  const fov = (2 * Math.atan(side / 2 / up)) / rad;
  const cam = new PerspectiveCamera(fov, 1, 0.3, up + 20);
  cam.coordinateSystem = g.camera.coordinateSystem;
  cam.up.set(0, 0, -1);
  cam.position.set(x, y + up, z);
  cam.lookAt(x, y, z);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  return cam;
}

/**
 * The ground under the car from above, in `tiles` x `tiles` pictures (from -X, -Z on), then the road beside the car from
 * close by: only the land, the road and what lies on it.
 */
export async function ground(s: ScapeShot, close?: [number, number][]) {
  const g = game();
  const [x, z] = s.at;
  aim(g, new Vector3(x, g.world.heightAt(x, z) + 3, z), 0);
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
  const side = (2 * s.ground) / s.tiles;
  const w = s.groundSize / s.tiles;
  const shots: Shot[] = [];
  for (let j = 0; j < s.tiles; j++)
    for (let i = 0; i < s.tiles; i++)
      shots.push({
        cam: over(
          g,
          x - s.ground + (i + 0.5) * side,
          z - s.ground + (j + 0.5) * side,
          side * s.lap,
          s.above,
        ),
        w,
        h: w,
      });
  for (const [cx, cz] of close ?? [])
    shots.push({
      cam: over(g, cx, cz, s.detail, 2.5),
      w: s.detailSize,
      h: s.detailSize,
    });
  const px = (await shoot(shots)).map((p) => b64(p.px));
  for (const o of hidden) o.visible = true;
  g.groundAO?.setStrength(1);
  return px;
}

/** Heights round the spot over its own (m): `n` x `n` over `half` m each way, rows from -Z to +Z. */
export function heights(
  s: Pick<ScapeShot, 'at'>,
  half: number,
  n: number,
): number[] {
  const { world } = game();
  const y = world.heightAt(...s.at);
  const on = (k: number) => ((2 * k) / (n - 1) - 1) * half;
  return Array.from(
    { length: n * n },
    (_, k) =>
      world.heightAt(s.at[0] + on(k % n), s.at[1] + on(Math.floor(k / n))) - y,
  );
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
