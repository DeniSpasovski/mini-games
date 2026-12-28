import type { StaticCollider } from '../../../physics/types';
import type { Landmark } from '../../../world/landmarks';
import type { ScatterInstance } from '../../../world/scatter';
import type { TerrainSampler } from '../../../world/heightfield';
import {
  FENCE,
  FENCE_GATE,
  FENCE_LEN,
  STREET_FENCE,
} from '../../../assets/builders/yard-fences';
import { fitOf, inside } from '../../ajvatovci/farms';
import { roofOf, roofRise } from '../../ajvatovci/farms/models';
import { buildGinovci } from './build';
import {
  BUS_SIGN,
  CANOPY,
  canopyPosts,
  CONTAINERS,
  APRON,
  CLOSED_COUNT,
  closedAt,
  FENCES,
  FENCE_T,
  GREEN,
  HEDGES,
  HOUSES,
  LAYBY,
  LOT,
  MAIN_HALF,
  MAIN_YAW,
  mainRoadZ,
  nearPolygon,
  OLD_TREES,
  CORNER_POLE,
  POLE_LINES,
  POPLARS,
  MARKET,
  MARKET_STACKS,
  POST_OFFICE,
  POST_SOLIDS,
  REPLACED,
  SHELTER,
  SHOP_WALK,
  START_YARD,
  STREET_END,
  streetAt,
  TRACTOR,
  TUNNELS,
  YARD,
  type FenceKind,
  type P,
  type House,
} from './layout';
import { poleFoot, STUB } from './poles';

/**
 * Ginovci where the stage starts (layout.ts): the houses and walls of the village street, the market, the post office
 * and the bus stop at the junction, the poles, the poplars and the tunnels, along the old main road behind the start.
 */

const PANEL: Record<
  Exclude<FenceKind, 'mesh'>,
  [panel: number, gate: number]
> = {
  iron: [STREET_FENCE.iron, FENCE_GATE.railing],
  greenIron: [STREET_FENCE.greenIron, FENCE_GATE.railing],
  stone: [STREET_FENCE.stone, STREET_FENCE.blueGate],
  block: [FENCE.block[0], STREET_FENCE.blueGate],
  white: [FENCE.railing[2], FENCE_GATE.railing],
};

/** Asphalt the car drives on. */
const ASPHALT = [LAYBY, LOT, APRON];
const PAVED = [...ASPHALT, SHOP_WALK, YARD];
/** How far the drawn ground is cut under the asphalt (m): the worn verge of the roads would stand through it. */
const UNDER = 0.14;
const deg = Math.PI / 180;
/** Room asked for by a parked vehicle (m), not by a tree or a prop. */
const CAR = 2.5;

const nearJunction = (x: number, z: number): boolean =>
  x > -1380 && x < -1280 && z > 3840 && z < 3885;
/** Beside the street or the main road, or on it. */
const byRoad = (x: number, z: number): boolean => {
  if (Math.abs(z - mainRoadZ(x)) < MAIN_HALF + 1.2) return true;
  const o = streetAt(0);
  return Math.abs((x - o.x) * o.tz - (z - o.z) * o.tx) < 4.2;
};
/** More than 0.6 m inside the outline `p` (for a point in it). */
const wellInside = (p: P[], x: number, z: number): boolean =>
  p.every((b, i) => {
    const a = p[(i || p.length) - 1];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const k = ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez);
    const u = Math.max(0, Math.min(1, k));
    return Math.hypot(a[0] + ex * u - x, a[1] + ez * u - z) > 0.6;
  });

/** Nearest approach to the street's fences: inside its verge? */
function onVerge(x: number, z: number, m: number): boolean {
  for (let s = 4; s < STREET_END; s += 4) {
    const p = streetAt(s);
    const dx = x - p.x;
    const dz = z - p.z;
    const along = dx * p.tx + dz * p.tz;
    if (along < -2.5 || along > 6) continue;
    const t = dx * p.tz - dz * p.tx;
    if (t < 0 && s > 128 && s < 202) continue;
    // Something as big as a car stands in the open yard at the start line, never in those behind the fences nor before
    // the post office.
    const open = t < 0 && s < START_YARD;
    if (open && m >= CAR) continue;
    if (t > 0 && s < START_YARD && m >= CAR && t < 14) return true;
    const reach = open ? 4.3 : m >= CAR ? FENCE_T + 8 : FENCE_T + 0.3;
    if (Math.abs(t) < reach + m) return true;
  }
  return false;
}

export const ginovciLandmark: Landmark = {
  id: 'petralica-ginovci',

  occupies: (x, z, m) => {
    if (x < -1420 || x > -1200 || z < 3640 || z > 3925) return false;
    return (
      HOUSES.some(({ b, m: model }) =>
        inside(b, x, z, m + roofOf(model).over),
      ) ||
      (m > 0.3 && inside(POST_OFFICE.b, x, z, m + 2.9)) ||
      PAVED.some((p) => nearPolygon(p, x, z, m)) ||
      (m > 0.5 && nearPolygon(GREEN, x, z, 0)) ||
      TUNNELS.some((t) => Math.hypot(x - t.x, (z - t.z) * 2.2) < 8 + m) ||
      (m > 0.5 &&
        OLD_TREES.some(
          ({ at }) => Math.hypot(x - at[0], z - at[1]) < m + 0.6,
        )) ||
      onVerge(x, z, m)
    );
  },

  replaces: (b) => REPLACED.has(b.id),

  surfaceAt: (x, z) =>
    nearJunction(x, z) && ASPHALT.some((p) => nearPolygon(p, x, z, 0))
      ? 'tarmac'
      : undefined,

  // (right up to the roads, whose own paving covers the cut; short of the asphalt's edge on open ground)
  meshSink: () => (x, z) =>
    nearJunction(x, z) &&
    ASPHALT.some(
      (p) => nearPolygon(p, x, z, 0) && (wellInside(p, x, z) || byRoad(x, z)),
    )
      ? UNDER
      : 0,

  // The main road stays open: the barriers stand across the street (`instances`).
  keepsClear: (x, z) =>
    Math.abs(x - streetAt(0).x) < 40 && Math.abs(z - mainRoadZ(x)) < 3,

  colliders: (ground) => {
    const out: StaticCollider[] = [];
    const box = (
      x: number,
      z: number,
      hx: number,
      hz: number,
      rot: number,
      h: number,
    ) =>
      out.push({
        kind: 'box',
        x,
        z,
        y: ground.height(x, z) - 0.3,
        h: h + 0.3,
        hx,
        hz,
        rot,
        r: Math.hypot(hx, hz),
      });
    const post = (x: number, z: number, r: number, h: number) =>
      out.push({
        kind: 'cylinder',
        x,
        z,
        y: ground.height(x, z) - 0.3,
        h: h + 0.3,
        r,
      });
    for (const { b, m } of HOUSES)
      out.push({
        kind: 'box',
        x: b.x,
        z: b.z,
        y: fitOf(b, ground).base - 0.5,
        h: b.h + roofRise(b, m) + 0.5,
        hx: b.w / 2,
        hz: b.d / 2,
        rot: -b.angle,
        r: Math.hypot(b.w / 2, b.d / 2),
      });
    for (const p of POLE_LINES.flat())
      if (p.kind === 'concrete') post(p.x, p.z, poleFoot(p === CORNER_POLE), 9);
    const { x, z, tx, tz } = CORNER_POLE;
    post(x + tz * STUB.off, z - tx * STUB.off, STUB.side / 2, STUB.tall);
    for (const run of FENCES) {
      if (run.kind !== 'mesh') continue;
      for (let s = run.from; s < run.to; s += 4) {
        const l = Math.min(4, run.to - s);
        const p = streetAt(s + l / 2, run.side * FENCE_T);
        box(p.x, p.z, l / 2, 0.08, -Math.atan2(p.tz, p.tx), 1.5);
      }
    }
    /** A box before the front of house `b`, in its frame: middle and half size along the front and out of it. */
    const before = (
      { b }: House,
      [x, z, hx, hz]: [number, number, number, number],
      h: number,
    ) => {
      const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
      box(b.x + x * c - z * s, b.z + x * s + z * c, hx, hz, -b.angle, h);
    };
    // The post office's porch room and pillar, its low wall; the crates and fridges along the market's front.
    for (const [i, solid] of POST_SOLIDS.entries())
      before(POST_OFFICE, solid, i < 2 ? 3 : 1.05);
    before(MARKET, MARKET_STACKS, 1.6);
    box(SHELTER.x, SHELTER.z, 2.2, 0.9, MAIN_YAW, 2.5);
    post(...BUS_SIGN, 0.05, 2.8);
    for (const c of CONTAINERS) box(c.x, c.z, 0.75, 0.6, MAIN_YAW, 1.4);
    for (const [x, z] of canopyPosts()) post(x, z, 0.08, CANOPY.h);
    return out;
  },

  instances: (ground: TerrainSampler) => {
    const out: ScatterInstance[] = [];
    const put = (
      asset: string,
      x: number,
      z: number,
      rotY: number,
      o: { variant?: number; scale?: number; y?: number } = {},
    ) =>
      out.push({
        asset,
        variant: o.variant ?? 0,
        x,
        y: o.y ?? ground.height(x, z),
        z,
        rotY,
        scale: o.scale ?? 1,
        tiltX: 0,
        tiltZ: 0,
      });

    // The street's fences, a panel every 3 m, its front to the road.
    for (const { side, from, to, kind, gates = [] } of FENCES) {
      if (kind === 'mesh') continue;
      const [panel, gate] = PANEL[kind];
      const n = Math.floor((to - from) / FENCE_LEN);
      const at = (i: number) => streetAt(from + i * FENCE_LEN, side * FENCE_T);
      const gated = new Set(
        gates.map((g) =>
          Math.max(0, Math.min(n - 1, Math.floor((g - from) / FENCE_LEN))),
        ),
      );
      for (let i = 0; i < n; i++) {
        const a = at(i);
        const b = at(i + 1);
        put(
          'yard_fence',
          (a.x + b.x) / 2,
          (a.z + b.z) / 2,
          -Math.atan2(side * (b.z - a.z), side * (b.x - a.x)),
          {
            variant: gated.has(i) ? gate : panel,
            y:
              Math.min(ground.height(a.x, a.z), ground.height(b.x, b.z)) + 0.05,
          },
        );
      }
    }
    for (const p of POLE_LINES.flat())
      if (p.kind === 'wood')
        put('power_pole', p.x, p.z, -Math.atan2(p.tz, p.tx), {
          y: ground.height(p.x, p.z) - 0.2,
        });

    // Along the main road: name boards where the village begins and ends, delineators.
    for (const [x, side] of [
      [-1192, -1],
      [-1476, 1],
    ])
      put(
        'village_sign',
        x,
        mainRoadZ(x) + side * (MAIN_HALF + 1.9),
        MAIN_YAW - (side * Math.PI) / 2,
        { variant: 1 },
      );
    for (let x = -1660; x <= -1110; x += 50)
      for (const side of [-1, 1]) {
        const z = mainRoadZ(x) + side * (MAIN_HALF + 1);
        if (side < 0 && x > -1380 && x < -1300) continue;
        put('marker_post_mk', x, z, MAIN_YAW - (side * Math.PI) / 2);
      }

    // The green and what stands round it.
    put('bench', -1326.6, 3866.4, 0.2);
    put('bench', -1326, 3871, Math.PI + 0.1);
    put('street_bin', -1323.6, 3868, 0);
    put('street_bin', SHELTER.x + 2.9, SHELTER.z, 0);
    const bin = streetAt(35, FENCE_T - 0.7);
    put('wheelie_bin', bin.x, bin.z, 1);
    put('wheelie_bin', -1274.2, 3783.6, 1.2);
    const cabinet = streetAt(20.6, FENCE_T + 0.5);
    put('utility_box', cabinet.x, cabinet.z, 1.1, { variant: 1 });
    // The street and the lot are closed to the main road.
    for (let i = 0; i < CLOSED_COUNT; i++)
      put('road_barrier', ...closedAt(i), MAIN_YAW);
    // The corner on the right: guard rail and railing along the main road, a bush grown round the pole.
    for (const x of [-1303.6, -1299.6])
      put('guard_rail', x, mainRoadZ(x) - MAIN_HALF - 0.6, MAIN_YAW);
    put('yard_fence', -1304.8, mainRoadZ(-1304.8) - MAIN_HALF - 1.7, MAIN_YAW, {
      variant: STREET_FENCE.iron,
    });
    for (const [s, t, scale, variant] of [
      [10.4, -4.9, 1.25, 0],
      [9.6, -5.9, 1, 1],
      [11.6, -5.5, 1.05, 2],
    ]) {
      const p = streetAt(s, t);
      put('pack_bush', p.x, p.z, s * 2, { scale, variant });
    }
    // Parked: on the lot, in the yard; the rally's rescue in the lay-by.
    put('fire_truck_mk', -1364, mainRoadZ(-1364) - 6.6, MAIN_YAW);
    put('ambulance', -1355.5, mainRoadZ(-1355.5) - 6.4, MAIN_YAW);
    // The tractor's wheels follow the ground (nose-up and roll from the ground under them).
    const [c, sn] = [Math.cos(TRACTOR.yaw), Math.sin(TRACTOR.yaw)];
    const [fl, fr, rl, rr] = [
      [1, -0.6],
      [1, 0.6],
      [-1, -0.6],
      [-1, 0.6],
    ].map(([dx, dz]) =>
      ground.height(TRACTOR.x + dx * c + dz * sn, TRACTOR.z - dx * sn + dz * c),
    );
    out.push({
      asset: 'old_tractor',
      variant: 0,
      x: TRACTOR.x,
      y: (fl + fr + rl + rr) / 4,
      z: TRACTOR.z,
      rotY: TRACTOR.yaw,
      scale: 1,
      tiltX: Math.atan2(fl + rl - fr - rr, 2.4),
      tiltZ: Math.atan2(fl + fr - rl - rr, 4),
    });
    put('street_car', -1350.6, 3861.6, 1.5, { variant: 4 });
    put('street_car', -1347.4, 3861.7, 1.62, { variant: 7 });
    put('street_car', -1333.5, 3861.9, -0.1, { variant: 10 });
    put('street_car', -1272.4, 3769.6, 0.2, { variant: 2 });

    for (const t of TUNNELS)
      put('greenhouse_tunnel', t.x, t.z, t.yaw * deg, { variant: t.variant });

    // Trees (placement.ts turns and shapes them).
    const tree = (asset: string, x: number, z: number, scale: number) =>
      put(asset, x, z, 0, { scale, y: ground.height(x, z) - 0.2 });
    POPLARS.forEach(([x, z], i) =>
      tree('poplar_tree', x, z, 1.3 + 0.35 * Math.abs(Math.sin(i * 7.31))),
    );
    for (const { at, asset, scale } of OLD_TREES) tree(asset, ...at, scale);
    for (const [side, from, to] of HEDGES)
      for (let s = from; s < to; s += 0.9) {
        const p = streetAt(s, side * (FENCE_T + 1));
        tree('hedge_cypress', p.x, p.z, 0.4 + 0.08 * Math.abs(Math.sin(s * 5)));
      }
    return out;
  },

  build: buildGinovci,
};
