import { expect, test } from '@rstest/core';
import { getAssetMeta } from '../../src/games/rally/assets/catalog';
import { jackieMap } from '../../src/games/rally/maps/jackie/map';
import type { Projection } from '../../src/games/rally/world/v2/alignment';
import {
  cushionBarrels,
  edgeLineOut,
  medianDelineators,
  rigidNoses,
} from '../../src/games/rally/world/v2/dressing';
import { JERSEY_H } from '../../src/games/rally/world/v2/mesh';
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
  // every cluster's lane-side front drum stands on paving (a grass gore never gets one; a rail end's outer drum may
  // stand on the verge at the foot of the rail), every drum at the nose's level
  for (const n of listed) {
    const front = barrels.filter((b) => b.nose === n).slice(0, n.rows[0]);
    const inner = front.reduce((a, b) =>
      (b.x - n.x) * n.ix + (b.z - n.z) * n.iz >
      (a.x - n.x) * n.ix + (a.z - n.z) * n.iz
        ? b
        : a,
    );
    const top = field.top(inner.x, inner.z, n.y + 1);
    expect(top?.surface ?? 'grass').toMatch(/asphalt|concrete|tarmac|paint/);
  }
  for (const b of barrels) expect(Math.abs(b.y - b.nose.y)).toBeLessThan(0.8);
  // no drum over a lane or its edge line (the video: the drums stand just past the line), on any road at its level
  const near = new Map<number, Projection>();
  const over: string[] = [];
  for (const b of barrels)
    for (const [qi, p] of net.nearLines(b.x, b.z, 15, near)) {
      const q = net.ways[qi];
      if (p.s < q.cut0 + 0.5 || p.s > q.al.length - q.cut1 - 0.5) continue;
      if (Math.abs(net.surfaceAt(q, p.i, p.f, p.t) - b.y) > 1.5) continue;
      const gap =
        Math.abs(p.t) - 0.46 - edgeLineOut(q, p.t >= 0 ? 0 : 1, p.i, p.f);
      if (gap < 0.2)
        over.push(`${b.nose.way.id} drum ${gap.toFixed(2)} m off ${q.id}`);
    }
  expect(over).toEqual([]);
  // not solid: the car bursts them (sand spray, a little speed lost)
  const meta = getAssetMeta('sand_barrel');
  expect(meta.colliders).toBeUndefined();
  expect(meta.breakable?.burst).toBe('sand');
}, 900_000);

test('The Jackie: delineators only on the other carriageway median Jersey, on its top', () => {
  const world = new World(jackieMap);
  const net = world.gen.net!;
  const field = world.gen.netField!;
  const ds = medianDelineators(net, field);
  // the videos: posts on the westbound barrier only, from the Queens Blvd tunnel to before Cypress Hills St, about one
  // every 120 m (some knocked off), none on the stage road's own
  expect(ds.filter((d) => d.stage).length).toBe(0);
  for (const d of ds) {
    const st = d.st;
    expect(st).toBeGreaterThanOrEqual(2100);
    expect(st).toBeLessThanOrEqual(7530);
    expect(st >= 6915 && st <= 7185).toBe(false);
  }
  expect(ds.length).toBeGreaterThan(25);
  expect(ds.length).toBeLessThan(70);
  // each one on the Jersey's top: a Jersey's height over the paving at its line or just beside it (a split-level
  // median: the upper side; a sloped one buries the Jersey's foot a little on its higher side), none floating or buried
  const off: string[] = [];
  for (const d of ds) {
    const es: number[] = [];
    for (const [dx, dz] of [
      [0, 0],
      [0.6, 0],
      [-0.6, 0],
      [0, 0.6],
      [0, -0.6],
    ]) {
      const top = field.top(d.x + dx, d.z + dz, d.y - 0.5);
      if (top) es.push(d.y - JERSEY_H - top.h);
    }
    if (es.length && !es.some((e) => e > -0.3 && e < 0.15))
      off.push(
        `${es.map((e) => e.toFixed(2))} at ${d.x.toFixed(0)},${d.z.toFixed(0)}`,
      );
  }
  expect(off).toEqual([]);
  expect(getAssetMeta('barrier_delineator').colliders ?? []).toEqual([]);
}, 900_000);

/**
 * Exit 3 at Cypress Hills St, westbound (`paintGore`): a chevron gore from the exit lane's tip on the parkway's edge line
 * out to the ramp's line at its wide end, the ramp's own line only past it, and the Jersey's nose with its 3 barrels
 * (1 + 2) just after it (aerial, westbound video 5:46-5:49).
 */
test('The Jackie: Exit 3 westbound gets its painted gore before the barrels', () => {
  const world = new World(jackieMap);
  const net = world.gen.net!;
  const field = world.gen.netField!;
  const own = jackieMap.network!.paintedGores?.length ?? 0;
  // (two `paintGore` patches: this one, then the Kew 13W link's)
  expect(net.paintedGores.length).toBe(own + 2);
  const gore = net.paintedGores[own];
  // its tip and wide end 34 m apart, the wide end 2-3.5 m across
  const m = gore.length / 2;
  const tip = [gore[0], gore[1]];
  const end = [gore[(m - 2) * 2], gore[(m - 2) * 2 + 1]];
  const out = [gore[(m - 1) * 2], gore[(m - 1) * 2 + 1]];
  expect(Math.hypot(end[0] - tip[0], end[1] - tip[1])).toBeGreaterThan(32);
  const wide = Math.hypot(out[0] - end[0], out[1] - end[1]);
  expect(wide).toBeGreaterThan(2);
  expect(wide).toBeLessThan(3.5);
  expect(net.noEdgeLines.get('5700488.0/0')).toEqual([[0, 103]]);
  // the barrels stand past the gore's wide end, at the Jersey's nose
  const nose = rigidNoses(net, field).find(
    (n) => n.way.id === '5700488.0' && n.side === 0,
  )!;
  expect(nose.rows).toEqual([1, 2]);
  expect(nose.s).toBeGreaterThan(103);
});
