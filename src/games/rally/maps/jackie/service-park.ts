import type { ServiceLot, ServicePark } from '../shared/types';

/**
 * Parc fermé of The Jackie: ten team cars parked along the kerb on both sides of the stage road at the start line (175 m),
 * five on the parkway's service road east of it (Jackie Robinson Pkwy, way 886527299) and five on the lane of the
 * carriageway west of the median that merges into the stage past the start (way 1084963557), side-on to the start. Both
 * lots lie over those roads (`paved`, set on their centre lines and kerbs in network.json) and are `parallel`: the cars
 * nose to tail on the side facing the stage, the crowd on the strip between. Nothing is levelled, the roads keep their
 * own surface.
 */
export const EAST_STREET: ServiceLot = {
  x: -2809.0,
  z: 1853.3,
  heading: -1.6921,
  length: 42.5,
  width: 6.2,
  bays: 5,
  paved: true,
  parallel: true,
  tow: true,
};

export const WEST_LANE: ServiceLot = {
  x: -2835.0,
  z: 1853.3,
  heading: 1.6008,
  length: 33,
  width: 6.2,
  bays: 5,
  paved: true,
  parallel: true,
};

export const JACKIE_PARK: ServicePark = {
  lots: [EAST_STREET, WEST_LANE],
  bays: 10,
  ferme: true,
  crowd: 24,
};
