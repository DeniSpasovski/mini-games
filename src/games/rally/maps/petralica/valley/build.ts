import { Color, type Group } from 'three';
import type { TerrainSampler } from '../../../world/heightfield';
import { LOT_SET } from '../lot-set';
import type { World } from '../../../world/world';
import { mapSeason } from '../../shared/climate';
import type { BuildingDef } from '../../shared/types';
import { fitOf } from '../../ajvatovci/farms';
import { buildFarm } from '../../ajvatovci/farms/build';
import { Local } from '../../ajvatovci/hilltop/build/shapes';
import { Bucket, Frame } from '../../ajvatovci/start-row/build/kit';
import { lotAsphalt } from '../../vodno/landmarks/gap-asphalt';
import { container } from '../ginovci/build';
import { concrete } from '../ginovci/concrete';
import { meshFences } from '../ginovci/fences';
import { FENCE_T, streetAt } from '../ginovci/layout';
import { woodHeap, beanPoles } from '../ginovci/market-yard';
import { BARN, CORNER_SHOP } from '../ginovci/outbuilding-plans';
import { buildOutbuildings } from '../ginovci/outbuildings';
import { softEdge, type Lift } from '../ginovci/runs';
import { bridge, deckOf } from './bridge';
import { PAVED } from './gardens';
import { buildHouses } from './houses';
import { looseGround, overDrawn } from './ground';
import {
  beside,
  DRIVE_HOUSES,
  FENCES,
  GATE,
  HEAP,
  NEW_APRON,
  PALLETS,
  SHED,
  STACKS,
  TRUCKS,
  WASTE,
  WOOD,
  YARD_FRONT,
  YARD_SIDES,
  BEAN_POLES,
} from './layout';
import { heap, pallets, sheetFence, skip, slabs, tiledGate } from './works';

/** Geometry of the valley road's roadside (layout.ts), in the start row's kit. */

/** Painted sheet metal, white under its dust. */
const WHITE = new Color().setRGB(1.25, 1.24, 1.18);

const tile = (x: number, z: number) =>
  `${Math.floor(x / 128)},${Math.floor(z / 128)}`;

/** The floor of a house built close up (DRIVE_HOUSES) and the foot of its plinth (y): dug into the slope behind, so that no tall plinth stands to the drive. */
export function driveHouseFit(
  b: BuildingDef,
  ground: TerrainSampler,
): { base: number; foot: number } {
  const { base, foot } = fitOf(b, ground);
  const low = Math.min(base, ground.height(b.x, b.z) - 0.4);
  return { base: low, foot: foot + base - low };
}

export function* buildValley(world: World): Generator<void, Group> {
  const ground = world.analytic;
  const lift: Lift = (x, z) => ground.height(x, z);
  const bucket = new Bucket();
  const frame = (x: number, z: number) =>
    new Frame(bucket, tile(x, z), undefined, { x: 0, z: 0 });
  /** A frame at `s`, `t`: x along the stage, z to its right (to the road from its left side). */
  const at = (s: number, t: number, turn = 0, y?: number): Local => {
    const p = streetAt(s, t);
    return new Local(
      bucket,
      tile(p.x, p.z),
      { x: p.x, z: p.z, yaw: Math.atan2(p.tz, p.tx) + turn },
      y ?? lift(p.x, p.z),
    );
  };

  meshFences(FENCES, frame, lift);
  const drawn = overDrawn(world);
  // The grass of the verge grows in from the fences.
  const grass =
    mapSeason(world.map.environment) === 'autumn'
      ? new Color().setRGB(1.6, 1.02, 1.05)
      : new Color().setRGB(1.5, 1.2, 1.45);
  for (const { side, from, to, gate } of FENCES) {
    if (gate || to - from < 4) continue;
    const line = [];
    // (not before the wide gate: bare earth there)
    const end = side > 0 && to < GATE.s ? Math.min(to, GATE.s - 6) : to;
    for (let s = from; s <= end; s += 4) line.push(beside(s, 0));
    if (line.length < 2) continue;
    softEdge(frame(...line[0]), 'lawnSoft', line, {
      from: side * (FENCE_T + 0.4),
      to: side * 3.45,
      fade: 0.8,
      color: grass,
      // (over the land as it is drawn: its 1 m grid came up through the strip in hard-edged patches)
      lift: drawn,
      y: 0.02,
      ragged: 0.75,
    });
  }
  yield;

  buildOutbuildings(
    [...BARN, ...CORNER_SHOP],
    ground,
    (x, z, yaw, y) => new Local(bucket, tile(x, z), { x, z, yaw }, y),
  );
  for (const [i, [s, t]] of WOOD.entries()) woodHeap(at(s, t, i * 2));
  beanPoles(at(...BEAN_POLES));
  for (const [i, [s, t]] of WASTE.entries())
    container(at(s, t, i * 0.22 - 0.06), '#7c8385');
  yield;

  bridge(frame(...beside(1119, 0)), deckOf(world));
  yield;
  yield* looseGround(frame, drawn);

  tiledGate(at(GATE.s, FENCE_T), GATE.w);
  {
    // The shed at the crossing: bare blocks, an old tiled roof.
    const p = streetAt(SHED.s, SHED.t);
    const b = {
      id: 0,
      x: p.x,
      z: p.z,
      w: SHED.w,
      d: SHED.d,
      angle: Math.atan2(p.tz, p.tx),
      h: 2.5,
      floors: 1,
      type: 'house' as const,
      source: 'manual' as const,
      along: 0,
    };
    const { base, foot } = fitOf(b, ground);
    buildFarm(
      at(SHED.s, SHED.t, 0, base),
      b,
      { kind: 'barn', walls: '#a9a7a0', roof: '#a6dcf5' },
      { front: 1, foot, ground: () => 0, free: () => true },
    );
  }
  for (const { b, m } of DRIVE_HOUSES) {
    const { base, foot } = driveHouseFit(b, ground);
    const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
    buildFarm(
      new Local(bucket, tile(b.x, b.z), { x: b.x, z: b.z, yaw: b.angle }, base),
      b,
      m,
      {
        front: 1,
        foot,
        ground: (x, z) => lift(b.x + x * c - z * s, b.z + x * s + z * c) - base,
        free: () => true,
      },
    );
  }
  yield* buildHouses(bucket, ground, tile);
  heap(at(HEAP.s, HEAP.t), HEAP.r, HEAP.h, '#a5714f');
  yield;

  // The works yard: its white sheet front, the trucks' skips, the stacks.
  const front = (from: number, to: number, t: number) => {
    const mid = (from + to) / 2;
    const y = lift(...beside(mid, t));
    sheetFence(at(mid, t, 0, y), to - from, 2, WHITE, (x) =>
      Math.min(0.6, Math.max(-0.6, lift(...beside(mid + x, t)) - y)),
    );
  };
  for (const [from, to] of YARD_FRONT.panels) front(from, to, YARD_FRONT.t);
  for (const [a, b] of YARD_SIDES) {
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dz);
    const [x, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const y = lift(x, z);
    sheetFence(
      new Local(bucket, tile(x, z), { x, z, yaw: Math.atan2(dz, dx) }, y),
      l,
      2,
      WHITE,
      (k) => lift(x + (dx * k) / l, z + (dz * k) / l) - y,
    );
  }
  // (the gate, slid open behind the panels)
  const [g0, g1] = YARD_FRONT.gate;
  front(g0 - 6.5, g1 - 6.5 - 1.5, YARD_FRONT.t + 0.3);
  for (const [i, [x, z, yaw]] of TRUCKS.entries()) {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const y = (d: number) => lift(x + d * c, z - d * s);
    const bed = -1.35;
    skip(
      new Local(
        bucket,
        tile(x, z),
        { x: x + bed * c, z: z - bed * s, yaw: -yaw },
        y(bed) + 1.02,
      ),
      ['#2f5f9a', '#8a4b2c'][i],
      ['#8c7c6c', '#a59d90'][i],
    );
  }
  for (const [s, t, turn, n] of PALLETS) pallets(at(s, t, -turn), n);
  STACKS.forEach(([s, t, turn], i) => slabs(at(s, t, -turn), i));
  yield;

  const group = bucket.build('petralica valley', LOT_SET);
  group.add(
    lotAsphalt(
      'petralica apron',
      [NEW_APRON],
      world,
      0.03,
      'road_tarmac_plain_junction',
      lift,
    ),
  );
  for (const [i, outlines] of PAVED.entries()) {
    group.add(concrete(`petralica yard ${i}`, outlines, world, 0.04, drawn));
    if (i % 4 === 3) yield;
  }
  return group;
}
