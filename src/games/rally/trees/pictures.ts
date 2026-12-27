import type { TreeVariantInfo } from './variants';

type Looks = Pick<
  TreeVariantInfo,
  'species' | 'height' | 'radius' | 'foliageColor'
>;

/** How unlike two variants of a species look from afar: size, then leaf colour (autumn: each at its own stage). */
function unlike(a: Looks, b: Looks): number {
  const part = (x: number, y: number) => Math.abs(x - y) / Math.max(x, y, 1e-6);
  return (
    part(a.height, b.height) +
    part(a.radius, b.radius) +
    a.foliageColor.reduce((d, c, i) => d + part(c, b.foliageColor[i]), 0) / 3
  );
}

/**
 * Whose far picture (impostor) each variant uses, by index: its own, but with more variants than `room` pictures the
 * most alike of a species share one. Their near models and trunks stay their own.
 */
export function sharedPictures(variants: Looks[], room: number): number[] {
  const of = variants.map((_, i) => i);
  const pairs: { a: number; b: number; d: number }[] = [];
  variants.forEach((v, a) => {
    for (let b = a + 1; b < variants.length; b++)
      if (variants[b].species === v.species)
        pairs.push({ a, b, d: unlike(v, variants[b]) });
  });
  pairs.sort((p, q) => p.d - q.d || p.a - q.a || p.b - q.b);
  let over = variants.length - room;
  const lends = new Set<number>();
  for (const { a, b } of pairs) {
    if (over <= 0) break;
    // (a picture that others use stays; one that is given up is not lent on)
    if (of[a] !== a || of[b] !== b || lends.has(b)) continue;
    of[b] = a;
    lends.add(a);
    over--;
  }
  return of;
}
