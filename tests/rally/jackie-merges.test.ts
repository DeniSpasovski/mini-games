import { expect, rs, test } from '@rstest/core';
import { appendFileSync } from 'node:fs';
import { jackieMap } from '../../src/games/rally/maps/jackie/map';
import type { Projection } from '../../src/games/rally/world/v2/alignment';
import {
  hostEdgeAcross,
  ST_DECK,
  ST_TUNNEL,
} from '../../src/games/rally/world/v2/network';
import { World } from '../../src/games/rally/world/world';

/**
 * Every ramp merging into or leaving another road on Jackie: across the join, from inside the ramp's pavement to inside
 * its host's, the drivable surface is paved all the way (no grass or gap between the two pavements) and has no step.
 * Walked where the host's edge lies within JOIN_GAP m of the ramp's own edge (the paved gore up to the island's nose), on
 * the parkway's own exits and entrances (into or out of the stage road or its other carriageway) between start and finish.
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
const report = (m: string) => {
  console.info(m);
  if (process.env.JACKIE_LOG) appendFileSync(process.env.JACKIE_LOG, `${m}\n`);
};

/** Gap between the ramp's pavement edge and its host's that is walked (m): inside the gore's nose. */
const JOIN_GAP = 3;
/** How far from its merge end a ramp is walked (m). */
const REACH = 160;
/** Probe spacing across the join and the largest height change between two probes (m). */
const STEP = 0.25;
const STEP_MAX = 0.12;

test('jackie 2 merges: paved and level from ramp to host', () => {
  const world = new World(jackieMap);
  const net = world.gen.net!;
  const field = world.gen.netField!;
  const near = new Map<number, Projection>();
  const bad: string[] = [];
  let walked = 0;
  for (const w of net.ways) {
    // (a `goreNose` patch keeps a thin real island there: the lane beside the start, NYC roadbed)
    if (w.internal || w.stage || w.goreNose !== undefined) continue;
    if (!w.merge0 && !w.merge1) continue;
    const L = w.al.length;
    for (let i = 0; i < w.al.n; i++) {
      const s = w.al.s[i];
      const host =
        w.merge0 && s < REACH
          ? w.into[0]
          : w.merge1 && L - s < REACH
            ? w.into[1]
            : null;
      if (!host || w.st[i] === ST_DECK || w.st[i] === ST_TUNNEL) continue;
      // (the parkway's own exits and entrances: into or out of either carriageway, between the start and the finish)
      if (!host.stage && !host.corr) continue;
      net.nearLines(w.al.x[i], w.al.z[i], 60, near, (q) => !q.stage);
      const ps = near.get(net.stage.index);
      if (!ps || ps.s < 1 || ps.s > net.stage.al.length - 1) continue;
      if (s < w.cut0 || s > L - w.cut1) continue;
      net.nearLines(w.al.x[i], w.al.z[i], 30, near, (q) => q !== host);
      const p = near.get(host.index);
      if (!p || p.s < host.cut0 || p.s > host.al.length - host.cut1) continue;
      const k = p.f < 0.5 ? p.i : Math.min(host.al.n - 1, p.i + 1);
      if (host.st[k] === ST_DECK || host.st[k] === ST_TUNNEL) continue;
      const e = hostEdgeAcross(net, host, p, w.al.tx[i], w.al.tz[i]);
      if (!e) continue;
      const pave = e.sg > 0 ? w.sec.paveL : w.sec.paveR;
      const gap = e.sg * e.u - pave;
      if (gap > JOIN_GAP || e.sg * e.u < 0.5) continue;
      walked++;
      // from just inside the ramp's edge to just inside the host's
      const a = e.sg * Math.min(pave - 0.3, e.sg * e.u - 0.3);
      const b = e.u + e.sg * 0.3;
      const n = Math.max(1, Math.ceil(Math.abs(b - a) / STEP));
      let prev: number | undefined;
      for (let q = 0; q <= n; q++) {
        const t = a + ((b - a) * q) / n;
        const x = w.al.x[i] + w.al.tz[i] * t;
        const z = w.al.z[i] - w.al.tx[i] * t;
        const top = field.top(x, z);
        const what = !top
          ? 'nothing'
          : top.surface === 'grass'
            ? 'grass'
            : prev !== undefined && Math.abs(top.h - prev) > STEP_MAX
              ? `a ${(top.h - prev).toFixed(2)} m step`
              : '';
        if (what) {
          net.nearLines(x, z, 200, near, (q) => !q.stage);
          const ps = near.get(net.stage.index);
          bad.push(
            `${w.id} s ${s.toFixed(0)} into ${host.id}: ${what} at ${t.toFixed(2)} m across (gap ${gap.toFixed(2)} m; ${x.toFixed(0)}, ${z.toFixed(0)}${ps ? `, stage ${ps.s.toFixed(0)} m` : ''})`,
          );
          break;
        }
        prev = top!.h;
      }
    }
  }
  report(`merges walked at ${walked} stations, ${bad.length} bad`);
  for (const m of bad) report(`  ${m}`);
  expect(walked).toBeGreaterThan(100);
  expect(bad).toEqual([]);
}, 900_000);
