import type {
  ClosureRule,
  PropPlacement,
  StageDef,
  StageTemps,
} from '../shared/types';
import { VODNO_PARK } from './service-park';

/**
 * The Vodno stage (./map.ts): the hillclimb from the Vodno neighbourhood of Skopje up the hairpins of the north face of
 * Mount Vodno to Sredno Vodno. The road has a 259 m run-up before the start (Salvador Aljende street) and runs 187 m
 * on past the finish along the road to the summit. Distances along the game road, measured by
 * `tests/rally/vodno.test.ts` against the owner's points:
 */
/** Road length (m). */
export const ROAD_LENGTH = 4474;
/** Start: the owner's route start (Vodno neighbourhood). */
export const START = 259;
/** Finish: the road junction at Sredno Vodno, beside the restaurant the owner's route ends at. */
export const FINISH = 4287;

/** Side streets are closed along the stage only (a suburb has one every 50 m at the start). */
const CLOSURES: ClosureRule = {
  asset: 'road_barrier',
  length: 2.2,
  setback: 4,
  stageMargin: 60,
};

/**
 * The Vidikovec car park's wide east mouth (2 838-2 852 m, on the right): closed for the stage by a row of barriers
 * across it 3.5 m in from the road's edge, a marshal behind it (the crowd in the lot: map.ts roadside).
 */
const VIDIKOVEC_CLOSED: PropPlacement[] = [
  ...Array.from({ length: 6 }, (_, k): PropPlacement => ({
    asset: 'road_barrier',
    along: 2839.6 + k * 2.2,
    lateral: -6.8,
    rotY: 90,
  })),
  { asset: 'marshal', along: 2846, lateral: -8.6, rotY: 90 },
];

/**
 * Air and road temperature (°C, `[air, road]`) by season and time of day: hardcoded for the stage, researched (the
 * matrix of every stage is in rally DETAILS.md "Temperatures", source figures in PHYSICS.md "Climate"). Valid at the
 * bottom of the hill (the stage start); higher up the car is colder (`AIR_LAPSE`). The road is the stage's first
 * surface; a time of day is a slot of game/time-of-day.ts (the stage's own slot at its own hour).
 */
const TEMPS: StageTemps = {
  spring: {
    early: [9, 14],
    midday: [14, 26],
    afternoon: [18, 28],
    evening: [17, 19],
    night: [7, 7],
  },
  // A hot Skopje day: 30 °C already at 08:00, 35 °C at its own 10:00, 38 °C in the afternoon; the night stays warm.
  summer: {
    early: [30, 40],
    midday: [35, 54],
    afternoon: [38, 55],
    evening: [36, 44],
    night: [26, 26],
  },
  // November (`months`): Skopje's ~12 °C days and ~2 °C nights, a low sun that warms the road a few degrees.
  autumn: {
    early: [2, 3],
    midday: [6, 11],
    afternoon: [10, 15],
    evening: [8, 9],
    night: [1, 1],
  },
};

export const vodnoStages: StageDef[] = [
  {
    id: 'vodno',
    name: 'Vodno Hillclimb',
    year: 2026,
    temps: TEMPS,
    // The early morning slot is 08:00 here (the game's default is 07:00).
    slotHours: { early: 8 },
    // Skopje's valley fog (an autumn and winter inversion): the start is in it, the hairpins climb out of its top
    // ~110 m up, under a clear sky (see the rain + fog plan).
    weather: { fog: { fog: { top: 110, visibility: 140 } } },
    tyre: 'tarmac',
    gearing: 'short',
    description:
      'Skopje, North Macedonia: from the Vodno neighbourhood up the hairpins on the north face of Mount Vodno, through the pine woods to Sredno Vodno, with the Millennium Cross on the ridge above. 4.0 km, 220 m of climb.',
    timing: {
      start: START,
      finishFromEnd: ROAD_LENGTH - FINISH,
      splits: 3,
    },
    closures: CLOSURES,
    props: VIDIKOVEC_CLOSED,
    servicePark: VODNO_PARK,
    cornerFans: { from: START + 150, to: FINISH - 150 },
    sources: [
      {
        label: 'Google Maps route (Vodno -> Sredno Vodno)',
        url: 'https://www.google.com/maps/dir/41.9808131,21.4219566/41.9752441,21.4096439',
        note: 'stage start and finish',
      },
    ],
  },
];
