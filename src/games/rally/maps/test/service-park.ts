import { servicePad } from '../shared/service-lot';
import type { PadDef, ServiceLot, ServicePark } from '../shared/types';

/**
 * Parc fermé of the Test map: four team cars on a small gravel lot left of the straight run-up behind the start line,
 * the public edge facing the road, and a recovery tow truck at its south end.
 */
export const TEST_LOT: ServiceLot = {
  x: -248.2,
  z: -389.8,
  heading: -Math.PI / 2,
  length: 28.5,
  width: 12.5,
  bays: 4,
  tow: true,
};

/** The road beside the lot (west to east along it): its level follows it. */
const FRONTAGE = [-262, -375.5, -262, -404];

/** The strip between the lot and the road is levelled with it (m): no bump or grass in front of the cars. */
const APRON = 3;

export const testLotPad = (): PadDef =>
  servicePad(TEST_LOT, FRONTAGE, 8, APRON);

export const TEST_PARK: ServicePark = {
  lots: [TEST_LOT],
  bays: 4,
  ferme: true,
  crowd: 20,
  startControl: true,
};
