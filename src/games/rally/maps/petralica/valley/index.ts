import { hash3 } from '../../../../../shared/rng';
import { HEDGE_LENGTH } from '../../../assets/builders/hedges';
import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import type { Landmark } from '../../../world/landmarks';
import type { ScatterInstance } from '../../../world/scatter';
import { inside } from '../../ajvatovci/farms';
import { roofRise } from '../../ajvatovci/farms/models';
import { fencePanels, meshColliders } from '../ginovci/fences';
import { BARN } from '../ginovci/outbuilding-plans';
import { outbuildingColliders } from '../ginovci/outbuildings';
import {
  FENCE_T,
  nearPolygon,
  offLine,
  streetAt,
  wellInside,
} from '../ginovci/layout';
import { villageHouses } from '../village';
import { buildValley, driveHouseFit } from './build';
import {
  APRON,
  BED,
  BED_HALF,
  beside,
  BRIDGE,
  built,
  DRIVE,
  DRIVE_HOUSES,
  FENCES,
  GARDENS,
  GATE,
  HEAP,
  HEDGES,
  LANE,
  NEW_APRON,
  NEW_ROAD,
  onTurn,
  PALLETS,
  SHED,
  STACKS,
  stageOf,
  TRUCKS,
  TUNNEL,
  WALNUTS,
  WASTE,
  WOOD,
  YARD,
  YARD_FRONT,
  YARD_SIDES,
} from './layout';

/**
 * The stage between the village street and the far side of the motorway (layout.ts): the fences, hedges and garden trees
 * that close the street in, the railway works at the crossing, the works yard, the bridge's railings.
 */

/** The houses that stand close to the road. */
const NEAR = villageHouses.filter((b) => {
  const o = stageOf(b.x, b.z);
  return o && Math.abs(o.t) < 40;
});

/** Well inside the loose ground laid over the land (ground.ts): the drawn ground's 1 m grid would come through it. */
function underLoose(x: number, z: number): boolean {
  const o = stageOf(x, z);
  if (!o) return false;
  const { s, t } = o;
  const off = Math.abs(t);
  if (off < 2.6) return false;
  if (offLine(BED, x, z) < BED_HALF - 1.5) return true;
  if (t > 0 && s > APRON.from + 5 && s < APRON.to - 5 && t < APRON.deep - 6)
    return true;
  if (t > 0 && nearPolygon(YARD, x, z, 0) && wellInside(YARD, x, z))
    return true;
  for (const p of [DRIVE, LANE])
    if (nearPolygon(p, x, z, 0) && wellInside(p, x, z)) return true;
  return (
    off < 4.4 &&
    s > NEW_ROAD.from + 4 &&
    s < NEW_ROAD.to - 6 &&
    (s < BRIDGE.from - 2 || s > BRIDGE.to + 2)
  );
}

/** The trees of the gardens behind the fences: x, z, asset, scale. */
const TREES = ((): [number, number, string, number][] => {
  const out: [number, number, string, number][] = [];
  const kinds = [
    ['fruit_tree', 1.05],
    ['walnut_tree', 0.62],
    ['fruit_tree', 0.85],
    ['thicket_shrub', 1.1],
    ['locust_tree', 0.6],
    ['hazelnut_tree', 0.9],
    ['fruit_tree', 1.2],
    ['black_pine', 0.55],
  ] as const;
  GARDENS.forEach(([side, from, to], g) => {
    for (let i = 0, s = from; s < to; i++) {
      const r = (k: number) => (hash3(g, i, k, 2107) % 1000) / 1000;
      s += 4 + 6.5 * r(1);
      const [x, z] = beside(s, side * (FENCE_T + 1.9 + 4.6 * r(2) ** 1.4));
      const [asset, scale] = kinds[hash3(g, i, 3, 2107) % kinds.length];
      if (s > to || onTurn(x, z, 0.8) || NEAR.some((b) => inside(b, x, z, 1.5)))
        continue;
      // (a drive runs in behind each gate)
      const drive = FENCES.some(
        (f) =>
          f.side === side &&
          (f.gate
            ? s > f.from - 1 && s < f.to + 1
            : f.gates?.some((at) => Math.abs(at + 1 - s) < 3)),
      );
      if (drive || (side > 0 && Math.abs(s - GATE.s) < 5)) continue;
      out.push([x, z, asset, scale * (0.85 + 0.35 * r(4))]);
    }
  });
  // Over the stacked wood by the drive, and in the garden beside it.
  out.push(
    [...beside(681, -11.3), 'walnut_tree', 0.72],
    [...beside(691.3, -9), 'fruit_tree', 1.1],
    [...beside(695.6, -9.6), 'fruit_tree', 0.9],
  );
  for (const [s, t, scale] of WALNUTS)
    out.push([...beside(s, t), 'walnut_tree', scale]);
  return out;
})();

export const valleyLandmark: Landmark = {
  id: 'petralica-valley',

  occupies: (x, z, m) =>
    built(x, z, m) ||
    DRIVE_HOUSES.some(({ b }) => inside(b, x, z, m + 0.5)) ||
    (m > 0.4 && TREES.some(([tx, tz]) => Math.hypot(x - tx, z - tz) < m + 0.8)),

  replaces: (b) => DRIVE_HOUSES.some((h) => h.b.id === b.id),

  surfaceAt: (x, z) => (nearPolygon(NEW_APRON, x, z, 0) ? 'tarmac' : undefined),

  pavedBesideRoad: (x, z) => nearPolygon(NEW_APRON, x, z, 0),

  // (the roads' own worn verge would stand through the apron)
  meshSink: () => (x, z) =>
    nearPolygon(NEW_APRON, x, z, 0) &&
    (wellInside(NEW_APRON, x, z) || Math.abs(stageOf(x, z)?.t ?? 99) < 4.4)
      ? 0.14
      : underLoose(x, z)
        ? 0.14
        : 0,

  colliders: (ground) => {
    const out = meshColliders(FENCES, ground);
    for (const { b, m } of DRIVE_HOUSES)
      out.push({
        kind: 'box',
        x: b.x,
        z: b.z,
        y: driveHouseFit(b, ground).base - 0.5,
        h: b.h + roofRise(b, m) + 0.5,
        hx: b.w / 2,
        hz: b.d / 2,
        rot: -b.angle,
        r: Math.hypot(b.w / 2, b.d / 2),
      });
    /** A box on the ground, `yaw` as the stage runs at `s` plus `turn`. */
    const box = (
      s: number,
      t: number,
      hx: number,
      hz: number,
      h: number,
      turn = 0,
    ): void => {
      const p = streetAt(s, t);
      out.push({
        kind: 'box',
        x: p.x,
        z: p.z,
        y: ground.height(p.x, p.z) - 0.5,
        h: h + 0.5,
        hx,
        hz,
        rot: turn - Math.atan2(p.tz, p.tx),
        r: Math.hypot(hx, hz),
      });
    };
    for (const [from, to] of YARD_FRONT.panels)
      for (let s = from; s < to - 0.1; s += (to - from) / 3) {
        const half = (to - from) / 6;
        box(s + half, YARD_FRONT.t, half, 0.1, 2);
      }
    for (const [a, b] of YARD_SIDES)
      for (const k of [1 / 6, 1 / 2, 5 / 6]) {
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        const [x, z] = [a[0] + dx * k, a[1] + dz * k];
        const hx = Math.hypot(dx, dz) / 6;
        out.push({
          kind: 'box',
          x,
          z,
          y: ground.height(x, z) - 0.5,
          h: 2.5,
          hx,
          hz: 0.1,
          rot: -Math.atan2(dz, dx),
          r: Math.hypot(hx, 0.1),
        });
      }
    box(GATE.s, FENCE_T, GATE.w / 2 + 0.5, 0.25, 2.6);
    out.push(...outbuildingColliders(BARN, ground));
    for (const [s, t] of WOOD) box(s, t, 1, 0.9, 0.7);
    for (const [s, t] of WASTE) box(s, t, 0.75, 0.6, 1.4);
    box(SHED.s, SHED.t, SHED.w / 2, SHED.d / 2, 3.2);
    for (const [s, t, turn, n] of STACKS) box(s, t, 1.15, 0.6, n * 0.25, turn);
    for (const [s, t, turn, n] of PALLETS) box(s, t, 0.6, 0.4, n * 0.144, turn);
    const [x, z] = beside(HEAP.s, HEAP.t);
    const pile: StaticCollider = {
      kind: 'cylinder',
      x,
      z,
      y: ground.height(x, z) - 0.5,
      h: 0.5 + HEAP.h * 0.6,
      r: HEAP.r * 0.62,
    };
    out.push(pile);
    return out;
  },

  instances: (ground: TerrainSampler) => {
    const out: ScatterInstance[] = [];
    const put = (
      asset: string,
      x: number,
      z: number,
      rotY: number,
      o: Partial<ScatterInstance> = {},
    ) =>
      out.push({
        asset,
        variant: 0,
        x,
        y: ground.height(x, z),
        z,
        rotY,
        scale: 1,
        tiltX: 0,
        tiltZ: 0,
        ...o,
      });
    fencePanels(FENCES, ground, put);
    for (const [side, from, to, plant] of HEDGES) {
      if (plant === 'clipped') {
        // Stretches laid end to end, up and down with the ground.
        const n = Math.round((to - from) / HEDGE_LENGTH);
        const at = (i: number) => {
          const s = from + ((to - from) * i) / n;
          const [x, z] = beside(s, side * (FENCE_T + 0.85));
          return [x, ground.height(x, z), z];
        };
        for (let i = 0; i < n; i++) {
          const [a, b] = [at(i), at(i + 1)];
          const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
          const long = Math.hypot(dx, dz);
          put(
            'clipped_hedge',
            (a[0] + b[0]) / 2,
            (a[2] + b[2]) / 2,
            Math.atan2(-dz, dx),
            {
              variant: i % 3,
              y: (a[1] + b[1]) / 2 - 0.03,
              tiltZ: Math.atan2(b[1] - a[1], long),
              // (a hair over, for the bends)
              sx: long / HEDGE_LENGTH + 0.01,
            },
          );
        }
        continue;
      }
      const step = plant === 'bush' ? 1.35 : 1.05;
      for (let i = 0, s = from; s < to; i++, s += step) {
        const [x, z] = beside(s, side * (FENCE_T + 0.85));
        const k = (hash3(i, from, 1, 2111) % 100) / 100;
        put(plant === 'bush' ? 'pack_bush' : 'hedge_cypress', x, z, i * 2.4, {
          variant: plant === 'bush' ? i % 3 : 0,
          scale: plant === 'bush' ? 1.05 + 0.45 * k : 0.42 + 0.14 * k,
          y: ground.height(x, z) - 0.1,
        });
      }
    }
    TREES.forEach(([x, z, asset, scale], i) =>
      put(asset, x, z, 0, {
        variant: i % 4,
        scale,
        y: ground.height(x, z) - 0.2,
      }),
    );
    // Standing on the slope of the yard: nose and roll from the ground under the wheels.
    for (const [x, z, yaw] of TRUCKS) {
      const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
      const at = (dx: number, dz: number) =>
        ground.height(x + dx * c + dz * s, z - dx * s + dz * c);
      const [front, back] = [at(2.4, 0), at(-2.2, 0)];
      const [near, far] = [at(0, 1), at(0, -1)];
      put('service_tow', x, z, yaw, {
        variant: 3,
        y: (front + back) / 2,
        tiltX: Math.atan2(far - near, 2),
        tiltZ: Math.atan2(front - back, 4.6),
      });
    }
    // Parked along the street and by the crossing.
    for (const [s, t, variant, turn] of [
      [715.5, 5.4, 9, 0.1],
      [726, 11, 1, 0.9],
      [292, 9.5, 3, 1.5],
      [493.5, 6.9, 5, 0.12],
      [589.5, -6.6, 7, 0.05],
      [648, -9.8, 8, 1.5],
      // (on the drive, their backs to the street)
      [682.2, -16.6, 4, -2.04],
      [679.2, -18, 10, -2.1],
    ]) {
      const p = streetAt(s, t);
      put('street_car', p.x, p.z, turn - Math.atan2(p.tz, p.tx), { variant });
    }
    // Trunks waiting to be sawn, before the brick house.
    const logs = streetAt(583.6, 7);
    put('log_stack', logs.x, logs.z, 0.1 - Math.atan2(logs.tz, logs.tx), {
      variant: 1,
      scale: 0.6,
    });
    const bin = streetAt(706, 4.4);
    put('wheelie_bin', bin.x, bin.z, 1);
    const tunnel = streetAt(TUNNEL.s, TUNNEL.t);
    put(
      'greenhouse_tunnel',
      tunnel.x,
      tunnel.z,
      0.5 - Math.atan2(tunnel.tz, tunnel.tx),
      { variant: 1 },
    );
    // Weeds along the foot of the sheet fence and the shed.
    for (let s = 885; s < 916; s += 1.7) {
      if (s > YARD_FRONT.gate[0] - 0.5 && s < YARD_FRONT.gate[1] + 0.5)
        continue;
      const [x, z] = beside(s, YARD_FRONT.t - 0.35);
      put(s % 2 < 1 ? 'tall_weeds' : 'dry_weeds', x, z, s * 3, { scale: 0.7 });
    }
    return out;
  },

  build: buildValley,
};
