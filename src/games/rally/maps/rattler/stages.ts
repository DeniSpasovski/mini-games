import { START_CONTROL_ONLY } from '../shared/service-lot';
import type { StageDef, StageTemps } from '../shared/types';

/**
 * Air and road temperature (°C, `[air, road]`) by season and time of day, at the stage start (352 m; higher up the car
 * is colder, `AIR_LAPSE`). Basis: Wellsboro, Pennsylvania 1991-2020 normals (average high and low) of May (19 / 6),
 * July (26 / 13) and October (15 / 3); the road is crushed-stone gravel under a broken forest canopy (cooler than open
 * asphalt in the sun).
 */
const TEMPS: StageTemps = {
  spring: {
    early: [8, 8],
    midday: [16, 24],
    afternoon: [18, 25],
    evening: [16, 17],
    night: [7, 7],
  },
  summer: {
    early: [15, 16],
    midday: [24, 34],
    afternoon: [26, 36],
    evening: [23, 26],
    night: [14, 14],
  },
  autumn: {
    early: [4, 4],
    midday: [12, 18],
    afternoon: [14, 19],
    evening: [11, 11],
    night: [4, 4],
  },
};

/** The stage on the Rattler map (./map.ts): the whole road, driven up from the valley. */
export const rattlerStages: StageDef[] = [
  {
    id: 'rattler',
    name: 'Rattler',
    year: 2026,
    temps: TEMPS,
    tyre: 'gravel',
    gearing: 'medium',
    description:
      'A fast forest gravel road near Morris, south of Wellsboro, Pennsylvania, inspired by a real-world rally stage: a steep climb on a ledge cut into the hillside, rolling old mine meadows on top, sweeping bends through the woods and a crest into the last right-hander before the finish.',
    // Stations from the time control (road-survey.json): the start line 48 m on, the flying finish at 5 536 m, the stop
    // control at the road's end (5 761 m).
    timing: { start: 48, finishFromEnd: 224, splits: 2 },
    // (the onboards: no arch, a low chequered-flag board in each verge at the flying finish)
    finishSign: 'boards',
    closures: { asset: 'road_barrier', length: 2.2, setback: 4 },
    servicePark: START_CONTROL_ONLY,
  },
];
