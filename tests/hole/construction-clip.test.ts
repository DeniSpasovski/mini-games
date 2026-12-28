import { loadModels } from '../../src/games/hole/items/models';
import { expect, test } from '@rstest/core';
import { CONSTRUCTION_ITEMS } from '../../src/games/hole/items/catalog';
import { buildItemGeometry } from '../../src/games/hole/items/builders';
import { Mesher } from '../../src/games/hole/items/kit';
import { findBuried, findZFights } from '../../src/games/hole/debug/clip-check';

await loadModels(); // modelled items replace their builders, as in the game

// Same clipping rules as the City items (see clip.test.ts); the failure names the builder file:line.
Mesher.trace = true;
// Z-fighting is checked on both details (chamfers can land in one plane); buried parts on the simple mesh, which
// has the same parts.

const fmt = (v: number[]) => v.map((x) => x.toFixed(2)).join(',');

test('construction items: no z-fighting and no buried parts', () => {
  const report: string[] = [];
  for (const it of CONSTRUCTION_ITEMS)
    for (let v = 0; v < it.variants; v++) {
      const g = buildItemGeometry(it.id, v, 1);
      for (const mesh of [buildItemGeometry(it.id, v, 0), g]) {
        const fights = findZFights(mesh);
        const sites = mesh.userData.sites as string[];
        if (fights.length) {
          const f = fights[0];
          report.push(
            `${it.id}#${v}: ${fights.length} pairs, e.g. ${sites[f.a]} vs ${sites[f.b]} n=(${fmt(f.normal)}) at (${fmt(f.at)})`,
          );
        }
      }
      // heaps and loads overlap on purpose; flag an item only when a lot of it is hidden
      const buried = findBuried(g);
      const prims = Math.max(...(g.userData.prims as number[])) + 1;
      if (buried.length / prims > 0.45)
        report.push(
          `${it.id}#${v}: ${buried.length}/${prims} parts buried ${[...new Set(buried)].join(' ')}`,
        );
    }
  expect(report).toEqual([]);
});
