import { beforeAll, describe, expect, rs, test } from '@rstest/core';
import {
  loadVehicles,
  VEHICLE_GROUPS,
} from '../../src/games/rally/assets/builders/vehicle-data';
import type { MapDef } from '../../src/games/rally/maps/shared/types';
import {
  clipPieces,
  collectRoadPieces,
  drawnGroundAt,
  type InspectBox,
  inspectRoad,
  type RoadIssue,
  type RoadPiece,
} from '../../src/games/rally/world/road-inspect';
import { buildRoadMesh } from '../../src/games/rally/world/road-mesh';
import { World } from '../../src/games/rally/world/world';

/**
 * No holes in a map's paving as drawn: the road mesh inspector (world/road-inspect.ts) over every junction of the road
 * network near the stage and over the stage road's own driving line. A listed spot is a place to look at: how, in
 * `.claude/skills/rally-maps/road-mesh-inspector.md`.
 */

/** A crack narrower than this (m) does not show from a car. */
const CRACK_MAX = 0.05;
/** Holes and ground smaller than this (m², m) neither. */
const HOLE_MAX = 0.05;
const GROUND_MAX = 0.02;
/** The stage road's driving line: this far either side of its centre (m). */
const LINE = 2.3;
/** Junctions with their middle this close to the stage road (m) are checked, their outline and this much round it. */
const NEAR_STAGE = 60;
const ROUND = 3;
/** A known junction's middle may move this far (m) and still be that junction. */
const SAME = 4;
/** Dirt: footpaths and gravel tracks fade into the grass, their ragged edge is no hole. */
const DIRT = /^net:(road:road|gravel)( #\d+)?$/;

/** x, z and a radius (m). */
export type Spot = [x: number, z: number, r: number];

export interface RoadHoles {
  /** Boxes that must be free of defects as a whole (a junction paved by hand). */
  areas?: Record<string, InspectBox>;
  /** Not defects, looked at in the viewer: a bank or verge over the paving's edge. Say which. */
  notHoles?: Spot[];
  /** Pieces that are not the road's (a landmark's own ground). */
  ignore?: RegExp;
  /** Junctions with defects still to fix: middle x, z and how many. Lower the number as they go; a new one fails. */
  known?: [x: number, z: number, defects: number][];
}

const within = (i: { x: number; z: number }, [x, z, r]: Spot): boolean =>
  Math.hypot(i.x - x, i.z - z) < r;

const text = (i: RoadIssue): string =>
  `${i.kind} ${i.size.toFixed(3)} at ${i.x.toFixed(1)}, ${i.z.toFixed(1)}: ${i.pieces.join(' + ')}`;

export function describeRoadHoles(map: MapDef, o: RoadHoles = {}): void {
  describe(`${map.name}: no holes in the road`, () => {
    let world: World;
    let pieces: RoadPiece[];
    let groundAt: (x: number, z: number) => number;

    beforeAll(async () => {
      await loadVehicles(...VEHICLE_GROUPS);
      // (textures are drawn on a canvas; here only the shapes count)
      const ctx: unknown = new Proxy(
        {},
        {
          get: (_, p) =>
            p === 'measureText'
              ? (t: string) => ({ width: t.length * 10 })
              : p === 'createImageData' || p === 'getImageData'
                ? (...a: number[]) => ({
                    data: new Uint8ClampedArray(
                      a[a.length - 2] * a[a.length - 1] * 4,
                    ),
                  })
                : () => ctx,
          set: () => true,
        },
      );
      if (typeof HTMLCanvasElement !== 'undefined')
        rs.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
          ctx as never,
        );
      world = new World(map, map.stages[0]);
      pieces = collectRoadPieces(buildRoadMesh(world));
      groundAt = drawnGroundAt(world);
    }, 300_000);

    const defects = (box: InspectBox): RoadIssue[] =>
      inspectRoad(clipPieces(pieces, box), {
        groundAt,
        stageRoad: world.stageRoad,
        box,
      }).filter(
        (i) =>
          ((i.kind === 'crack' && i.size > CRACK_MAX) ||
            (i.kind === 'hole' && i.size > HOLE_MAX) ||
            (i.kind === 'ground' && i.size > GROUND_MAX)) &&
          !i.pieces.some((p) => DIRT.test(p) || o.ignore?.test(p)) &&
          !o.notHoles?.some((s) => within(i, s)),
      );

    for (const [name, box] of Object.entries(o.areas ?? {}))
      test(`${name} is one paved surface`, () => {
        expect(defects(box).map(text)).toEqual([]);
      }, 120_000);

    test('every junction near the stage: no defect beyond the known ones', () => {
      const line = Array.from(
        { length: Math.ceil(world.stageRoad.length / 5) },
        (_, k) => world.stageRoad.at(k * 5),
      );
      const bad: string[] = [];
      for (const j of world.gen.netField?.net.junctions ?? []) {
        const x = (j.minX + j.maxX) / 2;
        const z = (j.minZ + j.maxZ) / 2;
        if (!line.some((p) => Math.hypot(p.x - x, p.z - z) < NEAR_STAGE))
          continue;
        const found = defects({
          minX: j.minX - ROUND,
          maxX: j.maxX + ROUND,
          minZ: j.minZ - ROUND,
          maxZ: j.maxZ + ROUND,
        });
        const ok =
          o.known?.find((k) => within({ x, z }, [k[0], k[1], SAME]))?.[2] ?? 0;
        if (found.length > ok)
          bad.push(
            `junction ${x.toFixed(1)}, ${z.toFixed(1)}: ${found.length} (known ${ok})\n  ${found.map(text).join('\n  ')}`,
          );
      }
      expect(bad).toEqual([]);
    }, 120_000);

    test('nothing breaks the driving line from start to finish', () => {
      const size = 64;
      const tiles = new Set<string>();
      for (let s = world.stage.start; s <= world.stage.finish; s += 5) {
        const p = world.stageRoad.at(s);
        tiles.add(`${Math.floor(p.x / size)},${Math.floor(p.z / size)}`);
      }
      const found = [...tiles].flatMap((t) => {
        const [i, k] = t.split(',').map(Number);
        return defects({
          minX: i * size,
          maxX: (i + 1) * size,
          minZ: k * size,
          maxZ: (k + 1) * size,
        }).filter((q) => Math.abs(q.lateral) < LINE);
      });
      expect(found.map(text)).toEqual([]);
    }, 300_000);
  });
}
