import { WebGLRenderer, type WebGLRendererParameters } from 'three';
import type { Recipes } from './picture';
import { RENDERER } from './switch';

/**
 * Renderers for the games on `picture.ts`. A WebGPU device starts asynchronously, the games make their renderer in a
 * constructor: a page awaits `prepareRenderer` first, `newRenderer` then hands out what it started.
 */
const ready: WebGLRenderer[] = [];

/** `recipes`: the game's counterparts of its patched materials, loaded only when the page asks for WebGPU. */
export async function prepareRenderer(
  options: WebGLRendererParameters,
  recipes: () => Promise<{ RECIPES: Recipes }>,
): Promise<void> {
  if (RENDERER === 'webgl') return;
  const [picture, own] = await Promise.all([import('./picture'), recipes()]);
  ready.push(await picture.start(options, own.RECIPES));
}

export const newRenderer = (options: WebGLRendererParameters): WebGLRenderer =>
  ready.shift() ?? new WebGLRenderer(options);
