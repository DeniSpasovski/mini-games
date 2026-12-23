import { vodnoMap } from '../../src/games/rally/maps/vodno/map';
import { describeRoadHoles } from './road-holes-harness';

describeRoadHoles(vodnoMap, {
  areas: {
    // (the stage road, the network's lanes and the islands landmark's asphalt meet here)
    'the big hairpin junction': {
      minX: 2085,
      maxX: 2185,
      minZ: -175,
      maxZ: -15,
    },
  },
  ignore: /piles ground/,
  notHoles: [
    // (the bank running down over the side road mouth's west edge)
    [2162.5, -30.5, 6],
    // (the verge between the bank's foot and the mouth's edge)
    [2158, -39.5, 1],
    // (the strip beside the stage road where it widens, its south end)
    [2093, -170.5, 1],
    // (where a sidewalk ends at a junction: the grass beside its end)
    [1508, -1060.5, 1],
    [1528.9, -1190.9, 1],
    [1791.3, -879.5, 1],
    [1794.7, -874.1, 1],
    // (the lawn's square inner corner between the start's block lot and the street)
    [1542.8, -1186.2, 1],
  ],
});
