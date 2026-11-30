import { expect, rs, test } from '@rstest/core';
import { appendFileSync } from 'node:fs';
import { jackie2Map } from '../../src/games/rally/maps/jackie-2/map';
import { sampleAt } from '../../src/games/rally/world/v2/alignment';
import { barrierPlan } from '../../src/games/rally/world/v2/mesh';
import { ST_DECK, WALL_CUT } from '../../src/games/rally/world/v2/network';
import { World } from '../../src/games/rally/world/world';

/**
 * Jackie 2's outer road edge from 1 000 to 5 600 m on both carriageways, every 25 m: rail, Jersey, deck parapet, cut
 * wall or an open verge. The self-check runs before each edge review pass; the list goes in its report (JACKIE_LOG).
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

const FROM = 1000;
const TO = 5600;
const STEP = 25;
const SHORT: Record<string, string> = {
  jersey: 'J',
  guard_rail: 'R',
  deck: 'D',
  wall: 'W',
  none: '.',
  ramp_rail: 'r',
};

test('jackie 2 outer edge by stage metre, both carriageways', () => {
  const world = new World(jackie2Map);
  const net = world.gen.net!;
  const field = world.gen.netField!;
  // per carriageway, per STEP bin: the kind that holds the most metres of it
  const bins = [new Map<number, Map<string, number>>(), new Map()];
  const put = (cw: number, st: number, kind: string) => {
    if (st < FROM || st >= TO) return;
    const b = Math.floor(st / STEP) * STEP;
    const m = bins[cw].get(b) ?? new Map<string, number>();
    m.set(kind, (m.get(kind) ?? 0) + 1);
    bins[cw].set(b, m);
  };
  for (const w of net.ways) {
    if (w.internal || (!w.stage && !w.corr)) continue;
    const cw = w.stage ? 0 : 1;
    const plan = barrierPlan(net, field, w, 1);
    for (let s = 0; s < w.al.length; s += 1) {
      const i = sampleAt(w.al, s);
      const st = w.stage ? w.al.s[i] : w.corr![i];
      if (!Number.isFinite(st)) continue;
      let kind = plan.find((p) =>
        p.runs.some(([a, b]) => s >= a && s <= b),
      )?.kind;
      if (!kind && w.st[i] === ST_DECK) kind = 'deck';
      if (!kind && w.wall[1][i] === WALL_CUT) kind = 'wall';
      put(cw, st, kind ?? 'none');
    }
  }
  // an exit ramp's outer rail where it runs off beside the stage road (within 15 m of its line): the edge there
  const stageWay = net.ways.find((w) => w.stage)!;
  const rampRail = new Set<number>();
  for (const w of net.ways) {
    if (w.internal || w.stage || w.corr || !w.into.some((o) => o?.stage))
      continue;
    for (const { kind, runs } of barrierPlan(net, field, w, 1))
      for (const [a, b] of runs)
        for (let s = a; s <= b && kind !== 'none'; s += 1) {
          const i = sampleAt(w.al, s);
          let best = 15;
          let st = NaN;
          for (let k = 0; k < stageWay.al.n; k++) {
            const d = Math.hypot(
              stageWay.al.x[k] - w.al.x[i],
              stageWay.al.z[k] - w.al.z[i],
            );
            if (d < best) {
              best = d;
              st = stageWay.al.s[k];
            }
          }
          if (st >= FROM && st < TO) rampRail.add(Math.floor(st / STEP) * STEP);
        }
  }
  const pick = (m?: Map<string, number>, b?: number) => {
    const k = m ? [...m].sort((p, q) => q[1] - p[1])[0][0] : '-';
    return k === 'none' && b !== undefined && rampRail.has(b) ? 'ramp_rail' : k;
  };
  report(
    'Outer edge every 25 m (J Jersey, R rail, r exit ramp rail, D deck parapet, W cut wall, . open verge, - no road)',
  );
  for (const [cw, name] of [
    [0, 'stage'],
    [1, 'opposite'],
  ] as const) {
    let line = '';
    const runs: string[] = [];
    let a = FROM;
    let k = '';
    for (let b = FROM; b < TO; b += STEP) {
      const kind = pick(bins[cw].get(b), cw === 0 ? b : undefined);
      line += SHORT[kind] ?? '-';
      if (kind !== k) {
        if (k) runs.push(`${a}-${b} ${k}`);
        a = b;
        k = kind;
      }
    }
    runs.push(`${a}-${TO} ${k}`);
    report(`${name}: ${line}`);
    report(`${name} runs: ${runs.join(', ')}`);
  }
  expect(bins[0].size).toBeGreaterThan(100);
});
