import { expect, rs, test } from '@rstest/core';
import {
  gpuName,
  isIntegratedGpu,
  loadQuality,
  needsAutoQuality,
  qualityForFrameMs,
} from '../../src/games/rally/engine/quality';

test('integrated GPUs are told apart from discrete ones', () => {
  for (const n of [
    'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics, D3D11)',
    'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11, D3D11)',
    'ANGLE (AMD, AMD Radeon(TM) 780M Graphics, D3D11)',
    'ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics, D3D11)',
  ])
    expect(isIntegratedGpu(n)).toBe(true);
  for (const n of [
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Laptop GPU, D3D11)',
    'ANGLE (AMD, AMD Radeon RX 6600M, D3D11)',
    'ANGLE (Intel, Intel(R) Arc(TM) A750 Graphics, D3D11)',
    'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)',
    'Mali-G710',
    '',
  ])
    expect(isIntegratedGpu(n)).toBe(false);
});

test('an integrated GPU always starts on low', () => {
  expect(qualityForFrameMs(5, true)).toBe('low');
  expect(qualityForFrameMs(5)).toBe('high');
});

test('a page on WebGPU asks a WebGL context of its own for the name, and gives it back', () => {
  const lose = rs.fn();
  const gl = {
    getExtension: (n: string) =>
      n === 'WEBGL_lose_context'
        ? { loseContext: lose }
        : { UNMASKED_RENDERER_WEBGL: 1 },
    getParameter: () => 'ANGLE (Intel, Intel(R) UHD Graphics 620, D3D11)',
  } as unknown as WebGL2RenderingContext;
  expect(isIntegratedGpu(gpuName(gl))).toBe(true);
  expect(lose).not.toHaveBeenCalled();
  rs.stubGlobal('document', {
    createElement: () => ({ getContext: () => gl }),
  });
  expect(isIntegratedGpu(gpuName(null))).toBe(true);
  expect(lose).toHaveBeenCalledTimes(1);
  rs.unstubAllGlobals();
});

test('a phone starts on Low, whatever an earlier build measured; a choice wins', () => {
  const saved = new Map<string, string>();
  rs.stubGlobal('location', { search: '' });
  rs.stubGlobal('localStorage', {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => saved.set(k, v),
  });
  expect(loadQuality().name).toBe('medium');
  rs.stubGlobal('matchMedia', () => ({ matches: true }));
  rs.stubGlobal('devicePixelRatio', 3);
  saved.set('rally.quality.auto', 'high');
  expect(loadQuality().name).toBe('low');
  expect(needsAutoQuality()).toBe(false);
  saved.set('rally.quality', 'medium');
  expect(loadQuality().name).toBe('medium');
  rs.unstubAllGlobals();
});

test('a phone is drawn sharper than a PC, and Auto keeps it at one pixel a point or more', () => {
  const page = (coarse: boolean, quality: string, dpr = 3) => {
    rs.stubGlobal('matchMedia', () => ({ matches: coarse }));
    rs.stubGlobal('location', { search: `?quality=${quality}` });
    rs.stubGlobal('localStorage', { getItem: () => null });
    rs.stubGlobal('devicePixelRatio', dpr);
    return loadQuality();
  };
  expect(page(false, 'low').maxPixelRatio).toBe(1);
  expect(page(false, 'low').minAutoScale).toBeUndefined();
  for (const quality of ['low', 'medium', 'high'])
    for (const dpr of [1, 1.33, 3]) {
      const q = page(true, quality, dpr);
      expect(q.maxPixelRatio).toBeGreaterThanOrEqual(1.5);
      expect(
        q.minAutoScale! * Math.min(dpr, q.maxPixelRatio),
      ).toBeGreaterThanOrEqual(0.999);
    }
  rs.unstubAllGlobals();
});
