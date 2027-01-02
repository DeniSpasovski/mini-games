import { writeFileSync } from 'node:fs';
import { describe, expect, test } from '@rstest/core';
import { ALL_MAPS } from '../../src/games/rally/maps/all';
import tunnelFixture from './fixtures/jackie-tunnel.json';
import {
  DRY_ZONES,
  type DryZone,
} from '../../src/games/rally/engine/world-shading';
import { nearestZones } from '../../src/games/rally/game/rain';
import { World } from '../../src/games/rally/world/world';
import {
  inPolygon,
  pointAt,
  projectOnSegment,
  valueAt,
} from '../../src/games/rally/world/v2/alignment';
import {
  arrowGlyph,
  barrierPlan,
  portalPlateText,
  skirtRow,
  tunnelRoofs,
} from '../../src/games/rally/world/v2/mesh';
import {
  netColliders,
  netInstances,
} from '../../src/games/rally/world/v2/dressing';
import {
  SKIRT_DEPTH,
  SKIRT_W,
  SLAB_SINKS,
} from '../../src/games/rally/world/road-slab';
import {
  DECK_DEPTH,
  ROAD_STEP,
  ST_DECK,
  ST_TUNNEL,
  WALL_CUT,
  WALL_FILL,
  WALL_NONE,
  jerseyFoot,
  runsOf,
  scaleAt,
  worldT,
} from '../../src/games/rally/world/v2/network';

/**
 * Road engine v2 invariants (world/v2/), for every stage of a map with a `network`: the solver's output is checked as
 * rules, not per site - one height per junction, smooth profiles, clearances at every crossing, roads on their own
 * sections.
 */
// (a stage on other ways of the network, `StageDef.line`, drives the same world: once per world)
const NET_STAGES = ALL_MAPS.filter((m) => m.network).flatMap((m) =>
  m.stages.filter((s) => !s.line).map((s) => [s.id, m, s] as const),
);
/** Drawn terrain this far above a pavement shows through it (m). */
const TERRAIN_OVER = 0.02;
/** Road paving (not verges or banks). */
const PAVED = /asphalt|concrete|tarmac|paint/;

describe.each(NET_STAGES)('v2 stage %s', (_id, base, stage) => {
  const t0 = performance.now();
  const world = new World(base, stage);
  const map = { ...world.map, id: stage.id };
  const ms = performance.now() - t0;
  const net = world.gen.net!;
  // (`NetworkDef.stageKept`: the ground is the map's v1 one and the network only draws on it - the checks of ground
  // the network owns don't apply; tests/rally/road-kept.test.ts holds such a map to its v1 drive)
  const kept = !!map.network?.stageKept;
  const field = world.gen.netField!;

  test('network summary', () => {
    const decks = net.ways.reduce(
      (a, w) => a + runsOf(w.st, ST_DECK).length,
      0,
    );
    const tunnels = net.ways.reduce(
      (a, w) => a + runsOf(w.st, ST_TUNNEL).length,
      0,
    );
    let cut = 0;
    let fill = 0;
    for (const w of net.ways)
      for (const s of [0, 1] as const) {
        cut += runsOf(w.wall[s], WALL_CUT).length;
        fill += runsOf(w.wall[s], WALL_FILL).length;
      }
    const kinds: Record<string, number> = {};
    for (const n of net.nodes.values())
      kinds[n.kind] = (kinds[n.kind] ?? 0) + 1;
    const tpls: Record<string, number> = {};
    for (const w of net.ways) tpls[w.tpl.id] = (tpls[w.tpl.id] ?? 0) + 1;
    console.info(
      `[${map.id}] world ${ms.toFixed(0)} ms; ${net.ways.length} ways, ${net.junctions.length} junctions ` +
        `(${net.junctions.filter((j) => j.nodes.length > 1).length} clusters), ${net.crossings.length} crossings, ` +
        `${decks} decks, ${tunnels} tunnels, ${cut} cut walls, ${fill} fill walls; nodes ${JSON.stringify(kinds)}; ` +
        `templates ${JSON.stringify(tpls)}; internal ${net.ways.filter((w) => w.internal).length}; missing patches ${net.missingPatches.length}`,
    );
    expect(net.missingPatches.length).toBe(0);
  });

  test('nothing grows or stands on a raised bed or its paved yard (NetworkDef.beds)', () => {
    const cs = world.scatter.chunkSize;
    for (const b of net.beds) {
      const pts = b.paving ?? [b.x - b.r, b.z - b.r, b.x + b.r, b.z + b.r];
      const xs = pts.filter((_, i) => i % 2 === 0);
      const zs = pts.filter((_, i) => i % 2 === 1);
      const on = (x: number, z: number) =>
        Math.hypot(x - b.x, z - b.z) < b.r ||
        (!!b.paving && inPolygon(b.paving, x, z));
      const bad: string[] = [];
      for (
        let cx = Math.floor(Math.min(...xs) / cs);
        cx <= Math.floor(Math.max(...xs) / cs);
        cx++
      )
        for (
          let cz = Math.floor(Math.min(...zs) / cs);
          cz <= Math.floor(Math.max(...zs) / cs);
          cz++
        )
          for (const inst of [
            ...world.scatter.chunk(cx, cz).instances,
            ...world.scatter.detail(cx, cz),
            ...world.scatter.nearDetail(cx, cz),
          ])
            if (on(inst.x, inst.z))
              bad.push(
                `${inst.asset} (${inst.x.toFixed(1)}, ${inst.z.toFixed(1)})`,
              );
      // (the grass cards drawn by the terrain keep off what the field calls occupied)
      for (let x = Math.min(...xs) + 0.25; x < Math.max(...xs); x += 0.5)
        for (let z = Math.min(...zs) + 0.25; z < Math.max(...zs); z += 0.5)
          if (on(x, z) && !field.occupied(x, z, 0.5))
            bad.push(`grass at (${x.toFixed(1)}, ${z.toFixed(1)})`);
      expect(bad.slice(0, 10)).toEqual([]);
    }
  });

  test('nothing grows on any asphalt road (field.occupied with plants)', () => {
    const cs = world.scatter.chunkSize;
    const chunks = new Set<string>();
    for (const w of net.ways) {
      if (w.internal) continue;
      for (let i = 0; i < w.al.n; i += 4)
        chunks.add(
          `${Math.floor(w.al.x[i] / cs)},${Math.floor(w.al.z[i] / cs)}`,
        );
    }
    // (the map's own scatter: plants, rocks, litter - not the props and people placed on purpose)
    const natural = new Set(world.map.scatter.map((r) => r.asset));
    // (a landmark's own plants are placed on purpose: Vodno's weeds on the sand piles across a closed side road)
    const spot = (i: { asset: string; x: number; z: number }) =>
      `${i.asset} ${i.x.toFixed(2)} ${i.z.toFixed(2)}`;
    const placed = new Set(
      world.landmarks.flatMap((l) => l.instances(world.analytic)).map(spot),
    );
    const onPaving = (x: number, z: number) => field.onPaving(x, z);
    const bad: string[] = [];
    for (const key of chunks) {
      const [cx, cz] = key.split(',').map(Number);
      for (const inst of world.scatter.standingOn(cx, cz, onPaving))
        if (
          natural.has(inst.asset) &&
          !placed.has(spot(inst)) &&
          // (a gravel road's grass tufts are its own)
          PAVED.test(field.top(inst.x, inst.z)?.surface ?? '') &&
          Math.abs(world.heightAt(inst.x, inst.z) - inst.y) < 0.5
        )
          bad.push(
            `${inst.asset} (${inst.x.toFixed(1)}, ${inst.z.toFixed(1)})`,
          );
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });

  test('hole water: only a surveyed stage has it (elsewhere the seeded puddles, puddles.ts)', () => {
    const al = net.stage.al;
    let defined = 0;
    for (let i = 0; i < al.n; i += 7)
      if (field.holeWater(al.x[i], al.z[i], 1) !== undefined) defined++;
    if (!map.network?.surveyed) {
      expect(defined).toBe(0);
      return;
    }
    expect(defined).toBeGreaterThan(0);
    // the lidar's low spots hold water in a downpour, also those out on the grass shoulder (relief.ts LOW_OUT)
    const w = net.ways.find((q) => q.relief)!;
    const rel = w.relief!;
    let wet = 0;
    let shoulder = 0;
    for (const p of rel.r.lows) {
      const st = (p.s0 + p.s1) / 2;
      const sv = st / rel.k;
      const i = Math.min(
        al.n - 2,
        al.s.findIndex((v) => v >= sv),
      );
      const x = w.al.x[i] + w.al.tz[i] * p.t;
      const z = w.al.z[i] - w.al.tx[i] * p.t;
      const d = field.holeWater(x, z, 1) ?? 0;
      if (d > 0) wet++;
      if (d > 0 && Math.abs(p.t) > rel.r.halfWidth(st) + 0.3) shoulder++;
      expect(field.holeWater(x, z, 0)).toBe(0);
    }
    console.info(
      `[${map.id}] low spots holding water in a downpour: ${wet} of ${rel.r.lows.length} (${shoulder} on the shoulder)`,
    );
    expect(wet).toBeGreaterThanOrEqual(rel.r.lows.length - 1);
    expect(shoulder).toBeGreaterThan(0);
  });

  test.runIf(!kept)('profiles are smooth and within grade', () => {
    let worst = 0;
    let at = '';
    for (const w of net.ways) {
      const { y, al } = w;
      if (w.internal) continue;
      for (let i = 2; i < al.n; i++) {
        // inside a junction polygon the junction's own surface is driven, not the way's
        if (al.s[i - 1] < w.cut0 + 2 || al.s[i] > al.length - w.cut1 - 2)
          continue;
        const g =
          Math.abs(y[i] - y[i - 1]) /
          (al.s[i] - al.s[i - 1] || 1) /
          (w.tpl.maxGrade / 0.12);
        if (g > worst) {
          worst = g;
          at = `${w.id} @${al.s[i].toFixed(0)} (${al.x[i].toFixed(0)}, ${al.z[i].toFixed(0)})`;
        }
      }
    }
    console.info(
      `[${map.id}] steepest way grade (per 12 % allowed) ${(worst * 100).toFixed(1)}% at ${at}`,
    );
    expect(worst).toBeLessThan(0.17);
  });

  test('crossings keep their clearance', () => {
    let bad = 0;
    let worst = Infinity;
    let at = '';
    for (const c of net.crossings) {
      if (c.overSlab) continue;
      const yu =
        c.upper.y[Math.round(c.sU / (c.upper.al.length / (c.upper.al.n - 1)))];
      const yl =
        c.lower.y[Math.round(c.sL / (c.lower.al.length / (c.lower.al.n - 1)))];
      const gap = yu - yl;
      if (gap < worst) {
        worst = gap;
        at = `${c.upper.id} over ${c.lower.id} (${c.x.toFixed(0)}, ${c.z.toFixed(0)})`;
      }
      if (gap < 4) bad++;
    }
    console.info(
      `[${map.id}] tightest crossing ${worst.toFixed(2)} m: ${at}; ${bad} under 4 m`,
    );
    expect(bad).toBe(0);
  });

  test('walls never stand on or beside another road at its level', () => {
    let bad = 0;
    let at = '';
    for (const w of net.ways)
      for (const side of [0, 1] as const) {
        const sg = side === 0 ? 1 : -1;
        const foot = side === 0 ? w.sec.footL : w.sec.footR;
        for (let i = 0; i < w.al.n; i++) {
          if (w.wall[side][i] === WALL_NONE || w.wallLane[side][i]) continue;
          const l = foot + w.tpl.daylight.wallOffset + 0.3;
          const x = w.al.x[i] + w.al.tz[i] * l * sg;
          const z = w.al.z[i] - w.al.tx[i] * l * sg;
          const y = net.surfaceAt(w, i, 0, sg * foot);
          // (at its level = within ROAD_STEP: a wall between two roads further apart is the step between them)
          const o = field.sectionByOther(x, z, y, w, 0, ROAD_STEP);
          // (a way's joint end on the next way of the same road, wider there: that wall eases out to the wider
          // one's line, mesh-walls.ts `jointStep`; the two halves of a road running through a T are such a pair)
          const end = i === 0 ? 0 : i === w.al.n - 1 ? 1 : null;
          const node = end === null ? undefined : net.nodes.get(w.nodes[end]);
          const joint =
            end !== null &&
            !!o &&
            o.nodes.includes(w.nodes[end]) &&
            (node?.kind === 'joint' ||
              (!!node?.through?.includes(w) && node.through.includes(o)));
          if (o && !joint) {
            bad++;
            if (!at)
              at = `${w.id} side ${side} @${w.al.s[i].toFixed(0)} on ${o.id} (${x.toFixed(0)}, ${z.toFixed(0)})`;
          }
        }
      }
    console.info(
      `[${map.id}] wall samples on another road: ${bad}${at ? ` (first ${at})` : ''}`,
    );
    expect(bad).toBe(0);
  });

  test('a wall running up to a joint runs on into the next way (no gap at the node)', () => {
    // (the same road in two ways: a wall a sample or two short of the node on one side and the next way's wall
    // likewise is one wall cut in two - both end samples carry it, `Network.jointWalls`)
    let joints = 0;
    const bad: string[] = [];
    const near = (
      w: (typeof net.ways)[number],
      atEnd: boolean,
      side: 0 | 1,
    ) => {
      const n = w.al.n;
      for (let d = 0; d <= 3; d++) {
        const i = atEnd ? n - 1 - d : d;
        if (i < 0 || i >= n || w.st[i] === ST_DECK || w.wallLane[side][i])
          return -1;
        if (w.wall[side][i] !== WALL_NONE) return d;
      }
      return -1;
    };
    for (const nd of net.nodes.values()) {
      if (nd.kind !== 'joint' || nd.ends.length !== 2) continue;
      const [a, b] = nd.ends;
      if (
        (a.atEnd ? a.way.merge1 : a.way.merge0) ||
        (b.atEnd ? b.way.merge1 : b.way.merge0)
      )
        continue;
      for (const sa of [0, 1] as const) {
        const sb = a.atEnd !== b.atEnd ? sa : ((1 - sa) as 0 | 1);
        const da = near(a.way, a.atEnd, sa);
        const db = near(b.way, b.atEnd, sb);
        if (da < 0 || db < 0) continue;
        const ka = a.way.wall[sa][a.atEnd ? a.way.al.n - 1 - da : da];
        const kb = b.way.wall[sb][b.atEnd ? b.way.al.n - 1 - db : db];
        if (ka !== kb) continue;
        joints++;
        if (da || db)
          bad.push(`${a.way.id}/${sa} ${da} + ${b.way.id}/${sb} ${db}`);
      }
    }
    console.info(
      `[${map.id}] walls through joints: ${joints}, short of the node: ${bad.length}`,
    );
    expect(bad).toEqual([]);
  });

  test('a street keeps its sidewalks and surveyed width on the short block before a junction (streetAhead)', () => {
    if (map.id !== 'jackie') return;
    const width = (id: string) => {
      const { paveL, paveR, left, right } = net.ways.find(
        (w) => w.id === id,
      )!.sec;
      const walk = (es: { kind: string }[]) =>
        es.some((e) => e.kind === 'sidewalk');
      return [paveL + paveR, walk(left), walk(right)];
    };
    // Grenfell St's 32 m block, Markwood Rd's 44 m one, Myrtle Ave's one lane each way and parking
    expect(width('5704060.1')).toEqual([expect.closeTo(9.05, 1), true, true]);
    expect(width('5705431.1')).toEqual([expect.closeTo(10, 1), true, true]);
    expect(width('732709802.3')).toEqual([expect.closeTo(10.5, 1), true, true]);
    // no sidewalk along Cypress Ave's bank to the parkway
    expect(width('46869121.3')).toEqual([
      expect.closeTo(11.93, 1),
      true,
      false,
    ]);
  });
  test('every merge end runs onto its host road at its level', () => {
    let merges = 0;
    let bad = 0;
    let at = '';
    for (const w of net.ways)
      for (const e of [0, 1] as const) {
        const host = w.into[e];
        // (a split's branch runs on beside its sibling on their one deck, `splitDecks`)
        // (nor a way wholly on a survey plaza: that is its paving, neither road has a ribbon of its own there)
        if (!host || w.split?.[e] || w.cut0 >= w.al.length) continue;
        merges++;
        // the last 20 m before the merge node: the way's centre reaches the host's pavement (the mesh stitches the
        // rest) at the host's height
        let ok = false;
        for (let i = 0; i < w.al.n; i++) {
          const d = e === 0 ? w.al.s[i] : w.al.length - w.al.s[i];
          if (d > 20) continue;
          const o = field.pavedByOther(
            w.al.x[i],
            w.al.z[i],
            w.y[i],
            w,
            2.5,
            0.6,
          );
          if (o === host) ok = true;
        }
        if (!ok) {
          bad++;
          let dh = Infinity;
          let dist = Infinity;
          for (let i = 0; i < w.al.n; i++) {
            const d = e === 0 ? w.al.s[i] : w.al.length - w.al.s[i];
            if (d > 12) continue;
            const t = field.top(w.al.x[i], w.al.z[i]);
            if (t) dh = Math.min(dh, Math.abs(t.h - w.y[i]));
            const o = field.pavedByOther(
              w.al.x[i],
              w.al.z[i],
              w.y[i],
              w,
              3,
              50,
            );
            if (o === host) dist = 0;
          }
          at += `${at ? '; ' : ''}${w.id} end ${e} into ${host.id} (dh ${dh.toFixed(2)}, on host within 3 m: ${dist === 0})`;
        }
      }
    console.info(
      `[${map.id}] merges ${merges}, not on their host: ${bad}${at ? ` (first ${at})` : ''}`,
    );
    // (the parkway's ramps; a country road's side streets meet it at junctions; a forest stage has none)
    if (map.network!.pack === 'nyc') expect(merges).toBeGreaterThan(0);
    expect(bad).toBe(0);
  });

  test('the other carriageway follows the stage road', () => {
    let worst = 0;
    let at = '';
    let n = 0;
    for (const w of net.ways) {
      if (!w.corr) continue;
      for (let i = 0; i < w.al.n; i++) {
        const st = w.corr[i];
        if (Number.isNaN(st)) continue;
        // not where the carriageway has a crossing of its own to clear (a ramp over it as it leaves the corridor),
        // nor past the stage road's ends
        // (a crossing over this carriageway alone holds it down over the grade cone around its dip)
        if (
          net.debug.dips.some(
            (d) => d.w === w && Math.abs(d.s - w.al.s[i]) < 260,
          )
        )
          continue;
        if (st < 20 || st > net.stage.al.length - 20) continue;
        n++;
        // (on its surveyed height over the stage road's there, `corridorRise`)
        const rise = net.rises.get(w)?.[i] ?? 0;
        const d = Math.abs(
          w.y[i] - valueAt(net.stage.al, net.stage.y, st) - rise,
        );
        if (d > worst) {
          worst = d;
          at = `${w.id} @${w.al.s[i].toFixed(0)} (stage ${st.toFixed(0)} m)`;
        }
      }
    }
    console.info(
      `[${map.id}] corridor samples ${n}, worst height difference ${worst.toFixed(2)} m at ${at}`,
    );
    // (a single carriageway has no other one)
    if (net.ways.some((w) => w.corr)) expect(n).toBeGreaterThan(0);
    expect(worst).toBeLessThan(0.35);
  });

  test('Jackie start median: the westbound carriageway on its lidar height, the strip to it paved, the Jersey full height', () => {
    if (map.id !== 'jackie') return;
    // (Deni, run 214, HUD ~70: "start lane barrier lower + ground visible" - the westbound carriageway lay on our
    // profile, 3DEP lidar has it 0.3-0.5 m higher at 260-340 m; between them a grass strip under the Jersey)
    const st = net.stage;
    const at = (w: typeof st, s: number) => {
      let j = 0;
      while (j < w.al.n - 2 && w.al.s[j + 1] < s) j++;
      return j;
    };
    let risen = 0;
    for (const [w, r] of net.rises)
      for (let i = 0; i < w.al.n; i++) {
        const c = w.corr?.[i];
        if (c !== undefined && c > 290 && c < 340) {
          expect(r[i]).toBeGreaterThan(0.2);
          expect(r[i]).toBeLessThan(0.6);
          risen++;
        }
      }
    expect(risen).toBeGreaterThan(5);
    // the median strip from our pavement edge to the westbound one is paved (a median gore on its carriageway)
    const wb = net.ways.find((w) => w.id === '886750772.0')!;
    expect(wb.gore?.median?.some((v) => v === 1)).toBe(true);
    // the Jersey's foot within 0.25 m of our pavement edge from the handover on (it read as a low barrier on a step)
    for (let s = 248; s <= 300; s += 4) {
      const i = at(st, s);
      const edge = net.surfaceAt(st, i, 0, st.sec.paveL);
      expect(Math.abs(jerseyFoot(net, st, 0, i, 0) - edge)).toBeLessThan(0.25);
      expect(st.medianEdge!.gap[i]).toBeLessThan(2.3);
    }
  });

  test('stage width: the surveyed width per station, the template section near a tunnel or another pavement', () => {
    // network_survey.py `stage.widths` (NYC roadbed, smoothed 200 m, 5.6-7.0 m) -> Network.stageScale
    const w = net.stage;
    const ws = map.network!.data.stage.widths;
    if (!ws?.length) return;
    const tpl = w.sec.paveL + w.sec.paveR;
    // (`stage.boreWidths`: the survey's widths run on through the bores, no hold)
    const bore = !!map.network!.data.stage.boreWidths;
    // (the route's metres: the run-out past its end has no survey stations, it keeps the template)
    const scale = world.road.runoutFrom / map.network!.data.stage.length;
    let n = 0;
    let off = 0;
    let worst = 0;
    let tunnelWide = 0;
    let tunnel = 0;
    // along distance to the stage's tunnel (the hold + the ease back are not survey widths)
    const toTunnel = new Float64Array(w.al.n).fill(Infinity);
    for (let i = 0; i < w.al.n; i++)
      if (w.st[i] === ST_TUNNEL)
        for (let j = 0; j < w.al.n; j++)
          toTunnel[j] = Math.min(toTunnel[j], Math.abs(w.al.s[j] - w.al.s[i]));
    for (let i = 0; i < w.al.n; i++) {
      const width = tpl * scaleAt(w, i);
      if (w.st[i] === ST_TUNNEL && !bore) {
        tunnel++;
        if (Math.abs(width - tpl) > 1e-9) tunnelWide++;
        continue;
      }
      if (toTunnel[i] < 260 && !bore) continue; // held near the tunnel, easing back
      if (w.al.s[i] > world.road.runoutFrom) continue;
      // held where another pavement touches the stage edge (a ramp, a gore), easing back
      if ((net.debug.widthHeld?.[i] ?? Infinity) < 100) continue;
      const m = w.al.s[i] / scale;
      let j = 0;
      while (j + 1 < ws.length && ws[j + 1][0] < m) j++;
      const want = Math.min(tpl, ws[Math.min(j, ws.length - 1)][1]);
      const want2 = Math.min(tpl, ws[Math.min(j + 1, ws.length - 1)][1]);
      const d = Math.max(
        0,
        Math.min(Math.abs(width - want), Math.abs(width - want2)) -
          Math.abs(want2 - want),
      );
      worst = Math.max(worst, d);
      if (d > 0.05) off++;
      n++;
    }
    console.info(
      `[${map.id}] stage width: ${n} samples narrowed (worst ${worst.toFixed(3)} m off the survey), ${tunnel} tunnel samples, ${tunnelWide} not at the template`,
    );
    expect(n).toBeGreaterThan(w.al.n / 2);
    expect(off).toBe(0);
    expect(tunnelWide).toBe(0);
  });

  test.runIf(!kept)(
    'road slab: the drawn terrain sinks under the pavement, the verge drops at kerbless edges, skirts drawn',
    () => {
      // main's road-slab rules on v2 sections (NetField.meshSink): full SLAB_SINKS.asphalt from 1 m inside the edge,
      // a shallow drop just past a kerbless edge, nothing far out; physics (`ground`) keeps the uncut land
      const w = net.stage;
      const fr = { x: 0, z: 0, tx: 0, tz: 0 };
      let inside = 0;
      let insideBad = 0;
      let edgeBad = 0;
      let edgeAt = '';
      let n = 0;
      for (let i = 2; i < w.al.n - 2; i += 7) {
        if (w.st[i] === ST_DECK || w.st[i] === ST_TUNNEL) continue;
        const s = w.al.s[i];
        if (s < w.cut0 + 5 || s > w.al.length - w.cut1 - 5) continue;
        pointAt(w.al, s, fr);
        // (section laterals: the stage pavement is narrowed to its surveyed width per station)
        const at = (t: number): [number, number] => [
          fr.x + fr.tz * worldT(w, i, 0, t),
          fr.z - fr.tx * worldT(w, i, 0, t),
        ];
        const mid = Math.min(1.5, (w.sec.paveL * scaleAt(w, i)) / 2);
        const [xi, zi] = at(w.sec.paveL - mid);
        n++;
        // (the v2 slab's own sink: a map's `terrain.meshSink` - Vodno's lots - may sink the drawn land deeper)
        const si = field.meshSink(xi, zi);
        inside = Math.max(inside, si);
        if (si < (w.tpl.sink ?? SLAB_SINKS.asphalt) - 1e-6 && mid >= 1)
          insideBad++;
        if (w.sec.left[0]?.kind !== 'kerb') {
          const [xe, ze] = at(w.sec.paveL + 0.1);
          const se = field.meshSink(xe, ze);
          // past the edge: only the verge drop, unless another pavement, a paved gap or a junction's / plaza's paving lies there
          const inJunction =
            net.junctions.some((j) => inPolygon(j.poly, xe, ze)) ||
            field.gapPaved(xe, ze) ||
            field.plazaDrawn(xe, ze, 0) !== undefined;
          // (or a step: land 0.6 m further out lies STEP_MIN lower, the drawn land drops to it - NetField.stepCut)
          const [xo, zo] = at(w.sec.paveL + 0.7);
          const step = field.ground(xe, ze) - field.ground(xo, zo) > 0.3;
          // (or a wall face's cut: a median barrier beside the edge, the land at its foot drops to the low side)
          const held = field.wallCut(xe, ze) >= se - 1e-6;
          // (or a raised planting bed's edge, `medianBeds`: the median Jersey holds the bed, the land at its toe stays
          // under the pavement edge and the bed's lawn lies over it)
          const bed = net.medianBedRise(w, i) > 0;
          if (
            !bed &&
            se > 0.0401 &&
            !step &&
            !held &&
            !inJunction &&
            !field.pavedByOther(xe, ze, w.y[i], w, 0.2, 3)
          ) {
            edgeBad++;
            edgeAt ||= `${s.toFixed(0)} m (${xe.toFixed(1)}, ${ze.toFixed(1)}) sink ${se.toFixed(3)}`;
          }
        }
      }
      console.info(
        `[${map.id}] slab sink: ${n} samples, ${insideBad} shallow inside, ${edgeBad} deep past the edge ${edgeAt}`,
      );
      expect(n).toBeGreaterThan(50);
      // (a gravel stage sinks deeper: its potholes and ruts, `Template.sink`)
      const sink = w.tpl.sink ?? SLAB_SINKS.asphalt;
      expect(inside).toBeCloseTo(sink, 5);
      expect(insideBad).toBe(0);
      expect(edgeBad).toBe(0);
      // the skirt: the slab's side below each kerbless pavement edge - SKIRT_DEPTH down, SKIRT_W out, not the old
      // 0.45 m body; left out where its toe lies on another way's pavement
      let rows = 0;
      let closed = 0;
      let under = 0;
      let underAt = '';
      for (const s of [0, 1] as const) {
        if ((s === 0 ? w.sec.left : w.sec.right)[0]?.kind === 'kerb') continue;
        for (let d = w.cut0 + 2; d < w.al.length - w.cut1 - 2; d += 23) {
          const r = skirtRow(net, field, w, d, s === 0);
          rows++;
          // (beside the paved median, `medianGores`, the edge runs on into its paving: closed by design)
          const j = Math.round(d / (w.al.length / (w.al.n - 1)));
          const median = s === 0 && (w.medianEdge?.gap[j] ?? 0) > 0;
          if (!r.open && !median) closed++;
          expect(r.edge[1] - r.toe[1]).toBeCloseTo(SKIRT_DEPTH, 6);
          expect(
            Math.hypot(r.toe[0] - r.edge[0], r.toe[2] - r.edge[2]),
          ).toBeCloseTo(SKIRT_W, 3);
          // the toe lies under the drawn verge (the terrain mesh covers it)
          // (on the ground, no wall on that side: a deck / wall face has its own side)
          const k = Math.round(d / (w.al.length / (w.al.n - 1)));
          const bare =
            w.st[k] !== ST_DECK &&
            w.st[k] !== ST_TUNNEL &&
            w.wall[s][k] === WALL_NONE;
          // (the city street space paved there is drawn too)
          const drawn = Math.max(
            world.gen.meshHeight(r.toe[0], r.toe[2]),
            field.underDrawn(r.toe[0], r.toe[2]) ?? -Infinity,
          );
          // (over land more than 0.1 m lower - a step - the slab side goes on as a face down to it, up to 4 m)
          const faced = drawn < r.toe[1] - 0.1 && drawn > r.toe[1] - 4;
          if (r.open && bare && !faced && drawn < r.toe[1] - 0.01) {
            under++;
            underAt ||= `${d.toFixed(0)} m side ${s}: toe ${r.toe[1].toFixed(2)} drawn ${drawn.toFixed(2)}`;
          }
        }
      }
      console.info(
        `[${map.id}] skirt rows ${rows}, ${closed} on other paving, ${under} toes in the air ${underAt}`,
      );
      expect(rows).toBeGreaterThan(100);
      expect(under).toBeLessThan(rows * 0.02);
      expect(closed).toBeLessThan(rows / 2);
      // a survey plaza's paving meets a slab top / a junction's paving at its level (the shared-edge hold): no step
      // over 5 cm, but where the paving lies between two structures that disagree
      const edges = field.plazaEdgeSteps();
      const steps = edges.filter((e) => !e.between && e.step > 0.05);
      console.info(
        `[${map.id}] plaza edges ${edges.length}, ${edges.filter((e) => e.between).length} between disagreeing structures, ${steps.length} steps > 5 cm ${steps
          .slice(0, 3)
          .map((e) => `${e.x},${e.z} ${e.step.toFixed(2)}`)
          .join(' | ')}`,
      );
      if (net.plazas.length) expect(edges.length).toBeGreaterThan(100);
      // (disagreeing structures stay rare: a junction / slab rule that drifts shows up here, not as exemptions)
      expect(edges.filter((e) => e.between).length).toBeLessThanOrEqual(
        edges.length * 0.1,
      );
      expect(steps).toEqual([]);
    },
  );

  test('survey: real roadbed widths and spot heights, never near a tunnel', () => {
    const sv = map.network!.data;
    if (!sv.survey) return;
    // the template pavement is scaled to the surveyed curb-to-curb width (within the scale guard 0.75..1.4)
    let scaled = 0;
    let off = 0;
    for (const w of net.ways) {
      const want = w.tags.width;
      if (!want || w.stage || w.internal) continue;
      const have = w.sec.paveL + w.sec.paveR;
      if (Math.abs(have - want) < 0.05) scaled++;
      else if (Math.abs(have / want - 1) < 0.25) off++;
    }
    console.info(
      `[${map.id}] survey: ${scaled} ways at their surveyed width, ${off} near it; ${net.debug.surveyed} profile samples on spot heights`,
    );
    // (widths only where the survey has a roadbed map: NYC planimetrics)
    if (sv.edges.some((e) => e.surveyWidth))
      expect(scaled).toBeGreaterThan(100);
    expect(net.debug.surveyed).toBeGreaterThan(200);
  });

  test('the Queens Blvd tunnel stays as designed (fixture)', () => {
    if (map.id !== 'jackie') return;
    const fx = tunnelFixture.ways as Record<
      string,
      { sec: number[]; runs: number[][]; rows: number[][] }
    >;
    const tunnels = net.ways.filter((w) => runsOf(w.st, ST_TUNNEL).length);
    expect(tunnels.map((w) => w.id).sort()).toEqual(Object.keys(fx).sort());
    for (const w of tunnels) {
      const f = fx[w.id];
      expect(
        [w.sec.paveL, w.sec.paveR, w.sec.footL, w.sec.footR].map(
          (v) => +v.toFixed(3),
        ),
      ).toEqual(f.sec);
      expect(runsOf(w.st, ST_TUNNEL)).toEqual(f.runs);
      const [a] = f.runs[0];
      let worst = 0;
      f.rows.forEach(([s, x, z, y]) => {
        const i = w.al.s.findIndex((v) => Math.abs(v - s) < 0.01);
        expect(i).toBeGreaterThanOrEqual(Math.max(0, a - 15));
        worst = Math.max(
          worst,
          Math.abs(w.al.x[i] - x),
          Math.abs(w.al.z[i] - z),
          Math.abs(w.y[i] - y),
        );
      });
      expect(worst).toBeLessThan(0.02);
    }
  });

  test('the Queens Blvd hall: low walls and columns on the outer barriers only, the median a barrier; its plates', () => {
    if (map.id !== 'jackie') return;
    // (Deni: no pillars in the middle; pillars and lowered walls on the outer barriers, the outer lanes seen through):
    // the low wall + column row is the lane's wall on its parkway side (`hallColumns`), none on the parkway bores
    const parkway = [
      net.stage,
      ...net.ways.filter(
        (q) => q.tpl.id === 'nyc_parkway_twin' && q.st.includes(ST_TUNNEL),
      ),
    ];
    const nearParkway = (x: number, z: number, r = 6) =>
      parkway.some((q) => {
        for (let k = 0; k < q.al.n; k++)
          if (Math.hypot(q.al.x[k] - x, q.al.z[k] - z) < r) return true;
        return false;
      });
    for (const w of parkway)
      for (const side of [0, 1])
        expect(
          w.wallLane[side].some((v, i) => v && w.st[i] === ST_TUNNEL),
        ).toBe(false);
    // (Union Tpke's lanes under Queens Blvd, one beside each carriageway)
    const lanes = net.ways.filter((q) =>
      ['473006783.0', '608343130.0'].includes(q.id),
    );
    expect(lanes.length).toBe(2);
    for (const w of lanes) {
      const [a, b] = runsOf(w.st, ST_TUNNEL)[0];
      const n = b - a + 1;
      const sides = [0, 1].map((side) => {
        let lane = 0;
        let toParkway = 0;
        for (let i = a; i <= b; i++) {
          if (!w.wallLane[side][i]) continue;
          lane++;
          const sg = side === 0 ? 1 : -1;
          const foot = side === 0 ? w.sec.footL : w.sec.footR;
          const t = worldT(w, i, 0, sg * (foot + 2));
          if (
            nearParkway(w.al.x[i] + w.al.tz[i] * t, w.al.z[i] - w.al.tx[i] * t)
          )
            toParkway++;
        }
        return { lane, toParkway };
      });
      console.info(
        `[hall] ${w.id}: lane walls ${sides.map((v) => v.lane).join(' / ')} of ${n}`,
      );
      // one side is the hall's outer barrier (to the parkway), the other the cut wall
      const inner = sides[0].lane > sides[1].lane ? 0 : 1;
      expect(sides[inner].lane).toBeGreaterThan(n * 0.6);
      expect(sides[inner].toParkway).toBeGreaterThan(sides[inner].lane * 0.9);
      expect(sides[1 - inner].lane).toBe(0);
    }
    // the stage's entry plates: the street over it and the clearance under its girders (12'-10", map `tunnels`)
    const [i0, i1] = runsOf(net.stage.st, ST_TUNNEL)[0];
    // the median: a barrier the whole way through, between the stage and the opposite carriageway (drive videos)
    const h0 = net.stage.al.s[i0];
    const h1 = net.stage.al.s[i1];
    let median = 0;
    for (const p of barrierPlan(net, field, net.stage, 0))
      for (const [a, b] of p.runs)
        median += Math.max(0, Math.min(b, h1) - Math.max(a, h0));
    expect(median / (h1 - h0)).toBeGreaterThan(0.95);
    const text = portalPlateText(net, net.stage, i0, i0, i1);
    expect(text?.clearance).toBe(`12'-10"`);
    expect(text?.name).toMatch(/Queens/);
    expect(portalPlateText(net, net.stage, i1, i0, i1)).toBeUndefined();
  });

  test('parkway lamps: right side only, set back on the land (drive videos)', () => {
    const tpl = net.stage.tpl;
    if (tpl.lampSide !== 'right') return;
    const lamps = netInstances(net, field, 1, () => false).filter(
      (o) => o.asset === (tpl.lampAsset ?? 'street_lamp'),
    );
    const w = net.stage;
    const fr = { x: 0, z: 0, tx: 0, tz: 0 };
    let right = 0;
    let left = 0;
    for (let d = w.cut0; d < w.al.length - w.cut1; d += 4) {
      pointAt(w.al, d, fr);
      for (const o of lamps) {
        const dx = o.x - fr.x;
        const dz = o.z - fr.z;
        if (Math.abs(dx * fr.tx + dz * fr.tz) > 2) continue;
        const t = dx * fr.tz - dz * fr.tx;
        if (
          t < 0 &&
          -t > w.sec.paveR + 1 &&
          -t < w.sec.paveR + tpl.lampOff! + 0.6
        )
          right++;
        if (t > 0 && t < w.sec.paveL + 3) left++;
      }
    }
    console.info(
      `[${map.id}] stage lamps: ${right} right, ${left} left / on the median`,
    );
    expect(right).toBeGreaterThan(40);
    expect(left).toBe(0);
  });

  test('land between neighbouring roads follows their edges (no mound between the carriageways)', () => {
    const fr = { x: 0, z: 0, tx: 0, tz: 0 };
    let n = 0;
    let bad = 0;
    let at = '';
    for (const w of net.ways) {
      if (!w.corr) continue;
      for (let i = 0; i < w.al.n; i += 3) {
        const st = w.corr[i];
        if (Number.isNaN(st) || w.st[i] !== 0) continue;
        const k = Math.round(st / (net.stage.al.length / (net.stage.al.n - 1)));
        if (net.stage.st[k] !== 0) continue;
        pointAt(net.stage.al, st, fr);
        const gap =
          Math.hypot(w.al.x[i] - fr.x, w.al.z[i] - fr.z) -
          Math.max(w.sec.footL, w.sec.footR) -
          Math.max(net.stage.sec.footL, net.stage.sec.footR);
        if (gap < 2 || gap > 24) continue;
        const mx = (w.al.x[i] + fr.x) / 2;
        const mz = (w.al.z[i] + fr.z) / 2;
        if (net.junctions.some((j) => inPolygon(j.poly, mx, mz))) continue;
        n++;
        const top =
          Math.max(w.y[i], valueAt(net.stage.al, net.stage.y, st)) +
          0.4 +
          0.25 +
          // (a raised planting bed stands that much higher by design, `medianBeds`)
          net.medianBedRise(w, i);
        const g = field.ground(mx, mz);
        if (g > top) {
          bad++;
          at ||= `${w.id} @${w.al.s[i].toFixed(0)}: ground ${g.toFixed(2)} > ${top.toFixed(2)}`;
        }
      }
    }
    console.info(
      `[${map.id}] between carriageways: ${n} samples, ${bad} mounds ${at}`,
    );
    expect(bad).toBeLessThanOrEqual(Math.ceil(n * 0.02));
  });

  test('colliders are never solid on another road pavement', () => {
    const cols = netColliders(net, field);
    let bad = 0;
    for (const c of cols) {
      const top = field.top(c.x, c.z, c.y + c.h);
      // a collider centre on a drivable surface that lies inside its height band (not the road it stands on)
      if (top && top.h > c.y + 0.35 && top.h < c.y + c.h - 0.2) bad++;
    }
    console.info(
      `[${map.id}] colliders ${cols.length}, ${bad} through pavement`,
    );
    expect(bad).toBeLessThanOrEqual(Math.ceil(cols.length * 0.01));
  });

  test("the map's own walls along a sidewalk are solid all along", () => {
    const cols = netColliders(net, field).filter((c) => c.kind === 'box');
    for (const { at } of net.sidewalkWalls)
      for (let k = 2; k < at.length; k += 2) {
        const x = (at[k - 2] + at[k]) / 2;
        const z = (at[k - 1] + at[k + 1]) / 2;
        const h = field.top(x, z)?.h ?? field.ground(x, z);
        expect(
          cols.some(
            (c) =>
              Math.hypot(c.x - x, c.z - z) < 0.5 &&
              c.y < h + 0.2 &&
              c.y + c.h > h + 0.8,
          ),
        ).toBe(true);
      }
  });

  test('parkway cut walls have a concrete barrier at their foot (drive videos)', () => {
    const w = net.stage;
    if (!w.tpl.cutBarrier) return;
    let wallM = 0;
    let covered = 0;
    for (const side of [0, 1] as const) {
      // (every run of that kind: a stretch's outer barrier can be the same concrete barrier)
      const runs = {
        runs: barrierPlan(net, field, w, side)
          .filter((p) => p.kind === w.tpl.cutBarrier)
          .flatMap((p) => p.runs),
      };
      const cut = runsOf(w.wall[side], WALL_CUT);
      for (const [a, b] of cut) {
        const s0 = w.al.s[a];
        const s1 = w.al.s[b];
        if (s1 - s0 < 12) continue;
        wallM += s1 - s0;
        for (const [r0, r1] of runs?.runs ?? [])
          covered += Math.max(0, Math.min(s1, r1) - Math.max(s0, r0));
      }
    }
    console.info(
      `[${map.id}] stage cut walls ${wallM.toFixed(0)} m, barrier at the foot ${covered.toFixed(0)} m`,
    );
    if (wallM > 0) expect(covered / wallM).toBeGreaterThan(0.6);
  });

  test.runIf(!kept)('the stage road surface is the physics surface', () => {
    const r = world.road;
    let worst = 0;
    for (let d = 20; d < r.length - 20; d += 37) {
      const s = r.at(d);
      const top = field.top(s.x, s.z, s.y);
      expect(top).toBeDefined();
      worst = Math.max(worst, Math.abs(top!.h - s.y));
    }
    console.info(`[${map.id}] stage centre vs surface: ${worst.toFixed(3)} m`);
    expect(worst).toBeLessThan(0.1);
  });

  test('every bore is a dark roof zone over its own floor, eased in at both portals', () => {
    const zones = tunnelRoofs(net);
    let bores = 0;
    for (const w of net.ways) {
      if (!w.slab) continue;
      for (const [i0, i1] of runsOf(w.st, ST_TUNNEL)) {
        bores++;
        const im = Math.round((i0 + i1) / 2);
        const p = { x: w.al.x[im], z: w.al.z[im] };
        const y = net.surfaceAt(w, im, 0, 0);
        const over = zones.filter((z) => {
          const abx = z.bx - z.ax;
          const abz = z.bz - z.az;
          const t = Math.min(
            1,
            Math.max(
              0,
              ((p.x - z.ax) * abx + (p.z - z.az) * abz) /
                (abx * abx + abz * abz),
            ),
          );
          return (
            Math.hypot(p.x - z.ax - abx * t, p.z - z.az - abz * t) < z.radius &&
            y < z.top
          );
        });
        expect(over.length).toBeGreaterThan(0);
        for (const z of over) expect(z.shade).toBeGreaterThan(0.5);
      }
    }
    // (bores side by side share one row of zones: one portal zone per hall end at least)
    const a = zones.filter((z) => (z.ends ?? 0) & 1).length;
    const b = zones.filter((z) => (z.ends ?? 0) & 2).length;
    expect(zones.length > 0).toBe(bores > 0);
    if (!bores) return;
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThanOrEqual(bores);
    expect(b).toBeGreaterThan(0);
    expect(b).toBeLessThanOrEqual(bores);
  });

  test('inside any bore the nearest DRY_ZONES zones roof every bore floor around (no lit block)', () => {
    const zones = tunnelRoofs(net);
    const near: DryZone[] = [];
    const covered = (z: DryZone, x: number, zz: number, y: number) => {
      const abx = z.bx - z.ax;
      const abz = z.bz - z.az;
      const t = Math.min(
        1,
        Math.max(
          0,
          ((x - z.ax) * abx + (zz - z.az) * abz) / (abx * abx + abz * abz || 1),
        ),
      );
      return (
        Math.hypot(x - z.ax - abx * t, zz - z.az - abz * t) < z.radius &&
        y < z.top
      );
    };
    const floors: [number, number, number][] = [];
    for (const w of net.ways) {
      if (!w.slab) continue;
      for (const [i0, i1] of runsOf(w.st, ST_TUNNEL))
        for (let i = i0 + 2; i <= i1 - 2; i += 2)
          floors.push([w.al.x[i], w.al.z[i], net.surfaceAt(w, i, 0, 0)]);
    }
    let lit = 0;
    for (const [cx, cz] of floors) {
      nearestZones(zones, cx, cz, DRY_ZONES, near);
      for (const [x, z, y] of floors)
        if (
          Math.hypot(x - cx, z - cz) < 40 &&
          !near.some((q) => covered(q, x, z, y))
        )
          lit++;
    }
    expect(lit).toBe(0);
  });

  test('the drawn terrain never stands above any pavement, nor inside a bore', () => {
    // every paved surface on a ~1 m grid: way pavements (decks and bore floors too), junction paving, survey plazas
    const fr = { x: 0, z: 0, tx: 0, tz: 0 };
    const found: Record<string, string[]> = {};
    const fail = (kind: string, at: string) => (found[kind] ??= []).push(at);
    let n = 0;
    for (const w of net.ways) {
      const L = w.al.length;
      let k = 0;
      for (let s = w.cut0; s <= L - w.cut1; s += 1) {
        while (k + 2 < w.al.n && w.al.s[k + 1] <= s) k++;
        const f = (s - w.al.s[k]) / (w.al.s[k + 1] - w.al.s[k] || 1);
        pointAt(w.al, s, fr);
        const st = w.st[f < 0.5 ? k : k + 1];
        for (let t = -w.sec.paveR + 0.25; t <= w.sec.paveL - 0.25; t += 1) {
          // (section metres: a surveyed pavement is narrowed per station)
          const u = worldT(w, k, f, t);
          const x = fr.x + fr.tz * u;
          const z = fr.z - fr.tx * u;
          const h = net.surfaceAt(w, k, f, t);
          const d = world.gen.meshHeight(x, z) - h;
          n++;
          if (d <= TERRAIN_OVER) continue;
          // (only drawn paving: none at a way's cut end, where its junction's paving takes over)
          const over = field.top(x, z);
          if (!over || !PAVED.test(over.surface)) continue;
          // (under another pavement lying over this one - a way's end overlapping the road it meets - the land only has
          // to stay under that one)
          if (over.h - h < w.tpl.clearance && d <= over.h - h + TERRAIN_OVER)
            continue;
          // (a bore: the land over its roof is the hill above it)
          if (st === ST_TUNNEL && d >= w.tpl.clearance) continue;
          fail(
            st === ST_TUNNEL ? 'bore' : st === ST_DECK ? 'deck' : 'way',
            `${w.id} ${s.toFixed(0)} m (${x.toFixed(1)}, ${z.toFixed(1)}) +${d.toFixed(2)}`,
          );
        }
      }
    }
    for (const j of net.junctions) {
      if (j.plaza) continue;
      for (let x = Math.ceil(j.minX); x <= j.maxX; x++)
        for (let z = Math.ceil(j.minZ); z <= j.maxZ; z++) {
          if (!inPolygon(j.poly, x, z)) continue;
          n++;
          const d = world.gen.meshHeight(x, z) - field.junctionHeight(j, x, z);
          if (d > TERRAIN_OVER)
            fail('junction', `j${j.index} (${x}, ${z}) +${d.toFixed(2)}`);
        }
    }
    for (const p of net.plazas)
      for (let x = Math.ceil(p.minX); x <= p.maxX; x++)
        for (let z = Math.ceil(p.minZ); z <= p.maxZ; z++) {
          if (!inPolygon(p.area, x, z)) continue;
          const h = field.plazaHeight(x, z);
          if (h === undefined) continue;
          n++;
          const d = world.gen.meshHeight(x, z) - h;
          if (d > TERRAIN_OVER) fail('plaza', `(${x}, ${z}) +${d.toFixed(2)}`);
        }
    // the survey's street paving, as the 1 m terrain cells are drawn (their corners' heights, bilinear between): a
    // corner just outside its outline must not stand a tooth of grass up through it
    for (const u of net.under) {
      const corner = new Map<string, number>();
      const at = (x: number, z: number) => {
        const k = `${x} ${z}`;
        let v = corner.get(k);
        if (v === undefined) corner.set(k, (v = world.gen.meshHeight(x, z)));
        return v;
      };
      for (let x = Math.floor(u.minX); x < u.maxX; x++)
        for (let z = Math.floor(u.minZ); z < u.maxZ; z++)
          for (const [fx, fz] of [
            [0.25, 0.25],
            [0.75, 0.25],
            [0.25, 0.75],
            [0.75, 0.75],
          ]) {
            const h = field.underDrawn(x + fx, z + fz);
            if (h === undefined) continue;
            n++;
            const drawn =
              (at(x, z) * (1 - fx) + at(x + 1, z) * fx) * (1 - fz) +
              (at(x, z + 1) * (1 - fx) + at(x + 1, z + 1) * fx) * fz;
            const over = drawn - h;
            // (metres over it: paving under a deck or behind a wall, not a tooth)
            if (over <= TERRAIN_OVER || over >= 1.5) continue;
            // (The Jackie's parkway interchange past the finish: banks between roads stacked at several levels)
            if (x > 2900 && z < -1900) continue;
            fail('street', `(${x + fx}, ${z + fz}) +${over.toFixed(2)}`);
          }
    }
    // (a stray quarter of a cell or two at a wall's end is no tooth to see)
    if ((found.street?.length ?? 0) <= 3) delete found.street;
    const kinds = Object.entries(found);
    if (process.env.FOUND_OUT)
      writeFileSync(process.env.FOUND_OUT, JSON.stringify(found));
    console.info(
      `[${map.id}] terrain over pavement: ${n} points, ${kinds.map(([k, v]) => `${k} ${v.length} (${v.slice(0, 3).join(' | ')})`).join(', ') || 'none'}`,
    );
    expect(kinds.map(([k, v]) => `${k} ${v.length}`)).toEqual([]);
  });

  test('decks span the roads under them, no deck ends over a pavement', () => {
    const fr = { x: 0, z: 0, tx: 0, tz: 0 };
    const pr = { s: 0, t: 0, i: 0, f: 0, d: 0 };
    const open: string[] = [];
    // every point of the lower road's footprint (shoulders and sidewalks too) under the upper carriageway is deck
    for (const c of net.crossings) {
      if (c.overSlab) continue;
      const U = c.upper;
      const D = c.lower;
      let k = 0;
      for (
        let s = Math.max(D.cut0, c.sL - 60);
        s <= Math.min(D.al.length - D.cut1, c.sL + 60);
        s += 0.5
      ) {
        pointAt(D.al, s, fr);
        while (k + 2 < D.al.n && D.al.s[k + 1] <= s) k++;
        for (const t of [
          -D.sec.footR,
          -D.sec.paveR,
          0,
          D.sec.paveL,
          D.sec.footL,
        ]) {
          const u = worldT(D, k, 0, t);
          const x = fr.x + fr.tz * u;
          const z = fr.z - fr.tx * u;
          let best: typeof pr | undefined;
          for (let i = 0; i + 1 < U.al.n; i++) {
            if (Math.abs(U.al.s[i] - c.sU) > 90) continue;
            projectOnSegment(U.al, i, x, z, pr);
            // (square to the segment, not past its end)
            if (pr.d - Math.abs(pr.t) > 0.05) continue;
            if (!best || pr.d < best.d) best = { ...pr };
          }
          if (
            !best ||
            best.t > worldT(U, best.i, best.f, U.sec.paveL) ||
            best.t < worldT(U, best.i, best.f, -U.sec.paveR)
          )
            continue;
          if (best.s < U.cut0 + 0.5 || best.s > U.al.length - U.cut1 - 0.5)
            continue;
          if (U.st[best.f < 0.5 ? best.i : best.i + 1] !== ST_DECK)
            open.push(
              `${U.id} over ${D.id} at (${x.toFixed(1)}, ${z.toFixed(1)})`,
            );
        }
      }
    }
    // a deck's end stands on its abutment, never over another road's pavement
    const endsOver: string[] = [];
    for (const w of net.ways)
      for (const [i0, i1] of runsOf(w.st, ST_DECK))
        for (const i of [i0 > 0 ? i0 : -1, i1 < w.al.n - 1 ? i1 : -1]) {
          if (i < 0) continue;
          pointAt(w.al, w.al.s[i], fr);
          const soffit = net.surfaceAt(w, i, 0, 0) - DECK_DEPTH;
          for (let t = -w.sec.paveR; t <= w.sec.paveL; t += 0.5) {
            const u = worldT(w, i, 0, t);
            const x = fr.x + fr.tz * u;
            const z = fr.z - fr.tx * u;
            const under = field.top(x, z, soffit - 0.5);
            if (under && PAVED.test(under.surface))
              endsOver.push(
                `${w.id} ${w.al.s[i].toFixed(0)} m (${x.toFixed(1)}, ${z.toFixed(1)})`,
              );
          }
        }
    console.info(
      `[${map.id}] decks: ${open.length} footprint points uncovered (${[...new Set(open.map((o) => o.split(' at ')[0]))].join(', ')}), ${endsOver.length} deck-end points over pavement (${endsOver.slice(0, 3).join(' | ')})`,
    );
    expect(open).toEqual([]);
    expect(endsOver).toEqual([]);
  });
});

describe('turn arrows', () => {
  test('one glyph per OSM turn:lanes entry: a stem and a head per direction, pointing that way', () => {
    expect(arrowGlyph('')).toEqual([]);
    expect(arrowGlyph('none')).toEqual([]);
    const through = arrowGlyph('through');
    expect(through.length).toBe(2);
    const tip = Math.max(...through.flat().map(([u]) => u));
    expect(tip).toBeGreaterThan(3.5);
    // a left arrow's head lies left of the stem (+v), a right one's right
    const maxV = (g: [number, number][][]) =>
      Math.max(...g.flat().map(([, v]) => v));
    const minV = (g: [number, number][][]) =>
      Math.min(...g.flat().map(([, v]) => v));
    expect(maxV(arrowGlyph('left'))).toBeGreaterThan(1.5);
    expect(minV(arrowGlyph('right'))).toBeLessThan(-1.5);
    expect(arrowGlyph('left;through').length).toBe(4);
  });
});
