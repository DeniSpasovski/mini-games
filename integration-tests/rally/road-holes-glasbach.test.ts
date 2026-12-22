import { glasbachMap } from '../../src/games/rally/maps/glasbach/map';
import { describeRoadHoles } from './road-holes-harness';

describeRoadHoles(glasbachMap, {
  notHoles: [
    // (the grass strip between a side road's edge and the foot of its wall)
    [-420.5, 1482, 2.5],
    [-457, 660, 3],
    [-483.3, 1605.3, 1],
    // (the lawn's inner corner between two roads, or beside a wider road's end)
    [-232.6, 55.6, 2],
    [-553.4, 588.6, 1],
    [-553, 594, 1],
    [-551, 583, 1],
    [-537.9, 585, 1],
    [-476.6, 765.5, 1],
    [-565, 592.8, 1],
    [-565.1, 598, 1],
    [79.7, -269.9, 1],
    [906.4, -1725.5, 1],
    // (the flower bed's lawn inside its stone edging)
    [-496.3, 190, 3],
    [-495.3, 183.1, 0.5],
  ],
});
