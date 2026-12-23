import { describe, expect, it } from '@rstest/core';
import { SCREEN, shareScreen } from '../../src/games/rally/engine/gpu/output';

// The post effects' picture is drawn by the canvas's shaders and pipelines (engine/gpu/output.ts `shareScreen`): with
// keys of its own, all of them were built again the moment an effect or a lower render scale started.

describe('the target that holds the picture', () => {
  const r = {
    outputColorSpace: 'srgb',
    _renderContexts: {
      get: (t: object | null) => ({
        buildKey: `${t ? '1:1023:1009:true:false' : 'default'}-default-perspective`,
      }),
    },
    backend: {
      isWebGPUBackend: true,
      utils: {
        getPreferredCanvasFormat: () => 'bgra8unorm',
        getCurrentColorSpace: () => '',
      },
    },
  };
  shareScreen(r as never);

  it('has the keys of the canvas', () => {
    const key = (t: object | null) => r._renderContexts.get(t).buildKey;
    expect(key({ texture: { name: SCREEN } })).toBe(key(null));
    const space = r.backend.utils.getCurrentColorSpace as (c: object) => string;
    expect(space({ textures: [{ name: SCREEN }] })).toBe('srgb');
  });

  it('leaves other targets theirs', () => {
    expect(
      r._renderContexts.get({ texture: { name: 'light' } }).buildKey,
    ).toMatch(/^1:/);
    const space = r.backend.utils.getCurrentColorSpace as (c: object) => string;
    expect(space({ textures: [{ name: 'light' }] })).toBe('');
  });
});
