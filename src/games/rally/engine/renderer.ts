import {
  ACESFilmicToneMapping,
  PCFShadowMap,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { setTreeFoliageAntialias } from '../trees/materials';
import { setFoliageAntialias } from './materials';
import { freeContext, gpuBackend, noteLostDevice } from './gpu/switch';
import type { QualitySettings } from './quality';

/**
 * An opaque canvas (three always asks for one with alpha): the soft edges of alpha-to-coverage leaves and grass left
 * see-through pixels in it, which a saved picture (photo mode, screenshots) showed as dark specks.
 */
function webglRenderer(antialias: boolean): WebGLRenderer {
  const canvas = document.createElement('canvas');
  const powerPreference = 'high-performance';
  return new WebGLRenderer({
    canvas,
    // None: three tries itself and reports the error.
    context:
      canvas.getContext('webgl2', {
        alpha: false,
        antialias,
        powerPreference,
      }) ?? undefined,
    antialias,
    powerPreference,
  });
}

/** Shared renderer setup for the game and every debug page (same look everywhere). */
export function createRenderer(
  container: HTMLElement,
  quality: QualitySettings,
): WebGLRenderer {
  const renderer =
    gpuBackend()?.newRenderer(quality.antialias) ??
    webglRenderer(quality.antialias);
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, quality.maxPixelRatio),
  );
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // MSAA on -> alpha-to-coverage on the grass / leaf cards.
  setFoliageAntialias(quality.antialias);
  setTreeFoliageAntialias(quality.antialias);
  renderer.domElement.style.display = 'block';
  container.append(renderer.domElement);

  const resize = () => {
    const fixed = fixedSizes.get(renderer);
    const w = fixed?.w ?? (container.clientWidth || window.innerWidth);
    const h = fixed?.h ?? (container.clientHeight || window.innerHeight);
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.dispatchEvent(
      new CustomEvent('resized', { detail: { w, h } }),
    );
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  observers.set(renderer, observer);
  resizers.set(renderer, resize);
  resize();
  return renderer;
}

const resizers = new WeakMap<WebGLRenderer, () => void>();
const observers = new WeakMap<WebGLRenderer, ResizeObserver>();
/** Renderers given up on purpose (their `forceContextLoss` is no loss to recover from). */
const disposed = new WeakSet<WebGLRenderer>();

/** The end of a `createRenderer` renderer: stops following the container's size, frees the context, drops the canvas. */
export function disposeRenderer(renderer: WebGLRenderer): void {
  observers.get(renderer)?.disconnect();
  observers.delete(renderer);
  resizers.delete(renderer);
  disposed.add(renderer);
  renderer.dispose();
  freeContext(renderer);
  renderer.domElement.remove();
}

/**
 * A lost WebGL context (driver reset, GPU process crash): three keeps the context restorable (`preventDefault`) and
 * re-uploads buffers, textures and programs, but whatever was drawn into a render target (impostor and crop card
 * atlases, env maps, far shadow, ground occlusion) comes back empty. So `lost` stops the page, and `restore` (once the
 * context is back, or after `RESTORE_WAIT_MS`) rebuilds it: the pages reload, their URL holds the state.
 */
export function onContextLoss(
  renderer: WebGLRenderer,
  lost: () => void,
  restore: () => void,
): void {
  const canvas = renderer.domElement;
  let timer = 0;
  const again = () => {
    canvas.removeEventListener('webglcontextrestored', again);
    clearTimeout(timer);
    restore();
  };
  // A lost WebGPU device never comes back (three does not tell of one the page itself let go): the next page takes WebGL.
  const gpu = renderer as unknown as {
    backend?: { isWebGPUBackend?: boolean };
    onDeviceLost(info: unknown): void;
  };
  if (gpu.backend?.isWebGPUBackend) {
    const told = gpu.onDeviceLost;
    gpu.onDeviceLost = (info) => {
      told.call(gpu, info);
      if (disposed.has(renderer)) return;
      noteLostDevice();
      lost();
      window.setTimeout(restore, DEVICE_WAIT_MS);
    };
  }
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    if (disposed.has(renderer)) return;
    lost();
    canvas.addEventListener('webglcontextrestored', again);
    timer = window.setTimeout(again, RESTORE_WAIT_MS);
  });
}

/** The driver's time to recover before a page that lost its WebGPU device reloads (ms). */
const DEVICE_WAIT_MS = 1500;
/** Longest wait for a lost context to come back before the page reloads anyway (ms). */
const RESTORE_WAIT_MS = 5000;
const fixedSizes = new WeakMap<
  WebGLRenderer,
  { w: number; h: number; ratio: number }
>();

/**
 * Draw at exactly `w` x `h` pixels whatever the window (a replay export, game/replay/export.ts; the page shows it
 * stretched), or back to the window's size and pixel ratio (null). Cameras and post effects follow the 'resized' event.
 */
export function fixRenderSize(
  renderer: WebGLRenderer,
  size: { w: number; h: number } | null,
): void {
  const resize = resizers.get(renderer);
  if (!resize) return;
  const was = fixedSizes.get(renderer);
  if (size) {
    fixedSizes.set(renderer, {
      ...size,
      ratio: was?.ratio ?? renderer.getPixelRatio(),
    });
    renderer.setPixelRatio(1);
  } else {
    if (!was) return;
    fixedSizes.delete(renderer);
    renderer.setPixelRatio(was.ratio);
  }
  resize();
}

/** Keep a perspective camera's aspect in sync with the canvas. */
export function bindCameraAspect(
  renderer: WebGLRenderer,
  camera: { aspect: number; updateProjectionMatrix(): void },
): void {
  const update = () => {
    const c = renderer.domElement;
    camera.aspect = (c.width || 1) / (c.height || 1);
    camera.updateProjectionMatrix();
  };
  renderer.domElement.addEventListener('resized', update);
  update();
}
