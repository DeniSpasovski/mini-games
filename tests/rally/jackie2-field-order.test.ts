import { expect, test } from '@rstest/core';
import { jackie2Map } from '../../src/games/rally/maps/jackie-2/map';
import { World } from '../../src/games/rally/world/world';

/**
 * The v2 field's answers do not hang on which point asked first (the terrain worker and the page ask in different
 * orders): over the Kew Gardens street space, where a sample's at-grade test looks the ground up while its caller is
 * still walking its nearest ways, a second pass in another order gives the same answers as the first.
 */
type Field = {
  openCut(x: number, z: number): boolean;
  cutLateral(x: number, z: number): number;
};

test('jackie 2 field answers do not depend on query order', () => {
  const world = new World(jackie2Map);
  const f = (world.gen as unknown as { netField: Field }).netField;
  const pts: number[] = [];
  for (let z = -1960; z <= -1580; z += 3)
    for (let x = 2380; x <= 3040; x += 3) pts.push(x + 0.37, z + 0.81);
  const n = pts.length / 2;
  const ask = (i: number) => {
    const x = pts[2 * i];
    const z = pts[2 * i + 1];
    return [world.heightAt(x, z), f.openCut(x, z) ? 1 : 0, f.cutLateral(x, z)];
  };
  const first: number[][] = [];
  for (let i = 0; i < n; i++) first.push(ask(i));
  let differ = 0;
  for (let s = 0; s < 7; s++)
    for (let i = n - 1 - s; i >= 0; i -= 7) {
      const again = ask(i);
      if (again.some((v, k) => !Object.is(v, first[i][k]))) differ++;
    }
  expect(differ).toBe(0);
}, 600_000);
