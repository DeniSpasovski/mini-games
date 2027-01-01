import {
  BoxGeometry,
  BufferAttribute,
  Euler,
  Matrix4,
  type Group,
  Vector3,
} from 'three';
import { Noise2D, smoothstep } from '../../../../../shared/noise';
import { hash3 } from '../../../../../shared/rng';
import type { StaticCollider } from '../../../physics/types';
import type { TerrainSampler } from '../../../world/heightfield';
import type { Landmark } from '../../../world/landmarks';
import type { ScatterInstance } from '../../../world/scatter';
import type { World } from '../../../world/world';
import { newRoadQuery, Road } from '../../../world/road';
import { Local } from '../../ajvatovci/hilltop/build/shapes';
import { Bucket } from '../../ajvatovci/start-row/build/kit';
import type { MapDef, MapFeaturePoint, MapFeatures } from '../../shared/types';
import {
  cylinderCollider,
  placeAt,
  turnedBoxCollider,
  type V2,
  type V3,
} from './common';
import {
  bench,
  bin,
  bollard,
  gazebo,
  logRail,
  picnicTable,
  post,
  strut,
  WOOD,
  woodBoard,
} from './park';
import type { Site } from './sites';
import { GATES, ROAD_LINES, ROAD_POINTS } from '../road-lines';
import { stageAlong } from '../hairpin-line';

/**
 * Park furniture and barriers OSM maps along the stage (`MapDef.features`, baked by scripts/realmap/features.py): picnic
 * tables, benches and viewpoint benches, timber shelters, notice boards, guideposts, drinking
 * fountains, springs, bins, lift gates / gates / blocks / bollards across the ways, fences and walls (the Vodno park kit,
 * merged per 200 m tile). Whatever a hand-built landmark already models is skipped (`others` occupy it). Seats face
 * downhill (the view), boards the nearest road, gates lie across the way they close. Gates, blocks, shelters and walls
 * near the stage road are solid; seats and tables get the library colliders; nothing stands on a road.
 */

/** Colliders only within this distance of the stage road (m). */
const REACH = 40;
/** Merged mesh tiles (m). */
const TILE = 200;
const GATE_RED = '#c8262a';
const GATE_WHITE = '#ecebe6';
const ARM_DARK = '#33322f';
const STEEL = '#6d7378';
const STONE = '#cfc6b4';
/** The start street's split-face blocks (a few shades of tan), their mortar, the caps; the iron and the timber on them. */
const TAN_BLOCKS = ['#ab9273', '#a28969', '#b29979', '#9c8263'];
const TAN_MORTAR = '#8a7a61';
const TAN_CAP = '#b7a080';
const IRON = '#1d1f21';
const DARK_TIMBER = '#4b2f1d';
const CONCRETE = '#c9c6bf';
const LOG_BROWN = '#5e3a20';
/** A white-painted border stone (linear colours over the limestone scan): old paint, the stone where it has gone, soil and moss. */
const OLD_PAINT = [2.7, 2.75, 2.75];
const BARE_STONE = [1.05, 1.02, 0.95];
const STONE_SOIL = [0.62, 0.48, 0.3];
const STONE_MOSS = [0.5, 0.6, 0.24];
const stoneNoise = new Noise2D(4127);
/** Half width of a way a gate / block closes (m): the side roads and tracks here are 3-4 m wide. */
const WAY_HALF = 2.2;

interface Placed {
  kind: string;
  x: number;
  z: number;
  /** Piece yaw (three.js, about Y). */
  yaw: number;
  /** Area kept clear of scatter (m). */
  r: number;
}

/**
 * A border stone by the road, painted white long ago: a rough block (~0.5 x 0.35 x 0.3 m), each its own size, turn and
 * tilt, the corners rounded off; the paint worn through in patches and along the top edges, soil splashed up its foot,
 * moss on some. `y` = the ground, `m` = its place, `seed` = its own.
 */
function borderStone(l: Local, y: number, m: Matrix4, seed: number): void {
  const u = (k: number) => (hash3(seed, k, 3, 17) % 1000) / 1000;
  const [w, h, d] = [0.42 + 0.14 * u(1), 0.36 + 0.12 * u(2), 0.28 + 0.1 * u(3)];
  const g = new BoxGeometry(w, h, d, 6, 5, 4);
  const p = g.attributes.position;
  const nrm = g.attributes.normal;
  const uv = g.attributes.uv;
  const col = new Float32Array(p.count * 3);
  const noise = (a: number, b: number, k: number) =>
    stoneNoise.noise2(a + seed * 0.013, b + k * 19.7);
  const wear = 0.15 + 0.35 * u(4);
  const moss = u(5) < 0.4 ? 0.8 : 0.25;
  const soil = 0.1 + 0.08 * u(6);
  for (let i = 0; i < p.count; i++) {
    const [x, v, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    // How far out it is on each axis (0..1): two near 1 = an edge, three = a corner.
    const [ax, ay, az] = [x / (w / 2), v / (h / 2), z / (d / 2)].map(Math.abs);
    const edge = ax * ay * az + Math.max(ax * ay, ay * az, ax * az) ** 6;
    const k = 1 - 0.07 * edge + 0.05 * noise(x * 5 + z * 3, v * 5 - z * 4, 1);
    p.setXYZ(i, x * k, v * k, z * k);
    // (the ground line lies 0.12 m up the block)
    const up = v + h / 2 - 0.12;
    const [s, t] = [x * 9 + z * 7, v * 9 - z * 5];
    const bare = smoothstep(
      0.86 - wear,
      0.98 - wear,
      0.5 + 0.5 * noise(s, t, 2) + 0.22 * Math.min(1, edge),
    );
    const foot = 1 - smoothstep(0, soil, up + 0.06 * noise(s, z * 6, 3));
    const green =
      moss *
      smoothstep(0.1, 0.5, noise(s * 0.6, t * 0.6, 4)) *
      (up < 0.2 ? 1 : 0.5);
    const value = 0.86 + 0.14 * noise(s * 1.7, t * 1.7, 5);
    for (let c = 0; c < 3; c++) {
      let q = OLD_PAINT[c] + (BARE_STONE[c] - OLD_PAINT[c]) * bare;
      q += (STONE_MOSS[c] - q) * green * 0.7;
      q += (STONE_SOIL[c] - q) * foot * 0.85;
      col[i * 3 + c] = q * value;
    }
    // (the scan by metres, turned per stone)
    const flat = Math.abs(nrm.getY(i)) > 0.5;
    uv.setXY(
      i,
      (Math.abs(nrm.getX(i)) > 0.5 ? z : x) + u(7) * 5,
      (flat ? z : v) + u(8) * 5,
    );
  }
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.computeVertexNormals();
  const own = new Matrix4()
    .makeRotationFromEuler(
      new Euler(
        (u(9) - 0.5) * 0.14,
        (u(10) - 0.5) * 0.35,
        (u(11) - 0.5) * 0.16,
      ),
    )
    .setPosition(0, y - 0.12 + h / 2, 0);
  l.add('limestone', g, '#ffffff', m.clone().multiply(own));
}

/** Downhill direction at (x, z) as a piece yaw facing it (+z of the piece). */
function downhillYaw(
  g: (x: number, z: number) => number,
  x: number,
  z: number,
): number {
  const dx = g(x - 2, z) - g(x + 2, z);
  const dz = g(x, z - 2) - g(x, z + 2);
  return Math.atan2(dx, dz);
}

const RADIUS: Record<string, number> = {
  picnic_table: 2,
  bench: 1.4,
  viewpoint: 1.6,
  shelter: 3.4,
  board: 1.2,
  guidepost: 0.6,
  drinking_water: 0.9,
  spring: 1,
  waste_basket: 0.5,
  lift_gate: 0.6,
  barrier_arm: 0.6,
  gate: 0.6,
  block: 1,
  bollard: 0.3,
  tree: 0.5,
  sign_direction: 0.9,
  sign_info: 0.6,
  kiosk: 1.6,
  concrete_block: 0.8,
  timber_bollard: 0.2,
  border_stone: 0.3,
};

/** The largest `RADIUS` and the cell size (m) of the grid `occupies` looks the spots up in. */
const MAX_RADIUS = Math.max(...Object.values(RADIUS));
const CELL = 16;
const cellKey = (cx: number, cz: number): number =>
  (cx + 32768) * 65536 + (cz + 32768);

export function osmFeaturesLandmark(map: MapDef, others: Landmark[]): Landmark {
  const f = map.features ?? { points: [], lines: [] };
  const taken = (x: number, z: number): boolean =>
    others.some((l) => l.occupies(x, z, 2));
  const points = f.points.filter(
    ([kind, x, z]) => RADIUS[kind] !== undefined && !taken(x, z),
  );
  const lines = f.lines.filter(
    (l) =>
      (l.kind === 'fence' || l.kind === 'wall') &&
      !taken(l.pts[0], l.pts[1]) &&
      !taken(l.pts[l.pts.length - 2], l.pts[l.pts.length - 1]),
  );
  // The stage road (plan only: lateral queries need no heights): boards face it, colliders stay near it, and a
  // feature OSM puts on its verge steps back off it.
  let road: Road | undefined;
  // (road-lines.ts measures along `vodnoBase`'s road: on the network map's stage line, the same places)
  const along = map.network ? stageAlong : (a: number) => a;
  const rq = newRoadQuery();
  const edge = (x: number, z: number) => {
    road ??= new Road(map.road, () => 0);
    road.query(x, z, rq);
    return rq;
  };
  const nearest = (
    x: number,
    z: number,
  ): { x: number; z: number; d: number } => {
    const q = edge(x, z);
    if (!q.found) return { x, z, d: Infinity };
    const p = road!.at(q.along);
    return { x: p.x, z: p.z, d: Math.abs(q.distance) - q.halfWidth };
  };
  // The fences and walls OSM lacks, along the stage road (road-lines.ts), as feature lines: a point every 2 m.
  type Line = MapFeatures['lines'][number];
  let lineList: Line[] | undefined;
  const allLines = (): Line[] =>
    (lineList ??= [
      ...lines,
      ...ROAD_LINES.map((r, i): Line => {
        road ??= new Road(map.road, () => 0);
        const side = r.side === 'left' ? 1 : -1;
        const pts: number[] = [];
        for (let a = r.from; ; a = Math.min(r.to, a + 2)) {
          const p = road.at(along(a));
          const lat = side * (p.halfWidth + r.offset);
          pts.push(p.x + p.tz * lat, p.z - p.tx * lat);
          if (a >= r.to) break;
        }
        return { kind: r.kind, pts, id: -1 - i, type: r.type };
      }),
    ]);
  // Where each feature stands: off the verge, at least 1.5 m clear of the road edge (a point mapped on its line).
  let spotList: [number, number][] | undefined;
  const spots = (): [number, number][] =>
    (spotList ??= points.map(([kind, x, z]) => {
      const clear = map.road.shoulder + 1.5 + RADIUS[kind];
      const n = nearest(x, z);
      if (!(n.d < clear && n.d > -10)) return [x, z];
      const L = Math.hypot(x - n.x, z - n.z) || 1;
      const push = clear - n.d;
      return [x + ((x - n.x) / L) * push, z + ((z - n.z) / L) * push];
    }));
  // A spot pushed off the verge, or a road-side board, that lands on a cut face or fill bank steps back to the level
  // ground at the verge (never onto the road); one that finds none, or a board under a cut face, is left out.
  const level = (
    g: (x: number, z: number) => number,
    i: number,
  ): [number, number] | undefined => {
    const [kind, ox, oz] = points[i];
    let [x, z] = spots()[i];
    const n = nearest(x, z);
    const roadside = (kind === 'board' || kind === 'guidepost') && n.d < 12;
    if (x === ox && z === oz && !roadside) return [x, z];
    const y0 = g(n.x, n.z);
    const L = Math.hypot(x - n.x, z - n.z) || 1;
    const [ux, uz] = [(x - n.x) / L, (z - n.z) / L];
    for (let d = n.d; Math.abs(g(x, z) - y0) > 0.8; d -= 0.25) {
      if (d < map.road.shoulder + 0.3 + RADIUS[kind] * 0.5) return undefined;
      x -= ux * 0.25;
      z -= uz * 0.25;
    }
    // a board at the foot of a cut face would stand in the rock
    if (roadside && g(x + ux * 1.5, z + uz * 1.5) - g(x, z) > 0.8)
      return undefined;
    return [x, z];
  };
  // The pieces OSM lacks along the stage road (road-lines.ts): where they are listed, facing the road.
  const roadPlaced = (): Placed[] => {
    road ??= new Road(map.road, () => 0);
    const r = road;
    return ROAD_POINTS.flatMap((pt) => {
      const out: Placed[] = [];
      const side = pt.side === 'left' ? 1 : -1;
      for (let a = pt.at; a <= (pt.to ?? pt.at) + 1e-6; a += pt.every ?? 1) {
        const p = r.at(along(a));
        const lat = side * (p.halfWidth + pt.offset);
        const x = p.x + p.tz * lat;
        const z = p.z - p.tx * lat;
        // +z of the piece towards the road
        const yaw = Math.atan2(p.x - x, p.z - z);
        out.push({ kind: pt.kind, x, z, yaw, r: RADIUS[pt.kind] });
      }
      return out;
    });
  };
  // Yaws need the ground: set on first use (pure: the analytic ground every caller passes is the same).
  let placed: Placed[] | undefined;
  const place = (g: (x: number, z: number) => number): Placed[] =>
    (placed ??= [
      ...roadPlaced(),
      ...GATES.map(({ kind, x, z, way: [tx, tz] }) => ({
        kind,
        x,
        z,
        // across the way: the piece's +x runs across it
        yaw: Math.atan2(-tx, -tz),
        r: RADIUS[kind],
      })),
      ...points.flatMap(([kind, , , wayYaw]: MapFeaturePoint, i) => {
        const spot = level(g, i);
        if (!spot) return [];
        const [x, z] = spot;
        let yaw = downhillYaw(g, x, z);
        if (kind === 'lift_gate' || kind === 'gate' || kind === 'block')
          // across the way: the piece's +x runs across it
          yaw = -(wayYaw + Math.PI / 2);
        else if (kind === 'board' || kind === 'guidepost') {
          const p = nearest(x, z);
          yaw = Math.atan2(p.x - x, p.z - z);
        }
        return [{ kind, x, z, yaw, r: RADIUS[kind] }];
      }),
    ]);

  // Spot indices by grid cell: scatter asks for every candidate (grass included).
  let cells: Map<number, number[]> | undefined;
  const spotCells = (): Map<number, number[]> => {
    if (cells) return cells;
    cells = new Map();
    spots().forEach(([px, pz], i) => {
      const k = cellKey(Math.floor(px / CELL), Math.floor(pz / CELL));
      const list = cells!.get(k);
      if (list) list.push(i);
      else cells!.set(k, [i]);
    });
    return cells;
  };

  return {
    id: 'vodno-osm-features',
    occupies: (x, z, margin) => {
      const grid = spotCells();
      const all = spots();
      const reach = MAX_RADIUS + margin;
      const cx1 = Math.floor((x + reach) / CELL);
      const cz1 = Math.floor((z + reach) / CELL);
      for (let cz = Math.floor((z - reach) / CELL); cz <= cz1; cz++)
        for (let cx = Math.floor((x - reach) / CELL); cx <= cx1; cx++) {
          const list = grid.get(cellKey(cx, cz));
          if (!list) continue;
          for (const i of list)
            if (
              Math.hypot(x - all[i][0], z - all[i][1]) <
              RADIUS[points[i][0]] + margin
            )
              return true;
        }
      return false;
    },
    // (OSM's shelters are buildings there too: a baked box on one is the shelter this draws)
    replaces: (b) =>
      points.some(
        ([kind, x, z]) =>
          kind === 'shelter' && Math.abs(x - b.x) < 2 && Math.abs(z - b.z) < 2,
      ),
    colliders(ground: TerrainSampler): StaticCollider[] {
      const out: StaticCollider[] = [];
      for (const p of place((x, z) => ground.height(x, z))) {
        if (nearest(p.x, p.z).d > REACH) continue;
        const site: Site = { x: p.x, z: p.z, yaw: 0 };
        const y = ground.height(p.x, p.z) - 0.5;
        if (
          p.kind === 'lift_gate' ||
          p.kind === 'barrier_arm' ||
          p.kind === 'gate' ||
          p.kind === 'block'
        )
          out.push(
            turnedBoxCollider(site, 0, 0, -p.yaw, WAY_HALF + 0.3, 0.25, y, 1.6),
          );
        else if (p.kind === 'shelter')
          out.push(cylinderCollider(site, 0, 0, y, 2.3, 3));
        else if (p.kind === 'drinking_water' || p.kind === 'spring')
          out.push(cylinderCollider(site, 0, 0, y, 0.5, 1.4));
        else if (p.kind === 'board')
          out.push(cylinderCollider(site, 0, 0, y, 0.9, 3));
        else if (p.kind === 'sign_direction' || p.kind === 'sign_info')
          out.push(cylinderCollider(site, 0, 0, y, 0.25, 3));
        else if (p.kind === 'kiosk')
          out.push(turnedBoxCollider(site, 0, 0, -p.yaw, 1.15, 1.15, y, 2.8));
        else if (p.kind === 'concrete_block')
          out.push(turnedBoxCollider(site, 0, 0, -p.yaw, 0.7, 0.45, y, 1.3));
        else if (p.kind === 'timber_bollard')
          out.push(cylinderCollider(site, 0, 0, y, 0.1, 1.2));
        else if (p.kind === 'border_stone')
          out.push(turnedBoxCollider(site, 0, 0, -p.yaw, 0.25, 0.18, y, 0.85));
        else if (p.kind === 'picnic_table')
          out.push(cylinderCollider(site, 0, 0, y, 1.05, 1.3));
        else if (p.kind === 'bench' || p.kind === 'viewpoint')
          out.push(cylinderCollider(site, 0, 0, y, 0.85, 1.1));
      }
      // fences and walls near the stage road: a thin box per segment
      for (const line of allLines())
        for (let i = 0; i + 3 < line.pts.length; i += 2) {
          const [ax, az, bx, bz] = line.pts.slice(i, i + 4);
          const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.2 || nearest(x, z).d > REACH) continue;
          const hx = len / 2 + 0.05;
          const hz = line.kind === 'wall' ? 0.25 : 0.1;
          out.push({
            kind: 'box',
            x,
            z,
            y: Math.min(ground.height(ax, az), ground.height(bx, bz)) - 0.3,
            h: line.kind === 'wall' ? 1.15 : 1.3,
            hx,
            hz,
            rot: -Math.atan2(bz - az, bx - ax),
            r: Math.hypot(hx, hz),
          });
        }
      return out;
    },
    // Single trees OSM maps that the canopy height model's real trees miss (seats and tables are the park kit's,
    // merged like the rest: the library's need the `village` model chunk). The tree stage sets variant and size.
    instances: (ground: TerrainSampler): ScatterInstance[] =>
      points
        .map((p, i) => [p[0], ...spots()[i]] as const)
        .filter(([kind]) => kind === 'tree')
        .map(([, x, z]) => ({
          asset: 'oak_tree',
          variant: 0,
          x,
          y: ground.height(x, z),
          z,
          rotY: 0,
          scale: 1,
          tiltX: 0,
          tiltZ: 0,
        })),
    *build(world: World): Generator<void, Group> {
      const g = (x: number, z: number) => world.analytic.height(x, z);
      const bucket = new Bucket();
      const at = (x: number, z: number): Local =>
        new Local(
          bucket,
          `f${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`,
          { x, z, yaw: 0 },
          g(x, z),
        );
      for (const p of place(g)) {
        const l = at(p.x, p.z);
        piece(l, p, g);
      }
      yield;
      for (const line of allLines()) {
        const pts: V2[] = [];
        for (let i = 0; i + 1 < line.pts.length; i += 2)
          pts.push([line.pts[i], line.pts[i + 1]]);
        const l = at(pts[0][0], pts[0][1]);
        const loc = pts.map(([x, z]) => [x - l.site.x, z - l.site.z] as V2);
        const yAt = (x: number, z: number) =>
          g(x + l.site.x, z + l.site.z) - l.baseY;
        if (line.type === 'picket' || line.type === 'rails')
          blockWall(l, loc, yAt, line.type);
        else if (line.type === 'gate') ironGate(l, loc, yAt);
        else if (line.kind === 'wall') {
          // the wall follows the ground from point to point (its top sloped with the road, no steps)
          for (let i = 0; i + 1 < loc.length; i++) {
            const [a, b] = [loc[i], loc[i + 1]];
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (len < 0.01) continue;
            const [ya, yb] = [yAt(...a), yAt(...b)];
            const mid = (ya + yb) / 2;
            l.box(
              'drystone',
              [-len / 2 - 0.02, -0.3, -0.25],
              // (every other piece a few mm taller: their tops never fight where two pieces lap at a corner)
              [len / 2 + 0.02, 0.85 + (i % 2) * 0.006, 0.25],
              STONE,
              placeAt(
                (a[0] + b[0]) / 2,
                mid,
                (a[1] + b[1]) / 2,
                -Math.atan2(b[1] - a[1], b[0] - a[0]),
              ).multiply(
                new Matrix4().makeShear((yb - ya) / len, 0, 0, 0, 0, 0),
              ),
            );
          }
        } else if (line.type === 'metal') fenceRun(l, loc, yAt);
        else if (line.type === 'chain' || line.type === 'rusty')
          meshFence(l, loc, yAt, line.type === 'rusty');
        else logRail(l, loc, yAt, 1.1, line.type === 'log');
      }
      yield;
      return bucket.build('vodno-osm-features');
    },
  };
}

/** The blocks' length and course height, the wall's height under its iron / timber, that part's height (m). */
const BLOCK = { l: 0.42, h: 0.2 };
const BLOCK_WALL_H = 1.1;
const BLOCK_TOP_H = 0.85;
/** Pillar to pillar (m). */
const BLOCK_PANEL = 2.8;

/**
 * The start street's garden wall along a polyline (local, in the road's direction, the road on its right): tan
 * split-face blocks in panels that step with the ground, a square pillar at every joint, and black iron bars
 * (`picket`) or three dark timber rails (`rails`) on top.
 */
function blockWall(
  l: Local,
  pts: V2[],
  yAt: (x: number, z: number) => number,
  top: 'picket' | 'rails',
): void {
  const joints = evenPoints(pts, BLOCK_PANEL);
  const ys = joints.map(([x, z]) => yAt(x, z));
  const tops = ys.slice(1).map((y, i) => Math.max(y, ys[i]) + BLOCK_WALL_H);
  // only the faces that show: the wall has thousands of blocks and bars, the rest of a box is hidden in it
  const quad = (
    key: 'render' | 'metal',
    m: Matrix4,
    corners: V3[],
    normal: V3,
    color: string,
  ): void => {
    const at = (p: V3): V3 => new Vector3(...p).applyMatrix4(m).toArray();
    l.fan(
      key,
      corners.map(at),
      color,
      new Vector3(...normal).transformDirection(m).toArray(),
      (p) => [p[0] + p[2], p[1]],
    );
  };
  // (the garden's side is one plain face: nobody sees its blocks)
  // one block, its faces a little proud or shy of the wall (split stone)
  const stone = (seed: number, t: number): { d: number; color: string } => {
    const h = hash3(seed, 5, 1, 29);
    return { d: t + (h % 7) * 0.002, color: TAN_BLOCKS[h % 4] };
  };
  tops.forEach((y1, i) => {
    const [ax, az] = joints[i];
    const [bx, bz] = joints[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const m = placeAt(ax, 0, az, -Math.atan2(bz - az, bx - ax));
    const y0 = Math.min(ys[i], ys[i + 1]) - 0.3;
    l.box('render', [0, y0, -0.12], [len, y1 - 0.08, 0.12], TAN_MORTAR, m);
    l.box('render', [0, y1 - 0.08, -0.19], [len, y1, 0.19], TAN_CAP, m);
    quad(
      'render',
      m,
      [
        [0, y0, -0.14],
        [len, y0, -0.14],
        [len, y1 - 0.08, -0.14],
        [0, y1 - 0.08, -0.14],
      ],
      [0, 0, -1],
      TAN_BLOCKS[0],
    );
    const ground = Math.min(ys[i], ys[i + 1]);
    for (let c = 0; y1 - 0.08 - c * BLOCK.h > ground + 0.05; c++) {
      const hi = y1 - 0.08 - c * BLOCK.h;
      const lo = hi - BLOCK.h + 0.015;
      for (let x = c % 2 ? -BLOCK.l / 2 : 0; x < len; x += BLOCK.l) {
        const x0 = Math.max(0, x);
        const x1 = Math.min(len, x + BLOCK.l - 0.015);
        const k = i * 977 + c * 31 + Math.round(x / BLOCK.l);
        const { d, color } = stone(k, 0.14);
        quad(
          'render',
          m,
          [
            [x0, lo, d],
            [x1, lo, d],
            [x1, hi, d],
            [x0, hi, d],
          ],
          [0, 0, 1],
          color,
        );
      }
    }
    if (top === 'rails')
      for (const h of [0.12, 0.38, 0.64])
        l.box(
          'paint',
          [0.2, y1 + h, -0.025],
          [len - 0.2, y1 + h + 0.1, 0.025],
          DARK_TIMBER,
          m,
        );
    else {
      for (const h of [0.1, 0.68])
        l.box(
          'metal',
          [0.2, y1 + h, -0.015],
          [len - 0.2, y1 + h + 0.03, 0.015],
          IRON,
          m,
        );
      const bars = Math.floor((len - 0.45) / 0.13);
      for (let k = 0; k <= bars; k++) {
        const x = 0.24 + (k * (len - 0.48)) / Math.max(1, bars);
        const [w0, w1, up] = [x - 0.01, x + 0.01, y1 + BLOCK_TOP_H];
        for (const [x0, z0, x1, z1, nx, nz] of [
          [w0, 0.01, w1, 0.01, 0, 1],
          [w1, -0.01, w0, -0.01, 0, -1],
          [w1, 0.01, w1, -0.01, 1, 0],
          [w0, -0.01, w0, 0.01, -1, 0],
        ])
          quad(
            'metal',
            m,
            [
              [x0, y1, z0],
              [x1, y1, z1],
              [x1, up, z1],
              [x0, up, z0],
            ],
            [nx, 0, nz],
            IRON,
          );
      }
    }
  });
  joints.forEach(([x, z], i) => {
    const [ax, az] = joints[Math.max(0, i - 1)];
    const [bx, bz] = joints[Math.min(joints.length - 1, i + 1)];
    const m = placeAt(x, 0, z, -Math.atan2(bz - az, bx - ax));
    const before = tops[i - 1] ?? tops[i];
    const after = tops[i] ?? tops[i - 1];
    const up = Math.max(before, after) + BLOCK_TOP_H + 0.08;
    const y0 = ys[i] - 0.3;
    for (let c = 0; up - c * BLOCK.h > ys[i] + 0.05; c++) {
      const hi = up - c * BLOCK.h;
      const { d, color } = stone(i * 613 + c, 0.205);
      l.box(
        'render',
        [-0.21, hi - BLOCK.h + 0.012, -d],
        [0.21, hi, d],
        color,
        m,
      );
    }
    l.box('render', [-0.19, y0, -0.19], [0.19, up, 0.19], TAN_MORTAR, m);
    l.box('render', [-0.26, up, -0.26], [0.26, up + 0.09, 0.26], TAN_CAP, m);
  });
}

/** A closed driveway gate between two of the wall's pillars: two leaves of black iron bars in a frame. */
function ironGate(
  l: Local,
  pts: V2[],
  yAt: (x: number, z: number) => number,
): void {
  const [ax, az] = pts[0];
  const [bx, bz] = pts[pts.length - 1];
  const len = Math.hypot(bx - ax, bz - az);
  const m = placeAt(ax, 0, az, -Math.atan2(bz - az, bx - ax));
  const at = (x: number): number =>
    yAt(ax + ((bx - ax) * x) / len, az + ((bz - az) * x) / len);
  for (const [x0, x1] of [
    [0.3, len / 2 - 0.02],
    [len / 2 + 0.02, len - 0.3],
  ]) {
    const top = Math.max(at(x0), at(x1)) + 1.8;
    const foot = (x: number): number => at(x) + 0.12;
    const bars = Math.round((x1 - x0) / 0.14);
    for (let k = 0; k <= bars; k++) {
      const x = x0 + ((x1 - x0) * k) / bars;
      const t = k === 0 || k === bars ? 0.03 : 0.012;
      l.box(
        'metal',
        [x - t, foot(x), -t],
        [x + t, top + (k % bars === 0 ? 0 : 0.14), t],
        IRON,
        m,
      );
    }
    for (const up of [0, -0.3])
      l.box(
        'metal',
        [x0, top + up - 0.05, -0.025],
        [x1, top + up, 0.025],
        IRON,
        m,
      );
    strut(
      l,
      ...([
        [x0, foot(x0) + 0.1],
        [x1, foot(x1) + 0.1],
      ].map(([x, y]) => {
        const [wx, wz] = [
          ax + ((bx - ax) * x) / len,
          az + ((bz - az) * x) / len,
        ];
        return [wx, y, wz];
      }) as [V3, V3]),
      0.05,
      'metal',
      IRON,
    );
  }
}

/** Points along a polyline cut into equal steps of about `step` m. */
function evenPoints(pts: V2[], step: number): V2[] {
  const at = [0];
  for (let i = 1; i < pts.length; i++)
    at.push(
      at[i - 1] +
        Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]),
    );
  const length = at[at.length - 1];
  const n = Math.max(1, Math.round(length / step));
  return Array.from({ length: n + 1 }, (_, k): V2 => {
    const d = (length * k) / n;
    let i = 1;
    while (i < at.length - 1 && at[i] < d) i++;
    const t = (d - at[i - 1]) / Math.max(1e-6, at[i] - at[i - 1]);
    return [
      pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t,
      pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t,
    ];
  });
}

/** A post-and-tube steel fence along a polyline (local): posts every 2.5 m, top and middle tubes. */
function fenceRun(
  l: Local,
  pts: V2[],
  yAt: (x: number, z: number) => number,
): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 2.5));
    for (let k = 0; k < n; k++) {
      const t0 = k / n;
      const t1 = (k + 1) / n;
      const p0: V2 = [ax + (bx - ax) * t0, az + (bz - az) * t0];
      const p1: V2 = [ax + (bx - ax) * t1, az + (bz - az) * t1];
      const y0 = yAt(...p0);
      const y1 = yAt(...p1);
      post(l, p0[0], p0[1], y0 - 0.3, y0 + 1.3, 0.06, 'metal', STEEL);
      // the rails straight from post to post, following the ground
      for (const h of [0.57, 1.27])
        strut(
          l,
          [p0[0], y0 + h, p0[1]],
          [p1[0], y1 + h, p1[1]],
          0.04,
          'metal',
          STEEL,
        );
    }
    const [ex, ez] = pts[i + 1];
    if (i + 2 === pts.length)
      post(
        l,
        ex,
        ez,
        yAt(ex, ez) - 0.3,
        yAt(ex, ez) + 1.3,
        0.06,
        'metal',
        STEEL,
      );
  }
}

/**
 * A wire fence along a polyline (local, in the road's direction, the road on its right): posts every 2.5 m, chain-link
 * between them following the ground, a top wire. `rusty`: an old building site's fence on rusty posts, each post's top
 * bent towards the road carrying two strands of barbed wire.
 */
function meshFence(
  l: Local,
  pts: V2[],
  yAt: (x: number, z: number) => number,
  rusty: boolean,
): void {
  const H = 1.9;
  const POST = rusty ? '#7c4a30' : '#3f6d52';
  const WIRE = rusty ? '#9a6b4f' : '#8d9397';
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    // (towards the road: the right of the line's direction)
    const [rx, rz] = [-(bz - az) / len, (bx - ax) / len];
    const n = Math.max(1, Math.round(len / 2.5));
    for (let k = 0; k <= n; k++) {
      if (k === n && i + 2 < pts.length) break;
      const t = k / n;
      const p: V2 = [ax + (bx - ax) * t, az + (bz - az) * t];
      const y = yAt(...p);
      post(l, p[0], p[1], y - 0.3, y + H, 0.06, 'metal', POST);
      if (rusty)
        strut(
          l,
          [p[0], y + H - 0.02, p[1]],
          [p[0] + rx * 0.4, y + H + 0.4, p[1] + rz * 0.4],
          0.04,
          'metal',
          POST,
        );
      if (k === n) break;
      const q: V2 = [
        ax + (bx - ax) * ((k + 1) / n),
        az + (bz - az) * ((k + 1) / n),
      ];
      const yq = yAt(...q);
      const L = len / n;
      const yaw = -Math.atan2(q[1] - p[1], q[0] - p[0]);
      const at = placeAt(
        (p[0] + q[0]) / 2,
        (y + yq) / 2,
        (p[1] + q[1]) / 2,
        yaw,
      ).multiply(new Matrix4().makeShear((yq - y) / L, 0, 0, 0, 0, 0));
      l.box('fence', [-L / 2, 0.05, -0.01], [L / 2, H - 0.05, 0.01], WIRE, at);
      strut(
        l,
        [p[0], y + H - 0.04, p[1]],
        [q[0], yq + H - 0.04, q[1]],
        0.02,
        'metal',
        WIRE,
      );
      if (rusty)
        for (const d of [0.22, 0.4])
          strut(
            l,
            [p[0] + rx * d, y + H + d - 0.02, p[1] + rz * d],
            [q[0] + rx * d, yq + H + d - 0.02, q[1] + rz * d],
            0.012,
            'metal',
            WIRE,
          );
    }
  }
}

/** One feature's structure at the frame's origin (`l.site`), base on the lowest ground of its footprint. */
function piece(l: Local, p: Placed, g: (x: number, z: number) => number): void {
  const low = (r: number) =>
    Math.min(
      g(p.x, p.z),
      ...[0, 1, 2, 3, 4, 5].map((k) =>
        g(p.x + r * Math.cos(k * 1.047), p.z + r * Math.sin(k * 1.047)),
      ),
    ) - l.baseY;
  const m = placeAt(0, 0, 0, p.yaw);
  const h = hash3(Math.round(p.x * 10), Math.round(p.z * 10), 3, 977);
  switch (p.kind) {
    case 'shelter':
      gazebo(l, 0, low(2.4) - 0.05, 0, p.yaw, {
        apothem: 2.1,
        roof: h % 2 ? '#4f3423' : '#5d4030',
        tables: 1,
        open: [2, 6],
      });
      break;
    case 'board':
      woodBoard(l, 0, low(0.8), 0, p.yaw, 1.6);
      break;
    case 'picnic_table':
      picnicTable(l, 0, low(1.1), 0, p.yaw);
      break;
    case 'bench':
      // seat facing downhill (+z of the piece), timber like the tables
      bench(l, 0, low(0.9), 0, p.yaw, WOOD);
      break;
    case 'viewpoint':
      // a bench facing the view, a small wooden view board beside it
      bench(l, 0, low(0.9), 0, p.yaw, WOOD);
      woodBoard(l, 1.6, low(1.8), 0, p.yaw, 1);
      break;
    case 'guidepost': {
      const y = low(0.2);
      l.box(
        'paint',
        [-0.06, y - 0.3, -0.06],
        [0.06, y + 2.3, 0.06],
        '#5e3a20',
        m,
      );
      // two blank finger boards (no text), red-white trail stripe
      for (const [k, dir] of [
        [0, 1],
        [1, -1],
      ] as const) {
        const y0 = y + 1.75 - k * 0.3;
        l.box(
          'paint',
          [dir > 0 ? 0.06 : -0.66, y0, -0.02],
          [dir > 0 ? 0.66 : -0.06, y0 + 0.18, 0.02],
          GATE_WHITE,
          m,
        );
        l.box(
          'paint',
          [dir > 0 ? 0.5 : -0.66, y0, -0.025],
          [dir > 0 ? 0.66 : -0.5, y0 + 0.18, 0.025],
          GATE_RED,
          m,
        );
      }
      break;
    }
    case 'drinking_water': {
      const y = low(0.5);
      l.box('drystone', [-0.3, y - 0.2, -0.3], [0.3, y + 1.0, 0.3], STONE, m);
      l.box('drystone', [-0.55, y - 0.2, 0.3], [0.55, y + 0.35, 0.8], STONE, m);
      l.box('metal', [-0.02, y + 0.75, 0.3], [0.02, y + 0.79, 0.5], STEEL, m);
      break;
    }
    case 'spring': {
      // a dry-stone headwall in the bank with a pipe and a trough below
      const y = low(0.8);
      l.box('drystone', [-0.8, y - 0.3, -0.5], [0.8, y + 0.9, -0.1], STONE, m);
      l.box('metal', [-0.03, y + 0.45, -0.1], [0.03, y + 0.5, 0.25], STEEL, m);
      l.box('drystone', [-0.5, y - 0.2, 0.1], [0.5, y + 0.25, 0.6], STONE, m);
      break;
    }
    case 'waste_basket':
      bin(l, 0, low(0.3), 0, p.yaw);
      break;
    case 'lift_gate':
    case 'barrier_arm': {
      // a post with the counterweight on one side, a red-white boom across the way, a fork rest on the far side
      // (`barrier_arm`: all of it dark steel)
      const dark = p.kind === 'barrier_arm';
      const y = low(WAY_HALF);
      l.box(
        'metal',
        [-WAY_HALF - 0.12, y - 0.3, -0.12],
        [-WAY_HALF + 0.12, y + 1.05, 0.12],
        dark ? ARM_DARK : STEEL,
        m,
      );
      l.box(
        'metal',
        [-WAY_HALF - 0.7, y + 0.85, -0.08],
        [-WAY_HALF - 0.12, y + 1.05, 0.08],
        '#3a3d3f',
        m,
      );
      for (let k = 0; k < 6; k++) {
        const x0 = -WAY_HALF + (k * 2 * WAY_HALF + 0.3) / 6;
        const x1 = -WAY_HALF + ((k + 1) * 2 * WAY_HALF + 0.3) / 6;
        l.box(
          'paint',
          [x0, y + 0.9, -0.05],
          [x1, y + 1.0, 0.05],
          dark ? ARM_DARK : k % 2 ? GATE_WHITE : GATE_RED,
          m,
        );
      }
      l.box(
        'metal',
        [WAY_HALF + 0.2, y - 0.3, -0.05],
        [WAY_HALF + 0.3, y + 0.9, 0.05],
        dark ? ARM_DARK : STEEL,
        m,
      );
      break;
    }
    case 'gate': {
      // two steel posts and two tube-frame leaves, closed
      const y = low(WAY_HALF);
      for (const s of [-1, 1])
        l.box(
          'metal',
          [s * WAY_HALF - 0.08, y - 0.3, -0.08],
          [s * WAY_HALF + 0.08, y + 1.4, 0.08],
          STEEL,
          m,
        );
      for (const [x0, x1] of [
        [-WAY_HALF + 0.1, -0.02],
        [0.02, WAY_HALF - 0.1],
      ])
        for (const yy of [0.15, 0.7, 1.25])
          l.box(
            'metal',
            [x0, y + yy, -0.03],
            [x1, y + yy + 0.05, 0.03],
            STEEL,
            m,
          );
      for (const x of [-WAY_HALF + 0.1, -0.05, 0.02, WAY_HALF - 0.15])
        l.box(
          'metal',
          [x, y + 0.15, -0.03],
          [x + 0.05, y + 1.3, 0.03],
          STEEL,
          m,
        );
      break;
    }
    case 'block': {
      // two cast concrete blocks across the way, a gap between them for walkers
      const y = low(WAY_HALF);
      for (const s of [-1, 1])
        l.box(
          'wall',
          [s * 1.3 - 0.6, y - 0.2, -0.4],
          [s * 1.3 + 0.6, y + 0.6, 0.4],
          CONCRETE,
          m,
        );
      break;
    }
    case 'bollard':
      bollard(l, 0, low(0.2), 0, 0, 0);
      break;
    case 'sign_direction': {
      // a yellow board on two steel posts, a dark arrow band across it (blank: no text)
      const y = low(0.7);
      for (const s of [-0.7, 0.7])
        l.box(
          'metal',
          [s - 0.04, y - 0.3, -0.04],
          [s + 0.04, y + 2.4, 0.04],
          STEEL,
          m,
        );
      l.box(
        'paint',
        [-0.95, y + 1.5, 0.05],
        [0.95, y + 2.3, 0.1],
        '#e2b21c',
        m,
      );
      l.box(
        'paint',
        [-0.75, y + 1.82, 0.1],
        [0.55, y + 1.98, 0.12],
        '#2a2622',
        m,
      );
      l.box(
        'paint',
        [0.55, y + 1.72, 0.1],
        [0.75, y + 2.08, 0.12],
        '#2a2622',
        m,
      );
      break;
    }
    case 'sign_info': {
      // a blue information plate with a white panel on one post
      const y = low(0.3);
      l.box('metal', [-0.04, y - 0.3, -0.04], [0.04, y + 2.5, 0.04], STEEL, m);
      l.box('paint', [-0.4, y + 1.7, 0.05], [0.4, y + 2.4, 0.09], '#1d4f9e', m);
      l.box('paint', [-0.3, y + 1.8, 0.09], [0.3, y + 2.3, 0.1], '#e9ecef', m);
      break;
    }
    case 'kiosk': {
      // a small timber kiosk, its hatch to the road under a shelf, a green roof in two steps (a low pitch)
      const y = low(1.3);
      l.box('paint', [-1.1, y - 0.2, -1.1], [1.1, y + 2.3, 1.1], '#7a5634', m);
      l.box('paint', [-0.8, y + 1.0, 1.1], [0.8, y + 1.9, 1.14], '#2b2118', m);
      l.box('paint', [-1, y + 0.95, 1.1], [1, y + 1.0, 1.4], WOOD, m);
      l.box(
        'paint',
        [-1.35, y + 2.3, -1.35],
        [1.35, y + 2.42, 1.35],
        '#2f6a3b',
        m,
      );
      l.box(
        'paint',
        [-1.2, y + 2.42, -0.7],
        [1.2, y + 2.56, 0.7],
        '#2f6a3b',
        m,
      );
      break;
    }
    case 'concrete_block': {
      const y = low(0.7);
      l.box('wall', [-0.7, y - 0.2, -0.45], [0.7, y + 1.05, 0.45], CONCRETE, m);
      break;
    }
    case 'timber_bollard': {
      const y = low(0.1);
      l.box(
        'paint',
        [-0.08, y - 0.3, -0.08],
        [0.08, y + 0.7, 0.08],
        LOG_BROWN,
        m,
      );
      break;
    }
    case 'border_stone': {
      borderStone(
        l,
        low(0.25),
        m,
        hash3(Math.round(p.x * 10), 7, Math.round(p.z * 10), 31),
      );
      break;
    }
  }
}
