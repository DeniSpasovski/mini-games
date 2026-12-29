import {
  afterEach,
  beforeEach,
  describe,
  expect,
  rs,
  test,
} from '@rstest/core';

type Switch = typeof import('../../src/games/rally/engine/gpu/switch');

/** A page of the game: its address, its tab's storage and what the browser says of the graphics card. */
async function page(
  search: string,
  gpu?: unknown,
  userAgent = '',
): Promise<Switch> {
  rs.resetModules();
  rs.stubGlobal('location', { search });
  rs.stubGlobal('navigator', { gpu, userAgent });
  return import('../../src/games/rally/engine/gpu/switch');
}

const adapter = (o: object = {}) => ({
  requestAdapter: () =>
    Promise.resolve({
      features: new Set(['indirect-first-instance']),
      info: { isFallbackAdapter: false },
      limits: {},
      requestDevice: () => Promise.reject(new Error('no device')),
      ...o,
    }),
});

describe('the renderer a rally page draws with', () => {
  let told: string[];
  beforeEach(() => {
    told = [];
    const tab = new Map<string, string>();
    rs.stubGlobal('sessionStorage', {
      getItem: (k: string) => tab.get(k) ?? null,
      setItem: (k: string, v: string) => tab.set(k, v),
    });
    rs.spyOn(console, 'info').mockImplementation((s: string) => {
      told.push(s);
    });
  });
  afterEach(() => {
    rs.unstubAllGlobals();
    rs.restoreAllMocks();
  });

  test('is WebGPU unless the address says otherwise, in rally only', async () => {
    const shared = () => import('../../src/shared/gpu/switch');
    expect((await page('?stage=vodno')).RENDERER).toBe('webgpu');
    expect((await shared()).RENDERER).toBe('webgl');
    for (const r of ['webgl', 'webgpu'] as const) {
      expect((await page(`?renderer=${r}`)).RENDERER).toBe(r);
      expect((await shared()).RENDERER).toBe(r);
    }
    // (`webgl2` is the other games' test mode: here nothing was asked for)
    for (const r of ['webgl2', 'other'])
      expect((await page(`?renderer=${r}`)).RENDERER).toBe('webgpu');
    expect((await shared()).RENDERER).toBe('webgl');
  });

  test('is WebGL where WebGPU is missing, has no graphics card or does not start', async () => {
    const cases: [string, unknown, string][] = [
      ['', undefined, 'no WebGPU in this browser'],
      [
        '',
        { requestAdapter: () => Promise.resolve(null) },
        'no WebGPU in this browser',
      ],
      ['', adapter({ features: new Set() }), 'no WebGPU for the trees'],
      [
        '',
        adapter({ info: { isFallbackAdapter: true } }),
        'WebGPU has no graphics card',
      ],
      [
        '',
        { requestAdapter: () => Promise.reject(new Error('refused')) },
        'refused',
      ],
      // (asked for, the software card gets as far as its device)
      ['?renderer=webgpu', adapter({ info: { isFallbackAdapter: true } }), ''],
      [
        '?renderer=webgl2',
        adapter({ info: { isFallbackAdapter: true } }),
        'WebGPU has no graphics card',
      ],
      ['', adapter(), ''],
    ];
    for (const [search, gpu, why] of cases) {
      const s = await page(search, gpu);
      await s.prepareRenderer({ antialias: true });
      expect(s.gpuBackend()).toBeNull();
      expect(told.pop()).toContain(`drawing with WebGL (${why}`);
    }
  });

  test('is WebGL for the rest of the tab once a device was lost, unless WebGPU is asked for', async () => {
    (await page('', adapter())).noteLostDevice();
    const next = await page('', adapter());
    await next.prepareRenderer({ antialias: true });
    expect(told.pop()).toContain('WebGPU was lost in this tab');
    const asked = await page('?renderer=webgpu', adapter());
    await asked.prepareRenderer({ antialias: true });
    expect(told.pop()).not.toContain('lost');
  });

  test('is WebGL on phones, unless WebGPU is asked for', async () => {
    const touch = () =>
      rs.stubGlobal('matchMedia', (q: string) => ({
        matches: q === '(pointer: coarse)',
      }));
    touch();
    const own = await page('', adapter());
    await own.prepareRenderer({ antialias: true });
    expect(told.pop()).toContain('drawing with WebGL (WebGPU is off on phones');
    touch();
    const asked = await page('?renderer=webgpu', adapter());
    await asked.prepareRenderer({ antialias: true });
    expect(told.pop()).not.toContain('phones');
  });
});
