import type { StageDef, StageTemps } from '../shared/types';
import { JACKIE_PARK, WEST_PARK } from './service-park';
import westRoute from './westbound-route.json';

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
 * The stages on the Jackie map (./map.ts): the Jackie Robinson Parkway on the v2 road engine, eastbound and westbound.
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
    roadside: [
      // Crowds at the start, the splits and the finish (behind the barriers; on the left past 165 m lies the entrance
      // ramp's hatched gore, open to the lanes: none there).
      {
        asset: 'spectator',
        at: [150, 1600, 3050, 4450, 5900, 7440, 7460],
        side: 'both',
        offset: 3.6,
        count: 6,
        spread: 12,
        faceRoad: true,
      },
      {
        asset: 'spectator',
        at: [180, 210],
        side: 'right',
        offset: 3.6,
        count: 6,
        spread: 12,
        faceRoad: true,
      },
    ],
    // Parc fermé: ten team cars parked side-on to the start, five each side of the stage road (./service-park.ts).
    servicePark: JACKIE_PARK,
  },
  // The same parkway driven the other way, on its westbound carriageway: The Jackie's own world, its westbound ways
  {
    id: 'jackie_westbound',
    name: 'The Jackie Westbound',
    year: 2026,
    temps: TEMPS,
    tyre: 'tarmac',
    gearing: 'long',
    description:
      'The Jackie Robinson Parkway westbound: from the Kew Gardens interchange through the Queens Boulevard tunnel, past Forest Park and the cemeteries to East New York. 7.4 km of 1930s parkway on its other carriageway.',
    // start past the Grand Central ramp's merge (481 m), finish where The Jackie starts on the other side (its 175 m),
    // before the exit to Jamaica Ave
    timing: { start: 520, finishFromEnd: 273, splits: 4 },
    route: westRoute.route,
    // from the Grand Central ramp in Kew Gardens to the fork before the Jamaica Ave exit (the network's ways, in order)
    line: {
      ways: [
        '541814109.0',
        '122738296.0',
        '119968297.0',
        '119968298.0',
        '126077117.0',
        '126077115.0',
        '126079798.0',
        '126080186.0',
        '1461894637.0',
        '126080185.0',
        '126080371.0',
        '957814700.0',
        '126097324.0',
        '958114651.0',
        '958754994.0',
        '126109617.0',
        '886750772.0',
      ],
      // (the ramp's first 449 m wind through the interchange: the stage's metres count from past them)
      from: 449,
    },
    // Its own ramps closed, police and fire behind them; fans in the bends (the network's own mouths: World.netMouths)
    closures: {
      asset: 'road_barrier',
      length: 2.2,
      setback: 4,
      emergency: { police: 0.85, fire: 0.4 },
    },
    cornerFans: { maxRadius: 160, chance: 0.6 },
    // Crowds at the start, the splits and the finish (behind the barriers; on the right at the finish lies the hatched
    // gore of The Jackie's entrance lane and that lane, open to traffic: the fans there stand on the grass past it)
    roadside: [
      {
        asset: 'spectator',
        at: [490, 2000, 3500, 5000, 6500],
        side: 'both',
        offset: 3.6,
        count: 6,
        spread: 12,
        faceRoad: true,
      },
      {
        asset: 'spectator',
        at: [7880, 7900],
        side: 'left',
        offset: 3.6,
        count: 6,
        spread: 12,
        faceRoad: true,
      },
      {
        asset: 'spectator',
        at: [7875],
        side: 'right',
        offset: 12.5,
        count: 6,
        spread: 12,
        faceRoad: true,
      },
      {
        asset: 'spectator',
        at: [7895],
        side: 'right',
        offset: 15,
        count: 6,
        spread: 12,
        faceRoad: true,
      },
    ],
    // Parc fermé on the opposite carriageway before the start (./service-park.ts)
    servicePark: WEST_PARK,
  },
];
