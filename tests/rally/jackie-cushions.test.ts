import { expect, test } from '@rstest/core';
import { getAssetMeta } from '../../src/games/rally/assets/catalog';
import { jackieMap } from '../../src/games/rally/maps/jackie/map';
import {
  cushionBarrels,
  rigidNoses,
} from '../../src/games/rally/world/v2/dressing';
import { World } from '../../src/games/rally/world/world';

/**
 * Crash cushions on The Jackie: sand barrels only in front of the rigid noses the map lists (`cushion` patches, counts
 * from the drive videos), each listed nose found by the rule, every barrel on paving (a grass gore never gets one), the
 * stage road's own noses none (the eastbound video: hatched, painted or grass gores).
 */
test('The Jackie: sand barrels only at the listed rigid noses, on paving', () => {
  const world = new World(jackieMap);
  const net = world.gen.net!;
  const field = world.gen.netField!;
  const noses = rigidNoses(net, field);
  // every listed nose is one the rule finds
  for (const [key, specs] of net.cushions)
    for (const c of specs)
      expect(
        noses.some((n) => `${n.way.id}/${n.side}` === key && n.nose === c.nose),
      ).toBe(true);
  const listed = noses.filter((n) => n.rows.length);
  console.log(
    noses
      .map(
        (n) =>
          `${n.way.id} side ${n.side} nose ${n.nose} ${n.kind} (${n.x.toFixed(0)}, ${n.z.toFixed(0)}): ${n.rows.join('+') || 'none'}`,
      )
      .join('\n'),
  );
  expect(listed.length).toBe([...net.cushions.values()].flat().length);
  expect(noses.filter((n) => n.way.stage && n.rows.length)).toEqual([]);
  const barrels = cushionBarrels(net, field, noses);
  expect(barrels.length).toBe(
    listed.reduce((a, n) => a + n.rows.reduce((b, m) => b + m, 0), 0),
  );
  // every cluster's front row stands on paving (a grass gore never gets one), every drum at the nose's level
  for (const n of listed) {
    const front = barrels.filter((b) => b.nose === n).slice(0, n.rows[0]);
    const x = front.reduce((a, b) => a + b.x, 0) / front.length;
    const z = front.reduce((a, b) => a + b.z, 0) / front.length;
    const top = field.top(x, z, n.y + 1);
    expect(top?.surface ?? 'grass').toMatch(/asphalt|concrete|tarmac|paint/);
  }
  for (const b of barrels) expect(Math.abs(b.y - b.nose.y)).toBeLessThan(0.8);
  // solid: the car hits them
  expect(getAssetMeta('sand_barrel').colliders?.[0]?.kind).toBe('cylinder');
}, 900_000);
