import { describe, expect, test } from '@rstest/core';
import { fineOf, plainOf } from '../../src/games/rally/trees/refine';
import { allSeasons, seasonal } from '../../src/games/rally/trees/seasons';
import {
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
      expect(fine.meshes.levels[1]).toEqual(plain.meshes.levels[1]);
      // As many sprites far off as the plain crown has.
      const far = fine.info.farShare! * fine.meshes.sprites.count;
      expect(far).toBeLessThanOrEqual(plain.meshes.sprites.count + 1e-6);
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

  test('a season keeps the tree', () => {
    const def = SPECIES.find((s) => s.name === 'Oak')!;
    const autumn = fineOf(seasonal(def, 'autumn', 10));
    expect(variantSeed(autumn, 1)).toBe(variantSeed(def, 1));
    expect(autumn.foliage.palette).not.toEqual(def.foliage.palette);
  });
});
