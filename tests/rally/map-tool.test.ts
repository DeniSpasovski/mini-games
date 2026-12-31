import { describe, expect, it } from '@rstest/core';
import { PerspectiveCamera, Vector3 } from 'three';
import { SURFACES } from '../../src/games/rally/physics/surfaces';
import type { GroundSample } from '../../src/games/rally/physics/types';
import type { ScatterInstance } from '../../src/games/rally/world/scatter';
import type { World } from '../../src/games/rally/world/world';
import { placementIssues } from '../../src/games/rally/tools/map/checks';
import { crownOn, pick, pinRay } from '../../src/games/rally/tools/map/pin';
import {
  distanceTo,
  rayBox,
  type Thing,
} from '../../src/games/rally/tools/map/things';

/** Flat ground, all grass but for tarmac where `paved` says; the road runs east along z = 0. */
function flatWorld(paved: (x: number, z: number) => boolean = () => false) {
  return {
    landmarks: [],
    stageRoad: {
      length: 200,
      at: (d: number) => ({ x: d, y: 0, z: 0, tx: 1, tz: 0 }),
    },
    heightAt: () => 0,
    gen: { cropAt: () => undefined },
    heightfield: {
      splatAt: (_x: number, _z: number, out: number[]) => {
        out.splice(0, 4, 1, 0, 0, 0);
      },
    },
    sampleGround: (x: number, z: number, out: GroundSample) => {
      out.height = 0;
      out.surface = paved(x, z) ? SURFACES.tarmac : SURFACES.grass;
      return out;
    },
  } as unknown as World;
}

const thing = (over: Partial<Thing>): Thing => ({
  group: 'fence',
  name: 'yard_fence',
  from: 'scatter',
  x: 50,
  z: -10,
  hx: 1.5,
  hz: 0.1,
  rot: 0,
  y: 0,
  top: 1.5,
  ...over,
});

const types = (world: World, things: Thing[]) =>
  placementIssues(world, things).map((i) => i.type);

describe('map tool: footprints', () => {
  it('measures to a turned box and hits it with a ray', () => {
    const box = { x: 0, z: 0, hx: 2, hz: 0.5, rot: Math.PI / 2, y: 0, top: 1 };
    // (turned a quarter: long across z)
    expect(distanceTo(box, 0, 1.9)).toBe(0);
    expect(distanceTo(box, 1.5, 0)).toBeCloseTo(1, 5);
    const down = new Vector3(0, -1, 0);
    expect(rayBox(new Vector3(0, 5, 1.5), down, box)).toBeCloseTo(4, 5);
    expect(rayBox(new Vector3(1.5, 5, 0), down, box)).toBeUndefined();
  });
});

describe('map tool: placement checks', () => {
  it('finds a fence that ends in the open, on both ends', () => {
    expect(types(flatWorld(), [thing({})])).toContain('open fence end');
    expect(placementIssues(flatWorld(), [thing({})])[0].count).toBeGreaterThan(
      0,
    );
  });

  it('lets a fence end against something, or at a paved way in', () => {
    const walls = [-1.9, 1.9].map((dx) =>
      thing({ group: 'building', name: 'house', x: 50 + dx, hx: 0.3, hz: 1 }),
    );
    expect(types(flatWorld(), [thing({}), ...walls])).toEqual([]);
    const drives = flatWorld((x) => Math.abs(x - 50) > 1.4);
    expect(types(drives, [thing({})])).not.toContain('open fence end');
  });

  it('finds a fence across paving, not one along its edge', () => {
    const across = flatWorld((x) => Math.abs(x - 50) < 5);
    expect(types(across, [thing({})])).toContain('fence across paving');
    const beside = flatWorld((_x, z) => z > -10);
    expect(types(beside, [thing({})])).not.toContain('fence across paving');
  });

  it('finds maize on grass and a car driven into a house', () => {
    const corn = thing({ group: 'crop', name: 'corn_row' });
    expect(types(flatWorld(), [corn])).toEqual(['crop on grass']);
    const house = thing({ group: 'building', name: 'house', hx: 4, hz: 4 });
    const car = thing({
      group: 'vehicle',
      name: 'street_car',
      x: 54.5,
      hx: 2,
      hz: 0.9,
    });
    expect(types(flatWorld(), [house, car])).toContain('overlap');
  });

  it('finds a car with a corner in the air', () => {
    const at = (y: number): Thing =>
      thing({
        group: 'vehicle',
        name: 'rock_small',
        y,
        instance: {
          asset: 'rock_small',
          variant: 0,
          x: 50,
          y,
          z: -10,
          rotY: 0,
          tiltX: 0,
          tiltZ: 0,
          scale: 1,
        } as ScatterInstance,
      });
    expect(types(flatWorld(), [at(0.5)])).toEqual(['floating']);
    expect(types(flatWorld(), [at(0)])).toEqual([]);
  });
});

describe('map tool: pins', () => {
  it('names what is under the middle of a picture', () => {
    const camera = new PerspectiveCamera(60, 16 / 9);
    camera.position.set(50, 2, 0);
    camera.lookAt(50, 0.7, -10);
    camera.updateMatrixWorld();
    const pins = {
      stage: 'flat',
      tiles: [
        {
          rect: [0, 0, 0.5, 1] as [number, number, number, number],
          matrix: [...camera.matrixWorld.elements],
          fov: camera.fov,
          aspect: camera.aspect,
        },
      ],
    };
    expect(pinRay(pins, 0.75, 0.5)).toBeUndefined();
    const { ray } = pinRay(pins, 0.25, 0.5)!;
    const fence = thing({});
    expect(pick(flatWorld(), [fence], ray).thing?.thing).toBe(fence);
  });

  it('names the tree whose leaves are in the way', () => {
    const ray = { o: new Vector3(50, 5, 20), d: new Vector3(0, 0, -1) };
    const oak = (y: number) =>
      thing({
        group: 'tree',
        name: 'oak_tree',
        z: 0,
        instance: {
          asset: 'oak_tree',
          variant: 0,
          x: 50,
          y,
          z: 0,
          rotY: 0,
          tiltX: 0,
          tiltZ: 0,
          scale: 1,
        } as ScatterInstance,
      });
    expect(crownOn([oak(0)], ray, 100)?.thing?.name).toBe('oak_tree');
    // (behind what the pin is on, or far under the ray)
    expect(crownOn([oak(0)], ray, 5)).toBeUndefined();
    expect(crownOn([oak(-60)], ray, 100)).toBeUndefined();
  });
});
