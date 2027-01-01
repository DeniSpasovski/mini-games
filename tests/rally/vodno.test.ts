import { describe, expect, test } from '@rstest/core';
import { vodnoBase, vodnoMap } from '../../src/games/rally/maps/vodno/map';
import {
  FINISH,
  ROAD_LENGTH,
  START,
} from '../../src/games/rally/maps/vodno/stages';
import { Euler, type Mesh, Vector3 } from 'three';
import { SURFACES } from '../../src/games/rally/physics/surfaces';
import {
  carParksLandmark,
  trailLotLandmark,
  startLotLandmark,
  startLotsLandmark,
  VODNO_FLATS,
} from '../../src/games/rally/maps/vodno/landmarks';
import {
  TRAIL_CARS,
  TRAIL_WOOD,
} from '../../src/games/rally/maps/vodno/landmarks/trail-lot';
import {
  lotShape,
  onLot,
  runThick,
  SLAB,
  SREDNO,
  TRAIL,
  wallRuns,
  SREDNO_BUS,
  VIDIKOVEC,
  VIDIKOVEC_RIM,
} from '../../src/games/rally/maps/vodno/landmarks/car-parks';
import {
  gardenColliders,
  gardenPolygon,
  GAZEBO_BUILDING,
  parkColliders,
  parkPieces,
  parkPlants,
  stoneRoad,
} from '../../src/games/rally/maps/vodno/landmarks/lot-park';
import { LOT_ROADS } from '../../src/games/rally/maps/vodno/landmarks/lot-road';
import { stageAlong } from '../../src/games/rally/maps/vodno/hairpin-line';
import { PAINTED_TO } from '../../src/games/rally/maps/vodno/landmarks/hairpin-islands';
import {
  PLAZA,
  plazaSouth,
  pylonXs,
  R1,
  R2W,
  R3,
  roadZ,
} from '../../src/games/rally/maps/vodno/landmarks/restaurant';
import { LOT_PADS } from '../../src/games/rally/maps/vodno/lots';
import {
  JUNCTION_PAINT,
  NEW_FROM,
  NEW_JOINT,
  NEW_TO,
  PATCHES,
} from '../../src/games/rally/maps/vodno/surface';
import { distance as polygonDistance } from '../../src/games/rally/world/pads';
import {
  CROSSROAD_PAINT,
  BANK,
  JUNCTION,
  laneExtra,
  MARKINGS,
  WALL_RANGE,
  WIDE_FROM,
  WIDE_TO,
} from '../../src/games/rally/maps/vodno/crossroad';
import { GATE } from '../../src/games/rally/maps/vodno/landmarks/gate';
import {
  cutWallColliders,
  retainingWallColliders,
} from '../../src/games/rally/world/cut-wall-colliders';
import { cutWallMeshJob } from '../../src/games/rally/world/cut-wall-mesh';
import { PAINT_LINE } from '../../src/games/rally/maps/vodno/landmarks/graffiti-wall';
import { CORNER_HOUSE } from '../../src/games/rally/maps/vodno/landmarks/start-blocks';
import { wallSections } from '../../src/games/rally/maps/vodno/landmarks/start-wall';
import { SKYLINE } from '../../src/games/rally/maps/vodno/skyline';
import {
  LODGE,
  LODGE_OUTLINE,
  LOWER_NODE,
  LOWER_STATION,
  NEREZI_CHURCH,
  PLATFORM,
  RESTAURANT,
  SREDNO_CHURCH,
  STATION_LENGTH,
  STATION_WIDTH,
  toLocal,
  toWorld,
  UPPER_NODE,
  UPPER_STATION,
  type Site,
} from '../../src/games/rally/maps/vodno/landmarks/sites';
import {
  aerialwayLayout,
  cabinPose,
} from '../../src/games/rally/world/aerialway';
import { lowerBeamSpan } from '../../src/games/rally/world/barrier-mesh';
import { newRoadQuery } from '../../src/games/rally/world/road';
import { setbackAt } from '../../src/games/rally/world/scatter';
import {
  geoToWorld,
  newPathQuery,
} from '../../src/games/rally/world/real-data';
import { World } from '../../src/games/rally/world/world';

/**
 * Vodno Hillclimb: one stage, the owner's route from the Vodno neighbourhood to Sredno Vodno, with a run-up before the
 * start and a run-out after the finish. Landmarks (the Millennium Cross, the antenna mast, the cable car) stand where
 * OpenStreetMap has them.
 */
const map = vodnoMap;
const world = new World(map, map.stages[0]);
/** Vodno by its v1 road rules (`vodnoBase`): the checks of its baked paths, OSM fixes and cut walls, which the network
 * map keeps for its land. */
let baseW: World | undefined;
const baseWorld = (): World =>
  (baseW ??= new World(vodnoBase, vodnoBase.stages[0]));

/** The owner's route end points (Google Maps route link). */
const ENDS = {
  start: { lat: 41.9808131, lon: 21.4219566 },
  finish: { lat: 41.9752441, lon: 21.4096439 },
};

function distTo(along: number, p: { lat: number; lon: number }) {
  const s = world.stageRoad.at(along);
  const q = geoToWorld(map.geo!, p.lat, p.lon);
  return Math.hypot(s.x - q.x, s.z - q.z);
}

describe('vodno stage', () => {
  test('the hard-coded stage ends sit on the game road and at the owner points', () => {
    expect(Math.abs(world.road.length - ROAD_LENGTH)).toBeLessThan(15);
    expect(world.stage.start).toBe(START);
    expect(world.stage.finish).toBeCloseTo(stageAlong(FINISH), 0);
    expect(distTo(world.stage.start, ENDS.start)).toBeLessThan(30);
    // The finish line is on the road at Sredno Vodno, a few metres from the restaurant the owner's route ends at.
    expect(distTo(world.stage.finish, ENDS.finish)).toBeLessThan(60);
  });

  test('a run-up before the start and a run-out after the finish', () => {
    expect(world.stage.start).toBeGreaterThanOrEqual(30);
    expect(world.stageRoad.length - world.stage.finish).toBeGreaterThanOrEqual(
      100,
    );
  });

  test('a climb of about 220 m over about 4 km', () => {
    const up =
      world.stageRoad.at(world.stage.finish).y -
      world.stageRoad.at(world.stage.start).y;
    const len = world.stage.finish - world.stage.start;
    expect(len).toBeGreaterThan(3900);
    expect(len).toBeLessThan(4200);
    expect(up).toBeGreaterThan(180);
    expect(up).toBeLessThan(260);
  });

  test('the hairpins get guard rails on the outside', () => {
    const rails = (map.barriers ?? []).filter(
      (r) => r.kind !== 'edge' && r.kind !== 'gutter',
    );
    expect(rails.length).toBeGreaterThanOrEqual(2);
    expect(rails.every((r) => r.kind === 'guardrail')).toBe(true);
  });

  test('guard rails that meet leave no gap or side step for a car to catch on', () => {
    for (const side of [1, -1]) {
      const runs = world.barrierRuns
        .filter(
          (r) =>
            r.path === undefined &&
            r.side === side &&
            r.rule.kind === 'guardrail',
        )
        .sort((a, b) => a.from - b.from);
      for (let i = 1; i < runs.length; i++) {
        const a = runs[i - 1];
        const b = runs[i];
        // (a real break in the rail is metres wide)
        if (b.from - a.to > 2) continue;
        expect(b.from - a.to).toBeLessThan(0.05);
        expect(b.rule.offset).toBe(a.rule.offset);
      }
    }
  });

  test('where a single rail turns two-tier, the lower beam runs on to a post', () => {
    const join = stageAlong(3715);
    const run = world.barrierRuns.find(
      (r) => r.rule.tiers === 2 && Math.abs(r.from - join) < 1,
    )!;
    const [from] = lowerBeamSpan(run, world.barrierRuns);
    // (posts stand every 2 m of the road's metres)
    const post = Math.floor(run.from / 2) * 2;
    expect(from).toBeLessThan(post);
    expect(post - from).toBeLessThan(0.3);
  });

  test('the landmarks stand on the ridge: cross, mast, cable car', () => {
    const ids = map.props.map((p) => p.asset);
    expect(ids).toContain('millennium_cross');
    expect(ids).toContain('antenna_mast');
    const cross = map.props.find((p) => p.asset === 'millennium_cross')!;
    const y = world.analytic.height(cross.x!, cross.z!);
    // Krstovar 1 066 m, y = 0 at the start (349 m): the DEM reads ~15 m low.
    expect(y + 349).toBeGreaterThan(1020);
    expect(y + 349).toBeLessThan(1090);
    expect(world.aerialways.length).toBe(1);
  });
});

describe('cable car layout', () => {
  const lay = world.aerialways[0];

  test('pylons between two stations, ropes clear of the ground', () => {
    expect(lay.supports[0].station).toBe(true);
    expect(lay.supports[lay.supports.length - 1].station).toBe(true);
    expect(lay.supports.length).toBeGreaterThanOrEqual(10);
    // 4 m over the slope; 3 m in the last 30 m into a station (the ropes run in at the height of its floor).
    const stations = lay.supports.filter((s) => s.station);
    for (const rope of lay.ropes)
      for (let i = 0; i < rope.length; i += 3) {
        const clearance =
          rope[i + 1] - world.analytic.height(rope[i], rope[i + 2]);
        const nearStation = stations.some(
          (s) => Math.hypot(s.x - rope[i], s.z - rope[i + 2]) < 30,
        );
        expect(clearance).toBeGreaterThan(nearStation ? 3 : 4);
      }
  });

  test('cabins hang from both ropes', () => {
    expect(lay.cabins.length).toBeGreaterThanOrEqual(14);
    for (const c of lay.cabins)
      expect(c.y).toBeGreaterThan(world.analytic.height(c.x, c.z) + 3);
  });

  test('the pylons stand on the surveyed line: the three tagged towers, spans of 400 m at most', () => {
    // OSM aerialway=pylon nodes 1830721335, 12656159453, 13655015268.
    for (const [x, z] of [
      [226.8, -284.3],
      [333.6, -403.3],
      [29.1, -64.0],
    ])
      expect(
        Math.min(...lay.supports.map((p) => Math.hypot(p.x - x, p.z - z))),
      ).toBeLessThan(3);
    for (let i = 1; i < lay.supports.length; i++) {
      const a = lay.supports[i - 1];
      const b = lay.supports[i];
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(402);
    }
  });

  test('the cabins run round the loop: up one rope, down the other, no jumps', () => {
    const { length, count, spacing, speed } = lay.loop;
    expect(count).toBeGreaterThanOrEqual(12);
    expect(speed).toBeCloseTo(5, 5);
    // Start of the loop = the bottom station, half way round = the top station.
    const bottom = cabinPose(lay, 0);
    const top = cabinPose(lay, length / 2);
    expect(
      Math.hypot(bottom.x - LOWER_NODE.x, bottom.z - LOWER_NODE.z),
    ).toBeLessThan(3);
    expect(Math.hypot(top.x - UPPER_NODE.x, top.z - UPPER_NODE.z)).toBeLessThan(
      3,
    );
    // Smooth along each rope (a metre of loop is a metre of rope); round a station the cabin crosses to the other rope,
    // inside the station building (the two ropes hang 4.2 m apart).
    let prev = cabinPose(lay, 0);
    for (let u = 1; u <= length; u += 1) {
      const c = cabinPose(lay, u);
      const atStation = Math.abs(u - length / 2) < 1.5 || u > length - 1.5;
      if (!atStation)
        expect(
          Math.hypot(c.x - prev.x, c.y - prev.y, c.z - prev.z),
        ).toBeLessThan(2.6);
      prev = c;
    }
    const wrap = cabinPose(lay, length + 40);
    const same = cabinPose(lay, 40);
    expect(Math.hypot(wrap.x - same.x, wrap.z - same.z)).toBeLessThan(1e-6);
    // The cabins are spread evenly, half of them going up.
    let up = 0;
    for (let i = 0; i < count; i++) if (i * spacing < length / 2) up++;
    expect(Math.abs(up - count / 2)).toBeLessThanOrEqual(1);
    // The up rope is the left one, the down rope the right one (they hang on opposite sides of the line).
    const a = cabinPose(lay, 400);
    const b = cabinPose(lay, length - 400);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(3);
  });

  test('flat ground: pylons are plain 20 m towers, the rope sags between them', () => {
    const flat = aerialwayLayout(
      { name: 't', line: [0, 0, 500, 0], pylonEvery: 125 },
      () => 0,
    );
    expect(flat.supports.length).toBe(5);
    for (const s of flat.supports.slice(1, -1)) expect(s.scale).toBe(1);
    const mid = flat.ropes[0].filter((_, i) => i % 3 === 1);
    expect(Math.min(...mid)).toBeLessThan(flat.supports[1].head);
  });
});

describe('vodno landmarks (churches, platform, stations, towers)', () => {
  const ids = [
    'vodno-sredno-vodno',
    'vodno-summit',
    'vodno-nerezi',
    'vodno-outposts',
    'vodno-stop-island',
    'vodno-car-parks',
    'vodno-restaurant',
    'vodno-gate',
    'vodno-start-blocks',
    'vodno-crossroad-hotel',
    'vodno-start-lot',
    'vodno-start-courts',
    'vodno-residence-roof',
    'vodno-start-lots',
    'vodno-start-towers',
    'vodno-corner-house',
    'vodno-finish-huts',
    'vodno-finish-corner',
    'vodno-park-houses',
    'vodno-picnic',
    'vodno-start-site',
    'vodno-graffiti-wall',
    'vodno-roadside-gazebo',
    'vodno-pulloff-gazebo',
    'vodno-trail-lot',
    'vodno-hairpin-islands',
    'vodno-osm-features',
  ];

  test('registered on the map and in the world', () => {
    expect(map.landmarks).toEqual(ids);
    expect(world.landmarks.map((l) => l.id)).toEqual(ids);
    for (const f of VODNO_FLATS) expect(f.label).toBe(false);
  });

  test('sites sit on the OSM points', () => {
    // The ropes' end nodes: the lower station's up-line end wall is 1 m past its node, the upper station holds its node.
    const lower = toLocal(LOWER_STATION, LOWER_NODE.x, LOWER_NODE.z);
    expect(Math.abs(lower[0] - (STATION_LENGTH / 2 - 1))).toBeLessThan(0.2);
    expect(Math.abs(lower[1])).toBeLessThan(0.2);
    const upper = toLocal(UPPER_STATION, UPPER_NODE.x, UPPER_NODE.z);
    expect(Math.abs(upper[0])).toBeLessThan(STATION_LENGTH / 2);
    expect(Math.abs(upper[1])).toBeLessThan(STATION_WIDTH / 2);
    // The cross stands in the middle of its platform.
    const cross = map.props.find((p) => p.asset === 'millennium_cross')!;
    expect(
      Math.hypot(cross.x! - PLATFORM.x, cross.z! - PLATFORM.z),
    ).toBeLessThan(2);
    // The lodge outline fits inside its levelled pad.
    for (const [x, z] of LODGE_OUTLINE)
      expect(Math.hypot(x, z)).toBeLessThan(12);
  });

  test('the placeholder boxes under them are gone, the neighbours stay', () => {
    const placed = world.buildings.buildings;
    const near = (x: number, z: number, r: number) =>
      placed.filter((b) => Math.hypot(b.x - x, b.z - z) < r);
    for (const [site, r] of [
      [SREDNO_CHURCH, 5],
      [PLATFORM, 9],
      [LODGE, 6],
      [NEREZI_CHURCH, 6],
    ] as const)
      expect(near(site.x, site.z, r).length, `${site.x}`).toBe(0);
    const total = (map.buildings ?? []).length;
    // A handful of boxes (the church, the platform, the lodge, the shelters, the station box, the finish's huts and stalls), not a district.
    expect(total - placed.length).toBeGreaterThan(5);
    expect(total - placed.length).toBeLessThan(50);
  });

  test('the levelled pads under the structures are level', () => {
    const level = (site: Site, pts: [number, number][]) => {
      const hs = pts.map(([x, z]) =>
        world.analytic.height(...toWorld(site, x, z)),
      );
      return Math.max(...hs) - Math.min(...hs);
    };
    const box = (
      x0: number,
      x1: number,
      z0: number,
      z1: number,
    ): [number, number][] => [
      [x0, z0],
      [x1, z0],
      [x0, z1],
      [x1, z1],
      [(x0 + x1) / 2, (z0 + z1) / 2],
    ];
    // [name, site, points, tolerance (m)]: a road beside the upper station cuts into its pad.
    const cases: [string, Site, [number, number][], number][] = [
      // (a lane's verge passes its back corner: the network's lane holds its own level there)
      ['sredno church', SREDNO_CHURCH, box(-12.5, 5, -6, 6), 0.3],
      ['upper station', UPPER_STATION, box(-7, 7, -2.5, 2.5), 1.2],
      ['lower station', LOWER_STATION, box(-7, 7, -2.5, 2.5), 0.1],
      ['platform', PLATFORM, box(-12, 12, -12, 12), 0.1],
      ['nerezi', NEREZI_CHURCH, box(-8, 7.7, -4.8, 4.8), 0.1],
    ];
    for (const [name, site, pts, tol] of cases)
      expect(level(site, pts), name).toBeLessThan(tol);
  });

  test('levelled pads and colliders stay off the stage road', () => {
    const q = newRoadQuery();
    for (const f of VODNO_FLATS)
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 32) {
        const r = world.road.query(
          f.x + Math.cos(a) * (f.radius + f.blend),
          f.z + Math.sin(a) * (f.radius + f.blend),
          q,
        );
        if (r.found)
          expect(r.distance, `${f.name} rim`).toBeGreaterThan(r.halfWidth);
      }
    for (const l of world.landmarks)
      for (const c of l.colliders(world.analytic)) {
        if (c.kind === 'box' && c.hz !== undefined && c.hz < 1) {
          // A thin box (a wall) hugs the road's clearance line: its corners must be off the road's surface, not a metre beyond.
          const cs = Math.cos(c.rot ?? 0);
          const sn = Math.sin(c.rot ?? 0);
          for (const [sx, sz] of [
            [1, 1],
            [1, -1],
            [-1, 1],
            [-1, -1],
          ]) {
            const px = c.x + sx * (c.hx ?? 0) * cs + sz * c.hz * sn;
            const pz = c.z - sx * (c.hx ?? 0) * sn + sz * c.hz * cs;
            const r = world.road.query(px, pz, q);
            if (r.found)
              expect(r.distance, `${l.id} wall corner`).toBeGreaterThan(
                r.halfWidth + 0.2,
              );
          }
          continue;
        }
        const r = world.road.query(c.x, c.z, q);
        if (r.found)
          expect(r.distance - c.r, `${l.id} collider`).toBeGreaterThan(
            r.halfWidth + 1,
          );
      }
  });

  test('low growth creeps to the asphalt in patches, everything else keeps its metre', () => {
    const q = newRoadQuery();
    const near = { creeps: 0, other: 0 };
    const seen = new Set<string>();
    const { scatter, stageRoad } = world;
    const cs = scatter.chunkSize;
    for (let a = 2560; a < 2700; a += 6) {
      const { x, z } = stageRoad.at(a);
      const [cx, cz] = [Math.floor(x / cs), Math.floor(z / cs)];
      if (seen.has(`${cx},${cz}`)) continue;
      seen.add(`${cx},${cz}`);
      for (const i of [
        ...scatter.detail(cx, cz),
        ...scatter.nearDetail(cx, cz),
      ]) {
        stageRoad.query(i.x, i.z, q);
        const edge = q.distance - q.halfWidth;
        // (never on the road or its shoulder)
        expect(edge).toBeGreaterThan(0.3);
        if (edge < 1.3)
          near[/^(dry_grass|grass_tuft)$/.test(i.asset) ? 'creeps' : 'other']++;
      }
    }
    expect(near.creeps).toBeGreaterThan(20);
    expect(near.other).toBe(0);
  });

  test('the long grass of the verge has gaps past the start streets', () => {
    const { scatter, stageRoad } = world;
    const out = new Float32Array(4);
    let bare = 0;
    let grown = 0;
    for (let a = 1000; a < 3900; a += 3)
      for (const side of [-1, 1]) {
        const p = stageRoad.at(a);
        const off = side * (p.halfWidth + 2);
        scatter.plantAt(p.x - p.tz * off, p.z + p.tx * off, out);
        if (out[0] > 0.3) grown++;
        else bare++;
      }
    expect(grown).toBeGreaterThan(100);
    expect(bare / (bare + grown)).toBeGreaterThan(0.3);
  });

  test('scatter stays off them and the plants are finite', () => {
    for (const l of world.landmarks) {
      expect(l.occupies(PLATFORM.x, PLATFORM.z, 0)).toBe(
        l.id === 'vodno-summit',
      );
      for (const p of l.instances(world.analytic)) {
        expect(Number.isFinite(p.y)).toBe(true);
        expect(Number.isFinite(p.x)).toBe(true);
      }
    }
  });
});

describe('vodno car parks', () => {
  const lots = {
    vidikovec: VIDIKOVEC,
    sredno: SREDNO,
    'sredno small': SREDNO_BUS,
  };

  test('the baked road line under the lots is the game road', () => {
    // Re-sample ./landmarks/lot-road.ts when the road changes: the lots keep their distance from it.
    const q = newRoadQuery();
    for (const line of LOT_ROADS)
      for (let i = 0; i < line.length; i += 2) {
        const r = world.road.query(line[i], line[i + 1], q);
        expect(
          r.found && r.distance < 0.4,
          `(${line[i]}, ${line[i + 1]})`,
        ).toBe(true);
      }
  });

  test('the stage road has priority: no lot edge on it, every edge off its shoulder', () => {
    const q = newRoadQuery();
    for (const [name, lot] of Object.entries(lots)) {
      const { left, right } = lotShape(lot);
      for (const p of [...left, ...right]) {
        const [x, z] = toWorld(lot.site, p[0], p[1]);
        const r = world.road.query(x, z, q);
        if (r.found)
          expect(
            r.distance - r.halfWidth,
            `${name} (${x}, ${z})`,
          ).toBeGreaterThan(0.5);
      }
    }
  });

  test('the slab and its levelled pad are one outline: a point inside the slab is inside the pad polygon', () => {
    for (const [name, lot] of Object.entries(lots)) {
      const { centre } = lotShape(lot);
      const mid = centre[centre.length >> 1];
      const [x, z] = toWorld(lot.site, mid[0], mid[1]);
      expect(onLot(lot, x, z), name).toBe(true);
    }
    expect(LOT_PADS.map((p) => p.name)).toEqual([
      'vidikovec_lot',
      'vidikovec_mouth',
      'vidikovec_verge',
      'vidikovec_garden_green',
      'vidikovec_garden_red',
      'vidikovec_garden_grey',
      'vidikovec_slab',
      'vidikovec_mouth_slab',
      'vidikovec_flight_green',
      'vidikovec_flight_red',
      'vidikovec_garden_steps',
      'sredno_lot',
      'sredno_between',
      'sredno_bus_lot',
      'trail_lot',
      'trail_mouth',
      'trail_terrace',
      'trail_start',
      'gazebo_pulloff',
      'roadside_gazebo',
      'pulloff_gazebo',
      'trail_shelter',
      'island_gazebo',
      'sredno_gazebo',
    ]);
  });

  test('the footpaths stop short of the graded lots (their heights come from the land)', () => {
    // (v1 rules: the map's baked paths)
    const feet = vodnoBase.paths!.filter(
      (p) => p.kind === 'path' || p.kind === 'footway',
    );
    expect(feet.length).toBeGreaterThan(40);
    for (const pad of LOT_PADS) {
      const pts = new Float64Array(pad.polygon);
      for (const p of feet)
        for (let i = 0; i < p.pts.length; i += 2)
          expect(
            polygonDistance(pts, p.pts[i], p.pts[i + 1]),
            `${pad.name} (${p.pts[i]}, ${p.pts[i + 1]})`,
          ).toBeGreaterThan(pad.blend);
    }
  });

  test('the two Sredno lots are straight bands: parallel long sides, west ends on one line, east ends cut by the road', () => {
    const big = lotShape(SREDNO);
    const low = lotShape(SREDNO_BUS);
    // Same frame, so the far ends (local x) must agree.
    expect(
      Math.abs(
        big.centre[big.centre.length - 1][0] -
          low.centre[low.centre.length - 1][0],
      ),
    ).toBeLessThan(0.3);
    for (const s of [big, low]) {
      const from = Math.floor(s.left.length * 0.4);
      const to = Math.floor(s.left.length * 0.95);
      for (const edge of [s.left, s.right]) {
        const z0 = edge[from][1];
        for (let i = from; i < to; i++)
          expect(Math.abs(edge[i][1] - z0)).toBeLessThan(0.05);
      }
    }
    // The road leaves the east ends narrower than the bands.
    for (const s of [big, low])
      expect(s.hl[0] * 2).toBeLessThan(s.hl[s.hl.length >> 1] * 2 - 4);
    // The lower lot lies south of the top one with land between.
    expect(low.left[low.left.length >> 1][1]).toBeLessThan(
      big.left[big.left.length >> 1][1] - 5,
    );
  });
});

describe('vodno car park surroundings', () => {
  const q = newRoadQuery();

  test('nothing stands on or beside the stage road: every piece and tree is clear of its edge', () => {
    for (const lot of [SREDNO, VIDIKOVEC]) {
      const spots = [
        ...parkPieces(lot).map((p) => [p.x, p.z] as const),
        ...parkPlants(lot).map((p) => [p.x, p.z] as const),
      ];
      expect(spots.length).toBeGreaterThan(10);
      for (const [lx, lz] of spots) {
        const [x, z] = toWorld(lot.site, lx, lz);
        const r = world.road.query(x, z, q);
        if (r.found)
          expect(r.distance - r.halfWidth, `(${x}, ${z})`).toBeGreaterThan(1.2);
      }
    }
  });

  test('the Vidikovec bays are one even row on its asphalt, square to the north kerb (the aerial photos)', () => {
    const bays = VIDIKOVEC.bays!;
    const { a, b } = bays.row!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const { x: sx, z: sz } = VIDIKOVEC.site;
    const count = Math.floor(len / bays.pitch + 1e-6);
    expect(count).toBeGreaterThanOrEqual(10);
    for (let k = 0; k <= count; k++) {
      const [px, pz] = [a[0] + ux * k * bays.pitch, a[1] + uz * k * bays.pitch];
      // the back end 0.3-0.5 m inside the kerb, the front end on the asphalt (south of the row)
      expect(onLot(VIDIKOVEC, sx + px - uz * 0.3, sz + pz + ux * 0.3)).toBe(
        true,
      );
      expect(onLot(VIDIKOVEC, sx + px + uz * 0.5, sz + pz - ux * 0.5)).toBe(
        false,
      );
      expect(
        onLot(VIDIKOVEC, sx + px - uz * bays.depth, sz + pz + ux * bays.depth),
      ).toBe(true);
    }
  });

  test("the hikers' lot asphalt runs out to the stage road through its mouth (the aerial photos)", () => {
    expect(TRAIL.mouth).toBe(true);
    const [x, z] = toWorld(TRAIL.site, ...TRAIL.centre[0]);
    const r = world.road.query(x, z, q);
    expect(r.found).toBe(true);
    // (the slab's square end a few metres off the road's edge, the asphalt apron between them)
    expect(r.distance - r.halfWidth).toBeLessThan(4.5);
    const mouth = LOT_PADS.find((p) => p.name === 'trail_mouth');
    expect(mouth?.surface).toBeUndefined();
  });

  test("the hikers' lot cars stand on its asphalt with all four wheels on the slope", () => {
    expect(TRAIL_CARS.length).toBeGreaterThan(3);
    const cars = trailLotLandmark
      .instances(world.analytic)
      .filter((c) => c.asset === 'street_car');
    expect(cars.length).toBe(TRAIL_CARS.length);
    for (const c of cars) {
      const e = new Euler(c.tiltX, c.rotY, c.tiltZ, 'YXZ');
      for (const [lx, lz] of [
        [2, 0.8],
        [2, -0.8],
        [-2, 0.8],
        [-2, -0.8],
      ]) {
        const p = new Vector3(lx, 0, lz).applyEuler(e);
        const x = c.x + p.x;
        const z = c.z + p.z;
        expect(onLot(TRAIL, x, z), `car corner (${x}, ${z})`).toBe(true);
        const top = world.analytic.height(x, z) + SLAB;
        expect(
          Math.abs(c.y + p.y - top),
          `car corner (${x}, ${z}) off the asphalt`,
        ).toBeLessThan(0.08);
      }
    }
  });

  test('the cars by the start stand with their wheels on the ground', () => {
    const cars = [startLotLandmark, startLotsLandmark]
      .flatMap((l) => l.instances(world.analytic))
      .filter((c) => c.asset === 'street_car');
    expect(cars.length).toBeGreaterThan(30);
    const sample = {
      height: 0,
      normal: new Vector3(),
      surface: SURFACES.grass,
    };
    for (const c of cars) {
      const e = new Euler(c.tiltX, c.rotY, c.tiltZ, 'YXZ');
      for (const [lx, lz] of [
        [2, 0.8],
        [2, -0.8],
        [-2, 0.8],
        [-2, -0.8],
      ]) {
        const p = new Vector3(lx, 0, lz).applyEuler(e);
        const x = c.x + p.x;
        const z = c.z + p.z;
        const y = c.y + p.y;
        // (a draped lot's asphalt lies 0.1 m over the ground the wheels read)
        const gap = y - world.sampleGround(x, z, sample, y + 1.2).height;
        expect(Math.abs(gap), `car corner (${x}, ${z})`).toBeLessThan(0.2);
      }
    }
  });

  test("the wood round the hikers' lot keeps 1 m off its asphalt", () => {
    expect(TRAIL_WOOD.length).toBeGreaterThan(40);
    for (const [x, z, asset] of TRAIL_WOOD)
      for (const [dx, dz] of [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        expect(onLot(TRAIL, x + dx, z + dz), `${asset} (${x}, ${z})`).toBe(
          false,
        );
  });

  test('pieces that stand on the asphalt are on the slab, the park ones are off it', () => {
    for (const p of parkPieces(VIDIKOVEC)) {
      const [x, z] = toWorld(VIDIKOVEC.site, p.x, p.z);
      expect(onLot(VIDIKOVEC, x, z), `${p.kind} (${x}, ${z})`).toBe(!!p.onSlab);
    }
    for (const p of parkPieces(SREDNO)) {
      const [x, z] = toWorld(SREDNO.site, p.x, p.z);
      expect(onLot(SREDNO, x, z), `${p.kind} (${x}, ${z})`).toBe(false);
    }
  });

  test('the two watch towers stand in the far-left corner of the Sredno lot, against its asphalt', () => {
    const { left, right, centre } = lotShape(SREDNO);
    const n = centre.length;
    const towers = parkPieces(SREDNO).filter((p) => p.kind === 'tower');
    expect(towers.length).toBe(2);
    const a = left[n - 1];
    const b = right[n - 1];
    /** Distance from (x, z) to the lot's far end (the cap across the strip). */
    const toEnd = (x: number, z: number): number => {
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const t = Math.max(
        0,
        Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)),
      );
      return Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
    };
    const end = centre[n - 1];
    const prev = centre[n - 4];
    const tl = Math.hypot(end[0] - prev[0], end[1] - prev[1]);
    const tx = (end[0] - prev[0]) / tl;
    const tz = (end[1] - prev[1]) / tl;
    for (const t of towers) {
      expect(toEnd(t.x, t.z), 'touches the asphalt').toBeLessThan(3.5);
      // Offset from the lot's axis: negative = the left of the way up the lot (the hillside corner).
      const lateral = (t.x - end[0]) * -tz + (t.z - end[1]) * tx;
      expect(lateral, 'in the left half').toBeLessThan(0);
    }
    // The pavilions sit back from the lot.
    for (const p of parkPieces(SREDNO).filter((q) => q.kind === 'pavilion'))
      expect(toEnd(p.x, p.z)).toBeGreaterThan(4);
  });

  test('the stone road runs from the park entrance to the lower cable car station', () => {
    const line = stoneRoad();
    expect(line.length).toBeGreaterThan(40);
    // It starts where the entrance path between the towers ends (past the far end of the top lot), and ends at the station.
    const [sx, sz] = toLocal(SREDNO.site, LOWER_STATION.x, LOWER_STATION.z);
    const last = line[line.length - 1];
    expect(Math.hypot(last[0] - sx, last[1] - sz)).toBeLessThan(8);
    expect(line[0][0]).toBeGreaterThan(70);
    // Every step is about 2 m, no jumps.
    for (let i = 1; i < line.length; i++)
      expect(
        Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]),
      ).toBeLessThan(2.1);
  });

  test('stairs go down from the mid parking through the openings of its rim to the green and red terraces', () => {
    const { T, R1, Q1, G } = VIDIKOVEC_RIM;
    for (const [a, b, terrace] of [
      [T, R1, 1],
      [Q1, G, 0],
    ] as const) {
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // (the opening's normal, turned away from the lot)
      let nx = -(b[1] - a[1]) / len;
      let nz = (b[0] - a[0]) / len;
      if (onLot(VIDIKOVEC, ...toWorld(VIDIKOVEC.site, mx + nx, mz + nz))) {
        nx = -nx;
        nz = -nz;
      }
      // 40 cm in is the slab; the terrace lies straight out: its outline contains the point 3 m out.
      expect(
        onLot(
          VIDIKOVEC,
          ...toWorld(VIDIKOVEC.site, mx - nx * 0.4, mz - nz * 0.4),
        ),
      ).toBe(true);
      const poly = gardenPolygon(terrace);
      const [ox, oz] = [mx + nx * 3, mz + nz * 3];
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [ax, az] = poly[i];
        const [bx, bz] = poly[j];
        if (
          az > oz !== bz > oz &&
          ox < ((bx - ax) * (oz - az)) / (bz - az) + ax
        )
          inside = !inside;
      }
      expect(inside, `terrace ${terrace}`).toBe(true);
    }
  });

  test("the garden terraces, the park strip, the bank below the finish huts, the east end of the lot and the grass under the pull-off's trees are painted grass terrain (rough, part bare earth at the Vidikovec), not decals", () => {
    const lawns = vodnoMap.terrain.lawns!;
    expect(lawns.length).toBe(12);
    const out = new Float32Array(4);
    for (const lawn of lawns) {
      const poly = Array.isArray(lawn) ? lawn : lawn.pts;
      // The polygon's vertex mean (a thin strip: inside enough for the feather).
      let cx = 0;
      let cz = 0;
      for (let i = 0; i < poly.length; i += 2) {
        cx += poly[i];
        cz += poly[i + 1];
      }
      cx /= poly.length / 2;
      cz /= poly.length / 2;
      world.gen.splat(cx, cz, 0, Infinity, 0, out);
      if (Array.isArray(lawn)) {
        expect(out[0], 'pure grass').toBeGreaterThan(0.97);
        expect(out[1] + out[2] + out[3]).toBeLessThan(0.03);
      } else {
        // (a rough lawn: grass with patches of bare earth, never rock or gravel)
        expect(out[0], 'mostly grass').toBeGreaterThan(0.45);
        expect(out[0] + out[1], 'grass and earth').toBeGreaterThan(0.97);
      }
    }
  });

  test('the junction at 2000 m is one street joined to the stage road: the one-way arcs of the OSM knot are gone', () => {
    // (v1 rules: the map's baked paths / cut walls)
    const world = baseWorld();
    const paths = world.gen.paths!.paths;
    const knot = paths.filter((p) =>
      p.pts.some(
        (_, k) =>
          k % 2 === 0 && Math.hypot(p.pts[k] - 2161.5, p.pts[k + 1] + 58.5) < 1,
      ),
    );
    // Only the street's own link (370: knot -> Сончев Град) still reaches the knot's centre: it was extended to the stage road.
    expect(knot.every((p) => !p.oneway)).toBe(true);
    const street = paths.find((p) => p.name === 'Сончев Град')!;
    expect(street).toBeTruthy();
    expect(
      world.gen.junctions.some((j) => Math.hypot(j.x - 2152, j.z + 70) < 14),
    ).toBe(true);
  });

  test('the service road merges into the summit road: its end narrows to a point', () => {
    // (v1 rules: the map's baked paths / cut walls)
    const world = baseWorld();
    const net = world.gen.paths!;
    const si = net.paths.findIndex((p) => p.mergeTaper);
    expect(si).toBeGreaterThanOrEqual(0);
    const L = net.lengths[si];
    expect(net.halfWidthAt(si, L)).toBeLessThan(0.3);
    expect(net.halfWidthAt(si, L - 40)).toBeCloseTo(net.paths[si].width / 2, 1);
  });

  test('nothing grows south of the ridge: no scatter instance past z 900, plenty on the north face', () => {
    expect(vodnoMap.scatterBounds?.maxZ).toBe(900);
    const cs = world.scatter.chunkSize;
    const count = (x: number, z: number): number =>
      world.scatter.chunk(Math.floor(x / cs), Math.floor(z / cs)).instances
        .length;
    expect(count(-400, 1500)).toBe(0);
    expect(count(300, 1300)).toBe(0);
    expect(count(500, -700)).toBeGreaterThan(20);
  });

  test('the rock walls of the mid parking and its garden are hard borders (colliders), the stair openings are closed too', () => {
    const cols = carParksLandmark.colliders(world.analytic);
    const inside = (x: number, z: number, y: number): boolean =>
      cols.some((c) => {
        if (c.kind !== 'box' || y < c.y || y > c.y + c.h) return false;
        const cs = Math.cos(c.rot ?? 0);
        const sn = Math.sin(c.rot ?? 0);
        const lx = (x - c.x) * cs - (z - c.z) * sn;
        const lz = (x - c.x) * sn + (z - c.z) * cs;
        return Math.abs(lx) <= (c.hx ?? 0) && Math.abs(lz) <= (c.hz ?? 0);
      });
    // (the solid runs: the stairs' openings in the rim are closed too)
    let checked = 0;
    for (const run of wallRuns(VIDIKOVEC, true)) {
      const T = runThick(run, VIDIKOVEC.wallThick ?? 0.6);
      for (let k = 0; k + 1 < run.p.length; k++) {
        const px = (run.p[k][0] + run.p[k + 1][0]) / 2;
        const pz = (run.p[k][1] + run.p[k + 1][1]) / 2;
        const [nx, nz] = run.n[k];
        const [wx, wz] = toWorld(
          VIDIKOVEC.site,
          px + nx * (0.05 + T / 2),
          pz + nz * (0.05 + T / 2),
        );
        // A car's hull point on the wall, 1 m over the slab just inside it (a bank's own ground is the raised verge).
        const [ix, iz] = toWorld(VIDIKOVEC.site, px - nx * 0.5, pz - nz * 0.5);
        expect(
          inside(wx, wz, world.analytic.height(ix, iz) + 1),
          `(${wx}, ${wz})`,
        ).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(40);
    // The garden's dividing wall (off its ramps and stairs gap) is solid; the lot's road side is open.
    expect(
      gardenColliders((x, z) => world.analytic.height(x, z)).length,
    ).toBeGreaterThan(15);
  });

  test('the restaurant replaces OSM building 3974 beside the church, off every road', () => {
    // (v1 rules: the map's baked paths / cut walls)
    const world = baseWorld();
    const b = (world.map.buildings ?? []).find(
      (o) => Math.hypot(o.x - RESTAURANT.x, o.z - RESTAURANT.z) < 1.5,
    );
    expect(b?.id, 'the OSM box under the restaurant').toBe(3974);
    const landmark = world.landmarks.find((l) => l.id === 'vodno-restaurant')!;
    expect(landmark.replaces(b!)).toBe(true);
    // The church's own box and the small shed next to it stay.
    for (const id of [3987, 3991]) {
      const o = (world.map.buildings ?? []).find((q) => q.id === id)!;
      expect(landmark.replaces(o), `building ${id} stays`).toBe(false);
    }
    // The masses' corners and the plaza lie off every road.
    const q = newRoadQuery();
    for (const [lx, lz] of [
      [R1.x0, R1.z0],
      [R3.x1, R3.z0],
      [R3.x1, R3.z1],
      [R2W.x0, R2W.z1],
      [PLAZA.x0, PLAZA.z1],
      [PLAZA.x1, PLAZA.z1],
    ]) {
      const [x, z] = toWorld(RESTAURANT, lx, lz);
      const r = world.road.query(x, z, q);
      if (r.found) expect(r.distance).toBeGreaterThan(r.halfWidth + 3);
    }
    // The parking fills the ground in front: the service road that crossed it is cut at its east edge, no path runs through it.
    const net = world.gen.paths!;
    let roadEnd = Infinity;
    for (const p of net.paths)
      for (let k = 0; k < p.pts.length; k += 2) {
        const [lx, lz] = toLocal(RESTAURANT, p.pts[k], p.pts[k + 1]);
        if (lz > 30 && lz < 45 && lx > PLAZA.x0 - 1 && lx < 60)
          roadEnd = Math.min(roadEnd, lx);
        if (
          lx > PLAZA.x0 &&
          lx < PLAZA.x1 &&
          lz > PLAZA.z0 &&
          lz < plazaSouth(lx)
        )
          throw new Error(`path point (${lx}, ${lz}) lies in the parking`);
      }
    expect(roadEnd).toBeGreaterThan(PLAZA.x1);
    expect(roadEnd).toBeLessThan(PLAZA.x1 + 1);
    // Five tall columns carry the hall's canopy.
    expect(pylonXs()).toHaveLength(5);
    // The gate stands on that road's end: a post on each side and a closed arm that blocks a car.
    const [gx, gzz] = toWorld(RESTAURANT, 37.2, roadZ(37.2));
    const boxes = landmark
      .colliders(world.analytic)
      .filter((c) => c.kind === 'box' && Math.hypot(c.x - gx, c.z - gzz) < 4);
    expect(boxes.length).toBeGreaterThan(0);
    // A car cannot drive through the hall or the back block: collider boxes stand in them.
    for (const [lx, lz] of [
      [20, 8],
      [-15, -11],
    ]) {
      const [cx, cz] = toWorld(RESTAURANT, lx, lz);
      expect(
        landmark
          .colliders(world.analytic)
          .some((c) => c.kind === 'box' && Math.hypot(c.x - cx, c.z - cz) < 22),
      ).toBe(true);
    }
  });

  test('a car can hit the lamps, towers and containers', () => {
    const kinds = (lot: typeof SREDNO) => parkColliders(lot, () => 0).length;
    expect(kinds(SREDNO)).toBeGreaterThan(10);
    expect(kinds(VIDIKOVEC)).toBeGreaterThan(8);
  });

  test('the gazebo stands where OSM has a building: the landmark replaces it', () => {
    const b = (world.map.buildings ?? []).find(
      (o) => Math.hypot(o.x - GAZEBO_BUILDING.x, o.z - GAZEBO_BUILDING.z) < 1.5,
    );
    expect(b).toBeTruthy();
    expect(carParksLandmark.replaces(b!)).toBe(true);
  });

  test('the approach to the Vidikovec has a rusty guard rail on its drop, the climb white edge and centre lines', () => {
    // (the metres of the references, `vodnoBase`'s: on the network map's stage line, longer past the big hairpin,
    // through `stageAlong`)
    const S = stageAlong;
    const rails = (map.barriers ?? []).filter((b) => b.kind === 'guardrail');
    const rusty = rails.filter((b) => b.rusty);
    expect(rusty.length).toBeGreaterThan(0);
    // (three runs with grass-verge gaps between, as on the real road)
    expect(
      rusty
        .filter((b) => b.side === 'right' && b.from! >= 2470 && b.to! <= 2840)
        .map((b) => [b.from, b.to]),
    ).toEqual(
      [
        [2478, 2575],
        [2680, 2715],
        [2775, 2826],
      ].map((r) => r.map(S)),
    );
    // The galvanised rails: between the road and the Vidikovec lot from its grass island's start (two-tier) and the
    // runs the references show (the two by the first crossroad are part rusty, as the street pictures show them).
    expect(
      rails.filter((b) => !b.rusty).map((b) => [b.side, b.from, b.tiers ?? 1]),
    ).toEqual([
      ['right', S(2854), 2],
      ['left', 780, 1],
      ['right', 1322, 2],
      ['right', 1388, 1],
      ['left', S(1668), 2],
      ['right', S(2093), 1],
      ['right', S(3020), 2],
      ['right', S(3095), 1],
      ['right', S(3400), 1],
      ['right', S(3463), 1],
      ['right', S(3715), 2],
    ]);
    // No two rails on one side of the same stretch (a hairpin rail gives way to the referenced one).
    for (const a of rails)
      for (const b of rails)
        if (a !== b && a.side === b.side)
          expect(a.from! < b.to! && a.to! > b.from!).toBe(false);
    // Edge and centre lines all along (the run-up street too), edge lines only where the crossroad's own paint is; the
    // re-laid upper road in fresh asphalt, the old tarmac again past the finish joint (no lines there).
    expect(map.road.texture).toBe('road_tarmac_lines');
    // (through the big hairpin's junction the lines are the landmark's paint, the owner's drawing)
    expect(map.road.sections?.map((s) => [s.texture, s.from])).toEqual([
      ['road_tarmac_plain', WIDE_FROM],
      ['road_tarmac_lines', WIDE_TO],
      ['road_tarmac_new_plain', S(NEW_FROM)],
      ['road_tarmac_new', PAINTED_TO],
      ['road_tarmac_new', S(NEW_JOINT)],
      ['road_tarmac_plain', S(NEW_TO)],
    ]);
    // The big repairs lie on the old road (below the re-laid stretch or past its far joint), on it (not past its edges).
    for (const p of PATCHES) {
      if (p.kind !== 'patch') continue;
      expect(p.to < NEW_FROM || p.from > NEW_TO).toBe(true);
      expect(p.offset + p.width).toBeLessThanOrEqual(5.8);
    }
  });

  test('the road only climbs from the first crossroad to the top, at a steady grade (the references)', () => {
    const r = world.road;
    let fall = 0;
    let steep = 0;
    let prev = r.at(WIDE_TO).y;
    for (let a = WIDE_TO + 5; a <= r.length; a += 5) {
      const y = r.at(a).y;
      fall = Math.max(fall, prev - y);
      // (the network's solved profile follows the v1 line within ~10 cm: 10.3 % at most over 5 m)
      if (y - prev > 0.104 * 5) steep++;
      prev = y;
    }
    // never falls, never steeper than the 10 % cap
    expect(fall).toBeLessThan(0.05);
    expect(steep).toBe(0);
    // the average grade of the real road (5.3 %): START 349 m -> the finish at Sredno Vodno
    const grade = (r.at(FINISH).y - r.at(START).y) / (FINISH - START);
    expect(grade).toBeGreaterThan(0.048);
    expect(grade).toBeLessThan(0.058);
  });

  test('banks stand on one side: no trench (land high on both sides) outside the rock cuts', () => {
    // 7 m past each edge: more than 2.5 m above the road on both sides only where the road crosses a spur.
    let trench = 0;
    for (let a = WIDE_TO; a < FINISH; a += 10) {
      const s = world.road.at(a);
      const up = [1, -1].map((side) => {
        const d = s.halfWidth + 7;
        return (
          world.analytic.height(s.x + side * s.tz * d, s.z - side * s.tx * d) -
          s.y
        );
      });
      if (up[0] > 2.5 && up[1] > 2.5) trench += 10;
    }
    expect(trench).toBeLessThanOrEqual(40);
  });

  test('the service road that merges above the finish ends level with the summit road', () => {
    // (v1 rules: the map's baked paths / cut walls)
    const world = baseWorld();
    const net = world.gen.paths!;
    const near = (x: number, z: number) =>
      net.paths.findIndex((p) =>
        p.pts.some(
          (_, k) =>
            k % 2 === 0 && Math.hypot(p.pts[k] - x, p.pts[k + 1] - z) < 1,
        ),
      );
    const si = near(435.3, -535.1);
    expect(si).toBeGreaterThanOrEqual(0);
    const L = net.lengths[si];
    const e = { x: 0, z: 0 };
    net.pointAt(si, L, e);
    const pq = newPathQuery();
    net.query(e.x, e.z, pq, undefined, (i) => i !== si);
    expect(pq.found).toBe(true);
    expect(
      Math.abs(
        world.gen.pathHeight(si, L) - world.gen.pathHeight(pq.path, pq.along),
      ),
    ).toBeLessThan(0.05);
  });
});

describe('vodno start street and first crossroad', () => {
  const q = newRoadQuery();
  /** The ground `d` m to the right of the stage road's centre at `along` (right of travel = (-tz, tx)). */
  const rightOf = (along: number, d: number) => {
    const s = world.stageRoad.at(along);
    return {
      road: s.y,
      ground: world.analytic.height(s.x - s.tz * d, s.z + s.tx * d),
    };
  };

  test('the road widens to three lanes at the first crossroad and is back to its width after it', () => {
    expect(laneExtra(300)).toBe(0);
    expect(laneExtra(440)).toBeGreaterThan(2.8);
    expect(laneExtra(520)).toBe(0);
    expect(WIDE_FROM).toBeLessThan(WALL_RANGE[0]);
    expect(WIDE_TO).toBeGreaterThan(WALL_RANGE[1]);
  });

  test('the land on the right of the crossroad stands above the road behind its retaining wall', () => {
    for (const along of [410, 440, 470]) {
      const { road, ground } = rightOf(along, 9);
      expect(ground - road, `${along} m`).toBeGreaterThan(BANK - 1);
    }
    // Before and after the wall the right side is not lifted by it.
    expect(rightOf(300, 9).ground - rightOf(300, 9).road).toBeLessThan(3);
    expect(map.road.cutWalls?.range).toEqual(WALL_RANGE);
  });

  test('the crossroad lanes are painted: edge lines, a double centre line on the texture line, a left-turn arrow and a straight arrow', () => {
    // (v1 rules: the map's baked paths / cut walls)
    const world = baseWorld();
    expect(vodnoBase.road.markings).toEqual([
      ...MARKINGS,
      ...CROSSROAD_PAINT,
      ...PATCHES,
      ...JUNCTION_PAINT,
    ]);
    const lines = MARKINGS.flatMap((m) => (m.kind === 'line' ? [m] : []));
    const arrows = MARKINGS.flatMap((m) => (m.kind === 'arrow' ? [m] : []));
    expect(lines.some((m) => m.dash)).toBe(true);
    expect(arrows.some((m) => m.arrow === 'left')).toBe(true);
    expect(arrows.some((m) => m.arrow === 'straight')).toBe(true);
    for (const m of MARKINGS) {
      const [a, b] =
        m.kind === 'line'
          ? [m.from, m.to]
          : m.kind === 'arrow'
            ? [m.at, m.at]
            : [m.from, m.to];
      // Edge and end of the centre line run a few metres over the texture's own lines.
      expect(a).toBeGreaterThanOrEqual(WIDE_FROM - 5);
      expect(b).toBeLessThanOrEqual(WIDE_TO + 5);
    }
    // The paint meets the road texture's own lines: the double line is centred on the centre line of the road before
    // it, and the edge lines are as far in as the texture's (5% in from a ribbon 4% wider than the road).
    const before = world.stageRoad.at(WIDE_FROM - 1).halfWidth * 2;
    const double = lines.filter(
      (m) => m.from === WIDE_FROM && m.width === 0.13,
    );
    expect(double.length).toBe(2);
    expect(
      (double[0].offset + double[1].offset) / 2,
      'centre of the double line',
    ).toBeCloseTo(before / 2, 1);
    const edges = lines.filter((m) => m.offset < 1);
    expect(edges.length).toBeGreaterThan(2);
    for (const e of edges)
      expect(e.offset).toBeCloseTo(0.064 * (before / 2), 2);
    // They start before the widening and end after it, over the texture's own lines.
    expect(Math.min(...edges.map((m) => m.from))).toBeLessThan(WIDE_FROM);
    expect(Math.max(...edges.map((m) => m.to))).toBeGreaterThan(WIDE_TO);
    expect(world.stageRoad.at(WIDE_TO + 1).halfWidth * 2).toBeCloseTo(
      before,
      1,
    );
  });

  test('the left edge line and the centre line stop at the side street; the right edge line runs on', () => {
    const j = world
      .stageJunctions()
      .filter((x) => x.side === 1 && x.along > WIDE_FROM && x.along < WIDE_TO);
    expect(j.length).toBe(1);
    expect(j[0].along).toBeGreaterThan(JUNCTION[0]);
    expect(j[0].along).toBeLessThan(JUNCTION[1]);
    const lines = MARKINGS.flatMap((m) =>
      m.kind === 'line' && !m.dash ? [m] : [],
    );
    const over = (m: { from: number; to: number }) =>
      m.from < JUNCTION[1] && m.to > JUNCTION[0];
    expect(lines.filter((m) => m.edge === 'left' && over(m))).toEqual([]);
    expect(lines.filter((m) => m.edge === 'right' && over(m)).length).toBe(1);
  });

  test('the retaining wall is solid: boxes along its face, on the right of the road, between the road edge and the land', () => {
    expect(map.road.cutWalls?.solid).toBe(true);
    const boxes = cutWallColliders(world.road, world.gen, map.road);
    expect(boxes.length).toBeGreaterThan(30);
    const q2 = newRoadQuery();
    for (const b of boxes) {
      expect(b.kind).toBe('box');
      const r = world.road.query(b.x, b.z, q2);
      expect(r.found).toBe(true);
      expect(r.along).toBeGreaterThan(WALL_RANGE[0] - 6);
      expect(r.along).toBeLessThan(WALL_RANGE[1] + 6);
      // On the right (lateral < 0) and past the road edge, not out in the land.
      expect(r.lateral).toBeLessThan(0);
      expect(r.distance - r.halfWidth).toBeGreaterThan(0.3);
      expect(r.distance - r.halfWidth).toBeLessThan(4.5);
    }
  });

  test('no pit at the big hairpin junction: a point on its outline lies level with the land round it', () => {
    const h = (x: number, z: number) => world.gen.height(x, z);
    for (const [x, z] of [
      [2169, -67],
      [2173, -54],
    ])
      expect(Math.abs(h(x, z) - h(x + 0.1, z))).toBeLessThan(0.15);
  });

  test('the graffiti is painted on the retaining wall: its line is the built face, its foot the face foot', () => {
    // (the map as drawn, not `baseWorld()`: its road network moves the wall up to 12 cm, the paint would sink into it)
    const job = cutWallMeshJob(world);
    let r = job.next();
    while (!r.done) r = job.next();
    const face: [number, number, number][] = [];
    r.value!.traverse((o) => {
      const p = (o as Mesh).geometry?.getAttribute('position');
      if (p)
        for (let i = 0; i < p.count; i++)
          face.push([p.getX(i), p.getY(i), p.getZ(i)]);
    });
    for (let i = 0; i < PAINT_LINE.length; i += 3) {
      const [x, z, foot] = PAINT_LINE.slice(i, i + 3);
      // The face's lowest point on this line point (the paint floated 0.45 m off a line read in front of the face).
      const on = face.filter((v) => Math.hypot(v[0] - x, v[2] - z) < 0.03);
      expect(on.length).toBeGreaterThan(0);
      expect(Math.abs(Math.min(...on.map((v) => v[1])) - foot)).toBeLessThan(
        0.03,
      );
    }
  });

  test('the Vidikovec retaining wall is solid: boxes along its stone face, on the left, from the face back', () => {
    const wall = map.road.rockCuts!.walls![0];
    const boxes = retainingWallColliders(world.road, world.gen, map.road);
    expect(boxes.length).toBeGreaterThan(40);
    const q2 = newRoadQuery();
    for (const b of boxes) {
      const r = world.road.query(b.x, b.z, q2);
      expect(r.along).toBeGreaterThan(wall.from - 3);
      expect(r.along).toBeLessThan(wall.to + 3);
      // (centre 0.3 m behind the face: the face itself `offset` + 0.3 m past the road edge)
      expect(r.lateral).toBeGreaterThan(0);
      expect(r.distance - r.halfWidth).toBeCloseTo(wall.offset + 0.6, 0);
      // over the stone's top
      expect(b.y + b.h).toBeGreaterThan(world.road.at(r.along).y + 1.5);
    }
  });

  test('the wooden gate stands on the road about 645 m along, past the end of the crossroad wall', () => {
    const r = world.road.query(GATE.x, GATE.z, newRoadQuery());
    expect(r.found).toBe(true);
    expect(r.along).toBeGreaterThan(635);
    expect(r.along).toBeLessThan(655);
    expect(r.distance).toBeLessThan(1);
  });

  test('the trees keep back from the road on the start street and ease in and out', () => {
    const set = map.treeSetback!;
    expect(set.length).toBeGreaterThan(0);
    expect(setbackAt(set, 600)).toBe(8);
    // (none where the woods close over the road)
    expect(setbackAt(set, 830)).toBe(0);
    expect(setbackAt(set, set[0].from - 1)).toBe(0);
    expect(setbackAt(set, set[0].from + 10)).toBeLessThan(8);
  });

  test('the street wall in front of the blocks is one piece along the road, 6-7 m left of its centre', () => {
    const secs = wallSections();
    expect(secs.length).toBeGreaterThan(8);
    secs.forEach((s, i) => {
      expect(s.len).toBeLessThanOrEqual(3.3);
      if (i > 0) {
        expect(
          Math.hypot(s.a[0] - secs[i - 1].b[0], s.a[1] - secs[i - 1].b[1]),
        ).toBeLessThan(0.01);
      }
      const mid = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
      const r = world.road.query(mid[0], mid[1], q);
      expect(r.found).toBe(true);
      const off = r.distance - r.halfWidth;
      expect(off, `section ${i}`).toBeGreaterThan(2.5);
      expect(off, `section ${i}`).toBeLessThan(5);
    });
  });

  test('the corner house stands level: its footprint is flat, not buried in the slope', () => {
    const { x, z, w, d, angle } = CORNER_HOUSE;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const ys = (
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
        [0, 0],
      ] as const
    ).map(([u, v]) =>
      world.analytic.height(
        x + u * w * 0.5 * c - v * d * 0.5 * s,
        z + u * w * 0.5 * s + v * d * 0.5 * c,
      ),
    );
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.4);
  });
});

describe('vodno skyline', () => {
  const area = (pts: number[]): number => {
    let a = 0;
    for (let i = 0; i < pts.length; i += 2) {
      const j = (i + 2) % pts.length;
      a += pts[i] * pts[j + 1] - pts[j] * pts[i + 1];
    }
    return Math.abs(a / 2);
  };
  const centre = (pts: number[]): [number, number] => {
    let x = 0;
    let z = 0;
    for (let i = 0; i < pts.length; i += 2) {
      x += pts[i];
      z += pts[i + 1];
    }
    return [(x * 2) / pts.length, (z * 2) / pts.length];
  };

  test('every building is a real footprint beyond the baked box, with a height and floors', () => {
    const b = map.bounds;
    for (const s of SKYLINE) {
      expect(s.footprint.length, s.name).toBeGreaterThanOrEqual(8);
      expect(area(s.footprint), s.name).toBeGreaterThan(300);
      expect(s.height, s.name).toBeGreaterThan(5);
      const [x, z] = centre(s.footprint);
      const outside = x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ;
      expect(outside, `${s.name} stands outside the baked box`).toBe(true);
    }
  });

  test('the towers stand where Wikipedia puts them: Cevahir Sky City and the MRT tower', () => {
    const at = (name: string, lat: number, lon: number, tol: number) => {
      const s = SKYLINE.find((b) => b.name === name)!;
      const [x, z] = centre(s.footprint);
      const q = geoToWorld(map.geo!, lat, lon);
      expect(Math.hypot(x - q.x, z - q.z), name).toBeLessThan(tol);
    };
    at('Cevahir tower B', 41.97972, 21.46611, 160);
    at('MRT tower', 41.9972, 21.4447, 60);
    const heights = SKYLINE.filter((b) => b.name?.startsWith('Cevahir tower'));
    expect(heights.length).toBe(4);
    for (const t of heights) expect(t.floors).toBe(42);
    const mrt = SKYLINE.find((b) => b.name === 'MRT tower')!;
    expect(mrt.height).toBe(70);
    expect(mrt.floors).toBe(25);
  });
});
