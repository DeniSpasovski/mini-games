import type { ScatterRule } from '../shared/types';

/**
 * The woods and scrub round the finish square, thicker than the land cover's (the owner's photos and the aerial): the
 * park wood between the car park and the side road, the thickets round the hikers' houses and along the road past them,
 * the wood between the side road and the road above. World polygons (x, z), traced by eye. Added after every other
 * rule of the map (a rule's place in the list seeds it).
 */
type Poly = number[];

/** Between the car park, the side road and the park path: the picnic wood and the trees round the side road's house. */
const PARK_WOOD: Poly = [
  470, -402, 478, -420, 505, -432, 530, -428, 552, -412, 575, -400, 588, -383,
  596, -360, 596, -343, 576, -342, 540, -362, 505, -381,
];
/** East of the hikers' houses, from the road up the slope. */
const HUT_EAST: Poly = [
  566, -321, 612, -321, 614, -318, 640, -317, 650, -319, 652, -258, 588, -256,
  576, -288, 562, -298,
];
/** Behind and west of the houses. */
const HUT_BACK: Poly = [
  438, -300, 470, -303, 505, -298, 520, -289, 564, -288, 580, -256, 438, -256,
];
/** The bank between the lane and the road past the houses (clear of the concrete block at x 622). */
const ROAD_HEDGE: Poly = [
  556, -330, 600, -332, 612, -330, 612, -319, 640, -317, 646, -322, 646, -312,
  556, -312,
];
/** Between the side road and the road above, past the finish junction. */
const JUNCTION_WOOD: Poly = [
  603, -345, 626, -339, 644, -340, 646, -402, 608, -402, 601, -372,
];

const stand = (
  within: Poly[],
  minRoadDist: number,
  plants: [string, number, number, number][],
): ScatterRule[] =>
  plants.map(([asset, density, from, to]) => ({
    asset,
    within,
    density,
    minRoadDist,
    maxSlope: 0.6,
    scale: [from, to],
    tilt: 4,
    sink: 0.2,
  }));

export const FINISH_WOODS: ScatterRule[] = [
  // the park wood: tall dark conifers and broadleaf trees over mown, trodden ground (little scrub)
  ...stand([PARK_WOOD], 4.5, [
    ['tall_black_pine', 2, 0.75, 1.05],
    ['black_pine', 2, 0.9, 1.4],
    ['pine_tree', 1.5, 1, 1.5],
    ['locust_tree', 2, 0.55, 0.9],
    ['walnut_tree', 1, 0.6, 0.9],
    ['young_tree', 4, 0.8, 1.3],
    ['bush', 3, 0.7, 1.1],
  ]),
  // the thickets: young trees and hazel closed with shrubs, a few taller crowns
  ...stand([HUT_EAST, HUT_BACK, JUNCTION_WOOD], 4.5, [
    ['oak_tree', 2, 0.5, 0.8],
    ['hornbeam_tree', 3, 0.5, 0.85],
    ['black_pine', 1, 0.8, 1.2],
    ['young_tree', 7, 0.8, 1.35],
  ]),
  // (the scrub only where it is seen from the road: none up the slope behind the houses)
  ...stand([HUT_EAST, JUNCTION_WOOD], 2, [
    ['thicket_shrub', 16, 1, 1.5],
    ['hazelnut_tree', 5, 0.8, 1.3],
    ['bush', 8, 0.9, 1.4],
  ]),
  // the hedge along the road (drive-through shrubs)
  ...stand([ROAD_HEDGE], 2.2, [
    ['thicket_shrub', 30, 0.8, 1.2],
    ['bramble_shrub', 15, 0.8, 1.2],
    ['bush', 15, 0.8, 1.3],
  ]),
  ...stand([ROAD_HEDGE], 4.5, [['young_tree', 10, 0.8, 1.3]]),
];
