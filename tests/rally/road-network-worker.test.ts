import { expect, rs, test } from '@rstest/core';
import type { Mesh } from 'three';
import { loadMapDef } from '../../src/games/rally/maps/index';
import {
  NearLists,
  segmentDistance,
} from '../../src/games/rally/world/near-lists';
import { netGeometry, netMeshes } from '../../src/games/rally/world/v2/mesh';
import {
  packNetwork,
  unpackNetwork,
} from '../../src/games/rally/world/v2/net-geometry';
import { World } from '../../src/games/rally/world/world';
import { Rng } from '../../src/shared/rng';

// (the materials' textures draw on a canvas: none here, a context that draws nothing)
const noCtx: unknown = new Proxy(
  {},
  {
    get: (_, p) =>
      p === 'createImageData' || p === 'getImageData'
        ? (...a: number[]) => ({
            data: new Uint8ClampedArray(a[a.length - 2] * a[a.length - 1] * 4),
          })
        : () => noCtx,
    set: () => true,
  },
);

function finish<T>(job: Generator<void, T>): T {
  let r = job.next();
  while (!r.done) r = job.next();
  return r.value;
}

test('the road network comes out of a worker as the page would have made it', async () => {
  rs.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    noCtx as never,
  );
  const world = new World(await loadMapDef('rattler'));
  const made = finish(netGeometry(world, true))!;
  const sent = unpackNetwork(structuredClone(packNetwork(made).network));
  const net = world.gen.net!;
  const [here, there] = [made, sent].map(
    (n) => finish(netMeshes(net, n)).children as Mesh[],
  );
  expect(here.length).toBeGreaterThan(5);
  expect(there.length).toBe(here.length);
  here.forEach((a, i) => {
    const b = there[i];
    expect(b.name).toBe(a.name);
    // (the surveyed stage's gravel keeps its own relief's material)
    expect(b.material).toBe(a.material);
    expect(b.geometry.boundingSphere).toEqual(a.geometry.boundingSphere);
    expect(b.geometry.index!.array).toEqual(a.geometry.index!.array);
    for (const [k, attribute] of Object.entries(a.geometry.attributes))
      expect(b.geometry.getAttribute(k).array).toEqual(attribute.array);
  });
});

test('the heights kept while the roads are built are the ones asked for', async () => {
  const world = new World(await loadMapDef('vodno'));
  const field = world.gen.netField!;
  const { ways } = world.gen.net!;
  const rng = new Rng(3);
  const at = Array.from({ length: 4000 }, () => {
    const { x, z, n } = ways[Math.floor(rng.next() * ways.length)].al;
    const i = Math.floor(rng.next() * n);
    return [
      x[i] + Math.round((rng.next() - 0.5) * 40),
      z[i] + Math.round((rng.next() - 0.5) * 40),
    ];
  });
  const heights = () =>
    at.map(([x, z]) => [
      field.ground(x, z),
      field.meshSink(x, z),
      world.analytic.height(x, z),
    ]);
  const own = heights();
  world.analytic.remember(true);
  expect(heights()).toEqual(own);
  expect(heights()).toEqual(own);
  world.analytic.remember(false);
  expect(heights()).toEqual(own);
});

test('a road that moved is found where it lies now, as if every road had been laid again', async () => {
  const net = new World(await loadMapDef('vodno')).gen.net!;
  const inner = net as unknown as {
    lineRuns?: unknown;
    lineMoved(w: unknown): void;
  };
  const w = net.ways.reduce((a, b) => (b.al.n > a.al.n ? b : a));
  const near = () =>
    Array.from({ length: 400 }, (_, k) => {
      const i = Math.floor((k / 400) * w.al.n);
      return [
        ...net.nearLines(w.al.x[i] + (k % 7) - 3, w.al.z[i], 20, new Map()),
      ];
    });
  near();
  w.al.x = w.al.x.map((x) => x + 6);
  inner.lineMoved(w);
  const moved = near();
  inner.lineRuns = undefined;
  expect(moved).toEqual(near());
});

test('the ground beside a worn edge is the same with the edges a worker laid', async () => {
  const map = await loadMapDef('galichica');
  const [there, here] = [new World(map), new World(map)];
  const made = finish(netGeometry(there, true))!;
  const [from, to] = [there, here].map((w) => w.gen.net!.worn!);
  const edges = from.pack();
  to.take(structuredClone(packNetwork({ ...made, edges }).network.edges!));
  const runs = from.runs;
  expect(runs.length).toBeGreaterThan(2);
  expect(to.runs.map((r) => r.pts.map(({ of: _, ...p }) => p))).toEqual(
    runs.map((r) => r.pts.map(({ of: _, ...p }) => p)),
  );
  let washed = 0;
  for (const { pts } of runs)
    for (let k = 0; k < pts.length; k += 7) {
      const p = pts[k];
      for (const out of [0.1, 0.9, 1.7]) {
        const [x, z] = [p.x + p.nx * out, p.z + p.nz * out];
        const sink = from.sink(x, z);
        expect(to.sink(x, z)).toBe(sink);
        if (sink > 0) washed++;
      }
    }
  expect(washed).toBeGreaterThan(20);
});

test('a short list holds the nearest segment of the long one, everywhere in its cell', () => {
  const rng = new Rng(7);
  const at = () => rng.next() * 16;
  const segs = Array.from({ length: 60 }, () => {
    const [x, z] = [at(), at()];
    return [x, z, rng.next() * 6 - 3, rng.next() * 6 - 3] as const;
  });
  const all = segs.map((_, i) => i);
  const far = (i: number, x: number, z: number) =>
    segmentDistance(...segs[i], x, z);
  const lists = new NearLists(4, (list, x, z, half) => {
    const d = Array.from(list, (i) => far(i, x, z));
    const reach = Math.min(...d) + half * 2;
    return Array.from(list).filter((_, k) => d[k] <= reach);
  });
  const nearest = (list: ArrayLike<number>, x: number, z: number) =>
    Array.from(list).reduce((a, b) => (far(b, x, z) < far(a, x, z) ? b : a));
  let kept = 0;
  for (let n = 0; n < 4000; n++) {
    const [x, z] = [at(), at()];
    const list = lists.at(x, z) ?? lists.learn(all);
    kept += list.length;
    expect(nearest(list, x, z)).toBe(nearest(all, x, z));
  }
  expect(kept / 4000).toBeLessThan(all.length / 2);
});
