import { expect, rs, test } from '@rstest/core';
import { readFileSync, writeFileSync } from 'node:fs';
import { jackie2Map } from '../../src/games/rally/maps/jackie-2/map';
import { streetSpaceBakeOf } from '../../src/games/rally/world/v2/mesh';
import {
  decodeStreetSpace,
  encodeStreetSpace,
  underKey,
} from '../../src/games/rally/world/v2/street-space-bake';
import { World } from '../../src/games/rally/world/world';

/**
 * Jackie 2's baked street space heights (maps/jackie-2/street-space-heights.bin, v2/street-space-bake.ts) match the
 * map data: worked out again here, they are the same bytes. JACKIE_BAKE=1 writes the file instead (after a change to
 * the street space, the network or the ground under it).
 */
const noCtx: unknown = new Proxy(
  {},
  {
    get: (_, p) =>
      p === 'measureText'
        ? (t: string) => ({ width: t.length * 10 })
        : p === 'createImageData' || p === 'getImageData'
          ? (w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            })
          : () => noCtx,
    set: () => true,
  },
);
rs.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
  noCtx as never,
);

const FILE = new URL(
  '../../src/games/rally/maps/jackie-2/street-space-heights.bin',
  import.meta.url,
);

test('jackie 2 street space bake matches the map', () => {
  const world = new World(jackie2Map);
  const net = world.gen.net!;
  const pieces = streetSpaceBakeOf(world);
  const bytes = encodeStreetSpace(pieces);
  if (process.env.JACKIE_BAKE) writeFileSync(FILE, bytes);
  const file = new Uint8Array(readFileSync(FILE));
  expect(file.byteLength).toBe(bytes.byteLength);
  expect(Buffer.compare(Buffer.from(file), Buffer.from(bytes))).toBe(0);
  // The file read back gives every piece's points exactly as worked out (what the road network's build uses).
  const back = decodeStreetSpace(file);
  let points = 0;
  for (const [k, u] of net.under.entries()) {
    const got = back
      .get(underKey(u))
      ?.find(
        (b) =>
          b.cm.length === pieces[k].pts.cm.length &&
          b.bits.length === pieces[k].pts.bits.length,
      );
    expect(got).toBeDefined();
    expect(got!.bits).toEqual(pieces[k].pts.bits);
    for (const key of ['cm', 'hs'] as const) {
      const a = pieces[k].pts[key];
      const g = got![key];
      for (let i = 0; i < a.length; i++)
        if (!Object.is(a[i], g[i]))
          throw new Error(`piece ${k} ${key}[${i}]: ${a[i]} != ${g[i]}`);
    }
    points += pieces[k].pts.cm.length;
  }
  console.info(
    `street space bake: ${net.under.length} pieces, ${points} points, ${file.byteLength} bytes`,
  );
}, 600_000);
