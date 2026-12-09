import type { StageDef, StageTemps } from '../shared/types';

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
 * The stage on the Jackie 2 map (./map.ts): the Jackie Robinson Parkway on the v2 road engine.
 */
export const jackie2Stages: StageDef[] = [
  {
    id: 'jackie_2',
    name: 'The Jackie 2',
    year: 2026,
    temps: TEMPS,
    tyre: 'tarmac',
    gearing: 'long',
    description:
      'The Jackie Robinson Parkway rebuilt on the v2 road engine: every road, junction, bridge, tunnel and retaining wall generated from OpenStreetMap and lidar terrain. 7.4 km of 1930s parkway from East New York to Kew Gardens.',
    // The finish at 7 500 m: past the Queens Blvd portal (7 320-7 407 m); the run-out carries on ~200 m along the
    // parkway (network.json `stage.runout`), ending before the flyover onto the Grand Central.
    timing: { start: 175, finishFromEnd: 202.9, splits: 4 },
  },
];
