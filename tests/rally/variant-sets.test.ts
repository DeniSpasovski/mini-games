import { beforeAll, describe, expect, rs, test } from '@rstest/core';
import { type BufferGeometry, Texture } from 'three';
import { ASSET_CATALOG } from '../../src/games/rally/assets/catalog';
import { loadSimready } from '../../src/games/rally/assets/builders/simready';
import {
  loadVehicles,
  VEHICLE_GROUPS,
} from '../../src/games/rally/assets/builders/vehicle-data';
import {
  LAZY_PACK_KINDS,
  loadTreePacks,
} from '../../src/games/rally/assets/builders/tree-packs';
import {
  getAsset,
  getVariantSet,
  hasAsset,
} from '../../src/games/rally/assets/library';
import { InstanceStreamer } from '../../src/games/rally/world/instance-streamer';
import * as grass from '../../src/games/rally/engine/grass' with {
  rstest: 'importActual',
};

// Materials draw their textures on a canvas (no DOM here).
rs.mock('../../src/games/rally/engine/textures', () => ({
  getTexture: () => new Texture(),
}));
rs.mock('../../src/games/rally/engine/grass', () => ({
  ...grass,
  grassSheet: () => new Texture(),
}));

/**
 * Variant sets (all variants of an asset in one geometry, picked per instance): each variant's triangles must be
 * exactly the ones `getAsset` builds for it, so a variant-set mesh draws the same thing as the per-variant meshes.
 */
describe('variant sets', () => {
  // (no value back: a function returned from beforeAll would be its teardown)
  beforeAll(async () => {
    await Promise.all([
      loadSimready('park', 'yard', 'village', 'forest'),
      loadTreePacks(...LAZY_PACK_KINDS),
      loadVehicles(...VEHICLE_GROUPS),
    ]);
  });

  const sets = ASSET_CATALOG.filter((a) => a.category !== 'textures').flatMap(
    (a) => a.lods.map((_, lod) => [a.id, lod] as const),
  );

  test('several assets use them', () => {
    const used = sets.filter(([id, lod]) => getVariantSet(id, lod));
    expect(used.length).toBeGreaterThan(10);
  });

  test('an instance past the last variant wraps round, never draws nothing', () => {
    // (a map prop with no variant carries its number in the list: Glasbach's tents were not drawn)
    const at = { x: 0, y: 0, z: 0, rotY: 0, scale: 1, tiltX: 0, tiltZ: 0 };
    const streamer = Object.create(InstanceStreamer.prototype);
    streamer.keysOf = () => [];
    streamer.owner = {};
    for (const variant of [2, 13, 119])
      expect(streamer.dataOf({ ...at, asset: 'gazebo', variant }).variant).toBe(
        variant % 13,
      );
  });

  test('a set keeps no second copy of its variants, but a plant’s', () => {
    for (const a of ASSET_CATALOG.filter((a) => a.category !== 'textures'))
      a.lods.forEach((_, lod) => {
        if (getVariantSet(a.id, lod))
          expect(hasAsset(a.id, 0, lod)).toBe(a.category === 'vegetation');
      });
  });

  test.each(sets)('%s lod %i: same triangles per variant', (id, lod) => {
    const set = getVariantSet(id, lod);
    if (!set) return;
    const meta = ASSET_CATALOG.find((a) => a.id === id)!;
    // (how many corners its triangles have, and the sum of where they are)
    const corners = (g: BufferGeometry, v?: number) => {
      const at = g.getAttribute('position');
      const ids = v === undefined ? null : g.getAttribute('variantId');
      const out = [0, 0, 0, 0];
      for (let k = 0; k < (g.index?.count ?? at.count); k++) {
        const i = g.index ? g.index.getX(k) : k;
        if (ids && ids.getX(i) !== v) continue;
        out[0]++;
        out[1] += at.getX(i);
        out[2] += at.getY(i);
        out[3] += at.getZ(i);
      }
      return out;
    };
    const total = (list: number[][]) =>
      list.reduce((sum, c) => sum.map((x, k) => x + c[k]), [0, 0, 0, 0]);
    for (let v = 0; v < meta.variants; v++) {
      const expected = total(
        getAsset(id, v, lod).parts.map((p) => corners(p.geometry)),
      );
      const got = total(set.parts.map((p) => corners(p.geometry, v)));
      expect(got[0]).toBe(expected[0]);
      for (let k = 1; k < 4; k++) expect(got[k]).toBeCloseTo(expected[k], 2);
    }
  });
});
