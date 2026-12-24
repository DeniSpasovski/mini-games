import type { ScatterRule } from '../shared/types';

/**
 * The woods round the finish square, thicker than the land cover's (the owner's photos and the aerial): the park wood
 * between the car park and the side road, the trees past the hikers' houses and the hedge along the road by them.
 * World polygons (x, z), traced by eye. Added after every other rule of the map (a rule's place in the list seeds it).
 * Only where the road or the square sees them: every tree and shrub here costs triangles at the finish.
 */
type Poly = number[];

/** Between the car park, the side road and the park path: the picnic wood and the trees round the side road's house. */
const PARK_WOOD: Poly = [
  470, -402, 478, -420, 505, -432, 530, -428, 552, -412, 575, -400, 588, -383,
  596, -360, 596, -343, 576, -342, 540, -362, 505, -381,
];
/** East of the hikers' houses, above the bank. */
const HUT_EAST: Poly = [
  566, -312, 640, -312, 636, -284, 588, -280, 576, -288, 562, -298,
];
/** The bank between the lane and the road past the houses (clear of the concrete block at x 622). */
const ROAD_HEDGE: Poly = [
  556, -330, 600, -332, 612, -330, 612, -319, 640, -317, 646, -322, 646, -314,
  556, -314,
];

const stand = (
  within: Poly,
  minRoadDist: number,
  plants: [string, number, number, number][],
): ScatterRule[] =>
  plants.map(([asset, density, from, to]) => ({
    asset,
    within: [within],
    density,
    minRoadDist,
    maxSlope: 0.6,
    scale: [from, to],
    tilt: 4,
    sink: 0.2,
  }));

export const FINISH_WOODS: ScatterRule[] = [
  // the park wood: tall dark conifers and a few broadleaf trees over mown, trodden ground
  ...stand(PARK_WOOD, 4.5, [
    ['tall_black_pine', 2, 0.75, 1.05],
    ['black_pine', 2, 0.9, 1.4],
    ['pine_tree', 1, 1, 1.5],
    ['locust_tree', 2, 0.55, 0.9],
    ['young_tree', 2, 0.8, 1.3],
  ]),
  ...stand(HUT_EAST, 4.5, [
    ['oak_tree', 3, 0.5, 0.8],
    ['hornbeam_tree', 3, 0.5, 0.85],
    ['young_tree', 4, 0.8, 1.35],
  ]),
  // the hedge along the road (drive-through shrubs)
  ...stand(ROAD_HEDGE, 2.2, [
    ['thicket_shrub', 30, 0.9, 1.3],
    ['bush', 14, 0.8, 1.3],
  ]),
];
