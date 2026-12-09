import type { PlacedGate, PlacedLot, ServicePark } from '../shared/types';

/**
 * Parc fermé of The Jackie: ten team cars parked along the kerb on both sides of the stage road at the start line (175 m),
 * side-on to the start: five on the parkway's service road right of the stage (way 886527299) and five on the opposite
 * carriageway left of it (way 886750772, past the lane that merges into the stage). Placed in stage terms (`placed`:
 * metre along the stage, metres right of its centre line), so a stage run the other way round can put them on its own
 * sides. Both lie over those roads (`paved`) and are `parallel`: the cars nose to tail on the kerb facing the stage, the
 * crowd on the strip between. Nothing is levelled, the roads keep their own surface.
 */
export const EAST_STREET: PlacedLot = {
  along: 175,
  offset: 16,
  length: 42.5,
  width: 6.2,
  bays: 5,
  paved: true,
  parallel: true,
  tow: true,
};

export const WEST_CARRIAGEWAY: PlacedLot = {
  along: 175,
  offset: -20.5,
  length: 33,
  width: 6.2,
  bays: 5,
  paved: true,
  parallel: true,
};

/** The lane the crowd stands in ends in a Jersey tip beside the start arch: a row across its mouth. */
export const LANE_GATE: PlacedGate = { along: 175, from: -14.65, to: -8.05 };

export const JACKIE_PARK: ServicePark = {
  lots: [],
  placed: [EAST_STREET, WEST_CARRIAGEWAY],
  gates: [LANE_GATE],
  bays: 10,
  ferme: true,
  crowd: 24,
};
