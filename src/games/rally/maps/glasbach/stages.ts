import type { StageDef, StageTemps } from '../shared/types';
import { GLASBACH_PARK } from './service-park';

/**
 * Air and road temperature (°C, `[air, road]`) by season and time of day, at the stage start (~390 m; higher up the car
 * is colder, `AIR_LAPSE`). Basis: Meiningen station (450 m, the nearest long record), recent monthly means of April
 * (13 / 4), June (23 / 12) and October (13 / 6), a shade warmer at the start; the road is tarmac, mostly under beech and
 * spruce, sunny in the meadows and on the clear-cuts.
 */
const TEMPS: StageTemps = {
  spring: {
    early: [4, 4],
    midday: [11, 17],
    afternoon: [13, 19],
    evening: [10, 10],
    night: [4, 4],
  },
  summer: {
    early: [13, 13],
    midday: [21, 31],
    afternoon: [23, 33],
    evening: [19, 22],
    night: [12, 12],
  },
  autumn: {
    early: [6, 6],
    midday: [11, 16],
    afternoon: [13, 18],
    evening: [10, 10],
    night: [6, 6],
  },
};

/** The stage on the Glasbach map (./map.ts): the state road from the valley junction up to the ridge. */
export const glasbachStages: StageDef[] = [
  {
    id: 'glasbach',
    name: 'Glasbach',
    year: 2026,
    temps: TEMPS,
    tyre: 'tarmac',
    gearing: 'short',
    description:
      'A narrow tarmac hill climb in the Thuringian Forest, Germany, inspired by a real-world hill-climb course: up from the valley past the edge of Steinbach, a tyre chicane by the meadow, a stream valley, then switchbacks through beech and spruce, a long hairpin and a last tyre chicane below the ridge. Guard rails on both sides nearly all the way.',
    // The start line at the junction below Steinbach; the finish about 5.1 km up (the 2024 course, shortened at the
    // top for the finish parking; placed on an onboard video), the stop zone on to the ridge junction.
    timing: { start: 15, finishFromEnd: 440, splits: 2 },
    closures: { asset: 'road_barrier', length: 2.2, setback: 4 },
    // Race day: people behind the rails on the bends (tape 3.1 m off the tarmac, 2 m behind the rail), flags.
    cornerFans: {
      every: 30,
      maxRadius: 70,
      chance: 0.55,
      fans: [3, 9],
      flagChance: 0.7,
      tapeOffset: 3.1,
    },
    // The start queue behind the line and the finish parking at the top (./service-park.ts).
    servicePark: GLASBACH_PARK,
  },
];
