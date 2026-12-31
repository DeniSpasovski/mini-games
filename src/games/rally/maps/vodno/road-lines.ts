/**
 * Fences and low walls along the stage road that OSM does not map (the references), drawn and made solid like the
 * mapped ones (landmarks/osm-features.ts): `from` / `to` m along, `side` of the road going up, the line `offset` m past
 * the road edge.
 */
export interface RoadLine {
  kind: 'fence' | 'wall';
  /**
   * fence: `log` = the brown timber fence with a diagonal brace in every bay, `metal` = a steel post-and-rail railing,
   * `chain` = chain-link wire on green posts, `rusty` = old chain-link on rusty posts, their tops bent towards the road
   * with two strands of barbed wire, `gate` = a closed driveway gate of black iron bars (else timber rails).
   * wall: `picket` / `rails` = a wall of tan split-face blocks with square pillars, black iron bars or dark timber rails
   * between them (else dry stone).
   */
  type?: 'log' | 'metal' | 'chain' | 'rusty' | 'gate' | 'picket' | 'rails';
  side: 'left' | 'right';
  from: number;
  to: number;
  offset: number;
}

export const ROAD_LINES: RoadLine[] = [
  // the start street (Todor Aleksandrov), left side, from the street pictures: the block wall with iron bars in front of
  // the blocks of flats (their driveway gate in it), open verge by the parking yard, old chain-link in front of the
  // yellow block, then the block wall with timber rails up to the panel fence (start-wall.ts)
  { kind: 'wall', type: 'picket', side: 'left', from: 8, to: 93, offset: 1.9 },
  { kind: 'fence', type: 'gate', side: 'left', from: 93, to: 99, offset: 1.9 },
  {
    kind: 'wall',
    type: 'picket',
    side: 'left',
    from: 99,
    to: 108,
    offset: 1.9,
  },
  {
    kind: 'fence',
    type: 'rusty',
    side: 'left',
    from: 126,
    to: 163,
    offset: 3.2,
  },
  {
    kind: 'wall',
    type: 'rails',
    side: 'left',
    from: 163,
    to: 195,
    offset: 3.2,
  },
  // past the blocks: chain-link on green posts in the scrub, the building site's old rusty fence, then a wire fence
  // behind the grass strip to the crossroad
  {
    kind: 'fence',
    type: 'chain',
    side: 'left',
    from: 225,
    to: 298,
    offset: 3.2,
  },
  {
    kind: 'fence',
    type: 'rusty',
    side: 'left',
    from: 298,
    to: 336,
    offset: 1.6,
  },
  {
    kind: 'fence',
    type: 'metal',
    side: 'left',
    from: 336,
    to: 396,
    offset: 2.6,
  },
  // (no wall at the road edge before the big hairpin: the hikers' car park there has its own, trail-lot.ts)
  // past the big hairpin: the island's own log fence (trail-lot.ts, to ~2 064 m) carries on behind a white gravel strip
  // to the roofed notice board
  {
    kind: 'fence',
    type: 'log',
    side: 'right',
    from: 2064,
    to: 2085,
    offset: 1.6,
  },
  // the light log fence over the drop below the finish (no guard rail there: map.ts NO_DROP_RAIL), gravel behind it, up
  // to the hill road's mouth (4 195 m)
  {
    kind: 'fence',
    type: 'log',
    side: 'right',
    from: 4060,
    to: 4185,
    offset: 0.6,
  },
];

/**
 * Small pieces by the road the references show (generic: blank or plain boards, no text or logos), `at` m along, `offset` m
 * past the road edge, facing the road; `to` + `every` = a row of them.
 */
export interface RoadPoint {
  kind:
    | 'board'
    | 'sign_direction'
    | 'sign_info'
    | 'kiosk'
    | 'concrete_block'
    | 'timber_bollard'
    | 'border_stone';
  side: 'left' | 'right';
  at: number;
  offset: number;
  to?: number;
  every?: number;
}

/** Closed ways OSM has no gate for: where the gate stands and the way's direction there (x, z). */
export const GATES: {
  kind: 'barrier_arm';
  x: number;
  z: number;
  way: [number, number];
}[] = [
  // the service road that leaves the summit road above the top car park
  { kind: 'barrier_arm', x: 548, z: -503, way: [0.97, 0.24] },
];

export const ROAD_POINTS: RoadPoint[] = [
  // the lookout junction: the roofed notice board by its mouth, a board on the left past it
  { kind: 'board', side: 'right', at: 668, offset: 4.5 },
  { kind: 'board', side: 'left', at: 702, offset: 2.2 },
  // the blue information sign before the big hairpin, its yellow direction board at the turn
  { kind: 'sign_info', side: 'left', at: 1868, offset: 1.4 },
  { kind: 'sign_direction', side: 'right', at: 1990, offset: 1.8 },
  // the roofed notice board at the end of the island's fence
  { kind: 'board', side: 'right', at: 2088, offset: 2.6 },
  // Vidikovec: timber bollards in the grass past the lot rail, white border stones along the strip in front of the wall
  {
    kind: 'timber_bollard',
    side: 'right',
    at: 2898,
    to: 2930,
    every: 3,
    offset: 1.3,
  },
  {
    kind: 'border_stone',
    side: 'left',
    at: 2862,
    to: 2926,
    every: 1.6,
    offset: 0.9,
  },
  // before the finish junction (its corner's boards: landmarks/finish-corner.ts): a direction board, a concrete block on the left
  { kind: 'sign_direction', side: 'right', at: 4250, offset: 1.6 },
  { kind: 'concrete_block', side: 'left', at: 4240, offset: 1.4 },
];
