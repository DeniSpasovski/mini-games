import { describe, expect, test } from '@rstest/core';
import { glasbachMap } from '../../src/games/rally/maps/glasbach/map';
import network from '../../src/games/rally/maps/glasbach/network.json';
import { glasbachVillageLandmark as landmark } from '../../src/games/rally/maps/glasbach/village';
import { busHut } from '../../src/games/rally/maps/glasbach/village/bus-hut';
import data from '../../src/games/rally/maps/glasbach/village/lod2.json';
import { HOUSES } from '../../src/games/rally/maps/glasbach/village/models';
import scan from '../../src/games/rally/maps/glasbach/village/roofs.json';
import {
  solidsOf,
  type Lod2,
  type Measured,
} from '../../src/games/rally/maps/glasbach/village/solids';

/**
 * The houses beside the Glasbach stage (`maps/glasbach/village`): they replace the placeholder boxes under them, every
 * hand spec still finds its building, and nothing solid stands on the road.
 */
const flat = {
  chunkSize: 64,
  height: () => 0,
  normal: (_x: number, _z: number, out: never) => out,
};
const cps = (network as unknown as { stage: { cps: [number, number][] } }).stage
  .cps;

function distToStage(x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < cps.length; i++) {
    const [ax, az] = cps[i - 1];
    const [bx, bz] = cps[i];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)),
    );
    best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z));
  }
  return best;
}

describe('glasbach village houses', () => {
  test('the map uses the landmark, and each hand spec names a baked building', () => {
    expect(glasbachMap.landmarks).toContain(landmark.id);
    const ids = new Set(data.buildings.map((b) => b.id));
    for (const id of Object.keys(HOUSES)) expect(ids.has(id)).toBe(true);
  });

  test('they replace the placeholder boxes, and only those beside the road', () => {
    const boxes = glasbachMap.buildings!;
    const replaced = boxes.filter((b) => landmark.replaces(b));
    expect(replaced.length).toBe(data.replaces.length);
    for (const b of boxes)
      if (distToStage(b.x, b.z) < 50) expect(landmark.replaces(b)).toBe(true);
    for (const b of replaced) expect(distToStage(b.x, b.z)).toBeLessThan(90);
  });

  test('nothing solid stands on the stage road', () => {
    const colliders = landmark.colliders(flat as never);
    expect(colliders.length).toBeGreaterThan(100);
    for (const c of colliders) {
      const hx = c.hx ?? c.r;
      const hz = c.hz ?? c.r;
      const rot = c.rot ?? 0;
      const [cos, sin] = [Math.cos(-rot), Math.sin(-rot)];
      for (const [i, j] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ])
        expect(
          distToStage(
            c.x + i * hx * cos - j * hz * sin,
            c.z + i * hx * sin + j * hz * cos,
          ),
        ).toBeGreaterThan(4);
    }
  });

  test('measured roofs name baked buildings, and a roof over several parts replaces them', () => {
    const measured = scan.roofs as unknown as Record<string, Measured>;
    const ids = new Set(data.buildings.map((b) => b.id));
    for (const [id, m] of Object.entries(measured)) {
      expect(ids.has(id)).toBe(true);
      if (m.facing) expect(m.facing.length).toBe(m.walls?.length);
    }
    const solids = solidsOf(data.buildings as unknown as Lod2[], measured);
    const double = solids.find((s) => s.b.id === 'Carj.1');
    // The double house: a dormer on each side, two chimneys, half-hips on both gables.
    expect(double?.b.dormers?.length).toBe(2);
    expect(double?.b.chimneys?.length).toBe(2);
    expect(double?.b.roofs.length).toBe(6);
    expect(solids.some((s) => s.b.id === 'CaD8')).toBe(false);
  });

  test('the shooting club has one roof over its parts, and the bus stop hut stands behind the rail', () => {
    const measured = scan.roofs as unknown as Record<string, Measured>;
    const solids = solidsOf(data.buildings as unknown as Lod2[], measured);
    const club = solids.filter((s) => s.spec.style === 'rifleClub');
    expect(club.map((s) => s.b.id)).toEqual(['Cape.1']);
    // Two slopes and the cut-off front end of its ridge.
    expect(club[0].b.roofs.length).toBe(3);
    const hut = busHut();
    for (const [x, z] of hut.b.ground)
      expect(distToStage(x, z)).toBeGreaterThan(4.4);
    expect(landmark.occupies!(hut.b.x, hut.b.z, 0)).toBe(true);
  });
});
