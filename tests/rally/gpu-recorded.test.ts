import { beforeEach, describe, expect, it } from '@rstest/core';
import {
  Recorded,
  type Backend,
  type Drawn,
  type Recording,
} from '../../src/games/rally/engine/gpu/recorded';

// Recorded draws (engine/gpu/recorded.ts) on a stand-in for the backend: what reaches the pass, in which order.

let log: string[];
let data: Map<unknown, Record<string, unknown>>;
let backend: Backend;
let recorded: Recorded;
let made: number;
const context = {};

function thing(name: string, more: Partial<Drawn> = {}): Drawn & { n: number } {
  const own = { pipeline: {}, group: {}, buffer: {} };
  data.set(own.pipeline, { pipeline: `p-${name}` });
  data.set(own.group, { group: `g-${name}` });
  data.set(own.buffer, { buffer: `b-${name}` });
  return {
    n: 1,
    object: { name } as never,
    material: {} as never,
    context,
    pipeline: own.pipeline,
    getIndirect: () => null,
    getIndirectOffset: () => 0,
    getIndex: () => null,
    getBindings: () => [own.group],
    getVertexBuffers: () => [own.buffer],
    getDrawParameters() {
      return { vertexCount: 3, firstVertex: 0, instanceCount: this.n };
    },
    ...more,
  } as Drawn & { n: number };
}
const info = { update: () => {} };

beforeEach(() => {
  log = [];
  made = 0;
  const pass = {
    executeBundles: (b: string[]) => log.push(`play ${b.join(' ')}`),
  };
  data = new Map([[context, { currentPass: pass, currentSets: {} }]]);
  backend = {
    isWebGPUBackend: true,
    get: (o: unknown) => data.get(o)!,
    draw: (o: Drawn) => log.push(o.object.name),
    finishRender: () => log.push('end'),
    copyFramebufferToTexture: () => log.push('copy'),
    _draw: (o: Drawn, ...a: unknown[]) => {
      (a[6] as { name: string }).name = `${o.object.name}#${++made}`;
    },
    pipelineUtils: {
      createBundleEncoder: () => {
        const e = { name: '', finish: () => e.name };
        return e;
      },
    },
  } as unknown as Backend;
  recorded = new Recorded(backend);
});

describe('recorded draws', () => {
  it('records the second time, then plays, in the order of the picture', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((n) => thing(n));
    let ra: Recording | null = null;
    let rb: Recording | null = null;
    for (let frame = 0; frame < 3; frame++) {
      ra = recorded.draw(a, info, ra);
      rb = recorded.draw(b, info, rb);
      backend.draw(c, info);
      backend.finishRender(context);
    }
    expect(log).toEqual([
      ...['a', 'b', 'c', 'end'],
      ...['play a#1 b#2', 'c', 'end'],
      ...['play a#1 b#2', 'c', 'end'],
    ]);
  });

  it('issues a draw again when its count or what it is bound to changed', () => {
    const a = thing('a');
    let r = recorded.draw(a, info, null);
    r = recorded.draw(a, info, r);
    a.n = 5;
    r = recorded.draw(a, info, r);
    r = recorded.draw(a, info, r);
    data.get(a.getBindings()[0])!.group = 'another';
    r = recorded.draw(a, info, r);
    recorded.draw(a, info, r);
    backend.copyFramebufferToTexture(null, context, null);
    expect(log).toEqual([
      'a',
      'play a#1',
      'a',
      'play a#2',
      'a',
      'play a#3',
      'copy',
    ]);
  });

  it('ends a count of visible pixels before it plays anything', () => {
    const counted = { occlusionQueryCount: 1 };
    data.set(counted, data.get(context)!);
    const last = { occlusionTest: true };
    const open = { lastOcclusionObject: last as typeof last | null };
    backend.getOcclusionData = () => open;
    const a = thing('a', { context: counted });
    let r = recorded.draw(a, info, null);
    expect(r).toBe(null);
    open.lastOcclusionObject = null;
    r = recorded.draw(a, info, r);
    recorded.draw(a, info, r);
    backend.finishRender(counted);
    expect(log).toEqual(['a', 'a', 'play a#1', 'end']);
  });

  it('leaves alone what a recording cannot hold', () => {
    const stencil = thing('s', { material: { stencilWrite: true } as never });
    for (let i = 0; i < 2; i++)
      expect(recorded.draw(stencil, info, null)).toBe(null);
    expect(log).toEqual(['s', 's']);
  });

  it('records an indirect draw, until its buffer or its offsets are others', () => {
    const args = {};
    data.set(args, { buffer: 'args' });
    let offsets = [0, 20];
    const o = thing('i', {
      getIndirect: () => args,
      getIndirectOffset: () => offsets,
    });
    let r: Recording | null = null;
    const frame = () => {
      r = recorded.draw(o, info, r);
      backend.finishRender(context);
    };
    frame();
    frame();
    offsets = [40];
    frame();
    frame();
    data.set(args, { buffer: 'more room' });
    frame();
    expect(log.filter((l) => l !== 'end')).toEqual([
      ...['i', 'play i#1', 'i', 'play i#2', 'i'],
    ]);
  });
});
