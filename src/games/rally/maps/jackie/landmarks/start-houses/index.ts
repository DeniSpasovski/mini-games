import type { Group } from 'three';
import { Bucket } from '../../../ajvatovci/start-row/build/kit';
import type { BuildingDef } from '../../../shared/types';
import type { Landmark } from '../../../../world/landmarks';
import type { StaticCollider } from '../../../../physics/types';
import type { TerrainSampler } from '../../../../world/heightfield';
import type { ScatterInstance } from '../../../../world/scatter';
import type { World } from '../../../../world/world';
import { buildFronts } from './fronts';
import { House } from './house';
import { HOUSES } from './houses';
import { EDGES, lineAt, nearLine } from './line';
import { Street } from './street';

/**
 * The start's houses (East New York): the lots on the east side of the service road with their own walls, stairs,
 * garages and fences, and the houses behind them, in place of the city's plain footprint boxes and the road network's
 * one long wall (`network.ownWalls`).
 */

/** The stretch of the fronts (m along the road) whose land behind is drawn here. */
const SUNK: [number, number] = [19, 308];
const ids = new Set(HOUSES.flatMap((h) => h.ids));

/** The lots' stretch: from the sidewalk to the back of the houses' yards. */
const inLots = (x: number, z: number, margin: number): boolean => {
  const { s, off } = nearLine(x, z);
  if (s < 18 - margin || s > 309 + margin || off < 0) return false;
  if (off > 8 - margin && off < 13 + margin) return true;
  return HOUSES.some(
    (h) =>
      s > h.s[0] - margin &&
      s < h.s[1] + margin &&
      off > 8 - margin &&
      off < h.off + h.depth + margin,
  );
};

/**
 * The drawn land right behind the front face is cut away (the network's own wall hid its ragged step there): the
 * yards, floors and ramps drawn here cover it.
 */
function sink(x: number, z: number): number {
  const { s, off } = nearLine(x, z);
  if (s < SUNK[0] || s > SUNK[1]) return 0;
  const behind = off - (s < EDGES[0].length ? 9.92 : 8.46);
  return behind > 0.1 && behind < 3.6 ? 8 : 0;
}

/** The houses' fronts as walls the car cannot pass, where the road has no wall of its own. */
function colliders(ground: TerrainSampler): StaticCollider[] {
  return HOUSES.map((h) => {
    const q = lineAt((h.s[0] + h.s[1]) / 2);
    const off = h.off + 1;
    const x = q.x - q.tz * off;
    const z = q.z + q.tx * off;
    const half = (h.s[1] - h.s[0]) / 2;
    return {
      kind: 'box' as const,
      x,
      z,
      y: ground.height(x, z) - 2,
      h: 8,
      hx: half,
      hz: 0.8,
      rot: Math.atan2(-q.tz, q.tx),
      r: half + 0.8,
    };
  });
}

/** The evergreens in the front yards: the game's own trees. */
const TREES: [asset: string, s: number, off: number][] = [
  ['pine_tree', 62.5, 12],
  ['cypress_tree', 73.5, 11.4],
  ['pine_tree', 254.5, 12],
  ['cypress_tree', 252.6, 10.6],
];

function trees(ground: TerrainSampler): ScatterInstance[] {
  return TREES.map(([asset, s, off], i) => {
    const q = lineAt(s);
    const x = q.x - q.tz * off;
    const z = q.z + q.tx * off;
    return {
      asset,
      variant: 0,
      x,
      y: ground.height(x, z),
      z,
      rotY: 0,
      scale: 1,
      tiltX: 0,
      tiltZ: 0,
      treeNumber: 0x51a70000 + i,
    };
  });
}

function* build(world: World): Generator<void, Group> {
  const bucket = new Bucket();
  const street = new Street(bucket, world.gen.net!, (x, z) =>
    world.gen.height(x, z),
  );
  buildFronts(street);
  yield;
  for (const spec of HOUSES) {
    const [s0, s1] = spec.s;
    const house = new House(
      bucket,
      street,
      (s0 + s1) / 2,
      spec.off,
      spec.floor,
    );
    spec.build(house, s1 - s0, spec.depth);
    yield;
  }
  return bucket.build('jackie-start-houses');
}

export const startHousesLandmark: Landmark = {
  id: 'jackie-start-houses',
  occupies: inLots,
  replaces: (b: BuildingDef) => ids.has(b.id),
  colliders,
  meshSink: () => sink,
  instances: trees,
  build,
};
