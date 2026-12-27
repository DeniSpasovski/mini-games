import {
  PMREMGenerator,
  WebGLRenderer,
  type WebGLRendererParameters,
} from 'three';
import type { Recipes } from './picture';
import { isGpu, RENDERER } from './switch';

/**
 * Renderers for the games on `picture.ts`. A WebGPU device starts asynchronously, the games make their renderer in a
 * constructor: a page awaits `prepareRenderer` first, `newRenderer` then hands out what it started.
 */
const ready: WebGLRenderer[] = [];
let gpu: typeof import('./picture') | null = null;

type Load = () => Promise<{ RECIPES: Recipes }>;

/** `recipes`: the game's counterparts of its patched materials, loaded only when the page asks for WebGPU. */
export async function prepareRenderer(
  options: WebGLRendererParameters,
  recipes: Load,
): Promise<void> {
  if (RENDERER === 'webgl') return;
  ready.push(await startGpu(options, recipes));
}

/** A `WebGPURenderer` of its own (a small canvas beside the game's). */
export async function startGpu(
  options: WebGLRendererParameters,
  recipes: Load,
): Promise<WebGLRenderer> {
  const [picture, own] = await Promise.all([import('./picture'), recipes()]);
  gpu = picture;
  return picture.start(options, own.RECIPES);
}

/** An environment map prefilter for either renderer. */
export const newPmrem = (renderer: WebGLRenderer): PMREMGenerator =>
  isGpu(renderer) ? gpu!.newPmrem(renderer) : new PMREMGenerator(renderer);

/** `draw` with every shader it needs: a picture that is kept must not miss an object whose shader is still compiling. */
export const drawWhole = (draw: () => void): void =>
  gpu ? gpu.compileNow(draw) : draw();

export const newRenderer = (options: WebGLRendererParameters): WebGLRenderer =>
  ready.shift() ?? new WebGLRenderer(options);
