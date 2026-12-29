import { describe, expect, test } from '@rstest/core';
import { Quaternion, Vector3 } from 'three';
import { ALL_STAGE_DEFS } from '../../src/games/rally/maps/all';
import { Breakables } from '../../src/games/rally/world/breakables';
import { newRoadQuery } from '../../src/games/rally/world/road';
import {
  BOARD_GAP,
  BOARD_GAP_GRAVEL,
  BOARD_REACH,
} from '../../src/games/rally/world/stage-signs';
import { World } from '../../src/games/rally/world/world';

describe.each(ALL_STAGE_DEFS.map((d) => [d.stage.id, d] as const))(
  'stage signs %s',
  (_id, { map, stage }) => {
    const world = new World(map, stage);
    const { gantries, finishBoards, boards, colliders, props } = world.signs;
    // A flying finish (`finishSign: 'boards'`): a board in each verge instead of the finish gantry.
    const flying = stage.finishSign === 'boards';
    const q = newRoadQuery();

    test('a gantry at the start and the finish, a board pair per split', () => {
      expect(gantries.map((g) => g.kind)).toEqual(
        flying ? ['start'] : ['start', 'finish'],
      );
      expect(gantries[0].along).toBe(world.stage.start);
      if (!flying) expect(gantries[1].along).toBe(world.stage.finish);
      expect(finishBoards).toHaveLength(flying ? 2 : 0);
      expect(boards).toHaveLength(2 * stage.timing.splits);
      expect(stage.year).toBeGreaterThan(1900);
    });

    test('everything stands clear of the road', () => {
      for (const g of gantries) expect(g.half).toBeGreaterThan(4.5);
      for (const b of boards) {
        const s = world.stageRoad.at(b.along);
        // (a plate on a barrier stands on the barrier line, beyond the road edge but not as far as the A-frame)
        const reach = b.lateral - s.halfWidth - BOARD_REACH;
        if (b.onBarrier) {
          expect(b.lateral).toBeGreaterThanOrEqual(s.halfWidth + 0.3);
          expect(b.lateral).toBeLessThanOrEqual(s.halfWidth + 2.3);
        } else {
          // Just off the edge: closer on asphalt than on gravel (the nearest foot's distance).
          expect(reach).toBeGreaterThanOrEqual(
            (stage.boardGap ?? BOARD_GAP) - 1e-6,
          );
          expect(reach).toBeLessThanOrEqual(
            (stage.boardGap ?? BOARD_GAP_GRAVEL) + 1e-6,
          );
        }
      }
      // 2 pillars per gantry: none may reach into the carriageway. An A-frame has no collider, it is knocked over.
      expect(colliders).toHaveLength(flying ? 2 : 4);
      for (const b of boards) expect(!!b.stand).toBe(!b.onBarrier);
      for (const b of finishBoards) {
        world.stageRoad.query(b.x, b.z, q);
        expect(q.distance).toBeGreaterThan(q.halfWidth + 0.5);
      }
      for (const c of colliders) {
        world.stageRoad.query(c.x, c.z, q);
        if (q.found) expect(q.distance - c.r).toBeGreaterThan(q.halfWidth);
      }
    });

    test('a car drives into an A-frame and knocks it over', () => {
      const stand = boards.find((b) => b.stand)?.stand;
      if (!stand) return;
      const breakables = new Breakables(world.scatter, () => stand.y, [stand]);
      const hits = breakables.hit({
        position: new Vector3(stand.x, stand.y + 0.5, stand.z),
        quaternion: new Quaternion(),
        velocity: new Vector3(20, 0, 0),
        length: 4,
        width: 1.8,
      });
      expect(hits).toContain(stand);
      expect(breakables.isDown(stand)).toBe(true);
    });

    test('a barrier at a split carries a small plate, no A-frame behind it', () => {
      const plates = boards.filter((b) => b.onBarrier);
      // Jackie and Glasbach have walls and rails along the splits; the other maps have none there.
      if (/^(jackie|glasbach)/.test(map.id))
        expect(plates.length).toBeGreaterThan(0);
      else expect(plates).toHaveLength(0);
      for (const b of plates) expect(b.onBarrier!.base).toBeGreaterThan(0.5);
    });

    test('each gantry is rigged: guy lines, a generator for its blower, all off the road', () => {
      expect(props.map((p) => p.asset)).toEqual(
        gantries.map(() => 'generator'),
      );
      for (const p of props) {
        world.stageRoad.query(p.x, p.z, q);
        expect(q.distance).toBeGreaterThan(q.halfWidth + 1);
      }
      for (const g of gantries) {
        expect(g.guys).toHaveLength(4);
        for (const a of g.guys) expect(Math.abs(a.lat)).toBeGreaterThan(g.half);
        expect(g.cable.length).toBeGreaterThan(2);
      }
    });

    test('a start control at the start: the timekeeper tent and a control board', () => {
      const park = world.servicePark?.instances ?? [];
      expect(park.some((i) => i.asset === 'gazebo' && i.variant === 12)).toBe(
        true,
      );
      expect(park.some((i) => i.asset === 'control_board')).toBe(true);
      // The rescue vehicles stand level on a verge, off the road (a ledge road with no level verge has none).
      const rescue = park.filter((i) => /ambulance|fire_truck/.test(i.asset));
      expect(rescue.length).toBeLessThanOrEqual(2);
      for (const v of rescue) {
        expect(Math.max(Math.abs(v.tiltX), Math.abs(v.tiltZ))).toBeLessThan(
          0.15,
        );
        world.stageRoad.query(v.x, v.z, q);
        expect(q.distance).toBeGreaterThan(q.halfWidth + 1.4);
      }
    });
  },
);
