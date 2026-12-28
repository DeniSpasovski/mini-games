import { describe, expect, test } from '@rstest/core';
import {
  fineOf,
  isShrub,
  kindOf,
  kindsOf,
  plainOf,
  regrown,
} from '../../src/games/rally/trees/refine';
import { derive } from '../../src/games/rally/trees/grammar';
import { atlasShape, styleKind } from '../../src/games/rally/trees/leaftex';
import { allSeasons, seasonal } from '../../src/games/rally/trees/seasons';
import {
  buildSkeleton,
  segmentDir,
  type Segment,
} from '../../src/games/rally/trees/skeleton';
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
      // (the middle level is the plain one's, a tree's with its thick second-order limbs)
      const limbs = isShrub(def) ? plain : generateVariant(def, 0, 2);
      const [own, far] = [fine, limbs].map((v) => v.meshes.levels[1]);
      expect(far.index.length).toBeGreaterThanOrEqual(
        plain.meshes.levels[1].index.length,
      );
      if (regrown(fineOf(def))) {
        // A crown of its own, as tall as the plain one.
        const top = fine.meshes.height / plain.meshes.height;
        expect(top).toBeGreaterThan(0.93);
        expect(top).toBeLessThan(1.05);
      } else if (fineOf(def).form) {
        // The same limbs, but none hangs and no stem necks in below its fork.
        const top = fine.meshes.height / plain.meshes.height;
        expect(top).toBeGreaterThan(0.85);
        expect(top).toBeLessThan(1.05);
        expect(own.index.length / far.index.length).toBeGreaterThan(0.7);
        expect(own.index.length / far.index.length).toBeLessThan(1.5);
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

  test('broadleaf trees carry their leaves at the ends of their limbs, near and far; conifers and shrubs all over', () => {
    const by = (name: string) => SPECIES.find((s) => s.name === name)!;
    const crown = (def: SpeciesDef) => {
      const { info, meshes } = generateVariant(def, 1);
      const { count, position } = meshes.sprites;
      let out = 0;
      for (let i = 0; i < position.length; i += 3)
        out += Math.hypot(position[i], position[i + 2]) / position.length;
      return { count, far: count * info.farShare!, out };
    };
    for (const name of ['Oak', 'Beech', 'Walnut']) {
      const def = fineOf(by(name));
      const { clumps: _none, ...fine } = def.fine!;
      const [own, full] = [crown(def), crown({ ...def, fine })];
      for (const k of ['count', 'far'] as const) {
        expect(own[k] / full[k]).toBeGreaterThan(0.6);
        expect(own[k] / full[k]).toBeLessThan(0.95);
      }
      expect(own.out).toBeGreaterThan(full.out);
    }
    for (const name of ['Spruce', 'White pine', 'Hazel', 'Bush'])
      expect(fineOf(by(name)).fine!.clumps).toBeUndefined();
    // A late-autumn crown has shed enough by itself.
    const oak = by('Oak');
    expect(fineOf(seasonal(oak, 'autumn', 10)).fine!.clumps).toBeDefined();
    expect(fineOf(seasonal(oak, 'autumn', 11)).fine!.clumps).toBeUndefined();
  });

  test('a broadleaf limb points no further down than its sag, a stem stays thick up to its fork; the plain ones keep theirs', () => {
    const oak = SPECIES.find((s) => s.name === 'Oak')!;
    const grown = (def: SpeciesDef, i: number) =>
      buildSkeleton(derive(def, variantSeed(def, i)), def).segments;
    const lowest = (segs: Segment[]) =>
      Math.max(...segs.map((s) => -segmentDir(s)[1]));
    const fork = (segs: Segment[]) => {
      const stem = segs.filter((s) => s.order === 0).at(-1)!;
      return stem.r1 / stem.r0;
    };
    const fine = fineOf(oak);
    for (let i = 0; i < 6; i++) {
      expect(lowest(grown(fine, i))).toBeLessThanOrEqual(
        Math.sin((fine.form!.sag! * Math.PI) / 180) + 1e-6,
      );
      // (its foot is eased into the stem below too)
      expect(fork(grown(fine, i))).toBeGreaterThan(0.77);
      expect(fork(grown(oak, i))).toBeLessThan(0.73);
    }
    expect(plainOf(fine).form).toBeUndefined();
    const willow = SPECIES.find((s) => s.name === 'Willow')!;
    expect(fineOf(willow).form!.sag).toBeUndefined();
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

  test('a season keeps the tree', () => {
    const def = SPECIES.find((s) => s.name === 'Oak')!;
    const autumn = fineOf(seasonal(def, 'autumn', 10));
    expect(variantSeed(autumn, 1)).toBe(variantSeed(def, 1));
    expect(autumn.foliage.palette).not.toEqual(def.foliage.palette);
  });
});
