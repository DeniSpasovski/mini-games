/**
 * Shader grass (every WebGPU page; WebGL has the scattered grass cards): the short grass is drawn by the ground's own
 * shader (engine/gpu/turf.ts near the camera, sward.ts further out), and no grass cards are scattered. The tall grass-like
 * plants (meadow, wheat, reeds) stand up from the ground: world/shader-plants.ts.
 */
import { gpuBackend } from '../engine/gpu/switch';
import type { ScatterRule } from '../maps/shared/types';

let told: boolean | null = null;

/** Does this page draw shader grass? Known once its renderer has started (`prepareRenderer`), before any world is built. */
export function shaderGrass(): boolean {
  return told ?? gpuBackend() !== null;
}

/** The terrain worker draws nothing itself: its page tells it. */
export function tellShaderGrass(on: boolean): void {
  told = on;
}

export type PlantKind = 'tall' | 'crop' | 'reed' | 'low';
/** Mean height (m) of the grass assets at scale 1. */
const HEIGHT: Record<string, number> = {
  tall_grass: 0.9,
  dry_grass: 0.57,
  grass_tuft: 0.46,
  spring_grass: 0.4,
};
const REEDS = /^(reeds|cattails)(_|$)/;

/** What a detail rule grows as a shader plant (undefined: it stays cards, or the ground's own turf and low tufts). */
export function plantKind(rule: ScatterRule): PlantKind | undefined {
  if (!rule.detail) return undefined;
  if (/^(green_)?wheat(_block)?$/.test(rule.asset)) return 'crop';
  // (a ditch's reeds belong to its reed bed, world/reed-bed.ts)
  if (REEDS.test(rule.asset)) return rule.channelDist ? undefined : 'reed';
  if (rule.asset === 'tall_grass') return 'tall';
  if (rule.asset in HEIGHT && rule.scale[1] >= 1.8) return 'tall';
  return undefined;
}

/** Mean height (m) of a rule's plants. */
export function plantHeight(rule: ScatterRule): number {
  const s = (rule.scale[0] + rule.scale[1]) / 2;
  if (REEDS.test(rule.asset))
    return (rule.asset.endsWith('_young') ? 1 : 2) * s;
  return (HEIGHT[rule.asset] ?? 1) * s;
}
