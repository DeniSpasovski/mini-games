import { describe, expect, it } from '@rstest/core';
import { DirectionalLight, SpotLight } from 'three';
import * as TSL from 'three/tsl';
import type { LightingModel, NodeMaterial } from 'three/webgpu';
import { dressModel } from '../../src/games/rally/engine/gpu/lights';

// A lamp's light is worked out inside an `If` (engine/gpu/lights.ts). A sum first used in there starts from 0 in every
// lamp's block, so with no sun before the lamps (heavy rain) the picture had no lamp light: the sums start before it.

type Step = { type?: string; targetNode?: unknown };
const { stack, setCurrentStack, getCurrentStack, vec3 } =
  TSL as unknown as Record<string, (...a: unknown[]) => unknown>;

function lit(light: object, coat: boolean) {
  const sum = () => (vec3() as { toVar(): unknown }).toVar();
  const reflectedLight = { directDiffuse: sum(), directSpecular: sum() };
  let drawn = 0;
  const model = {
    direct: () => void drawn++,
    indirect: () => {},
    clearcoatSpecularDirect: coat ? sum() : null,
  };
  const own = stack() as { nodes: Step[] };
  const before = getCurrentStack();
  setCurrentStack(own);
  dressModel(model as unknown as LightingModel, {} as NodeMaterial);
  (model.direct as (...a: unknown[]) => void)(
    { lightNode: { light }, lightColor: vec3(1), reflectedLight },
    {},
  );
  setCurrentStack(before);
  const at = own.nodes.findIndex((n) => n.type === 'ConditionalNode');
  const started = own.nodes.slice(0, at < 0 ? 0 : at).map((n) => n.targetNode);
  return { model, reflectedLight, at, started, drawn };
}

describe('lamps on the graphics card', () => {
  it('starts every light sum before the lamp’s own block', () => {
    const l = lit(new SpotLight(), true);
    expect(l.at).toBeGreaterThan(0);
    for (const sum of [
      l.reflectedLight.directDiffuse,
      l.reflectedLight.directSpecular,
      l.model.clearcoatSpecularDirect,
    ])
      expect(l.started).toContain(sum);
  });

  it('leaves the sun as it is', () => {
    const l = lit(new DirectionalLight(), false);
    expect(l.at).toBe(-1);
    expect(l.drawn).toBe(1);
  });
});
