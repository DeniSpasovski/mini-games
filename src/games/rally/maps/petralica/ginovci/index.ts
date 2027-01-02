import type { StaticCollider } from '../../../physics/types';
import type { Landmark } from '../../../world/landmarks';
import type { ScatterInstance } from '../../../world/scatter';
import type { TerrainSampler } from '../../../world/heightfield';
import { standing } from '../parked';
import { fitOf, inside } from '../../ajvatovci/farms';
import { roofOf, roofRise } from '../../ajvatovci/farms/models';
import { collidersOf, inPart, solidsOf } from '../valley/houses';
import { buildGinovci } from './build';
import { fencePanels, meshColliders } from './fences';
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
  CANAL,
  CANAL_BED,
  CANAL_YARD,
  DRIVE,
  FOUNTAIN,
  GREEN,
  HEAP,
  LOT_SIDE,
  parkLevel,
  ROAD_SIDE,
  VERGE,
  VERGE_WALL,
  vergeLevel,
  yardLevel,
  CARPORT,
  HEDGES,
  HOUSES,
  LAYBY,
  LOT,
  MAIN_HALF,
  MAIN_YAW,
  mainRoadZ,
  nearPolygon,
  offLine,
  wellInside,
  OLD_TREES,
  CORNER_POLE,
  POLES,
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
  TENT,
  TRACTOR,
  turnTest,
  TUNNELS,
  PLOT_EDGE,
  YARD,
  type P,
  type House,
} from './layout';
import { inOutbuilding, OUTBUILDINGS } from './outbuilding-plans';
import { outbuildingColliders } from './outbuildings';
import { BENCHES } from './park';
import { poleFoot, STUB } from './poles';
import { SIGNS } from './canal';
import { WEEDS } from './weeds';

/**
 * Ginovci where the stage starts (layout.ts): the houses and walls of the village street, the market, the post office
 * and the bus stop at the junction, the poles, the poplars and the tunnels, along the old main road behind the start.
 */

/** Asphalt the car drives on. */
const ASPHALT = [LAYBY, LOT, APRON, DRIVE];
const PAVED = [LAYBY, LOT, APRON, SHOP_WALK, YARD];
/**
 * How far the drawn ground is lowered beside a drop (m): its 1 m grid makes a slope of a step, which goes behind the wall
 * there, under the ground laid along it (runs.ts `softEdge`).
 */
const CELL = 1.02;
function behindWalls(x: number, z: number): number {
  if (x < -1342 || x > -1278 || z < 3860 || z > 3877) return 0;
  if (nearPolygon(CANAL, x, z, 0)) return 0.12;
  // (under the main road the culvert's mouth goes in a little further)
  const under = z > CANAL[0][1] - 0.3 && x > -1309 && x < -1304.8;
  if (nearPolygon(CANAL, x, z, under ? 1.6 : CELL)) return 1.4;
  if (nearPolygon(VERGE, x, z, 0) && offLine(VERGE_WALL, x, z) < CELL)
    return 0.95;
  if (nearPolygon(GREEN, x, z, 0) && offLine(LOT_SIDE, x, z) < CELL)
    return 0.65;
  return 0;
}
/** How far the drawn ground is cut under the asphalt (m): the worn verge of the roads would stand through it. */
const UNDER = 0.14;
const deg = Math.PI / 180;
/** Room asked for by a parked vehicle (m), not by a tree or a prop. */
const CAR = 2.5;

const nearJunction = (x: number, z: number): boolean =>
  x > -1380 && x < -1280 && z > 3840 && z < 3885;
/** On paving the car can drive on. */
const paved = (x: number, z: number): boolean =>
  (nearJunction(x, z) && ASPHALT.some((p) => nearPolygon(p, x, z, 0))) ||
  nearPolygon(YARD, x, z, 0);
/** Beside the street or the main road, or on it. */
const byRoad = (x: number, z: number): boolean => {
  if (Math.abs(z - mainRoadZ(x)) < MAIN_HALF + 1.2) return true;
  const o = streetAt(0);
  return Math.abs((x - o.x) * o.tz - (z - o.z) * o.tx) < 4.2;
};
const onTurn = turnTest(FENCES);
/** Nearest approach to the street's fences: inside its verge? */
function onVerge(x: number, z: number, m: number): boolean {
  if (onTurn(x, z, m)) return true;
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

/** Under the carport (bare trodden ground: nothing taller than grass). */
function inCarport(x: number, z: number, m: number): boolean {
  if (m < 0.35) return false;
  const { from, to, near, far } = CARPORT;
  const p = streetAt((from + to) / 2, (near + far) / 2);
  const [dx, dz] = [x - p.x, z - p.z];
  return (
    Math.abs(dx * p.tx + dz * p.tz) < (to - from) / 2 + m &&
    Math.abs(dx * p.tz - dz * p.tx) < (far - near) / 2 + m
  );
}

/** What is built on to the houses: lean-tos, balconies on posts. */
const PARTS = HOUSES.flatMap(({ b, detail }) =>
  detail ? solidsOf({ h: detail, b }) : [],
);

export const ginovciLandmark: Landmark = {
  id: 'petralica-ginovci',

  occupies: (x, z, m) => {
    if (x < -1420 || x > -1200 || z < 3640 || z > 3925) return false;
    return (
      HOUSES.some(({ b, m: model }) =>
        inside(b, x, z, m + roofOf(model).over),
      ) ||
      PARTS.some((o) => inPart(o, x, z, m + 0.3)) ||
      (m > 0.3 && inside(POST_OFFICE.b, x, z, m + 2.9)) ||
      PAVED.some((p) => nearPolygon(p, x, z, m)) ||
      (m > 0.5 && nearPolygon(GREEN, x, z, 0)) ||
      nearPolygon(CANAL, x, z, m) ||
      Math.hypot(x - HEAP[0], z - HEAP[1]) < 1.1 + Math.min(m, 0.3) ||
      (nearPolygon(DRIVE, x, z, m) &&
        Math.hypot(x - TENT[0], z - TENT[1]) > 0.3) ||
      nearPolygon(PLOT_EDGE, x, z, Math.min(m, 1)) ||
      TUNNELS.some((t) => Math.hypot(x - t.x, (z - t.z) * 2.2) < 8 + m) ||
      (m > 0.5 &&
        OLD_TREES.some(
          ({ at }) => Math.hypot(x - at[0], z - at[1]) < m + 0.6,
        )) ||
      onVerge(x, z, m) ||
      inOutbuilding(OUTBUILDINGS, x, z, m + 0.3) ||
      inCarport(x, z, m)
    );
  },

  replaces: (b) => REPLACED.has(b.id),

  surfaceAt: (x, z) => (paved(x, z) ? 'tarmac' : undefined),

  // (the drive's own asphalt and the yard's concrete join on: no grit along the seam)
  pavedBesideRoad: paved,

  // (right up to the roads, whose own paving covers the cut; short of the asphalt's edge on open ground)
  meshSink: () => (x, z) =>
    behindWalls(x, z) ||
    (paved(x, z) &&
    [...ASPHALT, YARD].some(
      (p) => nearPolygon(p, x, z, 0) && (wellInside(p, x, z) || byRoad(x, z)),
    )
      ? UNDER
      : 0),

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
    out.push(...collidersOf(PARTS, ground));
    for (const { b, m, detail } of HOUSES)
      if (!detail)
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
    for (const p of POLES)
      if (p.kind === 'concrete') post(p.x, p.z, poleFoot(p === CORNER_POLE), 9);
    const { x, z, tx, tz } = CORNER_POLE;
    post(x + tz * STUB.off, z - tx * STUB.off, STUB.side / 2, STUB.tall);
    out.push(...meshColliders(FENCES, ground));
    out.push(...outbuildingColliders(OUTBUILDINGS, ground));
    {
      // The granite post before the shop.
      const p = streetAt(OUTBUILDINGS[0].from - 1.9, OUTBUILDINGS[0].near);
      post(p.x, p.z, 0.18, 1.05);
    }
    for (const t of [CARPORT.near, CARPORT.far])
      for (let i = 0; i < 4; i++) {
        const p = streetAt(
          CARPORT.from + ((CARPORT.to - CARPORT.from) * i) / 3,
          t,
        );
        post(p.x, p.z, 0.08, CARPORT.h);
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
    // The canal's railing, the verge's wall, the park's wall and railing.
    const wall = (
      line: P[],
      level: (x: number, z: number) => number,
      h: number,
    ) => {
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]];
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        const length = Math.hypot(dx, dz);
        // (flat boxes: short ones, to go down with the ground)
        const n = Math.ceil(length / 2);
        for (let k = 0; k < n; k++) {
          const at = (t: number): P => [a[0] + dx * t, a[1] + dz * t];
          const [x, z] = at((k + 0.5) / n);
          const ends = [level(...at(k / n)), level(...at((k + 1) / n))];
          const y = Math.min(...ends) - 1;
          const hx = length / n / 2;
          out.push({
            kind: 'box',
            x,
            z,
            y,
            h: (ends[0] + ends[1]) / 2 + h - y,
            hx,
            hz: 0.15,
            rot: -Math.atan2(dz, dx),
            r: Math.hypot(hx, 0.15),
          });
        }
      }
    };
    wall(CANAL_YARD, yardLevel, 1.05);
    wall(VERGE_WALL, vergeLevel, 0.12);
    wall(LOT_SIDE.slice(0, 6), parkLevel, 0.1);
    wall(ROAD_SIDE, parkLevel, 0.8);
    post(...FOUNTAIN, 0.45, 1.4);
    for (const b of BENCHES) box(b.x, b.z, 0.95, 0.25, b.yaw, 0.85);
    post(...HEAP, 1, 0.75);
    post(SIGNS.x, SIGNS.z, 0.04, 2.4);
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
    for (const p of POLES)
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

    // The park's bin, the shelter's.
    put('street_bin', -1322.3, 3866.4, 0, { scale: 0.7 });
    put('street_bin', SHELTER.x + 2.9, SHELTER.z, 0);
    const bin = streetAt(35, FENCE_T - 0.7);
    put('wheelie_bin', bin.x, bin.z, 1);
    put('wheelie_bin', -1274.2, 3783.6, 1.2);
    const cabinet = streetAt(20.6, FENCE_T + 0.5);
    put('utility_box', cabinet.x, cabinet.z, 1.1, { variant: 1 });
    // The street and the lot are closed to the main road.
    for (let i = 0; i < CLOSED_COUNT; i++)
      put('road_barrier', ...closedAt(i), MAIN_YAW);
    // The corner on the right: guard rail over the culvert, bushes grown round the pole and along the canal.
    for (const x of [-1307.9, -1303.9])
      put('guard_rail', x, mainRoadZ(x) - MAIN_HALF - 0.42, MAIN_YAW, {
        y: ground.height(x, mainRoadZ(x) - MAIN_HALF),
      });
    for (const [s, t, scale, variant, up] of [
      [12.7, -3.8, 1.2, 0, 0.5],
      [11.6, -3.6, 0.95, 1, 0.4],
      [12.5, -4.9, 1.05, 2, 0.5],
      [10.6, -3.5, 0.7, 0, 0.3],
    ]) {
      const p = streetAt(s, t);
      put('pack_bush', p.x, p.z, s * 2, {
        scale,
        variant,
        y: CANAL_BED + up,
      });
    }
    // Clipped cypresses along the terrace.
    for (let i = 0; i < 5; i++) {
      const p = streetAt(20.2, -8.9 - i * 1.25);
      put('hedge_cypress', p.x, p.z, i * 2, { scale: 0.26 + (i % 2) * 0.05 });
    }
    // What nobody mows: in the canal, over the verge's wall, along the park's edges.
    for (const { x, z, y, asset, scale } of WEEDS)
      put(asset, x, z, (x * 7 + z * 3) % 6.28, {
        variant: Math.floor(Math.abs(x * 13 + z * 7)) % 2,
        scale,
        y: y ?? ground.height(x, z),
      });
    // Parked: the rally's rescue in the lay-by; the tractor in the yard; cars on the lot, before the shop, under the carport.
    const [shop, carport] = [streetAt(115.6, 9.6), streetAt(177.6, 7)];
    for (const [asset, x, z, yaw, variant, over, axles, track] of [
      [
        'fire_truck_mk',
        -1363,
        mainRoadZ(-1363) - 7.3,
        MAIN_YAW,
        0,
        0.03,
        6,
        2.2,
      ],
      ['ambulance', -1355.5, mainRoadZ(-1355.5) - 6.4, MAIN_YAW, 0, 0.03, 3.6],
      ['old_tractor', TRACTOR.x, TRACTOR.z, TRACTOR.yaw, 0, 0.03, 2],
      ['street_car', -1350.6, 3861.6, 1.5, 4, 0.03, 2.6],
      ['street_car', -1347.4, 3861.7, 1.62, 7, 0.03, 2.6],
      ['street_car', -1333.5, 3861.3, -0.1, 10, 0.03, 2.6],
      ['street_car', shop.x, shop.z, 0.2, 7, 0.04, 2.6],
      ['street_car', carport.x, carport.z, 1.6, 9, 0, 2.6],
    ] as const)
      put(asset, x, z, yaw, {
        variant,
        ...standing(ground, x, z, yaw, { over, axles, track }),
      });

    for (const t of TUNNELS)
      put('greenhouse_tunnel', t.x, t.z, t.yaw * deg, {
        variant: t.variant,
        scale: t.scale ?? 1,
      });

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

  inWorker: true,
  build: buildGinovci,
};
