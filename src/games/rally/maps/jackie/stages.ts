import type { StageDef, StageTemps } from '../shared/types';
import { JACKIE_PARK } from './service-park';

/**
 * Air and road temperature (°C, `[air, road]`) by season and time of day: hardcoded for the stage, researched (the
 * matrix of every stage is in rally DETAILS.md "Temperatures", source figures in PHYSICS.md "Climate"). Valid at the stage start (its lowest
 * point; higher up the car is colder, `AIR_LAPSE`). The road is the stage's first surface; a time of day is a slot of game/time-of-day.ts (the stage's own slot at its own hour). Basis: LaGuardia 1991-2020 normals (average high and low) of May, July and October.
 */
const TEMPS: StageTemps = {
  spring: {
    early: [15, 21],
    midday: [20, 38],
    afternoon: [22, 39],
    evening: [22, 34],
    night: [16, 16],
  },
  summer: {
    early: [24, 31],
    midday: [28, 50],
    afternoon: [30, 51],
    evening: [30, 45],
    night: [24, 24],
  },
  autumn: {
    early: [12, 13],
    midday: [17, 26],
    afternoon: [19, 27],
    evening: [19, 23],
    night: [14, 14],
  },
};

/**
 * The stage on the Jackie map (./map.ts): the Jackie Robinson Parkway on the v2 road engine.
 */
export const jackieStages: StageDef[] = [
  {
    id: 'jackie',
    name: 'The Jackie',
    year: 2026,
    temps: TEMPS,
    tyre: 'tarmac',
    gearing: 'long',
    description:
      'A fast, narrow parkway in New York City, driven from East New York in Brooklyn into Queens: tight bends under tall trees, bridges overhead, a concrete median and walls close on both sides, and a long run into the Kew Gardens interchange.',
    // The finish at 7 500 m: past the Queens Blvd portal (7 320-7 407 m); the run-out carries on ~200 m along the
    // parkway (network.json `stage.runout`), ending before the flyover onto the Grand Central.
    timing: { start: 175, finishFromEnd: 202.9, splits: 4 },
    // Side roads / ramps meeting the stage road are closed with barriers (as on a real stage), police cars and fire engines
    // waiting behind most of them.
    closures: {
      asset: 'road_barrier',
      length: 2.2,
      setback: 4,
      emergency: { police: 0.85, fire: 0.4 },
    },
    // Fans, marshals and photographers behind the tape in the bends, at the side-road mouths, the start and the finish.
    cornerFans: { maxRadius: 160, chance: 0.6 },
    // Parc fermé: ten team cars parked side-on to the start, five each side of the stage road (./service-park.ts).
    servicePark: JACKIE_PARK,
  },
];
