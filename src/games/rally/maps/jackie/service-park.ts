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

/** The lane the crowd stands in: a row across it at the nose of its kerbed island with the stage road (map.ts). */
export const LANE_GATE: PlacedGate = { along: 196, from: -11.35, to: -5 };

export const JACKIE_PARK: ServicePark = {
  lots: [],
  placed: [EAST_STREET, WEST_CARRIAGEWAY],
  gates: [LANE_GATE],
  bays: 10,
  ferme: true,
  crowd: 24,
  startControl: true,
};

/**
 * Parc fermé of The Jackie Westbound: ten team cars in two rows of five on the eastbound carriageway left of the stage
 * road (the twin carriageway of The Jackie's run-out), before its start line (520 m), the crowd on the median side.
 */
export const WEST_PARK: ServicePark = {
  lots: [],
  placed: [
    {
      along: 470,
      offset: -11,
      length: 33,
      width: 6.2,
      bays: 5,
      paved: true,
      parallel: true,
    },
    {
      along: 508,
      offset: -11,
      length: 33,
      width: 6.2,
      bays: 5,
      paved: true,
      parallel: true,
      tow: true,
    },
  ],
  // The closed exit ramp at the finish (way 5681161): its row runs on across the hatched gore to the stage road's
  // edge, so no car turns in there (the ramp's own closure row covers only its lanes)
  gates: [{ along: 7885, from: 4.4, to: 8.8 }],
  bays: 10,
  ferme: true,
  crowd: 24,
  startControl: true,
};
