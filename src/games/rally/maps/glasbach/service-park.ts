import { servicePad } from '../shared/service-lot';
import type { PadDef, ServiceLot, ServicePark } from '../shared/types';

/**
 * The cars of the race day (a parc fermé, not a paddock: the paddock is down in the village, not modelled). Placed by
 * us from the road layout, not checked on video or photos yet.
 */

/**
 * The start: the gravel lot on the right of the first 40 m (2024 aerial photo; the pre-start lane, a start hut and a
 * container stand on it), six cars waiting nose-in, their noses to the road, and the recovery truck at its top end.
 */
export const START_LOT: ServiceLot = {
  x: -1005.1,
  z: 1805.5,
  // (u: along the stage road, ENE; v: away from the road, to its right)
  heading: -0.646,
  length: 30,
  width: 9,
  bays: 6,
  tow: true,
};

/** The stage road beside the start lot (west to east), whose level the lot follows. */
const START_FRONTAGE = [-1021.5, 1809.6, -997.4, 1789.2];

/** The start lot's levelled gravel (and 2 m in front of it, up to the rail). */
export const startLotPad = (): PadDef =>
  servicePad(START_LOT, START_FRONTAGE, 8, 2);

/**
 * The finish parking: the cars that have run wait at the top for the convoy back down, nose to tail on the side road
 * that turns off right just before the ridge junction (way 295097967, 14-60 m along it), noses back to the junction.
 * The main road past the finish stays clear. Drawn only once the camera is near.
 */
export const FINISH_PARKING: ServiceLot = {
  x: 1024,
  z: -1773,
  // (u: towards the junction, WNW; the public edge on the side facing the stage)
  heading: -2.546,
  length: 46,
  width: 6,
  bays: 6,
  paved: true,
  parallel: true,
  crowd: 6,
  showWithin: 500,
};

export const GLASBACH_PARK: ServicePark = {
  lots: [START_LOT, FINISH_PARKING],
  bays: 12,
  ferme: true,
  crowd: 24,
  // the start control (timekeepers' tent, boards, ambulance and fire engine): the officials' cabin stands there on race day
  startControl: true,
};
