import { describe, expect, test } from '@rstest/core';
import {
  fineOf,
  kindOf,
  kindsOf,
  plainOf,
  regrown,
} from '../../src/games/rally/trees/refine';
import { keepCover } from '../../src/games/rally/trees/impostor';
import { atlasShape, styleKind } from '../../src/games/rally/trees/leaftex';
import { allSeasons, seasonal } from '../../src/games/rally/trees/seasons';
import {
  FINE_GROWN,
  SPECIES,
  speciesHash,
  type SpeciesDef,
} from '../../src/games/rally/trees/species';
import {
  generateVariant,
  variantSeed,
} from '../../src/games/rally/trees/variants';

/** The fine tree shapes the WebGPU renderer draws (trees/refine.ts). */
describe('fine tree shapes', () => {
  const each = SPECIES.map((s) => [s.name, s] as const);

  test.each(each)(
    '%s: stands, collides and is seen from afar as the plain tree',
    (_n, def: SpeciesDef) => {
      const plain = generateVariant(def, 0);
      const fine = generateVariant(fineOf(def), 0);
      expect(fine.info.seed).toBe(plain.info.seed);
      expect(fine.info.capsules).toEqual(plain.info.capsules);
      expect(fine.info.height).toBe(plain.info.height);
      expect(fine.info.radius).toBe(plain.info.radius);
      const [own, far] = [fine, plain].map((v) => v.meshes.levels[1]);
      if (regrown(fineOf(def))) {
        // A crown of its own, as tall as the plain one.
        const top = fine.meshes.height / plain.meshes.height;
        expect(top).toBeGreaterThan(0.93);
        expect(top).toBeLessThan(1.05);
      } else if (FINE_GROWN[def.name]) {
        // A bark of its own on the plain branches.
        expect(own.position).toEqual(far.position);
        expect(own.color).not.toEqual(far.color);
      } else expect(own).toEqual(far);
      // As many sprites far off as the plain crown has.
      const count = fine.info.farShare! * fine.meshes.sprites.count;
      expect(count).toBeLessThanOrEqual(plain.meshes.sprites.count + 1e-6);
      // (about the plain crown's outline: the bounding sphere the levels go by)
      expect(fine.info.sphere.r).toBeGreaterThan(plain.info.sphere.r * 0.7);
      expect(fine.info.sphere.r).toBeLessThan(plain.info.sphere.r * 1.25);
    },
  );

  test.each(each)('%s: more wood, within its budget', (_n, def) => {
    const own = fineOf(def);
    const plain = generateVariant(def, 1).meshes;
    const fine = generateVariant(own, 1).meshes;
    const triangles = fine.levels[0].index.length / 3;
    // (the willow is near its budget already: its finest twigs give way)
    expect(triangles).toBeGreaterThanOrEqual(
      (plain.levels[0].index.length / 3) * (def.name === 'Willow' ? 0.8 : 1),
    );
    expect(triangles).toBeLessThanOrEqual(own.maxBranchTriangles);
    expect(fine.sprites.count).toBeLessThanOrEqual(own.maxSprites * 2);
  });

  test('the regrown species are ones there are', () => {
    for (const name of Object.keys(FINE_GROWN))
      expect(SPECIES.some((s) => s.name === name)).toBe(true);
  });

  test('the same tree every time', () => {
    const def = fineOf(SPECIES.find((s) => s.name === 'Beech')!);
    expect(generateVariant(def, 2)).toEqual(generateVariant(def, 2));
  });

  test('the plain species comes back out of the fine one, a copy too', () => {
    for (const def of SPECIES)
      for (const d of allSeasons(def)) {
        const sent = structuredClone(fineOf(d));
        expect(speciesHash(plainOf(sent))).toBe(speciesHash(d));
        expect(speciesHash(fineOf(d))).not.toBe(speciesHash(d));
        expect(fineOf(fineOf(d))).toBe(fineOf(d));
      }
  });

  test('red oaks grow on American maps, ash among the saplings, each where the plain tree stood', () => {
    const by = (name: string) => SPECIES.find((s) => s.name === name)!;
    const oak = by('Oak');
    const kinds = (def: SpeciesDef, country?: 'us' | 'mk') =>
      [0, 1, 2, 3, 4, 5].map((i) => kindOf(def, i, country));
    expect(kinds(oak, 'us').filter((k) => k === 'redOak')).toHaveLength(5);
    expect(new Set(kinds(oak, 'mk'))).toEqual(new Set([undefined]));
    expect(kinds(by('Sapling')).filter((k) => k === 'ash')).toHaveLength(3);
    for (const def of [oak, by('Sapling')])
      for (const kind of kindsOf(def)) {
        const fine = structuredClone(fineOf(def, kind));
        expect(speciesHash(plainOf(fine))).toBe(speciesHash(def));
        const [a, b] = [fine, def].map((d) => generateVariant(d, 1));
        expect(a.info.capsules).toEqual(b.info.capsules);
        expect(a.info.height).toBe(b.info.height);
        expect(a.meshes.sprites.count).toBeLessThanOrEqual(fine.maxSprites * 2);
      }
    expect(fineOf(oak, 'redOak').foliage.leaf).not.toBe(
      fineOf(oak).foliage.leaf,
    );
    expect(speciesHash(fineOf(oak, 'redOak'))).not.toBe(
      speciesHash(fineOf(oak)),
    );
  });

  test('pines hang drawn needle boughs, the white pine its own', () => {
    const leaf = (name: string) =>
      fineOf(SPECIES.find((s) => s.name === name)!).foliage.leaf;
    expect(leaf('White pine')).toBe('whitepine');
    for (const name of [
      'Pine',
      'Black pine',
      'Tall black pine',
      'Plantation pine',
    ])
      expect(leaf(name)).toBe('bough');
    for (const style of ['whitepine', 'bough', 'fir'] as const) {
      expect(styleKind(style)).toBe('needles');
      expect(atlasShape(style).aligned).toBe(true);
      expect(atlasShape(style).outlines).toHaveLength(8);
    }
  });

  test('a sparse crown keeps its leaves in the far picture', () => {
    // 100 texels: 5 of trunk, 60 a quarter covered by leaves (none passes the alpha test), the rest empty.
    const alpha = [...Array(5).fill(255), ...Array(60).fill(64)];
    const albedo = new Uint8Array(400);
    alpha.forEach((a, i) => albedo.fill(a, i * 4, i * 4 + 4));
    const normal = albedo.slice();
    keepCover([albedo, normal]);
    const passing = alpha.filter((_, i) => albedo[i * 4 + 3] >= 128).length;
    expect(passing).toBeGreaterThanOrEqual(20);
    expect([...albedo.slice(0, 4)]).toEqual([255, 255, 255, 255]);
    // The layers stay premultiplied by the same alpha.
    expect(normal).toEqual(albedo);
  });

  test('a season keeps the tree', () => {
    const def = SPECIES.find((s) => s.name === 'Oak')!;
    const autumn = fineOf(seasonal(def, 'autumn', 10));
    expect(variantSeed(autumn, 1)).toBe(variantSeed(def, 1));
    expect(autumn.foliage.palette).not.toEqual(def.foliage.palette);
  });
});
