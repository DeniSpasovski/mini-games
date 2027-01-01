import { describe, expect, test } from '@rstest/core';
import {
  VEHICLE_ASSETS,
  type VehicleGroup,
} from '../../src/games/rally/assets/builders/vehicle-data';
import { ALL_MAPS } from '../../src/games/rally/maps/all';
import { vehiclesOf } from '../../src/games/rally/maps/index';
import { assetIds } from '../../src/games/rally/world/instance-streamer';
import { World } from '../../src/games/rally/world/world';

/** Groups a landmark of the map draws itself (the start row's parked lorries). */
const BUILT_IN: Record<string, VehicleGroup[]> = { ajvatovci: ['lorries'] };

// The models come in with the map (`loadMap`): a group missing from its list stops the load, one too many is a download for nothing.
describe('vehicles of each map', () => {
  for (const map of ALL_MAPS)
    test(map.id, () => {
      const needs = new Set(BUILT_IN[map.id]);
      for (const stage of map.stages)
        for (const id of assetIds(new World(map, stage)))
          if (VEHICLE_ASSETS[id]) needs.add(VEHICLE_ASSETS[id]);
      expect([...vehiclesOf(map.id)].sort()).toEqual([...needs].sort());
    });
});
